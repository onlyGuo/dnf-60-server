# 城镇移动与输入触发（t93）：PC A12 的 DASH/奔跑规则

> 触发：用户 2027-01-02 03:43 实机反馈「城镇移动不对：城镇双击方向键 PC 不会加速，但 web 会加速」。
> 结论先行，再给证据。证据等级：**[IDA]** = 本次 IDA 9.5 无头反编译（数据库 `analysis/ida/DNF.exe.i64`，只在 `docs/reverse/t93_work/` 跑了副本，脚本/输出见 §9）；**[PVF]** = 真实 `Script.pvf` 原文；**[实测-用户]** = 用户实机反馈；**[推断]** = 由调用形态/语义推得；**[待证]** = 静态/现有数据不可得，需 t97 动态录屏。
> 写范围：仅 `docs/reverse/**`；未改产品源码/测试/dist。

---

## 0. 结论（TL;DR）

1. **PC 的行走表与奔跑（dash）表属于同一个 CCharacter 对象、同一套 `速度表 × getMoveSpeedRate(axis) × 方向 ±1 × 角色移速千分比` 公式**；奔跑只是在「进入奔跑状态」时把速度槽换成 dash 表：
   - 行走：X=143 / 斜X=119 / Y=114 / 斜Y=95（`0x5082BB` 区，`flt_10D65C0/C4/B8/BC`，t1 §2.2）。
   - 奔跑：X=286 / 斜X=238 / Y=136 / 斜Y=114，地址 **`flt_10D9C4C`(286)、`flt_10D9C50`(238)（本次新确认）、`flt_10D9C48`(136)、`flt_10D65B8`(114)**；设置在 `sub_52CB60` 的 **`switch(m)` case 0xE（m=14，奔跑动作号，推断）** 与 case 6 的入口分支里（§2）；另 t1 的 `sub_7D01B0` case 16 也写同表到另一槽组 `[3159..3165]`（§2.3）。
2. **静态代码里没有找到「城镇禁用 dash」的显式分支**：同一 `sub_52CB60` 同一 this，claim 状态号 14/16/6 与地图无关；跑/走的速度表切换只看状态与 `getMoveSpeedRate`，不看 village/dungeon 标志。**是否允许进入 state 14（dash）由上层状态机/输入层决定**；而 `sub_52CB60` 的唯一直接调用者在 `.tvmp`（保护/虚拟化）段（`0x202C4A5`），**双击方向键 / Shift 的触发判定未能静态定位**（§3）。→ 城镇为什么不会加速：用户实测「城镇双击不加速」是当前唯一可靠行为证据，机制上属于「城镇下输入层没有进入 dash 状态」，而不是「城镇改用了另一套速度表」。
3. **给 Web 的修法（最小、可逆、数据驱动）**：**城镇不消费 `INPUT.DASH`**——`stepTown` 里 `isDashing` 恒为 false（或加 profile 开关 `lineA.input.townDash=false`，默认关），城镇移动只走 walk 表 143/119/114/95；`selfDashing` 恒 false 后动画 ×1.55（`main.ts:4119`）也自然消失。**副本内仍保留现有双击/Shift→DASH**（待 t97 录屏确认 PC 副本触发方式后再校）。
4. **与既有结论的关系**：t1 的 walk/dash 表仍然全部成立（本次是用另一条路径 `sub_52CB60` 再次确认 dash 表与 238/114 两个数据地址，补充了 t1 的常量表）；**MOVE-06「城镇 vs 副本统一」不冲突**（同一 CCharacter 速度体系——本次进一步证实），冲突的是 Web 把它理解成「城镇也消费 DASH」；**MOVE-07「双击方向键→奔跑（DNF 常规）」在城镇被用户实测否定**，副本触发方式待 t97。

---

## 1. 前端现状（只读观察，作为对照基线）

| 位置 | 现状 |
|---|---|
| `web-client/src/input.ts:57` | `dashTapWindowFrames: 16`（约 267 ms @60Hz，来自旧 profile，不是 A12 实证）；`dashKeys: ['ShiftLeft','ShiftRight']` 为 Web 自加 |
| `web-client/src/input.ts:199-222` | 双击左/右在 16 帧窗内 → `dashLatchedDir=±1`；松开该方向且无上/下时清 0；`dashKeys` 或 `dashLatchedDir!==0` → `INPUT.DASH` |
| `web-client/src/main.ts:2274` | `stepTown`：`isDashing = isMoving && (mask & INPUT.DASH) !== 0` |
| `web-client/src/main.ts:2291` | `computeMoveVelocity(prof, {dx,dy, mode: isDashing ? 'dash' : 'walk'}, ...)` → 城镇会走 dash 表 286/238/136/114 |
| `web-client/src/main.ts:2282`、`:4119` | `selfDashing = isDashing`；`animTime = selfDashing ? elapsedMs * 1.55 : elapsedMs`（表现层加速） |
| `web-client/src/main.ts:2312-2317` | 每 12 逻辑帧 `sendTownMove(x, y, dir 3/5, round(hypot(vel.vx, vel.vy)))` → 1:37 的 speed 会随 dash/walk 变化 |
| `web-client/src/dungeonEngine.ts:1902/1994-2002/2012` | 副本侧同样：`INPUT.DASH` → `isDash` → `pDashing`/`pDashJump`/dash 表/`dash` 动画 |
| `web-client/src/input.ts` 默认键位 | `Arrow*` 移动、`KeyC` 跳、`KeyX` 攻、`KeyZ` 技能、`ShiftLeft/Right` 冲刺（Web 固定；PC 键位由 `1:235` 保存，t10 文档） |

> 结论：Web 把「双击 / Shift → INPUT.DASH」做成与场景无关的输入层产出，城镇与副本的 `stepTown`/`dungeonEngine` 都直接消费它 → 城镇出现 286 px/s。这就是用户看到的现象。

---

## 2. PC A12 的行走 / 奔跑速度体系（本次 IDA 新证据）

### 2.1 `sub_52CB60`（0x52CB60，size 5,115）：CCharacter 动作分派 + 速度设置

`sub_52CB60(this, m, a3, a4, a5, ...)` 的形态与 t1 的 `sub_507FF0` 同族：`v209 = sub_E8B9C0(a1 + 2102)`（旧状态 ID，`0x20D8`），`switch(v209)` 处理 13/14/17/18，随后 `switch(m)`（本次动作号）的 case 清单为 **5 / 0xD / 0xE / 0xF / 0x10 / 0x11 / 0x12**（`probe4.txt:332/365/579/991/1037/1095/1238`）；之后 `LABEL_136` **调用 `sub_507FF0(a1, m, v22, a4, a5)`**（`probe4.txt:654`），再进第二个 `switch(m)` 的 case **0 / 4 / 6 / 8**（`probe4.txt` 对应 0u/4u/6u/8u）。→ 同一 `a1`（CCharacter 派生对象）先做高阶处理，再落入 t1 的动作分派；**没有 town/dungeon 参数**。

**case 0xE（状态 14，奔跑/dash）——直接设置 dash 表**（`probe4.txt:577-645`）：

```c
case 0xEu:                                   // 进入/更新状态 14
    sub_4807C0(dword_10D9D1C);               // 读取该状态的动画名（字符串资源）
    if (*((_BYTE *)a1 + 14492) == 0) goto LABEL_87;
    v53 = ...(vfunc+96 取装备/技能对象)+312)+176)+136);   // 两个外观/武器分支
    v54 = ...(vfunc+96 取装备/技能对象)+312)+92)+80);
    if (v53 == 40 || v54 == 50019) { v196 = dword_10D9C54; ... goto LABEL_85; }  // 特定分支的动画名
    v55 = sub_469340(a1);
    if (dword_1932BE8 != 0) { v196 = dword_10D9CF0; goto LABEL_85; }
    if (v55 < 60000) { v196 = dword_10D9CC8; goto LABEL_85; }
    v196 = (v55 >= 100000) ? dword_10D9C7C : dword_10D9CA4;
LABEL_85:
    v57 = sub_4807C0(v196);                   // 动画名
    vfunc+304(a1, v57, 16, 0, 0, 0);          // 设置动画/动作（动画名 v57；第 3 参 16 语义未确认）
LABEL_87:
    *(float *)&a3   = vfunc+1252(a1, 0);      // 轴 0 速度率 = getMoveSpeedRate(0)（同 0x51B3E0 的虚槽）
    *(float *)&v211 = vfunc+1252(a1, 1);      // 轴 1 速度率
    vfunc+268(a1, vfunc+1016(a1));            // 动作/动画序号
    vfunc+1372(a1, a3  * flt_10D9C4C(286),   // X 直线 = 286 × rate0
                     a3  * flt_10D9C50(238),   // X 斜向 = 238 × rate0   ← 本次新确认常量 0x10D9C50=238.0
                     1, 0, 0);
    vfunc+1372(a1, v211 * flt_10D9C48(136),  // Y 直线 = 136 × rate1
                     v211 * flt_10D65B8(114),  // Y 斜向 = 114 × rate1   ← 与行走 Y 共用 flt_10D65B8
                     1, 0, 0);
    ... vfunc+1384(a1, 1, 1, 1000, 1000, 1.0, 1.0);
    sub_1F99C04(a1, 2, 0);                    // clearAxis / 轴重置
```

**要点**
- 这是 `flt_10D9C4C/50/48` 与 `flt_10D65B8` 被乘的实际语义：**dash 状态 14 的 X 直线/斜向、Y 直线/斜向**。t1 记录了 286/136 的数据地址（`flt_10D9C4C`/`flt_10D9C48`），**本次补上 238 的地址 `flt_10D9C50=238.0` 与 Y 斜向 `flt_10D65B8=114`（与行走 Y 共用）**。
- 分支前有 `*((_BYTE *)a1 + 14492)` 与 `v53==40 || v54==50019`、`sub_469340(a1)` 的 60000/100000 阈值：这些是**动画名**（v196 是字符串指针 dword_10D9Cxx）的选择，不改变速度数值；`sub_469340` 是角色某数值（t1 里也作 `sub_1FB4D77` 的参数，值域 60000/100000 更像金币/评分/等级之类的分段），**与地图无关**。[推断：动画变体选择]
- `vfunc+1252` 是 `getMoveSpeedRate` 的虚槽（t1 §2.1 的 0x51B3E0；基类桩 0x93A630 恒 1.0）。→ **速度 = dash 表 × rate(axis)**，与行走同构。
- 没有任何 `town/village/dungeon` 标志参与。

**case 0x10（m=16）——不是 dash 表**（`probe4.txt:1037-1094`）：`sub_52CB60` 的 `case 0x10u` 是**清速度**分支——`vfunc+1732(a1)` 取动作/动画号 → `vfunc+268`，`vfunc+1372(a1, 0, 0,0,0,0,0)` 与 `vfunc+1372(a1, 1, 0,0,...)` 把两轴速度置 0，`vfunc+1384(a1,0,0,1000,1000,1.0,1.0)`、`vfunc+1392(a1,4,4,0)`、`sub_1F99C04(a1, 2, 0)` 清轴；前置还有 `sub_375F6CD` 判定与一个提示/错误返回（`sub_1C3775A`/`sub_C96640`）。**它不写 286/238/136/114**。
> 注：t1 的 `007D01B0_dash_speed.c` case 16 才是「若 `this+3159..3165` 全 0 则写 286/136/238/114 并用它们设 X/Y」——那是 **`sub_7D01B0`（另一虚表 0x120a1fc）的 `this`**，不是本节的 `a1`（`sub_52CB60` 的 a1 在 probe4 中没有 3159 槽引用）。§2.3 已区分。

**case 6（移动）**（`probe4.txt:764-782`）：

```c
case 6u:
    sub_4807C0(dword_10D9A30);
    if (sub_E8B9C0(a1 + 2263) == 0 && v209 == 14) {   // 移动子模式=0 且 旧状态=14(dash)
        a3 = 286; ...; a3 = 238; ...; a3 = 136; ...; a3 = 114; ...   // 写 4 个速度槽
    }
    break;
```
（伪代码对 `sub_4066A0(&a3)` 的槽基址因寄存器调用约定未打印；四个值 286/238/136/114 清楚。）
→ **从 dash（14）切到移动（6）时**，子模式 0 会写入 dash 表；这是「奔跑→行走」过渡里保留 dash 速度槽的逻辑，与 t1 的 `sub_7D01B0` case 6「旧状态=16」同构。

### 2.2 `sub_4DE450` 是「本地玩家」守卫，不是场景判断

`probe5.txt`：

```c
BOOL __thiscall sub_4DE450(void *this) {
  return (*(int (__thiscall **)(void *))(*(_DWORD *)this + 392))(this) == *(_DWORD *)dword_187F25C
      && *(_DWORD *)dword_187F25C != 0;
}
```
→ 判断 `this->vfunc(392) == *dword_187F25C`（全局当前玩家对象）且非空 = **对象是否本地玩家**。t1 里 `sub_4DE450` 被当作「重力/可受重力守卫」引用（`0x6ED340`、`0x6EE080`），其真实语义是本地玩家判定；**与城镇/副本无关**。修正 t1 该表述在语义上的不精确（不影响 t1 的 -1500 常量结论）。

### 2.3 与 t1 的 `sub_507FF0` / `sub_7D01B0` 的关系

- `sub_507FF0`（t1「行走/跳跃/起身主状态机」）：case 0（`0x5082BB`）设行走表 143/119/114/95；case 6（`0x50932F`）在子模式 0 写行走表 143/119/114/95；case 4/5/7/8/9 是受击/浮空/起身/抓取/其它（t1 §9.1）。
- `sub_7D01B0`（t1「冲刺速度设置」）：case 6 在旧状态=16 且子模式=0 写 dash 表 286/238/136/114；case 16 写同表。
- **本次 `sub_52CB60`**：高阶分派（状态 14=奔跑）里再写 dash 表（286/238/136/114），随后在 `LABEL_136` 调 `sub_507FF0`。→ 三者是同一体系的不同层：**`sub_52CB60`（上层动作） → `sub_507FF0`（底层动作） / `sub_7D01B0`（另一类对象的冲刺设置）**，共用同一组常量、同一个 `getMoveSpeedRate` 虚槽（+0x4E4 对应 +1252 见下）。
- 关于 `vfunc+1252`：在 `sub_52CB60` 中被调用来取 `rate0/rate1`；t1 的 `vtable+0x4E4`（0x12016D8→0x93A630，恒 1.0）是同一个虚槽（0x4E4 = 1252）。→ 速度率层与 t1 §2.1 一致。

---

## 3. 输入层：PC 如何产生 DASH（静态能证到哪一步）

| 问题 | 结论 | 证据/等级 |
|---|---|---|
| 游戏是否走 DirectInput8 | 是。`DirectInput8Create` 调用于 `sub_E63440`（0xE63440，`sub_E63440` 调 `DirectInput8Create(hinst, 0x800, &riidltf, this+28, 0)`）与 `sub_E86FE0`（0xE86FE0，`DirectInput8Create(GetModuleHandleW(0), 0x800, &riidltf, this+8, 0)` + `CreateDevice(dword_1341A1C, ...)` + `SetDataFormat`/`SetCooperativeLevel` 等）。`GetAsyncKeyState` 只查 PrintScreen（t4 §5.4）。 | **[IDA] 高**（`probe6.txt`）；t4 已实测 |
| 键位表 | PC 键位由 `1:235`（SAVE_KEY_BINDINGS_CN，160 字节）保存/加载（t8/t10 协议文档）；`sub_E84290` 的 `"Keyboard Mapping"` 是读 **注册表** `HKCU\software\microsoft\windows\currentversion\...` 的输入法状态（`RegOpenKeyExA/RegQueryValueExA(aKeyboardMappin)`），与游戏键位无关；`sub_C7EA90` 是 `CNRDBaseInterface::procHotKey`（技能热键，遍历 dword_181C790–dword_181C840 的 HOTKEY 数组，`sub_4689D0(...,12902/12930/12938)`）；`sub_5EB9D0` 是 `LockKeys`（新手引导锁键）。 | **[IDA] 高**（`probe1.txt`/`probe2.txt`） |
| 双击方向键 / 独立冲刺键（Shift）在哪判定 | **静态未定位**。全数据库字符串中无 `dash`/`sprint` 相关的键位/输入标签（只有 `CNDash` 等技能/特效类名与 `Dash.ani` 动画名）；`sub_52CB60` 的唯一直接调用点 `0x202C4A5` 在 `.tvmp`/保护段（`0x1BF2000-0x3885000`，perm 7），无法静态反编译；扫描全代码段 `call [reg+0x134]`（vtable+308 状态设置，`sub_52CB60` case 14/16 用 +308 设置状态）375 处，没有直接 `push 0xE` 的清晰命中。 | **[IDA] 中**：不能证明「没有双击/Shift」，只能说静态路径没有暴露 |
| 双击窗口/键位 | 16 帧窗是 Web 旧值（`ch12.lineA.json input.dashTapWindowFrames=16`），**不是 A12 实证**；PC 键位（方向键、跳跃 C、攻击 X 等）待 t97 录屏/`1:235` 实测 | **[待证]** |
| 为什么城镇双击不加速 | 静态无「城镇禁用」硬门控；机制上只能是**城镇下上层没有把角色置入 state 14/16（dash）**，或输入层在城镇不把双击/Shift 映射为奔跑。用户实机反馈（城镇双击不加速）与「PC 没有双击/城镇不触发」均吻合，需 t97 区分。 | **[实测-用户] + [推断]** |

> 补充：`sub_52CB60` 在 case 0xE（14）里通过 `vfunc+1372` 设速度、`sub_1F99C04(a1,2,0)` 清轴，**这些代码本身不看地图**；若 PC 城镇允许 dash，则会以 286 跑。用户实测说明**城镇实际没有进入 14**，或进入了但被上层限制 —— 静态侧两种都不能直接证，但都指向同一修法（城镇不消费 DASH）。

---

## 4. 城镇 vs 副本：是否同一速度体系

| 项 | 结论 | 证据 |
|---|---|---|
| 是否同一 CCharacter 对象/同组常量 | **是**。`sub_52CB60` 的 `a1` 与 `sub_507FF0` 的 `this` 为同一对象（`LABEL_136` 直接传 `a1`）；状态 ID `CSafeInt(a1+0x20D8)`、子模式 `CSafeInt(a1+0x235C)`、速度槽 `+0x233C/44/4C/54` 都在该对象内；常量 `flt_10D65C0/C4/B8/BC`(143/119/114/95) 与 `flt_10D9C4C/50/48`+`10D65B8`(286/238/136/114) 都在这套动作代码里被乘。（t1 的 `sub_7D01B0` 另有它的 `this+3159..3165` dash 槽组，属于另一虚表 `0x120a1fc` 的对象；`sub_52CB60` 的 a1 未见 3159 槽引用。） | **[IDA] 高**（`probe4.txt`、`probe3.txt`、`007D01B0_dash_speed.c`） |
| 有没有「城镇/副本」分支改速度 | **未找到**。`sub_52CB60`/`sub_507FF0`/`sub_7D01B0`/`sub_5AEAB0` 里没有 village/dungeon 标志参数或全局读取；`sub_4DE450` 是本地玩家判定（§2.2）。速度只由「状态号/子模式/rate/方向/千分比」决定。 | **[IDA] 中**：未找到≠不存在（可能在 `.tvmp` 段的上层） |
| 城镇下是否存在状态 14 | 静态不可证；用户实测表明城镇双击不进入/不加速。 | **[实测-用户]** |
| 与 t10 `MOVE-06` 的关系 | **不冲突**：`MOVE-06` 只说「城镇与副本用同一 CCharacter 速度体系」（本次证实：同表、同函数、同公式），它并没有说「城镇会消费 DASH」。冲突的是 Web `stepTown` 把 `INPUT.DASH` 当奔跑——PC 城镇不这样。 | — |
| 与 t10 `MOVE-07` 的关系 | **部分被用户实测否定**：MOVE-07 写「双击方向键 → 奔跑（DNF 常规）」，但城镇实测不成立；副本内是否「双击→奔跑」仍待 t97（t4 输入注入未生效、t8 未实测键位）。Web 自加的 Shift 冲刺、16 帧窗均无 A12 依据。 | **[实测-用户]/[待证]** |
| 与 t1 的关系 | **不冲突**。t1 的行走/奔跑速度表仍成立（本次再次独立确认 dash 表并补 `flt_10D9C50=238` 地址与 Y 斜向 `flt_10D65B8=114` 共用）。t1 把 `sub_4DE450` 描述为「重力/可受重力守卫」应更正为「本地玩家判定」；不改 -1500 常量结论。 | — |

---

## 5. Web 修法（明确、最小、数据驱动）

**目标行为**：城镇内方向键移动恒为行走表（143/119/114/95 × rate × attr/1000）；不因双击方向键或 Shift 加速，不播放 dash 动画加速；`1:37` 上报的 speed 随之为行走速度。副本内暂保持现有双击/Shift→DASH（等 t97）。

### 5.1 方案 A（推荐，最小改动，先按用户实测止血）

1. `web-client/src/main.ts` `stepTown`（约 2274 行）：
   ```ts
   // 城镇不消费 DASH：PC 实测双击方向键不加速（t93）；奔跑表只在副本使用。
   const isDashing = false
   ```
   或更数据驱动：`const townDash = this.physicsProfile.lineA.input.townDash === true; const isDashing = townDash && isMoving && (mask & INPUT.DASH) !== 0`，并在 `src/data/profileData.ts`/profile 里加 `townDash: false`（默认关，便于后续换 PVF/版本或 t97 若发现城镇可冲刺再开）。
2. 连带影响自动收敛：
   - `selfDashing = isDashing` → false；`main.ts:4119` 的 `animTime = selfDashing ? elapsedMs*1.55 : elapsedMs` 不再加速（dash 动画选择 `selfMotion` 仍为 `'move'`）。
   - `main.ts:2291` 的 `mode: isDashing ? 'dash' : 'walk'` 恒为 `'walk'` → `computeMoveVelocity` 取 walk 表 143/119/114/95，斜向按轴取 119/95。
   - `1:37` speed：`round(hypot(vel.vx, vel.vy))` 由 dash 值变为 walk 值。以 `attr=850`（`attrScale=0.85`，`rate=1.0`）为例：
     - 直线右：旧 dash 286×0.85=**243.1→243**；新 walk 143×0.85=**121.55→122**。
     - 斜向右下：旧 √(238²+114²)=263.894×0.85=**224.3→224**；新 √(119²+95²)=152.269×0.85=**129.4→129**。
     - `attr=1000` 时对应：直线右 dash 286→walk 143；斜向右下 dash √(238²+114²)=263.894→**264**、walk √(119²+95²)=152.269→**152**；竖直 dash 136→walk 114。公式：`round(hypot(baseX, baseY) * rate(axis) * attr * speedRateScale)`，`base` 取 walk 表。
3. 输入层可选（更贴近「场景区分」）：在 `InputSampler.sampleFrame()` 不区分场景（保持纯输入），由 `stepTown` 丢弃 DASH；若要避免影响副本，方案 A 已经只在 town 忽略，副本 `dungeonEngine` 不变。**不建议**在 `input.ts` 直接删掉双击/Shift（副本仍可能用；且输入层不应耦合场景）。
4. 单测/验收（由实现方执行，本任务不改测试）：
   - 城镇：按住右 60 tick 位移=143×attr/1000（attr=1000→143px）；右键双击后 60 tick 位移仍=143（不得 286）；Shift+右 60 tick 位移=143；斜向=119/95 每轴。
   - 城镇 `1:37`：`speed = round(walk 速度)`（直线 143×attr/1000；斜向 152×attr/1000）；停步 speed=0。
   - 副本：现有双击/Shift→DASH 行为回归不变（暂保留）。

### 5.2 方案 B（更严格，等 t97 后）

若 t97 录屏确认 PC **副本**是「双击方向键→奔跑」而 **Shift 不是**（或 PC 是另一独立奔跑键），则：
- 把 `dashKeys` 从默认键位移除/配置化（`lineA.input.dashKeys=[]`），只保留双击；
- 双击窗口按 t97 实测校准（16 帧待替换）；
- 城镇仍不消费 DASH；副本按实测结果决定是否保留双击。
- 若 t97 发现 PC 城镇也可奔跑（与用户记忆不符），只需把 profile 的 `townDash` 打开并保留 dash 表即可——方案 A 的开关设计已兼容。

### 5.3 不要做的事

- 不要为了「城镇不加速」去改 walk/dash 表（t1 的表是同一 CCharacter 体系，副本要用）。
- 不要把 `selfMotion` 改成 `'dash'` 之外的动画名（PC 城镇在 state 6/移动态；`Dash.ani` 只在进入 dash 状态 14/16 时由 `vfunc+304` 播放，见 §2.1）。
- 不要动 `dungeonEngine` 的 dash 路径（本任务未证实副本禁用；t97 再定）。

---

## 6. 与各文档结论的一致性检查

| 文档/结论 | 是否冲突 | 说明 |
|---|---|---|
| `docs/reverse/motion-physics.md` §2（walk 143/119/114/95、dash 286/238/136/114） | 不冲突，加强 | 本次从 `sub_52CB60` case 0xE 再次确认 dash 表与常量：补 `flt_10D9C50=238.0`；Y 斜向用 `flt_10D65B8=114`（与行走 Y 同址）；X 斜向 238→`flt_10D9C50`、Y 直线 136→`flt_10D9C48`。 |
| `motion-physics.md` §4.1「`sub_4DE450` 是守卫」 | 措辞需精确 | 实际是「本地玩家判定」（`this->vfunc(392)==*dword_187F25C && 非0`）；不影响 -1500 常量与调用点。 |
| `docs/compare/web-vs-pc.md` MOVE-06「城镇 vs 副本统一」 | 不冲突 | 同一 CCharacter 速度体系（同表同函数），本次进一步证实；PC 没有「城镇换另一套速度」，但 PC 城镇也不消费 DASH。 |
| `web-vs-pc.md` MOVE-07「双击方向键→奔跑（DNF 常规）」 | **被用户实测部分否定** | 城镇不成立；副本待 t97。Web 的 Shift 冲刺与 16 帧窗均无 A12 证据。 |
| `docs/reverse/protocol-boundary.md` / t8：1:37 `u16 x,u16 y,u8 dir,u16 speed` | 不冲突 | speed 随 walk/dash 变（§5.1）；修法后城镇上报 walk 速度。 |
| t4 `tvmp-calibration.md`：DirectInput 注入未生效、键位未实测 | 不冲突 | 本次静态确认 DirectInput8 路径（`sub_E63440`/`sub_E86FE0`），但双击/Shift 判定仍未能静态定位 → 仍待 t97。 |

---

## 7. 不确定性 / 待 t97 动态校准

1. **双击方向键 / Shift 的真实判定**：静态未定位（触发点在 `.tvmp` 段 `0x202C4A5` 的上层或输入映射表）；窗口 ms、是否双击、是否有独立键（Shift/CapsLock?）、`1:235` 默认键位内容均待 t97。
2. **城镇为什么禁止 dash**：静态无门控分支；可能是输入层在城镇不触发，也可能是上层状态机限制。两种都支持「城镇不消费 DASH」的修法，但机制表述留给 t97。
3. **`sub_52CB60` 的 m=14 与 t1 `sub_7D01B0` 的 case 16**：`sub_52CB60` 的 `case 0xE`(m=14) 设 dash 表并带大量动画名分支（`dword_10D9C54/10D9CF0/10D9CC8/10D9C7C/10D9CA4`）；`sub_52CB60` 的 m=16（case 0x10）是清速度；写 `this+3159..3165` dash 槽组的是 `sub_7D01B0` case 16（另一 `this`）。m=14 是否就是「按方向键奔跑」的动作号、以及 `sub_7D01B0` 对象的类归属，需动态确认。
4. **`sub_469340(a1)` 的 60000/100000 阈值**：只影响动画名选择（推断），不影响速度；语义待确认。
5. **`sub_7CD840`/`sub_7CD380`**：本次反编译看到（`sub_7CD380` 访问 `a1[3691]` 子状态与距离 120、调用 `sub_1FB4D77` 等），怀疑是别的系统（自动/交互/投技），与 dash 无关，未继续追。
6. **`.tvmp` 层**：`sub_52CB60` 的调用点 `0x202C4A5` 在保护段，无法静态；上层输入→state 14 的链路需动态（t97 录屏 + 必要时 Frida 断 `sub_52CB60`/`sub_507FF0` 入口读 `m` 与 `v209`）。

---

## 8. 对 MOVE-06 / MOVE-07 / t1 的更新建议（文档级，未改 t1 文档）

- `MOVE-06`：保留「同一 CCharacter 速度体系」；补一句「城镇/副本的分歧不在速度表，而在是否进入 dash 状态；PC 实测城镇双击不加速（t93）」。
- `MOVE-07`：状态改为「城镇：双击/Shift 均不加速（用户实测 + t93 修法）；副本：双击→奔跑待 t97；Shift 为 Web 自加、无 A12 证据；16 帧窗无实证」。
- `motion-physics.md` §4.1 / §11：把 `sub_4DE450` 的「守卫」描述精确为「本地玩家判定」；可补 `flt_10D9C50=238.0`（dash X 斜向）与 dash Y 斜向 `flt_10D65B8=114`。

---

## 9. 复现与本次产物（均在 `docs/reverse/t93_work/`，只读分析）

| 文件 | 内容 |
|---|---|
| `t93_ida_probe.py` → `probe1.txt` | IDA 无头第 1 轮：关键字字符串（178 条）、函数名（6 条：`DirectInput8Create` 等）、`Keyboard Mapping`/`LockKeys`/`procHotKey`/`[TOWN]` 的 xref |
| `t93_ida_probe2.py` → `probe2.txt` | 第 2 轮：反编译 `sub_E84290`（注册表输入法检查）、`sub_C7EA90`（procHotKey）、`sub_5EB9D0`（LockKeys）；`507FF0`/`506A90` 等 xref；速度常量 xref |
| `t93_ida_probe3.py` → `probe3.txt` | 第 3 轮：反编译 `sub_52CB60`/`sub_7CD380`/`sub_52F820` 概览与调用者 |
| `t93_ida_probe4.py` → `probe4.txt` | 第 4 轮：`sub_52CB60` 完整伪代码（1,285 行），含 case 0xE 的 286/238/136/114 设置 |
| `t93_ida_probe5.py` → `probe5.txt` | 第 5 轮：`sub_4DE450`（本地玩家判定）、`sub_7CD840`、`sub_C846B0`、vtable `0x120a1fc` 周边 |
| `t93_ida_probe6.py` → `probe6.txt` | 第 6 轮：`sub_E63440`/`sub_E86FE0`（DirectInput8Create 调用）、`sub_528B27`（6 字节 tvmp 桩） |
| `t93_ida_probe7.py` → `probe7.txt` | 第 7 轮：`sub_52CB60` 调用点所在函数确认（`0x202C4A5` 无常规函数，位于 `.tvmp` 段 `0x1BF2000-0x3885000` perm 7） |
| `t93_scan_submode.py` → `scan_submode.txt` | 静态扫描 `+0x235C`（子模式）、`+0x233C/44/4C/54`（速度槽）、`+0x313C` 的立即数引用 |
| `t93_scan_setstate.py` → `scan_setstate.txt` | 扫描 `call [reg+0x134]`（vtable+308）375 处，无直接 `push 0xE` 命中 |
| `pvf_town_scan.txt` | PVF `etc/*` 138 个文本文件中 dash/奔跑 关键词（125 条，多为技能/特效/动画名；无城镇禁用配置）；`swordman.chr` 的 `[dash motion] Animation/Dash.ani` |
| `DNF.exe.i64`（副本） | 仅用于本轮无头探查，**用完已删**（683 MB，避免污染仓库）；原始数据库未改 |

**复现**：`ida.exe -A -S<脚本> -L<日志> docs\reverse\t93_work\DNF.exe.i64`（9.5，打开副本约 16–30s；原数据库 `analysis/ida/DNF.exe.i64` 未触碰）。脚本内把输出写到同目录 `probe*.txt`。

**本轮结论的证据等级汇总**
- [IDA] 高：dash 表 286/238/136/114 在 `sub_52CB60` case 0xE 用 `flt_10D9C4C/50/48` + `flt_10D65B8` 乘 rate 设置；`0x10D9C50=238.0`；`sub_507FF0` 由 `sub_52CB60` 在 LABEL_136 调用；`sub_4DE450`=本地玩家判定；`sub_E63440`/`sub_E86FE0`=DirectInput8Create；`sub_E84290`=注册表输入法检查；`sub_C7EA90`=procHotKey。
- [IDA] 中：`sub_52CB60` 调用点在 `.tvmp`（`0x202C4A5`）→ 上层不可静态；未找到城镇/副本门控。
- [实测-用户]：城镇双击方向键不加速。
- [待证]：双击/Shift 触发、窗口、键位默认值、副本触发方式、1:37 精确数值（t97）。
