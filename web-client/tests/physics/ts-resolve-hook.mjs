// Node TS 单测解析 hook：让 `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test ...`
// 能解析 src/data 中无扩展名的相对导入（tsconfig 为 bundler 解析；这里在 Node 侧补齐 .ts 后缀）。
import { registerHooks } from 'node:module'
import { existsSync, statSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      context.parentURL &&
      context.parentURL.startsWith('file:')
    ) {
      const base = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier)
      for (const cand of [base, `${base}.ts`, `${base}.mts`, path.join(base, 'index.ts')]) {
        try {
          if (existsSync(cand) && statSync(cand).isFile()) {
            return { url: pathToFileURL(cand).href, shortCircuit: true }
          }
        } catch {
          // ignore
        }
      }
    }
    return nextResolve(specifier, context)
  },
})
