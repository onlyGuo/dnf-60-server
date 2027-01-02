# t80 验证记录（引擎层审计修复 SA2-07 / SA2-05 / SA2-06 / SA2-02）

- 任务：t80（web-engineer-1；attempt_id `28138ec4-53a9-432a-8409-9ae0a13d9b27`），依赖 t78（completed）；t79（completed）并行合流后快照。
- 来源：`docs/audit/self-audit-2.json`（t75，20:17）20 条 findings 中引擎层 4 项。
- 写范围（实际改动）：`web-client/src/dungeonEngine.ts`、`web-client/src/main.ts`、`web-client/src/data-pvf/monsterAi.ts`（仅 attackSpeed 缩放相关）、`web-client/tests/battle/t80-engine-audit.test.ts`（新）、`web-client/tests/battle/t55-monster.test.ts`（仅 T55-ATTACK-ANI* 两处）、`web-client/tests/data-pvf/{t48CombatData,t55AttackAni,combatMonster}.test.ts`（仅 attackSpeed 缩放相关断言）、`docs/impl/{battle-feel,line-a-physics,line-b-data-ai}.md`（追加 t80 章节）、本文件。
- 未改：`tests/acceptance/**`、`scripts/**`、`docs/test/acceptance-matrix.md`、`src/data-pvf/{combat,mobDefaults,sklParser}.ts`、`src/data/physicsProfile.ts`、`src/data/battleTiming.ts`、`pvfFormat/pvfWorker/a12Client/input`、`src/main/java`、`game-files/ch12`、tracked `dist/`。t73 的 `clampMonsterMoveToWalkRect` 调用与速度语义未动（`monsterAi.ts` 只改 attackSpeed 相关段）。

## 1. 快照（2027-01-01 21:07，cwd=仓库根）

| 文件 | 字节 | 修改时间 | sha256 |
|---|---|---|---|
| `web-client/src/dungeonEngine.ts` | 290,172 | 21:00:30 | `a175beeb3d54c2fe8cd1251b4814646ea3867b7b9c2baa2e95f122ca03a4f909` |
| `web-client/src/main.ts` | 246,856 | 20:38:49 | `e1800269acb78ea95dfd8c01f47080f3620366111e9ecf5b376159610e218bb7` |
| `web-client/src/data-pvf/monsterAi.ts` | 56,611 | 20:47:54 | `d432a47c1c724b8f2db611b557e8d1f398bf63318eb78c2a736b86a7a9415f90` |
| `web-client/tests/battle/t80-engine-audit.test.ts`（新） | 18,108 | 20:59:32 | `2c00cb3a9992b56dcb9a06c9c25d7e0367ae3cf519f1ee7bd09cc0e734ec582f` |
| `web-client/tests/battle/t55-monster.test.ts` | 27,454 | 20:50:18 | `d2fdaac32b01f09bc9cb552544f2f3c4823a89839d2ca3303fd0c95cf57701a1` |
| `web-client/tests/data-pvf/t48CombatData.test.ts` | 18,464 | 20:49:28 | `7de50b9919999c441777b461a0efa1963b815d2b6246b00afbd4fe927f84b4bf` |
| `web-client/tests/data-pvf/t55AttackAni.test.ts` | 8,992 | 20:50:13 | `2c94e566ac8005b12664017de26f87a0b806a2bf216154a35defe0d44a4c978d` |
| `web-client/tests/data-pvf/combatMonster.test.ts` | 45,654 | 20:50:24 | `4d80d950c5b0b3906356e34d0a4347b2433136964dd69b44b6bb6f6d578ac83e` |

（t79 合流快照：`combat.ts` 58,909 B 20:40:11 `5035290486a4c27c…`、`mobDefaults.ts` 9,436 B 20:41:58；非 t80 改动。）

> **t83（round-7 F1/F5）更正后最新快照/验证**（2027-01-01 21:47–21:57）：dungeonEngine.ts 294,186 B 21:50:09、	ests/battle/t80-engine-audit.test.ts 25,178 B 21:49:47；本文其余历史快照/验证计数保留为 t80 当时记录，最新口径见 docs/verify/line-a/t83-engine-f1-f5.md。

## 2. SA2-07（high）lineA provisional 告警真实启动不可达

**根因**：`main.ts:510` 先 `this.setPhysicsProfile(loadRes.profile)` → `:275 this.dungeon?.setPhysicsProfile(profile)`，此时 `this.dungeon` 未创建（`:530` 才 `new PvfDungeonEngine`）→ no-op；构造器只 `this.profile = profile ?? DEFAULT_PHYSICS_PROFILE`，不调用 `warnLineAProvisional`；全仓 `warnLineAProvisional` 仅 `setPhysicsProfile` 一处调用 → 引擎内 21 条 `[lineA:*]` warnOnce 在真实启动路径永不可达（仅 `main.ts:516` 的 `loadRes.warnings` 路径输出）。

**修复**（dungeonEngine L928-957 / main L516-521、L545-548）：
- `PvfDungeonEngine` 构造器在 `this.profile = …` 之后调用 `this.warnLineAProvisional(this.profile)`（逐项 `warnOnce('lineA:'+key+':'+name, warning)`，实例级 `warnedCombat` 去重）。
- `main.ts` 启动 warnings 循环跳过 `[lineA:*]` 项（`if (w.includes('[lineA:')) continue`）——lineA 逐项告警改由引擎统一输出，避免与 `:516` 重复轰炸；非 lineA 的版本告警（matched=drifted 等）仍由 `:516` 输出。
- `main.ts` 在 `new PvfDungeonEngine(...)` 之后补 `this.dungeon.setPhysicsProfile(this.physicsProfile)`（构造后统一注入一次；同 profile 再调 `warnLineAProvisional` 被 warnOnce 去重，不重复输出）。
- 实测（探针，node 直接 import）：`DEFAULT_PHYSICS_PROFILE` 与 `loadPhysicsProfileDetailed('ch12')` 均为 21 条 `[lineA:*]`（`other=0`），`lineAProvisional` 21 项；`ch5` 无 profile（既有）。
- 测试：`T80-SA2-07` 两条——构造器路径输出 21 条 `[lineA:*]`（每条带 `t65/B-02-B-03` 登记键）；再次 `setPhysicsProfile` 不新增输出；新建实例仍输出（非全局静默）；`main.setPhysicsProfile` 行 `< new PvfDungeonEngine` 且 new 之后有 `this.dungeon.setPhysicsProfile(this.physicsProfile)`（审计 autoRule `LINEA_WARN_UNREACHABLE` 的反向断言）+ `if (w.includes('[lineA:')) continue` + 构造器调用 `warnLineAProvisional`。
- 行为影响：无（仅告警可见性）；battle 既有测试对 `warns` 均为 `some(...)` 断言，未因构造器新增 21 条告警失败。

## 3. SA2-05（high）怪物受击硬直固定 199ms，hitRecovery 不参与

**根因**：`damageSingleMonster` 的 `computeHitReaction` class 1/2（damage/down，占总 .atk 90.4%）`delay = trunc(hitStopRaw×0.01×333)`；`hitStopRaw=60` 是 `extract_pack.py` 工具默认（provisional，t1/t34 更正 A12 无 hit stop 标签）；`hitRecovery` 插值只在 else 分支（motion-physics §5.2 L289）；t3 U6：怪物是否沿用玩家公式未实证。`resolveMonsterHitstunMs`（monsterAi.ts:701，旧 web 自造 `clamp(520−0.22×rec,220,560)`）无调用者（死代码）。真实 `.mob [hit recovery]`：n=1052、中位 900、p90 1300、max 9,600,000（nugol）。

**修复**（dungeonEngine L385-480 定义；L4753-4787 接入）：
- 新增导出回退表 `T80_HIT_RECOVERY_FALLBACKS = { outlierMaxMs: 20000, defaultPolicy: 'pc-evidence', source }`（引擎内显式登记，不新增 `combat.ts` PROVISIONAL_FALLBACKS 键）。
- `sanitizeT80MonsterHitRecovery(raw, fallbackMs)`：缺失 → profile 兜底 `lineA.fallbacks.hitRecoveryMs`(500)；`> 20000`（含真实 max 9.6M）→ clamp 到 20000 + 告警（含原值/上限）；`< 0` → 0 + 告警。
- `resolveT80MonsterHitstun({profile, versionProfile, reactionClass, baseDelayMs, hitRecovery})`：
  - 默认 `pc-evidence`：保持 `delay = computeHitReaction.delayMs`（199ms，sub_5062F0 class 1/2 不看 hitRecovery），并显式告警 `[t80/SA2-05] hitRecovery not consumed for damage/down（reaction class N）… 显式回退（登记 T80_HIT_RECOVERY_FALLBACKS.defaultPolicy='pc-evidence'；hitRecovery=X 不改变该硬直）`；
  - 显式 opt-in `profile.lineA.hitRecoveryPolicy='web-formula'`：调用 `resolveMonsterHitstunMs(versionProfile, rec, w, f)` 覆盖 delay（旧 web 公式 `clamp(520−0.22×rec,220,560)`，provisional 告警 + `fallbackUsed` 登记含 `monster.hitRecovery.formulaOffsetMs/formulaScale/ext:monster.hitRecovery.minMs/maxMs`）。
- 死代码消除：`resolveMonsterHitstunMs` 由引擎导入并在 `resolveT80MonsterHitstun` 的 web-formula 分支真实消费（非仅在报告里提及）；默认路径不调用它（保持 199ms 回退）。
- 告警经 `warnOnce('t80:'+w, w)` 去重。
- 行为：默认不改变既有 199ms（damage/down）；新增显式告警与异常值 clamp；`web-formula` 下 hitRecovery 500→410ms、1400→220ms（clamp 下限）。
- 测试：`T80-SA2-05` 三条——hitRecovery 0/500/1400/20000 → damage/down 均 199ms + 告警 `hitRecovery not consumed for damage/down`（class 1/2）；引擎路径 hitRecovery 0/500/1400 均 199ms；9600000 → clamp 20000 + 告警；缺失→500、负数→0；opt-in web-formula 410/220 + 告警 + fallbackUsed；引擎路径 500 vs 1400 → 410 vs 220；源码断言引擎消费 `resolveMonsterHitstunMs`。

## 4. SA2-06（high）`.atk [push aside]` / 技能 knockbackX 不生效 —— **t83（round-7 F1/F5）已更正：默认恢复 reaction 800/400，×3.6 仅 opt-in**

> **t83 更正注记（2027-01-01）**：本节 t80 原实现把默认（未设 `lineA.pushAsidePolicy`）对 `knockbackX>0` 返回 `|knockbackX|×3.6`，直接覆盖**已实证的 reaction 初速 800/400**（t1 §5.2 sub_5062F0 class 1/2），属 R9「未实证公式替换已验证行为不得放行」；round-7 复审 F1 阻断。t83 已改为：**默认不消费 knockbackX（保持 800/400 + 199ms）**；仅 profile 显式 `lineA.pushAsidePolicy='legacy-go-times-3.6'`（opt-in，亦接受别名 `'web-go-times-3.6'`）才用旧 Go 近似 `|knockbackX|×3.6`（provisional、未实证）+ 告警 + `fallbackUsed` 登记；F5 负值文案与 0/缺失区分。详见 `docs/verify/line-a/t83-engine-f1-f5.md`。以下为更正后的口径。

**根因（t80 时）**：`damageSingleMonster(mob, baseDamage, knockbackX, launchVz, reaction, pctx, statusKind)` 的 `knockbackX` 入参在函数体从未使用；怪物受击初速只由 reaction 决定（damage 800 / down 400 px/s）。`.atk [push aside]` 已在 `resolveBasicAttackHit`/技能表中解析并传入（`knockbackX: hit.pushAside` 等，真实 3570 个 `.atk`/2915 个 push aside 命中：min −850、p50 100、p90 450、p99 900、max 7100；>0 2537、=0 330、<0 48）。证据：t1 §5.2「速度 800/400 是覆盖写，`[push aside]` 不直接进这里」；§11#9「loadAtk 写入 CAttackInfo 但 sub_5062F0 只读事件负载，映射未找到」→ **PC 消费点未实证**；旧 Go 的 `info.PushAside×3.6`（30→108，motion-physics §10 仅记录旧近似）**未实证**，且当前 Go 内核（`core/sim/sim.go` `applyPlayerHit`）用 `hit.Speed` 800/400、`data.go:48` 仅字段；`docs/impl/line-a-physics.md:15` 与引擎子弹击退注释（t83 后 :2467-2469）均记载旧 Go pushAside×3.6 已作废。

**t83 修复**（dungeonEngine `T80_PUSH_ASIDE_FALLBACKS` / `resolveT80MonsterKnockbackSpeed`；消费点 `damageSingleMonster`）：
- **默认（未设 / `'reaction'`）不消费 knockbackX**：始终 `speed = reactionSpeed`（damage 800 / down 400，sub_5062F0 实证）+ delay 199ms（hitRecovery 不参与）；`knockbackX>0` 仅诊断告警「未消费（默认 reaction；opt-in profile.lineA.pushAsidePolicy='legacy-go-times-3.6' 才用 legacy-go ×3.6）」+ `fallbackUsed` 登记 `ext:t80.pushAside.reactionDefault`；`kb=0/缺失` 告警「0/缺失 → 不改变初速，回退 reaction 原速」。
- **仅显式 opt-in `profile.lineA.pushAsidePolicy='legacy-go-times-3.6'`（别名 `'web-go-times-3.6'`）**：`kb>0` → `speed=|kb|×3.6`（旧 Go 近似、provisional、未实证），告警含 `policy=legacy-go-times-3.6 显式 opt-in`，`fallbackUsed` 登记 `ext:t80.pushAside.legacyGoTimes3_6`；`kb=0/缺失` → 回退 reaction 原速；`kb<0` → 回退 reaction 原速 + 登记待校准（不取绝对值）。
- `T80_PUSH_ASIDE_FALLBACKS = { speedPerUnit: 3.6, defaultPolicy: 'reaction', optInPolicy: 'legacy-go-times-3.6', source, note }`：3.6 为 **opt-in 说明**（默认不采用）。
- accel 仍按最终 speed/delay 同式重算 `-trunc(knockbackDecelPerMs×speed/delay)`：默认 speed=hit.speed 时与旧实现一致（800/199 → −4020；down 400/199 → −2010）。
- 接入点：`mob.vx = dir * hitSpeedUsed; mob.knockbackAccel = dir * hitAccelUsed`；`damageSingleMonster` 函数体引用 knockbackX（`resolveT80MonsterKnockbackSpeed` 调用传 `knockbackX`）。
- **F5 文案区分**：`kb===0/非有限` → 「knockbackX=0/缺失（非有限亦按缺失）→ 不改变初速，回退 reaction 原速…」；`kb<0` → 「knockbackX=−850 为负值（语义未评估）→ 不改变初速，回退 reaction 原速…，登记待校准（F5；登记 ext:t80.pushAside.negativeUnresolved）」；默认下 kb>0 → 「未消费（默认 reaction；opt-in…）」。真实负值样本 48 个（−5×33、−100×3、−850×2、−500×2、−400×2 等，min −850）。

**before/after（damage reaction，vx px/s；首 tick 位移 = vx×(1000/60)/1000）**：

| knockbackX | t80 默认（被 F1 判错） | t83 默认（reaction） | t83 opt-in `legacy-go-times-3.6` |
|---|---|---|---|
| 0/缺失 | 800 | 800（13.333px；accel −4020） | 800 |
| 30（剑士 attack1.atk 实测） | 108（首 tick 1.8px、慢 7.4×） | **800（13.333px；accel −4020）** | 108（accel −542） |
| 100（goblin attack1.atk） | 360（−1809） | **800（−4020）** | 360（−1809） |
| 450（p90） | 1620（−8140） | **800（−4020）** | 1620（−8140） |
| 7100（max） | 25560（−128442；首 tick 426px） | **800（−4020）** | 25560（−128442） |
| down reaction kb=30 | 108 | **400（−2010）** | 108（−542） |

**测试**（`tests/battle/t80-engine-audit.test.ts` T80-SA2-06，t83 更新）：默认纯函数/引擎路径 kb 0/30/100/450/7100/缺失 → vx 800（damage）/400（down）、accel −4020/−2010、hitstun 199ms、首 tick 位移 13.333px 与旧一致；opt-in → 108/360/1620/25560 与 accel 重算、告警含 `legacy-go-times-3.6` + `fallbackUsed` 登记；负值 −850 文案「负值（语义未评估）」且不含「0/缺失」；源码断言 opt-in 仅 `'legacy-go-times-3.6'`（及别名）、默认 `!optIn` 分支返回 reaction 原速、子弹注释与实现一致。

**遗留（×3.6）**：×3.6 仍是旧 Go 近似/未实证（PC `.atk [push aside]` 消费点未定位 §11#9），仅 opt-in 可切；CE-17 措辞由 test-engineer 更新（已回报 captain）；t84 负责 `physicsProfile` 字段解析（`lineA.pushAsidePolicy: 'reaction' | 'legacy-go-times-3.6'`，默认 `'reaction'`）；F3 证据表登记由 t86 负责。

## 5. SA2-02（high）attackSpeed ÷ scale 放慢 740/1052 怪

**根因**：t48 起 `scaleMs = base / attackSpeedScaleUsed`，`windupMs = round(220/scale)`、`totalMs = max(windup, round(520/scale))`、`nextAiCooldownMs = (attackDelayMs/scale) × (jMin + draw×jRange)`；t3 §3.1 只证 `[attack speed] 1000=100%`（unit，profile `permilleBase` verified=1000），**「时长 ÷ scale」公式未实证**（t48 注释自认 PC EXE 公式未定位）。真实数据：attackSpeed 中位 750；<1000 的 740 只、>1000 的 67 只；goblin 400 → 550/1300/冷却 2812.5–4125ms（旧 Web 220/520/1500×jitter=1125–1650）。

**修复**（monsterAi.ts L516-540 策略段、L638 冷却、L377-381/L584-585 输出）：
- 默认 `legacy`：`scaleMs(base) = max(1, round(base))`（**不除 scale**）；克隆 `attackDelayMs` 冷却**不除 scale**；`windup/total` 取 `.ani` 帧时序（240/520 等）或回退 220/520。
- 显式 opt-in：`profile.monster.attackSpeed.scalePolicy='divide'` → 恢复旧 ÷scale（仍 provisional），并告警。
- 每次 decide 都经 `warnings` 输出 `[monster.attackSpeed] t80/SA2-02：… legacy …`（或 divide），并 `fallbackUsed.push('ext:monster.attackSpeed.scalePolicy')`（→ `provisional=true`）；dispatcher 调用方 `warnCombatOnce(decision.warnings)` 真实输出。
- 诊断字段保留：`attackSpeedScale`（`attackSpeedRaw/permilleBase`，goblin 0.4，仅诊断）、`attackSpeedSource`；新增 `attackSpeedScalePolicy: 'legacy'|'divide'`、`attackSpeedScaleApplied: boolean`。
- `resolveMonsterProgression.attackSpeedScale` 仍为诊断值（0.4/1/2）；`ext:monster.attackSpeed.missingPermille` 缺省回退不变。
- 行为变化（goblin=400，合流后 `P`=A12）：windup 550→**220**、total 1300→**520**、冷却基数 3750→**1500**（jitter 0.925 → 1387.5）；botticelli（1000）220/520 不变；permilleBase=500 变体 scale=2 但 legacy 下仍 220/520（opt-in divide 才 110/260）；`.ani` 时序 goblin 240/520（不再 ÷0.4 到 600/1300）。
- 验证用探针（计划/含义）：`attackSpeedScale` 分布与 >1.3×/>2× 怪数 = 数据层扫描（t75/t76 报告：中位 750、740 只 <1000），按审计 autoRule `MONSTER_ATTACK_SPEED_SCALE_MAGNITUDE` 本轮由 `docs/verify/line-b/t76-behavior-gate.md` 的 R9/R10 行为门禁 + 上述单测覆盖（legacy 下无任何 >1.3× 放慢）；未新增独立脚本。

## 6. 旧断言更新清单（仅 attackSpeed 缩放相关）

| 文件 | 位置/测试 | 旧断言 | 新断言 |
|---|---|---|---|
| `tests/data-pvf/combatMonster.test.ts` | `decideMonsterAction：攻击状态命中时点…` | goblin 400 → `hitPoint false`/550/1300/冷却 1500÷0.4 | 默认 220/520/冷却 1500；`attackSpeedScalePolicy='legacy'`、`attackSpeedScaleApplied=false`、告警+登记；新增 opt-in `divide` 段（550/1300/3750×jitter）；attackSpeed=2000 legacy 220/520（divide 才 110/260） |
| 同上 | `RB-05…` slowTick | `hitPoint false`/550/1300 | `hitPoint true`/220/520 + `attackSpeedScalePolicy='legacy'` + `fallbackUsed` 含 `ext:monster.attackSpeed.scalePolicy` |
| `tests/data-pvf/t48CombatData.test.ts` | `t48 attackSpeedScale：goblin…` | scale 0.4 → 550/1300/冷却 1500÷0.4 | 默认 legacy 220/520/1500；新增 opt-in divide 段（550/1300/3750×jitter） |
| 同上 | `t48 attackSpeedScale：botticelli…` | permilleBase 500 → scale 2、110/260 | legacy 220/520（110ms 不命中）；opt-in divide 才 110/260 |
| `tests/data-pvf/t55AttackAni.test.ts` | `不传 attackAni…` | 550/1300 | 220/520 + policy 字段 |
| 同上 | `goblin .ani 帧时序…` | 600/1300、550 不中 600 中 | legacy 240/520、210+30=240 命中；新增 opt-in divide 段（600/1300、550 不中） |
| 同上 | `发起攻击分支…` | 600/1300 与 550/1300 | legacy 240/520 与 220/520 + policy 字段 |
| `tests/battle/t55-monster.test.ts` | `T55-ATTACK-ANI（C）` | 600/1300、650（total/2÷0.4） | legacy 240/520、260；新增 opt-in divide 段 600/1300 |
| 同上 | `T55-ATTACK-ANI-ENGINE（C 行为）` | 命中 ≈600ms、持续 ≈1300ms | 命中 ≈240ms、持续 ≈520ms（legacy；旧 ÷0.4=600/1300） |

- **未改但失配（不在 t80 写范围，需回报 captain/test-engineer 同步 t43 验收测试）**：`tests/acceptance/data-acceptance.test.ts` `AI-06`（:303-312，旧 goblin 400 → 550/1300/冷却 3750×0.925）。
- **非 t80 引起、同期出现**：`tests/acceptance/data-acceptance.test.ts` `SKILL-04/10`（:145，`cd.fallbackUsed.includes('combat.cooldown.clampMinMs')`）——t79（SA2-04）把冷却 clamp 改为默认不消费，该断言失配。t80 未改 combat.ts/acceptance。

## 7. 验证（2027-01-01 20:4x–21:07 快照；t79 已合流）

| 项 | 命令（cwd=web-client 除非注明） | 结果 |
|---|---|---|
| tsc | `npx tsc --noEmit` | exit 0 |
| battle | `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts` | **68/68**（含 t80 新增 7；原 61） |
| data-pvf | `node --experimental-transform-types --test tests/data-pvf/*.test.ts` | **149/149**（t79 快照，t80 仅改断言未增数） |
| physics | `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/physics.test.ts tests/physics/wasm-crosscheck.test.ts` | **33/33**（run-acceptance 中 43/43） |
| t80 新测 | `… --test tests/battle/t80-engine-audit.test.ts` | **7/7** |
| integration | `node --experimental-transform-types --import ./tests-integration/ts-resolve-hook.mjs --test tests-integration/*.test.ts` | 11/11 |
| wasm | `npm run test:wasm` | `ALL WASM GOLDEN PASSED: 5 files, 1140 frames, 100% bit-exact vs native` |
| acceptance | `node --experimental-transform-types --import ./tests/acceptance/ts-resolve-hook.mjs --test tests/acceptance/*.test.ts` | 39/41（AI-06=t80 回退预期失配、SKILL-04/10=t79；均不在写范围） |
| run-acceptance | `node scripts/acceptance/run-acceptance.mjs` | **14/16 套件，348/351，failed=3**：acceptance 39/41（上）+ baseline 13/14（tracked dist 未重建，政策待 captain 统一重建） |
| 临时 build | `npm run build -- --outDir %TEMP%\t80-dist-check --emptyOutDir` | exit 0：`index-vxsm0Qsx.js` 734,855 B `079b0802c57561753e0173e1141630c7c9f77eab9e81107df3b5faed14b0b362`、CSS `index-CoKsg9pB.css` 5,040 B `22f00de2…`、`pvfWorker-MReVFexR.js` 87,347 B `4fd8c382…` |
| 主门禁默认 | `node web-client/scripts/audit/scan-unverified-semantics.mjs --out …report.json --quiet` | **exit 0**；`summary={blockers:0, warnings:0, infos:50, consumedSemantics:107, fallbacks:132, fallbackConsumed:40, codeMagic:912, commentMagic:405, ignoredHits:457}`（t76 扩大扫描后合流快照） |
| 主门禁 strict | `--strict --quiet` | **exit 0** |
| 主门禁全量 | `--all-src --quiet` | exit 0 |
| 主门禁自检 | `node --test web-client/scripts/audit/scan-unverified-semantics.test.mjs` | **16/16** |
| 行为门禁默认（t76） | `node web-client/scripts/audit/scan-behavior-drift.mjs --out …behavior-drift-report.json --quiet` | **exit 0**，blockers 0/warnings 0；`models['monster.moveSpeed'].stats = {total:1052, driftSamples:0, driftFraction:0, zeroLiftSamples:0, overDashSamples:0, stepOverStopSamples:0, pipelineApplied:true, clampPresent:true, tickHz:60, ratioRange:{min:1,max:1}}`；8 项 sanity `outOfRange=0`（含 monsterHitstunMs 292 样本 220..520、attackDelayMs 495 样本 300..7000） |
| 行为门禁 strict（t76） | `--strict --quiet` | **exit 0** |
| 行为门禁反例（t76） | `--demo t48 --out …demo-t48.json --quiet` | **exit 2**（期望，R9-behavior-drift） |

- 说明：`physics` 的 `R2-A4 hitstunAfterHitMs 消费点` 源码断言锁定 `hit.delayMs > 0 ? hit.delayMs : this.profile.lineA.fallbacks.hitstunAfterHitMs`，t80 保留 `hit.delayMs` 命名（策略覆盖时写回 `hit.delayMs = hitstunPol.delayMs`），未改 tests/physics。
- 说明：t76 行为门禁 R9/R10 按旧 Web 参考校验移动速度/包络等；t80 未改移动速度/attackDelay 基值/hitRecovery 回退表/HP/伤害/技能冷却，只改 attackSpeed 缩放（回退旧基线）与受击初速/硬直（新增 provisional 告警与 opt-in），三套门禁复跑均 exit 0，无新增 blocker/warning。

## 8. 遗留 / 未实证（如实）

- **PC 真实 `[attack speed]` 语义/公式仍未实证**：现默认 legacy 不缩放（回退旧 Web 基线 220/520/1500×jitter；`.ani` 时序不除 scale）；`scalePolicy='divide'` 只是显式 opt-in 的旧占位。待 reverse/实录校准后改 profile/回退表，不改逻辑。
- **怪物受击硬直公式未实证**：默认 `pc-evidence`（damage/down 199ms，不消费 hitRecovery；`hitStopRaw=60` 仍为工具默认 provisional，见 t65 的 `lineA:` 告警）；`web-formula`（520−0.22×rec）是显式 opt-in 的旧 web 自造公式；t3 U6 怪物是否沿用玩家公式仍未证实。
- **`.atk [push aside]` PC 消费点未定位**（§11#9）：×3.6 为旧 Go 近似/未实证，**t83 起默认不消费 knockbackX（保持 reaction 800/400）**，仅 `lineA.pushAsidePolicy='legacy-go-times-3.6'` 显式 opt-in 才用（provisional、告警+登记）；负值（48 个，min −850）语义未评估 → 回退 reaction 原速并登记待校准（未做实体位移实测/录屏比对）。
- **hitRecovery 异常阈值 20000** 为数据 sanity 阈值（真实 max 9,600,000，nugol），非 PC 规则；仅 clamp + 告警，不改变数据文件。
- `resolveMonsterHitstunMs` 现在引擎默认路径不调用、仅 `web-formula` opt-in 调用；t76 `scan-behavior-drift` 的 sanity 仍调它做数据分布统计（t76 脚本，非 t80 范围），输出 292 样本 220..520。
- `wiring-audit` 的 `AI-08` pending 项（pattern `resolveMonsterHitstunMs\(` expect absent）现已 observed=true → 会在报告里标 `stillOpen=false`（pendingUnexpectedlyFixed），脚本仅打印、不失败（run-acceptance 中 wiring-audit PASS）；该脚本与 acceptance 矩阵属 t43/test-engineer 范围，建议同步 AI-08 状态。
- tracked `dist/` 未重建（按约定由 captain 统一重建）：baseline 13/14、run-acceptance 14/16。
- 未做：真实启动（浏览器）录屏级验证 main 告警只输出一次；只有构造器路径单测 + 源码顺序断言 + 探针（21 条）。

## 9. 文档快照（2027-01-01 21:09）

| 文件 | 字节 | sha256 |
|---|---|---|
| `docs/verify/line-a/t80-engine-audit.md`（本文件，含 §9 前） | 21,156 | `7777c351fecc1233c2550bb33b3a88fc8c7e5fcdb052979affc098385fe8f03b` |
| `docs/impl/battle-feel.md` | 81,003 | `44be6152cd5f76b370970d78c7bc9a3c3d003090b5a4735280b65b588972f2c6`（追加 §16 后） |
| `docs/impl/line-a-physics.md` | 87,063 | `49d35bfd00ea852ae7bfc261cddb8209cc6837f2296cdff4ee4b8b6d49eceff0`（追加 §20 后） |
| `docs/impl/line-b-data-ai.md` | 128,504 | `042d065a9a979f6927afa7818d23ab2b910a5c21fe3f8df60e68daae25ff3332`（追加 §17 + §11.1 修订注记 + §6 resolveMonsterHitstunMs 注记后） |