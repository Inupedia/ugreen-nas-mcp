# Changelog

## 0.5.2 — 2026-12-28

### SDK Backend
- Upgraded `@inupedia/ugreen-nas-sdk` to `^0.2.4`, inheriting narrow-token `ping()` fallback via `GET /ugreen/opencli/v1/status` and `file.read` probing in `capabilities()`
- `nas_doctor` includes OpenCLI `gateway` token status (`gatewayStatus()`, with `access_token_id` redacted) without duplicating `status` when `ping()` falls back on narrow-privilege tokens
- `nas_search_title` uses `client.search.titleStream`, `client.search.results` (sorted by `name` ascending), and `client.search.remove`
- Added `UGREEN_NAS_LANG` / `UNC_LANG` (`zh-CN` or `en-US`, accepting common locale aliases) and optional per-device login `language` to send `Accept-Language` to the NAS, validated eagerly at `direct`, `serve`, and `admin device login` entrypoints
- Hardened `createSdkBackend` client lifecycle: `clientFor()` rejects after `close()`, `login()` maps synchronous `tls_pin_*` initialization errors to `502 tls`, and `logout()` / `close()` tear down in-flight candidate clients

### Official `unc 0.1.117` Compatibility & Catalog
- Updated the official CLI compatibility baseline and 6-platform SHA-256 pins from `unc 0.1.61` to `unc 0.1.117`, including `configuration.js` in `contractFingerprint()`
- Updated `unc` login to pass `--host` / `--uglink-id` and `--token` (replacing `UNC_NAS_URL` and `UNC_NAS_TOKEN` removed in `unc 0.1.117`), isolated `UNC_CONFIG_DIR` per device profile, and persisted per-device language overrides with device-over-env precedence
- Fixed `nas_search_title` passing a schema object instead of the parsed integer to `--limit`
- Added optional `vendor` (`nvidia` default, `amd`, `intel`) to `nas_docker_gpu_check` for `unc 0.1.117` (`--vendor` required) and forwarded uppercase vendor names to `client.docker.gpuCheck()`
- Expanded compatibility and permission error classification for English `unc 0.1.117` diagnostics (`app_not_available`, `version_too_low`, `not_implemented`, `ERR_CODE_PERMISSION_DENIED`) and tightened `scripts/verify-unc.js` `--dry-run` argument checks

### Docs, Tooling & CI
- Redesigned bilingual `README.md` / `README.en.md` and NAS tool overview visuals, refreshed compatibility and live DXP4800 (`UGOS Pro 1.22.2.0002`) verification docs, and added `CHANGELOG.md`
- Expanded GitHub Actions CI across Node 20, 22, and 24 on Linux, macOS, and Windows, and updated `hono` in `package-lock.json` (`0` production audit vulnerabilities)

## 0.5.1 — 2026-12-02

### SDK & Release
- Required `@inupedia/ugreen-nas-sdk@^0.2.3` so `withRpcSignal` propagates MCP tool call cancellation into in-flight OpenCLI requests
- Extended npm Trusted Publishing post-publish visibility polling in `.github/workflows/release.yml`

## 0.5.0 — 2026-12-02

### Gateway & Administration
- Added `ugreen-nas-mcp admin` CLI commands for inspecting gateway state and health, managing device policies and logins, issuing/revoking scoped client keys (`tools` allowlist per client), generating client snippets, and deciding pending approvals
- Added `UGREEN_NAS_URL`, `UGREEN_NAS_UGLINK_ID`, `UGREEN_NAS_TOKEN`, and `UGREEN_NAS_TLS_MODE` (`strict` / `tofu`) support for direct stdio and gateway login while keeping `UNC_NAS_URL` / `UNC_NAS_TOKEN` compatibility
- Normalized `nas_file_tag_file_get` (retaining compatibility with legacy `nas_file_tag_file get`) and configured npm Trusted Publishing

## 0.4.0 — 2026-12-02

### Native SDK Default
- Adopted `@inupedia/ugreen-nas-sdk` as the default in-process NAS backend across all 88 MCP gateway tools, eliminating any runtime dependency on official `unc` for normal installs and default Docker images
- Kept official `unc` as an explicit opt-in backend (`UGREEN_MCP_BACKEND=unc` and `docker build --target with-unc`), never replaying failed or timed-out mutations across backends
- Added behavioral contract tests covering discovery, schema validation, directory scope, approval lifecycle, and response projection across all 88 tools

## 0.3.0 — 2026-11-29

### Initial Release
- Policy-controlled MCP server for UGREEN NAS supporting read-only `direct` stdio and multi-client Streamable HTTP `serve` gateway with administrator approval for writes and sensitive reads
- 88 typed MCP tools across 10 NAS domains, canonical path allowlists, trusted HTTPS download origin checks, SHA-256-verified `unc 0.1.61` installer/rollback scripts, and Docker Compose deployment
