# UGREEN NAS MCP

<p align="center">
  <img src="./assets/readme/overview.svg" width="100%" alt="UGREEN NAS MCP supports two routes: local stdio for read-only queries, and a shared HTTP gateway for per-client access and administrator approval.">
</p>

<p align="center">
  <strong>Query your UGREEN NAS from Codex, Claude Code, or another MCP client.</strong><br>
  Check storage, find a file, inspect system load, or see which Docker containers are running.
</p>

<p align="center">
  <a href="#local-connection"><strong>Quick start</strong></a> ·
  <a href="#install-with-an-agent">Install with an agent</a> ·
  <a href="#tool-catalog">Tool catalog</a> ·
  <a href="#gateway-and-approvals">Gateway and approvals</a> ·
  <a href="README.md">简体中文</a>
</p>

> **Tested on a DXP4800.** Verified on UGOS Pro 1.22.2.0002 over UGREENlink across 13 read-only MCP checks with the in-process SDK `0.2.4` and optional official `unc 0.1.117` fallback. [Live test coverage](docs/sdk-backend.md#工具覆盖)

Once connected, try asking: “Show me the storage pools and volumes on this NAS, then list its running Docker containers.”

## Local connection

Start with local `stdio` for personal use. The MCP package includes the default [SDK backend](docs/sdk-backend.md) and serves ordinary read-only queries.

### Install and configure

Requires Node.js 20.18+ and npm.

```sh
npm install -g @inupedia/ugreen-nas-mcp
```

Register `ugreen-nas` in Codex's `config.toml`. Enter the NAS address and UGREEN access token locally. Use the absolute executable path if the client cannot find the command on its PATH.

```toml
[mcp_servers.ugreen-nas]
command = "ugreen-nas-mcp"
args = ["direct"]

[mcp_servers.ugreen-nas.env]
UGREEN_NAS_URL = "https://ug.link/my-nas"
UGREEN_NAS_TOKEN = "YOUR_UGREEN_ACCESS_TOKEN"
```

Use a full UGREENlink URL, a LAN HTTPS address such as `https://192.168.1.10:9443`, or a custom domain. Create a token under **Profile → Local Account → Access and Authorization → Access Token**. [UGREEN access token guide](https://support.ugnas.com/knowledgecenter/detail/article/zh-CN/954)

### Make your first query

1. Restart the client's MCP connection and call `nas_devices` to get the device ID and connection status.
2. Pass the returned ID as `device` to `nas_ctl_os_identity` to read the model and OS version.

NAS account permissions determine which directories the client can read. Set `UGREEN_NAS_ROOTS` to narrow that scope, or `UGREEN_NAS_LANG` (`en-US` / `zh-CN`) to choose the NAS response language. [Client setup and directory settings](docs/clients.md)

### Install with an agent

<details>
<summary><strong>Show the setup prompt</strong></summary>

```text
Set up UGREEN NAS MCP for this client.
Repository: https://github.com/Inupedia/ugreen-nas-mcp
Read README.en.md and docs/clients.md, then run npm install -g @inupedia/ugreen-nas-mcp.
Keep the existing client settings. Register ugreen-nas as a stdio server with
ugreen-nas-mcp direct.
Show me where to set UGREEN_NAS_URL and UGREEN_NAS_TOKEN. I'll enter them locally.
Once connected, call nas_devices and use the returned device ID with
nas_ctl_os_identity. Report the verification results.
```

</details>

## Tool catalog

<p align="center">
  <a href="docs/tools.md"><img src="./assets/readme/tools.svg" width="100%" alt="The gateway lists 88 NAS tools across files, Docker, system settings, monitoring, apps, downloads, storage, networking, search, and diagnostics."></a>
</p>

These are examples of ordinary read-only queries. Availability depends on NAS firmware, token permissions, and access policy.

- **[Files](docs/tools.md#文件管理)**　`nas_file_ls` lists directory entries and `nas_file_stat` shows file metadata.
- **[Docker](docs/tools.md#docker)**　`nas_docker_ps` lists containers and `nas_docker_stats` reports resource usage.
- **[System settings](docs/tools.md#控制面板)**　`nas_ctl_os_identity` reads device and OS information and `nas_ctl_hardware_fan` reports fan status.
- **[Monitoring](docs/tools.md#任务管理器)**　`nas_taskmgr_overview` summarizes system load and `nas_taskmgr_cpu` shows CPU usage.
- **[Apps](docs/tools.md#应用中心)**　`nas_app_ls` lists apps and `nas_app_status` checks app status.
- **[Downloads](docs/tools.md#下载中心)**　`nas_download_ls` lists download tasks and `nas_download_status` checks task status.
- **[Storage](docs/tools.md#存储管理)**　`nas_storage_pool_ls` lists storage pools and `nas_storage_volume_ls` lists volumes.
- **[Network](docs/tools.md#网络)**　`nas_network_iface_ls` lists network interfaces.
- **[File search](docs/tools.md#文件搜索)**　`nas_search_title` searches a specified directory by title.
- **[Diagnostics](docs/tools.md#连接与诊断)**　`nas_doctor` checks the connection, OpenCLI gateway token status, and a subset of device capabilities.

Use `nas_devices` for device discovery. The gateway also exposes `nas_request_status` so the requesting client can check its approval result. [Full tool catalog, defaults, and constraints](docs/tools.md)

## Gateway and approvals

Use the shared gateway to connect multiple NAS devices, grant access per client, and require administrator approval for writes and sensitive reads.

```sh
ugreen-nas-mcp serve
```

The gateway serves Streamable HTTP at `http://127.0.0.1:3789/mcp` by default. Run `ugreen-nas-mcp admin --help` to see the administration commands.

1. **Grant access.** An administrator registers devices, sets directory and tool permissions, and issues each client its own key.
2. **Request approval.** For an authorized operation that requires approval, such as reading container logs or restarting a container, the gateway returns an `approvalId`.
3. **Approve and check the result.** The gateway executes the operation after administrator approval. The requesting client checks the result with `nas_request_status`.

**[Gateway deployment and approval settings](docs/deployment.md#无界面网关)**

---

<p align="center">
  <a href="https://www.npmjs.com/package/@inupedia/ugreen-nas-mcp">npm</a> ·
  <a href="CHANGELOG.md">Changelog</a> ·
  <a href="docs/testing.md">Test report</a> ·
  <a href="SECURITY.md">Security reporting</a> ·
  <a href="LICENSE">MIT License</a>
</p>
