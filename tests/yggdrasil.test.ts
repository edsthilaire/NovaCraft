import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import crypto from 'crypto';
import { saveCredential } from '../src/main/storage/credentials';
import { SettingsStore } from '../src/main/storage/store';
import { YggdrasilAuth } from '../src/main/auth/yggdrasil';
import { testUserDataDir } from './setup';

vi.mock('../src/main/storage/credentials', () => ({
  saveCredential: vi.fn(),
  getCredential: vi.fn(),
  deleteCredential: vi.fn(),
}));

const profile = { id: '0123456789abcdef0123456789abcdef', name: 'NovaPlayer' };

function response(body: unknown, url: string, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    url,
    text: async () => typeof body === 'string' ? body : JSON.stringify(body),
    json: async () => typeof body === 'string' ? JSON.parse(body) : body,
  } as Response;
}

describe('External Yggdrasil account services', () => {
  let tempDir: string;
  let settings: SettingsStore;
  let auth: YggdrasilAuth;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'novacraft-yggdrasil-test-'));
    settings = new SettingsStore(path.join(tempDir, 'settings.json'));
    await settings.init();
    auth = new YggdrasilAuth(settings);
    vi.mocked(saveCredential).mockReset();
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (fs.existsSync(tempDir)) fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('logs in to LittleSkin over HTTPS and stores only the protected session token', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce(response({ meta: { serverName: 'LittleSkin' }, skinDomains: ['littleskin.cn'] }, 'https://littleskin.cn/api/yggdrasil/'))
      .mockResolvedValueOnce(response({ accessToken: 'session-token', clientToken: 'client-token', selectedProfile: profile }, 'https://littleskin.cn/api/yggdrasil/authserver/authenticate'));

    const result = await auth.login('littleskin', 'player@example.com', 'secret-password');

    expect(result).toMatchObject({ success: true, profile: { username: 'NovaPlayer', type: 'littleskin', authServer: 'LittleSkin' } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const request = fetchMock.mock.calls[1][1] as RequestInit;
    expect(request.redirect).toBe('error');
    expect(JSON.parse(String(request.body))).toMatchObject({ username: 'player@example.com', password: 'secret-password', requestUser: true });
    expect(saveCredential).toHaveBeenCalledTimes(1);
    const saved = JSON.parse(vi.mocked(saveCredential).mock.calls[0][1]) as Record<string, unknown>;
    expect(saved).toMatchObject({ provider: 'littleskin', accessToken: 'session-token', profileId: profile.id });
    expect(saved).not.toHaveProperty('password');
    expect(await settings.get('activeAccountId')).toBe(`littleskin:${profile.id}`);
  });

  it('keeps multi-profile tokens in main-process memory until the user chooses a profile', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce(response({ meta: { serverName: 'LittleSkin' } }, 'https://littleskin.cn/api/yggdrasil/'))
      .mockResolvedValueOnce(response({ accessToken: 'pending-token', clientToken: 'client-token', availableProfiles: [profile, { id: 'abcdefabcdefabcdefabcdefabcdefab', name: 'SecondPlayer' }] }, 'https://littleskin.cn/api/yggdrasil/authserver/authenticate'))
      .mockResolvedValueOnce(response({ accessToken: 'selected-token', clientToken: 'client-token', selectedProfile: profile }, 'https://littleskin.cn/api/yggdrasil/authserver/refresh'));

    const login = await auth.login('littleskin', 'user@example.com', 'do-not-save');
    expect(login).toMatchObject({ success: false, choices: [{ name: 'NovaPlayer' }, { name: 'SecondPlayer' }] });
    expect(saveCredential).not.toHaveBeenCalled();

    const selected = await auth.selectProfile(login.flowId!, profile.id);
    expect(selected).toMatchObject({ success: true, profile: { username: 'NovaPlayer' } });
    expect(JSON.parse(vi.mocked(saveCredential).mock.calls[0][1]).accessToken).toBe('selected-token');
  });

  it('sends Ely.by two-factor code with the documented password:code format', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce(response({ meta: { serverName: 'Ely.by' } }, 'https://account.ely.by/api/authlib-injector/'))
      .mockResolvedValueOnce(response({ accessToken: 'ely-session', clientToken: 'ely-client', selectedProfile: profile }, 'https://authserver.ely.by/auth/authenticate'));

    const result = await auth.login('elyby', 'ely-user', 'password', '123456');
    const request = fetchMock.mock.calls[1][1] as RequestInit;
    expect(JSON.parse(String(request.body)).password).toBe('password:123456');
    expect(result).toMatchObject({ success: true, profile: { type: 'elyby', authServer: 'Ely.by' } });
  });

  it('rejects metadata redirected to a different origin before sending credentials', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce(response({ meta: { serverName: 'spoof' } }, 'https://attacker.example/'));
    const result = await auth.login('littleskin', 'user', 'secret');
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/origen no autorizado/i);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('authlib-injector runtime', () => {
  beforeEach(() => vi.stubGlobal('fetch', vi.fn()));
  afterEach(() => vi.unstubAllGlobals());

  it('accepts only the built-in HTTPS authentication service roots', async () => {
    const { normalizeAuthlibApiRoot } = await import('../src/main/minecraft/authlib-injector');
    expect(normalizeAuthlibApiRoot('https://littleskin.cn/api/yggdrasil')).toBe('https://littleskin.cn/api/yggdrasil/');
    expect(normalizeAuthlibApiRoot('https://account.ely.by/api/authlib-injector/')).toBe('https://account.ely.by/api/authlib-injector/');
    expect(() => normalizeAuthlibApiRoot('http://littleskin.cn/api/yggdrasil')).toThrow(/seguridad/i);
    expect(() => normalizeAuthlibApiRoot('https://attacker.example/api')).toThrow(/seguridad/i);
  });

  it('uses a cached jar for an explicitly enabled offline launch and refuses missing jars', async () => {
    const { resolveAuthlibRuntime } = await import('../src/main/minecraft/authlib-injector');
    const runtimeDir = path.join(testUserDataDir, 'authlib-injector');
    fs.mkdirSync(runtimeDir, { recursive: true });
    const jar = path.join(runtimeDir, 'authlib-injector.jar');
    fs.writeFileSync(jar, Buffer.alloc(150_000, 7));
    const metadata = { meta: { serverName: 'LittleSkin' }, skinDomains: ['littleskin.cn'] };
    const runtime = await resolveAuthlibRuntime('https://littleskin.cn/api/yggdrasil/', metadata, true);
    expect(runtime.jarPath).toBe(jar);
    expect(runtime.prefetchedMetadata).toBe(Buffer.from(JSON.stringify(metadata)).toString('base64'));

    fs.rmSync(jar);
    await expect(resolveAuthlibRuntime('https://littleskin.cn/api/yggdrasil/', metadata, true)).rejects.toThrow(/juega una vez/i);
  });

  it('downloads authlib-injector only after its official SHA-256 is verified', async () => {
    const { resolveAuthlibRuntime } = await import('../src/main/minecraft/authlib-injector');
    const bytes = Buffer.alloc(180_000, 23);
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce(response({ version: '1.2.8', download_url: 'https://authlib-injector.yushi.moe/artifact/56/authlib-injector-1.2.8.jar', checksums: { sha256 } }, 'https://authlib-injector.yushi.moe/artifact/latest.json'))
      .mockResolvedValueOnce({ ok: true, status: 200, url: 'https://authlib-injector.yushi.moe/artifact/56/authlib-injector-1.2.8.jar', arrayBuffer: async () => bytes.buffer } as Response);

    const metadata = { meta: { serverName: 'LittleSkin' } };
    const runtime = await resolveAuthlibRuntime('https://littleskin.cn/api/yggdrasil/', metadata);
    expect(fs.readFileSync(runtime.jarPath)).toEqual(bytes);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
