# 测试基线（t9）：工具链、wasm golden、浏览器验证骨架与验收指标

> 记录时间：2027-01-01（Asia/Shanghai）。执行角色：test-engineer。
> 写入范围：`web-client/tests/**`、`web-client/scripts/**`、`docs/test/baseline.md`。**未修改任何产品源码**（`web-client/src`、`web-client/core`、`src/main/java` 均未改动）。

## 0. 结论（TL;DR）

| 项 | 状态 | 证据 |
| --- | --- | --- |
| `npm ci` | 通过（首次 EBUSY 后重试成功） | `added 15 packages in 6s`，exit 0；**不能与 `npx tsc`/构建并行执行**，见 §9 |
| `npx tsc --noEmit` | 通过 | exit 0，约 2.0–3.1 s |
| `vite build` | 通过 | exit 0，vite 6.4.6，16 modules，约 1.3 s；产物 6 个文件 |
| `npm run test:wasm` | 通过 | 4 golden 文件 / 900 帧 / 0 diff / exit 0，100% bit-exact vs native；约 0.3–0.8 s |
| 原生 `diff_runner.exe` | 通过 | 同样 4 文件 900 帧 0 diff（与 wasm 互为对照） |
| `node:test` 基线夹具 | 通过 | 13 项全过（golden 夹具 8 + wasm 2 + dist 一致性 3），约 1.7 s |
| 服务端 `/webplay/` 可达 | 通过 | 8080 上 java PID 6176 运行中；`/webplay/` 200、wasm 200、清单/Range 均通过 |
| 真实浏览器加载 `/webplay/` | 通过 | headless Chrome 159 + 原生 CDP：约 5.6–10 s 进入登录界面，WebGL2 可用，`DnfCore` 已注册，0 异常 / 0 控制台错误 / 0 失败请求 |
| 一键编排 `node scripts/baseline.mjs` | 通过 | passed=6 failed=0 skipped=1（npm ci 默认跳过），exit 0 |

结论：现有工具链与基线可复现；已提供不依赖任何未确认第三方库的可重复运行测试骨架，并把「构建/类型/wasm golden/夹具/dist 一致/HTTP/浏览器启动」固化为门限。

## 1. 环境快照

- Windows 主机，工作目录 `F:\Project\IdeaProject\dnf-60-server`
- Node `v24.14.0` / npm `11.9.0`（内置 `node:test`、`fetch`、`WebSocket`）
- 依赖（`web-client/package.json` devDependencies，已安装）：`typescript 5.9.3`、`vite 6.4.6`；**未安装** Playwright / Puppeteer，也未引入
- 浏览器：`C:\Program Files\Google\Chrome\Application\chrome.exe`（Chrome 159.0.8154.113）；
  `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`（159.0.4402.78）；另有 `bsk`（browser-skill 0.7.1）已连接一个用户 Chrome 实例
- 服务端：`target/dnf-cn-server-1.2.13.jar`（118,662,149 字节，2026-12-30 22:35 构建）；基线执行时 8080 已有 `java.exe` PID 6176 在运行（`-jar target\dnf-cn-server-1.2.13.jar`，cwd 为项目根），**本任务没有启动/停止/重启该进程**
- 构建产物 `web-client/dist` 被 git 跟踪（6 个文件），`web-client/node_modules` 被 gitignore

## 2. 一键运行与单步命令

在 `web-client/` 目录下：

```powershell
# 总编排（推荐）：tsc + build(临时目录) + wasm golden + node:test + HTTP 冒烟 + 浏览器冒烟
node scripts/baseline.mjs
# 需要重建依赖时（务必先确保没有并行的 tsc/build 在跑）
node scripts/baseline.mjs --with-ci
# 其他开关：--build-in-place（直接 npx vite build，会改写 tracked dist 行尾）
#           --skip-browser、--base http://127.0.0.1:8080、--out <report.json>
```

单步命令：

```powershell
cd web-client
npm ci                                            # 重建依赖（勿与 tsc/build 并行）
npx tsc --noEmit                                  # 类型检查
npm run build                                     # vite build（注意：会改写 tracked dist 的行尾，见 §9）
npm run test:wasm                                 # wasm golden 对拍（4 文件 900 帧）
node --test tests/baseline/golden-fixtures.test.mjs tests/baseline/wasm-golden.test.mjs tests/baseline/dist-consistency.test.mjs
node scripts/http-smoke.mjs                       # HTTP 冒烟（13 项）
node scripts/browser-smoke.mjs --timeout-ms 180000 --screenshot tests/baseline/artifacts/browser-smoke.png --report tests/baseline/artifacts/browser-smoke.json
& core\diff_runner.exe tests\core.json tests\golden   # 原生对拍（对照）
```

> `baseline.mjs` 默认把 `vite build` 输出到系统临时目录（等价于 `npm run build`，仅 `outDir` 不同）并在结束清理，因此**不会改写被 git 跟踪的 `web-client/dist`**；`npm run build` 的行为由 `tests/baseline/dist-consistency.test.mjs` 单独回归。
> 最近一次（2027-01-01 00:4x）整体运行结果见 `web-client/tests/baseline/artifacts/baseline-report.json`：`ok=true`，`passed=6`，`failed=0`，`skipped=1`（仅 npm ci）。

## 3. 基线实测结果

### 3.1 类型检查

- 命令：`npx tsc --noEmit`（cwd `web-client`，`tsconfig.json` 含 `strict: true`，仅 `include: ["src"]`）
- 结果：exit 0，无输出；耗时约 2.0–3.1 s（含 npx 启动开销）

### 3.2 构建

- 命令：`npm run build`（即 `vite build`），vite 6.4.6
- 结果：exit 0；`✓ 16 modules transformed`，耗时约 1.3 s
- 产物（6 个，`dist/`）：`index.html`（约 5.06 kB）、`assets/index-B-xcyYiT.js`（约 390.72 kB）、`assets/index-CoKsg9pB.css`（约 5.04 kB）、`assets/pvfWorker-C3QyqKSe.js`（约 21.75 kB）、`wasm/core.wasm`（5,010,497 字节）、`wasm/wasm_exec.js`（17,567 字节）
- `dist/wasm/core.wasm` 与 `public/wasm/core.wasm` SHA-256 相同：`94fb278673ce666d…`；`wasm_exec.js` 相同：`4703f2fbe910e05f…`
- **与 tracked dist 的关系**：重建产物与入库 `web-client/dist` 在忽略行尾 CR 差异后**逐字节一致**（见 §9「行尾」）。也就是说，当前 `dist` 与源码是同步的，只是 git 因行尾显示为已修改。

### 3.3 wasm golden 对拍（核心确定性门）

- 命令：`npm run test:wasm`（`node tools/wasm_diff_runner.mjs`），exit 0，耗时约 0.3–0.8 s
- 输出：

```text
PASS WASM 01_move_dash_turn.jsonl (240 frames, 0 diff)
PASS WASM 02_jump_air.jsonl (180 frames, 0 diff)
PASS WASM 03_combo_buffer_cancel.jsonl (180 frames, 0 diff)
PASS WASM 04_hit_hitstop_juggle.jsonl (300 frames, 0 diff)
ALL WASM GOLDEN PASSED: 4 files, 900 frames, 100% bit-exact vs native
```

- 对照：原生 `web-client/core/diff_runner.exe web-client/tests/core.json web-client/tests/golden` 同样输出 `ALL GOLDEN PASSED: 4 files, 900 frames, 100% bit-exact`，exit 0。
- 机制：`wasm_diff_runner.mjs` 用 Go 官方 `wasm_exec.js` 加载 `public/wasm/core.wasm`，调用 `DnfCore.init(core.json)` 后用 `DnfCore.replayGolden(jsonl文本)` 逐帧 `world.Step(input)` 并把返回快照 JSON 与 golden 中 `snapshot` 的 JSON 字符串**逐字节比较**；每文件重置 world。详见 `web-client/core/cmd/wasm/main.go` 与 `core/cmd/diff_runner/main.go`。

### 3.4 `node:test` 基线夹具

运行：`node --test tests/baseline/<三个文件>`，exit 0，13 项全过（约 1.7 s）：

- `golden-fixtures.test.mjs`（8 项）：夹具文件清单/帧数/帧号连续性（4 文件 900 帧）；每行 JSON 合法且 `snapshot.player/goblin` 字段完整、数值有限；`core.json` schema=2 / tickHz=60 / tickMs=1000/60 / 剑士与哥布林参数；4 个用例的实测观测量（见 §4）；指标函数确定性。
- `wasm-golden.test.mjs`（2 项）：子进程执行 `tools/wasm_diff_runner.mjs` 并断言 4 条 PASS 行与 `ALL WASM GOLDEN PASSED: 4 files, 900 frames`；另一项一次性加载 wasm 校验 `DnfCore` 导出接口 `init/reset/step/snapshot/replayGolden/aesEncrypt/aesDecrypt/zlibDecompress/obfuscate/deobfuscate/checksum` 且 `init` 返回 `{ok:true, tickHz:60}`、`snapshot()` 非空。
  - 为什么用子进程：Go wasm 入口以 `select{}` 常驻，`wasm_diff_runner.mjs` 末尾 `process.exit(0)`；若在测试进程内直接加载，测试运行器不会退出。
- `dist-consistency.test.mjs`（3 项）：`dist/wasm/*` 与 `public/wasm/*` 字节一致；`dist/index.html` 引用的入口 js/css 存在且含 `#game-canvas`、`#login-overlay`；用 `vite build --outDir <临时目录>` 重建后，与 tracked `dist` 文件清单一致、内容在去掉 `\r` 后逐字节一致。
  - 行尾归一采用「去掉所有 `\r`」：实测 vite 在处理 CRLF 源模板时会在 `index.html` 的 `</div>` 后产生 `\r\r\n`（见 §9），仅按 `\r\n → \n` 归一仍会误报。

### 3.5 HTTP 冒烟（`scripts/http-smoke.mjs`）

只读探测，不登录、不改服务端状态；exit 0，13/13 通过（约 0.3 s）：

| 检查 | 实测 |
| --- | --- |
| `GET /webplay/` | 200，`text/html`，5058 字节 |
| `GET /webplay/assets/index-B-xcyYiT.js` | 200，390755 字节 |
| `GET /webplay/assets/index-CoKsg9pB.css` | 200，5041 字节 |
| `index.html` 特征标记 | `id="game-canvas"`、`id="loading-overlay"`、`id="login-overlay"` 均存在 |
| `GET /webplay/wasm/core.wasm` | 200，5,010,497 字节，SHA-256 与 `public/wasm/core.wasm` 一致 |
| `GET /webplay/wasm/wasm_exec.js` | 200，17,567 字节，与 `public` 一致 |
| `GET /api/portal/status` | 200 JSON（646 字节）：`manifestVersion=c09ef03c5178c861`，`totalFiles=1787`，`serverName=DNF 60 怀旧服`，channels 4 个（id 11/12/21/31） |
| `GET /api/launcher/config` | 200 JSON（153 字节）：`host=127.0.0.1`、`bridgePort=7001`、`manifestVersion=c09ef03c5178c861` |
| `GET /api/patch/info` | 200 JSON（1560 字节），`launcherAvailable/installerAvailable=true` |
| `GET /api/update/manifest` | 200 JSON，`version=c09ef03c5178c861`，files=1787，含 `Script.pvf` size=158,170,460 |
| `GET /api/update/file?path=Script.pvf` + `Range: bytes=0-127` | 206，128 字节，`Content-Range: bytes 0-127/158170460`，`Accept-Ranges: bytes` |
| `GET /api/update/file?path=audio.xml` + `Range: bytes=0-255` | 206，256 字节 |
| `GET /webplay`（无斜杠） | 302 → `/webplay/` |

### 3.6 浏览器冒烟（`scripts/browser-smoke.mjs`）

- 方案：**headless Chrome + 原生 CDP**（Node 内置 WebSocket，零第三方依赖）。独立临时 profile（`--user-data-dir`，结束删除），`--remote-debugging-port=0` 由 `DevToolsActivePort` 取端口；`--headless=new`、`--enable-unsafe-swiftshader`、`--use-angle=swiftshader`（无 GPU 时提供 WebGL2）。
- 只读验证流程：`Page.navigate` → 轮询 `#loading-overlay.hidden` 与 `#login-overlay` 可见性 → 收集 `Runtime.exceptionThrown` / `Runtime.consoleAPICalled(error)` / `Log.entryAdded(error)` / `Network.loadingFailed` / `HTTP>=400` → 截图。
- 实测（最近一次）：约 8 s 整体（首次手工运行 9.97 s；页面进入登录态 `booted=true`，`elapsedMs≈5.6 s` 起）
  - `state`：`url=http://127.0.0.1:8080/webplay/`，`title=地下城与勇士 · 2011 国服 A12 网页端`，`readyState=complete`，`loadingHidden=true`，`loginVisible=true`，`hasDnfCore=true`，`canvas 960×480`，`webgl2=true`
  - 错误计数：`exceptions=0`、`consoleErrors=0`、`failedRequests=0`、`httpErrors=0`；主线程 `requests=8`（Worker 内的 PVF Range 请求不计入 page target 的 Network 事件；页面自身状态文本显示「网络分片请求：95 (33.5 MB)」「PVF 引擎就绪：205,111 条目 (OPFS 命中 0 次)」）
  - 截图：`web-client/tests/baseline/artifacts/browser-smoke.png`（1264×625，285,875 字节；画面为登录框 + 城镇背景 + 聊天栏「PVF 引擎就绪：205,111 条目」）
  - 报告：`web-client/tests/baseline/artifacts/browser-smoke.json`
- 说明：截图显示的是**页面已完成初始化并停在登录界面**，未登录、未选角、未进入游戏；这些属于 t18 的端到端范畴（见 §8）。

## 4. golden 指标口径与基线值

口径由 `scripts/lib/golden-metrics.mjs` 的 `computeGoldenMetrics(frames)` 定义，均为对 golden 快照的纯函数统计（与 native/wasm 重放结果无关）：

- `maxVx`：`player.vx` 最大值（px/s 定点实数，向下取整前）
- `peakZ`：`player.zf` 最大值；`airTicks`：`player.zf > 0` 的**累计**帧数（不是连续滞空段）
- `maxGZ`：`goblin.zf` 最大值；`maxGoblinHitstun`：`goblin.hitstun` 最大值
- `hitstopFrames` / `hitstunFrames`：`player.hitstop > 0` / `player.hitstun > 0` 的帧号（1 起，与 `snapshot.frame` 一致）
- `hpDropFrames` / `hpDrops`：`goblin.hp` 相对前一帧下降的帧号与下降后 hp
- `stateSwitches`：`player.state` 或 `player.anim` 发生变化的帧，附该帧 `input` 掩码
- `stateSwitches` 的输入掩码集合：`inputMasks`（按位掩码，如 1=右、2=左、32=攻击键，以 golden 实际值为准）
- `comboMax`：`player.combo` 最大值；`finalPlayerXf`/`finalGoblinXf`/`finalGoblinHp`：末帧值

实测基线（2027-01-01，与 `tests/baseline/artifacts` 同源）：

| 用例 | 帧数 | 状态序列 | 关键指标 | 末帧 |
| --- | ---: | --- | --- | --- |
| `01_move_dash_turn` | 240 | idle→walk→dash | `maxVx=286`（dash）、`peakZ=0`、`hitstopFrames=[]`、`inputMasks=[0,1,2]` | `player.x=542.167`，goblin x=520 hp=1200 |
| `02_jump_air` | 180 | idle→jump→walk | `maxVx=143`（地面/空中）、`peakZ=58.083`、`airTicks=66`、`inputMasks=[0,1,2,17,18]` | `player.x=280`，goblin x=520 hp=1200 |
| `03_combo_buffer_cancel` | 180 | idle→attack1→attack2→attack3→idle | 切换帧 `[10,32,60,92]`（输入 32 于 10/32/60 帧）、`maxVx=42`、`peakZ=0`、`inputMasks=[0,32]` | `player.x=296.499`，goblin hp=1200 |
| `04_hit_hitstop_juggle` | 300 | idle→walk→dash→attack1/2/3 | 命中帧 `[53,79,109]`（hp 1109→989→802）、`hitstopFrames=[53,54,55,56,79,80,81,82,109,110,111,112,113,114,115]`（15 帧）、`maxGoblinHitstun=27`、`comboMax=3`、`maxGZ=70.95`、`maxVx=286` | `player.x=463.332`，goblin x=597.277 hp=802 |

`tests/core.json` 基线：`schema=2`、`source="DNF 2011 CN A12 Script.pvf"`、`tickHz=60`、`tickMs=16.666666666666668`；`swordman.physics` = `{width:40, depth:10, hpMax:180, mpMax:140, moveSpeed:850, attackSpeed:850, castSpeed:700, hitRecovery:600, jumpPower:430, weight:68000, jumpSpeed:95}`；`swordman.attacks.attack1/2/3` 的 `hitStop` 均为 60、`attack3.reaction="down"`、`liftUp=300`；`goblin`：`hpMax=1200, width=36, depth=12, weight=55000, hitRecovery=250`；另有 `gunner`（`moveSpeed=820`）、`npcs.linus`。全量比对本任务不重述（core.json 由解析工具产出）。

## 5. 验收指标（本轮改造与后续任务的门限）

| 编号 | 指标 | 基线值 | 通过门限 |
| --- | --- | --- | --- |
| M1 | `npx tsc --noEmit` | exit 0 | exit 0 |
| M2 | `npm run build` | exit 0，6 个产物文件 | exit 0；产物清单与 §3.2 一致或经审查确认的变更 |
| M3 | wasm golden 对拍 | 4 文件 900 帧 0 diff | 4 文件 900 帧 0 diff（任一帧不同即失败；新增用例需同步扩充文件清单与脚本计数断言） |
| M4 | 原生 diff_runner | 4 文件 900 帧 0 diff | 同上（与 wasm 互为对照） |
| M5 | golden 观测量 | 见 §4 | 除非有实证依据的校准并更新夹具，否则上述值（`maxVx`、`peakZ`、`hitstopFrames`、`hpDrops`、`comboMax`、`maxGZ`、切换帧等）不得漂移 |
| M6 | `node:test` 基线夹具 | 13/13 | 全过（后续新增测试另计） |
| M7 | `dist` 与源码一致 | 行尾归一后逐文件一致 | 必须一致；`public/wasm/*` 与 `dist/wasm/*` 字节一致 |
| M8 | HTTP 冒烟 | 13/13 | 13/13（服务在跑时）；`/webplay/`、入口 js/css、wasm、`manifest`、`Range 206` 为硬门限 |
| M9 | 浏览器启动冒烟 | booted、0 异常、0 控制台错误、0 失败请求、WebGL2 可用 | 满足；`elapsedMs` 以 180 s 超时为准（实测 5.6–10 s，仅作观测不作硬门限） |
| M10 | 回归范围 | — | 所有改造线（t12/t13/t21/t22/t24）合入后 M1–M9 仍全过；t17 验收矩阵的差异项映射到自动化测试 |

判定规则：M1–M4、M7 任一失败即为阻断；M6 中 `dist-consistency` 失败说明 `dist` 未随源码重建（集成阶段必须 `npm run build` 并提交 `dist`）；M8/M9 在服务未启动或缺少浏览器时允许记为 `skipped` 并写明原因，但不得伪造通过。

## 6. 新增脚本与夹具清单

全部为本次新增（未引入新依赖；`package.json` 未改动）：

| 文件 | 职责 |
| --- | --- |
| `web-client/scripts/baseline.mjs` | 总编排：`npm ci`（默认跳过，`--with-ci` 开启）→ `tsc --noEmit` → `vite build`（默认输出到临时目录，不污染 tracked `dist`；`--build-in-place` 才原地构建）→ wasm golden → `node --test` 三份夹具 → HTTP 冒烟（服务不可达则 skipped）→ 浏览器冒烟（服务不可达/`--skip-browser` 则 skipped）。结果写 `tests/baseline/artifacts/baseline-report.json`，任一 failed 则 exit 1 |
| `web-client/scripts/http-smoke.mjs` | 只读 HTTP 冒烟（13 项，见 §3.5）；`--base`、`--json`、`--timeout-ms`。从 `dist/index.html` 实际引用解析入口 js/css（不写死哈希文件名） |
| `web-client/scripts/browser-smoke.mjs` | 真实 headless Chrome/Edge + CDP 启动冒烟（见 §3.6）；`--url`、`--timeout-ms`（默认 180000）、`--screenshot`、`--report`、`--chrome`/`CHROME_PATH`、`--allow-missing-browser`（无浏览器时 exit 0 记 SKIP，否则 exit 3） |
| `web-client/scripts/lib/cdp.mjs` | 最小 CDP 客户端（Node 内置 WebSocket；`send`/`on`/`close`，超时与 pending 管理） |
| `web-client/scripts/lib/process-run.mjs` | 子进程执行封装（超时、退出码、耗时、输出截断、摘要行） |
| `web-client/scripts/lib/golden-metrics.mjs` | golden 解析与观测量纯函数（§4 口径），供 `node:test` 与脚本复用 |
| `web-client/tests/baseline/golden-fixtures.test.mjs` | 夹具断言 8 项 |
| `web-client/tests/baseline/wasm-golden.test.mjs` | wasm 对拍包装 + `DnfCore` 接口探测 2 项 |
| `web-client/tests/baseline/dist-consistency.test.mjs` | `dist` 与 `public`/源码一致性 3 项 |
| `web-client/tests/baseline/artifacts/baseline-report.json` | 最近一次总编排报告 |
| `web-client/tests/baseline/artifacts/browser-smoke.json`、`.png` | 最近一次浏览器冒烟报告与截图 |

说明：`node --test tests/baseline`（目录参数）在 Node 24 下会报 `Cannot find module`——Node 24 把位置参数当模块路径；脚本与夹具说明中均**显式列出文件**。后续 `web-engineer-2`（t13）在 `web-client/tests/**` 新增测试时，注意与本目录不冲突：`scripts/baseline.mjs` 目前只收集 `tests/baseline/*.test.mjs`，t17 如需纳入更多目录可在其验收脚本中单独运行（或届时调整收集规则，但该文件属本任务写范围，改动前知会）。

## 7. 服务端启动与 `/webplay/` 加载可行性

- 基线执行时 8080 已有服务在运行（PID 6176，JDK 27：`D:\application\java\jdk-27.0.1.1+4\bin\java.exe --enable-native-access=ALL-UNNAMED -jar target\dnf-cn-server-1.2.13.jar`，cwd 项目根）。启动日志（`logs/server.log`）：`服务端启动完成` 于 2027-01-01 00:19:05.436（`Started DnfServerApplication in 40.782 seconds (process running for 46.917)`），脚本引擎 4 频道运行、`PVF 自检：鬼剑士移动速度 850`、`账号总数 2`。
- **本任务未重启服务**；只做了只读探测。需要自行启动时（AGENTS.md §3）：

```powershell
# 项目根目录；需先确认 8080/7000-7004/7207 等端口空闲、目标 jar 为最新
$env:JAVA_HOME = "D:\application\java\jdk-27.0.1.1+4"
& "D:\application\java\jdk-27.0.1.1+4\bin\java.exe" --enable-native-access=ALL-UNNAMED -jar target\dnf-cn-server-1.2.13.jar
```

  启动耗时约 40–50 s；`WebConfig` 把 `/webplay/**` 映射到 `web-client/dist`（存在时），因此改了 `src` 后必须 `npm run build` 才能被 `/webplay/` 提供。
- 可行性的完整证据：HTTP 冒烟 13/13 + 浏览器冒烟成功（§3.5、§3.6）；`/webplay/` 加载出真实页面（5058 字节）、wasm 被下载并注册 `DnfCore`、PVF 初始化到 205,111 条目、WebGL2 画布渲染出首屏登录界面与背景。
- 首次运行（新 Chrome profile）OPFS 为空：会从 `api/update/file` 以 Range 拉取 PVF 目录树等分片（本次约 95 请求 / 33.5 MB / 数秒）；`/webplay/` 加载依赖 `/api/update/manifest` 与 `Range`，两者已分别验证。若 `api/update/manifest` 在服务不可达时会回退 OPFS 缓存，但 Range 分片无缓存则失败，故 E2E 前须确保服务可达。

## 8. 真实浏览器 E2E 可行性评估

| 方案 | 现状 | 优点 | 限制/风险 | 结论 |
| --- | --- | --- | --- | --- |
| **A. headless Chrome + 原生 CDP（本任务新增 `scripts/browser-smoke.mjs`）** | ✅ 已实测通过（Chrome 159，约 6–10 s 进入登录界面，WebGL2 可用，0 错误） | 零第三方依赖、可无人值守、独立临时 profile 不碰用户浏览器与登录态、可截图/收集控制台/网络 | 只做只读启动冒烟；要做登录/选角/城镇/副本需扩展输入（CDP `Input.dispatchKeyEvent`/`Mouse`）与账号凭据（从 gitignored 的 `config/.db-secrets.txt` 读取，不写死）；headless 无 GPU，WebGL2 依赖 SwiftShader（`--enable-unsafe-swiftshader --use-angle=swiftshader`），渲染性能与真机有差；Go wasm 5MB + PVF 首次拉取 33.5 MB 需等待 | **推荐作为回归冒烟与 E2E 执行内核**；t18/t31 可在其基础上扩展交互 |
| B. `bsk` browser-skill（0.7.1） | 已安装；`bsk browsers` 显示 1 个已连接 Chrome 实例（label `DragonSoul_CN`，当前 0 sessions）；`bsk doctor` 全绿 | 面向 Agent 的语义快照、点击/按键/截图/控制台/网络 API 成熟，可直接复用用户已登录的浏览器 | 连接的是用户日常浏览器实例（必须遵守 browser-skill 安全规则：不要碰用户标签、危险操作需确认；且不保证无人值守时实例在线）；自动化环境依赖扩展与 daemon | **适合 t18 人工协作式 E2E / 探索性验证**；不宜作为 CI 唯一门限 |
| C. Playwright / Puppeteer | ❌ 未安装（`node_modules` 无 `playwright`/`puppeteer`，`package.json` 无） | 跨浏览器、自动等待、trace 等完整 E2E 能力 | 需引入未确认第三方依赖 + 浏览器下载（可能数百 MB）；本机网络/代理不确定；团队约定不引入未确认依赖 | 不采用；若后续明确批准再加 |
| D. 纯 HTTP/静态探测（`http-smoke.mjs`） | ✅ 13/13 | 快、稳、无浏览器依赖 | 无法证明 JS 执行、wasm 注册、WebGL2 与页面状态 | 作为 M8 门限与 A 的前置 |

E2E 落地建议（供 t18/t31）：

1. 先用 `baseline.mjs` 拿到 M1–M9 全绿；服务端可达后跑 `browser-smoke.mjs` 确认页面进入 `loginVisible`、`hasDnfCore`、`webgl2`。
2. 扩展交互时继续只连**自己启动的 headless 实例**：登录凭据从 `config/.db-secrets.txt` 读取（不写入代码/日志/报告），通过 CDP `Input.insertText`/`dispatchKeyEvent` 驱动；关键状态用页面 DOM 与 canvas 截图断言，避免依赖内部变量。
3. 注意登录/选角/进副本涉及服务端状态（数据库 `characters`、频道 12 端口 7207 由 VDI 占用需保持 7207），E2E 账号与角色使用现成测试号或自建号；不要修改他人正在用的角色状态（t18 任务说明为准）。
4. 已知本机约束：8080 当前为他人（t20/队长或历史启动）进程，**不要 kill/重启**除非任务授权；`logs/server.log` 可只读观测。`/webplay` 以 `web-client/dist` 为源，E2E 前要确保 `dist` 已按最新源码重建（M7）。
5. 若需 ch5（A5）端到端，资源与环境由 ch5-engineer/ch5-verifier 负责（t23/t25/t31）；本基线只覆盖 A12 的 `/webplay/` 启动。

## 9. 已知坑与注意事项（实测）

1. **`npm ci` 不能与 `tsc`/`vite build` 并行**：首次在后台跑 `npm ci` 的同时并行跑 `npx tsc --noEmit`，`npm ci` 删 `node_modules` 时 `typescript.js` 正被读取，报 `EBUSY ... unlink ...node_modules\typescript\lib\typescript.js`（exit -4082），`node_modules` 一度只剩残缺的 rollup/typescript/vite 目录。重试 `npm ci` 后 `added 15 packages in 6s`、exit 0 恢复。**结论：先确保没有并行 tsc/build 再执行 `npm ci`**；`baseline.mjs` 因此默认跳过 npm ci。
2. **`npm run build` 会改写 tracked `dist` 的行尾**（Windows，`core.autocrlf=true`）：build 后 `git status` 显示 4 个 `web-client/dist` 文件被修改，实际只是 LF/CRLF 差异（`index.html` 另有 vite 处理 CRLF 源模板产生的 `\r\r\n`）；去掉所有 `\r` 后与入库内容逐字节一致。本任务已用 `git checkout HEAD -- web-client/dist` 恢复 tracked `dist`（git status 中 `dist` 干净）。`baseline.mjs` 默认输出到临时目录避免该副作用；若有人手工 `npm run build` 后看到 `dist` 改动，请勿当成源码改动提交，或按 t20 约定重建并提交。
3. **`node --test <目录>` 在 Node 24 下失败**：会把目录当模块路径（`Cannot find module ...`）。必须显式列出 `*.test.mjs` 文件（`baseline.mjs` 已如此）。
4. **Go wasm 入口常驻**：`core/cmd/wasm/main.go` 以 `select {}` 保持运行时，`wasm_diff_runner.mjs` 自行 `process.exit(0)`；在 `node:test` 内直接加载需子进程/显式退出。
5. **headless WebGL2**：Chrome 159 需要 `--enable-unsafe-swiftshader`（否则无 GPU 时 WebGL2 可能不可用）；脚本已带。Edge 同 Chromium 也可用（`--chrome <msedge.exe>`）。
6. **代理环境变量**：本机如设 `HTTP(S)_PROXY`，访问 `127.0.0.1` 时可能被代理劫持导致本地探测失败；运行基线脚本时可用 `NO_PROXY=127.0.0.1,localhost`（本次实测前已移除代理变量）。脚本不修改任何全局配置。
7. **浏览器冒烟的 Network 计数只覆盖主线程**：PVF 的 Range 请求发生在 `pvfWorker`（Web Worker），不在 page target 的 Network 事件里；判断 PVF 是否真正就绪应看页面状态文本（`PVF 引擎就绪：205,111 条目`）或截图，不能只看 `requests` 数。
8. **近期工作区其他人的改动**：`web-client/tools/__pycache__/*.pyc`、`client-patch-ch12/manifest.json`、`analysis/**`、`docs/compare|design|reverse/**` 等均为其他成员或此前操作产生，不属于本任务；本任务只新增/修改 `web-client/scripts/**`、`web-client/tests/baseline/**`、`docs/test/baseline.md`。
9. **写范围**：t13（web-engineer-2）在 `web-client/tests/**` 新增测试属其写范围；t17 验收测试在 `web-client/tests/acceptance/**` 与 `web-client/scripts/acceptance/**`；本任务不占用这些子目录，避免冲突。

## 10. 对下游任务的接口

- **t17（验收测试矩阵）**：直接复用 `scripts/lib/golden-metrics.mjs` 口径与 `tests/baseline/*.test.mjs` 的写法；新增 P0/P1 差异项测试放 `web-client/tests/acceptance/`；运行 `node --test` 显式列文件或用 `node --test tests/acceptance/*.test.mjs`；门限引用 §5 的 M1–M10。
- **t18（浏览器 E2E）**：以 `scripts/browser-smoke.mjs` 为起点扩展；或按 §8 方案 B 用 bsk 做交互式验证；报告应引用截图与控制台/网络证据。
- **t20（集成）**：合入改动后必须依次 `npm ci`（不要与其他构建并行）→ `npx tsc --noEmit` → `npm run build`（并提交更新后的 `dist`）→ `npm run test:wasm` → `node --test tests/baseline/<文件>` → `node scripts/baseline.mjs`（确认 M7 通过即 `dist` 与源码一致）；服务启动后跑 `http-smoke.mjs` 与 `browser-smoke.mjs`。
- **t31（ch5 端到端）**：浏览器冒烟脚本可通过 `--url` 指向 ch5 模式下的 `/webplay/`，但 A5 资源与切换由 t23/t25 提供；本基线的 golden 仅覆盖 A12 内核，不替代 ch5 验证。

---

附：最近一次基线报告快照（`web-client/tests/baseline/artifacts/baseline-report.json`，2027-01-01 00:4x Asia/Shanghai）——`ok=true`，步骤：`npm ci` skipped；`npx tsc --noEmit` passed（约 2.0 s）；`vite build` passed（约 1.3 s）；`wasm golden 对拍` passed（约 0.3 s）；`node:test 基线夹具` passed（13 项，约 1.8 s）；`HTTP 冒烟 (/webplay/)` passed（13/13，约 0.3 s）；`浏览器冒烟 (headless Chrome)` passed（约 8 s，`booted=true elapsedMs=5570 webgl2=true hasDnfCore=true`，`exceptions=0 consoleErrors=0 failedRequests=0 httpErrors=0`）。
