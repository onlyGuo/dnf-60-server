<script setup vapor>
import { ref, computed, onMounted } from 'vue'
import RLink from '../../router/RLink.vue'
import { portalApi } from '../../api/index.js'
import { serverStatus } from '../../stores/portal.js'
import { fmtBytes, fmtNum, copyText } from '../../utils/format.js'
import { toast } from '../../stores/toast.js'
import UiIcon from '../../components/UiIcon.vue'
import UiSpinner from '../../components/UiSpinner.vue'

const info = ref(null)
const macInfo = ref(null)
const loading = ref(true)
const error = ref('')
const showAll = ref(false)
const openFaq = ref(-1)

const files = computed(() => {
  const list = info.value?.files || []
  return showAll.value ? list : list.slice(0, 12)
})
const fullAvailable = computed(() => serverStatus.value?.fullPatchAvailable ?? (!!info.value?.launcherAvailable || !!info.value?.files?.length))
const hashes = computed(() => {
  const list = [
    { name: 'DNFPatchInstaller.exe', alias: 'patch.zip 内的「DNF60怀旧服补丁安装器.exe」与单独下载的 installer.exe 是同一个文件', v: info.value?.installer?.sha256, size: info.value?.installer?.size },
    { name: 'DNFLauncher.exe', alias: '登录器 launcher.exe，也包含在离线完整补丁中', v: info.value?.launcher?.sha256, size: info.value?.launcher?.size },
  ]
  if (macInfo.value?.available && macInfo.value?.sha256) {
    list.push({ name: macInfo.value?.filename || 'DNF60-macOS.dmg', alias: 'macOS 客户端安装包（含登录器、A12 补丁与 Wine 环境）', v: macInfo.value.sha256, size: macInfo.value.size })
  }
  return list
})
async function copy(v, msg = '已复制') {
  if (v && (await copyText(v))) toast.success(msg)
}

const FAQ = computed(() => [
  { q: '需要先安装原版客户端吗？', a: `推荐先准备原版 DNF 60 版本客户端，把补丁安装到它的目录，只需下载 ${fmtBytes(info.value?.size || 0)} 左右的修复文件。没有原版客户端也可以：安装时选择一个空目录，安装完成后打开登录器，它会按服务器的完整文件清单下载全部客户端文件（${serverStatus.value?.totalSize ? '约 ' + fmtBytes(serverStatus.value.totalSize) : '体积较大'}，耗时较长，支持断点续传）。` },
  { q: 'patch.zip、离线完整补丁、单独的登录器 / 安装器有什么区别？', a: 'patch.zip 是主推方式：里面是在线安装器和写好服务器地址的 server.ini，安装器运行时从服务器下载最新的修复文件和登录器，并逐个校验 SHA-256。离线完整补丁 patch-full.zip 把修复文件和登录器直接打包，适合网络不稳定时手动解压覆盖。单独的 installer.exe 不带 server.ini，运行时需要手动输入服务器地址；单独的 launcher.exe 用于登录器损坏或丢失时替换。' },
  { q: '安装器提示无法连接服务器？', a: '确认 server.ini 与安装器在同一个文件夹（不要在压缩包里直接双击运行）。安装器的「更改服务器…」可以手动填写本页顶部显示的服务器地址并「测试连接」。如果在本机能打开本页而安装器连不上，可能是防火墙拦截了安装器联网。' },
  { q: 'Windows 10 / 11 能玩吗？', a: '可以。补丁中的修复文件就是为现代 Windows 准备的。如遇高分屏画面模糊，可在登录器「设置」中开启「现代 Windows 兼容」（默认关闭）；仍有问题时右键 DNF.exe（A5 版本为 DNF_test.exe）→「属性」→「兼容性」尝试兼容模式，并确认已安装 DirectX 9.0c 运行库；也可在登录器「设置」中点击「上传诊断日志」便于管理员排查。' },
  { q: '登录器更新很慢或失败？', a: '登录器只下载与服务器哈希不同的文件，支持断点续传：失败后重新打开登录器会从中断处继续。「设置 → 修复」中的「全量校验并修复」会忽略缓存重新校验全部文件。' },
  { q: '游戏中出现乱码？', a: '请在「控制面板 → 区域 → 管理 → 非 Unicode 程序的语言」中选择「中文（简体，中国）」后重启电脑。' },
])

onMounted(async () => {
  try {
    info.value = await portalApi.patchInfo()
  } catch (e) {
    error.value = e.message
  } finally {
    loading.value = false
  }
  try {
    const r = await fetch('/api/patch/mac')
    if (r.ok) macInfo.value = await r.json()
  } catch {}
})
</script>

<template>
  <section class="p-page-hero p-dl-hero">
    <div class="p-container">
      <h1 class="p-page-hero__title">下载游戏</h1>
      <p class="p-page-hero__desc">下载补丁安装器，解压后运行，它会自动连接本服务器、在线安装补丁和登录器。之后打开登录器即可自动更新并进入游戏。</p>
      <div v-if="info" class="p-dl-target">
        <span class="p-dl-target__dot"></span>
        <span>本补丁将连接：</span>
        <b class="mono">{{ info.serverUrl }}</b>
        <span class="muted">（{{ info.serverName }}<template v-if="info.host"> · 游戏地址 {{ info.host }}:{{ info.bridgePort }}</template>）</span>
        <button type="button" class="p-link" @click="copy(info.serverUrl, '服务器地址已复制')"><UiIcon name="copy" :size="13" /> 复制</button>
      </div>
    </div>
  </section>

  <section class="p-section">
    <div class="p-container">
      <div v-if="loading" class="p-panel p-empty"><UiSpinner text="正在获取补丁信息…" /></div>
      <div v-else-if="error" class="p-panel p-empty"><UiIcon name="alert" :size="20" /> 补丁信息获取失败：{{ error }}</div>
      <template v-else>
        <div class="p-dl-main">
          <div class="p-dl-card is-primary p-dl-feature">
            <div class="p-dl-card__badge">推荐</div>
            <div class="p-dl-feature__top">
              <div class="p-dl-card__icon"><UiIcon name="package" :size="34" :stroke="1.5" /></div>
              <div>
                <h3>补丁安装器（在线安装）</h3>
                <p>解压后运行其中的安装器：自动连接本服务器，选择游戏目录，在线下载修复文件与登录器并逐个校验 SHA-256，最后创建快捷方式。</p>
              </div>
            </div>
            <div class="p-dl-feature__zip">
              <div class="p-dl-zipfile"><UiIcon name="shieldCheck" :size="15" /><span class="mono">DNF60怀旧服补丁安装器.exe</span><small>{{ info.installer ? fmtBytes(info.installer.size) : '—' }} · 在线安装器，exe 内不含补丁文件</small></div>
              <div class="p-dl-zipfile"><UiIcon name="settings" :size="15" /><span class="mono">server.ini</span><small>已写入服务器地址 {{ info.serverUrl }}</small></div>
              <div class="p-dl-zipfile"><UiIcon name="fileText" :size="15" /><span class="mono">安装说明.txt</span><small>安装步骤</small></div>
            </div>
            <div class="p-dl-facts">
              <div><UiIcon name="link" :size="16" /><b>自动连接</b><span>从 server.ini 读取本服务器地址，无需手动填写</span></div>
              <div><UiIcon name="shieldCheck" :size="16" /><b>先校验后写入</b><span>全部文件下载并通过 SHA-256 校验后才写入游戏目录</span></div>
              <div><UiIcon name="undo" :size="16" /><b>失败不留痕</b><span>任何文件失败，游戏目录保持原样；被替换的文件自动备份</span></div>
            </div>
            <div class="p-dl-feature__foot">
              <a v-if="info.installerAvailable" class="p-btn p-btn--primary p-btn--lg" href="/download/patch.zip">
                <UiIcon name="download" :size="18" /> 下载 patch.zip
              </a>
              <div v-else class="p-dl-card__warn"><UiIcon name="alert" :size="15" /> 服务器还没有构建补丁安装器，请先使用右侧的离线完整补丁。</div>
              <span class="p-dl-card__meta">Windows 10 / 11（自带 .NET Framework 4.8）· 不需要管理员权限 · 不写注册表</span>
            </div>
          </div>
          <div class="p-dl-side">
            <div class="p-dl-mini">
              <div class="p-dl-mini__icon"><UiIcon name="archive" :size="22" :stroke="1.6" /></div>
              <div class="p-dl-mini__main">
                <b>离线完整补丁</b>
                <span>修复文件 + 登录器 + launcher.ini，手动解压覆盖到游戏根目录（与 DNF.exe 同级）。</span>
                <small>{{ fmtNum(info.files?.length || 0) }} 个文件 · 解压后约 {{ fmtBytes((info.size || 0) + (info.launcher?.size || 0)) }}</small>
              </div>
              <a v-if="fullAvailable" class="p-btn" href="/download/patch-full.zip"><UiIcon name="download" :size="16" /> patch-full.zip</a>
              <span v-else class="muted small">暂不可用</span>
            </div>
            <div class="p-dl-mini">
              <div class="p-dl-mini__icon"><UiIcon name="monitor" :size="22" :stroke="1.6" /></div>
              <div class="p-dl-mini__main">
                <b>单独的登录器</b>
                <span>DNFLauncher.exe。登录器丢失或损坏时替换，放到游戏根目录运行。</span>
                <small>{{ info.launcher ? fmtBytes(info.launcher.size) : '—' }}</small>
              </div>
              <a v-if="info.launcherAvailable" class="p-btn" href="/download/launcher.exe"><UiIcon name="download" :size="16" /> launcher.exe</a>
              <span v-else class="muted small">暂不可用</span>
            </div>
            <div class="p-dl-mini">
              <div class="p-dl-mini__icon"><UiIcon name="box" :size="22" :stroke="1.6" /></div>
              <div class="p-dl-mini__main">
                <b>单独的安装器</b>
                <span>DNFPatchInstaller.exe，不带 server.ini，运行时需要手动输入本页顶部的服务器地址。</span>
                <small>{{ info.installer ? fmtBytes(info.installer.size) : '—' }}</small>
              </div>
              <a v-if="info.installerAvailable" class="p-btn" href="/download/installer.exe"><UiIcon name="download" :size="16" /> installer.exe</a>
              <span v-else class="muted small">暂不可用</span>
            </div>
          </div>
        </div>

        <div v-if="macInfo?.available" class="p-dl-mini mt-16" style="border-color: rgba(224, 168, 74, .35); background: linear-gradient(180deg, rgba(40, 32, 36, .95), rgba(22, 18, 22, .95));">
          <div class="p-dl-mini__icon" style="width: 52px; height: 52px;"><UiIcon name="monitor" :size="26" :stroke="1.6" /></div>
          <div class="p-dl-mini__main">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <b style="font-size:17px;">macOS 客户端（Apple Silicon / Intel）</b>
              <span style="font-size:11px;padding:1px 8px;border-radius:10px;background:rgba(224,168,74,.18);color:var(--primary);font-weight:700;">DMG</span>
            </div>
            <span>内置 macOS 原生登录器、A12 客户端补丁与 CrossOver 24.0.7 Wine 运行环境，无需另装 Wine 或 Homebrew。拖入「应用程序」打开后，登录器会自动从服务器下载全部剩余游戏资源（约 {{ serverStatus?.totalSize ? fmtBytes(serverStatus.totalSize) : '2.7 GB' }}，支持断点续传与 SHA-256 校验）。</span>
            <small>{{ macInfo.filename || 'DNF60-macOS.dmg' }} · {{ macInfo.size ? fmtBytes(macInfo.size) : '—' }} · macOS 13+（Apple Silicon 需已安装 Rosetta 2）</small>
          </div>
          <a class="p-btn p-btn--primary" href="/download/mac.dmg"><UiIcon name="download" :size="16" /> 下载 macOS 版</a>
        </div>

        <div class="p-section__head mt-24"><h2 class="p-section__title">安装步骤</h2><span class="p-section__sub">全程约 3~5 分钟（已有原版客户端时）</span></div>
        <ol class="p-dl-steps">
          <li><span>1</span><div><b>下载并解压</b><p>下载 <code>patch.zip</code>，把里面的全部文件解压到<b>同一个文件夹</b>。不要在压缩包里直接双击运行：安装器要从旁边的 <code>server.ini</code> 读取服务器地址。</p></div></li>
          <li><span>2</span><div><b>运行安装器，选择游戏目录</b><p>安装器会自动探测已安装的客户端（包含 <code>Script.pvf</code> 或 <code>ImagePacks2</code> 的目录）。没有原版客户端时可以选一个空目录。</p></div></li>
          <li><span>3</span><div><b>在线安装</b><p>文件清单页列出 新增 / 更新 / 已是最新 的文件。全部下载并校验通过后才写入游戏目录，被替换的原文件备份到 <code>patch-backup-日期</code>；任何文件失败都会让游戏目录保持原样。</p></div></li>
          <li><span>4</span><div><b>打开登录器</b><p>勾选创建桌面快捷方式，运行 <code>DNFLauncher.exe</code>。它比对服务器的文件清单<template v-if="serverStatus?.manifestVersion">（当前版本 <code>{{ serverStatus.manifestVersion }}</code>）</template>，只下载有变化的文件。</p></div></li>
          <li><span>5</span><div><b>登录游戏</b><p>输入账号密码登录，选择频道开始冒险。还没有账号？<RLink to="/register">先注册一个</RLink>。</p></div></li>
        </ol>

        <div class="p-two-col mt-24">
          <div>
            <div class="p-section__head"><h2 class="p-section__title">关于杀毒软件提示</h2></div>
            <div class="p-panel p-av">
              <p class="p-av__lead">部分杀毒软件（含 Windows Defender、SmartScreen）可能把安装器或登录器标记为「未知程序」甚至误报。原因和处理方法如下：</p>
              <div class="p-av__why">
                <div><UiIcon name="shield" :size="16" /><div><b>未签名的新程序</b><span>安装器和登录器没有购买代码签名证书，下载量也少，没有「信誉」，SmartScreen 会提示「未知发布者」，云查杀可能按启发式规则拦截。</span></div></div>
                <div><UiIcon name="download" :size="16" /><div><b>会下载 dll 到游戏目录</b><span>安装器从服务器下载 exe / dll 写入另一个程序（游戏）的目录，这是典型的「下载器」行为特征，即使下载的都是补丁文件。</span></div></div>
                <div><UiIcon name="plug" :size="16" /><div><b>version.dll 插件加载器</b><span>补丁中的 <code>version.dll</code> 会在游戏启动时加载 <code>plugins/</code> 下的修复插件，这是让老客户端在现代 Windows 上正常运行、连接本服务器的必要部分，但「DLL 劫持」式的加载方式容易被启发式规则命中。</span></div></div>
              </div>
              <div class="p-av__how">
                <b>如何添加信任</b>
                <ol>
                  <li>Windows 安全中心 → 病毒和威胁防护 → 管理设置 → 排除项 → 添加排除项 → 文件夹，选择<b>游戏目录</b>和<b>解压安装器的文件夹</b>。</li>
                  <li>SmartScreen 提示「Windows 已保护你的电脑」时，点「更多信息」→「仍要运行」。</li>
                  <li>火绒、360、腾讯电脑管家等：在信任区 / 白名单中添加游戏目录，然后重新运行安装器（被拦截的文件会在下一次安装时补齐）。</li>
                </ol>
              </div>
              <div class="p-av__promise"><UiIcon name="shieldCheck" :size="18" /><span>服务端<b>不会对安装器和登录器做任何修改</b>：下载的 exe 与构建产物逐字节相同，服务器地址写在旁边的 <code>server.ini</code> 里，而不是写进 exe。安装器不写注册表、不提权、不启动隐藏进程。你可以用下面的 SHA-256 校验文件是否完整。</span></div>
            </div>
          </div>
          <div>
            <div class="p-section__head"><h2 class="p-section__title">SHA-256 校验</h2></div>
            <div class="p-panel">
              <div v-for="h in hashes" :key="h.name" class="p-hash">
                <div class="p-hash__head"><b class="mono">{{ h.name }}</b><span class="muted small">{{ h.size ? fmtBytes(h.size) : '' }}</span></div>
                <div class="p-hash__sub">{{ h.alias }}</div>
                <button v-if="h.v" type="button" class="p-hash__val mono" title="点击复制" @click="copy(h.v, 'SHA-256 已复制')">{{ h.v }}<UiIcon name="copy" :size="13" /></button>
                <div v-else class="muted small">服务器上没有这个文件</div>
              </div>
              <div class="p-hash__cmd">
                <span class="muted small">在文件所在目录打开 PowerShell 执行，结果应与上面一致（不区分大小写）：</span>
                <pre class="mono">Get-FileHash .\DNF60怀旧服补丁安装器.exe -Algorithm SHA256
certutil -hashfile DNFLauncher.exe SHA256</pre>
                <template v-if="macInfo?.available">
                  <span class="muted small" style="display:block;margin-top:8px;">macOS 在终端执行：</span>
                  <pre class="mono">shasum -a 256 ~/Downloads/{{ macInfo.filename || 'DNF60-macOS.dmg' }}</pre>
                </template>
              </div>
            </div>
          </div>
        </div>

        <div class="p-section__head mt-24">
          <h2 class="p-section__title">补丁文件清单</h2>
          <span class="p-section__sub">{{ fmtNum(info.files?.length || 0) }} 个文件，共 {{ fmtBytes(info.size) }} · 安装器在线下载这些文件并逐个校验 SHA-256</span>
        </div>
        <div class="p-panel">
          <div v-if="!info.files?.length" class="p-empty">补丁暂未包含文件</div>
          <table v-else class="p-table">
            <thead><tr><th>文件</th><th class="is-right">大小</th><th>SHA-256</th></tr></thead>
            <tbody>
              <tr v-for="f in files" :key="f.path">
                <td class="mono">{{ f.path }}</td>
                <td class="is-right num">{{ fmtBytes(f.size) }}</td>
                <td class="mono p-table__hash" :title="f.sha256" @click="copy(f.sha256, 'SHA-256 已复制')">{{ f.sha256 ? f.sha256.slice(0, 16) + '…' : '—' }}</td>
              </tr>
            </tbody>
          </table>
          <button v-if="info.files?.length > 12" type="button" class="p-more" @click="showAll = !showAll">
            {{ showAll ? '收起' : '显示全部 ' + info.files.length + ' 个文件' }}
          </button>
        </div>
      </template>

      <div class="p-section__head mt-24"><h2 class="p-section__title">常见问题</h2></div>
      <div class="p-faq">
        <div v-for="(f, i) in FAQ" :key="i" class="p-faq__item" :class="{ 'is-open': openFaq === i }">
          <button type="button" class="p-faq__q" @click="openFaq = openFaq === i ? -1 : i">
            <span>{{ f.q }}</span><UiIcon name="chevronDown" :size="16" />
          </button>
          <div v-if="openFaq === i" class="p-faq__a">{{ f.a }}</div>
        </div>
      </div>
      <div class="p-dl-more">
        <UiIcon name="rocket" :size="16" /> 想自己搭建同款怀旧服、登录后台发放装备或用豆包 AI 管理 GM？查看 <RLink to="/docs/deploy">私有部署与 GM 图文教程</RLink> 或访问 <a href="https://github.com/onlyGuo/dnf-60-server" target="_blank" rel="noopener">GitHub 开源仓库</a>。
      </div>
    </div>
  </section>
</template>
