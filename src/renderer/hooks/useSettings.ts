import { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import type { LauncherSettings, AppLanguage, AppTheme } from '../../shared/types';

const DEFAULT_SETTINGS: LauncherSettings = {
  language: 'es',
  theme: 'dark',
  maxDownloads: 5,
  defaultJvmArgs: '-Xmx4G -XX:+UseG1GC -Dsun.rmi.dgc.server.gcInterval=2147483646',
  minRam: '2G',
  maxRam: '4G',
  launcherName: 'NovaCraft Launcher',
  closeOnLaunch: false,
  minimizeOnLaunch: false,
  animationsEnabled: true,
  instancesPath: ''
};

export function useSettings() {
  const { i18n } = useTranslation();
  const [settings, setSettings] = useState<LauncherSettings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const fetchSettings = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      if (window.api?.settings?.getAll) {
        const allSettings = await window.api.settings.getAll();
        const merged: LauncherSettings = {
          ...DEFAULT_SETTINGS,
          ...(allSettings as Partial<LauncherSettings>)
        };
        setSettings(merged);
        if (merged.language && merged.language !== i18n.language) {
          i18n.changeLanguage(merged.language);
        }
      } else {
        // Fallback for standalone/dev
        setSettings(DEFAULT_SETTINGS);
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Error al cargar la configuración';
      setError(message);
    } finally {
      setLoading(false);
    }
  }, [i18n]);

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  const updateSetting = useCallback(
    async <K extends keyof LauncherSettings>(key: K, value: LauncherSettings[K]) => {
      try {
        if (window.api?.settings?.set) {
          await window.api.settings.set(String(key), value);
        }
        setSettings((prev) => {
          const updated = { ...prev, [key]: value };
          if (key === 'language' && typeof value === 'string') {
            i18n.changeLanguage(value as AppLanguage);
            localStorage.setItem('novacraft_language', value);
          }
          return updated;
        });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Error al guardar ajuste';
        setError(message);
        throw err;
      }
    },
    [i18n]
  );

  const resetSettings = useCallback(async () => {
    try {
      if (window.api?.settings?.reset) {
        await window.api.settings.reset();
      }
      setSettings(DEFAULT_SETTINGS);
      i18n.changeLanguage('es');
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Error al restablecer configuración';
      setError(message);
      throw err;
    }
  }, [i18n]);

  return {
    settings,
    loading,
    error,
    updateSetting,
    resetSettings,
    refreshSettings: fetchSettings
  };
}
