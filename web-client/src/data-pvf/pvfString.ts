// t110（t96 §5.1 / t109 提示审计）：PVF `.str` 字符串表解析与提示文本清洗（纯函数，无 DOM/Worker 依赖）。
//  - 表格式：`<key>><value>` 每行一条（行首 `//` 注释）；值可含 `<npc::2>` 等游戏内富文本标签，原样保留。
//  - `string.lst`：`<表号>\t\`路径\``，A12 共 21 张中文表（0 Character / 1 Common / 2 Dungeon / 3 equipment / 4 Etc /
//    5 ItemShop / 6 Map / 7 Monster / 8 Npc / 9 PassiveObject / 10 Pet / 11 Quest / 12 Skill / 13 stackable /
//    14 Town / 15 WorldMap / 16 Creature / 17 AICharacter / 18 EpicQuest / 19 Region / 20 UI）。
//  - `<table::key>` 链接由 `resolveStrLinks` 解析（worker 的 resolveStringLinks 与测试共用同一正则）。
//  - 提示文案清洗：`etc/etc.chn.str` 的 `game_server_msg_133` 原文带「活动相关，后续确认))」前缀与活动长句；
//    `cleanPvfHintText` 只取含目标关键词的真实原句（不臆造 PVF 不存在的原文，t109 要求）。

/** 解析一张 `.str` 表的全部 `key → value`（value 保留原文，含标签/字面 `\n`）。 */
export function parseStringTable(text: string): Map<string, string> {
  const tbl = new Map<string, string>()
  for (const line of text.split(/\r?\n/)) {
    if (!line || line.startsWith('//')) continue
    const gt = line.indexOf('>')
    if (gt <= 0) continue
    const key = line.slice(0, gt).trim()
    if (!key) continue
    tbl.set(key, line.slice(gt + 1).trim())
  }
  return tbl
}

/** 解析 `string.lst`：表号 → 归一化（小写）的 `.str` PVF 路径。 */
export function parseStringLst(text: string): Map<number, string> {
  const out = new Map<number, string>()
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.split('//')[0].trim()
    if (!line || line.startsWith('#')) continue
    let sep = 0
    while (sep < line.length && ((line[sep] >= '0' && line[sep] <= '9') || line[sep] === '-')) sep++
    if (sep === 0) continue
    const id = parseInt(line.slice(0, sep), 10)
    const path = line.slice(sep).replace(/[`"]/g, '').replace(/\\/g, '/').trim().toLowerCase()
    if (!Number.isNaN(id) && path) out.set(id, path)
  }
  return out
}

/** `<table::key>` 引用。 */
export interface StrRef {
  table: number
  key: string
}

/** 提取文本中的第一个 `<n::key>` 引用（如 `tutorialinfo.etc` 的 `<4::tutorial_text_6>`）；无 → null。 */
export function extractStrRef(raw: string): StrRef | null {
  const m = /<(\d+)::([^>`]+)`?>/.exec(raw)
  if (!m) return null
  const table = parseInt(m[1], 10)
  const key = m[2].trim()
  if (Number.isNaN(table) || !key) return null
  return { table, key }
}

/**
 * 解析 `<table::key>` 链接（与 pvfWorker.resolveStringLinks 同一正则/语义；找不到的引用原样保留）。
 * `lookup(table, key)` 返回 undefined 表示该表/键不存在。
 */
export function resolveStrLinks(text: string, lookup: (table: number, key: string) => string | undefined): string {
  if (!text.includes('::')) return text
  return text.replace(/<(\d+)::([^>`]+)`?>/g, (full, tidStr, rawKey) => {
    const tid = parseInt(String(tidStr), 10)
    const key = String(rawKey).trim()
    const v = lookup(tid, key)
    return v !== undefined ? v : full
  })
}

/** `game_server_msg_*` 活动提示的固定前缀（真实原文 `活动相关，后续确认))…`，见 etc/etc.chn.str）。 */
const PVF_ACTIVITY_HINT_PREFIX = '活动相关，后续确认))'

/**
 * t110/t109：清洗 PVF 提示原文。
 *  - 去 `活动相关，后续确认))` 前缀；
 *  - 按换行（真实换行或字面 `\n`）拆句；
 *  - 给了 `keyword` 时只取含关键词的真实原句（如 game_server_msg_133 → 「物品栏空间不足！」）。
 * 不匹配任何句子时回退到去前缀后的整段原文（仍是 PVF 原文，不改写）。
 */
export function cleanPvfHintText(raw: string | null | undefined, keyword?: string): string {
  let t = (raw ?? '').replace(/\r/g, '').trim()
  if (!t) return ''
  if (t.startsWith(PVF_ACTIVITY_HINT_PREFIX)) t = t.slice(PVF_ACTIVITY_HINT_PREFIX.length).trim()
  const parts = t.split(/\\n|\n/).map((s) => s.trim()).filter(Boolean)
  if (keyword) {
    const hit = parts.find((p) => p.includes(keyword))
    if (hit) return hit
  }
  return parts.join(' ').trim()
}
