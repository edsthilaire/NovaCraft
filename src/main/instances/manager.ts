/**
 * NovaCraft Launcher - Instance Manager
 * Manages isolated Minecraft instances, directories, metadata persistence,
 * mod directories, cloning/duplication, and launching instances with Java resolution.
 */

import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { ipcMain } from 'electron';
import {
  Instance,
  CreateInstanceConfig,
  DeleteConfirmation,
  LaunchProcess,
  AuthConfig,
  LaunchConfig,
} from '../minecraft/types';
import {
  getInstancesDir,
  getInstancesMetadataPath,
  ensureDir,
  getVersionsDir,
} from '../minecraft/paths';
import { launcher } from '../minecraft/launcher';
import { getVersionInfo } from '../minecraft/manifest';
import { downloadVersion } from '../minecraft/assets';
import {
  detectJava,
  getRecommendedJava,
  getSavedJavaPath,
  validateJava,
} from '../java/detector';
import { ensureJavaRuntime, JavaRuntimeProgressCallback } from '../java/runtime-manager';
import type { VersionPackage } from '../minecraft/types';
import { createInstanceBackup, listInstanceBackups, restoreInstanceBackup } from './profile-backups';

async function getRequiredJavaMajor(
  versionId: string,
  visited = new Set<string>(),
  offlineMode = false
): Promise<number> {
  if (!versionId || visited.has(versionId)) return getRecommendedJava(versionId);
  visited.add(versionId);

  try {
    const version = offlineMode ? await readCachedVersionInfo(versionId) : await getVersionInfo(versionId);
    if (Number.isInteger(version.javaVersion?.majorVersion) && version.javaVersion!.majorVersion > 0) {
      return version.javaVersion!.majorVersion;
    }
    if (version.inheritsFrom) return getRequiredJavaMajor(version.inheritsFrom, visited, offlineMode);
  } catch (error) {
    if (offlineMode) {
      throw new Error(
        `Faltan los metadatos locales de Java para ${versionId}. Conéctate una vez y prepara esta instancia antes de jugar sin conexión.`
      );
    }
    console.warn(`[InstanceManager] No se pudo leer el requisito Java de ${versionId}; usaré la recomendación conocida.`, error);
  }

  return getRecommendedJava(versionId);
}

async function readCachedVersionInfo(versionId: string): Promise<VersionPackage> {
  if (path.basename(versionId) !== versionId) {
    throw new Error('Identificador de versión inválido.');
  }
  const jsonPath = path.join(getVersionsDir(), versionId, `${versionId}.json`);
  const content = await fs.promises.readFile(jsonPath, 'utf8');
  const version = JSON.parse(content) as VersionPackage;
  if (!version || version.id !== versionId) {
    throw new Error(`Metadatos locales inválidos para ${versionId}.`);
  }
  return version;
}

export class InstanceManager {
  private instancesCache: Instance[] | null = null;

  /**
   * Returns path to the isolated .minecraft directory for an instance.
   */
  public getInstanceDir(id: string): string {
    return path.join(getInstancesDir(), id, '.minecraft');
  }

  /**
   * Loads all instances from userData/instances.json with caching.
   */
  private async loadInstances(): Promise<Instance[]> {
    const metaPath = getInstancesMetadataPath();
    if (!fs.existsSync(metaPath)) {
      this.instancesCache = [];
      return [];
    }

    try {
      const raw = await fs.promises.readFile(metaPath, 'utf-8');
      const data = JSON.parse(raw);
      this.instancesCache = Array.isArray(data) ? data : [];
      return this.instancesCache;
    } catch (err) {
      console.error('[InstanceManager] Error al cargar instancias desde archivo JSON:', err);
      this.instancesCache = [];
      return [];
    }
  }

  /**
   * Persists all instances to userData/instances.json atomically.
   */
  private async saveInstances(instances: Instance[]): Promise<void> {
    const metaPath = getInstancesMetadataPath();
    await ensureDir(path.dirname(metaPath));

    const tempPath = `${metaPath}.tmp_${Date.now()}`;
    await fs.promises.writeFile(tempPath, JSON.stringify(instances, null, 2), 'utf-8');

    if (fs.existsSync(metaPath)) {
      await fs.promises.unlink(metaPath).catch(() => {});
    }
    await fs.promises.rename(tempPath, metaPath);
    this.instancesCache = instances;
  }

  /** Registers a fully prepared imported pack and keeps the in-memory list coherent. */
  public async registerImported(instance: Instance): Promise<void> {
    if (!instance.id || !instance.name || !instance.gameDir || !instance.versionId) {
      throw new Error('Los datos de la instancia importada están incompletos.');
    }
    const instances = await this.loadInstances();
    const index = instances.findIndex((existing) => existing.id === instance.id);
    if (index >= 0) instances[index] = instance;
    else instances.push(instance);
    await this.saveInstances(instances);
  }

  /**
   * Scans an instance's mods directory and returns list of installed mod file names.
   */
  private async scanMods(gameDir: string): Promise<string[]> {
    const modsDir = path.join(gameDir, 'mods');
    if (!fs.existsSync(modsDir)) {
      return [];
    }

    try {
      const files = await fs.promises.readdir(modsDir);
      return files.filter((f) => f.toLowerCase().endsWith('.jar'));
    } catch {
      return [];
    }
  }

  /**
   * Creates a new isolated Minecraft instance.
   */
  public async create(config: CreateInstanceConfig): Promise<Instance> {
    if (!config.name || !config.name.trim()) {
      throw new Error('El nombre de la instancia es obligatorio');
    }
    if (!config.versionId || !config.versionId.trim()) {
      throw new Error('La versión de Minecraft es obligatoria');
    }

    const id = crypto.randomUUID();
    const gameDir = this.getInstanceDir(id);

    // Create isolated directory structure
    await ensureDir(gameDir);
    await ensureDir(path.join(gameDir, 'mods'));
    await ensureDir(path.join(gameDir, 'resourcepacks'));
    await ensureDir(path.join(gameDir, 'shaderpacks'));
    await ensureDir(path.join(gameDir, 'saves'));
    await ensureDir(path.join(gameDir, 'screenshots'));
    await ensureDir(path.join(gameDir, 'config'));

    const instances = await this.loadInstances();

    const newInstance: Instance = {
      id,
      name: config.name.trim(),
      versionId: config.versionId.trim(),
      javaPath: config.javaPath?.trim() || undefined,
      jvmArgs: config.jvmArgs || undefined,
      gameDir,
      modLoader: config.modLoader || 'vanilla',
      modLoaderVersion: config.modLoaderVersion?.trim() || undefined,
      mods: [],
      createdAt: new Date().toISOString(),
      icon: config.icon || undefined,
      resolution: config.resolution || undefined,
    };

    instances.push(newInstance);
    await this.saveInstances(instances);

    console.log(`[InstanceManager] Instancia creada con éxito: ${newInstance.name} (${id})`);
    return newInstance;
  }

  /**
   * Returns all registered instances, updating their mods list.
   */
  public async getAll(): Promise<Instance[]> {
    const instances = await this.loadInstances();

    // Refresh mods for each instance
    for (const inst of instances) {
      inst.mods = await this.scanMods(inst.gameDir);
    }

    return instances;
  }

  /**
   * Retrieves single instance details by ID.
   */
  public async get(id: string): Promise<Instance | null> {
    const instances = await this.getAll();
    const found = instances.find((inst) => inst.id === id);
    if (!found) return null;

    found.mods = await this.scanMods(found.gameDir);
    return found;
  }

  public async createBackup(id: string) {
    if (launcher.isGameRunning()) throw new Error('Cierra Minecraft antes de crear una copia de seguridad.');
    const instance = await this.get(id);
    if (!instance) throw new Error(`Instancia con identificador "${id}" no encontrada`);
    return createInstanceBackup(instance);
  }

  public async getBackups(id: string) {
    const instance = await this.get(id);
    if (!instance) throw new Error(`Instancia con identificador "${id}" no encontrada`);
    return listInstanceBackups(instance);
  }

  public async restoreBackup(id: string, backupPath: string) {
    if (launcher.isGameRunning()) throw new Error('Cierra Minecraft antes de restaurar una copia de seguridad.');
    const instance = await this.get(id);
    if (!instance) throw new Error(`Instancia con identificador "${id}" no encontrada`);
    return restoreInstanceBackup(instance, backupPath);
  }

  /**
   * Updates an instance's settings.
   */
  public async update(id: string, updates: Partial<Instance>): Promise<Instance> {
    const instances = await this.loadInstances();
    const index = instances.findIndex((inst) => inst.id === id);

    if (index === -1) {
      throw new Error(`Instancia con identificador "${id}" no encontrada`);
    }

    const current = instances[index];

    // Validate javaPath if provided
    if (updates.javaPath) {
      const validation = await validateJava(updates.javaPath);
      if (!validation.valid) {
        throw new Error(`La ruta de Java especificada no es válida: ${validation.error}`);
      }
    }

    const updatedInstance: Instance = {
      ...current,
      name: updates.name ? updates.name.trim() : current.name,
      versionId: updates.versionId ? updates.versionId.trim() : current.versionId,
      javaPath: updates.javaPath !== undefined ? updates.javaPath : current.javaPath,
      jvmArgs: updates.jvmArgs !== undefined ? updates.jvmArgs : current.jvmArgs,
      modLoader: updates.modLoader !== undefined ? updates.modLoader : current.modLoader,
      modLoaderVersion:
        updates.modLoaderVersion !== undefined ? updates.modLoaderVersion : current.modLoaderVersion,
      icon: updates.icon !== undefined ? updates.icon : current.icon,
      resolution: updates.resolution !== undefined ? updates.resolution : current.resolution,
    };

    updatedInstance.mods = await this.scanMods(updatedInstance.gameDir);
    instances[index] = updatedInstance;

    await this.saveInstances(instances);
    console.log(`[InstanceManager] Instancia actualizada: ${updatedInstance.name} (${id})`);
    return updatedInstance;
  }

  /**
   * Deletes an instance, removes its folder and metadata, and returns confirmation details.
   */
  public async delete(id: string): Promise<DeleteConfirmation> {
    const instances = await this.loadInstances();
    const index = instances.findIndex((inst) => inst.id === id);

    if (index === -1) {
      throw new Error(`Instancia con identificador "${id}" no encontrada`);
    }

    const instanceToDelete = instances[index];
    const instanceParentDir = path.dirname(instanceToDelete.gameDir);

    // Remove from metadata
    instances.splice(index, 1);
    await this.saveInstances(instances);

    // Delete directory structure
    try {
      if (fs.existsSync(instanceParentDir)) {
        await fs.promises.rm(instanceParentDir, { recursive: true, force: true });
      }
    } catch (err) {
      console.warn(`[InstanceManager] Advertencia al eliminar directorio de instancia:`, err);
    }

    console.log(
      `[InstanceManager] Instancia eliminada: ${instanceToDelete.name} (${instanceToDelete.id})`
    );

    return {
      success: true,
      id: instanceToDelete.id,
      name: instanceToDelete.name,
      gameDir: instanceToDelete.gameDir,
      message: `La instancia "${instanceToDelete.name}" fue eliminada correctamente.`,
    };
  }

  /**
   * Deep copies an instance including isolated saves, configs, mods, and resources.
   */
  public async duplicate(id: string, newName?: string): Promise<Instance> {
    const source = await this.get(id);
    if (!source) {
      throw new Error(`Instancia origen con identificador "${id}" no encontrada`);
    }

    const newId = crypto.randomUUID();
    const targetGameDir = this.getInstanceDir(newId);
    await ensureDir(targetGameDir);

    // Deep copy directory
    if (fs.existsSync(source.gameDir)) {
      try {
        await fs.promises.cp(source.gameDir, targetGameDir, {
          recursive: true,
          errorOnExist: false,
        });
      } catch (cpErr) {
        console.warn(`[InstanceManager] Copia recursiva:`, cpErr);
      }
    }

    const duplicateInstance: Instance = {
      id: newId,
      name: newName ? newName.trim() : `${source.name} (Copia)`,
      versionId: source.versionId,
      javaPath: source.javaPath,
      jvmArgs: source.jvmArgs ? [...source.jvmArgs] : undefined,
      gameDir: targetGameDir,
      modLoader: source.modLoader,
      modLoaderVersion: source.modLoaderVersion,
      mods: await this.scanMods(targetGameDir),
      createdAt: new Date().toISOString(),
      icon: source.icon,
      resolution: source.resolution ? { ...source.resolution } : undefined,
    };

    const instances = await this.loadInstances();
    instances.push(duplicateInstance);
    await this.saveInstances(instances);

    console.log(
      `[InstanceManager] Instancia duplicada: ${duplicateInstance.name} (${newId}) desde ${source.name}`
    );

    return duplicateInstance;
  }

  /**
   * Resolves appropriate Java path for an instance.
   */
  public async resolveJavaForInstance(
    instance: Instance,
    onRuntimeProgress?: JavaRuntimeProgressCallback,
    offlineMode = false
  ): Promise<string> {
    const requiredMajor = await getRequiredJavaMajor(instance.versionId, new Set<string>(), offlineMode);
    const compatible = (java: { majorVersion: number; is64Bit: boolean }) =>
      java.is64Bit && java.majorVersion >= requiredMajor;

    // Honor instance/global selections only when they can run this exact game version.
    for (const candidatePath of [instance.javaPath, await getSavedJavaPath()]) {
      if (!candidatePath) continue;
      const validation = await validateJava(candidatePath);
      if (validation.valid && validation.installation && compatible(validation.installation)) {
        return candidatePath;
      }
    }

    const installed = (await detectJava()).filter((java) => java.is64Bit);
    const exactMatch = installed.find((java) => java.majorVersion === requiredMajor);
    if (exactMatch) return exactMatch.path;

    // Newer Java releases are usually suitable for modern Minecraft, but never
    // fall back to an older runtime than the version metadata requires.
    if (requiredMajor >= 17) {
      const newerMatch = installed
        .filter((java) => compatible(java))
        .sort((a, b) => a.majorVersion - b.majorVersion)[0];
      if (newerMatch) return newerMatch.path;
    }

    if (offlineMode) {
      throw new Error(
        `No se encontró Java ${requiredMajor} o posterior instalado. Conéctate a Internet y prepara Java antes de jugar sin conexión.`
      );
    }

    // Install a private, checksum-verified runtime instead of trying an older
    // Java and leaving the user with a launcher that silently closes.
    return ensureJavaRuntime(requiredMajor, onRuntimeProgress);
  }

  /**
   * Gathers instance configuration, resolves Java runtime, and launches Minecraft.
   */
  public async launch(
    id: string,
    authConfig?: AuthConfig,
    onRuntimeProgress?: JavaRuntimeProgressCallback
  ): Promise<LaunchProcess> {
    const launchReservation = launcher.reserveLaunch();
    try {
      let instance = await this.get(id);
      if (!instance) {
        throw new Error(`Instancia con identificador "${id}" no encontrada`);
      }

      instance = await this.prepareImportedModpackLoader(instance, authConfig?.offlineMode === true);

      const javaPath = await this.resolveJavaForInstance(
        instance,
        onRuntimeProgress,
        authConfig?.offlineMode === true
      );

      // Update last played timestamp
      instance.lastPlayed = new Date().toISOString();
      const instances = await this.loadInstances();
      const idx = instances.findIndex((i) => i.id === id);
      if (idx !== -1) {
        instances[idx].lastPlayed = instance.lastPlayed;
        await this.saveInstances(instances);
      }

      const launchConfig: LaunchConfig = {
        versionId: instance.versionId,
        username: authConfig?.username || 'Player',
        uuid: authConfig?.uuid || '',
        accessToken: authConfig?.accessToken || 'notRequired',
        javaPath,
        jvmArgs: instance.jvmArgs,
        gameDir: instance.gameDir,
        resolution: instance.resolution,
        instanceId: instance.id,
        userType: authConfig?.userType,
        offlineMode: authConfig?.offlineMode,
        authlibInjector: authConfig?.authlibInjector,
      };

      console.log(
        `[InstanceManager] Lanzando instancia "${instance.name}" (${instance.versionId}) con Java: ${javaPath}...`
      );

      return await launcher.launchGame(launchConfig, launchReservation);
    } finally {
      // launchGame releases this when the child process takes over; this is also
      // the cleanup path for preparation, validation, or spawn failures.
      launcher.releaseLaunchReservation(launchReservation);
    }
  }

  /**
   * Old .mrpack imports stored the Minecraft version as the launch profile and
   * never installed their declared loader. Repair those instances on first
   * online launch; offline launch remains strictly cache-only.
   */
  private async prepareImportedModpackLoader(instance: Instance, offlineMode: boolean): Promise<Instance> {
    if (instance.source !== 'modpack-import' || !instance.modLoader || instance.modLoader === 'vanilla') {
      return instance;
    }

    const loader = normalizeLoaderName(String(instance.modLoader));
    if (!loader || !instance.modLoaderVersion) {
      throw new Error(`El cargador "${instance.modLoader}" de este modpack no es compatible con NovaCraft.`);
    }

    if (isLoaderProfile(instance.versionId, loader)) return instance;
    if (offlineMode) {
      throw new Error('Este modpack aún no está preparado sin conexión. Conéctate y ábrelo una vez para instalar el cargador y sus archivos.');
    }

    const minecraftVersion = instance.minecraftVersion || instance.versionId;
    if (!/^[A-Za-z0-9._-]{1,64}$/.test(minecraftVersion)) {
      throw new Error('La versión base de Minecraft del modpack no es válida.');
    }

    console.log(`[InstanceManager] Reparando cargador ${loader} del modpack ${instance.name}...`);
    await downloadVersion(minecraftVersion);
    const { loaderInstaller } = await import('../mods/loader-installer');
    const result = await loaderInstaller.install(
      instance.id,
      loader,
      instance.modLoaderVersion,
      minecraftVersion
    );
    if (!result.success) {
      throw new Error(result.error || `No se pudo preparar el cargador ${loader} de este modpack.`);
    }

    const repaired = await this.get(instance.id);
    if (!repaired) throw new Error('La instancia desapareció mientras se reparaba el cargador.');
    await fs.promises.writeFile(
      path.join(path.dirname(repaired.gameDir), 'instance.json'),
      JSON.stringify(repaired, null, 2),
      'utf8'
    );
    return repaired;
  }
}

function normalizeLoaderName(loader: string): 'fabric' | 'forge' | 'neoforge' | null {
  const normalized = loader.toLowerCase();
  if (normalized === 'fabric' || normalized === 'fabric-loader') return 'fabric';
  if (normalized === 'forge') return 'forge';
  if (normalized === 'neoforge') return 'neoforge';
  return null;
}

function isLoaderProfile(versionId: string, loader: 'fabric' | 'forge' | 'neoforge'): boolean {
  const normalized = versionId.toLowerCase();
  if (loader === 'fabric') return normalized.includes('fabric-loader-');
  if (loader === 'forge') return normalized.includes('-forge-') || normalized.startsWith('forge-');
  return normalized.startsWith('neoforge-') || normalized.includes('-neoforge-');
}

// Global instance manager singleton
export const instanceManager = new InstanceManager();

function parseJvmArgs(value: unknown): string[] | undefined {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === 'string');
  if (typeof value !== 'string' || !value.trim()) return undefined;
  return value.match(/(?:[^\s\"]+|\"[^\"]*\")+/g)?.map((arg) => arg.replace(/^\"|\"$/g, ''));
}

function toCoreConfig(config: any): CreateInstanceConfig {
  return {
    name: config.name,
    versionId: config.versionId || config.minecraftVersion,
    javaPath: config.javaPath,
    jvmArgs: parseJvmArgs(config.jvmArgs),
    modLoader: config.modLoader || config.loaderType || 'vanilla',
    modLoaderVersion: config.modLoaderVersion || config.loaderVersion,
    icon: config.icon,
    resolution: config.resolution || config.gameResolution,
  };
}

function toCoreUpdates(config: any): Partial<Instance> {
  const updates: Partial<Instance> = { ...config };
  if (config.minecraftVersion) updates.versionId = config.minecraftVersion;
  if (config.loaderType) updates.modLoader = config.loaderType;
  if (config.loaderVersion) updates.modLoaderVersion = config.loaderVersion;
  if (config.jvmArgs !== undefined) updates.jvmArgs = parseJvmArgs(config.jvmArgs);
  if (config.gameResolution) updates.resolution = config.gameResolution;
  delete (updates as any).minecraftVersion;
  delete (updates as any).loaderType;
  delete (updates as any).loaderVersion;
  delete (updates as any).gameResolution;
  delete (updates as any).minRam;
  delete (updates as any).maxRam;
  return updates;
}

function toRendererInstance(instance: Instance): any {
  const jvmArgs = instance.jvmArgs || [];
  const minRam = jvmArgs.find((arg) => arg.startsWith('-Xms'))?.slice(4) || '2G';
  const maxRam = jvmArgs.find((arg) => arg.startsWith('-Xmx'))?.slice(4) || '4G';
  return {
    id: instance.id,
    name: instance.name,
    minecraftVersion: instance.versionId,
    loaderType: instance.modLoader || 'vanilla',
    loaderVersion: instance.modLoaderVersion,
    path: instance.gameDir,
    createdAt: instance.createdAt,
    lastPlayed: instance.lastPlayed,
    source: instance.source,
    minRam,
    maxRam,
    jvmArgs: jvmArgs.join(' '),
    icon: instance.icon,
    gameResolution: instance.resolution,
    totalPlayTimeMinutes: 0,
  };
}

/**
 * Registers Electron IPC handlers for instance management.
 */
export function registerInstancesIpc(
  manager: InstanceManager = instanceManager,
  resolveAuthConfig?: () => Promise<AuthConfig>
): void {
  ipcMain.handle('instances:create', async (_event, config: CreateInstanceConfig) => {
    try {
      return toRendererInstance(await manager.create(toCoreConfig(config)));
    } catch (error) {
      console.error('[IPC instances:create] Error:', error);
      throw error;
    }
  });

  ipcMain.handle('instances:getAll', async () => {
    try {
      return (await manager.getAll()).map(toRendererInstance);
    } catch (error) {
      console.error('[IPC instances:getAll] Error:', error);
      throw error;
    }
  });

  ipcMain.handle('instances:isGameRunning', async () => launcher.isGameRunning());

  ipcMain.handle('instances:get', async (_event, id: string) => {
    try {
      const instance = await manager.get(id);
      return instance ? toRendererInstance(instance) : null;
    } catch (error) {
      console.error(`[IPC instances:get] Error para ${id}:`, error);
      throw error;
    }
  });

  ipcMain.handle('instances:backup', async (_event, id: string) => {
    try {
      return { success: true, backup: await manager.createBackup(id) };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'No se pudo crear la copia.' };
    }
  });

  ipcMain.handle('instances:getBackups', async (_event, id: string) => {
    try {
      return { success: true, backups: await manager.getBackups(id) };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'No se pudieron listar las copias.' };
    }
  });

  ipcMain.handle('instances:restoreBackup', async (_event, id: string, backupPath: string) => {
    try {
      return { success: true, ...(await manager.restoreBackup(id, backupPath)) };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'No se pudo restaurar la copia.' };
    }
  });

  ipcMain.handle('instances:update', async (_event, id: string, config: Partial<Instance>) => {
    try {
      return toRendererInstance(await manager.update(id, toCoreUpdates(config)));
    } catch (error) {
      console.error(`[IPC instances:update] Error actualizando ${id}:`, error);
      throw error;
    }
  });

  ipcMain.handle('instances:delete', async (_event, id: string) => {
    try {
      return await manager.delete(id);
    } catch (error) {
      console.error(`[IPC instances:delete] Error eliminando ${id}:`, error);
      throw error;
    }
  });

  ipcMain.handle('instances:duplicate', async (_event, id: string, newName?: string) => {
    try {
      return toRendererInstance(await manager.duplicate(id, newName));
    } catch (error) {
      console.error(`[IPC instances:duplicate] Error duplicando ${id}:`, error);
      throw error;
    }
  });

  ipcMain.handle('instances:launch', async (event, id: string) => {
    try {
      if (!resolveAuthConfig) {
        throw new Error('No se configuró el inicio de sesión para esta instancia.');
      }
      const authConfig = await resolveAuthConfig();
      return await manager.launch(id, authConfig, (progress) => {
        try {
          if (!event.sender.isDestroyed()) event.sender.send('java:runtimeProgress', progress);
        } catch {
          // The window may close while Java is being installed.
        }
      });
    } catch (error) {
      console.error(`[IPC instances:launch] Error iniciando ${id}:`, error);
      throw error;
    }
  });
}
