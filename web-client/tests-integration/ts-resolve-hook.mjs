// Node 24 的 ESM 解析不识别无扩展名相对导入；本 hook 在任何相对说明符没有扩展名且同名 .ts 存在时补 .ts，
// 配合 `node --experimental-transform-types` 加载 src/a12Client.ts、src/dungeonEngine.ts 及其依赖。
import { registerHooks } from 'node:module'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      context.parentURL &&
      !/\.[a-z0-9]+$/i.test(specifier)
    ) {
      try {
        const base = new URL(specifier, context.parentURL)
        const p = fileURLToPath(base) + '.ts'
        if (fs.existsSync(p)) return { url: base.href + '.ts', shortCircuit: true }
      } catch {
        // fallthrough to default resolver
      }
    }
    return nextResolve(specifier, context)
  },
})