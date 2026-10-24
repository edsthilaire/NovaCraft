import React, { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  AlertCircle,
  ArrowDownToLine,
  CalendarClock,
  CheckCircle2,
  Compass,
  Download,
  Heart,
  Layers,
  Package,
  PackageOpen,
  Search,
  Share2,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { Button } from '../components/Button';
import { Input } from '../components/Input';
import { Select } from '../components/Select';
import { Modal } from '../components/Modal';
import type { InstanceInfo, ModpackRelease, ModpackSearchResult, ModpackSearchSort } from '../../shared/types';

const SORT_OPTIONS: Array<{ value: ModpackSearchSort; label: string }> = [
  { value: 'downloads', label: 'modpacks.sortDownloads' },
  { value: 'follows', label: 'modpacks.sortFollows' },
  { value: 'updated', label: 'modpacks.sortUpdated' },
];

const CATEGORY_OPTIONS = [
  '',
  'adventure',
  'optimization',
  'technology',
  'magic',
  'combat',
  'lightweight',
  'kitchen-sink',
];

function formatCount(value: number | undefined, locale: string): string {
  return new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(value || 0);
}

function formatRelativeDate(value: string | undefined, locale: string): string | null {
  if (!value) return null;
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return null;

  const deltaSeconds = Math.round((timestamp - Date.now()) / 1000);
  const sign = Math.sign(deltaSeconds) || 1;
  let amount = Math.abs(deltaSeconds);
  const units: Array<[number, Intl.RelativeTimeFormatUnit]> = [
    [60, 'second'],
    [60, 'minute'],
    [24, 'hour'],
    [30.4375, 'day'],
    [12, 'month'],
    [Number.POSITIVE_INFINITY, 'year'],
  ];
  let unit: Intl.RelativeTimeFormatUnit = 'second';
  for (const [threshold, currentUnit] of units) {
    unit = currentUnit;
    if (amount < threshold || currentUnit === 'year') break;
    amount /= threshold;
  }
  return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(Math.round(amount * sign), unit);
}

function getCategoryLabel(category: string): string {
  const labels: Record<string, string> = {
    client_and_server: 'Cliente y servidor',
    client_only: 'Solo cliente',
    server_only: 'Solo servidor',
    kitchen_sink: 'Kitchen sink',
    'kitchen-sink': 'Kitchen sink',
    mc: 'Minecraft',
  };
  return labels[category] || category.replace(/[-_]/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function getLoaderCategory(categories: string[]): string | undefined {
  return categories.find((category) => ['fabric', 'forge', 'neoforge', 'quilt'].includes(category.toLowerCase()));
}

const SUPPORTED_MODPACK_LOADERS = new Set(['fabric', 'forge', 'neoforge']);

function getUnsupportedLoader(release: ModpackRelease): string | undefined {
  return release.loaders.find((loader) => !SUPPORTED_MODPACK_LOADERS.has(loader.toLowerCase()));
}

export const ModpacksPage: React.FC = () => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const reduceMotion = useReducedMotion();
  const locale = i18n?.language?.startsWith('es') ? 'es' : 'en';

  const [instances, setInstances] = useState<InstanceInfo[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [communityPacks, setCommunityPacks] = useState<ModpackSearchResult[]>([]);
  const [activeTab, setActiveTab] = useState<'community' | 'local'>('community');
  const [sortBy, setSortBy] = useState<ModpackSearchSort>('downloads');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [loadingSearch, setLoadingSearch] = useState(true);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [installingPackId, setInstallingPackId] = useState<string | null>(null);
  const [selectedPack, setSelectedPack] = useState<ModpackSearchResult | null>(null);
  const [availableVersions, setAvailableVersions] = useState<ModpackRelease[]>([]);
  const [selectedReleaseId, setSelectedReleaseId] = useState('');
  const [loadingVersions, setLoadingVersions] = useState(false);
  const [versionPickerError, setVersionPickerError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [actionMessage, setActionMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [selectedInstanceToExport, setSelectedInstanceToExport] = useState('');
  const [exporting, setExporting] = useState(false);
  const searchRequestRef = useRef(0);
  const versionRequestRef = useRef(0);

  const localPacks = useMemo(
    () => instances.filter((instance) => instance.source === 'modpack-import'),
    [instances],
  );

  const refreshInstances = useCallback(async () => {
    if (!window.api?.instances?.getAll) return;
    const list = await window.api.instances.getAll();
    const loaded = list || [];
    setInstances(loaded);
    setSelectedInstanceToExport((current) => current || loaded[0]?.id || '');
  }, []);

  const runSearch = useCallback(async (
    query: string,
    sort: ModpackSearchSort,
    category: string,
  ) => {
    const requestId = ++searchRequestRef.current;
    setLoadingSearch(true);
    setSearchError(null);
    setActionMessage(null);
    try {
      if (!window.api?.modpacks?.search) throw new Error(t('modpacks.searchUnavailable'));
      const results = await window.api.modpacks.search(query.trim(), sort, category || undefined);
      if (requestId !== searchRequestRef.current) return;
      setCommunityPacks(Array.isArray(results) ? results : []);
    } catch (error) {
      if (requestId !== searchRequestRef.current) return;
      setSearchError(error instanceof Error ? error.message : t('modpacks.searchFailed'));
      setCommunityPacks([]);
    } finally {
      if (requestId === searchRequestRef.current) setLoadingSearch(false);
    }
  }, [t]);

  useEffect(() => {
    void refreshInstances().catch((error) => console.error('Error fetching instances:', error));
    void runSearch('', 'downloads', '');
    return () => {
      searchRequestRef.current++;
      versionRequestRef.current++;
    };
  }, [refreshInstances, runSearch]);

  const handleSearch = (event?: FormEvent) => {
    event?.preventDefault();
    void runSearch(searchQuery, sortBy, selectedCategory);
  };

  const chooseSort = (sort: ModpackSearchSort) => {
    setSortBy(sort);
    void runSearch(searchQuery, sort, selectedCategory);
  };

  const chooseCategory = (category: string) => {
    setSelectedCategory(category);
    void runSearch(searchQuery, sortBy, category);
  };

  const handleImport = async () => {
    setImporting(true);
    setActionMessage(null);
    try {
      if (!window.api?.modpacks?.importFromDialog) throw new Error(t('modpacks.importUnavailable'));
      const result = await window.api.modpacks.importFromDialog();
      if (result.canceled) return;
      if (!result.success) throw new Error(result.error || t('modpacks.importFailed'));
      await refreshInstances();
      setActiveTab('local');
      setActionMessage({ type: 'success', text: t('modpacks.importSuccess') });
    } catch (error) {
      setActionMessage({
        type: 'error',
        text: error instanceof Error ? error.message : t('modpacks.importFailed'),
      });
    } finally {
      setImporting(false);
    }
  };

  const handleChooseVersion = async (pack: ModpackSearchResult) => {
    const requestId = ++versionRequestRef.current;
    setSelectedPack(pack);
    setAvailableVersions([]);
    setSelectedReleaseId('');
    setLoadingVersions(true);
    setVersionPickerError(null);
    try {
      if (!window.api?.modpacks?.getVersions) throw new Error(t('modpacks.versionsUnavailable'));
      const versions = await window.api.modpacks.getVersions(pack.id);
      if (requestId !== versionRequestRef.current) return;
      if (!Array.isArray(versions) || versions.length === 0) throw new Error(t('modpacks.noVersions'));
      setAvailableVersions(versions);
      setSelectedReleaseId((versions.find((version) => !getUnsupportedLoader(version)) || versions[0]).id);
    } catch (error) {
      if (requestId !== versionRequestRef.current) return;
      setVersionPickerError(error instanceof Error ? error.message : t('modpacks.versionsFailed'));
    } finally {
      if (requestId === versionRequestRef.current) setLoadingVersions(false);
    }
  };

  const closeVersionPicker = () => {
    versionRequestRef.current++;
    setSelectedPack(null);
    setAvailableVersions([]);
    setSelectedReleaseId('');
    setLoadingVersions(false);
    setVersionPickerError(null);
  };

  const handleInstall = async () => {
    const pack = selectedPack;
    const release = availableVersions.find((version) => version.id === selectedReleaseId);
    if (!pack || !release || getUnsupportedLoader(release)) return;
    setInstallingPackId(pack.id);
    setVersionPickerError(null);
    setActionMessage(null);
    try {
      if (!window.api?.modpacks?.installFromModrinth) throw new Error(t('modpacks.installUnavailable'));
      const result = await window.api.modpacks.installFromModrinth(pack.id, release.id);
      if (!result.success) throw new Error(result.error || t('modpacks.installFailed'));
      await refreshInstances();
      closeVersionPicker();
      setActionMessage({ type: 'success', text: t('modpacks.installSuccess', { name: pack.name, version: release.versionNumber }) });
      setActiveTab('local');
    } catch (error) {
      setVersionPickerError(error instanceof Error ? error.message : t('modpacks.installFailed'));
    } finally {
      setInstallingPackId(null);
    }
  };

  const handleExport = async () => {
    if (!selectedInstanceToExport) return;
    setExporting(true);
    try {
      if (!window.api?.modpacks?.export) throw new Error(t('modpacks.exportFailed'));
      const result = await window.api.modpacks.export(
        selectedInstanceToExport,
        `./exports/${selectedInstanceToExport}.mrpack`,
      );
      if (!result.success) throw new Error(t('modpacks.exportFailed'));
      setActionMessage({ type: 'success', text: t('modpacks.exportSuccess') });
      setExportModalOpen(false);
    } catch (error) {
      setActionMessage({
        type: 'error',
        text: error instanceof Error ? error.message : t('modpacks.exportFailed'),
      });
    } finally {
      setExporting(false);
    }
  };

  const title = activeTab === 'community' ? t('modpacks.exploreTitle') : t('modpacks.myPacksTitle');
  const subtitle = activeTab === 'community' ? t('modpacks.exploreSubtitle') : t('modpacks.myPacksSubtitle');

  return (
    <div className="flex-1 h-full overflow-y-auto bg-slate-950/40 p-5 sm:p-6">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 pb-8">
        <motion.header
          initial={reduceMotion ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: reduceMotion ? 0 : 0.28, ease: 'easeOut' }}
          className="relative overflow-hidden rounded-2xl border border-white/[0.07] bg-gradient-to-br from-[#242629] via-[#202225] to-[#1b1d20] px-5 py-5 sm:px-6"
        >
          <div className="pointer-events-none absolute -right-12 -top-24 h-56 w-56 rounded-full bg-emerald-400/10 blur-3xl" />
          <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="mb-2 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-emerald-300/90">
                <Compass className="h-3.5 w-3.5" />
                <span>MODRINTH · MODPACKS</span>
              </div>
              <h1 className="text-2xl font-bold tracking-tight text-white sm:text-[28px]">{title}</h1>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-400 sm:text-sm">{subtitle}</p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Button variant="secondary" size="sm" loading={importing} onClick={handleImport} icon={<Upload className="h-4 w-4" />}>
                {t('modpacks.importButton')}
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setExportModalOpen(true)} icon={<Share2 className="h-4 w-4" />}>
                {t('modpacks.exportButton')}
              </Button>
            </div>
          </div>

          <div className="relative mt-5 flex w-fit items-center gap-1 rounded-xl border border-white/[0.07] bg-black/20 p-1">
            <button
              type="button"
              aria-pressed={activeTab === 'community'}
              onClick={() => setActiveTab('community')}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${activeTab === 'community' ? 'bg-[#35383d] text-white shadow-sm' : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-200'}`}
            >
              {t('modpacks.communityTitle')}
            </button>
            <button
              type="button"
              aria-pressed={activeTab === 'local'}
              onClick={() => setActiveTab('local')}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${activeTab === 'local' ? 'bg-[#35383d] text-white shadow-sm' : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-200'}`}
            >
              {t('modpacks.importedTitle')} <span className="ml-1 text-slate-500">{localPacks.length}</span>
            </button>
          </div>
        </motion.header>

        <AnimatePresence initial={false}>
          {actionMessage && (
            <motion.div
              key={actionMessage.text}
              initial={reduceMotion ? false : { opacity: 0, height: 0, y: -4 }}
              animate={{ opacity: 1, height: 'auto', y: 0 }}
              exit={reduceMotion ? undefined : { opacity: 0, height: 0 }}
              className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs ${actionMessage.type === 'success' ? 'border-emerald-400/20 bg-emerald-400/[0.08] text-emerald-100' : 'border-red-400/20 bg-red-400/[0.08] text-red-100'}`}
              role="status"
            >
              {actionMessage.type === 'success' ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" /> : <AlertCircle className="h-4 w-4 shrink-0 text-red-300" />}
              <span className="flex-1">{actionMessage.text}</span>
              <button type="button" className="rounded p-1 text-current/70 hover:text-current" aria-label={t('common.close')} onClick={() => setActionMessage(null)}>
                <X className="h-3.5 w-3.5" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {activeTab === 'community' ? (
          <section className="flex flex-col gap-4" aria-label={t('modpacks.communityTitle')}>
            <form onSubmit={handleSearch} className="flex flex-col gap-3 sm:flex-row">
              <div className="min-w-0 flex-1">
                <Input
                  placeholder={t('modpacks.searchPlaceholder')}
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  icon={<Search className="h-4 w-4" />}
                  aria-label={t('modpacks.searchPlaceholder')}
                  className="h-11 rounded-xl border-white/[0.08] bg-[#1b1d20] focus:border-emerald-400/60 focus:ring-emerald-400/20"
                />
              </div>
              <Button variant="primary" size="md" loading={loadingSearch} type="submit" icon={<Search className="h-4 w-4" />} className="min-w-28 bg-emerald-600 hover:bg-emerald-500 shadow-emerald-500/15 focus:ring-emerald-500">
                {t('common.search')}
              </Button>
            </form>

            <div className="flex flex-col gap-3 border-b border-white/[0.07] pb-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex gap-2 overflow-x-auto pb-1 lg:pb-0" role="group" aria-label={t('modpacks.categories')}>
                {CATEGORY_OPTIONS.map((category) => (
                  <button
                    key={category || 'all'}
                    type="button"
                    aria-pressed={selectedCategory === category}
                    disabled={loadingSearch}
                    onClick={() => chooseCategory(category)}
                    className={`whitespace-nowrap rounded-full border px-3 py-1.5 text-[11px] font-medium transition-all disabled:cursor-wait disabled:opacity-60 ${selectedCategory === category ? 'border-emerald-300/30 bg-emerald-300/10 text-emerald-100' : 'border-white/[0.07] bg-[#1d1f22] text-slate-400 hover:border-white/[0.14] hover:text-slate-200'}`}
                  >
                    {category ? getCategoryLabel(category) : t('modpacks.categoryAll')}
                  </button>
                ))}
              </div>

              <div className="flex shrink-0 items-center gap-1 rounded-lg border border-white/[0.07] bg-[#1b1d20] p-1" role="group" aria-label={t('modpacks.sortLabel')}>
                {SORT_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={sortBy === option.value}
                    disabled={loadingSearch}
                    onClick={() => chooseSort(option.value)}
                    className={`rounded-md px-2.5 py-1.5 text-[10px] font-semibold transition-colors disabled:opacity-60 sm:text-[11px] ${sortBy === option.value ? 'bg-[#35383d] text-white' : 'text-slate-500 hover:text-slate-200'}`}
                  >
                    {t(option.label)}
                  </button>
                ))}
              </div>
            </div>

            {searchError && (
              <div className="flex items-start gap-2.5 rounded-xl border border-red-400/20 bg-red-400/[0.07] px-4 py-3 text-xs text-red-100" role="alert">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-300" />
                <span className="flex-1">{searchError}</span>
                <button type="button" className="text-red-200 underline decoration-red-200/30 underline-offset-2 hover:text-white" onClick={() => handleSearch()}>
                  {t('modpacks.retry')}
                </button>
              </div>
            )}

            <div className="flex items-center justify-between gap-3 px-1">
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <Sparkles className="h-3.5 w-3.5 text-emerald-300" />
                <span>{searchQuery.trim() ? t('modpacks.resultsFor', { query: searchQuery.trim() }) : t('modpacks.popularNow')}</span>
              </div>
              {!loadingSearch && communityPacks.length > 0 && (
                <span className="text-[10px] tabular-nums text-slate-600">{t('modpacks.resultsCount', { count: communityPacks.length })}</span>
              )}
            </div>

            {loadingSearch ? (
              <div className="space-y-3" aria-label={t('modpacks.loading')} aria-busy="true">
                {[0, 1, 2, 3].map((item) => (
                  <div key={item} className="flex animate-pulse gap-4 rounded-2xl border border-white/[0.06] bg-[#202225] p-3">
                    <div className="h-[92px] w-[92px] shrink-0 rounded-xl bg-white/[0.07]" />
                    <div className="flex flex-1 flex-col justify-center gap-3 py-1">
                      <div className="h-4 w-2/5 rounded bg-white/[0.08]" />
                      <div className="h-3 w-4/5 rounded bg-white/[0.06]" />
                      <div className="h-3 w-3/5 rounded bg-white/[0.06]" />
                    </div>
                  </div>
                ))}
              </div>
            ) : communityPacks.length === 0 ? (
              <div className="flex min-h-64 flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.1] bg-[#1b1d20]/70 px-6 text-center">
                <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-white/[0.08] bg-[#25272a] text-slate-500">
                  <Search className="h-6 w-6" />
                </div>
                <h2 className="text-sm font-semibold text-slate-200">{t(searchQuery.trim() ? 'modpacks.noResultsTitle' : 'modpacks.noPacks')}</h2>
                <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-500">{t(searchQuery.trim() ? 'modpacks.noResultsDesc' : 'modpacks.noPacksDesc')}</p>
                {searchQuery.trim() && (
                  <button type="button" className="mt-3 text-xs font-medium text-emerald-300 hover:text-emerald-200" onClick={() => { setSearchQuery(''); void runSearch('', sortBy, selectedCategory); }}>
                    {t('modpacks.clearSearch')}
                  </button>
                )}
              </div>
            ) : (
              <motion.div
                initial={reduceMotion ? false : 'hidden'}
                animate="visible"
                variants={{
                  hidden: {},
                  visible: { transition: { staggerChildren: reduceMotion ? 0 : 0.045 } },
                }}
                className="space-y-3"
              >
                {communityPacks.map((pack) => {
                  const loader = getLoaderCategory(pack.categories || []);
                  const relativeDate = formatRelativeDate(pack.dateModified, locale);
                  const displayedCategories = (pack.categories || [])
                    .filter((category) => !['fabric', 'forge', 'neoforge', 'quilt'].includes(category.toLowerCase()))
                    .slice(0, 3);
                  const environment = pack.environment || [];
                  const version = pack.versions?.[0];

                  return (
                    <motion.article
                      key={pack.id}
                      variants={{ hidden: { opacity: 0, y: reduceMotion ? 0 : 8 }, visible: { opacity: 1, y: 0 } }}
                      whileHover={reduceMotion ? undefined : { y: -1 }}
                      transition={{ duration: 0.16 }}
                      className="group flex flex-col gap-3 rounded-2xl border border-white/[0.07] bg-[#202225] p-3 transition-colors hover:border-white/[0.14] hover:bg-[#25272a] sm:flex-row sm:items-center sm:gap-4 sm:p-3.5"
                    >
                      <div className="relative h-[92px] w-[92px] shrink-0 overflow-hidden rounded-xl border border-white/[0.08] bg-gradient-to-br from-emerald-500/15 via-slate-700/40 to-indigo-500/20">
                        <div className="absolute inset-0 flex items-center justify-center text-slate-400/70">
                          <PackageOpen className="h-8 w-8" />
                        </div>
                        {pack.iconUrl && (
                          <img
                            src={pack.iconUrl}
                            alt=""
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            onError={(event) => { event.currentTarget.style.display = 'none'; }}
                            className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                          />
                        )}
                      </div>

                      <div className="min-w-0 flex-1 py-0.5">
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <h2 className="truncate text-[15px] font-bold leading-tight text-slate-100 transition-colors group-hover:text-white">{pack.name}</h2>
                          <span className="text-[11px] text-slate-500">{t('modpacks.author', { author: pack.author })}</span>
                        </div>
                        <p className="mt-1.5 line-clamp-2 max-w-3xl text-[11px] leading-relaxed text-slate-400 sm:text-xs">{pack.summary}</p>

                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                          {environment.slice(0, 1).map((item) => (
                            <span key={item} className="rounded-full border border-white/[0.08] bg-white/[0.035] px-2 py-0.5 text-[9px] text-slate-400">{getCategoryLabel(item)}</span>
                          ))}
                          {displayedCategories.map((category) => (
                            <span key={category} className="rounded-full border border-white/[0.08] bg-white/[0.035] px-2 py-0.5 text-[9px] text-slate-400">{getCategoryLabel(category)}</span>
                          ))}
                          {loader && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300/15 bg-emerald-300/[0.07] px-2 py-0.5 text-[9px] text-emerald-200/90">
                              <Layers className="h-2.5 w-2.5" />{getCategoryLabel(loader)}
                            </span>
                          )}
                          {version && <span className="rounded-full border border-white/[0.08] bg-white/[0.035] px-2 py-0.5 text-[9px] text-slate-500">MC {version}</span>}
                          {pack.categories.length > 4 && <span className="px-1 text-[9px] text-slate-500">+{pack.categories.length - 4}</span>}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center justify-between gap-3 border-t border-white/[0.06] pt-3 sm:min-w-[225px] sm:flex-col sm:items-end sm:justify-center sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0">
                        <div className="flex items-center gap-3.5 text-[10px] tabular-nums text-slate-400">
                          <span className="inline-flex items-center gap-1" title={t('modpacks.downloads', { count: pack.downloads })}>
                            <Download className="h-3.5 w-3.5 text-slate-500" />{formatCount(pack.downloads, locale)}
                          </span>
                          <span className="inline-flex items-center gap-1" title={t('modpacks.followers', { count: pack.followers || 0 })}>
                            <Heart className="h-3.5 w-3.5 text-rose-300/70" />{formatCount(pack.followers, locale)}
                          </span>
                          {relativeDate && <span className="inline-flex items-center gap-1 text-slate-500"><CalendarClock className="h-3.5 w-3.5" />{relativeDate}</span>}
                        </div>
                        <Button
                          variant="secondary"
                          size="sm"
                          loading={installingPackId === pack.id}
                          disabled={Boolean(installingPackId && installingPackId !== pack.id)}
                          onClick={() => void handleChooseVersion(pack)}
                          icon={<ArrowDownToLine className="h-3.5 w-3.5" />}
                          className="min-w-28 border-emerald-300/15 text-emerald-100 hover:border-emerald-300/30 hover:bg-emerald-300/[0.08]"
                        >
                          {t('modpacks.chooseVersion')}
                        </Button>
                      </div>
                    </motion.article>
                  );
                })}
              </motion.div>
            )}
          </section>
        ) : (
          <section className="flex flex-col gap-4" aria-label={t('modpacks.importedTitle')}>
            {localPacks.length === 0 ? (
              <div className="flex min-h-72 flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.1] bg-[#1b1d20]/70 px-6 text-center">
                <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-white/[0.08] bg-[#25272a] text-slate-500">
                  <Package className="h-6 w-6" />
                </div>
                <h2 className="text-sm font-semibold text-slate-200">{t('modpacks.noLocalTitle')}</h2>
                <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-500">{t('modpacks.noLocalDesc')}</p>
                <Button variant="secondary" size="sm" loading={importing} onClick={handleImport} icon={<Upload className="h-3.5 w-3.5" />} className="mt-4">
                  {t('modpacks.importButton')}
                </Button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
                {localPacks.map((instance) => (
                  <motion.article
                    key={instance.id}
                    initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: reduceMotion ? 0 : 0.22 }}
                    className="flex items-center gap-4 rounded-2xl border border-white/[0.07] bg-[#202225] p-4 transition-colors hover:border-white/[0.14] hover:bg-[#25272a]"
                  >
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-emerald-300/15 bg-gradient-to-br from-emerald-300/10 to-indigo-400/10 text-emerald-100/70">
                      <PackageOpen className="h-6 w-6" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h2 className="truncate text-sm font-bold text-slate-100">{instance.name}</h2>
                      <p className="mt-1 text-[11px] text-slate-400">
                        MC {instance.minecraftVersion} · {getCategoryLabel(instance.loaderType || 'vanilla')}
                        {instance.loaderVersion ? ` ${instance.loaderVersion}` : ''}
                      </p>
                      <p className="mt-1 text-[10px] text-slate-600">
                        {instance.lastPlayed ? t('instances.lastPlayed', { date: new Date(instance.lastPlayed).toLocaleDateString(locale) }) : t('instances.neverPlayed')}
                      </p>
                    </div>
                    <Button variant="secondary" size="sm" onClick={() => navigate('/instances')}>
                      {t('modpacks.managePack')}
                    </Button>
                  </motion.article>
                ))}
              </div>
            )}
          </section>
        )}
      </div>

      <Modal
        isOpen={Boolean(selectedPack)}
        onClose={() => { if (!installingPackId) closeVersionPicker(); }}
        title={t('modpacks.selectVersionTitle')}
        subtitle={selectedPack?.name}
        maxWidth="xl"
        footer={
          <>
            <Button variant="ghost" size="sm" disabled={Boolean(installingPackId)} onClick={closeVersionPicker}>{t('common.cancel')}</Button>
            <Button
              variant="primary"
              size="sm"
              loading={Boolean(installingPackId)}
              disabled={loadingVersions || !selectedReleaseId || Boolean(versionPickerError) || Boolean(availableVersions.find((version) => version.id === selectedReleaseId && getUnsupportedLoader(version)))}
              onClick={() => void handleInstall()}
              icon={<ArrowDownToLine className="h-4 w-4" />}
            >
              {selectedReleaseId ? t('modpacks.installSelected', { version: availableVersions.find((version) => version.id === selectedReleaseId)?.versionNumber || '' }) : t('modpacks.installPack')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-xs leading-relaxed text-slate-400">{t('modpacks.selectVersionDesc')}</p>
          {loadingVersions ? (
            <div className="space-y-2" aria-label={t('modpacks.loadingVersions')} aria-busy="true">
              {[0, 1, 2].map((item) => (
                <div key={item} className="flex animate-pulse items-center gap-3 rounded-xl border border-white/[0.07] bg-slate-800/50 p-4">
                  <div className="h-5 w-5 rounded-full bg-white/[0.08]" />
                  <div className="flex-1 space-y-2"><div className="h-4 w-1/3 rounded bg-white/[0.08]" /><div className="h-3 w-2/3 rounded bg-white/[0.06]" /></div>
                </div>
              ))}
            </div>
          ) : versionPickerError ? (
            <div className="flex items-start gap-3 rounded-xl border border-red-400/20 bg-red-400/[0.07] px-4 py-3 text-xs text-red-100" role="alert">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-300" />
              <span className="flex-1">{versionPickerError}</span>
              {selectedPack && <button type="button" className="shrink-0 underline decoration-red-200/30 underline-offset-2 hover:text-white" onClick={() => void handleChooseVersion(selectedPack)}>{t('modpacks.retry')}</button>}
            </div>
          ) : (
            <div className="max-h-[52vh] space-y-2 overflow-y-auto pr-1" role="radiogroup" aria-label={t('modpacks.selectVersionTitle')}>
              {availableVersions.map((version, index) => {
                const selected = selectedReleaseId === version.id;
                const unsupportedLoader = getUnsupportedLoader(version);
                return (
                  <motion.button
                    key={version.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={Boolean(installingPackId) || Boolean(unsupportedLoader)}
                    onClick={() => { if (!unsupportedLoader) setSelectedReleaseId(version.id); }}
                    initial={reduceMotion ? false : { opacity: 0, y: 5 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: reduceMotion ? 0 : 0.16, delay: reduceMotion ? 0 : Math.min(index * 0.025, 0.15) }}
                    className={`flex w-full items-start gap-3 rounded-xl border p-3.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-55 ${selected ? 'border-emerald-300/40 bg-emerald-300/[0.08]' : 'border-white/[0.07] bg-slate-800/45 hover:border-white/[0.15] hover:bg-slate-800/80'}`}
                  >
                    <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${selected ? 'border-emerald-300 bg-emerald-300 text-slate-950' : 'border-slate-500 text-transparent'}`}>
                      {selected && <CheckCircle2 className="h-3.5 w-3.5" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-white">{version.versionNumber}</span>
                        {index === 0 && <span className="rounded-full border border-emerald-300/20 bg-emerald-300/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-emerald-200">{t('modpacks.latestVersion')}</span>}
                      </span>
                      {version.name !== version.versionNumber && <span className="mt-0.5 block truncate text-[11px] text-slate-400">{version.name}</span>}
                      <span className="mt-2 flex flex-wrap items-center gap-1.5">
                        {version.gameVersions.map((gameVersion) => <span key={`mc-${gameVersion}`} className="rounded-md border border-white/[0.07] bg-black/20 px-2 py-0.5 text-[10px] text-slate-300">MC {gameVersion}</span>)}
                        {version.loaders.map((loader) => <span key={loader} className="rounded-md border border-indigo-300/15 bg-indigo-300/[0.07] px-2 py-0.5 text-[10px] capitalize text-indigo-200">{loader}</span>)}
                      </span>
                      {unsupportedLoader && <span className="mt-2 block text-[10px] text-amber-200/90">{t('modpacks.unsupportedLoader', { loader: unsupportedLoader })}</span>}
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-1 text-[10px] tabular-nums text-slate-500">
                      <span className="inline-flex items-center gap-1"><Download className="h-3 w-3" />{formatCount(version.downloads, locale)}</span>
                      {formatRelativeDate(version.datePublished, locale) && <span>{formatRelativeDate(version.datePublished, locale)}</span>}
                    </span>
                  </motion.button>
                );
              })}
            </div>
          )}
        </div>
      </Modal>

      <Modal
        isOpen={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        title={t('modpacks.exportTitle')}
        maxWidth="md"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setExportModalOpen(false)}>{t('common.cancel')}</Button>
            <Button variant="primary" size="sm" loading={exporting} onClick={() => void handleExport()}>{t('modpacks.exportButton')}</Button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-400">{t('modpacks.selectInstance')}</p>
          <Select
            label={t('instances.title')}
            options={instances.map((instance) => ({ value: instance.id, label: `${instance.name} (MC ${instance.minecraftVersion})` }))}
            value={selectedInstanceToExport}
            onChange={(event) => setSelectedInstanceToExport(event.target.value)}
          />
        </div>
      </Modal>
    </div>
  );
};
