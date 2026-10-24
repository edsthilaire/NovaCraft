import { existsSync } from 'fs';
import { promisify } from 'util';
import { execFile } from 'child_process';
import { describe, expect, it, vi } from 'vitest';
import { ensureJavaRuntime } from '../src/main/java/runtime-manager';

const execFileAsync = promisify(execFile);

describe.skipIf(process.env.NOVACRAFT_LIVE_JAVA_TEST !== '1')('Temurin runtime live download', () => {
  it('downloads, verifies, installs, and reuses the required Java 25 runtime', async () => {
    const progress = vi.fn();
    const javaPath = await ensureJavaRuntime(25, progress);
    expect(existsSync(javaPath)).toBe(true);

    const output = await execFileAsync(javaPath, ['-version']);
    expect(`${output.stdout}\n${output.stderr}`).toMatch(/version "25\./);
    expect(progress).toHaveBeenCalledWith(expect.objectContaining({ stage: 'verifying', majorVersion: 25 }));
    expect(progress).toHaveBeenCalledWith(expect.objectContaining({ stage: 'installing', majorVersion: 25 }));

    const eventCount = progress.mock.calls.length;
    expect(await ensureJavaRuntime(25, progress)).toBe(javaPath);
    expect(progress).toHaveBeenCalledTimes(eventCount);
  }, 240_000);
});
