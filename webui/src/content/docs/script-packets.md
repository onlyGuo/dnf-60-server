# 数据包读写

上行包由 `PacketReader`（`handle` 的第二个参数 `pkt`）读取，下行包用 `writer()` 创建的 `PacketWriter` 构造。全部为**小端序**；字符串默认 **GBK** 编码。

## PacketReader：读取上行包

读取器内部有一个读取位置，每次读取后向后移动。**越界读取返回 0 或空字符串，不抛异常**，所以缺字段不会让脚本崩溃，但也不会提醒你——按协议的固定长度读取，并在关键位置用 `pkt.length()` 做长度检查。

### 帧信息

| 方法 | 返回 | 说明 |
|---|---|---|
| `cls()` | number | 帧类型，频道上行一般为 1 |
| `id()` | number | 协议号 |
| `seq()` | number | 上行序列号 |
| `scope()` | string | 来源：`'CHANNEL'` / `'BRIDGE'` / `'UDP'` |
| `length()` | number | 载荷总长度（频道上行已按 16 字节补零） |
| `offset()` | number | 当前读取位置 |
| `remaining()` | number | 剩余可读字节数 |

### 移动位置

| 方法 | 说明 |
|---|---|
| `seek(offset)` | 跳到指定位置，返回自身 |
| `skip(n)` | 跳过 n 字节，返回自身 |
| `peek(offset)` | 查看 offset 处的一个字节，不移动位置 |

### 数值

| 方法 | 字节数 | 范围 |
|---|---|---|
| `u8()` / `i8()` | 1 | 0..255 / -128..127 |
| `u16()` / `i16()` | 2 | 0..65535 / -32768..32767 |
| `u32()` / `i32()` | 4 | 0..4294967295 / 有符号 32 位 |
| `i64()` | 8 | 64 位整数（以 JS number 返回，超过 2^53 会丢精度） |
| `f32()` | 4 | 32 位浮点 |

### 字节与字符串

| 方法 | 说明 |
|---|---|
| `bytes(n)` | 读取 n 个原始字节，返回 `Bytes`（Java 字节数组，元素为 -128..127） |
| `rest()` | 读取剩余全部字节 |
| `raw()` | 整个载荷的副本（不影响读取位置） |
| `fixedStr(n, charset?)` | 固定 n 字节的字符串，遇 `\0` 截断，`charset` 为 `'GBK'`（默认）/ `'UTF-8'` / `'ASCII'` |
| `lenStr(charset?)` | u32 长度前缀 + 字符串 |
| `shortStr()` | u16 长度前缀 + GBK 字符串 |
| `cstr()` | 以 `\0` 结尾的 GBK 字符串 |
| `hex()` | 十六进制预览（调试用） |

```js
// 1:17 CHAT（C#）：u8 类型 + u16 角色 + u32 标志 + u32 长度 + GBK 文本
function handle(s, pkt) {
  if (!s.ch || pkt.length() < 11) return
  const type = pkt.u8()
  pkt.skip(6)                      // u16 角色 + u32 标志
  const len = pkt.u32()
  if (len === 0 || len > 240 || pkt.remaining() < len) return
  const text = pkt.bytes(len)      // 原始 GBK 字节，转发时不必解码
  // const str = util.fromGbk(text) // 需要文字时再解码
}
```

> [!WARNING]
> 频道上行明文按 16 字节补零（AES 块对齐）。一个 3 字节的请求，`pkt.length()` 是 16，`remaining()` 在读完 3 字节后是 13。**不要用 `remaining() > 0` 判断「后面还有可选字段」**，可选字段要根据前面的类型、数量字段决定是否读取。上例中 `pkt.remaining() < len` 只是防御越界的上限检查。

### 解析嵌套结构

`reader(bytes)` 用任意字节创建新的读取器，适合解析存档中保存的二进制（如 `ItemRow.extra`）或载荷中的子结构：

```js
const sub = reader(pkt.bytes(30))
const n = sub.u8()
for (let i = 0; i < n; i++) { const kind = sub.u16(); const value = sub.u32() /* … */ }
```

## PacketWriter：构造下行包

`writer()` 返回一个空的构造器，所有写方法都返回自身，可以链式调用。

| 方法 | 说明 |
|---|---|
| `u8(v)` `i8(v)` `u16(v)` `i16(v)` `u32(v)` `i32(v)` `i64(v)` `f32(v)` | 写数值 |
| `bool(v)` | 写 1 字节 0 / 1 |
| `bytes(data)` | 写原始字节：`Bytes`、`Uint8Array`、数字数组，或另一个 writer 的内容 |
| `zero(n)` | 写 n 个 0 |
| `fixedStr(s, width, charset?)` | 固定宽度字符串：超长截断（保留结尾 `\0`），不足补 0，默认 GBK |
| `lenStr(s, charset?)` | u32 长度 + 字符串字节（不含 `\0`） |
| `shortStr(s)` | u16 长度 + GBK 字符串 |
| `cstr(s)` | GBK 字符串 + `\0` |
| `setU8(off, v)` `setU16(off, v)` `setU32(off, v)` | 回填指定位置（先写占位、最后填数量） |
| `length()` | 当前长度，也是下一个写入位置 |
| `toBytes()` | 导出字节数组 |
| `hex()` | 十六进制预览 |

```js
// 先写数量占位，循环结束后回填
const w = writer()
const countAt = w.length()
w.u16(0)
let n = 0
for (const row of s.ch.items.where(0)) {
  if (!row.itemId) continue
  w.u16(row.slot).u32(row.itemId).u32(row.count)
  n++
}
w.setU16(countAt, n)
// 只演示「占位 + 回填」写法。真实的背包增量 0:14 每项 21 字节，请直接用 require('inventory').sendDelta(s, rows)
```

## 发送

| 方法 | 帧 | 说明 |
|---|---|---|
| `s.reply(id, data?)` | cls 1 | 命令应答，`id` 与上行命令号相同 |
| `s.notify(id, data?)` | cls 0 | 通知，服务端自动在尾部补 4 字节 0 |
| `s.send(cls, id, data?)` | 任意 | 指定 cls 发送 |
| `s.raw(bytes)` | 无 | 原始字节，不加帧头（调用方自行组帧，例如 `proto.zlibFrame` 的结果） |

`data` 可以是 writer、`Bytes`、`Uint8Array`、数字数组，或省略（空载荷）。对其他玩家发包用 `RemoteSession` 的同名方法，全服广播用 `server.broadcast(cls, id, data, channelId?)`。

```js
const P = require('proto')
s.reply(P.C2S.EXIT, writer().u8(1))                       // 1:3 {1}
s.notify(P.S2C.UNLOCK_INPUT)                              // 0:136 空载荷
s.raw(P.zlibFrame(0, P.S2C.USERINFO, plainBytes))         // 自行组帧的 zlib 包
server.broadcast(0, P.S2C.CHAT, body, s.channelId)        // 同频道所有在线角色
```

## 字节与编码工具

| 函数 | 说明 |
|---|---|
| `util.gbk(s)` / `util.fromGbk(b)` | 字符串 ↔ GBK 字节 |
| `util.utf8(s)` | 字符串 → UTF-8 字节 |
| `util.hex(b, max?)` / `util.fromHex(hex)` | 字节 ↔ 十六进制 |
| `util.bytes(n)` | n 字节的 0 数组 |
| `util.concat(...parts)` | 拼接多段字节 |
| `util.zlib(b)` / `util.unzlib(b)` | zlib 压缩（带 `78 9C` 头）/ 解压 |
| `util.aesEncrypt(b, key?)` / `util.aesDecrypt(b, key?)` | AES-128-ECB，自动 16 字节补零，key 为 16 字节字符串或字节，默认全 0 |
| `proto.gbkFixed(w, s, width)` / `proto.asciiFixed(w, s, width)` | 写定长 GBK / ASCII 串（等同 `w.fixedStr`） |
| `proto.readLenStr(pkt, max)` | 读 u32 长度串，带长度上限 |
| `proto.obfuscate(data)` | 下行混淆（`s.raw` 发送自组帧时使用） |
| `proto.zlibFrame(cls, id, plain)` | 组 C# 角色列表使用的 zlib 帧 |

> [!NOTE]
> `Bytes` 是 Java 字节数组：可以用下标读取、有 `length`，但元素是有符号的 -128..127。需要无符号值时写 `b[i] & 0xFF`；需要 JS 数组方法时先 `Array.from(b, (x) => x & 0xFF)`。
