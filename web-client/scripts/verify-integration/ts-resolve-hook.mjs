// t44 独立复核用 TS 解析 hook（verifier 自建，不依赖 tests-integration/ts-resolve-hook.mjs）。
import { registerHooks } from 'node:module'
import { existsSync, statSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'

registerHooks({
  resolve(specifier, context, nextResolve) {
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL && context.parentURL.startsWith('file:')) {
      const base = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier)
      for (const cand of [base, `${base}.ts`, `${base}.mts`, path.join(base, 'index.ts')]) {
        try {
          if (existsSync(cand) && statSync(cand).isFile()) return { url: pathToFileURL(cand).href, shortCircuit: true }
        } catch {
          // ignore
        }
      }
    }
    return nextResolve(specifier, context)
  },
})