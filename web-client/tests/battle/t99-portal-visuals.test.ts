// t99（用户 #5「地图传送门和 PC 不一致」）PVF 已证实部分：
//  1) portals 只来自 .map `[town movable area]`（6 数 x y w h targetVillage targetArea；全 PVF 57 图 149 行）；
//     `[guild agit entrance info]` 是公会内部返回点（11 行：8 行与本图门重复、3 行 guild-only `30 229 30 40 8 0` 在 guildagit_b|s|h0.map）→
//     不进入 portals（t96 §4.1/§4.4/§4.5#3）。
//  2) main.ts 自绘脉冲条（8px）与浮动「→ 目标名」（getPortalTargetLabel）默认关闭（TOWN_PORTAL_DEBUG_MARKERS=false）——
//     PC 无此 UI；门外观 = 地图 [animation] 的 GatePillar/GatePillarLight/GateLight1/GateBack/GateOutLight/Gate03/04 动画（t96 §4.2/§4.4/§4.5#1）。
//  3) t99 当时不改触发、落点、冷却、特殊值 (-1,-1)/(-2,-2)；t111 起触发 Y 容差 (lineA.townPortalTrigger.yTolerancePx，默认 6)
//     与落点 (computePortalSpawn → Java computeReturn 等价) 已按 t96 §4.5#2/#4 对齐（见 docs/verify/t111-portal-return.md），
//     冷却/特殊值/isMoving 门控未改；本文件 155-162 行断言已同步为 t111 口径。
// 运行：cd web-client; node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t99-portal-visuals.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PvfCatalog } from '../../src/pvfCatalog.ts'

const FIX = (name: string): string => fs.readFileSync(fileURLToPath(new URL('../data-pvf/fixtures/' + name, import.meta.url)), 'utf8')
const SRC_MAIN = fs.readFileSync(fileURLToPath(new URL('../../src/main.ts', import.meta.url)), 'utf8')
const SRC_PVF = fs.readFileSync(fileURLToPath(new URL('../../src/pvfCatalog.ts', import.meta.url)), 'utf8')

/** 合成 .map 文本：town movable area 3 行（含 -2,-2 公会门、-1,-1 地下城入口、正数城镇门）+ guild agit entrance info 2 行
 *  （1 行与 town movable area 的 -2,-2 行重复、1 行 guild-only 30 229 30 40 8 0）+ 门动画（[close]/[normal]/[closeback]）。 */
const SYNTH_MAP = [
  '[map name] `T99 Test Map`',
  '[town movable area]',
  '1 230 19 195 2 6',
  '839 454 100 40 2 1',
  '60 100 30 30 -2 -2',
  '[/town movable area]',
  '[guild agit entrance info]',
  '60 100 30 30 -2 -2',
  '30 229 30 40 8 0',
  '[/guild agit entrance info]',
  '[virtual movable area]',
  '0 100 900 300',
  '[/virtual movable area]',
  '[animation]',
  '`Animation/GatePillar.ani` `[close]` 100 200 0',
  '`Animation/GateLight1.ani` `[normal]` 469 -119 0',
  '`Animation/GateBack.ani` `[closeback]` 0 0 0',
  '[/animation]',
  '',
].join('\n')

function makeCatalog(mapPath: string, text: string): any {
  const res: any = {
    readPvfText: async (p: string) => (p === mapPath ? text : null),
    readPvfTexts: async () => new Map(),
    readAnis: async () => new Map(),
    loadImg: async () => null,
    getCachedAni: () => undefined,
  }
  return new PvfCatalog(res)
}

function townDefFor(mapPath: string): any {
  return {
    village: 1,
    name: 't99-test',
    path: 'town/t99.twn',
    gateAreaId: 0,
    gateX: 474,
    gateY: 234,
    areas: [{ areaId: 0, mapPath, areaType: 'normal', gateSpawnX: 474, gateSpawnY: 234 }],
  }
}

test('T99-PORTALS：portals 只收 [town movable area]；[guild agit entrance info] 的 guild-only 行（30 229 30 40 8 0）不进 portals（t96 §4.1/§4.5#3）', async () => {
  const mapPath = 'map/t99/test.map'
  const cat = makeCatalog(mapPath, SYNTH_MAP)
  const town = townDefFor(mapPath)
  const map = await cat.buildTownMap(town, town.areas[0])
  // town movable area 3 行全收（含 -2,-2 公会门、-1,-1 地下城入口、正数城镇门）
  assert.equal(map.portals.length, 3, `portals 只来自 [town movable area]（3 行），实际 ${map.portals.length}`)
  assert.deepEqual(
    map.portals.map((p: any) => [p.x, p.y, p.w, p.h, p.targetVillage, p.targetArea]),
    [
      [1, 230, 19, 195, 2, 6],
      [839, 454, 100, 40, 2, 1],
      [60, 100, 30, 30, -2, -2],
    ],
    'portals = [town movable area] 原始 6 数（x y w h targetVillage targetArea）',
  )
  // guild-only 行不进 portals（targetVillage=8/targetArea=0 的 30 229 30 40）
  assert.equal(
    map.portals.some((p: any) => p.x === 30 && p.y === 229 && p.targetVillage === 8 && p.targetArea === 0),
    false,
    'guild-only 行 30 229 30 40 8 0 不进 portals',
  )
  // 与 [town movable area] 重复的 guild 行（60 100 30 30 -2 -2）仍保留（来自 town movable area；仅 1 份）
  assert.equal(
    map.portals.filter((p: any) => p.x === 60 && p.y === 100 && p.targetVillage === -2 && p.targetArea === -2).length,
    1,
    '与 [town movable area] 重复的 -2,-2 行保留且去重为 1 份',
  )
  // 源码锚点：portals.push 只在 [town movable area] 分支；[guild agit entrance info] 分支为忽略
  const secBranch = SRC_PVF.slice(SRC_PVF.indexOf("} else if (sec === '[town movable area]') {"), SRC_PVF.indexOf("} else if (sec === '[virtual movable area]') {"))
  assert.ok(secBranch.includes('portals.push({'), 'portals.push 在 [town movable area] 分支内')
  assert.ok(secBranch.includes("} else if (sec === '[guild agit entrance info]') {"), '[guild agit entrance info] 分支存在')
  const guildBranch = secBranch.slice(secBranch.indexOf("} else if (sec === '[guild agit entrance info]') {"))
  assert.equal(guildBranch.includes('portals.push('), false, '[guild agit entrance info] 分支不 push portals')
})

test('T99-PORTALS：真实 fixture sample/mapsample.map（含 2 行 [town movable area]）→ portals 2 行，内容与 PVF 6 数一致（0 30 150 100 1 1 / 300 20 150 100 1 2）', async () => {
  const mapPath = 'sample/mapsample.map'
  const cat = makeCatalog(mapPath, FIX('map-mapsample.map.txt'))
  const town = townDefFor(mapPath)
  const map = await cat.buildTownMap(town, town.areas[0])
  assert.deepEqual(
    map.portals.map((p: any) => [p.x, p.y, p.w, p.h, p.targetVillage, p.targetArea]),
    [
      [0, 30, 150, 100, 1, 1],
      [300, 20, 150, 100, 1, 2],
    ],
    'mapsample [town movable area] 2 行 → portals 2 行',
  )
})

test('T99-PORTALS：PVF 门动画绘制不受影响 —— [animation] 的 close/closeback/normal 层解析保留；main.ts 的 [closeback]/[bottom] 与 [close] 层 drawAniAt 循环仍在', async () => {
  const mapPath = 'map/t99/test.map'
  const cat = makeCatalog(mapPath, SYNTH_MAP)
  const town = townDefFor(mapPath)
  const map = await cat.buildTownMap(town, town.areas[0])
  const byLayer = (layer: string) => map.anims.filter((a: any) => a.layer === layer).map((a: any) => a.aniPath.split('/').pop())
  // aniPath 经 resolveMapSubPath → normalizePvfPath（小写化）；按小写比较
  assert.deepEqual(byLayer('close'), ['gatepillar.ani'], '[close] 层 GatePillar.ani 保留（normalize 小写）')
  assert.deepEqual(byLayer('normal'), ['gatelight1.ani'], '[normal] 层 GateLight1.ani 保留（normalize 小写）')
  assert.deepEqual(byLayer('closeback'), ['gateback.ani'], '[closeback] 层 GateBack.ani 保留（normalize 小写）')
  // main.ts：地图动画层绘制循环未动、不受 debug 开关影响（t96 §4.2/§4.4）
  assert.ok(SRC_MAIN.includes("for (const layerName of ['closeback', 'bottom'] as const)"), '[closeback]/[bottom] 层绘制循环保留')
  assert.ok(SRC_MAIN.includes("if (a.layer !== 'close') continue"), '[close] 层（GatePillar/GatePillarLight 等）绘制保留')
  assert.ok(SRC_MAIN.includes('this.catalog.drawAniAt(r, a.aniPath, a.x - cx, a.y - a.z - cy, this.elapsedMs)'), 'map.anims 的 drawAniAt 未被关闭')
})

test('T99-MARKERS：main.ts 自绘脉冲条/浮动「→ 目标名」默认关闭（TOWN_PORTAL_DEBUG_MARKERS=false）；getPortalTargetLabel 仅 debug 分支调用；触发/落点逻辑未改', () => {
  assert.ok(SRC_MAIN.includes('const TOWN_PORTAL_DEBUG_MARKERS = false'), 'TOWN_PORTAL_DEBUG_MARKERS 默认 false')
  const ifPos = SRC_MAIN.indexOf('if (TOWN_PORTAL_DEBUG_MARKERS) {')
  assert.ok(ifPos > 0, '脉冲条/标签块在 if (TOWN_PORTAL_DEBUG_MARKERS) 内')
  // 找匹配的右括号，截取 debug 块
  let depth = 0
  let endPos = -1
  for (let i = ifPos; i < SRC_MAIN.length; i++) {
    const ch = SRC_MAIN[i]
    if (ch === '{') depth++
    else if (ch === '}') { depth--; if (depth === 0) { endPos = i; break } }
  }
  assert.ok(endPos > ifPos, 'debug 块括号闭合')
  const block = SRC_MAIN.slice(ifPos, endPos + 1)
  assert.ok(block.includes('const pulse = 0.32 + 0.22 * Math.sin(this.elapsedMs * 0.005)'), '8px 脉冲条绘制在 debug 块内')
  assert.ok(block.includes('this.text.drawText(`→ ${label}`'), '浮动「→ 目标名」绘制在 debug 块内')
  assert.ok(block.includes('this.getPortalTargetLabel(p.targetVillage, p.targetArea)'), 'getPortalTargetLabel 调用在 debug 块内')
  // 默认路径不得调用 getPortalTargetLabel：全文件 `this.getPortalTargetLabel(` 仅出现在 debug 块内
  const callCount = (SRC_MAIN.match(/this\.getPortalTargetLabel\(/g) ?? []).length
  assert.equal(callCount, 1, 'this.getPortalTargetLabel( 全文件仅 1 处调用（在 debug 块内）')
  const callPos = SRC_MAIN.indexOf('this.getPortalTargetLabel(')
  assert.ok(callPos > ifPos && callPos < endPos, '唯一调用位于 debug 块内 → 默认 false 时不调用')
  // 触发/落点/冷却逻辑未改（仍按 map.portals 触发；特殊值 -1/-2 特判仍在）
  assert.ok(SRC_MAIN.includes('if (this.this.portalCooldownTicks <= 0) {') === false)
  assert.ok(SRC_MAIN.includes('if (this.portalCooldownTicks <= 0) {'), '触发门循环仍在 portalCooldownTicks<=0 内')
  assert.ok(SRC_MAIN.includes('void this.triggerAreaPortal(p.targetVillage, p.targetArea)'), '触发仍调用 triggerAreaPortal(p.targetVillage,p.targetArea)')
  assert.ok(SRC_MAIN.includes('if (targetVillage === -2 && targetArea === -2) {'), '公会 (-2,-2) 特判保留')
  assert.ok(SRC_MAIN.includes('if (targetVillage === -1 && targetArea === -1) {'), '地下城入口 (-1,-1) 特判保留')
  // t111：y±6 自定容差提为 profile 变量（默认 6）；触发方式/冷却/特殊值未改
  assert.ok(SRC_MAIN.includes('const portalTriggerYTol = this.physicsProfile.lineA.townPortalTrigger?.yTolerancePx ?? 6'), 't111：触发 Y 容差来自 lineA.townPortalTrigger（缺省 6）')
  assert.ok(SRC_MAIN.includes('this.selfY >= p.y - portalTriggerYTol && this.selfY <= p.y + p.h + portalTriggerYTol'), '触发矩形：Y 容差用 profile 变量（默认 6）')
})