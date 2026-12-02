import { homedir } from 'node:os';
import path from 'node:path';
import { mkdirSync, readFileSync, writeFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import lockfile from 'proper-lockfile';
import { z } from 'zod';
import { canonicalToolId, catalog, defaults, deviceId, downloadOrigin, nasPath } from './catalog.js';

export const dataDir = path.resolve(process.env.UGREEN_MCP_DATA_DIR ??
  (process.platform === 'win32'
    ? path.join(process.env.LOCALAPPDATA || homedir(), 'ugreen-nas-mcp')
    : path.join(process.env.XDG_STATE_HOME || path.join(homedir(), '.local', 'state'), 'ugreen-nas-mcp')));
export const secret = () => randomBytes(32).toString('base64url');
export const hash = value => createHash('sha256').update(value).digest('hex');
export const matchSecret = (expectedHash, candidate) => typeof candidate === 'string' && candidate.length <= 256
  && /^[a-f0-9]{64}$/.test(expectedHash ?? '') && timingSafeEqual(Buffer.from(expectedHash, 'hex'), Buffer.from(hash(candidate), 'hex'));
export const stateFile = path.join(dataDir, 'settings.json');

export function privateDirectory(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32' && (statSync(dir).mode & 0o077)) {
    throw new Error('State and profile directories must use mode 0700.');
  }
  return dir;
}

const toolList = z.array(z.string().transform(canonicalToolId).refine(id => catalog.has(id))).max(catalog.size)
  .transform(items => [...new Set(items)]);

const deviceConfig = z.strictObject({
  id: deviceId,
  label: z.string().trim().min(1).max(80).regex(/^[^\p{C}]+$/u),
  enabled: z.boolean().default(true),
  pathIsolation: z.boolean().default(false),
  roots: z.array(nasPath).max(32).default([]).transform(items => [...new Set(items)]),
  downloadOrigins: z.array(downloadOrigin).max(16).default([]).transform(items => [...new Set(items)]),
  tools: toolList.default(defaults),
});
const storedDevice = deviceConfig.extend({
  // Accept the retired browser authorization field when loading older gateway settings.
  revision: z.number().int().positive(), verified: z.boolean(), browserUntil: z.number().int().nonnegative().optional(),
}).transform(({ browserUntil, ...device }) => device);
const storedClient = z.strictObject({
  id: z.uuid(), label: z.string().trim().min(1).max(80), digest: z.string().regex(/^[a-f0-9]{64}$/),
  devices: z.array(deviceId).min(1).max(32),
  tools: toolList.optional(),
});
const stateSchema = z.strictObject({
  version: z.literal(1), devices: z.array(storedDevice).max(32), clients: z.array(storedClient).max(32),
});

export class Problem extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}
export const absent = () => new Problem('not_found', '找不到该记录 / Record not found.', 404);

function readState() {
  try {
    return stateSchema.parse(JSON.parse(readFileSync(stateFile, 'utf8')));
  } catch (error) {
    if (error.code === 'ENOENT') return { version: 1, devices: [], clients: [] };
    throw new Error('Settings are invalid or unreadable. Restore a valid settings.json.');
  }
}

function commit(state) {
  const temp = path.join(dataDir, randomUUID() + '.tmp');
  try {
    writeFileSync(temp, JSON.stringify(stateSchema.parse(state), null, 2) + '\n', { mode: 0o600, flag: 'wx' });
    renameSync(temp, stateFile);
  } finally {
    rmSync(temp, { force: true });
  }
}

export function deviceHome(id) {
  return privateDirectory(path.join(privateDirectory(path.join(dataDir, 'devices')), deviceId.parse(id)));
}

export function initAdminKey() {
  privateDirectory(dataDir);
  const file = path.join(dataDir, 'admin.key');
  try {
    writeFileSync(file, secret() + '\n', { mode: 0o600, flag: 'wx' });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  const key = readFileSync(file, 'utf8').trim();
  if (!/^[A-Za-z0-9_-]{43}$/.test(key)) throw new Error('Invalid admin.key.');
  return key;
}

export async function openSettings() {
  privateDirectory(dataDir);
  const release = await lockfile.lock(dataDir, { stale: 15000, lockfilePath: path.join(dataDir, '.gateway.lock') });
  try {
    let state = readState();
    const update = next => {
      commit(next);
      state = next;
    };
    return {
      release,
      snapshot: () => ({
        devices: state.devices,
        clients: state.clients.map(({ digest, ...client }) => client),
      }),
      device: id => state.devices.find(device => device.id === id),
      client: id => state.clients.find(client => client.id === id),
      authenticate: token => state.clients.find(client => matchSecret(client.digest, token)),
      saveDevice(raw) {
        const parsed = deviceConfig.parse(raw);
        const old = state.devices.find(device => device.id === parsed.id);
        if (!old && state.devices.length >= 32) throw new Problem('capacity', '设备数量已达上限 / Device limit reached.');
        const device = { ...parsed, revision: (old?.revision ?? 0) + 1, verified: old?.verified ?? false };
        update({ ...state, devices: [...state.devices.filter(d => d.id !== device.id), device] });
        return device;
      },
      setVerified(id, verified) {
        const old = this.device(id);
        if (!old) throw absent();
        const device = { ...old, verified, revision: old.revision + 1 };
        update({ ...state, devices: state.devices.map(d => d.id === id ? device : d) });
        return device;
      },
      removeDevice(id) {
        if (!this.device(id)) throw absent();
        update({ ...state, devices: state.devices.filter(d => d.id !== id),
          clients: state.clients.map(c => ({ ...c, devices: c.devices.filter(d => d !== id) })).filter(c => c.devices.length) });
      },
      addClient(raw) {
        const input = z.strictObject({ label: z.string().trim().min(1).max(80).regex(/^[^\p{C}]+$/u),
          devices: z.array(deviceId).min(1).max(32).transform(items => [...new Set(items)]), tools: toolList.optional() }).parse(raw);
        if (state.clients.length >= 32) throw new Problem('capacity', '客户端数量已达上限 / Client limit reached.');
        if (input.devices.some(id => !this.device(id))) throw absent();
        const key = secret();
        const client = { ...input, id: randomUUID() };
        update({ ...state, clients: [...state.clients, { ...client, digest: hash(key) }] });
        return { ...client, key };
      },
      removeClient(id) {
        if (!this.client(id)) throw absent();
        update({ ...state, clients: state.clients.filter(c => c.id !== id) });
      },
    };
  } catch (error) {
    await release();
    throw error;
  }
}
