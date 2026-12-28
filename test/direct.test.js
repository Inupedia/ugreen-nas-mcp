import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmod, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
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

test('unc language precedence and fast failure on invalid UGREEN_NAS_LANG', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'ugreen-mcp-unc-lang-'));
  await chmod(root, 0o700);
  const binary = path.join(root, process.platform === 'win32' ? 'unc.exe' : 'unc');
  const log = path.join(root, 'calls.log');
  const expired = path.join(root, 'expired');
  await writeFile(binary, baselineVersion, 'utf8');

  try {
    for (const mode of ['direct', 'serve']) {
      const invalid = spawnSync(process.execPath, ['src/main.js', mode], {
        encoding: 'utf8',
        timeout: 5000,
        env: { ...process.env, UGREEN_MCP_DATA_DIR: root, UGREEN_NAS_URL: 'https://127.0.0.1:1',
          UGREEN_NAS_TOKEN: 'ugpoa_v1.TestFixture', UGREEN_NAS_LANG: 'fr-FR' },
      });
      assert.equal(invalid.status, 1, mode);
      assert.match(invalid.stderr, /zh-CN|en-US/, mode);
    }

    const probe = spawnSync(process.execPath, [
      '--import', './test-support/unc-preload.mjs',
      '--input-type=module',
      '-e', `
        import assert from 'node:assert/strict';
        import { catalog } from './src/catalog.js';
        import { createUnc } from './src/unc.js';
        const home = process.env.TEST_UNC_HOME;
        const backend = createUnc(() => home);
        const identity = catalog.get('nas_ctl_os_identity');
        process.env.UGREEN_NAS_LANG = 'en-US';
        await backend.login('nas', { host: 'https://127.0.0.1:1', token: 'ugpoa_v1.TestFixture', language: 'zh-CN' });
        assert.equal((await backend.run(identity, { device: 'nas' })).lang, 'zh-CN');
        await assert.rejects(() => backend.login('nas', { host: 'https://127.0.0.1:1', token: 'ugpoa_v1.Rejected' }));
        assert.equal((await backend.run(identity, { device: 'nas' })).lang, 'zh-CN');
        await backend.login('nas', { host: 'https://127.0.0.1:1', token: 'ugpoa_v1.TestFixture' });
        assert.equal((await backend.run(identity, { device: 'nas' })).lang, 'en-US');
        await backend.logout('nas');
        assert.equal((await backend.status('nas', false)).authenticated, false);
      `,
    ], {
      encoding: 'utf8',
      timeout: 10000,
      env: { ...process.env, UGREEN_MCP_DATA_DIR: root, UGREEN_MCP_UNC_BIN: binary,
        FIXTURE_UNC_LOG: log, FIXTURE_UNC_EXPIRED: expired, TEST_UNC_HOME: root },
    });
    assert.equal(probe.status, 0, probe.stderr);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
