# 服务器设置、DDNS 与频道

以 `dnf://docs/SERVER_CONFIG.md` 为准。服务器名称、对外地址、频道表保存在数据库（`server_settings`、`server_channels`），修改后**立即生效、不需要重启**；网关端口、UDP 端口、监听地址、Web 实际监听端口在 `application.yml`，修改需要重启服务端（MCP 不能改，`get_server_settings` 的 `readonly` 部分只读展示）。

## 1. 服务器设置（`get_server_settings` / `update_server_settings`）

| 字段 | 说明 |
|---|---|
| `serverName` | 服务器名称（登录器、门户、补丁 server.ini），≤64 字 |
| `publicHostMode` | `fixed` 固定 IPv4 / `ddns` 域名 |
| `publicHostValue` | IPv4（fixed）或域名（ddns） |
| `webPort` | 对外 Web 端口，只用于拼接默认对外 Web 地址，不改变实际监听端口 |
| `webUrl` | 对外 Web 地址；空串表示 `http://对外地址:webPort`（80 省略）。`/api/admin/mcp/info` 的 MCP 端点也用它拼接 |
| `publicIp`（只读） | 解析后的对外 IPv4；ddns 从未解析成功时为空串 |

对外 IP 的用途：网关 0x12 频道列表的 `char ip[16]`（频道无覆盖时）、登录器 `host` 与启动参数、补丁包 ini 的 `host=`。对外 Web 地址用于补丁包 ini 的 `url=`。

**内网 / 公网**：对外地址必须是玩家能访问到的地址。只给局域网玩家用时填局域网 IP；给公网玩家用时填公网 IP 或 DDNS 域名，并在路由器上转发网关端口（7000~7004）、全部频道端口、UDP 5063、Web 8080。

## 2. DDNS

- `ddns` 模式下每 60 秒（`dnf.ddns-refresh-ms`）把服务器和频道用到的域名解析为 IPv4（第一个 A 记录）并缓存。
- 解析失败时继续使用上次成功的 IP，并在实时日志（`category=system`）告警一次；原因变化时再告警。
- 从未解析成功时对外 IP 为空：网关下发空 IP，登录器登录接口返回 409「服务器对外地址尚未解析成功」。
- 保存设置、新建或修改频道时新域名立即解析；`resolve_ddns` 手动立即解析。Java DNS 缓存约 30 秒，域名记录变化后最多约 90 秒生效。

## 3. 频道（`list_channels` 等）

| 字段 | 说明 |
|---|---|
| `id` | 频道号 1~255（客户端以 `Channel N` 匹配映射，u8 传输），创建后不可改 |
| `port` | 监听端口，唯一，不能与网关端口、Web 端口冲突 |
| `name` | 显示名（≤32 字） |
| `type` | `normal` / `pvp`（决斗频道） |
| `maxUsers` | 最大人数（下发给客户端显示负载） |
| `hostMode` / `hostValue` | 地址覆盖：`inherit`（默认，继承服务器）/ `fixed` / `ddns` |
| `enabled` | 启用的频道在启动时监听；改为 false 立即停止并断开玩家 |
| `sortOrder` | 排序，决定网关下发顺序 |
| 运行状态 | `running`、`listeningPort`、`paused`（PVF 应用中暂停接受连接）、`error`（最近一次监听失败原因）、`connections`、`online`、`restartPending`（配置端口与实际监听端口不同） |

运行时行为：

- 新建且启用 → 立即监听。改端口 → 关闭旧端口（玩家先落库再断开）并监听新端口。改名称/类型/人数 → 原地生效。
- 停止 / 停用 → 关闭端口，每个会话先落库再断开，最多等 15 秒。
- 端口被占用时：新建/修改仍保存配置并返回 `warning`；`start_channel` / `restart_channel` 返回 isError「端口 N 监听失败…」。
- `start/stop/restart` 只改本次运行状态，不改 `enabled`；服务端重启后按 `enabled` 决定。
- 网关只下发 `running` 的频道；脚本 `server.config.channels` 包含全部频道。

## 4. 更换 IP / 域名的检查清单

1. 记录旧值：`get_server_settings`、`list_channels`（注意有地址覆盖的频道）。
2. `update_server_settings`；ddns 检查 `ddns.ip` 与 `ddns.error`。
3. `list_channels` 确认各频道 `host` 是新 IP；有覆盖的频道按需 `update_channel hostMode=inherit` 或改覆盖值。
4. 新地址对新连接立即生效，已在线玩家需重新登录；一般不需要重启频道。
5. 告诉用户：如果对外 Web 地址变了，旧补丁包里的 `server.ini` / `launcher.ini` 仍指向旧地址，玩家需要重新下载 `patch.zip` 或手动改 ini。
6. `get_logs category=system` 观察 DDNS 告警。

## 5. 补丁下载（只读了解）

| 地址 | 内容 |
|---|---|
| `/api/patch/info` | 服务器名称/地址、登录器与安装器的大小和 SHA-256、补丁文件清单（`files_set_meta category=patch` 的文件） |
| `/download/patch.zip` | 补丁安装器 + server.ini + 安装说明（主推） |
| `/download/patch-full.zip` | 离线完整补丁：补丁文件 + 登录器 + launcher.ini |
| `/download/launcher.exe`、`/download/installer.exe` | 原样分发 |
| `/download/agent-skill.zip` | 本技能包 |

客户端更新：登录器启动时按清单哈希比对，下载缺失或变化的文件。用 `files_*` 工具覆盖文件即发布更新（`files_status.version` 改变）。
