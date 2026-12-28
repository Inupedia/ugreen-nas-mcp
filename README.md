# UGREEN NAS MCP

<p align="center">
  <img src="./assets/readme/overview-zh.svg" width="100%" alt="UGREEN NAS MCP 支持两条接入路径：本机 stdio 直连用于只读查询，HTTP 共享网关支持按客户端授权和人工审批。">
</p>

<p align="center">
  <strong>在 Codex、Claude Code 等 MCP 客户端里查询绿联 NAS。</strong><br>
  查看存储、找文件、检查系统负载，或确认 Docker 容器运行状态。
</p>

<p align="center">
  <a href="#本机直连"><strong>快速接入</strong></a> ·
  <a href="#复制给-agent-安装">交给 Agent 安装</a> ·
  <a href="#工具速览">工具速览</a> ·
  <a href="#网关与审批">网关与审批</a> ·
  <a href="README.en.md">English</a>
</p>

> **DXP4800 实机验证**　在 UGOS Pro 1.22.2.0002 上通过 UGREENlink 完成 13 项 MCP 只读查询（默认进程内 SDK `0.2.4`，可选官方 `unc 0.1.117` 兜底）。[实测范围](docs/sdk-backend.md#工具覆盖)

连通后可以先问一句：「看看这台 NAS 的存储池和卷状态，再列出正在运行的 Docker 容器。」

## 本机直连

个人使用从 `stdio` 直连开始。默认用内置的 [SDK 后端](docs/sdk-backend.md)，安装 MCP 包即可执行常规只读查询。

### 安装与配置

需要 Node.js 20.18+ 和 npm。

```sh
npm install -g @inupedia/ugreen-nas-mcp
```

在 Codex 的 `config.toml` 注册 `ugreen-nas`，在本机填入 NAS 地址和绿联访问令牌。客户端的 PATH 找不到命令时，填写可执行文件的绝对路径。

```toml
[mcp_servers.ugreen-nas]
command = "ugreen-nas-mcp"
args = ["direct"]

[mcp_servers.ugreen-nas.env]
UGREEN_NAS_URL = "https://ug.link/my-nas"
UGREEN_NAS_TOKEN = "在本机填写绿联访问令牌"
```

地址支持完整 UGREENlink 短链、局域网 HTTPS 地址（如 `https://192.168.1.10:9443`）或自定义域名。在绿联云的「个人中心 → 本地账号 → 访问与授权 → 访问令牌」创建令牌。[绿联访问令牌指南](https://support.ugnas.com/knowledgecenter/detail/article/zh-CN/954)

### 发起第一次查询

1. 重启客户端的 MCP 连接，调用 `nas_devices` 获取设备 ID 和连接状态。
2. 把返回的 ID 作为 `device` 传给 `nas_ctl_os_identity`，读取设备型号和系统版本。

可读目录由 NAS 账号权限决定。可通过 `UGREEN_NAS_ROOTS` 缩小目录范围，或设 `UGREEN_NAS_LANG`（`zh-CN` / `en-US`）指定 NAS 返回语言。[客户端接入与目录配置](docs/clients.md)

### 复制给 Agent 安装

<details>
<summary><strong>展开可复制的配置提示词</strong></summary>

```text
请为当前客户端配置 UGREEN NAS MCP。
仓库：https://github.com/Inupedia/ugreen-nas-mcp
阅读 README 和 docs/clients.md，再运行 npm install -g @inupedia/ugreen-nas-mcp。
保留已有配置，用 ugreen-nas-mcp direct 注册 stdio 服务 ugreen-nas。
告诉我在哪里填写 UGREEN_NAS_URL 和 UGREEN_NAS_TOKEN，我会在本机填写。
接通后调用 nas_devices，再用返回的设备 ID 调用 nas_ctl_os_identity，报告验证结果。
```

</details>

## 工具速览

<p align="center">
  <a href="docs/tools.md"><img src="./assets/readme/tools-zh.svg" width="100%" alt="网关的 88 项 NAS 工具分为 10 类，包括文件管理、Docker、控制面板、任务管理、应用、下载、存储、网络、搜索和连接诊断。"></a>
</p>

下列工具可用于常规只读查询。具体可用范围取决于 NAS 固件、令牌权限和接入策略。

- **[文件管理](docs/tools.md#文件管理)**　`nas_file_ls` 列出目录内容，`nas_file_stat` 查看文件属性。
- **[Docker](docs/tools.md#docker)**　`nas_docker_ps` 列出容器，`nas_docker_stats` 查询容器资源使用情况。
- **[控制面板](docs/tools.md#控制面板)**　`nas_ctl_os_identity` 查看设备与系统信息，`nas_ctl_hardware_fan` 查看风扇状态。
- **[任务管理器](docs/tools.md#任务管理器)**　`nas_taskmgr_overview` 查看系统负载，`nas_taskmgr_cpu` 查看 CPU 使用情况。
- **[应用中心](docs/tools.md#应用中心)**　`nas_app_ls` 列出应用，`nas_app_status` 查询应用状态。
- **[下载中心](docs/tools.md#下载中心)**　`nas_download_ls` 列出下载任务，`nas_download_status` 查询任务状态。
- **[存储管理](docs/tools.md#存储管理)**　`nas_storage_pool_ls` 查看存储池，`nas_storage_volume_ls` 列出卷。
- **[网络](docs/tools.md#网络)**　`nas_network_iface_ls` 列出网络接口。
- **[文件搜索](docs/tools.md#文件搜索)**　`nas_search_title` 在指定目录按标题搜索。
- **[连接与诊断](docs/tools.md#连接与诊断)**　`nas_doctor` 在线检测连接、OpenCLI 网关令牌状态并探测部分设备能力。

`nas_devices` 用于发现设备。网关还提供 `nas_request_status`，供发起审批的客户端查询结果。[查看完整工具清单、默认权限与约束](docs/tools.md)

## 网关与审批

共享网关适合管理多台 NAS、按客户端分配访问权限，或为写入和敏感读取加上人工审批。

```sh
ugreen-nas-mcp serve
```

网关默认在 `http://127.0.0.1:3789/mcp` 提供 Streamable HTTP。运行 `ugreen-nas-mcp admin --help` 查看管理命令。

1. **分配权限。** 管理员登记设备，设置可访问的目录和工具，为每个客户端签发独立密钥。
2. **提交申请。** 对于已授权但仍需审批的操作，例如读取容器日志或重启容器，网关返回 `approvalId`。
3. **审批并查询。** 管理员批准后，网关执行操作。发起申请的客户端使用 `nas_request_status` 查询结果。

**[网关部署与审批配置](docs/deployment.md#无界面网关)**

---

<p align="center">
  <a href="https://www.npmjs.com/package/@inupedia/ugreen-nas-mcp">npm</a> ·
  <a href="CHANGELOG.md">更新记录</a> ·
  <a href="docs/testing.md">测试报告</a> ·
  <a href="SECURITY.md">安全问题报告</a> ·
  <a href="LICENSE">MIT 许可证</a>
</p>
