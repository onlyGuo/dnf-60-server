// t76 扫描范围：全量发现 web-client/src 下所有 .ts（递归），并报告未纳入扫描清单的文件。
// 目的：关闭 R5-04 类「新文件不在 DEFAULT_SRC_FILES/DEFAULT_SCAN_FILES → 永不扫描」盲区；
// 两个门禁脚本共用本模块，清单不再依赖手写列表。
import fs from 'node:fs'
import path from 'node:path'

export function discoverSrcFiles(root) {
  const base = path.join(root, 'web-client', 'src')
  const out = []
  const walk = (dir) => {
    let entries
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      const full = path.join(dir, e.name)
      if (e.isDirectory()) walk(full)
      else if (e.isFile() && e.name.endsWith('.ts') && !e.name.endsWith('.d.ts')) {
        out.push(path.relative(root, full).split(path.sep).join('/'))
      }
    }
  }
  walk(base)
  return out.sort()
}

// 给入门禁的「未扫描源文件」覆盖检查：scanned=实际传给扫描器的文件；discovered=src 全量。
// 返回 { discovered, scanned, missing, extra }；missing 非空即 coverage gap finding。
export function coverageOf(root, scanned) {
  const discovered = discoverSrcFiles(root)
  const scannedSet = new Set((scanned ?? []).map((s) => String(s).split(path.sep).join('/')))
  const discSet = new Set(discovered)
  const missing = discovered.filter((f) => !scannedSet.has(f))
  const extra = [...scannedSet].filter((f) => !discSet.has(f) && /^web-client\/src\//.test(f))
  return { discovered: discovered.length, scanned: [...scannedSet].length, missing, extra, files: discovered }
}
