import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { getCredential } from '../src/main/storage/credentials';
import { MicrosoftAuth } from '../src/main/auth/microsoft';
import { SettingsStore } from '../src/main/storage/store';

vi.mock('../src/main/storage/credentials', () => ({
  saveCredential: vi.fn(),
  getCredential: vi.fn(),
  deleteCredential: vi.fn(),
}));

describe('Microsoft account selection and launch credentials', () => {
  let tempDir: string;
  let settings: SettingsStore;
  let auth: MicrosoftAuth;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'novacraft-auth-test-'));
    settings = new SettingsStore(path.join(tempDir, 'settings.json'));
    await settings.init();
    auth = new MicrosoftAuth(settings);
    vi.mocked(getCredential).mockReset();
  });

  afterEach(() => {
    if (fs.existsSync(tempDir)) fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('selects a saved offline profile and returns it as the active identity', async () => {
    const profile = {
      id: 'offline-uuid-1',
      uuid: 'offline-uuid-1',
      username: 'JugadorLocal',
      type: 'offline' as const,
      createdAt: new Date().toISOString(),
      lastUsed: new Date().toISOString(),
    };
    await settings.set('offlineProfiles', [profile]);

    await auth.selectAccount(profile.id);

    expect(await settings.get('activeAccountId')).toBe(profile.id);
    await expect(auth.getProfile()).resolves.toMatchObject({
      id: profile.id,
      username: profile.username,
      type: 'offline',
      isTokenValid: false,
    });
  });

  it('rejects an offline placeholder instead of starting Minecraft with fake credentials', async () => {
    const profile = {
      id: 'offline-uuid-2',
      uuid: 'offline-uuid-2',
      username: 'JugadorLocal',
      type: 'offline' as const,
      createdAt: new Date().toISOString(),
      lastUsed: new Date().toISOString(),
    };
    await settings.set('offlineProfiles', [profile]);
    await auth.selectAccount(profile.id);

    await expect(auth.getLaunchAuthConfig()).rejects.toThrow(/perfil local sin autenticación/i);
    expect(getCredential).not.toHaveBeenCalled();
  });

  it('uses the selected Microsoft account and its protected Minecraft access token', async () => {
    const account = {
      id: 'microsoft-uuid-1',
      username: 'JugadorMS',
      type: 'microsoft' as const,
      isActive: false,
      lastUsed: new Date().toISOString(),
    };
    await settings.set('accounts', [account]);
    await auth.selectAccount(account.id);
    vi.mocked(getCredential).mockResolvedValue(JSON.stringify({
      msAccessToken: 'ms-access-token',
      msRefreshToken: 'ms-refresh-token',
      mcAccessToken: 'minecraft-access-token',
      expiresAt: Date.now() + 60_000,
    }));

    await expect(auth.getLaunchAuthConfig()).resolves.toEqual({
      username: account.username,
      uuid: account.id,
      accessToken: 'minecraft-access-token',
      userType: 'msa',
    });
    expect(getCredential).toHaveBeenCalledWith(`tokens_${account.id}`);
  });

  it('allows offline launch only from a previously saved and still-valid Microsoft session', async () => {
    const account = {
      id: 'microsoft-offline-uuid',
      username: 'CuentaAutorizada',
      type: 'microsoft' as const,
      isActive: true,
      lastUsed: new Date().toISOString(),
    };
    await settings.set('accounts', [account]);
    await auth.selectAccount(account.id);
    vi.mocked(getCredential).mockResolvedValue(JSON.stringify({
      msAccessToken: 'ms-access-token',
      msRefreshToken: 'ms-refresh-token',
      mcAccessToken: 'cached-minecraft-token',
      expiresAt: Date.now() + 5 * 60_000,
    }));

    await auth.setOfflineMode(true);
    expect(await auth.getOfflineMode()).toBe(true);
    await expect(auth.getLaunchAuthConfig()).resolves.toMatchObject({
      username: account.username,
      accessToken: 'cached-minecraft-token',
      offlineMode: true,
    });
  });

  it('does not activate offline mode with an expired Microsoft token', async () => {
    const account = {
      id: 'microsoft-expired-uuid',
      username: 'CuentaVencida',
      type: 'microsoft' as const,
      isActive: true,
      lastUsed: new Date().toISOString(),
    };
    await settings.set('accounts', [account]);
    await auth.selectAccount(account.id);
    vi.mocked(getCredential).mockResolvedValue(JSON.stringify({
      msAccessToken: 'old-ms-token',
      msRefreshToken: 'old-refresh-token',
      mcAccessToken: 'expired-token',
      expiresAt: Date.now() - 1,
    }));

    await expect(auth.setOfflineMode(true)).rejects.toThrow(/venció/i);
    expect(await auth.getOfflineMode()).toBe(false);
  });

  it('uses a saved third-party account and its Authlib Injector metadata in offline mode', async () => {
    const profileId = '0123456789abcdef0123456789abcdef';
    const account = {
      id: `littleskin:${profileId}`,
      username: 'NovaPlayer',
      type: 'littleskin' as const,
      authServer: 'LittleSkin',
      isActive: true,
      lastUsed: new Date().toISOString(),
    };
    await settings.set('accounts', [account]);
    await auth.selectAccount(account.id);
    await settings.set('offlineLaunchMode', true);
    vi.mocked(getCredential).mockResolvedValue(JSON.stringify({
      provider: 'littleskin',
      apiRoot: 'https://littleskin.cn/api/yggdrasil/',
      authBaseUrl: 'https://littleskin.cn/api/yggdrasil/authserver/',
      username: account.username,
      profileId,
      accessToken: 'cached-yggdrasil-token',
      clientToken: 'client-token',
      metadata: { meta: { serverName: 'LittleSkin' } },
      savedAt: Date.now(),
    }));

    await expect(auth.getLaunchAuthConfig()).resolves.toMatchObject({
      username: account.username,
      uuid: profileId,
      accessToken: 'cached-yggdrasil-token',
      offlineMode: true,
      authlibInjector: { apiRoot: 'https://littleskin.cn/api/yggdrasil/', metadata: { meta: { serverName: 'LittleSkin' } } },
    });
  });

  it('refreshes an expired Minecraft session before returning launch credentials', async () => {
    const account = {
      id: 'microsoft-uuid-2',
      username: 'JugadorMS',
      type: 'microsoft' as const,
      isActive: true,
      lastUsed: new Date().toISOString(),
    };
    await settings.set('accounts', [account]);
    await auth.selectAccount(account.id);
    vi.mocked(getCredential)
      .mockResolvedValueOnce(JSON.stringify({
        msAccessToken: 'old-ms-token',
        msRefreshToken: 'refresh-token',
        mcAccessToken: 'expired-minecraft-token',
        expiresAt: Date.now() - 1,
      }))
      .mockResolvedValueOnce(JSON.stringify({
        msAccessToken: 'new-ms-token',
        msRefreshToken: 'new-refresh-token',
        mcAccessToken: 'new-minecraft-token',
        expiresAt: Date.now() + 60_000,
      }));
    const refreshSpy = vi.spyOn(auth, 'refreshToken').mockResolvedValue({
      success: true,
      profile: {
        id: account.id,
        username: account.username,
        type: 'microsoft',
        isTokenValid: true,
      },
    });

    await expect(auth.getLaunchAuthConfig()).resolves.toMatchObject({
      username: account.username,
      uuid: account.id,
      accessToken: 'new-minecraft-token',
      userType: 'msa',
    });
    expect(refreshSpy).toHaveBeenCalledWith('refresh-token');
    expect(getCredential).toHaveBeenCalledTimes(2);
  });

  it('does not select an account that is not stored in the launcher', async () => {
    await expect(auth.selectAccount('unknown-id')).rejects.toThrow(/ya no existe/i);
    expect(await settings.get('activeAccountId')).toBeUndefined();
  });
});
