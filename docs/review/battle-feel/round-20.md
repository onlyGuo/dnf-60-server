# 战斗体验复审 · 第 20 轮（t137 音效第一批 / t138 技能表现第一批 / t139 打击感第一批；tracked dist 未重建；最终源码 `dungeonEngine.ts` `b063c5a8` 344,119 B 15:07:42）

- 审查者：`reviewer`；任务 `t140`（attempt `5cb593ca-509e-431e-961a-6594ce93fe8e`，Kind=work，需回填 verdict）；时间 2027-01-02 15:14–15:45（Asia/Shanghai）；工作区 `F:\Project\IdeaProject\dnf-60-server`。
- 被审：`t137`（web-engineer-2，attempt `ffb97d43-ec9b-4b19-89ae-f3da232122cd`，音效第一批）、`t138`（web-engineer-1，attempt `a8a0c1dc-640c-4bf7-a805-6b567b36e4c1`，技能表现第一批）、`t139`（web-engineer-2，attempt `f196479e-6f68-4ebb-91da-0f54bb9b1f79`，打击感第一批）。
- 依据：`docs/verify/t137-audio-batch1.md`（`3a11f310d137d988…`，18,284 B，13:30:39）、`docs/verify/t138-skill-batch1.md`（`91add5b0f74c313b…`，21,325 B，14:44:21）、`docs/verify/t139-impact-batch1.md`（`e511a9ce7d0ccca4…`，14,099 B，15:14:52）；审计/逆向基线 `docs/reverse/audio-system.md`（`bee92e74…`）、`docs/reverse/audio-assets-inventory.md`（`c20f6976…`）、`docs/audit/audio-gap-2027-01-02.md`（`6f991462…`）、`docs/audit/skill-presentation-gap-2027-01-02.md`（`26bc6481…`）、`docs/audit/combat-feel-gap-2027-01-02.md`（`b2ade1f4…`）、`docs/verify/t133/audio-inventory.json`（`7e623421…`）；用户 12:13 反馈（音效没有/打击感没有/技能效果没有）；round-18/19 复审。
- 写范围：**只写本文件** + `%TEMP%` 探针/临时构建（`t140-*`）。未改产品/测试/audit/其它文档；未重建/覆盖 tracked dist。
- **不采信自述**：以下为本轮读码、真实 PVF/audio.xml 独立复算、独立探针（含真实引擎 harness）、独立构建、独立测试与门禁复跑结果；三份报告的数字只在独立复核一致时才采信。
- 运行环境：Node v24.14.0，PowerShell，cwd=`web-client/`（另注明者除外）。

---

## 0. 结论

**verdict = `needs_revision`**（任务回填 `failed`，含 3 条 medium + 1 条 low）。

第一批三批改动**主体通过**：真实 audio.xml 解析恢复（1,298 RANDOM / 3,239 ITEM / 64 GROUP / 130 ITEM）、`M_CHARACTER_SELECT_NEW` 正确、unlock 全局手势与重试、RANDOM 先选变体再缓存（独立 200 次播放去重分布）、事件接线锚点、剑士 4 技能真实 `.chr` motion/真实 `.ani` 帧时长/段特效/命中特效、枪手 3 技能时长数据化、震屏消费真实 `[shake screen]`（2 500 / 3 300 / 5 100）、命中火花/受击闪白/连击 HUD/暴击文案/受击红字、顿帧仍 0、tsc/测试/门禁全部通过——均经独立复核。

但有 **4 条应修项**（3 medium + 1 low），其中 3 条是**真实数据核对后的事实性偏差**（不是风格问题）：

| id | 级别 | 摘要 |
|---|---|---|
| **R20-F1** | medium | `DREAMMAN_DMG_01` 自引用 RANDOM 组：解析器无限自展开至 8 层 → 实测 4,000 次抽样 **3,985 次落 `DREAMMAN_DMG_02`、15 次 `01`（≈99.6%:0.4%）**，与 PVF 成员表 50/50（同名 EFFECT `sounds\mon\actx_1\dreamman_dmg_01.wav` + `dreamman_dmg_02.wav`）不符；影响真实 `monster/act8/chiefmong/chiefmong.mob` 的 `damageSound`。t137 报告仅披露「1 处引用自身、非真嵌套」，未给后果，无测试。 |
| **R20-F2** | medium | `playerAudioTags.ts` 的 job 6（暗夜使者 thief）缺 `jump: 'TF_JUMP'`，报告/注释/测试均称「无 TF_JUMP（audio.xml 实测缺失）」；但真实 `audio.xml` **L1547 `<EFFECT ID="TF_JUMP" FILE="sounds\char\thief\tf_jump.wav"/>`** 存在（并已用谱系 `sounds\char\thief\` 反查确认属 job 6）。结果：暗夜使者起跳无声；`t137Audio.test.ts` L215 把错误事实固化为断言。 |
| **R20-F3** | medium | 女枪（job 5）BBQ #14 `maxHoldMs` 走 `lookupSkillPresentation(5,14)` 回退男枪 `2:14` 表 → 读男枪 `character/gunner/animation/aerialknee.ani` **750ms**；但女枪真实动画在 `character/gunner/atanimation/aerialknee.ani` **510ms**（`JOB_CONFIG[5].aniDir=character/gunner/atanimation` L646；真实 `.chr [etc motion]` 写 `ATAnimation/AerialKnee.ani`）。独立真实引擎探针：job 2 与 job 5 的 #14 `maxHoldMs` 均为 **750**；女枪动作只有 510ms → 多 240ms 空窗。t138 harness 对 job 5 也用男枪 `layerDir`，掩盖了该差异。 |
| **R20-F4** | low | `renderMonster` 受击闪白 sprite 路径的 `drawSprite(...)` 调用（L6851）漏传 `f.flipV`（本体 `drawAniAt` 传了，见 `pvfCatalog.ts` L2291；闪白旋转分支传了 `f.flipH, f.flipV`）。若命中帧 `flipV=true`，闪白叠加与本体上下翻转不一致。t138 夹具 46 文件 278 帧 flipV 全 0，暂时不显；属真实代码缺口。 |

其余为 low 观察（§8）：foreman 夹具行尾 `\r\r\n`（4,484 B vs 真实 4,361 B，语义等价）、61/1,369 个 `.mob` 音效标签在 audio.xml 不存在（数据本身缺失，引擎不猜、每标签一次告警，但报告未登记）、t138 报告「t66 21/21」实为 t66(9)+t137AudioEvents(12) 合计（易误读）、三份报告行号是各自时点（t139 后 `dungeonEngine.ts` 行号已右移）等。

**重要提醒**：**tracked dist 仍未重建**（`dist/assets/index-B5s1MVga.js` 783,105 B `9decf87341292848` 10:48:48，三批修复都只在源码/测试/临时构建里）。用户当前通过 `/webplay/` 打开的仍是 10:48 的旧产物，**本次修复在 captain 重建 dist 之前不会对用户生效**；`tests/baseline` 13/14（dist-consistency 失败）为预期。captain 需：修 R20-F1/F2/F3/F4 → 重建 dist → 重跑 `run-acceptance` → 更新 artifacts（当前 11:55:54 的 405/405 早于三批修复，不含新增测试）。

---

## 1. 快照与范围（字节绑定）

### 1.1 三批改动字节（认领后冻结，与 captain 15:15 快照一致）

| 文件 | 字节 | 时间 | sha256 前 16 | 归属 |
|---|---:|---|---|---|
| `web-client/src/data-pvf/audioXml.ts`（新） | 12,917 | 13:03:33 | `bbbfef99c1040f91` | t137 |
| `web-client/src/data-pvf/playerAudioTags.ts`（新） | 3,660 | 13:09:20 | `970a85735e501e8c` | t137 |
| `web-client/src/pvfWorker.ts` | 45,309 | 13:06:21 | `af42a81761033995` | t137 |
| `web-client/src/resourceManager.ts` | 13,417 | 13:06:35 | `6f4e40e114ab4559` | t137 |
| `web-client/src/main.ts` | 281,581 | 13:08:26 | `c2b5ee83111b5513` | t137 |
| `web-client/src/data-pvf/mobParser.ts` | 15,685 | 13:08:31 | `9d5fa92a14f568ff` | t137 |
| `web-client/src/audio.ts` | 7,635 | 13:28:11 | `d107d7919206a88f` | t137 |
| `web-client/src/data-pvf/skillPresentation.ts`（新） | 10,808 | 14:07:57 | `2c45694ce6ee428a` | t138 |
| `web-client/src/pvfCatalog.ts` | 138,785 | 14:25:46 | `8a1a0a9295e43dd3` | t137（5 字段）+ t138（preload） |
| `web-client/src/dungeonEngine.ts` | 344,119 | 15:07:42 | `b063c5a82030b084` | t137 + t138 + t139 |
| `web-client/tests/data-pvf/t137Audio.test.ts`（新） | 18,246 | 13:18:09 | `3446d2da0c9ad251` | t137 |
| `web-client/tests/battle/t137AudioEvents.test.ts`（新） | 17,910 | 13:29:52 | `b862185181e9b5aa` | t137 |
| `web-client/tests/data-pvf/t138SkillPresentation.test.ts`（新） | 11,543 | 14:31:04 | `94d3c7ab8d77cddc` | t138 |
| `web-client/tests/battle/t138SkillPresentationEngine.test.ts`（新） | 23,540 | 14:35:41 | `b19c8d4aaf25db80` | t138 |
| `web-client/tests/battle/t66-p1-engine.test.ts` | 28,734 | 14:26:19 | `946b5cd5e6a9755f` | t138（B-08 护栏 15→12） |
| `web-client/tests/battle/t139ImpactBatch1.test.ts`（新） | 25,257 | 15:11:13 | `24d2b53cf5c7d614` | t139 |

夹具：`tests/data-pvf/fixtures/t137/`（2 文件 6,230 B：`foreman_gonlinitem.mob.txt` 4,484 B、`audio-subset.xml` 1,746 B）；`tests/data-pvf/fixtures/t138/`（58 文件 24,218 B：46 个 `.ani` 原字节 + 9 个 hiteffect 候选 + 2 个清单 + README；报告称原始 `.ani` 22,238 B）。

### 1.2 未变/越界核对

- **未变产品**：`src/data-pvf/monsterAi.ts` `0135c3a7f3b9d660` 66,558 B 10:42:25；`src/pvfPanels.ts` `654a6701ff96b9fe` 108,009 B 09:25:19。
- **tracked dist 未重建**（与 captain 快照一致）：`dist/assets/index-B5s1MVga.js` 783,105 B `9decf87341292848` 10:48:48；`dist/index.html` 5,057 B `0f57a2cf20a208de`；`dist/assets/index-CoKsg9pB.css` 5,040 B `22f00de222a73bdf`；`dist/assets/pvfWorker-198r-1f8.js` 88,440 B `3525c8f4ab49662b`；`wasm/core.wasm` 5,133,579 B `59b75e7271e1ef37`；`wasm/wasm_exec.js` 17,567 B `4703f2fbe910e05f`。`dist/assets` 仅 3 个文件。全部 mtime 未变（10:48:48 等）。
- **范围**（12:40 之后全量 mtime 扫描，排除 artifacts/报告）：产品源码只有 `web-client/src/*`（上述 10 文件）与新增测试/夹具；`web-client/scripts`、`docs/test`（验收矩阵）、`src/`（Java）、`game-files/ch12`、`client-patch-ch12` 无改动；12:40 后非 src/tests/docs 只有 `web-client/scripts/audit/reports/demo-t49.json`（14:38:26）与 `unverified-semantics-report.json`（14:39:07）——门禁运行输出（audit 脚本本身未改）。3 批均未改 Java/PVF/矩阵/audit 脚本/dist。
- 报告产物：`docs/verify/t137-gate.json`（694,919 B 13:28:51）、`t137-behavior-drift.json`（3,181,876 B 13:29:22）、`t139-gate.json`（705,459 B 15:12:05）、`t139-behavior-drift.json`（3,181,876 B 15:12:17）。

---

## 2. t137（音效第一批）复核

### 2.1 真实 `audio.xml` 全量独立复算 —— 与报告一致

`game-files/ch12/audio.xml` 763,079 B（UTF-8 读取 763,079 chars）。`%TEMP%\t140-audioxml-probe.mjs`（当前 `soundAudioXml`，不对，当前 `audioXml.ts`）实测：

- `stats = {effects:7014, music:171, ambient:571, randomGroups:1298, randomItems:3239, groups:64, groupItems:130, skipped:1}`；`warnings=0`。
- 原始开标签独立计数：`<EFFECT` 6,445、`<MUSIC` 170、`<AMBIENT` 571、`<RANDOM` 1,298、`<GROUP` 64、`<ITEM` 3,369（=3,239 RANDOM + 130 GROUP）→ 与 stats 自洽（6445+170+571=7,186 标签有效+1 skipped；6443 EFFECT+1 `.ogg` EFFECT `FINALSPIRIT`→music 171）。
- PROB：min 1 / max 100，无非法；**7 个组 PROB 和 ≠100**（加权按 total 归一，非缺陷，报告未提）。`pickWeightedRandom` 边界（R_SM_ATK 33/33/34）：rng 0/0.3299→01、0.33/0.6599→02、0.66/0.9999→03；6,000 次经验 **1,966 / 1,949 / 2,085**（≈33/33/34）。
- `R_SM_ATK`→`[{SM_ATK_01,33},{SM_ATK_02,33},{SM_ATK_03,34}]`；`G_BACK_SUPLEX_START`→`[{FT_BACK_SUPLEX,0.5,0}]`；`SM_ATK_01`→`sounds/char/swordman/sm_atk_01.wav`；`M_FOREST_TOWN`→`music/forest_town.ogg`；`MOSQUITO_LOOP`→effect+ambient `sounds/effect/amb/mosquito.wav`。GROUP 含 35 个 RANDOM 成员引用（如 `G_KBUGS_AMB`）；`audioTagKind`、`pickBgmTagFromMapSounds`（首个 MUSIC / 无则 null）按预期。
- **自引用 RANDOM（R20-F1）**：`randomItems` 中 `DREAMMAN_DMG_01 → [{DREAMMAN_DMG_01,50},{DREAMMAN_DMG_02,50}]`（`audio.xml` L11518-11520）；同时 L11391 存在 `<EFFECT ID="DREAMMAN_DMG_01" FILE="sounds\mon\actx_1\dreamman_dmg_01.wav"/>`（L11392 为 02）。`resolveAudioTagVariant(tags,'DREAMMAN_DMG_01')` 4,000 次 → `{DREAMMAN_DMG_02:3985, DREAMMAN_DMG_01:15}`。原因：`randomItemsOf`（L243-251）只按 `randomItems` 命中，不识别「成员与组同名」；`resolveAudioTagVariant`（L284-299）对每个成员继续展开，选回自身（rng<0.5）就再掷，直到 8 层上限才返回当前串。**影响**：全库唯一自引用组；被 `monster/act8/chiefmong/chiefmong.mob` 的 `damageSound` 引用（独立扫描 1,135 mob）。预期 50/50（同名 EFFECT `dreamman_dmg_01.wav`/`dreamman_dmg_02.wav`），实际 ≈99.6% 播 02。报告 §1 仅说「1 处引用自身（非真嵌套）」，未给分布偏差/影响。

### 2.2 BGM/标签/玩家标签 —— 通过（TF_JUMP 例外见 R20-F2）

- `M_CHARACTER_SELECT_NEW` 在真实 audio.xml `music` 中存在（`music/characterselectstage_new.ogg`）；旧 `M_CHARACTERSELECTSTAGE_NEW` 不存在，且 `src` 中已无残留（grep 0 命中）。`main.ts` 三处（L965/980/1040）已改为 `M_CHARACTER_SELECT_NEW`；城镇（L2021-2031）与地下城房间（dungeonEngine L1514-1526）选「首个属于 MUSIC 的标签」，无则各按 key 告警一次并跳过；`main.bgmSkippedWarned` 存在。
- `PLAYER_AUDIO_TAGS` 中已列标签在真实 audio.xml 全部存在（missing=[]）；`pickPlayerAudioTag` 输出与表一致；job 1 die `R_FT_DIE`、job 2/5 无 `R_*_ATK`、job 6 无 `R_TF_ATK`（但见下）、圣职者连段 1/2/3、越界/0 回退 01；`R_GN_ATK`/`R_FG_ATK`/`R_MF_ATK` 确实不存在（精确正则 0 命中，除 `R_TF_ATK12`）。
- WZ 前缀在 `sounds\char\wizard\`、FT 在 `sounds\char\fighter\`（`WZ_JUMP`/`WZ_DIE`/`FT_JUMP`/`R_FT_ATK` 成员文件核对）——报告对任务书假设的纠正成立。
- **R20-F2**：真实 `audio.xml` L1547 存在 `<EFFECT ID="TF_JUMP" FILE="sounds\char\thief\tf_jump.wav"/>`；job 6 在 `main.ts` L276 / `pvfCatalog` JOB_CONFIG = 暗夜使者（thief 目录）。`playerAudioTags.ts` L16 注释写「job 6 的跳跃（无 TF_JUMP 标签）」、L47 `6: { damage:'R_TF_DMG', die:'TF_DIE' }` 无 jump；`t137-audio-batch1.md` L65/L145 写「—（无 TF_JUMP）」「audio.xml 实测缺失」；`t137Audio.test.ts` L208 注释与 L215 `assert.equal(pickPlayerAudioTag(6,'jump'), '')`。另外真实 audio.xml 还有 `R_TF_ATK12`（L1591）、`TF_ATK3`/`TF_ATK4`/`TF_ATK12_01/02`（L1506-1509，thief 目录），报告称 job 6 无攻击标签亦不精确（语义未确认不猜可以，但应如实记录存在）。

### 2.3 unlock / toggle / RANDOM 缓存 / inflight / 缺失告警 —— 通过

- `audio.ts`：`unlock()` L35-70 —— try/catch、失败计数 `unlockFailures`/`unlockLastError`、不置 `enabled`、半初始化（ctx 建好但 gain 未建）清理 `ctx.close()` 并置空、`desiredBgmTag` 恢复；`setEnabled(on)` L76-90 —— 关闭停 `bgmSource`、置 `playingBgmTag=''`、保留 `desiredBgmTag`；`resolvePlayableTag` L96-108 调 `res.resolveAudioTagVariant`；`fetchAndDecode` L110-155 先解析变体、按 `loaded.tag || resolved` 缓存、`inflightKey = bgm|sfx:KEY` 分键、缺失/解码失败计数 + `warnedAudioKeys` 每标签一次；`playSfxTag` L182-198 空标签防御/`enabled` 门。
- `main.ts`：L816-834 —— `btnAudio` click + `document.addEventListener('pointerdown'/'keydown', tryGestureUnlock, {capture:true})`（覆盖登录/注册 DOM 按钮与 Enter），`audioMutedByUser` 防自动恢复；`doLogin` L864 `await unlockSound()`；`settings:toggle_audio` L3693-3708 —— 开→`unlock()`（成功回显已开启，失败保持静音、下次手势重试），关→`setEnabled(false)`。`tryGestureUnlock` 仅在 `!audio.enabled && !audioMutedByUser` 时重复尝试（失败可重试）。
- 独立探针（`t140-random-dist.mjs`）：真实 audio.xml 标签表 + `GameAudio` + FakeCtx，200 次 `playSfxTag('R_SM_ATK')` → `distinct loads=3`（`SM_ATK_01/02/03` 各加载一次后缓存命中），`containsGroupName=false` → 不再固定首变体、不再以组名请求。6000 次分布见 §2.1。
- `resourceManager.ts` L133-150 保存 `audioTags`/`getAudioTags`/`resolveAudioTagVariant`/`pickBgmTagFromMapSounds`，`loadAudio` L351-354 传 `tag`；`pvfWorker.loadAudioXml` L685-718 改用 `parseAudioXml`、`music` 仍走 manifest 映射、`audioTags` 带 randomItems/groups/ambient/attrs、`loadAudioByTagOrPath` L1009-1050 RANDOM 兜底（L1012-1013）并回传 `tag`（L1147）；worker `audioTags` 在 L509/618/91 初始化。

### 2.4 事件接线与 `.mob` 五类音效 —— 通过（锚点已核对；报告行号为 t137 时点）

- `dungeonEngine.ts` 调用点 grep 全部命中且与报告语义一致：`playSfxTag(` 13 处（含 L1722 appear、L5416 damage、L5513 die、L5712 怪物命中玩家 `.atk hit wav`、L5871 attack、L2149 帧 sound、L5415 hitWav、L5043 破坏物 hitWav、L5038 destroyWav 旧有）；玩家 `playPlayerSfx` L3026；`atkHitWav` L3020-3022（`peekPvfAtk(atkPath)?.hitWav ?? ''`）；`damageSingleMonster(..., hitWav?)` L5344-5355（末参可选，L5415 播）；`hitWav` 赋值 5 处（L2690 冲刺、L2767 跳跃子弹、L2788 跳跃近战、L2910 枪手子弹、L2935 剑士普攻）+ 弹药命中 L4979 传 `p.hitWav` + 近战 L5290 传 `melee.hitWav`；玩家 `jump` L2303、`attack` L2636（comboStep）、`damage` L5713（nextHp>0）、`die` L5773；帧 sound L2138-2154（`sampleAniFrame` + `soundKeys[aniPath]='frameIdx:sound'` 去重，同帧多 tick 不重播）；`.mob` 五声：appear L1722、attack L5871、damage L5416（hp>0）、die L5513、命中玩家 L5712（`attackAtkPath` 的 `peekPvfAtk` hitWav）。
- `mobParser.ts` L65-69 类型、L111 键名表、L193-197 变量、L353-367 五个 case（`unquoteValue`）、L470-474 返回；`pvfCatalog.ts` L493-501 类型、L3286-3290 映射。真实全库 1,135 `.mob`（`%TEMP%\t127-mobs.json`，parseMobScript 0 异常）五类字段非空数：**damage 465 / die 450 / appear 194 / ambient 160 / attack 100**（合计 1,369 标签）。其中 715 RANDOM、565 EFFECT、28 AMBIENT、**61 unknown（在 audio.xml 不存在）**——见 §8 观察②；报告未列此数字。
- foreman 夹具：4,484 B，`parseMobScript` → `damageSound='R_GOBLIN_DMG'`、`dieSound='R_GOBLIN_DIE'`，注释掉的 `attack/appear/ambient` 三行不解析；与真实 `monster/newmonsters/goblin/foreman_gonlin/foreman_gonlinitem.mob`（4,361 B）**逐行仅行尾不同**（夹具每行 `\r\r\n`，真实 `\r\n`），语义等价——见 §8 观察①。报告称「真实 foreman 全文」，字节不完全一致，记录如实。
- talkWav 去重：`openNpcDialog`（main L2634-2642）不再播；`interactWithNpcPlacement` L2765 播一次；`triggerDirectNpcObject` L2777-2795 的 vending 对话分支与 `npc_talk`（L3140）都在 `interactWithNpcPlacement` 之后进入，grep 全仓无其它 `openNpcDialog`/`triggerDirectNpcObject` 调用点 → 不丢路径。`farewellWav` 两处（L2432/L2689）保持未改（GL 遗留已列）。

---

## 3. t138（技能表现第一批）复核

### 3.1 表与真实 PVF —— 对照通过（女枪 #14 例外见 R20-F3）

- 真实 `skill/swordmanskill.lst`：**46 → `Swordman/UpperSlash.skl`（어퍼 슬래쉬）**、**8 → `Swordman/TripleSlash.skl`（단공참）**、**5 → `Swordman/HardAttack.skl`（귀참）**、**77 → `Swordman/MoonlightSlash.skl`（달빛베기）** —— 与表名/注释一致；`skill/gunnerskill.lst` 12/14/47 → `Gunner/Gatling/AerialGatling/LiftShot.skl`；`skill/atgunnerskill.lst` 12/14/47 → `ATGunner/Gatling/AerialGatling/LiftShot.skl`（同名女枪技能）。
- 真实 `character/swordman/swordman.chr`（17,539 B）：`[etc motion]` 115 个 `.ani` 名中含 **UpperSlashAfter、TripleSlash1..5、HardAttack、HardAttackChargeAfter、MoonlightSlash1、MoonlightSlash2、MoonlightSlashFull**（全部 10 个 stem 命中）；`[attack motion]` `Attack1`。`gunner.chr`：`[etc motion]` 67 个含 **AerialKnee、SubWeaponFrontRapid1、SubWeaponFrontRapid2**、`[attack motion]` `Attack1`。
- 夹具真实性：`t138` 46 个 `.ani` 夹具中 7 个抽查（upperslashafter 306、tripleslash1 618、hardattack 1788、moonlightslash1 378、aerialknee 490、attack1 260、slashsmall1 111）**与真实 PVF 读出的字节逐字节相等**；`parseBinaryAni` 全部无诊断；时长独立实测与表/测试一致：`upperslashafter` 5 帧 500ms；`tripleslash1..5` 各 580ms；`hardattack` 18 帧 950ms、`hardattackchargeafter` 11 帧 650ms；`moonlightslash1/2/full` 620/620/550ms；`aerialknee` 5 帧 `[250,80,300,70,50]`=750；`attack1` `[100,100,10000]` → 非哨兵 **200ms**（totalMs 10,200，10000 为哨兵）；`subweaponfrontrapid1/2` 400/200；`slashsmall1` `[50,50,100]`=200。
- `.skl [level info]` 真实 `skill/gunner/gatling.skl` / `skill/atgunner/gatling.skl` 行 `23 200 2000 27`（表头 `// 0.공격력 1.뽑는 시간 2.최대 발사 시간 3.공격력(%)`）→ 列 2 = **2000**；引擎读 `lvRow[2]`（0-based）与表 `2:12` `fallbackMs:[400,200]`、`[level info]` 一致。女枪 Gatling 也是 2000。
- `.chr` 名到特效配对（`vaneslash/upper`、`tripleslash/slash1..5`、`hardattack1/2`、`moonlightslash1/2/full`）为命名推断，`certainty:'inferred'` 如实；`hitAni`（`slashsmall1/2/3`、`darkhit1`）为 `common/hiteffect` 候选推断，报告已标 inferred；`T138-HIT-FX` 断言夹具存在 + 可解析。
- **R20-F3**：真实 `character/gunner/atanimation/aerialknee.ani` = **510ms**（`[150,80,80,80,120]`，548 B）vs 男枪 `character/gunner/animation/aerialknee.ani` 750ms（490 B）；女枪 `atgunner.chr` 的 motion 写法是 `ATAnimation/AerialKnee.ani`（→ `atanimation` 目录），`atgunner.chr` 存在。`JOB_CONFIG[5].aniDir='character/gunner/atanimation'`（`pvfCatalog.ts` L646）。`lookupSkillPresentation(5,14)` 返回 `2:14` 条目（`job:2`、`motionAnis:['character/gunner/animation/aerialknee.ani']`、`fallbackMs:[750]`），`skillPresentationDurationMs`（dungeonEngine L2584-2591）按 `pres.motionAnis[seg]` 取男枪动画/回退 → 独立引擎探针（`%TEMP%\t140-fem-bbq-probe.mjs`，真实组件 + 真实 atanimation 夹具）实测 **job 2 #14 `maxHoldMs=750`；job 5 #14 `maxHoldMs=750`**（pMotion 均为 `aerialknee`），而女枪 rig 实际播放（`playerMotionAni` 拼 `layerDir/stem.ani` → `character/gunner/atanimation/aerialknee.ani`）510ms → **多 240ms 空窗**。`#12`/`#47` 女枪一致（400/200、200，且 `#12` 读女枪 `.skl` 列 2 亦 2000）；仅 `#14` 不一致。t138 报告只写「5 回退 2」，未提女枪动画目录/时长差异；t138 引擎 harness（`layerDir: isGunner ? 'character/gunner/animation' : …`）对 job 5 用了男枪路径，测试未覆盖。
- `T138-MOONLIGHT-0x0F`：产品 `parseBinaryAni` 对 moonlightslash1/2/full 解析成功（0x0F 分布 `[0,0,1,1,0]`/`[1,1,0,0,0]`/`[0,1,1,1,1,1,0,0,0]`；t135 Python `ani_parser` 的 0xFFFA 不适用），报告如实。

### 3.2 引擎实现（读码）—— 通过

- `castPlayerSkill` L3113 `pres = lookupSkillPresentation(pctx.selfJob, skillId)`；专属分支 L3773-3813 `if (pres && !isGunner)`：`durationsMs` 按 `res.getCachedAni(pres.motionAnis[i])` 的 `aniActionDurationMs` 取真实时长（缓存缺失回退 `fallbackMs[i]`）、`totalMs` 合计、`pMotion = pres.motions[0]`、`ensurePaperdollMotion`、`warnOnce('t138:skill-hold:*')` 按确定度登记；`activeAction = {kind:'melee', …, baseDamage: Math.round(baseSkillDmg*2.1), overAnis: [], presentation:{motions,durationsMs,segFx,startedSeg:-1,hitAni}}`；`else` 通用分支保持旧行为（`attack2`+`fireexplosion`+`genDur ?? 360`、`Math.round(baseSkillDmg*2.1)`）。**命中/伤害**：两分支共用同一处 `applyHitboxDamage(pctx 矩形, Math.round(baseSkillDmg*2.1), 32, 4.8, 'down', pctx, undefined, pres?.hitAni)`（L3852-3880）→ 未改伤害/判定/冷却（仅新增可选 `hitAni` 末参，默认 undefined 走 t139 默认火花）。`stepPresentationAction` L3903-3925：按 `phaseMs` 对累计段时长切段、`pMotionMs = phaseMs - acc`、段首 `pushPresentationFx`（寿命 `ani.totalMs`，缺缓存段时长，`followPlayer:true`）；`stepActiveSkillAction` L4009-4010 在 melee 分支调用，`if (phaseMs >= maxHoldMs) activeAction = null`。`spawnHitFxAt` L5129-5146（世界坐标，不播音效）。
- 枪手 #12 L3226-3234：`gatlingHoldMs = lvRow[2]` 有效则用、否则 `skillPresentationDurationMs(pres,0) ?? 2000` + warnOnce `t138:skill-hold:12-skl-fallback`；`#14` L3268：`bbqHoldMs = skillPresentationDurationMs(pres,0) ?? 750`；`#47` L3627：`liftingHoldMs = skillPresentationDurationMs(pres,0) ?? 200`；三者原 under/over/子弹特效保留。
- `applySkillShake` L5148-5172：`spec = peekSkillCombatSpec(selfJob, skillId)`；`spec && spec.shakeMs > 0` → `shakeMs=spec.shakeMs`、`shakeAmp = shakeIntensity>0 ? shakeIntensity : fallbackAmp` + warnOnce `t138:shake:<id>:<site>`；否则回退 `fallbackMs/fallbackAmp` + warnOnce `t138:shake-fallback:*`。6 处调用（L4426 #71 480/3.5、L4559 `act.skillId` 460/240、L4652 #45 560/4.5、L4695 #40 260/2.2、L4784 #75 240/2.0、L4900 #71 520/4.2）；旧 `this.shakeMs = 480/560/260/240/520` 硬编码已不存在。**真实 `.skl [shake screen]` 独立读取**：`skill/gunner/laserrifle.skl → 2 500`、`uraniumbomb.skl → 3 300`、`extruder.skl → 5 100`、`steyrheavyrifle.skl` / `stinger.skl` / `laserriflecharge.skl` **无标签**（→ #40/#75/激光蓄电按回退）；技能 ID 映射核对：39→LaserRifle、45→UraniumBomb、40→SteyrHeavyRifle、71→Extruder、75→Stinger、12→Gatling、14→AerialGatling、47→LiftShot、62→SubWeaponStuckDown（潜能爆发）。`sklParser.ts` L167-170 解析 `shake screen` 首值 `shakeIntensity`/次值 `shakeMs` → `pvfCatalog.ts` L3323-3340 读入 `SkillCombatSpec`。→ 数据化真实生效，非全部回退。
- 普攻命中特效：`stepMeleeFrameHitFor` L5295-5302 —— `t138Covered = selfJob===0 && stem ∈ {attack1,attack2,attack3}` → `spawnHitFxAt(NORMAL_ATTACK_HIT_FX[0])`（`slashsmall1`），否则 t139 默认火花；`stepMeleeFrameHit` 命中后只追加特效、不改伤害（L5290-5302 见 §4）。
- 预载：`preloadResultSprites` L1257 `preloadEffectAnis([...GUNNER_COMBAT_ANIS, ...skillPresentationPreloadAnis()])`；`skillPresentationPreloadAnis` 去重覆盖 7 条目的 motions/segmentFx/hitAni + 普攻命中；`pvfCatalog.preloadCombatMotions` L2241 `allStems = rig.job === 0 ? [...stems, ...SWORDMAN_SKILL_MOTIONS] : stems`；`SWORDMAN_SKILL_MOTIONS` = 11 个唯一 stem（1+5+2+3）。`pvfCatalog` L22 导入、L2203-2238 枪手/其它列表未变。
- t66 护栏：`t66-p1-engine.test.ts` L457-467 `T66-B08` 断言 12 个 `t66:skill-hold:` 键、旧键 `skill#62`/`generic-class-skill` 保留、3 个 `t138:skill-hold:{12,14,47}-datadriven` 存在；`T66-B07` 仍 15 处（实测 t66 9/9 通过）。

---

## 4. t139（打击感第一批）复核

- **CF-27 命中火花补漏**（读码 + 实测）：`T139_DEFAULT_HIT_FX_ANI = 'character/gunner/effect/animation/hiteffect/updefault.ani'`（L1000；真实 PVF 149 B、可解析、`GUNNER_COMBAT_ANIS` L161 已含 → 预载）；`hitFxTickMobs` L1147、`spawnDefaultHitFx` L1158-1161（每怪每 tick 1 个，`spawnHitFxAt` 复用不播音效）；`stepDungeon` 开头 L2081 `clear()`；`applyHitboxDamage(..., hitAni?: string | null)` L5093：`if (hitAni) spawnHitFxAt(hitAni)` / `else if (hitAni !== null) spawnDefaultHitFx(mob)`；`stepMeleeFrameHitFor` L5295-5302 `t138Covered → slashsmall1（不叠 updefault）else spawnDefaultHitFx`。真 `T139-HITSPARK-OTHER-JOB`（job4）/`SWORD-NODUP`（job0 仅 slashsmall1）/`RECT`（默认火花、同 tick 去重、下一 tick 可再推、显式 hitAni 用该特效不叠默认、null 不追加）全部通过（11/11）。
- **CF-07 受击闪白**：纯函数 `monsterHitFlashAlpha` L991-998 —— 仅 `state==='hit'`、`flashMs<=0/非命中/stateMs>=flashMs → 0`、`max(0, 1-stateMs/flashMs)*0.6`（200ms、峰值 0.6）；`MONSTER_HIT_FLASH_MS_DEFAULT` L989；`monsterHitFlashMs()` L1153-1156 读 `versionProfile.combat.monsterHitFlashMs`（缺省 200，数值有效才用；`types.ts` 未加字段，属 `as unknown as` 可选覆盖，报告已列为遗留）；`renderMonster` L6818 `flashA = monsterHitFlashAlpha(m.state, m.stateMs, this.monsterHitFlashMs())`，`flashA>0` 时用 `this.res`（生产为 ResourceManager，有 `getCachedAni`/`ensureImg` L258/L267）取同帧 sprite，`drawSpriteRotated`（旋转/缩放帧，传 `f.flipH, f.flipV, 1,1,1,fa, BlendMode.Additive`）或 `drawSprite(..., effFlipX, 1,1,1, fa, BlendMode.Additive)`（非旋转帧），无 sprite 时 L6858 矩形 additive 回退；位于冻结蓝 L6865/眩晕星 L6868/感电条 L6870 之前、不替换。**R20-F4**：L6851 的 `drawSprite` 未传第 16 参 `flipY`（默认 false），本体 `drawAniAt`（`pvfCatalog.ts` L2291）传 `f.flipV`；旋转分支无此问题。t138 夹具 278 帧 flipV 均 0（独立统计），全库未统计；≤low 级。
- 测试 `T139-HITFLASH-RENDER` 用 `res={}`（无 `getCachedAni`）走矩形回退，断言 alpha 0.6/半衰/200ms 归 0/非 hit 态 0/冻结蓝保留；**未覆盖生产 sprite additive 分支**（t88 harness 同因）——如实记录（观察，非缺陷；实现已读码核对）。
- **CF-24/25 连击 HUD**：`comboHudText(n)` L920-923 → `${n} Hit Combo!`（HUD L7070 `drawText(comboHudText(this.comboCount), 630, 304, …)`）；`COMBO_KILL_RATE_SAMPLES=[{0,0},{3,100}]` L934-937；`resolveComboKillRatePct` L939-951 —— 样本命中 `pc-sample`（clamp），否则 `0` 击→0，旧公式 `bonusTechHits*100/totalHitsDealt`，clamp 0..100（去 99 截断）；`resolveLiveRankIdx` L955-984 —— `totalHitsDealt===0 && killCount===0` → F(8) `pc-sample`；`rate.source==='pc-sample' && comboCount===3 && pct>=100` → SSS(0) `pc-sample`；其它旧评分式（`kill*360+maxCombo*165+pct*36-hitTaken*110`，阈值 6200/4600/3400/2400/1600/1000/550/220）`legacy-fallback`；`getTechHitRatePct` L2032-2038、`getLiveRankIdx` L2041-2060（legacy-fallback 且 pct>0 时 warnOnce `t139:combo-killrate-fallback`）。3 击后（4 击）回退旧式可能掉档、通用公式未证实——报告 §5 已如实列为遗留。HUD 显示条件沿用 `comboCount>=2`（旧行为，未改；PC 实测 3 击，1 击是否显示未知，观察）。
- **CF-20/21 伤害数字**：L5430 `text: crit ? \`暴击 ${dmg}\` : String(dmg)`（crit/样式不变）；`FloatingDmgText.isHurt?` L872；`floatingDmgStyle` L891 `if (dt.isHurt) return {size:13, r:1.0, g:0.25, b:0.22}`（在 switch 之前）；玩家受击 L5717 `text:\`-${rawMobDmg}\`, crit:false, isHurt:true, lifeMs:780`（文本/来源/时长不变）；渲染 L6703-6712 `floatingDmgStyle(dt)` 直接传整个 dt → isHurt 生效于真实渲染；`FloatingDmgKind` 类型字符串未改，t121 断言通过。
- **CF-17 震屏**：t139 未改；`applySkillShake` L5148 与 6 处调用保留（t138 实现，见 §3.2）。
- **顿帧仍 0**：`physicsProfile.ts` L486-489 `hitstop.ticks = numOr(...,0)`；`T139-COMBO-ENGINE` 断言 `DEFAULT_PHYSICS_PROFILE.lineA.hitstop.ticks === 0` 通过；未新增命中震屏/残影/Exp 浮字/CF-19（报告如实列第二批）。

---

## 5. 测试真实性（新增/修改）

- **t137Audio.test.ts 7/7**（独立运行）：`T137-PARSE-SUBSET`、`T137-WEIGHTED`（rng 边界、嵌套 ≤8、非 RANDOM 原样）、`T137-BGM-PICK`、`T137-REAL-AUDIO`（`skip: !hasRealAudio`，真实 file 存在 → 实跑断言 1,298/3,239/64/130/571/171/7,014 与玩家表标签存在；**因只校验已列标签而没发现 TF_JUMP 缺失**）、`T137-PLAYER-TAGS`（含 L215 `job 6 jump === ''` 错误固化）、`T137-MOB-SOUNDS`（真实 foreman 夹具）、`T137-SOURCE`。数据断言与真实 audioxml 一致（除 R20-F2）。
- **t137AudioEvents.test.ts 12/12**：真实 `PvfDungeonEngine` harness（res stub `getCachedAni`/`resolveAudioTagVariant` 用真实 subset xml；`audio` stub 记录 `playSfxTag`/`playBgmTag` 调用）+ `GameAudio`（FakeCtx/FakeGain/FakeSource、fake res）；覆盖 appear/hitWav+mob damage/mob die/player jump/player swing（含 PR 连段）/monster attack sound/player hurt（怪物 `.atk hitWav` + R_SM_DMG）/帧 sound（同帧多 tick 只一次、换帧再播）/RANDOM-CACHE（seq [0,0.5] → 两次不同变体，`loaded` 断言不含组名，同变体缓存命中不重载）/UNLOCK-RETRY（删全局 AudioContext → 不抛、enabled=false、failures=1、下次 FakeCtx 成功）/SETENABLED（关→enabled false、开→true）/INFLIGHT-KIND（同标签 BGM/SFX 并发 → requested.length=2）。非自证循环。
- **t138SkillPresentation.test.ts 7/7**：真实 `.ani` 夹具 → 产品 `parseBinaryAni` + `aniActionDurationMs` 逐段等于表 `fallbackMs`（500；580×5；950+650；620/620/550；400/200；750；200）；剑士特效真实时长（350×…/550×2/400×2+350）；0x0F 分布；表效/预载去重；`SWORDMAN_SKILL_MOTIONS` 11。`T138-MOONLIGHT-0x0F` 的「无 0x0F 框」断言写成 `assert.deepEqual(boxes(p), boxes(p).map(()=>0))`（等价 every 0，写法同义反复，可读性差）。
- **t138SkillPresentationEngine.test.ts 6/6**：真实 PvfDungeonEngine harness（真实 `.ani` 夹具、`res.readAnis` 走夹具 map、`castByZ` 用 `stepDungeon(DT, snap(['KeyZ']), pctx)` 真实按键路径施放）：剑士 4 技能 `pMotion=pres.motions[0]`、`maxHoldMs=fallbackMs 和`、`presentation`、`overAnis=[]`、`aniVfxs` 含段首与命中特效、无 fireexplosion、mob hp 下降；多段切换（`stepDungeon` 更新、`while activeAction` 记录段序 == `pres.motions`、段特效出现、tick 墙钟 ≈ 总时长 ±3 tick）；普攻命中当 tick `slashsmall1`；枪手 #12 2000 与 1234 跟随 `lvRow[2]`、#14 750、#47 200 且原特效保持；`applySkillShake` 直接调用 71/39/45 用数据、40/75 回退，并真实 #39 施放路径观测 `shakeAmp=2`、`shakeMs≈500`；预载 `preloadResultSprites` 触发合并清单 + 源锚点。**job 5 的 `layerDir`/`motionAnis` 走男枪路径** → 掩盖 R20-F3。
- **t139ImpactBatch1.test.ts 11/11**：纯函数断言（文案/样本/上限/闪白 alpha/红字样式/旧样式不变）+ 真实引擎 harness（job4 普攻→updefault；job0 普攻只 slashsmall1；`applyHitboxDamage` 默认/显式/null/同 tick 去重；`renderMonster` 闪白矩形回退 + 冻结蓝共存；暴击文本 `/^暴击 \d+$/` 与普通纯数字；玩家受击 isHurt、文本 `-N`；3 次真实 `damageSingleMonster` → comboCount=3/100%/SSS、初始 0%/F、hitstop 0；t138 震屏/普攻锚点）。`T139-COMBO-ENGINE` 直接调私有 `damageSingleMonster` 3 次（真实引擎实例，非攻击流程），可接受。
- **t66-p1-engine 9/9**（16 行报告称「21/21 + 12/12」实为 t66 9 + t137AudioEvents 12 = 21 合计，非 t66 单独 21；表述易误读）。
- **无自证循环**：新增测试均驱动真实模块/引擎或用真实 PVF 夹具断言。

---

## 6. 独立构建 / 回归 / 门禁 / artifacts

### 6.1 独立临时构建（不覆盖 tracked dist）

`npx vite build --outDir %TEMP%\t140-build-<id> --emptyOutDir` → exit 0（1.29s）。产物：`assets/index-DwBK-UXu.js` **798,900 B** `283d0e2d18701b78`、`assets/pvfWorker-CjVZ-gCL.js` **91,642 B** `6b9ff61f8a85badd`、`assets/index-CoKsg9pB.css` 5,040 B `22f00de222a73bdf`、`index.html` 5,057 B `b80ce62024c6b1b6`（临时；tracked `0f57a2cf…`）、`wasm/core.wasm` 5,133,579 B `59b75e7271e1ef37`、`wasm/wasm_exec.js` 17,567 B `4703f2fbe910e05f`。**与 tracked dist 不同**（tracked 仍 `index-B5s1MVga.js` 783,105 B / `pvfWorker-198r-1f8.js` 88,440 B / `index.html` `0f57a2cf`，10:48:48）——三批修复未进 tracked dist，`baseline` 的 `dist 与当前 src 重建产物等价` 失败属**预期**。临时产物名/大小与 t139 报告（`index-DwBK-UXu.js` 798,900 B / `pvfWorker-CjVZ-gCL.js` 91,642 B）一致。

### 6.2 独立复跑

| 项 | 结果 |
|---|---|
| `npx tsc --noEmit` | exit 0 |
| `t137Audio` / `t137AudioEvents` | 7/7、12/12 |
| `t138SkillPresentation` / `t138SkillPresentationEngine` | 7/7、6/6 |
| `t139ImpactBatch1` | 11/11 |
| `t66-p1-engine` | 9/9 |
| `tests/battle/*.ts` | **225/225**（196→208(t137 +12)→214(t138 +6)→225(t139 +11)） |
| `tests/data-pvf/*.ts` | **197/197**（183→190(+7)→197(+7)） |
| `tests/physics` | 52/52 |
| `tests/acceptance` | 41/41 |
| `tests-integration` | 11/11 |
| `tests-protocol` | 72/72 |
| `tests-protocol-ui` | 32/32 |
| `wasm`（`npm run test:wasm`） | 5 files / 1,140 frames / 100% bit-exact |
| `tests/baseline/*.mjs` | **13/14**（唯一失败 = `dist 与当前 src 重建产物等价`，预期） |

### 6.3 门禁（cwd=`web-client/`，输出在 `%TEMP%\t140-*`）

- `scan-unverified-semantics` default：exit 0；summary `{blockers:0,warnings:0,infos:50,consumedSemantics:108,fallbacks:132,fallbackConsumed:40,codeMagic:929,commentMagic:477,ignoredHits:483}`；coverage `discovered=78 scanned=14 missing=64`（missing 含 `audioXml.ts`、`playerAudioTags.ts`、`skillPresentation.ts` 等，未改 audit 扫描清单 → 如实记录、非阻断）。`--strict` exit 0。与 t139 报告一致（t137/t138 报告的 922/450/479、922/462 是各自时点）。
- `scan-behavior-drift` default：exit 0；summary `{blockers:0,warnings:0,infos:0,models:4}`；`monster.moveSpeed 1052/0`、`attackSpeed 1052/0`、`hitReaction 2537/0`、`hitstun 292/0`，ratioRange 1..1。`--strict` exit 0。`--demo t48`：exit 2（1 blocker，预期示例退出码）。`scan-unverified-semantics.test.mjs` **21/21**。
- **artifacts（未刷新，重要）**：`scripts/acceptance/artifacts/acceptance-report.json` 11:55:54、`f6e3b7872faa6567`、25,393 B、17/17、**405/405**、fail 0；`behavior-drift-gate-status.json` 11:55:52 `25ad8f0b…` 15,567 B；`unverified-semantics-gate-status.json` 11:55:12 `e93c2beb…` 3,236 B。**均早于三批改动（13:03–15:07）**，不含 t137/t138/t139 新测试（405 = 原 196+183+…；新应为 battle 225 / data-pvf 197，总测试数按实际预计约 436–448）。本轮未把 405 当作含新测试的证据，已独立复跑。

---

## 7. Findings（结构化，回填时同列）

### R20-F1（medium）—— RANDOM 自引用组解析偏斜（99.6%:0.4%）
- 位置：`web-client/src/data-pvf/audioXml.ts` `randomItemsOf` L243-251 / `resolveAudioTagVariant` L284-299（另 `audioTagKind` L302-311 对同名 RANDOM/EFFECT 优先 random）。真实数据 `game-files/ch12/audio.xml` L11391（EFFECT `DREAMMAN_DMG_01`）、L11392（EFFECT 02）、L11518-11520（RANDOM `DREAMMAN_DMG_01` 成员 01 50 / 02 50）。
- 问题：成员 TAG 与所在组同名（`DREAMMAN_DMG_01`）时，`resolveAudioTagVariant` 把它当 RANDOM 再展开；rng 选回自身再掷，直至 8 层上限才返回当前串。4,000 次独立抽样 `{DREAMMAN_DMG_02:3985, DREAMMAN_DMG_01:15}`（≈99.6% 02），与成员表 50/50（同名 EFFECT `sounds\mon\actx_1\dreamman_dmg_01.wav`/`dreamman_dmg_02.wav`）不符。全库唯一自引用组，被真实 `monster/act8/chiefmong/chiefmong.mob` 的 `damageSound` 引用。t137 报告 §1/§6 只写「1 处引用自身、非真嵌套」，未给后果/影响；测试未覆盖。
- 修法：`resolveAudioTagVariant` 展开成员时，若成员 TAG 命中 `tags.effects`/`tags.music`（同名具体标签）则视作终态直接返回，不再递归（等价：`randomItemsOf` 命中时若 `tags.effects[key] || tags.music[key]` 且其为成员同名，则停止）；或解析时对自引用成员做同名 EFFECT 替换。补测试：真实 `DREAMMAN_DMG_01` 多次抽样约为 50/50（或至少两个变体都可达）、`chiefmong.mob` `damageSound` 解析为两 wav 之一、不会返回组名自身。

### R20-F2（medium）—— job 6（暗夜使者）缺 `TF_JUMP`，与真实 audio.xml 矛盾（报告/注释/测试固化错误）
- 位置：`web-client/src/data-pvf/playerAudioTags.ts` L16 注释、L47 `6: { damage: 'R_TF_DMG', die: 'TF_DIE' }`；`web-client/tests/data-pvf/t137Audio.test.ts` L208、L215；报告 `docs/verify/t137-audio-batch1.md` L65、L145。真实：`game-files/ch12/audio.xml` L1547 `<EFFECT ID="TF_JUMP" FILE="sounds\char\thief\tf_jump.wav"/>`。
- 问题：`TF_JUMP` 明确存在且属 thief 目录（job 6）；任务书与报告「job6 无 TF_JUMP（audio.xml 实测缺失）」是事实错误 → 暗夜使者（job 6）起跳仍无声（`pickPlayerAudioTag(6,'jump')===''`），与用户「音效没有」的反馈残留一致；`t137Audio.test.ts` L215 把错误固化，测试无法发现。另 job 6 攻击标签真实存在 `R_TF_ATK12`（L1591，RANDOM）与 `TF_ATK12_01/02`、`TF_ATK3`、`TF_ATK4`（L1506-1509，`sounds\char\thief\`），报告只写「无 R_XX_ATK」不全面（语义未确认可不接，但应如实记录存在）。
- 修法：`6: { damage:'R_TF_DMG', die:'TF_DIE', jump:'TF_JUMP' }`；更新 L16 注释、t137 报告 §2 表/§6#7、`t137Audio.test.ts` L208/L215 断言为 `'TF_JUMP'`；`T137-REAL-AUDIO` 的 missing 校验自动覆盖；对 `R_TF_ATK12`/`TF_ATK3/4` 在报告记为「存在的候选、语义未确认，不猜」或经 PC 实证后接。

### R20-F3（medium）—— 女枪（job 5）BBQ #14 时长用男枪 750ms，真实女枪动画 510ms
- 位置：`web-client/src/data-pvf/skillPresentation.ts` L137-147（`'2:14'` `motionAnis:['character/gunner/animation/aerialknee.ani']`、`fallbackMs:[750]`）、L163-168（job 5 回退 2）；`web-client/src/dungeonEngine.ts` L2584-2591 `skillPresentationDurationMs`（按 `pres.motionAnis[seg]` 取 `.ani`/回退）、L3268 `bbqHoldMs`；`web-client/src/pvfCatalog.ts` L646 `JOB_CONFIG[5].aniDir='character/gunner/atanimation'`。
- 问题：真实女枪 `character/gunner/atanimation/aerialknee.ani` 510ms（`[150,80,80,80,120]`、548 B）vs 男枪 `character/gunner/animation/aerialknee.ani` 750ms（490 B）；女枪 `atgunner.chr` 的 `[etc motion]` 写 `ATAnimation/AerialKnee.ani`。真实引擎独立探针：job 2 与 job 5 的 #14 `maxHoldMs` 均 **750**；女枪 rig 实际播放 `atanimation/aerialknee.ani`（510ms）→ 动作结束后多 240ms 空窗（`pMotion` 保持 `aerialknee`）。`#12`/`#47` 女枪时长一致（400/200、200；#12 读女枪 `.skl` 列 2 亦 2000）→ 仅 `#14` 受影响。t138 报告未提该差异；`t138SkillPresentationEngine.test.ts` harness 对 job 5 `layerDir` 用男枪路径，未覆盖。
- 修法：`lookupSkillPresentation` 对 job 5 不能直接返回男枪条目（至少 `motionAnis`/`fallbackMs` 需按 job 5 的 `aniDir` 生成：`character/gunner/atanimation/<stem>.ani`，`#14`=510）；或在表内加 `'5:14'` 条目（`motionAnis:['character/gunner/atanimation/aerialknee.ani']`、`fallbackMs:[510]`），`skillPresentationDurationMs` 按 `pctx.selfRig` 的 body `layerDir` 取动画；`skillPresentationPreloadAnis` 亦需为女枪预载 `atanimation` 动作（现只含男枪路径）。补测试：真实 `atanimation/aerialknee.ani` 510ms → job 5 #14 `maxHoldMs=510`；job 2 仍 750。

### R20-F4（low）—— 受击闪白 sprite 叠加漏传 `f.flipV`
- 位置：`web-client/src/dungeonEngine.ts` L6851 `r.drawSprite(spr.gpu, spr.sx, spr.sy, spr.w, spr.h, dx, dy, spr.w, spr.h, effFlipX, 1, 1, 1, fa, BlendMode.Additive)`；对照本体 `pvfCatalog.ts` L2291 传 `f.flipV`（第 16 参 `flipY`），旋转分支 L6842-6848 传了 `f.flipH, f.flipV`。
- 问题：命中帧 `f.flipV=true` 时，闪白叠加层与本体上下翻转不一致（错位/镜像）。t138 夹具 46 文件 278 帧 flipV 全 0，暂不显；全库 `.ani` 未统计。
- 修法：L6851 末尾补 `, f.flipV`（`drawSprite(..., 1, 1, 1, fa, BlendMode.Additive, f.flipV)`）；可加一条 flipV 帧的 render 测试。

---

## 8. 遗留 / 观察（如实）

① foreman 夹具：4,484 B vs 真实 PVF 文本 4,361 B，差异为每行多一个 `\r`（夹具 `\r\r\n`，真实 `\r\n`）；`parseMobScript` 结果相同（damage/die 解析、注释 3 键不解析）。建议统一行尾。② 全库 1,369 个 `.mob` 五类音效标签中 **61 个（4.5%）在 audio.xml 不存在**（如 `R_GOBLIN_DIE_01`（audio.xml 有 `GOBLIN_DIE_01`）、`R_FRENKENJACO_DMG`、`FRENKENJACO_DIE`、`R_SCAVENGER_DI`、`R_RESERCHER_MEET` 等）→ 这些怪的音效静默，走 `decodeFailures` 计数+每标签一次 warn（`AUD-BASE-05`）；属数据缺失/拼写，不猜；t137 报告只提「5 个帧标签」缺失，未登记此面。③ 报告行号是各自时点（t137 时点 L4999/L5062 等当前为 L5344/L5416 等，t138/t139 增加代码后右移）；以当前源码为准。④ `hitWav` 命中多目标时按每个被命中怪各播一次（`damageSingleMonster` 内），t137 报告写「命中成功一次」；多段/多目标未节流。⑤ `T138-MOONLIGHT-0x0F` 的 `boxes(p)==boxes(p).map(()=>0)` 同义反复写法。⑥ `T139-HITFLASH-RENDER` 仅覆盖矩形回退，未覆盖生产 sprite additive（已读码核对，生产 `this.res` 为 ResourceManager 具备 `getCachedAni`/`ensureImg`）。⑦ 连击公式只 PC 实测 0/3 两档，4 击可能掉档（报告 §5 已列）；击杀率/评分其它档位旧 web 自造；HUD 显示门槛 `comboCount>=2` 未改（1 击未知）。⑧ 受击闪白 200ms/0.6、`monsterHitFlashMs` 未进 `types.ts`、命中火花 `updefault.ani` 为中性默认、红字 RGB/13px、暴击字号颜色——均 provisional/待证（报告已列）；`[shake screen]` 强度直接作像素幅度、无标签回退原硬编码已实测（真实 `.skl` 有标签 #39/#45/#71，无标签 #40/#75/#41）。⑨ 未浏览器实听/实看/抓帧：RANDOM 变体分布、PCM/SFX 均未在真实浏览器验证；`/webplay/` 当前仍旧 dist。⑩ 未做项：GROUP 仅解析不播、`.act [SOUND]`、AMBIENT 循环/混音属性、拾取 `ITEM_PICK`/UI `CLICK_BUTTON1`、纸娃娃动作帧 sound、NPC `farewellWav`、技能 `.skl`/技能 `melee` 的 hitWav、其余职业/技能（非剑士 4 + 枪手 3）、多段伤害/帧判定、`.atk [hit info]`、passiveobject、`[skill preloading image]`/冷却效果、BBQ draw/loop 未数据化、顿帧/命中震屏/残影/CF-19/Exp 浮字（报告 §遗留均已列，如实）。⑪ job 2/5/6/7 无 `R_XX_ATK`（除 `R_TF_ATK12`），挥砍静默；job 6 跳跃 `TF_JUMP` 明明存在（R20-F2）。⑫ 门禁 coverage 缺 `audioXml.ts`/`playerAudioTags.ts`/`skillPresentation.ts`（未改 audit 扫描清单，missing 非 blocker）。

---

## 9. 复现命令（本轮关键）

```powershell
# cwd: F:\Project\IdeaProject\dnf-60-server\web-client
npx tsc --noEmit
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t137AudioEvents.test.ts tests/battle/t138SkillPresentationEngine.test.ts tests/battle/t139ImpactBatch1.test.ts tests/battle/t66-p1-engine.test.ts
node --experimental-transform-types --test tests/data-pvf/t137Audio.test.ts tests/data-pvf/t138SkillPresentation.test.ts
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts
node --experimental-transform-types --test tests/data-pvf/*.test.ts
node --test tests/baseline/*.test.mjs
node scripts/audit/scan-unverified-semantics.mjs --out "$env:TEMP\t140-gate.json" --quiet   # + --strict
node scripts/audit/scan-behavior-drift.mjs --out "$env:TEMP\t140-behavior.json" --quiet   # + --strict / --demo t48
node --test scripts/audit/scan-unverified-semantics.test.mjs
npx vite build --outDir "$env:TEMP\t140-build-<id>" --emptyOutDir
# 探针（%TEMP%）：t140-audioxml-probe.mjs / t140-mobstat-probe*.mjs / t140-random-dist.mjs / t140-selfref.mjs / t140-fem-bbq-probe.mjs / t140-fem-ani.mjs / t140-flipv.mjs
```
真实 PVF 只读来源：`game-files/ch12/Script.pvf`（cp949；`web-client/tools/pvf_reader.py`）、`game-files/ch12/audio.xml`（763,079 B）、round-18 导出 `%TEMP%\t127-mobs.json`（1,135 `.mob`）/`t127-action-ai.json`（470 Action.ai）。

---

## 10. 结论与建议

- 三批修复**主体达标**：真实 audio.xml 解析/加权/缓存/解锁/RANDOM 变体，剑士 4 技能与枪手 3 技能表现/时长/震屏数据化，命中火花/闪白/连击/暴击/红字/顿帧 0——均经独立读码、真实 PVF 复算与测试复跑确认（tsc 0、battle 225/225、data-pvf 197/197…、两道门禁 default/strict exit 0、自检 21/21、独立构建 exit 0）。
- 但 **R20-F1/F2/F3 是真实数据核对后的偏差**（F1 自引用 RANDOM 分布 ≈99.6% 偏向 02；F2 `TF_JUMP` 存在却被称「缺失」致暗夜使者跳跃无声且测试固化；F3 女枪 BBQ #14 `maxHoldMs` 用男枪 750ms 而女枪真实动画 510ms），F4 为闪白叠加漏 `flipV`——需修复后再复审。
- **必须注意**：tracked dist 未重建 + acceptance artifacts 未刷新；在这些动作完成前用户 `/webplay/` 看不到本轮任何修复。建议顺序：web-engineer-1/2 修 R20-F1..F4（含测试/报告口径更正）→ captain 重建 dist（临时构建参考 `index-DwBK-UXu.js` 798,900 B / `pvfWorker-CjVZ-gCL.js` 91,642 B）→ 重跑 `run-acceptance` 并刷新 `acceptance-report.json`（预计 battle 225、总测试按实际）→ reviewer 复审。
