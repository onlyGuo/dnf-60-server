# t99 验证记录（城镇传送门：过滤 guild-only 行 + 默认关闭自绘脉冲条/浮动目标名；保留 PVF 门动画）

- 任务：t99（web-engineer-1；attempt_id `ebca327c-c06e-4827-9f27-bd4a64c0c4c4`）。
- 依据：`docs/reverse/pickup-portal-hint-assets.md`（t96）§4.1/§4.2/§4.4/§4.5#1/#3；t92 GAP-PORTAL-03/09/01 已证实部分。用户 #5「地图传送门和 PC 不一致」。
- 写范围：`web-client/src/pvfCatalog.ts`（仅 portals 解析分支）、`web-client/src/main.ts`（仅常量 `TOWN_PORTAL_DEBUG_MARKERS` + 脉冲条/标签块包 debug 开关）、`web-client/tests/battle/t99-portal-visuals.test.ts`（新）、本报告。未改触发条件/落点/冷却/特殊值 (-1,-1)/(-2,-2)、未改 Java/game-files、未重建/覆盖 tracked dist（仍 `index-CceF_ZJN.js` 736,625 B 22:22:36 `20e40a6f…`）。

## 1. 改动（含行号/字节；2027-01-02 04:17–04:27 快照）

| 文件 | 改动 | 快照 |
|---|---|---|
| `web-client/src/pvfCatalog.ts` | `buildTownMap` 的 `[town movable area]` 分支收窄为只该节（L1313 `} else if (sec === '[town movable area]') {` → L1324 `portals.push({`）；新增忽略分支 L1334 `} else if (sec === '[guild agit entrance info]') { /* t99：忽略（公会内部返回点，不是城镇门；不进 portals / 不参与触发与落点） */ }`。保留同图 `(x,y,tv,ta)` 去重。 | 126,573 B 04:17:45 `2fc6a5d3d882dbd832556afec8dbfe364a1b14e936f686f2c8be623dd5497260` |
| `web-client/src/main.ts` | ① 新增模块级常量 L222-229：`const TOWN_PORTAL_DEBUG_MARKERS = false`（带 t99/PVF 依据注释：PC 无 8px 脉冲条/浮动目标名；门外观=地图 `[animation]` 门柱/光效动画）；② L4058-4096：原 `renderTown` 第 5 段「Subtle Portal Doorway Indicators」整块（`pulse`、`r.drawRect` 脉冲条、`→ ${label}` 文本、`getPortalTargetLabel` 调用）包进 `if (TOWN_PORTAL_DEBUG_MARKERS) { … }`，默认 false **不绘制、不调用**。`getPortalTargetLabel` 方法本体（L4261）保留给 debug 对照。地图 `[closeback]`/`[bottom]`（L4017-4021 附近）与 `[close]`（L4151-4155 附近）动画层循环未动。 | 250,217 B 04:27:27 `955173e571fd185cf9c9f899b5f239b060d26d86db7db90576b72aebbcb6e5db`（含 t98/t100 并行对 main.ts 其他区段的改动；t99 改动见上） |
| `web-client/tests/battle/t99-portal-visuals.test.ts`（新） | 4 项测试（见 §4） | 9,956 B 04:21:23 `af593c6fe1955aa7f3b7441f22483b1e0390e8d524e9951e9c8576a5d656d8df` |

未改：`map.portals` 的消费点逻辑（`main.ts` 触发循环 L2320-2327 仍 `for (const p of map.portals)`、`triggerAreaPortal` 的 `-1,-1`/`-2,-2` 特判与 `computePortalSpawn` 的 ±26/±38 落点、冷却 45、`.` `y±6` 触发容差）——按任务要求留给 t97。

## 2. PVF 依据（t96 已证实）

- 全 PVF 无 `[portal]` 标签（2,111 张 `.map` 0 张；`.twn/.dgn/.etc/.txt/.str/.key/.lst` 0）。
- 城镇门 = `.map [town movable area]` 6 整数 `x y w h targetVillage targetArea`：57 图 149 行（正式 147 + `sample/mapsample.map` 2）；目标分布 `(-1,-1)` 20、`(-2,-2)` 20、正数 109（正式 107）。Web 6 数解析正确。
- `[guild agit entrance info]` 11 行：8 行与同图 `[town movable area]` 的 `(x,y,w,h,-2,-2)` 重复，3 行独有（`onlyInGuild`）：`map/guildagit/guildagit_b.map`、`guildagit_h0.map`、`guildagit_s.map` 各 `30 229 30 40 8 0`（→ 城镇 8 区域 0，公会内部返回点，不是门）。t96 `docs/verify/t96/probe-result.json`：`townMovable.rows=149/files=57`、`guildAgit.rows=11/duplicatedInTownMovable=8/onlyInGuild=[guildagit_b,h0,s]`。
- PC 门外观 = 地图 `[animation]` 门柱/光效：`GatePillar.ani [close]`×16、`GatePillarLight.ani [close]`×16、`GateLight1.ani [normal]`×8、`GateBack.ani [closeback]`×8、`GateOutLight.ani [closeback]`×8、`Gate03/04.ani` 等（城镇 57 图 `[animation]` 层统计：normal 280/closeback 208/bottom 107/close 39 等）。Web 由 `main.ts` 的 `[closeback]`/`[bottom]`、`[close]` 层循环按 `map.anims` 正常绘制（本次未动）。
- PC 无自绘脉冲条与浮动 `→ 目标名`（`main.ts` 原 L4024-4057 自绘 8px 脉冲条、L4222-4237 `getPortalTargetLabel` 硬编码中文名）→ 已默认关闭。

## 3. 改动前后行为对照

| 项 | 改动前 | 改动后 |
|---|---|---|
| `map.portals`（合成含 guild-only 行） | `[town movable area]` + `[guild agit entrance info]` 合并去重 → 含 guild-only `30 229 30 40 8 0` | 只来自 `[town movable area]`；guild-only 3 行不进 portals；与门重复的 `-2,-2` 行仍由 `[town movable area]` 保留 |
| 公会路径 | `-2,-2` 门触发 `triggerAreaPortal(-2,-2)` → 特判到城镇 8 区域 4（`gate_guildagit.map`）；退出城镇 8 区域 4 的 `(2,2)` 门 → 特判回进入前城镇 | **不变**（guildagit_b/s/h0 的 `-2,-2` 行来自 `[town movable area]`，实测 probe-result L308-407 有 4 个 `-2,-2` 门）；仅 guild-only `30 229 30 40 8 0`（原会触发“前往城镇8区域0”）不再生效——非门、正确 |
| 默认城镇渲染 | 每个门画 8px 蓝/金脉冲条；玩家距门中心 <170 显示 `→ 目标名` | 不画脉冲条、不显示标签（`TOWN_PORTAL_DEBUG_MARKERS=false`）；只保留 PVF 地图动画（门柱/光效） |
| debug 对照 | — | 置 `TOWN_PORTAL_DEBUG_MARKERS=true` 可恢复旧标记与 `getPortalTargetLabel` 调用（仅调试） |
| 触发/落点/冷却/特殊值 | 按 `portals` 循环 + `y±6` + 特判 | **不变**（t97 待实测项） |

## 4. 测试（新增 `web-client/tests/battle/t99-portal-visuals.test.ts`，4/4）

| 测试 | 断言 |
|---|---|
| T99-PORTALS（合成 map） | `[town movable area]` 3 行 → `portals` 3 行，6 数 `[x,y,w,h,tv,ta]` 一致；guild-only `30 229 30 40 8 0` 不在 portals；与门重复的 `60 100 30 30 -2 -2` 保留 1 份；源码锚点：`portals.push` 只在 `[town movable area]` 分支，`[guild agit entrance info]` 分支不 push |
| T99-PORTALS（真实 fixture） | `map-mapsample.map.txt`（`[town movable area]` 2 行）→ portals `[[0,30,150,100,1,1],[300,20,150,100,1,2]]` |
| T99-PORTALS（门动画） | 合成 map 的 `[animation]`：`[close]`=gatepillar.ani、`[normal]`=gatelight1.ani、`[closeback]`=gateback.ani 均解析保留（aniPath 经 normalize 小写）；`main.ts` 的 `[closeback]/[bottom]` 与 `[close]` 层绘制循环与 `drawAniAt` 未动 |
| T99-MARKERS | `const TOWN_PORTAL_DEBUG_MARKERS = false`；`if (TOWN_PORTAL_DEBUG_MARKERS) { … }` 块内包含脉冲条 `pulse`/`drawRect`、`→ ${label}` 文本、`this.getPortalTargetLabel(...)`；全文件 `this.getPortalTargetLabel(` 仅 1 处调用且在 debug 块内（默认不调用）；触发/特判/`y±6` 逻辑仍在且未改 |

注：测试仅新增，未改任何既有测试（`grep portals` 全仓既有 tests 无对 `portals` 的断言，无回归）。

## 5. 验证（2027-01-02 04:17–04:30 快照；并行 t97/t98/t100 进行中，tracked dist 未重建）

| 项 | 命令（cwd=web-client 除非注明） | 结果 |
|---|---|---|
| tsc | `npx tsc --noEmit` | exit 0（04:28:52 复跑；04:22/04:28 期间曾出现并行任务写入 `dungeonEngine.ts` 的中间态错误 `notePickupRequest` 不存在，04:24:41/04:26:31 收敛后 exit 0；与 t99 无关） |
| t99 新测 | `… --test tests/battle/t99-portal-visuals.test.ts` | **4/4** |
| battle | `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts` | **83/83**（含 t99 4） |
| data-pvf | `node --experimental-transform-types --test tests/data-pvf/*.test.ts` | **152/152** |
| physics | `… --test tests/physics/physics.test.ts tests/physics/wasm-crosscheck.test.ts` | **33/33**（run-acceptance 47/47） |
| wasm | `npm run test:wasm` | 5 文件 / 1140 帧 / 100% bit-exact |
| run-acceptance | `node scripts/acceptance/run-acceptance.mjs`（04:28 快照） | **15/17 套件，357/358，failed=1**：FAIL tsc（当刻并行中间态，04:28:52 已恢复 exit 0）+ baseline 13/14（tracked dist 未重建 `index-CceF_ZJN.js` 22:22:36，预期）；PASS acceptance 41/41、physics 47/47、data-pvf 152/152、protocol 61/61、protocol-ui 32/32、integration 11/11、wasm、d1-status、room02-status、combat-experience-status、check-map、wiring-audit、未实证语义门禁、行为漂移门禁、vite build |
| 主门禁 | `node web-client/scripts/audit/scan-unverified-semantics.mjs --out … --quiet` / `--strict --quiet`（cwd=仓库根） | **exit 0 / exit 0**；`summary={blockers:0, warnings:0, infos:50, consumedSemantics:107, fallbacks:132, fallbackConsumed:40, codeMagic:913, commentMagic:424, ignoredHits:457}`；`--demo t49` exit 2（期望） |
| 行为门禁 | `node web-client/scripts/audit/scan-behavior-drift.mjs --out … --quiet` / `--strict --quiet` | **exit 0 / exit 0**；`--demo t48` exit 2（期望） |
| 主门禁自检 | `node --test web-client/scripts/audit/scan-unverified-semantics.test.mjs` | **21/21** |

## 6. 遗留（未做/待 t97 或后续，如实）

- **触发条件**（`main.ts` `portalCooldownTicks<=0` + 矩形 `x..x+w, y-6..y+h+6`，`y±6` 为 Web 自定容差、PVF 无依据）与**落点**（`computePortalSpawn` 的 ±26/±38、纵向门朝向规则）**未改**——t97 待实测；`computePortalSpawn` 仍按 `portals` 回指门查找（guild-only 行过滤后不再参与落点匹配；`guildagit_b/s/h0` 回主厅 `(8,0)` 原靠 guild-only 行 + 自定规则，过滤后该落点路径不再存在，但该行本非门、公会回主厅经 `-2,-2` 特判 → 城镇 8 区域 4，符合 PVF 语义）。
- 公会 `-2,-2` 特判（`main.ts` L1811-1825）与 `[gate]` 出生 474/234 未动；公会大厅「回进入前城镇」是 Web 自定（t96 §4.4），未改。
- `-1,-1` 地下城入口内推 22px（Web 自定）、`.twn [minimap rect]` 未消费等 t96 清单事项未做。
- 目标名文案（`getPortalTargetLabel` 硬编码中文名）保留于 debug 路径，默认不显示；如需彻底移除由后续任务决定。
- 门柱/光效动画「PC 展示方式」为依 `.map [animation]` 数据 + Web 渲染逻辑的推断（t96 §7 定级「中」），未在 PC 实机逐帧对照；本次未动其渲染。
- tracked dist 未重建（captain 统一重建）；t100/t102 待做（同一 main.ts 的 `stepTown` 区段与怪物攻速，按 captain 顺序）。
