import { createServer } from 'node:http';
import { z } from 'zod';
import { deviceId, categories, defaults, publicCatalog } from './catalog.js';
import { clientConfig, credentials } from './configuration.js';
import { handleMcp } from './mcp.js';
import { failure } from './service.js';
import { hash, matchSecret, Problem, absent } from './settings.js';
import { cliVersion } from './unc.js';
import { baselineVersion } from './unc-release.js';

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

async function jsonBody(req) {
  const max = 128 * 1024;
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new Problem('content_type', '请求必须使用 application/json / JSON required.', 415);
  }
  if (Number(req.headers['content-length']) > max) {
    throw new Problem('body_limit', '请求过大 / Request is too large.', 413);
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > max) {
      req.resume();
      throw new Problem('body_limit', '请求过大 / Request is too large.', 413);
    }
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new Problem('json', '无效 JSON / Invalid JSON.'); }
}

function routeParts(url) {
  if (typeof url !== 'string' || !url.startsWith('/') || url.startsWith('//') || /[%\\#?]/.test(url)) throw absent();
  return url.split('/').slice(1);
}

export function createHttp({ store, service, adminKey, hosts, origins, endpoint, serveAdmin = true }) {
  const adminDigest = hash(adminKey);
  let activeMcp = 0;
  let activeAdmin = 0;
  return createServer({ requestTimeout: 12000, headersTimeout: 8000, maxHeaderSize: 8192 }, async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Frame-Options', 'DENY');
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
      const hostname = req.headers.host?.toLowerCase();
      if (!hosts.has(hostname)) throw new Problem('bad_host', 'Host is not allowed.', 403);
      const origin = req.headers.origin;
      if (origin !== undefined && (!origins.has(origin) || new URL(origin).host !== hostname)) {
        throw new Problem('bad_origin', 'Origin is not allowed.', 403);
      }
      const [first, resource, id, action, ...rest] = routeParts(req.url);
      const method = req.method;

      if (first === 'mcp' && resource === undefined) {
        const client = store.authenticate(/^Bearer ([A-Za-z0-9_-]{43})$/i.exec(req.headers.authorization ?? '')?.[1]);
        if (!client) {
          res.setHeader('WWW-Authenticate', 'Bearer realm="ugreen-nas-mcp"');
          throw new Problem('unauthorized', 'MCP client key required.', 401);
        }
        if (method !== 'POST') {
          res.setHeader('Allow', 'POST');
          send(res, 405, { jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null });
          return;
        }
        if (activeMcp >= 24) throw new Problem('busy', 'Too many MCP requests.', 429);
        activeMcp++;
        try {
          const body = await jsonBody(req);
          if (!store.client(client.id)) throw new Problem('unauthorized', 'Client key was revoked.', 401);
          if (Array.isArray(body)) throw new Problem('batch', 'MCP batching is disabled.');
          await handleMcp(req, res, body, service, client.id);
        } finally { activeMcp--; }
        return;
      }

      if (!serveAdmin) throw absent();
      if (first !== 'api' || !resource || rest.length) throw absent();
      if (!matchSecret(adminDigest, req.headers['x-admin-key'])) {
        throw new Problem('unauthorized', '请输入管理密钥 / Admin key required.', 401);
      }
      if (activeAdmin >= 12) throw new Problem('busy', 'Too many admin requests.', 429);
      activeAdmin++;
      try {
        let body;
        if (method === 'GET' && !id && resource === 'state') {
          body = { ...store.snapshot(), catalog: publicCatalog, categories, defaults, endpoint, baselineVersion };
        } else if (method === 'GET' && !id && resource === 'health') {
          body = await cliVersion();
        } else if (method === 'GET' && !id && resource === 'approvals') {
          body = service.queue();
        } else if (method === 'POST' && !id && resource === 'devices') {
          body = service.saveDevice(await jsonBody(req));
        } else if (method === 'DELETE' && id && !action && resource === 'devices') {
          await service.removeDevice(deviceId.parse(id));
          body = { removed: true };
        } else if (method === 'POST' && resource === 'devices' && ['login', 'logout', 'check', 'status'].includes(action)) {
          const input = await jsonBody(req);
          body = await service.auth(deviceId.parse(id), action, action === 'login' ? credentials.parse(input) : undefined);
        } else if (method === 'POST' && !id && resource === 'clients') {
          body = store.addClient(await jsonBody(req));
        } else if (method === 'DELETE' && id && !action && resource === 'clients') {
          store.removeClient(z.uuid().parse(id));
          body = { revoked: true };
        } else if (method === 'POST' && id && !action && resource === 'approvals') {
          const { approved } = z.strictObject({ approved: z.boolean() }).parse(await jsonBody(req));
          body = await service.decide(id, approved);
        } else if (method === 'POST' && !id && resource === 'config') {
          body = clientConfig(await jsonBody(req), endpoint);
        } else {
          throw absent();
        }
        send(res, 200, body);
      } finally { activeAdmin--; }
    } catch (error) {
      if (res.destroyed) return;
      if (res.headersSent) { res.end(); return; }
      const { status, code, message } = failure(error);
      send(res, status, { code, message });
    }
  });
}
