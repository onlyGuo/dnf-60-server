// t26 独立验证脚本的 ESM 解析钩子：把无扩展名的相对说明符补成 .ts（src 内使用 bundler 解析）。
// 与 tests-protocol/ts-resolve-hook.mjs 同法，单独放在 scripts/protocol/ 下以免依赖 tests 目录。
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
        // 继续走默认解析
      }
    }
    return nextResolve(specifier, context)
  },
})
