---
name: dnf60-server-admin
description: 通过 MCP 服务（dnf60）管理 DNF 国服 60 版本服务器（Java 服务端）。当用户要查看或处理这台 DNF 60 服务器的运行状态、在线玩家、实时日志、服务器对外地址/DDNS、频道启停，管理账号（封禁、点券、密码）与角色（存档、补发物品、任务、邮件），编写或热更新 JS 协议脚本、补未实现协议，查询或修改 MySQL 数据库，管理客户端更新文件，编辑 Script.pvf（物品属性等）并一键应用，或排查玩家无法登录、掉线、物品异常等问题时使用本技能。
---

# DNF 60 服务器管理

本技能指导你通过 `dnf60` MCP 服务管理一台 DNF 国服 60 版本服务器。服务端用 Java 实现网络、存档、PVF 与 Web，**协议逻辑全部是可热更新的 JS 脚本**。所有 MCP 写操作都会以 `mcp:<令牌名>` 记入审计日志。

## 1. 连接

- 端点：`<对外 Web 地址>/mcp`（如 `http://dnf.example.com:8080/mcp`），Streamable HTTP，JSON-RPC 2.0。
- 鉴权：请求头 `Authorization: Bearer <MCP 令牌>`。令牌由超级管理员在控制台 `/admin/mcp` 创建：`readonly` 只能调用只读工具，`full` 可调用全部 89 个工具。
- 支持客户端：**豆包**、**Workbuddy**、**Cursor**、**Claude Code**（`claude mcp add --transport http dnf60 <端点> --header "Authorization: Bearer <令牌>"`）等所有支持 Streamable HTTP MCP 的客户端。
- 连接后先调用 `server_status` 确认连通；调用写工具返回「权限不足：当前 MCP 令牌是只读权限」时，告诉用户需要 full 令牌，不要尝试绕过。
- 没有 MCP 客户端时，可以用 `scripts/mcp.sh` / `scripts/mcp.ps1`（curl / PowerShell）直接调用。

## 2. 能力总览

| 领域 | 主要工具 |
|---|---|
| 状态与崩溃诊断 | `server_status`、`list_sessions`、`get_logs`、`get_audit_log`、`list_crash_reports`、`get_crash_report`、`kick_session`、`broadcast_message` |
| 服务器配置 | `get_server_settings`、`update_server_settings`、`resolve_ddns`、`list_channels`、`create_channel` / `update_channel` / `delete_channel`、`start_channel` / `stop_channel` / `restart_channel` |
| 账号 | `list_accounts`、`get_account`、`create_account`、`update_account`、`reset_account_password`、`kick_account`、`delete_account` |
| 角色 | `list_characters`、`get_character`、`update_character`、`give_item`、`remove_item`、`complete_quest`、`send_mail`、`gm_action`、`kick_character`、`delete_character`、`restore_character` |
| 协议脚本 | `list_scripts`、`get_script`、`validate_script`、`create_script`、`update_script`、`delete_script`、`get_script_revisions` / `get_script_revision`、`reset_script_to_builtin`、`reload_scripts`、`eval_js`、`get_script_typings`、`get_unhandled_packets` |
| 数据库 | `db_list_tables`、`db_describe_table`、`db_browse_table`、`db_query`（只读）、`db_execute`（写） |
| 客户端文件 | `files_status`、`files_list`、`files_read_text`、`files_write_text`、`files_upload_base64`、`files_delete`、`files_rename`、`files_mkdir`、`files_set_meta`、`files_rescan` |
| PVF | `pvf_list`、`pvf_search`、`pvf_read`、`pvf_write`、`pvf_delete`、`pvf_pending_list`、`pvf_pending_diff`、`pvf_pending_discard`、`pvf_apply`、`pvf_apply_status`、`pvf_backups`、`pvf_restore_backup`、`pvf_reload`、`pvf_resolve_string` |
| PVF 目录 | `pvf_search_items`、`pvf_item_categories`、`pvf_get_item`、`pvf_search_quests`、`pvf_list_dungeons`、`pvf_list_jobs` |
| 门户 | `list_news`、`create_news`、`update_news`、`delete_news` |

资源：`dnf://scripts/dnf-api.d.ts`（脚本 API 声明）、`dnf://docs/*.md`（项目文档）、`dnf://server/overview`（概况）、`dnf://scripts/{id}`、`dnf://pvf/{path}`。
提示词：`troubleshoot_login`、`add_protocol`、`modify_pvf_item`、`handle_unhandled_packets`。

每个工具的参数、返回与注意事项见 [references/mcp-tools.md](references/mcp-tools.md)。

## 3. 安全守则（必须遵守）

1. **先读后写**：任何修改前先用对应的读取工具拿到当前值（`get_account`、`get_character`、`get_script`、`pvf_read`、`get_server_settings`、`files_read_text`），把「改前 → 改后」告诉用户。
2. **会踢人的操作先征得同意**：`pvf_apply`、`pvf_restore_backup` 会断开**所有**在线玩家；`stop_channel`、`restart_channel`、`delete_channel`、`update_channel`（改端口或停用）会断开该频道玩家；`kick_*`、封禁会断开对应玩家。执行前用 `server_status` / `list_channels` 查在线人数，告诉用户影响范围，得到明确同意后再传 `confirm: true`。不要自行替用户确认。
3. **避开高峰期**：PVF 应用与频道重启尽量在低峰期做；在线人数较多时建议用户改期，或先 `broadcast_message` 预告并等待。
4. **SQL 先预览**：`db_execute` 前先用 `db_query` 以相同 WHERE 条件 `SELECT COUNT(*)`（必要时 `SELECT *`）预览受影响的行，把行数告诉用户。UPDATE/DELETE 必须带 WHERE。不要用 `db_execute` 修改在线角色的存档表（会被内存存档覆盖），改用角色工具。
5. **脚本先检查**：改协议脚本前先 `validate_script`；`create_script` / `update_script` 也会自动检查并拒绝语法错误。保存即热更新，保存后立即 `get_logs category=script level=ERROR` 观察。
6. **改完要核对**：每次写操作后，用读取工具或 `get_logs`、`server_status` 确认结果确实生效，并向用户报告。失败时如实报告错误原文，不要重复盲试。
7. **最小权限与最小范围**：优先用专用工具（`give_item`、`update_account`）而不是 `db_execute` / `eval_js` / `gm_action`；`eval_js` 只用于查询和调试。
8. **不泄露敏感信息**：不要在回复中回显密码、令牌、`password_hash`。
9. **不可逆操作**：`delete_account`、`files_delete`、`delete_script` 不可恢复，删除前先读取并保存内容，提醒用户有其他选择（封禁、停用、`enabled=false`）。
10. **PVF 的待应用变更是共享的**：`pvf_apply` 会把所有人保存的变更一起应用。应用前 `pvf_pending_list` 检查，发现不是本次任务的变更或 `conflict=true` 时先问用户。

## 4. 标准工作流

### 4.1 排查玩家登录失败

1. `get_account username=<账号>`：不存在 → 账号输错；`status=1` → 被封禁（看 `ban_reason`，`get_audit_log q=<账号 id>` 查谁封的）。
2. `server_status` + `list_channels`：频道 `running=false`、`error`（端口被占用）、`paused=true`（PVF 应用中）；`config.publicHost`（对外 IP）为空。
3. `get_server_settings`：ddns 模式看 `ddns.error`，`resolve_ddns` 立即解析；对外 IP 是否是玩家能访问的地址（内网 IP 给外网玩家会连不上）。
4. `get_logs keyword=<账号> limit=100` 和 `get_logs category=script level=ERROR`：LOGIN（频道 cls=1 id=1）失败原因、票据过期、脚本异常。
5. `list_sessions q=<账号>`：是否有残留会话；必要时（用户同意后）`kick_account`。
6. 给出结论、证据、修复步骤。详见 [references/troubleshooting.md](references/troubleshooting.md)。

### 4.2 为玩家补发物品

1. `list_characters q=<角色名>` 找到角色 id，`get_character` 看背包与在线状态。
2. `pvf_search_items q=<物品名>` → `pvf_get_item id=` 确认编号、种类（装备 / 可堆叠）、堆叠上限。
3. 向用户确认：角色、物品、数量、强化等级（装备 count 恒为 1，grade 默认 4）。
4. `give_item characterId= itemId= count= upgrade=`：在线直接入包，离线进 GM 邮件（上线自动领取）。也可以 `send_mail` 附金币。
5. `get_character` 或 `get_logs category=gm` 核对；报告结果。

### 4.3 新增 / 修改一个协议脚本并热更新

1. `get_unhandled_packets` 与 `get_logs keyword=未实现协议` 找到协议号与十六进制载荷；`get_script scope=CHANNEL cls=1 packetId=<号>` 确认是否已有脚本。
2. 读 `get_script_typings`（或资源 `dnf://scripts/dnf-api.d.ts`）和 `dnf://docs/SCRIPTS.md`，找相近的已实现协议（`list_scripts q=`）作参考。要点见 [references/script-api.md](references/script-api.md) 与 [references/protocol-notes.md](references/protocol-notes.md)。
3. 写完整脚本（文件头注释 + `function handle(s, pkt)`），业务逻辑放公共库；`validate_script` 通过。
4. 把源码和预期效果给用户确认后 `create_script`（新）或 `update_script`（改，带 `note`）。
5. `get_logs category=script level=ERROR`、`list_scripts packetId=<号>` 看 `calls` / `errors`；出错时根据错误修改，或用 `get_script_revisions` + `get_script_revision` + `update_script` 回滚。

### 4.4 修改 PVF 物品属性并应用

1. `pvf_search_items` → `pvf_get_item` 取得 `path`；`pvf_read path=` 读完整内容（大文件按 `nextOffset` 分段读完）。
2. 修改对应标签，保持原格式；CP949 文件中不能写简体中文（中文字符串在 `*.chn.str`，GBK）。
3. `pvf_write path= content= note=` 保存为待应用；`pvf_pending_diff path=` 核对差异，把差异给用户看；`pvf_pending_list` 检查其他变更与冲突。
4. `server_status` 查在线人数，告知用户「应用会断开所有在线玩家，玩家需重启登录器下载约 85MB 新 PVF」，得到同意后 `pvf_apply confirm=true`。
5. `pvf_apply_status id=<taskId>` 每 1~2 秒轮询到 `status` 不是 `running`；`failed` 时报告 `error`、`rolledBack`。成功后 `pvf_get_item` 复核。详见 [references/pvf-editing.md](references/pvf-editing.md)。

### 4.5 更换服务器 IP / DDNS 并重启频道

1. `get_server_settings`、`list_channels` 记录当前值（含各频道 `hostMode` 覆盖）。
2. 向用户确认新地址：固定 IPv4 用 `publicHostMode=fixed`，域名用 `ddns`。
3. `update_server_settings publicHostMode= publicHostValue=`（必要时 `webUrl`）；ddns 时检查返回的 `ddns.ip` / `ddns.error`，或 `resolve_ddns`。
4. 新地址立即用于网关下发的频道 IP 与登录器；已在线的玩家需要重新登录。频道监听地址（`bind-host`）不变，一般**不需要**重启频道；如果频道有地址覆盖或 `restartPending=true`，征得同意后 `restart_channel confirm=true`。
5. `list_channels` 看 `host` 是否为新 IP、`running=true`；`get_logs category=system` 看 DDNS 告警。详见 [references/server-config.md](references/server-config.md)。

### 4.6 处理未实现协议日志

1. `get_unhandled_packets`（按次数排序）+ `get_logs keyword=未实现协议 limit=200`（载荷样本）。
2. 对照 `dnf://docs/SCRIPTS*.md` 的协议清单判断功能；心跳 / 遥测类只需「静默」脚本（`handle` 里什么都不做）。
3. 输出表格：`来源:cls:id`、次数、推测功能、建议（静默 / 实现 / 忽略）、依据，交给用户决定。
4. 用户选定后按 4.3 逐个实现；实现后 `get_unhandled_packets` 中 `implementedNow=true`。

## 5. 参考资料

- [references/mcp-tools.md](references/mcp-tools.md)：全部工具的用途、参数、返回、注意事项。
- [references/script-api.md](references/script-api.md)：JS 协议脚本开发要点。
- [references/protocol-notes.md](references/protocol-notes.md)：帧格式、网关/频道流程、cls 与协议号、对照抓包。
- [references/pvf-editing.md](references/pvf-editing.md)：PVF 编辑、应用、备份恢复。
- [references/server-config.md](references/server-config.md)：服务器设置、DDNS、频道、补丁下载。
- [references/troubleshooting.md](references/troubleshooting.md)：常见问题排查。
- 服务端文档（MCP 资源）：`dnf://docs/MCP.md`、`dnf://docs/SCRIPTS.md`、`dnf://docs/SCRIPTS_ITEMS.md`、`dnf://docs/SCRIPTS_DUNGEON.md`、`dnf://docs/SCRIPTS_SOCIAL.md`、`dnf://docs/PVF_CATALOGS.md`、`dnf://docs/PVF_EDITING.md`、`dnf://docs/SERVER_CONFIG.md`。
