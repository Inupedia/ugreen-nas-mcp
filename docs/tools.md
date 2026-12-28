# MCP 工具与权限

根据服务端工具目录生成。更新映射后，运行 `node scripts/docs-tools.js`，用输出更新本页。

- `nas_devices` 查询当前客户端的设备、就绪状态和允许的工具。
- `nas_request_status` 查询同一个客户端提出的审批及其结果，接收 `approvalId`。
- 下表每个工具都使用网关的单独授权配置和必填的 `device`。只有至少一台已校验设备授权该工具时，它才会出现在工具发现结果中。
- **目录** 表示请求中的所有 NAS 路径会检查白名单，并要求已配置 NAS 账号的实际目录隔离。**来源** 表示要求预配置可信下载来源。
- **审批读取** 用于原始 SMART、容器日志、Compose 日志及扩展属性。**审批写入** 需要人工核对后执行，包括应用、容器、下载、文件和标签变更。
- 绿联访问令牌需另外勾选相应业务能力。完整的本机帮助可用 `unc <命令> --help` 查看。


## 连接与诊断

| MCP 工具 | 官方 CLI 命令 | 类别 | 网关默认 | 约束 |
| --- | --- | --- | --- | --- |
| `nas_doctor` | `unc doctor` | 只读 | 开启 | — |

## 文件管理

| MCP 工具 | 官方 CLI 命令 | 类别 | 网关默认 | 约束 |
| --- | --- | --- | --- | --- |
| `nas_file_ls` | `unc file ls` | 只读 | 关闭 | 目录 |
| `nas_file_ls_root` | `unc file ls-root` | 只读 | 关闭 | 目录 |
| `nas_file_stat` | `unc file stat` | 只读 | 关闭 | 目录 |
| `nas_file_md5sum` | `unc file md5sum` | 只读 | 关闭 | 目录 |
| `nas_file_sha256sum` | `unc file sha256sum` | 只读 | 关闭 | 目录 |
| `nas_file_quota_get` | `unc file quota get` | 只读 | 关闭 | 目录 |
| `nas_file_getfattr` | `unc file getfattr` | 审批读取 | 关闭 | 目录 |
| `nas_file_du` | `unc file du` | 只读 | 关闭 | 目录 |
| `nas_file_find` | `unc file find` | 只读 | 关闭 | 目录 |
| `nas_file_cat` | `unc file cat` | 只读 | 关闭 | 目录 |
| `nas_file_mkdir` | `unc file mkdir` | 审批写入 | 关闭 | 目录 |
| `nas_file_rm` | `unc file rm` | 审批写入 | 关闭 | 目录 |
| `nas_file_touch` | `unc file touch` | 审批写入 | 关闭 | 目录 |
| `nas_file_cp` | `unc file cp` | 审批写入 | 关闭 | 目录 |
| `nas_file_mv` | `unc file mv` | 审批写入 | 关闭 | 目录 |
| `nas_file_tee` | `unc file tee` | 审批写入 | 关闭 | 目录 |
| `nas_file_quota_set` | `unc file quota set` | 审批写入 | 关闭 | 目录 |
| `nas_file_upload` | `unc file upload` | 审批写入 | 关闭 | 目录 |
| `nas_file_tag_list` | `unc file tag list` | 只读 | 关闭 | — |
| `nas_file_tag_get` | `unc file tag get` | 只读 | 关闭 | — |
| `nas_file_tag_add` | `unc file tag add` | 审批写入 | 关闭 | — |
| `nas_file_tag_delete` | `unc file tag delete` | 审批写入 | 关闭 | — |
| `nas_file_tag_file_get` | `unc file tag file get` | 只读 | 关闭 | 目录 |
| `nas_file_tag_filter` | `unc file tag filter` | 只读 | 关闭 | 目录 |
| `nas_file_tag_file_add` | `unc file tag file add` | 审批写入 | 关闭 | 目录 |
| `nas_file_tag_file_delete` | `unc file tag file delete` | 审批写入 | 关闭 | 目录 |

## 文件搜索

| MCP 工具 | 官方 CLI 命令 | 类别 | 网关默认 | 约束 |
| --- | --- | --- | --- | --- |
| `nas_search_title` | `unc search title` | 只读 | 关闭 | 目录 |

## Docker

| MCP 工具 | 官方 CLI 命令 | 类别 | 网关默认 | 约束 |
| --- | --- | --- | --- | --- |
| `nas_docker_stats` | `unc docker stats` | 只读 | 关闭 | — |
| `nas_docker_gpu_check` | `unc docker gpu-check` | 只读 | 关闭 | — |
| `nas_docker_ps` | `unc docker ps` | 只读 | 关闭 | — |
| `nas_docker_images` | `unc docker images` | 只读 | 关闭 | — |
| `nas_docker_compose_ls` | `unc docker compose ls` | 只读 | 关闭 | — |
| `nas_docker_search` | `unc docker search` | 只读 | 关闭 | — |
| `nas_docker_port_check` | `unc docker port-check` | 只读 | 关闭 | — |
| `nas_docker_dir_check` | `unc docker dir-check` | 只读 | 关闭 | 目录 |
| `nas_docker_logs` | `unc docker logs` | 审批读取 | 关闭 | — |
| `nas_docker_compose_logs` | `unc docker compose logs` | 审批读取 | 关闭 | — |
| `nas_docker_pull` | `unc docker pull` | 审批写入 | 关闭 | — |
| `nas_docker_start` | `unc docker start` | 审批写入 | 关闭 | — |
| `nas_docker_stop` | `unc docker stop` | 审批写入 | 关闭 | — |
| `nas_docker_restart` | `unc docker restart` | 审批写入 | 关闭 | — |
| `nas_docker_compose_start` | `unc docker compose start` | 审批写入 | 关闭 | — |
| `nas_docker_compose_stop` | `unc docker compose stop` | 审批写入 | 关闭 | — |
| `nas_docker_compose_restart` | `unc docker compose restart` | 审批写入 | 关闭 | — |
| `nas_docker_compose_delete` | `unc docker compose delete` | 审批写入 | 关闭 | — |

## 下载中心

| MCP 工具 | 官方 CLI 命令 | 类别 | 网关默认 | 约束 |
| --- | --- | --- | --- | --- |
| `nas_download_ls` | `unc download ls` | 只读 | 关闭 | — |
| `nas_download_status` | `unc download status` | 只读 | 关闭 | — |
| `nas_download_pause` | `unc download pause` | 审批写入 | 关闭 | — |
| `nas_download_resume` | `unc download resume` | 审批写入 | 关闭 | — |
| `nas_download_retry` | `unc download retry` | 审批写入 | 关闭 | — |
| `nas_download_rm` | `unc download rm` | 审批写入 | 关闭 | — |
| `nas_download_create` | `unc download create` | 审批写入 | 关闭 | 目录、来源 |

## 应用中心

| MCP 工具 | 官方 CLI 命令 | 类别 | 网关默认 | 约束 |
| --- | --- | --- | --- | --- |
| `nas_app_ls` | `unc app ls` | 只读 | 关闭 | — |
| `nas_app_search` | `unc app search` | 只读 | 关闭 | — |
| `nas_app_get` | `unc app get` | 只读 | 关闭 | — |
| `nas_app_status` | `unc app status` | 只读 | 关闭 | — |
| `nas_app_start` | `unc app start` | 审批写入 | 关闭 | — |
| `nas_app_stop` | `unc app stop` | 审批写入 | 关闭 | — |
| `nas_app_update` | `unc app update` | 审批写入 | 关闭 | — |
| `nas_app_uninstall` | `unc app uninstall` | 审批写入 | 关闭 | — |
| `nas_app_install` | `unc app install` | 审批写入 | 关闭 | — |

## 控制面板

| MCP 工具 | 官方 CLI 命令 | 类别 | 网关默认 | 约束 |
| --- | --- | --- | --- | --- |
| `nas_ctl_user_ls` | `unc ctl user ls` | 只读 | 关闭 | — |
| `nas_ctl_group_ls` | `unc ctl group ls` | 只读 | 关闭 | — |
| `nas_ctl_os_identity` | `unc ctl os identity` | 只读 | 开启 | — |
| `nas_ctl_os_update_status` | `unc ctl os update-status` | 只读 | 关闭 | — |
| `nas_ctl_hardware_fan` | `unc ctl hardware fan` | 只读 | 关闭 | — |
| `nas_ctl_hardware_beep` | `unc ctl hardware beep` | 只读 | 关闭 | — |
| `nas_ctl_hardware_cpu` | `unc ctl hardware cpu` | 只读 | 关闭 | — |
| `nas_ctl_hardware_led` | `unc ctl hardware led` | 只读 | 关闭 | — |
| `nas_ctl_hardware_zram` | `unc ctl hardware zram` | 只读 | 关闭 | — |
| `nas_ctl_hardware_power` | `unc ctl hardware power` | 只读 | 关闭 | — |
| `nas_ctl_hardware_ups` | `unc ctl hardware ups` | 只读 | 关闭 | — |

## 网络

| MCP 工具 | 官方 CLI 命令 | 类别 | 网关默认 | 约束 |
| --- | --- | --- | --- | --- |
| `nas_network_general` | `unc network general` | 只读 | 关闭 | — |
| `nas_network_iface_ls` | `unc network iface ls` | 只读 | 关闭 | — |

## 存储管理

| MCP 工具 | 官方 CLI 命令 | 类别 | 网关默认 | 约束 |
| --- | --- | --- | --- | --- |
| `nas_storage_disk_ls` | `unc storage disk ls` | 只读 | 开启 | — |
| `nas_storage_pool_ls` | `unc storage pool ls` | 只读 | 开启 | — |
| `nas_storage_volume_ls` | `unc storage volume ls` | 只读 | 开启 | — |
| `nas_storage_disk_smart` | `unc storage disk smart` | 审批读取 | 关闭 | — |

## 任务管理器

| MCP 工具 | 官方 CLI 命令 | 类别 | 网关默认 | 约束 |
| --- | --- | --- | --- | --- |
| `nas_taskmgr_overview` | `unc taskmgr overview` | 只读 | 开启 | — |
| `nas_taskmgr_cpu` | `unc taskmgr cpu` | 只读 | 关闭 | — |
| `nas_taskmgr_mem` | `unc taskmgr mem` | 只读 | 关闭 | — |
| `nas_taskmgr_gpu` | `unc taskmgr gpu` | 只读 | 关闭 | — |
| `nas_taskmgr_net` | `unc taskmgr net` | 只读 | 关闭 | — |
| `nas_taskmgr_disk` | `unc taskmgr disk` | 只读 | 关闭 | — |
| `nas_taskmgr_volume` | `unc taskmgr volume` | 只读 | 关闭 | — |
| `nas_taskmgr_process_ls` | `unc taskmgr process ls` | 只读 | 关闭 | — |
| `nas_taskmgr_service_ls` | `unc taskmgr service ls` | 只读 | 关闭 | — |

## 业务覆盖说明

| CLI 能力 | 接入边界 |
| --- | --- |
| `file ls-root` | 只枚举明确指定且已授权的目录。卷根、分类根和其他共享目录的全局枚举由管理员在 NAS 界面完成 |
| `file cat`、`file download` | 通过 `nas_file_cat` 分段取回 Base64，每段最多 64 KiB。MCP 未开放写入网关任意本机路径 |
| `file upload` | 内联 Base64，最多 64 KiB，私有临时文件，冲突时跳过 |
| `file rm` | 只提交 CLI 默认的回收站请求。不开放永久删除参数。实际模式以 NAS 回执为准 |
| `file tag file list` | 与 `file tag filter` 调用同一功能，统一为 `nas_file_tag_filter` |
| `search results/cancel/rm` | `nas_search_title` 执行范围限定的搜索，只返回第一页。网关会尝试清理保留任务，外部任务 ID 无法用于查询、取消或删除 |
| `file mkdir-share`、`file recover-recycle` | 共享文件夹创建和回收站的原路径恢复留给管理员在 NAS 中执行 |
| `ctl user create`、`ctl group add-member` | 密码和账号权限变更由管理员在 NAS 中执行 |
| `docker rebuild`、`docker compose up` | 容器部署涉及可执行镜像、配置与宿主机挂载，由管理员在 NAS 中执行 |
| 本机 `auth`、`config`、`version`、`upgrade`、`plugin`、`skill`、`uninstall`、`completion` 及委托子命令 `photo`、`video` | CLI 授权、语言配置、委托子命令与二进制管理由网关管理员维护 |

详细兼容性与测试范围见 [调研记录](research.md) 和 [测试报告](testing.md)。
