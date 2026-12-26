# MCP 工具参考

由服务端 `tools/list` 生成后补充返回值与注意事项，共 89 个工具。工具名是英文 snake_case，参数按 JSON Schema 校验：
类型不符、缺少必填参数、出现未知参数都会返回 JSON-RPC 错误 -32602；业务失败返回 `isError: true` 与中文原因。

标记：**只读**（readonly 令牌可用）、**写**（需要 full 令牌）、**⚠**（destructiveHint：踢人、删除、任意代码/SQL）、**✔**（必须传 `confirm: true`）。
结果在 `structuredContent` 中（同时以 JSON 文本放在 `content[0].text`）；列表包装为 `{total, items}` 或分页 `{total, offset, limit, hasMore, items}`。

## 状态与审计

### `server_status` 服务器状态（只读）

**用途**：仪表盘全部信息：运行时长、内存、TCP 会话数、在线角色数、账号/角色总数、网关与频道监听状态、业务线程、脚本统计（总数/代次/调用/错误）、PVF 加载状态、客户端文件清单版本、服务器配置（名称、对外 IP、Web 地址、频道运行状态、UDP 端口）。排查任何问题前先看这里。

**参数**：无

**返回**：对象：uptimeMs、javaVersion、memory{used,total,max}、sessions（TCP 会话数）、online（在游戏中的角色数）、accounts、characters、listeners[{scope,port,up,error}]、lanes、scripts{total,generation,errors,calls}、pvf{loaded,path,entries,catalogs,cache}、files{version,count,size,scanning}、config{serverName,publicHost（对外 IP）,publicHostValue,webUrl,bridgePorts,channels[{id,port,name,enabled,running}],udpPort,aesKey,notifyPadding}。

**注意**：每次改动后用它核对 online、listeners、scripts.errors。

### `list_sessions` 在线会话列表（只读）

**用途**：列出当前 TCP 会话（网关 BRIDGE 与频道 CHANNEL）：会话 id、来源、端口、频道号、IP、连接/活跃时间、收发包数、业务线程、账号、角色、等级、职业。支持按来源、频道、关键字过滤与分页。会话 id 可用于 kick_session 与 eval_js 的 sessionId。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `scope` | string：`CHANNEL` / `BRIDGE` |  | 来源过滤 |
| `channelId` | integer |  | 频道号过滤 |
| `q` | string |  | 关键字：匹配账号名、角色名或 IP（包含即可） |
| `playingOnly` | boolean，默认 false |  | 只列出已选角色（在游戏中）的会话 |
| `offset` | integer，0~1000000，默认 0 |  | 跳过条数 |
| `limit` | integer，1~500，默认 100 |  | 返回条数 |

**返回**：分页 {total, offset, limit, hasMore, items[{id, scope, port, channelId, remoteIp, connectedAt, lastActiveAt, rx, tx, lane, timers, accountId, username, characterId, characterName, level, job}]}。

**注意**：网关会话（BRIDGE）是登录器/客户端拉频道列表的短连接，没有账号是正常的。

### `kick_session` 踢下线会话（写 ⚠）

**用途**：按会话 id 断开一个 TCP 连接（角色存档会先自动落库）。会话 id 来自 list_sessions。会影响玩家，操作前请确认。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `sessionId` | integer | 是 | 会话 id |

**返回**：{ok: true}。

**注意**：会断开玩家；角色存档由断线流程自动落库。

### `broadcast_message` 全服公告（写）

**用途**：向所有在线角色发送系统公告（调用公共库 gm.broadcast(null, message)），返回脚本结果。所有在线玩家都会看到，请注意措辞。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `message` | string，≤500 字 | 是 | 公告内容（建议 100 字以内） |

**返回**：{ok: true, result: gm.broadcast 的返回值}。

**注意**：所有在线玩家可见。

### `get_logs` 实时日志（只读）

**用途**：读取内存中的运行日志（最近 5000 条）：协议收发 packet、脚本输出与错误 script、系统 system、GM/MCP 操作 gm。after 传上次返回的 lastSeq 可增量读取；level/category/keyword 过滤；返回最新的 limit 条。未实现协议的警告关键字为「未实现协议」。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `after` | integer，0~9223372036854776000，默认 0 |  | 只返回序号大于此值的日志（上次结果的 lastSeq），0 表示全部 |
| `limit` | integer，1~1000，默认 200 |  | 最多返回条数（取过滤后最新的） |
| `level` | string：`DEBUG` / `INFO` / `WARN` / `ERROR` |  | 最低级别：DEBUG < INFO < WARN < ERROR |
| `category` | string：`packet` / `script` / `system` / `gm` |  | 分类 |
| `keyword` | string |  | 关键字（匹配消息或会话描述，不区分大小写） |
| `maxMessageChars` | integer，100~20000，默认 2000 |  | 单条消息最大字符数（十六进制载荷很长时截断） |

**返回**：{matched, truncated, lastSeq, items[{seq, time, level, category, session, message}]}；items 为过滤后最新的 limit 条（时间正序）。

**注意**：只保留内存中最近 5000 条，服务端重启后清空。增量轮询：下次传 after=lastSeq。

### `get_audit_log` 审计日志（只读）

**用途**：后台操作审计（控制台与 MCP 的写操作都会记录，MCP 操作人为 mcp:<令牌名>）。按时间倒序分页；q 匹配操作人、动作或对象。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `page` | integer，1~100000，默认 1 |  | 页码，从 1 开始 |
| `size` | integer，1~200，默认 50 |  | 每页条数 |
| `q` | string |  | 关键字（操作人 / 动作 / 对象，模糊匹配） |

**返回**：{total, items[{id, operator, action, target, detail, ip, created_at}]}，按 id 倒序。

**注意**：MCP 操作人为 mcp:<令牌名>。

### `list_crash_reports` 崩溃与诊断报告列表（只读）

**用途**：分页查询客户端自动回传或玩家手动上传的崩溃与诊断报告（触发类型 VEH / 异常退出 / 启动补传 / 手动上传、客户端版本、账号、角色、异常摘要、上传时间与 IP）。

**参数**：`limit`（1~200，默认 50）、`offset`（默认 0）、`q`（关键字过滤账号/角色/摘要/IP）、`trigger`（`veh` / `abnormal_exit` / `startup_pending` / `manual`）。

### `get_crash_report` 崩溃报告详情（只读）

**用途**：按报告 `id` 读取完整的 `plugins.log`（含 VEH 崩溃地址、模块偏移与寄存器堆栈）、自动解码后的 `DNF.trc` 客户端跟踪日志、`launcher.log` 与关键客户端文件 SHA-256 校验表。

**参数**：`id`（integer，必填）。

## 服务器设置与频道

### `get_server_settings` 服务器设置（只读）

**用途**：服务器名称、对外地址模式（fixed 固定 IPv4 / ddns 域名）与值、对外 Web 端口与地址、解析后的对外 IP、DDNS 解析状态、以及只能在 application.yml 修改（需重启）的网关端口、UDP 端口、监听地址、HTTP 端口。

**参数**：无

**返回**：{serverName, publicHostMode, publicHostValue, webPort, webUrl, effectiveWebUrl, publicIp, ddns{host,ip,resolvedAt,error,errorAt}|null, updatedBy, updatedAt, readonly{bridgePorts, loginBridgePort, udpEnabled, udpPort, bindHost, httpPort, note}, restartRequired}。

**注意**：readonly 中的项目只能改 application.yml 并重启。

### `update_server_settings` 修改服务器设置（写）

**用途**：修改服务器名称 / 对外地址 / 对外 Web 端口 / 对外 Web 地址，立即生效（网关下发的频道 IP、登录器 host、补丁 ini 都会使用新值）。省略的字段不改。publicHostMode=fixed 时 publicHostValue 必须是 IPv4，ddns 时必须是合法域名（保存后立即解析一次）。webUrl 为空串表示用 http://对外地址:webPort。修改对外地址会影响玩家连接，请先确认。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `serverName` | string，≤64 字 |  | 服务器名称（≤64 字） |
| `publicHostMode` | string：`fixed` / `ddns` |  | 对外地址模式 |
| `publicHostValue` | string，≤253 字 |  | 对外地址：IPv4 或域名 |
| `webPort` | integer，1~65535 |  | 对外 Web 端口（只用于拼接默认对外 Web 地址，不改实际监听端口） |
| `webUrl` | string，≤255 字 |  | 对外 Web 地址，如 https://dnf.example.com；空串表示自动拼接 |

**返回**：与 get_server_settings 相同的对象（保存后的新值）。

**注意**：校验失败（如 fixed 模式填域名）返回 isError。修改对外地址会改变网关下发给客户端的频道 IP，玩家需要重新登录。

### `resolve_ddns` 立即解析 DDNS（写）

**用途**：立即解析服务器与各频道用到的全部 DDNS 域名，返回服务器对外 IP、错误与每个域名的解析结果。更换域名解析后用它让新 IP 立即生效。

**参数**：无

**返回**：{ip（服务器对外 IP）, mode, host, error（服务器域名的解析错误或 null）, resolutions[{host, ip, resolvedAt, error, errorAt}]}。

**注意**：解析失败时保留上次成功的 IP。

### `list_channels` 频道列表（只读）

**用途**：全部频道的配置与运行状态：id、端口、名称、类型（normal/pvp）、最大人数、地址覆盖、最终对外 IP、启用、排序、备注、running（是否在监听）、paused（PVF 应用中暂停接受连接）、error（最近一次监听失败原因）、connections（TCP 会话数）、online（在游戏中的角色数）。

**参数**：无

**返回**：{total, items[频道对象]}，频道对象：{id, port, name, type, maxUsers, hostMode, hostValue, host（最终对外 IP）, enabled, sortOrder, remark, running, listeningPort, paused, error, startedAt, connections, online, restartPending}。

### `create_channel` 新建频道（写）

**用途**：新建频道并（启用时）立即监听。id 为频道号 1~255（客户端以 Channel N 匹配 channel_info 映射），创建后不可修改。监听失败（端口被占用）时配置仍会保存，返回带 warning。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | integer，1~255 | 是 | 频道号 1~255 |
| `port` | integer，1~65535 | 是 | 监听端口 |
| `name` | string，≤32 字 |  | 频道显示名（≤32 字），缺省为「频道 N」 |
| `type` | string：`normal` / `pvp` |  | normal 普通 / pvp 决斗，默认 normal |
| `maxUsers` | integer，1~100000 |  | 最大人数，默认 1000 |
| `hostMode` | string：`inherit` / `fixed` / `ddns` |  | 地址覆盖，默认 inherit |
| `hostValue` | string，≤253 字 |  | 覆盖地址值 |
| `enabled` | boolean，默认 true |  | 是否启用，默认 true |
| `sortOrder` | integer |  | 排序，默认排最后 |
| `remark` | string，≤255 字 |  | 备注 |

**返回**：频道对象；端口监听失败时额外带 warning（配置已保存）。

**注意**：频道号 1~255 唯一，端口不能与网关、Web、其他频道冲突。

### `update_channel` 修改频道（写）

**用途**：修改频道配置，省略的字段不改，频道号不可改。改端口会关闭旧端口（玩家先落库再断开）并监听新端口；改名称/类型/人数原地生效；enabled=false 立即停止监听并断开玩家。改端口或停用会踢人，请先确认。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `port` | integer，1~65535 |  | 监听端口（1~65535，不能与网关、Web、其他频道冲突） |
| `name` | string，≤32 字 |  | 频道显示名（≤32 字） |
| `type` | string：`normal` / `pvp` |  | 频道类型：normal 普通 / pvp 决斗 |
| `maxUsers` | integer，1~100000 |  | 最大人数（下发给客户端显示负载） |
| `hostMode` | string：`inherit` / `fixed` / `ddns` |  | 地址覆盖：inherit 继承服务器（默认）/ fixed 固定 IPv4 / ddns 域名 |
| `hostValue` | string，≤253 字 |  | 覆盖地址值（inherit 时忽略） |
| `enabled` | boolean |  | 是否启用：启用立即监听，停用立即停止监听并断开该频道玩家 |
| `sortOrder` | integer |  | 排序（小在前），决定网关下发频道的顺序 |
| `remark` | string，≤255 字 |  | 备注（≤255 字） |
| `id` | integer，1~255 | 是 | 要修改的频道号 |

**返回**：频道对象（可能带 warning）。

**注意**：改端口、停用会断开该频道玩家，先 list_channels 看 online 并告知用户。

### `delete_channel` 删除频道（写 ⚠ ✔）

**用途**：停止监听、断开该频道所有玩家（先落库）并删除配置。返回断开的连接数。不可撤销（可重新新建）。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | integer，1~255 | 是 | 频道号 |
| `confirm` | boolean，必须为 `true` | 是 | 确认执行：必须传 true。会断开该频道所有在线玩家并删除频道配置，调用前请先向用户说明影响并取得同意 |

**返回**：{ok: true, kicked: 断开的连接数}。

### `start_channel` 启动频道（写）

**用途**：开始监听频道端口（只改变本次运行状态，不改 enabled）。端口被占用时返回失败原因。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | integer，1~255 | 是 | 频道号 |

**返回**：频道对象。

**注意**：监听失败返回 isError「端口 N 监听失败…」。只改本次运行状态，不改 enabled。

### `stop_channel` 停止频道（写 ⚠ ✔）

**用途**：关闭频道监听端口，该频道所有玩家先落库再断开（最多等 15 秒）。只改变本次运行状态，不改 enabled，服务端重启后按 enabled 恢复。返回 kicked 断开数。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | integer，1~255 | 是 | 频道号 |
| `confirm` | boolean，必须为 `true` | 是 | 确认执行：必须传 true。会断开该频道所有在线玩家，调用前请先向用户说明影响并取得同意 |

**返回**：频道对象 + kicked。

**注意**：服务端重启后会按 enabled 重新监听；要永久停用请 update_channel enabled=false。

### `restart_channel` 重启频道（写 ⚠ ✔）

**用途**：停止后重新监听频道（断开该频道所有玩家，先落库）。用于端口变更未生效（restartPending）或频道异常时。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | integer，1~255 | 是 | 频道号 |
| `confirm` | boolean，必须为 `true` | 是 | 确认执行：必须传 true。会断开该频道所有在线玩家，调用前请先向用户说明影响并取得同意 |

**返回**：频道对象。

**注意**：监听失败返回 isError。

## 账号

### `list_accounts` 账号列表（只读）

**用途**：分页查询账号：id、账号名、身份 role（0 玩家 / 1 GM / 2 超级管理员）、状态 status（0 正常 / 1 封禁）、封禁原因、点券 cera、代币券 ceraPoint、角色栏位、邮箱、注册与最后登录时间/IP、角色数、是否在线。q 匹配账号名、账号 id 或最后登录 IP。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `q` | string |  | 关键字：账号名（模糊）、账号 id（精确）或最后登录 IP（模糊） |
| `role` | integer，0~2 |  | 身份过滤：0 玩家 1 GM 2 超级管理员 |
| `status` | integer，0~1 |  | 状态过滤：0 正常 1 封禁 |
| `page` | integer，1~100000，默认 1 |  | 页码，从 1 开始 |
| `size` | integer，1~200，默认 20 |  | 每页条数 |

**返回**：{total, items[{id, username, role, status, ban_reason, cera, cera_point, max_slots, email, created_at, last_login_at, last_login_ip, character_count, online}]}。

### `get_account` 账号详情（只读）

**用途**：按账号 id 或账号名查询账号详情（含名下全部角色，包括已删除的，以及是否在线）。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | integer |  | 账号 id（与 username 二选一） |
| `username` | string |  | 账号名（与 id 二选一） |

**返回**：{id, username, role, status, ban_reason, cera, cera_point, max_slots, email, created_at, last_login_at, last_login_ip, characters[{id, name, job, grow_type, level, gold, deleted, created_at, last_login_at}], online}。

**注意**：账号不存在返回 isError「记录不存在」。

### `create_account` 创建账号（写）

**用途**：创建账号。账号名 3~20 位字母/数字/下划线；密码 6~32 位可见 ASCII 且不含 ? 和 "；role 默认 0 玩家。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `username` | string，≤20 字 | 是 | 账号名 |
| `password` | string，≤32 字 | 是 | 密码 |
| `role` | integer，0~2 |  | 身份：0 玩家（默认）1 GM 2 超级管理员 |

**返回**：{ok: true, id}。

**注意**：账号已存在、格式不对返回 isError。

### `update_account` 修改账号（写）

**用途**：修改账号字段（只传要改的）：status 1 封禁（立即踢下线并吊销登录票据）/ 0 解封、banReason、cera 点券、ceraPoint 代币券、maxSlots 角色栏位 1~32、email、role 身份（不能改令牌创建人自己的身份）。玩家在线时在其会话线程修改内存存档并落库，再调用 gm.syncAccount 推送点券。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | integer | 是 | 账号 id |
| `status` | integer，0~1 |  | 0 正常 / 1 封禁 |
| `banReason` | string，≤255 字 |  | 封禁原因 |
| `cera` | integer，0~9223372036854776000 |  | 点券（设置为该值，不是增量） |
| `ceraPoint` | integer，0~9223372036854776000 |  | 代币券（设置为该值） |
| `maxSlots` | integer，1~32 |  | 角色栏位数 |
| `email` | string，≤128 字 |  | 邮箱 |
| `role` | integer，0~2 |  | 身份：0 玩家 1 GM 2 超级管理员 |

**返回**：{ok: true}。

**注意**：cera/ceraPoint 是设置为该值而不是增量：先 get_account 读当前值再计算。封禁立即踢下线。

### `reset_account_password` 重置账号密码（写）

**用途**：重置账号密码并吊销其 Web 令牌与登录票据。不能重置同级或更高身份账号的密码（令牌创建人自己除外）。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | integer | 是 | 账号 id |
| `password` | string，≤32 字 | 是 | 新密码（6~32 位可见 ASCII，不含 ? 和 "） |

**返回**：{ok: true}。

**注意**：审计日志只记录账号名，不记录密码；不要在回复中回显新密码。

### `kick_account` 踢下线账号（写 ⚠）

**用途**：断开该账号的所有游戏连接（存档先自动落库）。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | integer | 是 | 账号 id |

**返回**：{ok: true}。

### `delete_account` 删除账号（写 ⚠ ✔）

**用途**：永久删除账号（先断开其连接）。账号下的角色等数据按外键级联删除，不可恢复；只想禁止登录请用 update_account 封禁。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | integer | 是 | 账号 id |
| `confirm` | boolean，必须为 `true` | 是 | 确认执行：必须传 true。会永久删除账号及其角色数据，不可恢复，调用前请先向用户说明影响并取得同意 |

**返回**：{ok: true}。

**注意**：不能删除令牌创建人自己的账号。

## 角色

### `list_characters` 角色列表（只读）

**用途**：分页查询角色：id、账号、角色名、职业 job、转职 growType、等级、经验、金币、SP、城镇/区域、疲劳、创建/最后登录时间、游戏时长、是否在线。q 匹配角色名、角色 id 或账号名；deleted=true 查看已删除（可 restore_character 恢复）。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `q` | string |  | 关键字：角色名（模糊）、角色 id（精确）或账号名（模糊） |
| `accountId` | integer |  | 账号 id |
| `job` | integer |  | 职业编号（见 pvf_list_jobs） |
| `online` | boolean，默认 false |  | 只看在线角色 |
| `deleted` | boolean，默认 false |  | 查看已删除的角色 |
| `page` | integer，1~100000，默认 1 |  | 页码 |
| `size` | integer，1~200，默认 20 |  | 每页条数 |

**返回**：{total, items[{id, account_id, username, name, job, grow_type, level, exp, gold, sp, village, area, fatigue_used, fatigue_max, created_at, last_login_at, play_seconds, online}]}。

### `get_character` 角色完整存档（只读）

**用途**：角色完整存档：characters 行（camelCase 字段）、物品 items（space/slot/itemId/count/upgrade…，space 0 主背包 3 穿戴栏）、技能 skills、任务 quests（state 1 进行中 2 已完成）、副本 dungeons、flags、kv 扩展存储、账号点券、最近 50 封邮件、是否在线与会话 id。在线时读取内存中的最新数据。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | integer | 是 | 角色 id |

**返回**：{character{…camelCase 字段}, items[], skills[], quests[], dungeons[], flags{kind:[id]}, kv{}, online, sessionId, account{id, username, role, cera, cera_point}, mails[最近 50 封]}。

**注意**：在线时在会话线程中做快照。

### `update_character` 修改角色字段（写）

**用途**：修改角色主表字段（fields 中只放要改的）。可改字段：area, awakening, bonusInt, bonusSpr, bonusStr, bonusVit, displayOrder, exp, expertExp, expertJob, expertLevel, fatigueBuff, fatigueMax, fatigueUsed, gold, growType, job, level, name, posX, posY, pvpGrade, pvpPoint, skillTree, slot, sp, stamina, tp, tutorialDone, village, winPoint。角色名 1~12 字且不能重名。在线时在会话线程改内存存档并落库，再调用 gm.syncCharacter 推送客户端；离线直接改库。物品/任务请用 give_item / complete_quest。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | integer | 是 | 角色 id |
| `fields` | object | 是 | 要修改的字段，如 {"level": 50, "gold": 1000000} |

**返回**：{ok: true, online}。

**注意**：字段名用 camelCase（如 fatigueUsed）。不可编辑的字段返回 isError。

### `give_item` 发放物品（写）

**用途**：给角色发物品（调用 gm.giveItem）：在线角色直接入包并推送；离线角色按脚本规则处理（默认写入 GM 邮件，上线后自动领取）。itemId 用 pvf_search_items 查；装备 count 恒为 1，grade 0~4（默认 4 最上级），upgrade 强化 0~31。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `characterId` | integer | 是 | 角色 id |
| `itemId` | integer，1~2147483647 | 是 | 物品编号 |
| `count` | integer，1~100000 |  | 数量（默认 1） |
| `upgrade` | integer，0~31 |  | 强化等级 0~31 |
| `grade` | integer，0~4 |  | 装备品级 0~4 |

**返回**：{ok: true, result: gm.giveItem 的返回值}（通常含是否入包 / 转邮件）。

**注意**：背包满时由脚本决定（默认转邮件）。先 pvf_get_item 确认物品存在。

### `remove_item` 删除物品（写 ⚠）

**用途**：删除角色某个格子的物品（调用 gm.removeItem）。space/slot 来自 get_character 的 items：space 0 主背包、3 穿戴栏。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `characterId` | integer | 是 | 角色 id |
| `space` | integer，0~255 | 是 | 空间：0 主背包 1 个人仓库 2 账号金库 3 穿戴栏 |
| `slot` | integer，0~65535 | 是 | 槽位 |

**返回**：{ok: true, result}。

### `complete_quest` 完成任务（写）

**用途**：完成角色的任务并发放奖励（调用 gm.completeQuest）。questId 省略时完成全部进行中的任务。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `characterId` | integer | 是 | 角色 id |
| `questId` | integer |  | 任务编号（省略 = 全部进行中的任务） |

**返回**：{ok: true, result}。

**注意**：会发放任务奖励。

### `send_mail` 发送 GM 邮件（写）

**用途**：给角色发 GM 邮件（可附金币与一个物品）。角色在线时调用 gm.onMail 立即领取，离线则选角时领取。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `characterId` | integer | 是 | 角色 id |
| `title` | string，≤64 字 | 是 | 标题 |
| `body` | string，≤512 字 |  | 正文 |
| `gold` | integer，0~9223372036854776000 |  | 附带金币 |
| `itemId` | integer，0~2147483647 |  | 附带物品编号 |
| `count` | integer，0~100000 |  | 附带物品数量 |
| `upgrade` | integer，0~31 |  | 附带物品强化等级 |

**返回**：{ok: true}。

**注意**：邮件进入 mails 表，选角或 onMail 时自动领取。

### `gm_action` 调用 GM 库函数（写 ⚠）

**用途**：调用公共库 gm 导出的任意函数：gm.<action>(s|null, characterId, args)。在线角色在其会话线程执行（s 为该会话），离线时 s 为 null。内置导出有 giveItem、removeItem、completeQuest、syncCharacter、syncAccount、onMail、sendAuth、revokeAuth 等；可以先用 update_script 给 gm 库加新函数再调用。返回函数返回值。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `characterId` | integer | 是 | 角色 id |
| `action` | string，≤41 字 | 是 | 函数名（字母开头，字母数字下划线，≤41 字） |
| `args` | object |  | 传给函数的第三个参数（JSON 对象），默认 {} |

**返回**：{ok: true, result: 函数返回值}。

**注意**：函数不存在返回 isError「库 gm 没有导出函数 …」。

### `kick_character` 踢下线角色（写 ⚠）

**用途**：断开该角色所在的连接（存档先自动落库）。角色不在线时无操作。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | integer | 是 | 角色 id |

**返回**：{ok: true}。

### `delete_character` 删除角色（写 ⚠ ✔）

**用途**：软删除角色（先断开其连接；角色名追加 #后缀，可用 restore_character 恢复）。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | integer | 是 | 角色 id |
| `confirm` | boolean，必须为 `true` | 是 | 确认执行：必须传 true。会断开该角色并删除（可恢复），调用前请先向用户说明影响并取得同意 |

**返回**：{ok: true}。

### `restore_character` 恢复角色（写）

**用途**：恢复已软删除的角色，尽量还原原角色名（重名时保留带 # 的名字）。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | integer | 是 | 角色 id |

**返回**：{ok: true, name: 恢复后的角色名}。

## 协议脚本

### `list_scripts` 脚本列表（只读）

**用途**：列出协议脚本（PROTOCOL：scope CHANNEL/BRIDGE/UDP + cls + packetId）、公共库（LIBRARY，require('名称')）与事件脚本（EVENT）。每项含 id、版本、是否内置/已改过、调用次数、错误数、平均耗时、最近错误。用 get_script 读源码。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `kind` | string：`PROTOCOL` / `LIBRARY` / `EVENT` |  | 类型过滤 |
| `scope` | string：`CHANNEL` / `BRIDGE` / `UDP` |  | 协议来源过滤 |
| `cls` | integer |  | 协议 cls 过滤（频道上行一般为 1，网关为 0） |
| `packetId` | integer |  | 协议号过滤 |
| `q` | string |  | 关键字：匹配名称、中文标题、分类或说明 |
| `modifiedOnly` | boolean，默认 false |  | 只看改过内置版本的脚本 |
| `errorsOnly` | boolean，默认 false |  | 只看有运行错误的脚本 |
| `withDescription` | boolean，默认 false |  | 是否返回 description（较长） |
| `offset` | integer，0~100000，默认 0 |  | 跳过条数 |
| `limit` | integer，1~500，默认 100 |  | 返回条数 |

**返回**：分页 {total, offset, limit, hasMore, items[{id, kind, scope, cls, packetId, name, title, category, enabled, version, updatedBy, updatedAt, size, builtin, modified, calls, errors, avgMicros, lastCallAt, lastError, lastErrorAt}]}。

**注意**：errors/lastError 是本次运行以来的统计。

### `get_script` 读取脚本（只读）

**用途**：读取脚本源码与元数据。可以用 id，或 kind=LIBRARY/EVENT + name，或 scope + cls + packetId（协议）定位。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | integer |  | 脚本 id |
| `kind` | string：`PROTOCOL` / `LIBRARY` / `EVENT` |  | 按名称定位时的类型 |
| `name` | string |  | 库名或事件名（配合 kind=LIBRARY/EVENT） |
| `scope` | string：`CHANNEL` / `BRIDGE` / `UDP` |  | 协议来源（配合 cls + packetId） |
| `cls` | integer |  | 协议 cls |
| `packetId` | integer |  | 协议号 |

**返回**：脚本摘要（同 list_scripts 的一项，含 description）+ content 源码。

**注意**：cls 缺省 1、scope 缺省 CHANNEL。

### `get_script_builtin` 读取内置版本（只读）

**用途**：读取脚本对应的内置（随服务端发布）版本源码，用于和当前版本对比或决定是否 reset_script_to_builtin。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | integer |  | 脚本 id |
| `kind` | string：`PROTOCOL` / `LIBRARY` / `EVENT` |  | 按名称定位时的类型 |
| `name` | string |  | 库名或事件名（配合 kind=LIBRARY/EVENT） |
| `scope` | string：`CHANNEL` / `BRIDGE` / `UDP` |  | 协议来源（配合 cls + packetId） |
| `cls` | integer |  | 协议 cls |
| `packetId` | integer |  | 协议号 |

**返回**：{content}。

**注意**：没有内置版本时返回 isError。

### `validate_script` 语法检查（只读）

**用途**：只做 JS 语法检查（不执行），返回诊断列表 [{line, column, endLine, endColumn, message}]，空数组表示通过。协议/事件脚本还会提示是否定义了 handle(s, pkt)。保存前务必先检查。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `content` | string | 是 | 脚本源码 |
| `kind` | string：`PROTOCOL` / `LIBRARY` / `EVENT` |  | 脚本类型，默认 PROTOCOL |

**返回**：{ok, diagnostics[{line, column, endLine, endColumn, message}]}。

**注意**：只检查语法，不检查运行时错误（未定义变量、调用不存在的库函数），保存后要看 get_logs。

### `create_script` 新建脚本（写）

**用途**：新建协议/公共库/事件脚本，保存即热更新（玩家不掉线）。先自动做语法检查，有错误时拒绝保存。同一 (scope, cls, packetId) 或同名库/事件只能有一个。新协议请参考 get_script_typings 与 docs/SCRIPTS.md。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `kind` | string：`PROTOCOL` / `LIBRARY` / `EVENT` | 是 | 脚本类型 |
| `scope` | string：`CHANNEL` / `BRIDGE` / `UDP` |  | 协议来源（仅 PROTOCOL）：CHANNEL 频道 / BRIDGE 网关 / UDP |
| `cls` | integer，0~255 |  | 协议 cls（仅 PROTOCOL，频道上行一般为 1） |
| `packetId` | integer，0~65535 |  | 协议号 0~65535（仅 PROTOCOL） |
| `name` | string，≤64 字 | 是 | 名称：协议常量名 / 库名（require 用）/ 事件名；字母或下划线开头，字母数字 _ . -，≤64 |
| `title` | string，≤128 字 |  | 中文标题 |
| `description` | string |  | 说明（用途、请求格式、回包、注意事项） |
| `category` | string，≤64 字 |  | 分类 |
| `enabled` | boolean |  | 是否启用 |
| `content` | string | 是 | 完整源码（协议/事件定义 function handle(s, pkt)；公共库用 module.exports） |
| `note` | string，≤255 字 |  | 修改备注（写入版本历史与审计日志） |
| `allowErrors` | boolean，默认 false |  | 有语法错误时仍然保存（默认 false：拒绝保存） |

**返回**：脚本摘要（不含 content）+ diagnostics + hint。

**注意**：语法错误时返回 isError 且不保存。文件头元数据（@kind 等）写在 content 注释中，便于导出，但服务端以参数为准。

### `update_script` 修改脚本（写）

**用途**：修改脚本（只传要改的字段，类型不可改），保存即热更新并生成新版本（get_script_revisions 可查历史）。修改 content 时先自动做语法检查，有错误时拒绝保存。建议先 get_script 读取当前版本再整体替换 content。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `scope` | string：`CHANNEL` / `BRIDGE` / `UDP` |  | 协议来源（仅 PROTOCOL）：CHANNEL 频道 / BRIDGE 网关 / UDP |
| `cls` | integer，0~255 |  | 协议 cls（仅 PROTOCOL，频道上行一般为 1） |
| `packetId` | integer，0~65535 |  | 协议号 0~65535（仅 PROTOCOL） |
| `name` | string，≤64 字 |  | 名称：协议常量名 / 库名（require 用）/ 事件名；字母或下划线开头，字母数字 _ . -，≤64 |
| `title` | string，≤128 字 |  | 中文标题 |
| `description` | string |  | 说明（用途、请求格式、回包、注意事项） |
| `category` | string，≤64 字 |  | 分类 |
| `enabled` | boolean |  | 是否启用 |
| `content` | string |  | 完整源码（协议/事件定义 function handle(s, pkt)；公共库用 module.exports） |
| `note` | string，≤255 字 |  | 修改备注（写入版本历史与审计日志） |
| `allowErrors` | boolean，默认 false |  | 有语法错误时仍然保存（默认 false：拒绝保存） |
| `id` | integer | 是 | 脚本 id |

**返回**：脚本摘要（不含 content）+ diagnostics（修改了 content 时）。

**注意**：保存立即生效；回滚用 get_script_revisions + get_script_revision + update_script。

### `delete_script` 删除脚本（写 ⚠）

**用途**：删除脚本（版本历史一并删除）。删除协议脚本后该协议变为「未实现」；删除公共库会让 require 它的脚本报错。内置脚本被删后会在服务端下次启动时重新导入。只想停用请用 update_script enabled=false。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | integer | 是 | 脚本 id |

**返回**：{ok: true}。

**注意**：历史版本一并删除，删除前先 get_script 保存源码。

### `get_script_revisions` 脚本版本历史（只读）

**用途**：脚本的历史版本列表（版本号、修改人、时间、备注、修订 id）。用 get_script_revision 读取某个版本源码。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | integer | 是 | 脚本 id |

**返回**：{total, items[{id（修订 id）, version, note, updated_by, created_at, size}]}，新版本在前。

### `get_script_revision` 读取历史版本（只读）

**用途**：按修订 id 读取历史版本源码（回滚时把它作为 content 传给 update_script）。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `revisionId` | integer | 是 | 修订 id（来自 get_script_revisions） |

**返回**：{content}。

### `reset_script_to_builtin` 恢复内置版本（写）

**用途**：把脚本内容恢复为内置版本（生成新版本，可从历史找回当前内容），立即热更新。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | integer | 是 | 脚本 id |

**返回**：脚本摘要 + content。

### `reload_scripts` 重新加载全部脚本（写）

**用途**：从数据库重新加载全部脚本并让代次 +1（各业务线程下次执行时丢弃已编译的处理函数与公共库缓存）。直接改了 scripts 表之后使用。

**参数**：无

**返回**：{ok: true, generation}。

### `eval_js` 执行 JS 代码（写 ⚠）

**用途**：在服务端执行一段 JS（可访问 server/db/pvf/util/require/log，返回最后一个表达式的值的字符串形式）。传 sessionId 时在该会话的业务线程执行，变量 s 为该会话（s.ch 改动执行后自动落库）；否则在 0 号线程执行且 s 为 null。超时 5 秒（dnf.script.timeout-ms）。能做任何事，请只用于查询与调试，修改存档优先用专用工具。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `code` | string | 是 | JS 代码，如 server.sessions().length 或 require('proto').C2S |
| `sessionId` | integer |  | 在指定会话线程执行（来自 list_sessions） |

**返回**：{result: 结果的字符串形式（对象为 JSON）, elapsedMs}；脚本异常时 result 以「错误: 」开头。

**注意**：代码会写入审计日志。不要在代码里做长循环（5 秒超时会中断）。

### `get_script_typings` 脚本 API 类型声明（只读）

**用途**：返回协议脚本 API 的 TypeScript 类型声明 dnf-api.d.ts（中文注释：PacketReader/PacketWriter、Session s、存档 s.ch/s.account、server/db/pvf/util/log、PVF 静态目录类型，以及当前全部公共库名称）。编写脚本前先读它。也可通过资源 dnf://scripts/dnf-api.d.ts 读取。

**参数**：无

**返回**：纯文本（TypeScript 声明）。

**注意**：与资源 dnf://scripts/dnf-api.d.ts 内容相同。

### `get_unhandled_packets` 未实现协议统计（只读）

**用途**：读取事件脚本 packet.unhandled 统计的未实现协议（按 来源:cls:id 去重计数，按次数降序），并标出现在是否已有对应协议脚本。十六进制载荷用 get_logs keyword=未实现协议 查看。

**参数**：无

**返回**：{total, items[{key, scope, cls, packetId, count, scriptId, implementedNow}]}，按 count 降序。

**注意**：统计在内存中，服务端重启后清零；implementedNow=true 表示之后已补上脚本。

## 数据库

### `db_list_tables` 数据表列表（只读）

**用途**：当前库的全部表：表名、估算行数 approxRows、占用字节、注释、更新时间。

**参数**：无

**返回**：{total, items[{name, approxRows, bytes, comment, updatedAt}]}。

**注意**：approxRows 是 InnoDB 估算值，精确行数用 db_query SELECT COUNT(*)。

### `db_describe_table` 表结构（只读）

**用途**：表的列定义（列名、类型、可空、键、默认值、extra、注释）与 CREATE TABLE 语句。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `table` | string，≤64 字 | 是 | 表名 |

**返回**：{table, columns[{name, type, nullable, key, defaultValue, extra, comment}], ddl}。

### `db_browse_table` 浏览表数据（只读）

**用途**：分页浏览表数据：filters 为 {列名: 值} 等值筛选，search 对文本与整数列做 LIKE，orderBy/orderDir 排序。返回 total、columns、primaryKey、rows（二进制列为 0x 十六进制）。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `table` | string，≤64 字 | 是 | 表名 |
| `filters` | object |  | 等值筛选，如 {"account_id": 3} |
| `search` | string |  | 全文模糊搜索 |
| `orderBy` | string，≤64 字 |  | 排序列 |
| `orderDir` | string：`asc` / `desc` |  | 排序方向 |
| `page` | integer，1~1000000，默认 1 |  | 页码 |
| `size` | integer，1~500，默认 50 |  | 每页行数 |

**返回**：{total, columns, primaryKey, rows}。

**注意**：二进制列以 0x 十六进制字符串返回。

### `db_query` 只读 SQL 查询（只读）

**用途**：执行一条只读 SQL（SELECT / SHOW / DESCRIBE / DESC / EXPLAIN / WITH 开头），在只读事务中执行，任何写操作都会被数据库拒绝。返回 {type:resultset, columns, rows, truncated, elapsedMs}。执行 db_execute 前先用它预览受影响的行（如 SELECT COUNT(*) … WHERE 同样条件）。注意：在线玩家的存档在内存中，库里的值可能落后最多几秒。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `sql` | string，≤100000 字 | 是 | 单条只读 SQL |
| `maxRows` | integer，1~2000，默认 200 |  | 最多返回行数 |

**返回**：{type: "resultset", columns, rows（二维数组）, truncated, elapsedMs}。

**注意**：只读事务，写语句返回 isError。

### `db_execute` 执行写 SQL（写 ⚠ ✔）

**用途**：执行任意单条 SQL（INSERT / UPDATE / DELETE / DDL …），写审计日志，返回 {type:update, affected} 或结果集。执行前先用 db_query 预览影响行数，UPDATE/DELETE 务必带 WHERE。不要用它改在线角色的存档（会被内存存档下一次落库覆盖），请用角色工具。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `sql` | string，≤100000 字 | 是 | 单条 SQL |
| `maxRows` | integer，1~2000，默认 200 |  | 语句返回结果集时最多返回行数 |
| `confirm` | boolean，必须为 `true` | 是 | 确认执行：必须传 true。会直接修改数据库，调用前请先向用户说明影响并取得同意 |

**返回**：{type: "update", affected, elapsedMs} 或结果集。

**注意**：只执行单条语句。非查询语句写审计日志（含完整 SQL）。

## 客户端文件

### `files_status` 客户端文件状态（只读）

**用途**：客户端文件根目录、是否正在扫描及进度、清单版本 version、最后扫描时间、文件数、总大小、补丁文件数（category=patch）。

**参数**：无

**返回**：{root, scanning, done, total, version, lastScanAt, fileCount, totalSize, patchFiles}。

### `files_list` 列出客户端目录（只读）

**用途**：列出客户端目录内容（目录在前）：名称、路径、是否目录、子项数 / 大小、修改时间、SHA-256、分类（resource 普通资源 / patch 补丁修复文件 / ignore 不分发）、required（强制更新）、tracked（是否在清单中）。dir 为空表示根目录。ImagePacks2 等目录文件很多，请用 q 过滤或分页。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `dir` | string |  | 相对目录，如 ImagePacks2；空 = 根目录 |
| `q` | string |  | 名称包含的关键字（不区分大小写） |
| `offset` | integer，0~1000000，默认 0 |  | 跳过条数 |
| `limit` | integer，1~1000，默认 200 |  | 返回条数 |

**返回**：{dir, total, offset, limit, hasMore, items[{name, path, dir, children | size, mtime, sha256, category, required, tracked}]}。

### `files_read_text` 读取客户端文本文件（只读）

**用途**：读取 ≤1MB 的文本文件（ini/cfg/txt/xml 等），默认按 GBK 解码。大文件用 offset/maxChars 分段读取。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `path` | string | 是 | 相对路径，如 DNF_CHINA.cfg |
| `charset` | string：`GBK` / `UTF-8` / `UTF-16LE` / `CP949` / `ISO-8859-1` |  | 编码，默认 GBK |
| `offset` | integer，0~2147483647，默认 0 |  | 起始字符位置 |
| `maxChars` | integer，1~90000，默认 50000 |  | 最多返回字符数 |

**返回**：{path, content, totalChars, offset, truncated, nextOffset}。

**注意**：超过 1MB 或文件不存在返回 isError。

### `files_write_text` 写入客户端文本文件（写）

**用途**：用指定编码（默认 GBK）写入文本文件（不存在则创建，目录自动创建），并刷新清单——玩家登录器下次启动会下载新文件。覆盖前请先 files_read_text 读取原内容。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `path` | string | 是 | 相对路径 |
| `content` | string，≤1048576 字 | 是 | 完整文件内容 |
| `charset` | string：`GBK` / `UTF-8` / `UTF-16LE` / `CP949` / `ISO-8859-1` |  | 编码，默认 GBK |

**返回**：{ok: true}。

**注意**：直接覆盖原文件（不保留备份），先 files_read_text 保存原内容。

### `files_upload_base64` 上传客户端文件（Base64）（写）

**用途**：上传一个文件（内容为 Base64，解码后 ≤20MB），写入 dir/name（同名覆盖，原子替换）并刷新清单 = 发布更新。更大的文件请在控制台上传。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `dir` | string |  | 目标目录（相对路径），空 = 根目录 |
| `name` | string，≤255 字 | 是 | 文件名（可带子路径，如 sub/a.npk） |
| `contentBase64` | string | 是 | 文件内容的 Base64（标准或 URL 安全字母表均可） |

**返回**：{ok: true, saved[路径], size, version（新清单版本）}。

### `files_delete` 删除客户端文件（写 ⚠ ✔）

**用途**：删除文件或整个目录（递归），并从清单移除。不可恢复；Script.pvf 等核心文件请勿删除。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `path` | string | 是 | 相对路径（不能为空/根目录） |
| `confirm` | boolean，必须为 `true` | 是 | 确认执行：必须传 true。会永久删除文件或目录，调用前请先向用户说明影响并取得同意 |

**返回**：{ok: true}。

### `files_rename` 重命名 / 移动客户端文件（写）

**用途**：把文件或目录从 from 移到 to（目标不能已存在），并刷新两处清单。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `from` | string | 是 | 源相对路径 |
| `to` | string | 是 | 目标相对路径 |

**返回**：{ok: true}。

### `files_mkdir` 新建客户端目录（写）

**用途**：创建目录（含中间目录）。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `path` | string | 是 | 相对路径 |

**返回**：{ok: true}。

### `files_set_meta` 设置文件分类（写）

**用途**：设置文件分类与强制更新标记：category=resource 普通资源 / patch 补丁修复文件（列入在线安装器下载并打进离线完整补丁）/ ignore 不分发；required=false 表示登录器不强制更新该文件。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `path` | string | 是 | 相对路径 |
| `category` | string：`resource` / `patch` / `ignore` |  | 分类 |
| `required` | boolean |  | 是否强制更新 |

**返回**：{ok: true}。

### `files_rescan` 重新扫描客户端文件（写）

**用途**：后台重新扫描整个客户端目录并重算哈希（85MB 的 PVF 与大量 NPK，耗时较长），立即返回；用 files_status 查看进度。手动替换了磁盘文件后使用。

**参数**：无

**返回**：{ok: true}（立即返回）。

**注意**：扫描期间 files_status.scanning=true。

## PVF

### `pvf_list` 列出 PVF 目录（只读）

**用途**：列出 Script.pvf 某目录下的子目录与文件（路径小写、正斜杠）。文件带 pending（待应用操作 upsert/delete），只存在于待应用变更中的新文件带 added=true。dir 为空表示根目录，如 equipment/character/swordman。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `dir` | string |  | PVF 内目录 |
| `q` | string |  | 文件名包含的关键字 |
| `offset` | integer，0~1000000，默认 0 |  | 文件列表跳过条数 |
| `limit` | integer，1~2000，默认 500 |  | 文件列表返回条数 |

**返回**：{dir, dirs[子目录名], files{total, offset, limit, hasMore, items[{name, path, size, pending, added?}]}}。

**注意**：单个目录最多列出约 5000 个文件。

### `pvf_search` 搜索 PVF 路径（只读）

**用途**：按路径子串搜索 PVF 文件（不区分大小写），返回 [{path, size}]。按内容查物品/任务请用 pvf_search_items / pvf_search_quests。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `q` | string | 是 | 路径关键字，如 .chr 或 swordman |
| `limit` | integer，1~2000，默认 200 |  | 最多返回条数 |

**返回**：{total, items[{path, size}]}。

### `pvf_read` 读取 PVF 文件（只读）

**用途**：读取 PVF 内文件文本。普通脚本按 CP949 解码，路径含 .chn. 的中文字符串文件（*.chn.str）按 GBK。pending=true 且有待应用变更时返回待应用版本（只存在于待应用新增中的文件必须加 pending=true）。二进制文件 content 为 null。大文件用 offset/maxChars 分段读取。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `path` | string | 是 | PVF 内路径，如 character/swordman/swordman.chr |
| `pending` | boolean，默认 false |  | 读取待应用版本 |
| `charset` | string：`CP949` / `GBK` |  | 指定编码（缺省按文件类型） |
| `offset` | integer，0~2147483647，默认 0 |  | 起始字符位置 |
| `maxChars` | integer，1~90000，默认 50000 |  | 最多返回字符数 |

**返回**：{path, source（pvf|pending）, exists, deleted, binary, charset, size, sha256, content, hasPending, pendingOp, pendingNote, totalChars, offset, truncated, nextOffset}。

**注意**：content 为分段后的文本；要整体修改必须读完全部分段再拼接。

### `pvf_resolve_string` 解析 PVF 字符串链接（只读）

**用途**：把 PVF 中的字符串链接（如 <3::name_xxx> 形式）解析为文本。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `link` | string | 是 | 字符串链接 |

**返回**：{link, text}。

### `pvf_write` 保存 PVF 修改（待应用）（写）

**用途**：把文本修改保存为待应用变更（Script.pvf 不动，玩家无感知）；同一路径多次保存覆盖，与原文件相同时自动撤销（unchanged=true）。content 必须是完整文件内容（先 pvf_read 读出再改）。CP949 脚本中不能写简体中文（会返回 400 并指出行号），中文应写进 *.chn.str。保存后用 pvf_pending_diff 核对，再由用户决定何时 pvf_apply。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `path` | string，≤512 字 | 是 | PVF 内路径（新文件会新增） |
| `content` | string | 是 | 完整文件内容 |
| `charset` | string：`CP949` / `GBK` |  | 编码（缺省按文件类型） |
| `note` | string，≤255 字 |  | 备注 |

**返回**：{ok, path, unchanged, pending{…}, pendingCount}。

**注意**：PVF 应用 / 恢复执行中时返回 isError（409）。

### `pvf_delete` 标记删除 PVF 文件（待应用）（写）

**用途**：把文件标记为删除（应用时从 PVF 移除）。对只存在于待应用新增中的文件等于撤销新增。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `path` | string，≤512 字 | 是 | PVF 内路径 |
| `note` | string，≤255 字 |  | 备注 |

**返回**：同 pvf_write。

### `pvf_pending_list` 待应用变更列表（只读）

**用途**：全部待应用变更：count、conflicts（原文件在保存后又变了的数量）、applying（是否正在应用），items[path, op, charset, size, sha256, origSha256, note, updatedBy, updatedAt, existsInPvf, conflict]。

**参数**：无

**返回**：{count, conflicts, applying, items[…]}。

**注意**：其他管理员的变更也会一起被应用，应用前务必检查。

### `pvf_pending_diff` 待应用变更差异（只读）

**用途**：某个待应用变更与原文件的差异：kind modify/add/delete、行数增减、unified 统一差异文本。includeFull=true 时额外返回 original/modified 全文。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `path` | string，≤512 字 | 是 | PVF 内路径 |
| `includeFull` | boolean，默认 false |  | 返回原文与新文全文 |
| `maxChars` | integer，1~90000，默认 50000 |  | unified 最多返回字符数 |

**返回**：{path, op, kind, binary, charset, originalSize, newSize, originalSha256, newSha256, conflict, note, updatedBy, updatedAt, unified, addedLines, removedLines, original?, modified?}。

### `pvf_pending_discard` 撤销待应用变更（写）

**用途**：撤销单个文件的待应用变更（不影响 PVF）。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `path` | string，≤512 字 | 是 | PVF 内路径 |

**返回**：{ok: true, pendingCount}。

### `pvf_apply` 一键应用 PVF（写 ⚠ ✔）

**用途**：后台任务：生成新 PVF 并校验 → 频道暂停接受连接 → 全服提示后断开所有在线玩家（先落库）→ 备份当前 PVF → 原子替换 → 重新加载 PVF 与目录、脚本代次 +1 → 刷新客户端清单（登录器下次启动会下载约 85MB 新 PVF）→ 恢复频道 → 清空已应用的变更。失败自动回滚。立即返回 taskId，用 pvf_apply_status 每秒轮询到 status 不是 running。有冲突时失败，除非 force=true。会踢下线所有玩家：必须先告知用户并取得同意，避开高峰期。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `force` | boolean，默认 false |  | 忽略冲突（原文件在保存后被改过）强制应用 |
| `confirm` | boolean，必须为 `true` | 是 | 确认执行：必须传 true。会断开所有频道的在线玩家并替换 Script.pvf，调用前请先向用户说明影响并取得同意 |

**返回**：{taskId, task{id, type, status, step, progress, …}}。

**注意**：没有待应用变更返回 isError；已有任务在执行返回 isError。

### `pvf_apply_status` PVF 任务状态（只读）

**用途**：PVF 应用/恢复任务状态：status running/success/failed、step 当前步骤、progress 0~100、error、rolledBack、backup 备份文件名、result（变更数、断开人数、新清单版本）、logs 步骤日志。id 省略时返回最近一个任务。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | string |  | 任务 id（pvf_apply / pvf_restore_backup 返回的 taskId） |

**返回**：{busy, task{id, type, status, step, progress, operator, startedAt, finishedAt, error, rolledBack, backup, result{changes, entries, modified, added, deleted, size, kicked, manifestBefore, manifestVersion, restoredFrom}, logs[{time, message}]}|null}。

### `pvf_backups` PVF 备份列表（只读）

**用途**：data/pvf-backups 下的 PVF 备份（每次应用前自动备份，最多保留 5 份，新的在前）：name、size、createdAt。

**参数**：无

**返回**：{dir, items[{name, size, createdAt}]}。

### `pvf_restore_backup` 从备份恢复 PVF（写 ⚠ ✔）

**用途**：用备份替换当前 Script.pvf，流程同一键应用（断开所有玩家、先备份当前文件所以可撤销、替换、重载、刷新清单）。待应用变更不清空，恢复后多半显示冲突。返回 taskId，用 pvf_apply_status 轮询。会踢下线所有玩家，必须先取得用户同意。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `name` | string | 是 | 备份文件名，如 Script-20250101-120000.pvf（来自 pvf_backups） |
| `confirm` | boolean，必须为 `true` | 是 | 确认执行：必须传 true。会断开所有在线玩家并替换 Script.pvf，调用前请先向用户说明影响并取得同意 |

**返回**：{taskId, task}。

### `pvf_reload` 重新加载 PVF（写）

**用途**：从磁盘重新加载 Script.pvf 与静态目录并让脚本代次 +1，不断开玩家。只用于手动替换了磁盘上的 PVF 之后；正常修改请走 pvf_write + pvf_apply。

**参数**：无

**返回**：{ok, entries, catalogs}。

**注意**：任务执行中返回 isError。

### `pvf_search_items` 搜索物品（只读）

**用途**：在 PVF 物品目录中搜索：q 匹配名称或编号；可按分类、等级、稀有度过滤。返回 id、名称、分类、装备类型、需求等级、稀有度、穿戴槽、耐久、堆叠上限。物品详情用 pvf_get_item。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `q` | string |  | 名称关键字或物品编号 |
| `category` | string |  | 分类 key（见 pvf_item_categories） |
| `minLevel` | integer，0~200 |  | 最低需求等级 |
| `maxLevel` | integer，0~200 |  | 最高需求等级 |
| `rarity` | integer，0~10 |  | 稀有度：PVF [rarity] 值 0~10（通常 0 普通、1 高级、2 稀有、3 神器、4 史诗） |
| `page` | integer，1~100000，默认 1 |  | 页码 |
| `size` | integer，1~200，默认 30 |  | 每页条数 |

**返回**：{total, page, size, items[{id, name, category, equipType, minLevel, rarity, wearSlot, durability, stackLimit, iconImg, iconFrame, iconUrl}]}。

### `pvf_item_categories` 物品分类（只读）

**用途**：物品目录的分类列表：key、中文名、数量。用于 pvf_search_items 的 category 参数。

**参数**：无

**返回**：{total, items[{key, name, count}]}。

### `pvf_get_item` 物品详情（只读）

**用途**：物品完整定义：名称、说明、PVF 路径、种类、分类、装备类型、背包页签与槽位范围、任务物品、品级、价格、售价、可用职业、交易属性、能否分解/销毁等。要改物品属性时，用 path 字段 pvf_read 读取源文件。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | integer | 是 | 物品编号 |

**返回**：物品对象（见用途）。

**注意**：不存在返回 isError「物品不存在」。

### `pvf_search_quests` 搜索任务（只读）

**用途**：在 PVF 任务目录中搜索：q 匹配名称或编号。返回等级范围、职业、NPC、前置任务、奖励物品与经验等。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `q` | string |  | 名称关键字或任务编号 |
| `page` | integer，1~100000，默认 1 |  | 页码 |
| `size` | integer，1~200，默认 30 |  | 每页条数 |

**返回**：{total, page, size, items[{id, name, grade, type, minLevel, maxLevel, job, growType, npc, completeNpc, unused, event, preRequired, rewardType, rewards[{itemId, count}], expReward}]}。

### `pvf_list_dungeons` 副本列表（只读）

**用途**：PVF 副本目录：id、名称、路径、最低/基准等级、地图尺寸、是否有 Boss 房、门票物品、类型、远古/地狱/活动标记。q 匹配名称或编号。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `q` | string |  | 名称关键字或副本编号 |
| `offset` | integer，0~100000，默认 0 |  | 跳过条数 |
| `limit` | integer，1~500，默认 100 |  | 返回条数 |

**返回**：分页 {total, offset, limit, hasMore, items[…]}。

### `pvf_list_jobs` 职业与技能（只读）

**用途**：PVF 职业目录：职业编号 job、标签、名称、转职名称、默认技能。includeSkills=true（或指定 job）时返回该职业全部技能（编号、名称、需求等级、上限、SP 消耗、前置）。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `job` | integer，0~255 |  | 只看某个职业 |
| `includeSkills` | boolean |  | 返回技能列表（默认：指定 job 时 true，否则 false） |

**返回**：{total, items[{job, tag, name, growTypeNames, defaultSkills, skills[] | skillCount}]}。

## 门户

### `list_news` 门户公告列表（只读）

**用途**：门户公告（含未发布的），置顶在前、按创建时间倒序：id、标题、内容、分类、置顶、是否发布、作者、时间。

**参数**：无

**返回**：{total, items[{id, title, content, category, pinned, published, author, created_at, updated_at}]}。

### `create_news` 发布门户公告（写）

**用途**：新建门户公告（门户首页可见）。published=false 时保存为草稿。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `title` | string，≤128 字 | 是 | 标题（≤128 字） |
| `content` | string |  | 正文（可含换行） |
| `category` | string，≤16 字 |  | 分类，默认「公告」（如 公告 / 活动 / 更新） |
| `pinned` | boolean，默认 false |  | 置顶 |
| `published` | boolean，默认 true |  | 立即发布 |

**返回**：{ok: true}。

**注意**：新公告 id 可用 list_news 查。

### `update_news` 修改门户公告（写）

**用途**：修改公告，省略的字段不改。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | integer | 是 | 公告 id |
| `title` | string，≤128 字 |  | 标题 |
| `content` | string |  | 正文 |
| `category` | string，≤16 字 |  | 分类 |
| `pinned` | boolean |  | 置顶 |
| `published` | boolean |  | 发布 / 撤回为草稿 |

**返回**：{ok: true}。

### `delete_news` 删除门户公告（写 ⚠）

**用途**：永久删除公告。只想下线请用 update_news published=false。

**参数**：

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | integer | 是 | 公告 id |

**返回**：{ok: true}。

