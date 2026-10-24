/**
 * NovaCraft Launcher - Minecraft Assets & Libraries Downloader
 * Downloads client jars, libraries, asset indexes, and asset objects with
 * platform rule evaluation, SHA1 verification, caching, and progress reporting.
 */

import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import * as https from 'https';
import * as http from 'http';
import { BrowserWindow } from 'electron';
import {
  DownloadArtifact,
  Library,
  LibraryRule,
  VersionPackage,
  AssetIndex,
  VersionDownloadProgress,
  VerificationResult,
} from './types';
import {
  getDefaultGameDir,
  getVersionsDir,
  getLibrariesDir,
  getAssetsDir,
  ensureDir,
} from './paths';
import { getVersionInfo, fetchJson } from './manifest';

interface FileDownloadTask {
  url: string;
  destPath: string;
  sha1?: string;
  size?: number;
  displayName: string;
}

/**
 * Normalizes platform OS name to match Mojang rule naming:
 * 'win32' -> 'windows', 'darwin' -> 'osx', others -> 'linux'
 */
export function getCurrentPlatformName(): 'windows' | 'osx' | 'linux' {
  if (process.platform === 'win32') return 'windows';
  if (process.platform === 'darwin') return 'osx';
  return 'linux';
}

/** Default feature set when the launcher does not request demo, custom resolution, or Quick Play. */
export const DEFAULT_LAUNCHER_FEATURES: Record<string, boolean> = {
  is_demo_user: false,
  has_custom_resolution: false,
  has_quick_plays_support: false,
  is_quick_play_singleplayer: false,
  is_quick_play_multiplayer: false,
  is_quick_play_realms: false,
};

/**
 * Checks whether a library or version argument rule allows it on the current platform and feature set.
 */
export function checkLibraryRules(
  rules?: LibraryRule[],
  features: Record<string, boolean> = DEFAULT_LAUNCHER_FEATURES
): boolean {
  if (!rules || rules.length === 0) {
    return true;
  }

  const currentOs = getCurrentPlatformName();
  let allowed = false;

  for (const rule of rules) {
    let applies = true;

    if (rule.os) {
      if (rule.os.name && rule.os.name !== currentOs) {
        applies = false;
      }
      if (rule.os.arch && rule.os.arch !== process.arch) {
        applies = false;
      }
    }

    if (rule.features) {
      for (const [key, requiredValue] of Object.entries(rule.features)) {
        if (features[key] !== requiredValue) applies = false;
      }
    }

    if (applies) {
      allowed = rule.action === 'allow';
    }
  }

  return allowed;
}

/**
 * Converts a Maven identifier (group:artifact:version[:classifier][@ext]) into relative file path.
 */
export function mavenCoordinateToPath(coordinate: string): string {
  const parts = coordinate.split(':');
  if (parts.length < 3) {
    throw new Error(`Coordenada Maven inválida: ${coordinate}`);
  }

  const group = parts[0].replace(/\./g, '/');
  const artifact = parts[1];
  let version = parts[2];
  let classifier = '';
  let extension = 'jar';

  if (parts.length >= 4) {
    const remaining = parts.slice(3).join(':');
    if (remaining.includes('@')) {
      const atSplit = remaining.split('@');
      classifier = atSplit[0];
      extension = atSplit[1] || 'jar';
    } else {
      classifier = remaining;
    }
  } else if (version.includes('@')) {
    const atSplit = version.split('@');
    version = atSplit[0];
    extension = atSplit[1] || 'jar';
  }

  const filename = `${artifact}-${version}${classifier ? `-${classifier}` : ''}.${extension}`;
  return path.join(group, artifact, version, filename);
}

/**
 * Resolves the absolute path for a library file.
 */
export function getLibraryPath(lib: Library, baseGameDir: string = getDefaultGameDir()): string {
  const librariesDir = getLibrariesDir(baseGameDir);

  if (lib.downloads?.artifact?.path) {
    return path.join(librariesDir, lib.downloads.artifact.path.split('/').join(path.sep));
  }

  const relativePath = mavenCoordinateToPath(lib.name);
  return path.join(librariesDir, relativePath);
}

/**
 * Extracts platform-specific native download artifact for the current OS.
 */
export function getNativesForPlatform(lib: Library): DownloadArtifact | null {
  if (!lib.natives) {
    // Modern versions include natives directly in library classifiers or names
    if (lib.downloads?.classifiers) {
      const osName = getCurrentPlatformName();
      const archStr = process.arch === 'x64' ? '64' : '32';

      const candidates = [
        `natives-${osName}`,
        `natives-${osName}-${archStr}`,
        `natives-${osName}-x86_64`,
        `natives-${osName}-arm64`,
      ];

      for (const candidate of candidates) {
        if (lib.downloads.classifiers[candidate]) {
          return lib.downloads.classifiers[candidate];
        }
      }
    }
    return null;
  }

  const currentOs = getCurrentPlatformName();
  const nativeClassifierTemplate = lib.natives[currentOs];
  if (!nativeClassifierTemplate) {
    return null;
  }

  const archStr = process.arch === 'x64' ? '64' : '32';
  const classifier = nativeClassifierTemplate.replace('${arch}', archStr);

  if (lib.downloads?.classifiers && lib.downloads.classifiers[classifier]) {
    return lib.downloads.classifiers[classifier];
  }

  return null;
}

/**
 * Calculates SHA1 hash of a file.
 */
export async function calculateSha1(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha1');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', (err) => reject(err));
  });
}

/**
 * Checks if a file exists, has expected size, and matches SHA1 hash.
 */
async function isFileValid(filePath: string, expectedSha1?: string, expectedSize?: number): Promise<boolean> {
  try {
    if (!fs.existsSync(filePath)) {
      return false;
    }

    const stats = await fs.promises.stat(filePath);
    if (expectedSize !== undefined && expectedSize > 0 && stats.size !== expectedSize) {
      return false;
    }

    if (expectedSha1) {
      const calculatedHash = await calculateSha1(filePath);
      return calculatedHash.toLowerCase() === expectedSha1.toLowerCase();
    }

    return true;
  } catch {
    return false;
  }
}

/**
 * Direct file download helper with retry and atomic rename.
 */
function downloadFileDirect(
  url: string,
  destPath: string,
  expectedSha1?: string,
  expectedSize?: number,
  timeoutMs: number = 30000
): Promise<void> {
  return new Promise((resolve, reject) => {
    const tmpPath = `${destPath}.tmp_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

    ensureDir(path.dirname(destPath))
      .then(() => {
        const parsedUrl = new URL(url);
        const client = parsedUrl.protocol === 'https:' ? https : http;

        const request = client.get(
          url,
          {
            headers: {
              'User-Agent': 'NovaCraft-Launcher/1.0.0 (https://github.com/novacraft)',
            },
          },
          (res: http.IncomingMessage) => {
            if (
              res.statusCode &&
              res.statusCode >= 300 &&
              res.statusCode < 400 &&
              res.headers.location
            ) {
              const redirectUrl = new URL(res.headers.location, url).toString();
              downloadFileDirect(redirectUrl, destPath, expectedSha1, expectedSize, timeoutMs)
                .then(resolve)
                .catch(reject);
              return;
            }

            if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
              reject(
                new Error(
                  `Error HTTP al descargar ${url}: Código de estado ${res.statusCode}`
                )
              );
              res.resume();
              return;
            }

            const fileStream = fs.createWriteStream(tmpPath);
            const sha1Hash = crypto.createHash('sha1');

            res.on('data', (chunk: Buffer) => {
              fileStream.write(chunk);
              sha1Hash.update(chunk);
            });

            res.on('end', async () => {
              fileStream.end(async () => {
                try {
                  const finalHash = sha1Hash.digest('hex');
                  if (expectedSha1 && finalHash.toLowerCase() !== expectedSha1.toLowerCase()) {
                    await fs.promises.unlink(tmpPath).catch(() => {});
                    reject(
                      new Error(
                        `Verificación SHA1 fallida para ${path.basename(
                          destPath
                        )}. Esperado: ${expectedSha1}, Obtenido: ${finalHash}`
                      )
                    );
                    return;
                  }

                  if (fs.existsSync(destPath)) {
                    await fs.promises.unlink(destPath).catch(() => {});
                  }
                  await fs.promises.rename(tmpPath, destPath);
                  resolve();
                } catch (err) {
                  await fs.promises.unlink(tmpPath).catch(() => {});
                  reject(err);
                }
              });
            });

            res.on('error', async (err) => {
              fileStream.close();
              await fs.promises.unlink(tmpPath).catch(() => {});
              reject(err);
            });
          }
        );

        request.setTimeout(timeoutMs, () => {
          request.destroy();
          reject(new Error(`Tiempo de espera agotado al descargar ${url}`));
        });

        request.on('error', async (err) => {
          await fs.promises.unlink(tmpPath).catch(() => {});
          reject(err);
        });
      })
      .catch(reject);
  });
}

/**
 * Downloads all required files for a Minecraft version:
 * client JAR, allowed libraries, platform natives, asset index, and asset objects.
 *
 * @param versionId The Minecraft version ID
 * @param onProgress Callback receiving progress updates
 * @param baseGameDir Optional custom game directory (defaults to .minecraft in userData)
 */
export async function downloadVersion(
  versionId: string,
  onProgress?: (progress: VersionDownloadProgress) => void,
  baseGameDir: string = getDefaultGameDir()
): Promise<void> {
  console.log(`[Assets] Iniciando descarga completa para versión ${versionId}...`);

  const versionPackage = await getVersionInfo(versionId);
  const versionsDir = getVersionsDir(baseGameDir);
  const versionFolder = path.join(versionsDir, versionId);
  await ensureDir(versionFolder);

  const clientJarPath = path.join(versionFolder, `${versionId}.jar`);
  const assetsDir = getAssetsDir(baseGameDir);
  const indexesDir = path.join(assetsDir, 'indexes');
  const objectsDir = path.join(assetsDir, 'objects');
  await ensureDir(indexesDir);
  await ensureDir(objectsDir);

  const tasks: FileDownloadTask[] = [];

  // 1. Client JAR
  if (versionPackage.downloads?.client) {
    tasks.push({
      url: versionPackage.downloads.client.url,
      destPath: clientJarPath,
      sha1: versionPackage.downloads.client.sha1,
      size: versionPackage.downloads.client.size,
      displayName: `client-${versionId}.jar`,
    });
  }

  // 2. Libraries & Natives
  for (const lib of versionPackage.libraries) {
    if (!checkLibraryRules(lib.rules)) {
      continue;
    }

    // Main library artifact
    if (lib.downloads?.artifact) {
      const libPath = getLibraryPath(lib, baseGameDir);
      tasks.push({
        url: lib.downloads.artifact.url,
        destPath: libPath,
        sha1: lib.downloads.artifact.sha1,
        size: lib.downloads.artifact.size,
        displayName: path.basename(libPath),
      });
    } else if (lib.name && !lib.natives) {
      // Maven repository fallback if downloads artifact not specified
      const relative = mavenCoordinateToPath(lib.name);
      const libPath = path.join(getLibrariesDir(baseGameDir), relative);
      const baseUrl = lib.url || 'https://libraries.minecraft.net/';
      const url = `${baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`}${relative.replace(/\\/g, '/')}`;
      tasks.push({
        url,
        destPath: libPath,
        displayName: path.basename(libPath),
      });
    }

    // Native classifiers for current platform
    const nativeArtifact = getNativesForPlatform(lib);
    if (nativeArtifact) {
      let nativePath: string;
      if (nativeArtifact.path) {
        nativePath = path.join(getLibrariesDir(baseGameDir), nativeArtifact.path.split('/').join(path.sep));
      } else {
        const baseCoord = lib.name;
        nativePath = path.join(getLibrariesDir(baseGameDir), `${baseCoord}-native.jar`);
      }

      tasks.push({
        url: nativeArtifact.url,
        destPath: nativePath,
        sha1: nativeArtifact.sha1,
        size: nativeArtifact.size,
        displayName: path.basename(nativePath),
      });
    }
  }

  // 3. Asset Index
  const assetIndex = versionPackage.assetIndex;
  const assetIndexFilePath = path.join(indexesDir, `${assetIndex.id}.json`);
  let assetIndexContent: AssetIndex | null = null;

  const isIndexCached = await isFileValid(assetIndexFilePath, assetIndex.sha1, assetIndex.size);
  if (!isIndexCached) {
    console.log(`[Assets] Descargando índice de recursos: ${assetIndex.id}...`);
    await downloadFileDirect(assetIndex.url, assetIndexFilePath, assetIndex.sha1, assetIndex.size);
  }

  try {
    const raw = await fs.promises.readFile(assetIndexFilePath, 'utf-8');
    assetIndexContent = JSON.parse(raw) as AssetIndex;
  } catch (err) {
    throw new Error(`Error al leer el índice de assets ${assetIndex.id}: ${(err as Error).message}`);
  }

  // 4. Asset Objects
  if (assetIndexContent && assetIndexContent.objects) {
    for (const [name, obj] of Object.entries(assetIndexContent.objects)) {
      const sub = obj.hash.substring(0, 2);
      const objDestPath = path.join(objectsDir, sub, obj.hash);
      const objUrl = `https://resources.download.minecraft.net/${sub}/${obj.hash}`;

      tasks.push({
        url: objUrl,
        destPath: objDestPath,
        sha1: obj.hash,
        size: obj.size,
        displayName: name,
      });
    }
  }

  console.log(`[Assets] Verificando caché de ${tasks.length} archivos requeridos...`);

  // Filter tasks: keep only files that are missing or invalid
  const downloadQueue: FileDownloadTask[] = [];
  let totalBytes = 0;
  let completedBytes = 0;
  let completedFiles = 0;

  for (const task of tasks) {
    const fileSize = task.size || 0;
    totalBytes += fileSize;

    // Fast check: existence and size
    let valid = false;
    if (fs.existsSync(task.destPath)) {
      if (fileSize > 0) {
        const stats = fs.statSync(task.destPath);
        if (stats.size === fileSize) {
          valid = true;
        }
      } else {
        valid = true;
      }
    }

    if (valid) {
      completedFiles++;
      completedBytes += fileSize;
    } else {
      downloadQueue.push(task);
    }
  }

  console.log(
    `[Assets] ${completedFiles}/${tasks.length} archivos ya están en caché. Descargando ${downloadQueue.length} restantes...`
  );

  const startTime = Date.now();
  let downloadedSinceStart = 0;

  const notifyProgress = (currentFileName: string) => {
    const elapsedSeconds = Math.max(0.001, (Date.now() - startTime) / 1000);
    const speed = Math.round(downloadedSinceStart / elapsedSeconds);

    const progress: VersionDownloadProgress = {
      totalFiles: tasks.length,
      completedFiles,
      totalBytes,
      completedBytes,
      currentFile: currentFileName,
      speed,
      status: completedFiles >= tasks.length ? 'completed' : 'downloading',
    };

    if (onProgress) {
      onProgress(progress);
    }

    try {
      const windows = BrowserWindow.getAllWindows();
      for (const win of windows) {
        if (!win.isDestroyed()) {
          win.webContents.send('minecraft:downloadProgress', progress);
        }
      }
    } catch {
      // Window notification optional
    }
  };

  notifyProgress('Iniciando descargas...');

  // Concurrent execution pool
  const CONCURRENCY = 16;
  let queueIndex = 0;

  const worker = async (): Promise<void> => {
    while (queueIndex < downloadQueue.length) {
      const currentIndex = queueIndex++;
      const task = downloadQueue[currentIndex];
      if (!task) break;

      let retries = 0;
      let success = false;
      let lastErr: Error | null = null;

      while (retries < 3 && !success) {
        try {
          notifyProgress(task.displayName);
          await downloadFileDirect(task.url, task.destPath, task.sha1, task.size);
          success = true;
        } catch (err) {
          retries++;
          lastErr = err as Error;
          await new Promise((r) => setTimeout(r, 500 * retries));
        }
      }

      if (!success) {
        throw new Error(
          `No se pudo descargar el archivo ${task.displayName} desde ${task.url}: ${lastErr?.message}`
        );
      }

      completedFiles++;
      const fSize = task.size || 0;
      completedBytes += fSize;
      downloadedSinceStart += fSize;
      notifyProgress(task.displayName);
    }
  };

  const workers = Array.from({ length: Math.min(CONCURRENCY, downloadQueue.length) }, () => worker());
  await Promise.all(workers);

  notifyProgress('Descarga completada');
  console.log(`[Assets] Descarga completada con éxito para versión ${versionId}`);
}

/**
 * Verifies that all required files for a Minecraft version exist and match their SHA1 hashes.
 */
export async function verifyInstallation(
  versionId: string,
  baseGameDir: string = getDefaultGameDir()
): Promise<VerificationResult> {
  const versionPackage = await getVersionInfo(versionId);
  const versionsDir = getVersionsDir(baseGameDir);
  const versionFolder = path.join(versionsDir, versionId);
  const clientJarPath = path.join(versionFolder, `${versionId}.jar`);
  const assetsDir = getAssetsDir(baseGameDir);

  const missingFiles: string[] = [];
  const invalidFiles: string[] = [];
  let totalFiles = 0;
  let verifiedFiles = 0;

  // 1. Client jar
  totalFiles++;
  if (!fs.existsSync(clientJarPath)) {
    missingFiles.push(clientJarPath);
  } else if (versionPackage.downloads?.client?.sha1) {
    const valid = await isFileValid(
      clientJarPath,
      versionPackage.downloads.client.sha1,
      versionPackage.downloads.client.size
    );
    if (!valid) invalidFiles.push(clientJarPath);
    else verifiedFiles++;
  } else {
    verifiedFiles++;
  }

  // 2. Libraries
  for (const lib of versionPackage.libraries) {
    if (!checkLibraryRules(lib.rules)) continue;

    if (lib.downloads?.artifact) {
      totalFiles++;
      const libPath = getLibraryPath(lib, baseGameDir);
      if (!fs.existsSync(libPath)) {
        missingFiles.push(libPath);
      } else {
        const valid = await isFileValid(
          libPath,
          lib.downloads.artifact.sha1,
          lib.downloads.artifact.size
        );
        if (!valid) invalidFiles.push(libPath);
        else verifiedFiles++;
      }
    }

    const nativeArtifact = getNativesForPlatform(lib);
    if (nativeArtifact) {
      totalFiles++;
      const nativePath = nativeArtifact.path
        ? path.join(getLibrariesDir(baseGameDir), nativeArtifact.path.split('/').join(path.sep))
        : path.join(getLibrariesDir(baseGameDir), `${lib.name}-native.jar`);

      if (!fs.existsSync(nativePath)) {
        missingFiles.push(nativePath);
      } else {
        const valid = await isFileValid(nativePath, nativeArtifact.sha1, nativeArtifact.size);
        if (!valid) invalidFiles.push(nativePath);
        else verifiedFiles++;
      }
    }
  }

  // Loader profiles inherit the asset index from their parent Minecraft version.
  // The launcher verifies every profile in the inheritance chain separately.
  if (versionPackage.assetIndex?.id) {
    totalFiles++;
    const indexFilePath = path.join(assetsDir, 'indexes', `${versionPackage.assetIndex.id}.json`);
    if (!fs.existsSync(indexFilePath)) {
      missingFiles.push(indexFilePath);
    } else {
      const valid = await isFileValid(
        indexFilePath,
        versionPackage.assetIndex.sha1,
        versionPackage.assetIndex.size
      );
      if (!valid) invalidFiles.push(indexFilePath);
      else verifiedFiles++;
    }
  } else if (!versionPackage.inheritsFrom) {
    invalidFiles.push(`Falta el índice de recursos en los metadatos de ${versionId}.`);
  }

  return {
    complete: missingFiles.length === 0 && invalidFiles.length === 0,
    missingFiles,
    invalidFiles,
    totalFiles,
    verifiedFiles,
  };
}
