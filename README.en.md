# UGREEN NAS MCP

Connect Codex, Claude Code, DeepSeek Harness, and other MCP clients to a UGREEN UGOS Pro NAS to inspect files, device health, storage, and apps. The default backend is the project's in-process TypeScript SDK, installed with the server's npm dependencies. UGREEN's official `unc` remains available as a selectable compatibility backend.

[Quick start](#quick-start) · [SDK vs. unc results](#why-the-sdk-is-the-default) · [Tool catalog](docs/tools.md) · [简体中文](README.md)

<img src="./assets/readme/overview.svg" width="100%" alt="An MCP client connects over stdio or HTTP. The server reaches UGOS Pro through the default in-process SDK or optional official unc.">

The SDK backend passed **13 live read-only MCP checks** over UGREENlink on a DXP4800. All **88 catalog tools** have SDK dispatch coverage. Availability varies by device, firmware, access token, and policy. [Verified tools and compatibility differences](docs/sdk-backend.md)

## Why the SDK is the default

MCP clients often query device health, storage, and files in quick succession. The SDK calls the NAS inside the server process and reuses its client and connections per device. The official `unc` backend starts a CLI process and parses its JSON output for each call. That fixed cost matters most for short requests. The SDK ships with the npm dependencies. The official CLI requires a separate, verified binary.

### Measurements on the same NAS

DXP4800 running UGOS Pro 1.22.1.0022, accessed over UGREENlink from macOS arm64. The comparison uses in-process SDK 0.2.2 and official `unc` 0.1.61 with one process per call. Client-side timings include `unc` process startup and exclude the MCP transport.

| Measurement | In-process SDK | Official `unc` |
| --- | ---: | ---: |
| One warm identity request | about **74 ms** | about 292 ms |
| 100 sequential identity requests | **7.64 s**, 100/100 succeeded | 29.09 s, 100/100 succeeded |
| Sequential request p95 | about **88 ms** | about 315 ms |
| 256 MiB upload throughput / peak RSS | 5.10 MiB/s / 131 MiB | **5.57 MiB/s / 21 MiB** |
| 256 MiB download throughput / peak RSS | 7.24 MiB/s / 161 MiB | **8.10 MiB/s / 27 MiB** |
| Two minutes of low-rate reads | 112/112 succeeded | 93/93 succeeded |

The SDK took about one quarter of the CLI's time for sequential requests. The standalone SDK and CLI file transfers passed byte-count and SHA-256 checks. `unc` had higher throughput and lower peak process memory on this file sample. Both concurrency-four runs had errors, and neither backend completed a request in the repeat. A dependable concurrency ranking and long-term stability measurement remain open. LAN performance and results on other models or firmware require separate verification. [Method and results summary](https://github.com/Inupedia/ugreen-nas-cli/blob/74a17c5/docs/reports/p1-validation.md)

### Which backend to use

| Use case | Backend |
| --- | --- |
| Frequent health, file, storage, and app queries | **Default SDK**. Reuses device connections and runs without a separate CLI binary |
| Workflows that depend on official CLI output, firmware-specific behavior, or large transfers | **Official `unc` compatibility mode**. Select it explicitly and verify the behavior on the target NAS |
| Write approval, directory isolation, and NAS permissions | **Both backends** follow the same MCP policies. Each operation stays on the selected backend, including when a write times out |

## Quick start

Install Node.js 20.18+ and npm, then clone the repository and install its dependencies.

```sh
git clone https://github.com/Inupedia/ugreen-nas-mcp.git
cd ugreen-nas-mcp
npm ci
```

Register `ugreen-nas` in Codex's `config.toml`. Use the absolute path to your local `src/main.js` and supply your NAS HTTPS address and access token.

```toml
[mcp_servers.ugreen-nas]
command = "node"
args = ["/absolute/path/to/ugreen-nas-mcp/src/main.js", "direct"]

[mcp_servers.ugreen-nas.env]
UGREEN_MCP_BACKEND = "sdk"
UNC_NAS_URL = "https://ug.link/my-nas"
UNC_NAS_TOKEN = "YOUR_UGREEN_ACCESS_TOKEN"
```

1. Use the full UGREENlink URL, a LAN HTTPS address such as `https://192.168.1.10:9443`, or your custom domain. Create a token under **Profile → Local Account → Access and Authorization → Access Token**. [UGREEN access token guide](https://support.ugnas.com/knowledgecenter/detail/article/zh-CN/954)
2. Restart the MCP connection. Run `nas_devices`, then pass the returned device ID to `nas_ctl_os_identity`.
3. Direct mode exposes ordinary read-only tools. NAS account permissions govern directory access, and `UGREEN_NAS_ROOTS` can narrow it further. [Other clients and directory settings](docs/clients.md)

### Install with an agent

```text
Set up UGREEN NAS MCP for this client from https://github.com/Inupedia/ugreen-nas-mcp.
Read README and docs/clients.md, then run npm ci. Preserve the existing client
settings. Register ugreen-nas as a stdio server with node, the absolute path to
src/main.js, and the direct argument. Set UGREEN_MCP_BACKEND=sdk.
Show me where to set UNC_NAS_URL and UNC_NAS_TOKEN. I'll enter them locally.
After the connection starts, call nas_devices and use the returned device ID
with nas_ctl_os_identity. Report the verification results.
```

## Choose how to run it

| Use case | Entry point and access |
| --- | --- |
| Inspect NAS health, files, and apps from a local client | `direct` serves ordinary read-only tools over stdio |
| Multiple devices, multiple clients, or write approvals | `npm start` or `docker compose up --build -d` serves Streamable HTTP at `http://127.0.0.1:3789/mcp` by default. An administrator approves writes and sensitive reads |

Both modes default to [`@inupedia/ugreen-nas-sdk`](https://github.com/Inupedia/ugreen-nas-cli/tree/main/packages/sdk). To use the official CLI, [install and verify `unc`](docs/deployment.md#可选的官方-unc), set `UGREEN_MCP_BACKEND=unc`, and restart the connection. Both backends use UGREEN access tokens. Failed calls stay on the selected backend.

If you've built the companion [UGREEN NAS CLI](https://github.com/Inupedia/ugreen-nas-cli) from source, you can also launch this server with `ugreen-nas mcp direct`. Set `UGREEN_NAS_MCP_ENTRY` to the absolute path of this repository’s `src/main.js` and use the NAS environment variables above. [Client configuration](docs/clients.md) · [Gateway deployment](docs/deployment.md#无界面网关)

[Test report](docs/testing.md) · [Security reporting](SECURITY.md) · [MIT License](LICENSE)
