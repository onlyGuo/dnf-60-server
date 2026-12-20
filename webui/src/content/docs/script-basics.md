# 脚本开发入门

服务端的协议逻辑全部由 JS 脚本实现，运行在 GraalJS（ECMAScript 最新版）中。脚本保存在数据库 `scripts` 表里，在控制台「协议管理」或通过 MCP 修改后**立即热更新**，在线玩家不掉线。

这一组文档按「入门 → 数据包 → 会话与存档 → 全局对象 → 公共库与事件 → 运行机制 → 调试 → 完整示例」的顺序展开。API 的权威定义是 `src/main/resources/scripts/_typings/dnf-api.d.ts`（控制台编辑器的补全就来自它，MCP 资源 `dnf://scripts/dnf-api.d.ts` 也是同一份），两者不一致时以它为准。

## 三种脚本

| 类型 | `kind` | 定位方式 | 写法 | 内置脚本目录 |
|---|---|---|---|---|
| 协议脚本 | `PROTOCOL` | `(scope, cls, 协议号)`，三者唯一 | 定义 `function handle(s, pkt) { … }` | `scripts/channel/`（频道）、`scripts/bridge/`（网关） |
| 公共库 | `LIBRARY` | 库名 `name`，唯一 | `module.exports = { … }`，其他脚本 `require('库名')` | `scripts/lib/` |
| 事件脚本 | `EVENT` | 事件名 `name`，每个事件一个脚本 | 定义 `function handle(s, ...args) { … }` | `scripts/event/` |

- `scope` 是包的来源：`CHANNEL`（频道端口）、`BRIDGE`（网关 7000~7004）、`UDP`。
- 协议脚本停用（`enabled=false`）后，该协议变回「未实现」。
- 公共库停用后 `require` 会抛出「找不到公共库」。

内置脚本文件名约定：频道协议 `1_4_SELECT_CHARACTER.js`（`cls_协议号_名称`），网关协议 `0x0B_HANDSHAKE.js`，公共库 `inventory.js`，事件 `channel.connect.js`。

## 文件头元数据

每个内置脚本开头用注释声明元数据（必须在前 39 行内，每项一行，格式 `// @键 值`）：

```js
// @kind protocol
// @scope channel
// @cls 1
// @id 9
// @name RECOVER_STAMINA
// @title 金币解除虚弱
// @category 角色
// @desc 在 NPC 处花金币解除虚弱（C# HandleRecoverStamina）。成功回 1:9：u8 1 + u32 剩余金币，再发 0:33；失败 {0, 1} 已满 / {0, 2} 金币不足。
```

| 键 | 说明 |
|---|---|
| `@kind` | `protocol` / `library` / `event`（必填，缺少时内置脚本会被跳过） |
| `@scope` | 协议来源：`channel`（默认）/ `bridge` / `udp` |
| `@cls` | 帧类型：频道上行一般为 `1`（默认），网关为 `0` |
| `@id` | 协议号 |
| `@name` | 协议名（如 `CHAT`）、库名（如 `inventory`）或事件名（如 `server.minute`） |
| `@title` | 中文名，显示在控制台列表里 |
| `@category` | 分类：账号、角色、物品、副本、社交、系统、公共库… |
| `@desc` | 用途、请求格式、回包、失败码、参考来源（C# / A12）与未确认之处 |
| `@enabled` | 写 `false` 时导入为停用状态 |

服务端启动时把数据库中缺失的内置脚本导入 `scripts` 表；**数据库中的版本从未被人改过**（内容哈希仍等于旧的内置哈希）时自动升级到新的内置版本。改过的脚本不会被覆盖，需要在控制台对照「内置版本」手动合并，或「恢复内置版本」。

在控制台新建的脚本，类型、来源、cls、协议号、名称等元数据填在新建对话框中，保存在数据库的列里；文件头注释仍然建议照写，便于阅读和导出。

## handle(s, pkt) 约定

```js
function handle(s, pkt) {
  const P = require('proto')
  if (!s.ch) {                                  // 还没选角色
    s.reply(P.C2S.RECOVER_STAMINA, writer().u8(0).u8(1))
    return
  }
  const r = require('fatigue').recoverWithGold(s)   // 业务逻辑放在公共库
  if (!r.ok) {
    s.reply(P.C2S.RECOVER_STAMINA, writer().u8(0).u8(r.error))
    return
  }
  s.reply(P.C2S.RECOVER_STAMINA, writer().u8(1).u32(r.gold))   // 命令应答 cls=1
  require('fatigue').sendStamina(s)                             // 通知 cls=0
}
```

- **参数**：`s` 是当前会话（[会话与存档](/docs/script-session)），`pkt` 是上行包读取器（[数据包读写](/docs/script-packets)）。事件脚本的参数随事件而定，见[公共库与事件](/docs/script-libs#内置事件)。
- **返回值**：被忽略。
- **定义方式**：脚本被包在 `(function (module, exports) { … })` 中执行，取顶层的 `handle` 函数；也可以写 `module.exports = { handle }`。没有 `handle` 时报错「没有定义 handle(s, pkt) 函数」。
- **作用域**：每个脚本有自己的函数作用域，顶层 `const` / `let` 不会和其他脚本冲突；顶层代码在脚本编译时执行一次（每条线程、每个代次一次），不要在顶层做有副作用的事。
- **异常**：抛出的异常被记录到实时日志（分类 `script`，带脚本名、行号与调用栈），本次处理中止，但**已经做出的存档修改仍会落库**。需要提前中止时可以 `assert(cond, '原因')`。
- **超时**：单次执行超过 `dnf.script.timeout-ms`（默认 5000ms）会被中断。

> [!TIP]
> 协议脚本只做「解析请求 → 调用公共库 → 回包」，业务规则放进公共库。这样 GM 工具、MCP、其他协议都能复用同一份逻辑，例如 `require('inventory').addItem(s, itemId, count)`。

## 帧格式

全部为小端序。Java 负责拆帧、解密和组帧，脚本只接触明文载荷。

### 网关（BRIDGE，7000~7004）

```text
[u8 0][u8 id][u32 total][u32 0][u8 1] + body        total 含 11 字节头
```

上下行同一格式，脚本按 `(BRIDGE, 0, id)` 分发。下行 body 视协议使用 AES-128-ECB（全 0 密钥、16 字节补零）和 / 或 zlib，例如 0x12 频道列表是 `zlib(AES(明文))`。

### 频道上行（客户端 → 服务端）

```text
[u8 cls][u16 id][u32 total][u32 crc][u16 seq] + AES-128-ECB 密文（16 字节对齐）
```

- 密钥 `dnf.channel.aes-key`（默认 `0214799992158780`）；CRC 默认不校验（`verify-checksum: false`）。少量 7 字节头的混淆上行帧也兼容。
- 解密后的明文**按 16 字节补零**：`pkt.remaining()` 不能用来判断某个字段是否存在，必须按协议的固定长度读取。

### 频道下行（服务端 → 客户端）

```text
[u8 cls][u16 id][u32 total] + 混淆体                  total 含 7 字节头
```

- 混淆：每字节 `rotl8(b ^ 0xB5, 2)`，由服务端完成。
- `cls 1` 为**命令应答**：`s.reply(id, …)`，`id` 与上行命令号相同。
- `cls 0` 为**通知**：`s.notify(id, …)`，服务端自动在尾部补 `dnf.channel.notify-padding`（默认 4）字节 0，防止客户端读越界。
- 角色列表等 zlib 帧由脚本自行组帧：`require('proto').zlibFrame(cls, id, plain)`（头 `78 9C`、不补尾 0），用 `s.raw(bytes)` 发送。

## cls 与协议号

| scope | cls | 方向 | 说明 |
|---|---|---|---|
| BRIDGE | 0 | 上 / 下 | 0x0B/0x0C 握手、0x05/0x06 认证、0x09/0x0A 频道映射脚本、0x11/0x12 频道列表、1 服务器组表 |
| CHANNEL | 1 | 上行 | 客户端命令，常量 `require('proto').C2S`（名称取 A12 `ClientCommand`） |
| CHANNEL | 1 | 下行 | 命令应答，与上行同号 |
| CHANNEL | 0 | 下行 | 服务端通知，常量 `require('proto').S2C`：0:1 频道信息、0:2 角色 / 外观、0:13 / 0:14 背包全量 / 增量、0:19 技能、0:21 任务、0:24 进区域、0:33 虚弱、0:36 疲劳、0:37 经验、0:252 GM 授权… |
| UDP | — | — | 原始数据报，事件 `udp.packet(null, peer, data)` |

文档与日志中的 `1:4`、`0:13` 写法即 `cls:id`。协议号一律用 `proto` 的常量，不要在脚本里写裸数字；新的协议号先加到 `proto.js` 再引用。

```js
const P = require('proto')
P.C2S.CHAT              // 17
P.S2C.ITEM_LIST         // 13，0:13 背包全量
P.BRIDGE.CHANNEL_LIST    // 0x11
Object.entries(P.C2S).find(([, v]) => v === 286)   // 按号反查名称
```

## 在控制台创建脚本

1. 「协议管理」→「新建」，选择类型（协议 / 公共库 / 事件），填写来源、cls、协议号、名称、中文名。对话框提供常用模板。
2. 编辑器有完整的类型提示：`s.`、`pkt.`、`writer().`、`server.`、`pvf.items.` 都能补全并显示中文说明；`require('库名').` 会列出该库的真实导出。
3. 停止输入 600ms 后服务端做语法检查，错误标在对应行。
4. `Ctrl+S` 保存（可填修改备注）。保存即生效：脚本仓库代次 +1，各业务线程在下一次执行前重新编译。
5. 打开「运行日志」面板观察 `log.*` 输出与异常；「历史版本」可以对比、回滚。

> [!NOTE]
> 编辑器会在模型最前面加一段隐藏的 JSDoc 头（`@param {Session} s`、`@param {PacketReader} pkt`），让 `handle` 的参数获得类型。它不显示、不计入行号、不会被保存。JSDoc 只附着到文件的第一条语句：如果 `function handle` 前面还有 `const x = require(...)` 这样的语句，请在 `handle` 上方手写 `@param` 注释。
