import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import {
  AlertCircle,
  ArrowUpRight,
  Box,
  Check,
  ChevronRight,
  Clock3,
  Copy,
  FileText,
  FolderOpen,
  Gamepad2,
  Loader2,
  Play,
  Plus,
  Puzzle,
  Settings2,
  Sparkles,
  Wifi,
  WifiOff
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { Button } from '../components/Button';
import type { InstanceInfo, ModInfo } from '../../shared/types';

const formatPlayTime = (minutes = 0) => {
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  if (hours === 0) return `${remainingMinutes} min`;
  return remainingMinutes ? `${hours} h ${remainingMinutes} min` : `${hours} h`;
};

const formatDate = (date?: string) => {
  if (!date) return null;
  const parsed = new Date(date);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toLocaleDateString();
};

export const HomePage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { profile, offlineLaunchMode, loading: authLoading, setOfflineMode } = useAuth();
  const reduceMotion = useReducedMotion();

  const [lastInstance, setLastInstance] = useState<InstanceInfo | null>(null);
  const [mods, setMods] = useState<ModInfo[]>([]);
  const [modsLoading, setModsLoading] = useState(false);
  const [isLaunching, setIsLaunching] = useState(false);
  const [gameRunning, setGameRunning] = useState(false);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [launchErrorCopied, setLaunchErrorCopied] = useState(false);
  const [launchStatus, setLaunchStatus] = useState('');
  const [offlineModeError, setOfflineModeError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const gameStateEventReceived = useRef(false);

  const handleOfflineModeToggle = async () => {
    setOfflineModeError(null);
    if (!profile || profile.type === 'offline') {
      navigate('/accounts');
      return;
    }
    try {
      await setOfflineMode(!offlineLaunchMode);
    } catch (error) {
      setOfflineModeError(error instanceof Error ? error.message : t('home.offlineToggleFailed'));
    }
  };

  useEffect(() => {
    let mounted = true;
    const stopListeningForStart = window.api?.instances?.onGameStarted(() => {
      gameStateEventReceived.current = true;
      setGameRunning(true);
    });
    const stopListeningForExit = window.api?.instances?.onGameExit((exit) => {
      gameStateEventReceived.current = true;
      setGameRunning(false);
      if (exit.code !== 0) {
        setLaunchError(t('home.launchExited', { code: exit.code ?? exit.signal ?? 'desconocido' }));
      }
    });

    if (window.api?.instances?.isGameRunning) {
      void window.api.instances.isGameRunning()
        .then((running) => {
          if (mounted && !gameStateEventReceived.current) setGameRunning(running);
        })
        .catch((error) => console.warn('No se pudo comprobar si Minecraft sigue abierto:', error));
    }

    const loadHome = async () => {
      setLoading(true);
      try {
        const list = await window.api?.instances?.getAll?.() ?? [];
        const sorted = [...list].sort((a, b) => {
          const timeA = a.lastPlayed ? new Date(a.lastPlayed).getTime() : 0;
          const timeB = b.lastPlayed ? new Date(b.lastPlayed).getTime() : 0;
          return timeB - timeA;
        });
        if (!mounted) return;
        const preferredId = await window.api?.settings?.get?.<string>('selectedInstanceId', '') ?? '';
        const selected = sorted.find((instance) => instance.id === preferredId) ?? sorted[0] ?? null;
        setLastInstance(selected);

        if (selected && window.api?.mods?.getInstalled) {
          setModsLoading(true);
          try {
            const installed = await window.api.mods.getInstalled(selected.id);
            if (mounted) setMods(Array.isArray(installed) ? installed : []);
          } catch {
            if (mounted) setMods([]);
          } finally {
            if (mounted) setModsLoading(false);
          }
        } else if (mounted) {
          setMods([]);
        }
      } catch (error) {
        console.error('Error loading the selected instance:', error);
      } finally {
        if (mounted) setLoading(false);
      }
    };

    void loadHome();
    return () => {
      mounted = false;
      stopListeningForStart?.();
      stopListeningForExit?.();
    };
  }, [t]);

  useEffect(() => {
    let mounted = true;
    const handleInstanceSelection = (event: Event) => {
      const instanceId = (event as CustomEvent<string>).detail;
      void window.api?.instances?.getAll?.().then(async (list) => {
        if (!mounted) return;
        const selected = list.find((instance) => instance.id === instanceId) ?? null;
        setLastInstance(selected);
        setModsLoading(Boolean(selected));
        if (!selected) {
          setMods([]);
          return;
        }
        try {
          const installed = await window.api?.mods?.getInstalled?.(selected.id) ?? [];
          if (mounted) setMods(Array.isArray(installed) ? installed : []);
        } catch {
          if (mounted) setMods([]);
        } finally {
          if (mounted) setModsLoading(false);
        }
      }).catch((error) => console.warn('No se pudo cambiar la instancia activa:', error));
    };

    window.addEventListener('novacraft:instance-selected', handleInstanceSelection);
    return () => {
      mounted = false;
      window.removeEventListener('novacraft:instance-selected', handleInstanceSelection);
    };
  }, []);

  const handleLaunch = async (instanceId: string) => {
    if (gameRunning || isLaunching) return;
    setIsLaunching(true);
    setLaunchError(null);
    setLaunchStatus('');
    const stopListening = window.api?.java?.onRuntimeProgress((progress) => {
      if (progress.stage === 'downloading') {
        const percent = progress.totalBytes
          ? Math.min(100, Math.floor((progress.downloadedBytes || 0) / progress.totalBytes * 100))
          : 0;
        setLaunchStatus(t('home.runtimeDownloading', { version: progress.majorVersion, percent }));
      } else if (progress.stage === 'verifying') {
        setLaunchStatus(t('home.runtimeVerifying', { version: progress.majorVersion }));
      } else {
        setLaunchStatus(t('home.runtimeInstalling', { version: progress.majorVersion }));
      }
    });
    try {
      if (window.api?.instances?.launch) {
        const result = await window.api.instances.launch(instanceId);
        if (!result.success && result.error) setLaunchError(result.error);
        else if (result.success && await window.api.settings.get<boolean>('minimizeOnLaunch', false)) {
          await window.api.window.minimize();
        }
      }
    } catch (error) {
      setLaunchError(error instanceof Error ? error.message : 'Error al iniciar Minecraft');
    } finally {
      stopListening?.();
      setLaunchStatus('');
      setIsLaunching(false);
    }
  };

  const openInstanceFolder = async () => {
    if (!lastInstance?.path || !window.api?.system?.openFolder) return;
    try {
      await window.api.system.openFolder(lastInstance.path);
    } catch (error) {
      setLaunchError(error instanceof Error ? error.message : t('home.openFolderFailed'));
    }
  };

  const copyLaunchError = async () => {
    if (!launchError || !window.api?.system?.copyText) return;
    try {
      await window.api.system.copyText(launchError);
      setLaunchErrorCopied(true);
    } catch {
      setLaunchErrorCopied(false);
    }
  };

  const openInstanceLogs = async () => {
    if (!lastInstance?.path || !window.api?.system?.openFolder) return;
    try {
      await window.api.system.openFolder(`${lastInstance.path}/logs`);
    } catch (error) {
      console.warn('No se pudo abrir la carpeta de registros:', error);
      await openInstanceFolder();
    }
  };

  const loaderLabel = lastInstance?.loaderType && lastInstance.loaderType !== 'vanilla'
    ? `${lastInstance.loaderType[0].toUpperCase()}${lastInstance.loaderType.slice(1)}${lastInstance.loaderVersion ? ` ${lastInstance.loaderVersion}` : ''}`
    : t('home.vanilla');
  const lastPlayedDate = formatDate(lastInstance?.lastPlayed);
  const visibleMods = mods.slice(0, 4);

  return (
    <div className="home-scene relative flex-1 min-h-0 overflow-y-auto">
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <div className="home-scene-glow absolute -right-24 -top-36 h-[32rem] w-[32rem] rounded-full" />
        <div className="absolute inset-0 opacity-30 [background-image:linear-gradient(115deg,transparent_0%,rgba(255,255,255,0.025)_50%,transparent_100%)]" />
      </div>

      <div className="relative z-10 flex min-h-full flex-col px-5 py-6 sm:px-8 sm:py-8 lg:px-12 lg:py-10">
        <motion.header
          initial={reduceMotion ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: reduceMotion ? 0 : 0.3, ease: 'easeOut' }}
          className="flex flex-wrap items-start justify-between gap-5"
        >
          <div className="min-w-0 flex-1">
            <div className="mb-3 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-blue-300/80">
              <Sparkles className="h-3.5 w-3.5" />
              <span>{t('home.instanceLabel')}</span>
              {offlineLaunchMode && (
                <span className="ml-1 inline-flex items-center gap-1 rounded-full border border-amber-400/20 bg-amber-400/10 px-2 py-1 text-[9px] tracking-normal text-amber-200">
                  <WifiOff className="h-3 w-3" />{t('home.offlineActive')}
                </span>
              )}
            </div>
            <h1 className="truncate text-3xl font-semibold tracking-tight text-white sm:text-4xl lg:text-5xl">
              {loading ? t('common.loading') : lastInstance?.name ?? t('home.greetingOffline')}
            </h1>
            {lastInstance ? (
              <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3 text-xs">
                <div className="border-l border-white/15 pl-3">
                  <div className="text-[9px] font-semibold uppercase tracking-[0.12em] text-slate-500">{t('home.versionLabel')}</div>
                  <div className="mt-1 font-medium text-slate-200">{lastInstance.minecraftVersion} · {loaderLabel}</div>
                </div>
                <div className="border-l border-white/15 pl-3">
                  <div className="text-[9px] font-semibold uppercase tracking-[0.12em] text-slate-500">{t('home.playtimeLabel')}</div>
                  <div className="mt-1 inline-flex items-center gap-1.5 font-medium text-slate-200">
                    <Clock3 className="h-3.5 w-3.5 text-slate-500" />
                    {lastInstance.totalPlayTimeMinutes ? formatPlayTime(lastInstance.totalPlayTimeMinutes) : t('home.neverPlayed')}
                  </div>
                </div>
                <div className="border-l border-white/15 pl-3">
                  <div className="text-[9px] font-semibold uppercase tracking-[0.12em] text-slate-500">{t('home.lastPlayedLabel')}</div>
                  <div className="mt-1 font-medium text-slate-200">{lastPlayedDate ?? t('home.neverPlayed')}</div>
                </div>
              </div>
            ) : !loading ? (
              <p className="mt-3 max-w-lg text-sm text-slate-400">{t('home.noInstancesDesc')}</p>
            ) : null}
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              loading={authLoading}
              onClick={handleOfflineModeToggle}
              icon={offlineLaunchMode ? <Wifi className="h-4 w-4" /> : <WifiOff className="h-4 w-4" />}
              title={offlineLaunchMode ? t('home.offlineTurnOff') : t('home.offlineTurnOn')}
              aria-describedby="offline-mode-help"
              className="border border-white/[0.08] bg-black/20 text-slate-300 hover:bg-white/[0.06]"
            >
              {!profile || profile.type === 'offline'
                ? t('home.offlineSetUp')
                : offlineLaunchMode ? t('home.offlineTurnOff') : t('home.offlineTurnOn')}
            </Button>
            <span id="offline-mode-help" className="sr-only">
              {!profile
                ? t('home.offlineNeedsAccount')
                : profile.type === 'offline' ? t('home.offlineLocalProfile') : t('home.offlineHint')}
            </span>
            {lastInstance && (
              <>
                <button
                  type="button"
                  onClick={() => navigate('/instances')}
                  title={t('home.manageInstance')}
                  aria-label={t('home.manageInstance')}
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/[0.08] bg-black/20 text-slate-400 hover:bg-white/[0.07] hover:text-white"
                >
                  <Settings2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void openInstanceFolder()}
                  title={t('home.openInstanceFolder')}
                  aria-label={t('home.openInstanceFolder')}
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/[0.08] bg-black/20 text-slate-400 hover:bg-white/[0.07] hover:text-white"
                >
                  <FolderOpen className="h-4 w-4" />
                </button>
              </>
            )}
          </div>
        </motion.header>

        {offlineModeError && (
          <div role="alert" className="mt-4 flex items-center gap-2 text-xs text-red-300">
            <AlertCircle className="h-4 w-4 shrink-0" />{offlineModeError}
          </div>
        )}
        {launchError && (
          <div role="alert" className="mt-5 flex flex-wrap items-center gap-3 rounded-xl border border-red-500/20 bg-red-950/45 px-4 py-3 text-sm text-red-200">
            <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
            <span className="min-w-0 flex-1 break-words">{launchError}</span>
            <div className="flex shrink-0 items-center gap-2">
              <button type="button" onClick={() => void copyLaunchError()} className="inline-flex items-center gap-1.5 rounded-lg border border-red-300/15 bg-red-300/[0.06] px-2.5 py-1.5 text-[11px] text-red-100 hover:bg-red-300/[0.12]">
                {launchErrorCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {launchErrorCopied ? t('home.errorCopied') : t('home.copyError')}
              </button>
              {lastInstance?.path && <button type="button" onClick={() => void openInstanceLogs()} className="inline-flex items-center gap-1.5 rounded-lg border border-red-300/15 bg-red-300/[0.06] px-2.5 py-1.5 text-[11px] text-red-100 hover:bg-red-300/[0.12]">
                <FileText className="h-3.5 w-3.5" />{t('home.openLogs')}
              </button>}
            </div>
          </div>
        )}
        {isLaunching && launchStatus && (
          <div role="status" aria-live="polite" className="mt-4 flex items-center gap-2 text-sm text-blue-200">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
            <span>{launchStatus}</span>
          </div>
        )}

        <div className="mt-auto grid grid-cols-1 items-end gap-5 pt-16 lg:grid-cols-[minmax(300px,480px)_1fr] lg:gap-8">
          {lastInstance ? (
            <>
              <motion.section
                initial={reduceMotion ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: reduceMotion ? 0 : 0.34, delay: reduceMotion ? 0 : 0.06 }}
                aria-labelledby="instance-mods-heading"
                className="overflow-hidden rounded-2xl border border-white/[0.09] bg-[#111722]/90 shadow-2xl shadow-black/30 backdrop-blur-xl"
              >
                <div className="flex items-center justify-between gap-4 border-b border-white/[0.07] px-4 py-3.5">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-500/10 text-blue-300">
                      <Puzzle className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <h2 id="instance-mods-heading" className="truncate text-sm font-semibold text-slate-100">{t('home.contentTitle')}</h2>
                      <p className="text-[11px] text-slate-500">{t('home.modsCount', { count: mods.length })}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('/mods')}
                    className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-blue-300 hover:text-blue-200"
                  >
                    {t('home.viewMods')}<ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="min-h-[148px] px-3 py-2">
                  {modsLoading ? (
                    <div className="flex h-[132px] items-center justify-center gap-2 text-xs text-slate-500">
                      <Loader2 className="h-4 w-4 animate-spin" />{t('home.loadingMods')}
                    </div>
                  ) : visibleMods.length ? (
                    <div className="divide-y divide-white/[0.05]">
                      {visibleMods.map((mod) => (
                        <div key={mod.fileName} className="flex items-center gap-3 px-1 py-2.5">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-800/90 text-slate-400">
                            <Box className="h-4 w-4" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-medium text-slate-200">{mod.name || mod.fileName}</div>
                            <div className="truncate text-[10px] text-slate-500">{mod.version || mod.fileName}</div>
                          </div>
                          <span
                            className={mod.enabled ? 'h-1.5 w-1.5 rounded-full bg-emerald-400' : 'h-1.5 w-1.5 rounded-full bg-slate-600'}
                            title={mod.enabled ? t('mods.enabled') : t('mods.disabled')}
                          />
                          {mod.enabled && <Check className="sr-only" aria-label={t('mods.enabled')} />}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => navigate('/mods')}
                      className="flex h-[132px] w-full flex-col items-center justify-center gap-2 rounded-xl text-xs text-slate-500 hover:bg-white/[0.025] hover:text-slate-300"
                    >
                      <Puzzle className="h-5 w-5 opacity-60" />
                      <span>{t('home.noModsInstalled')}</span>
                    </button>
                  )}
                </div>
              </motion.section>

              <div className="flex flex-col items-stretch gap-3 lg:items-end">
                <button
                  type="button"
                  onClick={() => navigate('/instances')}
                  className="inline-flex items-center justify-center gap-1 self-start text-xs text-slate-400 hover:text-white lg:self-end"
                >
                  {t('home.changeInstance')}<ChevronRight className="h-3.5 w-3.5" />
                </button>
                <Button
                  variant="success"
                  size="lg"
                  loading={isLaunching}
                  disabled={gameRunning}
                  title={gameRunning ? t('home.gameRunningHint') : undefined}
                  onClick={() => handleLaunch(lastInstance.id)}
                  icon={gameRunning ? <Gamepad2 className="h-5 w-5" /> : <Play className="h-5 w-5 fill-current" />}
                  className="h-14 w-full rounded-xl px-8 text-base shadow-lg shadow-emerald-950/40 lg:w-auto lg:min-w-[240px]"
                >
                  {gameRunning ? t('home.gameRunning') : isLaunching ? t('home.launching') : t('home.play')}
                </Button>
              </div>
            </>
          ) : (
            <div className="col-span-full flex min-h-52 flex-col items-center justify-center rounded-2xl border border-dashed border-white/10 bg-black/10 px-6 text-center">
              <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-500/10 text-blue-300">
                <Gamepad2 className="h-6 w-6" />
              </span>
              <h2 className="text-lg font-semibold text-white">{loading ? t('home.loadingInstances') : t('home.noInstances')}</h2>
              {!loading && (
                <>
                  <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-400">{t('home.noInstancesDesc')}</p>
                  <div className="mt-5 grid w-full max-w-xl gap-2 sm:grid-cols-2">
                    <button type="button" onClick={() => navigate('/accounts')} className="flex items-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.025] p-3 text-left hover:border-blue-400/25 hover:bg-blue-400/[0.05]">
                      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${profile ? 'bg-emerald-400/10 text-emerald-300' : 'bg-blue-400/10 text-blue-300'}`}>
                        {profile ? <Check className="h-4 w-4" /> : <span className="text-xs font-bold">1</span>}
                      </span>
                      <span><span className="block text-xs font-semibold text-slate-100">{profile ? t('home.setupAccountDone') : t('home.setupAccount')}</span><span className="mt-0.5 block text-[10px] text-slate-500">{t('home.setupAccountHint')}</span></span>
                    </button>
                    <button type="button" onClick={() => navigate('/versions')} className="flex items-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.025] p-3 text-left hover:border-blue-400/25 hover:bg-blue-400/[0.05]">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-400/10 text-xs font-bold text-blue-300">2</span>
                      <span><span className="block text-xs font-semibold text-slate-100">{t('home.setupVersion')}</span><span className="mt-0.5 block text-[10px] text-slate-500">{t('home.setupVersionHint')}</span></span>
                    </button>
                  </div>
                  <Button
                    variant="primary"
                    size="md"
                    onClick={() => navigate('/instances')}
                    icon={<Plus className="h-4 w-4" />}
                    className="mt-4"
                  >
                    {t('home.createFirstInstance')}
                  </Button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
