/**
 * NovaCraft Launcher - NBT (Named Binary Tag) Parser
 * Lightweight, pure Node.js NBT parser for reading Minecraft level.dat and world metadata.
 */

import * as zlib from 'zlib';

export interface LevelDataSummary {
  levelName: string;
  gameType: number;
  gameMode: string;
  lastPlayed: number;
  isHardcore: boolean;
  versionName?: string;
}

/**
 * Parses raw NBT buffer into JavaScript objects.
 * Automatically handles gzip-compressed buffers (magic 0x1f 0x8b).
 */
export function parseNbt(buffer: Buffer): Record<string, unknown> {
  let buf = buffer;

  // Detect GZIP compression (standard in Minecraft level.dat)
  if (buf.length > 2 && buf[0] === 0x1f && buf[1] === 0x8b) {
    buf = zlib.gunzipSync(buf);
  }

  let offset = 0;

  function readString(): string {
    const len = buf.readUInt16BE(offset);
    offset += 2;
    const str = buf.toString('utf8', offset, offset + len);
    offset += len;
    return str;
  }

  function readValue(type: number): unknown {
    switch (type) {
      case 0:
        return null; // TAG_End
      case 1: {
        const val = buf.readInt8(offset);
        offset += 1;
        return val; // TAG_Byte
      }
      case 2: {
        const val = buf.readInt16BE(offset);
        offset += 2;
        return val; // TAG_Short
      }
      case 3: {
        const val = buf.readInt32BE(offset);
        offset += 4;
        return val; // TAG_Int
      }
      case 4: {
        const val = buf.readBigInt64BE(offset);
        offset += 8;
        return Number(val); // TAG_Long
      }
      case 5: {
        const val = buf.readFloatBE(offset);
        offset += 4;
        return val; // TAG_Float
      }
      case 6: {
        const val = buf.readDoubleBE(offset);
        offset += 8;
        return val; // TAG_Double
      }
      case 7: {
        // TAG_Byte_Array
        const len = buf.readInt32BE(offset);
        offset += 4;
        const slice = buf.subarray(offset, offset + len);
        offset += len;
        return slice;
      }
      case 8:
        return readString(); // TAG_String
      case 9: {
        // TAG_List
        const subType = buf.readInt8(offset);
        offset += 1;
        const len = buf.readInt32BE(offset);
        offset += 4;
        const list: unknown[] = [];
        for (let i = 0; i < len; i++) {
          list.push(readValue(subType));
        }
        return list;
      }
      case 10: {
        // TAG_Compound
        const compound: Record<string, unknown> = {};
        while (offset < buf.length) {
          const tagType = buf.readInt8(offset);
          offset += 1;
          if (tagType === 0) {
            break;
          }
          const name = readString();
          compound[name] = readValue(tagType);
        }
        return compound;
      }
      case 11: {
        // TAG_Int_Array
        const len = buf.readInt32BE(offset);
        offset += 4;
        const arr: number[] = [];
        for (let i = 0; i < len; i++) {
          arr.push(buf.readInt32BE(offset));
          offset += 4;
        }
        return arr;
      }
      case 12: {
        // TAG_Long_Array
        const len = buf.readInt32BE(offset);
        offset += 4;
        const arr: number[] = [];
        for (let i = 0; i < len; i++) {
          arr.push(Number(buf.readBigInt64BE(offset)));
          offset += 8;
        }
        return arr;
      }
      default:
        throw new Error(`Tipo de etiqueta NBT desconocido: ${type}`);
    }
  }

  if (buf.length < 3) {
    return {};
  }

  const rootType = buf.readInt8(offset);
  offset += 1;
  readString(); // Skip root tag name (usually empty)
  const root = readValue(rootType);

  return (root && typeof root === 'object' ? root : {}) as Record<string, unknown>;
}

/**
 * Maps Minecraft numeric game mode ID to human-readable string.
 */
export function getGameModeName(gameType: number): string {
  switch (gameType) {
    case 0:
      return 'Supervivencia';
    case 1:
      return 'Creativo';
    case 2:
      return 'Aventura';
    case 3:
      return 'Espectador';
    default:
      return 'Supervivencia';
  }
}

/**
 * Extracts high-level world summary data from a parsed level.dat NBT object.
 */
export function extractLevelSummary(nbt: Record<string, unknown>): LevelDataSummary {
  const data = (nbt.Data || nbt.data || nbt) as Record<string, unknown>;

  const levelName = typeof data.LevelName === 'string' ? data.LevelName : 'Mundo Desconocido';
  const gameType = typeof data.GameType === 'number' ? data.GameType : 0;
  const lastPlayed = typeof data.LastPlayed === 'number' ? data.LastPlayed : Date.now();
  const isHardcore = Boolean(data.hardcore);

  let versionName: string | undefined;
  if (data.Version && typeof data.Version === 'object') {
    const ver = data.Version as Record<string, unknown>;
    if (typeof ver.Name === 'string') {
      versionName = ver.Name;
    }
  }

  return {
    levelName,
    gameType,
    gameMode: getGameModeName(gameType),
    lastPlayed,
    isHardcore,
    versionName,
  };
}
