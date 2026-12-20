# 服务器信息配置与频道管理

服务器名称、对外地址、频道表保存在数据库中，在控制台修改后**立即生效**，不需要重启。
网关端口、UDP 端口、监听地址、Web 实际监听端口仍在 `application.yml` 中，修改后需重启。

## 数据表（`V5__server_config_pvf.sql`）

### `server_settings`（单行，`id = 1`）

| 列 | 说明 |
|---|---|
| `server_name` | 服务器名称（登录器、门户、补丁包 server.ini 中显示） |
| `host_mode` | 对外地址模式：`fixed` 固定 IPv4，`ddns` 域名 |
| `host_value` | 对外地址值：IPv4 或域名 |
| `web_port` | 对外 Web 端口（默认 8080），只用来拼接默认的对外 Web 地址，不改变实际监听端口 |
| `web_url` | 对外 Web 地址，留空时为 `http://对外地址:Web端口`（端口 80 省略） |
| `updated_by` / `updated_at` | 最后修改人与时间 |

### `server_channels`

| 列 | 说明 |
|---|---|
| `id` | 频道号，1~255（客户端用 `Channel N` 匹配 channel_info 映射，频道号以 u8 传输），不可修改 |
| `port` | 监听端口（唯一，不能与网关端口、Web 端口冲突） |
| `name` | 频道显示名（≤32 字） |
| `type` | `normal` 普通 / `pvp` 决斗频道 |
| `max_users` | 最大人数（下发给客户端显示负载） |
| `host_mode` / `host_value` | 地址覆盖：`inherit` 继承服务器（默认），`fixed` 固定 IPv4，`ddns` 域名 |
| `enabled` | 启用：启用的频道在启动时监听；改为 0 立即停止监听 |
| `sort_order` | 排序（小在前，相同按频道号），决定网关下发频道的顺序 |
| `remark` | 备注 |

### 初始化

- 数据库中没有 `server_settings` 行时（首次启动或刚升级到 V5），用 `application.yml` 初始化：
  `dnf.server-name`、`dnf.public-host`（IPv4 → fixed，否则 → ddns）、`dnf.public-web-url`、`server.port`；频道表从 `dnf.channel.list` 导入。
- 之后以数据库为准，`application.yml` 中这几项不再起作用。即使管理员删光了频道，重启也不会重新导入。
- `dnf.config-init: overwrite` 表示每次启动都用 `application.yml` 覆盖数据库（集成测试用，生产不要开）。

## 地址规则

| 用途 | 取值 |
|---|---|
| 网关 0x12 频道列表 `char ip[16]` | 频道最终对外 IP：频道地址覆盖优先，否则继承服务器 |
| 网关 0x01 服务器表 IP | 第一个运行中频道的最终对外 IP |
| 登录器 `/api/launcher/config` 的 `host`、`/api/launcher/login` 的 `host` 与启动参数 `99?host?port?…` | 服务器对外 IP |
| 补丁包 `server.ini` / `launcher.ini` 的 `url=` | 对外 Web 地址 |
| 补丁包 ini 的 `host=`、`/api/patch/info` 的 `host` | 服务器对外 IP |

ini 和接口里的地址**不再取自浏览器请求的 Host**，在服务器本机打开门户下载的补丁包也会写入正确的对外地址。

### DDNS

- `ddns` 模式下，服务端每 60 秒（`dnf.ddns-refresh-ms`，默认 60000）把服务器和各频道用到的域名解析为 IPv4（取第一个 A 记录）并缓存。
- 解析失败时继续使用上次成功的结果，并在实时日志中告警。持续失败只告警一次，原因变化时再告警。
- 从未解析成功时对外 IP 为空串：网关下发空 IP，登录器登录接口返回 409「服务器对外地址尚未解析成功」。
- 保存设置、新建或修改频道时，新域名会立即解析一次。也可以调用「立即解析」接口。
- Java 自带 DNS 缓存（默认 30 秒），所以域名记录变化后最多约 90 秒生效。

## 频道运行时

- 新建频道且启用 → 立即监听；修改端口 → 关闭旧端口（玩家落库后断开）并监听新端口；修改名称、类型、人数 → 原地更新，已连接的会话立即看到新值。
- 停止或停用 → 关闭监听端口，在每个会话的业务线程里**先落库再断开**，最多等 15 秒完成断线流程（断线事件、卸载角色、注销会话）。
- 端口被占用等监听失败时，状态的 `error` 字段为「端口 N 监听失败（可能已被其他程序占用或无权限）：原因」。新建或修改接口仍返回 200（配置已保存）并带 `warning`；`start`/`restart` 接口返回 409。
- `start`/`stop`/`restart` 只改变本次运行状态，不改 `enabled`。服务端重启后按 `enabled` 决定是否监听。
- PVF 一键应用期间频道会**暂停接受新连接**（`paused=true`）：端口不关闭，新连接建立后立即被关闭。

## 脚本侧（`server.config`）

每次访问都返回最新值：

```js
const cfg = server.config;
cfg.serverName        // 服务器名称
cfg.publicHostMode    // 'fixed' | 'ddns'
cfg.publicHostValue   // IPv4 或域名
cfg.publicIp          // 解析后的对外 IPv4
cfg.publicHost        // 兼容旧脚本，等于 publicIp
cfg.webUrl            // 对外 Web 地址
cfg.channels          // 全部频道（含停用/未运行），每项：
// { id, port, name, type, maxUsers, users, host（最终对外 IP）, enabled, running }
```

内置网关脚本 `bridge/0x09_CHANNEL_SCRIPT.js`、`bridge/0x11_CHANNEL_LIST.js`、`bridge/0x01_SERVER_TABLE.js` 只列出 `running` 的频道，IP 用 `channels[].host`。
数据库里没有被改过的内置脚本会在启动时自动升级到新版。改过的脚本需要在控制台对照新版手动合并（或「恢复内置版本」）。

## REST 接口（全部需要超级管理员 `@RequireRole(2)`，修改写审计日志）

错误统一为 `{"error": "中文原因"}`：参数错误 400，状态冲突或监听失败 409。

### `GET /api/admin/server/settings`

```json
{
  "serverName": "DNF 60 怀旧服", "publicHostMode": "ddns", "publicHostValue": "dnf.example.com",
  "webPort": 8080, "webUrl": "", "effectiveWebUrl": "http://dnf.example.com:8080",
  "publicIp": "1.2.3.4",
  "ddns": { "host": "dnf.example.com", "ip": "1.2.3.4", "resolvedAt": 1700000000000, "error": null, "errorAt": null },
  "updatedBy": "admin", "updatedAt": 1700000000000,
  "readonly": { "bridgePorts": [7000,7001], "loginBridgePort": 7001, "udpEnabled": true, "udpPort": 5063,
                "bindHost": "0.0.0.0", "httpPort": 8080, "note": "以上项目在 application.yml 中配置，修改后重启生效" },
  "restartRequired": ["bridgePorts", "udpPort", "bindHost", "httpPort"]
}
```

`ddns` 只在域名模式下有值。

### `PUT /api/admin/server/settings`

请求（字段可省略，省略即不改）：`{ "serverName", "publicHostMode": "fixed|ddns", "publicHostValue", "webPort", "webUrl" }`
校验：fixed 必须是 IPv4，ddns 必须是合法域名，webUrl 为空或以 `http(s)://` 开头。响应与 GET 相同。

### `POST /api/admin/server/settings/resolve`

立即解析全部 DDNS 域名。响应：`{ "ip": "服务器对外 IP", "mode", "host", "error": "服务器域名解析错误或 null", "resolutions": [ {host, ip, resolvedAt, error, errorAt} ] }`

### `GET /api/admin/server/channels`

返回数组，每项：

```json
{ "id": 11, "port": 7101, "name": "格兰之森 A", "type": "normal", "maxUsers": 1000,
  "hostMode": "inherit", "hostValue": "", "host": "1.2.3.4",
  "enabled": true, "sortOrder": 0, "remark": "",
  "running": true, "listeningPort": 7101, "paused": false, "error": null, "startedAt": 1700000000000,
  "connections": 3, "online": 2, "restartPending": false }
```

`connections` 是该频道的 TCP 会话数，`online` 是已选角色的会话数，`error` 是最近一次监听失败的原因。

### `POST /api/admin/server/channels`

请求：`{ "id"*, "port"*, "name", "type", "maxUsers", "hostMode", "hostValue", "enabled"(默认 true), "sortOrder"(默认排最后), "remark" }`
响应：频道对象；监听失败时额外带 `"warning": "配置已保存，但端口 … 监听失败…"`。

### `PUT /api/admin/server/channels/{id}`

请求字段同上，均可省略（省略即不改），`id` 不可修改。响应同上。

### `DELETE /api/admin/server/channels/{id}`

停止监听、断开玩家（先落库）并删除。响应：`{ "ok": true, "kicked": 2 }`

### `POST /api/admin/server/channels/{id}/start` | `/stop` | `/restart`

响应：频道对象（`stop` 额外带 `kicked`）。`start`/`restart` 监听失败时返回 409 `{"error":"端口 7101 监听失败（可能已被其他程序占用或无权限）：…"}`。

### 相关公开接口的变化

- `GET /api/launcher/config`：`serverName`、`serverUrl`、`host`（对外 IP）、`bridgePort` 来自服务器设置。
- `POST /api/launcher/login`：`host` 与 `args` 使用对外 IP。
- `GET /api/portal/status`：新增 `serverName`、`serverUrl`、`launcherAvailable`、`fullPatchAvailable`，`channels[]` 只含启用的频道，并新增 `type`、`running`。
- `GET /api/admin/dashboard` 的 `config`：新增 `serverName`、`publicHostValue`、`webUrl`，`publicHost` 为对外 IP，`channels[]` 新增 `enabled`、`running`。

## 补丁下载（与地址相关）

| 地址 | 内容 |
|---|---|
| `GET /api/patch/info` | `{ serverName, serverUrl, host, bridgePort, launcher:{size,sha256}, installer:{size,sha256}, installerAvailable, launcherAvailable, files:[{path,size,sha256}], size, manifestVersion }`，其中 `files` 是 game_files 中分类为 patch 的文件，exe 不存在时 `launcher`/`installer` 为 null |
| `GET /download/launcher.exe` | `launcher/dist/DNFLauncher.exe` 原样 |
| `GET /download/installer.exe` | `launcher/dist/DNFPatchInstaller.exe` 原样 |
| `GET /download/patch.zip`（主推） | `DNF60怀旧服补丁安装器.exe`（原样安装器）+ `server.ini`（UTF-16LE BOM：`[server] name= url= host=`）+ `安装说明.txt`（GBK） |
| `GET /download/patch-full.zip` | 离线完整补丁：修复文件 + `DNFLauncher.exe` + `launcher.ini`（UTF-16LE BOM，含 `[game] exe=DNF_test.exe`）+ `补丁说明.txt` |
| `GET /download/patch.exe` | 302 跳转到 `/download/patch.zip` |

服务端不再修改任何 exe，也不再把 zip 追加到安装器尾部（旧的自解压 overlay 已删除）。zip 在请求时流式生成，不缓存到磁盘。
旧版本在 `data/patch/` 下留下的 `patch-*.exe`、`patch-*.zip` 已不再使用，可以手动删除。
zip 内的中文文件名使用 UTF-8 编码（设置了 EFS 标志），Windows 10 资源管理器、7-Zip、Bandizip、WinRAR 都能正确显示。
