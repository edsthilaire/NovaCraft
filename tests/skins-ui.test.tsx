import React from 'react';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const skinApi = vi.hoisted(() => ({ getAll: vi.fn(), add: vi.fn(), select: vi.fn(), delete: vi.fn() }));

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('framer-motion', async () => {
  const ReactModule = await import('react');
  const motion = new Proxy({}, {
    get: (_target, tag: string) => (props: Record<string, unknown>) => {
      const { initial, animate, exit, transition, layout, ...domProps } = props;
      void initial; void animate; void exit; void transition; void layout;
      return ReactModule.createElement(tag, domProps as any, props.children as any);
    },
  });
  return {
    motion,
    AnimatePresence: ({ children }: { children: React.ReactNode }) => ReactModule.createElement(ReactModule.Fragment, null, children),
    useReducedMotion: () => false,
  };
});

import { SkinsPage } from '../src/renderer/pages/SkinsPage';

describe('Skins page', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('shows the animated 3D skin workspace and its first-upload state', async () => {
    skinApi.getAll.mockResolvedValue([]);
    (window as any).api = { skins: skinApi };

    render(React.createElement(SkinsPage));

    expect(screen.getByRole('heading', { name: 'skins.title' })).toBeInTheDocument();
    expect(await screen.findByText('skins.emptyTitle')).toBeInTheDocument();
    expect(screen.getByText('skins.accountNote')).toBeInTheDocument();
    expect(skinApi.getAll).toHaveBeenCalled();
  });

  it('opens the PNG picker from either add-skin action', async () => {
    skinApi.getAll.mockResolvedValue([]);
    (window as any).api = { skins: skinApi };
    const click = vi.spyOn(window.HTMLInputElement.prototype, 'click');

    render(React.createElement(SkinsPage));
    fireEvent.click(screen.getAllByRole('button', { name: /skins\.addSkin/ })[0]);
    expect(click).toHaveBeenCalledOnce();
  });

  it('shows bundled skins and saves a catalog choice to the local 3D collection', async () => {
    const bundled = {
      id: 'bundled-skin-id',
      name: 'Nova Explorer',
      model: 'default',
      createdAt: new Date(0).toISOString(),
      imageDataUrl: 'data:image/png;base64,dGVzdA==',
      isPreviewSelected: true,
    };
    skinApi.getAll.mockResolvedValueOnce([]).mockResolvedValueOnce([bundled]);
    skinApi.add.mockResolvedValue(bundled);
    skinApi.select.mockResolvedValue(true);
    (window as any).api = { skins: skinApi };

    render(React.createElement(SkinsPage));

    const novaCard = screen.getByRole('button', { name: /skins\.catalog\.items\.nova\.name/ });
    expect(novaCard).toBeInTheDocument();
    fireEvent.click(novaCard);

    await waitFor(() => {
      expect(skinApi.add).toHaveBeenCalledWith(
        'skins.catalog.items.nova.name',
        expect.stringMatching(/^data:image\/png;base64,/),
        'default'
      );
      expect(skinApi.select).toHaveBeenCalledWith('bundled-skin-id');
      expect(skinApi.getAll).toHaveBeenCalledTimes(2);
    });
  });
});
