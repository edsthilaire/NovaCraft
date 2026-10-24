import React from 'react';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  getAll: vi.fn(),
  search: vi.fn(),
  getVersions: vi.fn(),
  importFromDialog: vi.fn(),
  installFromModrinth: vi.fn(),
  export: vi.fn(),
}));
const navigate = vi.hoisted(() => vi.fn());

vi.mock('react-i18next', () => {
  const translations: Record<string, string> = {
    'modpacks.exploreTitle': 'Explore Modrinth modpacks',
    'modpacks.myPacksTitle': 'Your modpack library',
    'modpacks.author': 'By {{author}}',
    'modpacks.importButton': 'Import modpack',
    'modpacks.installPack': 'Install',
    'modpacks.chooseVersion': 'Choose version',
    'modpacks.selectVersionTitle': 'Choose a modpack version',
    'modpacks.selectVersionDesc': 'Pick a published release.',
    'modpacks.installSelected': 'Install {{version}}',
    'modpacks.latestVersion': 'Latest',
    'common.search': 'Search',
    'common.cancel': 'Cancel',
  };
  const t = (key: string, values?: Record<string, string | number>) => {
    let value = translations[key] || key;
    for (const [name, replacement] of Object.entries(values || {})) {
      value = value.replaceAll(`{{${name}}}`, String(replacement));
    }
    return value;
  };
  const i18n = { language: 'en' };
  return { useTranslation: () => ({ t, i18n }) };
});
vi.mock('react-router-dom', () => ({ useNavigate: () => navigate }));
vi.mock('framer-motion', async () => {
  const ReactModule = await import('react');
  const motion = new Proxy({}, {
    get: (_target, tag: string) => (props: Record<string, unknown>) => {
      const { initial, animate, exit, transition, variants, whileHover, whileTap, layout, ...domProps } = props;
      void initial; void animate; void exit; void transition; void variants; void whileHover; void whileTap; void layout;
      return ReactModule.createElement(tag, domProps as any, props.children as any);
    },
  });
  return {
    motion,
    AnimatePresence: ({ children }: { children: React.ReactNode }) => ReactModule.createElement(ReactModule.Fragment, null, children),
    useReducedMotion: () => false,
  };
});

import { ModpacksPage } from '../src/renderer/pages/ModpacksPage';

const pack = {
  id: 'cobblemon-official',
  name: 'Cobblemon Official Modpack',
  summary: 'The official pack for exploring with Cobblemon.',
  iconUrl: 'https://cdn.modrinth.com/data/example/icon.png',
  author: 'Cobblemon Team',
  downloads: 11_460_000,
  followers: 27_100,
  categories: ['adventure', 'fabric', 'optimization'],
  environment: ['client_and_server'],
  versions: ['26.3', '26.2'],
  dateModified: '2026-10-08T12:00:00.000Z',
};
const releases = [
  { id: 'release-latest', name: 'Cobblemon 1.7 for Minecraft 1.21.1', versionNumber: '1.7.0', gameVersions: ['1.21.1'], loaders: ['fabric'], downloads: 3000, datePublished: '2026-10-08T12:00:00.000Z' },
  { id: 'release-older', name: 'Cobblemon 1.6 for Minecraft 1.20.1', versionNumber: '1.6.2', gameVersions: ['1.20.1'], loaders: ['fabric'], downloads: 9000, datePublished: '2026-08-01T12:00:00.000Z' },
];

describe('Modpacks page', () => {
  beforeEach(() => {
    api.getAll.mockReset().mockResolvedValue([]);
    api.search.mockReset().mockResolvedValue([pack]);
    api.getVersions.mockReset().mockResolvedValue(releases);
    api.importFromDialog.mockReset();
    api.installFromModrinth.mockReset();
    api.export.mockReset();
    navigate.mockReset();
    (window as any).api = {
      instances: { getAll: api.getAll },
      modpacks: {
        search: api.search,
        getVersions: api.getVersions,
        importFromDialog: api.importFromDialog,
        installFromModrinth: api.installFromModrinth,
        export: api.export,
      },
    };
  });

  afterEach(() => cleanup());

  it('opens on a populated Modrinth discovery view and renders card metadata', async () => {
    render(<ModpacksPage />);
    expect(await screen.findByText(pack.name)).toBeInTheDocument();
    expect(screen.getByText('By Cobblemon Team')).toBeInTheDocument();
    expect(screen.getByText('11.5M')).toBeInTheDocument();
    expect(screen.getByText('27.1K')).toBeInTheDocument();
    expect(api.search).toHaveBeenCalledWith('', 'downloads', undefined);
  });

  it('uses the selected Modrinth category when filtering', async () => {
    render(<ModpacksPage />);
    await screen.findByText(pack.name);

    fireEvent.click(screen.getByRole('button', { name: 'Adventure' }));
    await waitFor(() => expect(api.search).toHaveBeenLastCalledWith('', 'downloads', 'adventure'));
  });

  it('imports through the native picker and shows real local modpacks instead of demo entries', async () => {
    const imported = {
      id: 'imported-1', name: 'My Imported Pack', minecraftVersion: '26.3', loaderType: 'fabric',
      loaderVersion: '0.19.5', source: 'modpack-import', path: 'C:/instances/imported', createdAt: '2026-10-01T00:00:00Z',
    };
    api.getAll.mockResolvedValueOnce([]).mockResolvedValueOnce([imported]);
    api.importFromDialog.mockResolvedValue({ success: true, instanceId: imported.id });
    render(<ModpacksPage />);
    await screen.findByText(pack.name);

    fireEvent.click(screen.getByRole('button', { name: 'Import modpack' }));

    expect(await screen.findByRole('heading', { name: 'Your modpack library' })).toBeInTheDocument();
    expect(screen.getByText('My Imported Pack')).toBeInTheDocument();
    expect(screen.queryByText('Fabulously Optimized')).not.toBeInTheDocument();
    expect(api.importFromDialog).toHaveBeenCalledOnce();
  });

  it('installs a selected community pack and adds it to the local library', async () => {
    api.installFromModrinth.mockResolvedValue({ success: true, instanceId: 'installed-1' });
    api.getAll
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{
        id: 'installed-1', name: pack.name, minecraftVersion: '26.3', loaderType: 'fabric',
        source: 'modpack-import', path: 'C:/instances/installed', createdAt: '2026-10-01T00:00:00Z',
      }]);
    render(<ModpacksPage />);
    await screen.findByText(pack.name);

    fireEvent.click(screen.getByRole('button', { name: 'Choose version' }));
    fireEvent.click(await screen.findByRole('radio', { name: /1\.6\.2/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Install 1.6.2' }));

    expect(await screen.findByRole('heading', { name: 'Your modpack library' })).toBeInTheDocument();
    expect(screen.getByText(pack.name)).toBeInTheDocument();
    expect(api.getVersions).toHaveBeenCalledWith(pack.id);
    expect(api.installFromModrinth).toHaveBeenCalledWith(pack.id, 'release-older');
  });
});
