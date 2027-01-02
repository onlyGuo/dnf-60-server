# t98（P0 修复）：协议失败回包接线与提示（1:46 背包满 / 1:48 换房失败 / 丢物失败）+ 拾取状态复位 —— 2027-01-02

任务：t98（web-engineer-2，attempt 95b10faf-8a96-4019-97b4-b22fe25ef1c9），依据 `docs/audit/full-parity-gap-2027-01-02.md`（t92：GAP-UI-02 / GAP-PICK-02 / GAP-PORTAL-04）与 `docs/reverse/pickup-portal-hint-assets.md`（t96 §5.2）。

**改动范围**：`web-client/src/protocol/errorText.ts`（新）、`web-client/src/main.ts`（注册 4 回调 + 点击拾取登记在途请求）、`web-client/src/dungeonEngine.ts`（在途拾取队列/复位/换房失败守卫）、`web-client/tests-protocol/t98-feedback-text.test.ts`（新）、`web-client/tests/battle/t98-feedback-wiring.test.ts`（新）、本报告与 `docs/verify/t98-*` 证据。**未改**：a12Client.ts、dispatch.ts、callbacks.ts、protocol-ui、scripts/audit、scripts/acceptance、tests/acceptance、Java、game-files、tracked `dist`；未重建/覆盖 dist。

---

## 1. 现状（读码复核）

- `a12Client.ts:1044-1047`：1:46 GET_ITEM 回包 `cb.onGetItemResult?.(ok, ok ? 0 : r.u8())`（成功 `{1}`；失败 `{0, error}`）。
- `a12Client.ts:1048-1051`：1:48 MOVE_MAP 回包 `cb.onMoveMapResult?.(ok, ok ? 0 : r.u8())`；发送端 `sendMoveMap`（a12Client.ts:760-763）`markRpcPending(48, 160)`，回包到达时 `a12Client.dispatch`（L810 `clearRpcPending(id)`）对任意 1:x 回包（含失败）清理 pending。
- `protocol/dispatch.ts:757-764`：1:50 DROP_ITEM `{0,err}` 或 `{1, tab, slot, count}` → `cb.onDropItemResult`。
- `protocol/dispatch.ts:193`：0:40 → `decodeDropNotice` → `cb.onDropItem`（**非失败回包**：`drops.js:1174-1193` 丢弃成功后广播「副本内丢弃落地」，u16 actor + 坐标 + obj + 物品字段）。
- 修复前 `main.ts` 未注册 `onGetItemResult`/`onMoveMapResult`/`onDropItemResult`/`onDropItem`（全仓 0 命中）→ 背包满拾取、换房失败、丢物失败全部静默；`pickedSent` 在发送时置 true，失败后不复位 → 该掉落物永久不可再拾（服务端失败保留地面掉落）。

## 2. 改动

### 2.1 新纯函数模块 `web-client/src/protocol/errorText.ts`（6,208B；无 DOM 依赖）

- 错误码常量（带服务端来源注释；后续 t96/t97 可替换为 PC/PVF 文案）：
  - `GET_ITEM_ERR.BAG_FULL = 4` —— `scripts-ch12/lib/drops.js:1078-1084` `s.reply(P.C2S.GET_ITEM, writer().u8(0).u8(4))`（注释：DNF.exe sub_423BC0 仅处理 case 4「背包已满提示」，旧 3 无响应；失败保留地面掉落）。**注**：t92 GAP 表写 `{0,3}` 是旧注释，实际服务端代码回 4，以代码为准。
  - `MOVE_MAP_ERR.NOT_ADJACENT = 19` —— `scripts-ch12/lib/dungeon.js:1626-1641`（不在副本/不相邻或不存在 → `{0,19}`）；`MOVE_MAP_ERR.TOWER_REJECTED = 22` —— `scripts-ch12/lib/tower.js:351` `d && d.dead ? 22 : 19`（a12Client.ts:1049 注释称「禁用」）。
  - `DROP_ITEM_ERR.REJECTED = 0` —— `scripts-ch12/lib/drops.js:1139/1150`（载荷不足 / 物品行不存在 / slot<3 / 锁定 → `{0,0}`）；`1_50_DROP_ITEM.js` @desc 载荷不足/不可丢回 `{0,0}`。
- 文案纯函数（成功一律返回 null）：
  - `getItemResultText(ok, error)`：`背包已满，无法拾取（错误码 4）`；其它 → `拾取失败（错误码 N）`。
  - `moveMapResultText(ok, error)`：19 → `无法换房：目标房间不存在或不相邻（错误码 19）`；22 → `无法换房：当前状态不可换房（错误码 22）`；其它 → `换房失败（错误码 N）`。
  - `dropItemResultText(ok, error)`：`丢弃失败（错误码 N）`。
- `protocolFeedback(kind: 'get-item'|'move-map'|'drop-item', ok, error)` → `{ toast: string|null, resetPickup: boolean, clearMoveMapWait: boolean }`（纯决策，便于单测；成功 `{toast:null,...false}`）；`PROTOCOL_FAIL_TOAST_TICKS = 160`（≈2.7s，沿用 showToast 既有量级）。

### 2.2 `main.ts` 接线

- L69 import `{ PROTOCOL_FAIL_TOAST_TICKS, protocolFeedback } from './protocol/errorText'`。
- `bindProtocolCallbacks` 的 `this.client.callbacks` 对象内新增（L1555-1578，紧跟 `onItemPickedUp`）：
  - `onGetItemResult: (ok, err)` → `protocolFeedback('get-item', ok, err)`；`if (fb.toast) this.showToast(fb.toast, PROTOCOL_FAIL_TOAST_TICKS)`；`if (fb.resetPickup) this.dungeon.resetPickup()`。成功静默（0:39 已有浮字）。
  - `onMoveMapResult: (ok, err)` → `protocolFeedback('move-map', ok, err)`；toast；`if (fb.clearMoveMapWait) this.dungeon.onMoveMapFailed()`。成功忽略（0:29 onDungeonRoom 处理）。
  - `onDropItemResult: (ok, err)` → `protocolFeedback('drop-item', ok, err)`；仅 toast。成功不额外提示。
  - `onDropItem: () => {}` —— 0:40 是丢弃成功后的「落地」广播（非失败回包，协议见 `notify.ts:825-840` decodeDropNotice + `drops.js:1174-1193`），不弹提示；地面掉落物本地展示属 GAP-PICK 后续，不臆断。
- 点击拾取路径 `dg:pickup:`（L3445-3453）：`drop.pickedSent = true` 之后、`this.client.sendGetItem(...)` 之前新增 `this.dungeon.notePickupRequest(drop.objId)`（覆盖点击拾取路径）。

### 2.3 `dungeonEngine.ts` 拾取状态复位与换房失败守卫

- **在途队列**：`private pendingPickupObjIds: number[] = []`（L933-937）。三条发送路径都先登记再发送（FIFO；1:46 回包只带 `{ok, error}` 不带 objId）：
  - 点击拾取：`main.ts:3450` `notePickupRequest(drop.objId)`（见 2.2）；
  - 金币 44px 自动拾取：`dungeonEngine.ts:1847-1849` `this.notePickupRequest(d.objId)` + `sendGetItem`；
  - X 键 54px 拾取：`dungeonEngine.ts:2015-2017` `this.notePickupRequest(nearDrop.objId)` + `sendGetItem`。
- `notePickupRequest(objId)`（L1617-1619）：入队。
- `onItemPickedUpPacket(objId, ...)`（L1581-1588）：0:39 成功（服务端入包成功才发）→ 按 objId 从队列移除（失败回包不会发 0:39）。drop 从 drops 移除逻辑不变。
- `resetPickup(objId?)`（L1626-1646）：1:46 失败回包 → 取队列（无参 FIFO 队首；传 objId 则精准移除并复位该对象）→ 对应 `drop.pickedSent = false`（服务端失败保留地面掉落 → 可再次点击 / X 键 / 自动拾取）；若队首对应 drop 已不在 drops（已拾取/换房清空）则跳过继续；返回是否实际复位。
- **换房失败状态清理** `onMoveMapFailed(): void`（L1653-1660）：`checkOpenDoorPortal` 发送前设 `roomDoorCooldownTicks = 60`；失败时 `roomDoorCooldownTicks = 0` 并置 `doorRetryBlocked = true`（L875-877 字段）；`checkOpenDoorPortal`（L5427-5444）中：玩家仍在门触发区且 `doorRetryBlocked` → 不重发（否则每 tick 重发 1:48 并每 tick 弹 toast 刷屏）；一旦不在任何门触发区 → `doorRetryBlocked = false`（离开再进即可重试）。`onDungeonRoom`/`onDungeonRoomRevisit` 进入新房间时也复位（L1271/L1504）。
  - **核对既有等待状态**：`a12Client.dispatch`（L810）在收到任意 1:x 回包（含 1:48 失败）时 `clearRpcPending(id)`，48 的 pendingRpcs 与 spinner 等待已自动清理；`roomLoading` 只在成功 0:29（onDungeonRoom/Revisit）置位，失败不会进入该路径；`main.ts` 的 `mapLoading`/`portalCooldownTicks` 属城镇切图 `triggerAreaPortal`，与 1:48 无关。因此无其它 pending 字段需清理。
- drops 清空/换房间时同时 `pendingPickupObjIds = []`（L1136、L1273、L1512）。

### 2.4 错误码表

| 回包 | 错误码 | 含义 | 来源（服务端脚本） | 提示文案 | 状态动作 |
|---|---|---|---|---|---|
| 1:46 GET_ITEM | 4 | 背包已满（保留地面掉落） | `lib/drops.js:1078-1084` | `背包已满，无法拾取（错误码 4）` | toast + `resetPickup()` 复位 pickedSent |
| 1:46 | 其它 | 未分类拾取失败 | a12Client.ts:1044-1047 透传 | `拾取失败（错误码 N）` | toast + 复位 |
| 1:46 | ok=1 | 成功 | `drops.js:1113` | 无（0:39 已有浮字） | 无（0:39 移出队列/掉落） |
| 1:48 MOVE_MAP | 19 | 目标房间不相邻/不存在 | `lib/dungeon.js:1626-1641` | `无法换房：目标房间不存在或不相邻（错误码 19）` | toast + `onMoveMapFailed()`（清冷却、置门区守卫） |
| 1:48 | 22 | 塔内换层被拒（d.dead） | `lib/tower.js:351`（a12Client 注释称禁用） | `无法换房：当前状态不可换房（错误码 22）` | 同上 |
| 1:48 | 其它 | 未分类换房失败 | a12Client.ts:1048-1051 透传 | `换房失败（错误码 N）` | 同上 |
| 1:48 | ok=1 | 成功 | `dungeon.js:1650` | 无 | 无（0:29 进入房间） |
| 1:50 DROP_ITEM | 0 | 载荷不足/不可丢/锁定 | `lib/drops.js:1139/1150`、`1_50_DROP_ITEM.js` | `丢弃失败（错误码 0）` | toast |
| 1:50 | 其它 | 未分类丢物失败 | dispatch.ts:759 | `丢弃失败（错误码 N）` | toast |
| 1:50 | ok=1 | 成功 | `drops.js:1196` | 无 | 无 |
| 0:40 DROP_ITEM（通知） | — | 丢弃落地广播（非失败） | `drops.js:1174-1193` | 无（静默注册） | 无（地面掉落展示属后续） |

## 3. 测试

- 新增 `web-client/tests-protocol/t98-feedback-text.test.ts`（**4 项**）：1:46 错误码 4 → 「背包已满，无法拾取（错误码 4）」；其它码含「拾取失败+错误码」；成功 null；NaN 错误码归一 0。1:48 19/22/其它文案；1:50 0/其它文案；`protocolFeedback` 三类失败/成功决策（失败提示 + 对应状态动作；成功一律 `{toast:null, resetPickup:false, clearMoveMapWait:false}`）。
- 新增 `web-client/tests/battle/t98-feedback-wiring.test.ts`（**6 项**）：
  1. 引擎 `resetPickup` FIFO / 精准 `resetPickup(objId)` / 队空返回 false；
  2. `onItemPickedUpPacket`（0:39 成功）移出队列与地面掉落，之后失败不误伤其它请求；dropped 对象已移除时跳过；
  3. 模拟 main.ts `onGetItemResult(false,4)`：提示「背包已满，无法拾取（错误码 4）」+ `resetPickup()` 后 `drop.pickedSent===false`（可再拾）；成功静默不复位；
  4. `onMoveMapFailed()`：`roomDoorCooldownTicks` 60→0、`doorRetryBlocked=true`；仍站门区重复 `checkOpenDoorPortal()` 不再发送；离开门区→守卫解除；重新进入门区→再次 `sendMoveMap` 且冷却 60；
  5. 源码锚点：`main.ts` `bindProtocolCallbacks` 内注册 `onGetItemResult:`/`onMoveMapResult:`/`onDropItemResult:`/`onDropItem:` 且调用 `protocolFeedback('get-item'|'move-map'|'drop-item')`、`showToast`、`dungeon.resetPickup()`、`dungeon.onMoveMapFailed()`；点击拾取 `notePickupRequest` 在 `sendGetItem` 之前；`dungeonEngine.ts` 金币自动/X 键两处 `notePickupRequest` 在 `sendGetItem` 之前；`doorRetryBlocked` 守卫；a12Client 1:46/1:48 与 dispatch 1:50 解析保持；
  6. 1:48 失败（19/22）文案含错误码且不触发拾取复位；1:50 失败不触发任何复位；成功路径静默。
- 运行计数（cwd=`web-client`，04:20–04:35 快照）：
  - `npx tsc --noEmit` → **0**
  - `tests-protocol`：**65/65**（原 61 + t98 4）
  - `tests-protocol-ui`：**32/32**
  - `tests/battle`：**89/89**（含 t98 6 项；并行任务改动下的快照）
  - `tests/physics`：**47/47**
  - `tests/data-pvf`：**152/152**
  - `tests/acceptance`：**41/41**
  - 临时 outDir `npm run build -- --outDir %TEMP%\t98-dist-out --emptyOutDir` → **exit 0**（1.29s；临时目录已删；未覆盖 tracked `dist`，`dist/index.html` mtime 01-01 22:22 未变）

## 4. 防复发门禁（默认 / --strict）

| 门禁 | 结果 |
|---|---|
| `scan-unverified-semantics.mjs --out %TEMP%\t98-gate.json --quiet` | **exit 0**；`{blockers:0,warnings:0,infos:50,consumedSemantics:107,fallbacks:132,fallbackConsumed:40,codeMagic:913,commentMagic:424,ignoredHits:457}` |
| 同上 `--strict --quiet` | **exit 0** |
| 覆盖率 | `discovered=60, scanned=14, missing=46`（较之前 59/14/45 多出 `web-client/src/protocol/errorText.ts`，被列入「未纳入扫描清单」；`main.ts` 同样不在 14 文件清单。新模块未产生任何 INFO/blocker/warning：`t98-related infos=0`） |
| `scan-behavior-drift.mjs --out %TEMP%\t98-drift.json --quiet` | **exit 0**；`{blockers:0,warnings:0,infos:0,models:4}` |
| 同上 `--strict --quiet` | **exit 0** |
| 同上 `--demo t48 --quiet` | **exit 2**（R9 反例回归保持） |

- 新错误码常量放在 `errorText.ts` 的枚举表对象（`GET_ITEM_ERR.BAG_FULL=4`、`MOVE_MAP_ERR.*=19/22`、`DROP_ITEM_ERR.REJECTED=0`）中并标注服务端来源；`main.ts`/`dungeonEngine.ts` 不出现裸错误码数字（`main.ts` 本就不在扫描清单，`dungeonEngine.ts` 不在 `MAGIC_NUMBERS` 命中上新增：codeMagic 913/commentMagic 424 与并行任务快照一致、无新增 blocker/warning）。
- 证据：`docs/verify/t98-gate.json`、`docs/verify/t98-behavior-drift.json`。

## 5. 遗留 / 待后续

1. **PC 原版文案/样式待 t96/t97**：当前为中文回退文案 + 错误码（t96 §5.2：PVF 本地资源 `etc/etc.chn.str` `game_server_msg_133`「物品栏空间不足！」可作后续数据驱动文案；服务端脚本未直接下发文本）。`errorText.ts` 已集中映射，后续只改文案表/样式（showToast → PC 提示框）即可。
2. **0:40 丢弃落地通知**：已注册为静默（`onDropItem: () => {}`），语义为丢弃成功后广播地面掉落出现（`drops.js:1174-1193`），不是失败提示；地面掉落物在本地生成/显示属 GAP-PICK 后续（本任务不臆断、不改）。
3. **`errorText.ts` 不在主门禁 14 文件扫描清单**：只使 `coverage.missing` 45→46；若 t85 后续纳管，还需把错误码表来源登记到证据表（t86/reverse-ai 负责）。
4. **t99/t100 并行**：`main.ts`/`dungeonEngine.ts` 可能被并行任务继续改动；本报告的源码锚点（`t98-feedback-wiring.test.ts`）可防回退，合并后请重跑 `tests/battle/t98-feedback-wiring.test.ts` 与 `tests-protocol/t98-feedback-text.test.ts`。
5. **换房失败守卫**：`doorRetryBlocked` 为本次新增的防抖守卫（失败后须离开门区再重试）；若后续有 PC 实证的换房失败表现（如保持弹出提示/自动回位），可在 `onMoveMapFailed()` 单点调整。
6. `tests/acceptance` 未新增用例（遵循不改验收套件计数的约定；相关测试在 `tests-protocol` 与 `tests/battle`）。
