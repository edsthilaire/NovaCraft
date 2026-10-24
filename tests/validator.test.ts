import { describe, it, expect } from 'vitest';
import path from 'path';
import {
  sanitizePath,
  validateUrl,
  sanitizeInput,
  ALLOWED_DOMAINS,
} from '../src/main/security/validator';

describe('Security Validator', () => {
  describe('sanitizePath', () => {
    const baseDir = path.resolve('C:/novacraft/launcher');

    it('allows valid relative paths within base directory', () => {
      const p1 = sanitizePath(baseDir, 'instances/default');
      expect(p1).toBe(path.resolve(baseDir, 'instances/default'));

      const p2 = sanitizePath(baseDir, 'mods/sodium.jar');
      expect(p2).toBe(path.resolve(baseDir, 'mods/sodium.jar'));

      const p3 = sanitizePath(baseDir, './settings.json');
      expect(p3).toBe(path.resolve(baseDir, 'settings.json'));

      const p4 = sanitizePath(baseDir, 'assets/indexes/1.20.json');
      expect(p4).toBe(path.resolve(baseDir, 'assets/indexes/1.20.json'));
    });

    it('blocks directory traversal attempts using ../', () => {
      expect(() => sanitizePath(baseDir, '../outside')).toThrow(/Path traversal detected/);
      expect(() => sanitizePath(baseDir, '../../Windows/System32')).toThrow(/Path traversal detected/);
      expect(() => sanitizePath(baseDir, 'instances/../../sensitive')).toThrow(/Path traversal detected/);
      expect(() => sanitizePath(baseDir, '..\\..\\Windows')).toThrow(/Path traversal detected/);
    });

    it('blocks absolute paths outside base directory', () => {
      expect(() => sanitizePath(baseDir, 'C:/Windows/System32')).toThrow(/Path traversal detected/);
      expect(() => sanitizePath(baseDir, 'D:/other-drive/folder')).toThrow(/Path traversal detected/);
      expect(() => sanitizePath(baseDir, '/etc/passwd')).toThrow(/Path traversal detected/);
    });

    it('throws when basePath is empty or invalid', () => {
      expect(() => sanitizePath('', 'subfolder')).toThrow('Base path must be a non-empty string.');
      expect(() => sanitizePath(null as any, 'subfolder')).toThrow('Base path must be a non-empty string.');
    });

    it('throws when userPath is not a string', () => {
      expect(() => sanitizePath(baseDir, null as any)).toThrow('User path must be a valid string.');
      expect(() => sanitizePath(baseDir, 123 as any)).toThrow('User path must be a valid string.');
    });
  });

  describe('validateUrl', () => {
    it('accepts allowed HTTPS domains and subdomains', () => {
      expect(validateUrl('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json')).toBe(true);
      expect(validateUrl('https://resources.download.minecraft.net/123')).toBe(true);
      expect(validateUrl('https://login.live.com/oauth20_authorize.srf')).toBe(true);
      expect(validateUrl('https://api.adoptium.net/v3/binary/latest/21/ga/windows/x64/jdk/hotspot/normal/eclipse')).toBe(true);
      expect(validateUrl('https://modrinth.com/api/v2/project/sodium')).toBe(true);
      expect(validateUrl('https://raw.githubusercontent.com/user/repo/main/mod.jar')).toBe(true);
      expect(validateUrl('https://maven.minecraftforge.net/net/minecraftforge/forge/index.html')).toBe(true);
      expect(validateUrl('https://fabricmc.net/use/installer/')).toBe(true);
    });

    it('rejects unencrypted HTTP URLs for allowed domains', () => {
      expect(validateUrl('http://mojang.com')).toBe(false);
      expect(validateUrl('http://piston-meta.mojang.com/version_manifest.json')).toBe(false);
      expect(validateUrl('http://minecraft.net')).toBe(false);
      expect(validateUrl('http://adoptium.net')).toBe(false);
    });

    it('rejects unknown or untrusted domains', () => {
      expect(validateUrl('https://malicious-site.com/payload.jar')).toBe(false);
      expect(validateUrl('https://evil-mojang.com/download')).toBe(false);
      expect(validateUrl('https://google.com')).toBe(false);
      expect(validateUrl('https://attacker.net/mojang.com')).toBe(false);
    });

    it('rejects non-URL strings, invalid protocols, or malformed inputs', () => {
      expect(validateUrl('')).toBe(false);
      expect(validateUrl('   ')).toBe(false);
      expect(validateUrl('not-a-url')).toBe(false);
      expect(validateUrl('ftp://mojang.com')).toBe(false);
      expect(validateUrl('file:///C:/secret.txt')).toBe(false);
      expect(validateUrl('javascript:alert(1)')).toBe(false);
      expect(validateUrl(null as any)).toBe(false);
      expect(validateUrl(undefined as any)).toBe(false);
      expect(validateUrl(12345 as any)).toBe(false);
    });

    it('exposes ALLOWED_DOMAINS constant', () => {
      expect(ALLOWED_DOMAINS).toContain('mojang.com');
      expect(ALLOWED_DOMAINS).toContain('minecraft.net');
      expect(ALLOWED_DOMAINS).toContain('microsoft.com');
      expect(ALLOWED_DOMAINS).toContain('modrinth.com');
      expect(ALLOWED_DOMAINS).toContain('adoptium.net');
    });
  });

  describe('sanitizeInput', () => {
    it('strips non-printable ASCII and DEL control characters', () => {
      const dirty = 'Hello\x00\x01\x02\x07\x08\x1bWorld\x7f\x9f';
      const clean = sanitizeInput(dirty);
      expect(clean).toBe('HelloWorld');
    });

    it('strips newlines and carriage returns as control characters', () => {
      const multiLine = 'First Line\r\nSecond Line\tTabbed';
      const clean = sanitizeInput(multiLine);
      expect(clean).toBe('First LineSecond LineTabbed');
    });

    it('respects maximum length constraints and trims whitespace', () => {
      const longInput = '   123456789012345   ';
      const clean = sanitizeInput(longInput, 10);
      expect(clean).toBe('1234567890');
      expect(clean.length).toBe(10);
    });

    it('handles null, undefined, numbers, and empty values gracefully', () => {
      expect(sanitizeInput(null)).toBe('');
      expect(sanitizeInput(undefined)).toBe('');
      expect(sanitizeInput('')).toBe('');
      expect(sanitizeInput(12345)).toBe('12345');
      expect(sanitizeInput(true)).toBe('true');
    });

    it('uses default max length of 255 when unspecified', () => {
      const largeString = 'a'.repeat(300);
      const sanitized = sanitizeInput(largeString);
      expect(sanitized.length).toBe(255);
    });
  });
});
