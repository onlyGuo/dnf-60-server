# MCP 服务（AI Agent 管理接口）

服务端内置一个 [MCP（Model Context Protocol）](https://modelcontextprotocol.io/specification/2025-06-18) 服务，**豆包**、**Workbuddy**、**Claude Code**、**Cursor** 等 AI Agent 接入后可以用自然语言管理整个服务器：发装备与邮件、改角色等级与点券、状态与崩溃日志排查、服务器设置与频道、协议脚本热更新、数据库、客户端文件、PVF、门户公告。

配套的 Agent Skill（操作守则与标准工作流）在 `agent-skill/dnf60-server-admin/`，服务端公开提供打包下载 `GET /download/agent-skill.zip`。

## 1. 协议

| 项 | 取值 |
|---|---|
| 规范版本 | `2025-06-18`（兼容客户端请求的 `2025-03-26`、`2024-11-05`） |
| 传输 | Streamable HTTP，端点 `POST /mcp`，JSON-RPC 2.0 |
| 响应 | 一律 `application/json`（不使用 SSE 流）；只有通知或响应、没有请求时返回 `202 Accepted` |
| 批量 | 支持 JSON 数组批量请求（`initialize` 不能放在批量里），响应为数组，通知没有对应项 |
| `GET /mcp` | 405（不提供服务端推送流） |
| `DELETE /mcp` | 带 `Mcp-Session-Id` 结束会话，返回 204 |
| 服务端信息 | `serverInfo.name = "dnf60-server"`，`capabilities = { tools: { listChanged: false }, resources: {}, prompts: {} }` |

### 会话与请求头

- `initialize` 的响应头带 `Mcp-Session-Id`（32 位十六进制），之后每个请求都必须带上，否则返回 400；会话不存在、已过期（空闲 24 小时）或属于其他令牌时返回 404，客户端应重新 `initialize`。会话只在内存中，服务端重启后会自动重新握手。
- `MCP-Protocol-Version` 头：有值但不在支持列表中时返回 400；没有时按兼容处理。
- 带 `Origin` 头时只接受本机（localhost / 127.0.0.1 / ::1）或与「服务器设置」的对外 Web 地址同主机的来源，否则 403（防 DNS 重绑定）。命令行与 IDE 类客户端不带 Origin，不受影响。

### 支持的方法

| 方法 | 说明 |
|---|---|
| `initialize` / `notifications/initialized` / `ping` | 握手、心跳 |
| `tools/list` | 工具清单，含 `inputSchema`（JSON Schema）与 `annotations`（`readOnlyHint` / `destructiveHint` / `idempotentHint` / `openWorldHint=false`）。readonly 令牌只列出只读工具 |
| `tools/call` | 执行工具，结果为 `content: [{type: "text", text: JSON}]` + `structuredContent`（对象；列表包装成 `{total, items, …}`） |
| `resources/list` / `resources/templates/list` / `resources/read` | 资源（见第 5 节） |
| `prompts/list` / `prompts/get` | 提示词（见第 6 节） |

### 错误

- **协议错误**（JSON-RPC `error`）：JSON 解析失败 -32700、消息不合法 -32600、方法不存在 -32601、参数不合法 -32602（未知工具、缺少必填参数、类型不符、未知参数、`confirm` 不是 `true`）、资源不存在 -32002、内部错误 -32603。
- **业务错误**（`tools/call` 结果 `isError: true`，`content[0].text` 为中文原因）：与控制台 REST 接口的 `{"error": "…"}` 相同，例如「端口 7001 已被网关使用」「账号已存在」「权限不足：当前 MCP 令牌是只读权限…」。
- 结果文本超过 100000 字符时截断，`structuredContent` 变为 `{truncated: true, totalChars, hint}`。列表类工具都支持分页/过滤，长文本工具（`pvf_read`、`files_read_text`、`pvf_pending_diff`）支持 `offset` / `maxChars`。

## 2. 鉴权与权限

请求头 `Authorization: Bearer <MCP 令牌>`。`/mcp` 不经过 Web 登录令牌拦截器，只认 MCP 令牌；令牌无效、停用、过期都返回 401（带 `WWW-Authenticate: Bearer`）。每个请求都会查库校验，停用或删除立即生效。

| 权限 | 可调用 | 在现有控制器中的身份 |
|---|---|---|
| `readonly` | 只读工具（`annotations.readOnlyHint = true`，包括 `db_query`），调用写工具返回 isError「权限不足」 | GM（role 1） |
| `full` | 全部工具 | 超级管理员（role 2） |

实现方式：工具直接调用控制台的控制器方法（`DashboardController`、`AccountAdminController`、`ServerAdminController`、`PvfAdminController` …），调用前把令牌身份放进本次请求的 `WebConfig.ATTR_TOKEN`。所以校验规则、在线玩家的处理方式（会话线程内改内存存档并落库）、审计日志与控制台完全一致：

- 审计日志 `audit_log.operator` 记为 `mcp:<令牌名>`，IP 为调用方 IP；脚本、公告、PVF 变更的「修改人」也是 `mcp:<令牌名>`。
- 控制器本身不写审计的写工具（`files_rescan`）由 MCP 层补写一条，动作为 `MCP <工具名>`，详情为参数 JSON。
- 写工具的调用与失败原因也写入实时日志（分类 `gm`）。
- 令牌的账号 id 沿用创建人：「不能修改自己的身份」「不能删除自己」等校验对该令牌同样生效。

额外的安全措施（控制台没有）：

- 高风险工具要求参数 `confirm: true`（JSON Schema `const: true`）：`pvf_apply`、`pvf_restore_backup`、`stop_channel`、`restart_channel`、`delete_channel`、`delete_account`、`delete_character`、`files_delete`、`db_execute`。
- `db_query` 只接受 `SELECT / SHOW / DESCRIBE / DESC / EXPLAIN / WITH` 开头的语句，并且在只读事务中执行后回滚，`WITH … DELETE` 之类的写语句也会被 MySQL 拒绝。
- `create_script` / `update_script` 保存前先做语法检查，有语法错误时拒绝保存（`allowErrors: true` 可强制）。

## 3. 令牌管理

下列接口需要超级管理员的 Web 登录令牌（控制台的令牌管理页面使用同一组接口）。令牌明文形如 `dnfmcp_` + 40 位十六进制，**只在创建时返回一次**；库中只保存 SHA-256（表 `mcp_tokens`，`V6__mcp.sql`）。

| 接口 | 说明 |
|---|---|
| `GET /api/admin/mcp/tokens` | 列表：`[{id, name, prefix, permission, createdBy, createdAt, lastUsedAt, lastUsedIp, expiresAt, expired, enabled}]`（不含明文） |
| `POST /api/admin/mcp/tokens` | 请求 `{name, permission: "readonly"|"full", expiresDays?}`，响应为上面的对象加 `token`（明文）。名称 1~28 个字符（字母、数字、汉字、`_ . -`，唯一）；`expiresDays` 1~3650，省略表示永不过期 |
| `PUT /api/admin/mcp/tokens/{id}` | 请求 `{enabled: true|false}`，启用 / 停用 |
| `DELETE /api/admin/mcp/tokens/{id}` | 删除 |
| `GET /api/admin/mcp/info` | 接入信息（见下） |

令牌的创建、启停、删除都写审计日志。`lastUsedAt` 约每分钟更新一次。

`GET /api/admin/mcp/info` 响应：

```json
{
  "endpoint": "http://dnf.example.com:8080/mcp",
  "protocolVersion": "2025-06-18",
  "supportedProtocolVersions": ["2025-06-18", "2025-03-26", "2024-11-05"],
  "serverName": "dnf60-server", "serverVersion": "1.2.14", "transport": "streamable-http",
  "tools": [ { "name": "server_status", "title": "服务器状态", "description": "…", "readOnly": true, "destructive": false } ],
  "resources": [ { "uri": "dnf://scripts/dnf-api.d.ts", "name": "…", "title": "…", "description": "…", "mimeType": "text/plain" } ],
  "resourceTemplates": [ … ],
  "prompts": [ { "name": "troubleshoot_login", "title": "排查玩家无法登录", "description": "…", "arguments": [ … ] } ],
  "skillDownload": "/download/agent-skill.zip",
  "clientConfigExamples": { "claudeCode": "claude mcp add …", "cursor": "{…}", "generic": "{…}" }
}
```

`endpoint` 由「服务器设置」的对外 Web 地址拼接 `/mcp`；`clientConfigExamples` 的三项都是可直接复制的字符串，`<token>` 处替换为令牌明文。

## 4. 客户端配置

### Claude Code

```bash
claude mcp add --transport http dnf60 http://dnf.example.com:8080/mcp --header "Authorization: Bearer dnfmcp_xxxxxxxx"
```

技能：下载 `http://dnf.example.com:8080/download/agent-skill.zip`，解压到 `~/.claude/skills/`（个人）或项目的 `.claude/skills/`，得到 `dnf60-server-admin/SKILL.md`。

### Cursor（`~/.cursor/mcp.json` 或项目 `.cursor/mcp.json`）

```json
{
  "mcpServers": {
    "dnf60": {
      "url": "http://dnf.example.com:8080/mcp",
      "headers": { "Authorization": "Bearer dnfmcp_xxxxxxxx" }
    }
  }
}
```

### 豆包 / Workbuddy / 通用（支持 Streamable HTTP 的客户端，如豆包桌面端、Workbuddy、VS Code、Claude Desktop）

```json
{
  "mcpServers": {
    "dnf60": {
      "type": "http",
      "url": "http://dnf.example.com:8080/mcp",
      "headers": { "Authorization": "Bearer dnfmcp_xxxxxxxx" }
    }
  }
}
```

只支持 stdio 的客户端可以用 `npx mcp-remote http://…/mcp --header "Authorization: Bearer …"` 之类的桥接工具。

### 用 curl 测试

```bash
URL=http://127.0.0.1:8080/mcp; TOKEN=dnfmcp_xxxxxxxx
# 握手，记下响应头 Mcp-Session-Id
curl -si $URL -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"1"}}}'
SID=<上一步的 Mcp-Session-Id>
curl -s $URL -H "Authorization: Bearer $TOKEN" -H "Mcp-Session-Id: $SID" -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","method":"notifications/initialized"}'
curl -s $URL -H "Authorization: Bearer $TOKEN" -H "Mcp-Session-Id: $SID" -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"server_status","arguments":{}}}'
```

技能包的 `scripts/mcp.sh`、`scripts/mcp.ps1` 封装了这几步。

## 5. 资源

| URI | 内容 |
|---|---|
| `dnf://server/overview` | 服务器概况（JSON）：仪表盘、服务器设置、频道、工具数量 |
| `dnf://scripts/dnf-api.d.ts` | 协议脚本 API 类型声明（与控制台 Monaco 使用的相同，末尾是当前全部公共库名称） |
| `dnf://docs/<文件名>` | `docs/` 下的文档：MCP.md、SCRIPTS.md、SCRIPTS_ITEMS.md、SCRIPTS_DUNGEON.md、SCRIPTS_SOCIAL.md、PVF_CATALOGS.md、PVF_EDITING.md、SERVER_CONFIG.md |
| `dnf://skill/<路径>` | Agent Skill 的 Markdown 文件（SKILL.md、references/*.md），没有安装技能的客户端也能读到操作守则 |
| 模板 `dnf://scripts/{id}` | 脚本源码 |
| 模板 `dnf://pvf/{path}` | PVF 文件文本，如 `dnf://pvf/character/swordman/swordman.chr` |

docs 与 agent-skill 在构建时由 `pom.xml` 的 `copy-mcp-content` 复制进 classpath（`mcp-docs/`、`agent-skill/`），运行时从 classpath 读取；classpath 中没有时（未重新构建）退回工作目录下的 `docs/`、`agent-skill/`。

## 6. 提示词

| 名称 | 参数 | 内容 |
|---|---|---|
| `troubleshoot_login` 排查玩家无法登录 | `username`*、`symptom` | 账号状态 → 频道与对外地址 → DDNS → 残留会话 → 日志 → 审计，只读排查后给出结论与修复建议 |
| `add_protocol` 新增一个协议 | `packetId`*、`scope`、`description` | 查未实现统计与载荷 → 读 API 声明与文档 → 参考相近协议 → 写脚本并 validate → 用户确认后 create_script → 看日志 |
| `modify_pvf_item` 修改 PVF 物品并应用 | `item`*、`change`* | 查物品 → pvf_read → pvf_write → pvf_pending_diff → 用户同意后 pvf_apply → 轮询 → 复核 |
| `handle_unhandled_packets` 处理未实现协议 | 无 | 统计并按次数排序，给出静默 / 实现 / 忽略的建议 |

## 7. 工具清单

共 **89** 个。「写」需要 full 令牌；「⚠」表示 `destructiveHint=true`（踢人、删除、任意代码/SQL）；「✔」表示需要 `confirm: true`。参数与返回的详细说明见 `agent-skill/dnf60-server-admin/references/mcp-tools.md`。

### 状态与审计

| 工具 | 用途 | 类型 |
|---|---|---|
| `server_status` | 仪表盘全部信息（在线、监听、线程、脚本、PVF、文件清单、配置） | 只读 |
| `list_sessions` | 在线 TCP 会话，按来源/频道/关键字过滤、分页 | 只读 |
| `kick_session` | 按会话 id 断开连接 | 写 ⚠ |
| `broadcast_message` | 全服公告（gm.broadcast） | 写 |
| `get_logs` | 内存实时日志，after/limit/level/category/keyword 过滤 | 只读 |
| `get_audit_log` | 审计日志分页查询 | 只读 |
| `list_crash_reports` | 客户端自动上传的崩溃与诊断报告分页查询（触发方式、账号、角色、版本、异常摘要） | 只读 |
| `get_crash_report` | 查看单条崩溃报告详情（`plugins.log` 堆栈、自动解码 `DNF.trc`、`launcher.log`、关键文件 SHA-256） | 只读 |

### 服务器设置与频道

| 工具 | 用途 | 类型 |
|---|---|---|
| `get_server_settings` | 名称、对外地址、Web 地址、DDNS 状态、需重启的只读项 | 只读 |
| `update_server_settings` | 修改名称 / 对外地址 / Web 端口与地址（立即生效） | 写 |
| `resolve_ddns` | 立即解析全部 DDNS 域名 | 写 |
| `list_channels` | 频道配置与运行状态 | 只读 |
| `create_channel` | 新建频道并监听 | 写 |
| `update_channel` | 修改频道（改端口/停用会断开该频道玩家） | 写 |
| `delete_channel` | 停止、断开玩家并删除频道 | 写 ⚠ ✔ |
| `start_channel` | 开始监听 | 写 |
| `stop_channel` | 停止监听并断开该频道玩家 | 写 ⚠ ✔ |
| `restart_channel` | 重启频道（断开该频道玩家） | 写 ⚠ ✔ |

### 账号

| 工具 | 用途 | 类型 |
|---|---|---|
| `list_accounts` | 账号分页查询 | 只读 |
| `get_account` | 账号详情（按 id 或账号名） | 只读 |
| `create_account` | 创建账号 | 写 |
| `update_account` | 封禁/解封、点券、栏位、邮箱、身份 | 写 |
| `reset_account_password` | 重置密码并吊销令牌 | 写 |
| `kick_account` | 断开账号全部连接 | 写 ⚠ |
| `delete_account` | 永久删除账号及其角色 | 写 ⚠ ✔ |

### 角色

| 工具 | 用途 | 类型 |
|---|---|---|
| `list_characters` | 角色分页查询（含已删除） | 只读 |
| `get_character` | 完整存档（在线读内存） | 只读 |
| `update_character` | 修改角色主表字段 | 写 |
| `give_item` | 发物品（gm.giveItem，离线进邮件） | 写 |
| `remove_item` | 删除某格物品 | 写 ⚠ |
| `complete_quest` | 完成任务（gm.completeQuest） | 写 |
| `send_mail` | 发 GM 邮件（金币 + 物品） | 写 |
| `gm_action` | 调用 gm 库任意导出函数 | 写 ⚠ |
| `kick_character` | 断开角色连接 | 写 ⚠ |
| `delete_character` | 软删除角色 | 写 ⚠ ✔ |
| `restore_character` | 恢复已删除角色 | 写 |

### 协议脚本

| 工具 | 用途 | 类型 |
|---|---|---|
| `list_scripts` | 脚本列表与运行统计 | 只读 |
| `get_script` | 读取源码（id / 库名 / 协议号定位） | 只读 |
| `get_script_builtin` | 读取内置版本 | 只读 |
| `validate_script` | 语法检查 | 只读 |
| `create_script` | 新建脚本（先语法检查，保存即热更新） | 写 |
| `update_script` | 修改脚本（先语法检查，保存即热更新） | 写 |
| `delete_script` | 删除脚本 | 写 ⚠ |
| `get_script_revisions` | 版本历史 | 只读 |
| `get_script_revision` | 读取历史版本源码 | 只读 |
| `reset_script_to_builtin` | 恢复内置版本 | 写 |
| `reload_scripts` | 从数据库重新加载全部脚本 | 写 |
| `eval_js` | 执行 JS 代码（可在指定会话线程） | 写 ⚠ |
| `get_script_typings` | API 类型声明 dnf-api.d.ts | 只读 |
| `get_unhandled_packets` | 未实现协议统计 | 只读 |

### 数据库

| 工具 | 用途 | 类型 |
|---|---|---|
| `db_list_tables` | 表列表 | 只读 |
| `db_describe_table` | 列定义与 DDL | 只读 |
| `db_browse_table` | 分页浏览、等值筛选、模糊搜索 | 只读 |
| `db_query` | 只读 SQL（只读事务） | 只读 |
| `db_execute` | 任意单条 SQL | 写 ⚠ ✔ |

### 客户端文件

| 工具 | 用途 | 类型 |
|---|---|---|
| `files_status` | 根目录、扫描进度、清单版本 | 只读 |
| `files_list` | 列目录（过滤、分页） | 只读 |
| `files_read_text` | 读文本文件（≤1MB，默认 GBK） | 只读 |
| `files_write_text` | 写文本文件并发布更新 | 写 |
| `files_upload_base64` | 上传文件（≤20MB）并发布更新 | 写 |
| `files_delete` | 删除文件或目录 | 写 ⚠ ✔ |
| `files_rename` | 重命名 / 移动 | 写 |
| `files_mkdir` | 新建目录 | 写 |
| `files_set_meta` | 设置分类（resource/patch/ignore）与强制更新 | 写 |
| `files_rescan` | 后台重新扫描并重算哈希 | 写 |

### PVF

| 工具 | 用途 | 类型 |
|---|---|---|
| `pvf_list` | 列 PVF 目录 | 只读 |
| `pvf_search` | 按路径搜索 | 只读 |
| `pvf_read` | 读文件文本（可读待应用版本） | 只读 |
| `pvf_resolve_string` | 解析字符串链接 | 只读 |
| `pvf_write` | 保存为待应用变更 | 写 |
| `pvf_delete` | 标记删除（待应用） | 写 |
| `pvf_pending_list` | 待应用变更列表 | 只读 |
| `pvf_pending_diff` | 变更差异 | 只读 |
| `pvf_pending_discard` | 撤销单个变更 | 写 |
| `pvf_apply` | 一键应用（踢下线所有玩家），返回任务 id | 写 ⚠ ✔ |
| `pvf_apply_status` | 应用 / 恢复任务状态 | 只读 |
| `pvf_backups` | 备份列表 | 只读 |
| `pvf_restore_backup` | 从备份恢复（踢下线所有玩家） | 写 ⚠ ✔ |
| `pvf_reload` | 从磁盘重新加载 PVF（不断开玩家） | 写 |
| `pvf_search_items` | 搜索物品 | 只读 |
| `pvf_item_categories` | 物品分类 | 只读 |
| `pvf_get_item` | 物品详情 | 只读 |
| `pvf_search_quests` | 搜索任务 | 只读 |
| `pvf_list_dungeons` | 副本列表 | 只读 |
| `pvf_list_jobs` | 职业与技能 | 只读 |

### 门户

| 工具 | 用途 | 类型 |
|---|---|---|
| `list_news` | 公告列表（含草稿） | 只读 |
| `create_news` | 发布公告 | 写 |
| `update_news` | 修改公告 | 写 |
| `delete_news` | 删除公告 | 写 ⚠ |

## 8. 安全建议

- **按需发令牌**：日常巡检、排查用 readonly；只有需要改动时才发 full，并设置有效期（`expiresDays`）。每个人 / 每个 Agent 一个令牌，名称写清用途，审计日志才能区分。
- **readonly 也能读敏感数据**：`db_query` 可以读 `accounts.password_hash`（BCrypt）、`mcp_tokens.token_hash` 等。不要把 readonly 令牌发给不可信的人。
- **传输加密**：令牌放在 HTTP 头中。公网访问请在前面加 HTTPS 反向代理，并把「服务器设置」的对外 Web 地址设为 `https://…`；或者只在内网 / VPN 中开放 8080。
- **令牌泄露**：立即在控制台停用或删除（下一个请求就会 401），然后用 `get_audit_log q=mcp:<令牌名>` 核查它做过什么。
- **高风险操作**：`pvf_apply`、`pvf_restore_backup`、停止/重启/删除频道会断开在线玩家；`db_execute`、`eval_js`、`gm_action` 能绕过游戏规则直接改数据。Agent 客户端最好开启「每次调用前确认」，不要对这些工具设置自动批准。
- **在线存档**：在线玩家的存档在内存中，直接 `db_execute` 修改其角色表会被下一次落库覆盖；修改在线角色请用 `update_character`、`give_item` 等角色工具。
- **备份**：大范围改库前先 `db_query` 导出相关行；PVF 应用前会自动备份（保留 5 份）。

## 9. 代码位置

| 文件 | 内容 |
|---|---|
| `mcp/McpController.java` | `/mcp` 端点：鉴权、会话、协议版本、JSON-RPC 分发 |
| `mcp/McpToolRegistry.java` | 工具注册、权限、参数校验、异常转 isError、截断、补写审计 |
| `mcp/tools/*Tools.java` | 各领域工具（调用现有控制器） |
| `mcp/McpResources.java`、`mcp/McpPrompts.java` | 资源与提示词 |
| `mcp/McpTokenService.java`、`mcp/McpAdminController.java` | 令牌与管理接口 |
| `mcp/McpContent.java` | docs 与 Agent Skill 的读取与打包 |
| `src/test/java/com/dnfcn/server/it/McpIT.java` | 集成测试 |
