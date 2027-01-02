# t20 最终集成与验证报告

> 状态：t20（integrator）attempt 2 完成稿，2027-01-01 09:50（Asia/Shanghai）。
> 基线：HEAD `c25029d`（未提交，工作区含本轮全部改造）。范围：`web-client/**`、`docs/integration/**`；未改 `src/main/java`、`webui`、`launcher`。
> 证据目录：`analysis/e2e-run2/**`（t20 新证据，不覆盖 t18 的 `analysis/e2e/**`）、`web-client/tests-integration/**`、`web-client/tests/baseline/artifacts/t20-*.json`、`web-client/scripts/acceptance/artifacts/*.json`。

## 1. 结论摘要

- **A12 集成完成**：线 A（物理/判定，t41→t46 修复、t47 复审 pass）、线 B（数据/版本配置/技能/怪物 AI，t37→t38 pass）、协议层（t21/t22→t35、t39 修复；t36、t40 复审 pass）已合并进 `/webplay/` 主循环并重建 dist。
- **D1（0:29 重访 8 字节）已修复，真实浏览器复测通过**：`d1-status.mjs verdict=passed`（协议层、引擎层、3/3 回归用例、真实 E2E 产物全部满足）。
- **ROOM-02 完整范围已落地**（首访对象条目、hellEnabled、mode=2 首访、重访保留本地状态、spawnIndex 索引 `[monster]`、role===3 Boss、可破坏物 1:42 isObject=true+预生成掉落）；`room02-status.mjs` 当前输出 `partial (1/7)`——D1 为 passed，其余 6 项脚本判定为“已落地但缺自动化验收”（这些验收用例已加入 `tests-integration`，但该脚本的判定逻辑不读取 `tests-integration`；按归属不修改脚本，交 t43 按最终字节更新判定，见 §6）。
- **A12 浏览器 E2E**：登录→频道→选角→城镇→地下城选择→进入洛兰→清怪→换房 (1,0)→**重访 (0,0) 正常渲染不再卡死**；协议 UI 面板（HUD 社区菜单→队伍信息）实际渲染并可 Esc 关闭。**Boss 房→0:35 结算→4 卡翻牌未达成**（如实记录，见 §5）。
- **真实 ch5 被 t23 资源缺失阻塞**：t24/t25/t29/t30/t31/t32 未执行/未通过；本轮只预留版本 profile/transport 接口与 A5 draft 拒绝路径（`pvf-only` 遮罩），**未把 A12 当 ch5**。
- 最终全量验证：`npm ci` / `npx tsc --noEmit` / `npm run build` / `npm run test:wasm`（5 files / 1140 frames / 0 diff）、`run-acceptance.mjs`（13/13 suites，258/258 tests）、`baseline.mjs --skip-browser`（5 passed / 0 failed / 2 skipped）均 exit 0。

## 2. 本轮改动概览（t20 集成改动，均有源码/构建证据）

| 文件 | 改动 |
|---|---|
| `web-client/src/a12Client.ts` | 新增 `DungeonRoomObject` 类型与 `A12Callbacks.onDungeonRoomRevisit?: (room:{x,y,hellDifficulty}) => void`（L323）。`case 29`（L1413）重写：读 `x,y,seed,hellDifficulty,mode(u8)`；**仅当 `mode===0` 或 `remaining()<4` 走重访回调**（不读 mapId/mobCnt）；首访行为不变（`cleared = mode===2`），并解析首访尾部的 `objCount + N×(binding,uid,itemId,addInfo,dur,upg,upgVal)` 与 `hellEnabled`；`monsters` 元素保持 `{spawnIndex,objId,monsterId,level,role}` 五字段形状（不破坏 test-engineer 的 deepEqual 断言）。 |
| `web-client/src/dungeonEngine.ts` | 新增 `isBossRole()`（role 3/4，L266）；`setVersionProfile()`（L640）；`roomStates/mapIdByCoord/mapLoadError/warnedCombat` 字段；`onDungeonInfo` 清理缓存；`saveRoomSnapshot()`（L786）、`placePlayerAtRoomEntry()`（L803）、`bindRoomObjectDrops()`（L835）；`onDungeonRoom` 重写（切房前快照旧房间、首访按 `spawnIndex` 索引 `map.pvfMonsters`、`isBoss = sp.role===3 || boss 房末位`、`computeMonsterMaxHp`、绑定对象掉落到 `breakables`、写入新房间快照；地图 null 时置 `mapLoadError`）；**新增 `onDungeonRoomRevisit()`（L1055）**：恢复该坐标自己的快照（map/monsters/breakables/drops/targetMonster）、只更新坐标/进入位置/相机、清瞬态、重置门冷却、照常 `sendFinishLoading()`（1:40），**绝不调用 `loadDungeonRoomMap(0)`**；快照缺失记录 warning 不卡死。线 B 接线：技能 MP/CD `resolveMpCost/resolveCooldown`（L1932/1940）、技能倍率 `resolveSkillMultiplierFromLevelInfo`、伤害 `computeDamage`（L3846，替换 0.28 暴击/0.92~1.08 浮动）、怪物伤害 `computeMonsterAttackDamage`（L4097）、怪物 AI `decideMonsterAction`（L4062/L4125）、`warnOnce/warnCombatOnce` 去重告警；破坏物 `onBreakableDestroyed()`（L3661）发 `sendDieMonster(poId, actorId, true)`（1:42 isObject=true）并在本地生成绑定掉落；渲染 `role>=4` 10 处统一改 `isBossRole()`；`renderDungeonWorld` 的 `!map` 分支在 `mapLoadError` 时显示明确错误文案而非永久加载提示。 |
| `web-client/src/pvfCatalog.ts` | `MapBreakableDef.specialBinding?`；`[special passive object]` 按服务端 `drops.js mapSpecialObjects` 的同一 token 规则解析（仅带 `[item]` 动作的条目自增 binding），给 `breakables` 带 `specialBinding`。 |
| `web-client/src/resourceManager.ts` | `init(onProgress?, opts?:{profileId?})` 向 pvfWorker 传 `profileId`；新增 `profileId/version(VersionResolution\|null)/manifestFromCache` 公开字段。 |
| `web-client/src/main.ts` | 版本 profile 接线：`versionProfile = findBuiltinProfile(profileId)` + `dungeon.setVersionProfile(...)`（L514）；`res.init(...,{profileId})` 后消费 `res.version`（rejected/pvf-only/!engineConstantsAllowed → `showVersionReject` 并 return，L519-529）；`etc/ranksysteminfo.etc` → `setPlayResultRankConfig(parseA12RankConfig(text))`（L536，失败保留默认表）；`onDungeonRoomRevisit` 回调（L1452）；`protocolUi` 挂载：`mountProtocolUi()`（L1633，init 传 client/toast/prompt=window.prompt/getters/bagItems/sendMoveItem/onPanelVisibilityChange）、`unmountProtocolUi()`（回登录/断连/回选角）、进城镇 `onSelectResult` 重新 init（幂等）、`fixedStep` 面板打开时接管 Esc/点击防穿透、未开面板时点击先给邀请横幅（L1866/1870/1930）、`render()` 中 `protocolUi.render(...)`（L3548）、HUD 入口 `gmenu:pvp/auction/prof`、`gmenu:comm:队伍信息/好友/黑名单/师徒/公会` 改为打开协议面板，新增 `gmenu:proto:*`（L2957-2982）；`onStartGameResult(code)` 消费（0x15 成功由 0:27 打开选择界面；0x16 由 `onDungeonEntered` 提示；其它码 toast）。 |
| `web-client/src/pvfPanels.ts` | 全局菜单新增 `gmenu:proto:trade`（交易）、`gmenu:proto:store`（摆摊）、`gmenu:proto:itemlock`（物品锁）入口（补齐 9 面板入口）。 |
| `web-client/scripts/baseline.mjs` | wasm golden 判定不再写死“4 files, 900 frames”（t46 新增 `line-a/05` 后为 5 files/1140）：要求 `ALL WASM GOLDEN PASSED` 摘要、无 `FAIL WASM`、既有 4 个基线 golden 均 `0 diff`。 |
| `web-client/tests-integration/{dungeon-revisit.test.ts,ts-resolve-hook.mjs}`（新增） | 11 个集成回归：8 字节重访、首访 mode=1/2、截断包、首访对象条目+hellEnabled、跨房间重访（A 房杀 1 怪/破坏 1 物→B→回 A 恢复 A 自己的 map/monsters/breakables/drops/clearedRooms/坐标/相机/冷却/1:40、不调 loadDungeonRoomMap(0)）、spawnIndex 索引、role===3 Boss/APC 5、cleared 首访不刷怪、破坏物 1:42 isObject+掉落、SPO binding 契约。 |
| `web-client/dist/**` | 重建：`index.html` 5057 B、`assets/index-DBmWBP4S.js` 649,543 B、`assets/index-CoKsg9pB.css` 5,040 B、`pvfWorker-MReVFexR.js` 87,347 B、`wasm/core.wasm`；旧 `index-B-xcyYiT.js`/`pvfWorker-C3QyqKSe.js` 已不再被引用。 |
| `docs/integration/{plan.md,final-report.md}` | 计划与最终报告。 |

未触碰：`src/main/java`、`webui`、`launcher`、`game-files/ch12`；既有 admin 角色 `DragnSoul`（id=10001）未改动；`docs/test/acceptance-matrix.md` 与 `scripts/acceptance/**`、`tests/acceptance/**` 源码未修改（仅运行生成 artifacts）。

## 3. D1（0:29 重访 8 字节）修复与证据

- **根因**：`a12Client.ts case 29` 无重访分支，8 字节重访包被按首访读成 `cleared=false/mapId=0` → `loadDungeonRoomMap(0)` 返回 null → `roomMap=null` → 永久显示加载提示。且原 `onDungeonRoom` 每次清空本地状态、只保存当前房间地图。
- **修法**：`case 29` 识别 `mode===0` / `remaining()<4` → `onDungeonRoomRevisit`；`dungeonEngine` 按房间坐标缓存已访问房间快照（`roomStates` + `mapIdByCoord`），首访前快照旧房间、新房间写入快照；重访恢复目标房间**自己的** map/monsters/breakables/drops/targetMonster，保留 `clearedRooms/visitedRooms`，重置门冷却，清瞬态，`sendFinishLoading()` 照常；不调用 `loadDungeonRoomMap(0)`；快照缺失仅 warning 并保证不卡死。

**自动化**：
- `tests-integration` 11/11 pass（含 8 字节/截断/首访 mode=1/2/跨房间重访）。
- test-engineer `tests/acceptance/d1-revisit-acceptance.test.ts` 3/3 pass（D1 修复后自动激活，skipped=0）。
- `node web-client/scripts/acceptance/d1-status.mjs --json web-client/scripts/acceptance/artifacts/d1-status.json` → `D1_STATUS verdict=passed`（protocol.fixed=true、engine.fixed=true、tests ok、e2e-run2 passed）。

**真实浏览器 E2E（`analysis/e2e-run2/**`）**：
- 角色：Lv.60 `E2EProbe`（id=10002，admin 账号下新建；改库见 §7）。洛兰副本（难度 0，6 房，Boss 0 2）。
- 流程：进入 (0,0)（mapId 3，首访 0:29 219B）→ 清怪 → 右门进 (1,0)（mapId 4，首访）→ 清怪 → 左门回 (0,0)。
- 服务端日志：`analysis/e2e-run2/raw/server-log-full.txt` —— `2027-01-01T09:19:06.598+08:00 ... A12 MOVE_MAP -> 0 0 mapId 3 revisit true mobs 0 objDrops 0`（以及 09:23:03 重访 1 0 `revisit true`、09:25:24 再次 `-> 0 0 ... revisit true`、09:35:50 `-> 0 0 ... revisit true`）。
- WS 帧（`ws-full.jsonl` 完整 payload → `ws-frames.jsonl` 逐帧解析）：`{"t":"2027-01-01T01:25:24.959Z","kind":"ws.recv","cls":0,"id":29,"wireBytes":12,"notifyPadding":4,"bytes":8,"bodyHex":"0000393000000000","wireHex":"d6d63216d6d6d6d6d6d6d6d6","decode":"A12 deobfuscate ...","x":0,"y":0,"seed":12345,"hellDifficulty":0,"mode":0}`。即重访包体 = 8 字节 `x=0,y=0,seed=12345,hell=0,mode=0`（12 字节线上体含 `GameSession.send` 对 cls=0 通知的 4 字节尾零 `notifyPadding`）。随后客户端发 `1:40`（30B）并收 `1:40` 回包。
- 截图：`analysis/e2e-run2/raw/step-59-revisit-00.png`（重访 (0,0) 后正常渲染树/草地/右侧拱门门与角色，**不是**加载画面）、`step-60-revisit-10.png`（重访 (1,0)）。
- 监视器：`analysis/e2e-run2/raw/events.jsonl` 与 `events.summary.json`（`monitor.summary` 978 条全部 `consoleErrors=0 exceptions=0 logErrors=0 failedRequests=0 httpErrors=0`）；`ws-frames.jsonl` 为完整抓包逐帧解码产物（`tools/ws-cap.mjs`、`tools/parse-ws-frames.cjs`）。
- 说明：现有 `monitor.mjs` 逐条 WS 事件只存 `head`（前 48 个 base64 字符）且一次 WS 消息含多帧时不能逐帧区分 0:29；因此新增 `ws-cap.mjs`（完整 payloadData 落盘）与 `parse-ws-frames.cjs`（逐帧解析 + A12 deobfuscate）产出 `ws-frames.jsonl`——`d1-status.mjs` 的 `ws029_8` 检查命中该文件。

> D1（0:29 重访 8 字节）已修复，真实浏览器复测通过（verdict=passed）。

## 4. ROOM-02 完整范围（t10 P0）实际状态

| 子项 | 实现 | 自动化（`tests-integration`） | `room02-status.mjs` 当前判定 |
|---|---|---|---|
| D1 重访 8 字节/本地状态保留 | 已落地（a12Client + dungeonEngine） | 已覆盖（重访/截断/跨房间重访 3 用例） | **passed** |
| 首访对象条目 N×(binding,uid,itemId,addInfo,dur,upg,upgVal) | 已落地（a12Client `objects` + `bindRoomObjectDrops` → breakables 绑定与掉落） | 已覆盖（首访对象条目 + 破坏物掉落用例） | partial（脚本未读 tests-integration） |
| 首访 hellEnabled | 已落地（a12Client 解析并回调 `room.hellEnabled`；dungeonEngine 暂未消费语义，仅透传） | 已覆盖（首访包断言 true/false） | partial |
| cleared(mode=2) 首访 | 已落地（旧有行为：不生成怪、仍按 mapId 加载地图/破坏物） | 已覆盖（cleared=true 用例） | partial |
| spawnIndex 索引 `.map [monster]` | 已落地（`sp.spawnIndex >>> 0` 索引 `pvfMonsters`；越界/不匹配回退 mobId/isBoss 匹配） | 已覆盖（spawnIndex=1 取槽 1 坐标用例） | partial |
| role===3 Boss | 已落地（`isBoss = sp.role===3 || boss 房末位`；`LiveMonster.role = isBoss?4:sp.role`；渲染/速度 10 处改 `isBossRole()`；APC 5..8 不判 Boss） | 已覆盖（role 3 → 内部 4 + targetMonster；role 5 不判 Boss） | partial |
| 可破坏物 1:42 isObject=true + 对象掉落 | 已落地（`onBreakableDestroyed` → `sendDieMonster(poId,actorId,true)`；`drops` 生成 uid/itemId/addInfo 绑定掉落；dieSent 去重） | 已覆盖（1:42 isObject=true + 掉落断言） | partial |

**验收脚本与实现不一致之处（按队长要求写入报告，交 t43）**：`room02-status.mjs` 对 6 个子项只做源码信号判定并写死 `partial`（“已落地但缺自动化验收”），未读取 `tests-integration/*.test.ts` 的结果；本轮已补齐对应 11 个自动化用例并全部通过（`tests-integration` 11/11），但按补充裁决 t20 不修改 `scripts/acceptance/**` 源码，因此该项在 t43 按最终字节更新判定前仍显示 partial。`D1` 已 passed。

## 5. A12 浏览器端到端（`analysis/e2e-run2/**`）

**已完成并留证**：
- 主流程：加载 `/webplay/`（`index-DBmWBP4S.js`）→ 登录（admin）→ 频道→选角→城镇→调试传送→地下城入口→洛兰选择→进入副本→普攻/技能清怪→右门换房 (1,0)→清怪→左门重访 (0,0) 正常渲染（step-01…step-60；具体截图见 `analysis/e2e-run2/raw/`）。
- 多次重访：01:19:06 / 01:25:24 / 01:35:50 (0,0) 与 01:23:03 (1,0) 均 `revisit true`，客户端均以 `1:48`→`1:40` 正常收尾，无卡死。
- 协议 UI 挂载：`step-62-hud-menu.png`（HUD 社区菜单）→ 点击「队伍信息」→ `step-63-proto-party.png`（协议 UI 队伍面板：队伍 #1、人数上限 4、座位 0 actor 10002（我）★队长/房主、9 个页签［队伍/交易/公会/拍卖/决斗/好友/摊位/锁/副职业］、设置/创建队伍、邀请组队、踢出选中、移交队长、离开队伍按钮）→ Esc → `step-64-panel-closed.png`（面板关闭、回到游戏画面）。证明 `protocolUi.init/handleEvent/render/syncDomInputs/destroy` 在真实浏览器生效。
- 测试角色在副本 (0,1)（mapId 8）清怪并进入，随后因**另一并行会话使用 admin 账号登录**（服务端日志 `#31 C7101 admin/DragnSoul`）触发同账号顶号，E2EProbe 连接被断开（画面「网络连接中断」，`step-66-room-01b.png`）。该会话已自行断开。

**未达成（如实记录，不得当通过）**：
- **Boss 房 (0,2)→0:35 CLEAR_REWARD→0:72/0:73 4 卡→0:74→0:34/1:49**：未到达 Boss 房，无结算/翻牌证据。阻塞原因：① 清 6 房 + 门判定需精确走位（门判定窄，观察 2，未改）；② E2E 中 admin 账号被并行会话顶号导致会话中断；③ 本轮时间用尽。t18 的 Lv.2 阵亡问题已通过 Lv.60 测试角色规避（`E2EProbe` 实测在大厅与副本未阵亡），但未走完迷宫。
- 协议 UI 面板发帧（如点「设置/创建队伍」发 1:12）本轮未实际点击验证（面板渲染与关闭已验证；协议层与 UI 动作的字节级验证由 `tests-protocol-ui` 32/32、`tests-protocol` 61/61 覆盖）。

## 6. 运行时接线有效性证据

| 接线 | 证据 |
|---|---|
| 版本识别 + `loadPhysicsProfileDetailed` 调用 | `main.ts` L418-487：`/api/update/manifest` → `resolvePhysicsVersion`（内容指纹，t46；非 exact 时 `probePvfStructureFromManifest` 结构探针）→ rejected/pvf-only 时 `showVersionReject` 遮罩并 `return`（不进入玩法）；exact → `loadPhysicsProfileDetailed(profileId)` → `setPhysicsProfile` + `input.setKeyConfig`；`versionProfile = findBuiltinProfile(profileId)` → `dungeon.setVersionProfile`（L514）。`identifyPhysicsProfileId` 由 t46 单测与 t47 12/12 探针覆盖。 |
| 运行时版本拒绝（pvf-only/rejected） | `main.ts` L519-529 消费 `res.version`：`rejected/pvf-only/!engineConstantsAllowed` → `showVersionReject` 并 return；A5 draft（`ch5` profile engine=null）→ pvf-only 遮罩，不套 A12 常量（t46/t47 探针 12/12；t15/t45 A5 用例）。 |
| data-pvf 主循环（伤害/CD/MP/AI/HP/怪物伤害） | `dungeonEngine.ts` 接线点见 §2（L1932/1940 技能、L3846 伤害、L4062/4125 AI、L4097 怪物伤害、L993 怪物 HP）；`tests/data-pvf` 77/77、`tests/acceptance` 41/41、真实浏览器战斗（E2EProbe Lv60 清怪：1:42 下发、0:38 掉落、0:37 经验；step-52/63 等）通过。回退项仍按线 B 设计走 `PROVISIONAL_FALLBACKS` 并去重告警（provisional）。 |
| protocol-ui 挂载 | `main.ts` `mountProtocolUi`/`unmountProtocolUi`/`fixedStep`/`render`/`handleGlobalMenuAction`（见 §2）；真实浏览器 `step-63-proto-party.png`/`step-64-panel-closed.png`；`tests-protocol-ui` 32/32、`tests-protocol` 61/61。 |
| rankConfig 注入 | `main.ts` 读取 `etc/ranksysteminfo.etc` → `parseA12RankConfig` → `setPlayResultRankConfig`（`[rankConfig]` 日志；`tests-protocol` J3 覆盖 1:49 映射表）。 |
| `onStartGameResult(code)` 消费 | `main.ts` 新回调（0x15 成功、0x16 由 `onDungeonEntered(false,22)` 提示、其它码 toast）；`a12Client.ts` L887 按第二字节触发（RV-06）；`tests-protocol/client-transport.test.ts` 覆盖 1:15 两分支。 |
| `onDungeonRoomRevisit` | `a12Client.ts` L1427 → `main.ts` L1452 → `dungeonEngine.onDungeonRoomRevisit`（L1055）；E2E 重访通过。 |

## 7. 测试角色改库记录（本地 dnf 库；已保留回滚）

- 新建专用测试角色：`E2EProbe`（id=10002，account_id=1 admin，鬼剑士，走既有游戏内「创建角色」流程创建）。
- 既有角色 `DragnSoul`（id=10001，Lv.2）**未改**（`analysis/e2e-run2/role-10001-untouched.txt`）。
- 通过既有管理 API `PUT /api/admin/characters/10002`（admin token，Bearer）设置：`level=60, exp=128011995 自动同步, sp=2000, tutorialDone=1, gold=100000, stamina=100, fatigueUsed=0`。
- 改前值（`analysis/e2e-run2/role-before.txt`）：`level=1 exp=0 sp=0 tutorial_done=0 stamina=100 fatigue_used=0 gold=0`；改后值（`role-after.txt`）：`level=60 exp=128011995 sp=2000 tutorial_done=1 stamina=100 fatigue_used=0 gold=100000`。
- 回滚：`analysis/e2e-run2/rollback-role-10002.sql`（方式 A `UPDATE dnf.characters SET level=1,exp=0,sp=0,tutorial_done=0,gold=0,stamina=100,fatigue_used=0,win_point=0 WHERE id=10002`；方式 B `DELETE FROM dnf.characters WHERE id=10002 AND name='E2EProbe'`，子表 FK 级联）。仅本地 dnf 库；未触碰 192.168.100.10 其它库/服务；未触碰 `game-files/ch12`。
- 临时性文件：`analysis/e2e-run2/admin-token.txt` 已于收尾删除；`analysis/e2e-run2/profile/` 为自建 headless Chrome profile（OPFS 缓存，可删）。

## 8. 命令与退出码（最终字节，2027-01-01 09:40–09:50）

| 命令 | 退出码 | 结果 |
|---|---|---|
| `cd web-client; npm ci` | 0 | added 15 packages in 7s |
| `cd web-client; npx tsc --noEmit` | 0 | 无输出 |
| `cd web-client; npm run build` | 0 | vite 6.4.6，44 modules，产物 `index-DBmWBP4S.js` 649.42 kB / `index-CoKsg9pB.css` 5.04 kB / `pvfWorker-MReVFexR.js` 87.35 kB / `wasm/core.wasm` |
| `cd web-client; npm run test:wasm` | 0 | **5 files, 1140 frames, 0 diff, 100% bit-exact vs native**（含 `line-a/05_wakeup_invuln.jsonl`） |
| `cd web-client; node --experimental-transform-types --import ./tests-integration/ts-resolve-hook.mjs --test "tests-integration/*.test.ts"` | 0 | 11/11 pass |
| `cd web-client; node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test "tests-protocol/*.test.ts"` | 0 | 61/61 pass |
| `cd web-client; node --experimental-transform-types --import ./tests-protocol-ui/ts-resolve-hook.mjs --test "tests-protocol-ui/*.test.ts"` | 0 | 32/32 pass |
| `cd web-client; node --experimental-transform-types --test "tests/data-pvf/*.test.ts"` | 0 | 77/77 pass |
| `cd web-client; node --experimental-transform-types --import ./tests/acceptance/ts-resolve-hook.mjs --test "tests/acceptance/*.test.ts"` | 0 | 41/41 pass（skipped 0；D1 三个用例已激活） |
| `cd web-client; node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test "tests/physics/*.test.ts"` | 0 | 33/33 pass |
| `cd web-client; node scripts/acceptance/run-acceptance.mjs --json tests/baseline/artifacts/t20-acceptance-final.json` | 0 | **ACCEPTANCE PASSED: suites 13/13, tests 258/258, failed=0, skipped=0**（含 tests/baseline 14/14、wasm golden、check-map、wiring-audit、d1-status、room02-status、临时 outDir vite build） |
| `cd web-client; node scripts/baseline.mjs --skip-browser --out tests/baseline/artifacts/t20-baseline-final3.json` | 0 | BASELINE PASSED: passed=5 failed=0 skipped=2（tsc/build/wasm/node:test 基线 14/14/HTTP 冒烟 pass；npm ci 与浏览器冒烟按参数 skip） |
| `cd web-client; node scripts/acceptance/d1-status.mjs --json scripts/acceptance/artifacts/d1-status.json` | 0 | **D1_STATUS verdict=passed**（protocol/engine/tests/e2e-run2 全部满足） |
| `cd web-client; node scripts/acceptance/room02-status.mjs --json scripts/acceptance/artifacts/room02-status.json` | 0 | ROOM02_STATUS verdict=partial (1/7)：D1 passed；其余 6 项 partial（缺口原因见 §4，交 t43 更新判定） |

**dist 与 wasm 一致性**：`tests/baseline/dist-consistency.test.mjs` 在 baseline `node:test 基线夹具`（14/14）中通过；`public/wasm/core.wasm` 与 `dist/wasm/core.wasm` sha256 均为 `59b75e7271e1ef37665fbd8d219053f3f62127f5a6d4e66dcad3001cb909443b`（t47 线 A 重编产物）。

## 9. 遗留 P1/P2 与风险（如实记录）

1. **ROOM-02 其余 6 子项的验收脚本判定**：实现已落地、`tests-integration` 已覆盖并 11/11 通过，但 `room02-status.mjs` 仍输出 partial（未读 tests-integration）；按裁决由 t43（test-engineer）按最终字节更新判定、重跑矩阵与 artifacts（`docs/test/acceptance-matrix.md` 未在 t20 修改）。`D1` 已 passed。
2. **Boss 房/翻牌/结算 E2E 未达成**：未到 Boss 房，无 `0:35`/`0:72/0:73`/`0:74`/`0:34`/`1:49` 证据；需后续重跑（高等级角色、门走位自动化、避免同时用 admin 账号登录顶号）。未将任何未达成项写作通过。
3. **门判定窄**（t18 观察 2，`checkOpenDoorPortal` 需 ±46/±52 与 ±46/±28 对齐）：E2E 需要多次微调；本轮未改判定，仅记录为 E2E 效率风险。
4. **E2E 并发会话冲突**：另一并行会话用 admin 登录导致 E2EProbe 被顶号（`网络连接中断`）；后续 E2E 应使用独立账号或在无并发 admin 登录时进行。
5. **data-pvf 接线后仍为 provisional 的项**（由线 B 设计决定，`warnOnce` 去重告警）：暴击/暴击倍率/背击、伤害浮动、技能冷却上下限与缺省、技能等级回退公式、怪物 HP/伤害回退公式、怪物移动速度/节奏回退、攻击距离回退链（.ani/bak → .atk hit info → profile → fallback）等。`hellEnabled` 仅解析并传 `room.hellEnabled`，dungeonEngine 当前未消费语义；`.map [greed]`/`[boss map] -1 -1`（AI-07）未处理；怪物 AI 仍沿用 web 现状状态机数据化（`.ai` think 解释器未运行）。
6. **怪物 AI/HP 数据化后的 E2E 观测**：Lv.60 角色清房正常（1:42 死亡、0:38 掉落、0:37 经验）；但门判定与清怪耗时仍较长；另由于 E2E 期间有并行会话，服务器日志混有 `#31 admin/DragnSoul`（非本任务）的行。
7. **浏览器冒烟（baseline `--skip-browser`）**：baseline 以 `--skip-browser` 运行（真实 E2E 已另行覆盖）；`tests/baseline/artifacts/browser-smoke.*` 未在本轮刷新。
8. **t43/t44 后续**：t43 负责矩阵更新（ROOM-02 判定、Boss/翻牌未达成、ch5 阻塞口径）；t44 对 t20 最终字节独立复核（本报告 §2/§8 可作为最终字节与命令清单）。

## 10. ch5（A5）阻塞声明

- 真实 A5 资源缺失：`game-files/` 仅有 `ch12`，`game-files/client/Script.pvf` 不存在（t23 failed）。**t24（ch5 兼容联调实现）、t25（ch5 基线验证）、t29（ch5 兼容验证）、t30（ch5 审查）、t31（ch5 最终端到端）、t32（最终交付验收）未执行/未通过**。
- t20 按队长边界只保留接口就绪：`ResourceManager.init(opts.profileId)` 与 pvfWorker 命名空间/`VersionResolution` 返回、`resolvePhysicsVersion` 的内容指纹识别与 `pvf-only/rejected` 遮罩（A5 draft `engine=null` → 不进入依赖引擎常量的玩法）、`createTransportForProfile(core,'ch5')` 显式抛"未实现"（不继承 A12 密钥）。**未伪造 ch5 通过，未把 A12 当 ch5**。
- 待真实 A5 资源到位后由 t24/t31 继续；切换说明见 `docs/integration/plan.md` §3.B（profileId 传入/拒绝路径）。

## 11. 证据索引

- `analysis/e2e-run2/raw/`：62 张步骤截图（step-01…step-66，含重访 `step-59-revisit-00.png`、`step-60-revisit-10.png`，协议 UI `step-62-hud-menu.png`、`step-63-proto-party.png`、`step-64-panel-closed.png`）、`events.jsonl`（339 KB，monitor 全量事件，978 条 summary 全 0 错误）、`events.summary.json`、`server-log-full.txt`（服务端日志，含 `MOVE_MAP … revisit true`）、`ws-full.jsonl`（完整 WS payload）、`ws-frames.jsonl`（逐帧解码，0:29 8B 重访帧）、`role-before.txt`/`role-after.txt`/`role-10001-untouched.txt`/`rollback-role-10002.sql`、`browser-close.txt`。
- `analysis/e2e-run2/tools/`：t18 工具副本 + `batch.mjs`、`ws-cap.mjs`、`parse-ws-frames.cjs`、`ws-stats-run2.cjs`、`DbQuery.java`。
- `web-client/tests-integration/dungeon-revisit.test.ts`（11 用例）、`web-client/scripts/baseline.mjs`（wasm 判定修正）。
- `web-client/tests/baseline/artifacts/t20-acceptance-final.json`、`t20-baseline-final3.json`；`web-client/scripts/acceptance/artifacts/d1-status.json`、`d1-test-output.json`、`room02-status.json`。
- 既有：`docs/test/browser-e2e.md`（t18 基线，未改）、`docs/test/acceptance-matrix.md`（t17/t43 口径，未改）、`docs/compare/web-vs-pc.md`（t10）、`docs/design/web-parity-plan.md`（t11）、`docs/impl/line-a-physics.md`、`docs/impl/line-b-data-ai.md`、`docs/impl/protocol-layer.md`、`docs/impl/protocol-ui.md`、`docs/review/*/round-*.md`、`docs/verify/*/report.md`。
