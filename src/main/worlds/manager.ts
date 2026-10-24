import { ipcMain } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { getInstancesDir } from '../minecraft/paths';

export interface WorldInfo {
  name: string;
  size: number;
  lastPlayed?: string;
  path: string;
  iconPath?: string;
}

export interface BackupInfo {
  name: string;
  path: string;
  size: number;
  createdAt: string;
}

function getSavesDir(instanceId: string): string {
  return path.join(getInstancesDir(), instanceId, '.minecraft', 'saves');
}

function getWorldBackupsDir(instanceId: string): string {
  return path.join(getInstancesDir(), instanceId, 'backups', 'worlds');
}

function getScreenshotsDir(instanceId: string): string {
  return path.join(getInstancesDir(), instanceId, '.minecraft', 'screenshots');
}

function getResourcePacksDir(instanceId: string): string {
  return path.join(getInstancesDir(), instanceId, '.minecraft', 'resourcepacks');
}

async function getDirSize(dirPath: string): Promise<number> {
  let totalSize = 0;
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      if (entry.isFile()) {
        const stat = await fs.stat(fullPath);
        totalSize += stat.size;
      } else if (entry.isDirectory()) {
        totalSize += await getDirSize(fullPath);
      }
    }
  } catch {
    // Directory doesn't exist or can't be read
  }
  return totalSize;
}

async function copyDirRecursive(src: string, dest: string): Promise<void> {
  await fs.mkdir(dest, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      await copyDirRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      await fs.copyFile(srcPath, destPath);
    }
  }
}

async function deleteDirRecursive(dirPath: string): Promise<void> {
  await fs.rm(dirPath, { recursive: true, force: true });
}

export async function getWorlds(instanceId: string): Promise<WorldInfo[]> {
  const savesDir = getSavesDir(instanceId);
  const worlds: WorldInfo[] = [];

  try {
    const entries = await fs.readdir(savesDir, { withFileTypes: true });

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;

      const worldPath = path.join(savesDir, entry.name);
      const levelDatPath = path.join(worldPath, 'level.dat');

      // Only consider directories with level.dat as valid worlds
      try {
        await fs.access(levelDatPath);
      } catch {
        continue;
      }

      const size = await getDirSize(worldPath);
      const stat = await fs.stat(levelDatPath);
      const iconPath = path.join(worldPath, 'icon.png');
      let hasIcon = false;
      try {
        await fs.access(iconPath);
        hasIcon = true;
      } catch {
        // No icon
      }

      worlds.push({
        name: entry.name,
        size,
        lastPlayed: stat.mtime.toISOString(),
        path: worldPath,
        iconPath: hasIcon ? iconPath : undefined,
      });
    }
  } catch {
    // saves directory doesn't exist
  }

  return worlds.sort((a, b) => {
    const dateA = a.lastPlayed ? new Date(a.lastPlayed).getTime() : 0;
    const dateB = b.lastPlayed ? new Date(b.lastPlayed).getTime() : 0;
    return dateB - dateA; // Most recently played first
  });
}

export async function backupWorld(
  instanceId: string,
  worldName: string
): Promise<{ success: boolean; backupPath?: string; error?: string }> {
  try {
    const worldPath = path.join(getSavesDir(instanceId), worldName);
    const backupsDir = getWorldBackupsDir(instanceId);
    await fs.mkdir(backupsDir, { recursive: true });

    // Validate the world exists
    const levelDat = path.join(worldPath, 'level.dat');
    try {
      await fs.access(levelDat);
    } catch {
      return { success: false, error: `World "${worldName}" not found` };
    }

    // Validate path traversal
    const resolvedWorld = path.resolve(worldPath);
    const resolvedSaves = path.resolve(getSavesDir(instanceId));
    if (!resolvedWorld.startsWith(resolvedSaves)) {
      return { success: false, error: 'Invalid world path' };
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupName = `${worldName}_${timestamp}`;
    const backupPath = path.join(backupsDir, backupName);

    await copyDirRecursive(worldPath, backupPath);

    return { success: true, backupPath };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function deleteWorld(
  instanceId: string,
  worldName: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const worldPath = path.join(getSavesDir(instanceId), worldName);

    // Validate path traversal
    const resolvedWorld = path.resolve(worldPath);
    const resolvedSaves = path.resolve(getSavesDir(instanceId));
    if (!resolvedWorld.startsWith(resolvedSaves)) {
      return { success: false, error: 'Invalid world path' };
    }

    // Verify it's a world (has level.dat)
    try {
      await fs.access(path.join(worldPath, 'level.dat'));
    } catch {
      return { success: false, error: `"${worldName}" is not a valid Minecraft world` };
    }

    await deleteDirRecursive(worldPath);
    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function restoreWorld(
  instanceId: string,
  backupPath: string
): Promise<{ success: boolean; error?: string }> {
  try {
    // Validate backup path
    const resolvedBackup = path.resolve(backupPath);
    const resolvedBackupsDir = path.resolve(getWorldBackupsDir(instanceId));
    if (!resolvedBackup.startsWith(resolvedBackupsDir)) {
      return { success: false, error: 'Invalid backup path' };
    }

    // Verify backup has level.dat
    try {
      await fs.access(path.join(backupPath, 'level.dat'));
    } catch {
      return { success: false, error: 'Backup does not contain a valid Minecraft world' };
    }

    const worldName = path.basename(backupPath).replace(/_\d{4}-\d{2}-\d{2}T.*$/, '');
    const savesDir = getSavesDir(instanceId);
    await fs.mkdir(savesDir, { recursive: true });

    const destPath = path.join(savesDir, worldName);
    await copyDirRecursive(backupPath, destPath);

    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function getScreenshots(instanceId: string): Promise<string[]> {
  const dir = getScreenshotsDir(instanceId);
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    return entries
      .filter(e => e.isFile() && /\.(png|jpg|jpeg)$/i.test(e.name))
      .map(e => path.join(dir, e.name));
  } catch {
    return [];
  }
}

export async function getResourcePacks(instanceId: string): Promise<string[]> {
  const dir = getResourcePacksDir(instanceId);
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    return entries
      .filter(e => e.isFile() && /\.(zip|jar)$/i.test(e.name))
      .map(e => e.name);
  } catch {
    return [];
  }
}

export function registerWorldsIpc(): void {
  ipcMain.handle('worlds:getAll', async (_event, instanceId: string) => {
    try {
      return { success: true, data: await getWorlds(instanceId) };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('worlds:backup', async (_event, instanceId: string, worldName: string) => {
    try {
      return await backupWorld(instanceId, worldName);
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('worlds:delete', async (_event, instanceId: string, worldName: string) => {
    try {
      return await deleteWorld(instanceId, worldName);
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('worlds:restore', async (_event, instanceId: string, backupPath: string) => {
    try {
      return await restoreWorld(instanceId, backupPath);
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });
}

