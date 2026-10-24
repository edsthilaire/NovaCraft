import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Check,
  ChevronRight,
  Cpu,
  Languages,
  MonitorDown,
  RotateCcw,
  Save,
  Settings,
  ShieldCheck,
  Sparkles,
  Terminal,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { JavaInstallation, LauncherSettings } from '../../shared/types';
import { Button } from '../components/Button';
import { Select } from '../components/Select';
import { useSettings } from '../hooks/useSettings';

function ramToMb(value: string | undefined, fallback = 4096): number {
  if (!value) return fallback;
  const match = value.trim().match(/^(\d+(?:\.\d+)?)\s*([mg])?$/i);
  if (!match) return fallback;
  const amount = Number(match[1]);
  return match[2]?.toLowerCase() === 'm' ? Math.round(amount) : Math.round(amount * 1024);
}

function mbToRam(value: number): string {
  return `${Math.max(512, Math.round(value / 512) * 512)}M`;
}

function ramLabel(value: string | undefined): string {
  const mb = ramToMb(value);
  return mb % 1024 === 0 ? `${mb / 1024} GB` : `${(mb / 1024).toFixed(1)} GB`;
}

function SettingCard({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-slate-800 bg-slate-900/60 p-5 shadow-sm shadow-black/10 ${className}`}>{children}</div>;
}

function SectionTitle({ icon, children, tone = 'blue' }: { icon: React.ReactNode; children: React.ReactNode; tone?: 'blue' | 'violet' | 'emerald' }) {
  const tones = {
    blue: 'text-blue-400',
    violet: 'text-violet-400',
    emerald: 'text-emerald-400',
  };
  return <h2 className={`flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] ${tones[tone]}`}>{icon}{children}</h2>;
}

export const SettingsPage: React.FC = () => {
  const { t } = useTranslation();
  const { settings, loading, error: loadError, updateSetting } = useSettings();
  const [draft, setDraft] = useState<LauncherSettings | null>(null);
  const [javaInstallations, setJavaInstallations] = useState<JavaInstallation[]>([]);
  const [ramLimitMb, setRamLimitMb] = useState(32 * 1024);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading) setDraft(settings);
  }, [loading, settings]);

  useEffect(() => {
    let active = true;
    void Promise.all([
      window.api?.java?.detect?.().catch(() => [] as JavaInstallation[]),
      window.api?.system?.getInfo?.().catch(() => null),
    ]).then(([installations, info]) => {
      if (!active) return;
      setJavaInstallations(installations || []);
      if (info?.totalMemoryBytes) {
        // Leave at least 1.5 GB for Windows and the launcher itself.
        const availableForGame = Math.floor(info.totalMemoryBytes / (1024 ** 3) - 1.5);
        setRamLimitMb(Math.max(2, Math.min(32, availableForGame)) * 1024);
      }
    });
    return () => { active = false; };
  }, []);

  const installedJavaPaths = useMemo(() => new Set(javaInstallations.map((java) => java.path)), [javaInstallations]);
  const updateDraft = <K extends keyof LauncherSettings>(key: K, value: LauncherSettings[K]) => {
    setSaved(false);
    setError(null);
    setDraft((current) => current ? { ...current, [key]: value } : current);
  };

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const maxMb = ramToMb(draft.maxRam, 4096);
      const minMb = ramToMb(draft.minRam, 2048);
      if (minMb > maxMb) {
        throw new Error('La RAM inicial no puede superar la RAM máxima.');
      }

      const javaPath = draft.javaPath?.trim() || '';
      if (javaPath) {
        const validation = await window.api.java.validate(javaPath);
        if (!validation.valid) throw new Error(validation.error || t('settings.javaInvalid'));
        await window.api.java.setPath(javaPath);
      } else {
        await window.api.settings.set('javaPath', '');
      }

      const values: Array<[keyof LauncherSettings, unknown]> = [
        ['language', draft.language],
        ['minRam', draft.minRam || '2G'],
        ['maxRam', draft.maxRam || '4G'],
        ['defaultJvmArgs', draft.defaultJvmArgs || ''],
        ['javaPath', javaPath],
        ['minimizeOnLaunch', Boolean(draft.minimizeOnLaunch)],
        ['animationsEnabled', draft.animationsEnabled !== false],
      ];
      for (const [key, value] of values) {
        await updateSetting(key, value as never);
      }
      document.documentElement.dataset.animations = draft.animationsEnabled === false ? 'off' : 'on';
      setSaved(true);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : t('settings.saveError'));
    } finally {
      setSaving(false);
    }
  };

  const reset = async () => {
    if (!window.confirm(t('settings.resetConfirm'))) return;
    setSaving(true);
    setError(null);
    try {
      const defaults: Array<[keyof LauncherSettings, unknown]> = [
        ['language', 'es'],
        ['minRam', '2G'],
        ['maxRam', '4G'],
        ['defaultJvmArgs', '-XX:+UseG1GC -XX:+ParallelRefProcEnabled'],
        ['javaPath', ''],
        ['minimizeOnLaunch', false],
        ['animationsEnabled', true],
      ];
      for (const [key, value] of defaults) await updateSetting(key, value as never);
      document.documentElement.dataset.animations = 'on';
      setDraft((current) => current ? {
        ...current,
        language: 'es',
        minRam: '2G',
        maxRam: '4G',
        defaultJvmArgs: '-XX:+UseG1GC -XX:+ParallelRefProcEnabled',
        javaPath: '',
        minimizeOnLaunch: false,
        animationsEnabled: true,
      } : current);
      setSaved(true);
    } catch (resetError) {
      setError(resetError instanceof Error ? resetError.message : t('settings.saveError'));
    } finally {
      setSaving(false);
    }
  };

  const selectedJavaPath = draft?.javaPath || '';
  const hasSavedCustomJava = selectedJavaPath && !installedJavaPaths.has(selectedJavaPath);
  const ramValue = Math.min(ramLimitMb, Math.max(2048, ramToMb(draft?.maxRam, 4096)));

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-slate-950 px-6 py-6 text-slate-200 md:px-8 md:py-7">
      <header className="mb-6 flex shrink-0 items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-blue-600 p-2.5 shadow-lg shadow-blue-600/25"><Settings className="h-5 w-5 text-white" /></div>
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-white">{t('settings.title')}</h1>
            <p className="mt-1 text-sm text-slate-400">{t('settings.subtitle')}</p>
          </div>
        </div>
        <div className="hidden items-center gap-2 rounded-full border border-blue-500/20 bg-blue-500/5 px-3 py-1.5 text-xs text-blue-300 sm:flex">
          <Sparkles className="h-3.5 w-3.5" /> NovaCraft
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-7 overflow-y-auto pb-4 pr-1">
        {loading && <div className="rounded-xl border border-slate-800 bg-slate-900/50 px-4 py-3 text-sm text-slate-400">{t('common.loading')}</div>}
        {(error || loadError) && <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">{error || loadError || t('settings.loadError')}</div>}

        <section className="space-y-3.5">
          <SectionTitle icon={<Cpu className="h-4 w-4" />}>{t('settings.performance')}</SectionTitle>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <SettingCard>
              <div className="mb-4 flex items-start justify-between gap-4">
                <div>
                  <h3 className="text-sm font-semibold text-white">{t('settings.ramTitle')}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">{t('settings.ramHint')}</p>
                </div>
                <span className="shrink-0 rounded-lg border border-blue-500/20 bg-blue-500/10 px-2.5 py-1 text-sm font-bold text-blue-300">{ramLabel(draft?.maxRam)}</span>
              </div>
              <input
                aria-label={t('settings.ramMax')}
                type="range"
                min={2048}
                max={ramLimitMb}
                step={1024}
                value={ramValue}
                disabled={loading || !draft || saving}
                onChange={(event) => {
                  const maxRam = `${Math.round(Number(event.target.value) / 1024)}G`;
                  updateDraft('maxRam', maxRam);
                  if (ramToMb(draft?.minRam, 2048) > Number(event.target.value)) updateDraft('minRam', maxRam);
                }}
                className="w-full cursor-pointer accent-blue-500"
              />
              <div className="mt-1 flex justify-between text-[10px] font-semibold text-slate-500"><span>2 GB</span><span>{ramLabel(`${ramLimitMb / 1024}G`)}</span></div>
              <div className="mt-5 max-w-56">
                <Select
                  label={t('settings.ramInitial')}
                  value={draft?.minRam || '2G'}
                  disabled={loading || !draft || saving}
                  onChange={(event) => updateDraft('minRam', event.target.value)}
                  options={['512M', '1G', '2G', '3G', '4G'].filter((value) => ramToMb(value) <= ramToMb(draft?.maxRam, 4096)).map((value) => ({ value, label: ramLabel(value) }))}
                />
              </div>
            </SettingCard>

            <SettingCard>
              <label htmlFor="default-jvm-args" className="mb-1 block text-sm font-semibold text-white">{t('settings.jvmTitle')}</label>
              <p className="mb-3 text-xs leading-relaxed text-slate-400">{t('settings.jvmHint')}</p>
              <div className="relative">
                <Terminal className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-500" />
                <textarea
                  id="default-jvm-args"
                  value={draft?.defaultJvmArgs || ''}
                  disabled={loading || !draft || saving}
                  onChange={(event) => updateDraft('defaultJvmArgs', event.target.value)}
                  rows={3}
                  placeholder="-XX:+UseG1GC -XX:+ParallelRefProcEnabled"
                  className="w-full resize-y rounded-xl border border-slate-700 bg-slate-950/80 py-2.5 pl-10 pr-3 font-mono text-xs text-slate-200 outline-none transition focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                />
              </div>
              <p className="mt-2 text-[11px] text-slate-500">{draft?.minRam || '2G'} → {draft?.maxRam || '4G'}</p>
            </SettingCard>
          </div>
        </section>

        <section className="space-y-3.5">
          <SectionTitle icon={<Activity className="h-4 w-4" />} tone="violet">{t('settings.java')}</SectionTitle>
          <SettingCard>
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:items-start">
              <div>
                <Select
                  label={t('settings.javaTitle')}
                  value={selectedJavaPath}
                  disabled={loading || !draft || saving}
                  onChange={(event) => updateDraft('javaPath', event.target.value)}
                  options={[
                    { value: '', label: t('settings.javaAuto') },
                    ...javaInstallations.map((java) => ({ value: java.path, label: `Java ${java.majorVersion} · ${java.vendor || java.version} (${java.arch})` })),
                    ...(hasSavedCustomJava ? [{ value: selectedJavaPath, label: `${t('settings.javaSaved')}: ${selectedJavaPath}` }] : []),
                  ]}
                />
                <p className="mt-2 text-xs leading-relaxed text-slate-500">{t('settings.javaHint')}</p>
                {javaInstallations.length > 0 && <p className="mt-2 text-[11px] text-violet-300">{t('settings.javaDetected')}: {javaInstallations.length}</p>}
              </div>
              <div>
                <label htmlFor="custom-java-path" className="mb-1.5 block text-xs font-medium text-slate-300">{t('settings.javaCustom')}</label>
                <input
                  id="custom-java-path"
                  value={selectedJavaPath}
                  disabled={loading || !draft || saving}
                  onChange={(event) => updateDraft('javaPath', event.target.value)}
                  placeholder={t('settings.javaPathPlaceholder')}
                  spellCheck={false}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2.5 text-xs text-slate-200 outline-none transition placeholder:text-slate-600 focus:border-violet-500 focus:ring-1 focus:ring-violet-500"
                />
                {selectedJavaPath && <p className="mt-2 break-all text-[10px] text-slate-500">{selectedJavaPath}</p>}
              </div>
            </div>
          </SettingCard>
        </section>

        <section className="space-y-3.5">
          <SectionTitle icon={<Languages className="h-4 w-4" />} tone="emerald">{t('settings.general')}</SectionTitle>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <SettingCard>
              <Select
                label={t('settings.language')}
                value={draft?.language || 'es'}
                disabled={loading || !draft || saving}
                onChange={(event) => updateDraft('language', event.target.value as LauncherSettings['language'])}
                options={[{ value: 'es', label: t('settings.spanish') }, { value: 'en', label: t('settings.english') }]}
              />
            </SettingCard>
            <SettingCard className="flex items-center justify-between gap-5">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 rounded-lg bg-blue-500/10 p-2 text-blue-300"><MonitorDown className="h-4 w-4" /></span>
                <span><span className="block text-sm font-semibold text-white">{t('settings.minimize')}</span><span className="mt-1 block text-xs leading-relaxed text-slate-400">{t('settings.minimizeHint')}</span></span>
              </div>
              <input type="checkbox" disabled={loading || !draft || saving} checked={Boolean(draft?.minimizeOnLaunch)} onChange={(event) => updateDraft('minimizeOnLaunch', event.target.checked)} className="h-5 w-5 shrink-0 accent-blue-500" />
            </SettingCard>
          </div>
        </section>

        <section className="space-y-3.5">
          <SectionTitle icon={<Sparkles className="h-4 w-4" />} tone="violet">{t('settings.appearance')}</SectionTitle>
          <SettingCard className="flex items-center justify-between gap-5">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 rounded-lg bg-violet-500/10 p-2 text-violet-300"><Sparkles className="h-4 w-4" /></span>
              <span><span className="block text-sm font-semibold text-white">{t('settings.animations')}</span><span className="mt-1 block text-xs leading-relaxed text-slate-400">{t('settings.animationsHint')}</span></span>
            </div>
            <input type="checkbox" disabled={loading || !draft || saving} checked={draft?.animationsEnabled !== false} onChange={(event) => updateDraft('animationsEnabled', event.target.checked)} className="h-5 w-5 shrink-0 accent-violet-500" />
          </SettingCard>
        </section>

        <section className="rounded-2xl border border-emerald-500/15 bg-gradient-to-r from-emerald-500/[0.06] to-transparent p-5">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
            <div className="flex-1">
              <h2 className="text-sm font-semibold text-white">{t('settings.security')}</h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">{t('settings.securityHint')}</p>
            </div>
            <Button variant="ghost" size="sm" disabled={loading || saving} onClick={() => void reset()} icon={<RotateCcw className="h-3.5 w-3.5" />}>
              {t('settings.reset')} <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
          <p className="ml-8 mt-3 text-[11px] leading-relaxed text-slate-500">{t('settings.resetHint')}</p>
        </section>
      </div>

      <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-slate-800 pt-4">
        <div className="flex min-w-0 items-center gap-2 text-xs">
          {saved ? <><Check className="h-4 w-4 text-emerald-400" /><span className="text-emerald-300">{t('settings.saved')}</span></> : error ? <span className="truncate text-red-300">{error}</span> : <span className="text-slate-500">NovaCraft Launcher</span>}
        </div>
        <Button variant="primary" size="md" disabled={loading || !draft} loading={saving} onClick={() => void save()} icon={<Save className="h-4 w-4" />}>
          {saving ? t('settings.saving') : t('settings.save')}
        </Button>
      </footer>
    </div>
  );
};
