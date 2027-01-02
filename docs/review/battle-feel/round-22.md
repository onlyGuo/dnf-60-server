# 战斗体验复审 · 第 22 轮（t147 音效第二批 / t148 技能表现第二批 + captain 重建 tracked dist `index-BHo2YjXx.js` 813,172 B）

- 审查者：`reviewer`；任务 `t153`（attempt `5ec8202d-6041-4c8b-a008-e02dd0829b67`，Kind=work，需回填 verdict）；时间 2027-01-02 18:49–20:55（Asia/Shanghai）；工作区 `F:\Project\IdeaProject\dnf-60-server`。
- 被审：`t147`（web-engineer-2，attempt `e695cc72-20bb-430d-9440-bb3594658f92`，音效第二批）、`t148`（web-engineer-1，attempt 2 `ec4ab28e-4292-433d-894a-145d20694f77`，技能表现第二批）、以及 **captain 18:47:23 重建的 tracked dist**。
- 依据：`docs/verify/t147-audio-batch2.md`（`c0e11e919f8e5135…`，27,445 B，18:03:43）、`docs/verify/t148-skill-batch2.md`（`cf3db8a65fc7b4ad…`，25,104 B，18:44:39）、`docs/verify/t148-candidates.json`（`c64834b233b4688f…`，846,812 B）、`web-client/tools/derive_skill_presentation.py`（`fdd0cd2c7393672d…`，15,214 B）；上一轮 `docs/review/battle-feel/round-21.md`；审计/逆向基线 `docs/audit/audio-gap-2027-01-02.md`、`skill-presentation-gap-2027-01-02.md`、`docs/reverse/audio-system.md`、`audio-assets-inventory.md`。
- 写范围：**只写本文件** + `%TEMP%` 探针/临时构建（`t153-*`）。未改产品/测试/audit/其它文档；未重建/覆盖 tracked dist。
- **不采信自述**：以下为本轮读码、真实 PVF/audio.xml 独立复算（`%TEMP%\t153-pvf-stat2.py`、`t153-act-detail.py`、`t153-audio-probe.mjs`、`t153-skill-probe.mjs`、`t153-preload-probe` 等）、独立重跑候选工具（输出到 `%TEMP%`）、独立测试/门禁复跑、独立临时构建对比的结果。
- 运行环境：Node v24.14.0，PowerShell，cwd=`web-client/`（另注明者除外）。

---

## 0. 结论

**verdict = `pass`。** 第二批（t147/t148）改动属其声明范围、无越界；核心功能与数据经独立核对成立；**tracked dist 已由 captain 重建且与当前源码独立重建 6/6 逐字节一致**，`tests/baseline` 恢复 **14/14**。无 blocker/high/medium findings；仅有若干 low 观察与如实遗留（§6）。

**三处必须如实说明（不阻断）**：
1. **门禁自检 18/21**（不是 21/21）：3 项失败均为 `spawnSync` 子进程 **120 秒超时**（`AssertionError … actual: null`）：`t58/t67 --strict 语义`（236s）、`t58 门禁不改产品源码（只读性抽查）`（122s）、`t76 扫描范围`（123s）。并发负载下同一自检 17/21（多 `t58 当前工作区扫描` 一项同样超时）。**门禁脚本本身独立运行 default/strict 均 exit 0、0 blockers/0 warnings**（summary 见 §5.3），自检失败是扫描子进程耗时超过测试内置 `timeout: 120000` 的环境/基础设施现象，不是断言不一致或产品回归；建议 audit 维护者在空闲环境复跑或放宽超时确认 21/21。
2. **acceptance artifacts 未刷新**：当前 `acceptance-report.json` 为 16:03:12 的 **422/422**（`266fe3c007b0b5a3…`，17/17，fail 0），早于 t147/t148（17:22–18:44）与 dist 重建（18:47:23），**不含本批新增测试**；本轮未以 422 作为本批证据（已独立复跑 battle 238/data-pvf 217 等）。
3. **`.act [SOUND]` 统计有轻微口径差异**：我独立复算 `monster/` 下 `.act` 共 **6,189** 文件（与报告一致）、**6 个缺失标签完全一致**（DIRE_MOUTH、MEGAIRA_ATK_02、MILITIAN_ATK02、M_MCGEE、R_IGHOULC_SKILL、R_PCHAIR_DMG）；我的口径：含 `[SOUND]` 块文件 1,739、含非注释 cue 文件 1,710、cue 含注释 2,890 / 排除注释 2,870、唯一标签 1,009（含注释）/1,002（排除注释）。报告为 1,724 文件 / 2,889 cue / 1,009 唯一。唯一标签（含注释）与 cue 数量与报告基本一致；文件数/非注释 cue 的 ±15/±20 差异来自注释行与空块的口径，不影响结论（详见 §6 观察①）。

**独立复核摘要**：tsc exit 0；t147 data **10/10**、t147 events **6/6**、t148 data **7/7**、t148 engine **6/6**；battle **238/238**、data-pvf **217/217**、physics 52/52、acceptance 41/41、integration 11/11、protocol 72/72、protocol-ui 32/32、wasm 5 files/1,140 frames/100% bit-exact；baseline **14/14**；主门禁 default/strict exit 0（`{0,0,50,108,132,40,929,484,482}`、coverage 79/14/65）；行为门禁 default/strict exit 0（`{0,0,0,models:4}`）；demo t48 exit 2；独立临时构建 `index-BHo2YjXx.js` 813,172 B / `pvfWorker-A5Gm-knD.js` 92,544 B 与 tracked dist **6/6 IDENTICAL、extra []**；`/webplay/` 200（5,057 B）引用 `./assets/index-BHo2YjXx.js`；旧入口 `index-8pATNjAV.js`/`pvfWorker-BZWuN4Ks.js` 已不在 dist。

---

## 1. 字节与范围

### 1.1 t147/t148 改动（16:00 后 `web-client/src` 全部 11 文件，全部属声明范围）

| 文件 | 字节 | 时间 | sha256 前 16 | 归属 |
|---|---:|---|---|---|
| `src/data-pvf/chrParser.ts` | 14,096 | 17:22:13 | `5137a92513e3de0e` | t147（`weaponWav`） |
| `src/data-pvf/weaponAudioTags.ts`（新） | 6,160 | 17:26:37 | `ae28d72e241ce5e1` | t147 |
| `src/data-pvf/actParser.ts` | 6,932 | 17:30:48 | `20c487fbb9c72505` | t147（`ActSoundCue`/`parseActSoundLines`） |
| `src/data-pvf/audioXml.ts` | 17,357 | 17:34:18 | `4caebb4580208277` | t147（`resolveGroupPlayback`/GROUP→MUSIC） |
| `src/audio.ts` | 9,871 | 17:35:12 | `2249ba6e899e15df` | t147（GROUP 定时队列/timer 清理） |
| `src/resourceManager.ts` | 13,717 | 17:35:24 | `3081213055e224f9` | t147（`resolveGroupPlayback` 透传） |
| `src/pvfWorker.ts` | 46,232 | 17:35:25 | `7b5ed0f91e9a14bf` | t147（GROUP 兜底） |
| `src/main.ts` | 281,917 | 17:35:56 | `51acf8502d01305f` | t147（`handleUiClick` → `CLICK_BUTTON1`） |
| `src/data-pvf/skillPresentation.ts` | 25,732 | 18:21:54 | `03af47162fa42146` | t148（8→28 键 + 按职业聚合） |
| `src/dungeonEngine.ts` | 350,168 | 18:28:19 | `6cfb550586ff34dc` | t147（weapon/.act/拾取）+ t148（去占位/寿命） |
| `src/pvfCatalog.ts` | 142,049 | 18:28:38 | `2176c4b7b2ddbdfc` | t147（weaponWav/act 字段映射）+ t148（按职业预载） |

未变（对 round-21）：`src/data-pvf/playerAudioTags.ts` `700e6777` 4,864 B 15:42:39（t142）；`mobParser.ts` `9d5fa92a`；`glRenderer.ts` `8f9dcefd` 21:29:03；`tests/battle/t66-p1-engine.test.ts` 未动。

测试/工具/夹具：`tests/data-pvf/t147AudioBatch2.test.ts`（新，`9bfebf5d1af6d016…`，21,416 B，10 项）、`tests/battle/t147AudioBatch2Events.test.ts`（新，`3f0b546ebe3d93a8…`，23,482 B，6 项）、`tests/battle/t138SkillPresentationEngine.test.ts`（t148 同步一处预载源码断言，18:28:51）、`tests/data-pvf/t148SkillBatch2.test.ts`（新，`9c386ee771d17537…`，20,266 B，7 项）、`tests/battle/t148SkillBatch2Engine.test.ts`（新，`e5b40c928221a557…`，21,403 B，6 项）；夹具 `tests/data-pvf/fixtures/t147/`（11 文件：6 个 `weaponwav-*.chr.txt` 片段、3 个 `.act` 样本 + damage2、`audio-groups-subset.xml`）、`tests/data-pvf/fixtures/t148/`（51 文件 24,853 B：49 `.bin` 17,197 B + `t148-ani-manifest.json` 4,798 + README 2,858）；`web-client/tools/derive_skill_presentation.py` 15,214 B；`docs/verify/t148-candidates.json` 846,812 B。

### 1.2 范围核对

- 16:00 后 `web-client/src` 仅上述 11 文件；tests 仅 5 个（t147 两个新、t138 一处、t148 两个新）+ 夹具；`docs/verify` t147/t148 报告与证据（`t147-gate.json` 706,561 B 17:57:24、`t147-behavior-drift.json` 3,181,876 B 17:58:31）。**未改 Java、PVF（`game-files/ch12` 未动）、`docs/audit`、audit 脚本、验收矩阵**（`web-client/scripts/acceptance/render-matrix.mjs` 16:07:30 与 `docs/test/acceptance-matrix.md` 16:09:06 属并行 t141；`docs/reverse/**`、`docs/verify/t145*`、`t150` 等属并行 t145/t149/t150/t151，非本批）；audit 运行报告 `scripts/audit/reports/*` 16:01 为 t147 前一次门禁运行产物。
- **tracked dist 由 captain 18:47:23 重建**（晚于最晚源码 mtime 18:28:38）：
  - `dist/assets/index-BHo2YjXx.js` 813,172 B `b0bdfa1a55e92a85b4c6ad6a667615ee641bcc3e802c54913bb3ff7de4a3fb9c`；
  - `dist/assets/pvfWorker-A5Gm-knD.js` 92,544 B `c81f1a80a3b7f7c41c64996363a20e3a18649442b6765d3bf7b99d95b1f3a80d`；
  - `dist/index.html` 5,057 B `f66f2e08c46311dd65750d7b259524a9a6a06be86ecf5668acf930a8090a9260`（引用 `./assets/index-BHo2YjXx.js`）；
  - `dist/assets/index-CoKsg9pB.css` 5,040 B `22f00de222a73bdf…`（未变）；`wasm/core.wasm` 5,133,579 B `59b75e7271e1ef37…`、`wasm/wasm_exec.js` 17,567 B `4703f2fbe910e05f…`（未变，旧 mtime）。
  - `dist/assets` 仅 3 个文件（旧 `index-8pATNjAV.js`/`pvfWorker-BZWuN4Ks.js` 已清，`Test-Path` false）；`/webplay/` 200、5,057 B、入口 `./assets/index-BHo2YjXx.js`。

---

## 2. t147 音效第二批复核

### 2.1 `.chr [weapon wav]` —— 通过（真实统计与报告完全一致）

独立探针（`t153-pvf-stat2.py`，产品无关的文本正则 + 去空白 + 8 个 `character/*/*.chr`）：**8 文件 / 48 块 / 30 非空 / 90 标签 / 62 唯一 / missing=[]**；按文件：swordman 6 块 5 非空、fighter 5、atfighter 5、mage 5、priest 5、thief 5、gunner 0、atgunner 0（报告一致）。`parseChrScript`（`chrParser.ts` L272-281）逐块收集反引号标签并 `weaponWav.push(tags)`（空块也占位）、返回 `weaponWav`（L383）。
- 夹具 vs 真实：`weaponwav-{swordman,fighter,mage,priest,thief,gunner}.chr.txt` 的 `[weapon wav]` 块与真实 `.chr` 的标签序列**逐项相等**（6/6 true；分别 20/20/11/10/10/0 标签）；6 夹具 36 块 25 非空 70 标签 62 唯一；atfighter 另 6 块 5 非空 20 标签 → 48/30/90/62。
- 独立 `pickWeaponWav`（真实夹具解析后）：剑士 club 第 1 段 swing `R_STICKA` / hit `R_STICKA_HIT`；第 2 段 `STICKB_01` / `STICKB_HIT_01`；第 3 段回 A（`R_STICKA`/`R_STICKA_HIT`）；盗贼 dagger 两段 `R_DAGGER`/`R_DAGGER_HIT`（2 标签块固定）；枪手 revolver swing/hit `''`；别名 `lswd→块3(hsword)`、未知职业 → -1。
- 代码核对：`weaponAudioTags.ts` 全文（`WEAPON_WAV_BLOCK_ORDER` 显式 8 职业块序→武器目录，头注释标明「块序/标签=[PVF]高；块序↔目录/奇偶交替/不叠加=[推断/中]；PC 调用点 [待证]」）；`pickWeaponWav` L81-101：4 标签块奇数段→A（tags[alt]）、偶数段→B，命中→tags[2+alt]；2 标签块 swing tags[0]/hit tags[1]；其它长度防御；`weaponWavBlockFor` 带别名；空块/未知返回 `''`。
- 引擎：`performNormalAttack` L2645-2652 —— `nextComboStep=(comboStep%3)+1`；`playedClassSwing = playPlayerSfx(selfJob,'attack',nextComboStep)`（`playPlayerSfx` L3042-3047 返回 boolean，空标签→false）；**仅 `!playedClassSwing` 时**才 `weaponWavTag(pctx,'swing',nextComboStep)` → `pickWeaponWav(...)`（不叠加）；`attackHitWav(atkPath,pctx,step)` L3060-3064：`atkHitWav(atkPath)` 非空优先，否则 `weaponWavTag(...,'hit',step)`；5 处普攻命中 `hitWav: this.attackHitWav(...)`（L2706/2783/2804/2926/2951）。
- 测试真实性：`t137AudioBatch2Events` 的 `readChr` 用 `parseChrScript` 读真实夹具（非手写数据）；`T147-WEAPON-SWING` 断言 job0 只播 `R_SM_ATK` 不叠加武器、job6 `R_DAGGER`、job7 `R_KNUCKLEA/B` 按段交替、job4 `R_PR_ATK_01` 优先不叠加、job2 无武器标签；`T147-WEAPON-HIT` 断言 `.atk hitWav=''` → `R_STICKA_HIT`/`STICKB_HIT_01`、`hitWav='AXE_HIT'` 优先且不叠加、thief 固定 `R_DAGGER_HIT`、gunner `''`。6/6 通过。
- 如实：块序→武器目录为韩文注释/目录交叉推断；A/B 交替与「职业 R_*_ATK 优先、不叠加」为 [推断/中]；gunner/atgunner 12 块全空 → job2/5 无 weapon 音；job6 攻击候选（`R_TF_ATK12` 等）仍未接。

### 2.2 `.act [SOUND]` —— 通过（样本/缺失标签一致；统计口径见 §6 观察①）

- `actParser.ts` L30-52 `ActSoundCue{tag, offset?}` + `parseActSoundLines`：逐行取第一个反引号内容为 tag（trim），去掉反引号后首个数字（可负/小数）为 `offset` 原值，空行/无标签行跳过；L128-129 仅取 `[MOTION][SOUND]` 段 `soundLines` 并计算 `actSounds`（`soundLines` 原文保留）；未消费 offset（注释明示语义未证）。
- 独立夹具解析：`cannonattack.act.txt` → `[{MOOSAM_SKILL_01,0},{MOOSAM_CANNON,2}]`；`cannonattack2_1.act.txt` → `[{MOOSAM_SKILL_03,0},{BL_SHOTCUN,1}]`；`damage1.act.txt` / `damage2.act.txt` → `[{R_HIT_WOOD2,0}]`，`soundLines` 原文长度 2/2/1/1 —— 与报告一致。
- `pvfCatalog.ts`：`PvfMonsterDef` 新字段（L495-501 `attackActionSounds/actStaySound/actMoveSound/actDamageSound/actDownSound/actOverturnSound`）；`loadMonsterDef` 中 `actionSound` Map（L3201 起）按每个动作 `.act` 的 `actSounds[0].tag` 收集（L3210-3233，缺失/读取失败为 `''`）；组装 `attackActionSounds = attackActionPaths.map(rel => actionSound.get(rel) ?? '')`（与 `attackActionPaths` 同序，L3261）；`actDamageSound=damage1`（L3264）、`actDownSound=down`（L3265）、stay/move/overturn（L3262-3266）；`hasActSounds` 任一非空才挂字段（L3267-3269、L3321）。读码确认。
- 引擎：受击存活 → `.mob damageSound` + `actDamageSound`（同标签去重；`dungeonEngine.ts` L5469-5474）；致死 → `.mob dieSound` + `actDownSound || actDamageSound`（与 dieSound 去重，L5571-5574）；非致死 down → `actDownSound`（与 damageSound/actDamageSound 去重，L5584-5590）；attack 起手 → `.mob attackSound` + `attackActionSounds[m.attackActionIndex]`（在 `attackActionIndex` 赋值后，同标签去重，L5937-5951）。读码与 6/6 测试一致（`T147-ACT-ATTACK-SOUND` 不同标签都播/同标签只播一次/按 actionIndex/无字段保持原行为；`T147-ACT-DAMAGE-DOWN` 不死不播 die/down、致死只播 die+down、同标签去重、非致死 down 再播一次 down）。
- 真实统计：`monster/` `.act` **6,189**（一致）；缺失标签 6 个与报告**完全一致**（DIRE_MOUTH、MEGAIRA_ATK_02、MILITIAN_ATK02、M_MCGEE、R_IGHOULC_SKILL、R_PCHAIR_DMG）；报告 1,724/2,889/1,009 与我的独立口径 1,739（含块）/1,710（含非注释 cue）/2,890（含注释 cue）/2,870（非注释）/1,009（含注释唯一）/1,002（非注释唯一）— 见 §6 观察①，属统计口径差不是实现错误。
- 如实遗留：offset 不消费；每动作只取首条（cannonattack 2 条只播首条）；stay/move/overturn 只解析不播；damage2 未接。

### 2.3 GROUP（含 MUSIC = 0）、顺序播放、BGM 选择 —— 通过

- 真实 audio.xml 独立统计：**64 组 / 130 成员 / 44 多成员 / 35 个 RANDOM 成员引用（30 组含 RANDOM）/ 直接 MUSIC 成员 0 / 经 RANDOM 展开 MUSIC 0**；`pickBgmTagFromMapSounds(Object.keys(groups), tags)` → **null**（全 64 组作为候选仍 null）。与报告一致；「150 张 GROUP 首标签地图 BGM 无解」是数据里没有 MUSIC（不臆造），非 bug。
- `audioXml.ts` L333-345 `pickBgmTagFromMapSounds`：逐 `map.sounds` 先直接 `music[key]`，否则 `pickMusicInGroup(tags, key, 0)`（L348-363：递归 GROUP ≤8 层、成员先 `resolveAudioTagVariant` 再查 MUSIC 或递归嵌套）；测试用合成夹具 `G_MUSIC/G_MIX/G_NEST_MUSIC/G_NO_MUSIC` 断言 → `M_TEST`/`M_DIRECT`/null 等（`T147-BGM-GROUP-EXPAND` 第 7/7 项通过）。
- `resolveGroupPlayback` L375-408：DELAY/DELAY_RANGE 秒→`Math.round((baseMs/1000 + d + jitter)*1000)` ms、`rng()` 注入；成员 RANDOM 先展开；嵌套 GROUP 累积 baseMs（`walk(k, delayMs, depth+1)`，depth≤8 防环）；跳过空 tag；按 delayMs 升序（`sort`）；未知/空组/非组返回 `[]`。独立夹具核对（真实 `audio-groups-subset.xml` 与真实 `audio.xml` 的 G_LOWKICK/G_BACK_SUPLEX_START/G_KBUGS_AMB/G_LORIEN 的 TAG/DELAY/DELAY_RANGE 全部一致）；`T147-GROUP-PLAYBACK` 断言 G_LOWKICK 0/0 同时起播、G_BACK_SUPLEX_START 500ms、G_KBUGS_AMB rng0→4/5/9s 顺序（CRICKET_01/KBUGS_AMB/MONKEY_01）、rng0.5→5.5/6.5/10.5s（CRICKET_02/KBUGS_AMB/MONKEY_02）、G_LORIEN 4s/5s→BIRD_01/BIRD_03；合成嵌套 300+500ms、环 8 层终止。
- `audio.ts` L227-246 `playSfxTag`：先 `resolveGroupPlan`（L191-201 经 `res.resolveGroupPlayback`，异常/无方法→[] 走原路径）；`delayMs<=0` 立即 `playSingleSfx`，否则 `setTimeout` 并记入 `sfxGroupTimers`（回调先 `delete` 再播）；`setEnabled(false)` L85-86 清空全部 timer（关闭后不响）；测试 `T147-AUDIO-GROUP-QUEUE` 6/6 通过（0ms 立即、40ms 延迟顺序、不以组名请求、150ms 延迟关闭后不播、非组标签原路径）。
- worker 兜底：`pvfWorker.ts` L1011-1015 若 key 是 GROUP 取 `resolveGroupPlayback` 首成员继续（import `resolveGroupPlayback` L38）；`resourceManager.ts` L11/L149-151 透传。
- 如实：DELAY 语义按「相对整组起点」[待证]；真实 0 MUSIC → BGM 仍无解；`audioTagKind` 对 GROUP 保持 'group' 不回归。

### 2.4 拾取 / 金币 / UI / 脚步 —— 通过（脚步未做如实）

- 真实 audio.xml：`ITEM_PICK`、`GOLD_DROP1`、`GOLD_DROP2`、`CLICK_BUTTON1..4` 均存在（EFFECT）；`GOLD_DROP`、`CLICK_BUTTON` 不存在（`audioTagKind`=unknown）——独立核对与报告一致。
- `dungeonEngine.ts` L1899-1904：仅 `actorId !== undefined && selfActorId !== undefined && actorId === selfActorId` 才播（自机）；`goldPick = isGold || pickedItemId === 0` → `Math.random()<0.5 ? 'GOLD_DROP1' : 'GOLD_DROP2'`，否则 `'ITEM_PICK'`；经 `playSfxSafe`（L3067-3071，旧 stub 无 `playSfxTag` 不抛）。队友/旧 3 参不播（条件门）。发送 1:46 请求处未播（函数未在发送路径调用）。
- `main.ts` L2961-2964 `handleUiClick` 命中已注册按钮（在 `executeButton(b.id)` 前）`void this.audio.playSfxTag('CLICK_BUTTON1')`；仅此真实鼠标点击入口；拖拽/槽位/自动化 executeButton 不播。
- 测试 `T147-PICKUP-SFX`：自机物品 `ITEM_PICK`（不播金币）、金币仅 `GOLD_DROP1|2` 恰一个且不播 ITEM_PICK、64 次两标签都出现、队友/旧 3 参不播——通过。
- 脚步/落地：未做（报告 §0/§6 如实：`.equ/.stk [move wav]` 是物品拿起/触碰音，不是脚步；真正数据源未定位，不猜）。我未独立重核 `.equ/.stk` 计数（信任报告并记为遗留）。

### 2.5 回归锚点

battle 238/238、data-pvf 217/217 全量通过，包含 t137Audio（t137 + t142 的 R20-F1/F2 用例）、t137AudioEvents、t147 两套、t138/t143/t148 锚点、t66（B-07 15/15、B-08 12 处）——round-21 的 RANDOM 50/50、TF_JUMP、女枪 510、flipV 等锚点未被 t147 改坏（`audioXml.ts` 的 `resolveAudioTagVariant`/`pickWeightedRandom` 未改；`playerAudioTags.ts` 未改；`audio.ts` unlock/RANDOM 缓存/inflight 未改，仅加 GROUP 队列；测试通过）。

---

## 3. t148 技能表现第二批复核

### 3.1 候选推导工具与统计 —— 通过（独立重跑字节一致）

- `python web-client/tools/derive_skill_presentation.py --selftest` → **selftest ok**（exit 0）；`--out %TEMP%\t153-candidates.json` 独立重跑完成，输出 `atk exact/none = 123 1125`、`selected table keys = 28 | missing in candidates: []`；与仓库 `docs/verify/t148-candidates.json` **字节完全一致**（846,812 B、sha256 `c64834b233b4688f…`；我独立解析 `counts`/`selected`/`skills`/`rules` 全等）。
- JSON 独立读取：`schema=t148-skill-candidates/1`；`rules={minFuzzyLen:4, motion:'exact|prefix|contains|none', fx:'exact|dir-exact|prefix|contains|none', atk:'exact|none'}`；`counts`: `skillListRows 1248`、`sklFilesInPvf 1349`、`motionExact/Fuzzy/None 110/201/937`（合计 1,248）、`fxExact/Fuzzy/None 74/474/700`、`atkExact/None 123/1125`；byJob 合计 1,248 且与报告表逐职业一致（0:154/11/51/92…、7:176/7/15/154…）。`selected` 28 条：`motionRule` 分布 **exact 20 / fuzzy 4 / none 4**（none 正是 `2:12、2:14、5:14、2:47` 枪手原 4 键）；20 新键均为 exact/fuzzy。`selected` 中 0:58 的 motions 候选为 `['vaneslash','vaneslashtry']`、0:60 `['ghoststepslashready','ghoststepslashmove']`、0:65 `['hopsmash','hopsmashready']`（候选列表顺序≠表内播放顺序，表用播放顺序，正常）。
- 如实：匹配规则（exact/prefix/contains≥4）为启发式，非 PC 权威；报告 §1/§6 已明确；`none` 937 仍走通用分支。

### 3.2 表 8→28 键与真实 `.ani`/时长 —— 通过（独立核对 fallback 0 mismatch）

- 独立探针（`%TEMP%\t153-skill-probe.mjs`，读取当前 `skillPresentation.ts` + `t148-ani-manifest.json` 49 夹具经产品 `parseBinaryAni` 解析）：表键 **28**（`0:46,0:8,0:5,0:77,2:12,2:14,5:14,2:47` + 20 新键 `0:58,0:60,0:65,0:9,1:4,1:5,1:19,1:46,1:58,3:4,3:12,3:13,3:14,4:1,4:5,4:33,4:56,6:5,6:24,6:26`）；49 个夹具全部解析、**无诊断**；**所有 motionAnis[i] 的 `aniActionDurationMs` 与表 `fallbackMs[i]` 逐一相等（mismatch 0）**；`certainty` 仅原枪手 4 键（2:12/2:14/5:14/2:47）= `data`，其余 24 键（含新 20 键 + 剑士原 4 键）= `inferred`。
- 表项与报告一致（抽查/全量）：`0:58` motions `vaneslashtry→vaneslash` fb `[350,1490]` fx `vaneslash/dust.ani`+`smash.ani` hit `slashsmall2`；`0:60` `ghoststepslashready→move` `[240,400]`；`0:65` `hopsmashready→hopsmash` `[400,900]`；`0:9` `momentaryslash` `[1055]`；`1:4` `crashlowkick` 740；`1:5` `liftupper` 740（fx **null** 如实）；`1:19` `closepunch` 900；`1:46` `singlekick` 530；`1:58` `whirlwindkick` 320；`3:4` `thrust` 660；`3:12` `upperswing` 686；`3:13` `swing` 720；`3:14` `handstrike` 620；`4:1` `antiairupper` 780；`4:5` `giantswing` 540；`4:33` `choppinghammer` 500；`4:56` `duckingstraight` 480；`6:5` `flamecut` 780；`6:24` `shuriken` 400；`6:26` `anklecut` 400；命中特效：物理 `slashsmall1/2`、`slashlarge1`，法师 `magichit1`（通用推断，`inferred`）。
- 哨兵帧：`3:14` 动作 `handstrike.ani` total **10,620** → 非哨兵 **620**；段特效 `character/mage/effect/animation/handstrike.ani` total **10,560** → 非哨兵 **560**（独立探针 + 测试 `T148-SENTINEL-FX`）。
- 预载：`skillPresentationPreloadAnis()` **79 条、去重 79**（含女枪 `character/gunner/atanimation/aerialknee.ani`、`character/mage/effect/animation/handstrike.ani` 等）；`skillPresentationMotionsForJob(0..7)` = `{0:18, 1:5, 2:4, 3:4, 4:4, 5:1, 6:3, 7:0}`；`pvfCatalog.ts` L2261-2263 `const allStems = [...stems, ...skillPresentationMotionsForJob(rig.job)]`；`dungeonEngine.ts` L1259 `preloadEffectAnis([...GUNNER_COMBAT_ANIS, ...skillPresentationPreloadAnis()])`。
- lookup：`(5,14)`→`5:14`（atanimation 510）；`(2,14)`→`2:14` 750；`(5,12)`→`[400,200]`；`(5,47)`→`2:47`；未映射 5 键（0:1,1:1,3:11,4:2,6:1）均 `undefined`。
- 测试 `T148-TABLE-KEYS/BATCH2/SENTINEL-FX/LOOKUP-JOB/MOTIONS-PER-JOB/PRELOAD/CANDIDATES` 实读断言（逐段 `durOf === fallbackMs`、真实 0x0F 分布 `vaneslashtry [0,0,1,1,0]`、`hopsmash [0,0,0,1,1,1,0]`、fx 真解析、候选统计真值）。

### 3.3 通用分支去占位与真实引擎 —— 通过（读码 + 测试）

- `dungeonEngine.ts` L3856-3897 通用 `else`：`this.pMotion='attack2'`；`genAni = playerMotionAni(pctx,'attack2')`、`genDur = aniActionDurationMs(genAni)`；`overAnis: []`（**不再 `passiveobject/common/animation/fireexplosion.ani`**）；`warnOnce('t148:skill-unmapped:${pctx.selfJob}:${skillId}', '…回退职业默认普攻动作 attack2、无 over 特效（不再用 fireexplosion.ani 占位）；判定/伤害/冷却不变（通用矩形 applyHitboxDamage）')`（L3872-3875）；`maxHoldMs: genDur ? genDur.durationMs : 360`（L3885）；`baseDamage: Math.round(baseSkillDmg*2.1)`（L3890）；随后 L3901-3913 **同一处** `applyHitboxDamage(px-30..px+260｜反向 px-260..px+30, py±64, round(baseSkillDmg*2.1), 32, 4.8, 'down', pctx, undefined, pres?.hitAni)` 未改；枪手专属分支的 fireexplosion 等未动（只改通用 `else`）。
- 测试 `T148-ENGINE-UNMAPPED`（6/6 通过）：5 个职业未映射（0:1、1:1、3:11、4:2、6:1）真实 `stepDungeon(KeyZ)`：`kind=melee`、`pMotion='attack2'`、`overAnis=[]`、`presentation=undefined`、`maxHoldMs=650`（合成 attack2 夹具）、`baseDamage=round(3000×2.1)=6300`、`aniVfxs` 无 fireexplosion、`mob.hp` 下降、`[t148]` 告警恰 1 次且二次施放不重复；源码锚点（无通用 `overAnis:['passiveobject/...fireexplosion.ani']`、`t66` 断言通过）。
- `T148-ENGINE-BATCH2-Z`（通过）：20 新键逐个真实 `stepDungeon(KeyZ)`：`kind=melee`、`pMotion=e.motions[0]`、`maxHoldMs=Σ fallbackMs`、`overAnis=[]`、`presentation` 与表一致、`aniVfxs` 含段首特效（若有）与 hitAni、无 fireexplosion、`mob.hp<100000`、`baseDamage=round(3000*2.1)`。`T148-ENGINE-MULTISEG`：`0:58` pMotion 序列 `vaneslashtry→vaneslash`、段特效出现、墙钟 ≈1840ms ±3 tick。`T148-ENGINE-ANCHORS`：t138 剑士 4 技能与男枪/女枪 BBQ 750/510 保持。
- 哨兵帧寿命：`pushPresentationFx`（L3977-3991）与 `spawnHitFxAt`（L5181-5194）均 `const dur = aniActionDurationMs(ani); const lifeMs = dur && dur.durationMs > 0 ? dur.durationMs : fallback`（分别回退 `fallbackLifeMs`/200）；`T148-ENGINE-SENTINEL-FX-LIFE` 通过（手刀 action maxHoldMs=620、段首特效 maxLifeMs=560、`spawnHitFxAt` 同 560；源码锚点两处 `aniActionDurationMs`）。
- 预载测试 `T148-ENGINE-PRELOAD` 通过（含 `character/mage/animation/handstrike.ani` 等 + `pvfCatalog` 源码锚点）；`t138` 测试的 `allStems` 断言已同步为 `const allStems = [...stems, ...skillPresentationMotionsForJob(rig.job)]`（`t138SkillPresentationEngine.test.ts` L642，唯一一处同步）。

### 3.4 测试真实性（读码）

- `t148SkillBatch2Engine.test.ts` 读：真实 `PvfDungeonEngine` + 真实 49（t148）+ t138/t143 夹具（`loadFixtureManifest` 断言产品解析无诊断）+ 各职业真实 `DIR_OF_JOB`（job5 atanimation、job7 fighter/animation 等）与 `synAttack` 合成基础普攻；`castByZ` 用真实 `stepDungeon(DT, snap(['KeyZ']), pctx)`；无自证循环。
- `t148SkillBatch2.test.ts` 读：断言表键/逐段真实夹具 `durOf === fallbackMs`、候选 JSON 的 `counts`/selected 真值、预载覆盖、按职业聚合精确序列。
- `t147AudioBatch2.test.ts` 读：真实 audio.xml 的 62 标签/missing、64 GROUP/130/44、0 MUSIC 成员、`pickBgmTagFromMapSounds(all groups)=null`、`resolveGroupPlayback` 真实夹具断言与合成为主；`t147AudioBatch2Events.test.ts` 读：真实 `parseChrScript` 夹具、真实 `stepDungeon` 行为、FakeCtx+`GameAudio` 真实 queue/定时器、`setEnabled(false)` 清理。

---

## 4. 独立复跑（全部实跑）

| 项 | 结果 |
|---|---|
| `npx tsc --noEmit` | **exit 0** |
| `tests/data-pvf/t147AudioBatch2.test.ts` | **10/10** |
| `tests/battle/t147AudioBatch2Events.test.ts` | **6/6** |
| `tests/data-pvf/t148SkillBatch2.test.ts` | **7/7** |
| `tests/battle/t148SkillBatch2Engine.test.ts` | **6/6** |
| `tests/battle/*.test.ts` | **238/238** |
| `tests/data-pvf/*.test.ts` | **217/217** |
| `tests/physics` / `acceptance` / `integration` | 52/52、41/41、11/11 |
| `tests-protocol` / `tests-protocol-ui` | 72/72、32/32 |
| `npm run test:wasm` | 5 files / 1,140 frames / 100% bit-exact |
| `tests/baseline/*.test.mjs` | **14/14**（`dist 与当前 src 重建产物等价` 通过——tracked dist 已重建） |

---

## 5. 独立构建 / 门禁 / artifacts

### 5.1 独立临时构建（%TEMP%，不覆盖 tracked dist）

`npx vite build --outDir %TEMP%\t153-build-33913b08 --emptyOutDir` → **exit 0**（5.70s）。逐字节比对 tracked dist：
`index-BHo2YjXx.js` IDENTICAL 813,172 `b0bdfa1a55e92a85`；`index-CoKsg9pB.css` IDENTICAL 5,040 `22f00de222a73bdf`；`pvfWorker-A5Gm-knD.js` IDENTICAL 92,544 `c81f1a80a3b7f7c4`；`index.html` IDENTICAL（4,948→5,057 newline 归一）`f66f2e08c46311dd`；`wasm/core.wasm` IDENTICAL 5,132,890→5,133,579 `59b75e7271e1ef37`；`wasm/wasm_exec.js` IDENTICAL 16,992→17,567 `4703f2fbe910e05f`；**extra in tracked: []、ALL_IDENTICAL（6/6）**。源码最晚 mtime 18:28:38 < dist 18:47:23 → dist 确由当前源码重建（captain）。

### 5.2 门禁（cwd=`web-client/`，`--out` 到 `%TEMP%`）

- `scan-unverified-semantics` default：**exit 0**；`summary={"blockers":0,"warnings":0,"infos":50,"consumedSemantics":108,"fallbacks":132,"fallbackConsumed":40,"codeMagic":929,"commentMagic":484,"ignoredHits":482}`；`coverage`: discovered **79** / scanned **14** / missing **65**（missing 含 `audioXml.ts`、`playerAudioTags.ts`、`skillPresentation.ts`、`weaponAudioTags.ts`，未改审计清单，非阻断）；`--strict`：**exit 0**，summary 同（0/0/50）。
- `scan-behavior-drift` default：**exit 0**；`summary={"blockers":0,"warnings":0,"infos":0,"models":4}`；`monster.moveSpeed 1052/0`、`attackSpeed 1052/0`、`hitReaction 2537/0`、`hitstun 292/0`，ratioRange 1..1；`--strict`：**exit 0**；`--demo t48`：exit 2（1 blocker，预期示例）。
- **自检** `node --test scripts/audit/scan-unverified-semantics.test.mjs`：**18/21**（串行重跑，1,728,981 ms）；3 项失败均 `spawnSync timeout: 120000` 超时（`actual: null`）：`t58/t67 --strict 语义`（236.5s）、`t58 门禁不改产品源码（只读性抽查）`（121.8s）、`t76 扫描范围`（123.1s）；并发负载时另加 `t58 当前工作区扫描` 共 4 项（17/21）。**门禁脚本本身 exit 0、0 blocker/0 warning 已独立验证**；自检失败为扫描子进程在 120s 断点被 kill 的环境/耗时现象（非断言不一致、非本批回归）；如实记录，建议空闲环境复跑或调大 timeout 确认 21/21。
- 测试/门禁均使用临时输出到 `%TEMP%\t153-*`；未改产品/测试/audit/其它文档；仅 `docs/review/battle-feel/round-22.md` 是本任务手工写入。

### 5.3 artifacts（未刷新）

`scripts/acceptance/artifacts/acceptance-report.json`：**16:03:12、`266fe3c007b0b5a3…`、25,471 B、17/17、422/422、fail 0**；`behavior-drift-gate-status.json` 16:03:10、`unverified-semantics-gate-status.json` 16:02:48。**均早于 t147/t148（17:22–18:44）与 dist 重建（18:47:23）**，不含本批新增测试（battle 238/data-pvf 217；总测试数按实际重跑为准），本轮未将其当作本批证据。建议 captain 在 dist 重建后重跑 `run-acceptance` 刷新。

---

## 6. 观察 / 遗留（如实）

① **`.act [SOUND]` 统计口径**：报告「1,724 文件 / 2,889 cue / 1,009 唯一 / 6 缺失」；我的独立统计 `monster/` 共 6,189 `.act`（一致）、缺失 6 标签（完全一致）；含 `[SOUND]` 块文件 1,739、含非注释 cue 文件 1,710、首块口径同 1,710、cue 含注释 2,890/排除注释 2,870、唯一含注释 1,009/排除注释 1,002。报告数字介于我的口径之间（疑为注释行/空块计数方式不同）——不影响实现与样本（3 组真实 `.act` 夹具逐项一致、6 缺失一致）。
② 报告与遗留均已如实标注：脚步/落地未做（`.equ/.stk [move wav]` 是物品拿起/触碰音，非脚步；真正数据源未定位）；GROUP 真实 0 MUSIC → 150 张 GROUP 首标签地图 BGM 仍无解（数据本身无 MUSIC，不臆造）；gunner/atgunner 12 块全空 → job2/5 无 weapon 音；`.act` offset 语义未证不消费、每动作仅首条、stay/move/overturn 只解析不播、damage2 未接；AMBIENT 循环/混音属性（VOLUME_ADJUST/PRIORITY/LOOP_DELAY 等）未消费；技能施放音、技能 `.atk hit wav`/技能专属命中音未接（本轮仅普攻）；`.obj [create sound]`/`.npc [field wav]`/纸娃娃动作帧 sound 未接；UI 点击仅 `handleUiClick` 一处、`CLICK_BUTTON1` 用 1/金币物品二选一/GOLD_DROP1,2 用于拾取均为 [待证]；`.chr` 块序→武器目录为 [推断/中]；`applyHitboxDamage` 矩形回退路径不播命中音；`damageSingleMonster` 多段命中未节流。
③ t148 遗留（报告已列）：0x0F 按帧判定/多段命中未做（20 新技能仍通用矩形单次、2.1 倍率、32 击退/4.8 浮空/down 未改）；`[skill preloading image]`(524)/`[skill under cooltime effect]`(85) 未消费；`.obj` 发射/`[static data]`/技能施放音效未做；多段动作只取主段/就近段（GiantSwing 只 `giantswing`、DuckingStraight 只 `duckingstraight`、Shuriken 只站立段等）；段特效/动作配对为命名/目录推断（全部 `inferred`）；候选统计（1,248 行 / 1,349 skl；exact 110/fuzzy 201/none 937 等）为启发式非 PC 权威，`none` 937 仍走通用分支；`attack2` 时长用合成 650 测试、真实各职业 attack2.ani 时长不同；`skillPresentation.ts` 仍在 coverage missing（未改 audit 清单）。
④ 未浏览器实测：t145 浏览器 e2e（16:52:55）早于 t147/t148，不能作为本批的浏览器验证；真实音效出声（weapon/act/GROUP/拾取/UI）、新 20 技能动作/特效/时长、去占位后的通用分支观感需 browser-qa 在 `/webplay/`（新入口 `index-BHo2YjXx.js`）实听实看。t152 过关/慢动作动态、过关协议 0:34 未解析等属其它任务，未在本轮复核。
⑤ 并行的 t149/t150/t151 等（`docs/reverse/**`）与 t141 矩阵（`render-matrix.mjs` 16:07、`docs/test/acceptance-matrix.md` 16:09）改动不属 t147/t148 声明范围，已排除；`web-client/scripts/audit/reports/*` 为门禁运行输出。
⑥ 门禁自检 18/21（3 项 spawnSync 120s 超时，见 §5.2 / §0）——非断言失败，建议复跑确认；本轮不改 audit 脚本。

---

## 7. 复现命令（本轮关键）

```powershell
# cwd: F:\Project\IdeaProject\dnf-60-server\web-client
npx tsc --noEmit
node --experimental-transform-types --test tests/data-pvf/t147AudioBatch2.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t147AudioBatch2Events.test.ts
node --experimental-transform-types --test tests/data-pvf/t148SkillBatch2.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t148SkillBatch2Engine.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts
node --experimental-transform-types --test tests/data-pvf/*.test.ts
node --test tests/baseline/*.test.mjs
node scripts/audit/scan-unverified-semantics.mjs --out "$env:TEMP\t153-gate.json" --quiet   # + --strict
node scripts/audit/scan-behavior-drift.mjs --out "$env:TEMP\t153-behavior.json" --quiet   # + --strict / --demo t48
node --test scripts/audit/scan-unverified-semantics.test.mjs
npx vite build --outDir "$env:TEMP\t153-build-<id>" --emptyOutDir
# 工具：python web-client/tools/derive_skill_presentation.py --selftest ; --out "$env:TEMP\t153-candidates.json"
# 探针（%TEMP%）：t153-pvf-stat2.py / t153-act-detail.py / t153-audio-probe.mjs / t153-skill-probe.mjs / t153-chr/（真实 .chr 导出）
```
真实 PVF/数据只读来源：`game-files/ch12/Script.pvf`（`web-client/tools/pvf_reader.py`）、`game-files/ch12/audio.xml`（763,079 B）。

---

## 8. 结论与建议

- **verdict = `pass`**：t147 音效第二批与 t148 技能表现第二批的声明改动经独立数据复算（`.chr` 8/48/30/90/62 missing=0；GROUP 64/130/44、0 MUSIC；`.act` 6,189 与 6 缺失一致；28 键与 49 个真实 `.ani` 夹具 fallback 全等；候选 JSON 独立重跑字节一致）、读码（weapon 优先级不叠加、act 接线去重、GROUP 定时清理、拾取/UI、去占位、哨兵寿命、按职业预载）、独立真实引擎测试（t147 10+6、t148 7+6，battle 238、data-pvf 217）与独立构建/门禁（6/6 IDENTICAL、baseline 14/14、门禁 exit 0/0 blocker）全部成立；无 blocker/high/medium findings。
- 建议 captain 收尾：① 在空闲环境复跑门禁自检并确认 21/21（本轮 18/21 为 spawnSync 120s 超时，见 §0/§5.2；门禁本身 0 blocker/0 warning 已核实）；② 重跑 `run-acceptance` 刷新 artifacts（当前 16:03:12 的 422/422 早于本批，不含新测试；新总数按实际）；③ browser-qa 在 `/webplay/`（新 dist `index-BHo2YjXx.js` 813,172 B）实听/实看 weapon/act/GROUP/拾取/UI 音与新 20 技能表现 + 未映射去占位；④ 如实保留遗留（脚步/落地、GROUP 无 MUSIC、gunner 无 weapon wav、`.act` offset/多行/stay/move/overturn、AMBIENT/混音、技能施放音、按帧判定/多段、preloading image/冷却、`.obj`、`.npc field wav`、纸娃娃帧 sound、候选启发式非 PC 权威、t152 过关/慢动作与过关协议 0:34 未解析等，均见 §6）。
