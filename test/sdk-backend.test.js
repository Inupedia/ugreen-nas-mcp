import assert from 'node:assert/strict';
import { chmod, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { OpenCLIError } from '@inupedia/ugreen-nas-sdk';
import { catalog } from '../src/catalog.js';
import { sdkToolIds, createSdkBackend, dispatchSdkTool } from '../src/sdk-backend.js';
import { selectedBackend } from '../src/backend.js';
import { contractSample } from '../scripts/verify-unc.js';

function recordingClient() {
  const calls = [];
  const api = group => new Proxy({}, {
    get(_target, method) {
      return async (...args) => {
        calls.push({ method: group + '.' + String(method), args });
        return { echoed: group + '.' + method };
      };
    },
  });
  return {
    calls,
    client: {
      async ping() { calls.push({ method: 'ping', args: [] }); return { ok: true, endpoint: 'https://nas.example:9443', probe: 'osIdentity' }; },
      async capabilities() { calls.push({ method: 'capabilities', args: [] }); return { model: 'fixture', firmware: 'fixture', capabilities: {} }; },
      close() { calls.push({ method: 'close', args: [] }); },
      async call(...args) { calls.push({ method: 'call', args }); return { ordered_items: [{ file_path: '/volume1/Fixture/example.txt', file_name: 'example.txt' }], total_count: 1 }; },
      async callStream(...args) {
        calls.push({ method: 'callStream', args });
        return [{ task_id: 'task1', unordered_items: [{ file_path: '/volume1/Fixture/example.txt', file_name: 'example.txt' }] }];
      },
      file: api('file'), storage: api('storage'), task: api('task'), app: api('app'),
      docker: api('docker'), download: api('download'), ctl: api('ctl'), search: api('search'),
    },
  };
}

const confirmed = new Set(`
  nas_file_rm nas_file_cp nas_file_mv nas_file_tee nas_file_quota_set nas_file_tag_delete nas_file_tag_file_delete
  nas_docker_stop nas_docker_restart nas_docker_compose_stop nas_docker_compose_restart nas_docker_compose_delete
  nas_download_rm nas_app_stop nas_app_update nas_app_uninstall nas_app_install
`.trim().split(/\s+/));

test('the native backend covers every catalog tool and does not replay a failed mutation', async () => {
  assert.equal(catalog.size, 88);
  assert.deepEqual(new Set(sdkToolIds), new Set(catalog.keys()));
  for (const tool of catalog.values()) {
    const { calls, client } = recordingClient();
    const args = tool.schema.parse(Object.fromEntries(Object.keys(tool.schema.shape).map(key => [key, contractSample[key]])));
    const result = await dispatchSdkTool(client, tool, args);
    assert.equal(result.success, true, tool.id);
    assert.ok(calls.length >= 1, tool.id);
    const serialized = JSON.stringify(calls);
    assert.equal(serialized.includes('"confirm":true'), confirmed.has(tool.id), tool.id);
    assert.equal(serialized.includes('unc'), false, tool.id);
  }
});

test('SDK credentials rotate in place and a rejected check does not select another backend', async () => {
  const previous = process.env.UGREEN_MCP_BACKEND;
  process.env.UGREEN_MCP_BACKEND = 'sdk';
  try { assert.equal(selectedBackend(), 'sdk'); } finally {
    if (previous === undefined) delete process.env.UGREEN_MCP_BACKEND;
    else process.env.UGREEN_MCP_BACKEND = previous;
  }
  const home = await mkdtemp(join(tmpdir(), 'ugreen-sdk-backend-'));
  await chmod(home, 0o700);
  const opened = [];
  const sessions = [];
  const backend = createSdkBackend(() => home, {
    clientFactory(config) {
      const closed = { value: false };
      opened.push(config.token);
      const client = {
        token: config.token,
        removes: 0,
        async ping() {
          if (config.token.endsWith('rejected')) throw new OpenCLIError('invalid token', { code: 'unauthenticated', status: 401 });
          return { ok: true, endpoint: config.endpoint, probe: 'osIdentity' };
        },
        close() { closed.value = true; },
        ctl: { async osIdentity() {
          return { model: config.token.endsWith('first') ? 'first' : config.token.endsWith('second') ? 'second' : 'rotated' };
        } },
        file: {
          async remove() {
            client.removes += 1;
            throw new OpenCLIError('deadline exceeded', { code: 'timeout' });
          },
        },
      };
      sessions.push(client);
      return client;
    },
  });
  try {
    assert.equal((await backend.describe()).backend, 'sdk');
    assert.equal((await backend.status('nas', false)).authenticated, false);
    await backend.login('nas', { host: 'https://nas.example:9443', token: 'ugpoa_v1.first' });
    assert.equal((await backend.status('nas', true)).authenticated, true);
    const identity = catalog.get('nas_ctl_os_identity');
    assert.equal((await backend.run(identity, { device: 'nas' })).model, 'first');
    assert.equal((await backend.run(identity, { device: 'nas' })).model, 'first');
    await backend.login('other', { host: 'https://ug.link/second', token: 'ugpoa_v1.second' });
    assert.equal((await backend.run(identity, { device: 'other' })).model, 'second');
    await backend.login('nas', { host: 'https://nas.example:9443', token: 'ugpoa_v1.rotated' });
    assert.equal((await backend.run(identity, { device: 'nas' })).model, 'rotated');
    assert.equal((await backend.status('nas', false)).authenticated, true);
    await assert.rejects(() => backend.login('nas', { host: 'https://nas.example:9443', token: 'ugpoa_v1.rejected' }),
      error => error.code === 'unauthenticated');
    assert.equal((await backend.run(identity, { device: 'nas' })).model, 'rotated');
    assert.deepEqual(opened.filter(token => token.endsWith('rejected')), ['ugpoa_v1.rejected']);
    const removal = catalog.get('nas_file_rm');
    await assert.rejects(() => backend.run(removal, { device: 'nas', path: contractSample.path }),
      error => error.code === 'outcome_unknown');
    await assert.rejects(() => backend.run(removal, { device: 'nas', path: contractSample.path }),
      error => error.code === 'outcome_unknown');
    assert.equal(sessions.find(session => session.token === 'ugpoa_v1.rotated').removes, 2);
    await backend.logout('nas');
    assert.equal((await backend.status('nas', true)).authenticated, false);
    await assert.rejects(() => backend.run(identity, { device: 'nas' }), error => error.code === 'unauthenticated');
  } finally {
    backend.close();
    if (previous === undefined) delete process.env.UGREEN_MCP_BACKEND;
    else process.env.UGREEN_MCP_BACKEND = previous;
    await rm(home, { recursive: true, force: true });
  }
});


test('direct SDK sessions can authenticate without opening a credential directory', async () => {
  const { client } = recordingClient();
  const backend = createSdkBackend(() => assert.fail('Direct mode touched the credential store'), {
    ephemeral: true,
    clientFactory: () => client,
  });
  const identity = catalog.get('nas_ctl_os_identity');
  await backend.login('nas', { host: 'https://nas.example:9443', token: 'ugpoa_v1.test' });
  assert.equal((await backend.status('nas', true)).authenticated, true);
  assert.equal((await backend.run(identity, { device: 'nas' })).success, true);
  await backend.logout('nas');
  assert.equal((await backend.status('nas', false)).authenticated, false);
});
