// 新建脚本模板与编辑器隐藏类型头

export const TEMPLATES = {
  PROTOCOL: `// 协议处理器：客户端发来 (来源, cls, 协议号) 对应的包时调用。
//   s   当前会话：s.ch 为当前角色存档，s.account 为账号；处理结束后修改自动写入数据库
//   pkt 上行包读取器（小端序）：pkt.u8() / pkt.u16() / pkt.u32() / pkt.lenStr() …
// 保存即热更新，玩家不会掉线。

function handle(s, pkt) {
  // 示例：读取一个 u32 参数并应答
  // const value = pkt.u32()
  // s.reply(pkt.id(), writer().u8(1).u32(value))
  log.debug('收到协议', pkt.id(), '长度', pkt.length())
}
`,
  LIBRARY: `// 公共库：通过 module.exports 导出，其他脚本用 require('库名') 引用。
// 修改后所有引用方会自动重新加载。

module.exports = {
  /**
   * 示例函数
   * @param {Session} s 当前会话
   * @param {string} text 消息
   */
  hello(s, text) {
    log.info('hello', s ? s.id : '-', text)
  },
}
`,
  EVENT: `// 事件脚本：名称即事件名。内置事件：
//   channel.connect(s) / channel.disconnect(s) / bridge.connect(s) / bridge.disconnect(s)
//   packet.unhandled(s, pkt) / udp.packet(null, peer, data) / server.start(null) / server.minute(null)

function handle(s, ...args) {
  log.info('事件触发', s ? s.id : '-')
}
`,
}

/** 控制台代码示例 */
export const CONSOLE_SAMPLE = `// s 为选择的会话（未选择时为 null），最后一个表达式的值作为结果返回
s ? { 账号: s.account && s.account.username, 角色: s.ch && s.ch.name, 等级: s.ch && s.ch.level } : server.config`

/**
 * 编辑器隐藏头：给 handle 的参数加上 JSDoc 类型，使 s. / pkt. 有补全。
 * 头部不显示、不保存；脚本自己写了 @param 类型时不添加。
 */
export function typeHeader(kind, name, content) {
  if (/@param\s*\{/.test(content || '')) return ''
  if (kind === 'PROTOCOL') {
    return '/**\n * @param {Session} s 当前会话\n * @param {PacketReader} pkt 上行包\n */\n'
  }
  if (kind === 'EVENT') {
    if (name === 'udp.packet') return '/**\n * @param {null} s\n * @param {UdpPeer} peer UDP 对端\n * @param {Bytes} data 数据\n */\n'
    if (name === 'packet.unhandled') return '/**\n * @param {Session} s 当前会话\n * @param {PacketReader} pkt 未处理的包\n */\n'
    if (name && name.startsWith('server.')) return '/**\n * @param {null} s 全局事件没有会话\n */\n'
    return '/**\n * @param {Session} s 当前会话\n */\n'
  }
  return ''
}

/** 控制台隐藏头：声明 s 的类型 */
export const CONSOLE_HEADER = '/** @type {Session} */\nvar s;\n'

/** 脚本源文件名（与服务端 ScriptRecord.sourceName 一致，用于匹配日志） */
export function sourceName(s) {
  if (!s) return ''
  if (s.kind === 'PROTOCOL') return `${String(s.scope || '').toLowerCase()}/${s.cls}_${s.packetId}_${s.name}.js`
  if (s.kind === 'LIBRARY') return `lib/${s.name}.js`
  return `event/${s.name}.js`
}

/** 解析协议号：支持十进制和 0x 十六进制 */
export function parsePacketId(v) {
  if (v === null || v === undefined || v === '') return NaN
  const s = String(v).trim()
  const n = /^0x[0-9a-f]+$/i.test(s) ? parseInt(s, 16) : /^\d+$/.test(s) ? parseInt(s, 10) : NaN
  return n
}
