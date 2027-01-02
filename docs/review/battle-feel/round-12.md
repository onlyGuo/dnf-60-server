# 战斗体验复审 · 第 12 轮（t103：拾取动作动画 GetItem.ani，t96 §2.1）

- 审查者：`reviewer`（web-engineer-2 直接请求的独立复审；团队任务列表无正式 t103-review 任务，按前例只读核对 + 写报告，不改产品/测试/dist/其它文档）；时间 2027-01-02 05:00–05:08（Asia/Shanghai）；工作区 `F:\Project\IdeaProject\dnf-60-server`。
- 被审任务：`t103`（web-engineer-2，completed，attempt `eb8fdbc4-39ae-4cd0-a6c4-04ed77e5bf93`）。
- 依据：`docs/reverse/pickup-portal-hint-assets.md` §2.1（t96）；`docs/verify/t103-pickup-animation.md`（`e98b3f80` 11,184 B 04:59:38）；`docs/verify/t103-gate.json`；`docs/verify/t103-behavior-drift.json`；`docs/review/battle-feel/round-10.md`（t98）；真实 `game-files/ch12/Script.pvf`（`pvf_reader` 直读）、`src/main/resources/scripts-ch12/{lib/proto.js,lib/drops.js,channel/1_4_SELECT_CHARACTER.js}`。
- 写范围：**只写本文件** 与 `%TEMP%` 产物（`t103-review-gate*.json`、`t103-review-behavior*.json`、`t103-review-build-*/`）。未改产品源码 / 测试 / dist / scripts / 其它文档；复跑门禁按设计重写 `scripts/audit/reports/*`（自动产物）。
- **不采信自述**：以下为本轮读码 + 独立测试/门禁 + 真实 PVF/服务端脚本核对。

---

## 0. 结论

**verdict = `pass`。** t103 的 `[getitem motion]` → `GetItem.ani` 数据链、0:39 self-only 触发、非阻断 overlay、按 `.ani totalMs` 计时（200/150ms；法师 2 帧）、旧 3 参兼容与 t98 掉落/飘字语义保持、`main.ts` 透传、测试与门禁均经独立复核成立；范围合规、无过度声明；无阻断/中风险。4 项 low 观察（R12-L1..L4）+ 2 项说明。

**并行快照提示（非 t103 缺陷）**：我 05:01–05:04 复跑全量时，并行 `t102`（web-engineer-1，in_progress）已把 `monsterAi.ts` 改到 `384f17f2` 58,368 B 04:59:35（默认 divide），导致旧 attackSpeed 断言暂红：data-pvf **158/161**（3 项：`decideMonsterAction` 220/520、`t48 attackSpeedScale`、`t84/F7 divide`）、battle **111/112**（`T80-SA2-02`）、acceptance **40/41**（`AI-06`）。**均与 t103 无关**（t103 未改 `monsterAi.ts`）；在 t102 改 `monsterAi.ts` 前（t103 报告快照 04:57–04:59）这些套件为 161/161、112/112、41/41。**t103 自身两个测试在并行改动后的当前字节仍 4/4、11/11 通过；t98（6/6、4/4）与 t101（5/5、6/6）回归测试亦通过。**

**T98-F1 延续**：tracked `dist` 仍未重建（`index-CceF_ZJN.js` `20e40a6f…` 736,625 B 22:22:36 未动）；独立构建当前源码得 `index-CZj8kwZ_.js` 743,480 B（`2a51bdd1…`）、`pvfWorker-D416Pj9L.js` 88,188（`18ff274f…`）、`index.html` `1e32ca82…`——**t103 的 GetItem.ani 表现不在 tracked dist 中**，需 captain 合并后统一重建 dist 再做浏览器像素/观感复测（t103 报告 §4.2 已如实写）。

---

## 1. 快照（05:00 与 05:04 核对；并行 t102 仍在落盘）

| 文件 | sha256（前 16） | 大小 (B) | mtime | 说明 |
|---|---|---|---|---|
| `web-client/src/data-pvf/chrParser.ts`（t103） | `9515dd52baf4e217` | 13,029 | 04:46:49 | 未变 |
| `web-client/src/pvfCatalog.ts`（t103；**05:03:20 被并行 t102 再改**） | `9379bb821e7dd9a7` | 134,300 | 05:03:20 | t103 快照 `ce7d9ea6fe973118` 133,502 04:50:44；当前 t103 锚点 intact（`getitemAniPath/pickupAniPath/pickupAnimTotalMs/ensurePaperdollMotion(rig,'getitem')` 共 10 处命中），当前字节重跑 t103 测试 4/4、11/11 |
| `web-client/src/dungeonEngine.ts`（t103） | `f3fde2717524023e` | 302,296 | 04:56:19 | t98 后 6b1b27ca 298,646 → +3,650 B（t103 段） |
| `web-client/src/main.ts`（t103） | `d3b2214279aaa703` | 251,023 | 04:54:08 | t98 后 302184b2 250,735 → +288 B（onItemPickedUp 透传） |
| `web-client/src/data-pvf/index.ts` | `5a75dd86470b88fb` | 826 | 04:38:14 | 未变 |
| `web-client/src/data-pvf/monsterAi.ts`（**并行 t102**） | `384f17f2a36bfca4` | 58,368 | 04:59:35 | t101 时为 d432a47c 56,611；与 t103 无关 |
| `web-client/tests/data-pvf/t103PickupMotion.test.ts` | `72cba2188f78a927` | 5,482 | 04:54:30 | 新 |
| `web-client/tests/battle/t103PickupAnimation.test.ts` | `e82f39f38f5e895e` | 17,354 | 04:57:22 | 新 |
| `docs/verify/t103-pickup-animation.md` | `e98b3f80c316ce9a` | 11,184 | 04:59:38 | 报告 |
| `docs/verify/t103-gate.json` | `a1d37ca63b1b95d6` | 676,710 | 04:58:43 | 快照 `{...,codeMagic:913,commentMagic:426,ignoredHits:457}` |
| `docs/verify/t103-behavior-drift.json` | `efa47c47f8993c71` | 3,093,913 | 04:58:56 | — |
| `web-client/dist/assets/index-CceF_ZJN.js` / `index.html` | `20e40a6f…` / `f63fda2b…` | 736,625 / 5,057 | **22:22:36** | **未覆盖**（未重建） |

- `a12Client.ts` `d42312ef` 08:10:03 未变（0:39 自 t96 已解析 `objId/actorId/isGold/goldAmt`）；`protocol/dispatch.ts` `30215a6e` 04:18:46 未变；`callbacks.ts` `3ee3a53d` 04:18:19 未变；`tests/acceptance/data-acceptance.test.ts` `d87689f4` 21:14:25 未变；`scripts/audit/scan-unverified-semantics.mjs` `95b7b459` 未改。**t103 未越界**。
- 夹具（真实 PVF 导出）：`swordman.chr.txt` 18,913 B / `priest.chr.txt` 17,520 / `mage.chr.txt` 15,583 / `fighter.chr.txt` 16,050 / `thief.chr.txt` 19,904 / `atgunner.chr.txt` 16,830（6 份新）；`gunner.chr.txt` 12,953、`atfighter.chr.txt` 23,419 为既有；`getitem-swordman.ani.bin` 114、`getitem-priest.ani.bin` 112、`getitem-mage.ani.bin` 158。

---

## 2. 重点核对（逐项）

### ① `.chr [getitem motion]` 相对路径解析 / 大小写不敏感 / 缺键退化 —— 成立
- `chrParser.ts:369` `getitemMotion: motions['getitem motion']?.[0]`（字段 L81-84）；`motions` 原本就收任意 `* motion` 键（行键值 L243-244、块 L285/L327），t103 仅显式化，旧语义不变（八职业夹具实测：swordman/gunner/fighter/mage/priest/thief → `Animation/GetItem.ani`；atgunner/atfighter → `ATAnimation/GetItem.ani`）。
- `pvfCatalog.ts`：`JobClassMeta.getitemMotion/getitemAniPath`（L222-224）；`init()` 对缺 `[getitem motion]` `.chr` 记 `recordDiagnostics('chr:'+cpath, {code:'chr.getitemMotionMissing', level:'warn', ...})`（L841-849）并**不阻断**；回填 `...(chrParsed.getitemMotion ? { getitemMotion, getitemAniPath: resolveRelativePvfPath(cpath, chrParsed.getitemMotion) } : {})`（L866-867）。`resolveRelativePvfPath`（pvfFormat:119）先 `normalizePvfPath`（lowercase、`\`→`/`）再拼 `.chr` 所在目录 → 大小写不敏感：`character/fighter/atfighter.chr` + `ATAnimation/GetItem.ani` → `character/fighter/atanimation/getitem.ani`（测试断言 + 独立核对）。
- 缺键：合成最小 `.chr` → `getitemMotion=undefined`、不抛错（t103PickupMotion 测试 3 通过）；`buildPaperdollRig` 无 `getitemAniPath` 时不设 `pickupAniPath/pickupAnimTotalMs`、不预载 getitem（t103PickupAnimation 测试 2 通过）。

### ② `onItemPickedUpPacket`：旧 3 参兼容 + self-only 播放 + t98 语义保持 —— 成立
- 签名（`dungeonEngine.ts:1610-1617`）`(objId, isGold, goldAmount, actorId?, selfActorId?, selfRig?)`；**t98 的掉落移除/飘字逻辑在 self 判定之前无条件执行**（`:1620-1643`：`pendingPickupObjIds` 按 objId 移出、`drops` splice、金币 `+N 金币`/物品 `获得 [name]` 飘字）。
- self 条件 `if (actorId !== undefined && selfActorId !== undefined && actorId === selfActorId)`（`:1646`）：`total = selfRig?.pickupAnimTotalMs ?? 0`；`selfRig?.pickupAniPath && total > 0` → `pPickupAnimActive=true; pPickupAnimMs=0; pPickupAnimTotalMs=total`；否则 `warnOnce('pickup.getitem.missing.'+job, '[t103] 自机 job=… 无 [getitem motion] / GetItem.ani 不可用 → …')` 不抛错。非 self → 静默不播（`:1646` 条件不成立）。
- **actorId 同源独立核对**：服务端 `proto.js:169 actorId(characterId) = Number(characterId) & 0xFFFF`；`1_4_SELECT_CHARACTER.js:54` 选角回包 `.u16(P.actorId(ch.id))` → 客户端 `a12Client.dispatch id===4` 解析 `actorId = r.u16()`（L839-841）→ `main.ts:898 this.selfActorId = info.actorId`；0:39 服务端 `drops.js:1065 actor = P.actorId(ch.id)`，`grant` 中 `s.notify(0:39, w)` 写 `u16(drop.obj).u16(actor)`（`:1094` 附近）→ 客户端 `a12Client.ts:1551-1557` 解 `objId u16 + actorId u16 + isGold u8 + goldAmt u32`。**同源同编码，self 判定成立**（不是拿角色 id 与服务端浮点/索引混比）。
- 旧 3 参兼容：`tests/battle/t98-feedback-wiring.test.ts` 两处 3 参调用（`onItemPickedUpPacket(301,false,0)` 等）独立重跑 **6/6** 通过；t103PickupAnimation 测试 9 亦断言 3 参 → 移除掉落/飘字、`pPickupAnimActive=false`、无 `[t103]` 告警。
- 0:39 只由服务端入包成功时发（`drops.js grant`：背包满仅 `s.reply(1:46 {0,4})`，无 0:39、不删掉落；成功先 notify 0:39 再 reply {1}）；与 t98 的 FIFO 复位语义一致（独立重跑 t98 6/6 通过）。

### ③ overlay 不改状态 / 按 `.ani totalMs` / 法师 2 帧 / 播完回原状态 / 换房重置 —— 成立
- 字段 `pPickupAnimActive/pPickupAnimMs/pPickupAnimTotalMs`（`:909-911`）；`tickPickupAnim(dtMs)`（`:1672-1681`）：`if (!active) return; ms += dtMs; if (ms >= total) { active=false; ms=0; total=0 }`——**只动 3 个 overlay 字段**，不写 `pMotion/pMotionMs/activeAction/输入`。`stepDungeon` 开头 `this.tickPickupAnim(dtMs)`（`:1822`，在任何输入/移动/攻击处理之前；顺序上先推进计时，播完同 tick 即回原动作）。
- 换房重置：`onDungeonRoom`（`:1280-1282`）与 `onDungeonRoomRevisit`（`:1517-1519`）三字段清零；无跨房间残留。
- 绘制点（`:5903-5917`，外层 `if (pctx.selfRig && this.pAlive)` 守卫 → `selfRig` 非空）：`pickupActive = this.pPickupAnimActive && pctx.selfRig.readyMotions.has('getitem') && !!pctx.selfRig.pickupAniPath`；`animClock = pickupActive ? this.pPickupAnimMs : (this.pDashing ? this.pMotionMs*1.55 : this.pMotionMs)`；`drawPaperdoll(r, pctx.selfRig, pickupActive ? 'getitem' : this.pMotion, sx, sy, animClock, this.pFacingLeft, this.pz)`；`return` 的 topY 不变（仅动作替换）。`PaperdollMotion = string`（pvfCatalog:227）→ `'getitem'` 类型通过（tsc 0）。`drawPaperdoll`（:2232）`stem = motion==='attack'?'attack1':motion.toLowerCase()` → `'getitem'`；body 层用 `sampleAniFrame(bodyAni, elapsedMs)` 得 `syncedFrameIdx` 同步各层——法师 2 帧 50+150 按 elapsed 自动换帧（50ms→帧 1），其它 1 帧层用 `min(syncedFrameIdx, len-1)` 限幅。
- `ensurePaperdollMotion(rig,'getitem')`（:2119-2145）：`stem='getitem'`（`.toLowerCase().replace(/\.ani$/i,'')`）；逐层 `l.anis['getitem'] = ${l.layerDir}/getitem.ani`；`readAnis` + `loadImg`（`formatAniImageTemplate(tpl, l.varA, l.varB)`）；`readyMotions.add('getitem')`。`buildPaperdollRig`（:2100-2105）：仅 `meta?.getitemAniPath` 时设 `rig.pickupAniPath`、`await ensurePaperdollMotion`、`getCachedAni(meta.getitemAniPath)` 的 `totalMs > 0` 才设 `rig.pickupAnimTotalMs` → 缺 body 动画时不播 + 引擎 warnOnce；测试 2 断言无 `getitemAniPath` 时 `pickupAniPath/pickupAnimTotalMs=undefined` 且 `readyMotions.has('getitem')===false`。
- 真实 `.ani` 时长核对（独立比对真实 PVF 字节）：**3 个 `.ani.bin` 与 `Script.pvf` 原条目逐字节相同**（`character/swordman/animation/getitem.ani` 114 B `d112690c…`、priest 112 B `7c15034c…`、mage 158 B `740098cd…`）；解析值 剑士 1 帧 200ms（spr 158, x −232, y −333）、牧师 1 帧 150ms（spr 163）、法师 **2 帧 50+150=200ms**（spr 53/54）、`loop=false`——与 t96 §2.1 表一致，`pickupAnimTotalMs` 来自 `.ani totalMs` 非写死。
- 真实 `.chr` 覆盖率：8 个职业 `.chr` 全有 `[getitem motion]`（t103PickupMotion 测试 1 断言 8/8；真实 PVF 中 `character/**/swordman.chr` 等存在）；`sample/charactersample.chr` 的 `BodyGetItem.ani` 不在 t103 范围（t96 §2.1 已注样本无该 `.ani`）。

### ④ `main.ts` 透传 —— 成立
- `main.ts:1553-1557`：`onItemPickedUp: (objId, actorId, isGold, goldAmount) => { this.dungeon.onItemPickedUpPacket(objId, isGold, goldAmount, actorId, this.selfActorId, this.selfRig) }`；`selfActorId`（`:334`，`:898` 选角回包赋值）与 `selfRig`（`:341`，`:939/966/1028/5108` 赋值）既有字段；`a12Client.ts:326` 回调签名 `(objId, actorId, isGold, goldAmount)` 与 main 形参顺序一致。t98 的 4 个回调（`onGetItemResult/onMoveMapResult/onDropItemResult/onDropItem`）紧邻其后未动（独立重跑 t98 6/6 通过）。
- 全仓 `onItemPickedUpPacket(` 调用点：`main.ts` 1 处 + 测试（t98 3 参 ×2、t103 多组）——无遗漏路径。

---

## 3. 测试真实性（独立复跑）

| 项 | 结果 |
|---|---|
| `npx tsc --noEmit` | exit 0 |
| `tests/data-pvf/t103PickupMotion.test.ts` | **4/4**（两轮：05:01、05:04 当前字节均 4/4） |
| `tests/battle/t103PickupAnimation.test.ts` | **11/11**（两轮均 11/11） |
| `tests/battle/t98-feedback-wiring.test.ts` / `tests-protocol/t98-feedback-text.test.ts` | **6/6 / 4/4**（t103 后无回归） |
| `tests/battle/t101ActMonsterAnis.test.ts` / `tests/data-pvf/t101ActParser.test.ts` | **6/6 / 5/5**（无回归） |
| `tests/physics/*.test.ts` | **47/47** |
| `tests/data-pvf/*.test.ts`（当前字节，含并行 t102 改动） | **158/161、3 fail**：`decideMonsterAction` 220/520、`t48 attackSpeedScale` 550/1300、`t84/F7 divide`——均为 attackSpeed 相关旧断言，**t102 并行所致，非 t103**（t103 未改 `monsterAi.ts`） |
| `tests/battle/*.test.ts`（当前字节） | **111/112、1 fail**：`T80-SA2-02`（同上，t102 并行） |
| `tests/acceptance/*.test.ts`（当前字节） | **40/41、1 fail**：`AI-06`（同上，attackSpeed 默认值） |
| 主门禁 default | exit 0；当前 summary `{blockers:0,warnings:0,infos:50,consumedSemantics:107,fallbacks:132,fallbackConsumed:40,codeMagic:915,commentMagic:425,ignoredHits:463}`、`coverage 61/14/47`；**t103-gate.json 快照为 `{…,codeMagic:913,commentMagic:426,ignoredHits:457}`**（差异因并行 t102 04:59:35 改 `monsterAi.ts` 代码/注释；blockers/warnings/infos/coverage 一致） |
| 主门禁 `--strict` | exit 0 |
| 行为门禁 default / `--strict` / `--demo t48` | exit 0（`{0,0,0,models:4}`）/ exit 0 / **exit 2**（R9 反例保持） |
| 临时 outDir 构建（`npx vite build --outDir %TEMP%\t103-review-build-* --emptyOutDir`，05:03） | exit 0；`index-CZj8kwZ_.js` **743,480 B**（`2a51bdd1…`）、`pvfWorker-D416Pj9L.js` 88,188（`18ff274f…`）、`index.html` `1e32ca82…`、CSS 5,040、`core.wasm` 5,133,579、`wasm_exec.js` 17,567；**与 tracked dist（`index-CceF_ZJN.js` 736,625 / `f63fda2b…`）不同**（未重建） |

**测试真实性审阅**：
- `t103PickupMotion`（4 项）：真实 8 个 `.chr.txt` 夹具 `parseChrScript` → `getitemMotion` + `motions['getitem motion']`；真实 `resolveRelativePvfPath` 断言 4 条（含 `atfighter` 的 `atanimation`）；缺键合成 `.chr` 不抛错；真实二进制 `parseBinaryAni` 断言帧数/时长/loop/images/spriteIndex/posX/posY（3 个 `.ani.bin` 已独立核对与 PVF 字节一致）。**真实函数 + 真实数据，非自证**。
- `t103PickupAnimation`（11 项）：用**真实 `PvfCatalog.getPaperdollRig`**（stub 仅提供 anis 缓存/loadImg 计数；`makeRigCatalog` 注入 jobs meta）断言 pickupAniPath/pickupAnimTotalMs 200/150/200、`body.anis.getitem`、缺动作不预载/不设字段；用**真实 `PvfDungeonEngine`**（`makeEngine` stub renderer 等）验证 0:39 self 触发/非 self 不播/旧 3 参/缺动作 warnOnce 一次（同 key 去重）/selfRig=null 不抛错/中途再拾取重播/金币飘字；`tickPickupAnim` 边界（100+99.9+0.1=200 结束、150 在 120 仍播、+30 结束、结束后无副作用）；**真实 `stepDungeon`**（`makeStepHarness` 走 `onDungeonInfo/onDungeonRoom` 真实路径，`pctx.selfRig` 为带 pickupAniPath/200ms 的 rig；`stepDungeon(100)+stepDungeon(100)` → active false、pPickupAnimMs 0、pMotion 仍 'stay'、drops 空）；源码锚点（`tickPickupAnim(dtMs)`、`pickupActive` 条件、`pickupActive ? 'getitem' : this.pMotion`、`pPickupAnimActive = true`、main 透传正则）。**无自证循环**；仅 `makeStepHarness` 的 `catalog`/`res` 是 stub（隔离正常），`stepDungeon` 本身真实执行。

---

## 4. Findings / 观察（均低，不阻断）

### R12-L1（low）—— 无 `getitem.ani` 的装备层在拾取 150/200ms 期间不绘制（不回退 stay）
- `drawPaperdoll`（pvfCatalog:2283-2290）：`motionIsReady` 为 true（`readyMotions.has('getitem')`，`ensurePaperdollMotion` 末尾无条件 `add`）时，`ani = directAni ?? (stem==='dash' ? … : undefined) ?? (!motionIsReady ? getCachedAni(layer.anis.stay) : undefined)` → 无 `getitem.ani` 的层 `ani=undefined` → `continue`（不画）。真实 PVF 统计（`pvf_reader` 全量 `equipment/character/**/*.ani` 76,579 个）：**640 个层目录中 635 个有 `getitem.ani`**（635 个有 stay.ani），仅 **5 个无**：`equipment/character/common/title/titleanimation`、`equipment/character/common/title/etcanimation`、`equipment/character/swordman/weapon/club/lclubb`、`equipment/character/swordman/weapon/club/lclubc`、`equipment/character/mage/weapon/pole/lancec`。若角色当前层含这 5 个之一，拾取动作期间该层会短暂不显示（150/200ms）。属 t103 报告 §4.3「装备层对齐未逐层像素验证」的一部分，非阻断；建议在遗留注明或后续像素复测。

### R12-L2（low，口径）—— 复跑套件时并行 t102 导致旧断言暂红；t103 报告数字为 04:57–04:59 快照
- 见 §0/§3：当前字节 data-pvf 158/161、battle 111/112、acceptance 40/41 的 4 个失败均为 `attackSpeed`/`decideMonsterAction` 相关旧断言，由并行 t102（in_progress，04:59:35 改 `monsterAi.ts` 为默认 divide）引起；t103 报告写「data-pvf 161/161、battle 112/112、acceptance 41/41」是 t102 落盘前快照，**非不实**。门禁 `t103-gate.json` 的 codeMagic 913→当前 915、commentMagic 426→425、ignoredHits 457→463 同因并行改动。建议 captain 在 t102 完成后统一重跑全套并刷新 artifacts。

### R12-L3（low）—— 缺动作 warnOnce 的 key 依赖 `selfRig?.job`，selfRig 为 null 时 key 用 `none`
- `dungeonEngine.ts:1654-1655`：`warnOnce('pickup.getitem.missing.' + (selfRig?.job ?? 'none'), ...)`。若某次 0:39 到达时 `selfRig` 尚 null（或 job 未就绪）→ 以 `…missing.none` 记一次；之后 rig 正常但缺动作 → 以 `…missing.0` 再记一次（不同 key，各一次）。诊断噪声轻微、不影响行为（不播 + 不抛错，测试断言了 job=0 同 key 只一次、null 不抛错）。可保留；若要严格每次会话只一次，可把 key 固定为 `pickup.getitem.missing`（会损失 job 信息）或在 selfRig 就绪后再判。

### R12-L4（low，口径）—— `.chr` 夹具与 PVF 原文非逐字节相同（编码/注释差异）
- 独立核对：3 个 `.ani.bin` 与 PVF 条目**逐字节相同**；`.chr.txt` 夹具与 PVF CP949 原条目不同——新导出的（swordman/priest/mage/fighter/thief/atgunner）为「CP949→UTF-8」且保留 CRLF（如 swordman：PVF 18,226 B → 夹具 18,913 B，首行文本一致），`gunner.chr.txt`（12,953 B）为 t5 既有夹具带 `// fixture:` 头注释。解析器 `parseChrScript` 对 8 个 `.chr` 的 `[getitem motion]` 均正确解析（测试 1 通过）。属夹具导出说明，建议 README 写明「新 .chr 夹具为 CP949→UTF-8（保留原换行）；gunner/atfighter 为旧夹具（带注释头）」。

### 说明（非 finding）
- **金币 0:39 也播放 GetItem.ani**：`onItemPickedUpPacket` 对 `isGold` 不区分，self 0:39 即播（测试 6 覆盖金币飘字 + 动画重播）。t96 §2.1 只证 `GetItem.ani` 是通用拾取动作；PC 对金币自动拾取（44px 自动）是否也播同一动作**未实测**（t103 报告 §4 未单列此点）。建议在遗留注明「金币自动拾取时每 0:39 重播 200ms overlay（会打断正在播放的拾取动作并重播），PC 行为未实证」。
- **0:39 时机**：动画在 0:39（服务端入包成功）而非按键/发送瞬间触发；t96 §2.1 未证 PC 的精确时机，t103 按任务「0:39 actorId===self 时播放」实现，口径一致。
- **掉落飞入/消失动画**、装备层逐层像素对齐、浏览器观感：t103 报告 §4.1-4.3 已如实列为未做/未实证，未写成 PC 事实或「已修」。

---

## 5. 遗留 / 口径（如实）

- t103 报告遗留复核同意：掉落飞入/消失动画未实测（不臆断）；未做浏览器像素复测（tracked dist 未重建）；装备层 `getitem.ani` 对齐未逐层像素验证；仅自机播放（队友/其它玩家不绘纸娃娃，0:39 广播不播动作）；`actParser.ts` 仍不在扫描清单（t101 遗留，missing 47 未变）；t101 reviewer low 观察未改。补充 R12-L1（5/640 缺 getitem.ani 层在拾取期间不绘制）、说明（金币自动拾取重播未实证）。
- 未在范围：`a12Client`/`dispatch`/`callbacks`（未改，0:39 自 t96 已解析 actorId）；`monsterAi`（t102 范围）；`scripts/audit`/`scripts/acceptance`/`tests/acceptance`/Java/game-files/tracked dist 未动。
- **口径**：`GetItem.ani` 150/200ms、非循环、法师 2 帧为 PVF 二进制实测（夹具与 PVF 字节一致）；「PC 拾取时机/掉落飞入/金币是否播放」未实证；`[getitem motion]` 缺失退化路径（合成 `.chr`）与缺 action 的告警路径已覆盖，真实职业 `.chr` 8/8 有 getitem。

---

## 6. 复现命令（cwd=`web-client`，轻量）

```powershell
npx tsc --noEmit
node --experimental-transform-types --test tests/data-pvf/t103PickupMotion.test.ts                                            # 4/4
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t103PickupAnimation.test.ts  # 11/11
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t98-feedback-wiring.test.ts  # 6/6
node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test tests-protocol/t98-feedback-text.test.ts  # 4/4
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t101ActMonsterAnis.test.ts    # 6/6
node --experimental-transform-types --test tests/data-pvf/t101ActParser.test.ts                                            # 5/5
# 全量（当前字节含并行 t102 改动）：data-pvf 158/161、battle 111/112、acceptance 40/41（失败均为 attackSpeed 相关，非 t103）
node scripts/audit/scan-unverified-semantics.mjs --out $env:TEMP\t103-review-gate.json                                      # exit 0；0/0/50；coverage 61/14/47
node scripts/audit/scan-unverified-semantics.mjs --strict --out $env:TEMP\t103-review-gate-strict.json                      # exit 0
node scripts/audit/scan-behavior-drift.mjs --out $env:TEMP\t103-review-behavior.json --quiet                                  # exit 0；0/0/0；models 4
node scripts/audit/scan-behavior-drift.mjs --demo t48 --out $env:TEMP\t103-review-behavior-demo.json --quiet                  # exit 2（预期）
npx vite build --outDir $env:TEMP\t103-review-build-<id> --emptyOutDir                                                        # exit 0；index-CZj8kwZ_.js 743,480（≠ tracked dist）
```