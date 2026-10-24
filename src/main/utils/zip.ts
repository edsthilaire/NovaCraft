/**
 * NovaCraft Launcher - Native ZIP Archive Utility
 * Pure Node.js ZIP compression and decompression using zlib and standard PKZIP structures.
 * Does not require external binaries or third-party npm packages.
 */

import * as fs from 'fs';
import * as path from 'path';
import * as zlib from 'zlib';

export interface ZipEntrySummary {
  name: string;
  isDir: boolean;
  uncompressedSize: number;
}

export interface InMemoryZipEntry {
  relativePath: string;
  buffer: Buffer;
}

/**
 * Normalizes zip entry paths to forward slashes without leading slashes.
 */
function normalizeZipPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\/+/, '');
}

/**
 * Extracts a MS-DOS time and date from a JavaScript Date.
 */
function toDosDateTime(date: Date = new Date()): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, date.getFullYear());
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);

  const dosTime = (hours << 11) | (minutes << 5) | seconds;
  const dosDate = ((year - 1980) << 9) | (month << 5) | day;

  return { dosTime, dosDate };
}

/**
 * Creates a ZIP buffer from an array of files/directories.
 */
export function buildZipBuffer(entries: InMemoryZipEntry[]): Buffer {
  const localHeaders: Buffer[] = [];
  const centralHeaders: Buffer[] = [];
  let offset = 0;
  const { dosTime, dosDate } = toDosDateTime();

  for (const entry of entries) {
    const entryPath = normalizeZipPath(entry.relativePath);
    const isDir = entryPath.endsWith('/') || entry.buffer.length === 0 && entry.relativePath.endsWith('/');
    const finalPath = isDir && !entryPath.endsWith('/') ? `${entryPath}/` : entryPath;
    const pathBuf = Buffer.from(finalPath, 'utf8');

    const uncompressedData = isDir ? Buffer.alloc(0) : entry.buffer;
    const crc = isDir ? 0 : zlib.crc32(uncompressedData);
    const compressedData = isDir ? uncompressedData : zlib.deflateRawSync(uncompressedData);
    const method = isDir ? 0 : 8; // 0 = stored, 8 = deflated

    // Local file header (30 bytes + filename)
    const local = Buffer.alloc(30 + pathBuf.length);
    local.writeUInt32LE(0x04034b50, 0); // signature
    local.writeUInt16LE(20, 4); // version needed (2.0)
    local.writeUInt16LE(0x0800, 6); // general purpose bit flag (UTF-8)
    local.writeUInt16LE(method, 8); // compression method
    local.writeUInt16LE(dosTime, 10); // last mod time
    local.writeUInt16LE(dosDate, 12); // last mod date
    local.writeUInt32LE(crc, 14); // crc-32
    local.writeUInt32LE(compressedData.length, 18); // compressed size
    local.writeUInt32LE(uncompressedData.length, 22); // uncompressed size
    local.writeUInt16LE(pathBuf.length, 26); // file name length
    local.writeUInt16LE(0, 28); // extra field length
    pathBuf.copy(local, 30);

    localHeaders.push(local, compressedData);

    // Central directory file header (46 bytes + filename)
    const central = Buffer.alloc(46 + pathBuf.length);
    central.writeUInt32LE(0x02014b50, 0); // signature
    central.writeUInt16LE(20, 4); // version made by
    central.writeUInt16LE(20, 6); // version needed to extract
    central.writeUInt16LE(0x0800, 8); // flags (UTF-8)
    central.writeUInt16LE(method, 10); // compression method
    central.writeUInt16LE(dosTime, 12); // last mod time
    central.writeUInt16LE(dosDate, 14); // last mod date
    central.writeUInt32LE(crc, 16); // crc-32
    central.writeUInt32LE(compressedData.length, 20); // compressed size
    central.writeUInt32LE(uncompressedData.length, 24); // uncompressed size
    central.writeUInt16LE(pathBuf.length, 28); // file name length
    central.writeUInt16LE(0, 30); // extra field length
    central.writeUInt16LE(0, 32); // file comment length
    central.writeUInt16LE(0, 34); // disk number start
    central.writeUInt16LE(0, 36); // internal file attributes
    central.writeUInt32LE(isDir ? 0x10 : 0x20, 38); // external file attributes (dir / archive)
    central.writeUInt32LE(offset, 42); // relative offset of local header
    pathBuf.copy(central, 46);

    centralHeaders.push(central);
    offset += local.length + compressedData.length;
  }

  const centralDirOffset = offset;
  const centralDirSize = centralHeaders.reduce((sum, b) => sum + b.length, 0);

  // End of central directory record (22 bytes)
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // signature
  eocd.writeUInt16LE(0, 4); // number of this disk
  eocd.writeUInt16LE(0, 6); // number of disk with start of central directory
  eocd.writeUInt16LE(entries.length, 8); // total entries on this disk
  eocd.writeUInt16LE(entries.length, 10); // total entries
  eocd.writeUInt32LE(centralDirSize, 12); // size of central directory
  eocd.writeUInt32LE(centralDirOffset, 16); // offset of central directory
  eocd.writeUInt16LE(0, 20); // zipfile comment length

  return Buffer.concat([...localHeaders, ...centralHeaders, eocd]);
}

/**
 * Creates a ZIP archive from a list of memory entries and saves to disk.
 */
export async function createZip(entries: InMemoryZipEntry[], outZipPath: string): Promise<void> {
  const buf = buildZipBuffer(entries);
  await fs.promises.mkdir(path.dirname(outZipPath), { recursive: true });
  await fs.promises.writeFile(outZipPath, buf);
}

/**
 * Recursively archives a directory into a ZIP file.
 */
export async function createZipFromDirectory(
  sourceDir: string,
  outZipPath: string,
  filter?: (relativePath: string) => boolean
): Promise<void> {
  if (!fs.existsSync(sourceDir)) {
    throw new Error(`El directorio origen no existe: ${sourceDir}`);
  }

  const entries: InMemoryZipEntry[] = [];

  async function walk(currentDir: string): Promise<void> {
    const items = await fs.promises.readdir(currentDir, { withFileTypes: true });
    for (const item of items) {
      const fullPath = path.join(currentDir, item.name);
      const relPath = normalizeZipPath(path.relative(sourceDir, fullPath));

      if (filter && !filter(relPath)) {
        continue;
      }

      if (item.isDirectory()) {
        entries.push({ relativePath: `${relPath}/`, buffer: Buffer.alloc(0) });
        await walk(fullPath);
      } else if (item.isFile()) {
        const data = await fs.promises.readFile(fullPath);
        entries.push({ relativePath: relPath, buffer: data });
      }
    }
  }

  await walk(sourceDir);
  await createZip(entries, outZipPath);
}

interface ParsedCentralDirectoryEntry {
  name: string;
  method: number;
  compSize: number;
  uncompSize: number;
  localOffset: number;
}

/**
 * Finds the End of Central Directory record in a ZIP buffer.
 */
function findEocd(buf: Buffer): number {
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      return i;
    }
  }
  return -1;
}

/**
 * Parses central directory entries from a ZIP buffer.
 */
function parseCentralDirectory(buf: Buffer): ParsedCentralDirectoryEntry[] {
  const eocdOffset = findEocd(buf);
  if (eocdOffset === -1) {
    throw new Error('Archivo ZIP inválido o cabecera EOCD no encontrada');
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);

  const entries: ParsedCentralDirectoryEntry[] = [];
  let pos = cdOffset;

  for (let i = 0; i < totalEntries && pos < buf.length - 46; i++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) {
      break;
    }

    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const uncompSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);

    const name = buf.toString('utf8', pos + 46, pos + 46 + nameLen);
    entries.push({
      name: normalizeZipPath(name),
      method,
      compSize,
      uncompSize,
      localOffset,
    });

    pos += 46 + nameLen + extraLen + commentLen;
  }

  return entries;
}

/**
 * Decompresses an individual entry using its central directory metadata.
 */
function decompressEntry(buf: Buffer, entry: ParsedCentralDirectoryEntry): Buffer {
  if (entry.name.endsWith('/')) {
    return Buffer.alloc(0);
  }

  const localOffset = entry.localOffset;
  if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) {
    throw new Error(`Cabecera local corrupta para entrada "${entry.name}"`);
  }

  const localNameLen = buf.readUInt16LE(localOffset + 26);
  const localExtraLen = buf.readUInt16LE(localOffset + 28);
  const dataOffset = localOffset + 30 + localNameLen + localExtraLen;

  const compData = buf.subarray(dataOffset, dataOffset + entry.compSize);

  if (entry.method === 0) {
    return Buffer.from(compData);
  } else if (entry.method === 8) {
    return zlib.inflateRawSync(compData);
  }

  throw new Error(`Método de compresión ZIP no soportado (${entry.method}) para ${entry.name}`);
}

/**
 * Reads and lists all entries within a ZIP file without extracting to disk.
 */
export async function readZipEntries(zipPath: string): Promise<ZipEntrySummary[]> {
  const buf = await fs.promises.readFile(zipPath);
  const entries = parseCentralDirectory(buf);
  return entries.map((e) => ({
    name: e.name,
    isDir: e.name.endsWith('/'),
    uncompressedSize: e.uncompSize,
  }));
}

/**
 * Reads a single file from within a ZIP archive into a Buffer.
 */
export async function readZipFile(zipPath: string, entryName: string): Promise<Buffer | null> {
  const buf = await fs.promises.readFile(zipPath);
  const entries = parseCentralDirectory(buf);
  const normalizedTarget = normalizeZipPath(entryName);
  const found = entries.find((e) => e.name === normalizedTarget);

  if (!found) {
    return null;
  }

  return decompressEntry(buf, found);
}

/**
 * Extracts a ZIP file to target directory.
 * Returns the list of extracted relative file paths.
 */
export async function extractZip(
  zipPath: string,
  destDir: string,
  filter?: (entryName: string) => boolean
): Promise<string[]> {
  const buf = await fs.promises.readFile(zipPath);
  const entries = parseCentralDirectory(buf);
  const extractedPaths: string[] = [];

  for (const entry of entries) {
    if (filter && !filter(entry.name)) {
      continue;
    }

    const safeRelative = entry.name.split('/').join(path.sep);
    const destPath = path.resolve(destDir, safeRelative);

    // Prevent ZipSlip path traversal vulnerability
    if (!destPath.startsWith(path.resolve(destDir))) {
      console.warn(`[ZIP] Advertencia de seguridad: Se ignoró archivo con ruta insegura: ${entry.name}`);
      continue;
    }

    if (entry.name.endsWith('/')) {
      await fs.promises.mkdir(destPath, { recursive: true });
    } else {
      await fs.promises.mkdir(path.dirname(destPath), { recursive: true });
      const data = decompressEntry(buf, entry);
      await fs.promises.writeFile(destPath, data);
      extractedPaths.push(entry.name);
    }
  }

  return extractedPaths;
}
