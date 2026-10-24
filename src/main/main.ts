import { app, BrowserWindow, clipboard, ipcMain, session, shell } from 'electron';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { registerAuthIpc, getMicrosoftAuth } from './auth/microsoft';
import { registerOfflineIpc, getOfflineManager } from './auth/offline';
import { registerSettingsIpc, getSettingsStore } from './storage/store';
import { sanitizePath, validateUrl } from './security/validator';
import { SystemInfo } from '../shared/types';
import { registerAllMinecraftIpc } from './minecraft/index';
import { registerModsIpc } from './mods/index';
import { registerServersIpc } from './servers/manager';
import { registerWorldsIpc } from './worlds/manager';
import { registerSkinsIpc } from './skins/manager';
import type { MicrosoftAuth } from './auth/microsoft';

let mainWindow: BrowserWindow | null = null;

/**
 * Resolves the absolute path to the preload script.
 */
function resolvePreloadPath(): string {
  const candidates = [
    path.join(__dirname, '../preload/index.js'),
    path.join(__dirname, '../preload/index.mjs'),
    path.join(__dirname, '../preload/preload.js'),
    path.join(__dirname, 'preload.js'),
    path.resolve(__dirname, '../../out/preload/index.js'),
    path.resolve(__dirname, '../../dist/preload/preload.js'),
    path.resolve(__dirname, '../preload.js'),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  // Default build output path relative to dist/main/main.js
  return path.join(__dirname, '../preload/preload.js');
}

/**
 * Configures the Content Security Policy (CSP) headers for the renderer session.
 */
function setupSecurityHeaders(): void {
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [
          [
            "default-src 'self' data: blob:",
            // Scripts: allow self, inline for React, and localhost for Vite HMR
            "script-src 'self' 'unsafe-inline' 'unsafe-eval' http://localhost:*",
            // Styles: allow self and inline for Tailwind CSS and styled components
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
            "font-src 'self' data: https://fonts.gstatic.com",
            // Images: allow self, data URLs, blobs, and trusted Minecraft/skin servers
            "img-src 'self' data: blob: https://textures.minecraft.net https://*.minecraftservices.com https://launchercontent.mojang.com https://*.modrinth.com https://*.curseforge.com",
            // Network connects: allow self, local dev servers, and verified CDNs
            "connect-src 'self' http://localhost:* ws://localhost:* https://*.mojang.com https://*.minecraft.net https://*.minecraftservices.com https://*.microsoft.com https://*.xboxlive.com https://*.modrinth.com https://api.adoptium.net",
          ].join('; '),
        ],
      },
    });
  });
}

/**
 * Creates the primary application window with a borderless frameless window for custom titlebars.
 */
function createMainWindow(): BrowserWindow {
  const preloadPath = resolvePreloadPath();

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    frame: false, // Custom titlebar support
    show: false,
    backgroundColor: '#0f172a',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      preload: preloadPath,
    },
  });

  // Smoothly show window once ready to prevent white flash
  mainWindow.once('ready-to-show', () => {
    if (mainWindow) {
      mainWindow.show();
    }
  });

  // Track maximized state changes and broadcast to renderer
  mainWindow.on('maximize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window:maximizedChange', true);
    }
  });

  mainWindow.on('unmaximize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window:maximizedChange', false);
    }
  });

  // Intercept window open to securely open links in user's external browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (validateUrl(url)) {
      shell.openExternal(url);
    } else {
      console.warn(`[Security] Blocked external navigation to non-whitelisted URL: ${url}`);
    }
    return { action: 'deny' };
  });

  // Load Vite dev server URL in development or static index.html in production
  const devServerUrl = process.env.VITE_DEV_SERVER_URL || process.env.ELECTRON_RENDERER_URL;

  if (devServerUrl) {
    mainWindow.loadURL(devServerUrl);
    if (!app.isPackaged) {
      mainWindow.webContents.openDevTools({ mode: 'detach' });
    }
  } else {
    const prodPath = path.join(__dirname, '../renderer/index.html');
    if (fs.existsSync(prodPath)) {
      mainWindow.loadFile(prodPath);
    } else {
      // Fallback relative to root in development environments
      mainWindow.loadFile(path.resolve(__dirname, '../../dist/renderer/index.html')).catch(() => {
        mainWindow?.loadURL('http://localhost:5173');
      });
    }
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  return mainWindow;
}

/**
 * Registers window control IPC handlers (minimize, maximize/restore, close, query state).
 */
function registerWindowControlsIpc(): void {
  ipcMain.handle('window:minimize', async () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.minimize();
    }
  });

  ipcMain.handle('window:maximize', async () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMaximized()) {
        mainWindow.unmaximize();
      } else {
        mainWindow.maximize();
      }
    }
  });

  ipcMain.handle('window:close', async () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.close();
    }
  });

  ipcMain.handle('window:isMaximized', async () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      return mainWindow.isMaximized();
    }
    return false;
  });
}

/**
 * Registers system-level IPC handlers (hardware info, safe external URLs, safe folders).
 */
function registerSystemIpc(): void {
  ipcMain.handle('system:copyText', async (_event, text: string) => {
    if (typeof text !== 'string' || text.length > 100_000) {
      throw new Error('El texto es inválido o demasiado largo para copiar.');
    }
    clipboard.writeText(text);
  });

  ipcMain.handle('system:getInfo', async (): Promise<SystemInfo> => {
    const cpus = os.cpus();
    return {
      platform: process.platform,
      arch: process.arch,
      osVersion: `${os.type()} ${os.release()}`,
      totalMemoryBytes: os.totalmem(),
      freeMemoryBytes: os.freemem(),
      cpuModel: cpus.length > 0 ? cpus[0].model : 'Unknown CPU',
      cpuCores: cpus.length,
      electronVersion: process.versions.electron || '',
      chromeVersion: process.versions.chrome || '',
      nodeVersion: process.versions.node || '',
    };
  });

  ipcMain.handle('system:openFolder', async (_event, folderPath: string) => {
    if (!folderPath || typeof folderPath !== 'string') {
      throw new Error('Invalid folder path provided.');
    }

    const userDataDir = app.getPath('userData');
    const safeTarget = sanitizePath(userDataDir, folderPath);

    if (fs.existsSync(safeTarget)) {
      await shell.openPath(safeTarget);
    } else {
      // If folder does not exist, attempt to open userData
      await shell.openPath(userDataDir);
    }
  });

  ipcMain.handle('system:openExternal', async (_event, targetUrl: string) => {
    if (validateUrl(targetUrl)) {
      await shell.openExternal(targetUrl);
    } else {
      throw new Error(`[Security] Refused to open invalid or untrusted URL: ${targetUrl}`);
    }
  });
}

/**
 * Registers all domain-specific IPC handlers from real modules.
 */
function registerLauncherDomainIpc(microsoftAuth: MicrosoftAuth): void {
  // Register Minecraft core: versions, assets, downloads, java, instances, launcher
  registerAllMinecraftIpc(() => microsoftAuth.getLaunchAuthConfig());

  // Register mods: loader installer, mod manager, modpack manager
  registerModsIpc();

  // Register servers: add, list, delete, update, ping
  registerServersIpc();

  // Register worlds: list, backup, delete, restore
  registerWorldsIpc();
  registerSkinsIpc();
}

/**
 * Initializes the storage, registers all IPC domains, and mounts the main window.
 */
async function bootstrapApp(): Promise<void> {
  // Initialize persistent settings store
  const settingsStore = getSettingsStore();
  await settingsStore.init();

  const microsoftAuth = getMicrosoftAuth();
  const offlineManager = getOfflineManager();

  // Register all IPC handler domains
  registerWindowControlsIpc();
  registerSettingsIpc(settingsStore);
  registerAuthIpc(microsoftAuth);
  registerOfflineIpc(offlineManager);
  registerSystemIpc();
  registerLauncherDomainIpc(microsoftAuth);

  // Apply CSP headers
  setupSecurityHeaders();

  // Create primary window
  createMainWindow();
}

// Ensure single instance lock
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.focus();
    }
  });

  // Electron App Lifecycle Events
  app.whenReady().then(async () => {
    await bootstrapApp();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    // Standard desktop launcher behavior: terminate on all windows closed
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
