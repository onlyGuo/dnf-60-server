// Minimal network probe / WebSocket bridge client for the Go WS<->TCP gateway (TCP_NODELAY).

export class GatewayClient {
  private ws: WebSocket | null = null
  public connected = false
  public rttMs = -1

  constructor(private gatewayBase: string) {}

  async probeHealth(): Promise<{ ok: boolean; target?: string; rttMs: number; error?: string }> {
    const t0 = performance.now()
    try {
      const resp = await fetch(`${this.gatewayBase}/health`, { cache: 'no-store' })
      const rttMs = Math.round((performance.now() - t0) * 10) / 10
      if (!resp.ok) return { ok: false, rttMs, error: `HTTP ${resp.status}` }
      const d = await resp.json()
      this.rttMs = rttMs
      return { ok: true, target: d.target, rttMs }
    } catch (e) {
      return { ok: false, rttMs: -1, error: e instanceof Error ? e.message : String(e) }
    }
  }

  connectBridge(port = 7001, onData?: (buf: ArrayBuffer) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      const wsUrl = this.gatewayBase.replace(/^http/, 'ws') + `/ws/bridge?port=${port}`
      const ws = new WebSocket(wsUrl)
      ws.binaryType = 'arraybuffer'
      ws.onopen = () => {
        this.ws = ws
        this.connected = true
        resolve()
      }
      ws.onerror = () => reject(new Error(`WebSocket connect failed: ${wsUrl}`))
      ws.onclose = () => {
        this.connected = false
      }
      ws.onmessage = (ev) => {
        if (ev.data instanceof ArrayBuffer) onData?.(ev.data)
      }
    })
  }

  send(data: Uint8Array): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(data)
    }
  }

  close(): void {
    this.ws?.close()
    this.ws = null
    this.connected = false
  }
}
