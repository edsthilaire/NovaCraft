import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Boxes,
  Plus,
  Play,
  Edit2,
  Copy,
  FolderOpen,
  Archive,
  RotateCcw,
  Trash2,
  Calendar,
  Layers,
  Cpu,
  Loader2,
  AlertCircle
} from 'lucide-react';
import { Button } from '../components/Button';
import { Input } from '../components/Input';
import { Select } from '../components/Select';
import { Modal } from '../components/Modal';
import { useSettings } from '../hooks/useSettings';
import type {
  InstanceInfo,
  InstanceConfig,
  InstanceBackupInfo,
  VersionManifest
} from '../../shared/types';

export const InstancesPage: React.FC = () => {
  const { t } = useTranslation();
  const { settings: launcherSettings, loading: settingsLoading } = useSettings();
  const location = useLocation();
  const navigate = useNavigate();

  const [instances, setInstances] = useState<InstanceInfo[]>([]);
  const [manifest, setManifest] = useState<VersionManifest | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Playing instance ID
  const [launchingId, setLaunchingId] = useState<string | null>(null);
  const [gameRunning, setGameRunning] = useState<boolean>(false);

  // Modal State (Create / Edit)
  const [modalOpen, setModalOpen] = useState<boolean>(false);
  const [editingInstance, setEditingInstance] = useState<InstanceInfo | null>(null);
  const [modalSubmitting, setModalSubmitting] = useState<boolean>(false);

  // Form State
  const [formName, setFormName] = useState<string>('');
  const [formVersion, setFormVersion] = useState<string>('');
  const [formLoader, setFormLoader] = useState<'vanilla' | 'forge' | 'fabric' | 'quilt' | 'neoforge'>('vanilla');
  const [formMinRam, setFormMinRam] = useState<string>('2G');
  const [formMaxRam, setFormMaxRam] = useState<string>('4G');
  const [formJvmArgs, setFormJvmArgs] = useState<string>('');

  // Delete modal state
  const [instanceToDelete, setInstanceToDelete] = useState<InstanceInfo | null>(null);
  const [deleting, setDeleting] = useState<boolean>(false);
  const [backupInstance, setBackupInstance] = useState<InstanceInfo | null>(null);
  const [instanceBackups, setInstanceBackups] = useState<InstanceBackupInfo[]>([]);
  const [backupsLoading, setBackupsLoading] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupMessage, setBackupMessage] = useState<string | null>(null);

  const fetchInstances = async () => {
    setLoading(true);
    setError(null);
    try {
      if (window.api?.instances?.getAll) {
        const list = await window.api.instances.getAll();
        setInstances(list || []);
      }
      if (window.api?.versions?.getManifest) {
        const man = await window.api.versions.getManifest();
        setManifest(man);
        if (man?.latest?.release) {
          // Preserve an explicitly selected version when this fetch races with
          // the route-state effect used by "Nueva Instancia" on the versions page.
          setFormVersion((current) => current || man.latest.release);
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al cargar instancias';
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchInstances();
  }, []);

  useEffect(() => {
    let mounted = true;
    const stopListeningForStart = window.api?.instances?.onGameStarted(() => setGameRunning(true));
    const stopListeningForExit = window.api?.instances?.onGameExit(() => {
      setGameRunning(false);
      setLaunchingId(null);
    });
    if (window.api?.instances?.isGameRunning) {
      void window.api.instances.isGameRunning()
        .then((running) => { if (mounted) setGameRunning(running); })
        .catch((err) => console.warn('No se pudo comprobar si Minecraft sigue abierto:', err));
    }
    return () => {
      mounted = false;
      stopListeningForStart?.();
      stopListeningForExit?.();
    };
  }, []);

  useEffect(() => {
    const state = location.state as { newInstanceVersion?: string } | null;
    if (!state?.newInstanceVersion || settingsLoading) return;
    setEditingInstance(null);
    setFormName(`Minecraft ${state.newInstanceVersion}`);
    setFormVersion(state.newInstanceVersion);
    setFormLoader('vanilla');
    setFormMinRam(launcherSettings.minRam || '2G');
    setFormMaxRam(launcherSettings.maxRam || '4G');
    setFormJvmArgs(launcherSettings.defaultJvmArgs || '');
    setModalOpen(true);
    navigate(location.pathname, { replace: true, state: null });
  }, [launcherSettings.defaultJvmArgs, launcherSettings.maxRam, launcherSettings.minRam, location.key, location.pathname, location.state, navigate, settingsLoading]);

  const openCreateModal = () => {
    setEditingInstance(null);
    setFormName('Nueva Instancia');
    setFormVersion(manifest?.latest?.release || '1.20.4');
    setFormLoader('vanilla');
    setFormMinRam(launcherSettings.minRam || '2G');
    setFormMaxRam(launcherSettings.maxRam || '4G');
    setFormJvmArgs(launcherSettings.defaultJvmArgs || '');
    setModalOpen(true);
  };

  const openEditModal = (inst: InstanceInfo) => {
    setEditingInstance(inst);
    setFormName(inst.name);
    setFormVersion(inst.minecraftVersion);
    setFormLoader(inst.loaderType || 'vanilla');
    setFormMinRam(inst.minRam || '2G');
    setFormMaxRam(inst.maxRam || '4G');
    setFormJvmArgs(inst.jvmArgs || '');
    setModalOpen(true);
  };

  const handleSaveInstance = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalSubmitting(true);
    try {
      const config: InstanceConfig = {
        name: formName.trim() || 'Minecraft Instance',
        minecraftVersion: formVersion || '1.20.4',
        loaderType: formLoader,
        minRam: formMinRam,
        maxRam: formMaxRam,
        jvmArgs: [
          `-Xms${formMinRam.trim() || '2G'}`,
          `-Xmx${formMaxRam.trim() || '4G'}`,
          ...(formJvmArgs.match(/(?:[^\s"]+|"[^"]*")+/g) || []).filter((arg) => !arg.startsWith('-Xms') && !arg.startsWith('-Xmx'))
        ].join(' ')
      };

      if (editingInstance) {
        if (window.api?.instances?.update) {
          await window.api.instances.update(editingInstance.id, config);
        }
      } else {
        if (window.api?.instances?.create) {
          await window.api.instances.create(config);
        }
      }

      setModalOpen(false);
      await fetchInstances();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'No se pudo guardar la instancia';
      setError(msg);
    } finally {
      setModalSubmitting(false);
    }
  };

  const handleLaunch = async (id: string) => {
    if (gameRunning || launchingId) return;
    setLaunchingId(id);
    try {
      if (window.api?.instances?.launch) {
        const result = await window.api.instances.launch(id);
        if (!result.success) {
          setError(result.error || 'No se pudo iniciar Minecraft');
        } else if (await window.api.settings.get<boolean>('minimizeOnLaunch', false)) {
          await window.api.window.minimize();
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo iniciar Minecraft';
      setError(msg);
    } finally {
      setLaunchingId(null);
    }
  };

  const handleDuplicate = async (id: string) => {
    try {
      if (window.api?.instances?.duplicate) {
        await window.api.instances.duplicate(id);
        await fetchInstances();
      }
    } catch (err) {
      console.error('Error duplicating instance:', err);
    }
  };

  const handleOpenFolder = async (inst: InstanceInfo) => {
    try {
      if (window.api?.system?.openFolder && inst.path) {
        await window.api.system.openFolder(inst.path);
      }
    } catch (err) {
      console.error('Error opening instance folder:', err);
    }
  };

  const refreshBackups = async (instanceId: string) => {
    const result = await window.api.instances.getBackups(instanceId);
    if (!result.success) throw new Error(result.error || t('instances.backupLoadFailed'));
    setInstanceBackups(result.backups || []);
  };

  const openBackupManager = async (inst: InstanceInfo) => {
    setBackupInstance(inst);
    setInstanceBackups([]);
    setBackupMessage(null);
    setBackupsLoading(true);
    try {
      await refreshBackups(inst.id);
    } catch (backupError) {
      setBackupMessage(backupError instanceof Error ? backupError.message : t('instances.backupLoadFailed'));
    } finally {
      setBackupsLoading(false);
    }
  };

  const handleCreateBackup = async () => {
    if (!backupInstance) return;
    setBackupBusy(true);
    setBackupMessage(null);
    try {
      const result = await window.api.instances.backup(backupInstance.id);
      if (!result.success) throw new Error(result.error || t('instances.backupFailed'));
      await refreshBackups(backupInstance.id);
      setBackupMessage(t('instances.backupSuccess'));
    } catch (backupError) {
      setBackupMessage(backupError instanceof Error ? backupError.message : t('instances.backupFailed'));
    } finally {
      setBackupBusy(false);
    }
  };

  const handleRestoreBackup = async (backup: InstanceBackupInfo) => {
    if (!backupInstance || !window.confirm(t('instances.restoreConfirm'))) return;
    setBackupBusy(true);
    setBackupMessage(null);
    try {
      const result = await window.api.instances.restoreBackup(backupInstance.id, backup.path);
      if (!result.success) throw new Error(result.error || t('instances.restoreFailed'));
      await refreshBackups(backupInstance.id);
      setBackupMessage(t('instances.restoreSuccess'));
    } catch (backupError) {
      setBackupMessage(backupError instanceof Error ? backupError.message : t('instances.restoreFailed'));
    } finally {
      setBackupBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!instanceToDelete) return;
    setDeleting(true);
    try {
      if (window.api?.instances?.delete) {
        await window.api.instances.delete(instanceToDelete.id);
        setInstanceToDelete(null);
        await fetchInstances();
      }
    } catch (err) {
      console.error('Error deleting instance:', err);
    } finally {
      setDeleting(false);
    }
  };

  const versionOptions = (manifest?.versions || [])
    .filter((v) => v.type === 'release' || v.type === 'snapshot')
    .slice(0, 50)
    .map((v) => ({
      value: v.id,
      label: `${v.id} (${v.type})`
    }));

  const availableVersionOptions = (() => {
    const options = versionOptions.length > 0
      ? [...versionOptions]
      : [{ value: '1.21.4', label: '1.21.4 (release)' }];
    if (formVersion && !options.some((option) => option.value === formVersion)) {
      options.unshift({ value: formVersion, label: `${formVersion} (release)` });
    }
    return options;
  })();

  const loaderOptions = [
    { value: 'vanilla', label: 'Vanilla (Oficial)' },
    { value: 'fabric', label: 'Fabric' },
    { value: 'forge', label: 'Forge' },
    { value: 'neoforge', label: 'NeoForge' },
    { value: 'quilt', label: 'Quilt' }
  ];

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden p-6 gap-5">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 shrink-0">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <Boxes className="w-5 h-5 text-blue-400" />
            {t('instances.title')}
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">{t('instances.subtitle')}</p>
        </div>

        <Button
          variant="primary"
          onClick={openCreateModal}
          icon={<Plus className="w-4 h-4" />}
        >
          {t('instances.createNew')}
        </Button>
      </div>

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
      ) : instances.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center border-2 border-dashed border-slate-800 rounded-2xl p-8 text-center">
          <div className="w-16 h-16 rounded-2xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400 mb-4">
            <Boxes className="w-8 h-8" />
          </div>
          <h3 className="text-base font-semibold text-white mb-1">{t('instances.noInstances')}</h3>
          <p className="text-xs text-slate-400 max-w-sm mb-5">{t('instances.noInstancesDesc')}</p>
          <Button
            variant="primary"
            onClick={openCreateModal}
            icon={<Plus className="w-4 h-4" />}
          >
            {t('instances.createNew')}
          </Button>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 pr-1">
          {instances.map((inst) => (
            <div
              key={inst.id}
              className="bg-slate-900 border border-slate-800 hover:border-slate-700/80 rounded-xl p-5 flex flex-col justify-between transition-all shadow-md group"
            >
              {/* Card Header */}
              <div>
                <div className="flex items-start justify-between gap-3 mb-2">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-blue-600 to-indigo-700 flex items-center justify-center text-white font-bold text-sm shadow-md shrink-0">
                      {inst.name.charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <h3 className="font-semibold text-sm text-white group-hover:text-blue-400 transition-colors truncate max-w-[180px]">
                        {inst.name}
                      </h3>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <span className="text-[11px] text-blue-400 font-medium">
                          MC {inst.minecraftVersion}
                        </span>
                        {inst.loaderType && inst.loaderType !== 'vanilla' && (
                          <span className="text-[10px] uppercase font-bold px-1.5 py-0.2 rounded bg-purple-500/20 text-purple-300 border border-purple-500/30">
                            {inst.loaderType}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Details */}
                <div className="space-y-1.5 my-3 text-[11px] text-slate-400 border-t border-slate-800/80 pt-3">
                  <div className="flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-slate-500" />
                    <span>
                      {inst.lastPlayed
                        ? t('instances.lastPlayed', { date: new Date(inst.lastPlayed).toLocaleDateString() })
                        : t('instances.neverPlayed')}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Cpu className="w-3.5 h-3.5 text-slate-500" />
                    <span>RAM: {inst.minRam || '2G'} - {inst.maxRam || '4G'}</span>
                  </div>
                </div>
              </div>

              {/* Actions Footer */}
              <div className="flex items-center justify-between border-t border-slate-800/80 pt-3 mt-1">
                <Button
                  variant="primary"
                  size="sm"
                  loading={launchingId === inst.id}
                  disabled={gameRunning || Boolean(launchingId)}
                  onClick={() => handleLaunch(inst.id)}
                  icon={<Play className="w-3.5 h-3.5 fill-current" />}
                  className="px-4"
                >
                  {gameRunning ? t('instances.gameRunning') : t('instances.play')}
                </Button>

                <div className="flex items-center gap-1">
                  <button
                    onClick={() => void openBackupManager(inst)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-blue-300 hover:bg-blue-500/10 transition-colors"
                    title={t('instances.backups')}
                    aria-label={`${t('instances.backups')}: ${inst.name}`}
                  >
                    <Archive className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => handleOpenFolder(inst)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                    title={t('instances.openFolder')}
                  >
                    <FolderOpen className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => handleDuplicate(inst.id)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                    title={t('instances.duplicate')}
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => openEditModal(inst)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                    title={t('instances.edit')}
                  >
                    <Edit2 className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => setInstanceToDelete(inst)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                    title={t('instances.delete')}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create / Edit Modal */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingInstance ? t('instances.modalEditTitle') : t('instances.modalCreateTitle')}
        maxWidth="md"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setModalOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={modalSubmitting}
              onClick={handleSaveInstance}
            >
              {editingInstance ? t('instances.saveButton') : t('instances.createButton')}
            </Button>
          </>
        }
      >
        <form onSubmit={handleSaveInstance} className="space-y-4">
          <Input
            label={t('instances.nameLabel')}
            placeholder={t('instances.namePlaceholder')}
            value={formName}
            onChange={(e) => setFormName(e.target.value)}
            required
          />

          <Select
            label={t('instances.versionLabel')}
            options={availableVersionOptions}
            value={formVersion}
            onChange={(e) => setFormVersion(e.target.value)}
          />

          <Select
            label={t('instances.loaderLabel')}
            options={loaderOptions}
            value={formLoader}
            onChange={(e) =>
              setFormLoader(e.target.value as 'vanilla' | 'forge' | 'fabric' | 'quilt' | 'neoforge')
            }
          />

          <div className="grid grid-cols-2 gap-3">
            <Input
              label={t('instances.minRamLabel')}
              placeholder="2G"
              value={formMinRam}
              onChange={(e) => setFormMinRam(e.target.value)}
            />
            <Input
              label={t('instances.maxRamLabel')}
              placeholder="4G"
              value={formMaxRam}
              onChange={(e) => setFormMaxRam(e.target.value)}
            />
          </div>

          <Input
            label={t('instances.jvmArgsLabel')}
            placeholder="-XX:+UseG1GC"
            value={formJvmArgs}
            onChange={(e) => setFormJvmArgs(e.target.value)}
          />
        </form>
      </Modal>

      <Modal
        isOpen={Boolean(backupInstance)}
        onClose={() => { if (!backupBusy) setBackupInstance(null); }}
        title={t('instances.backups')}
        subtitle={backupInstance?.name}
        maxWidth="md"
        footer={
          <>
            <Button variant="ghost" size="sm" disabled={backupBusy} onClick={() => setBackupInstance(null)}>{t('common.close')}</Button>
            <Button variant="primary" size="sm" loading={backupBusy} disabled={backupsLoading} onClick={() => void handleCreateBackup()} icon={<Archive className="h-4 w-4" />}>
              {t('instances.createBackup')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-xs leading-relaxed text-slate-400">{t('instances.backupHint')}</p>
          {backupMessage && <div role="status" className="rounded-lg border border-blue-400/20 bg-blue-400/[0.07] px-3 py-2 text-xs text-blue-100">{backupMessage}</div>}
          {backupsLoading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-slate-400"><Loader2 className="h-4 w-4 animate-spin" />{t('common.loading')}</div>
          ) : instanceBackups.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-700 px-4 py-7 text-center text-xs text-slate-500">{t('instances.noBackups')}</div>
          ) : (
            <div className="max-h-[45vh] space-y-2 overflow-y-auto pr-1">
              {instanceBackups.map((backup) => (
                <div key={backup.path} className="flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-500/10 text-blue-300"><Archive className="h-4 w-4" /></span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-slate-200">{new Date(backup.createdAt).toLocaleString()}</p>
                    <p className="mt-1 text-[10px] text-slate-500">{t('instances.backupItems', { count: backup.items.length })}</p>
                  </div>
                  <Button variant="secondary" size="sm" disabled={backupBusy} loading={backupBusy} onClick={() => void handleRestoreBackup(backup)} icon={<RotateCcw className="h-3.5 w-3.5" />}>
                    {t('instances.restoreBackup')}
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        isOpen={Boolean(instanceToDelete)}
        onClose={() => setInstanceToDelete(null)}
        title={t('instances.confirmDeleteTitle')}
        maxWidth="sm"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setInstanceToDelete(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={deleting}
              onClick={handleDelete}
            >
              {t('common.delete')}
            </Button>
          </>
        }
      >
        <p className="text-xs text-slate-300">
          {t('instances.confirmDeleteMsg', { name: instanceToDelete?.name })}
        </p>
      </Modal>
    </div>
  );
};
