import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { catalog } from '../src/catalog.js';
import { versionPattern } from '../src/unc-release.js';

export const contractSample = {
  device: 'contract', path: '/volume1/Fixture/example.txt', source: '/volume1/Fixture/example.txt',
  destination: '/volume1/Fixture/new.txt', content: 'test', mode: 'append', quotaMb: 128, base64: 'dGVzdA==',
  name: 'fixture', color: '#224466', tagId: '1001', taskId: '1010', pattern: '*.txt', query: 'example',
  page: 2, pageSize: 27, limit: 20, interface: 'eth0', port: 8080, protocol: 'tcp',
  container: '0123456789ab', project: 'test', image: 'nginx:alpine', appId: 'com.ugreen.photos',
  volume: '/volume1', installed: true, updateAvailable: true, offset: 10, length: 2048, url: 'https://example.com/file.txt',
  vendor: 'nvidia',
};

export function verifyUnc(binary, expectedVersion) {
  const home = mkdtempSync(path.join(tmpdir(), 'verify-unc-'));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(path|systemroot|windir|temp|tmp|tmpdir)$/i.test(key)));
  Object.assign(env, { HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home, UNC_CONFIG_DIR: path.join(home, '.unc') });
  function run(args, input) {
    const result = spawnSync(binary, args, { env, cwd: home, encoding: 'utf8', timeout: 12000, windowsHide: true, input });
    if (result.error) throw result.error;
    return result;
  }
  const help = args => {
    const result = run([...args, '--help']);
    assert.equal(result.status, 0, 'help failed for ' + args.join(' '));
    return result.stdout;
  };
  const assertFlags = (args, flags, text = help(args)) => {
    for (const flag of flags) {
      assert.ok(text.includes(flag.split('=')[0]), args.join(' ') + ' is missing flag ' + flag);
    }
  };
  try {
    const { version } = JSON.parse(run(['version']).stdout);
    assert.match(version, versionPattern);
    if (expectedVersion !== undefined) assert.equal(version, expectedVersion, 'downloaded binary version mismatch');
    const localStatus = JSON.parse(run(['auth', 'status', '--check', '--format=json']).stdout);
    assert.equal(localStatus.authenticated, false);
    assertFlags([], ['--format', '--timeout', '--yes', '--dry-run']);
    assertFlags(['auth', 'login'], ['--host', '--uglink-id', '--token', '--force']);
    assertFlags(['auth', 'status'], ['--check']);
    help(['auth', 'logout']);
    assertFlags(['config', 'list'], ['--format']);
    assertFlags(['doctor'], ['--offline']);
    const inventory = [];
    function walk(command) {
      const list = help(command).match(/Available Commands:\r?\n([\s\S]*?)(?:\r?\n\r?\n|$)/)?.[1];
      const children = list ? [...list.matchAll(/^  ([a-z][a-z0-9-]+) +/gm)].map(match => match[1]) : [];
      if (children.length === 0) inventory.push(command.join(' '));
      else for (const next of children.filter(name => name !== 'help')) walk([...command, next]);
    }
    for (const group of ['app', 'ctl', 'docker', 'download', 'file', 'network', 'search', 'storage', 'taskmgr']) walk([group]);
    assert.ok(inventory.includes('search rm'), 'missing search task cleanup command');

    const failures = [];
    for (const tool of catalog.values()) {
      try {
        assert.ok(inventory.includes(tool.command.join(' ')) || tool.id === 'nas_doctor', 'missing official command');
        const args = tool.schema.parse(Object.fromEntries(Object.keys(tool.schema.shape).map(key => [key, contractSample[key]])));
        const argv = tool.build(args, path.join(home, 'upload.bin'));
        assertFlags(tool.command, argv.filter(arg => arg.startsWith('-')));
        if (tool.id !== 'nas_doctor') {
          const result = run([...tool.command, ...argv, '--timeout=1', '--format=json', '--dry-run'], tool.stdin?.(args));
          assert.doesNotMatch(result.stderr + result.stdout,
            /unknown (?:flag|command)|unknown shorthand|invalid argument|\[object |is required\b|accepts \d+ arg|requires (?:at least|at most|exactly) \d+ arg/i);
        }
      } catch (error) { failures.push(tool.id + ': ' + error.message); }
    }
    assert.deepEqual(failures, []);
    return { version, inventory, mappings: catalog.size };
  } finally { rmSync(home, { recursive: true, force: true }); }
}

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const executable = process.platform === 'win32' ? 'unc.exe' : 'unc';
  const installed = path.join(homedir(), '.local', 'bin', executable);
  const binary = process.env.UGREEN_MCP_UNC_BIN || (existsSync(installed) ? installed : executable);
  const { version, inventory, mappings } = verifyUnc(binary);
  if (process.argv.includes('--inventory')) console.log(inventory.join('\n'));
  console.log('Official unc ' + version + ': ' + mappings + ' MCP mappings checked, '
    + inventory.length + ' business commands inventoried (' + process.platform + '/' + process.arch + ').');
}
