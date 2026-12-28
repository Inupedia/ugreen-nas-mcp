# 测试报告

验证基线已于 2026-12-28 同步至 `@inupedia/ugreen-nas-sdk 0.2.4` 与官方生产发行版 `unc 0.1.117`（最初基线为 2026-11-29 的 `unc 0.1.61`）。

| 验证项 | 环境 | 结果 |
| --- | --- | --- |
| 官方 CLI 安装与发布资产 SHA-256 校验 | macOS arm64、Windows x64、Ubuntu WSL x64 | 通过。项目安装脚本按 `unc 0.1.117` 固定摘要校验并安装官方二进制 |
| CLI 命令契约 | macOS arm64、Windows x64、Ubuntu WSL x64 | 发现 98 个业务叶命令，校验 88 个映射的命令、参数（含 `docker gpu-check --vendor` 与 `search title --limit`）与离线试运行形态 |
| 升级与回退 | Windows x64 | 已验证通过生产目录下载并核验稳定版、下载失败时保留二进制、从旧二进制回退。测试时最新版本等于基准版，未来版本资格记录通过自动化测试验证摘要和契约绑定 |
| 未授权连接检测 | Windows x64 | 通过。空设备档案返回未授权，网关没有将设备标记就绪 |
| MCP Streamable HTTP 与 stdio | Windows x64、Ubuntu WSL x64 | 通过。实测 SDK 初始化、动态工具发现、调用、授权拒绝与 stdio 子进程转接。NAS 成功响应分支使用测试夹具 |
| 权限和审批 | Windows x64、Ubuntu WSL x64 | 通过。覆盖路径穿越与跨根目标、默认只读、跨客户端访问、恶意 Host/Origin、下载来源、审批过期与重放、并发、策略变更、撤销及操作日志端点移除 |
| npm 打包与依赖审计 | Windows x64 | 安装包已生成并完成启动检查。依赖审计未报告已知漏洞 |
| 真实 NAS 直连 | Windows x64 | 通过。使用已安装的 Codex 启动入口，通过 SDK 验证 UGREENlink 登录、设备型号与系统版本、CPU 和内存查询。存储卷查询被 NAS 按令牌范围拒绝，连接验证保持通过 |
| macOS 实机、Docker 运行 | 当前环境 | 尚未执行。三种客户端配置依据上游文档生成，Claude Code 和 DeepSeek Harness 的实际会话仍需验证 |

## 88 项工具行为基线

`node --test test/catalog-behavior.test.js` 通过真实 MCP HTTP 接口验证 88 项工具。逐项检查工具声明、参数校验、未授权设备、目录范围、返回值和调用次数。30 个写入工具及 4 个敏感读取工具还会验证审批前不调用后端，以及批准后只执行一次。搜索结果和标签筛选夹具覆盖目录外结果过滤。

后端结果由本地夹具提供。`npm run verify:unc` 另行调用实际官方二进制，验证 88 条命令映射的参数和离线行为。默认运行路径不再执行这一步。

## 原生 SDK 后端

`node --test test/sdk-backend.test.js` 用记录调用的客户端检查 88 个工具都有 SDK 分发，确认需要确认的变更带有 `confirm: true`，并确认一次超时的删除只调用一次、返回 `outcome_unknown`。凭据轮换、连接复用和拒绝令牌不会改走 unc。真实 NAS 的只读核对见 [sdk-backend.md](sdk-backend.md)。

## 重现本地验证

```sh
npm ci
npm test
npm audit --omit=dev
npm pack --dry-run
```

可选的官方 CLI 契约仍然是 `node scripts/install-unc.js` 和 `npm run verify:unc -- --inventory`。契约验证在临时主目录运行，不读取用户真实 NAS 凭据。

## 在有真实 NAS 时完成联调

1. 清理或准备一个专用 NAS 测试账号和临时共享文件夹。确认账号无法读取同级的私有目录。使用具备访问令牌功能的 UGOS Pro，在绿联页面勾选只读诊断与临时共享目录所需的最小业务权限。
2. 在 Codex 直连配置中填写 NAS 地址与访问令牌，然后重启并用 nas_devices 测试。若使用网关，通过管理 API 添加设备并登录。看到校验通过后，为一个测试客户端签发密钥。客户端环境配置 `UGREEN_MCP_KEY`，然后运行 `node scripts/smoke.js <设备ID>`。若 HTTPS 端点不同，设置 `UGREEN_MCP_PUBLIC_URL`。
3. 用实际客户端配置复核 `nas_devices` 和可用工具。任选已安装的两种传输分别调用。使用 `nas_doctor` 检查固件、套件版本与 `overall_status`。
4. 为临时共享目录单独启用 `nas_file_ls` 和 `nas_file_cat`，验证目录内能访问。直接调用同级目录、路径穿越和回收站路径，确认网关拒绝。若共享目录允许符号链接，在本机 NAS 上核对账号 ACL 对指向共享区外部的链接也能拒绝访问。
5. 使用专用测试设备和短期试验令牌，经网关管理 API 测试写入审批。分别确认批准前、批准后、拒绝和过期的行为，并核对文件实际内容。
6. 需要 Docker / 下载 / 应用中心写入时，用单独的测试对象和权限逐项验证。异步操作使用相应查询工具确认终态。停用测试令牌，重新测试连接应失效，并撤销客户端密钥。
7. 用 Docker 重复安装与授权。执行 `docker compose up --build -d`，通过管理 API 和 MCP 验证，再重启容器并确认卷中数据可持续使用。

记录 NAS 型号、固件、套件版本、访问方式、工具名、时间、预期、实际结果和审计编号。日志和共享截图中不保留令牌、密钥或授权 URL。
