import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { canonicalPath, catalog } from './catalog.js';
import { hash, Problem, absent } from './settings.js';

const requestId = z.uuid();
const ttl = 5 * 60 * 1000;
const retention = 30 * 60 * 1000;
const within = (candidate, root) => candidate === root || candidate.startsWith(root + '/');
const hasPathPolicy = device => device.useNasAcl === true || device.pathIsolation && device.roots.length > 0;
const pathAllowed = (device, candidate) => canonicalPath(candidate)
  && (device.useNasAcl === true || device.roots.some(root => within(candidate, root)));
export const failure = error => error instanceof Problem ? error
  : error instanceof z.ZodError ? new Problem('invalid_input', '参数无效 / Invalid input.')
    : new Problem('internal', '服务内部错误 / Internal service error.', 500);

export function authorize(device, tool, args) {
  if (!device?.verified || !device.enabled || !device.tools.includes(tool.id)) {
    throw new Problem('denied', '当前设备未授权此工具 / Tool not granted on this device.', 403);
  }
  if (tool.downloadOrigin && !device.downloadOrigins.includes(new URL(args.url).origin)) {
    throw new Problem('download_origin', '下载来源不在设备策略中 / Download origin is not permitted.', 403);
  }
  if (!tool.paths) return;
  if (!hasPathPolicy(device) || device.useNasAcl && (tool.mutation || tool.approval)) {
    throw new Problem('path_policy', '请先配置目录白名单并确认 NAS 账号的目录隔离 / Configure NAS-side isolation and allowed roots.', 403);
  }
  for (const field of tool.paths) {
    const value = args[field];
    if (!pathAllowed(device, value)) {
      throw new Problem('out_of_scope', '路径超出目录白名单 / Path is outside allowed directories.', 403);
    }
    if (tool.mutation && !tool.allowRootMutation && (device.roots.includes(value) || value.split('/').length <= 3)) {
      throw new Problem('protected_root', '禁止修改白名单根目录或共享目录根 / Protected root.', 403);
    }
  }
}

function searchResults(result, device, args) {
  const ordered = result.data?.results?.ordered_items;
  if (ordered !== undefined && !Array.isArray(ordered)) {
    throw new Problem('unexpected_output', '搜索返回格式与核验版本不符 / Unexpected search result.', 502);
  }
  const items = (ordered ?? []).filter(entry => pathAllowed(device, entry?.file_path) && within(entry.file_path, args.path))
    .map(({ file_path, file_name, file_class, file_size, modified_time }) =>
      ({ file_path, file_name, file_class, file_size, modified_time }));
  return { success: true, items, additionalPage: Number.isSafeInteger(result.data?.next_offset), taskRemoved: result.data?.task_removed === true };
}

export function createService(store, unc, now = Date.now) {
  const requests = new Map();
  const busy = new Set();
  let inFlight = 0;
  const getDevice = (client, id) => store.client(client)?.devices.includes(id) ? store.device(id) : undefined;

  function getRequest(id) {
    const item = requests.get(requestId.parse(id));
    if (!item) throw absent();
    return item;
  }

  function setStatus(item, state, result) {
    item.state = state;
    item.result = result;
    if (state !== 'running') {
      item.args = undefined;
      item.preview = undefined;
      item.completedAt = now();
    }
  }

  function sweep() {
    for (const item of requests.values()) {
      if (item.state === 'pending' && item.expiresAt <= now()) setStatus(item, 'expired');
      if (item.completedAt !== undefined && item.completedAt + retention <= now()) requests.delete(item.id);
    }
  }
  setInterval(sweep, 30000).unref();

  const visibleItem = ({ args, ...item }) => item;

  async function execute(client, device, tool, args, signal, approvalId) {
    if (inFlight >= 8) throw new Problem('busy', '处理中的调用过多 / Too many active calls.', 429);
    inFlight++;
    try {
      const output = await unc.run(tool, args, signal);
      let result = output;
      if (tool.project === 'search') result = searchResults(output, device, args);
      if (tool.project === 'tag') {
        const entries = output.entries ?? [];
        if (!Array.isArray(entries)) throw new Problem('unexpected_output', '标签筛选返回格式无效 / Unexpected tag result.', 502);
        result = { success: true, paths: entries.map(entry => entry?.value)
          .filter(value => pathAllowed(device, value) && within(value, args.path)) };
      }
      if (!approvalId && getDevice(client, device.id)?.revision !== device.revision) {
        throw new Problem('policy_changed', '调用期间访问权限已变更 / Access changed during this call.', 403);
      }
      return result;
    } finally {
      inFlight--;
    }
  }

  function unlocked(id) {
    if (busy.has(id)) throw new Problem('busy', '该设备正在处理授权或审批 / Device is busy.', 409);
  }

  async function exclusive(id, operation) {
    unlocked(id);
    busy.add(id);
    try { return await operation(); } finally { busy.delete(id); }
  }

  return {
    listDevices(client) {
      return store.snapshot().devices.filter(d => store.client(client)?.devices.includes(d.id))
        .map(d => ({ id: d.id, label: d.label, available: d.verified && d.enabled, allowedDirectories: d.pathIsolation ? d.roots : [],
          allowedTools: d.tools.filter(id => {
            const tool = catalog.get(id);
            return (!tool.paths || hasPathPolicy(d)) && (!tool.downloadOrigin || d.downloadOrigins.length);
          }) }));
    },
    toolNames(client) {
      return new Set(this.listDevices(client).filter(d => d.available).flatMap(d => d.allowedTools));
    },
    async call(client, tool, raw, signal) {
      const args = tool.schema.parse(raw);
      const device = getDevice(client, args.device);
      authorize(device, tool, args);
      unlocked(device.id);
      if (!tool.mutation && !tool.approval) return execute(client, device, tool, args, signal);
      sweep();
      if (requests.size >= 256 || [...requests.values()].filter(item =>
        item.client === client && ['pending', 'running'].includes(item.state)).length >= 12) {
        throw new Problem('capacity', '审批队列已满 / Approval queue is full.', 429);
      }
      const preview = Object.fromEntries(Object.entries(args).filter(([key]) => key !== 'device').map(([key, value]) => {
        if (key === 'base64') {
          const bytes = Buffer.from(value, 'base64');
          return [key, { bytes: bytes.length, sha256: hash(bytes) }];
        }
        if (tool.private?.includes(key)) return [key, { bytes: Buffer.byteLength(value), sha256: hash(value), text: value }];
        return [key, value];
      }));
      const id = randomUUID();
      const item = { id, tool: tool.id, device: args.device, client, revision: device.revision, args, preview,
        state: 'pending', expiresAt: now() + ttl };
      requests.set(id, item);
      return { approvalId: id, state: item.state, expiresAt: new Date(item.expiresAt).toISOString(),
        message: '请由管理员审批，完成后调用 nas_request_status / Request administrator approval, then call nas_request_status.' };
    },
    status(client, id) {
      sweep();
      const item = getRequest(id);
      if (!store.client(client) || item.client !== client) throw absent();
      if (item.state !== 'pending' && item.state !== 'running') {
        const device = getDevice(client, item.device);
        const result = device?.verified && device.enabled && device.revision === item.revision ? item.result : undefined;
        return { state: item.state, result };
      }
      return { state: item.state, expiresAt: new Date(item.expiresAt).toISOString() };
    },
    queue() {
      sweep();
      return [...requests.values()].filter(item => ['pending', 'running'].includes(item.state)).map(visibleItem);
    },
    async decide(id, approved) {
      sweep();
      const item = getRequest(id);
      if (item.state !== 'pending') throw new Problem('conflict', '审批已结束 / Request is no longer pending.', 409);
      if (!approved) {
        setStatus(item, 'rejected');
        return { state: item.state };
      }
      const tool = catalog.get(item.tool);
      const device = getDevice(item.client, item.device);
      if (device?.revision !== item.revision) {
        setStatus(item, 'invalidated');
        throw new Problem('conflict', '设备策略或客户端权限已变更，请重新申请 / Policy changed. Submit a new request.', 409);
      }
      authorize(device, tool, item.args);
      return exclusive(item.device, async () => {
        item.state = 'running';
        try {
          setStatus(item, 'completed', await execute(item.client, device, tool, item.args, undefined, id));
        } catch (error) {
          setStatus(item, 'failed', { code: failure(error).code, message: failure(error).message });
        }
        return { state: item.state };
      });
    },
    saveDevice(raw) {
      unlocked(raw?.id);
      return store.saveDevice(raw);
    },
    async removeDevice(id) {
      await this.auth(id, 'logout');
      store.removeDevice(id);
    },
    async auth(id, action, credentials) {
      if (!store.device(id)) throw absent();
      return exclusive(id, async () => {
        if (action === 'status') return unc.status(id, false);
        if (action === 'check') {
          try {
            const result = await unc.status(id, true);
            if (result.authenticated !== store.device(id).verified) store.setVerified(id, result.authenticated);
            return result;
          } catch (error) {
            if (store.device(id).verified) store.setVerified(id, false);
            throw error;
          }
        }
        store.setVerified(id, false);
        if (action === 'logout') { await unc.logout(id); return { authenticated: false }; }
        await unc.login(id, credentials);
        const result = await unc.status(id, true);
        if (result.authenticated) store.setVerified(id, true);
        return result;
      });
    },
  };
}
