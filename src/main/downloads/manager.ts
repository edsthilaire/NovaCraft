/**
 * NovaCraft Launcher - Download Manager
 * Robust queue-based downloader with concurrency control, speed calculation,
 * SHA1 verification, retry logic, pausing/resuming, and Electron IPC events.
 */

import * as fs from 'fs';
import * as path from 'path';
import * as https from 'https';
import * as http from 'http';
import * as crypto from 'crypto';
import { EventEmitter } from 'events';
import { BrowserWindow, ipcMain } from 'electron';
import {
  DownloadItem,
  DownloadProgressPayload,
  DownloadStatus,
} from '../minecraft/types';
import { ensureDir } from '../minecraft/paths';

interface ActiveDownloadState {
  item: DownloadItem;
  request?: http.ClientRequest;
  response?: http.IncomingMessage;
  fileStream?: fs.WriteStream;
  retries: number;
  totalBytes: number;
  downloadedBytes: number;
  lastProgressUpdate: number;
  speedSamples: Array<{ time: number; bytes: number }>;
}

export class DownloadManager extends EventEmitter {
  private queue: DownloadItem[] = [];
  private activeDownloads: Map<string, ActiveDownloadState> = new Map();
  private maxConcurrent: number = 5;
  private isProcessing: boolean = false;
  private retryDelayMs: number = 1000;

  constructor(maxConcurrent: number = 5, retryDelayMs: number = 1000) {
    super();
    this.maxConcurrent = maxConcurrent;
    this.retryDelayMs = retryDelayMs;
  }

  /**
   * Set maximum concurrent downloads.
   */
  public setMaxConcurrent(limit: number): void {
    if (limit > 0) {
      this.maxConcurrent = limit;
      this.processNext();
    }
  }

  /**
   * Add items to the download queue.
   */
  public add(items: DownloadItem[] | DownloadItem): void {
    const itemList = Array.isArray(items) ? items : [items];
    for (const item of itemList) {
      // Avoid duplicate pending or active downloads with the exact same ID
      const existing = this.queue.find((q) => q.id === item.id);
      if (existing) {
        if (existing.status === 'failed' || existing.status === 'cancelled') {
          existing.status = 'pending';
          existing.error = undefined;
          existing.progress = 0;
          existing.speed = 0;
        }
        continue;
      }

      this.queue.push({
        ...item,
        status: item.status || 'pending',
        progress: item.progress || 0,
        speed: item.speed || 0,
        bytesDownloaded: item.bytesDownloaded || 0,
      });
    }

    this.processNext();
  }

  /**
   * Begin or resume processing queue.
   */
  public start(): void {
    this.isProcessing = true;
    this.processNext();
  }

  /**
   * Returns copy of the current queue state.
   */
  public getQueue(): DownloadItem[] {
    return [...this.queue];
  }

  /**
   * Pause a running or pending download.
   */
  public pause(id: string): void {
    const active = this.activeDownloads.get(id);
    if (active) {
      active.item.status = 'paused';
      if (active.request) {
        active.request.destroy();
      }
      if (active.fileStream) {
        active.fileStream.close();
      }
      this.activeDownloads.delete(id);
      this.emitProgress(active.item, 0, active.downloadedBytes, active.totalBytes);
      this.processNext();
      return;
    }

    const queued = this.queue.find((q) => q.id === id);
    if (queued && queued.status === 'pending') {
      queued.status = 'paused';
      this.emitProgress(queued, 0, 0, queued.size || 0);
    }
  }

  /**
   * Resume a paused download.
   */
  public resume(id: string): void {
    const item = this.queue.find((q) => q.id === id);
    if (item && item.status === 'paused') {
      item.status = 'pending';
      item.error = undefined;
      this.processNext();
    }
  }

  /**
   * Cancel a download and clean up temporary files.
   */
  public cancel(id: string): void {
    const active = this.activeDownloads.get(id);
    if (active) {
      active.item.status = 'cancelled';
      if (active.request) {
        active.request.destroy();
      }
      if (active.fileStream) {
        active.fileStream.close();
      }
      this.activeDownloads.delete(id);

      const tmpFile = `${active.item.destPath}.tmp`;
      try {
        if (fs.existsSync(tmpFile)) {
          fs.unlinkSync(tmpFile);
        }
      } catch {}

      this.emitProgress(active.item, 0, active.downloadedBytes, active.totalBytes);
      this.processNext();
      return;
    }

    const queuedIndex = this.queue.findIndex((q) => q.id === id);
    if (queuedIndex !== -1) {
      const item = this.queue[queuedIndex];
      item.status = 'cancelled';
      const tmpFile = `${item.destPath}.tmp`;
      try {
        if (fs.existsSync(tmpFile)) {
          fs.unlinkSync(tmpFile);
        }
      } catch {}
      this.emitProgress(item, 0, 0, item.size || 0);
    }
  }

  /**
   * Clears completed or cancelled items from queue.
   */
  public clearCompleted(): void {
    this.queue = this.queue.filter(
      (item) => item.status === 'downloading' || item.status === 'pending' || item.status === 'paused'
    );
  }

  /**
   * Schedules pending items up to maxConcurrent limit.
   */
  private processNext(): void {
    if (this.activeDownloads.size >= this.maxConcurrent) {
      return;
    }

    const pendingItem = this.queue.find((item) => item.status === 'pending');
    if (!pendingItem) {
      if (this.activeDownloads.size === 0) {
        this.isProcessing = false;
        this.emit('idle');
      }
      return;
    }

    pendingItem.status = 'downloading';
    const state: ActiveDownloadState = {
      item: pendingItem,
      retries: 0,
      totalBytes: pendingItem.size || 0,
      downloadedBytes: 0,
      lastProgressUpdate: Date.now(),
      speedSamples: [],
    };

    this.activeDownloads.set(pendingItem.id, state);

    this.executeDownload(state)
      .then((success) => {
        this.activeDownloads.delete(pendingItem.id);
        if (success) {
          pendingItem.status = 'completed';
          pendingItem.progress = 100;
          pendingItem.speed = 0;
          this.emit('completed', pendingItem);
          this.emitProgress(pendingItem, 0, state.totalBytes, state.totalBytes);
        }
        this.processNext();
      })
      .catch((err) => {
        this.activeDownloads.delete(pendingItem.id);
        pendingItem.status = 'failed';
        pendingItem.error = (err as Error).message;
        if (this.listenerCount('error') > 0) {
          this.emit('error', { item: pendingItem, error: err });
        }
        this.emit('failed', { item: pendingItem, error: err });
        this.processNext();
      });

    // Attempt to fill remaining concurrent slots
    if (this.activeDownloads.size < this.maxConcurrent) {
      this.processNext();
    }
  }

  /**
   * Downloads a single file with retries, redirection, .tmp staging, and SHA1 verification.
   */
  public async downloadFile(item: DownloadItem): Promise<boolean> {
    const state: ActiveDownloadState = {
      item,
      retries: 0,
      totalBytes: item.size || 0,
      downloadedBytes: 0,
      lastProgressUpdate: Date.now(),
      speedSamples: [],
    };

    return this.executeDownload(state);
  }

  /**
   * Internal execution with up to 3 retry attempts.
   */
  private async executeDownload(state: ActiveDownloadState): Promise<boolean> {
    const maxRetries = 3;
    const { item } = state;

    await ensureDir(path.dirname(item.destPath));
    const tmpPath = `${item.destPath}.tmp`;

    while (state.retries <= maxRetries) {
      if (item.status === 'paused' || item.status === 'cancelled') {
        return false;
      }

      try {
        await this.performHttpDownload(state, tmpPath);

        // Verification: File size
        const stats = await fs.promises.stat(tmpPath);
        if (item.size && item.size > 0 && stats.size !== item.size) {
          throw new Error(
            `El tamaño del archivo descargado (${stats.size} bytes) no coincide con el esperado (${item.size} bytes)`
          );
        }

        // Verification: SHA1 hash
        if (item.sha1) {
          const hash = await this.computeFileSha1(tmpPath);
          if (hash.toLowerCase() !== item.sha1.toLowerCase()) {
            throw new Error(
              `Verificación SHA1 fallida. Esperado: ${item.sha1}, Calculado: ${hash}`
            );
          }
        }

        // Move .tmp to destPath atomically
        if (fs.existsSync(item.destPath)) {
          await fs.promises.unlink(item.destPath).catch(() => {});
        }
        await fs.promises.rename(tmpPath, item.destPath);

        return true;
      } catch (error) {
        state.retries++;
        console.warn(
          `[DownloadManager] Error descargando ${item.url} (Intento ${state.retries}/${maxRetries}):`,
          (error as Error).message
        );

        if (state.retries > maxRetries) {
          if (fs.existsSync(tmpPath)) {
            await fs.promises.unlink(tmpPath).catch(() => {});
          }
          throw error;
        }

        // Backoff delay before retry
        if (this.retryDelayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, this.retryDelayMs * state.retries));
        }
      }
    }

    return false;
  }

  /**
   * Stream HTTP request to local temporary file.
   */
  private performHttpDownload(state: ActiveDownloadState, tmpPath: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const { item } = state;
      let currentUrl = item.url;
      let redirectsCount = 0;
      const MAX_REDIRECTS = 5;

      const makeRequest = (targetUrl: string) => {
        if (item.status === 'paused' || item.status === 'cancelled') {
          reject(new Error('Descarga abortada por el usuario'));
          return;
        }

        const parsedUrl = new URL(targetUrl);
        const protocol = parsedUrl.protocol === 'https:' ? https : http;

        // Check if resuming is possible
        let existingBytes = 0;
        if (fs.existsSync(tmpPath)) {
          const stats = fs.statSync(tmpPath);
          existingBytes = stats.size;
        }

        const headers: Record<string, string> = {
          'User-Agent': 'NovaCraft-Launcher/1.0.0 (https://github.com/novacraft)',
        };

        if (existingBytes > 0) {
          headers['Range'] = `bytes=${existingBytes}-`;
        }

        const req = protocol.get(
          targetUrl,
          { headers },
          (res: http.IncomingMessage) => {
            state.response = res;

            // Handle HTTP redirects
            if (
              res.statusCode &&
              res.statusCode >= 300 &&
              res.statusCode < 400 &&
              res.headers.location
            ) {
              redirectsCount++;
              if (redirectsCount > MAX_REDIRECTS) {
                reject(new Error('Demasiados redireccionamientos HTTP al descargar el archivo'));
                return;
              }

              const redirectUrl = new URL(res.headers.location, targetUrl).toString();
              res.resume();
              makeRequest(redirectUrl);
              return;
            }

            const isPartial = res.statusCode === 206;
            const isOk = res.statusCode === 200;

            if (!isOk && !isPartial) {
              reject(
                new Error(
                  `Error del servidor al descargar archivo: Código HTTP ${res.statusCode} en ${targetUrl}`
                )
              );
              res.resume();
              return;
            }

            const contentLength = parseInt(res.headers['content-length'] || '0', 10);
            if (isPartial) {
              state.downloadedBytes = existingBytes;
              state.totalBytes = existingBytes + contentLength;
            } else {
              state.downloadedBytes = 0;
              state.totalBytes = contentLength || item.size || 0;
            }

            const writeStream = fs.createWriteStream(tmpPath, {
              flags: isPartial ? 'a' : 'w',
            });
            state.fileStream = writeStream;

            res.on('data', (chunk: Buffer) => {
              if (item.status === 'paused' || item.status === 'cancelled') {
                req.destroy();
                writeStream.close();
                return;
              }

              writeStream.write(chunk);
              state.downloadedBytes += chunk.length;
              this.updateSpeedAndProgress(state);
            });

            writeStream.on('error', (err) => {
              req.destroy();
              reject(err);
            });

            res.on('end', () => {
              writeStream.end(() => {
                resolve();
              });
            });

            res.on('error', (err) => {
              writeStream.close();
              reject(err);
            });
          }
        );

        state.request = req;

        req.setTimeout(30000, () => {
          req.destroy();
          reject(new Error(`Tiempo de espera agotado al descargar ${targetUrl}`));
        });

        req.on('error', (err) => {
          reject(err);
        });
      };

      makeRequest(currentUrl);
    });
  }

  /**
   * Computes rolling download speed and emits progress updates.
   */
  private updateSpeedAndProgress(state: ActiveDownloadState): void {
    const now = Date.now();
    state.speedSamples.push({ time: now, bytes: state.downloadedBytes });

    // Keep samples within the last 2 seconds
    const sampleWindowMs = 2000;
    while (state.speedSamples.length > 0 && now - state.speedSamples[0].time > sampleWindowMs) {
      state.speedSamples.shift();
    }

    let speed = 0;
    if (state.speedSamples.length >= 2) {
      const oldest = state.speedSamples[0];
      const newest = state.speedSamples[state.speedSamples.length - 1];
      const timeDiff = (newest.time - oldest.time) / 1000;
      const bytesDiff = newest.bytes - oldest.bytes;
      if (timeDiff > 0) {
        speed = Math.max(0, Math.round(bytesDiff / timeDiff));
      }
    }

    state.item.speed = speed;
    state.item.bytesDownloaded = state.downloadedBytes;

    if (state.totalBytes > 0) {
      state.item.progress = Math.min(
        100,
        Math.round((state.downloadedBytes / state.totalBytes) * 10000) / 100
      );
    }

    // Throttle IPC emission to at most once every 100ms
    if (now - state.lastProgressUpdate >= 100) {
      state.lastProgressUpdate = now;
      this.emitProgress(state.item, speed, state.downloadedBytes, state.totalBytes);
    }
  }

  /**
   * Helper to send progress event to internal listeners and renderer windows.
   */
  private emitProgress(
    item: DownloadItem,
    speed: number,
    bytesDownloaded: number,
    totalBytes: number
  ): void {
    const remainingBytes = Math.max(0, totalBytes - bytesDownloaded);
    const eta = speed > 0 ? Math.ceil(remainingBytes / speed) : 0;

    const payload: DownloadProgressPayload = {
      id: item.id,
      status: item.status,
      progress: item.progress,
      speed,
      eta,
      bytesDownloaded,
      totalBytes,
    };

    this.emit('downloads:progress', payload);

    try {
      const windows = BrowserWindow.getAllWindows();
      for (const win of windows) {
        if (!win.isDestroyed()) {
          win.webContents.send('downloads:progress', payload);
        }
      }
    } catch {
      // Ignore if BrowserWindow is unavailable or destroyed
    }
  }

  /**
   * Calculates the SHA1 hash of a local file.
   */
  public computeFileSha1(filePath: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const hash = crypto.createHash('sha1');
      const stream = fs.createReadStream(filePath);
      stream.on('data', (chunk) => hash.update(chunk));
      stream.on('end', () => resolve(hash.digest('hex')));
      stream.on('error', (err) => reject(err));
    });
  }
}

// Global singleton instance for downloads
export const downloadManager = new DownloadManager();

/**
 * Registers Electron IPC handlers for the download manager.
 */
export function registerDownloadsIpc(manager: DownloadManager = downloadManager): void {
  ipcMain.handle('downloads:start', () => {
    manager.start();
    return { success: true };
  });

  ipcMain.handle('downloads:pause', (_event, id: string) => {
    manager.pause(id);
    return { success: true, id };
  });

  ipcMain.handle('downloads:resume', (_event, id: string) => {
    manager.resume(id);
    return { success: true, id };
  });

  ipcMain.handle('downloads:cancel', (_event, id: string) => {
    manager.cancel(id);
    return { success: true, id };
  });

  ipcMain.handle('downloads:getQueue', () => {
    return manager.getQueue();
  });
}
