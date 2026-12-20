// 地址与端口校验（规则与服务端 ServerConfigService 一致）

const IPV4 = /^((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/
const HOSTNAME = /^(?=.{1,253}$)[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*\.?$/

export const isIpv4 = (v) => IPV4.test(String(v ?? '').trim())
export const isHostname = (v) => HOSTNAME.test(String(v ?? '').trim())

/** 地址模式中文名 */
export const HOST_MODES = { fixed: '固定 IP', ddns: 'DDNS 域名', inherit: '继承服务器' }

/** 校验对外地址：返回错误文字，通过返回空串 */
export function checkHost(mode, value) {
  const v = String(value ?? '').trim()
  if (mode === 'fixed') {
    if (!v) return '请输入 IPv4 地址'
    if (!isIpv4(v)) return '固定 IP 模式必须是 IPv4 地址，例如 192.168.1.10'
  } else if (mode === 'ddns') {
    if (!v) return '请输入域名'
    if (isIpv4(v)) return '这是 IPv4 地址，请选择「固定 IP」模式'
    if (!isHostname(v)) return '域名格式不正确，例如 dnf.example.com'
  }
  return ''
}

export function checkPort(v) {
  if (v === null || v === undefined || v === '') return '请输入端口'
  if (!Number.isInteger(v) || v < 1 || v > 65535) return '端口必须在 1~65535 之间'
  return ''
}

/** 对外 Web 地址：留空，或 http(s)://主机[:端口][/路径] */
export function checkWebUrl(v) {
  const s = String(v ?? '').trim()
  if (!s) return ''
  if (!/^https?:\/\/[^\s/]+(\/[^\s]*)?$/i.test(s)) return '必须以 http:// 或 https:// 开头，例如 http://dnf.example.com:8080'
  if (s.length > 255) return '地址过长'
  return ''
}

/** 与服务端 webUrl() 相同的自动推导：http://对外地址:Web端口（80 省略） */
export function deriveWebUrl(hostValue, webPort) {
  const host = String(hostValue ?? '').trim().replace(/\.$/, '')
  if (!host) return ''
  return 'http://' + host + (Number(webPort) === 80 ? '' : ':' + webPort)
}
