#!/usr/bin/env node
import { once } from 'node:events';
import { createHttp } from './http.js';
import { createBackend } from './backend.js';
import { createService, failure } from './service.js';
import { initAdminKey, openSettings } from './settings.js';
import { keyName, mcpUrl, nasLanguage } from './configuration.js';
import { identity, startStdio } from './mcp.js';
import { direct } from './direct.js';
import { admin } from './admin.js';

async function serve() {
  const bind = process.env.UGREEN_MCP_BIND || '127.0.0.1';
  const port = Number(process.env.UGREEN_MCP_PORT ?? '3789');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid UGREEN_MCP_PORT.');
  nasLanguage();
  const localHosts = ['127.0.0.1', 'localhost', '[::1]'].map(host => host + ':' + port);
  const localUrl = 'http://127.0.0.1:' + port;
  const endpoint = mcpUrl(process.env.UGREEN_MCP_PUBLIC_URL || localUrl + '/mcp');
  const publicEndpoint = new URL(endpoint);
  const hosts = new Set([...localHosts, publicEndpoint.host]);
  const origins = new Set([...localHosts.map(host => 'http://' + host), publicEndpoint.origin]);
  const adminKey = initAdminKey();
  const store = await openSettings();
  const backend = createBackend();
  const service = createService(store, backend);
  const server = createHttp({ store, service, adminKey, hosts, origins, endpoint,
    serveAdmin: process.env.UGREEN_MCP_DISABLE_ADMIN !== '1' });
  try {
    server.listen(port, bind);
    await once(server, 'listening');
  } catch (error) {
    backend.close?.();
    await store.release();
    throw error;
  }
  process.stderr.write('UGREEN NAS MCP • ' + endpoint + '\n');
  let closing = false;
  const stop = () => {
    if (closing) return;
    closing = true;
    server.close(async () => {
      backend.close?.();
      await store.release();
      process.exit(0);
    });
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

async function main() {
  const [mode = 'serve', ...args] = process.argv.slice(2);
  if (mode === 'serve' && args.length === 0) return serve();
  if (mode === 'direct' && args.length === 0) return direct();
  if (mode === 'admin') return admin(args);
  if (['--version', '-v', '-V'].includes(mode) && args.length === 0) {
    process.stdout.write(identity.version + '\n');
    return;
  }
  if (mode === 'admin-key' && args.length === 0) {
    process.stdout.write(initAdminKey() + '\n');
    return;
  }
  if (mode === 'stdio' && args.length <= 1) {
    const url = mcpUrl(args[0] || process.env.UGREEN_MCP_PUBLIC_URL || 'http://127.0.0.1:3789/mcp');
    const key = process.env[keyName];
    if (!/^[A-Za-z0-9_-]{43}$/.test(key ?? '')) throw new Error('Set UGREEN_MCP_KEY in the MCP client environment.');
    return startStdio(url, key);
  }
  if (['--help', '-h', 'help'].includes(mode)) {
    process.stdout.write('ugreen-nas-mcp direct | serve | admin <command> | admin-key | stdio [MCP URL]\n');
    return;
  }
  throw new Error('Usage: ugreen-nas-mcp direct | serve | admin <command> | admin-key | stdio [MCP URL]');
}

main().catch(error => {
  const problem = failure(error);
  const localMessage = error.code ? problem.message : error.message;
  process.stderr.write('ugreen-nas-mcp: ' + localMessage + '\n');
  process.exitCode = 1;
});
