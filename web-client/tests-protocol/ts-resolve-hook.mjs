// Node 24 的 ESM 解析不识别无扩展名相对导入；tsconfig 用 moduleResolution=bundler（src 内习惯省略 .ts）。
// 本 hook 只在相对说明符没有扩展名且同名 .ts 文件存在时补上 .ts，让 `node --test tests-protocol/*.test.ts`
// 能直接加载 src/protocol/** 与 src/a12Client.ts（配合 --experimental-transform-types 支持参数属性）。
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
