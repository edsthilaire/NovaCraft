import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { app } from 'electron';
import { SettingsStore, DEFAULT_SETTINGS } from '../src/main/storage/store';

describe('SettingsStore', () => {
  let tempDir: string;
  let customSettingsFile: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'novacraft-settings-test-'));
    customSettingsFile = path.join(tempDir, 'settings.json');

    // Ensure app.getPath('userData') returns temp directory for SettingsStore default path
    vi.mocked(app.getPath).mockReturnValue(tempDir);
  });

  afterEach(() => {
    try {
      if (fs.existsSync(tempDir)) {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    } catch {
      // Ignore Windows file system locks
    }
  });

  it('resolves store path based on electron app.getPath or customPath', () => {
    const defaultStore = new SettingsStore();
    expect(defaultStore.getStorePath()).toBe(path.join(tempDir, 'settings.json'));

    const customStore = new SettingsStore(customSettingsFile);
    expect(customStore.getStorePath()).toBe(customSettingsFile);
  });

  it('returns default values for unset keys', async () => {
    const store = new SettingsStore(customSettingsFile);
    await store.init();

    // Built-in defaults
    expect(store.get('language')).toBe(DEFAULT_SETTINGS.language);
    expect(store.get('theme')).toBe('dark');
    expect(store.get('maxDownloads')).toBe(3);
    expect(store.get('minRam')).toBe('2G');
    expect(store.get('maxRam')).toBe('4G');
    expect(store.get('launcherName')).toBe('NovaCraft Launcher');
    expect(store.get('savedServers')).toEqual([
      expect.objectContaining({
        name: 'MoonLightMC',
        address: 'MLMC.LAT',
        port: 25565,
      }),
    ]);

    // Unknown key with fallback
    expect(store.get('nonExistentKey', 'customFallback')).toBe('customFallback');
    expect(store.get('missingKey')).toBeUndefined();
  });

  it('performs set, get, delete, getAll, and reset operations', async () => {
    const store = new SettingsStore(customSettingsFile);
    await store.init();

    // 1. Set values
    await store.set('theme', 'light');
    await store.set('customSetting', 42);
    expect(store.get('theme')).toBe('light');
    expect(store.get('customSetting')).toBe(42);

    // 2. GetAll
    const all = store.getAll();
    expect(all.theme).toBe('light');
    expect(all.customSetting).toBe(42);
    expect(all.language).toBe('es');

    // Mutating the returned object should not affect internal store data
    (all as any).theme = 'mutated';
    expect(store.get('theme')).toBe('light');

    // 3. Delete
    await store.delete('customSetting');
    expect(store.get('customSetting')).toBeUndefined();
    expect(store.get('customSetting', 'default')).toBe('default');

    // 4. Reset
    await store.set('language', 'en');
    expect(store.get('language')).toBe('en');
    await store.reset();
    expect(store.get('theme')).toBe(DEFAULT_SETTINGS.theme);
    expect(store.get('language')).toBe(DEFAULT_SETTINGS.language);
  });

  it('persists data across store instances (write then read)', async () => {
    const store1 = new SettingsStore(customSettingsFile);
    await store1.init();

    await store1.set('launcherName', 'NovaCraft Pro');
    await store1.set('maxDownloads', 8);
    await store1.set('closeOnLaunch', true);

    // Verify file exists on disk
    expect(fs.existsSync(customSettingsFile)).toBe(true);

    // Create a new instance pointing to the same file
    const store2 = new SettingsStore(customSettingsFile);
    await store2.init();

    expect(store2.get('launcherName')).toBe('NovaCraft Pro');
    expect(store2.get('maxDownloads')).toBe(8);
    expect(store2.get('closeOnLaunch')).toBe(true);
    // Unchanged defaults remain
    expect(store2.get('minRam')).toBe('2G');
  });

  it('adds MoonLightMC once to existing installs while preserving saved servers', async () => {
    await fs.promises.writeFile(customSettingsFile, JSON.stringify({
      savedServers: [
        { id: 'my-server', name: 'My Server', address: 'play.example.net', port: 25565 },
      ],
    }));

    const store = new SettingsStore(customSettingsFile);
    await store.init();
    const servers = store.get('savedServers', []) as Array<{ name: string; address: string; port: number }>;

    expect(servers).toHaveLength(2);
    expect(servers[0]).toMatchObject({ name: 'MoonLightMC', address: 'MLMC.LAT', port: 25565 });
    expect(servers[1]).toMatchObject({ name: 'My Server', address: 'play.example.net' });
    expect(store.get('defaultServersSeedVersion')).toBe(1);

    // The migration marker prevents re-adding a server that the user later removes.
    await store.set('savedServers', [servers[1]]);
    const reopened = new SettingsStore(customSettingsFile);
    await reopened.init();
    expect(reopened.get('savedServers')).toEqual([servers[1]]);
  });

  it('does not duplicate MoonLightMC if an existing server already uses its address', async () => {
    const existing = { id: 'custom-id', name: 'My Moon Server', address: 'mlmc.lat:25565', port: 25565 };
    await fs.promises.writeFile(customSettingsFile, JSON.stringify({ savedServers: [existing] }));

    const store = new SettingsStore(customSettingsFile);
    await store.init();
    expect(store.get('savedServers')).toEqual([existing]);
  });

  it('guarantees atomic write safety during concurrent writes', async () => {
    const store = new SettingsStore(customSettingsFile);
    await store.init();

    // Launch multiple parallel writes
    const writes = [
      store.set('key1', 'value1'),
      store.set('key2', 'value2'),
      store.set('key3', 'value3'),
      store.set('key4', 'value4'),
      store.set('key5', 'value5'),
    ];

    await Promise.all(writes);

    // Verify in-memory state
    expect(store.get('key1')).toBe('value1');
    expect(store.get('key2')).toBe('value2');
    expect(store.get('key3')).toBe('value3');
    expect(store.get('key4')).toBe('value4');
    expect(store.get('key5')).toBe('value5');

    // Verify disk content is valid JSON and contains all keys
    const raw = await fs.promises.readFile(customSettingsFile, 'utf8');
    const diskData = JSON.parse(raw);
    expect(diskData.key1).toBe('value1');
    expect(diskData.key2).toBe('value2');
    expect(diskData.key3).toBe('value3');
    expect(diskData.key4).toBe('value4');
    expect(diskData.key5).toBe('value5');

    // Ensure no orphan .tmp files remain in directory
    const dirFiles = await fs.promises.readdir(tempDir);
    const tmpFiles = dirFiles.filter((f) => f.endsWith('.tmp'));
    expect(tmpFiles.length).toBe(0);
  });

  it('recovers gracefully from corrupted JSON files on disk', async () => {
    // Write invalid/corrupt JSON content to settings file
    await fs.promises.writeFile(customSettingsFile, '{ invalid json content !!!', 'utf8');

    const store = new SettingsStore(customSettingsFile);
    // init() should catch error, restore DEFAULT_SETTINGS, and re-persist
    await expect(store.init()).resolves.not.toThrow();

    expect(store.get('language')).toBe('es');
    expect(store.get('theme')).toBe('dark');

    // Verify disk file was restored to valid JSON
    const restoredRaw = await fs.promises.readFile(customSettingsFile, 'utf8');
    const parsed = JSON.parse(restoredRaw);
    expect(parsed.language).toBe('es');
  });

  it('throws an error if setting key is empty or invalid', async () => {
    const store = new SettingsStore(customSettingsFile);
    await store.init();

    await expect(store.set('', 'value')).rejects.toThrow('Settings key cannot be empty or invalid.');
    await expect(store.set('\x00\x01', 'value')).rejects.toThrow('Settings key cannot be empty or invalid.');
  });
});
