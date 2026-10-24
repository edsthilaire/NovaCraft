import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createInstanceBackup, listInstanceBackups, restoreInstanceBackup } from '../src/main/instances/profile-backups';

describe('instance profile backups', () => {
  let root: string;
  let instancesRoot: string;
  let dataRoot: string;
  const instanceId = 'test-instance';
  let instance: any;
  let roots: { instancesRoot: string; dataRoot: string };

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'novacraft-profile-backup-'));
    instancesRoot = path.join(root, 'instances');
    dataRoot = path.join(root, 'launcher-data');
    const gameDir = path.join(instancesRoot, instanceId, '.minecraft');
    roots = { instancesRoot, dataRoot };
    instance = { id: instanceId, name: 'Test', versionId: '1.21.1', gameDir };
    await fs.mkdir(path.join(gameDir, 'saves', 'World'), { recursive: true });
    await fs.mkdir(path.join(gameDir, 'mods'), { recursive: true });
    await fs.mkdir(path.join(gameDir, 'config'), { recursive: true });
    await fs.writeFile(path.join(gameDir, 'saves', 'World', 'level.dat'), 'world-before');
    await fs.writeFile(path.join(gameDir, 'mods', 'example.jar'), 'mod-before');
    await fs.writeFile(path.join(gameDir, 'config', 'example.cfg'), 'config-before');
    await fs.writeFile(path.join(gameDir, 'options.txt'), 'options-before');
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('backs up user data outside the instance and restores it with a safety snapshot', async () => {
    const original = await createInstanceBackup(instance, roots);
    expect(original.items).toEqual(expect.arrayContaining(['saves', 'mods', 'config', 'options.txt']));
    expect(original.path.startsWith(instancesRoot)).toBe(false);

    const gameDir = instance.gameDir;
    await fs.writeFile(path.join(gameDir, 'saves', 'World', 'level.dat'), 'world-after');
    await fs.writeFile(path.join(gameDir, 'mods', 'extra.jar'), 'mod-added');
    await fs.writeFile(path.join(gameDir, 'options.txt'), 'options-after');

    const restored = await restoreInstanceBackup(instance, original.path, roots);
    expect(restored.safetyBackupPath).not.toBe(original.path);
    expect(await fs.readFile(path.join(gameDir, 'saves', 'World', 'level.dat'), 'utf8')).toBe('world-before');
    expect(await fs.readFile(path.join(gameDir, 'mods', 'example.jar'), 'utf8')).toBe('mod-before');
    await expect(fs.access(path.join(gameDir, 'mods', 'extra.jar'))).rejects.toThrow();
    expect(await fs.readFile(path.join(gameDir, 'options.txt'), 'utf8')).toBe('options-before');
    expect(await listInstanceBackups(instance, roots)).toHaveLength(2);
  });

  it('rejects a backup path belonging outside the selected instance', async () => {
    await expect(restoreInstanceBackup(instance, path.join(root, 'elsewhere'), roots)).rejects.toThrow('no pertenece a esta instancia');
  });
});
