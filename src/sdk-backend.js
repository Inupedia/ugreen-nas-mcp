import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { OpenCLIError, SDK_VERSION, UgreenNasClient, withRpcSignal } from '@inupedia/ugreen-nas-sdk';
import { nasLanguage } from './configuration.js';
import { hash, Problem, deviceHome } from './settings.js';
import { redact } from './unc.js';

const credentialName = 'sdk-credentials.json';
const confirmed = { confirm: true };

function defined(entries) {
  return Object.fromEntries(entries.filter(([, value]) => value !== undefined));
}

function cancelled() {
  return new Problem('cancelled', '已取消本地调用。NAS 端可能已接收请求 / Local call cancelled.', 502);
}

function problemFor(error, mutation) {
  if (error instanceof Problem) return error;
  const code = String(error?.code || '');
  const message = String(error?.message || '');
  const status = Number(error?.status);
  const diagnostic = code + ' ' + message;
  if (error?.name === 'AbortError' || code === 'aborted') return cancelled();
  if (status === 401 || /unauthenticated|invalid token|expired token|token is invalid|未登录|not logged/i.test(diagnostic)) {
    return new Problem('unauthenticated', '请授权或重新校验设备 / Authorize or revalidate the device.', 502);
  }
  if (status === 403 || /scope_denied|permission.?denied|ERR_CODE_PERMISSION_DENIED|access not allowed|insufficient scope|Code\(1301\)|权限不足|未授权/i.test(diagnostic)) {
    return new Problem('nas_denied', 'NAS 拒绝了该请求，请检查访问令牌和账号权限 / NAS rejected the request.', 502);
  }
  if (/x509|certificate|证书|\btls(?:\b|_)/i.test(diagnostic)) {
    return new Problem('tls', '证书校验失败。请在绿联连接页检查地址和证书 / NAS certificate verification failed.', 502);
  }
  if (/unimplemented|not.?implemented|unknown method|compat_|version_too_low|gateway_missing|app_not_available|\bis unavailable\b|delegate_unsupported|protocol violation|套件.*不可用/i.test(diagnostic)) {
    return new Problem('compatibility', '固件、代理或套件不支持此命令，请查看诊断 / Check device compatibility.', 502);
  }
  if (mutation && /timeout|deadline|timed out/i.test(diagnostic)) {
    return new Problem('outcome_unknown',
      'SDK 调用超时，无法确认 NAS 端执行结果。请核对后再重试，不要自动改走其他后端 / SDK timed out. Check the NAS before retrying.', 502);
  }
  if (/timeout|deadline|timed out/i.test(diagnostic)) {
    return new Problem('timeout', 'SDK 调用超时。请先核对 NAS 状态再重试 / SDK timed out.', 502);
  }
  return new Problem('sdk_failed', 'SDK 调用失败。请检查设备连通性和命令权限 / SDK call failed.', 502);
}

function ok(result) {
  if (result && typeof result === 'object' && !Array.isArray(result) && result.success === false) {
    throw new OpenCLIError('NAS reported failure', { code: 'grpc_error' });
  }
  if (Array.isArray(result)) return { success: true, items: result };
  if (result && typeof result === 'object' && !Buffer.isBuffer(result)) return { ...result, success: true };
  return { success: true, data: result };
}

function tagEntries(result) {
  if (Array.isArray(result?.entries)) return result.entries;
  const entries = [];
  const push = value => { if (typeof value === 'string' && value) entries.push({ value }); };
  if (Array.isArray(result)) {
    for (const item of result) push(typeof item === 'string' ? item : item?.value ?? item?.path ?? item?.file_path);
  } else if (Array.isArray(result?.values)) result.values.forEach(push);
  else if (Array.isArray(result?.paths)) result.paths.forEach(push);
  else push(result?.value);
  return entries;
}

function filterInterfaces(result, name) {
  if (!name || !result || typeof result !== 'object' || Array.isArray(result)) return result;
  for (const key of ['ifaces', 'interfaces', 'iface_list', 'list']) {
    if (!Array.isArray(result[key])) continue;
    return { ...result, [key]: result[key].filter(item =>
      [item?.interface, item?.name, item?.iface, item?.ifname].includes(name)) };
  }
  return result;
}

async function searchTitle(client, args) {
  const frames = await client.search.titleStream({
    query: args.query,
    search_paths: [args.path],
    include_subdirectories: true,
    max_result_count: args.limit,
  }, 25_000);
  const list = Array.isArray(frames) ? frames : [];
  const taskId = list.map(frame => frame?.task_id).find(id => typeof id === 'string' && id);
  let ordered = list.flatMap(frame => Array.isArray(frame?.unordered_items) ? frame.unordered_items : []);
  let nextOffset;
  let removed = !taskId;
  if (taskId) {
    try {
      const page = await client.search.results(taskId, {
        offset: 0, limit: args.limit, sortBy: ['name'], order: 'asc',
      });
      if (Array.isArray(page?.ordered_items)) ordered = page.ordered_items;
      const total = Number(page?.total_count);
      if (Number.isSafeInteger(total) && total > ordered.length) nextOffset = ordered.length;
    } catch (error) {
      if (!ordered.length) throw error;
    }
    try {
      await client.search.remove(taskId);
      removed = true;
    } catch { removed = false; }
  }
  if (nextOffset === undefined && ordered.length >= args.limit) nextOffset = ordered.length;
  return { success: true, data: { task_id: taskId, task_removed: removed, next_offset: nextOffset,
    results: { ordered_items: ordered } } };
}

const handlers = {
  nas_doctor: async client => {
    const { endpoint: _endpoint, status, ...ping } = await client.ping();
    const gateway = status ?? await client.gatewayStatus?.().catch(() => undefined);
    return ok({ ...ping, ...(gateway && { gateway }), capabilities: await client.capabilities() });
  },
  nas_file_ls: (client, args) => client.file.list(args.path, { limit: args.limit, page: 1 }).then(ok),
  nas_file_ls_root: (client, args) => client.file.list(args.path, defined([
    ['limit', args.limit], ['page', args.page ?? 1], ['is_shield_recycle', true],
  ])).then(ok),
  nas_file_stat: (client, args) => client.file.stat(args.path).then(ok),
  nas_file_md5sum: (client, args) => client.file.md5sum(args.path).then(ok),
  nas_file_sha256sum: (client, args) => client.file.sha256sum(args.path).then(ok),
  nas_file_quota_get: (client, args) => client.file.getQuota(args.path).then(ok),
  nas_file_getfattr: (client, args) => client.file.getfattr(args.path, args.name).then(ok),
  nas_file_du: (client, args) => client.file.du(args.path, { max_depth: 1, skip_hard_link: true }).then(ok),
  nas_file_find: (client, args) => client.file.find(args.path, args.pattern, { limit: args.limit, max_depth: 8 }).then(ok),
  nas_file_cat: (client, args, signal) => client.file.read(args.path, {
    offset: args.offset, length: args.length, bytes: 'base64', signal,
  }).then(ok),
  nas_file_mkdir: (client, args) => client.file.mkdir(args.path).then(ok),
  nas_file_rm: (client, args) => client.file.remove(args.path, { ...confirmed, forever: false }).then(ok),
  nas_file_touch: (client, args) => client.file.createFile(args.path).then(ok),
  nas_file_cp: (client, args) => client.file.copyOrMove(args.source, args.destination, false, confirmed).then(ok),
  nas_file_mv: (client, args) => client.file.copyOrMove(args.source, args.destination, true, confirmed).then(ok),
  nas_file_tee: (client, args) => (args.mode === 'append'
    ? client.file.write(args.path, args.content, { mode: 'append', ...confirmed })
    : client.file.writeOrCreate(args.path, args.content, confirmed)).then(ok),
  nas_file_quota_set: (client, args) => client.file.setQuota(args.path, args.quotaMb, confirmed).then(ok),
  nas_file_upload: (client, args, signal) => client.file.upload(args.path, Buffer.from(args.base64, 'base64'), {
    onConflict: 'skip', signal,
  }).then(ok),
  nas_file_tag_list: client => client.file.listTags().then(ok),
  nas_file_tag_get: (client, args) => client.file.getTag({ tagId: args.tagId }).then(ok),
  nas_file_tag_add: (client, args) => client.file.addTag(args.name, args.color).then(ok),
  nas_file_tag_delete: (client, args) => client.file.deleteTag(args.tagId, confirmed).then(ok),
  nas_file_tag_file_get: (client, args) => client.file.getFileTags(args.path).then(ok),
  nas_file_tag_filter: async (client, args) => ({ success: true, entries: tagEntries(await client.file.filterByTag(args.path, args.tagId)) }),
  nas_file_tag_file_add: (client, args) => client.file.addFileTag(args.path, args.tagId).then(ok),
  nas_file_tag_file_delete: (client, args) => client.file.deleteFileTag(args.path, args.tagId, confirmed).then(ok),
  nas_search_title: (client, args) => searchTitle(client, args),
  nas_taskmgr_overview: client => client.task.overview().then(ok),
  nas_taskmgr_cpu: client => client.task.cpu().then(ok),
  nas_taskmgr_mem: client => client.task.memory().then(ok),
  nas_taskmgr_gpu: client => client.task.gpu().then(ok),
  nas_taskmgr_net: client => client.task.network().then(ok),
  nas_taskmgr_disk: client => client.task.disk().then(ok),
  nas_taskmgr_volume: client => client.task.volume().then(ok),
  nas_taskmgr_process_ls: client => client.task.processes().then(ok),
  nas_taskmgr_service_ls: client => client.task.services().then(ok),
  nas_network_general: client => client.ctl.networkGeneral().then(ok),
  nas_storage_disk_ls: client => client.storage.disks().then(ok),
  nas_storage_pool_ls: client => client.storage.pools().then(ok),
  nas_storage_volume_ls: client => client.storage.volumes().then(ok),
  nas_ctl_user_ls: client => client.ctl.users().then(ok),
  nas_ctl_group_ls: client => client.ctl.groups().then(ok),
  nas_ctl_os_identity: client => client.ctl.osIdentity().then(ok),
  nas_ctl_os_update_status: client => client.ctl.osUpdateStatus().then(ok),
  nas_download_ls: client => client.download.list().then(ok),
  nas_docker_stats: client => client.docker.stats().then(ok),
  nas_docker_gpu_check: (client, args) => client.docker.gpuCheck((args.vendor ?? 'nvidia').toUpperCase()).then(ok),
  nas_storage_disk_smart: client => client.storage.smart().then(ok),
  nas_network_iface_ls: async (client, args) => ok(filterInterfaces(await client.ctl.interfaces(), args.interface)),
  nas_ctl_hardware_fan: client => client.ctl.fanConfig().then(ok),
  nas_ctl_hardware_beep: client => client.ctl.beepConfig().then(ok),
  nas_ctl_hardware_cpu: client => client.ctl.cpuConfig().then(ok),
  nas_ctl_hardware_led: client => client.ctl.ledConfig().then(ok),
  nas_ctl_hardware_zram: client => client.ctl.zramConfig().then(ok),
  nas_ctl_hardware_power: client => client.ctl.powerConfig().then(ok),
  nas_ctl_hardware_ups: client => client.ctl.upsConfig().then(ok),
  nas_docker_ps: (client, args) => client.docker.containers(defined([
    ['container_name', args.name], ['page_num', args.page], ['page_size', args.pageSize],
  ])).then(ok),
  nas_docker_images: (client, args) => client.docker.images(defined([['image_name', args.name]])).then(ok),
  nas_docker_compose_ls: (client, args) => client.docker.composeProjects(defined([['project_name', args.name]])).then(ok),
  nas_docker_search: (client, args) => client.docker.searchImages(args.query, defined([
    ['page_num', args.page], ['page_size', args.pageSize],
  ])).then(ok),
  nas_docker_port_check: (client, args) => client.docker.portCheck(args.port, args.protocol).then(ok),
  nas_docker_dir_check: (client, args) => client.docker.dirCheck(args.path).then(ok),
  nas_docker_logs: (client, args) => client.docker.logs(args.container).then(ok),
  nas_docker_compose_logs: (client, args) => client.docker.composeLogs(args.project).then(ok),
  nas_docker_pull: (client, args) => client.docker.pullImage(args.image).then(ok),
  nas_docker_start: (client, args) => client.docker.start(args.container).then(ok),
  nas_docker_stop: (client, args) => client.docker.stop(args.container, confirmed).then(ok),
  nas_docker_restart: (client, args) => client.docker.restart(args.container, confirmed).then(ok),
  nas_docker_compose_start: (client, args) => client.docker.composeStart(args.project).then(ok),
  nas_docker_compose_stop: (client, args) => client.docker.composeStop(args.project, confirmed).then(ok),
  nas_docker_compose_restart: (client, args) => client.docker.composeRestart(args.project, confirmed).then(ok),
  nas_docker_compose_delete: (client, args) => client.docker.composeDelete(args.project, confirmed).then(ok),
  nas_download_status: (client, args) => client.download.status([args.taskId]).then(ok),
  nas_download_pause: (client, args) => client.download.pause([args.taskId]).then(ok),
  nas_download_resume: (client, args) => client.download.resume([args.taskId]).then(ok),
  nas_download_retry: (client, args) => client.download.retry([args.taskId]).then(ok),
  nas_download_rm: (client, args) => client.download.remove([args.taskId], confirmed).then(ok),
  nas_download_create: (client, args) => client.download.create(args.url, args.path).then(ok),
  nas_app_ls: async (client, args) => {
    const listed = await client.app.list({
      inst_only: args.installed === true,
      need_update_only: args.updateAvailable === true,
    });
    if (args.installed !== true && Array.isArray(listed?.apps)) {
      listed.apps = listed.apps.filter(app => app?.brief?.app_type !== 'APP_TYPE_THIRD_PARTY');
    }
    return ok(listed);
  },
  nas_app_search: (client, args) => client.app.search(args.query).then(ok),
  nas_app_get: (client, args) => client.app.get(args.appId).then(ok),
  nas_app_status: (client, args) => client.app.status([args.appId]).then(ok),
  nas_app_start: (client, args) => client.app.start(args.appId).then(ok),
  nas_app_stop: (client, args) => client.app.stop(args.appId, confirmed).then(ok),
  nas_app_update: (client, args) => client.app.updateStream({ ids: [args.appId], ...confirmed }).then(ok),
  nas_app_uninstall: (client, args) => client.app.uninstallStream({ ids: [args.appId], ...confirmed }).then(ok),
  nas_app_install: (client, args) => client.app.installStream({
    ids: [args.appId], install_path: args.volume, no_start: true, ...confirmed,
  }).then(ok),
};

export const sdkToolIds = Object.keys(handlers);

export async function dispatchSdkTool(client, tool, args, signal) {
  const handler = handlers[tool.id];
  if (!handler) {
    throw new Problem('compatibility', '此工具尚未接入原生 SDK / This tool has no native SDK backend.', 501);
  }
  return redact(await withRpcSignal(signal, () => handler(client, args, signal)));
}

function credentialFile(home) {
  return join(home, credentialName);
}

function readCredentials(home) {
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(credentialFile(home), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    throw new Problem('credential_store', '设备凭据无法读取 / Cannot read device credentials.', 500);
  }
  if (!parsed || parsed.v !== 1 || typeof parsed.endpoint !== 'string' || typeof parsed.token !== 'string'
      || (parsed.tlsMode !== undefined && !['strict', 'tofu'].includes(parsed.tlsMode))
      || (parsed.language !== undefined && !['en-US', 'zh-CN'].includes(parsed.language))) {
    throw new Problem('credential_store', '设备凭据格式无效 / Invalid device credential file.', 500);
  }
  return {
    endpoint: parsed.endpoint,
    token: parsed.token,
    tlsMode: parsed.tlsMode,
    ...(parsed.language && { language: parsed.language }),
  };
}

export function createSdkBackend(homeFor = deviceHome, options = {}) {
  const factory = options.clientFactory ?? (config => new UgreenNasClient({ ...config, timeoutMs: config.timeoutMs ?? 25_000 }));
  const clients = new Map();
  const pending = new Map();
  let closed = false;

  const effectiveLanguage = language => language ?? nasLanguage();
  const fingerprintFor = ({ endpoint, token, tlsMode, language }) =>
    hash(JSON.stringify([endpoint, token, tlsMode ?? 'strict', effectiveLanguage(language) ?? '']));
  const savedFor = id => options.ephemeral ? undefined : readCredentials(homeFor(id));

  function openClient(id, { endpoint, token, tlsMode, language }, timeoutMs) {
    const lang = effectiveLanguage(language);
    return factory({ endpoint, token, timeoutMs, ...(lang && { language: lang }), tls: {
      mode: tlsMode ?? 'strict',
      ...(tlsMode === 'tofu' && { pinStorePath: options.pinStorePath ?? join(homeFor(id), 'tls-pins.json') }),
    } });
  }

  function clientFor(id) {
    if (closed) throw new Problem('sdk_closed', 'SDK 后端已关闭 / SDK backend is closed.', 503);
    const current = clients.get(id);
    if (options.ephemeral && current) return current.client;
    const saved = savedFor(id);
    if (!saved) throw new Problem('unauthenticated', '请授权或重新校验设备 / Authorize or revalidate the device.', 502);
    const fingerprint = fingerprintFor(saved);
    if (current?.fingerprint === fingerprint) return current.client;
    const client = openClient(id, saved, 25_000);
    current?.client.close?.();
    clients.set(id, { fingerprint, client });
    return client;
  }

  return {
    name: 'sdk',
    async describe() {
      return { backend: 'sdk', version: SDK_VERSION, supported: true, runtime: 'native' };
    },
    async login(id, { host, token, tlsMode, language }) {
      if (closed) throw new Problem('sdk_closed', 'SDK 后端已关闭 / SDK backend is closed.', 503);
      const saved = { endpoint: host, token, tlsMode, ...(language && { language }) };
      let client;
      try {
        client = openClient(id, saved, 25_000);
        pending.get(id)?.close?.();
        pending.set(id, client);
        await client.ping();
        if (closed || pending.get(id) !== client) {
          throw new Problem('cancelled', '登录已被取消或覆盖 / Login was superseded.', 409);
        }
        if (!options.ephemeral) {
          const home = homeFor(id);
          const temp = join(home, randomUUID() + '.tmp');
          try {
            writeFileSync(temp, JSON.stringify({ v: 1, ...saved }) + '\n', { encoding: 'utf8', mode: 0o600, flag: 'wx' });
            renameSync(temp, credentialFile(home));
          } finally {
            rmSync(temp, { force: true });
          }
        }
        const previous = clients.get(id);
        clients.set(id, { fingerprint: fingerprintFor(saved), client });
        if (previous?.client && previous.client !== client) previous.client.close?.();
      } catch (error) {
        if (client && clients.get(id)?.client !== client) client.close?.();
        throw problemFor(error, false);
      } finally {
        if (client && pending.get(id) === client) pending.delete(id);
      }
    },
    async status(id, online) {
      if (!(options.ephemeral ? clients.has(id) : savedFor(id))) return { authenticated: false };
      if (!online) return { authenticated: true };
      try {
        await clientFor(id).ping();
        return { authenticated: true };
      } catch (error) {
        const problem = problemFor(error, false);
        if (problem.code === 'unauthenticated') return { authenticated: false };
        throw problem;
      }
    },
    async logout(id) {
      pending.get(id)?.close?.();
      pending.delete(id);
      const current = clients.get(id);
      current?.client.close?.();
      clients.delete(id);
      if (options.ephemeral) return;
      rmSync(credentialFile(homeFor(id)), { force: true });
      if (readCredentials(homeFor(id))) {
        throw new Problem('logout_failed', '本机仍保留 SDK 凭据 / SDK credentials are still stored.', 502);
      }
    },
    async run(tool, args, signal) {
      if (signal?.aborted) throw cancelled();
      try {
        return await dispatchSdkTool(clientFor(args.device), tool, args, signal);
      } catch (error) {
        throw problemFor(error, Boolean(tool.mutation));
      }
    },
    close() {
      closed = true;
      for (const candidate of pending.values()) candidate.close?.();
      pending.clear();
      for (const current of clients.values()) current.client.close?.();
      clients.clear();
    },
  };
}
