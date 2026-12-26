import { createRouter } from './router.js'
import { auth } from '../stores/auth.js'

const P = (title, extra = {}) => ({ title, area: 'portal', ...extra })
const A = (title, role = 1, extra = {}) => ({ title, area: 'admin', role, ...extra })

export const routes = [
  // ---------------- 前台门户 ----------------
  { path: '/', component: () => import('../pages/portal/Home.vue'), meta: P('首页') },
  { path: '/download', component: () => import('../pages/portal/Download.vue'), meta: P('下载') },
  { path: '/docs/:slug?', component: () => import('../pages/portal/Docs.vue'), meta: P('私有部署', { keepAlive: true }) },
  { path: '/letter', component: () => import('../pages/portal/Letter.vue'), meta: P('写给勇士的一封信') },
  { path: '/rank', component: () => import('../pages/portal/Rank.vue'), meta: P('排行榜') },
  { path: '/news/:id', component: () => import('../pages/portal/NewsDetail.vue'), meta: P('公告') },
  { path: '/login', component: () => import('../pages/portal/Login.vue'), meta: P('登录') },
  { path: '/register', component: () => import('../pages/portal/Register.vue'), meta: P('注册') },
  { path: '/me', component: () => import('../pages/portal/Me.vue'), meta: P('个人中心', { role: 0 }) },

  // ---------------- 管理控制台 ----------------
  { path: '/admin/login', component: () => import('../pages/admin/Login.vue'), meta: { title: '控制台登录', area: 'admin', blank: true } },
  { path: '/admin', component: () => import('../pages/admin/Dashboard.vue'), meta: A('仪表盘') },
  { path: '/admin/sessions', component: () => import('../pages/admin/Sessions.vue'), meta: A('在线会话') },
  { path: '/admin/accounts', component: () => import('../pages/admin/Accounts.vue'), meta: A('账号管理') },
  { path: '/admin/characters', component: () => import('../pages/admin/Characters.vue'), meta: A('角色管理') },
  { path: '/admin/characters/:id', component: () => import('../pages/admin/CharacterDetail.vue'), meta: A('角色详情', 1, { parent: '/admin/characters' }) },
  { path: '/admin/db', component: () => import('../pages/admin/Database.vue'), meta: A('数据库管理', 2, { full: true }) },
  // 协议 / PVF / 文件管理按客户端版本隔离：外壳页面顶部用标签切换版本
  { path: '/admin/files', component: () => import('../pages/admin/versions/ScopedFiles.vue'), meta: A('文件管理', 2, { full: true }) },
  { path: '/admin/scripts', component: () => import('../pages/admin/versions/ScopedScripts.vue'), meta: A('协议管理', 2, { full: true }) },
  { path: '/admin/logs', component: () => import('../pages/admin/Logs.vue'), meta: A('实时日志', 1, { full: true }) },
  { path: '/admin/crashes', component: () => import('../pages/admin/Crashes.vue'), meta: A('崩溃日志') },
  { path: '/admin/news', component: () => import('../pages/admin/News.vue'), meta: A('公告管理') },
  { path: '/admin/audit', component: () => import('../pages/admin/Audit.vue'), meta: A('审计日志') },
  { path: '/admin/pvf', component: () => import('../pages/admin/versions/ScopedPvf.vue'), meta: A('PVF 管理', 1, { full: true }) },
  { path: '/admin/versions', component: () => import('../pages/admin/Versions.vue'), meta: A('客户端版本', 1) },
  { path: '/admin/server', component: () => import('../pages/admin/ServerSettings.vue'), meta: A('服务器配置', 2) },
  { path: '/admin/channels', component: () => import('../pages/admin/Channels.vue'), meta: A('频道管理', 2) },
  { path: '/admin/mcp', component: () => import('../pages/admin/Mcp.vue'), meta: A('MCP / Agent', 2) },
  { path: '/admin/forbidden', component: () => import('../pages/admin/Forbidden.vue'), meta: A('权限不足', 1) },
  { path: '/admin/*', component: () => import('../pages/admin/NotFound.vue'), meta: A('页面不存在', 1) },

  { path: '*', component: () => import('../pages/portal/NotFound.vue'), meta: P('页面不存在') },
]

export const router = createRouter(routes)

router.beforeEach((to) => {
  const need = to.meta.role
  if (need === undefined) return true
  if (!auth.token) {
    const login = to.meta.area === 'admin' ? '/admin/login' : '/login'
    return { path: login, query: { redirect: to.fullPath } }
  }
  if (auth.role < need) {
    if (to.meta.area === 'admin') {
      // 普通玩家进入控制台：回登录页并提示
      if (auth.role < 1) return { path: '/admin/login', query: { redirect: to.fullPath, denied: '1' } }
      if (to.path !== '/admin/forbidden') return { path: '/admin/forbidden', query: { from: to.path } }
    }
    return '/'
  }
  return true
})

router.afterEach((to) => {
  document.title = (to.meta.title ? to.meta.title + ' · ' : '') + 'DNF 60 怀旧服'
})
