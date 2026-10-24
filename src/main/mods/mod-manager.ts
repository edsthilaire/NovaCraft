import { ipcMain } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createWriteStream } from 'node:fs';
import { createReadStream } from 'node:fs';
import * as crypto from 'node:crypto';
import { getInstancesDir } from '../minecraft/paths';

export interface ModInfo {
  fileName: string;
  name: string;
  size: number;
  enabled: boolean;
  modifiedAt: string;
}

export interface ModBackupInfo {
  fileName: string;
  size: number;
  createdAt: string;
  path: string;
}

function getModsDir(instanceId: string): string {
  return path.join(getInstancesDir(), instanceId, '.minecraft', 'mods');
}

function getBackupsDir(instanceId: string): string {
  return path.join(getInstancesDir(), instanceId, 'backups', 'mods');
}

export async function getInstalledMods(instanceId: string): Promise<ModInfo[]> {
  const modsDir = getModsDir(instanceId);
  try {
    await fs.access(modsDir);
  } catch {
    return [];
  }

  const entries = await fs.readdir(modsDir, { withFileTypes: true });
  const mods: ModInfo[] = [];

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const isJar = entry.name.endsWith('.jar');
    const isDisabled = entry.name.endsWith('.jar.disabled');
    if (!isJar && !isDisabled) continue;

    const fullPath = path.join(modsDir, entry.name);
    const stat = await fs.stat(fullPath);

    mods.push({
      fileName: entry.name,
      name: entry.name.replace(/\.jar(\.disabled)?$/, ''),
      size: stat.size,
      enabled: isJar,
      modifiedAt: stat.mtime.toISOString(),
    });
  }

  return mods.sort((a, b) => a.name.localeCompare(b.name));
}

export async function toggleMod(instanceId: string, modFile: string): Promise<{ success: boolean; newName: string }> {
  const modsDir = getModsDir(instanceId);
  const currentPath = path.join(modsDir, modFile);

  await fs.access(currentPath);

  let newName: string;
  if (modFile.endsWith('.jar.disabled')) {
    newName = modFile.replace(/\.disabled$/, '');
  } else if (modFile.endsWith('.jar')) {
    newName = modFile + '.disabled';
  } else {
    throw new Error('Invalid mod file extension');
  }

  const newPath = path.join(modsDir, newName);
  await fs.rename(currentPath, newPath);
  return { success: true, newName };
}

export async function deleteMod(instanceId: string, modFile: string): Promise<{ success: boolean }> {
  const modsDir = getModsDir(instanceId);
  const filePath = path.join(modsDir, modFile);

  // Validate path stays within mods directory
  const resolved = path.resolve(filePath);
  if (!resolved.startsWith(path.resolve(modsDir))) {
    throw new Error('Invalid mod file path');
  }

  await fs.unlink(filePath);
  return { success: true };
}

export async function addMod(instanceId: string, sourcePath: string): Promise<{ success: boolean; fileName: string }> {
  const modsDir = getModsDir(instanceId);
  await fs.mkdir(modsDir, { recursive: true });

  const fileName = path.basename(sourcePath);
  if (!fileName.endsWith('.jar')) {
    throw new Error('Only .jar files can be added as mods');
  }

  const destPath = path.join(modsDir, fileName);
  await fs.copyFile(sourcePath, destPath);
  return { success: true, fileName };
}

export async function backupMods(instanceId: string): Promise<{ success: boolean; backupPath: string }> {
  const modsDir = getModsDir(instanceId);
  const backupsDir = getBackupsDir(instanceId);
  await fs.mkdir(backupsDir, { recursive: true });

  try {
    await fs.access(modsDir);
  } catch {
    throw new Error('No mods directory found for this instance');
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupName = `mods-backup-${timestamp}`;
  const backupPath = path.join(backupsDir, backupName);
  await fs.mkdir(backupPath, { recursive: true });

  // Copy all files from mods to backup directory
  const entries = await fs.readdir(modsDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isFile()) {
      await fs.copyFile(
        path.join(modsDir, entry.name),
        path.join(backupPath, entry.name)
      );
    }
  }

  return { success: true, backupPath };
}

export async function restoreMods(instanceId: string, backupPath: string): Promise<{ success: boolean }> {
  const modsDir = getModsDir(instanceId);
  await fs.mkdir(modsDir, { recursive: true });

  // Validate backup path
  const resolvedBackup = path.resolve(backupPath);
  const resolvedBase = path.resolve(getBackupsDir(instanceId));
  if (!resolvedBackup.startsWith(resolvedBase)) {
    throw new Error('Invalid backup path');
  }

  const entries = await fs.readdir(backupPath, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isFile() && (entry.name.endsWith('.jar') || entry.name.endsWith('.jar.disabled'))) {
      await fs.copyFile(
        path.join(backupPath, entry.name),
        path.join(modsDir, entry.name)
      );
    }
  }

  return { success: true };
}

export async function detectConflicts(instanceId: string): Promise<{ conflicts: string[][] }> {
  const mods = await getInstalledMods(instanceId);
  const nameMap = new Map<string, string[]>();

  for (const mod of mods) {
    // Extract base mod name (before version number patterns like -1.0.0, _v2, etc.)
    const baseName = mod.name.replace(/[-_][\d]+\.[\d]+.*$/, '').replace(/[-_]v?\d+$/, '').toLowerCase();
    if (!nameMap.has(baseName)) {
      nameMap.set(baseName, []);
    }
    nameMap.get(baseName)!.push(mod.fileName);
  }

  const conflicts: string[][] = [];
  for (const [, files] of nameMap) {
    if (files.length > 1) {
      conflicts.push(files);
    }
  }

  return { conflicts };
}

export function registerModManagerIpc(): void {
  ipcMain.handle('mods:getInstalled', async (_event, instanceId: string) => {
    try {
      return { success: true, data: await getInstalledMods(instanceId) };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('mods:toggle', async (_event, instanceId: string, modFile: string) => {
    try {
      return await toggleMod(instanceId, modFile);
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('mods:delete', async (_event, instanceId: string, modFile: string) => {
    try {
      return await deleteMod(instanceId, modFile);
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('mods:add', async (_event, instanceId: string, sourcePath: string) => {
    try {
      return await addMod(instanceId, sourcePath);
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('mods:backup', async (_event, instanceId: string) => {
    try {
      return await backupMods(instanceId);
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('mods:restore', async (_event, instanceId: string, backupPath: string) => {
    try {
      return await restoreMods(instanceId, backupPath);
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('mods:detectConflicts', async (_event, instanceId: string) => {
    try {
      return await detectConflicts(instanceId);
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });
}

