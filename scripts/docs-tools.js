import { categories, defaults, publicCatalog } from '../src/catalog.js';

console.log(`# MCP 工具与权限

根据服务端工具目录生成。更新映射后，运行 \`node scripts/docs-tools.js\`，用输出更新本页。

- \`nas_devices\` 查询当前客户端的设备、就绪状态和允许的工具。
- \`nas_request_status\` 查询同一个客户端提出的审批及其结果，接收 \`approvalId\`。
- 下表每个工具都使用网关的单独授权配置和必填的 \`device\`。只有至少一台已校验设备授权该工具时，它才会出现在工具发现结果中。
- **目录** 表示请求中的所有 NAS 路径会检查白名单，并要求已配置 NAS 账号的实际目录隔离。**来源** 表示要求预配置可信下载来源。
- **审批读取** 用于原始 SMART、容器日志、Compose 日志及扩展属性。**审批写入** 需要人工核对后执行，包括应用、容器、下载、文件和标签变更。
- 绿联访问令牌需另外勾选相应业务能力。完整的本机帮助可用 \`unc <命令> --help\` 查看。

`);
for (const [category, label] of Object.entries(categories)) {
  console.log('## ' + label + '\n');
  console.log('| MCP 工具 | 官方 CLI 命令 | 类别 | 网关默认 | 约束 |');
  console.log('| --- | --- | --- | --- | --- |');
  for (const tool of publicCatalog.filter(tool => tool.category === category)) {
    const access = tool.mutation ? '审批写入' : tool.approval ? '审批读取' : '只读';
    const scope = [tool.scoped ? '目录' : '', tool.trustedDownload ? '来源' : ''].filter(Boolean).join('、');
    console.log('| `' + tool.id + '` | `unc ' + tool.command.join(' ') + '` | ' + access
      + ' | ' + (defaults.includes(tool.id) ? '开启' : '关闭') + ' | ' + (scope || '—') + ' |');
  }
  console.log();
}

console.log(`## 业务覆盖说明

| CLI 能力 | 接入边界 |
| --- | --- |
| \`file ls-root\` | 只枚举明确指定且已授权的目录。卷根、分类根和其他共享目录的全局枚举由管理员在 NAS 界面完成 |
| \`file cat\`、\`file download\` | 通过 \`nas_file_cat\` 分段取回 Base64，每段最多 64 KiB。MCP 未开放写入网关任意本机路径 |
| \`file upload\` | 内联 Base64，最多 64 KiB，私有临时文件，冲突时跳过 |
| \`file rm\` | 只提交 CLI 默认的回收站请求。不开放永久删除参数。实际模式以 NAS 回执为准 |
| \`file tag file list\` | 与 \`file tag filter\` 调用同一功能，统一为 \`nas_file_tag_filter\` |
| \`search results/cancel/rm\` | \`nas_search_title\` 执行范围限定的搜索，只返回第一页。网关会尝试清理保留任务，外部任务 ID 无法用于查询、取消或删除 |
| \`file mkdir-share\`、\`file recover-recycle\` | 共享文件夹创建和回收站的原路径恢复留给管理员在 NAS 中执行 |
| \`ctl user create\`、\`ctl group add-member\` | 密码和账号权限变更由管理员在 NAS 中执行 |
| \`docker rebuild\`、\`docker compose up\` | 容器部署涉及可执行镜像、配置与宿主机挂载，由管理员在 NAS 中执行 |
| 本机 \`auth\`、\`config\`、\`version\`、\`upgrade\`、\`plugin\`、\`skill\`、\`uninstall\`、\`completion\` 及委托子命令 \`photo\`、\`video\` | CLI 授权、语言配置、委托子命令与二进制管理由网关管理员维护 |

详细兼容性与测试范围见 [调研记录](research.md) 和 [测试报告](testing.md)。`);
