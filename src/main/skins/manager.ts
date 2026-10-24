import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import { app, ipcMain } from 'electron';
import type { SkinLibraryEntry, SkinModel } from '../../shared/types';

interface StoredSkin {
  id: string;
  name: string;
  model: SkinModel;
  createdAt: string;
}

interface SkinStore {
  selectedSkinId: string | null;
  skins: StoredSkin[];
}

const EMPTY_STORE: SkinStore = { selectedSkinId: null, skins: [] };
const PNG_PREFIX = 'data:image/png;base64,';
const MAX_PNG_BYTES = 4 * 1024 * 1024;

function isSkinModel(value: unknown): value is SkinModel {
  return value === 'default' || value === 'slim' || value === 'auto-detect';
}

function validatePng(dataUrl: unknown): Buffer {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith(PNG_PREFIX)) {
    throw new Error('El archivo debe ser una imagen PNG.');
  }

  const encoded = dataUrl.slice(PNG_PREFIX.length);
  if (!encoded || encoded.length > Math.ceil((MAX_PNG_BYTES * 4) / 3) + 8 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
    throw new Error('La imagen está vacía o supera el límite de 4 MB.');
  }

  const png = Buffer.from(encoded, 'base64');
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (png.length < 24 || png.length > MAX_PNG_BYTES || !png.subarray(0, 8).equals(signature) || png.toString('ascii', 12, 16) !== 'IHDR') {
    throw new Error('El archivo PNG no parece válido.');
  }

  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const isModern = width === height && width >= 64 && width <= 512 && width % 64 === 0;
  const isLegacy = width >= 64 && width <= 512 && width % 64 === 0 && height * 2 === width;
  if (!isModern && !isLegacy) {
    throw new Error('La skin debe medir 64×64 (o HD hasta 512×512) o 64×32 en formato clásico antiguo.');
  }
  return png;
}

function isStoredSkin(value: unknown): value is StoredSkin {
  if (!value || typeof value !== 'object') return false;
  const skin = value as Partial<StoredSkin>;
  return typeof skin.id === 'string' && /^[0-9a-f-]{36}$/i.test(skin.id) &&
    typeof skin.name === 'string' && typeof skin.createdAt === 'string' && isSkinModel(skin.model);
}

/** Persistent, local-only collection of Minecraft skin PNGs. */
export class SkinLibrary {
  private readonly directory: string;
  private readonly metadataPath: string;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(userDataDirectory = app.getPath('userData')) {
    this.directory = path.join(userDataDirectory, 'skins');
    this.metadataPath = path.join(userDataDirectory, 'skins.json');
  }

  private exclusive<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation, operation);
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }

  private async readStore(): Promise<SkinStore> {
    try {
      const parsed: unknown = JSON.parse(await fs.promises.readFile(this.metadataPath, 'utf8'));
      if (!parsed || typeof parsed !== 'object') return { ...EMPTY_STORE };
      const raw = parsed as { selectedSkinId?: unknown; skins?: unknown };
      if (!Array.isArray(raw.skins)) return { ...EMPTY_STORE };
      const skins = raw.skins.filter(isStoredSkin);
      const selectedSkinId = typeof raw.selectedSkinId === 'string' && skins.some((skin) => skin.id === raw.selectedSkinId)
        ? raw.selectedSkinId
        : null;
      return { skins, selectedSkinId };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { ...EMPTY_STORE };
      console.warn('[SkinLibrary] Could not read skin library metadata:', error);
      return { ...EMPTY_STORE };
    }
  }

  private async writeStore(store: SkinStore): Promise<void> {
    await fs.promises.mkdir(this.directory, { recursive: true });
    const temporaryPath = `${this.metadataPath}.${randomUUID()}.tmp`;
    await fs.promises.writeFile(temporaryPath, JSON.stringify(store, null, 2), 'utf8');
    try {
      await fs.promises.rename(temporaryPath, this.metadataPath);
    } catch (error) {
      await fs.promises.rm(temporaryPath, { force: true });
      throw error;
    }
  }

  async getAll(): Promise<SkinLibraryEntry[]> {
    await this.queue;
    const store = await this.readStore();
    const entries = await Promise.all(store.skins.map(async (skin) => {
      try {
        const png = await fs.promises.readFile(path.join(this.directory, `${skin.id}.png`));
        validatePng(`${PNG_PREFIX}${png.toString('base64')}`);
        return {
          ...skin,
          imageDataUrl: `${PNG_PREFIX}${png.toString('base64')}`,
          isPreviewSelected: store.selectedSkinId === skin.id,
        } satisfies SkinLibraryEntry;
      } catch {
        return null;
      }
    }));
    return entries.filter((entry): entry is SkinLibraryEntry => entry !== null);
  }

  async add(name: unknown, dataUrl: unknown, model: unknown): Promise<SkinLibraryEntry> {
    return this.exclusive(async () => {
      const png = validatePng(dataUrl);
      if (!isSkinModel(model)) throw new Error('El modelo de brazos seleccionado no es válido.');
      const safeName = typeof name === 'string' ? name.trim().replace(/[\r\n\0]/g, '').slice(0, 48) : '';
      if (!safeName) throw new Error('Escribe un nombre para la skin.');

      await fs.promises.mkdir(this.directory, { recursive: true });
      const id = randomUUID();
      const skin: StoredSkin = { id, name: safeName, model, createdAt: new Date().toISOString() };
      const store = await this.readStore();
      await fs.promises.writeFile(path.join(this.directory, `${id}.png`), png, { flag: 'wx' });
      try {
        await this.writeStore({ ...store, skins: [skin, ...store.skins] });
      } catch (error) {
        await fs.promises.rm(path.join(this.directory, `${id}.png`), { force: true });
        throw error;
      }
      return {
        ...skin,
        imageDataUrl: `${PNG_PREFIX}${png.toString('base64')}`,
        isPreviewSelected: false,
      };
    });
  }

  async select(id: unknown): Promise<boolean> {
    return this.exclusive(async () => {
      if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) return false;
      const store = await this.readStore();
      if (!store.skins.some((skin) => skin.id === id)) return false;
      await this.writeStore({ ...store, selectedSkinId: id });
      return true;
    });
  }

  async delete(id: unknown): Promise<boolean> {
    return this.exclusive(async () => {
      if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) return false;
      const store = await this.readStore();
      if (!store.skins.some((skin) => skin.id === id)) return false;
      await this.writeStore({
        skins: store.skins.filter((skin) => skin.id !== id),
        selectedSkinId: store.selectedSkinId === id ? null : store.selectedSkinId,
      });
      await fs.promises.rm(path.join(this.directory, `${id}.png`), { force: true });
      return true;
    });
  }
}

export function registerSkinsIpc(library = new SkinLibrary()): void {
  ipcMain.handle('skins:getAll', () => library.getAll());
  ipcMain.handle('skins:add', (_event, name: unknown, imageDataUrl: unknown, model: unknown) => library.add(name, imageDataUrl, model));
  ipcMain.handle('skins:select', (_event, id: unknown) => library.select(id));
  ipcMain.handle('skins:delete', (_event, id: unknown) => library.delete(id));
}
