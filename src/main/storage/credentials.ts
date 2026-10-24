import { app, safeStorage } from 'electron';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { sanitizeInput } from '../security/validator';

/**
 * Resolves the directory path where encrypted credentials are stored.
 */
export function getCredentialsDir(): string {
  const userData = app.isReady()
    ? app.getPath('userData')
    : path.join(process.env.APPDATA || process.cwd(), 'novacraft-launcher');
  return path.join(userData, 'credentials');
}

/**
 * Derives a deterministic safe filename from the credential key.
 * Uses SHA-256 to ensure filenames are valid across all operating systems.
 */
function getCredentialFilePath(key: string): string {
  const sanitizedKey = sanitizeInput(key, 256);
  if (!sanitizedKey) {
    throw new Error('Credential key cannot be empty.');
  }

  const hash = crypto.createHash('sha256').update(sanitizedKey).digest('hex');
  return path.join(getCredentialsDir(), `${hash}.enc`);
}

/**
 * Saves a credential encrypted using Electron's native safeStorage.
 * Note: Credential values are NEVER logged to console or disk unencrypted.
 *
 * @param key - Identifier for the credential.
 * @param value - Secret string to encrypt and store.
 */
export async function saveCredential(key: string, value: string): Promise<void> {
  if (!key || typeof key !== 'string') {
    throw new Error('Invalid credential key.');
  }

  if (typeof value !== 'string') {
    throw new Error('Credential value must be a string.');
  }

  const targetDir = getCredentialsDir();
  await fs.promises.mkdir(targetDir, { recursive: true });

  const targetFile = getCredentialFilePath(key);

  if (safeStorage.isEncryptionAvailable()) {
    const encryptedBuffer = safeStorage.encryptString(value);
    await fs.promises.writeFile(targetFile, encryptedBuffer);
  } else {
    // Fallback if OS keychain is unavailable (e.g. CI / testing environment)
    console.warn('[Credentials] safeStorage encryption is not available. Using AES-256-GCM fallback.');
    const fallbackKey = crypto.scryptSync(app.getPath('userData') || 'novacraft', 'novacraft-salt', 32);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', fallbackKey, iv);
    const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();

    const payload = Buffer.concat([iv, tag, encrypted]);
    await fs.promises.writeFile(targetFile, payload);
  }
}

/**
 * Reads and decrypts a credential using Electron's native safeStorage.
 *
 * @param key - Identifier for the credential.
 * @returns The decrypted secret string or null if not found.
 */
export async function getCredential(key: string): Promise<string | null> {
  if (!key || typeof key !== 'string') {
    return null;
  }

  const targetFile = getCredentialFilePath(key);

  if (!fs.existsSync(targetFile)) {
    return null;
  }

  try {
    const fileBuffer = await fs.promises.readFile(targetFile);

    if (safeStorage.isEncryptionAvailable()) {
      try {
        return safeStorage.decryptString(fileBuffer);
      } catch (decryptErr) {
        // In case safeStorage fails (e.g. data created with fallback), attempt fallback decryption
        console.warn('[Credentials] safeStorage decryption failed, attempting fallback decryption:', decryptErr);
        return decryptFallback(fileBuffer);
      }
    } else {
      return decryptFallback(fileBuffer);
    }
  } catch (error) {
    console.error(`[Credentials] Failed to read or decrypt credential for key: ${sanitizeInput(key, 64)}`, error);
    return null;
  }
}

/**
 * Deletes a stored credential file.
 *
 * @param key - Identifier for the credential.
 * @returns true if deleted, false if file did not exist.
 */
export async function deleteCredential(key: string): Promise<boolean> {
  if (!key || typeof key !== 'string') {
    return false;
  }

  const targetFile = getCredentialFilePath(key);
  if (!fs.existsSync(targetFile)) {
    return false;
  }

  try {
    await fs.promises.unlink(targetFile);
    return true;
  } catch (error) {
    console.error(`[Credentials] Failed to delete credential for key: ${sanitizeInput(key, 64)}`, error);
    return false;
  }
}

/**
 * Checks whether a credential exists in storage.
 *
 * @param key - Identifier for the credential.
 */
export async function hasCredential(key: string): Promise<boolean> {
  if (!key || typeof key !== 'string') {
    return false;
  }

  const targetFile = getCredentialFilePath(key);
  return fs.existsSync(targetFile);
}

/**
 * Helper to decrypt fallback AES-256-GCM buffer if safeStorage is unavailable.
 */
function decryptFallback(buffer: Buffer): string | null {
  try {
    if (buffer.length < 28) {
      return null;
    }
    const iv = buffer.subarray(0, 12);
    const tag = buffer.subarray(12, 28);
    const encrypted = buffer.subarray(28);

    const fallbackKey = crypto.scryptSync(app.getPath('userData') || 'novacraft', 'novacraft-salt', 32);
    const decipher = crypto.createDecipheriv('aes-256-gcm', fallbackKey, iv);
    decipher.setAuthTag(tag);

    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}
