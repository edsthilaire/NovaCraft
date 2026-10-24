/**
 * NovaCraft Launcher - Minecraft Game Launcher
 * Assembles JVM and game arguments, extracts platform natives, constructs classpath,
 * spawns the Java process, streams logs, and emits game lifecycle events.
 */

import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import * as zlib from 'zlib';
import { spawn, ChildProcess } from 'child_process';
import { EventEmitter } from 'events';
import { BrowserWindow, ipcMain } from 'electron';
import {
  LaunchConfig,
  LaunchProcess,
  VersionPackage,
  ArgumentItem,
} from './types';
import {
  getDefaultGameDir,
  getUserDataDir,
  getLibrariesDir,
  getAssetsDir,
  getVersionsDir,
  ensureDir,
} from './paths';
import { getVersionInfo } from './manifest';
import {
  checkLibraryRules,
  getLibraryPath,
  getNativesForPlatform,
  downloadVersion,
  verifyInstallation,
  DEFAULT_LAUNCHER_FEATURES,
} from './assets';
import { resolveAuthlibRuntime } from './authlib-injector';

export function mergeInheritedVersionPackage(parent: VersionPackage, child: VersionPackage): VersionPackage {
  const libraries = new Map<string, VersionPackage['libraries'][number]>();
  for (const library of [...(parent.libraries || []), ...(child.libraries || [])]) {
    libraries.set(getLibraryIdentity(library.name), library);
  }

  const parentArguments = parent.arguments;
  const childArguments = child.arguments;
  const argumentsMerged = parentArguments || childArguments
    ? {
        ...parentArguments,
        ...childArguments,
        game: [...(parentArguments?.game || []), ...(childArguments?.game || [])],
        jvm: [...(parentArguments?.jvm || []), ...(childArguments?.jvm || [])],
      }
    : undefined;

  return {
    ...parent,
    ...child,
    type: child.type || parent.type,
    mainClass: child.mainClass || parent.mainClass,
    assets: child.assets || parent.assets,
    assetIndex: child.assetIndex || parent.assetIndex,
    downloads: {
      ...parent.downloads,
      ...child.downloads,
      client: child.downloads?.client || parent.downloads?.client,
    },
    libraries: [...libraries.values()],
    arguments: argumentsMerged,
    minecraftArguments: child.minecraftArguments || parent.minecraftArguments,
    javaVersion: child.javaVersion || parent.javaVersion,
  };
}

function getLibraryIdentity(coordinate: string): string {
  const [mavenCoordinate, extension] = coordinate.split('@', 2);
  const parts = mavenCoordinate.split(':');
  // A child loader profile may intentionally pin another version of a parent
  // library. Keep one classpath entry per Maven artifact/classifier.
  const identity = parts.length >= 3
    ? `${parts[0]}:${parts[1]}:${parts.slice(3).join(':')}`
    : mavenCoordinate;
  return extension ? `${identity}@${extension}` : identity;
}

export async function resolveLaunchVersionPackage(
  versionId: string,
  offlineMode: boolean,
  visited = new Set<string>()
): Promise<{ version: VersionPackage; chain: string[] }> {
  if (!versionId || path.basename(versionId) !== versionId || visited.has(versionId)) {
    throw new Error('La cadena de versiones del cargador no es válida o contiene una referencia circular.');
  }
  visited.add(versionId);

  let version: VersionPackage;
  if (offlineMode) {
    const jsonPath = path.join(getVersionsDir(getDefaultGameDir()), versionId, `${versionId}.json`);
    try {
      version = JSON.parse(await fs.promises.readFile(jsonPath, 'utf8')) as VersionPackage;
    } catch {
      throw new Error(`Faltan los metadatos locales de ${versionId}. Conéctate y prepara esta versión antes de jugar sin conexión.`);
    }
    if (!version || version.id !== versionId) throw new Error(`Los metadatos locales de ${versionId} no son válidos.`);
  } else {
    version = await getVersionInfo(versionId);
  }

  if (!version.inheritsFrom) return { version, chain: [versionId] };
  const parent = await resolveLaunchVersionPackage(version.inheritsFrom, offlineMode, visited);
  return {
    version: mergeInheritedVersionPackage(parent.version, version),
    chain: [...parent.chain, versionId],
  };
}

/** Resolves Mojang's string and feature-gated argument entries. */
export function resolveArgumentItems(
  items: ArgumentItem[] | undefined,
  values: Record<string, string>,
  features: Record<string, boolean> = DEFAULT_LAUNCHER_FEATURES
): string[] {
  if (!items || !Array.isArray(items)) return [];

  const replaceTemplate = (template: string): string => template.replace(/\$\{([^}]+)\}/g, (match, key) =>
    key in values ? values[key] : match
  );
  const result: string[] = [];

  for (const item of items) {
    if (typeof item === 'string') {
      result.push(replaceTemplate(item));
    } else if (item && typeof item === 'object' && checkLibraryRules(item.rules, features)) {
      const entries = Array.isArray(item.value) ? item.value : [item.value];
      for (const entry of entries) result.push(replaceTemplate(entry));
    }
  }
  return result;
}

export class GameLauncher extends EventEmitter {
  private activeProcesses: Map<string, ChildProcess> = new Map();
  private launchReservations = new Set<symbol>();

  /** Returns true during Java preparation and while any Minecraft process is alive. */
  public isGameRunning(): boolean {
    return this.launchReservations.size > 0 || this.activeProcesses.size > 0;
  }

  /** Atomically reserves the single game slot before asynchronous preparation starts. */
  public reserveLaunch(): symbol {
    if (this.isGameRunning()) {
      throw new Error('Minecraft ya está abierto o se está iniciando. Espera a que se cierre para volver a jugar.');
    }
    const reservation = Symbol('minecraft-launch');
    this.launchReservations.add(reservation);
    return reservation;
  }

  public releaseLaunchReservation(reservation: symbol): void {
    this.launchReservations.delete(reservation);
  }

  /**
   * Resolves the game directory for an instance or the default Minecraft profile.
   */
  public getGameDirectory(instanceId?: string): string {
    if (instanceId) {
      return path.join(getUserDataDir(), 'instances', instanceId, '.minecraft');
    }
    return getDefaultGameDir();
  }

  /**
   * Generates a deterministic offline UUID for offline / cracked mode according to Minecraft specs.
   */
  public generateOfflineUuid(username: string): string {
    const hash = crypto.createHash('md5').update(`OfflinePlayer:${username}`).digest('hex');
    // Set UUID version to 3 and RFC 4122 variant
    const chars = hash.split('');
    chars[12] = '3';
    chars[16] = ((parseInt(chars[16], 16) & 0x3) | 0x8).toString(16);

    return [
      chars.slice(0, 8).join(''),
      chars.slice(8, 12).join(''),
      chars.slice(12, 16).join(''),
      chars.slice(16, 20).join(''),
      chars.slice(20, 32).join(''),
    ].join('-');
  }

  /**
   * Unpacks native library JAR files into target directory using pure Node.js zip parser.
   */
  public async extractNatives(
    versionPackage: VersionPackage,
    nativesDir: string,
    baseGameDir: string
  ): Promise<void> {
    await ensureDir(nativesDir);

    for (const lib of versionPackage.libraries) {
      if (!checkLibraryRules(lib.rules)) {
        continue;
      }

      const nativeArtifact = getNativesForPlatform(lib);
      if (!nativeArtifact) {
        continue;
      }

      const nativeJarPath = nativeArtifact.path
        ? path.join(getLibrariesDir(baseGameDir), nativeArtifact.path.split('/').join(path.sep))
        : path.join(getLibrariesDir(baseGameDir), `${lib.name}-native.jar`);

      if (!fs.existsSync(nativeJarPath)) {
        console.warn(`[Launcher] Archivo nativo no encontrado para extraer: ${nativeJarPath}`);
        continue;
      }

      const excludes = lib.extract?.exclude || ['META-INF/'];

      try {
        await this.unzipNatives(nativeJarPath, nativesDir, excludes);
      } catch (err) {
        console.warn(`[Launcher] Advertencia al extraer biblioteca nativa ${nativeJarPath}:`, err);
      }
    }
  }

  /**
   * Pure Node.js ZIP extractor for native libraries (.dll, .so, .dylib).
   */
  private async unzipNatives(zipPath: string, destDir: string, excludes: string[]): Promise<void> {
    const buffer = await fs.promises.readFile(zipPath);
    let offset = 0;

    // Standard zip local file header signature: 0x04034b50
    while (offset < buffer.length - 30) {
      const signature = buffer.readUInt32LE(offset);
      if (signature !== 0x04034b50) {
        // Search next occurrence if not aligned
        offset++;
        continue;
      }

      const compressionMethod = buffer.readUInt16LE(offset + 8);
      const compressedSize = buffer.readUInt32LE(offset + 18);
      const uncompressedSize = buffer.readUInt32LE(offset + 22);
      const filenameLength = buffer.readUInt16LE(offset + 26);
      const extraFieldLength = buffer.readUInt16LE(offset + 28);

      const filenameOffset = offset + 30;
      const filename = buffer.toString('utf-8', filenameOffset, filenameOffset + filenameLength);

      const dataOffset = filenameOffset + filenameLength + extraFieldLength;
      offset = dataOffset + compressedSize;

      // Skip directories or excluded entries
      if (filename.endsWith('/') || excludes.some((ex) => filename.startsWith(ex))) {
        continue;
      }

      // Filter only binary library extensions
      const ext = path.extname(filename).toLowerCase();
      if (!['.dll', '.so', '.dylib', '.jnilib'].includes(ext)) {
        continue;
      }

      const targetFilePath = path.join(destDir, path.basename(filename));

      try {
        const compressedData = buffer.slice(dataOffset, dataOffset + compressedSize);
        let decompressedData: Buffer;

        if (compressionMethod === 0) {
          decompressedData = compressedData;
        } else if (compressionMethod === 8) {
          decompressedData = zlib.inflateRawSync(compressedData);
        } else {
          continue;
        }

        await fs.promises.writeFile(targetFilePath, decompressedData);
      } catch (extractErr) {
        // Continue extracting remaining files
      }
    }
  }

  /**
   * Replaces Mojang argument template placeholders with actual launch values.
   */
  private replaceTemplates(template: string, values: Record<string, string>): string {
    return template.replace(/\$\{([^}]+)\}/g, (match, key) => {
      if (key in values) {
        return values[key];
      }
      return match;
    });
  }

  /**
   * Builds and executes the Minecraft launch command.
   */
  public async launchGame(config: LaunchConfig, existingReservation?: symbol): Promise<LaunchProcess> {
    const reservation = existingReservation ?? this.reserveLaunch();
    if (!this.launchReservations.has(reservation)) {
      throw new Error('La reserva de inicio de Minecraft ya expiró o no es válida.');
    }
    try {
      return await this.launchGameReserved(config, reservation);
    } catch (error) {
      this.releaseLaunchReservation(reservation);
      throw error;
    }
  }

  private async launchGameReserved(config: LaunchConfig, reservation: symbol): Promise<LaunchProcess> {
    const gameDir = config.gameDir || this.getGameDirectory(config.instanceId);
    await ensureDir(gameDir);

    const logsDir = path.join(gameDir, 'logs');
    await ensureDir(logsDir);

    console.log(`[Launcher] Verificando instalación para versión ${config.versionId}...`);

    const resolvedPackage = await resolveLaunchVersionPackage(config.versionId, config.offlineMode === true);
    // Verify child loader profile and each inherited Minecraft profile so a
    // Fabric/Forge instance has the complete base classpath and assets.
    for (const chainVersionId of resolvedPackage.chain) {
      const verification = await verifyInstallation(chainVersionId, getDefaultGameDir());
      if (verification.complete) continue;
      if (config.offlineMode) {
        throw new Error('Faltan archivos de Minecraft o del cargador. Conéctate y repara la instalación antes de jugar sin conexión.');
      }
      const chainJsonPath = path.join(getVersionsDir(getDefaultGameDir()), chainVersionId, `${chainVersionId}.json`);
      const chainMetadata = JSON.parse(await fs.promises.readFile(chainJsonPath, 'utf8')) as VersionPackage;
      if (chainMetadata.inheritsFrom) {
        throw new Error(`Faltan archivos del cargador ${chainVersionId}. Reinstala el cargador de esta instancia desde Ajustes.`);
      }
      console.log(`[Launcher] Faltan ${verification.missingFiles.length} archivos de ${chainVersionId}. Descargando versión base...`);
      await downloadVersion(chainVersionId, undefined, getDefaultGameDir());
      const repairedVerification = await verifyInstallation(chainVersionId, getDefaultGameDir());
      if (!repairedVerification.complete) {
        throw new Error('La reparación de la versión base no se completó. Revisa tu conexión y vuelve a intentarlo.');
      }
    }

    const versionPackage = resolvedPackage.version;
    const versionsDir = getVersionsDir(getDefaultGameDir());
    const versionFolder = path.join(versionsDir, config.versionId);
    const clientJarPath = path.join(versionFolder, `${config.versionId}.jar`);

    // Extract native libraries
    const nativesDir = path.join(versionFolder, 'natives');
    await this.extractNatives(versionPackage, nativesDir, getDefaultGameDir());

    // Build Classpath
    const classpathEntries: string[] = [];

    for (const lib of versionPackage.libraries) {
      if (!checkLibraryRules(lib.rules)) {
        continue;
      }
      const libPath = getLibraryPath(lib, getDefaultGameDir());
      if (fs.existsSync(libPath)) {
        classpathEntries.push(libPath);
      }
    }

    classpathEntries.push(clientJarPath);

    const cpSeparator = process.platform === 'win32' ? ';' : ':';
    const classpath = classpathEntries.join(cpSeparator);

    // Prepare credentials (Offline mode support)
    const isOffline = !config.accessToken || config.accessToken === 'notRequired';
    const finalUuid = isOffline
      ? this.generateOfflineUuid(config.username)
      : config.uuid || this.generateOfflineUuid(config.username);
    const finalToken = isOffline ? 'notRequired' : config.accessToken;
    const finalUserType = config.userType || (isOffline ? 'legacy' : 'msa');

    const assetsDir = getAssetsDir(getDefaultGameDir());
    const assetIndexName = versionPackage.assetIndex?.id || config.versionId;

    const templateValues: Record<string, string> = {
      auth_player_name: config.username,
      version_name: config.versionId,
      game_directory: gameDir,
      assets_root: assetsDir,
      assets_index_name: assetIndexName,
      auth_uuid: finalUuid,
      auth_access_token: finalToken,
      user_type: finalUserType,
      version_type: versionPackage.type || 'release',
      resolution_width: config.resolution?.width?.toString() || '854',
      resolution_height: config.resolution?.height?.toString() || '480',
      natives_directory: nativesDir,
      launcher_name: 'NovaCraft',
      launcher_version: '1.0.0',
      classpath,
      classpath_separator: cpSeparator,
      library_directory: getLibrariesDir(getDefaultGameDir()),
      clientid: '0',
      auth_xuid: '',
      user_properties: '{}',
      quickPlayPath: '',
      quickPlaySingleplayer: '',
      quickPlayMultiplayer: '',
      quickPlayRealms: '',
    };

    // Build JVM Arguments
    const jvmArgs: string[] = [];

    if (config.authlibInjector) {
      const runtime = await resolveAuthlibRuntime(
        config.authlibInjector.apiRoot,
        config.authlibInjector.metadata,
        config.offlineMode === true
      );
      jvmArgs.push(`-javaagent:${runtime.jarPath}=${runtime.apiRoot}`);
      jvmArgs.push(`-Dauthlibinjector.yggdrasil.prefetched=${runtime.prefetchedMetadata}`);
    }

    // Memory settings
    let hasXmx = false;
    let hasXms = false;
    if (config.jvmArgs) {
      for (const arg of config.jvmArgs) {
        if (arg.startsWith('-Xmx')) hasXmx = true;
        if (arg.startsWith('-Xms')) hasXms = true;
      }
    }

    if (!hasXmx) jvmArgs.push('-Xmx2G');
    if (!hasXms) jvmArgs.push('-Xms512M');

    // Modern JVM arguments (from version JSON)
    if (versionPackage.arguments?.jvm && Array.isArray(versionPackage.arguments.jvm)) {
      const parsedJvmArgs = resolveArgumentItems(versionPackage.arguments.jvm, templateValues, {
        ...DEFAULT_LAUNCHER_FEATURES,
        has_custom_resolution: Boolean(config.resolution),
      });
      jvmArgs.push(...parsedJvmArgs);
    } else {
      // Legacy JVM arguments
      jvmArgs.push(`-Djava.library.path=${nativesDir}`);
      jvmArgs.push('-Dminecraft.launcher.brand=NovaCraft');
      jvmArgs.push('-Dminecraft.launcher.version=1.0.0');
      jvmArgs.push('-cp');
      jvmArgs.push(classpath);
    }

    // Append custom user JVM arguments
    if (config.jvmArgs && config.jvmArgs.length > 0) {
      jvmArgs.push(...config.jvmArgs);
    }

    // Build Game Arguments
    const gameArgs: string[] = [];

    if (versionPackage.arguments?.game && Array.isArray(versionPackage.arguments.game)) {
      const parsedGameArgs = resolveArgumentItems(versionPackage.arguments.game, templateValues, {
        ...DEFAULT_LAUNCHER_FEATURES,
        has_custom_resolution: Boolean(config.resolution),
      });
      gameArgs.push(...parsedGameArgs);
    } else if (versionPackage.minecraftArguments) {
      // Legacy single-string game arguments
      const legacyArgs = this.replaceTemplates(versionPackage.minecraftArguments, templateValues);
      const splitArgs = legacyArgs.split(' ').filter(Boolean);
      gameArgs.push(...splitArgs);
    }

    // Resolution and Fullscreen
    if (config.fullscreen && !gameArgs.includes('--fullscreen')) {
      gameArgs.push('--fullscreen');
    }
    if (config.resolution && !gameArgs.includes('--width')) {
      gameArgs.push('--width', config.resolution.width.toString());
      gameArgs.push('--height', config.resolution.height.toString());
    }

    console.log(
      `[Launcher] Iniciando Minecraft ${config.versionId} con Java: ${config.javaPath}...`
    );

    this.emitEvent('game:starting', {
      versionId: config.versionId,
      instanceId: config.instanceId,
      gameDir,
    });

    const spawnArgs = [...jvmArgs, versionPackage.mainClass, ...gameArgs];

    // Setup logging streams
    const latestLogPath = path.join(logsDir, 'latest.log');
    const timestampLogPath = path.join(logsDir, `game-${Date.now()}.log`);

    const logStream = fs.createWriteStream(latestLogPath, { flags: 'w' });
    const backupLogStream = fs.createWriteStream(timestampLogPath, { flags: 'w' });

    // Write header to log
    const header = `=== NovaCraft Launcher Minecraft Session ===\nFecha: ${new Date().toISOString()}\nVersión: ${
      config.versionId
    }\nJava: ${config.javaPath}\n\n`;
    logStream.write(header);
    backupLogStream.write(header);

    // Spawn Java process
    const child = spawn(config.javaPath, spawnArgs, {
      cwd: gameDir,
      detached: false,
      env: {
        ...process.env,
        ...(config.env || {}),
      },
    });

    const processHandle: LaunchProcess = {
      pid: child.pid,
      instanceId: config.instanceId,
      versionId: config.versionId,
      startTime: Date.now(),
    };

    if (config.instanceId) {
      this.activeProcesses.set(config.instanceId, child);
    } else {
      this.activeProcesses.set(config.versionId, child);
    }
    this.releaseLaunchReservation(reservation);

    this.emitEvent('game:started', processHandle);

    child.stdout.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf-8');
      logStream.write(text);
      backupLogStream.write(text);
      this.emitEvent('game:stdout', { text, instanceId: config.instanceId });
    });

    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf-8');
      logStream.write(text);
      backupLogStream.write(text);
      this.emitEvent('game:stderr', { text, instanceId: config.instanceId });
    });

    let exitReported = false;
    const reportExit = (code: number | null, signal: NodeJS.Signals | null) => {
      if (exitReported) return;
      exitReported = true;
      logStream.end();
      backupLogStream.end();

      if (config.instanceId) {
        this.activeProcesses.delete(config.instanceId);
      } else {
        this.activeProcesses.delete(config.versionId);
      }

      console.log(`[Launcher] Minecraft finalizó con código: ${code}, señal: ${signal}`);
      this.emitEvent('game:exited', {
        code,
        signal,
        instanceId: config.instanceId,
        versionId: config.versionId,
      });
    };

    child.on('close', reportExit);

    child.on('error', (err) => {
      console.error('[Launcher] Error al ejecutar el proceso del juego:', err);
      reportExit(null, null);
    });

    return processHandle;
  }

  /**
   * Helper to dispatch internal events and notify Electron renderer windows.
   */
  private emitEvent(channel: string, data: unknown): void {
    this.emit(channel, data);

    try {
      const windows = BrowserWindow.getAllWindows();
      for (const win of windows) {
        if (!win.isDestroyed()) {
          win.webContents.send(channel, data);
        }
      }
    } catch {
      // Ignore if renderer not available
    }
  }

  /**
   * Returns child process for an active instance if running.
   */
  public getActiveProcess(id: string): ChildProcess | undefined {
    return this.activeProcesses.get(id);
  }
}

// Global launcher singleton instance
export const launcher = new GameLauncher();

/**
 * Convenience method to launch game directly.
 */
export function launchGame(config: LaunchConfig): Promise<LaunchProcess> {
  return launcher.launchGame(config);
}

/**
 * Returns default or instance game directory.
 */
export function getGameDirectory(instanceId?: string): string {
  return launcher.getGameDirectory(instanceId);
}

/**
 * Registers Electron IPC handlers for the game launcher.
 */
export function registerLauncherIpc(launcherInstance: GameLauncher = launcher): void {
  ipcMain.handle('launcher:launch', async (_event, config: LaunchConfig) => {
    try {
      return await launcherInstance.launchGame(config);
    } catch (error) {
      console.error('[IPC launcher:launch] Error:', error);
      throw error;
    }
  });

  ipcMain.handle('launcher:getGameDirectory', (_event, instanceId?: string) => {
    return launcherInstance.getGameDirectory(instanceId);
  });
}
