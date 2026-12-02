# UGREEN NAS MCP

把绿联 UGOS Pro NAS 接入 Codex、Claude Code、DeepSeek Harness 等 MCP 客户端，查询文件、设备状态、存储和应用。默认后端是进程内的自研 TypeScript SDK，安装 MCP 的 npm 依赖即可使用。官方 `unc` 保留为可手动选择的兼容后端。

[快速开始](#快速开始) · [SDK 与 unc 实测对比](#为什么默认使用-sdk) · [工具清单](docs/tools.md) · [English](README.en.md)

<img src="./assets/readme/overview-zh.svg" width="100%" alt="MCP 客户端经 stdio 或 HTTP 连接服务，再经默认的进程内 SDK 或手动选择的官方 unc 访问 UGOS Pro NAS。">

SDK 后端在一台 DXP4800 上通过 UGREENlink 完成 **13 项 MCP 只读查询**。网关目录中的 **88 项工具**均有 SDK 分发覆盖，实际可用范围随设备、固件、令牌和访问策略变化。 [已验证的工具与兼容差异](docs/sdk-backend.md)

## 为什么默认使用 SDK

MCP 客户端常在一次交互中连续读取设备、存储和文件状态。SDK 在进程内直接调用 NAS，对同一设备复用客户端和连接。官方 `unc` 后端为每次调用启动一个 CLI 进程，并解析它的 JSON 输出。这笔固定开销在短查询里更显著。默认 SDK 随 npm 依赖安装；启用官方 CLI 需要单独安装并核验二进制。

### 同一台 NAS 的实测

DXP4800，UGOS Pro 1.22.1.0022，macOS arm64 经 UGREENlink。对比进程内 SDK 0.2.2 与每次启动进程的官方 `unc` 0.1.61。查询耗时是客户端调用的端到端数据，包含 `unc` 的进程开销，未包含 MCP 客户端到网关的调用开销。

| 指标 | 进程内 SDK | 官方 `unc` |
| --- | ---: | ---: |
| 单次预热后身份查询 | 约 **74 ms** | 约 292 ms |
| 串行 100 次身份查询 | **7.64 秒**，100/100 成功 | 29.09 秒，100/100 成功 |
| 串行查询 p95 延迟 | 约 **88 ms** | 约 315 ms |
| 256 MiB 上传吞吐 / 峰值 RSS | 5.10 MiB/s / 131 MiB | **5.57 MiB/s / 21 MiB** |
| 256 MiB 下载吞吐 / 峰值 RSS | 7.24 MiB/s / 161 MiB | **8.10 MiB/s / 27 MiB** |
| 两分钟低频读取 | 112/112 成功 | 93/93 成功 |

这次串行查询完成时间约为官方 CLI 的四分之一。文件传输数据来自独立 SDK 与 CLI 测试，两边均通过字节数和 SHA-256 校验。`unc` 在这个大文件样本中吞吐更高、进程峰值内存更低。并发 4 的两轮测试均出现请求失败，复测两边都未收到成功响应，当前缺少可靠的并发吞吐排名和长期稳定性数据。以上为单设备中继实测，局域网、其他型号和固件的表现需要各自验证。 [测试方法与结果摘要](https://github.com/Inupedia/ugreen-nas-cli/blob/74a17c5/docs/reports/p1-validation.md)

### 怎么选

| 场景 | 后端 |
| --- | --- |
| Agent 频繁查询状态、目录、存储或应用 | **默认 SDK**。复用设备连接，省去逐次启动 CLI，也少装一个二进制 |
| 某个工具依赖官方 CLI 的输出形态、设备兼容行为，或现有流程以大文件传输为主 | **官方 `unc` 兼容模式**。按目标 NAS、固件和操作复测后手动选择 |
| 写入审批、目录隔离、NAS 权限 | **两种后端都受同一 MCP 策略约束**。每次操作只走所选后端，写入超时不会切换后端重放 |

## 快速开始

需要 Node.js 20.18+ 和 npm。克隆后在仓库目录安装依赖。

```sh
git clone https://github.com/Inupedia/ugreen-nas-mcp.git
cd ugreen-nas-mcp
npm ci
```

在 Codex 的 `config.toml` 注册 `ugreen-nas`。用本机的 `src/main.js` 绝对路径，填入 NAS 的 HTTPS 地址和访问令牌。

```toml
[mcp_servers.ugreen-nas]
command = "node"
args = ["/absolute/path/to/ugreen-nas-mcp/src/main.js", "direct"]

[mcp_servers.ugreen-nas.env]
UGREEN_MCP_BACKEND = "sdk"
UNC_NAS_URL = "https://ug.link/my-nas"
UNC_NAS_TOKEN = "在本机填写绿联访问令牌"
```

1. 地址可用完整 UGREENlink 短链、局域网 HTTPS 地址（如 `https://192.168.1.10:9443`）或自定义域名。在绿联云的「个人中心 → 本地账号 → 访问与授权 → 访问令牌」创建令牌。[绿联访问令牌指南](https://support.ugnas.com/knowledgecenter/detail/article/zh-CN/954)
2. 重启 MCP 连接，调用 `nas_devices` 获取设备 ID，再用该 ID 调用 `nas_ctl_os_identity`。
3. 直连开放常规只读工具，目录访问由 NAS 账号权限核验。可用 `UGREEN_NAS_ROOTS` 进一步限制目录。[其他客户端与目录配置](docs/clients.md)

### 复制给 Agent 安装

```text
请为当前客户端配置 UGREEN NAS MCP。仓库是 https://github.com/Inupedia/ugreen-nas-mcp 。
阅读 README 和 docs/clients.md 后执行 npm ci。保留已有配置，用 node 和 src/main.js 的
绝对路径注册 stdio 服务 ugreen-nas，参数为 direct，设置 UGREEN_MCP_BACKEND=sdk。
告诉我在哪里填写 UNC_NAS_URL 和 UNC_NAS_TOKEN，我会在本机填写。
连接启动后调用 nas_devices，再用设备 ID 调用 nas_ctl_os_identity，报告验证结果。
```

## 选择运行方式

| 场景 | 入口与权限 |
| --- | --- |
| 本机健康检查、文件和应用查询 | `direct`，通过 stdio 提供常规只读工具 |
| 多台 NAS、多客户端、写入审批 | `npm start` 或 `docker compose up --build -d`，提供 Streamable HTTP。默认地址为 `http://127.0.0.1:3789/mcp`，管理员审批写入和敏感读取 |

两种方式均默认使用 [`@inupedia/ugreen-nas-sdk`](https://github.com/Inupedia/ugreen-nas-cli/tree/main/packages/sdk)。需要使用官方 CLI 时，先[安装并核验 `unc`](docs/deployment.md#可选的官方-unc)，把 `UGREEN_MCP_BACKEND` 改为 `unc`，再重启连接。SDK 和官方 CLI 都使用绿联访问令牌，失败的调用不会触发自动切换。

若已从源码构建配套的 [UGREEN NAS CLI](https://github.com/Inupedia/ugreen-nas-cli)，也可以用 `ugreen-nas mcp direct` 启动本仓库的 MCP。将 `UGREEN_NAS_MCP_ENTRY` 设为本仓库 `src/main.js` 的绝对路径，并沿用上面的 NAS 环境变量。[客户端配置](docs/clients.md) · [网关部署](docs/deployment.md#无界面网关)

[测试报告](docs/testing.md) · [安全问题报告](SECURITY.md) · [MIT 许可证](LICENSE)
