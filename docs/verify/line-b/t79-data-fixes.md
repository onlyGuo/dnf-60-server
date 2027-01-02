# t79 数据层明确缺陷修复（SA2-01 零速被吞 / SA2-14 0 值被吞 / SA2-04 冷却自造 clamp）—— 2027-01-01

任务：t79（web-engineer-2，attempt 4c9033e9-b021-4657-ba7a-b0ade9c0e7f4），依据 `docs/audit/self-audit-2.json`（t75 web-auditor，20:17 全盘行为审计）的三条明确缺陷。

写范围：`web-client/src/data-pvf/{mobDefaults.ts,combat.ts}`、`web-client/tests/data-pvf/**`、`web-client/tests/battle/**`、`docs/verify/line-b/**`、`docs/impl/line-b-data-ai.md`。
**未改**：`dungeonEngine.ts` / `main.ts`（t80 by web-engineer-1）、`monsterAi.ts`（t80）、`tests/acceptance`、`scripts/acceptance`、`docs/test/acceptance-matrix.md`、`scripts/audit`、Java、`game-files`、tracked `dist`。本次**不新增任何 `PROVISIONAL_FALLBACKS` 回退键**（SA2-14 只新增 warnings + diagnostics 级别说明）。

---

## 1. 根因（审计原文 + 现场复核）

### 1.1 SA2-01（blocker）：`.mob [move speed]=0` 被 `resolveMobDefaults` 当缺失 → 回退 300 → t73 零速分支不可达

- 旧 `mobDefaults.ts`：`const truthy = typeof raw === 'number' && !Number.isNaN(raw) && raw !== 0`；`!truthy` → `resolveCoef('ext:monster.moveSpeed.missingDefault')`（=300）+ 告警/登记；正但 <80 → 夹到 80（`ext:mob.moveSpeed.min`）。
- 真实数据（`analysis/pvf/params/mob.json`，1135 条）：`moveSpeed[0] === 0` 的怪 **59 只**，含 `monster/act8/chiefmong/chiefmong.mob`（`[0,0]`，attackSpeed 850、hitRecovery 800、weight 5000、level 65 70）、`monster/character/thief/skintakeoff.mob`（`[0,0]`，attackSpeed `[0,0]`、hitRecovery `[500,1500]`、width 1）、`monster/china_monster/event/chn_event_dg_treasure_box/*` 宝箱系列等。t3 §5.2：0 值为「不可移动/固定炮台类」合法数据。
- 调用链（只读核实，t79 无需改它们）：`mobParser.ts:199-203`（`[move speed]` → `p.a`，0 原样保留）→ `pvfCatalog.ts:3028-3046`（`resolveMobDefaults` → `const moveSpeed = md.values.moveSpeed` 原样进 `PvfMonsterDef`）→ `dungeonEngine.ts:5022-5026`（`monsterCapsOf` 原样 `moveSpeed: def.moveSpeed`）→ `monsterAi.ts` `resolveMonsterProgression` 的 `speedRaw <= 0 → 0 / 'non-positive-zero' / fallbackUsed zeroNoMove`（t73）。**整条链上 0 都能通过，唯独 mobDefaults 的 truthy 把它吞成 300**。
- 修复前行为（审计探针 + 本次实测）：`resolveMobDefaults({moveSpeed:0})` → 300/default → `resolveMonsterProgression` 走 legacy 包络 → ≈69.23 px/s → 59 只固定怪仍追玩家；t73 的 `speedRaw<=0` 分支从真实数据不可达。

### 1.2 SA2-14（medium）：0 值在 truthy 语义下被吞（attackSpeed=0 22 只 / hitRecovery=0 17 只）

- 同一 truthy 判定会把 `hitRecovery=0`（17 只，样本多为 `chn_event_dg_*_treasure_box` 等）当缺失 → 缺省 500；`attackSpeed=0`（22 只，含 `skintakeoff`、宝箱）不在 `mobDefaults` 六字段内，而是在 `monsterAi.ts:resolveMonsterProgression` 的 `!Number.isFinite(attackSpeedRaw) || attackSpeedRaw <= 0` → 回退 `ext:monster.attackSpeed.missingPermille`（1000‰）+ 告警「缺/非法 [attack speed] → 回退 1000‰（=100%，provisional）」——**告警未区分显式 0 与缺失**。
- 评估：`hitRecovery=0`（是否=无硬直/立即恢复）与 `attackSpeed=0`（是否=固定/不攻击）的 PC 语义**均无实证**（t3 仅记录字段值）；「0 是合法 0」还是「数据未填」无法从现有证据定论 → **不臆断改语义**，保留旧行为并加明确告警+诊断，列入待校准。
- 因 `monsterAi.ts` 属 t80（web-engineer-1 正在改），t79 **不改 attackSpeed=0 路径**；在 mobDefaults 范围内处理 hitRecovery 等五字段的显式 0（值不变、告警/诊断加强）。

### 1.3 SA2-04（high）：`resolveCooldown` 用自造 clamp 700..25000 改写 PVF `[cool time]` 真值

- 旧 `combat.ts` `resolveCooldown`：`const min = resolveCoef('combat.cooldown.clampMinMs', combat?.cooldown?.clampMinMs, …).value; const max = …clampMaxMs…; cd = Math.min(hi, Math.max(lo, cd))`。ch12 profile（`profiles.ts:156-166`）两键为 `unverified / value:null` → `resolveCoef` 回退 `PROVISIONAL_FALLBACKS`（700 / 25000）并告警/登记。
- 审计数据：真实 `.skl [cool time]` 600 个值/300 个技能：中位 20000ms、p75 40000、p90 60000、max 200000；**119/300 个技能有 >25000ms 的值被截断**（如 `lightningdragon` 45000、`jumppowerup` `[25000,105000]`）；**4 个 <700 被抬到 700**。
- 口径核对（D-14 / t57 B-04）：`docs/audit/pvf-semantics-evidence.md` L224「全局 clamp 700/25000 为自造回退（PROVISIONAL_FALLBACKS …）」、L443/L444（`combat.cooldown.clampMinMs`/`clampMaxMs` = unverified，备注「PC 是否有全局冷却钳制未定位」）、L532/L533（「未实证；不得当事实（运行时回退/告警）」）；ch12 profile 两键 `unverified/value:null`。**结论：默认不钳制符合既有口径；旧 Web 的 700/25000 只能作为显式回退/可配置 profile 值，不能当 PVF 真值处理。**

---

## 2. 修复

### 2.1 `web-client/src/data-pvf/mobDefaults.ts`（SA2-01 + SA2-14）

- `MobDefaultFieldSpec` 新增可选 `zeroIsValue?: boolean`；`MOB_DEFAULT_SPECS` 仅 `moveSpeed` 标 `zeroIsValue: true`（L42、L50）。
- `resolveMobDefaults`（L86 起）：
  - `moveSpeed` 为有限数且 `<= 0`（显式 0 / 负值）→ **保留原值**，`values.moveSpeed===raw`、`sources.moveSpeed==='pvf'`（不是 `default`/`clamped`，语义：显式零速原值合法）；**不**走缺省 300、**不**走下限 80 clamp、**不**产生 warning/fallbackUsed；另给 `diagnostics` info 级 `pvf.mob.zeroMoveSpeedKept`（`key:'moveSpeed'`；`pvfCatalog.recordDiagnostics` 只收 warn，所以 info 不进 `dataDiagnostics`）。
  - `truthy` 收紧为 `isFiniteNum && raw !== 0`（`Infinity` 也视为非法 → 缺省；`undefined/NaN/Infinity` 才缺省 300 + 告警 + `ext:monster.moveSpeed.missingDefault` 登记）。
  - 其余字段显式 0（非 moveSpeed）仍走旧 truthy 语义「当缺失 → 缺省」（**值不变**：hitRecovery 500 / width 36 / weight 45000 / attackDelayMs 1500 / sight 300），但告警文案改为明确的 `原值显式 0 → 旧 Web truthy 语义当作缺失 → 使用缺省 N（t79/SA2-14 待校准…）`，并额外输出 `pvf.mob.zeroAsMissing`（warn，`key=field`）诊断；原 `pvf.mob.default` 诊断保留。
  - 正但 <80 的 moveSpeed 仍夹 80（旧行为保留、待校准）；缺失/NaN/Infinity 仍 300；越界下限 clamp 20/15000/100/80/400/120 不变；`{}` 全缺 6 字段 12 条告警的口径不变（t65 B-19 断言保持通过）。
- 文件头/JSDoc 写明 t79 语义与数据统计（59/22/17 只）。

### 2.2 `web-client/src/data-pvf/combat.ts`（SA2-04）

- `PROVISIONAL_FALLBACKS`：`combat.cooldown.clampMinMs`（700）/`clampMaxMs`（25000）**数值保留**（registry 校验、显式 legacy 回退用），`note` 改为 t79/SA2-04 说明「默认不消费；仅 `useLegacyClampFallback=true` 或 profile verified/provisional 带数值时用」（L32-33）。
- `ResolveCooldownArgs` 新增 `useLegacyClampFallback?: boolean`（默认 false；L521-526）。
- `ResolveCooldownResult` 新增 `clampApplied?: 'none'|'min'|'max'`、`clampSource?: 'none'|'profile'|'legacy-fallback'`（L535-537）。
- `resolveCooldown`（L551-651）钳制段重写（L577-640）：
  - **默认不钳制**：直接 `Math.max(0, Math.round(cd))`（仅防空负值；`baseCooldownMs:-10 → 0`）；`clampApplied='none'`、`clampSource='none'`；无 `[combat.cooldown.clamp]` 告警、无 clamp 键登记。
  - `usableClamp(coef)` = `status` 为 `verified`/`provisional` 且 `value` 为有限数；仅当至少一侧可用时按 profile 值夹（`clampSource='profile'`）；`provisional` 侧输出 `[combat.cooldown.clampMinMs]`/`[combat.cooldown.clampMaxMs]` provisional 告警并 `fallbackUsed.push`；`verified` 不告警不登记；`lo>hi` 时交换；**真正被夹紧时**输出 `[combat.cooldown.clamp] 冷却 Xms 超出 …下限/上限 Bms → 夹为 Yms（t79/SA2-04：默认不钳制 PVF [cool time] 真值；登记键 …）`；未夹紧无该告警。
  - 显式 `useLegacyClampFallback=true` → `resolveCoef('combat.cooldown.clampMinMs', undefined, …)` / `clampMaxMs` 固定取回退表 700/25000（告警 + `fallbackUsed`；不读 profile 值；`clampSource='legacy-fallback'`）。
  - 缺 `[cool time]` 仍回退 `ext:combat.cooldown.defaultMs=2400` + 告警 + 登记（`cooldownMs 2400`）；A-09 两值插值（`resolveSkillSeriesValue`）未动；武器冷却倍率/指令优势（`4000×1.1×0.99=4356`）未动。
- `pvfCatalog`/`dungeonEngine` 未改：`dungeonEngine.ts:2414` 的 `resolveCooldown({...})` 不传 `useLegacyClampFallback` → 默认不钳制，`cdRes.cooldownMs` 直接进 `skillCooldownsMs`。

### 2.3 行为变化样本（修复前 → 修复后）

| 输入（ch12 profile，`baseCooldownMs` / `.skl [cool time]`） | 旧 Web（钳 700..25000） | t79 默认 | 说明 |
|---|---|---|---|
| `[100,100]` lv1 max1 | 700 | **100** | <700 不再抬高（4 个技能受影响） |
| `[40000,40000]` lv1 max1 | 25000 | **40000** | >25000 不再截断（119/300 技能） |
| `[45000,45000]` lv1 max1（lightningdragon 样本值） | 25000 | **45000** | 同上 |
| `[200000,200000]` lv1 max1（max） | 25000 | **200000** | 同上 |
| `jumppowerup [25000,105000]` maxLevel 20 lv20 | 25000 | **105000** | 真实夹具；A-09 两值插值语义不变 |
| `jumppowerup` lv10 maxLevel 20 | 25000 | **62895** | `25000+80000×9/19=62894.736…→round` |
| `summonsandorex [50000,50000]` | 25000 | **50000** | 真实夹具 |
| `moonlightslash [4000,4000]`（`[dungeon]` 块） | 4000 | 4000 | 不变 |
| `upperslash [2000,2000]`（`[dungeon]` 块） | 2000 | 2000 | 不变 |
| `[2000,4000]` lv1 max5 | 2000 | 2000 | 不变 |
| `[2000,10000]` lv3 max5 | 6000 | 6000 | A-09 插值不变 |
| `baseCooldownMs 4000, weaponCooldownMul 1.1, commandAdvantageRaw 10` | 4356 | 4356 | 不变 |
| 缺 `[cool time]` | 2400 + `ext:combat.cooldown.defaultMs` | 2400 + 同登记 | 不变 |
| `useLegacyClampFallback:true` + `[100,100]` | — | **700**（`clampApplied:'min'`、`clampSource:'legacy-fallback'`、告警+登记） | 显式旧回退 |
| `useLegacyClampFallback:true` + `[40000,40000]` | — | **25000**（`'max'`、`legacy-fallback`） | 显式旧回退 |
| profile `clampMinMs=1000/clampMaxMs=50000` verified + 500/60000/40000 | — | 1000（min）/50000（max）/40000（不夹、无 clamp 告警） | 仅 profile verified 显式启用；不登记 |
| profile `clampMinMs=900` provisional（max unverified/null）+ 100 / 200000 | — | 900（provisional 告警+登记）/ 200000（不截断，仍登记 provisional 键） | provisional 非 PC 事实 |
| profile 两键 unverified 带数值 (1000/50000) + 100 | — | 100（不采用） | 仅 verified/provisional 可用 |

---

## 3. 测试与旧断言更新清单

### 3.1 新增

- `web-client/tests/data-pvf/t79DataFixes.test.ts`（**18 项**）：SA2-01（moveSpeed 0 保留 0/source pvf/无告警无登记；负值 -50 保留；缺失/NaN/Infinity → 300+告警+登记；10→80 旧 clamp 保留；真实夹具 chiefmong/skintakeoff → 0；端到端 progression → 0/non-positive-zero/zeroNoMove 且不登记 legacyEnvelope；`decideMonsterAction` 30 tick dx/dy 恒 0、x/y 不动、warnings 含 `<= 0`）；SA2-14（hitRecovery=0 → 500 + 显式 0 告警 + `pvf.mob.zeroAsMissing`；width/weight/attackDelayMs/sight 0 同；对照 19→100 clamp 不误报、undefined 不算显式 0；skintakeoff hitRecovery 500 正常保留）；SA2-04（0/1/100/699/700/2000/24999/25000/25001/40000/45000/60000/105000/200000 默认全保留；-10→0；A12 profile 两键 unverified/null；回退表值仍 700/25000 且 note 含 t79；缺 [cool time] 2400；legacy=true 700/25000 + 告警/登记/clampApplied/clampSource；profile verified 1000/50000 生效且未夹紧无 clamp 告警；provisional 告警+登记、unverified 不采用；单侧可用；真实 .skl 夹具 jumppowerup 25000/62895/105000、summonsandorex 50000、moonlightslash 4000、upperslash 2000；组合 6000/4356 保持）；结构检查（仅 moveSpeed 标 `zeroIsValue`、无新增回退键）。
- `web-client/tests/battle/t79ZeroSpeed.test.ts`（**5 项**，真实 `PvfCatalog` 路径，fake `ResourceManager` + 真实 `.mob` 夹具）：`chiefmong` `[move speed] 0` → `loadMonsterDef(9901).moveSpeed===0`（parsed 0、def.warnings 无 `[move speed]` 缺省告警、dataDiagnostics 无 move speed 缺省，info 级 `zeroMoveSpeedKept` 不进 dataDiagnostics）→ `monsterCapsOf` 同形映射 → `resolveMonsterProgression` → 0 / `non-positive-zero` / `moveSpeedPerTickPx 0` / 登记 `ext:monster.moveSpeed.zeroNoMove` / 告警含 t73；`skintakeoff` 同（且 attackSpeed=0 原样进 def）；0 速怪 `decideMonsterAction` 30 tick 不动（x 600→600、y 300→300、dx/dy 恒 0、speedPxPerSec 0、warnings 含 zeroNoMove）；对照 `[move speed] 300` 的正常合成怪仍 legacy 包络 ≈69.23 px/s 并会追近、不越过目标；SA2-14 合成 `[hit recovery] 0` → `def.hitRecovery===500` + def.warnings 含「原值显式 0 / t79/SA2-14 / 缺省 500」+ dataDiagnostics `pvf.mob.zeroAsMissing`（key hitRecovery、带 `mob:` 前缀）+ 保留 `pvf.mob.default`。
- 新增真实夹具（`tests/data-pvf/fixtures/`，由 `tools/pvf_reader.py` 从 `game-files/ch12/Script.pvf` 解密导出，CP949→UTF-8、LF）：`chiefmong.mob.txt`（PVF 条目 6275B/194 行）、`skintakeoff.mob.txt`（622B/39 行）；已登记 `fixtures/README.md`。

### 3.2 更新旧断言（按 t79 新语义重算期望，保留行为/边界/告警/登记断言，不是改成 actual）

- `web-client/tests/data-pvf/combatMonster.test.ts` L179-214（原 L179-201）：test 名 → `resolveCooldown（t79/SA2-04）：…；默认不钳制 PVF 真值，仅显式回退/profile 数值才钳制`；`one`（[2000,4000] lv1 max5）：base/cooldown 2000 保持，`fallbackUsed.includes('combat.cooldown.clampMinMs'/'clampMaxMs')` → `false`，新增 `clampApplied:'none'`、`clampSource:'none'`、warnings 无 `[combat.cooldown.clamp`；`mid` [2000,10000] lv3 max5 → 6000 保持；`[100,100]` → **100**（旧 700）；`[40000,40000]` → **40000**（旧 25000）；新增 [45000]→45000、[200000]→200000、shortR clampApplied 'none'；`adv` 4356 保持；`missing` 2400 + `ext:combat.cooldown.defaultMs` + provisional true 保持，新增 cooldownMs 2400、clampApplied 'none'。
- 未改且仍通过：`tests/data-pvf/t65P1DataSemantics.test.ts`（B-19 `resolveMobDefaults` 全缺/越界/正常/zero 用例全部保持：`{width:0,weight:NaN,hitRecovery:19,moveSpeed:80,attackDelayMs:401,sight:121}` → width 36、weight 45000、hitRecovery 100、moveSpeed 80、attackDelayMs 401、sight 121；A-09 冷却 6000/2000/4000 保持）；`tests/data-pvf/t73MoveSpeed.test.ts` 9/9（0/-50/-1 → 0 等直接 caps 用例保持）；`tests/battle/t65P1DataSemantics.test.ts`、`t55-monster.test.ts` 等 battle 56 项（+5 新 = 61/61）。
- `scripts/line-b/verify-config-fallbacks.mjs`（t15）：**39/39 通过**（未改；无 clamp 700/25000 失配）。

### 3.3 需他人同步（不在 t79 写范围，未改）

- `web-client/tests/acceptance/data-acceptance.test.ts` L142-150「SKILL-04/10」：L145 `cd.fallbackUsed.includes('combat.cooldown.clampMinMs')` 不再成立 → 应改为断言不含（或删）；L147 `[100,100] → 700` 应改 **100**；L148 `[40000,40000] → 25000` 应改 **40000**；L144 2000、L146 6000、L149 4356、L150 baseMs 2400 保持。run-acceptance 中该用例 FAIL 于 L145（旧期望）。**请 test-engineer/captain 同步。**
- 同次 run-acceptance 中 `AI-06`（L303 `goblin(400)：windup 220/0.4=550ms` 实际 220）失败属于并行任务 t80（web-engineer-1 改 `monsterAi.ts` 20:47:54，attackSpeed/时序语义调整），**与 t79 无关**。
- `tests/data-pvf` 7 项（t48/t55 attackSpeedScale、decide 攻击时序旧期望）在 20:50 快照中因 t80 进行中的 `monsterAi.ts` 改动瞬时失败；20:52 重跑 **149/149** 恢复通过（非 t79 问题，最终以 t80 完成后的测试为准）。
- tracked `dist` 未重建：`tests/baseline` 13/14（仅 dist-consistency 失败）→ 预期，由 captain 统一重建。

---

## 4. 验证（cwd=`web-client`，2027-01-01 20:37–20:53 快照）

| 项 | 结果 |
|---|---|
| `npx tsc --noEmit` | exit 0 |
| `npx tsc -p tests/data-pvf/tsconfig.json --noEmit` | exit 0 |
| `tests/data-pvf` 全量 | **149/149**（原 131 + t79DataFixes 18；20:44 与 20:52 两次单跑均过） |
| `tests/physics` 全套（transform-types + hook） | 43/43 |
| `tests/battle` 全套（transform-types + hook） | **61/61**（原 56 + t79ZeroSpeed 5） |
| `npm run test:wasm` | 5 files / 1140 frames / 0 diff（exit 0） |
| 临时构建 `npm run build -- --outDir %TEMP%\t79-dist-out --emptyOutDir` | exit 0（临时目录已删，未碰 tracked dist） |
| t15 `scripts/line-b/verify-config-fallbacks.mjs` | **39/39**（`t79-verify-config-fallbacks.json`） |
| 防复发门禁（`node scripts/audit/scan-unverified-semantics.mjs`，当前脚本 20:52 版） | default `{blockers:0,warnings:0,infos:50,consumedSemantics:107,fallbacks:132,fallbackConsumed:40,codeMagic:907,commentMagic:400,ignoredHits:455}`；`--strict` exit 0；`--demo t49` exit 2（反例回归保持） |

### 4.1 run-acceptance 快照（20:50，`t79-run-acceptance.json/.log`；运行期间并用任务进行中）

`ACCEPTANCE FAILED: suites 12/16, tests 341/351, failed=10, skipped=0`，明细：

| stage | 结果 | 说明 |
|---|---|---|
| 验收测试 `tests/acceptance` | FAIL 39/41 | `SKILL-04/10` = t79 冷却旧断言待同步（上述 §3.3）；`AI-06` = t80 并行 `monsterAi.ts` attackSpeed 改动（非 t79） |
| 线 B `tests/data-pvf` | FAIL 142/149（快照瞬时） | 7 项为 t48/t55 attackSpeed 时序旧期望，因 t80 20:47 改 `monsterAi.ts` 的进行中瞬间；20:52 单跑恢复 **149/149**（t79 测试全过） |
| `tests/baseline` | FAIL 13/14 | 仅 dist-consistency（tracked dist 未重建，预期，captain 统一重建） |
| `unverified-semantics-gate` | FAIL（G1/G2 过、G3 自检 14/16） | G3 自检失败来自并行任务 20:42–20:50 对 `scripts/audit/scan-unverified-semantics*.mjs` 的改动（不在 t79 写范围）；strict 与 demo 均正常 |
| 其余 12 stage（tsc、physics 43、protocol 61、protocol-ui 32、integration 11、wasm、d1-status、room02-status、combat-experience-status、check-map、wiring-audit、vite build） | PASS | — |

- 跑前备份 `scripts/acceptance/artifacts` 9 个文件到 `%TEMP%\t79-accept-artifacts-backup`，跑后还原（哈希一致、0 差异、新增 artifact 已删），未留污染。

### 4.2 门禁 before/after 与口径说明（如实）

- **before**（t79 开工前，`t79-gate-before.json`，20:31）：`{blockers:0,warnings:0,infos:18,consumedSemantics:75,fallbacks:132,fallbackConsumed:40,codeMagic:542,commentMagic:303,ignoredHits:341}`。
- **after**（`t79-gate-after.json`，20:52）：`{blockers:0,warnings:0,infos:50,consumedSemantics:107,fallbacks:132,fallbackConsumed:40,codeMagic:907,commentMagic:400,ignoredHits:455}`；`--strict` exit 0、`--demo t49` exit 2。
- infos 从 18→50 的构成变化（键级 diff）：`INFO-fallback-key-not-in-evidence` 16→47（+31：`ext:physics.lineA.*` 16、`ext:lineA.playerAttack*` 3、`ext:map.greed*` 2、`ext:mob.*` 10 —— **全部是既有键/其它任务键，t79 未新增任何 `PROVISIONAL_FALLBACKS` 键**）；新增 1 条 `INFO-source-files-not-in-scan-list`（45 个源文件未纳入扫描清单）；`INFO-fallback-keys-with-no-static-consumer` 1 条与 `INFO-magic-numbers-summary` 1 条保持。
- 原因：并行任务在 20:42–20:50 修改 `web-client/scripts/audit/scan-unverified-semantics.mjs`、新增 `scan-scope.mjs`（20:25，R5-04 盲区清单）并调整证据表/扫描范围；同时 t80 在 20:38–20:47 改了 `main.ts`/`dungeonEngine.ts`/`monsterAi.ts` 等。t79 的源码改动只在 `mobDefaults.ts`（新增文案/诊断）与 `combat.ts`（新增文案/类型），未新增回退键、未新增 warning 或 blocker；门禁自身 `blockers=0,warnings=0`。`infos` 的上升不归因于 t79 行为（是报告快照期并行改动 + 门禁脚本扩展）。t79 告警文案里的数字也被计入 magic 统计总量（未单列 INFO）。
- 备注：`--all-src` 新口径把更多文件纳入 magic/consumed 统计，属并行任务对门禁的改动，t79 不解释其实现；若 captain 需要独立复核，可在并行任务静止后重跑（预计 blockers/warnings 仍 0）。

---

## 5. 遗留 / 待校准（如实）

1. **PC 全局冷却钳制语义仍未实证**：t79 默认不钳制（保留 PVF 真值）；如需全局上下限，由 profile `combat.cooldown.clampMinMs/clampMaxMs` 配 verified/provisional 数值启用（t79 已支持，provisional 告警+登记）；旧 Web 700/25000 只能经 `useLegacyClampFallback:true` 显式启用（告警+登记）。回退表两键值保留 700/25000 供 registry 校验。
2. **SA2-14 待校准**：`attackSpeed=0`（22 只）不经 mobDefaults，发生在 `monsterAi.ts resolveMonsterProgression` 的 `attackSpeedRaw<=0 → missingPermille 1000`（现有告警「缺/非法」未区分显式 0）——t79 未改 `monsterAi.ts`（t80 范围），列入后续校准（建议文案区分「显式 0」并评估 0 的语义）；`hitRecovery=0`（17 只）与 width/weight/attackDelayMs/sight 显式 0 仍按旧 Web 缺省（值已保留旧行为），本次仅加明确告警+`pvf.mob.zeroAsMissing` 诊断，待数据/PC 实证后定 0 语义；moveSpeed 正但 <80 仍夹 80（旧下限保留待校准）。
3. **`tests/acceptance/data-acceptance.test.ts` 旧冷却断言**（L145/147/148）待 test-engineer/captain 同步（不在 t79 写范围，未改）；同步后 SKILL-04/10 应通过（t79 语义：2000/6000/100/40000/4356/2400）。
4. tracked `dist` 待 captain 统一重建（`tests/baseline` dist-consistency 失败为预期）；重建后 `run-acceptance` 应恢复 16/16（在并行 t80 与门禁自检也稳定后）。
5. `run-acceptance` 快照期并行任务进行中（t80 `monsterAi.ts`、`scripts/audit` 自检）造成的瞬时失败已在 §4.1 注明，非 t79 引入；t79 相关测试（t79DataFixes 18、t79ZeroSpeed 5、combatMonster 冷却、t65P1DataSemantics、t73MoveSpeed）在上述改动后均通过。
6. 真实数据未检出 moveSpeed 负值；`<=0` 保留原值由 `resolveMonsterProgression` 统一归 0（负值同样 non-positive-zero）。`pvfCatalog`/`monsterCapsOf` 未改（只读核对 0 原样传递）。

## 6. 证据文件（`docs/verify/line-b/`）

- `t79-gate-before.json`、`t79-gate-after.json`（门禁 default 快照）
- `t79-run-acceptance.json`、`t79-run-acceptance.log`（run-acceptance 20:50 快照）
- `t79-verify-config-fallbacks.json`（t15 39/39）

代码：`web-client/src/data-pvf/mobDefaults.ts`、`web-client/src/data-pvf/combat.ts`；测试：`web-client/tests/data-pvf/t79DataFixes.test.ts`（新）、`web-client/tests/battle/t79ZeroSpeed.test.ts`（新）、`web-client/tests/data-pvf/combatMonster.test.ts`（L179-214 更新）；夹具：`web-client/tests/data-pvf/fixtures/{chiefmong.mob.txt,skintakeoff.mob.txt}` + `README.md`；文档：`docs/impl/line-b-data-ai.md` §16。

---

## 7. t76 新门禁上线后的复跑（architect 通知，2027-01-01 21:02–21:08 快照）

t76（行为漂移/量级巡检门禁）完成并于 20:53 上线 `web-client/scripts/audit/scan-behavior-drift.mjs` + `behavior-models.json`；t79 改动的 `mobDefaults.ts`/`combat.ts` 属扫描范围，按 architect 要求逐项复跑，**全部符合期望**（cwd=`/`项目根）：

| 项 | 命令 | 结果 |
|---|---|---|
| 行为漂移 default | `node web-client/scripts/audit/scan-behavior-drift.mjs --out web-client/scripts/audit/reports/behavior-drift-report.json --quiet` | **exit 0**；summary `{blockers:0,warnings:0,infos:0,models:1}` |
| 行为漂移 strict | 同上 `--strict --quiet` | **exit 0** |
| 行为漂移反例 | `… --demo t48 --quiet` | **exit 2**；blocker `R9-behavior-drift`（monster.moveSpeed：993/1052=94.4% 漂移，ratio 1.96..15.87，max 2000 px/s）；回归保持 |
| 主门禁 default | `node web-client/scripts/audit/scan-unverified-semantics.mjs --out web-client/scripts/audit/reports/unverified-semantics-report.json --quiet` | **exit 0**；`{blockers:0,warnings:0,infos:50,consumedSemantics:107,fallbacks:132,fallbackConsumed:40,codeMagic:912,commentMagic:405,ignoredHits:457}`；`coverage={discovered:59,scanned:14,missing:45}` |
| 主门禁 strict | 同上 `--strict --quiet` | **exit 0** |
| 主门禁全量 | 同上 `--all-src --out %TEMP%\t79-all-src.json --quiet` | **exit 0**；`coverage={discovered:59,scanned:59,missing:0}`；`{blockers:0,warnings:0,infos:49,consumedSemantics:135,fallbacks:132,fallbackConsumed:40,codeMagic:2569,commentMagic:567,ignoredHits:1146}` |
| 主门禁自检 | `node --test web-client/scripts/audit/scan-unverified-semantics.test.mjs` | **16/16 pass**（原 11 + t76 新增 5） |

行为漂移 `monster.moveSpeed` 模型明细（`behavior-drift-summary.txt`）：样本 1052，当前与旧 Web 参考 px/s min/median/max 均为 **51/126/126**，比值范围 `{min:1,max:1}`，`driftSamples=0`（0.0%），`zeroLiftSamples=0`（0 速经真实 `resolveMobDefaults→resolveMonsterProgression` 管线未被抬起 — 即 **t79/SA2-01 修复被新门禁验证为 PASS**），`overDashSamples=0`，`stepOverStopSamples=0`，`maxStepPerTickPx=2.1 ≤ stopDx 12`，`clampPresent=true`，`tickHz=60`，旧参数 260/0.85/2.1，coefStatus=unverified；walk 143 / dash 286 未受影响。R10 量级 8 项探针（HP/伤害/attackDelay/reach/hitstun/技能倍率/冷却/MP）`outOfRange=0` 全通过（冷却 max 200000 在 range `[0,200000]` 内，与 t79 不再截断 25000 一致；MP/倍率无变化）。主门禁 infos 50 仍由既有/其它任务键 + 未纳入扫描源文件汇总构成（t79 无新增回退键）；codeMagic 912 较 20:52 的 907 增加 5 处来自并行任务 21:00 改 `dungeonEngine.ts`（非 t79 文件）。

**结论**：t79 三项修复（零速保留/显式 0 告警/默认不钳制冷却）在 t76 行为漂移 + 量级巡检 + 主门禁扩展清单下**无 blocker、无 warning、无新增 INFO**；`t79-behavior-drift-report.json`、`t79-behavior-drift-summary.txt`、`t79-gate-after-t76.json`、`t79-gate-all-src.json` 已存档本目录。
