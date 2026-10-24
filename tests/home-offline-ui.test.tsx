import React from 'react';
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  profile: null as any,
  offlineLaunchMode: false,
  loading: false,
  setOfflineMode: vi.fn(),
}));
const navigate = vi.hoisted(() => vi.fn());

vi.mock('../src/renderer/hooks/useAuth', () => ({ useAuth: () => state }));
vi.mock('react-router-dom', () => ({ useNavigate: () => navigate }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('framer-motion', async () => {
  const ReactModule = await import('react');
  const motion = new Proxy({}, {
    get: (_target, tag: string) => (props: Record<string, unknown>) => {
      const { initial, animate, exit, transition, whileHover, whileTap, layout, ...domProps } = props;
      void initial; void animate; void exit; void transition; void whileHover; void whileTap; void layout;
      return ReactModule.createElement(tag, domProps as any, props.children as any);
    },
  });
  return { motion, useReducedMotion: () => false };
});

import { HomePage } from '../src/renderer/pages/HomePage';

describe('Home page offline quick action', () => {
  beforeEach(() => {
    state.profile = { id: 'elyby-1', username: 'Jugador', type: 'elyby' };
    state.offlineLaunchMode = false;
    state.loading = false;
    state.setOfflineMode.mockReset().mockResolvedValue(undefined);
    navigate.mockReset();
    delete (window as any).api;
  });

  afterEach(() => cleanup());

  it('enables saved-session offline mode from the home screen', async () => {
    render(<HomePage />);
    fireEvent.click(screen.getByRole('button', { name: 'home.offlineTurnOn' }));

    await waitFor(() => expect(state.setOfflineMode).toHaveBeenCalledWith(true));
    expect(screen.getByText('home.offlineHint')).toBeInTheDocument();
  });

  it('routes local-only or missing accounts to account setup instead of faking a session', () => {
    state.profile = { id: 'local-1', username: 'JugadorLocal', type: 'offline' };
    render(<HomePage />);
    fireEvent.click(screen.getByRole('button', { name: 'home.offlineSetUp' }));

    expect(navigate).toHaveBeenCalledWith('/accounts');
    expect(state.setOfflineMode).not.toHaveBeenCalled();
  });

  it('keeps the Home play button locked while Minecraft is running and unlocks it on exit', async () => {
    let onStarted: (() => void) | undefined;
    let onExited: ((exit: { code: number | null; signal: string | null }) => void) | undefined;
    (window as any).api = {
      instances: {
        getAll: vi.fn().mockResolvedValue([{
          id: 'instance-1', name: 'Survival', minecraftVersion: '1.21.1', loaderType: 'fabric',
        }]),
        isGameRunning: vi.fn().mockResolvedValue(false),
        onGameStarted: (callback: () => void) => { onStarted = callback; return vi.fn(); },
        onGameExit: (callback: (exit: { code: number | null; signal: string | null }) => void) => { onExited = callback; return vi.fn(); },
      },
      versions: { getInstalledVersions: vi.fn().mockResolvedValue([]) },
      system: { getInfo: vi.fn().mockResolvedValue(null) },
      java: { getInstalled: vi.fn().mockResolvedValue([]) },
    };

    render(<HomePage />);
    const playButton = await screen.findByRole('button', { name: 'home.play' });
    expect(playButton).toBeEnabled();

    act(() => onStarted?.());
    expect(await screen.findByRole('button', { name: 'home.gameRunning' })).toBeDisabled();

    act(() => onExited?.({ code: 0, signal: null }));
    expect(await screen.findByRole('button', { name: 'home.play' })).toBeEnabled();
  });
});
