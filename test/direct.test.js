import assert from 'node:assert/strict';
import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { baselineVersion, contractFingerprint, receiptPath, sha256File } from '../src/unc-release.js';

test('direct stdio reconnects after token expiry and rechecks a changed unc installation', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'ugreen-mcp-direct-'));
  const binary = path.join(root, process.platform === 'win32' ? 'unc.exe' : 'unc');
  const log = path.join(root, 'calls.log');
  const expired = path.join(root, 'expired');
  const client = new Client({ name: 'direct-fixture', version: '1.0.0' });
  const transport = new StdioClientTransport({ command: process.execPath,
    args: ['--import', './test-support/unc-preload.mjs', 'src/main.js', 'direct'], stderr: 'pipe',
    env: { UGREEN_MCP_DATA_DIR: root, UGREEN_MCP_BACKEND: 'unc', UGREEN_MCP_UNC_BIN: binary, FIXTURE_UNC_LOG: log, FIXTURE_UNC_EXPIRED: expired,
      UNC_NAS_URL: 'https://127.0.0.1:1', UNC_NAS_TOKEN: 'ugpoa_v1.TestFixture' } });
  const call = async (name, args) => {
    const reply = await client.callTool({ name, arguments: args });
    return JSON.parse(reply.content[0].text);
  };
  const identity = () => call('nas_ctl_os_identity', { device: 'nas' });
  const count = async command => (await readFile(log, 'utf8')).split('\n').filter(line => line === command).length;
  const replace = async version => {
    const candidate = binary + '.new';
    await writeFile(candidate, version, 'utf8');
    await rename(candidate, binary);
  };

  try {
    await replace(baselineVersion);
    await client.connect(transport);
    assert.equal((await call('nas_devices'))[0].available, true);
    assert.equal((await identity()).model, 'fixture');
    assert.equal((await identity()).model, 'fixture');
    assert.equal(await count('version'), 1);
    assert.equal(await count('auth login'), 1);

    await writeFile(expired, '', 'utf8');
    assert.equal((await identity()).code, 'unauthenticated');
    assert.equal((await identity()).model, 'fixture');
    assert.equal(await count('auth login'), 2);
    assert.equal(await count('version'), 1);

    const alternate = '9.9.9';
    await replace(alternate);
    assert.equal((await identity()).code, 'unsupported_cli');
    assert.equal(await count('version'), 2);

    const entry = { version: alternate, sha256: await sha256File(binary), contract: contractFingerprint() };
    await writeFile(receiptPath(binary), JSON.stringify([entry]), 'utf8');
    const replies = await Promise.all([identity(), identity()]);
    assert.deepEqual(replies.map(reply => reply.model), ['fixture', 'fixture']);
    assert.equal(await count('version'), 3);
    // Replacing the receipt must invalidate a successful cache hit even if the executable is the same.
    await rm(receiptPath(binary));
    assert.equal((await identity()).code, 'unsupported_cli');
    assert.equal(await count('version'), 4);

    await replace(baselineVersion);
    assert.equal((await identity()).model, 'fixture');
    assert.equal(await count('version'), 5);
  } finally {
    await client.close();
    await rm(root, { recursive: true, force: true });
  }
});
