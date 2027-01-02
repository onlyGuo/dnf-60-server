# t138：P0 技能表现第一批 —— 表驱动动作/特效/时长 + 枪手时长数据化 + 普攻命中特效 + 震屏消费（2027-01-02）

任务：t138（web-engineer-1，attempt `a8a0c1dc-640c-4bf7-a805-6b567b36e4c1`）。依据：t135 `docs/audit/skill-presentation-gap-2027-01-02.md` + `.json`；用户 2027-01-02 12:13 反馈「技能效果没有、打击感没有」。
范围：仅 `web-client` 源码/测试 + `docs/verify`；未改 Java/PVF/矩阵/scripts/acceptance/audit；未重建 tracked dist。

> **t143 更正（2027-01-02，round-20 R20-F3）**：原文把女枪（job 5）#14 BBQ 归入「5 回退 2」的男枪 `aerialknee.ani` 750ms，**不正确**——女枪真实动画在 `character/gunner/atanimation/aerialknee.ani` = **510ms**（5 帧 `[150,80,80,80,120]`，548 B），男枪在 `character/gunner/animation/aerialknee.ani` = 750ms（490 B）。t143 已加独立 `'5:14'` 条目（510ms + 女枪 atanimation 路径 + 预载）并补真实引擎测试；下文相关行已同步更正。其余 t138 结论不变。详见 `docs/verify/t143-r20-skill-fix.md`。

**结论先行**：
1. 新增数据驱动的技能表现表 `src/data-pvf/skillPresentation.ts`：按 `${job}:${skillId}` 给出「真实 `.chr [etc motion]` 动作 stem + 真实动作 `.ani` 帧时长 + 真实段特效 `.ani` + 命中特效候选 + 确定度」。
2. 剑士 4 技能打破通用分支：上挑 #46、三段斩 #8、鬼斩 #5、月光斩 #77 改用真实技能动作 `pMotion`（`upperslashafter` / `tripleslash1..5` / `hardattack`+`hardattackchargeafter` / `moonlightslash1,2,full`）、按各段真实 `.ani` 时长依次切换动作并在段首触发真实特效 `.ani`、命中时推入真实命中特效；**不再落回 `attack2` + `fireexplosion.ani` + 360ms 回退**。伤害/判定不改：命中仍走原通用 `applyHitboxDamage`（同一处调用、同一参数、同一倍率 2.1；仅追加命中特效）。
3. 枪手 3 技能时长数据化：#12 格林 `maxHoldMs` 读 `.skl [level info]` 第 2 列「최대 발사 시간」（`gatling.skl` = 2000）；#14 BBQ → 男枪 `character/gunner/animation/aerialknee.ani` 750ms、**女枪（job 5）`character/gunner/atanimation/aerialknee.ani` 510ms**（`[150,80,80,80,120]`，548 B；**t143 更正**：t138 原文只写 750ms 并把 job 5 回退男枪条目，已由 R20-F3 修复为独立 `'5:14'` 条目）；#47 浮空弹 → `attack1.ani` 非哨兵帧累计 200ms（原 280 字面量）；三者原有特效保持。
4. 剑士普攻三段（`attack1/2/3`）命中时推入真实命中特效 `common/hiteffect/animation/slashsmall1.ani`（200ms），仅在命中成功后、不改判定。
5. `[shake screen]` 消费：`sklParser` 已解析（首值→`shakeIntensity`、次值→`shakeMs`），引擎 6 处硬编码 `shakeMs/shakeAmp` 全部替换为 `applySkillShake(...)`：有标签用 PVF 数据，无标签/未就绪回退原硬编码并 `warnOnce`。
6. `preloadEffectAnis` 扩到非枪手本批用到的动画（`GUNNER_COMBAT_ANIS` + `skillPresentationPreloadAnis()`）；`pvfCatalog.preloadCombatMotions` 对剑士追加 `SWORDMAN_SKILL_MOTIONS`（11 个唯一 stem）。
7. t66 `T66-B08` 护栏同步更新（真实字面量 15→12，其中 #12/#14/#47 已数据化；`t66:skill-hold` 键 15→12，改为 `t138:skill-hold:*` 数据驱动登记）；`T66-B07` 仍 15 处调用/15 个 `t66:skill-rect` 键保持不变。

---

## 1. 改动文件

| 文件 | 改动 |
|---|---|
| `web-client/src/data-pvf/skillPresentation.ts` | **新增**：`SKILL_PRESENTATION`（t138 7 个技能键；**t143 加 `'5:14'` 后 8 个**）、`lookupSkillPresentation`（先精确键；女枪无独立条目时才回退男枪 `2:*`，#14 有 `'5:14'` 走女枪 atanimation 510ms）、`NORMAL_ATTACK_HIT_FX`、`skillPresentationPreloadAnis()`、`SWORDMAN_SKILL_MOTIONS`、类型 `SkillPresentationEntry`。纯数据/纯函数，无外部依赖。 |
| `web-client/src/dungeonEngine.ts` | ① import 表现表；② `preloadResultSprites` 预载合并；③ `ActiveSkillAction` 增加可选 `presentation: SkillPresentationRuntime`；④ `castPlayerSkill` 通用段前插入「表驱动专属表现」分支（`lookupSkillPresentation` + `!isGunner`），设置 `pMotion`/`maxHoldMs`(真实段时长合计)/`presentation`；`overAnis: []`；⑤ `stepActiveSkillAction` 单相 melee 分支调用 `stepPresentationAction`（按 `phaseMs` 切段、重置段内 `pMotionMs`、段首 `aniVfxs.push` 真实段特效）；⑥ `applyHitboxDamage` 增加可选末参 `hitAni?: string | null`（命中时 `spawnHitFxAt`）；⑦ `stepMeleeFrameHitFor` 剑士 attack1/2/3 命中后推入普攻命中特效；⑧ `applySkillShake` 新 helper + 6 处 shake 硬编码替换；⑨ 枪手 #12/#14/#47 `maxHoldMs` 数据化（删除对应 3 条 `t66:skill-hold` 字面量告警，改 `t138:skill-hold:*` 登记）；⑩ `skillPresentationDurationMs` 辅助。 |
| `web-client/src/pvfCatalog.ts` | import `SWORDMAN_SKILL_MOTIONS`；`preloadCombatMotions` 中 `rig.job === 0` 时追加技能动作 stem（其余职业与枪手列表不变）。 |
| `web-client/tests/battle/t66-p1-engine.test.ts` | `T66-B08`：字面量/三元 15→12、`t66:skill-hold` 键 15→12，新增 3 个 `t138:skill-hold:{12,14,47}-datadriven` 断言；说明 t138 已数据化。 |
| `web-client/tests/data-pvf/t138SkillPresentation.test.ts` | **新增** 7 条：表断言、剑士特效真实时长、月光斩 0x0F 分布、枪手 3 技能、命中特效、预载去重覆盖、剑士动作 stem。 |
| `web-client/tests/battle/t138SkillPresentationEngine.test.ts` | **新增** 6 条：真实引擎 Z 键施放 4 技能、多段动作切换、普攻命中特效、枪手 3 技能时长、shake 数据驱动、预载。 |
| `web-client/tests/data-pvf/fixtures/t138/` | **新增** 真实 `.ani` 原字节夹具：`0.bin..46.bin`（46 个有文件，`46.bin` 在 PVF 缺失）、`h0.bin..h8.bin`（9 个命中特效候选候选）、`t138-ani-manifest.json`、`t138-hitefx-manifest.json`、`README.md`；共 22,238 B 原始字节。来源：`game-files/ch12/Script.pvf` 只读提取（`web-client/tools/pvf_reader.py`），产品 `parseBinaryAni` 全部无诊断。 |
| `docs/verify/t138-skill-batch1.md` | 本报告。 |

未触碰：Java、`game-files/ch12/Script.pvf`、PVF 编辑、`docs/reverse` 矩阵、`scripts`、`tests/acceptance`、`scripts/audit`、tracked `dist`；t137 的 `hitWav` 签名、`aniVfxs` 帧 sound 循环与既有渲染/朝向（t88/t101/t102/t124/t125/t129/t137）均未改。

---

## 2. 技能 → 动作 / 特效 / 时长表与来源

表键 `${job}:${skillId}`；`job` 取 `.chr [job]`：0 剑士、2 男枪、5 女枪（**t143 更正**：先取精确键；女枪仅在没有独立条目（#12/#47）时才回退男枪 `2:*`；`#14` 有独立 `'5:14'`，女枪动画在 `character/gunner/atanimation/`，与男枪 `character/gunner/animation/` 不是同一文件）。

| 技能 | 动作 stem（`.chr [etc motion]` / `[attack motion]`） | 动作 `.ani` 帧时长（产品 `parseBinaryAni` 实测；`aniActionDurationMs` 非哨兵累计） | 段特效候选（`character/swordman/effect/animation/**` 等真实文件） | 命中特效候选（`common/hiteffect/animation/**`） | 合计 `maxHoldMs` | 确定度 |
|---|---|---|---|---|---|---|
| **剑士 #46 上挑** | `upperslashafter`（`swordman.chr [etc motion] Animation/UpperSlashAfter.ani`） | `character/swordman/animation/upperslashafter.ani`：5 帧 `[100×5]` = **500ms**，无 0x0F 框 | `vaneslash/upper.ani`（5 帧 350ms；产品解析成功） | `slashsmall1.ani`（3 帧 50/50/100 = 200ms） | 500 | inferred |
| **剑士 #8 三段斩** | `tripleslash1`…`tripleslash5`（`Animation/TripleSlash1..5.ani`） | `tripleslash1.ani` 5 帧 `[70,70,70,70,300]` = **580ms**；`tripleslash2..5` 均 5 帧 = **580ms**（无 0x0F 框） | `tripleslash/slash1..5.ani`（各 5 帧 350ms） | `slashsmall2.ani`（200ms） | **2900** | inferred |
| **剑士 #5 鬼斩** | `hardattack`、`hardattackchargeafter`（`Animation/HardAttack.ani`、`Animation/HardAttackChargeAfter.ani`） | `hardattack.ani` 18 帧 `[50,50,50,25,25,50×12,150]` = **950ms**；`hardattackchargeafter.ani` 11 帧 `[50×10,150]` = **650ms**（均无 0x0F 框） | `hardattack1.ani`、`hardattack2.ani`（各 8 帧 550ms） | `darkhit1.ani`（6 帧 198ms） | **1600** | inferred |
| **剑士 #77 月光斩** | `moonlightslash1`、`moonlightslash2`、`moonlightslashfull`（`Animation/MoonlightSlash1/2/Full.ani`） | `moonlightslash1.ani` 5 帧 `[80×4,300]` = **620ms**、atkBoxes `[0,0,1,1,0]`；`moonlightslash2.ani` 5 帧 = **620ms**、atkBoxes `[1,1,0,0,0]`；`moonlightslashfull.ani` 9 帧 `[50×8,150]` = **550ms**、atkBoxes `[0,1,1,1,1,1,0,0,0]` | `moonlightslash1.ani`、`moonlightslash2.ani`（各 5 帧 400ms）、`moonlightslashfull.ani`（7 帧 350ms） | `slashsmall3.ani`（200ms） | **1790** | inferred |
| **枪手 #12 格林机枪** | `subweaponfrontrapid1`、`subweaponfrontrapid2`（`gunner.chr [etc motion] Animation/SubWeaponFrontRapid1/2.ani`） | `subweaponfrontrapid1.ani` 5 帧 `[100,100,100,50,50]` = **400ms**；`subweaponfrontrapid2.ani` 2 帧 `[100,100]` = **200ms**（loop） | 既有特效保持：`gatling/frontrapid1a.ani`（under，400ms）、`frontrapid1b.ani`（over，400ms）；表内段特效 `null` | — | **2000**（`.skl [level info]` 第 2 列「최대 발사 시간」；`gatling.skl` 真实值 2000） | data |
| **枪手 #14 BBQ（男枪 job 2）** | `aerialknee`（`gunner.chr [etc motion] Animation/AerialKnee.ani`） | `character/gunner/animation/aerialknee.ani` 5 帧 `[250,80,300,70,50]` = **750ms**、atkBoxes `[0,2,1,0,0]` | 既有特效保持：`aerialkneekick.ani`（over，490ms）；表内 `null` | — | **750**（动作 `.ani`；原 1350 字面量已数据化） | data |
| **枪手 #14 BBQ（女枪 job 5，t143/R20-F3 新增）** | `aerialknee`（`atgunner.chr [etc motion] ATAnimation/AerialKnee.ani`） | `character/gunner/atanimation/aerialknee.ani` 5 帧 `[150,80,80,80,120]` = **510ms**（548 B；`JOB_CONFIG[5].aniDir`） | 同男枪（aerialkneekick over）；表内 `null` | — | **510**（女枪真实动作 `.ani`；不再回退男枪 750ms，避免多 240ms 空窗） | data |
| **枪手 #47 浮空弹** | `attack1`（`gunner.chr [attack motion] Animation/Attack1.ani`） | `character/gunner/animation/attack1.ani` 3 帧 `[100,100,10000]` → 10000 为哨兵帧（`ANI_HOLD_FRAME_SENTINEL_MS=5000`）→ 非哨兵 **200ms**（`totalMs` 10200） | 既有特效保持：`liftshotup.ani`（over，180ms）+ 子弹 `bullet/liftshot.ani`；表内 `liftshotup.ani` | — | **200**（动作 `.ani`；原 280 字面量已数据化） | data |

**普攻命中特效**（`NORMAL_ATTACK_HIT_FX[0]`）：`common/hiteffect/animation/slashsmall1.ani`（3 帧 `[50,50,100]` = 200ms，images `Common/HitEffect/SlashSmall1.img`，无帧 sound）。`common/hiteffect` 全量 50–77 个 `.ani` 候选复核：`slashsmall1/2/3`、`slashlarge1`、`criticalhit`、`hitparticle`、`knocksmall`、`magichit1`、`darkhit1` 等产品解析均无诊断。

**时长口径说明**：
- 动作时长 = `aniActionDurationMs(ani)`（`.ani` 帧 delay 累加、排除 ≥5000ms 哨兵帧；`attack1.ani` 的 10000ms 已排除）。运行时 `castPlayerSkill` 优先用已缓存 `.ani` 的真实时长；未缓存时用表内 `fallbackMs`（两者同值，由测试逐段对照真实夹具断言）。`#12` 的 `maxHoldMs` 例外地读 `.skl [level info]` 列 2（2000 是连射维持时长，不是单次动作 400/200ms 的 `.ani` 时长；用 400 会破坏连射时长语义）。
- 剑士 4 技能的 `maxHoldMs` = 各段真实 `.ani` 时长之和（500 / 2900 / 1600 / 1790）。`stepPresentationAction` 用 `phaseMs` 对照累计段时长切段（段内 `pMotionMs` 重置为段内偏移），动作总结束仍由 `phaseMs >= maxHoldMs` 控制。
- `[shake screen]` 数据来自 `.skl` 已解析字段（不是本批新解析）：`laserrifle.skl` `2 500`、`uraniumbomb.skl` `3 300`、`extruder.skl` `5 100`；`steyrheavyrifle.skl`、`stinger.skl`、`laserriflecharge.skl` 无标签 → 保留原回退值。

---

## 3. 映射规则与确定度

- **规则**：
  1. 技能表条目键 `${job}:${skillId}`；`lookupSkillPresentation(job, skillId)` 先取精确键；`job===5`（女枪）**无独立条目**时才回退 `2:${skillId}`（t143：`'5:14'` 已独立，回退只用于 #12/#47——两技能男女枪真实 `.ani` 时长一致 400/200、200）。未知技能返回 `undefined` → 仍走原通用分支（行为不变）。
  2. 剑士专属表现分支条件 `pres && !isGunner`；`isGunner`（job 2/5）的 12/14/47 专属分支提前 return，不入通用段。其余职业/技能（包括剑士未登记的技能）全部走原通用分支：`attack2` + `fireexplosion.ani` + `genDur ? genDur.durationMs : 360`，`applyHitboxDamage` 参数与倍率完全不变。
  3. 段特效在**段首**推入 `aniVfxs`（`followPlayer: true`，寿命 = 真实 `.ani` 的 `totalMs`，缺缓存回退该段时长）；命中特效在 `applyHitboxDamage` 命中任一怪物时 `spawnHitFxAt`（寿命 = 真实 `.ani` `totalMs`，缺缓存 200ms），`hitAni` 只由专属技能分支传入（`pres?.hitAni`）。不播 sound（t137 的 `aniVfxs` 帧 sound 循环负责帧 sound；命中音效走 `.atk [hit wav]` 通道）。
  4. 多段动作切换不改变命中：`ActiveSkillAction.melee` 未在专属表现分支设置，`stepMeleeFrameHit` 不参与；命中仍为施放当帧共用矩形一次。多段伤害/按段判定不在本批（`[待证]` 第二阶段）。
- **确定度**（`SkillPresentationEntry.certainty`）：
  - `data`（枪手 #12/#14/#47，男女枪分开核对）：动作名来自 `.chr` 既有 `[etc motion]`/`[attack motion]`（女枪为 `atgunner.chr` 的 `ATAnimation/*` → `character/gunner/atanimation/`）；时长直接来自 `.skl [level info]` 数值或真实 `.ani` 帧累计（产品 `parseBinaryAni` + `aniActionDurationMs`），文件/字段均可核对。**#14 男枪 750ms / 女枪 510ms**（t143 修正；女枪 #12 `subweaponfrontrapid1/2` 400/200 与 #47 `attack1` 非哨兵 200 已核对与男枪表一致）。
  - `inferred`（剑士 #46/#8/#5/#77）：`.skl` 没有动作/特效字段；技能 ID → `.skl` 文件名（`skill/swordman/*.lst`）→ 技能名/含义 → `.chr [etc motion]` 中同名动作（UpperSlash↔UpperSlashAfter、TripleSlash1..5、HardAttack、MoonlightSlash1/2/Full）为**命名一致推断**；特效与技能/动作的配对（`vaneslash/upper`、`tripleslash/slash1..5`、`hardattack1/2`、`moonlightslash1/2/full`）同样按命名/目录就近推断；**未在 PC 动态实证**。命中特效来自 `common/hiteffect` 通用 slash 候选（`.atk` 无 hit effect 字段；抽样 447 个 `character/**` `.atk`：`hit wav` 300、`hit info` 291、`direction` 45、`critical hit` 2、`force hit stun time` 1，无 hit effect/ani 字段）。
  - 注：t135 引用的 Python `ani_parser` 对 `moonlightslash1.ani` 报 `0xFFFA` 失败不适用于产品解析器；产品 `parseBinaryAni` 对该文件解析成功（5 帧 620ms、无诊断，atkBoxes `[0,0,1,1,0]`），t138 测试已断言。

---

## 4. 测试与门禁计数（2027-01-02 实测）

**验证命令（cwd = `web-client`，除非另注）**：

| 命令 | 结果 |
|---|---|
| `npx tsc --noEmit` | exit 0 |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t66-p1-engine.test.ts tests/battle/t137AudioEvents.test.ts` | **21/21 + 12/12** 通过（T66-B07 仍 15/15；T66-B08 更新后通过） |
| `node --experimental-transform-types --test tests/data-pvf/t138SkillPresentation.test.ts` | **7/7** 通过 |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t138SkillPresentationEngine.test.ts` | **6/6** 通过 |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts` | **214/214**（原 208 + 新 6） |
| `node --experimental-transform-types --test tests/data-pvf/*.test.ts` | **197/197**（原 190 + 新 7） |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/*.test.ts` | **52/52** |
| `node --experimental-transform-types --import ./tests/acceptance/ts-resolve-hook.mjs --test tests/acceptance/*.test.ts` | **41/41** |
| `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test tests-protocol/*.test.ts` | **72/72** |
| `node --experimental-transform-types --import ./tests-protocol-ui/ts-resolve-hook.mjs --test tests-protocol-ui/*.test.ts` | **32/32** |
| `node --experimental-transform-types --import ./tests-integration/ts-resolve-hook.mjs --test tests-integration/*.test.ts` | **11/11** |
| `node --test tests/baseline/*.test.mjs` | **13/14**（`dist-consistency` 预期失败：tracked dist 未重建，当前仍是 2027-01-02 10:48:48 的 `assets/index-B5s1MVga.js` 783,105 B，sha256 `9DECF873…21E86D2`；重建仅在临时目录、未覆盖 tracked dist） |

**门禁（cwd = 仓库根）**：

| 命令 | 结果 |
|---|---|
| `node web-client/scripts/audit/scan-unverified-semantics.mjs --out "$env:TEMP\t138-gate-default.json" --quiet` | exit 0；summary：blockers 0 / warnings 0 / infos 50 / consumedSemantics 108 / fallbacks 132 / fallbackConsumed 40 / codeMagic 922 / commentMagic 462 |
| 同上 + `--strict` | exit 0（同 0/0/50） |
| `node web-client/scripts/audit/scan-behavior-drift.mjs --out "$env:TEMP\t138-drift-default.json" --quiet` | exit 0；summary：blockers 0 / warnings 0 / infos 0 / models 4 |
| 同上 + `--strict` | exit 0（同 0/0/0/4） |
| `node web-client/scripts/audit/scan-behavior-drift.mjs --demo t48` | exit 2（预期示例退出码） |
| `node --test web-client/scripts/audit/scan-unverified-semantics.test.mjs` | **21/21** 通过 |

**门禁覆盖说明（如实）**：`scan-unverified-semantics` 的 `coverage` 为 `discovered 78 / scanned 14 / missing 64`；新增文件 `web-client/src/data-pvf/skillPresentation.ts` 出现在 `missing`（审计脚本的显式扫描清单未改，按任务约束「不改 audit 脚本」；`missing` 不构成 blocker/warning）。新表数据（真实 `.ani` 帧累计 + `.skl` 数值）已由 `t138` 数据表测试与引擎测试覆盖；`infos` 50 与 codeMagic 922 为既有基线统计，未新增 blocker/warning。门禁 JSON 输出在 `%TEMP%`，未纳入仓库。

**新增/更新测试要点**：
- `T138-TABLE-SWORDMAN` / `T138-TABLE-GUNNER`：断言 `fallbackMs` 逐段等于真实 `.ani` 夹具经 `parseBinaryAni` + `aniActionDurationMs` 的帧累计（500；580×5；950+650；620,620,550；400/200；男枪 750；女枪 510；200），且 `SkillPresentationEntry.certainty` 为 `inferred`/`data`。t143 增补：`lookupSkillPresentation(5,14)` → 女枪条目 510ms/atanimation 路径、`lookupSkillPresentation(2,14)` → 男枪条目 750ms/animation 路径；女枪 #12/#47 一致性（atanimation 真实 400/200、200）。
- `T138-MOONLIGHT-0x0F`：月光斩 1/2/full 真实 0x0F 框分布（产品解析）；其余剑士动作无 0x0F 框（本批不改判定）。
- `T138-ENGINE-SWORDMAN-Z`：真实引擎按 `KeyZ` 施放 #46/#8/#5/#77：`pMotion` = 首段技能动作；`activeAction.maxHoldMs` = 真实合计；`presentation.motions/durationsMs` 与表一致；`overAnis=[]` 且无 `fireexplosion.ani`；`aniVfxs` 含段首特效与命中特效；怪物 hp 下降（原通用矩形判定仍生效）。
- `T138-ENGINE-MULTISEG`：#8 切段序列 `tripleslash1..5`，#5 `hardattack→hardattackchargeafter`，#77 `moonlightslash1→moonlightslash2→moonlightslashfull`；各段特效均出现；总 tick 墙钟 ≈ 表时长（attackSpeed=1000，误差 ≤3 tick）。
- `T138-ENGINE-NORMAL-HIT-FX`：普攻命中当 tick `aniVfxs` 含 `slashsmall1.ani`（命中 hp 下降后才推入）。
- `T138-ENGINE-GUNNER-DURATION`：#12 `maxHoldMs` 跟随 `.skl` 行数据（2000 与 1234 两种 mock 行值均生效，证明非写死）；#14 男枪=750、**女枪=510**（t143；harness 按职业用真实 layerDir `atanimation`/`animation`）；#47=200；三者 under/over 特效与 #47 子弹特效保持；女枪 #12/#47 时长与男枪一致（2000、200）。
- `T138-ENGINE-SHAKE-DATA`：`applySkillShake` 有标签 → 71:100ms/5、39:500ms/2、45:300ms/3；无标签 → 40 回退 260/2.2、75 回退 240/2.0；真实路径 #39 施放后 draw 240ms 进入 `fireLaserRifle` 观测 `shakeAmp=2`、`shakeMs≈500`；源码 6 处调用、旧硬编码不再存在。
- `T138-ENGINE-PRELOAD`：`preloadResultSprites` 实际调用 `preloadEffectAnis([...GUNNER_COMBAT_ANIS, ...skillPresentationPreloadAnis()])`，列表含剑士动作/段特效/命中特效与枪手原有条目；源码断言 `pvfCatalog` 对剑士追加 `SWORDMAN_SKILL_MOTIONS`。

---

## 5. 遗留 / 未做（如实）

1. **其余职业/技能仍走通用分支**：本批只登记并接通剑士 4 技能 + 枪手 3 技能时长；法/格/圣/盗/暗夜/男格斗（约 1,300+ 技能）仍 `attack2` + `fireexplosion` + 360ms 回退，数据表可继续按同一格式扩充（第二批）。剑士其余技能（如 `ChargeCrash*`、`BloodSwordCharge` 等 `.chr` 已有动作）未登记，仍走通用分支。
2. **映射未在 PC 动态实证**：剑士动作→技能的命名对应、段特效配对、命中特效（common hiteffect）与 `[shake screen]` 强度→像素幅度（本批直接把 `shakeIntensity` 当 `shakeAmp` 用）均为 `[待证]`；无标签技能的 shake 仍用原硬编码回退。若后续 PC 实测出数据，可在表内增字段/改 `certainty`，不需改引擎接口。
3. **多段伤害/按帧判定未改**：剑士 4 技能伤害仍为通用矩形单次 `applyHitboxDamage`（倍率 2.1、击退 32、浮空 4.8、down），未按 `.ani` 帧 0x0F 框/多段伤害拆分；月光斩 1/2/full 的 0x0F 框仅记录在测试中，未用于命中。本批按任务约束「不改伤害/判定」。
4. **`.atk [hit info]`（kind/blood）未消费**；命中特效为通用 slash 候选推断，不是 `.atk` 逐技能映射。`.chr [weapon wav]`、被动对象 `.obj`（`passiveobject/character/<job>/*.obj`，剑士 83 个）与 `passiveobject/**` 动画未接入。
5. **`[skill preloading image]` / `[skill under cooldown effect]`** 未消费，列第二批（t135 已审计）。
6. **#14 BBQ 的 step 结束判定**：`bbq` 分支现有 draw 300ms / loop `shotsFired>=10 && phaseMs>=1020` 仍为原有逻辑；本批只把 `maxHoldMs` 数据化（男枪 `aerialknee.ani` 750ms，原 1350 → 750；女枪 atanimation 510ms，t143 更正），未把 draw/loop 结束阈值数据化（避免改变手感/时序，待 PC 实证）。#12 的 draw 180ms、连射 95ms 间隔、最大 20 发等表现节奏同样未改；#47 的子弹速度/寿命未改。
7. **`skillPresentationPreloadAnis()` 包含动作 `.ani`**：`preloadEffectAnis` 会 `readAnis` 这些动作文件并加载其 images（供 `playerMotionAni`/`drawAniAt` 缓存）；`ensurePaperdollMotion` 仍按需绑定纸娃娃层。首次施放若 `.ani` 尚未缓存，时长用同值 `fallbackMs`（不会改变数值）。
8. **t135 Python `ani_parser` 的 `0xFFFA` 报告不适用产品解析器**：`moonlightslash1.ani` 产品解析成功；该记录保留在报告以解释与 t135 的差异。
9. **门禁覆盖**：新文件 `skillPresentation.ts` 属 `scan-unverified-semantics` coverage `missing`（未改 audit 脚本的扫描清单）；`infos` 50 / `codeMagic` 922 为既有统计，不阻断。
10. **未重建 tracked dist**（按 captain 约定）；`dist-consistency` baseline 仍 1 项预期失败，tracked dist 的 `index-B5s1MVga.js`（783,105 B / 10:48:48 / sha256 `9DECF873…21E86D2`）未变。

## 6. t143 更正记录（2027-01-02；round-20 R20-F3，不改 t138 原结论其余部分）

- `SKILL_PRESENTATION` 增加 `'5:14'`（女枪 BBQ）：`motions:['aerialknee']`、`motionAnis:['character/gunner/atanimation/aerialknee.ani']`、`fallbackMs:[510]`、`certainty:'data'`。`lookupSkillPresentation(5,14)` 返回女枪条目（510ms/atanimation），不再回退男枪 `2:14`（750ms/animation）；`lookupSkillPresentation(2,14)` 仍返回男枪条目。`lookupSkillPresentation(5,12)`/`(5,47)` 仍回退男枪表且已核对女枪 atanimation 真实动画时长一致（subweaponfrontrapid1/2 = 400/200ms；attack1 非哨兵 = 200ms）。
- 预载：`skillPresentationPreloadAnis()` 现含 `character/gunner/atanimation/aerialknee.ani`（数据表遍历自动带出），`preloadEffectAnis` 合并清单已含该路径。
- 夹具：`tests/data-pvf/fixtures/t138/fem0.bin..fem4.bin` + `t143-fem-manifest.json`（真实女枪 atanimation 字节；产品 `parseBinaryAni` 无诊断）。
- 测试：`T138-TABLE-GUNNER`、`T138-ENGINE-GUNNER-DURATION` 增补女枪 #14=510 与男枪 #14=750、女枪 #12/#47 一致性断言；引擎 harness 的 gunner `layerDir` 改为按职业真实目录（job 5 → `character/gunner/atanimation`，job 2 → `character/gunner/animation`），不再用男枪目录掩盖女枪。
