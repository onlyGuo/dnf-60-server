# A12 战斗/技能逆向：普攻与技能状态机、帧时序、命中与伤害/暴击/属性公式

> 任务：t2（reverse-combat）。分析对象：PC A12 `DNF.exe`（53,784,576 字节，MD5 `1282906EC35AB73BFAF7BADCB999AFB5`，`analysis/ida/DNF.exe`）、`game-files/ch12/Script.pvf`（205,111 条目，version 86826）、`src/main/resources/scripts-ch12/` 服务端脚本。
> 本文件只产结论与证据，不修改 `web-client` 源码。确定度标记：**高**＝IDAPython 反编译/真实 PVF 原文/服务端脚本直接证实；**中**＝由结构偏移、标签语义或相邻代码推断；**低**＝推断或待验证。
> 新增导出（均在 `analysis/ida/`）：`t2_*.c`（本轮 IDA 反编译）、`t2_skl_probe.{py,json}`、`t2_weapon_code.py`、`t2_map_atk_skl.py`、`t2_xrefs_scan.{py,json}`、`t2_disasm_weapon.py`、`t2_atk_stats.txt`、`t2_ada240_labels.json`、`combat_pvf_probe.py`；以及 t2 工作副本 `analysis/ida/t2_work/`（已被 `.gitignore` 忽略）。

---

## 0. 一页结论

1. **战斗/伤害/命中/暴击全部在客户端本地演算，服务器不参与伤害判定**：`scripts-ch12/lib/proto.js` 的 `C2S` 表里没有任何「攻击/命中/伤害」上行包；服务端只在客户端死亡结果出来后处理 `42 DIE_MONSTER`（只读 `objId` 与可破坏物标志）和 `43 DIE_CHARACTER`（`combat.js:21-260`、`DungeonCatalog.passiveObjectTemplate`）。因此 Web 端要「与 PC 行为一致」，伤害与技能状态机必须按客户端数据（`.atk`/`.skl`/`.ani`/`.chr`）重建，而不是等服务端下发。
2. **普通攻击 = 三段 `.atk` + `.ani` 帧表**：剑士 `swordman.chr` 的 `[attack info]` 指向 `AttackInfo/Attack1..3.atk`；`attack1.atk` 有 `[damage bonus] -15`、`attack2` 未写 `[damage bonus]`、`attack3` 有 `[damage bonus] 20`，三段均为物理、`[weapon damage apply] 1`、`[attack enemy] 1`、`[elemental property] [no element]`；反应/方向分别是 `[damage]/[hit down]`、`[damage]/[hit horizon]`、`[down]/[hit lift up]`；击退 30/30/40、浮空 30/0/300。**高**。
3. **`.ani` 是帧时序的唯一来源**：`attack1.ani` 10 帧 600 ms（首 9 帧 50 ms + 尾帧 150 ms）、`attack2.ani` 11 帧 650 ms、`attack3.ani` 9 帧 550 ms，且**只有 `attack3.ani` 第 2–3 帧带 0x0F 攻击框**（其余帧只有 0x0E 受击框）；剑士 94 个 `.ani` 中仅 16 个含攻击框。说明 1/2 段命中判定来自引擎/武器侧而非 `.ani` 攻击框（待解，见 §7）。**高（数据）/中（判定归属）**。
4. **`.atk` 完整字段布局已由 `CAttackInfo::loadAtk`（0xA5CA30）反编译证实**：58 个标签写入 `CAttackInfo` 的成员偏移（见 §2.2）。其中 `[damage]` 写入**全局加密数组**（`dword_1A73A08+17/18`，索引 `*(a1+4)`，int）、`[absolute damage]`→`a1+8`（float）、`[damage bonus]`→`a1+16`（float）；`[damage bonus]` 是**百分比增量**（样本 `-15`/`20`、`[damage]` 默认按 100 计），`[critical hit]`→`+256`，`[human active status rate]`→`+228`（读后 ×`0.01`）。**高（偏移映射）/中（百分比语义）**。
5. **技能 `.skl` 加载器 `sub_AFC3C0` 覆盖 70 个标签**，其中关键字段：`[type]`/`[skill class]`/`[consume MP]`/`[maintain MP]`/`[cool time]`/`[casting time]`/`[level info]`/`[level property]`/`[static data]`/`[command]`/`[auto cooltime apply]`/`[weapon effect type]`/`[skill command advantage]` 等；`[consume MP]` 是 `v8+464` 的 2 个 float（`t2_afc3c0_sub_AFC3C0.c` L886-899，直接证实）；`[durability decrease rate]` 是 `v8+192` 的 6 个 float（L813-826）；**`[cool time]` 与 `[casting time]` 走公共 `LABEL_175`（单 float 读入后写入对象某字段），其字段偏移在反编译输出中因寄存器调用约定未显式呈现，标注待核**；`[league ban]` 是 `v8+560` 的列表（L983-1005）。**高（标签→块）/中（精确偏移语义）**。
6. **技能数值是 2 列双值**：`[consume MP] 17 130`（样本语义推断为 1 级 17 / 满级 130，见 §3.3）；`[cool time] 4000 4000`、`[cool time] 5000 5000`（pvp）；`[casting time] 600 600`；`[level info]` 首行是列数（4 列，如 `100 350 100 25` = 攻击力%、浮空力、击退力、攻击力+），逐级一行。**高（数据格式）/中（双值语义）**。
7. **`weapon hit info`/`weapon skill info` 是武器维度的伤害/冷却倍率表**：`swordman.chr` 有 6 种武器（剑/刀/钝器/中剑/UNKNOWN/光剑），`[weapon hit info]` 行 = `[cut]|[blow] [blood]|[no blood] rate x y`，rate 0.86/1.2/1.4 等；`[weapon skill info]` 行 = 物理 MP、物理冷却、魔法 MP、魔法冷却 4 个倍率（如剑 `1.0 1.0 1.15 1.05`）。解析函数为 `sub_AD02C0`/`sub_ADA240`（0xAD1051/0xAD122D/0xADB476/0xADB639 引用）。**高（数据）/中（应用到伤害的公式位置）**。
8. **暴击/背击/命中率属性在装备脚本属性表（`sub_A99C90`，0xA99C90，201 个标签）中**：`physical critical hit rate`、`magical critical hit rate`、`physical back attack critical rate`、`magical back attack critical rate`、`hit rate`、`counter`、`fire/water/dark/light element` 等；角色/装备基础属性在 `sub_ADA240`（`[physical attack]` 等 17 个，读入后 ×`10.0` 存为 WORD）。**高（标签与乘数）/低（具体合成公式需继续定位消费者）**。
9. **目前未在 `DNF.exe` 静态代码中定位到「伤害合成公式」的唯一函数**（暴击率/背击/属性抗性/减伤的完整公式）。已定位全部数据入口与存储布局；公式合成待 IDA 继续做引用追踪（见 §7 未解决项）。**中/低**。
10. **软硬直、受击恢复时间**由 `.atk [force hit stun time]`（`+432`）与 `.chr [hit recovery]`、`etcparameter.etc` 的 `g_hitRecoveryMax`/`g_hitDelayTimeMax` 共同决定；后者的公式（`sub_5062F0`）已在 t1 中提取（受击减速 `-1000×speed/hitDelayMs`，见 `KEY_FUNCTIONS.md §3`）。**高（常量）/中（组合）**。

---

## 1. 命令与数据流总览（攻击/技能/伤害）

```
玩家输入(键位/指令)
  └─ 客户端 CCharacter 动画状态机（.ani 帧推进；每帧 delay_ms 累加）
       ├─ .ani 帧上的 0x0F 攻击框 / 0x0E 受击框 → 命中判定（本地）
       ├─ 当前动作对应 .atk（CAttackInfo::loadAtk 加载，0xA5CA30）→ 伤害倍率/反应/方向/击退浮空/暴击/属性
       ├─ 技能动作对应 .skl（sub_AFC3C0 加载，MP/冷却/施法时间/level info/static data/level property）
       ├─ .chr（sub_ADA240 加载）→ 角色/武器属性、[weapon hit info]、[weapon skill info]
       └─ 结算伤害 → 怪物 HP 变化 → 玩家死亡时客户端发 43 DIE_CHARACTER；怪物死亡发 42 DIE_MONSTER
服务器（scripts-ch12）
  ├─ 42 DIE_MONSTER：读 objId + 标志(可破坏物)，做击杀/掉落/经验/清房（lib/combat.js）
  ├─ 43 DIE_CHARACTER：回 1:43 + 0:32 复活倒计时（lib/combat.js:187-201）
  ├─ 44 USE_COIN：复活币（lib/combat.js:209-238）
  └─ 无任何伤害/命中/暴击上行字段，服务端不做伤害权威校验
```

**证据**：
- `scripts-ch12/lib/proto.js` 的 `C2S` 表（1–297）无 ATTACK/HIT/DAMAGE/SKILL_USE 类命令；`S2C` 表无伤害通知。
- `scripts-ch12/lib/combat.js:21-117`（dieMonster 只解析 `rawId`、可破坏物模板与掉落）。
- `src/main/java/com/dnfcn/server/pvf/catalog/DungeonCatalog.java` 的 `passiveObjectTemplate(byte[] body)`：`off = 26 + 10 * (body[20] & 0xFF)`，`body[off] == 1` 才返回模板 id —— 证明客户端 42 包里带「贡献行」，但服务端**只用它做长度定位**，不读伤害数值。**高**。

---

## 2. 普通攻击：`.atk` 读取与结构（CAttackInfo::loadAtk）

### 2.1 入口与文件

| 项 | 证据 | 确定度 |
|---|---|---|
| 函数 | `CAttackInfo::loadAtk` = `sub_A5CA30`，0x00A5CA30，size 5,750 | 高（伪代码 `00A5CA30_CAttackInfo_loadAtk.c`，本轮另导出 `t2_a5ca30_sub_A5CA30.c`） |
| 读取器 | `sub_4807C0(dword_XXX)` 取运行时 PVF 标签字符串；`sub_406A60`/`sub_406220` 比较；`sub_A50F80` 读 float；`sub_A51010` 读 int；`sub_4066A0` = `CSafeInt::set`；`sub_E8B9C0` = `CSafeInt::get` | 高 |
| 剑士攻击表 | `character/swordman/swordman.chr` `[attack info]` = `AttackInfo/Attack1.atk`、`Attack2.atk`、`Attack3.atk`；`[etc attack info]` 另列大量技能/额外交互 atk | 高（PVF 原文） |
| 攻击表统计 | swordman `character/swordman/attackinfo/*.atk` 共 **85 个**；标签频次：`[attack type]` 84、`[damage reaction]` 84、`[attack direction]` 83、`[attack enemy]` 82、`[elemental property]` 82、`[lift up]` 78、`[weapon damage apply]` 75、`[push aside]` 73、`[hit wav]` 37、`[damage bonus]` 28、`[hit info]` 23、`[knuck back]` 7、`[pvp]` 6、`[hit direction]` 3、`[stuck]` 2、`[bounce]`/`[attack friend]`/`[weakness]`/`[ignore weight]`/`[active status]` 各 1 | 高（`analysis/ida/t2_atk_stats.txt`） |

### 2.2 `.atk` 标签 → `CAttackInfo` 成员偏移（由伪代码逐分支提取）

> 偏移均为 `a1 + N`（`a1` = `CAttackInfo*`）。写入路径：float 走 `sub_A50F80`+`sub_4066A0`；int 走 `sub_A51010`+`sub_4066A0`；字符串走 `sub_2EEFD6F`/`sub_403DF0`（std::wstring）。

| 标签（`sub_4807C0(...)` 解析后） | 写入偏移 | 值语义 | 伪代码行 |
|---|---|---|---|
| `[attack type]` + 子标签 `[physic]`/`[magic]`/`[ignore defense]` | `+24` = 0/1/2 | 攻击类型枚举：物理/魔法/无视防御 | L181-202 |
| `[weapon damage apply]` | `+28`（bool，`!=0`） | 是否套用武器伤害 | L210 |
| `[attack myself]` / `[attack friend]` / `[attack enemy]` | `+36` / `+44` / `+52`（bool） | 攻击目标阵营开关 | L218/226/234 |
| `[elemental property]` + 子标签 `[no element]`/`[fire element]`/`[water element]`/`[dark element]`/`[light element]` | `+476`（索引）→ 同时写入 `+60`（属性字符串） | 元素属性 | L241-249 |
| `[active status]` + 子标签 `[blind]` `[slow]` `[haste]` `[stone]` `[confuse]` `[armor break]` `[weapon break]` `[poison]` `[lightning]` `[bleeding]` `[burn]` `[bless]` `[curse]` 等 | `+476`（索引）、`+180` 起（每项 16 字节）、`+156` 起（每项 8 字节，共 3 组由 `+476` 索引） | 附加异常状态表（最多 3 组） | L256-301、L460-496 |
| `[damage]` | 写入**全局加密数组** `dword_1A73A08+17/18`，索引 `*(a1+4)`（`sub_A51010` 读 int） | 伤害基准（默认按 100%） | L916-928 |
| `[absolute damage]` | **`+8`**（float，`sub_4066A0` 直写） | 绝对伤害（固定值） | L910-914 |
| `[damage bonus]` | **`+16`**（float） | 技能固有能力百分比增量（例：+20 = +20%，-15 = -15%） | L904-908 |
| `[damage reaction]` + 子标签 `[none]`/`[damage]`/`[down]`/`[damage except human]` | `+236` = 0/1/2/3 | 受击反应：无/硬直/倒地/对人以外 | L517-545 |
| `[push aside]` | `+240`（float） | 后退推送力（击退） | L551-556 |
| `[lift up]` | `+248`（float） | 上浮力（浮空） | L559-564 |
| `[critical hit]` | `+256`（float） | 暴击相关倍率 | L567-572 |
| `[stuck]` | `+264`（float） | 定身（STUCK）概率/值 | L575-580 |
| `[stuck prob increase]` | `+272`（float） | stuck 概率增量 | L583-588 |
| `[knuck back]`（原文拼写） | `+280`（float）；若 `CSafeInt_get(+280)==3` 另写 `+288` | 击退（knockback）参数 | L591-601 |
| `[weakness]` | `+296`、`+304`（两项 float/int） | 弱点相关 | L605-612 |
| `[bounce]` | `+312`（float） | 弹跳（受击反弹） | L615-620 |
| `[ignore defense]`（`[hit info]` 内重复出现） | `+320`（float） | 无视防御 | L623-628 |
| `[human damage rate]` | `+328`（float） | 对人伤害倍率（PvP） | L631-636 |
| `[fort damage rate]` | `+336`（float） | 对建筑伤害倍率 | L639-644 |
| `[monster damage rate]` | `+344`（float） | 对怪伤害倍率 | L647-652 |
| `[hit wav]` | `+352`（wstring） | 命中特效音标签 | L671-675 |
| `[hit direction]` + `[hit lift up]`/`[hit horizon]`/`[hit down]` | `+380` = 0/1/2 | 击飞方向：上浮/水平/下砸 | L678-700 |
| `[hit info]` + 子标签 `[blow]`=0、`[cut]`=1、`[burn]`=2、`[etc]`=3、`[mana burn]`=4 | `+384` | 命中类型（打击/斩击/灼烧/其他/烧蓝） | L704-741 |
| `[hit info]` 内 `[no blood]`/`[blood]` | `+388`（byte）= 0/1 | 是否出血特效 | L745-756 |
| `[hit info]` 内两个数值（`[hit info]` 块中紧跟的 2 个 float） | `+392`、`+400` | 命中信息数值 | L757-760 |
| `[is use weapon hit delay rate]` | `+408`（byte，bool） | 是否套用武器命中延迟率 | L764-768 |
| `[hit direction]`（`[auto]`/`[front]`/`[back]`/`[outer]`/`[inner]`） | `+412` = 0/1/2/3/4 | 攻击方向判定：自动/前/后/外/内 | L779-820 |
| `[ignore super armor]` | `+416`（float） | 无视霸体 | L827-832 |
| `[ignore weight]` | `+424`（float） | 无视重量 | L835-842 |
| `[is hit number increasing]` | `+472`（byte，bool） | 是否递增连击数 | L855-861 |
| `[human active status rate]` | `+228`（float，读入后 `×flt_10C26DC = 0.01`） | 对人异常状态几率（千分比→倍率） | L847-852 |
| `[force hit stun time]` | `+432`（float） | 强制硬直时间 | L771-776 |
| `[HP drain]` / `[MP drain]` | `+440` / `+448`（bool） | 吸血/吸蓝开关 | L655-668 |
| 未识别标签（兜底） | 走 `sub_2F03306`；失败则 `off_18058B4("SCRIPT TAG ERROR! [%s] %s")` 报错 | — | L862-871 |

**说明**：
- 顶层三个标签按嵌套 `if` 的 `else` 归属确认（括号深度分析：L170 深度 4、L174 深度 5、L178 深度 6）：`[damage]` 命中 → L916-928，写入全局加密数组 `dword_1A73A08 + 17/18`（下标 `*(a1+4)`，**`a1+4` 只是索引，不是值槽**）；`[absolute damage]` 命中 → L910-914 写 `a1+8`；`[damage bonus]` 命中 → L904-908 写 `a1+16`。**高（分支归属）/中（`+8/+16` 的百分比 vs 固定值语义需消费方核对）**。
- `[human active status rate]` 之前被误读为 hitstop，现已按伪代码确认：`flt_10C26DC = 0.01`，写入 `a1+228`；**不是** hitstop。**高**。
- `.atk` 中的 `[elemental property]` 子标签实际取值为 `[no element]` `[fire element]` `[water element]` `[dark element]` `[light element]`（`attack1.atk` 注释与 `loadAtk` 的字符串表）。**高**。

### 2.3 剑士普攻 `.atk` 实际内容（PVF 原文）

| 文件 | `[damage bonus]` | `[attack type]` | `[damage reaction]` | `[attack direction]` | `[push aside]` | `[lift up]` | 其他 |
|---|---:|---|---|---|---:|---:|---|
| `attack1.atk` | **-15** | `[physic]` | `[damage]` | `[hit down]` | 30 | 30 | `[weapon damage apply] 1`、`[attack enemy] 1`、`[no element]` |
| `attack2.atk` | 缺省（0） | `[physic]` | `[damage]` | `[hit horizon]` | 30 | 0 | 同上 |
| `attack3.atk` | **20** | `[physic]` | `[down]` | `[hit lift up]` | 40 | 300 | 同上 |
| `jumpattack.atk` | 10 | `[physic]` | `[down]` | `[hit down]` | 270 | 180 | 同上 |
| `dashattack.atk` | 40 | `[physic]` | `[damage]` | `[hit horizon]` | 30 | 30 | 同上（注释：学会 Thrust 后攻击力数值被忽略） |
| `upperslash.atk` | 缺省 | `[physic]` | `[down]` | `[hit lift up]` | — | — | `[hit wav] R_SLESSSWDA_HIT`（无 push/lift，走技能 `.skl` 的 level info） |

**高**（`combat_pvf_probe.py atk` 输出，直接读 PVF 原文）。

### 2.4 伤害倍率语义与武器命中表

- `[damage bonus]` 是「技术固有的攻击力」百分比（`attack1.atk` 注释：`기술 고유의 공격력`）。样本：普攻 1 段 -15%、3 段 +20%，跳攻 +10%，冲刺 +40%。
- `[damage]` 与 `[absolute damage]` 是同级另有的标签：`[damage]` 写入全局加密数组（索引 `*(a1+4)`），按标签名推断为伤害百分比基准（未写时默认 100）；`[absolute damage]` 写 `a1+8`，推断为固定值伤害（不吃通常倍率）。**中/低**（分支归属已证；数值语义需消费方确认，见 §7）。
- `[weapon damage apply] 1`：伤害是否套用武器（攻击力/命中表）。**中**。
- `.chr [weapon hit info]`（剑士 6 种武器）每条 = 命中类型 + 血效 + 4 个数值：

| 武器 | 命中类型 | 血效 | 数值1 | 数值2 | 数值3 | 数值4 |
|---|---|---|---:|---:|---:|---:|
| 剑 | `[cut] [blood]` | 有 | 90 | 1.00 | 0.0 | 0.0 |
| 刀 | `[cut] [blood]` | 有 | 70 | 0.86 | -0.1 | 0.0 |
| 钝器 | `[blow] [no blood]` | 无 | 100 | 1.2 | 0.1 | -0.95 |
| 中剑 | `[cut] [blood]` | 有 | 120 | 1.40 | 0.2 | 0.0 |
| UNKNOWN | `[cut] [blood]` | 有 | 100 | 1.00 | 0.0 | 0.0 |
| 光剑 | `[cut] [blood]` | 有 | 60 | 0.85 | -0.15 | 0.0 |

> 语义推断：数值1 = 命中延迟/硬直基准（ms 或帧），数值2 = 武器伤害倍率（0.85–1.40），数值3/数值4 = 击退/浮空偏移。**低**（需消费方确认）。
- `.chr [weapon skill info]`（剑士 6 种武器）每条 4 个倍率 = 物理 MP、物理冷却、魔法 MP、魔法冷却：

| 武器 | 物理 MP | 物理冷却 | 魔法 MP | 魔法冷却 |
|---|---:|---:|---:|---:|
| 剑 | 1.0 | 1.0 | 1.15 | 1.05 |
| 刀 | 0.95 | 0.95 | 1.05 | 1.0 |
| 钝器 | 1.1 | 1.05 | 0.95 | 1.0 |
| 中剑 | 1.2 | 1.1 | 0.9 | 1.0 |
| UNKNOWN | 1.0 | 1.0 | 1.0 | 1.0 |
| 光剑 | 0.9 | 0.9 | 1.0 | 1.0 |

**高**（PVF 原文 `swordman.chr` 16973 起；注释为韩文「물리 MP, 물리 쿨타임, 마법 MP, 마법 쿨타임 비율」）。

**证据补充**：`[weapon hit info]`/`[weapon skill info]` 标签描述符地址 `0x12D41C4`/`0x12D4090`（以及 0x12D81A4/0x12D8174 的第二组），引用点 `0xAD1051`、`0xAD122D`（`sub_AD02C0`）与 `0xADB476`、`0xADB639`（`sub_ADA240`），已用 capstone 复核并反编译（`t2_weaponinfo_AD02C0.c`、`t2_weaponinfo_ADA240.c`）。`sub_AD02C0` 是把 weapon hit info 表 dump 成文本的函数（fwprintf 写入流），`sub_ADA240` 是完整的角色/武器属性加载器。**高**。

---

## 3. 技能：`.skl` 字段布局与冷却/MP

### 3.1 `.skl` 加载器 `sub_AFC3C0`（0xAFC3C0，size 11,332）

> 由 `[consume MP]`（`dword_12DF1C4`）、`[cool time]`（`dword_12CCDFC` / `dword_12CD6F8`）、`[casting time]`（`dword_12BE25C`）、`[level info]`（`dword_12DEFA4`）、`[static data]`（`dword_12DEFC8`）、`[level property]`（`dword_12DEF78`）、`[skill class]`（`dword_12DF35C`）、`[auto cooltime apply]`（`dword_12DF054`）等标签的交叉引用定位。伪代码：`t2_afc3c0_sub_AFC3C0.c`（1,778 行）。**高（定位）/中（偏移语义）**。

| 顺序 | 标签 | 写入基址 | 备注 |
|---:|---|---|---|
| 1 | `[name]` / `[name2]` / `[explain]` / `[basic explain]` | `v8+12` / `+16` / `+20` / `+716` | 字符串 |
| 2 | `[basic property]` / `[maximum level]` | `v8+32` 起 | |
| 3 | `[purchase cost]` / `[special purchase cost]` | `v8+48` / `+96` | SP 学习消耗 |
| 4 | `[required level]` / `[required level range]` / `[required guild level]` / `[required guild level range]` | `v8+96` 起 | |
| 5 | `[pre required skill]` | `v8+772` | 前置技能列表 |
| 6 | `[steel learning skill]` / `[active]` / `[passive]` / `[type]` / `[skill class]` | `v8+144` 起 | 类型/分类枚举 |
| 7 | `[growtype fitness]` / `[second growtype fitness]` / `[second growtype maximum level]` / `[skill fitness second growtype]` | `v8+244` / `+260` / `+432` / `+480` | 转职适配与最大等级 |
| 8 | `[casting time]` | **`LABEL_175`**（L1296-1299：读单个 float 后 `sub_4066A0` 写入；写入偏移未在伪代码显式呈现，待核） | 施法时间（毫秒）；样本 `600 600` |
| 8b | `[durability decrease rate]` | **`v8+192`**（L819：6 个 float，步长 8） | 耐久消耗率（按等级数组） |
| 9 | `[growtype maximum level]` | `v8+756` | |
| 10 | `[skill fitness growtype]` | `v8+448` | |
| 11 | **`[consume MP]`** | **`v8+464`**（L892：2 个 float，步长 8） | MP 消耗：2 个值 = 1 级 / 满级 |
| 12 | `[maintain MP]` | `v8+504` 起 | 持续耗蓝（列表） |
| 13 | `[consume item]` | `v8+520` | 消耗道具 |
| 14 | `[limit count]` / `[auto limit count reduce]` | `v8+548` | 次数限制 |
| 15 | **`[cool time]`** | **`LABEL_175`**（L977-981：读单个 float 写入，偏移待核） | 冷却（毫秒）；样本 `4000 4000` / `5000 5000`（dungeon/pvp 两段各一） |
| 16 | `[league ban]` | `v8+560` 起（L983-989 `sub_457B30`，列表） | |
| 17 | `[skill under cooltime effect]` / `[skill under cooltime effect each]` | `v8+576` / `+608` | 冷却中效果 |
| 18 | **`[auto cooltime apply]`** / `[none]` / `[physical]` / `[magical]` | 读入后 `sub_4066A0(&v242)` 写入（0/1/2；目标字段偏移待核） | 自动冷却适用类型（`[none]`→0, `[physical]`→1, `[magical]`→2） |
| 19 | `[weapon effect type]` | `v8+608` / `v8+612`（L1067-1072 `sub_A171B5` + float） | 物理/魔法 |
| 20 | `[icon]` | `v8+676` | |
| 21 | `[command key explain]` / `[command]` | `v8+632` / `+680` | 指令串 |
| 22 | `[static data]` / `[level info]` | `v8+716` 起 | 布局见 §3.2 |
| 23 | `[level property]` | `v8+744` | 等级属性表达式（例：`-1 0 1.0`、`-2 3 1.0`、`-1 1 0.2857...`） |
| 24 | `[shake screen]` / `[seal enable]` / `[active seal enable]` | `v8+752` / `+753` / `+788` | |
| 25 | `[skill preloading image]` | `v8+804` | |
| 26 | `[purchase gsp]` / `[purchase gold]` / **`[start cool time]`** / **`[skill command advantage]`** / `[is linked blast]` / `[linked blast add point]` / `[linked blast dec point]` / `[child skill index]` | `v8+948` 起 | `[skill command advantage]` = 冷却减少/MP 减少百分比（0.1% 单位），见下 |
| 27 | `[feature skill index]` / `[feature skill type]` / `[special level up]` / `[basic explain ex]` / `[explain ex]` / `[command customizing]` | `v8+976` 起 | |
| 28 | `[module damage rate]` 等增补标签 | 见 `sub_ADA240` / `sub_A99C90` | |

**说明（重要）**：上表来自 `t2_afc3c0_sub_AFC3C0.c` 的逐分支读取，但其中若干项是**粗映射**——脚本按「标签引用后 80 行内首个 `v8+N`」推断，可能把后续标签的字段误归到前一个标签。本轮已回读关键分支校正：
- `[consume MP]` → `v8+464`（L886-899，2 个 float）是**直接证据**（高）；
- `[durability decrease rate]` → `v8+192`（L813-826，6 个 float）是**直接证据**（高）；
- `[casting time]`（L807）与 `[cool time]`（L977）都跳到公共 `LABEL_175`（L1296-1299：读一个 float → `sub_4066A0`），**写入偏移在反编译输出中未显式出现，标为待核**；
- `[auto cooltime apply]`（L1039）写 `&v242` 的 0/1/2，**目标字段偏移待核**；
- 其余行（`v8+12/16/20/32/48/96/144/...`）为粗映射，**中/低**，实现前应以消费方或反编译复核。

**高（标签存在与解析顺序）/中（精确字段偏移）**。

### 3.2 `[level info]` 与 `[static data]` 语义

- `[level info]` 首行是**列数**，其后每行一等级、每列一个参数。`upperslash.skl` 的 4 列注释明确：`0. 공격력%`、`1. 띄우는 힘`（浮空力）、`2. 뒤로 날리는 힘`（击退力）、`3. 공격력+`（攻击力加值）。样本 1 级 `100 350 100 25` → 50 级 `860 1167 100 215`。**高**（PVF 原文 + 韩文注释）。
- `[pvp]` 段是另一套 `[level info]`（同一列数，数值不同，如 `66 350 100 17` 起），即 **PvE 与 PvP 两套技能数值**（`moonlightslash.skl`：`[dungeon] [cool time] 4000 4000` vs `[pvp] [cool time] 5000 5000`）。**高**。
- `[static data]` 是技能自定义静态参数数组（如 upperslash：`100 -250 100 -50`，注释为滑行速度/滑行加速度/向前补正速度/向前补正加速度；moonlightslash：`200 -500` 滑行速度/减速度）。**高**。
- `[level property]` 是等级属性缩放表达式（`-1 0 1.0`、`-2 3 1.0`、`-1 1 0.285714...`），用于按等级缩放某些参数。**中**。

### 3.3 冷却 / MP / 施法时间（实际样本）

| 技能（swordman） | 类型 | `[consume MP]` | `[cool time]` | `[casting time]` | `[skill command advantage]` |
|---|---|---|---:|---:|---|
| `upperslash.skl`（上挑，skill class 1） | `[active]`，`[auto cooltime apply] 1`，`[weapon effect type] [physical]` | 6 40 | 2000 2000 | — | — |
| `tripleslash.skl`（三连斩，class 1） | `[active]`，`[auto cooltime apply] 0`，`[physical]` | 10 60 | 6000 6000（dungeon）/ 8000 8000（pvp） | — | — |
| `moonlightslash.skl`（月光斩，class 3） | `[active]`，`[auto cooltime apply] 1`，`[magical]` | 17 130 | 4000 4000（dungeon）/ 5000 5000（pvp） | — | 10 20（冷却减少 1.0% / MP 减少 2.0%） |
| `ghoststep.skl`（鬼步，class 3） | `[active]` | 40 100 | 30000 30000 | 600 600 | — |
| `backstep.skl`（后跳，class 4） | `[active]` | 1 1 | — | — | — |

**高**（PVF 原文）。**冷却计算（推断）**：`[cool time]` 为毫秒值，`[weapon skill info]` 按武器类型乘倍率（物理/魔法分别取列），`[skill command advantage]` 以 0.1% 为单位再减（`10 20` = 冷却 −1.0%、MP −2.0%）。**中/低**（倍率与递减的应用顺序需消费方确认；`[cool time]` 的解析落点待核，见 §3.1 说明）。

### 3.4 技能释放时间线（推断）

`[casting time]`（如 ghoststep 600 ms）是读条/施放时间；`.skl` 不直接存动画帧，技能动作由 `.skl` 的 `[dynamic]`/动画名映射到 `character/swordman/animation/<skill>.ani`（`combat_pvf_probe.py` 的 `upperslash.ani` 等）。`.ani` 帧的 `delay_ms` 累加决定动作总时长，`[casting time]` 是在此之上的额外施法时间（读条）。**中/低**（本次未定位 `[casting time]` 在状态机中的消费点，见 §7）。

---

## 4. 帧时序与命中框（.ani）

### 4.1 `.ani` 结构（`web-client/tools/ani_parser.py` + 真实数据）

- 帧数/图数 `u16×2` → 图像路径表 → 全局标签（`LOOP=0`、`SHADOW=1`、`COORD=2`、`OPERATION=3`）→ 每帧：`u16` 框数 + 框（`u16 tag` + `6×i32`：x,y,z,w,h,d；`0x0E`=受击框、`0x0F`=攻击框）→ `u16 img_idx, u16 sprite_idx, i32 pos_x, i32 pos_y` → 属性表（`0x0C`=`delay_ms` u32、`0x07`=RGBA、`0x08`=GRAPHIC_EFFECT、`0x09`=FLIP、`0x0B`=IMAGE_RATE f32×2、`0x10`=ROTATE 等）。**高**（`ani_parser.py` 已由真实 `.ani` 验证；`attack1.ani` 解析成功）。
- 帧时序 = 按顺序累加每帧 `delay_ms`（毫秒），逻辑步长 60 Hz（16.667 ms/tick，见 `web-client/docs/04_diff_report.md`）。**高**。

### 4.2 剑士普攻三段 `.ani` 实测

| 动画 | 帧数 | 总时长 | 每帧 delay | 含攻击框(0x0F) | 关键帧攻击框 |
|---|---:|---:|---|---|---|
| `attack1.ani` | 10 | **600 ms** | 9×50 + 150 | **否** | 无（帧 0–9 只有 0x0E 受击框） |
| `attack2.ani` | 11 | **650 ms** | 10×50 + 150 | **否** | 无 |
| `attack3.ani` | 9 | **550 ms** | 8×50 + 150 | **是（帧 2、3）** | 帧2 `(x=-32,y=-13,z=0,w=179,h=26,d=94)`；帧3 `(x=15,y=-13,z=1,w=137,h=26,d=138)` |
| `jumpattack.ani` | 6 | 300 ms | — | 是（1 帧） | — |
| `dashattack.ani` | 10 | 630 ms | — | 是（7 帧） | — |
| `dashattackmultihit.ani` | 8 | 500 ms | — | 是（5 帧） | — |
| `moonlightslashfull.ani` | 9 | 550 ms | — | 是（5 帧） | — |
| `grab.ani` | 17 | 740 ms | — | 是（9 帧） | — |

**高**（`combat_pvf_probe.py ani` 输出，真实 `Script.pvf`）。剑士 94 个 `.ani` 中只有 **16 个**含 0x0F 攻击框（`attack3`、`jumpattack`、`dashattack`、`dashattackmultihit`、`moonlightslashfull`、`waveeyeattack1/2/3`、`vaneslashtry`、`kallafinish2/3.[pvp]`、`chargecrashupper.[pvp]`、`grab` 等）。**高**。

### 4.3 命中框判定语义（推断）

- 框为 3D 盒 `(x,y,z,w,h,d)`，坐标相对角色锚点（帧 `pos_x/pos_y` 为图像偏移）。**高**（结构）。
- 攻击帧（带 0x0F 框的帧）推进期间与目标受击框（0x0E）相交 → 命中；帧 `delay_ms` 决定攻击框生效窗口长度。**中**（`ani_parser` 语义 + `t1` 判定框时点结论；未定位 EXE 的逐帧判定函数）。
- **1/2 段普攻无 `.ani` 攻击框**：可能由武器判定（`[weapon hit info]` 的命中延迟）或引擎默认矩形盒生成；`attack3` 才有显式 0x0F 盒。这与「普攻 3 段击飞/击倒」的 `.atk [damage reaction]` 一致（前两段 `[damage]` 硬直、第三段 `[down]` 倒地+浮空）。**中**（数据事实高，归属待验证）。

---

## 5. 伤害 / 暴击 / 背击 / 属性 / 抗性

### 5.1 数据入口与标签（全部为 PVF 标签，由客户端加载）

**角色/装备属性**（`sub_ADA240`，0xADA240，size 5,820；伪代码 `t2_weaponinfo_ADA240.c`，83 个标签）：

| 类别 | 标签 | 存储/乘数 |
|---|---|---|
| 基础 | `[HP MAX]` `[MP MAX]` `[physical attack]` `[physical defense]` `[magical attack]` `[magical defense]` | `sub_A51010(0) × flt_10DC9CC(10.0)` → WORD（`*((_WORD *)v5 + n)`） |
| 属性抗性 | `[fire resistance]` `[water resistance]` `[dark resistance]` `[light resistance]` | 同上（`×10.0`） |
| 速率 | `[HP regen speed]` `[MP regen speed]` `[move speed]` `[attack speed]` `[cast speed]` `[hit recovery]` `[jump power]` | 同上 |
| 伤害/掉落 | `[module damage rate]`（4 个 float）、`[weapon hit info]`、`[weapon skill info]`、`[weapon wav]` | 列表 |
| 动作 | `[waiting motion]`…`[etc motion]`、`[attack info]` `[etc attack info]` `[dashattack info]` `[jumpattack info]` | 动画名/文件 |

**装备/状态属性表**（`sub_A99C90`，0xA99C90，size 大；伪代码 `t2_a99c90_sub_A99C90.c`，201 个标签）：

- **暴击/背击/命中**：`physical critical hit rate`、`magical critical hit rate`、`physical back attack critical rate`、`magical back attack critical rate`、`hit rate`、`counter`。
- **元素**：`fire element`、`water element`、`dark element`、`light element`、`all element`。
- **抗性**：`[fire resistance]` `[water resistance]` `[dark resistance]` `[light resistance]` `[all elemental resistance]`，以及 20+ 条异常状态抗性（`[slow resistance]` `[freeze resistance]` `[poison resistance]` `[stun resistance]` `[curse resistance]` `[blind resistance]` `[lightning resistance]` `[stone resistance]` `[sleep resistance]` `[burn resistance]` `[weapon break resistance]` `[bleeding resistance]` `[all activestatus resistance]` `[piercing resistance]` `[stuck resistance]` `[confuse resistance]` `[hold resistance]` `[armor break resistance]`）。
- **伤害修正**：`[physical damage reduce]` `[magical damage reduce]` `[physical absolute defense]` `[magical absolute defense]` `[physical absolute damage]` `[magical absolute damage]` `[add absolute damage]` `[add absolute defense]` `[human damage rate]` `[fort damage rate]` `[monster damage rate]`。
- **攻击/防御/速度**：`[physical attack]` `[magical attack]` `[physical defense]` `[magical defense]` `[equipment physical attack]` … `[separate physical attack]` `[separate physical rate]` `[HP MAX]` `[HP MAX rate]` `[MP MAX]` `[MP MAX rate]` `[cast speed]` `[hit recovery]` `[jump power]` `[attack speed]`。
- **条件/事件**：`[cooltime]` `[casting]` `[distance]` `[near]` `[far]` `[attack condition]` `[attack type]` `[target type]` `[target grade]` `[hit]` `[attack success]` `[after attack]` `[use skill]` `[use command]` `[stat change]` `[target stat]` `[check damage]` `[combo]` `[overkill]` `[disable pvp]` `[time]` `[event use skill]` `[event hit]` `[attack success effect animation]` 等——这是装备/光环/被动的**触发条件 DSL**。
- **技能数据增强**：`[skill data up]`、`[skill levelup]`、`[push aside]`、`[lift up]`、`[physical critical hit]`、`[magical critical hit]`、`[stuck]`、`[ignore defense]`、`[elemental property]`、`[active status]` 等。

**高**（真实 PVF 标签地址解码自 `sub_A99C90`/`sub_ADA240` 的 `sub_4807C0(dword_...)` 调用；`t2_ada240_labels.json` 与 `t2_a99c90_sub_A99C90.c`）。

### 5.2 已证实的常数

| 含义 | 地址 | 值 | 确定度 |
|---|---|---|---|
| `[physical attack]` 等属性读入缩放 | `flt_10DC9CC` | **10.0** | 高（`t2_weaponinfo_ADA240.c` `* flt_10DC9CC`） |
| `[human active status rate]` 缩放 | `flt_10C26DC` | **0.01** | 高 |
| `.skl` 属性压平缩放 | `flt_10DC1C0` | 0.9 | 中（`sub_AFC3C0` L876 分支 `sub_A51010 * flt_10DC1C0`） |
| 进度/百分比 | `flt_10C99A4` | 100.0 | 高（KEY_FUNCTIONS） |
| 受击减速公式 | `sub_5062F0` | `accel = speed*(-1000)/hitDelayMs`；`hitDelay = hitRecovery*0.01*333` | 高（t1） |

### 5.3 伤害/暴击/背击/抗性公式（推断 + 待验证）

> **明确结论**：无法从现有反编译中给出完整的「最终伤害」单一公式函数——`DNF.exe` 中暴击/背击/属性抗性/减伤的消费点尚未定位。以下为按数据入口与 DNF 通用结构的**推断**（低/中），实现时必须以实机逐帧伤害采样（t4）校准。

1. **基础伤害**：`基础 = 物理攻击力`（或魔法）`× [damage bonus] / 100`（`[damage]` 缺省 100）`+ [absolute damage]`，再乘 `[weapon damage apply]` 时武器 `[weapon hit info]` 的倍率。**低**。
2. **技能倍率**：技能用 `[level info]` 的第 0 列（`공격력%`，如 upperslash 1 级 100% → 50 级 860%）和/或第 3 列（`공격력+`，如 25→215）叠加；武器 `[weapon skill info]` 按物理/魔法分别乘 MP 与冷却倍率。**中**（数据高、组合低）。
3. **暴击**：`critical hit`（.atk `+256`）与角色 `physical/magical critical hit rate` 合成暴击率，暴击伤害由 `critical damage`（字符串 `[critical damage]`）与 `increase damage` 决定。**低**（未定位合成）。
4. **背击**：`physical/magical back attack critical rate` 是背击独立暴击率；`.atk [hit direction]` 的 `[back]`（`+412`=2）决定是否按背击处理。**中**（数据高、公式低）。
5. **属性**：`.atk [elemental property]`（`+60`/`+476`）+ 角色 `fire/water/dark/light element` + 目标 `fire/water/dark/light resistance` 与 `all elemental resistance`。**低**（未定位抗性折算公式）。
6. **减伤/防御**：`[physical damage reduce]`/`[magical damage reduce]`、`[physical absolute defense]`/`[magical absolute defense]`、`[add absolute damage]`/`[add absolute defense]` 是装备表里的固定值/百分比；`.atk [ignore defense]`（`+320` / `+24==2`）绕过防御。**低**（未定位合成）。
7. **对人/对怪/对建筑**：`.atk [human damage rate]`（`+328`）`[fort damage rate]`（`+336`）`[monster damage rate]`（`+344`）+ 装备表同名标签 `[human damage rate]` 等。**中**（数据高、公式低）。

**确定度说明**：本节所有公式条目均为**数据驱动的候选公式**，不是已证实公式；下游实现若要「与 PC 一致」，应先按 §5.1/§5.2 数据入口建立数据结构，再用 t4 的逐帧采样（攻击力/倍率/暴击/背击/元素/抗性各取一组对照）反推系数，见 §7。

---

## 6. 客户端预测 vs 服务器权威

| 维度 | 结论 | 证据 | 确定度 |
|---|---|---|---|
| 伤害数值 | 完全客户端本地计算；服务器从不接收伤害 | `scripts-ch12/lib/proto.js` 无攻击/伤害上行；`combat.js` 42/43/44 只处理死亡、掉落、经验、复活 | 高 |
| 血量 | 服务器不校验/不存储怪物 HP；怪物死亡由客户端 42 包上报 | `combat.js:21-117`；`DungeonCatalog.passiveObjectTemplate` | 高 |
| 命中/暴击/背击/属性 | 全部客户端本地；无上行 | 同上 | 高 |
| 死亡/复活 | 服务器权威部分：43 回 1:43 + 0:32 倒计时；44 扣复活币并发 0:32 复活；死亡之塔/祭坛定时结算 | `combat.js:187-238`、`tower.js`、`altar.js` | 高 |
| 经验/掉落/清房 | 服务器权威（42 后触发） | `combat.js:67-181`、`drops.js` | 高 |
| 房间门 | A12 客户端在最后一只怪死亡时本地开门（0:225 仅用于祭坛房间进入） | `combat.js:150-152` 注释 | 高 |
| 技能学习/格子 | 服务器权威（SP、前置、等级） | `lib/skills.js` 全文 | 高 |
| 技能冷却/MP | 客户端本地（服务器不校验冷却/MP，仅存档 SP/技能等级） | `skills.js` 无冷却校验；`.skl` 由客户端加载 | 高 |
| 组队副本 | 队员 `42 DIE_MONSTER` 经 leader 转发（`dieMonster(s, pkt, memberSid)`） | `combat.js:21`、`dungeon.js:1572` | 高 |

> **对 Web 端的直接含义**：`/webplay/` 目前伤害全部是 `dungeonEngine.ts` 的本地硬编码倍率（`baseAtk * 1.25/1.15/1.42...`、`baseSkillDmg = rawAtk*(1.65+level*0.13)`，见 `web-client/src/dungeonEngine.ts:1308-1520`），与 PC 数据驱动完全不符；应由真实 `.atk`/`.skl`/`.ani` 数据驱动，服务器端无需新增伤害协议。

---

## 7. 未解决项与后续

| # | 未解决项 | 现状/已定位证据 | 建议 |
|---|---|---|---|
| 1 | **最终伤害合成公式**（物理/魔法/暴击/背击/属性抗性/减伤/对人怪建筑） | 数据入口齐：`.atk`（`[damage]` 全局加密数组、`+8/+16/+256/+328/+336/+344`）、`sub_A99C90` 201 标签、`sub_ADA240` 83 标签；未定位消费方函数 | 用 IDA 对 `CAttackInfo` 成员的读取点（`*(CAttackInfo*)+N`）做引用追踪；或 t4 逐帧伤害采样反推系数 |
| 2 | **`.atk [damage]`（全局数组）与 `[absolute damage]`（`+8`）、`[damage bonus]`（`+16`）的精确语义** | 分支归属已证（L904/910/916）；`[damage]` 写 `dword_1A73A08+17/18`（索引 `*(a1+4)`） | 反编译消费方确认三者是百分比/固定值如何合成 |
| 3 | **`[critical hit]`（`+256`）与 `critical damage`/`critical rate` 的关系** | 字符串与偏移已有；暴击倍率未定位 | 同 #1 |
| 4 | **普攻 1/2 段命中框来源** | `attack1/2.ani` 无 0x0F 攻击框（数据事实高），`attack3.ani` 有 2 帧 | 查 `.ani` 之外是否按 `[weapon hit info]` 生成默认盒；或 t4 录屏逐帧看有效命中窗口 |
| 5 | **`.skl [casting time]`/`[cool time]`/`[consume MP]` 在状态机中的消费点** | `[consume MP]`→`v8+464`（2 float）已证；`[durability decrease rate]`→`v8+192`；`[casting time]`/`[cool time]` 走 `LABEL_175`，写入偏移未显式呈现（待核）；状态机函数未定位（`sub_58E6C0` 等仅线索） | 对技能结构体偏移做读取追踪；或 t4 实机录制技能 CD/MP 变化 |
| 6 | **技能动画名与 `.skl` 的映射**（技能名 → `.ani` 名） | `.ani` 文件在 `character/swordman/animation/`，部分与 skill 同名（`upperslash` 无独立 `.ani`，用 `upperslashafter`/`upperslash` 待核） | 查 `sub_58E6C0`（含 `flt_10C99A4=100.0`，可能技能状态机） |
| 7 | **`.tvmp` 内技能/伤害辅助** | 遵循红线不强行去虚拟化；改为实机采样 | t4 |
| 8 | **`[level property]` 表达式求值** | 3 行样本格式已知（`-1 0 1.0` 等） | 参考消费方或用样本上挑 50 级校验 |
| 9 | **技能 `.skl` 的 `[type]` 枚举全部取值** | 确认 `[active]`/`[passive]`；其他类型（`[ex]` 等）未全列 | 参考 `sub_AFC3C0` `[type]` 分支（L668/L677/L689） |
| 10 | **`pvp` 段技能/伤害差异** | 多段 `.skl` 有 `[pvp]` 独立 `[level info]`/`[cool time]`，`.atk` 有 `[human damage rate]` | 客户端 PvP 分支（`etc/pvp_ref.etc`）；待 PvP 需求 |

**可复现命令**：
```powershell
# PVF 抽样（.chr [attack info]、.atk、.ani、.skl）
C:\Users\86462\.venvs\dnf-reverse\Scripts\python.exe -X utf8 analysis\ida\combat_pvf_probe.py all
# 标签 → 偏移映射
C:\Users\86462\.venvs\dnf-reverse\Scripts\python.exe -X utf8 analysis\ida\t2_map_atk_skl.py
# IDA 批处理（.skl 标签引用 + 反编译；需在写权限下用副本数据库）
D:\application\IDA Professional 9.5\ida.exe -A -L analysis\ida\t2_work\t2_skl.log -S analysis\ida\t2_skl_probe.py analysis\ida\t2_work\DNF.exe.i64
# IDA MCP attach（已注册实例）反编译 weapon info 函数
uv run --with mcp --with anyio --python 3.14 python analysis\ida\mcp_attach.py run "<路径>\DNF.exe" analysis\ida\t2_weapon_code.py
```

---

## 8. 证据索引（新增文件）

| 文件 | 内容 |
|---|---|
| `analysis/ida/t2_a5ca30_sub_A5CA30.c` | `CAttackInfo::loadAtk` 本轮重新反编译（33 KB） |
| `analysis/ida/t2_skl_probe.json` / `t2_skl_probe.py` | `.skl` 标签（`[consume MP]`=`0x12DF1C4` 等）交叉引用 → 函数与伪代码文件 |
| `analysis/ida/t2_afc3c0_sub_AFC3C0.c` | `.skl` 加载器（70 标签、字段偏移） |
| `analysis/ida/t2_ad6650_sub_AD6650.c` | `CCharacter::loadChr`（0xAD6650）本轮反编译 |
| `analysis/ida/t2_weaponinfo_AD02C0.c` | `[weapon hit info]` 表 dump 函数（0xAD02C0） |
| `analysis/ida/t2_weaponinfo_ADA240.c` | 角色/武器属性加载器（0xADA240；83 标签；`×10.0`、`[weapon hit info]`/`[weapon skill info]`） |
| `analysis/ida/t2_a99c90_sub_A99C90.c` | 装备/状态属性表（201 标签：暴击/背击/命中率/元素/抗性/减伤条件 DSL） |
| `analysis/ida/t2_aa3300_sub_AA3300.c`、`t2_aa0010_sub_AA0010.c`、`t2_aa4350_sub_AA4350.c`、`t2_aaa0c0_sub_AAA0C0.c`、`t2_a54880_sub_A54880.c`、`t2_a55770_sub_A55770.c`、`t2_588940_sub_588940.c`、`t2_58e6c0_sub_58E6C0.c`、`t2_fe59f0_sub_FE59F0.c`、`t2_afbf80_sub_AFBF80.c`、`t2_1053230_sub_1053230.c` | 引用 `.skl` 标签的其它函数（含 `sub_A55770` 技能表读取循环；`sub_58E6C0` 含 `100.0` 疑为技能状态机，待核） |
| `analysis/ida/t2_atk_stats.txt` | swordman 85 个 `.atk` 的标签频次统计 |
| `analysis/ida/t2_ada240_labels.json` | `sub_ADA240` 的 83 个 PVF 标签解码结果 |
| `analysis/ida/t2_map_atk_skl.py`、`combat_pvf_probe.py`、`t2_disasm_weapon.py`、`t2_xrefs_scan.py`、`t2_weapon_code.py` | 本轮脚本 |
| `analysis/ida/t2_work/` | IDA 工作副本（`DNF.exe.i64` 683 MB + `.id0/.id1/.id2/.nam/.til`，gitignored） |

> **写给下游**：§5.3 的公式是候选，不要直接当实测值；§2.2/§3.1 的偏移可直接用于解析；§4.2 的 `.ani` 帧时长与 `attack3.ani` 的攻击框是已证实数据。

---

## 9. 与 t1 的交叉验证记录（v2，2027-01-01）

> 来源：reverse-ida（t1）独立复核，产物 `analysis/ida/t1_pvf_scan.py`、`t1_atk_tags.txt`、`t1_allatk_tags.txt`、`t1_hitstop_matches.txt`；`docs/reverse/motion-physics.md §8.1/§8.2` 已同步。以下为引用，不改变 §2/§4 的结论。

1. **全 PVF `.atk` 标签面**：全量 3570 个 `.atk` 的括号标签去重 **96 种**；`[hit stop]`/`[hitstop]`/`[hit delay]`/`[human active status rate]` **均未实例化**（`[human active status rate]` 只在 `loadAtk` 可识别，A12 国服数据未使用）。与 §2.2 的 58 个分支映射一致：映射是「加载器可识别集合」，不等于数据实际使用集合。**高**。
2. **非 `.atk` 的 hit 时间表**：`etc/etcparameter.etc` L55 `[hit delay time max] 500 500`、L56 `[hit delay time min] 0 0`；`etc/deathtowerclient.etc` L45 `[dead tower gunner hit delay rate] 0.7`；171,956 个文本文件里其余命中仅为技能名文本。说明 A12 的受击硬直上限/下限来自 `etcparameter.etc`，而不是 `.atk`。**高**。
3. **Web 现有 `hitStop:60` 来源**：`web-client/tests/core.json` 的 `hitStop` 来自 `web-client/tools/extract_pack.py` 的 `parse_atk()` 默认字典（`out={"hitStop":60,...}`，只有 `[hit delay]`/`[hitstop]` 才覆盖），**不是 PVF 数据**；应由 `etcparameter.etc` 的 `[hit delay time max]`/`[hit delay time min]` 与受击恢复公式（`sub_5062F0`）数据驱动。**高**。
4. **判定框时点**：双方独立复核一致——`.ani` 帧上的 0x0F 攻击框是数据层事实（`attack1/2.ani` 无、`attack3.ani` 帧 2/3 有），但 **EXE 内激活/消费函数仍未定位**，标注为待动态采样（t4）。**中**。

> 由此更正对 §2.2 `[human active status rate]` 的解读：该字段在本版本数据中不会被实例化（`.atk` 内无此标签），保留在结构体内属兼容/防御路径；实际 hit 硬直上限走 `etcparameter.etc`。**高**。
