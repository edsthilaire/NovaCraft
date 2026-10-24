import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import type { Instance } from '../minecraft/types';
import { getInstancesDir, getUserDataDir } from '../minecraft/paths';

const BACKUP_ITEMS = ['saves', 'mods', 'config', 'resourcepacks', 'shaderpacks', 'options.txt', 'servers.dat', 'instance.json'];

export interface InstanceBackupInfo {
  path: string;
  createdAt: string;
  items: string[];
}

export interface BackupRoots {
  instancesRoot?: string;
  dataRoot?: string;
}

function normalize(value: string): string {
  const resolved = path.resolve(value);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function instancePaths(instance: Instance, roots: BackupRoots = {}) {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(instance.id)) throw new Error('Identificador de instancia inválido.');
  const instancesRoot = path.resolve(roots.instancesRoot || getInstancesDir());
  const dataRoot = path.resolve(roots.dataRoot || getUserDataDir());
  const profileRoot = path.join(instancesRoot, instance.id);
  const gameDir = path.join(profileRoot, '.minecraft');
  if (normalize(instance.gameDir) !== normalize(gameDir)) {
    throw new Error('La ubicación de esta instancia no es segura para crear una copia.');
  }
  return {
    gameDir,
    backupRoot: path.join(dataRoot, 'backups', 'instances', instance.id),
  };
}

async function copyBackupItems(sourceDir: string, destinationDir: string, items: string[]): Promise<string[]> {
  const copied: string[] = [];
  for (const item of items) {
    const source = path.join(sourceDir, item);
    const destination = path.join(destinationDir, item);
    try {
      const stat = await fs.lstat(source);
      if (stat.isDirectory()) await fs.cp(source, destination, { recursive: true, errorOnExist: true });
      else if (stat.isFile()) {
        await fs.mkdir(path.dirname(destination), { recursive: true });
        await fs.copyFile(source, destination);
      } else continue;
      copied.push(item);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw error;
    }
  }
  return copied;
}

export async function createInstanceBackup(instance: Instance, roots: BackupRoots = {}): Promise<InstanceBackupInfo> {
  const { gameDir, backupRoot } = instancePaths(instance, roots);
  await fs.access(gameDir);
  await fs.mkdir(backupRoot, { recursive: true });

  const createdAt = new Date().toISOString();
  const backupName = `profile-${createdAt.replace(/[:.]/g, '-')}-${crypto.randomBytes(3).toString('hex')}`;
  const backupPath = path.join(backupRoot, backupName);
  await fs.mkdir(backupPath, { recursive: false });
  try {
    const items = await copyBackupItems(gameDir, backupPath, BACKUP_ITEMS);
    await fs.writeFile(path.join(backupPath, 'backup.json'), JSON.stringify({ format: 1, instanceId: instance.id, createdAt, items }, null, 2), 'utf8');
    return { path: backupPath, createdAt, items };
  } catch (error) {
    await fs.rm(backupPath, { recursive: true, force: true });
    throw error;
  }
}

export async function listInstanceBackups(instance: Instance, roots: BackupRoots = {}): Promise<InstanceBackupInfo[]> {
  const { backupRoot } = instancePaths(instance, roots);
  let entries: string[];
  try {
    entries = await fs.readdir(backupRoot);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }

  const backups: InstanceBackupInfo[] = [];
  for (const entry of entries) {
    const backupPath = path.join(backupRoot, entry);
    try {
      const meta = JSON.parse(await fs.readFile(path.join(backupPath, 'backup.json'), 'utf8')) as {
        format?: number; instanceId?: string; createdAt?: string; items?: unknown;
      };
      if (meta.format !== 1 || meta.instanceId !== instance.id || typeof meta.createdAt !== 'string' || !Array.isArray(meta.items)) continue;
      backups.push({ path: backupPath, createdAt: meta.createdAt, items: meta.items.filter((item): item is string => typeof item === 'string' && BACKUP_ITEMS.includes(item)) });
    } catch {
      // Ignore incomplete folders; only verified manifest-backed backups are listed.
    }
  }
  return backups.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function restoreInstanceBackup(instance: Instance, backupPath: string, roots: BackupRoots = {}): Promise<{ restored: InstanceBackupInfo; safetyBackupPath: string }> {
  const { gameDir, backupRoot } = instancePaths(instance, roots);
  const resolvedBackup = path.resolve(backupPath);
  const relative = path.relative(path.resolve(backupRoot), resolvedBackup);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative) || relative.includes(path.sep)) {
    throw new Error('La copia seleccionada no pertenece a esta instancia.');
  }

  const available = await listInstanceBackups(instance, roots);
  const chosen = available.find((backup) => normalize(backup.path) === normalize(resolvedBackup));
  if (!chosen) throw new Error('La copia no existe o está incompleta.');

  const safety = await createInstanceBackup(instance, roots);
  try {
    for (const item of BACKUP_ITEMS) {
      const current = path.join(gameDir, item);
      const source = path.join(resolvedBackup, item);
      await fs.rm(current, { recursive: true, force: true });
      if (chosen.items.includes(item)) {
        const stat = await fs.lstat(source);
        if (stat.isDirectory()) await fs.cp(source, current, { recursive: true, errorOnExist: true });
        else if (stat.isFile()) {
          await fs.mkdir(path.dirname(current), { recursive: true });
          await fs.copyFile(source, current);
        }
      }
    }
    return { restored: chosen, safetyBackupPath: safety.path };
  } catch (error) {
    // The automatic safety backup remains available if a disk or copy error occurs.
    throw new Error(`No se completó la restauración. Se creó una copia de seguridad previa en ${safety.path}. ${error instanceof Error ? error.message : ''}`);
  }
}
