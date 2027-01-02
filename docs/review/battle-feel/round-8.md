# 战斗体验修复独立复审 · 第 8 轮（round-7 修复四件套：t83 / t84 / t85 / t86）

- 任务：`t87`（review，attempt `40cac037-1226-4bee-9b63-9355ba969e21`，attempt 1）。
- 被审任务：`t83`（web-engineer-1：F1/F5）、`t84`（web-engineer-2：F2/F7/F6）、`t85`（architect：F4）、`t86`（reverse-ai：F3，in_progress 但证据表与报告已落盘）。
- 审查者：`reviewer`；时间 2027-01-01 22:28–22:45 取证 + 2027-01-02 02:10–02:15 终态复核；工作区 `F:\Project\IdeaProject\dnf-60-server`。
- 依据：`docs/review/battle-feel/round-7.md`（t81，needs_revision，F1–F7）；`docs/verify/line-a/t83-engine-f1-f5.md`；`docs/verify/line-b/t84-policy-fields.md`；`docs/verify/line-b/t85-behavior-models.md`；`docs/verify/line-b/t86-engine-fallback-evidence.md`；`docs/design/unverified-semantics-policy.md`；`docs/impl/line-a-physics.md` §21、`docs/impl/line-b-data-ai.md` §18。
- 写范围：**只写本文件** 与 `%TEMP%` 探针（`t84-review-probe.mjs`、`t87-probe-engine.mjs`、`t84-review-*.json`、`t87-*.json`、`t87-build-480c55ca/`）。未改产品源码 / 测试 / dist / scripts。
- **自动产物说明**：复跑 `run-acceptance` / `combat-experience-status` / wiring / check-map / 门禁 / 自检时，脚本按设计重写 `web-client/scripts/acceptance/artifacts/*.json` 与 `web-client/scripts/audit/reports/*`。审查期间 `combat-experience-status.mjs`（22:33:03）、`artifacts/combat-experience-status.json`（22:37:21）与 `acceptance-matrix.md`（21:31:03）由 test-engineer 更新；以我运行时为准并注明。
- **不采信自述**：以下结论全部来自本轮读码 + 独立探针 + 本人复跑。

---

## 0. 结论

**verdict = `pass`（status = completed）。** round-7 的 F1–F7 全部关闭，无新的阻断/中风险问题；有 6 项 low 观察（文档同步/命名一致性/测试钩子/门禁覆盖口径，均非阻断）。

| round-7 finding | 级别 | 修复任务 | 本轮判定 |
|---|---|---|---|
| F1 默认把 reaction 800/400 换成未实证 `pushAside×3.6` | high（阻断） | t83 | **关闭**（默认 reaction 800/400；×3.6 仅显式 opt-in；真实引擎探针 800 vs 108/360/1620/25560） |
| F2 `hitRecoveryPolicy`/`pushAsidePolicy` 在真实 profile 路径不可达 | medium | t84 | **关闭**（LineAExtras + readPolicy + ch12.lineA.json 默认 + 经 parse/register/load 保留并驱动 t83 引擎） |
| F3 T80 回退常量未进证据表 | medium | t86 | **关闭**（provisionalFallbacks 81→89，+8 provisional；旧 140/81 条 deep-equal 未改） |
| F4 行为门禁只覆盖 moveSpeed | medium | t85 | **关闭**（4 模型；4 个 demo 全 exit 2；R9-opt-in-required / R9-probe-unavailable；R10 hitstun 走当前默认 199ms；自检 21/21） |
| F5 负值 pushAside 被当「0/缺失」 | low | t83 | **关闭**（负值→「负值（语义未评估）…登记待校准」；0/非有限→「0/缺失」） |
| F6 `clampSource` 语义 | low | t84 | **关闭**（未夹紧→'none'；JSDoc 同步；legacy 未夹紧仍登记两键） |
| F7 `monster.attackSpeed.scalePolicy` 类型/数据无落点 | low | t84 | **关闭**（types + A12/profiles/三份 JSON 显式 legacy + schema enum；JSON 改 divide 生效） |

- 独立重跑全绿：`run-acceptance` **17/17 suites、358/358 tests、failed=0**；tsc 0；临时 outDir build 与 tracked dist **6/6 IDENTICAL**；data-pvf 152/152；battle 73/73；physics 47/47；baseline 14/14；integration 11/11；protocol 61/61；protocol-ui 32/32；acceptance 41/41；wasm 5/1140/0；verify-config-fallbacks 39/39；主门禁 default/strict exit 0（blockers 0 / warnings 0 / infos 50）、`--all-src` exit 0（59/59、missing 0、infos 49）、`--demo t49` exit 2（R1+R2、99.98、t55 PASS）；行为门禁 default/strict exit 0（0/0/0、models 4）、四个 demo 全 exit 2；自检 21/21。
- 口径：t83/t84/t85/t86 都是「默认回退已实证/旧基线 + 显式 opt-in 才用未实证近似」，**不是 PC 事实**；`t74` 已完成逆向但结论是「直读 px/s 被反证、怪物基准仍未定位（still-unresolved）」——`mob.move_speed` 仍 unverified，CE-16 保持 partial。

---

## 1. 快照（22:28 与 02:11 两次核对，关键字节一致）

| 文件 | sha256（前 16） | 大小 (B) | mtime |
|---|---|---|---|
| `web-client/src/dungeonEngine.ts`（t83） | `fab6b4b29a7e102c` | 294,186 | 21:50:09 |
| `web-client/src/data/physicsProfile.ts`（t84） | `fd91152ebb8288c3` | 67,267 | 21:56:02 |
| `web-client/src/data-pvf/types.ts`（t84） | `e9cf6dc4c397c089` | 9,985 | 21:56:28 |
| `web-client/src/data-pvf/profiles.ts`（t84） | `3b661ffdcb9cae92` | 33,506 | 21:56:28 |
| `web-client/src/data-pvf/combat.ts`（t84） | `c97c219032307420` | 60,062 | 21:57:01 |
| `web-client/src/data-pvf/schema.ts`（t84） | `e7b369fdd4886e70` | 39,451 | 21:56:38 |
| `web-client/src/data/profileData.ts`（t84，重新生成） | `67a5100a589bdff9` | 41,068 | 21:56:42 |
| `src/data/profiles/ch12.lineA.json` = `core/sim/profiles/ch12.lineA.json` | `a37d28475517c136` | 7,386 | 21:56:12 |
| `src/data/profiles/ch12.profile.json` = `core/sim/profiles/ch12.profile.json` = `docs/design/examples/a12-baseline.profile.json` | `c42acb5058f8f2f9` | 22,140 | 21:56:28 |
| `docs/design/schemas/version-profile.schema.json`（t84） | `686d7c4d85a0596e` | 29,585 | 21:56:38 |
| `web-client/scripts/audit/behavior-models.json`（t85） | `5053c397ee2146c5` | 8,653 | 21:57:01 |
| `web-client/scripts/audit/scan-behavior-drift.mjs`（t85） | `151aa0ff34905ebc` | 52,371 | 22:11:05 |
| `web-client/scripts/audit/scan-unverified-semantics.mjs`（t76，未改） | `95b7b459de6aa0a8` | 48,174 | 20:42:34 |
| `web-client/scripts/audit/scan-unverified-semantics.test.mjs`（t85） | `020e97aca42ce973` | 35,776 | 22:11:52 |
| `docs/audit/pvf-semantics-evidence.json`（t86） | `76c5e7689bd29a07` | 293,644 | 22:24:41 |
| `docs/audit/pvf-semantics-evidence.md`（t86） | `060446f044b1f5dc` | 128,440 | 22:25:23 |
| `web-client/dist/index.html`（captain 22:22:36 重建） | `f63fda2bc87f36ba` | 5,057 | 22:22:36 |
| `web-client/dist/assets/index-CceF_ZJN.js` | `20e40a6f2adbb146` | 736,625 | 22:22:36 |
| `web-client/dist/assets/pvfWorker-CrRJIPu0.js` | `096a36a1606e716d` | 87,368 | 22:22:36 |
| `web-client/src/main.ts` / `monsterAi.ts` / `mobDefaults.ts`（未改） | `e1800269` / `d432a47c` / `265ee5e4` | 246,856 / 56,611 / 9,436 | 20:38:49 / 20:47:54 / 20:41:58 |
| `web-client/public/wasm/core.wasm`（未变） | `59b75e7271e1ef37` | 5,133,579 | 07:52:14 |
| `docs/test/acceptance-matrix.md`（test-engineer，21:31:03；**CE-17 行未同步，见 R8-L1**） | `c1d6683e08b74edf` | 183,649 | 21:31:03 |
| `web-client/scripts/acceptance/artifacts/combat-experience-status.json`（我复跑后） | `43650eeff09591d7` | 44,170 | 22:37:21 |

- 独立临时构建（`npx vite build --outDir %TEMP%\t87-build-480c55ca --emptyOutDir`）与 tracked dist 归一后 **6/6 IDENTICAL**：`assets/index-CceF_ZJN.js` 736,625 `20e40a6f…`、`assets/index-CoKsg9pB.css` 5,040 `22f00de2…`、`assets/pvfWorker-CrRJIPu0.js` 87,368 `096a36a1…`、`index.html` 4,948 `f63fda2b…`、`wasm/core.wasm` 5,132,890、`wasm/wasm_exec.js` 16,992。
- 02:11 复核：上述关键字节未变（证据表/源码/门禁/测试/dist 全部一致）。

---

## 2. F1 + F5（t83）—— 关闭（真实引擎独立探针）

### 2.1 实现核对

- `T80_PUSH_ASIDE_FALLBACKS`（`dungeonEngine.ts:485-493`）：`speedPerUnit 3.6`（**仅 opt-in 说明**）、`defaultPolicy: 'reaction'`、`optInPolicy: 'legacy-go-times-3.6'`。
- `resolveT80MonsterKnockbackSpeed`（`:509-570`）：`optIn = policyRaw === 'legacy-go-times-3.6' || policyRaw === 'web-go-times-3.6'`；`!optIn`（默认/`reaction`）→ 无论 kb 一律返回 `reactionSpeed`、`pushApplied:false`、`policy:'reaction'`；kb>0 → 告警「未消费（默认 reaction；opt-in …）」+ `fallbackUsed.push('ext:t80.pushAside.reactionDefault')`；kb=0/非有限 → 「0/缺失」；kb<0 → 「负值（语义未评估）→ 回退 reaction 原速，登记待校准」+ `ext:t80.pushAside.negativeUnresolved`。仅 opt-in 且 kb>0 → `kb*3.6` + 告警 + `ext:t80.pushAside.legacyGoTimes3_6`；opt-in 下 kb<0 仍回退原速。
- 消费点 `damageSingleMonster`：`mob.vx = dir*hitSpeedUsed`；`hitAccelUsed = -trunc(knockbackDecelPerMs*speed/delay)`；`hitstun` 仍 199ms。
- 注释与文档：`dungeonEngine.ts:2467-2469` 子弹注释已改为「默认不参与 sub_5062F0 初速，Go 同；t83：仅 profile 显式 `pushAsidePolicy='legacy-go-times-3.6'` 才用旧近似」；`docs/verify/line-a/t80-engine-audit.md` §4 已整段更正（含 before/after 表 800 vs 108、accel −4020 vs −542 等）；`docs/impl/line-a-physics.md` §18/§21 同步；`t80-engine-audit.test.ts` T80-SA2-06 已改为默认 reaction 与 opt-in 两分支断言（合理重算，非抄 actual）。`line-a-physics.md:15/150` 的「旧 Go 近似全部作废 / 旧 pushAside×3.6=108」为历史对照，与默认不消费一致。

### 2.2 独立探针（`%TEMP%\t87-probe-engine.mjs`：真实 `PvfDungeonEngine` + 经 JSON 解析得到的 profile）

| 场景（reaction） | kb | vx | accel | hitstun | 首 tick 位移 |
|---|---|---|---|---|---|
| damage 默认 | 0 / 30 / 100 / 450 / 7100 / undefined / −850 | **800**（全部） | **−4020** | 199 | 13.333 px |
| down 默认 | 0 / 30 / 100 / 7100 | **400**（全部） | **−2010** | 199 | 6.667 px |
| opt-in（`ch12.lineA.json` 注入 `legacy-go-times-3.6` → `parsePhysicsProfile` → 引擎）damage | 30 / 100 / 450 / 7100 | **108 / 360 / 1620 / 25560** | **−542 / −1809 / −8140 / −128442** | 199 | 1.8 / 6.0 / 27.0 / 426.0 px |
| opt-in damage kb=0 | 0 | 800 | −4020 | 199 | 13.333 px |
| opt-in down | 30 / 100 | 108 / 360 | −542 / −1809 | 199 | 1.8 / 6.0 px |

- 默认构造器 `lineA` 仍输出 **21 条** `[lineA:*]`（策略字段不进 provisional 清单）；SA2-06 warn 数量按不同 kb 文案去重（默认 10 条、opt-in 5 条）。
- F5 文案：`kb=-850` → 「…为负值（语义未评估）→ 不改变初速，回退 reaction 原速 800 px/s，登记待校准（F5；policy=reaction 默认；登记 ext:t80.pushAside.negativeUnresolved）」，**不含「0/缺失」**；`kb=30` 默认 → 「未消费（默认 reaction；opt-in …）」；`kb=0/非有限` → 「0/缺失（非有限亦按缺失）」。
- 结论：**F1、F5 关闭**；「已实证 800/400 不被未实证 ×3.6 覆盖」成立；×3.6 仅显式 opt-in（可经 profile JSON 切换）并告警/登记。

---

## 3. F2 / F7 / F6（t84）—— 关闭

### 3.1 F2 policy 字段落地（`physicsProfile.ts`）

- `LineAExtras`（`physicsProfile.ts:137-152`）新增 `hitRecoveryPolicy?: 'pc-evidence'|'web-formula'`、`pushAsidePolicy?: 'reaction'|'legacy-go-times-3.6'`；`readPolicy`（`:319-338`）合法保留、`undefined` → 默认不告警、非法/非字符串/null → `laWarnings` 告警并取默认；extras 写入（`:535-536`）。
- 默认值：`src/data/profiles/ch12.lineA.json` 与 `core/sim/profiles/ch12.lineA.json` 字节一致（`a37d2847…`，7,386 B），`hitRecoveryPolicy:"pc-evidence"`、`pushAsidePolicy:"reaction"`；`profileData.ts` 重新生成（`CH12_LINEA` 带两值）；`DEFAULT_PHYSICS_PROFILE.lineA` 带默认；两策略不进 `lineAProvisional`（探针：`provisionalHasPolicy=false`，仍 21 项）。

**独立探针（`%TEMP%\t84-review-probe.mjs`）**：
- `parsePhysicsProfile(CH12_PROFILE, CH12_LINEA)` → `pc-evidence` / `reaction`，`warningsWithPolicy=0`。
- 注入 `web-formula` / `legacy-go-times-3.6` → **保留**，无 policy 告警（修复前为 `undefined`）。
- 非法 `bogus`/`go-times-3.6`、`123/456`、`null`、`true/false` → 默认 `pc-evidence`/`reaction` + 两条告警（含允许枚举与默认值）。
- 缺失（删除两键）→ 默认、无告警。
- `registerPhysicsProfile('t84probe', CH12_PROFILE, 注入)` + `loadPhysicsProfileDetailed` → `mode=exact`、`web-formula` / `legacy-go-times-3.6` 保留；`ch12` 加载 → 默认、`lineAProvisional` 21。
- 经解析后的 profile 驱动 t83 引擎：`web-formula` class1 rec=900 → **322ms**、`fallbackUsed` 含 4 个 hitRecovery 键；`legacy-go-times-3.6` kb=30 → **108**、`pushApplied=true`、`fb=["ext:t80.pushAside.legacyGoTimes3_6"]`；默认（ch12 parsed）kb=30 → **800**、`fb=["ext:t80.pushAside.reactionDefault"]`、hitstun → **199**、`fb=[]`。
- 真实引擎（`t87-probe-engine.mjs`）经 JSON `web-formula`：rec 0/500/900/1400/2000 → **520 / 410 / 322 / 220 / 220**（vx 仍 800）；默认 rec=1400 → **199**。

### 3.2 F7 `monster.attackSpeed.scalePolicy`

- `types.ts:159-168` `MonsterAttackSpeedCoefs.scalePolicy?: 'legacy'|'divide'`；`profiles.ts:207`、`src/data/profiles/ch12.profile.json`、`core/sim/profiles/ch12.profile.json`、`docs/design/examples/a12-baseline.profile.json` 三份同哈希（`c42acb50…`，22,140 B）显式 `"scalePolicy":"legacy"`；`profileData.ts:208`、`schema.ts`（`:405` 附近 enum）与 `docs/design/schemas/version-profile.schema.json` 同步。
- 探针：`A12_BASELINE_PROFILE.monster.attackSpeed = {sourceTag, permilleBase(verified 1000), scalePolicy:'legacy'}`；`validateVersionProfile(A12)` → `ok=true`、无 scalePolicy 错误；`bogus` → `ok=false`、错误含 `不在枚举 ["legacy","divide"] 内`；`decideMonsterAction`（goblin attackSpeed 400）A12 → `policy=legacy/applied=false/attack.windup 220/total 520`；clone 改 `divide` → `policy=divide/applied=true/550/1300`（`fallbackUsed` 含 `ext:monster.attackSpeed.scalePolicy`）。
- `profileData.ts` 头注明「由 JSON 机械生成（tools/gen-profile-data.mjs），一致性由 tests/physics/physics.test.ts 校验」；t84 同步了 Go 嵌入副本与契约示例（见 R8-L6：属一致性测试强制的数据同步，不算越界）。

### 3.3 F6 `clampSource` 语义（`combat.ts`）

- `combat.ts:536-543` JSDoc 改为「实际发生钳制时的来源；仅 `clampApplied!=='none'` 时为 `'profile'|'legacy-fallback'`；未夹紧恒 `'none'`」；`:651` `if (clampApplied === 'none') clampSource = 'none'`；legacy 注释（`:596-597`）说明「登记两键=消费上下界，不代表实际夹紧」。
- 探针：default [100,100] → `cd=100 applied=none src=none`；verified [1000,50000] [100] → `min/src=profile`；[40000] → `none/none`；[60000] → `max/profile`；legacy [100,100] → `700/min/legacy-fallback`；legacy [10000,10000] → `10000/none/none` 且 `fb` 仍含两 clamp 键；legacy [40000] → `25000/max/legacy-fallback`；provisional min=900 [100] → `900/min/profile` + 告警 + fb；[2000] → `2000/none/none` + fb。
- `tests/data-pvf/t79DataFixes.test.ts` 已同步（未夹紧 `clampSource→'none'`、legacy 未夹紧仍登记两键、实际夹紧断言保留）；t79 语义未回归（默认仍不钳制）。

---

## 4. F4（t85）—— 行为门禁 4 模型 + R9 opt-in 子规则

### 4.1 配置与实现核对

- `behavior-models.json`：`schemaVersion 1.1`；`models` 4 个——`monster.moveSpeed`（原模型保留）、`monster.attackSpeed`、`monster.hitReaction`、`monster.hitstun`；`data.atkParams`、`physicsProfile{module,id}`；阈值**未放宽**：`driftRatio 1.5`、`driftMinSamples 5`、`driftMinFraction 0.1`、`maxSpeedVsPlayerDash 1.5`、`maxStepPerTickVsStopDx 1.0`、`zeroLift true`（与 t76 相同）。
- `scan-behavior-drift.mjs`：按 `kind` 泛化（`evaluateMoveSpeed` 原逻辑保留）；`evaluateAttackSpeed`（`:263-380`）读真实 mob JSON（1052 样本）→ `decideMonsterAction`；`evaluateHitReaction`（`:383-454`）/`evaluateHitstun`（`:457-527`）走独立子进程 helper `probe-t80-runtime.mjs`（导入真实 `dungeonEngine.ts`、`physicsProfile.ts` 与真实 ch12 profile；`physicsOptKb`/`physicsOptHit` 仅用于 optIn 对照列，不影响 default 样本）；`R9-opt-in-required`（`:344/:421/:493`）：默认策略≠`expectedDefaultPolicy` 或 `pushApplied===true` → blocker；`R9-probe-unavailable`（`:389/:463`）：helper 失败 → blocker；`explicitOptIn`（profile 真实策略值∈`optIn.values`）→ 只记 `INFO-explicit-opt-in`。
- `R9-behavior-drift`：对 attackSpeed（windup/total/cooldown 任一 ratio 越界）、hitReaction（defaultSpeed/reactionSpeed）、hitstun（defaultDelay/pc-evidence 199）按 1.5×/≥5/≥10% 判 blocker；未放宽。
- R10 `monsterHitstunMs` 探针改为当前默认路径：`computeHitReaction(class 1) + resolveT80MonsterHitstun`（`path=current-default`、`policy=pc-evidence`、`hitStopRaw 60`），旧公式仅作 optIn/对照列。

### 4.2 独立复跑（`cwd=web-client`）

| 项 | 结果 |
|---|---|
| `scan-behavior-drift.mjs` 默认 | **exit 0**；`{blockers:0,warnings:0,infos:0,models:4}` |
| 同上 `--strict` | **exit 0** |
| `--demo t48` | **exit 2**；blockers=1 `R9-behavior-drift`（warnings 2、infos 1） |
| `--demo t80-attack-speed` | **exit 2**；blockers=2 `R9-behavior-drift, R9-opt-in-required` |
| `--demo t80-pushaside` | **exit 2**；blockers=2 `R9-behavior-drift, R9-opt-in-required` |
| `--demo t80-hitstun` | **exit 2**；blockers=2 `R9-behavior-drift, R9-opt-in-required` |
| 自检 `scan-unverified-semantics.test.mjs` | **21/21 pass**（原 16 + t85 新增 5） |

**默认模型统计（实测 `t87-behavior.json`）**：
- `monster.moveSpeed`：total 1052、drift 0、zeroLift 0、overDash 0、stepOverStop 0、maxStep 2.1≤12、clampPresent true、current/legacy 51/126/126、ratioRange 1..1。
- `monster.attackSpeed`：total 1052、drift 0、invalidSamples 0、profilePolicy `legacy`、explicitOptIn false、policiesSeen `[legacy]`、defaultPolicyReplacementSamples 0；windup 220、total 520、cooldown min/median/max 277.5/1387.5/6475（与 legacy 一致）、ratioRange 1..1。
- `monster.hitReaction`：total **2537**（真实 atk pushAside>0；counts atkTotal 3570/kbPositive 2537/kbZero 330/kbNeg 48）、drift 0、helperOk true、profilePolicy `reaction`、explicitOptIn false、policiesSeen `[reaction]`、**pushAppliedSamples 0**、current/legacy 400..800、ratioRange 1..1；optIn 对照：min 3.6/max 25560/median 360，optInDrift 1924（75.84%，仅对照、默认不生效）。
- `monster.hitstun`：total 292、drift 0、helperOk true、profilePolicy `pc-evidence`、explicitOptIn false、policiesSeen `[pc-evidence]`、current 199..199、ratioRange 1..1；optIn 对照 220..520（241 漂移 82.5%，仅对照）。
- `sanity`（R10）9 项：monsterMaxHp 800（190..146013）、monsterAttackDamage 8（17..564）、attackDelayMs 495（300..7000）、monsterReachPx 2（72..180）、**monsterHitstunMs 292（199..199，path=current-default，policy=pc-evidence，hitStopRaw=60）**、skillMultiplier 3013（0..1000）、skillCooldownMs 300（0..200000）、skillMpCost（outOfRange 0）等 —— **全部 outOfRange 0**。

**R9-opt-in-required 可绕过性核对**：
- 默认 behavior-models.json 的 `physicsProfile` 只有 `{module, id}`，**不含 `policyOverrides`**（grep 确认）；helper 的 `profilePolicies` 取自真实 `loadPhysicsProfile('ch12')` 解析后的 `lineA.pushAsidePolicy/hitRecoveryPolicy`（= reaction/pc-evidence），`A12_BASELINE_PROFILE.monster.attackSpeed.scalePolicy` = legacy。→ 默认 `explicitOptIn=false`。
- `defaultPolicyReplacements` 判定对 undefined/null policy 也会命中（`policy !== expected`），对 hitReaction 额外含 `pushApplied===true` → 不存在「策略字段缺失即漏报」。
- 唯一软通道是 helper 的测试钩子 `physicsProfile.policyOverrides`（见 R8-L3）：若有人把它写进 behavior-models.json，`profilePolicies` 会在 overrides 之后读取 → `explicitOptIn=true` → 仅 INFO。默认未启用，属门禁配置可信根层面的说明项。
- 旧 `--demo t48` 仍命中 `R9-behavior-drift`（未因新模型放宽/失效）。

---

## 5. F3（t86）—— 证据表登记

- **独立比对**（t86 备份 `%TEMP%\t86_audit\orig\pvf-semantics-evidence.json` vs 当前 `docs/audit/pvf-semantics-evidence.json`，`76c5e768…` 293,644 B）：
  - `entries`：old 140 / cur 140；**old140 deep-equal = true**（未改）。
  - `provisionalFallbacks.entries`：old 81 / cur 89；**old81 deep-equal = true**（旧 81 条逐字段未改），新增 8 条。
  - 新 8 条（全部 `evidenceLevel=provisional`、`profileStatus=absent`）：`ext:engine.lineA.hitRecoveryOutlierMaxMs`(20000)、`ext:engine.lineA.hitRecoveryDefaultPolicy`('pc-evidence')、`ext:engine.lineA.pushAsideSpeedPerUnit`(3.6)、`ext:engine.lineA.pushAsideDefaultPolicy`('reaction')、`ext:monster.attackSpeed.scalePolicy`('legacy')、`ext:t80.pushAside.reactionDefault`(0，runtime 登记)、`ext:t80.pushAside.legacyGoTimes3_6`(0，runtime)、`ext:t80.pushAside.negativeUnresolved`(0，runtime)。note 口径为「非 PC 事实；默认不消费 / 仅显式 opt-in 才用未实证公式；待实证」，与 t83/t84 实现一致。
  - `stats` 重算：`{verified 7, provisional 28, unverified 54}`、`{high 30, medium 39, low 20}` 与写入一致；`summary` 仍 140 条（79/30/19/12）。
  - 旧关键条目抽查：`monster.moveSpeed.toPxPerSec`(1)、`ext:monster.moveSpeed.legacyPerTickDivisor`(260) 仍在且数值未变。
- **主门禁（当前证据表 + 当前字节）**：默认 **exit 0** → `{blockers:0, warnings:0, infos:50, consumedSemantics:107, fallbacks:132, fallbackConsumed:40, codeMagic:913, commentMagic:419, ignoredHits:457}`；infos 构成 `47×INFO-fallback-key-not-in-evidence + 1×INFO-fallback-keys-with-no-static-consumer + 1×INFO-magic-numbers-summary + 1×INFO-source-files-not-in-scan-list`（**infos 50 未变**：该 INFO 只检查 `combat.ts PROVISIONAL_FALLBACKS` 的 132 键，T80 常量不在 combat.ts 回退表，故新增的 engine const/runtime 登记不改变该计数——t86 报告 §4.1 已解释，实测一致）；`--strict` exit 0；`--all-src` exit 0 → `infos 49`、`consumedSemantics 135`、`codeMagic 2570`、coverage **59/59、missing 0**；`--demo t49` exit 2 → `t49 blockers=2 (R1-unverified-used-as-behavior, R2-high-frequency-marker-restricts-gameplay)`、`coverage 99.98`、`t55 PASS`。
- **结论**：F3 关闭（登记完整、旧条目未动、等级/口径正确）。注：这些键是 engine const/runtime 登记，不在 `combat.ts PROVISIONAL_FALLBACKS`（t86 与 t84 已说明），主门禁不校验其与引擎常量的一致性——见 R8-L5（低，不阻断）。

---

## 6. Findings（低风险观察，不阻断 verdict=pass）

| ID | 级别 | 文件:行 | 观察 | 建议 |
|---|---|---|---|---|
| **R8-L1** | low | `docs/test/acceptance-matrix.md:327`（`c1d6683e…`，21:31:03） | CE-17 行仍是旧文案「t80 引擎层审计修复（…）：旧行为/旧 Go 回退 + 待 PC 实证」/旧 residual「SA2-06 |knockbackX|×3.6 沿用旧 Go 行为」；而 `combat-experience-status.mjs`（22:33:03）与 artifacts（22:37:21）已是新口径「默认 reaction 800/400、×3.6 仅 opt-in legacy-go-times-3.6」。matrix 未随 CE 刷新。 | test-engineer/captain 运行 `tools/gen-matrix.mjs`（或重生成 matrix）同步 CE-17 行与 10/17 表；不阻断（CE artifacts 已是新口径）。 |
| **R8-L2** | low | `web-client/src/dungeonEngine.ts:522` vs `physicsProfile.ts:152,334-338` | 引擎接受别名 `'web-go-times-3.6'`（手工赋值对象可用，t80 测试有断言），但 `LineAExtras` 类型与 `readPolicy` 白名单只允许 `'legacy-go-times-3.6'`；经 JSON 写别名会被判非法、告警并回退默认 `reaction`（安全方向）。`behavior-models.json` 的 `optIn.values` 却含该别名。 | 二选一：从引擎/模型去掉别名，或把别名纳入 `LineAExtras`/`readPolicy` 白名单并同步类型；另在文档注明「别名仅手改对象可达」。 |
| **R8-L3** | low | `web-client/scripts/audit/probe-t80-runtime.mjs:45-52`、`scan-behavior-drift.mjs:284-286,393-394,467-468` | helper 的 `config.physicsProfile.policyOverrides` 可在配置层覆盖 lineA policy（`profilePolicies` 在 overrides 之后读取）→ 若写入 behavior-models.json 会令 `explicitOptIn=true` 绕过 `R9-opt-in-required`。默认配置不含该键，正常不可触发。 | 限制该钩子仅在 `--demo`/测试环境生效（或删除）；在 t85 文档/policy 注明「门禁配置是可信根，policyOverrides 仅测试」。 |
| **R8-L4** | low | `web-client/tests/battle/t80-engine-audit.test.ts:202-…`、`web-client/src/data/physicsProfile.ts` | t80 的 T80-SA2-06 测试已改为断言默认 800/−4020/199 与 opt-in 108/360/1620/25560/−542/−1809/−8140/−128442、负值文案不含「0/缺失」——与 F1 新语义一致（合理重算，非抄 actual）；但别名断言走 `structuredClone` 手工赋值（与 R8-L2 同源）。 | 无需改测试；若按 R8-L2 调整别名，同步该断言。 |
| **R8-L5** | low | 主门禁 infos 统计（`scan-unverified-semantics.mjs` 未改，95b7b459） | t86 登记的 8 条 engine const/runtime 键不在 `combat.ts PROVISIONAL_FALLBACKS` → `INFO-fallback-key-not-in-evidence` 只查 combat.ts 的 132 键，主门禁 infos 50→50 不变；这 8 条只靠证据表/manual 校验与 t86 报告保障，门禁不会因「引擎常量与证据表不一致」报错。 | 后续可在门禁增加对 `T80_*` 常量 / `ext:t80.*` runtime 键与证据表 `provisionalFallbacks` 的对账（数据化），非本轮阻断。 |
| **R8-L6** | low（说明） | `web-client/core/sim/profiles/ch12.{profile,lineA}.json`、`docs/design/examples/a12-baseline.profile.json`、`docs/design/schemas/version-profile.schema.json` | t84 同步了 Go `go:embed` 副本与契约示例/schema：属 `tests/physics/physics.test.ts`「profile 数据同源」、`versionProfile.test`、t15 一致性强制，非越界；Go 侧 `json.Unmarshal`（`core/sim/profile.go`）非 strict（无 DisallowUnknownFields），新增 policy/scalePolicy 字段被忽略；`core.wasm` 仍 07:52:14 未重建，但 Go 内核不消费这些策略字段，wasm golden 5/1140/0 通过。 | 无需动作；若 Go 将来接入 policy，需重建 wasm 并同步 Go 结构体。 |

另：CE-16 residual 仍含旧句「t73 新键未在证据表逐键登记（…待 reverse-ai/补登记）」——t86 前 20:23 已补 t73 的 5 个 legacy 键（本轮 old81 含 legacy 4 + zeroNoMove），属 stale 文案；随 R8-L1 一并由 test-engineer 刷新 matrix 时处理（低，不阻断）。`decayEnabled=false` 纯函数返回 `reactionSpeed`（真实路径 `computeHitReaction` 已置 0，行为正确）——t80 既有语义，非本轮回归。

---

## 7. 独立重跑（本人复跑；cwd=`web-client`）

- `npx tsc --noEmit` → exit 0。
- 临时构建 `npx vite build --outDir %TEMP%\t87-build-480c55ca --emptyOutDir` → exit 0；与 tracked dist **6/6 IDENTICAL**（`index-CceF_ZJN.js` 736,625 `20e40a6f…`、`index-CoKsg9pB.css` 5,040、`pvfWorker-CrRJIPu0.js` 87,368、`index.html` 4,948、`wasm/core.wasm` 5,132,890、`wasm/wasm_exec.js` 16,992）。
- `npm run test:wasm` → 5 files / 1140 frames / 0 diff。
- `node --experimental-transform-types --test tests/data-pvf/*.test.ts` → **152/152**；`t84PolicyFields` 3/3。
- `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts` → **73/73**；`t84PolicyWiring` 5/5。
- 同上 `--test tests/physics/*.test.ts` → **47/47**；`t84LineAPolicyParse` 4/4。
- `node --test tests/baseline/{golden-fixtures,wasm-golden,dist-consistency}.test.mjs` → **14/14**（dist 与 22:22:36 重建一致）。
- integration 11/11、protocol 61/61、protocol-ui 32/32、acceptance **41/41**（含 21:14:25 同步的 t79/t80 旧断言）。
- `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs scripts/line-b/verify-config-fallbacks.mjs` → **39/39**。
- `node scripts/acceptance/run-acceptance.mjs --json %TEMP%\t87-acceptance.json` → **17/17 suites、358/358 tests、failed=0、skipped=0**（含 behavior-drift-gate、unverified-semantics-gate）。
- 主门禁：default exit 0（0/0/50）、strict exit 0、`--all-src` exit 0（59/59、infos 49）、`--demo t49` exit 2（R1+R2、99.98、t55 PASS）。
- 行为门禁：default/strict exit 0（0/0/0、models 4）；四个 demo exit 2（见 §4.2）；自检 **21/21**。
- artifacts（本人复跑后）：wiring `wiredTotal 57 / wiredOk 57 / legacyTotal 13 / legacyOk 13 / pendingTotal 9 / pendingStillOpen 9 / pendingUnexpectedlyFixed []`；d1 `verdict=passed`；room02 `passed 7/7`；CE `verdict=partial、passed=10/17`（CE-05/CE-16/CE-17 partial、CE-07 blocked；CE-17 文案已是 F1 口径）。
- 独立探针：`%TEMP%\t84-review-probe.mjs`（F2/F7/F6 + t83 引擎函数）；`%TEMP%\t87-probe-engine.mjs`（真实 `PvfDungeonEngine.damageSingleMonster` 默认/JSON opt-in 对照、F5 文案、SA2-07 21 条）。
- 证据表独立比对：`python`（`%TEMP%\t86_audit\orig\pvf-semantics-evidence.json` vs 当前）：old140/old81 deep-equal、+8 全 provisional、stats 重算一致。

---

## 8. 遗留（如实，不因本轮 pass 而消除）

- **未实证口径**：×3.6 仍是旧 Go 近似（仅显式 opt-in、默认不采用）；PC 真实 `[attack speed]` 语义/公式、怪物受击硬直公式（`hitStopRaw=60` 工具默认、`v2[4]` 来源未定位）、`.atk [push aside]` 消费点（t1 §11#9）仍未实证；`hitRecovery` 不参与 damage/down 有 sub_5062F0 伪代码依据但「怪物沿用玩家公式」未证实（t3 U6）。
- **t74**：已完成逆向——`.mob [move speed]` 直读 px/s 被反证（玩家 `.chr` 780~960 vs 实测 143 px/s），怪物基准速度/搬运点未定位（still-unresolved）；`69.2/126` 仅旧 Web 历史包络，**不是 PC 事实**；`mob.move_speed` 仍 unverified；CE-16 保持 partial。
- **历史遗留未回归**：SA2-08..20 未做；B-11/B-12/B-13、E-06/B-21 未做；B-07/B-08 仅登记告警（15 处矩形/15 处字面量）；B-05/E-13 仍 provisional；A-07/A-10/A-13、B-14..B-22、E-01..E-14（P2）；Boss 房/翻牌/受击硬直连续帧未达；真实 A5 未做；浏览器端到端录屏级验证未做（本轮只做 node 探针与测试/门禁）。
- **文档同步待办**：`acceptance-matrix.md` CE-17 旧文案（R8-L1）与 CE-16 stale 句；`t86` 报告标 in_progress（证据表已落盘，报告 22:29:04 已写，任务状态需 captain 确认）。
- **自动产物**：本人复跑重写 `scripts/acceptance/artifacts/*.json` 与 `scripts/audit/reports/*`；未改产品源码/测试/dist/scripts。

---

## 9. 给 captain 的建议

1. 接受 round-8 verdict=pass；把 t83/t84/t85/t86 的结论与 `round-8.md` 归档；t86 任务状态可据其报告/证据表落盘更新为 completed。
2. 不阻断遗留：让 test-engineer 重生成 `acceptance-matrix.md`（CE-17 新文案 + CE-16 stale 句），并把 R8-L1~L3 作为低优先级清理（别名一致性、helper 的 `policyOverrides` 限制）。
3. 口径保持：默认 reaction 800/400 + 199ms 是「已实证/工具默认基线」，不是 PC 全貌；×3.6/web-formula/divide 仅 opt-in；不得写「速度/攻速/硬直公式已证正确」；CE-05/16/17 继续 partial。
4. 后续如继续逆向：优先 `.atk [push aside]` 消费点（§11#9）、怪物 `hitRecovery` 公式、`attack speed` 语义；取得证据后只改 profile/证据表/行为模型，不改默认回退。

---

## 10. 复现命令（cwd=`web-client`）

```powershell
npx tsc --noEmit
npx vite build --outDir $env:TEMP\t87-build-480c55ca --emptyOutDir
node --experimental-transform-types --test tests/data-pvf/*.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/*.test.ts
node --test tests/baseline/golden-fixtures.test.mjs tests/baseline/wasm-golden.test.mjs tests/baseline/dist-consistency.test.mjs
node --experimental-transform-types --import ./tests-integration/ts-resolve-hook.mjs --test tests-integration/*.test.ts
node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test tests-protocol/*.test.ts
node --experimental-transform-types --import ./tests-protocol-ui/ts-resolve-hook.mjs --test tests-protocol-ui/*.test.ts
node --experimental-transform-types --import ./tests/acceptance/ts-resolve-hook.mjs --test tests/acceptance/*.test.ts
node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs scripts/line-b/verify-config-fallbacks.mjs
node scripts/acceptance/run-acceptance.mjs --json $env:TEMP\t87-acceptance.json
node scripts/audit/scan-unverified-semantics.mjs --out $env:TEMP\t84-review-gate.json
node scripts/audit/scan-unverified-semantics.mjs --strict --out $env:TEMP\t87-gate-strict.json
node scripts/audit/scan-unverified-semantics.mjs --all-src --out $env:TEMP\t87-all-src.json
node scripts/audit/scan-unverified-semantics.mjs --demo t49 --out $env:TEMP\t87-demo-t49.json
node scripts/audit/scan-behavior-drift.mjs --out $env:TEMP\t87-behavior.json --quiet
node scripts/audit/scan-behavior-drift.mjs --strict --out $env:TEMP\t87-behavior-strict.json --quiet
node scripts/audit/scan-behavior-drift.mjs --demo t48 --out $env:TEMP\t87-demo-t48.json --quiet
node scripts/audit/scan-behavior-drift.mjs --demo t80-attack-speed --out $env:TEMP\t87-demo-t80-attack-speed.json --quiet
node scripts/audit/scan-behavior-drift.mjs --demo t80-pushaside --out $env:TEMP\t87-demo-t80-pushaside.json --quiet
node scripts/audit/scan-behavior-drift.mjs --demo t80-hitstun --out $env:TEMP\t87-demo-t80-hitstun.json --quiet
node --test scripts/audit/scan-unverified-semantics.test.mjs
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs $env:TEMP\t84-review-probe.mjs
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs $env:TEMP\t87-probe-engine.mjs
```
