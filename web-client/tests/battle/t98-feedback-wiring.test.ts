// t98（GAP-UI-02 / GAP-PICK-02 / GAP-PORTAL-04）：失败回包接线 + 拾取状态复位 + 换房失败守卫 的行为与源码锚点测试。
//  - 1:46 GET_ITEM：失败（例如错误码 4 背包满）→ 提示 + 复位最近在途拾取请求的 drop.pickedSent=false（可再拾）；
//  - 1:48 MOVE_MAP：失败（19/22）→ 提示 + 门冷却清零并设「须离开门区才可重试」守卫（避免站在门口每 tick 重发/刷 toast）；
//  - 1:50 DROP_ITEM：失败 → 提示；成功路径静默；
//  - main.ts bindProtocolCallbacks 注册了 onGetItemResult/onMoveMapResult/onDropItemResult/onDropItem（此前全仓 0 注册 → 失败静默）。
// 运行：cd web-client; node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t98-feedback-wiring.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PvfDungeonEngine } from '../../src/dungeonEngine.ts'
import { DEFAULT_PHYSICS_PROFILE } from '../../src/data/physicsProfile.ts'
import {
  GET_ITEM_ERR,
  MOVE_MAP_ERR,
  protocolFeedback,
  type ProtocolFeedback,
} from '../../src/protocol/errorText.ts'

const SRC_ENGINE = fs.readFileSync(fileURLToPath(new URL('../../src/dungeonEngine.ts', import.meta.url)), 'utf8')
const SRC_MAIN = fs.readFileSync(fileURLToPath(new URL('../../src/main.ts', import.meta.url)), 'utf8')

function makeEngine(): { engine: any; sent: { getItem: number[]; moveMap: [number, number][] }; restore: () => void } {
  const origWarn = console.warn
  console.warn = () => {}
  const sent = { getItem: [] as number[], moveMap: [] as [number, number][] }
  const client: any = {
    sendGetItem: (objId: number) => sent.getItem.push(objId),
    sendMoveMap: (x: number, y: number) => sent.moveMap.push([x, y]),
  }
  const tooltip: any = { peekItem: () => ({ name: '测试物品' }) }
  const engine = new PvfDungeonEngine({} as any, {} as any, {} as any, {} as any, tooltip, {} as any, client, DEFAULT_PHYSICS_PROFILE) as any
  return { engine, sent, restore: () => (console.warn = origWarn) }
}

function drop(objId: number, pickedSent: boolean, itemId = 1001): any {
  return { objId, itemId, count: 1, x: 100, y: 120, z: 0, vz: 0, pickedSent }
}

test('t98 引擎 resetPickup：在途请求按 FIFO 复位；resetPickup(objId) 精准复位；队列空后返回 false', () => {
  const h = makeEngine()
  try {
    h.engine.drops = [drop(101, true), drop(102, true)]
    h.engine.notePickupRequest(101)
    h.engine.notePickupRequest(102)
    assert.equal(h.engine.resetPickup(), true, '第一次失败复位队首 101')
    assert.equal(h.engine.drops[0].pickedSent, false, '101 已复位为 false（可再次拾取）')
    assert.equal(h.engine.drops[1].pickedSent, true, '102 尚未失败保持 true')
    assert.equal(h.engine.resetPickup(), true, '第二次失败复位 102')
    assert.equal(h.engine.drops[1].pickedSent, false)
    assert.equal(h.engine.resetPickup(), false, '队列已空 → 不再复位')
    // 精准复位指定 objId
    h.engine.drops = [drop(201, true), drop(202, true)]
    h.engine.notePickupRequest(201)
    h.engine.notePickupRequest(202)
    assert.equal(h.engine.resetPickup(202), true)
    assert.equal(h.engine.drops[1].pickedSent, false, '仅 202 被复位')
    assert.equal(h.engine.drops[0].pickedSent, true, '201 保持 true')
    assert.equal(h.engine.resetPickup(), true, '队列仍含 201 → 无参复位可复位 201')
    assert.equal(h.engine.drops[0].pickedSent, false)
  } finally {
    h.restore()
  }
})

test('t98 引擎 0:39 成功（onItemPickedUpPacket）移出在途队列与地面掉落；之后失败复位不会误伤其它请求', () => {
  const h = makeEngine()
  try {
    h.engine.drops = [drop(301, true), drop(302, true), drop(303, true)]
    h.engine.notePickupRequest(301)
    h.engine.notePickupRequest(302)
    h.engine.notePickupRequest(303)
    // 301 成功：0:39 到达 → 从 drops 移除并移出队列
    h.engine.onItemPickedUpPacket(301, false, 0)
    assert.deepEqual(h.engine.drops.map((d: any) => d.objId), [302, 303])
    // 队首现在是 302 → 失败复位 302 而非 303
    assert.equal(h.engine.resetPickup(), true)
    const m = new Map(h.engine.drops.map((d: any) => [d.objId, d.pickedSent]))
    assert.equal(m.get(302), false, '302 复位')
    assert.equal(m.get(303), true, '303 仍保持 true')
    // 队列中对象已被移出 drops（如换房清空）→ 跳过不崩，返回 false
    h.engine.drops = []
    h.engine.notePickupRequest(999)
    assert.equal(h.engine.resetPickup(), false)
  } finally {
    h.restore()
  }
})

test('t98/t116 模拟 main.ts onGetItemResult(false,4)：提示「背包已满，无法拾取」并复位 pickedSent（随后可再拾）；成功静默', () => {
  const h = makeEngine()
  try {
    // 模拟玩家点击/自动拾取一个物品：pickedSent=true 且进入在途队列（三条路径均调用 notePickupRequest）
    h.engine.drops = [drop(401, true, 1234)]
    h.engine.notePickupRequest(401)
    // 与 main.ts 回调相同的决策（protocolFeedback('get-item', ok, err)）
    const fb: ProtocolFeedback = protocolFeedback('get-item', false, GET_ITEM_ERR.BAG_FULL)
    assert.equal(fb.toast, '背包已满，无法拾取', 't116：已知错误码不再带「（错误码 N）」')
    assert.equal(fb.resetPickup, true)
    if (fb.resetPickup) h.engine.resetPickup()
    assert.equal(h.engine.drops[0].pickedSent, false, '失败回包后 pickedSent 复位（服务端保留地面掉落，可再拾）')
    // 再拾成功：成功回包不产生提示、不触发复位（0:39 负责移除）
    const ok = protocolFeedback('get-item', true, 0)
    assert.equal(ok.toast, null)
    assert.equal(ok.resetPickup, false)
    h.engine.notePickupRequest(401)
    h.engine.onItemPickedUpPacket(401, false, 0)
    assert.equal(h.engine.drops.length, 0)
  } finally {
    h.restore()
  }
})

test('t98 引擎 onMoveMapFailed：清门冷却 + 置 doorRetryBlocked；仍站门区不重发 1:48，离开门区后再进可重新发送', () => {
  const h = makeEngine()
  try {
    // 构造一个「右侧门」放置，玩家站在门区（hitX ±46 / hitY ±46）
    h.engine.getRoomPathGatePlacements = () => [{ isDoor: true, side: 'right', x: 100, y: 50, nx: 2, ny: 1 }]
    h.engine.px = 100
    h.engine.py = 50
    // 正常发送：roomDoorCooldownTicks=60，sendMoveMap 一次
    h.engine.roomDoorCooldownTicks = 0
    h.engine.checkOpenDoorPortal()
    assert.equal(h.sent.moveMap.length, 1)
    assert.deepEqual(h.sent.moveMap[0], [2, 1])
    assert.equal(h.engine.roomDoorCooldownTicks, 60)
    // 服务端回 1:48 {0,19} → main.ts 调 onMoveMapFailed()：冷却清零 + 置「离开门区才可重试」守卫
    h.engine.onMoveMapFailed()
    assert.equal(h.engine.roomDoorCooldownTicks, 0)
    assert.equal(h.engine.doorRetryBlocked, true)
    // 玩家仍在门区：checkOpenDoorPortal 不再发送（否则每 tick 重发+每次失败 toast 刷屏）
    for (let i = 0; i < 5; i++) h.engine.checkOpenDoorPortal()
    assert.equal(h.sent.moveMap.length, 1, '失败后仍在门区不自动重发')
    // 玩家离开门区：checkOpenDoorPortal 解除守卫
    h.engine.px = 500
    h.engine.py = 500
    h.engine.checkOpenDoorPortal()
    assert.equal(h.engine.doorRetryBlocked, false, '离开门区后解除重试守卫')
    assert.equal(h.sent.moveMap.length, 1, '离开门区本身不发送')
    // 重新进入门区：允许再次发送（cooldown=0）
    h.engine.px = 100
    h.engine.py = 50
    h.engine.checkOpenDoorPortal()
    assert.equal(h.sent.moveMap.length, 2, '重新进入门区可再次请求换房')
    assert.equal(h.engine.roomDoorCooldownTicks, 60)
    // 换房成功后进入 onDungeonRoom 路径会在新房间复位守卫（源码锚点校验）
  } finally {
    h.restore()
  }
})

test('t98 源码锚点：main.ts 注册 4 个回调并消费 protocolFeedback；dungeonEngine 三条拾取发送路径都登记 notePickupRequest', () => {
  // main.ts 回调注册（bindProtocolCallbacks 的 callbacks 对象内）
  const bindPos = SRC_MAIN.indexOf('private bindProtocolCallbacks')
  assert.ok(bindPos > 0)
  for (const key of ['onGetItemResult:', 'onMoveMapResult:', 'onDropItemResult:', 'onDropItem:']) {
    const i = SRC_MAIN.indexOf(key)
    assert.ok(i > bindPos, `main.ts 应在 bindProtocolCallbacks 内注册 ${key}（此前全仓 0 注册 → 失败静默）`)
  }
  assert.ok(SRC_MAIN.includes("protocolFeedback('get-item', ok, err)"), 'onGetItemResult 应调用 protocolFeedback(get-item)')
  assert.ok(SRC_MAIN.includes("protocolFeedback('move-map', ok, err)"), 'onMoveMapResult 应调用 protocolFeedback(move-map)')
  assert.ok(SRC_MAIN.includes("protocolFeedback('drop-item', ok, err)"), 'onDropItemResult 应调用 protocolFeedback(drop-item)')
  assert.ok(/if \(fb\.resetPickup\) this\.dungeon\.resetPickup\(\)/.test(SRC_MAIN), '失败回调应调用 dungeon.resetPickup()')
  assert.ok(/if \(fb\.clearMoveMapWait\) this\.dungeon\.onMoveMapFailed\(\)/.test(SRC_MAIN), '换房失败回调应调用 dungeon.onMoveMapFailed()')
  assert.ok(/if \(fb\.toast\) this\.showToast\(fb\.toast, PROTOCOL_FAIL_TOAST_TICKS\)/.test(SRC_MAIN), '失败回包应 showToast 文案')
  // 点击拾取路径：设置 pickedSent 后登记在途请求再发送（与金币自动/X 键共用 FIFO 队列）
  const clickBlock = SRC_MAIN.slice(SRC_MAIN.indexOf("id.startsWith('dg:pickup:')"), SRC_MAIN.indexOf("id.startsWith('dg:pickup:')") + 420)
  assert.ok(clickBlock.includes('drop.pickedSent = true'))
  assert.ok(clickBlock.includes('this.dungeon.notePickupRequest(drop.objId)'), '点击拾取应调用 notePickupRequest')
  assert.ok(clickBlock.indexOf('notePickupRequest') < clickBlock.indexOf('this.client.sendGetItem(drop.objId'), 'notePickupRequest 应在 sendGetItem 之前')
  // dungeonEngine 两条自动路径同样登记
  assert.ok(SRC_ENGINE.includes('this.notePickupRequest(d.objId)'), '金币 44px 自动拾取应调用 notePickupRequest')
  assert.ok(SRC_ENGINE.includes('this.notePickupRequest(nearDrop.objId)'), 'X 键 54px 拾取应调用 notePickupRequest')
  assert.ok(/this\.notePickupRequest\(d\.objId\)\s*\n\s*this\.client\.sendGetItem\(d\.objId/.test(SRC_ENGINE), '金币自动：notePickupRequest 在 sendGetItem 之前')
  assert.ok(/this\.notePickupRequest\(nearDrop\.objId\)\s*\n\s*this\.client\.sendGetItem\(nearDrop\.objId/.test(SRC_ENGINE), 'X 键：notePickupRequest 在 sendGetItem 之前')
  // 失败守卫与换房状态
  assert.ok(SRC_ENGINE.includes('if (this.doorRetryBlocked) return'), '换房失败后仍在门区不重发')
  assert.ok(SRC_ENGINE.includes('this.doorRetryBlocked = false'), '离开门区/进入新房间时解除守卫')
  assert.ok(SRC_ENGINE.includes('onMoveMapFailed(): void'), 'dungeonEngine 暴露 onMoveMapFailed()')
  // 1:46/1:48/1:50 的解析端保持（a12Client / dispatch）
  const a12 = fs.readFileSync(fileURLToPath(new URL('../../src/a12Client.ts', import.meta.url)), 'utf8')
  assert.ok(a12.includes('cb.onGetItemResult?.(ok, ok ? 0 : r.u8())'))
  assert.ok(a12.includes('cb.onMoveMapResult?.(ok, ok ? 0 : r.u8())'))
  const dispatch = fs.readFileSync(fileURLToPath(new URL('../../src/protocol/dispatch.ts', import.meta.url)), 'utf8')
  assert.ok(dispatch.includes('cb.onDropItemResult?.(false, r.u8(), 0, 0, 0)'))
})

test('t98/t116 换房失败（19/22）可读提示文案（无错误码后缀），且不误触发拾取复位；drop-item 失败提示不触发任何复位', () => {
  for (const [code, expect] of [
    [MOVE_MAP_ERR.NOT_ADJACENT, '不相邻'],
    [MOVE_MAP_ERR.TOWER_REJECTED, '当前状态不可换房'],
  ] as const) {
    const m = protocolFeedback('move-map', false, code)
    assert.ok(m.toast && m.toast.includes('无法换房') && m.toast.includes(expect), `文案：${m.toast}`)
    assert.ok(m.toast && !m.toast.includes('错误码'), 't116：已知错误码不直出')
    assert.equal(m.resetPickup, false)
    assert.equal(m.clearMoveMapWait, true)
  }
  const d = protocolFeedback('drop-item', false, 0)
  assert.equal(d.toast, '丢弃失败')
  assert.equal(d.resetPickup, false)
  assert.equal(d.clearMoveMapWait, false)
  // 成功路径（三个回调）全部不产生提示与状态动作
  for (const kind of ['get-item', 'move-map', 'drop-item'] as const) {
    const ok = protocolFeedback(kind, true, 0)
    assert.equal(ok.toast, null)
    assert.equal(ok.resetPickup, false)
    assert.equal(ok.clearMoveMapWait, false)
  }
})
