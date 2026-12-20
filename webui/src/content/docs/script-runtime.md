# 运行机制

这一页说明脚本在服务端里是怎么跑起来的：线程模型、定时器、跨会话通信、超时、热更新与内置脚本的升级。写出正确、不卡服的脚本，主要靠理解这几条规则。

## 线程模型

```text
Netty IO 线程：收包、解密
   │ 按会话投递
   ▼
lane-0（JS 上下文 0）：会话 3 → 会话 11 → 会话 3 …（串行执行）
lane-1（JS 上下文 1）：会话 5 → 会话 8 …
…
lane-7（JS 上下文 7）
```

- 服务端有 `dnf.channel.worker-lanes` 条业务线程（默认 8 条，名为 `lane-0` …）。每个新会话分配到**当前会话数最少**的那条线程，之后它的协议处理、会话定时器、投递给它的库函数全部在这条线程上**串行**执行。
- 每条线程有自己独立的 GraalJS 上下文：全局变量、模块缓存、编译好的处理函数都是线程私有的。
- 因此**同一会话内不需要任何锁**：处理 1:19 时不会有别的代码同时修改这个玩家的 `s.ch`。
- 同一条线程上的其他会话会被你阻塞：一个脚本跑 200ms，这条线程上所有玩家的包都会延迟 200ms。

规则：

1. **只修改本会话的存档**。`s.ch`、`s.account` 只能在本会话的线程里改。
2. **读别人**用 RemoteSession（`server.sessions()` 等）的只读属性。
3. **改别人**用 `post` 投递到对方线程。
4. **跨线程共享**用 `server.sharedGet/sharedSet/sharedCompareAndSet`（内存）或 `server.kvGet/kvSet`（持久化）。不要指望 JS 全局变量在线程之间共享——每条线程有自己的一份。
5. 没有会话的事件（`server.start`、`server.minute`、`udp.packet`）和控制台 JS 控制台默认在 0 号线程执行。

## 定时器

| 定时器 | 创建 | 执行线程 | 回调后 | 取消 |
|---|---|---|---|---|
| 会话定时器 | `s.setTimeout(fn, ms)` / `s.setInterval(fn, ms)` | 该会话的线程 | 自动落库 | `s.clearTimer(id)`、`s.clearTimers()`；会话断开时自动取消 |
| 全局定时器 | `server.setTimeout(fn, ms)` / `server.setInterval(fn, ms)` | 创建它的线程 | 无会话 | `server.clearTimer(id)` |

```js
// 城镇里每 30 秒恢复 10% 虚弱（fatigue.startTownTicker 的思路）
function startTicker(s) {
  stopTicker(s)
  s.data.staminaTimer = s.setInterval(() => {
    if (s.closed || !s.ch || s.data.inDungeon) return
    require('fatigue').setStamina(s, Math.min(100, s.ch.stamina + 10))
  }, 30000)
}
function stopTicker(s) {
  if (s.data.staminaTimer) s.clearTimer(s.data.staminaTimer)
  s.data.staminaTimer = 0
}
```

- `setInterval` 的最小周期为 50ms。
- 定时器编号放在 `s.data` 里，方便之后取消；断线后 `s.data` 丢弃，定时器也已被自动取消。
- 回调里抛出的异常记为「定时器回调出错」，不会影响其他定时器。
- 全局定时器不属于任何会话，不会被自动取消；在 `server.start` 里创建周期任务时注意不要重复创建（热更新不会清除已创建的全局定时器）。优先使用 `server.minute` 事件做周期任务。

## 跨会话 post

修改另一个玩家的状态（交易时给对方物品、组队邀请写入对方的 `s.data`、每日重置）必须让代码在**对方的线程**里执行：

```js
const peer = server.byName('剑魂小明')
if (peer) peer.post('mail', 'claimGmMails')                 // 对方线程执行 require('mail').claimGmMails(对方的 s)
server.post(sessionId, 'fatigue', 'dailyReset', true)        // 按会话 id 投递，额外参数依次传入
for (const p of server.sessions()) p.post('inventory', 'purgeExpiredAndSync')
```

- `post(lib, fn, ...args)` 在目标线程执行 `require(lib)[fn](目标的 s, ...args)`，执行完自动给目标落库。
- **异步、不等待结果、没有返回值**。需要结果时，让目标再 `post` 回来：

```js
// A 发起，B 处理后回调 A（privatestore / trade 都是这个模式）
// 在 A 的线程：
server.byCharacter(bId).post('mylib', 'onRequest', s.id, payload)
// mylib.js：
function onRequest(s, fromSessionId, payload) {        // 在 B 的线程，s 是 B
  const ok = doSomething(s, payload)
  server.post(fromSessionId, 'mylib', 'onResult', ok)  // 回到 A 的线程
}
function onResult(s, ok) { /* 在 A 的线程，s 是 A */ }
```

- 参数会被复制（Java 对象 / 普通 JSON 值），不要传函数或存档行对象，传 id 和数值。
- 对方可能在两次投递之间下线：库函数里先检查 `s.ch` 是否还在、状态是否仍然成立；涉及扣钱扣物品的两阶段流程要有失败退款（参考 `trade`、`privatestore`）。

## 超时保护

- 每次脚本执行都有看门狗：超过 `dnf.script.timeout-ms`（默认 5000ms）会被中断，记录「脚本执行超时（>5000ms），已中断」。
- 被中断的那次处理中止，但之前的修改仍会落库，可能留下不一致的状态。
- 不要写可能很长的循环（遍历全部物品目录、全部在线玩家时注意规模），不要在协议处理里做大查询。需要大量计算的工作分批放进定时器。

## 热更新

```text
保存脚本
   ├─ 写入 scripts 表与 script_revisions（历史版本）
   └─ 脚本仓库代次 +1
各业务线程下一次执行前检查代次
   └─ 代次变了：丢弃已编译的处理函数，清空公共库模块缓存
下一个包
   └─ 重新编译、重新 require，走新逻辑
```

- 保存后**下一个包**就走新逻辑；正在执行的那一次不受影响；玩家不掉线，`s.ch`、`s.data` 都保留。
- 公共库修改后，所有引用它的脚本在下一次执行时自动拿到新版本。
- 模块顶层的状态（例如 `const cache = new Map()`）在热更新后重置；需要跨热更新保留的数据放 `server.shared*`。
- PVF 重新加载与一键应用也会让代次 +1，脚本里缓存的 `pvf.*` 目录对象随之刷新。
- 每次保存生成新版本（`script_revisions`），控制台「历史版本」可对比与回滚；MCP 用 `get_script_revisions` + `get_script_revision` + `update_script`。
- 直接改了数据库 `scripts` 表时，用控制台「全部重新加载」或 MCP `reload_scripts`。

## 内置脚本的导入与升级

启动时（`dnf.script.seed-on-startup: true`）服务端读取 classpath 中的 `scripts/**/*.js`（下划线开头的文件除外）：

| 情况 | 处理 |
|---|---|
| 数据库中没有 | 导入，修改人 `system` |
| 数据库中有，内容哈希等于上次导入时的内置哈希（从未被人改过），而新的内置版本不同 | 自动升级到新内置版本，备注「内置脚本升级」 |
| 数据库中有，被人改过 | 不动；控制台「内置版本」可对比，「恢复内置版本」可覆盖 |

已运行的服务端不会读取 classpath 中新增的内置脚本，开发时直接在控制台保存即可热更新。

## 错误处理与日志

- 处理函数抛出的异常：实时日志 ERROR，分类 `script`，内容为「错误信息 @ 脚本名:行号」加最多 6 层脚本调用栈；脚本统计的错误数 +1、记录最近一次错误。
- 控制台 GM 操作或 MCP 调用库函数出错时，错误原因原样返回给调用方。
- `log.*` 输出带会话标签与脚本名，便于在多人同时在线时定位。

## 性能建议

- 协议处理保持在毫秒级：一条线程上有几十个玩家。
- PVF 查询用静态目录（`pvf.items.get(id)` 是索引查找），不要在协议里反复 `pvf.text()` + 解析。
- 发包前组好完整载荷再发一次，避免一个协议里发几十个小包。
- `server.sharedGet` 每次都是 JSON 复制，频繁读写大对象有开销；按键拆小（`town.p.<会话id>` 就是这样做的）。
- `db.*` 是同步阻塞调用，只在需要时使用；角色数据都在 `s.ch` 里，不要再查库。
