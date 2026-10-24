import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { getUserDataDir, ensureDir } from './paths';

const RELEASE_URL = 'https://authlib-injector.yushi.moe/artifact/latest.json';
const TRUSTED_DOWNLOAD_HOST = 'authlib-injector.yushi.moe';
const REQUEST_TIMEOUT_MS = 20_000;

interface ReleaseInfo {
  version: string;
  download_url: string;
  checksums: { sha256: string };
}

export interface AuthlibRuntime {
  jarPath: string;
  apiRoot: string;
  prefetchedMetadata: string;
}

export function normalizeAuthlibApiRoot(raw: string): string {
  let parsed: URL;
  try { parsed = new URL(raw); }
  catch { throw new Error('El servidor de autenticación externa no tiene una dirección válida.'); }
  const allowed = new Set([
    'https://littleskin.cn/api/yggdrasil',
    'https://littleskin.cn/api/yggdrasil/',
    'https://account.ely.by/api/authlib-injector',
    'https://account.ely.by/api/authlib-injector/',
  ]);
  const normalized = `${parsed.origin}${parsed.pathname}`;
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.search || parsed.hash || !allowed.has(normalized)) {
    throw new Error('NovaCraft rechazó la dirección del servicio externo por seguridad.');
  }
  return normalized.endsWith('/') ? normalized : `${normalized}/`;
}

export async function resolveAuthlibRuntime(
  apiRoot: string,
  metadata: Record<string, unknown>,
  offlineMode = false
): Promise<AuthlibRuntime> {
  const safeApiRoot = normalizeAuthlibApiRoot(apiRoot);
  if (!metadata || typeof metadata !== 'object' || !metadata.meta || typeof metadata.meta !== 'object') {
    throw new Error('No se guardaron metadatos válidos del servicio externo. Inicia sesión en línea otra vez.');
  }
  const encodedMetadata = Buffer.from(JSON.stringify(metadata), 'utf8').toString('base64');
  if (encodedMetadata.length > 350_000) throw new Error('Los metadatos del servicio externo superan el límite permitido.');

  const runtimeDir = path.join(getUserDataDir(), 'authlib-injector');
  const jarPath = path.join(runtimeDir, 'authlib-injector.jar');
  await ensureDir(runtimeDir);

  if (offlineMode) {
    try {
      const stat = await fs.promises.stat(jarPath);
      if (stat.isFile() && stat.size > 100_000) {
        return { jarPath, apiRoot: safeApiRoot, prefetchedMetadata: encodedMetadata };
      }
    } catch { /* explain below */ }
    throw new Error('Falta authlib-injector para este servicio. Conéctate a Internet y juega una vez para prepararlo antes del modo sin conexión.');
  }

  const release = await fetchRelease();
  const existingHash = await hashFileIfExists(jarPath);
  if (existingHash === release.checksums.sha256.toLowerCase()) {
    return { jarPath, apiRoot: safeApiRoot, prefetchedMetadata: encodedMetadata };
  }

  const artifactUrl = new URL(release.download_url);
  if (artifactUrl.protocol !== 'https:' || artifactUrl.hostname !== TRUSTED_DOWNLOAD_HOST) {
    throw new Error('La descarga de authlib-injector fue rechazada porque su origen no es confiable.');
  }
  const response = await fetch(artifactUrl, {
    headers: { 'User-Agent': 'NovaCraft-Launcher/1.0', Accept: 'application/java-archive, application/octet-stream' },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    redirect: 'error',
  });
  if (!response.ok || !response.url.startsWith('https://')) {
    throw new Error(`No se pudo descargar authlib-injector (HTTP ${response.status}).`);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length < 100_000 || bytes.length > 20_000_000) throw new Error('El archivo de authlib-injector tiene un tamaño inesperado.');
  const digest = crypto.createHash('sha256').update(bytes).digest('hex');
  if (digest !== release.checksums.sha256.toLowerCase()) {
    throw new Error('La verificación SHA-256 de authlib-injector falló. Se canceló la instalación por seguridad.');
  }

  const tempPath = `${jarPath}.${process.pid}.${Date.now()}.tmp`;
  await fs.promises.writeFile(tempPath, bytes, { flag: 'wx' });
  try {
    await fs.promises.rename(tempPath, jarPath);
  } catch (error) {
    await fs.promises.rm(jarPath, { force: true }).catch(() => {});
    await fs.promises.rename(tempPath, jarPath);
  }
  return { jarPath, apiRoot: safeApiRoot, prefetchedMetadata: encodedMetadata };
}

async function fetchRelease(): Promise<ReleaseInfo> {
  const response = await fetch(RELEASE_URL, {
    headers: { 'User-Agent': 'NovaCraft-Launcher/1.0', Accept: 'application/json' },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    redirect: 'error',
  });
  if (!response.ok) throw new Error(`No se pudo comprobar authlib-injector (HTTP ${response.status}).`);
  const release = await response.json() as ReleaseInfo;
  if (
    typeof release.version !== 'string' ||
    typeof release.download_url !== 'string' ||
    !/^[a-f0-9]{64}$/i.test(release.checksums?.sha256 || '')
  ) throw new Error('La información de la versión de authlib-injector no pasó la validación.');
  return release;
}

async function hashFileIfExists(filePath: string): Promise<string | null> {
  try {
    const data = await fs.promises.readFile(filePath);
    return crypto.createHash('sha256').update(data).digest('hex');
  } catch { return null; }
}
