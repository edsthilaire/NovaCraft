import { ipcMain } from 'electron';
import crypto from 'crypto';
import { OfflineProfile, OfflineProfileResult } from '../../shared/types';
import { getSettingsStore, SettingsStore } from '../storage/store';
import { sanitizeInput } from '../security/validator';

/**
 * Generates a Minecraft offline player UUID (version 3 MD5) matching Java's:
 * UUID.nameUUIDFromBytes(("OfflinePlayer:" + username).getBytes(StandardCharsets.UTF_8))
 *
 * @param username - Player's chosen offline username.
 * @returns Standard 8-4-4-4-12 RFC 4122 formatted UUID string.
 */
export function generateOfflineUuid(username: string): string {
  const input = `OfflinePlayer:${username}`;
  const md5Buffer = crypto.createHash('md5').update(input, 'utf8').digest();

  // Set version 3 (UUIDv3 MD5)
  md5Buffer[6] = (md5Buffer[6] & 0x0f) | 0x30;
  // Set variant to RFC 4122
  md5Buffer[8] = (md5Buffer[8] & 0x3f) | 0x80;

  const hex = md5Buffer.toString('hex');
  return [
    hex.substring(0, 8),
    hex.substring(8, 12),
    hex.substring(12, 16),
    hex.substring(16, 20),
    hex.substring(20, 32),
  ].join('-');
}

/**
 * Validates Minecraft username format according to game specifications.
 * Allows 1-16 characters containing [a-zA-Z0-9_].
 */
export function isValidMinecraftUsername(username: string): boolean {
  if (!username || typeof username !== 'string') {
    return false;
  }
  return /^[a-zA-Z0-9_]{1,16}$/.test(username);
}

/**
 * Offline profile manager for non-authenticated local gameplay.
 * Offline profiles are strictly segregated and tagged with type: 'offline'.
 */
export class OfflineManager {
  private settingsStore: SettingsStore;

  constructor(settingsStore?: SettingsStore) {
    this.settingsStore = settingsStore || getSettingsStore();
  }

  /**
   * Creates or updates an offline profile.
   *
   * @param username - The desired offline player name.
   */
  public async createProfile(username: string): Promise<OfflineProfileResult> {
    if (!isValidMinecraftUsername(username)) {
      return {
        success: false,
        error:
          'El nombre de usuario offline es inválido. Debe contener entre 1 y 16 caracteres alfanuméricos o guiones bajos.',
        code: 'INVALID_USERNAME',
      };
    }

    const cleanUsername = sanitizeInput(username, 16);

    try {
      const offlineUuid = generateOfflineUuid(cleanUsername);
      const profiles = await this.getProfiles();

      // Check if profile with this name or UUID already exists
      const existingIndex = profiles.findIndex(
        (p) => p.username.toLowerCase() === cleanUsername.toLowerCase() || p.uuid === offlineUuid
      );

      if (existingIndex >= 0) {
        return {
          success: false,
          error: 'Ya existe un perfil offline con ese nombre de usuario.',
          code: 'DUPLICATE_USERNAME',
        };
      }

      const now = new Date().toISOString();
      const profile: OfflineProfile = {
        id: offlineUuid,
        uuid: offlineUuid,
        username: cleanUsername,
        type: 'offline', // Explicitly marked as offline
        createdAt: now,
        lastUsed: now,
      };

      profiles.push(profile);
      await this.settingsStore.set('offlineProfiles', profiles);

      return {
        success: true,
        profile,
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        success: false,
        error: `Error al crear el perfil offline: ${msg}`,
        code: 'OFFLINE_CREATE_FAILED',
      };
    }
  }

  /**
   * Retrieves all saved offline profiles.
   */
  public async getProfiles(): Promise<OfflineProfile[]> {
    const stored = this.settingsStore.get<OfflineProfile[]>('offlineProfiles', []);
    if (!Array.isArray(stored)) {
      return [];
    }

    // Ensure all returned profiles are strictly offline
    return stored.map((p) => ({
      id: p.id || p.uuid,
      uuid: p.uuid,
      username: p.username,
      type: 'offline',
      createdAt: p.createdAt || new Date().toISOString(),
      lastUsed: p.lastUsed || new Date().toISOString(),
    }));
  }

  /**
   * Deletes an offline profile by ID or UUID.
   *
   * @param id - The offline UUID or ID to delete.
   */
  public async deleteProfile(id: string): Promise<boolean> {
    if (!id || typeof id !== 'string') {
      return false;
    }

    const cleanId = sanitizeInput(id, 64);
    const profiles = await this.getProfiles();
    const initialLength = profiles.length;

    const filtered = profiles.filter((p) => p.id !== cleanId && p.uuid !== cleanId);

    if (filtered.length !== initialLength) {
      await this.settingsStore.set('offlineProfiles', filtered);
      return true;
    }

    return false;
  }
}

// Singleton OfflineManager instance
let offlineInstance: OfflineManager | null = null;

export function getOfflineManager(): OfflineManager {
  if (!offlineInstance) {
    offlineInstance = new OfflineManager();
  }
  return offlineInstance;
}

/**
 * Registers IPC handlers for offline profile management.
 */
export function registerOfflineIpc(manager?: OfflineManager): void {
  const targetManager = manager || getOfflineManager();

  ipcMain.handle('offline:create', async (_event, username: string) => {
    return targetManager.createProfile(username);
  });

  ipcMain.handle('offline:getAll', async () => {
    return targetManager.getProfiles();
  });

  ipcMain.handle('offline:delete', async (_event, id: string) => {
    return targetManager.deleteProfile(id);
  });
}
