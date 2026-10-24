import React from 'react';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const authState = vi.hoisted(() => ({
  profile: null as any,
  accounts: [] as any[],
  offlineProfiles: [] as any[],
  loading: false,
  error: null as string | null,
  offlineLaunchMode: false,
  loginMicrosoft: vi.fn(),
  logout: vi.fn(),
  createOfflineProfile: vi.fn(),
  deleteOfflineProfile: vi.fn(),
  refreshAuth: vi.fn(),
  setOfflineMode: vi.fn(),
}));

vi.mock('../src/renderer/hooks/useAuth', () => ({ useAuth: () => authState }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, string>) => {
      if (key === 'accounts.serviceAccount') return `${options?.provider || ''} account`;
      if (key === 'accounts.externalLoginTitle') return `Sign in with ${options?.provider || ''}`;
      if (key === 'accounts.activeSet') return `Active account: ${options?.username || ''}`;
      return key;
    },
  }),
}));
vi.mock('framer-motion', async () => {
  const ReactModule = await import('react');
  const motion = new Proxy({}, {
    get: (_target, tag: string) => (props: Record<string, unknown>) => {
      const { initial, animate, exit, transition, whileHover, layout, ...domProps } = props;
      void initial; void animate; void exit; void transition; void whileHover; void layout;
      return ReactModule.createElement(tag, domProps as any, props.children as any);
    },
  });
  return {
    motion,
    AnimatePresence: ({ children }: { children: React.ReactNode }) => ReactModule.createElement(ReactModule.Fragment, null, children),
    useReducedMotion: () => false,
  };
});

import { AccountsPage } from '../src/renderer/pages/AccountsPage';

describe('Accounts page authentication service selector', () => {
  beforeEach(() => {
    (globalThis as any).Element = window.Element;
    (globalThis as any).SVGElement = window.SVGElement;
    (globalThis as any).requestAnimationFrame = window.requestAnimationFrame.bind(window);
    (globalThis as any).cancelAnimationFrame = window.cancelAnimationFrame.bind(window);
  });

  afterEach(() => {
    cleanup();
    authState.profile = null;
    authState.accounts = [];
    authState.offlineProfiles = [];
    authState.offlineLaunchMode = false;
    vi.clearAllMocks();
    authState.createOfflineProfile.mockReset();
  });

  it('renders and animates Microsoft, Offline, LittleSkin, and Ely.by choices', async () => {
    render(React.createElement(AccountsPage));
    const selector = screen.getByRole('button', { name: /accounts\.authService.*accounts\.providerMicrosoft/i });
    fireEvent.click(selector);

    expect(screen.getByRole('option', { name: /accounts\.providerMicrosoft/i })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /accounts\.providerOffline/i })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /accounts\.providerLittleSkin/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: /accounts\.providerElyBy/i }));

    expect(await screen.findByText('External Login · authlib-injector')).toBeInTheDocument();
    expect(screen.getByText('accounts.externalUsername')).toBeInTheDocument();
    expect(screen.getByText('accounts.externalPassword')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'accounts.externalLogin' })).toBeInTheDocument();
  });

  it('keeps local name-only profiles from enabling licensed offline mode', async () => {
    authState.profile = { id: 'local-id', username: 'LocalPlayer', type: 'offline' };
    render(React.createElement(AccountsPage));
    fireEvent.click(screen.getByRole('button', { name: /accounts\.authService.*accounts\.providerMicrosoft/i }));
    fireEvent.click(screen.getByRole('option', { name: /accounts\.providerOffline/i }));

    expect(await screen.findByRole('button', { name: 'accounts.offlineEnable' })).toBeDisabled();
    expect(screen.getByText('accounts.offlineProfileInfo')).toBeInTheDocument();
  });

  it('creates a clearly labeled local profile from the Offline service', async () => {
    authState.createOfflineProfile.mockResolvedValue({
      success: true,
      profile: {
        id: 'local-player-id',
        uuid: 'local-player-id',
        username: 'LocalPlayer',
        type: 'offline',
        createdAt: new Date().toISOString(),
        lastUsed: new Date().toISOString(),
      },
    });

    render(React.createElement(AccountsPage));
    fireEvent.click(screen.getByRole('button', { name: /accounts\.authService.*accounts\.providerMicrosoft/i }));
    fireEvent.click(screen.getByRole('option', { name: /accounts\.providerOffline/i }));

    fireEvent.change(screen.getByLabelText('accounts.offlineUsername'), { target: { value: 'LocalPlayer' } });
    fireEvent.click(screen.getByRole('button', { name: 'accounts.addOfflineButton' }));

    await waitFor(() => expect(authState.createOfflineProfile).toHaveBeenCalledWith('LocalPlayer'));
    expect(await screen.findByText('accounts.profileCreated')).toBeInTheDocument();
    expect(screen.getByText('accounts.offlineProfileInfo')).toBeInTheDocument();
  });
});

