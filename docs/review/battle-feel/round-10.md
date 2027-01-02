# 战斗体验复审 · 第 10 轮（t98：协议失败回包接线与提示 + 拾取复位 + 换房失败守卫）

- 审查者：`reviewer`（团队指派）；时间 2027-01-02 04:31–04:45（Asia/Shanghai）；工作区 `F:\Project\IdeaProject\dnf-60-server`。
- 被审任务：`t98`（web-engineer-2，completed，attempt `95b10faf-8a96-4019-97b4-b22fe25ef1c9`）。
- 依据：`docs/verify/t98-feedback-wiring.md`（`f2c7aab3` 14,392 B 04:30:31）；`docs/audit/full-parity-gap-2027-01-02.md`（t92）GAP-UI-02 / GAP-PICK-02 / GAP-PORTAL-04；`docs/reverse/pickup-portal-hint-assets.md`（t96 §5.2/§5.3）；服务端脚本 `src/main/resources/scripts-ch12/lib/{drops,dungeon,tower}.js`；`web-client/src/protocol/errorText.ts`、`main.ts`、`dungeonEngine.ts`。
- 写范围：**只写本文件** 与 `%TEMP%` 探针/构建（`t98-review-gate*.json`、`t98-review-behavior*.json`、`t98-review-acceptance.json`、`t98-review-build-*/`）。未改产品源码 / 测试 / dist / scripts / 其它文档；复跑 `run-acceptance`/门禁按设计重写了 `scripts/acceptance/artifacts/*.json`、`scripts/audit/reports/*`（自动产物）。
- **不采信自述**：结论来自本轮读码 + grep + 独立测试/门禁/run-acceptance/临时构建。

---

## 0. 结论

**verdict = `pass`。** t98 的三条 P0/GAP 修复（GAP-UI-02 失败回包提示、GAP-PICK-02 拾取失败复位、GAP-PORTAL-04 换房失败可见与防重发）实现正确、范围合规、测试与源码锚点经独立复核成立；未发现越界改动，未把 provisional/未实证写成 PC 事实。

**必办项（非 t98 代码缺陷，但阻断「t98 在浏览器生效」）**：tracked `dist` 未重建（仍是 22:22:36 的 `index-CceF_ZJN.js`），当前源码（t98 + 并行 t99/t101）临时构建产物已是别的哈希（我测得 `index-DUDTurfb.js`）；`run-acceptance` **16/17、361/362**，唯一失败为 `tests/baseline` 的 dist-consistency。t98 的 `main.ts` 接线不在 tracked dist 中 → **浏览器暂无失败 toast/复位效果**。请 captain 合并后统一重建 `dist`（见 §5 T98-F1）。

---

## 1. 快照（04:31 与 04:41 两次核对；并行 t99/t101 仍在落盘）

| 文件 | sha256（前 16） | 大小 (B) | mtime | 说明 |
|---|---|---|---|---|
| `web-client/src/protocol/errorText.ts`（t98 新） | `7c8f9963c7f70be0` | 6,208 | 04:27:12 | 两次核对未变 |
| `web-client/src/dungeonEngine.ts`（t98 改） | `6b1b27ca10050a2a` | 298,646 | 04:26:31 | 两次核对未变（t88 后为 294,674） |
| `web-client/src/main.ts`（t98 改；**04:37 被 t101 继续改**) | `302184b2841f8bef` | 250,735 | 04:37:11 | t98 结束时为 `955173e5` 250,217 B 04:27:27；t98 接线段仍在（L1558-1578、L3453） |
| `web-client/src/a12Client.ts` | `d42312ef9d10a51f` | 58,241 | 08:10:03 | **未改**（t98 合规） |
| `web-client/src/protocol/dispatch.ts` | `30215a6e9137ca39` | 32,877 | 04:18:46 | 早于 t98，未由其改 |
| `web-client/tests-protocol/t98-feedback-text.test.ts` | `6e7db5833b6b84c3` | 4,650 | 04:27:58 | 新 |
| `web-client/tests/battle/t98-feedback-wiring.test.ts` | `d607103af0145281` | 12,491 | 04:28:31 | 新 |
| `docs/verify/t98-feedback-wiring.md` | `f2c7aab31fbab459` | 14,392 | 04:30:31 | 报告 |
| `docs/verify/t98-gate.json` | — | 676,088 | 04:29:20 | 与我实测 summary 逐字段一致（见 §3） |
| `web-client/dist/assets/index-CceF_ZJN.js` | `20e40a6f2adbb146` | 736,625 | **22:22:36** | **未覆盖**；仍是 round-8/9 冻结字节 |
| `web-client/dist/index.html` | `f63fda2bc87f36ba` | 5,057 | 22:22:36 | 引用 `index-CceF_ZJN.js` |

- 03:00–04:31 的并行改动：`pvfCatalog.ts` 04:17:45→04:37:43、`data-pvf/mobParser.ts` 04:34:30、`actParser.ts` 04:35:57、`physicsProfile.ts` 04:37:05、`main.ts` 04:37:11 等（t101/t102 范围）；t98 文件本身稳定。
- `scripts/audit/scan-unverified-semantics.mjs` `95b7b459` 48,174 B（未改）；`docs/audit/pvf-semantics-evidence.json` `76c5e768` 293,644 B 22:24:41（未改）。

---

## 2. 实现核对（逐条读码）

### 2.1 `errorText.ts`（6,208 B，纯函数）
- 错误码常量带来源注释：`GET_ITEM_ERR.BAG_FULL=4`、`MOVE_MAP_ERR.NOT_ADJACENT=19`、`TOWER_REJECTED=22`、`DROP_ITEM_ERR.REJECTED=0`；注释明确「PC 本地文案/样式未实证，待 t96/t97」。
- `getItemResultText(ok, err)`：成功 → null；4 → `背包已满，无法拾取（错误码 4）`；其它 → `拾取失败（错误码 N）`；非有限 err → 0。`moveMapResultText`：19 → `无法换房：目标房间不存在或不相邻（错误码 19）`；22 → `无法换房：当前状态不可换房（错误码 22）`；其它通用。`dropItemResultText`：失败 → `丢弃失败（错误码 N）`（`code===0` 与 else 返回同文案，见 §6 T98-L2）。`protocolFeedback(kind, ok, err)` → `{toast, resetPickup, clearMoveMapWait}`：`get-item` 失败 → toast+resetPickup；`move-map` 失败 → toast+clearMoveMapWait；`drop-item` 失败 → 仅 toast；成功一律 `{null,false,false}`。
- `PROTOCOL_FAIL_TOAST_TICKS = 160`（`main.ts:761 showToast(msg, durationTicks=180)` → `this.statusToastTimer = durationTicks`，量级沿用既有）。

### 2.2 `main.ts` 接线（当前字节 L1555-1578；t98 快照 L1555-1578 同段）
- `import { PROTOCOL_FAIL_TOAST_TICKS, protocolFeedback } from './protocol/errorText'`（当前 L70；t98 时 L69，t101 加了 1 行）。
- `bindProtocolCallbacks` 的 callbacks 对象内注册：
  - `onGetItemResult(ok, err)` → `protocolFeedback('get-item', ok, err)`；`if (fb.toast) this.showToast(fb.toast, PROTOCOL_FAIL_TOAST_TICKS)`；`if (fb.resetPickup) this.dungeon.resetPickup()`。
  - `onMoveMapResult(ok, err)` → `protocolFeedback('move-map', …)`；toast；`if (fb.clearMoveMapWait) this.dungeon.onMoveMapFailed()`。
  - `onDropItemResult(ok, err)` → `protocolFeedback('drop-item', …)`；仅 toast。
  - `onDropItem: () => {}`（0:40 静默，注明「地面掉落展示属后续 GAP-PICK」）。
- 点击拾取路径 `dg:pickup:`（当前 L3447-3454）：`drop.pickedSent = true` → `this.dungeon.notePickupRequest(drop.objId)` → `this.client.sendGetItem(...)`（登记先于发送）。
- 全仓 grep：`onGetItemResult` / `onMoveMapResult` / `onDropItemResult` / `onDropItem` 的**唯一注册方**是 `main.ts`（`a12Client.ts:1047/1051` 回调、`protocol/dispatch.ts:193/759/763` 解析、`callbacks.ts:233/234/261/262` 声明，均未改）；`sendGetItem(` 只有 3 处调用：`main.ts:3450`、`dungeonEngine.ts:1849`（金币自动）、`:2017`（X 键），与 `notePickupRequest(` 的 3 处调用一一对应（`src` 内无其它发送路径）。

### 2.3 `dungeonEngine.ts`
- `pendingPickupObjIds`（`:939`，字段注释 `:933-937`）FIFO；`notePickupRequest(objId)`（`:1622-1624`）push；`onItemPickedUpPacket`（`:1590-1592`）按 objId `indexOf` + `splice` 移出队列；`resetPickup(objId?)`（`:1630-1648`）：有参精准移除+复位，无参 `shift()` 队首；drop 已不在 `drops` 时 `continue`；`d.pickedSent=false` 返回 true。清空：`resetPickup` 之外 `pendingPickupObjIds = []` 在 `:1138`（清房）、`:1276`（onDungeonRoom 加载）、`:1514`（重访快照分支）与 `drops=[]`（`:1137/:1275`）成对。
- 金币自动（`:1846-1849`）：`pickedSent=true` → `notePickupRequest(d.objId)` → `sendGetItem`；X 键（`:2013-2017`）同理。`findNearestItemDrop`（`:2152` 起）跳过 `pickedSent` → 失败复位后可再次被 X 键/自动/点击找到。
- `doorRetryBlocked`（`:877` 字段；`:1271/:1504` 进房复位）：`onMoveMapFailed()`（`:1660-1662`）`roomDoorCooldownTicks=0` + `doorRetryBlocked=true`；`checkOpenDoorPortal`（`:5430-5445`）：在门触发区且 `doorRetryBlocked` → `return`（不重发）；循环结束后（不在任何门区）→ `doorRetryBlocked=false`；发送前 `roomDoorCooldownTicks=60`（`:5438`）。`sendMoveMap` 全仓仅此一处调用（`a12Client.ts:760` 定义）。
- 既有等待态核对：`a12Client.dispatch` 在 `if (cls === 1)` 首行 `this.clearRpcPending(id)`（`a12Client.ts:810`）→ 1:48 失败回包同样清 pending（`sendMoveMap` 的 `markRpcPending(48,160)` 被清）；`roomLoading` 仅成功路径（onDungeonRoom/Revisit `:1269/:1502` 置 true）；`main.ts` 的 `mapLoading`/`portalCooldownTicks` 只用于城镇切图（`:1793/1823/1827/1860/1958/2353`），与 1:48 无关。无其它需要清理的换房等待状态。

### 2.4 服务端来源核对（独立读 `src/main/resources/scripts-ch12`）
- `drops.js:1080`：`s.reply(P.C2S.GET_ITEM, writer().u8(0).u8(4))`（背包满回 4；注释「DNF.exe sub_423BC0 仅处理 case 4，旧 3 无响应」）→ **t92 GAP 表写 `{0,3}` 是旧注释**，t98 采用 4 正确（t98 报告 §2.1 已注明）。
- `drops.js:1047/1113`：GET_ITEM 成功 `{1}`；`grant` 先 `s.notify(0:39)`、再 `s.reply(1:46 {1})`（`:1103` 后 `:1113`），失败（背包满）：仅回 `{0,4}`、无 0:39、不 `delete d.drops[drop.obj]`（服务端保留地面掉落）→ 「失败→复位 pickedSent」语义成立。
- `drops.js:1139/1150`：DROP_ITEM 失败 `{0,0}`；`:1196` 成功 `{1,tab,u16,u32}`；`:1174-1193` 丢弃成功后 `sendToRun(DROP_ITEM, notice)` 为 0:40 通知（`decodeDropNotice` 解析 `u16 actor+i16 x+i16 y+u16 obj+…`）→ **0:40 是落地广播不是失败回包**，注册空回调静默正确。
- `dungeon.js:1627/1639-1640`：MOVE_MAP 失败 `{0,19}`；`:1650` 成功 `{1}`。`tower.js:351/358`：`d && d.dead ? 22 : 19`、`{0,19}`；`:370` 成功 `{1}` → 19/22 码与文案来源成立。
- 协议端：`a12Client.ts:1044-1047`（1:46）、`:1048-1051`（1:48）与 `protocol/dispatch.ts:758-764`（1:50）解析未改；`callbacks.ts` 签名匹配。

---

## 3. 独立验证（本人复跑，cwd=`web-client`）

| 项 | 结果 |
|---|---|
| `npx tsc --noEmit` | exit 0 |
| `tests-protocol/t98-feedback-text.test.ts` | **4/4**（两轮：04:31、04:41 当前字节均 4/4） |
| `tests/battle/t98-feedback-wiring.test.ts` | **6/6**（两轮均 6/6；t101 改 `main.ts` 后仍通过） |
| `tests-protocol/*.test.ts` | **65/65** |
| `tests/battle/*.test.ts` | **89/89** |
| `tests/physics/*.test.ts` / `tests/data-pvf/*.test.ts` | 47/47 / 152/152 |
| `tests/acceptance/*.test.ts` / `tests-protocol-ui/*.test.ts` | 41/41 / 32/32 |
| 主门禁 default | exit 0；`{blockers:0,warnings:0,infos:50,consumedSemantics:107,fallbacks:132,fallbackConsumed:40,codeMagic:913,commentMagic:424,ignoredHits:457}`；`coverage discovered 60 / scanned 14 / missing 46`（新 `errorText.ts` 在 missing；**与 `docs/verify/t98-gate.json` summary 逐字段一致**） |
| 主门禁 `--strict` | exit 0 |
| 行为门禁 default | exit 0；`{blockers:0,warnings:0,infos:0,models:4}` |
| 行为门禁 `--strict` / `--demo t48` | exit 0；`--demo t48` exit 2（R9 反例保持） |
| `run-acceptance --json %TEMP%\t98-review-acceptance.json` | **ACCEPTANCE FAILED: suites 16/17、tests 361/362、failed=1**；**唯一失败阶段** `基线 golden 夹具 (tests/baseline)`（dist-consistency：actual `assets/index-DUDTurfb.js` / `pvfWorker-OBoBbki6.js` vs expected `assets/index-CceF_ZJN.js` / `pvfWorker-CrRJIPu0.js`）；其余 16 阶段（tsc、acceptance、physics、data-pvf、protocol、protocol-ui、integration、wasm、d1、room02、CE、check-map、wiring、两门禁、vite build）全部 passed |
| 临时构建（`npx vite build --outDir %TEMP%\t98-review-build-* --emptyOutDir`，04:34） | exit 0；产物 `index-DSyU4qfj.js` 739,008 B（`5989ed68…`）/ `pvfWorker-OBoBbki6.js` 88,149 B / `index-CoKsg9pB.css` 5,040 B；**与 tracked dist 不同**（run-acceptance 04:40 阶段构建得 `index-DUDTurfb.js`，因 04:37 t101 又改了 `main.ts`/`pvfCatalog.ts`） |
| tracked dist | `index-CceF_ZJN.js` `20e40a6f…` 736,625 B 22:22:36、`index.html` `f63fda2b…` 5,057 B 22:22:36 —— **未覆盖**（两次核对） |

**测试真实性（读断言）**：
- `t98-feedback-text.test.ts`（4 项）：纯函数断言文案/错误码/null，`protocolFeedback` 三 kind 失败与成功决策；真实调用 `errorText.ts` 导出，非自证。
- `t98-feedback-wiring.test.ts`（6 项）：`makeEngine` 用**真实 `PvfDungeonEngine`** + stub `client.sendGetItem/sendMoveMap` 记录；`resetPickup` FIFO/精准复位/队空、`onItemPickedUpPacket` 移出队列与 `drops`、`protocolFeedback('get-item',false,4)`+`resetPickup()` 后 `pickedSent===false` 且随后 `onItemPickedUpPacket` 成功移除；`onMoveMapFailed` + `checkOpenDoorPortal`（stub `getRoomPathGatePlacements` 返回右门）验证：正常发送 1 次、失败后冷却 0 + `doorRetryBlocked=true`、仍门区 5 次调用不重发、离门区守卫解除、再进门再发（moveMap 2 次、冷却 60）；源码锚点断言 `main.ts` 4 个回调在 `bindProtocolCallbacks` 内、三处 `protocolFeedback(kind, ok, err)`、`showToast`/`resetPickup`/`onMoveMapFailed`、`notePickupRequest` 在 `sendGetItem` 之前、`doorRetryBlocked` 守卫、`a12Client`/`dispatch` 解析串保持。**无自证循环**；仅 `main.ts` 的执行级行为靠源码锚点+纯函数+引擎行为组合（见 §6 T98-L4，低）。

---

## 4. 对照 t92 GAP 与 t96 §5.2

| GAP / 要求 | t98 实现 | 判定 |
|---|---|---|
| GAP-UI-02：1:46/1:48/0:40 回调未注册 → 静默 | `main.ts` 注册 4 回调；1:46/1:48/1:50 失败 toast（中文+错误码）；成功静默；0:40 静默 | **已闭**（浏览器可见需先重建 dist，T98-F1） |
| GAP-PICK-02：1:46 `{0,4}` 背包满 → 提示 + 复位 `pickedSent`（t96 §5.3 P0） | `onGetItemResult(false,4)` → `背包已满，无法拾取（错误码 4）` + `resetPickup()`；`notePickupRequest` 三条发送路径全覆盖；0:39 成功移出队列 | **已闭** |
| GAP-PORTAL-04：1:48 `{0,19/22}` 换房失败 → 提示（t96 §5.3 P0） | `onMoveMapResult` 失败 → toast + `onMoveMapFailed()`（冷却清零 + 门区不重发守卫；离开门区解除） | **已闭**（守卫为工程防刷屏设计，非 PC 实证，报告 §5.5 已注明可单点调整） |
| GAP-PICK-03（1:46 时机，PC 先动画后发？） | 未改：点击即 `sendGetItem`；t98 未涉及 | 不在本任务，保持待证 |
| GAP-PICK-04/05（自动拾取半径、掉落位置） | 未改 | 不在本任务 |
| 0:40 地面掉落展示 | `onDropItem: () => {}` 静默；提案「属后续 GAP-PICK」 | 如实未修，不臆断 |
| PC 文案/样式（t96 §5.3：`etc/etc.chn.str` `game_server_msg_133`「物品栏空间不足！」） | 当前为中文回退文案+错误码；`errorText.ts` 注释与报告 §5.1 注明「PC 本地文案/样式未实证，待 t96/t97 替换」 | **口径正确**，未写成 PC 事实 |

---

## 5. Findings

### T98-F1（medium，流程必办项，非 t98 代码缺陷）—— tracked dist 过期，t98 接线在浏览器不可见
- 证据：tracked `dist/assets/index-CceF_ZJN.js` `20e40a6f…` 736,625 B 22:22:36（未变）；当前源码（含 t98 `main.ts` + 并行 t99/t101）临时构建产物为 `index-DUDTurfb.js`（run-acceptance 04:40）与 `index-DSyU4qfj.js`（04:34）；`run-acceptance` 16/17、361/362，唯一失败即 baseline dist-consistency。t98 报告已如实声明「未改 tracked dist」。
- 影响：`errorText.ts`/`main.ts` 回调注册不在旧 bundle 中 → 在 captain 重建 `dist` 之前，浏览器对 1:46/1:48/1:50 失败仍静默、`pickedSent` 仍不复位、换房失败仍无提示。**t98 的修复要生效必须重建 dist。**
- **requiredFix**：captain 在所有并行任务（t99/t100/t101/t102）合并落盘后统一 `vite build` 重建 `web-client/dist/`，复跑 `tests/baseline`（14/14）与 `run-acceptance`（预期 17/17、362/362），并做一次浏览器 e2e（背包满拾取→toast+可再拾；换房失败→toast+离开门区再进可重试）。重建字节须在报告/复审记录中绑定。

### T98-L1（low）—— `resetPickup()` 无参边界
- 文件：`web-client/src/dungeonEngine.ts:1630-1648`。队首 drop 存在但 `pickedSent` 已为 `false` 时直接 `return false` 并停止，队列中余下项不再处理。正常路径下队列项与 `pickedSent=true` 一一对应（`pickedSent` 阻止重复入队、换房清空队列），该状态基本不可达；仅手工 `resetPickup(objId)` 后再无参调用等异常序列可能出现。
- **建议（不阻断）**：`pickedSent` 已 false 时继续循环取下一项，或注释说明该边界。

### T98-L2（low）—— `dropItemResultText` 两分支同文案
- 文件：`web-client/src/protocol/errorText.ts:59-64`。`code===DROP_ITEM_ERR.REJECTED` 与 else 均返回 `丢弃失败（错误码 ${code}）`，`REJECTED` 分支冗余（语义上 0 与其它码无区分）。可保留，或为 0 增加说明（如「丢弃被拒绝」）并用测试覆盖。

### T98-L3（low）—— t92 GAP 表仍写 `{0,3}`，未同步为 `{0,4}`
- 文件：`docs/audit/full-parity-gap-2027-01-02.md:106`（GAP-PICK-02「背包满 `{0,3}`」）。t98 报告 §2.1 与 `errorText.ts:7-8` 已注明实际服务端 `drops.js:1080` 回 `{0,4}` 并以代码为准；t92 文档属他任务产物、t98 未越界改。建议 captain/test-engineer 在下一轮同步 t92 文档（避免后续复审再引旧值）。

### T98-L4（low）—— 报告行号已因并行改动漂移；`main.ts` 接线仅源码锚点覆盖
- t98 报告中的 `main.ts` L1555-1578 / L3444-3453、`dungeonEngine.ts` L5427-5444 在 04:37 t101 改 `main.ts` 后为 L1557-1578 / L3453 与 L5430-5445；测试用**字符串锚点**（非行号），当前仍 6/6 通过。建议报告/测试说明「行号随并行改动漂移，以锚点为准」。
- `main.ts` 的回调体本身只在源码字符串层校验（`onGetItemResult:` 在 `bindProtocolCallbacks` 内、`protocolFeedback('get-item', ok, err)` 等）；实际行为由纯函数测试 + 引擎行为测试组合覆盖，无「点击→1:46 失败→toast+复位」的执行级端到端（`main.ts` 依赖 DOM/WebGL 无法在 node 起跑，属合理限制）。浏览器 e2e 待 dist 重建后补（T98-F1）。

### T98-L5（low）—— 新模块不在主门禁扫描清单、错误码常量未进证据表
- `coverage` `missing` 45→46（`web-client/src/protocol/errorText.ts` 不在默认 14 文件；`main.ts` 同样不在）；`infos` 仍 50（`INFO-fallback-key-not-in-evidence` 只查 `combat.ts` 的 132 键）。t98 报告 §5.3 已如实列为遗留（「若 t85 后续纳管，还需把错误码表来源登记到证据表」）。门禁/证据表不动，不阻断。

---

## 6. 遗留（如实）

- **t98 报告已列**：PC 文案/样式待 t96/t97（`game_server_msg_133` 文本可作数据化文案）；0:40 地面掉落展示属后续 GAP-PICK；`errorText.ts` 不在扫描清单；t99/t100/t101 并行改动后需重跑 t98 测试（我已重跑 4/4、6/6 通过）；换房失败守卫为防刷屏设计、可单点调整；未在 `tests/acceptance` 新增用例（不改验收计数）。
- **本轮未做**：浏览器方向/提示端到端（按任务只做只读与测试，未重跑浏览器；且 dist 未重建，t98 在浏览器尚未生效）；未重跑整个 21 分钟完整验收以外的其它并行任务专项（t99/t101/t102 由其各自复审覆盖）。
- **观测**：`tests/baseline` 在 run-acceptance 中 361/362 唯一失败，属预期（tracked dist 未重建）；t98 报告本身未声称全量通过，仅报各单测与门禁结果，无过度声明。

---

## 7. 复现命令（cwd=`web-client`）

```powershell
npx tsc --noEmit
node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test tests-protocol/t98-feedback-text.test.ts   # 4/4
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t98-feedback-wiring.test.ts   # 6/6
node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test tests-protocol/*.test.ts                   # 65/65
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts                     # 89/89
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/*.test.ts                    # 47/47
node --experimental-transform-types --test tests/data-pvf/*.test.ts                                                                # 152/152
node --experimental-transform-types --import ./tests/acceptance/ts-resolve-hook.mjs --test tests/acceptance/*.test.ts               # 41/41
node --experimental-transform-types --import ./tests-protocol-ui/ts-resolve-hook.mjs --test tests-protocol-ui/*.test.ts             # 32/32
node scripts/audit/scan-unverified-semantics.mjs --out $env:TEMP\t98-review-gate.json                                               # exit 0；0/0/50；coverage 60/14/46
node scripts/audit/scan-unverified-semantics.mjs --strict --out $env:TEMP\t98-review-gate-strict.json                               # exit 0
node scripts/audit/scan-behavior-drift.mjs --out $env:TEMP\t98-review-behavior.json --quiet                                         # exit 0；0/0/0/models 4
node scripts/audit/scan-behavior-drift.mjs --demo t48 --out $env:TEMP\t98-review-behavior-demo.json --quiet                         # exit 2（预期）
node scripts/acceptance/run-acceptance.mjs --json $env:TEMP\t98-review-acceptance.json                                              # 16/17、361/362；唯一失败 baseline dist-consistency（dist 未重建）
npx vite build --outDir $env:TEMP\t98-review-build-<id> --emptyOutDir                                                               # exit 0；产物 ≠ tracked dist（见 T98-F1）
```
