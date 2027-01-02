// 协议传输层抽象（与 A12Client 解耦的帧编解码/密钥入口）。
// 约定（t11 §4.3）：
//  - 共享的 transport 工厂（本文件）不含任何版本密钥字面量；
//  - 版本专属内容（cmdKey、上行帧头/AES 封帧、下行解帧、脚本层 a12Decrypt 开关）放在 transports/<version>.ts；
//  - ch5 不继承 A12 的 cmdKey（t6 a5-draft: authority.protocol.cmdKey=null），其 transport 由 t24 在 src/ch5/** 实现，
//    经 A12Client 构造函数的可选 transport 参数注入（或由集成阶段调用 createTransportForProfile）。

import type { DnfCoreWasm } from '../types'
import { createA12Transport } from './transports/a12'

/**
 * 一个版本（profile）的频道传输实现。
 * 实现者必须保证：encodeCommand 的返回字节可直接写入 WebSocket 的频道帧（含完整帧头），
 * decodeBody 的输入是帧头之后的原始帧体，输出为明文包体。
 */
export interface ProtocolTransport {
  /** 版本标识：ch12 / ch5 / … */
  readonly profileId: string
  /** 上行命令 AES 密钥（二进制）；ch5 尚未确认时为 null（禁止回退 A12） */
  readonly cmdKey: Uint8Array | null
  /** 服务端脚本层是否会做 a12Decrypt（A12=true，ch5=false） */
  readonly scriptShell: boolean
  /** 上行是否加密（A12=true；ch5 由 t24 实测决定） */
  readonly encryptsUplink: boolean
  /**
   * 把一条频道命令编码成完整线上帧。
   * @param id 命令号
   * @param body 明文包体
   * @param seq 会话递增序号（0..65535）
   */
  encodeCommand(id: number, body: Uint8Array, seq: number): Uint8Array | null
  /** 把下行帧体（7 字节头之后）还原为明文包体 */
  decodeBody(bodyRaw: Uint8Array): Uint8Array
  /**
   * 可选的自定义上下行分发（ch5 可覆盖；返回 true 表示该帧已由 transport 自行处理，A12Client 不再派发）。
   * A12 默认不实现（undefined）。
   */
  dispatchIncoming?(cls: number, id: number, plain: Uint8Array): boolean
}

/**
 * 按版本 profile 创建默认 transport。
 * 只实现 A12/ch12；其它版本（ch5 等）必须由 t24 自行实现并注入，此处显式抛错而不是静默回退 A12 密钥。
 */
export function createTransportForProfile(core: DnfCoreWasm, profileId: string): ProtocolTransport {
  if (profileId === 'ch12' || profileId === 'a12') return createA12Transport(core)
  throw new Error(`协议传输层未实现：profile=${profileId}（ch5 transport 由 src/ch5/** 提供，A12 密钥不可用于其它版本）`)
}

/** 默认 transport：A12（等价于 new A12Client(core) 的历史行为）。 */
export function createDefaultTransport(core: DnfCoreWasm): ProtocolTransport {
  return createA12Transport(core)
}
