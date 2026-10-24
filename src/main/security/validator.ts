import path from 'path';

/**
 * List of allowed domain suffixes for external HTTPS requests and assets.
 * Restricts network access to official Minecraft, Microsoft, Adoptium, Modrinth, and Forge/Fabric CDNs.
 */
export const ALLOWED_DOMAINS: readonly string[] = [
  'mojang.com',
  'minecraft.net',
  'microsoft.com',
  'login.live.com',
  'fabricmc.net',
  'maven.minecraftforge.net',
  'modrinth.com',
  'github.com',
  'adoptium.net',
  'api.adoptium.net',
  'raw.githubusercontent.com',
  'objects.githubusercontent.com',
] as const;

/**
 * Sanitizes and validates that a user-supplied path remains securely enclosed within a base directory.
 * Prevents directory traversal attacks (e.g. using `../` or absolute root overrides).
 *
 * @param basePath - The trusted root base directory.
 * @param userPath - The untrusted user-supplied path or filename.
 * @returns The resolved, safe absolute path.
 * @throws Error if the resolved path attempts to traverse outside the base path.
 */
export function sanitizePath(basePath: string, userPath: string): string {
  if (!basePath || typeof basePath !== 'string') {
    throw new Error('Base path must be a non-empty string.');
  }

  if (typeof userPath !== 'string') {
    throw new Error('User path must be a valid string.');
  }

  // Resolve base and target paths to absolute paths
  const resolvedBase = path.resolve(basePath);
  const resolvedTarget = path.resolve(resolvedBase, userPath);

  // Compute relative path from base to target
  const relative = path.relative(resolvedBase, resolvedTarget);

  // Normalization check for case-insensitive filesystems (Windows/macOS)
  const isWindows = process.platform === 'win32';
  const baseNormalized = isWindows ? resolvedBase.toLowerCase() : resolvedBase;
  const targetNormalized = isWindows ? resolvedTarget.toLowerCase() : resolvedTarget;

  // Traversal occurs if relative path starts with '..' or is an absolute path (drive switch on Windows)
  const isEscaped =
    relative.startsWith('..') ||
    path.isAbsolute(relative) ||
    (!targetNormalized.startsWith(baseNormalized + path.sep) && targetNormalized !== baseNormalized);

  if (isEscaped) {
    throw new Error(
      `Path traversal detected: "${userPath}" resolves to "${resolvedTarget}", which is outside "${resolvedBase}".`
    );
  }

  return resolvedTarget;
}

/**
 * Validates that a given URL string is syntactically valid, enforces the HTTPS protocol,
 * and matches one of the pre-approved domain names.
 *
 * @param urlString - The URL string to validate.
 * @returns true if the URL is HTTPS and belongs to an allowed domain, false otherwise.
 */
export function validateUrl(urlString: string): boolean {
  if (!urlString || typeof urlString !== 'string') {
    return false;
  }

  try {
    const parsed = new URL(urlString.trim());

    // Only allow secure HTTPS protocol
    if (parsed.protocol !== 'https:') {
      return false;
    }

    const hostname = parsed.hostname.toLowerCase();

    // Verify against allowed domains (exact match or subdomain match)
    return ALLOWED_DOMAINS.some(
      (allowed) => hostname === allowed || hostname.endsWith(`.${allowed}`)
    );
  } catch {
    return false;
  }
}

/**
 * Sanitizes raw string input by stripping non-printable control characters
 * and bounding length to prevent buffer overruns or injection vectors.
 *
 * @param input - The raw input string.
 * @param maxLength - Maximum allowed string length (defaults to 255).
 * @returns The sanitized, safe string.
 */
export function sanitizeInput(input: unknown, maxLength = 255): string {
  if (input === null || input === undefined) {
    return '';
  }

  const str = String(input);

  // Strip ASCII control characters (0x00 - 0x1F) and DEL/C1 controls (0x7F - 0x9F)
  const stripped = str.replace(/[\x00-\x1F\x7F-\x9F]/g, '');

  // Truncate to maximum length
  return stripped.trim().slice(0, Math.max(0, maxLength));
}
