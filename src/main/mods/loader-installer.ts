/**
 * NovaCraft Launcher - Mod Loader Installer
 * Installs and manages Fabric, Forge, and NeoForge loaders.
 * Fetches loader manifests, downloads profiles and libraries, executes installer jars,
 * and updates instance configurations.
 */

import * as fs from 'fs';
import * as path from 'path';
import { spawn } from 'child_process';
import { ipcMain } from 'electron';
import {
  getDefaultGameDir,
  getVersionsDir,
  getLibrariesDir,
  getCacheDir,
  ensureDir,
} from '../minecraft/paths';
import { instanceManager } from '../instances/manager';
import { detectJava, validateJava } from '../java/detector';

export type SupportedLoader = 'fabric' | 'forge' | 'neoforge';

export interface LoaderInstallResult {
  success: boolean;
  versionId?: string;
  error?: string;
}

export interface LoaderInstalledStatus {
  installed: boolean;
  loader?: string;
  version?: string;
}

/**
 * Converts maven coordinate (group:artifact:version[:classifier][@ext]) to path.
 */
function mavenCoordinateToPath(coordinate: string): string {
  const parts = coordinate.split(':');
  if (parts.length < 3) {
    return coordinate.replace(/[:.]/g, path.sep);
  }

  const group = parts[0].replace(/\./g, path.sep);
  const artifact = parts[1];
  let version = parts[2];
  let classifier = '';
  let extension = 'jar';

  if (parts.length >= 4) {
    const remaining = parts.slice(3).join(':');
    if (remaining.includes('@')) {
      const atSplit = remaining.split('@');
      classifier = atSplit[0];
      extension = atSplit[1] || 'jar';
    } else {
      classifier = remaining;
    }
  } else if (version.includes('@')) {
    const atSplit = version.split('@');
    version = atSplit[0];
    extension = atSplit[1] || 'jar';
  }

  const filename = `${artifact}-${version}${classifier ? `-${classifier}` : ''}.${extension}`;
  return path.join(group, artifact, version, filename);
}

/**
 * Downloads a file from a URL to destination with parent directory creation.
 */
async function downloadFile(url: string, destPath: string): Promise<void> {
  await ensureDir(path.dirname(destPath));

  const response = await fetch(url, {
    headers: {
      'User-Agent': 'NovaCraft-Launcher/1.0.0 (https://novacraft.launcher)',
    },
  });

  if (!response.ok) {
    throw new Error(`Error HTTP al descargar ${url}: ${response.status} ${response.statusText}`);
  }

  const arrayBuffer = await response.arrayBuffer();
  await fs.promises.writeFile(destPath, Buffer.from(arrayBuffer));
}

/**
 * Resolves a suitable Java executable path for running installer JARs.
 */
async function resolveJavaPath(instanceId?: string): Promise<string> {
  if (instanceId) {
    try {
      const instance = await instanceManager.get(instanceId);
      if (instance) {
        const java = await instanceManager.resolveJavaForInstance(instance);
        if (java) return java;
      }
    } catch {
      // Fallback to system detection
    }
  }

  const installed = await detectJava();
  if (installed.length > 0) {
    return installed[0].path;
  }

  // Fallback to "java" in PATH
  return 'java';
}

export class LoaderInstaller {
  /**
   * Fetches available versions for a specific mod loader and Minecraft version.
   */
  public async getAvailableVersions(
    loader: SupportedLoader,
    mcVersion: string
  ): Promise<string[]> {
    const normalizedLoader = loader.toLowerCase() as SupportedLoader;

    switch (normalizedLoader) {
      case 'fabric':
        return this.getFabricVersions(mcVersion);
      case 'forge':
        return this.getForgeVersions(mcVersion);
      case 'neoforge':
        return this.getNeoForgeVersions(mcVersion);
      default:
        throw new Error(`Mod loader no soportado: ${loader}`);
    }
  }

  /**
   * Fetches Fabric loader versions compatible with a Minecraft version.
   */
  private async getFabricVersions(mcVersion: string): Promise<string[]> {
    try {
      // Fabric provides a direct endpoint for game version compatibility
      const url = `https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(mcVersion)}`;
      const res = await fetch(url, {
        headers: { 'User-Agent': 'NovaCraft-Launcher/1.0.0' },
      });

      if (res.ok) {
        const data = (await res.json()) as Array<{ loader: { version: string; stable: boolean } }>;
        if (Array.isArray(data) && data.length > 0) {
          return data.map((item) => item.loader.version);
        }
      }

      // Fallback to general loader list
      const generalUrl = 'https://meta.fabricmc.net/v2/versions/loader';
      const genRes = await fetch(generalUrl, {
        headers: { 'User-Agent': 'NovaCraft-Launcher/1.0.0' },
      });

      if (genRes.ok) {
        const data = (await genRes.json()) as Array<{ version: string; stable: boolean }>;
        return data.map((item) => item.version);
      }

      return ['0.16.9', '0.16.7', '0.15.11'];
    } catch (err) {
      console.warn('[LoaderInstaller] Error obteniendo versiones de Fabric:', err);
      return ['0.16.9', '0.15.11'];
    }
  }

  /**
   * Fetches Forge versions compatible with a Minecraft version.
   */
  private async getForgeVersions(mcVersion: string): Promise<string[]> {
    const versions: string[] = [];

    // 1. Try promotions_slim.json first
    try {
      const promoUrl = 'https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json';
      const promoRes = await fetch(promoUrl, {
        headers: { 'User-Agent': 'NovaCraft-Launcher/1.0.0' },
      });

      if (promoRes.ok) {
        const promoData = (await promoRes.json()) as { promos?: Record<string, string> };
        const promos = promoData.promos || {};

        const recKey = `${mcVersion}-recommended`;
        const latKey = `${mcVersion}-latest`;

        if (promos[recKey]) versions.push(promos[recKey]);
        if (promos[latKey] && !versions.includes(promos[latKey])) versions.push(promos[latKey]);
      }
    } catch (err) {
      console.warn('[LoaderInstaller] Error al consultar promociones de Forge:', err);
    }

    // 2. Fetch full version list from Maven metadata
    try {
      const mavenUrl = 'https://maven.minecraftforge.net/net/minecraftforge/forge/maven-metadata.xml';
      const mavenRes = await fetch(mavenUrl, {
        headers: { 'User-Agent': 'NovaCraft-Launcher/1.0.0' },
      });

      if (mavenRes.ok) {
        const xml = await mavenRes.text();
        const regex = /<version>(.*?)<\/version>/g;
        let match: RegExpExecArray | null;

        const prefix = `${mcVersion}-`;
        const matchedVersions: string[] = [];

        while ((match = regex.exec(xml)) !== null) {
          const rawVer = match[1];
          if (rawVer.startsWith(prefix)) {
            const cleanVer = rawVer.substring(prefix.length);
            matchedVersions.push(cleanVer);
          }
        }

        // Add newest first
        matchedVersions.reverse();
        for (const v of matchedVersions) {
          if (!versions.includes(v)) {
            versions.push(v);
          }
        }
      }
    } catch (err) {
      console.warn('[LoaderInstaller] Error al consultar maven-metadata de Forge:', err);
    }

    if (versions.length === 0) {
      // Fallback default
      return ['47.4.28', '47.4.10', '47.3.0'];
    }

    return versions;
  }

  /**
   * Fetches NeoForge versions compatible with a Minecraft version.
   */
  private async getNeoForgeVersions(mcVersion: string): Promise<string[]> {
    try {
      const url = 'https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge';
      const res = await fetch(url, {
        headers: { 'User-Agent': 'NovaCraft-Launcher/1.0.0' },
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const data = (await res.json()) as { versions?: string[] };
      const allVersions = data.versions || [];

      // Determine NeoForge version prefix:
      // MC 1.20.4 -> "20.4."
      // MC 1.21.1 -> "21.1."
      // MC 1.20.1 -> "1.20.1-47.1."
      const parts = mcVersion.split('.');
      let prefix = '';
      if (parts.length >= 2 && parts[0] === '1') {
        const major = parts[1];
        const minor = parts[2] || '0';
        if (parseInt(major, 10) >= 20 && !(major === '20' && minor === '1')) {
          prefix = `${major}.${minor}.`;
        } else if (major === '20' && minor === '1') {
          prefix = '1.20.1-';
        }
      }

      let filtered = prefix
        ? allVersions.filter((v) => v.startsWith(prefix))
        : allVersions.filter((v) => v.includes(mcVersion));

      if (filtered.length === 0) {
        filtered = allVersions.slice(-20);
      }

      // Reverse so newest appears first
      return filtered.reverse();
    } catch (err) {
      console.warn('[LoaderInstaller] Error obteniendo versiones de NeoForge:', err);
      return ['20.4.253', '20.4.250'];
    }
  }

  /**
   * Installs a mod loader for a specific instance.
   */
  public async install(
    instanceId: string,
    loader: SupportedLoader,
    loaderVersion: string,
    mcVersionOverride?: string
  ): Promise<LoaderInstallResult> {
    const instance = await instanceManager.get(instanceId);
    if (!instance) {
      return { success: false, error: `Instancia no encontrada: ${instanceId}` };
    }

    const mcVersion = mcVersionOverride || instance.versionId;
    const normalizedLoader = loader.toLowerCase() as SupportedLoader;

    console.log(
      `[LoaderInstaller] Instalando ${normalizedLoader} (versión ${loaderVersion}) para instancia "${instance.name}" (MC ${mcVersion})...`
    );

    switch (normalizedLoader) {
      case 'fabric':
        return this.installFabric(instanceId, mcVersion, loaderVersion);
      case 'forge':
        return this.installForge(instanceId, mcVersion, loaderVersion);
      case 'neoforge':
        return this.installNeoForge(instanceId, mcVersion, loaderVersion);
      default:
        return { success: false, error: `Mod loader no soportado: ${loader}` };
    }
  }

  /**
   * Installs Fabric loader by fetching version profile JSON and libraries.
   */
  private async installFabric(
    instanceId: string,
    mcVersion: string,
    loaderVersion: string
  ): Promise<LoaderInstallResult> {
    try {
      let resolvedVersion = loaderVersion;
      if (!resolvedVersion || resolvedVersion === 'latest') {
        const available = await this.getFabricVersions(mcVersion);
        resolvedVersion = available[0] || '0.16.9';
      }

      const profileUrl = `https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(
        mcVersion
      )}/${encodeURIComponent(resolvedVersion)}/profile/json`;

      const res = await fetch(profileUrl, {
        headers: { 'User-Agent': 'NovaCraft-Launcher/1.0.0' },
      });

      if (!res.ok) {
        throw new Error(
          `No se pudo obtener el perfil de Fabric (${res.status} ${res.statusText})`
        );
      }

      const profileJson = (await res.json()) as {
        id: string;
        inheritsFrom?: string;
        libraries?: Array<{ name: string; url?: string }>;
        [key: string]: unknown;
      };

      const fabricVersionId = profileJson.id || `fabric-loader-${resolvedVersion}-${mcVersion}`;
      const versionsDir = getVersionsDir(getDefaultGameDir());
      const targetVersionDir = path.join(versionsDir, fabricVersionId);
      const targetJsonPath = path.join(targetVersionDir, `${fabricVersionId}.json`);

      await ensureDir(targetVersionDir);
      await fs.promises.writeFile(targetJsonPath, JSON.stringify(profileJson, null, 2), 'utf-8');

      // Copy vanilla client JAR if it exists, to guarantee launcher classpath satisfaction
      const vanillaJar = path.join(versionsDir, mcVersion, `${mcVersion}.jar`);
      const fabricJar = path.join(targetVersionDir, `${fabricVersionId}.jar`);
      if (fs.existsSync(vanillaJar) && !fs.existsSync(fabricJar)) {
        try {
          await fs.promises.copyFile(vanillaJar, fabricJar);
        } catch {
          // Non-critical if copy fails; inheritsFrom handles it
        }
      }

      // Download required Fabric libraries
      const libraries = profileJson.libraries || [];
      const librariesBaseDir = getLibrariesDir(getDefaultGameDir());

      for (const lib of libraries) {
        const relPath = mavenCoordinateToPath(lib.name);
        const destLibPath = path.join(librariesBaseDir, relPath);

        if (!fs.existsSync(destLibPath)) {
          const baseUrl = lib.url || 'https://maven.fabricmc.net/';
          const cleanBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
          const normalizedMavenPath = relPath.replace(/\\/g, '/');
          const libDownloadUrl = `${cleanBase}${normalizedMavenPath}`;

          try {
            await downloadFile(libDownloadUrl, destLibPath);
          } catch (dlErr) {
            console.warn(`[LoaderInstaller] Advertencia al descargar librería ${lib.name}:`, dlErr);
          }
        }
      }

      // Update instance configuration
      await instanceManager.update(instanceId, {
        modLoader: 'fabric',
        modLoaderVersion: resolvedVersion,
        versionId: fabricVersionId,
      });

      return {
        success: true,
        versionId: fabricVersionId,
      };
    } catch (error) {
      console.error('[LoaderInstaller] Error instalando Fabric:', error);
      return {
        success: false,
        error: (error as Error).message || 'Error desconocido al instalar Fabric',
      };
    }
  }

  /**
   * Installs Forge loader using the official Forge installer JAR executed via Java.
   */
  private async installForge(
    instanceId: string,
    mcVersion: string,
    forgeVersion: string
  ): Promise<LoaderInstallResult> {
    try {
      let resolvedVersion = forgeVersion;
      if (!resolvedVersion || resolvedVersion === 'latest' || resolvedVersion === 'recommended') {
        const available = await this.getForgeVersions(mcVersion);
        resolvedVersion = available[0];
        if (!resolvedVersion) {
          throw new Error(`No se encontró versión de Forge disponible para ${mcVersion}`);
        }
      }

      const installerName = `forge-${mcVersion}-${resolvedVersion}-installer.jar`;
      const installerUrl = `https://maven.minecraftforge.net/net/minecraftforge/forge/${mcVersion}-${resolvedVersion}/${installerName}`;

      const cacheDir = getCacheDir();
      const installerPath = path.join(cacheDir, installerName);

      if (!fs.existsSync(installerPath)) {
        console.log(`[LoaderInstaller] Descargando instalador de Forge: ${installerUrl}...`);
        await downloadFile(installerUrl, installerPath);
      }

      const javaPath = await resolveJavaPath(instanceId);
      const defaultGameDir = getDefaultGameDir();

      console.log(`[LoaderInstaller] Ejecutando instalador Forge con ${javaPath}...`);

      await this.runInstallerJar(javaPath, installerPath, defaultGameDir);

      // Locate newly installed Forge version directory in versions/
      const versionsDir = getVersionsDir(defaultGameDir);
      const versionEntries = await fs.promises.readdir(versionsDir);
      const forgeVersionFolder = versionEntries.find(
        (entry) =>
          entry.toLowerCase().includes('forge') &&
          entry.includes(mcVersion) &&
          entry.includes(resolvedVersion)
      ) || `${mcVersion}-forge-${resolvedVersion}`;

      // Update instance configuration
      await instanceManager.update(instanceId, {
        modLoader: 'forge',
        modLoaderVersion: resolvedVersion,
        versionId: forgeVersionFolder,
      });

      return {
        success: true,
        versionId: forgeVersionFolder,
      };
    } catch (error) {
      console.error('[LoaderInstaller] Error instalando Forge:', error);
      return {
        success: false,
        error: (error as Error).message || 'Error desconocido al instalar Forge',
      };
    }
  }

  /**
   * Installs NeoForge loader using the official NeoForge installer JAR executed via Java.
   */
  private async installNeoForge(
    instanceId: string,
    mcVersion: string,
    neoForgeVersion: string
  ): Promise<LoaderInstallResult> {
    try {
      let resolvedVersion = neoForgeVersion;
      if (!resolvedVersion || resolvedVersion === 'latest') {
        const available = await this.getNeoForgeVersions(mcVersion);
        resolvedVersion = available[0];
        if (!resolvedVersion) {
          throw new Error(`No se encontró versión de NeoForge disponible para ${mcVersion}`);
        }
      }

      const installerName = `neoforge-${resolvedVersion}-installer.jar`;
      const installerUrl = `https://maven.neoforged.net/releases/net/neoforged/neoforge/${resolvedVersion}/${installerName}`;

      const cacheDir = getCacheDir();
      const installerPath = path.join(cacheDir, installerName);

      if (!fs.existsSync(installerPath)) {
        console.log(`[LoaderInstaller] Descargando instalador de NeoForge: ${installerUrl}...`);
        await downloadFile(installerUrl, installerPath);
      }

      const javaPath = await resolveJavaPath(instanceId);
      const defaultGameDir = getDefaultGameDir();

      console.log(`[LoaderInstaller] Ejecutando instalador NeoForge con ${javaPath}...`);

      await this.runInstallerJar(javaPath, installerPath, defaultGameDir);

      // Locate installed NeoForge version folder
      const versionsDir = getVersionsDir(defaultGameDir);
      const versionEntries = await fs.promises.readdir(versionsDir);
      const neoVersionFolder = versionEntries.find(
        (entry) =>
          entry.toLowerCase().includes('neoforge') &&
          entry.includes(resolvedVersion)
      ) || `neoforge-${resolvedVersion}`;

      await instanceManager.update(instanceId, {
        modLoader: 'neoforge',
        modLoaderVersion: resolvedVersion,
        versionId: neoVersionFolder,
      });

      return {
        success: true,
        versionId: neoVersionFolder,
      };
    } catch (error) {
      console.error('[LoaderInstaller] Error instalando NeoForge:', error);
      return {
        success: false,
        error: (error as Error).message || 'Error desconocido al instalar NeoForge',
      };
    }
  }

  /**
   * Runs an official installer JAR with `--installClient`.
   */
  private runInstallerJar(
    javaPath: string,
    installerJarPath: string,
    gameDir: string
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const args = ['-jar', installerJarPath, '--installClient', gameDir];
      const child = spawn(javaPath, args, {
        cwd: path.dirname(installerJarPath),
        windowsHide: true,
      });

      let stdout = '';
      let stderr = '';

      child.stdout.on('data', (chunk) => {
        stdout += chunk.toString();
      });

      child.stderr.on('data', (chunk) => {
        stderr += chunk.toString();
      });

      child.on('close', (code) => {
        if (code === 0) {
          console.log('[LoaderInstaller] Instalador finalizado exitosamente.');
          resolve();
        } else {
          console.error('[LoaderInstaller] El instalador falló:', stderr || stdout);
          reject(
            new Error(
              `El instalador finalizó con código de error ${code}: ${
                stderr.slice(-300) || stdout.slice(-300)
              }`
            )
          );
        }
      });

      child.on('error', (err) => {
        reject(new Error(`No se pudo ejecutar el instalador con Java (${javaPath}): ${err.message}`));
      });
    });
  }

  /**
   * Checks whether a loader is currently configured and installed for an instance.
   */
  public async isInstalled(
    instanceId: string,
    loader?: string
  ): Promise<LoaderInstalledStatus> {
    const instance = await instanceManager.get(instanceId);
    if (!instance) {
      return { installed: false };
    }

    const currentLoader = instance.modLoader || 'vanilla';
    if (currentLoader === 'vanilla') {
      return { installed: false };
    }

    if (loader && currentLoader.toLowerCase() !== loader.toLowerCase()) {
      return { installed: false, loader: currentLoader, version: instance.modLoaderVersion };
    }

    return {
      installed: true,
      loader: currentLoader,
      version: instance.modLoaderVersion,
    };
  }

  /**
   * Uninstalls a mod loader from an instance, reverting it to vanilla.
   */
  public async uninstall(
    instanceId: string,
    _loader?: string
  ): Promise<{ success: boolean; error?: string }> {
    const instance = await instanceManager.get(instanceId);
    if (!instance) {
      return { success: false, error: `Instancia no encontrada: ${instanceId}` };
    }

    try {
      // Extract original base vanilla Minecraft version
      let vanillaVersion = instance.versionId;
      if (vanillaVersion.includes('fabric-loader-')) {
        const parts = vanillaVersion.split('-');
        vanillaVersion = parts[parts.length - 1]; // e.g. "1.20.4"
      } else if (vanillaVersion.includes('-forge-')) {
        vanillaVersion = vanillaVersion.split('-forge-')[0];
      } else if (vanillaVersion.includes('neoforge-')) {
        // Find vanilla version from instance configs or fallback
        vanillaVersion = '1.20.4';
      }

      await instanceManager.update(instanceId, {
        modLoader: 'vanilla',
        modLoaderVersion: undefined,
        versionId: vanillaVersion,
      });

      console.log(`[LoaderInstaller] Loader desinstalado de instancia "${instance.name}". Revertida a ${vanillaVersion}.`);
      return { success: true };
    } catch (err) {
      return { success: false, error: (err as Error).message };
    }
  }
}

export const loaderInstaller = new LoaderInstaller();

/**
 * Registers IPC handlers for mod loader installation.
 */
export function registerLoaderInstallerIpc(installer: LoaderInstaller = loaderInstaller): void {
  ipcMain.handle(
    'mods:installLoader',
    async (_event, instanceId: string, loader: string, version: string) => {
      try {
        return await installer.install(instanceId, loader as SupportedLoader, version);
      } catch (error) {
        console.error('[IPC mods:installLoader] Error:', error);
        return { success: false, error: (error as Error).message };
      }
    }
  );

  ipcMain.handle(
    'mods:getLoaderVersions',
    async (_event, loader: string, mcVersion: string) => {
      try {
        return await installer.getAvailableVersions(loader as SupportedLoader, mcVersion);
      } catch (error) {
        console.error('[IPC mods:getLoaderVersions] Error:', error);
        return [];
      }
    }
  );

  ipcMain.handle(
    'mods:uninstallLoader',
    async (_event, instanceId: string, loader?: string) => {
      try {
        return await installer.uninstall(instanceId, loader);
      } catch (error) {
        console.error('[IPC mods:uninstallLoader] Error:', error);
        return { success: false, error: (error as Error).message };
      }
    }
  );
}
