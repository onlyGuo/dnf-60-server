# 全量对齐开发计划（2027-01-02 实机反馈响应）

- 触发：用户 2027-01-02 03:43 实机反馈 6 项——①怪物朝向不对；②玩家和怪物攻击速度/频次不对；③拾取东西没动画；④城镇移动不对（城镇双击方向键 PC 不加速，但 web 会加速）；⑤地图传送门与 PC 客户端不一致；⑥各种提示缺失。
- 用户要求：**全面反编译、完整对比前端 TS，制定详细对齐计划并按计划开发**。
- 范围：A12（ch12）；不改 `src/main/java`、`game-files/ch12`；不自动 commit/push。
- 状态：**执行中**（阶段 0 已启动：t92–t97 六项并行证据任务）。

---

## 0. 为什么还有这么多遗留（先认账）

1. 早期 `docs/compare/web-vs-pc.md`（t10）与 `docs/design/web-parity-plan.md`（t11）聚焦 P0 核心物理/战斗/协议/数据，**表现层与交互层没有系统对照**：城镇移动与输入（双击/Shift 奔跑）、怪物朝向与转向、玩家/怪物攻速与攻击频次、拾取动作与动画、城镇传送门/门、提示/文本/UI 缺失，覆盖几乎为零（该文档中“攻速”“传送”关键词 0 次，“拾取”3 次、“提示”9 次）。
2. 后续 t48–t91 是**点状修复**：修复单点、登记 provisional/告警、再加门禁，但没有把“PC 完整可见行为”逐项对照 TS 一遍。告警/登记不等于修复。
3. 部分结论只基于**单点实测或低样本抓帧**（如 t82 仅两张抓帧 → t88 判定“素材默认朝左、旧 `!m.facingLeft` 正确”），而用户实机仍看到朝向不对；单张静态帧不能当行为结论。
4. 部分默认值是**回退到旧 Web 行为**（如怪物攻速/冷却 legacy 220/520/1500 被标“非 PC 事实”），用户实机自然仍觉得不对。

修正原则（本轮强制）：
- **PC 证据优先**：`[IDA]` 反编译地址/伪代码、`[PVF]` 真实数据、`[实测]` 原版 PC 客户端录屏/抓帧；单点截图不能作为唯一结论；provisional 不得写成 PC 事实。
- **全量对照**：每项都要有“PC 行为 → 当前 TS → 差异 → 修复 → 验收”的对照表，不允许跳项。
- **修复才算数**：登记告警/加测试门禁只是防复发，不是修复。
- **数据/配置驱动**：数值与规则进 profile/PVF 数据，源码不写死。
- **每项改动验证**：tsc → 相关单测 → 门禁 → 临时构建与 tracked dist 一致性 → 浏览器实测 → 独立复审 → 矩阵刷新。

---

## 1. 六项 P0 反馈：当前线索与证据任务

| # | 用户反馈 | 当前已知线索（读码，不是结论） | 证据任务（进行中） | 修复方向（待证据确认） |
|---|---|---|---|---|
| 1 | 怪物朝向不对 | `renderMonster` 翻转 `!m.facingLeft`（`dungeonEngine.ts:6010`）；attack 状态沿用进入时 facingLeft（t88 称“攻击中不转向、未实证”）；ani 有 `flipH`；t88 结论与用户实机冲突 | **t94**（reverse-ai，IDA + 多怪种多动画帧）＋ **t97**（runtime-capture，PC 录屏逐帧） | 按 PC 朝向更新时机/素材默认朝向/动画翻转修正；多怪种、多状态（待机/移动/攻击/受击/死亡/绕后）回归 |
| 2 | 玩家和怪物攻击速度/频次不对 | 玩家动作时长按 `selfAttackSpeed` 缩放；怪物为 t80/t83 回退的 legacy（goblin 400 → 220/520/1500×jitter），t80 自标“旧 Web 包络、非 PC 事实” | **t95**（reverse-combat，IDA 反编译攻速/冷却/连段公式）＋ **t97**（PC 实测连续攻击间隔） | 按 PC 公式修正玩家攻速缩放、连段/冷却、怪物 attack speed/delay/cooltime/.ani 时序；用真实数据与行为测试锁定 |
| 3 | 拾取东西没动画 | `main.ts:3411` 点击掉落即 `sendGetItem`，无拾取动作；`renderGroundDrop` 仅静态显示；无飞入/获得提示动画 | **t96**（pvf-analyst：拾取动作/通用动画资源与流程）＋ **t97**（PC 实测拾取表现） | 实现 PC 拾取动作/动画与提示，按 PC 时机发 `1:46`；金币/物品表现分别处理 |
| 4 | 城镇移动不对；城镇双击方向键 PC 不加速但 web 会 | `input.ts:199-221` 双击方向键（16 帧窗）或 Shift → `INPUT.DASH`；`main.ts:2274` stepTown 把 DASH 当 dash，L2291 用 dash 表（286/238/136/114 px/s）；城镇与副本共用同一输入 | **t93**（reverse-ida：反编译 PC 城镇/副本 DASH 触发与速度体系）＋ **t97**（PC 实测双击/Shift 走速） | 确认后：城镇禁用双击/按需禁用 Shift 的 DASH 加速（或按 PC 城镇规则修正速度与同步 1:37），保留副本内正确奔跑 |
| 5 | 地图传送门和 PC 不一致 | `pvfCatalog.ts:1175-1330` 解析 `.map [portal]`（x/y/w/h→targetVillage/targetArea）；`main.ts:2320-2326` 触发区 `y±6`；渲染与 `computePortalSpawn` 落点；副本门走 `[pathgate object]` | **t96**（PVF `[portal]` 字段/外观/触发/落点规则）＋ **t97**（PC 城镇传送门位置/外观/标签/提示实测） | 按 PC 数据/算法修正解析、渲染位置与尺寸、触发区、切图落点、门的可见性与提示 |
| 6 | 各种提示缺失 | `main.ts` 只有 `showToast`/`pushSystemMsg` 少量文案；拾取/获得物品/条件不足/冷却/失败/系统消息等未系统覆盖 | **t96**（PVF `.str`/`.etc` 提示文本与客户端提示类别；服务端会下发的提示事件）＋ **t92**（GAP 清单）＋ **t97**（PC 实际提示样式/内容） | 建立 PC 提示清单 → 逐项实现提示（文本/颜色/位置/触发时机），优先拾取、获得物品、条件不足、错误反馈 |

---

## 2. 全量对照范围（TS 前端 vs PC A12）

由 **t92** 产出 `docs/audit/full-parity-gap-2027-01-02.md`（逐条 GAP 清单，含证据等级、文件:行、严重度、修法、验收）。对照维度：

| 领域 | PC 证据来源 | 当前 TS 文件 | 本轮检查点 |
|---|---|---|---|
| 输入 / 城镇移动 | DNF.exe 反编译、PVF、PC 实测（t93/t97） | `input.ts`、`main.ts stepTown` | 双击/Shift/奔跑键、城镇 vs 副本、速度/斜向、边界碰撞、1:37 speed、鼠标移动、传送门交互 |
| 玩家战斗 | `combat-skill-damage.md`、`.chr/.atk/.skl/.ani`、PC 实测 | `dungeonEngine.ts`、`data-pvf/battleTiming.ts` 等 | 攻速/频次、连段窗口、动作/帧时序、冷却、命中、伤害、暴击、技能 |
| 怪物 | `monster-dungeon-ai.md`、`.mob/.ai/.atk/.ani`、PC 实测 | `monsterAi.ts`、`dungeonEngine.ts stepMonsters/renderMonster` | 朝向/转向、攻击动作/频次/前摇后摇/冷却、AI 状态机、受击/死亡、各怪种差异 |
| 掉落 / 拾取 | 脚本（1:46/0:38）、PVF 资源、PC 实测 | `dungeonEngine.ts` 掉落/渲染、`main.ts` 拾取点击 | 拾取动画、拾取时机、金币自动拾取、获得提示、掉落表现 |
| 地图 / 传送门 / 门 | `.map [portal]/[greed]`、`.dgn [pathgate object]`、PC 实测 | `pvfCatalog.ts loadTownMap`、`main.ts` 城镇渲染/触发、`dungeonEngine.ts` 房间门 | 位置/尺寸/外观/触发区/落点/开闭条件/小地图/标签提示 |
| 提示 / UI / 文本 | PVF `.str/.etc`、服务端通知、PC 实测 | `main.ts`、`pvfPanels.ts`、`pvfTooltip.ts` | 系统消息、toast、获得/条件/冷却/失败提示、NPC 对话、任务提示、样式/位置 |
| 协议 / 结算 / 其它遗留 | t8、`docs/audit/self-audit-2.md`、现有矩阵 | `a12Client.ts`、`protocol*`、`data-pvf/*` | SA2-08..20、CE partial（CE-03/04/05/07/15/16/17）、P2 项、UI 协议流程等分诊进入本轮 |

---

## 3. 阶段与任务

### 阶段 0：证据收集与全量对照（进行中）
- **t92** web-auditor：当前字节全量 GAP 审计 → `docs/audit/full-parity-gap-2027-01-02.md`
- **t93** reverse-ida：城镇移动/输入（双击/Shift/DASH 城镇 vs 副本）反编译 → `docs/reverse/town-movement-input.md`
- **t94** reverse-ai：怪物朝向/转向/动作根因（多怪种多状态） → `docs/reverse/monster-facing-motion.md`
- **t95** reverse-combat：玩家与怪物攻速/攻击频次公式 → `docs/reverse/attack-speed-frequency.md`
- **t96** pvf-analyst：拾取动画、传送门、提示资源 → `docs/reverse/pickup-portal-hint-assets.md`
- **t97** runtime-capture：原版 PC 客户端实测（城镇双击/Shift、怪物朝向、攻击间隔、拾取、传送门、提示） → `docs/verify/pc-observed-behavior-2027-01-02.md` + `analysis/capture-pc-obs/**`

### 阶段 1：六项 P0 修复（待 t92–t97 结论回填）
每项一个修复任务，写明：PC 证据（地址/数据/实测）→ TS 改点 → 测试 → 验收。
预计任务：F1 城镇移动/双击加速；F2 怪物朝向/转向；F3 玩家/怪物攻速频次；F4 拾取动画；F5 传送门/门；F6 提示缺失。
负责人：web-engineer-1（输入/城镇/物理/朝向类）、web-engineer-2（战斗数据/攻速/怪物/提示/资源类）；跨线由 captain 裁决。

### 阶段 2：全量 GAP 清单修复
- 按 t92 清单优先 P0/P1；每项证据补齐 → 修复 → 回归。
- 既有遗留逐项分诊：SA2-08..20、CE partial 7 项、P2 项、无 attack motion 回退、攻击中不转向等。

### 阶段 3：验证与闭环
- `npx tsc --noEmit`；相关 `tests/battle`、`tests/data-pvf`、`tests/physics`、`tests/acceptance`、`tests-protocol*`。
- 门禁：`scan-unverified-semantics.mjs`（默认/--strict、自检）、`scan-behavior-drift.mjs`（4 模型 + 新行为模型，demo 反例保持 exit 2）。
- captain 统一重建 **tracked dist**；记录新 hash。
- browser-qa：新 dist 浏览器实测六项（城镇双击/Shift 测速、怪物朝向逐帧、玩家连段与怪物攻击间隔、拾取动画、传送门对照、提示显示），证据新目录 `analysis/e2e-*`。
- reviewer 独立复审 + test-engineer 刷新验收矩阵/CE + 如实列未达成项。

### 阶段 4：交付
- 最终 dist 与字节指纹；矩阵/报告更新；给用户可复现的验证方法与未达成清单。

---

## 4. 验收标准（每项修复）

1) **证据**：PC 依据（IDA 地址/伪代码、PVF 字段/样本、PC 实测帧）；标注确定度；无证据项不得写“已修/PC 事实”。
2) **代码**：数据/profile 驱动；最小改动；不破坏既有测试与数据结构。
3) **测试**：新增/更新单测与行为断言；门禁默认/strict 通过，既有 demo 反例保持 exit 2。
4) **构建**：临时 outDir 构建与 tracked dist 一致（captain 重建）；记录 hash。
5) **实测**：真实 Chrome `/webplay/` 走对应场景，逐帧/测速证据；0 console error / 0 exception / 0 failed request。
6) **文档**：implementation/verify 报告、矩阵、遗留清单；矩阵中每项状态与证据一致。

---

## 5. 风险与纪律

- 原版 PC 实测可能受阻（t4 前例）：以 IDA 反编译 + PVF 数据 + 可得的录屏/抓帧为主，受阻项如实记录并给复现路径。
- 部分 PC 公式可能仍定位不了：落 profile + provisional 登记 + 明确标“待实证”，**不能把旧 Web 包络当 PC 事实**。
- 大改动分小步，每步跑基线测试，防止回归。
- 不改 Java、game-files、不自动 commit/push；证据与临时产物放独立目录不覆盖旧证据。

---

## 6. 当前状态

### 6.1 阶段 0 证据（2027-01-02 04:34 全部完成）

| 任务 | 产物 | 关键结论 |
|---|---|---|
| t92 web-auditor | `docs/audit/full-parity-gap-2027-01-02.md`（237 行）+ `.json` | 75 条表项 / 68 条 GAP（P0 10、P1 34、P2 24）；用户 6 项映射：MON-01、PLY-01+MON-02、PICK-01、TOWN-01、PORTAL-01/04、UI-01/02 |
| t93 reverse-ida | `docs/reverse/town-movement-input.md` | PC 城镇/副本同一套 CCharacter 速度体系，walk 143/119/114/95、dash 286/238/136/114；静态无「城镇禁 dash」门控（上层状态机决定）；用户实测城镇双击不加速 → 城镇不消费 INPUT.DASH；副本双击/Shift 触发真实判定待测 |
| t94 reverse-ai | `docs/reverse/monster-facing-motion.md` | **587/1,134 个 `.mob` 为 `.act` 动作型（无 `waiting motion`），web 不解析 `.act` → anis 全空 → 占位方块**；无证据表明 `!m.facingLeft` 反了（全库 flipH 帧 0）；attack/hit/down 不重算朝向未实证；drawAniAt 旋转分支未合成 effFlipX；多怪种素材默认朝向仅 goblin 有证据 |
| t95 reverse-combat | `docs/reverse/attack-speed-frequency.md` | `.mob/.chr [attack speed]` PVF 注释 1000=100% 调动画整体速度，EXE 消费点未定位；**goblin 400 应 1300/600ms（现 legacy 520/240，快约 2.5×）**；`[cooltime]` 未消费（botticelli 23 段、chiefmong 3 段）；`.act` 未解析；jitter 0.75–1.10 与初始冷却 650+(i%4)*260 自造；玩家缺装备攻速（服务端 0:2 仅初值）、连段 165ms/250ms 自造；枪手 10000ms 哨兵剔除 provisional |
| t96 pvf-analyst | `docs/reverse/pickup-portal-hint-assets.md` | 拾取动作 = `.chr [getitem motion]` → `Animation/GetItem.ani`（200ms；牧师/盗贼 150ms；法师 2 帧；无 `pickup` 动作）；0:39 actorId 被 main.ts 丢弃；全 PVF 无 `[portal]`，真实为 `.map [town movable area]`，PC 门外观是 `[animation]` 门柱/光效（无自绘脉冲条/浮动目标名）；guild-only 3 行误入 portals；PVF 无统一 ErrorCode→文本表；主要缺失败回包接线与 `.str` 文案消费 |
| t97 runtime-capture | `docs/verify/pc-observed-behavior-2027-01-02.md` + `analysis/capture-pc-obs/**` | 原版 PC 城镇实测：单按右 ≈220 px/s（640×480 画面像素）、双击 ≈209–228、Shift ≈210–221 → **双击/Shift 均不加速**；城镇场景内未见地面传送门、左右边界不切图；N=世界地图 + 悬停 tooltip；**副本内未达成**（服务端未实现 `cls=1 id=317`，无法进副本；此前 03:39 走 1:16 可进）→ 怪物朝向/攻频/拾取无原版实测 |

### 6.2 阶段 1/2 修复与验证（2027-01-02 07:40 更新）

**最终状态（2027-01-02 11:58 更新）**：tracked dist = `index-B5s1MVga.js`（**783,105 B**，sha256 `9decf873412928488eb3bb66b61de458f277da895ad8313a94805d38921e86d2`，10:48:48 captain 重建）+ `pvfWorker-198r-1f8.js`（88,440 B）+ `index.html`（5,057 B `0f57a2cf…`，引用新入口）+ CSS `22f00de2`/wasm 未变；旧 `index-CxSgU7TF.js`/`index-DGmLzcPJ.js` 已删；`/webplay/` 已引用新入口。全量 `run-acceptance` **17/17 套件、405/405 测试、failed=0**（11:55:54 `f6e3b787…` 25,393 B；run-acceptance 总数不含 tests/battle，battle 由 CE 阶段执行、CE tests 232/232 含 battle 196/196）。浏览器实测：e2e-final7/8/9/10 四轮（t104/t113/t117/t126）。复审：round-10..round-19 全部最终 pass（round-13→t107→round-14；round-18→t129→round-19 pass）。最终矩阵 11:58:01（293,576 B / 467 行）。CE **partial 10/17**（passed CE-01/02/06/08/09/10–14；partial CE-03/04/05/07/15/16/17；blocked 0；CE-07 由 blocked 降为 partial，t124 `.ai` 最小子集 + t129 ready 58/470 更正）。

| 任务 | 负责人 | 内容 | 状态 |
|---|---|---|---|
| t98 | web-engineer-2 | 1:46/1:48/丢物失败回包接线 + 提示 + `pickedSent` FIFO 复位 + 换房失败去重 | **completed**；round-10 pass |
| t99 | web-engineer-1 | portals 只收 `[town movable area]`、过滤 guild-only 3 行；自绘脉冲条/标签默认关闭；保留 PVF 门动画 | **completed** |
| t100 | web-engineer-1 | 城镇不消费 INPUT.DASH（walk 表；1:37 报 walk；动画不 ×1.55；副本不变） | **completed**（测试 6/6） |
| t101 | web-engineer-2 | `.act` 动作型怪解析与 anis 回填（mobParser `* action`、`actParser`、loadMonsterDef 先 motion 后 act；逐怪 warnOnce；占位兜底） | **completed**；round-11 pass |
| t102 | web-engineer-1 | 怪物攻速默认 divide（goblin 400→1300/600、冷却 3750 不乘 jitter）、消费 `[cooltime]`、去 jitter/初始冷却、玩家 165/250 提 profile；同步门禁/证据表 | **completed** |
| t103 | web-engineer-2 | 拾取动作：解析 `[getitem motion]`、0:39 且 actorId===self 播 GetItem.ani（150/200ms，非阻断 overlay）；不臆造飞入/消失动画 | **completed**；round-12 pass |
| t104 | browser-qa | 新 dist 浏览器实测（`analysis/e2e-final7/**`）：城镇单按/双击/Shift 均 walk 不加速；哥布林动画/朝向正常；divide 生效；X/Z 回归；自绘传送门条/标签消失 | **completed**（未达成项 11 条如实列出） |
| t105→t107→round-14 | reviewer / web-engineer-1 | round-13 needs_revision（唯一 medium 为 t102 报告 `.ani` 解析描述有误）→ t107 更正两份报告、补 T102-REAL-ANI-R13 真实 `.ani` 字节回归断言、修失效 dist 断言 → **round-14 verdict=pass**（R13-F1..F4 全关；R14-L1 README 控制字符由 captain 修复） | **闭环** |
| t106 | test-engineer | acceptance 行为门禁期望改 divide 口径 + CE-05 旧文案同步 + 矩阵刷新 | **completed**（run-acceptance 17/17、371/371） |
| t108 | test-engineer | 矩阵补记 t104 实测与 round-13→t107→round-14 | **completed**（06:10:53，226,782 B / 451 行） |
| t109 | web-auditor | 提示体系专项审计（54 条：P0 2、P1 22、P2 25、C 5） | **completed** |
| t110 | web-engineer-2 | 提示第一批：PVF `.str` 读取 API（`pvfString`/`getPvfStrings`/`getPvfString`）、`errorText` 注入口与 `game_server_msg_133` 清洗、`hints/guideBar` 底部引导条（`tutorial_text_6`）、NPC 对话核对+好感度标签 | **completed**；round-15 pass |
| t111 | web-engineer-1 | 传送门落点镜像 Java `TownCatalog.computeReturn`（移除 ±26/±38）、`lineA.townPortalTrigger.yTolerancePx`（默认 6 provisional）profile 化；不改触发条件/冷却/`(-1,-1)` 特判 | **completed**；round-16 pass |
| t112 | web-engineer-1 | 提示第二批：`0:12` 分类修正（按 `chatsystem.etc`）、`onMegaphone`/`onWhisper` 渲染、NPC 菜单（标题/物品店/商城/设置二级密码占位）、Town Map 多行 tooltip | **completed**；round-16 pass |
| t113 | browser-qa | 新 dist 浏览器实测（`analysis/e2e-final8/**`）：引导条/关闭、NPC 菜单与对话、Tooltip、传送门落点/容差、聊天分类、失败文案、回归 | **completed**（guide 遮挡/部分项如实列未达成） |
| t114 | reviewer | round-16 复审 t111/t112 + t110 回归 + 合并最终字节：独立构建与 dist **6/6 IDENTICAL**、测试门禁全过、4 条 low | **completed**；verdict=pass |
| t115 | test-engineer | 最终矩阵/CE 刷新（t110–t114 与 17/17 385/385、index-DGmLzcPJ 写入并重渲染） | **completed**（矩阵 07:49:32，242,089 B） |
| t116 | web-engineer-2 | 提示第三批：`showToast` FIFO 队列（不再覆盖）、任务态 NPC 对话（solveMsg/conditionMsg/任务名标题/分页不截断）、错误码表 profile 化（hintErrors 18 键）+ `onStackableUsed` 三参/wire、`tutorialtip.etc` 25 条图文提示 | **completed**；round-17 pass |
| t117 | browser-qa | 新 dist `index-CxSgU7TF` 实测（`analysis/e2e-final9/**`）：toast 队列不覆盖通过；任务态对话标题「赛丽亚·克鲁敏 / 与赛丽亚的初次见面」+条件文本生效（多页/turnIn 未出现）；tutorialtip 1→2、图片、关闭通过；引导条全文可见/可关；城镇双击/Shift 不加速；Town Map 多行正常；带码失败路径未触发 | **completed** |
| t118 | reviewer | round-17 复审 t116 + 最终字节：独立构建与 dist **6/6 IDENTICAL**、t116 四项通过、t110–t112 回归通过、6 条 low（3 数字笔误、2 注释、1 潜在竞态） | **completed**；verdict=pass |
| t119 | test-engineer | 最终矩阵/CE 刷新（t116/t117/t118、index-CxSgU7TF 18e13a2b、401/401） | **completed**（矩阵 09:00:17，254,609 B） |
| t120 | web-engineer-2 | R17 low 文档收尾：t116 报告三处数字更正 + §8 追加 round-17 与 R17-L4/L5/L6 遗留（仅文档） | **completed** |
| t121 | web-engineer-2 | 提示第四批：任务面板（questHud：标题「进行中的任务 (Q)」/徽章/头像/复选框/已接取区）、NPC 任务气泡（inProgress→turnIn conditionMsg 真实 1016「找赛丽亚谈谈。」）、区域名 PVF 化（worldAreaNames 表15）、飘字 kind（gold/item 独立）、系统消息删调试句（→console.info [t121]）、genericErrors（6 类） | **completed**；round-18 通过项 |
| t122 | reverse-ai | 多怪种素材默认朝向像素级判读：15 代表怪 14 个**素材默认朝右**（goblin/foreman/botticelli/blackscalemoussambani/babydragon/bantu 系等；无朝左；chiefmong 对称未判）；推翻 t88/t94「默认朝左」（读图看反）；全库 flipH 帧 0；产物 analysis/facing/**、docs/reverse/monster-facing-material-table.md | **completed** |
| 朝向修复（captain 直接改） | captain | `renderMonster` flip `!m.facingLeft`→**`m.facingLeft`**（dungeonEngine L6368）+ t88/t101 测试断言反转；tsc 0、t88+t101 12/12；记录 docs/verify/line-a/t122-monster-facing-fix.md | **completed**（已进 dist） |
| t123 | runtime-capture | PC 原版实测第二轮（**进副本打通**：艾尔文防线 D_Elvengard `(-1,-1)` 地下城入口门 → 1:15 START_GAME tutorialDone=1 → 选择界面 → Space → 1:16 SELECT_DUNGEON id=1 diff=0 → 洛兰首间房）。实测：待机左怪朝左（背对右玩家）、靠近攻击三只朝右（面向玩家）、玩家在左时右侧怪朝左；玩家连段输入 291–341ms 可连招（3 Hit Combo!/100% SSS/92 Exp）；怪物攻击间隔(-17)、拾取、`.act` 怪**未达成**如实记；证据 analysis/capture-pc-obs2/** | **completed** |
| t124 | web-engineer-1 | `.ai` 最小解析（aiParser 只认 cooltime 条件+[return] int，unknown 不抛）+ Action.ai 门控 + 多动作轮转/按索引冷却（selectMonsterAttackAction；470 Action.ai 中 **ready 58** = 29 cooltime + 29 纯 return；1135 .mob→546 pick→473 unknown/41 纯 return（38 -1、13 带攻击动作）/32 cooltime）；**保留纯 -1 → veto 不攻击**；CE-07 blocked→partial | **completed**；round-18 needs_revision→t129→round-19 pass |
| t125 | web-engineer-2 | 待机朝向：`stay` 保持 `s.facingLeft`（不每 tick 重算）；move/attack 面向目标；出生朝向修正为**背离玩家** `resolveMonsterSpawnFacingLeft(mx,px)=mx<=px`（dungeonEngine L1526）；t125 测试 10/10（真实 stepDungeon 两向）；battle 190→196 | **completed** |
| t126 | browser-qa | 新 dist `index-B5s1MVga` 浏览器实测（e2e-final10/**）：**朝向两向通过**——玩家在左→怪朝左面向玩家；玩家在怪右侧→怪朝右面向玩家；待机背对未观测到（web 怪首帧即 move 追玩家，AI 视野差异）；任务面板/任务气泡「找赛丽亚谈谈。」/系统消息去调试句/Town Map tooltip 通过；引导条、tutorialtip、X 命中、城镇双击/Shift 不加速通过；金币飘字 kind/genericErrors/`.act` 怪/待机/绕后未验证 | **completed** |
| t127→t129→t130 | reviewer / web-engineer-1 / reviewer | round-18 **needs_revision**（R18-F1 medium：`.ai` ready 实为 58/470 含 29 纯 return，纯 -1 veto 未披露/无测试；R18-F2/F3 low 数字）→ t129 保留行为、更正 t124 报告/aiParser 头注释、补 t124AiGate 13/13 + t129PureReturnGate 3/3（battle 196/196）→ **round-19 pass**（R18-F1/F2/F3 全部关闭） | **闭环** |
| t131 | test-engineer | 最终验收重跑 + 矩阵/CE 刷新：**17/17 套件、405/405 测试、failed=0**（11:55:54 `f6e3b787…`；CE tests 232/232 含 battle 196/196）；矩阵 293,576 B / 467 行（11:58:01）；CE partial 10/17（CE-07 partial、blocked 0） | **completed** |

### 6.3 最终遗留 / 未达成（2027-01-02 11:58 如实）
- **PC 原版实测**：t97（城镇双击/Shift 不加速）与 t123（副本，已打通进本路径）已取得部分证据；但**怪物两次攻击间隔（-17）**（待机 8s 仅见 1 次红字「伤害 5」，来源未确认）、**拾取表现**（击杀后无掉落物，未做走近/按X/点击）、**`.act` 怪**（未到对应房间）仍未取得；Town Map 点洛兰的 317 协议服务端未实现（不改 Java）。
- **怪物**：`.ai` 仅最小子集（ready 58/470；其它条件/四 `.ai` 整树/DestinationSelect/MoveMethod/Event/[import ai] 未接）；**13 个带攻击动作的纯 -1 mob（kungfulizard 等）PC 是否永不攻击未实证**；`[attack info]` 未按选中动作索引切换（chiefmong 3 列空、botticelli 部分空、选中空 info 时可能仍用首 `.atk`）；`.act CASTING` 单位未证未消费；EXE 攻速消费点未定位（divide 仅 PVF 注释语义）；web AI 远处会 move 追玩家 vs PC 待机不追（GAP-MON-09）；攻击中/受击/倒地/死亡/冻结保持朝向未实证；`drawAniAt` 旋转分支 `effFlipX` 未统一；金币自动拾取是否播 getitem 未实测；装备/称号攻速加成未达成（服务端 0:2 不含）。
- **提示**：任务面板徽章底图/头像/复选框/已接取区为近似；NPC 任务气泡 PC 实为左侧任务详情窗（触发/位置待证）；区域名除 world 1 外 PC 未实测、UI.chn.str 表20 未用；gold/item 沿用旧色旧时长；系统公告仍 TS 表未迁 profile；genericErrors 新键未入 ch12.lineA.json；protocol-ui 另一套 errorText 未统一；`showToast` 样式/上限/去重待证；引导状态机/`tutorialtip` 触发排序未实测；`1:47` 仅按 wire 分类、实际错误码不可得。
- **拾取**：`GetItem.ani` 已实现并有单测，但浏览器实机**未分辨出独立拾取姿态**（t104/t113/t117/t123 均未取得）；掉落物飞入/消失动画未实现（PC 未实测，不臆造）；0:39 拾取 t126 未触发（0:39=0）。
- **传送门**：触发条件/`isMoving` 门控/冷却/`(-1,-1)` 内推 22px/`(-2,-2)` 特判仍 PC 未实证；`dir 3/5` provisional；Java 取 `-1/-1` 最后一条 vs TS 回指门、`safeReturn` 未接、walkRects 来源差异；t123 跨房间门未测；Town Map 第 4 个副本「悲鸣洞穴」vs PC 截图「黑暗玄廊」为已知数据差异待查。
- **浏览器未达成**（t104/t113/t117/t126）：消耗品 Digit1（快捷栏 1–6 空）、换房/重访 1:48（t82 曾不触发，未复测）、0 速怪、Z 技能（t126 未测）、Boss/翻牌/协议 UI、受击动作名/死亡倒地朝向、待机背对（web 怪首帧即 move 追玩家，未观测到）、绕后攻击中不转向、金币/物品飘字 kind、genericErrors、`已完成/重复`徽章；server.log 无 DIE_MONSTER。
- **其它**：t92 GAP 清单剩余 P1/P2（PLY/MON/PICK/PORTAL/UI 等）、t109 提示 54 条剩余项、SA2 审计遗留（SA2-08..20）、P2 遗留（A-07/A-10/A-13、B-14..17/B-20/B-22、E-01..05/E-07..14）、CE 仍 **partial 10/17**（passed CE-01/02/06/08/09/10–14；partial CE-03/04/05/07/15/16/17；blocked 0）；真实 A5/ch5 未做（用户按 A12 收口）；`src/main/java`、`game-files/ch12` 零改动；未 commit/push。