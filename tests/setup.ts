/**
 * NovaCraft Launcher - Vitest Setup File
 * Configures jsdom environment, mocks Electron APIs, sets up temporary isolated directories,
 * and handles post-test cleanup.
 */

import { vi, afterAll } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { JSDOM } from 'jsdom';

// 1. Configure jsdom environment
if (typeof window === 'undefined') {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: 'http://localhost:3000',
    pretendToBeVisual: true,
  });

  (globalThis as any).window = dom.window;
  (globalThis as any).document = dom.window.document;
  try {
    Object.defineProperty(globalThis, 'navigator', {
      value: dom.window.navigator,
      configurable: true,
      writable: true,
    });
  } catch {
    // Node.js 21+ has a built-in navigator
  }
  (globalThis as any).HTMLElement = dom.window.HTMLElement;
  (globalThis as any).customElements = dom.window.customElements;
}

// 2. Set up isolated temp directories for test data
export const testTempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'novacraft-test-'));
export const testUserDataDir = path.join(testTempDir, 'userData');
export const testAppDataDir = path.join(testTempDir, 'appData');

fs.mkdirSync(testUserDataDir, { recursive: true });
fs.mkdirSync(testAppDataDir, { recursive: true });

process.env.APPDATA = testAppDataDir;

// 3. Mock Electron APIs
vi.mock('electron', () => {
  const handleMap = new Map<string, Function>();
  const listenerMap = new Map<string, Function[]>();

  return {
    app: {
      isReady: vi.fn(() => true),
      getPath: vi.fn((name: string) => {
        if (name === 'userData') return testUserDataDir;
        if (name === 'temp') return testTempDir;
        if (name === 'appData') return testAppDataDir;
        return path.join(testTempDir, name);
      }),
      setPath: vi.fn(),
      getVersion: vi.fn(() => '1.0.0'),
      getName: vi.fn(() => 'NovaCraft Launcher'),
      quit: vi.fn(),
      exit: vi.fn(),
      whenReady: vi.fn().mockResolvedValue(true),
    },
    BrowserWindow: {
      getAllWindows: vi.fn(() => []),
      getFocusedWindow: vi.fn(() => null),
      fromWebContents: vi.fn(() => null),
    },
    ipcMain: {
      handle: vi.fn((channel: string, handler: Function) => {
        handleMap.set(channel, handler);
      }),
      on: vi.fn((channel: string, listener: Function) => {
        const existing = listenerMap.get(channel) || [];
        existing.push(listener);
        listenerMap.set(channel, existing);
      }),
      removeHandler: vi.fn((channel: string) => {
        handleMap.delete(channel);
      }),
      removeAllListeners: vi.fn((channel?: string) => {
        if (channel) {
          listenerMap.delete(channel);
        } else {
          listenerMap.clear();
        }
      }),
      emit: vi.fn((channel: string, ...args: unknown[]) => {
        const listeners = listenerMap.get(channel);
        if (listeners) {
          listeners.forEach((fn) => fn({}, ...args));
          return true;
        }
        return false;
      }),
    },
    safeStorage: {
      isEncryptionAvailable: vi.fn(() => true),
      encryptString: vi.fn((plainText: string) => Buffer.from(`encrypted:${plainText}`, 'utf-8')),
      decryptString: vi.fn((cipherBuffer: Buffer) => {
        const str = cipherBuffer.toString('utf-8');
        return str.replace(/^encrypted:/, '');
      }),
    },
    shell: {
      openPath: vi.fn().mockResolvedValue(''),
      openExternal: vi.fn().mockResolvedValue(undefined),
      showItemInFolder: vi.fn(),
    },
    dialog: {
      showOpenDialog: vi.fn().mockResolvedValue({ canceled: false, filePaths: [] }),
      showSaveDialog: vi.fn().mockResolvedValue({ canceled: false, filePath: '' }),
      showMessageBox: vi.fn().mockResolvedValue({ response: 0 }),
      showErrorBox: vi.fn(),
    },
  };
});

// 4. Clean up after all tests
afterAll(() => {
  try {
    if (fs.existsSync(testTempDir)) {
      fs.rmSync(testTempDir, { recursive: true, force: true });
    }
  } catch {
    // Suppress file lock errors on Windows during cleanup
  }
});
