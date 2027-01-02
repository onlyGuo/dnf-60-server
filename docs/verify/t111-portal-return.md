# t111：城镇传送门落点 / 触发容差对齐（t96 §4.5#2/#4/#5）

- 任务：t111（web-engineer-1；attempt `98673b69-47f0-49ac-9a26-55e27293f6fd`）
- 来源：t96 `docs/reverse/pickup-portal-hint-assets.md` §4.4 / §4.5 第 2/4/5 条；用户 03:43 反馈「地图的传送门和 PC 客户端不一致」的继续修复（t99 已处理外观/guild 行）。
- 结论：`computePortalSpawn` 的落点公式改为 Java `TownCatalog.computeReturn`（C# `ComputeDungeonReturnFromMap`）的等价实现（去掉 ±26/±38 与「横向门上下跳」）；`y±6` 自定容差提为 profile `lineA.townPortalTrigger.yTolerancePx`（默认 6 保留现状，0 为 opt-in 严格按门矩形）。触发方式 / `isMoving` 门控 / 冷却 / `(-1,-1)` 内推 22px / `(-2,-2)` 特判 **未改**；坐标方向 `dir` 的 3/5 规则沿用旧规则并标 provisional（C# 未给）。**未改 Java / game-files；未重建 tracked dist。**
- 快照：2027-01-02 06:20–06:23（与 web-engineer-2 的 t110 并行；最终快照见表）。

## 1. Java 源码依据（只读核对）

`src/main/java/com/dnfcn/server/pvf/catalog/TownCatalog.java`

- `computeReturn(AreaParse area)`：**L129–182**（注释明示 `C# ComputeDungeonReturnFromMap`；`TownCatalog.java` 21:29:02 `c6344ab2…` 未改）。
  - 逐行 `PvfText.strip(raw)`；空行跳过；`equalsIgnoreCase` 比较四个节标题（`[town movable area]`、`[/town movable area]`、`[virtual movable area]`、`[/virtual movable area]`）。
  - `inTown` 段：`p.length >= 6`，`x,y,w,h,tv,ta` 全为 int，**`tv == -1 && ta == -1`** 时 `foundPortal = true; px,py,pw,ph = 门`（遍历覆盖 → **取最后一条**）。
  - `else if (inVirtual)` 段：`p.length >= 4`，`foundWalk = true`；累计 `minX = min(minX, x)`、`maxX = max(maxX, x + w)`、`minY = min(minY, y)`、`maxY = max(maxY, y + h)`。
  - `if (foundPortal && foundWalk)`（**L169–181**）：
    - `int midX = (minX + maxX) / 2;`（Java int 除法，向零截断）
    - `int portalMid = px + pw / 2;`
    - `int rx = portalMid >= midX ? px - 75 : px + pw + 75;`
    - `int ry = py + ph / 2;`
    - 依次夹取：`if (rx < minX + 40) rx = minX + 40;` `if (rx > maxX - 40) rx = maxX - 40;` `if (ry < minY + 20) ry = minY + 20;` `if (ry > maxY - 20) ry = maxY - 20;`
    - `area.hasReturn = true; area.returnX = (short) rx; area.returnY = (short) ry;`
  - `foundPortal && foundWalk` 不成立时**不写返回点**（无 return 坐标）。
- `safeReturn(village, area, fallbackX, fallbackY)`：**L209–214**——区域算出返回点优先；否则 `fallbackX > 80 ? fallbackX : 320`、`fallbackY > 80 ? fallbackY : 230`。
- t96 §4.5#4 原文对照：明确「对城镇互切，目标图内回指门的落点应按 C# 的 `portalMid>=midX ? px-75 : px+pw+75, ry=py+ph/2` 再夹取到 walk 包围盒内」；§4.5#5：方向规则 C# 里不存在。

## 2. 公式对照

### 2.1 Java `computeReturn` 与 TS 等价函数

`web-client/src/pvfCatalog.ts:134–161` 新增导出纯函数 `computePortalReturnPoint(portal, walkRects)`：

```
walk 包围盒 = { minX: min(r.x), maxX: max(r.x + r.w), minY: min(r.y), maxY: max(r.y + r.h) }   // 全部 rect 的并集
midX      = Math.trunc((minX + maxX) / 2)        // Java (minX+maxX)/2 向零截断
portalMid = portal.x + Math.trunc(portal.w / 2)  // Java px + pw/2（int 除法）
rx        = portalMid >= midX ? portal.x - 75 : portal.x + portal.w + 75
ry        = portal.y + Math.trunc(portal.h / 2)
if (rx < minX + 40) rx = minX + 40
if (rx > maxX - 40) rx = maxX - 40
if (ry < minY + 20) ry = minY + 20
if (ry > maxY - 20) ry = maxY - 20
```

- 无 `walkRects`、或所有 rect 非法（非有限数）→ 返回 `null`（对应 Java `foundWalk=false`，不写返回点）。
- 负数时使用 `Math.trunc` 而不是 `Math.floor`（Java 的 `/` 向零截断）；正数两者相同。
- 夹取顺序与 Java 完全一致（含「先 +40 后 -40」的覆盖顺序）。

### 2.2 `computePortalSpawn` 回指门分支（`pvfCatalog.ts:1744–1773`）

```
recip = dstMap.portals.find(p => p.targetVillage === srcV && p.targetArea === srcA)   // 回指门
if (recip) {
  pt = computePortalReturnPoint(recip, dstMap.walkRects)
  if (pt) {
    let dir = 5
    if (!(recip.w > recip.h * 1.4) && recip.x + recip.w * 0.5 >= dstMap.width * 0.5) dir = 3   // 旧规则，provisional
    return { x: Math.round(pt.x), y: Math.round(pt.y), dir }
  }
}
// pt 为 null（无 walkRects）或无回指门 → 旧 fallback 链（未改）：
//   areaDef.areaType === 'gate' → { gateSpawnX, gateSpawnY, 5 }
//   walkRects.length > 0 → { round(x + min(180, w*0.5)), round(y + h*0.5), 5 }
//   否则 → { 474, 234, 5 }
```

- 移除内容：旧横向门 `y+h+26` / `y-26` 取 `clampToWalkable` 近者、旧纵向门左 `x+w+38` / 右 `x-38` 再 `clampToWalkable`、私有 `hitsPortal()`（±26/±38 与横向上下跳均无 PVF/C# 出处）。
- `dir`：**C# 只算坐标、未给朝向**（t96 §4.5#5）。沿用旧规则（横向门 `w > h*1.4` → 5；纵向门且门中心 `>= dstMap.width*0.5` → 3，否则 5），在源码与报告中均标 **provisional**。`dir=5` = 朝右进入，`dir=3` = 朝左进入。
- **语义边界（如实记录）**：
  1. Java `computeReturn` 选的是 `[town movable area]` 中 `tv==-1 && ta==-1`（地下城入口）**最后一条**；TS `computePortalSpawn` 按 t96 §4.5#4 的「目标图内回指门」选 `targetVillage===srcV && targetArea===srcA`。两者选门口径不同，本次按 t96 任务要求实现「回指门」，未改 Java 语义，也未把 `(-1,-1)` 进副本的流程接成 `safeReturn`。
  2. Java `foundWalk` **只认 `[virtual movable area]`**；TS 的 `dstMap.walkRects` 在 `[virtual movable area]` 缺失时由 `.til [pass type] 0` 行派生（`pvfCatalog.ts:1616–1657`）。因此无 virtual 的地图通知 JS 仍会有一个 walkRect 而 Java 不会写返回点。本次未加来源标志（`walkRectsFromVirtual`），如实记录为遗留差异。
  3. TS 的 fallback 链（gate 出生点 / `walkRects[0]` 中点 / `(474,234)`）与 Java `safeReturn` 的 fallback 规则（>80 用 fallback，否则 320/230）不同；fallback 链不在本次范围内，未改。
  4. 真实 `.map` 样本 `map/mapsample.map` 的 `[town movable area]` 两行是 `0 30 150 100 1 1` 与 `300 20 150 100 1 2`（**没有 `(-1,-1)`**），因此严格地说 Java `computeReturn` 对这张样例图 `foundPortal=false`、不会写返回点。`T111-REAL-MAP` 验证的是「用该真实 `.map` 的两节数据（门行 + virtual 行并集）代入回指门公式」，而不是 Java 选门语义的端到端。作为公式与真实 walk 数据的回归有价值，但**不得据此声称完整复现了 Java 对回指门的端到端选门**。

### 2.3 明确数值（测试 `T111-FORMULA` / `T111-REAL-MAP`）

test rects：`[0,160,1200,300]`（walk `[0,1200]×[160,460]`），`midX=600`，夹取 `x∈[40,1160]`、`y∈[180,440]`（与 `T111-FORMULA` / `T111-SPAWN` 断言逐条一致）：

| 门 `(x,y,w,h)` | portalMid | rx（分支） | ry 原始 | 夹取后（断言） | 来源 |
|---|---|---|---|---|---|
| `(400,140,100,40)` 横向左半 | 450 < 600 | 400+100+75=575 | 140+20=160 | **`(575,180)`**（y clamp minY+20） | T111-FORMULA / SPAWN（dir 5） |
| `(700,140,100,40)` 横向右半 | 750 >= 600 | 700-75=625 | 160 | **`(625,180)`** | T111-FORMULA |
| `(550,140,100,40)` 恰在 midX | 600 >= 600 | 550-75=475 | 160 | **`(475,180)`** | T111-FORMULA |
| `(0,250,40,100)` 纵向左边界 | 20 < 600 | 0+40+75=115 | 300 | **`(115,300)`** | T111-FORMULA / SPAWN（dir 5） |
| `(1160,250,40,100)` 纵向右边界 | 1180 >= 600 | 1160-75=1085 | 300 | **`(1085,300)`** | T111-FORMULA / SPAWN（dir 3） |
| `(-200,150,100,40)` 左侧图外 | -150 < 600 | -200+100+75=-25 → clamp minX+40 | 150+20=170 | **`(40,180)`**（x clamp） | T111-FORMULA / SPAWN（dir 5） |
| `(1400,150,100,40)` 右侧图外 | 1450 >= 600 | 1400-75=1325 → clamp maxX-40 | 170 | **`(1160,180)`**（x clamp） | T111-FORMULA |
| `(300,-100,100,40)` 上方图外 | 350 < 600 | 300+100+75=475 | -100+20=-80 | **`(475,180)`**（y clamp minY+20） | T111-FORMULA |
| `(300,500,100,40)` 下方图外 | 350 < 600 | 475 | 500+20=520 | **`(475,440)`**（y clamp maxY-20） | T111-FORMULA |

真实样本 `map-mapsample.map.txt`：

- `[town movable area]`：`0 30 150 100 1 1`、`300 20 150 100 1 2`；
- `[virtual movable area]`：`0 100 1500 300`、`100 0 1300 500` → 并集 `x∈[0,1500]`、`y∈[0,500]` → `midX=750`；夹取 `x∈[40,1460]`、`y∈[20,480]`；
- 门 1 `(0,30,150,100)`：portalMid=75<750 → rx=0+150+75=**225**，ry=30+50=**80** → `(225,80)`，`dir=5`；
- 门 2 `(300,20,150,100)`：portalMid=375<750 → rx=300+150+75=**525**，ry=20+50=**70** → `(525,70)`；
- 经 `computePortalSpawn`（回指门=门 1，`targetVillage/targetArea = 1/1`）→ `(225,80), dir 5`。

## 3. 触发容差 profile 化（t96 §4.5#2）

- `web-client/src/data/physicsProfile.ts`：`LineAExtras` 新增
  `townPortalTrigger?: { yTolerancePx: number; provisional: boolean; source: string }`（L171–177）；
  解析：`ptRaw = la.townPortalTrigger`（对象）；`yTolerancePx` 缺失 → 6（保留现状，不告警）；非数值/负数 → `laWarnings.push('lineA.townPortalTrigger.yTolerancePx 非法…：使用显式默认 6（t111）')` 并回 6；`provisional: true`；extras 组装加入 `townPortalTrigger`（L625）。
- `web-client/src/data/profiles/ch12.lineA.json` 与 `web-client/core/sim/profiles/ch12.lineA.json`：新增
  `"townPortalTrigger": { "yTolerancePx": 6, "provisional": true, "source": "t111（t96 §4.5#2，[待证]）：旧 main.ts 自定 `[town movable area]` 门触发 Y 容差 ±6（无 PVF/C# 出处；PVF 只给 x y w h）→ 默认保留 6（非 PC 实证），可设 0 opt-in 严格按门矩形触发；PC 触发规则未实测（t97 城镇场景内未见地面传送门），不改触发方式/isMoving 门控/冷却/特殊值。" }`
  （两文件 8,676 B，LF，字节一致 `5BEAC6F78BC3…`）。
- `web-client/src/data/profileData.ts`：`node tools/gen-profile-data.mjs` 重新生成（包含 t110 并发生成的其它内容；本文件不是手改）。
- `web-client/src/main.ts:2358–2370`（`stepTown` 内、`if (isMoving) { … }` 分支中）：
  ```
  const portalTriggerYTol = this.physicsProfile.lineA.townPortalTrigger?.yTolerancePx ?? 6
  if (this.portalCooldownTicks <= 0) {
    for (const p of map.portals) {
      if (this.selfX >= p.x && this.selfX <= p.x + p.w && this.selfY >= p.y - portalTriggerYTol && this.selfY <= p.y + p.h + portalTriggerYTol) {
        void this.triggerAreaPortal(p.targetVillage, p.targetArea)
        break
      }
    }
  }
  ```
- **未改**：`isMoving` 门控（`else` 分支 `selfMotion='rest'` 仍在 L2371–2376）、`x∈[p.x, p.x+p.w]`、`portalCooldownTicks<=0`、`for...break` 首个命中、`triggerAreaPortal`（L1825）、45/35 tick 冷却（L1830/L1796）、`(-1,-1)` 内推 22px、`(-2,-2)` 特判、`targetVillage/targetArea` 传参。
- 待证标注：`isMoving` 门控、触发条件（PC 实测验否未知）、`yTolerancePx=6` 均为 `[待证]`；profile source 与注释均写明，**不臆断 PC 触发规则**。

## 4. 改动文件与最终快照（2027-01-02 06:14–06:20；最终采集 06:22–06:23）

| 文件 | 改动 | 最终大小 / mtime / SHA-256（前 16） |
|---|---|---|
| `web-client/src/pvfCatalog.ts` | 新增 `computePortalReturnPoint`（L134–161）；重写 `computePortalSpawn` 回指门分支（L1744–1773）；删除 `hitsPortal`；L1616–1657 的 `.til` 派生未改 | 136,390 B / 06:14:22 / `8d81e63c6141e612…`（旧 134,300 B 05:03:20） |
| `web-client/src/main.ts` | L2358–2370 触发容差改 profile 变量（`?? 6`）；其余未改 | 251,636 B / 06:15:33 / `7320f062828922bf…`（t110 并行改其它区段） |
| `web-client/src/data/physicsProfile.ts` | `LineAExtras.townPortalTrigger`（L171–177）；解析（L407–423）；extras 组装 `townPortalTrigger`（L625） | 73,689 B / 06:15:05 / `a9731c74844ebc71…` |
| `web-client/src/data/profileData.ts` | `gen-profile-data.mjs` 重新生成（含 t110 并行内容） | 42,358 B / 06:15:15 / `db59cb6aa54f7ea1…` |
| `web-client/src/data/profiles/ch12.lineA.json` | 新增 `townPortalTrigger` 段 | 8,676 B / 06:15:10 / `5beac6f78bc3ad12…` |
| `web-client/core/sim/profiles/ch12.lineA.json` | 同上，与 src 副本字节一致 | 8,676 B / 06:15:10 / `5beac6f78bc3ad12…` |
| `web-client/tests/battle/t111-portal-return.test.ts`（新） | 7 个 node:test（见 §5） | 18,088 B / 06:19:47 / `c80d20186adc3d73…` |
| `web-client/tests/battle/t99-portal-visuals.test.ts` | 顶部说明同步；末尾 y±6 断言改为 profile 变量断言 | 10,546 B / 06:15:53 / `13d332a66433da1d…` |
| `docs/verify/t111-portal-return.md`（新） | 本报告 | —（写后采集） |
| `web-client/dist/assets/index-BlZU7o4C.js` | **未重建/未覆盖** | 746,584 B / 05:35:11 / `096e5019448f325b…` |
| `src/main/java/…/TownCatalog.java` | **只读，未改** | 15,578 B / 21:29:02 / `c6344ab27295e8b9…` |

未改 Java、`game-files`、tracked dist；未新建其它产品文件。

## 5. 测试

新增 `web-client/tests/battle/t111-portal-return.test.ts`（**7 个 node:test**）：

1. **T111-JAVA-MIRROR**：测试内独立的 `javaComputeReturnRef`（镜像 Java 逐行）与 `computePortalReturnPoint` 在多组门位/包围盒（含负坐标、横向/纵向、四边夹取）上 `deepEqual`。
2. **T111-FORMULA**：明确数值：`RECT {0,160,1200,300}`，walk `[0,1200]×[160,460]`、`midX=600`、夹取 `x∈[40,1160]`、`y∈[180,440]`；横向、恰中点、左/右边界纵向门、四边夹取。
3. **T111-SPAWN**：`computePortalSpawn` 回指门分支用 Java 公式（不含 ±26/±38）；横向/纵向 `dir`；回指门选择（仅匹配 `srcV/srcA` 的门）；无 walkRects → fallback `(474,234)`。
4. **T111-SPAWN-FALLBACK**：无回指门时旧 fallback 链（gate 出生点 / `walkRects[0]` 中点 / `(474,234)`）不变。
5. **T111-REAL-MAP**：真实 `map-mapsample.map.txt` 的两节（`[town movable area]` 2 行、`[virtual movable area]` 2 行）→ 解析 → 公式数值 `(225,80)` / `(525,70)` → 经 `computePortalSpawn` `(225,80), dir 5`。说明见 §2.2 第 4 条（sample 无 `(-1,-1)` 门）。
6. **T111-TRIGGER-PROFILE**：默认 `yTolerancePx=6`、`provisional=true`；JSON 覆盖 0 / 12 经 `parsePhysicsProfile(CH12_PROFILE, la)`；非法 -3 → 回 6 且告警含 `townPortalTrigger.yTolerancePx` 与 `非法`；physicsProfile 源码确有读取 `la.townPortalTrigger`；main.ts 使用 `portalTriggerYTol`（`?? 6`）。
7. **T111-ANCHOR**：pvfCatalog 源码含 `export function computePortalReturnPoint`、`Math.trunc((minX + maxX) / 2)`、`Math.trunc(portal.w / 2)`、`portalMid >= midX ? portal.x - 75 : portal.x + portal.w + 75`、`portal.y + Math.trunc(portal.h / 2)`；旧 ±26/±38/`hitsPortal` 已移除；main.ts 的 `isMoving` 门控、`portalCooldownTicks<=0`、`triggerAreaPortal`、`(-1,-1)` 内推 22px、冷却 45 仍在。

测试命令与结果（cwd=`web-client`；执行 06:20–06:23 快照）：

| 命令 | 结果 |
|---|---|
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t111-portal-return.test.ts` | **7/7 pass** |
| `… --test tests/battle/t99-portal-visuals.test.ts` | **4/4 pass** |
| `… --test tests/battle/*.test.ts` | **125/125 pass** |
| `… --test tests/physics/*.test.ts` | **47/47 pass** |
| `node --experimental-transform-types --test tests/data-pvf/*.test.ts` | **161/161 pass** |
| `node --experimental-transform-types --import ./tests/acceptance/ts-resolve-hook.mjs --test tests/acceptance/*.test.ts` | **41/41 pass** |
| `node --experimental-transform-types --import ./tests-integration/ts-resolve-hook.mjs --test tests-integration/*.test.ts` | **11/11 pass** |
| `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test tests-protocol/*.test.ts` | **65/65 pass** |
| `node --experimental-transform-types --import ./tests-protocol-ui/ts-resolve-hook.mjs --test tests-protocol-ui/*.test.ts` | **32/32 pass** |
| `npm run test:wasm` | ALL WASM GOLDEN PASSED：5 files / 1140 frames / 100% bit-exact |
| `npx tsc --noEmit`（cwd=web-client） | **exit 0** |
| `npm run build -- --outDir "$env:TEMP\t111-dist-check" --emptyOutDir`（临时 outDir） | **exit 0**（`✓ built in 1.36s`）；tracked dist 未动 |
| `node --test scripts/audit/scan-unverified-semantics.test.mjs`（cwd=仓库根） | **21/21 pass** |

说明：`tests/battle` 的 125 = t111 之前 118 + t111 新增 7；`tests/physics` 47 不变；其余与 t107 基线一致。

## 6. 门禁（06:21，cwd=仓库根）

| 门禁 | 结果 |
|---|---|
| `node web-client/scripts/audit/scan-unverified-semantics.mjs --out …/unverified-semantics-report.json --quiet` | **exit 0**；`summary {blockers:0, warnings:0, infos:50, consumedSemantics:107, fallbacks:132, fallbackConsumed:40, codeMagic:919, commentMagic:445, ignoredHits:463}` |
| 同上 `--strict --out …/unverified-semantics-strict-report.json --quiet` | **exit 0** |
| `node web-client/scripts/audit/scan-behavior-drift.mjs --out …/behavior-drift-report.json --quiet` | **exit 0**；`{blockers:0, warnings:0, infos:0, models:4}` |
| 同上 `--strict --quiet` | **exit 0** |
| `… scan-unverified-semantics.mjs --demo t49 --quiet` | **exit 2**（期望的反例） |
| `… scan-behavior-drift.mjs --demo t48 --quiet` | **exit 2** |
| `… scan-behavior-drift.mjs --demo t80-attack-speed --quiet` | **exit 2** |

与 t107 基线相比 `blockers/warnings/infos/codeMagic` 不变（`infos:50, codeMagic:919`），即新增 Java 公式常量（75/40/20）没有引入新告警或 blocker。

## 7. 遗留 / 待证

1. **触发条件未 PC 实证**：t97 实测城镇「格兰之森」场景内未见地面传送门、左右边界不切图，副本返回城镇未实测。本次仅将 `y±6` 自定容差提为 profile（默认 6 非 PC 实证）；`isMoving` 门控、`x∈[p.x,p.x+p.w]`、冷却与门触发方式**未改**，`isMoving` 门控/触发条件仍 `[待证]`。
2. **`(-1,-1)` 内推 22px、`(-2,-2)` 特判**：保留现状（t96 §4.4 认为与 PVF 数据一致，但 22px 与「回进入前城镇」无 PVF 依据），待后续实机校准。
3. **`dir` 3/5**：沿用旧规则并标 provisional（C# `computeReturn` 只算坐标）；若取得 C#/EXE 朝向规则再改。
4. **选门口径差异**：Java `computeReturn` 取 `tv==-1&&ta==-1` 的**最后一条**（副本返回点语义）；TS 按 t96 §4.5#4 取目标图「回指门」。副本→城镇的 `safeReturn` 链路在 Web 未接入（本次范围外）。
5. **walkRects 来源差异**：TS 在 `[virtual movable area]` 缺失时用 `.til` 派生的 walkRect；Java `foundWalk` 只认 virtual。本次未加 `walkRectsFromVirtual` 标志来精确镜像 Java（如实记录）；若后续需严格镜像，可在 `buildTownMap` 记来源并在 `computePortalSpawn` 对非 virtual 来源不套用 `computePortalReturnPoint`。
6. **fallback 链**（gate / `walkRects[0]` / `(474,234)`）与 Java `safeReturn`（>80 用 fallback，否则 320/230）不同，未改（本任务只要求落点公式）。
7. **真实样本** `map-mapsample.map` 无 `(-1,-1)` 门，`T111-REAL-MAP` 仅验证公式与 walk 并集（见 §2.2 第 4 条）。
8. **并行快照**：t110（web-engineer-2）期间改 `pvfCatalog.ts` 的 `.str` 读取与 `main.ts` 提示区，本报告快照为 06:14–06:20 的并发状态；`profileData.ts` 由生成脚本整体生成。t111 的锚点在最终快照中复核仍在（`pvfCatalog.ts:134/1744`、`main.ts:2358–2370`）；集成后建议以最终快照再跑一次 tsc + t111 测试。
9. **tracked dist 未重建/未覆盖**：仍 `dist/assets/index-BlZU7o4C.js`（746,584 B，05:35:11，`096e5019448f325b…`）；待 captain 按集成结果统一重建。临时构建输出在 `%TEMP%\t111-dist-check`。
10. **报告/测试夹具编码坑（记录）**：真实 `.map` 行尾为 `\r\r\n`；测试里 `split(/\r?\n/)` 后单行尾部残留 `\r`，因此剥离 `//` 注释须先 `trim()` 再 `replace(/\/\/.*$/, '')`（否则 `$` 因尾部 `\r` 匹配失败、注释未剥离；曾导致 `T111-REAL-MAP` 失败，已修复）。
