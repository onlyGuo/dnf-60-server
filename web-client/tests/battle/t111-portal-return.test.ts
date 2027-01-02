// t111（t96 §4.5#2/#4/#5；用户「地图的传送门和 PC 客户端不一致」继续修复）：
//  1) 落点：pvfCatalog.computePortalReturnPoint 镜像 Java 服务端 TownCatalog.computeReturn（C# ComputeDungeonReturnFromMap，服务端权威）：
//       midX=(minX+maxX)/2（int 截断）；portalMid=px+pw/2；rx = portalMid>=midX ? px-75 : px+pw+75；ry=py+ph/2；
//       依次夹取 rx<minX+40→minX+40；rx>maxX-40→maxX-40；ry<minY+20→minY+20；ry>maxY-20→maxY-20；无 walk 包围盒→null（Java foundWalk=false）。
//     computePortalSpawn 的回指门分支改用该公式（移除 ±26/±38 与「横向门上下跳」）；dir 3/5 规则 C# 未给 → 沿用旧规则并标 provisional。
//  2) 触发：y±6 自定容差提为 profile `lineA.townPortalTrigger.yTolerancePx`（默认 6 保留现状；0 为 opt-in 严格按门矩形）；
//     触发方式（isMoving 门控 / x∈[p.x,p.x+p.w] / portalCooldownTicks<=0 / 首个命中 break）与 (-1,-1)/(-2,-2) 特判未改。
//  3) 真实 .map 样本：map-mapsample.map.txt 的 [town movable area] 2 行 + [virtual movable area] 2 行（walk 并集）。
// 运行：cd web-client; node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t111-portal-return.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PvfCatalog, computePortalReturnPoint } from '../../src/pvfCatalog.ts'
import { DEFAULT_PHYSICS_PROFILE, parsePhysicsProfile } from '../../src/data/physicsProfile.ts'
import { CH12_PROFILE, CH12_LINEA } from '../../src/data/profileData.ts'

const FIX = (name: string): string => fs.readFileSync(fileURLToPath(new URL('../data-pvf/fixtures/' + name, import.meta.url)), 'utf8')
const SRC_PVF = fs.readFileSync(fileURLToPath(new URL('../../src/pvfCatalog.ts', import.meta.url)), 'utf8').replace(/\r\n/g, '\n')
const SRC_MAIN = fs.readFileSync(fileURLToPath(new URL('../../src/main.ts', import.meta.url)), 'utf8').replace(/\r\n/g, '\n')
const SRC_PROFILE = fs.readFileSync(fileURLToPath(new URL('../../src/data/physicsProfile.ts', import.meta.url)), 'utf8')

/**
 * 独立照抄 Java TownCatalog.computeReturn（L130-182）的参考实现（测试内对照用；不调用产品函数）。
 * Java: int midX=(minX+maxX)/2; int portalMid=px+pw/2; int rx = portalMid>=midX ? px-75 : px+pw+75; int ry=py+ph/2;
 *       夹取 rx∈[minX+40,maxX-40]、ry∈[minY+20,maxY-20]；无 walk 行 → 不写返回点（null）。
 */
function javaComputeReturnRef(
  portal: { x: number; y: number; w: number; h: number },
  rects: Array<{ x: number; y: number; w: number; h: number }>,
): { x: number; y: number } | null {
  if (rects.length === 0) return null
  let minX = Number.MAX_SAFE_INTEGER
  let maxX = Number.MIN_SAFE_INTEGER
  let minY = Number.MAX_SAFE_INTEGER
  let maxY = Number.MIN_SAFE_INTEGER
  for (const r of rects) {
    minX = Math.min(minX, r.x)
    maxX = Math.max(maxX, r.x + r.w)
    minY = Math.min(minY, r.y)
    maxY = Math.max(maxY, r.y + r.h)
  }
  const iDiv = (a: number, b: number): number => Math.trunc(a / b)
  let midX = iDiv(minX + maxX, 2)
  let portalMid = portal.x + iDiv(portal.w, 2)
  let rx = portalMid >= midX ? portal.x - 75 : portal.x + portal.w + 75
  let ry = portal.y + iDiv(portal.h, 2)
  if (rx < minX + 40) rx = minX + 40
  if (rx > maxX - 40) rx = maxX - 40
  if (ry < minY + 20) ry = minY + 20
  if (ry > maxY - 20) ry = maxY - 20
  return { x: rx, y: ry }
}

const RECT = { x: 0, y: 160, w: 1200, h: 300 } // walk 并集 [0,1200]×[160,460]；midX=600；夹取 x∈[40,1160]、y∈[180,440]
const mkPortal = (x: number, y: number, w: number, h: number, tv = 1, ta = 1) => ({ x, y, w, h, targetVillage: tv, targetArea: ta })

test('T111-JAVA-MIRROR：computePortalReturnPoint 与 Java TownCatalog.computeReturn 参考实现在多组门位/包围盒上一致（含负坐标、横向/纵向、夹取）', () => {
  const rectsList: Array<Array<{ x: number; y: number; w: number; h: number }>> = [
    [RECT],
    [{ x: 0, y: 100, w: 1500, h: 300 }, { x: 100, y: 0, w: 1300, h: 500 }],
    [{ x: -500, y: -200, w: 1000, h: 400 }],
    [{ x: 5000, y: 3000, w: 800, h: 600 }, { x: 100, y: 50, w: 900, h: 200 }],
  ]
  const portals = [
    mkPortal(400, 140, 100, 40), // 横向，左半
    mkPortal(700, 140, 100, 40), // 横向，右半
    mkPortal(0, 250, 40, 100), // 纵向，左边界
    mkPortal(1160, 250, 40, 100), // 纵向，右边界
    mkPortal(-200, 150, 100, 40), // 夹取左界
    mkPortal(1400, 150, 100, 40), // 夹取右界
    mkPortal(300, -100, 100, 40), // 夹取上界
    mkPortal(300, 500, 100, 40), // 夹取下界
    mkPortal(10, 455, 100, 99), // 奇数 h → ph/2 截断
  ]
  for (const rects of rectsList) {
    for (const p of portals) {
      assert.deepEqual(computePortalReturnPoint(p, rects), javaComputeReturnRef(p, rects), `mirror mismatch portal=${JSON.stringify(p)} rects=${JSON.stringify(rects)}`)
    }
  }
  // 无 walk 包围盒 → null（Java foundWalk=false → 不写返回点）
  assert.equal(computePortalReturnPoint(mkPortal(400, 140, 100, 40), []), null)
})

test('T111-FORMULA：明确数值（横向/纵向/夹取四边/恰好中点）', () => {
  // 横向门左半：portalMid 450 < midX 600 → rx=400+100+75=575；ry=140+20=160 → clamp minY+20=180 → (575,180)
  assert.deepEqual(computePortalReturnPoint(mkPortal(400, 140, 100, 40), [RECT]), { x: 575, y: 180 })
  // 横向门右半：portalMid 750 >= 600 → rx=700-75=625；ry=180 → (625,180)
  assert.deepEqual(computePortalReturnPoint(mkPortal(700, 140, 100, 40), [RECT]), { x: 625, y: 180 })
  // 恰在 midX：portalMid = 600 → >= → 左减 75
  assert.deepEqual(computePortalReturnPoint(mkPortal(550, 140, 100, 40), [RECT]), { x: 475, y: 180 })
  // 左边界纵向门：portalMid 20 < 600 → rx=0+40+75=115；ry=300 → (115,300)
  assert.deepEqual(computePortalReturnPoint(mkPortal(0, 250, 40, 100), [RECT]), { x: 115, y: 300 })
  // 右边界纵向门：portalMid 1180 >= 600 → rx=1160-75=1085；ry=300 → (1085,300)
  assert.deepEqual(computePortalReturnPoint(mkPortal(1160, 250, 40, 100), [RECT]), { x: 1085, y: 300 })
  // 夹取左界 rx<40 → 40；夹取右界 rx>1160 → 1160；上界 ry<180 → 180；下界 ry>440 → 440
  assert.deepEqual(computePortalReturnPoint(mkPortal(-200, 150, 100, 40), [RECT]), { x: 40, y: 180 })
  assert.deepEqual(computePortalReturnPoint(mkPortal(1400, 150, 100, 40), [RECT]), { x: 1160, y: 180 })
  assert.deepEqual(computePortalReturnPoint(mkPortal(300, -100, 100, 40), [RECT]), { x: 475, y: 180 })
  assert.deepEqual(computePortalReturnPoint(mkPortal(300, 500, 100, 40), [RECT]), { x: 475, y: 440 })
})

/** 构造仅含 computePortalSpawn 所需字段的 LoadedTownMap（对象字面量；PvfCatalog 构造器不访问 res）。 */
function mkDstMap(over: Record<string, unknown>): any {
  return { village: 1, area: 2, width: 1200, portals: [], walkRects: [RECT], ...over }
}
function mkCatalog(towns: Array<[number, any]> = []): PvfCatalog {
  const c = new PvfCatalog({} as any)
  for (const [v, t] of towns) c.towns.set(v, t)
  return c
}

test('T111-SPAWN：computePortalSpawn 回指门分支用 Java computeReturn 公式（无 ±26/±38）；dir 规则沿用旧规则并标 provisional', () => {
  const cat = mkCatalog()
  // 横向门（左半）：(575,180)；w=100 > h*1.4=56 → 横向门 dir=5
  const horiz = cat.computePortalSpawn(mkDstMap({ portals: [mkPortal(400, 140, 100, 40, 1, 1)] }), 1, 1)
  assert.deepEqual(horiz, { x: 575, y: 180, dir: 5 }, '横向门 → Java 公式落点 (575,180)、dir 5')
  // 纵向门（左边界）：(115,300)；门中心在目标图左半 → dir=5（旧规则）
  const left = cat.computePortalSpawn(mkDstMap({ portals: [mkPortal(0, 250, 40, 100, 1, 1)] }), 1, 1)
  assert.deepEqual(left, { x: 115, y: 300, dir: 5 }, '左边界纵向门 → (115,300)、dir 5')
  // 纵向门（右边界）：(1085,300)；门中心在目标图右半 → dir=3（旧规则）
  const right = cat.computePortalSpawn(mkDstMap({ portals: [mkPortal(1160, 250, 40, 100, 1, 1)] }), 1, 1)
  assert.deepEqual(right, { x: 1085, y: 300, dir: 3 }, '右边界纵向门 → (1085,300)、dir 3')
  // 夹取：门在图外 → 夹取到 walk 包围盒内边界
  const clampL = cat.computePortalSpawn(mkDstMap({ portals: [mkPortal(-200, 150, 100, 40, 1, 1)] }), 1, 1)
  assert.deepEqual(clampL, { x: 40, y: 180, dir: 5 })
  // 回指门选择：只对 targetVillage===srcV && targetArea===srcA 的门生效；其他门不命中 → 走 fallback
  const twoP = mkDstMap({ portals: [mkPortal(400, 140, 100, 40, 2, 2), mkPortal(700, 140, 100, 40, 1, 1)] })
  assert.deepEqual(cat.computePortalSpawn(twoP, 1, 1), { x: 625, y: 180, dir: 5 }, '选中指向 (1,1) 的回指门')
  // 回指门存在但目标图无 walkRects → Java foundWalk=false → 不写返回点 → 回落既有 fallback（walkRects[0] 中点/ (474,234)）
  const noWalk = mkDstMap({ portals: [mkPortal(400, 140, 100, 40, 1, 1)], walkRects: [] })
  assert.deepEqual(cat.computePortalSpawn(noWalk, 1, 1), { x: 474, y: 234, dir: 5 }, '无 walkRects 且无 gate 定义 → (474,234)')
})

test('T111-SPAWN-FALLBACK：无回指门时的既有 fallback 链不变（gate 出生点 / walkRects[0] 中点 / (474,234)）', () => {
  const gateTown = { village: 1, name: 't', path: '', gateAreaId: 1, gateX: 474, gateY: 234, areas: [{ areaId: 2, mapPath: '', areaType: 'gate', gateSpawnX: 480, gateSpawnY: 230 }] }
  const normalTown = { village: 1, name: 't', path: '', gateAreaId: 1, gateX: 474, gateY: 234, areas: [{ areaId: 2, mapPath: '', areaType: 'normal', gateSpawnX: 0, gateSpawnY: 0 }] }
  const catGate = mkCatalog([[1, gateTown]])
  assert.deepEqual(catGate.computePortalSpawn(mkDstMap({ portals: [] }), 9, 9), { x: 480, y: 230, dir: 5 }, 'gate 区域 → gateSpawnX/Y')
  const catNormal = mkCatalog([[1, normalTown]])
  assert.deepEqual(catNormal.computePortalSpawn(mkDstMap({ portals: [] }), 9, 9), { x: 180, y: 310, dir: 5 }, 'normal + walkRects[0] → (x+min(180,w*0.5), y+h*0.5)')
  assert.deepEqual(catNormal.computePortalSpawn(mkDstMap({ portals: [], walkRects: [] }), 9, 9), { x: 474, y: 234, dir: 5 }, '无 walkRects → (474,234)')
  // 无 town 定义 + 有 walkRects → walkRects 中点
  assert.deepEqual(mkCatalog().computePortalSpawn(mkDstMap({ portals: [] }), 9, 9), { x: 180, y: 310, dir: 5 })
})

test('T111-REAL-MAP：真实 map-mapsample.map.txt 的 [town movable area] 2 行 + [virtual movable area] 2 行（walk 并集）→ 落点与 Java 参考一致', () => {
  const text = FIX('map-mapsample.map.txt')
  // 从真实 .map 文本读出两节（不依赖 buildTownMap；直接按行解析为 [0..5] / [0..3] 数值）
  // 真实 .map 行尾是 \r\r\n：split 后单行末尾残留 \r，须先 trim() 再剥注释（否则 '//.*$' 因尾部 \r 不匹配）
  const lines = text.split(/\r?\n/).map((l) => l.trim().replace(/\/\/.*$/, '').trim())
  const portals: Array<{ x: number; y: number; w: number; h: number }> = []
  const rects: Array<{ x: number; y: number; w: number; h: number }> = []
  let sec = ''
  for (const l of lines) {
    if (!l) continue
    if (/^\[town movable area\]$/i.test(l)) { sec = 'town'; continue }
    if (/^\[\/town movable area\]$/i.test(l)) { sec = ''; continue }
    if (/^\[virtual movable area\]$/i.test(l)) { sec = 'virt'; continue }
    if (/^\[\/virtual movable area\]$/i.test(l)) { sec = ''; continue }
    const nums = l.split(/\s+/).filter((s) => /^-?\d+$/.test(s)).map((s) => parseInt(s, 10))
    if (sec === 'town' && nums.length >= 6) portals.push({ x: nums[0], y: nums[1], w: nums[2], h: nums[3] })
    else if (sec === 'virt' && nums.length >= 4) rects.push({ x: nums[0], y: nums[1], w: nums[2], h: nums[3] })
  }
  // 真实数据：town movable 2 行（0 30 150 100 1 1 / 300 20 150 100 1 2）；virtual movable 2 行（0 100 1500 300 / 100 0 1300 500）
  assert.deepEqual(portals, [{ x: 0, y: 30, w: 150, h: 100 }, { x: 300, y: 20, w: 150, h: 100 }])
  assert.deepEqual(rects, [{ x: 0, y: 100, w: 1500, h: 300 }, { x: 100, y: 0, w: 1300, h: 500 }])
  // walk 并集：x∈[0,1500]、y∈[0,500] → midX=750；夹取 x∈[40,1460]、y∈[20,480]
  assert.deepEqual(computePortalReturnPoint(portals[0], rects), { x: 225, y: 80 }, '门1：portalMid 75<750 → 0+150+75=225；ry=30+50=80')
  assert.deepEqual(computePortalReturnPoint(portals[1], rects), { x: 525, y: 70 }, '门2：portalMid 375<750 → 300+150+75=525；ry=20+50=70')
  assert.deepEqual(computePortalReturnPoint(portals[0], rects), javaComputeReturnRef(portals[0], rects))
  assert.deepEqual(computePortalReturnPoint(portals[1], rects), javaComputeReturnRef(portals[1], rects))
  // 经 computePortalSpawn（回指门=门1 指向 (1,1)）
  const cat = mkCatalog()
  const dstMap: any = { village: 1, area: 2, width: 1500, portals: [{ ...portals[0], targetVillage: 1, targetArea: 1 }], walkRects: rects }
  assert.deepEqual(cat.computePortalSpawn(dstMap, 1, 1), { x: 225, y: 80, dir: 5 }, 'mapsample 回指门 → (225,80) dir 5')
})

test('T111-TRIGGER-PROFILE：lineA.townPortalTrigger.yTolerancePx 默认 6、可设 0（opt-in）/任意非负数；非法回 6；不改触发方式', () => {
  assert.equal(DEFAULT_PHYSICS_PROFILE.lineA.townPortalTrigger?.yTolerancePx, 6, '默认保留 6（非 PC 实证，[待证]）')
  assert.equal(DEFAULT_PHYSICS_PROFILE.lineA.townPortalTrigger?.provisional, true)
  // JSON 副本可覆盖：0（严格按门矩形）/ 12
  const la0: any = JSON.parse(JSON.stringify(CH12_LINEA))
  la0.townPortalTrigger.yTolerancePx = 0
  const p0 = parsePhysicsProfile(CH12_PROFILE, la0)
  assert.ok(p0.profile)
  assert.equal(p0.profile!.lineA.townPortalTrigger?.yTolerancePx, 0, 'opt-in 0：按门矩形严格触发')
  const la12: any = JSON.parse(JSON.stringify(CH12_LINEA))
  la12.townPortalTrigger.yTolerancePx = 12
  assert.equal(parsePhysicsProfile(CH12_PROFILE, la12).profile!.lineA.townPortalTrigger?.yTolerancePx, 12)
  // 非法（负数/字符串）→ 告警并回默认 6
  const laBad: any = JSON.parse(JSON.stringify(CH12_LINEA))
  laBad.townPortalTrigger.yTolerancePx = -3
  const pBad = parsePhysicsProfile(CH12_PROFILE, laBad)
  assert.equal(pBad.profile!.lineA.townPortalTrigger?.yTolerancePx, 6)
  assert.ok(pBad.warnings.some((w) => w.includes('townPortalTrigger.yTolerancePx') && w.includes('非法')), '非法值告警可见')
  // parse 白名单：physicsProfile.ts 里确实读取 lineA.townPortalTrigger（不是仅类型）
  assert.ok(SRC_PROFILE.includes("la.townPortalTrigger && typeof la.townPortalTrigger === 'object'"))
  // main.ts 使用 profile 值，缺省 6
  assert.ok(SRC_MAIN.includes('const portalTriggerYTol = this.physicsProfile.lineA.townPortalTrigger?.yTolerancePx ?? 6'), 'main.ts：容差取 profile（?? 6）')
  assert.ok(SRC_MAIN.includes('this.selfY >= p.y - portalTriggerYTol && this.selfY <= p.y + p.h + portalTriggerYTol'), '触发矩形：y 用容差变量')
})

test('T111-ANCHOR：pvfCatalog 用 Java computeReturn 公式且移除 ±26/±38；main.ts 触发方式/isMoving 门控/冷却/特殊值未改', () => {
  // pvfCatalog 源码锚点
  assert.ok(SRC_PVF.includes('export function computePortalReturnPoint('), '导出纯函数 computePortalReturnPoint')
  assert.ok(SRC_PVF.includes('const midX = Math.trunc((minX + maxX) / 2)'), 'midX 截断（Java int 除法）')
  assert.ok(SRC_PVF.includes('const portalMid = portal.x + Math.trunc(portal.w / 2)'), 'portalMid')
  assert.ok(SRC_PVF.includes('let rx = portalMid >= midX ? portal.x - 75 : portal.x + portal.w + 75'), 'rx 分支 ±75')
  assert.ok(SRC_PVF.includes('let ry = portal.y + Math.trunc(portal.h / 2)'), 'ry = py + ph/2')
  assert.ok(SRC_PVF.includes('if (rx < minX + 40) rx = minX + 40'))
  assert.ok(SRC_PVF.includes('if (rx > maxX - 40) rx = maxX - 40'))
  assert.ok(SRC_PVF.includes('if (ry < minY + 20) ry = minY + 20'))
  assert.ok(SRC_PVF.includes('if (ry > maxY - 20) ry = maxY - 20'))
  assert.ok(SRC_PVF.includes('const pt = computePortalReturnPoint(recip, dstMap.walkRects)'), 'computePortalSpawn 回指门分支用 Java 公式')
  assert.ok(!SRC_PVF.includes('recip.y + recip.h + 26') && !SRC_PVF.includes('recip.y - 26'), '旧 ±26 已移除')
  assert.ok(!SRC_PVF.includes('recip.x + recip.w + 38') && !SRC_PVF.includes('recip.x - 38'), '旧 ±38 已移除')
  assert.ok(!SRC_PVF.includes('hitsPortal(recip'), '旧 hitsPortal 分支已移除')
  // main.ts：触发方式未改（在 isMoving 块内；portalCooldownTicks<=0；map.portals 循环；首个命中 break；triggerAreaPortal(p.targetVillage,p.targetArea)）
  const ifMovingPos = SRC_MAIN.indexOf('if (isMoving) {')
  const triggerPos = SRC_MAIN.indexOf('const portalTriggerYTol = this.physicsProfile.lineA.townPortalTrigger?.yTolerancePx ?? 6')
  const elsePos = SRC_MAIN.indexOf('} else {\n      this.selfMotion = \'rest\'', triggerPos)
  assert.ok(ifMovingPos >= 0 && triggerPos > ifMovingPos && elsePos > triggerPos, '触发块仍在 if (isMoving) { ... } else { rest } 内（isMoving 门控保留，待证）')
  assert.ok(SRC_MAIN.includes('if (this.portalCooldownTicks <= 0) {'), '冷却门控（portalCooldownTicks<=0）保留')
  assert.ok(SRC_MAIN.includes('for (const p of map.portals) {'), '仍遍历 map.portals')
  assert.ok(SRC_MAIN.includes('this.selfX >= p.x && this.selfX <= p.x + p.w'), 'X 范围不变（[p.x, p.x+p.w]）')
  assert.ok(SRC_MAIN.includes('void this.triggerAreaPortal(p.targetVillage, p.targetArea)'), '触发仍调用 triggerAreaPortal(p.targetVillage,p.targetArea)')
  assert.ok(SRC_MAIN.includes('if (targetVillage === -2 && targetArea === -2) {'), '公会 (-2,-2) 特判保留')
  assert.ok(SRC_MAIN.includes('if (targetVillage === -1 && targetArea === -1) {'), '地下城入口 (-1,-1) 特判保留')
  assert.ok(SRC_MAIN.includes('this.selfX += this.selfX < midX ? 22 : -22'), '(-1,-1) 内推 22px 保留（未改）')
  assert.ok(SRC_MAIN.includes('this.portalCooldownTicks = 45'), '切图冷却 45 保留')
})