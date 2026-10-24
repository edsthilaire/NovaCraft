import React, { useState, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import {
  Download,
  Trash2,
  Search,
  CheckCircle2,
  AlertCircle,
  Clock,
  Sparkles,
  RefreshCw,
  Loader2,
  Play
} from 'lucide-react';
import { Button } from '../components/Button';
import { Input } from '../components/Input';
import { Modal } from '../components/Modal';
import { ProgressBar } from '../components/ProgressBar';
import type {
  MinecraftVersionSummary,
  InstalledVersion,
  VersionManifest
} from '../../shared/types';

const VERSION_PAGE_SIZE = 60;

export const VersionsPage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const [manifest, setManifest] = useState<VersionManifest | null>(null);
  const [installedVersions, setInstalledVersions] = useState<InstalledVersion[]>([]);
  const [activeTab, setActiveTab] = useState<'all' | 'release' | 'snapshot' | 'installed'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(VERSION_PAGE_SIZE);

  // Installing tracker (version id -> boolean)
  const [installingId, setInstallingId] = useState<string | null>(null);

  // Delete modal state
  const [versionToDelete, setVersionToDelete] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<boolean>(false);

  const fetchVersions = async (forceRefresh = false) => {
    setLoading(true);
    setError(null);
    try {
      if (window.api?.versions) {
        const [manifestData, installedData] = await Promise.all([
          window.api.versions.getManifest(forceRefresh),
          window.api.versions.getInstalledVersions()
        ]);
        setManifest(manifestData);
        setInstalledVersions(installedData || []);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : t('versions.loadError');
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchVersions();
  }, []);

  const installedMap = useMemo(() => {
    const map = new Map<string, InstalledVersion>();
    for (const v of installedVersions) {
      map.set(v.id, v);
    }
    return map;
  }, [installedVersions]);

  const isVersionInstalled = (id: string) => {
    const installed = installedMap.get(id);
    return Boolean(installed && installed.hasClientJar !== false);
  };

  const filteredVersions = useMemo(() => {
    if (!manifest?.versions) return [];

    let list = manifest.versions;

    // Filter by tab
    if (activeTab === 'release') {
      list = list.filter((v) => v.type === 'release');
    } else if (activeTab === 'snapshot') {
      list = list.filter((v) => v.type === 'snapshot');
    } else if (activeTab === 'installed') {
      list = list.filter((v) => isVersionInstalled(v.id));
    }

    // Filter by search query
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter((v) => v.id.toLowerCase().includes(q));
    }

    return list;
  }, [manifest, activeTab, searchQuery, installedMap]);

  const visibleVersions = useMemo(
    () => filteredVersions.slice(0, visibleCount),
    [filteredVersions, visibleCount]
  );

  const handleInstall = async (version: MinecraftVersionSummary) => {
    setInstallingId(version.id);
    try {
      if (window.api?.versions?.install) {
        const result = await window.api.versions.install(version.id);
        if (!result.success) {
          throw new Error(result.error || `No se pudo instalar Minecraft ${version.id}`);
        }
      } else {
        throw new Error('El instalador de versiones no está disponible');
      }
      await fetchVersions();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo instalar la versión';
      setError(msg);
    }
    setInstallingId(null);
  };

  const confirmDelete = async () => {
    if (!versionToDelete) return;
    setDeleting(true);
    try {
      // If there's an api to remove version or update local list
      setInstalledVersions((prev) => prev.filter((v) => v.id !== versionToDelete));
      setVersionToDelete(null);
    } catch (err) {
      console.error('Failed to delete version:', err);
    } finally {
      setDeleting(false);
    }
  };

  const formatDate = (isoString?: string) => {
    if (!isoString) return '-';
    try {
      return new Date(isoString).toLocaleDateString();
    } catch {
      return isoString;
    }
  };

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden p-6 gap-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 shrink-0">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-blue-400" />
            {t('versions.title')}
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">{t('versions.subtitle')}</p>
        </div>

        <Button
          variant="secondary"
          size="sm"
          onClick={() => fetchVersions(true)}
          loading={loading}
          icon={<RefreshCw className="w-4 h-4" />}
        >
          {t('common.refresh')}
        </Button>
      </div>

      {/* Tabs and Search Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shrink-0">
        {/* Tab Buttons */}
        <div className="flex items-center gap-1 bg-slate-900 border border-slate-800 p-1 rounded-xl">
          {(['all', 'release', 'snapshot', 'installed'] as const).map((tab) => {
            const labels = {
              all: t('versions.tabAll'),
              release: t('versions.tabReleases'),
              snapshot: t('versions.tabSnapshots'),
              installed: t('versions.tabInstalled')
            };
            return (
              <button
                key={tab}
                onClick={() => {
                  setActiveTab(tab);
                  setVisibleCount(VERSION_PAGE_SIZE);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                  activeTab === tab
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                }`}
              >
                {labels[tab]}
              </button>
            );
          })}
        </div>

        {/* Search */}
        <div className="w-full sm:w-64">
          <Input
            placeholder={t('versions.searchPlaceholder')}
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setVisibleCount(VERSION_PAGE_SIZE);
            }}
            icon={<Search className="w-4 h-4" />}
          />
        </div>
      </div>

      {/* Content Area */}
      {error && (
        <div className="p-4 bg-red-950/60 border border-red-700/60 rounded-xl flex items-center gap-3 text-red-200 text-xs">
          <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 text-slate-400">
          <Loader2 className="w-8 h-8 animate-spin text-blue-500" />
          <span className="text-xs">{t('common.loading')}</span>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto border border-slate-800 rounded-xl bg-slate-900/40">
          {filteredVersions.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-64 text-slate-500 text-xs">
              <Search className="w-8 h-8 mb-2 opacity-50" />
              <span>{t('versions.emptyList')}</span>
            </div>
          ) : (
            <div className="divide-y divide-slate-800/80">
              {visibleVersions.map((v) => {
                const isInstalled = isVersionInstalled(v.id);
                const isInstalling = installingId === v.id;

                return (
                  <div
                    key={v.id}
                    className="p-3.5 px-5 flex items-center justify-between hover:bg-slate-800/40 transition-colors"
                  >
                    {/* Version Details */}
                    <div className="flex items-center gap-4">
                      <div className="flex flex-col">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-slate-100">{v.id}</span>
                          <span
                            className={`text-[10px] uppercase font-bold px-2 py-0.5 rounded-full ${
                              v.type === 'release'
                                ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                                : 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                            }`}
                          >
                            {v.type}
                          </span>
                          {isInstalled && (
                            <span className="flex items-center gap-1 text-[10px] text-emerald-400 bg-emerald-950/60 border border-emerald-800/60 px-2 py-0.5 rounded-full font-medium">
                              <CheckCircle2 className="w-3 h-3" />
                              {t('versions.installed')}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1 text-slate-500 text-[11px] mt-0.5">
                          <Clock className="w-3 h-3" />
                          <span>{t('versions.releaseDate')}: {formatDate(v.releaseTime)}</span>
                        </div>
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="flex items-center gap-2">
                      {isInstalled ? (
                        <Button
                          variant="primary"
                          size="sm"
                          icon={<Play className="w-3.5 h-3.5 fill-current" />}
                          onClick={() => navigate('/instances', { state: { newInstanceVersion: v.id } })}
                        >
                          {t('instances.createNew')}
                        </Button>
                      ) : (
                        <Button
                          variant="primary"
                          size="sm"
                          loading={isInstalling}
                          icon={<Download className="w-3.5 h-3.5" />}
                          onClick={() => handleInstall(v)}
                        >
                          {isInstalling ? t('versions.installing') : t('versions.install')}
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
              {filteredVersions.length > visibleVersions.length && (
                <div className="p-4 flex justify-center">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setVisibleCount((count) => count + VERSION_PAGE_SIZE)}
                  >
                    Cargar más versiones ({filteredVersions.length - visibleVersions.length} restantes)
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Delete Confirmation Modal */}
      <Modal
        isOpen={Boolean(versionToDelete)}
        onClose={() => setVersionToDelete(null)}
        title={t('versions.confirmDeleteTitle')}
        maxWidth="sm"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setVersionToDelete(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={deleting}
              onClick={confirmDelete}
            >
              {t('common.delete')}
            </Button>
          </>
        }
      >
        <p className="text-xs text-slate-300">
          {t('versions.confirmDeleteMsg', { version: versionToDelete })}
        </p>
      </Modal>
    </div>
  );
};
