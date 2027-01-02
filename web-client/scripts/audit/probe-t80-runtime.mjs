#!/usr/bin/env node
// t85 只读运行时探针 helper：给 scan-behavior-drift.mjs 提供 T80 hitReaction / hitstun 的「当前默认路径」与 opt-in 结果。
// 为什么单独子进程：dungeonEngine.ts 含 TS class parameter property，Node strip-only（默认）无法直接导入；
// 主门禁以 `--experimental-transform-types --no-warnings` 启动本 helper，import 真实产品模块（不改产品源码）。
// 输入：--root <repo> [--config <behavior-models.json>] [--demo-model <id>] [--demo-fixture <ts>]
// 输出：stdout 单个 JSON 对象（ok/profiles/policy/knockback[]/hitstun[]/defaults/counts）。
import fs from 'node:fs'
import path from 'node:path'
import { register } from 'node:module'
import { pathToFileURL, fileURLToPath } from 'node:url'

register(new URL('./ts-resolve-hook.mjs', import.meta.url))

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..')

function parseArgs(argv) {
  const out = { root: REPO_ROOT, config: null, demoModel: null, demoFixture: null }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--root') out.root = path.resolve(argv[++i])
    else if (a === '--config') out.config = path.resolve(argv[++i])
    else if (a === '--demo-model') out.demoModel = argv[++i]
    else if (a === '--demo-fixture') out.demoFixture = path.resolve(argv[++i])
  }
  return out
}
function readJson(p) { return JSON.parse(fs.readFileSync(p, 'utf-8')) }
function impTs(p) { return import(pathToFileURL(p).href) }
function resolveRoot(root, rel) { return path.isAbsolute(rel) ? rel : path.resolve(root, rel) }

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const root = args.root
  const configPath = args.config ?? path.join(root, 'web-client', 'scripts', 'audit', 'behavior-models.json')
  const config = readJson(configPath)
  const atkData = readJson(path.join(root, config.data.atkParams))
  const mobData = readJson(path.join(root, config.data.mobParams))
  const profilesMod = await impTs(resolveRoot(root, config.profile.module))
  const versionProfile = profilesMod[config.profile.export]
  const pp = await impTs(resolveRoot(root, config.physicsProfile.module))
  const de = await impTs(path.join(root, 'web-client', 'src', 'dungeonEngine.ts'))
  const physics = pp.loadPhysicsProfile ? pp.loadPhysicsProfile(config.physicsProfile.id) : null
  if (!physics) throw new Error(`physics profile 不可用: ${config.physicsProfile.id}`)
  // t85：仅测试/opt-in 合规验证用 —— 允许 config.physicsProfile.policyOverrides 覆盖 lineA 策略字段
  // （默认配置不带；真实 opt-in 由产品 profile 自身字段决定，如 profile.lineA.pushAsidePolicy='legacy-go-times-3.6'）。
  const overrides = config.physicsProfile.policyOverrides
  if (overrides && typeof overrides === 'object') {
    for (const [k, v] of Object.entries(overrides)) {
      const parts = k.split('.')
      if (parts.length === 2) physics[parts[0]][parts[1]] = v
    }
  }

  let kbFn = de.resolveT80MonsterKnockbackSpeed
  let hitstunFn = de.resolveT80MonsterHitstun
  if (args.demoModel === 'monster.hitReaction' && args.demoFixture) {
    const mod = await impTs(args.demoFixture)
    if (typeof mod.resolveT80MonsterKnockbackSpeed !== 'function') throw new Error(`demo fixture 缺导出 resolveT80MonsterKnockbackSpeed: ${args.demoFixture}`)
    kbFn = mod.resolveT80MonsterKnockbackSpeed
  }
  if (args.demoModel === 'monster.hitstun' && args.demoFixture) {
    const mod = await impTs(args.demoFixture)
    if (typeof mod.resolveT80MonsterHitstun !== 'function') throw new Error(`demo fixture 缺导出 resolveT80MonsterHitstun: ${args.demoFixture}`)
    hitstunFn = mod.resolveT80MonsterHitstun
  }

  const hitStopRaw = physics.lineA.hitStopRaw?.value
  const decayEnabled = physics.lineA.decaySwitch?.value
  const physicsOptKb = { ...physics, lineA: { ...physics.lineA, pushAsidePolicy: 'legacy-go-times-3.6' } }
  const physicsOptHit = { ...physics, lineA: { ...physics.lineA, hitRecoveryPolicy: 'web-formula' } }

  // --- hitReaction：真实 .atk [push aside] 正值样本（2537） ---
  const atkFiles = Object.values(atkData.files ?? {})
  let kbPos = 0, kbZero = 0, kbNeg = 0
  const knockback = []
  for (const f of atkFiles) {
    const kb = f.pushAside
    if (typeof kb !== 'number' || !Number.isFinite(kb)) continue
    if (kb === 0) { kbZero++; continue }
    if (kb < 0) { kbNeg++; continue }
    kbPos++
    const rc = pp.reactionClass(f.damageReaction)
    const hit = pp.computeHitReaction(physics, { reactionClass: rc, hitStopRaw, hitRecovery: 500, mode: 'pve' })
    const def = kbFn({ reactionSpeed: hit.speed, decayEnabled: hit.decayEnabled, knockbackX: kb, profile: physics })
    const opt = kbFn({ reactionSpeed: hit.speed, decayEnabled: hit.decayEnabled, knockbackX: kb, profile: physicsOptKb })
    knockback.push({
      kb, reactionClass: rc, reactionSpeed: hit.speed,
      defaultSpeed: def.speed, policy: def.policy, pushApplied: def.pushApplied,
      optInSpeed: opt.speed, optInPolicy: opt.policy,
    })
  }

  // --- hitstun：真实 .mob [hit recovery] 前 300 文件 + 缺省 500 ---
  const mobFiles = Object.values(mobData.files ?? {})
  const hitstun = []
  const recSamples = []
  for (const f of mobFiles.slice(0, 300)) {
    const hr = f.hitRecovery
    const rec = Array.isArray(hr) ? hr[0] : typeof hr === 'number' ? hr : undefined
    if (typeof rec === 'number' && Number.isFinite(rec)) recSamples.push(rec)
  }
  recSamples.push(500) // 缺省回退（ext:monster.hitRecovery.defaultHitRecovery=500）
  for (const rec of recSamples) {
    const hit = pp.computeHitReaction(physics, { reactionClass: 1, hitStopRaw, hitRecovery: rec, mode: 'pve' })
    const def = hitstunFn({ profile: physics, versionProfile, reactionClass: 1, baseDelayMs: hit.delayMs, hitRecovery: rec })
    const opt = hitstunFn({ profile: physicsOptHit, versionProfile, reactionClass: 1, baseDelayMs: hit.delayMs, hitRecovery: rec })
    hitstun.push({ hitRecovery: rec, reactionClass: 1, baseDelayMs: hit.delayMs, defaultDelayMs: def.delayMs, policy: def.policy, optInDelayMs: opt.delayMs, optInPolicy: opt.policy })
  }

  // --- 单点默认值（报告用） ---
  const hit1 = pp.computeHitReaction(physics, { reactionClass: 1, hitStopRaw, hitRecovery: 500, mode: 'pve' })
  const hit2 = pp.computeHitReaction(physics, { reactionClass: 2, hitStopRaw, hitRecovery: 500, mode: 'pve' })
  const kbDefaultSample = kbFn({ reactionSpeed: hit1.speed, decayEnabled, knockbackX: 30, profile: physics })
  const hsDefaultSample = hitstunFn({ profile: physics, versionProfile, reactionClass: 1, baseDelayMs: hit1.delayMs, hitRecovery: 500 })

  const out = {
    ok: true,
    root,
    demo: args.demoModel ? { model: args.demoModel, fixture: args.demoFixture } : null,
    physicsProfileId: config.physicsProfile.id,
    // t85：显式 opt-in 判定 —— 运行时 profile 上真实存在的策略字段（未设=null；不经过函数默认值）
    profilePolicies: {
      pushAsidePolicy: physics.lineA.pushAsidePolicy ?? null,
      hitRecoveryPolicy: physics.lineA.hitRecoveryPolicy ?? null,
      hitStopRaw,
    },
    defaults: {
      hitStopRaw,
      decayEnabled,
      pushAsidePolicy: kbDefaultSample.policy,
      pushAppliedDefault: kbDefaultSample.pushApplied,
      hitRecoveryPolicy: hsDefaultSample.policy,
      reaction1: { speed: hit1.speed, delayMs: hit1.delayMs, branch: hit1.branch },
      reaction2: { speed: hit2.speed, delayMs: hit2.delayMs, branch: hit2.branch },
    },
    counts: { atkTotal: atkFiles.length, kbPositive: kbPos, kbZero, kbNeg, hitstunPreSamples: recSamples.length },
    knockback,
    hitstun,
  }
  process.stdout.write(JSON.stringify(out))
}

main().catch((e) => { process.stdout.write(JSON.stringify({ ok: false, error: String(e && e.stack ? e.stack : e).slice(0, 2000) })); process.exit(0) })
