// 独立复核（线 B / t15）：用真实 Script.pvf 原文（由 dump-a12-scripts.py 导出）回放线 B 的 TS 解析器，
// 并与 t5 导出的 analysis/pvf/params/*.json 逐字段对拍。
// 用法：node scripts/line-b/replay-a12-scripts.mjs --texts <a12-scripts-text.json> --json <out.json>
// 只读：不改产品源码；写出的 JSON 供报告引用。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseAtkScript } from '../../src/data-pvf/atkParser.ts'
import { parseMobScript } from '../../src/data-pvf/mobParser.ts'
import { parseSklScript } from '../../src/data-pvf/sklParser.ts'
import { parseChrScript } from '../../src/data-pvf/chrParser.ts'

const here = path.dirname(fileURLToPath(import.meta.url))
const wc = path.resolve(here, '..', '..')
const root = path.resolve(wc, '..')
const args = process.argv.slice(2)
const opt = (name, dflt) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : dflt
}
const textsPath = opt('--texts', path.join(root, 'docs', 'verify', 'line-b', 'evidence', 'a12-scripts-text.json'))
const jsonOut = opt('--json', path.join(root, 'docs', 'verify', 'line-b', 'evidence', 'replay-a12-scripts.json'))
const PARAMS_DIR = path.join(root, 'analysis', 'pvf', 'params')
const FIXTURES_DIR = path.join(wc, 'tests', 'data-pvf', 'fixtures')
const loadJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'))

const dump = loadJson(textsPath)
const report = { generatedAt: new Date().toISOString(), node: process.version, texts: path.relative(root, textsPath), kinds: {}, fixtures: {}, issues: [] }

const norm = (s) => (typeof s === 'string' ? s.trim().toLowerCase() : s)
const stable = (o) => {
  if (Array.isArray(o)) return o.map(stable)
  if (o && typeof o === 'object') {
    const r = {}
    for (const k of Object.keys(o).sort()) r[k] = stable(o[k])
    return r
  }
  return o
}
const eq = (a, b) => JSON.stringify(stable(a)) === JSON.stringify(stable(b))
const numEq = (a, b) => a === b || (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < 1e-9)

/** 与 t5 导出对照：t5 对重复标签取“首次出现”，TS 解析器循环覆盖（取最后）。这里记录差异并区分“重复标签口径”。 */
function dupTagCount(text, key) {
  const re = new RegExp(`^\\s*\\[${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\]\\s+`, 'gim')
  return (text.match(re) || []).length
}

function replay(kind, parse, projector, expectedProjector, extraTextChecks) {
  const bucket = dump.kinds[kind]
  const texts = bucket.texts
  const params = loadJson(path.join(PARAMS_DIR, `${kind}.json`)).files
  const keys = Object.keys(texts)
  const stats = {
    total: keys.length, parsed: 0, threw: 0, empty: 0,
    diagnostics: {}, unknownFieldTop: {},
    comparedFields: {}, diffs: [], diffByField: {},
    duplicateTagDiffs: 0, genuineDiffs: [],
  }
  const diag = new Map(); const unk = new Map(); const byField = {}
  for (const key of keys) {
    const text = texts[key]
    let p
    try { p = parse(text, key); stats.parsed++ } catch (e) { stats.threw++; report.issues.push({ kind, key, stage: 'parse', error: String(e) }); continue }
    for (const d of p.diagnostics || []) { const code = typeof d === 'string' ? d : d.code; diag.set(code, (diag.get(code) || 0) + 1) }
    if (Array.isArray(p.unknownFields)) for (const u of p.unknownFields) unk.set(u, (unk.get(u) || 0) + 1)
    const exp = params[key]
    if (!exp) continue
    const pv = projector(p, key, text)
    const ev = expectedProjector(exp, key, text)
    for (const [f, v] of Object.entries(ev)) {
      stats.comparedFields[f] = (stats.comparedFields[f] || 0) + 1
      const got = pv[f]
      let same
      // 表示等价：t5 导出器把空反引号原样输出为 ``，解析器归一化为 ''。
      const repEqual = f === 'hitWav' && (v === '``' || v === '') && (got === '' || got === undefined)
      if (repEqual) same = true
      else if (Array.isArray(v) && Array.isArray(got)) same = v.length === got.length && v.every((x, i) => (x && typeof x === 'object') ? eq(x, got[i]) : (typeof x === 'number' ? numEq(x, got[i]) : eq(norm(x), norm(got[i]))))
      else if (typeof v === 'number' && typeof got === 'number') same = numEq(v, got)
      else if (typeof v === 'boolean' || typeof got === 'boolean') same = Boolean(v) === Boolean(got)
      else same = eq(norm(v), norm(got))
      if (!same) {
        byField[f] = (byField[f] || 0) + 1
        // 差异分类：
        //  - duplicate-tag：同名标签在文件中出现 >1 次，t5 导出取首个（kv[key][0]）、解析器循环覆盖取末个 → 口径差，非缺陷。
        //  - exporter-shape：t5 导出器对 static data 每行只取首数字、TS 解析器取该行全部数字 → 导出器口径，非缺陷。
        //  - parser-gap：TS 解析器丢弃/拒收合法数据（如 level info 首值 >32 的列数上限）→ 真实缺陷。
        //  - unclassified：需要人工裁定。
        const dup = dupTagCount(text, tagForKey(f))
        let classification
        // parser-gap 必须最先判定：同类标签在多处（如 [pvp]）出现时，列数 >32 被拒的根因不能被误归为重复标签口径。
        if (f === 'levelInfoCols' && typeof got === 'number' && got === 0 && typeof v === 'number' && v > 32) classification = 'parser-gap'
        else if (f === 'levelInfoRows' && Array.isArray(v) && v.length > 0 && Array.isArray(got) && got.length === 0) classification = 'parser-gap'
        else if (f === 'staticData') classification = dup > 1 ? 'duplicate-block' : 'exporter-shape'
        else if (dup > 1) classification = 'duplicate-tag'
        else classification = 'unclassified'
        // 口径差异统计（非缺陷）：duplicate-tag（取首 vs 取末）、duplicate-block（多 [static data] 块取首个 vs 取末个）、exporter-shape（每行取首数字）
        if (classification === 'duplicate-tag') stats.duplicateTagDiffs++
        else if (classification === 'duplicate-block') stats.duplicateBlockDiffs = (stats.duplicateBlockDiffs || 0) + 1
        else if (classification === 'exporter-shape') stats.exporterShapeDiffs = (stats.exporterShapeDiffs || 0) + 1
        else if (classification === 'parser-gap') stats.parserGapDiffs = (stats.parserGapDiffs || 0) + 1
        else stats.unclassifiedDiffs = (stats.unclassifiedDiffs || 0) + 1
        if (classification === 'parser-gap' || classification === 'unclassified') stats.genuineDiffs.push({ key, field: f, exported: v, parsed: got, classification })
        stats.allDiffs = stats.allDiffs || []
        stats.allDiffs.push({ key, field: f, exported: v, parsed: got, classification })
      }
    }
  }
  if (extraTextChecks) extraTextChecks(texts, params, stats)
  stats.diagnostics = Object.fromEntries([...diag.entries()].sort((a, b) => b[1] - a[1]))
  stats.unknownFieldTop = Object.fromEntries([...unk.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30))
  stats.diffByField = byField
  stats.genuineDiffCount = stats.genuineDiffs.length
  stats.genuineDiffs = stats.genuineDiffs
  return stats
}

function tagForKey(f) {
  const map = {
    attackType: 'attack type', elementalProperty: 'elemental property', damageReaction: 'damage reaction',
    pushAside: 'push aside', liftUp: 'lift up', attackDirection: 'attack direction', hitWav: 'hit wav',
    damageBonus: 'damage bonus', attackEnemy: 'attack enemy', attackFriend: 'attack friend', attackMyself: 'attack myself',
    knuckBack: 'knuck back', bounce: 'bounce', damage: 'damage', absoluteDamage: 'absolute damage', stuck: 'stuck',
    moveSpeed: 'move speed', attackSpeed: 'attack speed', castSpeed: 'cast speed', hitRecovery: 'hit recovery',
    weight: 'weight', warlike: 'warlike', sight: 'sight', attackDelay: 'attack delay', level: 'level',
    destinationChangeTerm: 'destination change term', thinkTerm: 'think term', width: 'width',
    hitInfo: 'hit info', levelInfoCols: 'level info', levelInfoRows: 'level info', staticData: 'static data',
  }
  return map[f] || f
}

function atkProjector(p) {
  const normBool = (v) => (v === undefined ? undefined : v ? true : false)
  return {
    attackType: p.attackTypeRaw,
    elementalProperty: p.elementRaw,
    damageReaction: p.damageReaction,
    pushAside: p.pushAside,
    liftUp: p.liftUp,
    attackDirection: p.attackDirection,
    hitWav: p.hitWav,
    hitInfo: p.hitInfo
      ? {
          tags: [p.hitInfo.kind, p.hitInfo.blood === false ? 'no blood' : p.hitInfo.blood === true ? 'blood' : undefined].filter((x) => x !== undefined && x !== ''),
          numbers: p.hitInfo.values,
        }
      : undefined,
    damageBonus: p.damageBonus,
    attackEnemy: normBool(p.attackEnemy), attackFriend: normBool(p.attackFriend), attackMyself: normBool(p.attackMyself),
    weaponDamageApply: normBool(p.weaponDamageApply),
    knuckBack: p.knuckBack, bounce: p.bounce, damage: p.damage, absoluteDamage: p.absoluteDamage, stuck: p.stuck,
  }
}
function atkExpected(e) {
  const o = {}
  const put = (k, v) => { if (v !== undefined) o[k] = v }
  put('attackType', e.attackType); put('elementalProperty', e.elementalProperty); put('damageReaction', e.damageReaction)
  put('pushAside', e.pushAside); put('liftUp', e.liftUp); put('attackDirection', e.attackDirection); put('hitWav', e.hitWav)
  if (e.hitInfo) put('hitInfo', { tags: (e.hitInfo.tags || []).filter((x) => x !== ''), numbers: e.hitInfo.numbers })
  put('damageBonus', e.damageBonus)
  for (const k of ['attackEnemy', 'attackFriend', 'attackMyself', 'weaponDamageApply']) if (e[k] !== undefined) put(k, e[k] !== 0)
  put('knuckBack', e.knuckBack); put('bounce', e.bounce); put('damage', e.damage); put('absoluteDamage', e.absoluteDamage); put('stuck', e.stuck)
  return o
}

function mobProjector(p) {
  const arr2 = (a, b) => (a === undefined ? undefined : b === undefined ? [a] : [a, b])
  const hp = p.hpMaxMultiplier
  return {
    level: p.levelMin !== undefined ? [p.levelMin, p.levelMax] : undefined,
    moveSpeed: arr2(p.moveSpeed, p.moveSpeedMax),
    attackSpeed: arr2(p.attackSpeed, p.attackSpeedMax),
    castSpeed: p.castSpeed !== undefined ? [p.castSpeed] : undefined,
    hitRecovery: p.hitRecovery !== undefined ? [p.hitRecovery] : undefined,
    weight: p.weight !== undefined ? [p.weight] : undefined,
    sight: p.sight, warlike: p.warlike, attackDelay: p.attackDelayMs,
    destinationChangeTerm: p.destinationChangeTermMs, thinkTerm: p.thinkTermMs, width: p.width, depth: p.depth,
    hpMaxMultiplier: hp,
  }
}
function mobExpected(e) {
  const o = {}
  const put = (k, v) => { if (v !== undefined) o[k] = v }
  if (e.level !== undefined) put('level', e.level)
  if (e.moveSpeed !== undefined) put('moveSpeed', e.moveSpeed)
  if (e.attackSpeed !== undefined) put('attackSpeed', e.attackSpeed)
  if (e.castSpeed !== undefined) put('castSpeed', [e.castSpeed[0]])
  if (e.hitRecovery !== undefined) put('hitRecovery', [e.hitRecovery[0]])
  if (e.weight !== undefined) put('weight', [e.weight[0]])
  put('sight', e.sight); put('warlike', e.warlike); put('attackDelay', e.attackDelay)
  put('destinationChangeTerm', e.destinationChangeTerm); put('width', e.width); put('depth', e.depth)
  if (e.abilityCategory) {
    const hp = e.abilityCategory.find((x) => String(x.stat).toLowerCase() === 'hp max')
    if (hp) put('hpMaxMultiplier', hp.multiplier)
  }
  return o
}

function sklProjector(p) {
  const dg = p.modes?.dungeon
  return {
    maxLevel: p.maxLevel, requiredLevel: p.requiredLevel, skillClass: p.skillClass,
    growtypeMaxLevel: p.growtypeMaxLevel,
    staticData: dg?.staticData ?? p.staticData,
    levelInfoCols: dg && dg.levelInfoCols ? dg.levelInfoCols : p.levelInfoCols,
    levelInfoRows: dg && dg.levelInfoCols ? dg.levelInfoRows : p.levelInfoRows,
    consumeMp: dg?.consumeMp ?? p.consumeMp, coolTimeMs: dg?.coolTimeMs ?? p.coolTimeMs,
    castingTimeMs: dg?.castingTimeMs ?? p.castingTimeMs, startCoolTimeMs: dg?.startCoolTimeMs ?? p.startCoolTimeMs,
  }
}
function sklExpected(e) {
  const o = {}
  const put = (k, v) => { if (v !== undefined) o[k] = v }
  put('maxLevel', e.maximumLevel); put('requiredLevel', e.requiredLevel); put('skillClass', e.skillClass)
  put('growtypeMaxLevel', e.growtypeMaximumLevel)
  const dg = e.modes?.dungeon
  const lv = dg?.levelInfo ?? e.levelInfo
  if (lv !== undefined) { put('levelInfoCols', lv[0]?.[0]); put('levelInfoRows', lv.slice(1)) }
  const sd = dg?.staticData !== undefined ? dg.staticData : e.staticData
  if (sd !== undefined) put('staticData', sd)
  if (dg && dg['consume mp'] !== undefined) put('consumeMp', dg['consume mp'])
  if (dg && dg['cool time'] !== undefined) put('coolTimeMs', dg['cool time'])
  if (dg && dg['casting time'] !== undefined) put('castingTimeMs', dg['casting time'])
  if (dg && dg['start cool time'] !== undefined) put('startCoolTimeMs', dg['start cool time'])
  return o
}

const CHR_KEY_MAP = {
  hpMax: 'hp max', mpMax: 'mp max', physicalAttack: 'physical attack', physicalDefense: 'physical defense',
  magicalAttack: 'magical attack', magicalDefense: 'magical defense', inventoryLimit: 'inventory limit',
  mpRegenSpeed: 'mp regen speed', moveSpeed: 'move speed', attackSpeed: 'attack speed', castSpeed: 'cast speed',
  hitRecovery: 'hit recovery', jumpPower: 'jump power', weight: 'weight', jumpSpeed: 'jump speed',
  darkResistance: 'dark resistance', lightResistance: 'light resistance',
}
function chrProjector(p) {
  const iv = { ...(p.initialValues?.extras ?? {}) }
  for (const [camel, raw] of Object.entries(CHR_KEY_MAP)) if (p.initialValues?.[camel] !== undefined) iv[raw] = p.initialValues[camel]
  return { job: p.job, width: p.width, depth: p.depth, initialValues: iv }
}
function chrExpected(e) {
  return { job: e.job, width: e.width, depth: e.depth, initialValues: e.initialValue }
}

report.kinds.atk = replay('atk', parseAtkScript, atkProjector, atkExpected, (texts, params, stats) => {
  // 标签计数与字面字段出现次数对照（t5 params 未导出 hitStop/knuckBack/bounce/forceHitStunTime 的覆盖统计）
  let hitStopTag = 0, forceTag = 0, knuckTag = 0, bounceTag = 0, hitStopParsed = 0, forceParsed = 0
  let knuckParsed = 0, bounceParsed = 0
  for (const [key, text] of Object.entries(texts)) {
    const p = parseAtkScript(text, key)
    if (p.hitStop !== undefined) hitStopParsed++
    if (p.forceHitStunTime !== undefined) forceParsed++
    if (p.knuckBack !== undefined) knuckParsed++
    if (p.bounce !== undefined) bounceParsed++
  }
  for (const text of Object.values(texts)) {
    hitStopTag += (text.match(/^\s*\[(hit stop|hitstop|hit delay)\]/gim) || []).length
    forceTag += (text.match(/^\s*\[force hit stun time\]/gim) || []).length
    knuckTag += (text.match(/^\s*\[knuck back\]/gim) || []).length
    bounceTag += (text.match(/^\s*\[bounce\]/gim) || []).length
  }
  stats.literalTags = { hitStopTag, hitStopParsed, forceTag, forceParsed, knuckTag, knuckParsed, bounceTag, bounceParsed }
})
report.kinds.mob = replay('mob', parseMobScript, mobProjector, mobExpected)
report.kinds.skl = replay('skl', parseSklScript, sklProjector, sklExpected)
report.kinds.chr = replay('chr', parseChrScript, chrProjector, chrExpected)

/** fixture 核对：fixture 去掉首行标记后，经同一解析器与真实 PVF 原文解析结果对比（忽略 path 与 diagnostics）。 */
const FIXTURES = [
  ['swordman-attack1.atk.txt', 'atk'], ['thief-cutandgrabbackhit.atk.txt', 'atk'], ['goblin.mob.txt', 'mob'],
  ['botticelli.mob.txt', 'mob'], ['gunner.chr.txt', 'chr'], ['atfighter.chr.txt', 'chr'],
  ['moonlightslash.skl.txt', 'skl'], ['jumppowerup.skl.txt', 'skl'], ['upperslash.skl.txt', 'skl'],
]
const parsers = { atk: parseAtkScript, mob: parseMobScript, skl: parseSklScript, chr: parseChrScript }
const fixtureResults = []
for (const [name, kind] of FIXTURES) {
  const raw = fs.readFileSync(path.join(FIXTURES_DIR, name), 'utf8')
  const m = /^\/\/ fixture: ([^\s]+) \(A12 Script\.pvf/.exec(raw)
  const key = m ? m[1] : null
  const body = raw.replace(/^\/\/ fixture:[^\n]*\n/, '').replace(/\r\n/g, '\n')
  const real = key ? dump.kinds[kind].texts[key] : null
  if (!real) { fixtureResults.push({ name, kind, key, error: 'source text not found in PVF dump' }); continue }
  const a = parsers[kind](body, key)
  const b = parsers[kind](real, key)
  const strip = (o) => { const x = { ...o }; delete x.path; delete x.diagnostics; return stable(x) }
  const same = eq(strip(a), strip(b))
  // 统计注释/空行差异
  const fixtureLines = body.split('\n').filter((l) => l.trim() !== '')
  const realLines = real.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim() !== '')
  fixtureResults.push({ name, kind, key, sameParsedFields: same, fixtureNonEmptyLines: fixtureLines.length, realNonEmptyLines: realLines.length })
}
report.fixtures = { total: fixtureResults.length, parsedFieldsEqual: fixtureResults.filter((x) => x.sameParsedFields).length, results: fixtureResults }

report.totals = {
  files: Object.values(report.kinds).reduce((a, k) => a + k.total, 0),
  parsed: Object.values(report.kinds).reduce((a, k) => a + k.parsed, 0),
  threw: Object.values(report.kinds).reduce((a, k) => a + k.threw, 0),
  comparedFields: Object.values(report.kinds).reduce((a, k) => a + Object.values(k.comparedFields).reduce((x, y) => x + y, 0), 0),
  diffByField: Object.fromEntries(Object.entries(report.kinds).flatMap(([kind, k]) => Object.entries(k.diffByField).map(([f, n]) => [`${kind}.${f}`, n]))),
  genuineDiffCount: Object.values(report.kinds).reduce((a, k) => a + k.genuineDiffCount, 0),
  duplicateTagDiffs: Object.values(report.kinds).reduce((a, k) => a + k.duplicateTagDiffs, 0),
}

const brief = {
  generatedAt: report.generatedAt,
  texts: report.texts,
  totals: report.totals,
  kinds: Object.fromEntries(Object.entries(report.kinds).map(([k, v]) => [k, {
    total: v.total, parsed: v.parsed, threw: v.threw, diagnostics: v.diagnostics, unknownFieldTop: v.unknownFieldTop,
    comparedFields: v.comparedFields, diffByField: v.diffByField, genuineDiffCount: v.genuineDiffCount,
    duplicateTagDiffs: v.duplicateTagDiffs, genuineDiffs: v.genuineDiffs, literalTags: v.literalTags,
  }])),
  fixtures: report.fixtures,
  issues: report.issues.slice(0, 20),
}
fs.mkdirSync(path.dirname(jsonOut), { recursive: true })
fs.writeFileSync(jsonOut, JSON.stringify(report, null, 1))
console.log(JSON.stringify(brief, null, 1))
console.log(`[written] ${jsonOut}`)


