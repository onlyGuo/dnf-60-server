# t76 行为漂移 / 量级巡检门禁升级（验证记录）

> 任务：t76（architect，attempt `a1d97c75-81ae-4947-8ef1-dd99346bdf79`）。写范围：`web-client/scripts/audit/**`、`docs/design/unverified-semantics-policy.md`、`docs/review/checklists/unverified-semantics.md`、`docs/design/web-parity-plan.md`（§9 #16 等；t11 verdict 不变）、`docs/verify/line-b/**`。**未改产品源码、产品测试、`web-client/tests/**`、`scripts/acceptance/**`、`docs/test/acceptance-matrix.md`、dist、Java、game-files/ch12。**
>
> 背景（用户 2027-01-01 19:52）：「全盘自动扫描自检、自动发现并修，不要一点一点测试再提给你」。起因：t48 把怪物速度从旧 Web `clamp(moveSpeed/260,0.85,2.1) px/tick`（goblin 300 → 69.23 px/s）改成 `moveSpeed px/s`（300，4.33×）；t65 只加了 provisional 告警/登记；t67 收窄后 `warnings=0`、`--strict exit 0` 放行——**「已告警登记」≠「行为正确/已校准」**。t76 把「未实证值带告警却直接决定行为」做成自动检查，不再以 warnings=0 当通过。
>
> **快照说明**：t76 运行期间 t73/t74/t75/t78/t79 仍在推进产品/证据表（t74 20:30 更新 `docs/audit/pvf-semantics-evidence.json` 140 条、回退表 81 条；t79 20:4x 修 `mobDefaults.resolveMobDefaults` 0 值被当缺失 与 `resolveCooldown` 旧 clamp；`mobDefaults.ts` mtime 20:41:58）。本记录数字以 **2027-01-01 20:57 快照**为准；`unverified-semantics-report.json` 里 `generatedAt` 可查精确时间；再跑如有漂移属产品字节变化，不属回归。

## 1. 结论

- **新增规则 R9（行为漂移）**：在独立门禁 `web-client/scripts/audit/scan-behavior-drift.mjs` 中**用真实 PVF 数据 + 当前实现 + A12 profile 动态探针**，与旧 Web 参考行为（回退表 `legacy*` 键 / `behavior-models.json`）比较；**即使有 warnings/fallbackUsed 也报 blocker**。
  - `--demo t48`（复现 t48 旧形态：`moveSpeedPxPerSec = speedRaw * toPx.value`，toPx 回退 1.0 仅告警、旧 clamp 被移除）→ **exit 2、BLOCKED**：993/1052（94.4%）样本量级差 > 1.5×，ratio 1.96..15.87，最大 2000 px/s（旧 126），max step 33.3 px/tick（停步阈值 12），超玩家 dash×1.5 有 877 样本。
  - **t73 修复后的实际代码 → PASS**：`exit 0`、`blockers=0`、`warnings=0`；drift 0/1052（ratio 1.0 = 旧 Web 包络）、zeroLift 0、overDash 0、stepOverStop 0（max 2.1 px/tick ≤ 停步 12/6）、clampPresent true、pipelineApplied true。
- **新增规则 R10（量级 sanity 巡检）**：真实 `.mob/.skl` 数据 + 当前实现 → 8 项探针（HP / 怪物伤害 / attackDelay / reach / hitstun / 技能倍率 / 冷却 / MP），当前全部 `outOfRange=0`。越界 → warning（`--strict` exit 2），**不以「已告警」豁免**。
- **t49/t55 既有行为不退化**：`--demo t49` exit 2（R1+R2，coverage 99.98%，t55 PASS）；种子表 `--demo t49` 同样 BLOCK。
- **扫描盲区关闭（R5-04）**：`DEFAULT_SRC_FILES`/`DEFAULT_SCAN_FILES` 纳入 `greedGrid.ts`/`mobDefaults.ts`/`physicsProfile.ts`/`pvfCatalog.ts`/`pvfTooltip.ts`（t75 指出的 4 个 + pvfTooltip）；报告新增 `coverage`（discovered 59 / scanned 14 / missing 45）与 `INFO-source-files-not-in-scan-list` finding；`--all-src` 全量 59/59 `missing=0`，exit 0、warnings 0（耗时 ~21s）。`.stk` 范围外真实读取（如 `pm.usableJobs`）不再静默 ignored → 计为消费（`scopeOutside:true`）并报 `R5-stk-field-read-outside-evidence-scope` warning；同名撞车（`spec?.coolTimeMs`、`spec?.usablePeriod`）仍 ignored。
- **自检**：`node --test web-client/scripts/audit/scan-unverified-semantics.test.mjs` → **16 tests / 16 pass / 0 fail**（原 11 项 + t76 新增 5 项；耗时 ~100s，含两次全量扫描）。
- **给 test-engineer 可接入命令/ JSON**（见 §8）。

## 2. 新规则 / 阈值与设计理由

### 2.1 R9-behavior-drift（blocker）

| 项 | 值 | 说明 |
|---|---|---|
| 数据源 | `analysis/pvf/params/mob.json` | 1,135 个 .mob；1,052 有 `moveSpeed`（数组取首值）；1,986 个值（含 118 个 0） |
| 当前实现 | `resolveMonsterProgression`（经 `mobDefaults.resolveMobDefaults` 真实管线） | `pipelineApplied=true`；t75 SA2-01：`moveSpeed=0` 曾被 `raw!==0` 当缺失→300→69.23；t79 已修（`resolveMobDefaults({moveSpeed:0})` → 0） |
| 旧 Web 参考 | `clamp(raw/260, 0.85, 2.1) px/tick × tickHz(60)` | 回退表 `ext:monster.moveSpeed.legacyPerTick{Divisor,Min,Max}`；t74：`.mob [move speed]` 原值写入 `+0x62C/+0x634` 无缩放，但怪物基准速度表未定位 → `mob.move_speed` 仍 **unverified**；legacy 包络是「旧 Web 行为」不是 PC 事实 |
| 漂移阈值 | `driftRatio=1.5`；`driftMinSamples=5`；`driftMinFraction=0.10` | t48 旧形态 4.33×（goblin 300 vs 69.23）；阈值 1.5 给正常量级波动留余量，t73 回退包络后 ratio=1.0 |
| 校准豁免 | `profile.monster.moveSpeed.toPxPerSec.status==='verified'` 且数值 | A12 profile 该系数 = `{status:'unverified', value:null}` → 不豁免；必须 verified/before-after 校准证据 |

判定：`drift` 样本（`raw>0` 且 `ratio>1.5` 或 `<1/1.5`）数 ≥ `driftMinSamples(5)` 且占比 ≥ `driftMinFraction(10%)` → **R9-behavior-drift blocker**。**即使样本带 `warnings`/`fallbackUsed`（t48 仅告警）也判 blocker**（test 已断言「带告警/登记的样本仍 blocker」）。

### 2.2 R9 其它子规则

- **R9-zero-lift（blocker）**：`raw moveSpeed<=0` 的怪经真实管线后当前速度 >0 → blocker。当前：`zeroLiftSamples=0`（t79 已修 `mobDefaults` 0 值；`resolveMonsterProgression(profile,{moveSpeed:0})` → `non-positive-zero`）。
- **R9-step-exceeds-stop（warning）**：每 tick 步长 = px/s ÷ tickHz；> 停步 `moveStopDxPx`=12（`maxStepPerTickVsStopDx=1.0`）且实现无 `clampMonsterChaseStep` 截断 → warning。t73 实际：max 2.1 ≤ 12、`clampMonsterChaseStep` 在决定分支使用（`clampPresent=true`）→ 0。t48 旧形态：514 样本超、max 33.3、clamp 检测按去注释代码 → false。
- **R9-speed-vs-player-dash（warning）**：`px/s > 玩家 dash 286 × 1.5 = 429`；t73 实际 max 126 → 0；t48 旧形态 877 样本（max 2000）。
- 另记录 `INFO-move-speed-mode`（当前模式 vs 期望默认 `legacy-envelope-fallback`）。

### 2.3 R10 量级 sanity（真实数据 + 当前实现 + A12 profile）

| 探针 id | 标签/数据 | 样本 | 范围 | 当前 min..max | 越界 |
|---|---|---:|---|---|---:|
| `monsterMaxHp` | 真实 .mob level/HP MAX 抽样 200×4 roles | 800 | 1..1,000,000 | 190..146,013 | 0 |
| `monsterAttackDamage` | level 1/20/40/60 × difficulty 0/4 | 8 | 1..100,000 | 17..564 | 0 |
| `attackDelayMs` | 真实 .mob attackDelay + 缺省回退 | 495 | 100..60,000 | 300..7,000 | 0 |
| `monsterReachPx` | melee/ranged 回退 72/180 | 2 | 20..600 | 72..180 | 0 |
| `monsterHitstunMs` | 真实 .mob hitRecovery 抽样 300 + 缺省 | 292 | 0..5,000 | 220..520 | 0 |
| `skillMultiplier` | 真实 .skl levelInfo 行抽样 ≤3000 | 3,013 | 0..1,000 | 0..1,000 | 0（0 为合法数据行，曾按 0.0001 下限误报 46 条，已把下限改 0） |
| `skillCooldownMs` | 真实 .skl [cool time] | 300 | 0..200,000 | 0..200,000 | 0（t79 取消旧 25,000 clamp；阈值按真实数据域改 200,000） |
| `skillMpCost` | 真实 .skl [consume mp] | 341 | 0..100,000 | 0..1,800 | 0 |

说明：`skillCooldownMs` 在 t79 之前 resolveCooldown 把 >25,000 夹到 25,000（t75 SA2-04），阈值 0..25,000 会「通过」从而掩盖截断；t79 改成默认不钳制后真实值 0..200,000 出现，阈值也随之改为 0..200,000 以反映数据域。这些探针**不会因为已告警而跳过**。

### 2.4 模型配置（数据驱动）

`web-client/scripts/audit/behavior-models.json`（t76 新增）：`thresholds`、`data`、`profile`（`A12_BASELINE_PROFILE`）、`models[].legacy`（按回退表键取 divisor/min/max + tickHz）、`models[].current`（module/export/字段/pipeline）、`unverifiedCoefKeys`、`sanity`（stop dx/dy、dash/walk 来源、clamp token）、`probes`（各量级范围）。

## 3. 反例 / 回归证据

**t48 旧形态 demo（`--demo t48`，夹具 `fixtures/t48-move-speed-legacy-direct.ts`）**：

```
exit=2
[BLOCKER R9-behavior-drift] 行为漂移：.mob [move speed] 怪物移动速度（px/s）——当前实现与旧 Web 参考行为量级相差 > 1.5×（993/1052 样本，占 94.4%）；即使有告警/登记也不能放行，必须回退旧行为或提供校准证据（before/after 数值+来源）
[WARN R9-speed-vs-player-dash] 怪物速度超过玩家 dash（286 px/s）× 1.5：877 个样本（最大 2000.0 px/s）
[WARN R9-step-exceeds-stop] ... 每 tick 步长 > 停步阈值且实现未发现 clampMonsterChaseStep 截断：514 个样本
model 样本=1052 当前 px/s min/median/max=100/750/2000 旧参考=51/126/126 ratioRange={min:1.9608,max:15.873}
drift=993/1052（94.4%）zeroLift=0 step>stop=514 clamp=false tickHz=60 legacy 260/0.85/2.1 coefStatus=unverified
```

（夹具等价片段复现 t48 的 `moveSpeedPxPerSec = speedRaw * toPx`、toPx 回退 1.0 + warnings.push/fallbackUsed、旧 clamp 被移除；接口与 `resolveMonsterProgression` 同形。）

**t73 修复后的实际代码（默认，t65/t66/t73/t78/t79 字节）**：

```
exit=0；blockers=0 warnings=0 infos=0
model 样本=1052 当前 px/s min/median/max=51/126/126 旧参考=51/126/126 ratioRange={min:1,max:1}
drift=0/1052（0.0%）zeroLift=0 overDash=0 step>stop=0 clamp=true pipeline=true tickHz=60 legacy 260/0.85/2.1 coefStatus=unverified
maxStepPerTickPx=2.1；walk=143 dash=286 stopDx=12 stopDy=6
```

**t49 `[fixed]` / t55 诊断回归**：`--demo t49` 默认读权威表 → exit 2、`t49.verdict=BLOCKED`、R1+R2 双报、coverage 99.98%（`highFrequency.flags` 16,219/16,222）、t55 PASS；种子表 `--evidence docs/design/examples/… --demo t49` 同样 BLOCKED。原 11 项自检全过。

## 4. 扫描覆盖 / 盲区关闭

- **范围**：`scan-unverified-semantics.mjs` 默认扫描清单 = 原 9 文件 + `greedGrid.ts`、`mobDefaults.ts`、`physicsProfile.ts`、`pvfCatalog.ts`、`pvfTooltip.ts`（14 文件）；回退键 B 项扫描 `discoverSrcFiles(root)` 全量（空目录回退核心集合）。报告 `coverage: {discovered:59, scanned:14, missing:45}`；未在清单内的 45 个源文件以 `INFO-source-files-not-in-scan-list` finding 列出（不阻断）。
- **全量开关**：`--all-src` → 59/59，`missing=[]`；实测 exit 0、blockers 0、warnings 0、`consumedSemantics=135`、`infos=49`、`fallbacks=132`、`fallbackConsumed=40`、`codeMagic=2569`、`commentMagic=567`、`ignoredHits=1146`（耗时 ~21s）。
- **`.stk` 作用域盲区（t75/R5-04、t72 SC-02）**：`stkScopeFiles` 仍按证据 `web.parse/web.consume` 收窄同名撞车；但范围外的**显式 stackable 对象成员读取**（`pm.usableJobs`、`stk.*`、`stackable.*`、`stack.*`）现在计为消费（`scopeOutside:true`）并报 `R5-stk-field-read-outside-evidence-scope` warning（此前静默 ignored）。测试：临时根 `probe.ts` 的 `const j = pm.usableJobs` → warning 1 条、consumed 含 `stk.usable_job` scopeOutside；`spec?.usablePeriod` → 不报 warning、仍 ignored。
- **新发现的未登记回退键（如实）**：默认扫描纳入 5 个盲区文件后，`INFO-fallback-key-not-in-evidence` 从 16 → **47**（+31）：`ext:physics.lineA.*` 19（`physicsProfile.ts`）、`ext:mob.*` 10（`mobDefaults.ts`）、`ext:monster.*` 6（`monsterAi.ts`）、`ext:consumable.*` 4、`ext:combat.skillSeries.*` 等 4、`ext:map.greed*` 2（`greedGrid.ts`）、`ext:player.melee.verticalTolerancePx` 1、`ext:monster.reachPx.aniScale` 1；无消费者键 5 个（`atk.hitInfo.unconfirmed`、`ext:physics.lineA.{attackFallbacks,hitboxes,input,floatRandom}`）。t74 已补 t73 的 5 键（回退表登记 76→81、`registered=true` 81 / `false` 51），未登记 47 均为 t65/t66 新增 `ext:*` 缺口——需 t57/后续复审补登记（不阻断，但如实计数）。
- **`stripSource` 修复**：跨行模板字符串状态改为行内（t58 口径）——此前未配对反引号使 `scriptParser.ts:194`（JSDoc 注释）被误判为 `atk.push_aside` 的 `read`（t76 全量扫描暴露）；修复后不再命中。

## 5. 当前主门禁基线（20:57 快照；t74 表）

```
evidenceFile=docs/audit/pvf-semantics-evidence.json（140 条；回退表登记 81 键）
blockers=0 warnings=0 infos=50
  infos: 47 INFO-fallback-key-not-in-evidence（见 §4）+ 1 no-static-consumer（5 键）+ 1 magic 汇总 + 1 source-files-not-in-scan-list
consumedSemantics=107（parse-definition 30 / diagnostic 16 / assignment 21 / read 40）
fallbacks=132 fallbackConsumed=40 codeMagic=912 commentMagic=405 ignoredHits=457
coverage: discovered=59 scanned=14 missing=45
--strict exit 0
```

与 t67 基线（`blockers=0 warnings=0 infos=18 consumed=75 fallbacks=127`）差异来自：t74 证据表回退键 76→81 与 `mob.move_speed` 范围更新、t65/t66/t73/t79 产品字节、默认扫描清单 9→14 文件、`stripSource` 修复。`--all-src` 全量见 §4。

## 6. 与 t75 清单对齐（`docs/audit/self-audit-2.json`，20:20/20:30 版，20 条 autoRules）

| t75 autoRule | 当前自动化情况 |
|---|---|
| AR-01 RAW_ZERO_MOVE_UNSWALLOWED（0 速被 mobDefaults 吞 → 59 只 fail） | **已自动**：真实管线探针 `pipelineApplied=true` → `zeroLiftSamples`；t79 修复后 = 0（测试断言） |
| AR-02 MONSTER_ATTACK_SPEED_SCALE_MAGNITUDE（740/1052 attackSpeed<1000 → windup/total/attackDelay 被放慢） | **部分**：`attackDelayMs` 探针（真实 .mob attackDelay 300..7000）覆盖量级；未按 attackSpeed 分布对比放大倍数 → 人工/后续 |
| AR-03 MOVE_SPEED_ENVELOPE_SATURATION（75.5% 封顶 126） | **已自动（清单）**：模型 stats 显示 legacy 包络 126 与 ratio=1.0；旧 Web 行为不属漂移（info） |
| AR-04 SKILL_COOLDOWN_CLAMP（119/300 被 25000 夹） | **已自动**：`skillCooldownMs` 探针覆盖真实 0..200000；t79 取消 clamp 后 0 越界 |
| AR-05 HIT_RECOVERY_NOT_USED_FOR_DAMAGE_DOWN | 人工/逆向（引擎硬直分支行为） |
| AR-06 PUSH_ASIDE_UNUSED | 人工/逆向（`damageSingleMonster` 入参未用） |
| AR-07 LINEA_WARN_UNREACHABLE | 人工（可达性治理） |
| AR-08 HP_FORMULA_MAGNITUDE | **部分**：`monsterMaxHp` 范围 sanity（190..146013）；未与真实 HP MAX 绝对值对比 |
| AR-09 MONSTER_DAMAGE_FORMULA_TABLE | **部分**：`monsterAttackDamage` 范围 sanity（17..564） |
| AR-10 COMPUTE_DAMAGE_ATK_NOT_PASSED | 人工（调用链） |
| AR-11 DAMAGE_ROLL_PROFILE_UNDEFINED | 人工 |
| AR-12 WEAPON_MUL_NOT_PASSED | 人工 |
| AR-13 SKILL_LITERAL_COUNTS | 人工（字面量计数，t57 类） |
| AR-14 RAW_ZERO_ATKSPEED_HITRECOVERY | 部分（同 AR-01 家族；未单列探针） |
| AR-15 MOB_OUTLIER_VALUES | 部分（sanity range 捕获极端值） |
| AR-16 LEARNED_SKILL_BYPASS | 人工 |
| AR-17 VERIFIED_COEF_UNUSED | 人工 |
| AR-18 AI_SCRIPT_NOT_LOADED | 人工/逆向 |
| AR-19 LEFTOVER_DATA_CONSUMERS | 部分（扫描清单全量覆盖含新增消费点，回退键 INFO 47） |
| AR-20 T57_FIX_REGRESSION_GUARD | 部分（t49/t55 反例回归、自检 16 项） |

> t75 的 20 条 finding（SA2-01..20）中，t76 自动可测的是「量级/漂移/0 值/冷却截断」类；hitRecovery 未参与硬直、pushAside 未用、computeDamage 未传 .atk、weaponMul 未传、.ai 未接、字面量计数等仍依赖 t75 的人工/逆向复核与后续修复任务（t80+）。t76 报告脚本会实时读取 `docs/audit/self-audit-2.json` 存在性（未强耦合）。

## 7. 未覆盖 / 遗留（只能人工或逆向）

- R9 行为模型目前只覆盖 `monster.moveSpeed`（t48 事故模型）；其它「未实证公式替换旧行为」候选（attackSpeed÷scale 放大、windup/total 固定、HP/伤害公式、技能倍率字面量、hitstun 公式等）需要各自定义 legacy 参考与阈值，t75 的 autoRules/后续 t80+ 可逐个加入 `behavior-models.json`。
- R10 sanity 是「范围越界」检查，不是「语义正确」证明：HP/伤害公式与真实数据域的关系、hitRecovery 在 damage/down 分支不参与、pushAside 未用、子弹/矩形/冷却字面量等仍只能人工/逆向。
- R9 的校准豁免只认 `profile` 系数 `verified`；证据表 before/after 校准证据目前无字段，后续可在证据条目加 `calibration` 并扩展 loadEvidence/behavior 脚本（接口已留）。
- 默认清单仍 14 文件（45 个源文件仅 info 列出）；`--all-src` 全量 59/59 已可用但未设为默认（耗时 21s vs 13s）；t75 新发现文件若出现需加入 DEFAULT 或使用 `--all-src`/INFO finding 可见。
- `.stk` 作用域外真实读取只在显式 `pm./stk./stackable./stack.` 接收者时被计入/告警；普通 `src.*` 在范围外仍按同名撞车 ignored（自检 t67 的 `.stk` 范围用例保持通过）。
- `behavior-models.json` 的 thresholds 是可调参数；改动阈值须在复审记录注明理由与校准证据（policy §5.8/§9）。

## 8. 复跑命令 / 退出码（2027-01-01 20:57 快照）

```powershell
# 主门禁（语义 + 覆盖）
node web-client/scripts/audit/scan-unverified-semantics.mjs --out web-client/scripts/audit/reports/unverified-semantics-report.json --quiet   # exit 0
node web-client/scripts/audit/scan-unverified-semantics.mjs --all-src --out web-client/scripts/audit/reports/unverified-semantics-report-all.json --quiet  # exit 0（59/59）
node web-client/scripts/audit/scan-unverified-semantics.mjs --strict --quiet                                                               # exit 0
node web-client/scripts/audit/scan-unverified-semantics.mjs --demo t49 --out web-client/scripts/audit/reports/demo-t49.json --quiet          # exit 2（R1+R2；t55 PASS）
# 行为漂移 + 量级巡检门禁（test-engineer 接入）
node web-client/scripts/audit/scan-behavior-drift.mjs --out web-client/scripts/audit/reports/behavior-drift-report.json --quiet              # exit 0（blockers 0 warnings 0）
node web-client/scripts/audit/scan-behavior-drift.mjs --strict --json --out web-client/scripts/audit/reports/behavior-drift-report.json    # --strict exit 0（无 warning）
node web-client/scripts/audit/scan-behavior-drift.mjs --demo t48 --out web-client/scripts/audit/reports/demo-t48.json                        # exit 2（R9-behavior-drift BLOCK）
# 自检（原 11 项 + 新增 5 项）
node --test web-client/scripts/audit/scan-unverified-semantics.test.mjs                                                                     # 16/16 pass
```

验收期望态（test-engineer）：主门禁 `blockers=0 warnings=0 infos=50`（t76 快照；infos 数值随证据表补充而变）、`--strict exit 0`；`--demo t49` exit 2 R1+R2 + t55 PASS；行为门禁 `blockers=0 warnings=0`（`--strict exit 0`）；`--demo t48` exit 2 R9；自检 16/16。

## 9. 工件

- 脚本：`web-client/scripts/audit/scan-behavior-drift.mjs`、`behavior-models.json`、`scan-scope.mjs`、`fixtures/t48-move-speed-legacy-direct.ts`；修改 `scan-unverified-semantics.mjs`、`scan-unverified-semantics.test.mjs`。
- 报告：`reports/unverified-semantics-report.json`、`unverified-semantics-summary.txt`、`demo-t49.json/.txt`、**`behavior-drift-report.json`、`behavior-drift-summary.txt`、`demo-t48.json`**。
- 快照：`docs/verify/line-b/evidence/t76-{authority-scan,demo-t49,behavior-drift,demo-t48,all-src-scan}.json`。
- 文档：policy §3 R9/R10、§5.8、§7（16 项）、§8 历史；checklist G1–G5/U11；`web-parity-plan.md` §9 #16 追加 t76（t11 verdict 不变）。
