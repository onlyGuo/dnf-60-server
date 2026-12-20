<script setup vapor>
import { ref, computed, onMounted } from 'vue'
import RLink from '../../router/RLink.vue'
import { portalApi } from '../../api/index.js'
import { serverStatus, statusError, statusLoading, refreshStatus } from '../../stores/portal.js'
import { auth } from '../../stores/auth.js'
import { fmtDate, fmtBytes, fmtNum, fmtTime } from '../../utils/format.js'
import UiIcon from '../../components/UiIcon.vue'
import UiDialog from '../../components/UiDialog.vue'
import UiSpinner from '../../components/UiSpinner.vue'
import QqGroupCard from '../../components/QqGroupCard.vue'
import { title as letterTitle, subtitle as letterSubtitle, paragraphs as letterParagraphs } from '../../content/letter.js'

/** 信件预览：取正文开头几段原文，超出部分以省略号收尾 */
const excerpt = (() => {
  const out = []
  let n = 0
  for (const p of letterParagraphs) {
    const t = p.replace(/\*\*/g, '')
    if (n + t.length > 150) { out.push(t.slice(0, Math.max(20, 150 - n)) + '……'); break }
    out.push(t)
    n += t.length
  }
  return out
})()

const news = ref([])
const newsLoading = ref(true)
const newsError = ref('')
const current = ref(null)

const channels = computed(() => serverStatus.value?.channels || [])
const STEPS = [
  { icon: 'download', title: '下载补丁', desc: '在「下载」页获取补丁安装器 patch.zip（推荐），它已写好本服务器的地址。' },
  { icon: 'folder', title: '解压并运行安装器', desc: '解压到同一个文件夹后运行安装器，选择原版 DNF 60 客户端目录（或一个空目录）。' },
  { icon: 'shieldCheck', title: '在线安装', desc: '安装器从服务器下载修复文件与登录器，逐个校验 SHA-256 后写入游戏目录。' },
  { icon: 'refresh', title: '登录器自动更新', desc: '打开 DNFLauncher.exe，它比对文件哈希，只下载有变化的文件，支持断点续传。' },
  { icon: 'play', title: '登录游戏', desc: '输入账号密码即可进入游戏，选择频道开始冒险。' },
]

function load(c) {
  const used = c.users || 0
  const max = c.maxUsers || 0
  const pct = max > 0 ? Math.min(100, (used / max) * 100) : 0
  let level = '流畅', cls = 'is-low'
  if (pct >= 85) { level = '爆满'; cls = 'is-full' } else if (pct >= 60) { level = '拥挤'; cls = 'is-high' } else if (pct >= 30) { level = '良好'; cls = 'is-mid' }
  return { pct, level, cls }
}

onMounted(async () => {
  try {
    news.value = await portalApi.news(20)
  } catch (e) {
    newsError.value = e.message
  } finally {
    newsLoading.value = false
  }
})
</script>

<template>
  <section class="p-hero">
    <div class="p-hero__bg"></div>
    <div class="p-container p-hero__inner">
      <div class="p-hero__text">
        <div class="p-hero__eyebrow">地下城与勇士 · 国服 60 版本</div>
        <h1 class="p-hero__title">重回阿拉德<br /><span>60 级怀旧服</span></h1>
        <p class="p-hero__desc">经典的六大职业、熟悉的格兰之森与天空之城。原汁原味的 60 版本，补丁一键安装，登录器自动更新。</p>
        <div class="p-hero__actions">
          <RLink to="/download" class="p-btn p-btn--primary p-btn--lg"><UiIcon name="download" :size="18" /> 下载补丁</RLink>
          <RLink v-if="!auth.token" to="/register" class="p-btn p-btn--lg"><UiIcon name="user" :size="18" /> 注册账号</RLink>
          <RLink v-else to="/me" class="p-btn p-btn--lg"><UiIcon name="user" :size="18" /> 个人中心</RLink>
          <RLink to="/letter" class="p-hero__letter" active-class=""><UiIcon name="feather" :size="16" /> 写给勇士的一封信</RLink>
        </div>
      </div>
      <div class="p-status-card">
        <div class="p-status-card__head">
          <span class="p-status-card__title"><i class="status-dot" :class="statusError ? 'is-off' : serverStatus ? 'is-on' : ''"></i> 服务器状态</span>
          <button type="button" class="p-icon-btn" title="刷新" :disabled="statusLoading" @click="refreshStatus">
            <UiIcon name="refresh" :size="15" :spin="statusLoading" />
          </button>
        </div>
        <div v-if="statusError && !serverStatus" class="p-status-card__off">
          <UiIcon name="server" :size="28" />
          <div>服务器暂时无法连接</div>
          <small class="muted">{{ statusError }}</small>
        </div>
        <template v-else-if="serverStatus">
          <div class="p-status-card__online">
            <span class="p-status-card__num">{{ fmtNum(serverStatus.online) }}</span>
            <span class="muted">人在线</span>
          </div>
          <div class="p-status-card__grid">
            <div><b>{{ fmtNum(serverStatus.accounts) }}</b><span>注册账号</span></div>
            <div><b>{{ fmtNum(serverStatus.characters) }}</b><span>冒险家</span></div>
            <div><b>{{ channels.length }}</b><span>频道</span></div>
          </div>
          <div class="p-status-card__ver">
            <span>客户端版本</span>
            <code>{{ serverStatus.manifestVersion || '—' }}</code>
          </div>
          <div class="p-status-card__ver">
            <span>资源文件</span>
            <span>{{ fmtNum(serverStatus.totalFiles) }} 个 · {{ fmtBytes(serverStatus.totalSize) }}</span>
          </div>
          <div class="p-status-card__ver muted small">
            <span>服务器时间</span><span>{{ fmtTime(serverStatus.serverTime) }}</span>
          </div>
        </template>
        <div v-else class="p-status-card__off"><UiSpinner text="正在获取…" /></div>
      </div>
    </div>
  </section>

  <section class="p-section p-letter-strip">
    <div class="p-container p-letter-strip__inner">
      <RLink to="/letter" class="p-letter-card" active-class="">
        <span class="p-letter-card__stamp" aria-hidden="true">2008</span>
        <span class="p-letter-card__eyebrow"><UiIcon name="feather" :size="14" /> 一封来自开服者的信</span>
        <span class="p-letter-card__title">{{ letterTitle }}</span>
        <span class="p-letter-card__sub">{{ letterSubtitle }}</span>
        <span class="p-letter-card__excerpt">
          <span v-for="(p, i) in excerpt" :key="i">{{ p }}</span>
        </span>
        <span class="p-letter-card__more">展开信纸，读完全文 <UiIcon name="arrowRight" :size="15" /></span>
      </RLink>
      <QqGroupCard compact />
    </div>
  </section>

  <section class="p-section">
    <div class="p-container">
      <div class="p-section__head">
        <h2 class="p-section__title">频道状态</h2>
        <span class="p-section__sub">选择人数较少的频道，体验更流畅</span>
      </div>
      <div v-if="channels.length" class="p-channels">
        <div v-for="c in channels" :key="c.id" class="p-channel">
          <div class="p-channel__head">
            <span class="p-channel__name">{{ c.name }}<small v-if="c.type === 'pvp'" class="p-channel__pvp">决斗</small></span>
            <span v-if="c.running === false" class="p-channel__level is-off">维护中</span>
            <span v-else class="p-channel__level" :class="load(c).cls">{{ load(c).level }}</span>
          </div>
          <div class="p-channel__bar"><i :class="load(c).cls" :style="{ width: Math.max(3, load(c).pct) + '%' }"></i></div>
          <div class="p-channel__meta"><span>频道 {{ c.id }}</span><span>{{ c.users }} / {{ c.maxUsers || '∞' }}</span></div>
        </div>
      </div>
      <div v-else class="p-empty">{{ statusError ? '服务器离线，暂无频道信息' : '暂无频道信息' }}</div>
    </div>
  </section>

  <section class="p-section">
    <div class="p-container p-two-col">
      <div>
        <div class="p-section__head">
          <h2 class="p-section__title">最新公告</h2>
        </div>
        <div class="p-panel">
          <div v-if="newsLoading" class="p-empty"><UiSpinner text="加载中…" /></div>
          <div v-else-if="newsError" class="p-empty">{{ newsError }}</div>
          <div v-else-if="!news.length" class="p-empty">暂无公告</div>
          <ul v-else class="p-news">
            <li v-for="n in news" :key="n.id" class="p-news__item" @click="current = n">
              <span class="p-news__cat" :class="{ 'is-pinned': n.pinned }">{{ n.pinned ? '置顶' : n.category || '公告' }}</span>
              <span class="p-news__title">{{ n.title }}</span>
              <span class="p-news__date">{{ fmtDate(n.created_at) }}</span>
            </li>
          </ul>
        </div>
      </div>
      <div>
        <div class="p-section__head">
          <h2 class="p-section__title">快速开始</h2>
        </div>
        <ol class="p-steps">
          <li v-for="(s, i) in STEPS" :key="i" class="p-step">
            <span class="p-step__num">{{ i + 1 }}</span>
            <div class="p-step__body">
              <div class="p-step__title"><UiIcon :name="s.icon" :size="16" /> {{ s.title }}</div>
              <div class="p-step__desc">{{ s.desc }}</div>
            </div>
          </li>
        </ol>
        <RLink to="/download" class="p-btn p-btn--primary p-btn--block mt-12"><UiIcon name="download" :size="16" /> 前往下载页</RLink>
      </div>
    </div>
  </section>

  <UiDialog :open="!!current" :title="current?.title" width="640px" mask-closable @close="current = null">
    <div v-if="current" class="p-news-detail">
      <div class="p-news-detail__meta">
        <span class="p-news__cat" :class="{ 'is-pinned': current.pinned }">{{ current.category || '公告' }}</span>
        <span>{{ fmtTime(current.created_at, false) }}</span>
        <span v-if="current.author">发布：{{ current.author }}</span>
      </div>
      <div class="p-news-detail__content">{{ current.content }}</div>
    </div>
  </UiDialog>
</template>
