import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as child_process from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import {
  getRecommendedJava,
  parseJavaVersion,
  validateJava,
} from '../src/main/java/detector';

// Mock child_process module
vi.mock('child_process', () => {
  return {
    exec: vi.fn(),
    execFile: vi.fn(),
  };
});

describe('Java Runtime Detector', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'novacraft-java-test-'));
    vi.clearAllMocks();
  });

  afterEach(() => {
    try {
      if (fs.existsSync(tempDir)) {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    } catch {
      // Ignore cleanup error
    }
  });

  describe('getRecommendedJava', () => {
    it('returns Java 21 for modern versions (MC 1.20.5+ and 1.21)', () => {
      expect(getRecommendedJava('1.21')).toBe(21);
      expect(getRecommendedJava('1.21.1')).toBe(21);
      expect(getRecommendedJava('1.20.5')).toBe(21);
      expect(getRecommendedJava('1.20.6')).toBe(21);
      expect(getRecommendedJava('2.0.0')).toBe(21);
    });

    it('returns Java 25 for the new 26.x release line', () => {
      expect(getRecommendedJava('26.1')).toBe(25);
      expect(getRecommendedJava('26.3')).toBe(25);
    });

    it('returns Java 17 for intermediate versions (MC 1.17 to 1.20.4)', () => {
      expect(getRecommendedJava('1.18')).toBe(17);
      expect(getRecommendedJava('1.18.2')).toBe(17);
      expect(getRecommendedJava('1.19.4')).toBe(17);
      expect(getRecommendedJava('1.20.4')).toBe(17);
      expect(getRecommendedJava('1.17')).toBe(17);
      expect(getRecommendedJava('1.17.1')).toBe(17);
    });

    it('returns Java 8 for legacy versions (MC 1.12 to 1.16.5)', () => {
      expect(getRecommendedJava('1.12')).toBe(8);
      expect(getRecommendedJava('1.12.2')).toBe(8);
      expect(getRecommendedJava('1.16.5')).toBe(8);
      expect(getRecommendedJava('1.15.2')).toBe(8);
      expect(getRecommendedJava('1.14.4')).toBe(8);
    });

    it('returns Java 8 for classic versions (MC 1.7.10 and older)', () => {
      expect(getRecommendedJava('1.7.10')).toBe(8);
      expect(getRecommendedJava('1.6.4')).toBe(8);
      expect(getRecommendedJava('1.5.2')).toBe(8);
    });

    it('handles snapshot versions correctly', () => {
      expect(getRecommendedJava('24w14a')).toBe(21);
      expect(getRecommendedJava('23w51b')).toBe(17);
    });

    it('returns safe default for empty or invalid version strings', () => {
      expect(getRecommendedJava('')).toBe(17);
      expect(getRecommendedJava('unknown')).toBe(17);
    });
  });

  describe('parseJavaVersion', () => {
    it('extracts Java 21 OpenJDK version correctly', () => {
      const output = `openjdk version "21.0.2" 2024-01-16 LTS
OpenJDK Runtime Environment Temurin-21.0.2+13 (build 21.0.2+13)
OpenJDK 64-Bit Server VM Temurin-21.0.2+13 (build 21.0.2+13, mixed mode, sharing)`;

      const parsed = parseJavaVersion(output);
      expect(parsed.versionStr).toBe('21.0.2');
      expect(parsed.majorVersion).toBe(21);
    });

    it('extracts Java 17 Oracle JDK version correctly', () => {
      const output = `java version "17.0.9" 2023-10-17 LTS
Java(TM) SE Runtime Environment (build 17.0.9+11-LTS-201)
Java HotSpot(TM) 64-Bit Server VM (build 17.0.9+11-LTS-201, mixed mode, sharing)`;

      const parsed = parseJavaVersion(output);
      expect(parsed.versionStr).toBe('17.0.9');
      expect(parsed.majorVersion).toBe(17);
    });

    it('extracts legacy Java 8 (1.8) version correctly', () => {
      const output = `java version "1.8.0_391"
Java(TM) SE Runtime Environment (build 1.8.0_391-b13)
Java HotSpot(TM) 64-Bit Server VM (build 25.391-b13, mixed mode)`;

      const parsed = parseJavaVersion(output);
      expect(parsed.versionStr).toBe('1.8.0_391');
      expect(parsed.majorVersion).toBe(8);
    });

    it('handles unquoted version output format', () => {
      const output = 'openjdk version 21.0.1 2023-10-17';
      const parsed = parseJavaVersion(output);
      expect(parsed.versionStr).toBe('21.0.1');
      expect(parsed.majorVersion).toBe(21);
    });

    it('handles unknown or unrecognizable version outputs', () => {
      const parsed = parseJavaVersion('completely unexpected garbage');
      expect(parsed.versionStr).toBe('Desconocida');
      expect(parsed.majorVersion).toBe(0);
    });
  });

  describe('validateJava', () => {
    it('returns invalid for empty or whitespace-only paths', async () => {
      const emptyResult = await validateJava('');
      expect(emptyResult.valid).toBe(false);
      expect(emptyResult.error).toContain('La ruta de Java no puede estar vacía');

      const whitespaceResult = await validateJava('   ');
      expect(whitespaceResult.valid).toBe(false);
    });

    it('returns invalid when executable file does not exist on disk', async () => {
      const fakePath = path.join(tempDir, 'does-not-exist', 'java.exe');
      const result = await validateJava(fakePath);
      expect(result.valid).toBe(false);
      expect(result.error).toContain('El archivo ejecutable no existe');
    });

    it('validates existing Java binary and detects vendor and architecture', async () => {
      const dummyJava = path.join(tempDir, 'java.exe');
      fs.writeFileSync(dummyJava, 'mock-binary');

      const adoptiumOutput = `openjdk version "21.0.2" 2024-01-16 LTS
OpenJDK Runtime Environment Temurin-21.0.2+13 (build 21.0.2+13)
OpenJDK 64-Bit Server VM Temurin-21.0.2+13 (build 21.0.2+13, mixed mode, sharing)`;

      vi.mocked(child_process.execFile).mockImplementation(
        ((_cmd: string, _args: string[], _opts: any, cb: any) => {
          if (typeof _opts === 'function') {
            cb = _opts;
          }
          cb(null, '', adoptiumOutput);
        }) as any
      );

      const result = await validateJava(dummyJava);

      expect(result.valid).toBe(true);
      expect(result.installation).toBeDefined();
      expect(result.installation?.version).toBe('21.0.2');
      expect(result.installation?.majorVersion).toBe(21);
      expect(result.installation?.is64Bit).toBe(true);
      expect(result.installation?.arch).toBe('x64');
      expect(result.installation?.vendor).toBe('Eclipse Adoptium');
    });

    it('identifies Microsoft OpenJDK vendor', async () => {
      const dummyJava = path.join(tempDir, 'java.exe');
      fs.writeFileSync(dummyJava, 'mock-binary');

      const msOutput = `openjdk version "17.0.8" 2023-07-18 LTS
OpenJDK Runtime Environment Microsoft-8032737 (build 17.0.8+7-LTS)
OpenJDK 64-Bit Server VM Microsoft-8032737 (build 17.0.8+7-LTS, mixed mode, sharing)`;

      vi.mocked(child_process.execFile).mockImplementation(
        ((_cmd: string, _args: string[], _opts: any, cb: any) => {
          if (typeof _opts === 'function') {
            cb = _opts;
          }
          cb(null, '', msOutput);
        }) as any
      );

      const result = await validateJava(dummyJava);

      expect(result.valid).toBe(true);
      expect(result.installation?.vendor).toBe('Microsoft');
      expect(result.installation?.majorVersion).toBe(17);
    });

    it('returns invalid if Java executable fails execution', async () => {
      const dummyJava = path.join(tempDir, 'broken-java.exe');
      fs.writeFileSync(dummyJava, 'broken');

      vi.mocked(child_process.execFile).mockImplementation(
        ((_cmd: string, _args: string[], _opts: any, cb: any) => {
          if (typeof _opts === 'function') {
            cb = _opts;
          }
          cb(new Error('Process crashed with exit code 1'), '', '');
        }) as any
      );

      const result = await validateJava(dummyJava);
      expect(result.valid).toBe(false);
      expect(result.error).toContain('Error al ejecutar');
    });
  });
});
