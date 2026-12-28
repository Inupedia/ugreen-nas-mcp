import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { get } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const root = await mkdtemp(path.join(tmpdir(), 'ugreen-mcp-test-'));
process.env.UGREEN_MCP_DATA_DIR = root;
const { catalog, canonicalPath, defaults } = await import('../src/catalog.js');
const { openSettings, initAdminKey, Problem } = await import('../src/settings.js');
const { createService } = await import('../src/service.js');
const { createHttp } = await import('../src/http.js');
const { clientConfig, credentials, directCredentials, mcpUrl } = await import('../src/configuration.js');
const { errorFor, loginCommand, redact } = await import('../src/unc.js');

test('canonical paths and typed builders reject path and option ambiguity', () => {
  for (const value of ['/', '/volume1', '/volume01/Docs', 'home/a', '/volume1/Docs//x', '/volume1/Docs/../Private',
    '/volume1/Docs/%2e%2e', '/volume1/Docs\\Private', '/volume1/Docs/ .', '/home/guest/#Recycle',
    '/volume1/Docs/x:stream', '/volume1/Docs/\u0000', '/volume1/Docs/\u200d', '/volume1/Docs/notes.']) {
    assert.equal(canonicalPath(value), false, value);
  }
  for (const value of ['/volume1/资料/甲 乙.txt', '/home/alice/Docs', '/volume123/Shared/-output']) {
    assert.equal(canonicalPath(value), true);
  }
  assert.equal(catalog.get('nas_docker_search').schema.safeParse({ device: 'nas', query: '--token=bad' }).success, false);
  assert.equal(catalog.get('nas_file_ls').schema.safeParse({ device: 'nas', path: '/home/a', output: '/local' }).success, false);
  assert.equal(catalog.get('nas_file_cat').schema.safeParse({ device: 'nas', path: '/home/a', length: 999999 }).success, false);
  assert.equal(catalog.get('nas_download_status').schema.safeParse({ device: 'nas', taskId: '18446744073709551616' }).success, false);
  const tee = catalog.get('nas_file_tee');
  const args = tee.schema.parse({ device: 'nas', path: '/home/a/example', content: '--token=literal\n新行' });
  assert.deepEqual(tee.build(args), ['/home/a/example', '--mode=write']);
  assert.equal(tee.stdin(args), '--token=literal\n新行');
  const search = catalog.get('nas_search_title');
  assert.deepEqual(search.build(search.schema.parse({ device: 'nas', path: '/home/a/example', query: 'report', limit: 20 })),
    ['report', '-R', '--stream-timeout=20', '--path=/home/a/example', '--limit=20']);
  const gpu = catalog.get('nas_docker_gpu_check');
  assert.deepEqual(gpu.build(gpu.schema.parse({ device: 'nas' })), ['--vendor=nvidia']);
  assert.deepEqual(gpu.build(gpu.schema.parse({ device: 'nas', vendor: 'amd' })), ['--vendor=amd']);
  assert.ok(defaults.every(id => !catalog.get(id).mutation && !catalog.get(id).approval));
});

test('client snippets, NAS host validation and credential redaction', () => {
  const endpoint = 'https://mcp.example.com/mcp';
  for (const client of ['codex', 'claude', 'deepseek']) {
    for (const transport of ['stdio', 'http']) {
      const config = clientConfig({ client, transport }, endpoint);
      assert.ok(config.text.includes(endpoint));
      assert.ok(config.text.includes('UGREEN_MCP_KEY'));
      if (client !== 'codex') assert.doesNotThrow(() => JSON.parse(config.text));
    }
  }
  assert.throws(() => mcpUrl('http://mcp.example.com/mcp'));
  assert.throws(() => mcpUrl('https://user:pass@mcp.example.com/mcp'));
  const token = 'ugpoa_v1.TestTokenForUnitTest';
  const remote = loginCommand({ host: 'https://ug.link/qa-nas/', token });
  assert.deepEqual(remote.args.slice(-4), ['--uglink-id', 'qa-nas', '--token', token]);
  assert.deepEqual(remote.extra, {});
  const local = loginCommand({ host: 'https://192.168.1.4:9443', token, language: 'zh-CN' });
  assert.deepEqual(local.args.slice(-4), ['--host', 'https://192.168.1.4:9443', '--token', token]);
  assert.deepEqual(local.extra, { UNC_LANG: 'zh-CN', UGREEN_NAS_LANG: 'zh-CN' });
  assert.deepEqual(redact(local.args).slice(-2), ['--token', '[REDACTED]']);
  for (const host of ['https://192.168.1.4:9443', 'https://ug.link/qa-nas', 'https://nas.example.com', 'https://[::1]:9443']) {
    assert.equal(credentials.safeParse({ host, token }).success, true, host);
  }
  for (const host of ['http://192.168.1.4:9443', 'https://192.168.1.4', 'https://ug.link/', 'https://nas.example.com/a',
    'https://u:p@nas.example.com', 'https://nas.example.com?x=2', 'https://nas.example.com/../']) {
    assert.equal(credentials.safeParse({ host, token }).success, false, host);
  }
  const output = redact({ api_token: token, message: 'Authorization: Bearer fakebearer123', nested: [{ password: 'fake' }] });
  assert.deepEqual(output, { api_token: '[REDACTED]', message: 'Authorization: Bearer [REDACTED]',
    nested: [{ password: '[REDACTED]' }] });
  assert.equal(redact('received ' + token), 'received [REDACTED]');
  assert.equal(errorFor({ stderr: '' }, { error: 'PermissionDenied (HTTP 403) [request_id=401abc]' }).code, 'nas_denied');
  assert.equal(errorFor({ stderr: '' }, { error: 'Unauthenticated (HTTP 401)' }).code, 'unauthenticated');
  assert.equal(errorFor({ stderr: '' }, { error: 'app_not_available: Docker is unavailable (version_too_low)' }).code, 'compatibility');
  assert.equal(errorFor({ stderr: '' }, { error: 'Unexpected failure [request_id=403abc]' }).code, 'unc_failed');
});

test('only write timeouts produce an unknown NAS outcome', () => {
  const result = { stderr: '' };
  const timeout = { success: false, error: 'rpc error: code = DeadlineExceeded desc = context deadline exceeded' };
  assert.equal(errorFor(result, timeout, true).code, 'outcome_unknown');
  assert.equal(errorFor(result, timeout).code, 'unc_failed');
  assert.equal(errorFor(result, { error: 'PermissionDenied (HTTP 403)' }, true).code, 'nas_denied');
});

test('direct credentials accept native CLI settings without mixing credential pairs', () => {
  const token = 'ugpoa_v1.TestFixture';
  const native = { UGREEN_NAS_TOKEN: token, UGREEN_NAS_UGLINK_ID: 'test-nas' };
  assert.deepEqual(directCredentials(native).data, { host: 'https://ug.link/test-nas', token });
  const host = 'https://192.168.1.4:9443';
  assert.deepEqual(directCredentials({ ...native, UGREEN_NAS_URL: host }).data, { host, token });
  assert.equal(directCredentials({ ...native, UGREEN_NAS_UGLINK_ID: 'test-nas/' }).success, false);
  assert.equal(directCredentials({ ...native, UNC_NAS_URL: host }).success, false);
  assert.deepEqual(directCredentials({ ...native, UNC_NAS_URL: host, UNC_NAS_TOKEN: token }).data, { host, token });
  assert.deepEqual(directCredentials({ ...native, UGREEN_NAS_LANG: 'zh' }).data,
    { host: 'https://ug.link/test-nas', token, language: 'zh-CN' });
  assert.deepEqual(directCredentials({ UNC_NAS_URL: host, UNC_NAS_TOKEN: token, UNC_LANG: 'en_US.UTF-8' }).data,
    { host, token, language: 'en-US' });
  assert.equal(directCredentials({ ...native, UGREEN_NAS_LANG: 'fr-FR' }).success, false);
});

test('direct stdio reports missing settings and offers read-only tools when configured', async () => {
  const probe = async (env, check) => {
    const client = new Client({ name: 'direct-test', version: '1.0.0' });
    const transport = new StdioClientTransport({ command: process.execPath,
      args: ['src/main.js', 'direct'], env: { ...env, UGREEN_MCP_DATA_DIR: root }, stderr: 'pipe' });
    try {
      await client.connect(transport);
      await check(client);
    } finally { await client.close(); }
  };
  await probe({ UNC_NAS_URL: '', UNC_NAS_TOKEN: '' }, async client => {
    assert.deepEqual((await client.listTools()).tools.map(t => t.name), ['nas_devices']);
    const reply = await client.callTool({ name: 'nas_devices' });
    assert.equal(JSON.parse(reply.content[0].text)[0].code, 'setup_required');
  });
  const credentials = { UNC_NAS_URL: 'https://127.0.0.1:1', UNC_NAS_TOKEN: 'ugpoa_v1.TestFixture' };
  await probe(credentials, async client => {
    const names = (await client.listTools()).tools.map(t => t.name);
    assert.deepEqual(names, ['nas_devices', ...[...catalog.values()].filter(tool => !tool.approval && !tool.mutation).map(tool => tool.id)]);
    assert.ok(names.includes('nas_file_ls') && names.includes('nas_app_ls'));
    assert.ok(names.every(name => /^[A-Za-z0-9_.-]+$/.test(name)));
    const denied = await client.callTool({ name: 'nas_file_tee', arguments: { device: 'nas', path: '/volume1/Docs/a.txt', content: 'a' } });
    assert.equal(denied.isError, true);
    assert.equal(JSON.parse(denied.content[0].text).code, 'denied');
  });
  await probe({ ...credentials, UGREEN_NAS_TOOLS: 'nas_app_ls' }, async client => {
    assert.deepEqual((await client.listTools()).tools.map(t => t.name), ['nas_devices', ...defaults, 'nas_app_ls']);
  });
  await probe({ UGREEN_NAS_TOKEN: credentials.UNC_NAS_TOKEN, UGREEN_NAS_UGLINK_ID: 'test-nas',
    UGREEN_NAS_TOOLS: 'nas_file_tag_file get' }, async client => {
    assert.deepEqual((await client.listTools()).tools.map(t => t.name), ['nas_devices', ...defaults, 'nas_file_tag_file_get']);
  });
  const { authorize } = await import('../src/service.js');
  const file = catalog.get('nas_file_ls');
  const device = { enabled: true, verified: true, tools: [file.id], pathIsolation: false, useNasAcl: true, roots: [] };
  assert.doesNotThrow(() => authorize(device, file, { path: '/volume1/Docs' }));
  assert.throws(() => authorize(device, file, { path: '/volume1/Docs/../Private' }), error => error.code === 'out_of_scope');
  const scoped = { ...device, pathIsolation: true, useNasAcl: false, roots: ['/volume1/Docs'] };
  assert.throws(() => authorize(scoped, file, { path: '/volume1/Private' }), error => error.code === 'out_of_scope');
});

test('a non-baseline unc qualification is tied to its binary and the current contract', async () => {
  const { baselineVersion, contractFingerprint, qualified, receiptPath, sha256File } = await import('../src/unc-release.js');
  const { writeFile } = await import('node:fs/promises');
  const candidate = path.join(root, 'qualification-fixture');
  const version = '9.0.1';
  await writeFile(candidate, 'candidate fixture');
  assert.equal(await qualified(candidate, baselineVersion), true);
  assert.equal(await qualified(candidate, version), false);
  const sha256 = await sha256File(candidate);
  await writeFile(receiptPath(candidate), JSON.stringify([{ version, sha256, contract: 'previous contract' }]));
  assert.equal(await qualified(candidate, version), false);
  await writeFile(receiptPath(candidate), JSON.stringify([{ version, sha256, contract: contractFingerprint() }]));
  assert.equal(await qualified(candidate, version), true);
  await writeFile(candidate, 'changed candidate');
  assert.equal(await qualified(candidate, version), false);
});

test('approval history has its own capacity and retention', async () => {
  let clock = 0;
  const tool = catalog.get('nas_file_tee');
  const device = { id: 'nas', enabled: true, verified: true, revision: 1, tools: [tool.id],
    pathIsolation: true, roots: ['/volume1/Docs'] };
  const service = createService({ device: () => device, client: () => ({ devices: ['nas'] }) }, {}, () => clock);
  const submit = () => service.call('client', tool, { device: device.id, path: '/volume1/Docs/a.txt', content: 'fixture' });
  const { approvalId: first } = await submit();
  await service.decide(first, false);
  for (let i = 0; i < 256; i++) {
    const { approvalId } = await submit();
    await service.decide(approvalId, false);
  }
  assert.throws(() => service.status('client', first), { code: 'not_found' });
  const { approvalId: latest } = await submit();
  await service.decide(latest, false);
  assert.equal(service.queue().length, 0);
  assert.equal(service.status('client', latest).state, 'rejected');
  clock += 30 * 60 * 1000;
  assert.throws(() => service.status('client', latest), { code: 'not_found' });
});

test('gateway through both MCP transports and authenticated administration', async t => {
  const store = await openSettings();
  const adminKey = initAdminKey();
  t.after(async () => { await store.release(); await rm(root, { recursive: true, force: true }); });
  await assert.rejects(openSettings(), error => error.code === 'ELOCKED');
  let clock = Date.now();
  let online = true;
  let executions = [];
  let completed;
  let readGate;
  let writeError;
  const service = createService(store, {
    async status(id) { return { authenticated: online && id === 'nas' }; },
    async logout() { online = false; },
    async login() { online = true; },
    async run(tool, args) {
      executions.push({ tool: tool.id, args });
      if (tool.id === 'nas_file_ls' && readGate) await readGate;
      if (tool.id === 'nas_file_tee') {
        if (completed) await completed;
        if (writeError) throw writeError;
      }
      if (tool.id === 'nas_search_title') return { success: true, data: { task_removed: true,
        results: { ordered_items: [
          { file_path: '/volume1/Docs/report.txt', file_name: 'report.txt' },
          { file_path: '/volume1/Docs-Private/secret.txt', file_name: 'secret.txt' },
          { file_path: '/volume1/Docs/../Private/doc.txt', file_name: 'doc.txt' },
        ] } } };
      return { success: true };
    },
  }, () => clock);
  const hosts = new Set();
  const origins = new Set();
  const server = createHttp({ store, service, adminKey, hosts, origins, endpoint: 'http://127.0.0.1:3789/mcp' });
  const activeClients = [];
  // Close clients before their shared HTTP listener.
  t.after(async () => {
    for (const client of activeClients) await client.close();
    await new Promise(resolve => server.close(resolve));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  hosts.add('127.0.0.1:' + port);
  const base = 'http://127.0.0.1:' + port;
  origins.add(base);
  const admin = (resource, payload, method) => fetch(base + '/api/' + resource, {
    method: method || (payload === undefined ? 'GET' : 'POST'), headers: { 'X-Admin-Key': adminKey, 'Content-Type': 'application/json' },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  const rpc = client => async (tool, args = {}) => {
    const result = await client.callTool({ name: tool, arguments: args });
    return { error: result.isError === true, data: JSON.parse(result.content[0].text) };
  };
  const httpClient = async key => {
    const client = new Client({ name: 'test-http', version: '1.0.0' });
    activeClients.push(client);
    await client.connect(new StreamableHTTPClientTransport(new URL(base + '/mcp'),
      { requestInit: { headers: { Authorization: 'Bearer ' + key } } }));
    return client;
  };

  assert.equal((await fetch(base + '/api/state')).status, 401);
  assert.equal((await fetch(base + '/mcp')).status, 401);
  const hostStatus = await new Promise((resolve, reject) => {
    get(base, { headers: { Host: 'untrusted.example' } }, response => {
      response.resume();
      resolve(response.statusCode);
    }).on('error', reject);
  });
  assert.equal(hostStatus, 403);
  assert.equal((await fetch(base, { headers: { Origin: 'https://untrusted.example' } })).status, 403);
  assert.equal((await fetch(base)).status, 404);
  assert.equal((await admin('audit')).status, 404);
  assert.equal((await admin('devices', { id: 'nas', label: 'NAS 一' })).status, 200);
  await admin('devices', { id: 'second', label: 'NAS 二' });
  const issued = await (await admin('clients', { label: 'Client 1', devices: ['nas'] })).json();
  const other = await (await admin('clients', { label: 'Client 2', devices: ['nas', 'second'] })).json();
  const headers = { Authorization: 'Bearer ' + issued.key };
  assert.equal((await fetch(base + '/api/state', { headers })).status, 401);

  const http = await httpClient(issued.key);
  const call = rpc(http);
  assert.deepEqual((await http.listTools()).tools.map(tool => tool.name), ['nas_devices', 'nas_request_status']);
  assert.equal((await call('nas_devices')).data[0].available, false);
  await admin('devices/nas/check', {});
  assert.ok((await http.listTools()).tools.some(tool => tool.name === 'nas_taskmgr_overview'));
  assert.equal((await call('nas_taskmgr_overview', { device: 'second' })).data.code, 'denied');
  assert.equal((await call('nas_file_tee', { device: 'nas', path: '/volume1/Docs/a', content: 'new' })).data.code, 'denied');
  assert.equal(executions.length, 0);

  const policy = { id: 'nas', label: 'NAS 一', enabled: true, pathIsolation: true, roots: ['/volume1/Docs'],
    downloadOrigins: ['https://downloads.example.com/'],
    tools: [...defaults, 'nas_file_ls', 'nas_file_tee', 'nas_search_title', 'nas_file_mv', 'nas_file_rm', 'nas_download_create',
      'nas_file_tag_file get'] };
  await admin('devices', { ...policy, pathIsolation: false });
  assert.equal((await call('nas_file_ls', { device: 'nas', path: '/volume1/Docs' })).data.code, 'path_policy');
  assert.ok((await (await admin('devices', policy)).json()).tools.includes('nas_file_tag_file_get'));
  assert.equal((await call('nas_file_ls', { device: 'nas', path: '/volume1/DocsSibling' })).data.code, 'out_of_scope');
  assert.equal((await call('nas_file_mv', { device: 'nas', source: '/volume1/Docs/a', destination: '/volume1/Private/b' })).data.code, 'out_of_scope');
  assert.equal((await call('nas_file_rm', { device: 'nas', path: '/volume1/Docs' })).data.code, 'protected_root');
  assert.equal((await call('nas_download_create', { device: 'nas', path: '/volume1/Docs', url: 'https://other.example.com/a' })).data.code, 'download_origin');
  assert.equal((await call('nas_download_create', { device: 'nas', path: '/volume1/Docs', url: 'https://127.0.0.1/a' })).data.code, 'invalid_input');
  assert.equal((await call('nas_file_ls', { device: 'nas', path: '/volume1/Docs', yes: true })).data.code, 'invalid_input');
  assert.equal(executions.length, 0);
  assert.equal((await call('nas_file_ls', { device: 'nas', path: '/volume1/Docs' })).data.success, true);
  assert.equal((await call('nas_search_title', { device: 'nas', path: '/volume1/Docs', query: 'report' })).data.items.length, 1);

  const restrictions = { label: 'Monitor', devices: ['nas'], tools: ['nas_taskmgr_overview'] };
  const adminCommand = spawn(process.execPath, ['src/main.js', 'admin', 'client', 'add-json'], {
    env: { ...process.env, UGREEN_MCP_PORT: String(port), UGREEN_MCP_ADMIN_KEY: adminKey },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let output = '';
  adminCommand.stdout.setEncoding('utf8').on('data', chunk => { output += chunk; });
  adminCommand.stdin.end(JSON.stringify(restrictions));
  assert.equal((await once(adminCommand, 'close'))[0], 0);
  const monitor = await httpClient(JSON.parse(output).key);
  assert.deepEqual((await monitor.listTools()).tools.map(tool => tool.name),
    ['nas_devices', 'nas_request_status', 'nas_taskmgr_overview']);
  assert.equal((await rpc(monitor)('nas_taskmgr_overview', { device: 'nas' })).data.success, true);
  assert.equal((await rpc(monitor)('nas_file_tee', { device: 'nas', path: '/volume1/Docs/a.txt', content: 'fixture' })).data.code, 'denied');

  const stdio = new Client({ name: 'test-stdio', version: '1.0.0' });
  activeClients.push(stdio);
  await stdio.connect(new StdioClientTransport({ command: process.execPath,
    args: ['src/main.js', 'stdio', base + '/mcp'], env: { ...process.env, UGREEN_MCP_KEY: issued.key }, stderr: 'pipe' }));
  assert.deepEqual((await stdio.listTools()).tools.map(tool => tool.name), (await http.listTools()).tools.map(tool => tool.name));
  const stdioCall = rpc(stdio);
  const createRequest = () => stdioCall('nas_file_tee', { device: 'nas', path: '/volume1/Docs/a.txt', content: '测试内容' });
  const initial = executions.length;
  const { approvalId } = (await createRequest()).data;
  assert.ok(approvalId);
  assert.equal(executions.length, initial);
  const unrelated = rpc(await httpClient(other.key));
  assert.equal((await unrelated('nas_request_status', { approvalId })).data.code, 'not_found');
  const queue = await (await admin('approvals')).json();
  assert.equal(queue[0].preview.content.text, '测试内容');
  assert.equal(Object.hasOwn(queue[0], 'args'), false);
  const url = 'approvals/' + approvalId;
  let finish;
  completed = new Promise(resolve => { finish = resolve; });
  const approving = admin(url, { approved: true });
  try {
    for (let i = 0; executions.length === initial && i < 30; i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal((await call('nas_request_status', { approvalId })).data.state, 'running');
    assert.equal((await admin(url, { approved: true })).status, 409);
    assert.equal((await admin('devices', policy)).status, 409);
  } finally { finish(); }
  assert.equal((await (await approving).json()).state, 'completed');
  assert.equal((await call('nas_request_status', { approvalId })).data.result.success, true);
  assert.equal(executions.length, initial + 1);

  const rejected = (await createRequest()).data.approvalId;
  await admin('approvals/' + rejected, { approved: false });
  assert.equal((await call('nas_request_status', { approvalId: rejected })).data.state, 'rejected');
  const expired = (await createRequest()).data.approvalId;
  clock += 301000;
  assert.equal((await admin('approvals/' + expired, { approved: true })).status, 409);
  assert.equal((await call('nas_request_status', { approvalId: expired })).data.state, 'expired');
  const stale = (await createRequest()).data.approvalId;
  await admin('devices', policy);
  assert.equal((await admin('approvals/' + stale, { approved: true })).status, 409);
  assert.equal((await call('nas_request_status', { approvalId: stale })).data.state, 'invalidated');
  assert.equal(executions.length, initial + 1);

  const { approvalId: retryable } = (await createRequest()).data;
  const beforeReads = executions.length;
  let releaseReads;
  readGate = new Promise(resolve => { releaseReads = resolve; });
  const reads = Array.from({ length: 8 }, () => call('nas_file_ls', { device: 'nas', path: '/volume1/Docs' }));
  try {
    for (let i = 0; executions.length < beforeReads + reads.length && i < 100; i++) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.equal(executions.length, beforeReads + reads.length);
    assert.equal((await admin('approvals/' + retryable, { approved: true })).status, 429);
    assert.equal((await call('nas_request_status', { approvalId: retryable })).data.state, 'pending');
  } finally {
    releaseReads();
    await Promise.all(reads);
  }
  writeError = new Problem('outcome_unknown', 'Fixture: CLI timed out after starting a write.', 502);
  assert.equal((await (await admin('approvals/' + retryable, { approved: true })).json()).state, 'unknown');
  assert.equal((await call('nas_request_status', { approvalId: retryable })).data.result.code, 'outcome_unknown');
  assert.equal((await admin('approvals/' + retryable, { approved: true })).status, 409);

  for (const name of ['nas_file_tag_file_get', 'nas_file_tag_file get']) {
    assert.equal((await call(name, { device: 'nas', path: '/volume1/Docs/a.txt' })).data.success, true);
    assert.equal(executions.at(-1).tool, 'nas_file_tag_file_get');
  }

  assert.equal((await admin('devices/nas/link', {})).status, 404);
  assert.equal((await admin('devices/nas/logout', {})).status, 200);
  assert.equal((await call('nas_devices')).data[0].available, false);
  assert.equal((await (await admin('devices/nas/login', {
    host: 'https://192.168.1.4:9443', token: 'ugpoa_v1.TestFixture',
  })).json()).authenticated, true);
  const revoked = (await createRequest()).data.approvalId;
  assert.equal((await admin('clients/' + issued.id, undefined, 'DELETE')).status, 200);
  assert.equal((await admin('approvals/' + revoked, { approved: true })).status, 409);
  assert.equal((await fetch(base + '/mcp', { headers })).status, 401);
  assert.equal((await admin('devices/nas', undefined, 'DELETE')).status, 200);
  assert.deepEqual((await unrelated('nas_devices')).data.map(device => device.id), ['second']);

  await assert.rejects(readFile(path.join(root, 'audit.jsonl')), { code: 'ENOENT' });
  assert.equal((await readFile(path.join(root, 'settings.json'), 'utf8')).includes(other.key), false);
});
