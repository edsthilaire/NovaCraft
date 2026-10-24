import { ipcMain } from 'electron';
import net from 'node:net';
import { SettingsStore } from '../storage/store';

export interface ServerInfo {
  id: string;
  name: string;
  address: string;
  port: number;
  version: string;
  favorite: boolean;
  lastPinged?: string;
  online?: boolean;
  players?: number;
  maxPlayers?: number;
  motd?: string;
}

export interface ServerPingResult {
  online: boolean;
  latency: number;
  players?: number;
  maxPlayers?: number;
  motd?: string;
  version?: string;
  error?: string;
}

const store = new SettingsStore();
const SERVERS_KEY = 'savedServers';

function getServersFromStore(): ServerInfo[] {
  return (store.get(SERVERS_KEY) as ServerInfo[]) || [];
}

function saveServersToStore(servers: ServerInfo[]): void {
  store.set(SERVERS_KEY, servers);
}

export function addServer(server: Omit<ServerInfo, 'id'>): ServerInfo {
  const { randomUUID } = require('node:crypto');
  const newServer: ServerInfo = {
    ...server,
    id: randomUUID(),
    port: server.port || 25565,
    favorite: server.favorite || false,
  };

  const servers = getServersFromStore();
  servers.push(newServer);
  saveServersToStore(servers);
  return newServer;
}

export function getServers(): ServerInfo[] {
  return getServersFromStore();
}

export function updateServer(id: string, data: Partial<ServerInfo>): ServerInfo | null {
  const servers = getServersFromStore();
  const index = servers.findIndex(s => s.id === id);
  if (index === -1) return null;

  servers[index] = { ...servers[index], ...data, id }; // Preserve original ID
  saveServersToStore(servers);
  return servers[index];
}

export function deleteServer(id: string): boolean {
  const servers = getServersFromStore();
  const filtered = servers.filter(s => s.id !== id);
  if (filtered.length === servers.length) return false;
  saveServersToStore(filtered);
  return true;
}

/**
 * Ping a Minecraft server using the Server List Ping protocol.
 * Sends a handshake + status request and parses the JSON response.
 */
export function pingServer(address: string, port: number = 25565): Promise<ServerPingResult> {
  return new Promise((resolve) => {
    const startTime = Date.now();
    const timeout = 5000;

    const socket = new net.Socket();
    socket.setTimeout(timeout);

    let responseBuffer = Buffer.alloc(0);

    socket.on('connect', () => {
      try {
        // Build handshake packet
        const addressBuf = Buffer.from(address, 'utf-8');
        const portBuf = Buffer.alloc(2);
        portBuf.writeUInt16BE(port);

        // Handshake: packet ID 0x00
        const handshakeData = Buffer.concat([
          writeVarInt(0x00),           // Packet ID
          writeVarInt(47),             // Protocol version (1.8+)
          writeVarInt(addressBuf.length),
          addressBuf,                  // Server address
          portBuf,                     // Server port
          writeVarInt(1),              // Next state: status
        ]);

        const handshakePacket = Buffer.concat([
          writeVarInt(handshakeData.length),
          handshakeData,
        ]);

        // Status request: packet ID 0x00 with no fields
        const statusRequestData = writeVarInt(0x00);
        const statusRequestPacket = Buffer.concat([
          writeVarInt(statusRequestData.length),
          statusRequestData,
        ]);

        socket.write(Buffer.concat([handshakePacket, statusRequestPacket]));
      } catch {
        socket.destroy();
        resolve({ online: false, latency: -1, error: 'Failed to send handshake' });
      }
    });

    socket.on('data', (data) => {
      responseBuffer = Buffer.concat([responseBuffer, data]);

      try {
        // Parse the response
        let offset = 0;

        // Read packet length (VarInt)
        const packetLength = readVarInt(responseBuffer, offset);
        if (packetLength === null) return; // Need more data
        offset = packetLength.offset;

        // Check if we have enough data
        if (responseBuffer.length < offset + packetLength.value) return;

        // Read packet ID (VarInt)
        const packetId = readVarInt(responseBuffer, offset);
        if (packetId === null || packetId.value !== 0x00) {
          socket.destroy();
          resolve({ online: false, latency: -1, error: 'Unexpected packet ID' });
          return;
        }
        offset = packetId.offset;

        // Read JSON string length (VarInt)
        const jsonLength = readVarInt(responseBuffer, offset);
        if (jsonLength === null) return;
        offset = jsonLength.offset;

        // Read JSON string
        const jsonStr = responseBuffer.slice(offset, offset + jsonLength.value).toString('utf-8');
        const status = JSON.parse(jsonStr);

        const latency = Date.now() - startTime;
        socket.destroy();

        resolve({
          online: true,
          latency,
          players: status.players?.online,
          maxPlayers: status.players?.max,
          motd: typeof status.description === 'string'
            ? status.description
            : status.description?.text || '',
          version: status.version?.name,
        });
      } catch {
        // Need more data, wait for next chunk
      }
    });

    socket.on('timeout', () => {
      socket.destroy();
      resolve({ online: false, latency: -1, error: 'Connection timed out' });
    });

    socket.on('error', (err) => {
      socket.destroy();
      resolve({ online: false, latency: -1, error: err.message });
    });

    socket.connect(port, address);
  });
}

// VarInt helpers for Minecraft protocol
function writeVarInt(value: number): Buffer {
  const bytes: number[] = [];
  do {
    let temp = value & 0x7f;
    value >>>= 7;
    if (value !== 0) temp |= 0x80;
    bytes.push(temp);
  } while (value !== 0);
  return Buffer.from(bytes);
}

function readVarInt(buffer: Buffer, offset: number): { value: number; offset: number } | null {
  let value = 0;
  let length = 0;
  let currentByte: number;

  do {
    if (offset >= buffer.length) return null;
    currentByte = buffer[offset];
    value |= (currentByte & 0x7f) << (length * 7);
    length++;
    offset++;
    if (length > 5) return null;
  } while ((currentByte & 0x80) !== 0);

  return { value, offset };
}

export function registerServersIpc(): void {
  ipcMain.handle('servers:add', async (_event, server: Omit<ServerInfo, 'id'>) => {
    try {
      return { success: true, data: addServer(server) };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('servers:getAll', async () => {
    try {
      return { success: true, data: getServers() };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('servers:delete', async (_event, id: string) => {
    try {
      return { success: deleteServer(id) };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('servers:update', async (_event, id: string, data: Partial<ServerInfo>) => {
    try {
      const result = updateServer(id, data);
      return result ? { success: true, data: result } : { success: false, error: 'Server not found' };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('servers:ping', async (_event, address: string, port?: number) => {
    try {
      return await pingServer(address, port);
    } catch (error: any) {
      return { online: false, latency: -1, error: error.message };
    }
  });
}

