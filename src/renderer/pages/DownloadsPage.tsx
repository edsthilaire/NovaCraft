import React from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowDownToLine,
  Pause,
  Play,
  X,
  RotateCcw,
  Trash2,
  CheckCircle2,
  AlertCircle,
  FileCode,
  Gauge,
  Clock
} from 'lucide-react';
import { Button } from '../components/Button';
import { ProgressBar } from '../components/ProgressBar';
import { useDownloads } from '../hooks/useDownloads';
import type { DownloadItem } from '../../shared/types';

export const DownloadsPage: React.FC = () => {
  const { t } = useTranslation();
  const {
    queue,
    progress,
    pauseDownload,
    resumeDownload,
    cancelDownload,
    clearCompleted,
    startDownloads
  } = useDownloads();

  const activeDownloads = queue.filter(
    (d) => d.status === 'downloading' || d.status === 'queued' || d.status === 'paused'
  );

  const completedDownloads = queue.filter((d) => d.status === 'completed');
  const failedDownloads = queue.filter((d) => d.status === 'failed');

  const handleRetry = (item: DownloadItem) => {
    startDownloads([
      {
        ...item,
        status: 'queued',
        error: undefined
      }
    ]);
  };

  const formatSpeed = (bytesPerSec?: number) => {
    if (!bytesPerSec) return '0.0';
    return (bytesPerSec / (1024 * 1024)).toFixed(1);
  };

  const calculateETA = (current: number, total: number, speed: number) => {
    if (!speed || speed <= 0 || total <= current) return '--';
    const remainingSeconds = Math.round((total - current) / speed);
    if (remainingSeconds < 60) return `${remainingSeconds}s`;
    return `${Math.ceil(remainingSeconds / 60)}m`;
  };

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden p-6 gap-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 shrink-0">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <ArrowDownToLine className="w-5 h-5 text-blue-400" />
            {t('downloads.title')}
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">{t('downloads.subtitle')}</p>
        </div>

        {completedDownloads.length > 0 && (
          <Button
            variant="secondary"
            size="sm"
            onClick={clearCompleted}
            icon={<Trash2 className="w-4 h-4" />}
          >
            {t('downloads.clearCompleted')}
          </Button>
        )}
      </div>

      {/* Main Queue View */}
      <div className="flex-1 overflow-y-auto space-y-6 pr-1">
        {/* Active Downloads Section */}
        <div className="space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            {t('downloads.active')} ({activeDownloads.length})
          </h2>

          {activeDownloads.length === 0 ? (
            <div className="p-8 border border-dashed border-slate-800 rounded-xl text-center text-xs text-slate-500">
              <ArrowDownToLine className="w-8 h-8 mx-auto mb-2 opacity-50" />
              <span>{t('downloads.emptyActive')}</span>
            </div>
          ) : (
            <div className="space-y-3">
              {activeDownloads.map((item) => {
                const percent =
                  item.downloadedBytes && item.sizeBytes
                    ? (item.downloadedBytes / item.sizeBytes) * 100
                    : progress?.percentage || 0;

                const speed = formatSpeed(progress?.speedBytesPerSec);
                const eta = calculateETA(
                  progress?.currentBytes || 0,
                  progress?.totalBytes || 1,
                  progress?.speedBytesPerSec || 0
                );

                return (
                  <div
                    key={item.id}
                    className="p-4 bg-slate-900 border border-slate-800 rounded-xl space-y-3 shadow-md"
                  >
                    <div className="flex items-center justify-between gap-4">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-lg bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400 shrink-0">
                          <FileCode className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <h4 className="text-xs font-semibold text-white truncate max-w-md">
                            {item.destination}
                          </h4>
                          <div className="flex items-center gap-3 text-[11px] text-slate-400 mt-0.5">
                            <span className="flex items-center gap-1">
                              <Gauge className="w-3 h-3 text-blue-400" />
                              {t('downloads.speed', { speed })}
                            </span>
                            <span className="flex items-center gap-1">
                              <Clock className="w-3 h-3 text-slate-400" />
                              {t('downloads.eta', { eta })}
                            </span>
                            <span className="text-slate-500 font-mono text-[10px]">
                              {item.status.toUpperCase()}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Controls */}
                      <div className="flex items-center gap-1 shrink-0">
                        {item.status === 'paused' ? (
                          <button
                            onClick={() => resumeDownload(item.id)}
                            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                            title={t('downloads.resume')}
                          >
                            <Play className="w-4 h-4" />
                          </button>
                        ) : (
                          <button
                            onClick={() => pauseDownload(item.id)}
                            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                            title={t('downloads.pause')}
                          >
                            <Pause className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          onClick={() => cancelDownload(item.id)}
                          className="p-2 rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                          title={t('downloads.cancel')}
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <ProgressBar
                      percentage={percent}
                      colorVariant="primary"
                      animatedStripes={item.status === 'downloading'}
                      size="sm"
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Failed Downloads Section */}
        {failedDownloads.length > 0 && (
          <div className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-red-400">
              {t('downloads.failed')} ({failedDownloads.length})
            </h2>

            <div className="space-y-2">
              {failedDownloads.map((item) => (
                <div
                  key={item.id}
                  className="p-3 bg-red-950/20 border border-red-900/40 rounded-xl flex items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
                    <div className="min-w-0">
                      <h4 className="text-xs font-semibold text-white truncate">
                        {item.destination}
                      </h4>
                      <p className="text-[11px] text-red-300 truncate">
                        {item.error || 'Error en la conexión con el servidor'}
                      </p>
                    </div>
                  </div>

                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<RotateCcw className="w-3.5 h-3.5" />}
                    onClick={() => handleRetry(item)}
                  >
                    {t('downloads.retry')}
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Completed Downloads Section */}
        {completedDownloads.length > 0 && (
          <div className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
              {t('downloads.completed')} ({completedDownloads.length})
            </h2>

            <div className="space-y-2">
              {completedDownloads.map((item) => (
                <div
                  key={item.id}
                  className="p-3 bg-slate-900 border border-slate-800 rounded-xl flex items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <div className="min-w-0">
                      <h4 className="text-xs font-medium text-slate-200 truncate">
                        {item.destination}
                      </h4>
                      <span className="text-[10px] text-slate-500">Completado con éxito</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
