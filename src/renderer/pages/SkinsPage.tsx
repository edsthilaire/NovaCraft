import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  CircleHelp,
  Cuboid,
  Download,
  FileImage,
  Loader2,
  MousePointer2,
  Pause,
  Play,
  Plus,
  RotateCw,
  Search,
  Shirt,
  Trash2,
  Upload,
  WandSparkles,
} from 'lucide-react';
import type { SkinViewer as SkinViewerType } from 'skinview3d';
import { useTranslation } from 'react-i18next';
import { BUILT_IN_SKINS, type BuiltInSkin } from '../assets/skins/catalog';
import type { SkinLibraryEntry, SkinModel } from '../../shared/types';

type SkinAnimation = 'idle' | 'wave' | 'walk';

function readableError(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export const SkinsPage: React.FC = () => {
  const { t } = useTranslation();
  const reduceMotion = useReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<SkinViewerType | null>(null);
  const animationRef = useRef<SkinAnimation>('idle');
  const autoRotateRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [skins, setSkins] = useState<SkinLibraryEntry[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeLibraryTab, setActiveLibraryTab] = useState<'catalog' | 'collection'>('catalog');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [name, setName] = useState('');
  const [model, setModel] = useState<SkinModel>('auto-detect');
  const [animation, setAnimation] = useState<SkinAnimation>('idle');
  const [autoRotate, setAutoRotate] = useState(!reduceMotion);
  const [loading, setLoading] = useState(true);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const selectedSkin = useMemo(
    () => skins.find((skin) => skin.id === selectedId) || skins.find((skin) => skin.isPreviewSelected) || skins[0] || null,
    [skins, selectedId]
  );
  const visibleBuiltInSkins = useMemo(() => {
    const query = catalogSearch.trim().toLocaleLowerCase();
    if (!query) return BUILT_IN_SKINS;
    return BUILT_IN_SKINS.filter((skin) =>
      `${t(skin.nameKey)} ${t(skin.descriptionKey)} ${t(skin.categoryKey)}`.toLocaleLowerCase().includes(query)
    );
  }, [catalogSearch, t]);

  const refreshSkins = useCallback(async () => {
    const entries = await window.api.skins.getAll();
    setSkins(entries);
    const previewSkin = entries.find((skin) => skin.isPreviewSelected) || entries[0] || null;
    setSelectedId(previewSkin?.id ?? null);
  }, []);

  useEffect(() => {
    let mounted = true;
    window.api.skins.getAll()
      .then((entries) => {
        if (!mounted) return;
        setSkins(entries);
        const previewSkin = entries.find((skin) => skin.isPreviewSelected) || entries[0] || null;
        setSelectedId(previewSkin?.id ?? null);
      })
      .catch((cause) => {
        if (mounted) setError(readableError(cause, t('skins.loadError')));
      })
      .finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage || !selectedSkin) {
      viewerRef.current?.dispose();
      viewerRef.current = null;
      setPreviewLoading(false);
      return;
    }

    let cancelled = false;
    let viewer: SkinViewerType | null = null;
    let resizeObserver: ResizeObserver | null = null;
    setPreviewLoading(true);

    void import('skinview3d').then(({ IdleAnimation, SkinViewer, WalkingAnimation, WaveAnimation }) => {
      if (cancelled) return;
      const rect = stage.getBoundingClientRect();
      const width = Math.max(240, Math.round(rect.width));
      const height = Math.max(320, Math.round(rect.height));
      const animations = {
        idle: () => new IdleAnimation(),
        wave: () => new WaveAnimation('right'),
        walk: () => new WalkingAnimation(),
      };
      viewer = new SkinViewer({
        canvas,
        width,
        height,
        pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
        skin: selectedSkin.imageDataUrl,
        model: selectedSkin.model,
        animation: animations[animationRef.current](),
        background: 0x101b31,
        fov: 35,
        zoom: 0.82,
        enableControls: true,
      });
      viewer.autoRotate = autoRotateRef.current;
      viewerRef.current = viewer;
      resizeObserver = new ResizeObserver(() => {
        if (!viewer || viewer.disposed) return;
        const bounds = stage.getBoundingClientRect();
        if (bounds.width > 0 && bounds.height > 0) {
          viewer.width = Math.round(bounds.width);
          viewer.height = Math.round(bounds.height);
        }
      });
      resizeObserver.observe(stage);
      setPreviewLoading(false);
      setError(null);
    }).catch((cause) => {
      if (cancelled) return;
      setPreviewLoading(false);
      setError(readableError(cause, t('skins.previewError')));
    });

    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
      viewer?.dispose();
      if (viewerRef.current === viewer) viewerRef.current = null;
    };
  }, [selectedSkin?.id, selectedSkin?.imageDataUrl, selectedSkin?.model]);

  useEffect(() => {
    animationRef.current = animation;
    void import('skinview3d').then(({ IdleAnimation, WalkingAnimation, WaveAnimation }) => {
      if (!viewerRef.current) return;
      const animations = {
        idle: () => new IdleAnimation(),
        wave: () => new WaveAnimation('right'),
        walk: () => new WalkingAnimation(),
      };
      viewerRef.current.animation = animations[animation]();
    }).catch((cause) => setError(readableError(cause, t('skins.previewError'))));
  }, [animation]);

  useEffect(() => {
    autoRotateRef.current = autoRotate;
    if (viewerRef.current) viewerRef.current.autoRotate = autoRotate;
  }, [autoRotate]);

  const importFile = async (file?: File) => {
    if (!file) return;
    setError(null);
    setNotice(null);
    if (!file.name.toLowerCase().endsWith('.png') || (file.type && file.type !== 'image/png')) {
      setError(t('skins.pngOnly'));
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setError(t('skins.fileTooLarge'));
      return;
    }

    setSaving(true);
    try {
      const imageDataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error(t('skins.readError')));
        reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error(t('skins.readError')));
        reader.readAsDataURL(file);
      });
      const cleanName = name.trim() || file.name.replace(/\.png$/i, '').replace(/[_-]+/g, ' ');
      const added = await window.api.skins.add(cleanName, imageDataUrl, model);
      const selected = await window.api.skins.select(added.id);
      if (!selected) throw new Error(t('skins.selectError'));
      await refreshSkins();
      setSelectedId(added.id);
      setName('');
      setNotice(t('skins.saved'));
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (cause) {
      setError(readableError(cause, t('skins.importError')));
    } finally {
      setSaving(false);
    }
  };

  const chooseSkin = async (skin: SkinLibraryEntry) => {
    setError(null);
    try {
      if (!await window.api.skins.select(skin.id)) throw new Error(t('skins.selectError'));
      setSelectedId(skin.id);
      setSkins((items) => items.map((item) => ({ ...item, isPreviewSelected: item.id === skin.id })));
    } catch (cause) {
      setError(readableError(cause, t('skins.selectError')));
    }
  };

  const chooseBuiltInSkin = async (builtInSkin: BuiltInSkin) => {
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      const displayName = String(t(builtInSkin.nameKey));
      let skin = skins.find((entry) => entry.imageDataUrl === builtInSkin.imageDataUrl);
      if (!skin) skin = await window.api.skins.add(displayName, builtInSkin.imageDataUrl, builtInSkin.model);
      if (!await window.api.skins.select(skin.id)) throw new Error(t('skins.selectError'));
      const entries = await window.api.skins.getAll();
      setSkins(entries);
      setSelectedId(skin.id);
      setNotice(t('skins.catalog.selected', { name: displayName }));
    } catch (cause) {
      setError(readableError(cause, t('skins.importError')));
    } finally {
      setSaving(false);
    }
  };

  const removeSkin = async (skin: SkinLibraryEntry) => {
    if (!window.confirm(t('skins.deleteConfirm', { name: skin.name }))) return;
    setError(null);
    try {
      await window.api.skins.delete(skin.id);
      await refreshSkins();
      setNotice(t('skins.deleted'));
    } catch (cause) {
      setError(readableError(cause, t('skins.deleteError')));
    }
  };

  const downloadSkin = (skin: SkinLibraryEntry) => {
    const anchor = document.createElement('a');
    anchor.href = skin.imageDataUrl;
    anchor.download = `${skin.name.replace(/[^\p{L}\p{N}_-]+/gu, '_') || 'minecraft-skin'}.png`;
    anchor.click();
  };

  const motionTransition = reduceMotion ? { duration: 0 } : { duration: 0.28, ease: 'easeOut' as const };

  return (
    <div className="flex-1 h-full overflow-y-auto p-6 lg:p-7">
      <motion.div
        className="mx-auto max-w-7xl space-y-6"
        initial={reduceMotion ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={motionTransition}
      >
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="mb-1 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.22em] text-cyan-300">
              <WandSparkles className="h-3.5 w-3.5" /> {t('skins.eyebrow')}
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-white">{t('skins.title')}</h1>
            <p className="mt-1 text-sm text-slate-400">{t('skins.subtitle')}</p>
          </div>
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-4 py-2.5 text-sm font-bold text-slate-950 shadow-lg shadow-cyan-950/30 hover:bg-cyan-400 disabled:cursor-wait disabled:opacity-60"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            {saving ? t('skins.importing') : t('skins.addSkin')}
          </button>
          <input
            ref={fileInputRef}
            className="hidden"
            type="file"
            accept=".png,image/png"
            onChange={(event) => { void importFile(event.target.files?.[0]); }}
          />
        </header>

        <AnimatePresence initial={false}>
          {(error || notice) && (
            <motion.div
              key={error ? 'error' : 'notice'}
              initial={reduceMotion ? false : { opacity: 0, height: 0, y: -6 }}
              animate={{ opacity: 1, height: 'auto', y: 0 }}
              exit={reduceMotion ? undefined : { opacity: 0, height: 0, y: -4 }}
              transition={motionTransition}
              className={`flex items-center gap-2 overflow-hidden rounded-xl border px-4 py-3 text-sm ${error ? 'border-rose-400/20 bg-rose-400/10 text-rose-200' : 'border-emerald-400/20 bg-emerald-400/10 text-emerald-200'}`}
            >
              {error ? <AlertCircle className="h-4 w-4 shrink-0" /> : <CheckCircle2 className="h-4 w-4 shrink-0" />}
              <span className="min-w-0 flex-1">{error || notice}</span>
              <button aria-label={t('skins.dismiss')} onClick={() => { setError(null); setNotice(null); }} className="rounded p-1 hover:bg-white/10">×</button>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.65fr)_minmax(300px,0.8fr)]">
          <section className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/70 shadow-xl shadow-black/10">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 px-5 py-4">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-400/10 text-cyan-300"><Cuboid className="h-5 w-5" /></div>
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-white">{t('skins.previewTitle')}</h2>
                  <p className="truncate text-xs text-slate-500">{selectedSkin?.name || t('skins.noSelection')}</p>
                </div>
              </div>
              <button
                onClick={() => setAutoRotate((value) => !value)}
                className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold ${autoRotate ? 'border-cyan-400/30 bg-cyan-400/10 text-cyan-200' : 'border-slate-700 bg-slate-800/60 text-slate-400 hover:text-white'}`}
              >
                <RotateCw className={`h-3.5 w-3.5 ${autoRotate ? 'animate-[spin_7s_linear_infinite]' : ''}`} />
                {autoRotate ? t('skins.rotationOn') : t('skins.rotationOff')}
              </button>
            </div>

            <div className="relative overflow-hidden bg-[radial-gradient(ellipse_at_50%_35%,rgba(34,211,238,0.12),transparent_38%),linear-gradient(145deg,#111c32,#0b1220_70%)]">
              <div className="pointer-events-none absolute inset-0 opacity-[0.12] [background-image:linear-gradient(rgba(148,163,184,.2)_1px,transparent_1px),linear-gradient(90deg,rgba(148,163,184,.2)_1px,transparent_1px)] [background-size:32px_32px]" />
              {selectedSkin ? (
                <div ref={stageRef} className="relative mx-auto h-[390px] w-full max-w-[720px] sm:h-[440px]">
                  <canvas ref={canvasRef} className="block h-full w-full touch-none outline-none" aria-label={t('skins.canvasAlt')} />
                  {previewLoading && <div className="absolute inset-0 flex items-center justify-center gap-2 bg-slate-950/25 text-xs font-medium text-slate-300 backdrop-blur-[1px]"><Loader2 className="h-4 w-4 animate-spin text-cyan-300" />{t('skins.previewLoading')}</div>}
                  <div className="pointer-events-none absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full border border-white/10 bg-slate-950/60 px-3 py-1.5 text-[11px] text-slate-300 backdrop-blur">
                    <MousePointer2 className="h-3.5 w-3.5 text-cyan-300" /> {t('skins.dragHint')}
                  </div>
                </div>
              ) : (
                <button
                  onClick={() => setActiveLibraryTab('catalog')}
                  className="relative flex h-[390px] w-full flex-col items-center justify-center gap-4 text-slate-400 sm:h-[440px]"
                >
                  <div className="flex h-20 w-20 items-center justify-center rounded-3xl border border-dashed border-cyan-300/30 bg-cyan-400/[0.06] text-cyan-300"><Shirt className="h-9 w-9" /></div>
                  <span className="text-sm font-semibold text-slate-200">{loading ? t('skins.loading') : t('skins.emptyTitle')}</span>
                  <span className="max-w-xs text-center text-xs leading-5 text-slate-500">{t('skins.emptyDesc')}</span>
                  <span className="inline-flex items-center gap-2 rounded-lg bg-cyan-400/10 px-3 py-2 text-xs font-bold text-cyan-200"><Shirt className="h-3.5 w-3.5" /> {t('skins.catalog.title')}</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/80 px-4 py-3">
              <div className="flex flex-wrap gap-1.5">
                {(['idle', 'wave', 'walk'] as SkinAnimation[]).map((mode) => {
                  const Icon = mode === 'idle' ? Pause : mode === 'wave' ? WandSparkles : Play;
                  return (
                    <button key={mode} onClick={() => setAnimation(mode)} className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold ${animation === mode ? 'bg-slate-700 text-white' : 'text-slate-500 hover:bg-slate-800 hover:text-slate-200'}`}>
                      <Icon className="h-3.5 w-3.5" /> {t(`skins.animations.${mode}`)}
                    </button>
                  );
                })}
              </div>
              {selectedSkin && (
                <button onClick={() => downloadSkin(selectedSkin)} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-slate-400 hover:bg-slate-800 hover:text-white">
                  <Download className="h-3.5 w-3.5" /> {t('skins.export')}
                </button>
              )}
            </div>
          </section>

          <div className="min-w-0 space-y-4">
            <div role="tablist" aria-label={t('skins.library')} className="flex rounded-xl border border-slate-800 bg-slate-900/70 p-1">
              <button role="tab" aria-selected={activeLibraryTab === 'catalog'} onClick={() => setActiveLibraryTab('catalog')} className={`flex-1 rounded-lg px-3 py-2 text-xs font-bold transition-colors ${activeLibraryTab === 'catalog' ? 'bg-blue-600 text-white shadow-md shadow-blue-950/30' : 'text-slate-400 hover:text-white'}`}>
                {t('skins.catalog.title')} <span className="ml-1 text-[10px] opacity-70">{BUILT_IN_SKINS.length}</span>
              </button>
              <button role="tab" aria-selected={activeLibraryTab === 'collection'} onClick={() => setActiveLibraryTab('collection')} className={`flex-1 rounded-lg px-3 py-2 text-xs font-bold transition-colors ${activeLibraryTab === 'collection' ? 'bg-blue-600 text-white shadow-md shadow-blue-950/30' : 'text-slate-400 hover:text-white'}`}>
                {t('skins.library')} <span className="ml-1 text-[10px] opacity-70">{skins.length}</span>
              </button>
            </div>

            {activeLibraryTab === 'catalog' ? (
              <section className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/70 shadow-xl shadow-black/10">
                <div className="border-b border-slate-800/80 p-4">
                  <div className="mb-3 flex items-center gap-3">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-400/10 text-violet-300"><Shirt className="h-5 w-5" /></div>
                    <div className="min-w-0 flex-1"><h2 className="text-sm font-bold text-white">{t('skins.catalog.title')}</h2><p className="text-[11px] leading-4 text-slate-500">{t('skins.catalog.subtitle')}</p></div>
                    <span className="rounded-full border border-emerald-400/15 bg-emerald-400/[0.07] px-2 py-1 text-[9px] font-bold uppercase tracking-wide text-emerald-300">{t('skins.catalog.included')}</span>
                  </div>
                  <label className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-950/70 px-3 py-2 focus-within:border-blue-400/60">
                    <Search className="h-4 w-4 shrink-0 text-slate-500" />
                    <input value={catalogSearch} onChange={(event) => setCatalogSearch(event.target.value)} placeholder={t('skins.catalog.search')} className="min-w-0 flex-1 bg-transparent text-xs text-slate-100 outline-none placeholder:text-slate-600" />
                  </label>
                </div>

                <div className="max-h-[490px] space-y-2 overflow-y-auto p-2.5">
                  {visibleBuiltInSkins.length === 0 ? (
                    <div className="px-4 py-10 text-center text-xs text-slate-500">{t('skins.catalog.empty')}</div>
                  ) : visibleBuiltInSkins.map((skin) => {
                    const isSelected = selectedSkin?.imageDataUrl === skin.imageDataUrl;
                    return (
                      <motion.button
                        key={skin.id}
                        layout
                        initial={reduceMotion ? false : { opacity: 0, y: 5 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={motionTransition}
                        onClick={() => { void chooseBuiltInSkin(skin); }}
                        disabled={saving}
                        aria-pressed={isSelected}
                        className={`group flex w-full items-center gap-3 rounded-xl border p-2.5 text-left transition-colors disabled:cursor-wait disabled:opacity-60 ${isSelected ? 'border-blue-400/35 bg-blue-400/[0.08]' : 'border-transparent bg-slate-950/30 hover:border-slate-700 hover:bg-slate-800/70'}`}
                      >
                        <span className="relative flex h-[52px] w-[52px] shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-slate-800" style={{ boxShadow: `inset 0 0 24px ${skin.accent}22` }}>
                          <img src={skin.avatarDataUrl} alt="" className="h-12 w-12 pixelated" />
                          {isSelected && <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-blue-500 text-white"><Check className="h-3 w-3" /></span>}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="mb-0.5 flex min-w-0 items-center gap-1.5">
                            <span className="truncate text-xs font-bold text-slate-100">{t(skin.nameKey)}</span>
                            <span className="shrink-0 rounded-full bg-slate-800 px-1.5 py-0.5 text-[8px] font-semibold text-slate-400">{t(skin.categoryKey)}</span>
                          </span>
                          <span className="block line-clamp-2 text-[10px] leading-4 text-slate-500">{t(skin.descriptionKey)}</span>
                          <span className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-bold text-blue-300"><Play className="h-3 w-3 fill-current" />{t('skins.catalog.use')}</span>
                        </span>
                      </motion.button>
                    );
                  })}
                </div>
              </section>
            ) : (
              <div className="space-y-4">
                <section
                  onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(event) => { event.preventDefault(); setDragging(false); void importFile(event.dataTransfer.files?.[0]); }}
                  className={`rounded-2xl border bg-slate-900/70 p-4 shadow-xl shadow-black/10 transition-colors ${dragging ? 'border-cyan-300/70 bg-cyan-400/[0.06]' : 'border-slate-800'}`}
                >
                  <div className="mb-4 flex items-center gap-3">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-400/10 text-indigo-300"><FileImage className="h-5 w-5" /></div>
                    <div><h2 className="text-sm font-bold text-white">{t('skins.addTitle')}</h2><p className="text-xs text-slate-500">{t('skins.addSubtitle')}</p></div>
                  </div>
                  <label className="mb-2 block text-[11px] font-semibold text-slate-400">{t('skins.nameLabel')}</label>
                  <input value={name} onChange={(event) => setName(event.target.value)} placeholder={t('skins.namePlaceholder')} maxLength={48} className="mb-4 w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-cyan-400 focus:outline-none" />
                  <label className="mb-2 block text-[11px] font-semibold text-slate-400">{t('skins.modelLabel')}</label>
                  <select value={model} onChange={(event) => setModel(event.target.value as SkinModel)} className="mb-4 w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2.5 text-sm text-slate-200 focus:border-cyan-400 focus:outline-none">
                    <option value="auto-detect">{t('skins.models.auto')}</option>
                    <option value="default">{t('skins.models.classic')}</option>
                    <option value="slim">{t('skins.models.slim')}</option>
                  </select>
                  <button onClick={() => fileInputRef.current?.click()} disabled={saving} className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-slate-700 bg-slate-950/50 px-3 py-3 text-xs font-semibold text-slate-300 hover:border-cyan-400/50 hover:bg-cyan-400/[0.04] hover:text-white disabled:opacity-50">
                    {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4 text-cyan-300" />}{saving ? t('skins.importing') : t('skins.choosePng')}
                  </button>
                  <p className="mt-3 flex items-start gap-2 text-[10px] leading-4 text-slate-500"><CircleHelp className="mt-0.5 h-3.5 w-3.5 shrink-0" />{t('skins.localOnly')}</p>
                </section>

                <section className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/70 shadow-xl shadow-black/10">
                  <div className="flex items-center justify-between border-b border-slate-800/80 px-4 py-3">
                    <div><h2 className="text-sm font-bold text-white">{t('skins.library')}</h2><p className="mt-0.5 text-xs text-slate-500">{t('skins.skinCount', { count: skins.length })}</p></div>
                    <span className="rounded-lg bg-slate-800 px-2 py-1 text-[10px] font-bold text-slate-400">{skins.length}</span>
                  </div>
                  <div className="max-h-[260px] space-y-1 overflow-y-auto p-2">
                    {skins.length === 0 ? (
                      <div className="flex flex-col items-center gap-2 px-4 py-7 text-center text-slate-500"><Shirt className="h-6 w-6 text-slate-600" /><p className="text-xs">{t('skins.libraryEmpty')}</p></div>
                    ) : skins.map((skin) => {
                      const isSelected = skin.id === selectedSkin?.id;
                      return (
                        <motion.div key={skin.id} layout initial={reduceMotion ? false : { opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} transition={motionTransition}>
                          <div className={`group flex items-center gap-1 rounded-xl border p-1 transition-colors ${isSelected ? 'border-cyan-400/30 bg-cyan-400/[0.07]' : 'border-transparent hover:bg-slate-800/70'}`}>
                            <button onClick={() => { void chooseSkin(skin); }} aria-pressed={isSelected} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg p-1.5 text-left">
                              <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-700 bg-slate-950"><img src={skin.imageDataUrl} alt="" className="h-full w-full object-contain pixelated" /></span>
                              <span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold text-slate-100">{skin.name}</span><span className="mt-1 flex items-center gap-1 text-[10px] text-slate-500">{skin.model === 'slim' ? t('skins.models.slimShort') : skin.model === 'default' ? t('skins.models.classicShort') : t('skins.models.autoShort')}</span></span>
                              {isSelected && <Check className="h-4 w-4 shrink-0 text-cyan-300" />}
                            </button>
                            <button aria-label={t('skins.deleteSkin', { name: skin.name })} onClick={() => { void removeSkin(skin); }} className="rounded-lg p-2 text-slate-500 opacity-0 transition-opacity hover:bg-rose-400/10 hover:text-rose-300 group-hover:opacity-100 group-focus-within:opacity-100"><Trash2 className="h-3.5 w-3.5" /></button>
                          </div>
                        </motion.div>
                      );
                    })}
                  </div>
                </section>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-start gap-2 rounded-xl border border-slate-800/80 bg-slate-900/40 px-4 py-3 text-[11px] leading-5 text-slate-500">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400/70" />
          <p>{t('skins.accountNote')}</p>
        </div>
      </motion.div>
    </div>
  );
};
