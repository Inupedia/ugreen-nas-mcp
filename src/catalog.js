import { z } from 'zod';

export const categories = {
  system: '连接与诊断', file: '文件管理', search: '文件搜索', Docker: 'Docker',
  download: '下载中心', app: '应用中心', ctl: '控制面板', network: '网络',
  storage: '存储管理', taskmgr: '任务管理器',
};
export const deviceId = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/);
export function canonicalPath(value) {
  if (typeof value !== 'string' || value.length > 1024 || /[\p{C}\\%:*?"<>|]/u.test(value)
      || value !== value.normalize('NFC')) return false;
  const [, root, ...segments] = value.split('/');
  return value.startsWith('/') && /^(?:volume[1-9]\d*|home)$/.test(root ?? '')
    && segments.length > 0 && segments.every(part => part && part === part.trim()
      && !part.endsWith('.') && !['#recycle', '@recycle', '@snapshot'].includes(part.toLowerCase())
      && !part.startsWith('@'));
}
export const nasPath = z.string().refine(canonicalPath, 'Use a canonical NAS path such as /volume1/Docs/report.txt');
const identifier = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/);
export const numericId = z.string().regex(/^[1-9]\d{0,19}$/).refine(v => BigInt(v) <= 18446744073709551615n);
export const downloadUrl = z.string().max(2048).refine(raw => {
  let url;
  try { url = new URL(raw); } catch { return false; }
  return /^https:\/\/[^\s\\]+$/.test(raw) && !url.username && !url.password && !url.search && !url.hash && !url.port
    && /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/.test(url.hostname);
}, 'Use a direct HTTPS URL on a trusted download domain').transform(raw => new URL(raw).href);
export const downloadOrigin = downloadUrl.refine(raw => new URL(raw).pathname === '/')
  .transform(raw => new URL(raw).origin);
const text = z.string().min(1).max(200).regex(/^[^\p{C}-][^\p{C}]*$/u);
const limit = z.number().int().min(1).max(200).default(100);
const page = z.number().int().min(1).max(10000).optional();
const count = z.number().int().min(1).max(65536).default(8192);
const offset = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0);
const str = z.string().max(8192).refine(s => !s.includes('\u0000'));
const fixed = (base, values) => Object.entries(values).reduce((args, [flag, value]) =>
  value === undefined || value === false ? args : [...args, value === true ? '--' + flag : '--' + flag + '=' + value], base);
const tools = [];
function add(category, name, description, command, schema = {}, build = () => [], options = {}) {
  const id = 'nas_' + name;
  tools.push({ id, category, description, command: command.split(' '),
    schema: z.strictObject({ device: deviceId.describe('Device ID from nas_devices'), ...schema }),
    build, ...options });
}
const paths = { paths: ['path'] };
const mutation = { mutation: true, ...paths };
const twoPaths = { paths: ['source', 'destination'], mutation: true };
const confirm = { mutation: true };
const sensitive = { approval: true };
const fileQuery = (name, label, opts = {}) => add('file', 'file_' + name.replaceAll(' ', '_'), label,
  'file ' + name, { path: nasPath }, a => [a.path], { ...paths, ...opts });

add('system', 'doctor', '检查设备连通性、固件、套件和开放方法兼容性 / Diagnose device compatibility', 'doctor', {}, () => ['--offline']);
add('file', 'file_ls', '列出目录的直接子项 / List direct directory entries', 'file ls',
  { path: nasPath, limit }, a => fixed([a.path, '--stream-timeout=20'], { limit: a.limit }), paths);
add('file', 'file_ls_root', '使用一元接口列出指定目录 / List one directory without streaming', 'file ls-root',
  { path: nasPath, limit, page }, a => fixed([a.path, '--shield-recycle'], { limit: a.limit, page: a.page }), paths);
fileQuery('stat', '查看文件或目录元数据 / Inspect path metadata');
fileQuery('md5sum', '计算文件 MD5 / Calculate MD5');
fileQuery('sha256sum', '计算文件 SHA-256 / Calculate SHA-256');
fileQuery('quota get', '查询目录配额 / Get directory quota');
add('file', 'file_getfattr', '读取指定扩展属性 / Read a named extended attribute', 'file getfattr',
  { path: nasPath, name: identifier }, a => [a.path, '--name=' + a.name], { ...paths, ...sensitive });
add('file', 'file_du', '统计目录用量 / Summarize directory usage', 'file du',
  { path: nasPath }, a => [a.path, '-d', '1', '--skip-hard-links', '--stream-timeout=20'], paths);
add('file', 'file_find', '在目录内按文件名模式查找 / Find files by name pattern', 'file find',
  { path: nasPath, pattern: text, limit }, a => [a.path, '--name=' + a.pattern, '--limit=' + a.limit, '--maxdepth=8', '--stream-timeout=20'], paths);
add('file', 'file_cat', '分段读取文件字节，CLI 以 Base64 返回 / Read a bounded byte range as Base64', 'file cat',
  { path: nasPath, offset, length: count }, a => fixed([a.path], { offset: a.offset, length: a.length }), paths);
fileQuery('mkdir', '创建目录 / Create a directory', mutation);
fileQuery('rm', '请求将文件或目录移入回收站 / Request recycling a path', mutation);
add('file', 'file_touch', '创建空文件，已存在时失败 / Create a new empty file', 'file touch',
  { path: nasPath }, a => [a.path, '--exclusive'], mutation);
for (const [name, label] of [['cp', '复制到目标路径 / Copy to destination'], ['mv', '移动到目标路径 / Move to destination']]) {
  add('file', 'file_' + name, label, 'file ' + name,
    { source: nasPath, destination: nasPath }, a => [a.source, a.destination], twoPaths);
}
add('file', 'file_tee', '请求覆盖或追加 UTF-8 文本 / Request a UTF-8 overwrite or append', 'file tee',
  { path: nasPath, content: str.min(1), mode: z.enum(['write', 'append']).default('write') },
  a => [a.path, '--mode=' + a.mode], { ...mutation, stdin: a => a.content, private: ['content'] });
add('file', 'file_quota_set', '设置目录配额，0 取消 / Set quota in MB, 0 removes it', 'file quota set',
  { path: nasPath, quotaMb: z.number().int().min(0).max(1000000000) }, a => [a.path, '--quota-mb=' + a.quotaMb],
  { ...mutation, allowRootMutation: true });
add('file', 'file_upload', '上传最多 64 KiB 的 Base64 内容到指定文件 / Upload up to 64 KiB to an exact NAS path',
  'file upload', { path: nasPath, base64: z.base64().min(4).max(87384).refine(s => Buffer.from(s, 'base64').length <= 65536) },
  (a, local) => [local, a.path, '--on-conflict=skip', '--stream-timeout=30'],
  { ...mutation, stage: a => Buffer.from(a.base64, 'base64'), private: ['base64'] });
add('file', 'file_tag_list', '列出当前账号的标签 / List the current user’s tags', 'file tag list');
add('file', 'file_tag_get', '按 ID 查询标签 / Look up a tag by ID', 'file tag get',
  { tagId: numericId }, a => [a.tagId, '--id']);
add('file', 'file_tag_add', '为当前账号创建标签 / Create a tag for the current account', 'file tag add',
  { name: text, color: z.string().regex(/^#[0-9A-Fa-f]{6}$/) }, a => [a.name, '--color=' + a.color], confirm);
add('file', 'file_tag_delete', '删除标签 / Delete a tag', 'file tag delete', { tagId: numericId }, a => [a.tagId], confirm);
fileQuery('tag file get', '列出某个文件的标签 / List tags on a file');
add('file', 'file_tag_filter', '按标签在目录中查找文件 / Find tagged files within a directory', 'file tag filter',
  { path: nasPath.refine(value => !value.includes(',')), tagId: numericId },
  a => [a.tagId, '--path=' + a.path, '--stream-timeout=20'], { ...paths, project: 'tag' });
for (const [name, label] of [['add', '添加文件标签'], ['delete', '移除文件标签']]) {
  add('file', 'file_tag_file_' + name, label + ' / ' + (name === 'add' ? 'Add' : 'Remove') + ' a file tag',
    'file tag file ' + name, { path: nasPath, tagId: numericId }, a => [a.tagId, a.path], mutation);
}
add('search', 'search_title', '按文件名搜索授权目录并返回第一页 / Search by name within a permitted directory',
  'search title', { path: nasPath, query: text, limit },
  a => fixed([a.query, '-R', '--stream-timeout=20'], { path: a.path, limit: a.limit }), { ...paths, project: 'search' });

for (const [command, label] of Object.entries({
  'taskmgr overview': '运行总览 / Runtime overview', 'taskmgr cpu': 'CPU 使用率与温度 / CPU load and temperature',
  'taskmgr mem': '内存使用率 / Memory usage', 'taskmgr gpu': 'GPU 使用率 / GPU usage',
  'taskmgr net': '网络流量 / Network throughput', 'taskmgr disk': '硬盘读写速率 / Disk throughput',
  'taskmgr volume': '存储空间读写速率 / Volume throughput', 'taskmgr process ls': '进程与资源 / Process resources',
  'taskmgr service ls': '服务与资源 / Service resources', 'network general': '网关、DNS 与代理 / Gateway, DNS and proxy',
  'storage disk ls': '磁盘健康与容量 / Disk health and capacity', 'storage pool ls': '存储池状态 / Pool status',
  'storage volume ls': '存储卷与容量 / Volumes and capacity', 'ctl user ls': '用户列表 / Local user list',
  'ctl group ls': '自建群组列表 / Custom group list', 'ctl os identity': '设备型号与系统版本 / Device and OS identity',
  'ctl os update-status': '系统更新状态 / OS update availability', 'download ls': '下载任务列表 / List download tasks',
  'docker stats': '应用资源用量 / App resource usage',
})) {
  const category = command.startsWith('docker ') ? 'Docker' : command.split(' ')[0];
  add(category, command.replaceAll(' ', '_').replaceAll('-', '_'), label, command);
}
add('Docker', 'docker_gpu_check', '独立显卡使用情况 / Discrete GPU usage', 'docker gpu-check',
  { vendor: z.enum(['nvidia', 'amd', 'intel']).default('nvidia') }, a => ['--vendor=' + a.vendor]);
add('storage', 'storage_disk_smart', '读取原始 SMART 诊断信息 / Read raw SMART data', 'storage disk smart', {}, undefined, sensitive);
add('network', 'network_iface_ls', '查询网卡连接 / Inspect network interfaces', 'network iface ls',
  { interface: identifier.optional() }, a => a.interface ? [a.interface] : []);
for (const [part, label] of Object.entries({ fan: '风扇', beep: '蜂鸣器', cpu: 'CPU 频率', led: '指示灯',
  zram: '内存压缩', power: '电源', ups: 'UPS' })) {
  add('ctl', 'ctl_hardware_' + part, '查询' + label + '设置 / Read hardware settings (' + part + ')', 'ctl hardware ' + part);
}
for (const [command, label] of Object.entries({ ps: '容器 / containers', images: '镜像 / images', 'compose ls': 'Compose 项目 / Compose projects' })) {
  const pagination = command === 'ps' ? { page, pageSize: limit } : {};
  add('Docker', 'docker_' + command.replace(' ', '_'), '列出 ' + label, 'docker ' + command,
    { name: text.optional(), ...pagination }, a => fixed([], { name: a.name, page: a.page, 'page-size': a.pageSize }));
}
add('Docker', 'docker_search', '按关键字搜索镜像 / Search the image registry', 'docker search',
  { query: text, page, pageSize: limit }, a => fixed([a.query], { page: a.page, 'page-size': a.pageSize }));
add('Docker', 'docker_port_check', '检查容器端口占用 / Check container port occupancy', 'docker port-check',
  { port: z.number().int().min(1).max(65535), protocol: z.enum(['tcp', 'udp']).default('tcp') },
  a => [String(a.port), '--protocol=' + a.protocol]);
add('Docker', 'docker_dir_check', '检查目录是否被容器使用 / Check if a directory is in use', 'docker dir-check',
  { path: nasPath }, a => [a.path], paths);
for (const [command, field, schema] of [['logs', 'container', z.string().regex(/^[a-f0-9]{12,64}$/)], ['compose logs', 'project', identifier]]) {
  add('Docker', 'docker_' + command.replace(' ', '_'), '查看近期日志 / View recent logs (' + command + ')',
    'docker ' + command, { [field]: schema }, a => [a[field]], sensitive);
}
add('Docker', 'docker_pull', '请求拉取镜像 / Request an image pull', 'docker pull',
  { image: z.string().max(255).regex(/^[a-z0-9][a-z0-9._/:@-]*$/) }, a => [a.image], confirm);
for (const command of ['start', 'stop', 'restart', 'compose start', 'compose stop', 'compose restart', 'compose delete']) {
  const compose = command.startsWith('compose ');
  add('Docker', 'docker_' + command.replace(' ', '_'), '变更容器或 Compose 项目 / Change Docker state (' + command + ')',
    'docker ' + command, compose ? { project: identifier } : { container: z.string().regex(/^[a-f0-9]{12,64}$/) },
    a => [compose ? a.project : a.container], confirm);
}
for (const [command, label] of Object.entries({ status: '进度', pause: '暂停', resume: '继续', retry: '重试', rm: '移除任务' })) {
  add('download', 'download_' + command, '下载任务' + label + ' / Download task ' + command,
    'download ' + command, { taskId: numericId }, a => [a.taskId], command === 'status' ? {} : confirm);
}
add('download', 'download_create', '从设备策略允许的 HTTPS 来源创建下载任务 / Download from an operator-trusted HTTPS origin',
  'download create', { url: downloadUrl, path: nasPath }, a => [a.url, '--dir=' + a.path],
  { ...mutation, allowRootMutation: true, downloadOrigin: true });
add('app', 'app_ls', '列出应用 / List apps', 'app ls',
  { installed: z.boolean().optional(), updateAvailable: z.boolean().optional() },
  a => fixed([], { installed: a.installed, 'update-available': a.updateAvailable }));
add('app', 'app_search', '按关键字搜索应用 / Search for apps', 'app search', { query: text }, a => [a.query]);
for (const command of ['get', 'status', 'start', 'stop', 'update', 'uninstall']) {
  add('app', 'app_' + command, '应用中心 / App center (' + command + ')', 'app ' + command,
    { appId: identifier }, a => [a.appId], ['get', 'status'].includes(command) ? {} : confirm);
}
add('app', 'app_install', '请求在指定存储卷安装应用，不自动启动 / Install an app without automatically starting it',
  'app install', { appId: identifier, volume: z.string().regex(/^\/volume[1-9]\d*$/) },
  a => [a.appId, '--path=' + a.volume, '--no-start'], confirm);

export const catalog = new Map(tools.map(tool => [tool.id, tool]));
export const canonicalToolId = id => id === 'nas_file_tag_file get' ? 'nas_file_tag_file_get' : id;
export const defaults = ['nas_doctor', 'nas_ctl_os_identity', 'nas_taskmgr_overview',
  'nas_storage_disk_ls', 'nas_storage_pool_ls', 'nas_storage_volume_ls'];
export const publicCatalog = tools.map(({ id, category, description, command, mutation, approval, paths: allowedPaths, downloadOrigin: origin }) =>
  ({ id, category, description, command, mutation: Boolean(mutation), approval: Boolean(approval || mutation),
    scoped: Boolean(allowedPaths), trustedDownload: Boolean(origin) }));
