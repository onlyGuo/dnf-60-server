// t65/B-18：`.map [greed]` 门掩码解码（纯逻辑，不依赖 pvfCatalog/浏览器）。
// 现状（t57 审计 B-18）：pvfCatalog 把 [greed] 网格「每格 2 字符、首字符 A..P → 0..15（4-bit 门掩码 1=右/2=上/4=左/8=下）」
// 当确定值直接决定房间连通性，未标 provisional；非法字符/缺省占位 `@` 静默为 0。
// 本模块保持**数值语义不变**（A..P → charCode-65，其它/缺失 → 0），但：
//  - 解码规则显式标 provisional（登记 `ext:map.greedDoorMask`）并输出一条总告警；
//  - 非法字符 / 缺失格不再静默：逐格诊断（`pvf.greed.invalidChar` / `pvf.greed.missingCell`，最多 50 条）+ 一条汇总告警
//    （登记 `ext:map.greedUnknownCode`）；
//  - 返回 `warnings`（供 pvfCatalog → PvfDungeonDef.warnings → 引擎 t66 warnOnce 输出）与 `diagnostics`。
import type { PvfDiagnostic } from './types.ts'

export interface GreedInvalidCell {
  x: number
  y: number
  /** 在压缩后串中的字符偏移（= (y*mazeW+x)*2）。 */
  offset: number
  /** 实际字符；缺失为空串。 */
  ch: string
  reason: 'missing' | 'invalid'
}

export interface GreedDecodeResult {
  /** [y][x] 0..15 门掩码（A..P→0..15；非法/缺失→0，与旧行为数值一致）。 */
  doorGrid: number[][]
  warnings: string[]
  diagnostics: PvfDiagnostic[]
  invalidCells: GreedInvalidCell[]
  /** 网格总格数 mazeW×mazeH。 */
  totalCells: number
  invalidCount: number
}

const MAX_CELL_DIAGS = 50

/** 单字符 → 门掩码：A..P（65..80）→ 0..15；其它/缺失 → { code: 0, valid: false }（t65/B-18 provisional 推断）。 */
export function greedCharToMask(ch: string | undefined): { code: number; valid: boolean } {
  if (ch === undefined || ch === '') return { code: 0, valid: false }
  const c = ch.charCodeAt(0)
  if (c >= 65 && c <= 80) return { code: c - 65, valid: true }
  return { code: 0, valid: false }
}

/**
 * 解码 `.map [greed]` 段（t65/B-18）。
 * @param mazeW `[size]` 宽
 * @param mazeH `[size]` 高
 * @param greedStr 已去除注释/反引号、各数据行以空白拼接的 greed 文本（pvfCatalog 原样传入）
 */
export function decodeGreedDoorGrid(mazeW: number, mazeH: number, greedStr: string): GreedDecodeResult {
  const w = Number.isFinite(mazeW) && mazeW > 0 ? Math.floor(mazeW) : 1
  const h = Number.isFinite(mazeH) && mazeH > 0 ? Math.floor(mazeH) : 1
  const tokens = (greedStr || '').replace(/\s+/g, '')
  const doorGrid: number[][] = []
  const invalidCells: GreedInvalidCell[] = []
  const diagnostics: PvfDiagnostic[] = []
  let invalidCount = 0
  let missingCount = 0
  let invalidCharCount = 0
  const seen = new Set<string>()

  for (let ry = 0; ry < h; ry++) {
    const row: number[] = []
    for (let rx = 0; rx < w; rx++) {
      const off = (ry * w + rx) * 2
      const ch = tokens[off]
      const m = greedCharToMask(ch)
      row.push(m.code)
      if (!m.valid) {
        invalidCount++
        const reason: GreedInvalidCell['reason'] = ch === undefined ? 'missing' : 'invalid'
        if (reason === 'missing') missingCount++
        else invalidCharCount++
        invalidCells.push({ x: rx, y: ry, offset: off, ch: ch ?? '', reason })
        if (invalidCells.length <= MAX_CELL_DIAGS) {
          const code = reason === 'missing' ? 'pvf.greed.missingCell' : 'pvf.greed.invalidChar'
          const key = `${rx},${ry}`
          if (!seen.has(code + '|' + key)) {
            seen.add(code + '|' + key)
            diagnostics.push({
              code,
              level: 'warn',
              message:
                reason === 'missing'
                  ? `[greed] 格 (${rx},${ry}) 缺少字符（offset ${off}）→ 按 0 解码`
                  : `[greed] 格 (${rx},${ry}) 非法字符 '${JSON.stringify(ch)}'（非 A..P）→ 按 0 解码（旧行为静默，t65/B-18 起诊断）`,
              key,
            })
          }
        }
      }
    }
    doorGrid.push(row)
  }

  const warnings: string[] = []
  warnings.push(
    `[map.greed] [greed] 门掩码解码 A..P→0..15（每格 2 字符；1=右/2=上/4=左/8=下）为代码推断、非 PC 实证（t65/B-18 provisional；登记 ext:map.greedDoorMask）`,
  )
  if (invalidCount > 0) {
    const sample = invalidCells
      .slice(0, 8)
      .map((c) => `(${c.x},${c.y})${c.reason === 'missing' ? '缺失' : `='${JSON.stringify(c.ch)}'`}`)
      .join(', ')
    warnings.push(
      `[map.greed] [greed] 共 ${invalidCount} 格非法/缺失（缺失 ${missingCount}、非法字符 ${invalidCharCount}；${invalidCells.length > 8 ? '前 8 例: ' : ''}${sample}）→ 按 0 解码（t65/B-18：不再静默；provisional 回退；登记 ext:map.greedUnknownCode）`,
    )
  }
  return {
    doorGrid,
    warnings: Array.from(new Set(warnings)),
    diagnostics,
    invalidCells,
    totalCells: w * h,
    invalidCount,
  }
}