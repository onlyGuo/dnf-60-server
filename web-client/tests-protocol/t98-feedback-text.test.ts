// t98（GAP-UI-02 / GAP-PICK-02 / GAP-PORTAL-04）：协议失败回包 → 提示文案与状态动作的纯函数测试。
// 覆盖：1:46 背包满 {0,4} / 其它错误码；1:48 {0,19}/{0,22}/其它；1:50 {0,0}/其它；成功路径一律不提示、不触发状态复位。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DROP_ITEM_ERR,
  GET_ITEM_ERR,
  MOVE_MAP_ERR,
  PROTOCOL_FAIL_TOAST_TICKS,
  dropItemResultText,
  getItemResultText,
  moveMapResultText,
  protocolFeedback,
} from '../src/protocol/errorText'

test('t98/t116 1:46 GET_ITEM 失败文案：错误码 4 → 背包已满（可读文案，无错误码后缀）；未知码 → 拾取失败（含错误码）；成功 → null', () => {
  assert.equal(GET_ITEM_ERR.BAG_FULL, 4, 'drops.js:1080 实际回 {0,4}（背包满）')
  const bagFull = getItemResultText(false, 4)
  assert.ok(bagFull && bagFull.includes('背包已满') && bagFull.includes('无法拾取'), `实际：${bagFull}`)
  assert.equal(bagFull, '背包已满，无法拾取', 't116（t109 HINT-ERR-01/07）：已知错误码不再带「（错误码 N）」')
  const other = getItemResultText(false, 7)
  assert.ok(other && other.includes('拾取失败') && other.includes('错误码 7'), `实际：${other}`)
  assert.equal(getItemResultText(true, 0), null, '成功不提示（0:39 已有获得浮字）')
  assert.equal(getItemResultText(true, 4), null, '成功即使 error 字段非 0 也不提示')
  assert.ok((getItemResultText(false, Number.NaN) ?? '').includes('错误码 0'), '非有限错误码归一为 0 且含错误码')
})

test('t98/t116 1:48 MOVE_MAP 失败文案：19 不相邻/不存在；22 当前状态不可换房（无错误码后缀）；未知码通用（带错误码）；成功 → null', () => {
  assert.equal(MOVE_MAP_ERR.NOT_ADJACENT, 19)
  assert.equal(MOVE_MAP_ERR.TOWER_REJECTED, 22)
  const notAdj = moveMapResultText(false, 19)
  assert.ok(notAdj && notAdj.includes('不相邻'), `实际：${notAdj}`)
  assert.equal(notAdj, '无法换房：目标房间不存在或不相邻')
  const rejected = moveMapResultText(false, 22)
  assert.ok(rejected && rejected.includes('当前状态不可换房'), `实际：${rejected}`)
  assert.equal(rejected, '无法换房：当前状态不可换房')
  const other = moveMapResultText(false, 33)
  assert.ok(other && other.includes('换房失败') && other.includes('错误码 33'), `实际：${other}`)
  assert.equal(moveMapResultText(true, 0), null)
  assert.equal(moveMapResultText(true, 19), null)
})

test('t98/t116 1:50 DROP_ITEM 失败文案：{0,0} → 丢弃失败（无错误码后缀）；未知码含错误码；成功 → null', () => {
  assert.equal(DROP_ITEM_ERR.REJECTED, 0)
  assert.equal(dropItemResultText(false, 0), '丢弃失败')
  assert.equal(dropItemResultText(false, 5), '丢弃失败（错误码 5）')
  assert.equal(dropItemResultText(true, 0), null)
  assert.equal(dropItemResultText(true, 5), null)
})

test('t98 protocolFeedback 决策：失败触发提示 + 对应状态动作；成功一律静默且不复位', () => {
  assert.ok(PROTOCOL_FAIL_TOAST_TICKS > 0)
  // 1:46 失败（背包满）：提示 + 复位拾取；不触及换房。
  const g = protocolFeedback('get-item', false, 4)
  assert.equal(g.toast, '背包已满，无法拾取')
  assert.equal(g.resetPickup, true)
  assert.equal(g.clearMoveMapWait, false)
  // 1:46 其它错误码：仍提示 + 复位拾取。
  const g2 = protocolFeedback('get-item', false, 9)
  assert.ok(g2.toast && g2.toast.includes('拾取失败') && g2.toast.includes('错误码 9'))
  assert.equal(g2.resetPickup, true)
  // 1:48 失败：提示 + 清换房等待；不复位拾取。已知码 19/22 无错误码后缀；未知码 99 保底带错误码。
  for (const [code, text] of [[19, '无法换房：目标房间不存在或不相邻'], [22, '无法换房：当前状态不可换房'], [99, '换房失败（错误码 99）']] as const) {
    const m = protocolFeedback('move-map', false, code)
    assert.equal(m.toast, text, `code=${code} 文案`)
    assert.equal(m.resetPickup, false)
    assert.equal(m.clearMoveMapWait, true)
  }
  // 1:50 失败：仅提示，不带状态动作。
  const d = protocolFeedback('drop-item', false, 0)
  assert.equal(d.toast, '丢弃失败')
  assert.equal(d.resetPickup, false)
  assert.equal(d.clearMoveMapWait, false)
  // 成功一律静默、不触发任何状态复位。
  for (const kind of ['get-item', 'move-map', 'drop-item'] as const) {
    const ok = protocolFeedback(kind, true, 0)
    assert.equal(ok.toast, null, `${kind} 成功不提示`)
    assert.equal(ok.resetPickup, false, `${kind} 成功不复位`)
    assert.equal(ok.clearMoveMapWait, false, `${kind} 成功不清换房状态`)
  }
})
