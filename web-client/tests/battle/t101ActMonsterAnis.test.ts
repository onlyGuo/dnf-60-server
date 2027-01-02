// t101（t94/R1）真实 PvfCatalog 路径：`.act` 动作型怪 anis 回填。
//  - botticelli / chiefmong / foreman_gonlinitem：* motion 缺失 → * action 的 .act [MOTION][BASE ANI] 回填 stay/move/damage/down/attack；
//  - goblin 旧式 motion-only：路径/时长语义不变（不读 .act，无 [mob.anis] 告警）；
//  - 无任何动画（无 * motion / 无 * action 或 .act 读不到）→ 逐怪 [mob.anis] 告警（挂 def.warnings 供 dungeonEngine warnOnce）+ 占位方块兜底保留；
//  - 混合型：motion 优先 + attack 取 attack action[0] 的 base；[attack action] 全列表保留（attackActionPaths/Anis → t102）。
// 运行：cd web-client; node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t101ActMonsterAnis.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PvfCatalog } from '../../src/pvfCatalog.ts'

const FIX = (name: string): string => fs.readFileSync(fileURLToPath(new URL('../data-pvf/fixtures/' + name, import.meta.url)), 'utf8')
const SRC_ENGINE = fs.readFileSync(fileURLToPath(new URL('../../src/dungeonEngine.ts', import.meta.url)), 'utf8')

const BOT = 'monster/act8/botticelli/botticelli.mob'
const CHIEF = 'monster/act8/chiefmong/chiefmong.mob'
const FOREMAN = 'monster/newmonsters/goblin/foreman_gonlin/foreman_gonlinitem.mob'
const GOBLIN = 'monster/goblin/goblin.mob'
const SYNTH_NONE = 'monster/t101/none.mob'
const SYNTH_MISSING_ACT = 'monster/t101/missing.mob'
const SYNTH_BAD_ACT = 'monster/t101/badact.mob'
const SYNTH_MIXED = 'monster/t101/mixed.mob'
const SYNTH_ATTACKER = 'monster/t101/attacker.mob'

const SYNTH_ATTACKER_ACT = '[MOTION]\n\t[BASE ANI] `../Animation/Attack.ani`\n[/MOTION]\n'

function makeCatalog(): any {
  const texts = new Map<string, string>()
  const add = (p: string, file: string): void => {
    texts.set(p, FIX(file))
  }
  // 真实 .mob 夹具
  add(BOT, 'botticelli.mob.txt')
  add(CHIEF, 'chiefmong.mob.txt')
  add(FOREMAN, 'foreman_gonlinitem.mob.txt')
  add(GOBLIN, 'goblin.mob.txt')
  // botticelli：真实 .act 夹具（stay/move/damage1/damage2/down/overturn + attack[0]=tongbae）
  for (const k of ['stay', 'move', 'damage1', 'damage2', 'down', 'overturn', 'tongbae']) {
    texts.set(`monster/act8/botticelli/action/${k}.act`, FIX(`act-botticelli-${k}.act.txt`))
  }
  // chiefmong：stay/move/attack_0（attack_1/teleport 未提供真实夹具 → 下方缺省 .act 合成，避免无关告警）
  for (const k of ['stay', 'move', 'attack_0']) {
    texts.set(`monster/act8/chiefmong/action/${k}.act`, FIX(`act-chiefmong-${k}.act.txt`))
  }
  // foreman：stay/move/damage1/damage2/down/overturn/attack1（Combo_Attack 缺省合成）
  for (const k of ['stay', 'move', 'damage1', 'damage2', 'down', 'overturn', 'attack1']) {
    texts.set(`monster/newmonsters/goblin/foreman_gonlin/action/${k}.act`, FIX(`act-foreman-${k}.act.txt`))
  }
  // 合成怪
  texts.set(SYNTH_NONE, '[name] `T101 NoAnim`\n[width] 40 10\n[weight] 45000 45000\n[hit recovery] 500 500\n[move speed] 300 300\n[attack speed] 1000 1000\n[attack delay] 1500\n[sight] 300\n')
  texts.set(SYNTH_MISSING_ACT, '[name] `T101 MissingAct`\n[width] 40 10\n[weight] 45000 45000\n[hit recovery] 500 500\n[move speed] 300 300\n[attack speed] 1000 1000\n[attack delay] 1500\n[sight] 300\n[waiting action] `Action/Missing.act`\n')
  texts.set(SYNTH_BAD_ACT, '[name] `T101 BadAct`\n[width] 40 10\n[weight] 45000 45000\n[hit recovery] 500 500\n[move speed] 300 300\n[attack speed] 1000 1000\n[attack delay] 1500\n[sight] 300\n[waiting action] `Action/Bad.act`\n')
  texts.set('monster/t101/action/bad.act', '[MOTION]\n[/MOTION]\n')
  texts.set(SYNTH_MIXED, '[name] `T101 Mixed`\n[width] 40 10\n[weight] 45000 45000\n[hit recovery] 500 500\n[move speed] 300 300\n[attack speed] 1000 1000\n[attack delay] 1500\n[sight] 300\n[waiting motion] `Animation/Stay.ani`\n[move motion] `Animation/Move.ani`\n[attack action]\n`Action/Attack1.act`\n[/attack action]\n')
  texts.set('monster/t101/action/attack1.act', SYNTH_ATTACKER_ACT)
  texts.set(SYNTH_ATTACKER, '[name] `T101 Attacker`\n[width] 40 10\n[weight] 45000 45000\n[hit recovery] 500 500\n[move speed] 300 300\n[attack speed] 1000 1000\n[attack delay] 1500\n[sight] 300\n[waiting motion] `Animation/Stay.ani`\n[attack action]\n`Action/Attack.act`\n`Action/Attack2.act`\n[/attack action]\n')
  texts.set('monster/t101/action/attack.act', SYNTH_ATTACKER_ACT)
  texts.set('monster/t101/action/attack2.act', '[MOTION]\n\t[BASE ANI] `../Animation/Attack2.ani`\n[/MOTION]\n')

  // 未提供真实夹具的 attack action / 合成路径：给一个通用 .act 避免 fake 缺文件告警（只断言真实夹具项的 base）
  const genericAct = (p: string): string => {
    const name = p.split('/').pop() ?? 'x.act'
    return `[MOTION]\n\t[BASE ANI] \`../Animation/${name.replace(/\.act$/, '.ani')}\`\n[/MOTION]\n`
  }
  const res: any = {
    readLst: async (p: string) => {
      if (p !== 'monster/monster.lst') return new Map()
      return new Map<number, string>([
        [10101, BOT],
        [10102, CHIEF],
        [10103, FOREMAN],
        [10104, GOBLIN],
        [10105, SYNTH_NONE],
        [10106, SYNTH_MISSING_ACT],
        [10107, SYNTH_BAD_ACT],
        [10108, SYNTH_MIXED],
        [10109, SYNTH_ATTACKER],
      ])
    },
    readPvfText: async (p: string, _resolveLinks?: boolean) => {
      const hit = texts.get(p)
      if (hit !== undefined) return hit
      if (p.endsWith('.act')) return genericAct(p)
      return null
    },
    readAnis: async () => new Map(),
    loadImg: async () => null,
  }
  return new PvfCatalog(res)
}

test('t101 真实 PvfCatalog 路径：botticelli（action-only）→ anis stay/move/damage1/damage2/down/overturn/attack 非空且路径正确（不再占位方块）', async () => {
  const cat = makeCatalog()
  const def = await cat.loadMonsterDef(10101)
  assert.ok(def)
  assert.equal(def.anis.stay, 'monster/act8/botticelli/animation/stay.ani', 'stay ← Action/Stay.act [BASE ANI] ../Animation/Stay.ani')
  assert.equal(def.anis.move, 'monster/act8/botticelli/animation/move.ani')
  assert.equal(def.anis.damage, 'monster/act8/botticelli/animation/damage1.ani')
  assert.equal(def.anis.damage2, 'monster/act8/botticelli/animation/damage2.ani')
  assert.equal(def.anis.down, 'monster/act8/botticelli/animation/down.ani')
  assert.equal(def.anis.overturn, 'monster/act8/botticelli/animation/overturn.ani')
  assert.equal(def.anis.attack, 'monster/act8/botticelli/animation/tongbae.ani', 'attack ← [attack action][0] Action/Tongbae.act 的 base')
  // 旧 motion 为空（action-only），回填来自 actions；无 [mob.anis] 告警
  assert.equal(def.parsed?.motions.waiting, undefined)
  assert.equal((def.warnings ?? []).filter((w: string) => w.startsWith('[mob.anis]')).length, 0)
  // 完整 [attack action] 列表保留（t102 冷却索引）
  assert.equal(def.parsed?.actions.attack.length, 24)
  assert.equal(def.attackActionPaths?.length, 24)
  assert.equal(def.attackActionPaths?.[0], 'Action/Tongbae.act')
  assert.equal(def.attackActionAnis?.[0], 'monster/act8/botticelli/animation/tongbae.ani')
  // renderMonster：aniPath 取 anis[aniKey] || anis.stay；非空 → drawAniAt 分支（不画 36x64 占位方块）
  assert.ok(def.anis.stay.length > 0)
  assert.ok(SRC_ENGINE.includes("const aniPath = m.def?.anis[aniKey] || m.def?.anis.stay || ''"), 'renderMonster 取 anis.stay 兜底')
  assert.ok(SRC_ENGINE.includes('if (aniPath) {') && SRC_ENGINE.includes('this.catalog.drawAniAt(r, aniPath, sx, drawY, animClock, m.facingLeft, 0, 0, alpha)'), 'aniPath 非空走 drawAniAt（占位方块仅在 else；t122 翻转 m.facingLeft）')
})

test('t101 真实 PvfCatalog 路径：chiefmong（action-only）→ stay/move/attack 非空；无 damage/down action 按旧回退链回退 stay；attack 取 attack_0', async () => {
  const cat = makeCatalog()
  const def = await cat.loadMonsterDef(10102)
  assert.ok(def)
  assert.equal(def.anis.stay, 'monster/act8/chiefmong/animation/stay.ani')
  assert.equal(def.anis.move, 'monster/act8/chiefmong/animation/move.ani')
  assert.equal(def.anis.attack, 'monster/act8/chiefmong/animation/attack_0.ani', 'attack ← [attack action][0] Action/Attack_0.act')
  // chiefmong 没有 [damage action 1]/[down action]（t94 §3.4）→ 旧回退链 damage→stay, down→damage
  assert.equal(def.anis.damage, def.anis.stay, 'damage 缺失回退 stay')
  assert.equal(def.anis.down, def.anis.stay, 'down 缺失回退 damage(=stay)')
  assert.ok(def.anis.damage.length > 0 && def.anis.down.length > 0)
  assert.deepEqual(def.attackActionPaths, ['Action/Attack_0.act', 'Action/Attack_1.act', 'Action/Teleport.act'])
  assert.equal(def.attackActionAnis?.[0], 'monster/act8/chiefmong/animation/attack_0.ani')
  assert.equal((def.warnings ?? []).filter((w: string) => w.startsWith('[mob.anis]')).length, 0)
})

test('t101 真实 PvfCatalog 路径：foreman_gonlinitem（action-only，大小写混合路径）→ stay/move/damage1/damage2/down/overturn/attack 非空且路径正确', async () => {
  const cat = makeCatalog()
  const def = await cat.loadMonsterDef(10103)
  assert.ok(def)
  const base = 'monster/newmonsters/goblin/foreman_gonlin/animation'
  assert.equal(def.anis.stay, `${base}/stay.ani`, 'action/Stay.act（小写 action/ 路径，大小写不敏感）')
  assert.equal(def.anis.move, `${base}/move.ani`)
  assert.equal(def.anis.damage, `${base}/damage1.ani`)
  assert.equal(def.anis.damage2, `${base}/damage2.ani`)
  assert.equal(def.anis.down, `${base}/down.ani`, 'Action/Down.act（大写 Action/ 路径）')
  assert.equal(def.anis.overturn, `${base}/overturn.ani`)
  assert.equal(def.anis.attack, `${base}/attack1.ani`, 'attack ← [attack action][0] Action/Attack1.act')
  assert.deepEqual(def.attackActionPaths, ['Action/Attack1.act', 'Action/Combo_Attack.act'])
  assert.equal(def.attackActionAnis?.[0], `${base}/attack1.ani`)
  assert.equal((def.warnings ?? []).filter((w: string) => w.startsWith('[mob.anis]')).length, 0)
})

test('t101 回归：goblin（旧式 motion-only）anis 与旧规则完全一致；不读 .act、actions 空、无 [mob.anis] 告警', async () => {
  const cat = makeCatalog()
  const def = await cat.loadMonsterDef(10104)
  assert.ok(def)
  const base = 'monster/goblin/animation_goblin2'
  assert.equal(def.anis.stay, `${base}/stay.ani`)
  assert.equal(def.anis.move, `${base}/move.ani`)
  assert.equal(def.anis.attack, `${base}/attack1.ani`, 'attack ← [attack motion][0] Animation_Goblin2/Attack1.ani（motion 优先）')
  assert.equal(def.anis.damage, `${base}/damage1.ani`)
  assert.equal(def.anis.damage2, `${base}/damage2.ani`)
  assert.equal(def.anis.down, `${base}/down.ani`)
  assert.equal(def.anis.overturn, `${base}/overturn.ani`)
  // 旧式怪：actions 仅含空列表（未出现的行键值字段为 undefined/缺键）
  assert.deepEqual(def.parsed?.actions, { attack: [], etc: [] })
  assert.deepEqual(def.attackActionPaths, [])
  assert.equal((def.warnings ?? []).some((w: string) => w.startsWith('[mob.anis]')), false)
})

test('t101 无任何动画 / .act 缺失 / .act 无 [BASE ANI]：逐怪 [mob.anis] 告警（挂 def.warnings 供 warnOnce 输出）+ dataDiagnostics + 占位兜底（anis 空）', async () => {
  const cat = makeCatalog()
  // 无 * motion / 无 * action
  const none = await cat.loadMonsterDef(10105)
  assert.ok(none)
  assert.equal(none.anis.stay, '')
  assert.equal(none.anis.attack, '')
  const nw = (none.warnings ?? []).find((w: string) => w.startsWith('[mob.anis]'))
  assert.ok(nw, '无动画怪必须逐怪告警（def.warnings 含 [mob.anis]）')
  assert.ok(nw!.includes(SYNTH_NONE) && nw!.includes('无可用动画'), `告警含怪路径与原因：${nw}`)
  // .act 读取失败（Missing.act 不存在且非 .act 缺省 → readPvfText 返回 null? genericAct 会返回合成，改用含 bas 的特殊路径）
  const bad = await cat.loadMonsterDef(10107)
  assert.ok(bad)
  assert.equal(bad.anis.stay, '')
  const bw = (bad.warnings ?? []).filter((w: string) => w.startsWith('[mob.anis]'))
  assert.ok(bw.some((w: string) => w.includes('Action/Bad.act') && w.includes('缺 [MOTION][BASE ANI]')), 'BAD.act 无 BASE ANI → 告警')
  assert.ok(bw.some((w: string) => w.includes('无可用动画')), '最终无动画 → 追加无可用动画告警')
  // 逐怪独立：两条告警文案各自包含该 .mob 路径（warnOnce key 以消息为 key → 每怪不同）
  assert.ok(bw.every((w: string) => w.includes(SYNTH_BAD_ACT)))
  const diags: any[] = cat.dataDiagnostics ?? []
  const d = diags.find((x) => x.code === 'pvf.mob.anis' && x.message.includes(SYNTH_BAD_ACT))
  assert.ok(d && d.level === 'warn', 'dataDiagnostics 记录 warn 级 pvf.mob.anis')
})

test('t101 混合型：motion 优先（stay/move 来自 * motion）；attack motion 缺失 → attack 取 [attack action][0] 的 base；多 attack action 列表保留', async () => {
  const cat = makeCatalog()
  const def = await cat.loadMonsterDef(10108)
  assert.ok(def)
  assert.equal(def.anis.stay, 'monster/t101/animation/stay.ani', 'stay ← [waiting motion]（motion 优先）')
  assert.equal(def.anis.move, 'monster/t101/animation/move.ani')
  assert.equal(def.anis.attack, 'monster/t101/animation/attack.ani', 'attack ← [attack action][0] Action/Attack1.act 的 base ani（motion 缺失时回填；合成夹具 base=Attack.ani）')
  assert.deepEqual(def.attackActionPaths, ['Action/Attack1.act'])
  const att = await cat.loadMonsterDef(10109)
  assert.ok(att)
  assert.equal(att.anis.stay, 'monster/t101/animation/stay.ani')
  assert.equal(att.anis.attack, 'monster/t101/animation/attack.ani')
  assert.deepEqual(att.attackActionPaths, ['Action/Attack.act', 'Action/Attack2.act'])
  assert.deepEqual(att.attackActionAnis, ['monster/t101/animation/attack.ani', 'monster/t101/animation/attack2.ani'])
})
