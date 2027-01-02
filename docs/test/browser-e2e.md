# 浏览器端到端验证（t18）：A12 主流程真实浏览器实测

> 记录时间：2027-01-01 03:38–04:36（Asia/Shanghai）。执行角色：browser-qa。
> 写入范围：本文件 + `analysis/e2e/**`。**未修改** `web-client/src`、`web-client/core`、`src/main/java`，未重启服务端。
> 服务端 8080 的 java 进程 PID 6176（由前序任务启动）在验证期间持续运行，本任务只读使用。

## 0. 结论（TL;DR）

| 验收项 | 结果 | 证据 |
| --- | --- | --- |
| 真实浏览器加载 `/webplay/` 并记录页面状态与加载错误 | **通过** | Chrome 159 headless（自有 profile）+ CDP；`raw/boot-01.json/.png`、`raw/step-01-login.png`（12.4s 进登录界面，WebGL2、DnfCore、0 异常 / 0 控制台错误 / 0 失败请求） |
| 登录 / 选角 / 城镇移动 / 城镇传送 / 进入副本 | **通过** | `step-01..06`、`step-07`（坐标 474,234→624,234→549,234）、`step-08/09`（调试传送→艾尔文防线·地下城入口）、`step-11/12`（进洛兰副本），服务端日志 `LOGIN 成功`、`SELECT_DUNGEON id=1`、`进入副本 1 难度 0 房间数 6` |
| 普攻 / 技能 / 受击 / 拾取 | **通过** | `step-13..18`（伤害 77/75、4→8 Combo、连击率 50%→75%、技能冷却 5.4→4.8s、MP 下降、`技能冷却中 (4.1s)`）、`step-29`（受击 `-19`、HP 红球下降）、`step-15`（`获得 [命运硬币]`、金币 33→36→39）；WS `1:42`×8、`1:46`×2 |
| 房间切换（MOVE_MAP） | **通过（1 次成功）** | `raw/step-22/23` 走到发光的门；服务端 `04:06:30 A12 MOVE_MAP -> 1 0 mapId 4 revisit false mobs 4`；`step-29..30` 第二房间战斗 |
| 翻牌（`0:35` → `0:72/73` 4 卡） | **未达成（被缺陷 + 阵亡阻塞）** | 见 §4 D1：重访已清房间后客户端永久卡在加载画面；且 Lv.2 角色两次被击杀（复活币 10→9）。未到 Boss 房，无翻牌截图 |
| 控制台 / 网络错误与复现步骤 | **通过（0 错误）** | 两轮 CDP 监视器（共 35 分钟）：`consoleErrors=0, exceptions=0, logErrors=0, failedRequests=0, httpErrors=0`；复现步骤见 §6 |
| 若自动化不可用则替代验证 | **不适用（自动化可用）** | 自建 headless Chrome + 原生 CDP 全部可用；仍按验收要求给出受阻项的替代路径（`返回城镇`/`返回选角` 脱困，见 §4） |

**总体判断**：改造后的 `/webplay/`（dist 构建于 03:39:48，入口 `assets/index-BofeWPuO.js`）在真实 Chrome 159 中可从加载一路走到副本第 2 房间并完成战斗、技能、受击、拾取、复活；主流程**真实走通**。但发现 **1 个 P0 缺陷（D1）**：`0:29` 重访房间精简包未被客户端支持，走回已清房间即永久卡在「正在从 PVF 加载地下城房间与怪物动画…」。这不是本轮 t12/t13 改造引入（`git show HEAD` 与当前 `case 29` 一致），是既有缺口，但会阻断一切需要走回头路的副本通关（含 Boss/翻牌）。**建议集成/最终验收前修复**（修复点见 §4）。

## 1. 环境与工具

| 项 | 值 |
| --- | --- |
| 主机 / 工作目录 | Windows，`F:\Project\IdeaProject\dnf-60-server` |
| 浏览器 | `C:\Program Files\Google\Chrome\Application\chrome.exe` **159.0.8154.113**，`--headless=new`，`--window-size=1400,900`，`--enable-unsafe-swiftshader --use-angle=swiftshader`（软件 WebGL2） |
| 浏览器 profile | 任务自有 `analysis/e2e/profile`（不触碰用户日常 Chrome；经 `--user-data-dir` 指定，`Browser.close` 退出） |
| 自动化方式 | 原生 CDP（Node 24 内置 `WebSocket`，零第三方依赖，`analysis/e2e/tools/cdp.mjs` 复制自 `web-client/scripts/lib/cdp.mjs`）；`Input.dispatchMouseEvent` / `Input.dispatchKeyEvent` / `Input.insertText` 真实输入事件驱动 canvas 与 DOM；`Page.captureScreenshot` 截图；`Runtime.evaluate` 读 DOM/OPFS；`Network`/`Runtime`/`Log` 事件监视 |
| 服务端 | java PID 6176（本任务未启动/停止/重启），`/api/portal/status` 200、`/webplay/` 200；`web-client/dist` 为 03:39:48 构建（`index-BofeWPuO.js` / `pvfWorker-CEZj4cPo.js` / `index-CoKsg9pB.css`） |
| 账号 | 本地测试账号（`config/.db-secrets.txt` 运行时读取，**本文件不记录凭据**）。`player` 账号选角列表为空（4 槽位全空，游戏开始灰显），故主流程用拥有 `DragnSoul Lv.2 鬼剑士` 的 `admin` 账号 |
| 执行时间线 | 03:38 开始；03:47 player 登录；03:48 admin 登录进城镇；03:51 进洛兰副本；04:06 首次换房 (1,0)；04:12 重访 (0,0) 卡死；04:23 回城；04:24 重新进副本；04:28 复活；04:36 收尾 |

### 1.1 `analysis/e2e/tools/` 脚本（全部可复现，无第三方依赖）

| 文件 | 作用 |
| --- | --- |
| `cdp.mjs` | 最小 CDP 客户端（复制自 `web-client/scripts/lib/cdp.mjs`） |
| `drive.mjs` | 交互式驱动：`nav / state / shot / click <lx> <ly> / dblclick / domclick <sel> / domtype <sel> <text> / keydown / keyup / hold <code> <ms> / press <code> <ms> / type / rect / wait <expr> <ms>`；逻辑坐标固定为 960×480（按 canvas CSS 矩形换算） |
| `monitor.mjs` | 常驻事件监视器：console/异常/Log/网络失败/HTTP≥400/WS 帧统计，写 JSONL + `.summary.json` |
| `probe.mjs` | 早期探针（首次读取 canvas 矩形/OPFS）；注意：其用 `DevToolsActivePort` 文件方式在本机残留旧端口，已被 `drive.mjs` 的固定端口 9333 取代 |
| `ws-stats.cjs` | 读取 `events.jsonl`，按帧头 `cls:id` 统计 WS 发送/接收 |
| `close-browser.mjs` | 仅关闭本任务 9333 端口自启的 headless Chrome（`Browser.close`） |
| `peek-jar.py` | 读 `target/dnf-cn-server-1.2.13.jar` 内 `dungeon.js`，核对服务端 revisit 包体 |

> 手动启动方式（本次实际）：`chrome.exe --headless=new --remote-debugging-port=9333 --user-data-dir=analysis\e2e\profile ...`；随后 `node analysis\e2e\tools\drive.mjs ...`。若要重跑，请先确认 9333 空闲并清掉 `analysis\e2e\profile\DevToolsActivePort`。

## 2. 关键证据截图（`analysis/e2e/raw/`）

| 步骤 | 截图 | 观察点 |
| --- | --- | --- |
| 进入登录界面 | `boot-01.png`、`step-01-login.png` | 标题「地下城与勇士 · 2011 国服 A12 网页端」；账号/密码框；`OPFS 缓存命中: 106 \| 网络分片请求: 0 (0.0 MB) \| DrawCalls: 31`（复用 profile）；右侧系统消息「PVF 引擎就绪：205,111 条目 (OPFS 命中 106 次)」 |
| 频道选择 | `step-02-channel.png`、`step-04-channel-admin.png` | 4 个频道：格兰之森 A/B、天空之城 A、天帷巨兽；「游戏开始」按钮；「结束游戏」 |
| 选角（player） | `step-03-after-start.png` | 4 个空角色槽，「开始游戏」灰显（player 无角色） |
| 选角（admin） | `step-05-charselect.png` | `Lv. 2 DragnSoul 鬼剑士`，1 个角色；「游戏开始」可用 |
| 城镇 | `step-06-town.png` | 「艾尔文防线 · 赛丽亚房间」；状态栏 `(474,234)`；NPC 赛丽亚/邮件箱/金库，HUD、MP/HP 球、快捷栏、右侧聊天栏 |
| 城镇移动 | `step-07-town-move-right.png` | 按住 `ArrowRight` 1.2s：状态栏 `(624,234)`（x +150）；再 `ArrowLeft` 0.6s → `(549,234)`；视野随角色滚动 |
| 城镇地图 / 传送 | `step-08-map-overlay.png`、`step-09-teleport-gate.png` | 「调试传送」打开「阿拉德 & 天界 · 全城镇区域地图」；点击「副本入口区」卡片 → 状态栏 `艾尔文防线 · 地下城入口 (247,262)`，系统消息「已前往 [艾尔文防线 · 地下城入口]」，网络分片 180→192 |
| 副本入口 | `step-10-gate-walk.png`、`step-11-gate-walk2.png` | 在入口区右行 → 世界地图「格兰之森」：洛兰 Lv.01~02 普通级、洛兰深处；底部操作提示「↑↓ 选择地下城 ←→ 选择难度 Space 进入地下城」 |
| 进入副本（洛兰） | `step-12-dungeon-enter.png` | 第 1 房间：角色 `2级 DragnSoul`、`Lv. 1 哥布林`、右上小地图（已访问/问号/Boss 格） |
| 普攻 / 伤害 | `step-13-attack-1.png`、`step-14-attack-2.png`、`step-15-attack-3.png` | 怪物血条「Lv.1 哥布林」、伤害数字 `77`/`75`、`4 Combo`→`8 Combo`、连击杀伤率 `50%`→`75%`；step-15 掉落提示「获得 [命运硬币]」、金币图标 `33`→`36` |
| 技能 | `step-16-skill-z-1.png`、`step-17-skill-z-2.png`、`step-18-skill-a.png` | Z 技能：快捷栏冷却 `5.4`→`4.8`（递减），MP 蓝球明显下降；A 键：屏幕提示「技能冷却中 (4.1s)」 |
| 走位 / 找到门 | `step-19..29`（含 `step-22` 发光拱门、`step-23` 门开） | 房内右行、上/下调整 y 后才触发门；详见 §4 观察 2 |
| 换房后战斗 | `step-29-down.png`、`step-30-room2-fight.png`、`step-31..35` | 服务端 `MOVE_MAP -> 1 0 mapId 4 revisit false mobs 4`；新房间 4 只哥布林；受击 `-19`、HP 红球下降；`87% 连击杀伤率`；金币 36→39 |
| **D1 复现** | `step-36-left-aligned.png`、`step-37/38-room00-*.png`、`step-39-after-esc.png` | 走回已清房间 `(0,0)` → 画面永久「正在从 PVF 加载地下城房间与怪物动画…」，`DrawCalls=57`（正常 83~97）；6 秒后仍相同（字节级相同 PNG）；Esc 仍能弹出系统菜单（设置/键盘/选择角色/选择频道/返回城镇/结束游戏） |
| 脱困（返回城镇） | `step-40-after-returntown.png` | 点击菜单「返回城镇」→ 状态栏 `艾尔文防线 · 地下城入口 (568,249)`；服务端 `04:23:33 回城（give-up） 1 2 568 249` |
| 重进副本 / 阵亡 / 复活 | `step-41-reenter-select.png`、`step-42-reenter-room1.png`、`step-43-reenter-fight.png`、`step-45-revived.png`、`step-46-room2-again.png` | 服务端 `04:24:38 进入副本 1 难度 0 房间数 6`；Lv.2 角色被 4 只哥布林击杀 → 弹窗「角色已倒下，是否使用复活币？剩余复活币：10 个（快捷键 C）」；按 C → HP 回满，服务端 `04:28:50 使用复活币，剩余 9 actor 10001`；随后再次阵亡（剩余 9） |
| 小地图放大 | `step-33-minimap-zoom.png`、`step-45-minimap-zoom.png` | 房间布局：顶行两房（左已访、右当前蓝人）、中列问号、底中 Boss 红牛头；用于路线规划 |

> 截图原始分辨率 1384×805（页面 CSS 像素），canvas 在视口内的矩形 `x=7, y=64.5, w=1370, h=684`（`drive.mjs state` 实测）；逻辑 960×480 坐标由 `lx = (clientX-7)/1370*960` 换算。

## 3. 控制台 / 网络 / WebSocket 统计（两轮监视器）

| 指标 | 第一轮（03:47–04:17，30 分钟，全程） | 第二轮（04:30–04:35，5 分钟，重进副本/复活/收尾） | 启动阶段（`browser-smoke.mjs`，进入登录界面） |
| --- | --- | --- | --- |
| consoleErrors | **0** | **0** | **0** |
| 未捕获异常 exceptions | **0** | **0** | **0** |
| Log errors | **0** | **0** | — |
| 失败请求 failedRequests | **0** | **0** | **0** |
| HTTP≥400 httpErrors | **0** | **0** | **0** |
| Network.requestWillBeSent | 11（监视器 enable 之后的 XHR/资源；页面启动阶段在监视器启动前，见右列 8） | 0（期间只有 WS 帧，无 HTTP 请求） | 8（HTML/JS/CSS/wasm） |
| WS 发送帧 wsSent | 58 帧 / 1,818 B | 1 帧 / 30 B | — |
| WS 接收帧 wsRecv | 66 帧 / 3,084 B | 1 帧 / 24 B | — |

- 摘要文件：`analysis/e2e/raw/events.summary.json`（第一轮最终：`consoleErrors 0, exceptions 0, logErrors 0, failedRequests 0, httpErrors 0, requests 11, wsSent 58, wsRecv 66, wsSentBytes 1818, wsRecvBytes 3084`）；`analysis/e2e/raw/events-phase2.summary.json`（第二轮：`requests 0, wsSent 1, wsRecv 1, wsSentBytes 30, wsRecvBytes 24`，其余 0）。
- WS 帧明细：`analysis/e2e/raw/events.jsonl`（每帧 `t/kind/id/bytes/head`，`head` 仅前 48 base64 字符）、`ws-frame-stats.txt`（按帧头 `cls:id` 聚合）。
- 关键帧序（UTC，`+8` 为本地）：`04:06:30.942` 服务端 `MOVE_MAP -> 1 0 mapId 4`；`04:12:15.454` 服务端 `MOVE_MAP -> 0 0 mapId 3 revisit true`；`20:12:15.458Z sent 1:48` → `20:12:15.479Z recv 39 B（含 0:26 / 1:48 reply / 0:29）` → `20:12:15.479Z sent 1:40 FINISH_LOADING` → `20:12:15.480Z recv 1:40`，此后 WS 再无任何帧（卡死持续 20+ 分钟直到回城）。
- 发送协议聚合（第一轮，`ws-frame-stats.txt`）：`1:1`×2、`1:4`×1、`1:8`×2、`1:15`×1、`1:16`×1、`1:37`×31（城镇移动）、`1:38`×1（换区域）、`1:40`×3（FINISH_LOADING）、`1:42`×8（DIE_MONSTER）、`1:44`×1（USE_COIN，04:28 第二轮未计）、`1:46`×2（GET_ITEM）、`1:48`×2（MOVE_MAP）。接收含 `0:2/0:187`（用户信息/角色名单）、`0:26/0:29`（房主/进房）、`0:28`（地下城信息）、`0:35/0:34`（结算）等。

## 4. 缺陷与观察

### D1（P0，阻塞）重访已清房间后永久卡在加载画面 —— 客户端未适配 A12 `0:29` 重访 8 字节包

**现象**：在洛兰副本第 1 房间 `(0,0)` 清怪后走到 `(1,0)`，从 `(1,0)` 左门返回 `(0,0)` 时：
- 服务端日志（`analysis/e2e/raw/server-log-snippet.txt`）：`2027-01-01T04:12:15.454 [channel/1_48_MOVE_MAP.js] A12 MOVE_MAP -> 0 0 mapId 3 revisit true mobs 0 objDrops 0`。
- 浏览器画面停留在「正在从 PVF 加载地下城房间与怪物动画…」（`step-36-left-aligned.png`、`step-38-room00-recheck.png`）；等待 >6 秒截图字节完全相同（`DrawCalls` 恒 57）；持续 11 分钟无变化。
- Esc 仍弹出系统菜单（`step-39-after-esc.png`），说明主循环与输入未死；「返回城镇」可脱困（`step-40`）。
- 控制台 0 异常、网络 0 失败（不是 JS 错误，是逻辑卡死）。

**根因（静态核对 + 运行时证据一致）**：
1. 服务端 `src/main/resources/scripts-ch12/lib/dungeon.js:227-231`（运行 jar 内 `BOOT-INF/classes/scripts-ch12/lib/dungeon.js` 同版本，`peek-jar.py` 核对）对 `revisit=true` 的 `0:29` 只写 **8 字节**：`u8 x + u8 y + u32 seed + u8 hellDifficulty + u8 mode(0)`；这是 A12 的「重访精简包」语义（t8/t10 已记：0:29 重访 8 字节保留本地状态）。
2. 客户端 `web-client/src/a12Client.ts:1384-1405`（`case 29`）**无 `mode=0` 分支**，固定按完整包读取：`x,y,seed,u8,cleared(u8===2),mapId(u16),mobCnt(u8)`。8 字节包在读完 `hell/mode` 后已无剩余，`ByteReader`（`web-client/src/protocol/codec.ts:92-116`，越界返回 0）使 `cleared=false, mapId=0, mobCnt=0`。
3. `cb.onDungeonRoom?.({x,y,cleared:false,mapId:0,monsters:[]})` → `main.ts:1325-1327` → `dungeonEngine.ts:684-716` 的 `onDungeonRoom`：`this.roomMap = await this.catalog.loadDungeonRoomMap(0)` → `pvfCatalog.ts:2836-2855` 在 map index 找不到 0 → 返回 `null` → `roomMap=null`。
4. `finally`（`dungeonEngine.ts:837-839`）照常 `sendFinishLoading()`（1:40 已发出），但 `renderDungeonWorld`（`dungeonEngine.ts:3973-3977`）的 `if (!map)` 分支永远绘制加载提示。服务端不会主动重发完整 `0:29`，客户端也没有重试/回退 → 永久卡死。

**是否本轮改造引入**：**否**。`git show HEAD:web-client/src/a12Client.ts` 的 `case 29` 与当前工作树完全一致（均无重访分支）；`git diff` 的 a12Client.ts 改动块未触及 case 29。这是既有缺口（对应用户任务 t8 §5「0:29 重访 8 字节」的已知项，但 Web 端未实现）。

**建议修复**（在 `web-client/src`，非本任务写范围，交集成/开发处理）：
- `a12Client.ts` `case 29`：在读取 `x,y,seed` 后先取 `state/mode = r.u8()`；若 `state === 0` 或剩余字节不足完整头部（`r.remaining() < 4`）→ 触发「重访房间」回调（例如 `onDungeonRoomRevisit?.({x,y})`），不再读取 `mapId/mobCnt`。
- `dungeonEngine` 重访分支：**保留**本地 `roomMap`、`monsters`（已死状态/掉落/破坏物）与 `clearedRooms`，只更新 `roomX/roomY/prevRoomX/prevRoomY`、重生位置（由上次方向/门坐标推算）与相机；不要调用 `loadDungeonRoomMap(0)`；`sendFinishLoading()` 仍按现状发出。
- 增加回归：`0:29` 8 字节包单测 + 浏览器走回已清房间不卡死的 E2E。

**替代/绕行**：受阻塞时按 `Esc` → 点系统菜单「返回城镇」（或顶部 DOM「返回选角」）可恢复；重进副本会新建实例（`04:24:38 进入副本 1`），但再次重访已清房间仍会卡死。因此**不修 D1 则无法完成任何需要回头路的副本通关**（6 房迷宫必然需要）。

### 观察 2（非阻塞）：房间门触发判定要求位置对齐，自动走位需多次微调
- `checkOpenDoorPortal`（`dungeonEngine.ts:3733-3744`）判定：左右门 `|px-g.x|<=46` 且 `|py-g.y|<=46`；上下门 `|px-g.x|<=52` 且 `|py-g.y|<=28`。
- 实测在 `(0,0)` 沿右墙走到画面尽头并穿过拱门均未触发；在 `(0,0)` 先 `ArrowUp 2.5s` 再 `ArrowDown 4s` 才发出 `1:48` 到 `(1,0)`。在 `(1,0)` 需先 `ArrowUp 1.1s` 对齐门高度再 `ArrowLeft 2.6s` 才触发。是否与 PC 的门判定一致未在本任务对比（属 t10 判定项，建议后续核）。
- 建议 E2E 自动化：走到门后先上/下小步调整 y 并轮询 `ws-stats` 的 `1:48` 计数（或监听 `Network.webSocketFrameSent` 帧头），再继续。

### 观察 3（非阻塞）：Lv.2 角色生存压力大
- 4 只 Lv.1 哥布林同时攻击下，`DragnSoul Lv.2`（HP 红球）在 30~60 秒内阵亡两次（`step-43`、`step-46`）；第一次用 `C` 键（或菜单「使用复活币 (C)」）复活，复活币 10→9（服务端 `04:28:50 使用复活币，剩余 9 actor 10001 目标 10001`）。复活后 HP/MP 回满并有 2s 无敌（`dungeonEngine.ts:953-958`）。
- 这使「脚本挂机清完 6 房 + Boss」需要额外降伤/走位策略；本次未能到 Boss 房，翻牌未验证。建议后续 E2E 用高等级角色或先做一次数值校准验证。

### 观察 4（非阻塞）：OPFS 缓存
- `navigator.storage.estimate()` 实测：`usage=57,858,795 B`（约 55.2 MiB，且与 profile 实测大小一致），`quota=10,795,277,035 B`（约 10.05 GiB），**`persisted=false`**（页面未调用 `navigator.storage.persist()`；Chrome 在存储压力下可能回收，长期缓存稳定性有风险）。
- 缓存有效性实测：全新 profile 首开 `OPFS 缓存命中: 0 | 网络分片请求: 95 (33.5 MB)`（`boot-01.json`）；同一 profile 再次启动 Chrome（`step-01`）`OPFS 缓存命中: 106 | 网络分片请求: 0 (0.0 MB)`，系统栏「PVF 引擎就绪：205,111 条目 (OPFS 命中 106 次)」；进入城镇/副本后按需拉取新资源，网络分片逐渐 180→192→356→610→627（41.7 MB），缓存命中保持 106。**PVF/资源按需拉取与 OPFS 持久缓存均验证生效**。

### 观察 5：`player` 账号无角色
- `admin` 账号有 `DragnSoul`；`player` 账号登录后频道/选角界面正常，但 4 个角色槽全空（`step-03`），「游戏开始」灰显。若验收脚本用 `player`，需先在游戏内创建角色（本任务未创建）。

## 5. 验收标准对照

| # | 验收标准 | 判定 | 说明 |
| --- | --- | --- | --- |
| 1 | 真实浏览器加载 `/webplay/` 并记录页面状态与加载错误 | 通过 | §0/§1/§3：Chrome 159 headless 真实加载，WebGL2、DnfCore、canvas 960×480、登录界面可见；`exceptions/consoleErrors/failedRequests/httpErrors` 全 0；状态与截图落盘 |
| 2 | 登录/选角/城镇移动/进入副本/攻击或技能/拾取等主流程至少各给截图或日志证据 | 通过 | 登录 `step-01/02/04/05` + 服务端 `A12 LOGIN 成功 账号=admin`；选角 `step-05`；城镇移动 `step-06/07` 坐标实测；进入副本 `step-11/12` + 服务端 `SELECT_DUNGEON id=1`/`进入副本 1 难度 0 房间数 6`；普攻 `step-13/14`（77/75、4→8 Combo）；技能 `step-16/17/18`（冷却 5.4→4.8、MP 降、冷却提示）；拾取 `step-15`（获得命运硬币、金币 33→36→39）；受击 `step-29`（-19）；阵亡/复活 `step-43/45/46` + 服务端 `使用复活币，剩余 9`；换房 `step-22/23/29` + 服务端 `MOVE_MAP -> 1 0` |
| 3 | 记录控制台/网络错误与可复现步骤 | 通过 | §3 两轮监视器全 0；§6 逐步复现命令；缺陷 D1 有完整根因与修复建议 |
| 4 | 若自动化不可用，如实记录阻塞并给出可行的替代验证 | 通过（条件不适用） | 自动化可用（自建 headless Chrome + CDP）。仍记录两项真实阻塞：D1（重访卡死，修复前无法走完副本）与阵亡（复活币可继续）；绕行路径「Esc→返回城镇」已验证可脱困（`step-40`） |

## 6. 复现步骤（从零到 D1）

前置：服务端 8080 运行中（`target/dnf-cn-server-1.2.13.jar`，`web-client/dist` 为 03:39:48 构建）。不要用用户日常 Chrome；新建独立 profile。

```powershell
# 1) 启动自有 headless Chrome（端口 9333，独立 profile；任务结束用 close-browser.mjs 关闭）
$prof = "F:\Project\IdeaProject\dnf-60-server\analysis\e2e\profile"
& "C:\Program Files\Google\Chrome\Application\chrome.exe" --headless=new --remote-debugging-port=9333 `
  "--user-data-dir=$prof" --no-first-run --no-default-browser-check --disable-extensions `
  --disable-background-networking --disable-sync --mute-audio --window-size=1400,900 `
  --enable-unsafe-swiftshader --use-angle=swiftshader about:blank
# 2) 启动事件监视器（另开终端/后台）
node analysis\e2e\tools\monitor.mjs analysis\e2e\raw\events.jsonl 1800000
# 3) 打开页面并等待登录界面（新 profile 约 6~12s）
node analysis\e2e\tools\drive.mjs nav "http://127.0.0.1:8080/webplay/"
node analysis\e2e\tools\drive.mjs wait "!document.getElementById('login-overlay').classList.contains('hidden') && document.getElementById('loading-overlay').classList.contains('hidden')" 90000
node analysis\e2e\tools\drive.mjs shot analysis\e2e\raw\step-01-login.png
# 4) 用有角色的 admin 账号登录（凭据从 config/.db-secrets.txt 读取，勿写入日志/文档）
#    drive.mjs domtype "#login-user" <ADMIN_USER> ; drive.mjs domtype "#login-pass" <ADMIN_PASSWORD> ; drive.mjs domclick "#btn-login"
#    等待进入频道界面后：
node analysis\e2e\tools\drive.mjs click 313 446        # 频道选择「游戏开始」（逻辑坐标）
#    等待角色名单出现后：
node analysis\e2e\tools\drive.mjs click 300 440        # 选角「游戏开始」
# 5) 城镇：移动与传送
node analysis\e2e\tools\drive.mjs hold ArrowRight 1200  # (474,234)→(624,234)
node analysis\e2e\tools\drive.mjs hold ArrowLeft 600    # →(549,234)
node analysis\e2e\tools\drive.mjs domclick "#btn-debug-teleport"
node analysis\e2e\tools\drive.mjs click 178 173         # 「副本入口区」卡片 → 艾尔文防线·地下城入口
# 6) 走进副本入口 → 地下城选择 → 洛兰
node analysis\e2e\tools\drive.mjs hold ArrowRight 3500  # 向右走到 (612,262)，再走一次 3500 触发入口
node analysis\e2e\tools\drive.mjs hold ArrowRight 3500
node analysis\e2e\tools\drive.mjs press Enter 90        # 进入选中的洛兰
# 7) 战斗：X 普攻、Z 技能、A 技能、等待受击/拾取
node analysis\e2e\tools\drive.mjs press KeyX 80         # 多次（间隔约 240ms）
node analysis\e2e\tools\drive.mjs press KeyZ 90
node analysis\e2e\tools\drive.mjs press KeyA 90
# 8) 清完第 1 房后：上/下对齐 y，向右走开门（本房间需先 ArrowUp 2500 再 ArrowDown 4000 才触发）
node analysis\e2e\tools\drive.mjs hold ArrowUp 2500
node analysis\e2e\tools\drive.mjs hold ArrowDown 4000   # 触发 MOVE_MAP -> 1 0（mapId 4）
# 9) 第 2 房 (1,0) 清怪后，上移对齐高度再向左走 → 重访 (0,0) → D1 卡死
node analysis\e2e\tools\drive.mjs hold ArrowUp 1100
node analysis\e2e\tools\drive.mjs hold ArrowLeft 2600   # 触发 MOVE_MAP -> 0 0 revisit true
#    此时截图：画面永久「正在从 PVF 加载地下城房间与怪物动画…」
node analysis\e2e\tools\drive.mjs shot analysis\e2e\raw\step-38-room00-recheck.png
#    核对：服务端 logs/server.log 出现 MOVE_MAP -> 0 0 ... revisit true；ws-stats 无后续帧
# 10) 脱困：Esc → 点「返回城镇」（逻辑 349,389）→ 服务端 GIVEUP_GAME 回城
node analysis\e2e\tools\drive.mjs press Escape 80
node analysis\e2e\tools\drive.mjs click 349 389
# 11) 收尾（仅关闭自启实例）
node analysis\e2e\tools\close-browser.mjs
```

> 坐标说明：`click <lx> <ly>` 用的是逻辑 960×480 坐标（换算到 canvas CSS 矩形）；`domclick "#btn-login"` 等走 DOM 元素中心真实鼠标事件；`hold/press` 走 `Input.dispatchKeyEvent`（`rawKeyDown`/`keyUp`，带 `code`/`key`/`windowsVirtualKeyCode`）。`drive.mjs state` 可随时读 `topStatus`（城镇含 `地图名 (x,y)`）、按钮可见性与 canvas 矩形。

## 7. 未覆盖 / 受阻项与后续建议

| 项 | 状态 | 说明与建议 |
| --- | --- | --- |
| 副本第 3~6 房、Boss 房 (`0,2`)、通关结算 | 未到达 | D1（重访已清房间卡死）阻断走回头路；Lv.2 角色在 4 只哥布林下反复阵亡。修 D1 后用高等级角色重跑 |
| 翻牌（`0:35` CLEAR_REWARD → summary → `0:72`/`0:73` 4 卡 `0:74` select） | 未验证 | 依赖通关；本轮无翻牌截图。修复 D1 后应作为必测项覆盖 |
| 本任务明确不属范围的协议补齐 UI 流程（组队/公会/拍卖/交易/PVP 等） | 未覆盖 | 按任务约定「若由 t20 完成后转由后续验收覆盖」；本轮 t21/t22 的 UI 尚未接入 main.ts（见任务依赖摘要） |
| ch5（A5）端到端 | 未覆盖 | 本任务限定 A12 主流程；t23 受阻中 |
| 跳跃 / 地下城 `C` 键、`1~6` 消耗品、`I` 物品栏等次要 UI | 未在本轮单独截图 | 主要验收项已覆盖；后续矩阵回归可用同一 `drive.mjs` 扩展 |
| 门判定与 PC 的一致性 | 未对比 | 观察 2 记录触发条件较窄；建议对照 `docs/compare/web-vs-pc.md` 的判定项复核 |

**给集成/最终验收的建议**：
1. 必修 D1（P0），并在修复后重跑本文件 §6 步骤 8–9 验证重访不卡死，再补 Boss/翻牌证据。
2. 如需自动化通关，可增加「按帧头轮询 `1:48`」的门触发辅助与 HP 监控（复活币/回城兜底），或先用高等级角色。
3. 观察 `navigator.storage.persisted()` 为 false：可考虑在首次加载后调用 `navigator.storage.persist()` 提升 OPFS 缓存持久性（低优先级）。
4. 保留 `analysis/e2e/profile` 目录可复现「OPFS 命中 106 / 网络分片 0」；清理该目录则回到首次 95 分片拉取。

## 8. 引用与证据索引（本任务全部落盘于 `analysis/e2e/`）

- `analysis/e2e/raw/step-01-login.png` … `step-46-room2-again.png`（46 张步骤截图，含 2 张小地图放大图）
- `analysis/e2e/raw/boot-01.json` / `boot-01.png`（启动冒烟）
- `analysis/e2e/raw/events.jsonl`（第一轮 30 分钟事件与帧头，101,957 B）、`events.summary.json`
- `analysis/e2e/raw/events-phase2.jsonl` / `events-phase2.summary.json`（第二轮 5 分钟）
- `analysis/e2e/raw/server-log-snippet.txt`（服务端日志全量副本，35,403 B；含全部 `MOVE_MAP`、`SELECT_DUNGEON`、`USE_COIN`、`GIVEUP_GAME` 记录）
- `analysis/e2e/raw/ws-frame-stats.txt`（WS 帧统计）
- `analysis/e2e/raw/chrome-out.log` / `chrome-err.log`（浏览器 stderr：`DevTools listening on ws://127.0.0.1:9333/...`、`TensorFlow Lite XNNPACK`）
- `analysis/e2e/tools/*.mjs`、`*.cjs`、`*.py`（复现脚本）
- 代码依据：`web-client/src/a12Client.ts:1384-1405`、`web-client/src/dungeonEngine.ts:684-716, 837-839, 3733-3744, 3973-3977`、`web-client/src/protocol/codec.ts:92-116`、`web-client/src/pvfCatalog.ts:2836-2855`、`src/main/resources/scripts-ch12/lib/dungeon.js:227-231, 1623-1675`、`docs/compare/web-vs-pc.md`（t10 协议/判定矩阵）、`docs/reverse/protocol-boundary.md`（t8 §5：0:29 重访 8 字节）。
