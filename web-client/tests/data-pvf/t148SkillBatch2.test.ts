// t148（技能表现第二批）数据表测试：
//   - SKILL_PRESENTATION 28 键：t138/t143 原有 8 键（0:46/0:8/0:5/0:77/2:12/2:14/5:14/2:47）保持不变；
//   - 第二批 20 键（剑士 +4：0:58/0:60/0:65/0:9；格斗 +5：1:4/1:5/1:19/1:46/1:58；法师 +4：3:4/3:12/3:13/3:14；
//     圣职 +4：4:1/4:5/4:33/4:56；盗贼 +3：6:5/6:24/6:26）：动作 stem / 动作 .ani / fallbackMs=真实 .ani 非哨兵帧累计 /
//     段特效 / 命中特效 / 确定度 inferred；每段 .ani 在真实夹具（fixtures/t148，只读 PVF 原字节）中且产品 parseBinaryAni 无诊断；
//   - skillPresentationMotionsForJob / skillPresentationKeys / skillPresentationPreloadAnis 与第二批条目一致；
//   - 候选推导工具的真实统计（docs/verify/t148-candidates.json，只读工具产出）与 selected 覆盖。
// 运行：cd web-client; node --experimental-transform-types --test tests/data-pvf/t148SkillBatch2.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseBinaryAni } from '../../src/pvfFormat.ts'
import { aniActionDurationMs } from '../../src/data/battleTiming.ts'
import {
  SKILL_PRESENTATION,
  lookupSkillPresentation,
  skillPresentationKeys,
  skillPresentationMotionsForJob,
  skillPresentationPreloadAnis,
  SWORDMAN_SKILL_MOTIONS,
} from '../../src/data-pvf/skillPresentation.ts'

const FIX_DIR = path.dirname(fileURLToPath(new URL('./fixtures/t148/README.md', import.meta.url)))
const FIX138 = path.dirname(fileURLToPath(new URL('./fixtures/t138/README.md', import.meta.url)))
const T148_MANIFEST: Record<string, { path: string; bytes?: number; missing?: boolean }> = JSON.parse(
  fs.readFileSync(path.join(FIX_DIR, 't148-ani-manifest.json'), 'utf8'),
)
const T138_MANIFEST: Record<string, { path: string; bytes?: number; missing?: boolean }> = JSON.parse(
  fs.readFileSync(path.join(FIX138, 't138-ani-manifest.json'), 'utf8'),
)
const T138_HIT: Record<string, { path: string; bytes?: number; missing?: boolean }> = JSON.parse(
  fs.readFileSync(path.join(FIX138, 't138-hitefx-manifest.json'), 'utf8'),
)
const T143_FEM: Record<string, { path: string; bytes?: number; missing?: boolean }> = JSON.parse(
  fs.readFileSync(path.join(FIX138, 't143-fem-manifest.json'), 'utf8'),
)
const BY_PATH = new Map<string, { dir: string; file: string }>()
for (const [dir, man] of [
  [FIX_DIR, T148_MANIFEST],
  [FIX138, T138_MANIFEST],
  [FIX138, T138_HIT],
  [FIX138, T143_FEM],
] as Array<[string, Record<string, { path: string; missing?: boolean }>]>) {
  for (const [file, info] of Object.entries(man)) {
    if (!info.missing) BY_PATH.set(info.path, { dir, file })
  }
}
const parsedCache = new Map<string, { ani: any; diag: string[] }>()
function parseFixture(aniPath: string): { ani: any; diag: string[] } {
  const hit = parsedCache.get(aniPath)
  if (hit) return hit
  const loc = BY_PATH.get(aniPath)
  assert.ok(loc, `夹具清单缺少 ${aniPath}`)
  const bytes = new Uint8Array(fs.readFileSync(path.join(loc!.dir, loc!.file)))
  const diag: string[] = []
  const ani: any = parseBinaryAni(aniPath, bytes, diag)
  const res = { ani, diag }
  parsedCache.set(aniPath, res)
  return res
}
function durOf(aniPath: string): number {
  const { ani, diag } = parseFixture(aniPath)
  assert.deepEqual(diag, [], `${aniPath} 产品 parseBinaryAni 应无诊断`)
  const d = aniActionDurationMs(ani)
  assert.ok(d && d.durationMs > 0, `${aniPath} 非哨兵帧累计时长应 > 0`)
  return d!.durationMs
}

/** 第二批 20 键期望：motions / segmentFx / hitAni / fallbackMs（时长=真实 .ani 非哨兵累计）。 */
const BATCH2: Array<{
  key: string
  name: string
  motions: string[]
  motionAnis: string[]
  fx: (string | null)[]
  hitAni: string
  ms: number[]
}> = [
  { key: '0:58', name: '剑气斩', motions: ['vaneslashtry', 'vaneslash'], motionAnis: ['character/swordman/animation/vaneslashtry.ani', 'character/swordman/animation/vaneslash.ani'], fx: ['character/swordman/effect/animation/vaneslash/dust.ani', 'character/swordman/effect/animation/vaneslash/smash.ani'], hitAni: 'common/hiteffect/animation/slashsmall2.ani', ms: [350, 1490] },
  { key: '0:60', name: '鬼影闪', motions: ['ghoststepslashready', 'ghoststepslashmove'], motionAnis: ['character/swordman/animation/ghoststepslashready.ani', 'character/swordman/animation/ghoststepslashmove.ani'], fx: ['character/swordman/effect/animation/ghoststepslash/move.ani', 'character/swordman/effect/animation/ghoststepslash/slash1.ani'], hitAni: 'common/hiteffect/animation/slashsmall2.ani', ms: [240, 400] },
  { key: '0:65', name: '跃空锤', motions: ['hopsmashready', 'hopsmash'], motionAnis: ['character/swordman/animation/hopsmashready.ani', 'character/swordman/animation/hopsmash.ani'], fx: ['character/swordman/effect/animation/hopsmash/sword.ani', 'character/swordman/effect/animation/hopsmash/smash.ani'], hitAni: 'common/hiteffect/animation/slashlarge1.ani', ms: [400, 900] },
  { key: '0:9', name: '瞬间斩', motions: ['momentaryslash'], motionAnis: ['character/swordman/animation/momentaryslash.ani'], fx: ['character/swordman/effect/animation/momentaryslash.ani'], hitAni: 'common/hiteffect/animation/slashsmall2.ani', ms: [1055] },
  { key: '1:4', name: '碎骨低踢', motions: ['crashlowkick'], motionAnis: ['character/fighter/animation/crashlowkick.ani'], fx: ['character/fighter/effect/animation/crashlowkick/kick.ani'], hitAni: 'common/hiteffect/animation/slashsmall1.ani', ms: [740] },
  { key: '1:5', name: '上勾拳', motions: ['liftupper'], motionAnis: ['character/fighter/animation/liftupper.ani'], fx: [null], hitAni: 'common/hiteffect/animation/slashsmall1.ani', ms: [740] },
  { key: '1:19', name: '崩拳', motions: ['closepunch'], motionAnis: ['character/fighter/animation/closepunch.ani'], fx: ['character/fighter/effect/animation/closepunchexecute.ani'], hitAni: 'common/hiteffect/animation/slashsmall1.ani', ms: [900] },
  { key: '1:46', name: '下段踢', motions: ['singlekick'], motionAnis: ['character/fighter/animation/singlekick.ani'], fx: ['character/fighter/effect/animation/singlekick.ani'], hitAni: 'common/hiteffect/animation/slashsmall1.ani', ms: [530] },
  { key: '1:58', name: '旋风腿', motions: ['whirlwindkick'], motionAnis: ['character/fighter/animation/whirlwindkick.ani'], fx: ['character/fighter/effect/animation/whirlwindkick.ani'], hitAni: 'common/hiteffect/animation/slashsmall2.ani', ms: [320] },
  { key: '3:4', name: '魔杖刺击', motions: ['thrust'], motionAnis: ['character/mage/animation/thrust.ani'], fx: ['character/mage/effect/animation/thrustover.ani'], hitAni: 'common/hiteffect/animation/magichit1.ani', ms: [660] },
  { key: '3:12', name: '上挑', motions: ['upperswing'], motionAnis: ['character/mage/animation/upperswing.ani'], fx: ['character/mage/effect/animation/upperswing.ani'], hitAni: 'common/hiteffect/animation/magichit1.ani', ms: [686] },
  { key: '3:13', name: '挥击', motions: ['swing'], motionAnis: ['character/mage/animation/swing.ani'], fx: ['character/mage/effect/animation/swing.ani'], hitAni: 'common/hiteffect/animation/magichit1.ani', ms: [720] },
  { key: '3:14', name: '手刀', motions: ['handstrike'], motionAnis: ['character/mage/animation/handstrike.ani'], fx: ['character/mage/effect/animation/handstrike.ani'], hitAni: 'common/hiteffect/animation/magichit1.ani', ms: [620] },
  { key: '4:1', name: '上挑', motions: ['antiairupper'], motionAnis: ['character/priest/animation/antiairupper.ani'], fx: ['character/priest/effect/animation/antiairupper/front.ani'], hitAni: 'common/hiteffect/animation/slashsmall1.ani', ms: [780] },
  { key: '4:5', name: '大摆锤', motions: ['giantswing'], motionAnis: ['character/priest/animation/giantswing.ani'], fx: ['character/priest/effect/animation/giantswing/finish.ani'], hitAni: 'common/hiteffect/animation/slashlarge1.ani', ms: [540] },
  { key: '4:33', name: '碎岩锤', motions: ['choppinghammer'], motionAnis: ['character/priest/animation/choppinghammer.ani'], fx: ['character/priest/effect/animation/choppinghammer.ani'], hitAni: 'common/hiteffect/animation/slashsmall2.ani', ms: [500] },
  { key: '4:56', name: '俯身直拳', motions: ['duckingstraight'], motionAnis: ['character/priest/animation/duckingstraight.ani'], fx: ['character/priest/effect/animation/duckingstraight.ani'], hitAni: 'common/hiteffect/animation/slashsmall1.ani', ms: [480] },
  { key: '6:5', name: '烈焰斩', motions: ['flamecut'], motionAnis: ['character/thief/animation/flamecut.ani'], fx: ['character/thief/effect/animation/flamecut.ani'], hitAni: 'common/hiteffect/animation/slashsmall2.ani', ms: [780] },
  { key: '6:24', name: '手里剑', motions: ['shuriken'], motionAnis: ['character/thief/animation/shuriken.ani'], fx: ['character/thief/effect/animation/shuriken/kunai_air_none.ani'], hitAni: 'common/hiteffect/animation/slashsmall1.ani', ms: [400] },
  { key: '6:26', name: '踝切', motions: ['anklecut'], motionAnis: ['character/thief/animation/anklecut.ani'], fx: ['character/thief/effect/animation/anklecut/spin1.ani'], hitAni: 'common/hiteffect/animation/slashsmall1.ani', ms: [400] },
]

test('T148-TABLE-KEYS：表共 28 键（t138/t143 原 8 键不变 + 第二批 20 键）', () => {
  const keys = skillPresentationKeys()
  assert.equal(keys.length, 28, '8（第一批）+ 20（第二批）')
  const orig = ['0:46', '0:8', '0:5', '0:77', '2:12', '2:14', '5:14', '2:47']
  const batch1 = {
    '0:46': { motions: ['upperslashafter'], ms: [500], certainty: 'inferred' },
    '0:8': { motions: ['tripleslash1', 'tripleslash2', 'tripleslash3', 'tripleslash4', 'tripleslash5'], ms: [580, 580, 580, 580, 580], certainty: 'inferred' },
    '0:5': { motions: ['hardattack', 'hardattackchargeafter'], ms: [950, 650], certainty: 'inferred' },
    '0:77': { motions: ['moonlightslash1', 'moonlightslash2', 'moonlightslashfull'], ms: [620, 620, 550], certainty: 'inferred' },
    '2:12': { motions: ['subweaponfrontrapid1', 'subweaponfrontrapid2'], ms: [400, 200], certainty: 'data' },
    '2:14': { motions: ['aerialknee'], ms: [750], certainty: 'data' },
    '5:14': { motions: ['aerialknee'], ms: [510], certainty: 'data' },
    '2:47': { motions: ['attack1'], ms: [200], certainty: 'data' },
  } as Record<string, { motions: string[]; ms: number[]; certainty: string }>
  for (const k of orig) {
    const e = SKILL_PRESENTATION[k]
    assert.ok(e, `原 ${k} 仍在`)
    assert.deepEqual(e.motions, batch1[k].motions, `${k} 动作不变`)
    assert.deepEqual(e.fallbackMs, batch1[k].ms, `${k} 时长不变`)
    assert.equal(e.certainty, batch1[k].certainty, `${k} 确定度不变`)
  }
  assert.equal(lookupSkillPresentation(5, 14), SKILL_PRESENTATION['5:14'], '女枪 BBQ 独立条目（510）')
  assert.equal(lookupSkillPresentation(2, 14), SKILL_PRESENTATION['2:14'], '男枪 BBQ（750）')
  assert.deepEqual(SWORDMAN_SKILL_MOTIONS.length, 11, 't138 剑士首批常量仍 11 个（不含第二批）')
  for (const b of BATCH2) assert.ok(SKILL_PRESENTATION[b.key], `第二批键 ${b.key} 在表中`)
})

test('T148-TABLE-BATCH2：第二批 20 技能条目逐项（名/动作/动作路径/时长=真实 .ani 非哨兵累计/特效/命中特效/inferred）', () => {
  for (const b of BATCH2) {
    const e = SKILL_PRESENTATION[b.key]
    assert.equal(e.name, b.name, `${b.key} 名`)
    assert.deepEqual(e.motions, b.motions, `${b.key} 动作 stem`)
    assert.deepEqual(e.motionAnis, b.motionAnis, `${b.key} 动作路径`)
    assert.deepEqual(e.segmentFx, b.fx, `${b.key} 段特效（无则 null 如实）`)
    assert.equal(e.hitAni, b.hitAni, `${b.key} 命中特效候选`)
    assert.deepEqual(e.fallbackMs, b.ms, `${b.key} fallbackMs`)
    assert.equal(e.certainty, 'inferred', `${b.key} 确定度 inferred（.skl 无表现字段/命名推断；真实文件+时长已核对）`)
    assert.equal(e.motionAnis.length, e.motions.length, `${b.key} motionAnis 与 motions 同长`)
    assert.equal(e.segmentFx.length, e.motions.length, `${b.key} segmentFx 与 motions 同长`)
    for (let i = 0; i < e.motions.length; i++) {
      assert.equal(durOf(e.motionAnis[i]), e.fallbackMs[i], `${b.key}[${i}] ${e.motionAnis[i]} 真实非哨兵时长 === fallbackMs ${e.fallbackMs[i]}`)
      const fx = e.segmentFx[i]
      if (fx) assert.ok(durOf(fx) > 0, `${b.key}[${i}] 段特效 ${fx} 真实可解析`)
    }
    assert.ok(durOf(e.hitAni!) > 0, `${b.key} 命中特效 ${e.hitAni} 真实可解析`)
    assert.ok(e.source && e.source.length > 0, `${b.key} 有来源说明`)
  }
})

test('T148-SENTINEL-FX：含 10000ms 哨兵帧的动作/特效按非哨兵累计（法师手刀 动作 620ms / 特效 560ms，不是 10620/10560）', () => {
  const act = parseFixture('character/mage/animation/handstrike.ani')
  assert.equal(act.ani.totalMs, 10620, '动作 totalMs 含 10000 哨兵帧')
  assert.equal(durOf('character/mage/animation/handstrike.ani'), 620, '动作非哨兵 620ms === 表 fallbackMs')
  const fx = parseFixture('character/mage/effect/animation/handstrike.ani')
  assert.equal(fx.ani.totalMs, 10560, '特效 totalMs 含 10000 哨兵帧')
  assert.equal(durOf('character/mage/effect/animation/handstrike.ani'), 560, '特效非哨兵 560ms')
  const e = SKILL_PRESENTATION['3:14']
  assert.equal(e.fallbackMs[0], 620)
  // 其余带 0x0F 框的动作（仅记录，不改判定）：剑士 0:58 的 try 段有框、0:65 的 hopsmash 有框
  const ab = (p: string): number[] => parseFixture(p).ani.frames.map((f: any) => (f.attackBoxes?.length ?? 0))
  assert.deepEqual(ab('character/swordman/animation/vaneslashtry.ani'), [0, 0, 1, 1, 0], 'vaneslashtry 帧 2/3 有 0x0F 框（本批仅表现，不改判定）')
  assert.deepEqual(ab('character/swordman/animation/hopsmash.ani'), [0, 0, 0, 1, 1, 1, 0], 'hopsmash 帧 3..5 有 0x0F 框（本批仅表现，不改判定）')
})

test('T148-LOOKUP-JOB：各职业 lookup 精确命中第二批条目；未登记技能返回 undefined（走通用分支）；女枪回退 2 不串到 5:14', () => {
  for (const b of BATCH2) {
    const [job, sid] = b.key.split(':').map(Number)
    assert.equal(lookupSkillPresentation(job, sid), SKILL_PRESENTATION[b.key], `${b.key} lookup 精确命中`)
  }
  assert.equal(lookupSkillPresentation(0, 999), undefined)
  assert.equal(lookupSkillPresentation(1, 999), undefined)
  assert.equal(lookupSkillPresentation(3, 11), undefined, '法师 MagicMissile #11 无动作候选（none）→ 不入表，走通用分支')
  assert.equal(lookupSkillPresentation(6, 1), undefined, '盗贼 RisingCut #1 无动作候选（none）→ 走通用分支')
  assert.equal(lookupSkillPresentation(5, 4), undefined, '女枪 #4 未登记 → undefined（不回退 2:4 也不入 5:14）')
})

test('T148-MOTIONS-PER-JOB：skillPresentationMotionsForJob 按职业聚合（去重、仅已登记键）', () => {
  assert.deepEqual(skillPresentationMotionsForJob(0), [
    'upperslashafter', 'tripleslash1', 'tripleslash2', 'tripleslash3', 'tripleslash4', 'tripleslash5',
    'hardattack', 'hardattackchargeafter', 'moonlightslash1', 'moonlightslash2', 'moonlightslashfull',
    'vaneslashtry', 'vaneslash', 'ghoststepslashready', 'ghoststepslashmove', 'hopsmashready', 'hopsmash', 'momentaryslash',
  ])
  assert.deepEqual(skillPresentationMotionsForJob(1), ['crashlowkick', 'liftupper', 'closepunch', 'singlekick', 'whirlwindkick'])
  assert.deepEqual(skillPresentationMotionsForJob(2), ['subweaponfrontrapid1', 'subweaponfrontrapid2', 'aerialknee', 'attack1'])
  assert.deepEqual(skillPresentationMotionsForJob(3), ['thrust', 'upperswing', 'swing', 'handstrike'])
  assert.deepEqual(skillPresentationMotionsForJob(4), ['antiairupper', 'giantswing', 'choppinghammer', 'duckingstraight'])
  assert.deepEqual(skillPresentationMotionsForJob(5), ['aerialknee'])
  assert.deepEqual(skillPresentationMotionsForJob(6), ['flamecut', 'shuriken', 'anklecut'])
  assert.deepEqual(skillPresentationMotionsForJob(7), [], '男格斗未登记第二批 → 空')
  assert.equal(new Set(skillPresentationMotionsForJob(0)).size, skillPresentationMotionsForJob(0).length, '去重')
})

test('T148-PRELOAD：skillPresentationPreloadAnis 覆盖第二批 20 键的动作/段特效/命中特效并与第一批合并去重', () => {
  const list = skillPresentationPreloadAnis()
  assert.equal(new Set(list).size, list.length, '预载清单去重')
  for (const b of BATCH2) {
    const e = SKILL_PRESENTATION[b.key]
    for (const p of e.motionAnis) assert.ok(list.includes(p), `预载含 ${p}`)
    for (const p of e.segmentFx) if (p) assert.ok(list.includes(p), `预载含 ${p}`)
    if (e.hitAni) assert.ok(list.includes(e.hitAni), `预载含 ${e.hitAni}`)
  }
  for (const p of [
    'character/swordman/animation/vaneslashtry.ani',
    'character/fighter/animation/liftupper.ani',
    'character/mage/animation/handstrike.ani',
    'character/priest/animation/antiairupper.ani',
    'character/thief/animation/anklecut.ani',
    'character/thief/effect/animation/shuriken/kunai_air_none.ani',
    'common/hiteffect/animation/magichit1.ani',
    // 第一批锚点
    'character/swordman/animation/upperslashafter.ani',
    'character/gunner/atanimation/aerialknee.ani',
    'common/hiteffect/animation/slashsmall1.ani',
  ]) {
    assert.ok(list.includes(p), `预载含 ${p}`)
  }
  // 表内全部路径在夹具中存在且可解析（产品 parseBinaryAni 无诊断）
  for (const p of list) {
    assert.ok(BY_PATH.has(p), `预载路径 ${p} 在夹具中（PVF 实测存在）`)
    assert.deepEqual(parseFixture(p).diag, [], `${p} 可解析`)
  }
})

test('T148-CANDIDATES：候选推导工具产出（docs/verify/t148-candidates.json）真实统计与 selected 覆盖', () => {
  const candPath = path.dirname(fileURLToPath(new URL('../../../docs/verify/t148-candidates.json', import.meta.url)))
  const cand = JSON.parse(fs.readFileSync(path.join(candPath, 't148-candidates.json'), 'utf8'))
  assert.equal(cand.schema, 't148-skill-candidates/1')
  assert.equal(cand.source, 'game-files/ch12/Script.pvf')
  assert.equal(cand.rules.minFuzzyLen, 4)
  assert.equal(cand.rules.motion, 'exact|prefix|contains|none')
  const c = cand.counts
  assert.equal(c.skillListRows, 1248, '8 个职业 skill lst 行数合计（154+157+151+177+158+151+124+176）')
  assert.equal(c.sklFilesInPvf, 1349, 'PVF 中 skill/**/*.skl 文件数（与 t135 的 1,351 差 2 为索引/大小写口径，报告已记）')
  assert.equal(c.total.skills, 1248)
  assert.equal(c.total.motionExact, 110, '动作 exact 候选技能数（真实统计）')
  assert.equal(c.total.motionFuzzy, 201, '动作 fuzzy 候选技能数（prefix+contains）')
  assert.equal(c.total.motionNone, 937, '动作 none（无可核对动作候选）')
  assert.equal(c.total.motionExact + c.total.motionFuzzy + c.total.motionNone, 1248, '动作三档合计 = 技能行数')
  assert.equal(c.total.fxExact, 74, '特效 exact（同名 .ani）')
  assert.equal(c.total.fxFuzzy, 474)
  assert.equal(c.total.fxNone, 700)
  assert.equal(c.total.atkExact, 123, '.atk 同名 exact')
  assert.equal(c.total.atkNone, 1125)
  // 每职业合计一致
  let sum = 0
  for (const st of Object.values(c.byJob) as any[]) {
    sum += st.skills
    assert.equal(st.motionExact + st.motionFuzzy + st.motionNone, st.skills, `job ${st.skills} 动作合计`)
  }
  assert.equal(sum, 1248)
  // selected：28 个表键都在候选里，且动作规则为 exact/fuzzy（或枪手原 4 键的 none 走显式/专属）
  assert.equal(cand.selected.length, 28, 'selected 覆盖 28 键')
  const noneKeys = cand.selected.filter((s: any) => s.motionRule === 'none').map((s: any) => s.key)
  assert.deepEqual(noneKeys, ['2:12', '2:14', '5:14', '2:47'], '仅枪手 4 键在 etc motion 名上无同名（它们用 attack motion/专属动作）；第二批 20 键均 exact/fuzzy')
  // exact/fuzzy 计数：selected 里 20 个第二批键 = 20（4 个剑士第二批中 0:58/0:60/0:65 fuzzy? 0:9 exact）
  const selectedRules: Record<string, number> = {}
  for (const s of cand.selected) selectedRules[s.motionRule] = (selectedRules[s.motionRule] || 0) + 1
  assert.equal(selectedRules['none'], 4)
  assert.equal(selectedRules['exact'] + selectedRules['fuzzy'], 24)
})
