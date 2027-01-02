// 命令表覆盖度：与 src/main/resources/scripts-ch12/channel 的实际脚本逐项核对（t8 最终版口径）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  C2S,
  EXISTING_C2S_IDS,
  MISSING_S2C_IDS,
  PRIORITY_P0,
  PRIORITY_P1,
  PRIORITY_P2,
  commandMeta,
  groupOf,
  missingByGroup,
} from '../src/protocol/ids'
import { isProtocolReplyId } from '../src/protocol/dispatch'

const here = path.dirname(fileURLToPath(import.meta.url))
const channelDir = path.resolve(here, '..', '..', 'src', 'main', 'resources', 'scripts-ch12', 'channel')

interface ScriptInfo { id: number; name: string; category: string }

function readScripts(): ScriptInfo[] {
  const out: ScriptInfo[] = []
  for (const f of fs.readdirSync(channelDir)) {
    if (!f.endsWith('.js')) continue
    const m = /^1_(\d+)_/.exec(f)
    if (!m) continue
    const text = fs.readFileSync(path.join(channelDir, f), 'utf-8')
    const name = /@name\s+([^\r\n]+)/.exec(text)?.[1]?.trim() || ''
    const category = /@category\s+([^\r\n]+)/.exec(text)?.[1]?.trim() || ''
    out.push({ id: Number(m[1]), name, category })
  }
  return out.sort((a, b) => a.id - b.id)
}

const scripts = readScripts()
const scriptIds = scripts.map(s => s.id)

test('scripts-ch12/channel 共 157 个协议脚本且命令号唯一', () => {
  assert.equal(scripts.length, 157)
  assert.equal(new Set(scriptIds).size, 157)
})

test('C2S 常量表与脚本 157 个命令号完全一致，名称与 @name 一致', () => {
  const table = Object.values(C2S) as number[]
  assert.equal(table.length, 157)
  assert.deepEqual([...table].sort((a, b) => a - b), scriptIds)
  for (const s of scripts) {
    const meta = commandMeta(s.id)
    const existing = EXISTING_C2S_IDS.includes(s.id)
    if (!existing) {
      assert.ok(meta, `missing command ${s.id} should have meta`)
      assert.equal(meta!.name, s.name, `name mismatch for ${s.id}`)
    }
  }
})

test('既有 45 个上行命令号与 a12Client.ts 的 sendCmd 调用一致（含多行调用）', () => {
  const clientSrc = fs.readFileSync(path.resolve(here, '..', 'src', 'a12Client.ts'), 'utf-8')
  const ids = new Set<number>()
  for (const m of clientSrc.matchAll(/sendCmd\(\s*(\d+)/g)) ids.add(Number(m[1]))
  assert.deepEqual([...ids].sort((a, b) => a - b), [...EXISTING_C2S_IDS].sort((a, b) => a - b))
  assert.equal(EXISTING_C2S_IDS.length, 45)
})

test('112 个缺口 = 157 − 45；优先级 P0 46 / P1 54 / P2 12', () => {
  const missing = scriptIds.filter(id => !EXISTING_C2S_IDS.includes(id))
  assert.equal(missing.length, 112)
  assert.equal(PRIORITY_P0.length, 46)
  assert.equal(PRIORITY_P1.length, 54)
  assert.equal(PRIORITY_P2.length, 12)
  const all = [...PRIORITY_P0, ...PRIORITY_P1, ...PRIORITY_P2]
  assert.equal(new Set(all).size, 112)
  assert.deepEqual([...all].sort((a, b) => a - b), missing)
})

test('分组名与脚本 @category 一致；缺口中每个命令都有组', () => {
  for (const id of [...PRIORITY_P0, ...PRIORITY_P1, ...PRIORITY_P2]) {
    const s = scripts.find(x => x.id === id)!
    assert.equal(groupOf(id), s.category, `group mismatch for ${id}`)
  }
  const groups = missingByGroup()
  const total = Object.values(groups).reduce((n, arr) => n + arr.length, 0)
  assert.equal(total, 112)
  assert.equal(groups['公会'].length, 16)
  assert.equal(groups['组队'].length, 11)
  assert.equal(groups['决斗'].length, 11)
  assert.equal(groups['副职业'].length, 10)
  assert.equal(groups['物品'].length, 10)
  assert.equal(groups['拍卖'].length, 8)
  assert.equal(groups['社交'].length, 8)
  assert.equal(groups['个人商店'].length, 6)
  assert.equal(groups['系统'].length, 6)
  assert.equal(groups['副本'].length, 5)
  assert.equal(groups['时装'].length, 4)
  assert.equal(groups['商业'].length, 4)
  assert.equal(groups['强化'].length, 3)
  assert.equal(groups['设置'].length, 3)
  assert.equal(groups['邮件'].length, 2)
  for (const g of ['GM', '角色', '账号', '技能', 'NPC']) assert.equal(groups[g].length, 1)
})

test('112 个缺口 id 都被协议层回包分发登记（isProtocolReplyId）', () => {
  const ids = [...PRIORITY_P0, ...PRIORITY_P1, ...PRIORITY_P2]
  for (const id of ids) assert.equal(isProtocolReplyId(id), true, `isProtocolReplyId(${id}) should be true`)
})

test('S2C 缺口表为 66 项且无重复', () => {
  assert.equal(MISSING_S2C_IDS.length, 66)
  assert.equal(new Set(MISSING_S2C_IDS).size, 66)
})
