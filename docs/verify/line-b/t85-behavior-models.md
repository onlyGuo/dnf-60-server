# t85 行为门禁补全：attackSpeed / hitReaction / hitstun 模型 + R9 opt-in 子规则 + R10 hitstun 当前默认路径（验证记录）

> 任务：t85（architect，attempt `1697522a-dc3b-4b94-8993-7acbb76a6dd5`）。来源：t81 round-7 复审（`docs/review/battle-feel/round-7.md`）**F4（medium）**——行为门禁只覆盖 `monster.moveSpeed` 一个模型，t80 两处大变更门禁 0 检出：① 攻击动作时长/冷却 ÷attackSpeedScale（goblin 400：550/1300 → 220/520；740/1,052 只攻速<1000 的怪受影响）；② 受击初速 reaction 800 → push aside×3.6 得 108（7.4×）/ 最大 25,560；且 R10 hitstun 探针仍调旧公式 `resolveMonsterHitstunMs`（220..560）而非当前默认 199ms 的 `computeHitReaction`/`resolveT80MonsterHitstun`。t76 §7 自认的盲区必须关闭。
>
> 写范围：`web-client/scripts/audit/**`、`docs/design/unverified-semantics-policy.md`、`docs/review/checklists/unverified-semantics.md`、`docs/design/web-parity-plan.md`（t11 verdict 不变）、`docs/verify/line-b/**`。**未改产品源码、产品测试、`web-client/tests/**`、`scripts/acceptance/**`、`docs/test/acceptance-matrix.md`、dist、Java、game-files/ch12。**
>
> **快照说明**：本记录数字以 **2027-01-01 22:12 快照**为准（行为门禁 `generatedAt=2027-01-01T14:12:27Z`）；t86 证据表更新后 22:30–22:33 复核数字完全一致，`docs/verify/line-b/evidence/t85-*.json` 已刷新为 22:33 复核版（行为门禁 `generatedAt=2027-01-01T14:33:01Z`、主门禁 `14:33:39Z`）。快照时 t83 已 `completed`（dungeonEngine.ts mtime 21:50:09），t84 任务尚 `in_progress` 但其字段已于 21:56 落盘：`loadPhysicsProfile('ch12').lineA.pushAsidePolicy='reaction'`、`hitRecoveryPolicy='pc-evidence'`、`A12_BASELINE_PROFILE.monster.attackSpeed.scalePolicy='legacy'`（`physicsProfile.ts` 21:56:02、`profiles.ts` 21:56:28、`profileData.ts` 21:56:42）。**22:19 复核：t83/t84 均已 `completed`，上述产品文件 mtime 未再变化；复跑行为门禁 exit 0、四模型 drift 全 0、`helper.profilePolicies` 仍为 reaction/pc-evidence、主门禁计数与快照一致（infos=50、codeMagic=913），结论不变。** 22:30–22:33 二次复核：**t86 已更新证据表** `docs/audit/pvf-semantics-evidence.json`（updatedAt 2027-01-01 22:35、293,644 B；`provisionalFallbacks.entries` 81→**89**，新增 8 条全部为 t80/t83/t84 的 engine const/policy/runtime 登记——`ext:engine.lineA.hitRecoveryOutlierMaxMs`(20000)、`ext:engine.lineA.hitRecoveryDefaultPolicy`(pc-evidence)、`ext:engine.lineA.pushAsideSpeedPerUnit`(3.6)、`ext:engine.lineA.pushAsideDefaultPolicy`(reaction)、`ext:monster.attackSpeed.scalePolicy`(legacy)、`ext:t80.pushAside.reactionDefault`/`legacyGoTimes3_6`/`negativeUnresolved`；非 combat.ts PROVISIONAL_FALLBACKS 键）。**复核结果：主门禁数字全不变**——`infos=50`（仍 47 条 `INFO-fallback-key-not-in-evidence`，新增 8 条不覆盖 combat 回退键，T80 info 0）、`fallbacks=132`、`fallbackConsumed=40`、`consumedSemantics=107`、`codeMagic=913`、`commentMagic=419`、`ignoredHits=457`、`coverage 59/14/45`、`provisionalFallbacks` 报告分节 132 键（registered=true 81 / false 51）；行为门禁 `exit 0`、`summary={blockers:0,warnings:0,infos:0,models:4}`、四模型 drift 全 0、`--strict` exit 0；`--all-src` 59/59（infos=49、consumed=135、codeMagic=2570、commentMagic=581、ignoredHits=1147）；`--demo t49` exit 2（R1+R2、99.98%、t55 PASS）。证据表变更不触发 t85 任何规则（t85 只读 `analysis/pvf/params/*.json` 行为数据 + 产品模块，不依赖证据表条目数）。t84 字段为 undefined 时门禁读运行时输出策略（代码默认），不会误报。

## 1. 结论

- **新增三个行为模型（数据驱动 `behavior-models.json` schemaVersion 1.1）**：`monster.attackSpeed`、`monster.hitReaction`、`monster.hitstun`；`scan-behavior-drift.mjs` 按 `kind` 泛化（`move-speed` 原逻辑保留），输出 `models` 4 项。
- **新增 R9 子规则「回退必须显式 opt-in」**（policy §3/§5.8）：默认路径出现未实证公式替换（策略 ≠ `expectedDefaultPolicy`，或 hitReaction `pushApplied=true`）且 profile 未显式 opt-in → **`R9-opt-in-required` blocker**；profile 显式 opt-in（`monster.attackSpeed.scalePolicy='divide'` / `lineA.pushAsidePolicy='legacy-go-times-3.6'` / `lineA.hitRecoveryPolicy='web-formula'`）→ 仅 `INFO-explicit-opt-in`（drift 样本数仍记录，但不作 blocker 依据）。helper 不可用 → `R9-probe-unavailable` blocker（不得静默通过）。
- **旧错误形态全部被拦截（exit 2）**：`--demo t80-attack-speed`（R9-opt-in-required + R9-behavior-drift，396/1052=37.6%）、`--demo t80-pushaside`（双 R9，1924/2537=75.8%，pushApplied 2537/2537，kb=30→108）、`--demo t80-hitstun`（双 R9，241/292=82.5%，rec=1400→220）；**`--demo t48` 不退化**（993/1052=94.4%）。
- **当前默认路径 PASS**：行为门禁 `exit 0`、`blockers=0`、`warnings=0`、`infos=0`、`models=4`；四模型 drift 全 0；`--strict` exit 0。
- **显式 opt-in 合规**：临时 profile（`scalePolicy='divide'`）+ physics 覆盖（`pushAsidePolicy='legacy-go-times-3.6'`、`hitRecoveryPolicy='web-formula'`）→ `exit 0`、`blockers=0`、`warnings=0`、`infos=3`（`INFO-explicit-opt-in`×3），drift 396/1924/241 仍记录但不阻断。
- **R10 `monsterHitstunMs` 探针改走当前默认路径**：`computeHitReaction`（class 1，hitStopRaw=60 → 199ms）+ `resolveT80MonsterHitstun`（默认 pc-evidence）→ 292 样本全 199ms；旧 Web 公式 220..520 保留为 `monsterHitstunLegacyWebFormulaMs` 对照（`path=legacy-web-formula`，不参与 R10 判定）。
- **自检 16 → 21/21**（新增 5 项，全部通过；本次实测 146.96s）。
- **主门禁不退化**：exit 0、`--strict` exit 0、`--all-src` 59/59、`--demo t49` exit 2（R1+R2、99.98%、t55 PASS）。

## 2. 新增/修改文件

| 文件 | 说明 |
|---|---|
| `web-client/scripts/audit/behavior-models.json` | schemaVersion 1.1；`data.atkParams`、`physicsProfile{module,id}`；`models[0]` moveSpeed 保留 + `kind`；新增 `models[1..3]`（id/kind/title/legacy/current/unverifiedCoefKeys/optIn）；`probes` 不变 |
| `web-client/scripts/audit/scan-behavior-drift.mjs` | 按 `kind` 泛化；`evaluateMoveSpeed`（t76 原逻辑）/`evaluateAttackSpeed`/`evaluateHitReaction`/`evaluateHitstun`；`runT80Helper` 子进程；`DEMOS` 映射（t48、t80-attack-speed、t80-pushaside、t80-hitstun）；R9-opt-in-required / R9-probe-unavailable / R9-probe-invalid-samples；R10 hitstun 走 helper 当前默认路径；`schemaVersion` 1.1、`helper` 摘要、`demoId`/`demoFixture`；`printReport` 四模型分节 |
| `web-client/scripts/audit/probe-t80-runtime.mjs`（新） | 只读子进程 helper：`--experimental-transform-types --no-warnings` 导入真实 `dungeonEngine.ts`（TS class parameter property，strip-only 不能导入）与 `physicsProfile.ts`（经 ts-resolve-hook）；输出 `ok/root/demo/profilePolicies/defaults/counts/knockback[]/hitstun[]`；`--demo-model`/`--demo-fixture` 供 hitReaction/hitstun 反例覆盖；`config.physicsProfile.policyOverrides` 仅用于 opt-in 合规自检（默认配置不带） |
| `web-client/scripts/audit/ts-resolve-hook.mjs`（新） | 解析省略扩展名的相对 TS 导入（`./profileData` 等）；仅审计探针使用 |
| `web-client/scripts/audit/fixtures/t80-attack-speed-scale.ts`（新） | 反例：包装真实 `decideMonsterAction` 并强制 `scalePolicy='divide'`（等价旧 t48 默认 ÷scale） |
| `web-client/scripts/audit/fixtures/t80-pushaside-default-times36.ts`（新） | 反例：默认 `.atk [push aside]×3.6` 覆盖 reaction（不设 opt-in 门槛） |
| `web-client/scripts/audit/fixtures/t80-hitstun-default-webformula.ts`（新） | 反例：默认走 `resolveMonsterHitstunMs` 旧公式（复用真实旧实现保证等价） |
| `web-client/scripts/audit/scan-unverified-semantics.test.mjs` | 新增 5 项 t85 自检（见 §6） |
| `docs/design/unverified-semantics-policy.md` | §3 R9 追加 opt-in 子规则；§5.8 标题/命令/夹具/三模型/当前结果/autoRules 对齐；§7 21 项；§8 变更历史 |
| `docs/review/checklists/unverified-semantics.md` | G1 快照、G3 21/21、G5 四模型期望态+四 demo+opt-in 合规、U11、引用 |
| `docs/design/web-parity-plan.md` | 文头 v1.6 增补；§9 #16 追加 t85；§11 追加 v1.6 记录（t11 verdict 不变） |
| 报告/快照 | `reports/behavior-drift-report.json`、`behavior-drift-summary.txt`、`demo-t48.json`、`demo-t80-attack-speed.json`、`demo-t80-pushaside.json`、`demo-t80-hitstun.json`、`unverified-semantics-report.json`、`demo-t49.json`；`docs/verify/line-b/evidence/t85-{behavior-drift,behavior-strict,demo-t48,demo-t80-attack-speed,demo-t80-pushaside,demo-t80-hitstun,gate-scan,demo-t49,all-src-scan}.json` |

## 3. 模型、旧参考与阈值

数据驱动：`behavior-models.json` 的 `models[]`（`legacy`/`current`/`optIn`/`probes`），阈值 `thresholds`：`driftRatio=1.5`（漂移样本需 `≥ driftMinSamples=5` 且 `≥ driftMinFraction=0.10` → blocker）。

### 3.1 monster.attackSpeed（`kind: attack-speed`）

- **真实数据**：`analysis/pvf/params/mob.json` 的 `attackSpeed`，1,052 个样本（<1000 有 740 个、中位 750；=0 有 22 个；<667 有 395 个；>1500 有 1 个）。
- **旧 Web 参考（legacy）**：不缩放——windup/total = 回退表 `ext:monster.attack.windupMs=220` / `ext:monster.attack.totalMs=520`（无 attackAni；`.ani` 帧时序亦不除 scale）；冷却 = `attackDelayMs×(jitterMin 0.75 + draw 0.5×jitterRange 0.35)` 不除 scale（`rng` 固定 0.5 保证确定性；attackDelay 取 `.mob` 值或缺省 1500）。
- **当前实现（current）**：`decideMonsterAction`（`web-client/src/data-pvf/monsterAi.ts`）——`state='stay'` @0、target 同点、dtMs=16 → `attack.windupMs/totalMs`；`state='attack'` 且 `stateMs=1e6`、`attackDidHit=true` → `nextAiCooldownMs`。**默认 `monster.attackSpeed.scalePolicy='legacy'` 不缩放**；仅 profile 显式 `'divide'` 才 ÷attackScale（`scaleMs`）。
- **opt-in**：`profilePath=monster.attackSpeed.scalePolicy`，`values=['divide']`，`label='divide'`；`expectedDefaultPolicy='legacy'`。
- **旧错误形态（t48 ÷scale）**：goblin attackSpeed=400（attackDelay=1500）→ windup 550、total 1300、cooldown 3468.75（旧参考 220/520/1387.5，2.5×）；实测漂移 396/1052（37.6%）、ratio 0.5..5、`defaultPolicyReplacementSamples=1052/1052` → `R9-opt-in-required` + `R9-behavior-drift`。
- **当前默认结果**：total=1052、drift=0、invalid=0、策略 `['legacy']`、`explicitOptIn=false`；windup/total=220/520；cooldown 277.5..6475（中位 1387.5）；ratio 1..1；`defaultPolicyReplacementSamples=0`。

### 3.2 monster.hitReaction（`kind: hit-reaction`）

- **真实数据**：`analysis/pvf/params/atk.json` 的 `[push aside]`，3,570 文件、2,915 非 undefined（零 330、负 48、**正 2,537**；p50=100、p90=500、max=7100）；探针取正值 2,537 个样本（各按 `reactionClass(f.damageReaction)` 分 class 1/2）。
- **旧参考（legacy）**：已实证 reaction 初速：class 1（damage）=800 px/s、class 2（down）=400 px/s（t1 sub_5062F0）；`.atk [push aside]` 默认不消费。
- **当前实现（current）**：`resolveT80MonsterKnockbackSpeed`（`web-client/src/dungeonEngine.ts`，t83）：默认 `lineA.pushAsidePolicy='reaction'` → 始终返回 reaction 初速（`pushApplied=false`；正值仅告警「未消费」+ `fallbackUsed='ext:t80.pushAside.reactionDefault'`）；仅显式 opt-in `'legacy-go-times-3.6'`（亦接受别名 `'web-go-times-3.6'`）且 kb>0 才 `|kb|×3.6`；负值/0 回退 reaction 并登记。`reactionSpeed` 由 `computeHitReaction`（hitStopRaw=60、hitRecovery=500、mode='pve'）给出。
- **opt-in**：`profilePath=lineA.pushAsidePolicy`，`values=['legacy-go-times-3.6','web-go-times-3.6']`，`label='legacy-go-times-3.6'`；`expectedDefaultPolicy='reaction'`；`speedPerUnit=3.6` 取自 `T80_PUSH_ASIDE_FALLBACKS` 登记（模型 `legacy.speedPerUnitDefault`）。
- **旧错误形态（t80 默认 ×3.6）**：kb=30/class 1 → 108（旧参考 800，7.4× 减速）；实测 drift 1,924/2,537（75.8%）、ratio 0.0045..63.9、`pushAppliedSamples=2537/2537`、`defaultPolicyReplacementSamples=2537/2537` → 双 R9。
- **当前默认结果**：total=2537、drift=0、策略 `['reaction']`、`pushAppliedSamples=0`、初速 400..800（median 800）；`explicitOptIn=false`；`optIn` 对照（显式 opt-in 后 ×3.6）drift 1924/2537 仅在显式 opt-in 时记录（默认路径不触发）。

### 3.3 monster.hitstun（`kind: hitstun`）

- **真实数据**：`.mob hitRecovery` 前 300 文件可取值（291 样本）+ 缺省 500 = **292 样本**。
- **旧参考（legacy）**：当前默认 `pc-evidence`：class 1/2 硬直 = `trunc(hitStopRaw×0.01×333)` = **199ms**（hitStopRaw=60，profile 工具默认），hitRecovery 不参与（t1 §5.2）。
- **当前实现（current）**：`computeHitReaction`（`web-client/src/data/physicsProfile.ts`，class 1，hitStopRaw=60）+ `resolveT80MonsterHitstun`（`dungeonEngine.ts`）：默认 `lineA.hitRecoveryPolicy='pc-evidence'` → 沿用 baseDelay 199ms 并告警「hitRecovery not consumed」；仅显式 opt-in `'web-formula'` 才走旧公式 `resolveMonsterHitstunMs` = `clamp(round(520−0.22×rec),220,560)`。
- **opt-in**：`profilePath=lineA.hitRecoveryPolicy`，`values=['web-formula']`，`label='web-formula'`；`expectedDefaultPolicy='pc-evidence'`。
- **旧错误形态（t80 默认旧 web 公式）**：220..560；实测 drift 241/292（82.5%）、ratio 1.1055..2.6131、`defaultPolicyReplacementSamples=292/292` → 双 R9；样本 rec=1400 → 220（旧参考 199）。
- **当前默认结果**：total=292、drift=0、策略 `['pc-evidence']`、`currentDelayMs={min:199,max:199,median:199}`；`explicitOptIn=false`。

### 3.4 判据（R9 / R9-opt-in-required / R10）

- `R9-behavior-drift`（blocker）：漂移样本（任一比值 > `driftRatio` 1.5 或 < 1/1.5）≥ 5 且 ≥ 10% → blocker；带 warnings/fallbackUsed 不豁免。
- `R9-opt-in-required`（blocker）：默认路径（profile 未显式 opt-in）出现策略 ≠ `expectedDefaultPolicy`（attackSpeed/hitstun）或 hitReaction `pushApplied=true`/policy ≠ 'reaction' → blocker。显式 opt-in（profile 字段等于 `optIn.values` 之一）→ 仅 `INFO-explicit-opt-in`。
- `R9-probe-unavailable`（blocker）：helper `ok:false`/缺 `knockback`/`hitstun` → blocker（不得静默）。
- `R9-probe-invalid-samples`（warning）：attackSpeed 探针有样本未产生 attack/total/cooldown 输出 → warning（结果不完整）。
- `R10-sanity-out-of-range`（warning，`--strict` exit 2）：真实数据量级越界；不因「已告警」豁免。

## 4. 运行结果（2027-01-01 22:12 快照；t86 证据表更新后 22:30–22:33 复核数字一致，`docs/verify/line-b/evidence/t85-*.json` 已刷新为 22:33 复核版，`generatedAt=2027-01-01T14:33:01Z`/`14:33:39Z`）

```
$ node web-client/scripts/audit/scan-behavior-drift.mjs --out …/behavior-drift-report.json --quiet
exit=0；summary={blockers:0,warnings:0,infos:0,models:4}；helper.ok=true；physicsProfile=ch12；profilePolicies={pushAsidePolicy:'reaction',hitRecoveryPolicy:'pc-evidence',hitStopRaw:60}
  monster.moveSpeed:  total=1052 drift=0（ratio 1..1）zeroLift=0 overDash=0 stepOverStop=0 pipelineApplied=true clampPresent=true tickHz=60 coefStatus=unverified
  monster.attackSpeed: total=1052 drift=0 invalid=0；显式 opt-in=false；profile=legacy；策略 legacy；windup/total=220/520；cooldown 277.5..6475（median 1387.5）；ratio 1..1
  monster.hitReaction: total=2537 drift=0；策略 reaction；pushApplied=0；初速 400..800；optIn（显式）drift 1924/2537【不阻断】
  monster.hitstun:     total=292 drift=0；策略 pc-evidence；硬直 199..199；optIn（显式）220..520、drift 241/292【不阻断】
  sanity: monsterHitstunMs samples=292 min=199 max=199 policy=pc-evidence path=current-default
          monsterHitstunLegacyWebFormulaMs samples=292 min=220 max=520 path=legacy-web-formula（对照，非当前默认）
          monsterMaxHp 800/190..146013；monsterAttackDamage 8/17..564；attackDelayMs 495/300..7000；monsterReachPx 2/72..180；
          skillMultiplier 3013/0..1000；skillCooldownMs 300/0..200000；skillMpCost 341/0..1800；outOfRange 全 0
$ … --strict --quiet  → exit=0
$ … --demo t48            → exit=2；R9-behavior-drift（993/1052=94.4%、ratio 1.9608..15.873、clampPresent=false）；warnings R9-step-exceeds-stop / R9-speed-vs-player-dash（t76 不退化）
$ … --demo t80-attack-speed → exit=2；R9-opt-in-required（策略 divide，未 opt-in）+ R9-behavior-drift（396/1052=37.6%、ratio 0.5..5、defaultPolicyReplacement 1052/1052）；goblin 400 → 550/1300/3468.75（旧参考 220/520/1387.5）
$ … --demo t80-pushaside   → exit=2；R9-opt-in-required（policy legacy-go-times-3.6、pushApplied 2537/2537）+ R9-behavior-drift（1924/2537=75.8%、ratio 0.0045..63.9）；kb=30/class1 → 108（旧参考 800）
$ … --demo t80-hitstun     → exit=2；R9-opt-in-required（policy web-formula，292/292）+ R9-behavior-drift（241/292=82.5%、ratio 1.1055..2.6131）；rec=1400 → 220（旧参考 199）
显式 opt-in 合规（自检临时配置）：exit=0、blockers=0、warnings=0、infos=3（INFO-explicit-opt-in×3）；drift 396/1924/241 仍记录，不阻断
```

**主门禁不退化（22:12 快照；产品字节含 t83 完成 + t84 字段落盘）**：

```
$ node web-client/scripts/audit/scan-unverified-semantics.mjs --out …/unverified-semantics-report.json --quiet
exit=0；blockers=0 warnings=0 infos=50；consumedSemantics=107 fallbacks=132 fallbackConsumed=40
codeMagic=913 commentMagic=419 ignoredHits=457；coverage={discovered:59,scanned:14,missing:45}
$ … --strict --quiet → exit=0
$ … --all-src → exit=0；blockers=0 warnings=0 infos=49 consumed=135 fallbacks=132 fallbackConsumed=40 codeMagic=2570 commentMagic=581 ignoredHits=1147；coverage 59/59/0
$ … --demo t49 → exit=2；t49=BLOCKED（R1-unverified-used-as-behavior + R2-high-frequency-marker-restricts-gameplay，coverage 99.98%）、t55=PASS
```

（`codeMagic`/`commentMagic` 相对 t76 的 912/405 与 all-src 的 2569/567 变化来自 t83/t84 改动的产品字节，属如实计数；`infos=50` 构成不变。）

## 5. 与 t83/t84 的命名对齐

| 项 | 模型配置 | 产品实现（t83/t84 落盘值） | 期望默认 | 显式 opt-in |
|---|---|---|---|---|
| 攻速缩放 | `monster.attackSpeed.scalePolicy` | `A12_BASELINE_PROFILE.monster.attackSpeed.scalePolicy='legacy'`；`decideMonsterAction` 仅 `'divide'` 才 ÷scale | `legacy` | `divide` |
| 受击初速 | `lineA.pushAsidePolicy` | `ch12.lineA.pushAsidePolicy='reaction'`；`resolveT80MonsterKnockbackSpeed` 默认 `'reaction'`（接受别名 `web-go-times-3.6`） | `reaction` | `legacy-go-times-3.6`（别名 `web-go-times-3.6`） |
| 受击硬直 | `lineA.hitRecoveryPolicy` | `ch12.lineA.hitRecoveryPolicy='pc-evidence'`；`resolveT80MonsterHitstun` 默认 `'pc-evidence'` | `pc-evidence` | `web-formula` |

- 策略读取路径：attackSpeed 由 `decideMonsterAction` 输出 `attackSpeedScalePolicy`；hitReaction/hitstun 由 helper 输出 `policy`/`pushApplied` 与 `profilePolicies`（运行时 `lineA.*` 实际字段值，未设=`null`）。
- t83/t84 数值已核对：`resolveT80MonsterKnockbackSpeed` 默认返回 reaction 800/400、`pushApplied=false`、`fallbackUsed=['ext:t80.pushAside.reactionDefault']`；opt-in 30→108；`resolveT80MonsterHitstun` 默认 199/pc-evidence，opt-in rec1400→220；`computeHitReaction` class1/2 → 800/400，delay 199，`hitstopScaleMs` 与 hitStopRaw=60。
- `T80_HIT_RECOVERY_FALLBACKS.defaultPolicy='pc-evidence'`、`T80_PUSH_ASIDE_FALLBACKS.speedPerUnit=3.6`/`optInPolicy='legacy-go-times-3.6'` 未改。

## 6. 自检（21/21）

`node --test web-client/scripts/audit/scan-unverified-semantics.test.mjs` → **tests 21 / pass 21 / fail 0 / duration_ms 146963.9**（~147s，22:12–22:15 实测；含两次全量扫描与行为门禁多次调用）。

- **原 16 项全部保留通过**（t58 6 项 + t67 5 项 + t76 5 项）。
- **t85 新增 5 项**：
  1. `t85 当前默认路径四模型 PASS`（exit 0、models=4、blockers/warnings 0；attackSpeed total 1052/drift 0/策略 legacy/invalid 0；hitReaction total 2537/drift 0/pushApplied 0/策略 reaction；hitstun total 292/drift 0/全 199ms/策略 pc-evidence；moveSpeed 保持 t76/t79）。
  2. `t85 反例 t80-attack-speed`（exit 2、R9-opt-in-required + R9-behavior-drift、drift≥300、ratio max≥2.4、goblin 400 → 550/1300，旧 220/520，cooldown 2.41×；其它模型不受影响）。
  3. `t85 反例 t80-pushaside`（exit 2、双 R9、drift≥1800、driftFraction≥0.7、pushApplied=total、kb=30/class1 → 108 旧 800）。
  4. `t85 反例 t80-hitstun`（exit 2、双 R9、drift≥200、driftFraction≥0.7、rec=1400 → 220 旧 199）。
  5. `t85 R9 opt-in 子规则`（临时 profile divide + physics 覆盖 ×3.6/web 公式 → exit 0、blockers 0、warnings 0、3 条 INFO-explicit-opt-in、drift 仍记录 396/1924/241、profilePolicy 正确）。

## 7. 复跑命令（退出码）

```
# 行为门禁（四模型）：期望 exit 0、blockers 0、warnings 0、infos 0、models 4
node web-client/scripts/audit/scan-behavior-drift.mjs --out web-client/scripts/audit/reports/behavior-drift-report.json --quiet
node web-client/scripts/audit/scan-behavior-drift.mjs --strict --quiet                 # 期望 exit 0
# 反例（回归必跑）：全部期望 exit 2
node web-client/scripts/audit/scan-behavior-drift.mjs --demo t48 --quiet
node web-client/scripts/audit/scan-behavior-drift.mjs --demo t80-attack-speed --quiet
node web-client/scripts/audit/scan-behavior-drift.mjs --demo t80-pushaside --quiet
node web-client/scripts/audit/scan-behavior-drift.mjs --demo t80-hitstun --quiet
# helper 单独验证（期望 ok=true、defaults 策略 reaction/pc-evidence、counts {atkTotal:3570,kbPositive:2537,kbZero:330,kbNeg:48,hitstunPreSamples:292}）
node --experimental-transform-types --no-warnings web-client/scripts/audit/probe-t80-runtime.mjs --root .
# 主门禁 + 自检
node web-client/scripts/audit/scan-unverified-semantics.mjs --out web-client/scripts/audit/reports/unverified-semantics-report.json --quiet   # exit 0
node web-client/scripts/audit/scan-unverified-semantics.mjs --strict --quiet           # exit 0
node web-client/scripts/audit/scan-unverified-semantics.mjs --all-src --quiet          # 59/59 missing=0
node web-client/scripts/audit/scan-unverified-semantics.mjs --demo t49 --quiet          # exit 2 不退化
node --test web-client/scripts/audit/scan-unverified-semantics.test.mjs               # 21/21；~147s
```

## 8. 遗留与注意

- **t84 收尾（已核对）**：22:12 快照时 t84 仍 `in_progress`，22:19 复核已 `completed`（产品文件 mtime 21:56 后未变）；复跑行为门禁 exit 0、`helper.profilePolicies` 仍为 `{pushAsidePolicy:'reaction', hitRecoveryPolicy:'pc-evidence', hitStopRaw:60}`、四模型 drift 全 0、主门禁 `infos=50、codeMagic=913` 与快照一致。若后续再有人改 `physicsProfile.ts`/`profiles.ts` 的策略解析或字段名，请复跑 §7 行为门禁（确认 `policiesSeen` 仍为期望默认、R9-opt-in-required 不误报）并刷新 `docs/verify/line-b/t85-*.json` 的 `generatedAt`。
- **探针范围**：attackSpeed 只测无 `attackAni` 路径（真实 `.mob [attack motion]` 帧时序路径未纳入模型，`.ani` 帧时序 ÷scale 的旧形态可通过同一 `decideMonsterAction` 调用加 `attackAni` 输入扩展）；hitReaction 只测正值 2,537 个（0/负 48 个走回退 reaction 并登记，未单列为 drift 样本）；hitstun 只测 class 1 前 300 文件（class 2 同 delay 199，未单列）。这些是覆盖边界，不是「已通过」的替代。
- **helper 依赖**：`probe-t80-runtime.mjs` 需 `--experimental-transform-types --no-warnings`（主门禁内部已用；`dungeonEngine.ts` 含 TS class parameter property，Node 24 strip-only 不能导入）。若产品改动使 `dungeonEngine.ts` 不再可被 transform 导入，helper `ok:false` → `R9-probe-unavailable` blocker（会及时暴露而不是静默）。
- **`config.physicsProfile.policyOverrides`**：仅供 opt-in 合规自检（临时覆盖 `lineA` 策略）使用；默认配置不含；产品真实 opt-in 由 profile 字段（如 `lineA.pushAsidePolicy='legacy-go-times-3.6'`）或临时 profile（`monster.attackSpeed.scalePolicy='divide'`）驱动。
- **与 t86/F3**：证据表登记（F3）由 reverse-ai/t86 负责，不在 t85 写范围；主门禁 47 条未登记回退键 INFO 仍是真实缺口。
- **数据文件**：模型依赖 `analysis/pvf/params/{mob,atk,skl}.json` 与 `behavior-models.json` 的 `probes` 阈值；换 PVF 后重跑即按新数据分布计算（阈值数据驱动，无硬编码样本）。
