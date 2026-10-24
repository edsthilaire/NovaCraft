/**
 * Installs a per-user Eclipse Temurin runtime when the selected Minecraft
 * version requires a Java major version that is not already available.
 */

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as https from 'https';
import * as path from 'path';
import { Transform } from 'stream';
import { pipeline } from 'stream/promises';
import { ensureDir, getUserDataDir } from '../minecraft/paths';
import { extractZip } from '../utils/zip';
import { validateJava } from './detector';

export interface JavaRuntimeProgress {
  majorVersion: number;
  stage: 'downloading' | 'verifying' | 'installing';
  downloadedBytes?: number;
  totalBytes?: number;
}

export type JavaRuntimeProgressCallback = (progress: JavaRuntimeProgress) => void;

interface AdoptiumPackage {
  binary?: {
    package?: {
      checksum?: string;
      link?: string;
      size?: number;
    };
  };
}

const API_HOST = 'api.adoptium.net';
const DOWNLOAD_HOSTS = new Set([
  'github.com',
  'release-assets.githubusercontent.com',
  'objects.githubusercontent.com',
]);
const MAX_REDIRECTS = 5;

function assertHttpsUrl(value: string, allowedHosts: Set<string>): URL {
  const url = new URL(value);
  if (url.protocol !== 'https:' || !allowedHosts.has(url.hostname.toLowerCase())) {
    throw new Error('La descarga de Java apuntó a un servidor no permitido.');
  }
  return url;
}

function requestJson(urlValue: string, redirects = 0): Promise<AdoptiumPackage[]> {
  const url = assertHttpsUrl(urlValue, new Set([API_HOST]));
  return new Promise((resolve, reject) => {
    const request = https.get(
      url,
      { headers: { Accept: 'application/json', 'User-Agent': 'NovaCraft-Launcher' } },
      (response) => {
        if (response.statusCode && response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
          response.resume();
          if (redirects >= MAX_REDIRECTS) return reject(new Error('Demasiadas redirecciones al consultar Java.'));
          const nextUrl = new URL(response.headers.location, url).toString();
          requestJson(nextUrl, redirects + 1).then(resolve, reject);
          return;
        }

        if (response.statusCode !== 200) {
          response.resume();
          reject(new Error(`Adoptium respondió HTTP ${response.statusCode ?? 'desconocido'}.`));
          return;
        }

        const chunks: Buffer[] = [];
        let received = 0;
        response.on('data', (chunk: Buffer) => {
          received += chunk.length;
          if (received > 2 * 1024 * 1024) {
            request.destroy(new Error('La respuesta de Adoptium es demasiado grande.'));
            return;
          }
          chunks.push(chunk);
        });
        response.on('end', () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')) as AdoptiumPackage[]);
          } catch {
            reject(new Error('Adoptium devolvió información de Java inválida.'));
          }
        });
        response.on('error', reject);
      }
    );

    request.setTimeout(30000, () => request.destroy(new Error('Se agotó el tiempo al consultar Adoptium.')));
    request.on('error', reject);
  });
}

function downloadPackage(
  urlValue: string,
  destination: string,
  expectedSize: number,
  onProgress: JavaRuntimeProgressCallback | undefined,
  majorVersion: number,
  redirects = 0
): Promise<void> {
  const url = assertHttpsUrl(urlValue, DOWNLOAD_HOSTS);
  return new Promise((resolve, reject) => {
    const request = https.get(url, { headers: { 'User-Agent': 'NovaCraft-Launcher' } }, async (response) => {
      if (response.statusCode && response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
        response.resume();
        if (redirects >= MAX_REDIRECTS) return reject(new Error('Demasiadas redirecciones al descargar Java.'));
        try {
          await downloadPackage(
            new URL(response.headers.location, url).toString(),
            destination,
            expectedSize,
            onProgress,
            majorVersion,
            redirects + 1
          );
          resolve();
        } catch (error) {
          reject(error);
        }
        return;
      }

      if (response.statusCode !== 200) {
        response.resume();
        reject(new Error(`No se pudo descargar Java (HTTP ${response.statusCode ?? 'desconocido'}).`));
        return;
      }

      let downloadedBytes = 0;
      const totalBytes = Number(response.headers['content-length']) || expectedSize;
      const progressStream = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          downloadedBytes += chunk.length;
          onProgress?.({ majorVersion, stage: 'downloading', downloadedBytes, totalBytes });
          callback(null, chunk);
        },
      });

      try {
        await pipeline(response, progressStream, fs.createWriteStream(destination));
        if (downloadedBytes !== expectedSize) {
          throw new Error(`La descarga de Java quedó incompleta (${downloadedBytes} de ${expectedSize} bytes).`);
        }
        resolve();
      } catch (error) {
        reject(error);
      }
    });

    request.setTimeout(30000, () => request.destroy(new Error('Se agotó el tiempo al descargar Java.')));
    request.on('error', reject);
  });
}

async function sha256File(filePath: string): Promise<string> {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(filePath)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

async function locateJavaHome(stagingDir: string): Promise<string | null> {
  const direct = path.join(stagingDir, 'bin', 'java.exe');
  if (fs.existsSync(direct)) return stagingDir;

  const entries = await fs.promises.readdir(stagingDir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const candidateHome = path.join(stagingDir, entry.name);
    if (fs.existsSync(path.join(candidateHome, 'bin', 'java.exe'))) return candidateHome;
  }
  return null;
}

/** Downloads, SHA-256 verifies, extracts, and validates a private Temurin JRE. */
export async function ensureJavaRuntime(
  majorVersion: number,
  onProgress?: JavaRuntimeProgressCallback
): Promise<string> {
  if (process.platform !== 'win32') {
    throw new Error(`Esta versión de Minecraft necesita Java ${majorVersion}. La instalación automática está preparada para Windows.`);
  }

  const runtimeRoot = path.join(getUserDataDir(), 'runtime');
  const runtimeHome = path.join(runtimeRoot, `temurin-${majorVersion}`);
  const javaExecutable = path.join(runtimeHome, 'bin', 'java.exe');
  if (fs.existsSync(javaExecutable)) {
    const existing = await validateJava(javaExecutable);
    if (existing.valid && existing.installation?.majorVersion === majorVersion) return javaExecutable;
  }

  await ensureDir(runtimeRoot);
  const zipPath = path.join(runtimeRoot, `.temurin-${majorVersion}.download.zip`);
  const stagingDir = path.join(runtimeRoot, `.temurin-${majorVersion}.staging`);

  try {
    onProgress?.({ majorVersion, stage: 'downloading' });
    const apiUrl = `https://${API_HOST}/v3/assets/latest/${majorVersion}/hotspot?architecture=x64&image_type=jre&os=windows&vendor=eclipse`;
    const assets = await requestJson(apiUrl);
    const archive = assets[0]?.binary?.package;
    if (!archive?.link || !archive.checksum || !Number.isSafeInteger(archive.size) || archive.size! <= 0) {
      throw new Error(`Adoptium no tiene un JRE de Windows x64 disponible para Java ${majorVersion}.`);
    }
    if (!/^[a-f0-9]{64}$/i.test(archive.checksum)) {
      throw new Error('Adoptium devolvió un SHA-256 inválido para Java.');
    }

    await fs.promises.rm(zipPath, { force: true });
    await fs.promises.rm(stagingDir, { recursive: true, force: true });
    await downloadPackage(archive.link, zipPath, archive.size!, onProgress, majorVersion);

    onProgress?.({ majorVersion, stage: 'verifying' });
    const actualHash = await sha256File(zipPath);
    if (actualHash.toLowerCase() !== archive.checksum.toLowerCase()) {
      throw new Error('La verificación SHA-256 del runtime de Java falló; el archivo descargado fue rechazado.');
    }

    onProgress?.({ majorVersion, stage: 'installing' });
    await ensureDir(stagingDir);
    await extractZip(zipPath, stagingDir);
    const extractedHome = await locateJavaHome(stagingDir);
    if (!extractedHome) throw new Error('El archivo descargado no contiene java.exe.');

    const validation = await validateJava(path.join(extractedHome, 'bin', 'java.exe'));
    if (!validation.valid || validation.installation?.majorVersion !== majorVersion) {
      throw new Error(`El runtime descargado no es Java ${majorVersion}.`);
    }

    await fs.promises.rm(runtimeHome, { recursive: true, force: true });
    await fs.promises.rename(extractedHome, runtimeHome);
    return javaExecutable;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Minecraft necesita Java ${majorVersion}. No se pudo preparar automáticamente: ${reason}`);
  } finally {
    await fs.promises.rm(zipPath, { force: true }).catch(() => undefined);
    await fs.promises.rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
