import { dialog, ipcMain } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import { createHash, randomUUID } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { createWriteStream } from 'node:fs';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { getCacheDir, getInstancesDir } from '../minecraft/paths';
import type { Instance } from '../minecraft/types';
import type { ModpackRelease, ModpackSearchSort } from '../../shared/types';

export interface ModpackIndex {
  formatVersion: number;
  game: string;
  versionId: string;
  name: string;
  summary?: string;
  files: ModpackFile[];
  dependencies: Record<string, string>;
}

export interface ModpackFile {
  path: string;
  hashes: { sha1?: string; sha512?: string };
  env?: { client: string; server: string };
  downloads: string[];
  fileSize: number;
}

export interface ModpackSearchResult {
  id: string;
  name: string;
  summary: string;
  iconUrl?: string;
  author: string;
  downloads: number;
  categories: string[];
  followers?: number;
  dateModified?: string;
  versions?: string[];
  latestVersion?: string;
  environment?: string[];
}

const MODRINTH_CACHE_TTL_MS = 2 * 60 * 1000;
const MODRINTH_SEARCH_CACHE_LIMIT = 80;
const modpackSearchCache = new Map<string, { expiresAt: number; results: ModpackSearchResult[] }>();
const modpackReleaseCache = new Map<string, { expiresAt: number; versions: ModpackRelease[]; records: any[] }>();

function setBoundedCache<T>(
  cache: Map<string, T>,
  key: string,
  value: T,
  maxEntries: number,
): void {
  cache.delete(key);
  cache.set(key, value);
  while (cache.size > maxEntries) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey === undefined) break;
    cache.delete(oldestKey);
  }
}

function validateModrinthProjectId(projectId: string): string {
  const normalized = String(projectId || '').trim();
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(normalized)) {
    throw new Error('El modpack no tiene un identificador válido.');
  }
  return normalized;
}

function httpsGet(rawUrl: string, redirects = 0): Promise<string> {
  return new Promise((resolve, reject) => {
    let url: URL;
    try {
      url = new URL(rawUrl);
      if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Solo se permiten solicitudes HTTPS seguras.');
    } catch (error) {
      reject(error instanceof Error ? error : new Error('URL de Modrinth inválida.'));
      return;
    }

    const request = https.get(url, { headers: { 'User-Agent': 'NovaCraft-Launcher/1.0.0' } }, (res) => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        if (redirects >= 5) {
          reject(new Error('La solicitud a Modrinth superó el límite de redirecciones.'));
          return;
        }
        const nextUrl = new URL(res.headers.location, url);
        if (nextUrl.protocol !== 'https:' || nextUrl.username || nextUrl.password) {
          reject(new Error('Se rechazó una redirección insegura de Modrinth.'));
          return;
        }
        httpsGet(nextUrl.toString(), redirects + 1).then(resolve, reject);
        return;
      }
      if (res.statusCode && res.statusCode !== 200) {
        res.resume();
        reject(new Error(`HTTP ${res.statusCode}`));
        return;
      }
      const chunks: Buffer[] = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')));
      res.on('error', reject);
    });
    request.setTimeout(15_000, () => request.destroy(new Error('Modrinth tardó demasiado en responder.')));
    request.on('error', reject);
  });
}

async function loadModrinthReleases(projectId: string): Promise<{ versions: ModpackRelease[]; records: any[] }> {
  const safeProjectId = validateModrinthProjectId(projectId);
  const cached = modpackReleaseCache.get(safeProjectId);
  if (cached && cached.expiresAt > Date.now()) return cached;

  const response = await httpsGet(`https://api.modrinth.com/v2/project/${encodeURIComponent(safeProjectId)}/version`);
  const parsed: unknown = JSON.parse(response);
  if (!Array.isArray(parsed)) throw new Error('Modrinth devolvió una lista de versiones inválida.');

  const records = parsed.filter((record: any) => record && typeof record === 'object' && typeof record.id === 'string');
  const versions: ModpackRelease[] = records.map((record: any) => ({
    id: record.id,
    name: String(record.name || record.version_number || record.id),
    versionNumber: String(record.version_number || record.name || 'unknown'),
    gameVersions: Array.isArray(record.game_versions) ? record.game_versions.slice(0, 8).map(String) : [],
    loaders: Array.isArray(record.loaders) ? record.loaders.slice(0, 5).map(String) : [],
    datePublished: typeof record.date_published === 'string' ? record.date_published : undefined,
    downloads: Number.isFinite(Number(record.downloads)) ? Number(record.downloads) : 0,
  }));

  const value = { expiresAt: Date.now() + MODRINTH_CACHE_TTL_MS, versions, records };
  setBoundedCache(modpackReleaseCache, safeProjectId, value, MODRINTH_SEARCH_CACHE_LIMIT);
  return value;
}

async function downloadFile(
  url: string,
  destPath: string,
  expectedHashes?: { sha1?: string; sha512?: string },
  expectedSize?: number
): Promise<void> {
  if (expectedSize !== undefined && (!Number.isSafeInteger(expectedSize) || expectedSize <= 0)) {
    throw new Error('El tamaño indicado para un archivo del modpack no es válido.');
  }
  const sha1Expected = expectedHashes?.sha1?.toLowerCase();
  const sha512Expected = expectedHashes?.sha512?.toLowerCase();
  if (sha1Expected && !/^[a-f0-9]{40}$/.test(sha1Expected)) throw new Error('Hash SHA-1 inválido en el índice del modpack.');
  if (sha512Expected && !/^[a-f0-9]{128}$/.test(sha512Expected)) throw new Error('Hash SHA-512 inválido en el índice del modpack.');

  const tempPath = `${destPath}.part-${process.pid}-${randomUUID()}`;
  await fs.mkdir(path.dirname(destPath), { recursive: true });
  let receivedBytes = 0;
  const sha1 = createHash('sha1');
  const sha512 = createHash('sha512');
  try {
    await downloadToFile(url, tempPath, (chunk) => {
      receivedBytes += chunk.length;
      sha1.update(chunk);
      sha512.update(chunk);
      if (expectedSize !== undefined && receivedBytes > expectedSize) {
        throw new Error('El archivo descargado supera el tamaño indicado por Modrinth.');
      }
    });
    if (expectedSize !== undefined && receivedBytes !== expectedSize) {
      throw new Error(`El archivo descargado está incompleto (${receivedBytes}/${expectedSize} bytes).`);
    }
    if (sha1Expected && sha1.digest('hex') !== sha1Expected) throw new Error('La verificación SHA-1 del archivo del modpack falló.');
    if (sha512Expected && sha512.digest('hex') !== sha512Expected) throw new Error('La verificación SHA-512 del archivo del modpack falló.');
    await fs.rename(tempPath, destPath);
  } catch (error) {
    await fs.rm(tempPath, { force: true }).catch(() => {});
    throw error;
  }
}

function downloadToFile(
  rawUrl: string,
  destPath: string,
  onChunk: (chunk: Buffer) => void,
  redirects = 0
): Promise<void> {
  return new Promise((resolve, reject) => {
    let url: URL;
    try {
      url = new URL(rawUrl);
      if (url.protocol !== 'https:' || url.username || url.password) {
        throw new Error('NovaCraft solo acepta descargas HTTPS seguras para modpacks.');
      }
    } catch (error) {
      reject(error instanceof Error ? error : new Error('URL de descarga inválida.'));
      return;
    }

    const request = https.get(url, { headers: { 'User-Agent': 'NovaCraft-Launcher/1.0.0' } }, (response) => {
      const status = response.statusCode || 0;
      if (status >= 300 && status < 400 && response.headers.location) {
        response.resume();
        if (redirects >= 5) {
          reject(new Error('La descarga del modpack superó el límite de redirecciones.'));
          return;
        }
        const nextUrl = new URL(response.headers.location, url);
        if (nextUrl.protocol !== 'https:' || nextUrl.username || nextUrl.password) {
          reject(new Error('Se rechazó una redirección insegura durante la descarga del modpack.'));
          return;
        }
        downloadToFile(nextUrl.toString(), destPath, onChunk, redirects + 1).then(resolve, reject);
        return;
      }
      if (status !== 200) {
        response.resume();
        reject(new Error(`HTTP ${status} al descargar ${url.hostname}.`));
        return;
      }

      const meter = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          try {
            onChunk(chunk);
            callback(null, chunk);
          } catch (error) {
            callback(error as Error);
          }
        },
      });
      pipeline(response, meter, createWriteStream(destPath, { flags: 'wx' })).then(() => resolve(), reject);
    });
    request.setTimeout(30_000, () => request.destroy(new Error('La descarga del modpack agotó el tiempo de espera.')));
    request.on('error', reject);
  });
}

async function registerImportedInstance(instance: Instance): Promise<void> {
  const { instanceManager } = await import('../instances/manager');
  await instanceManager.registerImported(instance);
}

export async function importModpack(
  filePath: string,
  onProgress?: (current: number, total: number, file: string) => void
): Promise<{ success: boolean; instanceId?: string; error?: string }> {
  let instanceId: string | undefined;
  let instanceDir: string | undefined;
  let registered = false;
  try {
    // Read the zip/mrpack file - we'll use a simple approach with Node.js
    // For .mrpack files (which are ZIP files), we need to extract modrinth.index.json
    instanceId = randomUUID();
    instanceDir = path.join(getInstancesDir(), instanceId);
    const mcDir = path.join(instanceDir, '.minecraft');
    const modsDir = path.join(mcDir, 'mods');

    await fs.mkdir(modsDir, { recursive: true });

    // Read the file as buffer
    const fileBuffer = await fs.readFile(filePath);

    // Simple ZIP parsing for modrinth.index.json
    // Find the local file headers and extract the index
    let indexJson: ModpackIndex | null = null;
    const overrides: Map<string, Buffer> = new Map();

    // Use a basic approach: look for the modrinth.index.json in the zip
    // For production, you'd use a proper ZIP library, but we'll parse the central directory
    const entries = parseZipEntries(fileBuffer);

    for (const entry of entries) {
      if (entry.name === 'modrinth.index.json') {
        indexJson = JSON.parse(entry.data.toString('utf-8'));
      } else if (entry.name.startsWith('overrides/')) {
        const relativePath = entry.name.slice('overrides/'.length);
        if (relativePath) {
          overrides.set(relativePath, entry.data);
        }
      }
    }

    if (!indexJson) {
      throw new Error('No se encontró modrinth.index.json en el archivo del modpack.');
    }
    if (indexJson.game !== 'minecraft' || !Array.isArray(indexJson.files)) {
      throw new Error('El archivo no contiene un modpack de Minecraft válido.');
    }
    const minecraftVersion = indexJson.dependencies?.minecraft?.trim();
    if (!minecraftVersion || !/^[A-Za-z0-9._-]{1,64}$/.test(minecraftVersion)) {
      throw new Error('El modpack no especifica una versión de Minecraft válida.');
    }
    const loaderDependency = resolveModrinthLoader(indexJson.dependencies || {});

    // Download mod files
    const clientFiles = indexJson.files.filter((file) => file.env?.client !== 'unsupported');
    const totalFiles = clientFiles.length;
    let completed = 0;

    for (const file of clientFiles) {
      if (!file.path || !Array.isArray(file.downloads) || file.downloads.length === 0) {
        throw new Error(`El modpack no incluye una descarga para "${file.path || 'archivo desconocido'}".`);
      }
      if (!file.hashes?.sha1 && !file.hashes?.sha512) {
        throw new Error(`El índice del modpack no incluye un hash verificable para "${file.path}".`);
      }
      const destPath = resolveSafeModpackPath(mcDir, file.path);
      await downloadFile(file.downloads[0], destPath, file.hashes, file.fileSize);

      completed++;
      if (onProgress) {
        onProgress(completed, totalFiles, file.path);
      }
    }

    // Write override files
    for (const [relativePath, data] of overrides) {
      const destPath = resolveSafeModpackPath(mcDir, relativePath);
      await fs.mkdir(path.dirname(destPath), { recursive: true });
      await fs.writeFile(destPath, data);
    }

    // Install the official Minecraft files and the exact loader required by the pack.
    const { downloadVersion } = await import('../minecraft/assets');
    await downloadVersion(minecraftVersion);

    // Create and register instance metadata before asking the loader installer to update it.
    const metadata: Instance = {
      id: instanceId,
      name: indexJson.name || path.basename(filePath, path.extname(filePath)),
      versionId: minecraftVersion,
      minecraftVersion,
      modLoader: loaderDependency.loader,
      modLoaderVersion: loaderDependency.version,
      gameDir: mcDir,
      createdAt: new Date().toISOString(),
      source: 'modpack-import',
      mods: [],
    };

    await fs.writeFile(path.join(instanceDir, 'instance.json'), JSON.stringify(metadata, null, 2));
    await registerImportedInstance(metadata);
    registered = true;

    if (loaderDependency.loader !== 'vanilla') {
      const { loaderInstaller } = await import('./loader-installer');
      const result = await loaderInstaller.install(
        instanceId,
        loaderDependency.loader,
        loaderDependency.version!,
        minecraftVersion
      );
      if (!result.success) throw new Error(result.error || `No se pudo instalar ${loaderDependency.loader}.`);

      const { instanceManager } = await import('../instances/manager');
      const preparedInstance = await instanceManager.get(instanceId);
      if (!preparedInstance) throw new Error('No se pudo guardar el perfil de carga del modpack.');
      await fs.writeFile(path.join(instanceDir, 'instance.json'), JSON.stringify(preparedInstance, null, 2));
    }

    return { success: true, instanceId };
  } catch (error: any) {
    if (registered && instanceId) {
      try {
        const { instanceManager } = await import('../instances/manager');
        await instanceManager.delete(instanceId);
      } catch (cleanupError) {
        console.warn('[ModpackManager] No se pudo retirar la instancia incompleta:', cleanupError);
      }
    } else if (instanceDir) {
      await fs.rm(instanceDir, { recursive: true, force: true }).catch(() => {});
    }
    return { success: false, error: error.message };
  }
}

export function resolveSafeModpackPath(baseDir: string, relativePath: string): string {
  if (typeof relativePath !== 'string' || !relativePath.trim() || relativePath.includes('\0')) {
    throw new Error('El modpack contiene una ruta de archivo inválida.');
  }
  const portablePath = relativePath.replace(/\\/g, '/');
  if (portablePath.startsWith('/') || /^[a-z]:/i.test(portablePath)) {
    throw new Error('El modpack contiene una ruta absoluta no permitida.');
  }
  const segments = portablePath.split('/');
  if (segments.some((segment) => segment === '..' || segment === '')) {
    throw new Error('El modpack contiene una ruta que sale de su carpeta.');
  }
  const root = path.resolve(baseDir);
  const resolved = path.resolve(root, ...segments);
  const relative = path.relative(root, resolved);
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error('El modpack contiene una ruta que sale de su carpeta.');
  }
  return resolved;
}

export function resolveModrinthLoader(dependencies: Record<string, string>): {
  loader: 'vanilla' | 'fabric' | 'forge' | 'neoforge';
  version?: string;
} {
  const entries = Object.entries(dependencies).filter(([key]) => key.toLowerCase() !== 'minecraft');
  if (entries.length === 0) return { loader: 'vanilla' };
  if (entries.length > 1) throw new Error('Este modpack declara varios cargadores; instala una versión con un solo loader.');
  const [key, rawVersion] = entries[0];
  const loader = key.toLowerCase();
  const normalized = loader === 'fabric-loader' ? 'fabric'
    : loader === 'forge' ? 'forge'
      : loader === 'neoforge' ? 'neoforge'
        : null;
  if (!normalized) throw new Error(`El cargador "${key}" todavía no está soportado por NovaCraft.`);
  if (typeof rawVersion !== 'string' || !rawVersion.trim()) throw new Error(`Falta la versión de ${normalized} en el modpack.`);
  return { loader: normalized, version: rawVersion.trim() };
}

export async function exportModpack(
  instanceId: string,
  outputPath: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const instanceDir = path.join(getInstancesDir(), instanceId);
    const mcDir = path.join(instanceDir, '.minecraft');
    const modsDir = path.join(mcDir, 'mods');

    // Read instance metadata
    const metadataPath = path.join(instanceDir, 'instance.json');
    let metadata: any = {};
    try {
      metadata = JSON.parse(await fs.readFile(metadataPath, 'utf-8'));
    } catch {
      metadata = { name: instanceId, versionId: 'unknown' };
    }

    // Scan mods directory
    const modFiles: ModpackFile[] = [];
    try {
      const mods = await fs.readdir(modsDir, { withFileTypes: true });
      for (const mod of mods) {
        if (mod.isFile() && mod.name.endsWith('.jar')) {
          const modPath = path.join(modsDir, mod.name);
          const stat = await fs.stat(modPath);
          const { createHash } = await import('node:crypto');
          const hash = createHash('sha1');
          const content = await fs.readFile(modPath);
          hash.update(content);

          modFiles.push({
            path: `mods/${mod.name}`,
            hashes: { sha1: hash.digest('hex') },
            downloads: [],
            fileSize: stat.size,
          });
        }
      }
    } catch {
      // No mods directory
    }

    // Build modrinth.index.json
    const index: ModpackIndex = {
      formatVersion: 1,
      game: 'minecraft',
      versionId: metadata.versionId || 'unknown',
      name: metadata.name || 'Exported Modpack',
      files: modFiles,
      dependencies: {
        minecraft: metadata.versionId || 'unknown',
      },
    };

    if (metadata.modLoader && metadata.modLoaderVersion) {
      index.dependencies[metadata.modLoader] = metadata.modLoaderVersion;
    }

    // Write a simple JSON export (full ZIP creation would need a ZIP library)
    await fs.mkdir(path.dirname(outputPath), { recursive: true });
    await fs.writeFile(outputPath, JSON.stringify(index, null, 2));

    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function searchModpacks(
  query: string,
  sort: ModpackSearchSort = 'downloads',
  category?: string
): Promise<{ success: boolean; results?: ModpackSearchResult[]; error?: string }> {
  try {
    const normalizedQuery = String(query ?? '').trim().slice(0, 120);
    const safeSort: ModpackSearchSort = ['downloads', 'follows', 'newest', 'updated'].includes(sort)
      ? sort
      : 'downloads';
    const safeCategory = category && /^[a-z0-9_-]{1,40}$/i.test(category) ? category : '';
    const cacheKey = `${normalizedQuery.toLowerCase()}|${safeSort}|${safeCategory.toLowerCase()}`;
    const cached = modpackSearchCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return { success: true, results: cached.results.map((result) => ({ ...result, categories: [...result.categories], versions: result.versions ? [...result.versions] : undefined, environment: result.environment ? [...result.environment] : undefined })) };
    }

    const facets: string[][] = [['project_type:modpack']];
    if (safeCategory) facets.push([`categories:${safeCategory}`]);
    const params = new URLSearchParams({
      query: normalizedQuery,
      facets: JSON.stringify(facets),
      index: safeSort,
      limit: '24',
    });
    const url = `https://api.modrinth.com/v2/search?${params.toString()}`;
    const response = await httpsGet(url);
    const data = JSON.parse(response);

    const results: ModpackSearchResult[] = (Array.isArray(data.hits) ? data.hits : []).map((hit: any) => ({
      id: hit.project_id || hit.slug,
      name: hit.title,
      summary: hit.description || 'Modpack de la comunidad de Modrinth.',
      iconUrl: hit.icon_url,
      author: hit.author || 'Modrinth',
      downloads: hit.downloads || 0,
      categories: hit.display_categories || hit.categories || [],
      followers: hit.follows || 0,
      dateModified: hit.date_modified,
      versions: hit.versions || [],
      latestVersion: hit.latest_version,
      environment: hit.environment || [],
    }));

    setBoundedCache(modpackSearchCache, cacheKey, {
      expiresAt: Date.now() + MODRINTH_CACHE_TTL_MS,
      results,
    }, MODRINTH_SEARCH_CACHE_LIMIT);
    return { success: true, results };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function getModrinthModpackVersions(projectId: string): Promise<{ success: boolean; versions?: ModpackRelease[]; error?: string }> {
  try {
    const { versions } = await loadModrinthReleases(projectId);
    return { success: true, versions: versions.map((version) => ({ ...version, gameVersions: [...version.gameVersions], loaders: [...version.loaders] })) };
  } catch (error: any) {
    return { success: false, error: error.message || 'No se pudieron cargar las versiones del modpack.' };
  }
}

export async function installModrinthModpack(projectId: string, versionId?: string): Promise<{ success: boolean; instanceId?: string; error?: string }> {
  try {
    const safeProjectId = validateModrinthProjectId(projectId);
    if (versionId !== undefined && (typeof versionId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(versionId))) {
      throw new Error('La versión seleccionada no tiene un identificador válido.');
    }
    const { records } = await loadModrinthReleases(safeProjectId);
    if (records.length === 0) throw new Error('Este modpack todavía no tiene versiones publicadas en Modrinth.');
    const selected = versionId ? records.find((record) => record.id === versionId) : records[0];
    if (!selected) throw new Error('La versión elegida ya no está disponible. Vuelve a cargar la lista de versiones.');

    const file = selected.files?.find((candidate: any) => candidate?.filename?.toLowerCase().endsWith('.mrpack'))
      || selected.files?.[0];
    if (!file?.url) throw new Error('Modrinth no devolvió un archivo instalable para este modpack');
    if ((!file.hashes?.sha1 && !file.hashes?.sha512) || !Number.isSafeInteger(file.size) || file.size <= 0) {
      throw new Error('Modrinth no devolvió un tamaño y hash verificables para el archivo del modpack.');
    }

    const cacheDir = path.join(getCacheDir(), 'modpacks');
    await fs.mkdir(cacheDir, { recursive: true });
    const safeVersionId = String(selected.id || 'latest').replace(/[^a-z0-9._-]/gi, '_');
    const archivePath = path.join(cacheDir, `${safeProjectId}-${safeVersionId}.mrpack`);
    await fs.rm(archivePath, { force: true }).catch(() => {});
    await downloadFile(file.url, archivePath, file.hashes, file.size);

    return await importModpack(archivePath);
  } catch (error: any) {
    return { success: false, error: error.message || 'No se pudo instalar el modpack de Modrinth' };
  }
}

// Minimal ZIP parser for .mrpack files
interface ZipEntry {
  name: string;
  data: Buffer;
}

function parseZipEntries(buffer: Buffer): ZipEntry[] {
  const entries: ZipEntry[] = [];

  // Find End of Central Directory record
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= 0; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset === -1) return entries;

  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);
  const cdCount = buffer.readUInt16LE(eocdOffset + 10);

  let offset = cdOffset;
  for (let i = 0; i < cdCount; i++) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) break;

    const compressionMethod = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localHeaderOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.slice(offset + 46, offset + 46 + nameLength).toString('utf-8');

    // Read from local file header
    if (buffer.readUInt32LE(localHeaderOffset) === 0x04034b50) {
      const localNameLength = buffer.readUInt16LE(localHeaderOffset + 26);
      const localExtraLength = buffer.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + localNameLength + localExtraLength;

      const compressedData = buffer.slice(dataStart, dataStart + compressedSize);
      if (compressionMethod === 0) {
        entries.push({ name, data: compressedData.slice(0, uncompressedSize) });
      } else if (compressionMethod === 8) {
        try {
          entries.push({ name, data: inflateRawSync(compressedData) });
        } catch (error) {
          console.warn(`[ModpackManager] No se pudo descomprimir ${name}:`, error);
        }
      }
    }

    offset += 46 + nameLength + extraLength + commentLength;
  }

  return entries;
}

export function registerModpackManagerIpc(): void {
  ipcMain.handle('modpacks:importDialog', async () => {
    try {
      const selection = await dialog.showOpenDialog({
        properties: ['openFile'],
        filters: [{ name: 'Modpacks', extensions: ['mrpack', 'zip'] }],
      });
      if (selection.canceled || !selection.filePaths[0]) return { success: false, canceled: true };
      return await importModpack(selection.filePaths[0]);
    } catch (error: any) {
      return { success: false, error: error.message || 'No se pudo importar el modpack.' };
    }
  });

  ipcMain.handle('modpacks:import', async (_event, filePath: string) => {
    try {
      return await importModpack(filePath);
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('modpacks:export', async (_event, instanceId: string, outputPath: string) => {
    try {
      return await exportModpack(instanceId, outputPath);
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('modpacks:search', async (_event, query: string, sort?: ModpackSearchSort, category?: string) => {
    try {
      const result = await searchModpacks(query, sort, category);
      if (!result.success) throw new Error(result.error || 'No se pudo buscar en Modrinth');
      return result.results || [];
    } catch (error: any) {
      throw new Error(error.message || 'No se pudo buscar en Modrinth');
    }
  });

  ipcMain.handle('modpacks:getVersions', async (_event, projectId: string) => {
    const result = await getModrinthModpackVersions(projectId);
    if (!result.success) throw new Error(result.error || 'No se pudieron cargar las versiones del modpack.');
    return result.versions || [];
  });

  ipcMain.handle('modpacks:installFromModrinth', async (_event, projectId: string, versionId?: string) => {
    return await installModrinthModpack(projectId, versionId);
  });
}

