# MCP 客户端接入

## 直连方式

启动命令为 `ugreen-nas-mcp direct`。从源码运行时使用 `node <绝对路径>/src/main.js direct`。向 stdio 进程传递 `UGREEN_NAS_URL` 与 `UGREEN_NAS_TOKEN`，也可使用 `UGREEN_NAS_UGLINK_ID` 代替 URL。已有的 `UNC_NAS_URL` 与 `UNC_NAS_TOKEN` 仍然可用。默认使用进程内 SDK，不需要安装官方 `unc`。支持常规只读调用，由 NAS 按访问令牌和账号权限核验。写入和敏感读取使用下面的网关方式。

只有显式设置 `UGREEN_MCP_BACKEND=unc` 时才启动官方 CLI。失败的变更不会自动改用另一个后端再执行一次。

在 Codex 的 `~/.codex/config.toml` 中添加一项，令牌仅填在自己的本机配置中。

```toml
[mcp_servers.ugreen-nas]
command = "ugreen-nas-mcp"
args = ["direct"]

[mcp_servers.ugreen-nas.env]
UNC_NAS_URL = "https://192.168.1.10:9443"
UNC_NAS_TOKEN = "在本机填写绿联访问令牌"
```

需要进一步限制目录时，设置 `UGREEN_NAS_ROOTS` 为 NAS 绝对路径数组的 JSON 文本。可通过 `UGREEN_NAS_LANG`（或 `UNC_LANG`）设置 `zh-CN` 或 `en-US`，调整 NAS 返回文案的 `Accept-Language`。旧配置的 `UGREEN_NAS_TOOLS` 如果有值，会继续以六项诊断和显式配置的工具组成小目录。配置后重启客户端，先调用 `nas_devices` 获取设备 ID。

用 `ugreen-nas mcp direct` 启动时，可以直接传入 CLI 的 `UGREEN_NAS_TOKEN`，地址用 `UGREEN_NAS_URL` 或 `UGREEN_NAS_UGLINK_ID`。如需显式指定服务入口，将 `UGREEN_NAS_MCP_ENTRY` 设为本项目 `src/main.js` 的绝对路径。若设置了 `UNC_NAS_URL` 或 `UNC_NAS_TOKEN`，MCP 使用这组变量，地址和令牌须成对提供。

[Codex MCP 参考](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)

## 通过网关接入

在受管理密钥保护的 API 中，用 `POST /api/clients` 分配设备和签发密钥。然后用 `POST /api/config` 选择 `client`（`codex`、`claude` 或 `deepseek`）和 `transport`（`http` 或 `stdio`）生成配置。[网关调用示例](deployment.md#无界面网关)

| 客户端 | 使用方法 |
| --- | --- |
| Codex | 合并 TOML 到用户 `config.toml`。运行 Codex 的环境设置 `UGREEN_MCP_KEY` |
| Claude Code | 把生成的 `mcpServers` 条目合并到项目的 `.mcp.json`，在客户端进程环境设置 `UGREEN_MCP_KEY` |
| DeepSeek Harness | 把生成的 `insert` 条目合并到带 MCP manager 的 Profile 的 `cordis.patch.yml`，在凭据管理器配置 `UGREEN_MCP_KEY` |
| 其他 SDK 或 MCP 客户端 | Streamable HTTP 使用 `/mcp` 和 `Authorization: Bearer <客户端密钥>`。stdio 网关转接使用 `node <绝对路径>/src/main.js stdio <MCP URL>` 并传递 `UGREEN_MCP_KEY` |

本机 HTTP 也可用 `codex mcp add ugreen-nas --url http://127.0.0.1:3789/mcp --bearer-token-env-var UGREEN_MCP_KEY` 注册。修改网关策略后，可通过客户端重连刷新工具目录。审批工具返回 `approvalId`，由管理员在 API 审批，原客户端再用 `nas_request_status` 取回结果。

[Claude Code MCP](https://code.claude.com/docs/en/mcp) · [DeepSeek Harness MCP manager](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/mcp/mcp-manager/README.md)
