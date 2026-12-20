# DNF 60 怀旧服 Web 前端

前台门户 + 管理控制台。Vue 3.6 **Vapor 模式**（无虚拟 DOM）+ Vite 8 + Monaco Editor，全部依赖本地打包，局域网离线可用。

| 依赖 | 版本 |
| --- | --- |
| vue | 3.6.0-rc.20（含 @vue/runtime-vapor） |
| vite | 8.4.4 |
| @vitejs/plugin-vue | 6.1.2 |
| monaco-editor | 0.58.0 |
| marked | 18.4.2（文档中心 / 信件页 Markdown 渲染） |
| highlight.js | 11.13.0（文档代码高亮，只注册用到的 12 种语言） |

## 开发

```bash
cd webui
npm install
npm run dev          # http://localhost:5173，/api 与 /download 代理到 http://localhost:8080
```

后端地址不同可用环境变量：`DNF_BACKEND=http://192.168.1.10:8080 npm run dev`。

## 构建

```bash
npm run build        # 输出到 webui/dist
```

Spring Boot（`WebConfig`）优先从 `./webui/dist` 提供静态文件，未知路径回退 `index.html`，所以构建后直接重启或刷新后端即可，无需拷贝。

### 冒烟测试（可选）

```bash
npm run build && npm run smoke
```

`scripts/smoke.mjs` 用内置的模拟接口托管 `dist`，再用本机的无头 Edge / Chrome 打开全部页面，检查能否渲染、有没有运行时错误。不需要后端，也不访问外网。
`SMOKE_SHOT=目录` 会改为截图，`SMOKE_PAGES=/,/admin?__auth` 可指定页面（`__auth` 会注入一个超级管理员的模拟登录状态）。

`scripts/live-shots.mjs` 针对**真实后端**截图检查：用无头 Edge 的 CDP 自动登录，逐页（含对话框、编辑器补全/悬停、SQL 与 JS 控制台）截图到 `scripts/shots/`，同时收集控制台错误与未捕获异常，结果写入 `scripts/shots/report.json`。默认只做只读操作。

`ash
node scripts/live-shots.mjs                          # 全部页面，1920×1080 与 1366×768
SHOTS=scripts-edit,db SIZES=1366x768 node scripts/live-shots.mjs
THEME=dark OUT=scripts/shots/dark node scripts/live-shots.mjs
`

登录账号由 `DNF_USER` / `DNF_PASS` 指定，后端地址由 `BASE` 指定。步骤可带 `scroll`（把某元素滚到视口顶部再截图，用于长页面）。

标记为 `flow` 的步骤会写入并清理临时数据，只在 `SHOTS` 中显式写出含 `flow` 的关键字时运行（建议 `SIZES=1920x1080`，每个尺寸都会跑一遍）：

| 步骤 | 做什么 |
| --- | --- |
| `news-flow` | 新建、编辑、删除 `zz_test_` 草稿公告 |
| `lib-flow` | 编辑预先建好的 `zz_test_lib` 公共库并检查补全刷新 |
| `channel-flow` | 新建频道 99（端口 19999，名称 zz_test）→ 停止 → 启动 → 二次确认删除 |
| `mcp-flow` | 创建只读令牌 zz_test（7 天）→ 明文展示 → 停用 → 删除 |
| `pvf-flow` | 在 `etc/guild.etc` 末尾加一行注释并 Ctrl+S 保存为待应用 → 审阅差异 → 打开一键应用确认框（**不应用**）→ 撤销 |

```bash
SHOTS=channel-flow,mcp-flow,pvf-flow SIZES=1920x1080 node scripts/live-shots.mjs
```

## 目录结构

```
webui/
├─ index.html
├─ vite.config.js           代理、构建配置
├─ public/favicon.svg
├─ scripts/smoke.mjs        冒烟测试（模拟接口 + 无头浏览器）
├─ scripts/live-shots.mjs   真实后端截图检查（CDP，自动登录，收集控制台错误）
└─ src/
   ├─ main.js               createVaporApp 入口、401 处理
   ├─ App.vue               布局切换 + 页面视图 + Toast/对话框宿主
   ├─ api/
   │  ├─ http.js            fetch 封装：超时、错误 toast、401、XHR 上传进度、下载、?token=
   │  └─ index.js           按后端控制器分组的接口函数
   ├─ router/
   │  ├─ router.js          自写 history 路由：参数、可选参数、通配、守卫、离开确认、懒加载
   │  ├─ index.js           路由表与角色守卫
   │  └─ RLink.vue          链接组件
   ├─ stores/               auth（令牌）、theme（浅色/深色）、toast、dialogs（confirm/prompt）、
   │                        logs（共享 SSE 日志流）、catalog（PVF 物品/任务名称缓存）、portal
   ├─ components/           基础组件（Ui*，含单选卡片 UiRadioCards）、Monaco 封装、CodeBlock（带复制的代码块）、
   │                        QqGroupCard（加群卡片）、物品图标与物品选择器
   ├─ content/
   │  ├─ letter.md          「写给勇士的一封信」原文（照原文渲染，不改写）；letter.js 切出标题/正文/加群信息
   │  └─ docs/*.md          文档中心内容，index.js 为目录（分组与顺序，标题取各文件一级标题）
   ├─ layouts/              PortalLayout（门户）、AdminLayout（侧边栏 + 顶栏）
   ├─ monaco/index.js       Monaco 初始化：中文语言包、worker、主题、JS 语言服务与 d.ts 注入
   ├─ pages/portal/         首页、下载、文档中心 Docs、写给勇士的一封信 Letter、排行榜、登录、注册、个人中心、公告详情、404
   ├─ pages/admin/          仪表盘、在线会话、账号、角色（含详情）、数据库、文件、协议、日志、公告、审计、
   │                        服务器配置 ServerSettings、频道管理 Channels、PVF 管理 Pvf、MCP / Agent Mcp
   │  ├─ pvf/               待应用变更与差异、备份、一键应用/恢复对话框、新增文件、上传替换
   │  ├─ mcp/tools.js       MCP 工具分组与需要 confirm 的工具表
   │  ├─ character/         发放物品、发送邮件对话框
   │  ├─ db/                数据表格、表结构、SQL 控制台
   │  ├─ files/             文本文件在线编辑
   │  └─ scripts/           脚本编辑器、新建对话框、JS 控制台、运行日志面板、模板
   ├─ styles/               base（主题变量）、components、admin、portal
   └─ utils/                格式化、游戏常量与账号/密码校验、地址与端口校验 net.js、Markdown 渲染 markdown.js
```

## Vapor 模式说明

- 所有自写组件都是 `<script setup vapor>`，入口使用 `createVaporApp`（`vue` 包的 esm-bundler 入口同时导出 runtime-dom 和 runtime-vapor）。
- `@vitejs/plugin-vue` 6.x 读取 SFC 的 `vapor` 标记，把模板编译成 `template()` + `renderEffect()` + `createFor/createIf` 等直接操作 DOM 的代码，组件对象带 `__vapor: true`。
- 验证方法：构建产物里全部 79 个 SFC 组件都带 `__vapor:!0`，并且不含 `createElementVNode`、`openBlock`、`createElementBlock`、`createVNode` 这类虚拟 DOM 渲染函数（包括 Monaco 分块在内都是 0 处）。
- 不使用任何依赖虚拟 DOM 的组件库，也不用 vue-router 的 `RouterView`。路由由 `src/router/router.js` 实现，页面通过 `<component :is>` 渲染，Vapor 编译后对应 `createDynamicComponent`。
- 弹层（对话框、抽屉、下拉、Toast）用 `<Teleport to="body">` 实现（编译为 `VaporTeleport`），过渡用 `<Transition>`（编译为 `VaporTransition`）。
- 编写注意：同一个组件上不要同时写 `v-model` 和 `@update:model-value`，两者会编译成同名属性。需要在值变化时做额外处理，请用 `watch`。

## 主题

`src/styles/base.css` 用 CSS 变量定义三套主题：控制台浅色、控制台深色（`html[data-area=admin][data-theme=dark]`）、门户深色游戏风（`html[data-area=portal]`）。主题变量设在 `html` 上，所以挂在 body 上的弹层也能取到。控制台顶栏可以切换主题，选择保存在 localStorage。

## 鉴权

- `POST /api/auth/login` 返回的令牌保存在 localStorage 的 `dnf.auth` 里，门户和控制台共用，请求头为 `Authorization: Bearer <token>`。
- `<img>`（物品图标）、EventSource（日志流）和下载链接无法设置请求头，改用 `?token=`（`withToken()`）。
- 接口返回 401 时清除令牌；如果当前页面需要登录，跳转到门户或控制台的登录页（带 `redirect`）。
- 菜单按角色显示：GM（role=1）可以进入控制台；服务器配置、频道管理、文件管理、协议管理、数据库管理、MCP / Agent 只对超级管理员（role=2）显示，路由守卫也会拦截。PVF 管理 GM 可浏览，编辑、上传、标记删除、撤销、一键应用、从备份恢复只对超级管理员显示。

## Monaco 与类型注入原理

1. **本地打包**：`src/monaco/index.js` 通过 `?worker` 导入 `editor.worker`、`ts.worker`、`json.worker`，由 Vite 构建成独立的 worker 文件，`self.MonacoEnvironment.getWorker` 按语言返回对应 worker。在编辑器模块之前先导入 `monaco-editor/nls/lang/zh-cn`，界面显示中文。codicon 字体同样打包在本地。
2. **编译选项**：`javascriptDefaults.setCompilerOptions({ allowJs: true, checkJs: true, target: ES2022, lib: ['es2022'] })`。只加载 ES2022 标准库，所以补全里不会出现 `window`、`document` 这类 DOM 全局对象。`noLib` 保持关闭。
3. **注入声明**：编辑器首次打开时请求 `GET /api/admin/scripts/typings`（服务端 `dnf-api.d.ts` 加上当前公共库名），通过 `addExtraLib(text, 'file:///typings/dnf-api.d.ts')` 注入。这样 `pvf.`、`db.`、`server.`、`util.`、`log.`、`writer().` 等全局对象都有中文补全和悬浮文档。保存公共库或「全部重新加载」后会重新注入。
   同时请求 `GET /api/admin/scripts/library-sources`（全部公共库源码 `[{id, name, version, content}]`），每个库以 `addExtraLib(content, 'file:///node_modules/<库名>/index.js')` 注入，编译选项为 `module: CommonJS`、`moduleResolution: Node`、`maxNodeModuleJsDepth: 2`，所以 `require('proto')` 能解析到库源码，`const P = require('proto'); P.` 会补全出库的真实导出。正在编辑的公共库不注入（编辑器模型就是它本身，见 `setActiveLibrary`），离开编辑器后恢复。保存公共库、恢复内置版本、「全部重新加载」或「刷新类型提示」后重新拉取。历史 / 内置对比视图的模型放在 `file:///diff/` 下，同样能解析 `require`。
4. **让 `s.` / `pkt.` 有类型**：JS 文件的函数参数只能通过 JSDoc 获得类型，内置脚本又没有写 JSDoc。编辑器会在模型最前面加一段**隐藏头**：

   ```js
   /**
    * @param {Session} s 当前会话
    * @param {PacketReader} pkt 上行包
    */
   ```

   隐藏头用 `editor.setHiddenAreas()` 隐藏。行号减去头部行数显示，`v-model` 输出时去掉头部，所以保存的内容不含它。选区不能进入隐藏头（Ctrl+A 只选中可见内容）；如果某次编辑仍然删到了隐藏头（例如在第一行行首退格），编辑器会自动恢复隐藏头，只保留用户内容。服务端 `validate` 返回的行列号、日志里的「文件:行号」跳转也都自动加上偏移。事件脚本按事件名使用不同的头（`udp.packet` 是 `UdpPeer`/`Bytes`，`packet.unhandled` 是 `PacketReader`）。JS 控制台的隐藏头声明 `/** @type {Session} */ var s;`。
   限制：JSDoc 只会附着到文件的第一条语句。如果 `function handle` 前面还有 `const x = require(...)` 这类语句，参数类型就不会生效，需要在 `handle` 上方手写 `@param` 注释。脚本里已经写了 `@param {` 时不会再加隐藏头。
5. **诊断**：TypeScript 本地诊断和服务端诊断同时显示。服务端诊断在停止输入 600ms 后调用 `POST /api/admin/scripts/validate`，结果以 `owner=server` 设为 markers。所有脚本在语言服务里共享全局作用域，所以忽略跨文件的重复声明错误（2393/2451/2300 等）。
6. **快捷键**：Ctrl+S 保存（带可选修改备注），SQL 控制台和 JS 控制台用 Ctrl+Enter 执行选中内容或全部。

## 与后端的约定

- 错误格式为 `{"error":"中文原因"}`，由 `http.js` 统一弹出 toast（部分表单改为在页面内显示）。
- PVF 物品目录接口（`/api/admin/pvf/items`、`item-categories`、`icon`、`quests`、`dungeons`）由 `PvfCatalogController` 提供，开发本前端时这个控制器还不存在。接口返回 404 或连接失败时：物品选择器提示「物品目录接口未就绪」，并允许直接输入物品 ID；角色物品只显示 ID 和占位图标；任务和副本不显示名称。

## 页面说明（本轮新增 / 改造）

### 控制台

| 路由 | 页面 | 接口 | 要点 |
| --- | --- | --- | --- |
| `/admin/server` | 服务器配置 | `GET/PUT /api/admin/server/settings`、`POST …/settings/resolve` | 只读概览（名称、对外地址 → 解析 IP、对外 Web 地址，留空时显示 `effectiveWebUrl`）、DDNS 状态与「立即解析」、地址用途表、`application.yml` 只读项（标「需重启」）。「编辑设置」对话框：固定 IP / DDNS 单选卡片、IPv4 与域名格式校验（规则同服务端）、Web 端口、对外 Web 地址；保存前确认框写明影响 |
| `/admin/channels` | 频道管理 | `/api/admin/server/channels`（CRUD）与 `/{id}/start|stop|restart` | 卡片 / 表格两种视图，每 5 秒刷新（页面隐藏时暂停）；状态：运行中 / 已停止 / 已停用 / 监听失败（显示错误）/ 重启待生效 / 暂停接入；停止、重启确认框写明在线人数与连接数；删除两次确认（第二次输入频道号）；新建 / 编辑对话框校验端口冲突（网关、Web、其他频道） |
| `/admin/pvf` | PVF 管理 | `PvfAdminController` 全部接口 | 文件树与搜索带待应用标记（M 修改 / A 新增 / D 删除，目录显示数量）；Monaco 只读 / 编辑切换，CP949 / GBK 可切换，`Ctrl+S` 保存为待应用（可填备注，编码错误会标出行号）；「待应用版本 / 原版」切换；新增文件、上传替换、标记删除、撤销；「待应用变更」列表 + Monaco 并排 / 行内差异；「一键应用」按钮带数量徽标，确认框写明后果并可勾选 force（有冲突时必须勾选），任务进度（步骤、进度条、日志滚动，每 500ms 轮询 `apply/status`），完成 / 失败 / 已回滚结果；「备份」列表与恢复（同样的确认与进度）。打开页面时若有任务在跑，自动接上进度 |
| `/admin/mcp` | MCP / Agent | `/api/admin/mcp/info`、`/tokens` | 端点、协议版本、工具统计；令牌（创建：名称、readonly / full、有效期；明文只显示一次，复制按钮与带令牌的 Claude Code 命令；列表：前缀、权限、创建人、最后使用、有效期、启用开关、删除）；客户端配置（自动填入端点，可临时粘贴令牌替换占位符）；工具清单（按分组、只读 / 写 / 危险 / 需 confirm 标签、可搜索）；资源与提示词；Agent Skill 下载与安装说明 |

侧边栏分组：概览 / 游戏运营 / 服务器（服务器配置、频道管理、PVF 管理、文件管理）/ 开发与运维（协议管理、数据库管理、MCP / Agent、审计日志）。仪表盘新增「频道」卡片（超级管理员读频道管理接口显示在线人数，GM 读仪表盘配置摘要），配置摘要显示服务器名称、对外地址与对外 Web 地址。

### 门户

| 路由 | 页面 | 要点 |
| --- | --- | --- |
| `/download` | 下载 | 主推 `patch.zip`（在线安装器 + server.ini），顶部显示「本补丁将连接：`serverUrl`」；另有离线完整补丁、单独登录器、单独安装器；安装步骤；杀软说明（误报原因、如何添加信任、服务端不修改 exe）；安装器 / 登录器 SHA-256（点击复制）与校验命令；补丁文件清单（大小、SHA-256） |
| `/docs/:slug?` | 文档中心 | 左侧目录 + 搜索（`Ctrl+K` 或 `/`，按小节全文检索、高亮）、右侧本页大纲（滚动高亮）、代码高亮与复制按钮、提示块（`> [!NOTE]` / `TIP` / `IMPORTANT` / `WARNING` / `DANGER`）、上一篇 / 下一篇。路由 `meta.keepAlive` 让切换章节时不重建页面 |
| `/letter` | 写给勇士的一封信 | 原文来自 `content/letter.md`；星空与暖光背景、羊皮纸信笺、宋体 / 楷体字体栈（不加载外部字体）、逐段淡入（`prefers-reduced-motion` 时直接显示）、落款与火漆印、QQ 群卡片（群号与暗号一键复制） |
| `/` | 首页 | 新增信件预览卡片（原文开头）与 QQ 群卡片；快速开始步骤改为在线安装器流程；频道显示决斗类型与维护中状态 |

门户导航：首页、下载、文档、排行榜、写给勇士的一封信、登录 / 个人中心。

### 文档中心内容

`src/content/docs/*.md`，以仓库实现为准（README、docs/*.md、agent-skill、`dnf-api.d.ts`、公共库源码、Java 关键类）：

| 分组 | 文件 |
| --- | --- |
| 了解本服 | `overview.md` 服务说明、`features.md` 功能特色 |
| 部署与运维 | `deploy.md` 部署与运维（Docker 部分为通用写法，镜像名以实际为准）、`mcp.md` MCP 与 Agent Skill（87 个工具的表由 `/api/admin/mcp/info` 生成） |
| JS 协议脚本开发 | `script-basics.md` 入门、`script-packets.md` 数据包读写、`script-session.md` 会话与存档、`script-globals.md` 全局对象、`script-libs.md` 公共库与事件、`script-runtime.md` 运行机制、`script-debug.md` 调试、`script-examples.md` 完整示例与常见错误 |

新增文档：在 `content/docs/` 放一个以 `# 标题` 开头的 md，并在 `content/docs/index.js` 的分组中登记文件名（不含扩展名）。文档内链接写 `/docs/<文件名>#<锚点>`，锚点为标题文字去掉标点、空白换成 `-`（见 `utils/markdown.js` 的 `slugify`）。