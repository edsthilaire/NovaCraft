import { describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { GameLauncher, mergeInheritedVersionPackage, resolveArgumentItems, resolveLaunchVersionPackage } from '../src/main/minecraft/launcher';
import type { ArgumentItem, VersionPackage } from '../src/main/minecraft/types';
import { getDefaultGameDir, getVersionsDir } from '../src/main/minecraft/paths';
import { verifyInstallation } from '../src/main/minecraft/assets';

describe('Mojang version argument rules', () => {
  it('does not send Quick Play flags when the launcher did not request a quick-play destination', () => {
    const gameArguments: ArgumentItem[] = [
      '--username',
      '${auth_player_name}',
      { rules: [{ action: 'allow', features: { has_quick_plays_support: true } }], value: ['--quickPlayPath', '${quickPlayPath}'] },
      { rules: [{ action: 'allow', features: { is_quick_play_singleplayer: true } }], value: ['--quickPlaySingleplayer', '${quickPlaySingleplayer}'] },
      { rules: [{ action: 'allow', features: { is_quick_play_multiplayer: true } }], value: ['--quickPlayMultiplayer', '${quickPlayMultiplayer}'] },
      { rules: [{ action: 'allow', features: { is_quick_play_realms: true } }], value: ['--quickPlayRealms', '${quickPlayRealms}'] },
    ];

    const args = resolveArgumentItems(gameArguments, {
      auth_player_name: 'Player',
      quickPlayPath: '',
      quickPlaySingleplayer: '',
      quickPlayMultiplayer: '',
      quickPlayRealms: '',
    });

    expect(args).toEqual(['--username', 'Player']);
    expect(args.some((arg) => arg.startsWith('--quickPlay'))).toBe(false);
  });

  it('includes feature-gated custom resolution arguments only when enabled', () => {
    const resolutionArgument: ArgumentItem = {
      rules: [{ action: 'allow', features: { has_custom_resolution: true } }],
      value: ['--width', '${resolution_width}', '--height', '${resolution_height}'],
    };
    const values = { resolution_width: '1280', resolution_height: '720' };

    expect(resolveArgumentItems([resolutionArgument], values)).toEqual([]);
    expect(resolveArgumentItems([resolutionArgument], values, { has_custom_resolution: true }))
      .toEqual(['--width', '1280', '--height', '720']);
  });
});

describe('Minecraft single-launch lock', () => {
  it('keeps the launch slot reserved during startup and releases it after exit/cleanup', () => {
    const gameLauncher = new GameLauncher();
    expect(gameLauncher.isGameRunning()).toBe(false);

    const reservation = gameLauncher.reserveLaunch();
    expect(gameLauncher.isGameRunning()).toBe(true);
    expect(() => gameLauncher.reserveLaunch()).toThrow(/Minecraft ya está abierto o se está iniciando/);

    gameLauncher.releaseLaunchReservation(reservation);
    expect(gameLauncher.isGameRunning()).toBe(false);
  });
});

describe('Inherited mod-loader launch profiles', () => {
  it('merges parent libraries and launch arguments with child overrides', () => {
    const parent = {
      id: '26.3',
      type: 'release',
      mainClass: 'net.minecraft.client.main.Main',
      assets: '26.3',
      assetIndex: { id: '26.3' },
      downloads: { client: { url: 'https://example.test/client.jar' } },
      libraries: [{ name: 'org.example:shared:1.0' }, { name: 'org.example:base:1.0' }],
      arguments: { game: ['--username', '${auth_player_name}'], jvm: ['-XstartOnFirstThread'] },
    } as unknown as VersionPackage;
    const child = {
      id: 'fabric-loader-0.19.5-26.3',
      inheritsFrom: '26.3',
      mainClass: 'net.fabricmc.loader.impl.launch.knot.KnotClient',
      libraries: [{ name: 'org.example:shared:2.0' }, { name: 'net.fabricmc:fabric-loader:0.19.5' }],
      arguments: { game: ['--fml.fabric'], jvm: ['-Dfabric=true'] },
    } as unknown as VersionPackage;

    const result = mergeInheritedVersionPackage(parent, child);

    expect(result.id).toBe(child.id);
    expect(result.mainClass).toBe(child.mainClass);
    expect(result.downloads.client).toEqual(parent.downloads.client);
    expect(result.libraries.map((library) => library.name)).toEqual([
      'org.example:shared:2.0',
      'org.example:base:1.0',
      'net.fabricmc:fabric-loader:0.19.5',
    ]);
    expect(result.arguments?.game).toEqual(['--username', '${auth_player_name}', '--fml.fabric']);
    expect(result.arguments?.jvm).toEqual(['-XstartOnFirstThread', '-Dfabric=true']);
  });

  it('resolves a cached parent/loader chain for offline play', async () => {
    const parentId = `offline-parent-${Date.now()}`;
    const childId = `fabric-loader-test-${Date.now()}`;
    const root = getVersionsDir();
    const parentDir = path.join(root, parentId);
    const childDir = path.join(root, childId);
    fs.mkdirSync(parentDir, { recursive: true });
    fs.mkdirSync(childDir, { recursive: true });
    fs.writeFileSync(path.join(childDir, `${childId}.jar`), 'loader');

    fs.writeFileSync(path.join(parentDir, `${parentId}.json`), JSON.stringify({
      id: parentId,
      type: 'release',
      mainClass: 'net.minecraft.client.main.Main',
      assets: parentId,
      assetIndex: { id: parentId },
      downloads: { client: { url: 'https://example.test/client.jar' } },
      libraries: [{ name: 'org.example:base:1.0' }],
    }));
    fs.writeFileSync(path.join(childDir, `${childId}.json`), JSON.stringify({
      id: childId,
      inheritsFrom: parentId,
      mainClass: 'net.fabricmc.loader.impl.launch.knot.KnotClient',
      libraries: [{ name: 'net.fabricmc:fabric-loader:0.19.5' }],
    }));

    try {
      const result = await resolveLaunchVersionPackage(childId, true);
      expect(result.chain).toEqual([parentId, childId]);
      expect(result.version.mainClass).toBe('net.fabricmc.loader.impl.launch.knot.KnotClient');
      expect(result.version.libraries.map((library) => library.name)).toEqual([
        'org.example:base:1.0',
        'net.fabricmc:fabric-loader:0.19.5',
      ]);
      await expect(verifyInstallation(childId, getDefaultGameDir())).resolves.toMatchObject({ complete: true });
    } finally {
      fs.rmSync(parentDir, { recursive: true, force: true });
      fs.rmSync(childDir, { recursive: true, force: true });
    }
  });
});
