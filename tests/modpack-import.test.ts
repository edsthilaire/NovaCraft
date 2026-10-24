import { describe, expect, it } from 'vitest';
import { resolveModrinthLoader, resolveSafeModpackPath } from '../src/main/mods/modpack-manager';

describe('Modrinth modpack metadata validation', () => {
  it('normalizes supported loader dependency names', () => {
    expect(resolveModrinthLoader({ minecraft: '26.3', 'fabric-loader': '0.19.5' }))
      .toEqual({ loader: 'fabric', version: '0.19.5' });
    expect(resolveModrinthLoader({ minecraft: '1.21.1', neoforge: '21.1.1' }))
      .toEqual({ loader: 'neoforge', version: '21.1.1' });
    expect(resolveModrinthLoader({ minecraft: '1.21.1' })).toEqual({ loader: 'vanilla' });
  });

  it('rejects unsupported or ambiguous mod-loader requirements', () => {
    expect(() => resolveModrinthLoader({ minecraft: '1.21.1', 'quilt-loader': '0.27.0' }))
      .toThrow(/todavía no está soportado/i);
    expect(() => resolveModrinthLoader({ minecraft: '1.21.1', forge: '1', 'fabric-loader': '1' }))
      .toThrow(/varios cargadores/i);
  });

  it('keeps imported files inside the instance and rejects traversal or absolute paths', () => {
    const root = 'C:\\NovaCraft\\instances\\test\\.minecraft';
    expect(resolveSafeModpackPath(root, 'mods/quality.jar')).toBe(`${root}\\mods\\quality.jar`);
    expect(() => resolveSafeModpackPath(root, '../outside.txt')).toThrow(/sale de su carpeta/i);
    expect(() => resolveSafeModpackPath(root, 'C:\\outside.txt')).toThrow(/ruta absoluta/i);
    expect(() => resolveSafeModpackPath(root, 'mods\\..\\..\\outside.txt')).toThrow(/sale de su carpeta/i);
  });
});
