# 协议客户端层独立审查（t27 · 第 1 轮）

- 审查对象：t21 协议客户端层（`web-client/src/protocol/**`、`web-client/src/a12Client.ts` 扩展、`web-client/tests-protocol/**`、`docs/impl/protocol-layer.md`）
- 审查依据：`docs/reverse/protocol-boundary.md`（t8 定稿：P0 46 / P1 54 / P2 12 = 112；下行 66）、服务端脚本 `src/main/resources/scripts-ch12/**`、`docs/impl/protocol-layer.md`、`docs/verify/protocol/report.md`（t26 独立验证）
- 审查者：reviewer-c（attempt `b407d68d-4a74-4e65-b211-447b0e78238f`）
- 时间：2027-01-01 03:55–04:10 +08:00
- 写范围：仅本文件（`docs/review/protocol-layer/round-1.md`）；未改任何产品源码、测试、dist、t8/t26 文档或 team 状态
- 快照：`git rev-parse HEAD` = `c25029db41a1289398e826f2bc0520da66a00f74`；工作区存在并行任务改动（见 §7），t21 未提交

---

## 1. 结论（verdict）

**verdict = needs_revision（不通过）**；任务状态按合同置 **failed**。

t21 的命令表、112 个缺口编码器/发送门面、66 个下行通知解码与分发主体已落地，命令号/名称/分组/优先级与 `scripts-ch12` 和 t8 清单逐项一致，三项验收命令（tsc / build / test:wasm）与协议单测 52/52 均通过，未见越界修改产品文件的证据。但协议层在 **0:7 交易邀请、0:8 交易接受、1:234 售货机回包** 三处存在与服务端真实字节不符的功能缺陷（t26 已用动态回放复现，本轮在**当前工作区字节**上逐条复核成立并独立定级为 **high**），且自测用例把相关盲区固化（1:234 用变化数 0、0:7/0:8 仅有组队 type=0 用例），52/52 全绿未能暴露这些缺陷。另有 1:49 评分映射硬编码且与「版本/PVF 配置驱动」目标冲突、1:15 新回调 `onStartGameResult` 的 `ok` 恒为 false 等 medium 问题，以及 1 项声明-行为不一致（low）。

**修复要求**：修复 RV-01～RV-07（至少 RV-01～RV-04）并补充对应字节级回归用例，重跑 tsc / build / test:wasm / tests-protocol 与 t26 独立脚本后提交复审（t28）。未修复前不得宣称「交易邀请/接受、售货机回包与 PC 行为一致」，也不宜把 t21 标记为完成。

---

## 2. 审查方法

1. 阅读 t21 实现文档与全部 `src/protocol/**` 源码（11 文件 3,819 行：codec 166、ids 378、types 853、callbacks 261、notify 889、dispatch 831、encode 657、commands 465、transport 53、index 105、transports/a12 51），逐项对照 `scripts-ch12/channel/1_*.js` 与 `lib/*.js` 的 reader/writer。
2. 在当前工作区**独立重跑**三项验收命令与协议单测，并复跑 t26 的只读核对脚本（输出写到 `%TEMP%`，不触碰 `docs/verify`）。
3. 对关键缺陷构造/对照服务端真实写入顺序，逐字节复核（0:7 组队/交易、0:8 组队/交易、1:234 回包、1:30/0:53/1:49/1:15/1:21/1:46/1:48 等既有 45 项修复）。
4. 检查 `a12Client.ts` 与协议层的接线（构造注入、`sendCmd`、`drainFrames`、cls=1 兜底、cls=0 `default`）、反向依赖、以及 t21 声明范围的边界。

---

## 3. 验收命令与证据（本轮实测）

| # | 命令（工作目录 `web-client`） | 退出码 | 结果摘要 |
|---|---|---|---|
| 1 | `npx tsc --noEmit` | **0** | 无类型错误 |
| 2 | `npm run build` | **0** | vite 6.4.6，30 modules transformed，built in 5.64s；产物 `dist/index.html 5.06 kB`、`dist/assets/pvfWorker-CEZj4cPo.js 58.08 kB`、`dist/assets/index-CoKsg9pB.css 5.04 kB`、`dist/assets/index-BofeWPuO.js 477.18 kB` |
| 3 | `npm run test:wasm` | **0** | `4 files, 900 frames, 100% bit-exact vs native`（240/180/180/300 帧，0 diff） |
| 4 | `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test "tests-protocol/*.test.ts"` | **0** | **52 tests / 52 pass / 0 fail**（ids-coverage 7、encode 12、notify 8、dispatch 16、client-transport 9） |
| 5 | `node --experimental-transform-types --import ./scripts/protocol/ts-resolve-hook.mjs ./scripts/protocol/verify-protocol.mjs --out %TEMP%/review-c-protocol.json` | **0** | `SUMMARY ids=157/112 notSent=0 replyNotTrue=0 notifyNotTrue=0 declaredNotTriggered=7 uiP0=44/46 highFindings=0` |

**build 对 tracked dist 的影响（本轮实测）**：构建前采样（04:02:07）`dist` 已有并行任务 04:00:09 重建的产物；构建后（04:02:26）`index.html` 5FEF2AB1D7E64F9D…、`index-BofeWPuO.js` F3C6A7CF98AF3759…、`pvfWorker-CEZj4cPo.js` C5EC41FD6A5E0437…、`index-CoKsg9pB.css` 22F00DE222A73BDF…、`wasm/core.wasm` 39B55233583BA5B8… 与构建前**逐文件 SHA256 完全一致**。即本次 `npm run build` 未改写任何 dist 文件内容（仅 mtime 变化），`git status -- dist` 与开工时相同（`D index-B-xcyYiT.js`、`D pvfWorker-C3QyqKSe.js`、`M index-CoKsg9pB.css`、`M index.html`、`M wasm/core.wasm`、`?? index-BofeWPuO.js`、`?? pvfWorker-CEZj4cPo.js`）——这些 M/D/未跟踪项属并行任务，**不归 t21、也不归本审查**。t21 自述的「build 后已还原 dist」在当轮可成立；当前 dist 与源码一致（哈希对比结论）。

**t26 证据复核**：t26 独立脚本在当前工作区字节上输出与其报告一致（`declaredNotTriggered=7`，其中 `onTradeInvite`/`onTradeAccepted`/`onReorderCharactersResult` 永不触发，其余 4 个由 `a12Client.ts` 既有修复分支触发）；`checks.I` 动态回放显示 0:7 交易邀请只触发 `onPartyInvite`（解码为 `{actor:1234,arg:42,fatigueUsed:15232,stamina:27313}`），0:8 交易接受只触发 `onPartyAccepted`（`{actor:1234,inviterActor:42}`）；`checks.J2` 显示 1:234 服务端每项 26 字节，客户端按 25 字节/项读取，单条后 `changes[0]` 仅 24 字节、剩余 1 字节。**以上为 t26 脚本输出，本轮同时用当前源码行号复核（见 §6）。**

---

## 4. 覆盖清单核对（t8 补齐清单 × 实现 × 脚本）

| 核对项 | 结果 | 证据 |
|---|---|---|
| `scripts-ch12/channel` 协议脚本 | 157 个、唯一 id 157 | `ids-coverage.test.ts` 用例 1；本轮 52/52 pass |
| `C2S` 常量表 | 157 个，id 集合与脚本一致；缺口 112 项 `@name` 与脚本一致（`ids-coverage.test.ts` 逐项断言） | `src/protocol/ids.ts:5-163`；本轮 pass |
| 既有 45 个上行 | `EXISTING_C2S_IDS` 45 个，与 `a12Client.ts` 的 `sendCmd(<id>)` 集合一致 | `ids.ts:168-171`；测试用例 3 pass |
| 112 缺口 = 157 − 45 | 一致 | `ids.ts:174-183`；测试用例 4 pass |
| 优先级 P0 46 / P1 54 / P2 12 | 与 t8 §3 尾清单（`docs/reverse/protocol-boundary.md:267-269`）逐项一致；`commandMeta` 名称/分组与脚本 `@category` 一致（分组计数：公会 16、组队 11、决斗 11、副职业 10、物品 10、拍卖 8、社交 8、个人商店 6、系统 6、副本 5、时装 4、商业 4、强化 3、设置 3、邮件 2、GM/角色/账号/技能/NPC 各 1） | 测试用例 4/5 pass；本轮独立脚本 `ids=157/112` |
| 112 个编码器 | 逐组与 `scripts-ch12` reader 顺序比对：组队/师徒（10/11/12/13/14/131/2/227/79-82）、交易(26)、好友/黑名单(63/64/128/129/130/273)、公会(70/71/76/77/136/149/150/151/161/162/163/164/165/166/167/168)、拍卖(192-199)、决斗(53-62/101)、个人商店(85-90)、物品/强化/时装(18/29/32/51/170/220/221/286/287/288/84/218/290/102/214/215/219)、商业(67/68/234/305)、副职业(179/253-261/270)、NPC(241)、副本(50/169/204/274/277)、系统/设置/GM/邮件(3/39/41/127/133/207/211/296/297/298/299/65/210/235/351) 抽查约 60 个函数的写入宽度与顺序，未发现除 §6 所列之外的字节差异 | `encode.ts` 全文；`commands.ts` 112 项门面（108 方法，5 个遥测由 `sendTelemetry(id)` 覆盖） |
| 112 个回包登记 | `dispatchProtocolReply` 覆盖全部 112 号；`isProtocolReplyId` 全 true；空体调用 112/112 返回 true、0 抛异常 | t26 脚本 `replyNotTrue=0`；`dispatch.ts:207-806` |
| 66 个下行通知 | `MISSING_S2C_IDS` 66 个与 t8 §4 集合一致；`dispatchProtocolNotify` 66/66 返回 true、0 抛异常；另补 5 个表外号（81/220/226/231/233） | `ids.ts:359-378`；`dispatch.ts:89-190`；t26 `notifyNotTrue=0` |
| 45 项字段漂移 3 必修 | 1:30 发 `[tree=0,A,B]`、回包读 `{1,tree,A,B}`（`a12Client.ts:935-942`）；0:53 先读 `u8` 标志再 `u32`（`a12Client.ts:1503-1511`）；1:49 首字节 0..100（`a12Client.ts:737-742`） | 本轮读码 + 协议单测用例 5/6/7 pass；服务端 `1_30_CHANGE_SKILLSLOT.js`（`u8 tree,a,b`）、`lib/cashshop.js:388`（`u8 1+u32`）、`lib/settlement.js:159-181`（只信 `raw[0]`）核对一致 |
| 交互缺口 1:15/1:21/1:46/1:48 | 均有回包分支并触发回调；1:21 删除 `remaining()===4` 的 Cera 分支、逐帧回调；1:15 另有 `onStartGameResult` | `a12Client.ts:855-860`（15）、`880-895`（21）、`1015-1025`（46/48/49）；协议单测用例 8 pass；服务端 `lib/dungeon.js:433/1223`、`lib/shop.js:113`、`1_46`、`1_48` 核对只读口径一致（**但 15 的 `ok` 语义见 RV-06**） |
| 1:19 空间 4 入口 | 协议层不改 wire，`sendMoveItem` 透传；入口归 t22/t20 | `a12Client.ts` 既有 `sendMoveItem`；t26 复核成立 |
| transport 抽象 | 共享 `transport.ts` 无密钥字面量；A12 密钥只在 `transports/a12.ts`；`createTransportForProfile('ch5')` 显式抛错、不回退 A12；`A12Client(core, gatewayBase?, transport?)` 可注入 | `transport.ts:45-48`；`transports/a12.ts:10-20`；协议单测用例 3/4 pass |
| 边界项 | 1:179 恒 `{0,17}`；1:77/149/151 不回包；1:2 外网 IP 须等于 TCP 来源（Web 桥不可用）；0:225 在 A12 为祭坛 START_MAP；1:296 不回包 | 服务端 `1_179`、`1_77`/`1_149`/`1_151`、`lib/party.js registerPeerAddress`、`lib/altar.js:19`、`1_296`；t26 §5.3；本轮抽读确认 |

覆盖结论：**命令表/门面/编码器/回包登记/下行解码在"有没有"的层面 112/112、66/66 成立**；"对不对"的层面在 §6 的三处协议存在字节级错误（RV-01～RV-03），需修复后才能认为覆盖有效。

---

## 5. 编码/解码/分发核对要点（与脚本证据一致的部分）

- `codec.ts`：`ByteWriter/ByteReader` 从 `a12Client.ts` 迁出，行为一致（越界读返回 0）；`a12Client.ts:9` 以 `export { ByteWriter, ByteReader, encodeGbk }` 保持既有导入路径。新增 `i32/peek/length/lenStrGbkCapped/fixedGbk` 未破坏旧语义。
- `ids.ts`：`C2S` 157 名称/号与脚本 `@name` 完全一致（t26 A 项 + `ids-coverage` 用例 2）；`MISSING_S2C_IDS` 66 与 t8 §4 一致；`EXTRA_S2C_IDS` 5 项有服务端发点依据（0:81 `privatestore` sendToArea、0:220/0:231 分解店、0:226 祭坛 `dungeon.js`、0:233 共享特效）。
- `encode.ts` 抽查与服务端一致：1:10 `u16 target+u8 type+u32 arg`（`1_10` 读同序；type 1 交易走 `trade.handlePeer` 的 `peek(2)===1`）；1:11 `u16 source+u8 type+u32 arg+u8 flag`（`1_11` 读 source/type、`seek(7)` 判 0x83；交易成功 `{1,u16 actor,u8 1,u8 0}` 与 `case 11` 读 `actor,type,可选 u8` 一致）；1:12 `u8 title+(title==0:u32 len+name)+u8 capacity+2 零字节`（`party.setInfo` 不读尾部 2 字节，无害，见 §8 观察）；1:53/54/61/62/101 与 `1_53`、`pvp` 读序一致（1:61 66 字节 `[22..53]` 8×u32、`[58..61]` u32 与 `pvp.opReport` 的 `seek(22)/seek(58)` 一致）；1:192-195 与 `auction` 读序一致；1:196/197 与 `auction.search` 读序一致；1:85-90 与 `privatestore` 读序一致（1:90 标题≤40、条目 14、记录 u16+u32+u8+u16+u32）；1:67 与 `cashshop.purchase` A12 读序一致；1:234 请求 `u32+u32+u16` 与 `1_234` 读序一致（回包见 RV-03）；1:241 `u16+u8+u16+u32+u32` 与 `npcgift` 一致；1:298 与 `mail.readSend` 一致；1:210 `u32 48+48 字节`、1:235 `u32 len+键位` 与 `settings` 读序一致；1:65 子命令读序与 `1_65` 一致。
- `notify.ts` 抽查：0:3/0:9（模式 0/1/2/3）/0:10/0:11/0:26 与 `party.js` writer 一致（0:9 的 `u16 1+u16 队号+u8 mode…`）；0:15/0:16/0:17/0:18 与 `trade.js:227` 等一致；0:41-0:49 与 `pvp.js` writer 一致（0:47 27 字节/行、尾部 `u16 firstActor+u16 0xFFFF+u32 0+u8 draw`；0:48 6×u32+u8+u8）；0:54/0:55/0:56 与 `friends.js` 一致（0:56 行 42 字节：1+1+1+30+2+1+1+4+1）；0:70/0:71/0:59/0:139/0:152/0:153/0:159/0:160/0:161 与 `guild.js` 一致；0:4 复用 `onStamina`（`fatigue.js:73-76` 发 `u8 虚弱值`）；0:66 对 `u16 2+u8 kind+u32 remain` 正确（`u16 7` 分支当前服务端无发点，见 §8）；0:208/0:209/0:283/0:219/0:220/0:231/0:233 与脚本一致；0:154-0:158 与 `tower` 一致；0:222-0:229 与 `altar` 一致；0:34 `u8+u32+u8+u8`、0:40、0:183、0:187、0:252、0:138、0:191、0:197 与各自 writer 一致；0:65/0:130 与 `social.chatBody` 一致。
- `a12Client.ts` 接线：`sendCmd` 经 `transport.encodeCommand`（与旧 13 字节头/AES/CRC 字节等价，`transports/a12.ts:29-39`）；`drainFrames` 经 `transport.decodeBody`（保留 0x78 9C/DA → zlib → 反混淆的回退链，`transports/a12.ts:40-49`）并可选 `dispatchIncoming`；cls=1 既有 `if/else` 链末尾 `else dispatchProtocolReply(cb,id,r)`（`a12Client.ts:1109-1112`）；cls=0 `default: dispatchProtocolNotify`（`a12Client.ts:1557-1562`）；既有 0:35/0:136/0:53/0:39 等分支保留，未被协议层遮蔽。既有 45 个回调成员未删除（`A12Callbacks extends ProtocolCallbacks`，新增全部可选）。

---

## 6. 结构化 findings

> 约定：`high` → 本轮 verdict=needs_revision；t26 将 F-01～F-04 标为 medium，本轮按**对真实用户路径的影响**重新定级：F-01/F-02/F-03 定为 high（交易邀请/接受与售货机回包在真实服务端字节下错误或从不触发），F-04 定为 low。每项均可由当前工作区源码行号直接定位，且 t26 独立脚本已在当前字节上动态复现（`checks.I`/`checks.J2`）。

### RV-01（high，t26 F-01）0:7 交易邀请 type 被丢弃，`onTradeInvite` 从不触发
- **file**: `web-client/src/protocol/notify.ts`（`decodePartyInvite`，行 79-86）；`web-client/src/protocol/dispatch.ts:93`；`web-client/src/protocol/callbacks.ts:122`
- **problem**：服务端 `lib/trade.js:60` 交易邀请写 `u16(actor).u8(1).u32(arg).u32(createdAt)`；`lib/party.js:278` 组队邀请写 `u16(actor).u8(0).u32(arg).u16(fatigueUsed).u16(stamina)`。`decodePartyInvite` 用 `r.u8()` 读掉 type 后**丢弃**，`PartyInvite` 无 `type` 字段，`dispatch` case 7 只调 `onPartyInvite`；`onTradeInvite`（`callbacks.ts:122`）声明但在 `src/protocol/**`、`a12Client.ts` 中**无任何触发点**（全文 grep 仅 callbacks.ts:122）。t26 动态回放：交易邀请只触发 `onPartyInvite`，载荷 `{actor:1234,arg:42,fatigueUsed:15232,stamina:27313}`（把 `createdAt=1790000000` 的低/高 16 位误作疲劳/健康度）。t22 只能用 `stamina>100 || fatigueUsed>156` 启发式区分（`protocol-ui/state.ts:193-206`），该启发式在真实 unix 秒下可用但 `createdAt=0/1/65536` 时误判为组队（`checks.I.heuristics`），且换时间基准/疲劳上限>156 会失效。t8 §3.1 要求交易路径触发 `onTradeInvite`。
- **requiredFix**：`PartyInvite` 增 `type: number`，`decodePartyInvite` 保存 `r.u8()`；`dispatch` case 7 当 `type===1` 时按交易布局读 `arg`、`createdAt`（并可选同时触发 `onPartyInvite` 或只触发 `onTradeInvite`，需与 t22 约定）；补 0:7 组队/交易两体字节对拍用例；同步 t22 `state.ts` 改用 `inv.type` 替换启发式（t22 侧修复，另列）。

### RV-02（high，t26 F-02）0:8 交易接受（12 字节）被按 7 字节组队体解码，`onTradeAccepted` 从不触发且 UI 误报组队接受
- **file**: `web-client/src/protocol/notify.ts:89-94`（`decodePartyAccepted`）；`web-client/src/protocol/dispatch.ts:94`；`web-client/src/protocol/callbacks.ts:123`
- **problem**：服务端 `lib/trade.js` 邀请方线程 `beginPeer` 发 `0:8 {u16 对方 actor, u8 1, u32 参数, u8 0, u32 对方创建时间}`（**12 字节**）；`lib/party.js:327` 组队接受发 `u16 actor + u8 0 + u32 inviterActor`（7 字节）。`decodePartyAccepted` 不分支读 type，仅读 `u16 actor + u8 + u32 inviterActor`，把交易 `arg` 当 `inviterActor`、尾部 5 字节未读；`dispatch` case 8 只调 `onPartyAccepted`。t26 动态回放：0:8 交易接受只触发 `onPartyAccepted`（`{actor:1234,inviterActor:42}`）；t22 实测把交易接受显示为「队员 1234 已接受邀请」、`tradeAccepted=null`、`tradeOpen=false`，邀请方不会打开交易面板。t8 §3.1 要求交易路径回调 `onTradeAccepted`。
- **requiredFix**：`PartyAccepted` 增 `type: number`；`decodePartyAccepted` 保存 `r.u8()`，`type===1` 时读 `arg`、`u8 0`、`createdAt`（12 字节）并触发 `onTradeAccepted`；`type===0` 保持 7 字节组队语义；补两体字节对拍与 dispatch 用例；t22 `state.ts:207` 在 0:8 交易时设置 `tradeAccepted`/`tradeOpen=true` 而非组队提示（t22 侧修复，另列）。

### RV-03（high，t26 F-03）1:234 售货机回包逐项 25 字节读取，服务端为 26 字节/项
- **file**: `web-client/src/protocol/dispatch.ts:612-628`（`case 234`，循环 621-625）
- **problem**：服务端 `channel/1_234_USE_VENDING_MACHINE.js:20` 写 `for (const row of updates) { w.u8(0); inv.writeRow(w, row); }`；`lib/inventory.js` 的 `writeRow` 为 `u16 slot + u32 itemId + u32 dataVal + u8 upgrade + u16 durability + u8 seal + u32 enchantCard + u8 amplifyType + u16 amplifyValue + u32 0` = **25 字节**（`isAvatarTab` 分支在售货机路径不触发），加 1 字节空间 = **26 字节/项**。t21 用 `for (...; r.remaining() >= 25; ...) { r.u8(); changes.push(r.bytes(24)) }`：每项只消费 25 字节、`changes[i]` 仅 24 字节；单条后剩 1 字节，多条时逐项错位，且 `remaining()>=25` 在最后一项剩 26 字节后剩 1 字节退出。t26 动态回放（`checks.J2`）确认 `serverRowBytes=26, changesFirstLen=24, clientReadsPerRow=25, leftoverAfterClientReadingOneRow=1`。`slot/materialLeft/rewardItemId/rewardCount` 在主字段区，不受影响；受影响的仅是 `changes` 原始字节（t22/主背包刷新依赖它）。t8 §3.8 表写「21 字节记录」同样过时（需同步文档）。
- **requiredFix**：`case 234` 改为每项 `r.u8(); changes.push(r.bytes(25))` 且循环条件 `r.remaining() >= 26`（或按 `writeRow` 25 字节结构逐字段解析）；补「2 段变化项」字节级用例；同步修正 t8/t26 的「21 字节」描述。

### RV-04（low，t26 F-04）`onReorderCharactersResult` 声明但永不触发
- **file**: `web-client/src/protocol/callbacks.ts:253`；`web-client/src/protocol/dispatch.ts:365`（case 296 仅 `return true`）
- **problem**：`callbacks.ts:253` 声明 `onReorderCharactersResult?: (ok:boolean)=>void`，但 `dispatchProtocolReply` 的 case 296 只消费帧返回 true（`dispatch.ts:365`），服务端 `1_296_CHANGE_CHARAC_SLOT.js` 无 reply（t26 §5.3 复核），因此该回调永不触发。声明与行为不一致，t22/集成若挂接会永远收不到结果。
- **requiredFix**：二选一并写入文档——(a) 删除该回调声明（1:296 无回包），由 UI 本地乐观更新；或 (b) 保留声明并在 `callbacks.ts`/`docs/impl/protocol-layer.md` 明确标注「1:296 服务端不回包，永不触发，仅为未来服务端补回包预留」。建议 (a)，避免下游误用。

### RV-05（medium）1:49 评分映射硬编码在 `encode.ts`，与「版本/PVF 配置驱动」目标冲突且与 t8 口径不一致（t26 §10.3 留待 t27 判定）
- **file**: `web-client/src/protocol/encode.ts:635-657`（`encodePlayResult`）；调用方 `web-client/src/dungeonEngine.ts:918-925`；`web-client/src/a12Client.ts:737-742`
- **problem**：调用方 `dungeonEngine.ts:918-925` 按 `rawScore` 阈值（8000/6000/4500/3000/55）得到 `rankCode`（105/95/85/70/55），再 `sendPlayResult(rawScore, rankCode)`。`encodePlayResult` 对 `score>100` 一律按 `rankCode` 阈值映射为固定档位分（105→99、95→97、85→95、70→81、55→76…），即把所有 S 级（rawScore 4500-5999）都发 95、SS 级发 97、SSS 级发 99。但服务端 `lib/settlement.js:159-181` 只把 `body[0]` 当 0..100 的**实时评分**（`lastA12Score=b0`），再由 `buildA12PlayResult(dungeonId, difficulty, lastA12Score, clearMs)` 以 PVF `etc/ranksysteminfo.etc` 的 `[rank grade]` 表反推 `rawScore/rankCode`。因此：(1) 客户端发送的「段位阈值分」并非 PC 的实时评分，服务端的段位/分数以自身公式为准，可能与本地 `computedRankIdx` 不一致；(2) 映射阈值是**硬编码**的 A12 默认值，换 PVF 后 `[rank grade]`/`etc/ranksysteminfo.etc` 阈值不同会失配，违反「数据/版本配置驱动、支持更换 PVF」的团队目标；(3) t8 §5 的建议是 `b0>100`（如 `0xFF`）让服务端回退副本累计分，t21 改成了映射方案且文档 §4 已承认与 t8 不同。
- **requiredFix**：由 t11/t20 明确 1:49 的最终口径并二选一：(a) 发送真实 0..100 实时评分（由客户端战斗表现计算，需数据来源）；或 (b) 保留映射但从版本 profile/PVF 的 rank 表读取阈值（禁止 `encode.ts` 内硬编码 99/97/95/…），并覆盖缺失表时的回退；或 (c) 发 >100 触发服务端回退（按 t8）。无论哪种，都需在 `docs/impl/protocol-layer.md` 写明、补对应单测，并验证服务端 `buildA12PlayResult` 在 A12 默认表下与本地 `computedRankIdx` 的段位一致性（真实联调或脚本对拍）。

### RV-06（medium）1:15 新增回调 `onStartGameResult(ok, code)` 的 `ok` 恒为 false，命名/签名与服务端语义不符
- **file**: `web-client/src/a12Client.ts:855-860`；声明 `web-client/src/protocol/callbacks.ts:260`
- **problem**：服务端 `lib/dungeon.js:433` 对 1:15 只发 `{0, 0x15}`（A12 安全空分支，进入选择界面成功）或 `lib/dungeon.js:1223` 发 `{0, 0x16, 0}`（疲劳不足）。首字节恒为 0，`a12Client.ts` 用 `const ok = r.u8() === 1; const code = ok ? 0 : r.u8(); cb.onStartGameResult?.(ok, code)` → `ok` 永远为 false；单测 `client-transport.test.ts:191-203` 已把 `start:false:21`/`start:false:22` 固化。t20 接线时若按 `ok` 判断「进入副本成功/失败」会把正常进入选择界面误报为失败；t8 §5 的原意是「0x15 为安全空分支（成功/无提示），0x16 才是疲劳不足」。
- **requiredFix**：改为与服务端语义一致的签名（例如 `onStartGameResult(code: number)`，或 `ok = (code === 0x15)` 并明确 `code`），更新 `callbacks.ts` 声明、单测与 `docs/impl/protocol-layer.md`；t22/t20 消费处按新语义处理（0x15 视为成功进入选择界面，0x16 提示疲劳不足）。

### RV-07（medium）协议自测存在盲区，52/52 全绿未覆盖服务端真实交易体与 1:234 多条目
- **file**: `web-client/tests-protocol/dispatch.test.ts:319`（1:234 用 `u16(0)` 变化数）；`web-client/tests-protocol/notify.test.ts:13-18`（0:7 只测 type=0 组队体、0:8 只测组队体）；`web-client/tests-protocol/dispatch.test.ts` 中 `onPartyInvite`/`onPartyAccepted` 无 type 断言
- **problem**：`dispatch.test.ts:319` 构造 1:234 回包时 `updates.length=0`，循环体一次都不执行，因此 RV-03 的 25 vs 26 字节读取不会被发现；`notify.test.ts` 只构造 `u8(0)`（组队）的 0:7/0:8 体，没有 `u8(1)` 交易邀请（10 字节）与交易接受（12 字节）用例，也没有 `onTradeInvite`/`onTradeAccepted` 断言，因此 RV-01/RV-02 不会暴露。`tests-protocol` 52/52 pass 只能证明既有断言（自造字节）成立，不能证明与服务端真实字节一致——本轮验收命令看似全绿，实际带缺陷通过。
- **requiredFix**：修复后补测试（均按服务端 writer 顺序构造、不取自实现）：① 0:7 type=0（7 字节 + 尾部 u16×2）与 type=1（`u16+u8 1+u32+u32`，10 字节）两体，断言 `type`、`createdAt` 与触发回调；② 0:8 type=0（7 字节）与 type=1（`u16+u8 1+u32+u8 0+u32`，12 字节）；③ 1:234 至少 2 段变化项（每段 `u8 0 + 25 字节 writeRow`），断言 `changes.length`、每段 25 字节、无剩余；④ 1:15 按新语义断言；⑤ 1:49 映射（若保留）逐档断言。修复后重跑 `tests-protocol` 与 t26 独立脚本（`declaredNotTriggered` 应只剩合理项）。

### RV-08（low）实现文档与 t8 过时段需同步，否则下游按文档接线会误判
- **file**: `docs/impl/protocol-layer.md` §2（行 31：`decodePartyInvite` 未提 type）、§6 说明（行 292：自述「PartyInvite 不含 type；若后续要拆分 onTradeInvite 可在 t22/集成阶段扩展类型」却已声明 `onTradeInvite`/`onTradeAccepted`）、§4（行 122：1:49 映射未标注与 t8 建议不同）；t8 过时项：`docs/reverse/protocol-boundary.md:285`（1:234 写「21 字节记录」）、§4 0:225 的 ROOM_CLEAR_GATE 命名（实现已按 `onAltarStartMap`，见 t26 §3.3）
- **problem**：文档自述的边界（"PartyInvite 不含 type"）与 callbacks 已声明交易回调、t8 要求触发交易回调之间存在矛盾；1:234 记录大小、0:225 命名、1:102 回包字段名、塔 157/158 回调名在 t8 与实现之间不一致；t22 文档的启发式在 RV-01/RV-02 修复后应删除，否则双重分类。
- **requiredFix**：修复 RV-01～RV-06 后同步 `docs/impl/protocol-layer.md`、`docs/impl/protocol-ui.md`、`docs/reverse/protocol-boundary.md` 的过时段（可另立文档同步任务，不阻塞代码修复）；在 `docs/impl/protocol-layer.md` §4 注明 1:49 的最终口径与是否配置驱动。

> **定级说明**：RV-01/RV-02 属 P0 交易/组队路径（1:26 SET_TRADE_STATE 为 P0，其邀请/接受依赖 0:7/0:8），RV-03 属 P1 1:234；三者均有服务端真实字节与 t26 动态回放证据，故定 high。RV-04/F-04 低危。RV-05/RV-06 属设计/接口语义问题，定 medium，不单独阻塞但建议本轮一并处理（RV-05 涉及版本化目标，RV-06 影响 t20 接线正确性）。RV-07 是测试覆盖问题，定 medium（修复后必须补，否则回归无保障）。RV-08 文档同步 low。

---

## 7. 范围与越界核对（t21 声明：未改 main.ts / dungeonEngine.ts / input.ts / types.ts / pvf* / core / public-wasm / src/main/java / package.json / tsconfig.json）

- **能直接核对的**：
  - `git rev-parse HEAD` = `c25029d`；t21 全部成果为工作区未跟踪/修改（无 commit 可归属）。
  - `web-client/src/protocol/**` 11 文件全部为 `??`（未跟踪）；`web-client/tests-protocol/**` 6 文件全部 `??`；`docs/impl/protocol-layer.md` 为 `??`（docs/impl/ 未跟踪）。
  - `git diff --numstat -- web-client/src/a12Client.ts` = `69 170`（239 变更行），与 t21 自述一致；diff 内容仅限：codec 导入/re-export、transport 注入与 `protocol` 门面、`sendCmd`/`drainFrames` 改走 transport、cls=1 兜底 `dispatchProtocolReply`、cls=0 `default` → `dispatchProtocolNotify`、1:30/0:53/1:49 修复、1:15/1:21/1:46/1:48/1:49 新回调分支。**未发现 a12Client 中有越界改动**（未引用 protocol-ui、未改 main.ts 等）。
  - `web-client/src/protocol/**` 无对 `main.ts`/`protocol-ui`/`a12Client` 的运行时反向依赖；唯一外部类型导入是 `transports/a12.ts:5 import type { DnfCoreWasm } from '../../types'`（type-only，无运行时环）。
  - `web-client/package.json` 未改（`git status` 无 M）；`tsconfig.json` 当前为 M（`+ "allowImportingTsExtensions": true`），但**不属 t21 声明写范围**——t26 报告已说明其为并行任务改动（线 A/t24 等），本轮无法归属，记录为环境事实而非 t21 越界。
- **不能直接归属的**：`main.ts`（+49）、`dungeonEngine.ts`（+220）、`input.ts`（+60）、`types.ts`（+6）、`pvfCatalog.ts`（+313）、`pvfFormat.ts`（+61）、`pvfWorker.ts`（+169）、`core/**`、`public/wasm/core.wasm`、`client-patch-ch12/manifest.json` 的 M 为并行任务（线 A/物理/数据/集成）产物；当前 `dungeonEngine.ts:918-925` 的 `sendPlayResult(rawScore, rankCode)` 调用是既有代码（t21 未改），仅作为 RV-05 的调用方证据引用。
- **结论**：在可观测范围内**未发现 t21 越界修改禁止文件**；但 t21 未提交、工作区并行改动，归属为间接核对（与 t26 §8 结论一致）。建议队长/t28 在提交前按文件清单（`src/protocol/**`、`tests-protocol/**`、`docs/impl/protocol-layer.md`、`src/a12Client.ts` diff 239 行）做一次 `git diff --stat` 归属确认。
- **本审查副作用**：`npm run build` 前后 dist 文件 SHA256 完全一致（§3），未改写内容；未触碰 `docs/verify`（t26 脚本输出写 `%TEMP%`）；未触碰源码与测试。仅新增本文件。

---

## 8. 非阻塞观察（不计入 findings，供 t28/修复时参考）

1. **0:66 `u16 7`（仓库扩容）分支**：`notify.ts:604-609` 的 `tag===7` 分支在当前 `scripts-ch12` 无发点（grep 仅 `cashshop.js:278` 的 `u16(2).u8(kind).u32(remain)`），属防御性死代码，无害；若换版本/服务端补发再启用。
2. **1:12 尾部 2 字节**：`encodeSetPartyInfo` 在 `capacity` 后 `zero(2)`，`party.setInfo` 不读；服务端忽略，无害，但 PC 是否发送无证据，属「多余字节」观察项。
3. **1:10 成功回包 `{1}`** → `onPartyInviteResult(true, 0, -1)`，`type=-1` 为哨兵值；文档未写明，消费方需知晓。
4. **1:192 失败分支**：`dispatch.ts:371` 在 `decodeAuctionAverage` 失败时硬编码 `error=151`，服务端 `askAverage` 无失败分支（t26 已标注死分支），无害但建议注明。
5. **未知/畸形包的容错**：`ByteReader` 越界读返回 0、`dispatchProtocolReply` 对未知 id 返回 false 后静默；这是既有设计（防止网络短包抛异常），但会掩盖协议漂移。建议后续在开发模式或诊断开关下把 `dispatchProtocolReply` 返回 false 的 cls=1 帧记入日志（非本轮要求）。
6. **`ProtocolDispatcher` 与 t26 脚本**：`index.ts:84-96` 的对象化入口不会触发 `a12Client` 中 4 个由既有分支处理的回调（`onStartGameResult`/`onGetItemResult`/`onMoveMapResult`/`onPlayResultAck`）；用 `ProtocolDispatcher` 做回放的验证脚本需知晓这一差异（t26 报告 §7.1 备注已说明）。
7. **t8 过时项**：0:225 应为 `onAltarStartMap`（实现正确）；1:102 回包字段是 durability（实现取值 `durability`）；1:234 记录 25 字节（实现错为 24，见 RV-03）；塔 157/158 回调名 `onTowerReward`/`onTowerEplp`（实现正确）；1:192 无失败分支；0:209 `onNpcMood`。这些是实现正确、t8 文档需同步（并入 RV-08）。
8. **ch5**：`createTransportForProfile('ch5')` 抛错、`A12Client` 默认 A12——符合「不回退 A12 密钥」；ch5 transport 由 t24 实现后注入。当前无 t24 代码可核，属下游待办（非 t21 缺陷）。

---

## 9. 残余不确定性与复审要求

- **未做**：真实 WebSocket/服务端联调（0:7/0:8 交易两阶段、1:67 多帧、1:70/150 分页、1:19 交易栏移动）、浏览器内 9 面板点击、1:49 服务端 `buildA12PlayResult` 与本地段位的实测对拍。本审查是「读码 + 字节级复核 + t26 动态回放复跑 + 构建/测试/golden 复跑」，不替代真实联调。
- **112 编码器/66 解码器**逐项字节级对拍并非本审查全部手算：抽查约 60 个编码器与 50 余个解码器，其余依赖 t26 的逐组比对（t26 §4）与 t21 自测。未发现抽查范围外的新字节差异，但抽查强度不等同全量对拍。
- **复审（t28）最低要求**：
  1. RV-01/RV-02/RV-03 修复并补字节级回归（0:7 type=0/1、0:8 type=0/1、1:234 N≥2 变化项）；`tests-protocol` 重新全绿（数量应 >52）。
  2. RV-05 明确 1:49 最终口径（配置驱动或发送真实实时评分/回退），RV-06 修正 `onStartGameResult` 语义，RV-04 处理 `onReorderCharactersResult` 声明，RV-08 同步文档。
  3. 重跑并贴出：`cd web-client; npx tsc --noEmit; npm run build; npm run test:wasm`、协议单测、t26 独立脚本（`declaredNotTriggered` 应不含 `onTradeInvite`/`onTradeAccepted`；`checks.J2` 应显示 `changesFirstLen=25`、无剩余）。
  4. 复审应确认 dist 未被 build 内容改写（或由 t20 统一重建）与 t21 文件归属。

---

## 10. 参考

- t8 清单：`docs/reverse/protocol-boundary.md`（§3.1–3.8、§4、§5 行 352-376、§3 尾清单 266-269）
- t21 实现：`docs/impl/protocol-layer.md`、`web-client/src/protocol/**`、`web-client/src/a12Client.ts`
- t26 独立验证：`docs/verify/protocol/report.md`、`docs/verify/protocol/coverage-matrix.md`、`docs/verify/protocol/evidence/protocol-independent.json`
- 服务端脚本：`src/main/resources/scripts-ch12/channel/1_10_REQ_PEER.js`、`1_11_RES_PEER.js`、`1_15_START_GAME.js`、`1_21_BUY_ITEM.js`、`1_30_CHANGE_SKILLSLOT.js`、`1_49_SET_PLAY_RESULT.js`、`1_234_USE_VENDING_MACHINE.js`、`1_296_CHANGE_CHARAC_SLOT.js`；`lib/{party,trade,inventory,settlement,shop,cashshop,dungeon,altar,guild,friends,pvp,auction,privatestore,tower,fatigue}.js`
- 本轮命令证据：见 §3 表（tsc / build / test:wasm / tests-protocol 52 / verify-protocol 复跑）
