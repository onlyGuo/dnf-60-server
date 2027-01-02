# PC A12 音效系统（t132）：播放链路、audio.xml 语义与事件触发

> 触发：用户 2027-01-02 12:13 反馈 web 端「音效没有、打击感没有、技能效果没有，还是缺失很多」。
> 本文是**证据侧 A**：用 IDA 9.5 无头反编译 `DNF.exe`（`analysis/ida/DNF.exe.i64` 的临时副本，见 §9）+ 真实 `Script.pvf`/`audio.xml` 原文，给出 PC 的播放链、`audio.xml` 标签语义、`.ani/.atk/.mob` 音效字段与按事件来源表，并与 web 现状只读对照。
> 证据等级：**[IDA] 高** = IDA 反编译伪代码/常量直接证实；**[IDA] 中** = 由调用形态/字符串引用推断；**[PVF] 高** = 真实 PVF/audio.xml 原文统计；**[实测-用户]** = 用户反馈；**[待证]** = 静态不可得，需 t4/t97 动态或后续逆向。
> 写范围：仅 `docs/reverse/**`；未改产品源码/测试/dist/Java/game-files/PVF。

---

## 0. 结论（TL;DR）

1. **PC 音效引擎**：老 FMOD 3（`FSOUND_*` 导入，thunk 在 `0xF6D9xx`）+ 一套 nengine 的 DirectSound 封装（`DirectSoundCreate8`、RTTI `ISoundSystem@nengine` / `CNSoundSystemDirectSound@nengine` / `CNSoundTagDirectShow@nengine` / `CNDirectSoundWave@nengine` 等，`dnf_dump.json` 字符串）。实际音效播放走 **FSOUND**：核心播放函数 `sub_EA2930`（0xEA2930，1115 B），公开播放入口 `sub_EA3AD0`/`sub_EA3CB0`/`sub_EA3F10`，每帧更新 `sub_EA3F80`→`sub_EA3CE0`。**[IDA] 高**
2. **audio.xml 解析**：顶层元素分派（`Random`/`Ambient`/`Music`/`Effect` 及 `GROUP`/`ITEM`）的字符串引用落在 `.tvmp` 保护段（`sub_3875DBA`/`sub_386C72B`/`sub_3876463`，段 3 `0x1BF2000-0x3885000` perm 7），**不可静态读**；但**属性级解析函数在主代码段且已反编译**：`sub_EA62A0`（`PRIORITY`/`VOLUME_ADJUST`/`VOLUME_ADJUST_RANGE`/`LOOP_TIMES`/`LOOP_DELAY`/`LOOP_DELAY_RANGE`）、`sub_EA6EE0`（`IN`/`LOOP`/`OUT`/`CROSSFADE_TO_OUT`）、`sub_EA7150`（`FILE`）、`sub_EA7470`（`FILE`/`MINDIST`/`MAXDIST`/`CASCADETAG`）、`sub_EA7AE0`（RANDOM 子项 `TAG`+`PROB`）、`sub_EA7D20`（GROUP 子项 `TAG`+`DELAY`+`DELAY_RANGE`）。**[IDA] 高（属性级）/[IDA] 中（顶层）**
3. **`.ani` 音效是帧属性 tag `0x10 = PLAY_SOUND(u32 len + string)`**（web `pvfFormat.ts` 与 `ani_parser_v2.py` 均已解析此 tag 并产出帧 `sound` 字段）：117,679 个 `.ani` 中 **812 个文件 / 1,102 帧** 带 sound，**537 个 distinct 标签**，1,097/1,102 帧的 sound 在 audio.xml 中存在。带 sound 的帧是**逐帧触发**（帧进入/播放时按标签查 audio.xml）；但剑士玩家的**普攻三段、move/dash/jump/stay/damage1/down、jumpattack 的 `.ani` 全部不含 sound** → 这些动作音不是 `.ani` 自带，而是**代码/武器/数据事件触发**（`SM_ATK_*`、`SM_DMG_*`、`SM_JUMP` 等 audio.xml 标签）。**[PVF] 高 / [IDA] 中（读取 0x10 后调播放的 EXE 函数未定位，[待证]）**
4. **`.atk` 音效字段是 `[hit wav]`**（值带反引号，如 `HIT_SOUND`/`STAFF_HIT`/`KICK_AX_HIT`/`AXE_DMG`…）；t2 已确认它写入 `CAttackInfo+352`（wstring，语义「命中时输出的效果音标签」）。**`.skl` 无 sound 字段**（171 个 swordman `.skl` 全扫 0 命中；skl.json 也无），**`.chr` 无 sound 字段**；**`.mob` 有 5 组 sound 字段**：`[damage sound]`(486)、`[die sound]`(469)、`[appear sound]`(264)、`[ambient sound]`(175)、`[attack sound]`(174)（另有 `[throw sound]` 见原文）。**[PVF] 高 / [IDA] 高（t2 字段偏移）**
5. **web 现状（只读）**：`audio.ts` 有 `playBgmTag`/`playSfxTag`（SFX 走 Web Audio，gain 0.65）；`pvfWorker.loadAudioXml()` 只解析 MUSIC/EFFECT/AMBIENT 的 `ID`/`FILE` 与 RANDOM 的随机表，但 **RANDOM 子项用 `ID="…"` 抽取是错的**——audio.xml 的 RANDOM 子项是 `<ITEM TAG="SM_ATK_01" PROB="33"/>`（**`TAG=`**），实测 web 解析后 **random map 为 0 条**（1298 组全丢，正确解析应为 1297 组）。`playSfxTag` 只在 NPC 语音（`talkWav`/`farewellWav`）与可破坏物（`hitWav`/`destroyWav`）被调用，BGM 走 `playBgmTag`；**没有任何攻击/命中/受击/死亡/技能/跳跃/脚步/拾取/UI 音效调用**。Go 核心 `core/sim` 已生成 `Events{kind:"sfx"}`（命中 `kata_hit_01.wav`、跳跃 `sm_jump.wav`、语音/武器声），但 TS 侧 `SimEvent` 只有类型定义、**无人消费**；`pvfFormat.ts` 解析出的帧 `sound` 字段也**无任何消费者**。**[只读观察]**
6. **修法建议（优先级见 §7）**：先修 RANDOM 解析（`TAG=`+`PROB`），再按事件接入 `playSfxTag`：命中（`.atk [hit wav]` + `.mob [damage sound]`/玩家 `R_SM_DMG`）、死亡（`SM_DIE`/`.mob [die sound]`）、普攻/技能挥砍（`R_SM_ATK`/帧 `sound`）、跳跃（`SM_JUMP`）；再补 `.ani` 帧 `sound` 消费、`.mob` 其余 sound、拾取/UI/AMBIENT/GROUP/DELAY/LOOP。

---

## 1. PC 音效引擎：导入与对象

### 1.1 FSOUND（FMOD 3.x）导入（`probe1.txt`，thunk 在 `0xF6D9xx`）

| 导入 | thunk | 用途 | 调用者（[IDA] 高） |
|---|---:|---|---|
| `_FSOUND_Init@12` | 0xF6D942 | 初始化 | `sub_386A43A`（.tvmp 段） |
| `_FSOUND_PlaySoundEx@16` | 0xF6D9C6 | **播放样本（核心）** | `sub_EA2930`（0xEA2930） |
| `_FSOUND_SetVolume@8` | 0xF6D96C | 设声道音量（0..255） | `sub_EA2930`、`sub_EA2050`、`sub_EA1C00`、`sub_EA2180`、`sub_EA2550`、`sub_387917F` |
| `_FSOUND_SetPan@8` | 0xF6D9C0 | 设声像（-255..255） | `sub_EA2930` |
| `_FSOUND_SetPriority@8` | 0xF6D9A8 | 设优先级（0..254） | `sub_EA2930`、`sub_38715C0` |
| `_FSOUND_StopSound@4` | 0xF6D966 | 停声道 | `sub_EA2930` |
| `_FSOUND_SetPaused@8` | 0xF6D972 | 启动/暂停（PlaySoundEx 先 paused=1 再 SetPaused 0） | `sub_EA2930` |
| `_FSOUND_Sample_Load@20` | 0xF6D9D8 | 加载 wav 样本到内存 | `sub_EA4E20`、`sub_EA5160` |
| `_FSOUND_Sample_Free@4` | 0xF6D9DE | 释放样本 | `sub_EA4E20`、`sub_EA5060`、`sub_EA5160` |
| `_FSOUND_Stream_Open@16` | 0xF6D996 | 打开音频流（BGM） | `sub_EA69A0`（0xEA69A0）等 |
| `_FSOUND_Stream_PlayEx@16` | 0xF6D9AE | 播放流 | `sub_386A10B`（.tvmp 段） |
| `_FSOUND_Stream_Stop@4` / `_Close@4` | 0xF6D978 / 0xF6D990 | 停/关流 | `sub_3872F81`、`sub_387726E`、`sub_EA67C0`、`sub_EA69A0` |
| `_FSOUND_Update@0` | 0xF6D9D2 | 每帧驱动 | `sub_EA3F80`（0xEA3F80） |
| `_FSOUND_Close@0` | 0xF6D9CC | 关闭 | `sub_3875F02`（.tvmp 段） |

另有 `__imp_DirectSoundCreate8`（0x10A506C）由 `0xE9188C` 调用；RTTI 字符串见 `dnf_dump.json`（`ISoundSystem@nengine`、`CNSoundSystemDirectSound@nengine`、`CNSoundTagDirectShow@nengine`、`CNDirectSoundWave@nengine`、`CNSoundFloor`、`CNRDSoundTool`）。→ A12 同时带 FMOD 3 播放与 nengine DirectSound 封装两套；**实际播放经 `sub_EA2930`→`FSOUND_PlaySoundEx`**。[IDA] 高

### 1.2 音频管理器对象（`this`）关键字段（由 `sub_EA2930`/`sub_EA3CE0` 反推）

| 字段（以 this 为基） | 含义 |
|---|---|
| `*(int*)this` | 声道槽数量（槽表 1：`this+28`/`+32` 起，步长 56 字节） |
| `*(this+1)` | 第二槽表数量（`this+7196` 起，步长 56） |
| `this+7252`（dword idx 1813） | 每个槽对应 FSOUND channel handle 数组 |
| `*(this+1963)` | 同一标签最大同时发声数上限（超过 `v35 >= limit` 则拒绝） |
| `this+1951` | 「听者位置」对象（调用其 vtable+4 取当前坐标） |
| `*(float*)(this+1964)` | 距离→衰减的比例系数 |
| `*(this+1952)` | 基础音量偏移（与 `VOLUME_ADJUST` 相加进入音量公式） |
| `this+7860` | 全局单例标签（`sub_EA3F10` 播放的固定音） |
| `dword_1AAFADC` | 全局音频管理器/状态（`sub_BA2080` 调 `EA3F10(dword_1AAFADC, …)`；`sub_EA5160/EA4E20` 读写其 +7768/+7800/+7844 等缓存状态） |

槽结构（56 B）由 `sub_EA2930` 写：`+28(a2 标签 ptr)`、`+32(占用标志)`、`+40(通道组 id?)`、`+56(a4)`、`+68/+72(距离/音量状态)`、`+60/+64(a5/a6)` 等。

### 1.3 播放核心 `sub_EA2930`（0xEA2930–0xEA2D8B，1115 B）

```c
int __thiscall sub_EA2930(char *this, _DWORD *a2, int a3, int a4, int a5, int a6)
// a2 = audio.xml 的「标签对象」；a3 = 待播放实例（含 sample 指针/vtable）
```

流程（`probe3.txt` / `probe5.txt` 全文）：
1. `if (sub_EA1A10(a3))` → 取实例坐标，与听者（`this+1951` 的 vtable+4）求 `|x差| * *(float*)(this+1964)` = **距离衰减值 `v34`**。
2. `if (a2[10] != -1)`：遍历槽表，凡 `槽.声组 == a2[10]`（同组/同 id）者 `FSOUND_StopSound` 停掉旧实例并清槽（**同标签互斥/单实例语义**）。
3. 统计同标签 `a2` 正在播放数量 `v33/v35`；若 `v35 >= *(this+1963)` → 拒绝，回调 `a3` 返回。
4. 找空闲槽 `v36`；无空闲则选占用且距离更近的槽 `v8`（抢占，先 `FSOUND_StopSound`）。
5. 若 `v33 < a2[20]`（该标签的并发上限；由 `audio.xml` 的 `IN`/结构决定）：
   - `v20 = FSOUND_PlaySoundEx(-1, *(a3+24)+32 的 sample, 0, 1)` —— **先 paused=1 创建声道**；
   - 记录通道到槽；`FSOUND_SetPriority(v20, clamp(254 - |dist|/5, 0, 254))`；
   - 音量：`v27 = (*(this+1952) + sub_EA5F40(a2)) - |dist| * 2.5`，clamp `[-10000, 0]`；`v29 = 255*(v27+10000)/10000`，clamp `0..255` → `FSOUND_SetVolume(ch, v29)`；
   - 声像：`v30 = (dist * 30.0 * 0.0255 + 255.0) * 0.5`，clamp `[-255, 255]` → `FSOUND_SetPan(ch, v30)`；
   - `FSOUND_SetPaused(ch, 0)` 开始播放；记录 a5/a6。
6. `else`（超过 `a2[20]`）：取 `a2[22..]` 的级联标签字符串，`sub_EA3AD0(cascade, …)` 递归播放级联音效，并回调 a3 返回（**级联/替换**语义）。

常量（`ida_bytes` 读值）：`flt_10D3B74 = 2.5`（距离→音量每 px 2.5 单位）、`flt_1106A08 = 30.0`、`flt_134798C = 0.0255`、`flt_10D2F98 = 255.0`、`flt_10D5824 = 0.5`（pan 公式）；`flt_10C99A4 = 100.0`、`flt_10C99B4 = 1000.0`（audio.xml 属性换算）。**[IDA] 高**

随机音量：`sub_EA5F40(a2)`（39 B）：
```c
if ((int)*(this + 3) <= 0) return *(this + 2);
return *(this + 2) + rand() % (2 * *(this + 3)) - *(this + 3);
```
→ `a2[2]` 基础值 ± `a2[3]` 随机（对应 audio.xml `VOLUME_ADJUST` 与 `VOLUME_ADJUST_RANGE`）。**[IDA] 高**

### 1.4 公开入口

| 函数 | 地址/大小 | 语义 |
|---|---|---|
| `sub_EA3AD0` | 0xEA3AD0 / 244 B | **播放入口**：`(this, a2 tag, a3, a4, a5, a6, a7, a8, a9)`。`a2` 非空且 **`a5 <= 0`** 时：`v12 = (*a2+8)(a2, a3..a8)` 取实例 → `v12+4` 为类型：`==1` → `if(a3) *(v12+544)=a3; sub_EA2930(this, a2, v12, a4, a7, a8)`（**真正播放**）；`==2` → `sub_3870814(...)` 或回调释放。**`a5 > 0`** 时把参数压入 `this+7832` 的队列（`sub_9304F0`、`sub_EA4800(1)`）→ **延迟播放**（对应 `DELAY`/`DELAY_RANGE`）。 |
| `sub_EA3CB0` | 0xEA3CB0 / 48 B | 包装：`if (a2) sub_EA3AD0(this, a2, a3..a9)`；被 `sub_EA6190` 调用。 |
| `sub_EA3F10` | 0xEA3F10 / 102 B | 取 `*(this+7860)` 单例 → `(*v+8)(v,0..0,a2)` → 类型 1 → `sub_EA2930(this, v3, v5, 0, 0, 0)`；被 `sub_BA2080`（`sub_EA3F10(dword_1AAFADC, a1)`）调用。 |
| `sub_EA3CE0` | 0xEA3CE0 / 231 B | **每帧更新**：队列到期（`v5[5] -= a2`，<=0 时 `sub_EA3AD0` 播放并从队列摘除）；遍历两张 56 B 槽表调 `sub_EA2550`（音量/渐变更新）。 |
| `sub_EA3F80` | 0xEA3F80 / 80 B | 调 `FSOUND_Update()` 后 `sub_EA3CE0`；被 `sub_1CEB871` 调用（调用链在 .tvmp 段）。 |
| `sub_386498C` | 0x386498C（.tvmp 段，不可读） | 调 `sub_EA3AD0`（字符串引用 Random/Ambient/Music/Effect 的解析器同在 .tvmp 段）。 |

**采样加载**：
- `sub_EA4E20`（0xEA4E20，574 B）：`_wfopen` 一个文本清单，`fscanf("%s %d")` → `FSOUND_Sample_Load(-1, path, 0x80000, offset, size)`；记录内存 `this+13`；清旧样本（`FSOUND_Sample_Free`）；调用者 `sub_D899F0`。
- `sub_EA5160`（0xEA5160，760 B）：按 tag 名（wstring）查缓存 → 未命中则 `FSOUND_Sample_Load` 并插入缓存（`sub_EA5C90`/`sub_EA5B30` 链）；被 `sub_EA8780`、`sub_EA87A0` 调用；维护 `dword_1AAFADC+7796/7800` 统计。→ **tag→样本缓存的加载路径**。[IDA] 高
- 音乐流：`sub_EA69A0`（0xEA69A0，378 B）`FSOUND_Stream_Open`/`PlayEx`/`SetLoopCount`；`sub_EA67C0` Stream_Close。[IDA] 高

> 说明：上述 `EAxxxx` 段是音频管理实现（对象方法）；`sub_EA62A0` 等是 XML 节点属性解析回调（见 §2）。`.tvmp` 段的 `0x386xxxx/0x387xxxx` 是保护/虚拟化代码，无法静态读，只保留字符串引用与调用者关系。

---

## 2. audio.xml：结构、标签语义与解析函数

### 2.1 文件结构与统计（真实 `game-files/ch12/audio.xml`，763,079 B）[PVF] 高

| 元素 | 数量 | 属性（出现次数） |
|---|---:|---|
| `EFFECT` | **6445** | `ID`(6444)、`FILE`(6444)、`LOOP_DELAY`(431)、`LOOP_DELAY_RANGE`(195)、`VOLUME_ADJUST`(47)、`PRIORITY`(47)、`DELAY`(6)、`DELAY_RANGE`(1) |
| `RANDOM` | **1298** | `ID`、`DELAY`(49)、`DELAY_RANGE`(48)、`LOOP_DELAY`(69)、`LOOP_DELAY_RANGE`(65)；子项 `<ITEM TAG="…" PROB="…"/>`（`PROB` 共 3239） |
| `ITEM`（子项） | 3369 | `TAG`、`PROB`、`DELAY`(129)、`DELAY_RANGE`(57)、`LOOP_DELAY`(4)、`LOOP_DELAY_RANGE`(4)（GROUP 内用 `TAG`+`DELAY`） |
| `AMBIENT` | **571** | `ID`(571)、`FILE`(571)、`NPCNO`(495)、`X/Y/Z/XRANGE/YRANGE/ZRANGE`、`LOOP_DELAY`(25)、`LOOP_DELAY_RANGE`(11)、`LOOP_TIMES`(4)、`DELAY`(4)、`DELAY_RANGE`(1)、`VOLUME_ADJUST`(1)、`PRIORITY`(1) |
| `MUSIC` | **170** | `ID`、`FILE`、`LOOP_DELAY`(167)、`VOLUME_ADJUST`(1) |
| `GROUP` | **64** | `ID`；子项 `<ITEM TAG="…" DELAY="…" DELAY_RANGE="…"/>`（如 `G_BACK_SUPLEX_START`、`G_MONAHUN_DIALOG_01..`） |
| 根元素 | 1 | `<AudioTagDatabase>` |
| 全文件不同 ID | 8540 | （EFFECT/MUSIC/AMBIENT/RANDOM/GROUP 合计） |

样例：
```xml
<EFFECT ID="SM_ATK_01" FILE="sounds\char\swordman\sm_atk_01.wav" VOLUME_ADJUST="0" PRIORITY="0"/>
<RANDOM ID="R_SM_ATK">
    <ITEM TAG="SM_ATK_01" PROB="33"/><ITEM TAG="SM_ATK_02" PROB="33"/><ITEM TAG="SM_ATK_03" PROB="34"/>
</RANDOM>
<GROUP ID="G_BACK_SUPLEX_START"><ITEM TAG="FT_BACK_SUPLEX" DELAY="0.5" DELAY_RANGE="0"/></GROUP>
<RANDOM ID="R_SM_MOANING_LOOP" DELAY="1" LOOP_DELAY="3" LOOP_DELAY_RANGE="1"> … </RANDOM>
<MUSIC ID="M_FOREST_TOWN" FILE="music\forest_town.ogg" LOOP_DELAY="0" VOLUME_ADJUST="0"/>
<AMBIENT ID="MOSQUITO_LOOP" FILE="sounds\effect\amb\mosquito.wav" LOOP_DELAY="30.0" LOOP_DELAY_RANGE="10.0" X="0.0" XRANGE="2.0" …/>
```

### 2.2 属性解析函数（IDA 已反编译，[IDA] 高）

| 函数 | 地址/大小 | 读取的 XML 属性 → 存储 | 语义 |
|---|---|---|---|
| `sub_EA62A0` | 0xEA62A0 / 567 B | `PRIORITY` → `v20[1]`（int，`sub_EA7F90`）；`VOLUME_ADJUST` → `v20[2]`（float `× 100.0`，`flt_10C99A4`）；`VOLUME_ADJUST_RANGE` → `v20[3]`（`× 100.0`）；`LOOP_TIMES` → `v20[6]`（int）；`LOOP_DELAY` → `v20[4]`（float `× 1000.0`，`flt_10C99B4` → ms）；`LOOP_DELAY_RANGE` → `v20[5]`（`× 1000.0` → ms） | **所有标签共用的属性解析**；数值幅度 `[2]±[3]`（`VOLUME_ADJUST` 0..100 百分比 + `VOLUME_ADJUST_RANGE` 随机幅度，`sub_EA5F40` 用它 `rand()%(2*r)-r`）；`LOOP_DELAY` 秒→ms；`LOOP_TIMES` 重复次数；`PRIORITY` 优先级输入 |
| `sub_EA6EE0` | 0xEA6EE0 / 619 B | `IN` → `a1+11`（wstring）；`LOOP` → `a1+25`；`OUT` → `a1+18`；`CROSSFADE_TO_OUT` → `a1[33]`（`× 1000.0` → ms） | **交叉淡入淡出**（`IN`/`LOOP`/`OUT` 是节段标签，`CROSSFADE_TO_OUT` 淡出毫秒）。在当前 A12 `audio.xml` 的 MUSIC 属性统计中未见这些属性（可能旧版本/其他资源用） |
| `sub_EA7150` | 0xEA7150 / 283 B | `FILE` → `a1+11` | 通用 FILE |
| `sub_EA7470` | 0xEA7470 / 677 B | `FILE` → `a1+11`；`MINDIST` → `a1[18]`（float）；`MAXDIST` → `a1[19]`（float）；`CASCADETAG` → …；调用 `sub_EA7270` | **3D 距离衰减/级联** 的 AMBIENT 类属性（`MINDIST`/`MAXDIST`）；当前 audio.xml 统计未见 MINDIST/MAXDIST（内置/旧数据），仅代码支持 |
| `sub_EA7AE0` | 0xEA7AE0 / 566 B | 遍历子节点：属性 `TAG`（`off_1347BA8`）→ `sub_591260(tag)`；`PROB` → `sub_B1C960(prob)`；结束时校验 `(v23[13]-v23[12])/28 == (v23[17]-v23[16])>>2`（子项数对齐） | **RANDOM 组解析**：子项 `TAG` + `PROB`（权重）注册到组 |
| `sub_EA7D20` | 0xEA7D20 / 610 B | 遍历子节点：`TAG`（off_1347BA8）→ `sub_591260`；`DELAY` → `sub_EA8030` 浮点 × 1000.0 → `sub_B1C960`（无则 -1）；`DELAY_RANGE` → × 1000.0 → `sub_B1C960`（无则 0） | **GROUP 组解析**：子项 `TAG` + `DELAY`（秒→ms）+ `DELAY_RANGE`（秒→ms） |

顶层元素分派（`Random`/`Ambient`/`Music`/`Effect` 字符串 xref 在 `sub_3875DBA` / `sub_386C72B` / `sub_3876463`，均在段 3 = `.tvmp` 保护段 0x1BF2000-0x3885000 perm 7）→ **不可静态反编译**；但由上面的属性解析函数 + 真实 audio.xml 结构可确定语义。**[IDA] 中（顶层被保护）/ [PVF] 高（结构）**

### 2.3 标签语义（综合）

- **EFFECT**：单文件音效（`FILE` 指向 `sounds\…\*.wav`），`VOLUME_ADJUST`（百分比，×100 存 int `v20[2]`）、`VOLUME_ADJUST_RANGE`（随机幅度）、`PRIORITY`（与同标签并发/抢占相关，`EA2930` 用 `254-|dist|/5` 作为 FSOUND 优先级）、`LOOP_DELAY`/`LOOP_DELAY_RANGE`（循环间隔 ms）、`DELAY`/`DELAY_RANGE`（延迟）。
- **MUSIC**：`FILE` 指向 `music\*.ogg`；`LOOP_DELAY`；`VOLUME_ADJUST`；`IN`/`LOOP`/`OUT`/`CROSSFADE_TO_OUT` 由 `EA6EE0` 解析（[待证] 本 A12 数据实际使用）。走流播放（`FSOUND_Stream_Open/PlayEx`）。
- **RANDOM**：`ID` → 一组 `<ITEM TAG="…" PROB="…"/>`；`EA7AE0` 注册 `TAG`+`PROB` 权重 → 播 RANDOM ID 时按 PROB 加权随机选一（例如 `R_SM_ATK` 3 选 1，33/33/34）。`DELAY`/`LOOP_DELAY` 同 EFFECT。**[IDA] 中（子项解析已读）/ [PVF] 高（样本）**
- **GROUP**：`ID` → 一组 `<ITEM TAG="…" DELAY="…" DELAY_RANGE="…"/>`；`EA7D20` 注册 `TAG`+`DELAY`（秒×1000→ms）+ `DELAY_RANGE`（随机）→ **顺序/延时组播**（如 `G_MONAHUN_DIALOG_01..`、`G_BACK_SUPLEX_START`）。**[IDA] 高（EA7D20 伪代码）**
- **AMBIENT**：`FILE`、`NPCNO`（495 条，NPC 编号）、`X/Y/Z/XRANGE/YRANGE/ZRANGE`（3D 空间位置范围）、`LOOP_DELAY/LOOP_TIMES/DELAY`、`VOLUME_ADJUST`/`PRIORITY` → 环境/空间循环音（地图环境、NPC 周围）。`EA7470` 另支持 `MINDIST`/`MAXDIST` 距离衰减。**【PVF】高（字段）；播放调用点 [待证]**
- **ITEM（子项）**：`TAG` 引用 EFFECT/MUSIC/RANDOM/GROUP 的 ID；`PROB`（RANDOM 权重）；`DELAY`/`DELAY_RANGE`（GROUP 延时）。
- **标签大小写**：`audio.xml` 内元素名与属性名均为大写（EFFECT/MUSIC/AMBIENT/RANDOM/GROUP/ITEM；ID 大写），代码比较字符串是混合大小写（`'Random'`/`'Ambient'`/`'Music'`/`'Effect'`，0x1347994/0x13479b0/0x13479b8/0x13479c0）；**ID 查找是否大小写不敏感 [待证]**（web 用 `toUpperCase()` 作为 key，与数据大写一致）。

---

## 3. `.ani` / `.atk` / `.skl` / `.mob` 的音效字段（真实 PVF 原文）

### 3.1 `.ani`：帧属性 tag `0x10 = PLAY_SOUND(u32 len + string)` [PVF] 高

- 二进制 `.ani` 每帧属性表：`u16 tag` + payload；`0x10` 为 `u32 len + latin1 字符串`（`web-client/src/pvfFormat.ts:326` 与 `web-client/tools/ani_parser_v2.py` 的 `FRAME_PROP_TAGS[0x10]="PLAY_SOUND(u32len+str)"`；全量 117,679 `.ani` 字节对账）。文本 `.ani` 31 个中未见 `[SOUND]` 字面（[待证] 文本式写其它名）。
- `analysis/pvf/ani.json` 统计：
  - 117,679 个 `.ani` 中 **812 个文件 / 1,102 帧** 带 `sound` 字段；**537 个 distinct sound 标签**；
  - **1,097 / 1,102** 帧的 sound 在 `audio.xml` 的 8,540 个 ID 里存在（5 个不在：`MF_KMANG`、`A_EYE_FRASH`、`NF_KWKANG`、`MNET_OUT`、`R_DRAWING_SWORD`）；
  - 分布：`character/fighter/atanimation` 112/161、`character/thief/animation` 96/175、`character/gunner/atanimation` 38/126、`character/priest/animation` 32/125、`character/swordman/animation` 20/152 等；
  - 最高频标签：`R_DOUBLEP_KICK`(25 帧)、`SQUARESWDB`(16)、`CLICK_BUTTON4`(15)、`R_FG_MULTIHEAD`(14)、`R_HCOMBI`(14)、`DOUBLEP_SWORD`(12)、`SQUARESWDC_01`(11)、`DDASH`(10)、`R_50CALIBERA`(10)、`R_KUNGFUMAN_KICK`(9)、`JUDGMENT_FIN`(9)、`BENDYCUT_SPINSWORD`(9)。
  - 样例：`character/fighter/animation/blockbusterexfinish.ani` 帧 3 `sound:"BIGPUNCH_3SWING_CRASH"`、帧 4 `"FT_BLOCKBUSTER"`；`grabexplosionex.ani` 帧 0 `"HCOMBI_01"`；`groundkickcharge.ani` 帧 0 `"GROUNDKICK_READY"`；`character/swordman/animation` 的 `SM_MUSSANG_START` 等。
- **关键反例（玩家标准动作不带帧 sound）**：`character/swordman/animation/attack1.ani`（10 帧）、`attack2.ani`（11 帧）、`attack3.ani`（9 帧）、`jumpattack.ani`、`move.ani`、`dash.ani`、`stay.ani`、`jump.ani`、`damage1.ani`、`down.ani` 的 `sound` 全部为空。→ **剑士普攻挥砍/受击/移动/跳跃/落地的音效并非来自 `.ani` 的 0x10**，而来自代码/数据事件（`SM_ATK_01..03`、`R_SM_ATK`、`SM_DMG_01..03`、`R_SM_DMG`、`SM_JUMP` 等 audio.xml 标签）。技能/特效/被动对象/怪物 `.ani` 才大量带帧 sound（如 `R_DOUBLEP_KICK`、`GROUNDKICK_READY`）。
- **触发时点**：帧属性是每帧自带的（不是全局 anim 头），因此按帧触发（进入带 0x10 的帧时播放该 `sound` 标签）。**读取 0x10 并调 `sub_EA3AD0/EA2930` 的 EXE 侧调用点本轮未定位**（可能在 `.tvmp` 段或未分析的动画播放器），标 [待证]；但数据层与 web 解析器都确认它是帧级字段。**[PVF] 高 / [IDA] 待证**
- 文本 `.ani` 样例：[待证]（31 个文本首字节 `#`/`[` 的文件里搜 `[SOUND]` 无命中）。

### 3.2 `.atk`：`[hit wav]`（命中时效果音标签）[PVF] 高 / [IDA] 高（t2）

- `CAttackInfo::loadAtk`（0xA5CA30，t2 已逐分支反编译）把 `.atk` 的 **`[hit wav]`** 读成 wstring 存入 `CAttackInfo+352`（`t2 combat-skill-damage.md §2.2`，行 L671-675）；值如 `HIT_SOUND`、`STAFF_HIT`、`KICK_AX_HIT`…（带反引号）。
- `atk.json` 统计（3,570 个 `.atk`）：`[hit wav]` 出现 **多值分布**：空（```` `` ````）229、`STAFF_HIT` 206、`KICK_AX_HIT` 154、`FIRE_EXPLOSION_CREATE` 88、`AXE_DMG` 76、`BLUNT_HIT` 71、`IRON_HIT` 64、**`HIT_SOUND` 59**、`A_WHEEL_HIT` 57、`DSTRAIGHT_HIT` 55、`R_SLASH_HIT` 50、`R_GOURD_HIT` 45、`CLAWB_HIT_01` 45、`FLAMES_HIT` 43、`AUPPER_HIT` 40 等。
- 这些标签绝大多数在 `audio.xml` 中存在（`STAFF_HIT`/`KICK_AX_HIT`/`AXE_DMG`/`BLUNT_HIT`/`IRON_HIT`/`R_SLASH_HIT`/`DSTRAIGHT_HIT`/`CLAWB_HIT_01`/`FLAMES_HIT`/`AUPPER_HIT` 都是 EFFECT/RANDOM ID）；**`HIT_SOUND` 不在 audio.xml**（[待证] 可能代码特判/默认）。→ 命中音效由**代码在命中事件时读 `CAttackInfo+352` 标签并播放**（调用点 [待证]）。
- **剑士普攻 `attack1/2/3.atk` 未写 `[hit wav]`**（t2 §2.3 表：只有 damage bonus/attack type/…），值域为空 → 普攻命中的武器命中声不是 `.atk` 明确给出的（[待证] 走默认/武器 hit info/代码）；`.atk` 有 `[hit wav]` 的多为怪物/技能 atk。

### 3.3 `.skl`：无 sound 字段 [PVF] 高

- 全量 1351 个 `.skl` 的导出 JSON `sound` key 0 命中；`skill/swordman/` 171 个 `.skl` 原文搜索 `sound` 0 命中。→ **技能施放/命中音效不在 `.skl`**；来自技能/特效 `.ani` 帧 `0x10` sound（如 `GROUNDKICK_READY`、`BIGPUNCH_3SWING_CRASH` 等）与技能 `.atk` 的 `[hit wav]`。
- `.chr`（9 个角色文件）也无 sound 字段（chr.json 0 命中）。

### 3.4 `.mob`：5 组音效字段 [PVF] 高

| 字段（真实 `.mob` 原文，kv） | 计数 | 样例值 |
|---|---:|---|
| `[damage sound]` | 486 | `R_MOOSAM_DMG`（受击/受伤时） |
| `[die sound]` | 469 | `MOOSAM_DIE`（死亡时） |
| `[appear sound]` | 264 | `MOOSAM_MEET`（出现时） |
| `[ambient sound]` | 175 | `MOOSAM_BIRD`（环境/待机循环） |
| `[attack sound]` | 174 | `R_COROCO_SKILL`（攻击时） |
| `[throw sound]` | 原文 11+（`mob.json` kv 统计 0，疑似嵌在不同结构/注释） | `R_JACOBOW`、`mouse_rush_loop` 等 |

- 均为 audio.xml 标签（多为 RANDOM/EFFECT），如 `R_MOOSAM_DMG`、`MOOSAM_DIE`、`R_COROCO_SKILL`。
- 触发语义（受击/死亡/出现/攻击）为字段名直读的 **[推断/中]**；确切调用点（CNAIMonster 状态机/受击流程）本轮未定位 [待证]。样本 `.mob`：`monster/act8/blackscalemoussambani/blackscalemoussambani.mob`（damage `R_MOOSAM_DMG`、die `MOOSAM_DIE`、appear `MOOSAM_MEET`）、`monster/act8/crokhan/crokhan.mob`（attack `R_COROCO_SKILL`）。

---

## 4. 按事件的 PC 音效来源表

> 标记：`[ani]` = 动画帧 0x10 `sound` 自带、随帧触发；`[atk]` = `.atk [hit wav]`；`[mob]` = `.mob [* sound]`；`[code]` = 猜测由代码/动作状态触发、标签来自 audio.xml（调用点待证）；`[PVF]` = 标签/文件真实存在；`[待证]` = 触发点未静态定位。

| 事件 | PC 来源/样本标签 | 触发方式 | 证据 |
|---|---|---|---|
| 普攻挥砍（剑士） | `R_SM_ATK`（RANDOM：`SM_ATK_01`..`03`，PROB 33/33/34）；其他职业 `WZ_ATK_01`、`FT_*`、`GN_*` | `[code]`（`attack1/2/3.ani` 无 frame sound） | [PVF] 高（标签、.ani 空）、调用点 [待证] |
| 普攻命中（武器命中类型） | `.atk [hit wav]`：`STAFF_HIT`、`KICK_AX_HIT`、`AXE_DMG`、`BLUNT_HIT`、`IRON_HIT`、`R_SLASH_HIT`、`CLAWB_HIT_01`、`FLAMES_HIT`、`AUPPER_HIT`、`HIT_SOUND`…；剑士普攻 atk 为空 | `[atk]` 命中时（CAttackInfo+352）；调用点 [待证] | [PVF] 高（t2 IDA 字段 + atk.json 统计） |
| 怪物受击 | `.mob [damage sound]` 如 `R_MOOSAM_DMG` | `[mob]` 受击时 | [PVF] 高；触发 [待证] |
| 怪物死亡 | `.mob [die sound]` 如 `MOOSAM_DIE` | `[mob]` 死亡时 | [PVF] 高 |
| 怪物出现 | `.mob [appear sound]` 如 `MOOSAM_MEET` | `[mob]` 出现/生成 | [PVF] 高 |
| 怪物攻击 | `.mob [attack sound]` 如 `R_COROCO_SKILL` | `[mob]` 攻击动作 | [PVF] 高 |
| 怪物环境/待机 | `.mob [ambient sound]` 如 `MOOSAM_BIRD` | `[mob]` 环境循环 | [PVF] 高 |
| 玩家受击 | `R_SM_DMG`（`SM_DMG_01..03`，33/33/34）、`SM_HITBACK`、`SM_OVERHIT`、`SM_GUARD`；其他职业 `R_WZ_DMG`… | `[code]`（`damage1.ani` 无 frame sound） | [PVF] 高；触发 [待证] |
| 玩家死亡 | `SM_DIE`（剑士），其他职业 `WZ_DIE`/`FT_DIE`/`GN_DIE_*`… | `[code]`；`down.ani` 无 frame sound | [PVF] 高；触发 [待证] |
| 跳跃 | `SM_JUMP`（`sounds\char\swordman\sm_jump.wav`）；跳攻 `SM_JUMP_ATK_01/02`、`R_SM_JUMP_ATK` | `[code]`（`jump.ani` 无 frame sound）；Go sim 有 `sm_jump.wav` | [PVF] 高；触发 [待证] |
| 落地 | audio.xml 有 `SG_GNLANDING`、`JAKYEOL_LAND`、`S_LAND` 等（多为技能/怪物）；玩家落地专用标签未确认 | `[待证]` | [PVF] 中 |
| 脚步（走/跑） | audio.xml 无明确 `SM_STEP`/`SM_FOOT`（`NORMALSILVER_WOODFOOT_*`、`M_UNDERFOOT` 为其它）；`.ani move/dash` 无 sound | `[待证]`（可能无独立脚步音或由环境/其它机制） | [PVF]/[待证] |
| 技能施放/特效 | 技能/特效 `.ani` 帧 `sound`：如 `GROUNDKICK_READY`、`BIGPUNCH_3SWING_CRASH`、`FT_BLOCKBUSTER`、`HCOMBI_01`、`R_DOUBLEP_KICK`、`SM_MUSSANG_START` 等（audio.xml EFFECT/RANDOM） | `[ani]` 逐帧 0x10 | [PVF] 高（ani.json 统计）；EXE 触发点 [待证] |
| 技能命中 | 技能 `.atk [hit wav]`（如 `FIRE_EXPLOSION_CREATE` 88 次、`AXE_DMG`…） | `[atk]` | [PVF] 高 |
| 拾取/获得物品 | audio.xml：`ITEM_PICK`、`ITEM_DROP`、`ITEM_BREAK`、`BUY_ITEM`、`ITEM_REPAIR`、`COKE_ITEM_OUT` 等 | `[code]`（UI/物品流程）[待证] | [PVF] 高（ID 存在） |
| UI 按钮/菜单 | audio.xml：`CLICK_BUTTON1..4`、`CLICK_MOVE`、`SKILL_CLICK`、`SKILL_ICON`、`WINDOW_CLOSE` 等 | `[code]`（界面）[待证] | [PVF] 高 |
| 换房/加载/BGM | `MUSIC` 170 条（如 `M_FOREST_TOWN`、`M_GATE`、`M_CHARACTER_SELECT`）；门/传送 `GATE` 标签（`ELVEN_GATE`、`HELLGATE_OPEN`、`BOSS_GATE_OPEN` 等） | `[code]`（地图/BGM 切换）；web 已有 BGM 部分 | [PVF] 高；[IDA] `EA69A0` 流播放 |
| NPC 对话/语音 | `GROUP`（`G_MONAHUN_DIALOG_01..`，`ITEM TAG`+`DELAY`）；`AMBIENT NPCNO`（495 条）；NPC wav（web 已用 `talkWav`/`farewellWav`） | `[code]/[GROUP]` | [PVF] 高（web 已有语音路径） |
| 环境音 | `AMBIENT` 571 条（`X/Y/Z/XRANGE`、`LOOP_DELAY`、`LOOP_TIMES`、`NPCNO`） | `[code]` 空间循环 [待证] | [PVF] 高 |
| 受击/死亡以外的「手感」 | 同命中/受击/死亡项 | — | — |

> 说明：表中 `[code]` 项（普攻挥砍/玩家受击/玩家死亡/跳跃/脚步/拾取/UI）本轮未能静态定位调用点（`sub_EA3AD0` 的部分调用在 `.tvmp` 段，如 `sub_386498C`；`sub_EA3F10` 由 `sub_BA2080` 调），但**标签/资源都在 `audio.xml`**、**播放链已反编译**，可作为实现依据；需 t97 录屏逐帧确认触发时刻（尤其挥砍音在动作起手/命中帧？）。

---

## 5. 与 web 现状的只读对照

| 项 | PC（本文证据） | web 现状（读码） | 结论 |
|---|---|---|---|
| 播放引擎 | FSOUND（FMOD3）；`EA2930` 支持同标签互斥、并发上限、抢占、距离衰减、pan、随机音量（`EA5F40`）、延迟队列（`EA3AD0` a5>0 / `EA3CE0`）、级联 | `audio.ts`：Web Audio，`playSfxTag(tagOrPath, volume=1)`/`playBgmTag`；sfxGain 0.65、bgmGain 0.28；**无距离衰减/随机音量/延迟队列/级联/并发限制** | 需接事件；衰减/并发/延迟可后续按 profile 加 |
| audio.xml 解析 | 顶层（保护段）+ 属性（`EA62A0` 等）完整解析 `EFFECT/MUSIC/AMBIENT/RANDOM/GROUP/ITEM` 与 `VOLUME_ADJUST(_RANGE)/PRIORITY/LOOP_DELAY(_RANGE)/LOOP_TIMES/DELAY(_RANGE)/IN/LOOP/OUT/CROSSFADE_TO_OUT/MINDIST/MAXDIST` | `pvfWorker.loadAudioXml()` 只解析 `MUSIC/EFFECT/AMBIENT` 的 `ID`/`FILE`（MUSIC/ogg → music，EFFECT & AMBIENT → effects）与 RANDOM 组；**RANDOM 子项正则用 `ID="…"`，实际是 `TAG="…"` → `audioTags.random` 实测 0 条（1298 组全丢）**；未解析 `PROB`、`GROUP`(64)、`DELAY/DELAY_RANGE`、`LOOP_*`、`VOLUME_ADJUST`、`PRIORITY`、`MINDIST/MAXDIST`、AMBIENT 的 `NPCNO/坐标` | **P0 bug：RANDOM 解析**；P1 补 GROUP/PROB/DELAY/LOOP/VOLUME/PRIORITY |
| `.ani` 帧 `sound` | tag 0x10 `PLAY_SOUND`；812 文件/1102 帧（技能/特效/怪物为主）；剑士普攻/move/dash/jump 等无 | `pvfFormat.ts` 已解析 0x10 → `AniFrame.sound`（38/270/326/392）；但 **web 全码无 `.sound` 消费者**（grep） | 帧 sound 已具备数据，只差在渲染/动画帧推进时 `playSfxTag(frame.sound)` |
| `.atk [hit wav]` | `CAttackInfo+352`；命中时按标签播放 | web `AttackInfo`（types.ts）无 hitWav 字段；`extract_pack.py` 未解析 `hit wav` | 需补数据字段 + 命中回调播放 |
| `.mob` 5 组 sound | 受击/死亡/出现/环境/攻击 | web 无解析/无调用（阅读到的 mob 使用未见 sound 字段） | 需补 mob sound 字段 + 怪物事件播放 |
| 普攻挥砍/玩家受击/死亡/跳跃/脚步/拾取/UI | audio.xml 标签存在（`R_SM_ATK`、`R_SM_DMG`、`SM_DIE`、`SM_JUMP`、`ITEM_PICK`、`CLICK_BUTTON*` 等）；触发 `[code]`（调用点待证） | `playSfxTag` 仅 6 处调用（grep 命中：4 处 NPC 语音 + 2 处可破坏物）：`main.ts:2406/2662`（NPC `farewellWav`）、`main.ts:2610/2738`（`talkWav`）、`dungeonEngine.ts:4686`（可破坏物 `destroyWav`）、`:4691`（`hitWav`）；BGM `playBgmTag`（`main.ts:950/965/1025/2004`、`dungeonEngine.ts:1368`） | **绝大部分事件未接** |
| Go sim `Events` | — | `core/sim/sim.go:520`（`{Kind:"sfx", Name:hitSfx}`，`kata_hit_01.wav`）、`:566`（`"sm_jump.wav"`）、`:673/674`（`voiceSfx`/`weapSfx`）；`types.ts:76` `SimEvent` 只有类型；`dungeonEngine.ts`/`main.ts` **无 `.events` 消费** | sim 的音效事件是「死事件」，需接线（事件→audio） |
| 地图 `[sound]` | 地图 `.map` 的 `[sound]` + audio.xml `MUSIC` | `pvfCatalog.ts:1439` 解析 `[sound]` → `sounds[]`；`main.ts:2004`、`dungeonEngine.ts:1368` 用 `map.sounds[0]` 播 BGM | 城镇/副本 BGM 已通；环境/地图音效未接 |

> web 端只读观察，未修改。

---

## 6. 未接事件优先级（基于用户 12:13 反馈「音效没有、打击感没有」）

1. **P0-1 RANDOM 解析 bug**：`pvfWorker.loadAudioXml()` 中 RANDOM 子项改用 `TAG="…"`（保留 `PROB` 权重）；否则 `R_SM_ATK`/`R_SM_DMG` 等 1297 组随机标签全部不可播。
2. **P0-2 命中的打击感**：
   - 玩家命中怪物：读 `.atk [hit wav]`（`AttackInfo.hitWav`）→ `playSfxTag(hitWav)`；若空/为 `HIT_SOUND` 则按表中 `[待证]` 默认处理（可先用 `SM_ATK_*`/`R_SM_*` 兜底并登记）。
   - 怪物受击：`[damage sound]`（`R_MOOSAM_DMG` 等）；怪物死亡 `[die sound]`。
   - 玩家受击：`R_SM_DMG`（33/33/34 三段随机）/`SM_HITBACK`；死亡 `SM_DIE`。
3. **P0-3 普攻挥砍/技能音**：剑士普攻起始 `R_SM_ATK`（或 `SM_ATK_01..03`）；技能/特效 `.ani` 帧 `sound`：在帧推进/进入时 `playSfxTag(frame.sound)`（`AniFrame.sound` 已存在）。这是用户「技能效果没有」的最直接补齐。
4. **P1**：跳跃 `SM_JUMP`、怪物 `[attack sound]`/`[appear sound]`/`[ambient sound]`、拾取 `ITEM_PICK`、UI `CLICK_BUTTON1..4`、`GROUP` 延时组（`G_*`）、`DELAY`/`DELAY_RANGE`/`LOOP_*`/`VOLUME_ADJUST(_RANGE)`/`PRIORITY`、AMBIENT 空间循环（`NPCNO`/坐标）。
5. **P2**：`VOLUME_ADJUST_RANGE` 随机音量（`EA5F40` rand）、并发/抢占（`EA2930` `this+1963`、`a2[20]`）、距离衰减/pan（`flt_10D3B74=2.5` 等）、级联（`a2[22..]`）。可先做事件接线，再按 profile 参数化。

**修法建议（数据驱动）**
- `audio.xml` 解析扩展：RANDOM 的 `ITEM TAG/PROB`、GROUP 的 `ITEM TAG/DELAY/DELAY_RANGE`、EFFECT/MUSIC/AMBIENT 的 `VOLUME_ADJUST(_RANGE)/PRIORITY/LOOP_DELAY(_RANGE)/LOOP_TIMES/DELAY(_RANGE)/IN/LOOP/OUT/CROSSFADE_TO_OUT/MINDIST/MAXDIST/NPCNO/坐标`；产出的 `AudioTagMap` 应同时给出 `effects/music/random(条目含 prob)/groups(条目含 delay)`，由 profile/数据层驱动（换 PVF 自动生效）。
- `audio.ts`：`playSfxTag` 保持接口；可加 `playRandomTag(id)`（按 PROB 加权）、`playGroup(id)`（按 DELAY/DELAY_RANGE 顺序/定时）、`playAmbient`；随机音量的 `base ± range` 可先做在调用方或 `playSfxTag` 可选参数。
- 数据字段：`types.ts`/atk 解析补 `hitWav`（`[hit wav]` → CAttackInfo+352）；mob 解析补 `damageSound/dieSound/appearSound/ambientSound/attackSound`；`AniFrame.sound` 已解析只需消费；`SimEvent`（`core/sim` Events）接线到 `audio.playSfxTag`（注意 sim 的 Name 是 wav 文件名 `kata_hit_01.wav`/`sm_jump.wav`，需要映射到 audio.xml 标签或直接路径回退——`loadAudioByTagOrPath` 已支持 `*.wav` 直接路径）。
- 事件侧：`dungeonEngine.ts` 命中/受击/死亡/攻击点 + `main.ts`/`dungeonEngine.ts` 帧推进（`AniFrame.sound`）调用 `audio.playSfxTag(...)`；城镇 `stepTown` 如需可接 NPC/环境音（已有 `talkWav`）。

**与其它结论/限制**：本任务未改产品源码、测试、dist、Java、game-files/PVF；仅产出证据与修法。`audio.xml` 顶层解析在 `.tvmp` 保护段，属性级函数已反编译；`sub_EA3AD0` 的上层调用部分在 `.tvmp`（`sub_386498C`）或未定位，事件调用点标 `[待证]`，待 t97 录屏逐帧校准（如挥砍音起手帧/命中帧、跳跃/落地时刻）。

---

## 7. 不确定性与待证清单

1. **事件调用点**：谁在普攻/受击/死亡/跳跃时调用 `sub_EA3AD0`/`EA2930` 未静态定位（`EA3AD0` 调用者仅 `EA2930`（级联）、`EA3CB0`、`EA3CE0`、`sub_386498C`（.tvmp）；`EA3F10` 由 `BA2080` 调；`EA3CB0` 由 `EA6190` 调；`EA3CE0` 由 `EA3F80` 调；`EA3F80` 由 `sub_1CEB871` 调）。→ t97 录屏 + 必要时 Frida 断点 `EA2930`/`EA3AD0` 记录 `a2` 标签与时刻。
2. **`.ani` 0x10 的读取/播放函数**：数据层已确认（PVF + `pvfFormat.ts`）；EXE 内读取帧属性 `0x10` 并调用播放的代码未定位（可能被虚拟化或泛化在动画引擎中）。
3. **audio.xml 顶层解析**：`Random`/`Ambient`/`Music`/`Effect` 字符串引用在段 3 `.tvmp`（不可静态）；由属性函数与数据推断映射，确定度中。
4. **`HIT_SOUND` 不在 audio.xml**：59 个 `.atk` 引用它；可能代码特判/默认音/缺失资源。需动态/后续确认。
5. **`[throw sound]`**：`mob.json` 中的 kv 统计不完整（原文 11+ 处），未确认是 `.mob` 的独立字段还是嵌套/其它文件。
6. **脚步/落地**：玩家走/跑的专用脚步音在 audio.xml 中未找到明确 `SM_STEP`；`.ani move/dash` 无 sound。可能没有独立脚步声或由别的机制触发 → [待证]。
7. **`VOLUME_ADJUST` 精确语义**：`EA62A0` 把它 ×100 存 int（`v20[2]`），`EA2930` 音量公式以 `this+1952 + sub_EA5F40(a2)` 进入（± `v20[3]` 随机）；`this+1952` 与 `v20[2]` 的关系（偏移字段 `*(this+1952)` 是否就是 `v20[2]`）由伪代码未直接给出同址，标 [中]。
8. **GROUP/RANDOM 的延迟/循环细节**：`EA7D20` 的 `DELAY` 写入 `v22[0]`（`sub_B1C960`）、`EA3CE0` 的队列 `v5[5]-=a2`（每帧减 ms）说明毫秒级延迟；`LOOP_DELAY/LOOP_TIMES` 的实际循环实现未完全追（`EA6EE0` 读 `OUT` 等）。
9. **`MINDIST/MAXDIST`、`IN/LOOP/OUT/CROSSFADE_TO_OUT`**：代码支持，但 A12 `audio.xml` 当前属性统计中未出现（旧数据/其它资源）→ 兼容性字段。
10. **distance/pan 公式**：`EA2930` 里 `dist = |实例.x - 听者.x| * *(float*)(this+1964)`；音量 `(this+1952 + rand) - dist*2.5`（clamp -10000..0 → 0..255）；pan `(dist*30*0.0255+255)*0.5`（clamp ±255）——`this+1964` 具体值由对象初始化决定，未读。

---

## 8. 与既有文档的衔接 / 修法落点

- `docs/compare/web-vs-pc.md` MOVE/战斗矩阵之外的新增事实：`audio.xml` `RANDOM` 的 web 解析是无效的（0 条），应列为 web 缺陷；`.atk [hit wav]`、`.mob` 5 组 sound、`.ani` 帧 sound 都未接。
- t2 `combat-skill-damage.md §2.2`：`[hit wav]` → `CAttackInfo+352`（本文件引用）。
- t1 `motion-physics.md` / 各 web 端 `AudioManager` 修法建议均属**证据侧**，实现方（web-client）按 §6 执行。

---

## 9. 复现与产物（`docs/reverse/t132_work/`，只读）

| 文件 | 内容 |
|---|---|
| `t132_ida_probe1.py` → `probe1.txt` | audio.xml 标签字符串 xref（Random/Ambient/Music/Effect → .tvmp 段 `sub_3875DBA`/`sub_386C72B`/`sub_3876463`）；`LOOP_DELAY*`/`VOLUME_ADJUST*`/`PRIORITY` → `sub_EA62A0`；音频字符串清单；FSOUND 导入表 + xref |
| `t132_ida_probe2.py` → `probe2.txt` | 反编译 `sub_EA62A0`（属性解析）；XML 顶层函数所在段确认（seg 3 `.tvmp`）；FSOUND thunk 调用者；RTTI 声音类 |
| `t132_ida_probe3.py` → `probe3.txt` | 反编译 `sub_EA2930`（播放核心）、`sub_EA4E20`/`sub_EA5160`（样本加载）、`sub_EA2050`/`EA1C00`（音量）、`EA3F80`（Update）、`EA69A0`（流）；常量 `flt_10C99A4=100.0`、`flt_10C99B4=1000.0`；调用者 |
| `t132_ida_probe4.py` → `probe4.txt` | 反编译入口 `sub_EA3AD0`/`EA3F10`、属性解析子类 `EA6EE0`/`EA7150`/`EA7470`/`EA7AE0`/`EA7D20`；调用者 |
| `t132_ida_probe5.py` → `probe5.txt` | `sub_EA2930` 完整尾部（`FSOUND_SetPaused`/级联）；`EA3CB0`/`EA3CE0`/`BA2080`/`386498C`；衰减常量 `flt_10D3B74=2.5`、`flt_1106A08=30.0`、`flt_134798C=0.0255`、`flt_10D2F98=255.0`、`flt_10D5824=0.5`；`EA1A10`/`EA5F40` |
| `pvf_audio_stats.txt` | `atk.json` `[hit wav]` 值分布；`mob.json` 5 组 sound 统计；`audio.xml` 8,540 ID 与 `HIT_SOUND`；`ani.json` 537 distinct sound / 1097 在 audio.xml / 5 不在 |
| 临时 `DNF.exe.i64` 副本与日志 | **已删**（仅用于本轮无头探查；原库 `analysis/ida/DNF.exe.i64` 未触碰） |

复现：`ida.exe -A "-S…\t132_ida_probeN.py" "-L…log" …\DNF.exe.i64`（IDA 9.5，打开副本约 16–30s；输出写到同目录 `probe*.txt`）。PVF 统计用 `web-client/tools/pvf_reader.py` 直接读 `game-files/ch12/Script.pvf`（只读）。
