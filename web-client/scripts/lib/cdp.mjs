// 最小 Chrome DevTools Protocol 客户端：使用 Node 内置 WebSocket（Node >= 22），零第三方依赖。
// 仅覆盖 E2E 冒烟所需：连接、发送命令、监听事件。

export class CdpConnection {
  constructor(ws, pending, listeners) {
    this.ws = ws
    this.pending = pending
    this.listeners = listeners
    this.nextId = 1
  }

  static connect(wsUrl, timeoutMs = 10000) {
    return new Promise((resolve, reject) => {
      if (typeof globalThis.WebSocket !== 'function') {
        reject(new Error('当前 Node 没有内置 WebSocket（需要 Node >= 22）'))
        return
      }
      const ws = new WebSocket(wsUrl)
      const pending = new Map()
      const listeners = new Map()
      let settled = false
      const timer = setTimeout(() => {
        if (settled) return
        settled = true
        try {
          ws.close()
        } catch {
          // 忽略关闭异常
        }
        reject(new Error(`CDP WebSocket 连接超时（${timeoutMs}ms）`))
      }, timeoutMs)

      ws.addEventListener('open', () => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        const conn = new CdpConnection(ws, pending, listeners)
        ws.addEventListener('message', (ev) => {
          let msg
          try {
            msg = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data))
          } catch {
            return
          }
          if (msg.id && pending.has(msg.id)) {
            const { resolve: res, reject: rej, timer: pTimer } = pending.get(msg.id)
            pending.delete(msg.id)
            clearTimeout(pTimer)
            if (msg.error) rej(new Error(`CDP ${msg.error.message ?? JSON.stringify(msg.error)}`))
            else res(msg.result ?? {})
            return
          }
          if (msg.method) {
            const cbs = listeners.get(msg.method)
            if (cbs) {
              for (const cb of cbs) {
                try {
                  cb(msg.params ?? {})
                } catch {
                  // 监听器异常不应影响事件循环
                }
              }
            }
          }
        })
        ws.addEventListener('close', () => {
          for (const [, { reject: rej, timer: pTimer }] of pending) {
            clearTimeout(pTimer)
            rej(new Error('CDP 连接已关闭'))
          }
          pending.clear()
        })
        resolve(conn)
      })
      ws.addEventListener('error', () => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        reject(new Error(`无法连接 CDP WebSocket：${wsUrl}`))
      })
    })
  }

  on(event, listener) {
    if (!this.listeners.has(event)) this.listeners.set(event, [])
    this.listeners.get(event).push(listener)
  }

  send(method, params = {}, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`CDP ${method} 超时（${timeoutMs}ms）`))
      }, timeoutMs)
      this.pending.set(id, { resolve, reject, timer })
      try {
        this.ws.send(JSON.stringify({ id, method, params }))
      } catch (err) {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(err)
      }
    })
  }

  close() {
    try {
      this.ws.close()
    } catch {
      // 连接可能已关闭
    }
  }
}
