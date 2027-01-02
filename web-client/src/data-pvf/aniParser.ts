// `.ani` 字段的统一入口（包装 pvfFormat.parseBinaryAni，补充诊断摘要与攻击框范围）。
// 说明：.ani 二进制解析的标签表与 t5 §8.1 修正都在 pvfFormat.ts；本模块只做纯函数摘要，供
// monsterAi 的攻击距离回退链与单测使用。
import { parseBinaryAni, type AniBox3D, type AniDef } from '../pvfFormat.ts'

export interface AniSummary {
  path: string
  frameCount: number
  totalMs: number
  loop: boolean
  shadow: boolean
  imageCount: number
  attackBoxCount: number
  damageBoxCount: number
  /** 攻击框水平远端距离（px）：max(|x|, |x+w|)，无攻击框时为 undefined。 */
  maxAttackReachPx?: number
}

export interface ParsedAni {
  ani: AniDef
  summary: AniSummary
  diagnostics: string[]
}

export function attackReachFromAni(ani: AniDef): number | undefined {
  let best = 0
  for (const f of ani.frames) {
    for (const b of f.attackBoxes) {
      const ext = Math.max(Math.abs(b.x), Math.abs(b.x + b.w))
      if (ext > best) best = ext
    }
  }
  return best > 0 ? best : undefined
}

/**
 * t48：从 `.ani` 帧的 0x0F 攻击框（`frames[].attackBoxes`）提取攻击距离候选。
 * 返回**正数 px**（本地坐标水平远端 `max(|x|, |x+w|)` 的最大值，无朝向符号；朝向镜像由引擎按 facing 处理）；
 * 无攻击框返回 undefined（A12 多数普攻 .ani 无 0x0F 帧框）。语义：攻击框是 3D 盒，非圆形距离；与 `monsterAi.resolveMonsterReach`
 * 的 `aniAttackReachPx` 输入契约一致（provisional：PC 端如何把盒转为「进入攻击距离」阈值未逐项实证）。
 */
export function aniAttackReachPx(ani: AniDef | null | undefined): number | undefined {
  if (!ani || !Array.isArray(ani.frames)) return undefined
  return attackReachFromAni(ani)
}

/** t48：取 `.ani` 帧 0x0F 攻击框（原始局部盒，不折算远端距离；供 t49 做逐帧判定）。无帧框返回 []。 */
export function attackBoxesFromAni(ani: AniDef | null | undefined): AniBox3D[] {
  if (!ani || !Array.isArray(ani.frames)) return []
  const out: AniBox3D[] = []
  for (const f of ani.frames) {
    if (Array.isArray(f.attackBoxes)) out.push(...f.attackBoxes)
  }
  return out
}

/**
 * t48：从 `.ani` 帧 0x0E 受击框（`frames[].damageBoxes`）提取 hurtbox 尺寸候选（AniBox3D 轴语义同 Box3D：
 * x/w = X 水平、y/h = Y 纵深、z/d = Z 高度）：halfW = max(|x|, |x+w|)、halfH = max(h/2)、height = max(z+d) 或 max(d)。
 * 无框返回 undefined（调用方走 `.mob/.chr`/回退）。**provisional：0x0E 帧框→受击盒尺寸语义未逐项实证**。
 */
export function damageBoxHurtDimsFromAni(ani: AniDef | null | undefined): { halfW: number; halfH?: number; height: number } | undefined {
  if (!ani || !Array.isArray(ani.frames)) return undefined
  let halfW = 0
  let height = 0
  let halfH: number | undefined
  for (const f of ani.frames) {
    for (const b of f.damageBoxes ?? []) {
      const hw = Math.max(Math.abs(b.x), Math.abs(b.x + b.w))
      if (hw > halfW) halfW = hw
      if (b.d > height) height = b.d
      if (typeof b.h === 'number' && b.h > 0) halfH = Math.max(halfH ?? 0, b.h / 2)
    }
  }
  if (halfW <= 0 && height <= 0) return undefined
  return { halfW, ...(halfH !== undefined ? { halfH } : {}), height }
}

export function summarizeAni(ani: AniDef): AniSummary {
  let attackBoxCount = 0
  let damageBoxCount = 0
  for (const f of ani.frames) {
    attackBoxCount += f.attackBoxes.length
    damageBoxCount += f.damageBoxes.length
  }
  const reach = attackReachFromAni(ani)
  return {
    path: ani.path,
    frameCount: ani.frames.length,
    totalMs: ani.totalMs,
    loop: ani.loop,
    shadow: ani.shadow,
    imageCount: ani.images.length,
    attackBoxCount,
    damageBoxCount,
    ...(reach !== undefined ? { maxAttackReachPx: reach } : {}),
  }
}

/** 解析一个 `.ani` 字节串；未知标签/损坏文件只进 diagnostics，不抛异常。 */
export function parseAniScript(path: string, data: Uint8Array): ParsedAni {
  const diagnostics: string[] = []
  const ani = parseBinaryAni(path, data, diagnostics)
  return { ani, summary: summarizeAni(ani), diagnostics }
}
