# 战斗体验修复独立复审 · 第 7 轮（t79 数据层 / t80 引擎层 / t76 行为门禁）

- 任务：`t81`（review，attempt `c4c93b79-dad1-431b-b24d-323f912d073b`，attempt 1）。
- 被审任务：`t79`（web-engineer-2）、`t80`（web-engineer-1）、`t76`（architect），均 `completed`。
- 审查者：`reviewer`；时间 2027-01-01 21:13–21:40（Asia/Shanghai）；工作区 `F:\Project\IdeaProject\dnf-60-server`。
- 依据：`docs/review/battle-feel/round-6.md`（t77，pass）；`docs/verify/line-b/t79-data-fixes.md`；`docs/verify/line-a/t80-engine-audit.md`；`docs/verify/line-b/t76-behavior-gate.md`；`docs/design/unverified-semantics-policy.md`；`docs/impl/line-a-physics.md`；`docs/impl/line-b-data-ai.md`；`docs/impl/battle-feel.md`；`docs/audit/pvf-semantics-evidence.json`（140 条 / 回退表 81）；`docs/reverse/motion-physics.md`（§5.2 / §10 / §11#9）。
- 写范围：**只写本文件** 与 `%TEMP%` 探针（`t81-probe.mjs`、`t81-probe-engine.mjs`、`t81-probe-optin.mjs`、`t81-build-*`、`t81-*.json`）。未改产品源码 / 测试 / dist / scripts。
- **自动产物说明**：复跑 `run-acceptance`（含 `combat-experience-status` / `wiring-audit` / `check-map` / 两套门禁）时，脚本按设计重写 `web-client/scripts/acceptance/artifacts/*.json`；复跑自检与门禁时重写 `web-client/scripts/audit/reports/*`。属自动产物，非产品改动。
- **不采信自述**：以下结论全部来自本轮读码 + 独立探针 + 本人复跑。

---

## 0. 结论

**verdict = `needs_revision`（status = failed，高/中问题必须修后再复审）。**

- t79 数据层三项（SA2-01 / SA2-14 / SA2-04）**独立复核通过**：默认不钳制 PVF 冷却真值、显式 0 保留/告警、零速真实管线可达，全部与预期一致。
- t80 引擎层：SA2-07（构造器告警可达）与 SA2-05（默认仍 199ms + 显式告警）**通过**；**SA2-05 / SA2-06 的两个「显式 opt-in」在真实 profile 路径不可达**；**SA2-06 的默认分支把已实证的 reaction 初速 800/400 替换为未实证的 `pushAside×3.6`，与引擎既有注释、`line-a-physics.md`「旧 Go pushAside×3.6 全部作废」的记载直接矛盾，且不受 t76 门禁保护**。
- t76 行为门禁：规则、阈值、反例、自检与文档**成立**（`--demo t48` exit 2、当前代码 exit 0、infos 50、all-src 59/59），但**只覆盖 `monster.moveSpeed` 一个模型**，本轮 t80 两处大变更（攻速 2.5×、受击初速 7.4×）均在覆盖之外。
- 全部测试/门禁本人复跑通过：`run-acceptance` **17/17、351/351**（test-engineer 已同步旧断言）、data-pvf 149、battle 68、physics 43、baseline 14、integration 11、protocol 61、protocol-ui 32、acceptance 41、wasm 5/1140/0、`verify-config-fallbacks` 39/39、wiring 57/57、check-map 112/112、门禁默认/strict exit 0（blockers 0 / warnings 0 / infos 50）、行为门禁默认/strict exit 0、自检 16/16。

口径：t79/t80 都是**显式回退 / 待校准**，不是 PC 事实；`t74`（移动速度换算）仍未闭合。

---

## 1. 快照（21:13 与 21:38 两次核对，与 captain 21:10 清单一致，审查期间未变）

| 文件 | sha256（前 16） | 大小 (B) | mtime |
|---|---|---|---|
| `web-client/src/dungeonEngine.ts`（t80） | `a175beeb3d54c2fe` | 290,172 | 21:00:30 |
| `web-client/src/main.ts`（t80） | `e1800269acb78ea9` | 246,856 | 20:38:49 |
| `web-client/src/data-pvf/monsterAi.ts`（t80） | `d432a47c1c724b8f` | 56,611 | 20:47:54 |
| `web-client/src/data-pvf/combat.ts`（t79） | `5035290486a4c27c` | 58,909 | 20:40:11 |
| `web-client/src/data-pvf/mobDefaults.ts`（t79） | `265ee5e4ac5baac6` | 9,436 | 20:41:58 |
| `web-client/src/data/battleTiming.ts` | `ed76aff4db326b99` | 32,573 | 16:53:28（未改） |
| `web-client/src/data/physicsProfile.ts` | `486889e03941901a` | 64,629 | 16:41:12（未改） |
| `web-client/src/pvfCatalog.ts` | `5b5852ff1c505cdf` | 125,791 | 16:46:17（未改） |
| `web-client/scripts/audit/scan-unverified-semantics.mjs`（t76） | `95b7b459de6aa0a8` | 48,174 | 20:42:34 |
| `web-client/scripts/audit/scan-behavior-drift.mjs`（t76） | `f4495e79f517d2c0` | 26,248 | 20:53:52 |
| `web-client/scripts/audit/scan-unverified-semantics.test.mjs`（t76） | `4071d4f4cfdba3fa` | 24,574 | 20:50:08 |
| `web-client/scripts/audit/behavior-models.json`（t76） | `057e2b32de4f2c8c` | 3,667 | 20:46:03 |
| `web-client/dist/index.html` | `c205b36961a064f7` | 5,057 | 21:10:12 |
| `web-client/dist/assets/index-vxsm0Qsx.js` | `079b0802c5756175` | 734,855 | 21:10:12 |
| `web-client/tests/acceptance/data-acceptance.test.ts` | `d87689f438ee3469` | 29,999 | **21:14:25（test-engineer ：已按 t79/t80 同步旧断言）** |
| `docs/audit/pvf-semantics-evidence.json` | `6cb1fc169b35fb37` | 263,807 | 20:23:04（140 条 / 回退表 81，t74 后未变） |
| `web-client/public/wasm/core.wasm` | `59b75e7271e1ef37` | 5,133,579 | 07:52:14（未变） |

- 独立临时构建（`npx vite build --outDir %TEMP%\t81-build-*`）与 tracked `dist/` 归一后 **6/6 IDENTICAL**：`assets/index-vxsm0Qsx.js` 734,855 `079b0802c5756175`、`assets/index-CoKsg9pB.css` 5,040 `22f00de2…`、`assets/pvfWorker-MReVFexR.js` 87,347 `4fd8c382…`、`index.html` 4,948 `c205b369…`、`wasm/core.wasm` 5,132,890、`wasm/wasm_exec.js` 16,992。
- `npx tsc --noEmit` exit 0；`npm run test:wasm` 5 files / 1140 frames / 0 diff。
- `pvfFormat.ts` / `pvfWorker.ts` / `a12Client.ts` / `input.ts` 均未改动。

---

## 2. t79 数据层复核（SA2-01 / SA2-14 / SA2-04）——通过

### 2.1 SA2-01 `.mob [move speed]=0`（blocker）

`mobDefaults.ts:42` `zeroIsValue?: boolean`；`:50` 仅 `moveSpeed` 标 `true`；`:97-107` `moveSpeed` 有限且 ≤0 → 保留原值、`sources='pvf'`、仅 info 诊断 `pvf.mob.zeroMoveSpeedKept`、不告警不登记；`:109` `truthy = isFiniteNum && raw !== 0` → 仅 undefined/NaN/Infinity 走缺省 300。调用链只读核对：`pvfCatalog.ts:3022`（`parseMobScript` → `resolveMobDefaults`）原样传出 `md.values.moveSpeed`；`:3036` 仅当 `md.warnings.length > 0` 才 `recordDiagnostics`，而 `recordDiagnostics`（`:730-736`）只收 `level === 'warn'` → info 不进 `dataDiagnostics`，与 t79 自述一致。

**独立探针（纯函数）**：`moveSpeed` = 0 → val 0 / source pvf / 无 `[move speed]` 告警 / fallbackUsed 不含 `missingDefault`、`min`；−5、−50 → 保留 −5/−50、source pvf（仅 info `zeroMoveSpeedKept`）；NaN / undefined / Infinity → 300 + 告警 + `ext:monster.moveSpeed.missingDefault`；50 → 夹 80 + `ext:mob.moveSpeed.min`；300/900 原样。

**独立探针（真实夹具）**：

| 夹具 | raw.moveSpeed | md.moveSpeed | source | md.warnings | 速度 | mode | fallbackUsed |
|---|---|---|---|---|---|---|---|
| `chiefmong.mob.txt` | 0 | 0 | pvf | 8（来自其它缺字段，与 moveSpeed 无关） | **0** | non-positive-zero | `ext:monster.moveSpeed.zeroNoMove` |
| `skintakeoff.mob.txt` | 0 | 0 | pvf | 6 | **0** | non-positive-zero | `ext:monster.moveSpeed.zeroNoMove` |
| `goblin.mob.txt` | 300 | 300 | pvf | 0 | 69.23076923076923 | legacy-envelope-fallback | legacy 4 键 |
| `botticelli.mob.txt` | 900 | 900 | pvf | 6 | 126 | legacy-envelope-fallback | legacy 4 键 |

零速黄怪 `decideMonsterAction` → `action=move, dx=0, dy=0`（30 tick 不动由 t79ZeroSpeed 覆盖；我复核 dx/dy 为 0）。goblin 追逐 `dx=−6.923076923076923`、`dy=4.5`、`speedPxPerSec=69.23076923076923`（t73 语义未回归）。

### 2.2 SA2-14 显式 0 不再静默

`hitRecovery / width / weight / attackDelayMs / sight = 0`：均走旧缺省（500/36/45000/1500/300）、`sources='default'`、告警文案含「原值显式 0 → 旧 Web truthy 语义当作缺失 → 使用缺省 N（t79/SA2-14 待校准…）」、诊断 `pvf.mob.zeroAsMissing`(warn) + `pvf.mob.default`(warn)。**探针实证**以上 5 字段一致。`attackSpeed=0`（22 只）不经 mobDefaults（走 `monsterAi` 的 `attackSpeedRaw<=0 → 1000`），t79 已在 §5.2 列为后续校准（monsterAi 属 t80 范围，t80 未改该分支）。

### 2.3 SA2-04 `.skl` 冷却不再被自造 clamp

`combat.ts:551` 起：默认不钳制（仅 `Math.max(0, Math.round(cd))`）；`useLegacyClampFallback===true` → `resolveCoef('combat.cooldown.clampMinMs'/'clampMaxMs')` 走 700/25000 + 告警 + 登记；否则仅 profile verified/provisional 带数值才夹（provisional 追加告警 + `fallbackUsed`），lo>hi 交换；真正夹紧才输出 `[combat.cooldown.clamp]`；返回新增 `clampApplied` / `clampSource`。`dungeonEngine.ts:2562` 调用点不传该参数（已核对）→ 默认不钳制。

**独立探针（A12 profile）**：

| 输入 | 结果 | clampApplied / clampSource |
|---|---|---|
| [100,100] / [300,300] / [2000,2000] / [6000,6000] | 100 / 300 / 2000 / 6000 | none / none |
| [40000,40000] / [45000,45000] / [105000,105000] / [200000,200000] | 40000 / 45000 / 105000 / 200000 | none / none |
| [4356,4356] / [2400,2400] | 4356 / 2400 | none / none |
| jumppowerup [25000,105000] L1/L10/L20（maxLevel 20） | 25000 / **62895** / 105000 | none / none |
| `useLegacyClampFallback:true` [100,100] | **700**（min） | min / legacy-fallback，告警 2 条 + fb 两键 |
| `useLegacyClampFallback:true` [40000,40000] | **25000**（max） | max / legacy-fallback |
| `useLegacyClampFallback:true` [10000,10000] | 10000（不夹） | none / legacy-fallback（仍登记两键，无 `[combat.cooldown.clamp]` 告警） |
| profile verified [1000,50000]：500 / 60000 / 40000 | 1000 / 50000 / 40000 | min / max / none，source=profile；**无告警**（verified） |
| profile provisional min 900：[100,100] | 900 | min / profile；告警含 provisional；fb 含 `combat.cooldown.clampMinMs` |
| profile unverified [900,50000]：[100,100] | 100（不夹） | none / none |
| profile verified 交换 [50000,1000]：[100,100] | 1000（按交换后下限） | min / profile |
| 缺 [cool time] | 2400 | — ；fb `ext:combat.cooldown.defaultMs` |
| 负值 −50 | 0 | none |
| 4356 + commandAdvantageRaw 10 | 4312（×0.99，base 4356） | — |

回退表 `combat.ts:32-33` 两键值仍 700/25000、note 已改为「t79/SA2-04 默认不消费…」。`verify-config-fallbacks` 39/39 通过。

**口径**：默认不钳制是「撤销未实证回退」而非「证明 PC 无全局钳制」；PC 是否有全局冷却钳制仍未定位（t79 §5.1 已如实写）。

---

## 3. t80 引擎层复核（SA2-07 / SA2-05 / SA2-06 / SA2-02）

### 3.1 SA2-07 lineA 告警启动可达 —— 通过

`dungeonEngine.ts:942` 构造器 `this.warnLineAProvisional(this.profile)`（`this.profile = profile ?? DEFAULT_PHYSICS_PROFILE` 之后）；`:947-950` `setPhysicsProfile` 仍调用；`:955-958` 逐项 `warnOnce('lineA:'+key+':'+name, it.warning)`；`warnOnce`（`:975-979`）以实例级 `warnedCombat` 去重。`main.ts:519` `if (w.includes('[lineA:')) continue`；`:535` `new PvfDungeonEngine(..., this.physicsProfile)`；`:547` 之后 `this.dungeon.setPhysicsProfile(this.physicsProfile)`。

**独立探针（真实 `PvfDungeonEngine` 构造）**：
- 传 `DEFAULT_PHYSICS_PROFILE` 克隆 → `console.warn` 共 **21 条**，全部为 `[lineA:*]`，每条带 `provisional/uncertain` 与 `t65/B-02-B-03` 登记键；`lineAProvisional` 项数 = 21（与输出数相等）。
- 构造后再 `setPhysicsProfile(同 profile)` → 总数仍 21（**不重复**）。
- 新建第二个实例 → 再输出 21（实例级、非全局静默）。
- `loadPhysicsProfileDetailed('ch12')` → `lineAProvisional` 21 项，构造器输出 21 条。

**限制**：未做真实浏览器启动录屏级验证（与 t80 §8 自述一致）；构造器路径与源码顺序已实证。

### 3.2 SA2-05 受击硬直 —— 默认路径通过；opt-in 不可达（见 F2）

- `sanitizeT80MonsterHitRecovery`：0→0、500→500、1400→1400、20000→20000（clamped=false，无告警）；**9,600,000→20000** + 告警；−5→0 + 告警；undefined→500（profile 兜底）；20001→20000。
- `resolveT80MonsterHitstun` 默认（`pc-evidence`）：class 0 / 1 / 2 / 3 全部 `delayMs = 199`；class 1/2 输出 `hitRecovery not consumed for damage/down（reaction class N）… delay=199ms=trunc(hitStopRaw×0.01×333)`；class 0/3 **无告警**（`computeHitReaction` 的 else 分支本就消费 hitRecovery，符合伪代码）；`fallbackUsed` 为空（默认不登记，仅告警）。
- 真实引擎 `damageSingleMonster`：hitRecovery 0 / 500 / 1400 / 9,600,000 → `hitstun=199、vx=800、accel=-4020、state=hit`（四次完全一致）；`console.warn` 含 5 条 `t80/SA2-05`（首条即 hitRecovery not consumed）。
- opt-in `profile.lineA.hitRecoveryPolicy='web-formula'`（手工构造 profile）：class 1 → rec 0/500/900/1400/2000/20000 → **520 / 410 / 322 / 220 / 220 / 220**；`fallbackUsed` = `monster.hitRecovery.formulaOffsetMs, monster.hitRecovery.formulaScale, ext:monster.hitRecovery.minMs, ext:monster.hitRecovery.maxMs`；class 0 → 仍 199、无告警。
- **F2**：该 opt-in 仅存在于手工构造的 profile 对象；真实 profile 解析路径不可达（见 §5 F2）。

**口径**：默认 199ms 来自 `hitStopRaw=60`（工具默认、provisional），不是 PC 事实；`hitRecovery` 不参与 class 1/2 有伪代码依据（sub_5062F0），但「怪物沿用玩家公式」仍未实证（t3 U6）。

### 3.3 SA2-06 pushAside 受击初速 —— **默认路径有阻断级问题（F1）**

实现（`dungeonEngine.ts:496-527`）：
```
decayEnabled=false → return { speed: reactionSpeed, pushApplied:false }   // 注意：computeHitReaction 在 decay 关闭时已把 speed 置 0
policy==='reaction' → return { speed: reactionSpeed, pushApplied:false } + 告警
kb>0 → speed = kb*3.6（无上限/无 clamp）+ 告警
否则 → return { speed: reactionSpeed, pushApplied:false } + 告警「knockbackX=…（0/缺失）→ 不改变初速」
```
消费（`:4777-4794`）：`mob.vx = dir*hitSpeedUsed`；`hitAccelUsed = -trunc(knockbackDecelPerMs*hitSpeedUsed/delay)`（`:4786-4787`）；`dir` 为朝向 ±1。

**独立探针（真实 `damageSingleMonster`，reaction=damage（class 1，基速 800））**：

| knockbackX（来源） | vx | accel | hitstun | 首 tick 位移 | 与 reaction 基速 800 比 |
|---|---|---|---|---|---|
| 0（无 push aside） | 800 | −4020 | 199 | 13.333 px | 1×（基准） |
| **30（`character/swordman/attackinfo/attack1.atk` 实测）** | **108** | −542 | 199 | **1.800 px** | **0.135×（慢 7.4 倍）** |
| 100（`monster/goblin/attackinfo/attack1.atk`） | 360 | −1809 | 199 | 6.000 px | 0.45× |
| 450（p90） | 1620 | −8140 | 199 | 27.000 px | 2.0× |
| **7100（max）** | **25560** | −128442 | 199 | **426.000 px** | 31.95× |
| −850（负值） | 800 | −4020 | 199 | 13.333 px | 1×（当「0/缺失」回退，文案写「knockbackX=−850（0/缺失）」） |
| down(400) kb=30 | 108 | −542 | 199 | 1.800 px | 0.27× |
| down(400) kb=0 | 400 | −2010 | 199 | 6.667 px | 1× |

**真实数据分布**（本人遍历 `analysis/pvf/scripts/atk.json`，3570 文件、2915 个 `[push aside]` 命中）：min −850、**p50 100、p75 200、p90 450、p99 900、max 7100**；>0 2537、=0 330、**<0 48**（−5 ×33、−100 ×3、−850 ×2、−500 ×2、−400 ×2、−330 ×2、−50 ×2、−300、−10）；>1000 仅 9 个、>2000 仅 1 个。

**矛盾与阻断理由（F1）**：
1. 引擎**同一文件** `:2421-2423` 的既有注释明确写：「`.atk 的 [push aside]` 记入待机（**本内核不参与 sub_5062F0 初速，Go 同**）；初速统一取反应类（damage=800 / down=400 px/s）」。t80 改了同文件 `damageSingleMonster` 的默认行为，却**未更新/未处理这段与之相反的注释**——代码自相矛盾。
2. `docs/impl/line-a-physics.md:15` 明确记载「旧 Go 近似（**pushAside×3.6**、437ms 硬直、hitstop 4/4/7、落地弹跳 0.32、liftUp×1.58）全部作废」；`:150` 用「旧 pushAside×3.6=108 vs 新 reaction 800」作为线 A 物理改造的对照。t80 文档 §4 一边引用 motion-physics §10「旧 Go 实际消费 info.PushAside×3.6」为来源，一边**在当前 Go 源码中检索不到任何 `PushAside×3.6` 消费**（`core/sim/sim.go:451-537` `applyPlayerHit` 用 `hit.Speed` 覆盖；`core/sim/data.go:48` 只有字段定义）→ 证据链不成立（`§11#9` 消费点未定位、`§5.2` 明确「速度 800/400 是覆盖写，`[push aside]` 不直接进这里」）。
3. 这正是 `unverified-semantics-policy.md` R9 明令「**即使有 warnings/fallbackUsed/登记也不得放行**」的形态：把旧 Web/已验证行为（reaction 800/400，sub_5062F0 实证）替换为未实证公式（×3.6），并用 t80 新增的告警 + 常量登记当作「合法」。R2 允许「显式回退 + 告警 + 登记」，但 R9 优先级更高：**默认应保持已验证行为**（`pushAsidePolicy` 默认 `'reaction'`），×3.6 只在显式 opt-in 时启用。
4. 量级：剑士普攻 `attack1.atk` 实测 `push aside=30` → 108 px/s（7.4× 减速），相对 t48/线 A 已回归的「damage=800」是行为回退；真实 2,537/2,915 个正值都受影响；另 48 个负值被当「0/缺失」回退（文案误导）。
5. 位移积分复核：`kb=7100` 初速 25560、accel −128442，纯位移约 > 800 px（room walkRect 宽 864）→ 会被 `moveMonsterX`（`:2010-2034`）边界钳制并 `bounceHorizontal` 反向（`vx×−0.2`），即单次受击「贴墙反弹」；这是旧 Go 口径的直接结果，本身有边界保护，不单独构成阻断，但进一步说明该默认值不可取。

### 3.4 SA2-02 攻速缩放 —— 默认回退旧基线（通过，但门禁未覆盖）

`monsterAi.ts:522-523`：`scalePolicyRaw = input.profile?.monster?.attackSpeed?.scalePolicy`；`policy = 'divide' ? 'divide' : 'legacy'`；`:527-529` legacy 告警 + `fallbackUsed.push('ext:monster.attackSpeed.scalePolicy')`；`:532-534` divide 告警 + 同一登记键。`scaleMs = (base) => policy==='divide' ? max(1, round(base/attackSpeedScaleUsed)) : max(1, round(base))`；冷却 `:638` 同策略。输出 `attackSpeedScalePolicy` / `attackSpeedScaleApplied`。

**独立探针（`decideMonsterAction`）**：goblin（attackSpeed 400，scale 0.4）legacy → policy=legacy、applied=false、scale=0.4；profile 手工设 `monster.attackSpeed.scalePolicy='divide'` → policy=divide、applied=true、scale 0.4。`A12_BASELINE_PROFILE.monster.attackSpeed` 运行时只有 `sourceTag` + `permilleBase(verified 1000)`，**无 `scalePolicy`**（手改克隆对象才有效）。

- `attackSpeedScaleApplied=false`、scale 仅诊断，与「回退旧 Web 基线 220/520/1500×jitter」一致。
- **口径**：PC 真实 `[attack speed]` 语义仍未实证；legacy 不缩放是「移除未实证公式回到旧基线」，不是 PC 事实。CE-05 已改 partial（正确）。
- **门禁盲区**：该变更使 740/1052 怪的 windup/total 从 550/1300 变为 220/520（2.5×），t76 行为门禁无对应模型 → 未覆盖（F4）。

---

## 4. t76 行为门禁复核（R9 / R10 / 自检）

### 4.1 本人复跑结果（cwd=`web-client`）

| 命令 | 结果 |
|---|---|
| `node scripts/audit/scan-unverified-semantics.mjs --out %TEMP%\t81-gate.json` | **exit 0**；summary `{blockers:0,warnings:0,infos:50,consumedSemantics:107,fallbacks:132,fallbackConsumed:40,codeMagic:912,commentMagic:405,ignoredHits:457}`；coverage `{discovered:59,scanned:14,missing:45}` |
| 同上 `--strict` | **exit 0** |
| 同上 `--all-src` | **exit 0**；infos 49、consumedSemantics 135、codeMagic 2569；coverage 59/59、missing 0 |
| `--demo t49` | **exit 2**；t49 blockers=2（R1-unverified-used-as-behavior、R2-high-frequency-marker-restricts-gameplay）、coverage 99.98、t55 PASS |
| `node scripts/audit/scan-behavior-drift.mjs --out %TEMP%\t81-behavior.json --quiet` | **exit 0**；blockers 0 / warnings 0 / infos 0 / models 1 |
| 同上 `--strict` | **exit 0** |
| 同上 `--demo t48` | **exit 2**；blockers=1（R9-behavior-drift）、warnings=2、infos=1 |
| `node --test scripts/audit/scan-unverified-semantics.test.mjs` | **16/16 pass** |

### 4.2 infos 50 构成（`t81-gate.json` 实测）

- 47 × `INFO-fallback-key-not-in-evidence`（PROVISIONAL_FALLBACKS 键未在证据表逐键登记）
- 1 × `INFO-fallback-keys-with-no-static-consumer`
- 1 × `INFO-magic-numbers-summary`
- 1 × `INFO-source-files-not-in-scan-list`（45 个源文件不在默认扫描清单）

与 captain 21:10 清单（infos 50）一致；`--all-src` 下 49（默认清单遗漏项消失）。

### 4.3 行为模型（`behavior-models.json` + `scan-behavior-drift.mjs`）

- **只配置 1 个模型** `monster.moveSpeed`：legacy = `clamp(raw/divisor, min, max) px/tick × tickHz`（divisor 260 / min 0.85 / max 2.1 / tickHz 60，经回退表 `legacy*` 键解析）；current = 真实管线 `resolveMobDefaults → resolveMonsterProgression`；`unverifiedCoefKeys: ["monster.moveSpeed.toPxPerSec"]`。
- 阈值：`driftRatio 1.5`、`driftMinSamples 5`、`driftMinFraction 0.10`、`maxSpeedVsPlayerDash 1.5`、`maxStepPerTickVsStopDx 1.0`、`zeroLift true`。
- 判定（`:136-177`）：未校准（profile 该系数非 verified）时，drift 样本 ≥5 且占比 ≥10% → R9-behavior-drift **blocker**；`raw<=0 && current>0` → R9-zero-lift blocker；步长 > stopDx 且无 `clampMonsterChaseStep` → warning；速度 > dash×1.5 → warning；已校准（verified）→ info 并跳过全部检查。
- **实测模型统计**：`total 1052、driftSamples 0、driftFraction 0、zeroLiftSamples 0、overDash 0、stepOverStop 0、pipelineApplied true、clampPresent true、tickHz 60`；当前与近年 reference px/s min/median/max 均为 **51/126/126**；`ratioRange {min:1,max:1}`；`maxStepPerTickPx 2.1 ≤ stopDx 12`。
- R10 量级 8 项（`sanity`）：monsterMaxHp 800 样本 190..146013（域 1..1,000,000）、monsterAttackDamage 8 样本 17..564、attackDelayMs 495 样本 300..7000、monsterReachPx 2 样本 72..180、monsterHitstunMs 292 样本 220..520、skillMultiplier 3013 样本 0..1000、skillCooldownMs 300 样本 0..200000、skillMpCost — **全部 outOfRange 0**。
- 反例夹具 `--demo t48`：`blockers=1 R9-behavior-drift`、exit 2（旧「toPx 回退 1.0 + 包络被移除 + 直消费」形态被拦）。
- 自检 11 → **16**（新增 5 项 t76 用例，全部 pass）。

### 4.4 门禁覆盖盲区（如实）

- R9/R10 **只覆盖 `monster.moveSpeed`**（`behavior-models.json` models 长度 1）；t80 本轮两处大变更无模型 → 门禁 0 检出：
  - 受击初速 800→108（7.4×）/ 800→25560；受击硬直 199ms。
  - 攻速 windup/total 550/1300→220/520（2.5×，740/1052 怪）。
- R10 `monsterHitstunMs` 探针调用的是旧 web 公式的 `resolveMonsterHitstunMs`（220..520），**不是**当前默认 199ms 的 `computeHitReaction`/`resolveT80MonsterHitstun` → 范围检查看不出漂移。
- 「已知盲区」t76 §7 已如实记录（R9 需为每个高风险语义各自定义 legacy 参考与阈值）；因此**不阻断 t76 本身**，但作为 finding 要求后续补模型。
- 校准豁免只认 profile 系数 verified；`×3.6` / `199` 这类引擎内常量不在 profile 中，无法成为模型系数（需写入 `behavior-models.json` 或回退表注册）。

---

## 5. Findings（结构化）

| ID | 严重度 | 文件:行 | 问题 | requiredFix |
|---|---|---|---|---|
| **F1** | **high（阻断）** | `web-client/src/dungeonEngine.ts:496-527`（默认分支 `:518-523`）、`:4777-4794` 消费、`:2421-2423` 矛盾注释 | `resolveT80MonsterKnockbackSpeed` 默认（未设 `lineA.pushAsidePolicy`）对 `knockbackX>0` 用 `|kb|×3.6` **覆盖已实证的 reaction 初速 800/400**；`pushAsidePolicy` 只支持 `'reaction'`，无法「默认不启用、显式 opt-in」。与引擎 `:2421-2423`「[push aside] 不参与 sub_5062F0 初速，Go 同」及 `docs/impl/line-a-physics.md:15`「旧 Go pushAside×3.6…全部作废」直接矛盾；来源「旧 Go 实际消费 info.PushAside×3.6」在当前 `core/sim/*.go` 中检索不到（`data.go:48` 仅字段、`sim.go:451-537` 用 `hit.Speed`）。影响：剑士普攻 `attack1.atk push aside=30` → 108 px/s（reaction 800 的 0.135×）；2,537/2,915 正值样本全部受影响；属 R9「未实证公式替换已验证行为」不得放行。 | 默认改为**不消费** `knockbackX`（保持 reaction 800/400 + `hitRecovery` 不参与 + 199ms，即 `:2421-2423` 既有语义），仅当 profile 显式 `lineA.pushAsidePolicy='legacy-go-times-3.6'`（命名自定）时启用 ×3.6 并告警+登记；同时在 `physicsProfile.ts` 解析并保留该字段（见 F2），同步修正 `docs/verify/line-a/t80-engine-audit.md` §4 与 CE-17 的「已修」表述；若主张 ×3.6 为 PC 事实，需先给出当前 Go/EXE 的消费点反证与 before/after 校准证据，再改默认。 |
| **F2** | **medium** | `web-client/src/data/physicsProfile.ts:89-125`（`LineAExtras` 无 `hitRecoveryPolicy`/`pushAsidePolicy`）、`:341`（extras 构造）、`:243` `parsePhysicsProfile` | t80 两个 opt-in（`lineA.hitRecoveryPolicy='web-formula'`、`lineA.pushAsidePolicy='reaction'`）在真实 profile 解析路径**不可达**：`parsePhysicsProfile` 只读白名单字段，注入 JSON 的这两个键被丢弃（探针：解析后 `undefined`；`registerPhysicsProfile`+`loadPhysicsProfileDetailed` 同）。只有手工克隆 profile 对象的测试/探针能生效 → 无法通过 profile JSON 切回/关闭（违反「数据驱动、版本配置可切换」）。`resolveT80MonsterHitstun`/`resolveT80MonsterKnockbackSpeed` 用 `(profile as any).lineA?.…` 强转读取。 | 在 `LineAExtras` 增加可选字段 `hitRecoveryPolicy?: 'pc-evidence' \| 'web-formula'`、`pushAsidePolicy?: 'reaction' \| 'continue'`（或 F1 约定的新值）并在 `parsePhysicsProfile` 读取（非法值告警并取默认）；默认值显式写入 `DEFAULT_PHYSICS_PROFILE` 与 ch12 profile JSON；补一条「经 `loadPhysicsProfileDetailed` 解析后 policy 生效」的测试。 |
| **F3** | **medium** | `web-client/src/dungeonEngine.ts:394-398`（`T80_HIT_RECOVERY_FALLBACKS`）、`:484-488`（`T80_PUSH_ASIDE_FALLBACKS`）、`:4776/4782` | t80 新增的两个回退表和 `obj/常量`（`outlierMaxMs 20000`、`speedPerUnit 3.6`、`defaultPolicy pc-evidence`）**未在 `docs/audit/pvf-semantics-evidence.json` 逐键登记**（实测 140 条 / 回退表 81 条中无 T80/pushAside/outlier 键），也未进 `combat.ts` `PROVISIONAL_FALLBACKS`；主门禁 infos 50 看不到它们（47 条未登记键里无 T80）。policy §4「新增字段/标记消费：先在证据表登记（含来源/等级），再改代码」未满足；`verify-config-fallbacks` 39/39 也不校验它们。 | 由 owner 把两个常量登记进证据表回退表（键名建议 `ext:engine.lineA.hitRecoveryOutlierMaxMs`、`ext:engine.lineA.pushAsideSpeedPerUnit`、`lineA.hitRecovery.defaultPolicy`、`lineA.pushAsidePolicy`），等级 provisional、来源与 t80 一致，并同步 `docs/impl/line-a-physics.md` / `battle-feel.md`；若 F1 改默认，则 ×3.6 键改为「显式 opt-in」说明。 |
| **F4** | **medium** | `web-client/scripts/audit/behavior-models.json`（models 长度 1）、`scan-behavior-drift.mjs:95-177, 300-343` | 行为门禁只覆盖 `monster.moveSpeed`：t80 本轮把 740/1052 怪攻速 windup/total 550/1300 → 220/520（2.5×）、把 90.4% 伤害的受击初速 800 → 108（7.4×）/ 25560，**门禁仍 0 blockers、0 warnings**；R10 `monsterHitstunMs` 探针对的是旧公式（220..520），不是当前默认 199ms。t76 §7 已如实列为盲区（不阻断 t76），但作为「未实证公式替换旧行为」的自动防线未起作用。 | 在 `behavior-models.json` 增补至少两个模型：① `monster.attackSpeed`（legacy = 不缩放 220/520/1500×jitter、current = `decideMonsterAction`，阈值 driftRatio 1.5）；② `monster.hitReaction`（legacy = reaction 800/400、current = `resolveT80MonsterKnockbackSpeed`，含 pushAside 覆盖比）；R10 的 hitstun 探针改为调用当前默认路径（`computeHitReaction`/`resolveT80MonsterHitstun`）并另保留旧公式范围作对照；把「回退必须显式 opt-in」写进 R9 的子规则。 |
| **F5** | **low** | `web-client/src/dungeonEngine.ts:504-526` | `knockbackX<0`（真实 48 个，min −850）落入「0/缺失」分支，告警文案写「knockbackX=−850（0/缺失）→ 不改变初速」——**文案与事实不符**（负值不是 0/缺失），且负值语义（反向推？）未评估。 | 文案区分：`kb === 0 || !finite` → 「0/缺失」；`kb < 0` → 「负值（未评估语义）→ 回退 reaction 原速，登记待校准」。建议在 t80 文档 §4/遗留列出 48 个负值样本路径。 |
| **F6** | **low** | `web-client/src/data-pvf/combat.ts:551-617` | `clampSource` 在 profile 有可用 clamp 时即置 `'profile'`，即使 `clampApplied==='none'`；`useLegacyClampFallback:true` 未夹紧时也 `fallbackUsed` 两键。诊断字段可能被误读为「已钳制」。 | 文档/注释注明 `clampSource` 含义是「钳制来源」（仅在 `clampApplied!=='none'` 时有意义）；或把未夹紧时 `clampSource` 置 `'none'`（需同步测试）。属非阻断。 |
| **F7** | **low** | `web-client/tests/data-pvf/t79DataFixes.test.ts` / `t48CombatData.test.ts:38-96` | `decideMonsterAction` 测试用手工克隆 profile 设 `scalePolicy='divide'`（正确），但 `A12_BASELINE_PROFILE.monster.attackSpeed` 无 `scalePolicy` 字段、`types.ts` 的 `MonsterAttackSpeedCoefs` 也未声明该字段 → t80 的 opt-in 在类型/数据层均无落点（与 F2 同源，配置不可切换）。 | 在 `types.ts` `MonsterAttackSpeedCoefs` 增 `scalePolicy?: 'legacy' \| 'divide'`，`A12_BASELINE_PROFILE` 显式写 `scalePolicy: 'legacy'`；补「JSON/配置驱动」测试（从 `src/data-pvf/profiles.ts`/profile JSON 读取而非手改对象）。 |

> F1 为阻断项：verdict = `needs_revision`，status = failed。F2–F4 同为「必须随下次复审前修」；F5–F7 为非阻断。

---

## 6. 独立重跑（全部本人复跑，cwd=`web-client`）

- `npx tsc --noEmit` → exit 0（2,957 ms）。
- `node --experimental-transform-types --test tests/data-pvf/*.test.ts` → **149/149**（exit 0）。
- `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts` → **68/68**（exit 0）。
- 同上 `--test tests/physics/*.test.ts` → **43/43**（exit 0）。
- `node --test tests/baseline/{golden-fixtures,wasm-golden,dist-consistency}.test.mjs` → **14/14**（exit 0；dist 已与 21:10:12 构建一致）。
- `... ./tests-integration/ts-resolve-hook.mjs --test tests-integration/*.test.ts` → **11/11**（exit 0）。
- `... ./tests-protocol/ts-resolve-hook.mjs --test tests-protocol/*.test.ts` → **61/61**（exit 0）。
- `... ./tests-protocol-ui/ts-resolve-hook.mjs --test tests-protocol-ui/*.test.ts` → **32/32**（exit 0）。
- `... ./tests/acceptance/ts-resolve-hook.mjs --test tests/acceptance/*.test.ts` → **41/41**（exit 0）。
- `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs scripts/line-b/verify-config-fallbacks.mjs` → **39/39**（exit 0）。
- `node scripts/acceptance/wiring-audit.mjs` → **wired=57/57**、legacyCleared=13/13、pendingStillOpen=9/9（exit 0；`scripts/acceptance/artifacts/wiring-audit.json` 中 `AI-08` pattern `resolveT80MonsterHitstun\(` **observed:true**，脚本不失败，属预期）。
- `node scripts/acceptance/check-map.mjs` → p0p1 112 / mapped 112 / missingInMap [] / extraInMap [] / passed 44 / partial 27 / blocked 41。
- `node scripts/acceptance/run-acceptance.mjs --json %TEMP%\t81-acceptance.json` → **17/17 suites、351/351 tests、failed=0、skipped=0**（含 behavior-drift-gate 23s、unverified-semantics-gate 95s）。
- `npm run test:wasm` → 5 files / 1140 frames / 0 diff。
- `node scripts/audit/scan-unverified-semantics.mjs` 默认/strict/all-src/demo、`node scripts/audit/scan-behavior-drift.mjs` 默认/strict/demo、自检 16/16：见 §4.1。
- 独立探针：`%TEMP%\t81-probe.mjs`（t79 冷却/零速/告警 + t80 纯函数）；`%TEMP%\t81-probe-engine.mjs`（真实引擎构造器 21 条告警/不重复、`damageSingleMonster` 8 组 pushAside、位移积分估算）；`%TEMP%\t81-probe-optin.mjs`（opt-in 可达性、`A12_BASELINE_PROFILE` 字段、Go 侧 PushAside 检索）。

---

## 7. 旧断言更新核对

- `web-client/tests/acceptance/data-acceptance.test.ts`（21:14:25，`d87689f438ee3469`，29,999 B）已由 test-engineer 同步：
  - `AI-06`（t80/SA2-02）：goblin `attackSpeed=400` 的 base 契约改回 `220/520/1500×0.925`；真实 goblin 预期 `windup 550/total 1300/冷却基数 3750` 的旧断言已不再作为默认（40 通过）。
  - `SKILL-04/10`（t79/SA2-04）：`[100,100]→100`、`[40000,40000]→40000`、默认不登记 clamp 键、缺字段仍 2400、`4356` 倍率；A-09 两值插值 6000。
  - 复核结论：**旧断言更新方向正确**（按 t79/t80 新语义重算期望，不是改成 actual）；`AI-01/AI-02/PVF-08` 仍按 t73 包络（goblin 300→69.230769、botticelli 900→126、0→0）保留。
- `tests/data-pvf/t73MoveSpeed.test.ts`、`t48CombatData.test.ts`、`t55AttackAni.test.ts`、`tests/battle/t55-monster.test.ts`、`tests/battle/t80-engine-audit.test.ts` 均为新断言且通过（149/68）。
- CE 状态（`scripts/acceptance/artifacts/combat-experience-status.json`，本人复跑产生，checkedAt 13:32:16Z）：**partial 10/17**；CE-05 改 partial（t80/SA2-02 回退旧基线，标签已更新）；**CE-17 新增 partial**（t80 SA2-05/06/07 待 PC 实证）；CE-03/04/15/16 partial、CE-07 blocked。
- matrix（`docs/test/acceptance-matrix.md`）含 CE-16/CE-17 条目（需 test-engineer/captain 最终确认与 10/17 一致）。

---

## 8. 遗留（本轮未做/未回归，如实）

- **t74 未闭合**：`.mob [move speed]` → 实际移动速度换算（t3 U4）仍未定位；69.2 / 126 px/s 只是旧 Web 包络（provisional），不是 PC 事实。`docs/audit/pvf-semantics-evidence.json` 的 `mob.move_speed` 仍 `unverified`；`mob.moveSpeed.toPxPerSec` 仍 unverified。CE-16 保持 partial 正确。
- **PC 公式未实证**：怪物攻速 `[attack speed]` 语义、受击硬直公式（hitStopRaw=60 为工具默认，`v2[4]` 填充来源未定位）、`.atk [push aside]` 消费点（§11#9）——三者仍是 provisional；t80 的 ×3.6 与 web-formula 都只是显式 opt-in 的旧近似。
- **t76 覆盖盲区**：R9 模型仅 `monster.moveSpeed`；R10 `monsterHitstunMs` 探针用旧公式；`hitRecovery`/`pushAside`/攻速缩放无模型。
- **未做项**：SA2-08/09/10/11/12/13/15/16/17/18/19/20；B-11/B-12/B-13、E-06/B-21；B-07/B-08 仅登记告警（15 处矩形、15 处字面量）；B-05/E-13 仍 provisional；A-07/A-10/A-13、B-14..B-22、E-01..E-14（P2）。Boss 房 / 翻牌 / 受击硬直连续帧的浏览器实测未达；真实 A5 未做。
- **浏览器端到端**：未做真实启动录屏级验证（21 条 `[lineA:*]` 只输出一次靠构造器路径单测 + 探针）；`AI-08` 状态需 test-engineer 同步矩阵。
- **自动产物**：复跑 `run-acceptance` / wiring / check-map / 自检 / 门禁重写了 `scripts/acceptance/artifacts/*.json` 与 `scripts/audit/reports/*`（按设计）。

---

## 9. 给 captain 的建议（下一步）

1. **F1（阻断）**：把 `resolveT80MonsterKnockbackSpeed` 的默认从「×3.6 覆盖」改为「保持 reaction 800/400」，×3.6 仅在显式 profile opt-in 下启用；同时处理 `:2421-2423` 注释与 `line-a-physics.md:15` 的「作废」记载（二者必须一致），并修正 t80 文档 §4 的「已修」措辞与 CE-17 描述。
2. **F2/F7**：在 `physicsProfile.ts` / `types.ts` 落地两个 policy 字段与默认值（`A12_BASELINE_PROFILE` 显式写 `scalePolicy:'legacy'`），使 opt-in 真正可由 profile JSON 切换；补一条经 `loadPhysicsProfileDetailed` 生效的测试。
3. **F3**：把 t80 的两个常量/策略登记进 `pvf-semantics-evidence.json` 回退表（provisional/unverified），否则门禁 infos 看不到、verify 也不校验。
4. **F4**：`behavior-models.json` 补 `monster.attackSpeed` 与 `monster.hitReaction` 模型；R10 hitstun 探针改用当前默认路径。
5. 复审前请重跑 `run-acceptance`（预期 17/17、351/351）与两套门禁（default/strict exit 0、行为门禁 `--demo t48` exit 2），并在报告中保留 `push aside=30→108` 与 `800→800` 的 before/after 数值；口径不得写「速度/攻速/硬直已证正确」。
6. 派 reverse-ai 为 `.atk [push aside]` 消费点（§11#9）与 `hitRecovery`/`hitStopRaw` 找动态证据；在未闭合前保持「默认旧行为 + 显式 opt-in + 告警 + 登记」。

---

## 10. 复现命令（cwd=`web-client`）

```powershell
npx tsc --noEmit
node --experimental-transform-types --test tests/data-pvf/*.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/*.test.ts
node --test tests/baseline/golden-fixtures.test.mjs tests/baseline/wasm-golden.test.mjs tests/baseline/dist-consistency.test.mjs
node --experimental-transform-types --import ./tests-integration/ts-resolve-hook.mjs --test tests-integration/*.test.ts
node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test tests-protocol/*.test.ts
node --experimental-transform-types --import ./tests-protocol-ui/ts-resolve-hook.mjs --test tests-protocol-ui/*.test.ts
node --experimental-transform-types --import ./tests/acceptance/ts-resolve-hook.mjs --test tests/acceptance/*.test.ts
node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs scripts/line-b/verify-config-fallbacks.mjs
node scripts/acceptance/wiring-audit.mjs
node scripts/acceptance/check-map.mjs
node scripts/acceptance/run-acceptance.mjs --json $env:TEMP\t81-acceptance.json
node scripts/audit/scan-unverified-semantics.mjs --out $env:TEMP\t81-gate.json
node scripts/audit/scan-unverified-semantics.mjs --strict --out $env:TEMP\t81-gate-strict.json
node scripts/audit/scan-unverified-semantics.mjs --all-src --out $env:TEMP\t81-gate-all.json
node scripts/audit/scan-unverified-semantics.mjs --demo t49 --out $env:TEMP\t81-demo-t49.json
node scripts/audit/scan-behavior-drift.mjs --out $env:TEMP\t81-behavior.json --quiet
node scripts/audit/scan-behavior-drift.mjs --strict --out $env:TEMP\t81-behavior-strict.json --quiet
node scripts/audit/scan-behavior-drift.mjs --demo t48 --out $env:TEMP\t81-behavior-demo.json --quiet
node --test scripts/audit/scan-unverified-semantics.test.mjs
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs $env:TEMP\t81-probe.mjs
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs $env:TEMP\t81-probe-engine.mjs
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs $env:TEMP\t81-probe-optin.mjs
```
