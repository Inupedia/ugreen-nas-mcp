# 原生 SDK 后端

默认后端是 `@inupedia/ugreen-nas-sdk`。`UGREEN_MCP_BACKEND` 省略或为 `sdk` 时，进程不会查找或启动官方 `unc`。设置为 `unc` 时才使用原来的 CLI 子进程。两种后端实现同一组 `login`、`status`、`logout` 和 `run`。一次调用选定一个后端；写入或删除超时后返回 `outcome_unknown`，不会用另一个后端再执行。

## 依赖

`package.json` 使用 `file:vendor/inupedia-ugreen-nas-sdk-0.2.2.tgz`。这个压缩包由 ugreen-nas-cli 的 SDK 构建生成，并包含 MCP 取消调用所需的 `withRpcSignal`。npm 上的 0.2.2 即使存在，也不作为这条默认路径的来源。

## 连接和凭据

每个设备 ID 保留一个客户端。登录成功后，地址和令牌写入该设备目录下的 `sdk-credentials.json`，文件模式为 `0600`。再次登录会关闭旧客户端并替换文件。同一凭据的后续调用复用连接。退出登录会关闭客户端并删除文件。

`nas_doctor` 调用 `ping()` 和 `capabilities()`。这是在线探测，不是 `unc doctor --offline`。能力探测只覆盖身份、存储卷、任务总览和 Docker 列表，不代替 88 个工具的目录。

工具调用包在 `withRpcSignal` 里。已经取消的请求不会发出。进行中的 SDK 调用使用这个取消信号。变更操作沿用 SDK 的非幂等策略，不会因为传输失败自动重试。

## 工具覆盖

88 个现有工具都有原生分发。名称、参数 schema、审批、路径白名单和下载来源限制仍由网关执行。搜索结果仍整理为 `data.results.ordered_items`，并在读取后尝试一次 `RemoveTitleTask`。标签筛选仍整理为 `entries[].value`，再由网关投影为授权路径。

## 当前限制

这些限制不是未实现的工具，而是响应形态或固件行为上已经知道的差异。

| 工具 | 行为 | 阻塞点 |
| --- | --- | --- |
| `nas_doctor` | 在线 `ping` 加能力探测 | SDK 没有与 `unc doctor --offline` 等价的离线诊断 |
| `nas_file_tag_filter` | 调用一元 `filterByTag`，并把字符串、`values` 或 `paths` 整理成 `entries` | 目录把该方法标为一元 `SingleString`。如果某份固件实际返回分页流，当前适配只保留这次响应里能识别的路径 |
| `nas_search_title` | 读取标题流和第一页有序结果，然后删除一次任务 | 清理失败时 `task_removed` 为 false。不会改用 unc 再删 |
| 全部变更工具 | 超时返回 `outcome_unknown` | 不自动重试，也不切换后端 |

没有因为缺少 SDK API 而整项停用的工具。

2026-12-02 用本机凭据、在不安装官方 unc 的情况下，通过 `node src/main.js direct` 连接一台 DXP4800（UGOS Pro 1.22.1.0022，UGREENlink）。`nas_devices` 显示设备可用。以下只读工具返回 `success: true`：`nas_ctl_os_identity`、`nas_taskmgr_overview`、`nas_taskmgr_cpu`、`nas_taskmgr_mem`、`nas_storage_disk_ls`、`nas_storage_pool_ls`、`nas_storage_volume_ls`、`nas_docker_ps`、`nas_app_ls`、`nas_doctor`、`nas_network_iface_ls`、`nas_download_ls`、`nas_ctl_hardware_fan`。这次没有在真实设备上执行写入、删除、文件列表、搜索或标签筛选。文件列表需要调用方提供目录，搜索和标签筛选的网关投影由夹具测试覆盖。
