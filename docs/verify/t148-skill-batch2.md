# t148：技能表现第二批 —— 表驱动扩到格斗/法师/圣职/盗贼 + 剑士更多 + 通用分支去占位（2027-01-02）

任务：t148（web-engineer-1；attempt 2 `ec4ab28e-4292-433d-894a-145d20694f77`；attempt 1 `0e2ea1bf…` 因 429 中断，半成品续做）。依赖：t147（音效第二批，completed）→ t148；依据 t135 `docs/audit/skill-presentation-gap-2027-01-02.md`、t138/t143 现状、round-20/t143 修正。
范围：`web-client/src/data-pvf/skillPresentation.ts`、`web-client/src/dungeonEngine.ts`（技能表现/通用分支/预载/特效寿命）、`web-client/src/pvfCatalog.ts`（按职业预载）、`web-client/tools/derive_skill_presentation.py`（新增只读工具）、测试与夹具、`docs/verify`；**未改** `audioXml.ts` / `playerAudioTags.ts` / 音效接线（t147 范围）、不改 Java/PVF/矩阵/audit 脚本、**未重建 tracked dist**。

**结论先行**：
1. **候选推导工具**（只读）`web-client/tools/derive_skill_presentation.py`：对真实 PVF 的 8 个职业 `skill/<job>skill.lst`（**1,248 行技能**；另有 `skill/**/*.skl` **1,349 文件**）按 `.skl` 文件名 stem ↔ `.chr [etc motion]/[attack motion]` 动作 stem ↔ `effect/animation/**` 特效 ↔ `attackinfo/*.atk` 做 exact/fuzzy/none 匹配，产出 `docs/verify/t148-candidates.json`（schema `t148-skill-candidates/1`，846,812 B）与统计。
2. **表扩展 8 → 28 键**：新增 20 键（剑士 +4、格斗 +5、法师 +4、圣职 +4、盗贼 +3）。每条：真实 `pMotion` 技能动作 stem + 真实动作 `.ani`（`character/<job>/animation/<stem>.ani`）+ `fallbackMs` = 产品解析非哨兵帧累计时长 + 真实段特效（`effect/animation/**`；无则 `null` 如实记）+ 命中特效候选（common/hiteffect 通用推断）；确定度全部 `'inferred'`（`.skl` 无表现字段，动作映射为命名/前缀推断，PC 未动态实证；真实文件+时长已核对）。原 8 键（0:46/0:8/0:5/0:77/2:12/2:14/5:14/2:47）不变。
3. **通用分支去占位**：未映射技能不再静默使用枪手系 `passiveobject/common/animation/fireexplosion.ani` 充当 over 特效。`overAnis: []`、回退该职业默认普攻动作 `attack2`（职业自身 `.chr [attack motion]`，时长 = 其 `.ani` 非哨兵累计，未缓存仍回退 360ms），并 `warnOnce('t148:skill-unmapped:${job}:${skillId}', ...)` 一次（文案「未映射技能表现 → 回退职业默认普攻动作 attack2、无 over 特效（不再用 fireexplosion.ani 占位）；判定/伤害/冷却不变」）。**判定/伤害/冷却不改**：仍走同一处 `applyHitboxDamage`（同一矩形、同一 2.1 倍率），`maxHoldMs`/篮球等未动。
4. **特效寿命修复（t148 伴随）**：`pushPresentationFx`（段首特效）与 `spawnHitFxAt`（命中特效）的 `maxLifeMs` 改用 `aniActionDurationMs(ani)`（非哨兵帧累计）；含 10000ms 哨兵帧的 `.ani`（法师 #14 手刀 `character/mage/effect/animation/handstrike.ani`，非哨兵 560ms、totalMs 10560）不再残留 10 秒。
5. **预载**：`preloadCombatMotions` 改为 `[...stems, ...skillPresentationMotionsForJob(rig.job)]`（按职业聚合全部已登记键动作 stem）；`skillPresentationPreloadAnis()` 现含 79 条（去重），覆盖 28 键全部动作/段特效/命中特效（含第二批 49 个夹具路径）。
6. **测试**：`tests/data-pvf/t148SkillBatch2.test.ts` 7/7、`tests/battle/t148SkillBatch2Engine.test.ts` 6/6 通过（含按 Z 施放 20 新技能、多段切换、哨兵帧特效寿命、未映射去占位、锚点回归）。tsc 0；全量回归：battle 238/238、data-pvf 217/217、physics 52/52、acceptance 41/41、protocol 72/72、protocol-ui 32/32、integration 11/11、baseline 13/14（dist-consistency 预期失败）；门禁默认/`--strict` 均 exit 0（blockers 0 / warnings 0 / infos 50；drift 0/0/0/models 4）。

---

## 1. 候选推导工具与统计

**工具**：`web-client/tools/derive_skill_presentation.py`（只读 PVF，不参与产品运行；`--selftest` 用小夹具验证 exact/prefix/contains/none 规则；`--out docs/verify/t148-candidates.json` 生成候选 + 统计 + 当前表键 `selected` 复核）。

**规则**（与工具内 `rules` 字段一致，`minFuzzyLen=4`）：
- 技能 stem = `skill/<job>skill.lst` 中 `.skl` 文件名的 stem（小写，去 `.skl`）；
- 动作候选 = `.chr [etc motion]` + `[attack motion]` 的动作 stem（去 `.ani`），**仅收 `character/<aniDir>/<stem>.ani` 在 PVF 真实存在**的动作：
  - `exact`：动作 stem == 技能 stem；
  - `prefix`：互为前缀且较短者长度 ≥ 4（fuzzy）；
  - `contains`：互相包含且较短者 ≥ 4（fuzzy）；
  - `none`：无可核对动作候选。
- 特效候选 = `character/<effectDir>/effect/animation/**` 的 `.ani`：`exact`（basename 同名）、`dir-exact`（父目录同名，如 `vaneslash/upper.ani`；fuzzy）、`prefix`/`contains`（basename，fuzzy）、`none`。
- `.atk` 候选 = `character/<attackinfoDir>/<stem>.atk` 同名 → `exact`，否则 `none`（不猜前缀）。
- 动作目录 `ANI_DIR`：job 0/1/2/3/4/6 = `character/{swordman,fighter,gunner,mage,priest,thief}/animation`；job 5 = `character/gunner/atanimation`（女枪，t143）；job 7 = `character/fighter/atanimation`。

**真实统计**（A12 `game-files/ch12/Script.pvf`，2027-01-02 实测；JSON `counts`）：

| 口径 | 数值 |
|---|---|
| 职业技能列表行（8 个 lst） | **1,248**（154+157+151+177+158+151+124+176） |
| PVF `skill/**/*.skl` 文件数 | **1,349**（t135 的 1,351 为另一口径/差 2：索引/大小写去重；报告如实记） |
| 动作 exact / fuzzy / none | **110 / 201 / 937**（合计 1,248） |
| 特效 exact / fuzzy / none | **74 / 474 / 700** |
| `.atk` exact / none | **123 / 1,125** |

**按职业**（动作 exact/fuzzy/none；特效 exact/fuzzy/none；atk exact/none；来自 JSON `byJob`）：

| job | 技能行 | 动作 exact | 动作 fuzzy | 动作 none | 特效 exact | 特效 fuzzy | 特效 none | atk exact | atk none |
|---|---|---|---|---|---|---|---|---|---|
| 0 剑士 | 154 | 11 | 51 | 92 | 7 | 67 | 80 | 16 | 138 |
| 1 格斗 | 157 | 29 | 37 | 91 | 9 | 70 | 78 | 27 | 130 |
| 2 男枪 | 151 | 8 | 16 | 127 | 19 | 45 | 87 | 8 | 143 |
| 3 法师 | 177 | 14 | 19 | 144 | 5 | 69 | 103 | 14 | 163 |
| 4 圣职 | 158 | 25 | 30 | 103 | 10 | 75 | 73 | 21 | 137 |
| 5 女枪 | 151 | 6 | 15 | 130 | 14 | 47 | 90 | 8 | 143 |
| 6 盗贼 | 124 | 10 | 18 | 96 | 2 | 27 | 95 | 3 | 121 |
| 7 男格斗 | 176 | 7 | 15 | 154 | 8 | 74 | 94 | 26 | 150 |
| **合计** | **1,248** | **110** | **201** | **937** | **74** | **474** | **700** | **123** | **1,125** |

**selected 复核**：28 个表键都在候选里；动作规则 `exact 20 / fuzzy 4 / none 4`——none 的 4 个正是枪手原有键（`2:12 / 2:14 / 5:14 / 2:47`，它们用 `[attack motion]` 或专属动作，不在 etc motion 同名集合内；属 t138/t143 已有人工核对）。第二批 20 键全部 exact/fuzzy。`--selftest` 通过（exact/prefix/contains/none、特효/atk 规则）。未凭名字硬造：只收真实存在 `.ani` 且产品解析时长核对过的条目。

---

## 2. 新接入技能表（28 键；新增 20 键）

| 键 job:skillId | 技能名 | 动作 stem（motions） | 动作 `.ani`（`character/<job>/animation/`） | 真实时长（ms，非哨兵累计 → fallbackMs） | 段特效（effect/animation） | 命中特效（common/hiteffect，推断） | 确定度 |
|---|---|---|---|---|---|---|---|
| **0:58** | 剑气斩 VaneSlash | `vaneslashtry`, `vaneslash` | `vaneslashtry.ani`, `vaneslash.ani` | 350, 1490 | `vaneslash/dust.ani`, `vaneslash/smash.ani` | `slashsmall2.ani` | inferred |
| **0:60** | 鬼影闪 GhostStepSlash | `ghoststepslashready`, `ghoststepslashmove` | `ghoststepslashready.ani`, `ghoststepslashmove.ani` | 240, 400 | `ghoststepslash/move.ani`, `ghoststepslash/slash1.ani` | `slashsmall2.ani` | inferred |
| **0:65** | 跃空锤 HopSmash | `hopsmashready`, `hopsmash` | `hopsmashready.ani`, `hopsmash.ani` | 400, 900 | `hopsmash/sword.ani`, `hopsmash/smash.ani` | `slashlarge1.ani` | inferred |
| **0:9** | 瞬间斩 MomentarySlash | `momentaryslash` | `momentaryslash.ani` | 1055 | `momentaryslash.ani` | `slashsmall2.ani` | inferred |
| **1:4** | 碎骨低踢 CrashLowKick | `crashlowkick` | `crashlowkick.ani` | 740 | `crashlowkick/kick.ani` | `slashsmall1.ani` | inferred |
| **1:5** | 上勾拳 LiftUpper | `liftupper` | `liftupper.ani` | 740 | （无同名 → `null`） | `slashsmall1.ani` | inferred |
| **1:19** | 崩拳 ClosePunch | `closepunch` | `closepunch.ani` | 900 | `closepunchexecute.ani` | `slashsmall1.ani` | inferred |
| **1:46** | 下段踢 SingleKick | `singlekick` | `singlekick.ani` | 530 | `singlekick.ani` | `slashsmall1.ani` | inferred |
| **1:58** | 旋风腿 WhirlWindKick | `whirlwindkick` | `whirlwindkick.ani` | 320 | `whirlwindkick.ani` | `slashsmall2.ani` | inferred |
| **3:4** | 魔杖刺击 Thrust | `thrust` | `thrust.ani` | 660 | `thrustover.ani` | `magichit1.ani` | inferred |
| **3:12** | 上挑 UpperSwing | `upperswing` | `upperswing.ani` | 686 | `upperswing.ani` | `magichit1.ani` | inferred |
| **3:13** | 挥击 Swing | `swing` | `swing.ani` | 720 | `swing.ani` | `magichit1.ani` | inferred |
| **3:14** | 手刀 HandStrike | `handstrike` | `handstrike.ani` | 620（total 10620 含 10000 哨兵） | `handstrike.ani`（非哨兵 560） | `magichit1.ani` | inferred |
| **4:1** | 上挑 AntiairUpper | `antiairupper` | `antiairupper.ani` | 780 | `antiairupper/front.ani` | `slashsmall1.ani` | inferred |
| **4:5** | 大摆锤 GiantSwing | `giantswing` | `giantswing.ani` | 540 | `giantswing/finish.ani` | `slashlarge1.ani` | inferred |
| **4:33** | 碎岩锤 ChoppingHammer | `choppinghammer` | `choppinghammer.ani` | 500 | `choppinghammer.ani` | `slashsmall2.ani` | inferred |
| **4:56** | 俯身直拳 DuckingStraight | `duckingstraight` | `duckingstraight.ani` | 480 | `duckingstraight.ani` | `slashsmall1.ani` | inferred |
| **6:5** | 烈焰斩 FlameCut | `flamecut` | `flamecut.ani` | 780 | `flamecut.ani` | `slashsmall2.ani` | inferred |
| **6:24** | 手里剑 Shuriken | `shuriken` | `shuriken.ani` | 400 | `shuriken/kunai_air_none.ani` | `slashsmall1.ani` | inferred |
| **6:26** | 踝切 AnkleCut | `anklecut` | `anklecut.ani` | 400 | `anklecut/spin1.ani` | `slashsmall1.ani` | inferred |

**原有 8 键不变**（t138/t143）：0:46（upperslashafter 500）、0:8（tripleslash1..5 580×5）、0:5（hardattack+hardattackchargeafter 950/650）、0:77（moonlightslash1/2/full 620/620/550）、2:12（maxHoldMs 读 `.skl` 列 2 = 2000；动作 400/200）、2:14（男枪 aerialknee 750）、5:14（女枪 atanimation/aerialknee 510）、2:47（attack1 非哨兵 200）。各键来源/时长详见 `skillPresentation.ts` 的 `source` 字段。

**动作/特效来源与匹配规则**：
- 20 个新键均为命名/前缀候选（exact 20：同 stem 同名；0:58/0:60/0:65 为 `prefix`：`vaneslashtry/vaneslash`、`ghoststepslashready/move`、`hopsmashready/hopsmash`），来自 `.chr [etc motion]` 的真实动作 stem；`.ani` 存在与时长由产品 `parseBinaryAni` + `aniActionDurationMs`（非哨兵帧累计）实测。
- 段特效来自 `effect/animation/**` 中与技能/动作同名的 `.ani`（0:58 用 `vaneslash/` 目录同名候选 dust/smash；0:60 用 `ghoststepslash/` 的 move/slash1；0:65 用 `hopsmash/` 的 sword/smash 等）；1:5 无同名特效，如实 `null`。
- 命中特效：`.atk` 无 hit effect 字段 → `common/hiteffect` 通用候选（物理 `slashsmall*`/`slashlarge1`，法师 `magichit1`），全部命名推断。
- 3:14 动作与特效均含 10000ms 哨兵帧：动作非哨兵 620ms（total 10620）、特效非哨兵 560ms（total 10560）。
- 女枪（job 5）只保留 5:14 独立条目；其余 5:* 仍 `undefined`（#12/#47 走枪手专属分支，不在本批）。

---

## 3. 通用分支去占位（t135 P0，重要）

**改前**（`castPlayerSkill` 通用 `else`）：未映射技能 `pMotion='attack2'`、`overAnis=['passiveobject/common/animation/fireexplosion.ani']`、`maxHoldMs=attack2.ani 时长或 360ms`、`applyHitboxDamage` 矩形 2.1 倍。

**改后**：
- `overAnis: []`（不再静默使用枪手系 `fireexplosion.ani` 充当技能特效）；
- `pMotion='attack2'` 保留 = 该职业自身默认普攻动作（各职业 `.chr [attack motion]` 均有 Attack1..4；普攻层已预载 `attack2`）；时长仍 = 该职业 `attack2.ani` 非哨兵累计，未缓存回退 360ms；
- `warnOnce('t148:skill-unmapped:${pctx.selfJob}:${skillId}', ...)` 每技能一次，文案说明「未映射技能表现 → 回退职业默认普攻动作 attack2、无 over 特效（不再用 fireexplosion.ani 占位）；判定/伤害/冷却不变（通用矩形 applyHitboxDamage）」；
- **判定/伤害/冷却不变**：`applyHitboxDamage` 调用参数未改（矩形 `px-30..px+260 / py±64`、倍率 `2.1`、击退 32、浮空 4.8、down），`t66/B-07` 的 15 处调用/15 个 `t66:skill-rect` 键与 `t66/B-08` 12 处 `maxHoldMs` 字面量断言均原样保留（测试通过）；
- 引擎中其它枪手专属技能的 `fireexplosion` overAnis（如 `#71 extruder_ball`、`#75 stinger_sub` 等 `applyHitboxDamage` 的 over 特效）**未改**——只移除「通用分支」这一处占位；
- 未映射技能仍有动作（`attack2`）与命中（`mob.hp` 下降）。

**测试证据**（`t148SkillBatch2Engine.test.ts` `T148-ENGINE-UNMAPPED`）：对 5 个职业各取一个未登记技能（剑士 #1 Guard、格斗 #1 ShoulderCharge、法师 #11 MagicMissile、圣职 #2 Ducking、盗贼 #1 RisingCut）真实 `stepDungeon(KeyZ)` 施放：`pres=undefined` → `kind='melee'`、`overAnis=[]`、`presentation=undefined`、`pMotion='attack2'`、`maxHoldMs=650`（合成 attack2 时长）、`baseDamage=round(3000×2.1)=6300`（公式不变）、`aniVfxs` 无 `fireexplosion.ani`、`mob.hp` 下降、`[t148]` 告警恰 1 次且同技能重复施放不重复告警。

---

## 4. 其它改动与证据

### 4.1 引擎：`dungeonEngine.ts`
- 通用分支去占位（§3）。
- `pushPresentationFx` / `spawnHitFxAt`：`lifeMs` = `aniActionDurationMs(ani)?.durationMs || fallback`（分别 `fallbackLifeMs` / 200），不再用 `ani.totalMs`。
- 未改：`stepPresentationAction`（t138 多段切换/段首特효）逻辑、`applyHitboxDamage` 签名/调用、`spawnHitFxAt` 坐标、`t138` 专属分支（`pres && !isGunner`）、6 处 `applySkillShake`、t147 音效接线。

### 4.2 `pvfCatalog.ts`
- `preloadCombatMotions`：`const allStems = [...stems, ...skillPresentationMotionsForJob(rig.job)]`（原 `rig.job===0 ? [...stems, ...SWORDMAN_SKILL_MOTIONS] : stems`）；import 改为 `skillPresentationMotionsForJob`（`SWORDMAN_SKILL_MOTIONS` 常量仍在 `skillPresentation.ts` 导出，值仍 11，t138 测试通过）。
- 按职业聚合（`skillPresentationMotionsForJob` 实测）：0 剑士 18（11+7）、1 格斗 5、2 男枪 4、3 法师 4、4 圣职 4、5 女枪 1（aerialknee）、6 盗贼 3、7 男格斗 0。
- t138 测试的 `preloadCombatMotions` 源码断言已同步为 t148 的统一表达式（`t138SkillPresentationEngine.test.ts` 一处）。

### 4.3 夹具（`tests/data-pvf/fixtures/t148/`）
- 新增 `a00.bin..a48.bin`（49 文件，17,197 B；真实 PVF 原字节）+ `t148-ani-manifest.json` + `README.md`：20 技能的动作 `.ani`（23 个文件）、段特效 `.ani`（22）、命中特效候选 4（`slashsmall1/2`、`slashlarge1`、`magichit1`）。全部产品 `parseBinaryAni` 解析无诊断；测试逐段断言 `durOf(motionAnis[i]) === fallbackMs[i]`。
- `tests/data-pvf/fixtures/t138/` 既有夹具（t138/t143）未动。

### 4.4 测试（新增/更新）

**新增 `tests/data-pvf/t148SkillBatch2.test.ts`（7/7）**：
| 用例 | 断言 |
|---|---|
| T148-TABLE-KEYS | 表 28 键；原 8 键动作/时长/确定度不变；女枪 5:14=510、男枪 2:14=750；`SWORDMAN_SKILL_MOTIONS` 仍 11 |
| T148-TABLE-BATCH2 | 20 新键逐项：名/动作 stem/动作路径/段特效（null 如实）/命中特效/`fallbackMs===真实 .ani 非哨兵累计`/确定度 `inferred`/motionAnis 与 segmentFx 同长/source 非空 |
| T148-SENTINEL-FX | 手刀动作 total 10620→非哨兵 620；手刀特效 total 10560→非哨兵 560；`vaneslashtry`/`hopsmash` 0x0F 框分布（仅记录，不改判定） |
| T148-LOOKUP-JOB | 20 新键 lookup 精确命中；未登记技能（0:999、3:11 MagicMissile、6:1 RisingCut、5:4）→ undefined（走通用分支） |
| T148-MOTIONS-PER-JOB | `skillPresentationMotionsForJob(0..7)` 精确聚合（0=18、1=5、2=4、3=4、4=4、5=1、6=3、7=0），去重 |
| T148-PRELOAD | `skillPresentationPreloadAnis()`（79 条）覆盖 20 新键全部路径 + 第一批锚点 + 女枪 atanimation；每路径在夹具中存在且可解析 |
| T148-CANDIDATES | 读 `docs/verify/t148-candidates.json`：schema/规则/`counts` 真实统计（1,248 技能行；动作 110/201/937；特效 74/474/700；atk 123/1,125；sklFiles 1,349）；各职业合计一致；`selected` 28 键、仅枪手 4 键 none、其余 24 exact/fuzzy |

**新增 `tests/battle/t148SkillBatch2Engine.test.ts`（6/6）**：
| 用例 | 断言 |
|---|---|
| T148-ENGINE-BATCH2-Z | 对 20 新键逐个真实 `PvfDungeonEngine` + `stepDungeon(KeyZ)`（harness 按职业真实 layerDir 与 `skillPresentationMotionsForJob` 动作）：`kind='melee'`、`pMotion=首段动作`、`maxHoldMs=真实时长合计`、`overAnis=[]`、`presentation.motions/durationsMs` 与表一致、`aniVfxs` 含段首特效与命中特效、无 fireexplosion、`mob.hp` 下降、`baseDamage=round(3000×2.1)`（伤害公式不变） |
| T148-ENGINE-MULTISEG | 剑士 #58：pMotion 序列 `[vaneslashtry, vaneslash]`；两段特效出现；总墙钟 ≈ 1840ms（±3 tick） |
| T148-ENGINE-SENTINEL-FX-LIFE | 法师 #14 手刀：`maxHoldMs=620`（非 10620）；段首特效 `handstrike.ani` 的 `maxLifeMs=560`（非 10560）；直接调 `spawnHitFxAt(handstrike.ani)` 同为 560；源码锚点两处用 `aniActionDurationMs` |
| T148-ENGINE-UNMAPPED | §3：5 职业未映射技能：回退 attack2 / overAnis=[] / 无 presentation / maxHoldMs=650 / baseDamage 不变 / 无 fireexplosion / 仍命中 / `[t148]` 告警恰一次且去重；源码锚点（无 `overAnis:['passiveobject/common/animation/fireexplosion.ani']` 通用占位、告警键/文案、applyHitboxDamage 矩形/倍率不变） |
| T148-ENGINE-PRELOAD | `preloadResultSprites` 清单含第二批关键动作/特效；`pvfCatalog` 按职业聚合源码锚点 |
| T148-ENGINE-ANCHORS | t138 剑士 4 技能（首段动作/时长合计/overAnis=[]）；t143 男枪 #14=750 / 女枪 #14=510 保持 |

**更新 `tests/battle/t138SkillPresentationEngine.test.ts`**：一处 `preloadCombatMotions` 源码断言改为 t148 统一表达式（其余 t138 用例未改）。

### 4.5 候选工具自检
`python web-client/tools/derive_skill_presentation.py --selftest` → `selftest ok`（合成小夹具：exact/prefix/contains/none 动作、exact/fuzzy/none 特效、atk exact/none）。

---

## 5. 测试与门禁计数（2027-01-02 实测，t147 后）

| 命令（cwd 默认 `web-client`） | 结果 |
|---|---|
| `npx tsc --noEmit` | **exit 0** |
| `node --experimental-transform-types --test tests/data-pvf/t148SkillBatch2.test.ts` | **7/7** |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t148SkillBatch2Engine.test.ts` | **6/6** |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts` | **238/238**（t147 后 232 + t148 新 6） |
| `node --experimental-transform-types --test tests/data-pvf/*.test.ts` | **217/217**（t147 后 210 + t148 新 7） |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/*.test.ts` | **52/52** |
| `node --experimental-transform-types --import ./tests/acceptance/ts-resolve-hook.mjs --test tests/acceptance/*.test.ts` | **41/41** |
| `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test tests-protocol/*.test.ts` | **72/72** |
| `node --experimental-transform-types --import ./tests-protocol-ui/ts-resolve-hook.mjs --test tests-protocol-ui/*.test.ts` | **32/32** |
| `node --experimental-transform-types --import ./tests-integration/ts-resolve-hook.mjs --test tests-integration/*.test.ts` | **11/11** |
| `node --test tests/baseline/*.test.mjs` | **13/14**（仅 `dist-consistency` 预期失败：tracked dist 未重建/与当前 src 不同） |

**门禁（cwd = 仓库根）**：

| 命令 | 结果 |
|---|---|
| `node web-client/scripts/audit/scan-unverified-semantics.mjs --out "$env:TEMP\\t148-gate-default.json" --quiet` | exit 0；blockers 0 / warnings 0 / infos 50；consumedSemantics 108 / fallbacks 132 / fallbackConsumed 40 / codeMagic 929 / commentMagic 484 / ignoredHits 482；coverage `discovered 79 / scanned 14 / missing 65` |
| 同上 `+ --strict` | exit 0（同 0/0/50） |
| `node web-client/scripts/audit/scan-behavior-drift.mjs --out "$env:TEMP\\t148-drift-default.json" --quiet` | exit 0；blockers 0 / warnings 0 / infos 0 / models 4 |
| 同上 `+ --strict` | exit 0（同 0/0/0/4） |

说明：`infos` 50 / `codeMagic` 929 / `commentMagic` 484 / `ignoredHits` 482 与 t143 时（50 / 929 / 478 / 483）略有差异（新增表数据条目与测试/注释）；**blockers/warnings 均 0，无新增阻断**。`skillPresentation.ts` 仍在 coverage `missing`（未改 audit 扫描清单，按约束）；工具/候选 JSON 属只读工具产出，未纳入门禁扫描。

**tracked dist 未改动**：`web-client/dist/index.html` 5,057 B / `assets/index-8pATNjAV.js` 799,347 B，时间 2027-01-02 16:00:30（与 t147 交付时一致；本任务未重建）。

---

## 6. 第三批 / 遗留（如实）

1. **0x0F 按帧判定/多段命中**：第二批 20 技能与第一批一样仅改表现；命中仍为通用矩形 `applyHitboxDamage` 单次（倍率 2.1、击退 32、浮空 4.8、down）。`vaneslashtry`（帧 2/3 有框）、`hopsmash`（帧 3..5）、`handstrike`（帧 10/11）等动作里的 0x0F 框**未用于判定**（数据表测试只记录分布）。列第三批。
2. **`[skill preloading image]` 524 / `[skill under cooltime effect]` 85**：本批未解析消费（t135 已审计）；本批的 `skillPresentationPreloadAnis` 是按表内真实 `.ani` 路径预载，不等于 `.skl` 字段消费。列第三批。
3. **被动对象 `.obj`（`passiveobject/character/<job>/*.obj`）发射**、技能施放音效（音效线）、`[static data]` 语义：未做，列第三批。
4. **多段动作仅取主段/就近段**：如 GiantSwing 只取 `giantswing`（未接 Ready/Final 段）、DuckingStraight 只取 `duckingstraight`（未接 Ducking 预备段）、Shuriken 只取站立段（未接 ShurikenJump）、AntiairUpper/Thrust 只取主特效层（front/over，未接 back/under 下层）；段特效/动作段组合为命名/目录候选推断（`inferred`），PC 精确序列未动态实证。
5. **候选统计口径**：技能列表行 1,248（8 个 `skill/<job>skill.lst`）与 PVF 中 `skill/**/*.skl` 文件数 1,349；t135 的「1,351」为不同口径（差 2），报告如实记。动作 exact 110 / fuzzy 201 / none 937 是「同名/前缀/包含」启发式统计，不代表 PC 真实映射（PC 内部映射未动态实证）；none 技能仍走通用分支（attack2 + 告警）。
6. **通用分支 `attack2` 的时长**：未映射技能 `maxHoldMs` = 该职业 `attack2.ani` 非哨兵累计（未缓存回退 360ms）；各职业真实 `attack2.ani` 时长不同（本批测试用合成 650ms 夹具），未逐一在真实 PVF 上跑未映射技能（属表现层回退，不影响判定）。
7. **奖励/伤害/冷却/破招等**：本批未改（`applySkillRect` 等调用参数原样；`t66/B-07/B-08` 断言通过）。`skillPresentation.ts` 仍在门禁 coverage `missing`（未改 audit 脚本）。
8. **t147 音效接线**：未改 `audioXml.ts` / `playerAudioTags.ts`；battle 全量（含 t147 的 16 个用例）通过。

---

## 7. 文件清单（t148）

- 改：`web-client/src/data-pvf/skillPresentation.ts`（8→28 键 + `skillPresentationMotionsForJob` / `skillPresentationKeys`）、`web-client/src/dungeonEngine.ts`（通用分支去占位 + 特效寿命 `aniActionDurationMs`）、`web-client/src/pvfCatalog.ts`（按职业预载）、`web-client/tests/battle/t138SkillPresentationEngine.test.ts`（一处预载源码断言同步）。
- 新：`web-client/tools/derive_skill_presentation.py`、`docs/verify/t148-candidates.json`、`docs/verify/t148-skill-batch2.md`、`web-client/tests/data-pvf/t148SkillBatch2.test.ts`、`web-client/tests/battle/t148SkillBatch2Engine.test.ts`、`web-client/tests/data-pvf/fixtures/t148/`（49 `.bin` + manifest + README）。
- 未改：`audioXml.ts`、`playerAudioTags.ts`、音效接线、Java、PVF、矩阵、audit 脚本、tracked `dist`。
