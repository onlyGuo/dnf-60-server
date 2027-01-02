# 战斗体验复审 · 第 16 轮（t111 传送门落点/容差 + t112 提示体系第二批 + t110 回归；最终 tracked dist `index-DGmLzcPJ.js`）

- 审查者：`reviewer`；任务 `t114`（attempt `503cdb09-2873-4640-b80f-91c2a09e4fee`，Kind=work，需回填 verdict）；时间 2027-01-02 07:21–07:40（Asia/Shanghai）；工作区 `F:\Project\IdeaProject\dnf-60-server`。
- 被审：`t111`（web-engineer-1，attempt `98673b69-47f0-49ac-9a26-55e27293f6fd`，传送门落点/容差）、`t112`（web-engineer-1，attempt `af79798d-6248-496b-ba30-80d290905eb0`，0:12 分类/onMegaphone/onWhisper/NPC 菜单/Town Map 多行 tooltip），以及 **t110+t111+t112 合并后由 captain 07:20:22 重建的最终 tracked dist**。
- 依据：`docs/verify/t111-portal-return.md`（`f3d724646dff24fa…`，20,398 B，06:25:45）、`docs/verify/t112-hint-batch2.md`（`5682ee92c24115bc…`，20,597 B，07:19:33）、`docs/verify/t110-hint-batch1.md`（`2b1497146dfe028c…`，17,998 B，07:09:46；含 round-15 low 观察的更正）、`docs/verify/t113-run-acceptance.log`（1,182 B，07:24:40）、`docs/review/battle-feel/round-15.md`；t96 §4.5、t97 §6、t109 审计。
- 写范围：**只写本文件** + `%TEMP%` 探针/临时构建（`t114-build-<id>/`、`t114-gate*.json`、`t114-behavior*.json`、`t114-demo-*.json`、`t114-probe.mjs`、`t114-t110-probe.mjs`）。未改产品源码 / 测试 / audit 脚本 / dist / 其它文档；复跑门禁只写 `%TEMP%` 输出，captain 的 `run-acceptance` 自动产物（`scripts/acceptance/artifacts/*`、`docs/verify/t113-run-acceptance.log`）由该进程重写，未手工触碰。
- **不采信自述**：以下为本轮读码、真实 PVF 字节（`game-files/ch12/Script.pvf`，`web-client/tools/pvf_reader.py` 只读）、独立探针、独立测试/门禁/临时构建的结果。

---

## 0. 结论

**verdict = `pass`。** 最终 tracked dist 与当前源码的独立构建 **6/6 逐字节一致**；t111 的 `computePortalReturnPoint` 与 Java `TownCatalog.computeReturn` L130–182 逐行等价、`computePortalSpawn` 回指门分支已接入、±26/±38 与 `hitsPortal` 已移除、无回指门 fallback 链保留、`lineA.townPortalTrigger.yTolerancePx` 默认 6/provisional/可配置（非法回 6）、`main.ts` 触发只改 Y 容差且 `isMoving`/冷却/`(-1,-1)` 22px/`(-2,-2)` 未改；t112 的 0:12 分类与 `etc/chatsystem.etc` 实读枚举/分页一致、onMegaphone/onWhisper 与 `social.js` 的 0:130/0:65 布局一致（`attachCallbacks` 的 `wrap` 保留 `prev`）、NPC 菜单与 Town Map 多行 tooltip 与真实 PVF（world 1 → 洛兰/洛兰深处/比尔马克帝国试验场/悲鸣洞穴）及 PC 截图文案一致并对「黑暗玄廊」差异如实记录、未硬编码；t110 回归全部成立且其 round-15 的 R15-L1..L3 已在报告/注释中更正；t98–t107 锚点在最终字节上仍成立；全部测试与门禁独立复跑通过；captain 的 run-acceptance **17/17、385/385、fail 0**。无阻断/中风险代码缺陷；仅 4 条 low 文档/快照/测试深度观察（R16-L1..L4，不阻断）。

---

## 1. 快照与字节绑定（07:21 冻结；06:57 后无人工改动）

| 文件 | sha256 前 16 | 大小 (B) | mtime | 说明 |
|---|---|---|---|---|
| `dist/assets/index-DGmLzcPJ.js` | `f1708984d8f1ed06` | 758,533 | 07:20:22 | 最终入口；全哈希 `f1708984d8f1ed068114499ce2a69aa72858ddcf2e1d73e3753764573a6bad1e` |
| `dist/assets/pvfWorker-198r-1f8.js` | `3525c8f4ab49662b` | 88,440 | 07:20:22 | — |
| `dist/assets/index-CoKsg9pB.css` | `22f00de222a73bdf` | 5,040 | 07:20:22 | 未变 |
| `dist/index.html` | `88b5ca59ecf22c5c` | 5,057 | 07:20:22 | 引用 `./assets/index-DGmLzcPJ.js` |
| `dist/wasm/core.wasm` / `wasm_exec.js` | `59b75e7271e1ef37` / `4703f2fbe910e05f` | 5,133,579 / 17,567 | 07:52:14 / 21:29:03 | 未变 |
| `src/main.ts` | `e7e1ef49face6262` | 262,699 | 07:13:58 | t110+t111+t112 接线 |
| `src/pvfCatalog.ts` | `cfcdb261435e9f5c` | 137,461 | 06:37:36 | t110 `.str` API + t111 `computePortalReturnPoint` L134 / `computePortalSpawn` L1769 |
| `src/pvfWorker.ts` / `src/resourceManager.ts` | `8e5006a369720d14` / `180e4e469651aa6c` | 45,158 / 11,881 | 06:37:15 / 06:37:23 | 未变（t110） |
| `src/protocol/errorText.ts` | `c1bd464061e62a1b` | 13,705 | 07:08:45 | 相对 round-15 只更新顶部注释（R15-L3）；`getItemResultText`/`protocolFeedback` 行为未变 |
| `src/pvfPanels.ts` | `163d52053862784f` | 103,596 | 07:13:49 | t112 world tooltip 接入 |
| `src/hints/chatHint.ts` / `npcMenu.ts` / `worldTooltip.ts` | `74456c0fa9a55f39` / `3891a999b9502b62` / `85c22e3486c016a5` | 7,476 / 3,164 / 3,803 | 07:07:51 / 07:07:51 / 07:10:02 | t112 新模块 |
| `src/hints/guideBar.ts` / `hintTexts.ts` | `c26d473ebea047a2` / `5421edbbf6060c85` | 5,102 / 1,008 | 06:49:51 / 06:44:38 | t110 未变 |
| `src/dungeonEngine.ts` / `battleTiming.ts` / `data-pvf/monsterAi.ts` | `e855b2732afbb4a4` / `64fc811de79f5cbd` / `384f17f2a36bfca4` | 305,103 / 32,975 / 58,368 | 05:14:09 / 05:10:55 / 04:59:35 | 未变 |
| `src/data/physicsProfile.ts` | `a9731c74844ebc71` | 73,689 | 06:15:05 | t111 `townPortalTrigger` |
| `src/data/profiles/ch12.lineA.json` = `core/sim/profiles/ch12.lineA.json` | `5beac6f78bc3ad12` | 8,676 | 06:15:10 | 两副本字节一致；`townPortalTrigger {yTolerancePx:6, provisional:true}` |
| `src/data/profileData.ts` | `db59cb6aa54f7ea1` | 42,358 | 06:15:15 | 生成脚本产出 |
| `tests/battle/t111-portal-return.test.ts` / `t112HintBatch2.test.ts` | `c80d2018…`（报告值，18,088 B 06:19:47）/ `aff9891310cd6ee3` | 18,088 / 15,033 | 06:19:47 / 07:13:48 | 新测试 |
| `tests/battle/t99-portal-visuals.test.ts` | `13d332a66433da1d` | 10,546 | 06:15:53 | 末尾 y±6 改 profile 断言 |
| `src/a12Client.ts` / `protocol/dispatch.ts` / `protocol/callbacks.ts` / `protocol-ui/state.ts` | `d42312ef9d10a51f` / `30215a6e9137ca39` / `3ee3a53da31d517e` / `c62fac5fbfcc6ebd` | 58,241 / 32,877 / 11,394 / 23,662 | 08:10:03 / 04:18:46 / 04:18:19 / 04:36:38 | **未改**（t112 报告声明核对成立） |

- **改动范围**：07:00 以后变更的产品/测试文件只有 t112 的 `chatHint.ts`/`npcMenu.ts`/`worldTooltip.ts`/`pvfPanels.ts`/`main.ts`/`t112HintBatch2.test.ts`；另有 t110 的 `errorText.ts`（仅注释，07:08:45）、`t110-hint-batch1.md`（07:09:46）、`t110-*.json` 快照、`t112-hint-batch2.md`（07:19:33）与 captain 07:20:22 的 dist 重建；其余为自动 artifacts、`t113-run-acceptance.log`（07:24:40）与我的 `round-15.md`。
- **独立构建一致性**：`npx vite build --outDir %TEMP%\t114-build-<id> --emptyOutDir`（exit 0，1.52s）与 tracked dist 归一化后比对 **6/6 IDENTICAL**：`assets/index-DGmLzcPJ.js`（758,533 / `f1708984d8f1ed06`）、`assets/pvfWorker-198r-1f8.js`（88,440 / `3525c8f4ab49662b`）、`assets/index-CoKsg9pB.css`（5,040 / `22f00de222a73bdf`）、`index.html`（4,948→5,057 / `88b5ca59ecf22c5c`）、`wasm/core.wasm`（5,132,890→5,133,579 / `59b75e7271e1ef37`）、`wasm/wasm_exec.js`（16,992→17,567 / `4703f2fbe910e05f`）；tracked 无多余文件、`extra in tracked: []`。**旧 `index-BlZU7o4C.js` 已不存在**（`Test-Path` false），`dist/assets` 仅 `index-DGmLzcPJ.js` / `index-CoKsg9pB.css` / `pvfWorker-198r-1f8.js`。
- 临时构建目录路径存 `%TEMP%\t114-build-dir.txt`。

---

## 2. t111（传送门落点 / 容差）复核 —— 通过

### 2.1 Java ↔ TS 逐行核对（`TownCatalog.java` L130–182 ↔ `pvfCatalog.ts` L134–161）

| Java `computeReturn` | TS `computePortalReturnPoint` | 核对 |
|---|---|---|
| `inVirtual` 行 `p.length>=4` 且四个 int 可解析才累加 `minX=min(x)`、`maxX=max(x+w)`、`minY=min(y)`、`maxY=max(y+h)`；`foundWalk` 仅此段置位 | 遍历 `walkRects`，跳过非对象/非有限数，`minX/Math.min(r.x)`、`maxX/Math.max(r.x+r.w)`、`minY`、`maxY` 同式；空或全部非法 → `null` | 一致（TS 以 `walkRects` 为 Java 的 `[virtual movable area]` 并集；`.til` 派生来源差异见报告 §2.2/§7#5，已如实记录） |
| `int midX = (minX + maxX) / 2;`（向零截断） | `const midX = Math.trunc((minX + maxX) / 2)` | 一致（负数按向零，不是 `Math.floor`） |
| `int portalMid = px + pw / 2;` | `const portalMid = portal.x + Math.trunc(portal.w / 2)` | 一致 |
| `int rx = portalMid >= midX ? px - 75 : px + pw + 75;` | `let rx = portalMid >= midX ? portal.x - 75 : portal.x + portal.w + 75` | 一致（含 `>=`） |
| `int ry = py + ph / 2;` | `let ry = portal.y + Math.trunc(portal.h / 2)` | 一致 |
| `if (rx < minX + 40) rx = minX + 40; if (rx > maxX - 40) rx = maxX - 40; if (ry < minY + 20) ry = minY + 20; if (ry > maxY - 20) ry = maxY - 20;` | 同四行、同顺序 | 一致（含先 `+40` 后 `-40` 的覆盖顺序） |
| `if (foundPortal && foundWalk)` 才写 `returnX = (short) rx; returnY = (short) ry`；否则不写 | 无 walk → `null`；有值返回 `{x, y}` | 一致（数值均为整数时 `(short)` 与 TS 返回整数等价；`computePortalSpawn` 侧 `Math.round` 对整数无影响） |
| Java 选门：`tv == -1 && ta == -1` 的**最后一条** | 调用方传「回指门」`recip`（`targetVillage===srcV && targetArea===srcA`） | **选门口径不同，已在报告 §2.2 第 1 条/§7#4 如实列为语义边界**；本任务按 t96 §4.5#4「回指门」实现，`safeReturn`/副本返回链路未接，未谎称端到端复现 Java 选门 |

### 2.2 `computePortalSpawn` 接入与移除项

- `computePortalSpawn`（`pvfCatalog.ts:1769` 起）回指门分支：`const pt = computePortalReturnPoint(recip, dstMap.walkRects); if (pt) { let dir = 5; if (!(recip.w > recip.h * 1.4) && recip.x + recip.w * 0.5 >= dstMap.width * 0.5) dir = 3; return { x: Math.round(pt.x), y: Math.round(pt.y), dir } }`；`dir` 规则标 provisional（C# 未给朝向）。无回指门或 `pt===null` 时回落既有 fallback 链（`areaDef.areaType==='gate'` → gateSpawnX/Y；`walkRects[0]` → `x+min(180,w*0.5)`、`y+h*0.5`；否则 `(474,234)`）——读码确认未改。
- **±26/±38 与 `hitsPortal` 已移除**：`rg "hitsPortal|y + h + 26|y - 26|\+ 38|- 38"` 在 `pvfCatalog.ts` 无命中；测试 `T111-ANCHOR` 也断言四种旧表达式不在。
- **独立探针**（`%TEMP%\t114-probe.mjs`，walk `[0,1200]×[160,460]`）：`(400,140,100,40)→(575,180)`、`(700,140,100,40)→(625,180)`、`(550,140,100,40)→(475,180)`（恰中点走 `>=` 左减）、`(0,250,40,100)→(115,300)`、`(1160,250,40,100)→(1085,300)`、`(-200,150,100,40)→(40,180)`、`(1400,150,100,40)→(1160,180)`、`(300,-500,100,40)→(475,180)`、`(300,500,100,40)→(475,440)`；空 `walkRects` → `null`。与测试/报告 §2.3 表一致。

### 2.3 `lineA.townPortalTrigger.yTolerancePx` 与 main.ts 触发

- `physicsProfile.ts:407-423`：缺失 → 6（不告警）；`isNum(v) && v >= 0` → 取该值；否则 `laWarnings.push('lineA.townPortalTrigger.yTolerancePx 非法…：使用显式默认 6（t111）')` 并回 6；`provisional: true`；`source` 来自 JSON 或默认。独立探针：`DEFAULT_PHYSICS_PROFILE.lineA.townPortalTrigger = {yTolerancePx:6, provisional:true}`；`CH12_LINEA.townPortalTrigger = {yTolerancePx:6, provisional:true, source:…}`；覆盖 `0→0`、`12→12`、`-3→6 且 warnings 含 yTolerancePx`、字符串 `'6'→6`。
- `main.ts:2454`：`const portalTriggerYTol = this.physicsProfile.lineA.townPortalTrigger?.yTolerancePx ?? 6`；`:2457` `this.selfY >= p.y - portalTriggerYTol && this.selfY <= p.y + p.h + portalTriggerYTol`（X 仍 `[p.x, p.x+p.w]`）；紧随 `} else { this.selfMotion = 'rest'` → 触发块仍在 `if (isMoving)` 内。**未改**：`portalCooldownTicks <= 0` 门控、`for (const p of map.portals)` 首个命中 `break`、`triggerAreaPortal(p.targetVillage, p.targetArea)`；`triggerAreaPortal` 中 `(-1,-1)` 特判（L1921，冷却 45 L1922）与 `(-2,-2)` 特判（L1942）仍在（内推 22px 由 `T111-ANCHOR` 断言 `this.selfX += this.selfX < midX ? 22 : -22` 存在并通过）。

### 2.4 测试真实性与遗留

- 独立复跑 `tests/battle/t111-portal-return.test.ts` **7/7 pass**。`T111-JAVA-MIRROR` 的 `javaComputeReturnRef` 是测试内独立镜像（不调用产品函数），与产品函数在 4 组 rects × 9 个门位（含负坐标、奇数 h 截断）上 `deepEqual`；`T111-REAL-MAP` 读取真实 `map-mapsample.map.txt`（2 行 `[town movable area]`、2 行 `[virtual movable area]`）→ `(225,80)`/`(525,70)` → `computePortalSpawn` `(225,80), dir 5`；`T111-TRIGGER-PROFILE` 覆盖 0/12/非法 -3 并断言源码锚点；`T111-ANCHOR` 断言公式、移除项与 main 触发不变式。报告 §7 已如实列出遗留：`dir` 3/5 provisional、Java 取 `(-1,-1)` 最后一条 vs TS 回指门、`safeReturn` 未接、`walkRects` 来源差异（`.til` 派生）、fallback 链与 Java `safeReturn` 不同、`map-mapsample.map` 无 `(-1,-1)` 门（`T111-REAL-MAP` 仅验证公式与真实 walk 并集，不得据此声称端到端选门复现）。**无夸大**。

---

## 3. t112（0:12 分类 / onMegaphone / onWhisper / NPC 菜单 / Town Map 多行 tooltip）复核 —— 通过

### 3.1 `hints/chatHint.ts` 与真实 `etc/chatsystem.etc`（PVF 3,159 B，GBK 实读）

- 真实文件核对：枚举注释 0 NOTICE、1 PEER、2 PARTY、3 AREA、4 CHANNEL、5 PVP、6 GUILD、7 BUDDY、8 MEMBER、9 CHAOSROOM、10 PVP_TEAM、11 GM、12 MEGAPHONE、13 MEGAPHONE_UPPER、14 MEGAPHONE_CHANNEL、15 GM_MEGAPHONE、16..30 SYSTEM_*、31 CHAT_ONE_TO_ONE、32 HEART_CHAT、33 PVP_BUDDY、37 SYSTEM_WARAREA、38 USE_HEART_CHAT2（34..36、39..40 亦在注释中）；分页：第 1 页 `0 16 17 18 19 20 21 22 23 24 25 26 27 37 28 29 30 -1`；第 2 页 `11 12 13 14 15 38 -1`；第 3 页 tab「一般」`1 2 3 5 6 7 8 10 32`、tab「파티」`2 1`、tab「길드」`6 1`、tab「멤버」`8 1`、tab「귓말」`1`。`classifyChatMessage` 的 sys（actorId 0 / type 0 / 16..30 / 37）、horn（11..15 / 38）、chat tab（1→4、2→1、6→2、8→3、3/4/5/7/10/32/33→0、未知→0 并标「未知」）与该分页一致。
- 独立探针：`classify(3,123) → chat/tab0`；`(7,123) → chat`；`(6,123) → chat/tab2`；`(13,123) → horn`；`(99,123) → chat`；`describeWhisper({type:1,error:1,name:'甲'}) → sys「[悄悄话] 甲 不在线」`；`error:77 → 「[悄悄话] 无法向 甲 发送：已被屏蔽」`。旧错误映射（3/7 当喇叭、6 当系统）不再存在。
- 说明：type 11（GM）归喇叭是按 chatsystem 第 2 页的页归属；实际 PC 表现未实测（报告 §7#1 已如实标注）；失败回执文案为说明性自造（PVF 无 key，报告 §3.1/§7#2 已标注）。

### 3.2 main.ts 接线与协议布局

- 读码：`main.ts:1780` `onChat` → `resolveChatSender` + `classifyChatMessage(msg.type, msg.actorId)` → sys 走 `pushSystemMsg`、horn 走 `box:'horn'` 金色、chat 走 `box:'chat', tab: route.tab`；`main.ts:1796` `onMegaphone` → `formatMegaphoneLine(m.name, m.text)` 写 `box:'horn'`；`main.ts:1801` `onWhisper` → `describeWhisper(m)` 写 chat/tab 或 `pushSystemMsg`；chatLogs 均限 150。`a12Client.ts:1307` `cb.onChat?.({type, actorId, text})`；`ChatMsg` 字段与 `msg.type/actorId/text` 一致。
- 协议布局核对：`social.js` `privateChat` 送达 `chatBody(wireType, 0, 发送者名, 文本)`、失败 `chatBody(wireType, err, name, text)`（err 1/77），`wireType = type===7 ? 1 : type`；`chatBody(type, err, name, text) = u8(type).u8(err).lenStr(name).u8(1).lenStr(text)`，与 `notify.ts:891-903` 的 `decodeWhisper`（`u8 type, u8 error, lenStrGbk name, [remaining>=1 ? u8 : skip], lenStrGbk text`）一致；`megaphone` 0:130 `u8(type).u8(channelId&0xFF).u16(actorId).lenStr(name).lenStr(text)` 与 `decodeMegaphone` 一致（均为既有解码，t112 未改 dispatch/callbacks/a12Client/state，哈希核对未变）。
- 回调链：`protocol-ui/module.ts` `init()` → `attachCallbacks(ctx.client.callbacks, this)`；`protocol-ui/state.ts:189-206` 的 `wrap` 先保存 `prev`，新回调先 `next(...)` 再 `prev?.(...)`；`main.ts:592 bindProtocolCallbacks()` 先于 `mountProtocolUi()`（`protocolUi.init`，L1834）注册 main 的 onWhisper/onMegaphone → 二者成为 `prev` 并被调用。t112 报告 §2 的描述成立。
- NPC 菜单：`main.ts:6004 buildNpcMenuItems` 有 `case 'passpad': pushItem('npc_passpad', NPC_MENU_LABELS.passpad)`（L6035）；`npc_itemShop`→`NPC_MENU_LABELS.itemShop`、`sera shop`→`cashShop`（`gmenu:cashshop`）；不再 `pushItem('npc_close','取消')`；返回 `orderNpcMenuItems(items)`；`renderNpcPopupMenu`（L6090）`const title = npcMenuTitle(def)`（L6096）；`executeButton` `npc_passpad`（L3025）→ 关闭菜单 + `showToast(NPC_PASSPAD_UNOPENED_TOAST, 160)` 占位（无协议/UI 伪造）。独立探针：`npcMenuTitle({name:'赛丽亚·克鲁敏',fieldName:'赛丽亚'})='赛丽亚·克鲁敏'`；`orderNpcMenuItems([...])` → `npc_talk, npc_shop:15, npc_learn_skill, npc_quest, npc_role:x, gmenu:cashshop, npc_passpad`（对话/物品店/学习技能/任务/其它 role/商城/设置二级密码）；不修改入参。`parseNpc` 的 `roles` 含 `passpad`（seria.npc `[role]` 实读有 `[passpad] 0`）。
- `hints/worldTooltip.ts` + `pvfPanels.ts` + `main.ts`：`formatWorldLevelLine(1,2)='Lv1~Lv2'`、`(5,5)='Lv5'`；`buildWorldTooltipLines(1,2,'洛兰',['洛兰','洛兰深处','比尔马克帝国试验场','悲鸣洞穴'])` → `['Lv1~Lv2','洛兰','洛兰深处','比尔马克帝国试验场','悲鸣洞穴']`（区域名与首副本同名去重）；`PanelTooltipReq`/`ActiveHoverTooltip` 增加 `kind:'world'`；`pvfPanels.ts:428-448` `ensureWorldTooltipDungeonNames` 异步 `loadWorldMap(worldId)` → `dungeonIds` → `loadDungeonDef(did)` 取 `name`（读 `readPvfText(dp, true)`，`<2::name_*>` 经 worker 解析）去重；悬停 L1151-1158 发 `kind:'world'` 且旧单行 `推荐 Lv.` 已无（`rg` 0）；`main.ts:5958-5960` 调 `renderWorldTooltip`（黑底白字/近似样式，空行不画）。
- **真实 PVF 核对**：`worldmap/worldmap.lst` 第 1 项 `1 GranFloris1.wdm`；`worldmap/granfloris1.wdm` `[dungeon]` = `1 -1`、`2 -1`、`1500 428`、`1501 4340`；`[name] <15::name_3805>`；`worldmap.chn.str` `name_3805` = 「格兰之森」；`dungeon.chn.str` `name_120=洛兰`、`name_130=洛兰深处`、`name_370=比尔马克帝国试验场`、`name_440=悲鸣洞穴`、`name_490=黑暗玄廊`；`dungeon.lst`：1→`Act1/Lorien.dgn`（`[name] <2::name_120>`）、2→`Act1/LorienInside.dgn`（`name_130`）、14→`Act2/DarkEntrance.dgn`（`name_490`）、1500→`Ancient/Vilmark.dgn`（`name_370`）、1501→`Ancient/ScreamingCave.dgn`（`name_440`）。即 world 1 的 PVF 副本名确为 4 个（洛兰/洛兰深处/比尔马克帝国试验场/悲鸣洞穴），PC `state-29` 截图的「黑暗玄廊」对应 dungeon 14 而非 world 1 列表——**t112 报告 §2.1 的数据差异描述成立，且代码未按截图硬编码**（`worldTooltip.ts` 注释与 `pvfPanels.ts` 只读 PVF）。`WORLD_AREA_NAMES[1]='洛兰'` 仍为既有硬编码（HINT-TIP-02 未做，报告 §2.1/§7#5 已如实列为遗留）；`pvfPanels` 无 `推荐 Lv.`。
- 独立复跑 `tests/battle/t112HintBatch2.test.ts` **5/5 pass**；`T112-TOOLTIP` 的副本名数组是测试内常量（不是从 PVF 读取），但真实 PVF 数据我已独立核对一致；`pvfPanels` 的加载链路以源码锚点验证（未做浏览器实测）。属测试深度说明（R16-L4）。

---

## 4. t110 回归与 round-15 观察的关闭

- t110 报告已更新（17,998 B `2b1497146dfe028c`，07:09:46）：§3 L53 行号改为 **L103**（R15-L1 关闭），§4 L64 改成「PVF `seria.npc` `[favorable relationship]` 段有 `[default favor] 2100` 等数据，但当前 `parseNpc` 未解析该段、PC 数值显示格式未实测 → 只显示『好感度：』标签」的表述（R15-L2 关闭），`errorText.ts` 顶部注释更新（R15-L3 关闭：`c1bd4640…`，13,705 B，07:08:45，行为函数与 round-15 核对一致），R15-L4 仍作为遗留记录（`HINT_TEXT_OVERRIDES` 仍 TS 常量）。
- 最终字节上独立探针（`%TEMP%\t114-t110-probe.mjs`，真实 PVF 文本）：`cleanPvfHintText(game_server_msg_133,'物品栏空间不足')` → 「物品栏空间不足！」；`parseTutorialInfoTexts` 找 index 6 → `raw='<4::tutorial_text_6>'`、`ref={table:4,key:'tutorial_text_6'}` → `tutorial_text_6` = 「请点击赛丽亚完成任务， 并接受奖励。」。`errorText` 的 `getItemResultText`/`protocolFeedback` 结构未变（ok → null；coin 失败 `resetPickup=true`、换房失败 `clearMoveMapWait=true`）。
- `tests/battle/t110HintBatch1.test.ts` **7/7**、`tests-protocol/t110-hint-text.test.ts` **7/7**、`tests/data-pvf/t110PvfString.test.ts` **7/7**、`tests-protocol/t98-feedback-text.test.ts` **4/4**，全部 pass。
- `main.ts` 中 t110 锚点最终位置：`loadHintTexts` L656（调用 L611）、`renderTownGuideBar` L6127（调用 L3720）、`def.hasFavor` L6181、`guide_bar_close` L2861；t112 增行后行号相对 t110/t111 报告快照有偏移（见 §5）。

## 5. 合并回归（t98–t107 锚点 + 门禁 + run-acceptance）

| 验证 | 结果 |
|---|---|
| `npx tsc --noEmit` / `npx tsc -p tests/data-pvf/tsconfig.json --noEmit` | **exit 0 / exit 0** |
| `tests/battle/t111-portal-return.test.ts` / `t112HintBatch2.test.ts` / `t99-portal-visuals.test.ts` / `t110HintBatch1.test.ts` | **7/7、5/5、4/4、7/7** |
| `tests/data-pvf/*.test.ts` | **168/168**（含 t110 7） |
| `tests-protocol/*.test.ts` | **72/72**（含 t110 7、t98 4） |
| `tests-protocol-ui/*.test.ts` | **32/32** |
| `tests/battle/*.test.ts` | **137/137**（含 t99 4、t100 6、t102 6（含 T102-REAL-ANI-R13）、t103、t107 相关、t110 7、t111 7、t112 5） |
| `tests/physics/*.test.ts` / `tests/acceptance/*.test.ts` / `tests-integration/*.test.ts` | **47/47 / 41/41 / 11/11** |
| `npm run test:wasm` | **ALL WASM GOLDEN PASSED：5 files, 1140 frames, 100% bit-exact vs native**（exit 0） |
| 主门禁 `scan-unverified-semantics.mjs --out %TEMP%\t114-gate.json` | **exit 0**；`{blockers:0,warnings:0,infos:50,consumedSemantics:107,fallbacks:132,fallbackConsumed:40,codeMagic:919,commentMagic:445,ignoredHits:463}`；coverage `discovered=67, scanned=14, missing=53` |
| 主门禁 `--strict` | **exit 0** |
| `--demo t49` | **exit 2**（预期：blockers 2 = `R1-unverified-used-as-behavior`+`R2-high-frequency-marker-restricts-gameplay`、coverage 99.98、t55 PASS） |
| 行为门禁默认 | **exit 0**；`{blockers:0,warnings:0,infos:0,models:4}`；moveSpeed 1052/0、attackSpeed 1052/0（`divide`、ratioRange 1..1）、hitReaction 2537/0、hitstun 292/0 |
| 行为门禁 `--strict` | **exit 0** |
| `--demo t48 / t80-attack-speed / t80-pushaside / t80-hitstun` | **均 exit 2**（t48：1 blocker `R9-behavior-drift`；其余 2 blockers `R9-behavior-drift,R9-opt-in-required`），预期 |
| 自检 `node --test scripts/audit/scan-unverified-semantics.test.mjs` | **21/21 pass** |
| captain `run-acceptance`（07:20:38 启动，日志 `docs/verify/t113-run-acceptance.log` 1,182 B 07:24:40） | **ACCEPTANCE PASSED：suites 17/17、tests 385/385、failed=0、skipped=0**；`artifacts/acceptance-report.json` 25,185 B 07:24:40 `db47fe1b6509e25e`；17 个阶段全部 passed（含 `behavior-drift-gate` passed 75,644ms、`unverified-semantics-gate` passed 141,371ms、`vite build` passed 4,888ms）；`artifacts/behavior-drift-gate-status.json` 15,567 B 07:24:35 `986600e8…` verdict=passed 3/3、modelsOk=true、sanityOk=true、helperOk=true；`unverified-semantics-gate-status.json` 3,235 B 07:23:20 `ba26bb83…` |

- 门禁 summary 与 t110/t111/t112 报告所述一致；coverage `missing` 由 t110 时 50 增至 53（t112 新增 `chatHint.ts`/`npcMenu.ts`/`worldTooltip.ts` 三个新模块不在 14 文件扫描清单，discovered 64→67）——见 R16-L1。
- 最终字节复核：dist `index-DGmLzcPJ.js` `f1708984d8f1ed06` 758,533 B 07:20:22 未变；`index-BlZU7o4C.js` 不在；我未重建/覆盖 tracked dist。

---

## 6. Findings / 低风险观察（均 low，不阻断 pass）

| ID | 严重度 | 位置 | 问题 | 建议 |
|---|---|---|---|---|
| **R16-L1** | low（文档） | `docs/verify/t112-hint-batch2.md` §6 | 只写主门禁 summary 与 t111 基线一致，未记 coverage 变化：新增 3 个 hints 模块进入 `coverage.missing`（missing 50→53、discovered 64→67；t114 实测）。summary 本身一致。 | 在 §6 补一句 coverage 67/14/53（新模块未在 14 文件扫描清单；与 t110 报告 §6#7 同因）。 |
| **R16-L2** | low（文档行号快照） | `docs/verify/t111-portal-return.md`、`t110-hint-batch1.md`、`t112-hint-batch2.md` | 各报告引用的 `main.ts`/`pvfCatalog.ts` 行号是各自交付/更新时快照；最终合并字节因 t110/t112 增行而偏移：t111 `main.ts:2358–2370`→当前 `2454–2464`、`pvfCatalog:1744–1773`→当前 `computePortalSpawn` L1769 起；t110 `L605/650/3693/6085/6138`→当前 `611/656/3720/6127/6181`；t112 `onMegaphone 1794`→`1796`（含注释范围 1794–1800 仍大致对上）。锚点内容均在，非缺陷。 | 引用时以最终字节的锚点/哈希为准；可在 t111/t110 报告补「行号随 t110/t112 合并后偏移，锚点仍 intact（t114 复核）」。 |
| **R16-L3** | low（文档快照） | `t111-portal-return.md` §7#8、`t112-hint-batch2.md` §4/§7#8、`t110-hint-batch1.md` §6 | 三份报告写「tracked dist 仍为 `index-BlZU7o4C.js` 05:35」是各自交付时快照；captain 07:20:22 已重建为 `index-DGmLzcPJ.js` 758,533 B（旧文件已删）。报告本身在重建前落盘，不算失实。 | 后续引用以最终 dist 为准；无需改报告（可在 t112 §7#8 追加一句「captain 已于 07:20:22 重建」）。 |
| **R16-L4** | low（测试深度说明） | `tests/battle/t112HintBatch2.test.ts` `T112-TOOLTIP` | 副本名数组（洛兰/洛兰深处/比尔马克帝国试验场/悲鸣洞穴）是测试内常量，`T112-TOOLTIP` 未从真实 PVF 读取；`pvfPanels` 的 `loadWorldMap`/`loadDungeonDef` 路径以源码锚点验证。我已独立用真实 PVF 核对 world 1 wdm/dungeon 列表与名称一致（§3.2），故不构成缺陷。 | 如需防回归，可后续加一条用真实 `worldmap/granfloris1.wdm` + `dungeon.lst`/`dgn` 夹具的断言；非必须。 |

**不构成 finding 的如实遗留**（报告均已记录，引用时勿写成 PC 事实）：0:12/0:130/0:65 的 PC 样式与分类实测未做、`chatsystem` 第 2 页含 11（GM）归喇叭的实际表现未实测；whisper 失败回执为说明性自造；「设置二级密码」仅入口占位（无协议/UI）；NPC 菜单去掉「取消」、其它 role 项排序为待证；Town Map tooltip 黑底白字样式近似、区域名仍硬编码 `WORLD_AREA_NAMES`（HINT-TIP-02 未做）、首次悬停副本名异步加载前只显前两行、PVF「悲鸣洞穴」与 PC「黑暗玄廊」差异待查证；传送门触发条件/`isMoving` 门控/冷却未 PC 实测、`yTolerancePx=6` 非 PC 实证、`dir` 3/5 provisional、选门口径/safeReturn/walkRects 来源差异；t110 的 `HINT_TEXT_OVERRIDES` 仍 TS 常量、`tutorialtip.etc` 仅解析未渲染、1:47 错误码不可得、引导条未接状态机/样式最小近似；t111/t112 均未做浏览器实机（本轮只做真实 PVF + 单测/门禁/临时构建，未复测浏览器观感）。

## 7. 复审边界与复现

- 未改产品源码 / 测试 / audit 脚本 / dist / 其它文档；只写本文件与 `%TEMP%` 探针/构建输出。
- 复现命令（cwd=`web-client`，除注明外）：

```powershell
npx tsc --noEmit
npx tsc -p tests/data-pvf/tsconfig.json --noEmit
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t111-portal-return.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t112HintBatch2.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts
node --experimental-transform-types --test tests/data-pvf/*.test.ts
node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test tests-protocol/*.test.ts
node --experimental-transform-types --import ./tests-protocol-ui/ts-resolve-hook.mjs --test tests-protocol-ui/*.test.ts
node --experimental-transform-types --import ./tests/acceptance/ts-resolve-hook.mjs --test tests/acceptance/*.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/*.test.ts
node --experimental-transform-types --import ./tests-integration/ts-resolve-hook.mjs --test tests-integration/*.test.ts
npm run test:wasm
node scripts/audit/scan-unverified-semantics.mjs --out "$env:TEMP\t114-gate.json" --quiet
node scripts/audit/scan-unverified-semantics.mjs --strict --out "$env:TEMP\t114-gate-strict.json" --quiet
node scripts/audit/scan-unverified-semantics.mjs --demo t49 --out "$env:TEMP\t114-demo-t49.json" --quiet
node scripts/audit/scan-behavior-drift.mjs --out "$env:TEMP\t114-behavior.json" --quiet
node scripts/audit/scan-behavior-drift.mjs --strict --out "$env:TEMP\t114-behavior-strict.json" --quiet
node scripts/audit/scan-behavior-drift.mjs --demo t48 --out "$env:TEMP\t114-demo-t48.json" --quiet
node scripts/audit/scan-behavior-drift.mjs --demo t80-attack-speed --out "$env:TEMP\t114-demo-t80-attack-speed.json" --quiet
node --test scripts/audit/scan-unverified-semantics.test.mjs
npx vite build --outDir "$env:TEMP\t114-build-<id>" --emptyOutDir
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs "$env:TEMP\t114-probe.mjs"
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs "$env:TEMP\t114-t110-probe.mjs"
```

`%TEMP%` 产物：`t114-build-dir.txt`、`t114-build-*/`、`t114-gate.json`、`t114-gate-strict.json`、`t114-behavior.json`、`t114-behavior-strict.json`、`t114-demo-{t49,t48,t80-attack-speed,t80-pushaside,t80-hitstun}.json`、`t114-probe.mjs`、`t114-t110-probe.mjs`；真实 PVF 文本导出在 `t110-real/`（t114 复用）。

---

## 8. 结论与建议

- **verdict = `pass`**：t111、t112 的实现与数据链、t110 回归、t98–t107 锚点、最终字节绑定、全部测试/门禁与 captain run-acceptance（17/17、385/385）均成立；未发现阻断/中风险代码缺陷。R16-L1..L4 为 low 文档/快照/测试深度观察，不阻断。
- 建议：captain 合并交付时采用当前 `index-DGmLzcPJ.js`（`f1708984d8f1ed06` 758,533 B）；后续浏览器复测引导条、好感度标签、失败提示、NPC 菜单（含「设置二级密码」占位 toast）、Town Map 多行 tooltip、传送门落点/触发观感，并关注「悲鸣洞穴 vs 黑暗玄廊」的 PC 数据源差异。
