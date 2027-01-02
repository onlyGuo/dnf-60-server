// t17 验收测试用 TS 解析 hook：让 `node --experimental-transform-types --import ./tests/acceptance/ts-resolve-hook.mjs --test ...`
// 能解析 src 中无扩展名的相对导入（tsconfig moduleResolution=bundler 习惯），同时不干扰已带扩展名的导入。
import { registerHooks } from 'node:module'
import fs from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      context.parentURL &&
      context.parentURL.startsWith('file:')
    ) {
      try {
        const base = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier)
        for (const cand of [base, `${base}.ts`, `${base}.mts`, path.join(base, 'index.ts')]) {
          if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
            return { url: pathToFileURL(cand).href, shortCircuit: true }
          }
        }
      } catch {
        // 交给默认解析器
      }
    }
    return nextResolve(specifier, context)
  },
})
