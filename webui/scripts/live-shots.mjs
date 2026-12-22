// 针对真实后端的截图检查（开发用）：无头 Edge + CDP，自动登录，逐页截图并收集控制台错误。
//   node scripts/live-shots.mjs                 全部页面，1920×1080 与 1366×768
//   SHOTS=scripts-edit,db node scripts/live-shots.mjs   只跑名称包含这些关键字的步骤
//   SIZES=1920x1080 THEME=dark BASE=http://localhost:8080 OUT=scripts/shots
// 只做只读操作（打开页面、打开对话框、输入搜索、执行 SELECT / 只读 JS），不会修改任何数据。
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BASE = process.env.BASE || 'http://localhost:8080'
const OUT = path.resolve(root, process.env.OUT || 'scripts/shots')
const SIZES = (process.env.SIZES || '1920x1080,1366x768').split(',').map((s) => s.split('x').map(Number))
const ONLY = (process.env.SHOTS || '').split(',').filter(Boolean)
const USER = process.env.DNF_USER || 'admin'
const PASS = process.env.DNF_PASS || '908091e06908'
const browser = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find((p) => fs.existsSync(p))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ---------------- 步骤 ----------------
// url：页面；act：在页面里执行的异步代码（可用 __t 工具）；type：CDP 输入文本；keys：按键；wait：等待毫秒
const T = '__t'
const STEPS = [
  { name: 'admin-login', url: '/admin/login', anon: true },
  { name: 'dashboard', url: '/admin' },
  { name: 'dashboard-dark', url: '/admin', theme: 'dark' },
  { name: 'sidebar-collapsed', url: '/admin', pre: "localStorage.setItem('dnf.sidebar','1')", post: "localStorage.setItem('dnf.sidebar','0')" },
  { name: 'sessions', url: '/admin/sessions' },
  { name: 'logs', url: '/admin/logs', wait: 3000 },
  { name: 'logs-filter', url: '/admin/logs', wait: 2500, act: `${T}.clickText('.log-chip', 'ERROR') || ${T}.clickText('.log-chip', '错误')` },
  { name: 'accounts', url: '/admin/accounts' },
  { name: 'account-detail', url: '/admin/accounts', act: `await ${T}.waitFor('.ui-table tbody tr'); ${T}.q('.ui-table tbody tr').click()`, wait: 1500 },
  { name: 'account-edit', url: '/admin/accounts', act: `await ${T}.waitFor('.ui-table tbody tr'); [...${T}.q('.ui-table tbody tr').querySelectorAll('button')].find(b => b.textContent.includes('编辑')).click()`, wait: 1500 },
  { name: 'characters', url: '/admin/characters' },
  { name: 'character-detail', url: '/admin/characters', act: `await ${T}.waitFor('.ui-table tbody tr'); ${T}.q('.ui-table tbody tr').click()`, wait: 2500 },
  { name: 'character-items', url: '/admin/characters', act: `await ${T}.waitFor('.ui-table tbody tr'); ${T}.q('.ui-table tbody tr').click(); await ${T}.sleep(1500); ${T}.clickText('.ui-tabs__tab', '物品')`, wait: 2500 },
  { name: 'character-quests', url: '/admin/characters', act: `await ${T}.waitFor('.ui-table tbody tr'); ${T}.q('.ui-table tbody tr').click(); await ${T}.sleep(1500); ${T}.clickText('.ui-tabs__tab', '任务')`, wait: 2000 },
  { name: 'character-skills', url: '/admin/characters', act: `await ${T}.waitFor('.ui-table tbody tr'); ${T}.q('.ui-table tbody tr').click(); await ${T}.sleep(1500); ${T}.clickText('.ui-tabs__tab', '技能')`, wait: 2000 },
  { name: 'character-dungeons', url: '/admin/characters', act: `await ${T}.waitFor('.ui-table tbody tr'); ${T}.q('.ui-table tbody tr').click(); await ${T}.sleep(1500); ${T}.clickText('.ui-tabs__tab', '副本')`, wait: 2000 },
  { name: 'character-mail', url: '/admin/characters', act: `await ${T}.waitFor('.ui-table tbody tr'); ${T}.q('.ui-table tbody tr').click(); await ${T}.sleep(1500); ${T}.clickText('.ui-tabs__tab', '邮件')`, wait: 2000 },
  { name: 'give-item', url: '/admin/characters', act: `await ${T}.waitFor('.ui-table tbody tr'); ${T}.q('.ui-table tbody tr').click(); await ${T}.sleep(1800); ${T}.clickText('button', '发放物品')`, wait: 3000 },
  { name: 'give-item-search', url: '/admin/characters', act: `await ${T}.waitFor('.ui-table tbody tr'); ${T}.q('.ui-table tbody tr').click(); await ${T}.sleep(1800); ${T}.clickText('button', '发放物品'); await ${T}.sleep(1500); const i = ${T}.q('.ui-dialog input'); i && i.focus()`, type: '药', wait: 2500 },
  { name: 'give-item-pick', url: '/admin/characters', act: `await ${T}.waitFor('.ui-table tbody tr'); ${T}.q('.ui-table tbody tr').click(); await ${T}.sleep(1800); ${T}.clickText('button', '发放物品'); await ${T}.waitFor('.item-list__row'); ${T}.clickText('.chip', '展开全部'); ${T}.clickText('.chip', '武器'); await ${T}.sleep(1500); ${T}.clickExact('.ui-dialog .ui-pager__btn', '2'); await ${T}.sleep(1500); ${T}.q('.item-list__row').click()`, wait: 2000 },
  { name: 'news', url: '/admin/news' },
  { name: 'scripts', url: '/admin/scripts' },
  { name: 'scripts-sorted', url: '/admin/scripts', act: `await ${T}.waitFor('.ui-table th'); ${T}.clickText('.ui-table th', '版本'); await ${T}.sleep(300); ${T}.clickText('.ui-table th', '版本')`, wait: 1200 },
  { name: 'scripts-edit', url: '/admin/scripts', act: `await ${T}.waitFor('.ui-table tbody tr'); ${T}.clickText('.ui-table tbody tr', 'CREATE_CHARACTER') || ${T}.q('.ui-table tbody tr').click()`, wait: 6000 },
  { name: 'scripts-complete', url: '/admin/scripts', act: `await ${T}.waitFor('.ui-table tbody tr'); ${T}.clickText('.ui-table tbody tr', 'CREATE_CHARACTER') || ${T}.q('.ui-table tbody tr').click(); await ${T}.waitFor('.monaco-editor .view-lines'); await ${T}.sleep(4000); ${T}.editorEnd()`,
    type: "\nconst P = require('proto'); P.", keys: ['ctrl+Space'], wait: 3000 },
  { name: 'scripts-hover', url: '/admin/scripts', act: `await ${T}.waitFor('.ui-table tbody tr'); ${T}.clickText('.ui-table tbody tr', 'CREATE_CHARACTER') || ${T}.q('.ui-table tbody tr').click(); await ${T}.waitFor('.monaco-editor .view-lines'); await ${T}.sleep(4000); ${T}.editorEnd()`,
    type: "\nconst P2 = require('proto'); P2.C2S", hoverLast: 'C2S', wait: 3000 },
  { name: 'scripts-lib', url: '/admin/scripts', act: `await ${T}.waitFor('.ui-table tbody tr'); ${T}.clickText('.ui-table tbody tr', 'inventory')`, wait: 6000 },
  { name: 'scripts-logs', url: '/admin/scripts', act: `await ${T}.waitFor('.ui-table tbody tr'); localStorage.setItem('dnf.script.logs','1'); ${T}.clickText('.ui-table tbody tr', 'CREATE_CHARACTER') || ${T}.q('.ui-table tbody tr').click()`, wait: 6000, post: "localStorage.setItem('dnf.script.logs','0')" },
  { name: 'scripts-history', url: '/admin/scripts', act: `await ${T}.waitFor('.ui-table tbody tr'); ${T}.clickText('.ui-table tbody tr', 'inventory'); await ${T}.sleep(2500); ${T}.clickText('.ui-tabs__tab', '历史版本')`, wait: 5000 },
  { name: 'scripts-builtin', url: '/admin/scripts', act: `await ${T}.waitFor('.ui-table tbody tr'); ${T}.clickText('.ui-table tbody tr', 'inventory'); await ${T}.sleep(2500); ${T}.clickText('.ui-tabs__tab', '内置')`, wait: 5000 },
  { name: 'scripts-console', url: '/admin/scripts?tab=console', act: `await ${T}.waitFor('.monaco-editor .view-lines'); await ${T}.sleep(1500); ${T}.editorSelectAll()`, type: 'pvf.items.get(27000).name', keys: ['ctrl+Enter'], wait: 4000 },
  { name: 'db', url: '/admin/db', wait: 2500 },
  { name: 'db-data', url: '/admin/db', act: `await ${T}.waitFor('.db-table'); ${T}.clickExact('.db-table__name', 'game_files', '.db-table')`, wait: 3500 },
  { name: 'db-data-chars', url: '/admin/db', act: `await ${T}.waitFor('.db-table'); ${T}.clickExact('.db-table__name', 'characters', '.db-table')`, wait: 3500 },
  { name: 'db-structure', url: '/admin/db', act: `await ${T}.waitFor('.db-table'); ${T}.clickExact('.db-table__name', 'characters', '.db-table'); await ${T}.sleep(1500); ${T}.clickText('.ui-tabs__tab', '结构')`, wait: 3000 },
  { name: 'db-sql', url: '/admin/db', act: `await ${T}.waitFor('.db-table'); ${T}.clickText('.ui-tabs__tab', 'SQL'); await ${T}.waitFor('.monaco-editor .view-lines'); await ${T}.sleep(1000); ${T}.editorSelectAll()`, type: 'SELECT id, name, level, job FROM characters ORDER BY id LIMIT 50', keys: ['ctrl+Enter'], wait: 3500 },
  { name: 'files', url: '/admin/files', wait: 2500 },
  { name: 'file-text-editor', url: '/admin/files', act: `await ${T}.waitFor('button[title="在线编辑"]'); ${T}.q('button[title="在线编辑"]').click()`, wait: 4000 },
  { name: 'pvf', url: '/admin/pvf', wait: 2500 },
  { name: 'pvf-file', url: '/admin/pvf', act: `await ${T}.waitFor('.ui-tree__label'); await ${T}.sleep(800); ${T}.clickExact('.ui-tree__label', 'equipment', '.ui-tree__node'); await ${T}.sleep(1500); ${T}.clickExact('.ui-tree__label', 'equipment.lst', '.ui-tree__node') || ${T}.clickExact('.ui-tree__label', 'aicharacter.lst', '.ui-tree__node')`, wait: 3500 },
  { name: 'pvf-items', url: '/admin/pvf?tab=items', wait: 3000 },
  { name: 'pvf-edit', url: '/admin/pvf?path=etc/guild.etc', wait: 3500, act: `await ${T}.waitFor('.monaco-editor .view-lines'); await ${T}.sleep(1200); ${T}.clickText('.pvf-head button', '编辑')` },
  { name: 'pvf-new-file', url: '/admin/pvf', act: `await ${T}.sleep(800); ${T}.clickText('.pvf-top button', '新增文件')`, wait: 3000 },
  { name: 'pvf-upload', url: '/admin/pvf', act: `await ${T}.sleep(800); ${T}.clickText('.pvf-top button', '上传')`, wait: 1500 },
  { name: 'pvf-pending', url: '/admin/pvf?tab=pending', wait: 2500 },
  { name: 'pvf-backups', url: '/admin/pvf?tab=backups', wait: 2500 },
  // 客户端版本：管理页 + 三个按版本隔离的页面切到未激活的 ch12
  { name: 'versions', url: '/admin/versions', wait: 2000 },
  { name: 'versions-create', url: '/admin/versions', act: `await ${T}.sleep(1200); ${T}.clickText('.page-actions button', '新建版本')`, wait: 1500 },
  { name: 'version-scripts-ch12', url: '/admin/scripts', pre: "localStorage.setItem('dnf.clientVersion','ch12')", post: "localStorage.removeItem('dnf.clientVersion')", wait: 2500 },
  { name: 'version-pvf-ch12', url: '/admin/pvf', pre: "localStorage.setItem('dnf.clientVersion','ch12')", post: "localStorage.removeItem('dnf.clientVersion')", wait: 2500 },
  { name: 'version-files-ch12', url: '/admin/files', pre: "localStorage.setItem('dnf.clientVersion','ch12')", post: "localStorage.removeItem('dnf.clientVersion')", wait: 2500 },
  { name: 'server', url: '/admin/server', wait: 2500 },
  { name: 'server-edit', url: '/admin/server', act: `await ${T}.waitFor('.srv-hero'); ${T}.clickText('.page-actions button', '编辑设置')`, wait: 1500 },
  { name: 'server-edit-ddns', url: '/admin/server', act: `await ${T}.waitFor('.srv-hero'); ${T}.clickText('.page-actions button', '编辑设置'); await ${T}.sleep(500); ${T}.clickText('.ui-dialog .ui-radio-card', 'DDNS'); await ${T}.sleep(200); const i = [...document.querySelectorAll('.ui-dialog input')][1]; i.value = 'bad domain'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('blur', { bubbles: true }))`, wait: 1200 },
  { name: 'channels', url: '/admin/channels', wait: 2500 },
  { name: 'channels-table', url: '/admin/channels', pre: "localStorage.setItem('dnf.channels.view','table')", post: "localStorage.setItem('dnf.channels.view','cards')", wait: 2500 },
  { name: 'channel-edit', url: '/admin/channels', act: `await ${T}.waitFor('.ch-card'); ${T}.clickText('.ch-card__foot button', '编辑')`, wait: 1500 },
  { name: 'channel-create', url: '/admin/channels', act: `await ${T}.waitFor('.ch-card'); ${T}.clickText('.page-actions button', '新建频道')`, wait: 1500 },
  { name: 'channel-stop-confirm', url: '/admin/channels', act: `await ${T}.waitFor('.ch-card'); ${T}.clickText('.ch-card__foot button', '停止')`, wait: 1200 },
  { name: 'mcp', url: '/admin/mcp', wait: 2500 },
  { name: 'mcp-config', url: '/admin/mcp?tab=config', wait: 2500 },
  { name: 'mcp-tools', url: '/admin/mcp?tab=tools', wait: 2500 },
  { name: 'mcp-tools-search', url: '/admin/mcp?tab=tools', act: `await ${T}.waitFor('.mcp-tool'); const i = ${T}.q('.mcp-toolbar input'); i.value = 'pvf'; i.dispatchEvent(new Event('input', { bubbles: true })); await ${T}.sleep(300); ${T}.clickText('.chip', '危险')`, wait: 1200 },
  { name: 'mcp-resources', url: '/admin/mcp?tab=resources', wait: 2500 },
  { name: 'mcp-skill', url: '/admin/mcp?tab=skill', wait: 2500 },
  { name: 'mcp-create', url: '/admin/mcp', act: `await ${T}.sleep(800); ${T}.clickText('.page-actions button', '创建令牌')`, wait: 1200 },
  { name: 'audit', url: '/admin/audit' },
  { name: 'portal-home', url: '/', wait: 2500 },
  { name: 'portal-home-letter', url: '/', wait: 2500, scroll: '.p-letter-strip' },
  { name: 'portal-download', url: '/download' },
  { name: 'portal-download-av', url: '/download', wait: 2000, scroll: '.p-av' },
  { name: 'portal-docs', url: '/docs', wait: 2000 },
  { name: 'portal-docs-api', url: '/docs/script-session', wait: 2000, scroll: '.md h2:nth-of-type(3)' },
  { name: 'portal-docs-code', url: '/docs/script-examples', wait: 2000, scroll: '.md-code' },
  { name: 'portal-docs-mcp', url: '/docs/mcp', wait: 2000, scroll: '.md-table' },
  { name: 'portal-docs-search', url: '/docs', act: `await ${T}.sleep(500); const i = ${T}.q('.docs-search input'); i.value = 'setTimeout'; i.dispatchEvent(new Event('input', { bubbles: true }))`, wait: 1500 },
  { name: 'portal-letter', url: '/letter', wait: 3500 },
  { name: 'portal-letter-mid', url: '/letter', wait: 1500, scroll: '.l-body hr', settle: 2500 },
  { name: 'portal-letter-end', url: '/letter', wait: 1500, scroll: '.letter__join', settle: 2500 },
  { name: 'portal-rank', url: '/rank' },
  { name: 'portal-login', url: '/login', anon: true },
  { name: 'portal-register', url: '/register', anon: true },
  { name: 'portal-me', url: '/me' },
  { name: 'notfound', url: '/admin/nope' },
  // 只在 SHOTS=channel-flow 时运行：新建临时频道 99（端口 19999，zz_test）→ 停止 → 启动 → 删除
  { name: 'channel-flow-1-create', flow: true, url: '/admin/channels', act: `await ${T}.waitFor('.ch-card'); ${T}.clickText('.page-actions button', '新建频道'); await ${T}.sleep(600);
      const ins = ${T}.qa('.ui-dialog input'); ${T}.set(ins[0], '99'); ${T}.set(ins[1], '19999'); ${T}.set(ins[3], 'zz_test'); ${T}.set(ins[ins.length - 1], '临时测试频道，测试后删除'); await ${T}.sleep(200);
      ${T}.clickText('.ui-dialog__foot button', '创建'); await ${T}.sleep(2500)`, wait: 1500, scroll: '.ch-card:last-child' },
  { name: 'channel-flow-2-stop-confirm', flow: true, url: '/admin/channels', act: `await ${T}.waitFor('.ch-card'); const c = ${T}.qa('.ch-card').find((x) => x.textContent.includes('zz_test')); [...c.querySelectorAll('button')].find((b) => b.textContent.includes('停止')).click()`, wait: 1000 },
  { name: 'channel-flow-3-stopped', flow: true, url: '/admin/channels', act: `await ${T}.waitFor('.ch-card'); const c = ${T}.qa('.ch-card').find((x) => x.textContent.includes('zz_test')); [...c.querySelectorAll('button')].find((b) => b.textContent.includes('停止')).click(); await ${T}.sleep(600); ${T}.clickText('.ui-dialog__foot button', '停止频道'); await ${T}.sleep(2500)`, wait: 800, scroll: '.ch-card:last-child' },
  { name: 'channel-flow-4-started', flow: true, url: '/admin/channels', act: `await ${T}.waitFor('.ch-card'); const c = ${T}.qa('.ch-card').find((x) => x.textContent.includes('zz_test')); [...c.querySelectorAll('button')].find((b) => b.textContent.includes('启动')).click(); await ${T}.sleep(2500)`, wait: 800, scroll: '.ch-card:last-child' },
  { name: 'channel-flow-5-delete', flow: true, url: '/admin/channels', act: `await ${T}.waitFor('.ch-card'); const c = ${T}.qa('.ch-card').find((x) => x.textContent.includes('zz_test')); c.querySelector('button[title="删除频道"]').click(); await ${T}.sleep(600);
      ${T}.clickText('.ui-dialog__foot button', '下一步'); await ${T}.sleep(600); const i = ${T}.qa('.ui-dialog input').pop(); ${T}.set(i, '99'); await ${T}.sleep(200); ${T}.clickText('.ui-dialog__foot button', '确认删除'); await ${T}.sleep(2500)`, wait: 800 },
  // 只在 SHOTS=mcp-flow 时运行：创建只读令牌 zz_test → 显示明文 → 停用 → 删除
  { name: 'mcp-flow-1-create', flow: true, url: '/admin/mcp', act: `await ${T}.sleep(1200); ${T}.clickText('.page-actions button', '创建令牌'); await ${T}.sleep(600); ${T}.set(${T}.q('.ui-dialog input'), 'zz_test'); ${T}.clickText('.ui-dialog .chip', '7 天'); await ${T}.sleep(200); ${T}.clickText('.ui-dialog__foot button', '创建'); await ${T}.sleep(1500)`, wait: 800 },
  { name: 'mcp-flow-2-disabled', flow: true, url: '/admin/mcp', act: `await ${T}.waitFor('.ui-table tbody tr'); const r = ${T}.qa('.ui-table tbody tr').find((x) => x.textContent.includes('zz_test')); r.querySelector('.ui-switch-wrap').click(); await ${T}.sleep(1500)`, wait: 800 },
  { name: 'mcp-flow-3-delete', flow: true, url: '/admin/mcp', act: `await ${T}.waitFor('.ui-table tbody tr'); const r = ${T}.qa('.ui-table tbody tr').find((x) => x.textContent.includes('zz_test')); r.querySelector('button[title="删除"]').click(); await ${T}.sleep(600); ${T}.clickText('.ui-dialog__foot button', '删除'); await ${T}.sleep(1500)`, wait: 800 },
  // 只在 SHOTS=pvf-flow 时运行：编辑 etc/guild.etc 末尾加一行注释并 Ctrl+S 保存为待应用 → 审阅差异 → 打开一键应用确认框（不应用）→ 撤销
  { name: 'pvf-flow-1-save', flow: true, url: '/admin/pvf?path=etc/guild.etc', act: `await ${T}.waitFor('.monaco-editor .view-lines'); await ${T}.sleep(1500); ${T}.clickText('.pvf-head button', '编辑'); await ${T}.sleep(300); ${T}.editorEnd()`,
    type: '\n// zz_test temp edit', keys: ['ctrl+s'], then: `await ${T}.sleep(900); const i = ${T}.q('.ui-dialog input'); ${T}.set(i, 'zz_test 测试保存流程'); await ${T}.sleep(200); ${T}.clickText('.ui-dialog__foot button', '保存'); await ${T}.sleep(2500)`, wait: 1000 },
  { name: 'pvf-flow-2-pending', flow: true, url: '/admin/pvf?tab=pending', wait: 4000 },
  { name: 'pvf-flow-3-apply-confirm', flow: true, url: '/admin/pvf', act: `await ${T}.sleep(1500); ${T}.q('.pvf-apply-btn').click()`, wait: 1500, post: '' },
  { name: 'pvf-flow-4-discard', flow: true, url: '/admin/pvf?tab=pending', act: `await ${T}.waitFor('.pvf-pend'); await ${T}.sleep(800); ${T}.clickText('.pane-head button', '撤销此变更'); await ${T}.sleep(600); ${T}.clickText('.ui-dialog__foot button', '撤销变更'); await ${T}.sleep(2000)`, wait: 800 },
  // 只在 SHOTS=lib-flow 时运行（需先用 API 建好 zz_test_lib，LIB_ID 指定其 id）：编辑并 Ctrl+S 保存 → 在协议脚本里检查 require 补全是否刷新
  { name: 'lib-flow-1-save', flow: true, url: '/admin/scripts?id=' + (process.env.LIB_ID || 0), act: `await ${T}.waitFor('.monaco-editor .view-lines'); await ${T}.sleep(3000); ${T}.editorEnd()`,
    type: '\nmodule.exports.beta = function beta() { return 2 }\n', keys: ['ctrl+s'], then: `await ${T}.sleep(800); if (document.querySelector('.se-dirty')) ${T}.clickText('.se-actions button', '保存')`, wait: 3000 },
  { name: 'lib-flow-2-complete', flow: true, url: '/admin/scripts', act: `await ${T}.waitFor('.ui-table tbody tr'); ${T}.clickText('.ui-table tbody tr', 'CREATE_CHARACTER'); await ${T}.waitFor('.monaco-editor .view-lines'); await ${T}.sleep(4000); ${T}.editorEnd()`,
    type: "\nrequire('zz_test_lib').", wait: 3500 },
  { name: 'lib-flow-3-live-refresh', flow: true, url: '/admin/scripts?id=' + (process.env.LIB_ID || 0), act: `await ${T}.waitFor('.monaco-editor .view-lines'); await ${T}.sleep(3000); ${T}.editorEnd()`,
    type: '\nmodule.exports.gamma = function gamma() { return 3 }\n', then: `${T}.clickText('.se-actions button', '保存'); await ${T}.sleep(2500); ${T}.clickText('.script-item', 'CREATE_CHARACTER'); await ${T}.sleep(4000)`,
    type2: "\nrequire('zz_test_lib').", wait: 3500 },
  // 只在 SHOTS=news-flow 时运行：新建 zz_test_ 草稿公告 → 编辑对话框 → 删除（测试写流程，结束后不留数据）
  { name: 'news-flow-1-create', flow: true, url: '/admin/news', act: `await ${T}.waitFor('.ui-table'); ${T}.clickText('button', '发布公告'); await ${T}.sleep(600);
      const i = ${T}.q('.ui-dialog input'); i.value = 'zz_test_公告流程检查'; i.dispatchEvent(new Event('input', { bubbles: true }));
      const t = ${T}.q('.ui-dialog textarea'); t.value = '临时测试公告，检查后立即删除。\\n第二行'; t.dispatchEvent(new Event('input', { bubbles: true }));
      ${T}.clickText('.ui-dialog .ui-switch-wrap', '立即发布'); await ${T}.sleep(300); ${T}.clickText('.ui-dialog__foot button, .ui-dialog button', '发布'); await ${T}.sleep(1500)`, wait: 1200 },
  { name: 'news-flow-2-edit', flow: true, url: '/admin/news', act: `await ${T}.waitFor('.ui-table tbody tr'); const r = [...document.querySelectorAll('.ui-table tbody tr')].find(x => x.textContent.includes('zz_test_')); r && [...r.querySelectorAll('button')].find(b => b.textContent.includes('编辑')).click()`, wait: 1200 },
  { name: 'news-flow-3-delete', flow: true, url: '/admin/news', act: `await ${T}.waitFor('.ui-table tbody tr'); const r = [...document.querySelectorAll('.ui-table tbody tr')].find(x => x.textContent.includes('zz_test_')); if (!r) return; [...r.querySelectorAll('button')].find(b => b.textContent.includes('删除')).click(); await ${T}.sleep(600); ${T}.clickText('.ui-confirm ~ * button, .ui-dialog button', '确认删除'); await ${T}.sleep(1500)`, wait: 1000 },
]

// ---------------- 页面内工具 ----------------
const HELPER = `
window.__errs = window.__errs || [];
window.${T} = {
  q: (s) => document.querySelector(s),
  qa: (s) => [...document.querySelectorAll(s)],
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  async waitFor(s, ms = 10000) { const t = Date.now(); while (Date.now() - t < ms) { const e = document.querySelector(s); if (e) return e; await new Promise((r) => setTimeout(r, 100)) } return null },
  clickExact(s, text, up) { const e = [...document.querySelectorAll(s)].find((x) => x.textContent.trim() === text); if (e) { (up ? e.closest(up) : e).click(); return true } return false },
  clickText(s, text) { const e = [...document.querySelectorAll(s)].find((x) => x.textContent.includes(text)); if (e) { e.click(); return true } return false },
  set(el, v) { if (!el) return; el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })) },
  editorFocus() { const ta = document.querySelector('.monaco-editor textarea'); ta && ta.focus(); return !!ta },
  editorEnd() { this.editorFocus(); },
  editorSelectAll() { this.editorFocus(); },
};
`

// ---------------- CDP ----------------
async function launch() {
  const profile = path.join(root, 'node_modules', '.live-profile')
  fs.rmSync(path.join(profile, 'DevToolsActivePort'), { force: true })
  const proc = spawn(browser, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', '--disable-extensions', '--disable-component-extensions-with-background-pages', '--user-data-dir=' + profile, '--hide-scrollbars=false', 'about:blank'], { stdio: 'ignore' })
  let port
  for (let i = 0; i < 100 && !port; i++) {
    await sleep(100)
    try { port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0] } catch { /* 等待 */ }
  }
  if (!port) throw new Error('浏览器未启动')
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
  const page = list.find((t) => t.type === 'page')
  return { proc, ws: page.webSocketDebuggerUrl }
}
function connect(url) {
  const ws = new WebSocket(url)
  let id = 0
  const pend = new Map()
  const handlers = []
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data)
    if (m.id && pend.has(m.id)) {
      const { res, rej } = pend.get(m.id)
      pend.delete(m.id)
      if (m.error) rej(new Error(m.error.message))
      else res(m.result)
    } else if (m.method) handlers.forEach((h) => h(m))
  }
  return new Promise((resolve) => {
    ws.onopen = () => resolve({
      send: (method, params = {}) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })) }),
      on: (h) => handlers.push(h),
      close: () => ws.close(),
    })
  })
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true })
  const login = await (await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: USER, password: PASS }) })).json()
  if (!login.token) throw new Error('登录失败 ' + JSON.stringify(login))
  const authJson = JSON.stringify({ token: login.token, id: login.id, username: login.username, role: login.role, expiresAt: login.expiresAt })
  const { proc, ws } = await launch()
  const c = await connect(ws)
  let errs = []
  c.on((m) => {
    if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) {
      errs.push(`[console.${m.params.type}] ` + m.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 500))
    } else if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails
      errs.push('[exception] ' + (d.exception?.description || d.text).slice(0, 600))
    } else if (m.method === 'Page.javascriptDialogOpening') {
      // 离开页面确认（编辑器里输入过的测试文本不会保存）
      c.send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {})
    } else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
      errs.push('[log] ' + m.params.entry.text + ' ' + (m.params.entry.url || ''))
    }
  })
  await c.send('Page.enable')
  await c.send('Runtime.enable')
  await c.send('Log.enable')
  await c.send('Network.enable')
  await c.send('Network.setCacheDisabled', { cacheDisabled: true })
  await c.send('Page.addScriptToEvaluateOnNewDocument', { source: HELPER })
  const report = []
  const steps = STEPS.filter((s) => (!ONLY.length ? !s.flow : ONLY.some((o) => s.name.includes(o) && (!s.flow || o.includes('flow')))))
  const evalJs = async (expr) => {
    const r = await c.send('Runtime.evaluate', { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) errs.push('[act] ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text))
    return r.result?.value
  }
  const key = async (k) => {
    const parts = k.split('+')
    const name = parts.pop()
    const mods = (parts.includes('ctrl') ? 2 : 0) | (parts.includes('shift') ? 8 : 0)
    const codes = { Space: [' ', 'Space', 32], Enter: ['Enter', 'Enter', 13], Escape: ['Escape', 'Escape', 27], End: ['End', 'End', 35], a: ['a', 'KeyA', 65], s: ['s', 'KeyS', 83] }
    const [kk, code, vk] = codes[name] || [name, name, 0]
    await c.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: kk, code, windowsVirtualKeyCode: vk, modifiers: mods })
    await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: kk, code, windowsVirtualKeyCode: vk, modifiers: mods })
  }
  for (const [w, h] of SIZES) {
    await c.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
    await c.send('Emulation.setScrollbarsHidden', { hidden: false }).catch(() => {})
    for (const s of steps) {
      errs = []
      const theme = s.theme || process.env.THEME || 'light'
      // 先到同源空白页设置 localStorage
      await c.send('Page.navigate', { url: BASE + '/favicon.svg' })
      await sleep(300)
      await evalJs(`localStorage.setItem('dnf.theme', '${theme}'); ${s.anon ? "localStorage.removeItem('dnf.auth')" : `localStorage.setItem('dnf.auth', ${JSON.stringify(authJson)})`}; ${s.pre || ''}`)
      await c.send('Page.navigate', { url: BASE + s.url })
      await sleep(s.load || 2000)
      if (s.act) await evalJs(s.act)
      if (s.act) await sleep(600)
      if (s.type) {
        if (/editor(End|SelectAll)/.test(s.act || '')) {
          // 编辑器：先用鼠标点一下获得焦点，再 Ctrl+End 或 Ctrl+A
          const r = await evalJs(`const e = document.querySelector('.monaco-editor .view-lines'); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x + 60, y: b.y + 8 }`)
          if (r) {
            await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: r.x, y: r.y, button: 'left', clickCount: 1 })
            await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r.x, y: r.y, button: 'left', clickCount: 1 })
            await sleep(200)
          }
          if (/editorEnd/.test(s.act)) await key('ctrl+End')
          else await key('ctrl+a')
          await sleep(200)
        }
        await c.send('Input.insertText', { text: s.type })
      }
      for (const k of s.keys || []) { await sleep(500); await key(k) }
      if (s.then) { await sleep(500); await evalJs(s.then) }
      if (s.scroll) {
        // 把指定元素滚动到视口上方（用于截取长页面的下半部分）
        await evalJs(`const e = document.querySelector(${JSON.stringify(s.scroll)}); if (e) window.scrollTo(0, e.getBoundingClientRect().top + window.scrollY - 90)`)
        await sleep(s.settle || 800)
      }
      if (s.type2) {
        const r = await evalJs(`const e = document.querySelector('.monaco-editor .view-lines'); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x + 60, y: b.y + 8 }`)
        if (r) {
          await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: r.x, y: r.y, button: 'left', clickCount: 1 })
          await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r.x, y: r.y, button: 'left', clickCount: 1 })
        }
        await sleep(200); await key('ctrl+End'); await sleep(200)
        await c.send('Input.insertText', { text: s.type2 })
      }
      if (s.hoverLast) {
        await sleep(2500)
        const pos = await evalJs(`const spans = [...document.querySelectorAll('.monaco-editor .view-line span span')].filter(e => e.textContent === ${JSON.stringify(s.hoverLast)}); const e = spans[spans.length - 1]; if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }`)
        if (pos) {
          await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pos.x, y: pos.y })
        }
      }
      await sleep(s.wait || 1800)
      const info = await evalJs(`return { errs: (window.__errs || []), h: document.documentElement.scrollHeight, w: document.documentElement.scrollWidth, squiggly: document.querySelectorAll('.monaco-editor .squiggly-error').length, suggest: [...document.querySelectorAll('.suggest-widget .monaco-list-row')].slice(0, 12).map(e => e.getAttribute('aria-label') || e.textContent).join(' | '), hover: (document.querySelector('.monaco-hover:not(.hidden) .monaco-hover-content') || {}).textContent || '' }`)
      if (process.env.EVAL) console.log('EVAL', JSON.stringify(await evalJs(process.env.EVAL), null, 1))
      const shot = await c.send('Page.captureScreenshot', { format: 'png' })
      const file = path.join(OUT, `${s.name}-${w}.png`)
      fs.writeFileSync(file, Buffer.from(shot.data, 'base64'))
      if (s.post) await evalJs(s.post)
      const line = { name: s.name, size: `${w}x${h}`, file: path.relative(root, file), docH: info?.h, docW: info?.w, squiggly: info?.squiggly, suggest: info?.suggest, hover: info?.hover?.slice(0, 300), errors: errs.filter((e) => !/favicon|chrome-extension:/.test(e)) }
      report.push(line)
      console.log(`${line.errors.length ? '✘' : '✔'} ${s.name} ${line.size} doc=${line.docW}x${line.docH}${line.squiggly ? ' squiggly=' + line.squiggly : ''}${line.suggest ? ' suggest=' + line.suggest.slice(0, 200) : ''}${line.hover ? ' hover=' + line.hover.slice(0, 160) : ''}`)
      for (const e of line.errors.slice(0, 6)) console.log('    ' + e)
    }
  }
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2))
  c.close()
  proc.kill()
}
main().catch((e) => { console.error(e); process.exit(1) })
