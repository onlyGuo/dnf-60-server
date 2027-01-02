#!/usr/bin/env node
// t76/t85 行为漂移 / 数值量级巡检门禁（只读、零依赖，Node >= 20；依赖 Node 24 原生 TS 类型剥离以导入真实模块）。
// 背景：t67 门禁只看「有没有告警/登记」，t48 把 moveSpeed 从旧 Web clamp(moveSpeed/260,0.85,2.1) px/tick 换成
// moveSpeed px/s 直消费（仅 provisional 告警）→ warnings=0/--strict exit 0 放行，玩家可见行为快 4.3 倍。
// 本脚本把「未实证值带告警却直接决定行为」变成可机械判定的 blocker（R9 行为漂移 / 量级巡检），
// 不依赖 warnings=0，也不以「已告警」豁免。
//
// t85（round-7 F4）增补：t80 两处大变更门禁 0 检出（attackSpeed ÷scale 550/1300→220/520；hitReaction 800→108/25560）
// 且 R10 hitstun 探针仍调旧公式 resolveMonsterHitstunMs。现增补 4 个模型（数据驱动 behavior-models.json）：
//   monster.moveSpeed / monster.attackSpeed / monster.hitReaction / monster.hitstun；
//   R9 子规则「回退必须显式 opt-in」：默认路径出现未实证公式替换（profile 未显式 opt-in）→ R9-opt-in-required blocker。
//
// 判定来源（数据驱动，见 behavior-models.json / policy §5.8）：
//  1) 动态探针：真实 PVF 数据（analysis/pvf/params/{mob,atk}.json）调真实实现（A12 profile），与「旧 Web 参考行为」比较；
//     当前输出与旧行为量级差 > threshold.driftRatio(1.5 倍) 的样本占比 ≥ driftMinFraction(10%) 且样本数 ≥ driftMinSamples → R9-behavior-drift blocker。
//  2) moveSpeed<=0 被模型抬起（当前>0）→ R9-zero-lift blocker。
//  3) 每 tick 步长 > 停步阈值 且 实现无截断（clampMonsterChaseStep）→ R9-step-exceeds-stop。
//  4) 速度 > 玩家 dash × threshold.maxSpeedVsPlayerDash → R9-speed-vs-player-dash。
//  5) 量级 sanity（HP/怪物伤害/attackDelay/reach/hitstun/技能倍率/冷却/MP）越界 → R10-sanity-out-of-range。
//  6) 已校准例外：profile 系数 status=verified 且 value 数值 → 视为已有实证（info，不报 drift）。
//  7) 显式 opt-in（profile 设置 model.optIn.values 之一）→ 允许替换、记 info；默认未 opt-in 即替换 → R9-opt-in-required blocker。
// 退出码：0=无 blocker；2=有 blocker 或 --strict 且有 warning；1=输入/运行错误。
//
// 用法：node web-client/scripts/audit/scan-behavior-drift.mjs [--root <repo>] [--out <file>] [--json] [--strict]
//       [--demo t48|t80-attack-speed|t80-pushaside|t80-hitstun] [--config <behavior-models.json>] [--quiet]
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..')

function parseArgs(argv) {
  const out = { root: REPO_ROOT, out: null, json: false, strict: false, demo: null, config: null, quiet: false, help: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--root') out.root = path.resolve(argv[++i])
    else if (a === '--out') out.out = path.resolve(argv[++i])
    else if (a === '--json') out.json = true
    else if (a === '--strict') out.strict = true
    else if (a === '--demo') out.demo = argv[++i]
    else if (a === '--config') out.config = path.resolve(argv[++i])
    else if (a === '--quiet') out.quiet = true
    else if (a === '--help' || a === '-h') out.help = true
  }
  return out
}
function readIfExists(p) { try { return fs.readFileSync(p, 'utf-8') } catch { return null } }
function readJson(p) { const s = readIfExists(p); return s ? JSON.parse(s) : null }
function impTs(p) { return import(pathToFileURL(p).href) }
function resolveRoot(root, rel) { return path.isAbsolute(rel) ? rel : path.resolve(root, rel) }
function clip(s, n = 180) { return String(s ?? '').length > n ? String(s).slice(0, n - 1) + '…' : String(s ?? '') }
function getPath(obj, dotted) { let cur = obj; for (const k of String(dotted).split('.')) { if (cur == null) return undefined; cur = cur[k] } return cur }

// 反例/回归夹具映射：与真实实现同接口。mainKind 在主进程覆盖（move-speed / attack-speed）；
// helperModel 由 helper 子进程覆盖（monster.hitReaction / monster.hitstun）。
const DEMOS = {
  t48: {
    label: 't48-move-speed-direct',
    fixture: 'web-client/scripts/audit/fixtures/t48-move-speed-legacy-direct.ts',
    mainKind: 'move-speed',
  },
  't80-attack-speed': {
    // t102：语义反转——旧 fixture 强制 default=divide（t102 后这是期望默认，不再是反例）；现强制 default=legacy 不缩放（未 opt-in）
    label: 't80-attack-speed-legacy-unscaled-default',
    fixture: 'web-client/scripts/audit/fixtures/t80-attack-speed-scale.ts',
    mainKind: 'attack-speed',
  },
  't80-pushaside': {
    label: 't80-pushaside-default-times36',
    fixture: 'web-client/scripts/audit/fixtures/t80-pushaside-default-times36.ts',
    helperModel: 'monster.hitReaction',
  },
  't80-hitstun': {
    label: 't80-hitstun-default-webformula',
    fixture: 'web-client/scripts/audit/fixtures/t80-hitstun-default-webformula.ts',
    helperModel: 'monster.hitstun',
  },
}

async function loadDemo(root, demoId) {
  const def = DEMOS[demoId]
  if (!def) throw new Error(`unknown demo: ${demoId}（支持 ${Object.keys(DEMOS).join(' / ')}）`)
  const fixtureRel = def.fixture
  const fixtureAbs = path.join(root, fixtureRel)
  if (!fs.existsSync(fixtureAbs)) throw new Error(`夹具缺失: ${fixtureAbs}`)
  const out = { id: demoId, label: def.label, fixtureRel, fixtureAbs, mainKind: def.mainKind ?? null, helperModel: def.helperModel ?? null, mod: null }
  if (def.mainKind) out.mod = await impTs(fixtureAbs)
  return out
}

function staticClampPresent(root, moduleRel, clampToken) {
  const src = readIfExists(path.join(root, moduleRel)) ?? ''
  // t76：去注释后判定（夹具注释会写「clampMonsterChaseStep 已移除」，不能被当作截断）
  const code = src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/[^\n]*/g, '$1')
  return code.includes(clampToken)
}

function statRange(values) {
  const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v))
  if (!nums.length) return null
  return { min: +Math.min(...nums).toFixed(3), max: +Math.max(...nums).toFixed(3), median: median(nums) }
}
function median(arr) {
  if (!arr.length) return null
  const s = [...arr].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return +(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2).toFixed(2)
}
function ratioRange(samples) {
  const rs = samples.map((s) => s.ratio).filter((x) => typeof x === 'number')
  if (!rs.length) return null
  return { min: +Math.min(...rs).toFixed(4), max: +Math.max(...rs).toFixed(4) }
}
function ratioOut(r, th) { return typeof r === 'number' && (r > th.driftRatio || r < 1 / th.driftRatio) }
let fallbackCache = null
function resolveFallbackNumber(root, config, key, dflt) {
  if (!key) return dflt
  if (!fallbackCache || fallbackCache.root !== root) {
    fallbackCache = { root, src: readIfExists(path.join(root, config.fallbacksModule)) ?? '' }
  }
  const re = new RegExp(`['"]${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"]\\s*:\\s*\\{\\s*(?:value:\\s*([0-9.]+)|min:\\s*([0-9.]+))`)
  const m = re.exec(fallbackCache.src)
  return m ? Number(m[1] ?? m[2]) : dflt
}

/** 旧 Web 参考行为（t76，保持原样） */
async function evaluateMoveSpeed(model, { root, profile, config, demoMod, currentRel }) {
  const blockers = []
  const warnings = []
  const infos = []
  const th = config.thresholds
  const mobParamsPath = path.join(root, config.data.mobParams)
  const mobData = readIfExists(mobParamsPath) ? readJson(mobParamsPath) : null
  if (!mobData || !mobData.files) {
    warnings.push({ rule: 'R9-data-unavailable', severity: 'warning', message: `真实数据不可用：${config.data.mobParams}（无法执行行为漂移探针）` })
    return { blockers, warnings, infos, samples: [], stats: { kind: 'move-speed' } }
  }
  const mobFiles = Object.values(mobData.files)
  // 真实样本：所有 .mob 的 moveSpeed（数组取首值；保留 <=0 样本用于 zero-lift）
  const samplesIn = []
  for (const f of mobFiles) {
    const mv = f[model.current.mobField]
    const raw = Array.isArray(mv) ? mv[0] : typeof mv === 'number' ? mv : undefined
    if (typeof raw === 'number' && Number.isFinite(raw)) samplesIn.push({ path: f.path ?? '?', raw })
  }
  const currentMod = demoMod ?? await impTs(path.join(root, model.current.module))
  const fn = currentMod[model.current.export]
  if (typeof fn !== 'function') throw new Error(`${model.current.module} 缺导出 ${model.current.export}`)
  // 旧 Web 参考行为参数（来自回退表登记值，读不到用 defaults）
  const { divisorKey, minKey, maxKey, defaults } = model.legacy
  const fbDiv = resolveFallbackNumber(root, config, divisorKey, defaults.divisor)
  const fbMin = resolveFallbackNumber(root, config, minKey, defaults.min)
  const fbMax = resolveFallbackNumber(root, config, maxKey, defaults.max)
  const tickHzRaw = getPath(profile, 'engine.tickHz')
  const tickHz = typeof tickHzRaw === 'number' && tickHzRaw > 0 ? tickHzRaw : defaults.tickHz
  const expectedMode = model.sanity?.expectedModeWhenUnverified ?? null
  const coefPath = model.unverifiedCoefKeys?.[0]
  const profileCoef = coefPath ? getProfileCoef(profile, coefPath) : undefined
  const calibrated = !!(profileCoef && profileCoef.status === 'verified' && typeof profileCoef.value === 'number')
  // t75 对齐（AR-01 / SA2-01）：真实管线 `.mob raw → resolveMobDefaults → resolveMonsterProgression`。
  // 仅直接调 resolveMonsterProgression 会漏掉 mobDefaults 把 moveSpeed=0 当缺失回退 300 → 0 速怪仍会动；
  // 因此当前实现模式走管线（demo 夹具不经过管线，用于复现 t48 旧形态）。
  let pipelineFn = null
  if (!demoMod && model.current.pipeline) {
    const pmod = await impTs(path.join(root, model.current.pipeline.module))
    pipelineFn = pmod[model.current.pipeline.export]
    if (typeof pipelineFn !== 'function') throw new Error(`${model.current.pipeline.module} 缺导出 ${model.current.pipeline.export}`)
  }
  const samples = []
  for (const s of samplesIn) {
    const fedRaw = pipelineFn ? pipelineFn({ [model.current.mobField]: s.raw }).values[model.current.mobField] : s.raw
    const out = fn(profile, { [model.current.mobField]: fedRaw })
    const cur = Number(out[model.current.outputField])
    const legacyPerTick = Math.max(fbMin, Math.min(fbMax, s.raw / fbDiv))
    const legacyPx = s.raw <= 0 ? 0 : legacyPerTick * tickHz
    const ratio = legacyPx > 0 && cur > 0 ? cur / legacyPx : null
    samples.push({
      path: s.path, raw: s.raw, pipelineValue: fedRaw, currentPxPerSec: cur,
      legacyPxPerSec: legacyPx, ratio: ratio != null ? +ratio.toFixed(4) : null,
      mode: out[model.current.modeField] ?? null,
      perTickPx: out[model.current.perTickField] ?? null,
      fallbackUsed: out.fallbackUsed ?? [], warnings: (out.warnings ?? []).length,
    })
  }
  const total = samples.length
  const zeroLift = samples.filter((s) => s.raw <= 0 && s.currentPxPerSec > 0)
  const drift = samples.filter((s) => s.raw > 0 && s.ratio != null && ratioOut(s.ratio, th))
  const driftFraction = total ? drift.length / total : 0
  const anyZeroLift = zeroLift.length > 0
  const dashFromProfile = getPath(profile, model.sanity.dashFromProfile) ?? 286
  const overDash = samples.filter((s) => s.currentPxPerSec > dashFromProfile * th.maxSpeedVsPlayerDash)
  const stopDx = resolveFallbackNumber(root, config, model.sanity.stopDxKey, 12)
  const stepOver = tickHz > 0 ? samples.filter((s) => s.currentPxPerSec / tickHz > stopDx * th.maxStepPerTickVsStopDx) : []
  const clampPresent = staticClampPresent(root, currentRel ?? model.current.module, model.sanity.clampToken)

  if (!calibrated) {
    if (drift.length >= th.driftMinSamples && driftFraction >= th.driftMinFraction) {
      blockers.push({
        rule: 'R9-behavior-drift', severity: 'blocker',
        message: `行为漂移：${model.title}——当前实现与旧 Web 参考行为量级相差 > ${th.driftRatio}×（${drift.length}/${total} 样本，占 ${(driftFraction * 100).toFixed(1)}%）；即使有告警/登记也不能放行，必须回退旧行为或提供校准证据（before/after 数值+来源）`,
        model: model.id, evidence: {
          driftSamples: drift.length, total, driftFraction: +driftFraction.toFixed(4),
          examples: drift.slice(0, 5).map((s) => ({ raw: s.raw, currentPxPerSec: +s.currentPxPerSec.toFixed(2), legacyPxPerSec: +s.legacyPxPerSec.toFixed(2), ratio: s.ratio, mode: s.mode })),
          legacyRef: `clamp(raw/${fbDiv}, ${fbMin}, ${fbMax}) px/tick × ${tickHz}Hz（旧 Web 参考行为；非 PC 实证）`,
        },
      })
    }
    if (anyZeroLift) {
      blockers.push({
        rule: 'R9-zero-lift', severity: 'blocker',
        message: `moveSpeed<=0 的怪被抬起为会动：${zeroLift.length} 个样本最终速度 > 0（旧行为/语义：<=0 应静止；${pipelineFn ? '真实管线经 resolveMobDefaults 后 0 被当作缺失回退，t73 的 0→0 分支不可达＝t75/SA2-01 真实缺陷（不豁免）' : '当前实现直接对 0 返回 >0'}）`,
        model: model.id, evidence: { samples: zeroLift.slice(0, 5).map((s) => ({ raw: s.raw, currentPxPerSec: +s.currentPxPerSec.toFixed(2), mode: s.mode })) },
      })
    }
    if (stepOver.length > 0 && !clampPresent) {
      warnings.push({
        rule: 'R9-step-exceeds-stop', severity: 'warning',
        message: `每 tick 步长 > 停步阈值（${stopDx}px）且实现未发现 ${model.sanity.clampToken} 截断：${stepOver.length} 个样本存在越界/抖动风险`,
        model: model.id, evidence: { maxStepPerTickPx: +Math.max(...stepOver.map((s) => s.currentPxPerSec / tickHz)).toFixed(2) },
      })
    }
    if (overDash.length > 0) {
      warnings.push({
        rule: 'R9-speed-vs-player-dash', severity: 'warning',
        message: `怪物速度超过玩家 dash（${dashFromProfile} px/s）× ${th.maxSpeedVsPlayerDash}：${overDash.length} 个样本（最大 ${Math.max(...overDash.map((s) => s.currentPxPerSec)).toFixed(1)} px/s）`,
        model: model.id,
      })
    }
    if (expectedMode && samples.some((s) => s.raw > 0 && s.mode !== expectedMode && s.mode !== 'non-positive-zero')) {
      const modes = Array.from(new Set(samples.filter((s) => s.raw > 0).map((s) => s.mode)))
      infos.push({
        rule: 'INFO-move-speed-mode', severity: 'info',
        message: `moveSpeed 模型模式=${modes.join(',')}（期望默认 ${expectedMode}；非默认模式须有 verified 校准来源）`,
        model: model.id, evidence: { coefStatus: profileCoef?.status ?? null, coefValue: profileCoef?.value ?? null },
      })
    }
  } else {
    infos.push({ rule: 'INFO-calibrated-profile-coef', severity: 'info', message: `${model.id}：profile 系数 ${coefPath} status=verified value=${profileCoef.value} → 视为已校准（不报 drift）`, model: model.id })
  }
  // 样本统计
  const curValues = samples.filter((s) => s.raw > 0).map((s) => s.currentPxPerSec)
  const legacyValues = samples.filter((s) => s.raw > 0).map((s) => s.legacyPxPerSec)
  const stats = {
    kind: 'move-speed',
    total, driftSamples: drift.length, driftFraction: +driftFraction.toFixed(4),
    zeroLiftSamples: zeroLift.length, overDashSamples: overDash.length, stepOverStopSamples: stepOver.length,
    pipelineApplied: !!pipelineFn,
    clampPresent, tickHz, legacyParams: { divisor: fbDiv, min: fbMin, max: fbMax }, coefStatus: profileCoef?.status ?? null,
    currentPxPerSec: { min: +Math.min(...curValues).toFixed(2), max: +Math.max(...curValues).toFixed(2), median: median(curValues) },
    legacyPxPerSec: { min: +Math.min(...legacyValues).toFixed(2), max: +Math.max(...legacyValues).toFixed(2), median: median(legacyValues) },
    dashPxPerSec: dashFromProfile,
    walkPxPerSec: getPath(profile, model.sanity.walkFromProfile) ?? 143,
    stopDxPx: stopDx,
    stopDyPx: resolveFallbackNumber(root, config, model.sanity.stopDyKey, 6),
    maxStepPerTickPx: +(Math.max(...curValues) / tickHz).toFixed(3),
    ratioRange: ratioRange(samples),
  }
  return { blockers, warnings, infos, samples, stats }
}

/**
 * t85：攻击动作时长/冷却模型；t102（t95 §2.2/§3.5）起参考基准 = divide（动作时长/windup ÷ attackSpeedScale；PVF 注释语义依据，
 * EXE 消费点未定位）；`legacy`（旧 Web 不缩放基线）保留为显式 opt-in，模型 `reference.mode` 可切回 'legacy' 兼容旧模型。
 */
async function evaluateAttackSpeed(model, { root, profile, config, demoMod }) {
  const blockers = []
  const warnings = []
  const infos = []
  const th = config.thresholds
  const samples = []
  const mobData = readIfExists(path.join(root, config.data.mobParams)) ? readJson(path.join(root, config.data.mobParams)) : null
  if (!mobData || !mobData.files) {
    warnings.push({ rule: 'R9-data-unavailable', severity: 'warning', message: `真实数据不可用：${config.data.mobParams}（无法执行 ${model.id} 探针）` })
    return { blockers, warnings, infos, samples, stats: { kind: 'attack-speed' } }
  }
  const mobFiles = Object.values(mobData.files)
  const currentMod = demoMod ?? await impTs(path.join(root, model.current.module))
  const fn = currentMod[model.current.export]
  if (typeof fn !== 'function') throw new Error(`${model.current.module} 缺导出 ${model.current.export}`)
  const legacyWindup = resolveFallbackNumber(root, config, model.legacy.windupKey, 220)
  const legacyTotal = resolveFallbackNumber(root, config, model.legacy.totalKey, 520)
  const jMin = resolveFallbackNumber(root, config, model.legacy.jitterMinKey, 0.75)
  const jRange = resolveFallbackNumber(root, config, model.legacy.jitterRangeKey, 0.35)
  const jitDraw = Number.isFinite(model.legacy.jitDraw) ? model.legacy.jitDraw : 0.5
  const defaultAttackDelayMs = model.legacy.defaultAttackDelayMs ?? 1500
  const referenceMode = model.reference?.mode === 'legacy' ? 'legacy' : 'divide'
  const pbRaw = getPath(profile, 'monster.attackSpeed.permilleBase')
  const permilleBase =
    typeof pbRaw === 'number' && Number.isFinite(pbRaw) && pbRaw > 0
      ? pbRaw
      : pbRaw && typeof pbRaw === 'object' && typeof pbRaw.value === 'number' && pbRaw.value > 0
        ? pbRaw.value
        : 1000
  const profilePolicyRaw = getPath(profile, model.current.policyPath)
  const optInValues = Array.isArray(model.optIn?.values) ? model.optIn.values : []
  const explicitOptIn = optInValues.includes(profilePolicyRaw)
  const rng = () => jitDraw
  const seeIn = []
  for (const f of mobFiles) {
    const asv = f.attackSpeed
    const raw = Array.isArray(asv) ? asv[0] : typeof asv === 'number' ? asv : undefined
    if (typeof raw !== 'number' || !Number.isFinite(raw)) continue
    const adv = f.attackDelay
    const adRaw = Array.isArray(adv) ? adv[0] : typeof adv === 'number' ? adv : undefined
    seeIn.push({ path: f.path ?? '?', raw, attackDelayMs: typeof adRaw === 'number' && adRaw > 0 ? adRaw : defaultAttackDelayMs })
  }
  let invalidSamples = 0
  for (const s of seeIn) {
    const mob = {
      attackSpeed: s.raw, attackDelayMs: s.attackDelayMs, thinkTermMs: 500, destinationChangeTermMs: 500, moveSpeed: 300, isRanged: false,
    }
    const stayState = { state: 'stay', stateMs: 0, hitstunMs: 0, aiCooldownMs: 0, x: 0, y: 0, z: 0, facingLeft: false }
    const attackState = { state: 'attack', stateMs: 1000000, hitstunMs: 0, aiCooldownMs: 0, x: 0, y: 0, z: 0, facingLeft: false, attackDidHit: true }
    const target = { x: 0, y: 0, z: 0 }
    const a = fn({ profile, mob, state: stayState, target, dtMs: 16, rng })
    const b = fn({ profile, mob, state: attackState, target, dtMs: 16, rng })
    const windup = a?.attack?.windupMs
    const total = a?.attack?.totalMs
    const cooldown = b?.nextAiCooldownMs
    const policy = a?.attackSpeedScalePolicy ?? b?.attackSpeedScalePolicy ?? null
    const attackDelayUsed = a?.attackDelayMs ?? b?.attackDelayMs ?? s.attackDelayMs
    const legacyCooldown = attackDelayUsed * (jMin + jitDraw * jRange)
    const scale = s.raw > 0 && Number.isFinite(s.raw) && permilleBase > 0 ? s.raw / permilleBase : 1
    // 参考基准（t102 默认 divide）：动作时长/windup ÷ scale；无 [cooltime] 的旧式怪冷却 = attackDelay ÷ scale、不乘 jitter。
    // legacy 模式（兼容旧模型）：参考=旧 Web 不缩放基线（220/520、attackDelay×jitter）。
    const refWindup = referenceMode === 'divide' ? Math.max(1, Math.round(legacyWindup / scale)) : legacyWindup
    const refTotal = referenceMode === 'divide' ? Math.max(1, Math.round(legacyTotal / scale)) : legacyTotal
    const refCooldown = referenceMode === 'divide' ? attackDelayUsed / scale : legacyCooldown
    const rWindup = refWindup > 0 && typeof windup === 'number' ? windup / refWindup : null
    const rTotal = refTotal > 0 && typeof total === 'number' ? total / refTotal : null
    const rCooldown = refCooldown > 0 && typeof cooldown === 'number' ? cooldown / refCooldown : null
    const valid = typeof windup === 'number' && typeof total === 'number' && typeof cooldown === 'number'
    if (!valid) invalidSamples++
    const ratio = rTotal
    const drift = valid && [rWindup, rTotal, rCooldown].some((r) => ratioOut(r, th))
    samples.push({
      path: s.path, raw: s.raw, attackDelayMs: attackDelayUsed,
      currentWindupMs: windup ?? null, currentTotalMs: total ?? null, currentCooldownMs: cooldown ?? null,
      legacyWindupMs: legacyWindup, legacyTotalMs: legacyTotal, legacyCooldownMs: +legacyCooldown.toFixed(2),
      referenceMode, referenceScale: +scale.toFixed(6), referenceWindupMs: refWindup, referenceTotalMs: refTotal, referenceCooldownMs: +refCooldown.toFixed(2),
      ratio: ratio != null ? +ratio.toFixed(4) : null,
      ratios: { windup: rWindup != null ? +rWindup.toFixed(4) : null, total: rTotal != null ? +rTotal.toFixed(4) : null, cooldown: rCooldown != null ? +rCooldown.toFixed(4) : null },
      policy, drift, valid,
      warningCount: (a?.warnings?.length ?? 0) + (b?.warnings?.length ?? 0),
      fallbackUsed: Array.from(new Set([...(a?.fallbackUsed ?? []), ...(b?.fallbackUsed ?? [])])),
    })
  }
  if (invalidSamples > 0) {
    warnings.push({ rule: 'R9-probe-invalid-samples', severity: 'warning', message: `${model.id} 探针有 ${invalidSamples} 个样本未产生攻击/冷却输出（decideMonsterAction 未返回 attack/total/cooldown）；结果不完整`, model: model.id })
  }
  const total = samples.length
  const drift = samples.filter((s) => s.drift)
  const driftFraction = total ? drift.length / total : 0
  const policiesSeen = Array.from(new Set(samples.map((s) => s.policy).filter((p) => p != null)))
  const defaultPolicyReplacements = samples.filter((s) => s.policy != null && s.policy !== model.current.expectedDefaultPolicy)
  if (explicitOptIn) {
    infos.push({ rule: 'INFO-explicit-opt-in', severity: 'info', message: `${model.id}：profile ${model.optIn?.profilePath} = ${profilePolicyRaw}（显式 opt-in）→ 允许未实证替换；默认路径策略由 opt-in 决定`, model: model.id })
  } else {
    if (defaultPolicyReplacements.length > 0) {
      blockers.push({
        rule: 'R9-opt-in-required', severity: 'blocker',
        message: `默认路径出现未实证公式替换：${model.id} 的默认策略=${policiesSeen.join(',')}（期望 ${model.current.expectedDefaultPolicy}；未实证 ${model.optIn?.label ?? 'opt-in'} 必须仅在 profile ${model.optIn?.profilePath} 显式 opt-in；当前 profile 未显式设为 ${optInValues.join('/')}）——${defaultPolicyReplacements.length}/${total} 个样本落在此形态；不得用告警/登记放行`,
        model: model.id, evidence: { expectedDefaultPolicy: model.current.expectedDefaultPolicy, policiesSeen, explicitOptIn, replacementSamples: defaultPolicyReplacements.length },
      })
    }
    if (drift.length >= th.driftMinSamples && driftFraction >= th.driftMinFraction) {
      blockers.push({
        rule: 'R9-behavior-drift', severity: 'blocker',
        message: `行为漂移：${model.title}——当前实现与参考基准（${referenceMode === 'divide' ? 't102 divide：÷attackSpeedScale；PVF 语义依据、EXE 消费点待证' : '旧 Web 不缩放'}）量级相差 > ${th.driftRatio}×（${drift.length}/${total} 样本，占 ${(driftFraction * 100).toFixed(1)}%）；即使有告警/登记也不能放行`,
        model: model.id, evidence: {
          driftSamples: drift.length, total, driftFraction: +driftFraction.toFixed(4),
          examples: drift.slice(0, 5).map((s) => ({ raw: s.raw, currentTotalMs: s.currentTotalMs, legacyTotalMs: s.legacyTotalMs, ratio: s.ratio, policy: s.policy })),
          legacyRef:
            referenceMode === 'divide'
              ? `windup/total=round(${legacyWindup}/${legacyTotal} ÷ scale)；cooldown=attackDelayMs ÷ scale（不乘 jitter）`
              : `windup/total=${legacyWindup}/${legacyTotal}ms 不缩放；cooldown=attackDelayMs×(${jMin}+${jitDraw}×${jRange}) 不缩放`,
        },
      })
    }
  }
  const stats = {
    kind: 'attack-speed',
    total, driftSamples: drift.length, driftFraction: +driftFraction.toFixed(4),
    invalidSamples,
    explicitOptIn, profilePolicy: profilePolicyRaw ?? null, expectedDefaultPolicy: model.current.expectedDefaultPolicy,
    policiesSeen, defaultPolicyReplacementSamples: defaultPolicyReplacements.length,
    referenceMode,
    legacy: { windupMs: legacyWindup, totalMs: legacyTotal, jitterMin: jMin, jitterRange: jRange, jitDraw, defaultAttackDelayMs },
    reference: { mode: referenceMode, permilleBase, divideFormula: 'round(base / (attackSpeed/permilleBase))；cooldown=attackDelay / scale（不乘 jitter）' },
    currentWindupMs: statRange(samples.map((s) => s.currentWindupMs)),
    currentTotalMs: statRange(samples.map((s) => s.currentTotalMs)),
    currentCooldownMs: statRange(samples.map((s) => s.currentCooldownMs)),
    legacyCooldownMs: statRange(samples.map((s) => s.legacyCooldownMs)),
    ratioRange: ratioRange(samples),
    ratioRanges: {
      windup: statRange(samples.map((s) => s.ratios.windup)),
      total: statRange(samples.map((s) => s.ratios.total)),
      cooldown: statRange(samples.map((s) => s.ratios.cooldown)),
    },
  }
  return { blockers, warnings, infos, samples, stats }
}

/** t85：受击初速模型（旧参考=reaction 800/400；current=resolveT80MonsterKnockbackSpeed 默认 reaction，opt-in 才 ×3.6）。 */
function evaluateHitReaction(model, { helper, thresholds }) {
  const blockers = []
  const warnings = []
  const infos = []
  const th = { driftRatio: 1.5, driftMinSamples: 5, driftMinFraction: 0.1, ...(thresholds ?? {}) }
  if (!helper || !helper.ok) {
    blockers.push({ rule: 'R9-probe-unavailable', severity: 'blocker', message: `${model.id}：运行时 helper 不可用（${clip(helper?.error ?? 'unknown')}）→ hitReaction/hitstun 无法走当前默认路径探测（不得静默通过）`, model: model.id })
    return { blockers, warnings, infos, samples: [], stats: { kind: 'hit-reaction', total: 0, helperOk: false } }
  }
  const rows = Array.isArray(helper.knockback) ? helper.knockback : []
  const profilePolicyRaw = helper.profilePolicies?.pushAsidePolicy ?? null
  const optInValues = Array.isArray(model.optIn?.values) ? model.optIn.values : []
  const explicitOptIn = optInValues.includes(profilePolicyRaw)
  const samples = []
  for (const r of rows) {
    const legacySpeed = r.reactionSpeed
    const ratio = legacySpeed > 0 && r.defaultSpeed > 0 ? r.defaultSpeed / legacySpeed : null
    const optInRatio = legacySpeed > 0 && r.optInSpeed > 0 ? r.optInSpeed / legacySpeed : null
    samples.push({
      kb: r.kb, reactionClass: r.reactionClass,
      legacySpeed, defaultSpeed: r.defaultSpeed, ratio: ratio != null ? +ratio.toFixed(4) : null,
      policy: r.policy, pushApplied: r.pushApplied, drift: ratioOut(ratio, th),
      optInSpeed: r.optInSpeed, optInPolicy: r.optInPolicy, optInRatio: optInRatio != null ? +optInRatio.toFixed(4) : null,
    })
  }
  const total = samples.length
  const drift = samples.filter((s) => s.drift)
  const driftFraction = total ? drift.length / total : 0
  const optInDrift = samples.filter((s) => ratioOut(s.optInRatio, th))
  const optInDriftFraction = total ? optInDrift.length / total : 0
  const pushAppliedSamples = samples.filter((s) => s.pushApplied === true)
  const policiesSeen = Array.from(new Set(samples.map((s) => s.policy).filter((p) => p != null)))
  const defaultPolicyReplacements = samples.filter((s) => s.policy !== model.current.expectedDefaultPolicy || s.pushApplied === true)
  if (explicitOptIn) {
    infos.push({ rule: 'INFO-explicit-opt-in', severity: 'info', message: `${model.id}：profile ${model.optIn?.profilePath} = ${profilePolicyRaw}（显式 opt-in）→ 允许旧近似 ×${model.legacy.speedPerUnitDefault}；默认路径不再是 reaction`, model: model.id })
  } else {
    if (defaultPolicyReplacements.length > 0) {
      blockers.push({
        rule: 'R9-opt-in-required', severity: 'blocker',
        message: `默认路径出现未实证覆盖：${model.id} 默认路径 policy=${policiesSeen.join(',')}、pushApplied=${pushAppliedSamples.length}/${total}（期望 ${model.current.expectedDefaultPolicy}；.atk [push aside]×${model.legacy.speedPerUnitDefault} 是未实证旧 Go 近似，必须仅在 profile ${model.optIn?.profilePath} 显式 opt-in —— 当前未设为 ${optInValues.join('/')}）——即使有告警/登记也不是合法默认`,
        model: model.id, evidence: { expectedDefaultPolicy: model.current.expectedDefaultPolicy, policiesSeen, pushAppliedSamples: pushAppliedSamples.length, replacementSamples: defaultPolicyReplacements.length, explicitOptIn },
      })
    }
    if (drift.length >= th.driftMinSamples && driftFraction >= th.driftMinFraction) {
      blockers.push({
        rule: 'R9-behavior-drift', severity: 'blocker',
        message: `行为漂移：${model.title}——当前默认初速与旧 Web 参考（reaction 800/400）量级相差 > ${th.driftRatio}×（${drift.length}/${total} 样本，占 ${(driftFraction * 100).toFixed(1)}%）；即使有告警/登记也不能放行`,
        model: model.id, evidence: {
          driftSamples: drift.length, total, driftFraction: +driftFraction.toFixed(4),
          examples: drift.slice(0, 5).map((s) => ({ kb: s.kb, reactionClass: s.reactionClass, reactionSpeed: s.legacySpeed, defaultSpeed: s.defaultSpeed, ratio: s.ratio, policy: s.policy, pushApplied: s.pushApplied })),
          legacyRef: `reaction 1 (damage)=${model.legacy.reactionSpeeds['1']} px/s / reaction 2 (down)=${model.legacy.reactionSpeeds['2']} px/s（已实证 sub_5062F0）`,
        },
      })
    }
  }
  const stats = {
    kind: 'hit-reaction',
    total, driftSamples: drift.length, driftFraction: +driftFraction.toFixed(4),
    helperOk: true,
    explicitOptIn, profilePolicy: profilePolicyRaw ?? null, expectedDefaultPolicy: model.current.expectedDefaultPolicy,
    policiesSeen, pushAppliedSamples: pushAppliedSamples.length, defaultPolicyReplacementSamples: defaultPolicyReplacements.length,
    reactionSpeeds: model.legacy.reactionSpeeds,
    legacySpeed: statRange(samples.map((s) => s.legacySpeed)),
    currentSpeed: statRange(samples.map((s) => s.defaultSpeed)),
    optInSpeed: statRange(samples.map((s) => s.optInSpeed)),
    ratioRange: ratioRange(samples),
    optInDriftSamples: optInDrift.length, optInDriftFraction: +optInDriftFraction.toFixed(4),
    counts: helper.counts ?? null,
  }
  return { blockers, warnings, infos, samples, stats }
}

// t85：hitstun 模型（旧参考=pc-evidence 199ms；current=computeHitReaction + resolveT80MonsterHitstun 默认 pc-evidence；
// opt-in=profile.lineA.hitRecoveryPolicy='web-formula' 才走旧公式 220..560）。
function evaluateHitstun(model, { helper, thresholds }) {
  const blockers = []
  const warnings = []
  const infos = []
  const th = { driftRatio: 1.5, driftMinSamples: 5, driftMinFraction: 0.1, ...(thresholds ?? {}) }
  if (!helper || !helper.ok) {
    blockers.push({ rule: 'R9-probe-unavailable', severity: 'blocker', message: `${model.id}：运行时 helper 不可用（${clip(helper?.error ?? 'unknown')}）→ hitstun 当前默认路径无法探测（不得静默通过）`, model: model.id })
    return { blockers, warnings, infos, samples: [], stats: { kind: 'hitstun', total: 0, helperOk: false } }
  }
  const rows = Array.isArray(helper.hitstun) ? helper.hitstun : []
  const profilePolicyRaw = helper.profilePolicies?.hitRecoveryPolicy ?? null
  const optInValues = Array.isArray(model.optIn?.values) ? model.optIn.values : []
  const explicitOptIn = optInValues.includes(profilePolicyRaw)
  const legacy = model.legacy.pcEvidenceDelayMs ?? 199
  const samples = []
  for (const r of rows) {
    const ratio = legacy > 0 && r.defaultDelayMs > 0 ? r.defaultDelayMs / legacy : null
    const optInRatio = legacy > 0 && r.optInDelayMs > 0 ? r.optInDelayMs / legacy : null
    samples.push({
      hitRecovery: r.hitRecovery, reactionClass: r.reactionClass,
      legacyDelayMs: legacy, baseDelayMs: r.baseDelayMs, defaultDelayMs: r.defaultDelayMs,
      policy: r.policy, ratio: ratio != null ? +ratio.toFixed(4) : null, drift: ratioOut(ratio, th),
      optInDelayMs: r.optInDelayMs, optInPolicy: r.optInPolicy, optInRatio: optInRatio != null ? +optInRatio.toFixed(4) : null,
    })
  }
  const total = samples.length
  const drift = samples.filter((s) => s.drift)
  const driftFraction = total ? drift.length / total : 0
  const optInDrift = samples.filter((s) => ratioOut(s.optInRatio, th))
  const policiesSeen = Array.from(new Set(samples.map((s) => s.policy).filter((p) => p != null)))
  const defaultPolicyReplacements = samples.filter((s) => s.policy !== model.current.expectedDefaultPolicy)
  if (explicitOptIn) {
    infos.push({ rule: 'INFO-explicit-opt-in', severity: 'info', message: `${model.id}：profile ${model.optIn?.profilePath} = ${profilePolicyRaw}（显式 opt-in）→ 允许旧 Web 公式 clamp(520−0.22×rec,220,560)；默认路径不再是 pc-evidence`, model: model.id })
  } else {
    if (defaultPolicyReplacements.length > 0) {
      blockers.push({
        rule: 'R9-opt-in-required', severity: 'blocker',
        message: `默认路径出现未实证替换：${model.id} 默认硬直策略=${policiesSeen.join(',')}（期望 ${model.current.expectedDefaultPolicy}；旧 web 公式必须仅在 profile ${model.optIn?.profilePath} 显式 opt-in —— 当前未设为 ${optInValues.join('/')}）——${defaultPolicyReplacements.length}/${total} 个样本落在此形态`,
        model: model.id, evidence: { expectedDefaultPolicy: model.current.expectedDefaultPolicy, policiesSeen, replacementSamples: defaultPolicyReplacements.length, explicitOptIn },
      })
    }
    if (drift.length >= th.driftMinSamples && driftFraction >= th.driftMinFraction) {
      blockers.push({
        rule: 'R9-behavior-drift', severity: 'blocker',
        message: `行为漂移：${model.title}——当前默认硬直与 pc-evidence ${legacy}ms 量级相差 > ${th.driftRatio}×（${drift.length}/${total} 样本，占 ${(driftFraction * 100).toFixed(1)}%）`,
        model: model.id, evidence: {
          driftSamples: drift.length, total, driftFraction: +driftFraction.toFixed(4),
          examples: drift.slice(0, 5).map((s) => ({ hitRecovery: s.hitRecovery, defaultDelayMs: s.defaultDelayMs, legacyDelayMs: s.legacyDelayMs, ratio: s.ratio, policy: s.policy })),
          legacyRef: `pc-evidence: trunc(hitStopRaw×0.01×333)=199ms（hitStopRaw=60）；hitRecovery 不参与 class 1/2`,
        },
      })
    }
  }
  const stats = {
    kind: 'hitstun',
    total, driftSamples: drift.length, driftFraction: +driftFraction.toFixed(4),
    helperOk: true,
    explicitOptIn, profilePolicy: profilePolicyRaw ?? null,
    expectedDefaultPolicy: model.current.expectedDefaultPolicy,
    policiesSeen, defaultPolicyReplacementSamples: defaultPolicyReplacements.length,
    legacyDelayMs: legacy,
    currentDelayMs: statRange(samples.map((s) => s.defaultDelayMs)),
    optInDelayMs: statRange(samples.map((s) => s.optInDelayMs)),
    ratioRange: ratioRange(samples),
    optInDriftSamples: optInDrift.length, optInDriftFraction: +optInDrift.length / (total || 1),
    counts: helper.counts ?? null,
  }
  return { blockers, warnings, infos, samples, stats }
}

async function evaluateModel(model, ctx) {
  if (model.kind === 'move-speed') {
    return evaluateMoveSpeed(model, { root: ctx.root, profile: ctx.profile, config: ctx.config, demoMod: ctx.demoMod, currentRel: ctx.currentRel })
  }
  if (model.kind === 'attack-speed') {
    return evaluateAttackSpeed(model, { root: ctx.root, profile: ctx.profile, config: ctx.config, demoMod: ctx.demoMod })
  }
  if (model.kind === 'hit-reaction') {
    return evaluateHitReaction(model, { helper: ctx.helper, thresholds: ctx.config.thresholds })
  }
  if (model.kind === 'hitstun') {
    return evaluateHitstun(model, { helper: ctx.helper, thresholds: ctx.config.thresholds })
  }
  throw new Error(`未知模型 kind: ${model.kind}（${model.id}）`)
}

function getProfileCoef(profile, key) {
  // monster.moveSpeed.toPxPerSec → profile.monster.moveSpeed.toPxPerSec
  return getPath(profile, key)
}

async function runSanity({ root, profile, config, monsterAi, combat, helper }) {
  const warnings = []
  const infos = []
  const blockers = []
  const probes = config.probes
  const result = {}
  const mobData = readIfExists(path.join(root, config.data.mobParams)) ? readJson(path.join(root, config.data.mobParams)) : null
  const sklData = readIfExists(path.join(root, config.data.sklParams)) ? readJson(path.join(root, config.data.sklParams)) : null
  const mobFiles = mobData?.files ? Object.values(mobData.files) : []
  const sklFiles = sklData?.files ? Object.values(sklData.files) : []
  const addRange = (id, label, values, min, max, rule) => {
    const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v))
    if (!nums.length) { infos.push({ rule: 'INFO-sanity-no-data', message: `量级巡检 ${id}（${label}）：无可用样本` }); return null }
    const mn = Math.min(...nums), mx = Math.max(...nums)
    const out = nums.filter((v) => v < min || v > max).length
    const st = { id, label, samples: nums.length, min: +mn.toFixed(3), max: +mx.toFixed(3), range: [min, max], outOfRange: out }
    result[id] = st
    if (out > 0) warnings.push({ rule: rule ?? 'R10-sanity-out-of-range', severity: 'warning', message: `量级 sanity 越界：${id}（${label}）有 ${out}/${nums.length} 个样本超出 [${min}, ${max}]（min=${mn}, max=${mx}）`, probe: id })
    return st
  }
  // HP：真实 .mob 的 level/hpMaxMultiplier/width 等（取样本：全部移动怪抽样 200 个）
  {
    const vals = []
    const hpMobs = mobFiles.filter((f) => Array.isArray(f.level) && f.level.length).slice(0, 200)
    for (const f of hpMobs) {
      const lv = Array.isArray(f.level) ? f.level[0] : f.level
      const mult = Array.isArray(f.abilityCategory) ? (f.abilityCategory.find((a) => /HP MAX/i.test(a.stat))?.multiplier ?? 100) : 100
      for (const role of probes.hp.roles) {
        const r = monsterAi.computeMonsterMaxHp(profile, lv, probes.hp.difficulties[0], role, probes.hp.levels[1], { hpMaxMultiplier: mult }, {})
        vals.push(r.maxHp)
      }
    }
    addRange('monsterMaxHp', '真实 .mob 抽样 200×roles；A12 profile', vals, 1, probes.hp.maxHp)
  }
  // 怪物伤害
  {
    const vals = []
    for (const lv of probes.monsterDamage.levels) for (const d of probes.monsterDamage.difficulties) {
      vals.push(monsterAi.computeMonsterAttackDamage(profile, lv, d).damage)
    }
    addRange('monsterAttackDamage', 'level=1..60 × difficulty=0/4', vals, 1, probes.monsterDamage.maxDamage)
  }
  // attackDelay：真实 .mob attackDelay + 回退缺省
  {
    const vals = []
    for (const f of mobFiles) {
      const ad = f.attackDelay
      if (Array.isArray(ad)) vals.push(ad[0])
      else if (typeof ad === 'number') vals.push(ad)
    }
    vals.push(monsterAi.resolveMonsterProgression(profile, { moveSpeed: 300 }).attackDelayMs)
    addRange('attackDelayMs', '真实 .mob attackDelay + 缺省回退', vals, probes.attackDelay.minMs, probes.attackDelay.maxMs)
  }
  // reach：melee/ranged
  {
    const vals = [monsterAi.resolveMonsterReach(profile, { isRanged: false }, {}).reachPx, monsterAi.resolveMonsterReach(profile, { isRanged: true }, {}).reachPx]
    addRange('monsterReachPx', 'melee/ranged 回退 72/180', vals, probes.reach.minPx, probes.reach.maxPx)
  }
  // hitstun：t85 起走「当前默认路径」computeHitReaction(class 1) + resolveT80MonsterHitstun（pc-evidence 199ms）；
  // 旧公式 resolveMonsterHitstunMs 仅作对照（info 级，不参与 R10 判定）。
  {
    const vals = []
    if (helper && helper.ok && Array.isArray(helper.hitstun) && helper.hitstun.length) {
      for (const row of helper.hitstun) if (typeof row.defaultDelayMs === 'number' && Number.isFinite(row.defaultDelayMs)) vals.push(row.defaultDelayMs)
      const st = addRange('monsterHitstunMs', '当前默认路径：computeHitReaction(class 1) + resolveT80MonsterHitstun（pc-evidence 199ms）；真实 .mob hitRecovery 抽样 300 + 缺省', vals, probes.hitstun.minMs, probes.hitstun.maxMs)
      if (st) { st.policy = helper.defaults?.hitRecoveryPolicy ?? null; st.path = 'current-default'; st.hitStopRaw = helper.defaults?.hitStopRaw ?? null }
    } else {
      infos.push({ rule: 'INFO-hitstun-probe-unavailable', message: 'hitstun 当前默认路径探针不可用（helper 未返回 hitstun 样本）' })
    }
    // 旧 Web 公式对照（历史参考；不作为当前行为判定）
    const legacyVals = []
    for (const f of mobFiles.slice(0, 300)) {
      const hr = f.hitRecovery
      const v = Array.isArray(hr) ? hr[0] : typeof hr === 'number' ? hr : undefined
      if (typeof v === 'number') legacyVals.push(monsterAi.resolveMonsterHitstunMs(profile, v))
    }
    legacyVals.push(monsterAi.resolveMonsterHitstunMs(profile, undefined))
    if (legacyVals.length) {
      const mn = Math.min(...legacyVals), mx = Math.max(...legacyVals)
      result.monsterHitstunLegacyWebFormulaMs = { id: 'monsterHitstunLegacyWebFormulaMs', label: '对照（旧 Web 公式 clamp(520−0.22×rec,220,560)，t80/SA2-05 已取代；非当前默认）', samples: legacyVals.length, min: +mn.toFixed(3), max: +mx.toFixed(3), range: [probes.hitstun.minMs, probes.hitstun.maxMs], outOfRange: legacyVals.filter((v) => v < probes.hitstun.minMs || v > probes.hitstun.maxMs).length, path: 'legacy-web-formula' }
    }
  }
  // 技能倍率：真实 .skl levelInfo 行抽样
  {
    const vals = []
    let rows = 0
    for (const f of sklFiles) {
      const li = f.levelInfo
      if (!Array.isArray(li)) continue
      for (const row of li.slice(0, 20)) {
        if (!Array.isArray(row)) continue
        rows++
        const r = combat.resolveSkillMultiplierFromLevelInfo(row)
        if (typeof r.multiplier === 'number') vals.push(r.multiplier)
      }
      if (rows > 3000) break
    }
    addRange('skillMultiplier', '真实 .skl levelInfo 行抽样 ≤3000', vals, probes.skillMultiplier.min, probes.skillMultiplier.max)
  }
  // 冷却：真实 .skl other['cool time']
  {
    const vals = []
    for (const f of sklFiles) {
      const ct = f.other && f.other['cool time']
      if (typeof ct !== 'string') continue
      const nums = ct.split(/\s+/).map(Number).filter((n) => Number.isFinite(n))
      if (!nums.length) continue
      const maxLevel = typeof f.maximumLevel === 'number' ? f.maximumLevel : nums.length
      const r = combat.resolveCooldown({ profile, coolTimeValues: nums, level: 1, maxLevel: Math.max(2, maxLevel) })
      if (typeof r.cooldownMs === 'number') vals.push(r.cooldownMs)
    }
    addRange('skillCooldownMs', '真实 .skl [cool time]', vals, probes.cooldown.minMs, probes.cooldown.maxMs)
  }
  // MP 消耗：真实 .skl other['consume mp']
  {
    const vals = []
    for (const f of sklFiles) {
      const mp = f.other && f.other['consume mp']
      if (typeof mp !== 'string') continue
      const nums = mp.split(/\s+/).map(Number).filter((n) => Number.isFinite(n))
      if (!nums.length) continue
      const maxLevel = typeof f.maximumLevel === 'number' ? f.maximumLevel : nums.length
      const r = combat.resolveMpCost({ profile, consumeMpValues: nums, level: 1, maxLevel: Math.max(2, maxLevel) })
      if (typeof r.mpCost === 'number') vals.push(r.mpCost)
    }
    addRange('skillMpCost', '真实 .skl [consume mp]', vals, probes.mpCost.min, probes.mpCost.max)
  }
  return { blockers, warnings, infos, result }
}

function runT80Helper(root, configPath, demo) {
  const helperPath = path.join(__dirname, 'probe-t80-runtime.mjs')
  const args = ['--experimental-transform-types', '--no-warnings', helperPath, '--root', root, '--config', configPath]
  if (demo && demo.helperModel && demo.fixtureAbs) args.push('--demo-model', demo.helperModel, '--demo-fixture', demo.fixtureAbs)
  const res = spawnSync(process.execPath, args, { encoding: 'utf8', cwd: root, timeout: 180000, maxBuffer: 256 * 1024 * 1024 })
  if (res.error) return { ok: false, error: String(res.error).slice(0, 2000) }
  try {
    const parsed = JSON.parse(String(res.stdout || '').trim())
    if (!parsed || parsed.ok !== true) return { ok: false, error: String(parsed?.error ?? 'helper ok=false').slice(0, 2000) }
    return parsed
  } catch (e) {
    return { ok: false, error: `helper 输出非 JSON（exit=${res.status}）: ${String(res.stderr ?? '').slice(0, 500)}` }
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help) {
    console.log('用法: node web-client/scripts/audit/scan-behavior-drift.mjs [--root <repo>] [--out <file>] [--json] [--strict] [--demo <id>] [--config <json>] [--quiet]')
    console.log('  --demo: t48（moveSpeed 旧形态） / t80-attack-speed（默认 ÷scale） / t80-pushaside（默认 ×3.6） / t80-hitstun（默认 web 公式）')
    console.log('退出码: 0=无 blocker（可含 warning） 2=有 blocker（或 --strict 且有 warning） 1=输入/运行错误')
    process.exit(0)
  }
  const root = args.root
  const configPath = args.config ?? path.join(root, 'web-client', 'scripts', 'audit', 'behavior-models.json')
  let config
  try { config = readJson(configPath) } catch (e) { console.error('[scan-behavior-drift] config JSON 解析失败: ' + e.message); process.exit(1) }
  if (!config || !Array.isArray(config.models)) { console.error('[scan-behavior-drift] 配置缺失/非法: ' + configPath); process.exit(1) }
  let profileMod, monsterAi, combat
  try {
    profileMod = await impTs(resolveRoot(root, config.profile.module))
    monsterAi = await impTs(path.join(root, 'web-client', 'src', 'data-pvf', 'monsterAi.ts'))
    combat = await impTs(path.join(root, 'web-client', 'src', 'data-pvf', 'combat.ts'))
  } catch (e) {
    console.error('[scan-behavior-drift] 无法导入产品模块（需 Node 24 原生 TS）：' + String(e).slice(0, 500))
    process.exit(1)
  }
  const profile = profileMod[config.profile.export]
  if (!profile) { console.error('[scan-behavior-drift] profile 导出缺失: ' + config.profile.export); process.exit(1) }

  let demo = null
  if (args.demo) {
    try { demo = await loadDemo(root, args.demo) } catch (e) { console.error('[scan-behavior-drift] ' + e.message); process.exit(1) }
  }
  // helper 子进程：hitReaction/hitstun 模型与 R10 hitstun 探针（当前默认路径）需要
  let helper = null
  if (config.models.some((m) => m.kind === 'hit-reaction' || m.kind === 'hitstun')) {
    helper = runT80Helper(root, configPath, demo)
  }

  const blockers = []
  const warnings = []
  const infos = []
  const modelResults = {}
  for (const model of config.models) {
    const demoMod = demo && demo.mainKind === model.kind ? demo.mod : null
    const res = await evaluateModel(model, {
      root, profile, config, demo, helper, demoMod,
      currentRel: demo && demo.mainKind === 'move-speed' ? demo.fixtureRel : undefined,
    })
    modelResults[model.id] = res
    blockers.push(...res.blockers); warnings.push(...res.warnings); infos.push(...res.infos)
  }
  const sanity = await runSanity({ root, profile, config, monsterAi, combat, helper })
  blockers.push(...sanity.blockers); warnings.push(...sanity.warnings); infos.push(...sanity.infos)

  const report = {
    schemaVersion: '1.1',
    generatedAt: new Date().toISOString(),
    tool: 'web-client/scripts/audit/scan-behavior-drift.mjs',
    root, config: configPath,
    profile: { module: config.profile.module, export: config.profile.export, id: profile.profileId ?? null },
    physicsProfile: config.physicsProfile ?? null,
    demo: demo ? demo.label : null,
    demoId: demo ? demo.id : null,
    demoFixture: demo ? demo.fixtureRel : null,
    thresholds: config.thresholds,
    data: config.data,
    helper: helper ? { ok: helper.ok === true, defaults: helper.defaults ?? null, profilePolicies: helper.profilePolicies ?? null, error: helper.ok ? null : clip(helper.error ?? 'unknown') } : null,
    summary: { blockers: blockers.length, warnings: warnings.length, infos: infos.length, models: Object.keys(modelResults).length },
    blockers, warnings, infos,
    models: modelResults,
    sanity: sanity.result,
  }
  if (args.out) { fs.mkdirSync(path.dirname(args.out), { recursive: true }); fs.writeFileSync(args.out, JSON.stringify(report, null, 2) + '\n') }
  if (args.json) console.log(JSON.stringify(report, null, 2))
  else if (!args.quiet) printReport(report)
  const fail = blockers.length > 0 || (args.strict && warnings.length > 0)
  process.exit(fail ? 2 : 0)
}

function printReport(r) {
  const L = []
  L.push('=== t76/t85 行为漂移 / 数值量级巡检门禁 ===')
  L.push(`配置: ${r.config}；profile: ${r.profile.module}（${r.profile.export}）${r.demo ? '；demo=' + r.demo : ''}`)
  L.push(`汇总: blockers=${r.summary.blockers} warnings=${r.summary.warnings} infos=${r.summary.infos} models=${r.summary.models}`)
  L.push('')
  L.push('--- BLOCKERS（R9 行为漂移/未 opt-in 替换；不允许以「已告警」豁免）---')
  if (!r.blockers.length) L.push('（无）')
  for (const b of r.blockers) L.push(`[BLOCKER ${b.rule}] ${b.message}`)
  L.push('')
  L.push('--- WARNINGS ---')
  if (!r.warnings.length) L.push('（无）')
  for (const w of r.warnings) L.push(`[WARN ${w.rule}] ${w.message}`)
  L.push('')
  for (const [id, m] of Object.entries(r.models)) {
    const s = m.stats || {}
    L.push(`--- 模型 ${id}（${s.kind ?? ''}）---`)
    if (s.kind === 'move-speed') {
      L.push(`样本=${s.total}；当前 px/s min/median/max=${s.currentPxPerSec?.min}/${s.currentPxPerSec?.median}/${s.currentPxPerSec?.max}；旧 Web 参考 px/s min/median/max=${s.legacyPxPerSec?.min}/${s.legacyPxPerSec?.median}/${s.legacyPxPerSec?.max}；比值范围=${JSON.stringify(s.ratioRange)}`)
      L.push(`drift=${s.driftSamples}/${s.total}（${(s.driftFraction * 100).toFixed(1)}%）；zeroLift=${s.zeroLiftSamples}；step>stop 样本=${s.stepOverStopSamples}；clamp=${s.clampPresent}；tickHz=${s.tickHz}；旧参数 divisor/min/max=${s.legacyParams?.divisor}/${s.legacyParams?.min}/${s.legacyParams?.max}；coefStatus=${s.coefStatus}`)
      L.push(`玩家 walk=${s.walkPxPerSec} dash=${s.dashPxPerSec}；停步 dx=${s.stopDxPx} dy=${s.stopDyPx}；最大每 tick 步长=${s.maxStepPerTickPx}px`)
    } else if (s.kind === 'attack-speed') {
      L.push(`样本=${s.total}；drift=${s.driftSamples}/${s.total}（${(s.driftFraction * 100).toFixed(1)}%）；invalid=${s.invalidSamples}；显式 opt-in=${s.explicitOptIn}；profile 策略=${s.profilePolicy ?? '未设'}；期望默认=${s.expectedDefaultPolicy}；实际策略=${(s.policiesSeen || []).join(',')}`)
      L.push(`当前 windup/total/cooldown min/median/max=${JSON.stringify(s.currentWindupMs)} / ${JSON.stringify(s.currentTotalMs)} / ${JSON.stringify(s.currentCooldownMs)}`)
      L.push(`旧 Web 参考 windup/total=${s.legacy?.windupMs}/${s.legacy?.totalMs}ms；旧 cooldown min/median/max=${JSON.stringify(s.legacyCooldownMs)}；ratio 范围=${JSON.stringify(s.ratioRange)}`)
    } else if (s.kind === 'hit-reaction') {
      L.push(`样本=${s.total}；drift=${s.driftSamples}/${s.total}（${(s.driftFraction * 100).toFixed(1)}%）；默认策略=${(s.policiesSeen || []).join(',')}；期望默认=${s.expectedDefaultPolicy}；pushApplied=${s.pushAppliedSamples}；显式 opt-in=${s.explicitOptIn}；profile 策略=${s.profilePolicy ?? '未设'}`)
      L.push(`当前初速 min/median/max=${JSON.stringify(s.currentSpeed)}；旧 reaction=${JSON.stringify(s.legacySpeed)}；opt-in（显式）初速 min/median/max=${JSON.stringify(s.optInSpeed)}（漂移 ${s.optInDriftSamples}/${s.total}，仅供参考）`)
    } else if (s.kind === 'hitstun') {
      L.push(`样本=${s.total}；drift=${s.driftSamples}/${s.total}（${(s.driftFraction * 100).toFixed(1)}%）；默认策略=${(s.policiesSeen || []).join(',')}；期望默认=${s.expectedDefaultPolicy}；显式 opt-in=${s.explicitOptIn}；profile 策略=${s.profilePolicy ?? '未设'}`)
      L.push(`当前默认硬直 min/median/max=${JSON.stringify(s.currentDelayMs)}；pc-evidence=${s.legacyDelayMs}ms；opt-in（显式）web 公式 min/median/max=${JSON.stringify(s.optInDelayMs)}（漂移 ${s.optInDriftSamples}，仅供参考）`)
    } else {
      L.push(JSON.stringify(s))
    }
  }
  L.push('')
  L.push('--- 量级 sanity（真实数据 + 当前实现 + A12 profile）---')
  for (const [k, v] of Object.entries(r.sanity || {})) {
    const extra = v.policy || v.path ? ` policy=${v.policy ?? '-'} path=${v.path ?? '-'}` : ''
    L.push(`- ${k}（${v.label}）: samples=${v.samples} min=${v.min} max=${v.max} range=[${v.range.join(',')}] outOfRange=${v.outOfRange}${extra}`)
  }
  L.push('')
  console.log(L.join('\n'))
}

main().catch((e) => { console.error('[scan-behavior-drift] 运行失败: ' + (e && e.stack ? e.stack : String(e))); process.exit(1) })
