import React from 'react';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  getAll: vi.fn(),
  set: vi.fn(),
  reset: vi.fn(),
  detectJava: vi.fn(),
  setJavaPath: vi.fn(),
  validateJava: vi.fn(),
  getSystemInfo: vi.fn(),
  i18n: { language: 'es', changeLanguage: vi.fn() },
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: api.i18n }),
}));

import { SettingsPage } from '../src/renderer/pages/SettingsPage';

describe('Settings page', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', window.localStorage);
    api.getAll.mockReset().mockResolvedValue({
      language: 'es',
      theme: 'dark',
      maxDownloads: 3,
      defaultJvmArgs: '-XX:+UseG1GC',
      minRam: '2G',
      maxRam: '4G',
      launcherName: 'NovaCraft Launcher',
      minimizeOnLaunch: false,
      animationsEnabled: true,
    });
    api.set.mockReset().mockResolvedValue(undefined);
    api.reset.mockReset().mockResolvedValue(undefined);
    api.detectJava.mockReset().mockResolvedValue([
      { path: 'C:\\Java\\bin\\javaw.exe', version: '21.0.1', majorVersion: 21, arch: 'x64', isCompatible: true, vendor: 'Temurin' },
    ]);
    api.setJavaPath.mockReset().mockResolvedValue(undefined);
    api.validateJava.mockReset().mockResolvedValue({ valid: true, version: '21.0.1' });
    api.getSystemInfo.mockReset().mockResolvedValue({ totalMemoryBytes: 16 * 1024 ** 3 });
    api.i18n.changeLanguage.mockReset();
    (window as any).api = {
      settings: { getAll: api.getAll, set: api.set, reset: api.reset },
      java: { detect: api.detectJava, setPath: api.setJavaPath, validate: api.validateJava },
      system: { getInfo: api.getSystemInfo },
    };
  });

  afterEach(() => cleanup());

  it('persists the language, Java choice, interface motion and new-instance defaults', async () => {
    render(<SettingsPage />);

    await waitFor(() => expect(screen.getByRole('button', { name: 'settings.save' })).toBeEnabled());
    const language = await screen.findByLabelText('settings.language');
    fireEvent.change(language, { target: { value: 'en' } });
    fireEvent.change(screen.getByLabelText('settings.javaTitle'), { target: { value: 'C:\\Java\\bin\\javaw.exe' } });
    fireEvent.change(screen.getByLabelText('settings.jvmTitle'), { target: { value: '-XX:+UseZGC' } });
    fireEvent.click(screen.getAllByRole('checkbox')[1]);
    fireEvent.click(screen.getByRole('button', { name: 'settings.save' }));

    await waitFor(() => expect(api.setJavaPath).toHaveBeenCalledWith('C:\\Java\\bin\\javaw.exe'));
    expect(api.validateJava).toHaveBeenCalledWith('C:\\Java\\bin\\javaw.exe');
    expect(api.set).toHaveBeenCalledWith('language', 'en');
    expect(api.set).toHaveBeenCalledWith('defaultJvmArgs', '-XX:+UseZGC');
    expect(api.set).toHaveBeenCalledWith('animationsEnabled', false);
    expect(api.set).toHaveBeenCalledWith('minimizeOnLaunch', false);
    expect(api.i18n.changeLanguage).toHaveBeenCalledWith('en');
    await waitFor(() => expect(document.documentElement.dataset.animations).toBe('off'));
  });

  it('does not save an initial RAM value higher than the configured maximum', async () => {
    api.getAll.mockResolvedValueOnce({
      language: 'es', theme: 'dark', maxDownloads: 3,
      defaultJvmArgs: '-XX:+UseG1GC', minRam: '4G', maxRam: '2G',
      launcherName: 'NovaCraft Launcher', minimizeOnLaunch: false, animationsEnabled: true,
    });
    render(<SettingsPage />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'settings.save' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'settings.save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('La RAM inicial no puede superar la RAM máxima.');
    expect(api.set).not.toHaveBeenCalled();
  });

  it('resets only the preferences shown here without clearing account or server data', async () => {
    Object.defineProperty(window, 'confirm', { configurable: true, value: () => true });
    render(<SettingsPage />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'settings.save' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'settings.reset' }));

    await waitFor(() => expect(api.set).toHaveBeenCalledWith('animationsEnabled', true));
    expect(api.set).toHaveBeenCalledWith('language', 'es');
    expect(api.set).not.toHaveBeenCalledWith('savedServers', expect.anything());
    expect(api.set).not.toHaveBeenCalledWith('offlineProfiles', expect.anything());
    expect(api.set).not.toHaveBeenCalledWith('activeAccountId', expect.anything());
  });
});
