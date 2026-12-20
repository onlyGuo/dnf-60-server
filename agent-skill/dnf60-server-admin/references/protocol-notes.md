# 协议要点

以 `dnf://docs/SCRIPTS.md`（协议清单、选角下发顺序、与 C# / A12 的差异）为准。字节格式的第一依据是已在 DNF_test.exe 上逐包验证的 C# 服务端，其次是 A12 C++ 服务端（DNF60A12-Server）；两者冲突以 C# 为准，并在脚本 `@desc` 中注明。

## 1. 端口

| 服务 | 默认端口 | 说明 |
|---|---|---|
| 网关 BRIDGE | 7000~7004（`dnf.bridge.ports`，改动需重启） | 登录器 / 客户端先连这里拿频道表；登录器启动参数用 7001 |
| 频道 CHANNEL | 数据库 `server_channels`（如 7101、7200、10001、10002） | 游戏主连接，控制台 / MCP 可增删启停 |
| UDP | 5063（`dnf.udp.port`） | 副本内 P2P 中继，事件 `udp.packet` |
| Web | 8080 | 门户、控制台、REST、`/mcp` |

## 2. 帧格式（全部小端序）

### 网关

```
[u8 0][u8 id][u32 total][u32 0][u8 1] + body       total 含 11 字节头
```

上下行同一格式。下行 body 视协议用 AES-128-ECB（全 0 密钥，16 字节补零）和 / 或 zlib：例如 0x12 频道列表为 `zlib(AES(明文))`。

### 频道上行（客户端 → 服务端）

```
[u8 cls][u16 id][u32 total][u32 crc][u16 seq] + AES-128-ECB 密文（16 字节对齐）
```

- 密钥 `dnf.channel.aes-key`（默认 `0214799992158780`）；CRC 为 8 基表异或 CRC32，对 `[seq:2][明文]` 计算（`verify-checksum` 默认关闭）。
- 解密后的明文按 16 字节补零：**脚本不能用 `pkt.remaining()` 判断字段是否存在**。
- 少量 7 字节头的混淆上行帧也兼容。
- 频道上行命令 cls 一般为 1，脚本按 `(CHANNEL, cls, id)` 分发。

### 频道下行（服务端 → 客户端）

```
[u8 cls][u16 id][u32 total] + 混淆体                  total 含 7 字节头
```

- 混淆：每字节 `rotl8(b ^ 0xB5, 2)`（服务端自动完成，脚本只给明文）。
- **cls 0 = 通知**（`s.notify(id, …)`，服务端自动在尾部补 `notify-padding` 4 字节 0，防客户端下溢）；**cls 1 = 命令应答**（`s.reply(id, …)`，id 与上行命令号相同）。
- 角色列表等 zlib 帧由脚本自行组帧（`require('proto').zlibFrame(cls, id, plain)`，头 78 9C、不补尾 0），用 `s.raw` 发送。

## 3. 登录与进游戏流程

```
登录器 → POST /api/launcher/login（账号密码）→ 一次性票据
       → 启动 DNF_test.exe 99?host?7001?账号?票据?…

客户端 → 网关 7001：
  0x0B HANDSHAKE   → 0x0C  u32 0 + 32 字节密钥（全 0）
  0x05 AUTH        → 0x06  AES(32 字节状态块)，网关不校验账号
  0x09 CHANNEL_SCRIPT → 0x0A  频道映射脚本（"N <4::channel_info_cname_N>"）
  0x11 CHANNEL_LIST → 0x12  zlib(AES(u32 数量 + N×[char 名称[20]="Channel N", u32 最大人数, u32 当前人数, char IP[16], u32 端口]))
                            只列 running 的频道，IP 为频道最终对外 IP

客户端 → 频道端口：
  TCP 建立 → 事件 channel.connect 下发 0:1 频道信息
  1:1 LOGIN（u32 长度 + 账号 + u32 长度 + 票据/密码）→ s.verifyLogin → s.login → 回 1:1（成功首字节 1；失败回 {0} 并断开，日志「LOGIN 校验失败 账号=…：原因」）
  1:5 创建角色 / 1:6 删除角色
  1:4 SELECT_CHARACTER → 1:4 → 0:24 → 0:2 mode0 → 0:2 mode1 → 0:13 → 0:270 → 1:21 → 0:19 → 0:5 → 0:36 → 0:33 → 0:21 → 0:21 → 0:136 → 0:252
  之后城镇移动 1:37、切区域 1:38、聊天 1:17 …
```

客户端靠 `Channel N` 的数字匹配 0x0A 映射，所以频道号必须是 1~255 且在 0x0A 与 0x12 中一致（脚本自动处理）。

常见登录问题定位：网关能连但频道列表为空 → 没有 running 频道；选频道后连不上 → 0x12 中的 IP 不对（对外地址 / DDNS）或端口被防火墙挡；LOGIN 回失败 → 票据过期（`dnf.auth.ticket-ttl-seconds` 默认 300 秒）、账号封禁、密码错误。

## 4. cls 与协议号

| scope | cls | 方向 | 说明 |
|---|---|---|---|
| BRIDGE | 0 | 上/下 | 网关协议号：0x0B/0x0C 握手、0x05/0x06 认证、0x09/0x0A 频道脚本、0x11/0x12 频道列表、1 服务器组表 |
| CHANNEL | 1 | 上行 | 客户端命令（`proto.C2S`，A12 `ClientCommand` 命名，DNF_test.exe 特有的如 `USE_ETC_ITEM`=32、`SAVE_GAME_OPTION_2_CN`=235、`TELEMETRY_39/41/133`） |
| CHANNEL | 1 | 下行 | 命令应答（与上行同号） |
| CHANNEL | 0 | 下行 | 服务端通知（`proto.S2C`：0:1 频道信息、0:2 角色/外观、0:13/0:14 背包全量/增量、0:19 技能、0:21 任务、0:24 进区域、0:33 虚弱、0:36 疲劳、0:37 经验、0:252 GM 授权…） |
| UDP | — | — | 原始数据报，事件 `udp.packet(null, peer, data)` |

脚本定位：`get_script scope=CHANNEL cls=1 packetId=17`（聊天），`get_script scope=BRIDGE cls=0 packetId=17`（0x11 频道列表）。

## 5. 未实现协议怎么对照抓包

1. **收集**：没有脚本的包会记一条 WARN 日志「未实现协议 CHANNEL cls=1 id=N len=… 十六进制」，并由事件 `packet.unhandled` 按 `来源:cls:id` 计数（首次和每 100 次打印载荷）。用 `get_unhandled_packets` 看次数排名，`get_logs keyword=未实现协议` 看载荷。
2. **识别**：在 `proto.C2S` 中查协议号的名字（`eval_js code="Object.entries(require('proto').C2S).find(e => e[1] === N)"`），对照 `dnf://docs/SCRIPTS*.md` 的协议清单；没有名字时根据触发时机（玩家当时在做什么：开商店、强化、进副本）推测。
3. **拆载荷**：上行明文按 16 字节补零，先找出有意义的前缀长度；常见字段：u8 槽位/类型、u16 物品槽位、u32 物品编号 / 角色 id / NPC 编号、u32 长度 + GBK 串。与参考实现（C# `src/Logic/`、A12 `proto/*.h`）的结构体对照确定字段。
4. **回包**：先确定客户端是否等待应答（等待时界面会卡住 / 转圈）。不需要应答的心跳、遥测类协议写一个空 `handle` 静默处理即可。需要应答的按参考实现的字段顺序写 `s.reply(N, writer()…)`，并补充相关通知（如背包变化 0:14）。
5. **验证**：保存后让玩家重试，`get_logs category=packet keyword="cls=1 id=N "`（收发日志格式为 `← cls=1 id=N len=… 十六进制`）与 `category=script level=ERROR` 看收发与异常；`list_scripts packetId=N` 看 `calls` 与 `errors`。
6. **记录**：在 `@desc` 中写明请求格式、回包、失败码、参考来源与未确认之处。
