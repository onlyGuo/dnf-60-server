// t17 运行时接线审计：只读 product 源码，核对「模块层已通过」是否已接入 main.ts/dungeonEngine.ts/pvfCatalog.ts。
// 不改任何产品源码。分为三类输出：
//   wiredGuards          —— 已接线/已修，必须保持（缺失即回归失败，退出码 1）；
//   legacyRemovalGuards  —— 旧近似/硬编码已清除，必须保持（重新出现即失败）；
//   pendingWiring        —— 已知尚未接线的缺口（如实记录，映射到验收矩阵的 partial/blocked 原因）。
// 用法：node web-client/scripts/acceptance/wiring-audit.mjs [--json out.json]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const SRC = path.join(REPO_ROOT, 'web-client', 'src')

/** 去掉行注释后的源码：避免注释里提到旧常量/旧函数名造成误报。 */
function codeOnly(src) {
  return src
    .split(/\r?\n/)
    .map((line) => {
      // 行注释：// 前面不是 : 或引号（保留 'http://...' 这类字符串）
      const idx = line.search(/(^|[^:'"`\\])\/\//)
      if (idx < 0) return line
      const m = line.slice(idx).match(/(^|[^:'"`\\])\/\//)
      return line.slice(0, idx + (m ? m[1].length : 0))
    })
    .join('\n')
}

const cache = new Map()
function readCode(rel) {
  if (!cache.has(rel)) {
    const p = path.join(SRC, rel)
    cache.set(rel, fs.existsSync(p) ? codeOnly(fs.readFileSync(p, 'utf8')) : null)
  }
  return cache.get(rel)
}
function readRaw(rel) {
  const p = path.join(SRC, rel)
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null
}

function findLine(rel, re) {
  const raw = readRaw(rel)
  if (raw == null) return null
  const lines = raw.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    if (re.test(lines[i])) return i + 1
  }
  return null
}

function mkCheck(def) {
  const code = readCode(def.file)
  if (code == null) {
    return { ...def, ok: false, observed: 'file-missing', line: null }
  }
  const re = new RegExp(def.pattern, def.flags || '')
  const hit = re.test(code)
  const line = hit ? findLine(def.file, new RegExp(def.pattern, def.flags || '')) : null
  return { ...def, observed: hit, line, ok: hit }
}

// ---- 1) 已接线/必须保持 ----
const wiredGuards = [
  { id: 'MOVE-06', file: 'main.ts', pattern: 'computeMoveVelocity\\(', note: '城镇 stepTown 使用 computeMoveVelocity' },
  { id: 'MOVE-06', file: 'dungeonEngine.ts', pattern: 'computeMoveVelocity\\(', note: '副本玩家移动使用 computeMoveVelocity' },
  { id: 'STUN-01/KNOCK-01', file: 'dungeonEngine.ts', pattern: 'computeHitReaction\\(', note: '受击使用 computeHitReaction（sub_5062F0 分支）' },
  { id: 'BOUNCE-01', file: 'dungeonEngine.ts', pattern: 'bounceHorizontal\\(', note: '水平反弹 trunc(vx×-0.2) 已接' },
  { id: 'BOUNCE-02', file: 'dungeonEngine.ts', pattern: 'standUpInvincibleMs', note: '起身无敌使用 profile standUpInvincibleMs' },
  { id: 'BOX-01/BOX-03/BOX-05', file: 'dungeonEngine.ts', pattern: 'boxesOverlap\\(', note: '玩家攻击/怪物攻击/受击使用 3D AABB' },
  { id: 'BOX-06', file: 'dungeonEngine.ts', pattern: 'stepMeleeFrameHit\\(', note: '剑士普攻帧级 .ani 0x0F 框命中' },
  { id: 'MOVE-07', file: 'main.ts', pattern: 'setKeyConfig\\(', note: '输入键位配置注入（profile.lineA.input）' },
  { id: 'MOVE-08', file: 'main.ts', pattern: 'Math\\.hypot\\(vel\\.vx, vel\\.vy\\)', note: '城镇移动上报按实际速度 hypot' },
  { id: 'RESULT-04', file: 'dungeonEngine.ts', pattern: 'sendPlayResult\\(rawScore, rankCode\\)', note: '1:49 上报实时评分（encodePlayResult）' },
  { id: 'PVF-10', file: 'pvfCatalog.ts', pattern: 'parseAtkScript\\(', note: '.atk 新解析器接入 catalog' },
  { id: 'PVF-11', file: 'pvfCatalog.ts', pattern: 'parseChrScript\\(', note: '.chr 新解析器接入 catalog' },
  { id: 'PVF-08', file: 'pvfCatalog.ts', pattern: 'parseMobScript\\(', note: '.mob 新解析器接入 catalog' },
  { id: 'PVF-09', file: 'pvfCatalog.ts', pattern: 'parseSklScript\\(', note: '.skl 新解析器接入 catalog' },
  { id: 'PVF-13', file: 'pvfWorker.ts', pattern: 'resolveVersionProfile\\(', note: 'worker 侧版本解析已接入（返回 result.version）' },
  { id: 'PROTO', file: 'a12Client.ts', pattern: 'dispatchProtocolNotify\\(', note: '协议层通知分发已接 A12Client' },
  { id: 'PROTO', file: 'a12Client.ts', pattern: 'dispatchProtocolReply\\(', note: '协议层回包分发已接 A12Client' },
  { id: 'PROTO-01', file: 'a12Client.ts', pattern: 'encodeChangeSkillSlot\\(', note: '1:30 三字节编码已接' },
  { id: 'PROTO-03', file: 'a12Client.ts', pattern: 'encodePlayResult\\(', note: '1:49 首字节实时分已接' },
  // ---- t20 集成接线（按最终字节核对）----
  { id: 'AI-03', file: 'dungeonEngine.ts', pattern: 'computeMonsterMaxHp\\(', note: '怪物 HP 经 computeMonsterMaxHp（.mob HP MAX 乘子 + 等级/难度缩放 + 显式回退告警）' },
  { id: 'AI-05', file: 'dungeonEngine.ts', pattern: 'isBossRole\\(', note: 'Boss 判定统一 isBossRole helper' },
  { id: 'AI-05', file: 'dungeonEngine.ts', pattern: 'sp\\.role\\s*===\\s*3', note: '0:29 role===3 判 Boss（不再用 role>=4）' },
  { id: 'AI-06/AI-02', file: 'dungeonEngine.ts', pattern: 'decideMonsterAction\\(', note: '怪物决策经 decideMonsterAction（.mob move speed px/s、attack delay 数据驱动；内部 resolveMonsterProgression/resolveMonsterReach）' },
  { id: 'AI-02/ATTACK-SPEED', file: 'data-pvf/monsterAi.ts', pattern: 'attackSpeedScaleUsed', note: 't48：.mob [attack speed] 经 attackSpeedScale 缩放 windup/total/攻击后冷却基数（scaleMs）' },
  { id: 'AI-06/ATTACK-SPEED', file: 'dungeonEngine.ts', pattern: 'decision\\.attack\\?\\.hitPoint', note: 't48/t20：dungeonEngine 消费 decideMonsterAction 缩放后的命中时点 decision.attack.hitPoint（t49 继续接朝向/reach/受击反馈）' },
  { id: 'AI-07', file: 'dungeonEngine.ts', pattern: 'computeMonsterAttackDamage\\(', note: '怪物攻击伤害经 computeMonsterAttackDamage' },
  { id: 'AI-09', file: 'dungeonEngine.ts', pattern: 'onBreakableDestroyed\\(', note: '可破坏物销毁走 onBreakableDestroyed' },
  { id: 'AI-09', file: 'dungeonEngine.ts', pattern: 'sendDieMonster\\(br\\.poId[^\\n]*,\\s*true\\)', note: '可破坏物发 1:42 isObject=true' },
  { id: 'AI-09', file: 'dungeonEngine.ts', pattern: 'sendDieMonster\\(mob\\.objId, pctx\\.selfActorId, false\\)', note: '普通怪物死亡仍发 isObject=false（仅可破坏物为 true）' },
  { id: 'DMG-03', file: 'dungeonEngine.ts', pattern: 'computeDamage\\(', note: '伤害/暴击/背击/浮动经 computeDamage（profile.combat 数据驱动 + 回退告警）' },
  { id: 'SKILL-04', file: 'dungeonEngine.ts', pattern: 'resolveMpCost\\(', note: '技能 MP 经 resolveMpCost（.skl consume mp + advantage）' },
  { id: 'SKILL-04', file: 'dungeonEngine.ts', pattern: 'resolveCooldown\\(', note: '技能冷却经 resolveCooldown（.skl cool time + advantage）' },
  { id: 'SKILL-10', file: 'dungeonEngine.ts', pattern: 'resolveSkillMultiplierFromLevelInfo\\(', note: '技能倍率经 resolveSkillMultiplierFromLevelInfo（缺行显式回退 1.65+0.13×Lv）' },
  { id: 'AI-04', file: 'dungeonEngine.ts', pattern: 'sp\\.spawnIndex', note: '按 spawnIndex 索引 .map [monster] 槽位' },
  { id: 'ROOM-02', file: 'a12Client.ts', pattern: 'onDungeonRoomRevisit\\?\\.\\(', note: '0:29 重访 8 字节走 onDungeonRoomRevisit' },
  { id: 'ROOM-02', file: 'dungeonEngine.ts', pattern: 'saveRoomSnapshot\\(', note: '切房前保存本地房间快照（重访保留已死怪/已破坏物/掉落）' },
  { id: 'ROOM-02', file: 'dungeonEngine.ts', pattern: 'onDungeonRoomRevisit\\(room', note: '重访按快照恢复房间状态，不调用 loadDungeonRoomMap(0)' },
  { id: 'ROOM-02', file: 'dungeonEngine.ts', pattern: 'bindRoomObjectDrops\\(', note: '首访对象条目绑定可破坏物掉落' },
  { id: 'ROOM-02', file: 'a12Client.ts', pattern: 'hellEnabled', note: '0:29 首访解析 hellEnabled（回调透传；dungeonEngine 未消费语义）' },
  { id: 'PVF-13', file: 'main.ts', pattern: 'res\\.version', note: 'main.ts 消费 pvfWorker 版本解析结果（rejected/pvf-only → showVersionReject 遮罩）' },
  { id: 'T22-UI', file: 'main.ts', pattern: 'mountProtocolUi\\(', note: '协议 UI（t22）已挂载 main.ts' },
  { id: 'RESULT-05', file: 'main.ts', pattern: 'sendGiveupGame\\(', note: '放弃游戏 1:45 已接 main.ts（sendUseCoin/sendDieCharacter 亦在运行时调用）' },
  // ---- t49 战斗体验（引擎侧）接线 ----
  { id: 'CE-01', file: 'dungeonEngine.ts', pattern: 'pctx\\.selfAttackSpeed', note: '玩家攻速进入副本上下文并消费（t49）' },
  { id: 'CE-01', file: 'main.ts', pattern: 'selfAttackSpeed:\\s*this\\.selfAttackSpeed', note: 'main.ts 将 selfAttackSpeed 传入 DungeonPlayerContext（t49）' },
  { id: 'CE-02', file: 'dungeonEngine.ts', pattern: 'resolveBasicAttackTiming\\(', note: '普攻/冲刺/跳跃动作基时长来自 .ani 并 ÷ attackSpeed scale（t49；未就绪回退并告警）' },
  { id: 'CE-03', file: 'dungeonEngine.ts', pattern: 'stepMeleeFrameHitFor\\(', note: '普攻/冲刺/跳跃帧级 0x0F 判定（t49；技能仍矩形为遗留）' },
  { id: 'CE-04', file: 'dungeonEngine.ts', pattern: 'mobAttackBoxAt\\(', note: '怪物攻击盒按朝向单侧（t49）' },
  { id: 'CE-04', file: 'dungeonEngine.ts', pattern: 'monsterReachInput\\(', note: '怪物 reach 数据链：.ani 0x0F → .atk hit info → profile → 72/180 最后兜底（t49）' },
  { id: 'CE-06', file: 'dungeonEngine.ts', pattern: 't55:fixed-not-immobile:', note: 't55：[fixed] 不再禁止移动（语义未实证，仅诊断告警；t49 的「丢弃追逐」错误推断已撤销）' },
  { id: 'CE-06', file: 'dungeonEngine.ts', pattern: 'spawnOf\\(p, idx\\) === si', note: 'spawnIndex 按 .map 原始行号匹配（t49；不再当数组下标）' },
  { id: 'CE-08', file: 'dungeonEngine.ts', pattern: 'resolvePlayerHurtFeedback\\(', note: '玩家受击硬直/击退反馈（t49，provisional）' },
  { id: 'CE-09', file: 'dungeonEngine.ts', pattern: 'resolveMobHurtDims\\(', note: 'mobHurtBox 数据化（.mob width/depth + .ani 0x0E，t49）' },
  { id: 'CE-09', file: 'dungeonEngine.ts', pattern: 'damageBoxHurtDimsFromAni\\(', note: '.ani 0x0E 帧框 → hurtbox 候选（t49，provisional）' },
  // ---- t80（SA2-05/SA2-06/SA2-07/SA2-02）接线 ----
  { id: 'AI-08', file: 'dungeonEngine.ts', pattern: 'resolveT80MonsterHitstun\\(', note: 't80/SA2-05：怪物受击硬直走 resolveT80MonsterHitstun（默认 pc-evidence：damage/down 199ms=trunc(hitStopRaw×0.01×333)、hitRecovery 不参与、显式告警；仅 profile.lineA.hitRecoveryPolicy=web-formula 显式 opt-in 才走旧 web 自造公式 resolveMonsterHitstunMs；hitRecovery>20000 clamp 20000 + 告警）' },
  { id: 'T80-PUSH', file: 'dungeonEngine.ts', pattern: 'resolveT80MonsterKnockbackSpeed\\(', note: 't80/SA2-06：.atk [push aside]/技能 knockbackX → 受击初速 |knockbackX|×3.6（旧 Go 换算 provisional、登记 T80_PUSH_ASIDE_FALLBACKS；0 不改变；accel 同式重算）' },
  { id: 'T80-LINEA', file: 'dungeonEngine.ts', pattern: 'this\\.warnLineAProvisional\\(this\\.profile\\)', note: 't80/SA2-07：lineA provisional 逐项告警在构造器路径可见（真实启动可达；warnOnce 去重）' },
  { id: 'T80-ASPD', file: 'data-pvf/monsterAi.ts', pattern: 'attackSpeedScalePolicy', note: 't80/SA2-02：attackSpeed ÷scale 默认 legacy 不应用（回退 220/520/1500×jitter 旧基线），仅 profile.monster.attackSpeed.scalePolicy=divide 显式 opt-in；攻击告警+登记' },
].map((d) => {
  const c = mkCheck(d)
  return { ...c, ok: c.observed === true }
})

// ---- 2) 旧近似/硬编码已清除（去掉注释后必须不存在）----
const legacyRemovalGuards = [
  { id: 'MOVE-05', file: 'main.ts', pattern: 'selfMoveSpeed\\s*/\\s*85', note: '旧 /85 属性缩放' },
  { id: 'MOVE-05', file: 'dungeonEngine.ts', pattern: 'selfMoveSpeed\\s*/\\s*85', note: '旧 /85 属性缩放' },
  { id: 'MOVE-06', file: 'main.ts', pattern: '(\\*|×)\\s*2\\.35\\b', note: '旧城镇行走速度 2.35 px/tick' },
  { id: 'MOVE-06', file: 'main.ts', pattern: '(\\*|×)\\s*4\\.1\\b', note: '旧城镇奔跑速度 4.1 px/tick' },
  { id: 'KNOCK-01', file: 'dungeonEngine.ts', pattern: 'PushAside\\s*\\*\\s*3\\.6|pushAside\\s*\\*\\s*3\\.6', note: '旧 Go pushAside×3.6 近似' },
  { id: 'JUMP-03', file: 'dungeonEngine.ts', pattern: 'LiftUp\\s*\\*\\s*1\\.58|liftUp\\s*\\*\\s*1\\.58', note: '旧 liftUp×1.58 近似' },
  { id: 'KNOCK-02', file: 'dungeonEngine.ts', pattern: '520\\s*-\\s*[a-zA-Z.?]*\\s*\\*\\s*0\\.22', note: '旧 hitstun 自造公式 520-recov×0.22' },
  { id: 'BOUNCE-01', file: 'dungeonEngine.ts', pattern: 'vz\\s*=\\s*-?vz\\s*\\*\\s*0\\.28', note: '旧 Z 弹跳 ×0.28（无出处）' },
  // ---- t20 清除的旧近似（重新出现即回归）----
  { id: 'AI-02', file: 'dungeonEngine.ts', pattern: '/\\s*260\\b', note: '旧 moveSpeed/260 clamp' },
  { id: 'AI-03', file: 'dungeonEngine.ts', pattern: 'roleMul\\s*=\\s*isBoss\\s*\\?\\s*3\\.8', note: '旧 HP baseHp/roleMul 自造公式' },
  { id: 'AI-05', file: 'dungeonEngine.ts', pattern: 'role\\s*>=\\s*4', note: '旧 role>=4 Boss 判定（代码路径）' },
  { id: 'DMG-03', file: 'dungeonEngine.ts', pattern: 'Math\\.random\\(\\)\\s*<\\s*0\\.28', note: '旧暴击 Math.random()<0.28 硬编码' },
  { id: 'SKILL-04', file: 'dungeonEngine.ts', pattern: 'Math\\.max\\(700, Math\\.min\\(25000', note: '旧冷却 Math.max(700, Math.min(25000,...)) 硬编码' },
].map((d) => {
  const c = mkCheck(d)
  return { ...c, ok: c.observed === false }
})

// ---- 3) 已知尚未接线（如实记录；不导致本脚本失败）----
function pending(def) {
  const code = readCode(def.file)
  if (code == null) return { ...def, observed: 'file-missing', line: null }
  const re = new RegExp(def.pattern, def.flags || '')
  const hit = re.test(code)
  const line = hit ? findLine(def.file, new RegExp(def.pattern, def.flags || '')) : null
  return { ...def, observed: hit, line }
}
// t43 按 t20 最终字节重核：多项已接线，移入 wiredGuards/legacyRemovalGuards；此表只保留仍 open 的缺口。
const pendingWiring = [
  { id: 'DMG-06', file: 'dungeonEngine.ts', pattern: '\\brng\\s*:', expect: 'absent', note: 'computeDamage 已接但未传注入 RNG（rng 缺省 Math.random）—— 战斗结果不可复现（t49/后续）' },
  { id: 'SKILL-04', file: 'dungeonEngine.ts', pattern: 'onSkillCooldown', expect: 'absent', note: '冷却/MP 已接 resolveCooldown/resolveMpCost，但 onSkillCooldown 事件供 UI 未见（SKILL-04 验收项）' },
  { id: 'COMBAT-TIMING', file: 'dungeonEngine.ts', pattern: 'maxHoldMs:\\s*\\d', expect: 'present', note: 't49 已把普攻/冲刺/跳跃改为 .ani 时长（resolveBasicAttackTiming）；14 处 maxHoldMs 字面量为技能 phase 基值（按攻速缩放，但技能动作 .ani 总时长未逐个接——t49 §11 遗留）' },
  { id: 'BOX-06', file: 'dungeonEngine.ts', pattern: 'applyHitboxDamage\\(', expect: 'present', note: 't49 已把普攻（含冲刺/跳跃）改 .ani 0x0F 帧级；15 处 applyHitboxDamage 仍为技能矩形判定路径（t49 §11 遗留，非普攻）' },
  { id: 'RESULT-01', file: 'main.ts', pattern: 'onPlayResult', expect: 'absent', note: 'main.ts 未消费 0:34 onPlayResult（dispatch 已解码 → onPlayResult，仅 0:35 onDungeonClearReward 消费）—— 结算整链待 t18 重跑' },
  { id: 'RESULT-05', file: 'a12Client.ts', pattern: 'onUseCoinAck|onReviveAck|onGiveUpAck', expect: 'absent', note: '1:43/1:44/1:45 回包解析未见（sendUseCoin/sendDieCharacter/sendGiveupGame 已发；ack 分支与复活流程未验证）' },
  { id: 'MOVE-08', file: 'main.ts', pattern: 'onUserMove:\\s*\\([^)]*speed', expect: 'absent', note: '0:22 onUserMove 回调签名不含 speed —— 他人移动速度未消费' },
  { id: 'CH5', file: 'ch5', pattern: '.', expect: 'absent', note: 'src/ch5 目录不存在 —— t24 ch5 兼容未交付（真实 A5 资源缺失，t23 failed）' },
  { id: 'BOOMERANG', file: 'dungeonEngine.ts', pattern: 'floatRandom', expect: 'absent', note: '浮空随机 floatRandom 未消费（JUMP-03，t4 未校准）' },
].map(pending)

// 对 pending 项，observed 是否与「未修复现状」一致：
function pendingStillOpen(p) {
  if (p.observed === 'file-missing') return p.id === 'CH5' // 仅 CH5 目录缺失是预期现状
  if (p.expect === 'present') return p.observed === true
  if (p.expect === 'absent') return p.observed === false
  return false
}

const report = {
  generatedAt: new Date().toISOString(),
  root: REPO_ROOT,
  wiredGuards,
  legacyRemovalGuards,
  pendingWiring: pendingWiring.map((p) => ({ ...p, stillOpen: pendingStillOpen(p) })),
  summary: {
    wiredTotal: wiredGuards.length,
    wiredOk: wiredGuards.filter((c) => c.ok).length,
    legacyTotal: legacyRemovalGuards.length,
    legacyOk: legacyRemovalGuards.filter((c) => c.ok).length,
    pendingTotal: pendingWiring.length,
    pendingStillOpen: pendingWiring.filter(pendingStillOpen).length,
    pendingUnexpectedlyFixed: pendingWiring.filter((p) => !pendingStillOpen(p)).map((p) => p.id),
  },
}

const args = process.argv.slice(2)
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--json') {
    const out = path.resolve(args[++i])
    fs.mkdirSync(path.dirname(out), { recursive: true })
    fs.writeFileSync(out, JSON.stringify(report, null, 2))
  }
}
for (const c of wiredGuards) {
  console.log(`${c.ok ? 'PASS' : 'FAIL'} [wired] ${c.id} ${c.file}: ${c.note}${c.line ? `（line ${c.line}）` : ''}`)
}
for (const c of legacyRemovalGuards) {
  console.log(`${c.ok ? 'PASS' : 'FAIL'} [legacy-cleared] ${c.id} ${c.file}: ${c.note}${c.line ? `（残留于 line ${c.line}）` : ''}`)
}
for (const p of report.pendingWiring) {
  console.log(`INFO [pending] ${p.id} ${p.file}: ${p.note}（stillOpen=${p.stillOpen}）`)
}
console.log(`\nWIRING_AUDIT wired=${report.summary.wiredOk}/${report.summary.wiredTotal} legacyCleared=${report.summary.legacyOk}/${report.summary.legacyTotal} pendingStillOpen=${report.summary.pendingStillOpen}/${report.summary.pendingTotal}`)
process.exit(report.summary.wiredOk === report.summary.wiredTotal && report.summary.legacyOk === report.summary.legacyTotal ? 0 : 1)
