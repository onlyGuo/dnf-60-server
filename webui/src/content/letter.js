// 「写给勇士的一封信」：原文在 letter.md（照原文渲染，不改写）。
// 这里只把原文切成 标题 / 副标题 / 正文 / 末尾的加群信息 四段，供信件页与首页预览使用。
import raw from './letter.md?raw'

const text = raw.replace(/\r\n/g, '\n')
const lines = text.split('\n')
const h1 = lines.findIndex((l) => /^#\s+/.test(l))
const h2 = lines.findIndex((l) => /^##\s+/.test(l))

/** 标题（# 行） */
export const title = h1 >= 0 ? lines[h1].replace(/^#\s+/, '').trim() : '写给勇士的一封信'
/** 副标题（## 行） */
export const subtitle = h2 >= 0 ? lines[h2].replace(/^##\s+/, '').trim() : ''

// 末尾的引用块（> 勇士集结地 · QQ 群 …）作为加群卡片，其余为正文
const rest = lines.slice(Math.max(h1, h2) + 1)
let quoteStart = rest.length
while (quoteStart > 0 && (/^>/.test(rest[quoteStart - 1]) || !rest[quoteStart - 1].trim())) quoteStart--
const quoteLines = rest.slice(quoteStart).filter((l) => /^>/.test(l))
let body = rest.slice(0, quoteStart)
// 去掉正文末尾的分隔线（它分隔的是正文与加群信息）
while (body.length && (!body[body.length - 1].trim() || /^---\s*$/.test(body[body.length - 1]))) body.pop()

/** 正文 Markdown（不含标题与加群信息） */
export const bodyMd = body.join('\n').trim() + '\n'
/** 加群信息原文（引用块内的 Markdown） */
export const cardMd = quoteLines.map((l) => l.replace(/^>\s?/, '')).join('\n').trim()
/** QQ 群号 */
export const qqGroup = (/QQ\s*群[：:]\s*\*{0,2}(\d{5,12})/.exec(cardMd) || /(\d{6,12})/.exec(cardMd) || [])[1] || '866626769'
/** 进群暗号 */
export const qqPhrase = (/暗号[：:]\s*["“]([^"”]+)["”]/.exec(cardMd) || [])[1] || ''
/** 加群信息的第一行文字（如「勇士集结地 · QQ 群：866626769」去掉加粗） */
export const cardTitle = (cardMd.split('\n')[0] || '').replace(/\*\*/g, '').split(/[·•]/)[0].trim() || '勇士集结地'

/** 正文段落（纯文本，首页预览用） */
export const paragraphs = bodyMd.split(/\n{2,}/).map((p) => p.trim()).filter((p) => p && !/^---$/.test(p))
/** 落款（以 —— 开头的加粗行） */
export const signature = (paragraphs.find((p) => /^\*\*——/.test(p)) || '').replace(/\*\*/g, '').trim()
