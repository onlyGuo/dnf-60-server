# JS 协议脚本开发要点

权威来源：`get_script_typings`（= 资源 `dnf://scripts/dnf-api.d.ts`，带中文注释的完整 API 声明）与 `dnf://docs/SCRIPTS.md`、`SCRIPTS_ITEMS.md`、`SCRIPTS_DUNGEON.md`、`SCRIPTS_SOCIAL.md`、`PVF_CATALOGS.md`。本文只是速查，两者不一致时以它们为准。

脚本运行在 GraalJS（ECMAScript 最新版）中，保存在数据库 `scripts` 表，控制台或 MCP 保存后立即热更新，玩家不掉线。

## 1. 三种脚本

| 类型 | 定位 | 写法 |
|---|---|---|
| 协议 PROTOCOL | `(scope, cls, packetId)`：频道 `CHANNEL` cls=1、网关 `BRIDGE` cls=0、`UDP` | 定义 `function handle(s, pkt) { … }` |
| 公共库 LIBRARY | `name`，其他脚本 `require('name')` | `module.exports = { fn1, fn2 }` |
| 事件 EVENT | `name` 为事件名 | 定义 `function handle(s, ...args) { … }` |

内置事件：`channel.connect(s)`（下发 0:1）、`channel.disconnect(s)`、`bridge.connect(s)` / `bridge.disconnect(s)`、`packet.unhandled(s, pkt)`（没有协议脚本的包）、`udp.packet(null, peer, data)`、`server.start(null)`、`server.minute(null)`（每分钟）。

文件头元数据写在开头注释里（前 39 行，每项一行），便于和内置脚本保持一致：

```js
// @kind protocol
// @scope channel
// @cls 1
// @id 9
// @name RECOVER_STAMINA
// @title 金币解除虚弱
// @category 角色
// @desc 用途、请求格式、回包、失败码、参考来源（C# / A12）。
```

通过 MCP 创建时以工具参数（`kind`、`scope`、`cls`、`packetId`、`name`、`title`…）为准。

## 2. `handle(s, pkt)` 约定

```js
function handle(s, pkt) {
  const P = require('proto');
  if (!s.ch) { s.reply(P.C2S.RECOVER_STAMINA, writer().u8(0).u8(1)); return; }   // 未选角色
  const r = require('fatigue').recoverWithGold(s);                              // 业务逻辑放公共库
  if (!r.ok) { s.reply(P.C2S.RECOVER_STAMINA, writer().u8(0).u8(r.error)); return; }
  s.reply(P.C2S.RECOVER_STAMINA, writer().u8(1).u32(r.gold));                   // 命令应答 cls=1
  require('fatigue').sendStamina(s);                                            // 通知 cls=0
}
```

- **读请求**：`pkt.u8() / i8() / u16() / i16() / u32() / i32() / i64() / f32()`、`bytes(n)`、`rest()`、`fixedStr(n, 'GBK')`、`lenStr()`（u32 长度 + 串）、`shortStr()`、`cstr()`、`skip(n)`、`seek(off)`、`peek(off)`、`hex()`、`cls()`、`id()`、`length()`。全部小端序，越界返回 0 / 空串，不抛异常。
- **上行载荷按 16 字节补零**（AES 块对齐），`pkt.remaining()` 不能用来判断字段是否存在，按协议固定长度读。
- **写回包**：`writer().u8(..).u16(..).u32(..).fixedStr(s, 20).lenStr(s).zero(n).bytes(b)`，可 `setU16(off, v)` 回填数量。
- **发送**：`s.reply(id, w)` 命令应答（cls=1）；`s.notify(id, w)` 通知（cls=0，服务端自动在尾部补 4 字节 0）；`s.send(cls, id, w)`；`s.raw(bytes)` 原始字节（自行组帧，如 `require('proto').zlibFrame(...)`）。
- **协议号常量**：`require('proto').C2S`（上行）、`.S2C`（下行通知）、`.BRIDGE`（网关）。新号先加到 `proto.js` 再引用。
- 抛出异常会被记录到实时日志（`category=script`，带脚本名与行号），本次处理中止，但已做的存档修改仍会落库。`assert(cond, msg)` 可用于提前中止。

## 3. 可用对象

| 对象 | 用途 |
|---|---|
| `s`（Session） | `id`、`scope`、`channelId`、`channelName`、`remoteIp`、`account`、`accountId`、`ch`、`isGm`、`data`（断线即丢的临时状态）；`send/notify/reply/raw/close`；`verifyLogin(user, secret)`、`login(accountId)`、`selectCharacter(id)`、`unselectCharacter()`、`flush()`；`setTimeout/setInterval/clearTimer/clearTimers`（会话线程、结束后自动落库） |
| `s.ch`（Character） | characters 表字段（camelCase：`level`、`exp`、`gold`、`sp`、`village`、`fatigueUsed`…）直接读写；子表 `items`（键 [space, slot]）、`skills`（[tree, skillId]）、`quests`（[questId]）、`dungeons`（[dungeonId]）是 RowSet：`get/has/put/remove/move/list/where/size`；`flags.has/get/set/remove/list(kind, id)`；`kv.get/set/has/remove/keys`（JSON 扩展存储，新进展不用改表） |
| `s.account`（Account） | `cera` 点券（账号级）、`ceraPoint`、`role`、`isGm`、`settings`、`kv` |
| `server` | `now`、`unix`、`online`、`generation`、`config`（serverName、publicIp、webUrl、channels[{id, port, name, type, maxUsers, users, host, enabled, running}]…，每次访问都是最新值）；`sessions()`、`session(id)`、`byCharacter(id)`、`byName(name)` 返回 RemoteSession；`broadcast(cls, id, data, channelId?)`；`post(sessionId, lib, fn, ...args)`；全局定时器；`sharedGet/sharedSet/sharedCompareAndSet`（跨线程内存共享，值经 JSON 复制）；`kvGet/kvSet`（持久化 server_kv）；`readDataFile(name)`（data/ 下 ini/etc）；`gameDay()`（06:00 日界线） |
| RemoteSession | 其他玩家的受限视图：基础信息、`send/notify/reply/raw`、`post(lib, fn, ...args)`（在对方线程执行，函数第一个参数是对方的 s）、`kick()` |
| `db` | `characters(accountId)`、`items(characterId, space)`、`nameExists`、`createCharacter`、`deleteCharacter`、`character(id)`；参数化 `query/queryOne/exec/insert(sql, ...params)`；`tx(fn)` 事务 |
| `pvf` | `exists/text/script/lst/string/resolve`；静态目录 `pvf.items`、`pvf.jobs`、`pvf.quests`、`pvf.dungeons`、`pvf.monsters`、`pvf.towns`、`pvf.rules`、`pvf.npcs`、`pvf.etc`（详见 `dnf://docs/PVF_CATALOGS.md`） |
| `util` | `random(min,max)`、`randomFloat()`、`chance(千分比)`、`gbk/fromGbk/utf8/hex/fromHex`、`zlib/unzlib`、`aesEncrypt/aesDecrypt`、`bytes(n)`、`concat(...)`、`clamp`、`unixNow/now` |
| `log` / `console` | `log.info/warn/error/debug(...args)`，输出到实时日志 `category=script` |
| `writer()` / `reader(bytes)` | 构造回包 / 解析嵌套结构 |
| `CLS` | `{NOTIFY: 0, COMMAND: 1}` |

## 4. 公共库与 require

- `require('库名')` 按 CommonJS 语义加载（支持循环引用），同一线程内缓存；任何脚本保存后代次 +1，各线程下次执行时清空缓存重新加载。
- 库之间互相引用时**在函数体里 require**（延迟引用），不要在模块顶层拿对方导出，否则循环依赖时会拿到不完整的 exports。
- 常用库：`proto`（协议号、帧工具）、`inventory`（背包：`addItem`、`removeItem`、`removeCount`、`countOf`、`addGold`、`sendFull`、`sendDelta`）、`charstats`、`charlist`、`skills`、`quests`、`exp`（`addExp`）、`town`、`fatigue`、`gm`（控制台/MCP 调用，签名固定 `fn(s|null, characterId, args)`）、`settings`、`tutorial`、`mail`，以及物品、副本、社交模块的库（`dungeon`、`party`、`trade`、`guild`、`auction`、`pvp`…）。完整列表在 dnf-api.d.ts 末尾的 `DnfLibraryName`。
- 新增库后，`gm_action` 可以直接调用 gm 库新增的函数（先 `update_script` 给 gm 库加导出）。

## 5. 存档自动落库

- 所有进展只通过 `s.ch` / `s.account` 的字段、行集合、flags、kv 修改。每次处理函数、定时器回调、库调用结束后，服务端自动把脏数据写回 MySQL，不需要手动保存。
- **不要用 `db.exec` 改当前在线角色的表**（`characters`、`character_items` 等）：内存存档会在下一次落库时覆盖你的修改。跨玩家修改用 `peer.post('库', '函数', ...)`。
- `s.data` 只放断线即可丢弃的界面状态（副本实例、翻牌状态、上次下发的列表）。
- 离线角色的修改由 Java 侧（控制台 / MCP 角色工具）直接改库，或写邮件让玩家上线后领取。

## 6. 线程模型

- 每个会话固定在一条业务线程（lane，默认 8 条），该会话的全部协议处理与定时器都在这条线程上串行执行，所以**同一会话内不需要加锁**，每条线程有独立的 JS 上下文。
- 只能修改**本会话**的 `s.ch`；读别人用 `server.sessions()` 的 RemoteSession，改别人用 `post`（异步投递到对方线程，不等待结果）。
- 跨线程共享用 `server.sharedGet/sharedSet/sharedCompareAndSet`（内存，重启丢失）或 `server.kvGet/kvSet`（持久化）。
- 单次执行超过 `dnf.script.timeout-ms`（默认 5000ms）会被中断并记 ERROR 日志；不要写长循环或阻塞调用。

## 7. 热更新

- `create_script` / `update_script` 保存后脚本仓库代次 +1：各线程下一次执行前丢弃已编译的处理函数与公共库缓存。正在执行的那一次不受影响。
- 每次保存生成新版本（`get_script_revisions`），可用 `get_script_revision` 取旧版源码再 `update_script` 回滚。
- `reset_script_to_builtin` 恢复随服务端发布的内置版本；改过的内置脚本不会在升级时被覆盖，需要手动合并（`get_script_builtin` 对比）。
- `update_script enabled=false` 停用：协议脚本停用后该协议变为「未实现」。
- 直接改了 `scripts` 表时用 `reload_scripts`。

## 8. 调试方法

1. `validate_script`：语法检查（不检查运行时错误）。
2. `eval_js`：在 0 号线程执行表达式，如 `require('proto').C2S.CHAT`、`pvf.items.get(1001).name`、`server.sessions().map(x => x.characterName)`；带 `sessionId`（来自 `list_sessions`）时在该玩家线程执行，`s` 为该会话，可查看 `s.ch.level`、`s.data`。修改会自动落库，谨慎使用。
3. `get_logs category=script level=WARN`：`log.*` 输出与脚本异常（含脚本名、行号）；`category=packet` 有协议收发记录（`dnf.channel.packet-log=true` 时）。
4. `list_scripts packetId=<号>` 看 `calls`、`errors`、`avgMicros`、`lastError`。
5. 未实现协议：`get_unhandled_packets` 与 `get_logs keyword=未实现协议`（带十六进制载荷）。
6. 本地开发可用集成测试 `FakeClient` 构造上行帧（`ProtocolFlowIT` 等），见 `dnf://docs/SCRIPTS.md` 第 6 节。
