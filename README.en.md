# UGREEN NAS MCP

Connect UGOS Pro devices to Codex, DeepSeek Harness, Claude Code, and other MCP clients through UGREEN's official `unc` CLI.

[简体中文](README.md) · [Deployment and upgrades](docs/deployment.md) · [Client setup](docs/clients.md) · [Tools and grants](docs/tools.md) · [Test report](docs/testing.md)

## Install with an agent

Paste the prompt below into Codex, Claude Code, DeepSeek Harness (DSH), WorkBuddy, or another agent that can work on your computer and configure a local stdio MCP server. Replace “current client” with the target client's name if it differs from the agent you are using.

```text
Install and configure UGREEN NAS MCP for my current client on this computer.
Use https://github.com/Inupedia/ugreen-nas-mcp

1. Read the repository README and docs/clients.md. Check the local prerequisites, then run npm ci, node scripts/install-unc.js, and npm run verify:unc. If the existing unc is incompatible, use a separate installation directory and set UGREEN_MCP_UNC_BIN.
2. Add or update a stdio MCP server named ugreen-nas using the current client's configuration format. Use absolute local paths to node and src/main.js and pass the direct argument. Preserve the other MCP entries.
3. Show me where to set UNC_NAS_URL and UNC_NAS_TOKEN locally. UNC_NAS_URL is the NAS HTTPS address, for example https://192.168.1.10:9443 or https://ug.link/my-nas. I will enter my UGREEN access token in the local configuration.
4. Verify that the MCP server starts. After I enter the token, call nas_devices to check the NAS connection and nas_ctl_os_identity to test a read-only query. Report installation and connection results separately, including any blocker.
```

## Local direct connection

Install Node.js 20.18 or newer, npm, and `tar`. The installer downloads the official UGREEN archive, checks SHA-256, and verifies the CLI contract in an isolated profile.

```sh
npm ci
node scripts/install-unc.js
npm pack
```

Register `node <absolute-path-to-this-repo>/src/main.js direct` as a stdio MCP server, or use `ugreen-nas-mcp direct` after installing the npm package. Set `UNC_NAS_URL` and `UNC_NAS_TOKEN` in that MCP server's environment.

### Choosing `UNC_NAS_URL`

`UNC_NAS_URL` is the **HTTPS address your computer uses to reach the NAS**. Pick the connection type you actually use and replace the sample values.

| Connection | Example | Where to find it |
| --- | --- | --- |
| LAN IP | `https://192.168.1.10:9443` | Open your NAS HTTPS sign-in page and use its IP and HTTPS port. Use this option when Codex and the NAS are on the same network |
| UGREENlink short URL | `https://ug.link/my-nas` | Find the UGREENlink ID under Control Panel → Device Connection → Remote Access and replace `my-nas` |
| UGREENlink relay hostname | `https://my-nas.cn9.ug.link` | Use the full HTTPS hostname if you already know the assigned relay address |
| Custom domain or DDNS | `https://nas.example.net` or `https://nas.example.net:9443` | Use the HTTPS name for your NAS. Include the port if it uses a nondefault HTTPS port |

For a LAN IP or domain, enter the HTTPS address and port. Keep `/<your-id>` when using the `ug.link` short URL. Set `UNC_NAS_TOKEN` to the access token created in UGREEN.

[UGREEN remote access guide](https://support.ugnas.com/knowledgecenter/detail/article/zh-CN/86) · [UGREEN access token guide](https://support.ugnas.com/knowledgecenter/detail/article/zh-CN/954)

The following `config.toml` example registers the server in Codex.

```toml
[mcp_servers.ugreen-nas]
command = "node"
args = ["C:/Projects/ugreen-nas-mcp/src/main.js", "direct"]

[mcp_servers.ugreen-nas.env]
UNC_NAS_URL = "https://192.168.1.10:9443"
UNC_NAS_TOKEN = "REPLACE_WITH_YOUR_UGREEN_ACCESS_TOKEN"
```

Restart the client and call `nas_devices` to verify the connection. Direct mode exposes ordinary read-only tools. The NAS validates each call against the access token and account permissions. A local path allowlist is optional.

## Supported `unc` versions and upgrades

**`unc 0.1.61` is the verified baseline and the default installation.** All 88 CLI mappings were checked on Windows and Linux. Live read-only calls over UGREENlink were verified on Windows. The project installer can enable other official stable versions after they pass its local contract check. The baseline version and platform checksums are maintained in the [release manifest](src/unc-release.js).

The MCP project and `unc` have separate release versions. Use `npm run verify:unc` to show the installed CLI version and check its command contract. Then use your NAS and token to verify the operations you rely on.

```sh
npm run upgrade:unc
npm run verify:unc
```

The upgrade resolves the official stable release, verifies its archive and CLI contract, then replaces the target while preserving the previous binary. Pass `-- <directory>` for a custom installation location. Run `npm run rollback:unc` to restore the backup. Restart the MCP client and run a live read-only check after upgrading. [Upgrade procedure](docs/deployment.md#升级与回退)

## Optional headless gateway

For multiple devices, write approvals, or Streamable HTTP, use `npm start` or `docker compose up --build -d` and configure the gateway through its protected admin API. The default MCP client endpoint is `http://127.0.0.1:3789/mcp`. Gateway devices start with six read-only tools. Writes and sensitive reads require explicit approval retained in memory. [Gateway API](docs/deployment.md#无界面网关)

The bundled web pages and operation logs were removed in v0.3. This community project is [MIT-licensed](LICENSE). Official UGREEN CLI assets are fetched from the vendor when installing.
