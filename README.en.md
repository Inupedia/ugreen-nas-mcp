# UGREEN NAS MCP

**Connect Codex, Claude Code, and other MCP clients to your UGREEN NAS.** Inspect files, storage, device health, apps, and containers from a conversation.

[Local connection](#local-connection) · [Install with an agent](#install-with-an-agent) · [Gateway and approvals](#gateway-and-approvals) · [Tool catalog](docs/tools.md) · [简体中文](README.md)

<img src="./assets/readme/overview.svg" width="100%" alt="Agents can connect locally over stdio for read-only queries or use the HTTP gateway for client access control and administrator approval.">

> **Verified on hardware.** A DXP4800 passed 13 read-only MCP checks over UGREENlink. The gateway lists 88 tools, with availability determined by NAS firmware, access token, and policy. [Live test coverage](docs/sdk-backend.md#工具覆盖)

## Local connection

Use a local connection to inspect your NAS from your own client. Direct mode serves ordinary read-only tools over `stdio`.

### Install and configure

Requires Node.js 20.18+ and npm.

```sh
git clone https://github.com/Inupedia/ugreen-nas-mcp.git
cd ugreen-nas-mcp
npm ci
```

Register `ugreen-nas` in Codex's `config.toml`. Replace the absolute path to `src/main.js`, NAS address, and access token.

```toml
[mcp_servers.ugreen-nas]
command = "node"
args = ["/absolute/path/to/ugreen-nas-mcp/src/main.js", "direct"]

[mcp_servers.ugreen-nas.env]
UNC_NAS_URL = "https://ug.link/my-nas"
UNC_NAS_TOKEN = "YOUR_UGREEN_ACCESS_TOKEN"
```

Use a full UGREENlink URL, a LAN HTTPS address such as `https://192.168.1.10:9443`, or your custom domain. Create a token in **Profile → Local Account → Access and Authorization → Access Token**. [UGREEN access token guide](https://support.ugnas.com/knowledgecenter/detail/article/zh-CN/954)

### Make your first query

Restart the MCP connection. Call `nas_devices`, then pass the returned device ID to `nas_ctl_os_identity` to read the model and OS version.

NAS account permissions determine which directories can be read. Set `UGREEN_NAS_ROOTS` to narrow the paths available over MCP. [Other clients and directory settings](docs/clients.md)

### Install with an agent

<details>
<summary>Show the setup prompt</summary>

```text
Set up UGREEN NAS MCP for this client.
Repository: https://github.com/Inupedia/ugreen-nas-mcp
Read README and docs/clients.md, clone the repository, and run npm ci.
Keep the existing client settings. Register ugreen-nas as a stdio server with
node, the absolute path to src/main.js, and the direct argument.
Show me where to set UNC_NAS_URL and UNC_NAS_TOKEN. I'll enter them locally.
Once connected, call nas_devices and use the returned device ID with
nas_ctl_os_identity. Report the verification results.
```

</details>

## Gateway and approvals

Use the shared gateway to connect multiple NAS devices, grant access per client, or approve writes.

Run `npm start` or `docker compose up --build -d`. The gateway serves Streamable HTTP locally at `http://127.0.0.1:3789/mcp` by default.

1. **An administrator grants access.** Register devices, set directory and tool permissions, and issue each client its own key through the admin API.
2. **The client submits a request.** A write or sensitive read that requires approval returns an `approvalId`.
3. **An administrator approves it.** The gateway executes the request, and the client retrieves the result with `nas_request_status`.

[Deployment and approval settings](docs/deployment.md#无界面网关)

[Tools and permissions](docs/tools.md) · [Test report](docs/testing.md) · [Security reporting](SECURITY.md) · [MIT License](LICENSE)
