import { contextBridge, ipcRenderer, IpcRendererEvent } from 'electron';
import {
  NovaCraftAPI,
  AuthResult,
  ExternalAuthResult,
  UserProfile,
  AccountSummary,
  OfflineProfile,
  OfflineProfileResult,
  VersionManifest,
  InstalledVersion,
  InstanceConfig,
  InstanceInfo,
  DownloadItem,
  DownloadProgress,
  JavaInstallation,
  JavaRuntimeProgress,
  GameExitInfo,
  ModInfo,
  ModpackRelease,
  ModpackSearchResult,
  ModpackSearchSort,
  ServerInfo,
  ServerPingResult,
  WorldInfo,
  SystemInfo,
  SkinLibraryEntry,
  SkinModel,
} from '../shared/types';

// Map of user callbacks to internal ipcRenderer listeners for cleanup support
type ProgressCallback = (progress: DownloadProgress) => void;
type InternalProgressListener = (event: IpcRendererEvent, progress: DownloadProgress) => void;
const progressCallbackMap = new WeakMap<ProgressCallback, InternalProgressListener>();

function cleanInvokeError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message
    .replace(/^Error invoking remote method '[^']+':\s*/i, '')
    .replace(/^Error:\s*/i, '')
    .trim();
}

/**
 * Concrete implementation of the NovaCraft Preload API exposed via contextBridge.
 * Strict isolation rules:
 * - Direct Node.js APIs or IPC objects are never exposed.
 * - All actions pass through validated IPC channels.
 */
export const api: NovaCraftAPI = {
  window: {
    minimize: async (): Promise<void> => {
      return ipcRenderer.invoke('window:minimize');
    },
    maximize: async (): Promise<void> => {
      return ipcRenderer.invoke('window:maximize');
    },
    close: async (): Promise<void> => {
      return ipcRenderer.invoke('window:close');
    },
    isMaximized: async (): Promise<boolean> => {
      return ipcRenderer.invoke('window:isMaximized');
    },
    onMaximizedChange: (callback: (isMaximized: boolean) => void): (() => void) => {
      const listener = (_event: IpcRendererEvent, state: boolean) => {
        callback(Boolean(state));
      };
      ipcRenderer.on('window:maximizedChange', listener);
      return () => {
        ipcRenderer.removeListener('window:maximizedChange', listener);
      };
    },
  },

  settings: {
    get: async <T = unknown>(key: string, defaultValue?: T): Promise<T> => {
      return ipcRenderer.invoke('settings:get', key, defaultValue);
    },
    set: async (key: string, value: unknown): Promise<void> => {
      return ipcRenderer.invoke('settings:set', key, value);
    },
    getAll: async (): Promise<Record<string, unknown>> => {
      return ipcRenderer.invoke('settings:getAll');
    },
    reset: async (): Promise<void> => {
      return ipcRenderer.invoke('settings:reset');
    },
  },

  auth: {
    login: async (): Promise<AuthResult> => {
      return ipcRenderer.invoke('auth:login');
    },
    loginExternal: async (provider, username, password, totp): Promise<ExternalAuthResult> => {
      return ipcRenderer.invoke('auth:loginExternal', provider, username, password, totp);
    },
    selectExternalProfile: async (flowId, profileId): Promise<AuthResult> => {
      return ipcRenderer.invoke('auth:selectExternalProfile', flowId, profileId);
    },
    logout: async (accountId?: string): Promise<void> => {
      return ipcRenderer.invoke('auth:logout', accountId);
    },
    getProfile: async (): Promise<UserProfile | null> => {
      return ipcRenderer.invoke('auth:getProfile');
    },
    refresh: async (refreshToken?: string): Promise<AuthResult> => {
      return ipcRenderer.invoke('auth:refresh', refreshToken);
    },
    getAccounts: async (): Promise<AccountSummary[]> => {
      return ipcRenderer.invoke('auth:getAccounts');
    },
    selectAccount: async (accountId: string): Promise<void> => {
      return ipcRenderer.invoke('auth:selectAccount', accountId);
    },
    setOfflineMode: async (enabled: boolean): Promise<void> => {
      return ipcRenderer.invoke('auth:setOfflineMode', enabled);
    },
    getOfflineMode: async (): Promise<boolean> => {
      return ipcRenderer.invoke('auth:getOfflineMode');
    },
  },

  offline: {
    create: async (username: string): Promise<OfflineProfileResult> => {
      return ipcRenderer.invoke('offline:create', username);
    },
    getAll: async (): Promise<OfflineProfile[]> => {
      return ipcRenderer.invoke('offline:getAll');
    },
    delete: async (id: string): Promise<boolean> => {
      return ipcRenderer.invoke('offline:delete', id);
    },
  },

  versions: {
    getManifest: async (forceRefresh?: boolean): Promise<VersionManifest> => {
      return ipcRenderer.invoke('versions:getManifest', forceRefresh);
    },
    getVersionInfo: async (id: string): Promise<unknown> => {
      return ipcRenderer.invoke('versions:getVersionInfo', id);
    },
    getInstalledVersions: async (): Promise<InstalledVersion[]> => {
      return ipcRenderer.invoke('versions:getInstalledVersions');
    },
    install: async (id: string) => {
      return ipcRenderer.invoke('versions:install', id);
    },
  },

  instances: {
    create: async (config: InstanceConfig): Promise<InstanceInfo> => {
      return ipcRenderer.invoke('instances:create', config);
    },
    getAll: async (): Promise<InstanceInfo[]> => {
      return ipcRenderer.invoke('instances:getAll');
    },
    get: async (id: string): Promise<InstanceInfo | null> => {
      return ipcRenderer.invoke('instances:get', id);
    },
    delete: async (id: string): Promise<boolean> => {
      return ipcRenderer.invoke('instances:delete', id);
    },
    update: async (id: string, config: Partial<InstanceConfig>): Promise<InstanceInfo> => {
      return ipcRenderer.invoke('instances:update', id, config);
    },
    launch: async (id: string): Promise<{ success: boolean; pid?: number; error?: string }> => {
      try {
        const processInfo = await ipcRenderer.invoke('instances:launch', id);
        return { success: true, pid: processInfo?.pid };
      } catch (error) {
        return { success: false, error: cleanInvokeError(error) };
      }
    },
    isGameRunning: async (): Promise<boolean> => ipcRenderer.invoke('instances:isGameRunning'),
    onGameStarted: (callback: () => void): (() => void) => {
      const listener = () => callback();
      ipcRenderer.on('game:started', listener);
      return () => ipcRenderer.removeListener('game:started', listener);
    },
    onGameExit: (callback: (exit: GameExitInfo) => void): (() => void) => {
      const listener = (_event: IpcRendererEvent, exit: GameExitInfo) => callback(exit);
      ipcRenderer.on('game:exited', listener);
      return () => ipcRenderer.removeListener('game:exited', listener);
    },
    duplicate: async (id: string): Promise<InstanceInfo> => {
      return ipcRenderer.invoke('instances:duplicate', id);
    },
    backup: async (id: string) => ipcRenderer.invoke('instances:backup', id),
    getBackups: async (id: string) => ipcRenderer.invoke('instances:getBackups', id),
    restoreBackup: async (id: string, backupPath: string) => ipcRenderer.invoke('instances:restoreBackup', id, backupPath),
  },

  downloads: {
    start: async (items: DownloadItem[]): Promise<{ started: boolean }> => {
      return ipcRenderer.invoke('downloads:start', items);
    },
    pause: async (id: string): Promise<void> => {
      return ipcRenderer.invoke('downloads:pause', id);
    },
    resume: async (id: string): Promise<void> => {
      return ipcRenderer.invoke('downloads:resume', id);
    },
    cancel: async (id: string): Promise<void> => {
      return ipcRenderer.invoke('downloads:cancel', id);
    },
    getQueue: async (): Promise<DownloadItem[]> => {
      return ipcRenderer.invoke('downloads:getQueue');
    },
    onProgress: (callback: ProgressCallback): (() => void) => {
      const listener: InternalProgressListener = (_event, progress) => {
        callback(progress);
      };
      progressCallbackMap.set(callback, listener);
      ipcRenderer.on('downloads:progress', listener);
      return () => {
        ipcRenderer.removeListener('downloads:progress', listener);
      };
    },
    removeProgressListener: (callback: ProgressCallback): void => {
      const listener = progressCallbackMap.get(callback);
      if (listener) {
        ipcRenderer.removeListener('downloads:progress', listener);
      }
    },
  },

  java: {
    detect: async (): Promise<JavaInstallation[]> => {
      return ipcRenderer.invoke('java:detect');
    },
    getInstalled: async (): Promise<JavaInstallation[]> => {
      return ipcRenderer.invoke('java:getInstalled');
    },
    setPath: async (path: string): Promise<void> => {
      return ipcRenderer.invoke('java:setPath', path);
    },
    validate: async (path: string): Promise<{ valid: boolean; version?: string; error?: string }> => {
      return ipcRenderer.invoke('java:validate', path);
    },
    onRuntimeProgress: (callback: (progress: JavaRuntimeProgress) => void): (() => void) => {
      const listener = (_event: IpcRendererEvent, progress: JavaRuntimeProgress) => callback(progress);
      ipcRenderer.on('java:runtimeProgress', listener);
      return () => ipcRenderer.removeListener('java:runtimeProgress', listener);
    },
  },

  mods: {
    installLoader: async (
      instanceId: string,
      loader: string,
      version: string
    ): Promise<{ success: boolean; error?: string }> => {
      return ipcRenderer.invoke('mods:installLoader', instanceId, loader, version);
    },
    getInstalled: async (instanceId: string): Promise<ModInfo[]> => {
      const result = await ipcRenderer.invoke('mods:getInstalled', instanceId);
      if (Array.isArray(result)) return result;
      if (result?.success && Array.isArray(result.data)) return result.data;
      throw new Error(result?.error || 'No se pudieron cargar los mods de esta instancia');
    },
    toggle: async (instanceId: string, modFile: string): Promise<boolean> => {
      const result = await ipcRenderer.invoke('mods:toggle', instanceId, modFile);
      if (typeof result === 'boolean') return result;
      if (result?.success) return true;
      throw new Error(result?.error || 'No se pudo cambiar el estado del mod');
    },
    delete: async (instanceId: string, modFile: string): Promise<boolean> => {
      const result = await ipcRenderer.invoke('mods:delete', instanceId, modFile);
      if (typeof result === 'boolean') return result;
      if (result?.success) return true;
      throw new Error(result?.error || 'No se pudo eliminar el mod');
    },
    backup: async (instanceId: string): Promise<{ success: boolean; backupPath?: string }> => {
      return ipcRenderer.invoke('mods:backup', instanceId);
    },
  },

  modpacks: {
    import: async (path: string): Promise<{ success: boolean; instanceId?: string; error?: string }> => {
      return ipcRenderer.invoke('modpacks:import', path);
    },
    importFromDialog: async (): Promise<{ success: boolean; instanceId?: string; error?: string; canceled?: boolean }> => {
      return ipcRenderer.invoke('modpacks:importDialog');
    },
    export: async (instanceId: string, path: string): Promise<{ success: boolean; exportPath?: string }> => {
      return ipcRenderer.invoke('modpacks:export', instanceId, path);
    },
    search: async (query: string, sort?: ModpackSearchSort, category?: string): Promise<ModpackSearchResult[]> => {
      return ipcRenderer.invoke('modpacks:search', query, sort, category);
    },
    getVersions: async (projectId: string): Promise<ModpackRelease[]> => {
      return ipcRenderer.invoke('modpacks:getVersions', projectId);
    },
    installFromModrinth: async (projectId: string, versionId?: string) => {
      return ipcRenderer.invoke('modpacks:installFromModrinth', projectId, versionId);
    },
  },

  servers: {
    add: async (server: Omit<ServerInfo, 'id'>): Promise<ServerInfo> => {
      return ipcRenderer.invoke('servers:add', server);
    },
    getAll: async (): Promise<ServerInfo[]> => {
      return ipcRenderer.invoke('servers:getAll');
    },
    delete: async (id: string): Promise<boolean> => {
      return ipcRenderer.invoke('servers:delete', id);
    },
    update: async (id: string, server: Partial<ServerInfo>): Promise<ServerInfo> => {
      return ipcRenderer.invoke('servers:update', id, server);
    },
    ping: async (address: string): Promise<ServerPingResult> => {
      return ipcRenderer.invoke('servers:ping', address);
    },
  },

  worlds: {
    getAll: async (instanceId: string): Promise<WorldInfo[]> => {
      return ipcRenderer.invoke('worlds:getAll', instanceId);
    },
    backup: async (
      instanceId: string,
      worldName: string
    ): Promise<{ success: boolean; backupPath?: string }> => {
      return ipcRenderer.invoke('worlds:backup', instanceId, worldName);
    },
    delete: async (instanceId: string, worldName: string): Promise<boolean> => {
      return ipcRenderer.invoke('worlds:delete', instanceId, worldName);
    },
    restore: async (instanceId: string, backupPath: string): Promise<boolean> => {
      return ipcRenderer.invoke('worlds:restore', instanceId, backupPath);
    },
  },

  skins: {
    getAll: async (): Promise<SkinLibraryEntry[]> => ipcRenderer.invoke('skins:getAll'),
    add: async (name: string, imageDataUrl: string, model: SkinModel): Promise<SkinLibraryEntry> =>
      ipcRenderer.invoke('skins:add', name, imageDataUrl, model),
    select: async (id: string): Promise<boolean> => ipcRenderer.invoke('skins:select', id),
    delete: async (id: string): Promise<boolean> => ipcRenderer.invoke('skins:delete', id),
  },

  system: {
    getInfo: async (): Promise<SystemInfo> => {
      return ipcRenderer.invoke('system:getInfo');
    },
    openFolder: async (path: string): Promise<void> => {
      return ipcRenderer.invoke('system:openFolder', path);
    },
    openExternal: async (url: string): Promise<void> => {
      return ipcRenderer.invoke('system:openExternal', url);
    },
    copyText: async (text: string): Promise<void> => ipcRenderer.invoke('system:copyText', text),
  },
};

// Expose safe API to the renderer process
contextBridge.exposeInMainWorld('api', api);

// Global declaration for TypeScript when used in renderer
declare global {
  interface Window {
    api: NovaCraftAPI;
  }
}
