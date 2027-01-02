# t68 验证记录（t63 复审 BF-R4-01 / 04 / 05 / 06 最小修复）

- 任务：t68（attempt `aecf0a02-e411-4c94-9cd5-1adf9ad4330b`，web-engineer-1）；依据：`docs/review/battle-feel/round-4.md`（verdict=needs_revision）
- 范围：`web-client/src/data/consumableEffect.ts`、`web-client/src/main.ts`、`web-client/src/data-pvf/combat.ts`（仅 `PROVISIONAL_FALLBACKS` 追加 4 键 + 1 键 note）、`web-client/src/data-pvf/monsterAi.ts`（仅 BF-R4-05 清理）、`web-client/tests/battle/t62-p0.test.ts`、`web-client/tests/data-pvf/t61P0Data.test.ts`（仅该死字面量断言）、`docs/impl/battle-feel.md`、`docs/verify/line-a/t62-p0-fixes.md`、本文件。
- **未改**：`dungeonEngine.ts`、`tests/acceptance/**`、`scripts/acceptance/**`、`docs/test/acceptance-matrix.md`、`pvfFormat/pvfWorker/a12Client/input`、`src/main/java`、`game-files/ch12`、`web-client/dist/**`。

## 1. 修复对照

| finding | 修复 | 断言 |
|---|---|---|
| **BF-R4-01**（high，阻断）E-13 引擎侧 provisional 语义静默 | `consumableEffect.ts`：`ConsumableEffectValues` 增诊断位 `pctOfMax/plusFlat/auxIgnored/partyTargetAsSelf`；`consumableValuesFromPvf` 从 `hpRecovery/mpRecovery` 的 `op/aux/target` 置位（`aux≠1000` 记入 auxIgnored、`target=party` 置 partyTargetAsSelf、`%`→pctOfMax、`+`→plusFlat）；`resolveConsumableRecover` 在 `source='pvf'` 时不再 `warnings=[]`：四类假设各产一条含 `[t62]`/`provisional`/`t68/BF-R4-01`/`aux`/`target`/登记键的告警并 `Array.from(new Set())` 去重；触发按「诊断位 ∪ 数值本身」判定（即使只传数值也告警）；`main.ts` 的 `stackableWarned` 按文案去重输出。**行为数值不变**（公式不返工） | `T68-BF-R4-01-AUX-PARTY`、`T62-B06-ACK-SUCCESS-PVF`（更新：warnings 2 条）、`T62-E13-PVF-VALUES`（更新） |
| **BF-R4-02 本任务部分**：0.35 入回退表 | `combat.ts PROVISIONAL_FALLBACKS` 追加（仅追加）`ext:consumable.recovery.pctOfMax`、`ext:consumable.recovery.auxIgnored`、`ext:consumable.recovery.partyTargetAsSelf`、`ext:consumable.recovery.fallbackRate35`（0.35）；回退告警注明登记键 | `T68-BF-R4-01-REGISTRY`（4 键 source/note 非空 + fallbackRate35==CONSUMABLE_FALLBACK_RATE==0.35） |
| **BF-R4-04**（low）写回门控 | `consumableEffect.ts` 新增纯函数 `resolveStackableWriteback({applied,hpCur,mpCur,hpMax,mpMax,resHpCur,resMpCur})`：`applied===true` 即写回（clamp），`changed`/`floatHp`/`floatMp`（飘字仅正向且实际变化）；`main.ts onStackableUsed` 删 `if (res.healHp > 0 || res.healMp > 0)` 门控，改 `if (wb.changed) { this.hpCur = wb.hpCur; this.mpCur = wb.mpCur }` + `if (wb.floatHp > 0 || wb.floatMp > 0) pushHealFloatText(wb.floatHp, wb.floatMp)` | `T68-BF-R4-04-WRITEBACK`（仅 `mpFlat=-1100` → MP 扣减被写回、无飘字；失败不写回；满血前只飘实际增量；零恢复 changed=false）；`T62-B06-E13-SOURCE`（更新：旧门控已删、wb 写回） |
| **BF-R4-05**（low）A-04 残留死物 | `monsterAi.ts`：`ResolvedReach.source` 联合移除 `'atk.hitInfo.diagnostic-only'`（死成员）；`atkHitInfoReachCandidate` **保留导出**（`t48CombatData`/`t61P0Data` 仍引用，不在 t68 写范围）并注 `@deprecated 仅诊断兼容；禁止用于 reach`；`combat.ts` 的 `atk.hitInfo.unconfirmed` 键**保留**（`combatMonster.test` RB-06 锚点）note 改「仅诊断兼容占位…不进任何数值计算或 behavior（t68/BF-R4-05）」。**A-04 语义不变**（hit info 仅诊断告警；reach=ani→profile→72/180） | `T68-BF-R4-05-CLEANUP`（死成员已移除、仅诊断兼容标注、hitInfo [90,30]/[200,1]/[-1,-1] reach 仍 72 fallback 且告警含「忽略 hit info」）；`t61P0Data.test.ts:208-209` 同步（`diagnostic-only` 断言改为 `false` + `仅诊断兼容`） |
| **BF-R4-06**（low）文档计数与 provisional 标注 | `battle-feel.md:277`「约 14 处 applyHitboxDamage」→「**15 处**」（实测 `this.applyHitboxDamage(` 计数 15；t68/BF-R4-06）；§14.3 补 t68 说明（`%`/`+`/aux/target 为 provisional 假设、告警、4 登记键、**E-13 仍 provisional 非语义正确**；BF-R4-04 写回）；`t62-p0-fixes.md` E-13 行补同口径 | 文档同步；`T62-*-SOURCE` 源码断言 |

## 2. 命令与结果（cwd = `web-client`，快照 2027-01-01 16:31–16:33）

| 命令 | 结果 |
|---|---|
| `npx tsc --noEmit` | exit 0 |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t62-p0.test.ts` | **14/14**（原 10 项更新后全过 + t68 新增 4 项） |
| `tests/battle/*` | **41/41**（battle-feel 13 + battle-behavior 8 + t55-monster 6 + t62-p0 14） |
| `node --experimental-transform-types --test tests/data-pvf/*.test.ts` | **107/107**（含 t61P0Data 更新断言） |
| `tests/physics` | 33/33 |
| `tests-integration` | 11/11 |
| `tests/acceptance` | 41/41（未改断言） |
| `npm run test:wasm` | 5 files / 1140 frames / 0 diff |
| `npm run build -- --outDir %TEMP%\t68-dist-check --emptyOutDir` | exit 0；临时 `index-geExnPja.js` 689,756 B sha256 `1a29b90c2ffa1eb6fbc9e92b1842ecc39a3aa2c5cb6bd4aa190e1b7e8452d173`、`index-CoKsg9pB.css` 5,040 B、`pvfWorker-MReVFexR.js` 87,347 B；**tracked dist 未改**（仍为 `index-_b_dgPY4.js` 686,273 B，t61 后团队重建的版本，现已落后于 src） |
| `node scripts/acceptance/run-acceptance.mjs` | **exit 1：suites 14/15、tests 298/299、failed=1**。唯一 FAIL = `tests/baseline (13/14)` 的 `dist 与当前 src 重建产物等价`——因 t68 改源后 tracked `dist/` 未重建（按约定统一由 captain 重建）；其余 14 套件全 PASS（tsc 0、acceptance 41、physics 33、data-pvf 107、protocol 61、protocol-ui 32、integration 11、wasm、d1-status、room02-status、combat-experience-status、check-map、wiring-audit、vite 临时 build） |
| `node scripts/audit/scan-unverified-semantics.mjs`（t67 尚未改规则，快照） | exit 0；`汇总: blockers=0 warnings=15 infos=80 | 消费语义点=306 回退键=83 magic代码命中=453（注释 232）`。R4 3 条仍在（`dungeonEngine.ts:4740-4742`，属 t66 范围）；新 4 键在门禁输出为 `registered=false`「无静态消费点」（`DEFAULT_SRC_FILES` 仍不含 `consumableEffect.ts`/`stackableParser.ts`——t67 负责纳入）；**无新增 WARN/blocker** |

## 3. 最终字节与哈希（2027-01-01）

| 文件 | 字节 | 时间 | sha256（小写） |
|---|---|---|---|
| `web-client/src/data/consumableEffect.ts` | 17,493 | 16:28:00 | `a30f27b058418dc9f66674b5f73def8cdcfae9944ca109475f386e0f98a53010` |
| `web-client/src/main.ts` | 246,135 | 16:27:09 | `a33a9d97da8b23691142e3eda6bc25e06f3b73ad7f8f81d04078a2dceb0718b6` |
| `web-client/src/data-pvf/combat.ts` | 37,868 | 16:25:28 | `b588437b8ef0902239b364b4d40775dc484ed8219dbe17cf699a1eb298baa59b` |
| `web-client/src/data-pvf/monsterAi.ts` | 40,137 | 16:30:09 | `7d591f193d77d9b1f0715ed2074ff75a7e5ab9c6c97f7320d766aca291be662d` |
| `web-client/tests/battle/t62-p0.test.ts` | 28,441 | 16:30:09 | `e0554daa555fbc16573bf9cabcf283bee0058062ca03a011cbda6e279919981f` |
| `web-client/tests/data-pvf/t61P0Data.test.ts` | 29,028 | 16:30:09 | `9374ede51aa37ae19a1a64f77a3b83a87c9b1343891215299d35d5f477b4bf93` |

- 行尾：`main.ts` 仍 CRLF；`consumableEffect.ts`/`combat.ts`/`monsterAi.ts`/测试/文档为 LF。

## 4. 未完成 / 遗留（如实）

- **tracked `dist/` 未重建**：`run-acceptance` 14/15、298/299（baseline 13/14 dist-consistency）；统一重建由 captain 指定，重建后应恢复 15/15、299/299（t68 未改任何 dist 文件）。
- **CE-15 标注未刷新**（test-engineer 负责）；`combat-experience-status` 当前仍 PASS（其 15 warnings 口径未变，本轮未改 scripts）。
- **E-13 仍为 provisional、不是语义正确**：`.stk` 的 `%`（上限百分比、立即全额）/`aux`（忽略）/`target=party`（按自身）语义未实证；现仅「行为保持 + 显式告警 + 登记」；证据表 `.stk` 域条目由 **t69** 负责，门禁 `DEFAULT_SRC_FILES` 纳入 `consumableEffect.ts`/`stackableParser.ts`/`stackableLoader.ts` 由 **t67** 负责（当前新键 `registered=false`「无静态消费点」即覆盖缺口，待 t67）。
- BF-R4-02（证据表/门禁）与 BF-R4-03（t58 门禁自检/默认证据表 schema 对齐）不在 t68；t63 报告另有 BF-R4-04/05/06 及 R3/t57 P1 遗留（t65/t66 等后续）。
- `monsterAi.ts` 的 `atkHitInfoReachCandidate` 导出与 `combat.ts` 的 `atk.hitInfo.unconfirmed` 键**未删除**（`t48CombatData`/`combatMonster.test`/`t61P0Data` 仍引用/断言，后两者不在 t68 写范围；`combatMonster` RB-06 明确要求该键存在）；已按「note 明确仅诊断兼容」消除误用风险，并在 `t61P0Data` 同步了死字面量断言。如后续要彻底删除，需同步 `t48CombatData`/`combatMonster.test`（另开任务）。
