// t138（P0 技能表现第一批）数据表测试：
//   - 技能表现表（skillPresentation.ts）逐项断言：剑士 4 技能 + 枪手 3 技能的动作/特效/时长/确定度；
//   - 真实 `.ani` 夹具（fixtures/t138，只读 PVF 原字节）经产品 parseBinaryAni 解析无诊断，且
//     aniActionDurationMs（非哨兵帧 delay 累计）逐段等于表内 fallbackMs —— 证明时长来自真实数据；
//   - 预载清单（skillPresentationPreloadAnis）覆盖所有用到的动作/特效/命中特效且去重；夹具清单中该清单内文件必须全部存在；
//   - 普攻命中特效 NORMAL_ATTACK_HIT_FX 指向真实 common/hiteffect 且真实 200ms（`.atk` 无 hit effect 字段 → 命名推断）。
// 运行：cd web-client; node --experimental-transform-types --test tests/data-pvf/t138SkillPresentation.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseBinaryAni } from '../../src/pvfFormat.ts'
import { aniActionDurationMs } from '../../src/data/battleTiming.ts'
import {
  SKILL_PRESENTATION,
  SWORDMAN_BATCH1_SKILLS,
  SWORDMAN_SKILL_MOTIONS,
  NORMAL_ATTACK_HIT_FX,
  lookupSkillPresentation,
  skillPresentationPreloadAnis,
} from '../../src/data-pvf/skillPresentation.ts'

const FIX_DIR = path.dirname(fileURLToPath(new URL('./fixtures/t138/README.md', import.meta.url)))
const MANIFEST: Record<string, { path: string; bytes?: number; missing?: boolean }> = JSON.parse(
  fs.readFileSync(path.join(FIX_DIR, 't138-ani-manifest.json'), 'utf8'),
)
const HIT_MANIFEST: Record<string, { path: string; bytes?: number; missing?: boolean }> = JSON.parse(
  fs.readFileSync(path.join(FIX_DIR, 't138-hitefx-manifest.json'), 'utf8'),
)
// t143（R20-F3）：女枪 atanimation 真实 `.ani`（aerialknee 510ms 等；独立目录，不能与男枪 animation 混用）
const FEM_MANIFEST: Record<string, { path: string; bytes?: number; missing?: boolean }> = JSON.parse(
  fs.readFileSync(path.join(FIX_DIR, 't143-fem-manifest.json'), 'utf8'),
)
const ALL_MANIFEST = { ...MANIFEST, ...HIT_MANIFEST, ...FEM_MANIFEST }
/** path → 夹具文件名（非 missing）。 */
const BY_PATH = new Map<string, string>()
for (const [file, info] of Object.entries(ALL_MANIFEST)) {
  if (!info.missing) BY_PATH.set(info.path, file)
}
const parsedCache = new Map<string, { ani: any; diag: string[] }>()
function parseFixture(aniPath: string): { ani: any; diag: string[] } {
  const hit = parsedCache.get(aniPath)
  if (hit) return hit
  const file = BY_PATH.get(aniPath)
  assert.ok(file, `夹具清单缺少 ${aniPath}`)
  const bytes = new Uint8Array(fs.readFileSync(path.join(FIX_DIR, file)))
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

const SWORDMAN_SKILLS = [
  { id: 46, name: '上挑', motions: ['upperslashafter'], fallbackMs: [500], fx: ['character/swordman/effect/animation/vaneslash/upper.ani'] },
  { id: 8, name: '三段斩', motions: ['tripleslash1', 'tripleslash2', 'tripleslash3', 'tripleslash4', 'tripleslash5'], fallbackMs: [580, 580, 580, 580, 580], fx: [] },
  { id: 5, name: '鬼斩', motions: ['hardattack', 'hardattackchargeafter'], fallbackMs: [950, 650], fx: ['character/swordman/effect/animation/hardattack1.ani', 'character/swordman/effect/animation/hardattack2.ani'] },
  { id: 77, name: '月光斩', motions: ['moonlightslash1', 'moonlightslash2', 'moonlightslashfull'], fallbackMs: [620, 620, 550], fx: ['character/swordman/effect/animation/moonlightslash1.ani', 'character/swordman/effect/animation/moonlightslash2.ani', 'character/swordman/effect/animation/moonlightslashfull.ani'] },
]

test('T138-TABLE-SWORDMAN：剑士 4 技能表项（动作/特效/时长/确定度）；每段 motionAni 真实解析时长 === fallbackMs', () => {
  for (const s of SWORDMAN_SKILLS) {
    const e = SKILL_PRESENTATION[`0:${s.id}`]
    assert.ok(e, `表应含 0:${s.id}`)
    assert.equal(e.name, s.name)
    assert.deepEqual(e.motions, s.motions, `#${s.id} 动作序列来自 .chr [etc motion]（命名一致）`)
    assert.deepEqual(e.fallbackMs, s.fallbackMs, `#${s.id} 回退时长 = 真实 .ani 帧累计`)
    assert.equal(e.motionAnis.length, e.motions.length, `#${s.id} motionAnis 与 motions 同序同长`)
    assert.equal(e.segmentFx.length, e.motions.length, `#${s.id} segmentFx 与 motions 同序同长`)
    for (let i = 0; i < e.motions.length; i++) {
      assert.equal(e.motionAnis[i], `character/swordman/animation/${e.motions[i]}.ani`)
      const real = durOf(e.motionAnis[i])
      assert.equal(real, e.fallbackMs[i], `#${s.id} 第 ${i} 段 ${e.motionAnis[i]} 真实时长 ${real} === fallbackMs ${e.fallbackMs[i]}`)
    }
    assert.equal(e.certainty, 'inferred', `#${s.id} 映射确定度=inferred（命名推断，PC 未动态实证）`)
  }
  assert.deepEqual(SWORDMAN_BATCH1_SKILLS, [46, 8, 5, 77])
})

test('T138-TABLE-SWORDMAN-FX：剑士技能特效候选真实存在且可解析（vaneslash/tripleslash/hardattack/moonlightslash）', () => {
  const expect: Array<[string, number]> = [
    ['character/swordman/effect/animation/vaneslash/upper.ani', 350],
    ['character/swordman/effect/animation/tripleslash/slash1.ani', 350],
    ['character/swordman/effect/animation/tripleslash/slash2.ani', 350],
    ['character/swordman/effect/animation/tripleslash/slash3.ani', 350],
    ['character/swordman/effect/animation/tripleslash/slash4.ani', 350],
    ['character/swordman/effect/animation/tripleslash/slash5.ani', 350],
    ['character/swordman/effect/animation/hardattack1.ani', 550],
    ['character/swordman/effect/animation/hardattack2.ani', 550],
    ['character/swordman/effect/animation/moonlightslash1.ani', 400],
    ['character/swordman/effect/animation/moonlightslash2.ani', 400],
    ['character/swordman/effect/animation/moonlightslashfull.ani', 350],
  ]
  for (const [p, ms] of expect) assert.equal(durOf(p), ms, `${p} 真实时长 ${ms}ms`)
  for (const s of SWORDMAN_SKILLS) {
    const e = SKILL_PRESENTATION[`0:${s.id}`]
    for (const fx of e.segmentFx) {
      if (fx) assert.ok(BY_PATH.has(fx), `表内特效 ${fx} 应有真实夹具（PVF 存在）`)
    }
  }
})

test('T138-MOONLIGHT-0x0F：月光斩真实动作 `.ani` 的 0x0F 攻击框分布（产品解析，1 号成功无 0xFFFA）', () => {
  const boxes = (p: string): number[] => parseFixture(p).ani.frames.map((f: any) => (f.attackBoxes?.length ?? 0))
  assert.deepEqual(boxes('character/swordman/animation/moonlightslash1.ani'), [0, 0, 1, 1, 0])
  assert.deepEqual(boxes('character/swordman/animation/moonlightslash2.ani'), [1, 1, 0, 0, 0])
  assert.deepEqual(boxes('character/swordman/animation/moonlightslashfull.ani'), [0, 1, 1, 1, 1, 1, 0, 0, 0])
  // t143：0x0F 框真实几何值（非重言）；月光斩 1 号的帧 2/3 与 full 的帧 1..5 均共用同一框
  const m1 = parseFixture('character/swordman/animation/moonlightslash1.ani').ani.frames[2].attackBoxes[0]
  assert.deepEqual({ x: m1.x, y: m1.y, z: m1.z, w: m1.w, h: m1.h, d: m1.d }, { x: -2, y: -15, z: 25, w: 170, h: 30, d: 120 }, 'moonlightslash1 帧 2 框几何')
  const mf = parseFixture('character/swordman/animation/moonlightslashfull.ani').ani.frames[1].attackBoxes[0]
  assert.deepEqual({ x: mf.x, y: mf.y, z: mf.z, w: mf.w, h: mf.h, d: mf.d }, { x: -81, y: -30, z: 0, w: 237, h: 60, d: 174 }, 'moonlightslashfull 帧 1 框几何')
  // 上挑/三段斩/鬼斩动作无 0x0F 框（判定仍走共用矩形，本批不改判定）：显式真值（帧数 × 0）而非同义反复
  const noAtkBoxes: Array<[string, number[]]> = [
    ['upperslashafter', [0, 0, 0, 0, 0]],
    ['tripleslash1', [0, 0, 0, 0, 0]],
    ['tripleslash2', [0, 0, 0, 0, 0]],
    ['tripleslash3', [0, 0, 0, 0, 0]],
    ['tripleslash4', [0, 0, 0, 0, 0]],
    ['tripleslash5', [0, 0, 0, 0, 0]],
    ['hardattack', [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
    ['hardattackchargeafter', [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
  ]
  for (const [p, expected] of noAtkBoxes) {
    assert.deepEqual(boxes(`character/swordman/animation/${p}.ani`), expected, `${p}.ani 无 0x0F 框（显式期望 ${expected.length} 帧全 0）`)
  }
})

test('T138-TABLE-GUNNER：枪手 3 技能时长数据化（#12 格林 / #14 BBQ / #47 浮空弹）', () => {
  const e12 = SKILL_PRESENTATION['2:12']
  assert.deepEqual(e12.motions, ['subweaponfrontrapid1', 'subweaponfrontrapid2'])
  assert.deepEqual(e12.fallbackMs, [400, 200])
  assert.equal(durOf('character/gunner/animation/subweaponfrontrapid1.ani'), 400)
  assert.equal(durOf('character/gunner/animation/subweaponfrontrapid2.ani'), 200)
  assert.equal(e12.certainty, 'data', '#12 时长来自 .skl [level info]「최대 발사 시간」+ 真实 .ani')

  const e14 = SKILL_PRESENTATION['2:14']
  assert.deepEqual(e14.motions, ['aerialknee'])
  assert.deepEqual(e14.fallbackMs, [750])
  assert.equal(durOf('character/gunner/animation/aerialknee.ani'), 750)
  assert.equal(e14.certainty, 'data')

  const e47 = SKILL_PRESENTATION['2:47']
  assert.deepEqual(e47.motions, ['attack1'])
  assert.deepEqual(e47.fallbackMs, [200])
  // attack1.ani 3 帧 [100,100,10000]：10000 是哨兵帧（ANI_HOLD_FRAME_SENTINEL_MS=5000）→ 非哨兵累计 200ms
  assert.equal(parseFixture('character/gunner/animation/attack1.ani').ani.totalMs, 10200)
  assert.equal(durOf('character/gunner/animation/attack1.ani'), 200)
  assert.equal(e47.certainty, 'data')

  // 女枪（job 5）回退到男枪同名表；不存在技能返回 undefined
  assert.equal(lookupSkillPresentation(5, 12), e12)
  assert.equal(lookupSkillPresentation(2, 12), e12)
  assert.equal(lookupSkillPresentation(0, 12), undefined)
  assert.equal(lookupSkillPresentation(3, 46), undefined)

  // t143（R20-F3）：女枪 BBQ #14 用女枪独立条目（atanimation 目录 510ms），不得回退男枪 750ms
  const f14 = SKILL_PRESENTATION['5:14']
  assert.ok(f14, '表应含 5:14 女枪条目')
  assert.equal(f14.job, 5)
  assert.deepEqual(f14.motions, ['aerialknee'])
  assert.deepEqual(f14.motionAnis, ['character/gunner/atanimation/aerialknee.ani'], '女枪动作在 atanimation 目录（JOB_CONFIG[5].aniDir）')
  assert.deepEqual(f14.fallbackMs, [510], '女枪 BBQ 真实时长 510ms（男枪 750ms）')
  assert.equal(f14.certainty, 'data')
  assert.deepEqual(parseFixture('character/gunner/atanimation/aerialknee.ani').ani.frames.map((f: any) => f.delayMs), [150, 80, 80, 80, 120], '女枪 aerialknee 真实帧 delay（548B）')
  assert.equal(durOf('character/gunner/atanimation/aerialknee.ani'), 510)
  assert.equal(durOf('character/gunner/animation/aerialknee.ani'), 750, '男枪 aerialknee 仍 750ms')
  assert.equal(lookupSkillPresentation(5, 14), f14, 'job 5 #14 → 女枪条目（510ms/atanimation）')
  assert.notEqual(lookupSkillPresentation(5, 14), e14, 'job 5 #14 不再回退男枪条目')
  assert.equal(lookupSkillPresentation(2, 14), e14, 'job 2 #14 → 男枪条目（750ms/animation）')
  assert.deepEqual(lookupSkillPresentation(2, 14)!.motionAnis, ['character/gunner/animation/aerialknee.ani'])

  // 女枪 #12/#47：无独立条目 → 回退男枪表；已核对女枪 atanimation 真实动画时长一致（400/200、200）
  assert.equal(lookupSkillPresentation(5, 12), e12)
  assert.equal(lookupSkillPresentation(5, 47), e47)
  assert.equal(durOf('character/gunner/atanimation/subweaponfrontrapid1.ani'), 400, '女枪 subweaponfrontrapid1 真实 400ms（与男枪表一致）')
  assert.equal(durOf('character/gunner/atanimation/subweaponfrontrapid2.ani'), 200, '女枪 subweaponfrontrapid2 真实 200ms（与男枪表一致）')
  assert.equal(parseFixture('character/gunner/atanimation/attack1.ani').ani.totalMs, 10200, '女枪 attack1.ani 含 10000 哨兵帧')
  assert.equal(durOf('character/gunner/atanimation/attack1.ani'), 200, '女枪 attack1 非哨兵 200ms（与男枪表一致）')
})

test('T138-HIT-FX：普攻命中特效指向真实 common/hiteffect（200ms 3 帧），并随引擎叠图；`.atk` 无 hit effect 字段', () => {
  assert.equal(NORMAL_ATTACK_HIT_FX[0], 'common/hiteffect/animation/slashsmall1.ani')
  const { ani, diag } = parseFixture(NORMAL_ATTACK_HIT_FX[0])
  assert.deepEqual(diag, [])
  assert.equal(ani.totalMs, 200)
  assert.equal(ani.frames.length, 3)
  assert.deepEqual(ani.frames.map((f: any) => f.delayMs), [50, 50, 100])
  // 技能命中候选也在真实清单内
  for (const s of SWORDMAN_SKILLS) {
    const e = SKILL_PRESENTATION[`0:${s.id}`]
    if (e.hitAni) {
      assert.ok(BY_PATH.has(e.hitAni), `${e.hitAni} 夹具存在`)
      assert.deepEqual(parseFixture(e.hitAni).diag, [])
    }
  }
})

test('T138-PRELOAD：skillPresentationPreloadAnis 覆盖表内所有动作/特效/命中特效 + 普攻命中特效，去重；夹具内全部可解析', () => {
  const list = skillPresentationPreloadAnis()
  assert.equal(new Set(list).size, list.length, '预载清单应去重')
  for (const e of Object.values(SKILL_PRESENTATION)) {
    for (const p of e.motionAnis) assert.ok(list.includes(p), `预载含 ${p}`)
    for (const p of e.segmentFx) if (p) assert.ok(list.includes(p), `预载含 ${p}`)
    if (e.hitAni) assert.ok(list.includes(e.hitAni), `预载含 ${e.hitAni}`)
  }
  assert.ok(list.includes(NORMAL_ATTACK_HIT_FX[0]))
  // 关键路径抽查（非枪手/枪手本批用到）
  for (const key of [
    'character/swordman/animation/upperslashafter.ani',
    'character/swordman/animation/tripleslash1.ani',
    'character/swordman/animation/hardattack.ani',
    'character/swordman/animation/moonlightslash1.ani',
    'character/swordman/effect/animation/vaneslash/upper.ani',
    'character/gunner/animation/aerialknee.ani',
    'character/gunner/atanimation/aerialknee.ani',
    'common/hiteffect/animation/slashsmall1.ani',
  ]) {
    assert.ok(list.includes(key), `预载含 ${key}`)
  }
  // 表内全部路径在夹具中存在（PVF 实测存在），无 0xFFFA 类解析失败
  for (const p of list) {
    if (BY_PATH.has(p)) {
      assert.deepEqual(parseFixture(p).diag, [], `${p} 可被产品解析器解析`)
    }
  }
})

test('T138-SWORDMAN-MOTIONS：SWORDMAN_SKILL_MOTIONS 为剑士 4 技能动作 stem 去重（11 段），供 preloadCombatMotions 扩展', () => {
  const stems = SWORDMAN_SKILL_MOTIONS
  assert.equal(stems.length, 11, '1（上挑）+5（三段斩）+2（鬼斩）+3（月光斩）=11 个唯一 stem')
  assert.equal(new Set(stems).size, stems.length)
  for (const s of ['upperslashafter', 'tripleslash1', 'tripleslash5', 'hardattack', 'hardattackchargeafter', 'moonlightslash1', 'moonlightslashfull']) {
    assert.ok(stems.includes(s), `含 ${s}`)
  }
})
