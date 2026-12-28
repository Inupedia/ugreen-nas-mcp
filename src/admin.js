import { stdin, stdout } from 'node:process';
import { z } from 'zod';
import { deviceId } from './catalog.js';
import { directCredentials, mcpUrl, nasLanguage } from './configuration.js';
import { initAdminKey, Problem } from './settings.js';

const help = `ugreen-nas-mcp admin <command>

  state                         List devices, clients and the tool catalog
  health                        Inspect the selected backend
  device save                   Read a device policy JSON object from stdin
  device login <id>             Read NAS URL/UGREENlink ID and token from the environment
  device check|status|logout|remove <id>
  client add <label> <device> [<device> ...]   Issue a key, shown once in the JSON output
  client add-json                Read label, devices and optional tool allowlist from stdin
  client revoke <id>
  approvals                     List pending approvals
  approve|reject <id>           Decide a single request
  config <codex|claude|deepseek> <stdio|http> [MCP URL]

The admin CLI connects to the local gateway on UGREEN_MCP_PORT (default 3789).
Set UGREEN_MCP_ADMIN_KEY to use a gateway with a different data directory.
`;

async function stdinJson() {
  const chunks = [];
  let length = 0;
  for await (const chunk of stdin) {
    length += chunk.length;
    if (length > 128 * 1024) throw new Problem('body_limit', 'Policy input is too large.');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new Problem('invalid_input', 'Provide a JSON object on stdin.'); }
}

async function requestFor([command, action, ...args]) {
  const get = path => ({ path, method: 'GET' });
  const post = (path, body) => ({ path, method: 'POST', body });
  const remove = path => ({ path, method: 'DELETE' });
  if (['state', 'health', 'approvals'].includes(command) && action === undefined) return get(command);
  if (command === 'device') {
    if (action === 'save' && args.length === 0) return post('devices', await stdinJson());
    if (args.length === 1 && ['login', 'check', 'status', 'logout', 'remove'].includes(action)) {
      const path = 'devices/' + deviceId.parse(args[0]);
      if (action === 'remove') return remove(path);
      if (action === 'login') {
        nasLanguage(process.env);
        const input = directCredentials(process.env);
        if (!input.success) {
          throw new Problem('invalid_input', 'Set a valid NAS endpoint, token, and optional TLS mode or language in the environment.');
        }
        return post(path + '/login', input.data);
      }
      return post(path + '/' + action, {});
    }
  }
  if (command === 'client' && action === 'add-json' && args.length === 0) return post('clients', await stdinJson());
  if (command === 'client' && action === 'add' && args.length >= 2) {
    return post('clients', { label: args[0], devices: args.slice(1).map(id => deviceId.parse(id)) });
  }
  if (command === 'client' && action === 'revoke' && args.length === 1) {
    return remove('clients/' + z.uuid().parse(args[0]));
  }
  if (['approve', 'reject'].includes(command) && action && args.length === 0) {
    return post('approvals/' + z.uuid().parse(action), { approved: command === 'approve' });
  }
  if (command === 'config' && action && [1, 2].includes(args.length)) {
    return post('config', { client: action, transport: args[0], ...(args[1] && { url: mcpUrl(args[1]) }) });
  }
  throw new Problem('usage', 'Invalid admin command. Run ugreen-nas-mcp admin --help.');
}

export async function admin(args) {
  if (!args.length || (args.length === 1 && ['help', '--help', '-h'].includes(args[0]))) {
    stdout.write(help);
    return;
  }
  const { path, method, body } = await requestFor(args);
  const port = Number(process.env.UGREEN_MCP_PORT ?? '3789');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Problem('invalid_port', 'Invalid UGREEN_MCP_PORT.');
  const key = process.env.UGREEN_MCP_ADMIN_KEY ?? initAdminKey();
  if (!/^[A-Za-z0-9_-]{43}$/.test(key)) throw new Problem('invalid_key', 'Invalid gateway admin key.');
  let response;
  try {
    response = await fetch('http://127.0.0.1:' + port + '/api/' + path, {
      method, redirect: 'error', signal: AbortSignal.timeout(120_000),
      headers: { 'X-Admin-Key': key, ...(body !== undefined && { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Problem('gateway_unavailable', 'Cannot reach the local gateway or the operation timed out.');
  }
  const result = await response.json();
  if (!response.ok) throw new Problem('gateway_error', `Gateway returned ${response.status} [${result.code}]. ${result.message}`);
  stdout.write(JSON.stringify(result, null, 2) + '\n');
}
