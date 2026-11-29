import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { homedir } from 'node:os';
import { deviceHome, dataDir, privateDirectory, Problem } from './settings.js';
import { baselineVersion, qualified } from './unc-release.js';

const windows = process.platform === 'win32';
const executable = windows ? 'unc.exe' : 'unc';
const maxOutput = 512 * 1024;
const knownEnv = ['PATH', 'SystemRoot', 'WINDIR', 'SystemDrive', 'TEMP', 'TMP', 'TMPDIR',
  'LANG', 'LC_ALL', 'SSL_CERT_FILE', 'SSL_CERT_DIR'];

function binary() {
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
  return executable;
}

function childEnv(home, extra) {
  const env = {};
  for (const key of knownEnv) {
    if (process.env[key]) env[key] = process.env[key];
  }
  return { ...env, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: home, XDG_CACHE_HOME: home,
    APPDATA: home, LOCALAPPDATA: home, ...extra };
}

function spawnUnc(args, { home, deadline = 36000, signal, stdin, extra } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Problem('cancelled', '已取消 / Cancelled.'));
      return;
    }
    const child = spawn(binary(), args, { cwd: home, env: childEnv(home, extra),
      shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const output = { stdout: [], stderr: [] };
    let size = 0;
    let failure;
    const stop = (code, message) => {
      failure ??= new Problem(code, message, 502);
      child.kill('SIGKILL');
    };
    const abort = () => stop('cancelled', '已取消本地调用。NAS 端可能已接收请求 / Local call cancelled.');
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    const timer = setTimeout(() => stop('timeout', 'CLI 调用超时。请先核对 NAS 状态再重试 / CLI timed out.'), deadline);
    for (const fd of ['stdout', 'stderr']) {
      child[fd].on('data', chunk => {
        size += chunk.length;
        if (size > maxOutput) stop('output_limit', 'CLI 输出超过 512 KiB / Output limit exceeded.');
        else output[fd].push(chunk);
      });
    }
    child.stdin.on('error', () => {});
    child.stdin.end(stdin);
    child.on('error', () => {
      failure ??= new Problem('cli_unavailable', '无法启动官方 unc，请检查安装路径 / Cannot start unc.', 503);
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

export function errorFor(result, data) {
  const diagnostic = (result.stderr + '\n' + JSON.stringify(data ?? '')).slice(0, maxOutput);
  if (/scope_denied|permission.?denied|access not allowed|insufficient scope|scope.*(?:missing|required)|HTTP\s+403\b|Code\(1301\)|权限不足|未授权/i.test(diagnostic)) {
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
  if (/compat_|grpc_unavailable|unimplemented|protocol violation|套件.*不可用/i.test(diagnostic)) {
    return new Problem('compatibility', '固件、代理或套件不支持此命令，请查看诊断 / Check device compatibility.', 502);
  }
  return new Problem('unc_failed', 'unc 调用失败。请检查设备连通性和命令权限 / unc call failed.', 502);
}

function jsonResult(result) {
  const data = parsed(result);
  if (result.code !== 0 || !data || typeof data !== 'object' || data.success === false
      || (Array.isArray(data.items) && data.items.some(item => item.success === false))) throw errorFor(result, data);
  return redact(data);
}

export async function cliVersion() {
  const result = await spawnUnc(['version'], { home: privateDirectory(path.join(dataDir, 'probe')), deadline: 5000 });
  const { version } = jsonResult(result);
  const value = typeof version === 'string' ? version : 'unknown';
  return { version: value, baselineVersion, supported: await qualified(binary(), value) };
}

export function loginCommand({ host, token }) {
  const url = new URL(host);
  const args = ['auth', 'login', '--force', '--timeout=15', '--format=json'];
  const extra = { UNC_NAS_TOKEN: token };
  if (url.hostname === 'ug.link') {
    args.push('--uglink-id', url.pathname.split('/')[1]);
  } else {
    extra.UNC_NAS_URL = host;
  }
  return { args, extra };
}

export function createUnc(homeFor = deviceHome) {
  let versionCheck;
  async function checkVersion() {
    versionCheck ??= cliVersion().finally(() => { versionCheck = undefined; });
    const version = await versionCheck;
    if (!version.supported) {
      throw new Problem('unsupported_cli', '当前 unc 未通过本项目兼容验证。请用项目安装器升级或回退 / Unqualified unc version.', 503);
    }
  }
  return {
    async login(id, credentials) {
      await checkVersion();
      const { args, extra } = loginCommand(credentials);
      const result = await spawnUnc(args, {
        home: homeFor(id), deadline: 22000, extra,
      });
      jsonResult(result);
    },
    async status(id, online) {
      await checkVersion();
      const args = ['auth', 'status', '--format=json', '--timeout=12'];
      if (online) args.push('--check');
      const result = await spawnUnc(args, { home: homeFor(id), deadline: 16000 });
      const data = jsonResult(result);
      return { authenticated: data.authenticated === true };
    },
    async logout(id) {
      await checkVersion();
      const result = await spawnUnc(['auth', 'logout', '--yes'], { home: homeFor(id), deadline: 6000 });
      if (result.code !== 0) throw errorFor(result, parsed(result));
      if ((await this.status(id, false)).authenticated) {
        throw new Problem('logout_failed', 'CLI 仍保留有效的本地凭据 / CLI still has local credentials.', 502);
      }
    },
    async run(tool, args, signal) {
      await checkVersion();
      const home = homeFor(args.device);
      const staged = tool.stage ? mkdtempSync(path.join(home, 'transfer-')) : undefined;
      try {
        const file = staged && path.join(staged, 'upload.bin');
        if (file) writeFileSync(file, tool.stage(args), { flag: 'wx', mode: 0o600 });
        const command = [...tool.command, ...tool.build(args, file), '--format=json', '--timeout=25'];
        if (tool.approval || tool.mutation) command.push('--yes');
        const result = jsonResult(await spawnUnc(command, { home, signal, stdin: tool.stdin?.(args) }));
        if (tool.project === 'search' && result.data?.task_removed === false
            && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(result.data.task_id ?? '')) {
          const cleanup = await spawnUnc(['search', 'rm', result.data.task_id, '--timeout=4', '--format=json', '--yes'],
            { home, deadline: 6000, signal }).catch(() => null);
          result.data.task_removed = cleanup?.code === 0 && parsed(cleanup)?.success === true;
        }
        return result;
      } finally {
        if (staged) rmSync(staged, { recursive: true, force: true });
      }
    },
  };
}
