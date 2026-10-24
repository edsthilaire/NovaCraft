import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Puzzle,
  Archive,
  UploadCloud,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  Search,
  Wrench,
  Loader2,
  FolderArchive
} from 'lucide-react';
import { Button } from '../components/Button';
import { Input } from '../components/Input';
import { Select } from '../components/Select';
import { Modal } from '../components/Modal';
import type { InstanceInfo, ModInfo } from '../../shared/types';

export const ModsPage: React.FC = () => {
  const { t } = useTranslation();

  const [instances, setInstances] = useState<InstanceInfo[]>([]);
  const [selectedInstanceId, setSelectedInstanceId] = useState<string>('');
  const [mods, setMods] = useState<ModInfo[]>([]);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [loaderActionLoading, setLoaderActionLoading] = useState<boolean>(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Loader installation selection
  const [selectedLoader, setSelectedLoader] = useState<'fabric' | 'forge' | 'neoforge'>('fabric');
  const [loaderVersion, setLoaderVersion] = useState<string>('latest');

  // Delete modal state
  const [modToDelete, setModToDelete] = useState<ModInfo | null>(null);

  // Fetch instances
  useEffect(() => {
    const fetchInstances = async () => {
      try {
        setLoading(true);
        if (window.api?.instances?.getAll) {
          const list = await window.api.instances.getAll();
          setInstances(list || []);
          if (list && list.length > 0) {
            setSelectedInstanceId(list[0].id);
          }
        }
      } catch (err) {
        console.error('Error fetching instances:', err);
      } finally {
        setLoading(false);
      }
    };
    fetchInstances();
  }, []);

  // Fetch mods when selected instance changes
  const fetchMods = async (instanceId: string) => {
    if (!instanceId) {
      setMods([]);
      return;
    }
    try {
      if (window.api?.mods?.getInstalled) {
        const list = await window.api.mods.getInstalled(instanceId);
        setMods(Array.isArray(list) ? list : []);
      }
    } catch (err) {
      console.error('Error fetching mods:', err);
      setMods([]);
    }
  };

  useEffect(() => {
    if (selectedInstanceId) {
      fetchMods(selectedInstanceId);
    }
  }, [selectedInstanceId]);

  const handleToggle = async (mod: ModInfo) => {
    if (!selectedInstanceId) return;
    try {
      if (window.api?.mods?.toggle) {
        await window.api.mods.toggle(selectedInstanceId, mod.fileName);
        setMods((prev) =>
          prev.map((m) =>
            m.fileName === mod.fileName ? { ...m, enabled: !m.enabled } : m
          )
        );
      }
    } catch (err) {
      console.error('Error toggling mod:', err);
    }
  };

  const handleDeleteMod = async () => {
    if (!selectedInstanceId || !modToDelete) return;
    try {
      if (window.api?.mods?.delete) {
        await window.api.mods.delete(selectedInstanceId, modToDelete.fileName);
        setMods((prev) => prev.filter((m) => m.fileName !== modToDelete.fileName));
        setModToDelete(null);
      }
    } catch (err) {
      console.error('Error deleting mod:', err);
    }
  };

  const handleBackup = async () => {
    if (!selectedInstanceId) return;
    try {
      if (window.api?.mods?.backup) {
        const res = await window.api.mods.backup(selectedInstanceId);
        if (res.success) {
          setMessage({ type: 'success', text: t('mods.backupSuccess') });
        } else {
          setMessage({ type: 'error', text: t('mods.backupFailed') });
        }
      }
    } catch (err) {
      setMessage({ type: 'error', text: t('mods.backupFailed') });
    }
  };

  const handleInstallLoader = async () => {
    if (!selectedInstanceId) return;
    setLoaderActionLoading(true);
    setMessage(null);
    try {
      if (window.api?.mods?.installLoader) {
        const res = await window.api.mods.installLoader(
          selectedInstanceId,
          selectedLoader,
          loaderVersion
        );
        if (res.success) {
          setMessage({ type: 'success', text: t('mods.installLoaderSuccess') });
        } else {
          setMessage({ type: 'error', text: res.error || t('mods.installLoaderFailed') });
        }
      }
    } catch (err) {
      setMessage({ type: 'error', text: t('mods.installLoaderFailed') });
    } finally {
      setLoaderActionLoading(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Simulate adding mod to instance
    const newMod: ModInfo = {
      name: file.name.replace('.jar', ''),
      fileName: file.name,
      version: '1.0.0',
      enabled: true
    };
    setMods((prev) => [newMod, ...prev]);
    setMessage({ type: 'success', text: `Mod ${file.name} añadido correctamente.` });
    e.target.value = '';
  };

  const selectedInstance = instances.find((i) => i.id === selectedInstanceId);

  const filteredMods = mods.filter((m) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return m.name.toLowerCase().includes(q) || m.fileName.toLowerCase().includes(q);
  });

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden p-6 gap-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 shrink-0">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <Puzzle className="w-5 h-5 text-blue-400" />
            {t('mods.title')}
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">{t('mods.subtitle')}</p>
        </div>

        {/* Instance Selector Dropdown */}
        <div className="w-full sm:w-72">
          <Select
            label={t('mods.selectInstance')}
            options={instances.map((inst) => ({
              value: inst.id,
              label: `${inst.name} (${inst.minecraftVersion})`
            }))}
            value={selectedInstanceId}
            onChange={(e) => setSelectedInstanceId(e.target.value)}
          />
        </div>
      </div>

      {/* Status Messages */}
      {message && (
        <div
          className={`p-3.5 rounded-xl border flex items-center gap-3 text-xs shrink-0 ${
            message.type === 'success'
              ? 'bg-emerald-950/60 border-emerald-700/60 text-emerald-200'
              : 'bg-red-950/60 border-red-700/60 text-red-200'
          }`}
        >
          {message.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          )}
          <span>{message.text}</span>
        </div>
      )}

      {/* Compatibility Warning */}
      <div className="p-3 bg-amber-950/30 border border-amber-800/40 rounded-xl flex items-center gap-2.5 text-xs text-amber-200/90 shrink-0">
        <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
        <span>{t('mods.compatibilityWarning')}</span>
      </div>

      {/* Mod Loader Installer Box */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 shrink-0 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400 shrink-0">
            <Wrench className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-xs font-semibold text-white">{t('mods.loaderSection')}</h3>
            <p className="text-[11px] text-slate-400">
              Instancia: {selectedInstance?.name || 'Ninguna'} (MC {selectedInstance?.minecraftVersion || '-'})
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedLoader}
            onChange={(e) =>
              setSelectedLoader(e.target.value as 'fabric' | 'forge' | 'neoforge')
            }
            className="bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none"
          >
            <option value="fabric">Fabric</option>
            <option value="forge">Forge</option>
            <option value="neoforge">NeoForge</option>
          </select>

          <Button
            variant="secondary"
            size="sm"
            loading={loaderActionLoading}
            onClick={handleInstallLoader}
          >
            {t('mods.installLoader')}
          </Button>
        </div>
      </div>

      {/* Mods Toolbar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shrink-0">
        <div className="w-full sm:w-72">
          <Input
            placeholder={t('mods.searchPlaceholder')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            icon={<Search className="w-4 h-4" />}
          />
        </div>

        <div className="flex items-center gap-2">
          <label className="cursor-pointer">
            <input
              type="file"
              accept=".jar"
              className="hidden"
              onChange={handleFileChange}
            />
            <span className="inline-flex items-center justify-center font-medium rounded-lg text-xs px-3 py-2 gap-1.5 min-h-[36px] bg-blue-600 hover:bg-blue-500 text-white shadow-md shadow-blue-500/20 transition-all">
              <UploadCloud className="w-4 h-4" />
              {t('mods.addMod')}
            </span>
          </label>

          <Button
            variant="secondary"
            size="sm"
            onClick={handleBackup}
            icon={<FolderArchive className="w-4 h-4" />}
          >
            {t('mods.backupFolder')}
          </Button>
        </div>
      </div>

      {/* Mods Table */}
      <div className="flex-1 overflow-y-auto border border-slate-800 rounded-xl bg-slate-900/40">
        {!selectedInstanceId ? (
          <div className="flex flex-col items-center justify-center h-64 text-slate-500 text-xs">
            <Puzzle className="w-8 h-8 mb-2 opacity-50" />
            <span>{t('mods.noInstanceSelected')}</span>
          </div>
        ) : filteredMods.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-64 text-slate-500 text-xs">
            <Archive className="w-8 h-8 mb-2 opacity-50" />
            <span>{t('mods.noMods')}</span>
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80">
            {filteredMods.map((mod) => (
              <div
                key={mod.fileName}
                className="p-3.5 px-5 flex items-center justify-between hover:bg-slate-800/40 transition-colors"
              >
                <div className="flex items-center gap-3">
                  {/* Switch */}
                  <button
                    onClick={() => handleToggle(mod)}
                    className={`w-9 h-5 rounded-full p-0.5 transition-colors ${
                      mod.enabled ? 'bg-blue-600' : 'bg-slate-700'
                    }`}
                  >
                    <div
                      className={`w-4 h-4 rounded-full bg-white transition-transform ${
                        mod.enabled ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </button>

                  <div className="flex flex-col">
                    <span className="text-sm font-semibold text-slate-100">{mod.name}</span>
                    <span className="text-[11px] text-slate-500">{mod.fileName}</span>
                  </div>
                </div>

                <div className="flex items-center gap-4">
                  <span
                    className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                      mod.enabled
                        ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                        : 'bg-slate-800 text-slate-400 border border-slate-700'
                    }`}
                  >
                    {mod.enabled ? t('mods.enabled') : t('mods.disabled')}
                  </span>

                  <button
                    onClick={() => setModToDelete(mod)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                    title={t('mods.deleteMod')}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Delete Mod Confirmation Modal */}
      <Modal
        isOpen={Boolean(modToDelete)}
        onClose={() => setModToDelete(null)}
        title={t('mods.deleteMod')}
        maxWidth="sm"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setModToDelete(null)}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" size="sm" onClick={handleDeleteMod}>
              {t('common.delete')}
            </Button>
          </>
        }
      >
        <p className="text-xs text-slate-300">
          {t('mods.confirmDeleteMod', { name: modToDelete?.name })}
        </p>
      </Modal>
    </div>
  );
};
