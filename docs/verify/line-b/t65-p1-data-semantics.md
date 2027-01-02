# t65 P1 语义批（数据/物理层）验证报告 —— 2027-01-01

任务：t65（attempt `1297889a-1c0a-465f-a174-b8126d5e2318`）；执行：web-engineer-2（数据/技能/怪物/物理数据层）。
依据：`docs/audit/unverified-semantics-misuse.md` §3/§4.1 的 P1 数据/物理层项（A-05/A-06/A-08/A-09、B-02/B-03/B-09/B-10/B-18/B-19、A-12 数据层）+ t66 协调项 B-01 输出字段。
原则：**不改用户可见数值/语义**（除明确要求：A-05 hitPoint 条件、A-09 maxLevel 缺省行为修复、B-01 不属本任务）+ provisional/unverified 必须显式回退/标定 + 告警 + 登记；不新增未登记回退；不碰 `dungeonEngine.ts`/`main.ts`（t66）/`a12Client`/`input`/`pvfFormat`/`pvfWorker`/`schema.ts`/`profiles.ts`/内置 ch12 JSON/`tests/acceptance`/`scripts/acceptance`/tracked `dist`/`src/main/java`/`game-files/ch12`。t66/t67 并行进行中，本报告是 t65 完成时的工作区快照。

## 1. 改动文件与逐项修复

| 项 | 文件（行号为完成时本地行号） | 改动摘要 | 登记键 / 告警通道 |
|---|---|---|---|
| A-05 | `src/data-pvf/monsterAi.ts` L379-395（`baseWindupMs` timing 告警）、L452-454（hitPoint 条件） | `hitPoint = !s.attackDidHit && elapsed >= windupMs`（删 `s.stateMs < windupMs`）；有 `attackAni` 时：首个 0x0F 帧起点 → 告警+登记，无框 total/2 → 告警+登记；无 `attackAni` 的 220/520 回退告警照旧 | warnings+fallbackUsed：`ext:monster.attack.aniHitFrameStartMs`、`ext:monster.attack.aniHitFallbackHalfTotal`；`ext:monster.attack.windupMs/totalMs` 保持 |
| A-06 | `src/data-pvf/monsterAi.ts` L94-109（`resolveMonsterReach` ani 分支）、`src/data-pvf/types.ts`（`MonsterReachCoefs.aniScale?`） | ani 0x0F 远端 → `reachPx = round(aniReach × aniScale)`（默认 1，既有 120/147/152 保持），告警 `[monster.reachPx] … t65/A-06 provisional`；aniScale 经 `profile.monster.reachPx.aniScale`（可选 ProfileCoef）可配 | fallbackUsed/warnings：`ext:monster.attack.aniReachCandidate`（始终）、`ext:monster.reachPx.aniScale`（回退/provisional 时；verified 覆盖时不登记不告警） |
| B-01（t66 协调） | `src/data-pvf/monsterAi.ts` `DecideMonsterActionOutput`（`moveYScale?`/`moveStopDxPx?`/`moveStopDyPx?`）、L510-527（move 分支 resolveCoef + 输出）、`src/data-pvf/types.ts`（`MonsterMoveSpeedCoefs.yScale?`、新 `MonsterAttackCoefs`、`MonsterSection.attack?`） | **仅 move 分支**输出三字段（= 同批 resolveCoef：`ext:monster.moveSpeed.yScale`/`ext:monster.attack.moveStopDxPx`/`moveStopDyPx`，缺省 0.65/12/6 + 告警 + 登记）；profile 可覆盖（verified 不告警不登记；provisional 告警采用）；attack/stay/hit/frozen/dead 不输出三键、不新增登记；不改 schema/内置 JSON | `ext:monster.moveSpeed.yScale`、`ext:monster.attack.moveStopDxPx`、`ext:monster.attack.moveStopDyPx`（既有已登记键） |
| A-08 | `src/data-pvf/combat.ts` L420-458 | `resolveSkillMultiplierFromLevelInfo(row, warnings?, fallbackUsed?, opts?: {percentCol?, flatCol?, percentScale?})`：row 存在也 push provisional 告警（含列/单位/结果）+ 登记；缺行回退 1/0 照旧；缺省列 0/3/单位 100 行为不变；opts 可配 | warnings+fallbackUsed：`ext:combat.skillMultiplier.levelInfoRow`（新增）；缺行 `ext:combat.skillMultiplier` 保持 |
| A-09 | `src/data-pvf/combat.ts` L461-495（`resolveSkillSeriesValue`）、`resolveCooldown`/`resolveMpCost` 调用处透传；`src/data/battleTiming.ts` L166-200（`skillCastingBaseMs`）、`resolveSkillActionTiming` 透传 | 2 值 + maxLevel≥2 → 线性插值 + provisional 告警 + 登记；**maxLevel 缺失/非法（<2）不再默认 2** → 回退第 1 值 + 告警 + 登记（行为修复）；1 值/≥3 值不告警。`dungeonEngine` 已传 `maxLevel: spec?.maxLevel`（mpRes/cdRes/timing），t66 无需改传参；mpRes/cdRes warnings L2404、mulW L2438、timing.warnings L3192/3205 已输出 | warnings+fallbackUsed：`ext:combat.skillSeries.twoValueInterpolation`、`ext:combat.skillSeries.maxLevelMissing`（新增）；battleTiming warnings 含 `[ext:combat.skillSeries]` 与对应键名 |
| B-02 / B-03 | `src/data/physicsProfile.ts` L61-92（`LineAProvisionalItem`/`PhysicsProfile.lineAProvisional?`）、L532-538（parse 并入 warnings）、L1293-1364（`collectLineAProvisionalItems`/`collectLineAProvisionalWarnings`）、`src/data-pvf/combat.ts` L118-180（`ext:physics.lineA.*` 登记键） | 对 ch12.lineA 的 provisional/uncertain 项逐项输出 `[lineA:<name>] 当前值 <v>（provisional[/uncertain]；t65/B-02-B-03 登记 <key>；来源…）`；含 hitStopRaw(60,uncertain)、hitstop.ticks(0,uncertain)、liftUpVz.scale(1)、downTicks(42)、fallbacks.hitRecoveryMs(500)/hitstunAfterHitMs(320)、invuln(2000/1500/1300/650)、droppedItemGravity(1980)、projectileGravity(900/1512)、backstep(4.4/4.2)、jumpVzFallback(430)、decaySwitch(true,语义未确认)、downFriction(0.82)、hitGroundedFriction(0.92)、actionWalkSpeedFactor(0.78)、horizontalBounce、groundBounce、specialReaction3、B-10 三项；去重后进 `parsePhysicsProfile` warnings（= profile.warnings）并挂 `profile.lineAProvisional`；**数值/语义不改**；**未改 `computeHitReaction` 的 warnings**（保持 Go/TS 跨内核一致：wasm-crosscheck） | warnings（parse/`lineAProvisional` 逐项）+ 登记键 `ext:physics.lineA.*`（新增，逐项见 `combat.ts`） |
| B-09 | `src/data/battleTiming.ts` L442-506（`MeleeYToleranceInput/Result`、`resolveMeleeYTolerance`、`meleeAttackYHalfDepth(input, opts?)`）、`src/data-pvf/types.ts` `CombatSection.meleeAttack?`、`src/data-pvf/combat.ts` 登记键 | 容差回退键 `ext:player.melee.verticalTolerancePx = 42`；`meleeAttackYHalfDepth` 向后兼容返回 number，opts 可传 `tolerance/profile/warnings/fallbackUsed`；另导出 `resolveMeleeYTolerance` 取 `{tolerancePx, source, warnings, fallbackUsed}`；profile 可选 `combat.meleeAttack.verticalTolerancePx`（verified 不告警；provisional 告警）；语义不变（halfDepth=max(boxHalfH, T+2-targetHalfH,1)） | warnings+fallbackUsed：`ext:player.melee.verticalTolerancePx` |
| B-10 | `src/data/physicsProfile.ts` L132-140（`hitboxes.playerAttackFrameWindow?`）、L489-500（parse 默认 [2,5] 可被覆盖）、L1356-1372（`isPlayerAttackFallbackFrame`）、`collectLineAProvisionalItems` 中 3 项；`combat.ts` 登记键 | `hitboxes.playerAttack1/2Fallback` 与帧窗 `[2..5]`（旧 Go sim.go:327-330）标 provisional + 逐项告警；`playerAttackFrameWindow` 缺省 [2,5]、lineA JSON 可覆盖；新纯函数 `isPlayerAttackFallbackFrame(frameIdx, window)` 帧窗边界判定 | warnings：`ext:lineA.playerAttack1Fallback`、`ext:lineA.playerAttack2Fallback`、`ext:lineA.playerAttackFallbackFrameWindow` |
| B-18 | 新 `src/data-pvf/greedGrid.ts`（115 行；`decodeGreedDoorGrid`/`greedCharToMask`）；`src/pvfCatalog.ts` L16/L378/L2943-2946/L2980 附近；`index.ts` 导出 | `[greed]` 解码数值不变（2 字符/格、首字符 A..P→0..15、其它/缺失→0）；新增 provisional 总告警 + 非法/缺失汇总告警 + 逐格诊断 `pvf.greed.invalidChar`/`pvf.greed.missingCell`（≤50 条）→ `dataDiagnostics`；`PvfDungeonDef.warnings?: string[]`（始终含 provisional 告警） | warnings（def.warnings）+ dataDiagnostics（greed: 前缀）；登记 `ext:map.greedDoorMask`、`ext:map.greedUnknownCode` |
| B-19 | 新 `src/data-pvf/mobDefaults.ts`（102 行；`resolveMobDefaults`/`MOB_DEFAULT_SPECS`）；`src/pvfCatalog.ts` L3024-3047 附近（loadMonsterDef）；`PvfMonsterDef.warnings?: string[]` | 六字段（width/weight/hitRecovery/moveSpeed/attackDelayMs/sight）缺省 36/45000/500/300/1500/300、下限 20/15000/100/80/400/120；数值/旧三目语义不变；缺字段→resolveCoef(defaultKey) + 字段名告警 + `pvf.mob.default` 诊断；越界→resolveCoef(minKey) + 字段名告警 + `pvf.mob.clamped` 诊断；正常不告警；`dataDiagnostics` 记 `mob:<path>:` 前缀 | warnings（def.warnings，仅缺省/越界时出现）+ dataDiagnostics；登记 `ext:mob.width.default/.min`、`ext:mob.weight.default/.min`、`ext:mob.hitRecovery.min`（缺省沿用 `ext:monster.hitRecovery.defaultHitRecovery`=500）、`ext:mob.moveSpeed.min`（缺省沿用 `ext:monster.moveSpeed.missingDefault`=300）、`ext:mob.attackDelayMs.default/.min`、`ext:mob.sight.default/.min` |
| A-12（数据层） | `src/data/battleTiming.ts` L275-330（`PlayerHurtFeedbackInput.hitStopRaw?/hitStopRawUncertain?`、warnings 追加 `[t65/A-12]`）；`combat.ts` 登记 `ext:physics.playerHurtFeedback` | `resolvePlayerHurtFeedback` warnings 明确输出 `hitStopRaw=<v|未提供>（uncertain：provisional 工具默认/待 t4 校准）→ delay=…ms、accel=…（trunc(decel×speed/delay)…）`；未传写「未提供」；uncertain=false 写「已校准」；数值/公式不变。t66 已传 `hitStopRaw/hitStopRawUncertain` 并 warnOnce 输出 | warnings（`t65/A-12`）；登记 `ext:physics.lineA.hitStopRaw`、`ext:physics.playerHurtFeedback` |

所有新增/追加登记键均在 `src/data-pvf/combat.ts` `PROVISIONAL_FALLBACKS`（仅追加；**未改 t68 的 4 个 consumable 键语义**；t68/t61 的既有键语义保留）。新增纯模块已从 `src/data-pvf/index.ts` 导出（`greedGrid.ts`、`mobDefaults.ts`）。

## 2. 给 t66 / 消费方的接口签名（数据层已完成，引擎接线由 t66 负责）

```ts
// A-05/A-06/A-08/A-09（数据层，已生效）
decideMonsterAction() → attack 分支 hitPoint = !state.attackDidHit && (state.stateMs+dtMs) >= windupMs
  warnings 新增 [monster.attack.timing]（首个 0x0F 帧起点 / 无框 total/2）；fallbackUsed 增 ext:monster.attack.aniHitFrameStartMs | aniHitFallbackHalfTotal
resolveMonsterReach(profile, mob, { aniAttackReachPx }) → reachPx = round(aniReach × profile?.monster?.reachPx?.aniScale ?? 回退 1)；告警+登记（ext:monster.attack.aniReachCandidate；aniScale 回退/provisional 时）
resolveSkillMultiplierFromLevelInfo(row, warnings?, fallbackUsed?, opts?: { percentCol?, flatCol?, percentScale? })
resolveSkillSeriesValue(values, level, maxLevel?, warnings?, fallbackUsed?)  // maxLevel 缺省 → 第 1 值 + ext:combat.skillSeries.maxLevelMissing
resolveCooldown/resolveMpCost 已透传；skillCastingBaseMs(castingTimeMs, level, maxLevel?, warnings?, fallbackUsed?)；resolveSkillActionTiming 透传
// B-01（t66 需知）
DecideMonsterActionOutput.moveYScale?: number; moveStopDxPx?: number; moveStopDyPx?: number  // 仅 action==='move' 输出
// 类型（可选，不改 schema/内置 JSON）：MonsterMoveSpeedCoefs.yScale?: ProfileCoef; MonsterAttackCoefs { moveStopDxPx?, moveStopDyPx? }; MonsterSection.attack?
// B-09（t66 消费点 dungeonEngine ~L4426 需接；向后兼容）
resolveMeleeYTolerance({ tolerance?, profile?, warnings?, fallbackUsed? }) → { tolerancePx, source, warnings, fallbackUsed }  // 缺省 42 + ext:player.melee.verticalTolerancePx
meleeAttackYHalfDepth(input: { boxHalfH; targetHalfH; tolerance? }, opts?: { tolerance?, profile?, warnings?, fallbackUsed? }): number  // 不传 warnings 时外部看不到告警
// 类型：CombatSection.meleeAttack?: { verticalTolerancePx?: ProfileCoef | null } | null
// B-10（t66 需知）
profile.lineA.hitboxes.playerAttackFrameWindow: [number, number]（默认 [2,5]）
isPlayerAttackFallbackFrame(frameIdx, window = [2,5]): boolean  // 2..5 闭区间，floor，NaN→false
// B-02/B-03 / A-12（t66 运行时逐项输出）
collectLineAProvisionalItems(profile): { key; name; value; uncertain; provisional; source; warning }[]
collectLineAProvisionalWarnings(profile): string[]
profile.lineAProvisional?: LineAProvisionalItem[]   // parse 时填充；profile.warnings 已含同一批（去重）
resolvePlayerHurtFeedback({ damage, hitstunMs, knockbackPxPerSec, hitStopRaw?, hitStopRawUncertain? }, { knockbackDecelPerMs? }) → warnings 含 [t65/A-12] hitStopRaw…uncertain/delay/accel（t66 已传字段并 warnOnce）
// B-18/B-19（t66 需在加载/消费处 warnOnce；当前仅存于返回对象 warnings + dataDiagnostics）
PvfDungeonDef.warnings?: string[]   // [map.greed] provisional + 非法/缺失汇总（始终存在）
PvfMonsterDef.warnings?: string[]   // [mob.defaults] …（仅缺省/越界时存在）
decodeGreedDoorGrid(mazeW, mazeH, greedStr) → { doorGrid, warnings, diagnostics, invalidCells, totalCells, invalidCount }
greedCharToMask(ch) → { code, valid }
resolveMobDefaults({ width?, weight?, hitRecovery?, moveSpeed?, attackDelayMs?, sight? }) → { values, sources, warnings, fallbackUsed, diagnostics }
```
t66 尚未接入（只读核实）：`resolvePlayerHurtFeedback` 已传 `hitStopRaw/hitStopRawUncertain`（L4806/4811-4824）✓；`dungeonEngine.ts` L4426 仍 `meleeAttackYHalfDepth({boxHalfH, targetHalfH})`（未传 profile/warnings）；`dungeonDef.warnings`/`mobDef.warnings`/`lineAProvisional`/`collectLineAProvisionalItems` 尚未被 engine 消费；意图块尚未切到 `decision.moveYScale` 等（t66 先做 resolveCoef 最小修复）。以上为数据层交付边界内的「遗留待接」。

## 3. 测试（新增与同步）

- 新增 `tests/data-pvf/t65P1DataSemantics.test.ts`（443 行，15 项）：A-05（3：dt 16.7/100、windup=1、冻结跨 windup 恰一次、timing 告警）；A-06（2：120/147/152 保持+告警；aniScale verified 0.5→100 / provisional 2→120 / 回退 1）；A-08（1：150/20 → ×1.5+20 → computeDamage 1520、告警；缺行回退；opts 列映射）；A-09（2：2 值×maxLevel=5=22.5、缺/非法 maxLevel→第 1 值 13+告警；resolveCooldown 6000/2000、resolveMpCost 23/13）；B-01（3：默认 0.65/12/6+告警/登记；profile verified/provisional/混合；非 move 分支不含三键）；B-18（2：A..P 映射/2×2 行优先；非法 `?`/缺失/`@` 诊断+合计告警）；B-19（2：全缺 6 值+12 warnings；越界 20/15000/100/80/400/120+min 键登记+正常不告警）。
- 新增 `tests/physics/t65P1PhysicsSemantics.test.ts`（375 行，10 项）：B-02/B-03（4：逐项清单/uncertain/去重/parse warnings；hitStopRaw 60→100 delay 199→333 与 accel 变化+清单新值；downTicks 42→5 醒来 tick 42→5、liftUpVz 1→1.5 → 300→450；invuln/重力/后跳/摩擦/decaySwitch 变值 + decaySwitch=false 行为）；B-09（3：默认 42 回退+告警；边界 42/43/44、targetHalfH 5/10/20/50、下限 1；profile verified 30→yHalf 27、provisional 36、explicit 50 优先）；B-10（1：框值/帧窗 [2..5]/边界 1/2/5/6/2.9/NaN/自定义 [1,3]/[0,1]）；A-12（1：hitStopRaw 60→199/2010、100→333/1201、未提供/已校准）；A-09 battleTiming（1：2 值×5=800+告警、缺 maxLevel→600+告警、resolveSkillActionTiming 透传 1000/750）。
- 新增 `tests/battle/t65P1DataSemantics.test.ts`（5 项）：战斗层消费视角（A-08/A-09、B-09、B-01、A-05/A-06、A-12）。
- 同步 `tests/data-pvf/combatMonster.test.ts` 旧 A-04 用例的 `aniReach.warnings.length === 0` 断言（按 A-06 改为告警+登记断言；数值 147 不变）。未改 `tests/battle/t55-monster.test.ts`（t66 所有）；未改 `tests/acceptance`/`scripts/acceptance`。
- 计数：`tests/data-pvf` **122/122**（原 107 + 15）；`tests/physics` **43/43**（原 33 + 10）；`tests/battle/t65P1DataSemantics.test.ts` **5/5**；`tests/battle/*.test.ts` 完成时快照 46/47（唯一 `t66-p1-engine.test.ts` 为 t66 并行新增文件自身 `SyntaxError: Identifier 'assert' has already been declared`，与 t65 无关）。

## 4. 验证命令与结果（cwd=`web-client`，2027-01-01）

| 命令 | 结果 |
|---|---|
| `npx tsc --noEmit` | exit 0 |
| `npx tsc -p tests/data-pvf/tsconfig.json --noEmit` | exit 0（修正 t65 新测试类型后） |
| `node --test tests/data-pvf/*.test.ts` | 122 tests / 122 pass / 0 fail |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/*.test.ts` | 43 tests / 43 pass / 0 fail |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t65P1DataSemantics.test.ts` | 5 tests / 5 pass / 0 fail |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts` | 46/47 pass；失败仅 t66 并行新增 `t66-p1-engine.test.ts` 语法错误（非 t65） |
| `npm run test:wasm` | exit 0：5 files / 1140 frames / 0 diff（100% bit-exact vs native） |
| `npm run build -- --outDir %TEMP%\t65-dist-out --emptyOutDir` | exit 0（vite built in 1.12s；临时目录已删除；tracked `dist` 未由本任务改写） |
| `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs scripts/line-b/verify-config-fallbacks.mjs --json %TEMP%\t65-verify.json` | SUMMARY 39/39 pass, 0 fail；`fallback.unregistered-used-keys=[]` |
| 真实 `PvfCatalog` 探针（transform-types + resolve hook + fake ResourceManager；`%TEMP%\t65-cat-probe.mjs`，不落盘仓库） | `loadDungeonDef(1)`（`[size] 2 2` + `[greed]` `A?B?/C?Z?`）→ doorGrid `[[0,1],[2,0]]`、warnings 2 条（provisional 总告警 + 1 非法字符汇总）；`loadMonsterDef(1)`（`[name]`+`[width] 0`）→ width 36、weight 45000、warnings 12 条（含 `[mob.defaults] …[width]`）；`dataDiagnostics` 含 `pvf.greed.invalidChar`、`pvf.mob.default`（前缀 `greed:` / `mob:monster/test/t.mob:`） |
| `node scripts/acceptance/run-acceptance.mjs --json %TEMP%\t65-acceptance.json`（t66/t67 并行快照） | suites **14/15**、tests **323/324**；唯一失败 `tests/baseline` 13/14 = `dist-consistency`（tracked dist 仍为 t61/t62 产物 `index-_b_dgPY4.js`；当前源码构建产物 `index-Cvr8DftG.js`；按约定 tracked dist 由 captain 统一重建 → 预期）。其余全过：acceptance 41/41、physics 43/43、data-pvf 122/122、protocol 61/61、protocol-ui 32/32、integration 11/11、wasm、临时 build。运行期间 `scripts/acceptance/artifacts/*`（非本任务写范围）被其改写 6 个文件，已用运行前备份逐字节还原（SHA256 全部一致） |

证据文件（`docs/verify/line-b/`）：`t65-gate-before.json`、`t65-gate-after.json`、`t65-verify-config-fallbacks.json`、`t65-run-acceptance.json`、`t65-run-acceptance.log`。

## 5. 门禁（`scripts/audit/scan-unverified-semantics.mjs`，t67 尚未收窄；只读运行，未改 scripts/audit）

| 时点 | blockers | warnings | 构成 |
|---|---|---|---|
| before（开工，16:33 快照；evidence 扩充前） | 0 | **15** | `dungeonEngine.ts` 11（8×`map.type` import 误报 + 3×R4 direct-read `ext:monster.moveSpeed.yScale`/`moveStopDxPx`/`moveStopDyPx`）；`combat.ts` 1 + `monsterAi.ts` 2 + `battleTiming.ts` 1（均为既有 `import type {…}` 行被当 `type` 读取的误报） |
| after（完成，约 17:00 快照） | 0 | **25** | `dungeonEngine.ts` 8（t66 已修 B-01 → R4 3 条消失）；`combat.ts` 1、`monsterAi.ts` 2、`battleTiming.ts` 1（既有 import type 误报，未新增）；**新增命中均为既有未改动文件**：`stackableParser.ts` 9（6×map.type + 2×atk.active_status + 1×stk.usable_period）、`stackableLoader.ts` 2（map.type）、`consumableEffect.ts` 2（stk.usable_period）——来自 t69 扩充证据表（`docs/audit/pvf-semantics-evidence.json` 16:38:58 更新为 140 条，新增 `atk.active_status`/`stk.usable_period` 等）对既有代码的扫描，**非本任务改动引入**；本任务新增文件 `greedGrid.ts`/`mobDefaults.ts` 无 warning。 |

未新增未登记回退：所有新键已入 `PROVISIONAL_FALLBACKS`（t15 `fallback.unregistered-used-keys=[]`）。`--strict` 在 t67 收窄前仍会失败（import type 误报 + 证据表新增命中）；t67 收窄 import/类型引用后预期剩余证据表命中项需由 t69/证据表归属处理。R4 3 条已由 t66 修复 B-01 消除。

## 6. 遗留项（如实）

- 仍 provisional（等 t4/静态复核，本次只做显式标定+告警+登记，不改数值/语义）：A-05 命中时点=首个 0x0F 帧起点/无框 total/2；A-06 帧框远端→reach（aniScale 默认 1）；A-08 倍率列/单位；A-09 2 值=1 级/满级插值；B-02/B-03 全部 lineA provisional/uncertain 值；B-09 近战 Y 容差 42；B-10 fallback 框与帧窗 2..5；B-18 greed 门掩码解码；B-19 缺省/下限；A-12 玩家受击硬直/击退公式与 hitStopRaw=60。
- 数据层已输出、**引擎（t66）尚未接线**：`PvfDungeonDef.warnings`（greed）、`PvfMonsterDef.warnings`（mob defaults）→ warnOnce；`profile.lineAProvisional` / `collectLineAProvisionalItems` → 运行时逐项 warnOnce（当前经 parse warnings 在 main `loadRes.warnings` 输出）；`resolveMeleeYTolerance`/`meleeAttackYHalfDepth(…, {profile,warnings})` 在 `dungeonEngine.ts` ~L4426；`decision.moveYScale/moveStopDxPx/moveStopDyPx` 在意图块（t66 先做 resolveCoef 最小修复；之后切 decision 值）；`isPlayerAttackFallbackFrame(profile.lineA.hitboxes.playerAttackFrameWindow)` 替代硬编码 2..5（dungeonEngine L4403/4405 一带仍硬编码）。
- t66 并行：`tests/battle/t66-p1-engine.test.ts` 自身语法错误（重复 `assert` 声明）与 t65 无关；`tests/battle/t55-monster.test.ts` 等由 t66 更新，未抢改。
- `tracked dist` 未重建（统一由 captain 重建）；重建后 `tests/baseline` dist-consistency 应恢复 14/14。
- 未改 `schema.ts`/`profiles.ts`/内置 ch12 profile/lineA JSON（B-01/A-06/B-09 新可配字段均为可选 TS 字段，缺省走 `PROVISIONAL_FALLBACKS` + 告警；后续若需把配置写入档案，由 data-architect/captain 定）。
- 未改 `pvfWorker.ts`（B-18/B-19 warnings 目前挂在 `PvfDungeonDef`/`PvfMonsterDef` 返回对象与 `dataDiagnostics`，需 t66 在 engine 侧输出；如需通过 worker 主线程输出，由 t66/captain 决定）。

## 7. 门禁脚本并行状态（如实）

- 完成时（约 17:00）`scripts/audit/scan-unverified-semantics.mjs`（mtime 16:55:07，t67 正在收窄 import 误报的中间态）运行崩溃：
  `TypeError: Cannot read properties of undefined (reading 'includes') at scanProvisionalFallbacks (scan-unverified-semantics.mjs:335:16)`——
  t67 已把 `stripSource()` 改为返回 `{ codeAll, codeNoStr, codeClean, inImport }` 对象，但 `scanProvisionalFallbacks` 仍按数组使用 `const code = stripSource(f.raw); … code[ln]`。**不是 t65 改动/文件导致，`scripts/audit` 不在 t65 写范围，未修改它**。
- 最后有效的门禁快照：**16:54:18**（t67 改脚本之前；警告=25、blockers=0、infos=89），已保存 `docs/verify/line-b/t65-gate-after.json`；before 快照 16:33:44（警告=15）见 `t65-gate-before.json`。请 t67 修复后复跑以取最终数字（预计 t67 收窄 import/类型引用后 import type 误报消失；证据表扩充波及的 stackableParser/Loader/consumableEffect 命中是否消除取决于 t67 规则与证据表归属）。