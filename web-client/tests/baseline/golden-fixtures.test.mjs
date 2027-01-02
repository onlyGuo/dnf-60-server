// 基线夹具断言：golden 4 文件 / 900 帧、core.json 参数与各用例关键观测量。
// 运行：node --test web-client/tests/baseline/（或 node --test tests/baseline/ 于 web-client 目录）
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  CORE_JSON_PATH,
  computeGoldenMetrics,
  listGoldenFiles,
  parseGoldenJsonl,
  readAllGoldenMetrics,
  readGoldenText,
} from '../../scripts/lib/golden-metrics.mjs'

const all = readAllGoldenMetrics()
const core = JSON.parse(fs.readFileSync(CORE_JSON_PATH, 'utf8'))

test('夹具：golden 文件数量为 4，帧数 240/180/180/300，合计 900，帧号连续', () => {
  assert.deepEqual(listGoldenFiles(), [
    '01_move_dash_turn.jsonl',
    '02_jump_air.jsonl',
    '03_combo_buffer_cancel.jsonl',
    '04_hit_hitstop_juggle.jsonl',
  ])
  const expected = {
    '01_move_dash_turn.jsonl': 240,
    '02_jump_air.jsonl': 180,
    '03_combo_buffer_cancel.jsonl': 180,
    '04_hit_hitstop_juggle.jsonl': 300,
  }
  let total = 0
  for (const [name, frames] of Object.entries(expected)) {
    const m = all[name]
    assert.ok(m, `缺少夹具 ${name}`)
    assert.equal(m.frames, frames, `${name} 帧数`)
    assert.equal(m.frameContiguous, true, `${name} 帧号应从 1 连续递增`)
    assert.equal(m.firstFrame, 1, `${name} 首帧`)
    assert.equal(m.lastFrame, frames, `${name} 末帧`)
    total += m.frames
  }
  assert.equal(total, 900, 'golden 总帧数应为 900')
})

test('夹具：每行均为合法 JSON，且 snapshot.player/goblin 结构完整', () => {
  const playerKeys = ['x', 'xf', 'yf', 'zf', 'vx', 'vy', 'vz', 'facing', 'state', 'anim', 'hitstop', 'hitstun', 'hp', 'combo', 'hurtbox']
  const goblinKeys = ['x', 'xf', 'yf', 'zf', 'vx', 'vy', 'vz', 'facing', 'state', 'anim', 'hitstop', 'hitstun', 'hp', 'combo', 'hurtbox']
  for (const name of listGoldenFiles()) {
    const frames = parseGoldenJsonl(readGoldenText(name))
    assert.ok(frames.length > 0)
    for (let i = 0; i < frames.length; i++) {
      const f = frames[i]
      assert.equal(typeof f.input, 'number', `${name}:${i + 1} input`)
      assert.ok(Number.isInteger(f.input) && f.input >= 0, `${name}:${i + 1} input 应为非负整数`)
      const s = f.snapshot
      assert.ok(s && s.player && s.goblin, `${name}:${i + 1} 缺少 player/goblin`)
      for (const k of playerKeys) assert.ok(k in s.player, `${name}:${i + 1} player.${k} 缺失`)
      for (const k of goblinKeys) assert.ok(k in s.goblin, `${name}:${i + 1} goblin.${k} 缺失`)
      assert.equal(s.frame, i + 1, `${name}:${i + 1} snapshot.frame`)
      for (const k of ['x', 'xf', 'yf', 'zf', 'vx', 'vy', 'vz']) {
        assert.ok(Number.isFinite(s.player[k]), `${name}:${i + 1} player.${k} 非有限数`)
        assert.ok(Number.isFinite(s.goblin[k]), `${name}:${i + 1} goblin.${k} 非有限数`)
      }
    }
  }
})

test('core.json：schema=2、60Hz tick 与 A12 剑士参数', () => {
  assert.equal(core.schema, 2)
  assert.equal(core.source, 'DNF 2011 CN A12 Script.pvf')
  assert.equal(core.tickHz, 60)
  assert.ok(Math.abs(core.tickMs - 1000 / 60) < 1e-12, `tickMs=${core.tickMs}`)
  assert.deepEqual(core.swordman.physics, {
    width: 40,
    depth: 10,
    hpMax: 180,
    mpMax: 140,
    moveSpeed: 850,
    attackSpeed: 850,
    castSpeed: 700,
    hitRecovery: 600,
    jumpPower: 430,
    weight: 68000,
    jumpSpeed: 95,
  })
  assert.deepEqual(Object.keys(core.swordman.attacks).sort(), ['attack1', 'attack2', 'attack3'])
  assert.deepEqual(core.swordman.attacks.attack1, {
    damageBonus: -15,
    attackType: 'physic',
    reaction: 'damage',
    pushAside: 30,
    liftUp: 30,
    direction: 'hit down',
    hitStop: 60,
  })
  assert.equal(core.swordman.attacks.attack3.reaction, 'down')
  assert.equal(core.swordman.attacks.attack3.liftUp, 300)
  assert.deepEqual(Object.keys(core.swordman.animations), [
    'stay',
    'move',
    'dash',
    'jump',
    'attack1',
    'attack2',
    'attack3',
    'damage1',
    'down',
  ])
  assert.equal(core.swordman.animations.stay.frames[0].delay_ms, 120)
  assert.deepEqual(core.goblin.animations && Object.keys(core.goblin.animations), ['stay', 'move', 'attack1', 'damage1', 'down'])
  assert.equal(core.goblin.hpMax, 1200)
  assert.equal(core.goblin.hitRecovery, 250)
  assert.ok(core.gunner && core.gunner.physics.moveSpeed === 820 && core.npcs && core.npcs.linus, 'gunner/npcs 数据应保留')
})

test('01_move_dash_turn：240 帧内 walk→dash→idle，dash vx=286，终点 xf=542.167', () => {
  const m = all['01_move_dash_turn.jsonl']
  assert.deepEqual(m.states, ['idle', 'walk', 'dash'])
  assert.deepEqual(m.anims, ['stay', 'move', 'dash'])
  assert.equal(m.maxVx, 286)
  assert.equal(m.peakZ, 0)
  assert.equal(m.airTicks, 0)
  assert.equal(m.finalPlayerXf, 542.167)
  assert.equal(m.finalGoblinXf, 520)
  assert.equal(m.finalGoblinHp, 1200)
  assert.deepEqual(m.hitstopFrames, [])
  assert.deepEqual(m.hpDropFrames, [])
  assert.equal(m.comboMax, 0)
  assert.deepEqual(m.inputMasks, [0, 1, 2])
})

test('02_jump_air：180 帧内跳跃滞空，peak_z=58.083，空/地最大 vx=143', () => {
  const m = all['02_jump_air.jsonl']
  assert.deepEqual(m.states, ['idle', 'jump', 'walk'])
  assert.deepEqual(m.anims, ['stay', 'jump', 'move'])
  assert.equal(m.maxVx, 143)
  assert.equal(m.peakZ, 58.083)
  // 口径：player.zf > 0 的累计帧数（非连续滞空段长度）
  assert.equal(m.airTicks, 66)
  assert.equal(m.finalPlayerXf, 280)
  assert.equal(m.finalGoblinXf, 520)
  assert.equal(m.finalGoblinHp, 1200)
  assert.deepEqual(m.hitstopFrames, [])
  assert.deepEqual(m.inputMasks, [0, 1, 2, 17, 18])
})

test('03_combo_buffer_cancel：180 帧内三连招按 10/32/60 帧切换，92 帧回到 idle', () => {
  const m = all['03_combo_buffer_cancel.jsonl']
  assert.deepEqual(m.states, ['idle', 'attack1', 'attack2', 'attack3'])
  assert.deepEqual(m.anims, ['stay', 'attack1', 'attack2', 'attack3'])
  assert.deepEqual(m.stateSwitches, [
    { frame: 10, state: 'attack1', anim: 'attack1', input: 32 },
    { frame: 32, state: 'attack2', anim: 'attack2', input: 32 },
    { frame: 60, state: 'attack3', anim: 'attack3', input: 32 },
    { frame: 92, state: 'idle', anim: 'stay', input: 0 },
  ])
  assert.equal(m.maxVx, 42)
  assert.equal(m.finalPlayerXf, 296.499)
  assert.equal(m.finalGoblinXf, 520)
  assert.equal(m.finalGoblinHp, 1200)
  assert.equal(m.peakZ, 0)
  assert.deepEqual(m.inputMasks, [0, 32])
})

// 04 重录（t12，captain 授权；2027-01-01）：按 PC 实证受击公式 sub_5062F0（reaction damage→800 px/s、down→400 px/s，
// delay=trunc(s*333)=199ms=12 tick；s 取 profile hitStopRaw=60 为 provisional/工具默认/待 t4 校准）。
// 旧 golden 的 27 tick 硬直（exeHitDelayMs 437ms）、push=pushAside×3.6=108、hitstop 4/4/7 tick、落地弹跳 0.32、
// 浮空 ×1.58 均已作废；旧文件保存在 tests/golden/legacy/04_hit_hitstop_juggle.pre-t12.jsonl，对照见 docs/impl/line-a-physics.md。
// 因 800 px/s 击退位移更大，04 场景输入重排为：先靠近再 attack1(f74)→attack2(f92)→attack3(f112)；仍 300 帧、inputMasks 不变。
test('04_hit_hitstop_juggle：300 帧内命中 [79,97,118]、hitstop 0 帧（未定位/默认不启用）、硬直 12、combo 3、浮空 27.5', () => {
  const m = all['04_hit_hitstop_juggle.jsonl']
  assert.deepEqual(m.states, ['idle', 'walk', 'dash', 'attack1', 'attack2', 'attack3'])
  assert.deepEqual(m.anims, ['stay', 'move', 'dash', 'attack1', 'attack2', 'attack3'])
  assert.deepEqual(m.goblinStates, ['idle', 'hit', 'down'])
  assert.equal(m.maxVx, 286)
  assert.equal(m.peakZ, 0)
  assert.equal(m.airTicks, 0)
  assert.equal(m.maxGZ, 27.5)
  assert.deepEqual(m.hpDropFrames, [79, 97, 118])
  assert.deepEqual(m.hpDrops, [
    { frame: 79, hp: 1109 },
    { frame: 97, hp: 989 },
    { frame: 118, hp: 802 },
  ])
  assert.deepEqual(m.hitstopFrames, [])
  assert.deepEqual(m.hitstunFrames, [])
  assert.equal(m.maxGoblinHitstun, 12)
  assert.equal(m.comboMax, 3)
  assert.equal(m.finalPlayerXf, 532.441)
  assert.equal(m.finalGoblinXf, 762.671)
  assert.equal(m.finalGoblinHp, 802)
  assert.equal(m.finalGoblinState, 'idle')
  assert.deepEqual(m.inputMasks, [0, 2, 32])
})

test('computeGoldenMetrics：空输入防御与确定性（同输入两次结果一致）', () => {
  assert.throws(() => computeGoldenMetrics([]), /帧为空/)
  const frames = parseGoldenJsonl(readGoldenText('01_move_dash_turn.jsonl'))
  assert.deepEqual(computeGoldenMetrics(frames), computeGoldenMetrics(frames.map((f) => JSON.parse(JSON.stringify(f)))))
})

// t41（repair-round-2 / R1-A1）：独立 golden 用例（tests/golden/line-a/ 子目录，04 与顶层 4 文件计数不变）。
// 场景：重放 04 到 118 帧（attack3 命中→浮空→落地 down），119..182 走近，183 起身进入 30 tick 无敌窗；
// 184 帧出 attack1（攻击框覆盖石像 hurtbox 但窗内 → 不命中，hp 802 不变）；215 帧窗后出 attack2，220 帧命中 hp 680。
test('line-a/05_wakeup_invuln：183 起身后无敌窗内（184→214）攻击不命中、窗后（215→220）命中；240 帧', () => {
  const p05 = new URL('../golden/line-a/05_wakeup_invuln.jsonl', import.meta.url)
  const frames = parseGoldenJsonl(fs.readFileSync(p05, 'utf8'))
  const m = computeGoldenMetrics(frames)
  assert.equal(m.frames, 240)
  assert.equal(m.frameContiguous, true)
  assert.deepEqual(m.goblinStates, ['idle', 'hit', 'down'])
  assert.equal(m.maxGZ, 27.5)
  assert.equal(m.maxGoblinHitstun, 12)
  assert.deepEqual(m.hpDropFrames, [79, 97, 118, 220])
  assert.deepEqual(m.hpDrops, [
    { frame: 79, hp: 1109 },
    { frame: 97, hp: 989 },
    { frame: 118, hp: 802 },
    { frame: 220, hp: 680 },
  ])
  assert.equal(m.comboMax, 4)
  assert.equal(m.finalGoblinHp, 680)
  assert.equal(m.finalGoblinState, 'idle')
  assert.deepEqual(m.inputMasks, [0, 2, 32])
  // 窗内：183 起身、184 按 attack1；184..219 帧 hp 恒 802（无任何掉血），220 帧 atomic 掉到 680。
  assert.equal(frames[182].snapshot.goblin.state, 'idle', '183 帧起身')
  assert.equal(frames[182].snapshot.goblin.hp, 802)
  assert.equal(frames[183].input, 32, '184 帧按攻击')
  for (let f = 184; f <= 219; f++) {
    assert.equal(frames[f - 1].snapshot.goblin.hp, 802, `f=${f} 无敌窗内不得掉血`)
    assert.equal(frames[f - 1].snapshot.goblin.state, 'idle', `f=${f} 无敌窗内不得进入受击状态`)
  }
  assert.equal(frames[219].snapshot.goblin.hp, 680, '220 帧窗后命中')
  assert.equal(frames[219].snapshot.goblin.state, 'hit')
})
