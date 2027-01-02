// t103（t96 §2.1）：拾取动作数据链 —— `.chr [getitem motion]` → `GetItem.ani`（相对 `.chr` 目录、大小写不敏感，非循环）。
//  - 真实 `.chr` 夹具：swordman/gunner/fighter/mage/priest/thief 为 `Animation/GetItem.ani`，atgunner/atfighter 为 `ATAnimation/GetItem.ani`；
//  - 路径解析：resolveRelativePvfPath(chrPath, getitemMotion) → character/<job>/animation/getitem.ani（或 atanimation）；
//  - 真实 `.ani` 二进制：剑士 1 帧 200ms、牧师 1 帧 150ms、法师 2 帧 50+150=200ms；loop=false；图像模板为 body skin；
//  - 缺 `[getitem motion]` 的 `.chr` → getitemMotion undefined（引擎安全退化不播）。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseChrScript } from '../../src/data-pvf/index.ts'
import { parseBinaryAni, resolveRelativePvfPath } from '../../src/pvfFormat.ts'

const FIX = (name: string): string => fs.readFileSync(fileURLToPath(new URL('./fixtures/' + name, import.meta.url)), 'utf8')
const BIN = (name: string): Uint8Array => new Uint8Array(fs.readFileSync(fileURLToPath(new URL('./fixtures/' + name, import.meta.url))))

/* ============================== [getitem motion] 解析 ============================== */

test('t103 chrParser：真实 .chr 的 [getitem motion] → Animation/GetItem.ani 或 ATAnimation/GetItem.ani', () => {
  const cases: Array<[string, string, string]> = [
    ['swordman.chr.txt', 'character/swordman/swordman.chr', 'Animation/GetItem.ani'],
    ['gunner.chr.txt', 'character/gunner/gunner.chr', 'Animation/GetItem.ani'],
    ['fighter.chr.txt', 'character/fighter/fighter.chr', 'Animation/GetItem.ani'],
    ['mage.chr.txt', 'character/mage/mage.chr', 'Animation/GetItem.ani'],
    ['priest.chr.txt', 'character/priest/priest.chr', 'Animation/GetItem.ani'],
    ['thief.chr.txt', 'character/thief/thief.chr', 'Animation/GetItem.ani'],
    ['atgunner.chr.txt', 'character/gunner/atgunner.chr', 'ATAnimation/GetItem.ani'],
    ['atfighter.chr.txt', 'character/fighter/atfighter.chr', 'ATAnimation/GetItem.ani'],
  ]
  for (const [file, chrPath, motion] of cases) {
    const parsed = parseChrScript(FIX(file), chrPath)
    assert.equal(parsed.getitemMotion, motion, `${file} 的 [getitem motion]`)
    assert.equal(parsed.motions['getitem motion']?.[0], motion, `${file} 同时保留在 motions 通用表`)
  }
})

test('t103 路径解析：相对 .chr 目录 + 大小写不敏感 → character/<job>/animation/getitem.ani', () => {
  const parsed = parseChrScript(FIX('swordman.chr.txt'), 'character/swordman/swordman.chr')
  assert.equal(resolveRelativePvfPath('character/swordman/swordman.chr', parsed.getitemMotion!), 'character/swordman/animation/getitem.ani')
  const at = parseChrScript(FIX('atfighter.chr.txt'), 'character/fighter/atfighter.chr')
  assert.equal(resolveRelativePvfPath('character/fighter/atfighter.chr', at.getitemMotion!), 'character/fighter/atanimation/getitem.ani')
  const priest = parseChrScript(FIX('priest.chr.txt'), 'character/priest/priest.chr')
  assert.equal(resolveRelativePvfPath('character/priest/priest.chr', priest.getitemMotion!), 'character/priest/animation/getitem.ani')
  const mage = parseChrScript(FIX('mage.chr.txt'), 'character/mage/mage.chr')
  assert.equal(resolveRelativePvfPath('character/mage/mage.chr', mage.getitemMotion!), 'character/mage/animation/getitem.ani')
})

test('t103 缺 [getitem motion] 的 .chr（合成最小文本）→ getitemMotion undefined（不抛错）', () => {
  const min = '[job]\n`[swordman]`\n[width]\n40\n10\n[initial value]\n`hp max` 100\n'
  const parsed = parseChrScript(min, 'character/swordman/no_getitem.chr')
  assert.equal(parsed.getitemMotion, undefined)
  assert.equal(parsed.motions['getitem motion'], undefined)
})

/* ============================== 真实 GetItem.ani 二进制 ============================== */

test('t103 GetItem.ani（真实二进制）：剑士 1 帧 200ms / 牧师 1 帧 150ms / 法师 2 帧 50+150=200ms；非循环；身体图模板', () => {
  const sm = parseBinaryAni('character/swordman/animation/getitem.ani', BIN('getitem-swordman.ani.bin'))
  assert.equal(sm.frames.length, 1)
  assert.equal(sm.totalMs, 200)
  assert.equal(sm.loop, false, '拾取动作非循环，播完回原状态')
  assert.deepEqual(sm.images, ['Character/Swordman/Equipment/Avatar/skin/sm_body%04d.img'])
  assert.equal(sm.frames[0].delayMs, 200)
  assert.equal(sm.frames[0].spriteIndex, 158)
  assert.equal(sm.frames[0].posX, -232)
  assert.equal(sm.frames[0].posY, -333)

  const pr = parseBinaryAni('character/priest/animation/getitem.ani', BIN('getitem-priest.ani.bin'))
  assert.equal(pr.frames.length, 1)
  assert.equal(pr.totalMs, 150, '牧师 150ms（与剑士 200ms 不同，按 .ani totalMs 驱动而非写死）')
  assert.equal(pr.loop, false)
  assert.deepEqual(pr.images, ['Character/Priest/Equipment/Avatar/skin/pr_body%04d.img'])
  assert.equal(pr.frames[0].delayMs, 150)

  const mg = parseBinaryAni('character/mage/animation/getitem.ani', BIN('getitem-mage.ani.bin'))
  assert.equal(mg.frames.length, 2, '法师 2 帧')
  assert.equal(mg.totalMs, 200, '法师 50+150=200ms')
  assert.equal(mg.loop, false)
  assert.deepEqual(mg.images, ['Character/Mage/Equipment/Avatar/skin/mg_body%04d.img'])
  assert.deepEqual(mg.frames.map((f) => f.delayMs), [50, 150])
  assert.deepEqual(mg.frames.map((f) => f.spriteIndex), [53, 54])
})
