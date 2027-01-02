# 战斗体验修复独立复审 · 第 3 轮（t55：撤销 [fixed] 误判 + 怪物移动/攻击时序/技能）

- 任务：`t59`（review，attempt `4f6bfffe-16ab-47f0-a6e7-bd45189cb665`）；被审任务：`t55`（web-engineer-1，completed）。
- 审查者：`reviewer`；时间 2027-01-01 14:40–15:10（Asia/Shanghai）；工作区 `F:\Project\IdeaProject\dnf-60-server`。
- 依据：用户 14:15 实机反馈「怪物不会动、攻击和技能不对」；`docs/review/battle-feel/round-1.md`/`round-2.md`；`docs/impl/battle-feel.md` §13；`docs/verify/line-a/t55-monster-movement.md`；`docs/design/unverified-semantics-policy.md`（t58 v1.0，R7 门禁）；`docs/audit/unverified-semantics-misuse.md`（t57，14:47 进行中快照）；`docs/audit/pvf-semantics-evidence.json`（t56 权威证据表）。
- 写范围：只写 `docs/review/battle-feel/round-3.md`（本文件）；探针/临时构建仅写 `%TEMP%`（`t59-probe*.mjs`、`t59-build-fd8d6914/`、`t59-acceptance.json`、`t59-gate.json`）。未改产品源码/测试/dist/Go。
- **说明**：我按要求复跑 `run-acceptance` 与 `wiring-audit`，脚本按设计重写 `web-client/scripts/acceptance/artifacts/*.json`（约 14:48:12–14:50:37；属自动产物，不是产品改动）。

## 0. 结论（verdict）

**`pass`**。

用户 14:15 的实机反馈「怪物不会动」已确认修复：t49 的 `[fixed]`→不追击推断已撤销，**所有怪（含 `[fixed]`）按 decision/意图移动**，独立引擎探针复现 `x 320→520`（40 tick，真实 `PvfDungeonEngine.stepDungeon`）；怪物攻击时序改为 `.mob [attack motion]` 的 `.ani` 帧时序（真实 goblin：base 240/520 → @attackSpeed 400 → 命中 ≈600ms 而非回退 550ms，持续 ≈1300ms）；枪手膝撞/回旋踢走 `.ani 0x0F` 帧级判定（命中在帧 1 窗 126.7ms ∈ [125,205]）；thinkTerm/destinationChangeTerm 节拍为**自造 provisional 简化**并如实登记（CE-07 partial 而非完成）；D 项剩余矩形/字面量等未完成项在 §13.3/§13.4 与验证文档如实列出。写范围干净、字节与 captain 14:39 清单一致、verify 与全部测试通过、未实证语义门禁 exit 0（blockers=0）。

遗留均为**非阻断**（low，见 §5）：attack 状态被冻结/眩晕跨越 windup 时 hitPoint 漏判（冻结=未中断攻击动画却无伤害）；通用职业技能 `actionScale` 与 `.ani` 时长口径混用；`fastknee/windmillroll` `.ani` 未就绪时实际回退 240ms（文档/注释写 320/440）；意图块直读回退表（门禁 3 条 warning）与门禁 `map.type` 误报 14 条；`destinationChangeTermMs=1e9` 的怪目的地只锁一次；59.4% `.mob` 无 `[attack motion]` 仍走 220/520 回退；文档计数 14 vs 实测 15 处矩形。

> 重要声明：**t53 的 pass 基于 t49/t52 的 `[fixed]` 错误语义，已被 t59 取代**；t55 的改动不影响 t53 已验证的攻速/受击/X 普攻等项（本轮 verify 复跑通过），但「[fixed]→不追击」的旧语义作废。

| 审查重点 | 结论 | 独立证据摘要 |
|---|---|---|
| 写范围/快照 | 通过 | 14:22–14:38 改动均为 t55 批准范围（monsterAi 只增可选字段）+ t43/t58 并行产物；outOfScope 全部早于 14:00；字节审查期间未变 |
| P0 [fixed] 撤销 | 通过 | `if (m.fixed)` 已不存在；`t49fixed:` 已移除；真实引擎探针：`mob.fixed=true` 的 goblin x 320→520、告警含「[fixed] 标记…t55 已撤销」不含「原地不追击」；T55-FIXED-MOVES/T55-MOVE-SPEED 真实 `stepDungeon` 通过 |
| C 怪物攻击 `.ani` 时序 | 通过（1 条 low 边界） | 真实 goblin `animation_goblin2/attack1.ani` → `{total 520, hitFrame [240,320], source 'ani'}`；decide → base 240/520、@0.4 → 600/1300、`timingSource='ani'`；无 `attackAni` → 220/520 → 550/1300 `'fallback'`；真实引擎命中 ≈616.7ms（36 tick）/持续 ≈1316.7ms（78 tick），无 attack motion 对照 ≈566.7ms（回退 550） |
| B thinkTerm/destination 节拍 | 通过（如实 partial） | 纯函数 + 引擎循环；ce-07 partial，告警 `t55:think-intent`；CE-11 passed、CE-06 passed |
| D 技能帧级/时长 | 通过（部分完成已登记） | fastknee 真实帧 565ms/帧1 框：`maxHoldMs=565`、`actionScale=0.95`、`melee` 已建、命中 `pMotionMs=126.7`（∈[125,205]）；windmillroll 400ms/帧0 框；未完成项如实 |
| verify/测试 | 通过 | 见 §3：battle 27、data-pvf 94、physics 33、baseline 14、integration 11、acceptance 41、run-acceptance 15/15 286/286、wasm 5/1140/0、build 与 tracked dist 6/6 IDENTICAL、wiring-audit 53/53 |
| 未实证语义门禁（t58 R7） | 通过（blockers=0，17 warning） | `scan-unverified-semantics.mjs` exit 0：14 条 `map.type` 误报 + 3 条 `dungeonEngine:4723-4725` 直读回退表（见 §5 R3-04） |

## 1. 冻结快照与写范围（审查结束时复测未变）

| 文件 | sha256 前 16 | 大小 | mtime |
|---|---|---|---|
| `web-client/src/dungeonEngine.ts` | `99b09227838463e0` | 256834 | 14:33:07 |
| `web-client/src/data/battleTiming.ts` | `2253a2ab33f9ba07` | 27515 | 14:23:10 |
| `web-client/src/data-pvf/monsterAi.ts`（批准：只增可选字段） | `72a0ea8e1d9df86d` | 37685 | 14:22:39 |
| `web-client/src/main.ts` | `59547dd79ae77a03` | 242562 | 10:34:07（未变） |
| `web-client/src/data-pvf/combat.ts` / `mapParser.ts` / `aniParser.ts` | `ab8e40d9` / `7aaae975` / `aa8ddd73` | — | 10:13:07 / 10:13:07 / 10:16:37（未变） |
| `web-client/src/pvfCatalog.ts` / `pvfFormat.ts` / `pvfWorker.ts` / `a12Client.ts` / `input.ts` | `92790ce6` / `f9b9632c` / `7580173c` / `d42312ef` / `52022749` | — | 10:13:42 / 02:36:55 / 05:03:33 / 08:10:03 / 03:36:17（未变） |
| `web-client/dist/index.html` | `00f469d26546fdc4` | 5057 | 14:38:21（引用 `./assets/index-BEa1REvK.js`） |
| `web-client/dist/assets/index-BEa1REvK.js` | `20cdfe9889257acc` | 675905 | 14:38:21 |
| `web-client/dist/assets/index-CoKsg9pB.css` / `pvfWorker-MReVFexR.js` | `22f00de2` / `4fd8c382` | 5040 / 87347 | 14:38:21 |
| `web-client/public/wasm/core.wasm` = `dist/wasm/core.wasm` | `59b75e7271e1ef37` | 5133579 | 07:52:14（未变） |
| `web-client/tests/battle/battle-feel.test.ts` | — | 22631 | 14:29:40 |
| `web-client/tests/battle/t55-monster.test.ts`（新） | — | 21915 | 14:32:31 |
| `web-client/tests/data-pvf/t55AttackAni.test.ts`（新） | — | 8077 | 14:33:28 |
| `docs/impl/battle-feel.md` | `548c8be500ecad8b` | 52513 | 14:34:46 |
| `docs/verify/line-a/t55-monster-movement.md` | `0cb353ee3b305858` | 6969 | 14:39:10 |

- 与 captain 14:39 清单一致；审查期间（14:40–15:10）上述哈希未变。
- **t55 改动时间线（14:22–14:38）**：monsterAi 14:22:39、battleTiming 14:23:10、battle-feel.test 14:29:40、t55-monster.test 14:32:31、dungeonEngine 14:33:07、t55AttackAni.test 14:33:28、battle-feel.md 14:34:46、line-a-physics.md / line-b-data-ai.md 14:35:08、dist 14:38:21。全部在 t55 声明范围（dungeonEngine / battleTiming / monsterAi（批准） / tests/battle / tests/data-pvf 新文件 / dist / docs/impl / docs/verify）。
- **并行（非 t55）**：`scripts/acceptance/combat-experience-status.mjs` 14:18:51、`render-matrix.mjs` 14:22:10、`docs/test/acceptance-matrix.md` 14:22:22、`wiring-audit.mjs` 14:38:28 为 t43/test-engineer；`scripts/audit/**`、`docs/design/unverified-semantics-policy.md`、`docs/design/examples/pvf-semantics-evidence.json` 为 t58；`docs/audit/**` 为 t56/t57。
- **outOfScope 未触碰**：`pvfCatalog.ts`（10:13:42）、`pvfFormat.ts`、`pvfWorker.ts`、`a12Client.ts`、`input.ts`、`tests/acceptance/**`（10:21:06）、`tests/physics/**`、`tests-integration/**`、`src/data/profiles/*.json`、`src/main/java/**`、`game-files/ch12/Script.pvf`（2026-12-30）。Go/wasm 未改（59b75e72，test:wasm 5/1140/0）。
- `monsterAi.ts` 相对 t52 版本（`4c1ddf6f`）只增可选字段（`MonsterAttackAniTiming`、`DecideMonsterActionInput.attackAni?`、`attack.timingSource?`、`DecideMonsterActionOutput.attackVerticalTolerancePx?`）；不传 `attackAni` 时行为与 t48 一致（独立探针：无 attackAni → base 220/520 → 550/1300 `'fallback'`；t48 89 用例未改全过）。

## 2. 逐项复验（独立探针 + 真实引擎）

### 2.1 A（P0）：撤销 `[fixed]` → 不追击 — 修复成立

- 源码：`dungeonEngine.ts:4719-4751` 为 `decision.action === 'move' || m.aiChasing` 分支，不再有 `if (m.fixed) { m.state='stay' }`；`m.fixed` 仅 `:4745` `warnOnce('t55:fixed-not-immobile:'+monsterId)`；旧 `t49fixed:` 已移除（`rg` 0 命中）。`LiveMonster.fixed` 注释（:350-351）已改为「语义未实证，不得据此禁止移动」。
- `LiveMonster` 新增 `aiThinkMs/aiDestMs/aiChasing/aiDestX/aiDestY`（出生初始化 `:1140-1144`）。
- 独立引擎探针（真实 `PvfDungeonEngine` + 最小桩，`.map` 行 `tags:['fixed','normal']`、玩家 x=700）：`mob.fixed=true`，40 tick 后 x `320 → 520.0`（移动 200px）；告警含「[fixed] 标记…t55 已撤销」「按普通怪物参与追击/移动」，**不含**旧「原地不追击」。
- 行为测试（真实 `stepDungeon` 循环）：`T55-FIXED-MOVES`（40 tick x>+50）、`T55-MOVE-SPEED`（12 tick 位移 ≈60px = 300px/s）通过。
- 政策对照（t58）：`[fixed]` 无证据等级为 unverified（证据表 `map.monster.flag.fixed`），R3/R4 要求不得用于限制性语义 → 本次一致；告警文案与文档 §1/§5/§9/§11 已纠正。

### 2.2 C（怪物攻击时序数据化）— 通过，附 1 条 low 边界（§5 R3-01）

- `battleTiming.ts:430-462` `monsterAttackAniTiming(ani)`：非哨兵帧 delay 累加为 total；首个含 `attackBoxes` 帧的起止为 hitFrame；无 0x0F → 无 hitFrame。
- `monsterAi.ts:336-350`：有 `attackAni` → baseTotal=round(total)、baseWindup=hitFrameStartMs（缺省 total/2），再经 `scaleMs`（÷attackSpeedScale）；无 `attackAni` → `need('ext:monster.attack.totalMs/windupMs')` 220/520；`attack.timingSource: 'ani'|'fallback'`；`attackVerticalTolerancePx` 由 decide 输出（O3 同源，实测 28）。
- `dungeonEngine.ts:4770-4778` `monsterAttackAniInput`：仅 `.mob` 明确有 `[attackMotionPaths[0]]` 且 `.ani` 已缓存时传（避免 loadMonsterDef 回退的站姿 `.ani` 当时长）；两处 `decideMonsterAction` 调用（:4561 / :4688）均传 `attackAni`。
- 独立探针（真实 goblin `animation_goblin2/attack1.ani` 5 帧 80/80/80/80/200，帧 3 有 0x0F）：`monsterAttackAniTiming` = `{totalDurationMs:520, hitFrameStartMs:240, hitFrameEndMs:320, source:'ani'}`；decide（stateMs 0，dt 220）：`baseWindup 240 / baseTotal 520 / windup 600 / total 1300 / timingSource 'ani'`；无 attackAni：`220/520/550/1300/'fallback'`；无 0x0F：`baseWindup 260 → windup 650`。
- 独立真实引擎（goblin attackSpeed 400）：进入 attack tick 0 → 命中 tick 36（≈616.7ms，期望 600：240/0.4），attack 结束 tick 78（持续 ≈1316.7ms，期望 1300：520/0.4）；对照无 `[attack motion]` → 命中 ≈566.7ms（回退 550）。**`.ani` 时序确实在引擎生效**。
- **hitPoint 跨帧条件（web-auditor 报 monsterAi.ts:408）**：条件 `!s.attackDidHit && elapsed >= windupMs && s.stateMs < windupMs`（引擎传 `stateMs = m.stateMs - dtMs`、`elapsed = m.stateMs`）。独立模拟：常规 dt（16/16.67/20/100/700ms）首次触发时 `m.stateMs` 均落在 ≥windup 的首 tick（dt=16.67 → 600.0，dt=16 → 608，dt=700 → 700），**不会漏判**。**例外**：attack 状态被冻结/眩晕（`stepMonsters` 顶部 `m.stateMs += dtMs` 后 `:4495` `continue` 跳过 attack 分支）且恢复时 `stateMs` 已越过 windup → 该次攻击 `hitPoint` 永不触发（探针：第 20 tick 起冻结 30 tick → 未命中，attack 到 1300ms 结束）。见 §5 R3-01（low，非阻断；冻结/眩晕打断命中可解释，但动画不中断、不命中，语义未定）。
- 数据覆盖：按 `analysis/pvf/scripts/mob.json` 统计，1,135 个 `.mob` 中约 **461（40.6%）** 有 `[attack motion]` 的 `.ani`，其余约 59.4% 仍走 220/520 回退（`timingSource='fallback'`，告警 `t55:mob-attack-timing` + combat 回退告警）→ 覆盖缺口，见 §5 R3-05。

### 2.3 B（thinkTerm / destinationChangeTerm 节拍）— 自造 provisional 简化，如实判 CE-07 partial

- `battleTiming.ts:470-512`：`advanceMonsterIntentTimers`（每 tick 递减；到期重置为该 term，term ≤0 按 1）、`monsterChaseStep`（阈值 12/6、Y×0.65；速度 `speedPxPerSec × dt`）。
- `dungeonEngine.ts:4693-4754`：`thinkDue` → `m.aiChasing = decision.action === 'move'`；`destDue` → `aiDestX/Y = 玩家当前位置快照`；移动条件 `decision.action === 'move' || m.aiChasing`（attack 优先）；`walkRect` clamp（`wr.x+18..wr.x+wr.w-18`、`wr.y+8..wr.y+wr.h-8`）；告警 `t55:think-intent`（warnOnce 一次，文案声明「provisional 简化——目的地=到期时玩家位置快照，非 PC .ai DestinationSelect/CNRDAIThink」）。
- 独立探针：`think/dest=500ms`、dt=16.67 → 首次 tick thinkDue/destDue；`monsterChaseStep(300px/s)` dx≈5、dy≈3.25（×0.65）；走到 |dx|≤12 约 17.6 tick≈293ms（500ms 周期内可达）。
- 行为测试 `T55-THINK-DEST`（真实 `stepDungeon`）：玩家 x=700 → 首 tick 目的地 700、意图追逐；周期内玩家移 520 → 目的地保持 700（快照不每 tick 跟）；dest 到期 → 重选 520；纯函数节拍 `[F,T,F,T,F,T]`/`[F,F,T,F,F,T]`。
- **确为自造简化**：未接 `.ai / CNRDAIThink / DestinationSelect / Action / MoveMethod / keep distance / intelligence / sight / warlike / cooltime` → CE-07 只能 **partial**、不是完成；CE 状态已按 partial 记录（不虚标）。
- 新风险（探针）：`destinationChangeTermMs = 1000000000`（真实 `monster/newmonsters/ranjerus/g3/g3.mob`）→ 目的地只在首个 tick 取一次；玩家移到另一侧后 120 tick 内 `aiDestX` 仍 700、怪 x 到 690 不再反向追（见 §5 R3-03，low）。
- 数据分布：1,135 个 `.mob` 中 638 带 `[think term]`、637 带 `[destination change term]`；已知 dest 最大 1e9（1 只）、>10000 共 2 只。

### 2.4 D（技能帧级 / 时长 / 枪手 jumpattack 子弹）— 部分完成并如实登记

- `dungeonEngine.ts:2847-2937`：枪手 #4 膝撞 / #7 瞬踢 / #3 回旋踢 → `basicAttackTiming(pctx, skillMotion, true)` 作为 `maxHoldMs`/`actionScale`；若 `.ani` 已缓存且含 0x0F → `activeAction.melee` 由 `stepMeleeFrameHitFor` 帧级判定（新增 `MeleeHitState.statusKind`，`:4152/:4268` 透传到 `damageSingleMonster` 以保留瞬踢 stun）；无框/未就绪 → 保留 `applyHitboxDamage` 矩形 + 告警 `t55:skill-rect-fallback`；有框告警 `t55:skill-frame`。
- 独立探针（真实引擎，枪手 job 2、攻速 950→0.95）：`maxHoldMs=565`、`actionScale=0.95`、`kind='melee'`、`melee` 已建、`pMotion='fastknee'`；命中 At tick 7，`pMotionMs=126.7`（帧 1 窗 [125,205] 内）；动作存活 ≈600ms（≈565/0.95=595）；告警 `[t55] 技能命中判定优先 .ani 0x0F 帧框…` 输出。`.ani` 未就绪（noFastknee）：`maxHoldMs=240`（非 320/440，见 §5 R3-02）、`melee=false`、当 tick 矩形命中（旧行为）、告警 `[t55] 技能 .ani 未就绪或无 0x0F 帧框：该技能保留旧一次性矩形判定…`。
- 真实 `analysis/pvf/ani.json`：fastknee 5 帧 125/80/200/80/80=565ms（帧 1 起 3/1 个框）；windmillroll 4 帧 100×4=400ms（每帧 1 框）→ `actionDurationMs` 565/400、`monsterAttackAniTiming` fastknee `[125,205]`、windmillroll `[0,100]`。
- 通用职业技能（`:2940-2984`）：`maxHoldMs = aniActionDurationMs(playerMotionAni(pctx,'attack2'))`（未就绪回退 360 + `t55:skill-duration-fallback`）；判定仍矩形。枪手 attack2.ani 非哨兵 500ms（哨兵 10000 排除）。
- 枪手 jumpattack 子弹：`motionAttackHit(pctx,'jumpattack',true)` 读 `.atk`（down/0/10/100），旧硬编码 ×1.15/16/2.2/damage 已移除（`:1982-2020`），告警 `t55:jump:gunner-bullet`。
- **未完成项（实现已如实登记，与实测一致）**：仍 15 处 `applyHitboxDamage` 矩形（`rg` 实测 15，文档写「约 14 处」）；`maxHoldMs` 字面量 14 处（520/2400/4200/2600/2000/1350/560/2200/560/1200/560/1150/320/280 等）；枪手技能蓄力/连射未逐个接 `.ani`；玩家受击动作固定 `damage1`；普攻 attack1/2 无 0x0F 仍 `playerAttack1/2Fallback`；`.ai` 状态机未接。见 `battle-feel.md` §13.3/§13.4 与 `t55-monster-movement.md`。
- **风险观察**：通用职业技能分支未预置 `actionScale`/`melee`（独立探针确认 `actionScale?` false、`melee?` false）→ 走懒初始化（0→60 tick 等 spec、按 castScale/attackScale 缩放），而 `maxHoldMs` 来自 `attack2.ani`（枪手 500/剑士 650）；若技能 `.skl` 有 `[casting time]` 则缩放用 castScale，与「攻击速度」口径混用（见 §5 R3-03）。

### 2.5 未实证语义规范（t58，R7 门禁）

- 运行 `node scripts/audit/scan-unverified-semantics.mjs --out %TEMP%\t59-gate.json`：exit 0，`summary: blockers 0 / warnings 17 / infos 77`。
- 逐条：
  - 14 条 `warning` 为 `map.type（[type]）@ dungeonEngine.ts:6,28,29,54,56,75,76,78 / battleTiming.ts:11 / combat.ts:10 / monsterAi.ts:10,11` → **误报**（源码无 `map.type` 读取，实为 TS `type?: string` 等类型声明被标签匹配）；`combat.ts:89（[hit recovery]）`、`combat.ts:53（[attack delay]）` 属 `PROVISIONAL_FALLBACKS` 回退表条目文本，亦非消费点。门禁工具需收窄（见 §5 R3-04）。
  - 3 条 `warning` 为 `dungeonEngine.ts:4723-4725` 直读 `PROVISIONAL_FALLBACKS['ext:monster.moveSpeed.yScale']` / `['ext:monster.attack.moveStopDxPx']` / `['ext:monster.attack.moveStopDyPx']`（未走 `resolveCoef` 告警通道）→ 与 t53 O3 同类，见 §5 R3-04（当前值同源 0.65/12/6，decide 在 move 分支经 `need()` 也会告警；但若未来 profile 覆盖会分叉）。
- 证据表核对（`docs/audit/pvf-semantics-evidence.json`）：`map.monster.flag.fixed` = **unverified**；`mob.attack_motion`、`ani.attack_box`、`mob.think_term`、`mob.destination_change_term` = **provisional** → t55 的 `.ani` 时序、0x0F 帧起点、think 节拍均按 provisional 使用（有代码注释 + 文档 + 告警）；`[fixed]` 不再限制行为，符合 R3。
- 未见 t55 新增「把 unverified 当 verified/限制性行为」的消费点。

## 3. 独立命令与结果（全部实测，cwd=`web-client`）

| 命令 | 结果 |
|---|---|
| `npx tsc --noEmit` | exit 0（22.87s） |
| `npx vite build --outDir %TEMP%\t59-build-fd8d6914 --emptyOutDir`（等价 build，未写 tracked dist） | exit 0（52 modules，vite 6.4.6）；与 tracked dist 行尾归一后 **6/6 IDENTICAL**（`index-BEa1REvK.js` 675905、`index-CoKsg9pB.css` 5040、`pvfWorker-MReVFexR.js` 87347、`index.html`、`wasm/core.wasm` 5132890、`wasm_exec.js` 16992） |
| `npm run test:wasm` | exit 0：PASS 01/02/03/04/line-a/05，**5 files / 1140 frames / 0 diff** |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts` | **27/27**（battle-feel 13 + battle-behavior 8 + t55-monster 6） |
| `node --experimental-transform-types --test tests/data-pvf/*.test.ts` | **94/94**（t48 89 不变 + t55AttackAni 5） |
| 同 hook `tests/physics/{physics,wasm-crosscheck}.test.ts` | **33/33** |
| `node --test tests/baseline/{golden-fixtures,wasm-golden,dist-consistency}.test.mjs` | **14/14** |
| `tests-integration` / `tests-protocol` / `tests-protocol-ui` / `tests/acceptance` | **11/11** / **61/61** / **32/32** / **41/41** |
| `node scripts/acceptance/run-acceptance.mjs --json %TEMP%\t59-acceptance.json` | exit 0：**ACCEPTANCE PASSED: suites 15/15, tests 286/286, failed=0, skipped=0**（JSON：suiteCount 15、passedSuites 15、totalTests 286、totalPass 286、totalFail 0、totalSkipped 0） |
| `node scripts/acceptance/wiring-audit.mjs` | exit 0：`wired=53/53 legacyCleared=13/13 pendingStillOpen=10/10`（其 L114 守卫已为 `t55:fixed-not-immobile:`） |
| `node scripts/audit/scan-unverified-semantics.mjs --out %TEMP%\t59-gate.json` | exit 0：blockers 0、warnings 17、infos 77（见 §2.5） |
| 独立探针 `%TEMP%\t59-probe.mjs` / `t59-probe2.mjs` / `t59-probe3.mjs` | 见 §2 各数值（真实引擎 `stepDungeon`：fixed 怪移动 320→520；命中 ≈616.7ms/持续 ≈1316.7ms；fastknee 565/0.95、命中 126.7ms；冻结 30 tick 漏判；dest 1e9 不重选；技能回退 240） |

未跑：Go 重编（未改 Go/wasm，`core.wasm` 59b75e72 未变 + test:wasm 5/1140/0 已证）；浏览器端到端（t60 并行，`analysis/e2e-final2/**` 为 t54 证据、新 dist 复测未完成，本轮未采信其结论）；未启停服务端（只读访问既有 dist/analysis/artifacts）。

## 4. CE-01..11 与 R2-A10 核对（`scripts/acceptance/artifacts/combat-experience-status.json`，14:48:25 由我复跑 run-acceptance 重写；`docs/test/acceptance-matrix.md` 14:22:22 t43 刷新）

- 总体：`verdict=partial`，**8/11 passed**（checkedAt 14:48:25）；通过：CE-01、CE-02、**CE-05、CE-06、CE-08、CE-09、CE-10、CE-11**；partial：**CE-03、CE-04、CE-07**。
- **CE-06 passed**：出生点不 clamp / spawnIndex 行号匹配 / `[fixed]` 不再被解释为永久不移动（t55 撤销）→ 与实现一致。
- **CE-11 passed**（新）：怪物默认追击 —— 「默认所有怪物可移动/追击；无任何标记可被解释为永久不移动，除非有实证」；由 T55-FIXED-MOVES/T55-MOVE-SPEED 真实引擎行为测试支撑 → 与探针一致。
- **CE-07 partial**：thinkTerm/destination 节拍已接（自造 provisional 简化，告警 `t55:think-intent`），`.ai/CNRDAIThink` 全量状态机未接 → **部分而不是完成**，如实。
- **CE-03/CE-04 partial**：技能仍 15 处矩形（attack1/2 无 0x0F 走 profile fallback）；无 `attackAni` 的怪 windup base 仍 220/520 回退；`.atk [hit info]` 语义未确认 → 与实测一致，未虚标。
- **CE-01/CE-02 passed**（t52 行为测试继续覆盖：T52-X-HIT/YTOL/JUMP-TIMING/COMBO-WINDOW/CAST-FIRST + 新增 T55-*）；本轮 verify 复跑通过。
- **R2-A10 = blocked**（`landed=false`，golden 仍无浮空怪/0x0E/width>44 场景；BOX-03 partial）→ 未改变，如实。
- 与最终字节一致：CE 读取的 dist `index-BEa1REvK.js`、源码哈希（dungeonEngine 99b09227、battleTiming 2253a2ab、monsterAi 72a0ea8e）与 §1 快照一致；evidence suites：battle 27/27、integration 11/11、data 94/94（含 t55-mobster.test.ts）。

## 5. 观察项（low，非阻断；不要求 reopen t55；供后续任务/校准参考）

- **R3-01（low）attack 状态被冻结/眩晕跨越 windup → 该次攻击 hitPoint 漏判**。`monsterAi.ts:408` 条件 `!s.attackDidHit && elapsed >= windupMs && s.stateMs < windupMs` 依赖上帧 `stateMs` 在 windup 之前；`dungeonEngine.ts:4463-4464` 顶部的 `m.stateMs += dtMs` 在冻结/眩晕 `continue`（`:4495`）之前执行，故 attack 中冻结 ≥ (windup − 已流逝) 后恢复时 `stateMs` 已越过 windup → 永不命中；探针（第 20 tick 起冻结 30 tick）未命中且 attack 照常到 1300ms 结束。常规 dt 跨帧不漏判（16/16.67/20/100/700 均触发）。PC 语义（冻结是否应打断攻击/是否仍命中）未实证。requiredFix（后续）：冻结/眩晕期间让 `m.stateMs` 暂停（或 attack 命中判定用持久标志而非 `stateMs < windup` 条件），并补「attack 中冻结」行为测试；或在文档明确「冻结打断命中」语义并测试固化。
- **R3-02（low）`fastknee/windmillroll` `.ani` 未就绪时的实际回退 240ms，与注释/文档 320/440 不一致**。`dungeonEngine.ts:2860-2861` 注释与 `battle-feel.md:271` 写「未就绪 → 保留旧字面量（isWindmill?440:320）」；但 `basicAttackTiming` 经 `BASIC_ATTACK_FALLBACK_MS` 查找（`battleTiming.ts:20-30`，无 `fastknee`/`windmillroll` 键）→ 落到 `attack1: 240`（独立探针：`baseMs=240`、`baseSource='fallback'`、告警「普攻动作 fastknee 的 .ani 未就绪…回退 web 旧值 240ms」）；且 `t55:skill-rect-fallback` 与立即矩形命中。因 `preloadCombatMotions` 预载，仅 `.ani` 异步窗口首击受影响。requiredFix：`BASIC_ATTACK_FALLBACK_MS` 增 `fastknee:320`/`windmillroll:440`（或把文档/注释改为 240 并同步告警文案）。
- **R3-03（low）通用职业技能 `maxHoldMs`（attack2 `.ani`）与懒初始化缩放（castScale）口径混用**。`dungeonEngine.ts:2943-2984` 通用职业分支设 `maxHoldMs=attack2.ani`（枪手 500/剑士 650）但**不设** `actionScale`/`melee`（独立探针：`actionScale?` false、`melee?` false）；`stepActiveSkillAction` 懒初始化时若 `.skl` 有 `[casting time]` → `actionScale=castScale`（读条）；若 spec 未就绪还会等最多 60 tick。该分支 `maxHoldMs` 口径（攻速）与缩放来源（施放）不一致（已登记 provisional：`.skl` 不存技能动画总时长）。requiredFix（后续）：通用职业分支与枪手技能一致，显式写入 `actionScale = attackScale`（攻速）或文档明确采用读条技能用 castScale 的口径并补行为测试。
- **R3-04（low）意图块直读回退表（门禁 3 条 warning）+ 门禁 `map.type` 误报 14 条**。`dungeonEngine.ts:4723-4725` 直读 `PROVISIONAL_FALLBACKS['ext:monster.moveSpeed.yScale'/'ext:monster.attack.moveStopDxPx'/'moveStopDyPx']` 并 `?? 0.65/12/6`（政策 R2 要求经 `resolveCoef` 走 warnings）；当前值同源 0.65/12/6（decide move 分支经 `need()` 有告警），但与 decide 的 `need()` 同属「不读 profile」——若未来 profile 覆盖会分叉（t53 O3 同类）。`scan-unverified-semantics.mjs` 另把 TS `type?: string` 等 14 处误报为 `map.type` 读取，且 `combat.ts:53/89` 回退表条目被判为消费点。requiredFix（后续）：意图块改用 `decision` 输出或 `resolveCoef`；门禁收窄 `[type]` 匹配（仅 `.map` 行原文/`isType` 等标识符）并排除回退表定义文本。**按政策 R7 记录：3 条真实 warning 已逐条答复（无 blocker，不改 t55 判定），14 条误报待 t58 修工具。**
- **R3-05（low）`destinationChangeTermMs=1e9` 的怪目的地只锁一次；59.4% `.mob` 无 `[attack motion]` 仍走回退**。独立探针：真实分布 `g3.mob` dest=1000000000 → 首个 tick 取玩家位置后 120 tick 内不重选，玩家移至另一侧后怪走到旧目的地 690 不再追（x 不反向）。数据统计：1,135 个 `.mob` 中约 461（40.6%）有 `[attack motion]` `.ani` → 其余 59.4% 攻击时序仍 `timingSource='fallback'`（220/520）。均为「按数据驱动 + 未实证语义」的后果，文档已说明「非 PC `.ai` DestinationSelect」；建议后续在 `battle-feel.md` §13 补覆盖率与 dest 极端值说明，并对 dest 超大值做上限/告警（provisional）。
- **R3-06（low）文档计数不一致**：`battle-feel.md:277` / `t55-monster-movement.md:17` 写「仍有约 14 处 `applyHitboxDamage`」，实测 `rg` 为 **15** 处（t49 §11 亦 15）；`maxHoldMs` 字面量 14 处与文档一致。建议统一为 15 处。

## 6. 未复跑范围/边界

- 未跑浏览器端到端（t60 browser-qa 并行，新 dist `index-BEa1REvK.js` 的「怪物会移动/追击、会攻击、技能/普攻命中正常」由 t60 实测；本轮以真实 `PvfDungeonEngine` + `stepDungeon` 行为的桩探针与 t55 行为测试为证，未采信 t54 旧 dist 证据）。
- 未重编 Go/wasm（未改 Go）；服务端未启停。
- 我复跑 `run-acceptance`/`wiring-audit` 重写了 `scripts/acceptance/artifacts/*.json`（约 14:48–14:50）；t43 14:22/14:38 刷新 matrix 与 CE 脚本；t58 产出政策/门禁目录；非源码/测试改动。
- 对比 diff：t55 相对 t52 的 `monsterAi.ts` 字节（`4c1ddf6f`→`72a0ea8e`）以字段/接口审查 + 「不传 attackAni 时数值不变」独立探针为据（无 git 备份的上一版文件，无法逐字节 diff）。
- 真实 `.map` 中 `[fixed]` 覆盖率（16,219/16,222）以 captain/矩阵数据为准；本轮未重算 `.map` 全量。

## 7. 复现命令

```powershell
cd web-client
npx tsc --noEmit
npx vite build --outDir "$env:TEMP\t59-build-fd8d6914" --emptyOutDir      # 与 tracked dist 归一后 6/6 IDENTICAL
npm run test:wasm                                                         # 5 files / 1140 frames / 0 diff
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts   # 27/27
node --experimental-transform-types --test tests/data-pvf/*.test.ts       # 94/94
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/physics.test.ts tests/physics/wasm-crosscheck.test.ts
node --test tests/baseline/golden-fixtures.test.mjs tests/baseline/wasm-golden.test.mjs tests/baseline/dist-consistency.test.mjs
node scripts/acceptance/run-acceptance.mjs                                # 15/15 suites, 286/286 tests（会按设计重写 artifacts）
node scripts/acceptance/wiring-audit.mjs                                  # wired 53/53
node scripts/audit/scan-unverified-semantics.mjs --out "$env:TEMP\t59-gate.json"   # exit 0, blockers 0, warnings 17
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs "$env:TEMP\t59-probe.mjs"
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs "$env:TEMP\t59-probe2.mjs"
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs "$env:TEMP\t59-probe3.mjs"
```

## 8. 给 captain 的处理建议

1. t59 verdict=pass → 通知 verifier 做 S_B / t43 刷新 CE（CE-06/CE-11 passed、CE-07 partial、CE-03/04 partial、R2-A10 blocked 不变）；t55 的 `[fixed]` 撤销意味着 **t51/t53 报告中「[fixed]=不追击」的 provisional 结论作废**，以本报告为准。
2. 等 t60 新 dist 浏览器实测确认「怪物会移动/追击、会攻击、技能/普攻命中」；若 t60 仍见异常，按本报告 §5 的 R3-01/R3-02/R3-03 排查。
3. 后续任务（非阻塞）：R3-01 冻结期 attack 时钟（或明确语义并测试）；R3-02 技能回退表补 320/440；R3-03 通用职业技能缩放口径；R3-04 意图块改经 decide 输出 + 门禁修 `map.type` 误报；R3-05 `[attack motion]` 覆盖率与 dest 极大值说明；R3-06 文档计数 15 处。
