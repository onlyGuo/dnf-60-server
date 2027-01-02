// t147：`.chr [weapon wav]` 武器音效标签选择（纯函数，无 DOM/Worker 依赖，可单测）。
//
// 数据依据（A12 `game-files/ch12/Script.pvf` 实测：`PvfReader.list_dir('character')` 只有 8 个 `.chr`）：
//   - swordman / fighter / atfighter / mage / priest / thief / gunner / atgunner，每个文件的 `[weapon wav]` 都是 6 块（与该职业武器顺序一致）。
//   - 48 块中 30 块非空、共 90 个标签（62 个唯一），**全部存在于 `audio.xml`**（missing=[]；RANDOM 或 EFFECT）。
//   - gunner / atgunner 的 12 块**全空** → 枪手没有武器 wav，不臆造。
//   - 块内标签顺序：
//       · 4 个 = 挥砍 A、挥砍 B、命中 A_HIT、命中 B_HIT（swordman / fighter / atfighter）
//         例：短剑 `R_MINERALSWDA`（RANDOM→MINERALSWDA_01..03）、`MINERALSWDB`（EFFECT minSwdB.wav）、
//             `R_MINERALSWDA_HIT`（RANDOM→MINERALSWDA_HIT_01..03）、`MINERAL_SWDB_HIT`（EFFECT minSwdB_hit.wav）
//       · 2 个 = 挥砍、命中（mage / priest / thief）
//         例：法师法杖 `R_STAFF` / `R_STAFF_HIT`；盗贼短剑 `R_DAGGER`（RANDOM→DAGGER_01/02）/ `R_DAGGER_HIT`
//   - 真实 PVF 里块头的韩文武器名是 `//` 注释，已被 `parsePvfScript` 的注释剥离去掉 → 只在解析时保留块序（`ParsedChr.weaponWav`），
//     块序 → 武器目录的映射由下面的显式表给出（与 `.equ [item group name]` 及 `equipment/character/<job>/weapon/<dir>/` 交叉核对）。
//
// 确定度：数据/块序/标签存在性 = [PVF] 高；「挥砍 A/B 按连段奇偶交替」「命中 A/B 同样交替」「与角色 R_*_ATK 的取舍」= [推断/中]，
// PC 调用点未动态实测（docs/reverse/audio-system.md §7：EA3AD0 调用点未静态定位），触发时机 [待证]。
// 本模块只做纯选择；何时播（普攻起手 / 命中成功）由 dungeonEngine 决定。

export type WeaponWavKind = 'swing' | 'hit'

/**
 * 各职业 `.chr [weapon wav]` 块序 → 武器目录名（装备路径 `/weapon/<dir>/` 的小写目录名；`''` = 该块为空/UNKNOWN）。
 * 映射依据：
 *   - swordman 块 0..5：소검(短剑)=ssword、도(刀)=katana、둔기(钝器)=club、대검(巨剑)=hsword、UNKNOWN(空)、광검(光剑)=beamsword
 *   - fighter / atfighter 块 0..5：너클=knuckle、건틀릿=gauntlet、클로=claw、권투 글러브=boxglove、UNKNOWN(空)、통파=tonfa
 *   - mage 块 0..5：창=spear、봉=pole、로드=rod、스탭=staff、빗자루=broom、空
 *   - priest 块 0..5：십자가=cross、염주=rosary、토템=totem、낫=scythe、배틀 액스=axe、UNKNOWN(空)
 *   - thief 块 0..5：단검=dagger、쌍검=twinsword、바즈라=vajra、완드=wand、UNKNOWN(空)、차크람=chakram
 *   - gunner / atgunner 块 0..5：리볼버=revolver、오토매틱=automatic、머스켓=musket、핸드캐넌=hcannon、보우건=bowgun、UNKNOWN —— 但 12 块全部为空，无标签
 */
export const WEAPON_WAV_BLOCK_ORDER: Record<number, string[]> = {
  0: ['ssword', 'katana', 'club', 'hsword', '', 'beamsword'],
  1: ['knuckle', 'gauntlet', 'claw', 'boxglove', '', 'tonfa'],
  2: ['revolver', 'automatic', 'musket', 'hcannon', 'bowgun', ''],
  3: ['spear', 'pole', 'rod', 'staff', 'broom', ''],
  4: ['cross', 'rosary', 'totem', 'scythe', 'axe', ''],
  5: ['revolver', 'automatic', 'musket', 'hcannon', 'bowgun', ''],
  6: ['dagger', 'twinsword', 'vajra', 'wand', '', 'chakram'],
  7: ['knuckle', 'gauntlet', 'claw', 'boxglove', '', 'tonfa'],
}

/**
 * `.equ [item group name]` 与武器目录名不一致的别名（真实 PVF：swordman hsword→lswd、fighter boxglove→bglove、
 * thief twinsword→twinswd、swordman beamsword→beamswd）。`PaperdollRig.weaponKey` 取自装备路径目录名，
 * 正常不会命中别名；这里只为按 `[item group name]` 传键的调用方兜底。
 */
const WEAPON_KEY_ALIASES: Record<string, string> = {
  lswd: 'hsword',
  bglove: 'boxglove',
  twinswd: 'twinsword',
  beamswd: 'beamsword',
}

/** 该职业 + 武器目录名对应的 `[weapon wav]` 块索引（无映射返回 -1）。 */
export function weaponWavBlockFor(job: number, weaponKey: string | null | undefined): number {
  const order = WEAPON_WAV_BLOCK_ORDER[job]
  if (!order) return -1
  let key = (weaponKey ?? '').trim().toLowerCase()
  if (!key) return -1
  if (WEAPON_KEY_ALIASES[key]) key = WEAPON_KEY_ALIASES[key]
  const idx = order.indexOf(key)
  return idx >= 0 && order[idx] !== '' ? idx : -1
}

/**
 * 从 `.chr [weapon wav]` 块（按文件内顺序）选出本次普攻的武器音标签。
 *
 * @param weaponWav  `ParsedChr.weaponWav`（按块序；空块为 []）
 * @param job        职业号（0..7）
 * @param weaponKey  当前武器目录名（`PaperdollRig.weaponKey`，如 `club` / `staff` / `dagger`）
 * @param comboStep  普攻段号（1/2/3；缺省 1）
 * @param kind       'swing' = 挥砍起手（A/B），'hit' = 命中（A_HIT/B_HIT）
 * @returns 标签或 `''`（无块/块空/无映射/枪手空块 → 不播，不猜）
 *
 * 规则（[推断/中]，待 PC 实测）：
 *   - 4 标签块：奇数段 → tags[0]/tags[2]，偶数段 → tags[1]/tags[3]（A/B 交替）；
 *   - 2 标签块：挥砍/命中各一个，不随段号变化；
 *   - 其它长度（未知 PVF）：挥砍取首个，命中取第 3 个（若存在）否则第 2 个。
 */
export function pickWeaponWav(
  weaponWav: string[][] | null | undefined,
  job: number,
  weaponKey: string | null | undefined,
  comboStep: number,
  kind: WeaponWavKind,
): string {
  if (!weaponWav || weaponWav.length === 0) return ''
  const idx = weaponWavBlockFor(job, weaponKey)
  if (idx < 0) return ''
  const tags = weaponWav[idx]
  if (!tags || tags.length === 0) return ''
  const step = Number.isFinite(comboStep) && comboStep >= 1 ? Math.floor(comboStep) : 1
  const alt = step % 2 === 1 ? 0 : 1 // 奇数段 A、偶数段 B
  if (kind === 'swing') {
    return tags.length >= 4 ? (tags[alt] ?? '') : (tags[0] ?? '')
  }
  if (tags.length >= 4) return tags[2 + alt] ?? ''
  if (tags.length >= 2) return tags[1] ?? ''
  return ''
}
