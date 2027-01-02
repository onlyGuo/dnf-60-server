# t75 行为层全盘自检报告（self-audit-2）

> **任务**：t75（web-auditor，attempt `6c72b9fc-f3fd-4368-a85b-1f2e90039157`）。用户 2027-01-01 19:52 要求「全盘扫描自检，不要一点一点测试再提给你，自动发现然后修」。
> **性质**：新一轮**行为层**审计（不是重复 t57 的标记误用）：看「未实证/不可信值是否进入玩家可见行为、数值量级是否合理、与旧 Web/已实证 PC 的差异」，不以「有无告警/门禁 warnings=0」论合规。
> **写范围**：`docs/audit/self-audit-2.md`、`docs/audit/self-audit-2.json`、`web-client/scripts/audit-selfcheck/**`。**未改**产品源码/测试/dist/Java；**未改** `docs/test/acceptance-matrix.md`、`scripts/acceptance/**`、`scripts/audit/scan-unverified-semantics.mjs`。
> **机器可读清单**：`docs/audit/self-audit-2.json`（20 条 findings + 20 条 autoRules + 12 条遗留复核 + 统计 + 首轮勘误）。
> **自动扫描**：`web-client/scripts/audit-selfcheck/scan-behavior-audit.mjs`（只读）。复跑：`cd web-client; node --experimental-strip-types scripts/audit-selfcheck/scan-behavior-audit.mjs`。产物：`scripts/audit-selfcheck/out/scan-result.json`、`out/scan-summary.md`（v2）。首轮 20:00:38 的错误版保留为 `out/scan-summary-v1-buggy.md` / `out/scan-result-v1-buggy.json`（勘误见 §2.3）。

---

## 1. 执行摘要（结论先行）

1. **t73 已把「怪物移动速度」回退到旧 Web 包络**（goblin 300→69.23 px/s、400→92.31、≥546→126 px/s），并修好了步进限幅与出生越界不瞬移（探针 flips=0、overshoot=0、hits=1）。**但 t73 的「moveSpeed<=0 → 0 不移动」在真实管线上不可达**：`mobDefaults.resolveMobDefaults` 用 `raw !== 0` 判 truthy，把 59 只 `moveSpeed=0` 的固定怪当「缺失」→ 缺省 300 → 69.23 px/s 仍然会追人（**SA2-01, blocker**，新发现，与 t73 声明的「71 个固定怪→0」直接冲突）。同机制还吞掉 `attackSpeed=0`（22 只）与 `hitRecovery=0`（17 只）。
2. **另一个更隐蔽、总量更大的「把相对合理的旧值换成未实证数据」**：`attackSpeed ÷ scale` 同时作用于 `windup 220`、`total 520` 与 `attackDelay 1500`。真实 `.mob attackSpeed` 中位 750、**740/1052（70.3%）低于 1000** → 这些怪的出招动作与冷却被放慢 1.33–2.5 倍。goblin（attackSpeed 400）：windup 550ms / total 1300ms / 攻击间隔 2812.5–4125ms（旧 Web 为 220/520/1125–1650）。t48 的「÷scale」是占位公式（t3 只证 1000=100%），t65 只加了告警。**SA2-02 (high)**。
3. **t73 回退到旧包络的代价**：包络 `clamp(moveSpeed/260, 0.85, 2.1) px/tick` 把 **794/1052（75.5%）的怪封顶在 126 px/s**（2.1 px/tick）；raw 中位 700 → 126（5.56× 差），≥546 的怪全部同速。玩家 walk 143 / dash 286 → 怪最快只有玩家走路的 88%。这是旧 Web 行为、不是回归，但它抹平了 75.5% 怪的速度差异。**SA2-03 (high，待 t74 实证)**。
4. **技能冷却被自造 clamp 截断**：真实 `.skl [cool time]` 600 个值（300 个技能）：中位 20000ms、p75 40000、p90 60000、max 200000；**119/300 个技能有 >25000ms 的值**，而 `resolveCooldown` 把它们夹到 `clampMaxMs=25000`（例：lightningdragon [45000]→25000、jumppowerup [25000,105000]→25000、magicalattackup [40000]→25000）；另有 4 个技能 <700ms 被抬到 700。**SA2-04 (high)**。
5. **`.mob [hit recovery]` 在 damage/down 反应下完全不参与硬直**：`computeHitReaction` 的 class 1/2 分支固定 `delay=trunc(0.6×333)=199ms`（hitStopRaw=60 工具默认）、speed=800/400、accel=−4020/−2010；只有 else（reaction=none / damage except human）用 hitRecovery 插值。真实 `.atk damageReaction`：damage 2057 / down 1172 / none 303 / damage except human 21 → **90.4% 走不走 hitRecovery 的分支**；`.mob hitRecovery` 中位 900、p90 1300、最大 9,600,000（nugol）。`resolveMonsterHitstunMs` 是死代码。**SA2-05 (high)**。
6. **`[push aside]` 不生效**：`damageSingleMonster` 的 `knockbackX` 入参在函数体内从未使用（仅签名），初速只由 reaction 决定（damage 800 / down 400）；真实 `.atk pushAside` 非零 2585/2915（中位 100、p90 450、max 7100）、技能表里的击退值全部形同虚设。**SA2-06 (high)**。
7. **引擎内 lineA 逐项告警路径不可达，但告警实际可见（低危治理）**：`main.ts:510` 先 `setPhysicsProfile(loadRes.profile)`（此时 `this.dungeon` 未创建，`this.dungeon?.setPhysicsProfile` 是 no-op），`:530` 才 `new PvfDungeonEngine(..., this.physicsProfile)`（构造仅赋值）；`warnLineAProvisional`（dungeonEngine:798-810）只在 `setPhysicsProfile` 调用 → 引擎内该路径不触发。**但实测 `loadPhysicsProfileDetailed(\u0027ch12\u0027).warnings` 有 21 条 `[lineA:*]`（hitStopRaw 60、hitstop 0、liftUpVz 1、downTicks 42、fallbacks 500/320、invuln 2000/1500/1300/650、gravity 1980/900/1512 等），且 `main.ts:516` 每次启动逐条 `console.warn`** → 玩家/测试可见告警不缺；属治理项（与 R5-02/SC-01 low 一致）。**SA2-07 (low)**。
8. **HP 公式量级脱钩**：`max(60, round((95 + 7.5L² + 38L) × (1+diff×0.35) × roleMul))`：lv1=141、lv10=1225、lv20=3855、lv30=7985、lv40=13615、lv50=20745、lv60=29375、lv70=39505（normal/diff0）；champion ×1.85、boss ×3.8（lv60 boss 111625）。真实怪物 level 中位 35（p90 60、max 80）→ 中位怪约 10,613 HP；真实 `.mob HP MAX`（n=1132：中位 200、p90 1050、max 20000）在 t61 后被默认 `ignore` → **同 level 不同 HP MAX 的怪血量相同**。**SA2-08 (medium)**。
9. **怪物伤害公式** `max(6, round((12 + L×4.5) × (1+diff×0.25)))`：lv1=17、lv10=57、lv35≈170、lv70=327；真实 `.atk damage`（443 个：中位 200、p90 2500、max 1000000）、`damageBonus`（1799）、`absoluteDamage`（167）、`activeStatus`（739）都没有用于怪物攻击。**SA2-09 (medium)**。
10. **`computeDamage` 仍未传 `.atk`**：调用只有 `profile/attackPower/backAttack`（4531-4535）→ `damagePercent/damageBonus/absoluteDamage` 走回退 100/0/0 并告警；`.atk [damage]`（443）与 `[absolute damage]`（167）从未进入技能伤害（普攻另用 `composeBasicAttackDamageTs` 消费 `damageBonus`）。**SA2-10 (high，E-06 未做)**。
11. **t66 只加告警未数据化**：15 处 `applyHitboxDamage` 硬编码矩形（t66:skill-rect×15）、14 处 `maxHoldMs` 字面量（t66:skill-hold×15）、**24 处技能倍率字面量**（`baseSkillDmg × 2.25/3.1/3.45/0.28/…`）、**4 组枪手子弹资产**（speed 10.5/16.5/14.0/15.0、rangePx 390/540/440/470、pierce 3/2/1/1）、**7 处 `pierceLeft` 99/999**。**SA2-11 (medium)**。
12. **`resolveCoefRange('combat.variance.damageRoll', undefined, …)` 仍硬传 undefined** → profile 的 damageRoll 永不生效（B-21 未修，固定 0.92–1.08）。**SA2-12 (medium)**。
13. **`weaponCooldownMul`/`weaponMpMul` 未传入**（2406/2414 的 resolveMpCost/resolveCooldown 调用只有 commandAdvantageRaw）→ `.chr [weapon skill info]` 冷却/MP 倍率永远不生效（E-07 未做）。**SA2-13 (medium)**。
14. **数据/配置少数与状态**：PROVISIONAL_FALLBACKS 132 键（numeric 87 / 非数值登记 45；profile status：verified 7、unverified 25、no-profile-key 100）；combat.ts 之外直读回退表 **0 处**（B-01 已被 t65 修）；lineA 直读 31 处（t66 加了 warn，引擎内路径不可达但 main:516 已输出 21 条 lineA 告警 → SA2-07 low）。
15. **已修回归守卫**（探针/scanner 验证仍成立）：A-01 isBoss 仅 sp.role===3（:1146）+ HP 用 isBoss?3:sp.role（:1221）；A-02 背击保持主暴击率；A-03 HP MAX 默认 ignore；A-04 hit info 不再入 reach；A-05 hitPoint 公式；A-14 think/dest 节拍已撤销（每 tick decision.action，无 `advanceMonsterIntentTimers(`/`monsterChaseStep(` 调用，仅 dead import R5-01）；B-04 rawAtk 自造下限已移除；B-06/E-13 消耗品收到 1:47 ack 后才按 PVF stackable 数值应用；t73 goblin 69.23/400→92.31/≥546→126、直接 0→0、步进限幅、出生越界不瞬移。

**最可能导致实机「怪异」的候选排序**（详见 §4.2 与 JSON `rankedWeirdness`）：SA2-01（0 速怪仍动）> SA2-02（攻速 ÷scale 拖慢 70% 怪）> SA2-03（75.5% 怪同速 126）> SA2-04（119/300 技能冷却被压到 25s）> SA2-05（hitRecovery 不生效、硬直固定 199ms）> SA2-06（pushAside 不生效、击退全同）> SA2-08（HP 量级/HP MAX 忽略）> SA2-09（怪伤害 12+4.5Lv 未用 .atk）> SA2-10（computeDamage 未传 .atk）> SA2-11（技能字面量）> SA2-12 > SA2-13 > SA2-14（attackSpeed=0/hitRecovery=0 被缺省吞）。

---

## 2. 方法、快照与复跑

### 2.1 快照（以运行时工作区字节为准；t73 最终字节）

| 文件 | sha256 前16 | 行数 | 字节 | mtime | 备注 |
|---|---|---|---|---|---|
| `web-client/src/dungeonEngine.ts` | `868EEE51859BC2E7` | 6275 | 280222 | 19:49:31 | t73 最终字节 |
| `web-client/src/data-pvf/monsterAi.ts` | `600B3C1BBA486A20` | 1013 | 54489 | 20:18:59 | t78/R6-04（tickHz 口径告警；+24 行，行号已按新版重采） |
| `web-client/src/data-pvf/combat.ts` | `01915AFADD2624A4` | 687 | 53628 | 19:44:18 | t73/t65 |
| `web-client/src/pvfCatalog.ts` | `5B5852FF1C505CDF` | 3234 | 125791 | 16:46:17 | t65/t66 |
| `web-client/src/main.ts` | `A33A9D97DA8B2369` | 6179 | 246135 | 16:27:09 | t66 |
| `web-client/src/data/battleTiming.ts` | `ED76AFF4DB326B99` | 600 | 32573 | 16:53:28 | t65 |
| `web-client/src/data/physicsProfile.ts` | `486889E03941901A` | 1369 | 64629 | 16:41:12 | t65 |
| `web-client/src/data-pvf/mobDefaults.ts` | `753BB32A81108D54` | 102 | 5460 | 16:45:45 | t65 |

数据源：`analysis/pvf/params/{mob,skl,atk}.json`（1,135 / 1,351 / 3,570 文件）、`analysis/pvf/scripts/{mob,skl}.json`（原始 kv：think term 638 只、cool time 600 值等）；参考 `docs/compare/web-vs-pc.md`、`docs/reverse/{motion-physics,combat-skill-damage,monster-dungeon-ai}.md`、`docs/audit/pvf-semantics-evidence.json`（140 条：verified 79/provisional 30/unverified 19/unknown 12）、`docs/audit/unverified-semantics-misuse.md`（t57 75 项）、`docs/verify/line-b/t73-move-speed-rollback.md`、`docs/verify/line-a/t66-p1-engine.md`、`docs/verify/line-b/t65-p1-data-semantics.md`。

### 2.2 扫描与探针（可复跑）

```powershell
cd web-client
node --experimental-strip-types scripts/audit-selfcheck/scan-behavior-audit.mjs
# 产物：scripts/audit-selfcheck/out/scan-result.json、out/scan-summary.md（= scan-summary-v2.md）
```

- **扫描规模**：mob 1,135 / skl 1,351 / atk 3,570；回退键 132；源码 9 个文件（含 mobDefaults/mapParser）共 19,570 行（`Get-Content` 口径：dungeonEngine 6275、main 6179、pvfCatalog 3234、monsterAi 1013、combat 687、battleTiming 600、physicsProfile 1369、mobDefaults 102、mapParser 135）。
- **方法**：① 真实数据遍历（params/mob → moveSpeed/attackSpeed/attackDelay/hitRecovery/level/HP MAX 分布；scripts/skl 顶层 kv；params/atk 字段）；② 导入真实 TS 纯函数（`resolveMobDefaults`、`resolveMonsterProgression`、`decideMonsterAction`、`computeMonsterMaxHp/AttackDamage`、`computeHitReaction`、`resolvePlayerHurtFeedback`、`resolveCooldown/MpCost` 等）跑量级与 60Hz 行为探针；③ 源码消费点正则扫描（回退表直读、lineA 直读、字面量、调用参数）；④ 人工复核 t57 遗留与 t61/t65/t66/t73 报告。
- **统计**（`scan-result.json`）：moveSpeed n=1052（0:59、缺失 83）；attackSpeed n=1052（<1000:740、=0:22）；attackDelay n=494（缺失 641）；thinkTerm n=638；destTerm n=637；hitRecovery n=1052（=0:17、max 9,600,000）；HP MAX n=1132；level n=1055；skill cool 600 值/300 技能（>25000 的 119、<700 的 4）、mp 682/341、cast 374/187；atk damage 443/damageBonus 1799/absolute 167/activeStatus 739/pushAside 2915/liftUp 2953。

### 2.3 首轮（v1）勘误（captain 已指出，已修并重跑）

| v1 现象 | 原因 | v2 修正与结果 |
|---|---|---|
| §5 样本全显示 69.23 px/s（golemmaster2 1400、chiefmong 0、flaghillgab 400） | `params/mob.json` 的 moveSpeed/attackSpeed/width 是**数组**；v1 直接传 `resolveMonsterProgression`（`typeof !== 'number'` → 缺省 300） | v2 `first()` 解包：goblin 300→69.23、flaghillgab 400→92.31、golemmaster2 1400→126；**chiefmong raw=0 仍 69.23 属真实产品问题（mobDefaults 把 0 当缺失→300），已单列 SA2-01（不是脚本 bug）** |
| §4 技能 n=0 | 读了 `params/skl.json`（派生，无顶层 [cool time]/[consume mp]/[casting time]） | v2 读 `scripts/skl.json` 顶层 kv：cool 600 值/300 技能（>25000:119、<700:4）、mp 682/341、cast 374/187 |
| §7 `intentTimersRemoved:false` | v1 布尔语义写反（把“存在调用”写成 Removed） | v2 按「代码行（排除注释/字符串）无 `advanceMonsterIntentTimers(` / `monsterChaseStep(` 调用」→ **true**；残留仅 import 行 40/47（R5-01 dead import） |
| §5 HP 样本 goblin 141（HP MAX=70，percent 141） | v1 读 `o.hpMaxMultiplier=undefined`（HP MAX 在 `abilityCategory[]`）；且未写 level/diff/role | v2 取 `abilityCategory[stat='HP MAX'].multiplier`：goblin lv1/diff0/role0 → HP 141（percent-of-base 99）；golemmaster2 lv60 → 29375（percent 264375）；level 中位 35 |
| §7 directFallbackReads=1 | 把 battleTiming.ts:393 的注释行算进去 | v2 过滤注释 → **0** |
| §6 探针 attacks=1/hits=0 | 探针未按引擎顺序先 `m.stateMs += dtMs`（引擎 stepMonsters:4669 后传 `stateMs - dtMs`） | v2 修正：goblin attacks=1/hits=1；speed2000 → attacks=4/hits=4；flips=0/overshoot=0 |
| §2 `thinkTerm {n:0}` | params/mob.json 无 thinkTerm（只有 destinationChangeTerm） | v2 从 scripts/mob.json 顶层 kv 统计：n=638、min 10、median 500、max 3000 |

> v1 产物保留在 `web-client/scripts/audit-selfcheck/out/scan-summary-v1-buggy.md` 与 `scan-result-v1-buggy.json`；v2 结果写入 `out/scan-summary.md`（=v2）与 `out/scan-result.json`。**本报告与 JSON 不使用 v1 的错误样本。**

---

## 3. 数值量级对比表（真实 PVF ↔ 当前生效 → 旧 Web/玩家基准）

### 3.1 怪物移动速度（n=1052 有 moveSpeed；83 缺失）

| 口径 | 值 |
|---|---|
| 真实 `.mob [move speed]` | min 0、p10 300、p25 550、中位 700、p75 900、p90 1000、max 2000、mean 717 |
| 当前生效（t73 legacy 包络：`clamp(v/260,0.85,2.1)px/tick×60`） | min 0、p10 69.23、p25–max 126（**75.5% 饱和 2.1px/tick**）、mean 112.75；触底 0.85→51 px/s 的 15 只 |
| 对照旧 Web（t73 之前「直读 px/s」/更早旧 Web 包络） | 直读：300→300 px/s（t48 起的实机问题，快 4.3×）；旧包络：300→69.23、400→92.31、≥546→126（t73 已回退到此） |
| 玩家基准（已实证） | walk 143 px/s（×119/114/95）、dash 286 px/s（×238/136/114） |
| 异常 | rawspeed 700 在包络下 126（**5.56× 差**）；2000→126（15.9×）；`moveSpeed=0` 的 59 只经 mobDefaults→300→**69.23 px/s（SA2-01）**；`1≤v<80` 0 只；缺省 83 只→300→69.23 |

### 3.2 攻击节奏 / 攻速（n=1052）

| 口径 | 值 |
|---|---|
| `.mob [attack speed]` | min 0、p10 400、p25 500、中位 **750**、p75 1000、p90 1000、max 2000；**<1000：740（70.3%）**、>1000：67、=0：22 |
| 生效 `windup=220/scale` | p10 220、中位 293.3、p90 550、max 1100 |
| 生效 `total=520/scale` | p10 520、中位 693.3、p90 1300、max 2600 |
| `.mob [attack delay]` | n=494（**缺失 641=61%**）、min 300、中位 1500、p90 2500、max 7000 |
| 生效攻击间隔（`delay/scale × [0.75,1.10)`） | n=481、min 428.6、中位 **2142.9**、p90 4285.7、max 12500、mean 2556.6 |
| 代表怪 | goblin（as=400、delay=1500）：windup **550**、total **1300**、间隔 **2812.5–4125**ms（旧 Web 220/520/1125–1650）；flaghillgab（as=320、delay=3000）：687.5/1625/7031–10312ms；golemmaster2（as=1000、delay=1000）：220/520/750–1100ms |
| 其它节奏数据 | thinkTerm n=638（10–3000，中位 500；t66 后**不消费**）；destTerm n=637（100–1e9，中位 500；不消费）；hitRecovery n=1052（中位 900、p90 1300、max 9.6M；**仅 else 分支用**） |
| 旧 Web 基准 | 固定 windup 220 / total 520 / attackDelay 1500×jitter（未按 attackSpeed 缩放） |

### 3.3 HP / 伤害

| 项 | 值 |
|---|---|
| HP 公式 | `max(60, round((95 + 7.5L² + 38L) × (1+diff×0.35) × roleMul))`；roleMul normal 1 / champion 与 superChampion 1.85 / boss 3.8 |
| HP 分档（diff0、normal/champion/boss） | lv1 141/260/534；lv10 1225/2266/4655；lv20 3855/7132/14649；lv30 7985/14772/30343；lv40 13615/25188/51737；lv50 20745/38378/78831；lv60 29375/54344/111625；lv70 39505/73084/150119；diff3 normal：lv1 288、lv60 60219 |
| 真实 level | n=1055、min 1、中位 35、p90 60、max 80、mean 34.98 |
| 真实 HP MAX | n=1132、min 1、p10 90、p25 115、中位 **200**、p75 510、p90 1050、max 20000、mean 615（t61 后默认 ignore，不参与 HP） |
| 代表怪 HP（当前） | goblin（lv1、HP MAX70）→ **141**（percent 策略 99）；flaghillgab（lv8、HP MAX70）→ 879（615）；golemmaster2（lv60、HP MAX900）→ **29375**（264375）；chiefmong（lv65、HP MAX1160）→ 34253（397335） |
| 怪物攻击伤害（12+4.5Lv、diff0.25、min6） | lv1 17 / lv5 35 / lv10 57 / lv20 102 / lv30 147 / lv40 192 / lv50 237 / lv60 282 / lv70 327（diff3 +0~1） |
| 真实 `.atk` | damage 443（min −1000、med 200、p90 2500、max 1000000）；damageBonus 1799（−2300..5000）；absoluteDamage 167（0..40000）；activeStatus 739；stuck 120；knuckBack 515；bounce 125；liftUp 2953；pushAside 2915 |
| 玩家基准（.chr） | atfighter initial hp max 210.0 / mp max 110.0；物理攻击 7.0 等（level 1 基准；仅作量级参考） |

### 3.4 技能（.skl 顶层 kv：300 技能有 cool time、341 有 consume mp、187 有 casting time）

| 数据 | 分布 |
|---|---|
| `[cool time]`（600 值） | min 0、p10 4000、p25 8000、中位 **20000**、p75 40000、p90 60000、max 200000、mean 30990.6；**119/300 技能有 >25000 值**、4 个有 <700 值、3 个全 0 |
| `[consume mp]`（682 值） | min 0、p10 1、p25 30、中位 164、p75 680、p90 1200、max 9000、mean 537.6 |
| `[casting time]`（374 值） | min 0、p10 300、p25 500、中位 500、p75 700、p90 1000、max 2000、mean 611.3 |
| ② 值插值实测 | `resolveSkillSeriesValue([17,130],5,10)=67.22`；maxLevel 缺失回退第 1 值 17（t65 修） |
| `resolveCooldown` 实测钳制 | jumppowerup `[25000,105000]`→**25000**；lightningdragon `[45000]`→**25000**；magicalattackup `[40000]`→**25000** |
| 回退公式 | 缺 [cool time]→2400、缺 [consume mp]→16+3×L、缺 [casting time]→不读条；clamp 700..25000（回退表 unverified） |

### 3.5 玩家/受击常量（lineA / profile，当前生效）

| 项 | 当前值 | 状态 |
|---|---|---|
| hitStopRaw | 60（→ s=0.6 → delay=trunc(0.6×333)=**199ms**） | provisional/uncertain（工具默认） |
| reaction damage / down（computeHitReaction） | damage：speed 800、delay 199、accel −4020、branch reaction1；down：speed 400、delay 199、accel −2010、branch reaction2 | 依 t1 §5.2 结构；数值 provisional |
| 玩家受击反馈 | hitstun 199ms、knockback 400 px/s、accel 2010（位移≈v²/2a ≈ 39.8px） | provisional；warn 一次（resolvePlayerHurtFeedback） |
| 无敌 | onCharacterLiveMs 2000、grabMs 1500、grabLoopMs 1300、monsterHitMs 650 | provisional（旧 TS 硬编码） |
| hitstop.ticks | 0（独立顿帧禁用） | 未定位，默认禁用 |
| downTicks | 42（约 700ms） | provisional |
| liftUpVz.scale | 1.0 | provisional |
| 掉落物/投掷物重力 | 1980 / 900（stinger）/ 1512（grenade） px/s² | provisional |
| 后跳 / 跳跃缺省 | recoilVxPerTick 4.4、vzPerTick 4.2（px/tick）；jumpVzFallback 430 px/s | provisional |
| 近战 Y 容差 | 42px（`ext:player.melee.verticalTolerancePx`） | provisional |
| 游戏 tick | 60Hz（tickHz） | 已实证 |

---

## 4. 行为探针（60Hz 模拟，真实数值）

### 4.1 探针结果（`scan-result.json` 的 `behaviour`）

| 探针 | 输入 | 结果 | 解读 |
|---|---|---|---|
| goblin_from600 | moveSpeed 300（→69.23 px/s）、attackSpeed 400、attackDelay 1500、初始 x=100、玩家 x=600、8s、dt=16.67 | finalX 539.6；flips **0**；attacks 1；hits **1**；maxStepX 1.154；minGap 60.38；overshoot **0** | t73 步进限幅有效：停在 reach 72 内（≈60px 处）、不越过、不翻转、命中 1 次 |
| slowAttack_ms2000 | moveSpeed 2000（→126 px/s）、attackSpeed 1000、attackDelay 1000、玩家 x=600、8s | finalX 538.9；flips 0；attacks 3–4；hits 3–4（jitter 用 Math.random，每次重跑 3–4 次不等）；maxStepX 2.1；overshoot 0 | 封顶 2.1px/tick 下步长（2.1）< stop 12，不越过；攻击全部命中 |
| zeroSpeed（直接给 caps 0） | moveSpeed 0 | finalX 100；movedTicks 0；attacks 0 | 纯函数分支 `speedRaw<=0 → 0` 正确 |
| zeroSpeedAfterDefaults（经 resolveMobDefaults） | raw moveSpeed 0 → defaultsValue **300**、caps 300 | finalX 539.6；movedTicks **371**；attacks 1；hits 1 | **SA2-01**：真实管线 0 被 default 吞 → 会移动（t73 的 0 分支不可达） |
| clampedBelow80 | raw 40 | value **80**（source clamped） | 下限 clamp 仍存在（真实数据 0<v<80 为 0 只） |
| spawnOutsideWalkRect | 出生 x=−50（rect.x=0→xMin 18）、target 600、3s | t0 x=−48.8 → t1 20.4 → t2 89.6（首步 1.15px，**不瞬移到边界**） | t73 clampMonsterMoveToWalkRect 有效 |
| spawnOutsideHigh | 出生 x=1200（rect max 882） | t0 1198.8 → t1 1129.6 → t2 1060.4 | 高侧界外也按步长进界内 |
| chaseStepBoundary | toTarget 1000/300/14/0/5/−3、stepPx 1.1538/1.15、stop 12/6 | 均按 sign×min(step, abs(d)−stop)（≤stop 返回 0） | t73 限幅纯函数有效 |
| yScaleVsX | goblin（moveSpeed 300） | xStep 1.1538 px/tick、yStep 0.65×=**0.75** px/tick | Y 轴 0.65 未实证（旧 Web 现状） |
| hurtTick（stepMonsterHurtTick） | hit: vx 400、accel −2010、grounded | 1 tick 后 x 106.67、vx 366.5（hit）；down（vx 400）→ vx 328（downFriction 0.82） | 受击/倒地物理按旧 lineA 数值进行 |

### 4.2 最可能导致实机「怪异」的候选排序

1. **SA2-01**：59 只固定/0 速怪仍以 69.23 px/s 追玩家（与 t73 声明冲突；blocker）。
2. **SA2-02**：70% 怪（attackSpeed<1000）出招与冷却被 ÷scale 拉长 1.3–2.75×（goblin 550/1300/2812–4125ms）。
3. **SA2-03**：75.5% 怪同速 126 px/s（中位 raw 700→126，5.56×差）。
4. **SA2-04**：119/300 技能冷却被 clamp 25000 压短（最高 200s→25s）。
5. **SA2-05**：hitRecovery 不参与 damage/down（硬直固定 199ms）。
6. **SA2-06**：pushAside 不生效（击退全同 800/400）。
7. **SA2-07（low）**：引擎内 `warnLineAProvisional` 路径不可达（main:510→530）；但 main:516 已输出 loadRes.warnings 21 条 `[lineA:*]`，告警可见；仅建议统一路径。
8. **SA2-08**：HP 公式量级（中位怪 ≈10.6k；HP MAX 被忽略）。
9. **SA2-09**：怪物伤害 12+4.5Lv（lv70=327）未用 .atk。
10. **SA2-10**：computeDamage 未传 .atk（damage 443/absolute 167 走回退）。
11. **SA2-11**：技能倍率/时长/矩形/子弹硬编码（24/14/15/7/4组）。
12. **SA2-12**：damageRoll profile 不生效（undefined）。
13. **SA2-13**：weapon 冷却/MP 倍率未传。
14. **SA2-14**：attackSpeed=0（22）/hitRecovery=0（17）被缺省吞。
15. **SA2-15**：状态异常/潜能爆发仍是 web 字面量（T66 表）。
16. **SA2-16**：learned-skill 旁路仍存在。
17. **SA2-17**：`.ai` 未接，think/dest 已不消费（无 PC 状态机）。
18. **SA2-18**：数据极端值（hitRecovery 9.6M、destTerm 1e9 等）无 sanity。
19. **SA2-19**：verified 系数/helper 闲置（E-08）。
20. **SA2-20**：其它遗留（连段/评分、[ratio]/[half]/immune、.map 列 5..7、isRanged 正则）。

---

## 5. 可执行清单（≥top 20；完整字段见 `self-audit-2.json` 的 `findings[]`）

| ID | 类别 | 严重度 | 用户可见症状 | file:line（快照） | 现状 vs 旧 Web/PC 证据 | 建议修复方向 | 验证方式 | 自动 |
|---|---|---|---|---|---|---|---|---|
| SA2-01 | A | blocker | 0 速固定怪仍会走（59 只） | mobDefaults.ts:78-98；pvfCatalog.ts:3028-3046；monsterAi.ts:190-257（t73 分支 223-231） | 0 被 raw!==0 当缺失→300→69.23；t73 期望 0→0；探针 zeroSpeedAfterDefaults | mobDefaults 仅把 undefined/NaN 当缺失，保留 0；0 由 progression 分支处理 | 单测+巡检（raw 0 ⇒ 速度 0） | 是 |
| SA2-02 | C | high | 70% 怪出招/冷却被拉长 1.3–2.75× | monsterAi.ts:258-267/517/523-530/616 | attackSpeed 中位 750（740<1000）；goblin 400→550/1300/2812–4125；旧 220/520/1125–1650；÷scale 未实证 | 回退旧固定值或仅动作缩放、profile 可配；等 t74 实证 | 单测+巡检分布 | 是 |
| SA2-03 | C | high | 75.5% 怪同速 126px/s | monsterAi.ts:190-257 | 794/1052 饱和 2.1px/tick；raw700→126（5.56×）；玩家 walk 143/dash 286 | 保留回退；包络参数可调；t74 实证 toPxPerSec | 巡检饱和比例 | 是 |
| SA2-04 | C | high | 119/300 技能冷却被压到 25s | combat.ts resolveCooldown clamp 700/25000 | 真实 cool p75 40000/p90 60000/max 200000；[45000]→25000、[25000,105000]→25000 | 去掉/放宽 clamp（仅告警或 profile 可配）；单测 >25000/<700 | 巡检 raw vs resolveCooldown | 是 |
| SA2-05 | C | high | 所有怪受击硬直固定 199ms；hitRecovery 不生效 | physicsProfile.ts:937-1002；dungeonEngine.ts:4601-4605；monsterAi.ts:701-717（resolveMonsterHitstunMs 死代码） | class1/2 固定 199ms；90.4% atk 是 damage/down；hitRecovery 中位 900 未用；resolveMonsterHitstunMs 死 | 按证据接 hitRecovery 或注明不消费；加异常值告警 | 单测 hitRecovery 变体 | 是 |
| SA2-06 | C | high | pushAside 不生效，击退全同 | dungeonEngine.ts:4514-4520/4619-4620；pushAside 来源 2145/2281 | knockbackX 未用；vx=dir*hit.speed（800/400）；pushAside 非零 2585/2915 | 接 pushAside 或明确不消费并移除误导 | 单测 pushAside 0/100/7100 | 是 |
| SA2-07 | C | low | 引擎内 setPhysicsProfile→warnLineAProvisional 不触发（main:516 的 loadRes.warnings 仍有 21 条 [lineA:*]，告警可见） | main.ts:273-276/510/516/530/540；dungeonEngine.ts:784-810 | main 510 在 530 之前；constructor 只赋值；warnLineAProvisional 只在 setPhysicsProfile；实测 loadPhysicsProfileDetailed warnings=21 含 lineA 各键 | 构造内或 530 后调用 warnLineAProvisional（统一路径） | 单测+静态顺序检查 | 是 |
| SA2-08 | C | medium | 同 level 怪血量相同；hpMax 被忽略 | monsterAi.ts:737-798 | HP 141/1225/…/29375/39505；level 中位 35；HP MAX 中位 200 被 ignore（t61） | 接 0:29/HP 数据；临时诊断量级告警 | 巡检 HP 表+相关性 | 是 |
| SA2-09 | C | medium | 怪伤害 12+4.5Lv（最大 327）未用 .atk | monsterAi.ts:808-838；dungeonEngine.ts:4823 | 真实 .atk damage 443/… 未用于怪攻击 | 接 .atk（同 SA2-10） | 巡检表+字段消费 | 是 |
| SA2-10 | D | high | .atk damage/absolute 不进技能伤害 | dungeonEngine.ts:4531-4535；combat.ts:273-280 | 调用未传 atk；回退 100/0/0 有告警；普攻另用 compose（damageBonus） | 传 atk/skillMultiplier；统一伤害路径 | 单测 atk 传入前后伤害 | 是 |
| SA2-11 | C | medium | 技能范围/时长/倍率/子弹为旧 web 常量 | dungeonEngine.ts 15 处矩形、14 处 maxHoldMs、24 倍率、7 pierce、4 组子弹 | t66 仅加告警（15+15）；其余无告警 | 接 .ani 帧框/.skl/技能参数表；逐项登记 | 巡检字面量计数 | 是 |
| SA2-12 | B | medium | damageRoll profile 不生效（固定 0.92–1.08） | combat.ts:367 | 第二参数 undefined；B-21 未修 | 传 profile combat.variance.damageRoll | 单测+静态检查 | 是 |
| SA2-13 | D | medium | 武器冷却/MP 倍率不生效 | dungeonEngine.ts:2406-2423；combat.ts:405-407/526 | resolveMpCost/Cooldown 调用未传 weapon*Mul | 从 .chr [weapon skill info] 读取传入 | 单测倍率生效 | 是 |
| SA2-14 | A | medium | attackSpeed=0(22)/hitRecovery=0(17) 被缺省吞 | mobDefaults.ts:78-98；monsterAi.ts:262-266/270-288 | attackSpeed 0→1000（100%）；hitRecovery 0→500；0 语义未实证 | 同 SA2-01 区分缺失与 0；给 0 语义 | 巡检 raw 0 计数+断言 | 是 |
| SA2-15 | C | medium | 状态异常/buff 仍是 web 字面量 | dungeonEngine.ts:318-326/339-360 | T66 表 7 键（8000/0.24/12/3500/2400/1.26/35000），有告警+可覆盖；.atk activeStatus 739 未用 | 接 .atk [active status]；否则标 C 类 | 单测/巡检 | 是 |
| SA2-16 | A | medium | 枪手未学技能 #41/#34 可放 | dungeonEngine.ts:1489-1502（1500-1501） | 旁路硬编码；服务端 0:19/1:31 权威 | 删除硬编码，仅按服务端技能记录 | 单测未学拒绝 | 是 |
| SA2-17 | C | medium | .ai 未接；think/dest 不消费（每 tick 重决策） | dungeonEngine.ts:4922-4936；monsterAi.ts:303-307；mobParser.ts:104/319 | t66 A-14 撤销节拍；.ai 缺；sight 508/warlike 852 未消费 | 接 .ai（DestinationSelect/Action/MoveMethod）；短期标注 | 单测 .ai 驱动 | 是（静态） |
| SA2-18 | B | medium | 数据极端值（hitRecovery 9.6M、destTerm 1e9） | params/mob（stats）；mobDefaults.ts 无上限；physicsProfile.ts:982-987 | nugol hitRecovery 9.6M；17 只 hitRecovery=0；destTerm 1e9 | 加 sanity 上限+告警 | 巡检 outlier 列表 | 是 |
| SA2-19 | D | medium | verified 浮动/属性缩放未生效 | combat.ts:447-477/491-509；ch12.lineA.json floatRandom | grep 0 调用；verified 0.9–1.1/0.8–1.2 未消费 | 接 rollHitVariance/applyAttributeReadScale/statusPermilleToRate/applySkillFlatScale | 单测+grep 调用 | 是 |
| SA2-20 | C | low | 连段/评分/地图/分类数据未消费 | dungeonEngine.ts:2209/4586；mobParser.ts:291-293/345-346；mapParser.ts | 连段 1.42/1.16/1.0、comboExpire 2800；[ratio]/[half]/immune、列 5..7、relativeLevel；isRanged 实为正则（153/1135） | 低优先级数据化；isRanged 结构取值 | 巡检/单测 | 是 |

> 旧 Web 对照字段均按 t57 报告/旧常量（220/520/1500、HP 95/38/7.5、7.45 …）填写；PC 实证见 `docs/reverse/*` 与 `docs/audit/pvf-semantics-evidence.json`（140 条）。「带告警但仍不可信行为」按本任务口径归 **C**（非「已通过」）。

---

## 6. t57 遗留复核

| 项 | 是否仍成立 | 玩家可见 | 优先级 | 处理建议 |
|---|---|---|---|---|
| B-07/B-08（15 矩形/15 maxHoldMs 只告警） | **成立**（t66 仅 warnOnce；行为未变） | 是 | medium | 接 `.ani` 0x0F/`.skl` 或技能参数表；见 SA2-11 |
| B-11/B-12/B-13（技能倍率/运行时字面量/子弹资产/pierce 99/999） | **成立**（未做） | 是 | high | 数据化；见 SA2-11 |
| B-05（状态异常/潜能爆发） | **成立**（T66 表外置 + 告警，但仍 web 字面量） | 是 | medium | 接 `.atk [active status]`；见 SA2-15 |
| E-06（`.atk` 多字段未接）/ B-21（damageRoll） | **成立**（4531-4535 只传 3 参数；combat.ts:367 undefined） | 是 | high/medium | 见 SA2-10 / SA2-12 |
| E-13 / B-06（消耗品） | **已修**（t61/t62）：`main.ts:1125-1142` 1:47 ack 后按 PVF 数值；失败不预加 | — | done | 保持回归守卫 |
| E-07（weapon 倍率） | **成立**（未传） | 是 | medium | 见 SA2-13 |
| E-08（verified helper 闲置；floatRandom 未消费） | **成立** | 是 | medium | 见 SA2-19 |
| A-01/A-02/A-03/A-04/A-05/A-14 | **已修**（t61/t65/t66；scanner t57Checks 全 true） | — | done | 保持回归守卫（AR-20） |
| R5-01（dead import advanceMonsterIntentTimers/monsterChaseStep） | **成立**（仅 import 40/47） | 否 | low | 删 import |
| SC-01（lineA provisional 告警可达性，R5-02） | **成立（low）**：引擎内 warnLineAProvisional 不触发；但 main.ts:516 输出 loadRes.warnings 21 条 [lineA:*]（实测）→ 告警可见 | 否 | low | 统一路径；见 SA2-07 |
| R3-02（fastknee/windmillroll 回退 240 vs 320/440） | **已修/不再成立**（t55 起 .ani 优先 565/400；t66 矩形/告警） | 是（已修） | — | 保留单测 |
| CE-03/CE-04（技能命中仍矩形；windup/total 220/520 回退） | **成立**（t66 只加告警；部分技能接 .ani 帧框） | 是 | medium | 见 SA2-11/SA2-02 |
| R2-A10 blocked（golden 浮空怪场景/BOX-03 未覆盖） | **成立**（`docs/impl/line-a-physics.md:284` 写明 t20 验收项） | 否 | low | 留给 t20 验收 |
| Boss 翻牌未达成 / 0:34 解析（RESULT-01） | **成立**（协议/结算线；本审计未重测） | 是 | medium | 交 t21/t22/t8 缺口线；行为层不关闭 |

---

### 6.1 t70/t72 复审遗留（R5/SC/R3/CE）复核

| 项 | 是否仍成立 | 玩家可见 | 优先级 | 处理建议 |
|---|---|---|---|---|
| R5-02 / SC-01（引擎内 warnLineAProvisional 不可达；main 510 早于 530） | 成立（low）；**main.ts:516 已输出 loadRes.warnings 21 条 [lineA:*]（实测）→ 告警可见** | 否 | low | 统一路径（构造/530 后调用）；见 SA2-07 |
| R5-03 / SC-04（B-05 的 7 键回退表留在 dungeonEngine.ts，未迁 combat.ts/证据表） | 成立 | 是（provisional 值） | medium | 迁入统一回退表/证据表；见 SA2-15 |
| R5-04 / SC-02（门禁默认未纳入 greedGrid/mobDefaults/physicsProfile/pvfCatalog；.stk 范围外读取归 ignored） | 成立（治理） | 否 | low | t76 扩文件清单/.stk scope 提示 |
| R5-05 / SC-05（windowContext diag token 窗口跨函数） | 成立（未独立复现） | 否 | low | t76 收窄窗口+反例夹具 |
| R5-06（CE-07 口径 partial 非 blocked） | 成立（文案） | 否 | low | CE 脚本/矩阵文案统一 |
| SC-03（R5-01+R3-02：dead import；:3022 注释仍旧 440/320） | 成立 | 否 | low | 删 import、修注释 |
| R3-03（destTerm=1e9 的 g3 旧目的地冻结） | **已不成立**（t66 A-14 撤销 think/dest 节拍、每 tick decision） | 否 | done | 保留回归守卫（AR-20） |
| R3-05（约 40.6% 怪有 [attack motion] .ani，其余走 220/520 回退） | 成立（本审计：497/1135 mobs 具 motions 字段） | 是 | low | t55:mob-attack-timing 告警已提示；补数据覆盖 |
| CE-07（.ai/CNRDAIThink 全量状态机、keep distance、intelligence、sight/vision/warlike、cooltime 分段未接） | 成立（partial） | 是 | medium | 同 SA2-17，接 .ai 解释器 |
| CE-15（% 上限/aux/target 的 provisional 假设未写入验收矩阵） | 成立（文案） | 否 | low | t43 补注；口径登记 |


## 7. 自动检测规则建议（给 t76 architect 与 test-engineer）

完整机器可读见 `self-audit-2.json` 的 `autoRules[]`（AR-01..AR-20）。要点：

1. **行为级断言优先于「warnings 计数」**：AR-01（0 速怪必须 0 px/s）、AR-04（.skl cool raw==resolve 输出）、AR-05（hitRecovery 变体对 damage/down 的 delay 是否变）、AR-06（pushAside 是否影响位移）、AR-07（lineA 告警启动可达性）、AR-10（computeDamage 是否传 atk）——这几条是「门禁为 0 但行为不可信」的直接补丁，建议接成 `run-acceptance` 的独立 `behavior-selfcheck` suite（不在现有 15 套内改动，只新增）。
2. **分布/量级巡检**：AR-02/AR-03/AR-08/AR-09 输出真实数据分布表（attackSpeedScale、windup、饱和比例、HP 表、怪物伤害表）并设阈值告警（例如 median windup>1.3×220、饱和比例>0.5、HP 与 HP MAX 相关系数）。
3. **静态字面量/接线守卫**：AR-10（computeDamage args）、AR-12（resolveCoefRange undefined）、AR-13（字面量计数白名单）、AR-16（learned skill）、AR-17（verified helper 调用）、AR-19（遗留数据消费者）、AR-20（t57/t61/t65/t66/t73 已修项回归守卫）。
4. **数据 sanity**：AR-14（raw 0 集合）、AR-15（outlier 值：hitRecovery>20000、destTerm>1e6、attackDelay>60000、HPMAX>20000）。
5. **可自动化 vs 需实证**：AR-01..AR-20 全部可用脚本/单测自动跑；**PC 真实换算前不可自动判定**的是 SA2-02（attackSpeed 缩放语义）、SA2-03（toPxPerSec 是否再缩放 / 包络是否合理）、SA2-04（PC 是否真不 clamp 冷却）、SA2-05（hitRecovery 在 PC 是否影响硬直）、SA2-06（pushAside 在 PC 的击退语义）、SA2-17（.ai 行为）——这些由 t74/reverse-ai 录屏或逆向给出（docs/reverse/monster-dungeon-ai.md §5.2/U4、§3、§6.4 为当前边界）；自动扫描只负责「行为来源是未实证/与旧值差多少」的检测与告警。
6. **回归守卫建议**：把 `docs/audit/self-audit-2.json` 的 `verifiedFixes`（VF-01..VF-06）对应到既有单测名/新静态断言，避免 t48 式「数据化改造把相对合理旧值换掉且门禁过」再次发生。

---

## 8. 待修复任务建议（供 captain 建单）

| 优先级 | 内容 | 涉及 ID | 建议 owner |
|---|---|---|---|
| **P0** | `resolveMobDefaults` 区分缺失与 0（moveSpeed=0 的 59 只固定怪不再动；attackSpeed=0 22、hitRecovery=0 17 同步定语义）；补真实管线单测 | SA2-01、SA2-14 | web-engineer-1/2（t73 后续）+ test-engineer |
| **P0** | 技能冷却 clampMax 25000 放宽/去钳制（119/300 技能受影响）+ 传 `weaponCooldownMul/weaponMpMul`；.skl 冷却数据化验证 | SA2-04、SA2-13 | web-engineer-2 |
| **P1** | 攻速 ÷scale 行为回退或限制作用域（windup/total/attackDelay）；与 t74 对齐；profile 可配 | SA2-02 | web-engineer-2 + reverse-ai |
| **P1** | `.atk` 接入 computeDamage（damage/damageBonus/absoluteDamage）+ damageRoll 传 profile + pushAside 接入（或明确不消费） | SA2-10、SA2-12、SA2-06 | web-engineer-1 |
| **P1** | hitRecovery 接硬直/或明确不消费 + 删除 resolveMonsterHitstunMs 死代码 + 数据异常值 sanity | SA2-05、SA2-18 | web-engineer-1 + test-engineer |
| **P3/low** | 统一 lineA 告警路径（构造/530 后调用 warnLineAProvisional；main:516 已输出 21 条） | SA2-07 | web-engineer-2 |
| **P1** | t66 仅告警的技能字面量：15 矩形/15 maxHoldMs/24 倍率/子弹资产/pierce 99 数据化（可分批） | SA2-11 | web-engineer-1/2 |
| **P2** | HP/伤害公式量级与 HP MAX 数据化（t74 实证后）；状态异常接 activeStatus；learned skill 旁路；.ai 接入；verified helper 接线；其它遗留 | SA2-08、09、15、16、17、19、20 | 各 owner + reverse-ai |

---

## 9. 与 t65/t66/t73 报告的一致性核对（本审计独立复跑）

- **t73 报告（19:57）**：goblin 300→69.23、foreman 800→126、2000→126；`moveSpeed<=0` → 0（报告称 71 个固定怪）。本审计：前三者一致；但真实管线中 `resolveMobDefaults` 把 0 当缺失→300，**t73 的 0 分支只对直接传入 0 的纯函数测试成立，实际 59 只 0 速怪不会得到 0**（SA2-01）。这解释了为何「t73 已回退」与「实机仍有 0 速怪异常」可能并存，需 web-engineer-2 与 t73 报告作者核对（t73 的 71 vs 本审计 59：口径不同；本审计按 params/mob 首值=0 计 59、缺失 83，建议以真实数据重算）。
- **t73 探针复核**：本审计 `goblin_from600` flips=0/overshoot=0/hits=1；`slowAttack_ms2000` maxStepX=2.1/hits=4；`spawnOutsideWalkRect` 首步 1.15px 不瞬移；`chaseStepBoundary` 符合 `clampMonsterChaseStep` 定义 → t73 的 3 项修复（包络/步进/出生越界）在 t73 最终字节上生效。
- **t66 报告（17:32）**：B-01/B-04/B-05/B-07/B-08/B-10/B-11/A-11/A-12/A-14 等已改动。本审计验证：intent 调用已移除（true）、直读回退表 0、t66 矩形/时长 warnOnce 15/15 存在、rawAtk 自造下限已移除、消耗品 ack-only 存在；**补充核实**：t66 的 `warnLineAProvisional` 引擎内路径不可达（与 R5-02/SC-01 一致，low；main:516 已输出 21 条 lineA 告警），以及 t66 仅告警未数据化的项（SA2-11/15）。
- **t65 报告（17:02）**：B-01/B-19 等数据层完成；本审计验证回退表直读 0、mobDefaults 外置且告警（mobDefaults 的告警由 dungeonEngine:1116 `mobdefaults:` 输出，可达）；**mobDefaults 的 0 值语义问题为 t65 数据层遗留**（SA2-01/14）。

---

## 10. 限制与未覆盖

1. 本审计**只读**：未改产品源码/测试/dist/Java；未改 `scripts/acceptance`、`docs/test/acceptance-matrix.md`、`scripts/audit/scan-unverified-semantics.mjs`（t76 负责）。
2. `analysis/pvf/params/*.json` 为 t5 导出；`attackSpeed`/`moveSpeed` 等是 [min,max]（已按 mobParser 的 p.a 首值口径解包），与实际 `loadMonsterDef` 的 raw（parseMobScript）在「0 值」与 clamp 外置处需以 `mobDefaults` 路径为准（本审计已用 `resolveMobDefaults` 复核 SA2-01/14）。
3. 行为探针为**纯函数 60Hz 模拟**（`decideMonsterAction` + `clampMonsterMoveToWalkRect` + `clampMonsterChaseStep`，无 `.ani` 帧缓存/无渲染/无真实网络），不替代实机录屏；探针用于判定「数值/公式/状态机」层的不一致（命中、越过、翻转、瞬移、冷却、HP/伤害量级）。
4. `.ai`/`.ani` 0x0F 帧框的真实时序、`hitRecovery`/`pushAside` 在 PC 的语义、`.skl [cool time]` 是否被 PC clamp、attackspeed 缩放方向——**PC 实证未完成**（t3 U4/U5/U6、t4），本报告标为「待实证」，不把旧 Web 当 PC 事实。
5. 快照为 20:06–20:14 的当前字节（t73 后）；若 t73/t66 继续改动，行号会漂移，以 file+片段+函数名定位为准。
6. Boss 翻牌/结算（RESULT）与协议线未在本审计重测，仅在 §6 登记「仍成立/待 t21/t22/t8」。

---

## 11. 复跑与产物索引

- 脚本：`web-client/scripts/audit-selfcheck/scan-behavior-audit.mjs`（+ `ts-resolve-hook.mjs`）；说明：`scripts/audit-selfcheck/README.md`。
- 命令：`cd web-client; node --experimental-strip-types scripts/audit-selfcheck/scan-behavior-audit.mjs`（可加 `--json-only`；退出码 0=完成、1=运行错误）。
- 产物：`scripts/audit-selfcheck/out/scan-result.json`、`out/scan-summary.md`（v2）、`out/scan-summary-v1-buggy.md`（首轮勘误保留）。
- 本报告：`docs/audit/self-audit-2.md`；机器可读：`docs/audit/self-audit-2.json`。
- 引用：`docs/compare/web-vs-pc.md`（t10，DMG/SKILL/AI/ROOM/BOX/RESULT/CAL ID 交叉）、`docs/reverse/motion-physics.md`（t1）、`docs/reverse/combat-skill-damage.md`（t2）、`docs/reverse/monster-dungeon-ai.md`（t3 §5.2/U4、§4、§6.4）、`docs/reverse/tvmp-calibration.md`（t4）、`docs/reverse/pvf-data-fields.md`（t5）、`docs/reverse/protocol-boundary.md`（t8）、`docs/audit/unverified-semantics-misuse.md`（t57）、`docs/audit/pvf-semantics-evidence.json`（140 条）、`docs/verify/line-b/t65-p1-data-semantics.md`、`docs/verify/line-a/t66-p1-engine.md`、`docs/verify/line-b/t73-move-speed-rollback.md`。

---

*只读审计产出（写范围：`docs/audit/**`、`web-client/scripts/audit-selfcheck/**`）。*