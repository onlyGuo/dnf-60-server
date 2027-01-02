// t116（t109 HINT-TOAST-01）：showToast 队列化测试。
//  - 纯逻辑（src/hints/toastQueue.ts）：FIFO 依次显示（后写不再覆盖前写）、按 durationTicks 计时、当前项归零弹出下一条；
//    同文案去重（当前项刷新时长 / 排队重复忽略）、dedupe=false 可关；maxQueue 上限丢弃最旧并计数 dropped；空文案忽略；
//    非法时长归一 DEFAULT_TOAST_TICKS=180；toastCurrentText/Ticks 供 main 镜像。
//  - main.ts 源码接线锚点：showToast 走 enqueueToast、fixedStep 走 tickToastQueue、字段 toastQueue 存在；渲染仍用 statusToast/statusToastTimer。
// 运行：cd web-client; node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t116ToastQueue.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  DEFAULT_TOAST_MAX_QUEUE,
  DEFAULT_TOAST_TICKS,
  createToastQueue,
  enqueueToast,
  tickToastQueue,
  toastCurrentText,
  toastCurrentTicks,
} from '../../src/hints/toastQueue.ts'

test('t116 默认值：createToastQueue 为空队列；DEFAULT_TOAST_TICKS=180（沿用既有 main 默认 @60Hz）；上限 8', () => {
  const s = createToastQueue()
  assert.equal(s.current, null)
  assert.deepEqual(s.queue, [])
  assert.equal(s.dropped, 0)
  assert.equal(toastCurrentText(s), '', '无当前项 → 空串（不显示）')
  assert.equal(toastCurrentTicks(s), 0)
  assert.equal(DEFAULT_TOAST_TICKS, 180)
  assert.equal(DEFAULT_TOAST_MAX_QUEUE, 8)
})

test('t116 FIFO：多条 toast 依次显示，不再后写覆盖前写；当前项按 durationTicks 倒计时，归零弹出下一条', () => {
  let s = createToastQueue()
  s = enqueueToast(s, 'A', 2)
  assert.equal(s.current?.text, 'A')
  assert.equal(s.current?.remaining, 2)
  assert.equal(toastCurrentText(s), 'A')
  assert.equal(toastCurrentTicks(s), 2)
  // 第二条入队：不覆盖当前显示项，进入 queue
  s = enqueueToast(s, 'B', 2)
  assert.equal(s.current?.text, 'A', '后写的 B 不覆盖正在显示的 A')
  assert.deepEqual(s.queue.map((q) => q.text), ['B'])
  assert.equal(toastCurrentTicks(s), 2, '当前项剩余时长不受入队影响')
  // 第 1 帧：A 剩余 1
  s = tickToastQueue(s)
  assert.equal(s.current?.text, 'A')
  assert.equal(s.current?.remaining, 1)
  // 第 2 帧：A 归零 → 弹出 B 立即显示（B 满时长 2）
  s = tickToastQueue(s)
  assert.equal(s.current?.text, 'B')
  assert.equal(s.current?.remaining, 2)
  assert.equal(s.queue.length, 0)
  // 第 3 帧：B 剩余 1；第 4 帧：B 归零 → 无当前项
  s = tickToastQueue(s)
  assert.equal(s.current?.remaining, 1)
  s = tickToastQueue(s)
  assert.equal(s.current, null)
  assert.equal(toastCurrentText(s), '')
  assert.equal(toastCurrentTicks(s), 0)
  // 空队列 tick 不改变状态（同一引用）
  assert.equal(tickToastQueue(s), s)
})

test('t116 三条排队顺序：A→B→C 严格 FIFO（每条 durationTicks=1 时逐帧切换）', () => {
  let s = createToastQueue()
  s = enqueueToast(s, 'A', 1)
  s = enqueueToast(s, 'B', 1)
  s = enqueueToast(s, 'C', 1)
  assert.deepEqual(s.queue.map((q) => q.text), ['B', 'C'])
  const seen: string[] = []
  for (let i = 0; i < 6; i++) {
    const t = toastCurrentText(s)
    if (t) seen.push(t)
    s = tickToastQueue(s)
  }
  assert.deepEqual(seen, ['A', 'B', 'C'], '按入队顺序逐条显示，每条 1 帧')
  assert.equal(s.current, null)
})

test('t116 同文案去重（dedupe 默认 true）：与当前项相同 → 刷新剩余时长不排队；与排队项相同 → 忽略本次', () => {
  let s = createToastQueue()
  s = enqueueToast(s, 'A', 2)
  s = tickToastQueue(s) // A 剩余 1
  assert.equal(s.current?.remaining, 1)
  s = enqueueToast(s, 'A', 5)
  assert.equal(s.current?.text, 'A')
  assert.equal(s.current?.remaining, 5, '与当前显示同文案 → 刷新时长（不新增排队）')
  assert.equal(s.queue.length, 0, '不重复排队')
  // 排队中的重复文案忽略
  s = enqueueToast(s, 'B', 3)
  const before = s
  s = enqueueToast(s, 'B', 9)
  assert.equal(s, before, '队列中已有同文案 → 忽略本次（返回同一状态）')
  assert.deepEqual(s.queue.map((q) => q.text), ['B'])
  // 不同文案仍正常排队
  s = enqueueToast(s, 'C', 3)
  assert.deepEqual(s.queue.map((q) => q.text), ['B', 'C'])
})

test('t116 dedupe=false：同文案可重复排队；当前项同文案也作为新条目排队（不刷新当前项时长）', () => {
  let s = createToastQueue()
  s = enqueueToast(s, 'A', 2, { dedupe: false })
  s = tickToastQueue(s)
  assert.equal(s.current?.remaining, 1)
  s = enqueueToast(s, 'A', 4, { dedupe: false })
  assert.equal(s.current?.remaining, 1, '不刷新当前项')
  assert.deepEqual(s.queue.map((q) => q.text), ['A'])
  assert.equal(s.queue[0].remaining, 4)
  s = enqueueToast(s, 'A', 4, { dedupe: false })
  assert.deepEqual(s.queue.map((q) => q.text), ['A', 'A'], '同文案可重复排队')
})

test('t116 maxQueue：超限丢弃最旧的排队项并累计 dropped（当前显示项不计入上限）', () => {
  let s = createToastQueue()
  s = enqueueToast(s, 'A', 10, { maxQueue: 2 })
  s = enqueueToast(s, 'B', 10, { maxQueue: 2 })
  s = enqueueToast(s, 'C', 10, { maxQueue: 2 })
  assert.equal(s.current?.text, 'A')
  assert.deepEqual(s.queue.map((q) => q.text), ['B', 'C'])
  assert.equal(s.dropped, 0)
  s = enqueueToast(s, 'D', 10, { maxQueue: 2 })
  assert.deepEqual(s.queue.map((q) => q.text), ['C', 'D'], '丢弃最旧的 B，保留最新提示')
  assert.equal(s.dropped, 1)
  s = enqueueToast(s, 'E', 10, { maxQueue: 2 })
  assert.deepEqual(s.queue.map((q) => q.text), ['D', 'E'])
  assert.equal(s.dropped, 2)
  // 默认上限 8：当前项 + 8 条排队，第 10 条入队才丢 1 条
  let d = createToastQueue()
  d = enqueueToast(d, 'cur', 10)
  for (let i = 0; i < DEFAULT_TOAST_MAX_QUEUE; i++) d = enqueueToast(d, `q${i}`, 10)
  assert.equal(d.dropped, 0)
  assert.equal(d.queue.length, DEFAULT_TOAST_MAX_QUEUE)
  d = enqueueToast(d, 'q-over', 10)
  assert.equal(d.dropped, 1)
  assert.equal(d.queue.length, DEFAULT_TOAST_MAX_QUEUE)
  assert.equal(d.queue[d.queue.length - 1].text, 'q-over')
})

test('t116 边界：空文案/空值忽略；非法时长归一 180（0/负/NaN/undefined），小数向下取整', () => {
  const s0 = createToastQueue()
  assert.equal(enqueueToast(s0, ''), s0, '空文案忽略')
  assert.equal(enqueueToast(s0, '   ').current?.text, '   ', '非空字符串按原样保留（不去空白）')
  for (const bad of [0, -5, Number.NaN, Number.POSITIVE_INFINITY, undefined as unknown as number]) {
    const s = enqueueToast(createToastQueue(), 'A', bad)
    assert.equal(s.current?.remaining, 180, `durationTicks=${String(bad)} → 默认 180`)
  }
  assert.equal(enqueueToast(createToastQueue(), 'A', 2.9).current?.remaining, 2, '小数向下取整')
  assert.equal(enqueueToast(createToastQueue(), 'A').current?.remaining, DEFAULT_TOAST_TICKS, '省略时长 → 180')
  // 入队不修改入参状态（纯函数）
  const base = createToastQueue()
  const next = enqueueToast(base, 'A', 3)
  assert.equal(base.current, null, '原状态不被修改')
  assert.equal(next.current?.text, 'A')
})

test('t116 main.ts 源码接线：toastQueue 字段 / showToast 入队 / fixedStep 用 tickToastQueue 推进 / 渲染沿用 statusToast+statusToastTimer', () => {
  const SRC = fs.readFileSync(fileURLToPath(new URL('../../src/main.ts', import.meta.url)), 'utf8').replace(/\r\n/g, '\n')
  assert.ok(SRC.includes('private toastQueue = createToastQueue()'), '存在 toastQueue 字段')
  const showIdx = SRC.indexOf('private showToast(msg: string, durationTicks = 180): void {')
  assert.ok(showIdx >= 0, '存在 showToast')
  const showBody = SRC.slice(showIdx, SRC.indexOf('\n  }', showIdx))
  assert.ok(showBody.includes('enqueueToast(this.toastQueue, msg, durationTicks)'), 'showToast 入队（FIFO）')
  assert.ok(showBody.includes('this.statusToast = toastCurrentText(this.toastQueue)'), '镜像当前文案')
  assert.ok(showBody.includes('this.statusToastTimer = toastCurrentTicks(this.toastQueue)'), '镜像当前剩余帧数')
  assert.ok(!showBody.includes('this.statusToast = msg'), '不再直接覆盖 statusToast（HINT-TOAST-01）')
  const stepIdx = SRC.indexOf('private fixedStep(dtMs: number): void {')
  const stepBody = SRC.slice(stepIdx, stepIdx + 700)
  assert.ok(stepBody.includes('this.toastQueue = tickToastQueue(this.toastQueue)'), 'fixedStep 每帧推进队列')
  assert.ok(stepBody.includes('this.statusToastTimer = toastCurrentTicks(this.toastQueue)'), 'fixedStep 镜像剩余帧数')
  assert.ok(stepBody.indexOf('tickToastQueue(this.toastQueue)') < stepBody.indexOf('const snap = this.input.sampleFrame()'), '在采样输入前推进（与既有倒计时位置一致）')
  assert.ok(SRC.includes("if (this.statusToastTimer > 0 && this.statusToast)"), '渲染判定沿用 statusToast/statusToastTimer')
  // 已移除旧的 fixedStep 直接自减
  assert.ok(!SRC.includes('if (this.statusToastTimer > 0) this.statusToastTimer--'), '旧的自减行已移除')
})