import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { app } from 'electron';
import {
  generateOfflineUuid,
  isValidMinecraftUsername,
  OfflineManager,
} from '../src/main/auth/offline';
import { SettingsStore } from '../src/main/storage/store';

describe('Offline Profile Management', () => {
  let tempDir: string;
  let settingsFile: string;
  let settingsStore: SettingsStore;
  let manager: OfflineManager;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'novacraft-offline-test-'));
    settingsFile = path.join(tempDir, 'settings.json');
    vi.mocked(app.getPath).mockReturnValue(tempDir);

    settingsStore = new SettingsStore(settingsFile);
    await settingsStore.init();
    manager = new OfflineManager(settingsStore);
  });

  afterEach(() => {
    try {
      if (fs.existsSync(tempDir)) {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    } catch {
      // Ignore Windows cleanup errors
    }
  });

  describe('generateOfflineUuid', () => {
    it('generates standard RFC 4122 UUID v3 format', () => {
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-3[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

      const steveUuid = generateOfflineUuid('Steve');
      expect(steveUuid).toMatch(uuidRegex);

      const alexUuid = generateOfflineUuid('Alex');
      expect(alexUuid).toMatch(uuidRegex);

      // Deterministic output: same username always generates same UUID
      expect(generateOfflineUuid('Steve')).toBe(steveUuid);
      expect(generateOfflineUuid('Alex')).toBe(alexUuid);
      expect(steveUuid).not.toBe(alexUuid);
    });
  });

  describe('isValidMinecraftUsername', () => {
    it('accepts valid 1-16 character alphanumeric and underscore usernames', () => {
      expect(isValidMinecraftUsername('Steve')).toBe(true);
      expect(isValidMinecraftUsername('Alex_99')).toBe(true);
      expect(isValidMinecraftUsername('a')).toBe(true);
      expect(isValidMinecraftUsername('1234567890123456')).toBe(true); // 16 chars
      expect(isValidMinecraftUsername('pro_gamer_2026')).toBe(true);
    });

    it('rejects invalid usernames', () => {
      expect(isValidMinecraftUsername('')).toBe(false);
      expect(isValidMinecraftUsername('12345678901234567')).toBe(false); // 17 chars
      expect(isValidMinecraftUsername('user with spaces')).toBe(false);
      expect(isValidMinecraftUsername('user@domain')).toBe(false);
      expect(isValidMinecraftUsername('bad-char$')).toBe(false);
      expect(isValidMinecraftUsername(null as any)).toBe(false);
      expect(isValidMinecraftUsername(undefined as any)).toBe(false);
    });
  });

  describe('OfflineManager', () => {
    it('creates profile with correct UUID v3 format and type offline', async () => {
      const result = await manager.createProfile('PlayerOne');

      expect(result.success).toBe(true);
      expect(result.profile).toBeDefined();

      const profile = result.profile!;
      expect(profile.username).toBe('PlayerOne');
      expect(profile.type).toBe('offline');

      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-3[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      expect(profile.uuid).toMatch(uuidRegex);
      expect(profile.id).toBe(profile.uuid);
      expect(profile.createdAt).toBeDefined();
      expect(profile.lastUsed).toBeDefined();
    });

    it('validates username format when creating profile', async () => {
      const invalidResult = await manager.createProfile('invalid name with spaces');
      expect(invalidResult.success).toBe(false);
      expect(invalidResult.code).toBe('INVALID_USERNAME');
      expect(invalidResult.profile).toBeUndefined();

      const tooLongResult = await manager.createProfile('moreThanSixteenCharsLong');
      expect(tooLongResult.success).toBe(false);
      expect(tooLongResult.code).toBe('INVALID_USERNAME');

      const emptyResult = await manager.createProfile('');
      expect(emptyResult.success).toBe(false);
      expect(emptyResult.code).toBe('INVALID_USERNAME');
    });

    it('rejects duplicate usernames', async () => {
      const first = await manager.createProfile('Steve');
      expect(first.success).toBe(true);

      // Attempting exact same username
      const duplicateExact = await manager.createProfile('Steve');
      expect(duplicateExact.success).toBe(false);
      expect(duplicateExact.code).toBe('DUPLICATE_USERNAME');
      expect(duplicateExact.error).toContain('Ya existe un perfil');

      // Attempting case-insensitive duplicate
      const duplicateCase = await manager.createProfile('steve');
      expect(duplicateCase.success).toBe(false);
      expect(duplicateCase.code).toBe('DUPLICATE_USERNAME');

      // Ensure only one profile was persisted
      const profiles = await manager.getProfiles();
      expect(profiles.length).toBe(1);
      expect(profiles[0].username).toBe('Steve');
    });

    it('returns all saved profiles with type strictly offline', async () => {
      await manager.createProfile('UserA');
      await manager.createProfile('UserB');
      await manager.createProfile('UserC');

      const all = await manager.getProfiles();
      expect(all.length).toBe(3);

      for (const p of all) {
        expect(p.type).toBe('offline');
        expect(typeof p.username).toBe('string');
        expect(typeof p.uuid).toBe('string');
      }

      const names = all.map((p) => p.username);
      expect(names).toEqual(['UserA', 'UserB', 'UserC']);
    });

    it('deletes offline profiles correctly by id or uuid', async () => {
      const p1 = await manager.createProfile('PlayerToKeep');
      const p2 = await manager.createProfile('PlayerToDelete');

      let list = await manager.getProfiles();
      expect(list.length).toBe(2);

      // Delete by UUID
      const deleted = await manager.deleteProfile(p2.profile!.uuid);
      expect(deleted).toBe(true);

      list = await manager.getProfiles();
      expect(list.length).toBe(1);
      expect(list[0].username).toBe('PlayerToKeep');

      // Deleting non-existent profile returns false
      const notFound = await manager.deleteProfile('non-existent-uuid');
      expect(notFound).toBe(false);
      expect(list.length).toBe(1);

      // Deleting with empty id returns false
      const emptyDel = await manager.deleteProfile('');
      expect(emptyDel).toBe(false);
    });
  });
});
