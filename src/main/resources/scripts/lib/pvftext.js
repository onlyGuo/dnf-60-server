// @kind library
// @name pvftext
// @title PVF 文本分词
// @category 公共库
// @desc 把 pvf.text() 的原始脚本切成 token（对应 A12 ItemScriptTokens / ReadDropSections）：[标签]、`字符串`、<n::key>、数字；去掉 // 注释。供物品/商城/抽奖/副职业等规则解析使用，结果按路径缓存在本线程。

'use strict';

const cache = new Map();
const CACHE_MAX = 512;

/**
 * 分词。规则：
 *  - `//` 到行尾为注释（反引号字符串内除外）；
 *  - `[...]` 整体为一个 token（标签可含空格，如 [stackable type]）；
 *  - 反引号字符串整体为一个 token，保留两侧反引号（与 A12 比较时一致，如 "`[waste]`"）；
 *  - `<...>` 整体为一个 token；其余按空白切分。
 * @param {string} text
 * @returns {string[]}
 */
function tokenize(text) {
  const out = [];
  if (!text) return out;
  const lines = String(text).split('\n');
  const re = /`[^`]*`?|\[[^\]\n]*\]|<[^>\n]*>|[^\s`\u3000]+/g;
  for (let line of lines) {
    // 去注释：第一个不在反引号内的 //
    let c = line.indexOf('//');
    while (c >= 0) {
      let ticks = 0;
      for (let k = line.indexOf('`'); k >= 0 && k < c; k = line.indexOf('`', k + 1)) ticks++;
      if (ticks % 2 === 0) { line = line.substring(0, c); break; }
      c = line.indexOf('//', c + 2);
    }
    const m = line.match(re);
    if (m) for (const t of m) out.push(t);
  }
  return out;
}

/**
 * 读取并分词（按路径缓存）。
 * @param {string} path PVF 路径（如 'etc/newcashshop.etc'、ItemDef.path）
 * @returns {string[]} 文件不存在返回 []
 */
function tokens(path) {
  if (!path) return [];
  const key = String(path).toLowerCase();
  const hit = cache.get(key);
  if (hit) return hit;
  const t = tokenize(pvf.text(key) || pvf.text(String(path)) || '');
  if (cache.size >= CACHE_MAX) cache.clear();
  cache.set(key, t);
  return t;
}

/** 是否为标签 token（[xxx]）。 */
function isTag(t) {
  return typeof t === 'string' && t.length >= 2 && t[0] === '[' && t[t.length - 1] === ']';
}

/**
 * A12 ReadDropSections：顶层标签 → 其后直到下一个标签前的值列表；块标签（有对应 [/xxx]）取到结束标签为止。同名标签取第一个。
 * @param {string[]} toks
 * @returns {Object<string, string[]>}
 */
function sections(toks) {
  // 先记录每个结束标签最后出现的位置，判断某标签是否为块标签
  const closes = new Map();
  for (let k = 0; k < toks.length; k++) if (isTag(toks[k]) && toks[k][1] === '/') closes.set(toks[k], k);
  const out = {};
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (!isTag(t) || t[1] === '/') continue;
    const close = '[/' + t.substring(1);
    const last = closes.has(close) ? closes.get(close) : -1;
    let end = -1;
    if (last > i) for (let k = i + 1; k <= last; k++) if (toks[k] === close) { end = k; break; }
    let vals;
    if (end > 0) {
      vals = toks.slice(i + 1, end);
    } else {
      vals = [];
      for (let k = i + 1; k < toks.length && !isTag(toks[k]); k++) vals.push(toks[k]);
    }
    if (!(t in out)) out[t] = vals;
    if (end > 0) i = end;
  }
  return out;
}

/**
 * 某标签后的值（直到下一个标签或结束标签）。
 * @param {string[]} toks
 * @param {string} tag 例 '[minimum level]'
 * @returns {string[]|null} 找不到返回 null
 */
function values(toks, tag) {
  const i = toks.indexOf(tag);
  if (i < 0) return null;
  const close = '[/' + tag.substring(1);
  const block = toks.indexOf(close, i + 1) > 0;
  const out = [];
  for (let k = i + 1; k < toks.length; k++) {
    if (toks[k] === close) return out;
    if (!block && isTag(toks[k])) return out; // 非块标签：遇到下一个标签结束
    out.push(toks[k]);
  }
  return out;
}

/**
 * 解析非负整数（A12 CommerceNumber：只接受十进制整数，可带 + 号）。
 * @param {string} t
 * @returns {number|null}
 */
function num(t) {
  if (t == null) return null;
  const s = String(t).trim();
  if (!/^[+-]?\d+$/.test(s)) return null;
  return parseInt(s, 10);
}

/** 解析实数，失败返回 null。 */
function real(t) {
  if (t == null) return null;
  const v = Number(String(t).trim());
  return isFinite(v) ? v : null;
}

/** 去掉反引号。 */
function unquote(t) {
  const s = String(t == null ? '' : t);
  return s.length >= 2 && s[0] === '`' && s[s.length - 1] === '`' ? s.substring(1, s.length - 1) : s;
}

/**
 * 物品脚本的分词（ItemDef.path）。
 * @param {number} itemId
 * @returns {string[]}
 */
function itemTokens(itemId) {
  const d = itemId > 0 ? pvf.items.get(itemId) : null;
  return d ? tokens(d.path) : [];
}

/**
 * .lst 列表 → {编号: 相对路径}（去反引号）。
 * @param {string} path
 * @returns {Object<number,string>}
 */
function list(path) {
  const t = tokens(path);
  const out = {};
  for (let i = 0; i + 1 < t.length; i++) {
    const id = num(t[i]);
    if (id != null && t[i + 1][0] === '`') { out[id] = unquote(t[i + 1]); i++; }
  }
  return out;
}

/** 清空缓存（PVF 重新加载后调用）。 */
function clearCache() {
  cache.clear();
}

module.exports = { tokenize, tokens, sections, values, num, real, unquote, itemTokens, list, isTag, clearCache };
