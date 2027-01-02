// Node 24 ESM 解析钩子：把无扩展名的相对说明符补成 .ts（与 tests-protocol/ts-resolve-hook.mjs 同法）。
// 目的：`node --experimental-transform-types --import ./tests-protocol-ui/ts-resolve-hook.mjs --test "tests-protocol-ui/*.test.ts"`
// 可直接加载 src/protocol-ui/**、src/protocol/** 与 src/a12Client.ts。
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
        // fallthrough
      }
    }
    return nextResolve(specifier, context)
  },
})
