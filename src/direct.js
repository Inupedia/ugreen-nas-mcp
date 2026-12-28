import { mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { canonicalToolId, catalog, defaults, nasPath } from './catalog.js';
import { directCredentials, nasLanguage } from './configuration.js';
import { startDirectStdio } from './mcp.js';
import { createService, failure } from './service.js';
import { dataDir, privateDirectory, Problem } from './settings.js';
import { createBackend } from './backend.js';

const setup = '请设置 UGREEN_NAS_TOKEN 和 UGREEN_NAS_URL 或 UGREEN_NAS_UGLINK_ID，也可使用 UNC_NAS_URL 和 UNC_NAS_TOKEN，然后重启客户端。';
const deviceId = 'nas';
const client = { id: 'direct', devices: [deviceId] };
const ordinaryReads = [...catalog.values()].filter(tool => !tool.approval && !tool.mutation).map(tool => tool.id);

export async function direct() {
  nasLanguage(process.env);
  const input = directCredentials(process.env);
  const allowed = (process.env.UGREEN_NAS_TOOLS ?? '').split(',').map(id => canonicalToolId(id.trim())).filter(Boolean);
  const roots = z.array(nasPath).max(32).parse(process.env.UGREEN_NAS_ROOTS ? JSON.parse(process.env.UGREEN_NAS_ROOTS) : []);
  const tools = allowed.length ? [...new Set([...defaults, ...allowed])] : ordinaryReads;
  for (const name of tools) {
    if (!ordinaryReads.includes(name)) {
      throw new Problem('invalid_policy', '直连模式只开放常规只读工具。');
    }
  }

  const device = { id: deviceId, label: '绿联 NAS', verified: false, enabled: true, revision: 1,
    pathIsolation: roots.length > 0, useNasAcl: roots.length === 0, roots, tools };
  let profile;
  const cleanup = () => {
    backend.close?.();
    if (profile) {
      try { rmSync(profile, { recursive: true, force: true }); } catch { /* Do not disclose private paths on shutdown. */ }
    }
  };
  const backend = createBackend(() => {
    profile ??= mkdtempSync(path.join(privateDirectory(dataDir), 'direct-'));
    return profile;
  }, {
    ephemeral: true,
    ...(input.success && input.data.tlsMode === 'tofu' && {
      pinStorePath: path.join(privateDirectory(dataDir), 'direct-tls-pins.json'),
    }),
  });
  process.once('exit', cleanup);
  const service = createService({
    client: id => id === client.id ? client : undefined,
    device: id => id === deviceId ? device : undefined,
    snapshot: () => ({ devices: [device], clients: [client] }),
  }, backend);

  let login;
  async function ready() {
    if (!input.success) throw new Problem('setup_required', setup);
    if (device.verified) return;
    login ??= (async () => {
      await backend.login(deviceId, input.data);
      if (!(await backend.status(deviceId, backend.name !== 'sdk')).authenticated) {
        throw new Problem('unauthenticated', '绿联 NAS 未接受访问令牌。请检查地址、令牌和有效期。');
      }
      device.verified = true;
    })().finally(() => { login = undefined; });
    return login;
  }

  await startDirectStdio({
    toolNames: () => input.success ? new Set(tools) : new Set(),
    async listDevices() {
      try {
        await ready();
        return service.listDevices(client.id).map(device => ({
          ...device, authorization: 'nas_token', directoryPolicy: roots.length ? 'local_allowlist' : 'nas_account',
        }));
      } catch (error) {
        const { code, message } = failure(error);
        return [{ id: deviceId, label: device.label, available: false, code, message }];
      }
    },
    async call(id, tool, args, signal) {
      if (!tools.includes(tool.id)) throw new Problem('denied', '直连模式未开放该工具。', 403);
      tool.schema.parse(args);
      await ready();
      try {
        return await service.call(id, tool, args, signal);
      } catch (error) {
        if (failure(error).code === 'unauthenticated') device.verified = false;
        throw error;
      }
    },
  }, cleanup);
}
