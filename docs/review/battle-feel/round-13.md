# 战斗体验复审 · 第 13 轮（t99 传送门视觉 / t100 城镇 DASH / t102 怪物攻速频次 + 六项合并后的最终字节）

- 审查者：`reviewer`；团队任务 `t105`（attempt `999ff6c5-2233-45a9-aae6-d3f7d05c0f74`，Kind=work，需回填 verdict）；时间 2027-01-02 05:36–05:57（Asia/Shanghai）；工作区 `F:\Project\IdeaProject\dnf-60-server`。
- 被审：`t99`（web-engineer-1，attempt `ebca327c-c06e-4827-9f27-bd4a64c0c4c4`，传送门视觉）、`t100`（web-engineer-1，attempt `c674dc7e-5a9a-49b1-b043-6c06b6efc51e`，城镇 DASH）、`t102`（web-engineer-1，attempt `d7d428a7-961f-4458-b4e1-5c4a3521c974`，怪物攻速/频次），以及 **t98–t103 六项修复合并后的最终 tracked dist**（captain 05:35:11 重建）。
- 依据：`docs/verify/t99-portal-visuals.md`（10,393 B 04:30:37）、`t100-town-movement.md`（13,587 B 04:42:33）、`t102-attack-speed.md`（25,938 B 05:34:14，sha256 前 16 `e40ad50c9c517db9`）、`docs/reverse/pickup-portal-hint-assets.md`（t96）、`town-movement-input.md`（t93）、`attack-speed-frequency.md`（t95）、`monster-facing-motion.md`（t94）、`docs/verify/pc-observed-behavior-2027-01-02.md`（t97）；round-8/10/11/12 复审。
- 写范围：**只写本文件** 与 `%TEMP%` 探针/临时构建。未改产品源码 / 测试 / audit 脚本 / dist / 其它文档；复跑门禁按设计重写 `web-client/scripts/audit/reports/*`，复跑/并行验收重写 `web-client/scripts/acceptance/artifacts/*`（自动产物，不属手工改动）。
- **不采信自述**：以下全部为本轮读码、独立测试/门禁、独立临时构建与真实 PVF 字节核对的结果；真实 `.ani` 字节由 `web-client/tools/pvf_reader.py` 从 `game-files/ch12/Script.pvf` 原样导出到 `%TEMP%\t105-ani\`。

---

## 0. 结论

**verdict = `needs_revision`（按契约任务状态 failed）。**

- **产品代码、数据、最终构建、测试与门禁全部经独立复核成立**：未发现影响运行时行为的阻断缺陷；最终 tracked dist 与当前源码的独立构建 **6/6 字节一致**；六项修复（t98/t99/t100/t101/t102/t103）锚点在当前字节上均成立；主门禁与行为门禁默认/严格均 exit 0；captain 05:48:51 启动的 run-acceptance 已于 05:55:18 完成 **17/17 套件、371/371 测试、fail 0**（含 behavior-drift-gate passed）。
- **唯一需修项是文档事实错误（medium）**：`docs/verify/t102-attack-speed.md` 三处（L18、L69、L130）称 botticelli `tongbae.ani`、chiefmong `attack_0.ani` 为「特殊 tag `.ani` 解析失败 → 时序仍回退 220/520」。我用真实 PVF 字节实测：TS `parseBinaryAni` **成功解析**这两个 `.ani`（7 帧 1330ms / 2 帧 1200ms），真实 `PvfCatalog.loadMonsterDef` 缓存命中，真实 `PvfDungeonEngine.monsterAttackAniInput` 返回 `{totalDurationMs:1330,source:'ani'}` / `{1200,source:'ani'}`，`decideMonsterAction` 实际按 `timingSource='ani'` 的 1330/1200 基础时长再 ÷attackSpeedScale 计算——**不是 220/520**。该说法源于 t95 的 python `ani_parser` 报错（`unknown prop tag 0xC8FF`），被 t102 误套到 TS 解析器；代码行为是正确的，错的是报告。后续 CE 条目、逆向遗留与别的任务会引用该报告，必须更正并补真实字节断言后才能 pass。
- 其余三条为 low（不阻断代码）：t102 测试的旧 dist 文件断言已失效；`pvfCatalog` 预载清单不覆盖 `attackActionAnis` 的非 `attack[0]` 项（当前实测命中缓存，属未来 `.ai` 多动作轮转前提）；t100 报告未明写 PC 220 px/s 与 web 143 px/s 为不同单位体系。
- **t104 的 16/17 已闭环**：05:39:09 的 `acceptance-report.json`（`46198060…`，25,708 B）唯一失败阶段是 `behavior-drift-gate`（旧 `behavior-drift-gate-status.mjs` 仍期望 legacy）；该脚本于 05:43:28 更新（27,704 B `ec30a0251b45f1e4`，期望 divide），我 05:43–05:45 独立重跑 **passed 3/3、exit 0**；captain 05:48:51 的新一轮 run-acceptance 于 05:55:18 产出 `ec6474af379a9894`，**17/17、371/371、fail 0**。`docs/verify/t104-run-acceptance.log` 仍是 05:39 的旧日志（2,915 B，未覆盖），引用时须注意。

---

## 1. 快照（05:36 冻结，05:56 复核未变；captain 05:35:11 重建后）

| 文件 | sha256 前 16 | 大小 (B) | mtime | 说明 |
|---|---|---|---|---|
| `web-client/dist/assets/index-BlZU7o4C.js` | `096e5019448f325b` | 746,584 | 05:35:11 | 最终入口（旧 `index-CceF_ZJN.js` 已不存在） |
| `dist/assets/pvfWorker-C4lLI55x.js` / `index-CoKsg9pB.css` | `03533fde2040601f` / `22f00de222a73bdf` | 88,188 / 5,040 | 05:35:11 | — |
| `dist/index.html` | `3639364667059aa6` | 5,057 | 05:35:11 | 引用 `./assets/index-BlZU7o4C.js` |
| `public/wasm/core.wasm`（= `dist/wasm/core.wasm`） | `59b75e7271e1ef37` | 5,133,579 | 07:52:14 | 未变 |
| `src/main.ts` | `d3b2214279aaa703` | 251,023 | 04:54:08 | t99/t100 落盘后未再动 |
| `src/dungeonEngine.ts` | `e855b2732afbb4a4` | 305,103 | 05:14:09 | t102 引擎侧 |
| `src/pvfCatalog.ts` | `9379bb821e7dd9a7` | 134,300 | 05:03:20 | t99 过滤 + t101/t102 接口 |
| `src/data-pvf/monsterAi.ts` | `384f17f2a36bfca4` | 58,368 | 04:59:35 | 默认 divide |
| `src/data-pvf/mobParser.ts` / `actParser.ts` / `chrParser.ts` | `740e16d8375a1422` / `eb71beae6e6babc0` / `9515dd52baf4e217` | 14,409 / 5,632 / 13,029 | 04:34:30 / 04:35:57 / 04:46:49 | 未变 |
| `src/data/battleTiming.ts` | `64fc811de79f5cbd` | 32,975 | 05:10:55 | 新增玩家连段常量/函数 |
| `src/data/physicsProfile.ts` | `079f0051e6c4d92e` | 72,118 | 05:10:51 | t100 常量 + t102 profile 字段 |
| `src/data/profiles/ch12.profile.json` | `afdb7a81cfefc67a` | 22,140 | 05:05:42 | L111 `"scalePolicy":"divide"` |
| `src/data/profiles/ch12.lineA.json` = `core/sim/profiles/ch12.lineA.json` | `de04ca71f70cc4f4` | 8,229 | 05:16:55 | `playerCombo 165/250`、`monsterCooldown 0/0/'none'` |
| `scripts/audit/behavior-models.json` | `30936632a6f4c552` | 9,171 | 05:19:28 | expected divide / optIn legacy / reference.mode divide |
| `scripts/audit/scan-behavior-drift.mjs` | `cb52fec2ba803ef2` | 54,455 | 05:20:30 | 支持 reference.mode |
| `scripts/audit/scan-unverified-semantics.mjs` / `.test.mjs` | `95b7b459de6aa0a8` / `f3abe98d5eeb9398` | 48,174 / 36,256 | 20:42:34 / 05:23:02 | 自检 21/21 |
| `docs/audit/pvf-semantics-evidence.json` | `ef69a0f64768536f` | 294,642 | 05:26:53 | entries 140、pf 89、`ext:monster.attackSpeed.scalePolicy` value=divide、provisional |
| `docs/verify/t102-attack-speed.md` | `e40ad50c9c517db9` | 25,938 | 05:34:14 | 报告（L18/L69/L130 失实，见 §4.3/§6） |
| `scripts/acceptance/behavior-drift-gate-status.mjs` | `ec30a0251b45f1e4` | 27,704 | 05:43:28 | 更新为期望 divide（05:39 前旧版期望 legacy） |
| `docs/test/acceptance-matrix.md` | `850bd30e37e6b8f4` | 220,590 | 05:55:27 | 已刷新为 t102 divide 文案（L319/L331） |
| `scripts/acceptance/artifacts/acceptance-report.json` | `ec6474af379a9894` | 25,114 | 05:55:18 | **17/17、371/371、fail 0**（captain 05:48 那轮） |
| `scripts/acceptance/artifacts/behavior-drift-gate-status.json` | `f748f3cfc5048af2` | 15,567 | 05:55:13 | verdict=passed 3/3、modelsOk=true |

- **独立构建一致性**：`npx vite build --outDir %TEMP%\t105-build-<id> --emptyOutDir`（exit 0，1.38s）与 tracked dist 归一化后逐文件比对 **6/6 IDENTICAL**：`assets/index-BlZU7o4C.js`（746,584 / `096e5019…`）、`assets/index-CoKsg9pB.css`（5,040 / `22f00de2…`）、`assets/pvfWorker-C4lLI55x.js`（88,188 / `03533fde…`）、`index.html`（4,948→5,057 / `36393646…`）、`wasm/core.wasm`（5,132,890→5,133,579 / `59b75e72…`）、`wasm/wasm_exec.js`（16,992→17,567 / `4703f2fb…`）。临时目录路径存 `%TEMP%\t105-build-dir.txt`。
- `dist/assets` 仅三个文件（`index-BlZU7o4C.js` / `index-CoKsg9pB.css` / `pvfWorker-C4lLI55x.js`），旧 `index-CceF_ZJN.js` 已删除。

---

## 2. t99（传送门视觉）复核 —— 通过

- **读码**：`pvfCatalog.ts:1346` `[town movable area]` 分支是唯一向 `portals` 推入的分支（6 数 `x y w h tv ta`，按 `(x,y,tv,ta)` 去重）；`:1369` 附近的 `[guild agit entrance info]` 分支为空（忽略）；`[virtual movable area]`→walkRects、`[sound]` 保留。`main.ts:230` `TOWN_PORTAL_DEBUG_MARKERS = false`；`:4068` `if (TOWN_PORTAL_DEBUG_MARKERS) {` 包住自绘脉冲条（`:4067-4093`，`pulse = 0.32+0.22*sin(elapsedMs*0.005)`、`→ ${label}`）与 `getPortalTargetLabel` 调用；`:4267` 定义的 `getPortalTargetLabel` 全文件仅 1 处调用（debug 块内）。PVF 门动画保留：`main.ts:4057` 附近 `for (const layerName of ['closeback','bottom'] as const)` 与 `[close]` 层 `drawAniAt` 循环未动，map `anims` 解析未动。
- **真实 PVF**：`map/guildagit/guildagit_b.map` / `_s.map` 的 `[town movable area]` 各 4 行（全部 `-2 -2`），`_h0.map` 8 行（4 行 `-2 -2` + `859 187 32 75 8 3` / `803 171 49 40 8 3` / `849 201 30 40 8 3` / `835 187 30 40 8 3`）；三图 `[guild agit entrance info]` 均为 `30 229 30 40 8 0` → guild-only 行不进 `portals`。触发/落点/冷却（`portalCooldownTicks<=0`、`y-6..y+h+6`、`-1,-1` / `-2,-2` 特判）未改。
- **测试**：`tests/battle/t99-portal-visuals.test.ts` **4/4 pass**（portals 只收 movable area、真实 fixture 6 数、门动画绘制、debug 默认关闭）。
- 报告已如实列明未做项（`-1,-1` 内推 22px、`.twn [minimap rect]`、公会回大厅为 Web 自定、目标名硬编码中文名仅留在 debug 路径、PC 逐帧观感未实测）。

## 3. t100（城镇 DASH）复核 —— 通过（数值口径须注明）

- **读码**：`physicsProfile.ts:1031` `export const TOWN_DASH_ENABLED = false`；`:1037-1040` `resolveTownDashing({isMoving,dashHeld,townDashEnabled?}) = (input.townDashEnabled ?? TOWN_DASH_ENABLED) && isMoving && dashHeld`。`main.ts:2313` `const isDashing = resolveTownDashing({ isMoving, dashHeld: (mask & INPUT.DASH) !== 0 })`；`:2321` `selfDashing = isDashing`；`:2328` 附近 `computeMoveVelocity(prof, { dx, dy, mode: isDashing ? 'dash' : 'walk' }, ...)`；`:2352` 1:37 `syncSpeed = Math.round(Math.hypot(vel.vx, vel.vy))`；`:4164` `animTime = this.selfDashing ? this.elapsedMs * 1.55 : this.elapsedMs`；`:2369` 停止时 `selfDashing=false`。**副本 dash 未改**：`dungeonEngine.ts:2128` `const isDash = !actionWalk && (mask & INPUT.DASH) !== 0`、`:2136` mode、`:2146` `pMotion`；`input.ts` 未改（双击 16 帧 / Shift→`INPUT.DASH` 仍产出，城镇只是不消费）。
- **独立探针**：默认 `resolveTownDashing({isMoving:true,dashHeld:true}) === false`；`townDashEnabled:true` → `true`；`TOWN_DASH_ENABLED=false`。
- **测试**：`tests/battle/t100-town-movement.test.ts` **6/6 pass**（T100-MODE / WALK / DOUBLETAP-SHIFT / DIAGONAL / SPEED / ANCHOR）。数值：walk attr=1000 直线 143、斜向 119/95、竖直 114；attr=850 → 121.55 / 101.15 / 80.75 / 97；dash 表 286/238/136/114 未动。
- **口径（须写进后续引用）**：t97 实测 PC 城镇约 **220 px/s（640×480 屏幕可见像素）**，web 的 143 是 `DEFAULT_PHYSICS_PROFILE.movement.walk.x`（EXE 内部常量/单位体系）——**两者不是同一单位体系，不能互相换算或比较；143 不是 PC 实测值**；t97 原文明确「不要拿本次 220 px/s 去反推内部常量」。t100 报告写「依用户实测止血、不是已证实 PC 常量」「机制待 t97」，没有把 143 写成 PC 实测，但没有明写这层单位差异 → 列 R13-F3（low，补一句口径）。
- `TOWN_DASH_ENABLED` 是引擎内常量而非 profile 字段：t100 报告如实说明（避免跨文件同步），可在 t97 动态校准后升级为 profile 开关——可接受。

## 4. t102（怪物攻速/频次）复核 —— 代码/数据通过；报告 L18/L69/L130 失实（F1）

### 4.1 默认 divide / legacy / 回退（独立探针，%TEMP%\t105-probe2.mjs）

- goblin（`attackSpeed=400`、`.ani` 240/520）传入 `monsterAttackAniTiming` 输出：
  - **默认 divide**：`policy=divide applied=true windup=600 total=1300 base=240/520 source=ani`；攻击结束冷却 `3750`（1500/0.4）`cooldownSource='attackDelay'`、`randomDraws=0`（不再乘 jitter）。命中判定：`stateMs 20+16.67=36.67 → hitPoint=false`；`590+16.67=606.67 → hitPoint=true`（阈值 = 缩放后 windup 600）。
  - **legacy 显式 opt-in**（`monster.attackSpeed.scalePolicy='legacy'`）：`policy=legacy applied=false windup=240 total=520 base=240/520 source=ani`；冷却 `1387.5`（1500×0.925）`draws=1`（保留旧 jitter 自造）。
  - **无 `attackAni` 回退**：divide `550/1300`（220/0.4、520/0.4），冷却 3750。
- `[cooltime]` 优先：`cooltimeMs=[500,500,500]` + `input.attackIndex=1` → `nextCooldown=500 src='cooltime' attackIndexUsed=1`；`attackIndex=9` 越界 → `3750 src='attackDelay'`。
- 真实夹具：botticelli `attackSpeed=1000`、`cooltime[17]=4000`（len 24）→ `input.attackIndex=17` → `nextCooldown=4000 src='cooltime' attackIndexUsed=17`；chiefmong `attackSpeed=850`、`cooltime=[500,500,500]` → `index=1` → `500 src='cooltime'`。与报告 L67-70 表一致（cooltime 原值不乘 jitter、不除 scale）。
- 初值与玩家侧：`DEFAULT_PHYSICS_PROFILE.lineA.playerCombo={reattackThresholdMs:165,resetGraceMs:250,provisional:true}`、`monsterCooldown={initialCooldownMs:0,initialCooldownStaggerMs:0,hitCooldownMode:'none',provisional:true}`；`battleTiming` `PLAYER_COMBO_REATTACK_THRESHOLD_MS=165`、`COMBO_RESET_GRACE_MS=250`、`resolveComboWindowMs(706,250)=956`。`dungeonEngine.ts:1467-1469` 出生冷却 = profile 值（默认 0）；`:5019` 受击冷却仅 `hitCooldownMode==='hit-delay'` 才 `max(aiCooldownMs, hit.delayMs)`；`:2088` 玩家可再攻击阈值、`:2540-2541` 连段窗口均读 `profile.lineA.playerCombo ?? 常量`。锚点齐全。
- 证据/配置/门禁：`ch12.profile.json:111` `scalePolicy:"divide"`；`ch12.lineA.json`（src 与 `core/sim` 字节一致）新增字段；`behavior-models.json` `monster.attackSpeed` expected divide / optIn legacy / reference.mode divide；`evidence.json` `ext:monster.attackSpeed.scalePolicy` value=divide、provisional（EXE 消费点未定位，如实）。

### 4.2 真实 `.ani` 运行时探针（%TEMP%\t105-real-ani-probe.mjs，真实 PVF 字节 + 真实 .mob/.act 夹具）

- `parseBinaryAni`（`diagnostics=[]`）：
  - `monster/act8/botticelli/animation/tongbae.ani` 408 B → **7 帧、totalMs 1330、loop=false**；`monsterAttackAniTiming` → `{totalDurationMs:1330, source:'ani'}`（无 0x0F 帧框）。
  - `monster/act8/chiefmong/animation/attack_0.ani` 103 B → **2 帧、totalMs 1200**；→ `{1200, source:'ani'}`（无 0x0F）。
  - `monster/newmonsters/goblin/foreman_gonlin/animation/attack1.ani` 428 B → 5 帧、520ms（帧 3 有 0x0F）→ `{520, hitFrameStartMs:240, hitFrameEndMs:320, source:'ani'}`。
- 真实 `PvfCatalog.loadMonsterDef`：botticelli `anis.attack=.../tongbae.ani`、`attackActionAnis[0]=.../tongbae.ani`、`attackActionAttackIndex[0]=17`、`cooltimeMs.length=24`；chiefmong `attack=attack_0.ani`、`attackActionAttackIndex[0]=1`、`cooltime len 3`；foreman `attack=attack1.ani`、`[0]=undefined`（→索引 0）、`cooltime len 2`。缓存中确有对应 `.ani`。
- 真实 `PvfDungeonEngine.prototype.monsterAttackAniInput`（经真实 `loadMonsterDef` 缓存）：botticelli → `{totalDurationMs:1330, source:'ani'}`；chiefmong → `{1200, source:'ani'}`；foreman → `{520, hitFrameStartMs:240, hitFrameEndMs:320, source:'ani'}`。
- `decideMonsterAction`：botticelli（scale 1000/1000=1）→ `timingSource=ani baseWindup=665 baseTotal=1330 windup=665 total=1330 policy=divide`，告警「`.ani` 时序无 0x0F 帧框 → 命中时点回退 total/2 665ms（t65/A-05 provisional）」；chiefmong（scale 0.85）→ base 600/1200 → `windup=706 total=1412`；foreman（scale 0.8）→ base 240/520 → `windup=300 total=650`（命中起点 240 同样 ÷0.8）。

### 4.3 与 t102 报告的差异（R13-F1）

`docs/verify/t102-attack-speed.md` 三处把 botticelli/chiefmong 写成「特殊 tag `.ani` 解析失败 → undefined → 仍 220/520 回退」：
- L18（§1 表）：`.ani 解析失败（botticelli tongbae/chiefmong attack_0 特殊 tag）→ 仍回退 220/520`
- L69（§3.2 表）：`可解析 .ani 的 .act 怪（如 foreman）用真实帧时序 ÷scale；botticelli/chiefmong 特殊 tag .ani 解析失败 → undefined → 仍 220/520 回退（provisional）`
- L130（§6#2）：`.ani 解析失败如 botticelli tongbae/chiefmong attack_0 → 220/520 回退`

**实际行为（本人在 TS 运行时实测）**：TS `parseBinaryAni` 对这两个 `.ani` 不报错（`diagnostics=[]`），成功返回 1330ms / 1200ms；`monsterAttackAniInput` 返回真实时序；`decideMonsterAction` 的 windup/total 以 1330（665/1330）或 1200（600→706/1412）为基础。只有「TS 解析失败 / 无缓存 `.ani`」的怪才回退 220/520（再 ÷scale 为 550/1300）。该失实说法来自 t95 的 python `ani_parser` 报错（`docs/reverse/attack-speed-frequency.md:175-177`：`unknown prop tag 0xC8FF` 等），被错误套用到 TS 解析器；**代码无需修改，报告须更正**。此外，无 0x0F 帧框的怪（botticelli/chiefmong）命中时点走 `total/2`（665ms/600ms，缩放后 665/706ms）属 t65/A-05 的 provisional 回退，报告也应写清这一层（而不是写成「回退 220/520」）。

---

## 5. 六项合并回归（t98/t99/t100/t101/t102/t103，最终字节上独立复跑）

- `npx tsc --noEmit` → **exit 0**。
- 单测：`t99-portal-visuals` **4/4**、`t100-town-movement` **6/6**、`t102-attack-speed` **5/5**；全量 `tests/data-pvf/*.test.ts` **161/161**（含 t101 5/5）、`tests/battle/*.test.ts` **117/117**（含 t98 6/6、t101 6/6、t103 4/11 等全部 6 项）、`tests/acceptance/*.test.ts` **41/41**、`tests/physics/*.test.ts` **47/47**、`tests-protocol/*` **65/65**（含 t98 4/4）、`tests-protocol-ui/*` **32/32**、`tests-integration/*` **11/11**；`npm run test:wasm` → `ALL WASM GOLDEN PASSED: 5 files, 1140 frames, 100% bit-exact vs native`，exit 0。**旧 attackSpeed 断言已随 t102 全部转绿**（round-12 的 158/161、111/112、40/41 暂红已消失）。
- 主门禁 `scan-unverified-semantics.mjs`：默认 exit 0，`summary {blockers:0,warnings:0,infos:50,consumedSemantics:107,fallbacks:132,fallbackConsumed:40,codeMagic:916,commentMagic:433,ignoredHits:463}`，`coverage {discovered:61,scanned:14,missing:47}`；`--strict` exit 0；`--demo t49` exit 2（预期：R1+R2、coverage 99.98、t55 PASS）。输出 `%TEMP%\t105-gate.json` / `t105-gate-strict.json` / `t105-demo-t49.json`。
- 行为门禁 `scan-behavior-drift.mjs`：默认 exit 0 `{blockers:0,warnings:0,infos:0,models:4}`；`--strict` exit 0；四模型 —— moveSpeed total 1052 drift 0 ratioRange 1..1；attackSpeed total 1052 drift 0、profilePolicy `divide`、explicitOptIn=false、policiesSeen `[divide]`、ratioRange 1..1；hitReaction total 2537 drift 0 helperOk true、ratioRange 1..1；hitstun total 292 drift 0 helperOk true、policiesSeen `[pc-evidence]`、ratioRange 1..1；sanity 9 项 outOfRange 0。demos：`t48` exit 2（1 blocker `R9-behavior-drift`、warnings 2、infos 1）；`t80-attack-speed` / `t80-pushaside` / `t80-hitstun` 均 exit 2（2 blockers `R9-opt-in-required,R9-behavior-drift`）。输出 `%TEMP%\t105-behavior*.json`、`t105-demo-*.json`。
- 自检 `node --test scripts/audit/scan-unverified-semantics.test.mjs` → **21/21 pass**。
- 行为门禁状态脚本 `behavior-drift-gate-status.mjs`（05:43:28 新版）：我独立重跑（`--json %TEMP%\t105-behavior-gate-status.json`）→ **verdict=passed 3/3、exit 0**（A strict exit 0 / modelsOk=true / sanityOk=true / helperOk=true；B 四个 demo 均 exit 2 预期；C `--all-src --strict` exit 0、blockers 0、warnings 0、missing 0）。
- **captain 05:48:51 的 run-acceptance（PID 33808）**：于 05:55:18 完成，`artifacts/acceptance-report.json`（`ec6474af…`，25,114 B）`suiteCount=17, passedSuites=17, totalTests=371, totalPass=371, totalFail=0`；`behavior-drift-gate` 阶段 passed（60,378ms），`artifacts/behavior-drift-gate-status.json`（`f748f3cf…`，05:55:13）verdict=passed 3/3、modelsOk=true；`docs/test/acceptance-matrix.md` 已在 05:55:27 刷新（`850bd30e…`，220,590 B），CE-05/CE-17 已是 t102 divide 文案。**我 05:36 读到的 `acceptance-report.json`（05:39:09，16/17）与 `t104-run-acceptance.log` 是旧一轮产物，不是最终结果。**

---

## 6. Findings（结构化）

| ID | 严重度 | 位置 | 问题 | requiredFix |
|---|---|---|---|---|
| **R13-F1** | **medium** | `docs/verify/t102-attack-speed.md` L18（§1 表）、L69（§3.2 表）、L130（§6#2） | 三处称 botticelli `tongbae.ani` / chiefmong `attack_0.ani` 为「特殊 tag `.ani` 解析失败 → undefined → 仍 220/520 回退」。实测 TS `parseBinaryAni` 成功解析（7 帧 1330ms / 2 帧 1200ms，`diagnostics=[]`），真实 `PvfCatalog.loadMonsterDef` 缓存命中，真实 `monsterAttackAniInput` 返回 `{1330, source:'ani'}`/`{1200, source:'ani'}`，`decideMonsterAction` 按 `timingSource=ani` 的 1330/1200（÷scale）计算（botticelli 665/1330；chiefmong 600→706/1412）。该说法来自 t95 python `ani_parser` 的报错，被误套到 TS 解析器；属误导后续逆向/CE 的事实错误（产品代码本身正确）。 | 更正三处为实测结论：TS 下 tongbae（7 帧 1330ms）与 attack_0（2 帧 1200ms）解析成功、用真实帧时长并按 divide ÷scale；两者无 0x0F 帧框 → 命中时点按 t65/A-05 provisional 回退 `total/2`（botticelli 665ms、chiefmong 600ms，缩放后 665/706ms）；仅「TS 解析失败/未缓存」的怪才回退 220/520（再 ÷scale=550/1300）。同步 §1 表、§3.2 表、§6#2 与任何「回退 220/520」表述；并补一条以真实 PVF `.ani` 字节（或等价真实帧时序夹具）驱动的 `parseBinaryAni→monsterAttackAniTiming→monsterAttackAniInput/decideMonsterAction` 断言，防止回归。 |
| **R13-F2** | low | `web-client/tests/battle/t102-attack-speed.test.ts:237`（T102-ANCHOR 末尾） | 断言仍检查旧 dist 文件 `dist/assets/index-CceF_ZJN.js`，该文件已随 05:35:11 重建被删除；`if (fs.existsSync(distFile))` 使断言静默跳过、形同虚设，且阻碍「dist 与源码一致」的测试锚点。 | 改为从 `dist/index.html` 解析实际入口（或断言当前 `index-*.js` 存在且非空），移除对旧文件名的 `existsSync` 守卫；T102-ANCHOR 其余断言保留。 |
| **R13-F3** | low | `docs/verify/t100-town-movement.md` L35–46（数值表） | 报告给出了 143/119/95/114 与 121.55 等数值，并正确写明「用户实测止血、非 PC 常量、机制待 t97」，但未明写 PC 实测 220 px/s（640×480 屏幕像素）与 web 143（`DEFAULT_PHYSICS_PROFILE` 内部常量/单位体系）不同单位体系，后续引用易把 143 误当 PC 实测。 | 在数值表加一句口径：PC ≈220 px/s 为 640×480 可见像素实测，web 143 为内部 walk 表常量，二者不可直接比较；143 不是 PC 实测（t97 原文「不要拿本次 220 px/s 去反推内部常量」）。 |
| **R13-F4** | low | `web-client/src/pvfCatalog.ts:3176`（`aniPaths` 预载清单） | `loadMonsterDef` 预载 `[stay,move,attack,damage,damage2,down,overturn]`，未纳入 `attackActionAnis` 中非 `attack[0]` 回填路径的其他 `.act [BASE ANI]`；当前 `monsterAttackAniInput` 只读 `attackActionAnis[0]`/`anis.attack`（二者同为 attack[0] base）故实测三怪均缓存命中，但未来 `.ai` 多动作轮转消费 `attackActionAnis[n]` 时可能只拿到 `undefined` → 回退 220/520。 | 在 `aniPaths` 预载集合加入 `attackActionAnis`（去重、非空）或对 `attackActionAnis[n]` 做懒读+告警；至少在注释/设计与测试中标注「当前仅消费 index 0，预载前提为 attack[0] 回填」并加防回归断言（如 `attackActionAnis.length > 1` 时缓存完备）。 |

**非 findings 的已验证项**：`acceptance-matrix.md` 已刷新（05:55:27，`850bd30e…`），CE-05/CE-17 已是 t102 divide 文案，不算遗留；`t104-run-acceptance.log` 仍为 05:39 旧日志，captain 如需保留最新通过日志可重写该文件，但不影响 `acceptance-report.json`（17/17）与产物。

---

## 7. 低风险观察 / 说明

1. **t102 报告的措辞小疵**：§3.2 表头「攻击攻击时序 `.act`」重复「攻击」；建议更正 R13-F1 时顺手修。
2. `pvfCatalog.ts:3219` 附近（`loadMonsterDef`）每次攻击只取 `[attack action][0]`，多 attack action 轮转未接（`.ai` 门控未接）——报告 §6#2/#3 已如实列出，不属本轮缺陷。
3. `t103` 遗留的 R12-L1（5/640 装备层缺 `getitem.ani` 时该层在 150/200ms 内不回退 stay）、R12-L3（`warnOnce` key 在 `selfRig=null` 时产生 `…missing.none` 与 `…missing.0` 两条诊断噪声）、R12-L4（`.chr` 夹具为 CP949→UTF-8 文本、非逐字节）在最终字节上未变，维持 round-12 的 low 观察。
4. `t100` 的 `TOWN_DASH_ENABLED` 为引擎常量而非 profile 字段（报告已说明理由）；若后续要按版本/ PVF 切换，需升级为 profile 开关（涉及 JSON/Go 副本/profileData/schema 同步），当前按「止血 + 可逆 opt-in」可接受。
5. `botticelli` 的 `attackDelayMs` 为 `undefined`（action-only 怪无 `[attack delay]`）、其冷却来自 `cooltime[17]=4000`；若随机到没有 cooltime 或索引越界，会走 `attackDelay / scale`，而 `attackDelayMs` 缺省值来自 profile/回退（报告已有回退值，非本轮新增）。`botticelli attackSpeed=1000` 时实测是 1330（非 ÷scale 变化），报告表注「attackSpeed=850 也仍 4000」为 cooltime 行为，与代码一致。
6. `t99` 的 `getPortalTargetLabel` 硬编码中文名保留在 debug 路径（默认不显示）；`-1,-1` 内推 22px 与 `-2,-2` 公会特判为 Web 自定，t99 报告已如实列出，未改。
7. `t97` 实测 PC 城镇 ≈220 px/s（640×480 可见像素）与 1:37 web `speed` 143 的口径差异见 R13-F3；t97 的其余 5 项（副本内）因原版无法进入未实测，复审视其为未证实，不写成 PC 事实。

## 8. 遗留 / 待证（引用时不得写成 PC 事实）

- **EXE 攻速消费点未定位**（t95 §2.2/§6#1）：`.mob [attack speed]` → 内部字段原值存储已证，但「动作时长/冷却 ÷scale」只有 PVF 注释「1000=100% 调该动画整体速度」的语义依据，**EXE 未实证** → 代码/证据表 `ext:monster.attackSpeed.scalePolicy` 标 `provisional`（value=divide）。若后续定位真实公式，可切换 `divide`/`legacy` 回退。
- `.act [BEHAVIOR][CASTING] ms` 单位/语义未证（t95 §6#4），当前不作动作时长；`.act [SET ACTION][ATTACK] n` 作为 `[cooltime]` 索引是 t95 推断 [待证]。
- `.ai` 门控（`is the skill in cooltime()` 等）未接；每次攻击只用 `attack[0]`；多 attack action 轮转未实现。
- 初始冷却默认 0、受击冷却 `none`、玩家连段阈值 165/250 是旧 Web 自造项去除/保留后的 profile 默认值，PC 字段/时机未定位（`provisional:true`）。
- 装备/称号等攻速加成未达成、未伪造；`.mob [attack speed]` 是否线性除或为其它公式未证。
- `t102` 报告 §6#7：`schema.ts`/`types.ts` 仅 description 更新；`t103` 金币自动拾取也会重播 200ms `getitem` overlay（PC 未实测）；`t99` 的触发/落点/冷却、`t100` 的机制校准均待 t97。
- 浏览器实机观感（门柱/光效、纸娃娃各层 `getitem.ani` 对齐、法师 2 帧、城镇速度观感）未在本轮做像素复测；本轮只做了临时构建 6/6 字节一致与单测/门禁。

## 9. 复现命令（cwd=`web-client`，除注明外）

```powershell
npx tsc --noEmit
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t99-portal-visuals.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t100-town-movement.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t102-attack-speed.test.ts
node --experimental-transform-types --test tests/data-pvf/*.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts
node --experimental-transform-types --import ./tests/acceptance/ts-resolve-hook.mjs --test tests/acceptance/*.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/*.test.ts
node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test tests-protocol/*.test.ts
node --experimental-transform-types --import ./tests-protocol-ui/ts-resolve-hook.mjs --test tests-protocol-ui/*.test.ts
node --experimental-transform-types --import ./tests-integration/ts-resolve-hook.mjs --test tests-integration/*.test.ts
npm run test:wasm
node scripts/audit/scan-unverified-semantics.mjs --out "$env:TEMP\t105-gate.json" --quiet
node scripts/audit/scan-unverified-semantics.mjs --strict --out "$env:TEMP\t105-gate-strict.json" --quiet
node scripts/audit/scan-behavior-drift.mjs --out "$env:TEMP\t105-behavior.json" --quiet
node scripts/audit/scan-behavior-drift.mjs --strict --out "$env:TEMP\t105-behavior-strict.json" --quiet
node scripts/audit/scan-behavior-drift.mjs --demo t80-attack-speed --out "$env:TEMP\t105-demo-t80-attack-speed.json" --quiet
node --test scripts/audit/scan-unverified-semantics.test.mjs
node scripts/acceptance/behavior-drift-gate-status.mjs --json "$env:TEMP\t105-behavior-gate-status.json"
npx vite build --outDir "$env:TEMP\t105-build-<id>" --emptyOutDir
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs "$env:TEMP\t105-probe2.mjs"     # divide 600/1300、legacy 240/520、冷却 3750/1387.5
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs "$env:TEMP\t105-real-ani-probe.mjs" # 真实 .ani 1330/1200/520
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs "$env:TEMP\t105-probe4.mjs"      # botticelli 17→4000、chiefmong 1→500
```

%TEMP% 产物：`t105-build-dir.txt`、`t105-build-*/`、`t105-ani/*.ani.bin`（真实 PVF 字节）、`t105-ani-probe*.mjs`、`t105-real-ani-probe.mjs`、`t105-probe*.mjs`、`t105-gate*.json`、`t105-behavior*.json`、`t105-demo-*.json`、`t105-behavior-gate-status.json`。

## 10. 复审边界

- 本轮独立验证的是**最终 tracked dist 与当前源码一致**（6/6）、**最终字节上的单测/门禁**与**真实 PVF `.ani`/`.map`/`.mob`/`.act` 数据行为**；未在浏览器/PC 实机逐帧对比观感，也未修改任何产品代码/测试/dist。R13-F1 的 requiredFix 属 `docs/verify/t102-attack-speed.md` 更正 + 真实字节回归断言，完成后（并处理 F2）可复审转 pass；F3/F4 为 low，可在同一轮或后续跟进。
