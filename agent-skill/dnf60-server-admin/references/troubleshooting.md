# 常见问题排查

原则：先只读排查、收集证据，再提出修复方案；会影响玩家的修复先征得用户同意。

## 1. 先看全局

| 检查 | 工具 | 关注 |
|---|---|---|
| 服务是否正常 | `server_status` | `listeners[].up/error`（网关、频道端口）、`pvf.loaded`、`scripts.errors`、`files.scanning`、`config.publicHost` 是否为空 |
| 频道 | `list_channels` | `running`、`paused`、`error`、`online`、`restartPending` |
| 最近错误 | `get_logs level=ERROR`、`get_logs category=script level=WARN` | 脚本异常（脚本名 + 行号）、超时中断 |
| 最近改动 | `get_audit_log` | 出问题前谁改了什么（脚本、PVF、设置、频道） |

## 2. 玩家无法登录

| 现象 | 可能原因 | 排查 / 处理 |
|---|---|---|
| 登录器提示账号或密码错误 | 账号不存在、密码错 | `get_account username=`；用户同意后 `reset_account_password` |
| 提示账号已被封禁 | `status=1` | `get_account` 看 `ban_reason`，`get_audit_log q=<账号 id>` 查封禁记录；解封 `update_account status=0` |
| 登录器提示「服务器对外地址尚未解析成功」(409) | DDNS 从未解析成功 | `get_server_settings` 看 `ddns.error`，`resolve_ddns`；检查域名解析 |
| 进游戏后频道列表为空 | 没有 running 的频道 | `list_channels`；`start_channel` 或检查 `error`（端口被占用） |
| 选频道后连接超时 | 0x12 下发的 IP 不对或端口不通 | `list_channels` 看 `host`；对外地址是否是玩家可访问的（内网 IP 给公网玩家）；防火墙/端口转发 |
| 选频道后立刻断开 | LOGIN 失败（票据过期、封禁）或 PVF 应用中 | `get_logs keyword=LOGIN`（「LOGIN 校验失败 账号=…：原因」）；`list_channels` 的 `paused` |
| 登录器启动参数票据过期 | 票据有效期 300 秒（`dnf.auth.ticket-ttl-seconds`） | 让玩家重新用登录器登录 |
| 同账号被踢 | 同账号在别处登录会踢掉旧连接 | `list_sessions q=<账号>` |

## 3. 选角 / 进游戏后掉线、卡加载

- `get_logs category=script level=ERROR` 找选角流程（`channel/1_4_SELECT_CHARACTER.js` 及其调用的库）的异常；`list_scripts errorsOnly=true` 看哪个脚本在报错与 `lastError`。
- 最近改过脚本：`get_audit_log q=脚本` 或 `list_scripts modifiedOnly=true`，对比 `get_script_builtin`，必要时回滚（`get_script_revisions` → `get_script_revision` → `update_script`）或 `reset_script_to_builtin`。
- 角色存档异常（物品 id 不存在于 PVF、坐标/城镇非法）：`get_character` 检查；`pvf_get_item` 验证物品；修正用 `remove_item` / `update_character`。
- 客户端与服务端 PVF 不一致（刚应用过 PVF，玩家没重启登录器）：让玩家重启登录器更新。

## 4. 物品 / 金币 / 点券问题

- 「物品消失」：`get_character` 看 items；`db_query` 查 `mails`（离线发的物品在邮件里，`claimed` 状态）；`get_audit_log q=<角色 id>` 看是否有人删过。
- 补发：`give_item`（在线直接入包，离线进邮件）；点券属于账号：`update_account cera=`（设置值，不是增量，先读当前值）。
- 不要在玩家在线时用 `db_execute` 改 `character_items` / `characters`，会被内存存档覆盖。

## 5. 协议未实现 / 功能无反应

- `get_unhandled_packets` 看是否有对应协议号；`get_logs keyword=未实现协议` 取载荷。
- 有脚本但没反应：`list_scripts packetId=` 看 `enabled`、`calls`（是否被调用）、`errors`；`get_logs category=script` 看 `log.*` 输出。
- 按 SKILL.md 4.3 / 4.6 处理。

## 6. 频道启动失败

- `list_channels` 的 `error`：「端口 N 监听失败（可能已被其他程序占用或无权限）」。换端口 `update_channel port=` 或让用户释放端口，再 `start_channel`。
- 端口不能与网关端口（`get_server_settings.readonly.bridgePorts`）、Web 端口、其他频道冲突。

## 7. PVF 应用失败

- `pvf_apply_status` 的 `error`、`rolledBack`、`logs`。
- 「有冲突」：`pvf_pending_list` 中 `conflict=true` 的文件需重新基于当前文件修改后保存。
- 「没有待应用变更」：先 `pvf_write`。
- 回滚失败：日志中有备份文件名，`pvf_backups` + `pvf_restore_backup`。

## 8. 客户端更新问题

- `files_status`：`scanning=true` 时清单还在计算；`version` 为当前清单版本。
- 文件没有下发：`files_list` 看 `tracked`、`category`（`ignore` 不分发）、`required`。
- 手动替换了磁盘文件：`files_rescan`。

## 9. 数据库排查常用查询（`db_query`）

```sql
-- 账号与角色
SELECT id, username, role, status, ban_reason, cera, last_login_at, last_login_ip FROM accounts WHERE username = 'xxx';
SELECT id, name, level, job, village, deleted FROM characters WHERE account_id = 123;
-- 角色物品（space 0 背包，3 穿戴栏）
SELECT space, slot, item_id, count, upgrade FROM character_items WHERE character_id = 456 ORDER BY space, slot;
-- GM 邮件
SELECT * FROM mails WHERE character_id = 456 ORDER BY id DESC LIMIT 20;
-- 最近审计
SELECT * FROM audit_log ORDER BY id DESC LIMIT 50;
```

列名以 `db_describe_table` 为准。
