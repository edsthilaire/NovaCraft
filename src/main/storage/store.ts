import { app, ipcMain } from 'electron';
import fs from 'fs';
import path from 'path';
import { LauncherSettings } from '../../shared/types';
import { sanitizeInput } from '../security/validator';

const DEFAULT_SERVERS_SEED_VERSION = 1;
const MOONLIGHT_SERVER: NonNullable<LauncherSettings['savedServers']>[number] = {
  id: 'novacraft-moonlightmc',
  name: 'MoonLightMC',
  address: 'MLMC.LAT',
  port: 25565,
  favorite: false,
  pinned: false,
};

/**
 * Default launcher settings as mandated by the NovaCraft specification.
 */
export const DEFAULT_SETTINGS: LauncherSettings = {
  language: 'es',
  theme: 'dark',
  maxDownloads: 3,
  defaultJvmArgs: '-XX:+UseG1GC -XX:+ParallelRefProcEnabled',
  minRam: '2G',
  maxRam: '4G',
  launcherName: 'NovaCraft Launcher',
  minimizeOnLaunch: false,
  animationsEnabled: true,
  offlineProfiles: [],
  savedServers: [MOONLIGHT_SERVER],
  defaultServersSeedVersion: DEFAULT_SERVERS_SEED_VERSION,
};

function cloneDefaultSettings(): LauncherSettings {
  return {
    ...DEFAULT_SETTINGS,
    offlineProfiles: DEFAULT_SETTINGS.offlineProfiles?.map((profile) => ({ ...profile })),
    savedServers: DEFAULT_SETTINGS.savedServers?.map((server) => ({ ...server })),
  };
}

function serverEndpoint(server: unknown): string | null {
  if (!server || typeof server !== 'object') return null;
  const entry = server as { address?: unknown; port?: unknown };
  let address = typeof entry.address === 'string' ? entry.address.trim().toLowerCase() : '';
  if (!address) return null;

  const embeddedPort = address.match(/^(.+):(\d+)$/);
  const port = embeddedPort ? Number(embeddedPort[2]) : Number(entry.port) || 25565;
  if (embeddedPort) address = embeddedPort[1];
  return `${address}:${port}`;
}

function seedDefaultServers(settings: LauncherSettings): void {
  const existing = Array.isArray(settings.savedServers) ? settings.savedServers : [];
  const existingEndpoints = new Set(existing.map(serverEndpoint).filter((value): value is string => Boolean(value)));
  const missing = (DEFAULT_SETTINGS.savedServers ?? [])
    .filter((server) => !existingEndpoints.has(serverEndpoint(server) ?? ''))
    .map((server) => ({ ...server }));

  settings.savedServers = [...missing, ...existing];
  settings.defaultServersSeedVersion = DEFAULT_SERVERS_SEED_VERSION;
}

/**
 * File-backed JSON settings store with atomic writes and memory caching.
 */
export class SettingsStore {
  private customPath?: string;
  private data: LauncherSettings;
  private isLoaded = false;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(customPath?: string) {
    this.customPath = customPath;
    this.data = cloneDefaultSettings();
  }

  /**
   * Resolves the full path to the settings.json file.
   */
  public getStorePath(): string {
    if (this.customPath) {
      return this.customPath;
    }
    const userData = app.isReady()
      ? app.getPath('userData')
      : path.join(process.env.APPDATA || process.cwd(), 'novacraft-launcher');
    return path.join(userData, 'settings.json');
  }

  /**
   * Initializes and loads stored settings from disk.
   * If the file does not exist or is corrupted, default settings are applied.
   */
  public async init(): Promise<void> {
    if (this.isLoaded) {
      return;
    }

    const storePath = this.getStorePath();
    try {
      if (fs.existsSync(storePath)) {
        const raw = await fs.promises.readFile(storePath, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          this.data = { ...cloneDefaultSettings(), ...parsed };
          if (Number(parsed.defaultServersSeedVersion ?? 0) < DEFAULT_SERVERS_SEED_VERSION) {
            seedDefaultServers(this.data);
            await this.persist();
          }
        }
      } else {
        await this.persist();
      }
    } catch (error) {
      console.error('[SettingsStore] Failed to parse settings.json, reverting to defaults:', error);
      this.data = cloneDefaultSettings();
      await this.persist();
    } finally {
      this.isLoaded = true;
    }
  }

  /**
   * Retrieves a single setting by key.
   */
  public get<T = unknown>(key: string, defaultValue?: T): T {
    const sanitizedKey = sanitizeInput(key, 128);
    if (!sanitizedKey) {
      return defaultValue as T;
    }

    if (Object.prototype.hasOwnProperty.call(this.data, sanitizedKey)) {
      const val = this.data[sanitizedKey];
      return (val !== undefined ? val : defaultValue) as T;
    }
    return defaultValue as T;
  }

  /**
   * Sets a configuration value and triggers an atomic disk write.
   */
  public async set(key: string, value: unknown): Promise<void> {
    await this.ensureLoaded();
    const sanitizedKey = sanitizeInput(key, 128);
    if (!sanitizedKey) {
      throw new Error('Settings key cannot be empty or invalid.');
    }

    this.data[sanitizedKey] = value;
    await this.persist();
  }

  /**
   * Deletes a key from configuration and updates storage.
   */
  public async delete(key: string): Promise<void> {
    await this.ensureLoaded();
    const sanitizedKey = sanitizeInput(key, 128);
    if (sanitizedKey && Object.prototype.hasOwnProperty.call(this.data, sanitizedKey)) {
      delete this.data[sanitizedKey];
      await this.persist();
    }
  }

  /**
   * Returns a shallow copy of all current settings.
   */
  public getAll(): Record<string, unknown> {
    return { ...this.data };
  }

  /**
   * Resets all settings to factory defaults.
   */
  public async reset(): Promise<void> {
    this.data = cloneDefaultSettings();
    await this.persist();
  }

  /**
   * Ensures settings have been read into memory before operations.
   */
  private async ensureLoaded(): Promise<void> {
    if (!this.isLoaded) {
      await this.init();
    }
  }

  /**
   * Performs thread-safe atomic disk writing using temporary files and atomic renames.
   */
  private async persist(): Promise<void> {
    this.writeQueue = this.writeQueue
      .then(async () => {
        const targetPath = this.getStorePath();
        const parentDir = path.dirname(targetPath);

        await fs.promises.mkdir(parentDir, { recursive: true });

        const tmpPath = `${targetPath}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
        const content = JSON.stringify(this.data, null, 2);

        await fs.promises.writeFile(tmpPath, content, 'utf8');

        // Windows atomic rename retry mechanism to guard against antivirus file locks
        let retries = 3;
        while (retries > 0) {
          try {
            await fs.promises.rename(tmpPath, targetPath);
            break;
          } catch (err: unknown) {
            retries--;
            if (retries === 0) {
              // Attempt cleanup of temp file if final rename fails
              await fs.promises.unlink(tmpPath).catch(() => {});
              throw err;
            }
            await new Promise((resolve) => setTimeout(resolve, 60));
          }
        }
      })
      .catch((error) => {
        console.error('[SettingsStore] Atomic persist error:', error);
        throw error;
      });

    return this.writeQueue;
  }
}

// Singleton instance for the main process
let storeInstance: SettingsStore | null = null;

export function getSettingsStore(): SettingsStore {
  if (!storeInstance) {
    storeInstance = new SettingsStore();
  }
  return storeInstance;
}

/**
 * Registers IPC handlers for the settings domain.
 */
export function registerSettingsIpc(store?: SettingsStore): void {
  const targetStore = store || getSettingsStore();

  ipcMain.handle('settings:get', async (_event, key: string, defaultValue?: unknown) => {
    return targetStore.get(key, defaultValue);
  });

  ipcMain.handle('settings:set', async (_event, key: string, value: unknown) => {
    await targetStore.set(key, value);
    return true;
  });

  ipcMain.handle('settings:getAll', async () => {
    return targetStore.getAll();
  });

  ipcMain.handle('settings:reset', async () => {
    await targetStore.reset();
    return true;
  });
}
