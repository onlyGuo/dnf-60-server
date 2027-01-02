# t145：真实浏览器 E2E 验收摘要 —— 音效管线 / 技能表现 / 打击感 / 回归（dist `index-8pATNjAV.js`）

> 任务：t145（browser-qa，attempt 1，`ebc65fe7-04c8-4d7e-8443-9b0991d70104`）。执行：**2027-01-02 16:01–16:52（Asia/Shanghai）**。
> 完整证据与逐项判读见 [`analysis/e2e-final11/README.md`](../../analysis/e2e-final11/README.md)；截图/放大图在 `analysis/e2e-final11/shots/`（69 张），原始 JSON/抓帧/日志在 `analysis/e2e-final11/raw/`。
> 角色：E2EProbe（id=10002，Lv60 剑士，admin）。**未改 DB / 源码 / 测试 / dist / game-files**；未跑 run-acceptance、未 commit/push。

## 1. 绑定与环境

- **入口（CDP = HTTP = dist，5/5 一致）**：`/webplay/` 200 引用 `./assets/index-8pATNjAV.js`；`index-8pATNjAV.js` 799,347 B `f1fee8ec1d0d5c9d100772c6acf481e08f710be46cf5776a24958d41d5ac1209`；`pvfWorker-BZWuN4Ks.js` 91,768 B `1114182b…`；`index-CoKsg9pB.css` 5,040 B `22f00de2…`；`wasm/core.wasm` `59b75e72…`；`wasm/wasm_exec.js` `4703f2fb…`；`index.html` 5,057 B `7e0b4435…`。旧 `index-B5s1MVga.js`、`pvfWorker-198r-1f8.js` → **404**。dist mtime 全程 16:00:30 未变。
- **monitor**：`2027-01-02T08:06:25.747Z → 08:45:33.425Z`（本地 16:06:25→16:45:33，39 分 08 秒），`final=true`，416 事件；**consoleErrors / exceptions / logErrors / failedRequests / httpErrors = 0**；requests 20、wsSent 187（5,649 B）、wsRecv 59（5,112 B）；console.warn 129 条全为既有 provisional/回退，0 条 `[audio]` 告警、0 条找不到音频/解码失败。
- 自启 headless Chrome PID 32856（9333、全新 profile、`--mute-audio`、swiftshader）、monitor PID 34592、audio-session PID 11016 均已关闭；9333 无 LISTEN；**java PID 6176 未动**。

## 2. 结论表

| 项 | 结果 | 关键证据 |
| --- | --- | --- |
| AudioContext 创建 | **通过** | 登录真实 `pointerdown(btn-login)`（t=83127）→ 165ms 后 `ctx.create` `state=running`、48kHz、statechange running；errors 0 |
| 解码管线 | **通过** | `decodeAudioData` 26 条 ok / 0 失败（13 个不同音频：5 BGM + NPC 语音 + 7 SFX 变体） |
| BufferSource.start | **通过** | **274 次**（BGM loop 8 + 非 loop 266），均带真实 buffer 时长/声道；liveContext `running`、currentTime≈2227.7、baseLatency 0.01 |
| 真实扬声器出声（声波） | **受阻（如实）** | headless 无声卡 + `--mute-audio`；只证明 WebAudio 管线真实执行，未验证物理出声 |
| BGM `M_CHARACTER_SELECT_NEW` | **通过** | 93.3441s loop = `music/characterSelectStage_new.ogg`（1,505,146 B）；audio.xml 中旧名 `M_CHARACTERSELECTSTAGE_NEW` 不存在 |
| 城镇 BGM 赛丽亚房间 `M_GATE_NEW` | **通过** | loadAudio `M_GATE_NEW` → `music/gate_new.ogg` 103.3841s（1,665,759 B）→ loop start 103.3841s 08:12:51.714Z |
| 艾尔文防线主城 `M_FOREST_TOWN` | **通过** | loadAudio `M_FOREST_TOWN` → `forest_town.ogg` 87.2471s → loop start 08:14:59.419Z |
| 洛兰副本 `M_FOREST_01_NEW` | **通过** | loadAudio `M_FOREST_01_NEW` → `forest01_new.ogg` 92.4444s → loop start 08:22:06.090Z |
| 城镇 BGM 按 `map.sounds` 首个 MUSIC 标签切换 | **通过** | 随地图切换实际加载的标签与 ogg 时长逐项吻合（另误入阿法利亚时 `M_ALFHLYRA` 140.1484s） |
| NPC talkWav（点赛丽亚） | **通过** | loadAudio `NPC_SERIA_TALK_03`（`sounds/npc/se_tk_03.wav`）→ 1 次 start，1.1192s、1ch、loop=false、50,936 B；**无双播** |
| RANDOM `R_SM_ATK` 变体 | **通过** | 实按 X 全部抽到：`SM_ATK_01` 0.2728s ×10、`SM_ATK_02` 0.2409s ×6、`SM_ATK_03` 0.4789s ×7（audio.xml PROB 33/33/34） |
| RANDOM `R_SM_DMG`（玩家受击） | **通过** | `SM_DMG_01` 0.3251s ×33、`SM_DMG_02` 0.2757s ×45、`SM_DMG_03` 0.2481s ×121（三变体全部真实抽到） |
| 命中玩家 hitWav `STAFF_HIT` | **通过** | 0.4557s、×43 次 start（`sounds/effect/staff_hit.wav`） |
| 怪物受击/死亡音效（`.mob` damage/die sound） | **未观测到（如实）** | 全量 12 个 loadAudio 标签中无 `R_GOBLIN_DMG`/`R_GOBLIN_DIE` 变体（audio.xml 存在这两组）；1:42×4 击杀时无新标签/新 start；需开发核查（不是通过） |
| 怪物出现/攻击发起/`.ani` 帧 sound/普攻 hitWav/跳跃/死亡 | **未观测到（如实）** | 无对应 loadAudio 标签 |
| 技能施放音效 | 无（符合当前实现） | 按 Z/A/S/D/F 前后 nStarts 272 不变，无新标签（t137/t138 注明未接技能 hitWav/帧 sound） |
| 技能动作/特效 Z（=A 槽） | **通过** | t145-skillZ1：press KeyZ 2773ms → **3076ms 紫黑色月牙斩击特效**（`shots/z1-crop-0083_03076ms.png`） |
| 技能动作/特效 A 槽 | **通过** | KeyA 3309ms → 3434ms 挥砍 → **3524/3701ms 紫色月牙弧光**（与 Z 同一技能，符合 `quickSkills.get(0)`） |
| 技能动作/特效 S 槽 | **部分（有动作）** | KeyS ~8509ms → 8546–8981ms 举剑蓄力/上挑姿态，未见明显段特效 |
| D/F/G/H 槽 | 空槽（按 D/F 无动作） | 技能栏放大 A/S 有 Lv.1 图标，D–H 空黑 |
| 剑士 #46/#8/#5/#77 逐一覆盖 | **未能（如实）** | E2EProbe 只绑定 2 个不同技能（Z=A 槽 + S 槽）；无 tooltip 可读技能名；未改 DB；女枪/男枪/震屏未测 |
| 玩家受击红字 | **通过** | `shots/x1-crop-0031_01208ms.png`、`x1-crop-0050_01870ms.png` 玩家头顶红色 **`-17`** |
| 连击 HUD | **通过** | x3 0054 帧（2139ms）：金色 **`4 Hit Combo!`** + **`50% 连击杀伤率 F 评分`**（`shots/x3-crop-0054_02139ms.png`） |
| 伤害数字/暴击 | 白字伤害可见（229/220/227 等）；**暴击「暴击 N」未触发** | `shots/hitnum-0038_01518ms.png` |
| 3 击 100% SSS | **未触发** | 本轮只出现 4 击 50% F（console 既有 `[t139]` 回退公式告警 1 条） |
| 受击闪白 / 命中火花 slashsmall1 | **未清晰确认（不写通过）** | 怪被 Lv60 一击秒杀，抓帧中未见可辨认的闪白峰值/火花 |
| 金币/物品飘字 kind | **未触发** | ws `0:39`=0；无拾取 |
| 回归：系统消息去调试句 | **通过** | 系统框只有「经验值加成」「暂时关闭金币寄售系统。」「已前往 […]」；`[t121] PVF 引擎就绪…` 仅在 console（OPFS 命中 0 / 134 两次 reload） |
| 回归：任务面板 | **通过** | `shots/reg-quest-panel.png`：标题「进行中的任务 (Q)」、页签「执行中(1)/任务列表(272)」、徽章「普通」、头像/复选框、委托交付/奖励/底部「已接取任务 (1)」、按钮 |
| 回归：NPC 气泡 | **通过** | `shots/reg-town-seria.png` 赛丽亚头顶「找赛丽亚谈谈。」；引导条全文可见 |
| 回归：城镇移动不加速 | **通过** | single right +110 px / single left −122 / double+hold right +124 / Shift+right +113（均 1000ms，同量级） |
| 回归：回城 | **通过** | 副本 Esc→(336,386)→`1:45 GIVEUP_GAME 回城（give-up） 1 2 568 249`→艾尔文防线·地下城入口 |

## 3. 音效链路时间线（audio hook + pmHook）

- 08:08:58.968Z `ctx.create`（running）→ 08:08:59.861Z decode `characterSelectStage_new.ogg`（1,505,146 B，93.3441s）→ start loop 93.3441s。
- 08:12:51.714Z 进游戏（赛丽亚房间）：stop 旧 → loadAudio `M_GATE_NEW` → decode 1,665,759 B/103.3841s → start loop。
- 08:14:48.387Z 点赛丽亚：loadAudio `NPC_SERIA_TALK_03` → start 1.1192s 1ch（1 次）。
- 08:14:59.419Z 切图主城：loadAudio `M_FOREST_TOWN` → start loop 87.2471s。
- 08:15:54.298Z 误入阿法利亚：loadAudio `M_ALFHLYRA` → start loop 140.1484s。
- 08:22:06.090Z 进洛兰（SELECT_DUNGEON id=1 diff=0）：loadAudio `M_FOREST_01_NEW` → start loop 92.4444s。
- 08:22:07Z–08:22:14Z 被 4 只哥布林围攻：`STAFF_HIT`、`SM_DMG_03/01/02` 相继 decode/start。
- 08:23:18Z 起按 X：`SM_ATK_01/02`、后 `SM_ATK_03` 三变体全部出现并 start。
- 08:25:33Z 起 t145-x3 反打：命中/击杀回包 `1:42`×4、`4 Hit Combo!`、玩家受击红字 `-17`；未见怪物受击/死亡音效标签。
- 08:27:51Z 起按 KeyZ / KeyA / KeyS：技能动作与紫色月牙特效出现；nStarts 不变（无技能音效）。
- 08:42:52Z 回城 → `M_FOREST_TOWN` loop 再 start（87.2471s）；08:45:33Z 传送回赛丽亚房间 → `M_GATE_NEW` loop 再 start（103.3841s）。
- 最终：nStarts 274 / nDecodes 26（0 失败）/ errors `[]`；`summary-counts.txt`、`warn-classify.txt`、`pmhook-final.txt`、`audio-06-final.json`。

## 4. 未达成 / 未触发 / 受阻（如实）

1. **真实出声**受限于 headless（`--mute-audio`、无声卡）：只证明管线执行；需在有声卡的桌面 Chrome 复测。
2. **怪物受击/死亡（及出现/攻击）音效**：pmHook 未见 `R_GOBLIN_DMG`/`R_GOBLIN_DIE` 等标签（audio.xml 存在），audio hook 无对应 start；建议开发核查 `.mob` 字段与调用点。
3. **剑士 #46/#8/#5/#77**：仅 2 个不同技能可放（Z=A 槽 + S 槽），无法逐一对应 4 个 ID；未能验证四技能各自动作时长/段数/段特效。
4. **受击闪白、命中火花、暴击、3 击 SSS、顿帧/震屏**未确认或未触发；女枪 BBQ 510ms、男枪 750ms 未测（角色是剑士）。
5. **金币/物品飘字 kind** 未触发（`0:39`=0）；`.ani` 帧 sound、SM_JUMP/SM_DIE、`.act`、AMBIENT/GROUP 未覆盖。
6. 怪物朝向（t125/t126）本轮未复测；t117/t126 已测项（NPC 菜单多页、toast 队列、引导条 X、tutorialtip 下一条等）未重复。

## 5. 证据索引（`analysis/e2e-final11/`）

- `README.md`（完整结论/逐项判读/复现/边界）；`raw/audio-06-final.json`、`raw/audio-01-after-login.json`、`raw/audio-00-before-login.json`、`raw/audio-live-final.json`；`raw/pmhook-final.txt`、`raw/bgm-ogg-check.txt`、`raw/summary-counts.txt`、`raw/warn-classify.txt`；`raw/events.jsonl`、`raw/monitor-summary.json`、`raw/resources.json`、`raw/assets-hash-check.txt`、`raw/opfs-estimate.json`、`raw/server-log-final11-round.txt`；抓帧目录 `raw/t145-dun1|t145-x1|t145-x2|t145-x3|t145-skillZ1|t145-skillsASD`；`shots/` 69 张精选图；`tools/`（含 `audio-hook.mjs`、`audio-session.mjs`）。
