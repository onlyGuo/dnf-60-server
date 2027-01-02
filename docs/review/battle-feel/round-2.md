# 战斗体验修复独立复审 · 第 2 轮（t52 修复 BF-R1-01..08 与 X 普攻）

- 任务：`t53`（review，attempt `6712fb18-5215-4628-bde3-a0dfe4609b7a`）；被审任务：`t52`（web-engineer-1，completed）。
- 审查者：`reviewer`；时间 2027-01-01 12:31–12:5x（Asia/Shanghai）；工作区 `F:\Project\IdeaProject\dnf-60-server`。
- 依据：`docs/review/battle-feel/round-1.md`（t51，verdict=needs_revision，BF-R1-01..08）、`docs/impl/battle-feel.md` §12、`docs/verify/line-a/t52-battle-feel-fix.md`、`analysis/e2e-final/README.md`（t50）、`docs/test/acceptance-matrix.md`（t43 12:38 刷新）、`docs/impl/line-a-physics.md` §15。
- 写范围：只写 `docs/review/battle-feel/round-2.md`（本文件）；探针/临时构建仅写 `%TEMP%`（`t53-probe.mjs`、`t53-build-7861c102/`、`t53-acceptance.json`）。未改产品源码/测试/dist/Go。
- **说明**：我按复审要求复跑 `node scripts/acceptance/run-acceptance.mjs` 时，脚本按设计重写了 `web-client/scripts/acceptance/artifacts/*.json`（约 12:37，覆盖 t52 12:30 的同名自动产物；`combat-experience-status.json` / `wiring-audit.json` 等属脚本自动生成，不是 t52 手改）。

## 0. 结论（verdict）

**`pass`**。

t51 的 8 条 findings（1 high + 2 medium + 5 low）全部关闭：修复代码真实落地、与文档口径一致，并新增了**真实驱动 `stepDungeon` 的行为级测试**；独立复跑全部 verify、测试与探针通过，写范围干净。t50「X 普攻未命中」的根因（t49 纵深数据化把近战 Y 有效带从旧版 py±42 缩到 |dy|≤18–21，t50 站位错位约 30–45px 落入死区；BF-R1-03 连段窗口失配放大现象）经独立复算成立，t52 的修复（Y 容差同源扩展 + 连段窗口联动）经行为测试与独立探针证实。剩余均为 **low 级观察/建议**（见 §5），不阻塞交付。

| 项 | 结论 | 独立证据摘要 |
|---|---|---|
| BF-R1-01 | 关闭 | `monsterAttackBoxHalfDepth` = 25（goblin halfH 5 / 玩家 5 / 容差 28）；独立探针 dy=0..28 发起且新盒全重叠、旧 halfDepth=5 在 dy=10..28 全部落空（死区复现）、dy≥29 不发起；行为测试 T52-MOB-TOLERANCE/T52-MOB-HIT 通过 |
| BF-R1-02 | 关闭 | `remainMs -= scaledStepMs(dtMs, actionScale)`；独立探针 850→353ms、1700→176ms；T52-JUMP-TIMING 行为测试通过（存活≈353/176ms） |
| BF-R1-03 | 关闭 | `comboResetMs = resolveComboWindowMs(durationMs)`=墙钟+250（850：706→956、765→1015、647→897）；T52-COMBO-WINDOW 真实循环：attack1 自然结束（43 tick≈717ms）后按 X→attack2→attack3 |
| X 普攻 Y 容差 | 关闭（含 1 条 low 风险观察） | `meleeAttackYHalfDepth` → yHalf=39 → 命中带 \|dy\|≤43（旧 fallback ≤20 / attack3 ≤17）；T52-X-YTOL（0/20/21/30/40/42/43 命中，44/50 不中）；T52-X-HIT 真实 stepDungeon 命中/HP 降/totalHitsDealt/击杀上行（条件断言，见 §5-O5） |
| BF-R1-04 | 关闭 | 60 tick 等待 + 预载 `.skl`（quickSkills/allSkillSlots）；T52-CAST-FIRST 通过（spec 第 8 次才就绪仍等到、castMs=857、读条期 phase 冻结）；`main.ts` 已传 allSkillSlots（:3414）且调用 `preloadBasicAttackAtks`（:1410） |
| BF-R1-05 | 关闭 | `readAnis(...).catch(() => {})`；T52-READ-ANIS-REJECT 无 unhandledRejection |
| BF-R1-06 | 关闭 | 有效攻速/施放各输出 1 条 `[t52]` provisional 规则告警；T49-SPEED（有效→1 条）、T49-SKILL（无读条→2 条）断言更新并通过；引擎 `warnOnce('t49:'+w)` 去重 |
| BF-R1-07 | 关闭 | 文档 §7 goblin 带 `attack1.ani` 0x0E → 42/5/66（无 0x0E 22/5/76，倒地 28）；T52-HURT-0x0E 通过（真实 0x0E 帧数据 → damageBoxHurtDimsFromAni = 42/5/66） |
| BF-R1-08 | 关闭 | 新增 `tests/battle/battle-behavior.test.ts` 8 项（真实 `PvfDungeonEngine` 最小桩 + `stepDungeon` 循环）；tests/battle 21/21（battle-feel 13 + battle-behavior 8）通过 |

## 1. 冻结快照与写范围（审查结束时复测未变）

| 文件 | sha256 前 16 | 大小 | mtime |
|---|---|---|---|
| `web-client/src/dungeonEngine.ts` | `689671334558745a` | 247566 | 12:23:30 |
| `web-client/src/main.ts` | `59547dd79ae77a03` | 242562 | 10:34:07（t49 以来未变） |
| `web-client/src/data/battleTiming.ts` | `f18f1da238609c00` | 22555 | 12:21:41 |
| `web-client/src/data-pvf/monsterAi.ts` | `4c1ddf6f2df5e9c0` | 35075 | 10:16:56（t48 未变） |
| `web-client/src/data-pvf/combat.ts` | `ab8e40d9a69cf31a` | 32724 | 10:13:07（未变） |
| `web-client/src/pvfCatalog.ts` | `92790ce6601d1301` | 120692 | 10:13:42（未变） |
| `web-client/src/pvfFormat.ts / a12Client.ts / input.ts / pvfWorker.ts` | `f9b9632c… / d42312ef… / 52022749… / 7580173c…` | — | 02:36:55 / 08:10:03 / 03:36:17 / 05:03:33（均早于 t52） |
| `web-client/tests/battle/battle-feel.test.ts` | `3fd635fb9725785e` | 22130 | 12:24:50 |
| `web-client/tests/battle/battle-behavior.test.ts` | `1071706453123b99` | 27437 | 12:27:53 |
| `web-client/dist/index.html` | `12e8f07db6da0023` | 5057 | 12:29:52（引用 `./assets/index-aVJnKAtI.js`） |
| `web-client/dist/assets/index-aVJnKAtI.js` | `fecb6f8b502f2a66` | 671232 | 12:29:52 |
| `web-client/public/wasm/core.wasm` = `dist/wasm/core.wasm` | `59b75e7271e1ef37` | 5133579 | 07:52:14（未变） |
| `docs/impl/battle-feel.md` | `bf1d1ff7fdc87b00` | 39806 | 12:30:41 |
| `docs/impl/line-a-physics.md` | `56aca2e286d2f358` | 62033 | 12:29:40 |
| `docs/verify/line-a/t52-battle-feel-fix.md` | `b5fe9963f823d981` | 4476 | 12:30:41 |

- 与 captain 12:31 清单一致；审查期间（12:31–12:5x）上述哈希未再变。
- **t52 改动时间线（11:50 之后）**：battleTiming 12:21:41、dungeonEngine 12:23:30、battle-feel.test 12:24:50、battle-behavior.test 12:27:53、line-a-physics 12:29:40、dist 12:29:52、t52 验证文档/battle-feel.md 12:30:41、artifacts 12:30:28–32（run-acceptance 自动重写）。全部落在 t52 声明写范围内（`src/dungeonEngine.ts`、`src/data/battleTiming.ts`、`tests/battle/**`、`dist/**`、`docs/impl/battle-feel.md`、`docs/impl/line-a-physics.md`、`docs/verify/line-a/**`）。
- **outOfScope 未触碰**：`src/data-pvf/**`（10:13–10:16）、`pvfCatalog.ts`（10:13:42）、`pvfFormat.ts`、`a12Client.ts`、`input.ts`、`tests/acceptance/**`（10:21:06）、`scripts/acceptance/*.mjs`（10:06–11:14，另 `combat-experience-status.mjs` 12:34:28 / `render-matrix.mjs` 12:38:24 为 t43 并行，非 t52）、`docs/test/acceptance-matrix.md`（12:38:31，t43）、`src/main/java`、`game-files/ch12`。Go/wasm 未改（59b75e72，test:wasm 5/1140/0）。
- 并行：`combat-experience-status.mjs` 12:34:28 / `acceptance-matrix.md` 12:38:31 为 t43 刷新（其内容引用 t52 行为测试，与最终字节一致）；`analysis/e2e-final2/**`（t54，12:40–12:46 仍在写）未纳入本轮审查（见 §6 边界）。

## 2. 逐项复验（独立读码 + 实测）

### 2.1 BF-R1-01（high）怪物发起容差 ↔ 攻击盒 Y 半深同源 — 已修，验证通过

- `battleTiming.ts:364-378`：`monsterAttackBoxHalfDepth({mobHalfH, playerHalfH, verticalTolerancePx})` = `max(ceil(mobHalfH), tol + 2 - playerHalfH, 1)`。
- `dungeonEngine.ts:4493-4508`：`attackYTol = PROVISIONAL_FALLBACKS['ext:monster.attack.verticalTolerancePx']?.value ?? 28`；`playerHalfH = resolvePlayerHurtDims(versionProfile, this.pChrDims).halfH`；`atkHalfDepth = monsterAttackBoxHalfDepth(...)`；`mobAttackBoxAt(..., halfDepth: atkHalfDepth)`；`boxesOverlap(mobAtkBox, this.playerHurtBox())`（未改锚点）；告警 `t52:mob-atk-y`。单侧朝向/reach 链未改（`:4500-4506`）。
- **同源性核实**：`decideMonsterAction` 的 `need(key)` = `resolveCoef(key, undefined, ...)`，`coef=undefined` → 读 `PROVISIONAL_FALLBACKS[key].value`（combat.ts:137-139）；`ch12.profile.json` 的 `monster` 段无 `attack`（只有 moveSpeed/attackSpeed/rhythm/damage/hitRecovery/reachPx）→ 两侧都只读回退表 28，当前同值同源。独立探针：给 profile 临时注入 `monster.attack.verticalTolerancePx=40` 后 `decide` 仍按 28（因 `need` 传 undefined），引擎 halfDepth 仍 25 → 无分叉（详见 §5-O3 的后续注意）。
- 独立探针（真实 goblin `.mob` 40/10 + 真实 `animation_goblin2/attack1.ani` 0x0E → mob halfH 5；真实 gunner `.chr` 40/10 → player halfH 5）：`halfDepth=25`（旧 =5）；`dy=0..28`：decide=`attack` 且新盒 `boxesOverlap=true`（0 失败项）；`dy=10..28`：旧盒（halfDepth=5）`overlap=false`（死区逐点复现）；`dy=29..32`：`action=move`。**「容差内必重叠、容差外不发起」成立**。
- 行为测试：`T52-MOB-TOLERANCE`（dy 0..28 发起且重叠、旧值 dy≥10 不重叠、dy=29 不发起）、`T52-MOB-HIT`（引擎真实 loop：goblin 在 |dy|=20 发起→玩家 HP 降、`pHitstunMs>0`、`pMotion='damage1'`、`pHurtFeedback.source='monster'`、硬直期间 X 不触发普攻）均通过。
- 过宽评估：新攻击盒 Y 半深 25 vs 旧版 t49 前固定 y±34（h=68）→ 更窄（不是过宽）；有效命中带 |dy|<30（严格）覆盖发起容差 28（含取整 +1）。通过。

### 2.2 BF-R1-02（medium）`jumpAttack.remainMs` 缩放时钟 — 已修

- `dungeonEngine.ts:1636`：`this.jumpAttack.remainMs -= scaledStepMs(dtMs, this.jumpAttack.actionScale)`（与 `pMotionMs += scaledStepMs(...)` 同源）；初值仍 `jumpTiming.baseMs`（:1958/:2000/:2016）。
- 独立探针：`resolveBasicAttackTiming` jumpattack@850 baseMs 300 / durationMs 353 / scale 0.85；@1000 300/300/1；@1700 300/176/1.7。
- 行为测试 `T52-JUMP-TIMING`：850 → 存活约 353ms（22 tick）、1700 → 约 176ms（11 tick），±2.5 tick 内通过；`pz` 固定空中防落地清空。通过（文档 §3.1 的 353→约 366ms 即 22 tick 的观测值，口径一致）。

### 2.3 BF-R1-03（medium）`comboResetMs` 与缩放后动作时长联动 — 已修

- `dungeonEngine.ts:2053-2059`：`this.comboResetMs = resolveComboWindowMs(comboTiming.durationMs)`（`durationMs + COMBO_RESET_GRACE_MS(250)`，`battleTiming.ts:381-392`），告警 `t52:combo-window`（warnOnce 一次）。递减/清零逻辑不变（`:1469-1471`）。
- 独立探针（850 攻速）：attack1 600→wall 706、window 956；attack2 650→765 / 1015；attack3 550→647 / 897（旧固定 700 下 attack1/2 均过期）。
- 行为测试 `T52-COMBO-WINDOW`：按 X→attack1（maxHoldMs 600、scale 0.85、comboResetMs≥706+1）；自然结束 43 tick≈717ms（±2 tick）后 `comboStep` 仍为 1、按 X→`attack2`（maxHoldMs 650）；再结束按 X→`attack3`（550）。通过。旧实现此时 comboStep 已归 0 → 又 attack1；修复成立。

### 2.4 X 普攻未命中（t50）根因与修复 — 根因复算成立，修复通过，附 2 条 low 风险观察

- **根因独立复算**：t49 帧级攻击盒 Y 半深来自 `.ani` 帧框（attack1 fallback `h=32`→16、attack3 帧 `h=26`→13、jumpattack `h=26`→13），t48 数据 hurtbox（goblin 40/10 + 0x0E）halfH=5 → 旧命中带 |dy| ≤ 20（fallback）/≤17（attack3/jump）；旧版（t49 前，HEAD `applyHitboxDamage` 1480 行）地面普攻是 2D 矩形 `py±42`，旧 `mobHurtBox` halfH=16 → 有效带 |dy|<58（≤57）。t50 目测角色与哥布林纵深错位 30–45px → 正落在 t49 后的 18–21 死区，X 普攻必空（Z 技能矩形/子弹 Y 更宽故能中）。t50 证据（`analysis/e2e-final/README.md` §3.3/§3.5：X 连拍/6 连按/80 帧 screencast 无伤害数字/无 1:42 增加）与复算一致。
- **t52 修复**：`battleTiming.ts:397-417` `PLAYER_MELEE_VERTICAL_TOLERANCE_PX=42`、`meleeAttackYHalfDepth({boxHalfH, targetHalfH})` = `max(boxHalfH, tol+2-targetHalfH, 1)`；`dungeonEngine.ts:4160-4170` 每怪 `mobDim=mobHurtDimsOf(mob)`、`yHalf=meleeAttackYHalfDepth({boxHalfH: round(atkBox.h/2), targetHalfH: mobDim.halfH})`、中心不变 `cy=atkBox.y+atkBox.h/2`、`atkBoxY={...atkBox, y: cy-yHalf, h: yHalf*2}` → `boxesOverlap(atkBoxY, mobBox)`；X/Z、单侧朝向、`boxToWorld` 未改。
- 独立探针：attack1 fallback / attack3 帧2·3 / jumpattack 帧2 → yHalf=39、新带 |dy|≤43（旧 fallback ≤20、attack3/jump ≤17）；42 为旧版地面近战攻击盒 Y 半幅（web 现状，非 A12 实证，文档 §4/§9 已登记 provisional）。
- 行为测试：`T52-X-YTOL`（0/20/21/30/40/42/43 命中、44/50 不命中）；`T52-X-HIT`（真实 stepDungeon：站位 mob.x-30 同 y、剑士 attack1、按 X 后 `hp` 降、`firstHitTick≥0`、`totalHitsDealt≥1`、`died||hp<hp0`、`died→sendDieMonster`）通过。
- **low 观察（非阻断）**：见 §5-O1（新带 ≤43 略窄于旧版有效带 ≤57；t50 目测 44–45 的错位仍不命中 → 建议 t54 实测）、O2（可破坏物判定未同步扩展 Y）、O5（T52-X-HIT 断言强度）。

### 2.5 BF-R1-04（low）读条首击等待与 `.skl` 预载 — 已修

- `dungeonEngine.ts:2941-2953`：`timingWaitTicks <= 60`（≈1s，冻结 phase/pMotion 时钟），等待期间主动 `loadSkillCombatSpec(...).catch(()=>{})`；超时告警 `t52:skill-spec-missing:<id>`（沿用 t52 告警键）；`timingWaitTicks` 已在 `ActiveSkillAction` 接口声明（:483）。
- `dungeonEngine.ts:2207-2220`：`preloadBasicAttackAtks` 追加 `quickSkills` + `allSkillSlots` 的 `.skl` 预载（try/catch 各自吞错）；`main.ts:3414` 已传 `allSkillSlots`，`:1410` 在 `onDungeonRoom` 后 `void this.dungeon.preloadBasicAttackAtks(pctx)`（main.ts 未改，接线既有）。
- 行为测试 `T52-CAST-FIRST`：spec 第 8 次调用后才就绪，仍等到（waited≥8），`actionScale=0.7`、`castRemainMs≈857-dt`、读条期 `phaseMs` 不推进 → 通过。
- 观察：若某技能 `.skl` 永久缺失/加载失败（`peekSkillCombatSpec` 返回 null），该技能每次施放都会冻结最多 60 tick（1s）才按无读条继续（`loadSkillCombatSpec` 的 null 结果被 promise 缓存，不写 ready）；概率低（技能在 skill.lst 中存在即可读），见 §5-O4。

### 2.6 BF-R1-05/06/07/08 — 均已修

- **R1-05**：`dungeonEngine.ts:4634-4642` `void this.res.readAnis([aniPath]).catch(() => {})`；`T52-READ-ANIS-REJECT`（readAnis reject → 无 unhandledRejection，`aniAttackReachPx: undefined`）通过。
- **R1-06**：`battleTiming.ts:49-58` 有效 attr 也 `warnings.push('[t52] 玩家 … = N‰ → scale=…（÷scale 为 provisional…）')`；缺失/非法仍走原告警。测试 `T49-SPEED`（950→1 条、800 cast→1 条、非法→1 条）、`T49-SKILL`（无读条→2 条 attack+cast）已更新并通过；引擎 `warnOnce('t49:'+w)` 去重（同文案同 attr → 一次）。文档 §2.2/§9 已同步。
- **R1-07**：`battle-feel.md` §7 现写「goblin 无 0x0E 时 22/5/76；运行时带 `animation_goblin2/attack1.ani` 0x0E → 42/5/66；倒地 28」；`T52-HURT-0x0E`（真实 5 帧 0x0E 数据 → `damageBoxHurtDimsFromAni` 42/5/66 → `resolveMobHurtDims` 带 aniDamageBoxes 42/5/66、source=ani.damageBoxes、down=28）通过；与 t51 独立探针一致。
- **R1-08**：`tests/battle/battle-behavior.test.ts` 8 项（`T52-X-HIT`/`T52-X-YTOL`/`T52-COMBO-WINDOW`/`T52-JUMP-TIMING`/`T52-MOB-TOLERANCE`/`T52-MOB-HIT`/`T52-CAST-FIRST`/`T52-READ-ANIS-REJECT`）：`makeHarness()` 实例化真实 `PvfDungeonEngine`（`{}` 桩渲染/音频，真实类），`onDungeonInfo`/`onDungeonRoom` 进房，循环调用真实 `stepDungeon(DT, snap, pctx)`；`T49-SRC-ENGINE` 保留为补充锚点。全部通过（见 §3）。

### 2.7 `meleeAttackYHalfDepth=42` 的来源/一致性/过宽评估（任务 ③）

- **来源**：旧版地面近战 `applyHitboxDamage` 的 Y 档位（HEAD `dungeonEngine.ts:1480` 地面连段 `py-42..py+42`；冲刺 ±34、跳跃 ±38），取其中最大的**攻击盒半幅 42** 作为 Y 容差（web 现状，非 A12 实证）。文档 §4/§9/§12 已如实登记 provisional（§9 注明「运行时无单独告警键，随 §4 登记」）。
- **与旧版实际有效带的口径差异**：旧版 2D 矩形 `py±42` 与旧 `mobHurtBox` halfH=16 相交 → 旧**有效**命中带 |dy|<58（≤57）；t52 把 42 当「保证内总容差」（`42+2-targetHalfH`）→ 新有效带 |dy|≤43（含取整余量）。即 t52 **没有恢复到旧版完整 58 带宽**，比旧版窄 14px，但比 t49 的 18–21 宽，覆盖了 t50 目测错位 30–43；44–45 仍不命中（见 §5-O1，建议 t54 实测确认）。**不构成过宽**（比旧版窄，也不超过 42 容差声明）。
- **是否与怪物攻击 Y 容差逻辑一致**：形式同源（「发起/保证容差 + 2 − 目标 halfH」），数值不同（玩家 42 vs 怪物 28）——各有旧版/web 回退来源（旧玩家 42、旧怪物 28/34），方向一致（玩家容差略宽于怪物，与旧版比例相同）。**结论：一致，可接受（provisional）**。
- **low 观察**：可破坏物判定（`damageBreakablesInBox`，`:4156`）仍用未扩展的 `atkBox.y..atkBox.y+atkBox.h`（±16/±13），与怪物 Y 容差不同源；`PLAYER_MELEE_VERTICAL_TOLERANCE_PX` 的 import 在引擎中仅注释引用（未走进运行时逻辑——行为由 `meleeAttackYHalfDepth` 默认值生效）。见 §5-O2/O1。

## 3. 独立命令与结果（全部实测，cwd=`web-client`）

| 命令 | 结果 |
|---|---|
| `npx tsc --noEmit` | exit 0（3.39s） |
| `npx vite build --outDir %TEMP%\t53-build-7861c102 --emptyOutDir`（等价 build，未写 tracked dist） | exit 0（52 modules，vite 6.4.6，1.36s）；与 tracked dist 行尾归一后 **6/6 IDENTICAL**（`index-aVJnKAtI.js` 671232、`index-CoKsg9pB.css` 5040、`pvfWorker-MReVFexR.js` 87347、`index.html`、`wasm/core.wasm` 5132890、`wasm_exec.js` 16992） |
| `npm run test:wasm` | exit 0：PASS 01/02/03/04/line-a/05，**5 files / 1140 frames / 0 diff** |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts` | **21/21**（battle-feel 13 + battle-behavior 8） |
| 同 hook `tests/physics/{physics,wasm-crosscheck}.test.ts` | **33/33** |
| `node --test tests/baseline/{golden-fixtures,wasm-golden,dist-consistency}.test.mjs` | **14/14** |
| `node --experimental-transform-types --test tests/data-pvf/*.test.ts` | **89/89** |
| `tests-integration` / `tests-protocol` / `tests-protocol-ui` / `tests/acceptance` | **11/11** / **61/61** / **32/32** / **41/41** |
| `node scripts/acceptance/run-acceptance.mjs --json %TEMP%\t53-acceptance.json` | exit 0：**ACCEPTANCE PASSED: suites 15/15, tests 281/281, failed=0, skipped=0**（JSON：suiteCount=15 passedSuites=15 totalTests=281 totalPass=281 totalFail=0 totalSkipped=0） |
| 独立探针 `%TEMP%\t53-probe.mjs`（产品纯函数 + 真实 `.mob/.chr/.ani` 数据） | 见 §2 各数值；关键：monsterAttackBoxHalfDepth=25；dy≤28 新盒全重叠、旧盒死区 10..28；dy≥29 move；yHalf=39→新命中带 ≤43（旧 ≤20/≤17）；jumpattack 850→353ms、1700→176ms；combo 窗口 956/1015/897 |

未跑：Go 重编（未改 Go/wasm，`core.wasm` 59b75e72 未变 + test:wasm 5/1140/0 已证）；浏览器内端到端（t54 并行，`analysis/e2e-final2/**` 仍在写，未作为本轮证据；t50 的 `analysis/e2e-final/**` 已核其结论）；未启停服务端。

## 4. CE-01..10 与 R2-A10 核对（`scripts/acceptance/artifacts/combat-experience-status.json`，12:37 由我复跑 run-acceptance 重写；`docs/test/acceptance-matrix.md` 12:38:31 t43 刷新）

- 总体：`verdict=partial`，**7/10 passed**；CE-01、CE-02、CE-05、CE-06、CE-08、CE-09、CE-10 passed；**CE-03 partial**（技能命中仍矩形 15 处 `applyHitboxDamage`；attack1/2 无 0x0F 走 profile fallback；枪手 jumpattack 子弹旧参数）、**CE-04 partial**（windup/total base 仍 220/520 回退；`.atk [hit info]` 语义未确认）、**CE-07 blocked**（`.ai` 状态机/thinkTerm/destination 未消费，仅直线追 yScale 0.65）。与 matrix §3/§5.3 一致；CE-07 未标 passed。✓
- **CE-01**：已由 t52 行为测试真实覆盖（T52-X-HIT/T52-X-YTOL/T52-JUMP-TIMING/T52-COMBO-WINDOW/T52-CAST-FIRST 均为 `stepDungeon` 真实循环），previously 纯函数+锚点不足的问题关闭 → passed 合理。**CE-02**：行为测试 T52-COMBO-WINDOW（attack1/2/3 maxHoldMs 600/650/550 + 墙钟 717ms + 攻速缩放）与 T52-JUMP-TIMING（jumpattack 存活 353/176ms）覆盖基时长与攻速缩放；枪手哨兵帧排除仍为纯函数 T49-ANI-DURATION（未新增枪手行为测试）——可接受，建议 t43 备注「枪手为纯函数覆盖」。**CE-03/04 partial、CE-07 blocked 与实现一致**。
- **R2-A10 = blocked**（`landed=false`；golden 未检出浮空怪/0x0E/width>44 场景；BOX-03 仍 partial）；matrix §5.2 已如实登记，t49/t52 的 hurtbox 数据化与 0x0E 单测不改变该缺口。✓
- 与最终字节一致：CE 状态读取的 dist `index-aVJnKAtI.js` / 源码哈希（dungeonEngine 68967133、battleTiming f18f1da2、battle-feel.test 3fd635fb、battle-behavior 10717064）与 §1 快照一致；CE evidence suites：battle 21/21（battle-behavior + battle-feel）、integration 11/11、data 12/12。

## 5. 观察项（low，非阻断，不要求 reopen t52；供后续任务/校准参考）

- **O1：`meleeAttackYHalfDepth` 的新命中带 ≤43 比旧版实际有效带 ≤57 窄 14px；新常量 42/250 未入 profile/回退表**。`PLAYER_MELEE_VERTICAL_TOLERANCE_PX=42` 与 `COMBO_RESET_GRACE_MS=250` 硬编码在 `battleTiming.ts`（文档 §9 登记 provisional，无运行时告警键；引擎 `dungeonEngine.ts:38` 导入 `PLAYER_MELEE_VERTICAL_TOLERANCE_PX` 仅注释引用）；与 t48/t49「未实证阈值入 PROVISIONAL_FALLBACKS/profile」的惯例相比是回退。若目标是「完全恢复旧版 2D 带宽 58」则 44–57 仍不命中（t50 目测错位 30–45 中 44–45 落空）——需 t54 浏览器实测确认 X 命中；如仍打空建议把容差按旧版几何 `42 + targetHalfH`（或直接攻击盒半幅 42）同源换算，或把 42/250 迁入 profile 并出告警。**不构成过宽**（新带窄于旧版）。
- **O2：可破坏物判定未同步 Y 扩展**。`stepMeleeFrameHitFor` 的 `damageBreakablesInBox(atkBox.x, atkBox.x+atkBox.w, atkBox.y, atkBox.y+atkBox.h, pctx)`（`:4156`）仍用原始帧框 Y（±16/±13），而怪物判定用 `atkBoxY`（±39）；对桶/草等可破坏物在 2.5D 错位 22–42px 仍可能打空，与怪物判定不一致。建议后续同步 `damageBreakablesInBox` 的 Y（或注明仅怪物同源）。
- **O3：怪物攻击盒 Y 半深从回退表直读，`decide` 用 `need()` 不读 profile**。当前两侧都取 `PROVISIONAL_FALLBACKS['ext:monster.attack.verticalTolerancePx'].value=28` → 同源（独立探针：临时给 profile 注入 `monster.attack.verticalTolerancePx=40` 后 decide 仍按 28，引擎 halfDepth 仍 25，无分叉）。若未来 profie 增加该系数并让 `decide` 的 `need` 消费 profile，需把 `dungeonEngine.ts:4493` 改为读取同一来源（`resolveCoef` 或 decision 输出容差），否则分叉。当前不是缺陷。
- **O4：BF-R1-04 的 60 tick 等待在「.skl 永久缺失/加载失败」时会每次施放冻结 ~1s**：`loadSkillCombatSpec` 的 null 结果只缓存 promise、不写 `skillCombatReady`，故 `peekSkillCombatSpec` 每次返回 null → 每 tick 等满 60 tick 再按无读条。技能正常在 `skill.lst` 中且预载后不触发；建议后续对「不存在/失败」做负标记（直接按无读条并告警一次），避免 1s 卡顿；另 `peekSkillCombatSpec` 的 `void loadSkillCombatSpec(...)` 无 catch（既有代码，worker 失败时可能 unhandled rejection 风险）。
- **O5：`T52-X-HIT` 断言强度与自述不完全一致**：测试只断言 `firstHitTick >= 0`（未断言命中在帧 2 ≈ 7–8 tick/117–134ms）、`died || mob.hp < hp0` 恒真、`if (died) assert sendDieMonster` 为条件断言、未断言 `comboCount`；`T52-X-YTOL` 才覆盖命中带。自述/任务描述中的「帧 2 命中、comboCount 增」来自探针/说明而非该测试断言。建议后续补 `firstHitTick` 区间断言与击杀/1:42 的必达断言（当前 `died` 若未触发则不校验 sendDieMonster）。
- **O6（口味）**：`battle-behavior.test.ts:121` `const gunnerChr = parseMobScript(FIX('goblin.mob.txt'), …)` 占位变量未用（`void gunnerChr`）；不影响测试有效性。

## 6. 未复跑范围/边界

- 未跑浏览器内端到端（t54 browser-qa 在跑，`analysis/e2e-final2/**` 12:40–12:46 仍在更新；本报告未采信其为证据）；t50 的 `analysis/e2e-final/**` 结论已核对（技能命中、重访不卡死、monitor 0 错误；X 普攻未命中为 t49 版本现象）。
- 未重编 Go/wasm（未改 Go）；服务端未启停（只读访问既有 dist/日志/analysis）。
- 我复跑 `run-acceptance` 重写了 `scripts/acceptance/artifacts/*.json`（约 12:37，覆盖 t52 12:30 的同名自动产物）；t43 随后 12:38 刷新 matrix/CE 脚本；非源码/测试改动。
- 旧版对照值（HEAD 2D 矩形 `py±42`、旧 `mobHurtBox` halfH 16）来自 t51 基线记录与产品 profile 旧字段；t49 前工作区未单独快照，`py±42` 档位由 `git show HEAD:web-client/src/dungeonEngine.ts` 地面连段 `applyHitboxDamage` 调用核对。

## 7. 复现命令

```powershell
cd web-client
npx tsc --noEmit
npx vite build --outDir "$env:TEMP\t53-build-7861c102" --emptyOutDir     # 与 tracked dist 行尾归一后 6/6 IDENTICAL
npm run test:wasm                                                        # 5 files / 1140 frames / 0 diff
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts   # 21/21
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/physics.test.ts tests/physics/wasm-crosscheck.test.ts
node --test tests/baseline/golden-fixtures.test.mjs tests/baseline/wasm-golden.test.mjs tests/baseline/dist-consistency.test.mjs
node --experimental-transform-types --test tests/data-pvf/*.test.ts
node scripts/acceptance/run-acceptance.mjs                               # 15/15 suites, 281/281 tests（会按设计重写 artifacts）
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs "$env:TEMP\t53-probe.mjs"
```

## 8. 给 captain 的处理建议

1. t53 verdict=pass → 可通知 verifier 做 S_B、t43 刷新 CE（CE-01/CE-02 现由行为测试覆盖，CE-03/04 partial、CE-07 blocked、R2-A10 blocked 不变）。
2. 用 t54 新 dist 浏览器复测确认 X 普攻在 2.5D 错位站位能命中（尤其 30–45px 目测；若 44–45 仍打空，建修复任务按 O1 扩到旧版几何或调整容差）。
3. 后续任务（非阻塞）：O2 可破坏物 Y 同步；O1 把 42/250 迁入 profile/回退表并出告警；O4 `.skl` 缺失负缓存；O5 补 T52-X-HIT 帧时点与击杀断言。