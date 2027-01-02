// t79/SA2-01（真实 PvfCatalog 路径）：.mob [move speed]=0 → pvfCatalog.loadMonsterDef → PvfMonsterDef.moveSpeed=0
//   →（与 dungeonEngine.monsterCapsOf 同形映射）→ resolveMonsterProgression → moveSpeedPxPerSec=0 / moveSpeedMode='non-positive-zero'
//   / fallbackUsed 含 ext:monster.moveSpeed.zeroNoMove / 告警含 t73 → decideMonsterAction 30 tick 不产生位移。
// 修复前：resolveMobDefaults 把 0 当缺失 → 缺省 300 → legacy 包络 69.23 px/s（t73 的 zeroNoMove 分支不可达）。
// 同时覆盖 t79/SA2-14：真实 catalog 路径下 [hit recovery] 0 → 仍缺省 500（旧值保留）+ 明确告警 + dataDiagnostics pvf.mob.zeroAsMissing。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PvfCatalog } from '../../src/pvfCatalog.ts'
import { A12_BASELINE_PROFILE, resolveMonsterProgression, decideMonsterAction } from '../../src/data-pvf/index.ts'

const FIX = (name: string): string => fs.readFileSync(fileURLToPath(new URL('../data-pvf/fixtures/' + name, import.meta.url)), 'utf8')
const P = A12_BASELINE_PROFILE
const DT = 1000 / 60

const CHIEF = 'monster/act8/chiefmong/chiefmong.mob'
const SKIN = 'monster/character/thief/skintakeoff.mob'
const SYNTH_NORMAL = 'monster/t79/normal300.mob'
const SYNTH_HR0 = 'monster/t79/hr0.mob'
const SYNTH_NORMAL_TEXT = [
  '[name] `T79 Normal`',
  '[width] 40 10',
  '[weight] 45000 45000',
  '[hit recovery] 500 500',
  '[move speed] 300 300',
  '[attack speed] 1000 1000',
  '[attack delay] 1500',
  '[sight] 300',
  '',
].join('\n')
const SYNTH_HR0_TEXT = [
  '[name] `T79 HR0`',
  '[width] 40 10',
  '[weight] 45000 45000',
  '[hit recovery] 0 0',
  '[move speed] 300 300',
  '[attack speed] 1000 1000',
  '[attack delay] 1500',
  '[sight] 300',
  '',
].join('\n')

function makeCatalog(): any {
  const texts = new Map<string, string>([
    [CHIEF, FIX('chiefmong.mob.txt')],
    [SKIN, FIX('skintakeoff.mob.txt')],
    [SYNTH_NORMAL, SYNTH_NORMAL_TEXT],
    [SYNTH_HR0, SYNTH_HR0_TEXT],
  ])
  const res: any = {
    readLst: async (p: string) => {
      if (p !== 'monster/monster.lst') return new Map()
      return new Map<number, string>([
        [9901, CHIEF],
        [9902, SKIN],
        [9903, SYNTH_NORMAL],
        [9904, SYNTH_HR0],
      ])
    },
    readPvfText: async (p: string) => texts.get(p) ?? null,
    readAnis: async () => new Map(),
    loadImg: async () => null,
  }
  return new PvfCatalog(res)
}

/** 与 dungeonEngine.monsterCapsOf(def) 同形（字段一一对应；dungeonEngine 不属 t79 写范围，这里镜像其映射）。 */
function capsFromDef(def: any) {
  return {
    moveSpeed: def.moveSpeed,
    attackDelayMs: def.attackDelayMs,
    thinkTermMs: def.thinkTermMs,
    destinationChangeTermMs: def.destinationChangeTermMs,
    cooltimeMs: def.cooltimeMs,
    sight: def.sight,
    vision: def.vision,
    warlike: def.warlike,
    keepDistanceWithTarget: def.keepDistanceWithTarget,
    hitRecovery: def.hitRecovery,
    weight: def.weight,
    isRanged: def.isRanged,
    hpMaxMultiplier: def.hpMaxMultiplier,
    width: def.width,
    depth: def.depth,
    floatingHeight: def.floatingHeight,
    attackSpeed: def.attackSpeed,
  }
}

function runChase30(caps: any) {
  let x = 600
  let y = 300
  let moved = 0
  let warnedZero = false
  const log: Array<{ dx: number; dy: number }> = []
  for (let i = 0; i < 30; i++) {
    const state: any = { state: 'stay', stateMs: 0, hitstunMs: 0, aiCooldownMs: 999999, x, y, z: 0, facingLeft: false, attackDidHit: false }
    const r = decideMonsterAction({ profile: P, mob: caps, state, target: { x: 480, y: 400, z: 0 }, dtMs: DT, rng: () => 0.5 })
    if (r.dx !== 0 || r.dy !== 0) moved++
    if (r.warnings.some((w) => w.includes('<= 0'))) warnedZero = true
    log.push({ dx: r.dx, dy: r.dy })
    x += r.dx
    y += r.dy
    state.x = x
    state.y = y
  }
  return { x, y, moved, warnedZero, log }
}

test('t79/SA2-01 真实 PvfCatalog 路径：chiefmong [move speed] 0 → loadMonsterDef.moveSpeed=0 → caps → 0 速/zeroNoMove（旧实现 300→69.23）', async () => {
  const cat = makeCatalog()
  const def = await cat.loadMonsterDef(9901)
  assert.ok(def, 'loadMonsterDef 应返回 chiefmong def')
  assert.equal(def.moveSpeed, 0, 'PvfMonsterDef.moveSpeed 应保留 0（旧实现：resolveMobDefaults 回退 300）')
  assert.equal(def.parsed.moveSpeed, 0, 'parsed 原值 0（mobParser 保留 0）')
  assert.equal((def.warnings ?? []).some((w: string) => w.includes('[move speed]')), false, 'def.warnings 不应含 [move speed] 缺失/缺省告警')
  const diags: any[] = (cat as any).dataDiagnostics ?? []
  assert.equal(diags.some((d) => d.message.includes('move speed') && (d.message.includes('缺失/非法') || d.message.includes('缺省 300'))), false, 'dataDiagnostics 不应记录 move speed 缺省')
  assert.equal(diags.some((d) => d.code === 'pvf.mob.zeroMoveSpeedKept'), false, 'info 级诊断不进 dataDiagnostics（recordDiagnostics 仅 warn）')

  const caps = capsFromDef(def)
  assert.equal(caps.moveSpeed, 0)
  const prog = resolveMonsterProgression(P, caps)
  assert.equal(prog.moveSpeedPxPerSec, 0, '真实 catalog 路径 0 速怪不应移动（旧 bug 69.23 px/s）')
  assert.equal(prog.moveSpeedPxPerMs, 0)
  assert.equal(prog.moveSpeedPerTickPx, 0)
  assert.equal(prog.moveSpeedMode, 'non-positive-zero', 't73 zeroNoMove 分支经真实 catalog 路径可达')
  assert.ok(prog.fallbackUsed.includes('ext:monster.moveSpeed.zeroNoMove'))
  assert.equal(prog.fallbackUsed.includes('ext:monster.moveSpeed.legacyEnvelope'), false)
  assert.ok(prog.warnings.some((w) => w.includes('t73') && w.includes('<= 0')), '应输出 zeroNoMove 告警')
})

test('t79/SA2-01 真实 PvfCatalog 路径：skintakeoff [move speed] 0 → 0 速（同夹具 [attack speed] 0 也解析为 0）', async () => {
  const cat = makeCatalog()
  const def = await cat.loadMonsterDef(9902)
  assert.ok(def)
  assert.equal(def.moveSpeed, 0)
  assert.equal(def.attackSpeed, 0, 'skintakeoff [attack speed] 0 原样进 def.attackSpeed（SA2-14 另一路：monsterAi 的 attackSpeed<=0 → 1000‰ 现状保留）')
  assert.equal((def.warnings ?? []).some((w: string) => w.includes('[move speed]')), false)
  const prog = resolveMonsterProgression(P, capsFromDef(def))
  assert.equal(prog.moveSpeedPxPerSec, 0)
  assert.equal(prog.moveSpeedMode, 'non-positive-zero')
  assert.ok(prog.fallbackUsed.includes('ext:monster.moveSpeed.zeroNoMove'))
})

test('t79/SA2-01 真实 PvfCatalog 路径：0 速怪 decideMonsterAction 30 tick 不移动（x/y 不变、dx/dy 恒 0、速度 0）', async () => {
  const cat = makeCatalog()
  for (const [id, name] of [[9901, 'chiefmong'], [9902, 'skintakeoff']] as const) {
    const def = await cat.loadMonsterDef(id)
    assert.ok(def)
    const caps = capsFromDef(def)
    assert.equal(caps.moveSpeed, 0, `${name} caps.moveSpeed=0`)
    const r = runChase30(caps)
    assert.equal(r.moved, 0, `${name}: 30 tick 不应产生任何移动`)
    assert.equal(r.x, 600, `${name}: x 不变`)
    assert.equal(r.y, 300, `${name}: y 不变`)
    assert.equal(r.warnedZero, true, `${name}: decide warnings 含 zeroNoMove 告警`)
    assert.ok(r.log.every((l) => l.dx === 0 && l.dy === 0), `${name}: 每 tick dx/dy 均 0`)
  }
})

test('t79/SA2-01 对照（真实 PvfCatalog 路径）：[move speed] 300 的正常怪仍走 legacy 包络（≈69.23 px/s）并会追近，不受零速修复影响', async () => {
  const cat = makeCatalog()
  const def = await cat.loadMonsterDef(9903)
  assert.ok(def)
  assert.equal(def.moveSpeed, 300)
  // t101（t94/R1）：合成正常怪无 * motion / * action → 新增 [mob.anis] 无可用动画告警；此处仍校验无 mobDefaults 告警
  assert.equal(
    (def.warnings ?? []).filter((w: string) => !w.startsWith('[mob.anis]')).length,
    0,
    '合成正常怪六字段齐全 → 无 mobDefaults 告警（t101 起无动画另带 [mob.anis] 告警）',
  )
  const prog = resolveMonsterProgression(P, capsFromDef(def))
  assert.ok(Math.abs(prog.moveSpeedPxPerSec - (300 / 260) * 60) < 1e-9, '300 → ≈69.23 px/s（t73 旧 Web 包络不变）')
  assert.equal(prog.moveSpeedMode, 'legacy-envelope-fallback')
  assert.equal(prog.fallbackUsed.includes('ext:monster.moveSpeed.zeroNoMove'), false)
  // 30 tick 应产生位移（正常怪仍追玩家；逐 tick 步进被截断到停步阈值，不越过）
  const r = runChase30(capsFromDef(def))
  assert.ok(r.moved > 0, '正常 300 速怪 30 tick 内应有移动')
  assert.ok(r.x < 600, '正常怪应朝目标（左）追近')
  assert.ok(r.x >= 480 - 1e-9, '不应越过目标')
})

test('t79/SA2-14 真实 PvfCatalog 路径：[hit recovery] 0 → def.hitRecovery=500（旧值保留）+ 明确告警 + dataDiagnostics pvf.mob.zeroAsMissing', async () => {
  const cat = makeCatalog()
  const def = await cat.loadMonsterDef(9904)
  assert.ok(def)
  assert.equal(def.moveSpeed, 300, '同合成怪 moveSpeed 正常 300 不受 SA2-14 影响')
  assert.equal(def.hitRecovery, 500, 'hitRecovery=0 保留旧行为（缺省 500，待校准）')
  const ws: string[] = def.warnings ?? []
  const w = ws.find((x) => x.startsWith('[mob.defaults]') && x.includes('[hit recovery]'))
  assert.ok(w, 'def.warnings 应挂 [hit recovery] 字段告警（供 t66 warnOnce）')
  assert.ok(w!.includes('原值显式 0') && w!.includes('t79/SA2-14') && w!.includes('缺省 500') && w!.includes('ext:monster.hitRecovery.defaultHitRecovery'))
  const diags: any[] = (cat as any).dataDiagnostics ?? []
  const z = diags.find((d) => d.code === 'pvf.mob.zeroAsMissing')
  assert.ok(z, 'dataDiagnostics 应记录 pvf.mob.zeroAsMissing（warn 级）')
  assert.equal(z.key, 'hitRecovery')
  assert.ok(z.message.includes('mob:monster/t79/hr0.mob:') && z.message.includes('原值显式 0'), '诊断带 mob 前缀与明确文案')
  assert.ok(diags.some((d) => d.code === 'pvf.mob.default' && d.key === 'hitRecovery'))
})
