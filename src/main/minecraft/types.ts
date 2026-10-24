/**
 * NovaCraft Launcher - Core Minecraft Types & Interfaces
 * Production-ready TypeScript type definitions for Minecraft management.
 */

export type VersionType = 'release' | 'snapshot' | 'old_beta' | 'old_alpha';

export interface VersionManifestEntry {
  id: string;
  type: VersionType;
  url: string;
  time: string;
  releaseTime: string;
  sha1: string;
  complianceLevel: number;
}

export interface VersionManifestLatest {
  release: string;
  snapshot: string;
}

export interface VersionManifest {
  latest: VersionManifestLatest;
  versions: VersionManifestEntry[];
}

export interface InstalledVersion {
  id: string;
  type: string;
  releaseTime?: string;
  installedAt: string;
  hasClientJar: boolean;
  size?: number;
  path: string;
}

export interface DownloadArtifact {
  sha1: string;
  size: number;
  url: string;
  path?: string;
}

export interface AssetIndexMetadata {
  id: string;
  sha1: string;
  size: number;
  totalSize: number;
  url: string;
}

export interface LibraryRuleOS {
  name?: 'windows' | 'osx' | 'linux';
  version?: string;
  arch?: string;
}

export interface LibraryRule {
  action: 'allow' | 'disallow';
  os?: LibraryRuleOS;
  features?: Record<string, boolean>;
}

export interface LibraryDownloads {
  artifact?: DownloadArtifact;
  classifiers?: Record<string, DownloadArtifact>;
}

export interface LibraryExtract {
  exclude?: string[];
}

export interface Library {
  name: string;
  downloads?: LibraryDownloads;
  rules?: LibraryRule[];
  natives?: Record<string, string>;
  extract?: LibraryExtract;
  url?: string;
}

export interface ArgumentRule {
  rules: LibraryRule[];
  value: string | string[];
}

export type ArgumentItem = string | ArgumentRule;

export interface VersionArguments {
  game?: ArgumentItem[];
  jvm?: ArgumentItem[];
}

export interface JavaVersionInfo {
  component: string;
  majorVersion: number;
}

export interface VersionPackage {
  id: string;
  type: string;
  mainClass: string;
  assets: string;
  assetIndex: AssetIndexMetadata;
  downloads: {
    client: DownloadArtifact;
    client_mappings?: DownloadArtifact;
    server?: DownloadArtifact;
  };
  libraries: Library[];
  arguments?: VersionArguments;
  minecraftArguments?: string;
  javaVersion?: JavaVersionInfo;
  releaseTime: string;
  time: string;
  minimumLauncherVersion?: number;
  inheritsFrom?: string;
}

export interface AssetObject {
  hash: string;
  size: number;
}

export interface AssetIndex {
  objects: Record<string, AssetObject>;
  map_to_resources?: boolean;
  virtual?: boolean;
}

export type DownloadStatus = 'pending' | 'downloading' | 'paused' | 'completed' | 'failed' | 'cancelled';

export interface DownloadItem {
  id: string;
  url: string;
  destPath: string;
  sha1?: string;
  size?: number;
  status: DownloadStatus;
  progress: number;
  speed: number;
  bytesDownloaded?: number;
  error?: string;
}

export interface DownloadProgressPayload {
  id: string;
  status: DownloadStatus;
  progress: number;
  speed: number;
  eta: number;
  bytesDownloaded: number;
  totalBytes: number;
}

export interface VersionDownloadProgress {
  totalFiles: number;
  completedFiles: number;
  totalBytes: number;
  completedBytes: number;
  currentFile: string;
  speed: number;
  status: 'downloading' | 'verifying' | 'completed' | 'failed';
}

export interface VerificationResult {
  complete: boolean;
  missingFiles: string[];
  invalidFiles: string[];
  totalFiles: number;
  verifiedFiles: number;
}

export interface LaunchConfig {
  versionId: string;
  username: string;
  uuid: string;
  accessToken: string;
  javaPath: string;
  jvmArgs?: string[];
  gameDir?: string;
  resolution?: {
    width: number;
    height: number;
  };
  fullscreen?: boolean;
  instanceId?: string;
  userType?: string;
  offlineMode?: boolean;
  authlibInjector?: {
    apiRoot: string;
    metadata: Record<string, unknown>;
  };
  env?: Record<string, string>;
}

export interface LaunchProcess {
  pid?: number;
  instanceId?: string;
  versionId: string;
  startTime: number;
}

export interface JavaInstallation {
  path: string;
  version: string;
  majorVersion: number;
  arch: string;
  vendor: string;
  is64Bit: boolean;
}

export interface JavaValidationResult {
  valid: boolean;
  error?: string;
  installation?: JavaInstallation;
}

export type ModLoaderType = 'vanilla' | 'forge' | 'fabric' | 'quilt' | 'neoforge';

export interface Instance {
  id: string;
  name: string;
  versionId: string;
  /** Base Minecraft version for imported packs whose launch profile is a mod loader. */
  minecraftVersion?: string;
  /** Origin marker used for safe repair of legacy imported modpacks. */
  source?: string;
  javaPath?: string;
  jvmArgs?: string[];
  gameDir: string;
  modLoader?: ModLoaderType;
  modLoaderVersion?: string;
  mods: string[];
  createdAt: string;
  lastPlayed?: string;
  icon?: string;
  resolution?: {
    width: number;
    height: number;
  };
}

export interface CreateInstanceConfig {
  name: string;
  versionId: string;
  javaPath?: string;
  jvmArgs?: string[];
  modLoader?: ModLoaderType;
  modLoaderVersion?: string;
  icon?: string;
  resolution?: {
    width: number;
    height: number;
  };
}

export interface DeleteConfirmation {
  success: boolean;
  id: string;
  name: string;
  gameDir: string;
  message: string;
}

export interface AuthConfig {
  username: string;
  uuid: string;
  accessToken?: string;
  userType?: string;
  offlineMode?: boolean;
  authlibInjector?: {
    apiRoot: string;
    metadata: Record<string, unknown>;
  };
}
