import { ref, watch } from 'vue'

const KEY = 'dnf.theme'
const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches
const saved = localStorage.getItem(KEY)

/** 控制台主题：light | dark（门户固定深色） */
export const theme = ref(saved === 'dark' || saved === 'light' ? saved : prefersDark ? 'dark' : 'light')

watch(theme, (t) => {
  document.documentElement.dataset.theme = t
  localStorage.setItem(KEY, t)
}, { immediate: true })

export function toggleTheme() {
  theme.value = theme.value === 'dark' ? 'light' : 'dark'
}

/** 当前区域：portal | admin（决定 CSS 变量） */
export function setArea(area) {
  document.documentElement.dataset.area = area
}
