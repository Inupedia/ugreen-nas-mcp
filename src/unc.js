import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { homedir } from 'node:os';
import { deviceHome, dataDir, privateDirectory, Problem } from './settings.js';
import { nasLanguage } from './configuration.js';
import { baselineVersion, qualified, receiptPath } from './unc-release.js';

const windows = process.platform === 'win32';
const executable = windows ? 'unc.exe' : 'unc';
const maxOutput = 512 * 1024;
const knownEnv = ['PATH', 'SystemRoot', 'WINDIR', 'SystemDrive', 'TEMP', 'TMP', 'TMPDIR',
  'LANG', 'LC_ALL', 'SSL_CERT_FILE', 'SSL_CERT_DIR'];

const cliUnavailable = (runtime = 'unc') => new Problem('cli_unavailable', runtime === 'ugreen-nas'
  ? '无法启动 ugreen-nas。请安装 CLI 或设置 UGREEN_MCP_CLI_BIN / Cannot start ugreen-nas.'
  : '无法启动官方 unc，请检查安装路径 / Cannot start unc.', 503);
const unknownOutcome = () => new Problem('outcome_unknown',
  'CLI 调用超时，无法确认 NAS 端执行结果。请核对后再重试 / CLI timed out. Check the NAS before retrying.', 502);

function binary(runtime = 'unc') {
  if (runtime === 'ugreen-nas') {
    const override = process.env.UGREEN_MCP_CLI_BIN;
    const name = windows ? 'ugreen-nas.cmd' : 'ugreen-nas';
    if (override) {
      if (!path.isAbsolute(override)) throw new Problem('cli_unavailable', 'UGREEN_MCP_CLI_BIN 必须是绝对路径。', 503);
      return override;
    }
    const fallback = path.join(homedir(), '.local', 'bin', name);
    if (existsSync(fallback)) return fallback;
    for (const directory of (process.env.PATH ?? '').split(path.delimiter)) {
      const clean = directory.replace(/^"(.*)"$/, '$1');
      if (!path.isAbsolute(clean)) continue;
      const candidate = path.join(clean, name);
      if (existsSync(candidate)) return candidate;
    }
    throw cliUnavailable(runtime);
  }
  const override = process.env.UGREEN_MCP_UNC_BIN;
  const fallback = path.join(homedir(), '.local', 'bin', executable);
  if (override) {
    if (!path.isAbsolute(override) || (windows && !override.toLowerCase().endsWith('.exe'))) {
      throw new Problem('cli_unavailable', 'UGREEN_MCP_UNC_BIN 必须是 CLI 可执行文件的绝对路径。', 503);
    }
    return override;
  }
  if (existsSync(fallback)) return fallback;
  for (const directory of (process.env.PATH ?? '').split(path.delimiter)) {
    const clean = directory.replace(/^"(.*)"$/, '$1');
    if (!path.isAbsolute(clean)) continue;
    const candidate = path.join(clean, executable);
    if (existsSync(candidate)) return candidate;
  }
  throw cliUnavailable();
}

async function fileSignature(file) {
  try {
    const { dev, ino, size, mtimeNs, ctimeNs } = await stat(file, { bigint: true });
    return [dev, ino, size, mtimeNs, ctimeNs].join(':');
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return '';
    throw cliUnavailable();
  }
}

async function binarySignature(file) {
  const [executableSignature, receiptSignature] = await Promise.all([fileSignature(file), fileSignature(receiptPath(file))]);
  if (!executableSignature) throw cliUnavailable();
  return JSON.stringify([file, executableSignature, receiptSignature]);
}

const languageFile = home => path.join(home, 'mcp-language');

function readDeviceLanguage(home) {
  let value;
  try {
    value = readFileSync(languageFile(home), 'utf8').trim();
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    throw new Problem('credential_store', '设备语言配置无法读取 / Cannot read device language setting.', 500);
  }
  if (!['en-US', 'zh-CN'].includes(value)) {
    throw new Problem('credential_store', '设备语言配置格式无效 / Invalid device language setting.', 500);
  }
  return value;
}

function writeDeviceLanguage(home, language) {
  const target = languageFile(home);
  if (!language) {
    rmSync(target, { force: true });
    return;
  }
  const temp = path.join(home, randomUUID() + '.tmp');
  try {
    writeFileSync(temp, language + '\n', { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    renameSync(temp, target);
  } finally {
    rmSync(temp, { force: true });
  }
}

function childEnv(home, extra, languageOverride) {
  const env = {};
  for (const key of knownEnv) {
    if (process.env[key]) env[key] = process.env[key];
  }
  const language = languageOverride === undefined
    ? (readDeviceLanguage(home) ?? nasLanguage())
    : (languageOverride ?? nasLanguage());
  return { ...env, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: home, XDG_CACHE_HOME: home,
    APPDATA: home, LOCALAPPDATA: home, UNC_CONFIG_DIR: path.join(home, '.unc'),
    ...(language && { UNC_LANG: language, UGREEN_NAS_LANG: language }), ...extra };
}

function spawnUnc(file, args, { home, deadline = 36000, signal, stdin, extra, languageOverride, mutation = false, runtime = 'unc' }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Problem('cancelled', '已取消 / Cancelled.'));
      return;
    }
    let env;
    try {
      env = childEnv(home, extra, languageOverride);
    } catch (error) {
      reject(error);
      return;
    }
    const nodeScript = runtime === 'ugreen-nas' && file.endsWith('.js');
    const command = nodeScript ? process.execPath : file;
    const commandArgs = nodeScript ? [file, ...args] : args;
    const child = spawn(command, commandArgs, { cwd: home, env,
      shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const output = { stdout: [], stderr: [] };
    let size = 0;
    let failure;
    const stop = problem => {
      failure ??= problem;
      child.kill('SIGKILL');
    };
    const abort = () => stop(new Problem('cancelled', '已取消本地调用。NAS 端可能已接收请求 / Local call cancelled.', 502));
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    const timer = setTimeout(() => stop(mutation && child.pid ? unknownOutcome()
      : new Problem('timeout', 'CLI 调用超时。请先核对 NAS 状态再重试 / CLI timed out.', 502)), deadline);
    for (const fd of ['stdout', 'stderr']) {
      child[fd].on('data', chunk => {
        size += chunk.length;
        if (size > maxOutput) stop(new Problem('output_limit', 'CLI 输出超过 512 KiB / Output limit exceeded.', 502));
        else output[fd].push(chunk);
      });
    }
    child.stdin.on('error', () => {});
    child.stdin.end(stdin);
    child.on('error', () => {
      failure ??= cliUnavailable(runtime);
    });
    child.on('close', code => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      if (failure) reject(failure);
      else resolve({ code, stdout: Buffer.concat(output.stdout).toString('utf8'), stderr: Buffer.concat(output.stderr).toString('utf8') });
    });
  });
}

export function redact(value) {
  if (typeof value === 'string') return value.replace(/ugpoa_v1\.[A-Za-z0-9._~=+/-]+/gi, '[REDACTED]')
    .replace(/\bBearer\s+[A-Za-z0-9._~=+/-]+/gi, 'Bearer [REDACTED]');
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, field]) => [redact(key),
      /token|password|passphrase|credential|secret|authorization|private.?key|api.?key|cookie|session.?id/i.test(key)
        ? '[REDACTED]' : redact(field)]));
  }
  return value;
}

function parsed(result) {
  let data;
  try { data = JSON.parse(result.stdout); } catch { /* Local errors may be plain text. */ }
  return data;
}

export function errorFor(result, data, mutation = false, runtime = 'unc') {
  const diagnostic = (result.stderr + '\n' + JSON.stringify(data ?? '')).slice(0, maxOutput);
  if (/scope_denied|permission.?denied|ERR_CODE_PERMISSION_DENIED|access not allowed|insufficient scope|scope.*(?:missing|required)|HTTP\s+403\b|Code\(1301\)|权限不足|未授权/i.test(diagnostic)) {
    const scope = diagnostic.match(/\/(?:ugidl\.)?[a-zA-Z]+\.[a-zA-Z]+\/[A-Za-z][A-Za-z0-9]+/);
    return new Problem('nas_denied', 'NAS 拒绝了该请求，请检查访问令牌和账号权限 / NAS rejected the request.'
      + (scope ? ' ' + scope[0] : ''), 502);
  }
  if (/未登录|not logged|unauthenticated|expired token|token is invalid|invalid token|HTTP\s+401\b/i.test(diagnostic)) {
    return new Problem('unauthenticated', '请授权或重新校验设备 / Authorize or revalidate the device.', 502);
  }
  if (/x509|certificate|证书/i.test(diagnostic)) {
    return new Problem('tls', '证书校验失败。请在绿联连接页检查地址和证书 / NAS certificate verification failed.', 502);
  }
  if (/compat_|grpc_unavailable|unimplemented|not_implemented|version_too_low|gateway_missing|app_not_available|\bis unavailable\b|delegate_unsupported|protocol violation|套件.*不可用/i.test(diagnostic)) {
    return new Problem('compatibility', '固件、代理或套件不支持此命令，请查看诊断 / Check device compatibility.', 502);
  }
  if (mutation && /deadline[ _-]*exceeded|(?:operation|request|connection) timed out|i\/o timeout/i.test(diagnostic)) {
    return unknownOutcome();
  }
  return new Problem('unc_failed', runtime === 'ugreen-nas'
    ? 'ugreen-nas 调用失败。请检查设备连通性和命令权限 / CLI call failed.'
    : 'unc 调用失败。请检查设备连通性和命令权限 / unc call failed.', 502);
}

function jsonResult(result, mutation, runtime = 'unc') {
  const data = parsed(result);
  if (result.code !== 0 || !data || typeof data !== 'object' || data.success === false
      || (Array.isArray(data.items) && data.items.some(item => item.success === false))) throw errorFor(result, data, mutation, runtime);
  return redact(data);
}

async function probeVersion(file, runtime = 'unc') {
  const result = await spawnUnc(file, ['version'], { home: privateDirectory(path.join(dataDir, 'probe')), deadline: 5000, runtime });
  const data = jsonResult(result, false, runtime);
  const value = typeof data.version === 'string' ? data.version : 'unknown';
  if (runtime === 'ugreen-nas') {
    return { version: value, baselineVersion, supported: data.runtime === 'ugreen-nas', runtime };
  }
  return { version: value, baselineVersion, supported: await qualified(file, value) };
}

export async function cliVersion() {
  return probeVersion(binary());
}

export function loginCommand({ host, token, language }) {
  const url = new URL(host);
  const args = ['auth', 'login', '--force', '--timeout=15', '--format=json'];
  if (url.hostname === 'ug.link') {
    args.push('--uglink-id', url.pathname.split('/')[1]);
  } else {
    args.push('--host', host);
  }
  args.push('--token', token);
  const extra = language ? { UNC_LANG: language, UGREEN_NAS_LANG: language } : {};
  return { args, extra };
}

export function createUnc(homeFor = deviceHome, options = {}) {
  const runtime = options.runtime === 'ugreen-nas' ? 'ugreen-nas' : 'unc';
  let versionCheck;
  async function checkVersion() {
    const file = binary(runtime);
    const signature = await binarySignature(file);
    if (versionCheck?.signature !== signature) {
      const probe = { signature, ready: probeVersion(file, runtime).then(async version => {
        if (await binarySignature(file) !== signature) {
          throw new Problem('cli_changed', 'CLI 在核验期间发生变更，请重试 / CLI changed during verification. Retry.', 503);
        }
        if (!version.supported) {
          throw new Problem('unsupported_cli', runtime === 'ugreen-nas'
            ? 'UGREEN_MCP_CLI_BIN 不是 ugreen-nas。'
            : '当前 unc 未通过本项目兼容验证。请用项目安装器升级或回退 / Unqualified unc version.', 503);
        }
      }).catch(error => {
        if (versionCheck === probe) versionCheck = undefined;
        throw error;
      }) };
      versionCheck = probe;
    }
    await versionCheck.ready;
    return file;
  }
  return {
    name: runtime === 'ugreen-nas' ? 'cli' : 'unc',
    describe: () => probeVersion(binary(runtime), runtime),
    async login(id, credentials) {
      if (credentials.tlsMode === 'tofu') throw new Problem('invalid_tls_mode', 'TOFU requires the native SDK backend.');
      const file = await checkVersion();
      const home = homeFor(id);
      const { args, extra } = loginCommand(credentials);
      const result = await spawnUnc(file, args, {
        home, deadline: 22000, extra, languageOverride: credentials.language ?? null, runtime,
      });
      jsonResult(result, false, runtime);
      writeDeviceLanguage(home, credentials.language);
    },
    async status(id, online) {
      const file = await checkVersion();
      const args = ['auth', 'status', '--format=json', '--timeout=12'];
      if (online) args.push('--check');
      const result = await spawnUnc(file, args, { home: homeFor(id), deadline: 16000, runtime });
      const data = jsonResult(result, false, runtime);
      return { authenticated: data.authenticated === true };
    },
    async logout(id) {
      const file = await checkVersion();
      const home = homeFor(id);
      const result = await spawnUnc(file, ['auth', 'logout', '--yes'], { home, deadline: 6000, runtime });
      if (result.code !== 0) throw errorFor(result, parsed(result), false, runtime);
      writeDeviceLanguage(home, undefined);
      if ((await this.status(id, false)).authenticated) {
        throw new Problem('logout_failed', 'CLI 仍保留有效的本地凭据 / CLI still has local credentials.', 502);
      }
    },
    async run(tool, args, signal) {
      const cli = await checkVersion();
      const home = homeFor(args.device);
      const staged = tool.stage ? mkdtempSync(path.join(home, 'transfer-')) : undefined;
      try {
        const file = staged && path.join(staged, 'upload.bin');
        if (file) writeFileSync(file, tool.stage(args), { flag: 'wx', mode: 0o600 });
        const command = [...tool.command, ...tool.build(args, file), '--format=json', '--timeout=25'];
        if (tool.approval || tool.mutation) command.push('--yes');
        const result = jsonResult(await spawnUnc(cli, command,
          { home, signal, stdin: tool.stdin?.(args), mutation: tool.mutation, runtime }), tool.mutation, runtime);
        if (tool.project === 'search' && result.data?.task_removed === false
            && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(result.data.task_id ?? '')) {
          const cleanup = await spawnUnc(cli, ['search', 'rm', result.data.task_id, '--timeout=4', '--format=json', '--yes'],
            { home, deadline: 6000, signal, runtime }).catch(() => null);
          result.data.task_removed = cleanup?.code === 0 && parsed(cleanup)?.success === true;
        }
        return result;
      } finally {
        if (staged) rmSync(staged, { recursive: true, force: true });
      }
    },
  };
}
