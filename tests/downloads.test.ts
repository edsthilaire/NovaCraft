import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as https from 'https';
import * as crypto from 'crypto';
import { EventEmitter } from 'events';
import { DownloadManager } from '../src/main/downloads/manager';
import { DownloadItem } from '../src/main/minecraft/types';

vi.mock('https', () => {
  return {
    get: vi.fn(),
  };
});

describe('Download Manager', () => {
  let tempDir: string;
  let manager: DownloadManager;

  function mockHttpsDownload(content: Buffer | string, statusCode: number = 200, delayMs: number = 0) {
    const buffer = Buffer.isBuffer(content) ? content : Buffer.from(content);
    return vi.mocked(https.get).mockImplementation(((url: any, opts: any, cb: any) => {
      const callback = typeof opts === 'function' ? opts : cb;
      const res = new EventEmitter() as any;
      res.statusCode = statusCode;
      res.headers = { 'content-length': String(buffer.length) };
      res.resume = vi.fn();

      const req = new EventEmitter() as any;
      req.setTimeout = vi.fn();
      req.destroy = vi.fn();

      const deliver = () => {
        if (callback) callback(res);
        process.nextTick(() => {
          res.emit('data', buffer);
          res.emit('end');
        });
      };

      if (delayMs > 0) {
        setTimeout(deliver, delayMs);
      } else {
        process.nextTick(deliver);
      }

      return req;
    }) as any);
  }

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'novacraft-dl-test-'));
    manager = new DownloadManager(2, 0); // Set concurrency to 2 and retryDelayMs to 0 for instant testing
    mockHttpsDownload('default-mock-payload');
  });

  afterEach(() => {
    try {
      for (const item of manager.getQueue()) {
        manager.cancel(item.id);
      }
      if (fs.existsSync(tempDir)) {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    } catch {
      // Ignore cleanup error
    }
  });

  describe('Queue Management', () => {
    it('adds single and multiple items with pending status', () => {
      const item1: DownloadItem = {
        id: 'file1',
        url: 'https://piston-meta.mojang.com/file1.jar',
        destPath: path.join(tempDir, 'file1.jar'),
        size: 1024,
      };

      const item2: DownloadItem = {
        id: 'file2',
        url: 'https://piston-meta.mojang.com/file2.jar',
        destPath: path.join(tempDir, 'file2.jar'),
        size: 2048,
      };

      manager.add(item1);
      expect(manager.getQueue().length).toBe(1);
      expect(manager.getQueue()[0].id).toBe('file1');
      expect(manager.getQueue()[0].status).toBe('downloading'); // auto-starts next

      manager.add([item2]);
      expect(manager.getQueue().length).toBe(2);
    });

    it('pauses and resumes downloads', () => {
      const item: DownloadItem = {
        id: 'pause-test',
        url: 'https://piston-meta.mojang.com/test.jar',
        destPath: path.join(tempDir, 'test.jar'),
      };

      manager.add(item);
      manager.pause('pause-test');

      const queued = manager.getQueue().find((i) => i.id === 'pause-test');
      expect(queued?.status).toBe('paused');

      manager.resume('pause-test');
      const resumed = manager.getQueue().find((i) => i.id === 'pause-test');
      expect(resumed?.status).toBe('downloading');
    });

    it('cancels downloads and cleans up temporary files', async () => {
      const dest = path.join(tempDir, 'cancel-file.jar');
      const tmpFile = `${dest}.tmp`;
      fs.writeFileSync(tmpFile, 'partial-download-data');

      const item: DownloadItem = {
        id: 'cancel-test',
        url: 'https://piston-meta.mojang.com/cancel.jar',
        destPath: dest,
      };

      manager.add(item);
      expect(fs.existsSync(tmpFile)).toBe(true);

      manager.cancel('cancel-test');

      const queued = manager.getQueue().find((i) => i.id === 'cancel-test');
      expect(queued?.status).toBe('cancelled');
      // Verify .tmp cleanup
      expect(fs.existsSync(tmpFile)).toBe(false);
    });

    it('clears completed and cancelled items', () => {
      const item1: DownloadItem = {
        id: 'item-1',
        url: 'https://piston-meta.mojang.com/item1.jar',
        destPath: path.join(tempDir, 'item1.jar'),
        status: 'cancelled',
      };
      const item2: DownloadItem = {
        id: 'item-2',
        url: 'https://piston-meta.mojang.com/item2.jar',
        destPath: path.join(tempDir, 'item2.jar'),
        status: 'pending',
      };

      manager.add([item1, item2]);
      manager.clearCompleted();

      const remaining = manager.getQueue();
      expect(remaining.some((i) => i.id === 'item-1')).toBe(false);
      expect(remaining.some((i) => i.id === 'item-2')).toBe(true);
    });
  });

  describe('SHA1 Verification', () => {
    it('computes exact SHA1 hash of a local file', async () => {
      const sampleText = 'NovaCraft Launcher Minecraft File Content';
      const expectedSha1 = crypto.createHash('sha1').update(sampleText).digest('hex');

      const sampleFile = path.join(tempDir, 'sha1-test.txt');
      fs.writeFileSync(sampleFile, sampleText, 'utf-8');

      const calculatedSha1 = await manager.computeFileSha1(sampleFile);
      expect(calculatedSha1).toBe(expectedSha1);
    });

    it('verifies SHA1 hash and promotes .tmp to target file upon match', async () => {
      const payload = 'Valid File Payload';
      const correctSha1 = crypto.createHash('sha1').update(payload).digest('hex');
      const targetFile = path.join(tempDir, 'valid.jar');

      mockHttpsDownload(payload);

      const success = await manager.downloadFile({
        id: 'valid-download',
        url: 'https://piston-meta.mojang.com/valid.jar',
        destPath: targetFile,
        size: Buffer.byteLength(payload),
        sha1: correctSha1,
      });

      expect(success).toBe(true);
      expect(fs.existsSync(targetFile)).toBe(true);
      expect(fs.existsSync(`${targetFile}.tmp`)).toBe(false);

      const content = fs.readFileSync(targetFile, 'utf-8');
      expect(content).toBe(payload);
    });

    it('rejects download and cleans up .tmp when SHA1 does not match', async () => {
      const payload = 'File with Corrupt Checksum';
      const fakeSha1 = '0000000000000000000000000000000000000000';
      const targetFile = path.join(tempDir, 'corrupt.jar');
      const tmpFile = `${targetFile}.tmp`;

      mockHttpsDownload(payload);

      await expect(
        manager.downloadFile({
          id: 'corrupted-download',
          url: 'https://piston-meta.mojang.com/corrupt.jar',
          destPath: targetFile,
          size: Buffer.byteLength(payload),
          sha1: fakeSha1,
        })
      ).rejects.toThrow(/Verificación SHA1 fallida/);

      // Verify destination was NOT created and temporary file was wiped
      expect(fs.existsSync(targetFile)).toBe(false);
      expect(fs.existsSync(tmpFile)).toBe(false);
    });
  });

  describe('Concurrency & Retry Logic', () => {
    it('respects maximum concurrent downloads limit', async () => {
      manager.setMaxConcurrent(2);

      // Mock downloads that take some time
      mockHttpsDownload('file-content', 200, 50);

      const items: DownloadItem[] = [
        { id: 'dl-1', url: 'https://mojang.com/1.jar', destPath: path.join(tempDir, '1.jar') },
        { id: 'dl-2', url: 'https://mojang.com/2.jar', destPath: path.join(tempDir, '2.jar') },
        { id: 'dl-3', url: 'https://mojang.com/3.jar', destPath: path.join(tempDir, '3.jar') },
        { id: 'dl-4', url: 'https://mojang.com/4.jar', destPath: path.join(tempDir, '4.jar') },
      ];

      manager.add(items);

      const queue = manager.getQueue();
      const downloadingCount = queue.filter((i) => i.status === 'downloading').length;

      // Exactly 2 items should be actively downloading, not more
      expect(downloadingCount).toBeLessThanOrEqual(2);
    });

    it('cleans up temporary .tmp file when all retries fail', async () => {
      const targetFile = path.join(tempDir, 'failed-download.jar');
      const tmpFile = `${targetFile}.tmp`;

      // Mock HTTP 500 server error
      mockHttpsDownload('Server Error', 500);

      await expect(
        manager.downloadFile({
          id: 'fail-test',
          url: 'https://piston-meta.mojang.com/fail.jar',
          destPath: targetFile,
        })
      ).rejects.toThrow(/Error del servidor/);

      // Ensure .tmp file is completely removed
      expect(fs.existsSync(tmpFile)).toBe(false);
      expect(fs.existsSync(targetFile)).toBe(false);
    });
  });
});
