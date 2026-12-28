# 调研记录

## 官方发行与认证

2026-12-28 核对生产发布目录。本项目以 `unc 0.1.117` 和提交标识 `4d14f9f`（2026-12-21 构建）为基准。官方资产包括 Windows ZIP、macOS / Linux tar.gz、Skill ZIP 和 SHA-256 清单。官方安装器默认可装 Agent Skills，并支持用 `UNC_NO_SKILLS=1` 仅装 CLI。项目脚本不安装 WorkBuddy 插件或 Skill。验证脚本遍历 9 个业务组的帮助树，枚举到 98 个业务叶命令，核对本项目的 88 个 CLI 映射（含独立的 `doctor`）。

[生产发布元数据](https://api.ugnas.com/api/system/v1/sa/unc/releases/latest) · [v0.1.117 校验值](https://file1-cn.ugnas.com/nas-cli/v0.1.117/checksums.txt) · [官方 Skill 和命令参考](https://file1-cn.ugnas.com/nas-cli/v0.1.117/unc-skills-v0.1.117.zip)

[Windows 官方安装器](https://file1-cn.ugnas.com/nas-cli/install.ps1) · [macOS / Linux 官方安装器](https://file1-cn.ugnas.com/nas-cli/install.sh)

| CLI 入口 | 已核对的契约 | 网关用途 |
| --- | --- | --- |
| `version` | JSON，`version`、`commit`、构建时间 | 验证固定版本 |
| `auth workbuddy` / `auth web` | 输出短期本机 URL。绿联连接页接收地址和用户创建的访问令牌 | 上游兼容性研究记录 |
| `auth login` | `0.1.117` 要求显式传入 `--host` 或 `--uglink-id` 以及 `--token`（支持 `--force`），通过 `/ugreen/opencli/v1/status` 校验令牌并移除旧 `UNC_NAS_URL` / `UNC_NAS_TOKEN` 环境变量 | 兜底后端在隔离 `UNC_CONFIG_DIR` 中建立设备会话 |
| `auth status` | 默认为本地状态，`--check` 访问 NAS | 将在线状态与本地缓存区分 |
| `auth logout` | 输出文本状态，即使全局指定 JSON。执行后重新读本地状态确认 | 断开授权或安全更换设备 |
| `config list / language` | 读取或写入 `UNC_CONFIG_DIR/config.json`，`UNC_LANG` 单进程覆盖（`en-US` / `zh-CN`），CLI 自身诊断改为英文 | 按环境或登录设置同步 NAS 返回语言 |
| `doctor --offline` | 跳过公网更新检查。完整诊断可能在 `overall_status=unhealthy` 时退出码仍为 0（`--strict` 才会返回 1） | 兼容性与设备诊断 |
| `auth export/import/refresh-host/reset/log`、`photo`、`video` | 官方本机凭据迁移或 `/unc.Delegate/CLI` 委托子命令 | 网关通过隔离档案与重新授权管理设备，不开放委托子命令 |

官方授权的业务范围来自用户自主勾选的应用权限与本地账号权限。绿联的令牌页面还支持有效期、速率和并发设置。绿联说明令牌本身目前无法隔离单个文件夹或容器。网关执行额外的工具白名单与路径策略。

[访问令牌创建与管理](https://support.ugnas.com/knowledgecenter/detail/article/zh-CN/954) · [WorkBuddy 连接器参考](https://support.ugnas.com/knowledgecenter/detail/article/zh-CN/955?clientType=PC) · [WorkBuddy 连接器机制](https://open.workbuddy.cn/docs/connector)

## JSON 与固件差异

官方 CLI 支持 `json`、`table`、`raw`，网关固定业务输出为 JSON。文件批处理可能返回 `items[]` 和逐项状态，流式目录查询可能返回 `entries[]`。样本文档中 int64 / uint64 通常为字符串，文件字节为 Base64。网关保留这些类型、检测失败项，按请求处理超时及输出上限。诊断会给出 app、firmware 和 method 对应的兼容状态。遇到旧固件不支持流式目录操作时，可尝试已授权的指定路径版 `nas_file_ls_root`。

业务命令由设备固件、套件、账号和授权共同决定。可在官方 Skill ZIP 中查看 `references/products/` 与 `references/compat-matrix.md`。工具清单按各工具标注实际 CLI 命令，便于在官方令牌业务权限中定位对应动作。

## 相关开源实现

| 实现 | 参考点 | 本项目采用的做法 |
| --- | --- | --- |
| [xudong7587/ugreen-nas-mcp](https://github.com/xudong7587/ugreen-nas-mcp) | 复用 `unc` 本机授权页，允许经工具调用较广的官方业务命令 | 保留官方流程与业务广度，每个 MCP 工具映射固定参数声明 |
| [Mrgaols/ugreen-nas-mcp](https://github.com/Mrgaols/ugreen-nas-mcp) | 通过结构化 MCP 工具和参数校验封装 `unc`，区分访问权限 | 按设备和客户端应用工具权限与目录策略，将写操作审批放入后端 |
| [metaneutrons/ugos-cli](https://github.com/metaneutrons/ugos-cli) | Rust 客户端及广覆盖的 NAS 管理组合，展示了认证会话与 MCP 目录的拆分 | 使用官方 `unc` 路线并采用设备级独立凭据档案 |

项目源码为独立实现。传输、JSON-RPC 协商和工具调用基于 [官方 MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk)。HTTP 采用无状态 Streamable HTTP，POST 接收 JSON，GET / DELETE 返回 405。访问使用独立客户端 Bearer 密钥，反向代理与 Host / Origin 检查见部署指南。 [MCP 传输规范](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)
