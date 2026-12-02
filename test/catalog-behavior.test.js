import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { catalog } from '../src/catalog.js';
import { contractSample } from '../scripts/verify-unc.js';

const writes = new Set(`
  nas_file_mkdir nas_file_rm nas_file_touch nas_file_cp nas_file_mv nas_file_tee
  nas_file_quota_set nas_file_upload nas_file_tag_add nas_file_tag_delete nas_file_tag_file_add nas_file_tag_file_delete
  nas_docker_pull nas_docker_start nas_docker_stop nas_docker_restart nas_docker_compose_start
  nas_docker_compose_stop nas_docker_compose_restart nas_docker_compose_delete nas_download_pause
  nas_download_resume nas_download_retry nas_download_rm nas_download_create nas_app_start
  nas_app_stop nas_app_update nas_app_uninstall nas_app_install
`.trim().split(/\s+/));
const approvedReads = new Set(['nas_file_getfattr', 'nas_storage_disk_smart', 'nas_docker_logs', 'nas_docker_compose_logs']);
const root = '/volume1/Fixture';
const allowedFile = root + '/example.txt';
const deniedFile = '/volume1/Fixture-private/example.txt';

function upstream(tool) {
  if (tool.id === 'nas_search_title') return { success: true, data: { task_removed: true, next_offset: 10,
    results: { ordered_items: [{ file_path: allowedFile, file_name: 'example.txt', extra: 'internal' },
      { file_path: deniedFile, file_name: 'private.txt' }] } } };
  if (tool.id === 'nas_file_tag_filter') return { success: true, entries: [{ value: allowedFile }, { value: deniedFile }] };
  return { success: true, fixtureTool: tool.id };
}

const projected = {
  nas_search_title: { success: true, items: [{ file_path: allowedFile, file_name: 'example.txt' }],
    additionalPage: true, taskRemoved: true },
  nas_file_tag_filter: { success: true, paths: [allowedFile] },
};

test('all 88 tools keep their gateway schema, policy, approval and response behavior', async t => {
  const data = await mkdtemp(join(tmpdir(), 'ugreen-full-catalog-'));
  process.env.UGREEN_MCP_DATA_DIR = data;
  const { openSettings, initAdminKey } = await import('../src/settings.js');
  const { createService } = await import('../src/service.js');
  const { createHttp } = await import('../src/http.js');
  const store = await openSettings();
  t.after(async () => { await store.release(); await rm(data, { recursive: true, force: true }); });
  store.saveDevice({ id: 'contract', label: 'Contract fixture', enabled: true, tools: [...catalog.keys()],
    pathIsolation: true, roots: [root], downloadOrigins: ['https://example.com/'] });
  store.setVerified('contract', true);
  const credential = store.addClient({ label: 'Contract', devices: ['contract'] });
  const executions = [];
  const service = createService(store, {
    async run(tool, args) {
      executions.push({ id: tool.id, args });
      return upstream(tool);
    },
  });
  const hosts = new Set();
  const server = createHttp({ store, service, adminKey: initAdminKey(), hosts, origins: new Set(), endpoint: 'http://127.0.0.1/mcp' });
  const client = new Client({ name: 'behavior-test', version: '1.0.0' });
  t.after(async () => {
    await client.close();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = '127.0.0.1:' + server.address().port;
  hosts.add(address);
  await client.connect(new StreamableHTTPClientTransport(new URL('http://' + address + '/mcp'),
    { requestInit: { headers: { Authorization: 'Bearer ' + credential.key } } }));

  const discovered = new Map((await client.listTools()).tools.map(tool => [tool.name, tool]));
  assert.equal(catalog.size, 88);
  assert.equal(discovered.size, 90);
  for (const id of [...writes, ...approvedReads]) assert.ok(discovered.has(id), 'missing approval contract for ' + id);

  async function call(name, args) {
    const response = await client.callTool({ name, arguments: args });
    return { isError: Boolean(response.isError), body: JSON.parse(response.content[0].text) };
  }

  for (const tool of catalog.values()) {
    await t.test(tool.id, async () => {
      const discovery = discovered.get(tool.id);
      const mutation = writes.has(tool.id);
      const approval = mutation || approvedReads.has(tool.id);
      assert.equal(discovery.inputSchema.additionalProperties, false);
      assert.equal(discovery.annotations.readOnlyHint, !mutation);
      assert.equal(discovery.annotations.destructiveHint, mutation);
      const args = Object.fromEntries(Object.keys(tool.schema.shape).map(key => [key, contractSample[key]]));
      const expected = tool.schema.parse(args);
      const count = executions.length;
      const invalid = await call(tool.id, { ...args, override: true });
      assert.equal(invalid.isError, true);
      assert.equal(invalid.body.code, 'invalid_input');
      const denied = await call(tool.id, { ...args, device: 'elsewhere' });
      assert.equal(denied.isError, true);
      assert.equal(denied.body.code, 'denied');
      assert.equal(executions.length, count);
      if (tool.paths?.length) {
        const outside = await call(tool.id, { ...args, [tool.paths.at(-1)]: deniedFile });
        assert.equal(outside.isError, true);
        assert.equal(outside.body.code, 'out_of_scope');
        assert.equal(executions.length, count);
      }
      const reply = await call(tool.id, args);
      assert.equal(reply.isError, false);
      const result = projected[tool.id] ?? upstream(tool);
      if (approval) {
        assert.equal(reply.body.state, 'pending');
        assert.equal(executions.length, count);
        const id = reply.body.approvalId;
        assert.deepEqual(await service.decide(id, true), { state: 'completed' });
        assert.deepEqual((await call('nas_request_status', { approvalId: id })).body, { state: 'completed', result });
        await assert.rejects(service.decide(id, true), { code: 'conflict' });
      } else {
        assert.deepEqual(reply.body, result);
      }
      assert.equal(executions.length, count + 1);
      assert.deepEqual(executions[count], { id: tool.id, args: expected });
    });
  }
});
