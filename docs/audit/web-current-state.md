# Web 客户端现状审计：逻辑、数据流、硬编码与已验证缺口

- 任务：`t7`（web-client 现状审计）／执行者 `web-auditor`
- 审计日期：2027-01-01（Asia/Shanghai）
- 写范围：仅本文件 `docs/audit/web-current-state.md`；**未修改** `web-client/src`、`web-client/core`、`src/main/java` 等任何产品源码
- 审计方法：静态源码通读 + 服务端 `scripts-ch12/` 脚本对照 + 既有 IDA 产物（`analysis/ida/`、`web-client/docs/00_audit_report.md`、`04_diff_report.md`）核对；**未启动浏览器、未运行 golden/wasm 对拍、未实机抓帧**（本文所有「已验证」仅指**静态可复核的代码事实**；所有「期望线索」区分 `[IDA 实证]` / `[服务端脚本事实]` / `[待验证]`）
- 坐标约定：文中路径除特别注明外统一以仓库根为基准；「Web」指 `/webplay/` 当前实现（`web-client/src/*.ts` + `core.wasm`），「PC」指 2011 国服 A12 `DNF.exe` 客户端

---

## 0. 结论摘要（先看这 15 条）

| # | 结论 | 证据 | 严重度 |
|---|---|---|---|
| 1 | **浏览器运行时根本不使用 Go/WASM 的 `core/sim` 逻辑内核**；`core.wasm` 只被当作 AES/zlib/CRC 加密库调用。真正跑在浏览器里的战斗/物理是 `dungeonEngine.ts` 的纯 TypeScript 实现，与 `core/sim/sim.go` 是**两套互不相通、数值不同的实现**。`04_diff_report.md` 的「100% 逐帧零误差」只是 native Go ↔ wasm Go 自对比，**与浏览器实际行为无关**，不能作为与 PC 一致性的证据。 | `main.ts:199-218,398-399`；`a12Client.ts:457,517-520,617-623,896-899`；`types.ts:92-104`（`init/step/replayGolden` 无任何调用方） | P0（结论性） |
| 2 | 命中判定全程 **2D 点/矩形**，无 Z 轴、无怪物受击框、无 `.ani` 帧级 `attack/damage box`（解析了但从未使用）。 | `dungeonEngine.ts:3184-3208,3200,3071,3152-3159,3351-3357`；`pvfFormat.ts:186-206,272-288`（仅解析处） | P0 |
| 3 | 伤害与随机全部客户端硬编码：暴击率 28%、暴击 ×1.5、方差 ±8%、背击 ×1.08、基础攻/技能倍率自造公式；`Math.random()` 不可复现；`sim.go` 用的是另一套 LCG（伤害无暴击、+0..14 随机）。 | `dungeonEngine.ts:3223-3225,1308,1519-1520,3357`；`main.ts:3153-3154`；`sim.go:90-99,464-478` | P0 |
| 4 | 速度缩放、跳跃初速/重力、斜向速度与 PC（IDA 实证）不一致；城镇与副本两套常量还不一样；空中可用地面/冲刺全速；无斜向减速；无前冲跳。 | `dungeonEngine.ts:1189-1191,1180-1200,1100-1117`；`main.ts:1994-1996`；`sim.go:60-88`；`KEY_FUNCTIONS.md §3` | P0 |
| 5 | hitstop 固定 2 tick 且只在 `applyHitboxDamage` 路径设置；投射物/抓取命中不设 hitstop；`stepProjectiles` 在 hitstop 判定**之前**推进，冷却/无敌/VFX/掉落也在冻结前推进 → 冻结范围与 PC/sim 不同。 | `dungeonEngine.ts:3206,1051-1056,987-990,964-1048,2364,2407,2467,3084,3122`；`sim.go:463-474` | P0 |
| 6 | 怪物 AI/血量是自造：HP 公式 `95+lv²×7.5+lv×38` 乘系数、伤害 `12+lv×4.5`、硬直 `520-recov×0.22`、冷却随机抖动、无 `.mob` AI/攻击框/技能、无视野。 | `dungeonEngine.ts:751-756,3350-3396,3305-3306,3373`；`pvfCatalog.ts:2746-2843` | P0 |
| 7 | `.skl` 的 `[static data]/[level info]` 被解析但**从不被战斗读取**；`.atk` 的 `push aside/lift up/reaction` 解析了但**无调用方**；技能分支按固定 `skillId` + 中文技能名匹配，非枪手职业技能走统一占位（`attack2`+`fireexplosion.ani`）。 | `pvfCatalog.ts:2856-2991`；`dungeonEngine.ts:1501,1494-2127,2092-2126` | P0 |
| 8 | 客户端**从未对可破坏物发 `1:42 isObject=true`**（`sendDieMonster` 只有 `false` 一处调用），破坏全在本地；服务端 `combat.js` 明确要求可破坏物记录到房间（换房不复活）。 | `dungeonEngine.ts:3162-3182,3297`；`a12Client.ts:808-821`；`combat.js` 注释/实现 | P0 |
| 9 | 结算链路三方契约不一致（**t3 已实证，见 `docs/reverse/monster-dungeon-ai.md` §8.5**）：A12 真客户端 `1:49` 的 `body[0]` 是 0..100 实时评分（`settlement.js:151-181` 服务端按 `lastA12Score = raw[0]` 采信）；Web `sendPlayResult` 发 28 字节旧 C# 布局且首字节恒为 0 → `lastA12Score=0 → buildA12PlayResult(0,…) → rankCode=30(F)`，通关评级/经验/难度解锁全错。且 `0:34 PLAY_RESULT` 通知 Web 完全没处理。 | `a12Client.ts:849-863`；`settlement.js:159-181,240-242`；`dungeonEngine.ts:865-880,929-941`；t3 §8.5 | P0 |
| 10 | 协议覆盖（与 t8 `docs/reverse/protocol-boundary.md` §1/§3 一致）：服务端 `scripts-ch12/channel` 实现 **157** 个 C2S 脚本，Web 只发送 **45** 个 id，**112 个未发送**；t8 分组：公会 16、组队 11、决斗 11、副职业 10、物品 10、拍卖 8、社交 8、个人商店 6、系统 6、副本 5、时装 4、商业 4、强化 3、设置 3、邮件 2、GM/角色/账号/技能/NPC 各 1；优先级 P0=47、P1=48、P2/边界=17。S2C 只处理约 30 个通知（缺 0:34、0:26、0:11、0:4、0:7/0:8 等）。 | 本文 §4 全表；`a12Client.ts:614-904,906-1664`；t8 §3 | P1 |
| 11 | **版本/数据驱动层不存在**：A12 密钥、PVF 结构解析、职业目录/技能分支/物理与伤害公式全是硬编码；无版本配置表；换 ch5（A5）需要在 TS 里改多处；OPFS 目录名固定 `dnf-a12-pvf-opfs-v1`。**t6 已完成版本 profile 契约 `docs/design/versioned-pvf-schema.md`（schema `dnf/version-profile/1`）**：A12 baseline 可用；A5 draft 的 `engine/pvf/audioIndex/cmdKey` 均为 `null`，禁止继承 A12 常量、无匹配走 `pvf-only` 降级并告警；但 Web 当前未实现该契约；公开 API 不返回激活 `clientVersion` code，短期只能按指纹匹配。 | `a12Client.ts:7`；`pvfWorker.ts:79,96,296-298`；`pvfCatalog.ts:369-475,1533-1547,1865-1902`；`dungeonEngine.ts:55-226`；t6 §3/§13/§14 | P1 |
| 12 | 自动化测试只覆盖 Go `sim`（4 个 golden、900 帧），无 TypeScript 单测、无浏览器 E2E；`golden.exe` 默认路径 `public/assets/packs/core.json` 在当前 `public/` 下**不存在**；`04_diff_report.md` 的 wasm 大小（4,472,067）与产物（5,010,497）已不符。 | `package.json`；`core/cmd/golden/main.go:30-31`；`tests/core.json`；`public/wasm/core.wasm` 实际字节数 | P1 |
| 13 | **重访 0:29 每进房 8 字节**（`dungeon.js:228-231`，`mode=0`，客户端应保留已死怪物/已破坏建筑）：Web `a12Client.ts:1497-1517` 固定按首访 `x,y,seed,hell,state,mapId,mobCnt,N×14` 解析，且 `dungeonEngine.ts:657-670 onDungeonRoom` 每次清空 `monsters/drops/breakables` → 重访时按错误长度读包并丢本地状态（**t3 §8.11/§6.3 实证**）。首访包还包含 `N×(u8 binding,u16 uid,u32 itemId,u32 addInfo,u16 dur,u8 upg,u16 upgVal)` 的对象掉落条目与 `u8 hellEnabled`，Web 未解析。 | `a12Client.ts:1497-1517`；`dungeonEngine.ts:657-670`；`dungeon.js:227-256`；t3 §8.11/§8.12 | P0 |
| 14 | **0:29 的 `kindOrRole` 只有 0..3（3=Boss）**，APC 为 kind 5..8；Web 用 `isBoss = sp.role >= 4 \|\| …`（`dungeonEngine.ts:727`）→ role=3 的 Boss 被当精英、APC 被当 Boss；`isChamp = role >= 1` 也不准（服务端 role 1=champion、2=super champion、3=Boss）。**t3 §8.7 实证**。 | `a12Client.ts:1513`；`dungeonEngine.ts:727-728`；`dungeon.js:242`；t3 §8.7/§6.4 | P0 |
| 15 | 怪物行为数据完全未接：`.mob [ai pattern]`→4 个 `.ai`（Event/DestinationSelect/Action/MoveMethod）+ `CNRDAIThink [think]` 条件树在 PC 客户端运行（**t3 §4/§8.1 实证**）；Web 不读 `.ai`、`sight` 未用、无寻路/动作/冷却表；怪物生成坐标应**按 `spawnIndex` 索引 `.map [monster]` 行**（0:29 不含像素坐标，t3 §8.10）；`.map [greed]` 是 capableGateMask；`.dgn [boss map] -1 -1` 表示无 Boss 房（t3 §3.4/§6.4）。 | `pvfCatalog.ts:2746-2843,2563-2723`；`dungeonEngine.ts:717-790,3311-3398`；t3 §8.1/§8.2/§8.3/§8.10 | P0 |

---

## 1. 运行时架构与真实数据流（含 Wasm 断层）

### 1.1 启动与主循环

- `main.ts:385-456 start()`：`GL2SpriteRenderer` → `WebGLTextAtlas` → `ResourceManager` → `PvfCatalog` → `PvfTooltipEngine` → `GameAudio` → `InputSampler(canvas, 960, 480)` → `loadGoWasm()` → `new A12Client(this.core)` → `PvfPanelsManager` → `PvfDungeonEngine` → `bindProtocolCallbacks()` → 读 `/api/launcher/config`（只取 `bridgePort`）→ `res.init()`（worker 拉 manifest/PVF 树/audio.xml/字符串表）→ `catalog.init()`（towns/regions/npc/character/jobexp）→ 预加载 UI 图 → `startMainLoop()`。
- `main.ts:1624-1647 startMainLoop()`：rAF + 累加器，`STEP_MS = 1000/60`、`MAX_CATCHUP_STEPS = 5`；`acc += Math.min(rawDt, STEP_MS*5)`，每 rAF 最多补 5 个固定 step；`render()` 每 rAF 一次。
- `main.ts:1649-1813 fixedStep(dtMs)`：`logicFrame++`、`elapsedMs += dtMs`、`input.sampleFrame()` 一次；先处理断线弹窗/鼠标/UI 点击（`handleUiClick` 命中会 `return`，丢失本 tick 后续）；随后按 `screen` 分发：`town` → `stepTown(snap)`，`dungeon` → `dungeon.stepDungeon(dtMs, snap, buildDungeonPlayerContext())`（`main.ts:1781-1805`）。`buildDungeonPlayerContext()` 每 tick 重建一次（`main.ts:3131-3176`）。
- 渲染时钟是**逻辑时间**：`main.ts:1651 this.elapsedMs += dtMs`；城镇/副本/VFX 都用 `elapsedMs` 采样动画（`main.ts:3289,3784`；`dungeonEngine.ts:3902,4117-4152`）。掉帧超过 5 步后 `acc` 被截断，游戏时间变慢。

### 1.2 Wasm 的真实角色（关键断层）

- `main.ts:199-218 loadGoWasm()`：注入 `wasm_exec.js`、`fetch('./wasm/core.wasm')`、`WebAssembly.instantiateStreaming`、`go.run()`、4s 超时等待 `window.DnfCore`。
- `types.ts:92-104 DnfCoreWasm` 声明了 `init(coreJson) / reset() / step(inputMask) / snapshot() / replayGolden(jsonl) / aesEncrypt / aesDecrypt / zlibDecompress / obfuscate / deobfuscate / checksum`。
- 全 `web-client/src/*.ts` 中对 `core` 的调用**只有** `a12Client.ts`（`this.core.aesEncrypt` 617、`aesDecrypt` 520、`zlibDecompress` 518/896、`deobfuscate` 897/899、`checksum` 623）。`main.ts` 仅 `this.core = await loadGoWasm()`、`new A12Client(this.core)`（398-399），**没有任何 `core.init/step/reset/snapshot/replayGolden` 调用**（已 grep 复核）。
- 因此 `core/cmd/wasm/main.go` 里的 `api.Set("init"/"step"/"replayGolden", …)` 在浏览器生产路径中是**死代码**；`tests/core.json` 只在 `tools/wasm_diff_runner.mjs` 测试时传入。
- 浏览器战斗逻辑 = `dungeonEngine.ts`（TS）；城镇 = `main.ts stepTown`。两处速度常量不同（§2.6）。
- 结论：`04_diff_report.md` 与 `sim.go` 描述的是「离线物理对拍内核」，**不是 `/webplay/` 实际行为**。`core.wasm` 当前就是加密/解压工具库。

### 1.3 资源数据流

`/api/update/manifest`（`LauncherController.java:90-101`，含 `version` + `files[path,size,sha256,required]`）→ `pvfWorker.ts:245-335 initEngine`：
- 建立 `manifestByLower`、`npkByStem`（`ImagePacks2/` 先入列、`ImagePacks4/` 后入列，`pvfWorker.ts:276-294`）；
- 取 `manifestByLower.get('script.pvf')`（`:296`）→ `pvfSha16 = sha256.slice(0,16)`（`:298`）作为缓存键前缀；
- 用 HTTP Range 只拉 PVF 头 + 加密目录树（`:302-314`），`parsePvfDirectory`（`:337-375`，CP949 路径、CRC 校验失败回退 legacy XOR 密钥）；
- `loadAudioXml`（`:377-418`，正则解析 audio.xml 的 `<MUSIC|EFFECT|AMBIENT ID FILE>` 与 `<RANDOM>`）；
- `preloadCoreStringTables`（`:500-540`，`string.lst` 中仅路径含 town/map/npc/etc/ui/char/region/worldmap/equipment/stackable 的 `.str` 预载，其余按需 `ensureStringTable`）；
- 按需 `readPvfEntriesBytes`（`:421-494`）：OPFS 尝试命中 → 缺失条目按 offset 排序并合并相邻区间（`MAX_GAP=96KB`、`MAX_SPAN=1.5MB`，`456-457`）用 Range 拉取 → `pvfDecryptInPlace` → 写 OPFS。
- 图像：`candidateNpksForImg`（`:584-604`，把 img 路径逐级用 `_` 拼前缀匹配 NPK stem）→ `loadNpkHeaderIndex`（`:628-683`，`20 + count*264` 字节、256 字节名字异或 `NPK_NAME_KEY`）→ Range 取子块 → `decodeNImgF`（`pvfFormat.ts:447-570`）。
- 音频：`loadAudioByTagOrPath`（`:710-749`）：RANDOM 组 `Math.random` 选一种；BGM 按 manifest 路径整文件拉取；SFX 走 NPK 子块。
- 主线程 `resourceManager.ts:64-296`：单 Worker、`readPvfTexts`/`readLst`/`readAnis`/`loadImg`/`loadAudio` 消息封装；图集 2048×2048（`ATLAS_SIZE`，`:33`）、>512 单独纹理（`:34,268-272`）；GPU 纹理上传与 `imgCache`/`aniCache`/`textCache`/`lstCache` 缓存。
- 注意：`pvfWorker.ts:246 if (pvfTree.size > 0) return {…}` —— 同一 Worker 生命周期内 `init` 只跑一次，**运行中不会感知客户端版本切换**；`manifest_latest.json` 是覆盖写的兜底缓存（`:262`）。

### 1.4 协议收发路径

`A12Client.connectChannel(port)`（`a12Client.ts:560-599`）→ `/ws/channel/{port}` WebSocket；`fetchChannels`（`:482-558`）先用 `/ws/bridge?port=7001` 发 0x0B/0x0C、0x11/0x12（Bridge 协议，ZERO_KEY AES + zlib）。上行频道帧 `sendCmd`（`:614-627`）`cls=1`；下行 `drainFrames`（`:880-904`）按 7 字节头 + 可选 zlib + `deobfuscate` 解析，`dispatch(cls=1 响应 / cls=0 通知)`（`:906-1664`）。

---

## 2. 逐文件关键行为审计

> 每节先给「职责/数据流」，再给「与 PC 的偏差项」（编号 `W-*` 对应 §4 差异矩阵与 §6 优先级）。

### 2.1 `web-client/src/main.ts`（5850 行）

**职责**：启动编排、60Hz 主循环、输入→UI/城镇/副本分发、协议回调→本地状态投影、城镇/角色选择/创造/背包/技能/任务/邮件/商店/强化/合成等窗口渲染（约 2400-5850 行）、Canvas 鼠标-按钮命中（`buttons`/`rightClickZones` 每帧重建）。

**关键事实**：
- 固定 60Hz 步进 `main.ts:1624-1647`；`MAX_CATCHUP_STEPS=5` 与 `rawDt` 截断 → 卡顿 83ms 以上直接丢时间，逻辑时钟变慢。
- 城镇移动 `main.ts:1984-2018`：`speedScale = clamp(selfMoveSpeed/85, 0.85, 1.45)`；`vx = (isDashing ? 4.1 : 2.35)*speedScale*dx`；`vy = (isDashing ? 2.45 : 1.55)*speedScale*dy`（单位 px/tick@60Hz）。换算：走 141/93 px/s，跑 246/147 px/s。`isDash = isMoving && (mask & INPUT.DASH)`（`:1985`，`INPUT.DASH` 由 Shift 或双击方向锁存，`input.ts:193,173-183`）。
- 城镇同步：每 12 逻辑帧发一次 `sendTownMove(selfX, selfY, 向左=3/向右=5, 速度=140/240)`（`main.ts:2015-2018`），停步时发 speed=0（`:2032-2034`）；服务端 `1:37` 仅存坐标/方向/速度并广播 0:22。
- 其他玩家插值 `main.ts:1953-1962`：每 tick 至多 3.4/2.3 px，`movingTicks` 18；**忽略 0:22 的 speed 字段**（`a12Client.ts:1453` 读入但 `main.ts:1423-1431 onUserMove` 不使用）。
- 城镇传送门 `main.ts:2021-2028`（矩形 `p.x..p.x+p.w`、`p.y-6..p.y+p.h+6` 每 tick 检测）；`triggerAreaPortal`（`:1518-1569`）：`(-1,-1)` 特殊→`sendStartGame()`(1:15)+切 `dungeon_select`（`:1534-1536`）；`(-2,-2)` → 公会大厅 8/4 硬编码（`:1543-1547`）；普通门 → `computePortalSpawn` + `switchTownMapLocal` + `sendChangeArea`（`:1565`）。
- `onSelfStats`（`main.ts:819-841`）：`hpMax/mpMax` 取服务端；`screen !== 'dungeon'` 时 `hpCur=hpMax, mpCur=mpMax`（`826-827`）→ **城镇全程满血满蓝**，无 HP/MP 自然恢复；`selfMoveSpeed` 仅在 `st.moveSpeed > 20` 时更新（`:834`）。
- 副本外 `buildDungeonPlayerContext`（`main.ts:3131-3176`）自造攻防：`physAtk = round(eqPhys*(1+str/250)+str*1.3)`、`magAtk = round(eqMag*(1+intV/250)+intV*1.3)`；`eqPhys/eqMag` 来自 `tooltipEngine.peekItem().rawEquipPhysAtk/rawEquipMagAtk` + 武器（`wearSlot===9`）强化加成 `round(upgrade*(minLevel+8)*1.4)`（`:3134-3141`）；`str/int` 缺省 `60+level*4`（`:3142-3143`）。
- `onStackableUsed`（`main.ts:944-961`）：成功只本地减数量；HP/MP 回复已在 `dungeonEngine.ts:1084-1097` 立即加 35%（见 §2.2）。
- `onExpUp`（`main.ts:1461-1472`）：升级时仅 `hpCur=hpMax, mpCur=mpMax`，无其它成长处理。
- `onDungeonInfo`（`main.ts:1290-1301`）：进副本把 `hpCur=hpMax, mpCur=mpMax`、切 screen='dungeon'；`onDungeonRoom`（`:1302-1305`）异步加载；`onDungeonSelectEntered`→`dungeon_select`，`onUnlockInput` 对新手自动发 `sendSelectDungeon(10000,0,0)`（`:1338-1345`）。
- `setup` 硬编码：`SKILL_TAB_LABELS`（`:142-151`）、`PLAYER_JOB_TAG`（`:153-162`）、`CREATE_JOBS`（7 职业 + 立绘/logo/stat/portrait 帧号，`:164-180`）、`UI_IMGS`（`:182-197`）、`selfMoveSpeed=100` 初始（`:287`）、`hpCur/hpMax/mpCur/mpMax=1000` 初始（`:304-307`）、`fatigueMax` 缺省 156（`a12Client.ts:932`）。
- 调试/网页壳：`btn-debug-teleport`（`main.ts:234,1571-1592`）、`#top-status` 每 30 帧写 OPFS/网络/DrawCall 统计（`:1807-1812`）、`index.html` 顶栏与聊天输入框（原生没有）。
- 定时器混用真实时间：`setTimeout(…380)` 重新发 `sendSelectDungeon`（`:3124-3127`）；`dungeonEngine.ts:831-833` `setTimeout(…900)` 发教程旗标。
- `handleUiClick` 命中 button 时 `return`（`:1723-1725`）→ 该 tick 不跑 `stepTown`/`stepDungeon`，鼠标点 UI 会"停顿"一帧。

### 2.2 `web-client/src/dungeonEngine.ts`（4621 行）

**职责**：副本选择画面（`renderDungeonSelect` 3554+）、副本内固定 60Hz 战斗逻辑（`stepDungeon` 963-1220）、渲染（`renderDungeonWorld` 3727+）、结算/翻牌画面（4371+）、协议事件处理（599-913）。

**关键事实与偏差项**（行号均为本文件）：

| ID | 主题 | 现状（行号 + 实现） | 问题 |
|---|---|---|---|
| W-PHY-01 | 玩家移动速度 | `:1189-1191` `spd = clamp(selfMoveSpeed/85, 0.9, 1.5) * (actionWalk?0.78:1)`；`vx=(dash?4.3:2.5)*spd*dx`；`vy=(dash?2.5:1.65)*spd*dy`（px/tick，60Hz） | 换算 150/99 走、258/150 跑 px/s；PC 实证 143/119/114/95 走、286/238/136/114 跑（`sim.go:60-79`、`KEY_FUNCTIONS.md §3`）。斜向无减速；`/85` 归一与 PC `moveSpeed/1000`（千分比）不符（`KEY_FUNCTIONS.md §3`、`charstats.js:13-16`）。`selfMoveSpeed` 来自 0:2 mode1 blob 偏移 66 u32/10（`a12Client.ts:1308`、`main.ts:834`）。 |
| W-PHY-02 | 空中移动 | `:1180 canMove` 含 `pz>0 && !activeAction`；`:1187-1191` 空中仍用同一 2.5/1.65 或 4.3/2.5 且 `isDash` 仍可从 Shift 得到 | PC：普通跳空中 X=143、X_slant=119、Y=57、Y_slant=47（Y 减半）；前冲跳 X=286、Y=0（`sim.go:78-79,608-621`）。Web 无前冲跳概念、无空中减速、空中可"冲刺"。 |
| W-PHY-03 | 跳跃初速/重力 | `:1100-1109` KeyC 且 `pz==0 && !activeAction`：普通 `pvz=8.4`；若 ↓+169 技能则后跳 `recoilVx=-dir*4.4, pvz=4.2`。`:1110-1117` 每 tick `pz += pvz; pvz -= 0.46` | 换算起跳 8.4×60=504 px/s，重力 0.46×3600=1656 px/s²；峰高≈76.7 px。PC：重力 −1500 px/s²（`KEY_FUNCTIONS.md §3`，`sub_6ED340` 调用 `sub_216410B(2,-1500)`）；起跳 430 px/s（暂定 jump power；`.tvmp` `sub_1FB4D77` 未校准）→ 峰高≈58-61.6 px（`sim.go:55,209-227`，`04_diff_report.md` peak_z=58.08）。Web 峰高约 +25~30%、重力 +10%、初速 +17%。后跳值无来源。 |
| W-PHY-04 | 重力不统一 | 玩家 `:1112` 0.46；怪物 `:3320` 0.42；掉落物 `:1041` 0.55；手雷 `:2983` 0.42；量子弹头固定 `vz=-18.5`（`:2786`） | 四套"每 tick 常量"，未用统一 Z 轴重力；PC 标准 −1500 px/s²（`KEY_FUNCTIONS.md §3`）。 |
| W-PHY-05 | 击退/浮空 | `:3279-3289`：`weightScale=clamp(45000/max(20000,weight),0.45,1.25)`；`mob.x += dir*knockbackX*weightScale`（**瞬时位移**）；`launchVz*(mob.z>0?0.82:weightScale)` 赋 `mob.vz` | PC：击退初速 800/400（`reaction` 1/2，`KEY_FUNCTIONS.md §3`），`hitDelay = hitRecovery×0.01×333`，减速 `accel=-1000×speed/hitDelayMs`（`sim.go:232-256,498-505` 已实现该公式）。Web 无击退速度/线性减速，无 `hitRecovery` 公式。 |
| W-PHY-06 | 怪物击飞/落地 | `:3318-3331` 每 tick `z+=vz; vz-=0.42`；`vz<-5.2` 时 `z=1, vz=-vz*0.28` | 反弹系数 0.28、阈值 −5.2 px/tick 硬编码；PC 水平反弹 ×−0.2（`KEY_FUNCTIONS.md §3`），垂直反弹值待逆向；`sim.go:716-726` 为 −vz×0.32/0.65 不同。 |
| W-PHY-07 | 硬直时长 | `:3305-3306` `hitstunMs = clamp(520 - recov×0.22, 220, 560)`；`down` 状态 `minWait=620ms`（`:3342`）；怪物 `stateMs` 以 dtMs 计 | PC：`exeHitDelayMs`（`sim.go:232-248`：`hMin + (hMax-hMin)*(hRecMax-rec)/hRecMax`，PvE 上限 500ms、hRecMax 2000，×scale）与 `Key_FUNCTIONS` 的 `rec×0.01×333`。Web 完全不同的线性公式；down 62→700/800ms（`sim.go:720-725` DownTicks 48/42）。 |
| W-PHY-08 | 起身无敌 | 无怪物起身无敌；玩家 `invulnMs=650` 受击后（`:3361`）、复活 2000（`:911`）、BBQ 1500（`:2363`）、踏射 1300（`:2442`） | PC：PvE 起身无敌 500ms（`etcparameter.etc` L57、`sim.go:84,753`）；玩家受击无敌帧待 t1 结论。 |
| W-PHY-09 | 减速/缓冲 | `:1077-1081` 重武器反冲 `recoilVx` 每 tick ×0.82 指数衰减；`:1103` 后跳 recoil 4.4 px/tick | 无 PC 依据；PC 线性减速只用于击退（`KEY_FUNCTIONS.md §3`）。 |
| W-PHY-10 | 玩家受击状态 | 玩家没有 damage/down 状态：被怪命中只扣 `pctx.hpCur`（`:3357-3367`）、本地无敌 650ms，不中断 `activeAction`，不播受击/倒地动画 | PC `CCharacter` 有受击/击倒/起身状态（`sim.go` 只实现怪物端 hit/down，玩家端也缺，见 `sim.go:527-682`）；Web 更没有。 |

| ID | 主题 | 现状（行号） | 问题 |
|---|---|---|---|
| W-HIT-01 | 近战命中 | `:3184-3208 applyHitboxDamage(minX,maxX,minY,maxY)`：`mob.x`、`mob.y` 落在矩形内即命中（`:3200`）；无 Z、无 `mob.width`/受击框、无 `.ani` attack box | 命中盒全是各技能硬编码（`:1337-1347,1389-1399,1480-1490,2255-2265,2289,2824-2835,2863-2873,2950,3013-3024,3062,3145` 等）；`mob.def.width` 未参与。PC 使用 `.ani` 帧级 3D box（`sim.go:318-346` 的 `AttackBoxes[0]`；`pvfFormat.ts:191-206,272-288` 解析了但 `dungeonEngine` 从不读取 `attackBoxes/damageBoxes`）。 |
| W-HIT-02 | 投射物命中 | `:3068-3129`（`:3071` `abs(mob.x-p.x)<=36 && abs(mob.y-p.y)<=34 && p.z<=mob.z+96`）；手雷 `:2985` z 带 36/44 | 固定半径 36×34、固定高度 96 硬编码，不随怪物尺寸/技能变化。 |
| W-HIT-03 | 怪物打玩家 | `:3350-3368`：`state==='attack' && stateMs>=220` 时一次判定 `abs(dx)<=reach(72 近战/180 远程) && abs(dy)<=34 && pz<28 && invulnMs<=0`；`:3357` `rawMobDmg=max(6,round((12+level*4.5)*(1+diff*0.25)))` | 无攻击框/无命中率/无玩家防御与属性抗性；固定 220ms 命中点（与任何 `.ani` 帧无关）；攻击总长 520ms（`:3370`）固定。 |
| W-HIT-04 | 抓取 | `:3152-3159 findGrabbableMonsterInBox` 同 2D 点；BBQ `:2349-2382`（80..240ms 窗口、盒 −16..88/±38）、踏射 `:2428-2456`（60..230ms、盒 −16..78/±36） | 抓取条件、免疫、霸体、优先级均为硬编码。 |
| W-HIT-05 | 伤害随机 | `:3223-3225` `crit=Math.random()<0.28`；`variance=0.92+Math.random()*0.16`；`dmg=round(baseDamage*variance*(crit?1.5:1)*(isBackHit?1.08:1))` | 全部无来源硬编码；`Math.random` 不可复现；PC 公式待 t2（`sim.go:477` 另用 LCG `baseDmg+DamageBonus+NextInt(15)`，无暴击→两个内核也不一致）。 |
| W-HIT-06 | 背击/浮空判定 | `:3221-3222` `isAerialHit = mob.z>12`；`isBackHit = (dir>0 && !mob.facingLeft) \|\| (dir<0 && mob.facingLeft)` | 阈值 12 px 硬编码；`facingLeft` 每 tick 由位置决定（`:3380`），非"真实朝向状态"。 |
| W-HIT-07 | 伤害基数 | `:1308 baseAtk=max(physAtk,magAtk,45+selfLevel*18)`；`:1519-1520 rawAtk=max(…,65+selfLevel*22)`、`baseSkillDmg=round(rawAtk*(1.65+level*0.13)*buffMul)`（buff 1.26 当 `miracleVisionMs>0`，`:1518`）；各技能倍率（2.25/0.44/0.36/0.28/2.15/3.1/3.45/0.92/2.1/0.42/1.55/1.45/1.85/1.75/1.21/1.6/…）；物理/魔法攻公式见 `main.ts:3153-3154` | 全程自造，未读 `.chr` 的物理/魔法攻击成长、`.skl [level info]`、`.atk` 数据；无命中率、无减防、无属性克制。 |

| ID | 主题 | 现状（行号） | 问题 |
|---|---|---|---|
| W-SK-01 | 技能数据驱动 | `:1494-2127 castPlayerSkill`：`mpCost` 取 `tooltipEngine.peekSkill().mpValues`、`cdMs` 取 `cdValuesMs`（`:1503-1504`，夹 700..25000、缺省 2400）；伤害倍率/持续/阶段时序全硬编码；`:1501 void loadSkillCombatSpec(...)` 仅预取不读返回值 | `pvfCatalog.ts:2856-2929` 解析 `.skl [static data]/[level info]`，`getSkillLevelRow`（`:2931-2936`）**无调用方**；`peekPvfAtk/loadPvfAtk`（`:2938-2991`）**无调用方**。 |
| W-SK-02 | 技能职业覆盖 | `:1523-2090` 仅当 `isGunner`（job 2/5，`:1306`）才进入枪手分支（技能 62/39/41/13/36/12/14/40/45/71/75/80/73/54/6/56/57/58/47/4/7/3）；否则 `:2092-2126` 统一 `pMotion='attack2'` + `fireexplosion.ani` + 盒 ±260/±64、倍率 2.1、`maxHoldMs=360` | 非鬼剑士等 5 个职业技能全部"占位"；技能用 `skName.includes('喷火器')` 等中文名匹配（`:1525,1558,1588,1589,1651,1680,1709,1762,1794,1823,1854,1913,1942,1997,2044`）→ 换语言/换 PVF 名称即失效。 |
| W-SK-03 | 已学技能旁路 | `:943-958 getLearnedSkillLevel`：正常查 `allSkillSlots`/`quickSkills`；但对 `(selfJob===2\|\|5) && selfGrowType===2` 硬编码 `skillId===41 && selfLevel>=25 →1`、`skillId===34 && selfLevel>=18 →1`（注释却写 "Lv.30+ Launchers"） | 服务端未学也可放 #41/#34；等级阈值与注释不符。 |
| W-SK-04 | 冷却/MP 位置 | `skillCooldownsMs`（`:463,987-990,1495-1512`）客户端本地计时；MP 扣减仅本地 `pctx.onModifyHpMp`（`:1511`）；服务端学技能 `1:31` 只管 SP/等级 | 无服务端校验（与 PC 客户端本地施放一致性的确认待 t2/t8）；冷却计时在 hitstop 期间仍走（`:987-990` 在 `:1053` 之前）。 |
| W-SK-05 | 技能释放/取消 | `:1121-1123 canCastSkill = clearPhase==='fighting' && (!activeAction \|\| kind==='normal_shot' \|\| kind==='dash_attack')`；`:1156-1160 normal_shot 且 phaseMs>=165 可再次触发普通攻击；`:1405-1406` comboStep 循环、`comboResetMs=700`、`:1405` 三连段倍率 1/1.16/1.42 | 取消窗口 165ms、连段超时 700、三连倍率全是硬编码，非 `.ani` 取消帧/`.skl` 配置；未实现 PC 的 `[cancel]`/强制中断规则（待 t2）。 |
| W-SK-06 | 主动动作时序 | `:2157-2708 stepActiveSkillAction`：`laser` draw 240ms/charge 600ms/满蓄 +180ms；喷火 draw 220ms、loop tick 220/170ms、reach 290/410；格林 draw 180ms、每 95ms 一发上限 20；BBQ 92ms×10；踏射 145ms×5；反坦克 200ms；压缩机 250ms/满蓄 800ms；手雷 320ms；量子 240ms 换动作/580ms 落地/`-18.5 vz`/420 z；刺弹 `travelTicks=24+3s`；卫星 240ms tick、8500ms 寿命、5 束 | 全部 `maxHoldMs/tickInterval/fullChargeMs` 为手工调参，未从 `.skl`/`.ani` 读取。 |
| W-SK-07 | 子弹参数 | `:1251-1303 resolveGunnerBulletAssets`：手炮 10.5 px/tick、390px、穿透3；musket 16.5/540/2；bowgun 14/440/1；pistol 15/470/1；`:1471` 寿命 = `range/speed*16.67`；`:1377` 空射 `vz=-4.6`；`:1459-1475` 弹道高度 z=54/28、第三段 `vz=-1.4` | 各武器数值硬编码，不读 `.weapon`/`.atk`/武器 `[attack info]`；穿透/击退（22/10）硬编码。 |
| W-SK-08 | 潜能爆发等 buff | `:1525-1526` `miracleVisionMs=35000`；`:1518` 倍率 1.26；`:969-985` 火花 `Math.random` | buff 时长/倍率无 PVF 数据来源。 |
| W-SK-09 | 消耗品效果 | `:1084-1097` 战斗中 Digit1..6：发 `sendUseStackable(3+i,0)`，**随后本地立即** `healHp=round(hpMax*0.35)`、`healMp=round(mpMax*0.35)` 并显示 "+xx HP"；城镇无此路径 | 恢复量固定 35%，不读 PVF `[use info]/[stat]`（服务端 `1_47` 描述：效果由客户端执行，按 PVF 消耗品数据）；**先本地加血再等服务端 ack**，失败（`:944-947` 只 toast）时不回滚；无冷却/等级/地图限制。 |
| W-SK-10 | 状态异常 | `:3250-3257` electro 8000ms、bonus `max(12, round(base×0.24))`；freeze 3500ms；stun 2400ms；`electroBonusDmg` 在每次命中加算（`:3228-3248`）；`freeze` 时怪物 AI 跳过（`:3337`） | 时长/倍率硬编码；异常概率固定（技能 57/58 必中感电/冰冻）。 |

| ID | 主题 | 现状（行号） | 问题 |
|---|---|---|---|
| W-MOB-01 | 怪物血量 | `:751-756` `diffMul=1+diff*0.35`、`roleMul=3.8/1.85/1`、`baseHp=round((95+lv²×7.5+lv×38)×diffMul×roleMul)`、`effLevelScale=playerLevel>lv+15?1.35:1` → `hpMax=max(60,round(baseHp*effLevelScale))` | 全部自造；`.mob` 的 HP/等级修正未读取；服务端 0:29 只发 `level/role`（`a12Client.ts:1507-1516`）。PC 线索：服务端 `applyMapMonsterLevels`（`dungeon.js:600-620`）修正等级，真实 HP 应来自 `.mob`（t3/t5）。 |
| W-MOB-02 | 怪物 AI | `:3311-3398 stepMonsters`：状态机 stay/move/attack/damage/damage2/down/dead；追踪 `baseSpd=clamp(moveSpeed/260,0.85,2.1)` px/tick（`:3390`）、`boss×1.2`（`:3391`）、Y 向 `spd×0.65`（`:3393`）；攻击冷却 `attackDelayMs×(0.75+Math.random×0.35)`（`:3373`），初始 `650+(i%4)*260`（`:774`） | 无 `.mob [AI]`/巡逻/技能/多段/远程弹道（远程只做 180px 直判）；`sight` 解析（`pvfCatalog.ts:2786`）未用；`moveSpeed/260` 换算无依据；攻击范围 72/180（`:3382`）硬编码。 |
| W-MOB-03 | 打断/异常/抓取状态 | `:3337` `grabbedByPlayer\|\|freezeMs>0\|\|stunMs>0 → continue`；`down` 落地前 z/vz 仍积分 | 无霸体/不可抓取/免疫表；`stunMs`/`freezeMs` 被 AOE 反复刷新。 |
| W-MOB-04 | 生成/布局 | `:718-786` 按 `.map [monster]` 槽位匹配 `p.mobId===sp.monsterId \|\| isBoss`，否则未用槽，否则 `base+((i%3)-1)*42`/`±18` 或均匀分布；出生点 `:696-714` 由 `pathgatePos[0..3]` 推 ±56/±32 | 偏移/分布硬编码；未用 `0:29` 的 `seed`（`a12Client.ts:1501 r.u32()` 丢弃）；**t3 §8.7/§8.10 已实证**：0:29 该字节是 `kindOrRole`（role 0..3，3=Boss；APC kind 5..8），Web `:727-728 role>=4` 判 Boss 错；0:29 怪物行不含坐标，PC 按 `spawnIndex` 索引 `.map [monster]` 行取 (x,y)，Web 按 mobId/boss 猜槽自选。**另：t3 §8.11 重访 0:29 仅 8 字节、保留本地状态，Web 无此分支且清空本地**（详见 §2.4/§3.4 AI-08/09）。 |
| W-MOB-05 | 怪物死亡/掉落 | `:3291-3297` 本地 hp<=0 → `sendDieMonster(objId, selfActorId, false)`；`onMonsterDiedPacket`（`:797-836`）收 0:38 后把 mob 标 dead、按 `spreadX=((i%5)-2)*28+((i*7)%13)`、`spreadY=((i%3)-1)*12` 放置掉落、`z=6`、`vz=4.8+(i%3)*0.8`（`:814-825`） | **t3 §8.14 已实证**：0:38 不含坐标，服务端记录 `x=m.x+i*22,y=m.y`；Web 散布仅视觉可用，但 `1:46` 拾取坐标需留在服务端 80px 最近匹配内（Web 已传自算坐标，OK）；`aliveMonsterCount()===0` 时本地 `clearedRooms.add`（`:828-830`）与教程 `setTimeout(900)` 发 153（`:831-833`）为表现层。 |
| W-MOB-06 | 可破坏物 | `:3162-3182 damageBreakablesInBox` 命中即本地 `state='destroyed'`/`shaking`，播 `destroyWav/hitWav`；**从不发 1:42 带 `isObject=true`**；`onDungeonRoom` 每次重建 `breakables`（`:679-685`） | **t3 §8.12 已实证**：服务端首次进房预生成对象掉落并绑定进 0:29 的 16 字节对象条目（`u8 binding,u16 uid,u32 itemId,u32 addInfo,u16 dur,u8 upg,u16 upgVal`）；敲碎发 `1:42`（body 标志 `raw[26+10n]`）→ 0:38 无掉落；Web 0:29 只读到怪物行、未解析对象条目与 `hellEnabled`（`a12Client.ts:1497-1517`）→ 换房复活且掉落不与服务端一致。 |

| ID | 主题 | 现状（行号） | 问题 |
|---|---|---|---|
| W-DG-01 | 结算评分 | `:865-880` `rawScore=max(2600, killCount*420+maxCombo*185+techRate*42-hitTaken*140+3200)`；`rankCode` 105/95/85/70/55、`computedRankIdx` 0..4；`:929-941 getLiveRankIdx` 另一套公式/阈值（6200/4600/3400/2400/1600/1000/550/220） | 三处评分来源互不一致（本地实时 929、本地结算 868、服务端 `settlement.js:94-120` 读 `etc/ranksysteminfo.etc` grades/averages/bonuses + timeBonus）；`rawScore` 明显可超 100。 |
| W-DG-02 | `1:49` 上行载荷 | `a12Client.ts:849-861`：`zero(12)+u32(score)+zero(4)+u16(rankCode)+u16(0)+u32(score)`（28 字节，首字节 0） | 服务端 `settlement.js:159-172` 读 `raw[0] & 0xFF` 作 0..100 A12 实时评分（`b0<=100` 采信）；→ `lastA12Score=0`；`sendClear` 的 `buildA12PlayResult(score=0)` 使评级/经验按最低档处理（`settlement.js:201-204,211-215`）。而 `1_49_SET_PLAY_RESULT.js` 文件头注释写的又是偏移 12/20/24 的旧格式——**契约三方不一致**，须实机抓包/日志验证（`settlement.js:272-275` 会打印 `len`/`hex`/`评分`）。 |
| W-DG-03 | `0:34 PLAY_RESULT` | `a12Client.ts` cls=0 switch 无 case 34；`settlement.js:242` 发 `0:34 rankByte+clearMs+timeBonus+rawScore`（A12 DNF.exe `sub_43B450`） | Web 不消费服务端评分/用时/时间奖励；结算画面显示的是本地 `computedRankIdx`/`clearInfo`（`dungeonEngine.ts:4379+`，`:488`）。 |
| W-DG-04 | 通关/翻牌时序 | `:882-905`：收 0:35 → `summary`，`autoFlipTimerMs=1500`，发 1:72；1500ms 或 Space/Enter → `enterCardFlipPhase` 发 1:73；`:993-1010` Digit1-4 免费/Digit5-8 黄金（需 `gold >= goldCardCost`，`:1006`） | 1500ms 自动翻牌/按键映射硬编码；`1:73` 回包（`{1,u16 1,u16 0xFFFF*3}`）未解析；`button` 路径 `main.ts:3112-3115` 不校验 `freeIdx/goldIdx===0xff`。服务端 1:73 启动 3950ms 自动翻牌与 60s 自动回城（脚本描述）。 |
| W-DG-05 | 房间进出 | `:3496-3507 checkOpenDoorPortal`: 门坐标 `±46`（左右）/`±52`（上下）X、`±28`/`±46` Y 容差；`:3502 roomDoorCooldownTicks=60`；`:1211` 仅 `aliveMonsterCount()===0 && pz===0 && !activeAction` 才检测；`:1222-1232 moveWithinRoom` 只用 `walkRects[0]` 做 X/Y 夹取 | 容差/冷却硬编码；多 walkRect 房间只取第 0 个；PC 的 `.dgn [greed]`/门位/到点触发待 t3；服务端 A12 语义为"客户端本地开门"（`combat.js:151` 注释）——此点方向一致。 |
| W-DG-06 | 进房加载 | `:641-795 onDungeonRoom` 异步 `loadDungeonRoomMap`（`pvfCatalog.ts:2725-2744`）→ 期间 `roomLoading=true`，`stepDungeon:1067` 直接 return（但 `:964-1048` 的计时/VFX/冷却/掉落仍在跑）；结束发 `sendFinishLoading`（1:40，`:793`） | `roomLoading` 期间物理冻结但 UI/输入仍可（`main.ts:1781-1805` 在调用前处理 ESC/I/K 等）。服务端 0:30 由 1:40 触发（`dungeon.js:1582`）。 |
| W-DG-07 | 副本选择画面 | `renderDungeonSelect`（3554+）：世界地图 `WorldMap/Arad.img` 等硬编码 img 帧；难度 `DIFF_LABELS`（`:39`）；`getMaxUnlockedDifficulty`（`:584-586`）；入口 `requestEnterSelectedDungeon` 本地疲劳检查 `fatigueUsed>=fatigueMax && dgId<1000`（`:591-593`） | 疲劳检查本地（服务端 `entryCheck` 权威）；世界地图/难度文案硬编码；`DG_UI` 路径硬编码（`:41-52`）。 |

### 2.3 `web-client/src/input.ts`（238 行）

- DOM 层只记录 `held`/`pendingPressed`/鼠标；`sampleFrame()`（`:158-221`）每 60Hz tick 清 `tickJustPressed`、从 `pendingPressed` 拷入、清 `pendingPressed`，`tickHeld` 拷 `held`；返回 `{mask, justPressedCodes, heldCodes, mouse…, wheelDelta}`（`:197-212`）。这是合理设计（DOM 回调不直接触发动作）。
- 键位**全写死**：Arrow* 移动（`:167-170,186-189`）、`KeyC`=JUMP、`KeyX`=ATTACK、`KeyZ`=SKILL1、`ShiftLeft/Right` 或双击方向→DASH（`:190-195`）；技能热键 A S D F G H / F1..F6 / Z 在 `dungeonEngine.ts:1120-1148` 写死。**没有读取键位设置、未发送 `1:235 SAVE_KEY_BINDINGS_CN` / `1:211`/`1:210`**——PC 有键位保存与选项（t8 协议清单）。
- 双击冲刺窗口 `frameCounter - lastLeftTapFrame <= 16`（`:173-180`）；`dashLatchedDir` 在松开该方向且无上/下键时清除（`:181-183`）。PC 冲刺触发（双击或 Shift？）待 t1。
- 鼠标映射固定 960×480 逻辑坐标（`:100-105`，`logicalW=960, logicalH=480`）；游戏区 640×480 + 聊天栏 320×480（`main.ts:3226` scissor 0..640）；`mouseX>640` 落在聊天栏。移动/点击判定：`mouseDown` 期间最大位移 <6px 才算 click（`:130`）；`dblclick` 用原生事件（`:138-141`）。`onBlur` 清 `held/mDown/dashLatchedDir`（`:94-98`）但不清 `pendingPressed`。
- `BLOCKED_CODES`（`:7-16`）阻止 Arrow/Space/Tab/Alt 默认行为，未包含 F1..F12（可能触发浏览器帮助/F11 全屏）。

### 2.4 `web-client/src/a12Client.ts`（1666 行）

- 常量：`A12_KEY='7:;:78675;51;385'`（`:7`，与 `proto.js:283 _A12_KEY` 一致）；`ZERO_KEY` 16 零字节（Bridge 用）；GBK 编解码表（`:9-33`，`TextEncoder` 造反查表，`encodeGbk` `:35-52`）。
- `ByteWriter/ByteReader`（`:218-301`，LE；`lenStrGbk`/`lenStrAscii`/`fixedGbk`/`fixedAscii`）。
- `fetchChannels`（`:482-558`）：`/ws/bridge?port=` 发 0x0B（`:500`），收 0x0C 后发 0x11，收 0x12 → zlib+AES(ZERO_KEY) → u16 status + u32 count + each(20B GBK name + u32 maxUsers + u32 users + 16B ascii host + u32 port)。`formatChannelDisplayName` 硬编码 ch11/12/21/31 中文名（`:436-445`）。
- `connectChannel`（`:560-599`）：`/ws/channel/{port}`；`onopen` resolve；`onclose` 若已连接且非主动关闭 → `onUnexpectedDisconnect('网络连接中断')`。
- `sendCmd`（`:614-627`）：`seq=(seq++&0xffff)`；`enc=core.aesEncrypt(body,A12_KEY)`；`crcIn = [seq lo, seq hi] + body.subarray(0, min(body.length, enc.length))` → `crc=core.checksum(crcIn)`；帧 `[u8 1][u16 id][u32 total=13+enc.len][u32 crc][u16 seq][enc]`。与服务端 `FrameDecoders.Channel`（`:71-90`）比较：服务端校验 `seq + plain`（`plain` 为解密后 **enc.length 长度**，含零填充）；Web 的 `crcIn` 只到 `body.length`（AES 加密已 pad 到 16 对齐）→ 当 `body.length % 16 != 0` 时两端 CRC 输入长度不同。当前 `verify-checksum: false`（`application.yml:68`、`DnfProperties.java:76,89`）故不触发；若打开校验，所有非 16 对齐命令（如登录、聊天、move item）会被拒。
- C2S 覆盖 45 个 id（见 §5.1）。
- 下行 `drainFrames`（`:880-904`）：`while len>=7: cls=u8,id=u16,total=u32; 校验 7<total<=4MB; 攒够; bodyRaw=slice(7,total); 若 bodyRaw[0]===0x78 && (bodyRaw[1]===0x9c||0xda) → zlibDecompress → deobfuscate；否则 deobfuscate；dispatch(cls,id,ByteReader)`。与 `proto.js:217-237` 的 `obfuscate`/`zlibFrame`（`zlib(obfuscate(plain))`，78 9C/DA 头）一致；但 78 01/5E 等其它 zlib 头会走错分支（低风险，需对照服务端 Deflater 级别）。
- `dispatch` cls=1（`:906-1227`）处理的响应 id：1（login ok+accId）、4（select：ok/charId/actorId/fatigue/cera/quests/buffs/village/newbie）、5（create）、6（delete）、7（return）、9（stamina recovered）、15（start game，错误码 0x16 特判）、16（select dungeon）、19（move item ok/err）、21（buy item 或 cera：剩余 4 字节当 cera，否则按 ≥28 判成功）、24（sell）、25（repair）、27（compound）、28（disjoint）、30（skill slot）、31（buy skill）、33（accept quest）、34（give up quest）、35（quest trigger）、36（finish quest）、44（use coin）、47（use stackable）、74（select card）、83（upgrade）、97（mail sent）、98（mail extract）、99（mailbox open）、144（mail stat）。**未解析的响应**：1:17（chat ack）、1:20（sort）、1:37/38 无回包、1:40（finish loading ack）、1:42（die monster ack）、1:43、1:45（giveup ack）、1:46（get item ack）、1:48（move map ack）、1:49（play result ack）、1:72、1:73、1:75（eplp ack）、1:142、1:153 等。其中 `sendUseCoin`（44）、`sendEplpCommand`（75）、`sendMoveMap`（48）、`sendGiveupGame`（45）调用了 `markRpcPending`（`:469-479,826,830,846,873`）却没有对应分支清 pending（只有按 id 的 `clearRpcPending(id)` 在 cls=1 入口 `:909`），→ spinner 最长 4.5s 才会过期（`isWaitingNetwork` `:460-467`）。
- `dispatch` cls=0（`:1229-1664`）处理的通知：1（channel key → login）、2（USERINFO mode 0/1/2：外观/属性/选角列表；1 属性 blob 偏移见 `:1292-1314`，与 `charstats.js:13-16` 一致：hpMax@0 u32、mpMax@4 u32、str@8 u16/10…、moveSpeed@66 u32/10、attackSpeed@70 i16/10、castSpeed@72、hitRecovery@74 u16/10、jumpPower@76 u16/10、weight@78 u32、stamina@82）、5（dungeon clear list）、6（user leave）、12（chat：type u8 + actor u16 + 文本，带两种长度布局试探 `:1382-1390`）、13/14（item list/update，tab 0/1/2，A12 extra u32、tab1 附加 sockLen 读取 `:1412-1415`）、19（skill list）、21（acceptable quests）、22（user move：actor/x/y/dir/speed 读入但 speed 被忽略）、23（user area）、24（area users）、27（dungeon select entered）、28（dungeon info：u16 id+u8 diff+u8 maze（丢弃）+u8 bx+u8 by，`dungeon.js:212-220` 实际还有 `u8 sealX/u8 sealY/u8 0/u8 0` 未读）、29（enter room：首访 x/y u8+seed u32（丢弃）+u8+state u8（2=cleared）+mapId u16+mobCnt u8+每怪 14B：hellWave u16（丢弃）/spawnIndex u32/objId u16/monsterId u16/level u8/kindOrRole u8/两字节丢弃；**无重访分支**，见下）、30（play start）、31（boss die rank req）、32（character live：actor+alive）、33（stamina u8）、35（clear reward 解析 `:1538-1573`）、36（fatigue u16 used/max）、37（exp up：lv u8、totalExp u32、skip 8、sp u16、skip 6、winPt u32 `:1580-1589`）、38（die monster：objId u16+dropCnt u8+每掉 21B 取 objId/itemId/count/dur，其余 skip `:1591-1605`）、39（item picked：objId+actor+isGold+goldAmt `:1607-1613`）、53（cera u32）、97（mail list）、99（new mail count）、136（unlock input）。**未处理的重要通知**：0:3（USER_STATE）、0:4（STAMINA_TICK）、0:7/0:8（组队/交易邀请与应答，t8 §3.1）、0:9/0:26（HOST_INFO）、0:11（PARTY_IPINFO）、0:34（PLAY_RESULT）、0:50（champion marks）、0:56+、0:176（COMIC_CUT）、0:187（GAME_OPTION）、0:224/0:225（祭坛 START_MAP）、0:252（GM_AUTH）、0:270（ITEM_LOCK_LIST）、0:183（STORY_PAUSE）等（`proto.js:95-137` S2C 列表 + 各脚本；t8 §3）。
- **0:29 重访缺陷（t3 §8.11/§6.3 实证，见 `docs/reverse/monster-dungeon-ai.md`）**：服务端 `dungeon.js:228-231 enterRoomBody(room, revisit=…)` 在重访（`mode=0`，`room.visited` 已真）时**只发 8 字节** `u8 x + u8 y + u32 12345 + u8 hellDifficulty + u8 0`，语义是"客户端保留已死怪物/已破坏建筑等本地状态"；Web `a12Client.ts:1497-1517` 固定按首访布局读取（会 `cleared=false`、对 4 字节余量误读 `mapId/mobCnt`、后续越界读空），并且 `dungeonEngine.ts:657-670 onDungeonRoom` 每包都先清空 `monsters/drops/breakables/projectiles` → 重访丢状态。首访包里还有 `u8 对象数 + N×(u8 binding,u16 uid,u32 itemId,u32 addInfo,u16 dur,u8 upg,u16 upgVal) + u8 hellEnabled`（`:235-250`），Web 只读到怪物行就停了，**完全未解析对象条目（可破坏物预生成掉落）与 hellEnabled**。
- **0:29 角色字节**：`enterRoomBody` 写的是 `m.kind !== undefined ? m.kind : m.role`（`:242-244`）；服务端角色生成（t3 §6.4，`DungeonCatalog.java:343-353`）：`.map [monster]` flags `[boss]→role 3`、`[super champion]→2`、`[champion]→1`，普通 0；APC 为 kind 5..8。Web `a12Client.ts:1513` 命名为 `role`，`dungeonEngine.ts:727-728` 用 `role>=4` 判 Boss、`role>=1` 判精英 → **role 3 的 Boss 被当精英，APC 被当 Boss**。
- `1:49` `sendPlayResult`（`:849-861`）与 `0:34` 缺失见 W-DG-02/03。
- `sendDieMonster`（`:808-821`）：`u16(objId)+u16(actorId)+zero(16)+u8(0)+zero(5)+u8(isObject)+u8(0)` = 28B；服务端 `combat.js:21-30` 读 `u16 objId + u16 killer`、`raw[20]` 贡献行数 n、`raw[26+10n]` 可破坏物标志——布局一致（body[20]=0, body[26]=isObject）。但 Web 只在 `:3297` 用 `false` 调用（W-MOB-06）。
- `sendGetItem`（`:833-843`）：`u16 objId + zero(8) + i16 x + i16 y + zero(2)`；服务端 `1_46` 描述"偏移 10 i16 x、偏移 12 i16 y"——一致。
- `sendTownMove`（`:654-656`）：`u16 x + u16 y + u8 dir + u16 speed`；服务端 `1_37` 一致。
- `sendChat`（`:660-664`）：`u8 type + u16 0 + u32 0 + u32 len + GBK`，与 `1_17` "u8 类型+u16 角色+u32 标志+u32 长度+文本"一致；>240 字节丢弃。
- 协议号与 `proto.js` C2S 常量一致（抽查 1/4/5/6/7/8/9/15/16/17/19/20/21/24/25/27/28/30/31/33-38/40/42-49/72-75/83/97-99/142/144/153）。
- 无自动重连；`onUnexpectedDisconnect` 只弹 modal（`main.ts:1346-1352`）。

### 2.5 `web-client/src/pvfCatalog.ts`（3008 行）

- 类型：`PvfDungeonDef`（`:297-318`：name/minLevel/basisLevel/patternType/patternIndex/enteringTitleAni/cutscene/minimap/pathgateObjects[10]/startRooms/bossRooms/mazeW/mazeH/doorGrid）、`PvfMonsterDef`（`:320-341`：name/width/floatingHeight/isRanged/weight/hitRecovery/moveSpeed/attackDelayMs/sight/faceIcon/anis{stay,move,attack,damage,damage2,down,overturn}）、`PvfSkillCombatSpec`（`:343-351`：staticData/levelInfoCols/levelInfoRows/shakeIntensity/shakeMs）、`PvfAtkDef`（`:353-361`：attackType/element/damageReaction/pushAside/liftUp/hitWav）。
- `JOB_CONFIG`（`:369-436`）8 职业的 `baseName/aniDir/equipDir/isAt/defaultWeapon` 全部写死；`GROWTYPE_EQU_BY_JOB`（`:437-475`）、`AVATAR_DEFAULT_PARTS`（`:476-478`）、`PVF_QUEST_NPC_IDS`（`:479-527`）硬编码表。
- **`sampleAniFrame(ani, elapsedMs)`（`:509-526`）**：`if (ani.loop || ani.totalMs > 0) t = ((elapsedMs % ani.totalMs)+ani.totalMs)%ani.totalMs; else if (elapsedMs >= ani.totalMs) return 最后一帧;` —— 因为 `parseBinaryAni` 返回的 `totalMs = Math.max(16,totalMs)` 恒 >0（`pvfFormat.ts:355`），**非循环动画也会永远循环回绕**，`else if` 分支不可达。→ 一次性攻击/受击/特效在超过总时长后从头重播，而不是停末帧（`sim.go:783-791` 是正确行为：非 loop 停在末帧并触发 `onFinish`）。**P1 bug（影响所有非 loop `.ani` 渲染）**。另 `t` 取模下限保护 `+totalMs` 只在负 elapsed 时有用。
- `init()`（`:569-668`）：`town/town.lst`、`region/region.lst`、`npc/npc.lst`、`passiveobject/passiveobject.lst`、`character/character.lst`、`etc/jobexplanation.etc` 并行读；解析镇/区域/职业（`[growtype name]`、`[awakening name]`、`[body image path]`）。
- `loadTownMap/buildTownMap`（`:972-1398`）：`.map` 解析 tiles/anims/npcs/portals/walkRects/pathgatePos/pvfMonsters/breakables；尺寸：`width=cols*224`、`basicEndY=basicPassRows*12`、`extRowHeight=extPassRows*12`、`minY=-120`、`maxY=basicEndY+extRows*extRowHeight`（`:1297-1303`）；无 `[virtual movable area]` 时由 `.til [pass type]` 的 0 行首末推导单一 `walkRects` 矩形（`:1305-1346`）；gate 房间固定 `width=954, maxY=360`（`:1354-1358`）。
- `isWalkable`（`:1487-1495`）矩形包含；`clampToWalkable`（`:1497-1518`）就近投影。
- `ensureSkillIndex`（`:1531-1547`）文件名表 `skill/{swordman,fighter,gunner,mage,priest,atgunner,thief,atfighter}skill.lst` 硬编码。
- `getPaperdollRig/buildPaperdollRig`（`:1609-1834`）：从装备/时装 `.equ/` 解析层与 var；`ensurePaperdollMotion`（`:1836-1863`）按 `layerDir/stem.ani` 模板拼路径；`preloadCombatMotions`（`:1865-1902`）对枪手预载 31 个动作 stem，其他职业 7 个——硬编码。
- `drawAniAt`（`:1905-1952`）：`sampleAniFrame(ani, elapsedMs)` 取帧；`f.imageIndex` → `formatAniImageTemplate(images[f.imageIndex], varA, varB)`；`blend = graphicEffect 1/2 → Additive`；`flipH` XOR `flipX`；旋转/缩放走 `drawSpriteRotated`；`topY` 返回。
- `drawPaperdoll`（`:1954-2035`）：`drawShadow(…,26,9,0.62)`；`headHeightByJob` 8 职业硬编码（`:1966-1975`）；以 `bodyAni` 的 `sampleAniFrame(ani, elapsedMs).frameIdx` 作为所有层的 `syncedFrameIdx`，各层取 `ani.frames[Math.min(syncedFrameIdx, len-1)]`（`:1988-1999`）——**各层 `.ani` 帧时序不再独立推进**，与 PC 各层按自身 delay 推进不同（至少需与 `.ani [LAYER]`/DNF 纸娃娃机制核对）。`motion` 未加载时回退 `stay`。
- `loadDungeonDef`（`:2563-2723`）：解析 `.dgn`；`[greed]` 每格取 2 字符的首字符 `A..P` → 0..15（`:2673-2684`），`doorGrid[y][x]` 4-bit（1=Right,2=Up,4=Left,8=Down，`dungeonEngine.ts:3444-3491` 使用）；`[start map]/[boss map]` 成对读；`[worldmap pattern info]` 取 type/index + 槽图；`[pathgate object]` 收集整数；`minimapImg` 缺省 `map/minimap/act1.img`（`:2582`）。
- `loadDungeonRoomMap`（`:2725-2744`）：用 `ensureRawMapIndex` 按 mapId 取 `.map`，伪造 TownDef 调 `buildTownMap`。
- `loadMonsterDef`（`:2746-2843`）：默认 `width=36/floatingHeight=0/isRanged=false/weight=45000/hitRecovery=500/moveSpeed=300/attackDelayMs=1500/sight=300`（`:2756-2765`）；读取 `[name][width][floating height][weight][hit recovery][move speed][attack delay][sight][range combat][face image][waiting motion][move motion][damage motion 1/2][down motion][overturn motion][attack motion]`（`:2779-2814`），`Math.max` 下限硬编码（width≥20、weight≥15000、hitRecovery≥100、moveSpeed≥80、attackDelay≥400、sight≥120，`:2780-2786`）；**不读 `[hp]`、`[defense]`、`[AI]`、攻击信息/攻击框**。`attack motion` 块内仅取第一个 `.ani`（`:2801-2803`）。
- `loadSkillCombatSpec`（`:2856-2929`）解析 `[dungeon]` 段优先、`[static data]`、`[level info]`（第一个数作列数、按列切片）、`[shake screen]`。`getSkillLevelRow`（`:2931-2936`）**无调用方**（grep 全 `src` 仅定义处）。
- `loadPvfAtk`（`:2946-2991`）：解析 `[attack type]/[elemental property]/[damage reaction]/[push aside]/[lift up]/[hit wav]`，遇到 `[pvp]` 提前 break（`:2964`）；`peekPvfAtk/loadPvfAtk` **无调用方**（`dungeonEngine` 从不使用 `.atk`）。
- `preloadEffectAnis`（`:2994-3007`）：读 `.ani` + 其引用的 img。

### 2.6 `web-client/src/pvfFormat.ts`（689 行）

- `pvfDecryptInPlace`（`:87-96`）：`key ^ 0x81a79011`（legacyXor）否则 `key`；每 4 字节 `v = u32 ^ k; rot = (v>>>6)|(v<<26)`。
- `NPK_NAME_KEY`（`:98-106`）：`'puchikon@neople dungeon and fighter '` 补 `'DNF'` 到 255 + NUL —— 固定 A12 名称加密键。
- `parseBinaryAni`（`:129-357`）：
  - 头 `frameCount u16, imageCount u16`（`:140-141`）；image 路径 `latin1`（`:149`）；
  - gtags：`0=loop,1=shadow,0x0a=+1,2/3/0x0b/0x14=+2,0x15=+4`，其余 `break`（`:155-177`）；
  - 每帧：`boxCnt u16`（>128 break）；box tag `0x0e=DAMAGE/0x0f=ATTACK`，24B `x,y,z,w,h,d int32`（`:188-205`）；`imageIndex i16`、`spriteIndex u16`、`posX i32, posY i32, propCnt u16`（`:207-220`）；
  - 属性：`0x07` scaleX/Y f32；`0x08` rotate f32；`0x09` rgba；`0x0a` interpolation skip1；`0x0b` graphicEffect u16（5 加 3B、6 加 6B 的额外负载为推测，`:258-264`）；`0x0c` delay u32 → `Math.max(16, …)`（`:265-268`）**强制最小 16ms**；`0x0d` damage type skip2；`0x0e/0x0f` box；`0x10` play sound（读但不播）；`0x11/0x19/0xff` 无负载；`0x12` set flag skip4；`0x13` flip type；`0x14` loop start/end skip2；`0x17` spectrum skip4；`0x1b` clip skip8；**default：`pi = propCnt` 直接结束本帧属性扫描（`:319-322`）**——未知 tag 会让该帧剩余属性（包括后续 delay/sound/box）被当作不存在的负载丢弃，导致解析错位或丢帧（换 PVF/新格式风险）。
  - `totalMs = Σ delayMs`，返回 `Math.max(16,totalMs)`（`:355`）——见 `sampleAniFrame` 回绕 bug。
- `parseTextAniFallback`（`:359-445`）：euc-kr 解码，读 `[IMAGE]/[DELAY]` 等子集；备用。
- `decodeNImgF`（`:447-570`）：v1（`Neople Image Fi` magic → `decodeNImgFV1`）与 v2/v4（`Neople Img File`，`:462 version`）；`version===4` 读调色板（`:468-474`）；`version!=2 && !=4` 返回空 frames（`:475-477`）→ **其它版本 IMG 静默空图**；ref frame `0x11` 链、每帧 32B 头（v2/v4）或 36B（v1）；`comp===0x05` 未压缩按 `w*h*bpp` 计算（`:517-520`）；`decodePixels(fmt, comp, w, h, slice, palette)`（`:554,611+`）支持 ARGB1555/4444/8888/调色板（`:647-676` 附近）；`bpp` 计算（`:518`）——`fmt 0x10` 4B、v4 的 `0x0e` 1B、其余 2B。
- 读取但未实现语义：`[INTERPOLATION]`、`[SPECTRUM]`、`[DAMAGE TYPE]`、`[SET FLAG]`、`[PRELOAD]`、`[LOOP START/END]`、`[CLIP]`（`graphicEffect` 5/6 仅按推测跳过负载）；`[PLAY SOUND]` 帧音效未播放（全 `src` 无 `frame.sound` 消费）。

### 2.7 `web-client/src/pvfWorker.ts`（857 行）与 `pvfPanels.ts`（2529 行）

**pvfWorker.ts**：
- 缓存/版本：OPFS 根 `dnf-a12-pvf-opfs-v1`（`:79`）、IndexedDB `dnf-a12-pvf-idb-v1`（`:96`）、分区 `meta/pvf_meta/pvf_files/npk_hdr/img_raw/sfx_raw/bgm`；PVF 头缓存键 `pvf_head_${pvfSha16}.bin`（`:302`）、Pvf 条目缓存 `${pvfSha16}_${meta.num}.bin`（`:441`）、NPK 头 `npkhdr_${sha16}.bin`（`:633`）、NPK 子块 `${sub.npkSha16}_${offset}_${size}.bin`（`:691`）、audio `${sha16}.ogg`（`:722`）——**依赖 sha16 做跨版本隔离**，但目录名硬编码；`initEngine` 入口 `if (pvfTree.size>0) return`（`:246`）→ 同 Worker 内不重新初始化（运行中切版本不刷新无效）。
- `fetchBytes`（`:217-242`）：Range 请求，3 次重试；若中间层回 200 全量则手动切片（`:232-234`）。
- `readPvfEntriesBytes`（`:421-494`）：先查内存 `pvfMemCache`（上限 4000 条，`:486`）→ OPFS 命中且 `byteLength===meta.len` 才用（`:442`）；合并相邻区间 `MAX_GAP 96KB / MAX_SPAN 1.5MB`（`:456-457`）；`pvfDecryptInPlace(enc, key, pvfLegacyXor)`（`:482`）；写 OPFS 是 `void opfsWrite`（不 await，`:487`）。
- `decodePvfText`（`:496-498`）：路径含 `.chn.` 用 GBK，否则 CP949(euc-kr) → A12 中文资源靠 `.chn.str`；换其它语言 PVF 需验证。
- `preloadCoreStringTables`（`:500-540`）：仅预载路径含特定关键字的 str（`town/map/npc/etc/ui/char/region/worldmap/equipment/stackable`）；其它按需 `ensureStringTable`。
- NPK 候选：`candidateNpksForImg`（`:584-604`）：把 `sprite/path/img.img` 逐级用 `_` 连接查 `npkByStem`；并在 `k===parts.length-1` 时扫所有以 `prefix + '_'` 开头的 NPK。`ImagePacks2` 先于 `ImagePacks4`（`:284 unshift`）——是否与 PC 的 NPK 查找顺序/覆盖优先级一致待验证（若 ImagePacks4 是 EX 技能覆盖表，可能优先级需反过来）。`candidateNpksForSound` 同理（`:606-626`）。`loadNpkHeaderIndex`（`:628-683`）头 64KB + 扩展，`20 + count*264`，名字 256 字节异或 `NPK_NAME_KEY`；`fetchNpkSubBlob`（`:685-701`）命中第一个含该名字的 NPK → Range 取子块 → OPFS。`loadAudioByTagOrPath`（`:710-749`）RANDOM 组 `Math.random` 选（`:714-715`）。
- 消息协议：`init/pvfExists/pvfListDir/readPvfTexts/readAnis/loadImg/loadAudio/resolveString`（`:768-853`）；`resolveStringLinks` 正则 `<(\d+)::([^>`]+)`?>`（`:567-580`）；字符串表 `<id::key>` 优先。

**pvfPanels.ts**（UI 层，不承载战斗逻辑）：
- `GLOBAL_NAV_IMGS`（`:115-140`）硬编码 25 个界面 img；`WORLD_AREA_NAMES`（`:142-154`）硬编码中文区域名（1..10,100）；`NPC_FUNC_FILTERS`/`QUEST_FILTERS`（`:156-170`）。
- `evaluateQuestProgress`（`:191-215`）、`countBagItemById`（`:172-179`）、`findBagSlotByItemId`（`:180-189`）——任务进度用物品计数/击杀/等自实现逻辑（与 PC 的任务触发规则需对照 `quests.js`/t6）。
- `PvfPanelsManager`（`:280+`）：背包/时装/仓库/任务/邮件/商店/强化/分解/合成/设置/键位/社区/城镇地图各面板；按钮矩形通过 `ctx.buttons.push({id,x,y,w,h})`（如 `:730,758,785,876,1014,1047,1054,1079,1187,1206,1223,1418,1502,1928,2357`），由 `main.ts executeButton` 的字符串 id switch 分发。**设置/键位面板只有渲染**：`main.ts:2762 gmenu:keybinds → activePanel='keybinds'`；全仓无 `SAVE_GAME_OPTION_1/2_CN`(210/211/235) 发送（见 §5.1）→ 键位、音效（`audio.ts:29-37` 固定 0.65/0.28）、选项不持久化。
- 该文件含大量硬编码坐标/帧号（如 `tsel`/`tmap` 布局 276/8、416/8，`renderHudPopupMenu` 等）——属"UI 还原度"问题，非本次行为一致性重点，仅列作硬编码清单（§3）。

### 2.8 `core/sim`（Go 物理/战斗对拍内核）与 `core/cmd/**`

**`web-client/core/sim/sim.go`（865 行）**：
- 常量（`:60-88`）：`WorldMinX=60, WorldMaxX=1140, WorldMinY=300, WorldMaxY=510, TickMs=1000/60, Gravity=1500`；`ExeWalkSpeedX=143, XSlant=119, Y=114, YSlant=95`；`ExeDashSpeedX=286, XSlant=238, Y=136, YSlant=114`；`ExeAirSpeedY=57, AirYSlant=47`；`ExeHitRecoveryMaxPvE=2000, HitDelayTimeMax=500, Min=0, StandUpInvulnMs=500, KnockbackDefaultSpd=400, HeavySpd=800`；`ExeHitstopScaleMs=333`（**定义未使用**）。
- `LCG`（`:91-99`）；`NewWorld`（`:209-230`）`jumpVelZ = swordman.jumpPower`（缺省 430）、速度常量直接赋值（**没有乘 swordman.moveSpeed**；`core.json` 的 `physics.moveSpeed=850.0` 读到结构体但速度未用）。`Reset`（`:258-288`）HP 缺省 180/1200。
- 命中盒：`activeAttackBox`（`:318-346`）：`f.AttackBoxes[0]`；若空且玩家 attack1/2 且帧 2..5 → **硬编码** `{16,-16,0,112,32,92}`（`:327-329`）；其余 nil。`hurtBox`（`:348-368`）：halfW=22、halfH=16、height=92（玩家）/76（怪）/28（down）全硬编码。`Step`（`:371-457`）才做 `Overlaps`。
- `applyPlayerHit`（`:459-525`）：`hitstop 4/4/7`（`:463-474`），`dmg = 95/115/165 + info.DamageBonus + RNG.NextInt(15)`（`:464-478`，**无暴击/浮动**；131 `info.HitStop` 字段未用、`ExeHitstopScaleMs` 未用）；`g.Hp<=0` 时**回满**（训练假人不死，`:479-481`）；`hitDelayMs = exeHitDelayMs(goblin.HitRecovery)`、最低 30（`:492-495`）；`push = info.PushAside*3.6`（缺省 400，`:500-503`）；`liftUp>0 && (down||!grounded)` → `VZ = liftUp*1.58`（`:507-512`）；`down` → `VZ=300`（`:514`）；`Grounded`、`Hitstun`、`DownTicks` 48/42（`:720-725`）；落地反弹阈值 −180、×0.32、×0.65（`:715-719`）；起身无敌 `InvulnTicks=round(500/TickMs)=30`（`:753`）。
- `stepPlayer`（`:527-682`）：输入缓冲 6 tick（`:381-391`）；双击冲刺窗 16（`:416-423`）；`wantDash=(input&InputDash)||SubState==1&&dx!=0`（`:545`）；走路/奔跑按斜向常量（`:575-598`）；跳跃 `VZ=jumpVelZ`、`DashJump`、空中 `VX=dx*286/VY=0`（冲刺跳）或 `dx*143(斜119)/dy*57(斜47)`（`:608-621`）；攻击 `VX=Facing*42` 帧 1..2（`:646-652`）；取消窗 `cancelFrame=len(ani.frames)-4`（`:655-658`）。
- `stepGoblin`（`:690-766`）：**只有受击/倒地/待机**，无 AI、无攻击、无移动（`:757-764` 仅由玩家位置决定朝向）；`advanceAnim`（`:768-794`）按 PVF `DelayMs` 累积，非 loop 停在末帧并 `onFinish`。
- `cmd/golden/main.go` 生成 4 个场景到 `tests/golden`（默认 `../../public/assets/packs/core.json`，而 `public/` 当前只有 `wasm/` → 该默认路径缺失，需传 `tests/core.json` 参数）；`cmd/diff_runner/main.go` 用同一 `sim.NewWorld` 回放比较；`cmd/wasm/main.go` 暴露 API。
- **结论**：`sim.go` 里只有移动/跳跃/受击/连招/基础攻击有部分数据（且常量为硬编码 + 2 个系数 3.6/1.58/300 拍脑袋）；没有技能、没有怪物 AI、没有拾取/门/结算；它只适合作为"物理基准样本"，不是可替换的运行时内核。浏览器也不加载它。
- `docs/04_diff_report.md` 的产物大小 4,472,067 与 `public/wasm/core.wasm` 5,010,497（以及 `dist/wasm/core.wasm` 同大小）不一致 → 文档过期。`tests/core.json` 是单行 schema 2（含 `swordman.physics`: hpMax 180, mpMax 140, moveSpeed 850, attackSpeed 850, castSpeed 700, hitRecovery 600, jumpPower 430, weight 68000, jumpSpeed 95）。

### 2.9 其它文件（简述）

- `audio.ts`：WebAudio；`sfxGain=0.65/bgmGain=0.28` 硬编码（`:29-37`）；BGM `loop=true`（`:81`）；`playBgmTag` 缓存键大写；不读游戏内音量设置。
- `resourceManager.ts`：见 §1.3；`loadImg` 异常时静默返回空 sheet 并缓存（`:230-233`）→ 失败资源永不重试；失败/像素格式不支持时渲染空白而无提示。
- `glRenderer.ts`：`MAX_QUADS=4096`（`:15`）、8 float/顶点；`drawCalls` 统计。无与逻辑时钟耦合。
- `textAtlas.ts`/`style.css`/`index.html`：960×480 画布 + 顶栏/聊天输入/模态输入框（原生没有）；`main.ts:142-197` 界面帧号硬编码。
- `pvfTooltip.ts`：装备/技能/物品 tooltip 解析（`mpValues`/`cdValuesMs` 从 `[consume MP]/[cool time]` 读取，`:966-983,1108-1109,1183-1184`）——**技能 MP/冷却是目前唯一被战斗实际消费的 `.skl` 数据**；其余数值解析仍为展示用。
- `web-client/docs/00_audit_report.md`/`04_diff_report.md`/`05_vm_resolution.md`：描述的是逆向与 Go 内核，不是当前 Web 行为；`04` 与现产物不同步。

---

## 3. 差异矩阵（PC vs Web，逐项）

> 列：`#` 编号；`Web 位置`（文件:行）；`Web 当前实现`；`PC 期望线索`（来源标注：`[IDA]`=已从 IDA 实证；`[脚本]`=服务端脚本事实；`[待验]`=需 t1/t2/t3/t4/t5 结论）；`验证建议`；`优先级`。
> 优先级：P0=影响手感/数值/结算核心，必须先行；P1=功能或数据驱动缺口；P2=细节/表现层/健壮性。

### 3.1 物理/移动/跳跃/重力

| # | Web 位置 | 当前实现 | PC 期望线索 | 验证建议 | 优先级 |
|---|---|---|---|---|---|
| PHYS-01 | `dungeonEngine.ts:1189-1191` | `clamp(selfMoveSpeed/85,0.9,1.5)`；走 2.5/1.65 px/tick（150/99 px/s）；跑 4.3/2.5（258/150） | `[IDA]` 走 143/119/114/95 px/s，跑 286/238/136/114；`vx=base×(moveSpeed/1000)`（`KEY_FUNCTIONS §3`、`sim.go:60-79`） | 用 0:2 mode1 的真实 moveSpeed（`charstats.js` 字段偏移 66、4 字节）确认单位与基准 1000；把 143/119/114/95、286/238/136/114 作为数据表配置；写 JS 单测比对 | P0 |
| PHYS-02 | `dungeonEngine.ts:1180-1191` | 空中 `canMove` 为真且沿用地面/冲刺速度；Shift 可在空中 `isDash` | `[IDA]` 普通跳空中 X=143/119、Y=57/47（Y 减半）；前冲跳 X=286、Y=0；无空中冲刺 | 视频/录屏逐帧量位移；对照 `sim.go:608-621` | P0 |
| PHYS-03 | `main.ts:1994-1996` | 城镇 `clamp(selfMoveSpeed/85,0.85,1.45)`；走 2.35/1.55（141/93）；跑 4.1/2.45（246/147） | 城镇与副本共用同一 CCharacter 速度模型（`[IDA]` 143/286 等） | 核对 PC 城镇是否同为 143/286；统一城镇/副本常量并去掉两套 clamp | P0 |
| PHYS-04 | `dungeonEngine.ts:1100-1117` | 跳 `pvz=8.4` px/tick（504 px/s）、`pvz-=0.46`（1656 px/s²）；后跳 `4.2/4.4` | `[IDA]` 重力 −1500 px/s²（`sub_6ED340`→`sub_216410B(2,-1500)`）；`[暂定]` 起跳 430 px/s（`[jump power]`，`.tvmp sub_1FB4D77` 未校准）→ 峰高≈58-61.6 px（`sim.go:55,209-227`，`04_diff_report` peak_z 58.08） | 录屏/帧抓取原版起跳轨迹（t4）拟合 vz0/g；确认是否与 `[jump power]` 线性；替换常量 | P0 |
| PHYS-05 | `dungeonEngine.ts:3279-3289` | 击退 `mob.x += dir*knockbackX*weightScale` 瞬时位移；`launchVz*(mob.z>0?0.82:weightScale)`；`hitstunMs=clamp(520-recov*0.22,220,560)` | `[IDA]` 初速 800/400、`hitDelay=rec×0.01×333`、减速 `-1000×speed/hitDelay`（`KEY_FUNCTIONS §3`、`sim.go:232-256,491-505`）；`[脚本]` 无 | 用 `sim.go`/IDA 公式重写受击状态并比对轨迹；抓帧校 `.ani` 的击退/浮空 | P0 |
| PHYS-06 | `dungeonEngine.ts:3305-3306,3342`、`sim.go:720-725` | 硬直线性式；`down` 最短 620ms；无起身无敌 | 同 PHYS-05 的 hitDelay；`sim.go` `DownTicks` 48/42、起身无敌 30 ticks（`sim.go:753`） | 同上；两处实现（Web/sim）也要统一 | P0 |
| PHYS-07 | `dungeonEngine.ts:1112,3320,1041,2983,2786` | 5 套重力常量 | `[IDA]` 统一 −1500 px/s²（怪物是否同值待 t3） | 汇总各实体重力并替换为配置；保留掉落/弹头为独立参数但集中配置 | P1 |
| PHYS-08 | `dungeonEngine.ts:1077-1081` 等 | 重武器反冲 `recoilVx×0.82`；后跳 `-4.4` | `[待验]` | 抓帧核对后跳/后座力；与 `[jump power]`/后跳技能（#169）数据对照 | P2 |

### 3.2 命中判定/伤害/技能

| # | Web 位置 | 当前实现 | PC 期望线索 | 验证建议 | 优先级 |
|---|---|---|---|---|---|
| HIT-01 | `dungeonEngine.ts:3184-3208` | 矩形对怪物**中心点**判定，无 Z/宽度/受击框 | `[IDA]` `.ani` 帧级 3D attack/damage box（`pvfCatalog` 已解析 `AniFrameDef.attackBoxes/damageBoxes` 未用；`sim.go:318-368` 用 `AttackBoxes[0]` + 固定 hurtbox 44×32×92/76） | 把 `attackBoxes/damageBoxes` 接进战斗；与 `sim.go` 的 `activeAttackBox/hurtBox` 对拍；用录屏校准 | P0 |
| HIT-02 | `dungeonEngine.ts:3071,2985` | 投射物 `±36/±34/p.z<=mob.z+96`；手雷 `±36/±32/abs(mob.z+36-p.z)<=44` | 同 HIT-01；投射物应有 `.ani` 碰撞或 `.atk` 数据；[待 t2] | 对比服务端无伤害校验 → 只能靠原生；录屏量投射物命中距离 | P1 |
| HIT-03 | `dungeonEngine.ts:3350-3376` | 怪 `stateMs>=220` 一次性判定；reach 72/180；Y≤34；pz<28；伤害 `(12+lv*4.5)*(1+diff*0.25)`；攻击总长 520ms | `[待验]` 怪物 `.ani/.atk`（t3）；`[脚本]` 服务端不计算伤害（`combat.js` 仅死亡上报） | 抓取 `.mob`/`.atk` 数据并由 t3 提供怪物攻击表；录屏对照 | P1 |
| HIT-04 | `dungeonEngine.ts:3223-3225` | `Math.random()<0.28` 暴击、`0.92..1.08` 方差、`×1.5`、背击 `×1.08` | `[待验]` t2 伤害/暴击公式（`.chr` 属性、`.skl`）；`sim.go` 用 LCG 且无暴击（本身也只是占位） | 由 t2 给出公式与 RNG 契约；改为可注入 LCG 并 seed 化以便回放 | P0 |
| HIT-05 | `dungeonEngine.ts:1308,1519-1520`；`main.ts:3153-3154` | 攻/魔攻与技能倍率自造；无命中率/减防/属性 | `[待验]` t2（`.chr` 属性、`.skl [static data]/[level info]`、`.atk`）；t5 字段表 | 用 t2/t5 产出的公式替换；写数据驱动单测（给定 chr+skl 得伤害） | P0 |
| HIT-06 | `pvfCatalog.ts:2856-2991`；`dungeonEngine.ts:1501` | `.skl`/`.atk` 解析后无消费（`getSkillLevelRow`/`peekPvfAtk` 无调用方） | `.skl`/`.atk` 是 PC 战斗数据源（`CAttackInfo::loadAtk`，`CCharacter::loadChr`；[IDA]） | 接 `[level info]` 到每级倍率/冷却/MP；接 `.atk` 到击退/浮空/反应/元素；建 golden 用例 | P0 |
| HIT-07 | `dungeonEngine.ts:1494-2126` | 仅枪手技能分支；其它职业统一占位；中文名匹配 | PC 8 职业技能各有 `.skl/.ani/.atk` 数据（t2/t5） | 逐技能建行为表；以 `.skl [level info]` 驱动；名称匹配改 id/索引 | P1 |
| HIT-08 | `dungeonEngine.ts:943-958` | 硬编码 Lv≥25/18 自带 #41/#34 | `[待验]` 服务端 `skills.js`/`1:31` 是否自动给这些技能 | 核对服务端 `skills.js` 与 PC 新手/转职赠送规则；必要时去掉旁路 | P2 |
| HIT-09 | `dungeonEngine.ts:1121-1123,1156-1160,1405-1422` | 技能取消仅 normal_shot/dash_attack；普攻 165ms 窗口；连段 700ms、倍率 1/1.16/1.42 | `[待验]` `.ani` 取消点、`.skl` 连段数据（t2） | 录屏逐帧；把取消点改用 `.ani` 帧/`.skl` | P1 |
| HIT-10 | `dungeonEngine.ts:3228-3257` | 感电 8s/加成 0.24×、冰冻 3.5s、眩晕 2.4s；感电加成叠每次命中 | `[待验]` 状态异常数据（t2/t5） | 由 t2 提供；录屏核对 | P2 |
| HIT-11 | `dungeonEngine.ts:3279` | `weightScale=clamp(45000/max(20000,weight),0.45,1.25)` | `[待验]` 重量对击退的影响（t3） | 抓帧对照不同 `.mob [weight]` | P2 |
| HIT-12 | `dungeonEngine.ts:3222` | 背击由 `dir` 与 `mob.facingLeft`（每 tick 由位置决定）推断 | `[待验]` 怪物真实 facing 状态机 | 纳入新 AI 状态机 | P2 |

### 3.3 hitstop / 硬直 / 帧

| # | Web 位置 | 当前实现 | PC 期望线索 | 验证建议 | 优先级 |
|---|---|---|---|---|---|
| HS-01 | `dungeonEngine.ts:1053-1056,3206` | `hitstopTicks=max(…,2)`（33.3ms）；仅 `applyHitboxDamage` 设置；`damageSingleMonster` 直接调用（投射物 `:3084,3122`、抓取 `:2364,2407,2467`）不设 hitstop | `sim.go:463-474` 4/4/7 ticks（onging）；`ExeHitstopScaleMs=333.0` 未使用 → PC 的真实 hitstop 待 t1/t4；`04_hit_hitstop_juggle` 指标 hitstop=15 需核对 | 录屏逐帧（冻结帧数）；把 hitstop 改为每攻击可配置（来源 `.atk` 或表）；统一所有命中入口 | P0 |
| HS-02 | `dungeonEngine.ts:1051-1056` | `stepProjectiles` 在 hitstop 检查**之前**执行；冻结期间投射物继续飞行/命中/再次触发 hitstop | PC 冻结应全局（或按对象）一致；`sim.go:427-438` 冻结双方但不推进弹道（sim 无弹道） | 单测：hitstop 期间断言无任何实体/弹道位移；录屏核对 | P0 |
| HS-03 | `dungeonEngine.ts:964-990,1014-1048` | hitstop return 前已推进：标题计时、房间门冷却、无敌、提示、抖动、潜能、火花、**技能冷却**、翻牌输入、VFX、光束、伤害字、可破坏物状态、掉落物物理与金币自动拾取 | PC hitstop 一般冻结整个角色/怪物动作与计时（t1 待确认哪些 UI 时钟不受影响） | 同上；将"逻辑时钟"与"表现时钟"分层 | P1 |
| HS-04 | `dungeonEngine.ts:3311-3339` | 怪物受击/冰冻/眩晕时 `continue`（跳过 z/vz 物理与 AI）；冻结时 `animClock=0`（`:4130`） | 待 t1：冻结时动画应停在当前帧（Web 归零到首帧 → 视觉跳变） | 录屏/截图对照；`animClock` 改为冻结当前帧 | P2 |

### 3.4 怪物 AI / 副本

| # | Web 位置 | 当前实现 | PC 期望线索 | 验证建议 | 优先级 |
|---|---|---|---|---|---|
| AI-01 | `dungeonEngine.ts:751-756` | 怪物 HP 公式（自造） | `[t3 §8.4]` `.mob [ability category]`（如 goblin `[HP MAX]*70`、foreman `*800`）+ 等级/难度/能力表（完整公式未定位）；`[脚本]` 服务端 `applyMapMonsterLevels` 只修正等级 | 由 t5 导出 `.mob` 能力字段、t3 补全公式；数据驱动；与服务端 basisLevel 对齐 | P0 |
| AI-02 | `dungeonEngine.ts:3311-3398`；`pvfCatalog.ts:2746-2843` | 直线追踪/冷却/单次判定；不读 `.ai`（`[ai pattern]`→Event/DestinationSelect/Action/MoveMethod 4 个 `.ai` + `CNRDAIThink [think]` 条件树）、无技能、`sight`/`vision`/`warlike`/`targeting` 未用；速度 `clamp(moveSpeed/260,0.85,2.1)` px/tick；攻击固定 520ms、220ms 判命中 | `[t3 §4/§8.1/§8.2/§8.3/§9.1-2]` PC 客户端是怪物行为的唯一模拟者：`.ai` 解释器 + `.mob` 的 `[think term]/[destination change term]/[intelligence]/[sight]/[vision]/[warlike]/[targeting *]/[cooltime]/[attack delay]/[keep distance with target]`；`[move speed]` 是 px/s（300=300 px/s），**不是** `/260` 系数；`aiCooldown` 来自 `[cooltime]`/`[attack delay]` 而非 `×random(0.75..1.10)`；无 `.ai` 的怪物如何降级需 t3 补充 | 实现 `.ai`/`[think]` 解释器（t3 §9）：先做 `[normal]` 路径，按 `moveSpeed` px/s 积分 + `[keep distance with target]` 与 MoveMethod；录屏校对 Y 轴系数（t3 暂按 0.65）；u1/u2 待动态采样 | P0 |
| AI-03 | `dungeonEngine.ts:724-749,696-714` | 怪物/玩家出生点/分布自造（±42/±18、±56/±32）；`0:29 seed` 丢弃（`a12Client.ts:1501`） | `[t3 §8.10/§11.2]` 0:29 怪物行**不含像素坐标**（14 字节里只有 `placementIdx`=spawnIndex 等），客户端按 **`spawnIndex` 索引 `.map [monster]` 行**取 (x,y)（`DungeonCatalog.java:338-356`、`.map [monster]` 16,222 行）；Web 目前按 mobId/boss 猜槽再随机偏移 | 改为 `spawnIndex` 精确索引；保留 `[fixed]/[normal]/[ratio]` flags 语义（t3 §3.4/§10 U7）；不再自选 | P0 |
| AI-04 | `dungeonEngine.ts:3162-3182,3297` | 可破坏物破坏仅本地；从不发 1:42 `isObject=true` | `[t3 §8.12/§2.1]` 服务端首次进房预生成对象掉落并绑定进 0:29 的 16 字节对象条目；敲碎发 `1:42`（body 标志）→ 0:38 无掉落；`pvf.dungeons.passiveObjectTemplate` 解析 `raw[20]/raw[26+10n]`；Web 的 0:29 未解析对象条目（见 W-…/§2.4） | 本地破坏时 `sendDieMonster(objId, actorId, true)`；解析 0:29 对象条目并绑定掉落；验证服务端 0:38 回放、换房不复活、掉落/任务 | P0 |
| AI-05 | `dungeonEngine.ts:797-836` | 0:38 后本地散布掉落位置/波动；丢弃 9 字节/掉落行 | `[t3 §8.14]` 服务端记录 `x=m.x+i*22,y=m.y`，**0:38 不含坐标**（客户端从 0:29/本地推断）；`1:46` 拾取服务端有 80px 最近兜底；`d.drops` 权威在服务端 | 掉落位置按服务端 0:29 对象条目/本地怪物位置的 `i*22` 规则对齐；`1:46` 传自算坐标（保持）；注意换房清空 `d.drops` | P1 |
| AI-06 | `dungeonEngine.ts:3311-3398` | 远程怪只用 180px 直判，无弹道 | `[t3 §8.8/§9.3]` `.atk [hit info]`/`[attack direction]`/`[knock back]`/`[bounce]`/`[damage bonus]`/`[active status]`/`[stuck]` + `.mob [attack info]`/`[attack action]`/`[attack motion]`；命中帧与框来自 `.ani`（`hit info` 两个数值语义 t3 U5 待校准） | 接入 `.atk` 框与反应；t2/t3 联合动态采样 `[hit info]` | P1（原 P2，t3 给出线索后升 P1） |
| AI-07 | `dungeonEngine.ts:3496-3507,1222-1232`；`pvfCatalog.ts:2673-2684` | 门容差 ±46/±52/±28/±46、冷却 60 tick；`walkRects[0]` 单矩形；`[greed]` 取每格首字母 `A..P→0..15`；未解析 `.map [greed]`（capableGateMask）与 `.dgn [boss map] -1 -1` 语义 | `[t3 §3.4/§6.2/§6.3]` `[greed]` 每格 2 字母、首字母 A..P→掩码（**Web 已同**，`pvfCatalog.ts:2678-2683` 是正确做法）；掩码位序 bit0 右/bit1 上/bit2 左/bit3 下；`.map [greed]` = capableGateMask（charAt(0)-'A'，缺省 0x0F）；`[boss map] -1 -1` = 无 Boss 房；`[boss map]` 成对坐标多候选；服务端 `adjacent()` 校验相邻+任一侧朝向门；客户端本地开门（A12 0:225 不发，仅祭坛 START_MAP） | 解析 `.map [greed]` 并用于房间门渲染/合法门筛选；处理 `boss map -1 -1`；`canGo` 只判坐标范围不够，还应判门存在；测试多候选起点/Boss 房 | P1 |
| AI-08 | `dungeonEngine.ts:641-670`；`a12Client.ts:1497-1517` | 每次 0:29 都清空 `monsters/breakables/drops/projectiles` 并重新生成；重访 8 字节包被当首访读 | `[t3 §8.11/§6.3；dungeon.js:228-231]` 重访（`mode=0`）8 字节，客户端**保留本地状态**（已死怪物/已破坏建筑不复活）；首访 `mode=1` 才建怪 | 按包长/首字节分支：重访只更新房间坐标并保留；首访建怪+对象掉落；写单测（8B 包） | P0 |
| AI-09 | `dungeonEngine.ts:727-728`；`a12Client.ts:1513` | `isBoss = sp.role >= 4 \|\| (isBossRoom && last)`；`isChamp = role >= 1` | `[t3 §8.7/§6.4；dungeon.js:242]` 0:29 该字节是 `kindOrRole`：普通怪 role 0..3、**3=Boss**、1=champion、2=super champion；APC 为 kind 5..8；Boss 房由服务端保证有 Boss（无 `[boss]` 则升 monsterId 最大者或注入 #2） | `role===3` 判 Boss、`role===1/2` 判精英、`kind 5..8` 另作 APC；去掉"最后一个即 Boss"兜底 | P0 |
| AI-10 | `dungeonEngine.ts:3355,3382` | 怪物 "进入攻击范围" 62/160（`:3382`）、命中 reach 72/180 与 `abs(dy)<=34`、`pz<28`（`:3356`）全部硬编码 | `[t3 §3.3/§8.8]` 怪物攻击判定来自 `.atk [hit info]` + `.ani` 帧框（t3 U5 待校准）；无硬编码半径依据 | 接 `.atk` 与 `.ani`；录屏校对 | P1 |

### 3.5 结算/评分/UI 帧/协议（详见 §5）

| # | Web 位置 | 当前实现 | PC 期望线索 | 验证建议 | 优先级 |
|---|---|---|---|---|---|
| RANK-01 | `dungeonEngine.ts:865-880`；`a12Client.ts:849-861`；`settlement.js:151-181` | 本地算 `rawScore`（数千~上万）写入偏移 12/24、`rankCode` 偏移 20；`zero(12)` 使 `raw[0]=0` | `[t3 §8.5 已实证]` A12 `1:49` 的 `body[0]`=0..100 实时评分，服务端 `lastA12Score = raw[0]` → Web 必为 0 → `buildA12PlayResult(0,…)` → `rankCode=30(F)`，评级/经验/难度解锁全错；服务端不读偏移 12 的分数。`1_49_SET_PLAY_RESULT.js` 文件头注释（偏移 12/20/24 旧布局）与 `settlement.js` 实现不一致；**t8 §2.3 仍按旧注释写成「≥22 字节」——两份逆向文档冲突时以 `settlement.js` 代码为准** | 按 `settlement.playResult` 改 `sendPlayResult`（首字节 0..100 实时分 + 统计字段，t3 §9.7）；t2 给实时分公式（`sub_444E20` 语义）；实机抓服务端日志 `评分/分数/a12(...)`（`settlement.js:272-275`）验证 | P0 |
| RANK-02 | `a12Client.ts` cls=0 无 case 34 | 不解析 `0:34 PLAY_RESULT`（rankByte/clearMs/timeBonus/rawScore） | `[t3 §8.6 已实证]` `settlement.js:240-242` 发 7 字节 `0:34`；`dungeonEngine.ts:488,929-941,4379+` 用本地 `computedRankIdx`；`clearMs/rankExp` 已从 0:35 读到但 rank 显示是本地值 | 加 0:34 解析并显示服务端 rankByte/timeBonus/rawScore；删/降级本地评级公式；录屏对结算画面 | P1 |
| RANK-03 | `dungeonEngine.ts:929-941` vs `settlement.js:94-120` | 本地实时评级公式/阈值另一套（6200/4600/3400/2400/1600/1000/550/220；结算 8000/6000/4500/3000）；`etc/ranksysteminfo.etc` 未读 | `[t3 §8.15]` `[rank grade]` 实值 99/97/95/81/76/71/66/61、`RANK_CODES` 105/95/85/70/55/45/40/35；**结算评级必须以服务端 0:34 为准**，本地实时分仅作 HUD 近似 | 从 `etc/ranksysteminfo.etc` 读表到客户端渲染（HUD 同源）；结算以 0:34 覆盖 | P1 |
| RANK-04 | `dungeonEngine.ts:882-905,993-1010`；`main.ts:3108-3115` | 1500ms 自动翻牌、1:73 回包不解析、按钮路径不校验 free/gold 状态 | `[脚本]` 1:73 回 `{1,u16 1,u16 0xFFFF*3}` + 3950ms 自动翻牌 + 60s 自动回城 | 实机抓 1:73/1:74 序列对照；加按钮路径校验 | P2 |
| RANK-05 | `dungeonEngine.ts:908-911`；`main.ts:1298-1299` | 复活后 `onModifyHpMp(hpMax,mpMax)` 满血；`invulnMs=2000`；进副本满血满蓝 | `[脚本]` 1:44 只回 `{1}`/`{0,err}`、0:32 复活广播；PC 复活血量/无敌待 t1 | 录屏对照复活后 HP/MP；查原版 0:32 处理 | P2 |
| RANK-06 | `dungeonEngine.ts:831-833`；`main.ts:3124-3127` | `setTimeout` 真实时间发 153 / 380ms 再发 16 | PC 用固定帧逻辑时间；`1:75` 回包未处理 | 改用逻辑 tick 计时器；处理 1:75 | P2 |

---

## 4. 协议覆盖矩阵（C2S / S2C）

### 4.1 C2S：服务端已实现 157 个 `scripts-ch12/channel/1_*.js`；Web `a12Client.ts` 发 45 个 id

**Web 发送（45）**：`1,4,5,6,7,8,9,15,16,17,19,20,21,24,25,27,28,30,31,33,34,35,36,37,38,40,42,43,44,45,46,47,48,49,72,73,74,75,83,97,98,99,142,144,153`
（其中 19/42/46/49/97 是换行 `sendCmd(\n  N` 形式，已按正则 `sendCmd\(\s*(\d+)` 复核）

**服务端已实现而 Web 从未发送（112，按功能分组）**——与 t8 `docs/reverse/protocol-boundary.md` §1/§3 同口径（157 − 45 = 112）；t8 的逐项字段/回包/回调与 **P0 47、P1 48、P2 及边界 17** 分级以该文档为准（t8 文档第 4–8 节标注「待续」，最终文件落盘后以最终版为规格）。本节分组用于快速索引，个别归类与 t8 略有差异（t8 把 2 SET_IP/227 UDP_CHARACTERISTIC 归组队、101 QUICK_JOIN_ROOM 归决斗、65 DEBUG_COMMAND 归 GM）：

| 分组 | 缺失的命令 id: 名称（`scripts-ch12/channel/1_*`） |
|---|---|
| 组队/队伍 | 2 SET_IP、10 REQ_PEER、11 RES_PEER、12 SET_PARTY_INFO、13 LEAVE_PARTY、14 WALKOUT_PARTY、131 CHANGE_HOST、227 UDP_CHARACTERISTIC（t8：P2 遥测/无 UDP） |
| 好友/黑名单/师徒/表情（社交） | 63 ADD_FRIEND、64 REMOVE_FRIEND、128 REGISTER_TO_BLACKLIST、129 DELETE_TO_BLACKLIST、130 REQUEST_BLACKLIST、79 REQUEST_MEMBER_ENTER、80 REQUEST_MEMBER_ENTER_REPLY、81 MEMBER_SECEDE、82 CALL_MEMBER_LIST、273 CHANGE_EMOTION |
| NPC/赠礼 | 241 GIVE_GIFT_TO_NPC |
| GM | 65 DEBUG_COMMAND |
| 公会 | 70 CALL_GUILD_MEMBERS、71 CALL_GUILD_CREATE_RIGHT、76 CALL_GUILD_LEVEL_UP、77 GUILD_INFO、79 REQUEST_MEMBER_ENTER、80 REQUEST_MEMBER_ENTER_REPLY、81 MEMBER_SECEDE、82 CALL_MEMBER_LIST、136 SET_SUB_GUILD_MASTER、149 CALL_GUILD_MEMBERS_NEXT、150 CALL_GUILD_ALL_MEMBERS、151 CALL_GUILD_ALL_MEMBERS_NEXT、161 CALL_GUILD_INVITE、162 REPLY_GUILD_INVITE、163 REQUEST_GUILD_SECEDE、164 NOTIFY_MESSAGE_TO_GUILD、165 GUILD_MASTER_DELEGATE、166 CHECK_GUILD_NAME_DOUBLE、167 CHECK_GUILD_ADDRESS_DOUBLE、168 OPEN_GUILD_CREATE_WINDOW |
| 交易/私店/拍卖 | 26 SET_TRADE_STATE、85 BUY_PRIVATE_STORE_ITEM、86 ENTER_PRIVATE_STORE、87 EXIT_PRIVATE_STORE、88 CREATE_PRIVATE_STORE、89 REMOVE_PRIVATE_STORE、90 COMPLETE_PRIVATE_STORE、192 AUCTION_ASK_AVERAGE_PRICE、193 AUCTION_REGIST_ITEM、194 AUCTION_REGIST_CANCEL、195 AUCTION_BIDDING、196 AUCTION_SEARCH_BY_ITEM_KEY、197 AUCTION_SEARCH_BY_NO_ITEM_KEY、198 AUCTION_MY_REGISTED_ITEM_INFO、199 AUCTION_MY_BIDDING_INFO、253 CREATE_DISJOINT_STORE、254 REQUEST_DISJOINT_ITEM、255 REPAIR_DISJOINT_MACHINE、259 UPGRADE_DISJOINT_MACHINE、260 ENTER_DISJOINT_STORE、261 CLOSE_DISJOINT_STORE |
| PVP（决斗） | 53 MAKE_PVP_ROOM、54 ENTER_PVP_ROOM、55 SET_PVP_SEAT_STATE、56 SET_PVP_READY_STATE、57 SET_PVP_TEAM_MODE、58 DIE_PVP_CHARACTER、59 PVP_TIME_OUT、60 END_PVP_RESULT、61 RES_PVP_RANK、62 SET_PVP_MAP_INDEX、101 QUICK_JOIN_ROOM |
| 副本/活动/特殊 | 50 DROP_ITEM、51 USE_EQUIP、169 DEATHTOWER_STAGE_COMMAND、204 DUNGEON_EVENT_STORY_PAUSE、274 DIE_BLOOD_MONSTER、277 BLOOD_ROUND_UI_PREPARE_FINISH、170 USE_BOOSTER_ITEM、297 LOADING_ACK |
| 物品/装备/强化/附魔/时装/商业 | 18 DELETE_ITEM、29 LOTTERY、32 USE_ETC_ITEM、67 BUY_CERASHOP_ITEM、68 A12_CASH_BUTTON_PROBE、84 MOD_ITEM_ATTR、102 COMPOUND_AVATAR、179 TRY_ENCHANT、214 USE_AVATAR_EMBLEM、215 DISJOINT_AVATAR、218 INVEST_ITEM_AMPLIFY_OPTION、219 ADD_AVATAR_SOCKET、220 GET_FREE_COIN、221 MULTI_BOX_LOTTERY、257 COMPOUND_ITEM_BY_EXPERT_JOB、258 GIVEUP_EXPERT_JOB、270 LEARN_EXPERT_RECIPE、286 REQUEST_ITEM_LOCK、287 REQUEST_ITEM_UNLOCK、288 REQUEST_ITEM_UNLOCK_CANCEL、290 ENCHANT_BY_BEAD、296 CHANGE_CHARAC_SLOT、305 SECRET_SHOP_BUY、351 CHANGE_SKILL_COMMAND、234 USE_VENDING_MACHINE、235 SAVE_KEY_BINDINGS_CN |
| 副职业/分解机 | 253 CREATE_DISJOINT_STORE、254 REQUEST_DISJOINT_ITEM、255 REPAIR_DISJOINT_MACHINE、257 COMPOUND_ITEM_BY_EXPERT_JOB、258 GIVEUP_EXPERT_JOB、259 UPGRADE_DISJOINT_MACHINE、260 ENTER_DISJOINT_STORE、261 CLOSE_DISJOINT_STORE、270 LEARN_EXPERT_RECIPE |
| 系统/遥测/设置/邮件 | 3 EXIT、39 TELEMETRY_39、41 TELEMETRY_41、127 A12_COMMAND_127、133 TELEMETRY_133、207 CLIENT_STATISTICS、210 SAVE_GAME_OPTION_1、211 SAVE_GAME_OPTION_2、298 MAILBOX_SEND_MULTI、299 QUERY_CHARAC_INFO_MAILBOX |

> 说明：上表中若干命令（如 2 SET_IP/3 EXIT/39/41/127/133/207/227）在 PC 端可能也只是遥测/无用；但对"行为一致/功能完整"必须列出，由 t8（protocol-analyst）给出哪些需补齐、哪些可豁免。Web 已实现界面但**不发送**对应包的例子：键位设置（235/211/210）、时装徽章（214/215/218/219）、强化相关（179/290）、私店/拍卖/交易/好友/公会/PVP 全部（界面也无）。`pvfPanels.ts:2453 renderKeybindsPanel` 只渲染不改键位。

### 4.2 S2C：Web 已处理通知（cls=0）

`1,2,5,6,12,13,14,19,21,22,23,24,27,28,29,30,31,32,33,35,36,37,38,39,53,97,99,136`
（`a12Client.ts:1230-1664`）

**服务端会发送但 Web 未处理/未正确使用（对照 `scripts-ch12/lib/proto.js` S2C 常量与各脚本 `s.notify/sendToRun/raw`）**：

| 通知 id | 来源（脚本） | 含义/影响 |
|---|---|---|
| 3 USER_STATE | proto.js:104 | 玩家在线状态（组队/社交界面依赖） |
| 4 STAMINA_TICK | proto.js:106；`stamina`/`dungeon` | 城镇虚弱定时恢复；Web 只处理 0:33 单次 stamina |
| 9、26 HOST_INFO | `dungeon.js:445,1389,1649` | 组队房主信息；Web 无组队，未处理 |
| 11 PARTY_IPINFO | proto.js:110 | 组队地址信息 |
| 34 PLAY_RESULT | `settlement.js:242` | **A12 结算评分/用时/时间奖励**——Web 用本地分显示 |
| 50（championMarks） | `combat.js:84` | 击杀精英/标记；未处理 |
| 176 COMIC_CUT | proto.js:135（CN） | 漫画开关 |
| 187 GAME_OPTION | proto.js:136 | 游戏选项/键位设置下发——Web 未处理，设置不加载 |
| 224/225 ALTAR START_MAP | `altar.js:19,124`；`dungeon.js:1541` 注释"0:225 is Altar START_MAP" | 祭坛/特殊副本进入；Web 未处理（普通副本 0:225 不发） |
| 183 STORY_PAUSE | `combat.js:246-256` | 剧情暂停；Web 未处理 |
| 252 GM_AUTH | proto.js:137 | GM 鉴权 |
| 270 ITEM_LOCK_LIST | proto.js:138 | 物品锁列表 |
| 0:30 FINISH_LOADING（**已处理但无效**） | `dungeon.js:1582`；`a12Client.ts:1520-1522` | 有 `case 30` 回调 `onDungeonPlayStart`，但只置 `playStarted=true`，**`playStarted` 未被任何逻辑读取**（`dungeonEngine.ts:438`）；0:30 的载荷 `{u32 0}` 未消费 |
| 0:7 / 0:8（组队/交易/决斗邀请与应答）、0:9/0:10/0:15/0:16/0:17/0:18/0:41..0:49/0:54..0:56/0:59/0:65/0:70/0:71/0:81..0:83/0:139/0:152/0:153/0:159..0:162/0:183/0:197/0:219..0:233/0:270 等 | t8 `protocol-boundary.md` §3 各表下行补全 | 全部缺失（组队/公会/交易/私店/拍卖/PVP/好友/分解机/物品锁等）；补齐清单与字段见 t8 §3，本轮不重复展开 |

### 4.3 请求-响应配对缺口

- `markRpcPending` 未清理的：`sendMoveMap`(48)→无 1:48 处理；`sendGiveupGame`(45)→无 1:45；`sendEplpCommand(1,x)`(75)→无 1:75；`sendSortItem`(mark 1013) 依赖 0:13/0:14 到达才清（`:1396`）；`sendFinishLoading`(40) 未 mark 也未处理 1:40；`sendDieMonster`(42)/`sendGetItem`(46)/`sendPlayResult`(49)/`sendUseStackable`(47, 未 mark 但无 1:47 处理)/`sendChangeArea`(38, 无回包)/`sendStartGame`(15, 处理了 ok 分支但错误码 0x15/0x16 细节见 `:980-986`)、`sendUpgradeItem`(83 处理了)、`sendDisjointItem`(28 处理了)…→ 结果：光标转圈 `isWaitingNetwork()` 可能空转 4.5s（`:469-475` 超时）；功能大多仍能靠 0:xx 通知驱动。
- `sendSelectCard` 的 1:74 回包只在 `ok` 分支解析卡位（`:1153-1179`），`recCnt` 的 0/1/2 布局与 `settlement.js` 的 `sendCardState` 是否一致待 t8 核对。

---

## 5. 硬编码清单（换 PVF / 版本化 / 数据驱动的直接障碍）

> 按"必须外置为版本配置/数据表"的程度排序。

### 5.1 协议/密钥/版本相关
- `a12Client.ts:7` `A12_KEY`（`7:;:78675;51;385`）；`:8` `ZERO_KEY`；`proto.js:282-283` 的 A5 key `0214799992158780` 未在 Web 端实现/切换。
- `a12Client.ts:436-445` 频道中文名硬编码（ch11/12/21/31）。
- `pvfWorker.ts:79,96` OPFS/IDB 名称 `dnf-a12-pvf-opfs-v1` / `dnf-a12-pvf-idb-v1`；`:213-215` `/api/update/file?path=`；`:296,378,501` 硬编码 `script.pvf`/`audio.xml`/`string.lst` 路径；`:517-528` 字符串表预载关键字；`:246` 初始化短路。
- `pvfFormat.ts:98-106 NPK_NAME_KEY`；`:129-357` `.ani` 二进制布局与 property tag 表（含 `Math.max(16, delay)` 与未知 tag 中断）；`:447-570` NIMG 仅 v1/v2/v4。
- `pvfCatalog.ts:369-475` `JOB_CONFIG`/`GROWTYPE_EQU_BY_JOB`/`AVATAR_DEFAULT_PARTS`；`:479-527 PVF_QUEST_NPC_IDS`；`:1533-1542 skill lst 文件名`；`:1865-1902 preloadCombatMotions`；`:1966-1975 headHeightByJob`；`:2582` 默认 minimap `map/minimap/act1.img`。
- `pvfWorker.ts:367` 路径 CP949 解码 + `:496-498` `.chn.`→GBK：编码依赖 A12 国服资源命名。

### 5.2 玩法/数值硬编码（Web 运行时，非数据驱动）
- 物理：`dungeonEngine.ts:1103-1116`（跳跃/重力/后跳）、`:1189-1191`（速度/缩放）、`:3279-3289`（击退/浮空/weightScale）、`:3305-3306,3342`（硬直/down 620ms）、`:3320,3323-3325`（怪重力/反弹）、`:1041`（掉落重力）、`:3361`（受击无敌 650）、`:911`（复活无敌 2000）、`:2363,2442`（抓取无敌）；`main.ts:1994-1996`（城镇速度）。
- 战斗：`dungeonEngine.ts:3223-3225`（暴击 28%/1.5/±8%/背击 1.08）、`:3252-3257`（感电 8s 0.24×/冰冻 3.5s/眩晕 2.4s）、`:1308,1519-1520,1518,1526`（攻/技能倍率/buff 1.26/35s）；`main.ts:3153-3154`（攻/魔攻公式）；`dungeonEngine.ts:3357`（怪伤害 `(12+lv×4.5)×(1+diff×0.25)`）；`:751-756`（怪物 HP 公式）；`:3373`（AI 冷却抖动 0.75..1.1）；`:3390-3393`（怪物速度 /260、boss×1.2、Y×0.65）、`:3382-3384`（范围和警觉 160/62、|dy|≤28）；`:3351,3356`（命中 220ms、pz<28）；`:3071,2985`（投射物命中半径）；`:752-753`（难度倍率 0.35/3.8/1.85/1.35）；`:3391`。
- 技能时序/数值：`dungeonEngine.ts:1251-1303`（子弹速度/射程/穿透）、`:1337-1347`（冲攻盒）、`:1357-1386`（空射）、`:1422-1432`（连段倍率/345ms 等）、`:1503-1504`（MP 缺省/冷却夹取）、`:1558-2090`（各技能 15+ 组参数：倍率 2.25/0.44/0.36/0.28/2.15/3.1/3.45/0.92/2.1/0.42/1.55/1.45/1.85/1.75/1.21/1.6 等、`maxHoldMs` 310/240/560/600/2000/1350/560/220/520/560/2200/1150/280/320/440 等、`tickInterval` 170/220/95/92/145/240、`reach` 290/410、`travelTicks` 24+3s、`fullChargeMs` 600/800/450 等）。
- 冷却/MP/回复：`dungeonEngine.ts:1084-1097`（消耗品 35% HP/MP 本地立即回）、`:1503-1512`（施法本地扣 MP/设冷却）、`:1095` 哥布林？不（ignore）。
- 评分：`dungeonEngine.ts:868-878`（`rawScore` 公式/阈值/rankCode）、`:929-941`（实时评级 9 档阈值）。
- 城镇/渲染：`main.ts:1534-1565`（传送门/公会大厅 (-2,-2)→8/4 硬编码）、`:1519` 冷却 45/60 等；`dungeonEngine.ts:41-52`（UI img 路径）、`:39`（DIFF_LABELS）、`:55-226`（GUNNER_COMBAT_ANIS 约 170 条 .ani 路径）、`:3902`（dash 动画 ×1.55）、`main.ts:3784`（城镇 dash ×1.55）、`main.ts:142-197`（UI 文案/帧号）；`audio.ts:29-37`（0.65/0.28 音量固定）。
- `dungeonEngine.ts:953-956`（Lv≥25/18 自带技能）；`:493-455`? 不。

### 5.3 服务端/客户端数据契约相关（供 t8/t6）
- `1:49` 布局（`1_49_SET_PLAY_RESULT.js` 头注释：偏移 12 u32 队伍分、偏移 20 u16 评分码 30..105、偏移 24 u32 个人分；`settlement.playResult` 实际用 `raw[0]` 0..100；Web 发 `zero(12)+u32+zero(4)+u16+u16+u32`）——**需三方（服务端脚本作者/Web/PC 二进制）对齐**，见 RANK-01。
- 0:35 `CLEAR_REWARD` 解析（`a12Client.ts:1538-1573`）字段错位风险：`itemCnt=r.u8()` 实际是服务端 `free.itemId>0` 的 1/0 标志；因服务端条目固定 15 字节，`skip(15)` 恰好对齐（`:1544-1545`）；`goldCardCost`、`skip(8)`、`clearMs` 与 `settlement.js:250-270` 一致（当前靠巧合）。换服务端版本随时错位 → 应显式按服务端字段解析，见 W-…。
- 0:37 `EXP_UP`、0:39、0:13/14 tab 布局、0:2 mode1 偏移（与 `charstats.js` 当前一致）——建议 t8 统一导出"下行布局 golden"。
- 帧 CRC：`a12Client.ts:619-623` 与 `FrameDecoders.java:80-84` 的长度差（见 §2.4）——`verify-checksum:false` 时被掩盖。

### 5.4 版本 profile 契约（t6 已落盘；Web 尚未实现）

来源：`docs/design/versioned-pvf-schema.md`、`docs/design/schemas/version-profile.schema.json`、`docs/design/examples/{a12-baseline,a5-draft,fallback-policy,pvf-fields-a12}.json`、`docs/design/tools/validate-profile.mjs`。t6 报告两个 profile 经 `node tools/validate-profile.mjs` 校验 PASS（exit 0）。

- **契约**：schema `dnf/version-profile/1`（示例文件 `schemaVersion: 1`）；一个版本 = 一个 profile，以服务端 `client_versions.code`（`ch12`/`ch5`/未来自定义）为主键，以内容指纹（`manifest.version` + `Script.pvf` sha256/size/头字段 + 主程序 exe sha256 + `etc/etcparameter.etc` `scriptVersion`）校验。
- **四层数据归属（与本文 §1/§2 审计一致）**：
  1. `pvf`（L1）：PVF 数据字段与规则参数（`.chr/.atk/.mob/.skl/.ani/.dgn/.map/etc`）；`[move speed]`/`[jump power]`/`[level info]`/`[hit recovery max]`/`[damage fomula constant]` 等 PVF 数据与规则文件。
  2. `engine`（L2）：`DNF.exe` 硬编码常量与公式参数（A12 baseline：movement 走 143/119/114/95、跑 286/238/136/114、`airYDivisor:2`、`dashJumpX:286`、`speedRateScale:0.001`、`speedRateMax:1.0`、`gravity:1500`、`hit.recoveryMax pve:2000/pvp:3000`；`jumpVzFromPvf:true` 待 t4 校准）。**这些常量不随 PVF 变**；换主程序时不得继承 A12 常量。
  3. `assets`（L3）：清单 API、NPK 根与优先级、`audio.xml` 指纹、IMG 容器参数、可选目录、编码（`pvf.encoding` 默认 cp949/本地化 gbk，标记 `.chn.`）。
  4. `authority`（L4）：服务端权威数据（掉落/经验/疲劳/任务/背包/商业/邮件/交易/拍卖/组队/公会/决斗/选角初始化顺序等，t8 §2.1）；客户端只做表现层预测。
- **A5 draft 现状**：`examples/a5-draft.profile.json` 的 `status: draft`、`detect.pvf: null`、`engine: null`、`audioIndex`/`cmdKey` 等为 `null`；**禁止拿 A12 的行走/重力/受击/协议常量冒充 A5 事实**；无匹配或 `engine=null` 时按 `fallbackPolicy: pvf-only` 降级并显式告警、禁用依赖引擎常量的玩法。当前 `game-files/ch5`、`game-files/client` 不存在（t6 §14.5）→ A5 资源未落盘。
- **已知缺口与待验证（t6 §14）**：
  - `tools/ani_parser.py` 的 `.ani` 标签解释与运行时 `pvfFormat.ts` **不一致**（0x07、0x08、0x09、0x0B、0x10 等含义相反/不同），且覆盖率约 59%（69,618/117,679 条目）；A12 运行时以 `pvfFormat.ts` 为准，t5 补齐前不要把 `ani.json` 当引擎事实，需要交叉验证（本文 §2.6 已列运行时解析问题：未知 tag 中断、`[DELAY]` 夹到 ≥16ms、`[PLAY SOUND]` 不播、`graphicEffect` 5/6 负载为推测）。
  - 公开 API 不返回激活版本 code：`/api/portal/status` 只有 `manifestVersion/totalFiles/totalSize/channels`（t6 §3/§13/§14.4）；Web 无法直接得知当前是 ch12 还是 ch5，短期只能按指纹匹配，长期需服务端补 `clientVersion`。
  - PVF 被服务端编辑（`docs/PVF_EDITING.md`）后 sha 漂移：drift 处理依赖 D2 实现结构校验；否则 A12 profile 每次 PVF 编辑后失配。
  - 硬编码集合如 `PVF_QUEST_NPC_IDS`（`pvfCatalog.ts:479-527`）换 PVF 必漂移，t6 标为 must-fix（改为从 `quest/quest.lst` 派生）。
- **Web 现状与契约的差距**：Web 全仓不加载任何 profile；`pvfWorker.ts` 用固定 `/api/update/manifest` + OPFS 根 `dnf-a12-pvf-opfs-v1`、`pvfFormat.ts` 固定 A12 `.ani`/IMG 表、`a12Client.ts` 固定 A12 key；没有任何指纹→profile→`fallbackPolicy` 的匹配/降级/告警逻辑。按 t6 §3 的实测盘点，Web 的版本化缺口与本文 §5.1/§5.2/§5.3 重合。

---

## 6. 优先级清单（建议实施顺序）

**P0（先修/先验证，决定"行为一致"）**
1. 决定运行时内核：让浏览器真正使用 `core/sim`（把 TS 战斗迁入/接通 wasm step）**或**承认两套实现并以 TS 为唯一运行时、把 Go 内核降级为"物理基准生成器"。无论选哪条，**必须消除当前"golden 对拍 ≠ 浏览器行为"的断层**（§1.2）。
2. 物理数据驱动化：143/119/114/95、286/238/136/114、空中 Y 减半/前冲跳、重力 −1500、起跳初速（待 t4）、`moveSpeed/1000` 缩放（PHYS-01..04）。
3. hitstop/硬直/击退：统一 hitstop 来源（`.atk`/t1 结果）、冻结范围（HS-01..03）；接入 `hitDelay`/`exeKnockbackAccel`/起身无敌（PHYS-05/06）。
4. 命中判定接入 `.ani` attack/damage box + 受击框（HIT-01/02/03）；接入 `.skl/.atk` 数据（HIT-05/06）。
5. 伤害/随机公式替换为 t2 产出并可 seed 化（HIT-04/05）。
6. 可破坏物上报 1:42 `isObject=true`（AI-04）；结算 `1:49`/`0:34` 契约对齐并实机验证（RANK-01/02）。
7. 怪物 HP/AI 数据化（AI-01/02）：`.ai`/`[think]` 解释器 + `.mob` 字段 + `.atk`/`.ani` 攻击框（t3 §9）。
8. 0:29 解析重写（AI-03/08/09）：重访 8 字节保留本地状态、首访对象条目（可破坏物掉落）、`kindOrRole`（role 0..3 / 3=Boss / APC kind 5..8）、按 `spawnIndex` 索引 `.map [monster]`（t3 §8.7/8.10/8.11/8.12）；`[greed]` 与 `.map [greed]`/`[boss map] -1 -1`（AI-07）。

**P1（功能/覆盖/数据驱动）**
- 技能全职业与数据化（HIT-07/09）；状态异常数据（HIT-10）。
- 协议补齐清单由 t8 定稿后按优先级实现（组队/公会/交易/拍卖/PVP/私店/强化附魔/时装徽章/键位选项/死亡之塔等，§4.1）；S2C 缺失项（§4.2）至少 0:34、0:26、0:11、0:4、0:50、0:187。
- 版本配置层：从服务端 manifest/版本接口注入 A12/A5 差异（密钥、PVF 结构、职业/技能表、资源编码）；`pvfWorker` 目录名与缓存版本化（§5.1）。
- 落地 t6 版本 profile 契约 `dnf/version-profile/1`（§5.4）：指纹匹配（API 暂无激活 code 时）、`pvf-only` 降级与告警、禁止继承 A5 的 A12 常量；ANI 运行时标签以 `pvfFormat.ts` 为准并与 t5 交叉验证。
- 修复 `sampleAniFrame` 非 loop 回绕（§2.5）；`.ani` 未知 tag 中断与 `[DELAY]` 最小 16ms（§2.6）。
- 掉落物位置/0:38 字段核对（AI-05）；出生点/seed/pathgate（AI-03）；房间多矩形（AI-07）。
- E2E/类型检查/单测骨架（§7）。
- 补齐 t8 §3 中 P1/P2 的协议（组队/公会/交易/拍卖/PVP/私店等的后续批次与遥测兼容）。

**P2（细节/表现层/健壮性）**
- 城镇/副本常量统一后可再微调（PHYS-07/08）；动画时钟与冻结帧（HS-04）；评分 UI（RANK-03/04/05/06）；音频/设置；`pending` RPC 清理；`setTimeout` 换逻辑时钟；UI 硬编码坐标/帧号（属还原度，另项）。

---

## 7. 测试基线与已验证缺口

- `web-client/package.json`：仅 `dev/build/preview/test:wasm`；无 `tsc --noEmit`、无 vitest/jest、
  无浏览器自动化依赖。`tests/` 仅 `core.json` + 4 个 golden JSONL。
- `tools/wasm_diff_runner.mjs`：用 `tests/core.json` 调 `DnfCore.init` + `replayGolden`，覆盖 4 个场景（01 移动/冲刺/转身 240 帧；02 跳跃/空中 180；03 连招缓冲取消 180；04 命中/hitstop/浮空 300），**只校验 Go native vs wasm 一致性**。
- `core/cmd/golden/main.go:30-31` 默认读 `../../public/assets/packs/core.json`——当前 `web-client/public/` 下只有 `wasm/core.wasm` 与 `wasm/wasm_exec.js`，**该文件不存在**；如需跑 `golden.exe`/`diff_runner.exe` 要显式传 `tests/core.json`。
- `core.wasm` 实际 `5,010,497` 字节（`public/wasm`、`dist/wasm` 一致），`04_diff_report.md` 写 `4,472,067` → 文档与产物已不符。
- 静态审计已确认（本任务"已验证"范围）：
  - `this.core` 仅 `main.ts:398/399` 赋值与传参；`DnfCoreWasm.init/step/reset/snapshot/replayGolden` 在 `src` 中 0 调用点；
  - `attackBoxes/damageBoxes` 在 `src` 中仅 `pvfFormat.ts` 解析处出现（无战斗消费）；
  - `getSkillLevelRow`/`peekPvfAtk`/`loadPvfAtk` 无调用方；`loadSkillCombatSpec` 唯一调用 `dungeonEngine.ts:1501` 且 `void`（不取返回值）；
  - `sendDieMonster` 唯一调用 `dungeonEngine.ts:3297`，`isObject` 恒 `false`；
  - `cls=0` switch 无 case 34（`a12Client.ts` 只有 `id===34` 在 cls=1 quest 分支 `:1094`）；
- 服务端 `scripts-ch12/channel` 157 个 C2S 脚本 vs Web `sendCmd` 45 个 id，差集 112（§4.1；与 t8 §1 统计一致）。
- 0:29 重访分支：`dungeon.js:228-231` 在 `revisit=true` 时只写 8 字节（`u8 x,u8 y,u32 12345,u8 hell,u8 0`），`a12Client.ts:1497-1517` 无分支、按首访 12+14N 读；`dungeonEngine.ts:657-670` 每包清空本地状态（t3 §8.11/§6.3 实证）。
- 0:29 角色/kind：`dungeon.js:242-244` 写 `m.kind !== undefined ? m.kind : m.role`；服务端 `role` 只有 0..3（3=Boss）、APC kind 5..8（t3 §8.7）；Web `dungeonEngine.ts:727-728` 用 `role>=4` 判 Boss（错误）。
- `.map [greed]`（capableGateMask）与 `.dgn [boss map] -1 -1`：Web `pvfCatalog.ts:1096-1107,2642-2671` 未解析 `.map [greed]`/`[type] [boss]`；`bossRooms` 只收集了坐标，`-1 -1` 语义与多候选配对未处理（t3 §3.4/§6.4）。
- t3 已落盘产物：`docs/reverse/monster-dungeon-ai.md`（76,938 字节，§8 为 Web 逐项比对 8.1–8.15、§9 可执行规格、§10 不确定项 U1–U10）、`analysis/ida/monster_ai_params.json`、`analysis/ida/dungeon_map_params.json`、`analysis/ida/_ai_probe/*.c`、`analysis/ida/{ai_probe_summary.json,rtti_probe.py,pvf_mob_probe.py,pvf_mob_stats.py,pvf_dgn_map_probe.py,xref_u16_probe.py,resolve_ai_strings.py,ai_probe_ida.py}`。
- t6 已落盘产物（`docs/design/`）：`versioned-pvf-schema.md`、`schemas/version-profile.schema.json`、`examples/{a12-baseline,a5-draft,fallback-policy,pvf-fields-a12}.json`、`tools/validate-profile.mjs`；校验命令 `node docs/design/tools/validate-profile.mjs` 对 A12 baseline 与 A5 draft 均 PASS（exit 0，t6 报告）。
- t8 已落盘（截至审计时点）：`docs/reverse/protocol-boundary.md` 43,256 字节（§1 统计、§2 权威边界、§3 缺失协议 112 项全量；**文末标注「第 4–8 节待续」**——最终文件以落盘后的完整版为准；t8 §2.3 对 1:49 的「≥22 字节/偏移 12/20/24」描述与 t3 §8.5 及 `settlement.js:151-181` 代码冲突，需在 t8 最终版校正/互相引用）。

**尚需运行/实机验证（不在本任务范围，列入 t9/t14/t17/t18 等）**：
- 浏览器实机：`/webplay/` 登录→选角→城镇→副本→击杀→Boss→结算→翻牌→回城 全链路；抓 WS 帧（尤其 1:49 body hex、0:35/0:34、0:38 掉落的 21 字节、0:29 mob 行）。
- 服务端 `logs/server.log` 的 `通关结算 … 评分 … 分数 … a12(...)`（`settlement.js:272`）验证 RANK-01。
- 录屏逐帧量 PC 的行走/冲刺/斜向/跳跃/受击/硬直/hitstop 数值（t4 已在进行）。
- 按 t3 §8 的 8.5/8.6/8.7/8.11（t3 §10 U10 原文）优先在浏览器实机验证：1:49 首字节、0:34 解析、role=3、0:29 重访 8 字节；t3 全部 Web 结论来自静态阅读，尚无浏览器实跑。
- `npm run build`/`npx tsc --noEmit` 当前无脚本（尚未验证是否通过）。
- golden：`diff_runner.exe tests/core.json web-client/tests/golden`（native）与 `node tools/wasm_diff_runner.mjs`（wasm）——本次未运行。

---

## 8. 建议的验证方法（供后续任务采用）

1. **协议抓包/日志对照**：在 `settlement.js:272` 日志与 `combat.js` 掉落日志旁，用 `tcpdump`/浏览器 DevTools WS 抓 Web 上行 `1:49`、`1:42`、`1:73/1:74` 的明文 body（`a12Decrypt` 后），对照 `proto.js` 字段表建"golden 包"测试（`packet golden` 可加进 `tests/`）。
2. **物理数值对拍**：把 `sim.go` 作为"PC 常数基准"生成器（非运行时），给 TS 实现加可导出 snapshot（位置/速度/z/hitstop 剩余），用同一输入序列（`tests/golden/*.jsonl` 的 input 向量）比较 TS vs Go 的逐帧结果；同时把 `sim.go` 的硬编码 95/115/165、4/4/7、3.6/1.58/300 标注为"待 t2/t4 替换"，避免误把对拍当成 PC 一致。
3. **数据驱动单测**：以 `tests/core.json` 的 `swordman`/`goblin` 为样本，测试 `loadSkillCombatSpec`/`loadPvfAtk`/`loadMonsterDef` → 战斗参数（伤害/冷却/MP/击退）的映射；再引入第二个 `.chr`/`.skl`/`.atk`/ch5 样本做换 PVF 回归；按 t3 §9 增 `.ai`/`[think]`/`.dgn`/`.map` 单测，按 t6 §11 用 `validate-profile.mjs` 校验 profile。
4. **浏览器 E2E**：Playwright/Chromium headless 打开 `http://127.0.0.1:8080/webplay/`，截图 + Canvas 像素/`window` 暴露的调试状态（或加只读 instrumentation）验证：城镇移动速度、副本移动/跳跃、命中、伤害文本、胜负结算；对比录屏。
5. **静态守卫**：CI 加 grep 规则禁止新增 `Math.random` 到战斗逻辑（改用 seeded RNG）、禁止新增未来源物理常量（必须来自 `engine-config`/数据表）。
6. **服务端契约**：`1:49` 已由 t3 §8.5 实证为 Web 错发旧布局（服务端按 `raw[0]` 0..100 采信）——用一次实机 Boss 流程观测 `settlement.js` 的 `b0/hex/评分` 日志做回归断言；`sendPlayResult` 首字节改为实时分（`lib/settlement.js:151-181`），并提醒 t8 文档校正 §2.3 的旧描述。
7. **版本契约校验**：Web 加 profile 加载器后，用 t6 的 `validate-profile.mjs` 与 `fallback-policy.json` 矩阵做单测：A12 baseline 命中、A5 draft `engine=null` → `pvf-only` 告警、缺失字段回退、PVF sha 漂移。

---

## 9. 附：证据索引与引用来源

- 源码：`web-client/src/{main.ts,dungeonEngine.ts,input.ts,a12Client.ts,pvfCatalog.ts,pvfFormat.ts,pvfWorker.ts,pvfPanels.ts,pvfTooltip.ts,resourceManager.ts,audio.ts,glRenderer.ts,types.ts}`；
  `web-client/core/sim/{sim.go,data.go}`、`web-client/core/cmd/{golden,diff_runner,wasm}/main.go`；
  `web-client/tools/wasm_diff_runner.mjs`；`web-client/tests/core.json`、`web-client/tests/golden/*.jsonl`；
  `web-client/package.json`、`web-client/vite.config.ts`（开发代理指向 `192.168.1.25:8080`/`127.0.0.1:8090`，与 AGENTS.md 当前 `8080` 不一致，属遗留）。
- 服务端（只读对照）：`src/main/resources/scripts-ch12/lib/{proto.js,combat.js,settlement.js,dungeon.js,charstats.js}`；`scripts-ch12/channel/1_*.js`（157 个）；`src/main/java/com/dnfcn/server/net/FrameDecoders.java`、`update/GameFileService.java`、`web/LauncherController.java`；`application.yml:68 verify-checksum:false`；`DnfProperties.java:76`。
- 逆向/既有文档：`analysis/ida/KEY_FUNCTIONS.md`（§3 常量/公式）、`analysis/ida/006ED340_gravity_simple.c`、`analysis/ida/01FB4D77_tvmp_jump_vz.c`、`web-client/docs/00_audit_report.md`、`04_diff_report.md`、`05_vm_resolution.md`。
- t3 实证（2027-01-01 并入本文）：`docs/reverse/monster-dungeon-ai.md` §2/§3.4/§4/§5/§6/§8.1–8.15/§9/§10；`analysis/ida/monster_ai_params.json`、`analysis/ida/dungeon_map_params.json`、`analysis/ida/_ai_probe/*.c`。本文据此更新 §0-9/13/14/15、AI-01..AI-10、RANK-01..03、§2.4 的 0:29/kindOrRole 条目。
- t6 实证（2027-01-01 并入本文）：`docs/design/versioned-pvf-schema.md` §0/§3/§4/§6/§13/§14、`examples/{a12-baseline,a5-draft,fallback-policy}.json`、`schemas/version-profile.schema.json`、`tools/validate-profile.mjs`。本文据此新增 §5.4。
- t8 实证（2027-01-01 并入本文）：`docs/reverse/protocol-boundary.md` §1（157/45/112）、§2（权威边界）、§3（112 项清单与 P0 47/P1 48/P2 17）；§4–8 待续，最终版以落盘文件为准。本文 §4.1 的分组/优先级以 t8 为准并保留按功能索引；1:49 描述冲突见 RANK-01。
- 追加核对（本次）：`web-client/src/a12Client.ts` cls=0 switch 无 `case 34`；`main.ts` 中 `this.core` 仅两处；`send*` 调用点全量 grep（见 §4.1 列表）；`DnfCoreWasm.init/step` 在 `src` 无调用点。

<!-- 备注：本文件为 t7 审计快照（2027-01-01）。t3（monster-dungeon-ai.md）、t6（versioned-pvf-schema.md）、t8（protocol-boundary.md，部分落盘）的已实证结论已并入 §0/§2.4/§3.4/§3.5/§4/§5.4/§6/§7/§8/§9。t1/t2/t4/t5 的结论落地后，§3 的「待验」项与优先级需在 t10/t11 复核更新。 -->
