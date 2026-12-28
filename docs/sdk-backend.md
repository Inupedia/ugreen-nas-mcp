# 原生 SDK 后端

默认后端是进程内的 `@inupedia/ugreen-nas-sdk`。`UGREEN_MCP_BACKEND` 省略或为 `sdk` 时，进程不会查找或启动官方 `unc`。设置为 `unc` 时才使用官方 CLI 兜底。一次调用选定一个后端；写入或删除超时后返回 `outcome_unknown`，不会用另一个后端再执行。

## 依赖

默认依赖 npm 上的 `@inupedia/ugreen-nas-sdk@^0.2.4`。取消信号会传递给支持取消的 SDK 调用。可通过 `UGREEN_NAS_LANG`（或 `UNC_LANG`，支持 `zh-CN` / `en-US`）指定发往 NAS 的 `Accept-Language`，网关登录接口也可为单台设备保存 `"language"`。

## 连接和凭据

每个设备 ID 保留一个客户端。登录成功后，地址、令牌与可选的 TLS 模式、语言写入该设备目录下的 `sdk-credentials.json`，文件模式为 `0600`。再次登录会校验候选连接、关闭旧客户端并替换文件；退出登录或进程关闭时，未完成的登录候选连接也会一并关闭。同一凭据的后续调用复用连接。退出登录会关闭客户端并删除文件。

`ping()` 优先读取系统身份；当窄权限令牌未勾选 `ctlserv` 时，SDK `0.2.4` 会回退到无业务作用域要求的 `GET /ugreen/opencli/v1/status`（`gatewayStatus()`）。`nas_doctor` 调用 `ping()`、`gatewayStatus()`（脱敏 `access_token_id`）和 `capabilities()`。这是在线探测，不是 `unc doctor --offline`。能力探测只覆盖身份、存储卷、任务总览、Docker 列表和目录只读（`file.read`，共享目录 `1301` 拒绝时回退探测个人目录），不代替 88 个工具的目录。

## 工具覆盖

88 个现有工具都有原生分发。名称、参数 schema、审批、路径白名单和下载来源限制仍由网关执行。搜索结果通过 `client.search.titleStream`、`client.search.results`（默认按名称升序）整理为 `data.results.ordered_items`，并在读取后通过 `client.search.remove` 尝试清理任务。`nas_docker_gpu_check` 默认查询 `nvidia`（可选 `amd` / `intel`），与 `unc 0.1.117` 一致。标签筛选仍整理为 `entries[].value`，再由网关投影为授权路径。

## 当前限制

这些限制不是未实现的工具，而是响应形态或固件行为上已经知道的差异。

| 工具 | 行为 | 阻塞点 |
| --- | --- | --- |
| `nas_doctor` | 在线 `ping` 加能力探测 | 不是 `unc doctor --offline`。能力探测不覆盖全部 88 个工具 |
| `nas_file_tag_filter` | 调用一元 `filterByTag`，并把字符串、`values` 或 `paths` 整理成 `entries` | 目录把该方法标为一元 `SingleString`。如果某份固件实际返回分页流，当前适配只保留这次响应里能识别的路径 |
| `nas_search_title` | 读取标题流和第一页有序结果，然后删除一次任务 | 清理失败时 `task_removed` 为 false。不会改用 unc 再删 |
| 全部变更工具 | 超时返回 `outcome_unknown` | 不自动重试，也不切换后端 |

没有因为缺少 SDK API 而整项停用的工具。

2026-12-28 用本机凭据、在不启动官方 unc 的情况下，通过 `node src/main.js direct`（`@inupedia/ugreen-nas-sdk 0.2.4`）连接一台 DXP4800（UGOS Pro 1.22.2.0002，UGREENlink）。`nas_devices` 显示设备可用。以下只读工具均返回 `success: true`：`nas_ctl_os_identity`、`nas_taskmgr_overview`、`nas_taskmgr_cpu`、`nas_taskmgr_mem`、`nas_storage_disk_ls`、`nas_storage_pool_ls`、`nas_storage_volume_ls`、`nas_docker_ps`、`nas_app_ls`、`nas_doctor`（含 `gateway` 令牌状态与 `capabilities`）、`nas_network_iface_ls`、`nas_download_ls`、`nas_ctl_hardware_fan`。这次没有在真实设备上执行写入、删除、文件列表、搜索或标签筛选。文件列表需要调用方提供目录，搜索和标签筛选的网关投影由夹具测试覆盖。
