# MCP 与 Agent Skill

服务端内置一个 [MCP（Model Context Protocol）](https://modelcontextprotocol.io/specification/2025-06-18) 服务。**豆包**、**Workbuddy**、**Claude Code**、**Cursor** 等 AI Agent 接入后，可以用自然语言管理整个服务器：发装备与邮件、改角色等级与点券、状态与崩溃日志排查、服务器设置与频道、协议脚本热更新、数据库查询、客户端文件与 PVF 在线编辑、门户公告。配套的 Agent Skill `dnf60-server-admin` 提供操作守则与标准工作流。

> [!TIP]
> 想看最直观的**豆包 / Workbuddy 图文接入步骤与常用 GM 话术**？请先阅读 **[私有部署与 GM 指南 → 配置 MCP 用豆包直接管理 GM](/docs/deploy#配置-mcp-用豆包直接管理-gm)**，或直接前往控制台 **[MCP / Agent (`/admin/mcp`)](/admin/mcp)** 创建令牌。

## 端点与协议

| 项 | 取值 |
|---|---|
| 端点 | `<对外 Web 地址>/mcp`，例如 `http://dnf.example.com:8080/mcp`（控制台「MCP / Agent」显示当前值） |
| 规范版本 | `2025-06-18`，兼容客户端请求的 `2025-03-26`、`2024-11-05` |
| 传输 | Streamable HTTP：`POST /mcp`，JSON-RPC 2.0，响应一律 `application/json`（不使用 SSE 流） |
| 批量 | 支持 JSON 数组批量请求（`initialize` 不能放在批量里） |
| 会话 | `initialize` 响应头返回 `Mcp-Session-Id`，之后每个请求都必须带上；空闲 24 小时过期，服务端重启后客户端会自动重新握手 |
| 能力 | `tools`、`resources`、`prompts`；服务名 `dnf60-server` |
| 其他 | `GET /mcp` 返回 405；`DELETE /mcp` 带会话头结束会话 |

带 `Origin` 头的请求只接受本机（localhost / 127.0.0.1 / ::1）或与「服务器配置」的对外 Web 地址同主机的来源，否则 403（防 DNS 重绑定）。命令行与 IDE 类客户端不带 Origin，不受影响。

错误分两类：

- **协议错误**（JSON-RPC `error`）：解析失败 -32700、消息不合法 -32600、方法不存在 -32601、参数不合法 -32602（未知工具、缺少必填参数、类型不符、`confirm` 不是 `true`）、资源不存在 -32002、内部错误 -32603。
- **业务错误**（`tools/call` 结果 `isError: true`，文本为中文原因）：与控制台接口一致，例如「端口 7001 已被网关使用」「权限不足：当前 MCP 令牌是只读权限…」。

结果超过 100000 字符时截断；列表类工具都支持分页与过滤，长文本工具（`pvf_read`、`files_read_text`、`pvf_pending_diff`）支持 `offset` / `maxChars` 分段读取。

## 令牌

在控制台「MCP / Agent → 访问令牌」创建（超级管理员）。令牌形如 `dnfmcp_` + 40 位十六进制，**明文只在创建时显示一次**，库中只保存 SHA-256 与前缀。

| 权限 | 可调用 | 在控制器中的身份 |
|---|---|---|
| `readonly` 只读 | 只读工具（包括只读 SQL `db_query` 与崩溃日志查询），`tools/list` 也只列出只读工具 | 等同 GM（role 1） |
| `full` 完全 | 全部 **89** 个工具 | 等同超级管理员（role 2） |

- 名称 1~28 个字符（字母、数字、汉字、`_ . -`，唯一），有效期 1~3650 天或永不过期。
- 每个请求都按哈希查库校验：**停用、删除、过期立即生效**（下一个请求返回 401）。最后使用时间与 IP 约每分钟更新一次。
- 工具直接调用控制台的控制器方法，校验规则、在线玩家的处理方式、审计与控制台完全一致。审计日志的操作人记为 `mcp:<令牌名>`；令牌的账号 id 沿用创建人，所以「不能删除自己」等校验对令牌同样生效。

## 客户端配置

### 豆包 / Workbuddy / 通用 Streamable HTTP 客户端

在 **豆包（桌面端 / 智能体 MCP 插件）**、**Workbuddy**、**VS Code**、**Claude Desktop** 等支持 Streamable HTTP 的客户端中添加自定义 MCP 服务：

```json
{
  "mcpServers": {
    "dnf60": {
      "type": "http",
      "url": "http://你的服务器IP:8080/mcp",
      "headers": {
        "Authorization": "Bearer dnfmcp_xxxxxxxx"
      }
    }
  }
}
```

### Claude Code

```bash
claude mcp add --transport http dnf60 http://你的服务器IP:8080/mcp --header "Authorization: Bearer dnfmcp_xxxxxxxx"
```

添加后在 Claude Code 里输入 `/mcp` 查看连接状态。

### Cursor

写入 `~/.cursor/mcp.json`（全局）或项目的 `.cursor/mcp.json`：

```json
{
  "mcpServers": {
    "dnf60": {
      "url": "http://你的服务器IP:8080/mcp",
      "headers": { "Authorization": "Bearer dnfmcp_xxxxxxxx" }
    }
  }
}
```

只支持 stdio 的客户端可以使用 `npx mcp-remote http://…/mcp --header "Authorization: Bearer …"` 之类的桥接工具。控制台 **[MCP / Agent (`/admin/mcp`)](/admin/mcp)** 会自动填入当前端点，可粘贴令牌生成完整配置并一键复制。

### 用 curl 测试

```bash
URL=http://127.0.0.1:8080/mcp; TOKEN=dnfmcp_xxxxxxxx
# 1. 握手，记下响应头 Mcp-Session-Id
curl -si $URL -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"1"}}}'
SID=<上一步的 Mcp-Session-Id>
# 2. 通知已初始化
curl -s $URL -H "Authorization: Bearer $TOKEN" -H "Mcp-Session-Id: $SID" -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","method":"notifications/initialized"}'
# 3. 调用工具
curl -s $URL -H "Authorization: Bearer $TOKEN" -H "Mcp-Session-Id: $SID" -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"server_status","arguments":{}}}'
```

技能包的 `scripts/mcp.sh`、`scripts/mcp.ps1` 封装了这几步，没有 MCP 客户端时也能直接调用。

## 工具清单

共 **89** 个：只读 42 个、写 30 个、危险 17 个（`destructiveHint=true`：踢人、删除、任意代码 / SQL）。标 ✔confirm 的 9 个高风险工具要求参数 `confirm: true`（JSON Schema `const: true`），Agent 不能省略。

> [!NOTE]
> 每个工具的参数与返回值以 `tools/list` 的 `inputSchema` 为准，技能包 `references/mcp-tools.md` 有逐个说明。下表的「说明」截取自工具描述的第一句。

### 状态与审计

| 工具 | 名称 | 类型 | 说明 |
|---|---|---|---|
| `server_status` | 服务器状态 | 只读 | 仪表盘全部信息：运行时长、内存、TCP 会话数、在线角色数、账号/角色总数、网关与频道监听状态、业务线程、脚本统计（总数/代次/调用/错误）、PVF 加载状态、客户端文件清单版… |
| `list_sessions` | 在线会话列表 | 只读 | 列出当前 TCP 会话（网关 BRIDGE 与频道 CHANNEL）：会话 id、来源、端口、频道号、IP、连接/活跃时间、收发包数、业务线程、账号、角色、等级、职业。 |
| `kick_session` | 踢下线会话 | 写 · 危险 | 按会话 id 断开一个 TCP 连接（角色存档会先自动落库）。 |
| `broadcast_message` | 全服公告 | 写 | 向所有在线角色发送系统公告（调用公共库 gm.broadcast(null, message)），返回脚本结果。 |
| `get_logs` | 实时日志 | 只读 | 读取内存中的运行日志（最近 5000 条）：协议收发 packet、脚本输出与错误 script、系统 system、GM/MCP 操作 gm。 |
| `get_audit_log` | 审计日志 | 只读 | 后台操作审计（控制台与 MCP 的写操作都会记录，MCP 操作人为 mcp:<令牌名>）。 |
| `list_crash_reports` | 崩溃与诊断报告列表 | 只读 | 分页查询客户端自动上传的崩溃与诊断报告（触发方式 VEH / 异常退出 / 启动补传 / 手动上传、账号、角色、版本、异常摘要、时间）。 |
| `get_crash_report` | 崩溃报告详情 | 只读 | 按 id 查看完整崩溃堆栈（`plugins.log`）、自动解码后的 `DNF.trc` 跟踪日志、`launcher.log` 与关键客户端文件 SHA-256 校验结果。 |

### 服务器设置与频道

| 工具 | 名称 | 类型 | 说明 |
|---|---|---|---|
| `get_server_settings` | 服务器设置 | 只读 | 服务器名称、对外地址模式（fixed 固定 IPv4 / ddns 域名）与值、对外 Web 端口与地址、解析后的对外 IP、DDNS 解析状态、以及只能在 applicati… |
| `update_server_settings` | 修改服务器设置 | 写 | 修改服务器名称 / 对外地址 / 对外 Web 端口 / 对外 Web 地址，立即生效（网关下发的频道 IP、登录器 host、补丁 ini 都会使用新值）。 |
| `resolve_ddns` | 立即解析 DDNS | 写 | 立即解析服务器与各频道用到的全部 DDNS 域名，返回服务器对外 IP、错误与每个域名的解析结果。 |
| `list_channels` | 频道列表 | 只读 | 全部频道的配置与运行状态：id、端口、名称、类型（normal/pvp）、最大人数、地址覆盖、最终对外 IP、启用、排序、备注、running（是否在监听）、paused（PV… |
| `create_channel` | 新建频道 | 写 | 新建频道并（启用时）立即监听。 |
| `update_channel` | 修改频道 | 写 | 修改频道配置，省略的字段不改，频道号不可改。 |
| `delete_channel` | 删除频道 | 写 · 危险 · ✔confirm | 停止监听、断开该频道所有玩家（先落库）并删除配置。 |
| `start_channel` | 启动频道 | 写 | 开始监听频道端口（只改变本次运行状态，不改 enabled）。 |
| `stop_channel` | 停止频道 | 写 · 危险 · ✔confirm | 关闭频道监听端口，该频道所有玩家先落库再断开（最多等 15 秒）。 |
| `restart_channel` | 重启频道 | 写 · 危险 · ✔confirm | 停止后重新监听频道（断开该频道所有玩家，先落库）。 |

### 账号

| 工具 | 名称 | 类型 | 说明 |
|---|---|---|---|
| `list_accounts` | 账号列表 | 只读 | 分页查询账号：id、账号名、身份 role（0 玩家 / 1 GM / 2 超级管理员）、状态 status（0 正常 / 1 封禁）、封禁原因、点券 cera、代币券 cer… |
| `get_account` | 账号详情 | 只读 | 按账号 id 或账号名查询账号详情（含名下全部角色，包括已删除的，以及是否在线）。 |
| `create_account` | 创建账号 | 写 | 创建账号。 |
| `update_account` | 修改账号 | 写 | 修改账号字段（只传要改的）：status 1 封禁（立即踢下线并吊销登录票据）/ 0 解封、banReason、cera 点券、ceraPoint 代币券、maxSlots 角… |
| `reset_account_password` | 重置账号密码 | 写 | 重置账号密码并吊销其 Web 令牌与登录票据。 |
| `kick_account` | 踢下线账号 | 写 · 危险 | 断开该账号的所有游戏连接（存档先自动落库）。 |
| `delete_account` | 删除账号 | 写 · 危险 · ✔confirm | 永久删除账号（先断开其连接）。 |

### 角色

| 工具 | 名称 | 类型 | 说明 |
|---|---|---|---|
| `list_characters` | 角色列表 | 只读 | 分页查询角色：id、账号、角色名、职业 job、转职 growType、等级、经验、金币、SP、城镇/区域、疲劳、创建/最后登录时间、游戏时长、是否在线。 |
| `get_character` | 角色完整存档 | 只读 | 角色完整存档：characters 行（camelCase 字段）、物品 items（space/slot/itemId/count/upgrade…，space 0 主背包 … |
| `update_character` | 修改角色字段 | 写 | 修改角色主表字段（fields 中只放要改的）。 |
| `give_item` | 发放物品 | 写 | 给角色发物品（调用 gm.giveItem）：在线角色直接入包并推送； |
| `remove_item` | 删除物品 | 写 · 危险 | 删除角色某个格子的物品（调用 gm.removeItem）。 |
| `complete_quest` | 完成任务 | 写 | 完成角色的任务并发放奖励（调用 gm.completeQuest）。 |
| `send_mail` | 发送 GM 邮件 | 写 | 给角色发 GM 邮件（可附金币与一个物品）。 |
| `gm_action` | 调用 GM 库函数 | 写 · 危险 | 调用公共库 gm 导出的任意函数：gm.<action>(s\|null, characterId, args)。 |
| `kick_character` | 踢下线角色 | 写 · 危险 | 断开该角色所在的连接（存档先自动落库）。 |
| `delete_character` | 删除角色 | 写 · 危险 · ✔confirm | 软删除角色（先断开其连接； |
| `restore_character` | 恢复角色 | 写 | 恢复已软删除的角色，尽量还原原角色名（重名时保留带 # 的名字）。 |

### 协议脚本

| 工具 | 名称 | 类型 | 说明 |
|---|---|---|---|
| `list_scripts` | 脚本列表 | 只读 | 列出协议脚本（PROTOCOL：scope CHANNEL/BRIDGE/UDP + cls + packetId）、公共库（LIBRARY，require('名称')）与事件… |
| `get_script` | 读取脚本 | 只读 | 读取脚本源码与元数据。 |
| `get_script_builtin` | 读取内置版本 | 只读 | 读取脚本对应的内置（随服务端发布）版本源码，用于和当前版本对比或决定是否 reset_script_to_builtin。 |
| `validate_script` | 语法检查 | 只读 | 只做 JS 语法检查（不执行），返回诊断列表 [{line, column, endLine, endColumn, message}]，空数组表示通过。 |
| `create_script` | 新建脚本 | 写 | 新建协议/公共库/事件脚本，保存即热更新（玩家不掉线）。 |
| `update_script` | 修改脚本 | 写 | 修改脚本（只传要改的字段，类型不可改），保存即热更新并生成新版本（get_script_revisions 可查历史）。 |
| `delete_script` | 删除脚本 | 写 · 危险 | 删除脚本（版本历史一并删除）。 |
| `get_script_revisions` | 脚本版本历史 | 只读 | 脚本的历史版本列表（版本号、修改人、时间、备注、修订 id）。 |
| `get_script_revision` | 读取历史版本 | 只读 | 按修订 id 读取历史版本源码（回滚时把它作为 content 传给 update_script）。 |
| `reset_script_to_builtin` | 恢复内置版本 | 写 | 把脚本内容恢复为内置版本（生成新版本，可从历史找回当前内容），立即热更新。 |
| `reload_scripts` | 重新加载全部脚本 | 写 | 从数据库重新加载全部脚本并让代次 +1（各业务线程下次执行时丢弃已编译的处理函数与公共库缓存）。 |
| `eval_js` | 执行 JS 代码 | 写 · 危险 | 在服务端执行一段 JS（可访问 server/db/pvf/util/require/log，返回最后一个表达式的值的字符串形式）。 |
| `get_script_typings` | 脚本 API 类型声明 | 只读 | 返回协议脚本 API 的 TypeScript 类型声明 dnf-api.d.ts（中文注释：PacketReader/PacketWriter、Session s、存档 s.… |
| `get_unhandled_packets` | 未实现协议统计 | 只读 | 读取事件脚本 packet.unhandled 统计的未实现协议（按 来源:cls:id 去重计数，按次数降序），并标出现在是否已有对应协议脚本。 |

### 数据库

| 工具 | 名称 | 类型 | 说明 |
|---|---|---|---|
| `db_list_tables` | 数据表列表 | 只读 | 当前库的全部表：表名、估算行数 approxRows、占用字节、注释、更新时间。 |
| `db_describe_table` | 表结构 | 只读 | 表的列定义（列名、类型、可空、键、默认值、extra、注释）与 CREATE TABLE 语句。 |
| `db_browse_table` | 浏览表数据 | 只读 | 分页浏览表数据：filters 为 {列名: 值} 等值筛选，search 对文本与整数列做 LIKE，orderBy/orderDir 排序。 |
| `db_query` | 只读 SQL 查询 | 只读 | 执行一条只读 SQL（SELECT / SHOW / DESCRIBE / DESC / EXPLAIN / WITH 开头），在只读事务中执行，任何写操作都会被数据库拒绝。 |
| `db_execute` | 执行写 SQL | 写 · 危险 · ✔confirm | 执行任意单条 SQL（INSERT / UPDATE / DELETE / DDL …），写审计日志，返回 {type:update, affected} 或结果集。 |

### 客户端文件

| 工具 | 名称 | 类型 | 说明 |
|---|---|---|---|
| `files_status` | 客户端文件状态 | 只读 | 客户端文件根目录、是否正在扫描及进度、清单版本 version、最后扫描时间、文件数、总大小、补丁文件数（category=patch）。 |
| `files_list` | 列出客户端目录 | 只读 | 列出客户端目录内容（目录在前）：名称、路径、是否目录、子项数 / 大小、修改时间、SHA-256、分类（resource 普通资源 / patch 补丁修复文件 / ignor… |
| `files_read_text` | 读取客户端文本文件 | 只读 | 读取 ≤1MB 的文本文件（ini/cfg/txt/xml 等），默认按 GBK 解码。 |
| `files_write_text` | 写入客户端文本文件 | 写 | 用指定编码（默认 GBK）写入文本文件（不存在则创建，目录自动创建），并刷新清单——玩家登录器下次启动会下载新文件。 |
| `files_upload_base64` | 上传客户端文件（Base64） | 写 | 上传一个文件（内容为 Base64，解码后 ≤20MB），写入 dir/name（同名覆盖，原子替换）并刷新清单 = 发布更新。 |
| `files_delete` | 删除客户端文件 | 写 · 危险 · ✔confirm | 删除文件或整个目录（递归），并从清单移除。 |
| `files_rename` | 重命名 / 移动客户端文件 | 写 | 把文件或目录从 from 移到 to（目标不能已存在），并刷新两处清单。 |
| `files_mkdir` | 新建客户端目录 | 写 | 创建目录（含中间目录）。 |
| `files_set_meta` | 设置文件分类 | 写 | 设置文件分类与强制更新标记：category=resource 普通资源 / patch 补丁修复文件（列入在线安装器下载并打进离线完整补丁）/ ignore 不分发； |
| `files_rescan` | 重新扫描客户端文件 | 写 | 后台重新扫描整个客户端目录并重算哈希（85MB 的 PVF 与大量 NPK，耗时较长），立即返回； |

### PVF

| 工具 | 名称 | 类型 | 说明 |
|---|---|---|---|
| `pvf_list` | 列出 PVF 目录 | 只读 | 列出 Script.pvf 某目录下的子目录与文件（路径小写、正斜杠）。 |
| `pvf_search` | 搜索 PVF 路径 | 只读 | 按路径子串搜索 PVF 文件（不区分大小写），返回 [{path, size}]。 |
| `pvf_read` | 读取 PVF 文件 | 只读 | 读取 PVF 内文件文本。 |
| `pvf_resolve_string` | 解析 PVF 字符串链接 | 只读 | 把 PVF 中的字符串链接（如 <3::name_xxx> 形式）解析为文本。 |
| `pvf_write` | 保存 PVF 修改（待应用） | 写 | 把文本修改保存为待应用变更（Script.pvf 不动，玩家无感知）； |
| `pvf_delete` | 标记删除 PVF 文件（待应用） | 写 | 把文件标记为删除（应用时从 PVF 移除）。 |
| `pvf_pending_list` | 待应用变更列表 | 只读 | 全部待应用变更：count、conflicts（原文件在保存后又变了的数量）、applying（是否正在应用），items[path, op, charset, size, s… |
| `pvf_pending_diff` | 待应用变更差异 | 只读 | 某个待应用变更与原文件的差异：kind modify/add/delete、行数增减、unified 统一差异文本。 |
| `pvf_pending_discard` | 撤销待应用变更 | 写 | 撤销单个文件的待应用变更（不影响 PVF）。 |
| `pvf_apply` | 一键应用 PVF | 写 · 危险 · ✔confirm | 后台任务：生成新 PVF 并校验 → 频道暂停接受连接 → 全服提示后断开所有在线玩家（先落库）→ 备份当前 PVF → 原子替换 → 重新加载 PVF 与目录、脚本代次 +1… |
| `pvf_apply_status` | PVF 任务状态 | 只读 | PVF 应用/恢复任务状态：status running/success/failed、step 当前步骤、progress 0~100、error、rolledBack、ba… |
| `pvf_backups` | PVF 备份列表 | 只读 | data/pvf-backups 下的 PVF 备份（每次应用前自动备份，最多保留 5 份，新的在前）：name、size、createdAt。 |
| `pvf_restore_backup` | 从备份恢复 PVF | 写 · 危险 · ✔confirm | 用备份替换当前 Script.pvf，流程同一键应用（断开所有玩家、先备份当前文件所以可撤销、替换、重载、刷新清单）。 |
| `pvf_reload` | 重新加载 PVF | 写 | 从磁盘重新加载 Script.pvf 与静态目录并让脚本代次 +1，不断开玩家。 |

### PVF 目录

| 工具 | 名称 | 类型 | 说明 |
|---|---|---|---|
| `pvf_search_items` | 搜索物品 | 只读 | 在 PVF 物品目录中搜索：q 匹配名称或编号； |
| `pvf_item_categories` | 物品分类 | 只读 | 物品目录的分类列表：key、中文名、数量。 |
| `pvf_get_item` | 物品详情 | 只读 | 物品完整定义：名称、说明、PVF 路径、种类、分类、装备类型、背包页签与槽位范围、任务物品、品级、价格、售价、可用职业、交易属性、能否分解/销毁等。 |
| `pvf_search_quests` | 搜索任务 | 只读 | 在 PVF 任务目录中搜索：q 匹配名称或编号。 |
| `pvf_list_dungeons` | 副本列表 | 只读 | PVF 副本目录：id、名称、路径、最低/基准等级、地图尺寸、是否有 Boss 房、门票物品、类型、远古/地狱/活动标记。 |
| `pvf_list_jobs` | 职业与技能 | 只读 | PVF 职业目录：职业编号 job、标签、名称、转职名称、默认技能。 |

### 门户

| 工具 | 名称 | 类型 | 说明 |
|---|---|---|---|
| `list_news` | 门户公告列表 | 只读 | 门户公告（含未发布的），置顶在前、按创建时间倒序：id、标题、内容、分类、置顶、是否发布、作者、时间。 |
| `create_news` | 发布门户公告 | 写 | 新建门户公告（门户首页可见）。 |
| `update_news` | 修改门户公告 | 写 | 修改公告，省略的字段不改。 |
| `delete_news` | 删除门户公告 | 写 · 危险 | 永久删除公告。 |

## 资源

| URI | 内容 |
|---|---|
| `dnf://server/overview` | 服务器概况（JSON）：名称与对外地址、在线人数、频道运行状态、脚本与 PVF 状态 |
| `dnf://scripts/dnf-api.d.ts` | 协议脚本 API 类型声明（与控制台 Monaco 使用的相同，末尾是当前全部公共库名称） |
| `dnf://docs/<文件名>` | 项目文档：`MCP.md`、`SCRIPTS.md`、`SCRIPTS_ITEMS.md`、`SCRIPTS_DUNGEON.md`、`SCRIPTS_SOCIAL.md`、`PVF_CATALOGS.md`、`PVF_EDITING.md`、`SERVER_CONFIG.md` |
| `dnf://skill/<路径>` | Agent Skill 文件：`SKILL.md`、`references/*.md`，没有安装技能的客户端也能读到操作守则 |
| 模板 `dnf://scripts/{id}` | 按脚本 id 读取协议脚本 / 公共库 / 事件脚本源码 |
| 模板 `dnf://pvf/{path}` | PVF 文件文本，如 `dnf://pvf/character/swordman/swordman.chr` |

## 提示词

| 名称 | 参数 | 流程 |
|---|---|---|
| `troubleshoot_login` 排查玩家无法登录 | `username`*、`symptom` | 账号状态 → 频道与对外地址 → DDNS → 残留会话 → 日志 → 审计，只读排查后给出结论与修复建议 |
| `add_protocol` 新增一个协议 | `packetId`*、`scope`、`description` | 查未实现统计与载荷 → 读 API 声明与文档 → 参考相近协议 → 写脚本并语法检查 → 用户确认后保存 → 看日志 |
| `modify_pvf_item` 修改 PVF 物品并应用 | `item`*、`change`* | 查物品 → 读 PVF → 保存为待应用 → 审阅差异 → 用户同意后一键应用 → 轮询 → 复核 |
| `handle_unhandled_packets` 处理未实现协议 | 无 | 统计并按次数排序，给出静默 / 实现 / 忽略的建议 |

## Agent Skill

技能包 `dnf60-server-admin` 由服务端公开提供：`GET /download/agent-skill.zip`（控制台「MCP / Agent → Agent Skill」有下载按钮）。

```text
dnf60-server-admin/
├─ SKILL.md                       技能说明：连接方式、能力总览、安全守则、标准工作流
├─ references/
│  ├─ mcp-tools.md                全部工具的参数、返回与注意事项
│  ├─ script-api.md               JS 协议脚本开发要点
│  ├─ protocol-notes.md           帧格式、登录流程、cls 与协议号、对照抓包
│  ├─ pvf-editing.md              PVF 编辑、应用、备份恢复
│  ├─ server-config.md            服务器设置、DDNS、频道、补丁下载
│  └─ troubleshooting.md          常见问题排查
└─ scripts/
   ├─ mcp.sh                      curl 版命令行调用
   └─ mcp.ps1                     PowerShell 版命令行调用
```

### 安装

放到个人技能目录 `~/.claude/skills/`（所有项目可用），或项目的 `.claude/skills/`（随仓库共享给团队）：

```powershell
# Windows
Invoke-WebRequest http://dnf.example.com:8080/download/agent-skill.zip -OutFile agent-skill.zip
Expand-Archive agent-skill.zip -DestinationPath $env:USERPROFILE\.claude\skills -Force
```

```bash
# macOS / Linux
curl -fsSLo /tmp/agent-skill.zip http://dnf.example.com:8080/download/agent-skill.zip
mkdir -p ~/.claude/skills && unzip -o /tmp/agent-skill.zip -d ~/.claude/skills
```

解压后应为 `~/.claude/skills/dnf60-server-admin/SKILL.md`。重启 Claude Code，当你提到这台 DNF 服务器的运维任务时技能会自动启用。

### 使用示例

> **你**：玩家 xiaoming 说登录器提示「账号或密码错误」，帮我查一下。
>
> **Agent**：调用 `get_account username=xiaoming`（账号存在，`status=1` 已封禁，原因「外挂」）→ `get_audit_log q=<账号 id>`（3 天前由 admin 封禁）→ 结论：账号被封禁，不是密码问题。如需解封，请确认后我调用 `update_account status=0`。

> **你**：给角色「剑魂小明」补发 10 瓶 HP 药剂。
>
> **Agent**：`list_characters q=剑魂小明`（id 12，在线）→ `pvf_search_items q=HP药剂` 找到物品编号与堆叠上限 → 向你确认「角色 12 / 物品 xxx / 数量 10」→ `give_item` → `get_character` 核对背包，报告结果。

> **你**：把物品 27000 的需求等级改成 30，今晚低峰期应用。
>
> **Agent**：`pvf_get_item id=27000` 取得路径 → `pvf_read` → 修改 `[minimum level]` → `pvf_write` 保存为待应用 → 把 `pvf_pending_diff` 的差异给你审阅，并用 `pvf_pending_list` 检查是否还有别人的变更 → 到时间先 `server_status` 报告在线人数，得到你明确同意后 `pvf_apply confirm=true` → 每 1~2 秒 `pvf_apply_status` 直到完成 → `pvf_get_item` 复核。

技能规定的守则（节选）：先读后写并报告「改前 → 改后」；会踢人的操作先报告影响范围并征得同意，不替用户确认；`db_execute` 前先用相同条件 `SELECT COUNT(*)` 预览；保存脚本后立即看错误日志；不回显密码、令牌与密码哈希。

## 安全建议

- **按需发令牌**：日常巡检、排查用 readonly；只有需要改动时才发 full，并设置有效期。每个人 / 每个 Agent 一个令牌，名称写清用途，审计日志才能区分。
- **readonly 也能读敏感数据**：`db_query` 可以读到 `accounts.password_hash`（BCrypt）、`mcp_tokens.token_hash` 等。不要把令牌发给不可信的人。
- **传输加密**：令牌放在 HTTP 头里。公网访问请在前面加 HTTPS 反向代理，并把「服务器配置」的对外 Web 地址设为 `https://…`；或者只在内网 / VPN 中开放 8080。
- **令牌泄露**：立即在控制台停用或删除，然后在审计日志中搜索 `mcp:<令牌名>` 核查它做过什么。
- **高风险操作**：`pvf_apply`、`pvf_restore_backup`、停止 / 重启 / 删除频道会断开在线玩家；`db_execute`、`eval_js`、`gm_action` 能绕过游戏规则直接改数据。在 Agent 客户端开启「每次调用前确认」，不要对这些工具设置自动批准。
- **在线存档**：在线玩家的存档在内存中，直接 `db_execute` 修改其角色表会被下一次落库覆盖；修改在线角色请用 `update_character`、`give_item` 等角色工具。