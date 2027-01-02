# t62 验证记录（t57 审计 P0 引擎侧：A-01 / B-06 / E-13）

- 任务：t62（attempt `86edae2c-11d3-4a24-926a-aa6720da95fa`，web-engineer-1）
- 依据：`docs/audit/unverified-semantics-misuse.md` 的 P0 项 A-01、B-06、E-13（引擎侧）；规范 `docs/design/unverified-semantics-policy.md`
- 写范围：`web-client/src/dungeonEngine.ts`、`web-client/src/main.ts`、`web-client/src/data/consumableEffect.ts`（新）、`web-client/tests/battle/t62-p0.test.ts`（新）、`docs/impl/battle-feel.md`、`docs/impl/line-a-physics.md`、本文档。**未改** `src/data-pvf/**`、`pvfCatalog/pvfFormat/pvfWorker/a12Client/input/protocol*`、`tests/acceptance/**`、`scripts/acceptance/**`、`docs/test/acceptance-matrix.md`、`src/main/java`、`game-files/ch12`。
- **tracked `dist/` 未重建**（按 captain 约定：临时 outDir 验证，统一重建由 captain 指定，避免与并行 t61 互相覆盖）。

## 1. 修复对照

| 项 | 修复 | 测试 |
|---|---|---|
| A-01（P0）Boss 判定/HP 同源 | `dungeonEngine.ts`: `const isBoss = sp.role === 3`（删除 `\|\| (room.x===bossX && room.y===bossY && i===room.monsters.length-1)` 自造兜底）；`computeMonsterMaxHp(..., isBoss ? 3 : sp.role, ...)`；`live.role = isBoss ? 4 : sp.role` | `T62-A01-BOSS-ROOM-LAST-NORMAL`、`T62-A01-ROLE3-BOSS`、`T62-A01-SOURCE` |
| B-06（P0）消耗品 ack 时序 | `dungeonEngine.ts` Digit1..6：只 `sendUseStackable(bSlot,0)`（+ 发送前预热 `catalog.loadStackable`），不再本地 `round(hpMax*0.35)`/`round(mpMax*0.35)`、不 `onModifyHpMp`、不预飘字；新增 `pushHealFloatText(healHp, healMp)`（仅 ack 成功后 main 调用）。`main.ts onStackableUsed`：`!ok` 只 toast+return（不改 HP/MP、不扣数量）；`ok` → `resolveStackableAck` 恢复并扣 1 个（count>1 减 1；=1 删格+删快捷栏），写 `this.hpCur/mpCur` + `pushHealFloatText` | `T62-B06-NO-PREHEAL`（真实 `stepDungeon` + `Digit1`）、`T62-B06-ACK-FAIL`、`T62-B06-ACK-SUCCESS-PVF`、`T62-B06-ACK-FALLBACK`、`T62-B06-E13-SOURCE` |
| E-13（P0）PVF stackable 数值 | 新 `src/data/consumableEffect.ts`（纯函数）：`consumableValuesFromPvf`（t61 `hpRecovery/mpRecovery` → `hpFlat/mpFlat`（`+`，含负值）、`hpRatePermille/mpRatePermille`（`%`×10）；`null` → null 未就绪、`{}` → 就绪无恢复字段）；`resolveConsumableRecover`（PVF 数值 → 恢复；`null/undefined` → 显式回退 `CONSUMABLE_FALLBACK_RATE=0.35` + 告警）；`resolveStackableAck`（ok/count 状态转移）；`describeStackableGates`（coolTimeMs/coolTimeGroup/minimumLevel/stackLimit/usablePeriod/usableJobs 诊断消费、不拦截）。**t68/BF-R4-01 补**：PVF 分支语义为 **provisional 假设**（不返工数值）——`%`（pctOfMax）/`+`（plusFlat）/忽略 `aux`（auxIgnored，真实 83 行≠1000）/`target=party` 按自身（partyTargetAsSelf，真实 3 行）现均产出 provisional 告警（含 `[t62]`/`provisional`/`t68/BF-R4-01`/`aux`/`target`/登记键；`Array.from(new Set())` 去重，`main.ts stackableWarned` 再按文案去重）；`warnings=[]` 的静默已消除；登记 `PROVISIONAL_FALLBACKS` 4 键：`ext:consumable.recovery.pctOfMax`、`ext:consumable.recovery.auxIgnored`、`ext:consumable.recovery.partyTargetAsSelf`、`ext:consumable.recovery.fallbackRate35`（0.35）。**BF-R4-04**：`main.ts` 成功 ack 写回改由纯函数 `resolveStackableWriteback`；`applied===true` 即写回（含纯负值/零恢复），飘字仅正向且实际变化。`main.ts resolveConsumableValues(itemId)` ← `catalog.peekStackable(itemId)`（t61 接口）；`onStackableUsed` 成功分支并入 gates 告警（`stackableWarned` 去重）；城镇右键发送前 `void catalog.loadStackable(cell.itemId)` | `T62-E13-PVF-VALUES`、`T62-E13-GATES`、`T62-B06-E13-SOURCE` |

## 2. 命令与结果（cwd = `web-client`）

| 命令 | 结果 |
|---|---|
| `npx tsc --noEmit` | exit 0 |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t62-p0.test.ts` | **10/10 pass** |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts` | **37/37**（battle-feel 13 + battle-behavior 8 + t55-monster 6 + t62-p0 10） |
| `node --test tests/data-pvf/*.test.ts`（含 t61 并行改动） | **94/94** |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/physics.test.ts tests/physics/wasm-crosscheck.test.ts` | 33/33 |
| `node --experimental-transform-types --import ./tests-integration/ts-resolve-hook.mjs --test tests-integration/*.test.ts` | 11/11 |
| `node --experimental-transform-types --import ./tests/acceptance/ts-resolve-hook.mjs --test tests/acceptance/*.test.ts` | 41/41 |
| `npm run test:wasm` | 5 files / 1140 frames / 0 diff |
| `npm run build -- --outDir %TEMP%\t62-dist-check --emptyOutDir` | exit 0；临时产物 `index-BEPw5WwE.js` 686,193 B（sha256 `579bce052937f0e702102dc1a4b0f61ca8683f7b18ec77d64e9f5824f9a26eb0`）、CSS 5,040 B、pvfWorker 87,347 B（见 §3 说明：t61 并行改 src 中，产物名会随其最终字节变化） |
| `node scripts/acceptance/combat-experience-status.mjs` | exit 0；tests `60/60` ok |
| `node scripts/acceptance/wiring-audit.mjs` | exit 0；`wired=53/53 legacyCleared=13/13 pendingStillOpen=10/10` |
| `node scripts/audit/scan-unverified-semantics.mjs`（t58 门禁，只读） | exit 0（无 t62 新增 findings；`0.35` 命中仅 monsterAi 既有行） |
| `node scripts/acceptance/run-acceptance.mjs` | **14/15 suites、285/286 tests、failed=1**：唯一 FAIL = `tests/baseline (13/14)` 的 `dist 与当前 src 重建产物等价` —— tracked `dist/` 未重建（按 captain 约定），源码已改（t62 + t61 并行）。其余 14 套件全 PASS（tsc/acceptance 41/physics 33/data-pvf 94/protocol 61/protocol-ui 32/integration 11/wasm/d1-status/room02-status/combat-experience-status/check-map/wiring-audit/vite 临时 build） |

## 3. 最终字节与哈希（2027-01-01，t62 改动）

| 文件 | 字节 | 时间 | sha256（小写） |
|---|---|---|---|
| `web-client/src/dungeonEngine.ts` | 258,407 | 15:33:23 | `700249c26f2fd158b0e6589905a9a8db1115a4dbe3f5f7d1e93228bed1e9fb8c` |
| `web-client/src/main.ts` | 245,468 | 15:33:11 | `a9f60a411d2e1be8b7ac5b7a0496785b36d08c7a2db66461fbb52ecb693c3ef0` |
| `web-client/src/data/consumableEffect.ts`（新） | 10,633 | 15:33:55 | `289009c2ece64f7418b15994f5f484c28a81899a78c61e9b2aaef4e124f093ef` |
| `web-client/tests/battle/t62-p0.test.ts`（新） | 19,427 | 15:33:46 | `e82af174428b1ed70c32c7dbfdef16569397f3ebe2f3a94156795520644152a1` |
| `docs/impl/battle-feel.md` | 59,209 | 15:34:51 | `e03e190d1977d45010e4f55ef9ab6aebef4acb6782a2ef4f4987854d8e73256d` |
| `docs/impl/line-a-physics.md` | 67,743 | 15:34:51 | `1933d46a896841763698da5b1e854fb49b18a1e56d0f6fbab14718e112db8cf8` |

- 两个源文件保持 CRLF（`dungeonEngine.ts`、`main.ts`）；新文件 `consumableEffect.ts`、`t62-p0.test.ts`、本文档为 LF。
- **tracked `dist/` 未改**（仍为 t55 的 `index-BEa1REvK.js` 675,905 B / `index-CoKsg9pB.css` / `pvfWorker-MReVFexR.js`）；临时 outDir `%TEMP%\t62-dist-check` 构建 exit 0。统一重建由 captain 指定后进行（重建后须复跑 `tests/baseline` 14/14 与 `run-acceptance` 15/15）。

## 4. 未完成 / 边界（如实）

- **tracked dist 未重建** → `tests/baseline/dist-consistency` 当前失败（13/14）、`run-acceptance` 14/15（285/286）。非 t62 代码缺陷：是「dist 晚于 src」的构建顺序问题；按 captain 约定未自行覆盖 tracked dist。
- **t61 仍 in_progress**：E-13 已按 t61 已落盘接口（`catalog.peekStackable/loadStackable`、`ParsedStackable.hpRecovery/mpRecovery` `{op:'+'|'%', value}`）接线，tsc 0、t62 测试 10/10、data-pvf 94/94；若 t61 最终改字段名/结构需同步 `consumableValuesFromPvf`/`resolveConsumableValues`。
- **冷却/限制仅诊断、不拦截**：`coolTimeMs/coolTimeGroup/minimumLevel/stackLimit/usablePeriod/usableJobs` 语义未实证（t61 数据侧注明），A12 stackable 无地图限制字段；城镇/副本可用性与冷却以服务端 1:47 权威（失败 ack → toast），未实证语义不得用于限制玩法（t58 门禁）。
- 城镇消耗品成功 ack 后同样应用 HP/MP 恢复（服务端成功即权威），但城镇无引擎飘字/动画。
- `resolveStackableAck`：成功但本地 `bagItems` 无该 slot → 调用方 `return`（不应用）；`count<=0` → `applied=false`（不扣、不恢复）。
- 未改 `tests/acceptance` 断言（41/41 通过）；`tests/battle` 新增 t62 10 项（只增）；`tests/data-pvf` 未改（t61 负责）。

## 5. t61 完成后复跑（2027-01-01 15:45 之后；§2/§3 为 t61 in_progress 时的历史记录）

t61（web-engineer-2）已 completed。t61 最终接口与 t62 接线一致（`catalog.peekStackable/loadStackable`、`ParsedStackable.hpRecovery/mpRecovery {op:'+'|'%', value, aux, target, raw}`、`coolTimeMs/coolTimeGroup/cooltimeMaintenance/effectMaintenance/stackLimit/minimumLevel/usablePeriod/usableJobs/activeStatusRecovery/...`；读失败/notFound 返回 null 不 reject、`dataDiagnostics` 记 `stackable.notFound/stackable.readFailed`；A12 stackable 无地图限制字段）。t62 源文件字节未变（§3 哈希复核一致）。

| 命令（cwd = `web-client`） | 结果 |
|---|---|
| `npx tsc --noEmit` | exit 0 |
| `tests/battle/t62-p0.test.ts` | **10/10** |
| `tests/battle/*` | **37/37** |
| `tests/data-pvf/*`（t61 最终，含其新增） | **107/107** |
| `node scripts/acceptance/run-acceptance.mjs` | **exit 0：ACCEPTANCE PASSED — suites 15/15、tests 299/299、failed=0、skipped=0**（tsc 0、acceptance 41/41、physics 33/33、data-pvf 107/107、protocol 61/61、protocol-ui 32/32、integration 11/11、**baseline 14/14**、wasm、d1-status、room02-status、combat-experience-status、check-map、wiring-audit、vite build 全 PASS） |

- **dist 已统一重建**（非 t62 执行）：`web-client/dist/assets/index-_b_dgPY4.js` 686,273 B 15:45:54 sha256 `7394f20515aee7de5fc22163d25c96035624c99b49887571aee8f4812461bfd1`；`index.html` 引用它；`index-CoKsg9pB.css` 5,040 B `22f00de222a73bdf822f1432f4a8076f3c077e03c616518b8bc723a58c643ce8`；`pvfWorker-MReVFexR.js` 87,347 B `4fd8c382bfc44b10bebc08a7571b639b8d5eb807d904188038e1d13e6e4e8cad`。`tests/baseline` 由 13/14 恢复 **14/14**（dist-consistency 通过）。
- 因此 §4 的「tracked dist 未重建 → baseline 13/14、run-acceptance 14/15」**已随统一重建关闭**；当前全量验收 15/15、299/299。
- **遗留（不在 t62 写范围，未改）**：`web-client/scripts/verify-integration/battle-feel-probe.ts` 实跑 **49/50**，唯一失败项 B6 为 t61 A-04 后的过期断言（旧：`.atk hit info 首正数 90 / atk.hitInfo.unconfirmed`；新语义：atk hit info 仅诊断、reach 走 profile/回退 72/180）。需由该文件归属方/后续任务按 A-04 更新（t61 通知亦指出，t62 范围不含 `scripts/verify-integration/**`）。
- `dungeonEngine.monsterReachInput` 仍按 t61 说明保留 `atkHitInfoValues` 入参（现在仅触发诊断告警、不影响 reach；未改）。
