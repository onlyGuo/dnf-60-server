// A12（ch12）频道传输实现：13 字节头上行 + AES-128-ECB 加密 + CRC；下行 7 字节头体 zlib 解压/去混淆。
// 密钥与帧格式属于 A12 这一个版本 profile（t6 a12-baseline.profile.json: authority.protocol.cmdKey），
// 不放在共享 transport 层（src/protocol/transport.ts），ch5 也不继承它。

import type { DnfCoreWasm } from '../../types'
import { ByteWriter } from '../codec'
import type { ProtocolTransport } from '../transport'

/** A12 频道上行 AES-128 密钥（a12Client.ts 原先的 A12_KEY，现仅在本 A12 transport 内保留）。 */
export const A12_CMD_KEY_TEXT = '7:;:78675;51;385'
const A12_CMD_KEY = new TextEncoder().encode(A12_CMD_KEY_TEXT)

/** A12 的 transport profile 描述（与 t6 schema 的 authority.protocol.cmdKey 一致）。 */
export const A12_TRANSPORT_PROFILE = Object.freeze({
  profileId: 'ch12',
  cmdKey: A12_CMD_KEY_TEXT,
  scriptShell: true,
  encryptsUplink: true,
  scriptsDir: 'src/main/resources/scripts-ch12',
})

/** 构造 A12 transport。core 为 Go/WASM 加密原语（aesEncrypt / checksum / zlibDecompress / deobfuscate）。 */
export function createA12Transport(core: DnfCoreWasm): ProtocolTransport {
  return {
    profileId: 'ch12',
    cmdKey: A12_CMD_KEY,
    scriptShell: true,
    encryptsUplink: true,
    encodeCommand(id: number, body: Uint8Array, seq: number): Uint8Array | null {
      const enc = core.aesEncrypt(body, A12_CMD_KEY)
      if (!enc) return null
      const crcIn = new Uint8Array(2 + enc.length)
      crcIn[0] = seq & 0xff
      crcIn[1] = (seq >> 8) & 0xff
      crcIn.set(body.subarray(0, Math.min(body.length, enc.length)), 2)
      const crc = core.checksum(crcIn) >>> 0
      const total = 13 + enc.length
      return new ByteWriter().u8(1).u16(id).u32(total).u32(crc).u16(seq).bytes(enc).toBytes()
    },
    decodeBody(bodyRaw: Uint8Array): Uint8Array {
      // 与历史 drainFrames 行为一致：0x78 0x9C/0xDA 开头先 zlib 解压再解混淆，否则直接解混淆。
      if (bodyRaw.length >= 2 && bodyRaw[0] === 0x78 && (bodyRaw[1] === 0x9c || bodyRaw[1] === 0xda)) {
        const inf = core.zlibDecompress(bodyRaw)
        const plain = inf ? core.deobfuscate(inf) : null
        return plain ?? bodyRaw
      }
      const plain = core.deobfuscate(bodyRaw)
      return plain ?? bodyRaw
    },
  }
}
