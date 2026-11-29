# UGREEN NAS MCP

通过绿联官方 `unc` CLI 把 UGOS Pro NAS 接入 Codex、DeepSeek Harness、Claude Code 及其他 MCP 客户端。

[English README](README.en.md) · [安装与升级](docs/deployment.md) · [客户端接入](docs/clients.md) · [工具与权限](docs/tools.md) · [测试报告](docs/testing.md)

## 复制给 Agent 安装

把下面的提示词发给 Codex、Claude Code、DeepSeek Harness（DSH）、WorkBuddy，或其他能操作本机并配置 stdio MCP 的 Agent。如果 Agent 和你要使用的 MCP 客户端不同，把提示词里的「当前客户端」换成目标客户端名。

```text
请在这台电脑上为当前客户端安装并配置 UGREEN NAS MCP。
项目仓库为 https://github.com/Inupedia/ugreen-nas-mcp

1. 读取仓库的 README 和 docs/clients.md，检查本机环境，执行 npm ci、node scripts/install-unc.js 和 npm run verify:unc。若已有的 unc 版本不兼容，请在独立目录安装并设置 UGREEN_MCP_UNC_BIN。
2. 根据当前客户端的实际配置方式，新增或更新名为 ugreen-nas 的 stdio MCP 服务。使用 node 和 src/main.js 的本机绝对路径，以 direct 模式启动。保留其他 MCP 配置。
3. 给我指出两个需要在本机填写的字段。UNC_NAS_URL 是 NAS 的 HTTPS 地址，例如 https://192.168.1.10:9443 或 https://ug.link/my-nas，UNC_NAS_TOKEN 是绿联访问令牌。令牌由我在本机配置中填写。
4. 验证 MCP 能启动。我填好令牌后，用 nas_devices 检查实际连接，再用 nas_ctl_os_identity 做一次只读查询。分别告诉我安装和 NAS 连接是否成功，以及具体卡在哪一步。
```

## 本机直连

需要 Node.js 20.18+、npm 和 `tar`。安装器下载绿联官方产物，先校验 SHA-256，再用隔离环境验证 CLI 命令契约。

```sh
npm ci
node scripts/install-unc.js
npm pack
```

在 Codex 注册 stdio 命令 `node <本仓库绝对路径>/src/main.js direct`。安装 npm 包后也可用 `ugreen-nas-mcp direct`。把 `UNC_NAS_URL` 和 `UNC_NAS_TOKEN` 填在该 MCP 服务的环境变量中。

### `UNC_NAS_URL` 怎么填

`UNC_NAS_URL` 是运行 Codex 的电脑用来访问这台 NAS 的 **HTTPS 地址**。按你实际连接 NAS 的方式选一种。下面的 IP、端口、域名和 UGREENlink ID 都是示例。

| 连接方式 | 填写示例 | 地址从哪里来 |
| --- | --- | --- |
| 局域网 IP | `https://192.168.1.10:9443` | 打开 NAS 的 HTTPS 登录页，从地址栏取实际 IP 和 HTTPS 端口。同一局域网优先用这个方式 |
| UGREENlink 短链接 | `https://ug.link/my-nas` | 在绿联云的「控制面板 → 设备连接 → 远程访问」查看 UGREENlink ID，用你的 ID 替换 `my-nas` |
| UGREENlink 中继域名 | `https://my-nas.cn9.ug.link` | 已知道绿联分配的中继域名时，可填写完整 HTTPS 域名 |
| 自定义域名或 DDNS | `https://nas.example.net` 或 `https://nas.example.net:9443` | 填写实际指向 NAS 的域名，非默认 HTTPS 端口需要显式填写 |

局域网或域名连接只填 HTTPS 地址和端口。使用 `ug.link` 时保留 `/你的ID`。`UNC_NAS_TOKEN` 填在绿联云「个人中心 → 本地账号 → 访问与授权 → 访问令牌」创建的访问令牌。

[绿联远程访问指南](https://support.ugnas.com/knowledgecenter/detail/article/zh-CN/86) · [访问令牌指南](https://support.ugnas.com/knowledgecenter/detail/article/zh-CN/954)

Codex `config.toml` 示例，命令和两个字段按本机情况填写。

```toml
[mcp_servers.ugreen-nas]
command = "node"
args = ["C:/Projects/ugreen-nas-mcp/src/main.js", "direct"]

[mcp_servers.ugreen-nas.env]
UNC_NAS_URL = "https://192.168.1.10:9443"
UNC_NAS_TOKEN = "在本机填写绿联访问令牌"
```

重启客户端后调用 `nas_devices` 检查连接。直连开放常规只读查询，NAS 按令牌与账号权限核验每次调用。默认沿用 NAS 账号的目录权限，可选配置目录白名单。

## 支持的 `unc` 版本与升级

**已验证并默认安装 `unc 0.1.61`。** Windows 和 Linux 已核验 88 个 CLI 映射，Windows 上也已通过 UGREENlink 连接真实 NAS 并完成只读查询。其他官方稳定版由项目安装器在本机验证后启用。基准版本和各平台校验值集中在 [版本清单](src/unc-release.js)。

MCP 项目版本独立更新。运行 `npm run verify:unc` 可查看本机 `unc` 的版本并检查 CLI 契约。CLI 契约通过后，仍需用自己的 NAS 验证常用工具和现有令牌权限。

```sh
npm run upgrade:unc
npm run verify:unc
```

`upgrade:unc` 会查找官方最新稳定版，验证下载包、认证命令和业务命令，通过后才更换二进制。安装到自定义目录时，在命令后加 `-- <目录>`。替换会备份上一份二进制，可用 `npm run rollback:unc` 回退。每次升级后重启 Codex，再用 `nas_devices` 和实际业务工具检查设备。[升级详细步骤](docs/deployment.md#升级与回退)

## 可选的无界面网关

需要多设备、写操作审批或 Streamable HTTP 时，运行 `npm start` 或 `docker compose up --build -d`，使用受管理密钥保护的 HTTP API 配置。这里的 MCP 客户端 HTTP 端点默认是 `http://127.0.0.1:3789/mcp`。网关默认仅开放六项只读诊断。写操作和敏感读取需管理员逐项确认，审批只保存在内存。[网关端点与调用示例](docs/deployment.md#无界面网关)

版本 v0.3 起不再提供网页和操作日志。项目采用 [MIT 许可证](LICENSE)，源码和 npm 包仅分发本项目文件。安装时从绿联官方下载 CLI。
