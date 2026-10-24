/**
 * NovaCraft Launcher - Core Minecraft Module Entry Point
 * Exports all modules and provides a single method to register all Electron IPC handlers.
 */

export * from './types';
export * from './paths';
export * from './manifest';
export * from './assets';
export * from './launcher';
export * from '../downloads/manager';
export * from '../java/detector';
export * from '../instances/manager';

import { registerManifestIpc } from './manifest';
import { registerLauncherIpc } from './launcher';
import { registerDownloadsIpc } from '../downloads/manager';
import { registerJavaIpc } from '../java/detector';
import { registerInstancesIpc } from '../instances/manager';
import { downloadVersion } from './assets';
import { ipcMain } from 'electron';
import type { AuthConfig } from './types';

/**
 * Registers all core Minecraft management IPC handlers with Electron's ipcMain.
 */
export function registerAllMinecraftIpc(resolveAuthConfig?: () => Promise<AuthConfig>): void {
  registerManifestIpc();
  registerLauncherIpc();
  registerDownloadsIpc();
  registerJavaIpc();
  registerInstancesIpc(undefined, resolveAuthConfig);
  ipcMain.handle('versions:install', async (_event, versionId: string) => {
    try {
      if (!versionId || typeof versionId !== 'string') {
        throw new Error('Versión inválida');
      }
      await downloadVersion(versionId);
      return { success: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'No se pudo instalar la versión';
      console.error(`[IPC versions:install] Error instalando ${versionId}:`, error);
      return { success: false, error: message };
    }
  });
  console.log('[NovaCraft] Todos los controladores IPC de Minecraft han sido registrados exitosamente.');
}
