import { ipcMain, shell } from 'electron';
import crypto from 'crypto';
import http from 'http';
import { URL, URLSearchParams } from 'url';
import {
  AuthResult,
  ExternalAuthProvider,
  ExternalAuthResult,
  UserProfile,
  AccountSummary,
  OfflineProfile,
  StoredTokens,
} from '../../shared/types';
import { saveCredential, getCredential, deleteCredential } from '../storage/credentials';
import { getSettingsStore, SettingsStore } from '../storage/store';
import { sanitizeInput } from '../security/validator';
import type { AuthConfig } from '../minecraft/types';
import { YggdrasilAuth } from './yggdrasil';

// Endpoints for Microsoft & Minecraft OAuth Flow
const MS_AUTH_ENDPOINT = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize';
const MS_TOKEN_ENDPOINT = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token';
const XBL_AUTH_ENDPOINT = 'https://user.auth.xboxlive.com/user/authenticate';
const XSTS_AUTH_ENDPOINT = 'https://xsts.auth.xboxlive.com/xsts/authorize';
const MC_AUTH_ENDPOINT = 'https://api.minecraftservices.com/authentication/login_with_xbox';
const MC_STORE_ENDPOINT = 'https://api.minecraftservices.com/entitlements/mcstore';
const MC_PROFILE_ENDPOINT = 'https://api.minecraftservices.com/minecraft/profile';

const LOCAL_PORT = 25565;
const REDIRECT_URI = `http://localhost:${LOCAL_PORT}/callback`;
const OAUTH_SCOPE = 'XboxLive.signin offline_access';

interface XboxClaimResponse {
  IssueInstant?: string;
  NotAfter?: string;
  Token: string;
  DisplayClaims: {
    xui: Array<{
      uhs: string;
      xid?: string;
      gtg?: string;
    }>;
  };
}

interface MinecraftAuthResponse {
  username?: string;
  roles?: string[];
  access_token: string;
  token_type?: string;
  expires_in: number;
}

interface MinecraftProfileResponse {
  id: string;
  name: string;
  skins?: Array<{
    id: string;
    state: 'ACTIVE' | 'INACTIVE';
    url: string;
    variant: 'CLASSIC' | 'SLIM';
  }>;
  capes?: Array<{
    id: string;
    state: 'ACTIVE' | 'INACTIVE';
    url: string;
    alias?: string;
  }>;
}

export class MicrosoftAuth {
  private settingsStore: SettingsStore;
  private externalAuth: YggdrasilAuth;
  private pendingAuthServer: http.Server | null = null;

  constructor(settingsStore?: SettingsStore) {
    this.settingsStore = settingsStore || getSettingsStore();
    this.externalAuth = new YggdrasilAuth(this.settingsStore);
  }

  public loginExternal(
    provider: ExternalAuthProvider,
    username: string,
    password: string,
    totp?: string
  ): Promise<ExternalAuthResult> {
    return this.externalAuth.login(provider, username, password, totp);
  }

  public selectExternalProfile(flowId: string, profileId: string): Promise<AuthResult> {
    return this.externalAuth.selectProfile(flowId, profileId);
  }

  public async getOfflineMode(): Promise<boolean> {
    return this.settingsStore.get<boolean>('offlineLaunchMode', false) === true;
  }

  public async setOfflineMode(enabled: boolean): Promise<void> {
    if (!enabled) {
      await this.settingsStore.set('offlineLaunchMode', false);
      return;
    }

    const activeId = this.settingsStore.get<string>('activeAccountId');
    const accounts = this.settingsStore.get<AccountSummary[]>('accounts', []) || [];
    const account = accounts.find((item) => item.id === activeId);
    if (!account || account.type === 'offline') {
      throw new Error('El modo sin conexión solo funciona con una cuenta Microsoft, LittleSkin o Ely.by que ya inició sesión.');
    }

    const credential = await getCredential(`tokens_${account.id}`);
    if (!credential) throw new Error('Inicia sesión en línea con esta cuenta antes de activar el modo sin conexión.');
    if (account.type === 'microsoft') {
      try {
        const tokens = JSON.parse(credential) as StoredTokens;
        if (!tokens.mcAccessToken || !tokens.msRefreshToken || typeof tokens.expiresAt !== 'number' || tokens.expiresAt <= Date.now() + 60_000) {
          throw new Error('La sesión guardada venció. Conéctate a Internet e inicia sesión otra vez antes de usar el modo sin conexión.');
        }
      } catch (error) {
        if (error instanceof Error && error.message.includes('venció')) throw error;
        throw new Error('La sesión guardada no es válida. Inicia sesión en línea antes de usar el modo sin conexión.');
      }
    } else if (!await this.externalAuth.hasCredentials(account.id)) {
      throw new Error('No se encontró una sesión segura guardada para esta cuenta. Vuelve a iniciar sesión en línea.');
    }

    await this.settingsStore.set('offlineLaunchMode', true);
  }

  /**
   * Retrieves the configured Azure Client ID from the environment or persistent settings.
   */
  public getClientId(): string | null {
    const fromEnv = process.env.AZURE_CLIENT_ID;
    if (fromEnv && fromEnv.trim().length > 0) {
      return fromEnv.trim();
    }
    const fromSettings = this.settingsStore.get<string>('azureClientId');
    if (fromSettings && typeof fromSettings === 'string' && fromSettings.trim().length > 0) {
      return fromSettings.trim();
    }
    return null;
  }

  /**
   * Starts the OAuth 2.0 PKCE flow by opening the browser and awaiting callback on port 25565.
   */
  public async startAuth(): Promise<AuthResult> {
    const clientId = this.getClientId();
    if (!clientId) {
      return {
        success: false,
        error:
          'El ID de cliente de Azure no está configurado (AZURE_CLIENT_ID). ' +
          'Registra una aplicación en Microsoft Entra ID / Azure Portal con permisos XboxLive.signin ' +
          'y configúrala en el launcher o en las variables de entorno.',
        code: 'NO_CLIENT_ID',
      };
    }

    // Cancel any previous hung server
    if (this.pendingAuthServer) {
      try {
        this.pendingAuthServer.close();
      } catch {
        // Ignore close errors
      }
      this.pendingAuthServer = null;
    }

    // Generate PKCE code_verifier and code_challenge
    const codeVerifier = crypto.randomBytes(32).toString('base64url');
    const codeChallenge = crypto
      .createHash('sha256')
      .update(codeVerifier)
      .digest('base64url');
    const state = crypto.randomBytes(16).toString('hex');

    // Build authorization URL
    const authUrl = new URL(MS_AUTH_ENDPOINT);
    authUrl.searchParams.set('client_id', clientId);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('redirect_uri', REDIRECT_URI);
    authUrl.searchParams.set('scope', OAUTH_SCOPE);
    authUrl.searchParams.set('code_challenge', codeChallenge);
    authUrl.searchParams.set('code_challenge_method', 'S256');
    authUrl.searchParams.set('state', state);
    authUrl.searchParams.set('prompt', 'select_account');

    return new Promise<AuthResult>((resolve) => {
      let resolved = false;

      const finish = (result: AuthResult) => {
        if (!resolved) {
          resolved = true;
          if (this.pendingAuthServer) {
            try {
              this.pendingAuthServer.close();
            } catch {
              // Ignore
            }
            this.pendingAuthServer = null;
          }
          resolve(result);
        }
      };

      // 3-minute timeout for user action in the browser
      const timeoutId = setTimeout(() => {
        finish({
          success: false,
          error: 'Tiempo de espera de autenticación agotado (180 segundos).',
          code: 'AUTH_TIMEOUT',
        });
      }, 180000);

      const server = http.createServer(async (req, res) => {
        try {
          const reqUrl = new URL(req.url || '/', `http://localhost:${LOCAL_PORT}`);
          const pathname = reqUrl.pathname;

          if (pathname === '/callback' || pathname === '/') {
            const queryCode = reqUrl.searchParams.get('code');
            const queryState = reqUrl.searchParams.get('state');
            const queryError = reqUrl.searchParams.get('error');
            const queryErrorDesc = reqUrl.searchParams.get('error_description');

            if (queryError) {
              res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
              res.end(this.getHtmlResponse(false, `Error: ${queryErrorDesc || queryError}`));
              clearTimeout(timeoutId);
              finish({
                success: false,
                error: `Autenticación cancelada o rechazada: ${queryErrorDesc || queryError}`,
                code: 'AUTH_REJECTED',
              });
              return;
            }

            if (!queryCode) {
              res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
              res.end(this.getHtmlResponse(false, 'No se recibió ningún código de autorización.'));
              return;
            }

            if (queryState !== state) {
              res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8' });
              res.end(this.getHtmlResponse(false, 'Estado de sesión inválido (posible ataque CSRF).'));
              clearTimeout(timeoutId);
              finish({
                success: false,
                error: 'Discrepancia en el parámetro de estado de autenticación (CSRF protection).',
                code: 'STATE_MISMATCH',
              });
              return;
            }

            // Successfully received authorization code from Microsoft
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(
              this.getHtmlResponse(
                true,
                '¡Autenticación completada con éxito! Puedes cerrar esta ventana y regresar a NovaCraft Launcher.'
              )
            );
            clearTimeout(timeoutId);

            // Complete the token exchange chain
            const exchangeResult = await this.handleCallback(queryCode, codeVerifier);
            finish(exchangeResult);
          } else {
            res.writeHead(404, { 'Content-Type': 'text/plain' });
            res.end('Not Found');
          }
        } catch (serverErr: unknown) {
          const msg = serverErr instanceof Error ? serverErr.message : String(serverErr);
          clearTimeout(timeoutId);
          finish({
            success: false,
            error: `Error interno en el servidor local de autenticación: ${msg}`,
            code: 'INTERNAL_SERVER_ERROR',
          });
        }
      });

      server.on('error', (err: NodeJS.ErrnoException) => {
        clearTimeout(timeoutId);
        if (err.code === 'EADDRINUSE') {
          finish({
            success: false,
            error: `El puerto ${LOCAL_PORT} está actualmente en uso por otra aplicación. Por favor cierra aplicaciones que ocupen dicho puerto e inténtalo nuevamente.`,
            code: 'PORT_IN_USE',
          });
        } else {
          finish({
            success: false,
            error: `Error al iniciar servidor de autenticación: ${err.message}`,
            code: 'SERVER_BIND_ERROR',
          });
        }
      });

      this.pendingAuthServer = server;

      server.listen(LOCAL_PORT, 'localhost', async () => {
        try {
          await shell.openExternal(authUrl.toString());
        } catch (openErr: unknown) {
          clearTimeout(timeoutId);
          const msg = openErr instanceof Error ? openErr.message : String(openErr);
          finish({
            success: false,
            error: `No se pudo abrir el navegador del sistema: ${msg}`,
            code: 'BROWSER_OPEN_FAILED',
          });
        }
      });
    });
  }

  /**
   * Exchanges an authorization code and PKCE code_verifier for Minecraft session tokens.
   */
  public async handleCallback(code: string, codeVerifier: string): Promise<AuthResult> {
    const clientId = this.getClientId();
    if (!clientId) {
      return {
        success: false,
        error: 'ID de cliente de Azure no configurado.',
        code: 'NO_CLIENT_ID',
      };
    }

    try {
      // 1. Exchange auth code for Microsoft access and refresh tokens
      const msTokenParams = new URLSearchParams({
        client_id: clientId,
        code,
        code_verifier: codeVerifier,
        grant_type: 'authorization_code',
        redirect_uri: REDIRECT_URI,
      });

      const msTokenRes = await fetch(MS_TOKEN_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: msTokenParams.toString(),
      });

      const msTokenData = (await msTokenRes.json()) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        error?: string;
        error_description?: string;
      };

      if (!msTokenRes.ok || !msTokenData.access_token || !msTokenData.refresh_token) {
        return {
          success: false,
          error: `Error al intercambiar código con Microsoft: ${
            msTokenData.error_description || msTokenData.error || 'Respuesta inválida'
          }`,
          code: 'MS_TOKEN_FAILED',
        };
      }

      // 2. Perform Xbox Live -> XSTS -> Minecraft Token -> Profile flow
      return await this.authenticateWithXboxAndMinecraft(
        msTokenData.access_token,
        msTokenData.refresh_token,
        msTokenData.expires_in || 3600
      );
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      return {
        success: false,
        error: `Fallo durante el flujo de autenticación: ${msg}`,
        code: 'AUTH_FLOW_ERROR',
      };
    }
  }

  /**
   * Executes the full Xbox Live, XSTS, Minecraft Services, Entitlements and Profile chain.
   */
  private async authenticateWithXboxAndMinecraft(
    msAccessToken: string,
    msRefreshToken: string,
    _expiresInSeconds: number
  ): Promise<AuthResult> {
    try {
      // Step A: Authenticate with Xbox Live (user.auth.xboxlive.com)
      const xblRes = await fetch(XBL_AUTH_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          Properties: {
            AuthMethod: 'RPS',
            SiteName: 'user.auth.xboxlive.com',
            RpsTicket: `d=${msAccessToken}`,
          },
          RelyingParty: 'http://auth.xboxlive.com',
          TokenType: 'JWT',
        }),
      });

      if (!xblRes.ok) {
        return {
          success: false,
          error: 'Error al autenticar con Xbox Live. Código HTTP: ' + xblRes.status,
          code: 'XBL_AUTH_FAILED',
        };
      }

      const xblData = (await xblRes.json()) as XboxClaimResponse;
      const xblToken = xblData.Token;
      const uhs = xblData.DisplayClaims?.xui?.[0]?.uhs;

      if (!xblToken || !uhs) {
        return {
          success: false,
          error: 'Respuesta de Xbox Live no contenía el token o hash de usuario.',
          code: 'XBL_INVALID_RESPONSE',
        };
      }

      // Step B: Get XSTS Token for Minecraft Services
      const xstsRes = await fetch(XSTS_AUTH_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          Properties: {
            SandboxId: 'RETAIL',
            UserTokens: [xblToken],
          },
          RelyingParty: 'rp://api.minecraftservices.com/',
          TokenType: 'JWT',
        }),
      });

      if (!xstsRes.ok) {
        const errorData = (await xstsRes.json().catch(() => ({}))) as {
          XErr?: number;
          Message?: string;
        };
        const xerr = errorData.XErr;
        let errorMessage = 'Error al autorizar XSTS.';

        if (xerr === 2148916233) {
          errorMessage = 'La cuenta de Microsoft no posee un perfil de Xbox creado. Visita xbox.com para registrarlo.';
        } else if (xerr === 2148916235) {
          errorMessage = 'Xbox Live no está disponible en tu país o región.';
        } else if (xerr === 2148916236 || xerr === 2148916237) {
          errorMessage = 'La cuenta requiere verificación parental o de edad de un adulto.';
        } else if (xerr === 2148916238) {
          errorMessage = 'La cuenta pertenece a un menor y debe ser añadida a un grupo familiar de Microsoft.';
        }

        return {
          success: false,
          error: errorMessage,
          code: xerr ? `XSTS_ERROR_${xerr}` : 'XSTS_AUTH_FAILED',
        };
      }

      const xstsData = (await xstsRes.json()) as XboxClaimResponse;
      const xstsToken = xstsData.Token;

      // Step C: Authenticate with Minecraft Services
      const mcAuthRes = await fetch(MC_AUTH_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          identityToken: `XBL3.0 x=${uhs};${xstsToken}`,
        }),
      });

      if (!mcAuthRes.ok) {
        return {
          success: false,
          error: 'Error al obtener token de autenticación de Minecraft Services.',
          code: 'MC_AUTH_FAILED',
        };
      }

      const mcAuthData = (await mcAuthRes.json()) as MinecraftAuthResponse;
      const mcAccessToken = mcAuthData.access_token;
      const mcExpiresIn = mcAuthData.expires_in || 86400;

      // Step D: Verify Game Ownership (License check)
      const storeRes = await fetch(MC_STORE_ENDPOINT, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${mcAccessToken}`,
        },
      });

      if (!storeRes.ok) {
        return {
          success: false,
          error: 'Error al consultar licencias de Minecraft en la tienda.',
          code: 'STORE_CHECK_FAILED',
        };
      }

      const storeData = (await storeRes.json()) as { items?: Array<{ name: string }> };
      const hasMinecraft = storeData.items?.some(
        (item) => item.name === 'game_minecraft' || item.name === 'product_minecraft'
      );

      if (!hasMinecraft) {
        return {
          success: false,
          error:
            'Esta cuenta de Microsoft no posee una copia comprada de Minecraft Java Edition.',
          code: 'GAME_NOT_OWNED',
        };
      }

      // Step E: Fetch Minecraft Profile (UUID, Username, Skins)
      const profileRes = await fetch(MC_PROFILE_ENDPOINT, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${mcAccessToken}`,
        },
      });

      if (!profileRes.ok) {
        return {
          success: false,
          error: 'No se pudo obtener el perfil de Minecraft de la cuenta.',
          code: 'PROFILE_FETCH_FAILED',
        };
      }

      const profileData = (await profileRes.json()) as MinecraftProfileResponse;
      const activeSkin =
        profileData.skins?.find((s) => s.state === 'ACTIVE')?.url ||
        profileData.skins?.[0]?.url;
      const activeCape =
        profileData.capes?.find((c) => c.state === 'ACTIVE')?.url ||
        profileData.capes?.[0]?.url;

      const profile: UserProfile = {
        id: profileData.id,
        username: profileData.name,
        type: 'microsoft',
        skinUrl: activeSkin,
        capeUrl: activeCape,
        isTokenValid: true,
        expiresAt: Date.now() + mcExpiresIn * 1000,
      };

      // Securely store credentials
      const tokensPayload: StoredTokens = {
        msAccessToken,
        msRefreshToken,
        mcAccessToken,
        expiresAt: Date.now() + mcExpiresIn * 1000,
      };

      await saveCredential(`tokens_${profile.id}`, JSON.stringify(tokensPayload));

      // Update accounts directory in settings
      await this.saveAccountToDirectory(profile);

      return {
        success: true,
        profile,
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        success: false,
        error: `Error de red o procesamiento: ${msg}`,
        code: 'NETWORK_ERROR',
      };
    }
  }

  /**
   * Refreshes an expired access token using the stored refresh token.
   */
  public async refreshToken(explicitRefreshToken?: string): Promise<AuthResult> {
    const clientId = this.getClientId();
    if (!clientId) {
      return {
        success: false,
        error: 'ID de cliente de Azure no configurado.',
        code: 'NO_CLIENT_ID',
      };
    }

    try {
      let refreshTokenToUse = explicitRefreshToken;

      // If no explicit token provided, use the active account's stored refresh token
      if (!refreshTokenToUse) {
        const activeId = this.settingsStore.get<string>('activeAccountId');
        if (!activeId) {
          return {
            success: false,
            error: 'No hay ninguna cuenta activa para refrescar.',
            code: 'NO_ACTIVE_ACCOUNT',
          };
        }

        const credsRaw = await getCredential(`tokens_${activeId}`);
        if (!credsRaw) {
          return {
            success: false,
            error: 'Credenciales almacenadas no encontradas para la cuenta activa.',
            code: 'CREDENTIALS_NOT_FOUND',
          };
        }

        const tokens = JSON.parse(credsRaw) as StoredTokens;
        refreshTokenToUse = tokens.msRefreshToken;
      }

      if (!refreshTokenToUse) {
        return {
          success: false,
          error: 'Token de actualización no disponible.',
          code: 'NO_REFRESH_TOKEN',
        };
      }

      const params = new URLSearchParams({
        client_id: clientId,
        grant_type: 'refresh_token',
        refresh_token: refreshTokenToUse,
        scope: OAUTH_SCOPE,
      });

      const res = await fetch(MS_TOKEN_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString(),
      });

      const data = (await res.json()) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        error?: string;
        error_description?: string;
      };

      if (!res.ok || !data.access_token) {
        return {
          success: false,
          error: `Error al renovar token con Microsoft: ${data.error_description || data.error}`,
          code: 'REFRESH_FAILED',
        };
      }

      const newRefreshToken = data.refresh_token || refreshTokenToUse;
      return await this.authenticateWithXboxAndMinecraft(
        data.access_token,
        newRefreshToken,
        data.expires_in || 3600
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        success: false,
        error: `Fallo al renovar la sesión: ${msg}`,
        code: 'REFRESH_EXCEPTION',
      };
    }
  }

  /**
   * Logs out the current or specified Microsoft account, clearing stored secrets.
   */
  public async logout(accountId?: string): Promise<void> {
    const targetId = accountId || this.settingsStore.get<string>('activeAccountId');
    if (!targetId) {
      return;
    }

    await deleteCredential(`tokens_${targetId}`);

    // Remove or deactivate from account list
    const accounts = this.settingsStore.get<AccountSummary[]>('accounts', []) || [];
    const filtered = accounts.filter((acc) => acc.id !== targetId);
    await this.settingsStore.set('accounts', filtered);

    if (this.settingsStore.get<string>('activeAccountId') === targetId) {
      const nextAccount = filtered.length > 0 ? filtered[0].id : undefined;
      await this.settingsStore.set('activeAccountId', nextAccount || null);
      await this.settingsStore.set('offlineLaunchMode', false);
    }
  }

  /**
   * Returns the cached active Microsoft profile if valid.
   */
  public async getProfile(): Promise<UserProfile | null> {
    const activeId = this.settingsStore.get<string>('activeAccountId');
    if (!activeId) {
      return null;
    }

    const accounts = this.settingsStore.get<AccountSummary[]>('accounts', []) || [];
    const activeSummary = accounts.find((a) => a.id === activeId);
    if (!activeSummary || activeSummary.type !== 'microsoft') {
      const offlineProfiles = this.settingsStore.get<OfflineProfile[]>('offlineProfiles', []) || [];
      const offlineProfile = offlineProfiles.find((profile) => profile.id === activeId || profile.uuid === activeId);
      if (offlineProfile) {
        return {
          id: offlineProfile.id || offlineProfile.uuid,
          username: offlineProfile.username,
          type: 'offline',
          isTokenValid: false,
        };
      }
      if (activeSummary && (activeSummary.type === 'elyby' || activeSummary.type === 'littleskin')) {
        return this.externalAuth.getProfile(activeSummary);
      }
      return null;
    }

    const credsRaw = await getCredential(`tokens_${activeId}`);
    let isTokenValid = false;
    let expiresAt: number | undefined;

    if (credsRaw) {
      try {
        const tokens = JSON.parse(credsRaw) as StoredTokens;
        expiresAt = tokens.expiresAt;
        isTokenValid = tokens.expiresAt > Date.now();
      } catch {
        isTokenValid = false;
      }
    }

    return {
      id: activeSummary.id,
      username: activeSummary.username,
      type: 'microsoft',
      skinUrl: activeSummary.skinUrl,
      isTokenValid,
      expiresAt,
    };
  }

  /**
   * Lists all saved accounts (both Microsoft and offline) without revealing tokens.
   */
  public async getAccounts(): Promise<AccountSummary[]> {
    const activeId = this.settingsStore.get<string>('activeAccountId');
    const accounts = this.settingsStore.get<AccountSummary[]>('accounts', []) || [];

    return accounts.map((acc) => ({
      id: acc.id,
      username: acc.username,
      type: acc.type,
      skinUrl: acc.skinUrl,
      authServer: acc.authServer,
      isActive: acc.id === activeId,
      lastUsed: acc.lastUsed,
    }));
  }

  /**
   * Selects a saved Microsoft or local profile as the active launcher identity.
   */
  public async selectAccount(accountId: string): Promise<void> {
    const cleanId = sanitizeInput(accountId, 64);
    if (!cleanId) {
      throw new Error('El identificador de cuenta no es válido.');
    }

    const accounts = this.settingsStore.get<AccountSummary[]>('accounts', []) || [];
    const offlineProfiles = this.settingsStore.get<OfflineProfile[]>('offlineProfiles', []) || [];
    const exists = accounts.some((account) => account.id === cleanId) ||
      offlineProfiles.some((profile) => profile.id === cleanId || profile.uuid === cleanId);

    if (!exists) {
      throw new Error('La cuenta ya no existe. Actualiza la lista e inténtalo de nuevo.');
    }

    if (this.settingsStore.get<string>('activeAccountId') !== cleanId) {
      await this.settingsStore.set('offlineLaunchMode', false);
    }
    await this.settingsStore.set('activeAccountId', cleanId);
  }

  /**
   * Resolves the selected licensed Microsoft account to game credentials in the main process.
   * Secrets never cross IPC to the renderer. Local placeholder profiles cannot authenticate a game.
   */
  public async getLaunchAuthConfig(): Promise<AuthConfig> {
    let activeId = this.settingsStore.get<string>('activeAccountId');
    if (!activeId) {
      throw new Error('Selecciona e inicia sesión con una cuenta Microsoft antes de jugar.');
    }

    const accounts = this.settingsStore.get<AccountSummary[]>('accounts', []) || [];
    let activeAccount = accounts.find((account) => account.id === activeId);
    const offlineMode = await this.getOfflineMode();
    if (activeAccount?.type === 'elyby' || activeAccount?.type === 'littleskin') {
      return this.externalAuth.getLaunchAuthConfig(activeAccount, offlineMode);
    }
    if (!activeAccount || activeAccount.type !== 'microsoft') {
      const offlineProfiles = this.settingsStore.get<OfflineProfile[]>('offlineProfiles', []) || [];
      const offlineProfile = offlineProfiles.find((profile) => profile.id === activeId || profile.uuid === activeId);
      if (offlineProfile) {
        throw new Error(
          `“${offlineProfile.username}” es un perfil local sin autenticación. Inicia sesión con una cuenta Microsoft que tenga Minecraft Java para iniciar el juego.`
        );
      }
      throw new Error('La cuenta activa no existe. Selecciona una cuenta válida e inténtalo de nuevo.');
    }

    let credentialJson = await getCredential(`tokens_${activeId}`);
    if (!credentialJson) {
      throw new Error('No se encontraron credenciales seguras para esta cuenta. Vuelve a iniciar sesión con Microsoft.');
    }

    let tokens: StoredTokens;
    try {
      tokens = JSON.parse(credentialJson) as StoredTokens;
    } catch {
      throw new Error('Las credenciales guardadas no se pudieron leer. Vuelve a iniciar sesión con Microsoft.');
    }

    if (!tokens.mcAccessToken || !tokens.msRefreshToken || typeof tokens.expiresAt !== 'number') {
      throw new Error('La sesión de Microsoft está incompleta. Cierra sesión y vuelve a iniciar sesión.');
    }

    // Refresh before expiry to avoid launching Minecraft with a token that expires mid-startup.
    if (offlineMode && tokens.expiresAt <= Date.now() + 60_000) {
      throw new Error('La sesión de Microsoft guardada venció o está por vencer. Conéctate a Internet para renovarla antes de jugar sin conexión.');
    }

    if (!offlineMode && tokens.expiresAt <= Date.now() + 30_000) {
      const refreshed = await this.refreshToken(tokens.msRefreshToken);
      if (!refreshed.success || !refreshed.profile) {
        throw new Error(refreshed.error || 'No se pudo renovar la sesión de Microsoft. Vuelve a iniciar sesión.');
      }

      activeId = refreshed.profile.id;
      activeAccount = accounts.find((account) => account.id === activeId) || {
        id: refreshed.profile.id,
        username: refreshed.profile.username,
        type: 'microsoft',
        isActive: true,
        lastUsed: new Date().toISOString(),
      };
      credentialJson = await getCredential(`tokens_${activeId}`);
      if (!credentialJson) {
        throw new Error('La sesión se renovó, pero no se pudieron recuperar las credenciales nuevas.');
      }
      try {
        tokens = JSON.parse(credentialJson) as StoredTokens;
      } catch {
        throw new Error('Las credenciales renovadas no se pudieron leer. Vuelve a iniciar sesión con Microsoft.');
      }
    }

    if (!tokens.mcAccessToken || tokens.expiresAt <= Date.now()) {
      throw new Error('La sesión de Minecraft venció. Conéctate a Internet e inicia sesión otra vez.');
    }

    return {
      username: activeAccount.username,
      uuid: activeId,
      accessToken: tokens.mcAccessToken,
      userType: 'msa',
      ...(offlineMode ? { offlineMode: true } : {}),
    };
  }

  /**
   * Stores an account summary in the persistent accounts directory.
   */
  private async saveAccountToDirectory(profile: UserProfile): Promise<void> {
    const accounts = this.settingsStore.get<AccountSummary[]>('accounts', []) || [];
    const existingIndex = accounts.findIndex((a) => a.id === profile.id);

    const summary: AccountSummary = {
      id: profile.id,
      username: profile.username,
      type: 'microsoft',
      skinUrl: profile.skinUrl,
      isActive: true,
      lastUsed: new Date().toISOString(),
    };

    if (existingIndex >= 0) {
      accounts[existingIndex] = summary;
    } else {
      accounts.push(summary);
    }

    await this.settingsStore.set('accounts', accounts);
    await this.settingsStore.set('activeAccountId', profile.id);
    await this.settingsStore.set('offlineLaunchMode', false);
  }

  /**
   * Helper to format an HTML status response for the OAuth browser callback page.
   */
  private getHtmlResponse(isSuccess: boolean, message: string): string {
    const title = isSuccess ? 'Inicio de Sesión Exitoso' : 'Error de Autenticación';
    const accentColor = isSuccess ? '#4ade80' : '#f87171';
    const badge = isSuccess ? '✓' : '✗';

    return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <title>NovaCraft Launcher - ${title}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      background: #0f172a;
      color: #f8fafc;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      margin: 0;
      padding: 20px;
    }
    .card {
      background: #1e293b;
      border: 1px solid #334155;
      border-radius: 16px;
      padding: 40px 32px;
      text-align: center;
      max-width: 460px;
      box-shadow: 0 20px 40px rgba(0, 0, 0, 0.5);
    }
    .icon {
      font-size: 48px;
      color: ${accentColor};
      margin-bottom: 16px;
      display: inline-block;
    }
    h1 {
      font-size: 22px;
      margin: 0 0 12px;
      color: #f1f5f9;
    }
    p {
      color: #94a3b8;
      font-size: 15px;
      line-height: 1.6;
      margin: 0;
    }
    .footer {
      margin-top: 24px;
      font-size: 13px;
      color: #64748b;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">${badge}</div>
    <h1>${title}</h1>
    <p>${sanitizeInput(message, 300)}</p>
    <div class="footer">NovaCraft Launcher &bull; Minecraft Java Edition</div>
  </div>
</body>
</html>`;
  }
}

// Singleton MicrosoftAuth instance
let authInstance: MicrosoftAuth | null = null;

export function getMicrosoftAuth(): MicrosoftAuth {
  if (!authInstance) {
    authInstance = new MicrosoftAuth();
  }
  return authInstance;
}

/**
 * Registers all IPC handlers for Microsoft authentication.
 */
export function registerAuthIpc(auth?: MicrosoftAuth): void {
  const targetAuth = auth || getMicrosoftAuth();

  ipcMain.handle('auth:login', async () => {
    return targetAuth.startAuth();
  });

  ipcMain.handle('auth:loginExternal', async (_event, provider: ExternalAuthProvider, username: string, password: string, totp?: string) => {
    return targetAuth.loginExternal(provider, username, password, totp);
  });

  ipcMain.handle('auth:selectExternalProfile', async (_event, flowId: string, profileId: string) => {
    return targetAuth.selectExternalProfile(flowId, profileId);
  });

  ipcMain.handle('auth:logout', async (_event, accountId?: string) => {
    await targetAuth.logout(accountId);
    return true;
  });

  ipcMain.handle('auth:getProfile', async () => {
    return targetAuth.getProfile();
  });

  ipcMain.handle('auth:refresh', async (_event, refreshToken?: string) => {
    return targetAuth.refreshToken(refreshToken);
  });

  ipcMain.handle('auth:getAccounts', async () => {
    return targetAuth.getAccounts();
  });

  ipcMain.handle('auth:selectAccount', async (_event, accountId: string) => {
    await targetAuth.selectAccount(accountId);
    return true;
  });

  ipcMain.handle('auth:setOfflineMode', async (_event, enabled: boolean) => {
    await targetAuth.setOfflineMode(enabled === true);
    return true;
  });

  ipcMain.handle('auth:getOfflineMode', async () => targetAuth.getOfflineMode());
}
