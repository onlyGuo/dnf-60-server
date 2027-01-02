// 协议层对外出口（t21）。
// 消费方：
//  - A12Client（a12Client.ts）使用 codec / transports/a12 / dispatch / commands；
//  - t22 协议 UI（src/protocol-ui/**）使用 ProtocolRegistry 获取回调类型、发送门面与命令表；
//  - t24 ch5 使用 transport 接口（ProtocolTransport）实现 A5 传输层。

export * as codec from './codec'
export { ByteWriter, ByteReader, encodeGbk, decodeGbk } from './codec'
export * from './ids'
export type * from './types'
export type { ProtocolCallbacks } from './callbacks'
export { dispatchProtocolNotify, dispatchProtocolReply, isProtocolReplyId } from './dispatch'
export { ProtocolCommands } from './commands'
export type { ProtocolTransport } from './transport'
export { createTransportForProfile, createDefaultTransport } from './transport'
export { A12_CMD_KEY_TEXT, A12_TRANSPORT_PROFILE, createA12Transport } from './transports/a12'
export * as notify from './notify'
export * as encode from './encode'
export {
  A12_CODE_TO_GRADE, A12_DEFAULT_RANK_GRADES, A12_RANK_CODES,
  buildA12PlayResult, getPlayResultRankConfig, getPlayResultRankGrades,
  parseA12RankConfig, resetPlayResultRankConfig, setPlayResultRankConfig,
} from './rankConfig'
export type { A12RankConfig } from './rankConfig'

import { C2S, PRIORITY_P0, PRIORITY_P1, PRIORITY_P2, commandMeta, groupOf, missingByGroup } from './ids'
import type { C2SName } from './ids'
import type { ProtocolCallbacks } from './callbacks'
import { ProtocolCommands } from './commands'
import { dispatchProtocolNotify, dispatchProtocolReply } from './dispatch'
import { ByteReader } from './codec'

/** 一条补齐命令的注册信息。 */
export interface ProtocolCommandEntry {
  id: number
  name: C2SName
  group: string
  priority: 'P0' | 'P1' | 'P2'
}

/**
 * ProtocolRegistry：补齐命令的声明式注册表（112 条），供 UI/验证脚本查询覆盖度。
 * 发送能力不在本类里重复实现——由 A12Client.protocol（ProtocolCommands）提供。
 */
export class ProtocolRegistry {
  private readonly entries = new Map<number, ProtocolCommandEntry>()

  constructor() {
    for (const id of [...PRIORITY_P0, ...PRIORITY_P1, ...PRIORITY_P2]) {
      const meta = commandMeta(id)
      if (!meta) continue
      this.entries.set(id, { id: meta.id, name: meta.name, group: meta.group, priority: meta.priority })
    }
  }

  /** 全部已注册的补齐命令（按 id 升序）。 */
  list(): ProtocolCommandEntry[] {
    return Array.from(this.entries.values()).sort((a, b) => a.id - b.id)
  }

  get(id: number): ProtocolCommandEntry | undefined {
    return this.entries.get(id)
  }

  has(id: number): boolean {
    return this.entries.has(id)
  }

  byPriority(p: 'P0' | 'P1' | 'P2'): ProtocolCommandEntry[] {
    return this.list().filter(e => e.priority === p)
  }

  byGroup(): Record<string, number[]> {
    return missingByGroup()
  }

  /** 某命令号所在分组（取自脚本 @category）。 */
  groupOf(id: number): string {
    return groupOf(id)
  }
}

/** 供 UI/集成使用的单例注册表（纯数据，不含连接状态）。 */
export const registry = new ProtocolRegistry()

/**
 * ProtocolDispatcher：把协议层分发包成对象，供不直接持有 A12Client 的模块（测试/验证脚本）使用。
 * A12Client 内部直接调用 dispatchProtocolNotify/Reply 两个函数；本类只是同一逻辑的对象化入口。
 */
export class ProtocolDispatcher {
  constructor(private readonly callbacks: ProtocolCallbacks) {}

  /** 分发 cls=0 通知；返回是否被协议层处理。 */
  notify(id: number, plain: Uint8Array | ByteReader): boolean {
    return dispatchProtocolNotify(this.callbacks, id, plain instanceof ByteReader ? plain : new ByteReader(plain))
  }

  /** 分发 cls=1 回包；返回是否被协议层处理。 */
  reply(id: number, plain: Uint8Array | ByteReader): boolean {
    return dispatchProtocolReply(this.callbacks, id, plain instanceof ByteReader ? plain : new ByteReader(plain))
  }
}

/** 再导出便捷发送器构造（测试用：把编码结果收集到数组）。 */
export function createCollectingSender(): { sent: Array<{ id: number; body: Uint8Array }>; commands: ProtocolCommands } {
  const sent: Array<{ id: number; body: Uint8Array }> = []
  const commands = new ProtocolCommands((id, body) => sent.push({ id, body }))
  return { sent, commands }
}

export { C2S }
