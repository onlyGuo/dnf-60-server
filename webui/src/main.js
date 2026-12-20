import { createVaporApp } from 'vue'
import App from './App.vue'
import { router } from './router/index.js'
import { setUnauthorizedHandler } from './api/http.js'
import './stores/theme.js'
import './styles/base.css'
import './styles/components.css'
import './styles/admin.css'
import './styles/portal.css'
import './styles/docs.css'
import './styles/letter.css'

// 401：当前页面需要登录时跳转到对应登录页
setUnauthorizedHandler(() => {
  const cur = router.current
  if (cur.meta.role === undefined) return
  const login = cur.meta.area === 'admin' ? '/admin/login' : '/login'
  if (cur.path !== login) router.replace({ path: login, query: { redirect: cur.fullPath } })
})

const app = createVaporApp(App)
app.config.errorHandler = (err, _instance, info) => {
  console.error('[界面错误]', info, err)
}
router.start().then(() => app.mount('#app'))
