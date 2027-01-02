# t20 集成接线计划（只读核对稿，已按队长 5 项裁决 + 验收脚本归属补充裁决更新）

> 状态：2027-01-01 05:05（Asia/Shanghai）。**t36 已 completed/pass；t20 依赖现为 `t42,t38,t40`**（均未完成，t20 仍 pending）。**t43**（test-engineer，t20 后：重跑/更新 `docs/test/acceptance-matrix.md` 与 artifacts）与 **t44**（verifier，t20 后：对 t20 最终字节独立复核）已新建。
> **补充裁决（验收脚本归属，2027-01-01 约 05:02）**：`web-client/scripts/acceptance/**`、`web-client/tests/acceptance/**`、`docs/test/acceptance-matrix.md` 与 artifacts 的判定/更新**全部归 test-engineer（t43，t20 后统一收口）**；**t20 期间 integrator 不修改这些验收脚本/测试/矩阵**，只运行现有运行器并把结果与任何「验收脚本判定与实现不一致之处」写进 final-report，由 t43 按最终字节修正判定并重跑。`scripts/acceptance/wiring-audit.mjs`、`acceptance-map.mjs` 已由 test-engineer 改成 D1 动态判定（`d1-status.mjs`），以当前最新版为准。回调名固定为 **`onDungeonRoomRevisit`**（`tests/acceptance/d1-revisit-acceptance.test.ts` 已按此名断言）；8 字节重访包应触发它且不触发 `onDungeonRoom`；首访 `mode=1/2` 行为不变。
> 本文件由 integrator 在并行修复期间只读核对后写成；**未修改任何产品源码**（仅新建/更新本文件，属 t20 写范围 `docs/integration/**`）。
> 待 t42/t38/t40 全部 pass 且并行修复停手、队长通知后正式认领 t20 并按本计划落地。**t20 完成后通知队长调度 t44。**

---

## 1. 依赖与前置条件（核对快照）

| 项 | 状态（05:00 核对） | 说明 |
|---|---|---|
| t20 依赖 | `t42,t38,t40`（t17/t18/t26/t36 已完成；t29/t30 已移除） | t37（线 B 修复；`pvfWorker.ts` 3 个 tsc 错误 437/448 `currentManifest`、580 `loadAudioXml` 缺 return 已要求修复）→ t38；t39（协议 UI 修复）→ t40；t41（线 A 修复）→ t42 |
| 后续任务 | t43 test-engineer（t20 后）；t44 verifier（t20 后） | t42/t38/t40 只绑定各自修复字节；t20 最终字节由 t44 复核；t20 完成后通知队长调度 t44 |
| 验收脚本归属（补充裁决） | `web-client/scripts/acceptance/**`、`web-client/tests/acceptance/**`、`docs/test/acceptance-matrix.md` 与 artifacts 归 test-engineer（t43，t20 后统一收口） | **t20 期间不修改**这些验收脚本/测试/矩阵；只运行现有运行器（`node scripts/acceptance/run-acceptance.mjs`、`node scripts/acceptance/wiring-audit.mjs`、`node scripts/acceptance/d1-status.mjs` 等）并把结果/不一致之处写进 final-report。test-engineer 已提前新增 `d1-status.mjs`、`tests/acceptance/d1-revisit-acceptance.test.ts` 并改 `acceptance-map.mjs`/`run-acceptance.mjs`，以当前最新版为准 |
| 并行修复范围 | t41：`src/dungeonEngine.ts`、`src/main.ts`、`src/data/**`、`core/sim/**`、`core/*.exe`、`public/wasm/core.wasm`、`tests/physics/**`、`tests/baseline/golden-fixtures.test.mjs`、`tests/golden/04*`、`scripts/line-a/**`、`docs/impl/line-a-physics.md`、`docs/verify/line-a/report.md` | t20 要改 `main.ts`/`dungeonEngine.ts`，**必须等 t42 pass 且停手** |
| | t37：`src/data-pvf/{profileResolver,sklParser,combat,monsterAi,atkParser,types}.ts`、`src/pvfWorker.ts`、`tests/data-pvf/**`、`docs/impl/line-b-data-ai.md` | t20 消费其接口（`ResourceManager`→`pvfWorker`），**等 t38 pass**；不改 `data-pvf/**` 内部（除非复审要求） |
| | t39：`src/protocol-ui/{state,actions,panels,module,index}.ts`、`tests-protocol-ui/**`、`docs/impl/protocol-ui.md` | t20 只 import 并挂载，不改 `protocol-ui/**`；**等 t40 pass** |
| | t36：复审 t35（`src/protocol/**`、`tests-protocol/**`；t35 未改 `a12Client.ts`/`main.ts`/`dungeonEngine.ts`）——**已 completed/pass** | t20 的 D1 改 `a12Client.ts`（t41/t37/t39 的 outOfScope 均包含它，无直接冲突）；`A12Callbacks` 新增可选键对 `protocol-ui/state.ts` 的 `attachCallbacks` 向后兼容 |
| 运行时 | java PID 6176（服务端启动于 0:18），`http://127.0.0.1:8080/api/portal/status` = 200；Chrome 在 `C:\Program Files\Google\Chrome\Application\chrome.exe`；node v24.14.0 / npm 11.9.0 | 服务端游戏逻辑未改，静态服务于 `web-client/dist`，重建 dist 后无需重启服务端 |
| 资源 | `game-files/` 仅 `ch12`；`game-files/client/Script.pvf` 不存在；不得覆盖 `game-files/ch12` | 真实 A5 资源缺失（t23 failed）→ t24/t25/t29/t30/t31/t32 不执行/未通过；t20 只保留版本 profile/transport 接口与 A5 draft 拒绝路径，不伪造 ch5 通过 |
| dist 现状 | `web-client/dist/index.html` 04:11:10（引用 `assets/index-BofeWPuO.js`、`pvfWorker-CEZj4cPo.js`）；`dist/assets`、`dist/wasm` 04:47 被并行任务改动 | 并行期间不做仓库 dist 构建（`scripts/baseline.mjs` 默认临时 outDir）；t20 正式阶段重跑 `npm run build` 并以源码为准重建 |

---

## 2. 只读核对结论（现状事实）

- `src/a12Client.ts:1386-1408` `case 29` 无重访分支：`x=u8, y=u8, seed=u32, r.u8()(hell), state=r.u8()(cleared=state===2), mapId=u16, mobCnt=u8, N×14`。
- 服务端 `src/main/resources/scripts-ch12/lib/dungeon.js:227-231`：`revisit` 时 0:29 = `u8 x + u8 y + u32 12345 + u8 hellDifficulty + u8 mode(0)`（8 字节）；`moveRoom`（1623-1675）以 `room.visited` 判 `revisit`，重访不发 0:38 破坏物、不重发完整包。首访（238-253）：`x,y,seed,hell,state(1 未清/2 已清),mapId u16,mobCnt u8,N×14,u8 objCount,N×(u8 binding,u16 uid,u32 itemId,u32 addInfo,u16 dur,u8 upg,u16 upgVal),u8 hellEnabled`；`addInfo = (itemId===0 || !(dur>0)) ? count : 0`。
- `src/dungeonEngine.ts:684-841` `onDungeonRoom`：每次清空 `monsters/breakables/targetMonster/drops/projectiles/beams/aniVfxs/activeAction/recoilVx/pz/pvz`，`loadDungeonRoomMap(room.mapId)`，重建怪与破坏物，`finally` 发 `sendFinishLoading()`（1:40）。`onDungeonInfo`（642-682）清空 `visitedRooms/clearedRooms/...`。`renderDungeonWorld`（3972-3978）`if (!map)` 画「正在从 PVF 加载地下城房间与怪物动画…」。破坏物死亡当前只发 `sendDieMonster(mob.objId, pctx.selfActorId, false)`（3495 行），`isObject=true` 未接（AI-09）。
- `roomMap` 只是**当前房间**的地图；从 (1,0)（mapId 4）回 (0,0)（mapId 3）时，本地 `roomMap/monsters/breakables/drops` 都是 (1,0) 的。**字面「保留本地 roomMap」会在跨房间重访时显示错房间** → 采用按房间坐标缓存（队长已同意，见 §3.A）。
- `MapMonsterPlacement`（`pvfCatalog.ts`）字段仅 `mobId/champType/x/y/z/isBoss`，**无 spawnIndex**；`pvfMonsters` 按 `.map [monster]` 解析顺序 push。服务端 `spawnIndex` 即 `[monster]` 放置索引（`dungeon.js` 509/787 行 `placement++`），客户端用 `sp.spawnIndex` 索引 `pvfMonsters`（越界/`mobId` 不匹配且非 boss 时回退现有匹配并记诊断）。
- `MapBreakableDef`：`poId,x,y,z,widthX,widthY,hp,canDestroy,basicAni,hitAni,destroyAni,hitWav,destroyWav`；`LiveBreakable extends MapBreakableDef { state:'intact'|'shaking'|'destroyed'; stateMs }`。
- `main.ts:1325-1327` `onDungeonRoom` 回调只转 `dungeon.onDungeonRoom(room, this.selfLevel)`，**无重访回调**。
- `main.ts` 对 `protocol-ui` 引用 0 处；`protocol-ui/index.ts` 导出 `protocolUi` 单例与 `init/handleEvent/render/syncDomInputs/destroy/isInitialized`；`ProtocolUiModule.init` 就地包装 `client.callbacks`（保留原回调；destroy 还原并重置 state）；面板坐标 `PANEL_X=28,PANEL_Y=28,PANEL_W=586,PANEL_H=424`（落在左 640×480 游戏视口内）；`draw` 原语需适配 `GL2SpriteRenderer.drawRect/drawOutline` 与 `WebGLTextAtlas.drawText/measureWidth`；`ProtocolUiContext`：`client,toast,prompt,getScreen,getSelfName,getSelfActorId,getBagItems,now,log,sendMoveItem,onPanelVisibilityChange`。
- `main.ts:48-55` 已 import `loadPhysicsProfileDetailed`，但**全文无调用**；`this.physicsProfile = DEFAULT_PHYSICS_PROFILE`（256 行）；`start()` 中 412-414 `input.setKeyConfig(...)`、431-440 `new PvfDungeonEngine(..., this.physicsProfile)` 均用静态默认档案。
- `resourceManager.ts:112-116` `init()` 调 `call('init', {})`（不传 `profileId`），只保存 `manifestVersion/pvfEntryCount`，**未消费 `result.version`**；`pvfWorker.ts:406-520` `initEngine(opts:{profileId})` 已按 manifest 指纹 `resolveVersionProfile(fingerprintFromManifest)`，返回 `{profileId, version: VersionResolution, manifestFromCache}`，命名空间已按 `profileId` 隔离。
- `dungeonEngine.ts` 对 `data-pvf` 引用 0；业务仍用内部硬编码：`Math.max(700, Math.min(25000, ... || 2400))`（1588 行附近技能 CD）、`role >= 4` 判 Boss（770 及 3628/4361/4371/4373/4464/4468-4474 共 10 处）、怪物 HP 公式（795-799）、`stepMonsters` 分支与暴击 0.28 等。
- `pvfCatalog`/`pvfWorker` 已接入 `data-pvf` 解析器（atk/chr/mob/skl）并扩展 `PvfAtkDef/PvfMonsterDef/PvfSkillCombatSpec`（`loadSkillCombatSpec(job, skillId)` 返回 `consumeMp/coolTimeMs/levelInfoRows/maxLevel` 等）。
- `analysis/pvf/pvf-index.json` 存在 `ranksysteminfo` 条目（`etc/ranksysteminfo.etc`）；`protocol/rankConfig.ts` 提供 `parseA12RankConfig/setPlayResultRankConfig`，t26 备注 t20 需接线。
- `pvfPanels.ts` 的 GLOBAL_NAV 菜单已有 `gmenu:pvp`（决斗场）、`gmenu:auction`（拍卖行）、`gmenu:prof`（副职业）、`gmenu:comm:队伍信息/好友/公会/师徒/黑名单`；`main.ts:2748-2815` `handleGlobalMenuAction` 中 `pvp/auction/prof` 目前仍是 toast/旧面板占位。
- t17 验收脚本 `web-client/scripts/acceptance/acceptance-map.mjs:91` 与 `wiring-audit.mjs:129-130` 把 `ROOM-02` 写死为 `blocked` / 要求 `a12Client.ts` 无 `revisit`、`onDungeonRoom` 清空 `monsters=[]`；D1 修复后这些断言会与现状矛盾，t20 须同步更新脚本（矩阵由 t43 生成）。

---

## 3. t20 接线清单（认领后执行）

### A. D1（P0）0:29 重访 8 字节修复（必修）

**队长裁决（2027-01-01 05:00，已确认）**：同意按房间状态缓存细化（(1,0) 回 (0,0) 时必须恢复该坐标自己的 map/monsters/breakables/drops）。约束：
- a) 用坐标键存储并同步更新 `mapIdByCoord`；首访时先快照旧房间再加载新房间；加载失败/不存在时按防守分支（不调 `loadDungeonRoomMap(0)`、不卡死、warning）。
- b) 重访时 `clearedRooms`/`visitedRooms` 保留、`roomDoorCooldownTicks` 重置、瞬态清空、`roomLoading` 收尾并照常发 `1:40`。
- c) 快照缺失时记录 warning 并保证不卡死。
- d) 用例覆盖：8 字节重访 / 截断包 / 首访 `mode=1` 与 `mode=2` / 跨房间重访（A 房杀 1 怪、离开、B 房、回 A 仍见已死怪与已破坏物且地图正确）。
- e) **禁止以 mode 或包长之外猜测**；仅 `mode=0` 或（`mode` 为 1/2 但）`r.remaining() < 4` 走重访回调；首访 `mode=1/2` 行为不变。

**A1. `src/a12Client.ts`**
- `A12Callbacks` 新增可选回调（放在 `onDungeonRoom` 附近）：
  ```ts
  onDungeonRoomRevisit?: (room: { x: number; y: number; hellDifficulty: number }) => void
  ```
- `case 29`：
  ```ts
  const x = r.u8()
  const y = r.u8()
  r.u32() // seed
  const hellDifficulty = r.remaining() >= 1 ? r.u8() : 0
  const state = r.remaining() >= 1 ? r.u8() : 0
  // 重访：mode=0（8 字节包，读 x/y/seed/hell 后只剩 mode），或截断包不足完整首访头部（首访最小还余 mapId u16+mobCnt u8+objCount+hellEnabled = 5 字节）
  if (state === 0 || r.remaining() < 4) {
    cb.onDungeonRoomRevisit?.({ x, y, hellDifficulty })
    break
  }
  const cleared = state === 2
  // 其后按首访解析：mapId/mobCnt/N×14/对象条目/hellEnabled（ROOM-02 扩展见 §3.C）
  ```
  必须保持 `onDungeonRoom` 对首访 `mode=1/2` 的现有行为不变。

**A2. `src/main.ts`**
- `bindProtocolCallbacks()` 回调对象增加：
  ```ts
  onDungeonRoomRevisit: (room) => {
    this.screen = 'dungeon'
    this.dungeon.onDungeonRoomRevisit(room)
  },
  ```

**A3. `src/dungeonEngine.ts` — 按房间缓存已访问房间本地状态**
- 新增 `private roomStates = new Map<string, { map: LoadedTownMap | null; mapId: number; monsters: LiveMonster[]; breakables: LiveBreakable[]; drops: LiveGroundDrop[]; cleared: boolean }>()`，键为 `${roomX},${roomY}`；同时维护 `mapIdByCoord: Map<string, number>`。`onDungeonInfo` 清空两者。
- `onDungeonRoom`（首访）：
  - 保留开头的 `dx/dy`、`prevRoomX/Y`、`roomX/Y`、`visitedRooms`、`clearedRooms` 逻辑；记录 `mapIdByCoord.set(rKey, room.mapId)`；
  - **进入新房间前**先把当前房间的 `{roomMap, mapId(从 mapIdByCoord 取), monsters, breakables, drops, cleared}` 以旧坐标键存入 `roomStates`（引用保存，实体对象原地更新即保留已死/已破坏/已拾取状态）；
  - 之后按现逻辑加载新房间（`loadDungeonRoomMap(room.mapId)`）并把新状态写入 `roomStates`。**首访加载失败/为 null 的防守分支**：记录 warning；`roomMap=null` 时设置 `mapLoadError = { mapId: room.mapId }`，`renderDungeonWorld` 的 `if (!map)` 分支在该标记存在时显示明确错误文案（如「地下城房间地图加载失败 mapId=N」）并写系统消息，而不是永久显示「正在从 PVF 加载…」；照常 `sendFinishLoading()`；**绝不调用 `loadDungeonRoomMap(0)`**。正常加载成功时清空 `mapLoadError`。
- 新增 `onDungeonRoomRevisit(room: { x: number; y: number; hellDifficulty?: number }): void`（不调 `loadDungeonRoomMap(0)`）：
  1. `dx/dy = room - prevRoom`；更新 `prevRoomX/Y`、`roomX/Y`、`visitedRooms.add(rKey)`；`roomDoorCooldownTicks = 45`。
  2. 若 `roomStates` 有该房间快照：恢复 `this.roomMap = snap.map`、`this.monsters = snap.monsters`、`this.breakables = snap.breakables`、`this.drops = snap.drops`、`this.targetMonster`（按快照或从 monsters 重建），`clearedRooms`/`visitedRooms` 保留原样；**不重建怪物/破坏物**（保留已死/已破坏状态）。
  3. 快照缺失（防守分支）：记录 warning；不调用 `loadDungeonRoomMap(0)`；若 `mapIdByCoord` 有该房间 mapId 可 `loadDungeonRoomMap(正确 mapId)` 懒加载；否则保留当前 `roomMap` 并保证不卡死（仍更新坐标与相机）。
  4. 用当前房间地图的 `walkRects[0]/pathgatePos` 按 `dx/dy` 重新计算进入位置与朝向（抽出 `onDungeonRoom:730-757` 的定位代码为私有 helper 供两处复用）；`snapCamera()`。
  5. 清空上一房间瞬态：`projectiles/beams/aniVfxs/dmgTexts`、`activeAction`、`recoilVx`、`pz/pvz`（必要时），不动 `monsters/breakables/drops/targetMonster/clearedRooms/visitedRooms/roomMap`。
  6. `roomLoading = true` → 同步完成 → `roomLoading = false`，照常 `client.sendFinishLoading()`（1:40）。
- 需在 `main.ts`/`dungeonEngine.ts` 中确保 `onDungeonRoom` 的 `room.monsters.length===0` 分支不会把重访误标 cleared（重访走独立方法）。

**A4. 单测（新建 `web-client/tests-integration/dungeon-revisit.test.ts`，避免改 t36/t39 在途测试文件；`tests/acceptance/**` 归 test-engineer，t20 不改）**
- A12Client 8 字节重访包：`x=0,y=0,seed=12345,hell=0,mode=0` → `onDungeonRoomRevisit` 触发 `{x:0,y:0,hellDifficulty:0}`，`onDungeonRoom` 不触发；
- 首访 1 怪包（mode=1、mapId、mobCnt、14B 行）→ `onDungeonRoom` 触发且 `cleared=false/mapId/monsters.length=1`；mode=2 → `cleared=true`；
- 截断包（mode=1 但余量 <4）→ 走重访回调，不产生 `mapId=0` 的 `onDungeonRoom`；
- **跨房间重访用例（A 房杀 1 怪、离开、B 房、回 A）**：回 A 后 `roomMap` 为 A 自己的 map/mapId、A 的已死怪仍在（`monsters` 保留且状态 dead）、A 的已破坏物仍为 destroyed、A 的掉落保留、`clearedRooms`/`visitedRooms` 保留、`roomDoorCooldownTicks` 重置、瞬态已清、`px/py/camX/camY` 更新、`sendFinishLoading` 被调一次、不调用 `loadDungeonRoomMap(0)`；快照缺失分支记录 warning 且不卡死；
- `PvfDungeonEngine.onDungeonRoomRevisit`（stub 构造依赖，或源码级断言 + 浏览器 E2E 兜底）；
- Node 运行：`node --experimental-transform-types --import ./tests-integration/ts-resolve-hook.mjs --test "tests-integration/*.test.ts"`（新增 hook 复制自 tests-protocol）。

**A5. 与 test-engineer 验收脚本的硬对齐点（t20 不修改这些文件，但实现必须让它们的断言成立）**
- `web-client/tests/acceptance/d1-revisit-acceptance.test.ts`（test-engineer 已新增，按 `detectD1().protocol.fixed` 门控）：
  - 8 字节重访包 `x=3,y=4,seed=12345,hell=0,mode=0` → `onDungeonRoomRevisit` 被调用且 `{x:3,y:4}`，`onDungeonRoom` 调用 0 次，不得出现 `mapId=0/cleared=false/monsters=[]` 的首访误包；
  - 首访完整包 `x=3,y=4,seed=12345,hell=0,state=1,mapId=10,mobCnt=1,... ,objCount=0,hellEnabled=0` → `onDungeonRoom` 一次，`cleared=false/mapId=10/monsters.length=1`，且 `assert.deepEqual(r.monsters[0], { spawnIndex: 7, objId: 500, monsterId: 600, level: 1, role: 3 })` —— **monster 元素形状固定为这 5 个字段，ROOM-02 扩展不得向 `DungeonMonsterSpawn` 元素添加 `hid/hidIdx/hellWave` 等字段**（这些信息放 room 顶层，如 `room.hidden`/`room.objects`/`room.hellEnabled`），否则 deepEqual 失败；
  - 第三用例断言 `detectD1().engine.fixed === true && engine.signals.length > 0`。
- `web-client/scripts/acceptance/d1-status.mjs`（判定逻辑，以当前最新版为准）：
  - `protocol.fixed`：取 `a12Client.ts` 的 `case 29:` 到 `case 30:` 文本，需命中 `onDungeonRoomRevisit` / `remaining()\s*<\s*4` / `mode\s*===?\s*0` / `revisit`，且 `protocol/callbacks.ts` 或 `a12Client.ts` 定义了 `onDungeonRoomRevisit\??\s*[:(]`；旧头部读法 `const mapId = r.u16()` 无上述信号才算未修。→ 实现时 case 29 内用变量名 `mode`/`state` 均可，但需保留 `remaining() < 4` 与 `onDungeonRoomRevisit` 字样。
  - `engine.fixed`：`dungeonEngine.ts` 中 `async onDungeonRoom(` 起 9000 字符内含 `onDungeonRoomRevisit` 或 `revisit`，或 `main.ts` 含 `onDungeonRoomRevisit`，或 dungeonEngine 全域含 `revisitRoom|applyRevisit|handleRevisit` 辅助名。→ 实现时把 `onDungeonRoomRevisit` 方法紧跟在 `onDungeonRoom` 之后（并在 `main.ts` 接线）即可命中。
  - `e2e.found`：`docs/integration/final-report.md`（或 browser-e2e.md/final-acceptance.md）需有一行**同时**含 `D1` 与 `重访|0:29|8 字节`、且匹配正向措辞 `D1[^\n]{0,60}(已修复|修复完成|已解决|复测通过|二次验证通过|验证通过|\bPASS\b)`（或正向词后 40 字内出现 D1），且该行**不含**负向词 `修复前|修复后|必修|未达成|未修复|待修|未通过|阻塞|无法走完|再补|重跑|修复 D1 后|待 t20`。→ 写 final-report 时用单独一行写正向结论（例如「D1（0:29 重访 8 字节）已修复，复测通过：…」），不要把“修复前/修复后/未达成/重跑”等词放进同一行。
  - 其余验收脚本/矩阵/artifacts 的判定与更新由 t43 按最终字节收口；t20 只运行并把结果及不一致之处写入 final-report。

### B. 版本 profile 运行时接线 + `loadPhysicsProfileDetailed`

- `src/resourceManager.ts`：
  ```ts
  async init(onProgress?: (pct: number, text: string) => void, opts?: { profileId?: string }): Promise<void> {
    const res = await this.call('init', opts?.profileId ? { profileId: opts.profileId } : {}, onProgress)
    this.manifestVersion = res.result.manifestVersion
    this.pvfEntryCount = res.result.pvfEntries
    this.profileId = res.result.profileId
    this.version = res.result.version ?? null   // VersionResolution | null
  }
  ```
  新增公开字段 `version: VersionResolution | null`、`profileId: string`、`manifestFromCache: string | null`（type import 自 `./data-pvf/types.ts`）。
- `src/main.ts` `start()`：
  - 现在 `412-414` 的 `input.setKeyConfig` 在 `res.init()` 之前（使用 DEFAULT profile）→ 在 `await this.res.init(...)`（454 行）之后按解析结果重新设置；`431-440` 的 dungeon 构造仍可用默认占位，随后 `setPhysicsProfile` 替换（`DnfWebApp.setPhysicsProfile` 261 行会调 `dungeon.setPhysicsProfile`）。
  - `const v = this.res.version`：若 `!v || v.mode === 'rejected' || v.mode === 'pvf-only' || !v.engineConstantsAllowed` → 保留 loadingOverlay，`loadText` 显示拒绝原因/指纹/warnings（A5 draft/pvf-only 不进入依赖引擎常量的玩法，不套 A12 常量），记录 console 诊断，`return`（不 `enterLoginScreen`/不启动主循环）。
  - 否则 `const detail = loadPhysicsProfileDetailed(v.profileId ?? 'ch12')`；`detail.mode !== 'exact' || !detail.profile` → 同样拒绝遮罩；否则 `this.setPhysicsProfile(detail.profile)` + `this.input.setKeyConfig(...)` + `this.dungeon.setVersionProfile(v.profile)`（新增 setter，供线 B `VersionProfile`，与 `PhysicsProfile` 区分）。
  - `rankConfig`：`res.readPvfText('etc/ranksysteminfo.etc')` → 若文本存在则 `setPlayResultRankConfig(parseA12RankConfig(text))`，失败/缺失保留默认表并告警。
  - `pvfWorker` 摘要在 A12 真实指纹下需为 `exact`（t37 的 RB-01 结构校验后更严）；如 A12 运行结果为 `drifted` 但 `engineConstantsAllowed===true`，按 `mode!=='rejected' && mode!=='pvf-only' && engineConstantsAllowed` 允许（以 t37/t38 最终语义与 t11 §5.3 为准）。
- ch5 预留：`ResourceManager.init(..., { profileId: 'ch5' })` 可切换命名空间；`loadPhysicsProfileDetailed('ch5')` → `mode='pvf-only', profile=null`；`createTransportForProfile(core,'ch5')` 抛「未实现」；**不伪造 ch5 通过**。t24 未执行（无 `src/ch5/**`、`tests-ch5/**`、`docs/ch5/compat.md`）。

### C. `data-pvf` 模块接入主循环 + ROOM-02 完整范围（线 B 接线；t41/t42 后按内容锚点定位）

**队长裁决（2027-01-01 05:00）**：ROOM-02 按 t10 修复建议做**完整**（不只重访）：0:29 首访对象条目（`u8 对象数 + N×(u8 binding, u16 uid, u32 itemId, u32 addInfo, u16 dur, u8 upg, u16 upgVal)`）、`hellEnabled`、重访保留本地状态、`cleared`(mode=2) 首次进入、`spawnIndex` 索引 `.map [monster]`、`role===3`=Boss（取代 `role>=4`，含渲染/速度等 10 处）。**若确实无法在 t20 完成的部分，如实记 partial 并列缺口，不能把仅修重访写成 passed。** t43（test-engineer，t20 后）负责重跑并更新矩阵与状态；t20 报告引用 t43 结果。

**ROOM-02 逐项落点**：
- **0:29 首访扩展（`a12Client.ts` case 29 + `onDungeonRoom` 类型）**：读完 `mobCnt` 行（每行 `u16 hellWave, u32 spawnIndex, u16 objId, u16 monsterId, u8 level, u8 kindOrRole, u8 hid, u8 hidIdx`）后，继续读 `u8 objCount` + N×(`u8 binding, u16 uid, u32 itemId, u32 addInfo, u16 dur, u8 upg, u16 upgVal`)，再读 `u8 hellEnabled`；**`DungeonMonsterSpawn` 元素形状保持 `{spawnIndex, objId, monsterId, level, role}` 五字段不变**（test-engineer 的 `d1-revisit-acceptance.test.ts` 对 `r.monsters[0]` 做 deepEqual），`hid/hidIdx/hellWave` 若需保留则放 room 顶层（如 `room.monsterHidden`）或本轮先不解析；可选字段挂到 `onDungeonRoom` 的 `room.objects`/`room.hellEnabled`（旧测试与旧调用方向后兼容，缺省 `[]`/`false`）。`hid/hidIdx` 语义按 t3 §8.11 核对（隐藏在可破坏物中的怪与对象条目绑定）。
- **对象掉落绑定 + 可破坏物 1:42 `isObject=true`**：`dungeonEngine` 将 `room.objects` 按 `uid/objId` 绑定到可破坏物/掉落（t3 §8.12），破坏时按服务端语义发 `sendDieMonster(objId, actorId, true)`（当前 3495 行只发 `false`）；`addInfo = (itemId===0 || !(dur>0)) ? count : 0` 的解读按服务端 `dungeon.js:249` 对齐。
- **`cleared`(mode=2) 首次进入**：首访 `cleared=true` 时仍按 `mapId` 加载地图、生成破坏物（未破坏），不生成怪（`monsters.length===0` 已有 clearedRooms 逻辑）；对象条目/hellEnabled 仍解析。
- **`spawnIndex` 索引 `.map [monster]`**：`MapMonsterPlacement` 现无 `spawnIndex` 字段，`pvfMonsters` 按解析顺序 push（`pvfCatalog.ts`）——用 `sp.spawnIndex` 直接索引 `map.pvfMonsters` 取 (x,y,z)；越界/`mobId` 不匹配且非 `isBoss` 时回退现有匹配并记诊断。`room.x===bossX && room.y===bossY && 末位` 的 Boss 兜底保留。
- **`role===3`=Boss**：`onDungeonRoom` 的 `isBoss = sp.role === 3 || (boss 房 && 末位)`（取代 `sp.role >= 4`）；`LiveMonster.role` 内部约定（现 `isBoss ? 4 : sp.role`）统一为可判定语义（建议内部保留 4 表示 Boss 并加 `isBossRole(role)` helper，判定 `role === 3 || role === 4`），渲染/速度/血条/名称 10 处 `>= 4` 全部改走 helper；APC kind 5..8 不判 Boss。
- **重访保留本地状态**：见 §3.A（按房间缓存）。
- **未完成部分的如实口径**：若 t20 结束时仍有子项未完成/未验证，ROOM-02 在脚本与报告中记 `partial` 并逐条列缺口（不得仅修重访写 `passed`）。

按 `docs/impl/line-b-data-ai.md` §8.1（行号为 t13 快照，会有漂移）：
1. **伤害**：`damageSingleMonster` 中现有暴击/浮动硬编码 → `computeDamage({ profile: versionProfile, attackPower: baseDamage, skillMultiplier: 1, atk: {damageBonus,absoluteDamage,damagePercent}, backAttack, rng, ... })`；`hit.damage/hit.crit`；`hit.provisional` 时把 `hit.warnings` 去重（一次性）写入日志/`dataDiagnostics`。
2. **技能 MP/CD**：技能释放处 `Math.max(700, Math.min(25000, ... || 2400))`（1588 附近）→ 从 `catalog.loadSkillCombatSpec(pctx.selfJob, skillId)` 取 `consumeMp/coolTimeMs/maxLevel`，调 `resolveMpCost/resolveCooldown`；保留 pvp 分支（`spec.modes.pvp`）。
3. **技能倍率**：`resolveSkillMultiplierFromLevelInfo(row)`（`spec.levelInfoRows[clamp(level-1)]`）+ `skillFlatBonus` 传入 `computeDamage`。
4. **怪物伤害**：`computeMonsterAttackDamage(profile, m.level, this.activeDifficulty)`。
5. **怪物 AI**：`stepMonsters` 的 stay/move/attack/damage 分支 → `decideMonsterAction({profile, mob, state, target, dtMs, reach, rng})`；位移/夹取、`attack.hitPoint` 命中判定、受击硬直 `resolveMonsterHitstunMs`、down 最短规则。
6. **怪物 HP**：795-799 的硬编码公式 → `computeMonsterMaxHp(profile, lv, difficulty, role, playerLevel)`；**`role===3`=Boss**（当前 `sp.role >= 4` 错误；`LiveMonster.role` 内部把 Boss 设为 4 的约定需统一，渲染/速度/血条处 10 处 `>= 4` 一并改为统一 helper）。
7. 命中 3D AABB / 受击物理归 t41（线 A），t20 不重复改。

- 仍属 t10 P0 但**不在 ROOM-02 裁决范围**、按时间与风险记缺口：`.map [greed]`/`[boss map] -1 -1`（AI-07）、`.ai` think 解释器等；若完成则补测，否则在最终报告如实列入剩余 P1/P2。

### D. `protocol-ui` 挂载（`main.ts`；不改 `protocol-ui/**`）

1. `import * as protocolUi from './protocol-ui'`。
2. `bindProtocolCallbacks()` 末尾（`this.client.callbacks = {...}` 赋值完成后）调用私有 `mountProtocolUi()`：
   - `protocolUi.init({ client: this.client, toast: (m,d)=>this.showToast(m,d), prompt: (label, initial='') => window.prompt(label, initial), getScreen: ()=>this.screen, getSelfName: ()=>this.selfName, getSelfActorId: ()=>this.selfActorId, getBagItems: ()=>[...this.bagItems.values()].map(c=>({slot:c.slot,itemId:c.itemId,count:c.count,upgrade:c.upgrade,durability:c.durability,seal:c.seal})), now: ()=>performance.now(), log: (m)=>console.log('[protocol-ui]', m), sendMoveItem: (a,b,c,d,e,f,g)=>this.client.sendMoveItem(a,b,c,d,e,f,g), onPanelVisibilityChange: (open)=>{ this.protocolUiOpen = open; if (open) this.chatInput.blur() } })`。
   - 注意：`init` 就地去包装 `client.callbacks` 并按 t39 语义重置 state；不要在其他路径重新整体替代 `client.callbacks`（否则包装丢失）。
3. 生命周期：`enterLoginScreen()`（回登录/退出/断连后）与 `onUnexpectedDisconnect` 调用 `protocolUi.destroy()`；`requestReturnToCharSelect` 后 destroy；`onSelectResult` 成功进城镇后重新 `mountProtocolUi()`（`init` 幂等，已初始化会先 destroy 再包装）。
4. 事件分发（`fixedStep`，`main.ts:1746` 附近）：
   - 在 `if (snap.mouseClicked) { if (this.handleUiClick(snap)) return }` 之前，当 `screen` 为 `town|dungeon|dungeon_select` 时调用 `protocolUi.handleEvent({ type:'click', x:snap.mouseX, y:snap.mouseY })`，返回 true 则 `return`（面板命中优先于世界/UI按钮）。
   - Escape：在全局 Escape 处理前，若 `snap.justPressedCodes.has('Escape')`，调用 `protocolUi.handleEvent({type:'key', code:'Escape'})`，返回 true 则 `return`（关闭面板，不弹系统菜单）。其余按键默认保持；面板打开时如需屏蔽移动/技能，用 `onPanelVisibilityChange` 的 `protocolUiOpen` 在 `fixedStep` 顶部短路（除 Escape）。
5. 渲染（`render()`，switch 之后、`statusToast` 之前，scissor 仍为 `(0,0,640,480)`）：
   ```ts
   const mp = this.input.getMousePos()
   protocolUi.render({
     draw: {
       rect: (x,y,w,h,r,g,b,a)=>this.renderer.drawRect(x,y,w,h,r,g,b,a),
       outline: (x,y,w,h,r,g,b,a,t=1)=>this.renderer.drawOutline(x,y,w,h,r,g,b,a,t),
       text: (t,x,y,o)=>this.text.drawText(t,x,y,o),
       measure: (t,s,b)=>this.text.measureWidth(t,s ?? 12,b ?? false),
     },
     mouseX: mp.x, mouseY: mp.y,
   })
   protocolUi.syncDomInputs()
   ```
   （面板坐标 28..614 × 28..452 都在左 640×480 内；绘制在 HUD/窗口之上、断连弹窗之下。）
6. HUD 入口（`pvfPanels.ts` GLOBAL_NAV + `main.ts:handleGlobalMenuAction/executeButton`）：
   - `gmenu:pvp` → `handleEvent({type:'open',panel:'pvp'})`；`gmenu:auction` → `'auction'`；`gmenu:prof` → `'expert'`；`gmenu:comm:队伍信息` → `'party'`、`好友/黑名单/师徒` → `'friends'`、`公会` → `'guild'`（若保留原 panels 社区面板，则新增 `proto:*` 入口并在 executeButton 增加 `id.startsWith('proto:')` → `protocolUi.handleEvent({type:'open', panel:id.slice(6)})`）；
   - 新增 `proto:trade`、`proto:store`、`proto:itemlock` 等菜单项，补齐 9 个面板入口（`party/trade/guild/auction/pvp/friends/store/itemlock/expert`）。
   - `pvfPanels.ts` 不在 t41/t37/t39 的 inScope（t41 outOfScope 含 `pvfPanels.ts`），改动安全但仍需 t42 后统一验证。
7. prompt：`window.prompt` 在 headless Chrome 会触发 dialog 阻塞，E2E 脚本需处理（`Page.handleJavaScriptDialog`）或只点无需输入的动作；报告记录。

### E. 测试、脚本、构建与 dist

- `package.json`（t20 写范围）：加 `test:data-pvf`、`test:protocol`、`test:protocol-ui`、`test:physics`、`test:acceptance`、`test:integration`、`test:baseline`、`test`（汇总）；Windows 下 glob 由 Node 自身展开需实测，不行用脚本展开文件列表。
- `scripts/baseline.mjs`：收集新增测试目录（data-pvf/protocol/protocol-ui/physics/acceptance/integration），保持默认临时 outDir；t20 最终再 `--build-in-place` 或 `npm run build` 重建仓库 dist。
- `tsconfig.json`：不建议把测试纳入主 include（无 `@types/node`，`node:test` 无法类型解析）；如需类型核验用独立 `tsconfig.tests.json`（不引入新依赖）——待 t38 后按 t37 验收结论处理。
- **ROOM-02 验收脚本归属（补充裁决，2027-01-01 约 05:02）**：`web-client/scripts/acceptance/**`、`web-client/tests/acceptance/**`、`docs/test/acceptance-matrix.md` 与 artifacts 的判定/更新**全部归 test-engineer（t43，t20 后统一收口）**。**t20 期间不修改**这些验收脚本/测试/矩阵；t20 完成后只运行现有运行器（`node scripts/acceptance/run-acceptance.mjs`、`node scripts/acceptance/wiring-audit.mjs`、`node scripts/acceptance/d1-status.mjs`、`tests/acceptance/d1-revisit-acceptance.test.ts` 等），把结果与任何「验收脚本判定与实现不一致之处」写进 final-report，由 t43 按最终字节修正判定并重跑。`wiring-audit.mjs`、`acceptance-map.mjs` 已由 test-engineer 改成 D1 动态判定（以当前最新版为准）；t20 报告引用 t43 结果。
- 构建命令：`cd web-client; npx tsc --noEmit`；`npm run build`；`npm run test:wasm`（4 golden / 900 帧 / 0 diff）；全部 node:test（data-pvf、protocol、protocol-ui、physics、acceptance、integration、baseline 13 项）。`npm ci` 须串行（t9 EBUSY 坑）。
- dist：`npm run build` 后核对 `dist/index.html` 引用新产物、旧 `index-B-xcyYiT.js`/`pvfWorker-C3QyqKSe.js` 不再被引用；`public/wasm/core.wasm` 与 `dist/wasm/core.wasm` sha256 相同；`tests/baseline/dist-consistency.test.mjs` 通过；CRLF 归一只按 `\r\n→\n` 后比对（t9 baseline §9）。
- `web-client/dist` 当前为未跟踪改动（tracked 旧资产被删/新增 `index-BofeWPuO.js`、`pvfWorker-CEZj4cPo.js`）；t20 以 `npm run build` 产出为准，不手改 dist。

### F. A12 浏览器 E2E 重跑计划

- 复用 `analysis/e2e/tools/{drive.mjs,monitor.mjs,cdp.mjs,ws-stats.cjs,close-browser.mjs}`；自启 headless Chrome（9333，独立 profile，不碰用户日常 Chrome）；服务端 PID 6176 保持运行；新证据落 `analysis/e2e-run2/**`（不覆盖 t18 既有证据 `analysis/e2e/**`）。
- **角色条件（队长 2027-01-01 05:00 授权）**：允许在**本地 dnf 库**创建/调整高等级测试角色；不得触碰 192.168.100.10 其他库/服务、不得覆盖 `game-files/ch12`、不得把改库当作 ch5 验证；必须记录创建/修改前后的值并保留回滚 SQL/脚本；优先走既有管理/API 或 IDEA MCP。改动后的角色数据与回滚记录一并写入报告。
- 重点验证：
  1. 按 `docs/test/browser-e2e.md` §6 步骤 1–11 重跑至重访：清 (0,0) → 右门进 (1,0) → 清怪 → 左门回 (0,0)（服务端日志 `MOVE_MAP -> 0 0 mapId 3 revisit true`；WS 0:29 仅 8 字节；`1:40` 发出；画面**不再**停留在「正在从 PVF 加载地下城房间与怪物动画…」；截图对比 + 再次移动成功）。
  2. 验证重访后本地状态保留（(0,0) 的已死怪/已破坏物不复活、掉落仍在；roomMap 为 mapId 3 的 (0,0) 地图而非 (1,0) 地图）。
  3. 继续走图：第 2 房→其它房间→Boss 房 (0,2)→`0:35` 结算→`0:72/0:73` 4 卡→`0:74`→`0:34`/`1:49`（高等级测试角色，见授权）；若达成写通过并保留截图/WS 帧/服务端日志证据；未达成如实标未达成并记录阻塞。
  4. 协议 UI 代表性流程（挂载后用 HUD 打开面板，点击按钮观察 WS 帧/状态；至少验证 1–2 个新增系统，如决斗场/拍卖行/物品锁；服务端未实现返回错误码时如实记录）。
  5. 控制台 0 异常/0 错误/0 失败请求的监视器证据照旧记录。

### G. `docs/integration/final-report.md` 必备内容

改动概览；D1 修复根因/改动位置/diff 摘要/8 字节与截断/首访/跨房间重访单测/重访 E2E 证据；ROOM-02 完整范围逐项状态（0:29 对象条目+hellEnabled、重访保留、cleared mode=2 首访、spawnIndex 索引、role===3 Boss、1:42 isObject）——完成项写通过并给证据，未完成项如实 partial/未达成；四条线接线清单（data-pvf 主循环、protocol-ui 挂载、版本 profile 运行时、loadPhysicsProfileDetailed 调用）；命令与退出码（tsc/build/test:wasm/各 node:test/baseline）；A12 E2E 结果（重访通过；Boss/翻牌按实际通过或如实标未达成）；**引用 t43 验收矩阵更新结果**（t20 不直接改 docs/test/acceptance-matrix.md）；E2E 高等级测试角色的改库前后值与回滚 SQL 记录；**ch5 阻塞声明**（真实 A5 资源缺失 t23 failed；t24/t25/t29/t30/t31/t32 未执行/未通过；t20 仅保留 profile/transport 接口与 A5 draft 拒绝路径，不伪造通过）；剩余 P1/P2 与风险；ch5 切换说明（profileId 参数、A5 draft pvf-only 拒绝、待 t24 实现 transport 后启用）；t44 复核的交接口径（t20 最终字节清单/命令）。
- **D1 证据行措辞（满足 `d1-status.mjs` 动态判定，务必遵守）**：在 final-report 中单独用一行写正向结论，同时包含 `D1`、`重访`（或 `0:29`/`8 字节`）与正向措辞（如「D1（0:29 重访 8 字节）已修复，复测通过：…」），且**该行不得出现** `修复前|修复后|必修|未达成|未修复|待修|未通过|阻塞|无法走完|再补|重跑|修复 D1 后|待 t20` 等负向词；否则 `d1-status.mjs` 的 `e2e.found` 不会命中，ROOM-02 不会转 passed。
- **验收运行器结果与不一致**：t20 完成后运行现有运行器（含 `node scripts/acceptance/run-acceptance.mjs`、`node scripts/acceptance/d1-status.mjs`、`tests/acceptance/d1-revisit-acceptance.test.ts`），把每条命令的退出码/摘要写入报告；若现有验收脚本的判定与新实现不一致（例如静态正则未覆盖新写法、ROOM-02 其它子项是否 covered 的口径差异），**不修改脚本**，逐条写入「验收脚本判定与实现不一致之处」，交 t43 按最终字节修正并重跑。

---

## 4. 队长裁决记录（2027-01-01 05:00，已确认）

1. **D1 按房间状态缓存细化：同意**，并加约束 a)–e)（见 §3.A 开头；坐标键存储+同步 `mapIdByCoord`、首访先快照旧房间再加载、加载失败防守分支、clearedRooms/visitedRooms 保留、door cooldown 重置、瞬态清空、roomLoading 收尾+1:40、快照缺失 warning 不卡死、8 字节/截断/首访 mode=1/2/跨房间重访用例；禁止以 mode 或包长之外猜测）。
2. **ROOM-02 范围：按 t10 做完整**（0:29 首访对象条目、hellEnabled、重访保留本地状态、cleared mode=2 首次进入、spawnIndex 索引 `[monster]`、role===3 Boss 含渲染/速度等 10 处）；无法在 t20 完成的部分如实记 partial 并列缺口，不能把仅修重访写成 passed；t43 在 t20 后更新矩阵与状态。
3. **矩阵更新分工（已被第 6 条补充裁决取代）**：原裁决允许 t20 更新 `scripts/acceptance/{acceptance-map.mjs,wiring-audit.mjs}` 的 ROOM-02 判定；**补充裁决改为：`scripts/acceptance/**`、`tests/acceptance/**`、`docs/test/acceptance-matrix.md` 与 artifacts 全部归 test-engineer（t43，t20 后统一收口）；t20 期间不修改这些文件**。详见第 6 条。
4. **t20 最终字节复核**：t44（verifier，t20 后）独立复核 t20 最终字节（D1/接线有效性/全量测试/dist/E2E/ch5 阻塞口径）；t42/t38/t40 只绑定各自修复字节；t20 完成后通知队长调度 t44。
5. **Boss/翻牌 E2E 角色**：允许在本地 dnf 库创建/调整高等级测试角色（仅本地 dnf 库；不得触碰 192.168.100.10 其他库/服务；不得覆盖 game-files/ch12；必须记录创建/修改前后的值并保留回滚 SQL/脚本；优先既有管理/API 或 IDEA MCP；不得把改库当作 ch5 验证）。E2E 证据落 `analysis/e2e-run2/**`，不覆盖 t18 的 `analysis/e2e/**`；Boss/翻牌（0:35→0:72/0:73 4 卡→0:74→0:34/1:49）达成写通过并保留证据，未达成如实标未达成。
6. **验收脚本归属（补充裁决，2027-01-01 约 05:02，取代第 3 条的脚本部分）**：test-engineer 已在 t20 前新增 `scripts/acceptance/d1-status.mjs`、`tests/acceptance/d1-revisit-acceptance.test.ts` 并修改 `acceptance-map.mjs`/`run-acceptance.mjs`/矩阵（t17 后续准备）。为避免重叠：`scripts/acceptance/**`、`tests/acceptance/**`、`docs/test/acceptance-matrix.md` 与 artifacts 的判定/更新归 test-engineer（t43，t20 后统一收口）；**t20 期间 integrator 不修改这些验收脚本/测试/矩阵**；t20 完成后运行现有运行器（`npx tsc --noEmit`/build/test:wasm/各 node:test、`node scripts/acceptance/run-acceptance.mjs` 等），把结果与任何「验收脚本判定与实现不一致之处」写进 final-report，由 t43 按最终字节修正判定并重跑。`wiring-audit.mjs`、`acceptance-map.mjs` 已由 test-engineer 改成 D1 动态判定，以当前最新版为准。**回调名固定用 `onDungeonRoomRevisit`**（`d1-revisit-acceptance.test.ts` 已按此名断言）；8 字节重访包应触发它且不触发 `onDungeonRoom`；首访 `mode=1/2` 行为不变；首访 monster 元素保持 `{spawnIndex, objId, monsterId, level, role}` 五字段（deepEqual 断言）。

## 5. 剩余风险（非待确认，执行时记录）

1. **复审链**：t20 会再改 t41 已审过的 `dungeonEngine.ts`/`main.ts` 与 t39 审过的挂载接口消费方（`main.ts`，不改 `protocol-ui/**`）；t42/t38/t40 的 verdict 只绑定它们当时的字节，t20 最终字节由 t44 复核。
2. **真实 ch5 被 t23 资源缺失阻塞**：t24/t25/t29/t30/t31/t32 无法执行；t20 按队长边界只预留 profile/transport 接口与 A5 draft 拒绝路径，报告如实写阻塞，不伪造通过。
3. **E2E 时间/稳定性**：headless Chrome + 走位对齐门 + 高等级角色改库回滚需在 t20 阶段留足证据与回滚脚本；`window.prompt` 在 headless 会触发 dialog，协议 UI 流程需处理或避开输入型动作。
4. **pvfWorker 在途修复**：t37 的 `pvfWorker.ts` 3 个 tsc 错误（437/448 `currentManifest`、580 `loadAudioXml` 缺 return）修好并 t38 pass 前，t20 不开始接线/构建。