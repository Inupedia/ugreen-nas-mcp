import { fileURLToPath } from 'node:url';
import { normalizeLanguage } from '@inupedia/ugreen-nas-sdk';
import { z } from 'zod';
import { Problem } from './settings.js';

export const keyName = 'UGREEN_MCP_KEY';
const loopback = new Set(['127.0.0.1', 'localhost', '[::1]']);
export function mcpUrl(value) {
  let url;
  try { url = new URL(value); } catch { /* Validation below. */ }
  if (!url || url.pathname !== '/mcp' || url.username || url.password || url.search || url.hash
    || !(url.protocol === 'https:' || url.protocol === 'http:' && loopback.has(url.hostname))) {
    throw new Problem('invalid_endpoint', 'MCP 地址必须以 /mcp 结尾。远程地址须使用 HTTPS / Use HTTPS for remote MCP.');
  }
  return url.href;
}
const entryFile = fileURLToPath(new URL('./main.js', import.meta.url));
export function clientConfig(raw, defaultUrl) {
  const { client, transport, url } = z.strictObject({
    client: z.enum(['codex', 'claude', 'deepseek']), transport: z.enum(['stdio', 'http']),
    url: z.string().max(512).optional(),
  }).parse(raw);
  const endpoint = mcpUrl(url || defaultUrl);
  const args = [entryFile, 'stdio', endpoint];
  const command = process.execPath;
  const name = 'ugreen-nas';
  const local = transport === 'stdio';
  const envRef = '$' + '{' + keyName + '}';
  if (client === 'codex') {
    const lines = local
      ? ['command = ' + JSON.stringify(command), 'args = ' + JSON.stringify(args), 'env_vars = ["' + keyName + '"]']
      : ['url = ' + JSON.stringify(endpoint), 'bearer_token_env_var = "' + keyName + '"'];
    return { filename: 'ugreen-nas.toml', mime: 'text/plain',
      text: ['[mcp_servers.' + name + ']', ...lines, ''].join('\n') };
  }
  if (client === 'claude') {
    const config = local ? { type: 'stdio', command, args, env: { [keyName]: envRef } }
      : { type: 'http', url: endpoint, headers: { Authorization: 'Bearer ' + envRef } };
    return { filename: '.mcp.json', mime: 'application/json',
      text: JSON.stringify({ mcpServers: { [name]: config } }, null, 2) + '\n' };
  }
  const credential = '$' + '{credential:' + keyName + '}';
  const config = local ? { command, args, env: { [keyName]: credential } }
    : { url: endpoint, headers: { Authorization: 'Bearer ' + credential } };
  const patch = [{ insert: [{ id: 'mcp-server-ugreen-nas', name: '@deepseek-ai/dsh-mcp-manager/server',
    config: { serverName: name, transport: local ? 'stdio' : 'streamable-http', ...config } }] }];
  return { filename: 'ugreen-nas.cordis.patch.yml', mime: 'application/yaml',
    text: JSON.stringify(patch, null, 2) + '\n' }; // JSON is valid YAML 1.2.
}

const envLanguage = env => env.UGREEN_NAS_LANG?.trim() || env.UNC_LANG?.trim() || undefined;

export function nasLanguage(env = process.env) {
  const raw = envLanguage(env);
  if (!raw) return undefined;
  try {
    return normalizeLanguage(raw);
  } catch {
    throw new Problem('invalid_language', '语言设置无效，请使用 zh-CN 或 en-US / Unsupported NAS language. Use zh-CN or en-US.');
  }
}

const languageField = z.string().trim().min(2).max(32).transform((value, ctx) => {
  try { return normalizeLanguage(value); }
  catch {
    ctx.addIssue({ code: 'custom', message: 'Expected zh-CN or en-US' });
    return z.NEVER;
  }
});

export const credentials = z.strictObject({
  host: z.string().trim().max(512).refine(raw => {
    let url;
    try { url = new URL(raw); } catch { return false; }
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash
      || !/^https:\/\/[^\/\\%\s]+(?:\/[A-Za-z0-9_-]+)?\/?$/.test(raw)) return false;
    if (url.hostname === 'ug.link') return /^\/[A-Za-z0-9_-]+\/?$/.test(url.pathname);
    return url.pathname === '/' && (url.port !== '' || !/^\[|^\d+\.\d+\.\d+\.\d+$/.test(url.hostname)
      || /:443\/?$/.test(raw));
  }),
  token: z.string().min(12).max(8192).regex(/^ugpoa_v1\.[A-Za-z0-9._~+/=-]+$/),
  tlsMode: z.enum(['strict', 'tofu']).optional(),
  language: languageField.optional(),
});

export function directCredentials(env) {
  const legacyHost = env.UNC_NAS_URL?.trim();
  const legacyToken = env.UNC_NAS_TOKEN?.trim();
  const tlsMode = env.UGREEN_NAS_TLS_MODE?.trim() || undefined;
  const language = envLanguage(env);
  const options = { ...(tlsMode && { tlsMode }), ...(language && { language }) };
  if (legacyHost || legacyToken) return credentials.safeParse({ host: legacyHost, token: legacyToken, ...options });

  const linkId = env.UGREEN_NAS_UGLINK_ID?.trim();
  const shortUrl = linkId && /^[A-Za-z0-9_-]+$/.test(linkId) ? 'https://ug.link/' + linkId : undefined;
  return credentials.safeParse({
    host: env.UGREEN_NAS_URL?.trim() || shortUrl,
    token: env.UGREEN_NAS_TOKEN?.trim(),
    ...options,
  });
}
