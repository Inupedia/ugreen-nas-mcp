# 安装、部署和升级

## 默认安装

需要 Node.js 20.18+ 和 npm。默认后端是 npm 上的 `@inupedia/ugreen-nas-sdk`，安装和启动都不需要官方 `unc`。

```sh
npm install -g @inupedia/ugreen-nas-mcp
ugreen-nas-mcp --version
```

后端选择、凭据和已知差异见 [原生 SDK 后端](sdk-backend.md)。

## 可选的官方 unc

只有显式设置 `UGREEN_MCP_BACKEND=unc` 时才会启动官方 CLI。需要 Node.js、npm、系统 `tar`，以及下面的安装器。失败的写入不会自动改走另一个后端。

```sh
node scripts/install-unc.js
npm run verify:unc
```

安装默认使用项目的兼容性基准版。安装目录默认是 `~/.local/bin`，包括 Windows 上的 `unc.exe`。如需单独的目录，执行 `node scripts/install-unc.js <目录>`，并在运行 MCP 的环境中将 `UGREEN_MCP_UNC_BIN` 指向该目录中的可执行文件。未设变量时，unc 后端依次查找默认位置与 PATH。

### 升级与回退

```sh
# 基于绿联官方发布目录升级到最新稳定版
npm run upgrade:unc -- <目录>

# 指定官方版本进行安装或替换
node scripts/install-unc.js <目录> --version X.Y.Z --replace

# 用上一份通过验证的二进制回退
npm run rollback:unc -- <目录>
```

使用默认目录时可省略 `-- <目录>`。Windows 上如果二进制正被占用，先关闭正在调用它的会话或停止网关，再重试。版本来源、基准版本与基准 SHA-256 集中在 [unc-release.js](../src/unc-release.js)。

1. 查询绿联官方发布元数据，选定稳定版本及当前平台的包。
2. 从绿联 CDN 下载压缩包和校验清单，核对 SHA-256。基准版同时核对项目固定的摘要。
3. 在无 NAS 凭据的临时目录运行契约检查。核验失败时，继续保留当前二进制。
4. 保存兼容记录与上一份二进制，再替换本机的可执行文件。
5. 重启客户端，调用 `nas_devices` 和一两个常用只读工具。

需要官方 CLI 的容器使用 `docker build --target with-unc`。默认 `docker compose up --build -d` 构建的镜像不包含 `unc`。数据卷负责持久化授权与客户端配置。

[绿联官方发布目录](https://api.ugnas.com/api/system/v1/sa/unc/releases/latest)

### 更新 MCP 包

从源码使用时更新到目标项目版本，然后运行 `npm ci`。从 npm 安装包使用时，用 `npm install -g @inupedia/ugreen-nas-mcp@<版本>` 替换当前版本。Windows 私有前缀安装继续用 `npm install --prefix <原安装目录> @inupedia/ugreen-nas-mcp@<版本>`，保留 Codex 中已有的命令和环境变量。需要回退 MCP 包时，用同样的方法安装上一份包。

MCP 包更新了命令契约时，非基准版 CLI 需要按上面的步骤重新核验。项目 CI 定期在 Windows、Linux 和 macOS 检查官方最新稳定版，发现契约漂移时由维护者修改映射和测试，再更新基准。CI 不会替用户升级本机安装。

## Codex 直连

设 `UNC_NAS_URL` 为带端口的局域网 HTTPS 地址、设备 DDNS 地址或完整的 `https://ug.link/<ID>`。设 `UNC_NAS_TOKEN` 为在绿联云「个人中心 → 本地账号 → 访问与授权 → 访问令牌」创建的访问令牌。按需选择权限，保存后从新进程启动客户端。SDK 直接接受上述地址，并在使用 UGREENlink 短链接时自行解析中继。 [绿联访问令牌指南](https://support.ugnas.com/knowledgecenter/detail/article/zh-CN/954)

原生直连的令牌只保留在进程内存中。默认按 NAS 账号权限读目录。需要更窄范围时，设置 `UGREEN_NAS_ROOTS` 为 NAS 绝对路径数组的 JSON 文本。

## 无界面网关

```sh
ugreen-nas-mcp serve
```

默认监听 `127.0.0.1:3789`。管理员使用 JSON API 和请求头 `X-Admin-Key`，客户端使用 `/mcp` 和单独签发的 Bearer 密钥。直连模式只需 NAS 令牌，无需网关密钥。

在另一个终端执行以下命令。登录前通过本机环境设置 `UGREEN_NAS_URL`（或 `UGREEN_NAS_UGLINK_ID`）和 `UGREEN_NAS_TOKEN`。

```sh
printf '%s\n' '{"id":"home","label":"Home NAS"}' | ugreen-nas-mcp admin device save
ugreen-nas-mcp admin device login home
ugreen-nas-mcp admin client add Codex home
ugreen-nas-mcp admin config codex http
ugreen-nas-mcp admin approvals
```

对其他 NAS 使用不同设备 ID 逐台登记。将签发时返回的 `key` 保存到对应 MCP 客户端的 `UGREEN_MCP_KEY`。为客户端进一步缩小工具范围时，使用 `admin client add-json`，通过标准输入提供 `{"label":"Monitor","devices":["home"],"tools":["nas_taskmgr_overview"]}`。实际权限取设备策略与客户端工具列表的交集。省略客户端工具列表时沿用设备策略。使用 `admin client revoke <ID>` 撤销旧密钥。

局域网自签名证书可用 `UGREEN_NAS_TLS_MODE=tofu`（默认 `strict`）。网关登录 API 对应字段为 `"tlsMode":"tofu"`。首次连接应在可信网络完成。证书变化后，核对新证书再更新或移除相应设备目录的 `tls-pins.json`，直连使用数据目录下的 `direct-tls-pins.json`。网关原生 SDK 将保存的令牌放在权限受限的数据目录，Windows 由部署者管理目录 ACL。

| 方法和路径 | 用途 |
| --- | --- |
| `GET /api/state` | 读取设备、客户端、工具目录和基准版本 |
| `GET /api/health` | 查看当前后端。SDK 返回 `backend: sdk` 和 SDK 版本；unc 后端返回 CLI 版本及兼容状态 |
| `POST /api/devices` | 保存设备策略。最小请求为 `{"id":"nas","label":"绿联 NAS"}` |
| `POST /api/devices/<ID>/login` | 用 JSON `{"host":"https://…","token":"…"}`（可选 `"tlsMode"`、`"language"`）授权并联网校验 |
| `POST /api/devices/<ID>/check` | 请求体 `{}`，校验保存的令牌 |
| `POST /api/devices/<ID>/logout` | 请求体 `{}`，清除该设备的本机授权 |
| `DELETE /api/devices/<ID>` | 移除设备、授权和客户端关联 |
| `POST /api/clients` | 用 `{"label":"Codex","devices":["nas"]}` 签发密钥，结果仅返回一次 |
| `DELETE /api/clients/<ID>` | 撤销客户端 |
| `GET /api/approvals` | 查看待审批操作和参数预览 |
| `POST /api/approvals/<ID>` | 用 `{"approved":true}` 批准并执行，或用 `false` 拒绝 |
| `POST /api/config` | 用 `{"client":"codex","transport":"http"}` 生成客户端配置 |

PowerShell 读取设备和工具策略示例。管理密钥仅在当前命令内使用。

```powershell
$headers = @{ 'X-Admin-Key' = (node src/main.js admin-key).Trim() }
Invoke-RestMethod 'http://127.0.0.1:3789/api/state' -Headers $headers
```

批准操作与设备策略版本、客户端和参数绑定，超过五分钟失效，重复批准被拒绝。审批仅在内存中保存，服务重启后须重新申请。网关最多保留 256 条待审批或执行中的申请。已结束的申请最多保留最近 256 条，保留期最长 30 分钟。

批准时如果执行槽已满，管理 API 返回 HTTP 429，申请保持待审批，可在有效期内再次批准。写入命令启动后超时会进入 `unknown` 状态，`nas_request_status` 返回 `outcome_unknown`。先核对 NAS 上的实际结果，再决定是否重新申请。

| 环境变量 | 用途 |
| --- | --- |
| `UGREEN_MCP_BACKEND` | `sdk`（默认）或 `unc`。只有 `unc` 会启动官方 CLI。写入失败不会自动切换后端 |
| `UGREEN_MCP_UNC_BIN` | 仅 unc 后端：指定官方 CLI 绝对路径 |
| `UGREEN_NAS_LANG` / `UNC_LANG` | 可选 `zh-CN` 或 `en-US`（支持 `zh`、`en` 等常见别名），控制发往 NAS 的 `Accept-Language` |
| `UGREEN_MCP_DATA_DIR` | Windows 默认 `%LOCALAPPDATA%\ugreen-nas-mcp`。其他系统默认使用 `XDG_STATE_HOME` 或 `~/.local/state` 下的 `ugreen-nas-mcp` |
| `UGREEN_MCP_BIND` / `UGREEN_MCP_PORT` | 默认 `127.0.0.1` / `3789` |
| `UGREEN_MCP_PUBLIC_URL` | 远程 HTTPS `/mcp` 地址。默认本机 HTTP |
| `UGREEN_MCP_DISABLE_ADMIN` | `1` 关闭管理 API |
| `UGREEN_MCP_ADMIN_KEY` | 管理命令使用的密钥。省略时读取本机数据目录中的 `admin.key` |
| `UGREEN_MCP_KEY` | 访问网关的客户端密钥 |

远程 MCP 只在 HTTPS 反向代理上转发精确路径 `/mcp`，保留 `Host` 与 `Authorization`。管理 API 只走本机或受信任的管理网络。生产使用专用系统账号和受限的数据目录，Windows 自定义路径应核对 NTFS ACL。网关路径策略使用规范绝对路径、目录白名单和 NAS ACL，避免给代理开放能力过宽的账号。下载管理的出口和重定向由 NAS 下载服务处理，网关要求使用已批准的 HTTPS 来源。完整工具约束见 [工具与权限](tools.md)。
