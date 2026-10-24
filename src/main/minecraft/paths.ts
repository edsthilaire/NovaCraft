/**
 * NovaCraft Launcher - Core Directory & Path Utilities
 */

import * as path from 'path';
import * as fs from 'fs';
import { app } from 'electron';

/**
 * Returns the userData directory for NovaCraft Launcher.
 * Falls back to platform-appropriate directory if app is not ready.
 */
export function getUserDataDir(): string {
  try {
    if (app && typeof app.getPath === 'function') {
      return app.getPath('userData');
    }
  } catch {
    // Ignore error if Electron app is not yet ready or in non-electron context
  }

  const baseDir = process.env.APPDATA || (
    process.platform === 'darwin'
      ? path.join(process.env.HOME || '', 'Library', 'Application Support')
      : path.join(process.env.HOME || '', '.config')
  );

  return path.join(baseDir, 'novacraft-launcher');
}

/**
 * Returns the default Minecraft game directory (.minecraft inside userData).
 */
export function getDefaultGameDir(): string {
  return path.join(getUserDataDir(), '.minecraft');
}

/**
 * Returns the directory where Minecraft versions are stored.
 */
export function getVersionsDir(baseDir: string = getDefaultGameDir()): string {
  return path.join(baseDir, 'versions');
}

/**
 * Returns the directory where common Minecraft libraries are stored.
 */
export function getLibrariesDir(baseDir: string = getDefaultGameDir()): string {
  return path.join(baseDir, 'libraries');
}

/**
 * Returns the directory where assets and indexes are stored.
 */
export function getAssetsDir(baseDir: string = getDefaultGameDir()): string {
  return path.join(baseDir, 'assets');
}

/**
 * Returns the root directory where instances are stored.
 */
export function getInstancesDir(): string {
  return path.join(getUserDataDir(), 'instances');
}

/**
 * Returns the path to the instances metadata file.
 */
export function getInstancesMetadataPath(): string {
  return path.join(getUserDataDir(), 'instances.json');
}

/**
 * Returns the cache directory for manifests and temporary metadata.
 */
export function getCacheDir(): string {
  return path.join(getUserDataDir(), 'cache');
}

/**
 * Returns the settings file path.
 */
export function getSettingsPath(): string {
  return path.join(getUserDataDir(), 'settings.json');
}

/**
 * Ensures that a directory exists, creating all parent directories if necessary.
 */
export async function ensureDir(dirPath: string): Promise<string> {
  await fs.promises.mkdir(dirPath, { recursive: true });
  return dirPath;
}
