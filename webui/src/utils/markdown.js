// Markdown 渲染（文档中心与「写给勇士的一封信」）：marked + highlight.js（按需注册语言，全部本地打包）
// 内容来自仓库内的 src/content/**/*.md（构建时打包），不渲染任何用户输入。
import { Marked } from 'marked'
import hljs from 'highlight.js/lib/core'
import javascript from 'highlight.js/lib/languages/javascript'
import typescript from 'highlight.js/lib/languages/typescript'
import json from 'highlight.js/lib/languages/json'
import bash from 'highlight.js/lib/languages/bash'
import powershell from 'highlight.js/lib/languages/powershell'
import yaml from 'highlight.js/lib/languages/yaml'
import ini from 'highlight.js/lib/languages/ini'
import sql from 'highlight.js/lib/languages/sql'
import xml from 'highlight.js/lib/languages/xml'
import java from 'highlight.js/lib/languages/java'
import dockerfile from 'highlight.js/lib/languages/dockerfile'
import plaintext from 'highlight.js/lib/languages/plaintext'

hljs.registerLanguage('javascript', javascript)
hljs.registerLanguage('typescript', typescript)
hljs.registerLanguage('json', json)
hljs.registerLanguage('bash', bash)
hljs.registerLanguage('powershell', powershell)
hljs.registerLanguage('yaml', yaml)
hljs.registerLanguage('ini', ini)
hljs.registerLanguage('sql', sql)
hljs.registerLanguage('xml', xml)
hljs.registerLanguage('java', java)
hljs.registerLanguage('dockerfile', dockerfile)
hljs.registerLanguage('plaintext', plaintext)
const ALIAS = { js: 'javascript', ts: 'typescript', sh: 'bash', shell: 'bash', ps1: 'powershell', pwsh: 'powershell', yml: 'yaml', toml: 'ini', html: 'xml', text: 'plaintext', txt: 'plaintext', docker: 'dockerfile', 'd.ts': 'typescript' }
const LABEL = { javascript: 'JavaScript', typescript: 'TypeScript', json: 'JSON', bash: 'Shell', powershell: 'PowerShell', yaml: 'YAML', ini: 'INI', sql: 'SQL', xml: 'XML', java: 'Java', dockerfile: 'Dockerfile', plaintext: '文本' }

export function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
function stripTags(s) {
  return String(s).replace(/<[^>]+>/g, '')
}
function decodeEntities(s) {
  return String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
}

/** 标题锚点：保留中文、字母、数字，其余字符折叠为 - */
export function slugify(text) {
  return decodeEntities(stripTags(text)).trim().toLowerCase()
    .replace(/[`~!@#$%^&*()+=[\]{}|\\;:'",.<>/?，。、；：「」『』（）【】《》？！…—·]+/g, ' ')
    .trim().replace(/\s+/g, '-').slice(0, 80) || 'section'
}

export function highlight(code, lang) {
  const l = ALIAS[lang] || lang
  if (l && hljs.getLanguage(l)) {
    try { return hljs.highlight(code, { language: l, ignoreIllegals: true }).value } catch { /* 退回纯文本 */ }
  }
  return escapeHtml(code)
}

const CALLOUTS = { NOTE: ['note', '说明', 'info'], TIP: ['tip', '提示', 'zap'], IMPORTANT: ['important', '重要', 'star'], WARNING: ['warning', '注意', 'alert'], CAUTION: ['danger', '警告', 'alert'], DANGER: ['danger', '危险', 'alert'] }
const ICON_PATH = {
  info: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01',
  zap: 'M13 2 3 14h9l-1 8 10-12h-9l1-8z',
  star: 'M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z',
  alert: 'M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0zM12 9v4M12 17h.01',
}
const svg = (name) => `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICON_PATH[name]}"/></svg>`

/**
 * 渲染 Markdown。返回 { html, headings: [{ depth, text, id }], title }
 * opts.headingIds=false 时不加锚点（信件页）；opts.idPrefix 为锚点前缀
 */
export function renderMarkdown(src, opts = {}) {
  const headings = []
  const used = new Map()
  const withIds = opts.headingIds !== false
  const m = new Marked({ gfm: true, breaks: false })
  m.use({
    renderer: {
      heading({ tokens, depth }) {
        const inner = this.parser.parseInline(tokens)
        const text = decodeEntities(stripTags(inner))
        if (!withIds) return `<h${depth}>${inner}</h${depth}>\n`
        let id = (opts.idPrefix || '') + slugify(text)
        const n = used.get(id) || 0
        used.set(id, n + 1)
        if (n) id += '-' + n
        headings.push({ depth, text, id })
        const anchor = depth > 1 ? `<a class="md-anchor" href="#${id}" aria-label="链接到本节">#</a>` : ''
        return `<h${depth} id="${id}">${inner}${anchor}</h${depth}>\n`
      },
      code({ text, lang }) {
        const raw = (lang || '').trim().split(/\s+/)[0].toLowerCase()
        const l = ALIAS[raw] || raw
        const label = LABEL[l] || raw || '代码'
        return `<div class="md-code"><div class="md-code__bar"><span>${escapeHtml(label)}</span><button type="button" class="md-copy" data-copy>复制</button></div>`
          + `<pre><code class="hljs language-${escapeHtml(l || 'plaintext')}">${highlight(text, l)}</code></pre></div>\n`
      },
      table(token) {
        // 包一层可横向滚动的容器
        let header = ''
        for (const cell of token.header) header += this.tablecell(cell)
        let body = ''
        for (const row of token.rows) {
          let r = ''
          for (const cell of row) r += this.tablecell(cell)
          body += `<tr>${r}</tr>\n`
        }
        return `<div class="md-table"><table><thead><tr>${header}</tr></thead><tbody>${body}</tbody></table></div>\n`
      },
      blockquote({ tokens }) {
        const first = tokens[0]
        const mm = first && first.type === 'paragraph' && /^\[!(\w+)\]\s*/.exec(first.raw)
        if (mm && CALLOUTS[mm[1].toUpperCase()]) {
          const [cls, label, icon] = CALLOUTS[mm[1].toUpperCase()]
          const bodyMd = first.raw.slice(mm[0].length) + '\n\n' + tokens.slice(1).map((t) => t.raw).join('')
          const inner = m.parse(bodyMd)
          return `<div class="md-callout is-${cls}"><div class="md-callout__title">${svg(icon)}<span>${label}</span></div><div class="md-callout__body">${inner}</div></div>\n`
        }
        return `<blockquote>${this.parser.parse(tokens)}</blockquote>\n`
      },
      link({ href, title, tokens }) {
        const text = this.parser.parseInline(tokens)
        const ext = /^https?:\/\//i.test(href || '')
        const t = title ? ` title="${escapeHtml(title)}"` : ''
        return `<a href="${escapeHtml(href || '')}"${t}${ext ? ' target="_blank" rel="noopener"' : ''}>${text}</a>`
      },
    },
  })
  const html = m.parse(String(src || ''))
  const title = headings.find((h) => h.depth === 1)?.text || ''
  return { html, headings, title }
}

/** 纯文本（搜索用）：去掉代码围栏标记、Markdown 符号 */
export function plainText(md) {
  return String(md || '')
    .replace(/```[\s\S]*?```/g, (b) => b.replace(/```\w*/g, ' '))
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^[#>\-*|\s]+/gm, '')
    .replace(/[*_|]+/g, ' ')
}
