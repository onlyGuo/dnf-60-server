import { http, request, upload, withToken, buildUrl } from './http.js'

const enc = encodeURIComponent

// ---------------- 登录 / 个人 ----------------
export const authApi = {
  login: (username, password) => http.post('/api/auth/login', { username, password }, { silent: true }),
  register: (username, password) => http.post('/api/auth/register', { username, password }, { silent: true }),
  logout: () => http.post('/api/auth/logout', null, { silent: true }),
  me: () => http.get('/api/auth/me'),
  changePassword: (oldPassword, newPassword) => http.post('/api/auth/password', { oldPassword, newPassword }, { silent: true }),
}

// ---------------- 门户公开接口 ----------------
export const portalApi = {
  status: (opts) => http.get('/api/portal/status', null, opts),
  news: (limit = 20) => http.get('/api/portal/news', { limit }),
  rank: (type = 'level', limit = 50) => http.get('/api/portal/rank', { type, limit }),
  patchInfo: () => http.get('/api/patch/info', null, { silent: true }),
  launcherConfig: () => http.get('/api/launcher/config', null, { silent: true }),
}

// ---------------- 控制台：仪表盘 / 会话 / 日志 / 审计 ----------------
export const adminApi = {
  dashboard: (opts) => http.get('/api/admin/dashboard', null, opts),
  sessions: (opts) => http.get('/api/admin/sessions', null, opts),
  kickSession: (id) => http.post(`/api/admin/sessions/${id}/kick`),
  broadcast: (message) => http.post('/api/admin/broadcast', { message }),
  logs: (after = 0, limit = 500) => http.get('/api/admin/logs', { after, limit }, { silent: true }),
  clearLogs: () => http.post('/api/admin/logs/clear'),
  logStreamUrl: () => withToken('/api/admin/logs/stream'),
  audit: (params) => http.get('/api/admin/audit', params),
}

// ---------------- 客户端崩溃与诊断日志 ----------------
export const crashApi = {
  list: (params) => http.get('/api/admin/crashes', params),
  get: (id) => http.get(`/api/admin/crashes/${id}`),
  remove: (id) => http.del(`/api/admin/crashes/${id}`),
  clear: () => http.post('/api/admin/crashes/clear'),
}

// ---------------- 账号 ----------------
export const accountApi = {
  list: (params) => http.get('/api/admin/accounts', params),
  get: (id) => http.get(`/api/admin/accounts/${id}`),
  create: (body) => http.post('/api/admin/accounts', body),
  update: (id, body) => http.put(`/api/admin/accounts/${id}`, body),
  resetPassword: (id, password) => http.post(`/api/admin/accounts/${id}/password`, { password }),
  kick: (id) => http.post(`/api/admin/accounts/${id}/kick`),
  remove: (id) => http.del(`/api/admin/accounts/${id}`),
}

// ---------------- 角色 ----------------
export const characterApi = {
  list: (params) => http.get('/api/admin/characters', params),
  get: (id) => http.get(`/api/admin/characters/${id}`),
  update: (id, body) => http.put(`/api/admin/characters/${id}`, body),
  giveItem: (id, body) => http.post(`/api/admin/characters/${id}/items`, body),
  removeItem: (id, space, slot) => http.del(`/api/admin/characters/${id}/items/${space}/${slot}`),
  completeQuest: (id, questId) => http.post(`/api/admin/characters/${id}/quests/complete`, questId == null ? {} : { questId }),
  action: (id, action, body) => http.post(`/api/admin/characters/${id}/action/${enc(action)}`, body || {}),
  mail: (id, body) => http.post(`/api/admin/characters/${id}/mail`, body),
  kick: (id) => http.post(`/api/admin/characters/${id}/kick`),
  remove: (id) => http.del(`/api/admin/characters/${id}`),
  restore: (id) => http.post(`/api/admin/characters/${id}/restore`),
}

// ---------------- 数据库 ----------------
export const dbApi = {
  tables: () => http.get('/api/admin/db/tables'),
  columns: (t) => http.get(`/api/admin/db/tables/${enc(t)}/columns`),
  ddl: (t) => http.get(`/api/admin/db/tables/${enc(t)}/ddl`),
  rows: (t, body) => http.post(`/api/admin/db/tables/${enc(t)}/rows`, body),
  update: (t, key, values) => http.post(`/api/admin/db/tables/${enc(t)}/update`, { key, values }),
  insert: (t, values) => http.post(`/api/admin/db/tables/${enc(t)}/insert`, values),
  remove: (t, key) => http.post(`/api/admin/db/tables/${enc(t)}/delete`, key),
  query: (sql, maxRows) => http.post('/api/admin/db/query', { sql, maxRows }, { timeout: 120000, silent: true }),
}

// ---------------- 客户端文件 ----------------
export const fileApi = {
  status: (opts) => http.get('/api/admin/files/status', null, opts),
  list: (dir = '') => http.get('/api/admin/files', { dir }),
  upload: (dir, files, paths, onProgress) => {
    const fd = new FormData()
    files.forEach((f) => fd.append('files', f))
    if (paths) paths.forEach((p) => fd.append('paths', p))
    return upload('/api/admin/files/upload', fd, { query: { dir }, onProgress })
  },
  mkdir: (path) => http.post('/api/admin/files/mkdir', { path }),
  rename: (from, to) => http.post('/api/admin/files/rename', { from, to }),
  remove: (path) => http.del('/api/admin/files', { path }),
  meta: (path, category, required) => http.put('/api/admin/files/meta', { path, category, required }),
  rescan: () => http.post('/api/admin/files/rescan'),
  /** 清空当前查看版本的全部文件（confirm = 版本代号；激活版本会被拒绝） */
  clear: (confirm) => http.post('/api/admin/files/clear', { confirm }, { timeout: 300000 }),
  downloadUrl: (path) => withToken(buildUrl('/api/admin/files/download', { path })),
  text: (path, charset = 'GBK') => http.get('/api/admin/files/text', { path, charset }),
  saveText: (path, content, charset = 'GBK') => request('POST', '/api/admin/files/text', { query: { charset }, body: { path, content } }),
}

// ---------------- 协议脚本 ----------------
export const scriptApi = {
  list: (opts) => http.get('/api/admin/scripts', null, opts),
  get: (id) => http.get(`/api/admin/scripts/${id}`),
  create: (body) => http.post('/api/admin/scripts', body),
  update: (id, body) => http.put(`/api/admin/scripts/${id}`, body),
  remove: (id) => http.del(`/api/admin/scripts/${id}`),
  validate: (content, kind) => http.post('/api/admin/scripts/validate', { content, kind }, { silent: true, timeout: 15000 }),
  revisions: (id) => http.get(`/api/admin/scripts/${id}/revisions`),
  revision: (revId) => http.get(`/api/admin/scripts/revisions/${revId}`),
  builtin: (id) => http.get(`/api/admin/scripts/${id}/builtin`),
  reset: (id) => http.post(`/api/admin/scripts/${id}/reset`),
  reload: () => http.post('/api/admin/scripts/reload'),
  eval: (code, sessionId) => http.post('/api/admin/scripts/eval', { code, sessionId: sessionId ?? null }, { timeout: 40000, silent: true }),
  typings: () => request('GET', '/api/admin/scripts/typings', { responseType: 'text', silent: true }),
  /** 全部公共库源码 [{ id, name, version, content }]，注入编辑器后 require('库名') 有补全 */
  librarySources: () => http.get('/api/admin/scripts/library-sources', null, { silent: true }),
}

// ---------------- 公告 ----------------
export const newsApi = {
  list: () => http.get('/api/admin/news'),
  create: (body) => http.post('/api/admin/news', body),
  update: (id, body) => http.put(`/api/admin/news/${id}`, body),
  remove: (id) => http.del(`/api/admin/news/${id}`),
}

// ---------------- PVF（浏览 + 编辑 + 一键应用，PvfAdminController） ----------------
export const pvfApi = {
  list: (dir = '') => http.get('/api/admin/pvf/list', { dir }, { silent: true }),
  search: (q, limit = 300) => http.get('/api/admin/pvf/search', { q, limit }),
  /** pending=true 时返回待应用版本；charset 为 CP949 / GBK，缺省按文件类型 */
  file: (path, { pending = false, charset } = {}) => http.get('/api/admin/pvf/file', { path, pending: pending || undefined, charset }, { silent: true }),
  string: (link) => http.get('/api/admin/pvf/string', { link }),
  reload: () => http.post('/api/admin/pvf/reload', null, { timeout: 180000 }),
  /** 保存文本为待应用变更（与原文件相同时自动撤销，返回 unchanged=true） */
  save: (body) => http.put('/api/admin/pvf/file', body, { silent: true, timeout: 60000 }),
  /** 上传文件替换/新增（multipart：file、path、note），返回 { promise, abort } */
  upload: (file, path, note, onProgress) => {
    const fd = new FormData()
    fd.append('file', file)
    if (path) fd.append('path', path)
    if (note) fd.append('note', note)
    return upload('/api/admin/pvf/file/upload', fd, { onProgress })
  },
  markDelete: (path, note) => http.del('/api/admin/pvf/file', { path, note }),
  pending: (opts) => http.get('/api/admin/pvf/pending', null, opts),
  discard: (path) => http.del('/api/admin/pvf/pending', { path }),
  diff: (path) => http.get('/api/admin/pvf/pending/diff', { path }, { timeout: 60000 }),
  apply: (force = false) => http.post('/api/admin/pvf/apply', { force }, { silent: true }),
  applyStatus: (id, opts) => http.get('/api/admin/pvf/apply/status', { id }, { silent: true, ...opts }),
  backups: () => http.get('/api/admin/pvf/backups'),
  restore: (name) => http.post('/api/admin/pvf/backups/restore', { name }, { silent: true }),
}

// ---------------- 服务器设置与频道（ServerAdminController，超级管理员） ----------------
export const serverApi = {
  settings: (opts) => http.get('/api/admin/server/settings', null, opts),
  saveSettings: (body) => http.put('/api/admin/server/settings', body, { silent: true }),
  resolve: () => http.post('/api/admin/server/settings/resolve', null, { timeout: 30000 }),
  channels: (opts) => http.get('/api/admin/server/channels', null, opts),
  createChannel: (body) => http.post('/api/admin/server/channels', body, { silent: true }),
  updateChannel: (id, body) => http.put(`/api/admin/server/channels/${id}`, body, { silent: true }),
  deleteChannel: (id) => http.del(`/api/admin/server/channels/${id}`, null, { timeout: 30000 }),
  start: (id) => http.post(`/api/admin/server/channels/${id}/start`, null, { timeout: 30000 }),
  stop: (id) => http.post(`/api/admin/server/channels/${id}/stop`, null, { timeout: 30000 }),
  restart: (id) => http.post(`/api/admin/server/channels/${id}/restart`, null, { timeout: 30000 }),
}

// ---------------- 客户端版本（VersionAdminController） ----------------
export const versionApi = {
  list: (opts) => http.get('/api/admin/versions', null, opts),
  get: (code) => http.get(`/api/admin/versions/${enc(code)}`),
  create: (body) => http.post('/api/admin/versions', body, { silent: true, timeout: 60000 }),
  update: (code, body) => http.put(`/api/admin/versions/${enc(code)}`, body, { silent: true }),
  remove: (code) => http.del(`/api/admin/versions/${enc(code)}`, null, { timeout: 60000 }),
  /** 激活：断开在线玩家并切换运行时（重新加载 PVF 可能需要数十秒） */
  activate: (code) => http.post(`/api/admin/versions/${enc(code)}/activate`, null, { silent: true, timeout: 300000 }),
}

// ---------------- MCP（McpAdminController，超级管理员） ----------------
export const mcpApi = {
  info: () => http.get('/api/admin/mcp/info'),
  tokens: () => http.get('/api/admin/mcp/tokens'),
  /** 响应中的 token 为明文，只返回这一次 */
  createToken: (body) => http.post('/api/admin/mcp/tokens', body, { silent: true }),
  setEnabled: (id, enabled) => http.put(`/api/admin/mcp/tokens/${id}`, { enabled }),
  removeToken: (id) => http.del(`/api/admin/mcp/tokens/${id}`),
}

// ---------------- PVF 静态目录（PvfCatalogController，可能尚未就绪） ----------------
export const catalogApi = {
  items: (params) => http.get('/api/admin/pvf/items', params, { silent: true }),
  item: (id) => http.get(`/api/admin/pvf/items/${id}`, null, { silent: true }),
  categories: () => http.get('/api/admin/pvf/item-categories', null, { silent: true }),
  quests: (params) => http.get('/api/admin/pvf/quests', params, { silent: true }),
  dungeons: (params) => http.get('/api/admin/pvf/dungeons', params, { silent: true }),
  jobs: () => http.get('/api/admin/pvf/jobs', null, { silent: true }),
}

/** 物品图标地址（<img> 无法带请求头，附加 token） */
export function iconUrl(item) {
  if (!item) return ''
  if (item.iconUrl) return withToken(item.iconUrl)
  if (item.iconImg) return withToken(buildUrl('/api/admin/pvf/icon', { img: item.iconImg, frame: item.iconFrame ?? 0 }))
  return ''
}
