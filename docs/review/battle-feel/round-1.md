# 战斗体验修复独立审查 · 第 1 轮（t48 数据侧 + t49 引擎侧）

- 任务：`t51`（review）；被审任务：`t48`（数据侧，web-engineer-2，completed）、`t49`（引擎侧，web-engineer-1，completed）。
- 审查者：`reviewer`；attempt `d6bd4c59-8941-424c-a873-67ca8c91a894`；审查时间 2027-01-01 11:0x–11:5x（Asia/Shanghai）。
- 工作区 `F:\Project\IdeaProject\dnf-60-server`，HEAD `c25029d` + 未提交并行线改动；审查期间最终字节未再变动（见 §1）。
- 依据：用户实机反馈（打怪判定、怪物位置、怪物移动、玩家攻速、攻击范围判定）、`docs/impl/battle-feel.md`（t49）、`docs/impl/line-b-data-ai.md` §11（t48）、`docs/test/acceptance-matrix.md`（t43，§3/§5.2/§5.3）、`docs/impl/line-a-physics.md`（t49 追加 §14）、`docs/review/line-a/round-3.md`（t47 pass 基线）。
- 写范围：只写 `docs/review/battle-feel/round-1.md`（本文件）。未改产品源码/测试/dist/Go；只读探针与临时构建写在 `%TEMP%`（`t51-probe.mjs`、`t51-build-d06bfea7/`、`t51-acceptance.json`、`t51-head-engine.ts`）。**说明**：我按要求运行 `node scripts/acceptance/run-acceptance.mjs` 时，该脚本按设计重写了 `web-client/scripts/acceptance/artifacts/{d1-status,d1-test-output,room02-status,room02-integration-output,combat-experience-status,combat-experience-test-output}.json`（11:10:06–07）；随后 t43 又重跑了 `combat-experience-*`（11:12:07）。这些是验收脚本的自动产物，不是源码/测试改动。

## 0. 结论（verdict）

**`needs_revision`（status=`failed`）**。

t48/t49 的主体修复真实落地且范围基本干净，verify 与全部测试通过；但独立复核发现 **3 条必须修复的回归**（1 high + 2 medium），均是 t49 把动作时长/受击盒改成数据驱动后未同步的联动口径，直接影响用户实机反馈的「怪物攻击范围」「玩家攻速/连段手感」，且现有 `tests/battle` 只做纯函数与源码字符串断言、未覆盖这些行为：

| id | severity | 一句话 | 位置 |
|---|---|---|---|
| BF-R1-01 | **high** | 怪物「发起攻击」的 Y 容差 28px 与命中盒 Y 半深（depth/2=5）+ 玩家 hurtbox 半深 5 不一致 → \|dy\|∈[10,28] 必然发起攻击却永远打不中（goblin 实测）。旧版命中判定 \|dy\|≤34 无此死区 → t49 新引入回归 | `web-client/src/data-pvf/monsterAi.ts:401` + `web-client/src/dungeonEngine.ts:4437-4452` |
| BF-R1-02 | **medium** | 跳跃普攻 `jumpAttack.remainMs` 用 `baseMs` 按**墙钟** `dtMs` 递减，而动作时钟 `pMotionMs` 按 `actionScale` 缩放 → 攻速 850 时 300ms 实际就清空（动作应 353ms，末帧窗口被截断）；高攻速时动作反被拖长到 300ms | `web-client/src/dungeonEngine.ts:1630`、`:1994`/`:1952`/`:2010` |
| BF-R1-03 | **medium** | `comboResetMs=700` 仍是固定墙钟：剑士默认攻速 850 下 attack1 墙钟 706ms、attack2 765ms > 700ms → 动作自然结束时 comboStep 已归 0，连段 2/3 无法通过自然节奏打出（旧动作 240ms 无此问题） | `web-client/src/dungeonEngine.ts:2028`、`:1464-1467` |
| BF-R1-04 | low | 读条技能首击只等 2 tick（33ms）就按「无读条」处理；`.skl` 需 worker 往返读取，首击丢读条概率高（后续命中缓存才生效）→ 施放速度首击基本无感 | `web-client/src/dungeonEngine.ts:2913-2918` |
| BF-R1-05 | low | `monsterReachInput` 的 `void this.res.readAnis([aniPath])` 无 catch → worker 失败时未处理 Promise rejection | `web-client/src/dungeonEngine.ts:4582` |
| BF-R1-06 | low | 「攻速 ÷scale 消费」provisional 告警实际不输出（有效属性时 `resolvePlayerSpeedScale` warnings=[]），与 `battle-feel.md` §2.2/§9「首次消费 warnOnce 输出」不一致 | `web-client/src/data/battleTiming.ts:49-59` |
| BF-R1-07 | low | `battle-feel.md` §7 写 goblin 运行时 hurtbox 为 22/5/76，但 `mobHurtBox` 会消费已缓存 `Attack1.ani` 的 0x0E → 实测 42/5/66；单测只覆盖了无 0x0E 分支 | `docs/impl/battle-feel.md:111`、`web-client/tests/battle/battle-feel.test.ts:235-243` |
| BF-R1-08 | low | 引擎侧接线只有 `T49-SRC-ENGINE` 源码 `includes` 断言，缺少行为/时序级测试，BF-R1-01..03 因此漏检 | `web-client/tests/battle/battle-feel.test.ts:272-324` |

其余验收项（字节快照、写范围、攻速单位口径、`.ani` 基时长与哨兵帧、帧级 0x0F 判定路径、怪物攻击盒单侧朝向、`[fixed]`/`spawnIndex`/出生点、受击反馈、`.chr`/`.mob` hurtbox 数据化、CE 状态与 R2-A10 登记、verify 与测试）经独立复核**通过或如实登记为 provisional/未覆盖**，无可判缺陷（细节见 §2–§4）。

## 1. 冻结快照（与 captain 清单一致，审查结束时复测未变）

| 文件 | sha256 前 16 | 大小 | mtime |
|---|---|---|---|
| `web-client/src/dungeonEngine.ts` | `e4f14f45c88d441b` | 242605 | 11:03:26 |
| `web-client/src/main.ts` | `59547dd79ae77a03` | 242562 | 10:34:07 |
| `web-client/src/data/battleTiming.ts` | `d29a65b257af73ee` | 16969 | 10:47:59 |
| `web-client/src/data-pvf/monsterAi.ts` | `4c1ddf6f2df5e9c0` | 35075 | 10:16:56 |
| `web-client/src/data-pvf/combat.ts` | `ab8e40d9a69cf31a` | 32724 | 10:13:07 |
| `web-client/src/data-pvf/mapParser.ts` | `7aaae97508cb7aaf` | 5593 | 10:13:07 |
| `web-client/src/pvfCatalog.ts` | `92790ce6601d1301` | 120692 | 10:13:42 |
| `web-client/dist/assets/index-CfHpdnGQ.js` | `c52b4b476d79094b` | 669085 | 11:03:47 |
| `web-client/public/wasm/core.wasm` = `dist/wasm/core.wasm` | `59b75e7271e1ef37` | 5133579 | 07:52:14 |

### 1.1 写范围与并行改动（按 mtime + 内容核对）

- **t49 声明文件**均落在 10:34–11:05：main.ts 10:34:07、battleTiming.ts 10:47:59、dungeonEngine.ts 11:03:26、`tests/battle/battle-feel.test.ts` 11:03:31、dist 11:03:47、`line-a-physics.md` 11:04:06、`battle-feel.md` 11:05:05。与自述一致，无额外文件。
- **t48 文件** 10:13–10:19：data-pvf/combat.ts、mapParser.ts、index.ts、pvfCatalog.ts、aniParser.ts、monsterAi.ts、tests/data-pvf/**、docs/impl/line-b-data-ai.md —— 属 t48 合同内。
- **t49 outOfScope 未触碰**：`src/data-pvf/**`、`pvfCatalog.ts`、`pvfFormat.ts`（02:36:55）、`a12Client.ts`（08:10:03）、`input.ts`（03:36:17）、`tests/acceptance/**`（10:21:06 属 t43）、`tests/physics/**`、`scripts/acceptance/**`（10:06–10:23 属 t43；11:12–11:19 为 t43 并行）、`src/main/java/**`、`game-files/ch12/**`。Go/wasm 未改：`core.wasm` 59b75e72 与 t46 相同（07:52:14），`test:wasm` 5/1140/0 佐证。
- **并行线**：`scripts/acceptance/{combat-experience-status,acceptance-map,wiring-audit,render-matrix}.mjs` 11:12:02–11:19:24 属 t43（test-engineer）；`docs/test/acceptance-matrix.md` 10:23:09（t43）；`docs/verify/integration-final/**` 10:01–10:03 属集成线；`client-patch-ch12/manifest.json` 等 `M` 为更早既有。均非 t49 越界。
- 未发现 t48/t49 在 data-pvf 内做合同外改动：t48 合同即「数据侧 `.mob`/`.chr`/`.ani`/`.map`/`.atk` 解析与纯函数」；t49 只在引擎/纯函数层消费。

## 2. 逐项验收（独立实测）

### 2.1 玩家攻速/施放（单位口径与接线）— 通过（口径自洽），但时序见 BF-R1-02/03/04

- **单位口径实测自洽**：`.chr [initial value]` 实测 `swordman` attack speed 850.0 / cast speed 700.0，`gunner` 950.0 / 800.0，`fighter` 950.0 / 1000.0；`JobStats.java:129-130/149-150/181-182` 把 `init[14]`/`init[15]` 写入偏移 70/72（×10）；`a12Client.ts:1225-1226` `getInt16(70|72,true)/10` 还原为 850/700 等千分比原值；`permilleBase=1000`（`.mob` 侧 verified，玩家侧为同口径假设 provisional）。`resolvePlayerSpeedScale(950)` → 0.95、850 → 0.85，缺失/非法 → 1000（scale=1）+ 告警，不回退 A12 常数。`battle-feel.md` §2.1 数值与实际一致。
- **main 接线**：`main.ts:318/320` 初值 0；`:982-983` 仅 `>0` 才覆盖（0/非法保持未收到 → boot 回退 1000 并告警）；`:3398-3399` 进 `DungeonPlayerContext`；`dungeonEngine.ts:1472-1475` 每 tick 刷新 `pChrDims`（`catalog.jobs` 的 width/depth 来自 `.chr [width]`，`chrParser.ts:212-215` 两值→width/depth，`pvfCatalog.ts:809-811` 写入）。通过。
- **`stepActiveSkillAction` 时钟**：`step = scaledStepMs(dtMs, act.actionScale ?? 1)`；`phaseMs/pMotionMs/chargeMs/tickAccumMs` 全部用 `step`（grep 全 `+= dtMs`：仅 `jumpAttack.remainMs`、移动段 `pMotionMs`、怪物 `stateMs`、特效/冷却等非动作项），`skillId>0` 首 tick 懒初始化 `resolveSkillActionTiming`；`castingTimeMs` 读 `spec?.castingTimeMs`（`pvfCatalog.ts:3094` 来自 `parseSklScript` 的 `dg?.castingTimeMs ?? parsed.castingTimeMs`；实测 `analysis/pvf/scripts/skl.json` 有 288 个 `.skl` 含 `[casting time]`，如 `aimvitalpoint.skl = 500 500`、`skillsample.skl = 1000 500` → 读条数据源真实存在，不是恒 undefined）。通过（读条首击丢见 BF-R1-04）。
- **旧硬编码**：`performNormalAttack` 地面/冲刺/跳跃均改 `basicAttackTiming`（`.ani` 非哨兵总时长），`maxHoldMs` 不再写死 240/310/320（`T49-SRC-ENGINE` 断言 + 读码确认）。通过。

### 2.2 `.ani` 基时长（真实数据复核）— 通过

用 `analysis/pvf/ani.json` 逐文件累加 delayMs（排除 ≥5000 哨兵）独立核对，与 `battle-feel.md` §3 一致：

| 动作 | 实测非哨兵总时长 | 哨兵 |
|---|---|---|
| 剑士 attack1 / attack2 / attack3 | 600 / 650 / 550 | 0 |
| 剑士 dashattack / jumpattack | 630 / 300 | 0 |
| 枪手 attack1 / attack2 / attack1shootdown | 200 / 500 / 100 | 10000 / 10000 / 20000 |
| 枪手 dashattack / jumpattack | 720 / 100 | 0 |

帧分布（真实）：剑士 jumpattack 6 帧 [100,50,50,40,30,30]，唯一 0x0F 在帧 2（150–200ms）；剑士 attack1/2 全帧无 0x0F（attack3 帧 2/3 有）；剑士 dashattack 帧 2–8 有框；枪手 dashattack 8 帧全有框；枪手 jumpattack 单帧 100ms 无框。与文档 §3.1/§4 描述一致。

### 2.3 判定帧（`stepMeleeFrameHitFor`）— 逻辑通过

- `stepMeleeFrameHit` 地面路径：`animClock = pDashing ? pMotionMs*1.55 : pMotionMs`；普攻时 `pDashing` 为 false；冲刺分支在 `performNormalAttack` 已把 `pDashing=false`；跳跃用 `pMotionMs`（已缩放）。`stepMeleeFrameHitFor` 取 body 层 `anis[stem]` → `sampleFrameBoxes(ani.frames, animClock)` → 当前帧 0x0F → `boxToWorld` → `boxesOverlap(atkBox, mobHurtBox)` → 每目标一次（`melee.hitMobs`）；无框帧：`aniReady` 且帧 2..5 且 stem attack1/2 → profile fallback；`!aniReady` → `fallbackBox`/profile fallback；冲刺/跳跃有框时走帧级（剑士 dashattack 7 框、jumpattack 1 框；枪手 dashattack 8 框），枪手 jumpattack 保留子弹（旧参数，已登记 `t49:jump:gunner-bullet`）。命中参数 `resolveMotionAttackHit`（.atk 就绪优先，否则 `MOTION_ATTACK_FALLBACKS` 回退并告警）。通过（回归风险不在此处，在时钟，见 §2.5/§2.6）。
- 首击异步窗口：`preloadCombatMotions`（`pvfCatalog.ts:2066-2103`）对 `showWeapon` 的 rig 预载 attack2/attack3/dashattack/jumpattack/damage1…（剑士）/枪手列表；`baseStems` 已含 attack1。但它是 `void` 后台异步 → 极早首击仍可能回退旧值（文档 §11 已登记，provisional）。非缺陷。

### 2.4 怪物攻击（reach/朝向/节奏）— 朝向与 reach 链通过；**Y 向纵深回归见 BF-R1-01**

- `decideMonsterAction` 两处调用都传 `reach: this.monsterReachInput(m)`（`:4427`、`:4536`）；`aniAttackReachPx` 来自已缓存 `anis.attack`（loadMonsterDef `readAnis(aniPaths)` 含 attack）；`atkHitInfoValues` 来自 `.mob [attack info]` 首个 `.atk` 的 `[hit info].values`（`ensureMonsterIndex` + `resolveRelativePvfPath` 解析完整路径，出生时 `loadPvfAtk` 预载）。回退链由 t48 `resolveMonsterReach` 实现（`.ani` → `.atk` → profile → 72/180 fallback 并告警；ch12 profile `monster.reachPx.melee/ranged` 为 `unverified/value:null`，故实际落到 fallback；独立探针不传 ani 时得到 `reachPx=72`，传真实 `.ani` 时 goblin=54（帧 3 框 `[23,-10,7,31,20,32]` → max(23,54)=54），与文档一致）。
- `mobAttackBoxAt` 单侧朝向实现与测试一致（面左 `x0-reach`，面右 `x0`，w=reach；y=y-halfH，h=2halfH；z=z，d=height）；旧对称实现已移除。通过。
- 节奏：引擎直接消费 t48 已按 `attackSpeedScale` 缩放的 `decision.attack.windupMs/totalMs/hitPoint` 与 `nextAiCooldownMs`（不再除 scale）。goblin attackSpeed 400 → scale 0.4 → windup 550/total 1300/冷却 3750×jitter（独立测试与探针一致）；botticelli 1000 → 220/520/1500。通过。
- **BF-R1-01（high）**：`decideMonsterAction` 的「发起攻击」条件 `absDy <= verticalTolerancePx(回退表 28)`（`monsterAi.ts:401`），而命中盒 `mobAttackBoxAt(..., halfDepth: mobDims.halfH)`（`dungeonEngine.ts:4449`），`mobDims.halfH = depth/2 = 5`（goblin）；玩家 `playerHurtBox` 半深 = `chr.depth/2 = 5`。两盒 Y 相交需 `|dy| < 10`（严格不等）。独立探针（真实 goblin 尺寸 + 真实 `.ani` 0x0F reach=54、玩家 gunner 40/10）：`dy=0/5/9` → decide=`attack` 且命中；`dy=10/11/15/20/25/28` → decide=`attack` 但 `boxesOverlap=false`（攻击盒 Y [295,305] vs 玩家 hurtbox [305,315] 起）；`dy=29` → `move`。即 10–28px 为「必出招必落空」死区。旧版（HEAD `dungeonEngine.ts:3356`）命中条件为 `pz<28 && distX<=reach && distY<=34`，与发起条件 `|dy|<=28` 同向且命中更宽 → 无此死区。t49 把命中盒纵深改为数据驱动（depth/2）却保留旧的发起容差 28 → 新引入回归，直接命中用户反馈「怪物攻击范围不对」。要求修复为同源（见 §5 BF-R1-01）。

### 2.5 跳跃普攻 `remainMs` — **BF-R1-02（medium）**

- `jumpAttack` 结构 `{ remainMs, actionScale, melee }`；创建时 `remainMs: jumpTiming.baseMs`（剑士 300ms、枪手 100ms，**未缩放**）；每 tick `remainMs -= dtMs`（墙钟）→ 结束/落地清空；而 `pMotionMs += scaledStepMs(dtMs, actionScale)`。以默认剑士攻速 850 计：`resolveBasicAttackTiming` 返回 baseMs=300、durationMs=353、attackScale=0.85；动作需 353ms 实际，但 `jumpAttack` 300ms 即清空（`melee` 帧级判定只在其非空且 `pz>0` 时执行）→ 末帧窗口（270–300 缩放 ms，对应 317.6–352.9ms 实际）完全丢失；高攻速（2000）时 150ms 已到 300 缩放 ms，但 `remainMs` 直到 300ms 实际才清 → 动作拖长 150ms 且 `pMotionMs` 越过总时长停在末帧（无框）。与文档 §3「jumpattack 300ms ÷ attackSpeed scale」不符。

### 2.6 连段窗口 `comboResetMs=700` — **BF-R1-03（medium）**

- `performNormalAttack` 每次设 `this.comboResetMs = 700`（`:2028`）；`stepDungeon` 开头 `comboResetMs -= dtMs`（墙钟，`:1464-1467`）。新动作时长下：剑士 850 → attack1 wall 706ms、attack2 765ms、attack3 647ms；即 attack1/attack2 动作尚未结束 combo 窗口已过期，`comboStep` 被清零 —— 若玩家按自然节奏（动作结束后再按 X），连段回到 attack1，无法达到 attack2/attack3（旧版 240ms 远小于 700 无此问题）。枪手 200/500/100 不受影响；fighter 700 基时长在 950 攻速下 737ms 也超。X 键的取消条件 `phaseMs>=165`（缩放时钟）仍可用于提前连段，但属于高阶操作，且该常量本次未复核。要求窗口与动作时长/攻速联动。

### 2.7 受击反馈 — 通过（provisional 登记完整）

- 怪物命中（`invulnMs<=0 && boxesOverlap(mobAtkBox, playerHurtBox())`）后扣血 + `invulnMs=monsterHitMs(650)` + `pHitstunMs/pHurtVx/pHurtAccel`（`resolvePlayerHurtFeedback`：hitstun = 199ms（`hitStopRaw=60` 的 delay）、初速 400、accel=trunc(1000×400/199)=2010）；`pMotion='damage1'`、`pMotionMs=0`、清空 activeAction/jumpAttack/pDashing/recoilVx/comboStep；致死 `pAlive=false`、清受击态、`sendDieCharacter`。硬直分支（`:1487-1521`）位于 `!pAlive` 之后、其它输入之前：递减硬直、走垂直物理、`moveWithinRoom(pHurtVx*dtSec)` + `integrateKnockbackVx`、结束归 stay；跳过技能/普攻/移动/跳跃/道具，仍执行 `stepMonsters`/`updateCamera`。通过。
- 观察（非缺陷，不要求修）：硬直期间 `pMotionMs` 不推进（动画冻结），但改写前 `damage1.ani` 实测为单帧 delay 10000ms（剑士/枪手/fighter 均如此）→ 帧采样结果无可见差异；`resolvePlayerHurtFeedback` 在 hitstun=0 时返回 `knockbackMs=1`、`knockbackAccel=1`，但引擎 `pHitstunMs=0` 不进硬直分支 → 不会误击退；受击动作固定 `damage1`（`.chr` motion 未区分）已登记 `t49:hurt-anim`。

### 2.8 出生点 / `spawnIndex` / `[fixed]` — 通过

- `pvfSpots` 按 `spawnOf(p, idx)` 行号（`p.spawnIndex` 数值优先，缺省回退数组下标，兼容旧桩）findIndex 匹配 `sp.spawnIndex>>>0`；`usedSpot` 记录行号；兜底匹配用 `spawnOf` 排除已用槽；`mx/my` 直接取 `.map` 原坐标（不 clamp），越出 `walkRects[0]` 只 `warnOnce('t49mobout:…')`；`LiveMonster.fixed = spotDef?.isFixed === true || (spotDef?.tags??[]).includes('fixed')`；`mobParser/mapParser` 的 `isFixed/tags` 来自行尾反引号标记（`mapParser.ts:44-78`）。`[fixed]` 语义按 provisional「不追击、仍面向/攻击」处理（`if (m.fixed)` 丢弃 decision.dx/dy，仍消费 `decision.facingLeft` 与 attack）。通过（CE-06/CE-10 passed 与实现一致）。

### 2.9 hurtbox 数据化 — 通过（文档数值见 BF-R1-07）

- `mobHurtBox` 调 `resolveMobHurtDims(versionProfile, {width: m.def?.parsed?.width ?? m.def?.width, depth: m.def?.depth, floatingHeight: …}, {down, aniDamageBoxes: damageBoxHurtDimsFromAni(getCachedAni(anis.attack))})` → `hurtBoxAt`；`playerHurtBox` 调 `resolvePlayerHurtDims(…, this.pChrDims)` → `hurtBoxAt`；`pChrDims` 每 tick 从 `catalog.jobs` 刷新。goblin（`.mob width 40 depth 10`、`floatingHeight`）无 `.ani` 0x0E 时 22/5/76；带真实 `attack1.ani` 0x0E 时独立探针得 halfW 42/halfH 5/height 66（`aniDamageBoxes` provisional）；枪手 40/10 → 20/5/92；倒地 height 28；缺失回退 22/16/92。`floatingHeight` 只回传（渲染偏移），不参与尺寸。通过（文档 §7 数值与运行时不一致 → BF-R1-07 low）。

### 2.10 数据/版本解耦 — 通过

`.mob`/`.chr`/`.ani`/`.atk`/`.skl`/`.map` 解析全部在 `src/data-pvf/**`（t48 合同内），引擎只消费解析结果；回退值集中在 `PROVISIONAL_FALLBACKS`（`combat.ts`）并 `fallbackUsed/warnings` 登记；本轮 t49 的攻速/施放、受击、攻击盒公式均为显式 provisional（`warnOnce('t49:…')`）且文档 §9 列出 17 项；profile 差异由 `ch12.profile.json`/`ch12.lineA.json` 数据驱动，未见硬编码 A12 常数新增。未改 Go/wasm。对「后续换 PVF 兼容」：数据来源（`.chr`、`.mob`、`.ani`、`.atk`、`.skl`）都经解析器与回退链，未发现 t49 直接读取固定 A12 常量而非数据。

## 3. 独立命令与结果（全部实测，cwd=`web-client`）

| 命令 | 结果 |
|---|---|
| `npx tsc --noEmit` | exit 0（3.74s） |
| `npx vite build --outDir %TEMP%\t51-build-d06bfea7 --emptyOutDir`（等价 build，未写 tracked dist） | exit 0，52 modules，vite 6.4.6；与 tracked dist 行尾归一后 **6/6 IDENTICAL**（index-CfHpdnGQ.js 669085、index-CoKsg9pB.css 5040、pvfWorker-MReVFexR.js 87347、index.html、core.wasm 5132890、wasm_exec.js 16992） |
| `npm run test:wasm` | exit 0：PASS 01/02/03/04/line-a/05，**5 files / 1140 frames / 0 diff** |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts` | **12/12 pass** |
| 同 hook `tests/physics/{physics,wasm-crosscheck}.test.ts` | **33/33** |
| `node --test tests/baseline/{golden-fixtures,wasm-golden,dist-consistency}.test.mjs` | **14/14** |
| `node --experimental-transform-types --test tests/data-pvf/*.test.ts` | **89/89** |
| `tests-integration` / `tests-protocol` / `tests-protocol-ui` / `tests/acceptance` | **11/11** / **61/61** / **32/32** / **41/41** |
| `node scripts/acceptance/run-acceptance.mjs`（`--json` 实际参数见注） | exit 0：**ACCEPTANCE PASSED: suites 15/15, tests 281/281, failed=0, skipped=0**；JSON 实际键 `suiteCount=15, passedSuites=15, totalTests=281, totalPass=281, totalFail=0`（脚本按设计重写 artifacts，见文首说明） |
| 独立探针 `%TEMP%\t51-probe.mjs`（直接调用产品纯函数 + `analysis/pvf/ani.json` 真实数据） | 输出见 §2.1/§2.4/§2.5/§2.6；BF-R1-01/02/03 的量化证据 |

未跑：浏览器内战斗端到端（t50 browser-qa 并行，`analysis/e2e-final/**` 为进行中快照，matrix §5.2 已注明「仅参考」）；Go 重编（未改 Go，`core.wasm` 哈希与 t46 相同，`test:wasm` 5/1140/0 已佐证内核未变）；未启停服务端。

## 4. CE-01..10 与 R2-A10 核对（`scripts/acceptance/artifacts/combat-experience-status.json`，11:12:07 由 t43 重跑）

- 总体：`verdict=partial`，**7/10 passed**；未通过：CE-03 partial（技能命中仍为矩形 15 处 `applyHitboxDamage`；attack1/2 无 0x0F 走 profile fallback；枪手 jumpattack 子弹旧参数）、CE-04 partial（windup/total base 仍 220/520 回退，非 `.ani` 帧时序；`.atk [hit info]` 语义未确认）、**CE-07 blocked**（`.ai` 状态机/thinkTerm/destination 未消费，仅直线追 yScale 0.65）。与 `docs/test/acceptance-matrix.md`（§3/§5.3）一致；CE-07 未标 passed，如实。✓
- **R2-A10 = blocked**（`landed=false`，golden 未检出浮空怪/0x0E/width>44 场景；`BOX-03` 仍 partial；`docs/test/acceptance-matrix.md` §5.2 已登记，t49 的 hurtbox 数据化不改变该缺口）。✓
- 与最终字节一致：CE 状态由 t43 的脚本在 11:12 重跑，读取的源码 mtime/哈希（dungeonEngine e4f14f45、monsterAi 4c1ddf6f、combat ab8e40d9、pvfCatalog 92790ce6、dist index-CfHpdnGQ）与 §1 快照一致。
- **对 CE-01/CE-02 的保留意见**：CE-01（玩家攻速/施放）与 CE-02（普攻动作时长与 `.ani` 一致并按攻速缩放）当前标 passed，但 BF-R1-02（跳跃 remainMs 墙钟未缩放）、BF-R1-03（连段窗口 700ms 固定导致自然连段丢失）、BF-R1-04（读条首击 2 tick 超时）说明这两项在实机时序上并非完全成立 → 修复后建议 t43 复核 CE-01/CE-02 判定口径（纯函数测试通过 ≠ 引擎消费端时序正确）。

## 5. Findings（结构化，必须修复项以 `requiredFix` 为准）

### BF-R1-01（high）怪物「发起攻击」Y 容差 28px 与命中盒/玩家 hurtbox Y 纵深不一致 → 10–28px 必出招必落空

- **file/line**：`web-client/src/data-pvf/monsterAi.ts:401`（`absDy <= need('ext:monster.attack.verticalTolerancePx')`，回退表值 28 在 `combat.ts:60`）；`web-client/src/dungeonEngine.ts:4437-4452`（`mobDims.halfH = depth/2 = 5` 传入 `mobAttackBoxAt`）；对照 `dungeonEngine.ts:4172-4176`（玩家半深 = `chr.depth/2 = 5`）。
- **problem**：t49 把怪物攻击盒 Y 半深从固定 34 改为 `resolveMobHurtDims(...).halfH`（goblin depth 10 → 5），玩家 hurtbox 半深改为 `chr.depth/2 = 5`；但 t48 的「发起攻击」判定仍用固定容差 `verticalTolerancePx = 28`（回退表，t48 未改）。两盒 Y 相交需 `|dy| < 10`（严格不等），而 `decideMonsterAction` 在 `|dy| <= 28` 就 `attack`。独立探针（真实 goblin `.mob`/`.ani` + 真实 gunner `.chr`）：dy=0/5/9 命中，dy=10/11/15/20/25/28 `decideAction=attack` 但 `boxesOverlap=false`，dy=29 `move`。旧版 HEAD `dungeonEngine.ts:3356` 命中条件 `pz<28 && distX<=reach && distY<=34`，无此死区。结果：怪物在玩家上下方 10–28px 频繁出招却永远打不中，玩家看到的正是「怪物攻击范围不对」，属 t49 新引入功能回归。
- **requiredFix**：让「发起容差」与「命中盒纵深」同源：给 `decideMonsterAction` 传入由 `resolveMobHurtDims`/`resolvePlayerHurtDims` 推导的 Y 容差（如 `mobDims.halfH + playerDims.halfH`）或把 `verticalTolerancePx` 降为与盒一致的数据值，并在 `tests/battle` 增加交叉断言（在发起容差内 → `mobAttackBoxAt` 与 `playerHurtBox` 必重叠；容差外 → 不发起攻击），同时登记 `combat.ts:60` 回退表与文档 §5/§9。
- **notes**：不是要求「更宽松/更严格」某一方，而是两处必须一致；若决定保留 28，则攻击盒 Y 半深需 ≥ 28+玩家半深（或在引擎命中判定用 `verticalTolerance` 判定），二者取其一即可消除死区。

### BF-R1-02（medium）跳跃普攻 `jumpAttack.remainMs` 按墙钟递减，与缩放动作时钟不一致

- **file/line**：`web-client/src/dungeonEngine.ts:1630`（`this.jumpAttack.remainMs -= dtMs`）、`:1952`/`:1994`/`:2010`（`remainMs: jumpTiming.baseMs`）、`:1669`/`:1680`（`pMotionMs += scaledStepMs(dtMs, this.jumpAttack.actionScale)`）、`:1689-1691`（`melee` 判定仅在 `jumpAttack` 非空时执行）。
- **problem**：`remainMs` 以 `baseMs`（剑士 300、枪手 100）按未缩放的 `dtMs` 递减，而动作时钟 `pMotionMs` 按 `actionScale` 缩放；`jumpTiming.durationMs`（已缩放，如 353ms @850）从未被该状态使用。攻速 850 时动作应 353ms 实际，但 `jumpAttack` 在 300ms 实际就被清空 → 帧 5 窗口（270–300 缩放 ms = 317.6–352.9ms 实际）与末段判定丢失；攻速 2000 时 150ms 缩放时钟到 300 但 `remainMs` 仍到 300ms 实际才清 → 动作拖长 150ms 且 `pMotionMs` 越过总时长停在末帧。与文档 §3（jumpattack 300ms ÷ attackSpeed scale）不符。属于用户反馈「玩家攻速」下的动作时长不一致。
- **requiredFix**：`remainMs` 改为按缩放时钟推进（如 `this.jumpAttack.remainMs -= scaledStepMs(dtMs, this.jumpAttack.actionScale)` 并保留 `baseMs` 语义），或统一用 `pMotionMs >= jumpTiming.baseMs` 清理；补时序测试（850 攻速下 `jumpAttack` 存活 ≈ baseMs/scale）；同步文档 §3.1。

### BF-R1-03（medium）`comboResetMs=700` 固定墙钟与新动作时长/攻速失配 → 连段 2/3 自然节奏丢失

- **file/line**：`web-client/src/dungeonEngine.ts:2028`（`this.comboResetMs = 700`）、`:1464-1467`（每 tick 墙钟递减，`pMotionMs` 不参与）、`:1612-1616`（X 键取消条件 `phaseMs >= 165`，缩放时钟）。
- **problem**：t49 把地面普攻时长从 240ms 改为 `.ani` 600/650/550ms ÷ 攻速。默认剑士攻速 850 → attack1 墙钟 706ms、attack2 765ms、attack3 647ms；`comboResetMs=700` 在 attack1/attack2 动作结束前已到期，`comboStep` 归 0。玩家按自然节奏（动作结束再按 X）永远回到 attack1，打不出 attack2/attack3（旧动作 240ms 时窗口充足）。枪手 200/500/100（@950 → 211/526/105）不受影响；fighter 700 基时长 @950 为 737ms 也超。这直接对应「玩家连段手感/攻速」实机反馈。
- **requiredFix**：`comboResetMs` 与当前动作的缩放后时长联动（如设为 `comboTiming.durationMs + 合理容差`，或改为记录最后动作的缩放时钟并比较 `pMotionMs`）；补连段行为测试（850 攻速下 attack1 结束后按 X 进入 attack2）。

### BF-R1-04（low）读条技能首击 2 tick（33ms）超时 → 首击丢 `[casting time]`

- **file/line**：`web-client/src/dungeonEngine.ts:2913-2918`（`timingWaitTicks <= 2` 后按无读条处理）、`:2214-2215`（castPlayerSkill 异步触发 `loadSkillCombatSpec`）。
- **problem**：`.skl` 读取经 `res.readPvfText`（worker 往返 + PVF 解密）通常 >33ms；首击时 `peekSkillCombatSpec` 返回 null，最多等 2 tick 后按无读条处理并告警 `t49:skill-spec-missing:`。第二次以后命中缓存才生效 → 施放速度缩放在首次施放几乎无感，与 CE-01 的「技能读条随施放缩放」实机目标存在差距（已登记 provisional，但实现上没有首击保障）。
- **requiredFix**：在创建 action 前确保 spec 就绪（castPlayerSkill 中预取/await；或让 action 处于 pending 等 `loadSkillCombatSpec` 的 promise 完成，而不是固定 2 tick 超时；或在进入副本时预载已学技能的 spec）；补「首击读条」行为测试与文档更新。

### BF-R1-05（low）`monsterReachInput` 的 `readAnis` 无 catch → 潜在 unhandled rejection

- **file/line**：`web-client/src/dungeonEngine.ts:4582`（`void this.res.readAnis([aniPath])`）。
- **problem**：`resourceManager.readAnis` → `call` 的 Promise 在 worker 报错时 reject；该调用无 `.catch`，会产生 unhandledrejection（浏览器 console error 可能被 E2E 计入）。触发条件：怪物 `anis.attack` 未缓存且读取失败（loadMonsterDef 正常已预载，罕见）。
- **requiredFix**：改用 `.then(...).catch(() => {})`（与 `playerMotionAni` 同式去重），或复用 `playerMotionAni` 的缓存/预载逻辑。

### BF-R1-06（low）攻速 ÷scale 消费的 provisional 告警实际未输出（文档与实现不一致）

- **file/line**：`web-client/src/data/battleTiming.ts:49-59`（有效属性 `warnings=[]`）、`tests/battle/battle-feel.test.ts:48-65`（断言 valid 无告警）；`docs/impl/battle-feel.md:34/139`（「首次消费时经 warnOnce 输出」）。
- **problem**：`resolveSkillActionTiming`/`resolveBasicAttackTiming` 在有效攻速下 warnings 为空，引擎只在 warnings 非空时 `warnOnce`；因此「÷scale 消费」这一 provisional 口径从未告警（只有缺失/非法或动作回退才告警）。文档 §2.2/§9 声称首次消费告警不成立，用户/验证者看不到该 provisional 的运行时提示。
- **requiredFix**：在首次消费有效攻速时输出一次 `warnOnce('t49:speed-rule', …)`（如 resolve 结果增加 `ruleWarning` 或引擎首次消费时打一次），或如实修改文档 §2.2/§9 的告警说明，使两者一致。

### BF-R1-07（low）`battle-feel.md` §7 goblin 运行时 hurtbox 数值与实测不一致

- **file/line**：`docs/impl/battle-feel.md:111`（「goblin 40/10 → halfW 22、halfH 5、height 76」）；`web-client/tests/battle/battle-feel.test.ts:235-243`（只在无 `aniDamageBoxes` 的路径断言 22/5/76）；`web-client/src/dungeonEngine.ts:4152-4166`（`mobHurtBox` 在 attack `.ani` 已缓存时会传 `aniDamageBoxes`）。
- **problem**：`loadMonsterDef` 必载 `anis.attack`（`ReadAnis` 含 attack），所以运行时 `mobHurtBox` 走 0x0E 分支；独立探针用真实 goblin `attack1.ani` 得 `{halfW:42, halfH:5, height:66}`（`aniDamageBoxes` provisional），与文档的 22/5/76 不同；单测只断言了不带 0x0E 的结果，未覆盖运行时真实路径。
- **requiredFix**：文档 §7 明确写出「goblin 带已缓存 `Attack1.ani` 0x0E 时运行时为 42/5/66（provisional）」，并把 `T49-HURT-DIMS` 增加真实 goblin `attack1.ani` → `damageBoxHurtDimsFromAni` → `resolveMobHurtDims` 的断言；或在实现上明确 `.ani 0x0E` 的采用策略并同步测试。

### BF-R1-08（low）引擎侧接线缺少行为级测试（只有源码 `includes` 锚点）

- **file/line**：`web-client/tests/battle/battle-feel.test.ts:272-324`（`T49-SRC-ENGINE` 全部为字符串 `includes`）。
- **problem**：该测试只能证明源码文本存在，不能证明「maxHoldMs 用 `.ani` 时长」「时长按攻速缩放」「读条首击」「发起容差与命中盒一致」「combo 窗口」等运行时时序；因此 BF-R1-01/02/03/04 全部漏检。纯函数层（`T49-SPEED/ANI-DURATION/TIMING/CLOCK/SKILL/MOTION-HIT/ANI-FRAMES/MOB-ATTACK-BOX/HURT-FEEDBACK/HURT-DIMS`）覆盖良好，但消费端时序无行为证据。
- **requiredFix**：补引擎级/组合行为测试（可构造 `DungeonEngine` 最小桩或把上述时序抽成纯函数断言：如 `decideMonsterAction`×`mobAttackBoxAt`×`hurtBoxAt` 一致性、`remainMs` 缩放、`comboResetMs` 联动、读条 pending），并把 `T49-SRC-ENGINE` 降为补充锚点而非唯一证据。

## 6. provisional / 未覆盖（实现已如实登记，不算缺陷）

- 技能动作 `.ani` 总时长未逐个接入（技能 phase 阈值仍为旧常量，按攻速缩放）；技能命中仍 `applyHitboxDamage`/子弹固定矩形（除 melee/dash_attack/normal_shot 帧级或子弹）；枪手 jumpattack 子弹旧参数（damage×1.15、knockback 16、launchVz 2.2、reaction damage）；玩家受击动作固定 `damage1`（`.chr` motion 未区分）、玩家倒地/死亡旧逻辑；`.map [ratio]/[normal]/[champion]` 等标记未消费（仅 `[fixed]`/`[boss]`/role）；`.ai` 状态机/thinkTerm/destination 未消费（CE-07 blocked）；怪物 `.atk [hit info]` 语义未确认（仅首个正数候选 provisional）；首击 `.atk`/`.ani` 异步回退窗口；`.mob/.chr depth→halfH` 与 `.ani 0x0E` 采用均 provisional。
- 未改 Go/wasm（`public/dist core.wasm` 59b75e72 一致，test:wasm 5/1140/0）。未改 `tests/acceptance/**`、`tests/physics/**`、`scripts/acceptance/**`（mtime 均早于 t49 窗口）。
- 未做：浏览器内战斗端到端（t50 并行，不属本轮）；真实 A12 浏览器里对上述三处回归的实机复现（以纯函数 + 源码时钟推演 + 真实 `.ani/.chr/.mob` 数据独立验证为据；所需数据均来自仓库 `analysis/pvf` 与 `tests/data-pvf/fixtures`）。

## 7. 复现命令

```powershell
cd web-client
npx tsc --noEmit
npx vite build --outDir "$env:TEMP\t51-build-d06bfea7" --emptyOutDir    # 与 tracked dist 行尾归一后 6/6 IDENTICAL
npm run test:wasm                                                       # 5 files / 1140 frames / 0 diff
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/physics.test.ts tests/physics/wasm-crosscheck.test.ts
node --test tests/baseline/golden-fixtures.test.mjs tests/baseline/wasm-golden.test.mjs tests/baseline/dist-consistency.test.mjs
node --experimental-transform-types --test tests/data-pvf/*.test.ts
node scripts/acceptance/run-acceptance.mjs                              # 15/15 suites, 281/281 tests（会重写 scripts/acceptance/artifacts）
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs "$env:TEMP\t51-probe.mjs"   # 本文 §2 的独立量化探针
```

## 8. 给 captain 的处理建议

1. 建修复任务（引擎侧）：BF-R1-01（high）优先，随后 BF-R1-02、BF-R1-03（medium），并同时处理 BF-R1-04（若认为首击读条属于本轮 CE-01 目标）、BF-R1-05/06/07/08（low）。
2. 修复后重跑 verify（tsc/build 等价/test:wasm 5/1140/0/各套件/acceptance 15/15 281/281）并补 §5 要求的交叉/行为测试；t43 复核 CE-01/CE-02 判定（当前 passed 未覆盖 BF-R1-02/03/04 的引擎时序）。
3. 备注：`combat-experience-status.json`、`wiring-audit.json`、`acceptance-map.mjs`、`render-matrix.mjs` 的 11:12–11:19 改动为 t43 并行重跑；`scripts/acceptance/artifacts/*` 的 11:10 重写是我运行 `run-acceptance.mjs` 的自动产物，不属于 t48/t49 改动。
