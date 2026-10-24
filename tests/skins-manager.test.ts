import { afterEach, describe, expect, it } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { SkinLibrary } from '../src/main/skins/manager';

function pngDataUrl(width = 64, height = 64): string {
  const png = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png, 0);
  png.writeUInt32BE(13, 8);
  png.write('IHDR', 12, 4, 'ascii');
  png.writeUInt32BE(width, 16);
  png.writeUInt32BE(height, 20);
  return `data:image/png;base64,${png.toString('base64')}`;
}

describe('SkinLibrary', () => {
  const directories: string[] = [];
  const createLibrary = () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'novacraft-skins-test-'));
    directories.push(directory);
    return new SkinLibrary(directory);
  };

  afterEach(() => {
    for (const directory of directories.splice(0)) {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it('saves a validated skin, persists it, and selects it for the launcher preview', async () => {
    const library = createLibrary();
    const created = await library.add('  Sky Explorer  ', pngDataUrl(), 'auto-detect');

    expect(created.name).toBe('Sky Explorer');
    expect(created.imageDataUrl).toBe(pngDataUrl());
    expect(created.isPreviewSelected).toBe(false);
    expect(await library.select(created.id)).toBe(true);

    const entries = await new SkinLibrary(directories[0]).getAll();
    expect(entries).toHaveLength(1);
    expect(entries[0].isPreviewSelected).toBe(true);
    expect(fs.existsSync(path.join(directories[0], 'skins', `${created.id}.png`))).toBe(true);
  });

  it('accepts legacy 64x32 PNG skins and keeps the selected model', async () => {
    const library = createLibrary();
    const skin = await library.add('Classic', pngDataUrl(64, 32), 'slim');
    expect(skin.model).toBe('slim');
    expect((await library.getAll())[0].model).toBe('slim');
  });

  it('rejects non-PNG, malformed, and unsupported skin dimensions', async () => {
    const library = createLibrary();
    await expect(library.add('bad', 'data:image/jpeg;base64,AA==', 'default')).rejects.toThrow('PNG');
    await expect(library.add('bad', pngDataUrl(32, 32), 'default')).rejects.toThrow('64');
    await expect(library.add('bad', 'data:image/png;base64,not-base64!', 'default')).rejects.toThrow('4 MB');
    await expect(library.add('bad', pngDataUrl(), 'unsupported')).rejects.toThrow('modelo');
    await expect(library.add('   ', pngDataUrl(), 'default')).rejects.toThrow('nombre');
    expect(await library.getAll()).toHaveLength(0);
  });

  it('deletes a skin and clears its preview selection', async () => {
    const library = createLibrary();
    const skin = await library.add('Delete me', pngDataUrl(), 'default');
    await library.select(skin.id);
    expect(await library.delete(skin.id)).toBe(true);
    expect(await library.delete(skin.id)).toBe(false);
    expect(await library.getAll()).toEqual([]);
    expect(fs.existsSync(path.join(directories[0], 'skins', `${skin.id}.png`))).toBe(false);
  });

  it('serializes concurrent additions without losing entries', async () => {
    const library = createLibrary();
    await Promise.all([
      library.add('One', pngDataUrl(), 'default'),
      library.add('Two', pngDataUrl(), 'slim'),
      library.add('Three', pngDataUrl(), 'auto-detect'),
    ]);
    expect((await library.getAll()).map(({ name }) => name).sort()).toEqual(['One', 'Three', 'Two']);
  });
});
