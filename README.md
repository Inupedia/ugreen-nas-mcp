# UGREEN NAS MCP

**让 Codex、Claude Code 等客户端通过 MCP 查询绿联 NAS。** 在对话中查看文件、存储、设备状态、应用和容器。

[本机直连](#本机直连) · [复制安装提示词](#复制给-agent-安装) · [网关与审批](#网关与审批) · [工具清单](docs/tools.md) · [English](README.en.md)

<img src="./assets/readme/overview-zh.svg" width="100%" alt="智能体通过标准流直连 MCP 做只读查询，或通过 HTTP 使用支持客户端授权和人工审批的 MCP 网关。">

> **实机验证。** DXP4800 经 UGREENlink 通过 13 项 MCP 只读查询。网关目录包含 88 项工具，实际可用范围取决于 NAS 固件、令牌和访问策略。[实测范围](docs/sdk-backend.md#工具覆盖)

## 本机直连

适合在自己的客户端里查询 NAS。直连使用标准输入输出（`stdio`），只开放常规只读工具。

### 安装与配置

需要 Node.js 20.18+ 和 npm。

```sh
git clone https://github.com/Inupedia/ugreen-nas-mcp.git
cd ugreen-nas-mcp
npm ci
```

在 Codex 的 `config.toml` 注册 `ugreen-nas`。替换 `src/main.js` 的绝对路径、NAS 地址和访问令牌。

```toml
[mcp_servers.ugreen-nas]
command = "node"
args = ["/absolute/path/to/ugreen-nas-mcp/src/main.js", "direct"]

[mcp_servers.ugreen-nas.env]
UNC_NAS_URL = "https://ug.link/my-nas"
UNC_NAS_TOKEN = "在本机填写绿联访问令牌"
```

地址可用完整 UGREENlink 短链、局域网 HTTPS 地址（如 `https://192.168.1.10:9443`）或自定义域名。在绿联云的「个人中心 → 本地账号 → 访问与授权 → 访问令牌」创建令牌。[绿联访问令牌指南](https://support.ugnas.com/knowledgecenter/detail/article/zh-CN/954)

### 发起第一次查询

重启客户端的 MCP 连接，调用 `nas_devices` 获取设备 ID，再用该 ID 调用 `nas_ctl_os_identity` 查看设备型号和系统版本。

NAS 账户权限决定可读目录。可用 `UGREEN_NAS_ROOTS` 进一步限制 MCP 可访问的路径。[其他客户端与目录配置](docs/clients.md)

### 复制给 Agent 安装

<details>
<summary>展开安装提示词</summary>

```text
请为当前客户端配置 UGREEN NAS MCP。
仓库：https://github.com/Inupedia/ugreen-nas-mcp
阅读 README 和 docs/clients.md，克隆仓库后运行 npm ci。
保留已有配置，用 node 和 src/main.js 的绝对路径注册 stdio 服务 ugreen-nas，
参数为 direct。告诉我在哪里填写 UNC_NAS_URL 和 UNC_NAS_TOKEN，我会在本机填写。
接通后调用 nas_devices，再用返回的设备 ID 调用 nas_ctl_os_identity，报告验证结果。
```

</details>

## 网关与审批

需要连接多台 NAS、为不同客户端分配权限或审批写入时，使用共享网关。

运行 `npm start` 或 `docker compose up --build -d`。网关默认在本机提供 Streamable HTTP，地址为 `http://127.0.0.1:3789/mcp`。

1. **管理员分配权限。** 通过管理 API 登记设备，设置可访问的目录与工具，再给各客户端签发独立密钥。
2. **客户端提交申请。** 需要审批的写入或敏感读取会返回 `approvalId`。
3. **管理员审批。** 批准后网关执行，客户端用 `nas_request_status` 查询结果。

[部署与审批配置](docs/deployment.md#无界面网关)

[工具与权限](docs/tools.md) · [测试报告](docs/testing.md) · [安全问题报告](SECURITY.md) · [MIT 许可证](LICENSE)
