import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { getVersionsDir } from '../src/main/minecraft/paths';

const mocks = vi.hoisted(() => ({
  getVersionInfo: vi.fn(),
  detectJava: vi.fn(),
  getRecommendedJava: vi.fn(),
  getSavedJavaPath: vi.fn(),
  validateJava: vi.fn(),
  ensureJavaRuntime: vi.fn(),
}));

vi.mock('../src/main/minecraft/manifest', () => ({ getVersionInfo: mocks.getVersionInfo }));
vi.mock('../src/main/java/detector', () => ({
  detectJava: mocks.detectJava,
  getRecommendedJava: mocks.getRecommendedJava,
  getSavedJavaPath: mocks.getSavedJavaPath,
  validateJava: mocks.validateJava,
}));
vi.mock('../src/main/java/runtime-manager', () => ({ ensureJavaRuntime: mocks.ensureJavaRuntime }));

import { InstanceManager } from '../src/main/instances/manager';

describe('InstanceManager Java selection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getVersionInfo.mockImplementation(async (versionId: string) => {
      if (versionId === 'fabric-loader-0.20.1-26.3') {
        return { id: versionId, inheritsFrom: '26.3' };
      }
      return { id: versionId, javaVersion: { component: 'java-runtime-epsilon', majorVersion: 25 } };
    });
    mocks.detectJava.mockResolvedValue([
      { path: 'java-21.exe', majorVersion: 21, is64Bit: true },
    ]);
    mocks.getRecommendedJava.mockReturnValue(17);
    mocks.getSavedJavaPath.mockResolvedValue('java-21.exe');
    mocks.validateJava.mockResolvedValue({
      valid: true,
      installation: { path: 'java-21.exe', version: '21', majorVersion: 21, is64Bit: true },
    });
    mocks.ensureJavaRuntime.mockResolvedValue('runtime/temurin-25/bin/java.exe');
  });

  it('uses the parent Minecraft metadata for Fabric and replaces incompatible Java 21 with Java 25', async () => {
    const manager = new InstanceManager();
    const javaPath = await manager.resolveJavaForInstance({
      id: 'fabric-instance',
      name: 'Fabric 26.3',
      versionId: 'fabric-loader-0.20.1-26.3',
      javaPath: 'java-21.exe',
      gameDir: 'unused',
      mods: [],
      createdAt: new Date().toISOString(),
    });

    expect(mocks.getVersionInfo).toHaveBeenNthCalledWith(1, 'fabric-loader-0.20.1-26.3');
    expect(mocks.getVersionInfo).toHaveBeenNthCalledWith(2, '26.3');
    expect(mocks.ensureJavaRuntime).toHaveBeenCalledWith(25, undefined);
    expect(javaPath).toBe('runtime/temurin-25/bin/java.exe');
  });

  it('keeps an installed exact Java runtime without downloading another', async () => {
    mocks.detectJava.mockResolvedValue([
      { path: 'java-25.exe', majorVersion: 25, is64Bit: true },
      { path: 'java-21.exe', majorVersion: 21, is64Bit: true },
    ]);

    const manager = new InstanceManager();
    const javaPath = await manager.resolveJavaForInstance({
      id: 'minecraft-instance',
      name: '26.1',
      versionId: '26.1',
      gameDir: 'unused',
      mods: [],
      createdAt: new Date().toISOString(),
    });

    expect(javaPath).toBe('java-25.exe');
    expect(mocks.ensureJavaRuntime).not.toHaveBeenCalled();
  });

  it('does not download Java in offline mode and gives a clear setup error', async () => {
    const versionId = `offline-test-${Date.now()}`;
    const versionFolder = path.join(getVersionsDir(), versionId);
    fs.mkdirSync(versionFolder, { recursive: true });
    fs.writeFileSync(path.join(versionFolder, `${versionId}.json`), JSON.stringify({
      id: versionId,
      javaVersion: { majorVersion: 25 },
    }));

    mocks.getSavedJavaPath.mockResolvedValue(undefined);
    mocks.detectJava.mockResolvedValue([]);
    mocks.validateJava.mockResolvedValue({ valid: false, installation: null });

    const manager = new InstanceManager();
    await expect(manager.resolveJavaForInstance({
      id: 'offline-instance',
      name: 'Offline test',
      versionId,
      gameDir: 'unused',
      mods: [],
      createdAt: new Date().toISOString(),
    }, undefined, true)).rejects.toThrow(/Java 25 o posterior instalado.*jugar sin conexión/i);

    expect(mocks.getVersionInfo).not.toHaveBeenCalled();
    expect(mocks.ensureJavaRuntime).not.toHaveBeenCalled();
    fs.rmSync(versionFolder, { recursive: true, force: true });
  });
});
