# 服务说明

本服务是一套用 Java 从头重写的开源 DNF 国服 60 版本服务端（[GitHub: onlyGuo/dnf-60-server](https://github.com/onlyGuo/dnf-60-server)）：Java 负责网络、加解密、会话、存档、PVF 与 Web，**协议逻辑全部是可热更新的 JS 脚本**（GraalJS）。它同时支持 **2011 国服 A12 版本客户端（`DNF.exe`，默认激活）** 与 **进化之光 A5 版本客户端（`DNF_test.exe`）**，协议脚本、PVF 与分发目录按版本完全隔离，并提供 Windows 登录器与 macOS 一体化客户端支持。

这一页介绍整体架构、端口与组件、数据与持久化模型，以及玩家从下载补丁到进入游戏的完整流程。

## 架构总览

```text
玩家电脑：安装器 / 登录器 / macOS 客户端（HTTP 8080）、DNF.exe / DNF_test.exe（TCP 7000~7004、频道端口、UDP 5063）
   │
   ▼
【Netty】网关 / 频道 / UDP：拆帧 → AES-128-ECB 解密 → Packet（来源, cls, 协议号, 载荷）
【Spring Boot】门户 · 控制台 · REST 接口 · /mcp · 补丁下载 · 登录器接口
   │
   ▼
【业务线程】lane-0 … lane-7：每条线程一个 GraalJS 上下文，会话固定在一条线程上串行执行
   │
   ▼
【JS 脚本】协议脚本 handle(s, pkt) · 公共库 require() · 事件脚本
   ├─ 读写存档对象 s.ch / s.account
   ├─ 查询 PVF 静态目录 pvf.items / pvf.quests / pvf.dungeons …
   └─ 调用 server / db / util / log
   │
   ▼
【MySQL 8】处理结束自动落库（表结构由 Flyway 迁移管理）
```

一个上行包的完整路径：

1. **Netty 接收**：网关端口（7000~7004）、各频道端口、UDP 5063 分别由 Netty 监听。帧解码器按帧头切出完整帧（`FrameDecoders`）。
2. **Java 解包解密**：频道上行帧用 AES-128-ECB 解密（密钥 `dnf.channel.aes-key`），得到 `(来源, cls, 协议号, 序列号, 明文载荷)`。
3. **投递到会话线程**：每个会话在建立时被分配到负载最轻的一条业务线程（lane，默认 8 条，`dnf.channel.worker-lanes`），之后它的所有包、定时器都在这条线程上串行执行。
4. **执行 JS 协议脚本**：按 `(scope, cls, id)` 在脚本仓库中找到对应脚本，调用它的 `handle(s, pkt)`。没有脚本的包触发 `packet.unhandled` 事件并记录「未实现协议」日志。
5. **自动落库**：处理函数（或定时器回调）结束后，服务端把 `s.account`、`s.ch` 上所有被修改的字段、行、标志位、KV 一次性写回 MySQL。
6. **下行**：脚本用 `s.reply` / `s.notify` 发送明文，Java 自动加帧头、混淆后发出。

> [!TIP]
> 因为协议逻辑全在脚本里，修复一个协议、补一个功能通常只需要在控制台改一段 JS 并保存：保存即生效，在线玩家不掉线。脚本开发见「JS 协议脚本开发」一组文档。

## 端口与组件

| 服务 | 默认端口 | 配置位置 | 说明 |
|---|---|---|---|
| Web | 8080/tcp | `server.port` | 门户、管理控制台、REST 接口、MCP 端点 `/mcp`、补丁下载、登录器接口 |
| 网关 BRIDGE | 7000~7004/tcp | `dnf.bridge.ports` | 客户端先连这里握手、拿频道表；登录器启动参数使用 7001（没有 7001 时用第一个） |
| 频道 CHANNEL | 7101、7200、10001、10002/tcp（示例） | 数据库 `server_channels` | 游戏主连接；控制台「频道管理」可运行时新建、启停、删除 |
| UDP | 5063/udp | `dnf.udp.port` | NAT 探测与副本 P2P 中继，事件 `udp.packet` |
| MySQL | 3306/tcp | `spring.datasource.*` | 全部存档、脚本、配置、审计 |

主要组件：

| 组件 | 代码位置 | 作用 |
|---|---|---|
| 网络层 | `net/NettyServers`、`net/FrameDecoders`、`net/GameCrypto` | 监听、拆帧、AES 解密、下行混淆，频道运行时启停 |
| 会话 | `game/GameSession`、`game/SessionManager`、`game/Lane` | 会话、业务线程分配、定时器 |
| 脚本引擎 | `script/ScriptRuntime`、`script/ScriptStore` | GraalJS 上下文、脚本仓库、热更新、超时看门狗 |
| 脚本 API | `script/api/*` | `s`、`pkt`、`writer()`、`server`、`db`、`pvf`、`util` 的 Java 实现 |
| 存档 | `data/GameRepository`、`data/TrackedRow`、`data/RowSet` | 按需加载、脏字段跟踪、批量落库 |
| PVF | `pvf/PvfArchive`、`pvf/PvfService`、`pvf/catalog/*` | Script.pvf 读取、脚本解析、物品 / 任务 / 副本等静态目录 |
| PVF 编辑 | `pvf/PvfWriter`、`pvf/edit/*` | 待应用变更、一键应用、备份与恢复 |
| 更新分发 | `update/GameFileService`、`update/PatchService` | 多版本客户端文件清单与哈希、补丁包、Windows 登录器与 macOS DMG 下发 |
| 崩溃诊断 | `log/CrashReportService`、`web/admin/CrashAdminController` | 客户端闪退 VEH 堆栈、解码后 `DNF.trc` 与文件完整性自动回传收集 |
| 服务器配置 | `config/ServerConfigService` | 服务器名称、对外地址、DDNS、频道表、客户端激活版本切换 |
| Web | `web/*`、`web/admin/*` | 门户与控制台接口，`@RequireRole` 鉴权，审计 |
| MCP | `mcp/*` | AI Agent 管理接口（支持豆包 / Workbuddy / Cursor / Claude，共 89 个工具） |

技术栈：Java 27、Spring Boot 4.2、Netty、GraalJS（ECMAScript 最新版）、MySQL 8.4、Flyway；前端为 Vue 3.6 Vapor 模式 + Vite 8 + Monaco Editor；登录器与安装器为 .NET Framework 4.x WinForms。

## 数据与持久化模型

所有数据都在 MySQL 中，表结构由 Flyway 迁移（`src/main/resources/db/migration`）在启动时自动创建或升级。

| 迁移 | 表 |
|---|---|
| `V1__init.sql` | `accounts`、`account_settings`、`account_kv`、`characters`、`character_items`、`character_skills`、`character_quests`、`character_flags`、`character_dungeons`、`character_kv`、`character_relations`、`mails`、`server_kv`、`scripts`、`script_revisions`、`game_files`、`news`、`audit_log` |
| `V4__social.sql` | `guilds`、`guild_members`、`auctions`、`mentor_relations`、`character_pvp`、`trade_escrow` |
| `V5__server_config_pvf.sql` | `server_settings`、`server_channels`、`pvf_pending_edits` |
| `V6__mcp.sql` | `mcp_tokens` |
| `V7` ~ `V8` | `client_versions` 及多版本隔离字段（`ch12` 国服 A12 / `ch5` 进化之光 A5 脚本、PVF 与文件清单隔离） |
| `V9__crash_reports.sql` | `client_crash_reports`（客户端崩溃与诊断日志自动上传存储） |

### 存档对象

玩家选择角色时，服务端把这个角色的主表行和子表（物品、技能、任务、副本、标志位、KV）一次性载入内存，挂在会话上，脚本里就是 `s.ch`；账号是 `s.account`。

- **字段级脏跟踪**：`s.ch.level = 30` 这样的赋值只标记 `level` 一个字段；值没变时不标脏。
- **行集合**：物品、技能、任务、副本是按主键有序的行集合（`RowSet`），`put` / `remove` / `move` 都会被记录。
- **扩展存储**：`ch.kv` / `account.kv` 是 JSON KV，新功能需要持久化的进度不必改表。
- **自动落库**：每次协议处理、定时器回调、跨线程投递的库函数执行结束后，把脏数据写回 MySQL。写失败时保留脏标记，下次重试。
- **断线**：先执行断线事件脚本，再清理定时器、保存并卸载角色、注销会话。

> [!IMPORTANT]
> 在线角色的「真相」在内存里。直接 `UPDATE characters …` 修改在线角色会在下一次落库时被内存版本覆盖。控制台和 MCP 的角色工具会在该玩家的会话线程里修改内存存档；离线角色才直接改库。

### 内存中的共享数据

不需要持久化、但要跨会话共享的状态（组队、决斗房、城镇在场记录、未实现协议统计等）放在 `server.sharedGet/sharedSet`，值以 JSON 复制，服务端重启后清空；需要持久化的全局数据用 `server.kvGet/kvSet`（`server_kv` 表）。

### 配置在哪里

| 内容 | 位置 | 修改方式 |
|---|---|---|
| 服务器名称、对外地址、对外 Web 地址、频道表 | 数据库 `server_settings` / `server_channels` | 控制台「服务器配置」「频道管理」，立即生效 |
| 网关端口、UDP、绑定地址、Web 监听端口、AES 密钥、业务线程数 | `application.yml` | 修改后重启 |
| 数据库连接等私密配置 | `config/application-local.yml`（不进版本库）或环境变量 | 修改后重启 |
| 规则数据（分解、门票、PVP 频道…） | `data/*.etc`、`data/*.ini` | 脚本通过 `server.readDataFile` 读取 |
| 物品、任务、副本、技能等游戏数据 | `game-files/client/Script.pvf` | 控制台「PVF 管理」在线编辑并一键应用 |

## 玩家接入流程

```text
门户「下载」→ patch.zip（在线安装器 + server.ini）
  → 解压，运行安装器，选择原版客户端目录（或空目录）
  → 安装器请求 /api/patch/info，下载修复文件与登录器，逐个校验 SHA-256，写入 launcher.ini
  → 打开 DNFLauncher.exe
      → /api/update/manifest 取文件清单，本地计算哈希（带缓存），/api/update/check 得到差异
      → 下载缺失或变化的文件（Range 断点续传、SHA-256 校验）
      → POST /api/launcher/login 账号密码 → 一次性票据
      → 启动 DNF_test.exe 99?对外IP?7001?账号?票据?…
  → 客户端连接网关 7001：握手 0x0B → 认证 0x05 → 频道映射脚本 0x09 → 频道列表 0x11
  → 玩家选择频道，连接该频道端口：0:1 频道信息 → 1:1 LOGIN（校验票据）→ 选角 1:4 → 进入城镇
```

关键点：

- **地址来自服务器设置**：补丁包 `server.ini` 的 `url`、登录器的 `host`、网关下发的频道 IP 都取自控制台「服务器配置」，而不是浏览器请求的 Host，所以在服务器本机下载的补丁包也会写入正确的对外地址。
- **一次性票据**：登录器用账号密码换取票据（默认 300 秒有效，`dnf.auth.ticket-ttl-seconds`），客户端 LOGIN 时提交票据。
- **网关只下发运行中的频道**：频道 IP 为该频道的最终对外 IP（频道地址覆盖优先，否则继承服务器）；DDNS 模式下是定时解析出的 IPv4。
- **选角下发顺序**（按 C#）：1:4 → 0:24 → 0:2 mode 0（zlib）→ 0:2 mode 1 → 0:13 → 0:270 → 1:21 → 0:19 → 0:5 → 0:36 → 0:33 → 0:21（空）→ 0:21 → 0:136 → 0:252，之后与同频道玩家互换外观。

## 账号与权限

| 身份 | role | 能做什么 |
|---|---|---|
| 玩家 | 0 | 门户注册登录、个人中心、游戏 |
| GM | 1 | 进入控制台：仪表盘、会话、日志、账号、角色、公告、PVF 浏览、审计；游戏内 GM 命令 |
| 超级管理员 | 2 | 全部功能：服务器配置、频道、协议脚本、数据库、客户端文件、PVF 编辑与应用、MCP 令牌 |

首次启动时自动创建超级管理员 `admin`（`dnf.admin.username`），密码打印在启动日志中；也可以用 `dnf.admin.password` 指定。Web 登录令牌默认 12 小时有效（`dnf.auth.token-ttl-hours`）。

所有控制台写操作都写入审计日志（`audit_log`：操作人、IP、动作、对象、详情），MCP 调用记为 `mcp:<令牌名>`。
