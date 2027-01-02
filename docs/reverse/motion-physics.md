# PC A12 客户端物理 / 受击 / 判定 —— 逆向参数与公式

> 范围：DNF A12 国服 `DNF.exe`（2011，53,784,576 字节，MD5 `1282906EC35AB73BFAF7BADCB999AFB5`）。
> 只读分析，不改 `web-client` 源码。所有「实证」均标注 VA 与伪代码/反汇编来源；推断项单独标注。
> 配套产物（均在本仓库 `analysis/ida/`）：
> - `motion_consts.json` / `read_motion_consts.py`：物理/受击常量表（直接映射 PE 读值）
> - `motion_disasm.txt` / `disasm_motion_refs.py`：行走、空中、冲刺跳、受击减速、弹跳区间 capstone 反汇编 + vtable 引用
> - `vtable_calls.txt` / `find_vtable_calls.py`：`setMoveSpeed`(0x505980) / `setMoveDir`(0x505580) 调用点扫描（命中数 + 前 80 条 + 6 处上下文样例；全段 1008 处 `[reg+0x55c]` 命中，含非 vtable 误报；`[reg+0x56c]` 仅 17 处命中）。vtable 槽位已用 capstone 核对：`0x1201750` 存 `0x505980`（vtable+0x55c setMoveSpeed）、`0x1201760` 存 `0x505580`（vtable+0x56c setMoveDir）；`0x12016d8` 存 `0x93a630`（`fld [0x10c8d88]; ret 4` 通用 1.0 桩，并非 0x51B3E0）。**主路径**：`setMoveSpeed` 尾部 `0x505a53: call [edx+0x56c]` 回调 `setMoveDir`（传 axis、方向、flag、0），所以直接 `[reg+0x56c]` 调用点很少。
> - `pvf_keys_resolved.txt` / `resolve_pvf_keys.py`：`sub_4807C0(dword_X)` 运行时 PVF key 指针的解析尝试（结论：静态不可读）
> - 既有伪代码：`00507FF0_walk_dash_speed_big.c`、`007D01B0_dash_speed.c`、`00505580_setMoveDir_vt.c`、`00505980_setMoveSpeed_vt.c`、`0051B3E0_getMoveSpeedRate_vt.c`、`006ED340_gravity_simple.c`、`006EE080_gravity_bb.c`、`005062F0_hit_recovery_fn.c`、`00506A90_bounce_ref.c`、`00A5CA30_CAttackInfo_loadAtk.c`、`00AD6650_CCharacter_loadChr.c`、`005AEAB0_CCharacterData_ctor.c`、`.tvmp` 系列。

---

## 0. 结论速览

| 主题 | 结论（静态实证） |
|---|---|
| 行走基线（1000 千分比 = 1.0 倍率） | X=143、斜向X=119、Y=114、斜向Y=95 px/s（`0x10D65C0/C4/B8/BC`） |
| 奔跑基线 | X=286、斜向X=238、Y=136、斜向Y=114 px/s（`0x7D0423/0x7D0439/0x7D044F/0x7D0465`） |
| 斜向 | 斜向只在 X 轴用斜向值（119/238），Y 用斜向值（95/114）；即「斜向」是两轴各取自己的一组表，不是乘 0.707 |
| 空中（普通跳） | X 仍 143/119；Y = 114/2=57、95/2=47（`0x509644`、`0x509663` 是 `sar eax,1`） |
| 冲刺跳 | X=286、Y=0（`0x509497` 两次 `push 0x11e`；`0x5094B7` 附近 `push 1; push 0`） |
| 重力 | 标准 Z 轴加速度 **-1500 px/s²**（`push 0xFFFFFA24` + `push 2` → `sub_216410B`，三处：`0x6ED352`、`0x6EE2C3`、`0x6FA932`；`0x6EE2C3` 另有一处 +1500，属吊灯开关特例） |
| 速度缩放 | 两段：`getMoveSpeedRate(axis)`（基类虚槽 vtable+0x4E4 = 0x93A630 恒 1.0；子类重写 0x51B3E0 = 1.0 + 25 槽累加）与 `setMoveDir` 里的角色移速属性千分比 `(attr/1000)` |
| 受击初速 | `sub_5062F0`：reaction[2]==1 → **800 px/s**；==2 → **400**；其它 → **400**；特殊分支 -1 → 0（delay 30） |
| 受击硬直/击退时长 | `333.0 × (v2[4] × 0.01)` 毫秒（reaction 1/2 默认路径）；其它路径先得 base(150/30)，再与「hit recovery 线性插值」结果取 min；`v2[6]` 非 0 时直接覆盖。**`v2[4]` 的填充来源静态未定位**（不是 `.atk` 的 hit stop，见 §8） |
| 击退减速 | `accel = -1000 × speed / delayMs`（`0x5064B1 imul -1000` → `idiv`）线性减速到 0 |
| 浮空/击飞 | 初速 `vz = sub_1FB4D77(...)`（.tvmp，静态不可读）；高度 = `vz²/(2g)`；水平速度有 ×0.9~1.1、竖直速度有 ×0.8~1.2 的随机浮动 |
| 水平反弹 | `vx = trunc(vx × -0.2)`（`0x5075B8`，魔法数 `0x99999999`+`sar edx,1`），随后 `setVelocity(axis=0)`；**只作用于水平 X 速度，不是 Z 落地弹跳** |
| hitstop（命中停顿） | **静态未定位到任何独立顿帧函数，也未在 PVF 找到 hit stop 标签**。`loadAtk` 行 850 的 `sub_A51010(0) × 0.01 → CAttackInfo+228` 已更正为 `[human active status rate]`（对人异常状态几率），**与 hitstop 无关**；全 3570 个 `.atk` 仅 96 种标签，无 `[hit stop]`/`[hit delay]`；`etcparameter.etc` 只有 `[hit delay time max] 500 500`、`[hit delay time min] 0 0`（受击硬直时间上下限）。网页两套 hitstop tick 均无出处，独立顿帧机制与真实时长待 t4 动态校准 |
| 判定框时点 | 数据层确认为「按 `.ani` 帧携带 box、按帧 `delay_ms` 生效」；EXE 内激活/去激活函数未定位（仅伪代码无字段名，字符串指针运行时解密） |

---

## 1. 参数表

### 1.1 静态可读浮点常量（`read_motion_consts.py` 实测）

| 符号 | VA | 类型 | 值 | 用途 | 证据 |
|---|---:|---|---:|---|---|
| `flt_10C4BB8` | `0x10C4BB8` | f32 | 0.001 | 千分比 → 倍率（`setMoveDir` 行 35） | `00505580_setMoveDir_vt.c:35` |
| `flt_10C8D88` | `0x10C8D88` | f32 | 1.0 | `getMoveSpeedRate(a2>1)` 直接返回 1.0 | `0051B3E0_getMoveSpeedRate_vt.c:10` |
| `flt_10C26DC` | `0x10C26DC` | f32 | 0.01 | 受击时间千分比→秒（`sub_5062F0` 行 35）；`loadAtk` 行 850 里用于 `[human active status rate]`（千分比→倍率），**不是 hitstop** | `005062F0_hit_recovery_fn.c:35`、`00A5CA30_CAttackInfo_loadAtk.c:850` |
| `flt_10C99A4` | `0x10C99A4` | f32 | 100.0 | 受击时间回乘 ×100（事件负载还原） | `00507FF0_walk_dash_speed_big.c:519` |
| `flt_10D6444` | `0x10D6444` | f32 | 333.0 | 受击时间秒 → 毫秒的比例（`v29×333`） | `005062F0_hit_recovery_fn.c:44` |
| `flt_10D65B8` | `0x10D65B8` | f32 | 114.0 | 行走 Y px/s | `0x5082EE` 乘数 |
| `flt_10D65BC` | `0x10D65BC` | f32 | 95.0 | 行走斜向 Y px/s | `0x5082F4` 乘数 |
| `flt_10D65C0` | `0x10D65C0` | f32 | 143.0 | 行走 X px/s | `0x5082D4` 乘数 |
| `flt_10D65C4` | `0x10D65C4` | f32 | 119.0 | 行走斜向 X px/s | `0x5082C0` 乘数 |
| `flt_10D9C4C` | `0x10D9C4C` | f32 | 286.0 | 奔跑 X px/s（`KEY_FUNCTIONS.md` 已记） | `007D01B0_dash_speed.c` |
| `flt_10D9C48` | `0x10D9C48` | f32 | 136.0 | 奔跑 Y px/s | `007D01B0_dash_speed.c` |
| `dbl_10D6538` | `0x10D6538` | f64 | 0.9 | 击退/浮空「高度」随机浮动下限（见 §6） | `00507FF0:823` |
| `dbl_10D6540` | `0x10D6540` | f64 | 1.1 | 同上，上限 | `00507FF0:824` |
| `dbl_10D6548` | `0x10D6548` | f64 | 0.8 | 浮空竖直速度随机下限 | `00507FF0:809` |
| `dbl_10D6550` | `0x10D6550` | f64 | 1.2 | 浮空竖直速度随机上限 | `00507FF0:805` |
| `dbl_10C9D10` | `0x10C9D10` | f64 | 0.0 | 速度阈值（`X 速度 <= 0` 判断，`00506A90:647/867/888`、`00507FF0:1445`） | `read_motion_consts.py` |
| `flt_10C3160` | `0x10C3160` | f32 | 0.0 | 反弹后 X 速度 `fcomp` 阈值（`0x50761F`） | `motion_disasm.txt:414` |

### 1.2 立即数（机器码常量）

| 含义 | 指令地址 | 机器码 | 值 | 来源 |
|---|---:|---|---:|---|
| 行走 X / 斜向 X / Y / 斜向 Y 写入槽位 | `0x509335` / `0x50934B` / `0x509361` / `0x509377` | `mov [ebp+0xc], imm` | 143 / 119 / 114 / 95 (`0x8F/0x77/0x72/0x5F`) | `quick_disasm.json`；`00507FF0` 行 1113-1120 |
| 奔跑 X / 斜向 X / Y / 斜向 Y 写入槽位 | `0x7D0423` / `0x7D0439` / `0x7D044F` / `0x7D0465` | 同上 | 286 / 238 / 136 / 114 (`0x11E/0xEE/0x88/0x72`) | `quick_disasm.json` + `motion_disasm.txt` 末尾重扫；`007D01B0` 行 94-101 |
| 冲刺跳 X | `0x509497`、`0x50949C` | `push 0x11E` ×2 | 286 | `quick_disasm.json` |
| 重力 Z 加速度 | `0x6ED352`、`0x6EE2C3`、`0x6FA932` | `push 0xFFFFFA24; push 2; call sub_216410B` | -1500 px/s² | `quick_disasm.json`、`006ED340_gravity_simple.c:5` |
| 受击初速 800 / 400 / 0 | `0x50632D`（800）、`0x506350`（400）、`0x50635C`（0）、`0x50636B`（0）、`0x506378`（400） | `mov dword [esi], imm` | 800 / 400 / 0 px/s | capstone 反汇编 0x506318 起；`005062F0` 行 42/50/55/60/65 |
| 受击特殊 delay 30 / 150 | `0x506371`（`mov edi, 0x1e`）、`0x50637E`（`mov edi, 0x96`） | 立即数 | 30 / 150 ms | 同上 |
| 受击默认 delay 30 / 150 | 伪代码行 61/66 | `v6 = 30 / 150` | ms | 同上 |
| 受击线性减速 | `0x5064B1` | `imul eax, -1000; cdq; idiv edi; mov [esi+4], eax` | `-1000×speed/delay` | `quick_disasm.json`（`hit_delay_linear`） |
| 水平反弹 | `0x5075B8` | `mov eax, 0x99999999; imul ecx; sar edx, 1; shr eax, 0x1f; add eax, edx` | `trunc(vx × -0.2)` | `motion_disasm.txt:381-401` |
| 空中 Y 减半 | `0x509645`、`0x509664` | `cdq; sub eax, edx; sar eax, 1` | `trunc(v/2)` | `motion_disasm.txt:209-225` |

### 1.3 运行时初始化（静态文件里为 0，不能直接读）

`etcparameter.etc` 写回全局 CSafeInt 后再被 `sub_5062F0` 读取，**静态 EXE 里值为 0**（`read_motion_consts.py` 实测 0x182C0D8/0E8/0F8/108 全为 0），说明是运行时装载：

| 符号（按 `sub_5062F0` 调用序） | 槽位地址 | PvE 值（web-client 现有数据） | PvP 值 |
|---|---:|---:|---:|
| `hitDelayMax`（v12，行 84） | `0x182C0E8`（+8·mode） | 500 ms | 未知 |
| `hitDelayMin`（v26，行 82） | `0x182C0F8`（+8·mode） | 0 ms | 未知 |
| `hitRecoveryMax`（v14，行 86） | `0x182C0D8`（+8·mode） | 2000 | 未知 |
| `standUpInvuln`（起身无敌） | `0x182C108`（`0x5083F8` 引用） | 500 ms | 未知 |

> 证据链：`0x5063?` 段把 `25346264/25346280/25346296` 作为基址，加 `8*(sub_460D20(dword_181A930)!=0)`；`25346264=0x182C0D8`、`25346280=0x182C0E8`、`25346296=0x182C0F8`；`0x5083F8: lea ecx, [eax*8 + 0x182C108]`。
> 「PvE 值」来自 `web-client/docs/04_diff_report.md` 与 `sim.go` 注释对 `etcparameter.etc` 的引用（PVF 数据，不是 EXE 静态常量）；本轮未解包 PVF 复核，标为「待 PVF 复核」。

---

## 2. 移动速度与千分比缩放

### 2.1 两层缩放

**层 A：`getMoveSpeedRate(axis)` — 0x51B3E0（25 槽累加重写版）与 vtable+0x4E4 通用 1.0 桩**

vtable 槽复核（capstone 读 dword）：
- CCharacter vtable 基址 `V = 0x12011F4`（由 `0x507FF0` 位于 `V+0x270` 反推并自洽）；`V+0x4E4 = 0x12016D8` 内容是 `0x93A630` 的 9 字节函数：`fld dword ptr [0x10c8d88]; ret 4`，**恒返回 1.0**（flt_10C8D88）。`0x5082BB` 区的 `call [eax+0x4e4]`、`0x5095CF` 区的 `call [edx+0x4e4]` 走的就是这个基类默认槽。
- 0x51B3E0 的地址出现在 9 个类 vtable 副本（`0x1201DA8`、`0x12026A0`、`0x1202FD8`、`0x1203910`、`0x1204250`、`0x1204B90`、`0x12054D0`、`0x1205E68`、`0x12067A0`），是子类重写的 25 槽累加版本。
- 因此：基类行走速度率 = 1.0；角色职业子类（vtable 被重写）才生效 25 槽累加。引用时区分 `vtable+0x4E4`（虚槽）与 `0x51B3E0`（实现体）。

```
double getMoveSpeedRate(axis):
    if axis > 1: return 1.0                     # flt_10C8D88
    rate = 1.0
    for i in 0..24:                              # 25 个槽位
        slot = this->vfunc[0x4E0](i)             # 取槽对象
        if slot != 0:
            obj = slot->vfunc[264]()             # 取加成数据
            rate += CSafeFloat_get(obj + 8*axis + 544)
    return rate
```
（`0051B3E0_getMoveSpeedRate_vt.c` 全文 22 行；循环 25 次、`sub_455D30` 读 float、`+8*a2+544` 是两轴数组。）

**层 B：角色移速属性千分比 — `setMoveDir` 0x505580**

```
v19 = CSafeInt_get(this + 0x2148 + 8*axis)   # a4==0（直线）   [伪代码显示 this+2*a2+2130]
   或 CSafeInt_get(this + 0x2158 + 8*axis)   # a4!=0（斜向）
v18 = CSafeInt_get(this + 0x2168 + 8*axis)   # 第二组速度（伪代码 this+2*a2+2138）
dir = (a3==0 || a3==2) ? -1.0 : +1.0          # a3==1或3 → +1
s = dir
if CSafeInt_get(this + 0x219C) != 1000:       # 移速属性（千分比），伪代码 this+2151(dword) → 0x219C
    s = CSafeInt_get(this + 0x219C) * s * 0.001
if a5 != 0: 写物理对象字段（vtable 路径），否则：
    sub_5951B5(phys, axis, (float)(v19 * s))   # setVelocity
    sub_216410B(axis, (float)(v18 * s))       # setAccel（这里是第二轴的量）
this->dir[axis] = a3                          # *(this + a2 + 2147)
```
（`00505580_setMoveDir_vt.c`；字段字节偏移由 `quick_disasm.json` 的 `lea [esi+edi*8+0x2148/0x2158/0x2168]` 校准，伪代码里的 dword 索引与机器码差 0x38 字节，**以机器码为准**。）

**调用链**（capstone 复核）：`setMoveSpeed` 0x505980 尾部 `0x505a53: call [edx+0x56c]` → `setMoveDir`；`setMoveSpeed` 尾部 `0x505a20-0x505a5c` 比较 `[esi+0x2190]` 决定 flag（`0x505a32/0x505a3c`），`0x505a43` 读方向数组 `[esi+edi*4+0x218c]`（`this+0x218C`，即伪代码 `this + a2 + 2147`），`0x505a4c/0x505a53` 以 (axis=edi, 方向, flag, 0) 调 `setMoveDir`。`setMoveDir` 自身入口用 `[esi+edi*8+0x2148/0x2158/0x2168]` 取速度槽（见上）。

`0x505763-0x5057ab` 是一段未命名小函数的尾部（其后紧跟 `0x505580`）：按 `a4/a5` 两字节分别以 `axis=0`、`axis=1` 调 `call [edx+0x56c]`（→ `setMoveDir`），说明「按两轴一起下发速度」的包装函数经常直接调 setMoveDir（`vtable_calls.txt` 里 0x505783/0x50579f 即此）。

### 2.2 行走/奔跑速度的应用点

**行走应用区 `0x5082BB–0x508315`（`sub_507FF0` 内，伪代码 case 0，行 329-349）**：

```
rate0 = vtable[0x4E4](this, 0)  (float；基类桩 0x93A630 恒 1.0，职业子类为 25 槽累加)
rate1 = vtable[0x4E4](this, 1)  (float)
setMoveSpeed(axis=0, vX   = 143 * rate0,  vXslant = 119 * rate0, ...)   # 0x509? 实际见 0x5082C0/C4/D4
setMoveSpeed(axis=1, vY   = 114 * rate1,  vYslant =  95 * rate1, ...)
```
反汇编顺序（`motion_disasm.txt:21-50`）：`fld [ebp+0xc](rate0); fmul [0x10d65c4]=119` → 转 int；`fld [ebp+0xc]; fmul [0x10d65c0]=143` → 转 int；`push eax; push 0; call [edi+0x55c]`（`setMoveSpeed`）；然后 `fld [ebp-0x1c](rate1); fmul [0x10d65bc]=95`、`fmul [0x10d65b8]=114`，`push eax; push 1; call [edi+0x55c]`。

**行走表写入 `0x50932F–0x50937E`（`sub_507FF0` case 6，行 1111-1120）**：把 143/119/114/95 写进 `CSafeInt(this + 0x233C/0x2344/0x234C/0x2354)`，并 `setMoveSpeed(axis=0,0..)`、`setMoveSpeed(axis=1,...)`、`setMoveDir` 回调等（`0x509393`、`0x5093A9` 是 `[?+0x55c]` 调用点）。

**奔跑表写入 `sub_7D01B0` case 6（`0x7D0419–0x7D046C`，伪代码行 88-103）**：条件是 `CSafeInt(this+0x235C)==0 && CSafeInt(this+0x20D8)==16`（`2263`/`2102` 是伪代码 dword 索引：2263×4=0x235C，2102×4=0x20D8；其中 `+0x20D8` 是状态/动作 ID，`+0x235C` 是移动子模式），写 286/238/136/114。

> 说明：`sub_7D01B0` 的 case 6 与 `sub_507FF0` 的 case 6 都写同一组槽位（`+0x233C..0x2354`），前者写奔跑表（旧状态=16），后者写行走表（子模式 0）；具体「何时算冲刺」由 `+0x20D8`（旧动作）与 `+0x235C`（移动子模式）联合决定，见 §9 不确定性。

### 2.3 斜向判定

- 斜向不是统一乘 `1/√2`：X 用 `119`（=143×0.8322）、Y 用 `95`（=114×0.8333），均为整数常量表。
- `setMoveDir` 的 `a4` 选择取「直线槽（+0x2148）」还是「斜向槽（+0x2158）」；`setMoveSpeed` 的入参把直线/斜向两个值一起传入（如 `axis=0: 143, 119`）。

---

## 3. 跳跃与空中控制

### 3.1 普通跳空中控制 `0x5095CF–0x50967B`

```
rate0 = getMoveSpeedRate(0); rate1 = getMoveSpeedRate(1)
# X 轴（0x5095F3 → 0x50962B）
x_slant = CSafeInt(+0x2344)=119 * rate0
x       = CSafeInt(+0x233C)=143 * rate0
setMoveSpeed(axis=0, x, x_slant, ...)
# Y 轴（0x509639 → 0x50967B）
y_slant = trunc(CSafeInt(+0x2354)=95 / 2) * rate1   # 47 * rate1
y       = trunc(CSafeInt(+0x234C)=114 / 2) * rate1  # 57 * rate1
setMoveSpeed(axis=1, y, y_slant, ...)
```
- `sar eax,1` 前有 `cdq; sub eax,edx`，即 C 的「向零取整除法」，正数即 `>>1`。`motion_disasm.txt:204-229`、`quick_disasm.json`。
- X 不折半（仍 143/119×rate0），只有 Y 折半（114/95 → 57/47×rate1）。**这与「空中速度=行走速度」的直觉不同，已由 0x5095CF 段确认。**
- 之后（`0x509681` 起）调用 `vtable+0x568(...)` 传 `1, 0, 1000, 1000, 0x3f800000, 0x3f800000`（设置某 1000 千分比/1.0 倍率状态），随后根据 `edi`（是否落地/着地）分支到 0x5096A3/0x50977D 等。

### 3.2 冲刺跳（dash jump）`0x509497–0x5094BB`

```
push 0x11e; push 0x11e; push 0; call [edx+0x55c]   # setMoveSpeed(axis=0, 286, 286)
push 0; ×5; push 1; call [eax+0x55c]               # setMoveSpeed(axis=1, 0, 0, ...)  → Y=0
```
- X=286（直线与斜向同值，均 286 × 无 rate 乘子——是直接立即数），Y=0。
- 之前 `0x509488 call 0x5951b5` 且 `push 2`：`setVelocity(axis=2, ...)`，值来自 `sub_1FB4D77(...)`（.tvmp，见 §11）——即起跳 Z 初速。
- 后续 `0x5094EB call [ebx+0xd8]` → `sub_1D318DD(...4...)` → `0x5094FD call [ebx+0x570]`（设置动作/特效），`0x50951A/0x50952D` 取动作表（`dword_10D6514`）等。

### 3.3 起跳初速 `vz`

- 计算函数 `sub_1FB4D77`（`0x1FB4D77`，.tvmp 内，981 字节）：反汇编是 `pushfd/push ebp` 等虚拟机噪声，**静态不可读**。
- 调用点：`0x50948A` 区（冲刺跳）、`0x50?`（普通跳，`sub_507FF0` 行 671/1255/1395）、受击浮空 case 4（`sub_507FF0` 行 671-675、1395-1396）。
- 调用形态：`a5 = sub_1FB4D77(v, gravityLike, 100)`（第 3 参恒 100）。
- PVF 相关输入：`swordman.chr [jump power]`（web-client 读到的值 430）。**430 是否直接作为 `vz`、是否还要过 `sub_1FB4D77` 的第二参缩放，静态不可确认** → 待动态校准。

---

## 4. 重力

### 4.1 标准重力下发

`sub_216410B(axis=2, -1500)`（setAccel 的 Z 轴）。调用点（capstone 复核）：

| 地址 | 所在函数 | 上下文 |
|---|---|---|
| `0x6ED352` | `sub_6ED340`（71 字节） | `if (sub_4DE450()!=0) setAccel(2,-1500)`；随后 `vfunc 816(0)`、`vfunc 808(1)`、`vfunc 508(200)`（`006ED340_gravity_simple.c`） |
| `0x6EE2C3` | `sub_6EE080`（856 字节） | 遍历对象列表；同函数另一分支 `sub_216410B(2, +1500)`（`006EE080_gravity_bb.c` 行 151，`CNChandelierWithSwitch` 吊灯开关特殊重力）；`0x6EE2C3` 为 -1500 |
| `0x6FA932` | `sub_6FA940` 之前的尾段（`KEY_FUNCTIONS` 标 `no function`） | 与 `sub_4DE450` 判定后 `setAccel(2,-1500)`；`quick_disasm.json` 显示紧接函数 `0x6FA940` 完整存在 |

- 单位 px/s²；Z 轴向下（负）。Gravity 不是常量表，而是每个物理步由这些路径重新下发；具体「哪些状态下发」未完全穷举。
- `sub_4DE450()` 是一个守卫（真值表示需要重力/可受重力），多处调用（`0x507FF0` 行 4、`006ED340`、`00506A90` 等）。

### 4.2 浮空高度公式（`sub_507FF0` case 4，行 675）

```
v62 = (int)sub_1FB4D77(v58, gravityParam, 100)         # 竖直初速 vz（.tvmp）
v63 = v62 * v62 / (-2 * sub_1FCE845(this, gravityParam, 1))   # = vz²/(2g)
if v62 < 0: v262 = -v63                                 # 符号随 vz（伪代码行 678）
if CSafeInt(this+0x22F4)==1 && v62>0 && v262<1: v262 = 1 # 保底 1px（伪代码行 679-680，this+2237→0x22F4）
```
- `sub_1FCE845` = `.tvmp` 内的「取重力」函数（`0x1FCE845`，473 字节，静态不可信）。
- 这段的 `v262`（栈变量，随后被 `sub_1E04CB0` 按 0.9~1.1 随机化）参与 `sub_2170DD1(phys, v88)` 等，是浮空最高点/落点估计（推断：用于落地判定或「空中受击」高度限制；精确消费点未静态确认）。
- 若 `gravityParam` 与 -1500 一致，则 `h = vz²/3000`。

---

## 5. 受击硬直 / 击退（`sub_5062F0`，503 字节）

### 5.1 入参与数据结构

`sub_5062F0(void *this, int a2)`：`v2 = *(int**)(a2+4)`，即一个「受击参数结构」的指针（`v2[0..7+]`，按 `int` 计）。同一结构在 `sub_507FF0` case 3（行 462-487）被读取为 `v34[0..8]`：

| 下标 | 语义（由 sub_5062F0 的读法反推） | 出处 |
|---:|---|---|
| `v2[0]` | **输出**：受击初速（px/s），被函数改写 | 行 42/50/55/60/65/119 |
| `v2[1]` | **输出**：线性减速度（px/s²，负） | 行 113/115/120 |
| `v2[2]` | reaction 类：1→强击退(800)、2→普通击退(400)、-1→特殊(0,30ms)、3→特殊重算、其它→400/150ms | 行 40-67、122-127 |
| `v2[3]` | 非 0 → 禁止位移（速度 0、delay 0） | 行 53-56 |
| `v2[4]` | **受击时间基准（千分比）**：`×0.01` 得秒；**填充来源静态未定位**（`.atk` 无 hit stop/hit delay 标签，不是来自 `.atk`；可能是命中事件载荷由受击方/服务端或 `etcparameter.etc [hit delay time max/min]` 填入，待动态确认） | 行 35；case 3 行 466-469 |
| `v2[5]` | hit recovery 修正项（v25）；从 `v8` 里减去 | 行 36/80 |
| `v2[6]` | 显式延迟（ms）；非 0 时直接覆盖 | 行 37/69-72 |
| `v2[7]` | reaction==3 时的重算入参 | 行 39/126 |
| `v2[8]` | 仅 case 3 读取（调试模式写入 `this+2185`） | `00507FF0:490-493` |

### 5.2 完整分支（逐行对应 `005062F0_hit_recovery_fn.c`）

```
s = v2[4] * 0.01                              # float（行 35）

if v2[2] == 1:
    v2[0] = 800
    delay = (int)(s * 333.0)                   # v6 = unsigned __int64 trunc；行 42-46
elif v2[2] == 2:
    v2[0] = 400
    delay = (int)(s * 333.0)                   # 行 48-51
else:
    if v2[3] != 0:   v2[0] = 0; delay = 0
    elif v2[2] == -1: v2[0] = 0; delay = 30
    else:             v2[0] = 400; delay = 150
    base = delay                               # v28
    if v2[6] != 0:
        delay = v2[6]                          # 行 69-72
    else:
        rec = (sub_50A3C0(vfunc(3)) + sub_525BE0(character)) - v2[5]   # v23（行 75-80）
        dmin = CSafeInt(0x182C0F8 + 8*mode)    # v26（行 81-82）
        dmax = CSafeInt(0x182C0E8 + 8*mode)    # v12（行 83-84）
        rmax = CSafeInt(0x182C0D8 + 8*mode)    # v14（行 85-86）
        d = max(rmax, 1)                       # v27 / v15
        num = (rmax - rec) * (dmax - dmin)     # v16
        if num / d <= 0: interp = 0
        else:            interp = num / d      # v17
        interpDelay = (int)((dmin + interp) * s)   # v18（行 102）
        delay = min(base, interpDelay)         # 行 106-107
# 行 110-121：位移开关（CSafeInt(this + 0x2494) 即伪代码 this+9364，字节偏移 0x2494）
if CSafeInt(this + 0x2494) != 0:
    v2[1] = (delay != 0) ? -1000 * v2[0] / delay : 0
else:
    v2[0] = 0; v2[1] = 0
if v2[2] == 3:
    v20 = v2[1]
    this->vfunc[76]()                          # 某回调（可能切换状态）
    v2[0] = sub_56CE30(v2[7], v20)             # 用 (v2[7], 减速度) 重算初速
return delay                                   # 返回值 v30（ms）
```

要点：
1. **速度 800/400 是覆盖写**（`*v2 = 800`），不是叠加；`.atk` 的 `[push aside]` 不直接进这里（`push aside` 的消费点未在本函数出现，见 §11）。
2. `delay` 是「硬直/滑行总时长 ms」；线性减速使其在 `delay` 内刚好减速到 0：`v(t)=v0 + a·t`，`a=-v0/delay`（单位 ms）→ `-1000×v0/delay` px/s²。
3. 插值只在 `else`（非 1/2）分支做；1/2 分支直接用 `trunc(s×333)`。
4. `CSafeInt(this+0x2494)` 充当总开关（0 时无击退位移）。该字段语义未确认（可能是 PvP/保护/浮空开关）。
5. `v2[2]==3` 走 `sub_56CE30(v2[7], v2[1])` 另算初速（`sub_56CE30` 本身未反编译，待补）。

### 5.3 参考数值（PvE、PvP 未取）

示例假设：受击者 `[hit recovery]`(rec) = 250、`etcparameter.etc` 的 `hitRecoveryMax=2000`、`hitDelayMax=500`、`hitDelayMin=0`、事件负载 `v2[4] = 60`（**`v2[4]` 是假设值，来源未定位；不是 `.atk` 字段**）：

```
s = 0.6                                   # 60 × 0.01
interp = (2000-250)*(500-0)/2000 = 437.5
interpDelay = trunc((0 + 437.5) * 0.6) = 262 ms
reaction 1/2: delay = trunc(0.6 * 333.0) = 199 ms（该分支不插值）
reaction 其它: base = 150，delay = min(150, 262) = 150 ms
```
即 reaction 1/2 时 `v2[0]=800/400`、`delay = trunc(s×333)`；否则 `base=150/30` 且与插值结果取 min。`s` 与 333 的实际业务含义（`v2[4]` 的单位）待动态确认。

---

## 6. 浮空 / 击飞（`sub_507FF0` case 4，行 609-936）

### 6.1 关键路径

```
v56 = v2[?]（case 4 读 *(v11+4)+8 处 3 个值之一；==2/3 走浮空/击飞）
若 v56 ∈ {1,2,3}：
    v58 = *(v57+16)                 # 竖直/浮空参数
    v258 = *(v57+12)                # 水平参数
    if v56 ∈ {2,3}:
        if v261==4 && v259>=2: v58 /= 2
        v262 = v58
        CSafeInt_set(this+0x2304, v262)     # 伪代码 this+2241（最高点/高度参数）
        CSafeInt_set(this+0x230C, v258)     # 伪代码 this+2243（另一水平/竖直参数）
        v58 = -400
    vz = sub_1FB4D77(v58, sub_469340(this), 100)     # .tvmp 初速
    CSafeInt_set(this+0x22E0, vz)                    # 伪代码 this+2232（受击/浮空速度槽）
    vh = sub_1FB4D77(v? , ..., 100)                  # 行 673
    h  = vh*vh / (-2*sub_1FCE845(...))               # 行 675，见 §4.2
    ...
```

### 6.2 随机浮动（行 803-832）

```
v = CSafeInt(this+0x22E0)                       # vz 槽（浮空竖直初速）
a3 = sub_1E04CB0(v * 0.8 (dbl_10D6548), v * 1.2 (dbl_10D6550), rng%1000, 999, ...)
CSafeInt_set(this+0x22E0, a3)                   # 写回：0.8..1.2 线性随机
h = (double)v262                                 # v262 = vz²/(2g) 的高度参数
h = sub_1E04CB0(h * 0.9 (dbl_10D6538), h * 1.1 (dbl_10D6540), rng%1000, 999, ...)
```
- `sub_B0EDC0(0) % 1000` 是一个随机源（返回 int，取模 1000）；`sub_1E04CB0(min, max, rnd, 999, ...)` 很可能是 0..999 线性插值（推断：由 4 个参数形态与数值区间判断）。**幅度**：竖直/主速度 ±20%（0.8~1.2），高度/次速度 ±10%（0.9~1.1）。**精度与是否取整**：伪代码是 64 位浮点乘，再转 `int`（`unsigned __int64` 截断）。
- 落地弹回/空中 Y 轴逻辑另见行 730-743：`if CSafeInt(this+0x22F4)==1 && v261==4 && v259>=1: v262 /= 4；==2: v262 = 0`（`this+2237` 是反应类型字段）。

> 注：上述字段偏移（0x22E0 / 0x2304 / 0x230C / 0x22F4）是按伪代码 dword 索引 ×4 换算：2232×4=0x22E0、2241×4=0x2304、2243×4=0x230C、2237×4=0x22F4、2263×4=0x235C、2255×4=0x233C。与 capstone 的 `this+0x22f0` 等（0x50758A）不同字段。

---

## 7. 水平反弹（`0x5075B8`，位于 `sub_506A90` 内，0x507540–0x507608）

`motion_disasm.txt:342-437` 的 capstone 复核：

```
; 前置（0x50757B–0x5075B1）
eax = this->phys (+0xd0)
if *(eax + 0xDC) != 4: 跳过
if *(this + 0x22F0) == -1: 跳过
if *(this + 0x22F0) == this->vfunc[0x98](): 跳过
; 反弹（0x5075B8）
vx = CSafeInt_get(this + 0x22E0)
vx = trunc(vx * -0.2)          ; 0x99999999 / sar edx,1 / shr eax,31 / add
CSafeInt_set(this + 0x22E0, vx)
sub_5951B5(*(this + 0xd0), axis=0, (float)vx)   ; setVelocity X
*(this + 0x22F0) = -1
```
随后（`0x5075FA–0x507608`）：
```
if sub_4DE450(this) != 0:
    phys = *(this+0xd0); vtable+8(phys, 2)      ; 取某轴值（2 = Z?）
    fcomp [0x10C3160] (0.0); jp → 跳过
    if *(phys+0xE4) == 4 && *(this+0x19C) == 0:
        ... (继续后续落地/反弹判定)
```
- **作用对象是水平 X 速度（axis 0）**：`vx ← -vx/5`（向零取整）。
- 触发条件依赖 `phys+0xDC == 4`（物理层某状态，大概「空中/碰撞中」）与 `this+0x22F0`（上次处理的帧/状态标记，`vfunc 0x98` 取当前值）。
- 这是「撞墙/落地时的水平反弹」，**不是** Z 轴落地弹跳；Z 轴反弹若存在应在别处（未定位）。

---

## 8. hitstop（命中停顿）与判定框时点

### 8.1 hitstop 更正（v2，2027-01-01）：`.atk` 没有 hit stop；+228 是 `[human active status rate]`

> **撤回初版结论**：初版把 `loadAtk` 行 850 的 `sub_A51010(0) × 0.01 → CAttackInfo+228` 当作 `.atk [hit stop]`（60 → 0.6 → 199.8ms），并把 `web-client/tests/core.json` 的 `hitStop: 60` 当作 PVF 数据。由 **t2（reverse-combat）** 指出并经 PVF 原文复核（`analysis/ida/t1_pvf_scan.py`、`t1_allatk_tags.txt`），该结论**不成立**，更正如下。与 t2 文档 `docs/reverse/combat-skill-damage.md` §2.2（标签→偏移映射）及 §9（与 t1 的交叉验证记录）口径一致。

1. **`CAttackInfo+228` 是 `[human active status rate]`**：`loadAtk` L847-852 的标签经 t2 解析为 `[human active status rate]`（dword_12BF67C），读 int 后 ×`flt_10C26DC`(0.01) 写 `a1+228`（`CAttackInfo+228`，CSafeFloat）。语义是「对人异常状态几率（千分比→倍率）」，**与 hitstop / 受击硬直无关**。锚点标签（`[damage]` → 全局加密数组/`a1+4` 索引；`[absolute damage]` → `a1+8`；`[damage bonus]` → `a1+16`）已由 t2 更正，见 `docs/reverse/combat-skill-damage.md` §2.2。
2. **全 PVF 3570 个 `.atk` 没有 `[hit stop]`/`[hit delay]`/`[hitstop]`**：两条独立路径结论一致——(a) `t1_allatk_tags.txt`（`t1_pvf_scan.py` 扫 `Script.pvf` 全量 3570 个 `.atk`，括号标签去重 96 种，上述三者均 no；也没有 `[human active status rate]` 实例——它是 `loadAtk` 可识别的标签，但 A12 国服 PVF 的 `.atk` 未使用）；(b) t2 的 `analysis/pvf/scripts/atk.json`（3570 个 `.atk` 的文本树，全树检索 `hit stop`/`hitstop`/`hit delay`/`human active status rate` 各出现 **0 次**，已由 t1 复核）。Swordman `character/swordman/attackinfo/*.atk` 共 85 个，`attack1/2/3.atk` 原文只有 `[damage bonus]`、`[attack type]`、`[weapon damage apply]`、`[attack enemy]`、`[elemental property]`、`[damage reaction]`、`[push aside]`、`[lift up]`、`[attack direction]` 等（`t1_atk_tags.txt`；与 t2 `combat-skill-damage.md` §2.3 一致）。
3. **`tests/core.json` 的 `hitStop: 60` 是 `extract_pack.py` 的默认值**：`parse_atk()` 初始化 `out = { ..., "hitStop": 60 }`（`web-client/tools/extract_pack.py:84`），只有遇到 `[hit delay]`/`[hitstop]`（`extract_pack.py:107`）才覆盖；而 PVF 无这些标签 → 永远是默认 60。**这不是 PVF 数据，也不是客户端数据**（`core.json` 的 `attack1/2/3.hitStop` 均为 60）。
4. **与硬直时间有关的 PVF 全局参数在 `etcparameter.etc`**（原文见 `t1_hitstop_matches.txt`）：
   - L55 `[hit delay time max] 500 500` — 注释「타격시 경직 시간 최대치 (히트 리커버리 0일 때)」= 打击时硬直时间最大值（hit recovery 为 0 时）；两个数分别是 一般 / PVP。
   - L56 `[hit delay time min] 0 0` — 「타격시 경직 시간 최소치 (히트리커버리가 최대일 때)」= 硬直时间最小值（hit recovery 最大时）。
   - `etc/deathtowerclient.etc` L45 `[dead tower gunner hit delay rate] 0.7` — 死亡之塔对枪手 hit delay rate 的倍率（特殊场景）。
   - 上表对应 `sub_5062F0` 的 0x182C0E8（hitDelayMax）与 0x182C0F8（hitDelayMin），静态 EXE 里为 0、运行时由 etcparameter 写入——与初版一致，未受影响。`hitRecoveryMax`（0x182C0D8）的 PVF 出处待 t2/后续确认。
5. **`v2[4]` 的来源仍未知**：§5 的 `sub_5062F0` 公式（`s = v2[4] × 0.01`，`delay = trunc(s × 333)`）本身不变，但 `v2[4]` 不是 `.atk` hit stop 字段（+228 已证明是别的）；它是命中事件载荷（`sub_507FF0` case 3 从 `*(v11+4)` 读 `v34[4]`）。谁填充 `v34`、它的单位是什么，静态未定位 → **待 t4 动态校准**。
6. **独立 hitstop（命中双方冻结若干帧）仍未在静态伪代码中定位**。`web-client` 两套实现仍无出处：`core/sim/sim.go` 用 `hitstop := 4/4/7` tick（`applyPlayerHit`），`src/dungeonEngine.ts` 用 `hitstopTicks = Math.max(..., 2)` tick，且两者数值不一致（只读观察，未改）。独立顿帧机制与真实时长**待 t4 动态校准**（录制原版逐帧确认）。

> 本更正影响本文 §0、§1.1（`flt_10C26DC` 备注）、§5.1（`v2[4]` 行）、§5.3（参考数值）、§10（比对表的 hitstop 行）、§11（第 4 项）、§12（333.0 的说明）。

### 8.2 判定框时点（数据层）

- `.ani` 每帧携带 `attack_boxes` / `damage_boxes`（3D box：x,y,z,w,h,d）与 `delay_ms`（`web-client/tools/ani_parser.py`、`src/types.ts` 的 `AniFrame`；`tests/core.json` 的 `swordman.animations` 帧数组）。攻击判定时点 = 当前动画帧的 box 生效，持续该帧 `delay_ms`。
- t2 的实测（`docs/reverse/combat-skill-damage.md` §4.1/§4.2）：`.ani` 框 tag `0x0E`=受击框、`0x0F`=攻击框；剑士普攻三段中 `attack1.ani`（10 帧/600ms）与 `attack2.ani`（11 帧/650ms）**不含 0x0F 攻击框**（只有 0x0E 受击框），`attack3.ani`（9 帧/550ms）**帧 2、3 含攻击框**：帧2 `(x=-32,y=-13,z=0,w=179,h=26,d=94)`、帧3 `(x=15,y=-13,z=1,w=137,h=26,d=138)`。这与本文件「数据层帧驱动」一致；前两段普攻无显式攻击框的判定来源（武器判定/默认矩形）仍待验证。
- `CCharacter::loadChr`（0xAD6650，2377 行伪代码）负责解析 `.chr`/`.ani`；其中所有 PVF 字段名都是运行时解引用的指针（见 §12），**静态读不出 `[attack box]`/`[damage box]` 的具体解析行**。
- EXE 内「每帧检测命中、box 激活/去激活、单次命中去重」的函数**本轮未定位**（`sub_506A90` 逐帧大函数里未见 box 比较；`sub_2019595(1, 273, …)` 等调用疑似动作/特效触发，未确认）。→ 待定位项 / **待 t4 动态校准**。t2 §9 与本文件 §8.2 双方独立复核一致：0x0F 攻击框是数据层事实，EXE 消费函数未定位（t2 `combat-skill-damage.md` §9 第 4 条）。

---

## 9. 状态机时序

### 9.1 两层结构（静态可见）

**(a) 逐帧主更新 `sub_506A90`（0x506A90，957 行伪代码，含 `0x5075B8` 反弹）**
- 行 305-315：`v22 = CSafeInt(this + 0x20D8)`（`this+2102`，动作/状态 ID）→ `switch(v22)`：case 0、1、2、3、4、5、6、7、8。
- case 0（行 317-…）：站立/普通状态切换（`CSafeInt(this+0x22D0)`、`vfunc 1384(1,0,1000,1000,1.0,1.0)`）。
- case 4（`0x50757B` 反弹所在段）：击退/浮空相关（`sub_4DE450`、`phys+0xDC==4` 等）。
- 其余 case 未细读 → 只作索引。

**(b) 动作分派 `sub_507FF0`（0x507FF0，1724 行，8561 字节）**
- `v6 = CSafeInt(this + 0x20D8)`（`this+2102`）存为 `v261`（旧动作 ID）；`switch (a2)`（a2 是**本次要进入/更新的动作号**），case 0..9。
- 已核实地址块与伪代码行：
  - 行 291-373（case 0）：`0x5082BB` 区——用 `getMoveSpeedRate(0/1)` × 143/119/114/95 设置移动速度（§2.2）。
  - 行 374-417（case 1）：进入动作时清速度（`setMoveSpeed(0,0,0)`、`setMoveSpeed(1,0,0)`、`setVelocity(2,0)`、`setMoveDir(this,1,2,…)`）并触发 `sub_377ED1F` / `sub_37BFDB6`（动作/特效）；`v261==4 && (*(this+326)&2)` 时播放起身动作。
  - 行 418-453（case 2）：同上的清速度路径 + `sub_4F4BD0(-1)`。
  - 行 454-608（case 3）：**受击参数读取/状态进入**：`v34=*(int**)(v11+4)`，读 `v34[0..8]` → 写 `this+0x2294`（`v34[2]`）、`v260/v261/v262/v259/v258`，并把 `v37=v34[1]*0.01` ×100 发事件 `sub_408FB0`；`sub_5153…` 等；`a3 = v34[0]` 调 `vfunc+208`（设置状态/动作）；`this+2213` 存 `vfunc 1536` 结果。
  - 行 609-1012（case 4）：**浮空/击飞**（§6），含 `sub_1FB4D77`、`sub_1FCE845`、随机浮动、`setMoveDir`、`sub_2170DD1`。
  - 行 1013-1084（case 5）：另一动作退出路径。
  - 行 1085-1478（case 6）：**移动/冲刺**：子模式 `CSafeInt(this+0x235C)`（语义待定；行 1088-1092 由事件负载 `*(v11+4)[0]` 写入，同时写 bool `CSafeInt(this+0x23C8)`←`*(v11+4)[1] != 0`）：`==0` → 行走表 143/119/114/95（0x50932F 区）；`==1` → 冲刺分支（行 1240-1343：`sub_1FB4D77` 起跳/飞跃、`setMoveSpeed(0,286,286,…)`、`setMoveSpeed(1,0,0,…)`、`sub_1D318DD(…4…)`）；`==2` → 行 1152-1236（冲刺跳另一路径、`sub_4807C0(dword_10D64F8)`）。
  - 行 1479-1500（case 7）：起身/无敌（`0x509fb0` 附近，`sub_4645F0(0)`、`setMoveDir(this,1,3,1000,1000,1.0,1.0)`）。
  - 行 1501-1519（case 8）：抓取/投技（`JUMPOUT` 到 `sub_1B80A3A`）。
  - 行 1520-1673（case 9）：另一分支（`sub_15…`、`0x509e66/0x509e7c` = `setMoveSpeed` 自动清零、`setVelocity(2,0)`）。
- 公共尾部（行 926-938）：`if (LOBYTE(a4))` 调 `sub_E78350/sub_E782D0`；`if (LOBYTE(a5) && *(this+57))` 调 `sub_D25580(1)`、`sub_D21910`。
- 行 925-996：写 `dword_1A73A08`（CSafeInt 的影子表）后进入 `sub_38DC60B`/`sub_38DD570`（虚拟机尾部，与物理轴写回相关）。

### 9.2 运行时序（推断，需动态验证）

```
每 tick:
  1. 输入/动作选择 → a2（新动作号）
  2. sub_507FF0(a2): 旧动作 v261 = CSafeInt(+0x20D8)
       - 若 a2==6 且子模式==0: 写 walk 速度表；子模式==1/2: 冲刺分支
       - 若 a2==3: 读受击负载（v34[0..8]）
       - 若 a2==4: 浮空，调用 1FB4D77/1FCE845（.tvmp），随机浮动，写速度
       - 调 setMoveSpeed(axis, 值, 斜向值, …) 0x505980 → setMoveDir 0x505580（乘 rate/方向/属性千分比）→ sub_5951B5/216410B 写物理轴
  3. sub_506A90: switch(CSafeInt(+0x20D8)) 逐帧状态逻辑
       - 重力由 sub_6ED340/6EE080/6FA932 下发 -1500
       - 0x5075B8 水平反弹（条件 phys+0xDC==4 且 +0x22F0 为未处理标记）
       - 碰撞/落地/无敌由 sub_4DE450、sub_506000 等驱动
```
（tick 长度与积分次序未由静态确认；`.tvmp` 内 setVelocity/setAccel 的实现不可信，见 §11。）

### 9.3 关键事件/回调

| 调用 | 含义（推断） |
|---|---|
| `sub_216410B(axis, accel)` | setAccel（.tvmp 桩；静态不可信） |
| `sub_5951B5(phys, axis, vel)` | setVelocity（.tvmp 桩） |
| `sub_1F99C04(this, mode, ?)` | clearAxis / 轴重置 |
| `sub_1FACE78` / `sub_1FB3237` | getAxis / getAxis2（读轴值） |
| `sub_2170DD1(phys, v)` | 设置某物理量（用于浮空高度 `v262`） |
| `sub_4066A0` / `sub_E8B9C0` | CSafeInt_set / _get（8 字节保护槽：值 + 影子索引） |
| `sub_455D30` | CSafeFloat_get（读 float 位模式） |
| `sub_E78350` / `sub_E782D0` | 帧/时间相关（`this+0x20E8`） |

---

## 10. 与 `/webplay/` 现状逐项比对（只读观察，未改任何 web-client 文件）

对照 `web-client/core/sim/sim.go`（Go/Wasm 内核）与 `web-client/src/dungeonEngine.ts`（TS 地牢引擎）；两者目前是**两套并行物理**。

| 项 | PC A12（本文件静态证据） | `core/sim/sim.go` | `src/dungeonEngine.ts` | 判定 |
|---|---|---|---|---|
| 行走速度表 | 143/119/114/95 | `ExeWalkSpeed*` 同值 | 未统一引用（以 TS 内部为准） | Go：一致 |
| 奔跑速度表 | 286/238/136/114 | `ExeDashSpeed*` 同值 | — | Go：一致 |
| 空中 Y | 114>>1=57、95>>1=47，X 不折半 | `ExeAirSpeedY=57`、`Slant=47`，X=143 | — | Go：一致 |
| 冲刺跳 | X=286、Y=0 | `ExeDashSpeedX=286`、`DashJump` 标志 | — | Go：一致 |
| 重力 | -1500（三处 setAccel(2,-1500)） | `Gravity=1500` | TS 侧按 `m.vz -= 0.42`/tick（TS 自己一套，见 3318-3330） | Go：一致 |
| 速度率缩放 | `getMoveSpeedRate(axis)`（基类虚槽 vtable+0x4E4 = 0x93A630 恒 1.0；子类重写 0x51B3E0 = 1.0 + 25 槽累加）+ `setMoveDir` 属性千分比 `/1000`（`this+0x219C`） | 速度常量×rate（`NewWorld` 里固定取常量，未见 25 槽累加） | — | **差异**：Go/TS 未实现 25 槽累加与属性千分比（若需要逐项对齐，需数据驱动） |
| 起跳 vz | `.tvmp` 不可静态读；PVF `[jump power]`=430 待校准 | 用 `430`（`jumpVelZ`） | TS 侧 `launchVz` 来自外部传入 | **无 EXE 证据**（标注） |
| 受击初速 | reaction 1/2 → 800/400；其它 400；-1 → 0 | `ExeKnockbackHeavySpd=800`、`Default=400`；但实际用 `info.PushAside*3.6`（30→108） | TS 用 `knockbackX` 参数（外部） | **差异**：Go 没有按 reaction 类选 800/400，而是从 push aside 推算 |
| 硬直时间 | `333×(v2[4]×0.01)` 或线性插值取 min；`hitRecoveryMax=2000/hitDelayMax=500/hitDelayMin=0`（运行时） | `exeHitDelayMs` 用同公式（硬编码 2000/500/0，PvE） | TS `hitstunMs = clamp(520 - recov*0.22, 220, 560)` | Go：公式一致但常量硬编码（应按 mode 从 etcparameter 读）；TS：**不一致** |
| 击退减速 | `-1000×speed/delay`（整数截断） | `exeKnockbackAccel` 同式 | TS 不按该式 | Go：一致；TS：差异 |
| 浮空 | `vz = 1FB4D77(...)`；`h = vz²/(2g)`；随机 0.8~1.2（竖直）/0.9~1.1（高度） | `VZ = info.LiftUp*1.58`（无 EXE 证据的 1.58 经验系数） | TS `launchVz` 外部 | **无 EXE 证据**；随机区间是明确静态证据，网页两套均未实现 |
| 水平反弹 | `vx = trunc(vx × -0.2)`、`setVelocity(axis0)`；只 X 轴 | 未见 `-0.2` | TS `m.vz = -m.vz * 0.28`（Z 轴落地弹跳） | **差异**：网页两套都没有 PC 的「水平反弹 -0.2」；TS 的 0.28 是 Z 轴且无出处 |
| hitstop | **未定位独立顿帧函数**；`.atk` 无 hit stop 标签（全 3570 个无 `[hit stop]`/`[hit delay]`；`CAttackInfo+228`=`[human active status rate]`）；`v2[4]` 来源未定位 | `hitstop = 4/4/7` tick（`applyPlayerHit`） | `hitstopTicks = max(…,2)`（`applyHitboxDamage`） | **无 EXE 证据且 Go/TS 数值不一致**；网页 `core.json` 的 `hitStop:60` 是 `extract_pack.py` 默认值，不是 PVF 数据 |
| 起身无敌 | `0x5083F8` 读 `[0x182C108+8*mode]`（PvE 500ms） | `ExeStandUpInvulnMsPvE=500` | — | Go：一致（硬编码） |
| 判定框时点 | 数据层帧驱动（`.ani` 帧 box） | `activeAttackBox` 取当前帧 box | TS 自行盒判定 | 数据层一致；EXE 激活函数未定位 |

> 以上仅记录比对结论，供 captain 分派修复；本轮没有修改 `web-client` 或 `src/main/java`。

---

## 11. 待动态校准项（静态不可得）

1. **起跳初速 `vz`**：`.tvmp` `sub_1FB4D77`（0x1FB4D77）；参数为 `(PVF [jump power]/[jump speed]?, gravity, 100)`；PVF 430 是否等于实际 vz 未证实。另 `sub_507FF0` 冲刺跳分支里 `sub_469340(this)` 作为第二参。
2. **实时重力读取 `sub_1FCE845`**（0x1FCE845）：返回值是否恒等于 -1500（或 -1500×某属性），静态不可读；`h=vz²/(2g)` 的实际 g 依赖它。
3. **物理积分步长/次序**：`.tvmp` 内 `setVelocity/setAccel/clearAxis/getAxis/getAxis2`（0x5951B5、0x216410B、0x1F99C04、0x1FACE78、0x1FB3237）全是混淆桩；tick 是 1/60s 还是毫秒、半隐式还是显式 Euler 未确认（网页 Go 用 60Hz 固定步长，即 16.667ms）。
4. **hitstop 的真实机制**：是否有独立顿帧；`.atk` 无 hit stop 标签（已证实：`Script.pvf` 与 t2 的 `analysis/pvf/scripts/atk.json` 两条独立路径；`hit stop`/`hitstop`/`hit delay` 在 3570 个 `.atk` 中均 0 次），`v2[4]`（`sub_5062F0` 的受击时间基准）由谁填充、单位是什么；网页的 4/7 tick 顿帧与 `hitStop:60` 默认值均无出处。**待 t4 动态校准**（录制原版逐帧）。
5. **25 个 moveSpeed 槽位的具体来源**（装备/时装/称号/宠物？）：`getMoveSpeedRate` 的 `vfunc 0x4E0(i)`、`+264`、`+8*axis+544` 结构对象未追。
6. **属性千分比字段 `CSafeInt(this+0x219C)`** 的来源（角色 moveSpeed 属性）与变化时机；网页侧需按数据（角色属性）驱动。
7. **`CSafeInt(this+0x2494)` 位移总开关**的语义（PvP/保护/浮空/无敌？）。
8. **`sub_56CE30`**（reaction 3 的初速重算）未反编译。
9. **`[push aside]` / `[lift up]` 的消费点**：`loadAtk` 把它们写进 CAttackInfo 某些偏移（+240..+344 等），但 `sub_5062F0` 只读事件负载，没直接乘；需找到从 CAttackInfo → 事件负载的映射。
10. **判定框激活/去重函数**、**单次攻击命中次数**、**背击/浮空命中标志**（`+0x22f0`、`phys+0xdc==4`、`phys+0xe4==4` 的语义）——待 t4 动态校准（数据层 0x0F 攻击框已由 t2 §4.2 证实）。
11. **技能命中/顿帧**（`.skl`）与 `loadAtk` 字段名：PVF key 指针在静态文件中不可读（见 §12），需在 IDA 运行时或对 `.atk`/`.ani` 实际文本做字段对照（t4）。
12. **`sub_506A90` / `sub_507FF0` 的 case 号 → 游戏动作语义**（如 6=移动/walk?、4=浮空?、3=受击?）需实机/协议抓帧确认；本文件只按地址引用。

---

## 12. 不确定性与方法说明

- **伪代码 vs 机器码**：Hex-Rays 的 `this + 2*a2 + 21xx` 是 `_DWORD*` 索引，换算字节偏移与 capstone 反汇编差 0x38（如伪代码 `this+2255` = 字节 0x233C 正确，但 `this+2144` 与 `lea [esi+edi*8+0x2148]` 不一致）。**字段偏移一律以 capstone 的 `lea`/`mov` 字节偏移为准**；本文件对存疑处标注「伪代码显示 this+N（dword）/字节偏移」。
- **CSafeInt 布局**：`sub_4066A0/sub_E8B9C0` 表明每个槽 8 字节：`{value, shadowIndex}`，值经 `dword_1A73A0C` XOR 混淆。因此「dword 索引 ×4 = 字节偏移」只对首字段成立。
- **PVF key 字符串**：`loadAtk`/`loadChr` 中 `sub_4807C0(dword_XXXX)` 读取的全局指针在静态 EXE 里全是 `0x159c2ca1`（运行时才恢复）；`resolve_pvf_keys.py` 尝试解引用失败 → 无法从静态恢复 `.atk`/`.chr` 字段名。**标签名核对以 PVF 原文为准**：全 3570 个 `.atk` 去重 96 种标签（`t1_allatk_tags.txt`），无 `[hit stop]`/`[hit delay]`/`[hitstop]`；`etcparameter.etc` 的 L55/L56 为 `[hit delay time max] 500 500`、`[hit delay time min] 0 0`（`t1_hitstop_matches.txt`）。`web-client/tools/extract_pack.py` 中 `parse_atk()` 把 `hitStop` 默认设为 60，PVF 无对应标签 → 永远是默认值，**不是 PVF 数据**。
- **`.tvmp` 段**：`sub_1FB4D77`、`sub_1FCE845`、`sub_5951B5`、`sub_216410B`、`sub_1F99C04`、`sub_1FACE78`、`sub_1FB3237` 反编译输出为 `__readeflags`/`__writeeflags`/`JUMPOUT` 噪声，不能作为逻辑依据；只用它们的调用点与参数形态。
- **常量 333.0 的含义**：`v2[4]×0.01×333` 得 ms。`v2[4]` 来源未定位（不是 `.atk` 字段）；333 可能是把 `v2[4]` 的百分之一单位换算成 ms 的经验比例（`100 × 333 ≈ 1/3`？），也可能是别的量纲。未进一步求证，按字面记录。
- **PvE 数值**：`etcparameter.etc` 已由本轮 PVF 原文验证 L55 `[hit delay time max] 500 500`、L56 `[hit delay time min] 0 0`（两个值分别为 一般 / PVP）；`hitRecoveryMax=2000`（0x182C0D8）的 PVF 出处待确认；EXE 里这些 CSafeInt 静态为 0，运行时由 PVF 写入。
- **`sub_1E04CB0`、`sub_56CE30`、`sub_50A3C0`、`sub_525BE0`、`sub_547DE0`、`sub_2019595`、`sub_469340`** 等未逐一反编译，只按调用形态推断其作用；文档中标「推断」。
- **Frida/动态校准**：本机可对原版 `DNF.exe` 做 Frida 插桩 / 录屏逐帧对拍；本轮未做动态测量（`.tvmp` 深挖性价比低，建议录制采样）。
- 本文件所有「行 N」引用均指对应 `analysis/ida/*.c` 伪代码文件的行号（Hex-Rays 输出，非可编译源码）。

---

## 13. 复现命令

```powershell
# 常量表（映射 PE 读值）
& "C:\Users\86462\.venvs\dnf-reverse\Scripts\python.exe" analysis\ida\read_motion_consts.py
# 关键区间反汇编 + vtable 引用（capstone）
& "C:\Users\86462\.venvs\dnf-reverse\Scripts\python.exe" analysis\ida\disasm_motion_refs.py
# setMoveSpeed(vtable+0x55c)/setMoveDir(vtable+0x56c) 调用点扫描（全段 scan + FF 9x/Ax 过滤）
& "C:\Users\86462\.venvs\dnf-reverse\Scripts\python.exe" analysis\ida\find_vtable_calls.py
# PVF key 指针解析尝试（结论：静态不可读）
& "C:\Users\86462\.venvs\dnf-reverse\Scripts\python.exe" analysis\ida\resolve_pvf_keys.py
# PVF 原文取证：.atk 标签集合 / hit stop|hit delay 检索 / etcparameter hit delay 参数（只读复用 pvf_reader）
& "C:\Users\86462\.venvs\dnf-reverse\Scripts\python.exe" analysis\ida\t1_pvf_scan.py
# 原始已知地址复核（既有脚本）
& "C:\Users\86462\.venvs\dnf-reverse\Scripts\python.exe" analysis\ida\quick_disasm.py analysis\ida\DNF.exe
```

## 14. 本任务新增/修改的产物清单

| 文件 | 说明 |
|---|---|
| `docs/reverse/motion-physics.md` | 本文件 |
| `analysis/ida/read_motion_consts.py` | 常量读取脚本（PE 映射） |
| `analysis/ida/motion_consts.json` | 常量读取结果（值 + VA + 备注） |
| `analysis/ida/disasm_motion_refs.py` | 区间反汇编 + vtable 引用扫描 |
| `analysis/ida/motion_disasm.txt` | 7 段区间反汇编（walk/air/dashjump/bounce/hit/dash）+ 引用列表 |
| `analysis/ida/find_vtable_calls.py` | vtable 调用点全段扫描 |
| `analysis/ida/vtable_calls.txt` | 0x55c/0x56c 调用点清单（含上下文样例） |
| `analysis/ida/resolve_pvf_keys.py` | PVF key 指针解析尝试脚本 |
| `analysis/ida/pvf_keys_resolved.txt` | 解析结果（全为 0x159c2ca1，说明静态不可读） |
| `analysis/ida/t1_pvf_scan.py` | PVF 原文取证脚本（v2 更正用，只读复用 `pvf_reader.py`） |
| `analysis/ida/t1_atk_tags.txt` | Swordman 85 个 `character/*.atk` 标签统计 + `attack1/2/3.atk` 原文（无 hit stop/hit delay） |
| `analysis/ida/t1_allatk_tags.txt` | 全 PVF 3570 个 `.atk` 的 96 种括号标签统计 + `hit stop/hit delay/human active status rate` 存在性检查（均 no） |
| `analysis/ida/t1_hitstop_matches.txt` | 171,956 个文本类文件的 `hit stop\\|hitstop\\|hit delay\\|human active status` 检索命中（4 文件：etcparameter.etc L55/L56、deathtowerclient.etc L45、skill.chn/kor.str） |

未修改：`web-client/**`、`src/main/java/**`、既有 `analysis/ida/*.c` 伪代码与 `KEY_FUNCTIONS.md` 正文（只在 `KEY_FUNCTIONS.md` 末尾追加「6. 运动/受击/判定补充」一节，见该文件）。

外部证据引用（t2 产物，未在本任务改动）：`analysis/pvf/scripts/atk.json`（3570 个 `.atk` 的文本树；t1 复核 `hit stop`/`hitstop`/`hit delay`/`human active status rate` 全树各 0 次）与 `docs/reverse/combat-skill-damage.md` §2.2（`.atk` 标签→偏移）、§5.1（属性数据入口）、§4.1/§4.2（`.ani` 框与时序）、§9（与 t1 的交叉验证记录）。

## 15. 更正记录

- **2027-01-01（t2 reverse-combat 反馈 + PVF 原文复核）**：初版 §8.1 把 `loadAtk` 行 850 `sub_A51010(0) × 0.01 → CAttackInfo+228` 误判为 `.atk [hit stop]`，并据此把 `web-client/tests/core.json` 的 `hitStop: 60` 当作 PVF 数据。已更正：`+228` 是 `[human active status rate]`；全 PVF `.atk` 无 `[hit stop]`/`[hit delay]` 标签；`hitStop: 60` 是 `extract_pack.py` 的默认值；`etcparameter.etc` 的 hit delay 全局参数为 `[hit delay time max] 500 500`、`[hit delay time min] 0 0`。受影响章节 §0、§1.1、§5.1、§5.3、§8、§10、§11、§12 已同步修订；`v2[4]` 的填充来源改标为「静态未定位」。其余参数/公式（行走、奔跑、空中、冲刺跳、重力、受击初速/减速、浮空随机、水平反弹 -0.2）不受影响。
- **2027-01-01（vtable 槽位更正）**：`setMoveDir` 的 vtable 偏移由初版笔误 `0x564` 更正为 `0x56c`（`0x1201760`）；`find_vtable_calls.py` 已同步并为 `0x56c` 补齐扫描（17 处命中）；`vtable+0x4E4` 槽内容为 `0x93A630`（恒 1.0 桩），`0x51B3E0` 是子类重写版。
- **2027-01-01（t34 收尾，与 t2 §9 对齐）**：确认文档无「`.atk [hit stop]=60 → CAttackInfo+228=0.6`」旧误读（仅 §8.1/§15 保留撤回记录）；`+228` 归 `[human active status rate]`、A12 `.atk` 无 hit stop 标签、独立顿帧机制与真实时长未定位待 **t4 动态校准**、`core.json hitStop:60` 仅 `extract_pack.py:84` 工具默认。补充 t2 的 `analysis/pvf/scripts/atk.json`（3570 个文件）全树检索 0 次作为第二条独立证据；把 `t1_read_atk.py` 引用改为 `t1_pvf_scan.py`；§8.2 补 t2 §4.1/§4.2 的 `.ani` `0x0E`/`0x0F` 框与 `attack1/2/3.ani` 实测（attack1/2 无攻击框、attack3 帧 2/3 有）；§14 增外部证据引用段。
