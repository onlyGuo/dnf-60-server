// t138（P0 技能表现第一批）：技能表现表（数据驱动；不改变技能伤害/冷却/命中判定）。
//
// 映射依据（t135 审计 + 只读 PVF 复核，2027-01-02）：
//  - `.skl` 没有动作/特效/音效字段；技能表现由「技能 ID → `.skl` 文件名（skill/<job>skill.lst）→ 名称 →
//    `.chr [etc motion]` 技能动作名（命名一致：UpperSlash↔UpperSlashAfter、TripleSlash1..5、HardAttack、
//    MoonlightSlash1/2/Full）→ `character/<job>/animation/<name>.ani` 帧时长」推导；
//  - 特效取 `character/<job>/effect/animation/**` 中与技能文件名/动作名同名的 `.ani` 候选
//    （上挑 vaneslash/upper、三段斩 tripleslash/slash1..5、鬼斩 hardattack1/2、月光斩 moonlightslash1/2/full）；
//  - 命中特效取 `common/hiteffect/animation/**` 的通用 slash 命中特效（`.atk` 无 hit effect 字段）；
//  - 确定度：'data' = 动作名/时长/特效文件均可在 PVF 直接核对（真实文件存在 + 帧可解析）；
//    'inferred' = 名字相近但不保证 PC 唯一对应（如特效与技能配对），报告中如实标注。
//  - 运行时动作时长以 `.ani` 帧累计（`aniActionDurationMs`：非哨兵帧 delay 之和）为准；
//    表内 `fallbackMs` 是同值（真实 `.ani` 产品解析结果，仅当 `.ani` 尚未缓存时兜底），测试断言两者一致。
//
// 本批范围：剑士（job 0）4 技能 + 枪手（job 2/5）3 技能时长数据化 + 剑士普攻命中特效。
// 其余职业/技能（法/格/圣/盗/AT）第二批（仍走现有通用分支，行为不变）。

/** 一个技能的表现（按 job+skillId 查表）。 */
export interface SkillPresentationEntry {
  /** 职业（.chr [job]：0 剑士、1 格斗、2 男枪、3 魔法师、4 圣职、5 女枪、6 暗夜、7 男格斗）。 */
  job: number
  skillId: number
  /** 技能名（中文/原文，仅诊断/报告）。 */
  name: string
  /** `.chr [etc motion]` 技能动作名（stem，大小写不敏感；按播放顺序）。 */
  motions: string[]
  /** 与 motions 同序的动作 `.ani` 完整 PVF 路径。 */
  motionAnis: string[]
  /** 与 motions 同序的「当段特效」`.ani`（null = 该段无专属特效）。 */
  segmentFx: (string | null)[]
  /** 命中特效候选（`.atk` 无 hit effect 字段；取通用命中 slash 特效，inferred）。 */
  hitAni?: string
  /** `.ani` 不可用时的回退时长（ms，= 真实 `.ani` 帧累计；仅作兜底，运行时优先真实解析）。 */
  fallbackMs: number[]
  /** 映射确定度：data = PVF 直接核对；inferred = 命名推断（配对未在 PC 实证）。 */
  certainty: 'data' | 'inferred'
  /** 来源说明（.chr motion / .ani / .skl 行）。 */
  source: string
}

/**
 * 技能表现表（本批：剑士 4 技能；键为 `${job}:${skillId}`）。
 * 剑士 4 技能按 `.chr [etc motion]` 命名一致 + 只读 PVF 复核（t135 §4、t138 复算）。
 */
export const SKILL_PRESENTATION: Record<string, SkillPresentationEntry> = {
  // 剑士 上挑 #46（skill/swordman/upperslash.skl）：`.chr [etc motion]` Animation/UpperSlashAfter.ani（5 帧 500ms，无 0x0F 框）
  // 特效候选：character/swordman/effect/animation/vaneslash/upper.ani（5 帧 350ms，产品 parseBinaryAni 成功；Python ani_parser 报 0x0002 不适用产品）
  '0:46': {
    job: 0,
    skillId: 46,
    name: '上挑',
    motions: ['upperslashafter'],
    motionAnis: ['character/swordman/animation/upperslashafter.ani'],
    segmentFx: ['character/swordman/effect/animation/vaneslash/upper.ani'],
    hitAni: 'common/hiteffect/animation/slashsmall1.ani',
    fallbackMs: [500],
    certainty: 'inferred',
    source: 'swordman.chr [etc motion] `Animation/UpperSlashAfter.ani`；upperslash.skl；effect vaneslash/upper.ani',
  },
  // 剑士 三段斩 #8（skill/swordman/tripleslash.skl）：四段以上连续斩 `TripleSlash1..5.ani`（各 5 帧 580ms，均无 0x0F 框）
  // 特效候选：tripleslash/slash1..5.ani（各 5 帧 350ms）
  '0:8': {
    job: 0,
    skillId: 8,
    name: '三段斩',
    motions: ['tripleslash1', 'tripleslash2', 'tripleslash3', 'tripleslash4', 'tripleslash5'],
    motionAnis: [
      'character/swordman/animation/tripleslash1.ani',
      'character/swordman/animation/tripleslash2.ani',
      'character/swordman/animation/tripleslash3.ani',
      'character/swordman/animation/tripleslash4.ani',
      'character/swordman/animation/tripleslash5.ani',
    ],
    segmentFx: [
      'character/swordman/effect/animation/tripleslash/slash1.ani',
      'character/swordman/effect/animation/tripleslash/slash2.ani',
      'character/swordman/effect/animation/tripleslash/slash3.ani',
      'character/swordman/effect/animation/tripleslash/slash4.ani',
      'character/swordman/effect/animation/tripleslash/slash5.ani',
    ],
    hitAni: 'common/hiteffect/animation/slashsmall2.ani',
    fallbackMs: [580, 580, 580, 580, 580],
    certainty: 'inferred',
    source: 'swordman.chr [etc motion] `Animation/TripleSlash1..5.ani`；tripleslash.skl；effect tripleslash/slash1..5.ani',
  },
  // 剑士 鬼斩 #5（skill/swordman/hardattack.skl）：`HardAttack.ani`（18 帧 950ms）+ `HardAttackChargeAfter.ani`（11 帧 650ms）
  // 特效候选：hardattack1/2.ani（各 8 帧 550ms）
  '0:5': {
    job: 0,
    skillId: 5,
    name: '鬼斩',
    motions: ['hardattack', 'hardattackchargeafter'],
    motionAnis: ['character/swordman/animation/hardattack.ani', 'character/swordman/animation/hardattackchargeafter.ani'],
    segmentFx: ['character/swordman/effect/animation/hardattack1.ani', 'character/swordman/effect/animation/hardattack2.ani'],
    hitAni: 'common/hiteffect/animation/darkhit1.ani',
    fallbackMs: [950, 650],
    certainty: 'inferred',
    source: 'swordman.chr [etc motion] `Animation/HardAttack.ani` + `Animation/HardAttackChargeAfter.ani`；hardattack.skl；effect hardattack1/2.ani',
  },
  // 剑士 月光斩 #77（skill/swordman/moonlightslash.skl）：`MoonlightSlash1/2/Full.ani`（产品 parseBinaryAni：5 帧 620ms / 5 帧 620ms / 9 帧 550ms）
  // 特效候选：moonlightslash1/2/full.ani（400/400/350ms）
  '0:77': {
    job: 0,
    skillId: 77,
    name: '月光斩',
    motions: ['moonlightslash1', 'moonlightslash2', 'moonlightslashfull'],
    motionAnis: [
      'character/swordman/animation/moonlightslash1.ani',
      'character/swordman/animation/moonlightslash2.ani',
      'character/swordman/animation/moonlightslashfull.ani',
    ],
    segmentFx: [
      'character/swordman/effect/animation/moonlightslash1.ani',
      'character/swordman/effect/animation/moonlightslash2.ani',
      'character/swordman/effect/animation/moonlightslashfull.ani',
    ],
    hitAni: 'common/hiteffect/animation/slashsmall3.ani',
    fallbackMs: [620, 620, 550],
    certainty: 'inferred',
    source:
      'swordman.chr [etc motion] `Animation/MoonlightSlash1/2/Full.ani`；moonlightslash.skl；effect moonlightslash1/2/full.ani。产品 parseBinaryAni 解析 1 号成功（620ms），未报 0xFFFA（t135 的 Python ani_parser 失败不适用于产品）',
  },
  // 枪手 格林机枪 #12（skill/gunner/gatling.skl）：动作 `.chr [etc motion]` SubWeaponFrontRapid1/2.ani（400 / 200ms）；特效已有 gatling 1a/1b（400/400ms）
  // 时长：`maxHoldMs` 语义是「连射维持时长」，取 `.skl [level info]` 第 2 列「최대 발사 시간」（2,000ms，数据驱动）；动作时长另由 `.ani` 给出。
  '2:12': {
    job: 2,
    skillId: 12,
    name: '格林机枪',
    motions: ['subweaponfrontrapid1', 'subweaponfrontrapid2'],
    motionAnis: ['character/gunner/animation/subweaponfrontrapid1.ani', 'character/gunner/animation/subweaponfrontrapid2.ani'],
    segmentFx: [null, null],
    fallbackMs: [400, 200],
    certainty: 'data',
    source: 'gunner.chr [etc motion] `Animation/SubWeaponFrontRapid1/2.ani`；gatling.skl [level info] 列 2（최대 발사 시간）',
  },
  // 枪手 BBQ #14（skill/gunner/aerialgatling.skl）：动作 `.chr [etc motion]` AerialKnee.ani（750ms）；特效已有 aerialkneekick.ani（490ms）
  '2:14': {
    job: 2,
    skillId: 14,
    name: 'BBQ',
    motions: ['aerialknee'],
    motionAnis: ['character/gunner/animation/aerialknee.ani'],
    segmentFx: [null],
    fallbackMs: [750],
    certainty: 'data',
    source: 'gunner.chr [etc motion] `Animation/AerialKnee.ani`；aerialgatling.skl [static data] 10 发 / 500 无敌',
  },
  // 女枪 BBQ #14（t143/R20-F3 修复）：女枪 `.chr` 是 `character/gunner/atgunner.chr`，其 `[etc motion]` 写
  // `ATAnimation/AerialKnee.ani` → 实际目录 `character/gunner/atanimation/`（`JOB_CONFIG[5].aniDir`，pvfCatalog）。
  // 真实女枪 `character/gunner/atanimation/aerialknee.ani` = 5 帧 [150,80,80,80,120] = **510ms**（548 B，产品解析无诊断），
  // 与男枪 `character/gunner/animation/aerialknee.ani` 750ms（490 B）不同 → 必须独立条目，不能回退 `2:14`（否则多 240ms 空窗）。
  '5:14': {
    job: 5,
    skillId: 14,
    name: 'BBQ',
    motions: ['aerialknee'],
    motionAnis: ['character/gunner/atanimation/aerialknee.ani'],
    segmentFx: [null],
    fallbackMs: [510],
    certainty: 'data',
    source: 'atgunner.chr [etc motion] `ATAnimation/AerialKnee.ani`（atanimation 目录）；aerialgatling.skl；真实 .ani 5 帧 [150,80,80,80,120]=510ms（548B）',
  },
  // 枪手 浮空弹 #47（skill/gunner/liftshot.skl）：动作走 `.chr [etc motion]` Attack1.ani（非哨兵 200ms；原 280ms 字面量）；特效 liftshotup.ani（180ms）+ bullet/liftshot.ani
  '2:47': {
    job: 2,
    skillId: 47,
    name: '浮空弹',
    motions: ['attack1'],
    motionAnis: ['character/gunner/animation/attack1.ani'],
    segmentFx: ['character/gunner/effect/animation/liftshotup.ani'],
    fallbackMs: [200],
    certainty: 'data',
    source: 'gunner.chr [attack motion] `Animation/Attack1.ani`（3 帧 100+100+10000 哨兵 → 非哨兵 200ms）；liftshot.skl',
  },
  // ===================== t148（技能表现第二批）=====================
  // 推导规则（只读工具 web-client/tools/derive_skill_presentation.py，候选 JSON docs/verify/t148-candidates.json）：
  //  - 动作：`.skl` 文件名（skill/<job>/*.skl）与 `.chr [etc motion]` 动作 stem 同名（exact）或前缀（fuzzy，如
  //    wh/vaneslash↔vaneslashtry、ghoststepslash↔ghoststepslashready/move）候选；下表只收「真实动作 `.ani` 存在 +
  //    产品 parseBinaryAni 时长已核对」的条目；
  //  - 特效：`character/<job>/effect/animation/**` 中与技能名/动作同名的 `.ani`（有则用；无则 null 如实记）；
  //  - 命中特效：`.atk` 无 hit effect 字段 → common/hiteffect 通用候选（物理 slashsmall*/slashlarge1，法师 magichit1），
  //    均为命名推断；
  //  - 确定度：全部 'inferred'（`.skl` 无表现字段；PC 内部映射未动态实证；动作/时长/文件本身可在 PVF 直接核对）。
  //  - 剑士 #58 VaneSlash 两段：try（350ms，含 0x0F 框帧 2/3）+ 主段（非哨兵 70+70+140+70+70+70=490ms，末帧 1000ms 为收招保持，<5000 非哨兵阈值，故非哨兵合计 1490ms）。
  //  - 法师 #14 HandStrike：动作/特效含 10000ms 哨兵帧（非哨兵 620 / 560ms）。

  // 剑士 剑气斩 VaneSlash #58（skill/swordman/vaneslash.skl，[casting time] 400 400）
  '0:58': {
    job: 0,
    skillId: 58,
    name: '剑气斩',
    motions: ['vaneslashtry', 'vaneslash'],
    motionAnis: ['character/swordman/animation/vaneslashtry.ani', 'character/swordman/animation/vaneslash.ani'],
    segmentFx: [
      'character/swordman/effect/animation/vaneslash/dust.ani',
      'character/swordman/effect/animation/vaneslash/smash.ani',
    ],
    hitAni: 'common/hiteffect/animation/slashsmall2.ani',
    fallbackMs: [350, 1490],
    certainty: 'inferred',
    source: 'swordman.chr [etc motion] `Animation/VaneSlashTry.ani` + `Animation/VaneSlash.ani`（exact+fuzzy）；effect vaneslash/dust|smash.ani',
  },
  // 剑士 鬼影闪 GhostStepSlash #60（skill/swordman/ghoststepslash.skl，[casting time] 500 500）
  '0:60': {
    job: 0,
    skillId: 60,
    name: '鬼影闪',
    motions: ['ghoststepslashready', 'ghoststepslashmove'],
    motionAnis: ['character/swordman/animation/ghoststepslashready.ani', 'character/swordman/animation/ghoststepslashmove.ani'],
    segmentFx: [
      'character/swordman/effect/animation/ghoststepslash/move.ani',
      'character/swordman/effect/animation/ghoststepslash/slash1.ani',
    ],
    hitAni: 'common/hiteffect/animation/slashsmall2.ani',
    fallbackMs: [240, 400],
    certainty: 'inferred',
    source: 'swordman.chr [etc motion] `Animation/GhostStepSlashReady.ani` + `Animation/GhostStepSlashMove.ani`（fuzzy）；effect ghoststepslash/move|slash1.ani；.atk ghoststepslash.atk（magic）',
  },
  // 剑士 跃空锤 HopSmash #65（skill/swordman/hopsmash.skl）
  '0:65': {
    job: 0,
    skillId: 65,
    name: '跃空锤',
    motions: ['hopsmashready', 'hopsmash'],
    motionAnis: ['character/swordman/animation/hopsmashready.ani', 'character/swordman/animation/hopsmash.ani'],
    segmentFx: [
      'character/swordman/effect/animation/hopsmash/sword.ani',
      'character/swordman/effect/animation/hopsmash/smash.ani',
    ],
    hitAni: 'common/hiteffect/animation/slashlarge1.ani',
    fallbackMs: [400, 900],
    certainty: 'inferred',
    source: 'swordman.chr [etc motion] `Animation/HopSmashReady.ani` + `Animation/HopSmash.ani`（exact+fuzzy）；effect hopsmash/sword|smash.ani；hopsmash.atk（physic）',
  },
  // 剑士 瞬间斩 MomentarySlash #9（skill/swordman/momentaryslash.skl）
  '0:9': {
    job: 0,
    skillId: 9,
    name: '瞬间斩',
    motions: ['momentaryslash'],
    motionAnis: ['character/swordman/animation/momentaryslash.ani'],
    segmentFx: ['character/swordman/effect/animation/momentaryslash.ani'],
    hitAni: 'common/hiteffect/animation/slashsmall2.ani',
    fallbackMs: [1055],
    certainty: 'inferred',
    source: 'swordman.chr [etc motion] `Animation/MomentarySlash.ani`（exact；不与 MomentarySlashEx 混用）；effect momentaryslash.ani；momentaryslash.atk',
  },
  // 格斗 碎骨低踢 CrashLowKick #4（skill/fighter/crashlowkick.skl）
  '1:4': {
    job: 1,
    skillId: 4,
    name: '碎骨低踢',
    motions: ['crashlowkick'],
    motionAnis: ['character/fighter/animation/crashlowkick.ani'],
    segmentFx: ['character/fighter/effect/animation/crashlowkick/kick.ani'],
    hitAni: 'common/hiteffect/animation/slashsmall1.ani',
    fallbackMs: [740],
    certainty: 'inferred',
    source: 'fighter.chr [etc motion] `Animation/CrashLowKick.ani`（exact）；effect crashlowkick/kick.ani；crashlowkick.atk（physic）',
  },
  // 格斗 上勾拳 LiftUpper #5（skill/fighter/liftupper.skl）
  '1:5': {
    job: 1,
    skillId: 5,
    name: '上勾拳',
    motions: ['liftupper'],
    motionAnis: ['character/fighter/animation/liftupper.ani'],
    segmentFx: [null],
    hitAni: 'common/hiteffect/animation/slashsmall1.ani',
    fallbackMs: [740],
    certainty: 'inferred',
    source: 'fighter.chr [etc motion] `Animation/LiftUpper.ani`（exact）；effect 目录无同名特效（如实 null）；liftupper.atk（physic）',
  },
  // 格斗 崩拳 ClosePunch #19（skill/fighter/closepunch.skl）
  '1:19': {
    job: 1,
    skillId: 19,
    name: '崩拳',
    motions: ['closepunch'],
    motionAnis: ['character/fighter/animation/closepunch.ani'],
    segmentFx: ['character/fighter/effect/animation/closepunchexecute.ani'],
    hitAni: 'common/hiteffect/animation/slashsmall1.ani',
    fallbackMs: [900],
    certainty: 'inferred',
    source: 'fighter.chr [etc motion] `Animation/ClosePunch.ani`（exact）；effect closepunchexecute.ani；closepunch.atk（physic）',
  },
  // 格斗 下段踢 SingleKick #46（skill/fighter/singlekick.skl）
  '1:46': {
    job: 1,
    skillId: 46,
    name: '下段踢',
    motions: ['singlekick'],
    motionAnis: ['character/fighter/animation/singlekick.ani'],
    segmentFx: ['character/fighter/effect/animation/singlekick.ani'],
    hitAni: 'common/hiteffect/animation/slashsmall1.ani',
    fallbackMs: [530],
    certainty: 'inferred',
    source: 'fighter.chr [etc motion] `Animation/SingleKick.ani`（exact）；effect singlekick.ani；singlekick.atk（physic）',
  },
  // 格斗 旋风腿 WhirlWindKick #58（skill/fighter/whirlwindkick.skl）
  '1:58': {
    job: 1,
    skillId: 58,
    name: '旋风腿',
    motions: ['whirlwindkick'],
    motionAnis: ['character/fighter/animation/whirlwindkick.ani'],
    segmentFx: ['character/fighter/effect/animation/whirlwindkick.ani'],
    hitAni: 'common/hiteffect/animation/slashsmall2.ani',
    fallbackMs: [320],
    certainty: 'inferred',
    source: 'fighter.chr [etc motion] `Animation/WhirlWindKick.ani`（exact）；effect whirlwindkick.ani；whirlwindkick.atk（physic）',
  },
  // 法师 魔杖刺击 Thrust #4（skill/mage/thrust.skl）
  '3:4': {
    job: 3,
    skillId: 4,
    name: '魔杖刺击',
    motions: ['thrust'],
    motionAnis: ['character/mage/animation/thrust.ani'],
    segmentFx: ['character/mage/effect/animation/thrustover.ani'],
    hitAni: 'common/hiteffect/animation/magichit1.ani',
    fallbackMs: [660],
    certainty: 'inferred',
    source: 'mage.chr [etc motion] `Animation/Thrust.ani`（exact）；effect thrustover.ani（thrustunder 下层未接，见遗留）；thrust.atk（physic）',
  },
  // 法师 上挑 UpperSwing #12（skill/mage/upperswing.skl）
  '3:12': {
    job: 3,
    skillId: 12,
    name: '上挑',
    motions: ['upperswing'],
    motionAnis: ['character/mage/animation/upperswing.ani'],
    segmentFx: ['character/mage/effect/animation/upperswing.ani'],
    hitAni: 'common/hiteffect/animation/magichit1.ani',
    fallbackMs: [686],
    certainty: 'inferred',
    source: 'mage.chr [etc motion] `Animation/UpperSwing.ani`（exact）；effect upperswing.ani；upperswing.atk（physic）',
  },
  // 法师 挥击 Swing #13（skill/mage/swing.skl）
  '3:13': {
    job: 3,
    skillId: 13,
    name: '挥击',
    motions: ['swing'],
    motionAnis: ['character/mage/animation/swing.ani'],
    segmentFx: ['character/mage/effect/animation/swing.ani'],
    hitAni: 'common/hiteffect/animation/magichit1.ani',
    fallbackMs: [720],
    certainty: 'inferred',
    source: 'mage.chr [etc motion] `Animation/Swing.ani`（exact；不与 SwingEx 混用）；effect swing.ani；swing.atk（physic）',
  },
  // 法师 手刀 HandStrike #14（skill/mage/handstrike.skl；动作/特效含 10000 哨兵帧，非哨兵 620/560ms）
  '3:14': {
    job: 3,
    skillId: 14,
    name: '手刀',
    motions: ['handstrike'],
    motionAnis: ['character/mage/animation/handstrike.ani'],
    segmentFx: ['character/mage/effect/animation/handstrike.ani'],
    hitAni: 'common/hiteffect/animation/magichit1.ani',
    fallbackMs: [620],
    certainty: 'inferred',
    source: 'mage.chr [etc motion] `Animation/HandStrike.ani`（exact）；effect handstrike.ani；handstrike.atk（physic）；非哨兵时长 620/560ms（10000 帧为哨兵）',
  },
  // 圣职 上挑 AntiairUpper #1（skill/priest/antiairupper.skl）
  '4:1': {
    job: 4,
    skillId: 1,
    name: '上挑',
    motions: ['antiairupper'],
    motionAnis: ['character/priest/animation/antiairupper.ani'],
    segmentFx: ['character/priest/effect/animation/antiairupper/front.ani'],
    hitAni: 'common/hiteffect/animation/slashsmall1.ani',
    fallbackMs: [780],
    certainty: 'inferred',
    source: 'priest.chr [etc motion] `Animation/AntiairUpper.ani`（exact）；effect antiairupper/front.ani（back 下层未接）；antiairupper.atk（physic）',
  },
  // 圣职 大摆锤 GiantSwing #5（skill/priest/giantswing.skl）
  '4:5': {
    job: 4,
    skillId: 5,
    name: '大摆锤',
    motions: ['giantswing'],
    motionAnis: ['character/priest/animation/giantswing.ani'],
    segmentFx: ['character/priest/effect/animation/giantswing/finish.ani'],
    hitAni: 'common/hiteffect/animation/slashlarge1.ani',
    fallbackMs: [540],
    certainty: 'inferred',
    source: 'priest.chr [etc motion] `Animation/GiantSwing.ani`（exact；GiantSwingReady/Final 另段未接）；effect giantswing/finish.ani；giantswing.atk（physic）',
  },
  // 圣职 碎岩锤 ChoppingHammer #33（skill/priest/choppinghammer.skl）
  '4:33': {
    job: 4,
    skillId: 33,
    name: '碎岩锤',
    motions: ['choppinghammer'],
    motionAnis: ['character/priest/animation/choppinghammer.ani'],
    segmentFx: ['character/priest/effect/animation/choppinghammer.ani'],
    hitAni: 'common/hiteffect/animation/slashsmall2.ani',
    fallbackMs: [500],
    certainty: 'inferred',
    source: 'priest.chr [etc motion] `Animation/ChoppingHammer.ani`（exact）；effect choppinghammer.ani；choppinghammer.atk（physic）',
  },
  // 圣职 俯身直拳 DuckingStraight #56（skill/priest/duckingstraight.skl）
  '4:56': {
    job: 4,
    skillId: 56,
    name: '俯身直拳',
    motions: ['duckingstraight'],
    motionAnis: ['character/priest/animation/duckingstraight.ani'],
    segmentFx: ['character/priest/effect/animation/duckingstraight.ani'],
    hitAni: 'common/hiteffect/animation/slashsmall1.ani',
    fallbackMs: [480],
    certainty: 'inferred',
    source: 'priest.chr [etc motion] `Animation/DuckingStraight.ani`（exact；Ducking 预备段未接）；effect duckingstraight.ani；duckingstraight.atk（physic）',
  },
  // 盗贼 烈焰斩 FlameCut #5（skill/thief/flamecut.skl）
  '6:5': {
    job: 6,
    skillId: 5,
    name: '烈焰斩',
    motions: ['flamecut'],
    motionAnis: ['character/thief/animation/flamecut.ani'],
    segmentFx: ['character/thief/effect/animation/flamecut.ani'],
    hitAni: 'common/hiteffect/animation/slashsmall2.ani',
    fallbackMs: [780],
    certainty: 'inferred',
    source: 'thief.chr [etc motion] `Animation/FlameCut.ani`（exact）；effect flamecut.ani；flamecut.atk（magic）',
  },
  // 盗贼 手里剑 Shuriken #24（skill/thief/shuriken.skl）
  '6:24': {
    job: 6,
    skillId: 24,
    name: '手里剑',
    motions: ['shuriken'],
    motionAnis: ['character/thief/animation/shuriken.ani'],
    segmentFx: ['character/thief/effect/animation/shuriken/kunai_air_none.ani'],
    hitAni: 'common/hiteffect/animation/slashsmall1.ani',
    fallbackMs: [400],
    certainty: 'inferred',
    source: 'thief.chr [etc motion] `Animation/Shuriken.ani`（exact；ShurikenJump 空中段未接）；effect shuriken/kunai_air_none.ani（无 .atk → 判定仍通用矩形）',
  },
  // 盗贼 踝切 AnkleCut #26（skill/thief/anklecut.skl）
  '6:26': {
    job: 6,
    skillId: 26,
    name: '踝切',
    motions: ['anklecut'],
    motionAnis: ['character/thief/animation/anklecut.ani'],
    segmentFx: ['character/thief/effect/animation/anklecut/spin1.ani'],
    hitAni: 'common/hiteffect/animation/slashsmall1.ani',
    fallbackMs: [400],
    certainty: 'inferred',
    source: 'thief.chr [etc motion] `Animation/AnkleCut.ani`（exact）；effect anklecut/spin1.ani；anklecut.atk（physic）',
  },
}

/**
 * 按 `${job}:${skillId}` 取技能表现；先精确键（如女枪 BBQ `5:14` 有独立条目：atanimation/aerialknee.ani 510ms），
 * 找不到时女枪（job 5）才回退男枪（job 2）同名技能（本批 #12/#47 男女枪时长一致：400/200、200）。
 */
export function lookupSkillPresentation(job: number, skillId: number): SkillPresentationEntry | undefined {
  const direct = SKILL_PRESENTATION[`${job}:${skillId}`]
  if (direct) return direct
  if (job === 5) return SKILL_PRESENTATION[`2:${skillId}`]
  return undefined
}

/** 本批剑士 4 技能的 skillId（用于通用分支前的专属表现）。 */
export const SWORDMAN_BATCH1_SKILLS: readonly number[] = [46, 8, 5, 77]

/** 普攻（剑士近战三段）命中特效（`.atk` 无 hit effect 字段 → 取 `common/hiteffect/animation/slashsmall*`，真实存在，产品可解析 200ms）。 */
export const NORMAL_ATTACK_HIT_FX: Record<number, string> = {
  0: 'common/hiteffect/animation/slashsmall1.ani',
}

/**
 * 本批预载用 `.ani`：技能动作 + 当段特效 + 命中特效（`preloadEffectAnis` 读取缓存；动作 `.ani` 另由 ensurePaperdollMotion 绑定 rig 层）。
 */
export function skillPresentationPreloadAnis(): string[] {
  const out: string[] = []
  for (const e of Object.values(SKILL_PRESENTATION)) {
    for (const p of e.motionAnis) out.push(p)
    for (const p of e.segmentFx) if (p) out.push(p)
    if (e.hitAni) out.push(e.hitAni)
  }
  for (const p of Object.values(NORMAL_ATTACK_HIT_FX)) out.push(p)
  return Array.from(new Set(out.filter(Boolean)))
}

/** 剑士（job 0）技能动作 stem 列表（供 `preloadCombatMotions` 扩到非枪手）。 */
export const SWORDMAN_SKILL_MOTIONS: readonly string[] = Array.from(
  new Set(SWORDMAN_BATCH1_SKILLS.flatMap((id) => SKILL_PRESENTATION[`0:${id}`]?.motions ?? [])),
)

/**
 * t148：按职业聚合表驱动技能动作 stem（去重）。供 `preloadCombatMotions` 对各职业预载；
 * 与 t138 的剑士专用常量不同，返回该职业**所有**已登记键（含第二批）。
 */
export function skillPresentationMotionsForJob(job: number): string[] {
  const out = new Set<string>()
  for (const e of Object.values(SKILL_PRESENTATION)) {
    if (e.job !== job) continue
    for (const m of e.motions) out.add(m)
  }
  return Array.from(out)
}

/** t148：表内全部已登记键（`${job}:${skillId}`），供推导/报告/测试统计。 */
export function skillPresentationKeys(): string[] {
  return Object.keys(SKILL_PRESENTATION)
}
