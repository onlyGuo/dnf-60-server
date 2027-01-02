// t61/E-13：`.stk` 使用效果的索引读取/缓存/诊断（纯逻辑，不依赖浏览器/ResourceManager 具体类）。
// pvfCatalog.ts 的 loadStackable/peekStackable 委托本类，并同步 diagnostics 到 dataDiagnostics。
// 约定：
//  - 读 stackable/stackable.lst 得 itemId → .stk 路径；找不到 → null + 诊断 `stackable.notFound`；
//  - 读取失败（返回 null 或抛错）/ lst 读取失败 → null + 诊断 `stackable.readFailed`（Promise 不 reject）；
//  - 解析诊断（warn）以 `stackable:<path>: ` 前缀记录；缺失字段不告警、为 undefined；
//  - 同一 itemId 缓存同一 Promise（幂等）；peek 未就绪返回 null 并触发异步加载。
import type { PvfDiagnostic } from './types.ts'
import { parseStackableScript, type ParsedStackable } from './stackableParser.ts'

/** 最小读取接口（ResourceManager 兼容）。 */
export interface StackableReader {
  readLst(lstPath: string): Promise<Map<number, string>>
  readPvfText(path: string, resolveLinks?: boolean): Promise<string | null>
}

export class StackableLoader {
  /** warn 级诊断（带前缀），上限 1000（与 pvfCatalog.dataDiagnostics 一致）。 */
  readonly diagnostics: PvfDiagnostic[] = []
  private cache = new Map<number, Promise<ParsedStackable | null>>()
  private ready = new Map<number, ParsedStackable>()
  private lst: Map<number, string> | null = null
  private lstPending: Promise<Map<number, string>> | null = null

  private readonly reader: StackableReader

  constructor(reader: StackableReader) {
    this.reader = reader
  }

  private record(prefix: string, diags: PvfDiagnostic[]): void {
    for (const d of diags) {
      if (d.level !== 'warn') continue
      if (this.diagnostics.length >= 1000) break
      this.diagnostics.push({ ...d, message: `${prefix}: ${d.message}` })
    }
  }

  private ensureIndex(): Promise<Map<number, string>> {
    if (this.lst) return Promise.resolve(this.lst)
    if (!this.lstPending) {
      this.lstPending = this.reader.readLst('stackable/stackable.lst').then(
        (m) => {
          this.lst = m
          this.lstPending = null
          return m
        },
        (e) => {
          this.lstPending = null
          throw e
        },
      )
    }
    return this.lstPending
  }

  /** 读取 itemId 的 .stk 使用效果（缓存同一 Promise）。 */
  load(itemId: number): Promise<ParsedStackable | null> {
    const hit = this.cache.get(itemId)
    if (hit) return hit
    const p = (async (): Promise<ParsedStackable | null> => {
      if (!(itemId > 0)) return null
      let stkIdx: Map<number, string>
      try {
        stkIdx = await this.ensureIndex()
      } catch (e) {
        this.record('stackable', [
          { code: 'stackable.readFailed', level: 'warn', message: `读取 stackable/stackable.lst 失败（itemId=${itemId}）: ${String(e)}`, key: String(itemId) },
        ])
        return null
      }
      const path = stkIdx.get(itemId)
      if (!path) {
        this.record('stackable', [
          { code: 'stackable.notFound', level: 'warn', message: `stackable/stackable.lst 中未找到 itemId=${itemId}（无法读取使用效果）`, key: String(itemId) },
        ])
        return null
      }
      let txt: string | null
      try {
        txt = await this.reader.readPvfText(path, true)
      } catch (e) {
        txt = null
      }
      if (!txt) {
        this.record('stackable', [
          { code: 'stackable.readFailed', level: 'warn', message: `PVF 读取 .stk 失败: ${path}（itemId=${itemId}）`, key: String(itemId) },
        ])
        return null
      }
      const parsed = parseStackableScript(txt, path)
      this.record(`stackable:${path}`, parsed.diagnostics)
      this.ready.set(itemId, parsed)
      return parsed
    })()
    this.cache.set(itemId, p)
    return p
  }

  /** 同步窥视：就绪返回已解析结果；未就绪返回 null（是否触发加载由调用方决定，pvfCatalog.peekStackable 会触发）。 */
  peek(itemId: number): ParsedStackable | null {
    return this.ready.get(itemId) ?? null
  }
}