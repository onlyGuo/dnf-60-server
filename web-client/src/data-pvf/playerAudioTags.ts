// t137：玩家事件音效映射（纯数据 + 纯函数，可单测）。
//
// 数据依据：game-files/ch12/audio.xml 实际标签（r137 探针；t132 docs/reverse/audio-system.md §? 表）：
//   职业前缀来自 audio.xml EFFECT FILE 目录（不是猜测）：
//     sounds\char\swordman → SM（鬼剑士 job 0）
//     sounds\char\fighter  → FT（格斗家 job 1）
//     sounds\char\gunner   → GN（神枪手 job 2）
//     sounds\char\wizard   → WZ（魔法师 job 3）  ← 注意：任务书曾假设 WZ=格斗家，实测 WZ 在 wizard 目录，FT 才是格斗家
//     sounds\char\priest   → PR（圣职者 job 4）
//     sounds\char\gunner_f → FG（神枪手(女) job 5）
//     sounds\char\thief    → TF（暗夜使者 job 6）
//     sounds\char\fighter_m→ MF（格斗家(男) job 7）
//
// 事件语义与触发时点：字段名/标签命名直读的 [推断/中]；PC 调用点尚未静态定位（t132 §7 遗留）→ 本表为**显式回退**，
// 触发时机（挥砍起手帧/受击帧/死亡瞬间）为 [待证]，待 PC 录屏/动态实测校准（t97 后续）。
// 未映射（audio.xml 无对应挥砍事件标签，或语义未确认）：job 2/5/6/7 的挥砍（均无 R_XX_ATK 挥砍组）。
//   → 这些职业缺失标签时 pickPlayerAudioTag 返回 ''，引擎不播（不猜标签、不造音效）。
//   - t142（R20-F2 更正）：job 6 跳跃标签 `TF_JUMP` **真实存在**（audio.xml L1547，`sounds\char\thief\tf_jump.wav`）→ 已加回 jump。
//     旧注释/报告/测试误称「无 TF_JUMP」，导致暗夜使者起跳无声，本轮更正。
//   - 攻击候选（真实存在、**语义未确认 → 仍未接**，不猜）：
//       · job 6 暗夜使者：`R_TF_ATK12`（RANDOM → TF_ATK12_01/02 各 50）、`TF_ATK12_01/02`、`TF_ATK3`、`TF_ATK4`（`sounds\char\thief\`，audio.xml 实测）；
//       · job 5 女枪手：`R_FG_HIT`/`FG_HIT_01/02`（名字是 HIT 不是挥砍，是否普攻挥砍音未证）；
//       · job 2 神枪手：无 GN_*ATK 组（仅 GN_JUMP/GN_DMG/GN_DIE/GN_GUNGURAD 等）；
//       · job 7 男格斗家：`MF_1ATK..4ATK`/`MF_DASHATK`/`MF_JUMPATK` 等（无 R_MF_ATK* 随机组；是否普攻挥砍未证）。
//     这些候选需 PC 录屏/反编译确认调用点后才接（t142 报告 §遗留）。
//
// 标签备注：
//   - R_SM_ATK = RANDOM[SM_ATK_01..03 33/33/34]；R_SM_DMG = RANDOM[SM_DMG_01..03]；SM_DIE / SM_JUMP 为 EFFECT。
//   - R_PR_ATK_01/02/03 为圣职者三段普攻的 RANDOM 组（各 4/4/2 个成员）；按连段序号 1..3 取。
//   - R_GN_DIE / R_FG_DIE 为 RANDOM 包装的 GN_DIE_01..03 / FG_DIE_01..03；R_FT_DIE 100% → FT_DIE。
//   - WZ_ATK / WZ_DMG / WZ_DIE / WZ_JUMP 均为实测存在的标签（魔法师）。R_WZ_ATK / R_WZ_DMG 为 RANDOM 组。
//   - TF_JUMP / TF_DIE 为 EFFECT；R_TF_DMG = RANDOM[TF_DMG_01..03 35/35/30]。

export type PlayerAudioEvent = 'attack' | 'damage' | 'die' | 'jump'

export interface PlayerAudioJobTags {
  attack?: string | string[]
  damage?: string
  die?: string
  jump?: string
}

/** 职业 job（a12Client BASE_JOB_NAMES / pvfCatalog JOB_CONFIG）→ 事件标签（字符串，或按连段 1..3 的数组）。 */
export const PLAYER_AUDIO_TAGS: Record<number, PlayerAudioJobTags> = {
  0: { attack: 'R_SM_ATK', damage: 'R_SM_DMG', die: 'SM_DIE', jump: 'SM_JUMP' },
  1: { attack: 'R_FT_ATK', damage: 'R_FT_DMG', die: 'R_FT_DIE', jump: 'FT_JUMP' },
  2: { damage: 'R_GN_DMG', die: 'R_GN_DIE', jump: 'GN_JUMP' },
  3: { attack: 'R_WZ_ATK', damage: 'R_WZ_DMG', die: 'WZ_DIE', jump: 'WZ_JUMP' },
  4: {
    attack: ['R_PR_ATK_01', 'R_PR_ATK_02', 'R_PR_ATK_03'],
    damage: 'R_PR_DMG',
    die: 'PR_DIE',
    jump: 'PR_JUMP',
  },
  5: { damage: 'R_FG_DMG', die: 'R_FG_DIE', jump: 'FG_JUMP' },
  // t142（R20-F2）：TF_JUMP 真实存在（audio.xml L1547）→ 加回 jump。攻击候选 R_TF_ATK12/TF_ATK* 见文件头说明（语义未确认，未接）。
  6: { damage: 'R_TF_DMG', die: 'TF_DIE', jump: 'TF_JUMP' },
  7: { damage: 'R_MF_DMG', die: 'MF_DIE', jump: 'MF_JUMP' },
}

/**
 * 取玩家事件音效标签（空串 = 该职业该事件无数据标签，不播）。
 * @param job 职业编号（0..7）
 * @param event 事件：attack=普攻挥砍起手；damage=受击；die=死亡；jump=跳跃
 * @param comboStep 仅圣职者 attack 用（1..3 → R_PR_ATK_01/02/03）；越界/非数回退 1
 */
export function pickPlayerAudioTag(job: number, event: PlayerAudioEvent, comboStep = 1): string {
  const tags = PLAYER_AUDIO_TAGS[job]
  if (!tags) return ''
  const v = tags[event]
  if (typeof v === 'string') return v
  if (Array.isArray(v) && v.length > 0) {
    const step = Number.isFinite(comboStep) ? Math.max(1, Math.min(v.length, Math.floor(comboStep))) : 1
    return v[step - 1] ?? v[0]
  }
  return ''
}
