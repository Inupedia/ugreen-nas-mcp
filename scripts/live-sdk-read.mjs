#!/usr/bin/env node
/**
 * Read-only live check of the SDK-backed MCP server.
 * Loads UGREEN_NAS_TOKEN and UGREEN_NAS_URL or UGREEN_NAS_UGLINK_ID.
 * Prints tool status only. Never prints the token or the UGREENlink id.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

function loadEnv(path) {
  if (!path) return;
  let text;
  try { text = readFileSync(path, 'utf8'); } catch { return; }
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq < 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (!process.env[key]) process.env[key] = value;
  }
}

function redact(value) {
  return String(value).replace(/ugpoa_v1\.[^\s"']+/g, 'ugpoa_v1.[REDACTED]').replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]');
}

loadEnv(process.env.UGREEN_ENV_FILE || new URL('../../ugreen-nas-cli/.env', import.meta.url));
const token = process.env.UGREEN_NAS_TOKEN;
const host = process.env.UNC_NAS_URL || process.env.UGREEN_NAS_URL
  || (process.env.UGREEN_NAS_UGLINK_ID ? 'https://ug.link/' + process.env.UGREEN_NAS_UGLINK_ID : '');
if (!token || !host) {
  console.error('Set UGREEN_NAS_TOKEN and UGREEN_NAS_URL or UGREEN_NAS_UGLINK_ID.');
  process.exit(2);
}

const data = mkdtempSync(join(tmpdir(), 'ugreen-mcp-live-'));
const stderr = [];
const transport = new StdioClientTransport({
  command: process.execPath,
  args: ['src/main.js', 'direct'],
  stderr: 'pipe',
  env: {
    ...process.env,
    UGREEN_MCP_BACKEND: 'sdk',
    UGREEN_MCP_DATA_DIR: data,
    UGREEN_MCP_UNC_BIN: '',
    UNC_NAS_URL: host,
    UNC_NAS_TOKEN: token,
  },
});
transport.stderr?.on('data', chunk => stderr.push(chunk));
const client = new Client({ name: 'sdk-live-read', version: '0.4.0' });
const tools = ['nas_ctl_os_identity', 'nas_taskmgr_overview', 'nas_taskmgr_cpu', 'nas_taskmgr_mem',
  'nas_storage_disk_ls', 'nas_storage_pool_ls', 'nas_storage_volume_ls', 'nas_docker_ps', 'nas_app_ls',
  'nas_doctor', 'nas_network_iface_ls', 'nas_download_ls', 'nas_ctl_hardware_fan'];

function summarize(body) {
  if (!body || typeof body !== 'object') return { type: typeof body };
  const summary = { success: body.success, code: body.code, keys: Object.keys(body).slice(0, 12) };
  if (typeof body.model === 'string') summary.model = body.model;
  if (typeof body.system_version === 'string') summary.systemVersion = body.system_version;
  for (const key of ['volumes', 'disks', 'pools', 'result', 'apps', 'items']) {
    if (Array.isArray(body[key])) summary[key] = body[key].length;
  }
  return summary;
}

const report = { backend: 'sdk', transport: host.includes('ug.link') ? 'ugreenlink' : 'url', tools: {} };
try {
  await client.connect(transport);
  const devices = JSON.parse((await client.callTool({ name: 'nas_devices' }, undefined, { timeout: 90_000 })).content[0].text);
  report.devices = Array.isArray(devices) ? devices.map(device => ({ id: device.id, available: device.available, code: device.code })) : { code: devices.code };
  for (const name of tools) {
    const reply = await client.callTool({ name, arguments: { device: 'nas' } }, undefined, { timeout: 90_000 });
    const body = JSON.parse(reply.content[0].text);
    report.tools[name] = { isError: Boolean(reply.isError), ...summarize(body), message: body.message ? redact(body.message) : undefined };
  }
} catch (error) {
  report.failed = redact(error?.message || error);
} finally {
  await client.close().catch(() => {});
  rmSync(data, { recursive: true, force: true });
}
if (stderr.length) report.stderr = redact(Buffer.concat(stderr).toString('utf8')).slice(0, 500);
console.log(JSON.stringify(report, null, 2));
process.exitCode = report.failed || report.devices?.some?.(device => device.available === false) ? 1 : 0;
