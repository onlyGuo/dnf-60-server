// 最小 Node 内建模块类型声明：仓库 devDependencies 未包含 @types/node，
// 这里只声明 tests/data-pvf 实际用到的 API，供 `tsc -p tests/data-pvf/tsconfig.json --noEmit`
// 对测试自身做类型检查（不引入额外依赖）。
declare module 'node:test' {
  const test: (name: string, fn: () => void | Promise<void>) => void
  export default test
}

declare module 'node:assert/strict' {
  interface AssertStrict {
    ok(value: unknown, message?: string): asserts value
    equal(actual: unknown, expected: unknown, message?: string): void
    notEqual(actual: unknown, expected: unknown, message?: string): void
    deepEqual(actual: unknown, expected: unknown, message?: string): void
    deepStrictEqual(actual: unknown, expected: unknown, message?: string): void
  }
  const assert: AssertStrict
  export default assert
}

declare module 'node:fs' {
  interface Stats {
    size: number
    isFile(): boolean
  }
  const fs: {
    readFileSync(path: string | URL, encoding: 'utf8' | 'utf-8'): string
    readFileSync(path: string | URL): Uint8Array
    writeFileSync(path: string | URL, data: string | Uint8Array, encoding?: string): void
    existsSync(path: string | URL): boolean
    statSync(path: string | URL): Stats
    mkdirSync(path: string | URL, options?: { recursive?: boolean }): void
    readdirSync(path: string | URL): string[]
  }
  export default fs
}

declare module 'node:path' {
  const path: {
    resolve(...paths: string[]): string
    join(...paths: string[]): string
    dirname(p: string): string
  }
  export default path
}

declare module 'node:url' {
  export function fileURLToPath(url: string | URL): string
  export function pathToFileURL(path: string): URL
}

declare module 'node:module' {
  export function registerHooks(hooks: {
    resolve?: (specifier: string, context: any, nextResolve: (specifier: string, context: any) => any) => any
  }): void
}
