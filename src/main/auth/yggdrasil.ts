import crypto from 'crypto';
import type {
  AccountSummary,
  AuthResult,
  ExternalAuthProvider,
  ExternalAuthResult,
  ExternalProfileChoice,
  UserProfile,
  YggdrasilTokens,
} from '../../shared/types';
import { getCredential, saveCredential } from '../storage/credentials';
import { SettingsStore } from '../storage/store';
import { sanitizeInput } from '../security/validator';

interface ProviderConfig {
  name: string;
  apiRoot: string;
  authBaseUrl: string;
}

const PROVIDERS: Record<ExternalAuthProvider, ProviderConfig> = {
  littleskin: {
    name: 'LittleSkin',
    apiRoot: 'https://littleskin.cn/api/yggdrasil/',
    authBaseUrl: 'https://littleskin.cn/api/yggdrasil/authserver/',
  },
  elyby: {
    name: 'Ely.by',
    apiRoot: 'https://account.ely.by/api/authlib-injector/',
    authBaseUrl: 'https://authserver.ely.by/auth/',
  },
};

interface YggdrasilProfile {
  id: string;
  name: string;
}

interface YggdrasilResponse {
  accessToken?: string;
  clientToken?: string;
  selectedProfile?: YggdrasilProfile;
  availableProfiles?: YggdrasilProfile[];
  error?: string;
  errorMessage?: string;
}

interface PendingLogin {
  provider: ExternalAuthProvider;
  username: string;
  accessToken: string;
  clientToken: string;
  metadata: Record<string, unknown>;
  choices: ExternalProfileChoice[];
  expiresAt: number;
}

const REQUEST_TIMEOUT_MS = 15_000;
const MAX_RESPONSE_BYTES = 1_000_000;

export class YggdrasilAuth {
  private readonly pendingLogins = new Map<string, PendingLogin>();

  constructor(private readonly settingsStore: SettingsStore) {}

  public async login(
    provider: ExternalAuthProvider,
    rawUsername: string,
    rawPassword: string,
    rawTotp?: string
  ): Promise<ExternalAuthResult> {
    const config = PROVIDERS[provider];
    if (!config) return { success: false, error: 'Servicio de autenticación no compatible.' };

    const username = sanitizeInput(rawUsername, 256);
    const password = typeof rawPassword === 'string' ? rawPassword : '';
    const totp = sanitizeInput(rawTotp, 12);
    if (!username || !password || password.length > 4096) {
      return { success: false, error: 'Escribe el usuario y la contraseña del servicio seleccionado.' };
    }
    if (totp && !/^\d{6,8}$/.test(totp)) {
      return { success: false, error: 'El código de verificación debe tener entre 6 y 8 dígitos.' };
    }

    try {
      const metadata = await this.fetchMetadata(config.apiRoot);
      const clientToken = crypto.randomUUID();
      const passwordForAuth = provider === 'elyby' && totp ? `${password}:${totp}` : password;
      const response = await this.postJson(`${config.authBaseUrl}authenticate`, {
        agent: { name: 'Minecraft', version: 1 },
        username,
        password: passwordForAuth,
        clientToken,
        requestUser: true,
      });

      const accessToken = response.accessToken;
      const returnedClientToken = response.clientToken || clientToken;
      if (!accessToken || !returnedClientToken) {
        return { success: false, error: this.formatServerError(response, config.name) };
      }

      const selected = this.normalizeProfile(response.selectedProfile);
      if (selected) {
        const result = await this.saveAuthenticatedProfile(provider, username, accessToken, returnedClientToken, metadata, selected);
        return { success: true, profile: result };
      }

      const choices = (response.availableProfiles || [])
        .map((profile) => this.normalizeProfile(profile))
        .filter((profile): profile is ExternalProfileChoice => Boolean(profile));
      if (choices.length === 1) {
        const bound = await this.bindProfile(config, accessToken, returnedClientToken, choices[0]);
        const profile = await this.saveAuthenticatedProfile(provider, username, bound.accessToken || accessToken, bound.clientToken || returnedClientToken, metadata, choices[0]);
        return { success: true, profile };
      }
      if (choices.length > 1) {
        const flowId = crypto.randomBytes(24).toString('base64url');
        this.pendingLogins.set(flowId, {
          provider,
          username,
          accessToken,
          clientToken: returnedClientToken,
          metadata,
          choices,
          expiresAt: Date.now() + 5 * 60_000,
        });
        return { success: false, flowId, choices };
      }

      return { success: false, error: `La cuenta de ${config.name} no tiene un perfil de Minecraft disponible.` };
    } catch (error) {
      return { success: false, error: this.safeError(error, config.name) };
    }
  }

  public async selectProfile(flowId: string, profileId: string): Promise<AuthResult> {
    const cleanFlowId = sanitizeInput(flowId, 128);
    const pending = this.pendingLogins.get(cleanFlowId);
    if (!pending || pending.expiresAt < Date.now()) {
      this.pendingLogins.delete(cleanFlowId);
      return { success: false, error: 'La selección venció. Vuelve a iniciar sesión.' };
    }

    const selected = pending.choices.find((profile) => profile.id === profileId);
    if (!selected) return { success: false, error: 'El perfil seleccionado no pertenece a esta sesión.' };

    try {
      const config = PROVIDERS[pending.provider];
      const bound = await this.bindProfile(config, pending.accessToken, pending.clientToken, selected);
      const profile = await this.saveAuthenticatedProfile(
        pending.provider,
        pending.username,
        bound.accessToken || pending.accessToken,
        bound.clientToken || pending.clientToken,
        pending.metadata,
        this.normalizeProfile(bound.selectedProfile) || selected
      );
      this.pendingLogins.delete(cleanFlowId);
      return { success: true, profile };
    } catch (error) {
      return { success: false, error: this.safeError(error, PROVIDERS[pending.provider].name) };
    }
  }

  public async getProfile(account: AccountSummary): Promise<UserProfile | null> {
    const tokens = await this.readTokens(account.id);
    if (!tokens) return null;
    return {
      id: account.id,
      minecraftUuid: tokens.profileId,
      username: account.username,
      type: tokens.provider,
      authServer: account.authServer || PROVIDERS[tokens.provider].name,
      isTokenValid: true,
    };
  }

  public async getLaunchAuthConfig(account: AccountSummary, offlineMode: boolean) {
    const tokens = await this.readTokens(account.id);
    if (!tokens) throw new Error('No se encontraron credenciales seguras. Inicia sesión de nuevo con este servicio.');

    let activeTokens = tokens;
    if (!offlineMode) activeTokens = await this.validateOrRefresh(tokens);

    return {
      username: account.username,
      uuid: activeTokens.profileId,
      accessToken: activeTokens.accessToken,
      userType: 'mojang',
      ...(offlineMode ? { offlineMode: true } : {}),
      authlibInjector: {
        apiRoot: activeTokens.apiRoot,
        metadata: activeTokens.metadata,
      },
    };
  }

  public async hasCredentials(accountId: string): Promise<boolean> {
    return Boolean(await this.readTokens(accountId));
  }

  private async validateOrRefresh(tokens: YggdrasilTokens): Promise<YggdrasilTokens> {
    const config = PROVIDERS[tokens.provider];
    const validation = await this.postJson(`${config.authBaseUrl}validate`, {
      accessToken: tokens.accessToken,
      clientToken: tokens.clientToken,
    }, true);
    if (validation.ok) return tokens;

    const refreshed = await this.postJson(`${config.authBaseUrl}refresh`, {
      accessToken: tokens.accessToken,
      clientToken: tokens.clientToken,
      selectedProfile: { id: tokens.profileId, name: tokens.username },
      requestUser: true,
    });
    if (!refreshed.accessToken) {
      throw new Error(this.formatServerError(refreshed, config.name));
    }

    const updated: YggdrasilTokens = {
      ...tokens,
      accessToken: refreshed.accessToken,
      clientToken: refreshed.clientToken || tokens.clientToken,
      profileId: this.normalizeProfile(refreshed.selectedProfile)?.id || tokens.profileId,
      savedAt: Date.now(),
    };
    await saveCredential(`tokens_${this.createAccountId(tokens.provider, updated.profileId)}`, JSON.stringify(updated));
    return updated;
  }

  private async saveAuthenticatedProfile(
    provider: ExternalAuthProvider,
    loginName: string,
    accessToken: string,
    clientToken: string,
    metadata: Record<string, unknown>,
    profile: ExternalProfileChoice
  ): Promise<UserProfile> {
    const config = PROVIDERS[provider];
    const accountId = this.createAccountId(provider, profile.id);
    const tokens: YggdrasilTokens = {
      provider,
      apiRoot: config.apiRoot,
      authBaseUrl: config.authBaseUrl,
      username: profile.name,
      profileId: profile.id,
      accessToken,
      clientToken,
      metadata,
      savedAt: Date.now(),
    };
    await saveCredential(`tokens_${accountId}`, JSON.stringify(tokens));

    const accounts = this.settingsStore.get<AccountSummary[]>('accounts', []) || [];
    const account: AccountSummary = {
      id: accountId,
      username: profile.name,
      type: provider,
      authServer: config.name,
      isActive: true,
      lastUsed: new Date().toISOString(),
    };
    const next = accounts.filter((item) => item.id !== accountId);
    next.push(account);
    await this.settingsStore.set('accounts', next);
    await this.settingsStore.set('activeAccountId', accountId);
    await this.settingsStore.set('offlineLaunchMode', false);

    return {
      id: accountId,
      minecraftUuid: profile.id,
      username: profile.name,
      type: provider,
      authServer: config.name,
      isTokenValid: true,
    };
  }

  private async readTokens(accountId: string): Promise<YggdrasilTokens | null> {
    const raw = await getCredential(`tokens_${accountId}`);
    if (!raw) return null;
    try {
      const tokens = JSON.parse(raw) as YggdrasilTokens;
      if (
        (tokens.provider !== 'littleskin' && tokens.provider !== 'elyby') ||
        typeof tokens.accessToken !== 'string' ||
        !tokens.accessToken ||
        typeof tokens.clientToken !== 'string' ||
        !tokens.clientToken ||
        typeof tokens.profileId !== 'string' ||
        this.createAccountId(tokens.provider, tokens.profileId) !== accountId
      ) return null;
      return tokens;
    } catch {
      return null;
    }
  }

  private async fetchMetadata(apiRoot: string): Promise<Record<string, unknown>> {
    const response = await fetch(apiRoot, {
      headers: { Accept: 'application/json', 'User-Agent': 'NovaCraft-Launcher/1.0' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      redirect: 'follow',
    });
    const requestedHost = new URL(apiRoot).hostname;
    if (!response.url.startsWith('https://') || new URL(response.url).hostname !== requestedHost) {
      throw new Error('El servidor de autenticación intentó cambiar a un origen no autorizado.');
    }
    if (!response.ok) throw new Error(`No se pudo verificar el servicio (HTTP ${response.status}).`);
    const rawMetadata = await response.text();
    if (rawMetadata.length > MAX_RESPONSE_BYTES) throw new Error('Los metadatos del servicio de autenticación superan el límite permitido.');
    let metadata: Record<string, unknown>;
    try { metadata = JSON.parse(rawMetadata) as Record<string, unknown>; }
    catch { throw new Error('El servidor no devolvió JSON de metadatos válido.'); }
    if (!metadata || typeof metadata !== 'object' || !metadata.meta || typeof metadata.meta !== 'object') {
      throw new Error('El servidor no devolvió metadatos Yggdrasil válidos.');
    }
    return metadata;
  }

  private async postJson(url: string, body: Record<string, unknown>, allowErrorStatus = false): Promise<YggdrasilResponse & { ok?: boolean }> {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': 'NovaCraft-Launcher/1.0' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      redirect: 'error',
    });
    const text = await response.text();
    if (text.length > MAX_RESPONSE_BYTES) throw new Error('La respuesta del servicio de autenticación es demasiado grande.');
    let data: YggdrasilResponse = {};
    if (text.trim()) {
      try { data = JSON.parse(text) as YggdrasilResponse; }
      catch { throw new Error(`El servicio devolvió una respuesta no válida (HTTP ${response.status}).`); }
    }
    if (!response.ok) {
      if (allowErrorStatus) return { ...data, ok: false };
      throw new Error(this.formatServerError(data, 'servicio externo'));
    }
    return { ...data, ok: true };
  }

  private async bindProfile(
    config: ProviderConfig,
    accessToken: string,
    clientToken: string,
    profile: ExternalProfileChoice
  ): Promise<YggdrasilResponse> {
    return this.postJson(`${config.authBaseUrl}refresh`, {
      accessToken,
      clientToken,
      selectedProfile: { id: profile.id, name: profile.name },
      requestUser: true,
    });
  }

  private normalizeProfile(profile?: YggdrasilProfile): ExternalProfileChoice | null {
    if (!profile || typeof profile.id !== 'string' || typeof profile.name !== 'string') return null;
    const id = profile.id.replace(/-/g, '').toLowerCase();
    const name = sanitizeInput(profile.name, 16);
    if (!/^[0-9a-f]{32}$/.test(id) || !/^[A-Za-z0-9_]{1,16}$/.test(name)) return null;
    return { id, name };
  }

  private createAccountId(provider: ExternalAuthProvider, profileId: string): string {
    return `${provider}:${profileId.toLowerCase().replace(/-/g, '')}`;
  }

  private formatServerError(response: YggdrasilResponse, serviceName: string): string {
    const detail = sanitizeInput(response.errorMessage || response.error, 300);
    if (/two.factor|2fa|totp/i.test(detail)) {
      return `${serviceName} requiere verificación en dos pasos. Escribe tu código temporal y vuelve a intentar.`;
    }
    if (/invalid.credentials|invalid email or password|invalid username|invalid password/i.test(detail)) {
      return `Usuario o contraseña incorrectos para ${serviceName}.`;
    }
    return detail || `No se pudo autenticar con ${serviceName}. Revisa la conexión e inténtalo de nuevo.`;
  }

  private safeError(error: unknown, serviceName: string): string {
    const message = error instanceof Error ? error.message : String(error);
    // Never echo request bodies or credentials. Provider responses are reduced to bounded error text above.
    if (/fetch failed|network|timed out|timeout|abort/i.test(message)) {
      return `No se pudo conectar de forma segura con ${serviceName}. Comprueba Internet e inténtalo de nuevo.`;
    }
    return sanitizeInput(message, 350) || `Error de autenticación con ${serviceName}.`;
  }
}
