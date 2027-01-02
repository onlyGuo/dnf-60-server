# 全面对照审计：当前 TS 前端 vs PC A12 行为/表现全量 GAP 清单（t92）

> 任务：t92（web-auditor，attempt `6c3a728f-377e-4e94-bef4-2efd84bc782b`）。用户 2027-01-02 03:43 实机反馈 6 项，并要求全面反编译、完整对比前端 TS 后制定计划并开发。
> 口径：**以当前字节为准**（2027-01-02 03:49–04:1x 采集）。`docs/compare/web-vs-pc.md`（t10，2027-01-01 早期）只作线索，**已逐项核对现码**；旧结论与现码不符处以现码为准并标注。
> 范围：只读 `web-client/src`、`dist`、`analysis/pvf`、`docs/reverse`、`docs/verify`；**写范围仅 `docs/audit/**`**；未改产品源码/测试/dist/资源。
> 配套机器可读清单：`docs/audit/full-parity-gap-2027-01-02.json`。
> **证据纪律**：`[IDA]`/`[PVF]`/`[脚本]`/`[实测]`=已证实（注明来源）；`待证`=尚需 t93/t94/t95/t96/t97 的反编译或 PC 实测（`docs/reverse/town-movement-input.md`、`monster-facing-motion.md`、`attack-speed-frequency.md`、`pickup-portal-hint-assets.md`、`docs/verify/pc-observed-behavior-2027-01-02.md` 在本次快照时**尚未落盘**）。凡写「用户实机」= 2027-01-02 03:43 用户单次实机观察，不等同于 IDA 证据。

---

## 0. 快照与读法

| 文件 | sha256 前16 | 字节 | mtime | 备注 |
|---|---|---|---|---|
| `web-client/src/dungeonEngine.ts` | `D059BC541BAA3C31` | 294,674 | 03:19:53 | t88 后（仅注释 +488 B）；当前 6,499 行 |
| `web-client/src/main.ts` | `E1800269ACB78EA9` | 246,856 | 20:38:49 | 1 月 1 日 |
| `web-client/src/input.ts` | `52022749B9E826E4` | 9,381 | 03:36:17 | 1 月 1 日 |
| `web-client/src/data-pvf/monsterAi.ts` | `D432A47C1C724B8F` | 56,611 | 20:47:54 | t80 攻速回退等 |
| `web-client/src/data-pvf/combat.ts` | `C97C219032307420` | 60,062 | 21:57:01 | t79 冷却 clamp 修复等 |
| `web-client/src/data/battleTiming.ts` | `ED76AFF4DB326B99` | 32,573 | 16:53:28 | 未变 |
| `web-client/src/data/physicsProfile.ts` | `FD91152EBB8288C3` | 67,267 | 21:56:02 | |
| `web-client/src/pvfCatalog.ts` | `5B5852FF1C505CDF` | 125,791 | 16:46:17 | |
| `web-client/src/data-pvf/mobDefaults.ts` | `265EE5E4AC5BAAC6` | 9,436 | 20:41:58 | t79 已修 moveSpeed=0 保留 |
| `web-client/dist/assets/index-CceF_ZJN.js` | `20E40A6F2ADBB146` | 736,625 | 22:22:36 | tracked dist；t88 独立重建**字节一致**（行为=03:19 源码） |

**读法**：本清单每条含 `id / 领域 / PC 证据 / 当前 TS 文件:行 / 差异 / 严重度(P0/P1/P2) / 修复建议 / 验收方法`，并标「已证实 / 待证」。**P0 = 用户 6 项实机反馈直接对应项**（另有若干同根因拆分项）。

---

## 1. 用户 6 项 P0 摘要（共 10 条 P0）

| 用户反馈 | P0 编号 | 当前根因（已读码确认） | PC 证据状态 | 修复方向（待 t93–t97 确认后落地） |
|---|---|---|---|---|
| ① 怪物朝向不对 | **GAP-MON-01**、GAP-MON-04 | `renderMonster` 用 `drawAniAt(..., !m.facingLeft)`（`dungeonEngine.ts:6010`）；`decideMonsterAction` 仅 stay/move 重算 `facingLeft = dxToTarget < 0`（`monsterAi.ts:657`），**attack/hit/down 保持 s.facingLeft（644/650）**；`drawAniAt` 还会叠加帧 `flipH`（`pvfCatalog.ts:2165`）。t88「旧 `!m.facingLeft` 正确」基于 2 张旧 dist 静态帧 + 单怪种 goblin，**与用户 03:43 实机冲突**（见 §5） | 待证（t94 多怪种多状态 IDA + t97 录屏逐帧）；t82 旧 dist 2 张静态帧**不足以**当行为结论 | 不得沿用 t82/t88 结论关闭；按 t94/t97 重定：素材默认朝向（逐怪种）、转向时机（attack 中是否追尾转身）、`flipH` 叠加、hit/down/dead 朝向 |
| ② 玩家和怪物攻击速度/频次不对 | **GAP-PLY-01**（玩家）、**GAP-MON-02**（怪物） | 玩家：`scale = attackSpeed/1000`、动作/读条时长 **÷ scale**（`battleTiming.ts:51-64,69-77,129-163`；`dungeonEngine.ts:3372-3441` 的 `scaledStepMs`）；怪物：t80 已**回退**为不除 scale（`monsterAi.ts:517-537`，`windup/total=220/520` 或 `.ani`、冷却=`attackDelay×jitter` 不除 scale），攻速仅诊断。玩家公式未定位（`battleTiming.ts:8-10` 自注 provisional）；怪物旧 Web 回退非 PC 事实 | 待证（t95 反编译攻速/冷却/连段公式 + t97 实测间隔）；t3 §3.1 只证 `.mob [attack speed]` 1000=100%；真实 `.mob`：attackSpeed 中位 750、740/1052<1000；attackDelay 缺失 641/1052；attackMotion 461/1135（t75/t88） | 用 t95 的 PC 公式替换玩家 ÷scale；怪物按 `.mob [attack speed]/[attack delay]` PC 语义（t95）；不要以 legacy 220/520/1500 当事实 |
| ③ 拾取东西没动画 | **GAP-PICK-01**（+GAP-PICK-03 时机） | 点击掉落即 `sendGetItem`（`main.ts:3411-3418`）；X 键 54px 内即发（`dungeonEngine.ts:1946-1951`）；金币 44px 触碰自动发（`:1782-1785`）；`renderGroundDrop` 仅静态图+名称胶囊（`:6031-6084`）；0:39 回包仅删掉落物并 push `dmgTexts`（`:1574-1599`）。**全程无角色拾取动作、无掉落物飞入/消失动画、无音效** | 「无动画」已证实（读码）；PC 拾取动作/动画资源/1:46 发送时机待证（t96 PVF 资源 + t97 实测） | 拾取动作（`.chr` 通用 motion/ani）→ 到帧发 1:46 → 0:39 后飞入/获得提示；金币单独表现；按 t96/t97 定 |
| ④ 城镇双击方向键 PC 不加速但 web 会 | **GAP-TOWN-01**（+ GAP-TOWN-03/04） | `input.ts:199-222`：双击左/右（窗口 16 帧，`input.ts:57`）→ `dashLatchedDir` → `INPUT.DASH`；`ShiftLeft/Right`（默认 `dashKeys`，`:56`）也置 DASH；`main.ts:2274` `isDashing = isMoving && (mask & INPUT.DASH)`，`:2291` 城镇直接 `computeMoveVelocity(..., mode: isDashing ? 'dash' : 'walk')` → 用 dash 表 286/238/136/114 px/s（walk 143/119/114/95）；`:4119` 动画时钟还 ×1.55。**根因=输入层不区分城镇/副本 + stepTown 把 DASH 当 dash** | 用户实机（2027-01-02 03:43）：城镇双击方向键 PC 不加速、web 会加速；t10 MOVE-07 曾把双击当「DNF 常规」（**已被用户实测否定，待 t93 IDA**）；城镇是否允许 Shift 奔跑待证 | 城镇 `stepTown` 不消费双击（以及按 PC 结论决定 Shift）→ 一律 walk 表；保留副本内奔跑（若 t93 确认副本可用双击/某键）；同步 1:37 速度与 `selfDashing` 动画 |
| ⑤ 地图传送门与 PC 不一致 | **GAP-PORTAL-01**（+PORTAL-02/03/05/06） | 城镇 portal = `.map [town movable area]`/`[guild agit entrance info]` 的 6 个整数 `x y w h targetVillage targetArea`（`pvfCatalog.ts:1313-1329`）；**渲染是自绘脉冲矩形条 + 170px 内 `→ label`**（`main.ts:4024-4056`），不是 PC 传送门素材/外观；触发区 `x∈[p.x,p.x+p.w]∧y∈[p.y-6,p.y+p.h+6]` 且**只在 isMoving 时检测**（`main.ts:2319-2327`）；落点 `computePortalSpawn`（`pvfCatalog.ts:1665-1713`）=反向 portal 中心 ±38/±26+clampToWalkable，无反向则 gate 坐标/walkRect 中点/474,234；`(-1,-1)` 地下城入口、`(-2,-2)` 公会 8/4 硬编码（`main.ts:1793-1818`） | 代码现状已证实；PC 传送门数据字段/外观/触发/落点/门的可见条件待证（t96 + t97） | 以 t96 的 `[portal]/[town movable area]` 真实语义为准重写解析→渲染（PC 贴图/动画）→触发区→落点；待证前不要臆断；见 §3 PORTAL 表 |
| ⑥ 各种提示缺失 | **GAP-UI-01**（提示体系）、**GAP-PICK-02 / GAP-UI-02**（回包未注册）、**GAP-UI-03** | `showToast` 仅屏幕上方单行金色文字（`main.ts:751-754`；绘制 `:3649-3654`，320,58）；`pushSystemMsg` 只塞 `chatLogs`（`:756-759`），全码仅少数硬编码调用（`:585-587`）；**1:46 `onGetItemResult`（`a12Client.ts:1044-1047` 已解析）与 1:48 `onMoveMapResult`（`:1048-1051`）在 `main.ts` 均未注册** → 背包满/换房失败静默；0:39 仅 `dmgTexts` 浮字（`dungeonEngine.ts:1574-1599`）；无 PC 的系统提示框/获得提示/任务提示样式 | 未注册回调/无提示=已证实（全仓 grep）；PC 提示类别/文本/样式/触发时机待证（t96 资源 + t97 实测） | 先补注册 1:46/1:48 失败回调并 toast；按 t96 的 PVF `.str/.etc` 与 t97 样式建提示清单（拾取/获得、条件不足、冷却、错误码、系统消息、NPC/任务提示） |

> 注：`GAP-UI-02` 的 `onGetItemResult`/`onMoveMapResult`/`onDropItemResult` 未注册属于**读码已证实**的缺失；这是「提示缺失」里最具体的根因之一，可独立于 t96/t97 先修。

**全部 10 条 P0（与 §7 一致）**：`GAP-TOWN-01`、`GAP-PLY-01`、`GAP-MON-01`、`GAP-MON-02`、`GAP-PICK-01`、`GAP-PICK-02`、`GAP-PORTAL-01`、`GAP-PORTAL-04`、`GAP-UI-01`、`GAP-UI-02`。用户 6 项映射：#1→MON-01；#2→PLY-01 + MON-02；#3→PICK-01（+ PICK-02 失败提示）；#4→TOWN-01；#5→PORTAL-01 + PORTAL-04（换房失败静默）；#6→UI-01 + UI-02（+ PICK-02）。

---

## 2. 分领域 GAP 清单（每条：id / 领域 / PC 证据 / 当前 TS 文件:行 / 差异 / 严重度 / 修复建议 / 验收）

### 2.1 输入 / 城镇移动（TOWN）

| id | 领域 | PC 证据 / 值（等级） | 当前 TS 文件:行与现状 | 差异 | 严重度 | 修复建议 | 验收方法 |
|---|---|---|---|---|---|---|---|
| **GAP-TOWN-01** | 城镇移动/输入 | 用户实机 2027-01-02 03:43：城镇双击方向键 **PC 不加速**、web 会加速 `[实测-用户]`；双击/Shift 是否为 PC 奔跑键待 t93 IDA / t97 录屏 `待证`；t10 MOVE-07 旧「双击→奔跑常规」已被用户实测否定 | `input.ts:199-222`（双击 16 帧窗→`dashLatchedDir`→`INPUT.DASH`；Shift → DASH 见 `:56,220-222`）；`main.ts:2274` `isDashing = isMoving && (mask & INPUT.DASH) !== 0`；`:2291` `mode: isDashing ? 'dash' : 'walk'`；`:2283-2285` 注释自认城镇与副本统一用 dash 表；`:4119` `selfDashing` 动画时钟 ×1.55 | 城镇内双击/Shift → dash 286/238/136/114 px/s（walk 143/119/114/95），PC 城镇不加速 | **P0** | 城镇 `stepTown` 不消费双击触发的 DASH（以及按 t93 结论决定是否屏蔽 Shift）；城镇一律 `walk`；副本保留奔跑；`selfDashing`/1:37 速度同步 | Chrome `/webplay/`：城镇按住右 1s 位移=143px（±5%）；双击右 1s 仍=143px；Shift+右 1s=143px（若 t93 定 Shift 也不加速）；副本双击右 1s=286px；1:37 抓包 speed 与位移一致 |
| **GAP-TOWN-02** | 城镇同步 1:37 | `[脚本]` 1:37 请求 `u16 x+u16 y+u8 dir+u16 speed`；服务端只存坐标/广播 0:22（t8 §2.2、`lib/town.js:150-160`） | `main.ts:2312-2317`：`if (logicFrame - lastNetSyncFrame >= 12)` 才发；`dir = this.selfFacingLeft ? 3 : 5`（仅左右）；`speed = round(hypot(vel.vx, vel.vy))`；停步 `:2331-2333` 发 speed=0 | 只发 3/5 两方向（上下/斜向没有方向码？）；速度合成值（斜向 walk ≈164 等）是否等同 PC 的 speed 语义；间隔 12 帧（200ms）是否 PC | P1（待证 t93） | 等 t93 定义 dir 枚举与 speed 口径；按 PC 频率/方向发送 | WS 抓包 `1:37` 字节与 PC 录屏/反编译枚举对照；斜向/上下移动各抓一次 |
| **GAP-TOWN-03** | 输入/键位 | PC 可经 `1:235` 保存键位（A12）；Shift 是否为 PC 奔跑键待 t4 输入实测 `待证` | `input.ts:49-57` 默认 `Arrow*` + `KeyC` 跳 / `KeyX` 攻 / `KeyZ` 技能 / `ShiftLeft/ShiftRight` `dashKeys`；`main.ts:511-514` 从 profile lineA.input 注入 | Shift 在城镇也触发 dash（用户只证了双击；Shift 待 t93/t97） | P1（待证） | 待 t93/t97 确认 Shift 的 PC 作用域（城镇/副本）；据结果屏蔽/保留 | 城镇/副本各按 Shift+右 1s 位移对照 PC |
| **GAP-TOWN-04** | 输入/双击窗口 | 双击窗口 16 帧（约 267ms）是旧 TS 值（`ch12.lineA.json input.dashTapWindowFrames=16`，非 A12 实证）`待证` | `input.ts:57` 默认 16；`:201/205` `frameCounter - lastTapFrame <= dashTapWindowFrames`；`main.ts:513` 从 profile 注入 | 窗口数值与 PC 是否一致未证；它直接决定城镇/副本双击灵敏度 | P2（t93） | 待 t93 确认窗口（ms/帧）；用 profile 字段承载 | 单测边界帧 16/17；录屏 PC 双击间隔阈值 |
| **GAP-TOWN-05** | 城镇移动表现 | PC 城镇移动/奔跑动画与速率未实证 `待证` | `main.ts:4119` `animTime = selfDashing ? elapsedMs * 1.55 : elapsedMs`；`:4123` 用 `selfMotion`（rest/move）选动画 | 自造 1.55× 动画时钟加速；若城镇禁 dash，这段也需回落 | P2 | 与 TOWN-01 同步；PC 奔跑动画另行实测 | 逐帧截图/录屏对照城镇移动动画 |
| **GAP-TOWN-06** | 城镇边界/碰撞 | PC 城镇碰撞/障碍语义待 t93 `待证` | `main.ts:2296-2310` 用 `isWalkable(map, tryX, tryY)` + 轴分离滑动；`pvfCatalog.ts:1719` 以 `walkRects` 判定；`main.ts:2340-2356` 摄像机夹取 | 碰撞区域是否等于 PC 的 `[virtual movable area]`/可走区；是否贴墙滑行、是否可出界 | P2（待证） | 待 t93 校对可行走区与碰撞算法 | 城镇四角/斜向顶墙测位移；与 PC 录屏对照 |
| **GAP-TOWN-07** | 城镇同步频率 | PC 1:37 频率未见公开；t10 MOVE-08 标「间隔需按 PC 修正」`待证` | `main.ts:2312-2317` 每 12 逻辑帧（200ms）发一次，移动中；停步发一次 | 频率未证（200ms 是否 PC） | P2 | 待 t93/t97 | WS 抓包间隔 vs PC 实测 |
| **GAP-TOWN-08** | 输入/键位显示 | PC 键位 UI、提示（如「按方向键移动」）待 t96/t97 `待证` | 输入键位读取见 `input.ts:7-16`（BLOCKED_CODES 等）；HUD 提示文字？全码 grep 无「按…移动」类引导提示 | 可能缺 PC 引导/键位提示 | P2（待证） | 由 t96 提示清单统一处理 | 见 UI 验收 |
| **GAP-TOWN-09** | 移速表 | `[IDA]` walk 143/119/114/95、dash 286/238/136/114（t1 §0/§2.2，t10 MOVE-01/02）；城镇/副本同一 CCharacter 体系（t10 MOVE-06） | `physicsProfile.ts computeMoveVelocity()`（walk/dash 表按斜向取轴）；`main.ts:2288-2291` `moveAttrScale(selfMoveSpeed, speedRateScale)` + `getMoveSpeedRate(null,0/1)` | **一致**（C 类）；但注意 `getMoveSpeedRate` 传 null 槽表（恒 1.0）、`selfMoveSpeed` 来自服务端属性千分比 | C（非 GAP） | 保持；核对 `selfMoveSpeed` 值域与 PC | 移速单测（已有）|
| **GAP-TOWN-10** | 城镇传送门触发（输入） | PC 传送门触发方式待 t96/t97 `待证` | `main.ts:2319-2327` 传送门检测在 `if (isMoving)` 分支内 → 站立不动不会触发；`triggerAreaPortal`（`main.ts:1789`） | 站着/按上键/走入即触发 的规则未证实；移动才有检测是自造 | P1（待证） | 按 t96/t97 改为 PC 触发（或保留走入触发），不在证据前臆断 | 城镇站在传送门上静止 2s 是否切图；录屏对照 |
| **GAP-TOWN-11** | 输入/DASH latch | 双击后的 latch 清除规则未实证 `待证` | `input.ts:208-210`：松开该方向且无上/下时清 `dashLatchedDir`；`:220-222`：latch 或 Shift → `INPUT.DASH` | 松开→再按同向是否仍持续 dash；PC 的奔跑持续条件 | P2（待证） | 按 t93/t97 校正 | 单测/录屏 |
| **GAP-TOWN-12** | 城镇移动与 NPC/面板 | PC 打开 UI/对话时禁止移动？待证 | `main.ts:2253-2263`：`dialogNpc`/`debugTeleportOpen`/`townMapOpen`/`mapLoading` 时 `selfMotion='rest'` 不动 | 合理但未证 | P2 | 待 t97 | 打开城镇地图/NPC 对话时试移动 |

### 2.2 玩家战斗（PLY）

| id | 领域 | PC 证据 / 值（等级） | 当前 TS 文件:行与现状 | 差异 | 严重度 | 修复建议 | 验收方法 |
|---|---|---|---|---|---|---|---|
| **GAP-PLY-01** | 玩家攻速/频次 | 攻速公式 `scale=attr/1000`、动作时长 ÷scale 是 t48/t52 占位、**无 PC EXE 实证**（`battleTiming.ts:8-10` 自注；t95 待证）；用户实机 03:43：玩家攻速/频次不对 `[实测-用户]` | `battleTiming.ts:51-64 resolvePlayerSpeedScale`（每次消费都告警 provisional）；`:69-77 scaledDurationMs/scaledStepMs`；`:129-163 resolveBasicAttackTiming`（`.ani` 基时长 ÷scale）；`:194-229 resolveSkillActionTiming`（casting ÷castSpeed）；`dungeonEngine.ts:3372-3441` `stepActiveSkillAction`（`scaledStepMs(dtMs, actionScale)`；读条 `castRemainMs` 墙钟）；普攻 `:2176` | 玩家攻速高→动作时间 ×1/scale（850→×1.176 变慢方向正确性待证）；与 PC 实际攻速/帧时序对照未证 | **P0**（用户 #2） | 等 t95 反编译 PC 攻速公式（攻击间隔/帧 delay 缩放/连段取消）；以 profile 字段承载；不要以告警当已修 | t97 PC 录屏：同一武器攻速下 3 连段时间；对照 TS 的 `durationMs` 与实测帧；单测攻速 850/1000/1200 |
| **GAP-PLY-02** | 连段窗口/倍率 | PC 连段窗口/取消时机与倍率未实证（t2 §3.2 只给 `.skl level info`）`待证` | `dungeonEngine.ts:2405` `comboResetMs = resolveComboWindowMs(comboTiming.durationMs)`（`battleTiming.ts:381 COMBO_RESET_GRACE_MS=250`、`:388-392` = 缩放后动作墙钟 +250ms）；`:2399` 连段倍率 `1.42/1.16/1.0` 字面量；`:2383` `comboStep = (comboStep % 3)+1` | 250ms 容差、倍率、最大 3 段与循环规则都是 web 自造/旧值 | P1（t95） | 等 t95/t97；窗口与倍率入 profile/数据 | 录屏对照同一攻速连段空隙；单测窗口边界 |
| **GAP-PLY-03** | 普攻动作时长 | `.ani` 帧 delay 累加为唯一时序（t2 §4.1）；哨兵/保持帧 10000ms 语义未实证 | `battleTiming.ts:85-97 aniActionDurationMs`（delay≥5000 视为哨兵排除；全哨兵/空 → undefined）；`:20-30 BASIC_ATTACK_FALLBACK_MS`（attack1/2/3 240、dashattack 320、gunner_hcan_attack3 310）；`:129-163` | 排除 10000ms 保持帧的阈值/语义是推断（`:80-83` 自注）；fallback 240/320 非 PC | P1 | 等 t95 的 PC `.ani` 动作结束/帧 tick 语义 | 单测（已有）；录屏对照动作总时长 |
| **GAP-PLY-04** | 技能读条/动作 | `[PVF]` `.skl [casting time]`（样本 600ms）；位移/取消规则待 t95 | `battleTiming.ts:194-229 resolveSkillActionTiming`（casting ÷ castSpeed scale，读条期间冻结动作时钟 `dungeonEngine.ts:3420-3421` castRemainMs 递减、`t49:cast-rule` 告警 `:3405`）；`dungeonEngine.ts:3441` `phaseMs >= maxHoldMs`；`maxHoldMs` 字面量 14 处（`t66:skill-hold` 仅告警） | 读条冻结动作时钟、castSpeed 缩放、maxHoldMs 字面量均未实证 | P1（t95） | 按 t95 的 PC 技能读条/取消规则；maxHoldMs 入 `.ani`/`.skl` 数据 | 单测读条时长；录屏对照技能前摇 |
| **GAP-PLY-05** | 技能冷却 | `[PVF]` `.skl [cool time]` 毫秒；PC 是否全局 clamp 未定位；t79 已改默认不消费 clamp | `combat.ts:32-33,521-523,590-617`（clampMin/Max 默认不消费；仅 profile verified/provisional 时钳制）；`dungeonEngine.ts:2406-2423` resolveMpCost/resolveCooldown 调用；`weaponCooldownMul/weaponMpMul` 未传入（combat.ts:515/576/… 支持） | **已修**：119/300 技能的 >25000 冷却不再被截（t79）；武器冷却/MP 倍率仍未接（E-07） | P2（武器倍率） | 保持 t79 默认；补传 weapon 倍率 | 单测/巡检（t75 AR-04 已建议） |
| **GAP-PLY-06** | 伤害合成 | `[PVF]` `.atk [damage]/[damage bonus]/[absolute damage]` 数据入口高、合成公式低（t2 §5.3 未定位）；暴击/背击/浮动未定位 | `dungeonEngine.ts:4722-4726` `computeDamage({ profile, attackPower: baseDamage, backAttack: isBackHit })` —— **未传 `atk`/`skillMultiplier`/`skillFlatBonus`**；`combat.ts:273-280` 走回退 100/0/0；暴击 0.28/1.5、背击 1.08、浮动 0.92-1.08 为回退表 | `.atk [damage]`（443 个真实值）、`absoluteDamage`（167）不进技能伤害；暴击/背击/浮动为 provisional | P1（t95） | 按 t95 传 `.atk` 合成；暴击/背击公式等实证 | 单测（atk 传参前后差异）；录屏伤害数值对照 |
| **GAP-PLY-07** | 普攻帧级命中 | `.ani` 0x0F 帧框（t2 §4.3：attack3 帧 2/3 实测）；activation/去重未定位（t1 §8.2） | `dungeonEngine.ts:4569 stepMeleeFrameHitFor`；`:4606-4616` attack1/2 `.ani` 无 0x0F → 帧窗 2..5 用 `playerAttack1/2Fallback` 框（x16,y-16,w112,h32,d92）；`:4647` Y 容差 `meleeTol.tolerancePx`（42） | fallback 帧窗与框、Y 容差 42 为旧值 provisional；命中时点/去重未证 | P1 | t95/实测校准；帧级去重按 PC | 单测帧窗；录屏命中时点 |
| **GAP-PLY-08** | 玩家受击/硬直 | 玩家受击动作按 reaction 映射（t66 已修：`PLAYER_HURT_MOTION_DEFAULT`）；受击硬直/击退数值 provisional（hitStopRaw 60→199ms、knockbackDefault 400、accel 2010） | `dungeonEngine.ts`（t66 `resolvePlayerHurtMotion` 映射；`resolvePlayerHurtFeedback`）；受击时长 199ms（lineA） | 受击 199ms/击退 400/accel 2010 是旧值 provisional；受击动作映射已修 | P2（t95） | 等 t95/t4 校准 | 单测/录屏 |
| **GAP-PLY-09** | 玩家无敌/倒地 | lineA provisional（t4 阻塞） | 现值：`invuln.onCharacterLiveMs 2000 / grabMs 1500 / grabLoopMs 1300 / monsterHitMs 650`；`downTicks 42`（`ch12.lineA.json`）；`t75` 告警可达性已修 | 未实证 | P2 | 等 t4 动态校准 | profile 变体单测 |
| **GAP-PLY-10** | 玩家冲刺跳/空射 | PC 动作/时序待 t95 | `dungeonEngine.ts:1639` jumpAttack scaledStep；`resolveGunnerBulletAssets`（speed 10.5/16.5/14.0/15.0；range 390/540/440/470；pierce 3/2/1/1）；`pierceLeft` 99/999 7 处 | 子弹/技能字面量未数据化（t75 SA2-11 未做） | P2 | 数据化 | — |
| **GAP-PLY-11** | 玩家 HP/MP 属性 | 服务端权威；客户端读 `.chr` 初始值（atfighter hp 210/mp 110 等）作本地模拟 | `main.ts`/`dungeonEngine` 接受 self stats；`a12Client.ts` getInt16(/10) 还原属性 | 无新 gap（边界） | — | — | — |
| **GAP-PLY-12** | 技能攻击力基线 | 旧自造下限 65+22Lv 已移除（t65/t75）→ `rawAtk = max(physAtk, magAtk)` | `dungeonEngine.ts:2444`；`:2025` 普攻 `baseAtk = max(physAtk,magAtk)` | 已修 | C | 保持 | 单测 |

### 2.3 怪物（MON）

| id | 领域 | PC 证据 / 值（等级） | 当前 TS 文件:行与现状 | 差异 | 严重度 | 修复建议 | 验收方法 |
|---|---|---|---|---|---|---|---|
| **GAP-MON-01** | 朝向/素材翻转 | 用户实机 03:43：怪物朝向不对 `[实测-用户]`；t88 结论：素材默认朝左→旧 `!m.facingLeft` 正确（旧 dist t82 两张静态帧 + Goblin Attack1.ani 无 flipH）`[实测-旧dist]`；**冲突见 §5**；多怪种/多状态素材朝向待 t94/t97 `待证` | `dungeonEngine.ts:6010` `drawAniAt(r, aniPath, sx, drawY, animClock, !m.facingLeft, 0, 0, alpha)`；`:6002-6003` aniKey（dead→down、hit→damage、else state）；`:6005` animClock=freeze?0:stateMs；`pvfCatalog.ts:2165` `effFlipX = flipX !== f.flipH`；`monsterAi.ts:657` facingLeft=dxToTarget<0；`:644,650` attack 保持 s.facingLeft；`dungeonEngine.ts:5141` m.facingLeft=decision.facingLeft；`:1428` 出生 `facingLeft: mx >= this.px` | 用户看到的朝向问题至少可能有：攻击中不转向、素材默认朝左的结论只覆盖 goblin、帧 `flipH` 叠加、其它怪种/anim 朝向、hit/down/dead 朝向 | **P0**（用户 #1） | 不沿用 t82/t88 结论；按 t94（多怪种多状态 IDA/ani 帧）与 t97（PC 录屏逐帧，玩家左右/绕后）重定：素材默认朝向表（逐怪/逐ani）、转向时机（attack 中是否追尾）、flipH 处理、hit/down/dead 朝向 | 单测扩展：至少 3 怪种 × stay/move/attack/hit/down/dead × 玩家在左/右/绕后，捕获 drawAniAt 的 flipX；浏览器逐帧录屏对照 PC |
| **GAP-MON-04** | 朝向/转向时机 | PC 怪物朝向更新时机（每次决策/攻击前/只 move/受击）未实证 `待证`（t88 §3.3 自认） | `monsterAi.ts:657` stay/move 分支 `facingLeft = dxToTarget < 0`（每 tick）；`:644/:650` attack 分支返回 `s.facingLeft` 不重算；hit/down 分支 `:614/:616` 同 s.facingLeft | 玩家绕后时怪不转身（攻击中保持进入攻击时朝向）；PC 是否追尾 | P1（与 MON-01 同源，t94） | 待 t94/t97 确定转向时机后改 `decideMonsterAction` | 录屏：玩家绕后 180° 时怪是否转身；单测 |
| **GAP-MON-02** | 怪物攻速/频次 | 用户实机 03:43：怪物攻速/频次不对 `[实测-用户]`；t80 已回退 t48 ÷scale 为 legacy（不除）`[code]`；PC 攻速/冷却公式未定位（t95 待证）；t3 §3.1 仅证 1000=100%；真实 `.mob`：attackSpeed 中位 750、740/1052<1000；attackDelay 494/1052 有值（中位 1500、max 7000，缺失 641→1500）；attackMotion 461/1135（t75/t88） | `monsterAi.ts:517-537` `attackSpeedScalePolicy` 默认 legacy（不除 scale）；`:543-551` baseTotalMs/baseWindupMs（`.ani` 的 total/首 0x0F 起点；无 attackAni → 220/520）；`:615-616` `nextAiCooldownMs = attackDelayMs × (jMin + draw×jRange)` 不除 scale；`:597-609` hitPoint=`!attackDidHit && elapsed>=windupMs`；`:660-670` stepPx；`.mob attackSpeed` 只诊断输出 | 怪物攻速不影响频率（attackSpeed 仅诊断）；攻击周期 = 动作 total（520 或 ani）+ attackDelay×(0.75-1.10)（不除 scale）；无 attackMotion 的 674/1135 怪用 220/520；与 PC 不符（用户） | **P0**（用户 #2） | 等 t95 反编译 PC「[attack speed]/[attack delay]/[cool time]/.ani 帧时序」的消费公式；不要以 legacy 当事实；攻击频次统一由 PC 公式驱动 | t97 PC 录屏：同怪连续攻击间隔、前摇；TS 行为测试（windup/hitPoint/冷却）；对比 2–3 怪种 |
| **GAP-MON-03** | 怪物动作素材 | `.mob [attack motion]` 存在 461/1135（40.6%），674/1135 无（t88 §3.1）；无则攻击动画回退 stay（t88 §6） | `pvfCatalog.ts loadMonsterDef`（`atosis` 键 `:3060-3070,3095`；`anis.attack` 回退 see `:3070` 附近）；`dungeonEngine.ts:6002-6003` 渲染缺省回退 `anis.stay` | 59.4% 的怪攻击时播放 `stay` 动画（站着不动）——用户「怪物动作不对」的可能性 | P1 | 无 attack motion 的怪按 PC 的实际行为（可能 stay 动画本身/攻击帧在其他动画；需 t94/t96 数据）；输出逐怪告警 | 对 674 只怪抽样录屏；TS 统计 anis.attack===anis.stay 的怪数 |
| **GAP-MON-05** | 怪物 AI 状态机 | PC 由 `.ai`（DestinationSelect/Action/MoveMethod）驱动（t3 §4/§6）；`.ai`/aiPattern 未消费（t75 SA2-17）`待证 t94` | `monsterAi.ts:488+ decideMonsterAction`（自定义状态机：stay/move/attack/damage/down/dead；`facingLeft` 等）；`pvfCatalog.ts:3034 aiPattern` 已解析未用；`monsterAi.ts:303-307` cooltime/sight/vision/warlike/keepDistance 只复制；think/dest 已不消费（t66 A-14） | 行为不等价：无巡逻/保持距离/视野/好战度/cooltime 轮换等；每 tick 重决策 | P1 | 接 `.ai` 解释器（t94 或后续）；短期保持现状并明确标注 | `.ai` 样本单测；t97 录屏对照（远程怪保持距离、巡逻） |
| **GAP-MON-06** | 受击硬直/击退 | `.mob [hit recovery]` 是数据字段（t3 §3.1，中位 900ms）；`.atk [push aside]`（t2 §2.2，非零 2585/2915）；t75 SA2-05/06 `[code]` | 受击 `dungeonEngine.ts damageSingleMonster`（现 `computeHitReaction` at 约 `:46xx`）：reaction damage/down → 固定 `delay=trunc(0.6×333)=199ms`（`hitStopRaw=60` 工具默认）、speed 800/400、accel −4020/−2010；`hitRecovery` 只 else 分支（none/damage except human）插值；`resolveMonsterHitstunMs`（`monsterAi.ts:701`）死代码；`knockbackX`/`pushAside` 入参未用于 `mob.vx`（只 `dir*hit.speed`） | hitRecovery 对 90.4% 的 `.atk`（damage/down）无效；击退固定；pushAside 不生效 | P1（t75 遗留，t95） | t95 用 PC 公式/实测；hitRecovery/pushAside 接入或明确「PC 不消费」 | 单测：不同 hitRecovery/pushAside 的硬直/击退差异；录屏 |
| **GAP-MON-07** | 怪物移动速度/包络 | t73 回退旧 Web 包络（`clamp(moveSpeed/260,0.85,2.1) px/tick`）；用户 2027-01-01 19:32 反馈速度怪；t75：794/1052（75.5%）封顶 126px/s、raw 中位 700→126（5.56×）；t79 已修 `moveSpeed=0` 保留 0（`mobDefaults.ts:39-50 zeroIsValue`） | `monsterAi.ts:184-257`（legacy 包络 260/0.85/2.1；<=0 → 0）；`mobDefaults.ts:39-52`（moveSpeed zeroIsValue=true）；`attackSpeed0`（22）仍当缺失→1000；`hitRecovery=0`（17）仍当缺失→500 + 告警（t79） | 速度包络是旧 Web（非 PC）；0 速怪已修；其余 0 字段仍按旧语义；「首发速度」是否 PC 待 t74/t95 | P1（t74） | 等 t74 真换算；包络参数已外置可覆；`attackSpeed/hitRecovery=0` 语义待 t3 校准 | 巡检饱和比例（t75 AR-03）；录屏测 goblin/foreman 到达时间 |
| **GAP-MON-08** | 攻击冷却/节奏 | `.mob [attack delay]` 实测 300..7000（中位 1500）；[cool time] 与 [attack info] 成对（t3 §3.1）；PC 语义待 t95 | `monsterAi.ts:270-288 pick`（attackDelay=`.mob` 或回退 1500）；`:615-616` jitter `0.75 + rand*0.35` → attackDelay×[0.75,1.10)；`:615` 只在 reset 时设 `nextAiCooldownMs`；`cooltimeMs` 阵列不消费 | 冷却值/随机抖动范围（0.75–1.10）为旧值；缺失 attackDelay 641/1052 → 1500；`cooltime` 未接 | P1（t95） | 按 t95 的 PC attack delay/jitter/cooltime 语义 | 行为测试/录屏对照 |
| **GAP-MON-09** | 怪物出生/初始状态 | PC 出生动画/初始朝向/错峰未实证 | `dungeonEngine.ts:1428` `facingLeft: mx >= this.px`；`:1432` `stateMs: (i*170)%600`；`:1436` `aiCooldownMs: 650 + (i%4)*260`；`fadeMs: 500`（`:1427?`） | 初始朝向/错峰/冷却/淡出为自造 | P2（t97） | 待录屏校准 | 录屏 |
| **GAP-MON-10** | 怪物死亡/受击动画 | `.mob` 有 stay/move/attack/damage/damage2/down/overturn（`pvfCatalog.ts:3095`）；overturn 渲染未用 | `dungeonEngine.ts:6002-6003` `aniKey = dead?down : hit?damage : state`；`state 'down'`→down；overturn 无引用 | 无 `overturn`/`damage2` 渲染；dead 只淡出 `alpha = fadeMs/500`（`:5997`） | P2 | 待 t94/t97 | 录屏 |
| **GAP-MON-11** | 攻击判定/尺寸 | `.atk [hit info]` 两数值语义未确认（t3 U5）；单侧攻击盒；Y 容差；reach | `dungeonEngine.ts` 怪攻击段（`computeMonsterAttackDamage` / `mobAttackBoxAt` / `monsterAttackBoxHalfDepth`）；`monsterAi.ts resolveMonsterReach`（`.ani` 远端 → 72/180 回退）；`attackVerticalTolerancePx=need(ext:...=28)`（`monsterAi.ts:549`）；`mobDims` halfW/halfH（`.mob width/depth → halfH`） | `.atk hit info` 已不再当 reach（t61 修）；ani reach / 72/180 / 28 / hurtbox 仍 provisional | P2（t95） | 待实证 | 单测 |
| **GAP-MON-12** | 怪物 HP/伤害量级 | t3 §2：HP 由 0:29 与 `.mob [ability category]` 驱动，公式未定位；t75：HP 公式 95+7.5L²+38L（lv1 141…lv70 39505）；HP MAX 默认 ignore（同 level 同血）；怪伤害 12+4.5Lv（17..327）未用 `.atk` | `monsterAi.ts:737-798 computeMonsterMaxHp`；`:808-838 computeMonsterAttackDamage` | 未实证公式；HP MAX 数据被忽略；`.atk damage` 未用于怪攻击 | P1（t95） | 按 t95/t3 | 巡检 HP 表（t75 AR-08/09） |


### 2.4 掉落 / 拾取（PICK）

| id | 领域 | PC 证据 / 值（等级） | 当前 TS 文件:行与现状 | 差异 | 严重度 | 修复建议 | 验收方法 |
|---|---|---|---|---|---|---|---|
| **GAP-PICK-01** | 拾取动画 | 用户实机 03:43：拾取东西没动画 `[实测-用户]`；PC 拾取动作/动画资源与 1:46 发送时机待证（t96 PVF 资源 + t97 实测） | 点击掉落 `main.ts:3411-3418`（`dg:pickup:` → `pickedSent=true; sendGetItem`）；X 键 `dungeonEngine.ts:1946-1951`（`findNearestItemDrop(54)` → sendGetItem）；金币 `:1782-1785`（距离 ≤44 自动 sendGetItem）；`renderGroundDrop` `:6031-6084` 仅静态 fieldImage + 名称胶囊（无飞入/消失/闪光动画）；0:39 `onItemPickedUpPacket` `:1574-1599` 只 `drops.splice` + `dmgTexts.push` | **全程无拾取动作/动画**：无 `.chr` 动作、掉落物不飞向角色、无音效、无拾取延迟 | **P0**（用户 #3） | 按 t96/t97：实现拾取动作（角色 `.chr` motion/ani）→ 在 PC 对应帧/时机发 1:46 → 0:39 后掉落物飞入/消失 + 获得提示（对应 UI）；金币/物品分开；资源取 PVF（`pickup*.ani` 等由 t96 给出） | 浏览器录屏：点击物品→角色动作→物品消失→获得提示，逐帧对照 PC t97；自动化：点击后 x 帧内 `1:46` 出现，0:39 后掉落物在 x 帧内移除且有获得提示 |
| **GAP-PICK-02** | 拾取失败提示（1:46 回包） | `[脚本]` 1:46 成功 `{1}`、背包满 `{0,3}`（t8 §5；t10 PROTO-07 曾指出旧代码无 46 分支——**现已解析**但没接提示） | `a12Client.ts:1044-1047` 解析 `ok / error` 并调用 `cb.onGetItemResult?.(ok, error)`；`protocol/callbacks.ts:261` 有声明；**全仓无注册**（`main.ts` 未出现 `onGetItemResult`；protocol-ui/state.ts 也未 wrap） | 拾取失败（背包满等）**静默无提示**；成功也没有 1:46 的回包反馈 | **P0**（用户 #6） | `main.ts` 注册 `onGetItemResult`：失败→toast/系统提示（PC 文案按 t96）；成功可忽略（0:39 也会来） | 单测：调用 onGetItemResult(false,3) 触发 toast/提示；浏览器：背包满拾取→有提示；WS 抓 1:46 |
| **GAP-PICK-03** | 1:46 时机 | PC 先播放拾取动作再发 1:46？还是点击即发（待 t96/t97）`待证` | 点击/按 X/自动拾取立即 `sendGetItem`（`main.ts:3416`、`dungeonEngine.ts:1784,1951`） | 不知道 PC 的 1:46 是在拾取动作哪一帧发（拾取距离/延迟） | P1（t96/t97） | 待证后把发送移到 PC 时机（通常为动画某帧） | 录屏+WS 抓包（点击→1:46 的时间差）对照 PC |
| **GAP-PICK-04** | 金币自动拾取 | PC 金币是否走过自动拾取？待 t97 `待证` | `dungeonEngine.ts:1782-1785`：`itemId===0` 且 `hypot(d.x-px, d.y-py) <= 44` 自动 `sendGetItem` | 半径 44px 自造；无表现；PC 可能也要走近/自动且有表现 | P1（待证） | 待 t97；补动画/提示 | 录屏对照；单测半径边界 |
| **GAP-PICK-05** | 掉落位置/散布 | `[脚本]` 0:38 不含坐标；服务端记录 `x=m.x+i*22,y=m.y`（t3 §8.14 / 旧 audit）；`[PVF]` 掉落由服务端权威（t8 §2.2） | `dungeonEngine.ts:1533-1561 onMonsterDiedPacket`：`spreadX = ((i%5)-2)*28 + ((i*7)%13)`、`spreadY = ((i%3)-1)*12`；`x=round(bx+spreadX)`、`y=round(by+spreadY)`；`z=6`、`vz=4.8+(i%3)*0.8`（px/tick 单位） | 掉落位置为本地自造散布；PC 可能按 `i*22` 或服务端/0:29 数据 | P1 | 按 t96/t97 对齐位置规则；`z/vz` 单位统一 | 录屏对照同一怪多掉落的位置；单测 |
| **GAP-PICK-06** | 掉落物表现 | PC 掉落物外观/闪光/弹跳待 t96/t97 `待证` | `renderGroundDrop` `:6031-6084`：金币帧 `25/26/27`（按数量分档）、物品 `fieldImage #30` 或 `[field image]`、名称胶囊；`d.z/vz` 弹跳用 `droppedItemGravityPxPerSecSq=1980`（provisional，px/s² × dtSec / tickHz 折算回 px/tick²，`:1777-1780`） | 掉落物静态显示；无掉落/落地动画、无光效；重力 provisional | P2 | 按 t96 资源；重力待 t4/t96 | 录屏对照 |
| **GAP-PICK-07** | 获得提示 | PC 获得物品/金币的提示样式/位置/文案待 t96/t97 `待证` | `onItemPickedUpPacket` `:1574-1599`：金币→`dmgTexts.push({text: '+N 金币', crit:true, lifeMs:950})`；物品→`获得 [name]`（`isHeal:true, lifeMs:1100`）；位置 `d.x, d.y-24/-28`；`dmgTexts` 上浮 0.48px/tick（`:1758-1759`） | 只在掉落点冒字，无 PC 的「获得物品」系统提示/面板；`crit:true` 被借用于金币颜色（crit 显示逻辑不同） | P1（与 UI 合并） | 按 t97 的 PC 拾取/获得提示形式实现；与 GAP-UI-03 一并做 | 录屏对照提示框/位置/时长 |
| **GAP-PICK-08** | 拾取入口/键位 | PC 拾取按键（X？点击？）待 t93/t97 `待证` | X 键（默认 `dungeonEngine.ts:1947`）：`pz===0 && !activeAction` 且 54px 内有掉落→拾取；否则普攻 | X 键兼顾拾取与普攻的优先级/范围 54px 自造；PC 是否这样 | P2（待证） | 待 t93/t97 | 录屏/单测 |
| **GAP-PICK-09** | 金币/掉落落点服务端 | 服务端 `1:46` 有 80px 最近兜底（t3 §8.14/旧 audit） | 客户端只发送 `objId,x,y`（`sendGetItem`）；无 client-side 距离校验（服务端兜底） | 边界；客户端 54/44px 自造但服务端决定 | C（边界） | 保持；待 PC 拾取距离实测 | — |
| **GAP-PICK-10** | 0:39 移除时机 | `[脚本]` 0:38 由服务端发死亡/掉落；0:39 捡起广播 t8 | `main.ts:1542-1543` `onItemPickedUp` → `dungeonEngine.onItemPickedUpPacket` 移除掉落物并浮字（`:1574-1599`）——回调**已注册**，无错误 | 移除与提示正常；缺动画 | C（非 GAP） | 保持；动画见 GAP-PICK-01 | — |

### 2.5 传送门 / 门 / 小地图（PORTAL）

| id | 领域 | PC 证据 / 值（等级） | 当前 TS 文件:行与现状 | 差异 | 严重度 | 修复建议 | 验收方法 |
|---|---|---|---|---|---|---|---|
| **GAP-PORTAL-01** | 城镇传送门（用户 #5） | 用户实机 03:43：地图传送门与 PC 不一致 `[实测-用户]`；`.map` 的 portal 相关数据字段/语义待 t96 `[PVF 待证]`；PC 外观/触发/落点待 t97 | 解析：`pvfCatalog.ts:1313-1329` 仅把 `[town movable area]`/`[guild agit entrance info]` 每行 6 个整数当 portal（x,y,w,h,targetVillage,targetArea），去重 `:1316-1318`；`MapPortal` 只有这 6 字段（`:106-113`）。触发：`main.ts:2320-2326`（仅 isMoving 时；`selfX∈[p.x,p.x+p.w] ∧ selfY∈[p.y-6,p.y+p.h+6]` → `triggerAreaPortal`）。渲染：`main.ts:4024-4056` 自绘 Additive 矩形脉冲条（`pulse=0.32+0.22*sin(elapsed*0.005)`）+ 170px 内 `→ label`。落点：`pvfCatalog.ts computePortalSpawn:1665-1713`（反向 portal 中心 ±38/±26 + `clampToWalkable`，无反向→gate 坐标/walkRect 中点/474,234）。特殊：`main.ts:1793-1818` `(-1,-1)` 地下城入口、`(-2,-2)` 公会→(8,4)、`8/4 →2/2` 返回硬编码；`:1794/1827` 冷却 45 tick | 全部为**代码推断**：`.map [town movable area]` 是否就是 PC 的传送门/传送区（还是可走区域）；portal 外观/动画/贴图无（只是自绘条）；触发区 y±6 自造；落点 ±38/±26 自造；特殊值 -1/-2 与 8/4 硬编码；目标标签硬编码中文（`getPortalTargetLabel main.ts:4222-4237`） | **P0**（用户 #5） | 以 t96 的 PVF portal 字段/语义为准：解析正确字段（含外观/方向/入口标记）→ 渲染 PC 的 portal 资产（ani/img）→ 触发区规则（站立/走入/按键，t97）→ 落点规则（t96/t97）→ 去掉硬编码特殊值；保留数据驱动字段 | 录屏对照 PC：城镇各传送门位置/外观/标签；走入/站上触发的时机；切图后落点坐标与朝向；单测：portal 数据解析样本、computePortalSpawn 期望坐标（按 PC 实测） |
| **GAP-PORTAL-02** | 城镇传送门触发条件 | PC 触发规则待 t96/t97 `待证` | `main.ts:2319-2327` 检测包裹在 `if (isMoving)` 内 → 只有移动时检测；y 容差 ±6、x 无扩展；`triggerAreaPortal`（`:1789`）出口 `portalCooldownTicks` 45 | 站立不动踩在 portal 上永不触发；容差自造 | P1（待证） | 待 t96/t97 定触发方式（可能按上键/走入） | 录屏/单测 |
| **GAP-PORTAL-03** | 城镇传送门外观/标签 | PC 传送门外观与名字提示待 t97 `待证` | `main.ts:4024-4056` 仅画 Additive 脉冲条（非 PC 图/动画）+ 近 170px `→ label`；`getPortalTargetLabel:4222-4237` 用硬编码字符串（'月光酒馆' 等） | 无 PC 传送门美术；标签是自造中文、非 PVF 文本；170px 显示阈自造 | P1（用户 #5 直接） | t96 的 PVF portal 素材 + 文本；t97 样式/位置 | 截图对照 |
| **GAP-PORTAL-04** | 副本换房失败回包（1:48） | `[脚本]` 1:48 MOVE_MAP：成功 `{1}`；失败 `{0,19}` 不相邻/不存在、`{0,22}` 禁用（`a12Client.ts:1048-1051` 注释）；t10 PROTO 系列 | `a12Client.ts:1048-1051` 解析 `ok/error` → `cb.onMoveMapResult?.(ok, error)`；`callbacks.ts:262` 声明；**全仓无注册**（main/protocol-ui 均无） | 副本换房失败静默；玩家不知为何门没开 | **P0**（用户 #6） | `main.ts` 注册 `onMoveMapResult`：失败→toast/提示（按 t96 文案）；成功可忽略 | 单测：onMoveMapResult(false,19/22) 产生提示；WS/E2E：强制失败可见提示 |
| **GAP-PORTAL-05** | 副本门（pathgate）触发 | PC 开门条件/过门触发/容差待 t96/t97 `待证` | `dungeonEngine.ts:5364-5375 checkOpenDoorPortal`：门位置来自 `getRoomPathGatePlacements`（`:5275-5362`：walkRects/pathgatePos/`dg.pathgateObjects` 9 个）；容差 `hitX ±46`（左右）/`±52`（上下），`hitY ±28`（上下）/`±46`（左右）；`:5370` 冷却 60；调用条件 `:2040-2045`（`roomDoorCooldownTicks<=0 && aliveMonsterCount()===0 && pz===0 && !activeAction`）；`sendMoveMap(g.nx, g.ny)` | 容差/条件/冷却自造；`aliveMonsterCount()==0` 才能过门（PC 是否一样待证）；房间门坐标计算未逐项对照 | P1（t96） | 待 t96/t97：门开闭条件（清房？）、触发容差、`[pathgate object]` 的 9 个 id 对应关系 | 录屏对照；单测容差边界 |
| **GAP-PORTAL-06** | 副本门渲染 | `.dgn [pathgate object]` 的 `[pathgate layer]`/`[basic motion]`？t96；gate 定义见 pvfCatalog `PvfPathGateDef` | `dungeonEngine.ts:5955-5972 renderSinglePathGate`：按 `gateDef.entries` 的 `animType` 0/1/2 与 `roomCleared` 决定是否 `drawAniAt`（`flipX=false`）；`:5671/5701` 两处层；`getRoomPathGatePlacements` 决定左右/上下 9 门 | 门动画条目/朝向/开关逻辑是否与 PC 一致未证（`flipX=false` 没有朝向参数） | P1（t96） | 待 t96：gate 层/动画/关闭条件 | 截图/录屏对照 |
| **GAP-PORTAL-07** | 小地图（副本） | PC 小地图显示规则/图标待 t96/t97 `待证` | `dungeonEngine.ts:6086 renderDungeonTopOverlays`；`:6118-6201` 自绘 minimap.img（#2 标题条、#36 「地图」、#1 框）+ `dg.minimapImg`/`minimapTilesImg`（默认 `map/minimap/act1.img`）按 `tileFrame` 绘制；`:6195-6201` 玩家/房间标记 | 自绘布局/图标；房间格编码/朝向/已访问显示未与 PC 对照 | P2（t96） | 待 t96/t97 | 截图对照 |
| **GAP-PORTAL-08** | 城镇地图（N 键） | PC 城镇地图（N/按钮）待 t97 `待证` | `main.ts:647-653` btn-townmap → `panels.toggleTownMap(currentVillage)`；`:2151-2160` `KeyN` 切换、`Escape` 关闭；`pvfPanels.toggleTownMap` 渲染（面板内部） | 是否能点击传送/地图样式等未对照 | P2 | 待 t97 | 截图 |
| **GAP-PORTAL-09** | 特殊传送目标硬编码 | PC 数据里 dungeon gate/guild 的表示待 t96 `待证` | `main.ts:1792-1810` `(-1,-1)`→`sendStartGame()` + `screen='dungeon_select'` + `openDungeonSelect`；`:1814-1825` `(-2,-2)`→公会 (8,4)；`:1818-1825` 公会 8/4 的 (2,2) → 返回进入前城镇（`prevTownBeforeGuild`）；`:1811-1825` 无数据驱动的目标名 | 特殊值/公会常量 8/4/2/2 是硬编码（web 逻辑），非数据/PC 证据 | P1（t96） | 按 t96 PVF/数据（或保持但记录）；用数据字段表达 | 单测/巡检 |
| **GAP-PORTAL-10** | 城镇切图落点 | PC 切图后角色站位/朝向待 t96/t97 `待证` | `pvfCatalog.ts:1665-1713 computePortalSpawn`：找反向 portal；横向门口→`pcy±26`/`receip.y+h+26` 取 `clampToWalkable` 近者且不 `hitsPortal`；左右门口→`recip.x+recip.w+38` 或 `-38`，`dir=5/3`；无反向→`gateSpawnX/gateSpawnY`/`walkRects[0]` 中点/`(474,234)`；`main.ts:1833` 用于切图；`:1858-1861` `sendChangeArea(town.village, areaId, spawn.x, spawn.y, 5)` | ±38/±26/474,234 为自造；`dir` 3/5 是否 PC 朝向枚举 | P1（t96/t97） | 用 PC 实测切图落点/方向；数据驱动 | 录屏绕城镇各门走一圈，对比落点坐标（±5px）与朝向 |
| **GAP-PORTAL-11** | 城镇传送冷却 | PC 冷却/连跳行为待证 | `main.ts:1760/1794/1827/2320` `portalCooldownTicks` 35/45；`triggerAreaPortal` 出口检查；伤害/移速等无 | 自造 35/45 tick | P2（待证） | 待 t97 | 录屏 |

### 2.6 提示 / 文本 / UI（UI）

| id | 领域 | PC 证据 / 值（等级） | 当前 TS 文件:行与现状 | 差异 | 严重度 | 修复建议 | 验收方法 |
|---|---|---|---|---|---|---|---|
| **GAP-UI-01** | 提示体系（用户 #6） | 用户实机 03:43：各种提示缺失 `[实测-用户]`；PC 的提示类别/文本/样式/位置/触发来源（PVF `.str/.etc`、服务端通知）待 t96/t97 `待证` | `main.ts:751-755 showToast` 只设 `statusToast` 单条（timer tick）；`:3649-3656` 在 `(320,58)` 画一行 12px 金色文字 + 深底；`:756-759 pushSystemMsg` 只追加 `chatLogs`（无队列/类别/声音）；全码 pushSystemMsg 仅少数调用（`:585-587` 等）；无「获得物品/条件不足/冷却/错误/系统消息」统一体系 | 提示仅单行 toast + 少量 sys 聊天；无 PC 样式/图标/类别/队列/音效；大量失败路径无提示（见 UI-02） | **P0**（用户 #6） | 以 t96 的文本资源与 t97 的实测为输入，建立 PC 提示清单（文本/颜色/位置/图标/音效/时长/触发时机）→ 统一 `notify(kind, params)` 调度；优先拾取/获得、背包满、条件不足、技能冷却/MP、错误码、系统消息、NPC/任务提示 | 录屏逐类对照 PC（位置/颜色/时长/文案）；E2E：每类提示有对应触发与断言；0 console error |
| **GAP-UI-02** | 失败/错误回包缺提示（具体根因） | `[脚本]` 1:46 失败 `{0,3}`；1:48 失败 `{0,19/22}`；`callbacks.ts` 已声明 `onGetItemResult:261`、`onMoveMapResult:262`、`onDropItemResult:234`、`onDropItem:233` | `a12Client.ts:1044-1051` 已解析 1:46/1:48 并调用 `cb.onGetItemResult` / `cb.onMoveMapResult`；`protocol/callbacks.ts:261-262` 声明；**`main.ts` 全部未注册**（全仓 grep：`onGetItemResult` 仅 a12Client+callbacks；`onMoveMapResult` 同）；`onDropItemResult` 亦无 main 注册（`dispatch.ts:759/763` 调用） | 背包满拾取、换房失败、丢物失败等**无任何提示**（静默） | **P0**（用户 #6；读码已证实） | `main.ts` 注册 `onGetItemResult`/`onMoveMapResult`（及 `onDropItemResult`/`onDropItem`）：失败→按 PC 文案 toast/系统提示；成功按需；覆盖错误码表 | 单测：1:46(false,3)、1:48(false,19/22) → 触发提示；E2E：背包满拾取→有提示；强制 1:48 失败→有提示 |
| **GAP-UI-03** | 拾取/获得提示 | PC 获得物品/金币提示样式/文案待 t96/t97 `待证` | `dungeonEngine.ts:1574-1599 onItemPickedUpPacket`：只 `dmgTexts.push`（`+N 金币` crit:true / `获得 [name]` isHeal:true）；`:4295+`（dmgTexts 渲染——放于场景、上浮 0.48px/tick `:1758`）；`main.ts:816+ bindProtocolCallbacks` 中 0:39 回调 `:1542-1543` → 该函数 | 只有掉落点飘字，不是 PC 的「获得物品」提示；金币文字被塞进 crit 通道 | P1 | 按 t97 的 PC 形式实现（提示框/系统栏/图标）；与 PICK-01 同批 | 录屏对照/单测 |
| **GAP-UI-04** | 错误码提示 | PC 错误码文案（PVF `.str` / 服务端）待 t96 `待证` | `protocol-ui/module.ts:22 errorText(code)` 仅覆盖部分；`protocol-ui/state.ts:182` `[context] 失败：errorText(error)（错误码 n）`；`main.ts` 内各回调多用自写中文 `showToast('失败 (错误码 X)')`（如 `:857,1206,1274,1314,1345…`） | 自造中文/未本地化；协议错误码只在 protocol-ui 面板内以 `errorText` 显示，副本/城镇的 1:46/1:48 未接 | P1 | 建错误码→文本表（PVF `.str`/服务端）；统一错误提示 | 单测各错误码；E2E 抽查 |
| **GAP-UI-05** | NPC 对话/任务提示 | PC NPC 对话/任务提示（接取/完成/指引、头顶标记）待 t96/t97 `待证` | `main.ts:429 dialogNpc`、`:2173-2175` Enter 关闭；`:1516/1762/1804` 清空；NPC 对话气泡/文案（`renderSingleNpc`、dialog 渲染）；任务：`onQuestAccepted/Finished/Abandoned` 用 `showToast`（`:1254,1262,1274,1310`）；`onChat` 之类？ | NPC 对话与任务提示未系统对照 PC；无任务头顶标记/指引提示/对话选项提示 | P1 | t96/t97；实现 PC 的 NPC 对话/任务提示 | 录屏对照；单测 |
| **GAP-UI-06** | 系统消息/聊天 | PC 系统消息来源（服务端 0:x / PVF）待 t8/t96 `待证` | `main.ts:585-587` 只有 3 处硬编码 `pushSystemMsg`（'经验值加成' 等）；`onChat` 等聊天回调（需查注册）——`callbacks.ts` 有 onChat；`chatLogs` 上限 150（`:758`） | 系统提示极少；服务端系统消息/公告若未处理则缺失 | P1（t96） | 接 `onChat`/系统消息类型；按 PC 分类/颜色/频道显示 | 录屏 + WS 抓包 |
| **GAP-UI-07** | toast 样式/时长 | PC 提示样式/时长待 t97 `待证` | `main.ts:3649-3656` 固定 `(320,58)`、12px、`r 1/g 0.92/b 0.62`、单行无淡入淡出、无图标；`showToast(msg, durationTicks=180)` | 自造样式；只支持一条（后覆盖前）；无 PC 图标/框/声音 | P2 | 按 t97 重做提示组件 | 截图对照 |
| **GAP-UI-08** | 条件不足类提示 | PC 条件不足提示（MP/冷却/负重/等级等）待 t96/t97 `待证` | 已有：`dungeonEngine` `MP 不足，无法施放技能`（`castPlayerSkill` 内）；技能冷却 `onToast('技能冷却中（x.xs）')`；`main.ts:1128` 消耗品冷却；`:1206` 学技能失败；`:1314` 购买失败；`:4585` 背包已满；等等（自写中文） | 覆盖不全（背包满拾取/换房失败/丢物失败/负重等缺失）；文案自造 | P1（与 UI-02 同批 + t96） | 按 PC 提示清单补全；文案统一 | 单测/E2E |
| **GAP-UI-09** | 副本内 HUD 提示 | PC 的 HUD 提示（连击/评分/Boss 血条/小地图标签）待 t97 `待证` | `dungeonEngine.ts` `renderDungeonTopOverlays`（`:6086`）自绘：目标怪 HP 条（`:6095-6116`）、minimap、连击/评分等；文案 `[领主]`/`[精英]` 为自写中文（`:6105`） | 自绘 UI 与 PC 样式/位置/文案未逐项对照 | P2（t97） | 按 t97 对照 | 截图 |
| **GAP-UI-10** | 文本本地化 | PC 文本来自 PVF `.str`（t96） | 大量硬编码中文：`getPortalTargetLabel`（`main.ts:4222-4237`）、`DIFF_LABELS`、`[领主]/[精英]`、`gets` 等；错误提示自写 | 未从 PVF `.str` 取文本；A12 与其它 PVF 文本差异 | P2 | 由 t96 给出文本表/方案；逐步换用 PVF 文本 | 抽查文本来源 |

### 2.7 其它已核实 / 遗留 / 矩阵过时点（OTHER）

| id | 领域 | PC 证据 / 值（等级） | 当前 TS 文件:行与现状 | 差异 | 严重度 | 修复建议 | 验收方法 |
|---|---|---|---|---|---|---|---|
| **GAP-OTHER-01** | 伤害合成（t75 遗留） | `[PVF]` `.atk [damage]/[damage bonus]/[absolute damage]` 入口高、公式低（t2 §5.3） | `dungeonEngine.ts:4722-4726` `computeDamage({profile, attackPower: baseDamage, backAttack})` —— 未传 `atk`；`combat.ts:273-280` 走回退 100/0/0；`combat.ts:367` `resolveCoefRange('combat.variance.damageRoll', undefined, …)` 仍传 undefined | `.atk damage`（443 真实值）/`absoluteDamage`（167）不进伤害；damageRoll profile 不生效 | P1 | 见 t75 SA2-10/SA2-12 | 单测 |
| **GAP-OTHER-02** | 学技能旁路（t75 遗留） | `[脚本]` 服务端 `skills.js` 是学技能权威；0:19/1:31 | `dungeonEngine.ts:1679-1691 getLearnedSkillLevel`：`:1690` `skillId===41 && selfLevel>=25 → 1`、`:1691` `skillId===34 && selfLevel>=18 → 1`（job 2/5、growType 2） | 客户端硬编码赠送技能；与服务器技能表可能不符 | P2 | 删旁路，按 0:19/1:31 | 单测未学拒绝 |
| **GAP-OTHER-03** | verified 系数/助手闲置（t75 SA2-19） | t1 §1.1（0.9–1.1/0.8–1.2 verified）、t2 §5.2 | 全仓 grep：`rollHitVariance(`/`applyAttributeReadScale(`/`statusPermilleToRate(`/`applySkillFlatScale(` 在 `dungeonEngine.ts`/`main.ts` **0 调用**；`lineA.floatRandom` 未消费 | 已实证浮动/属性缩放/状态率/压平缩放未生效 | P2 | 接线 | 单测 |
| **GAP-OTHER-04** | 攻击中不转向（t88 自认） | PC 朝向切换规则未定位 `待证` | `monsterAi.ts:644/650` attack 分支 `facingLeft: s.facingLeft`；`facingLeft` 只在 `:657` stay/move 重算 | 玩家绕后攻击中怪不转身 | P1（与 MON-01 同源，t94） | 待 t94/t97 | 录屏 |
| **GAP-OTHER-05** | 旧矩阵（t10）已过时/被否定的点 | — | ① t10 MOVE-07「双击→奔跑常规」→ **被用户实测否定**（城镇不加速）；② t10 PROTO-07「1:46 无 id===46 分支」→ **现已解析**（`a12Client.ts:1044-1047`）但未注册回调（见 GAP-PICK-02）；③ t10 MOVE-08「城镇 speed 140/240 硬编码」→ 现 `:2315` 用 `hypot(vx,vy)`；④ t10 未覆盖表现层（拾取动画/提示/朝向/传送门渲染）| 引用 t10 时须以本文件为准 | C（文档维护） | 更新 `docs/compare/web-vs-pc.md` 或在文档头部注明以 t92 为准 | 文档审阅 |
| **GAP-OTHER-06** | 协议 S2C 缺口（与提示相关） | t8 §4：服务端会发 94 个下行、Web 处理 28、缺 66（t8 口径） | `a12Client.ts` 60+ 回调；`protocol-ui/state.ts` 138 个 wrap；本轮未重测 66 缺口；与提示最相关：1:46/1:48/0:40（丢物）未注册；其它 66 项见 t8 §4 | 提示类缺口至少 1:46/1:48/0:40 | P1 | 交 t8/t21/t22 线；本清单已列 1:46/1:48/0:40 | — |
| **GAP-OTHER-07** | 快照一致性 | — | tracked dist `index-CceF_ZJN.js` 736,625 B `20E40A6F2ADBB146` @22:22:36 = t88 独立重建字节一致（t88 §2/§5）；t88 只加了注释（294,674 B）→ 行为=当前源码 | 无漂移（用户实机/当前 dist 与源码行为一致） | C | 保持；captain 重建后记录新 hash | 构建对比 |
| **GAP-OTHER-08** | 已知遗留（不属本轮六项） | t75 清单 SA2-04（冷却 clamp 已由 t79 修）、SA2-08/09（HP/伤害公式）、SA2-11（矩形/字面量）、SA2-13（weapon 倍率）、SA2-16（learned 旁路）、SA2-20（连段/地图列等） | 见 `docs/audit/self-audit-2.md` 与 `docs/audit/self-audit-2.json`（2027-01-01 20:27）；本轮只复核了与用户 6 项相关项（§2.1–2.6） | 其余未逐一重测 | P1/P2 | 按 self-audit-2 的 AR-01..AR-20 计划 | — |

---

## 3. 与 t88（t82）朝向结论的冲突点（必读；不得沿用 t82 结论）

**t88 结论（2027-01-02 03:27，`docs/verify/line-a/t88-monster-facing.md`）**：素材默认朝左 → 旧 `drawAniAt(..., !m.facingLeft, ...)` 正确；t88 曾把翻转改成 `monsterFlipX(facingLeft)`，随后回退；t90 复审 pass（只验证回退干净、测试 6/6、dist 字节一致）。依据：t82 旧 dist 两张静态帧（`analysis/e2e-final6/raw/t82-atk1-montage.png`、`t82-atk2/...jpg`）+ Goblin `Attack1.ani` 帧无 `flipH` + 单测。

**冲突**：用户 2027-01-02 03:43 实机（当前 dist 与 t88 审查的 dist 同一份 `index-CceF_ZJN.js` 22:22:36）仍反馈「①怪物朝向不对」。t88 §6 自认未做「新 dist 的 browser-qa 朝向复测」、未做「自由视角素材像素级朝向自动判定」。因此 **t88 的「无需改动」只覆盖 goblin 一张图/一个动作，不能当作所有怪、所有状态、所有时机都正确**。

**冲突/未决清单（均在 P0 GAP-MON-01 / GAP-MON-04 下）**：
1. **攻击中不转向**：`monsterAi.ts:644/650` attack 分支沿用进入时的 `s.facingLeft`；玩家绕到背后怪不转身（t88 §3.3 自认 PC 规则未定位）。用户可能正是看到「怪背对我/朝反了」。
2. **怪种单一**：t88 只用 goblin 对照；`.mob` 有 1,135 个怪种，`Attack1.ani` 之外还有 attack2/stay/move/damage/down/overturn；t94 未回填前不能推断所有素材默认朝左。
3. **帧 `flipH` 叠加**：`pvfCatalog.ts:2165`（`drawAniAt`）与 `:2238`（另一绘制路径）都是 `effFlipX = flipX !== f.flipH`；t88 只确认 Goblin Attack1.ani 的帧无 flipH。若某些 `.ani` 帧 flipH=true，调用方 `!m.facingLeft` 会与其异或——视觉结果相反。
4. **状态相关朝向**：`renderMonster:6002-6003` 对 `dead→down`、`hit→damage`、其余用 state 名；hit/down/dead 状态下素材朝向是否与 stay 相同、是否应沿用 facingLeft 未证。
5. **出生/同 X 轴朝向**：`dungeonEngine.ts:1428` 出生 `facingLeft: mx >= this.px`；`monsterAi.ts:657` `dxToTarget < 0` → 玩家与怪同一 X（垂直方向）时 facingLeft=false（朝右）；PC 在 dx=0 时朝向规则待证。
6. **受击/倒地分支不重算**：`monsterAi.ts:614/616` hit 分支 `facingLeft: s.facingLeft`（不重算），怪物受击时不会面向攻击者。
7. **逻辑 vs 视觉耦合**：`isBackHit`（`dungeonEngine.ts` 背击判定，`(dir>0 && !mob.facingLeft) || (dir<0 && mob.facingLeft)`，t57 已核）依赖 `m.facingLeft`；若视觉翻转修成与逻辑相反，会连带影响背击/技能命中盒方向。修朝向时必须同时回归命中盒 `mobAttackBoxAt(facingLeft)`。
8. **移动动画**：`aniKey` 对 `state==='move'` 用 `anis.move`（`pvfCatalog.ts:3095` 映射 stay/move/attack/damage/damage2/down/overturn）；若 `.mob` 无 move 动画回退 stay —— 看起来可能像「不动/朝向错」。

**处理建议**：保留 P0 开放；不得以 t82/t88/t90 结论关闭。由 **t94**（IDA：素材朝向/翻转、转向时机、多样本、多状态）与 **t97**（PC 录屏逐帧：玩家左右/绕后、攻击/受击/死亡）给出最终规则；修复后回归 `tests/battle/t88-monster-facing.test.ts` 与新增多怪种表。

---

## 4. 已证实 vs 待证（汇总）

**已证实（读码/数据/已有实证，可直接开工的）**
- ① `input.ts:199-222` 双击/Shift→`INPUT.DASH`；`main.ts:2274/2291` 城镇用 dash 表 286 px/s；`main.ts:4119` 动画 ×1.55。（根因链完整）
- ② 玩家攻速 ÷scale（`battleTiming.ts:51-64,69-77,129-163`，`dungeonEngine.ts:3372-3441`）；怪物 t80 legacy 不除 scale（`monsterAi.ts:517-537,615-616`）；attackSpeed 只诊断；无 attackMotion 674/1135 用 stay 动画（`pvfCatalog.ts:3095`）。
- ③ 拾取无动作/动画/音效（`main.ts:3411-3418`、`dungeonEngine.ts:1782-1785,1946-1951,6031-6084,1574-1599`）。
- ④ 1:46/1:48 回包已解析但**未注册**（`a12Client.ts:1044-1051`、`callbacks.ts:261-262`、全仓无 main 注册）；背包满/换房失败静默。
- ⑤ 城镇 portal 解析=`[town movable area]` 6 数（`pvfCatalog.ts:1313-1329`）；触发/渲染/落点/硬编码特殊值为自造（`main.ts:2320-2326,4024-4056,1793-1818`；`pvfCatalog.ts:1665-1713`）。
- ⑥ 技能冷却 clamp 已由 t79 默认关闭（`combat.ts:32-33,521-523,590-617`）；moveSpeed=0 已由 t79 保留（`mobDefaults.ts:39-52`）；t88 回退干净、dist 与 src 行为一致。
- ⑦ `showToast`/`pushSystemMsg` 的现状（`main.ts:751-759,3649-3656`）。

**待证（必须 t93–t97 回填，不得写成已修/PC 事实）**
- 城镇/副本 DASH 的 PC 规则（双击是否加速、Shift 是否奔跑、窗口、1:37 dir/speed/频率）— t93 + t97。
- 玩家攻速/施放公式、连段窗口/倍率/取消、技能读条/动作时钟、怪物 `[attack speed]/[attack delay]/[cool time]/.ani` 时序与频次 — t95 + t97。
- 怪物素材默认朝向（多怪种）、转向时机（attack 中/受击/绕后）、flipH/ani 状态朝向 — t94 + t97。
- 拾取动作/动画资源、拾取动作与 1:46 时机、金币自动拾取、获得提示样式 — t96 + t97。
- 城镇传送门真实字段/语义/外观/触发/落点、副本门条件/容差/渲染、小地图 — t96 + t97。
- 提示类别/文本/PVF `.str` 资源/样式 — t96 + t97。
- SA2-04/08/09/11/13/16/19/20 等 t75 遗留（HP/伤害公式、.atk 接线、hitRecovery/pushAside、学习技能旁路、verified 助手）— t95/t3。

---

## 5. 修复批次建议（供 captain 建单；每项验收见各 GAP 行）

| 批次 | 任务 | 覆盖 GAP | 依赖 | 可先开工的纯代码项 |
|---|---|---|---|---|
| F1 | 城镇移动/输入修正（城镇禁双击 DASH → walk；按 t93 定 Shift；1:37 速度/方向；动画同步） | GAP-TOWN-01/03/04/05/07、GAP-TOWN-02（t93 后） | t93/t97 | GAP-TOWN-01 可先做「城镇不消费双击/Shift DASH」（待 t93 复核） |
| F2 | 怪物朝向/转向修复（禁用 t88 结论；多怪种多状态） | GAP-MON-01/04、MON-10 | t94/t97 | 无（证据未回填，仅可先写回归测试框架） |
| F3 | 玩家/怪物攻速与频次 | GAP-PLY-01/02/03/04、GAP-MON-02/08 | t95/t97 | 无（公式未定） |
| F4 | 拾取动画/时机/提示 | GAP-PICK-01/03/04/05/06/07、GAP-UI-03、GAP-UI-02（1:46） | t96/t97 | **先修 GAP-UI-02（注册 onGetItemResult/onMoveMapResult/onDropItemResult 并提示）**——不依赖证据 |
| F5 | 城镇传送门/副本门/小地图 | GAP-PORTAL-01..11 | t96/t97 | 无（数据结构待证；可先写数据诊断） |
| F6 | 提示体系/文本 | GAP-UI-01/02/04/05/06/07/08/09/10 | t96/t97 | **先修 UI-02（1:46/1:48 失败回调）** |
| F7（后续） | t75 遗留 | GAP-OTHER-01/02/03、PLY-06、MON-06/07 | t95/t74 | 可先接 `.atk`→computeDamage、删 learned-skill 旁路、接 verified helper |

**先做（不依赖任何证据、读码即可确认的 P0 子项）**：GAP-UI-02（1:46/1:48/0:40 回调注册 + toast）、GAP-TOWN-01 的「城镇不消费双击 DASH」（若 t93 确认）、GAP-PICK-02 的失败提示。其余 P0 必须等 t93–t97。

---

## 6. 每条 GAP 的验收方法（通用）

1. **单测/行为测试（node:test）**：输入→期望（如城镇双击 1s 位移=walk 表；`onGetItemResult(false,3)` 触发提示；`onMoveMapResult(false,19)` 触发提示；`computePortalSpawn` 期望坐标；`drawAniAt` 捕获 flipX/flipH 叠加）。
2. **浏览器实测（Chrome `/webplay/`，新 dist）**：录屏逐帧/测速（城镇双击/Shift、副本奔跑；怪物朝向左右/绕后；玩家 3 连段与怪物连续攻击间隔；拾取动画；城镇各传送门；各类提示显示）。
3. **WS 抓包**：1:37 速度/方向/间隔；1:46 时机/失败；1:48 失败；0:39；0:22。
4. **门禁**：`scan-unverified-semantics.mjs` 默认/--strict、`scan-behavior-drift.mjs` 新行为模型（由 t76 扩）；`npx tsc --noEmit`；`tests/battle/*`、`tests/data-pvf/*`、`tests/acceptance/*`；临时构建与 tracked dist 一致（重建后）。
5. **独立复审**：reviewer 按「PC 证据→TS 改点→测试→实测」逐项核对；本清单每条状态要与证据一致，未回填的保持「待证」。

---

## 7. 统计与限制

- **清单表项共 75 条**（TOWN 12、PLY 12、MON 12、PICK 10、PORTAL 11、UI 10、OTHER 8）：其中 **GAP 68 条**（P0 10、P1 34、P2 24）、**C 已核实非 gap 6 条**（`GAP-TOWN-09`、`GAP-PLY-12`、`GAP-PICK-09`、`GAP-PICK-10`、`GAP-OTHER-05`、`GAP-OTHER-07`）、**边界 1 条**（`GAP-PLY-11`）。
- **P0 共 10 条**：`GAP-TOWN-01`、`GAP-PLY-01`、`GAP-MON-01`、`GAP-MON-02`、`GAP-PICK-01`、`GAP-PICK-02`、`GAP-PORTAL-01`、`GAP-PORTAL-04`、`GAP-UI-01`、`GAP-UI-02`（用户 6 项映射见 §1 末行；#1 的 MON-04 标 P1 同根因）。其余 P1/P2/C 见 JSON。
- **证据来源**：`web-client/src` 当前字节（§0 哈希）；`analysis/pvf/params/{mob,skl,atk}.json`（t75 统计）；`docs/verify/line-a/t88-monster-facing.md`、`docs/review/battle-feel/round-9.md`、`docs/verify/line-a/t80-engine-audit.md`（t80 攻速回退）、`docs/verify/line-b/t79-data-fixes.md`（t79 冷却 clamp/moveSpeed 0）、`docs/audit/self-audit-2.md`（t75 遗留）、`docs/compare/web-vs-pc.md`（t10 线索）、`docs/design/full-parity-plan-2027-01-02.md`（captain 计划）。
- **t93–t97 证据在本次快照时未落盘**（`docs/reverse/town-movement-input.md`、`monster-facing-motion.md`、`attack-speed-frequency.md`、`pickup-portal-hint-assets.md`、`docs/verify/pc-observed-behavior-2027-01-02.md` 均 MISSING；`analysis/capture-pc-obs` 03:51 刚开始）；本文件所有「PC 行为」结论中除已有 t1/t2/t3/t8/t10 的 [IDA]/[PVF]/[脚本] 外均标待证；t10 的 MOVE-07 与 PROTO-07 已被现码/用户实测否定（见 OTHER-05）。
- **限制**：未运行动态测试/浏览器；未改产品源码/测试/dist/资源；`docs/compare/web-vs-pc.md` 未改（仅在本文件指出过时点）；未逐项重测 t8 的 66 个 S2C 缺口与 t75 的 SA2 全量（引用其报告）；提示文本/样式需 t96/t97 的 PVF 资源与 PC 实测。
- **产物**：`docs/audit/full-parity-gap-2027-01-02.md`（本文件）、`docs/audit/full-parity-gap-2027-01-02.json`（75 条机器可读）。
