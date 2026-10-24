import { useState, useEffect, useCallback } from 'react';
import type { DownloadItem, DownloadProgress } from '../../shared/types';

export function useDownloads() {
  const [queue, setQueue] = useState<DownloadItem[]>([]);
  const [progress, setProgress] = useState<DownloadProgress | null>(null);
  const [loading, setLoading] = useState<boolean>(false);

  const fetchQueue = useCallback(async () => {
    try {
      if (window.api?.downloads?.getQueue) {
        const currentQueue = await window.api.downloads.getQueue();
        setQueue(currentQueue || []);
      }
    } catch (err) {
      console.error('Error fetching download queue:', err);
    }
  }, []);

  useEffect(() => {
    fetchQueue();

    let unsubscribe: (() => void) | undefined;
    if (window.api?.downloads?.onProgress) {
      unsubscribe = window.api.downloads.onProgress((prog) => {
        setProgress(prog);
        fetchQueue();
      });
    }

    return () => {
      if (unsubscribe) {
        unsubscribe();
      }
    };
  }, [fetchQueue]);

  const startDownloads = useCallback(
    async (items: DownloadItem[]) => {
      setLoading(true);
      try {
        if (window.api?.downloads?.start) {
          await window.api.downloads.start(items);
          await fetchQueue();
        }
      } catch (err) {
        console.error('Error starting downloads:', err);
      } finally {
        setLoading(false);
      }
    },
    [fetchQueue]
  );

  const pauseDownload = useCallback(
    async (id: string) => {
      try {
        if (window.api?.downloads?.pause) {
          await window.api.downloads.pause(id);
          await fetchQueue();
        }
      } catch (err) {
        console.error('Error pausing download:', err);
      }
    },
    [fetchQueue]
  );

  const resumeDownload = useCallback(
    async (id: string) => {
      try {
        if (window.api?.downloads?.resume) {
          await window.api.downloads.resume(id);
          await fetchQueue();
        }
      } catch (err) {
        console.error('Error resuming download:', err);
      }
    },
    [fetchQueue]
  );

  const cancelDownload = useCallback(
    async (id: string) => {
      try {
        if (window.api?.downloads?.cancel) {
          await window.api.downloads.cancel(id);
          await fetchQueue();
        }
      } catch (err) {
        console.error('Error cancelling download:', err);
      }
    },
    [fetchQueue]
  );

  const clearCompleted = useCallback(() => {
    setQueue((prev) => prev.filter((item) => item.status !== 'completed'));
  }, []);

  const activeCount = queue.filter(
    (item) => item.status === 'downloading' || item.status === 'queued'
  ).length;

  return {
    queue,
    progress,
    loading,
    activeCount,
    startDownloads,
    pauseDownload,
    resumeDownload,
    cancelDownload,
    clearCompleted,
    refreshQueue: fetchQueue
  };
}
