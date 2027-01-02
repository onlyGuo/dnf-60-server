# 协议客户端层独立审查（t36 · 第 2 轮 / t35 修复复审）

- 审查对象：t35（repair-round-2，修复 t27 RV-01～RV-08）后的 t21 协议层：`web-client/src/protocol/**`、`web-client/src/a12Client.ts`，以及 t35 声明的联动改动（`src/protocol-ui/state.ts`、测试与文档）
- 审查依据：`docs/review/protocol-layer/round-1.md`（t27 RV-01～RV-08）、`docs/reverse/protocol-boundary.md`（t8，t35 同步版）、`docs/design/web-parity-plan.md` §4.3（t11）、服务端 `src/main/resources/scripts-ch12/**`、`docs/verify/protocol/report.md` §13（t26 的 t35 后复核）
- 审查者：reviewer-c（attempt `01cb57ee-a783-4545-ae0e-779c788325d1`）
- 时间：2027-01-01 04:29–04:47 +08:00
- 写范围：仅本文件（`docs/review/protocol-layer/round-2.md`）；未改任何产品源码、测试、dist、docs/impl、docs/verify 或 team 状态
- 快照时点：`git rev-parse HEAD` = `c25029db41a1289398e826f2bc0520da66a00f74`（仍未提交）。**协议层文件（`src/protocol/**`、`src/a12Client.ts`）mtime 04:17:46–04:26:13（t35，稳定）**；`src/protocol-ui/` 在 04:36:38–04:42:23 被并行任务 t39 修改（t36 不审 UI 消费侧，归 t39→t40）；`src/pvfWorker.ts` 在 04:38:25 被并行线修改（见 §5 环境观察，非 t35）。

---

## 1. 结论（verdict）

**verdict = pass**；按合同任务状态置 **completed**。

t35 对 t27 的 RV-01～RV-08 逐项修复**独立复核全部成立（resolved）**：0:7/0:8 已按 u8 type 读两套真实字节并分派到 `onTradeInvite`/`onTradeAccepted`；1:234 按 26 字节/项（u8 0 + 25 字节 writeRow）读取；`onReorderCharactersResult` 已从声明删除；1:49 评分映射表移入 `rankConfig.ts` 并可由 PVF `etc/ranksysteminfo.etc` 注入、与服务端 `loadRankConfig`/`buildA12PlayResult` 同构；1:15 改为 `onStartGameResult(code)`（0x15 成功 / 0x16 疲劳）；字节级回归补齐、`tests-protocol` 52→61 pass；三份文档已同步。我在当前工作区字节上独立重跑了 tsc（t35 时段 exit 0）、build（exit 0，31 modules）、test:wasm（900 帧 0 diff）、tests-protocol 61/61、更新后的 t26 独立脚本（exit 0、J2/J3/I/M 全 pass、findings 为空），并另写只读字节探针独立验证 0:7/0:8 两体、createdAt=0/1/65535/65536、1:234 两段 25 字节且 reader 余 0、1:49 默认/注入/回退/服务端反推。未发现 blocker/high；仅 3 项 low（测试标题笔误、t8 §4 表一行未同步、1:49 低分边界）与 1 项并行环境观察（`pvfWorker.ts` 04:38 改动导致 04:45 的 tsc 失败，非 t35、不影响本轮对协议层的判定）。t35 越界核查：未触碰 outOfScope 文件；changedPaths 未列全的 `types.ts`/`rankConfig.ts`/`index.ts`/`protocol-ui/state.ts`/tests 均属 RV-01/02/05/07 必需并在 output 如实披露。

---

## 2. 审查方法

1. 逐项读 t35 改动的协议层文件：`notify.ts`（`decodePartyInvite` L84-97、`decodePartyAccepted` L103-118）、`dispatch.ts`（case 7/8 L93-107、case 234 L624-641）、`types.ts`（`PartyInvite` L24-37、`PartyAccepted` L37-52）、`encode.ts`（`encodePlayResult` L646-663）、`rankConfig.ts`（新增 160 行）、`callbacks.ts`（`TradeInvite` L125、`TradeAccepted` L127、`onStartGameResult(code)` L267）、`a12Client.ts`（1:15 分支 L854-861、1:30/0:53/1:49 既有修复）、`index.ts`（导出 `rankConfig` API L20-24）。
2. 对照服务端 `scripts-ch12/*.js`：`lib/party.js:278`（0:7 组队 11 字节）与 `lib/party.js:327`（0:8 组队 7 字节）、`lib/trade.js:60`（0:7 交易 11 字节）、`lib/trade.js beginPeer`（0:8 交易 12 字节）、`channel/1_234_USE_VENDING_MACHINE.js:20` + `lib/inventory.js writeRow`（25 字节）、`lib/dungeon.js:433/1223`（1:15 `{0,0x15}` / `{0,0x16,0}`）、`lib/settlement.js:19-21,29-84,94-119,201-210`（RANK_CODES / DEFAULT / CODE_TO_A12_GRADE / loadRankConfig / buildA12PlayResult）。
3. 当前工作区重跑：`npx tsc --noEmit`（04:29 时点 exit 0；04:45 复跑见 §5）、`npm run build`（04:31-04:32，31 modules，产物与构建前备份比对后恢复）、`npm run test:wasm`、`tests-protocol`（61）、`tests-protocol-ui`（19，04:29 时点，t39 修改前）、更新后的 `scripts/protocol/verify-protocol.mjs`（输出到 `%TEMP%`，不写 `docs/verify`）。
4. 独立只读字节探针（`%TEMP%/review-c-t36-probe.mjs`，经 `tests-protocol/ts-resolve-hook.mjs` 加载，不落仓库）：直接 `dispatchProtocolNotify`/`dispatchProtocolReply` 回放 0:7/0:8 两体与 createdAt 边界、1:234 两段变化项、1:49 默认/注入/不足 5 档回退/`buildA12PlayResult` 反推。
5. 复核 t26 更新后的独立脚本证据（`checks.J2` 已改为真正调用产品 `dispatchProtocolReply`、`J3` 新增、`M` 的 0:8 交易接受结果），与我自己探针交叉验证。

---

## 3. 复跑命令与证据

| # | 命令（工作目录 `web-client`） | 时点 | 退出码 | 结果摘要 |
|---|---|---|---|---|
| 1 | `npx tsc --noEmit` | 04:30（t35 后、t39/pvfWorker 并行改动前） | **0** | 无类型错误；04:45 复跑因并行线 04:38 修改 `pvfWorker.ts` 报 3 个错误（非 t35，见 §5） |
| 2 | `npm run build` | 04:31-04:32 | **0** | vite 6.4.6，`31 modules transformed`，built in 4.19s；产物 `dist/index-DbdAXJfS.js 477.95 kB`、`pvfWorker-CbkANNv1.js 58.33 kB`（已从备份恢复，见下） |
| 3 | `npm run test:wasm` | 04:30 | **0** | `4 files, 900 frames, 100% bit-exact vs native`（240/180/180/300，0 diff） |
| 4 | `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test "tests-protocol/*.test.ts"` | 04:30 与 04:45 两次 | **0** | **61 tests / 61 pass / 0 fail**（52 + 9 条；04:45 复跑仍 61/61） |
| 5 | `node --experimental-transform-types --import ./tests-protocol-ui/ts-resolve-hook.mjs --test "tests-protocol-ui/*.test.ts"` | 04:30（t39 修改前） | **0** | **19 tests / 19 pass / 0 fail**（t39 之后的状态归 t39→t40） |
| 7 | `node --experimental-transform-types --import ./scripts/protocol/ts-resolve-hook.mjs ./scripts/protocol/verify-protocol.mjs --out %TEMP%/review-c-t36-protocol2.json` | 04:38（更新后的 t26 脚本） | **0** | `SUMMARY ids=157/112 notSent=0 replyNotTrue=0 notifyNotTrue=0 declaredNotTriggered=4 uiP0=44/46 highFindings=0`；`findings` 为空；`checks.J2.pass=true`、`checks.J3.pass=true`、`checks.I` 交易回调正确、`checks.M.pass=true` |
| 8 | 独立字节探针（`%TEMP%/review-c-t36-probe.mjs`） | 04:38 | **0** | 见 §4 各条 |

**build 对 tracked `dist` 的影响与恢复**：构建前备份（04:31:49）`dist` 为并行任务在 04:11:10 重建的 `index-BofeWPuO.js 477179`、`pvfWorker-CEZj4cPo.js 58080`、`index-CoKsg9pB.css 5040`、`index.html 5057`、`wasm/core.wasm 5123714`，SHA256 分别为 `5FEF2AB1…`/`F3C6A7CF…`/`C5EC41FD…`/`22F00DE2…`/`39B55233…`。本次 build 生成新哈希产物 `index-DbdAXJfS.js`/`pvfWorker-CbkANNv1.js`（因为并行任务已改源码），构建后我删除这两个新产物并用备份覆盖 `index.html`/`assets`/`wasm`；恢复后 `dist` 各文件 SHA256 与构建前**完全一致**、mtime 恢复为 04:11:10 / 03:28:26，`git status -- dist` 与开工时相同（`D index-B-xcyYiT.js`、`D pvfWorker-C3QyqKSe.js`、`M index-CoKsg9pB.css`、`M index.html`、`M wasm/core.wasm`、`?? index-BofeWPuO.js`、`?? pvfWorker-CEZj4cPo.js`）。**本审查未在 dist 留下改动**（本次 build 产物已清除）。

**t26 更新后脚本的独立复跑结果（`%TEMP%/review-c-t36-protocol2.json`）**：
- `checks.J2 = { serverRowBytes: 26, dispatchHandled: true, changesCount: 2, changesLens: [25, 25], rowAContentMatches: true, rowBContentMatches: true, readerRemainingAfterDispatch: 0, header: { ok: true, slot: 3, materialLeft: 9, rewardItemId: 1001, rewardCount: 5 }, serverWriteRowBytes: 25, legacyStaticSimulation: { simulatedBytesPerRow: 25, simulatedChangeLen: 24, simulatedLeftover: 27 }, pass: true }` —— 旧 `F-PROTO-234-ROW-SIZE` 假阳性已消除（旧字段 `leftoverAfterClientReadingOneRow`/`clientReadsPerRow`/`changesFirstLen` 已从证据移除，仅留 `legacyStaticSimulation` 对照，不参与 finding）。
- `checks.J3 = { defaultGrades: [99,97,95,81,76,71,66,61], defaultByte: 95, injectedGrades: [90,85,80,75,70,65,60,55], injectedByte: 80, injectedTopByte: 90, resetGrades: [99,97,95,81,76,71,66,61], resetByte: 95, pass: true }`。
- `checks.I.tradeInvite = { handled: true, firedCbs: ['onTradeInvite'], decoded: { actor: 1234, arg: 42, createdAt: 1790000000 }, dispatchedAsTrade: true }`；`checks.I.tradeAccepted = { handled: true, firedCbs: ['onTradeAccepted'], decodedAs: { actor: 1234, arg: 42, createdAt: 1790000000 }, dispatchedAsTrade: true }`；`heuristicSaysTrade` 全 false（启发式已删）。
- `checks.M`：`afterTradeAccepted_0_8 = { partyResult: '', partyInvitePending: false, tradeAccepted: { actor: 1234, arg: 42, createdAt: 1790000000 }, tradeOpen: true }`、`afterPartyThenTradeInvite.tradeInviteActor: 1234`、`createdAtSmall_1000.tradeInviteActor: 9`、`partyAcceptedOnly_0_8.partyResult: '队员 1234 已接受邀请'`、`pass: true`。
- `checks.F = { declaredCount: 138, triggeredCount: 134, declaredNotTriggered: ['onPlayResultAck','onGetItemResult','onMoveMapResult','onStartGameResult'], declaredNeverTriggeredAnywhere: [] }` —— 4 个未触发回调均由 `a12Client.ts` 既有分支触发（`dispatchProtocolReply` 不触发），非死声明；`onReorderCharactersResult` 已不在声明中。

---

## 4. t27 RV-01～RV-08 逐项复核

### RV-01（0:7 交易邀请 type）— **resolved**
- 实现：`notify.ts:84-97` `decodePartyInvite` 读 `type = r.u8()`；`type===1` 读 `arg` + `createdAt`（剩余≥4 时 `u32`，否则 0），返回 `{type, actor, arg, fatigueUsed:0, stamina:0, createdAt}`；`type===0` 读 `arg` + `u16 fatigueUsed`（剩余≥2）+ `u16 stamina`（剩余≥2，否则 100）。`dispatch.ts:93-96` case 7：`inv.type===1` → 只触发 `cb.onTradeInvite({actor,arg,createdAt})`；否则 `cb.onPartyInvite(inv)`。`types.ts:24-37` `PartyInvite` 含 `type:number`、`createdAt?:number`。
- 对照服务端：`lib/party.js:278` `writer().u16(actor).u8(0).u32(arg).u16(fatigueUsed).u16(stamina)`（11 字节）；`lib/trade.js:60` `writer().u16(actor).u8(1).u32(arg).u32(createdAt)`（11 字节）。一致。
- 独立探针：组队 11 字节 → `remaining=0`、`onPartyInvite {type:0,actor:1234,arg:42,fatigueUsed:30,stamina:77}`；交易 11 字节 → `remaining=0`、`onTradeInvite {actor:1234,arg:42,createdAt:1790000000}`；`createdAt=0/1/65535/65536` 全部 → `onTradeInvite`（不再误判组队）。t26 `checks.I` 同结论（`firedCbs=['onTradeInvite']`）。
- 测试：`notify.test.ts:298-329` 两体逐字节 + createdAt 边界（`ti0.createdAt=0`、`ti1=1`、`ti65k=65536`、组队 `createdAt===undefined`）；`dispatch.test.ts:398-415` 只触发对应回调。t26 报告 §13.3 F-01 关闭。

### RV-02（0:8 交易接受 12 字节）— **resolved**
- 实现：`notify.ts:103-118` `decodePartyAccepted` 读 `type`；`type===1` 读 `arg`、`r.u8()`（固定 0）、`createdAt`（剩余≥4），返回 `{type,actor,inviterActor:0,arg,createdAt}`；`type===0` 读 `inviterActor`（7 字节）。`dispatch.ts:99-106` case 8：`type===1` → 只触发 `cb.onTradeAccepted({actor,arg,createdAt})`；否则 `cb.onPartyAccepted(acc)`。`types.ts:37-52` `PartyAccepted` 含 `type`、`arg?`、`createdAt?`，`inviterActor` 注明 type=0 才有意义。
- 对照服务端：`lib/party.js:327` `u16(actor).u8(0).u32(pending.actor)`（7 字节）；`lib/trade.js beginPeer` `u16(accepter.actor).u8(1).u32(arg).u8(0).u32(created)`（12 字节）。一致。
- 独立探针：组队 7 字节 → `onPartyAccepted {type:0,actor:1234,inviterActor:5678}`、`remaining=0`；交易 12 字节 → `onTradeAccepted {actor:1234,arg:42,createdAt:1790000000}`、`remaining=0`。t26 `checks.I`/`M` 同结论（`tradeAccepted`、`tradeOpen=true`、`partyResult=''`）。
- 测试：`notify.test.ts:332-…` 两体（含 `after.remaining()===0`）；`dispatch.test.ts:417-435` 只触发对应回调且 `remaining===0`；`tests-protocol-ui` 的 `ui-mount.test.ts:115-127`（04:21 更新）改用 `type=0` 与 `onTradeInvite`/`onTradeAccepted`。
- 联动：`protocol-ui/state.ts:193-204` 删除启发式、`onPartyInvite` 仅 `type===1` 兜底 → `tradeInvite` 否则组队；`state.ts:249-257` `onTradeInvite` 写 `tradeInvite`、`onTradeAccepted` 写 `tradeAccepted` 且 `tradeOpen=true`。t26 `M` 项确认交易接受不再误报组队。**消费侧的剩余项（`trade:accept` 清邀请、`onPartyAccepted` 文案、UI 其他 RV-UI）归 t39→t40**；t22 的 `onPartyAccepted` 仍写「队员已接受邀请」，但 dispatch 已保证 type=1 不会走到它（t26 M 的 `partyAcceptedOnly_0_8` 仅 type=0 时触发）。

### RV-03（1:234 售货机 26 字节/项）— **resolved**
- 实现：`dispatch.ts:624-641` case 234 `for (let i = 0; i < n && r.remaining() >= 26; i++) { r.u8(); changes.push(r.bytes(25)) }`。对照服务端 `1_234_USE_VENDING_MACHINE.js:20`（`w.u8(0); inv.writeRow(w,row)`）+ `lib/inventory.js writeRow` 25 字节（2+4+4+1+2+1+4+1+2+4）→ 26 字节/项。
- 独立探针：两段变化项 `changes.length=2`、`changes.map(len)=[25,25]`、`changes[0]` 逐字节等于 writeRow、`remaining=0`。t26 更新后 `checks.J2.pass=true`：`serverRowBytes=26`、`changesCount=2`、`changesLens=[25,25]`、`rowAContentMatches/rowBContentMatches=true`、`readerRemainingAfterDispatch=0`、头部字段一致；旧 `F-PROTO-234-ROW-SIZE` 假阳性已消除（`legacyStaticSimulation` 仅对照、不参与 finding）。
- 测试：`dispatch.test.ts:438-467` 两段用例断言 `changes.length=2`、每段 25 字节、内容等于 row1/row2、`r.remaining()===0`。
- 文档：`docs/reverse/protocol-boundary.md:236` 已由「21 字节」改为「u8 空间 0 + 25 字节 inventory.writeRow = 26 字节/项」并补 writeRow 字段分解；`docs/impl/protocol-layer.md:44` 记录 26 字节/项。

### RV-04（`onReorderCharactersResult` 死声明）— **resolved**
- 实现：`src/protocol/callbacks.ts` 中已无 `onReorderCharactersResult`（grep 残留只在文档说明段落）；`docs/impl/protocol-layer.md:350`/§8 注明 1:296 无回包、UI 本地乐观更新。t26 `checks.F.declaredCount=138`（原 139）、`declaredNeverTriggeredAnywhere=[]`。`dispatch.ts` case 296 仍 `return true` 消费帧，不触发回调。符合 t27 建议 (a)。

### RV-05（1:49 评分映射配置驱动）— **resolved（方案 b）**
- 实现：新增 `src/protocol/rankConfig.ts`（160 行）：`A12_RANK_CODES=[105,95,85,70,55,45,40,35]`、`A12_DEFAULT_RANK_GRADES=[99,97,95,81,76,71,66,61]`、`A12_CODE_TO_GRADE`、`parseA12RankConfig(text)`、`getPlayResultRankGrades()`、`getPlayResultRankConfig()`、`setPlayResultRankConfig(cfg|null)`、`resetPlayResultRankConfig()`、`buildA12PlayResult(dungeonId,difficulty,rawScore,elapsedMs,cfg?)`。`encode.ts:646-663` `encodePlayResult(score, rankCode=85)`：`0<=score<=100` 直接发 `round(score)`；否则从 `getPlayResultRankGrades()` 取档（`rankCode>=A12_RANK_CODES[i]` 时 `grades[i]`，否则 30）；不再硬编码段位表。`index.ts:20-24` 导出全部 API（含类型 `A12RankConfig`）。
- 对照服务端：`lib/settlement.js:19-21` 的 RANK_CODES/DEFAULT_RANK_GRADES/CODE_TO_A12_GRADE 与 `rankConfig.ts:16-24` 一致；`loadRankConfig`（L29-84）的解析口径（去 `//` 注释、段名小写、`[rank grade]` 每 token `parseInt` 0..255、`[dungeon clear time average]` `parts.length>=7` 且 `party===1`、`[dungeon clear time reduction bonus]` `parts.length>=2` 且 bonus 0..255、`grades.length>=5 ? grades : DEFAULT`）与 `rankConfig.ts:43-87,90-109` 逐条一致；`buildA12PlayResult`（L94-119）的 `s=clamp(rawScore|0,0,100)`、`diff=clamp(difficulty|0,0,4)`、`avgRow[diff]`、`timeBonus`（`threshold<=saved` 取最后一个）、`rankByte/rankCode/rankBonusIndex` 循环与 `rankConfig.ts:128-160` 同构。`settlement.playResult`（L159-181）仍只采信 `body[0]`，`b0<=100` 才采信，故 0..100 直接发与 >100 映射两种路径均由服务端权威接收/回退，`encodePlayResult` 只发 1 字节首字节。
- 独立探针：默认 8 档 → `[99,97,95,81,76,71,66,61]`；注入 `[90,80,70,60,50,40,30,20]` → `[90,80,70,60,50,40,30,20]`；不足 5 档 → 回退 `[99,95,76]`（105/85/55 → 99/95/76）。探针在注入自定义表 `[90,80,70,60,50,40,30,20]` 后调用 `encodePlayResult(9000,85)=70`，再以同一表调用 `buildA12PlayResult(0,0,70,0,{grades,averages:{},bonuses:[]})` → `{rawScore:70, timeBonus:0, rankByte:70, rankCode:85, rankBonusIndex:2}`（`i=2`：70≥70 → `rankByte=grades[2]=70`、`rankCode=A12_RANK_CODES[2]=85`），与服务端 `buildA12PlayResult` 同构；默认表下 `encode.test.ts:382-420` 已断言各档反推一致。非缺陷。
- 测试：`encode.test.ts:358-380` 逐档（105..35→99..61、<35→30、0..100 透传、负/NaN 走映射）；`382-420` 与 `buildA12PlayResult` 对拍（默认表无奖励 rankCode 一致；带 PVF 耗时/奖励只升不降：`76+7=83→81→A(70)`、`95+5=100→SSS(105)`、`60s→bonus 0→85`）；`422-451` 注入自定义表（90..20）与回退（不足 5 档/空表/null → 默认）；`453-471` `parseA12RankConfig` 与 `loadRankConfig` 同口径（注释/分段/party=2 不采/非法值）。t26 `checks.J3.pass=true`。
- t20 接线提示（未完成项，非缺陷）：`docs/impl/protocol-layer.md` §4 记录启动/切版本时 `setPlayResultRankConfig(parseA12RankConfig(pvfText))`；当前 `main.ts`/`dungeonEngine.ts` 无调用（t20 待接线）。

### RV-06（1:15 `onStartGameResult(code)`）— **resolved**
- 实现：`a12Client.ts:854-861` 丢弃首字节 `r.u8()`，`code=r.u8()`，`cb.onStartGameResult?.(code)`；`code===0x16` 时额外 `cb.onDungeonEntered?.(false,0x16)`；`callbacks.ts:267` `onStartGameResult?: (code:number)=>void`。对照服务端 `lib/dungeon.js:433` `writer().u8(0).u8(0x15)`（成功进入选择界面）与 `lib/dungeon.js:1223` `writer().u8(0).u8(0x16).u8(0)`（疲劳不足）。一致。
- 测试：`client-transport.test.ts:183-203` 断言 `start:21`（0x15=21）与 `start:22`（0x16=22），不再把 `ok` 固定 false；`dispatch.test.ts` 中 `d(1,15,{0,0x15})`/`{0,0x16,0}` 与 1:21/46/48 断言沿用。
- 消费方：`main.ts`/`protocol-ui` 当前无 `onStartGameResult` 引用；t20 接线时按 code 处理 0x15 成功/0x16 疲劳。非 t35 缺陷（t27 RV-06 指签名/语义，已解决）。

### RV-07（测试补齐）— **resolved**
- `tests-protocol` 由 52 → **61 pass**：新增 `notify.test.ts` 0:7/0:8 两体（含 createdAt 0/1/65536、`remaining===0`）；`dispatch.test.ts` 0:7/0:8 分派（只触发对应回调）+ 1:234 两段 25 字节；`encode.test.ts` 1:49 4 条（逐档、对拍、注入/回退、解析）；`client-transport.test.ts` 1:15 新语义；`tests-protocol-ui` 的 `ui-mount`/`ui-actions` 更新为 type/onTradeInvite（04:21）。本轮 04:30 与 04:45 两次复跑均 61/61（04:29 的 UI 为 19/19，t39 后归 t40）。

### RV-08（文档同步）— **基本 resolved；1 行残留见 §7 low 观察**
- 已核对：`docs/impl/protocol-layer.md` L34（rankConfig 文件职责）、L44（dispatch 测试 19 用例含 0:7/0:8/1:234）、L123-124（1:49 配置口径、1:15 新语义）、L131（t35 RV-05 最终口径 b）、L144-145（10/11 行 type 分派）、L276-277/§6（0:7/0:8 type=1 → onTradeInvite/onTradeAccepted）、L295-299（两体字节 + 测试 + t26 `checks.I`）、L350（未完成项 4 已改为已修复）、L365-377（变更清单含 types/rankConfig/index/state/tests）。
- `docs/impl/protocol-ui.md` L153（trade:accept 注明 0:7 type=1 → onTradeInvite）、L320（交易邀请 type 已修复段）、L322（arg 语义）、L358（启发式已删、type 分派）。
- `docs/reverse/protocol-boundary.md` L109-110（0:7/0:8 两体 + 回调分派）、L147（1:192 无失败分支）、L236（1:234 26 字节/项 + writeRow 分解）、L330（0:225 祭坛 START_MAP → `onAltarStartMap`）、L342（208/209 → `onNpcFavor`/`onNpcMood`）、L345（塔 156/157/158 → `onTowerRanking`/`onTowerReward`/`onTowerEplp`）、L230（1:102 durability）。
- **残留（low）**：`protocol-boundary.md` §4 下行表 L289-290 仍只写组队（`0:7 PARTY_INVITE`/`0:8 PARTY_ACCEPTED` 仅组队体与 `onPartyInvite`/`onPartyAccepted`），未补「交易 type=1 → `onTradeInvite`/`onTradeAccepted`」；§3.1 L109-110 已同步，属文档内部不一致。另 `protocol-layer.md` L350 处 grep 命中的 `onReorderCharactersResult` 是「已删除」说明文字（正常）。`docs/impl/protocol-layer.md` L365-377 变更清单未列 `tests-protocol/*` 之外？已列（L44/§9）。`docs/impl/protocol-ui.md` §1 仍写 28 modules 的旧构建产物快照（t22 当轮口径）——非 t35 需改。

---

## 5. 越界与范围核对（t35）

- **outOfScope 文件未被 t35 触碰**：`web-client/src/main.ts`、`dungeonEngine.ts`、`input.ts`、`types.ts`、`pvfCatalog.ts`、`pvfFormat.ts` 的 mtime 均为 02:36–03:36（早于 t35 的 04:17–04:26）；`web-client/core` 最新 mtime 04:38:25 的 `data.go`/`sim.go` 属并行线（线 A 物理/数据），非 t35；`public/wasm/core.wasm` 03:28:26；`src/main/java` 最新 `VersionAdminController.java` 为 12-30。**`web-client/src/pvfWorker.ts` mtime 04:38:25（晚于 t35），属并行线改动**——04:45 我复跑 `npx tsc --noEmit` 报 3 个错误（`pvfWorker.ts(437,5)`/`(448,5)` `Cannot find name 'currentManifest'`、`(580,32)` `Function lacks ending return statement`），全部在 `pvfWorker.ts`，不在 t35 文件、也不在协议层；04:29 同一命令 exit 0、04:31 build exit 0（31 modules）——即 t35 当轮与协议层无类型错误；**04:45 的 tsc 失败归并行线对 pvfWorker.ts 的未完成改动，非 t35 缺陷**（建议 captain 转告该线修复；t36 判定不受影响，因为验收针对 t35 协议层且在 04:29 时点已通过）。
- **t35 实际改动与披露**：`git diff --numstat -- web-client/src/a12Client.ts` = `73 172`（245 变更行，首轮 239；增量来自 1:15 修复）；`src/protocol/{notify,dispatch,encode,types,callbacks,index}.ts`、`src/protocol/rankConfig.ts`（新增）、`src/protocol-ui/state.ts`、`tests-protocol/{notify,dispatch,encode,client-transport}.test.ts`、`tests-protocol-ui/{ui-mount,ui-actions}.test.ts`、`docs/impl/{protocol-layer,protocol-ui}.md`、`docs/reverse/protocol-boundary.md` 的 mtime 均 04:17–04:27（t35 窗口）。
- **对「自动生成的 inScope 碎片未逐字列全」的判定**：t35 的 inScope 是 findings 文本碎片（含 `state.ts`、`web-client/src/protocol/callbacks.ts`、`docs/impl/protocol-ui.md`、`docs/reverse/protocol-boundary.md` 等），outOfScope 明确列了 `main.ts`/`dungeonEngine.ts`/`input.ts`/`types.ts`/`pvfCatalog.ts`/`pvfFormat.ts`/`pvfWorker.ts`/`core`/`public/wasm`/`src/main/java`。未在 `changedPaths` 数组列出的 `src/protocol/types.ts`（PartyInvite/PartyAccepted 增 `type` 等）、`src/protocol/rankConfig.ts`（新增）、`src/protocol/index.ts`（导出 API）、`src/protocol-ui/state.ts`（删启发式/交易状态）、`tests-protocol/{notify,encode,client-transport}.test.ts`、`tests-protocol-ui/{ui-mount,ui-actions}.test.ts`、`docs/impl/protocol-ui.md` 均为 **RV-01/02/05/06/07/08 实现所必需**：`types.ts` 是 PartyInvite/PartyAccepted 的 `type` 字段所在（t21 的首轮改动本就在该文件），`rankConfig.ts`/`index.ts` 是 RV-05 的配置数据层与对外导出，`state.ts` 是 t27 RV-01 明确要求 t22 删除启发式的消费侧联动，tests 是 RV-07。**不属 outOfScope 任一条，不构成越界**；且 t35 已在 output 逐项如实披露（captain 提醒中的 `protocol/types.ts` 与 outOfScope 的 `web-client/src/types.ts` 是不同文件，后者未被触碰）。`changedPaths` 不完整是工具校验限制（inScope 碎片未含这些路径），建议后续 t39/t40 的 repair 任务把完整文件清单写入 inScope，避免同样问题。
- **t35 未改 t26 独立脚本**：`web-client/scripts/protocol/*` mtime 为 04:33:59（t26 所有者自行更新，非 t35）；t35 output 已说明「独立验证不可篡改，未改 t26 脚本，建议所有者更新」；链接 t26 §13 完成更新。**本审查未改 docs/verify、scripts/protocol、dist（build 产物已恢复）与团队状态**。

---

## 6. 非阻塞观察（low，不构成 needs_revision）

1. **notify.test 用例标题笔误**：`tests-protocol/notify.test.ts:298` 标题写「type=1 交易（10 字节，u32 createdAt）」，但交易体是 11 字节（`u16+u8+u32+u32`），正文断言 `tradeBody.length===11` 正确；`dispatch.test.ts:407` 注释与 `protocol-layer.md:295` 均写 11 字节。建议把标题改为 11 字节，避免文档检索误读（纯标题问题，不影响断言与实现）。
2. **t8 §4 下行表 L289-290 残留旧行**：`docs/reverse/protocol-boundary.md` §4 的 `0:7 PARTY_INVITE`/`0:8 PARTY_ACCEPTED` 两行仍只写组队体与 `onPartyInvite`/`onPartyAccepted`（§3.1 L109-110 已写两体 + 分派），文档内部不一致；建议在这两行补「type=1 交易 → `onTradeInvite`/`onTradeAccepted`（见 §3.1）」。属 docs 同步的 1 行 low。
3. **1:49 低分边界（0..100 直传 vs 调用方累计分）**：`encodePlayResult` 对 `score ∈ 0..100` 直接透传为「实时评分」（t8 既定语义），而 `dungeonEngine.ts:918-925` 传的 `rawScore` 是副本累计分（0..8000+）并按 8000/6000/4500/3000 阈值给 `rankCode`。若某次累计分恰好落在 0..100，会被服务端按实时评分重算段位（如 50→F(30)，本地 rankCode 为 55），与本地 `computedRankIdx` 不一致；累计分通常 >100 时无影响。建议 t20/t39 接线时确认：调用方应传「实时 0..100 评分」（PC 语义）或让 `encodePlayResult` 增加显式模式（`realtime` vs `rankMap`），避免低分累计分被误当实时分。非 t35 回归项（t27 RV-05 的方案 b 已达成配置驱动；此边界为设计观察）。
4. **`onStartGameResult`/`rankConfig` 接线未完成**：`main.ts`/`dungeonEngine.ts`/`protocol-ui` 当前无 `onStartGameResult` 调用、无 `setPlayResultRankConfig(parseA12RankConfig(...))`；t20 启动/切版本时需接（`protocol-layer.md` §4/§8 已写），属 t20 待办、非 t35 缺陷。
5. **t39 并行修改**：04:36:38–04:42:23 `src/protocol-ui/{state,actions,module,panels,index}.ts` 被 t39 修改（RV-UI 修复）；本报告的 19/19 UI 单测为 04:29（t39 前）快照；当前 UI 状态与 0:8/0:7 消费侧剩余项由 t39→t40 复审，t36 不判定。
6. **`pvfWorker.ts` 并行线 tsc 失败（环境观察）**：04:38:25 的并行改动导致 `currentManifest` 未定义/`loadAudioXml` 缺少返回，04:45 `npx tsc --noEmit` exit 2（3 errors，均在该文件、非协议层）；04:29 时点 tsc exit 0、04:31 build exit 0。建议 captain 让该线修复后重跑；t36 以 04:29 时点验收结果为准。

---

## 7. 残余不确定性与后续

- **未做**：真实双客户端/服务端联调（0:7/0:8 交易邀请/接受两阶段、1:234 售货机多条目真实回包、1:49 与 PVF `ranksysteminfo.etc` 真实注入后的段位对拍）；浏览器 E2E。本审查为读码 + 服务端脚本对拍 + 当前字节独立探针 + t26 更新脚本复跑 + tsc/build/test:wasm/单测复跑。
- **快照**：HEAD `c25029d`（未提交）；协议层 04:17–04:26 稳定；t39 于 04:36–04:42 改 protocol-ui；pvfWorker 04:38:25 并行改动导致 04:45 tsc 失败（非 t35）。**04:29 时点**的 tsc/build/test:wasm 与 04:38 的 t26 脚本、04:45 的 tests-protocol 61/61 作为本轮验收依据；t35 的验证记录（`output`/`commandsRun`）与此一致。
- **后续（非 t36 判定）**：t39（RV-UI-01..11 的 UI 修复，含 0:8/0:7 消费侧剩余、`trade:accept` 清邀请、guild 分页、`init` 重置等）→ t40 复审；t20 接线 `onStartGameResult(code)`、`setPlayResultRankConfig(parseA12RankConfig(pvfText))`、main.ts 挂 `protocolUi`；并提醒并行线修 `pvfWorker.ts` 的 tsc 报错。

---

## 8. 参考

- t27 审查（首轮）：`docs/review/protocol-layer/round-1.md`（RV-01～RV-08）
- t35 输出与证据：`.agent-teams/web-client-reverse-parity/team.json` 中 t35 output（含披露的额外改动文件清单）；`docs/impl/protocol-layer.md` §2/§4/§6/§7/§8/§9
- t26 复核：`docs/verify/protocol/report.md` §13（388 行，t35 后复核）、`docs/verify/protocol/evidence/protocol-independent.json`、`web-client/scripts/protocol/verify-protocol.mjs`（04:33:59 更新，J2 改调产品 `dispatchProtocolReply`、新增 J3）
- 服务端脚本：`src/main/resources/scripts-ch12/lib/{party.js,trade.js,inventory.js,settlement.js,dungeon.js,guild.js}`、`channel/{1_10_REQ_PEER,1_11_RES_PEER,1_15_START_GAME,1_49_SET_PLAY_RESULT,1_234_USE_VENDING_MACHINE}.js`
- 本轮命令证据：§3 表；独立探针 `%TEMP%/review-c-t36-probe.mjs`、`%TEMP%/review-c-t36-protocol2.json`（均未入仓库）
