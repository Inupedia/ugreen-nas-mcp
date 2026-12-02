# UGREEN NAS MCP

Use Codex, Claude Code, DeepSeek Harness, and other agents to inspect files, system status, and apps on a UGOS Pro NAS. The default server uses the native SDK and does not require UGREEN’s official `unc` CLI. Direct mode is read-only. The NAS checks permissions against the access token and account.

[Install with an agent](#install-with-an-agent) · [Manual setup](#local-direct-connection) · [简体中文](README.md) · [Tool catalog](docs/tools.md)

<img src="./assets/readme/overview.svg" width="100%" alt="A local agent calls ugreen-nas-mcp over stdio. The server uses the native SDK over HTTPS and exposes 88 MCP tools.">

Live UGREENlink queries on Windows retrieved the device model, system version, and usage metrics. All 88 CLI mappings passed contract checks on Windows and Linux. [Test report](docs/testing.md)

## Install with an agent

Paste this prompt into an agent that can configure a local stdio MCP server, such as Codex, Claude Code, DeepSeek Harness (DSH), or WorkBuddy. Name the target client if it differs from the agent you are using.

```text
Install UGREEN NAS MCP for my current client on this computer.
Use https://github.com/Inupedia/ugreen-nas-mcp.

1. Read the README, docs/clients.md, and docs/sdk-backend.md. Check Node.js and npm.
   Run npm ci. The default backend is @inupedia/ugreen-nas-sdk. Do not install official unc.
2. Register a stdio MCP server named ugreen-nas. Use absolute local paths
   to node and src/main.js, with the direct argument. Preserve other entries.
3. Show me where to set UNC_NAS_URL and UNC_NAS_TOKEN. Example addresses
   are https://192.168.1.10:9443 and https://ug.link/my-nas.
   I will enter the actual address and access token locally.
4. Verify startup. After I fill in the variables, call nas_devices and
   nas_ctl_os_identity. Report startup and live connection results separately.
```

## Local direct connection

You need Node.js 20.18+ and npm. Install dependencies from the cloned repository. Official `unc` is not part of the default install.

```sh
npm ci
```

### Choosing `UNC_NAS_URL`

Use the NAS **HTTPS address** reachable from the computer running your agent. Replace the samples with your device’s address. Include the HTTPS port for a LAN IP or when a custom domain uses a nondefault port.

| Connection | Example |
| --- | --- |
| LAN IP | `https://192.168.1.10:9443` |
| UGREENlink short URL | `https://ug.link/my-nas` |
| UGREENlink relay hostname | `https://my-nas.cn9.ug.link` |
| Custom domain or DDNS | `https://nas.example.net` or `https://nas.example.net:9443` |

Find your UGREENlink ID under **Control Panel → Device Connection → Remote Access**. Keep the `/<your-id>` segment for the short URL. Create `UNC_NAS_TOKEN` under **Profile → Local Account → Access and Authorization → Access Token**. [UGREEN remote access guide](https://support.ugnas.com/knowledgecenter/detail/article/zh-CN/86) · [Access token guide](https://support.ugnas.com/knowledgecenter/detail/article/zh-CN/954)

### Configure the MCP client

The example below uses Codex’s `config.toml`. Fill in the local path, actual NAS address, and access token. After installing the npm package, `ugreen-nas-mcp direct` is also available. [Claude Code, DSH, and other clients](docs/clients.md)

```toml
[mcp_servers.ugreen-nas]
command = "node"
args = ["C:/Projects/ugreen-nas-mcp/src/main.js", "direct"]

[mcp_servers.ugreen-nas.env]
UNC_NAS_URL = "https://192.168.1.10:9443"
UNC_NAS_TOKEN = "REPLACE_WITH_YOUR_UGREEN_ACCESS_TOKEN"
```

Restart the client. Call `nas_devices`, then use the returned device ID with `nas_ctl_os_identity`. File queries follow NAS account permissions by default, with an optional local path allowlist.

## SDK by default

The default backend is `@inupedia/ugreen-nas-sdk`, called in-process. Official `unc` runs only when `UGREEN_MCP_BACKEND=unc` is set. A timed-out write returns `outcome_unknown` and is not replayed through `unc`.

```sh
node scripts/install-unc.js
npm run verify:unc
UGREEN_MCP_BACKEND=unc node src/main.js direct
```

The qualified baseline remains `unc 0.1.61`. Upgrade and rollback steps are in [Deployment](docs/deployment.md#可选的官方-unc).

## Optional headless gateway

For multiple devices, write approvals, or Streamable HTTP, run `npm start` or `docker compose up --build -d`. The default MCP endpoint is `http://127.0.0.1:3789/mcp`. The protected admin API manages configuration and explicit approval for writes and sensitive reads. [Gateway API and examples](docs/deployment.md#无界面网关)

[MIT License](LICENSE) · [Security reporting](SECURITY.md)
