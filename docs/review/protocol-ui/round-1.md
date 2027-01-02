# 协议交互模块独立审查（t28 · 第 1 轮）

- 审查对象：t22 协议交互模块（`web-client/src/protocol-ui/**`、`web-client/tests-protocol-ui/**`、`docs/impl/protocol-ui.md`）
- 审查依据：`docs/design/web-parity-plan.md` §4.3（t11 契约）、`docs/reverse/protocol-boundary.md`（t8 清单/回调）、`docs/impl/protocol-layer.md`（t21 协议层）、`docs/impl/protocol-ui.md`（t22 自述）、服务端脚本 `src/main/resources/scripts-ch12/**`
- 审查者：reviewer-c（attempt `0ab660cd-5033-43d3-a649-eb10387c2c44`）
- 时间：2027-01-01 04:05–04:35 +08:00
- 写范围：仅本文件（`docs/review/protocol-ui/round-1.md`）；未改任何产品源码、测试、dist、docs/impl 或 team 状态
- 快照：`git rev-parse HEAD` = `c25029db41a1289398e826f2bc0520da66a00f74`；工作区并行改动中（见 §7）。审查对象文件 mtime：protocol-ui 03:15–03:25（t22），`docs/impl/protocol-ui.md` 03:28；**并行修复 t35 已在 04:17:57 改动 t21 的 `protocol/{notify,types,encode}.ts`**（非 t22），本审查按 t22 当时文件 + 当前工作区快照核对，并在 findings 中标注与 t35 的联动。

---

## 1. 结论（verdict）

**verdict = needs_revision（不通过）**；按合同任务状态置 **failed**。

t22 交付了一个可集成、可单测的协议 UI 模块：t11 §4.3 的五个挂载接口（`init`/`handleEvent`/`render`/`syncDomInputs`/`destroy`）与 `isInitialized` 已导出，9 个面板可渲染并有命中矩形，P0 46 项中 **44 项有面板动作**（与自述一致；缺 1:3 EXIT、1:18 DELETE_ITEM 已文档化边界），P1 25/54、P2 2/12 的覆盖经独立统计成立；三项验收命令在当前工作区重跑均 exit 0，模块单测 19/19、协议回归 52/52 pass，`npm run build` 前后 dist 文件 SHA256 完全一致（未改写），未发现 t22 越界修改禁止文件的证据。

但存在**可复现的功能缺陷**，其中 **RV-UI-01（公会成员分页续页覆盖丢页）为 high**：服务端 `guild.sendMembers` 对一次 70/150 请求连续回多帧（每页 ≤96、续页 149/151 不带公会名/积分/总人数，`MAX_MEMBERS=300`），而 t22 的 `onGuildMembers` 直接覆盖 `guildMembers`/`guildMembersAll`，96 人以上公会只显示最后一页，且公会名/总数被清空（独立探针复现：`96+4 → members=4, guildName='', total=0`）。另有 6 项 medium（交易 0:7/0:8 在 t22 侧仍为启发式/误报、交易接受不打开面板、prompt 未接入或用户取消仍发送请求、拍卖条件搜索翻页丢条件、公会「下一页」/视图选择错配、`init` 不重置旧状态、0:160 失败码被显示为「被拒绝」等）与若干 low。

**修复要求**：修复 RV-UI-01～RV-UI-07（至少 RV-UI-01～RV-UI-05）并补对应回归用例；待 t35（t21 协议层修复：PartyInvite/PartyAccepted 增 `type` 并触发 `onTradeInvite`/`onTradeAccepted`）完成后，t22 必须同步改为按 `type` 分支（当前 t22 启发式与 0:8 误报是 t35 的消费侧联动项）。修复后重跑 tsc / build / test:wasm / tests-protocol-ui / tests-protocol 与独立核对脚本，再提交复审。

---

## 2. 审查方法

1. 精读 `docs/impl/protocol-ui.md`（371 行）与 `src/protocol-ui/**` 8 个文件（2,011 行：types 105、handle 31、state 437、widgets 68、panels 455、actions 527、module 231、index 53），对照 t11 §4.3 契约、t8 P0/P1/P2 清单、t21 `ProtocolCommands`/`ProtocolCallbacks` 签名与服务端 writer。
2. 当前工作区独立重跑：`tsc --noEmit`、`npm run build`、`npm run test:wasm`、`tests-protocol-ui`（19 用例）、`tests-protocol`（52 用例），并在 build 前后对 dist 逐文件计算 SHA256。
3. 写独立只读统计脚本（放 `%TEMP%`，不落仓库）从 `src/protocol-ui/{actions,state}.ts` 提取 `client.protocol.sendXxx(` 调用映射到 C2S 命令号，对照 `PRIORITY_P0/P1/P2`：P0 44/46（缺 3、18）、P1 25/54、P2 2/12、actions 70 个 id + state 自动链 71 = 71 个缺口 id，与 t26 的独立矩阵一致。
4. 用 `tests-protocol-ui/harness.ts` 写临时探针（`%TEMP%` 下的 .mjs，经 `ts-resolve-hook.mjs` 加载）动态复现：prompt 未接入/取消时的发送行为、公会 96+4 续页覆盖、公会「全部→在线→下一页」的 149/151 选择、拍卖条件搜索翻页、0:8 交易接受误报、0:160 错误码、`destroy→init` 状态残留、摆摊完成后草稿残留、`expert:store_create`/`store:add` 的取消语义。探针输出见各 finding 的「复现」。

---

## 3. 验收命令与证据（本轮实测）

| # | 命令（工作目录 `web-client`） | 退出码 | 结果摘要 |
|---|---|---|---|
| 1 | `npx tsc --noEmit` | **0** | 无类型错误（全仓，含 t22 与 t21） |
| 2 | `npm run build` | **0** | vite 6.4.6，`30 modules transformed`，built in 6.10s；产物 `dist/index.html 5.06 kB`、`dist/assets/pvfWorker-CEZj4cPo.js 58.08 kB`、`dist/assets/index-CoKsg9pB.css 5.04 kB`、`dist/assets/index-BofeWPuO.js 477.18 kB` |
| 3 | `npm run test:wasm` | **0** | `ALL WASM GOLDEN PASSED: 4 files, 900 frames, 100% bit-exact vs native` |
| 4 | `node --experimental-transform-types --import ./tests-protocol-ui/ts-resolve-hook.mjs --test "tests-protocol-ui/*.test.ts"` | **0** | **19 tests / 19 pass / 0 fail**（ui-mount 7 + ui-actions 12） |
| 5 | `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test "tests-protocol/*.test.ts"` | **0** | **52 tests / 52 pass / 0 fail**（t21 回归未被 t22 破坏） |
| 6 | 独立覆盖统计脚本（只读，输出到 stdout） | **0** | P0 total 46 / covered 44 / missing `[3, 18]`；P1 total 54 / covered 25 / missing 29 项；P2 total 12 / covered 2（59、179）/ missing 10 项；actions 70 id + state 自动链 1（71）= 71 个缺口 id |

**build 对 dist 的影响（本轮实测）**：构建前（04:02:07 采样）`dist/index.html` 5FEF2AB1D7E64F9D…、`dist/assets/index-BofeWPuO.js` F3C6A7CF98AF3759…、`dist/assets/pvfWorker-CEZj4cPo.js` C5EC41FD6A5E0437…、`dist/assets/index-CoKsg9pB.css` 22F00DE222A73BDF…、`dist/wasm/core.wasm` 39B55233583BA5B8…；构建后（04:11 采样）以上 5 个文件 SHA256 **完全一致**，只 mtime 变化。`git status -- dist` 与开工时相同（`D index-B-xcyYiT.js`、`D pvfWorker-C3QyqKSe.js`、`M index-CoKsg9pB.css`、`M index.html`、`M wasm/core.wasm`、`?? index-BofeWPuO.js`、`?? pvfWorker-CEZj4cPo.js`），这些 M/D/未跟踪项属并行任务（t20/线 A），**不归 t22、也不归本审查**；本次 build 未改写任何 dist 文件内容。

**t22 自述验证记录复核**：文档 §7 记录 `index-YfAIqm-n.js 475.54 kB` 为 t22 当轮构建产物；本轮构建产物为 `index-BofeWPuO.js 477.18 kB`（并行任务修改源码后的哈希变化），数字差异不视为 t22 缺陷，仅记录当前快照。文档 §1「19 pass / 0 fail（2 个测试文件）」、§1「t21 回归 52 pass」与本轮实测一致。

---

## 4. 覆盖与挂载接口核对

### 4.1 挂载接口（t11 §4.3 约定）

| 契约项 | 实现 | 结论 |
|---|---|---|
| `init(ctx: ProtocolUiContext): void` | `index.ts:26-28` → `ProtocolUiModule.init`（`module.ts:107-115`）：包装 `ctx.client.callbacks` 协议回调、清日志、设 initialized；`ctx` 为 `types.ts:28-49` 的 `ProtocolUiContext`（`client`、`toast?`、`prompt?`、`getScreen?`、`getSelfName?`、`getSelfActorId?`、`getBagItems?`、`now?`、`log?`、`sendMoveItem?`、`onPanelVisibilityChange?`） | 可集成；t11 示例中的 `renderer/text/res/catalog/audio` 未放进 ctx，改为 `render({ draw, ... })` 的 `ProtocolDrawApi` 适配器，文档 §3.2 给出与 `main.ts` `GL2SpriteRenderer`/`WebGLTextAtlas` 方法一一对应的适配示例（实测 `main.ts:3269 r = this.renderer`、`r.drawRect`/`r.drawOutline`、`this.text.drawText`/`measureWidth` 均存在）；t11 允许「实现时固定并写入文档」 |
| `handleEvent(ev: ProtocolUiEvent): boolean` | `module.ts:159-189`：`open` 打开面板并返回 true；`key` 仅 `Escape` 且面板打开时消费；`click` 先在最近一次 render 的命中矩形倒序查找 → `dispatchHit`；面板打开时面板矩形内空白点击也消费；未 init 返回 false | 符合；未提供 `syncDomInputs` 的 DOM 操作（t22 用 `window.prompt` 或 DOM 输入框由 integrator 适配，`syncDomInputs` 仅通知可见性），文档 §3.4 已说明 |
| `render(ctx: RenderCtx): void` | `module.ts:193-207`：未 init/非 town·dungeon·dungeon_select 屏幕不画（清 `lastHits`）；面板打开时 `renderPanel`，否则仅邀请横幅；命中矩形每次 render 重建 | 符合；`renderPanel` 内部重置全局 `panels.hits`，`module.lastHits` 复制 `panelHits/bannerHits` |
| `syncDomInputs(): void` | `module.ts:135-137`：`notifyVisibility()` 仅在 `panel !== 'none'` 状态变化时调用 `ctx.onPanelVisibilityChange` | 符合（无新增 DOM 输入元素，文档 §3.1 已说明） |
| `destroy(): void` | `module.ts:117-128`：`detach()` 还原被包装回调（不存在则 delete）、初始化标志复位、面板 none、通知可见性 false | 回调还原逻辑正确（`state.ts:176-190` 保存原值，包装内 try/catch 隔离并保留 `prev?...` 调用） |
| 等价的 `ProtocolUiModule` 类 | `module.ts:29` 导出，测试用隔离实例；单例 `protocolUi` 为 `index.ts:23` | 符合；`isInitialized` getter 与 `index.ts:51-53` 函数一致 |

### 4.2 面板与动作覆盖（独立统计）

- **9 面板**：队伍、交易、公会、拍卖行、决斗场、好友/黑名单/师徒、个人商店（摊位）、物品锁、副职业（`panels.ts:14-24`；`TB` 页签 9 个）；每个面板都有标题/页签/关闭、至少一组动作按钮，且 `tests-protocol-ui` 逐个渲染不抛异常。
- **P0 44/46**（独立统计，缺 `3 EXIT`、`18 DELETE_ITEM`）：与 t22 文档 §4.10 自述及 t26 独立扫描一致；两者均标注为边界（EXIT 由 `main.ts` 既有「返回选角/退出」入口；DELETE_ITEM 属背包交互，由 t20 接既有入口或后续补「丢弃选中」按钮）。t21 的 `sendExitGame`/`sendDeleteItems` 已就绪。
- **P1 25/54**：覆盖 `62,77,79,80,81,82,87,88,89,149,151,164,168,197,253,254,255,257,258,259,260,261,270,273,288`；未界面化 29 项（2,29,32,50,51,67,84,102,169,170,204,210,214,215,218,219,220,221,234,235,274,277,290,296,297,298,299,305,351）在文档 §6/§8 已列明（时装/商城/强化/塔/祭坛/GM/邮件/设置/技能等），符合 t11「P1 界面由 t22 按优先级取舍并记录」。
- **P2 2/12**：`59 PVP_TIME_OUT`（按钮，文档 §4.6 标为「本服扩展，无回包」）与 `179 TRY_ENCHANT`（按钮 + 提示服务端未实现）；其余 10 项（39,41,65,68,127,133,207,211,227,241）未做 UI，文档 §6 已列明。与 t11「P2/边界不做完整界面」一致。
- **动作覆盖**：`actions.ts` 86 处 `client.protocol.sendXxx(` 调用、70 个不同命令号；`state.ts` 1 处 `sendCreateGuild`（71，查重通过后自动链）→ 覆盖 71 个缺口 id；`ui-actions.test.ts` 12 个用例对每组面板逐一断言命令号与关键字节（12/10/13/14/131、11 接受/拒绝 0x83、26 状态 1/3/2/4、1:19 放入/金币/取回、63/64/128/129/130/273/79/80/81/82、168→166→167→71 创建链、70/150/149、76/77/136/161/162/163/165/164、196/197/198/199/192/193/195/194、53/54/101/55/56/57/58/59/60/61、86/85/87/88/89/90、286/287/288、179/253/254/255/257/258/259/260/261/270），19 个用例全部通过。
- **P0 之外**：1:18 DELETE_ITEM 与 1:3 EXIT 无独立按钮属已声明的边界，不作为本轮 blocker；若 t11 要求 P0 全部「有界面入口」，由 t20 在背包界面/退出菜单接入（t21 门面已备），或 t22 后续补按钮（low）。
- **与 t8/t11 界面行为覆盖对照**：9 面板的动作表在 `docs/impl/protocol-ui.md` §4.1–§4.9 与实际 `actions.ts`/`panels.ts` 基本一致（抽查 86 处调用无「文档有/实现无」）；但存在行为缺陷（§6），且文档 §7.1 的覆盖声明有个别与测试不符（见 RV-UI-10）。

---

## 5. 与协议层契约一致性（回调签名 / 发送参数 / t21 当前快照）

- **发送参数**：`actions.ts` 的 70 个 `client.protocol.sendXxx` 调用与 t21 `commands.ts` 的方法签名逐个核对（`tsc --noEmit` 通过可证明类型兼容）；抽查参数顺序与语义：
  - `sendReqPeer(actor, 0, 0)`（组队邀请）、`sendReqPeer(actor, 1, 0)`（交易邀请）：`commands.ts:23` `(targetActor, type, arg)` 一致；`encodeReqPeer` 的 `u16+u8+u32` 与服务端 `1_10` 读序一致。
  - `sendResPeer(inv.actor, 0, true)`（组队接受 flag=0）、`sendResPeer(inv.actor, 0, false)`（组队拒绝 flag=0x83）：`commands.ts:27` `(sourceActor, type, accept, arg=0)` → `encodeResPeer` `u16+u8+u32+u8(extra?)`，接受分支 `extra=0`、拒绝 `0x83`，测试断言 body[7] 正确。
  - `sendResPeer(inv.actor, 1, true, inv.arg)`（交易接受）：t21 `encodeResPeer(sourceActor, type, accept, arg, extra=0)`，`arg` 为 0:7 的 u32 参数（与 t8 的 `trade.accept(s, actor, arg)` 语义一致）；服务端 `trade.handlePeer` 读 `peek(0..1)actor`、`peek(3..6)arg`、`peek(7)` 判 0x83。
  - `sendSetTradeState(1/3/2/4)`：`commands.ts:65` `(state)` → `encodeSetTradeState` `u8`；与服务端 `trade.setState` 一致。
  - `sendCompletePrivateStore(title, st.storeDraft.slice())`：`st.storeDraft` 元素 `{slot,price,space,bagSlot,count}` 与 `encodePrivateStoreComplete` 要求的 `listings` 字段完全一致；`sendAuctionSearchByItem(0,0,31,0, ids)`、`sendAuctionSearchByCondition(0,0,6,0,31,minL,maxL)`、`sendAuctionRegist(0,b.slot,b.itemId,count,bid,buyout)`、`sendAuctionBid(amount,id)`、`sendAuctionCancel(id)` 的实参个数/顺序与 t21 编码器一致；`sendMakePvpRoom(1,'',map,'',false)` 对应 `encodeMakePvpRoom(title,name,map,password,practice)`；`sendPvpReport(eight,elapsed)` 对应 66 字节布局（测试断言 `[58..61]=23456`）；`sendLockItem(0,b.slot)` / `sendUnlockItem(l.space,l.slot)` / `sendCancelUnlock(l.space,l.slot)` 对应 `encodeItemLock(wire,slot)`。
- **回调签名**：`state.ts` 的 `wrap` 回调类型与 t21 `callbacks.ts`/`dispatch.ts` 调用逐项抽查一致（`onPartyInfo`、`onPartyInvite`、`onPartyAccepted`、`onPartyInviteResult(ok,err,type)`、`onPartyRespondResult(ok,err,type,actor)`、`onPartyKickResult`、`onPartyHostResult`、`onTradeInvite`、`onTradeAccepted`、`onTradeState`、`onTradeDone`、`onTradeClose`、`onTradeStateResult`、`onGuildMembers`、`onGuildSimpleResult(id,ok,err)`、`onGuildGradeResult`、`onGuildSecedeResult`、`onGuildCheckResult(kind,ok,err)`、`onAuctionRows`、`onAuctionAverage`、`onAuctionActionResult`、`onPvpReady`、`onPvpStart`、`onPvpResult`、`onPvpRecord`、`onPvpReportRequest`、`onPvpReply(id,ok,err)`、`onStoreBrowse`、`onStoreStock`、`onStoreTitle`、`onPrivateStoreActionResult`、`onItemLockList`、`onItemLockResult`、`onExpertInfo`、`onExpertManageResult(id,r)`、`onExpertSimpleResult(id,ok,err)`、`onNpcGiftResult`、`onPlayResult`、`onWhisper`、`onMegaphone`、`onGmAuth`）；`onGuildMembers` 的 `GuildMembersPage` 含 `cmd`/`append`/`members`/`guildName`/`points`/`totalMembers`，t22 已使用但未按 `append` 累积（RV-UI-01）。
- **t21 已知协议缺陷在 t22 侧的消费**：
  - 0:7 交易邀请 `type` 被 t21 `decodePartyInvite` 丢弃（t27 RV-01）→ t22 用 `stamina > 100 || fatigueUsed > 156` 启发式（`state.ts:193-206`）。在真实 `createdAt`（unix 秒）下可用，但 `createdAt=0/1/65536` 误判为组队（t26 `checks.I.heuristics` 复现）；文档 §6 已列，t35 修复后必须改用 `inv.type`。
  - 0:8 交易接受 12 字节被 t21 按 7 字节组队体解码（t27 RV-02）→ t22 的 `onPartyAccepted` 把交易接受显示为「队员 1234 已接受邀请」、`tradeAccepted=null`、`tradeOpen=false`（本轮探针 P5 复现）；即使 t21 将来只对 type=0 触发 `onPartyAccepted`，t22 仍应在 0:8 交易时由 `onTradeAccepted` 设置 `tradeOpen=true`（`state.ts:252` 已写该包装，等待 t21 触发）。
  - `onTradeInvite`/`onTradeAccepted` 已在 `state.ts:251-252` 包装但当前 t21 从不触发（t26 复核）、无单测覆盖；t35 修复后应被触发。
- **其他协议层边界与 t22 的职责**：
  - 1:179 服务端恒回 `{0,17}`：t22 按钮发 `sendTryEnchant(2)` 并提示边界（`actions.ts:499`），符合。
  - 1:19 交易栏放入/取回走 `ctx.sendMoveItem`（`types.ts:46`、`module.ts:101-103`、`actions.ts:122-144`）；未提供适配时只提示不发包（`actions.ts:126-127,133,141`）；`trade:take` 用 `env.sendMoveItem(4, o.tslot, o.itemId, o.count, 0, 0, 0)`，服务端 `trade.move` 的 removing 分支只读 fromSlot/tslot、`dest=0` 回包，不依赖 toSlot；与服务端一致。
  - 1:2 SET_IP / 1:65 GM / 1:298/299 邮件 / 1:102 时装 / 1:67 商城 / 1:84 强化 / 1:169 塔 / 1:204 剧情 / 1:274/277 祭坛：t22 未做 UI（P1/P2 取舍），t21 编码器/回调已备；文档 §6/§8 已列。

---

## 6. 结构化 findings

> 严重度：`high` 即本轮 verdict=needs_revision；`medium` 应在修复轮处理；`low` 建议/声明同步。所有问题均由当前工作区字节核对，标注「探针」的为 `tests-protocol-ui/harness.ts` 动态复现结果。

### RV-UI-01（high）公会成员分页续页覆盖，96 人以上公会丢页且公会名/总人数被清空
- **file**: `web-client/src/protocol-ui/state.ts:296-302`（`onGuildMembers`）；相关渲染 `web-client/src/protocol-ui/panels.ts:189-202`（`const page = st.guildMembersAll || st.guildMembers`）
- **problem**：服务端 `lib/guild.js` 的 `sendMembers` 对一次 70/150/149/151 请求用 `do…while (offset < entries.length)` 连续 `s.reply(...)` 发多帧，每页 `min(96, 剩余)`（`guild.js:88-120`，`MAX_MEMBERS = 300`）；首页（70 或 150）带 `lenStr(g.name)+u32(g.points)+u16(totalMembers)`，续页（149/151）只发 `{u8 1, u32 guildId, u8 count, 成员行…}`，`decodeGuildMembers(r, cmd)` 对 149/151 返回 `{cmd, guildId, guildName:'', points:0, totalMembers:0, append:true, members: 本页成员}`（t21 `notify.ts:406-436`）。t22 对每次回调直接 `h.state.guildMembers = page` 或 `guildMembersAll = page`（不判断 `page.append`），因此最后一帧（`append:true`、仅剩的 4 人）覆盖前面 96 人页，并把公会名/积分/总人数清空。「在线成员」（70+149…）与「全部成员」（150+151…）都一样。探针 P3：喂 `cmd 70` 的 96 人页与 `cmd 149` 的 4 人续页 → `guildMembers.members=4、guildName=''、guildName/totalMembers=0`；面板显示「成员 4/4」而不是 100 人，且公会名横幅消失。文档 §4.4 声称「1:70/1:150/1:149/1:151 成员分页（state 保留 guildMembers / guildMembersAll 两份）」只保留了两份的最后一帧，未实现「分页」；测试 `ui-mount.test.ts:152-155` 只喂了 70 与 150 的单页（无 149/151），`ui-actions.test.ts` 也只测 `guild:next` 发 149 后未喂续帧，所以 19/19 全绿未发现。
- **requiredFix**：`onGuildMembers` 在 `page.append===true` 时把 `page.members` 追加到对应列表（`cmd 70/149 → guildMembers`，`cmd 150/151 → guildMembersAll`），保留首页的 `guildName/points/totalMembers/guildId`（续页帧没有这些头部字段，不要用续页值覆盖）；`page.append===false` 时初始化列表并保存头部。补「96+4 两帧」与「150+151 两帧」用例（断言成员总数为 100、无重复、首页元数据保留），并在 t8/t26 覆盖清单注明「成员分页」。渲染时 `guildMembers.members.length` 与 `totalMembers` 均应与服务端一致。

### RV-UI-02（medium）`guild:next` 的 149/151 选择与面板视图以「是否已有 all 列表」为据，不按当前查看的列表
- **file**: `web-client/src/protocol-ui/actions.ts:202-206`（`guild:next`）；`web-client/src/protocol-ui/panels.ts:189`（`const page = st.guildMembersAll || st.guildMembers`）
- **problem**：`guild:next` 判定 `if (st.guildMembersAll) p.sendGuildAllMembersNext() else p.sendGuildMembersNext()`。只要用户点过一次「全部成员」（150 → `guildMembersAll` 被赋值），`guildMembersAll` 永不清空；之后点「在线成员」（70 → 更新 `guildMembers`）再点「下一页」仍发 151（全部成员续页），与服务端 `1_149/1_151` 语义（`sendMembers(s,false/true)` 分别重发在线/全部）不符。探针 P2：`all → members → next` 发出 **151**（应为 149），`state.guildMembersAll` 与 `state.guildMembers` 同时存在。渲染 `panels.ts:189` 同样用 `guildMembersAll || guildMembers`，因此点「在线成员」后画面仍显示全部列表（数据写入 `guildMembers` 但被 `guildMembersAll` 遮蔽）。文档 §4.4 写「149 或 151（按上次 cmd 选）」，实现未按上次 cmd/当前视图。
- **requiredFix**：在 state 记录当前成员视图（`online | all`，或最近一次成员回调的 cmd/类型），`guild:next` 按当前视图发 149/151；`panels.ts` 按当前视图选列表（不以 `guildMembersAll` 存在为优先）；切到「在线成员」时清空/重建 `guildMembers`（或保留但显示当前 `guildMembers`）。补「all→members→next」「members→all→next」两条用例；若服务端对 70/150/149/151 每次都连续发多页，`guild:next` 的语义可按「重发当前视图」实现并注明。

### RV-UI-03（medium）拍卖条件搜索翻页丢失等级条件
- **file**: `web-client/src/protocol-ui/actions.ts:276-293`（`search_cond`、`next/prev`）
- **problem**：`search_cond` 将用户输入解析为 `minL/maxL` 并发送 `sendAuctionSearchByCondition(0, 0, 6, 0, 31, minL, maxL)`，但 `st.auctionLastQuery` 只存 `{ kind: 'cond' }`，未保存 `minL/maxL`（以及 category/rarity/强化范围）。`next/prev` 重发时硬编码 `sendAuctionSearchByCondition(st.auctionOffset, 0, 6, 0, 31, 0, 255)` → 翻页后等级条件从用户输入（如 1..60）变为 0..255。探针 P4：首次 body `[… 6,0,31,1,60]`，点下一页后 body `[60, …, 6,0,31,0,255]`。文档 §4.5 声称「`auction:prev`/`auction:next` 重发上次查询，offset ±60」；`ui-actions.test.ts:257-259` 只测了按物品翻页（`auctionLastQuery.items` 有保存），未测条件翻页，所以 19/19 全绿未发现。
- **requiredFix**：`auctionLastQuery` 的 cond 分支保存完整参数（`minL, maxL, rarity, minUp, maxUp, category`），`next/prev` 按保存参数重发；`search_item` 同样保存 `minUp/maxUp/category`（当前恰好与首次相同）。补「条件搜索 1,60 → 下一页仍为 1,60」的字节断言用例；文档 §4.5 注明翻页复用查询参数。

### RV-UI-04（medium）`prompt` 未接入或用户取消时，多个动作仍发送请求（与文档「只提示、不发包」矛盾）
- **file**: `web-client/src/protocol-ui/actions.ts:340-345`（`pvp:create`）、`346-357`（`pvp:enter`）、`386-394`（`pvp:report`）、`501-506`（`expert:store_create`）、`423-434`（`store:add`）
- **problem**：`docs/impl/protocol-ui.md` §3.1（行 133）与 §7.1（行 350）声称「未提供 prompt 时带输入动作只提示、不发包」「无 prompt 时带输入的动作只提示不发包（降级安全）」；`module.prompt` 在未接入时 toast 并返回 `null`（`module.ts:81-87`），actions 用 `askText`/`askInt` 把 `null`（未接入或用户取消）与「留空默认」混用：
  - `pvp:create`：`const sub = askText(env,'地图序号…','1'); const map = numOr(sub, 1); p.sendMakePvpRoom(1,'',Math.max(0,map),'',false)` —— `numOr(null,1)` 返回默认 1，**仍发送 1:53**。探针 P1（`prompt:null`）：`sentDelta=1 id=53`，同时 toast「需要输入…（未接入 prompt）」。
  - `pvp:enter`（选中带密码房）：`const pw = room.hasPassword ? (askText(env,'房间密码','') ?? '') : ''` —— 取消/未接入 → 空字符串，**仍发送 1:54 带空密码**。探针 P6：`sentDelta=1 body=[6,0,0]`。
  - `pvp:report`：`const scores = askText(env,'8 项得分…','')` 未判 `null`；取消/未接入 → `vals=[]` → **仍发送 1:61 全 0 成绩**并置 `pvpReported=true`（`actions.ts:388-393`）。
  - `expert:store_create`：`const fee = askInt(env,'手续费','100') ?? 0` —— 取消 → 0，**仍发送 1:253**（探针 P11：`sentDelta=1`，body 含 fee 0）。
  - `store:add`：`const count = askInt(env,'数量',…) ?? 1` —— 取消 → 1，**仍加入草稿**（探针 P11：`draft=[{slot:0,price:100,space:0,bagSlot:5,count:1}]`）。
  - 对比正确做法：`party:invite`/`friends:add`/`guild:create`/`auction:search_item` 等 `if (v===null) return true`；`ui-actions.test.ts:471-484` 的「无 prompt 降级」只测 `party:invite`、`auction:search_item` 两处，未覆盖上述 5 处，因此 19/19 全绿未发现。
- **requiredFix**：所有带输入动作区分「未接入/取消（null）」与「留空（'' 或显式默认）」：`null` 一律不发送并提示；`pvp:create` 未输入地图时不发送 1:53（或把地图设为必填）、`pvp:enter` 有密码房取消时不发送、`pvp:report` 取消时不发送并不置 `pvpReported`、`expert:store_create` fee 取消时不发送、`store:add` 数量取消时不加入草稿。补 `prompt:null` 与逐一取消的用例（9 面板带头输入动作）。文档 §3.1/§7.1 与实现保持一致。

### RV-UI-05（medium）0:8 交易接受在 t22 侧仍误报为组队接受且不打开交易面板；`trade:accept` 不清邀请
- **file**: `web-client/src/protocol-ui/state.ts:207`（`onPartyAccepted`）、`state.ts:251-252`（`onTradeInvite`/`onTradeAccepted` 包装）、`actions.ts:106-116`（`trade:accept`/`trade:reject`）
- **problem**：`onPartyAccepted` 无条件把 `partyInvitePending=false`、`partyResult=「队员 ${actor} 已接受邀请」`，未区分 0:8 的 type（当前 t21 解码丢弃 type，t27 RV-02 列 high；t35 将修复 `PartyAccepted` 增 `type` 并在 `type===1` 触发 `onTradeAccepted`）。探针 P5（直接触发 t22 包装的 `onPartyAccepted({actor:1234,inviterActor:42})`）：`partyResult='队员 1234 已接受邀请'`、`tradeOpen=false`、`tradeAccepted=null`；t26 M 项已在真实 `ProtocolUiModule` 上复现交易接受被误报、邀请方交易面板不打开。即使 t35 修复后，若 t22 不改 `onPartyAccepted`（仍假设组队），任何 t21 仍对交易触发 `onPartyAccepted` 的兼容实现都会再次误报；此外 `trade:accept` 只设 `st.tradeOpen=true`，不清 `st.tradeInvite`（`trade:reject` 才清），接受后交易面板/横幅仍显示「收到交易邀请」并可重复发送 1:11（`panels.ts:97-101,133-136`；`module.ts:226`）。
- **requiredFix**：与 t35 联动——`PartyAccepted` 增 `type` 后，`state.onPartyAccepted` 在 `type===1` 时不写组队文案/不清 `partyInvitePending`（或由 t21 约定 type=1 只触发 `onTradeAccepted`），`onTradeAccepted` 设 `tradeAccepted` 与 `tradeOpen=true`；`actions.trade:accept` 成功后清 `st.tradeInvite=null`。补 0:8 两组（type=0 7 字节 / type=1 12 字节）字节回放用例，断言交易接受打开交易面板、不误报组队。t22 文档 §6「t22 不依赖 0:8 交易版；onPartyAccepted 仅作提示」与实现/影响不符，需改写为「type=1 走 onTradeAccepted」。

### RV-UI-06（medium）0:7 交易邀请启发式（`stamina>100 || fatigueUsed>156`）需在 t35 后改为 `type`，并补回退与边界用例
- **file**: `web-client/src/protocol-ui/state.ts:193-206`（`onPartyInvite`）
- **problem**：t21 `decodePartyInvite` 当前丢弃 0:7 的 type 字节（t27 RV-01 / t35 修复）；t22 用 `inv.stamina > 100 || inv.fatigueUsed > 156` 区分交易邀请，`createdAt` 重组为 `((inv.stamina << 16) | inv.fatigueUsed) >>> 0`。真实 unix 秒（约 1.79e9，高 16 位 ≈ 0x6B31）下成立，但 `createdAt = 0/1/65536` 等小值会被判为组队（`agree` 条件都不满足；t26 `checks.I.heuristics` 与本轮同值复现），且 t8/t11 的版本化/PVF 要求下疲劳上限变化（>156）也会误判。t35 完成后 `PartyInvite` 应有 `type` 字段，若 t22 仍按启发式，真实交易邀请可能被同时分到 `partyInvite`/`tradeInvite` 两份状态或误判。文档 §6 已自述该启发式并建议 t21 增 type，但未把 t22 替换列为必改项。
- **requiredFix**：在 `onPartyInvite` 中优先 `if (inv.type === 1) → tradeInvite`（t35 后的 `PartyInvite` 类型），`type === 0` → 组队；仅在字段缺失（旧帧/兼容）时保留启发式并加注释；补「type=1 即使 `createdAt=0/1/65536` 也识别为交易」「type=0 即使 fatigue 上限高也识别为组队」用例；更新 `ui-mount.test.ts:115-119` 当前只用 `{stamina:0x6b31}` 的启发式断言。

### RV-UI-07（medium）`init` 只清日志不重置状态，`destroy → init` 后旧角色状态残留
- **file**: `web-client/src/protocol-ui/module.ts:107-115`（`init` 仅 `this.state.clearLog()`）；`index.ts:25` 注释「安装回调聚合、清空旧状态」
- **problem**：`init` 在已初始化时先 `destroy`，但 `ProtocolUiState` 的 `party`/`partyInvite`/`partyInvitePending`/`tradeInvite`/`tradeOffers`/`tradeOpen`/`guildInfo`/`guildMembers`/`auctionList`/`auctionOffset`/`pvpRooms`/`pvpResult`/`storeBrowse`/`storeDraft`/`itemLocks`/`expertInfo` 等字段**全部保留**（只清空 `lines`）。探针 P8：`onPartyInfo` + `onPartyInvite` → `destroy()` → `init(ctx)` 后 `party=true`、`partyInvitePending=true`、`lines=0`。文档 §3.4 说「如需在登录/返回选角时重置则先 destroy() 再 init」——实际不能重置；换角色/重登后旧角色的队伍/交易邀请/拍卖/摊位/公会状态继续显示，甚至可对旧邀请发包（横幅点击 `party:accept` 会用旧 `partyInvite.actor` 发 1:11）。`destroy()` 本身只还原回调、关闭面板、通知可见性 false，不清 state；`index.ts` 与文档的「清空旧状态」声明不成立。
- **requiredFix**：在 `init`/`destroy` 中重置 `state`（新建 `ProtocolUiState` 或提供 `reset()` 把所有字段恢复初值），或明确文档说明「state 保留」并在 `init` 时显式调用 reset；补「destroy→init 后 party/邀请/拍卖状态为空」用例；更新 `docs/impl/protocol-ui.md` §3.4 步骤 6。注意 `ui-mount.test.ts:30` 目前断言 destroy 后状态保留（`party.partyId=7`）——若改为 destroy 清状态，需按新契约更新该断言。

### RV-UI-08（low）0:160 的失败错误码被显示为「公会邀请被拒绝」
- **file**: `web-client/src/protocol-ui/state.ts:285-287`（`onGuildInviteResult`）
- **problem**：服务端 `guild.reply`（`lib/guild.js:228-258`）：接受成功 `body=u8(code||decision)`，`code` 为 `inviteCheck`/入库错误码（如 38 满员、39 存储、103 无邀请）时首字节是错误码、无名字；真正拒绝 `decision=0`、首字节 0；接受 `decision=1`、首字节 1 且带名字。t21 `decodeGuildInvitationResult` 只返回 `{decision,name}`（未区分错误码），t22 把它显示为 `r.decision === 1 ? '${name||成员} 接受了公会邀请' : '公会邀请被拒绝（${name||未知}）'`。探针 P9：`onGuildInviteResult({decision:38,name:''})` → 「公会邀请被拒绝（未知）」；`decision:0` 同样显示「被拒绝」。失败应显示错误码而非「被拒绝」。
- **requiredFix**：由 t21 的 `decodeGuildInvitationResult` 增加 `ok`/`error` 字段（或 t22 读 `decision` 的语义：0=拒绝、1=接受、其它=错误码），t22 对 `decision>1` 显示「公会邀请失败（错误码 N）」，并补用例（38/103 与 0/1）。

### RV-UI-09（low）摆摊完成后草稿/标题不清空，重复提交会复用旧草稿
- **file**: `web-client/src/protocol-ui/state.ts:363-368`（`onPrivateStoreActionResult` 90 成功仅 `storeSetup=false`）；`actions.ts:445-451`（`store:complete` 传 `st.storeDraft.slice()`）
- **problem**：探针 P10：`store:add` 添加一件（`storeDraft.length=1`）→ `store:complete` 发 1:90 → 收到 `onPrivateStoreActionResult(90,true)` 后 `storeDraft` 仍 1、`storeTitle` 仍「摊」、`storeSetup=false`。再次打开摆摊并点「完成摆摊」会带着旧草稿再发一次 1:90（并 `storeTitle` 沿用旧值），可能重复上架/服务端报错；文档 §4.7 未提完成后的清理。
- **requiredFix**：`onPrivateStoreActionResult(90,true)` 后清空 `storeDraft`/`storeTitle`/`storeBagSelected`/`storeDraftSelected`（或提供「继续编辑」显式保留），并补「完成后草稿清空」用例。

### RV-UI-10（low）实现文档的覆盖声明与测试文件不符
- **file**: `docs/impl/protocol-ui.md` §1（行 15「P1 覆盖…试衣类等面板动作」）、§7.1（行 349-350「40+ 回调…含…公会分页」「『无 prompt 降级』」）
- **problem**：文档 §1 把「试衣类」列为面板动作覆盖，但 9 个面板中没有时装/试衣面板，actions 不含 1:102/214/215/219；§7.1 声称单测覆盖 `pvp:seat`(55)、`auction:prev`、`store:draft_remove`、`guild:open_create` 等，但 `ui-actions.test.ts` 未点击这些按钮（全文 grep 无 `pvp:seat`、`auction:prev`、`store:draft_remove`、`guild:open_create` 的 `click`）；「公会分页」用例只有单页 70/150（RV-UI-01），「无 prompt 降级」只有 `party:invite`/`auction:search_item`（RV-UI-04）。另 §4.10 的 P0 44/46 自述准确。
- **requiredFix**：修正文档覆盖声明（删除无对应的「试衣类」，把未点按钮的测试从「覆盖点」移到「未覆盖」或补用例）；补 RV-UI-01/04/05 对应测试；`docs/impl/protocol-ui.md` §7 的构建产物哈希（`index-YfAIqm-n.js`）标注为 t22 当时快照、当前并行任务下会变化（非缺陷）。

### RV-UI-11（low）`onGuildMemberLeft` 仅过滤 `guildMembers`，不过滤 `guildMembersAll`
- **file**: `web-client/src/protocol-ui/state.ts:290-295`
- **problem**：收到 0:59 成员离开后只从 `guildMembers.members` 删除，`guildMembersAll.members` 仍保留该成员；面板显示 `guildMembersAll || guildMembers`（RV-UI-02），所以「全部成员」列表里离开的成员仍显示（直到重新拉取）。
- **requiredFix**：两个列表都过滤（按名字或 actor）；与 RV-UI-01/02 的列表状态修复一起处理。

> ### 与协议层 findings 的对应（供 captain/系统排期）
> - 本轮 t28 的 RV-UI-05（0:8 交易接受误报、`onTradeAccepted` 未触发）与 RV-UI-06（0:7 type 启发式）是 **t27 RV-01/RV-02（t21 协议层，high）在 t22 侧的消费缺陷**；t35（protocol-engineer，deps=t21）修复 t21 后，t22 需按新 `type` 字段改 `state.ts:193-207`、`state.ts:251-252`、`actions.ts:106-116`，并把启发式降级为旧帧回退。t27 文件§6 RV-05（1:49 映射）与 t22 无关（t22 只把 0:34 `onPlayResult` 记入 state/log，不消费 1:49 发包）；1:15 `onStartGameResult` 的 `ok` 语义（t27 RV-06）也不在 t22 的 UI（t22 未包装该回调）。t21 RV-03（1:234 26 字节）与 t22 无关（1:234 未界面化）。t21 RV-04（`onReorderCharactersResult` 永不触发）与 t22 无关（t22 未包装该回调）。t21 的 1:49 硬编码映射不影响 t22。

---

## 7. 范围与越界核对（t22 声明：只写 `src/protocol-ui/**`、`tests-protocol-ui/**`、`docs/impl/protocol-ui.md`；未改 `a12Client.ts`、`protocol/**`、`main.ts`、`dungeonEngine.ts`、`input.ts`、`types.ts`、`pvf*.ts`、`core/**`、`public/wasm/**`、`src/main/java/**`、`package.json`、`tsconfig.json`）

- **能直接核对的**：
  - `git rev-parse HEAD` = `c25029d`，t22 成果全为工作区未跟踪（无 commit 可归属）：`web-client/src/protocol-ui/**`（8 文件，mtime 03:15:37–03:24:59）、`web-client/tests-protocol-ui/**`（4 文件：ts-resolve-hook.mjs、harness.ts、ui-mount.test.ts、ui-actions.test.ts）、`docs/impl/protocol-ui.md`（mtime 03:28:21）；均在 `??` 状态（未跟踪）。
  - `web-client/src/a12Client.ts`：diff 仍为 `+69 / -170`（239 变更行，与 t21 自述一致），mtime 02:58:17（早于 t22 文件 03:15–03:25）；`a12Client.ts`/`main.ts`/`dungeonEngine.ts` 中 **无** `protocolUi`/`protocol-ui`/`ProtocolUi` 引用（grep 计数 = 0）；`protocol/**` 中的文件由 t35 修复在 04:17:57 改动（晚于 t22，非 t22 修改；`notify.ts`/`types.ts`/`encode.ts`）。
  - `web-client/src/protocol/**` 只被 `protocol-ui` 以相对导入引用（`state.ts:2-40` 类型、`state.ts:1` 类型；`panels.ts` 通过 `ProtocolUiEnv` 间接取 `client.protocol`；`module.ts:19` `ERROR_TEXT`、`index.ts` 类型）；协议层无 `protocol-ui` 反向引用。
  - `web-client/package.json` 未改（`git status` 无 M）；`tsconfig.json` 当前 M（`+ "allowImportingTsExtensions": true`，t13 获授权修改，见 t11 §4.3 裁决；不归 t22）。
  - `web-client/src/main.ts` 当前 M（`+42 / -7`，mtime 03:36:17，来自并行任务 t20 等，无 protocol-ui 引用，t22 未接线）；`dungeonEngine.ts`/`input.ts`/`pvfCatalog.ts`/`pvfFormat.ts`/`pvfWorker.ts`/`types.ts`/`core/**`/`public/wasm/core.wasm` 的 M 为并行任务（线 A/t12/t13/t20 等），无法逐行归属。
- **不能直接归属的**：工作区并行改动中 `protocol-ui/**` 等 t22 文件与 t21/t35 改动交错、均未提交；「t22 未改 a12Client/protocol/main 等」在可观测范围内（mtime、diff 行数、引用计数、文件清单）**无越界证据**，属间接核对——与 t26 §8 结论相同。
- **本审查副作用**：`npm run build` 前后 dist 文件 SHA256 完全一致（§3），未改写内容；未触碰 `docs/verify`、`docs/impl`、`docs/reverse`；未触碰源码与测试。仅新增本文件。
- **运行时不生效**：`main.ts` 无 `protocolUi`/`protocol-ui`/`ProtocolUi` 引用（计 0），`/webplay/` 当前看不到 9 个面板——这是 t20 集成待办（文档 §8 第 1 条、t22 自述「未接入」），不是 t22 越界或缺陷；本轮的模块单测是挂载级，不替代浏览器 E2E。

---

## 8. 模块级测试与构建/golden 证据（复核）

| 项 | 结果 | 说明 |
|---|---|---|
| `npx tsc --noEmit` | exit 0 | 含 protocol-ui 与 protocol 层，无类型错误 |
| `npm run build` | exit 0 | 30 modules，6.10s；构建前后 dist 5 文件 SHA256 一致（未改写内容） |
| `npm run test:wasm` | exit 0 | 4 文件 900 帧 0 diff，100% bit-exact vs native |
| `tests-protocol-ui/*.test.ts` | **19 pass / 0 fail** | ui-mount 7 + ui-actions 12；复跑通过 |
| `tests-protocol/*.test.ts` | **52 pass / 0 fail** | t21 回归，t22 未破坏 |
| 独立覆盖统计 | P0 44/46、P1 25/54、P2 2/12 | 与 t26 一致；actions 70 id + state 自动链 71 = 71 |
| 独立探针 | P1–P11 复现 8 类候选缺陷 | 见各 finding；探针文件在 `%TEMP%`（review-c-ui-probe.mjs、review-c-ui-probe2.mjs），未入仓库 |

**测试盲区**：ui-mount.test.ts 只喂 70/150 单页、0:7 启发式正例；ui-actions.test.ts 的「无 prompt 降级」只测 2 个动作、未测 `auction:search_cond` 翻页、`guild:next` 视图切换、0:8 交易接受、`store:complete` 后草稿、`init` 重置；`ui-actions.test.ts:459` 断言 9 面板渲染不抛异常但未断言每个面板的所有按钮命中矩形数量。因此 19/19 全绿不能证明行为正确（对应 RV-UI-01～RV-UI-09）。

---

## 9. 非阻塞观察（不计入 findings，供修复轮/集成参考）

1. **trade:put 数量固定 1、tradeTargetSlot 固定 3**：`actions.ts:127` `env.sendMoveItem(0,b.slot,b.itemId,1,4,st.tradeTargetSlot,0)`，`st.tradeTargetSlot=3` 且无 UI 切换；`panels.ts:153` 写「目标交易槽 3」。可堆叠物品一次只放 1 个（多次点击可叠加，服务端 `trade.move` 会合并）。非缺陷，属简化取舍，建议文档注明或加数量输入。
2. **pvp:create 固定 title=1、无自定义房名/密码/练习开关**：`actions.ts:343` `p.sendMakePvpRoom(1,'',Math.max(0,map),'',false)`；文档 §4.6 已写「标题=1 预设、无密码、非练习」，t21 有 `sendMakePvpRoom(title,name,map,password,practice)` 可后续扩展；P0 53 的「创建房间」功能可用。
3. **trade:accept 后 `st.tradeInvite` 未清**（已列 RV-UI-05 的次要项）；`trade:reject` 已清。
4. **panels.ts 模块级 `let hits`**：`currentHits()/hitAt()` 为全局诊断接口，多实例（测试 harness 多个 `ProtocolUiModule`）共享；`module.render` 实际用 `renderPanel` 返回值 `panelHits` 并复制 `lastHits`，生产单例无影响。建议把 `hits` 挂在 env/module 上，或注释说明仅单例。
5. **module.ts:182 `return handled || true`**：任何命中矩形（包括 `dispatchHit` 返回 false 的未知 id）都消费点击并 `syncDomInputs`；当前所有面板/横幅 id 在 actions 中都有处理（独立统计：panels 的 `hit('...')`/`button(...,'id')` 与 actions 的 group/action 全覆盖），行为等价「命中即消费」，无害；可简化为 `return true`。
6. **handleEvent 的 `open` 在未 init 时返回 false**（`module.ts:160`）——集成需先 init；文档 §3.4 已写「init 后生效」。
7. **store 面板 `store:remove` 同时出现在两处（顶部动作与浏览列表），`guild:next` 等按钮位置随成员/列表换行**：`autoButtons` 计算宽度取 `r.draw.measure(label,11)+14`，较长的中文标签可能挤到下一行；`ui-actions` 逐面板渲染通过，未发现越界/重叠；实际视觉由 integrator/浏览器 E2E 验证（t18/t20/t31）。
8. **`state.ts` 的 `attachCallbacks` 包装 `onGuildCheckResult` 自动链**：只在 `guildCreatePending && name==='ok' && address==='ok'` 时 `sendCreateGuild()`（71），与 t22 文档 §4.4 一致；`guild:open_create` 重置 `guildGradeCheck` 但不重置 `guildCreatePending`（`actions.ts:259`），若此前创建查重失败后仅点「打开创建窗口」再触发查重回包可能误提交——当前只有 `guild:create` 才发 166/167，风险低；建议 `open_create` 同时清 `guildCreatePending`。
9. **`pvp:report` 在未收到 0:49 前按钮常驻**：`panels.ts:291` 「上报成绩(1:61)」始终渲染；用户可在未开战上报（elapsed 用 `now()-pvpBattleStartedAt` 或 0），服务端会校验/回错。文档未提；建议在 `!st.pvpReportRequested` 时禁用按钮（或标记），非阻塞。
10. **`state.ts` 中若干回调文案未区分交易/组队 type**：`onPartyInviteResult`/`onPartyRespondResult` 对 `type=1` 仍显示「组队邀请已发送/已接受邀请」（`state.ts:212-216`），与 RV-UI-05/06 的 type 联动一起修。
11. **`onGuildInviteResult` 接受方的 `guildInvite`**：`guild:accept` 只发 162，成功回包 `onGuildSimpleResult(162,true)` 时清 `guildInvite`（`state.ts:306`），正确；拒绝 `onGuildInviteResult` 只更新文案，由 `guild:reject` 清 `guildInvite`（`actions.ts:233`），正确。
12. **`render()` 在 `canRenderScreen` 为 false（login 等）时清 `lastHits` 但不清 `panel`**；若集成在 login 屏幕仍 `handleEvent(open)` 打开面板，点击面板矩形内会被 `handleEvent` 的 `panel !== 'none'` 分支消费（`module.ts:185-187`），不渲染却吃点击。低，集成时在 login 调 `destroy()` 或加屏幕校验。
13. **`syncDomInputs` 无 DOM 操作**：t22 使用 `window.prompt`（由 integrator 提供）而非新增 DOM 输入框；文档已说明，t11 §4.3 对 `syncDomInputs` 的示例是“如新增输入框显隐”，t22 无新增 DOM，合理；若 t20 改为 DOM 输入需自行在 visibility 回调处理。
14. **P0 的 1:18/1:3 未做按钮**：文档 §4.10 已标；t21 `sendDeleteItems`/`sendExitGame` 已备，t20 可在背包界面/退出菜单接（或 t22 补按钮）；非阻塞，但若 t11 要求 P0 全部有界面动作，需在 t20 验收前闭环（t21 的 P0 46 项已实现编码器/回调）。

---

## 10. 残余不确定性与复审要求

- **未做**：真实浏览器加载 `/webplay/` 后的面板交互（`main.ts` 尚未接线，t20 待办）、真实服务端联调（公会 96+ 人分页、拍卖条件翻页、交易两阶段、0:7/0:8 交易邀请/接受、0:160 错误码）；本审查是读码 + 模块级单测 + 独立只读统计 + `%TEMP%` 动态探针，不替代真实联调。
- **可观测范围**：协议 UI 文件均未跟踪且无 commit，t22 写范围/未越界只能以 mtime、diff 行数、引用计数间接核对；t35 正并行修改 `protocol/**`（04:17:57），本审查的 t21 侧行为（0:7/0:8、0:160）以当前工作区字节为准——t35 完成后部分 finding 的根因会消失，但 t22 侧的消费代码仍需按 `type` 改写（RV-UI-05/06）。
- **复审（下一轮）最低要求**：
  1. RV-UI-01（公会续页 append + 头部保留）修复，补 96+4 两帧（在线与全部各一例）用例；`guildMembers.members.length=100`、`totalMembers=100`、`guildName` 保留。
  2. RV-UI-02（`guild:next`/视图）修复并补 `all→members→next` 为一个用例；RV-UI-03（条件翻页）补 `1,60 → 下一页仍 1,60` 字节断言。
  3. RV-UI-04（prompt null/取消）对所有带头输入动作修复并补降级用例（至少 pvp:create、pvp:enter、pvp:report、expert:store_create、store:add）。
  4. RV-UI-05/06 按 t35 后的 `PartyInvite.type`/`PartyAccepted.type` 改 state/actions，删除或降级启发式为旧帧回退；补 0:7 type=0/1、0:8 type=0/1 字节回放（必要时引用 t26 的 `verify-protocol` 动态结果）。
  5. RV-UI-07 `init/destroy` 重置 state 并更新 `ui-mount.test.ts:30` 断言；RV-UI-08/09/10/11 按 low 处理；重跑 tsc/build/test:wasm/UI 单测/协议回归并贴出命令与退出码；提交复审。

---

## 11. 参考

- t11 契约：`docs/design/web-parity-plan.md` §4.3（行 163-201）
- t8 清单与回调：`docs/reverse/protocol-boundary.md`（§3、§4、§5）
- t21 协议层：`docs/impl/protocol-layer.md`、`web-client/src/protocol/{commands,encode,notify,dispatch,ids,callbacks,types}.ts`、`web-client/src/a12Client.ts`
- t22 实现：`docs/impl/protocol-ui.md`、`web-client/src/protocol-ui/**`、`web-client/tests-protocol-ui/**`
- 服务端脚本：`src/main/resources/scripts-ch12/lib/guild.js`（`sendMembers` 96/页、`MAX_MEMBERS=300`、`reply` 0:160）、`lib/party.js:278`（0:7 组队）、`lib/trade.js:60`（0:7 交易）/`beginPeer`（0:8 12 字节）、`lib/guild.js:228-258`（0:160 错误码）、`channel/1_149/1_150/1_151/1_162`、`channel/1_179_TRY_ENCHANT.js`、`channel/1_53_MAKE_PVP_ROOM.js`
- t26 独立验证：`docs/verify/protocol/report.md`（§5.2 M 项 0:7/0:8、§5.3 边界、§7 缺陷）
- t27 审查（协议层）：`docs/review/protocol-layer/round-1.md`
- 本轮命令证据：§3 表（tsc / build / test:wasm / tests-protocol-ui 19 / tests-protocol 52 / 独立覆盖统计）
