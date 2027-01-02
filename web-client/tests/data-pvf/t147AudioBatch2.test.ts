// t147（P0 音效第二批）：`.chr [weapon wav]` 解析/选择、`.act [SOUND]` 解析、GROUP 顺序播放计划、
// GROUP→MUSIC 的 BGM 展开规则、拾取/金币/UI 标签存在性。
// 真实数据：game-files/ch12/Script.pvf（.chr/.act，抽取片段见 fixtures/t147/）、game-files/ch12/audio.xml（763,079 B，存在时跑全量断言）。
// 运行：cd web-client; node --test tests/data-pvf/t147AudioBatch2.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseChrScript } from '../../src/data-pvf/chrParser.ts'
import { pickWeaponWav, weaponWavBlockFor, WEAPON_WAV_BLOCK_ORDER } from '../../src/data-pvf/weaponAudioTags.ts'
import { parseActScript, parseActSoundLines } from '../../src/data-pvf/actParser.ts'
import {
  parseAudioXml,
  resolveAudioTagVariant,
  resolveGroupPlayback,
  pickBgmTagFromMapSounds,
  type AudioTagMap,
} from '../../src/data-pvf/audioXml.ts'

const here = (rel: string): string => fileURLToPath(new URL(rel, import.meta.url))
const readText = (rel: string): string => fs.readFileSync(here(rel), 'utf8').replace(/\r\n/g, '\n')

const chrFixtures: Record<string, string> = {
  swordman: readText('./fixtures/t147/weaponwav-swordman.chr.txt'),
  fighter: readText('./fixtures/t147/weaponwav-fighter.chr.txt'),
  mage: readText('./fixtures/t147/weaponwav-mage.chr.txt'),
  priest: readText('./fixtures/t147/weaponwav-priest.chr.txt'),
  thief: readText('./fixtures/t147/weaponwav-thief.chr.txt'),
  gunner: readText('./fixtures/t147/weaponwav-gunner.chr.txt'),
}
const parsed: Record<string, ReturnType<typeof parseChrScript>> = {}
for (const k of Object.keys(chrFixtures)) parsed[k] = parseChrScript(chrFixtures[k], `character/${k}/${k}.chr`)

const realAudioPath = here('../../../game-files/ch12/audio.xml')
const hasRealAudio = fs.existsSync(realAudioPath)
const groupFixtureXml = readText('./fixtures/t147/audio-groups-subset.xml')
const groupTags = parseAudioXml(groupFixtureXml) as unknown as AudioTagMap

/* ============================== 1) `.chr [weapon wav]` 解析 ============================== */

test('T147-CHR-WEAPONWAV：真实片段 6 块（含空块占位）、4 标签/2 标签/全空三种布局；30 非空/90 标签（含 atfighter 复制）', () => {
  for (const job of Object.keys(parsed)) {
    assert.equal(parsed[job].weaponWav.length, 6, `${job}.chr 6 个 [weapon wav] 块（空块也保留）`)
  }
  // swordman：소검/도/둔기/대검/UNKNOWN(空)/광검
  assert.deepEqual(parsed.swordman.weaponWav[0], ['R_MINERALSWDA', 'MINERALSWDB', 'R_MINERALSWDA_HIT', 'MINERAL_SWDB_HIT'])
  assert.deepEqual(parsed.swordman.weaponWav[1], ['R_KATANAA', 'KATANAB', 'R_KATANAA_HIT', 'KATANAB_HIT'])
  assert.deepEqual(parsed.swordman.weaponWav[2], ['R_STICKA', 'STICKB_01', 'R_STICKA_HIT', 'STICKB_HIT_01'])
  assert.deepEqual(parsed.swordman.weaponWav[3], ['R_SQUARESWDA', 'SQUARESWDB', 'R_SQUARESWDA_HIT', 'SQUARESWDB_HIT'])
  assert.deepEqual(parsed.swordman.weaponWav[4], [], 'UNKNOWN 块为空但占位（索引 4）')
  assert.deepEqual(parsed.swordman.weaponWav[5], ['R_BEAMSWDA', 'BEAMSWDB', 'R_BEAMSWDA_HIT', 'BEAMSWDB_HIT'])
  // fighter：너클/건틀릿/클로/권투 글러브/UNKNOWN(空)/통파；boxglove 复用 knuckle 标签
  assert.deepEqual(parsed.fighter.weaponWav[0], ['R_KNUCKLEA', 'R_KNUCKLEB', 'R_KNUCKLEA_HIT', 'R_KNUCKLEB_HIT'])
  assert.deepEqual(parsed.fighter.weaponWav[1], ['GUNTLETA_01', 'R_GUNTLETB', 'GUNTLETA_HIT_01', 'R_GUNTLETB_HIT'])
  assert.deepEqual(parsed.fighter.weaponWav[2], ['R_CLAWA', 'R_CLAWB', 'R_CLAWA_HIT', 'R_CLAWB_HIT'])
  assert.deepEqual(parsed.fighter.weaponWav[3], parsed.fighter.weaponWav[0], '권투 글러브 块与 knuckle 相同')
  assert.deepEqual(parsed.fighter.weaponWav[4], [])
  assert.deepEqual(parsed.fighter.weaponWav[5], ['TONFAA_01', 'R_TONFAB', 'TONFAA_HIT_01', 'R_TONFAB_HIT'])
  // mage/priest/thief：2 标签布局（挥砍、命中）
  assert.deepEqual(parsed.mage.weaponWav[3], ['R_STAFF', 'R_STAFF_HIT'])
  assert.deepEqual(parsed.priest.weaponWav[4], ['R_AXE', 'R_AXE_HIT'])
  assert.deepEqual(parsed.thief.weaponWav[0], ['R_DAGGER', 'R_DAGGER_HIT'])
  assert.deepEqual(parsed.thief.weaponWav[4], [], 'thief 块 4 UNKNOWN 空')
  assert.deepEqual(parsed.thief.weaponWav[5], ['R_BEAMSWDA', 'R_BEAMSWDA_HIT'], 'thief 块 5 차크람')
  // gunner：6 块全空
  assert.equal(parsed.gunner.weaponWav.filter((b) => b.length > 0).length, 0, 'gunner.chr 12 块（含 atgunner）全空')
  // 统计（这 6 个夹具；atfighter.chr 与 fighter.chr 内容相同 → 真实 8 文件 = 30 非空块 / 90 标签）
  let nonEmpty = 0
  let tagCount = 0
  const unique = new Set<string>()
  for (const k of Object.keys(parsed)) {
    for (const b of parsed[k].weaponWav) {
      if (b.length > 0) nonEmpty++
      tagCount += b.length
      for (const t of b) unique.add(t)
    }
  }
  assert.equal(nonEmpty, 25, '6 夹具非空块 25（+atfighter 5 = 真实 30）')
  assert.equal(tagCount, 70, '6 夹具标签 70（+atfighter 20 = 真实 90）')
  assert.equal(unique.size, 62, '唯一标签 62（真实 8 文件同）')
  // 解析不误报：chrParser 诊断里不应有 weapon wav 相关 warn
  assert.ok(!parsed.swordman.diagnostics.some((d) => /weapon wav/i.test(d.key ?? '') || /weapon wav/i.test(d.message)), 'weapon wav 不产生诊断')
})

/* ============================== 2) 武器标签选择 ============================== */

test('T147-PICK-WEAPONWAV：4 标签 A/B 交替（奇数段 A、偶数段 B）、2 标签固定、空块/未知/枪手 → 空串', () => {
  const sw = parsed.swordman.weaponWav
  // club（둔기，块 2）：4 标签
  assert.equal(pickWeaponWav(sw, 0, 'club', 1, 'swing'), 'R_STICKA')
  assert.equal(pickWeaponWav(sw, 0, 'club', 2, 'swing'), 'STICKB_01')
  assert.equal(pickWeaponWav(sw, 0, 'club', 3, 'swing'), 'R_STICKA', '第 3 段回到 A [待证]')
  assert.equal(pickWeaponWav(sw, 0, 'club', 1, 'hit'), 'R_STICKA_HIT')
  assert.equal(pickWeaponWav(sw, 0, 'club', 2, 'hit'), 'STICKB_HIT_01')
  assert.equal(pickWeaponWav(sw, 0, 'club', 3, 'hit'), 'R_STICKA_HIT')
  // ssword（块 0）/ beamsword（块 5，UNKNOWN 空块在 4 不偏移）
  assert.equal(pickWeaponWav(sw, 0, 'ssword', 1, 'swing'), 'R_MINERALSWDA')
  assert.equal(pickWeaponWav(sw, 0, 'ssword', 1, 'hit'), 'R_MINERALSWDA_HIT')
  assert.equal(pickWeaponWav(sw, 0, 'beamsword', 2, 'swing'), 'BEAMSWDB')
  assert.equal(pickWeaponWav(sw, 0, 'beamsword', 2, 'hit'), 'BEAMSWDB_HIT')
  // hsword 目录名（.equ group name 是 lswd → 别名兜底）
  assert.equal(weaponWavBlockFor(0, 'hsword'), 3)
  assert.equal(weaponWavBlockFor(0, 'lswd'), 3, 'lswd 别名 → hsword')
  assert.equal(pickWeaponWav(sw, 0, 'hsword', 1, 'swing'), 'R_SQUARESWDA')
  // fighter（job 1）/ atfighter（job 7，同 fighter 块序）：knuckle A/B；tonfa 在块 5（UNKNOWN 块 4 占位）
  const ft = parsed.fighter.weaponWav
  assert.equal(pickWeaponWav(ft, 1, 'knuckle', 1, 'swing'), 'R_KNUCKLEA')
  assert.equal(pickWeaponWav(ft, 1, 'knuckle', 2, 'swing'), 'R_KNUCKLEB')
  assert.equal(pickWeaponWav(ft, 1, 'knuckle', 2, 'hit'), 'R_KNUCKLEB_HIT')
  assert.equal(pickWeaponWav(ft, 7, 'knuckle', 1, 'swing'), 'R_KNUCKLEA', 'atfighter 用 fighter 同序块')
  assert.equal(pickWeaponWav(ft, 1, 'tonfa', 1, 'swing'), 'TONFAA_01')
  assert.equal(pickWeaponWav(ft, 1, 'tonfa', 2, 'hit'), 'R_TONFAB_HIT')
  assert.equal(pickWeaponWav(ft, 1, 'boxglove', 1, 'hit'), 'R_KNUCKLEA_HIT')
  // 2 标签（mage/priest/thief）：不随段号
  assert.equal(pickWeaponWav(parsed.mage.weaponWav, 3, 'staff', 1, 'swing'), 'R_STAFF')
  assert.equal(pickWeaponWav(parsed.mage.weaponWav, 3, 'staff', 2, 'swing'), 'R_STAFF')
  assert.equal(pickWeaponWav(parsed.mage.weaponWav, 3, 'staff', 2, 'hit'), 'R_STAFF_HIT')
  assert.equal(pickWeaponWav(parsed.priest.weaponWav, 4, 'cross', 2, 'swing'), 'R_CROSS')
  assert.equal(pickWeaponWav(parsed.priest.weaponWav, 4, 'cross', 2, 'hit'), 'R_CROSS_HIT')
  assert.equal(pickWeaponWav(parsed.thief.weaponWav, 6, 'dagger', 1, 'swing'), 'R_DAGGER')
  assert.equal(pickWeaponWav(parsed.thief.weaponWav, 6, 'dagger', 2, 'hit'), 'R_DAGGER_HIT')
  assert.equal(pickWeaponWav(parsed.thief.weaponWav, 6, 'vajra', 1, 'swing'), 'R_STICKA')
  assert.equal(pickWeaponWav(parsed.thief.weaponWav, 6, 'chakram', 1, 'hit'), 'R_BEAMSWDA_HIT')
  // gunner / atgunner：全空块 → ''
  assert.equal(pickWeaponWav(parsed.gunner.weaponWav, 2, 'revolver', 1, 'swing'), '')
  assert.equal(pickWeaponWav(parsed.gunner.weaponWav, 2, 'revolver', 1, 'hit'), '')
  assert.equal(pickWeaponWav(parsed.gunner.weaponWav, 5, 'handcannon', 1, 'swing'), '')
  // 未知武器 / 无数据 / 非法块索引 → ''
  assert.equal(pickWeaponWav(sw, 0, 'unknownweapon', 1, 'swing'), '')
  assert.equal(pickWeaponWav(sw, 0, '', 1, 'swing'), '')
  assert.equal(pickWeaponWav(null, 0, 'club', 1, 'swing'), '')
  assert.equal(pickWeaponWav([], 0, 'club', 1, 'swing'), '')
  assert.equal(pickWeaponWav(sw, 0, 'club', 0, 'swing'), 'R_STICKA', '段号 0 归一为 1')
  // 映射表自检：无重复武器键、job 0..7 都有表
  for (let j = 0; j <= 7; j++) assert.ok(WEAPON_WAV_BLOCK_ORDER[j] && WEAPON_WAV_BLOCK_ORDER[j].length === 6, `job ${j} 6 块`)
})

/* ============================== 3) 真实 audio.xml：标签存在性 / GROUP 统计 ============================== */

test('T147-REAL-AUDIO-TAGS：62 个武器标签全部存在；ITEM_PICK/GOLD_DROP1,2/CLICK_BUTTON1..4 存在；GOLD_DROP 不存在', { skip: !hasRealAudio }, () => {
  const xml = fs.readFileSync(realAudioPath, 'utf8')
  const p = parseAudioXml(xml) as unknown as AudioTagMap
  const weaponTags = new Set<string>()
  for (const k of Object.keys(parsed)) for (const b of parsed[k].weaponWav) for (const t of b) weaponTags.add(t)
  const missing: string[] = []
  for (const t of weaponTags) {
    const key = t.toUpperCase()
    const ok = !!(p.effects?.[key] || p.music?.[key] || p.ambient?.[key] || p.randomItems?.[key]?.length || p.random?.[key]?.length)
    if (!ok) missing.push(t)
  }
  assert.equal(weaponTags.size, 62)
  assert.deepEqual(missing, [], '62 个 [weapon wav] 标签全部存在于 audio.xml')
  // 挥砍/命中标签是 RANDOM 的情形（如 R_MINERALSWDA/R_DAGGER_HIT）解析后落到 EFFECT
  assert.equal(resolveAudioTagVariant(p, 'R_MINERALSWDA', () => 0), 'MINERALSWDA_01')
  assert.equal(resolveAudioTagVariant(p, 'R_DAGGER', () => 0), 'DAGGER_01')
  assert.equal(resolveAudioTagVariant(p, 'R_KNUCKLEA', () => 0), 'KNUCKLEA_01')
  assert.equal(resolveAudioTagVariant(p, 'R_STICKA_HIT', () => 0.9), 'STICKA_HIT_02')
  // 拾取/金币/UI 标签
  for (const id of ['ITEM_PICK', 'GOLD_DROP1', 'GOLD_DROP2', 'CLICK_BUTTON1', 'CLICK_BUTTON2', 'CLICK_BUTTON3', 'CLICK_BUTTON4']) {
    assert.ok(p.effects?.[id], `${id} 是真实 EFFECT`)
  }
  assert.equal(p.effects?.['GOLD_DROP'], undefined, 'GOLD_DROP 不存在（不得使用）')
  assert.equal(p.effects?.['CLICK_BUTTON'], undefined, 'CLICK_BUTTON 不存在（不得使用）')
  // 真实 `.act [SOUND]` 采样标签存在
  for (const id of ['MOOSAM_SKILL_01', 'MOOSAM_CANNON', 'MOOSAM_SKILL_03', 'BL_SHOTCUN', 'R_HIT_WOOD2']) {
    assert.ok(p.effects?.[id] || p.randomItems?.[id]?.length, `.act 采样标签 ${id} 存在`)
  }
})

test('T147-REAL-GROUP-NO-MUSIC：真实 64 GROUP 无一含 MUSIC 成员（含 RANDOM 成员展开）；GROUP 首标签地图 BGM 仍无解（不臆造）', { skip: !hasRealAudio }, () => {
  const xml = fs.readFileSync(realAudioPath, 'utf8')
  const p = parseAudioXml(xml) as unknown as AudioTagMap
  const groups = p.groups ?? {}
  assert.equal(Object.keys(groups).length, 64)
  let memberCount = 0
  let multi = 0
  let musicDirect = 0
  let musicViaRandom = 0
  for (const g of Object.values(groups)) {
    memberCount += g.length
    if (g.length > 1) multi++
    for (const it of g) {
      const k = it.tag.trim().toUpperCase()
      if (p.music?.[k]) musicDirect++
      const r = p.randomItems?.[k]
      if (r) for (const m of r) if (p.music?.[m.tag.trim().toUpperCase()]) musicViaRandom++
    }
  }
  assert.equal(memberCount, 130)
  assert.equal(multi, 44, '44 个多成员 GROUP')
  assert.equal(musicDirect, 0, 'GROUP 无直接 MUSIC 成员（与任务书假设相反）')
  assert.equal(musicViaRandom, 0, 'GROUP 的 RANDOM 成员也到不了 MUSIC')
  // 真实所有 GROUP 名作为地图 [sound] 候选 → pickBgmTagFromMapSounds 仍 null
  assert.equal(pickBgmTagFromMapSounds(Object.keys(groups), p), null)
  // 数据驱动规则可测：全库 64 组都解析不到 MUSIC，故「GROUP 首标签 BGM」在 ch12 无解
})

/* ============================== 4) GROUP 顺序播放计划 ============================== */

test('T147-GROUP-PLAYBACK：真实夹具 G_LOWKICK(0/0)、G_BACK_SUPLEX_START(0.5s)、G_KBUGS_AMB(5/4/9s + RANGE3s + RANDOM)、G_LORIEN(4s + RANGE2s + RANDOM)', () => {
  // 0 延迟两成员（同时起播，顺序保留）
  assert.deepEqual(resolveGroupPlayback(groupTags, 'G_LOWKICK', () => 0), [
    { tag: 'FT_KICK_LOW_01', delayMs: 0 },
    { tag: 'LOWKICK_SWING', delayMs: 0 },
  ])
  // 0.5s 秒 → 500ms
  assert.deepEqual(resolveGroupPlayback(groupTags, 'G_BACK_SUPLEX_START', () => 0), [{ tag: 'FT_BACK_SUPLEX', delayMs: 500 }])
  // G_KBUGS_AMB：rng=0 → 延迟 4000/5000/9000 排序；RANDOM 成员取首项
  const k0 = resolveGroupPlayback(groupTags, 'G_KBUGS_AMB', () => 0)
  assert.deepEqual(k0, [
    { tag: 'CRICKET_01', delayMs: 4000 },
    { tag: 'KBUGS_AMB', delayMs: 5000 },
    { tag: 'MONKEY_01', delayMs: 9000 },
  ])
  // rng=0.5：抖动 3s×0.5=1.5s；RANDOM 变体取各自 50% 位置
  const k5 = resolveGroupPlayback(groupTags, 'G_KBUGS_AMB', () => 0.5)
  assert.deepEqual(k5, [
    { tag: 'CRICKET_02', delayMs: 5500 },
    { tag: 'KBUGS_AMB', delayMs: 6500 },
    { tag: 'MONKEY_02', delayMs: 10500 },
  ])
  // G_LORIEN：RANDOM 成员 R_BIRD_LOOP（AMBIENT 成员 BIRD_01..04）→ 解析成具体标签；DELAY4+RANGE2
  assert.deepEqual(resolveGroupPlayback(groupTags, 'G_LORIEN', () => 0), [{ tag: 'BIRD_01', delayMs: 4000 }])
  assert.deepEqual(resolveGroupPlayback(groupTags, 'G_LORIEN', () => 0.5), [{ tag: 'BIRD_03', delayMs: 5000 }])
  // 未知组 / 空标签 / null tags → []
  assert.deepEqual(resolveGroupPlayback(groupTags, 'G_NOT_EXIST', () => 0), [])
  assert.deepEqual(resolveGroupPlayback(groupTags, '', () => 0), [])
  assert.deepEqual(resolveGroupPlayback(null, 'G_LOWKICK', () => 0), [])
  // 非 GROUP 标签（EFFECT 名）不是组 → []
  assert.deepEqual(resolveGroupPlayback(groupTags, 'FT_BACK_SUPLEX', () => 0), [])
})

test('T147-GROUP-PLAYBACK-SYNTH：嵌套 GROUP 延迟累加、RANDOM 先展开、环防（≤8 层）、非组标签不展开', () => {
  const synth: AudioTagMap = {
    music: { M_TEST: 'music/test.ogg' },
    effects: { E1: 'sounds/e1.wav', E2: 'sounds/e2.wav' },
    random: { R_E: ['E1', 'E2'] },
    randomItems: { R_E: [{ tag: 'E1', prob: 50 }, { tag: 'E2', prob: 50 }] },
    groups: {
      G_NEST: [
        { tag: 'G_INNER', delay: 0.1, delayRange: 0 },
        { tag: 'R_E', delay: 0.5, delayRange: 0 },
      ],
      G_INNER: [{ tag: 'E1', delay: 0.2, delayRange: 0 }],
      G_LOOP: [{ tag: 'G_LOOP', delay: 0.1, delayRange: 0 }],
      G_MUSIC: [{ tag: 'M_TEST', delay: 0, delayRange: 0 }],
    },
  }
  // 嵌套：G_NEST → G_INNER(0.1s) → E1(0.2s) = 300ms；R_E(0.5s) → rng0 → E1@500ms
  assert.deepEqual(resolveGroupPlayback(synth, 'G_NEST', () => 0), [
    { tag: 'E1', delayMs: 300 },
    { tag: 'E1', delayMs: 500 },
  ])
  assert.deepEqual(resolveGroupPlayback(synth, 'G_NEST', () => 0.9), [
    { tag: 'E1', delayMs: 300 },
    { tag: 'E2', delayMs: 500 },
  ])
  // 自引用环：深度到 8 层上限终止，返回空（不挂死、不返回半截成员）
  const t0 = Date.now()
  assert.deepEqual(resolveGroupPlayback(synth, 'G_LOOP', () => 0), [])
  assert.ok(Date.now() - t0 < 500, '环在 8 层内终止')
  // RANDOM 标签直接传给 resolveGroupPlayback（非 GROUP）→ []
  assert.deepEqual(resolveGroupPlayback(synth, 'R_E', () => 0), [])
})

test('T147-BGM-GROUP-EXPAND：通用规则——GROUP 成员含 MUSIC 时取首个 MUSIC；真实 GROUP 展开仍 null（ch12 实测 0 个 MUSIC 成员）', () => {
  const synth: AudioTagMap = {
    music: { M_TEST: 'music/test.ogg', M_DIRECT: 'music/direct.ogg' },
    effects: { E1: 'sounds/e1.wav' },
    random: {},
    randomItems: {},
    groups: {
      G_MUSIC: [{ tag: 'M_TEST', delay: 0, delayRange: 0 }],
      G_MIX: [
        { tag: 'E1', delay: 0, delayRange: 0 },
        { tag: 'M_TEST', delay: 0.2, delayRange: 0 },
      ],
      G_NEST_MUSIC: [{ tag: 'G_MUSIC', delay: 0.1, delayRange: 0 }],
      G_NO_MUSIC: [{ tag: 'E1', delay: 0, delayRange: 0 }],
    },
  }
  assert.equal(pickBgmTagFromMapSounds(['G_MUSIC'], synth), 'M_TEST', 'GROUP 成员直接是 MUSIC')
  assert.equal(pickBgmTagFromMapSounds(['G_MIX'], synth), 'M_TEST', 'GROUP 多成员中取首个 MUSIC')
  assert.equal(pickBgmTagFromMapSounds(['G_NEST_MUSIC'], synth), 'M_TEST', '嵌套 GROUP 成员 MUSIC')
  assert.equal(pickBgmTagFromMapSounds(['G_NO_MUSIC', 'M_DIRECT'], synth), 'M_DIRECT', '无 MUSIC 的 GROUP 跳过，继续下一个地图标签')
  assert.equal(pickBgmTagFromMapSounds(['G_NO_MUSIC'], synth), null)
  // 真实夹具：G_LORIEN 只有 BIRD 环境音（AMBIENT/RANDOM），无 MUSIC → null
  assert.equal(pickBgmTagFromMapSounds(['G_LORIEN'], groupTags), null)
  // 回归：直接 MUSIC 标签仍取首个
  assert.equal(pickBgmTagFromMapSounds(['G_LOWKICK', 'M_TEST'], synth), 'M_TEST')
})

/* ============================== 5) `.act [SOUND]` 解析 ============================== */

test('T147-ACT-SOUND：真实 cannonattack / cannonattack2_1 / damage1 夹具解析出 tag + offset 原值；soundLines 原文保留', () => {
  const ca = parseActScript(readText('./fixtures/t147/cannonattack.act.txt'), 'monster/act8/blackscalemoussambani/action/cannonattack.act')
  assert.deepEqual(ca.actSounds, [
    { tag: 'MOOSAM_SKILL_01', offset: 0 },
    { tag: 'MOOSAM_CANNON', offset: 2 },
  ])
  assert.equal(ca.soundLines.length, 2, 'soundLines 原文保留（向后兼容）')
  assert.equal(ca.baseAni, 'monster/act8/blackscalemoussambani/animation/cannonattack.ani')
  const ca2 = parseActScript(readText('./fixtures/t147/cannonattack2_1.act.txt'), 'monster/act8/blackscalemoussambani/action/cannonattack2_1.act')
  assert.deepEqual(ca2.actSounds, [
    { tag: 'MOOSAM_SKILL_03', offset: 0 },
    { tag: 'BL_SHOTCUN', offset: 1 },
  ])
  const dmg = parseActScript(readText('./fixtures/t147/monster_act8_woodendoll_nb_action_damage1.act.txt'), 'monster/act8/woodendoll_nb/action/damage1.act')
  assert.deepEqual(dmg.actSounds, [{ tag: 'R_HIT_WOOD2', offset: 0 }])
  // 无 [SOUND] 的 act → 空数组
  const noSound = parseActScript('[MOTION]\n[BASE ANI] `../x/stay.ani`\n[/MOTION]\n', 'monster/x/action/stay.act')
  assert.deepEqual(noSound.actSounds, [])
  assert.deepEqual(noSound.soundLines, [])
})

test('T147-ACT-SOUND-LINES：纯函数边界（缺 offset、空行、无标签行、多个数字取首个）', () => {
  assert.deepEqual(parseActSoundLines(['`A` 12', '', '   ', '`B`', 'plain line', '`C` -1 2 3', '`D` foo']), [
    { tag: 'A', offset: 12 },
    { tag: 'B' },
    { tag: 'C', offset: -1 },
    { tag: 'D' },
  ])
  assert.deepEqual(parseActSoundLines([]), [])
})

/* ============================== 6) 源码锚点 ============================== */

test('T147-SOURCE：引擎/音频/主线程接入锚点（缺一即说明接线回退）', () => {
  const engine = fs.readFileSync(here('../../src/dungeonEngine.ts'), 'utf8')
  const audio = fs.readFileSync(here('../../src/audio.ts'), 'utf8')
  const main = fs.readFileSync(here('../../src/main.ts'), 'utf8')
  const rm = fs.readFileSync(here('../../src/resourceManager.ts'), 'utf8')
  const worker = fs.readFileSync(here('../../src/pvfWorker.ts'), 'utf8')
  const cat = fs.readFileSync(here('../../src/pvfCatalog.ts'), 'utf8')
  assert.ok(engine.includes('pickWeaponWav'), '引擎消费 .chr [weapon wav]')
  assert.ok(engine.includes('attackHitWav('), '普攻命中音 .atk hitWav 优先 + weapon hit 回退')
  assert.ok(engine.includes('weaponWavTag('), '挥砍武器标签选择')
  assert.ok(engine.includes('attackActionSounds'), '.act attack [SOUND] 接入')
  assert.ok(engine.includes('actDamageSound') && engine.includes('actDownSound'), '.act damage/down [SOUND] 接入')
  assert.ok(engine.includes("playSfxSafe(goldPick ?") && engine.includes("'ITEM_PICK'"), '拾取 ITEM_PICK / GOLD_DROP1,2')
  assert.ok(audio.includes('resolveGroupPlan') && audio.includes('sfxGroupTimers'), 'GROUP 定时顺序播放 + 关闭清 timer')
  assert.ok(audio.includes('for (const t of this.sfxGroupTimers) clearTimeout(t)'), 'setEnabled(false) 清理 GROUP timer')
  assert.ok(main.includes("playSfxTag('CLICK_BUTTON1')"), 'UI 点击 CLICK_BUTTON1')
  assert.ok(rm.includes('resolveGroupPlayback(this.audioTags, tagOrPath)'), 'resourceManager 暴露 GROUP 计划')
  assert.ok(worker.includes('resolveGroupPlayback(audioTags, key)'), 'worker GROUP 兜底')
  assert.ok(cat.includes('weaponWav: chrParsed.weaponWav'), 'JobClassMeta 透传 weaponWav')
  assert.ok(cat.includes('attackActionSounds') && cat.includes('actDownSound'), 'PvfMonsterDef 暴露 .act [SOUND]')
})
