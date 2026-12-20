# 调试

脚本出问题时，按「编辑器诊断 → 实时日志 → JS 控制台 → 脚本统计 → 对照抓包」的顺序排查。下面每个工具都在控制台里，也都有对应的 MCP 工具，AI Agent 可以用同样的方法帮你排查。

## 编辑器诊断

控制台「协议管理」的编辑器同时显示两类诊断：

| 来源 | 内容 | 时机 |
|---|---|---|
| TypeScript 语言服务（本地） | 类型错误、拼写错误的属性（如 `s.ch.levle`）、不存在的库导出 | 输入时 |
| 服务端语法检查（GraalJS） | 语法错误，以服务端实际解析为准 | 停止输入 600ms 后 |

- 类型来自 `dnf-api.d.ts` 与全部公共库源码，悬停任意成员可以看到中文说明。
- 跨文件的重复声明错误会被忽略（每个脚本独立运行，但在语言服务里共享全局作用域）。
- 语法检查只检查能否解析，不执行代码；协议 / 事件脚本没有 `handle` 时会额外提示。对应 MCP 工具 `validate_script`；MCP 的 `create_script` / `update_script` 遇到语法错误会拒绝保存。

## 实时日志

控制台「实时日志」通过 SSE 实时推送，可按级别（DEBUG / INFO / WARN / ERROR）、分类、会话、关键字过滤，暂停后可以逐条查看详情与十六进制。

| 分类 | 内容 |
|---|---|
| `script` | 脚本 `log.*` 输出、脚本异常（「错误 @ 脚本名:行号」+ 调用栈）、超时中断、定时器回调出错 |
| `packet` | 协议收发（`dnf.channel.packet-log: true` 时）：`← cls=1 id=17 len=… 十六进制`；未实现协议警告 |
| `system` | 连接、断线、存档写入失败、频道启停、DDNS、PVF 任务 |
| `gm` | 控制台与 MCP 的写操作、GM 命令 |

协议脚本编辑器右侧的「运行日志」面板只显示与当前脚本相关的日志，「文件:行号」可以点击跳转（自动换算隐藏头的行号偏移）。MCP：`get_logs category=script level=ERROR`、`get_logs keyword=…`。

```js
log.debug('收到 1:83', pkt.hex())                       // 看原始载荷
log.info('强化', { slot, itemId: row.itemId, level: row.upgrade })   // 对象自动 JSON 序列化
```

## JS 控制台

「协议管理 → JS 控制台」执行任意 JS 并显示结果，`Ctrl+Enter` 执行选中内容或全部。

- **不选会话**：在 0 号线程执行，可以用 `server`、`db`、`pvf`、`util`、`require`。
- **选择一个在线会话**：在该玩家的线程执行，`s` 就是该玩家的会话，可以直接查看和修改 `s.ch`、`s.data`，执行完自动落库。

```js
require('proto').C2S.CHAT                                    // 17
pvf.items.get(27000).name                                    // 物品名
server.sessions().map((x) => x.characterName + '@' + x.channelId)
Object.keys(require('inventory'))                            // 库的全部导出
s.ch.items.where(0).filter((r) => r.itemId).length           // 选中会话后：背包物品数
s.data                                                       // 会话临时状态（副本实例等）
```

> [!WARNING]
> JS 控制台的修改是真实的：在玩家线程里改 `s.ch` 会立即落库。用它查询和调试，正式修改请走协议脚本或角色管理。对应 MCP 工具 `eval_js`（危险工具）。

## 脚本统计

「协议管理」列表显示每个脚本的调用次数、错误次数、平均耗时、最近一次错误。仪表盘显示脚本总数、加载代次、累计调用与错误，以及每条业务线程的会话数、已编译函数数、代次。MCP：`list_scripts packetId=<号>`。

- 错误数在增长 → 打开实时日志看具体异常。
- 平均耗时明显偏高 → 检查循环与数据库查询，它会拖慢同线程的所有玩家。

## 未实现协议：对照抓包补协议

没有脚本（或脚本已停用）的包会：

1. 记一条 WARN：`未实现协议 CHANNEL cls=1 id=286 len=16 0A 00 …`（分类 `packet`）；
2. 触发 `packet.unhandled` 事件，按 `来源:cls:id` 计数，首次与每 100 次打印载荷。

补协议的步骤：

1. **收集**：MCP `get_unhandled_packets` 看次数排名；控制台实时日志搜索「未实现协议」看载荷样本。
2. **识别**：在 JS 控制台执行 `Object.entries(require('proto').C2S).find(([, v]) => v === 286)` 查名称；对照 `docs/SCRIPTS*.md` 的协议清单；没有名称时根据触发时机推测（玩家当时在开商店、强化、进副本…）。
3. **拆载荷**：明文按 16 字节补零，先找出有意义的前缀长度。常见字段：u8 槽位 / 类型、u16 物品槽位、u32 物品编号 / 角色 id / NPC 编号、u32 长度 + GBK 字符串。与参考实现（C# `src/Logic/`、A12 `proto/*.h`）的结构体对照确定字段。
4. **回包**：先确定客户端是否在等应答（界面卡住、转圈）。心跳、遥测类协议写一个空的 `handle` 即可「静默」；需要应答的按参考实现的字段顺序 `s.reply(id, writer()…)`，并补发相关通知（例如背包变化 0:14）。
5. **验证**：保存后让玩家重试，看 `packet` 分类的收发记录与 `script` 分类的异常，`list_scripts` 的调用与错误次数。
6. **记录**：在 `@desc` 中写明请求格式、回包、失败码、参考来源与未确认之处。

```js
// @kind protocol
// @scope channel
// @cls 1
// @id 39
// @name TELEMETRY_39
// @title 客户端遥测 39
// @category 系统
// @desc 客户端周期性心跳 / 遥测包，不需要回包。保留脚本以免刷「未实现协议」日志。

function handle(s, pkt) {
  // 静默；需要分析时临时打开：log.debug(pkt.hex())
}
```

## 历史版本与回滚

- 每次保存生成一个版本（含修改人、时间、备注），「历史版本」页签与当前内容并排对比，一键恢复。
- 内置脚本可以和「内置版本」对比，或「恢复内置版本」。
- 脚本出错影响在线玩家时，最快的止血方式是回滚到上一个版本，或者把它停用（协议变为「未实现」，客户端收不到回包但不会因为脚本异常收到错误数据）。

## 本地集成测试

仓库的集成测试用 `src/test/java/com/dnfcn/server/it/FakeClient.java` 构造上行帧、解析下行帧，可以不开客户端验证协议流程（参考 `ProtocolFlowIT`、`TownMultiplayerIT`），使用独立的测试库 `dnf_test`：

```bash
mvn.cmd -o -q -B test -Dtest=ProtocolFlowIT
```
