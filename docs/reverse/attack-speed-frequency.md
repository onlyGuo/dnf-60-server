# A12 攻击速度 / 攻击频次逆向与 Web 对照（t95）

> 任务：t95 · 用户 2027-01-02 03:43 实机反馈「玩家和怪物攻击速度频次不对」。
> 样本：`analysis/ida/DNF.exe`（53,784,576 B，MD5 `1282906EC35AB73BFAF7BADCB999AFB5`）、`game-files/ch12/Script.pvf`（205,111 条）、`web-client/src`（只读）。
> 本轮未改产品源码/测试/dist；新增文件仅在 `docs/reverse/attack-speed-frequency.md` 与 `docs/verify/t95*`（IDA 探测脚本与伪代码导出；`DNF.exe.i64` 副本在 `%TEMP%/t95/db`，不进仓库）。
> **确定度标记**：`[IDA]` = Hex-Rays 反编译/机器码证据；`[PVF]` = 真实 `Script.pvf` 原文与注释；`[TS]` = 当前 Web 源码行号；`[待证]` = 推断或尚未定位消费点；`[provisional]` = 现有 Web 明确标注非 PC 事实的口径，**不当作 PC 事实引用**。

---

## 0. 结论速览（先看）

| # | 结论 | 证据等级 | 关键依据 |
|---:|---|---|---|
| 1 | `.chr` 与 `.mob` 的 `[attack speed]` 都是**同一 CCharacterData 字段对**（第一值 `+0x63C`、第二值 `+0x644`，CSafeInt 原值，无 /1000、无 ×10）；`[cast speed]` → `+0x64C/+0x654` | `[IDA]` 高 | t74 已证 `sub_AD6650` `0xAD6D60–0xAD6DB1`；本轮复看 `AD6650` 反编译与 `sub_ADBB30` 的 `lea [edi+63C]; call E8B9C0` 读取点 |
| 2 | PVF 对 `[attack speed]` 的语义注释明确：**「1000 即 100%。以 % 为单位调节该动画整体的速度」**（`1000이 100%. 해당 애니메이션 전체의 속도를 자체를 % 단위로 조절.`）；`[cast speed]` 对怪物「除 Borodin 外无意义」 | `[PVF]` 高 | `monster/act8/botticelli/botticelli.mob` 等 `.mob` 匿名注释（与 `.chr` 同字段组） |
| 3 | **EXE 内「攻速 → 动画帧时长」的最终消费点未定位**：`+0x63C` 只有 getter `sub_45D030`（`return *(this+399)`，7 B）、loadChr 写入、两个 vtable 槽耦合点（反编译后分别是 UI 选取逻辑 `sub_6DDC10` 与字符串解析 `sub_B23D80`，并非攻速缩放）；真正按 `attackSpeed/1000` 缩放帧 delay 或动画时钟的函数没有静态证据 | `[IDA]`（定位）/`[待证]`（公式） | `docs/verify/t95/pseudo_sub_45D030.c`、`pseudo_sub_6DDC10.c`、`pseudo_sub_B23D80.c`、`pseudo_sub_4FC830.c` |
| 4 | 由 #2 的 PVF 语义可推：**PC 的 `[attack speed]` 作用在「动画整体速度」上**（播放速度 = attackSpeed/1000，帧时长按 `1/scale` 拉长），而不是只作用于冷却或 AI 节拍。当前 TS 玩家用「时长 ÷ (attackSpeed/1000)」方向与注释一致；**怪物 legacy「不除 scale」与此注释相悖** | `[PVF]` 高 / `[待证]`（EXE 消费点） | `.mob` 注释 + TS `battleTiming.ts:51-73,155`、`monsterAi.ts:517-537` |
| 5 | **goblin（attack speed 400=40%）在 TS legacy 下动画按 100% 播 → 相对 PVF 语义快约 2.5×**：真实 `.ani` total 520 ms / 首 0x0F 帧起点（windup）240 ms；按 400‰ 缩放应为 **1300 ms / 600 ms** | `[PVF]` 高 + 算术 | `monster/goblin/animation_goblin2/attack1.ani` 帧 `[80,80,80,80,200]`，第 3 帧起有 0x0F 框（`ani_parser.py` 实测）；`goblin.mob` `[attack speed] 400 400` |
| 6 | **怪物 `[cooltime]` 在 TS 完全未消费**（只解析进 `cooltimeMs` 并传入 `MonsterCaps`，`decideMonsterAction`/`dungeonEngine` 均未用）。botticelli 23 段攻击（`[attack action]`/`[attack info]`/`[cooltime]` 按 0..23 一一对齐）的每招冷却（如 index 1/2/3 = 3000 ms，0/4 = 30000 ms，7 = 20000 ms，8..14 = 1000 ms）全部丢失；chiefmong 3 个动作 cooltime 各 500 ms 亦丢失 | `[PVF]` 高 + `[TS]` 高 | `botticelli.mob` `[cooltime]` 块、`chiefmong.mob`；`monsterAi.ts:24,165,303`、`dungeonEngine.ts:1393,5247` 无消费者 |
| 7 | **`.mob [attack action]`（`.act` 动作脚本）TS 完全未解析**。botticelli/chiefmong 没有 `[attack motion]`（`.ani`），攻击时长/行为由 `.act` 的 `[BASE ANI]` + `[BEHAVIOR][CASTING]` 决定（botticelli `tongbae.act`：`[BASE ANI] ../Animation/Tongbae.ani`、`[CASTING] 1330 1`、`[SET ACTION] [ATTACK] 17 [NOW]`） | `[PVF]` 高 + `[TS]` 高（`mobParser.ts` 无 `attack action` 分支） | `botticelli/action/tongbae.act` 原文；`mobParser.ts:80,313` 只解析 `[attack motion]` |
| 8 | 怪物若无 `[attack motion]` 且无 `.ani` 缓存，TS 回退 **windup 220 / total 520 ms**，冷却回退 **1500 ms × (0.75+rand×0.35)**（1125–1650 ms）。这些数字是旧 Web 常量，非 PC 证据（源码自标 provisional）；对 botticelli/chiefmong 等 `.act` 怪等于用错误时序 | `[TS]`（provisional） | `combat.ts:54,57-60`；`monsterAi.ts:525-567,636-638` |
| 9 | **玩家攻速来源缺口**：服务端 `0:2` 属性包 attackSpeed 只取 `.chr [initial value]` 的 `init[14]`（`JobStats.attackSpeed10 = init[14]*10`，写入偏移 70），仅可选叠加 `ch.kv 'stoneBonus'/'equipBonus'` 的同键值；**常规装备的 `[attack speed]` 加成没有进入该属性包**（装备加成目前未写入 equipBonus 路径）。玩家穿攻速装时 Web 仍按职业初值（剑士 850、枪手/格斗 950、法师/盗贼 1000）缩放 | `[IDA]`+`[Java]` 高 / `[TS]` 高 | `JobStats.java:129,149,181`；`charstats.js:20-60`；`a12Client.ts:1225`、`main.ts:1012`；`swordman.chr [attack speed] 850.0` |
| 10 | **连段窗口/可再攻击时点是 Web 自造**：`normal_shot` 按住期间 `phaseMs >= 165`（缩放后时钟，即基时长 165 ms 处）即可再发下一段；`comboResetMs = ceil(动作墙钟时长 + 250ms 容差)`。PC 的「下一段输入时机 / 连段窗口」本轮未定位 | `[TS]` + `[待证]` | `dungeonEngine.ts:1948-1957,2399-2407`；`battleTiming.ts:416-428` |
| 11 | **枪手 `.ani` 的 10000 ms 帧被 TS 当哨兵帧剔除**（`ANI_HOLD_FRAME_SENTINEL_MS=5000`）：`gunner attack1.ani` 帧延时 `[100,100,10000]` → TS 动作基时长 200 ms；`attack2.ani` `[100,200,50,50,50,50,10000]` → 500 ms；`attack1shootdown.ani` `[10000,50,50,10000]` → 100 ms。PC 对该帧语义未定位 | `[PVF]` 高 + `[TS]` provisional | `battleTiming.ts:34-35,87-99`；真实 `.ani` 帧延时解析 |
| 12 | `.ai` 冷却门控大量出现 `is the skill in cooltime()`（3946 次）与 `Action.ai` 返回动作号；这是 PC 决定「能否再次出招」的脚本级证据。TS 未接 `.ai`（t66/A-14 撤销 thinkTerm 节拍后改为每 tick 直接 decide） | `[PVF]` 高（语料）/`[待证]`（CNRDAIThink 实现） | `docs/reverse/monster-dungeon-ai.md §3.2`；`dungeonEngine.ts:5141-5160`（t66/A-14 注释） |

**用户感受「频次不对」的根因排序（判断）**

1. **怪物（最强根因）**：TS 的 legacy 策略把 `.mob [attack speed]` 当诊断值、动作/冷却均不除 scale → 低速怪（goblin 400 等 67 只）动画与命中相对 PC 语义快约 2.5×；高速怪（≥1000）反而偏慢。（`[PVF]` 注释 + `[TS]`；消费点 `[待证]`）
2. **怪物（次强）**：`[cooltime]` 未消费 + `.act` 未解析 → botticelli（23 段）、chiefmong（3 段）、foreman 等新式怪用「attackDelay 缺省 1500×jitter + 220/520 回退」代替每招专属冷却与 `.act` 时长，出招频率与技能轮转都不对。（`[PVF]` + `[TS]`）
3. **怪物（叠加）**：冷却 jitter「0.75+rand×0.35」、初始 `aiCooldownMs = 650+(i%4)*260`（dungeonEngine:1436）都是 Web 自造随机/常数，使攻击间隔抖动而非 PC 的固定 cooltime/attack delay。
4. **玩家（中等）**：攻速来源缺装备加成（#9），穿攻速装时 Web 的攻速不涨；连段提前可再攻击阈值 165 ms 与 250 ms 容差为自造（#10），会让普攻节奏偏快；服务端若只发初值，攻速高的角色不会更快。
5. **玩家（待证）**：`÷scale` 方向符合 PVF 注释，但 PC 是否线性按 `1000/attackSpeed` 缩放整段动画、或对帧采样有额外规则（如只缩后摇/不缩攻击帧）未定位，不能保证绝对时长一致。

---

## 1. 数据来源与复现

- **IDA**：`analysis/ida/DNF.exe.i64` 已分析库；本轮把 `DNF.exe.i64` 复制到 `%TEMP%/t95/db/`，用 `ida.exe -A -S docs/verify/t95_probe1.py|t95_probe2.py` 批处理反编译；伪代码导出在 `docs/verify/t95/pseudo_*.c`，结果 JSON `probe1.json/probe2.json`。
  - MCP 路径：旧 `uv.exe`/`uvx.exe` 路径（`C:\Users\86462\AppData\Local\hermes\bin`）已不存在；`WindowsApps` 下 uv 直接启动被拒；`uv` 缓存 venv `C:\Users\86462\AppData\Local\uv\cache\archive-v0\pg4cI85dAf7M_3jw\Scripts\python.exe` 含 `mcp`，但 `ida-mcp` 开库后 worker 退出（见 `docs/verify/t95_mcp.py`）。最终使用 `ida.exe -A -S` 批处理（t2 已验证可行）。
- **PVF**：`web-client/tools/pvf_reader.py` + `ani_parser.py`（只读）读取 `game-files/ch12/Script.pvf`；`.mob`/`.chr`/`.ani`/`.act` 原文均直接解码输出。
- **TS**：只读 `battleTiming.ts`、`data-pvf/monsterAi.ts`、`data-pvf/combat.ts`、`dungeonEngine.ts`、`a12Client.ts`、`main.ts`、`pvfCatalog.ts`、`data-pvf/mobParser.ts`；服务端只读 `JobStats.java`、`scripts-ch12/lib/charstats.js`。
- **既有结论**：`docs/reverse/motion-physics.md`（t1：帧/受击/判定框时点）、`docs/reverse/monster-dungeon-ai.md`（t3：`.mob` 字段表、AI 状态机）、`analysis/ida/t74_move_speed/README.md`（t74：`[attack speed]` 写入 `+0x63C/+0x644`）、`docs/reverse/combat-skill-damage.md`（t2：`.atk`/`.skl`）。

---

## 2. 玩家攻击速度

### 2.1 数据：`.chr [attack speed]` / `[cast speed]`（PVF 实际值）

| 职业 `.chr` | `[attack speed]` | `[cast speed]` | `[move speed]` | `[hit recovery]` | `[jump power]` | 普攻 atk 数 |
|---|---:|---:|---:|---:|---:|---:|
| `character/swordman/swordman.chr` | **850.0** | 700.0 | 850.0 | 600.0 | 430.0 | 3（Attack1..3.atk） |
| `character/fighter/fighter.chr` | 950.0 | 1000.0 | 910.0 | 600.0 | 470.0 | 4 |
| `character/fighter/atfighter.chr` | 950.0 | 700.0 | 880.0 | 600.0 | 470.0 | 4（ATAttackInfo） |
| `character/gunner/gunner.chr` | 950.0 | 800.0 | 820.0 | 600.0 | 490.0 | 2 |
| `character/gunner/atgunner.chr` | 950.0 | 800.0 | 850.0 | 550.0 | 440.0 | 2（ATAttackInfo） |
| `character/mage/mage.chr` | 1000.0 | 1000.0 | 800.0 | 500.0 | 350.0 | 3 |
| `character/priest/priest.chr` | 950.0 | 1000.0 | 780.0 | 500.0 | 500.0 | 4 |
| `character/thief/thief.chr` | 1000.0 | 1000.0 | 960.0 | 600.0 | 465.0 | 4 |

**高**（`Script.pvf` 原文；`character/*.chr` 8 个职业文件全部读取）。

### 2.2 PC 存储与读取（IDA）

- `.chr` 与 `.mob` 共用 `CCharacter::loadChr`（`sub_AD6650`，0xAD6650）：
  - `[attack speed]` 两个值 → `CCharacterData +0x63C` / `+0x644`（CSafeInt，`sub_4066A0` 写入；原值、无缩放）。证据：`0xAD6D60–0xAD6DB1`（`analysis/ida/00AD6650_CCharacter_loadChr.c`、t74 `README.md §1` 的 `0xAD6D60` 反汇编摘录）。
  - `[cast speed]` → `+0x64C` / `+0x654`（同组，`0xAD6E36` 附近 `lea ecx,[esi+64C]; call 4066a0`）。
  - 这是 **CCharacterData 属性对**，`.mob` 的 `[attack speed] 400 400`（goblin）与 `.chr` 的 `850.0` 同字段组；与 `[move speed]`（`+0x62C/+0x634`）并列，unit 不同（move speed 为 px/s，attack/cast speed 注释 1000=100%）。
- **getter 候选**：`sub_45D030`（0x45D030，7 字节）：`int __thiscall sub_45D030(_DWORD *this) { return *(this + 399); }` → 读 `this+0x63C`，无 CSafeInt 解码。`docs/verify/t95/pseudo_sub_45D030.c`。
- `sub_4FC830`（CCharacter vtable `0x12011F4` 槽 `+0x2B0` 引用，`0x12014A4`）内 `v28 > 0 && (int)*(this+399) <= 0` 时把 `a2` 的 vtable+68 返回值赋给 `*(this+399)`，并写 `*((_WORD*)this+800..803)`、`GetLocalTime(this+402)`。这**不像**攻速缩放消费（没有除/乘 `flt_10C4BB8`/`1000`），更像某对象缓存字段的懒初始化；本轮记为线索，**不作攻速公式证据**。
- 搜索 `0x63C/0x644` 的代码引用（`docs/verify/t95_cap_attrrefs.py`）：除 loadChr/构造器/拷贝外，读取点集中在 `sub_ADBB30`（`lea ebx,[edi+63C]; call sub_E8B9C0`，`.mob`/`.chr` dump 函数）、`sub_B09060`、`sub_4FC830`、`sub_45D030` 与若干 `sub_xxx` 中含同名偏移的其他类对象。**没有**任何一处对 `+0x63C` 或 `+0x644` 的值做 `/1000` 或乘法的指令组合被确认。
- **攻速→动画帧时长消费点：未定位**（`[待证]`）。`flt_10C4BB8 = 0.001`（千分比→倍率）在 `setMoveDir`（0x505580）等 188 处被引用，但与之配对的动画帧 delay 缩放函数未在静态中捕获。若无 `.tvmp` 内实际消费，则只能在动态采样（t4）中确定（见 §7）。

### 2.3 玩家动画基时长（`.ani` 实测）

| 动作 | `.ani` | 帧数 | delay 列表 / 总时长 | 攻击框 |
|---|---|---|---|---|
| 剑士 attack1 | `character/swordman/animation/attack1.ani` | 10 | 9×50 + 150 = **600 ms** | 无 0x0F（仅 0x0E 受击框） |
| 剑士 attack2 | `attack2.ani` | 11 | 10×50 + 150 = **650 ms** | 无 |
| 剑士 attack3 | `attack3.ani` | 9 | 8×50 + 150 = **550 ms** | 帧 2、3（w 179/137） |
| 枪手 attack1 | `character/gunner/animation/attack1.ani` | 3 | `[100,100,10000]` 总 10200 | —（10000 ms 帧为保持帧） |
| 枪手 attack2 | `character/gunner/animation/attack2.ani` | 7 | `[100,200,50,50,50,50,10000]` 总 10500 | — |
| 枪手 attack1shootdown | `character/gunner/animation/attack1shootdown.ani` | 4 | `[10000,50,50,10000]` 总 20100 | — |
| 格斗 attack1 / attack2 | `character/fighter/animation/attack{1,2}.ani` | 2 / 4 | `[100,300]`=400 / `[80,80,80,240]`=480 | — |

**高**（真实 PVF `.ani` 逐帧解析；`ani_parser.py` 与 `docs/reverse/combat-skill-damage.md §4.2` 同法）。

> TS `aniActionDurationMs` 把 `delay ≥ 5000` 的帧排除为哨兵（`battleTiming.ts:34-35,87-99`）：对上述枪手三段恰好得到 200/500/100 ms、「指令注释」写作枪手 200/500/100。**PC 对 10000ms 帧的真实语义未定位**（可能为「等待/保持」，也可能是动画文本的标准占位），此剔除为 `[provisional]`。

### 2.4 当前 TS 玩家攻速实现（只读）

- `resolvePlayerSpeedScale(attr, 'attack'|'cast')`：`scale = attr / 1000`（`battleTiming.ts:51-66`；`PLAYER_SPEED_PERMILLE_BASE=1000`）。缺失/非法 → 1000（scale=1）并告警。
- `scaledDurationMs(baseMs, scale)`：`Math.round(baseMs / scale)`（`battleTiming.ts:69-73`）；`scaledStepMs(dt, scale) = dt * scale`（`:75-79`）。
- `resolveBasicAttackTiming`：`baseMs = aniActionDurationMs(ani)`（真实 `.ani` 非哨兵帧），否则 `BASIC_ATTACK_FALLBACK_MS`（剑士 240 / 冲刺 320，旧 web 值 provisional，`battleTiming.ts:22-32,131-165`）；`durationMs = scaledDurationMs(baseMs, speed.scale)`。
- `resolveSkillActionTiming`：`[casting time]` 存在 → 读条墙钟 `castMs = round(casting / castScale)`，`actionScale = castScale`；否则 `actionScale = attackScale`（`battleTiming.ts:219-236`）。
- `dungeonEngine.performNormalAttack`：`comboTiming = basicAttackTiming(...)`，`activeAction.maxHoldMs = comboTiming.baseMs`，`actionScale = comboTiming.attackScale`（`dungeonEngine.ts:2174-2184,2399-2425`）；`stepActiveSkillAction` 用 `phaseMs += scaledStepMs(dtMs, actionScale)`，到 `phaseMs >= maxHoldMs` 结束（`:3365-3460`）→ **墙钟动作时长 = baseMs / scale**，与注释「时长 ÷ scale」一致（等价实现，并非双算）。
- 再攻击条件：`KeyX` 仅在 `!activeAction || (activeAction.kind === 'normal_shot' && activeAction.phaseMs >= 165)` 时触发 `performNormalAttack`（`dungeonEngine.ts:1948-1954`）；`phaseMs` 是缩放后时钟 → 等价于**基时长 165 ms 处即可再发下一段**（剑士 850‰ 下墙钟约 194 ms）。
- `comboResetMs = resolveComboWindowMs(durationMs)` = `ceil(durationMs + 250)`（`dungeonEngine.ts:2402-2407`；`battleTiming.ts:416-428`）；`comboResetMs` 按**墙钟 dt** 递减（`dungeonEngine.ts:1800-1802`），到期 `comboStep = 0`。
- 服务端下发的 `selfAttackSpeed`：`a12Client.ts:1225` `dv.getInt16(70,true)/10`；`main.ts:1012` 仅在 `>0` 时覆盖（`selfAttackSpeed` 初值 0 → 由 boot 回退 1000 并告警）。`JobStats.java:129,149,181`：`attackSpeed10 = (int)(init[14]*10)`，`statBlob` 偏移 70 写 `attackSpeed10`；`charstats.js:57-66` 叠加 `extraBonus`（`stoneBonus`/`equipBonus` 同键千分比×10 定点）；**常规装备加成没有输入到 equipBonus**（`charstats.js:20-31` 注释「装备加成预留：后续装备脚本可在 ch.kv 'equipBonus' 中写入…」）。→ 当前 Web 玩家攻速恒为职业初值（剑士 850）加可选 buff/kv；PC 的装备 `[attack speed]` 经 `sub_A99C90` 属性表加成，Web 未接。
- **剑士 850‰ 数值示例**（TS 现口径）：attack1 `600/0.85=706 ms`、attack2 `650/0.85=765 ms`、attack3 `550/0.85=647 ms`；`comboResetMs` = 956 / 1015 / 897 ms；可再攻击阈值 = 基时长 165 ms（墙钟 194 ms）。
- **若以 1000‰（100%）不缩放**：600 / 650 / 550 ms。差异 15%（850 基线本身意味着 PC 剑士比 1000‰ 慢约 17.6%，这是 `.chr` 数据，不是 bug）。

### 2.5 玩家侧差异清单

| 项 | PC（证据/推断） | TS 现在 | 判定 |
|---|---|---|---|
| 攻速单位 | `.chr [attack speed]` 千分比（1000=100%），`[PVF]` 注释 + 字段 `+0x63C/+0x644` `[IDA]` | `attr/1000`（`battleTiming.ts:16,53`） | 一致（高） |
| 攻速来源 | `.chr` 初值 + 装备/称号 `attack speed` 属性（`sub_A99C90` 属性表有 `attack speed` 键；PvP/装备） `[PVF]` | 只取服务端 `0:2` 包 offset70；服务端只发初值 + 可选 kv | **缺口**（装备攻速不涨） |
| 动作时长公式 | `[待证]`：PVF 注释指向「动画整体速度百分比」→ 播放速度=attackSpeed/1000，时长∝1/scale | 基时长 = `.ani` 非哨兵总时长；墙钟 = base/scale（时钟×scale） | 方向符合注释；绝对时长待证 |
| 可再攻击时机 | `[待证]`（未定位帧级/状态级窗口） | `normal_shot && phaseMs >= 165`，即基时长 165 ms 处可再接 | **自造**，可能偏快 |
| 连段窗口 | `[待证]` | `comboResetMs = 动作墙钟时长 + 250 ms`（墙钟递减） | **自造容差** |
| 技能读条 | `.skl [casting time]`（t2 §3.1：走公共 `LABEL_175`，落点待核） | `casting / castScale`，读条期间冻结动作时钟（`dungeonEngine.ts:3377-3428`） | `[provisional]`（t49 自标） |
| 技能动作 | `.ani` 帧 + `.skl` | 动作时钟按 attackScale | 与玩家普攻同口径 |
| 技能冷却 | `.skl [cool time]` 毫秒；`[weapon skill info]` 物理/魔法冷却倍率；`[skill command advantage]` 每 0.1% 递减（t2 §3.3） | 读 `cdValuesMs` / 缺省 2400；未按攻速缩放（动作/冷却分离） | 方向合理（攻速只影响动作）；系数与递减未完全接 |
| 枪手 10000ms 帧 | `[待证]` | 当哨兵剔除（base 200/500/100） | `[provisional]` |
| 攻速/施放缺失 | — | 回退 1000 并告警 | `[provisional]`（合理） |

---

## 3. 怪物攻击速度与攻击频次

### 3.1 数据入口（`.mob`，全部 `[PVF]` 高）

| 字段 | 出现 | 语义（PVF 注释/证据） | 样本 |
|---|---:|---|---|
| `[attack speed]` | 1,135 | 「1000이 100%. 해당 애니메이션 전체의 속도를 자체를 % 단위로 조절.」= **1000 为 100%，以 % 调节该动画整体的速度** | goblin `400 400`；botticelli `1000 1000`；chiefmong `850 850`；foreman_gonlinitem `800 800`（t74 分布：1000×254、500×164、800×142、700×122、600×112、400×67） |
| `[cast speed]` | 888 | 同单位；注释「몬스터의 경우에는 보로딘 외에는 의미 없음」= 怪物除 Borodin 外无意义 | botticelli `1000 1000`；chiefmong `900 900`；goblin `700 790` |
| `[attack delay]` | 517 | 旧式攻击间隔（ms）；原值写 `+?`，t3 未定位字段偏移 | goblin `1500`；foreman `1000`；botticelli/chiefmong **无**（TT 缺失走 fallback 1500×jitter） |
| `[cooltime]` | 664 | 每行一个 ms，与 `[attack action]`/`[attack info]` 按同一索引一一对应（每招专属冷却） | botticelli 23 行：`30000/3000/3000/3000/30000/4000/4000/20000/1000/1000/1000/1000/1000/1000/1000/6000/17000/4000/6000/1000/4000/1000/9000000/30000`；chiefmong 3 行各 `500`；foreman `3500 1000` |
| `[attack motion]` | 466 | `.ani` 路径列表（动作动画；goblin 有 `Animation_Goblin2/Attack1.ani` + `Stay.ani`，只取第一项作为攻击时序） | goblin 有；botticelli/chiefmong **无** |
| `[attack action]` | 493 | `.act` 动作脚本路径列表（按动作号索引） | botticelli 24 行（0..23，`Action/Tongbae.act`…）；chiefmong 3 行（`Attack_0/Attack_1/Teleport`）；goblin 无 |
| `[attack info]` | 1,117 | `.atk` 列表，与 `[attack action]`/`[cooltime]` 同索引（空行=该动作无直接 atk） | botticelli 24 行（1=BodyAttack.atk、2=SlapUp.atk…）；chiefmong 全空（召唤/传送类） |
| `[think term]` | 648 | AI 思考周期（ms）；中位 500 | botticelli `200`；chiefmong `500`；goblin 无（旧式） |
| `[destination change term]` | 647 | 目的地重选周期（ms） | botticelli `1000`；chiefmong `500` |
| `[intelligence]` | 289 | 攻击概率/移动概率/计算周期 ms | chiefmong `70 70 3000` |
| `[warlike]` / `[vision]`/`[sight]` | 893 / 594/539 | 好战度、视野；旧式怪有 `[sight]` 无 `[ai pattern]` | goblin `warlike 60`, `sight 300`；botticelli `warlike 80`, `vision 1000` |

`.act` 动作脚本（新增证据，`[PVF]` 高）——`monster/act8/botticelli/action/tongbae.act` 原文节选：

```
[MOTION]
    [BASE ANI] `../Animation/Tongbae.ani`
    [SUB ANI]
        `../Animation/TyphoonDust1.ani` 0 -10
        `../Animation/TyphoonDust3.ani` 0 0
        ...
    [/SUB ANI]
    [SPEECH] <07::Turtlek_16> 1 100 [/SPEECH]
    [SOUND] `VOTI_SKILL_06_1` 0 ; `VOTI_TONGBAE_GET` 1 [/SOUND]
[/MOTION]
[TRIGGER]//0
    [FRAME] 0 0
    [DO BEHAVIOR] [ME] 0
[/TRIGGER]
[BEHAVIOR]
    [CASTING] 1330 1
[/BEHAVIOR]
[BEHAVIOR]
    [SET ACTION] [ATTACK] 17 [NOW]
[/BEHAVIOR]
```

→ 一个动作 = 一个 `[BASE ANI]` 动画 + 若干触发/行为（`[FRAME]` 触发、`[CASTING]` 施放/动作时长参数、`[SET ACTION] [ATTACK] 17` 指定攻击编号=对应 `[attack info]`/`[cooltime]` 索引）。**这是 botticelli/chiefmong 等没有 `[attack motion]` 的怪的攻击动作与时长来源**。

### 3.2 攻击动画帧时序与攻击框（实测）

| 怪物 | 动画 | 帧数 | 逐帧 delay (ms) | 总时长 | 0x0F 攻击框帧（索引/延时） | 首个框起点（=windup 候选） |
|---|---|---:|---|---:|---|---:|
| goblin | `monster/goblin/animation_goblin2/attack1.ani` | 5 | `[80,80,80,80,200]` | 520 | 帧 3 / 80（`atk=True`） | **240** |
| botticelli | `monster/act8/botticelli/animation/bodyattack.ani`（index 1） | 4 | `[100,100,150,600]` | 950 | 帧 2 / 150 | **200** |
| botticelli | `animation/slapup.ani`（index 2） | 7 | `[400,40,40,40,40,80,200]` | 840 | 帧 1..5 | **400** |
| botticelli | `animation/kick.ani`（index 5） | 7 | `[100,100,200,100,100,100,100]` | 800 | 帧 1,2,5,6 / 100,200,100,100 | **100** |
| botticelli | `animation/turn.ani`、`animation/tongbae.ani`（index 8/10/11/12/13/17） | — | — | — | `ani_parser` 报错（未知框 tag `0xFFC8`/`0xFFD6`，为该类 `.ani` 的压缩/特殊结构）；未解析 | — |
| chiefmong | `monster/act8/chiefmong/animation/attack_0.ani` / `attack_1.ani` / `teleport.ani` | — | — | — | `ani_parser` 报错（`unknown prop tag 0xC8FF`，特殊结构）；未解析 | — |

**高**（PVF 原文 → `parse_ani`）。`ani_parser` 对 botticelli `turn/tongbae` 与 chiefmong 的 `.ani` 报「Unexpected box tag / unknown prop tag」——这属于解析器对特殊 `.ani` 变体（tag `0xFFC8/0xD6/0xC8FF`）未覆盖，需补（也可能这些动画没有 0x0F 框，攻击走 `.act` 的 `[CASTING]`/`[TRIGGER]`）。**待证**。

### 3.3 当前 TS 怪物时序实现（只读）

- `resolveMonsterProgression`（`monsterAi.ts:258-309`）：`attackSpeedScale = attackSpeed / 1000`（`mob [attack speed]`，缺省回退 `ext:monster.attackSpeed.missingPermille=1000`）；`attackDelayMs = mob.attackDelayMs` 否则 `monster.rhythm.attackDelayFallbackMs=1500`；`cooltimeMs` 原样复制（**之后没有被任何决策读取**）；`thinkTermMs/destinationChangeTermMs` 同样复制。
- `decideMonsterAction`（`monsterAi.ts:517-567,619-650,652-745`）：
  - **legacy 策略（默认）**：`attackSpeedScalePolicy = 'legacy'` → `scaleMs(base) = round(base)`，**不除 scale**；`attackSpeedScale` 仅诊断输出（`attackSpeedScaleApplied=false`）。仅当 profile `monster.attackSpeed.scalePolicy='divide'` 时才 `round(base / scale)`（t48 旧口径，被注释自认为未实证，`warnings` 里仍称 provisional）。
  - `attackAni` 存在 → `baseTotalMs = ani.totalDurationMs`（非哨兵帧累加），`baseWindupMs = ani.hitFrameStartMs`（首个 0x0F 帧起点，`dungeonEngine.monsterAttackAniInput` 只取 `attackMotionPaths[0]`）；无 `hitFrameStartMs` → `total/2`；无 `attackAni` → 回退 220/520。
  - 攻击中：`elapsed = stateMs + dt`；`hitPoint = !attackDidHit && elapsed >= windupMs`（只命中一次）；`elapsed >= totalMs` → 回 `stay`，`nextAiCooldownMs = (divide ? attackDelayMs/scale : attackDelayMs) * (jMin + draw*jRange)` = `× (0.75 + rand×0.35)`。
  - `stay/move`：仅当 `absDx <= reachPx && absDy <= attackVerticalTolerancePx && nextAiCooldownMs <= 0` 才发起攻击（`:662-665`）。
  - `nextAiCooldownMs = max(0, s.aiCooldownMs - dtMs)`（`:659`）；初始 `aiCooldownMs = 650 + (i % 4) * 260`（`dungeonEngine.ts:1436`，与 `MonsterState` 字段；这是硬编码，不是 `.mob` 数据）。
- `dungeonEngine.stepMonsters`（`dungeonEngine.ts:4886-5160`）：攻击态用 `decideMonsterAction`（`stateMs: m.stateMs - dtMs` 传上一 tick 状态），命中时构造攻击盒（`mobAttackBoxAt` 单侧前伸、Y 半深同源），落地/死亡等略；`nextAiCooldownMs` 回写 `m.aiCooldownMs`；攻击结束回 `stay`。
- **未接入**：`.ai`（`think` 树、`is the skill in cooltime()`、`Action.ai` 返回动作号）、`.mob [cooltime]`、`.mob [attack action]`/`.act`、`[attack kind]`、`[intelligence]`、`[think term]`/`[destination change term]` 节拍（t66/A-14 撤销占位）；`takeDamage` 时 `m.aiCooldownMs = max(aiCooldownMs, hit.delayMs)`（`:4882`）为 Web 自造（受击后延迟再攻击）。

### 3.4 怪物数值示例（PC 数据 + TS 现口径对照）

| 怪物 | `.mob [attack speed]` | 攻击动画（ani 实测） | PC 数据口径（PVF 注释推断） | TS legacy 现状（“不改 code”可比算） |
|---|---:|---|---|---|
| **goblin** | 400（40%） | `animation_goblin2/attack1.ani` 520 ms，windup（首个 0x0F 帧起点）240 ms | 动画速度 0.4 → 总时长 **520/0.4 = 1300 ms**，命中起点 **240/0.4 = 600 ms**（若整段 ÷scale） `[待证]` | windup **240 ms**、total **520 ms**（不除）；冷却 `attackDelay 1500 × (0.75…1.10)` = **1125–1650 ms**；两击间隔（发起→下次发起）≈520+(1125..1650) = **1645–2170 ms**。→ 相对「除 scale」PC 值（1300 动画 + 冷却）频率快约 2.5×（动画段），且命中提前 2.5× |
| **botticelli** | 1000（100%，攻速不影响） | 无 `[attack motion]`；`.act` 动作：`tongbae.act` `[CASTING] 1330` 等；部分 `.ani` bodyattack 950/slapup 840/kick 800 ms | 每招专属 `[cooltime]`（index 1/2/3=3000 ms、0/4=30000、5/6=4000、7=20000、8..14=1000、15=6000、16=17000、17=4000、18=6000、19=1000、20=4000、21=1000、22=9000000、23=30000）；攻击时长来自 `.act` 的 `[BASE ANI]`/`[BEHAVIOR]`；`.ai` 用 `is the skill in cooltime()` 门控 | `attackMotionPaths` 空 → `attackAni=undefined` → **windup 220 / total 520 回退**；`attackDelayMs` 缺 → **1500×(0.75..1.10)=1125–1650 ms** 冷却；`cooltimeMs` 未消费；`.act` 未解析 → 完全偏离 PC |
| **chiefmong** | 850（85%） | 无 `[attack motion]`；`.act` `Attack_0/Attack_1/Teleport`；`attack_0/1.ani` 解析失败 | `[cooltime] 500/500/500`（对应 0 召唤准备/1 维持/2 传送）；`[attack info]` 全空（不直接攻击）；`[think term] 500`、`[intelligence] 70 70 3000`、`[move speed] 0`、浮空 20 | 同 botticelli：无 attackAni → 220/520 回退；缺 attackDelay → 1500×jitter；cooltime 未用；`.act`/`.ai` 未用；且 TS 把 chiefmong 当作有普攻的怪（`reach` 由 `.atk hitInfo`/profile 回退），与 PC 的「无 attack info、召唤/传送」不符 |

**说明**：上表「PC 数据口径」的 `÷scale` 是由 PVF 注释（1000=100% 调动画整体速度）推导的**候选**；EXE 消费点未定位（§2.2/#3）。goblin 的 `windup=240` 是按 `ani_parser` 首个 0x0F 框起点（与 TS 的 `monsterAttackAniTiming` 同法）；若 PC 判定时点是「攻击框所在帧结束/下一帧起点」则差 80 ms，待证。

### 3.5 怪物侧差异清单

| 项 | PC（证据/推断） | TS 现在 | 判定 |
|---|---|---|---|
| `[attack speed]` 语义/单位 | 1000=100%，调节动画整体速度 `[PVF]` 高 | 解析为 `attackSpeedScale`；legacy 默认不除 scale、仅诊断 | **方向相悖**（#4/#5） |
| `[attack speed]` 缺省 | 数据 1,135 个 .mob 全有 | 缺失回退 1000 `[provisional]` | 合理 |
| 动画总时长 | `.ani` 帧 delay 累加（再按攻速） `[PVF]` | `ani.totalDurationMs`（非哨兵帧）；无 attackAni 回退 520 | 有 ani 时数据对；无 ani 时 2.2 类怪全错 |
| 命中时点 windup | `.ani` 0x0F 首帧起点 | 240（goblin）、220（回退） | 数据对（goblin 240），回退错 |
| `[attack motion]` 多行 | goblin 有 `Attack1.ani` + `Stay.ani`（第二项疑为收招/回站姿） | 仅取 `[0]` | 未消费第二项（低影响，待核） |
| `[attack action]`/`.act` | botticelli 24 项、chiefmong 3 项；含 `[BASE ANI]`、`[CASTING]`、`[SET ACTION][ATTACK] n`、`[TRIGGER][FRAME]` | `mobParser.ts` 无 `attack action` 分支；完全不解析 `.act` | **缺失**（#7） |
| `[cooltime]` | 每招专属冷却（botticelli 23 项、chiefmong 3 项各 500、foreman 3500/1000…）；`.ai is the skill in cooltime()` 门控 | 解析 `cooltimeMs` 但**无任何消费**（`monsterAi.ts` 只在返回值中出现；`dungeonEngine` 仅传 caps） | **缺失**（#6） |
| `[attack delay]` | 旧式怪（goblin 1500、foreman 1000）攻击间隔 | 读 `def.attackDelayMs`，缺省 1500；**乘 jitter 0.75+rand×0.35**（不除 scale legacy） | 数据对；jitter 自造（`[provisional]`） |
| 初始冷却 | 未知（`[think]` 脚本首轮？） | `aiCooldownMs = 650 + (i%4)*260`（`dungeonEngine.ts:1436`） | **自造** |
| `.ai` 决策 | `[ai pattern]` 4 个 `.ai`（Event/DestinationSelect/Action/MoveMethod）→ `think` 树、`is the skill in cooltime()`、返回动作号 `[ATTACK] n` | 未接 `.ai`（t66 撤销 thinkTerm 节拍）；每 tick 直接 decide 攻击/追/停 | **缺失**（#12） |
| 怪物 `[cast speed]` | 注释「对怪物除 Borodin 外无意义」 | 未用 | 合理 |
| `.mob [attack speed]` 与装备/难度修正 | `.chr`/`.mob` 同字段；是否有难度/等级修正未定位 | 无 | 待证 |
| `.ani` 解析特殊 tag | botticelli `turn/tongbae`、chiefmong `attack_0/1`、`teleport` 的 tag `0xFFC8/0xFFD6/0xC8FF` 未支持 | `ani_parser.py` 报错 | 解析器缺口（不是行为错误，但会影响 windup/total） |
| 受击后延迟再攻击 | PC 由 `.ai`/hitRecovery 决定 | `m.aiCooldownMs = max(aiCooldownMs, hit.delayMs)`（`:4882`） | Web 自造，可能让怪「被打后一段时间不出招」，与 PC 不同（待证） |
| `.act` 的 `[SET ACTION][ATTACK] n` | 动作→攻击索引 n（对应 `[attack info]`/`[cooltime]`） | 无 `.act` 解析 | 缺失（#7） |

---

## 4. 「频次不对」根因判断（基于上述证据）

1. **怪物动画速度被抬到 100%（legacy 不除 scale）** → goblin 类 `attack speed 400` 的怪动画/命中快于 PVF 语义约 2.5×；若用户看到「怪攻速很快」或「goblin 出招密」，此项最可能。
   - 证据：`[PVF]` `[attack speed]` 注释 + goblin 400；`[TS]` `monsterAi.ts:517-537` legacy 策略；`[IDA]` 消费点未定位 → **需要**把「按 scale 缩放动画/时序」恢复为默认并标注为「PVF 语义依据，EXE 消费点待证」。
2. **怪物 `[cooltime]` 未消费 + `.act` 未解析** → botticelli/chiefmong 类新式怪（以及 foreman 等）用「attackDelay fallback 1500×jitter + 220/520」代替每招冷却与 `.act` 动作时长，出招频率与招式轮转均与 PC 不同。用户打的若是这些高难怪（botticelli act8 69–70 级、chiefmong 65–70 级），此因素强。
3. **冷却随机化**：jitter `0.75+rand×0.35` 与初始 `650+(i%4)*260` 是自造；PC 的 `[attack delay]`/`[cooltime]` 是固定 ms（`.skl` 冷却也无 jitter 证据）。抖动会让频率看起来不稳定。
4. **玩家**：
   - 攻速来源少装备/称号加成（服务端 `0:2` 属性包只有 `.chr` 初值），使玩家「穿攻速装/高攻速时没有变快」。
   - 可再攻击阈值（基时长 165 ms）与连段容差 250 ms 是自造；若 PC 普攻要到收招/更晚才能接下一段，则 Web 连段偏快；反之若 PC 可更早取消，则偏慢。
   - `.chr` 初值本身：剑士 850（85%）、枪手/格斗 950、法师/盗贼 1000 —— TS 按 `attr/1000` 除，方向符合注释；但 **EXE 是否线性 `1000/attackSpeed`** 未定（#3）。
5. **有待确认（不宜写成 PC 事实）**：`.ani` 枪手 10000 ms 帧的真实语义；`.ani` 攻击框判定是「帧开始」还是「帧结束」；`.act [CASTING] 1330` 的单位（ms？帧？）与是否与 `.ani` 时长叠加。

---

## 5. 修法建议（供后续实现线，均数据驱动）

**A. 怪物（优先级最高，最可能解决「频次不对」）**
1. 恢复/默认「动作时长与 windup ÷ `attackSpeedScale`（= attackSpeed/1000）」，与 `.mob [attack speed]` PVF 注释一致；把 `attackSpeedScalePolicy` 的默认从 `legacy` 改为 `divide`（或显式 profile 开关 + 告警说明「PVF 语义、EXE 消费点未定位」）。验证：goblin `attack1.ani` total 520 → 1300 ms、首个 0x0F 帧起点 240 → 600 ms。
2. 解析并消费 `.mob [cooltime]`：`cooltimeMs[index]` 与 `[attack action]`/`[attack info]` 同索引；当怪物使用第 n 个攻击后，设 `m.aiCooldownMs = cooltimeMs[n]`（ms，不乘 jitter）；`[attack action]` 的 `.act` `[SET ACTION][ATTACK] n` 用来定位 n。无 `[cooltime]` 的旧式怪使用 `[attack delay]`（不乘 jitter，或 jitter 由 profile 显式开启；默认 1.0）。
3. 解析 `.act`：`[BASE ANI]` 得到攻击动画；`[BEHAVIOR][CASTING]`、`[TRIGGER][FRAME]` 得到动作时长/命中时点；无 `[attack motion]` 时不再回退 220/520，而是按 `.act` 的 `.ani` 帧时序（若 `.ani` 解析器支持特殊 tag）或 `.act [CASTING]` 值。
4. `.ai` 接入（分阶段）：先用 `cooltimeMs` 替代面板冷却；`is the skill in cooltime()` 与 `Action.ai` 返回动作号接 `CNRDAIThink`（t3 §4.2/§4.3 已有函数地址）。在未接 `.ai` 前，至少不让 `think term`/`destination change term` 作为占位节拍（现状 t66/A-14 已撤销）。
5. 去掉或 profile 化自造常数：初始 `aiCooldownMs = 650 + (i%4)*260`、受击后 `max(aiCooldownMs, hit.delayMs)`、jitter 0.75–1.10。
6. 修 `ani_parser` 对 `0xFFC8/0xFFD6/0xC8FF` 等特殊 `.ani` tag 的解析（至少 botticelli `turn/tongbae`、chiefmong `attack_0/1/teleport`），否则无法得到这些怪的帧时长/攻击框。

**B. 玩家**
1. 攻速来源：把装备/称号的 `[attack speed]` 加成进入玩家 `selfAttackSpeed`（服务端 `0:2` 属性包 offset70 或客户端本地由装备属性表叠加）；当前只有 `.chr` 初值 + 可选 kv（`JobStats`/`charstats`）。`[attack speed]` 千分比 + 装备的加成为同一口径（`sub_A99C90` 的 `attack speed` 属性键）。
2. 保留 `scale=attr/1000`、`动作墙钟 = 基时长/scale`（与 PVF 注释一致），把「EXE 消费点未定位」保留在告警而不是 provisional 默认降级；若后续定位到真公式再替换。
3. 连段/可再攻击：将 `165 ms` 阈值与 `COMBO_RESET_GRACE_MS=250` 提到 profile 可覆盖（`combat.combo.*`），默认继续现状但标 `[待证]`；核实 PC 的实际连段窗口（t4 实机逐帧测「X 连打能看到第二段的最早时刻」与「动作结束到 next X」）。
4. 技能冷却不随攻速缩放（冷却与动作分离），但 `.skl [cool time]`×`[weapon skill info]`×`[skill command advantage]` 的系数应完整应用（t2 §3.3）。读条 `[casting time]` 用 `castSpeed/1000` 缩放（方向同 PVF 注释）。
5. 枪手 10000 ms 帧：暂按现状哨兵剔除并保留 `[provisional]`；在实机采集中确认是否是「保持/等待输入」帧。

**C. 测试/验收建议（不改产品，给出可比对数值）**
- goblin：`[attack speed] 400` → 若 `divide`：total 1300 ms，windup 600 ms；`legacy`：520/240。
- botticelli：`[cooltime][1]=3000`（BodyAttack），`[5]=4000`，`[0]=30000` 等；`[attack action]` 与 `.act` 的 `[BASE ANI]` 时长之和为动作时长候选。
- 玩家：剑士 850 → attack1 600/0.85≈706 ms（现状）；若 PC 线性公式成立，攻击间隔按该值；实机录屏逐帧测。

---

## 6. 未解决项

| # | 项 | 现状/证据 | 后续 |
|---:|---|---|---|
| 1 | **EXE 的攻速→动画帧时长消费点** | 只定位到 `.chr/.mob [attack speed]` 字段（`+0x63C/+0x644`）与 getter `sub_45D030`；未找到对帧 delay 或动画时钟乘/除 `attackSpeed/1000` 的指令 | 对 `+0x63C` 的 CSafeInt getter `sub_E8B9C0` 的调用方做全量交叉（`0xADBB30` 之外的运行期读点），或在 t4 实机采样（不同攻速下同一 `.ani` 动作的逐帧时间）反推 |
| 2 | **PC 连段窗口与可再攻击时机** | 未定位（`.ani` 无取消帧标记；`.atk` 无取消字段） | 动态录制或反编译攻击状态机（CCharacter vtable 的 action 状态函数） |
| 3 | **怪物 `.mob [attack speed]` 是否线性除** | PVF 注释语义明确，EXE 未证 | 与 #1 同法（怪物侧） |
| 4 | **`.act` 的 `[CASTING]`/`[FRAME]` 单位与组合语义**（`[CASTING] 1330 1` 是否 ms、`[FRAME] 0 0`） | 只读到 `.act` 文本结构；未定位 `CNAIMonster`/动作播放器的 `.act` 解析（t3 §4.3 只有 vtable 抽样） | 反编译 `.act` 解析器（`dword_...` 或字符串 `[MOTION]`/`[BEHAVIOR]` 的 xref），或动态看 botticelli 动作时长 |
| 5 | **`[cooltime]` 在 PC 的扣减/门控实现** | `.ai` 有 `is the skill in cooltime()`，但 CNRDAIThink 条件枚举未完全映射（t3 §4.2 不确定项） | 反编译 `sub_58A590`/`sub_58B6B0` 相关分支，或看 `CNAIMonster` 冷却字段 |
| 6 | **botticelli/chiefmong 的 `.ani` 特殊 tag（0xFFC8/0xFFD6/0xC8FF）** | `ani_parser` 报错，未解析帧时长/攻击框 | 扩展 `ani_parser`（PVF 格式研究） |
| 7 | **服务端装备 `[attack speed]` 加成未进入 0:2 包** | `JobStats`/`charstats` 只初值 + 可选 kv；装备脚本（`sub_A99C90` 属性表）在服务端未转换为 equipBonus | 服务端装备属性计算（另任务）或 Web 客户端按装备表本地叠加 |
| 8 | **命中时点是 0x0F 帧起点还是帧结束** | TS 用起点（t65/A-05 provisional）；t1 只证数据层 | t4 实机逐帧 |
| 9 | **受击后怪物冷却/受击硬直对攻击频次的影响** | TS 自造 `max(aiCooldownMs, hit.delayMs)`；PC 由 hitRecovery 公式（t1） | t4 录制被打的怪恢复后出招时机 |
| 10 | **玩家 `.ani` 帧时序是否逐帧除 scale 还是整段除**（结果等价，舍入差 1 frame） | 未定位 | 与 #1 同；差异 ≤1 tick，优先级低 |
| 11 | **`.mob [attack kind]` 的语义** | 466 个 `.mob`；t3 §3.1 未确认；与本任务相关度（攻击类型矩阵是否影响动作）低 | 另任务 |

---

## 7. 证据索引（本轮新增 / 引用）

| 文件 | 内容 |
|---|---|
| `docs/verify/t95_mcp.py` | MCP 客户端（uv 路径失效时的尝试；`ida-mcp` 缓存 venv 可用但 open 后 worker 退出） |
| `docs/verify/t95_probe1.py`、`docs/verify/t95/probe1.json`、`pseudo_sub_45D030.c`、`pseudo_sub_4FC830.c`、`pseudo_sub_ADBB30.c` 等 18 个伪代码 | 0x63C/0x644/0x64C 命中函数的 IDA 反编译（`=0x45D030` getter 7 字节；`sub_4FC830` 的 `*(this+399)` 上下文；`sub_ADBB30` 的 CSafeInt getter 读 +0x63C/+0x644/+0x64C） |
| `docs/verify/t95_probe2.py`、`probe2.json`、`pseudo_sub_6DDC10.c`、`pseudo_sub_B23D80.c`、`pseudo_sub_5AEAB0.c`、`pseudo_sub_5AF5F0.c` | vtable+0x2B0 两个调用点（非攻速缩放，分别为 UI/字符串），以及 CCharacterData 构造/拷贝 alt 函数 |
| `docs/verify/t95_cap_attrrefs.py` | capstone 扫描 `0x63C/0x644/0x64C/0x654` 代码引用（35/22/61/93 处）并定位函数 |
| `analysis/ida/00AD6650_CCharacter_loadChr.c`、`t2_ad6650_sub_AD6650.c` | loadChr 的 `[attack speed]`/`[cast speed]` 写入（`+0x63C/+0x644/+0x64C/+0x654`） |
| `analysis/ida/t74_move_speed/README.md` | t74 已证：`.mob [move speed]`→`+0x62C/+0x634`，同组 `[attack speed]`→`+0x63C/+0x644`、`[cast speed]`→`+0x64C/+0x654`；goblin 300 / foreman 800；分布 |
| `docs/reverse/monster-dungeon-ai.md` | t3 `.mob` 字段表（`attack speed` 1,135、`attack delay` 517、`cooltime` 664、`attack action` 493、`attack motion` 466、`attack info` 1,117）、`.ai` 词表（`is the skill in cooltime()` 3946）、`CNRDAIThink`/`CNAIMonster` vtable |
| `web-client/src/data/battleTiming.ts` | `resolvePlayerSpeedScale`、`scaledDurationMs`/`scaledStepMs`、`BASIC_ATTACK_FALLBACK_MS`、`ANI_HOLD_FRAME_SENTINEL_MS`、`resolveComboWindowMs`、`monsterAttackAniTiming`、`advanceMonsterIntentTimers` |
| `web-client/src/data-pvf/monsterAi.ts` | `resolveMonsterProgression`（attackSpeed/attackDelay/cooltime/thinkTerm）、`decideMonsterAction` legacy/divide、windup/total、jitter、`stay/move` 攻击门控 |
| `web-client/src/data-pvf/combat.ts` | 回退表：`monster.rhythm.attackDelayFallbackMs=1500`、`ext:monster.attack.windupMs=220`、`ext:monster.attack.totalMs=520`、`ext:monster.attack.delayJitterMin=0.75`、`delayJitterRange=0.35` |
| `web-client/src/dungeonEngine.ts` | `performNormalAttack`（comboTiming、165 ms 阈值条件、`comboResetMs`）、`stepActiveSkillAction`（`phaseMs += scaledStepMs`、`maxHoldMs`）、`stepMonsters`（decide 调用、状态机、aiCooldown）、`monsterAttackAniInput`（只取 attackMotionPaths[0]）、`aiCooldownMs` 初值 650+(i%4)*260 |
| `web-client/src/a12Client.ts:120-130,1225`、`main.ts:340-343,1012-1013` | `selfAttackSpeed = getInt16(70)/10`（0:2 属性包 offset70） |
| `src/main/java/com/dnfcn/server/pvf/catalog/JobStats.java:53-54,95-97,129-150,181` | `attackSpeed = init[14]`（`.chr` 初值）；`attackSpeed10 = init[14]*10` 写 offset 70；无装备攻速 |
| `src/main/resources/scripts-ch12/lib/charstats.js:11-66` | `BLOB` attackSpeed [70,2]；`extraBonus` 叠加 `stoneBonus/equipBonus`（同 BLOB 键）；装备加成「预留」 |
| `Script.pvf` 实时抽取 | `character/*.chr` `[attack speed]`/`[cast speed]`；`monster/goblin/goblin.mob`、`monster/act8/botticelli/botticelli.mob`、`monster/act8/chiefmong/chiefmong.mob`；goblin/botticelli `.ani` 帧延时；`botticelli/action/tongbae.act` |

**给下游（web-engineer-2 / 集成）的一句话**：先改怪物——把 `.mob [attack speed]` 按 `attackSpeed/1000` 真正作用到 `.ani` 帧时长/windup/total（PVF 注释是直接语义依据），再补 `[cooltime]` 每招冷却与 `.act`/`[attack action]` 解析、去掉 jitter/自造初始冷却；玩家侧先补装备攻速来源，连段阈值/容差纳入 profile 并继续标待证。
