// golden 夹具度量：纯函数、零第三方依赖；供 node:test 与命令行脚本共用。
// 指标口径固定为「按 golden 快照逐帧计算」，与 native / wasm 的 replayGolden 对拍互为补充：
// replayGolden 证明字节级一致，这里证明夹具本身携带的物理/状态机观测值没有漂移。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const WEB_CLIENT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
export const GOLDEN_DIR = path.join(WEB_CLIENT_DIR, 'tests', 'golden')
export const CORE_JSON_PATH = path.join(WEB_CLIENT_DIR, 'tests', 'core.json')

export function listGoldenFiles(dir = GOLDEN_DIR) {
  return fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).sort()
}

export function readGoldenText(name, dir = GOLDEN_DIR) {
  return fs.readFileSync(path.join(dir, name), 'utf8')
}

export function parseGoldenJsonl(text) {
  const frames = []
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line) continue
    let obj
    try {
      obj = JSON.parse(line)
    } catch (err) {
      throw new Error(`golden 第 ${i + 1} 行不是合法 JSON: ${err.message}`)
    }
    frames.push(obj)
  }
  return frames
}

const round3 = (v) => Math.round(v * 1000) / 1000

export function computeGoldenMetrics(frames) {
  if (!Array.isArray(frames) || frames.length === 0) {
    throw new Error('golden 帧为空，无法计算指标')
  }
  const snaps = frames.map((f) => f.snapshot)
  const players = snaps.map((s) => s.player)
  const goblins = snaps.map((s) => s.goblin)

  let frameContiguous = true
  const frameNumbers = []
  for (let i = 0; i < snaps.length; i++) {
    frameNumbers.push(snaps[i].frame)
    if (snaps[i].frame !== i + 1) frameContiguous = false
  }

  let peakZ = 0
  let airTicks = 0
  let maxGZ = 0
  let maxVx = 0
  let maxGoblinHitstun = 0
  for (let i = 0; i < snaps.length; i++) {
    const p = players[i]
    const g = goblins[i]
    if (p.zf > peakZ) peakZ = p.zf
    if (p.zf > 0) airTicks++
    if (p.vx > maxVx) maxVx = p.vx
    if (g && g.zf > maxGZ) maxGZ = g.zf
    if (g && g.hitstun > maxGoblinHitstun) maxGoblinHitstun = g.hitstun
  }

  const hitstopFrames = []
  const hitstunFrames = []
  for (let i = 0; i < snaps.length; i++) {
    if (players[i].hitstop > 0) hitstopFrames.push(i + 1)
    if (players[i].hitstun > 0) hitstunFrames.push(i + 1)
  }

  const hpDropFrames = []
  const hpDrops = []
  for (let i = 1; i < snaps.length; i++) {
    if (goblins[i].hp < goblins[i - 1].hp) {
      hpDropFrames.push(i + 1)
      hpDrops.push({ frame: i + 1, hp: goblins[i].hp })
    }
  }

  const stateSwitches = []
  for (let i = 1; i < snaps.length; i++) {
    if (players[i].state !== players[i - 1].state || players[i].anim !== players[i - 1].anim) {
      stateSwitches.push({
        frame: i + 1,
        state: players[i].state,
        anim: players[i].anim,
        input: frames[i].input,
      })
    }
  }

  const last = snaps[snaps.length - 1]
  return {
    frames: frames.length,
    firstFrame: frameNumbers[0],
    lastFrame: frameNumbers[frameNumbers.length - 1],
    frameContiguous,
    states: [...new Set(players.map((p) => p.state))],
    anims: [...new Set(players.map((p) => p.anim))],
    goblinStates: [...new Set(goblins.map((g) => g.state))],
    inputMasks: [...new Set(frames.map((f) => f.input))].sort((a, b) => a - b),
    maxVx,
    peakZ: round3(peakZ),
    airTicks,
    maxGZ: round3(maxGZ),
    hitstopFrames,
    hitstunFrames,
    hpDropFrames,
    hpDrops,
    maxGoblinHitstun,
    comboMax: Math.max(...players.map((p) => p.combo)),
    stateSwitches,
    finalPlayerXf: last.player.xf,
    finalGoblinXf: last.goblin.xf,
    finalGoblinHp: last.goblin.hp,
    finalGoblinState: last.goblin.state,
  }
}

export function readAllGoldenMetrics(dir = GOLDEN_DIR) {
  const out = {}
  for (const name of listGoldenFiles(dir)) {
    out[name] = computeGoldenMetrics(parseGoldenJsonl(readGoldenText(name, dir)))
  }
  return out
}
