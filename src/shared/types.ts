/**
 * NovaCraft Launcher - Shared Types
 * Type definitions shared between Main process, Preload script, and Renderer.
 */

// ==========================================
// Window & System Types
// ==========================================

export interface SystemInfo {
  platform: string;
  arch: string;
  osVersion: string;
  totalMemoryBytes: number;
  freeMemoryBytes: number;
  cpuModel: string;
  cpuCores: number;
  electronVersion: string;
  chromeVersion: string;
  nodeVersion: string;
}

// ==========================================
// Settings Types
// ==========================================

export type AppTheme = 'dark' | 'light' | 'system';
export type AppLanguage = 'es' | 'en';

export interface LauncherSettings {
  language: AppLanguage;
  theme: AppTheme;
  maxDownloads: number;
  defaultJvmArgs: string;
  minRam: string;
  maxRam: string;
  launcherName: string;
  azureClientId?: string;
  instancesPath?: string;
  javaPath?: string;
  closeOnLaunch?: boolean;
  minimizeOnLaunch?: boolean;
  animationsEnabled?: boolean;
  offlineProfiles?: OfflineProfile[];
  savedServers?: Array<ServerInfo & { port: number; favorite?: boolean }>;
  defaultServersSeedVersion?: number;
  activeAccountId?: string;
  [key: string]: unknown;
}

// ==========================================
// Authentication Types
// ==========================================

export type AuthProvider = 'microsoft' | 'offline' | 'littleskin' | 'elyby';
export type ExternalAuthProvider = Extract<AuthProvider, 'littleskin' | 'elyby'>;
export type AccountType = AuthProvider;

export interface UserProfile {
  id: string; // Minecraft UUID
  minecraftUuid?: string;
  username: string;
  type: AccountType;
  skinUrl?: string;
  capeUrl?: string;
  isTokenValid?: boolean;
  expiresAt?: number;
  authServer?: string;
}

export type SkinModel = 'default' | 'slim' | 'auto-detect';

export interface SkinLibraryEntry {
  id: string;
  name: string;
  model: SkinModel;
  createdAt: string;
  imageDataUrl: string;
  isPreviewSelected: boolean;
}

export interface AccountSummary {
  id: string;
  username: string;
  type: AccountType;
  skinUrl?: string;
  isActive: boolean;
  lastUsed: string;
  authServer?: string;
}

export interface AuthResult {
  success: boolean;
  profile?: UserProfile;
  error?: string;
  code?: string;
}

export interface StoredTokens {
  msAccessToken: string;
  msRefreshToken: string;
  mcAccessToken: string;
  expiresAt: number; // Unix timestamp in ms
}

export interface YggdrasilTokens {
  provider: ExternalAuthProvider;
  apiRoot: string;
  authBaseUrl: string;
  username: string;
  profileId: string;
  accessToken: string;
  clientToken: string;
  metadata: Record<string, unknown>;
  savedAt: number;
}

export interface ExternalProfileChoice {
  id: string;
  name: string;
}

export interface ExternalAuthResult {
  success: boolean;
  profile?: UserProfile;
  flowId?: string;
  choices?: ExternalProfileChoice[];
  error?: string;
}

// ==========================================
// Offline Profile Types
// ==========================================

export interface OfflineProfile {
  id: string; // UUID v3 format
  username: string;
  uuid: string;
  type: 'offline';
  createdAt: string;
  lastUsed: string;
}

export interface OfflineProfileResult {
  success: boolean;
  profile?: OfflineProfile;
  error?: string;
  code?: string;
}

// ==========================================
// Versions Types
// ==========================================

export type VersionType = 'release' | 'snapshot' | 'old_beta' | 'old_alpha';

export interface MinecraftVersionSummary {
  id: string;
  type: VersionType;
  url: string;
  time: string;
  releaseTime: string;
  sha1: string;
  complianceLevel: number;
}

export interface VersionManifest {
  latest: {
    release: string;
    snapshot: string;
  };
  versions: MinecraftVersionSummary[];
}

export interface InstalledVersion {
  id: string;
  type: VersionType;
  installedAt: string;
  loader?: 'vanilla' | 'forge' | 'fabric' | 'quilt' | 'neoforge';
  loaderVersion?: string;
  hasClientJar?: boolean;
  size?: number;
  path?: string;
}

export interface VersionInstallResult {
  success: boolean;
  error?: string;
}

// ==========================================
// Instance Types
// ==========================================

export interface InstanceConfig {
  id?: string;
  name: string;
  minecraftVersion: string;
  loaderType?: 'vanilla' | 'forge' | 'fabric' | 'quilt' | 'neoforge';
  loaderVersion?: string;
  icon?: string;
  minRam?: string;
  maxRam?: string;
  jvmArgs?: string;
  gameResolution?: {
    width: number;
    height: number;
    fullscreen: boolean;
  };
  serverAddress?: string;
}

export interface InstanceInfo extends InstanceConfig {
  id: string;
  path: string;
  createdAt: string;
  lastPlayed?: string;
  totalPlayTimeMinutes?: number;
  source?: string;
}

export interface InstanceBackupInfo {
  path: string;
  createdAt: string;
  items: string[];
}

// ==========================================
// Download Types
// ==========================================

export interface DownloadItem {
  id: string;
  url: string;
  destination: string;
  expectedSha1?: string;
  sizeBytes?: number;
  downloadedBytes?: number;
  status: 'queued' | 'downloading' | 'completed' | 'failed' | 'paused';
  error?: string;
}

export interface DownloadProgress {
  currentBytes: number;
  totalBytes: number;
  percentage: number;
  currentFile: string;
  filesCompleted: number;
  totalFiles: number;
  speedBytesPerSec: number;
}

// ==========================================
// Java Types
// ==========================================

export interface JavaInstallation {
  path: string;
  version: string;
  majorVersion: number;
  arch: string;
  isCompatible: boolean;
  vendor?: string;
}

export interface JavaRuntimeProgress {
  majorVersion: number;
  stage: 'downloading' | 'verifying' | 'installing';
  downloadedBytes?: number;
  totalBytes?: number;
}

export interface GameExitInfo {
  code: number | null;
  signal: string | null;
  instanceId?: string;
  versionId?: string;
}

// ==========================================
// Mod & Modpack Types
// ==========================================

export interface ModInfo {
  fileName: string;
  name: string;
  version: string;
  enabled: boolean;
  description?: string;
  authors?: string[];
  website?: string;
}

export interface ModpackSearchResult {
  id: string;
  name: string;
  summary: string;
  iconUrl?: string;
  author: string;
  downloads: number;
  categories: string[];
  followers?: number;
  dateModified?: string;
  versions?: string[];
  latestVersion?: string;
  environment?: string[];
}

export interface ModpackRelease {
  id: string;
  name: string;
  versionNumber: string;
  gameVersions: string[];
  loaders: string[];
  datePublished?: string;
  downloads: number;
}

export type ModpackSearchSort = 'downloads' | 'follows' | 'newest' | 'updated';

export interface ModpackInstallResult {
  success: boolean;
  instanceId?: string;
  error?: string;
}

// ==========================================
// Server & World Types
// ==========================================

export interface ServerInfo {
  id: string;
  name: string;
  address: string;
  icon?: string;
  pinned?: boolean;
}

export interface ServerPingResult {
  online: boolean;
  latencyMs?: number;
  version?: string;
  motd?: string;
  players?: {
    online: number;
    max: number;
  };
  icon?: string;
}

export interface WorldInfo {
  folderName: string;
  name: string;
  gameMode: string;
  lastPlayed: number;
  sizeBytes: number;
  iconPath?: string;
  isHardcore: boolean;
}

// ==========================================
// Preload API Interface
// ==========================================

export interface NovaCraftAPI {
  window: {
    minimize: () => Promise<void>;
    maximize: () => Promise<void>;
    close: () => Promise<void>;
    isMaximized: () => Promise<boolean>;
    onMaximizedChange: (callback: (isMaximized: boolean) => void) => () => void;
  };
  settings: {
    get: <T = unknown>(key: string, defaultValue?: T) => Promise<T>;
    set: (key: string, value: unknown) => Promise<void>;
    getAll: () => Promise<Record<string, unknown>>;
    reset: () => Promise<void>;
  };
  auth: {
    login: () => Promise<AuthResult>;
    loginExternal: (
      provider: ExternalAuthProvider,
      username: string,
      password: string,
      totp?: string
    ) => Promise<ExternalAuthResult>;
    selectExternalProfile: (flowId: string, profileId: string) => Promise<AuthResult>;
    logout: (accountId?: string) => Promise<void>;
    getProfile: () => Promise<UserProfile | null>;
    refresh: () => Promise<AuthResult>;
    getAccounts: () => Promise<AccountSummary[]>;
    selectAccount: (accountId: string) => Promise<void>;
    setOfflineMode: (enabled: boolean) => Promise<void>;
    getOfflineMode: () => Promise<boolean>;
  };
  offline: {
    create: (username: string) => Promise<OfflineProfileResult>;
    getAll: () => Promise<OfflineProfile[]>;
    delete: (id: string) => Promise<boolean>;
  };
  versions: {
    getManifest: (forceRefresh?: boolean) => Promise<VersionManifest>;
    getVersionInfo: (id: string) => Promise<unknown>;
    getInstalledVersions: () => Promise<InstalledVersion[]>;
    install: (id: string) => Promise<VersionInstallResult>;
  };
  instances: {
    create: (config: InstanceConfig) => Promise<InstanceInfo>;
    getAll: () => Promise<InstanceInfo[]>;
    get: (id: string) => Promise<InstanceInfo | null>;
    delete: (id: string) => Promise<boolean>;
    update: (id: string, config: Partial<InstanceConfig>) => Promise<InstanceInfo>;
    launch: (id: string) => Promise<{ success: boolean; pid?: number; error?: string }>;
    isGameRunning: () => Promise<boolean>;
    onGameStarted: (callback: () => void) => () => void;
    onGameExit: (callback: (exit: GameExitInfo) => void) => () => void;
    duplicate: (id: string) => Promise<InstanceInfo>;
    backup: (id: string) => Promise<{ success: boolean; backup?: InstanceBackupInfo; error?: string }>;
    getBackups: (id: string) => Promise<{ success: boolean; backups?: InstanceBackupInfo[]; error?: string }>;
    restoreBackup: (id: string, backupPath: string) => Promise<{ success: boolean; safetyBackupPath?: string; error?: string }>;
  };
  downloads: {
    start: (items: DownloadItem[]) => Promise<{ started: boolean }>;
    pause: (id: string) => Promise<void>;
    resume: (id: string) => Promise<void>;
    cancel: (id: string) => Promise<void>;
    getQueue: () => Promise<DownloadItem[]>;
    onProgress: (callback: (progress: DownloadProgress) => void) => () => void;
    removeProgressListener: (callback: (progress: DownloadProgress) => void) => void;
  };
  java: {
    detect: () => Promise<JavaInstallation[]>;
    getInstalled: () => Promise<JavaInstallation[]>;
    setPath: (path: string) => Promise<void>;
    validate: (path: string) => Promise<{ valid: boolean; version?: string; error?: string }>;
    onRuntimeProgress: (callback: (progress: JavaRuntimeProgress) => void) => () => void;
  };
  mods: {
    installLoader: (instanceId: string, loader: string, version: string) => Promise<{ success: boolean; error?: string }>;
    getInstalled: (instanceId: string) => Promise<ModInfo[]>;
    toggle: (instanceId: string, modFile: string) => Promise<boolean>;
    delete: (instanceId: string, modFile: string) => Promise<boolean>;
    backup: (instanceId: string) => Promise<{ success: boolean; backupPath?: string }>;
  };
  modpacks: {
    import: (path: string) => Promise<{ success: boolean; instanceId?: string; error?: string }>;
    importFromDialog: () => Promise<{ success: boolean; instanceId?: string; error?: string; canceled?: boolean }>;
    export: (instanceId: string, path: string) => Promise<{ success: boolean; exportPath?: string }>;
    search: (query: string, sort?: ModpackSearchSort, category?: string) => Promise<ModpackSearchResult[]>;
    getVersions: (projectId: string) => Promise<ModpackRelease[]>;
    installFromModrinth: (projectId: string, versionId?: string) => Promise<ModpackInstallResult>;
  };
  servers: {
    add: (server: Omit<ServerInfo, 'id'>) => Promise<ServerInfo>;
    getAll: () => Promise<ServerInfo[]>;
    delete: (id: string) => Promise<boolean>;
    update: (id: string, server: Partial<ServerInfo>) => Promise<ServerInfo>;
    ping: (address: string) => Promise<ServerPingResult>;
  };
  worlds: {
    getAll: (instanceId: string) => Promise<WorldInfo[]>;
    backup: (instanceId: string, worldName: string) => Promise<{ success: boolean; backupPath?: string }>;
    delete: (instanceId: string, worldName: string) => Promise<boolean>;
    restore: (instanceId: string, backupPath: string) => Promise<boolean>;
  };
  skins: {
    getAll: () => Promise<SkinLibraryEntry[]>;
    add: (name: string, imageDataUrl: string, model: SkinModel) => Promise<SkinLibraryEntry>;
    select: (id: string) => Promise<boolean>;
    delete: (id: string) => Promise<boolean>;
  };
  system: {
    getInfo: () => Promise<SystemInfo>;
    openFolder: (path: string) => Promise<void>;
    openExternal: (url: string) => Promise<void>;
    copyText: (text: string) => Promise<void>;
  };
}
