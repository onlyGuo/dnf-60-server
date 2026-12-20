# 完整示例与常见错误

这一页用四个完整示例串起前面的内容：从零新增一个协议、写一个公共库、修改一个已有协议、给每分钟事件加功能。最后列出最常见的错误。

> [!NOTE]
> 示例一的协议号 300 与请求格式**只用于演示流程**，不是 60 版本客户端的真实协议。补真实协议时，协议号与字段以抓包和参考实现为准（见[调试 → 未实现协议](/docs/script-debug#未实现协议-对照抓包补协议)）。

## 示例一：从零新增一个协议

需求：客户端发送 `cls=1 id=300`（载荷 u8 0），服务端执行每日签到，回 `1:300`：成功 `{u8 1, u16 连续天数}`，失败 `{u8 0, u8 原因}`（1 已签到、2 背包已满）。签到逻辑放在示例二的 `signin` 库里。

**第 1 步：确认协议号还没有脚本。** 在控制台「实时日志」搜索「未实现协议 CHANNEL cls=1 id=300」，或用 MCP `get_script scope=CHANNEL cls=1 packetId=300`。

**第 2 步：把协议号登记到 proto。** 打开公共库 `proto`，在 `C2S` 中加一项（内置库被改过之后不会再自动升级，记得在备注里写清楚）：

```js
const C2S = Object.freeze({
  // …
  /** 示例：每日签到（演示用协议号）。 */
  SIGN_IN: 300,
})
```

**第 3 步：新建协议脚本。** 「协议管理 → 新建 → 协议」，来源「频道」、cls 1、协议号 300、名称 `SIGN_IN`、中文名「每日签到」：

```js
// @kind protocol
// @scope channel
// @cls 1
// @id 300
// @name SIGN_IN
// @title 每日签到
// @category 活动
// @desc 示例协议。请求：u8 0。回 1:300：成功 {u8 1, u16 连续天数}；失败 {u8 0, u8 原因}，1 今天已签到 / 2 背包已满 / 3 未选角色。

/**
 * @param {Session} s
 * @param {PacketReader} pkt
 */
function handle(s, pkt) {
  const P = require('proto')
  if (!s.ch) {
    s.reply(P.C2S.SIGN_IN, writer().u8(0).u8(3))
    return
  }
  const r = require('signin').signIn(s)
  if (!r.ok) {
    s.reply(P.C2S.SIGN_IN, writer().u8(0).u8(r.error === '背包已满' ? 2 : 1))
    return
  }
  s.reply(P.C2S.SIGN_IN, writer().u8(1).u16(r.streak))
  log.info(s.ch.name, '签到，连续', r.streak, '天')
}
```

**第 4 步：检查并保存。** 编辑器没有红色波浪线、服务端语法检查通过后 `Ctrl+S` 保存，填写备注「新增每日签到」。保存即生效。

**第 5 步：验证。** 让测试角色触发协议，在「实时日志」看 `packet` 分类的 `← cls=1 id=300` 与 `script` 分类的签到日志；「协议管理」列表中该脚本的调用次数应增加、错误数为 0。也可以在 JS 控制台选中测试角色的会话，执行 `require('signin').signIn(s)` 直接测试库函数。

## 示例二：写一个公共库

`signin` 库负责签到规则，协议脚本、GM 工具、MCP `gm_action` 都可以调用它。「协议管理 → 新建 → 公共库」，名称 `signin`：

```js
// @kind library
// @name signin
// @title 每日签到
// @category 公共库
// @desc 每个游戏日（北京时间 06:00 日界线）可签到一次，连续签到天数存 ch.kv 'signin' = { day, streak }，奖励按连续天数递增（第 3 天起封顶）。

'use strict'

/** 第 1、2、3+ 天的奖励（物品编号、数量）。 */
const REWARDS = [
  { itemId: 3037, count: 5 },
  { itemId: 3037, count: 10 },
  { itemId: 3037, count: 20 },
]

/**
 * 今天是否已签到。
 * @param {Character} ch
 * @returns {boolean}
 */
function signedToday(ch) {
  return ch.kv.get('signin', { day: -1 }).day === server.gameDay()
}

/**
 * 签到并发放奖励（在玩家自己的线程调用）。
 * @param {Session} s
 * @returns {{ ok: boolean, streak?: number, error?: string }}
 */
function signIn(s) {
  const ch = s.ch
  if (!ch) return { ok: false, error: '未选择角色' }
  const today = server.gameDay()
  const st = ch.kv.get('signin', { day: -1, streak: 0 })
  if (st.day === today) return { ok: false, error: '今天已经签到过了' }
  const streak = st.day === today - 1 ? st.streak + 1 : 1
  const reward = REWARDS[Math.min(streak, REWARDS.length) - 1]
  // inventory.addItem 会选空位、处理堆叠、发 0:14 增量包；背包满返回 null
  if (!require('inventory').addItem(s, reward.itemId, reward.count)) return { ok: false, error: '背包已满' }
  ch.kv.set('signin', { day: today, streak })
  return { ok: true, streak }
}

module.exports = { REWARDS, signedToday, signIn }
```

- 进度存在 `ch.kv`，不需要建表；处理结束自动落库。
- `require('inventory')` 写在函数体里（延迟引用）。
- 保存后，在另一个脚本里输入 `require('signin').` 就能补全出 `signIn`、`signedToday`、`REWARDS` 和它们的说明。

## 示例三：修改一个已有协议

需求：聊天屏蔽敏感词。先写一个小库 `chatfilter`，词表放在持久化的 `server.kvGet`，管理员可以在 JS 控制台修改，库里按分钟缓存：

```js
// @kind library
// @name chatfilter
// @title 聊天敏感词
// @category 公共库
// @desc 词表存 server_kv 'chatfilter.words'（字符串数组），每条线程缓存 60 秒。filter(text) 返回 { text, changed, blocked }。

'use strict'

let cache = null
let loadedAt = 0

function words() {
  if (!cache || server.now - loadedAt > 60000) {
    cache = server.kvGet('chatfilter.words', [])
    loadedAt = server.now
  }
  return cache
}

/**
 * @param {string} text
 * @returns {{ text: string, changed: boolean, blocked: boolean }}
 */
function filter(text) {
  let out = text
  for (const w of words()) {
    if (w.startsWith('!')) { if (text.includes(w.slice(1))) return { text, changed: false, blocked: true } }  // ! 开头：整句拦截
    else if (w && out.includes(w)) out = out.split(w).join('*'.repeat(w.length))
  }
  return { text: out, changed: out !== text, blocked: false }
}

module.exports = { filter }
```

然后打开协议脚本 `CHAT`（频道 cls 1 id 17），在读出文本之后、广播之前调用它。修改后的完整脚本：

```js
function handle(s, pkt) {
  // 私聊、喇叭、公会/师徒/决斗房聊天与 !gm 文本命令由 social 库处理（返回 true 表示已处理）
  if (require('social').handleChat(s, pkt)) return
  pkt.seek(0)
  const P = require('proto')
  if (!s.ch || pkt.length() < 11) return
  const type = pkt.u8()
  pkt.skip(6)
  const len = pkt.u32()
  if (len === 0 || len > 240 || pkt.remaining() < len) return
  let text = pkt.bytes(len)

  // ---- 新增：敏感词 ----
  const f = require('chatfilter').filter(util.fromGbk(text))
  if (f.blocked) {
    s.reply(P.C2S.CHAT, writer().u8(1))
    log.info('拦截聊天', s.ch.name, f.text)
    return
  }
  if (f.changed) text = util.gbk(f.text)
  // ----------------------

  s.reply(P.C2S.CHAT, writer().u8(1))
  const body = writer().u8(type).u16(P.actorId(s.ch.id)).u32(text.length).bytes(text)
  require('town').sendToArea(s, P.S2C.CHAT, body, true)
}
```

保存时填写备注「接入敏感词过滤」。设置词表（JS 控制台，不选会话）：

```js
server.kvSet('chatfilter.words', ['外挂', '!代练'])
```

> [!TIP]
> 改内置脚本前先看「内置版本」页签：改过之后该脚本不再随服务端升级自动更新。改动尽量集中在几行，并把逻辑放进自己的库，日后对照新内置版本手动合并会轻松很多。

## 示例四：每分钟事件

需求：每个整点发一条全服公告，并给所有在线角色发一份「在线奖励」。

每个事件只有一个脚本，所以不新建事件，而是写一个库，在 `server.minute` 里调用它：

```js
// @kind library
// @name hourly
// @title 整点活动
// @category 公共库
// @desc server.minute 每分钟调用 tick()：北京时间整点时全服公告，并投递到每个在线角色的线程发放在线奖励。

'use strict'

/** 由 server.minute 调用（0 号线程，没有会话）。 */
function tick() {
  const d = new Date(server.now + 8 * 3600 * 1000)        // 北京时间
  if (d.getUTCMinutes() !== 0) return
  const hourKey = Math.floor(server.unix / 3600)
  // 同一小时只执行一次（共享数据跨线程可见，CAS 防止重复）
  const last = server.sharedGet('hourly.last', null)
  if (!server.sharedCompareAndSet('hourly.last', last, hourKey) || last === hourKey) return
  require('gm').broadcast(null, d.getUTCHours() + ' 点整，在线的勇士获得了一份奖励！')
  for (const peer of server.sessions()) peer.post('hourly', 'reward')
}

/**
 * 在每个玩家自己的线程执行（post 投递），s 是该玩家。
 * @param {Session} s
 */
function reward(s) {
  if (!s.ch) return
  require('inventory').addItem(s, 3037, 1)
}

module.exports = { tick, reward }
```

在事件脚本 `server.minute` 的 `handle` 开头加一行（用 try 包住，避免它出错影响后面的拍卖结算与每日重置）：

```js
function handle(s) {
  try { require('hourly').tick() } catch (e) { log.error('整点活动出错', e) }
  // … 原有内容：拍卖结算、时限物品清理、每日疲劳重置
}
```

- `server.minute` 在 0 号线程执行，没有会话，不能直接改玩家存档；`peer.post('hourly', 'reward')` 把发奖投递到每个玩家的线程，执行完自动落库。
- 用 `sharedCompareAndSet` 记录「这个小时已经执行过」，即使事件因为热更新等原因在同一分钟内多次触发也不会重复发奖。

## 常见错误

| 现象 | 原因 | 正确做法 |
|---|---|---|
| 可选字段读出了奇怪的 0 | 频道上行明文按 16 字节补零，`remaining() > 0` 永远成立 | 按协议的固定长度与类型字段决定读什么 |
| 改了 kv 的对象，重新登录后没了 | `kv.get` 返回 JSON 复制的对象，修改它不会被跟踪 | 改完 `kv.set(key, value)` |
| 用 `db.exec` 改了在线角色的金币，过一会儿又变回去 | 在线角色的存档在内存，下一次落库覆盖了你的修改 | 改自己用 `s.ch`，改别人用 `peer.post`，离线角色才用 `db` |
| 想改别人的背包，`server.byName(...).ch` 是 undefined | RemoteSession 不暴露对方的存档 | `peer.post('库', '函数', ...参数)`，在对方线程里改 |
| `TypeError: xxx is not a function`，只在某些顺序下出现 | 公共库在模块顶层 `require` 了互相依赖的库，循环加载拿到不完整的 exports | 在函数体内 `require` |
| 编辑器里 `s.` 没有补全 | `function handle` 前面有其他语句，隐藏的 JSDoc 头附着到了第一条语句上 | 在 `handle` 上方手写 `@param {Session} s` / `@param {PacketReader} pkt` |
| 客户端收到两个回包或状态错乱 | 失败分支 `reply` 之后忘了 `return` | 每个提前回包的分支都 `return` |
| 网关协议脚本不触发 | 网关协议是 `BRIDGE` + `cls 0`，不是 `CHANNEL` + `cls 1` | 新建时选对来源和 cls |
| 中文显示为乱码 | 客户端字符串为 GBK，写成了 UTF-8 | `fixedStr` / `lenStr` / `cstr` 默认 GBK，不要传 `'UTF-8'`；解码用 `util.fromGbk` |
| 「脚本执行超时（>5000ms），已中断」 | 长循环或大查询阻塞了业务线程 | 缩小范围、用静态目录索引、分批放进定时器 |
| 「找不到公共库: xxx」 | 库名拼错或库已停用 | 检查库名（区分大小写）与启用状态 |
| `Cannot read properties of null (reading 'level')` | 未选角色的会话也会收到部分协议，`s.ch` 为 null | 先判断 `if (!s.ch) return` |
| 热更新后周期任务跑了两份 | 在 `server.start` 或模块顶层创建了全局定时器，热更新不会清除旧定时器 | 周期任务放进 `server.minute`，会话级定时器用 `s.setInterval` |
| 一个线程里的全局变量另一个线程看不到 | 每条业务线程有独立的 JS 上下文 | 跨线程共享用 `server.sharedGet/sharedSet` |
| 读出的字节是负数 | `Bytes` 元素为有符号 -128..127 | `b[i] & 0xFF` |
| 异常后玩家状态不完整 | 异常前的修改仍会落库 | 先校验、后修改；涉及多步扣除的流程准备回滚 |
