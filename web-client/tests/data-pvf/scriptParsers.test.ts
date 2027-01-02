// PVF 字段解析：.atk/.chr/.mob/.skl/.ani 的真实 A12 夹具 + 边界（四值 damageReaction、hitStop 缺失 undefined、
// 未知字段安全降级、坏数值不抛异常）+ .ani 二进制 t5 §8.1 修正。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  parsePvfScript,
  parseAtkScript,
  parseAttackType,
  parseDamageReaction,
  parseChrScript,
  parseMobScript,
  parseSklScript,
  parseAniScript,
  stripEnumBrackets,
  toLegacyAtkDef,
} from '../../src/data-pvf/index.ts'
import { parseBinaryAni, looksLikeTextAni } from '../../src/pvfFormat.ts'

const FIX = (name: string): string => fs.readFileSync(fileURLToPath(new URL('./fixtures/' + name, import.meta.url)), 'utf8')

test('通用解析器：kv/块/自动闭合/孤立闭合/注释剥离（复刻 t5 规则）', () => {
  const doc = parsePvfScript([
    '// top comment',
    '[a] 1 // inline',
    '[block one]',
    '[inner] 2',
    'raw line',
    '[/block one]',
    '[auto close]',
    '[x] 3',
    '[unclosed end] x',
    '[/nope]',
  ].join('\n'))
  assert.equal(doc.items[0].t, 'kv')
  assert.equal((doc.items[0] as { k: string }).k, 'a')
  assert.equal((doc.items[0] as { v: string }).v, '1')
  const block = doc.items[1]
  assert.equal(block.t, 'sec')
  assert.equal((block as { closed: boolean }).closed, true)
  const auto = doc.items[2]
  assert.equal((auto as { k: string }).k, 'auto close')
  assert.equal((auto as { closed: boolean }).closed, false, '全文件无 [/auto close] → closed=false')
  assert.deepEqual(doc.orphanCloses, [10])
  assert.ok(doc.diagnostics.some((d) => d.code === 'pvf.orphanClose'))
})

test('.atk 真实夹具 swordman attack1：damage bonus -15 / physic / damage / push 30 / lift 30 / hit down；hitStop 缺失 undefined+诊断', () => {
  const a = parseAtkScript(FIX('swordman-attack1.atk.txt'), 'character/swordman/attackinfo/attack1.atk')
  assert.equal(a.attackType, 'physic')
  assert.equal(a.attackKind, 'physic')
  assert.equal(a.element, 'none')
  assert.equal(a.damageReaction, 'damage')
  assert.equal(a.damageReactionCode, 1)
  assert.equal(a.pushAside, 30)
  assert.equal(a.liftUp, 30)
  assert.equal(a.damageBonus, -15)
  assert.equal(a.weaponDamageApply, true)
  assert.equal(a.attackDirection, 'hit down')
  assert.equal(a.hitStop, undefined, 'A12 .atk 无 [hit stop] → 不得写死 60')
  assert.equal(a.knuckBack, undefined)
  assert.equal(a.bounce, undefined)
  assert.equal(a.forceHitStunTime, undefined)
  assert.ok(a.diagnostics.some((d) => d.code === 'atk.hitStopAbsent'))
})

test('.atk 真实夹具 cutandgrabbackhit：[force hit stun time] 1000ms 与 hit info 行内 kv', () => {
  const a = parseAtkScript(FIX('thief-cutandgrabbackhit.atk.txt'), 'character/thief/attackinfo/cutandgrabbackhit.atk')
  assert.equal(a.forceHitStunTime, 1000)
  assert.equal(a.hitWav, 'A_WHEEL_HIT')
  assert.deepEqual(a.hitInfo, { kind: 'blow', blood: true, values: [50, 1] })
  assert.equal(a.hitStop, undefined)
})

test('damageReaction 四值：先匹配 damage except human，再 damage/down/none；未知值归 damage 并告警', () => {
  assert.deepEqual(parseDamageReaction('`[damage except human]`'), { value: 'damage except human', known: true })
  assert.deepEqual(parseDamageReaction('`[damage]`'), { value: 'damage', known: true })
  assert.deepEqual(parseDamageReaction('`[down]`'), { value: 'down', known: true })
  assert.deepEqual(parseDamageReaction('`[none]`'), { value: 'none', known: true })
  assert.equal(parseDamageReaction('`[weird]`').known, false)
  const a = parseAtkScript([
    '[attack type] `[physic]`',
    '[damage reaction] `[damage except human]`',
    '[knuck back] 120',
    '[bounce] 100',
    '[hit stop] 45',
  ].join('\n'), 'synthetic.atk')
  assert.equal(a.damageReaction, 'damage except human')
  assert.equal(a.damageReactionCode, 3)
  assert.equal(a.knuckBack, 120)
  assert.equal(a.bounce, 100)
  assert.equal(a.hitStop, 45, '[hit stop] 字面解析，存在才取值')
})

test('attackType 变体：ignore defense → attackKind=ignore defense / attackType 仍 physic；physical/magical/weapon 归 unknown 并诊断', () => {
  const ig = parseAttackType('`[ignore defense]`')
  assert.equal(ig.attackType, 'physic')
  assert.equal(ig.attackKind, 'ignore defense')
  assert.equal(ig.ignoreDefense, true)
  assert.equal(ig.known, true)
  assert.equal(ig.attackTypeRaw, 'ignore defense')

  const phys = parseAttackType('`[physical]`')
  assert.equal(phys.attackType, 'physic')
  assert.equal(phys.attackKind, 'unknown')
  assert.equal(phys.known, false)
  assert.equal(phys.attackTypeRaw, 'physical')

  const mag = parseAttackType('`[magical]`')
  assert.equal(mag.attackType, 'magic')
  assert.equal(mag.attackKind, 'unknown')

  const weapon = parseAttackType('`[weapon]`')
  assert.equal(weapon.attackKind, 'unknown')
  assert.equal(weapon.known, false)

  const a = parseAtkScript('[attack type] `[physical]`\n[damage reaction] `[down]`', 'v.atk')
  assert.equal(a.attackType, 'physic')
  assert.equal(a.attackKind, 'unknown')
  assert.equal(a.attackTypeRaw, 'physical')
  assert.ok(a.diagnostics.some((d) => d.code === 'atk.attackTypeVariant'))
})

test('toLegacyAtkDef（PvfAtkDef 映射）：可选字段有值才设置；hitStop 缺失保持 undefined（无自有属性）', () => {
  const parsed = parseAtkScript(FIX('swordman-attack1.atk.txt'), 'attack1.atk')
  const def = toLegacyAtkDef(parsed) as unknown as Record<string, unknown>
  assert.equal(def.attackType, 'physic')
  assert.equal(def.attackKind, 'physic')
  assert.equal(def.damageReaction, 'damage')
  assert.equal(def.damageReactionCode, 1)
  assert.equal(def.pushAside, 30)
  assert.equal(def.damageBonus, -15)
  assert.equal(def.hitStop, undefined)
  assert.equal(Object.prototype.hasOwnProperty.call(def, 'hitStop'), false)
  assert.equal(Object.prototype.hasOwnProperty.call(def, 'knuckBack'), false)

  const withStop = toLegacyAtkDef(parseAtkScript('[hit stop] 60\n[knuck back] 2\n[bounce] 1', 'x.atk')) as unknown as Record<string, unknown>
  assert.equal(withStop.hitStop, 60)
  assert.equal(withStop.knuckBack, 2)
  assert.equal(withStop.bounce, 1)
})

test('.atk [pvp] 块不覆盖主值，且单独保留 overlay', () => {
  const a = parseAtkScript([
    '[attack type] `[physic]`',
    '[damage reaction] `[damage]`',
    '[push aside] 10',
    '[pvp]',
    '[damage reaction] `[none]`',
    '[push aside] 99',
    '[/pvp]',
  ].join('\n'), 'pvp.atk')
  assert.equal(a.damageReaction, 'damage')
  assert.equal(a.pushAside, 10)
  assert.ok(a.pvp)
  assert.equal(a.pvp!.damageReaction, 'none')
  assert.equal(a.pvp!.pushAside, 99)
})

test('.atk 坏数值/未知字段不抛异常，但记录诊断', () => {
  const a = parseAtkScript('[push aside] abc\n[damage reaction] `[oops]`\n[some unknown tag] 1', 'bad.atk')
  assert.equal(a.pushAside, 0, '标签存在但解析失败 → 0（与旧 pvfCatalog 语义一致）')
  assert.equal(a.damageReaction, 'damage')
  assert.ok(a.diagnostics.some((d) => d.code === 'atk.badNumber'))
  assert.ok(a.diagnostics.some((d) => d.code === 'atk.damageReactionUnknown'))
  assert.equal(parseAtkScript('', 'empty.atk').attackType, 'physic')
})

test('.chr 真实夹具 gunner.chr：initial value 17 子键（move speed 820 千分比 / jump power 490 / hit recovery 600）与 motion 路径', () => {
  const c = parseChrScript(FIX('gunner.chr.txt'), 'character/gunner/gunner.chr')
  assert.equal(c.job, 'gunner')
  assert.equal(c.initialValues.hpMax, 160)
  assert.equal(c.initialValues.mpMax, 160)
  assert.equal(c.initialValues.moveSpeed, 820)
  assert.equal(c.initialValues.jumpPower, 490)
  assert.equal(c.initialValues.hitRecovery, 600)
  assert.equal(c.initialValues.jumpSpeed, 80)
  assert.equal(c.initialValues.physicalAttack, 6)
  assert.equal(c.width, 40)
  assert.equal(c.depth, 10)
  assert.ok(c.growTypeNames.length >= 5)
  assert.ok(c.motions['waiting motion']?.length || c.motions['attack motion']?.length, 'motion 路径被解析')
})

test('.chr 真实夹具 atfighter.chr：weapon hit info / weapon skill info 表与 growtype 块', () => {
  const c = parseChrScript(FIX('atfighter.chr.txt'), 'character/fighter/atfighter.chr')
  assert.equal(c.job, 'at fighter')
  assert.equal(c.initialValues.moveSpeed, 880)
  assert.equal(c.initialValues.jumpPower, 470)
  assert.equal(c.weaponHitInfo.length, 6)
  assert.equal(c.weaponSkillInfo.length, 6)
  for (const row of c.weaponSkillInfo) {
    assert.equal(typeof row.physicalMp, 'number')
    assert.equal(typeof row.magicalCooldown, 'number')
  }
  assert.ok(c.weaponHitInfo[0].values.length >= 4)
  assert.ok(c.growBlocks.some((g) => g.growType >= 1))
})

test('.chr 坏数值/未知 initial value 子键 → 诊断且不抛异常', () => {
  const c = parseChrScript('[job] `[swordman]`\n[initial value]\n[hp max] oops\n[new fancy stat] 7\n[/initial value]', 'x.chr')
  assert.equal(c.job, 'swordman')
  assert.equal(c.initialValues.hpMax, undefined)
  assert.equal(c.initialValues.extras['new fancy stat'], 7)
  assert.ok(c.diagnostics.some((d) => d.code === 'chr.badNumber'))
  assert.ok(c.diagnostics.some((d) => d.code === 'chr.initialUnknownKey'))
})

test('.mob 真实夹具 goblin.mob：数值/节奏/轨迹/ability category/attack info/motion', () => {
  const m = parseMobScript(FIX('goblin.mob.txt'), 'monster/goblin/goblin.mob')
  assert.equal(m.name, '<7::name_660>')
  assert.equal(m.width, 40)
  assert.equal(m.depth, 10)
  assert.equal(m.moveSpeed, 300)
  assert.equal(m.moveSpeedMax, 300)
  assert.equal(m.attackSpeed, 400)
  assert.equal(m.castSpeed, 700)
  assert.equal(m.hitRecovery, 500)
  assert.equal(m.weight, 45000)
  assert.equal(m.sight, 300)
  assert.equal(m.warlike, 60)
  assert.equal(m.attackDelayMs, 1500)
  assert.equal(m.levelMin, 1)
  assert.equal(m.levelMax, 6)
  assert.equal(m.hpMaxMultiplier, 70)
  assert.equal(m.isRanged, false)
  assert.ok(m.abilityCategory.some((a) => a.ability === 'hp max' && a.value === 70))
  assert.ok(m.category.includes('goblin'))
  assert.deepEqual(m.attackInfoPaths, ['AttackInfo/Attack1.atk'])
  assert.deepEqual(m.attackMotionPaths, ['Animation_Goblin2/Attack1.ani', 'Animation_Goblin2/Stay.ani'])
  assert.equal(m.motions.waiting, 'Animation_Goblin2/Stay.ani')
  assert.equal(m.motions.move, 'Animation_Goblin2/Move.ani')
  assert.equal(m.faceImage?.frame, 0)
})

test('.mob 真实夹具 botticelli：ai pattern 5 难度块 + cooltime + think term/destination change term/keep distance/vision', () => {
  const m = parseMobScript(FIX('botticelli.mob.txt'), 'monster/act8/botticelli/botticelli.mob')
  assert.ok(m.aiPattern, 'ai pattern 块存在')
  const diffs = Object.keys(m.aiPattern!)
  for (const d of ['normal', 'expert', 'master', 'king', 'hero']) assert.ok(diffs.includes(d), `缺难度块 ${d}`)
  assert.equal(m.aiPattern!.hero.length, 4)
  assert.ok(m.aiPattern!.hero.every((p) => p.endsWith('.ai')))
  assert.ok(m.cooltimeMs.length > 0)
  assert.equal(m.thinkTermMs, 200)
  assert.equal(m.destinationChangeTermMs, 1000)
  assert.equal(m.vision, 1000)
  assert.equal(m.keepDistanceWithTarget, 200)
  assert.equal(m.warlike, 80)
})

test('.mob 未知字段汇总 unknownFields（不静默丢弃）且坏数值不抛异常', () => {
  const m = parseMobScript('[level] x y\n[some future tag] 1\n[another future block]\n1\n[/another future block]', 'x.mob')
  assert.ok(m.unknownFields.includes('some future tag'))
  assert.ok(m.unknownFields.includes('another future block'))
  assert.equal(m.levelMin, undefined)
  assert.ok(m.diagnostics.some((d) => d.code === 'mob.unknownFields'))
})

test('.skl 真实夹具 moonlightslash：[dungeon] 段 consume mp/cool time/level info/static data、顶层 skill command advantage、[pvp] 覆盖段', () => {
  const s = parseSklScript(FIX('moonlightslash.skl.txt'), 'skill/swordman/moonlightslash.skl')
  assert.equal(s.type, 'active')
  assert.equal(s.skillClass, 3)
  assert.ok(s.maxLevel && s.maxLevel > 1)
  const dg = s.modes.dungeon
  assert.ok(dg, '[dungeon] 模式块存在（[consume mp]/[cool time] 在该段内）')
  assert.deepEqual(dg!.consumeMp, [17, 130])
  assert.deepEqual(dg!.coolTimeMs, [4000, 4000])
  assert.ok((dg!.levelInfoCols ?? 0) >= 2)
  assert.ok((dg!.levelInfoRows?.length ?? 0) > 0)
  assert.equal(dg!.levelInfoRows![0].length, dg!.levelInfoCols)
  assert.ok((dg!.staticData?.length ?? 0) > 0)
  assert.deepEqual(s.skillCommandAdvantage, { cooldownRaw: 10, mpRaw: 20 })
  assert.ok(s.modes.pvp, 'pvp 模式覆盖存在')
  assert.deepEqual(s.modes.pvp!.coolTimeMs, [5000, 5000])
})

test('.skl 真实夹具 jumppowerup：2 值 consume mp 与 level info 首值=列数', () => {
  const s = parseSklScript(FIX('jumppowerup.skl.txt'), 'skill/swordman/jumppowerup.skl')
  assert.equal(s.consumeMp[0], 13)
  assert.equal(s.consumeMp[1], 32)
  assert.equal(s.coolTimeMs[0], 25000)
  assert.equal(s.coolTimeMs[1], 105000)
  assert.equal(s.levelInfoCols, 1)
  assert.ok(s.levelInfoRows.length >= 10)
  assert.equal(s.staticData[0], 200)
})

test('.skl 真实夹具 upperslash 文件存在；[dungeon]/[pvp] 模式块解析', () => {
  const s = parseSklScript(FIX('upperslash.skl.txt'), 'skill/swordman/upperslash.skl')
  assert.ok(s.name || s.type)
  const t = parseSklScript([
    '[name] `<12::x>`',
    '[type] `[active]`',
    '[cool time] 6000 6000',
    '[dungeon]',
    '[cool time] 4000 4000',
    '[static data]',
    '10 20',
    '[/static data]',
    '[/dungeon]',
    '[pvp]',
    '[cool time] 8000 8000',
    '[/pvp]',
  ].join('\n'), 'mode.skl')
  assert.deepEqual(t.coolTimeMs, [6000, 6000])
  assert.deepEqual(t.modes.dungeon?.coolTimeMs, [4000, 4000])
  assert.deepEqual(t.modes.dungeon?.staticData, [10, 20])
  assert.deepEqual(t.modes.pvp?.coolTimeMs, [8000, 8000])
})

test('.ani 文本判定：首字节 #/[ 且前 64 字节全可打印 ASCII 才当文本；含 NUL 的二进制不误判', () => {
  const text = new TextEncoder().encode('# text ani\n[FRAME]\n')
  assert.equal(looksLikeTextAni(text), true)
  const binaryWithHash = new Uint8Array(64)
  binaryWithHash[0] = 0x23
  binaryWithHash[1] = 0x00
  binaryWithHash[2] = 0x01
  assert.equal(looksLikeTextAni(binaryWithHash), false)
  const binaryWithBracket = new Uint8Array([0x5b, 0x00, 0x1f, 0x40, 0x00])
  assert.equal(looksLikeTextAni(binaryWithBracket), false)
})

function buildAni(opts: { frames?: Array<{ delay?: number; props?: Array<{ tag: number; payload: number[] }>; attackBox?: [number, number, number, number, number, number] }>; globalTags?: Array<{ tag: number; payload: number[] }>; headBytes?: number[] }): Uint8Array {
  const bytes: number[] = []
  const u16 = (v: number) => { bytes.push(v & 0xff, (v >> 8) & 0xff) }
  const u32 = (v: number) => { bytes.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff) }
  const i32 = (v: number) => u32(v >>> 0)
  const frames = opts.frames ?? [{ delay: 50 }]
  u16(frames.length)
  u16(1)
  const img = new TextEncoder().encode('a.img')
  u32(img.length)
  bytes.push(...img)
  const gt = opts.globalTags ?? []
  u16(gt.length)
  for (const g of gt) { u16(g.tag); bytes.push(...g.payload) }
  for (const f of frames) {
    if (f.attackBox) {
      u16(1)
      u16(0x0f)
      for (const n of f.attackBox) i32(n)
    } else {
      u16(0)
    }
    bytes.push(0xff, 0xff) // imageIndex = -1
    i32(0); i32(0) // posX, posY
    const props = [...(f.props ?? []), { tag: 0x0c, payload: u32Bytes(f.delay ?? 100) }]
    u16(props.length)
    for (const p of props) { u16(p.tag); bytes.push(...p.payload) }
  }
  return new Uint8Array(bytes)
}
function u32Bytes(v: number): number[] {
  return [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff]
}

test('.ani 二进制：0x0B graphicEffect=6 负载 4 字节（t5 §8.1）且解析到帧尾', () => {
  const data = buildAni({
    frames: [{
      delay: 80,
      props: [{ tag: 0x0b, payload: [6, 0, 0xaa, 0xbb, 0xcc, 0xdd] }],
    }],
  })
  const res = parseAniScript('g6.ani', data)
  assert.equal(res.ani.frames.length, 1)
  assert.equal(res.ani.frames[0].graphicEffect, 6)
  assert.equal(res.ani.frames[0].delayMs, 80)
  assert.equal(res.diagnostics.length, 0)
})

test('.ani 二进制：未知帧属性 0x18/0x1A/0x01 负载被跳过，delay 仍能读到（不再整帧丢属性）', () => {
  const data = buildAni({
    frames: [{
      delay: 120,
      props: [
        { tag: 0x01, payload: [1] },
        { tag: 0x18, payload: [0x11, 0x22] },
        { tag: 0x1a, payload: [1, 2, 3, 4] },
      ],
    }],
  })
  const res = parseAniScript('unknown.ani', data)
  assert.equal(res.ani.frames[0].delayMs, 120)
  assert.equal(res.diagnostics.length, 0)
})

test('.ani 二进制：未知全局标签 0x12(15B)/0x1C(u16) 负载被跳过', () => {
  const data = buildAni({
    globalTags: [
      { tag: 0x12, payload: new Array(15).fill(0) },
      { tag: 0x1c, payload: [1, 0] },
    ],
    frames: [{ delay: 40 }],
  })
  const res = parseAniScript('global.ani', data)
  assert.equal(res.ani.frames[0].delayMs, 40)
  assert.equal(res.diagnostics.length, 0)
})

test('.ani 安全降级：未知帧属性记录诊断并安全停止本帧；损坏数据不抛异常', () => {
  const data = buildAni({
    frames: [{ delay: 50, props: [{ tag: 0x77, payload: [1, 2, 3, 4] }] }],
  })
  const res = parseAniScript('unknownprop.ani', data)
  assert.ok(res.diagnostics.some((d) => d.includes('unknown frame prop tag 0x77')))
  assert.equal(res.ani.frames.length, 1)
  const empty = parseBinaryAni('empty.ani', new Uint8Array(0))
  assert.equal(empty.frames.length, 0)
  const attackAni = buildAni({ frames: [{ delay: 60, attackBox: [-32, -13, 0, 179, 26, 94] }] })
  const withBox = parseAniScript('atk.ani', attackAni)
  assert.equal(withBox.ani.frames[0].attackBoxes.length, 1)
  // 框 x=-32, w=179 → 水平远端 = max(|-32|, |-32+179|) = 147
  assert.equal(withBox.summary.maxAttackReachPx, 147)
  assert.equal(withBox.summary.attackBoxCount, 1)
})

test('RB-03：[level info] 37 列真实夹具 skill/mage/summonsandorex.skl（顶层与 [pvp] 均 cols=37、3 行、每行 37 列）', () => {
  const s = parseSklScript(FIX('summonsandorex.skl.txt'), 'skill/mage/summonsandorex.skl')
  assert.equal(s.levelInfoCols, 37)
  assert.equal(s.levelInfoRows.length, 3)
  for (const row of s.levelInfoRows) assert.equal(row.length, 37)
  assert.equal(s.levelInfoRows[0][0], 71)
  assert.ok(s.modes.pvp, 'pvp 模式段存在')
  assert.equal(s.modes.pvp.levelInfoCols, 37)
  const pvpRows = s.modes.pvp.levelInfoRows
  assert.ok(pvpRows, 'pvp [level info] 行存在')
  assert.equal(pvpRows.length, 3)
  assert.equal(pvpRows[0].length, 37)
  // 37 列合法 → 不应再有 badLevelInfo 诊断
  assert.equal(s.diagnostics.some((d) => d.code === 'skl.badLevelInfo'), false)
})

test('RB-03：[level info] 列数超过 64 或首值非整数 → cols=0 且诊断文案为新范围', () => {
  const bad = parseSklScript('[level info]\n65\n1 2 3\n', 'bad.skl')
  assert.equal(bad.levelInfoCols, 0)
  assert.deepEqual(bad.levelInfoRows, [])
  assert.ok(bad.diagnostics.some((d) => d.code === 'skl.badLevelInfo' && d.message.includes('1..64')))
  const zero = parseSklScript('[level info]\n0\n1 2 3\n', 'zero.skl')
  assert.equal(zero.levelInfoCols, 0)
  assert.ok(zero.diagnostics.some((d) => d.code === 'skl.badLevelInfo'))
})

test('RB-08：[hit stop] 0 是合法值 → hitStop===0 且不记 atk.hitStopAbsent；缺标签才记 absent', () => {
  const zero = parseAtkScript('[attack type] `[physic]`\n[hit stop] 0\n', 'zero.atk')
  assert.equal(zero.hitStop, 0)
  assert.equal(zero.diagnostics.some((d) => d.code === 'atk.hitStopAbsent'), false)
  const absent = parseAtkScript('[attack type] `[physic]`\n', 'absent.atk')
  assert.equal(absent.hitStop, undefined)
  assert.ok(absent.diagnostics.some((d) => d.code === 'atk.hitStopAbsent'))
})

test('RB-08：[pvp] 段坏值诊断合并进返回 diagnostics（带 #pvp 前缀），且不污染 pve 主字段', () => {
  const a = parseAtkScript(
    [
      '[attack type] `[physic]`',
      '[damage bonus] 20',
      '[pvp]',
      '[push aside] abc',
      '[damage bonus] 50',
    ].join('\n'),
    'pvp.atk',
  )
  assert.equal(a.damageBonus, 20, '主段 damage bonus 不被 [pvp] overlay 覆盖')
  assert.equal(a.pvp?.damageBonus, 50)
  assert.equal(a.pvp?.pushAside, 0, 'pvp overlay 内坏数值按默认 0 降级')
  const bad = a.diagnostics.filter((d) => d.code === 'atk.badNumber')
  assert.ok(bad.length >= 1, 'pvp 段坏值诊断必须进入返回的 diagnostics')
  assert.ok(bad.every((d) => d.message.includes('#pvp')), 'pvp 诊断消息应带 #pvp 前缀')
})
