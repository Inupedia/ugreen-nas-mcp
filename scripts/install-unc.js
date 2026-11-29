import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { chmod, copyFile, mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import lockfile from 'proper-lockfile';
import { baselineChecksums, baselineVersion, contractFingerprint, receiptPath, releaseApi, releaseCdn,
  sha256File, versionPattern } from '../src/unc-release.js';
import { verifyUnc } from './verify-unc.js';

function options(args) {
  const parsed = { version: baselineVersion, replace: false, rollback: false, dest: undefined };
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === '--latest') parsed.version = 'latest';
    else if (arg === '--version') parsed.version = args[++index];
    else if (arg === '--replace') parsed.replace = true;
    else if (arg === '--rollback') parsed.rollback = true;
    else if (!arg.startsWith('-') && parsed.dest === undefined) parsed.dest = arg;
    else throw new Error('Usage: node scripts/install-unc.js [destination] [--version X.Y.Z | --latest] [--replace | --rollback]');
  }
  if (parsed.version !== 'latest' && !versionPattern.test(parsed.version ?? '')) throw new Error('Invalid unc version.');
  return parsed;
}

async function get(url, milliseconds) {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(milliseconds) });
  if (!response.ok) throw new Error('Official UGREEN release server returned HTTP ' + response.status);
  return response;
}

async function resolveVersion(requested) {
  if (requested !== 'latest') return requested;
  const release = await (await get(releaseApi, 15000)).json();
  if (typeof release.version !== 'string' || !versionPattern.test(release.version)
    || release.tag !== 'v' + release.version || release.prerelease !== false) {
    throw new Error('Unexpected UGREEN stable release metadata.');
  }
  return release.version;
}

async function download(dest, version, platform) {
  const folder = 'unc-v' + version + '-' + platform;
  const archiveName = folder + (process.platform === 'win32' ? '.zip' : '.tar.gz');
  const base = releaseCdn + '/v' + version;
  const sums = (await (await get(base + '/checksums.txt', 15000)).text()).split(/\r?\n/);
  const digests = sums.map(line => line.trim().match(/^([a-fA-F0-9]{64})[ \t]+\*?([^ \t]+)$/))
    .filter(line => line?.[2] === archiveName);
  if (digests.length !== 1) throw new Error('Official release is missing a unique SHA-256 for this archive.');
  const expected = digests[0][1].toLowerCase();
  if (version === baselineVersion && expected !== baselineChecksums[platform]) {
    throw new Error('Official baseline checksum differs from the project pin.');
  }
  const bytes = Buffer.from(await (await get(base + '/' + archiveName, 60000)).arrayBuffer());
  if (createHash('sha256').update(bytes).digest('hex') !== expected) throw new Error('UGREEN archive checksum mismatch.');
  const archive = path.join(dest, archiveName);
  await writeFile(archive, bytes);
  const extraction = spawnSync('tar', ['-xf', archive, '-C', dest], { stdio: 'inherit', windowsHide: true });
  if (extraction.status !== 0) throw new Error('Archive extraction failed. Native tar is needed.');
  return path.join(dest, folder, process.platform === 'win32' ? 'unc.exe' : 'unc');
}

async function existing(file) {
  try { return await stat(file); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

async function mark(target, temp, version, sha256) {
  const receipt = receiptPath(target);
  const current = await existing(receipt) ? JSON.parse(await readFile(receipt, 'utf8')) : [];
  if (!Array.isArray(current)) throw new Error('Invalid compatibility receipt file.');
  const history = current.filter(item => item && item.sha256 !== sha256).slice(0, 7);
  const staged = path.join(temp, 'verified.json');
  await writeFile(staged, JSON.stringify([{ version, sha256, contract: contractFingerprint() }, ...history]), { mode: 0o600 });
  await rename(staged, receipt);
}

async function install() {
  const { version: requested, replace, rollback, dest } = options(process.argv.slice(2));
  const os = process.platform === 'win32' ? 'windows' : process.platform;
  const cpu = { x64: 'amd64', arm64: 'arm64' }[process.arch];
  const platform = os + '-' + cpu;
  if (!baselineChecksums[platform]) throw new Error('The official release does not cover this platform.');
  const executable = os === 'windows' ? 'unc.exe' : 'unc';
  const directory = path.resolve(dest || path.join(homedir(), '.local', 'bin'));
  const target = path.join(directory, executable);
  const backup = target + '.previous';
  await mkdir(directory, { recursive: true, mode: 0o755 });
  const release = await lockfile.lock(directory, { stale: 30000, lockfilePath: path.join(directory, '.unc-update.lock') });
  let temp;
  try {
    temp = await mkdtemp(path.join(directory, '.unc-stage-'));
    const version = rollback ? undefined : await resolveVersion(requested);
    const candidate = path.join(temp, executable);
    await copyFile(rollback ? backup : await download(temp, version, platform), candidate);
    if (os !== 'windows') await chmod(candidate, 0o755);
    const sha256 = await sha256File(candidate);
    const installed = await existing(target);
    const same = installed && await sha256File(target) === sha256;
    if (installed && !same && !replace && !rollback) throw new Error('Another unc is installed. Use --replace or a new directory.');
    const result = verifyUnc(candidate, version);
    await mark(target, temp, result.version, sha256);
    if (!same) {
      if (installed) {
        const previous = path.join(temp, 'previous');
        await copyFile(target, previous);
        await rename(previous, backup);
      }
      // A replacement becomes visible only after verification and the backup are complete.
      await rename(candidate, target);
    }
    console.log('unc ' + result.version + ' • ' + result.mappings + ' mappings verified • ' + target);
  } finally {
    try { if (temp) await rm(temp, { recursive: true, force: true }); }
    finally { await release(); }
  }
}
install().catch(error => { console.error(error.message); process.exitCode = 1; });
