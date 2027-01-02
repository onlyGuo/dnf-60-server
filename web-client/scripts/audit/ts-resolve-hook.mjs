// t85 只读辅助：让 Node 24 在加载 web-client/src 的 .ts 模块时解析省略扩展名的相对导入（如 './profileData'）。
// 仅用于 scripts/audit 的行为探针（physicsProfile.ts / dungeonEngine.ts 的导入链）；不修改产品源码。
export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context)
  } catch (err) {
    if (err?.code === 'ERR_MODULE_NOT_FOUND' && (specifier.startsWith('./') || specifier.startsWith('../')) && !/\.[a-z0-9]+$/i.test(specifier)) {
      for (const cand of [`${specifier}.ts`, `${specifier}/index.ts`, `${specifier}.mjs`]) {
        try {
          return await nextResolve(cand, context)
        } catch {
          // try next
        }
      }
    }
    throw err
  }
}
