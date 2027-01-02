# 协议交互模块独立审查（t40 · 第 2 轮 / t39 修复复审）

- 审查对象：t39（repair-round-2，修复 t28 RV-UI-01..11）后的协议交互模块：`web-client/src/protocol-ui/**`、`web-client/tests-protocol-ui/**`、`docs/impl/protocol-ui.md`
- 审查依据：`docs/review/protocol-ui/round-1.md`（t28 RV-UI-01..11）、`docs/design/web-parity-plan.md` §4.3（t11）、`docs/impl/protocol-ui.md`（t39 同步版）、`docs/reverse/protocol-boundary.md`、t36 复审后的 `src/protocol/**`（type 字段）
- 审查者：reviewer-c（attempt `6b6229e0-a3e9-43d9-ad12-d5514a7be856`）
- 时间：2027-01-01 04:58–05:06 +08:00
- 写范围：仅本文件（`docs/review/protocol-ui/round-2.md`）；未改任何产品源码、测试、dist、docs/impl、docs/verify 或 team 状态
- 快照：`git rev-parse HEAD` = `c25029db41a1289398e826f2bc0520da66a00f74`（未提交）。协议 UI 文件 mtime：`state.ts` 04:36:38、`actions.ts` 04:36:54、`module.ts` 04:37:10、`panels.ts` 04:47:07、`index.ts` 04:42:23（t39 及之后小修）；`tests-protocol-ui/*` 04:42–04:44；`docs/impl/protocol-ui.md` 04:56:25。**协议层 `src/protocol/**` 停在 04:17–04:26（t35）、`a12Client.ts` 04:19（t35，diff 245 行）**；`main.ts`/`dungeonEngine.ts` 04:46 与 `pvfWorker.ts` 05:01 为并行线改动（非 t39）。

---

## 1. 结论（verdict）

**verdict = pass**；按合同任务状态置 **completed**。

t39 对 t28 RV-UI-01..11 的修复**逐项独立复核全部 resolved**：公会成员续页按 `append` 追加并保留首页元数据（96+4 → 100 人、guildName/points/totalMembers 保留，重复续页去重）；`guildView` 控制 `guild:next`（149/151）与面板选表；拍卖条件翻页保留 1,60 等完整条件；prompt `null`（未接入/取消）一律不发送/不入草稿并提示，`''` 仍为留空默认；0:7/0:8 按 `type` 判定并保留旧帧启发式回退、`trade:accept` 清邀请；`init`/`destroy` 复位 state；0:160 的 38/103 显示为错误码；摆摊完成后清草稿；文档覆盖声明与测试对齐；0:59 过滤两个成员列表。模块单测由 19 → **32 pass**，新增了此前缺失的字节级/行为用例（含 `dispatchProtocolNotify` 回放 0:7/0:8 两体），旧断言按新契约更新。我在当前工作区字节上重跑 tsc（exit 0）、build（exit 0，31 modules，产物已清除并从备份恢复 dist，哈希与构建前完全一致）、test:wasm（900 帧 0 diff）、tests-protocol-ui 32/32、tests-protocol 61/61、t26 独立脚本（exit 0、`findings=[]`、`M.pass=true`），并另写只读探针独立复现 RV-UI-01/02/03/04/05/06/07/08/09/11。未发现 blocker/high/medium；仅 low 观察（`guild:open_create` 仍未清 `guildCreatePending`、仅有续页帧时头部丢失的低风险、t8 §4 一行旧表残留、`trade:put` 数量固定 1 等）与 2 项环境/集成待办（`main.ts` 未接线 UI、t20 接线 `onStartGameResult`/`rankConfig`）。

---

## 2. 审查方法

1. 逐项读 t39 改动：`state.ts` 490 行（`reset()` L175-177、`onPartyInvite` L205-219、`onPartyAccepted` L220-231、`onPartyInviteResult`/`onPartyRespondResult` L236-244、`onGuildInviteResult` L320-325、`onGuildMemberLeft` L328-333、`onGuildMembers` L334-348、`onPrivateStoreActionResult` L409-421）；`actions.ts` 565 行（`askText/askInt/askInts` L6-27、`party:set` L60-74、`trade:accept` L116-124、`guild:members/all/next/select` L214-237、`auction:search_item/search_cond/next+prev` L292-319、`pvp:create/enter/die/report` L365-430、`store:add/complete` L458-488、`expert:compound/store_create` L528-545）；`module.ts` 235 行（`init` L107-117 调 `state.reset()`、`destroy` L119-132 调 `state.reset()`）；`panels.ts` L171-204（按 `guildView` 选列表、`已加载 N/共 total 人`）；`index.ts` L45-48 注释。
2. 对照 t36 后的协议层（`notify.ts`/`dispatch.ts`/`types.ts` 的 `type` 分支）与服务端 `scripts-ch12/lib/{party,trade,guild,auction}.js`、`channel/1_70/1_149/1_150/1_151`、`lib/guild.js:228-258`（0:160 错误码）。
3. 重跑：`npx tsc --noEmit`（04:59 exit 0）、`tests-protocol-ui`（32）、`tests-protocol`（61）、`npm run test:wasm`、`npm run build`（04:59，31 modules；备份/恢复 dist）、更新后的 `scripts/protocol/verify-protocol.mjs`（输出到 `%TEMP%`）。
4. 独立只读探针（`%TEMP%/review-c-t40-probe{,2,3}.mjs`，经 `tests-protocol-ui/ts-resolve-hook.mjs` 加载，不落仓库）：用 `makeHarness` 走真实 `ProtocolUiModule`/`dispatchHit` 回放 RV-UI-01/02/03/04/05/06/07/08/09/11（不取自 t39 的自测）。

---

## 3. 复跑命令与证据

| # | 命令（工作目录 `web-client`） | 时点 | 退出码 | 结果摘要 |
|---|---|---|---|---|
| 1 | `npx tsc --noEmit` | 04:59 与 05:02 两次 | **0** | 无类型错误（pvfWorker.ts 已于 04:55:34 由并行线修复，05:01 再改后仍 exit 0） |
| 2 | `node --experimental-transform-types --import ./tests-protocol-ui/ts-resolve-hook.mjs --test "tests-protocol-ui/*.test.ts"` | 04:59 | **0** | **32 tests / 32 pass / 0 fail**（ui-mount 14 + ui-actions 18；t22 时 19） |
| 3 | `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test "tests-protocol/*.test.ts"` | 04:59 | **0** | **61 tests / 61 pass / 0 fail**（t35 回归未破坏） |
| 4 | `npm run test:wasm` | 04:59 | **0** | `ALL WASM GOLDEN PASSED: 4 files, 900 frames, 100% bit-exact vs native` |
| 5 | `npm run build` | 04:59 | **0** | vite 6.4.6，`31 modules transformed`，built in 1.03s；产物 `dist/index-DYk93CSv.js 477.95 kB`、`dist/assets/pvfWorker-Cy0jHmgM.js 58.77 kB`、`index-CoKsg9pB.css 5.04 kB`、`index.html 5.06 kB` |
| 6 | `node --experimental-transform-types --import ./scripts/protocol/ts-resolve-hook.mjs ./scripts/protocol/verify-protocol.mjs --out %TEMP%/review-c-t40-protocol.json` | 05:00 | **0** | `SUMMARY ids=157/112 notSent=0 replyNotTrue=0 notifyNotTrue=0 declaredNotTriggered=4 uiP0=44/46 highFindings=0`；`findings=[]`；`checks.M.pass=true`，`afterTradeAccepted_0_8={partyResult:'',partyInvitePending:false,tradeAccepted:{actor:1234,arg:42,createdAt:1790000000},tradeOpen:true}` |
| 7 | 独立探针（`%TEMP%/review-c-t40-probe{,2,3}.mjs`） | 05:02–05:05 | **0** | 见 §4 各条 |

**build 对 tracked `dist` 的影响与恢复**：构建前备份（04:59:46）`dist` 为并行任务在 04:11:10 重建的 `index-BofeWPuO.js 477179`、`pvfWorker-CEZj4cPo.js 58080`、`index-CoKsg9pB.css 5040`、`index.html 5057`，以及并行线 04:49:42 的 `wasm/core.wasm 5123800`（注意：core.wasm 已由 39B55233… 变为 4221CA9E…，属并行线同步，非 t39/本审查）。本次 build 生成 `index-DYk93CSv.js`/`pvfWorker-Cy0jHmgM.js`（因并入 t39/t35/并行源码变化），构建后删除这两个新产物并用备份覆盖 `index.html`/`assets`/`wasm`；恢复后各文件 SHA256 与构建前**完全一致**（`index.html` 5FEF2AB1…、`index-BofeWPuO.js` F3C6A7CF…、`pvfWorker-CEZj4cPo.js` C5EC41FD…、`index-CoKsg9pB.css` 22F00DE2…、`wasm/core.wasm` 4221CA9E…），mtime 恢复为 04:11:10 / 04:49:42 / 03:28:26，`git status -- dist` 与开工时相同。**本审查未在 dist 留下改动**。

**与 t39 自述的差异**：t39 报告其最终一次 build 产物为 `index-QK5AwGxK.js`/`pvfWorker-Ip_U3kRz.js`、31 modules；本轮（05:00 时点）源码又有并行线变化（pvfWorker.ts 05:01 再改），产物哈希随源码变（`index-DYk93CSv.js`/`pvfWorker-Cy0jHmgM.js`），属正常哈希漂移，不视为 t39 缺陷；t39 自述 32/32、61/61 与本轮一致。

---

## 4. t28 RV-UI-01..11 逐项复核

### RV-UI-01（high，公会成员续页覆盖丢页）— **resolved**
- 实现：`state.ts:334-348` `onGuildMembers` 按 `cmd` 判 `view`（70/149→online、150/151→all）并设 `guildView`；`page.append && prev` 时按名字去重追加到 `prev.members`（保留 `prev` 的 `guildName/points/totalMembers/guildId`），否则以 `{...page, members: page.members.slice()}` 初始化对应列表。`panels.ts:189-192` 按 `guildView` 选 `guildMembers`/`guildMembersAll`，标题「已加载 N/共 total 人」。
- 独立探针：70(96)+149(4) → `guildMembers.members.length=100`、`guildName='会'`、`totalMembers=100`；再喂重复 149 帧 → 仍 100（去重）；150(96)+151(4) → `guildMembersAll.members.length=100`、元数据保留。与 t36 后协议层 `decodeGuildMembers`（续页 `append=true`、头部空/0）一致。
- 测试：`ui-mount.test.ts:256-295` 两条用例（在线/全部 96+4、去重、`guildMembers` 不被全部页污染、`已加载 100/100`/`共 100 人`文本）pass。

### RV-UI-02（medium，`guild:next` 与视图错配）— **resolved**
- 实现：`state.guildView: 'online'|'all'`（初值 online，`state.ts:95`）；`actions.ts:214-229` `guild:members` 设 online 并发 70、`guild:all` 设 all 并发 150、`guild:next` 按 `guildView` 发 149/151；`guild:select` 按 `guildView` 取对应列表（L232-237）；`panels.ts:189` 同。
- 独立探针：`onGuildMembers(70)` + `onGuildMembers(150)` 后点 `guild:members → guild:next` 发 **149**（原为 151）；再点 `guild:all → guild:next` 发 **151**；面板在 online 视图显示「在线」与在线成员、不显示全部成员名（`hasText('全部甲')=false`）。
- 测试：`ui-actions.test.ts:510-546` 覆盖 `all→members→next` 149、`members→all→next` 151、面板选表、`guild:select` 按视图索引（选中离线乙/在线甲）pass。

### RV-UI-03（medium，拍卖条件翻页丢条件）— **resolved**
- 实现：`state.ts:114-118` `auctionLastQuery` 扩展为 `item{items,minUp,maxUp,category}` | `cond{minL,maxL,rarity,minUp,maxUp,category}`；`actions.ts:292-319` `search_item` 存 `{items, minUp:0, maxUp:31, category:0}`，`search_cond` 存 `{minL,maxL,rarity:6,minUp:0,maxUp:31,category:0}`；`next/prev` 按 `q.kind` 以保存参数重发（`sendAuctionSearchByItem(offset, q.minUp, q.maxUp, q.category, q.items)` / `sendAuctionSearchByCondition(offset, q.category, q.rarity, q.minUp, q.maxUp, q.minL, q.maxL)`）。
- 独立探针：`search_cond 1,60` → body `0,0,0,0,0,0,6,0,31,1,60`；`next` → `60,0,0,0,0,0,6,0,31,1,60`（条件保留，offset 60）；`prev` → `0,0,0,0,0,0,6,0,31,1,60`。
- 测试：`ui-actions.test.ts:549-575` 完整字节断言（首帧 11 字节、next/prev offset 与 `slice(4)=[0,0,6,0,31,1,60]`、state 保存参数）pass。

### RV-UI-04（medium，prompt null/取消仍发送）— **resolved**
- 实现：`actions.ts:6-27` `askText` 对 `null` 一律 `env.toast('已取消输入，未发送')` 并返回 null；`askInt`/`askInts` 对 `null` 或 `''` 返回 null。`pvp:create`（L365-371，`sub===null` 返回）、`pvp:enter` 有密码房（L380-386，`v===null` 返回；无密码房不询问）、`pvp:die`（L411-417，`ks===null` 返回；`''`/非数 → 0xFFFF）、`pvp:report`（L420-430，`scores===null` 返回且不置 `pvpReported`）、`expert:store_create`（L538-545，fee null 返回）、`expert:compound`（L528-534，count null 返回）、`store:add`（L458-470，count null 返回不入草稿）、`party:set`（L60-74，type 0 时队名 null 返回）。
- 独立探针（`prompt:null`）：`pvp:create`、`pvp:enter`（有密码房）、`pvp:report`、`expert:store_create`、`expert:compound`、`store:add`、`party:set` 的 `sentDelta` 均为 **0**，toast 均为「已取消输入，未发送」；用户取消（返回 null）时 `pvp:create`/`pvp:report`/`expert:store_create`/`store:add` 的 `sentDelta` 为 0，`storeDraft` 0、`pvpReported` false；留空 `''` 仍为默认：`pvp:create` 发 53 body `[1,1,0,0,0]`（地图 1）、`pvp:die` 发 58 body `[255,255]`；`store:add` 数量取消后草稿 0；`party:set` 队名取消不发 12。
- 测试：`ui-actions.test.ts:578-639`（无 prompt 时 9 面板带头输入动作全部不发包/不入草稿、5 个关键动作用户取消、留空默认语义三条用例）pass。
- 备注：未接入 prompt 时 module 先 toast「未接入 prompt」再由 `askText` toast「已取消输入，未发送」（两条 toast），文档 §3.1/§7 已说明；语义一致，非缺陷。

### RV-UI-05（medium，0:8 交易接受误报/不打开面板；`trade:accept` 不清邀请）— **resolved**
- 实现：`state.ts:220-231` `onPartyAccepted` 按 `type`：`a.type===1` → 设 `tradeAccepted={actor,arg,createdAt}`、`tradeOpen=true`、日志「交易邀请已被接受」，**不写组队文案、不动 `partyInvitePending`**，return；type=0 才 `partyInvitePending=false`、`partyResult='队员 X 已接受邀请'`。`actions.ts:116-124` `trade:accept` 发包后 `st.tradeOpen=true` 且 **`st.tradeInvite=null`**。
- 独立探针：直接调用 `onPartyAccepted({type:1,actor:1234,inviterActor:0,arg:42,createdAt:1790000000})` → `tradeAccepted={1234,42,1790000000}`、`tradeOpen=true`、`partyResult=''`、`partyInvitePending=false`（未受影响）；`type:0` → `partyResult='队员 1234 已接受邀请'`。`trade:accept` → 发 11、`tradeInvite=null`、`tradeOpen=true`。
- 测试：`ui-mount.test.ts:298-320` 用 `dispatchProtocolNotify` 回放 0:8 交易 12 字节（先有组队邀请时 `partyInvitePending` 保持 true、`partyResult=''`、`tradeAccepted/tradeOpen` 正确）与组队 7 字节；t26 更新脚本 `checks.M.afterTradeAccepted_0_8` 同结论且 `M.pass=true`。

### RV-UI-06（medium，0:7 交易邀请启发式）— **resolved**
- 实现：`state.ts:205-219` 优先 `inv.type`：`t===1` → 交易；`t===0` → 组队；仅 `t` 缺失（旧帧/兼容对象）时回退启发式 `stamina>100 || fatigueUsed>156`（带注释）。`onPartyInviteResult`/`onPartyRespondResult` 文案区分交易/组队（L236-244）。
- 独立探针：`onPartyInvite({type:1,...,createdAt:0})` → `tradeInvite={300,5,0}`、`partyInvite=null`；`type:0` 高疲劳（fatigueUsed=500）→ 进 `partyInvite`、`tradeInvite` 不变；无 `type` 的旧对象 `{actor:302,arg:5,fatigueUsed:0x1234,stamina:0x6b31}` → 回退判为 `tradeInvite`（兼容路径保留）；`onPartyInviteResult(true,0,1)`→「交易邀请已发送」、`type 0`→「组队邀请已发送」；`onPartyRespondResult(true,0,1,300)`→「已接受 actor=300 的交易邀请」、`type 0` 失败→「组队应答失败（错误码 7）」。
- 测试：`ui-mount.test.ts:323-347`（type=1 createdAt=0/1/65536 均进 tradeInvite、type=0 高 fatigue 进 partyInvite、旧帧启发式回退、type=1 直调也归交易）pass。

### RV-UI-07（medium，init 不重置 state）— **resolved**
- 实现：`state.ts:175-177` `reset(): void { Object.assign(this, new ProtocolUiState()) }`；`module.ts:107-117` `init` 在设 ctx 后 `this.state.reset()`（重复 init 先 destroy 再 reset）；`module.ts:119-132` `destroy` 在还原回调/关面板/通知后 `this.state.reset()`；`index.ts:45-48` 注释同步。
- 独立探针：`onPartyInfo`+`onPartyInvite`+`onAuctionRows` → `destroy()` 后 `party=null`、`partyInvitePending=false`、`auctionList=null`、`lines=0`；再 `init(ctx)` 后 `party=null`、`auctionList=null`。
- 测试：`ui-mount.test.ts:350-383` destroy→init 全字段清零（含 storeDraft/storeTitles/guildView/auctionLastQuery）pass；原「destroy 后状态保留」断言已按新契约更新（t28 已提示）。

### RV-UI-08（low，0:160 错误码显示为「被拒绝」）— **resolved**
- 实现：`state.ts:320-325` `onGuildInviteResult`：`decision===1` →「X 接受了公会邀请」、`===0` →「公会邀请被拒绝（X）」、`>1` →「公会邀请失败（错误码 N）」。与服务端 `lib/guild.js:228-258`（首字节 `code||decision`，error 38/103 等无名字）一致。
- 独立探针：38 →「公会邀请失败（错误码 38）」、103 →「…错误码 103」、0『乙』→「公会邀请被拒绝（乙）」、1『乙』→「乙 接受了公会邀请」。
- 测试：`ui-mount.test.ts:386-397` pass。

### RV-UI-09（low，摆摊完成后草稿/标题不清）— **resolved**
- 实现：`state.ts:409-421` `onPrivateStoreActionResult(90,true)` 清 `storeDraft=[]`、`storeTitle=''`、`storeBagSelected=-1`、`storeDraftSelected=-1`、`storeSetup=false`。`actions.ts:481-488` 空草稿再点「完成摆摊」只 toast「请先添加至少一件商品」不发 1:90。
- 独立探针：加一件 → `store:complete` 发 1:90 → 收到 `onPrivateStoreActionResult(90,true)` 后 `draft=0`、`title=''`、`bagSel=-1`；再点 `store:complete` → `sentDelta=0`、toast 提示。测试：`ui-actions.test.ts` 新增完成清草稿断言 pass。

### RV-UI-10（low，文档覆盖声明与测试不符）— **resolved**
- `docs/impl/protocol-ui.md`：L15 改为「时装/试衣类（1:102/214/215/219）未做面板……不再声称覆盖」；L291-292 保留 18/3 边界；L350 记录 32 pass（ui-mount 14 + ui-actions 18，t22 时 19）；L348/L364 标注构建产物为当时快照、哈希随并行线变化（非缺陷）；§7.1 新增「未覆盖声明」逐项列出（1:214/215/219/102、84/218/290、67/68/234/305、169/204/274/277 等）；新增用例覆盖 `pvp:seat(55)`、`auction:prev`、`store:draft_remove`、`guild:open_create`（`ui-actions.test.ts:641-661`）；prompt 语义 §3.1（L60/L72）与 §7.1 更新。
- 已核对测试文件确有这些点击与断言（`ui-actions.test.ts:641-661`），文档声明与测试一致。

### RV-UI-11（low，`onGuildMemberLeft` 只过滤在线列表）— **resolved**
- 实现：`state.ts:328-333` 同时过滤 `guildMembers.members` 与 `guildMembersAll.members`（按名字）。
- 独立探针：两列表各含「甲」「乙」时，0:59 离开「乙」→ `online=['甲']`、`all=['甲']`。测试：`ui-mount.test.ts:400-410` pass。

### 覆盖与挂载接口复核（不变）
- 9 面板、9 页签、`init/handleEvent/render/syncDomInputs/destroy` + `isInitialized` 仍与 t11 §4.3 契约一致（t39 未改接口签名；`index.ts` 仅改 destroy 注释）；`ProtocolUiModule` 类与单例 `protocolUi` 不变；`render`/`handleEvent` 语义未变。
- 独立统计 P0 44/46（缺 3、18，文档边界）、P1 25/54、P2 2/12 未变化（t39 只修行为，未增删 `client.protocol.sendXxx` 调用，`actions.ts` 仍 70 个方法/70 个 id + state 自动链 71）；t26 脚本 `uiP0=44/46` 一致。
- 消费侧与协议层联动：0:7 type=1 由 `dispatch` 走 `onTradeInvite`（t36 verified）；`state.ts` 仍保留 `onPartyInvite` 的 type 防御（直调时也正确）；`onPartyAccepted` 的 type=1 防御路径已实现；`onStartGameResult` 仍未在 UI 包装（t22 未消费，t20 待接线），不影响本轮。

---

## 5. 越界与范围核对（t39）

- **outOfScope 未触碰**：`web-client/src/a12Client.ts` mtime 04:19:08（= t35，`git diff --numstat` 仍 `73/172 = 245` 行，与 t36 时一致）；`web-client/src/protocol/**` 最新 `index.ts` 04:26:13（t35）；`web-client/src/main.ts`、`dungeonEngine.ts` mtime 04:46（并行线 t20，`numstat` 42/7、281/44 与 t36 时一致；无 `protocolUi`/`protocol-ui` 引用）；`input.ts`/`types.ts` 03:36；`pvfCatalog.ts` 02:58；`pvfWorker.ts` 05:01（并行线修复 tsc，非 t39）；`web-client/core` 未由 t39 改（最新 mtime 仍为并行线 04:38）；`public/wasm/core.wasm` 04:49:42（并行线同步，非 t39）；`src/main/java` 未触碰。**t39 未改 `src/protocol/**` 与 `a12Client.ts`**。
- **t39 实际改动与披露**：`src/protocol-ui/{state,actions,module,panels,index}.ts`（mtime 04:36:38–04:47:07；`widgets.ts`/`types.ts`/`handle.ts` 未改）、`tests-protocol-ui/{ui-mount,ui-actions}.test.ts`（04:42–04:44）、`docs/impl/protocol-ui.md`（04:56）。t39 的 `changedPaths` 仅列 `state.ts`/`actions.ts`/`module.ts`/`docs/impl/protocol-ui.md`；`panels.ts`/`index.ts`/`tests-protocol-ui/{ui-mount,ui-actions}.test.ts` 在 output 的「范围说明」中逐项披露（与 t35 同因：inScope 为自动生成文本碎片，`panels.ts`/`index.ts`/`ui-mount.test.ts` 为裸碎片无法被 `changedPaths` 校验识别，`ui-actions.test.ts` 未出现在 inScope 碎片文本中但在 output 已如实列明）。**这些文件都在 t22 写范围、不在 outOfScope，不构成越界**；建议 captain 在 t39 已完成的合同上以 output 的补充清单为准（或后续在任务 inScope 明确完整路径）。
- **本审查副作用**：`npm run build` 产物已删除并从备份恢复，dist 文件 SHA256 与构建前完全一致（§3）；未触碰 `docs/verify`、`docs/impl`、`docs/reverse`、`docs/review/protocol-layer`、源码与测试；仅新增本文件。

---

## 6. 非阻塞观察（low / 待集成，不计入 needs_revision）

1. **`guild:open_create` 仍未清 `guildCreatePending`**（t28 非阻塞观察 8 未处理）：`actions.ts:283` 只重置 `guildGradeCheck` 并发 168；若上一次 `guild:create` 失败后（`guildCreatePending=true`）点「打开创建窗口」再收到名称/地址查重 ok，仍可能自动 `sendCreateGuild()`（71）。当前只有 `guild:create` 会发 166/167，且 `guildCreatePending` 在查重通过/1:71 成功时清除，风险低；建议 `open_create` 同时 `st.guildCreatePending=false`。
2. **仅有续页帧时的头部丢失**：`onGuildMembers` 的 `append && prev` 分支要求先有首页 `prev`；若首帧就是续页（乱序或断线后只收到 149/151），走 else 分支把续页当首页（`guildName=''`、`totalMembers=0`、`append=true`），面板用「已加载 N/N」兜底。服务端 `sendMembers` 按 offset 顺序先发 70/150 再发续页，正常不会发生；若 t20 的 WebSocket 保序（TCP）则安全，可加注释或改 `prev` 为空时也新建并在后续首页合并（低优先）。
3. **`guild:next` 在对应列表为 null 时仍发 149/151**：`state.guildView` 默认 online，若未拉过在线成员直接点「下一页」→ 发 149，服务端 `guild.sendMembers(s,false)` 会重发在线列表（无害）。可改为无列表时提示「请先拉取」，非阻塞。
4. **`trade:put` 数量固定 1、`tradeTargetSlot` 固定 3**（t28 观察 1 未变）：`actions.ts` 的 `trade:put` 仍一次放 1 个（可重复点叠加）；文档 §4.2 已写「放入选中背包物品→交易栏」未提数量，建议注明或加输入。
5. **`guild:open_create` / 成员视图文档**：`docs/impl/protocol-ui.md` §4.4 仍写「149 或 151（按上次 cmd 选）」，实现按 `guildView`；语义等价（上次 cmd 即当前视图），可接受。
6. **`main.ts` 未接线协议 UI（t20 待办）**：`main.ts`/`dungeonEngine.ts` 无 `protocolUi`/`protocol-ui` 引用（05:01 已核对），`/webplay/` 运行时不显示面板；`docs/impl/protocol-ui.md` §3.4/§8 已列。t20 接线时需同时接 `setPlayResultRankConfig(parseA12RankConfig(pvfText))` 与 `onStartGameResult(code)`（t36 观察 4）。
7. **t8 §4 L289-290 仍残留只写组队的 0:7/0:8 行**（t36 low，未修；属 docs 同步，不属 t39 范围）。
8. **1:49 低分累计分边界**（t36 观察 3，未变）：`encodePlayResult` 对 0..100 直传为实时评分；需 t20/t39 接线时确认 `dungeonEngine` 传的是实时评分或加显式模式。
9. **`ProtocolUiState.reset()` 用 `Object.assign(this, new ProtocolUiState())`**：会重建所有字段（含 Map 实例 `friendStatusByActor`/`storeTitles`），旧 Map 引用被替换；`ui-mount` 的 destroy→init 用例验证 `storeTitles.size=0`。无外部持有旧 Map 的依赖，安全。
10. **`onGuildInviteResult` 对 `decision===1` 且 name 为空**：显示「成员 接受了公会邀请」（`state.ts:322`），可接受。

---

## 7. 残余不确定性

- **未做**：真实浏览器 `/webplay/` 面板交互与真实服务端联调（`main.ts` 未接线）；本审查为读码 + 当前字节独立探针（`makeHarness` 走真实模块/`dispatchHit`/`dispatchProtocolNotify`）+ t39 自测复跑 + t26 更新脚本复跑 + tsc/build/test:wasm 复跑。
- **快照**：HEAD `c25029d`（未提交）；协议 UI 04:36–04:47（t39）稳定，`docs/impl/protocol-ui.md` 04:56；协议层 04:17–04:26（t35）；`main.ts`/`dungeonEngine.ts` 04:46 与 `pvfWorker.ts` 05:01、`public/wasm/core.wasm` 04:49 属并行线（非 t39）。05:01 复跑 tsc exit 0；`pvfWorker.ts` 若再被并行线改动，tsc 状态可能变化（非 t39/t40 判定范围）。
- **后续**：t20 集成（main.ts 挂 protocolUi、`onStartGameResult`、`rankConfig`）；建议并行/文档任务补 t8 §4 两行与 `guild:open_create` 清 pending；真实浏览器 E2E 由 t18/t20/t31 执行。

---

## 8. 参考

- t28 审查（首轮）：`docs/review/protocol-ui/round-1.md`（RV-UI-01..11）
- t39 输出：`.agent-teams/web-client-reverse-parity/team.json` 中 t39 output（含披露的额外改动文件）
- t36 复审：`docs/review/protocol-layer/round-2.md`（协议层 type/1:234/rankConfig/1:15）；t26 复核：`docs/verify/protocol/report.md` §13、`evidence/protocol-independent.json`
- 实现：`web-client/src/protocol-ui/{state,actions,module,panels,index}.ts`、`web-client/tests-protocol-ui/{ui-mount,ui-actions}.test.ts`、`docs/impl/protocol-ui.md`
- 本轮命令证据：§3 表；独立探针 `%TEMP%/review-c-t40-probe{,2,3}.mjs`、`%TEMP%/review-c-t40-protocol.json`（均未入仓库）
