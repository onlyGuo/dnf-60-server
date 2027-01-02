// t121（t109 HINT-ERR-06/07 可选项）：main.ts 中其余「（错误码 N）」直出协议文案 → 统一的 kind/code 文案表（纯函数，无 DOM）。
// 现状（t109 HINT-ERR-06）：学习技能/任务完成/强化/分解/邮件/创建角色失败等直接拼 `失败 (错误码 N)`；PVF 无统一错误码表。
// 口径（与 t116 errorText.ts 一致）：已知码 → 可读中文（不带「（错误码 N）」）；未知码 → 保底文案 + 「（错误码 N）」保留诊断；
//   文案可用 `setGenericErrorOverrides` 注入 profile `hintErrors`（键 `kind:code` 优先，其次 `kind`）覆盖 → 数据驱动。
// 码值全部来自服务端脚本只读核对（src/main/resources/scripts-ch12，2027-01-02）：
//  - 1:31 BUY_SKILL（channel/1_31_BUY_SKILL.js @desc；lib/skills.js learn）：0x12(18) 等级/前置/上限不满足；0x15(21) 参数/技能无效；0x16(22) SP 不足。
//  - 1:36 FINISH_QUEST（lib/quests.js completeCore）：0x13(19) 未接取/非进行中/已交付、或 [seeking] 所需金币/胜点/物品不足（`error || 0x13`）。
//  - 强化（lib/upgrade.js upgrade @returns）：17 状态不对（不在城镇）、19 模式不支持（增幅）、4 装备不符、199 已锁定、22 材料不符、
//    23 不可强化部位、13 已达上限/无规则、10 金币不足、7 破碎产物背包满。
//  - 分解（lib/disjoint.js）：23 不可分解/非装备、17 无效/锁定/不在城镇、4 背包满。
//  - 邮件（lib/mail.js send @returns）：19 收件人不存在、7 不能寄给自己、23 物品不可邮寄、10 金币不足/邮费不足、17 无效。
//  - 创建角色 main.ts 既有 18 → 「该角色名已存在，请换一个名字」（保留在 main 的专门判断，不经本表）。
// PC 实际提示文案未实测 → 以下均标「说明性中文，待证」；未改 `protocol/errorText.ts`（t116 的 18 键/default 表不动）。

/** 每类失败的保底文案（未知码时追加「（错误码 N）」）。 */
export const GENERIC_ERROR_BASE: Readonly<Record<string, string>> = {
  'char-create': '创建失败',
  'learn-skill': '学习技能失败',
  'quest-finish': '任务尚未满足完成条件',
  upgrade: '强化失败',
  disjoint: '分解失败',
  'mail-send': '发送邮件失败',
}

/** 已知码专用文案（`kind:code` → 文案，无错误码后缀；说明性中文，PVF 无对应 key，PC 未实测）。 */
export const GENERIC_ERROR_CODES: Readonly<Record<string, string>> = {
  // 1:31 学习技能（0x12/0x15/0x16）
  'learn-skill:18': '等级、前置技能或技能等级上限不满足',
  'learn-skill:21': '技能参数无效，无法学习该技能',
  'learn-skill:22': '技能点（SP）不足，无法学习该技能',
  // 1:36 任务完成（0x13）
  'quest-finish:19': '任务尚未满足完成条件',
  // 强化（lib/upgrade.js）
  'upgrade:17': '当前状态无法强化（请回到城镇再试）',
  'upgrade:19': '不支持的强化模式',
  'upgrade:4': '要强化的装备不符',
  'upgrade:199': '装备已锁定，无法强化',
  'upgrade:22': '强化材料不符或数量不足',
  'upgrade:23': '该部位不可强化',
  'upgrade:13': '装备已达强化上限',
  'upgrade:10': '金币不足，无法强化',
  'upgrade:7': '背包空间不足，无法接收破碎产物',
  // 分解（lib/disjoint.js）
  'disjoint:23': '该物品不可分解',
  'disjoint:17': '当前状态无法分解该物品',
  'disjoint:4': '背包空间不足，无法分解',
  // 邮件（lib/mail.js send）
  'mail-send:19': '收件人不存在，无法发送邮件',
  'mail-send:7': '不能给自己发送邮件',
  'mail-send:23': '该物品不可邮寄',
  'mail-send:10': '金币不足，无法支付邮费',
  'mail-send:17': '邮件发送失败，请检查收件人名称与附件',
}

let genericOverrides: Record<string, string> | null = null

/** t121：注入覆盖表（main.ts loadHintTexts 传入与 errorText 相同的合并 overrides；传 null 重置）。 */
export function setGenericErrorOverrides(ov: Record<string, string> | null): void {
  genericOverrides = ov ?? null
}

/** 内部：`kind:code` 优先，其次 `kind`；空串不生效。 */
function genericOverride(kind: string, code: number): string | null {
  const ov = genericOverrides
  if (!ov) return null
  const v = ov[`${kind}:${code}`] ?? ov[kind]
  return typeof v === 'string' && v.trim() ? v.trim() : null
}

/**
 * 生成某类协议失败的提示文案：
 *  1) overrides（profile hintErrors `kind:code` → `kind`）优先；
 *  2) 已知码（GENERIC_ERROR_CODES）→ 可读中文，不带「（错误码 N）」；
 *  3) 未知码 → `${base}（错误码 N）`（保留错误码用于诊断/反馈）；
 *  4) 未知 kind → null（调用方不覆盖原有行为）。
 */
export function genericErrorText(kind: string, code: number): string | null {
  const c = Number.isFinite(code) ? code : 0
  const o = genericOverride(kind, c)
  if (o) return o
  const known = GENERIC_ERROR_CODES[`${kind}:${c}`]
  if (known) return known
  const base = GENERIC_ERROR_BASE[kind]
  if (!base) return null
  return `${base}（错误码 ${c}）`
}