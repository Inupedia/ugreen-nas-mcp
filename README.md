# UGREEN NAS MCP

让 Codex、Claude Code、DeepSeek Harness 等 Agent 通过绿联官方 `unc` 查询 UGOS Pro NAS 的文件、运行状态和应用。直连默认只读，实际访问权限由 NAS 根据令牌和账号核验。

[复制安装提示词](#复制给-agent-安装) · [手动安装](#本机直连) · [English](README.en.md) · [工具清单](docs/tools.md)

<img src="./assets/readme/overview.svg" width="100%" alt="本机 Agent 通过 stdio 调用 ugreen-nas-mcp，由它执行绿联官方 unc CLI，经 HTTPS 访问 NAS；服务提供 88 个 MCP 工具，按 unc 命令分为文件、Docker、控制面板等十组。">

已在 Windows 上通过 UGREENlink 连接真实 NAS，读取设备型号、系统版本和运行总览。Windows 和 Linux 均完成了 88 个 CLI 映射的契约核验。[测试报告](docs/testing.md)

## 复制给 Agent 安装

发给能操作本机并配置 stdio MCP 的 Agent，例如 Codex、Claude Code、DeepSeek Harness（DSH）或 WorkBuddy。若安装目标是另一个客户端，把「当前客户端」换成它的名字。

```text
请在这台电脑为当前客户端安装 UGREEN NAS MCP。
仓库为 https://github.com/Inupedia/ugreen-nas-mcp

1. 阅读 README 和 docs/clients.md，检查 Node.js、npm 和 tar。
   执行 npm ci、node scripts/install-unc.js 和 npm run verify:unc。
   若已有的 unc 不兼容，请在独立目录安装，并设置 UGREEN_MCP_UNC_BIN。
2. 将 ugreen-nas 注册为 stdio MCP 服务。用 node 和 src/main.js 的
   本机绝对路径，以 direct 模式启动。保留其他 MCP 配置。
3. 告诉我在哪里填写 UNC_NAS_URL 和 UNC_NAS_TOKEN。
   地址可以是 https://192.168.1.10:9443 或 https://ug.link/my-nas。
   我会在本机填写实际地址和访问令牌。
4. 验证 MCP 启动。等我填写后，用 nas_devices 检查连接，
   再用 nas_ctl_os_identity 做一次只读查询。分别报告安装和连接结果。
```

## 本机直连

需要 Node.js 20.18+、npm 和 `tar`。在克隆后的仓库目录运行安装器。

```sh
npm ci
node scripts/install-unc.js
npm run verify:unc
```

### `UNC_NAS_URL` 怎么填

它是运行 Agent 的电脑访问 NAS 所用的 **HTTPS 地址**。把示例替换成你设备的实际值。局域网 IP 使用设备的 HTTPS 端口。自定义域名使用非默认 HTTPS 端口时也要填写端口。

| 连接方式 | 示例 |
| --- | --- |
| 局域网 IP | `https://192.168.1.10:9443` |
| UGREENlink 短链接 | `https://ug.link/my-nas` |
| UGREENlink 中继域名 | `https://my-nas.cn9.ug.link` |
| 自定义域名或 DDNS | `https://nas.example.net` 或 `https://nas.example.net:9443` |

在绿联云「控制面板 → 设备连接 → 远程访问」查看 UGREENlink ID。使用短链接时保留 `/你的ID`。在「个人中心 → 本地账号 → 访问与授权 → 访问令牌」创建 `UNC_NAS_TOKEN`。 [绿联远程访问指南](https://support.ugnas.com/knowledgecenter/detail/article/zh-CN/86) · [访问令牌指南](https://support.ugnas.com/knowledgecenter/detail/article/zh-CN/954)

### 配置 MCP 客户端

以下是 Codex `config.toml` 示例。填写本机路径、实际地址和访问令牌。安装 npm 包后也可以使用 `ugreen-nas-mcp direct`。 [Claude Code、DSH 和其他客户端接入](docs/clients.md)

```toml
[mcp_servers.ugreen-nas]
command = "node"
args = ["C:/Projects/ugreen-nas-mcp/src/main.js", "direct"]

[mcp_servers.ugreen-nas.env]
UNC_NAS_URL = "https://192.168.1.10:9443"
UNC_NAS_TOKEN = "在本机填写绿联访问令牌"
```

重启客户端后调用 `nas_devices`，再用返回的设备 ID 调用 `nas_ctl_os_identity`。直连文件查询默认沿用 NAS 账号的目录权限，可选配本机目录白名单。

## 支持的 `unc` 版本与升级

**默认安装且已验证 `unc 0.1.61`。** 安装器会核对官方压缩包的 SHA-256，并在隔离环境检查 CLI 命令契约。其他官方稳定版经安装器完成本机核验后可用。 [版本清单](src/unc-release.js)

```sh
npm run upgrade:unc
npm run verify:unc
```

升级通过核验后才替换二进制，并保留上一份供 `npm run rollback:unc` 回退。自定义安装目录可在命令后加 `-- <目录>`。升级后重启客户端，在实际 NAS 上复测常用工具。 [安装、升级与回退](docs/deployment.md#升级与回退)

## 可选的无界面网关

多设备、写操作审批或 Streamable HTTP 使用 `npm start` 或 `docker compose up --build -d`。默认 MCP 端点为 `http://127.0.0.1:3789/mcp`。配置通过受保护的管理 API 完成，写入和敏感读取由管理员逐项批准。 [网关端点与示例](docs/deployment.md#无界面网关)

[MIT 许可证](LICENSE) · [安全问题报告](SECURITY.md)
