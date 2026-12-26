// 文档中心目录：Markdown 原文在同目录 *.md（构建时打包进文档页分块），标题取各文件的一级标题。
const files = import.meta.glob('./*.md', { query: '?raw', import: 'default', eager: true })

const GROUPS = [
  { group: '私有部署与 GM 运维', icon: 'rocket', items: ['deploy', 'mcp'] },
  { group: '架构与功能特色', icon: 'compass', items: ['overview', 'features'] },
  {
    group: 'JS 协议脚本开发', icon: 'code',
    items: ['script-basics', 'script-packets', 'script-session', 'script-globals', 'script-libs', 'script-runtime', 'script-debug', 'script-examples'],
  },
]

function titleOf(src, slug) {
  const m = /^#\s+(.+)$/m.exec(src || '')
  return m ? m[1].trim() : slug
}

export const DOC_GROUPS = GROUPS.map((g) => ({
  group: g.group,
  icon: g.icon,
  items: g.items.filter((s) => files['./' + s + '.md'] !== undefined).map((slug) => ({ slug, title: titleOf(files['./' + slug + '.md'], slug), group: g.group })),
}))
export const DOC_LIST = DOC_GROUPS.flatMap((g) => g.items)
export const DEFAULT_DOC = DOC_LIST[0]?.slug || 'overview'
export function docSource(slug) {
  return files['./' + slug + '.md'] ?? null
}
