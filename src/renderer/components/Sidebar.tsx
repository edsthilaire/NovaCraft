import React, { useEffect, useMemo, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowDownToLine,
  Box,
  Boxes,
  Check,
  ChevronDown,
  CircleAlert,
  Clock3,
  Gamepad2,
  History,
  Loader2,
  Package,
  Play,
  Plus,
  Puzzle,
  Server,
  Settings,
  ShieldCheck,
  Shirt,
  UserRound,
  Users,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useDownloads } from '../hooks/useDownloads';
import type { InstanceInfo, JavaRuntimeProgress } from '../../shared/types';

type NavItem = { to: string; label: string; icon: React.ElementType };

const byMostRecent = (items: InstanceInfo[]) => [...items].sort((a, b) => {
  const left = a.lastPlayed ? new Date(a.lastPlayed).getTime() : 0;
  const right = b.lastPlayed ? new Date(b.lastPlayed).getTime() : 0;
  return right - left;
});

const describeInstance = (instance: InstanceInfo, vanillaLabel: string) => {
  const rawVersion = instance.minecraftVersion || '';
  const versionIsLoaderId = /^(fabric|forge|quilt|neoforge)-loader-/i.test(rawVersion);
  const gameVersion = versionIsLoaderId ? '' : rawVersion;
  const loaderType = (instance.loaderType || 'vanilla').replace(/-loader$/i, '').toLowerCase();
  const loaderName = loaderType === 'vanilla'
    ? vanillaLabel
    : `${loaderType.charAt(0).toUpperCase()}${loaderType.slice(1)}${instance.loaderVersion ? ` ${instance.loaderVersion}` : ''}`;
  return [gameVersion, loaderName].filter(Boolean).join(' · ');
};

export const Sidebar: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { profile } = useAuth();
  const { activeCount } = useDownloads();
  const [instances, setInstances] = useState<InstanceInfo[]>([]);
  const [selectedInstanceId, setSelectedInstanceId] = useState('');
  const [instancesLoading, setInstancesLoading] = useState(true);
  const [isLaunching, setIsLaunching] = useState(false);
  const [gameRunning, setGameRunning] = useState(false);
  const [launchStatus, setLaunchStatus] = useState('');
  const [launchError, setLaunchError] = useState('');

  const selectedInstance = useMemo(
    () => instances.find((instance) => instance.id === selectedInstanceId) ?? null,
    [instances, selectedInstanceId]
  );

  useEffect(() => {
    let mounted = true;
    let gameEventReceived = false;
    const api = window.api;
    const stopStarted = api?.instances?.onGameStarted?.(() => {
      gameEventReceived = true;
      if (mounted) setGameRunning(true);
    });
    const stopExited = api?.instances?.onGameExit?.((exit) => {
      gameEventReceived = true;
      if (!mounted) return;
      setGameRunning(false);
      if (exit.code !== 0) setLaunchError(t('home.launchExited', { code: exit.code ?? exit.signal ?? 'unknown' }));
    });

    const load = async () => {
      try {
        const [items, preferredId] = await Promise.all([
          api?.instances?.getAll?.() ?? Promise.resolve([]),
          api?.settings?.get?.<string>('selectedInstanceId', '') ?? Promise.resolve(''),
        ]);
        if (!mounted) return;
        const ordered = byMostRecent(items);
        setInstances(ordered);
        const initial = ordered.find((instance) => instance.id === preferredId) ?? ordered[0];
        if (initial) setSelectedInstanceId(initial.id);
      } catch (error) {
        console.warn('No se pudieron cargar las instancias de la barra lateral:', error);
      } finally {
        if (mounted) setInstancesLoading(false);
      }
    };

    void load();
    api?.instances?.isGameRunning?.().then((running) => {
      if (mounted && !gameEventReceived) setGameRunning(running);
    }).catch(() => {});

    return () => {
      mounted = false;
      stopStarted?.();
      stopExited?.();
    };
  }, [t]);

  const selectInstance = async (instance: InstanceInfo) => {
    setSelectedInstanceId(instance.id);
    setLaunchError('');
    try {
      await window.api?.settings?.set?.('selectedInstanceId', instance.id);
    } catch (error) {
      console.warn('No se pudo guardar la instancia seleccionada:', error);
    }
    window.dispatchEvent(new CustomEvent('novacraft:instance-selected', { detail: instance.id }));
  };

  const launchSelectedInstance = async () => {
    if (isLaunching || gameRunning) return;
    if (!selectedInstance) {
      navigate('/instances');
      return;
    }

    setIsLaunching(true);
    setLaunchError('');
    setLaunchStatus('');
    const stopProgress = window.api?.java?.onRuntimeProgress?.((progress: JavaRuntimeProgress) => {
      if (progress.stage === 'downloading') {
        const percent = progress.totalBytes
          ? Math.min(100, Math.floor(((progress.downloadedBytes || 0) / progress.totalBytes) * 100))
          : 0;
        setLaunchStatus(t('home.runtimeDownloading', { version: progress.majorVersion, percent }));
      } else if (progress.stage === 'verifying') {
        setLaunchStatus(t('home.runtimeVerifying', { version: progress.majorVersion }));
      } else {
        setLaunchStatus(t('home.runtimeInstalling', { version: progress.majorVersion }));
      }
    });

    try {
      const result = await window.api?.instances?.launch?.(selectedInstance.id);
      if (!result?.success) setLaunchError(result?.error || t('home.launchFailed'));
    } catch (error) {
      setLaunchError(error instanceof Error ? error.message : t('home.launchFailed'));
    } finally {
      stopProgress?.();
      setLaunchStatus('');
      setIsLaunching(false);
    }
  };

  const contentItems: NavItem[] = [
    { to: '/mods', label: t('nav.mods'), icon: Puzzle },
    { to: '/modpacks', label: t('nav.modpacks'), icon: Package },
    { to: '/versions', label: t('nav.versions'), icon: History },
  ];
  const customizationItems: NavItem[] = [
    { to: '/skins', label: t('nav.skins'), icon: Shirt },
    { to: '/accounts', label: t('nav.accounts'), icon: Users },
  ];
  const renderNavItem = (item: NavItem, inset = false) => {
    const Icon = item.icon;
    return (
      <NavLink
        key={item.to}
        to={item.to}
        className={({ isActive }) => `group flex h-9 items-center gap-3 rounded-lg px-2.5 text-[13px] font-medium transition-colors ${inset ? 'ml-3 h-8 text-xs' : ''} ${isActive ? 'bg-white/[0.11] text-white' : 'text-slate-400 hover:bg-white/[0.06] hover:text-slate-100'}`}
      >
        <Icon className={`h-[17px] w-[17px] shrink-0 ${inset ? 'h-4 w-4' : ''}`} />
        <span className="min-w-0 truncate">{item.label}</span>
      </NavLink>
    );
  };

  const selectedDescriptor = selectedInstance ? describeInstance(selectedInstance, t('home.vanilla')) : '';
  const playLabel = gameRunning ? t('home.gameRunning') : isLaunching ? t('home.launching') : t('home.play');

  return (
    <aside className="flex h-full w-[224px] shrink-0 flex-col border-r border-white/[0.07] bg-[#101115] text-slate-100 select-none">
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pb-3">
        <div className="flex h-[54px] shrink-0 items-center gap-2.5 px-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-gradient-to-br from-blue-500 to-violet-600 text-white shadow-lg shadow-blue-950/40">
            <Gamepad2 className="h-[18px] w-[18px]" />
          </div>
          <div className="min-w-0 flex-1 leading-tight">
            <div className="truncate text-[13px] font-bold">NovaCraft</div>
            <div className="mt-0.5 text-[9px] font-bold uppercase tracking-[0.16em] text-blue-400">Launcher</div>
          </div>
        </div>

        <div className="mb-3 flex items-center gap-2 rounded-xl border border-white/[0.06] bg-black/20 p-2">
          {profile?.skinUrl ? (
            <img src={profile.skinUrl} alt="" className="h-9 w-9 shrink-0 rounded-lg border border-white/10 bg-slate-800 object-cover" />
          ) : (
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-slate-800 text-slate-400"><UserRound className="h-5 w-5" /></span>
          )}
          <NavLink to="/accounts" className="min-w-0 flex-1 rounded-md text-left hover:text-white">
            <span className="block truncate text-[10px] text-slate-500">{profile ? t('sidebar.loggedInAs') : t('sidebar.profile')}</span>
            <span className="mt-0.5 block truncate text-xs font-semibold text-slate-100">{profile?.username || t('home.greetingOffline')}</span>
          </NavLink>
          {profile && profile.type !== 'offline' && <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" />}
          <NavLink to="/settings" title={t('nav.settings')} aria-label={t('nav.settings')} className="rounded-md p-1.5 text-slate-500 hover:bg-white/[0.08] hover:text-white">
            <Settings className="h-4 w-4" />
          </NavLink>
        </div>

        <nav aria-label="NovaCraft" className="space-y-1">
          {renderNavItem({ to: '/', label: t('nav.home'), icon: Boxes })}

          <div className="px-2.5 pb-0.5 pt-3 text-[9px] font-bold uppercase tracking-[0.18em] text-slate-600">{t('sidebar.contentHub')}</div>
          {contentItems.map((item) => renderNavItem(item, true))}
          {renderNavItem({ to: '/servers', label: t('nav.servers'), icon: Server })}

          <div className="px-2.5 pb-0.5 pt-3 text-[9px] font-bold uppercase tracking-[0.18em] text-slate-600">{t('sidebar.customization')}</div>
          {customizationItems.map((item) => renderNavItem(item, true))}
        </nav>

        <div className="mb-1 mt-4 flex items-center justify-between px-2.5">
          <button onClick={() => navigate('/instances')} className="flex items-center gap-2 text-[9px] font-bold uppercase tracking-[0.18em] text-slate-500 hover:text-slate-200">
            <Boxes className="h-3.5 w-3.5" /> {t('sidebar.library')}
            <ChevronDown className="h-3 w-3" />
          </button>
          <button onClick={() => navigate('/instances')} title={t('sidebar.addInstance')} aria-label={t('sidebar.addInstance')} className="rounded-md p-1 text-slate-500 hover:bg-white/[0.08] hover:text-white">
            <Plus className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-1">
          {instancesLoading ? (
            <div className="flex items-center gap-2 px-3 py-3 text-xs text-slate-600"><Loader2 className="h-3.5 w-3.5 animate-spin" />{t('sidebar.loadingInstances')}</div>
          ) : instances.length === 0 ? (
            <button onClick={() => navigate('/instances')} className="w-full rounded-lg px-3 py-2 text-left text-[11px] leading-4 text-slate-500 hover:bg-white/[0.05] hover:text-slate-300">{t('sidebar.emptyLibrary')}</button>
          ) : instances.map((instance) => {
            const active = instance.id === selectedInstanceId;
            return (
              <button
                key={instance.id}
                onClick={() => { void selectInstance(instance); }}
                title={`${instance.name} · ${instance.minecraftVersion}`}
                aria-pressed={active}
                className={`group flex w-full min-w-0 items-center gap-2 rounded-lg px-2.5 py-2 text-left transition-colors ${active ? 'bg-violet-500/25 text-white' : 'text-slate-400 hover:bg-white/[0.06] hover:text-slate-100'}`}
              >
                <span className="relative flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-md bg-slate-800 text-emerald-300">
                  {instance.icon ? <img src={instance.icon} alt="" className="h-full w-full object-cover" /> : <Box className="h-4 w-4" />}
                  {active && <span className="absolute inset-0 flex items-center justify-center bg-violet-950/50"><Check className="h-3 w-3" /></span>}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[11px] font-semibold">{instance.name}</span>
                  <span className={`mt-0.5 block truncate text-[9px] ${active ? 'text-violet-200/80' : 'text-slate-600'}`}>{describeInstance(instance, t('home.vanilla'))}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="shrink-0 border-t border-white/[0.07] bg-black/15 p-2">
        <NavLink to="/downloads" className={({ isActive }) => `mb-2 flex h-9 items-center gap-3 rounded-lg px-2.5 text-[12px] font-medium ${isActive ? 'bg-white/[0.11] text-white' : 'text-slate-400 hover:bg-white/[0.06] hover:text-white'}`}>
          <ArrowDownToLine className="h-4 w-4" />
          <span className="flex-1">{t('nav.downloads')}</span>
          {activeCount > 0 && <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-blue-500 px-1 text-[10px] font-bold text-white">{activeCount}</span>}
        </NavLink>

        {selectedInstance && (
          <div className="mb-2 flex items-center justify-between gap-2 px-2">
            <div className="min-w-0">
              <div className="truncate text-[10px] font-semibold text-slate-200">{selectedInstance.name}</div>
              <div className="mt-0.5 flex items-center gap-1 text-[9px] text-slate-500"><Clock3 className="h-3 w-3" />{selectedDescriptor}</div>
            </div>
          </div>
        )}

        {(launchError || launchStatus) && (
          <div role={launchError ? 'alert' : 'status'} className={`mb-2 flex items-start gap-1.5 rounded-lg px-2 py-1.5 text-[9px] leading-4 ${launchError ? 'bg-rose-500/10 text-rose-300' : 'bg-blue-500/10 text-blue-200'}`}>
            {launchError ? <CircleAlert className="mt-0.5 h-3 w-3 shrink-0" /> : <Loader2 className="mt-0.5 h-3 w-3 shrink-0 animate-spin" />}
            <span className="line-clamp-2 min-w-0">{launchError || launchStatus}</span>
          </div>
        )}

        <button
          onClick={() => { void launchSelectedInstance(); }}
          disabled={isLaunching || gameRunning || (instances.length > 0 && !selectedInstance)}
          className="group flex h-[52px] w-full items-center gap-3 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-500 px-3 text-left text-white shadow-lg shadow-indigo-950/40 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-70"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/20 transition-transform group-hover:scale-105">
            {isLaunching ? <Loader2 className="h-4 w-4 animate-spin" /> : gameRunning ? <Check className="h-4 w-4" /> : <Play className="h-4 w-4 fill-current" />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-extrabold tracking-wide">{playLabel}</span>
            <span className="mt-0.5 block truncate text-[9px] font-medium text-white/75">{selectedInstance ? selectedDescriptor : t('sidebar.chooseInstance')}</span>
          </span>
          {instances.length > 1 && <span className="sr-only">{t('sidebar.selectInLibrary')}</span>}
        </button>
      </div>
    </aside>
  );
};
