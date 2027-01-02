# t154：真实浏览器 E2E 验收摘要 —— 音效第二批 / 技能 #5 #46 / 打击感补测 / 回归（dist `index-BHo2YjXx.js`）

> 任务：t154（browser-qa，attempt 1，`cd398437-4115-4d6d-84d2-161dba55c37b`）。执行：**2027-01-02 18:49–21:12（Asia/Shanghai）**。
> 完整证据与逐项判读见 [`analysis/e2e-final12/README.md`](../../analysis/e2e-final12/README.md)；脚本在 `analysis/e2e-final12/tools/`，截图在 `analysis/e2e-final12/shots/`（35 张），原始 JSON/抓帧/日志在 `analysis/e2e-final12/raw/`（非 profile 243 文件约 152.8 MB）。
> 角色：E2EProbe（id=10002，Lv60 剑士，admin）。**未改 DB / 源码 / 测试 / dist / game-files**；未跑 run-acceptance、未动 scripts/acceptance、未 commit/push。
> 说明：本会话分两轮（第一轮 18:52–20:20；第二轮 20:24–21:12）。工具调用之间间隔长，角色几次被服务端回收连接（19:30:25「长时间无数据」等），重登后继续补测。无引用 t147/t148/t146 报告自述作为通过依据；关键项均以本轮实测数据判定。

## 1. 绑定与环境

- **入口（CDP = HTTP = dist，5/5 一致）**：`/webplay/` 200 引用 `./assets/index-BHo2YjXx.js`；`index-BHo2YjXx.js` **813,172 B `b0bdfa1a55e92a85b4c6ad6a667615ee641bcc3e802c54913bb3ff7de4a3fb9c`**；`pvfWorker-A5Gm-knD.js` **92,544 B `c81f1a80a3b7f7c41c64996363a20e3a18649442b6765d3bf7b99d95b1f3a80d`**；`index.html` **5,057 B `f66f2e08c46311dd65750d7b259524a9a6a06be86ecf5668acf930a8090a9260`**；CSS `22f00de2…`、`core.wasm` `59b75e72…`、`wasm_exec.js` `4703f2fb…`（未变）。旧 `index-8pATNjAV.js`、`pvfWorker-BZWuN4Ks.js` → **404**。dist mtime 全程 18:47:23、hash 未变。全新 profile OPFS 首次加载命中 0；随后 reload 命中 134。
- **monitor（第二轮）**：`12:24:32.114Z → 13:02:32.361Z`（本地 20:24:32–21:02:32，elapsedMs 2,280,247），`final=true`，361 事件；**consoleErrors / exceptions / logErrors / failedRequests / httpErrors = 0**；requests 22、wsSent 63（1,968 B）、wsRecv 54（5,448 B）；console 8 条（protocol-ui×4、rankConfig×2、`[t121] PVF 引擎就绪：205,111 条目 (OPFS 命中 134 次)`×2）；warn 197 条全既有（`[combat]` 62、lineA 42、other 41、monster.damage 24、t49 20、t102 4、`[t139]` 2、t138 2），0 条 `[audio]`/找不到音频/解码失败。
- **monitor（第一轮）**：`10:52:36.100Z → 12:14:12.690Z`，`final=true`，163 事件；五类错误全 0；`[t121] …(OPFS 命中 0 次)` 一次；warn 79 条全既有、无 `[t139]`。
- **进程**：自启 Chrome（PID 6912 第一轮 / 35776 第二轮）已 `Browser.close`；`chrome(9333): none`；monitor 与 audio-session 已停；**9333 无 LISTEN**；**java PID 6176 未动、仍在**。

## 2. 结论表

| 项 | 结果 | 关键证据 |
| --- | --- | --- |
| AudioContext / decode / start 管线 | **通过（管线）** | 真实 `pointerdown(btn-login)`（t=116317）→ **381ms 后** `ctx.create`（t=116698，`initialState=running`/48kHz）；decode 全 ok（第一轮 24 条、round2-a 32 条、round3 28 条，0 失败、0 errors）；liveContext running |
| **`.chr [weapon wav]` 命中回退** | **通过** | round3 `loadAudio` **`STICKA_HIT_01`**（decode 0.2779s / 13,580 B，start ×3）与 **`STICKA_HIT_02`**（decode 0.2769s / 13,538 B，start ×1）；audio.xml：`sounds\char\swordman\weapon\stickA_hit_01/02.wav`；round3 的 14 个标签与 14 组 decode 时长/字节一一对应 |
| 挥砍仍 R_SM_ATK（未被 weapon 覆盖） | **通过** | round3 `SM_ATK_01` 0.2728s×5、`SM_ATK_02` 0.2409s×3、`SM_ATK_03` 0.4789s×3；无武器挥砍标签；符合「职业 R_*_ATK 优先」 |
| **跳跃 SM_JUMP** | **通过（副本内）** | 第一轮副本按 C → `loadAudio SM_JUMP`（id 776）；decode **0.14s / 6,300 B / 1ch**（12:04:36.026Z）；第一轮 start 0.14s×2；城镇按 C 无变化（只挂副本引擎） |
| **UI CLICK_BUTTON1** | **通过** | 第一轮点击频道按钮后 pmHook `CLICK_BUTTON1`；decode 0.46s / 21,888 B / 1ch；start 第一轮 ×8、round2-a ×5、round3 ×5 |
| **拾取 ITEM_PICK** | **通过（物品）** | 第二轮 `0:39`×3、`1:46`×3；`ITEM_PICK` decode 0.0294s / 2,500 B / 1ch，start 2 次（12:29:13.561Z、12:59:46.196Z） |
| 金币 `GOLD_DROP1/2` | **未观测到** | 无 GOLD_DROP 标签/start；最早 1 次 `0:39`（12:28:55.460Z）无独立 start；round2-a 另有 1 个未归因 0.3985s → 50/50 未验证 |
| NPC talkWav | **通过** | 第一轮点赛丽亚 → `NPC_SERIA_TALK_02`；decode/start 1.167s / 53,062 B / 1ch，**仅 1 次 start**（11:18:59.351Z） |
| BGM 正常 | **通过** | `M_CHARACTER_SELECT_NEW`（93.3441s）、`M_GATE_NEW`（103.3841s）、`M_FOREST_TOWN`（87.2471s）、`M_FOREST_01_NEW`（92.4444s）；loop start 与 ogg 时长一致（第一轮 10:56:58.240Z / 11:01:07.435Z / 11:51:55.340Z / 11:59:11.536Z；round3 12:56:18.610Z / 12:57:54.230Z / 12:58:27.415Z / 12:59:23.573Z） |
| 受击/攻击音回归 | **通过** | round3 `SM_DMG_03` 0.2481×2、`SM_DMG_01` 0.3251×1、`STAFF_HIT` 0.4557×3；round2-a `SM_DMG_02` 0.2757×3 等；第一轮 0.2757×182 / 0.3251×191 / 0.2481×549 / 0.4557×183（三变体两轮均出现） |
| `.act [SOUND]`（洛兰哥布林） | **未观测到** | 全部 loadAudio 无 monster `.act` 标签；洛兰 goblin `.mob` 无字段（t146）；本轮无带字段怪样本 |
| `.ani` 帧 sound（技能 #5/#46） | 无新音频（符合 t146） | round3 按 Z/A/S 前后 nStarts 均 31 |
| **技能 Z/A = #5 鬼斩** | **通过（动作+特效可见）** | `t154-sk5`：press KeyZ 1909ms → **1988ms 帧巨大紫色月牙弧光** → 2203ms 仍见 → 2467ms 后仰收招；目视无 fireexplosion 占位 |
| **技能 S = #46 上挑** | **通过（特效可见）** | `t154-sk1`：press KeyS 1656ms → 1725ms 起手 → **1949ms 帧巨大蓝紫月牙+白刃光** → 2296ms 后消失；形态与 `vaneslash/upper.ani` 一致 |
| #5/#46 精确时长/双段/命中特效 | **未达成** | 帧级近似（小时段可见），未验证 950+650 / 500ms 精确值、`hardattack1/2` 切换、`darkhit1`、maxHoldMs 1600 |
| 其它 20 键 / 未映射去占位 | **未触发（不可测）** | 角色只学 A/S 两个技能；浏览器不能施放未学技能 |
| 3 击 SSS（单怪停手） | **未触发** | 第一轮 `1:42`=0；第二轮 `1:42`×8 = 两批各 4 只同 tick（12:28:55.458–459Z、12:59:31.101–102Z）；`[t139]`×2（4 击回退）吻合；未见 100% SSS |
| 暴击多采样 ≥20 | **未达成** | `1:42` 命中回包共 8 次 <20；未逐帧统计暴击字样；已保存帧伤害数字全白，无「暴击 N」 |
| 受击闪白 / 命中火花 | **未确认** | 未做 ≥60fps 裁剪；60 级秒杀 Lv1 怪；不写通过 |
| 玩家受击红字 | **画面可见** | `raw/dun-02.png`、`raw/final-screen.png`、`raw/dun-03.png` 红色 `-17` |
| 顿帧仍 0 | **未触发（未见）** | 无顿帧证据；不声称已验证为 0 |
| 回归：BGM 换图 | **通过** | 选角→赛丽亚房间→主城→洛兰 4 次换曲 |
| 回归：系统框无调试句 | **通过** | 截图系统框只有经验值加成/金币寄售/已前往…；仅 console `[t121]` |
| 回归：console 零 error/exception/failedRequests | **通过** | 两轮 monitor 全 0 |
| 回归：ws `0:39`/掉落 | **通过（出现 3 次）** | 第二轮 `0:39`×3、`1:46`×3、`1:42`×8；第一轮 0:39=0、1:42=0 |
| 回归：任务面板/气泡/城镇测速/朝向 | **未复测（如实）** | 本轮未执行；t145/t126 已测，不重复声明通过 |

## 3. 音效时间线（关键墙钟，UTC）

- 第一轮：10:56:53.658Z `ctx.create`（pointerdown 381ms 后，running）；10:56:58.240Z 首曲 `M_CHARACTER_SELECT_NEW` loop 93.3441s；10:59:53.674Z `CLICK_BUTTON1` 0.46s（+后续）；11:01:07.435Z `M_GATE_NEW` 103.3841s（进赛丽亚房间）；11:18:59.351Z `NPC_SERIA_TALK_02` 1.167s（仅 1 次）；11:33:49.860Z/11:44:38.593Z 重登后两首 loop；11:51:55.340Z `M_FOREST_TOWN` 87.2471s；11:59:11.536Z `M_FOREST_01_NEW` 92.4444s（进洛兰）；12:04:36.026Z `SM_JUMP` 0.14s（decode）；12:14:10Z `SM_ATK_02` 0.2409s（按 X 未命中）。第一轮 1:42/0:39 = 0。
- 第二轮（reload 前 round2-a）：12:28:55.458Z 四个 `1:42`（击杀 4 只同 tick）；12:29:03.831Z 同帧出现 0.2779×3、0.2769×1（时长/字节与 round3 的 STICKA_HIT_01/02 一致，但当时未装 pmHook，无标签名）与未归因 0.3985×1；12:29:13.561Z `ITEM_PICK` 0.0294s；0:39 在 12:29:13.657Z。
- 第二轮 reload 后 round3：12:56:18.610Z 首曲；12:56:25.673Z `CLICK_BUTTON1` 0.46s×5；12:57:54.230Z `M_GATE_NEW`；12:58:27.415Z `M_FOREST_TOWN`；12:59:23.573Z `M_FOREST_01_NEW`；12:59:28.914Z `STAFF_HIT` 0.4557s×3、`SM_DMG_03` 0.2481s×2、`SM_DMG_01` 0.3251s×1；12:59:31.082–.102Z `1:42`×4（4 只）；12:59:32.974Z `STICKA_HIT_01` 0.2779s×3、`.985Z STICKA_HIT_02` 0.2769s×1；12:59:45.492Z `0:39`；12:59:46.196Z `ITEM_PICK` 0.0294s；12:59:57.229Z `SM_ATK_03` 0.4789s；13:00:28.524Z `SM_ATK_02` 0.2409s×3；13:00:06.843Z 起 `SM_ATK_01` 0.2728s（共 ×5）。`1:42` 两批共 8；`0:39` 3 次；`1:46` 3 次。
- 最终 round3 `audio-06-final.json`：nStarts 31、nDecodes 28（14 个音频×2）、errors 0；全部 14 个 loadAudio 与 decode 时长/字节一一对应（§2.1 表）。

## 4. 未达成 / 未触发 / 受阻（如实）

1. **物理出声**（headless `--mute-audio`、无声卡）：只证明 WebAudio 管线执行。
2. **GOLD_DROP1/2**：3 次 `0:39` 中 2 次见 `ITEM_PICK`；无金币标签；`0.3985s`（18,874 B）1 次未归因（round2-a 12:29:03.831Z，pmHook 未注入）→ 50/50 未验证。
3. **`.act [SOUND]`（洛兰哥布林）**：未观测到任何 monster `.act` 标签。
4. **剑士 #5/#46**：仅帧级近似（特效形态可见、收招/消失帧）；未验证 950+650 / 500ms 精确时长、双段切换、`darkhit1`、maxHoldMs 1600。
5. **其它 20 键（t148 28 键中未学）/未映射去占位**：角色只学 A/S 两技能，未测；t148 测试层结论不作为本轮浏览器证据。
6. **3 击 SSS（单怪停手）**：两批各 4 只同 tick，无 3 击窗口；`[t139]` 出现 2 条（4 击回退）。
7. **暴击多采样**：命中回包 8 次 <20，未达成；无「暴击 N」。
8. **受击闪白 / 命中火花（60fps 裁剪）/ 顿帧 / 金币飘字**：未做或未触发。
9. **B 段武器命中音 `STICKB_HIT_01`**：本轮只抽到 A 段 `STICKA_HIT_01/02`。
10. **回归未复测项**：任务面板、NPC 气泡、城镇双击/Shift 不加速、朝向、tutorialtip 下一条等。

## 5. 证据索引（`analysis/e2e-final12/`）

- `README.md`（完整结论/逐项/复现/边界）；`raw/audio-round3.json`、`raw/audio-round3b.json`、`raw/audio-06-final.json`、`raw/audio-round2-a.json`、`raw/audio-01-after-login.json`、`raw/round1-audio-live.json`、`raw/summary-counts.txt`、`raw/summary-counts-final.txt`；`raw/pmhook-final.txt`、`raw/pmhook-round3.txt`；`raw/events.jsonl`（361）、`raw/ws-full.jsonl`（117）、`raw/round1-events.jsonl`、`raw/round1-ws-full.jsonl`；`raw/monitor-summary.json`、`raw/round1-monitor-summary.json`；`raw/resources.json`、`raw/assets-hash-check.txt`（5/5 `match=True`）、`raw/opfs-estimate.json`、`raw/server-log-final12-round.txt`；抓帧 `raw/t154-sk1/`（72）、`raw/t154-sk5/`（50）、`raw/t154-x1/`（14）；`shots/`（35 张，含 `sk1-crop-0036_01949ms.png` 上挑蓝紫弧、`sk5-crop-0022_01988ms.png` 鬼斩紫月牙等）；`tools/`。
