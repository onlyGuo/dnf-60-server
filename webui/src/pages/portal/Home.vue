<script setup vapor>
import { ref, computed, onMounted } from 'vue'
import RLink from '../../router/RLink.vue'
import { portalApi } from '../../api/index.js'
import { serverStatus, statusError, statusLoading, refreshStatus } from '../../stores/portal.js'
import { auth } from '../../stores/auth.js'
import { fmtDate, fmtBytes, fmtNum, fmtTime, copyText } from '../../utils/format.js'
import { toast } from '../../stores/toast.js'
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

const AI_DEPLOY_PROMPT = '帮我部署并启动这个docker镜像：guoshengkai/dnf60-server:full，并告诉我访问地址和GM账号。'
const copiedPrompt = ref(false)
async function copyDeployPrompt() {
  if (await copyText(AI_DEPLOY_PROMPT)) {
    copiedPrompt.value = true
    toast.success('已复制部署指令，直接发给豆包或 Workbuddy 即可！')
    setTimeout(() => { copiedPrompt.value = false }, 2200)
  }
}

const channels = computed(() => serverStatus.value?.channels || [])
const STEPS = [
  { icon: 'download', title: '下载补丁或 macOS 客户端', desc: '在「下载」页获取 Windows 在线安装器 patch.zip（或 macOS 一体化 DMG 安装包），已自动绑定本服地址。' },
  { icon: 'folder', title: '解压并选择目录', desc: '解压后运行安装器，选择本地 60 版本客户端目录；没有客户端直接选一个空目录也能全量下载。' },
  { icon: 'shieldCheck', title: 'SHA-256 校验安装', desc: '安装器从服务器拉取最新修复补丁与 DNFLauncher.exe，逐个校验哈希通过后才写入目录。' },
  { icon: 'refresh', title: '登录器增量同步', desc: '打开登录器自动比对服务器清单（默认激活 2011 国服 A12 版本），断点续传缺失或更新的资源。' },
  { icon: 'play', title: '登录进入阿拉德', desc: '输入门户注册的账号密码即可登录选频道，开启冒险；想自己开服可点击顶部「私有部署」。' },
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
        <p class="p-hero__desc">经典的六大职业、熟悉的格兰之森与天空之城。支持 2011 国服 A12 与进化之光 A5 双版本、Windows 与 macOS 客户端，全协议 JS 热更新，开源支持一句话私有部署与 AI 运维。</p>
        <div class="p-hero__actions">
          <RLink to="/download" class="p-btn p-btn--primary p-btn--lg"><UiIcon name="download" :size="18" /> 下载游戏</RLink>
          <RLink v-if="!auth.token" to="/register" class="p-btn p-btn--lg"><UiIcon name="user" :size="18" /> 注册账号</RLink>
          <RLink v-else to="/me" class="p-btn p-btn--lg"><UiIcon name="user" :size="18" /> 个人中心</RLink>
          <RLink to="/docs" class="p-btn p-btn--lg"><UiIcon name="rocket" :size="18" /> 私有部署</RLink>
          <a href="https://github.com/onlyGuo/dnf-60-server" target="_blank" rel="noopener" class="p-btn p-btn--lg"><UiIcon name="github" :size="18" /> GitHub</a>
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

  <section class="p-section p-deploy-strip">
    <div class="p-container">
      <div class="p-deploy-banner">
        <div class="p-deploy-banner__head">
          <div>
            <div class="p-deploy-banner__badges">
              <span class="p-deploy-badge is-gold"><UiIcon name="zap" :size="13" /> 零门槛极速开服</span>
              <span class="p-deploy-badge"><UiIcon name="package" :size="13" /> 内置 2.95GB 完整 A12 客户端 + 双端登录器</span>
              <a href="https://github.com/onlyGuo/dnf-60-server" target="_blank" rel="noopener" class="p-deploy-badge is-link">
                <UiIcon name="github" :size="13" /> GitHub - onlyGuo/dnf-60-server: DNF 60 服务器
              </a>
            </div>
            <h2 class="p-deploy-banner__title">想自己架设服务器？跟 <span>豆包</span> 或 <span>Workbuddy</span> 说一句话就能开服</h2>
            <p class="p-deploy-banner__desc">全量镜像 <code>guoshengkai/dnf60-server:full</code> 已打包好服务端、2011 国服 A12 完整客户端、Windows 登录器与 macOS 安装包。把下面这句话复制发给 AI 助手即可自动完成部署：</p>
          </div>
        </div>
        <div class="p-deploy-prompt" @click="copyDeployPrompt">
          <div class="p-deploy-prompt__label"><UiIcon name="bot" :size="16" /> 发送给豆包 / Workbuddy</div>
          <code class="p-deploy-prompt__text">{{ AI_DEPLOY_PROMPT }}</code>
          <button type="button" class="p-btn p-btn--primary p-deploy-prompt__btn" @click.stop="copyDeployPrompt">
            <UiIcon :name="copiedPrompt ? 'check' : 'copy'" :size="16" /> {{ copiedPrompt ? '已复制指令' : '一键复制话术' }}
          </button>
        </div>
        <div class="p-deploy-links">
          <RLink to="/docs/deploy" class="p-deploy-link" active-class=""><UiIcon name="rocket" :size="15" /><span><b>极速私有部署图文教程</b><small>一句话 AI 部署与 Docker Compose 详解</small></span><UiIcon name="arrowRight" :size="14" /></RLink>
          <RLink to="/docs/deploy#登录后台与发放装备" class="p-deploy-link" active-class=""><UiIcon name="gift" :size="15" /><span><b>登录后台与发放装备</b><small>拿 GM 账号、改公网地址、可视化发 +13 史诗</small></span><UiIcon name="arrowRight" :size="14" /></RLink>
          <RLink to="/docs/deploy#配置-mcp-用豆包直接管理-gm" class="p-deploy-link" active-class=""><UiIcon name="bot" :size="15" /><span><b>配置 MCP 用豆包直接管 GM</b><small>89 个 AI 运维工具，一句话发装备/改等级/查崩溃</small></span><UiIcon name="arrowRight" :size="14" /></RLink>
          <RLink to="/admin" class="p-deploy-link" active-class=""><UiIcon name="settings" :size="15" /><span><b>进入管理控制台 (/admin)</b><small>频道热启停 · 协议热更新 · PVF 在线编辑</small></span><UiIcon name="arrowRight" :size="14" /></RLink>
        </div>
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
