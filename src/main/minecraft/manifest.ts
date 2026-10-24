/**
 * NovaCraft Launcher - Minecraft Version Manifest Manager
 * Handles fetching, caching, and parsing of Mojang version manifests and packages.
 */

import * as fs from 'fs';
import * as path from 'path';
import * as https from 'https';
import * as http from 'http';
import { ipcMain } from 'electron';
import {
  VersionManifest,
  VersionManifestEntry,
  VersionPackage,
  InstalledVersion,
} from './types';
import {
  getCacheDir,
  getVersionsDir,
  ensureDir,
} from './paths';

const MOJANG_MANIFEST_URL = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const MANIFEST_CACHE_FILE = 'version_manifest_v2.json';
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

/**
 * Robust HTTP/HTTPS GET request that resolves to parsed JSON.
 * Supports redirects and timeout handling.
 */
export function fetchJson<T>(url: string, timeoutMs: number = 15000): Promise<T> {
  return new Promise((resolve, reject) => {
    const parsedUrl = new URL(url);
    const client = parsedUrl.protocol === 'https:' ? https : http;

    const request = client.get(
      url,
      {
        headers: {
          'User-Agent': 'NovaCraft-Launcher/1.0.0 (https://github.com/novacraft)',
          Accept: 'application/json',
        },
      },
      (res) => {
        // Handle HTTP redirects (301, 302, 307, 308)
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          const redirectUrl = new URL(res.headers.location, url).toString();
          fetchJson<T>(redirectUrl, timeoutMs).then(resolve).catch(reject);
          return;
        }

        if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
          reject(new Error(`Error de red al consultar ${url}: Código de estado HTTP ${res.statusCode}`));
          res.resume();
          return;
        }

        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          try {
            const rawBody = Buffer.concat(chunks).toString('utf-8');
            const data = JSON.parse(rawBody) as T;
            resolve(data);
          } catch (err) {
            reject(new Error(`Error al procesar la respuesta JSON de ${url}: ${(err as Error).message}`));
          }
        });
      }
    );

    request.setTimeout(timeoutMs, () => {
      request.destroy();
      reject(new Error(`Tiempo de espera agotado al conectar con ${url}`));
    });

    request.on('error', (err) => {
      reject(new Error(`Error de conexión con ${url}: ${err.message}`));
    });
  });
}

/**
 * Returns the cached or freshly fetched Mojang version manifest.
 *
 * @param forceRefresh When true, bypasses local cache and fetches directly from Mojang.
 */
export async function getManifest(forceRefresh: boolean = false): Promise<VersionManifest> {
  const cacheDir = getCacheDir();
  await ensureDir(cacheDir);
  const cacheFilePath = path.join(cacheDir, MANIFEST_CACHE_FILE);

  let cachedManifest: VersionManifest | null = null;
  let cacheValid = false;

  try {
    if (fs.existsSync(cacheFilePath)) {
      const stats = await fs.promises.stat(cacheFilePath);
      const isFresh = Date.now() - stats.mtimeMs < CACHE_TTL_MS;
      const raw = await fs.promises.readFile(cacheFilePath, 'utf-8');
      cachedManifest = JSON.parse(raw) as VersionManifest;
      if (isFresh && !forceRefresh) {
        cacheValid = true;
      }
    }
  } catch (err) {
    // If reading cache fails, proceed with fetching fresh manifest
    console.warn('[Manifest] Error al leer el archivo de caché local:', err);
  }

  if (cacheValid && cachedManifest) {
    return cachedManifest;
  }

  try {
    console.log('[Manifest] Descargando manifiesto de versiones de Mojang...');
    const freshManifest = await fetchJson<VersionManifest>(MOJANG_MANIFEST_URL);

    // Save to cache asynchronously
    try {
      await fs.promises.writeFile(cacheFilePath, JSON.stringify(freshManifest, null, 2), 'utf-8');
    } catch (writeErr) {
      console.warn('[Manifest] No se pudo guardar el manifiesto en caché:', writeErr);
    }

    return freshManifest;
  } catch (fetchErr) {
    console.error('[Manifest] Error al descargar el manifiesto:', fetchErr);
    // If network fails but cached manifest is available (even if expired), return cache
    if (cachedManifest) {
      console.warn('[Manifest] Utilizando versión en caché debido a error de conexión');
      return cachedManifest;
    }

    throw new Error(
      `No se pudo obtener el manifiesto de versiones de Minecraft y no hay copia en caché disponible: ${
        (fetchErr as Error).message
      }`
    );
  }
}

/**
 * Fetches the detailed version package JSON for a specific version ID.
 * Checks local version directory cache first, otherwise fetches from manifest URL and caches it.
 *
 * @param versionId The Minecraft version ID (e.g. "1.20.4", "24w14a")
 */
export async function getVersionInfo(versionId: string): Promise<VersionPackage> {
  if (!versionId || typeof versionId !== 'string') {
    throw new Error('Identificador de versión inválido');
  }

  const versionsDir = getVersionsDir();
  const versionFolder = path.join(versionsDir, versionId);
  const localJsonPath = path.join(versionFolder, `${versionId}.json`);

  // Check if already stored locally
  try {
    if (fs.existsSync(localJsonPath)) {
      const content = await fs.promises.readFile(localJsonPath, 'utf-8');
      const parsed = JSON.parse(content) as VersionPackage;
      if (parsed.id === versionId) {
        return parsed;
      }
    }
  } catch (readErr) {
    console.warn(`[Manifest] Error al leer el paquete local de la versión ${versionId}:`, readErr);
  }

  // Find URL in manifest
  const manifest = await getManifest();
  const entry = manifest.versions.find((v: VersionManifestEntry) => v.id === versionId);

  if (!entry) {
    throw new Error(`La versión ${versionId} no fue encontrada en el manifiesto oficial de Mojang`);
  }

  console.log(`[Manifest] Descargando información de paquete para versión ${versionId}...`);
  const versionPackage = await fetchJson<VersionPackage>(entry.url);

  // Cache version package in versions/<versionId>/<versionId>.json
  try {
    await ensureDir(versionFolder);
    await fs.promises.writeFile(localJsonPath, JSON.stringify(versionPackage, null, 2), 'utf-8');
  } catch (cacheErr) {
    console.warn(`[Manifest] No se pudo guardar en caché el archivo ${versionId}.json:`, cacheErr);
  }

  return versionPackage;
}

/**
 * Scans the local versions directory and returns all installed versions with metadata.
 */
export async function getInstalledVersions(): Promise<InstalledVersion[]> {
  const versionsDir = getVersionsDir();
  if (!fs.existsSync(versionsDir)) {
    return [];
  }

  const installed: InstalledVersion[] = [];

  try {
    const entries = await fs.promises.readdir(versionsDir, { withFileTypes: true });

    for (const entry of entries) {
      if (!entry.isDirectory()) {
        continue;
      }

      const versionId = entry.name;
      const versionDirPath = path.join(versionsDir, versionId);
      const versionJsonPath = path.join(versionDirPath, `${versionId}.json`);
      const clientJarPath = path.join(versionDirPath, `${versionId}.jar`);

      if (!fs.existsSync(versionJsonPath)) {
        continue;
      }

      try {
        const stats = await fs.promises.stat(versionJsonPath);
        const jsonContent = await fs.promises.readFile(versionJsonPath, 'utf-8');
        const parsed = JSON.parse(jsonContent) as VersionPackage;
        const hasJar = fs.existsSync(clientJarPath);

        let size = stats.size;
        if (hasJar) {
          const jarStats = await fs.promises.stat(clientJarPath);
          size += jarStats.size;
        }

        installed.push({
          id: parsed.id || versionId,
          type: parsed.type || 'unknown',
          releaseTime: parsed.releaseTime,
          installedAt: stats.ctime.toISOString(),
          hasClientJar: hasJar,
          size,
          path: versionDirPath,
        });
      } catch (parseErr) {
        console.warn(`[Manifest] Error al leer versión local ${versionId}:`, parseErr);
      }
    }
  } catch (readErr) {
    console.error('[Manifest] Error al escanear directorio de versiones instaladas:', readErr);
  }

  // Sort by release time or installation time descending
  installed.sort((a, b) => {
    const timeA = a.releaseTime ? new Date(a.releaseTime).getTime() : 0;
    const timeB = b.releaseTime ? new Date(b.releaseTime).getTime() : 0;
    return timeB - timeA;
  });

  return installed;
}

/**
 * Registers all manifest-related Electron IPC handlers.
 */
export function registerManifestIpc(): void {
  ipcMain.handle('versions:getManifest', async (_event, forceRefresh?: boolean) => {
    try {
      return await getManifest(forceRefresh);
    } catch (error) {
      console.error('[IPC versions:getManifest] Error:', error);
      throw error;
    }
  });

  ipcMain.handle('versions:getVersionInfo', async (_event, versionId: string) => {
    try {
      return await getVersionInfo(versionId);
    } catch (error) {
      console.error(`[IPC versions:getVersionInfo] Error para versión ${versionId}:`, error);
      throw error;
    }
  });

  ipcMain.handle('versions:getInstalledVersions', async () => {
    try {
      return await getInstalledVersions();
    } catch (error) {
      console.error('[IPC versions:getInstalledVersions] Error:', error);
      throw error;
    }
  });
}
