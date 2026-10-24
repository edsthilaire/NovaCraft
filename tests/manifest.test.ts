import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as https from 'https';
import { EventEmitter } from 'events';
import { app } from 'electron';
import { getManifest, getInstalledVersions } from '../src/main/minecraft/manifest';
import { VersionManifest } from '../src/main/minecraft/types';

vi.mock('https', () => {
  return {
    get: vi.fn(),
  };
});

describe('Version Manifest Manager', () => {
  let tempDir: string;
  let mockManifest: VersionManifest;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'novacraft-manifest-test-'));
    vi.mocked(app.getPath).mockReturnValue(tempDir);

    mockManifest = {
      latest: {
        release: '1.20.4',
        snapshot: '24w14a',
      },
      versions: [
        {
          id: '1.20.4',
          type: 'release',
          url: 'https://piston-meta.mojang.com/v1/packages/1.20.4.json',
          time: '2023-12-07T12:00:00Z',
          releaseTime: '2023-12-07T11:00:00Z',
          sha1: 'abcdef1234567890',
          complianceLevel: 1,
        },
        {
          id: '24w14a',
          type: 'snapshot',
          url: 'https://piston-meta.mojang.com/v1/packages/24w14a.json',
          time: '2024-04-03T14:00:00Z',
          releaseTime: '2024-04-03T13:00:00Z',
          sha1: '123456abcdef7890',
          complianceLevel: 1,
        },
      ],
    };

    vi.clearAllMocks();
    vi.mocked(app.getPath).mockReturnValue(tempDir);
  });

  afterEach(() => {
    try {
      if (fs.existsSync(tempDir)) {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    } catch {
      // Ignore cleanup error on Windows
    }
  });

  function setupHttpsMock(responseData: unknown, shouldFail: boolean = false) {
    return vi.mocked(https.get).mockImplementation(((url: any, opts: any, cb: any) => {
      const callback = typeof opts === 'function' ? opts : cb;
      const res = new EventEmitter() as any;
      res.statusCode = shouldFail ? 500 : 200;
      res.headers = {};
      res.resume = vi.fn();

      const req = new EventEmitter() as any;
      req.setTimeout = vi.fn();
      req.destroy = vi.fn();

      process.nextTick(() => {
        if (shouldFail) {
          req.emit('error', new Error('Network unreachable: connection refused'));
          return;
        }

        if (callback) callback(res);
        process.nextTick(() => {
          res.emit('data', Buffer.from(JSON.stringify(responseData)));
          res.emit('end');
        });
      });

      return req;
    }) as any);
  }

  describe('getManifest', () => {
    it('fetches and returns parsed manifest with versions', async () => {
      const httpsSpy = setupHttpsMock(mockManifest);

      const manifest = await getManifest();

      expect(httpsSpy).toHaveBeenCalled();
      expect(manifest.latest.release).toBe('1.20.4');
      expect(manifest.latest.snapshot).toBe('24w14a');
      expect(manifest.versions.length).toBe(2);
      expect(manifest.versions[0].id).toBe('1.20.4');

      // Verify manifest was cached to disk
      const cacheFile = path.join(tempDir, 'cache', 'version_manifest_v2.json');
      expect(fs.existsSync(cacheFile)).toBe(true);
      const cachedContent = JSON.parse(fs.readFileSync(cacheFile, 'utf-8'));
      expect(cachedContent.latest.release).toBe('1.20.4');
    });

    it('demonstrates caching behavior (second call uses cache without HTTP request)', async () => {
      const httpsSpy = setupHttpsMock(mockManifest);

      // First call fetches from network
      const manifest1 = await getManifest();
      expect(httpsSpy).toHaveBeenCalledTimes(1);
      expect(manifest1.latest.release).toBe('1.20.4');

      // Second call within TTL uses local disk cache
      const manifest2 = await getManifest();
      expect(httpsSpy).toHaveBeenCalledTimes(1); // Not called again!
      expect(manifest2.latest.release).toBe('1.20.4');

      // Force refresh bypasses cache
      const manifest3 = await getManifest(true);
      expect(httpsSpy).toHaveBeenCalledTimes(2); // Called again
      expect(manifest3.latest.release).toBe('1.20.4');
    });

    it('handles error when network is unavailable and no cache exists', async () => {
      setupHttpsMock(null, true);

      await expect(getManifest()).rejects.toThrow(
        /No se pudo obtener el manifiesto de versiones de Minecraft y no hay copia en caché disponible/
      );
    });

    it('falls back to existing cache when network is unavailable', async () => {
      // 1. Prime the cache
      const cacheDir = path.join(tempDir, 'cache');
      fs.mkdirSync(cacheDir, { recursive: true });
      const cacheFile = path.join(cacheDir, 'version_manifest_v2.json');
      fs.writeFileSync(cacheFile, JSON.stringify(mockManifest), 'utf-8');

      // 2. Mock network failure with forceRefresh
      setupHttpsMock(null, true);

      // 3. Should return the cached version and not crash
      const manifest = await getManifest(true);
      expect(manifest.latest.release).toBe('1.20.4');
    });
  });

  describe('getInstalledVersions', () => {
    it('returns empty array when versions directory does not exist', async () => {
      const installed = await getInstalledVersions();
      expect(installed).toEqual([]);
    });

    it('scans directory correctly and extracts version metadata', async () => {
      const versionsDir = path.join(tempDir, '.minecraft', 'versions');
      fs.mkdirSync(versionsDir, { recursive: true });

      // Version 1: 1.20.4 with client jar
      const v1Dir = path.join(versionsDir, '1.20.4');
      fs.mkdirSync(v1Dir, { recursive: true });
      fs.writeFileSync(
        path.join(v1Dir, '1.20.4.json'),
        JSON.stringify({
          id: '1.20.4',
          type: 'release',
          releaseTime: '2023-12-07T11:00:00Z',
        }),
        'utf-8'
      );
      fs.writeFileSync(path.join(v1Dir, '1.20.4.jar'), 'dummy-jar-bytes', 'utf-8');

      // Version 2: 1.19.2 without client jar
      const v2Dir = path.join(versionsDir, '1.19.2');
      fs.mkdirSync(v2Dir, { recursive: true });
      fs.writeFileSync(
        path.join(v2Dir, '1.19.2.json'),
        JSON.stringify({
          id: '1.19.2',
          type: 'release',
          releaseTime: '2022-08-05T10:00:00Z',
        }),
        'utf-8'
      );

      // Invalid directory: empty, missing .json
      const invalidDir = path.join(versionsDir, 'incomplete-version');
      fs.mkdirSync(invalidDir, { recursive: true });

      const installed = await getInstalledVersions();

      expect(installed.length).toBe(2);

      // Sorted by releaseTime descending (1.20.4 first, then 1.19.2)
      expect(installed[0].id).toBe('1.20.4');
      expect(installed[0].type).toBe('release');
      expect(installed[0].hasClientJar).toBe(true);
      expect(installed[0].size).toBeGreaterThan(0);

      expect(installed[1].id).toBe('1.19.2');
      expect(installed[1].hasClientJar).toBe(false);
    });
  });
});
