# t124 — `.ai` 最小解析 + Action.ai 冷却门控 + 多动作轮转（CE-07 第一阶段）

- 日期：2027-01-02
- 成员：`web-engineer-1`（团队 `web-client-reverse-parity`）
- 任务：`t124`，attempt_id：`2fd9103a-cb7b-49b3-9cd2-7b5e108b114f`
- 范围：CE-07 的**最小可证明子集**（不是完整 `.ai`/CNRDAIThink 对齐）。只做：`.ai` 最小解析与 `is the skill in cooltime()` 受限求值；Action.ai 门控；多 `[attack action]` 的冷却轮转与按技能独立冷却；回退。其它 `.ai` 条件/整树、`import` 跟随、CNRDAIThink 条件枚举解码均**不做**。
- 修订：2027-01-02（t129 / round-18 R18-F1/F2/F3 更正；见 §9 与 `docs/verify/t129-r18-fix.md`）。t129 不改产品行为，只改 `aiParser.ts` 头注释、本报告、测试。

## 1. 结论

1. 新增 `web-client/src/data-pvf/aiParser.ts`：解析 `[ai pattern]` 内 `[think] … [true]/[false] … [/think]` 条件树与 `[return] n`；`ready = nodes.length > 0 && unknownCount === 0 && returns.length > 0`（**不要求存在 `[think]` 条件**）。整树只含受支持节点即可求值：真实 470 个 Action.ai 中 `ready` **58/470** = 29 个「条件全为 `[void] \`is the skill in cooltime()\` n`」（无 import/return str/未知节点/缺失分支）+ **29 个纯 `[return] int` 常量程序**（26 个 `-1`、2 个 `0`、1 个 `1`）；其余 412 个 `unknown`（不抛、不误判）。求值 `-1` → veto 不攻击（**含纯 `-1` 程序**），`>=0` → allow；纯 return 程序 `skillChecks=[]` 只表示「不含冷却判断」，**不是**「已检查冷却」。
2. `monsterAi.ts` 新增可选输入 `skillCooldownsMs`、`attackUnavailable`、`actionAiGate`、`attackActionIndex` 与输出 `attackActionIndexUsed`；新增纯函数 `selectMonsterAttackAction`（按冷却 + 上次动作序号轮转选动作）；t123 的 stay 保持朝向保留（`facingLeft: s.facingLeft`，move/attack 发起仍按目标重算）。
3. `dungeonEngine.ts` 接线：`[ai pattern]` 各难度一致时解析 Action.ai 完整 PVF 路径并懒加载；每 tick 递减每技能冷却；stay/move 发起前选择动作 + Action.ai 门控（对 `ready` 程序求值：`<0` → veto、`>=0` → allow；**含 `skillChecks=[]` 的纯 return 程序**）；发起记录 `attackActionIndex`/`lastAttackActionIndex`；攻击结束写回 `skillCooldownsMs[attackIndex]`；action-only 怪攻击时序取选中动作的 `[BASE ANI]`。`renderMonster` 的 `drawAniAt(..., m.facingLeft, ...)`（t122）与 t102 全部源码锚点保留。
4. 本任务**未改变** tracked `web-client/dist`（captain 要求不重建）；临时目录构建通过。Java / game-files / PVF / 矩阵 / scripts / acceptance / `.agent-teams` 均未改动。

## 2. 改动文件与快照（2027-01-02 10:12 快照）

| 文件 | 字节 | 修改时间 | sha256 前 16 位 | 说明 |
|---|---:|---|---|---|
| `web-client/src/data-pvf/aiParser.ts` | 15971 | 10:11:47 | `4e11c1c01bc65930` | 新增：`.ai` 最小解析/求值/路径选择 |
| `web-client/src/data-pvf/index.ts` | 991 | 09:40:09 | `27fc66873d22e098` | 增 `export * from './aiParser.ts'` |
| `web-client/src/data-pvf/monsterAi.ts` | 65135 | 10:11:25 | `269d4d9b31f7b8f5` | 门控字段、`selectMonsterAttackAction`、stay 朝向 |
| `web-client/src/dungeonEngine.ts` | 315102 | 10:09:38 | `5d06c1259c4b2fd4` | 接线（见 §4；整文件 diff 含其它成员既有改动，不全部归本任务） |
| `web-client/tests/battle/t124AiGate.test.ts` | 24826 | 10:12:01 | `9325ae3b971f160c` | 新增 10 项单元/回归/锚点测试 |
| `web-client/tests/battle/t124EngineRotation.test.ts` | 8358 | 10:03:17 | `9b126ee2de6402b6` | 新增 1 项引擎级 tick 测试 |
| `web-client/tests/data-pvf/fixtures/README.md` | 16916 | 10:08:54 | `6c9a2842abf386d1` | 增 t124 Action.ai 夹具说明 |
| `web-client/tests/data-pvf/fixtures/t124/*.txt` | 7 个文件 | 10:00 前后 | 见 §3 | 真实 `.ai` 文本（CP949→UTF-8、LF） |

> **t129 修订快照（2027-01-02 11:29–11:30）**：`aiParser.ts` 16,718 B 11:29:03 `14b3258a1f6284b8`（仅头注释改 58 口径）；`t124AiGate.test.ts` 32,634 B 11:30:06 `c3e845b638ea8c88`（10 → 13 项）；新增 `t129PureReturnGate.test.ts` 10,902 B 11:30:32 `6dc87df2a4913cc5`（3 项引擎级）；`monsterAi.ts` 66,558 B 10:42:25 `0135c3a7f3b9d660` / `dungeonEngine.ts` 315,614 B 10:42:55 `efd2dee2027abfee` 为 t125 合并后状态，**t129 未改**（门控行为保留）；tracked dist 仍为 captain 10:48:48 的 `index-B5s1MVga.js` 783,105 B `9decf87341292848`（**t129 未重建/覆盖**）。

夹具（UTF-8 转码后字节数；括号内为 PVF 原始字节数）：`botticelli-action.ai.txt` 132（132）、`chiefmong-action.ai.txt` 596（585）、`foreman-action.ai.txt` 303（292）、`mj-action.ai.txt` 1029（968）、`poisonhand-action.ai.txt` 134（134）、`ozma-action.ai.txt` 266（266）、`metacow-action.ai.txt` 156（156）。

> 注：`web-client/src/data-pvf/` 在当前工作区整体处于 git 未跟踪（`??`），`monsterAi.ts`/`index.ts` 因此不在 `git diff --stat` 中；`dungeonEngine.ts` 的整文件 diff（+2449/−217）混合了 t121/t122 等既有改动，t124 仅精确修改以下区段：imports、`LiveMonster` 字段、类内 `monsterActionAiPrograms`、spawn 的 `mobAiPaths`/初值、`stepMonsters` 冷却递减、attack 结束写回、stay/move 选择与门控、发起时动作序号记录、`monsterAttackAniInput`/`monsterAttackIndexInput`/`ensureMonsterActionAi`。t122 的 `drawAniAt(..., m.facingLeft, ...)`（现 L6364）未动。

## 3. 真实 PVF 盘查（只读 `game-files/ch12/Script.pvf`）

### 3.1 Action.ai 语料

- `monster` 根下 `*/action.ai` 共 **470** 个；`parseActionAi().ready` 实测 **58/470**：其中 29 个「条件全为 `[void] \`is the skill in cooltime()\`` 且无 import/return str/其它条件/缺失分支」的 **cooltime 程序** + **29 个纯 `[return] int` 程序**（无 `[think]`；26 个 `-1`、2 个 `0`、1 个 `1`）；**412 个 unknown**。
- **t129/R18-F1 更正**：t124 原文把可求值口径写成「严格可求值仅 29 个」（早期宽松统计 39 也仅指含 import/缺分支的近似样本），漏计 29 个纯 `[return]` 常量程序；且 §1 的「只有 cooltime 条件全为…才 ready」与 §4.1 的 ready 公式矛盾。实际 `ready` 公式不要求存在 `[think]`；纯 return 程序 `skillChecks=[]`（不含冷却判断、求值时不调用 `isSkillInCooltime`），但引擎同样对其求值：`-1` → `actionAiGate='veto'`（不发起攻击）、`0/1` → `allow`。已补测试（§5.1 #11–#13、`t129PureReturnGate.test.ts`）并在 `aiParser.ts` 头注释改为 58 口径。
- 纯 return 程序例（真实 PVF）：`monster/newmonsters/riding/shavante/ai/action.ai` → `[return] -1 // 탑승물은 AI 를 사용하지 않습니다!`（坐骑不使用 AI）；`monster/newmonsters/goblinkingdom/bomb_thrower/ai/action.ai` → `[return] 0`；`monster/newmonsters/goblin/guardianspearman/ai/action.ai` → `[return] 1`；`monster/newmonsters/ranjerus/rx78/ai/action.ai` → 注释掉旧 think 后 `[return] -1`。
- **真实 `.mob` → Action.ai 映射**（t129 独立复算：只读 PVF 全部 `.mob` 与 `.ai` 文本，经 `parseMobScript` + `pickMonsterActionAiPath` + `parseActionAi`）：Script.pvf 全库 `.mob` 条目 **1135**（小写去重仍 1135；`monster/` 下 **1134** + `sample/monstersample.mob` 1 个，后者不在 `monster/` 下、无 aiPattern）。对 `monster/` 下 1134 个：**546** 个 `aiPattern` 的 pick 非空 → **473** 个映射到 unknown（其中 1 个 `monster/newmonsters/cartel/westcoast/tower/tower_o.mob` 的 aiPattern 指向不存在的相对路径 `Monster/Goblin/ai/Action.ai`，读取失败归 unknown、不门控）→ **41 个映射到纯 return 程序**（`-1` **38** 个、`0` 2 个、`1` 1 个）→ **32 个映射到 cooltime 程序**（29 个 cooltime 程序被多个 mob 共享）。**38 个纯 `-1` mob 中 13 个带攻击动作**（见下表），25 个无攻击动作（宝箱/事件物等）。纯 `0` 的 2 个 mob = `bomb_thrower`（4 动作）、`wedding_goblin`（0 动作）；纯 `1` 的 1 个 mob = `guardianspearman`（2 动作）→ `>=0` → allow。
- **13 个带攻击动作的纯 `-1` mob**（动作数 / `[cooltime]` 长度来自真实 `parseMobScript`；判定依据见下表与末段）：

| mob（真实路径） | 动作数 | cooltime 长度 | 判断线索 |
|---|---:|---:|---|
| `monster/newmonsters/event/goblin_serve/goblin_serve.mob` | 4 | 4 | event 目录；`[fixture]`/`[stay]`；`C_Goblin_name1`；纯 `[return] -1` |
| `monster/newmonsters/event/goblin_serve1/goblin_serve1.mob` | 4 | 4 | event 目录；`[fixture]`/`[stay]`；`C_Goblin_name2` |
| `monster/newmonsters/event/goblin_serve5/goblin_serve5.mob` | 4 | 4 | event 目录；`[fixture]`/`[stay]`；`C_Goblin_name6` |
| `monster/newmonsters/goblinkingdom/glig/defend/body.mob` | 2 | 2 | goblinkingdom/glig；`name_10022`；`[fixture]`/`[stay]` |
| `monster/newmonsters/goblinkingdom/glig/glig/body.mob` | 1 | 1 | goblinkingdom/glig；`name_10024`；`[machine]`/`[fixture]`/`[stay]` |
| `monster/newmonsters/goblinkingdom/glig/runaway/body.mob` | 2 | 2 | goblinkingdom/glig；`name_10023`；`[fixture]`/`[stay]` |
| `monster/newmonsters/heaven/timerunner/timerunner.mob` | 2 | 2 | heaven；`[machine]`/`[fort armor]`；Action.ai `[return] -1 // 쿨타임이면 그냥 무브활동하기` |
| `monster/newmonsters/lizardman/kungfulizard/kungfulizard.mob` | 16 | 16 | lizardman；`[dragon]`；16 攻击动作 / 10 非空 `[attack info]`；无注释线索（是否 PC 上永不攻击未实证） |
| `monster/newmonsters/ranjerus/miracle_landrunner/rx78.mob` | 2 | 2 | ranjerus/miracle_landrunner；`[machine]`/`[fort armor]`/`[melee combat]`/`[close-tough]`；0 项 `.atk` info；Action.ai 纯 `[return] -1` |
| `monster/newmonsters/ranjerus/rx78/rx78.mob` | 1 | 1 | ranjerus/rx78；`[machine]`/`[fixture]`；Action.ai 注释掉旧 think 后 `[return] -1` |
| `monster/newmonsters/riding/at_5t/at_5t.mob` | 6 | 8 | riding；`[machine]`；`[ridableskill explain]` + `탑승`（骑乘载具）；`Action.ai` 纯 `[return] -1` |
| `monster/newmonsters/riding/gatling_tower/gatling_tower.mob` | 5 | 11 | riding；`[machine]`/`[fort armor]`/`[range combat]`；`[ridableskill explain]` + `탑승 모드`；`[return] -1` |
| `monster/newmonsters/riding/shavante/shavante.mob` | 8 | 8 | riding；`[beast]`/`[melee combat]`；`탑승시` 注释；Action.ai `[return] -1 // 탑승물은 AI 를 사용하지 않습니다!`（明示坐骑不用 AI） |

- **判断（t129 意图确认）**：保留「纯 `[return] -1` 程序 → veto 不攻击」行为（不改门控）。依据：① PVF 数据明示 `[return] -1`（t3：Action.ai 返回 -1 = 不攻击），纯 return 是合法程序；② 13 个中 3 个 `riding/*` 是骑乘载具（有 `[ridableskill explain]`/`탑승` 注释，技能由玩家骑乘驱动），`rx78` 两台是 `[machine]`/`[fixture]`，`goblin_serve*`/`glig/*` 在 `event`/`goblinkingdom` 目录且带 `[fixture]`/`[stay]`，`timerunner` 为 `[machine]`/`[fort armor]`，多为机关/活动/场景物；③ `kungfulizard`（16 动作）、`timerunner`、`rx78`、`glig/*`、`goblin_serve*` 等若在 PC 上实际有攻击行为则与数据矛盾，属**未实证**（t3 仅为静态语义），列 §6 遗留；当前以 PVF 数据为准，不改写门控（若未来 PC 实测有攻击，再以「仅 `skillChecks.length > 0` 才 gate」或数据驱动开关处理并重跑回归）。
- 可完整求值示例（已入夹具）：`monster/mj/ai/action.ai`（skill 8；`[false]` 在前 → `[return] 8`，`[true]` → `[return] -1`；块注释里的旧 think 树含 skill 7/0 与 `[impot ai]` 必须剥掉）、`poisonhand/action.ai`（skill 0）、`ozma/action.ai`（嵌套 skill 6→7）、`metacow/action.ai`（skill 3）。
- 三个**指定样本的 Action.ai 都是 unknown**（不门控）：

| 怪 | 文件/原文字节 | 根条件（真实文本） | 解析结果 |
|---|---|---:|---|
| botticelli | `monster/act8/botticelli/ai/action.ai` / 132 B | `[hp] \`%>=\` 70` → `[true][import ai] first.ai` / `[false][import ai] second.ai` | unknown（hp 条件 + import） |
| chiefmong | `monster/act8/chiefmong/ai/action.ai` / 585 B | `is attack action enable() 0 0` → `is target in attack area()` → `is the skill in cooltime() 2`（true→-1 / false→2） | unknown（前两层条件不支持；内层 skill 2 记为 `skillChecks=[2]` 仅作诊断） |
| foreman | `monster/newmonsters/goblin/foreman_gonlin/ai/action.ai` / 292 B | `is target in attack area() 100 100 25 25` → `is the skill in cooltime() 0`（true→-1 / false→0） | unknown（同样内层 skill 0 仅作诊断） |

### 3.2 `[ai pattern]` 路径选择（`pickMonsterActionAiPath`）

- 真实 `.mob` 夹具：`chiefmong.mob` / `foreman_gonlinitem.mob` 各难度键的 Action.ai 均为 `ai/Action.ai` → 返回 `ai/Action.ai`。
- `botticelli.mob`：normal/expert/master/king = `ai/Action.ai`，**hero = `ai/Action1.ai`** → 各难度不一致 → 返回 `null`（**不猜难度映射**；因此 botticelli 连读取 Action.ai 都不触发，Action.ai 门控不生效）。
- 写死原则：缺任一难度键、缺 Action.ai、路径不一致 → `null`（回退现有行为）。此前只读 PVF 统计：654 个带 aiPattern 的 mob 中 552 个各难度一致、102 个不一致；本实现只取一致者（552 量级）。

### 3.3 三个指定怪的多动作/冷却真实数据（逐 `.act` 抽取 `[SET ACTION][ATTACK] n`，缺失 = undefined）

- **botticelli**：`[attack action]` **24**、`[attack info]` **24**、`[cooltime]` **24**（`[30000,3000,3000,3000,30000,4000,4000,20000,1000,1000,1000,1000,1000,1000,1000,6000,17000,4000,6000,1000,4000,1000,9000000,30000]`）。
  - 索引数组（24 项）：`[17, undefined, 1, undefined, undefined, undefined, 5, 9, 10, 8, 11, 12, 13, undefined, undefined, 20, 3, undefined, 19, 5, 21, undefined, undefined, undefined]`。
  - 动作 0 = `Action/Tongbae.act` → `[SET ACTION][ATTACK] 17 [NOW]`（冷却 4000）；动作 2 = `SlapUp.act` → SET 1（与动作 1 共享索引 1）；动作 15 = `Taekuk.act` 的 `[SET ACTION] [STAND]`（不计 ATTACK）；动作 16 = `Teleport.act` → SET 3；动作 19 = `DashTurn.act` 的 `[SET ACTION] [STAND]`（不计）。
- **chiefmong**：`[attack action]` **3**、`[attack info]` **3（三列全为空 ``）**、`[cooltime]` **3** = `[500, 500, 500]`；索引数组 `[1, undefined, 0]`（动作 0 = `Attack_0.act` → SET 1；动作 1 = `Attack_1.act` 的 `[SET ACTION][CUSTOM]` 不计；动作 2 = `Teleport.act` → SET 0）。
- **foreman**：`[attack action]` **2**、`[attack info]` **2**（均为 `AttackInfo/Attack.atk`）、`[cooltime]` **2** = `[3500, 1000]`；索引数组 `[undefined, undefined]`（两个 `.act` 无 SET ACTION → 按动作序号 0/1 作为冷却索引，provisional）。
- **真实多动作/`[attack motion]` 统计（t129/R18-F2、R18-F3 更正）**：Script.pvf 全库 `.mob` 条目 **1135**（小写去重仍 1135；`monster/` 下 **1134** + `sample/monstersample.mob` 1 个）。以真实 `parseMobScript` 口径对 `monster/` 下 1134 个统计：`attackActionPaths.length > 1` 的 **387** 个；`attackMotionPaths.length > 0` 的 **460** 个；**两者同时成立 0 个**（多动作怪全部 `attackMotionPaths=[]`；387 个多动作怪 `cooltimeMs` 均非空，其中 4 个 cooltime 全 0）。`monster/goblin/sample.mob` / `sample2.mob` 实测：`attackActionPaths` 各 **3** 个（`Action_Goblin/masterappendage.act`、`throw.act`、`appendage2.act`；末尾空反引号被过滤）、`attackMotionPaths=[]`（原文 `[attack motion]` 为四个空反引号，被过滤）、`cooltimeMs=[0,0,0,0]`（4 项全 0）、`attackActionAttackIndex` 全 undefined → `hasAttackMotion = !!m.def?.attackMotionPaths?.[0]` 为 **false**，不会因 motion 优先而禁用轮转；两者都满足轮转启用前提（count 3>1、cooltime 非空、每技能冷却数组非空且全 0 → 每轮从 last+1 起第一个动作都可用）。t124 原文写「多动作 387 个中带 motion 的 2 个（各 4 动作/4 motion）→ motion 优先不启用轮转」有误，已更正（`hasAttackMotion` 分支在真实 PVF 的 `monster/` 数据中未命中，保留作数据防御）。详见 §4.4/§6#6。

## 4. 实现

### 4.1 `data-pvf/aiParser.ts`（新增，LF）

- 导出：`parseActionAi(text): ActionAiProgram`、`evaluateActionAi(prog, env): ActionAiEvalResult`、`pickMonsterActionAiPath(aiPattern): string | null`，及 `ActionAiCondition` / `ActionAiNode` / `ActionAiProgram` / `AiEvalEnv` / `ActionAiEvalResult` 类型。
- 解析：
  - 去注释：先块注释 `/*…*/`，再逐行去反引号外的 `//`；只解析**第一个 `[ai pattern]` 块**（无该块 → 空程序，`ready=false`，不猜全文）；块外内容忽略；块内未知 tag 计 unknown。
  - `[think] [<cond>] <operands…> [true] … [false] … [/think]`（可嵌套；`[true]`/`[false]` 任意顺序，缺失分支计 unknown）。
  - 唯一支持条件：`[void] \`is the skill in cooltime()\` n`（整数 n ≥ 0 的记录到 `skillChecks`）。`[return] <int>` 叶子（`returns` 收集）。
  - **纯 `[return] int` 程序**：`[ai pattern]` 内只有一个 `[return] <int>`（无 `[think]`、无其它节点）→ `nodes=[return]`、`unknownCount=0`、`returns=[v]` → `ready=true`、`skillChecks=[]`。求值直接返回常量 v，**不调用 `isSkillInCooltime`**。`skillChecks=[]` 只表示程序不含冷却判断，**不是**「已检查冷却」；引擎对这类程序同样进入门控（见 §4.3 第 4 步）。
  - 不支持但**安全记账**：`[import ai]` / 真实拼写 `[impot ai]`（记入 `imports` 并作为 import 节点计 unknown，不跟随）、`[return str] \`…\``（return-str 计 unknown）、其它条件（`hp`、`is target in attack area()`、`check random()`、`is attack action enable()`、`last result`、`command`、`my state` 等）→ `cond.kind='unknown'`、`return-str`/`unknown` 节点。
- `ready = nodes.length > 0 && unknownCount === 0 && returns.length > 0`；空分支在 `countUnknown` 中计 unknown（保守）。该公式**不要求存在 `[think]`**：纯 `[return] int` 程序同样 `ready=true`（真实 470 个 Action.ai：ready 58 = 29 cooltime + 29 纯 return；412 unknown）。
- 求值 `evaluateActionAi`：`ready=false` → `{status:'unknown'}`；顺序求值（遇 `[return]` 即返回其数值）；`is the skill in cooltime() n` 取 `env.isSkillInCooltime(n)` 选 `then`/`else` 分支；纯 `[return] int` → 直接返回常量，不调用 env；空分支/unsupported/import/return-str/无 return → `unknown`（绝不猜测）。
- `pickMonsterActionAiPath`：遍历 aiPattern 的所有难度键，每个键必须有 `action.ai` 且路径（大小写/分隔符归一后）一致，返回第一个命中的原始相对路径；否则 `null`。
- 诚实边界：CNRDAIThink 条件枚举到字符串的静态映射不可确认（t3 §4.2）；本实现按 PVF 语料把 `is the skill in cooltime() n` 释义为「n 的技能/攻击冷却中」，属 **provisional**。

### 4.2 `data-pvf/monsterAi.ts`

- `DecideMonsterActionInput` 新增可选：`skillCooldownsMs?: number[]`（每 `[cooltime]` 索引剩余冷却 ms）、`attackUnavailable?: boolean`、`actionAiGate?: 'veto' | 'allow'`、`attackActionIndex?: number`。
- `DecideMonsterActionOutput` 新增可选：`attackActionIndexUsed?: number`（仅发起时且传入合法 `attackActionIndex` 才输出数值）。
- 发起门控（stay/move 分支）：
  - `skillCoolGated = Array.isArray(skillCooldownsMs) && length > 0`；
  - `skillRem = skillCoolGated ? skillCooldownsMs[attackIndexUsed] : undefined`；
  - `attackReady = 数值 finite 的 skillRem ? skillRem <= 0 : nextAiCooldownMs <= 0`（**索引缺失/越界回转 t102 整体 `aiCooldownMs`**）；
  - `attackBlocked = attackUnavailable === true || actionAiGate === 'veto'`；
  - 条件：`|dx| ≤ reachPx && |dy| ≤ attackVerticalTolerancePx && attackReady && !attackBlocked`。
  - 缺省所有新字段时与 t102 完全一致（另有 t102 测试保证）。
- `selectMonsterAttackAction(input)`：输入 `attackActionCount`、`attackActionAttackIndex?`、`cooltimeMs?`、`skillCooldownsMs?`、`lastActionIndex?`；输出 `{enabled, actionIndex, attackIndex, available}`。
  - `count <= 1 || cooltimeMs 空 || skillCooldownsMs 空` → `{enabled:false, actionIndex:0, attackIndex:0, available:true}`（回退现状固定 `[0]`）。
  - 从 `((lastActionIndex ?? -1) + 1) % count` 起循环；动作 i 的冷却索引 = `attackActionAttackIndex[i] ?? i`；
  - 冷却索引 ≥ `cooltimeMs.length`，或 `skillCooldownsMs[attackIndex]` 非有限数值 → **跳过**（无法判定，不当作冷却已好）；
  - 遇到 `rem <= 0` 立即返回 `{enabled:true, actionIndex:i, attackIndex, available:true}`；
  - 全部候选都在冷却 → `{enabled:true, actionIndex:首有效.actionIndex, attackIndex:首有效.attackIndex, available:false}`（不发起）；
  - 一个有效候选都没有（全越界/全缺数值）→ `{enabled:false, actionIndex:0, attackIndex:0, available:true}`（回退现状，不永久禁攻）。
- t123 修正保留：stay 输出 `facingLeft: s.facingLeft`（待机不转向）；move/attack 发起分支用 `dxToTarget < 0` 重算。
- **纯 return 与门控的关系**：`decideMonsterAction` 的 `actionAiGate` 是引擎传入的三态；`'veto'`（Action.ai 求值 `<0`，**包括纯 `[return] -1`**）→ `attackBlocked=true` → 不发起攻击（回退 stay/move）；`'allow'`（`>=0`，包括纯 `0`/`1`）→ 不阻断；缺省（unknown/未接）→ 现状。t129 保留该行为（见 §3.1 判断）。

### 4.3 `dungeonEngine.ts` 接线

- imports：`selectMonsterAttackAction`（monsterAi）、`evaluateActionAi`/`parseActionAi`/`pickMonsterActionAiPath`/`type ActionAiProgram`（aiParser）。
- `LiveMonster` 新字段：`attackActionIndex`、`lastAttackActionIndex`、`skillCooldownsMs`、`actionAiPath`、`actionAiProgram`、`actionAiTried`；类字段 `monsterActionAiPrograms: Map<string, ActionAiProgram>`。
- 房间生成：`mobAiPaths[i]` = `pickMonsterActionAiPath(def?.aiPattern)` 相对 `.mob` 路径 `resolveRelativePvfPath`（PVF 完整小写路径）；`skillCooldownsMs` 长度 = `def.cooltimeMs.length`、初值 = 同 `aiCooldownMs` 的 profile 初值（`initialCooldownMs + (i%4)*initialCooldownStaggerMs`，默认 0）；`attackActionIndex: 0`、`lastAttackActionIndex: -1`、`actionAiProgram: null`、`actionAiTried: false`。
- `stepMonsters` 循环头：每 tick 对所有怪 `skillCooldownsMs[k] = max(0, rem - dtMs)`（含 attack/hit/down 状态；每帧只调用一次 stepMonsters）。
- attack 结束回 stay（`decision.nextState === 'stay'`）：照旧 `m.aiCooldownMs = decision.nextAiCooldownMs`，并写 `m.skillCooldownsMs[m.attackIndex] = decision.nextAiCooldownMs`（槽位存在时；值来自 decide：`cooltimeMs[attackIndex]` 原值，或 `attackDelay` 回退值）。**写回时机沿用 t102（攻击结束）**。
- stay/move 决策前：
  1. `ensureMonsterActionAi(m)`：`actionAiTried` 单次触发；`res.readPvfText(path, false)` 异步；成功后 `parseActionAi(txt)` 写入 `monsterActionAiPrograms` 并回填同路径的其它怪 `actionAiProgram`；读取失败/空文本/同步异常 → 空程序（`ready=false`，缓存并回填；`.catch` 永不向上抛）。
  2. 边界：`hasAttackMotion = !!m.def?.attackMotionPaths?.[0]`；带 `[attack motion]` 的怪 `attackActionCount` 传 0（**不启用轮转**，保持 t55/t102 的 motion 优先动画/时序）。**t129/R18-F2 更正**：真实 `monster/` 下 1134 个 `.mob` 中 `attackMotionPaths` 非空 460 个、多动作 387 个，**两者同时成立 0 个** → 本分支在真实数据中未命中；`sample.mob`/`sample2.mob` 实测 `attackMotionPaths=[]`、3 动作、`cooltimeMs=[0,0,0,0]`，不会因 motion 优先被禁用轮转（详见 §3.3）。
  3. `sel = selectMonsterAttackAction({ attackActionCount, attackActionAttackIndex, cooltimeMs, skillCooldownsMs, lastActionIndex: m.lastAttackActionIndex })`。
  4. Action.ai 门控：仅当 `m.actionAiProgram?.ready && skillCooldownsMs.length > 0 && m.attackIndex` 在冷却数组范围内 && `prog.skillChecks` 全部在冷却数组范围内` 时求值（`skillChecks.every(...)` 对空数组恒真 → **纯 return 程序同样进入求值**）；`env.isSkillInCooltime = idx => (m.skillCooldownsMs[idx] ?? 0) > 0`；结果 `value < 0` → `'veto'`（**纯 `[return] -1` 程序在 Action.ai 懒加载回填后即生效：不再发起新攻击；已发起的当前动作仍播完**），`value >= 0` → `'allow'`（纯 `0`/`1` 不阻断），`unknown` → 不传。
  5. `plannedActionIndex = sel.enabled ? sel.actionIndex : 0`；`selectionOverrides = sel.enabled ? { attackIndex: sel.attackIndex, attackActionIndex: sel.actionIndex, attackUnavailable: !sel.available, skillCooldownsMs: m.skillCooldownsMs } : {}`。
  6. `decideMonsterAction({ …, attackAni: this.monsterAttackAniInput(m, plannedActionIndex), attackIndex: this.monsterAttackIndexInput(m), ...selectionOverrides, ...(actionAiGate ? { actionAiGate } : {}) })`。对象字面量中 `selectionOverrides` 在后，sel 启用时覆盖 `attackIndex`（保留 t102 字符串锚点 `attackIndex: this.monsterAttackIndexInput(m)`）。
  7. 发起分支（`decision.action === 'attack'`）：`m.attackIndex = decision.attackIndexUsed`；`m.attackActionIndex = typeof decision.attackActionIndexUsed === 'number' ? decision.attackActionIndexUsed : sel.enabled ? sel.actionIndex : 0`；`m.lastAttackActionIndex = m.attackActionIndex`。
- 攻击中/发起时序：`monsterAttackAniInput(m, actionIdx?)`：`[attack motion]` 存在 → 仍 `m.def.anis.attack`；否则 action-only 先取 `attackActionAnis[0]`（t102 锚点），**当 `actionIdx>0` 时改取 `attackActionAnis[actionIdx] ?? 首动作`**；未传参数时默认用 `m.attackActionIndex`（attack 状态内实时取）。
- `monsterAttackIndexInput(m)`：保留 `const fromAct = m.def?.attackActionAttackIndex?.[0]` 锚点；当 `m.attackActionIndex > 0` 时取该动作的 `attackActionAttackIndex[actIdx] ?? actIdx`，否则返回首动作索引（sel 启用时由 `selectionOverrides.attackIndex` 直接决定）。
- `m.facingLeft = decision.facingLeft` 保留（t123 stay 不转向、move/attack 重算）；`renderMonster` 的 `m.facingLeft` 渲染未改。

### 4.4 与 t102 的兼容关系（行为变化清单）

- **启用轮转**条件全部满足：`attackActionPaths.length > 1`、`[cooltime]` 数组非空、`skillCooldownsMs` 非空（引擎按 `cooltimeMs.length` 初始化）、且怪不带 `[attack motion]`。真实 PVF（`monster/` 下 1134 个）多动作 387 个，`attackMotionPaths` 非空者均非多动作（同时成立 0 个；R18-F2 更正）；387 个多动作怪 `cooltimeMs` 均非空（其中 4 个全 0）→ 均满足轮转启用前提（含 botticelli/chiefmong/foreman）；`sample.mob`/`sample2.mob` 也因 `attackMotionPaths=[]` 不禁用轮转（各 3 动作、cooltime 4 项全 0）。
- 启用轮转后：所选动作的**技能独立冷却**接管发起门控（`skillCooldownsMs[attackIndex] <= 0`）；整体 `m.aiCooldownMs` 仍每 tick 递减、攻击结束写回，但**不再阻断**该怪发起（t102 差异点）。
- 未启用（单动作 / 无 cooltime 数组 / 带 attack motion（真实数据未命中）/ 所有索引不可判定）→ 与 t102 一致：用整体 `m.aiCooldownMs`、固定 `[attack action][0]` / `[SET ACTION][0]`、首动作的 `.ani` 时序。
- Action.ai 门控独立于轮转：可求值的 Action.ai 在单动作怪上也能 veto/allow（只要冷却数组覆盖）；真实可求值程序 58 个 = 29 个 cooltime 条件样本（多为多动作）+ 29 个纯 return 常量程序（26 -1 / 2 0 / 1 1）。
- **纯 `[return] int` 程序门控（t129/R18-F1 披露、保留行为）**：`ready=true` 的纯 return 程序 `skillChecks=[]`（不含冷却判断）；引擎门控条件 `ready && … skillChecks.every(...)`（空数组恒真）会对其求值 → `-1` → `actionAiGate='veto'` → 该怪在 Action.ai 懒加载回填后**不再发起攻击**（距离内也回退 stay/move；已发起的当前动作仍播完、冷却照常写回）；`0/1` → `allow`（不阻断；返回的 n 不映射动作）。真实 PVF 影响面：41 个 mob 映射到纯 return（`-1` 38、`0` 2、`1` 1）；38 个纯 `-1` mob 中 **13 个带攻击动作**（名单与判断见 §3.1）、25 个无攻击动作；纯 `0` 的 mob（`bomb_thrower` 4 动作、`wedding_goblin` 0 动作）与纯 `1` 的 mob（`guardianspearman` 2 动作）→ allow。**这是 t124 交付时报告未披露的行为变化；t129 确认与 PVF/t3 的「-1=不攻击」一致，保留并补测试、列入 §6。**
- 轮转是**按冷却的简单轮转**（从上次动作 +1 起找第一个冷却结束的），不是 PC 的 Action.ai 选招；Action.ai 返回 `n>=0` 只作为「允许攻击」，**不把 n 映射为选中动作**（纯 return `0/1` 也只 allow）。

## 5. 测试与验证

运行环境：工作区根 `F:\Project\IdeaProject\dnf-60-server`；Node v24.14.0。

| 验证项 | 命令（cwd） | 结果 |
|---|---|---|
| 类型检查 | `npx tsc --noEmit`（`web-client/`） | **exit 0** |
| t124 单元/回归/锚点（t129 后 **13/13**） | `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t124AiGate.test.ts`（`web-client/`） | **13/13 pass** |
| t124 引擎 tick | 同上 `tests/battle/t124EngineRotation.test.ts` | **1/1 pass** |
| t129 纯 return 引擎级（新增） | 同上 `tests/battle/t129PureReturnGate.test.ts` | **3/3 pass** |
| t125 待机朝向（既有） | 同上 `tests/battle/t125IdleFacing.test.ts` | **10/10 pass** |
| t88 朝向/时钟 | 同上 `tests/battle/t88-monster-facing.test.ts` | **6/6 pass** |
| t101 action 动画 | 同上 `tests/battle/t101ActMonsterAnis.test.ts` | **6/6 pass** |
| t102 攻速/冷却 | 同上 `tests/battle/t102-attack-speed.test.ts` | **6/6 pass** |
| t55 怪物行为 | 同上 `tests/battle/t55-monster.test.ts` | **7/7 pass** |
| battle 全量 | `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts`（`web-client/`） | **196/196 pass**（t124 +3、+3 新文件） |
| data-pvf 全量 | `node --experimental-transform-types --test tests/data-pvf/*.test.ts`（`web-client/`） | **183/183 pass** |
| physics 全量 | `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/*.test.ts`（`web-client/`） | **52/52 pass** |
| acceptance 全量 | `node --experimental-transform-types --import ./tests/acceptance/ts-resolve-hook.mjs --test tests/acceptance/*.test.ts`（`web-client/`） | **41/41 pass** |
| tests-integration | `node --experimental-transform-types --import ./tests-integration/ts-resolve-hook.mjs --test tests-integration/*.test.ts`（`web-client/`，须带 `./` 前缀） | **11/11 pass** |
| tests-protocol | `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test tests-protocol/*.test.ts`（`web-client/`） | **72/72 pass** |
| tests-protocol-ui | `node --experimental-transform-types --import ./tests-protocol-ui/ts-resolve-hook.mjs --test tests-protocol-ui/*.test.ts`（`web-client/`） | **32/32 pass** |
| baseline（`.mjs`） | `node --test tests/baseline/*.test.mjs`（`web-client/`） | **14/14 pass**（captain 10:48:48 已重建 tracked dist 为 `index-B5s1MVga.js`） |
| 未验证语义门禁 | `node web-client/scripts/audit/scan-unverified-semantics.mjs --out <temp> --quiet`（根；默认与 `--strict`） | **两次 exit 0**（t129 复跑） |
| 行为漂移门禁 | `node web-client/scripts/audit/scan-behavior-drift.mjs --out <temp> --quiet`（根；默认与 `--strict`） | **两次 exit 0**（t129 复跑） |
| 行为门禁 `--demo t48` | `node web-client/scripts/audit/scan-behavior-drift.mjs --demo t48 --out <temp> --quiet`（根） | **exit 2**（预期 demo 冲突） |
| 门禁自测 | `node --test web-client/scripts/audit/scan-unverified-semantics.test.mjs`（根） | **21/21 pass** |

- baseline（`tests/baseline/*.test.mjs`）：**14/14 pass**。captain 已于 2027-01-02 10:48:48 重建 tracked dist（`index-B5s1MVga.js` 783,105 B `9decf87341292848`、`index-CoKsg9pB.css`、`pvfWorker-198r-1f8.js`、`index.html` 引用入口），`dist-consistency` 已恢复通过。t124 交付时（10:12 快照）未重建 dist 的 `13/14` 是当时预期状态；**t129 未重建/覆盖 tracked dist**（仍为 `index-B5s1MVga.js` `9decf873…` 10:48:48；t129 只改 `aiParser.ts` 头注释、测试与报告）。
- 临时构建（t124 当时，最终代码，不覆盖 tracked dist）：`node node_modules/vite/bin/vite.js build --outDir "$env:TEMP\t124-dist-check" --emptyOutDir`（`web-client/`）→ **exit 0**，产物 `index-BAv_30z8.js` 783073 B（另 css 5040 B、pvfWorker 88440 B）；构建后 tracked `dist/` 三个文件名/字节/时间保持不变（当时为 `index-CxSgU7TF.js` 767644 B、08:38:39 等）。**t129 未执行 vite build**（只改头注释/测试/报告，不改产物；tracked dist 保持 captain 10:48:48 的 `index-B5s1MVga.js`）。

### 5.1 新增测试覆盖点（`t124AiGate.test.ts`）

1. `T124-PARSE-UNKNOWN`：真实 botticelli/chiefmong/foreman Action.ai → `ready=false`、eval `unknown`；imports/skillChecks/returns 诊断值正确。
2. `T124-PARSE-COOLTIME`：真实 mj（块注释剥离 + false 在前）/poisonhand/ozma（嵌套）/metacow → `ready=true`、按冷却 env 返回 8/-1、0/-1、6/7/-1、3/-1。
3. `T124-PARSE-ROBUST`：空/乱文本、无 `[ai pattern]` 块、缺分支、import、return str → 不抛且 unknown。
4. `T124-AI-PATH`：三怪真实 `aiPattern`（botticelli 因 hero `Action1.ai` 返回 null；chiefmong/foreman → `ai/Action.ai`）与合成一致/不一致/缺项。
5. `T124-SELECT-BOT`：botticelli 24 动作真实索引/冷却；首轮动作 0→索引 17；动作 0 冷却后动作 1（索引 1）；共享索引 1 的动作 2 在索引 1 冷却时被跳过选动作 3；连续 4 轮 → 动作 `[0,1,3,4]` / 索引 `[17,1,3,4]`；全部冷却 → `available:false`。
6. `T124-SELECT-CHIEF/FOREMAN`：chiefmong 3 动作（`[1,undefined,0]`）与 foreman 2 动作（无 SET ACTION → 动作序号）的轮转与冷却不可用分支。
7. `T124-SELECT-FALLBACK`：单动作 / 无 cooltime 数组 / 无冷却数组 / 无动作 / 索引全越界 / 冷却数值缺失或区间外 → `enabled:false` 或跳过（不得误攻）；`lastActionIndex` 越界取模不抛。
8. `T124-GATE`：`actionAiGate='veto'`、`actionAiGate:'allow'`、`attackUnavailable`；提供 `skillCooldownsMs` 时索引 17 冷却 0/4000（另一索引 1 为 0 时可攻击）；未提供数组/索引越界回退整体 `aiCooldownMs`；`attackActionIndexUsed` 透传。
9. `T123-STAY-FACING`：stay 保持 `facingLeft` 不转向；move/attack 发起按目标重算（左）。
10. `T124-ANCHOR`：引擎/monsterAi/index 全部接线锚点（轮转选择、独立冷却写回/递减、Action.ai 懒加载/门控、`[ai pattern]`、`aiParser` 导出），并确认 t102 四个锚点仍存在。
11. `T129-PURE-RETURN-PARSE`（t129 新增）：纯 `[return] -1 / 0 / 1` → `ready=true`、`skillChecks=[]`、`returns=[v]`、`unknownCount=0`；`evaluateActionAi` 直接返回常量且**不调用** `isSkillInCooltime`（envCalls=0）；含块注释旧 think 的纯 -1（rx78 形态）同样 ready；引擎门控锚点确认保留 `skillChecks.every(...)`、不额外限制 `skillChecks.length > 0`。
12. `T129-PURE-RETURN-GATE`（t129 新增）：纯 `[return] -1` → gate `'veto'` → `decideMonsterAction` 不发起攻击（近距留 stay）；纯 `0`/`1` → `'allow'` → 可发起攻击（`attackActionIndexUsed` 透传）；unknown 不传 gate；纯 `0`/`1` 在 `isSkillInCooltime=()=>true` 下仍返回常量（`skillChecks=[]` 不当作已检查冷却）。
13. `T129-UNKNOWN-THREE-ROTATE`（t129 新增）：botticelli/chiefmong/foreman 的 Action.ai 均 unknown（不求值/不 veto）；foreman 无 gate 时仍可发起；三怪 `selectMonsterAttackAction` 仍启用（bot 动作 0/索引 17、chief 0/1、foreman 0/0）。

`t124EngineRotation.test.ts`：用 PvfDungeonEngine 真实 `stepDungeon` 驱动两动作 action-only 怪（`cooltime [3500,1000]`、无 SET ACTION）：首 tick 发起动作 0；动作结束回 stay 写回 `skillCooldownsMs[0]`；60 tick 内轮转到动作 1（`attackIndex=1`、`lastAttackActionIndex=1`）；`Action.ai` 路径由 `[ai pattern]` 相对 `.mob` 解析为 `monster/t124/ai/action.ai` 并懒加载；真实 foreman Action.ai 判 `ready=false`（不门控）。

`t129PureReturnGate.test.ts`（t129 新增，3 项）：同一 PvfDungeonEngine 真实 `stepDungeon` harness（两动作、cooltime [3500,1000]、无 SET ACTION）把 Action.ai 文本换成纯 `[return]`：`T129-ENGINE-PURE-RETURN-VETO` 纯 -1 → 首 tick（加载前）发起动作 0；await 后 ready=true、skillChecks=[]；随后 240 tick 内 launches=0（已进行的动作 0 仍播完；结束写回 cds[0]=3500 被观察到）；`T129-ENGINE-PURE-RETURN-ALLOW` 纯 0/1 → allow → 加载后仍发起新攻击并轮转动作 0→动作 1；`T129-ENGINE-CONTROL-UNKNOWN` foreman 真实 unknown → 仍轮转（对照）。`t124EngineRotation.test.ts`（1 项）保持不变并继续通过。

## 6. 未完成 / 遗留（诚实边界）

1. **CE-07 未完成，仅最小子集**：只支持 `is the skill in cooltime()` 条件与 `[return] int`。其它 `.ai` 条件（`hp`、`is target in attack area()`、`check random()`、`is attack action enable()`、`last result`、`command`、`my state`/`target state`、`check use skill` 等）、`[import ai]`（不跟随）、`[return str]` 均 unknown；含任一 unknown 的整树**不做任何门控**（即使局部有 cooltime 判断）。真实 470 个 Action.ai 中 `ready` **58/470** = 29 个 cooltime 条件程序 + 29 个纯 `[return] int` 程序（26 个 -1、2 个 0、1 个 1）；412 个 unknown。**纯 `-1` 程序的 veto 是保留的 PVF 语义（t129 确认）**：38 个 mob 映射到纯 `-1` 程序（13 个带攻击动作，名单与判断见 §3.1）在 Action.ai 懒加载回填后不再发起新攻击；`kungfulizard`（16 动作）、`timerunner`、`rx78` 两台、`glig/*`、`goblin_serve*` 等是否在 PC 上同样永不攻击**未实证**（t3 仅为静态语义）；若未来 PC 实测有攻击行为，再改为仅 `skillChecks.length > 0` 才 gate（或数据驱动开关），并重跑 t102/t124/t125 回归。
2. **CNRDAIThink 条件枚举→字符串映射静态不可确认**（t3 §4.2）：`is the skill in cooltime()` 的语义按 PVF 语料推断（冷却中→true）为 provisional；`n` 被视为 `[cooltime]`/`[attack action]` 同索引（沿用 t102 `[SET ACTION]` 语义 [待证]）。未在 PC/EXE 层确认。
3. **三个指定样本的 Action.ai 均不门控**：botticelli（hp+import 且 hero 难度用 `Action1.ai`，`pick=null`）、chiefmong（enable/target area）、foreman（target area）都判 unknown。t124 对它们的实际效果仅是**多动作冷却轮转**（botticelli 24、chiefmong 3、foreman 2），不是 Action.ai 驱动选招。
4. **动作轮转是冷却近似，不是 PC 选招**：Action.ai 返回 `n≥0` 只 → allow（含纯 return `0/1`），不将 n 映射为动作/skill；纯 `-1` 只 → veto（不发起）。轮转按「上次动作 +1 起第一个冷却结束」循环，可能选到与 PC 不同的动作；无 SET ACTION 的动作以动作序号作为冷却索引是 provisional。`[SET ACTION] [ATTACK] n` 的语义（结束设置下一动作 / 攻击信息索引）仍是 t102 [待证]。
5. **攻击命中数据未随动作切换**：选中的 `[attack action]` 只改变动作动画（action-only 的 `attackActionAnis[actionIndex]`）、`attackIndex` 与每技能冷却；`.mob [attack info]` 首个非空 `.atk`（`m.attackAtkPath`）与 `monsterReachInput` 的 `.atk` hit info/reach 仍固定为首非空（t49 现状），不按选中动作的 `[attack info][attackIndex]` 切换。botticelli 多个动作为空 attack info、chiefmong 3 列全空——均未处理（任务已标注 chiefmong 空列遗留）。**风险**：轮转选中空 info 动作时仍可能按首个 `.atk` 的判定/伤害命中，后续应接 `[attack info]` 按索引消费（另列任务）。
6. **`[attack motion]` / 多动作口径（t129/R18-F2 更正）**：真实 PVF `monster/` 下 1134 个 `.mob` 中多动作（`attackActionPaths.length>1`）**387** 个、`attackMotionPaths` 非空 **460** 个，两者同时成立 **0** 个 → `hasAttackMotion` 分支在真实数据中未命中（保留作数据防御）；`sample.mob`/`sample2.mob` 实测 3 动作、`attackMotionPaths=[]`、`cooltimeMs=[0,0,0,0]`（t124 原文的「2 个 4 动作/4 motion 样本走 motion 优先、不启用轮转」已更正）。单动作 / 无 `[cooltime]` 数组怪也不启用轮转（回退 t102 整体 `aiCooldownMs`）。
7. **`skillCooldownsMs` 初值** = 与 `aiCooldownMs` 同一 profile 初值（默认 0）；未另造初始节奏。冷却在**攻击结束回 stay** 才写回（t102 时机）；PC 的冷却起点（施放开始 vs 结束）未确认。
8. **启用轮转后整体 `aiCooldownMs` 不再阻挡发起**（改由独立技能冷却门控）；整体值仍被每 tick 递减并写回，若后续有其它消费点需复核。与 t102 的「整体 `aiCooldownMs`」在未启用轮转的怪上完全兼容（t102 6/6 通过）。
9. **Action.ai 懒加载是异步的**：首次触发后要等 Promise 微任务回填 `actionAiProgram`；回填前该怪按无门控处理（与现状一致）。`[ai pattern]` 不一致的怪永远不读 Action.ai（不按 `activeDifficulty` 取 hero 等难度）。
10. **t123 stay 朝向**：`stay` 保持输入朝向只依据 captain 的 3 个 PC 实测样本；其它状态/转身情形待证（t88 6/6 通过，含 T88-AI 样本）。t122 的 `m.facingLeft` 渲染（现 L6364）保留。
11. **dist 状态（t129 更新）**：t124 交付时（10:12）tracked dist 未重建（当时 `index-CxSgU7TF.js` 08:38:39，baseline 13/14 为预期）；captain 已于 2027-01-02 10:48:48 重建 tracked dist 为 `index-B5s1MVga.js`（783,105 B、`9decf87341292848`）+ 新 `index.html`，baseline 恢复 **14/14**。**t129 不重建/不覆盖 tracked dist**（仍 `9decf873…` 10:48:48 未变；t129 仅改头注释/测试/报告，不跑 vite build）。
12. **未做**：PC 实机/截图对比（t124 只做代码、只读 PVF、单元与引擎 harness）；`.ai` 的 Event/DestinationSelect/MoveMethod 段；AI 难度映射；多动作 `[attack info]` 分索引；完整 CNRDAIThink 状态机；`[import ai]` 递归；纯 return `n>=0` 的动作/skill 号映射（当前只作为 allow/veto 判定，纯 `0/1` 不驱动选招）。
13. **t129 修复记录（R18-F1/F2/F3）**：见 §9 与 `docs/verify/t129-r18-fix.md`；t129 未改 `monsterAi.ts`/`dungeonEngine.ts` 行为，仅 `aiParser.ts` 头注释改 58 口径、本报告更正、测试新增（t124AiGate 10→13；新增 t129PureReturnGate 3 项引擎级）。

## 7. 复现与验证命令（cwd 已注明）

```powershell
# 根：F:\Project\IdeaProject\dnf-60-server
node web-client/scripts/audit/scan-unverified-semantics.mjs --out "$env:TEMP\t124-unverified-default.json" --quiet
node web-client/scripts/audit/scan-unverified-semantics.mjs --out "$env:TEMP\t124-unverified-strict.json" --strict --quiet
node web-client/scripts/audit/scan-behavior-drift.mjs --out "$env:TEMP\t124-behavior-default.json" --quiet
node web-client/scripts/audit/scan-behavior-drift.mjs --out "$env:TEMP\t124-behavior-strict.json" --strict --quiet
node --test web-client/scripts/audit/scan-unverified-semantics.test.mjs

# web-client
npx tsc --noEmit
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts
node --experimental-transform-types --test tests/data-pvf/*.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/*.test.ts
node --experimental-transform-types --import ./tests/acceptance/ts-resolve-hook.mjs --test tests/acceptance/*.test.ts
node --experimental-transform-types --import ./tests-integration/ts-resolve-hook.mjs --test tests-integration/*.test.ts
node --test tests/baseline/*.test.mjs   # 14/14（captain 10:48:48 重建 dist 后恢复；t129 未重建）
node node_modules/vite/bin/vite.js build --outDir "$env:TEMP\t124-dist-check" --emptyOutDir   # t124 当时仅临时目录；t129 未执行
node node_modules/vite/bin/vite.js build --outDir "$env:TEMP\t124-dist-check" --emptyOutDir
```

## 8. 相关既有证据（只读引用）

- 真实样本来源：`game-files/ch12/Script.pvf`（只读；`PvfReader` 文本 CP949 解码；`.ai` 原文见 `web-client/tests/data-pvf/fixtures/t124/`）。
- t102 冷却/攻速语义与测试锚点：`web-client/tests/battle/t102-attack-speed.test.ts`、`docs/verify/` 既有 t102 报告。
- t123 朝向口径：`docs/verify/pc-observed-behavior-part2-2027-01-02.md`（captain 提供；本报告不重述其全文）。
- t124 新测试：`web-client/tests/battle/t124AiGate.test.ts`、`web-client/tests/battle/t124EngineRotation.test.ts`。
- round-18 复审（R18-F1/F2/F3）：`docs/review/battle-feel/round-18.md`；t129 修复记录：`docs/verify/t129-r18-fix.md`。
- t129 新测试：`web-client/tests/battle/t129PureReturnGate.test.ts`。


## 9. t121 复审更正（round-18 / t129 R18-F1/F2/F3）

> round-18（`docs/review/battle-feel/round-18.md`，verdict=needs_revision）是对 t121（提示第四批）/t122/t124/t125 的复审；其中对 **t124** 的三项 finding 由 t129 修订，记录如下（「t121 复审」为该轮复审的名称，t121 本身未在本轮返工）。

| Finding | 严重度 | 原文问题 | t129 更正 |
|---|---|---|---|
| R18-F1 | medium | 报告只写「严格可求值 29 个」，未披露 `ready` 实为 **58/470**（29 cooltime + 29 纯 return：26 个 -1、2 个 0、1 个 1）；41 个 mob 映射纯 return（38 个 -1，其中 13 个带攻击动作）加载后被 veto；§1 与 §4.1 公式矛盾；无纯 return 测试；`aiParser.ts` 头注释只写 29 | §1/§3.1/§4.1/§4.2/§4.3/§4.4/§6 统一为 58/470 口径；披露 546 pick → 473 unknown + 41 纯 return（38 -1 → veto，13 个带攻击动作）+ 32 cooltime；§3.1 列 13 怪名单/判断；§4.4 增纯 return 行为变化；§6#1 增遗留；`aiParser.ts` 头注释改 58；`t124AiGate.test.ts` 增 3 项（10→13）；新增 `t129PureReturnGate.test.ts` 3 项（真实 tick 纯 -1 veto 后 240 tick launches=0；纯 0/1 allow 仍轮转；foreman unknown 对照）。**保留纯 -1 veto 行为**（理由见 §3.1 判断）。 |
| R18-F2 | low | 称多动作 387 个中带 `[attack motion]` 的 2 个（sample.mob/sample2.mob，各 4 动作/4 motion）走 motion 优先、不启用轮转 | 真实 `parseMobScript` 实测：`attackActionPaths` 各 **3**、`attackMotionPaths=[]`（空反引号被过滤）、`cooltimeMs=[0,0,0,0]`、索引全 undefined → `hasAttackMotion=false`，**不会**因 motion 优先禁用轮转；真实 `monster/` 下 387 多动作 × 460 motion 非空且两者交集 **0** → `hasAttackMotion` 分支真实数据未命中。§3.3/§4.3/§4.4/§6#6 已更正。 |
| R18-F3 | low | 写「1134 个 `.mob`」 | 全库 Script.pvf `.mob` 条目 **1135**（小写去重 1135；`monster/` 下 **1134** + `sample/monstersample.mob` 1 个）。§3.1/§3.3 已更正。 |

> 本轮 t129 不改产品行为（`monsterAi.ts` / `dungeonEngine.ts` 未动；`aiParser.ts` 仅头注释）；回归重跑见 `docs/verify/t129-r18-fix.md`：battle 196/196、data-pvf 183/183、physics 52/52、acceptance 41/41、tests-integration 11/11、protocol 72/72、protocol-ui 32/32、baseline 14/14、两道门禁默认/--strict 均 exit 0、demo t48 exit 2、自检 21/21；tracked dist `index-B5s1MVga.js`（9decf873… 783,105 B 10:48:48）未变。t124 报告 §7 中「13/14；dist 未重建」是 t124 当时快照说明，已在本轮更正/更新。