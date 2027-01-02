# t103（P0 修复，t96 证据）：拾取动作动画 GetItem.ani —— 2027-01-02

任务：t103（web-engineer-2，attempt eb8fdbc4-39ae-4cd0-a6c4-04ed77e5bf93），依据 `docs/reverse/pickup-portal-hint-assets.md` §2.1（t96）与用户 03:43 反馈「③拾取东西没动画」。

**改动范围**：
- `web-client/src/data-pvf/chrParser.ts`：`ParsedChr.getitemMotion`（L84、L369）。
- `web-client/src/pvfCatalog.ts`：`JobClassMeta.getitemMotion/getitemAniPath`（L222-224）、`init()` 缺失诊断（L841-849）与字段回填（L866-867）、`PaperdollRig.pickupAniPath/pickupAnimTotalMs`（L248-250）、`buildPaperdollRig` 预载 `getitem` 与时长回填（L2095-2105）。
- `web-client/src/dungeonEngine.ts`：overlay 字段（L909-911）、换房重置（L1280-1282、L1517-1519）、`onItemPickedUpPacket` 尾部可选参 + self 判定（L1610-1660 区）、`tickPickupAnim`（L1672-1681）、`stepDungeon` 开头推进（L1822）、绘制点 `getitem` 替换（L5903-5917）。
- `web-client/src/main.ts`：`onItemPickedUp` 透传 `actorId/selfActorId/selfRig`（L1553-1557）。
- 测试：`web-client/tests/data-pvf/t103PickupMotion.test.ts`（新，4 项）、`web-client/tests/battle/t103PickupAnimation.test.ts`（新，11 项）。
- 夹具：`web-client/tests/data-pvf/fixtures/` 新增 `swordman/priest/mage/fighter/thief/atgunner.chr.txt` 6 份与 `getitem-{swordman,priest,mage}.ani.bin` 3 份 + `README.md` 登记。
- 证据：`docs/verify/t103-gate.json`、`docs/verify/t103-behavior-drift.json`。

**未改**：`a12Client.ts`（0:39 自 t96 起已解出 `actorId`）、`mobParser.ts`/`actParser.ts`/`monsterAi.ts`（t101/t102 范围）、`scripts/audit`、`scripts/acceptance`、`tests/acceptance`、Java/`game-files`、tracked `dist`；未改 PVF；未新增 `PROVISIONAL_FALLBACKS` 键。

---

## 1. 数据依据（t96 §2.1 + 本次真实 PVF 复核）

- A12 **没有** `pickup` 命名动作；通用拾取动作 = `.chr [getitem motion]` → 相对 `.chr` 目录解析的 `GetItem.ani`（大小写不敏感，非循环）：
  - swordman / gunner / fighter / mage / priest / thief：`Animation/GetItem.ani` → `character/<job>/animation/getitem.ani`；
  - atgunner / atfighter：`ATAnimation/GetItem.ani` → `character/<job>/atanimation/getitem.ani`。
- 真实 `.ani` 二进制探针（`parseBinaryAni`，见 `tests/data-pvf/t103PickupMotion.test.ts`）：
  - 剑士 `getitem-swordman.ani.bin`：1 帧 **200ms**，spr 158，x -232 y -333，`Character/Swordman/Equipment/Avatar/skin/sm_body%04d.img`；
  - 牧师 `getitem-priest.ani.bin`：1 帧 **150ms**，spr 163，x -222 y -314；
  - 法师 `getitem-mage.ani.bin`：**2 帧 50+150=200ms**，spr 53/54，x -248 y -378；
  - 三者 `loop=false`。
- PVF 全量扫描（`pvf_reader`）：`character/` 下 10 个 `getitem*` 命中（8 个职业身体层 + mage 的 `getitemdodge/getitemnone` 技能特效）；`equipment/` 下 **635 个** `equipment/character/<job>/avatar|at_avatar/<part>/<variant>/getitem.ani`（纸娃娃装备层）→ 因此按**纸娃娃各层 `getitem.ani` 合成**绘制（`ensurePaperdollMotion(rig,'getitem')`），而不是只画 body 整图。
- 0:39 解析（`a12Client.ts:1551-1557`，未改）：`objId u16 + actorId u16 + isGold u8 + goldAmt u32` → `cb.onItemPickedUp?.(objId, actorId, isGold, goldAmt)`。服务端仅入包成功后才发 0:39（`drops.js:1061-1115`，背包满 `{0,4}` 保留地面）。

## 2. 实现

### 2.1 数据解析（`chrParser.ts` / `pvfCatalog.ts`）
- `parseChrScript` 新增 `getitemMotion = motions['getitem motion']?.[0]`（`chrParser` 原本就把任意 `* motion` 键收进 `motions`，此处仅显式化，原语义不变）。
- `init()` 解析 `.chr` 后：`getitemMotion` 存在 → `jobs.set(jid, { getitemMotion, getitemAniPath: resolveRelativePvfPath(cpath, getitemMotion) })`；缺失 → `recordDiagnostics('chr:'+cpath, { code:'chr.getitemMotionMissing', level:'warn', ... })`（不抛错、不影响职业加载）。
- `buildPaperdollRig`：若 `meta.getitemAniPath` → `rig.pickupAniPath = meta.getitemAniPath`，`await this.ensurePaperdollMotion(rig, 'getitem')`（对每层设置 `anis.getitem = <layerDir>/getitem.ani`，`readAnis` 缓存并预载 `.img`；没有 `getitem.ani` 的层被自然跳过），然后 `getCachedAni(getitemAniPath).totalMs > 0` → `rig.pickupAnimTotalMs = totalMs`（**150/200 由 .ani 数据决定，不写死**）。缺失或读不到 → 不设 `pickupAnimTotalMs`（安全退化）。

### 2.2 触发（`dungeonEngine.onItemPickedUpPacket`）
- 签名扩展为 `(objId, isGold, goldAmount, actorId?, selfActorId?, selfRig?)`；**旧 3 参调用完全兼容**（`actorId`/`selfActorId` 为 undefined → 只做 t98 的掉落移除/飘字，不启动动作）。
- 保留 t98 语义：0:39 成功到达即把 `objId` 移出 `pendingPickupObjIds`、从 `drops` 移除、`dmgTexts` 飘字（金币 `+N 金币` / 物品 `获得 [name]`）——对**所有 actor**（含队友拾取广播）都执行。
- 仅当 `actorId !== undefined && selfActorId !== undefined && actorId === selfActorId`：
  - `selfRig.pickupAniPath && selfRig.pickupAnimTotalMs > 0` → `pPickupAnimActive = true; pPickupAnimMs = 0; pPickupAnimTotalMs = total`（非循环，播放一次；再次 0:39 会从第 1 帧重播）；
  - 否则 → `warnOnce('pickup.getitem.missing.<job>', '[t103] 自机 job=… 无 [getitem motion] / GetItem.ani 不可用 → 拾取动作退化（不播放；掉落移除/飘字照常；t96 §2.1）')`，不抛错。
- 非 self（队友拾取广播）→ 不播放拾取动作，静默。

### 2.3 推进与绘制（overlay，不阻断输入）
- 新字段 `pPickupAnimActive` / `pPickupAnimMs` / `pPickupAnimTotalMs`（L909-911）；`tickPickupAnim(dtMs)`（L1672）由 `stepDungeon` 开头每 tick 调用（L1822）：`pPickupAnimMs += dtMs`，到达 `pPickupAnimTotalMs` 即结束并清零。
- **不修改 `pMotion`/`pMotionMs`/移动/攻击/命中/输入逻辑**——纯表现层 overlay，拾取后仍可立即移动或攻击；计时结束（或换房重置）自动回到原动作。
- 绘制点（L5903-5917）：
  ```ts
  const pickupActive = this.pPickupAnimActive && pctx.selfRig.readyMotions.has('getitem') && !!pctx.selfRig.pickupAniPath
  const animClock = pickupActive ? this.pPickupAnimMs : (this.pDashing ? this.pMotionMs * 1.55 : this.pMotionMs)
  const topY = this.catalog.drawPaperdoll(r, pctx.selfRig, pickupActive ? 'getitem' : this.pMotion, sx, sy, animClock, this.pFacingLeft, this.pz)
  ```
  `drawPaperdoll` 已按 `layer.anis[stem]` 合成各层并按 body 帧索引同步帧序 → 法师 2 帧（50+150）与其他职业 1 帧（150/200）均按 `.ani` 帧时长自动播放。
- 换房（`onDungeonRoom` L1280-1282、`onDungeonRoomRevisit` L1517-1519）重置 overlay，不跨房间残留。

### 2.4 `main.ts` 透传
```ts
onItemPickedUp: (objId, actorId, isGold, goldAmount) => {
  this.dungeon.onItemPickedUpPacket(objId, isGold, goldAmount, actorId, this.selfActorId, this.selfRig)
},
```
（原先 `_actorId` 被丢弃；`selfActorId` 字段 L334、`selfRig: PaperdollRig | null` L341 均已有。未动紧邻的 t98 `onGetItemResult/onMoveMapResult/onDropItemResult/onDropItem`。）

## 3. 测试与验证（cwd=`web-client`）

| 验证 | 结果 |
| --- | --- |
| `npx tsc --noEmit` | exit 0 |
| `npx tsc -p tests/data-pvf/tsconfig.json --noEmit` | exit 0 |
| `node --test tests/data-pvf/t103PickupMotion.test.ts` | **4/4** |
| `node … --test tests/battle/t103PickupAnimation.test.ts` | **11/11** |
| `node --test tests/data-pvf/*.test.ts` | **161/161**（t101 时 157 + 4） |
| `node … --test tests/battle/*.test.ts` | **112/112**（t101 时 101 + 11） |
| `node … --test tests/physics/*.test.ts` | **47/47** |
| `node … --test tests/acceptance/*.test.ts` | **41/41** |
| 临时构建 `npm run build -- --outDir %TEMP%\t103-dist-out --emptyOutDir` | exit 0（`index-CYCdT21q.js` 743,259B、css 不变、index.html 5057B；临时目录已删，**tracked dist 未动**） |
| 主门禁 `scan-unverified-semantics.mjs`（默认） | exit 0，summary `{blockers:0,warnings:0,infos:50,consumedSemantics:107,fallbacks:132,fallbackConsumed:40,codeMagic:913,commentMagic:426,ignoredHits:457}`，coverage `61/14/47`（与 t101 一致；`commentMagic` +1 来自新增注释） |
| 主门禁 `--strict` | exit 0 |
| 行为漂移 `scan-behavior-drift.mjs`（默认） | exit 0，summary `{blockers:0,warnings:0,infos:0,models:4}` |
| 行为漂移 `--strict` / `--demo t48` | exit 0 / exit 2（预期） |

`t103PickupMotion.test.ts` 覆盖：8 个真实 `.chr` 的 `[getitem motion]` 解析（6 个 `Animation/GetItem.ani` + atgunner/atfighter `ATAnimation/GetItem.ani`）、`resolveRelativePvfPath` 解析到 `character/<job>/animation|atanimation/getitem.ani`、缺 `[getitem motion]` 合成 `.chr` → `undefined`、3 个真实 `.ani` 的帧数/总时长/loop/图像模板/关键帧参数（剑士 200ms、牧师 150ms、法师 50+150）。

`t103PickupAnimation.test.ts` 覆盖：真实 `PvfCatalog.getPaperdollRig` 回填（剑士 `pickupAnimTotalMs=200`、牧师 150、法师 200；缺 `getitemAniPath` 不设字段不预载）；引擎 self 0:39 触发（`pPickupAnimActive=true`、掉落移除、飘字、`pMotion/pMotionMs` 不变、无 `[t103]` 告警）；`tickPickupAnim` 200ms/150ms 精确到达结束并清零、结束后 tick 无副作用；中途再次拾取从 0 重播 + 金币飘字；非 self 不播但仍移除掉落/飘字；缺动作退化（不播、不抛错、`warnOnce` 仅一次、`selfRig=null` 不抛错）；旧 3 参调用兼容；真实 `stepDungeon` 推进 100+100ms 结束且 `pMotion` 仍为 `stay`；源码接线锚点（`tickPickupAnim`、`pickupActive ? 'getitem' : this.pMotion`、main 透传）。

## 4. 遗留 / 未证实项（不臆造）

1. **掉落飞入/消失动画、获得提示**：PC 原版拾取的具体表现（走到/点击/X 键/金币）与掉落物飞入/消失动画**未实测**（t96/t97：副本内 317 协议未实现，无法进入原版）——本次不臆造；仅按 t96 已证实的 `GetItem.ani` 实现自机拾取动作。0:39 时机、金币 44px 规则、X 键 54px、掉落散布均未改。
2. **未做浏览器像素复测**：本轮以单测/真实夹具 + 临时构建验证；tracked `dist` 未重建（需 captain 合并后统一重建），浏览器实机画面（纸娃娃各层 `getitem.ani` 对齐、法师 2 帧观感）待重建 dist 后由验收确认。
3. **装备层 `getitem.ani` 对齐**：635 个装备层 `getitem.ani` 存在，但各层帧的 `posX/posY/spriteIndex` 是否与 body 帧对齐未逐层像素验证；`ensurePaperdollMotion(rig,'getitem')` 预载时以 body 帧索引同步各层帧（与 stay/move 同一 `drawPaperdoll` 机制）。
   - **复审 R12-L1 补充**：real PVF 中 640 个层目录里 635 个有 `getitem.ani`，**5 个层目录没有**（`equipment/character/common/title/{titleanimation,etcanimation}`、`swordman/weapon/club/{lclubb,lclubc}`、`mage/weapon/pole/lancec`）；`drawPaperdoll` 在 `motionIsReady=true` 时对无 `getitem.ani` 的层直接跳过（不回退 stay）→ 含这些层的角色拾取 150/200ms 期间该层短暂不绘制。本次未改共享 `drawPaperdoll` 逻辑（避免影响其它动作），如后续需要可在 getitem 缺层时回退 stay。
4. **仅自机播放**：队友/其它玩家在副本内未绘制纸娃娃（引擎只绘自机与怪物）；0:39 广播的队友拾取不播动作（无对应的绘制点）。
5. **`actParser.ts` 仍不在主门禁 14 文件清单**（t101 遗留，missing 47 未变）。
6. **t101 reviewer low 观察**（T101-L1..L5）属 t101 范围，本次未改 t101 代码。
7. **金币自动拾取也会重播 overlay（复审说明）**：`onItemPickedUpPacket` 不区分 `isGold`；金币 44px 自动拾取每次 0:39 都会重播 200ms 的 `getitem` 动作（会打断进行中的拾取动作并从头播放）。PC 对金币自动拾取是否播放同一动作**未实测**，当前按「0:39 self 即播」实现。
8. **warnOnce key 噪声（复审 R12-L3）**：缺动作 key = `pickup.getitem.missing.${selfRig?.job ?? 'none'}`；`selfRig` 为 null 时记 `…missing.none`，随后 rig 正常再记 `…missing.0`（各一次）。行为不播不抛错，可不改。
9. **夹具读写差异（复审 R12-L4）**：`getitem-*.ani.bin` 与 `Script.pvf` 原条目逐字节相同；`.chr.txt` 新导出为 CP949→UTF-8、保留 CRLF（PVF 原条目 swordman 18,226B → 夹具 18,913B），`gunner.chr.txt`/`atfighter.chr.txt` 为旧夹具带 `// fixture:` 头注释（解析结果正确）；README t103 段已注明。
10. **并行 t102 影响的快照**：reviewer 复审时 t102 已修改 `monsterAi.ts`（默认 divide），全量 data-pvf/battle/acceptance 出现 3+1+1 条旧 attackSpeed 断言暂红（非 t103 改动）；`t103-gate.json` 为 t102 落盘前快照（codeMagic 913/commentMagic 426/ignoredHits 457，当前 915/425/463；blockers/warnings/infos/coverage 一致）。待 t102 完成后由 captain 统一重跑全量。
11. **tracked dist（T98-F1）**：`dist` 未重建（独立构建当前源码 `index-CZj8kwZ_.js` 743,480B `2a51bdd1…` ≠ tracked `index-CceF_ZJN.js` 736,625B）；t103 效果在 dist 重建前不会出现在浏览器。
