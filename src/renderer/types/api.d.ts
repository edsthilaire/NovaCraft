import type {
  NovaCraftAPI,
  SystemInfo,
  LauncherSettings,
  UserProfile,
  AccountSummary,
  AuthResult,
  OfflineProfile,
  OfflineProfileResult,
  MinecraftVersionSummary,
  VersionManifest,
  InstalledVersion,
  InstanceConfig,
  InstanceInfo,
  InstanceBackupInfo,
  DownloadItem,
  DownloadProgress,
  JavaInstallation,
  ModInfo,
  ModpackSearchResult,
  ServerInfo,
  ServerPingResult,
  WorldInfo,
  SkinLibraryEntry,
  SkinModel,
  AppTheme,
  AppLanguage,
  AccountType,
  VersionType
} from '../../shared/types';

declare global {
  interface Window {
    api: NovaCraftAPI;
  }
}

export type {
  NovaCraftAPI,
  SystemInfo,
  LauncherSettings,
  UserProfile,
  AccountSummary,
  AuthResult,
  OfflineProfile,
  OfflineProfileResult,
  MinecraftVersionSummary,
  VersionManifest,
  InstalledVersion,
  InstanceConfig,
  InstanceInfo,
  InstanceBackupInfo,
  DownloadItem,
  DownloadProgress,
  JavaInstallation,
  ModInfo,
  ModpackSearchResult,
  ServerInfo,
  ServerPingResult,
  WorldInfo,
  SkinLibraryEntry,
  SkinModel,
  AppTheme,
  AppLanguage,
  AccountType,
  VersionType
};
