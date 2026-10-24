/**
 * NovaCraft Launcher - Java Runtime Detector & Manager
 * Searches common directories and PATH for Java installations, validates versions,
 * resolves recommended Java versions per Minecraft release, and persists user choices.
 */

import * as fs from 'fs';
import * as path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { ipcMain } from 'electron';
import { JavaInstallation, JavaValidationResult } from '../minecraft/types';
import { getUserDataDir, getSettingsPath, ensureDir } from '../minecraft/paths';
function execFileAsync(
  file: string,
  args: string[],
  options: any
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(file, args, options, (error, stdout, stderr) => {
      if (error) {
        reject(error);
      } else {
        resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
      }
    });
  });
}
/**
 * Parses raw java -version output to extract the version string and major version number.
 */
export function parseJavaVersion(output: string): { versionStr: string; majorVersion: number } {
  const versionMatch =
    output.match(/(?:java|openjdk) version "([^"]+)"/i) ||
    output.match(/version "([^"]+)"/i) ||
    output.match(/(?:java|openjdk) version ([^\s\r\n]+)/i);

  const versionStr = versionMatch ? versionMatch[1] : 'Desconocida';

  let majorVersion = 0;
  if (versionStr.startsWith('1.')) {
    const parts = versionStr.split('.');
    majorVersion = parseInt(parts[1], 10) || 8;
  } else {
    const parts = versionStr.split('.');
    majorVersion = parseInt(parts[0], 10) || 0;
  }

  return { versionStr, majorVersion };
}

/**
 * Validates a java executable path and extracts its version, architecture, and vendor.
 */
export async function validateJava(executablePath: string): Promise<JavaValidationResult> {
  let targetPath = executablePath.trim();
  if (!targetPath) {
    return { valid: false, error: 'La ruta de Java no puede estar vacía' };
  }

  // Auto-append .exe on Windows if omitted
  if (process.platform === 'win32' && !targetPath.toLowerCase().endsWith('.exe')) {
    if (fs.existsSync(`${targetPath}.exe`)) {
      targetPath = `${targetPath}.exe`;
    }
  }

  if (!fs.existsSync(targetPath)) {
    return { valid: false, error: `El archivo ejecutable no existe: ${targetPath}` };
  }

  try {
    // java -version prints to stderr on standard JVMs
    const { stdout, stderr } = await execFileAsync(targetPath, ['-version'], {
      timeout: 10000,
      windowsHide: true,
    });

    const output = `${stdout}\n${stderr}`;
    if (!output.trim()) {
      return { valid: false, error: 'No se obtuvo respuesta del ejecutable de Java' };
    }

    const { versionStr, majorVersion } = parseJavaVersion(output);

    // Architecture
    const is64Bit =
      output.includes('64-Bit') ||
      output.includes('64-bit') ||
      output.includes('x86_64') ||
      output.includes('amd64') ||
      output.includes('aarch64') ||
      output.includes('arm64');

    const isArm = output.includes('aarch64') || output.includes('arm64');
    const arch = isArm ? 'arm64' : is64Bit ? 'x64' : 'x86';

    // Vendor detection
    let vendor = 'OpenJDK';
    const lowerOutput = output.toLowerCase();

    if (lowerOutput.includes('adoptium') || lowerOutput.includes('temurin')) {
      vendor = 'Eclipse Adoptium';
    } else if (lowerOutput.includes('microsoft')) {
      vendor = 'Microsoft';
    } else if (lowerOutput.includes('oracle') || lowerOutput.includes('java(tm)')) {
      vendor = 'Oracle Corporation';
    } else if (lowerOutput.includes('corretto') || lowerOutput.includes('amazon')) {
      vendor = 'Amazon Corretto';
    } else if (lowerOutput.includes('zulu') || lowerOutput.includes('azul')) {
      vendor = 'Azul Systems (Zulu)';
    } else if (lowerOutput.includes('bellsoft') || lowerOutput.includes('liberica')) {
      vendor = 'BellSoft Liberica';
    } else if (lowerOutput.includes('semeru') || lowerOutput.includes('ibm')) {
      vendor = 'IBM Semeru';
    } else if (lowerOutput.includes('graalvm')) {
      vendor = 'GraalVM';
    }

    return {
      valid: true,
      installation: {
        path: targetPath,
        version: versionStr,
        majorVersion,
        arch,
        vendor,
        is64Bit,
      },
    };
  } catch (error) {
    return {
      valid: false,
      error: `Error al ejecutar ${targetPath}: ${(error as Error).message}`,
    };
  }
}

/**
 * Searches the host machine for installed Java runtimes.
 */
export async function detectJava(): Promise<JavaInstallation[]> {
  const candidatePaths = new Set<string>();
  const isWindows = process.platform === 'win32';
  const exeName = isWindows ? 'java.exe' : 'java';

  // 1. Check JAVA_HOME environment variable
  const javaHome = process.env.JAVA_HOME;
  if (javaHome) {
    const javaBin = path.join(javaHome, 'bin', exeName);
    if (fs.existsSync(javaBin)) {
      candidatePaths.add(path.resolve(javaBin));
    }
  }

  // 2. Check PATH environment variable
  const pathEnv = process.env.PATH || '';
  const pathSeparator = isWindows ? ';' : ':';
  const pathDirs = pathEnv.split(pathSeparator).map((p) => p.trim()).filter(Boolean);

  for (const dir of pathDirs) {
    const javaBin = path.join(dir, exeName);
    if (fs.existsSync(javaBin)) {
      candidatePaths.add(path.resolve(javaBin));
    }
  }

  // 3. Search common Windows installation directories
  if (isWindows) {
    const commonRoots = [
      'C:\\Program Files\\Java',
      'C:\\Program Files\\Eclipse Adoptium',
      'C:\\Program Files\\Microsoft',
      'C:\\Program Files\\BellSoft',
      'C:\\Program Files\\Zulu',
      'C:\\Program Files\\Amazon Corretto',
      'C:\\Program Files (x86)\\Java',
      'C:\\Program Files (x86)\\Eclipse Adoptium',
      path.join(process.env.LOCALAPPDATA || 'C:\\', 'Programs', 'Eclipse Adoptium'),
      path.join(process.env.LOCALAPPDATA || 'C:\\', 'Programs', 'Java'),
    ];

    for (const root of commonRoots) {
      if (!fs.existsSync(root)) continue;

      try {
        const subDirs = await fs.promises.readdir(root, { withFileTypes: true });
        for (const sub of subDirs) {
          if (!sub.isDirectory()) continue;

          // Standard layout: root/<jdk-folder>/bin/java.exe
          const javaBin = path.join(root, sub.name, 'bin', exeName);
          if (fs.existsSync(javaBin)) {
            candidatePaths.add(path.resolve(javaBin));
          }

          // Nested jre layout: root/<jdk-folder>/jre/bin/java.exe
          const jreBin = path.join(root, sub.name, 'jre', 'bin', exeName);
          if (fs.existsSync(jreBin)) {
            candidatePaths.add(path.resolve(jreBin));
          }
        }
      } catch {
        // Ignore folder access permission errors
      }
    }
  } else {
    // Linux / macOS standard paths
    const unixSearchDirs = [
      '/usr/bin',
      '/usr/local/bin',
      '/usr/lib/jvm',
      '/Library/Java/JavaVirtualMachines',
    ];

    for (const root of unixSearchDirs) {
      if (!fs.existsSync(root)) continue;

      try {
        const subDirs = await fs.promises.readdir(root, { withFileTypes: true });
        for (const sub of subDirs) {
          const directBin = path.join(root, sub.name, 'bin', exeName);
          if (fs.existsSync(directBin)) {
            candidatePaths.add(path.resolve(directBin));
          }

          // macOS layout: Contents/Home/bin/java
          const macHomeBin = path.join(root, sub.name, 'Contents', 'Home', 'bin', exeName);
          if (fs.existsSync(macHomeBin)) {
            candidatePaths.add(path.resolve(macHomeBin));
          }
        }
      } catch {
        // Ignore access error
      }
    }
  }

  // 4. Launcher's internal runtime directory
  const launcherRuntimeDir = path.join(getUserDataDir(), 'runtime');
  if (fs.existsSync(launcherRuntimeDir)) {
    try {
      const subDirs = await fs.promises.readdir(launcherRuntimeDir, { withFileTypes: true });
      for (const sub of subDirs) {
        if (!sub.isDirectory()) continue;
        const candidate = path.join(launcherRuntimeDir, sub.name, 'bin', exeName);
        if (fs.existsSync(candidate)) {
          candidatePaths.add(path.resolve(candidate));
        }
      }
    } catch {
      // Ignore
    }
  }

  // Validate all discovered candidates concurrently
  const results: JavaInstallation[] = [];
  const checkedRealPaths = new Set<string>();

  for (const candidate of candidatePaths) {
    try {
      const realPath = fs.realpathSync(candidate);
      const normalizedKey = isWindows ? realPath.toLowerCase() : realPath;
      if (checkedRealPaths.has(normalizedKey)) {
        continue;
      }
      checkedRealPaths.add(normalizedKey);

      const validation = await validateJava(candidate);
      if (validation.valid && validation.installation) {
        results.push(validation.installation);
      }
    } catch {
      // Ignore invalid candidates
    }
  }

  // Sort by majorVersion descending (newer versions first)
  results.sort((a, b) => b.majorVersion - a.majorVersion);

  return results;
}

/**
 * Returns the recommended major Java version for a given Minecraft version string.
 *
 * Rules:
 * - MC 1.20.5+: Java 21
 * - MC 26+: Java 25 (unless the version metadata says otherwise)
 * - MC 1.17 - 1.20.4: Java 17
 * - MC 1.12 - 1.16.5: Java 8
 * - MC < 1.12: Java 8
 */
export function getRecommendedJava(minecraftVersion: string): number {
  if (!minecraftVersion) {
    return 17;
  }

  // Handle snapshot versions (e.g. "24w14a", "23w51b", "1.20.5-pre1")
  if (/^\d{2}w\d{2}[a-z]$/i.test(minecraftVersion)) {
    const yearMatch = minecraftVersion.match(/^(\d{2})w/i);
    const year = yearMatch ? parseInt(yearMatch[1], 10) : 24;
    return year >= 24 ? 21 : 17;
  }

  const match = minecraftVersion.match(/^(\d+)\.(\d+)(?:\.(\d+))?/);
  if (!match) {
    return 17; // Safe default for modern versions
  }

  const major = parseInt(match[1], 10);
  const minor = parseInt(match[2], 10);
  const patch = match[3] ? parseInt(match[3], 10) : 0;

  if (major === 1) {
    if (minor > 20 || (minor === 20 && patch >= 5)) {
      return 21;
    }
    if (minor >= 17) {
      return 17;
    }
    if (minor >= 12) {
      return 8;
    }
    return 8;
  }

  if (major >= 26) {
    return 25;
  }

  if (major >= 2) {
    return 21;
  }

  return 8;
}

/**
 * Persists the user-selected Java path into launcher settings.
 */
export async function setJavaPath(javaPath: string): Promise<void> {
  const validation = await validateJava(javaPath);
  if (!validation.valid) {
    throw new Error(`La ruta de Java especificada no es válida: ${validation.error}`);
  }

  const settingsFile = getSettingsPath();
  await ensureDir(path.dirname(settingsFile));

  let settings: Record<string, unknown> = {};
  try {
    if (fs.existsSync(settingsFile)) {
      const raw = await fs.promises.readFile(settingsFile, 'utf-8');
      settings = JSON.parse(raw);
    }
  } catch {
    settings = {};
  }

  settings.javaPath = javaPath;
  await fs.promises.writeFile(settingsFile, JSON.stringify(settings, null, 2), 'utf-8');
}

/**
 * Retrieves the user-saved Java path, if set and valid.
 */
export async function getSavedJavaPath(): Promise<string | null> {
  const settingsFile = getSettingsPath();
  try {
    if (fs.existsSync(settingsFile)) {
      const raw = await fs.promises.readFile(settingsFile, 'utf-8');
      const settings = JSON.parse(raw);
      if (typeof settings.javaPath === 'string' && fs.existsSync(settings.javaPath)) {
        return settings.javaPath;
      }
    }
  } catch {
    // Return null on failure
  }
  return null;
}

/**
 * Registers Electron IPC handlers for Java detection and validation.
 */
export function registerJavaIpc(): void {
  ipcMain.handle('java:detect', async () => {
    try {
      return await detectJava();
    } catch (error) {
      console.error('[IPC java:detect] Error:', error);
      throw error;
    }
  });

  ipcMain.handle('java:getInstalled', async () => {
    try {
      return await detectJava();
    } catch (error) {
      console.error('[IPC java:getInstalled] Error:', error);
      throw error;
    }
  });

  ipcMain.handle('java:validate', async (_event, path: string) => {
    try {
      return await validateJava(path);
    } catch (error) {
      console.error(`[IPC java:validate] Error validando ${path}:`, error);
      return { valid: false, error: (error as Error).message };
    }
  });

  ipcMain.handle('java:setPath', async (_event, path: string) => {
    try {
      await setJavaPath(path);
      return { success: true, path };
    } catch (error) {
      console.error('[IPC java:setPath] Error:', error);
      throw error;
    }
  });
}
