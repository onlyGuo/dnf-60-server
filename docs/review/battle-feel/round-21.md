# 战斗体验复审 · 第 21 轮（t142 音效修复 R20-F1/F2 / t143 技能表现修复 R20-F3/F4 聚焦复核；tracked dist 仍未重建；最终源码 `dungeonEngine.ts` `336b107b` 344,382 B 15:41:42）

- 审查者：`reviewer`；任务 `t144`（attempt `5c8d7e0a-fb41-4790-b2de-0e5d50fd79e0`，Kind=work，需回填 verdict）；时间 2027-01-02 15:50–16:05（Asia/Shanghai）；工作区 `F:\Project\IdeaProject\dnf-60-server`。
- 被审：`t142`（web-engineer-2，attempt `5e31a4b6-1ec1-4ba2-92a9-562bd736a20d`，R20-F1/F2）、`t143`（web-engineer-1，attempt `b9115274-afb6-4fb4-88fd-18682a48c2ba`，R20-F3/F4）。
- 依据：上一轮 `docs/review/battle-feel/round-20.md`（verdict=needs_revision；R20-F1/F2 medium、R20-F3 medium、R20-F4 low）；修复报告 `docs/verify/t142-r20-audio-fix.md`（`d2c41d86427303ed…`，14,196 B，15:49:58）、`docs/verify/t143-r20-skill-fix.md`（`75c32df3394cb595…`，17,743 B，15:48:06）；已更正报告 `docs/verify/t137-audio-batch1.md`（`8c4096a740bac1b2…`，21,202 B，15:48:54）、`docs/verify/t138-skill-batch1.md`（`60dfb3bf331e0f2d…`，25,181 B，15:46:07）；`docs/review/battle-feel/round-20.md`（`db5af882…`）。
- 写范围：**只写本文件** + `%TEMP%` 探针/临时构建（`t144-*`、复用 `t140-*`）。未改产品/测试/audit/其它文档；未重建/覆盖 tracked dist。
- **不采信自述**：以下为本轮读码、真实 PVF/audio.xml 独立复算（`%TEMP%\t144-f1f2-probe.mjs`、`t144-chiefmong-map.mjs`、`t144-preload-probe.mjs`、`t144-moon-fem-probe.mjs`，以及重跑 `t140-fem-bbq-probe.mjs`）、独立测试与门禁复跑、独立临时构建的结果。
- 运行环境：Node v24.14.0，PowerShell，cwd=`web-client/`（另注明者除外）。

---

## 0. 结论

**verdict = `pass`。** round-20 的 4 条 findings 全部经独立复核关闭，无新阻断；t142/t143 改动均属其声明范围，未越界。

| id | 级别 | 关闭证据（独立复核摘要） | 状态 |
|---|---|---|---|
| **R20-F1** | medium | `DREAMMAN_DMG_01` 真实 audio.xml 4000 次抽样 **{01:2037, 02:1963}**（≈50.9/49.1，旧 3985/15）；固定 rng 0/0.49999→01、0.5/0.99999→02；`R_SM_ATK` 6000 次三档 1992/1951/2057；真嵌套仍展开、纯循环 8 层终止；chiefmong 真实夹具 7,052 B 与 PVF 文本 normEqual，`damageSound=DREAMMAN_DMG_01` → rng 0→`sounds/mon/actx_1/dreamman_dmg_01.wav`、0.9→`…_02.wav`，400 次两变体{wav 01:207, 02:193}；t137 报告已更正 | **已关闭** |
| **R20-F2** | medium | `playerAudioTags.ts` L56-57 `6: { damage:'R_TF_DMG', die:'TF_DIE', jump:'TF_JUMP' }`；真实 `audio.xml` L1547 `TF_JUMP → sounds/char/thief/tf_jump.wav`；全表 **30 项 missing=[]**（random 17 + effect 13）；t137 测试 L219 断言 `'TF_JUMP'`、L221 attack `''`；t137 报告/测试无残留错误断言；攻击候选 R_TF_ATK12/TF_ATK3/4 等记录为语义未确认不接；job2/5/7 复核结论成立 | **已关闭** |
| **R20-F3** | medium | `lookupSkillPresentation(5,14)` → `5:14`（`character/gunner/atanimation/aerialknee.ani`、`fallbackMs:[510]`、`certainty data`）；`(2,14)` → `2:14`（男枪 `animation/aerialknee.ani` 750）；**独立真实引擎探针 job 2 #14 `maxHoldMs=750`、job 5 #14 `maxHoldMs=510`**（pMotion 均 `aerialknee`）；预载 32 项含 `character/gunner/atanimation/aerialknee.ani`；女枪夹具 fem0..fem4 与真实 PVF 逐字节相等、无诊断；引擎 harness 按职业真实 layerDir；t138 报告已更正 | **已关闭** |
| **R20-F4** | low | `dungeonEngine.ts` L6853 `drawSprite(..., 1,1,1, fa, BlendMode.Additive, f.flipV)` 末参即第 16 形参 `flipY`（`glRenderer.ts` L257 签名核对）；新增 `T139-HITFLASH-SPRITE-FLIPV` 走生产 sprite 路径断言 `sprites.length=1`、`a[14]=1`(Additive)、`a[15]===flipV` 两向；t138 `T138-MOONLIGHT-0x0F` 改有实义断言 | **已关闭** |

**回归/门禁全过**：tsc exit 0；t137Audio **10/10**、t137AudioEvents 12/12、t138 data 7/7、t138 engine 6/6、t139 12/12、t66 9/9；battle **226/226**、data-pvf **200/200**、physics 52/52、acceptance 41/41、integration 11/11、protocol 72/72、protocol-ui 32/32、wasm 5 files/1140 frames/100% bit-exact；baseline 13/14（仅 dist 一致性失败，预期）；主门禁 default/strict exit 0（`{0,0,50,108,132,40,929,478,483}`、coverage 78/14/64）；行为门禁 default/strict exit 0（`{0,0,0,models:4}`）；demo t48 exit 2；自检 21/21。独立临时构建 exit 0（`index-8pATNjAV.js` 799,347 B / `pvfWorker-BZWuN4Ks.js` 91,768 B）。

**重要提醒（不影响 verdict，但影响用户可见性）**：**tracked dist 仍未重建**（`dist/assets/index-B5s1MVga.js` 783,105 B `9decf87341292848` 10:48:48，全部 mtime 未变）；**acceptance artifacts 仍是 11:55:54 的 405/405**（`f6e3b787…`），早于三批修复（13:03–15:07）与 t142/t143（15:40–15:50），不含新增测试。用户经 `/webplay/` 打开的仍是 10:48 旧产物——**四批修复在 captain 重建 dist 之前对用户不生效**。建议下一步：captain 重建 dist → 重跑 `run-acceptance` 刷新 artifacts（预计 battle 226、data-pvf 200、总测试数按实际）→ browser-qa 实听/实看。

---

## 1. 字节与范围（认领后冻结，与 captain 15:51 快照一致）

### 1.1 t142/t143 改动文件

| 文件 | 字节 | 时间 | sha256 前 16 | 归属 |
|---|---:|---|---|---|
| `web-client/src/data-pvf/audioXml.ts` | 14,187 | 15:42:30 | `2991094c6a76c5f8` | t142（原 `bbbfef99` 12,917 B） |
| `web-client/src/data-pvf/playerAudioTags.ts` | 4,864 | 15:42:39 | `700e6777b4b27835` | t142（原 `970a8573` 3,660 B） |
| `web-client/src/pvfWorker.ts` | 45,797 | 15:43:06 | `1c57c1ddbbc487c8` | t142（原 `af42a817` 45,309 B） |
| `web-client/src/data-pvf/skillPresentation.ts` | 11,901 | 15:41:12 | `279d9121dc393f3a` | t143（原 `2c45694c` 10,808 B） |
| `web-client/src/dungeonEngine.ts` | 344,382 | 15:41:42 | `336b107b7f2aa178` | t143（原 `b063c5a8` 344,119 B；仅 L6851-6853） |
| `web-client/tests/data-pvf/t137Audio.test.ts` | 27,471 | 15:46:16 | `0f8c0b61d6c3b2e2` | t142（7→10 项） |
| `web-client/tests/battle/t137AudioEvents.test.ts` | 18,009 | 15:44:07 | `96e1106151f09c24` | t142（12 项；job6 jump） |
| `web-client/tests/data-pvf/t138SkillPresentation.test.ts` | 15,085 | 15:42:48 | `8f6ec827041b8a87` | t143 |
| `web-client/tests/battle/t138SkillPresentationEngine.test.ts` | 26,114 | 15:43:20 | `2af9b3591c6a1818` | t143 |
| `web-client/tests/battle/t139ImpactBatch1.test.ts` | 28,322 | 15:44:24 | `a22f5c61c13f5385` | t143（11→12） |
| `web-client/tests/data-pvf/fixtures/t142/chiefmong.mob.txt`（新） | 7,052 | 15:40:42 | — | t142（真实文本，与 PVF normEqual） |
| `web-client/tests/data-pvf/fixtures/t138/fem0..fem4.bin`（新 5 个） | 548/354/165/262/406 | 15:40:20 | — | t143（真实 atanimation 字节，逐字节相等） |
| `…/fixtures/t138/t143-fem-manifest.json`、`README.md` | 524 / 2,663 | 15:41:50 / 15:44:56 | — | t143 |
| `docs/verify/t142-r20-audio-fix.md`、`t143-r20-skill-fix.md`（新） | 14,196 / 17,743 | 15:49:58 / 15:48:06 | `d2c41d86…` / `75c32df3…` | — |
| `docs/verify/t137-audio-batch1.md` / `t138-skill-batch1.md`（更正） | 21,202 / 25,181 | 15:48:54 / 15:46:07 | `8c4096a7…` / `60dfb3bf…` | t142 / t143 |
| `docs/verify/t142-gate.json`、`t142-behavior-drift.json` | 705,720 / 3,181,876 | 15:47:59 / 15:48:18 | — | t142 门禁证据 |

### 1.2 未变 / 范围

- 未变：`src/audio.ts` `d107d791` 7,635 B 13:28:11；`src/main.ts` `c2b5ee83` 281,581 B 13:08:26；`src/pvfCatalog.ts` `8a1a0a92` 138,785 B 14:25:46（t143 报告声明无需改，实测未改）；`tests/battle/t66-p1-engine.test.ts` `946b5cd5` 14:26:19；`src/data-pvf/monsterAi.ts` `0135c3a7`；`src/pvfPanels.ts` `654a6701`；`docs/verify/t139-impact-batch1.md` `e511a9ce` 15:14:52。
- **tracked dist 未重建**：`dist/assets/index-B5s1MVga.js` 783,105 B `9decf87341292848` 10:48:48；`index.html` 5,057 `0f57a2cf20a208de`；`index-CoKsg9pB.css` 5,040 `22f00de222a73bdf`；`pvfWorker-198r-1f8.js` 88,440 `3525c8f4ab49662b`；`wasm/core.wasm` 5,133,579 `59b75e7271e1ef37`；`wasm/wasm_exec.js` 17,567 `4703f2fbe910e05f`。`dist/assets` 仅 3 个文件。
- 范围：15:38 后改动仅 `web-client/src`（5 文件：audioXml/playerAudioTags/pvfWorker/skillPresentation/dungeonEngine）+ 测试/夹具 + `docs/verify`（t142/t143 报告、t137/t138 报告更正、门禁 JSON）+ audit 运行报告（`scripts/audit/reports/demo-t49.json` 15:54:00、`unverified-semantics-report.json` 15:54:12，本轮我跑门禁的产物；audit 脚本本身未改）。Java/PVF/矩阵/`scripts/acceptance`/client-patch 未动；旧入口不存在。
- **t142 声明了 `pvfWorker.ts`**（R20-F1 修复需要）：`loadAudioByTagOrPath` L1012-1017 加守卫 `!(audioTags.effects?.[key] || audioTags.music?.[key])`——超出 round-20 原文列举的「audioXml/playerAudioTags/t137 测试」但属同一修复的必需部分（否则主线程选出 01 后 worker 二次随机 → 25/75），报告 §3 已如实列出。**t143 未改 pvfCatalog/audio 文件**，dungeonEngine 仅 3 行（L6851-6853）。

---

## 2. R20-F1（RANDOM 同名自引用偏斜）复核 —— 关闭

### 2.1 实现（读码）

- `audioXml.ts` L280-283 `hasConcreteSameName(tags, key)` = `!!(tags.effects?.[key] || tags.music?.[key])`；`resolveAudioTagVariant` L295-316 `for (depth = 0; depth < 8; depth++)`：**`if (depth > 0 && hasConcreteSameName(tags, key)) return cur`**；顶层（depth 0）仍走 `randomItemsOf` → `pickWeightedRandom`；`randomItemsOf`/`pickWeightedRandom` 未改。
- `pvfWorker.ts` L1010-1017：`if ((randomItems?.[key]?.length || random[key]?.length) && !(effects?.[key] || music?.[key])) key = resolveAudioTagVariant(audioTags, key)...`——同名具体标签不二次随机。
- 语义自洽：`DREAMMAN_DMG_01` 顶层是 RANDOM → 50/50 选 01 或 02；选到 01（depth 1）命中同名 EFFECT → 终态；选到 02（depth 1）也在 `effects` 中 → 终态。`R_SM_ATK` 成员 `SM_ATK_01` 命中 effects → 终态（行为与旧一致）。真嵌套（成员无同名具体标签）仍展开。

### 2.2 独立实测（真实 `audio.xml` 763,079 B，`%TEMP%\t144-f1f2-probe.mjs` / `t144-chiefmong-map.mjs`）

| 项 | 独立结果 | 与 t142 自述对比 |
|---|---|---|
| `resolveAudioTagVariant(tags,'DREAMMAN_DMG_01')` ×4000 | **{DREAMMAN_DMG_01:2037, DREAMMAN_DMG_02:1963}**（≈50.9/49.1） | t142: {02:2019, 01:1981}（≈50.5/49.5）；旧（round-20）: {02:3985, 01:15} → 两组独立样本均≈50/50，随机性差异正常 |
| 固定 rng 0 / 0.49999 / 0.5 / 0.99999 | **01 / 01 / 02 / 02** | 一致 |
| `R_SM_ATK` ×6000 | **{SM_ATK_03:2057, SM_ATK_02:1951, SM_ATK_01:1992}**（≈33/33/34） | t142: 1930/2035/2035；无回归 |
| 夹具 `R_TEST_NESTED`（rng 0 / 0.99） | **SM_ATK_01 / SM_ATK_03**（仍展开） | 一致 |
| 纯循环 `R_A→R_B→R_A` | **R_A**（8 层上限终止） | 一致 |
| `chiefmong.mob` 解析 | `damageSound='DREAMMAN_DMG_01'`、`dieSound=undefined`、`ambientSound=undefined`（注释行不解析）；7,052 B 夹具与 `t127-mobs.json` 真实文本 **normEqual=true** | 一致 |
| chiefmong 固定 rng 0 / 0.9 | 01 → `sounds/mon/actx_1/dreamman_dmg_01.wav`；02 → `sounds/mon/actx_1/dreamman_dmg_02.wav` | 一致 |
| chiefmong ×400 | **{DREAMMAN_DMG_02:193, DREAMMAN_DMG_01:207}**；wav 路径 `…_02.wav:193` / `…_01.wav:207` | 一致（两变体均可播） |

- 真实 audio.xml 名称与路径再核：`EFFECT DREAMMAN_DMG_01` → `sounds/mon/actx_1/dreamman_dmg_01.wav`；`EFFECT DREAMMAN_DMG_02` → `…_02.wav`；`RANDOM DREAMMAN_DMG_01` 成员 `[{01,50},{02,50}]`；全库自引用 RANDOM 仅 1 个。
- **t137 报告更正**：开头加 t142 更正块（L3）；§1「RANDOM 嵌套与自引用」段（L41 `DREAMMAN 自引用...`）；无「非真嵌套」残留（grep 0）。更正语境内提及旧值属正当。
- 遗留（如实）：`audioTagKind(tags,'DREAMMAN_DMG_01')` 仍返回 `'random'`（诊断用途，`pickBgmTagFromMapSounds` 只看 music，不受影响）；worker 降级路径（无主线程 audioTags、直接向 worker 传同名具体标签）固定播 01 而非随机——t142 报告 §5 已列，属 Low 观察。

---

## 3. R20-F2（job 6 `TF_JUMP` 与全表标签）复核 —— 关闭

- **真实数据**：`audio.xml` L1547 `<EFFECT ID="TF_JUMP" FILE="sounds\char\thief\tf_jump.wav"/>` 存在（独立读 `p.effects['TF_JUMP']==='sounds/char/thief/tf_jump.wav'`）；thief 目录 = job 6（`main.ts` L276 / `pvfCatalog` JOB_CONFIG = 暗夜使者）。
- **代码**：`playerAudioTags.ts` L56-57 `6: { damage:'R_TF_DMG', die:'TF_DIE', jump:'TF_JUMP' }`；文件头 L18-25 更正「无 TF_JUMP」为事实错误并记录攻击候选（R_TF_ATK12/TF_ATK12_01/02/TF_ATK3/TF_ATK4、R_FG_HIT、GN/MF 复核）。
- **全表独立核对**：遍历 `PLAYER_AUDIO_TAGS` 全部 30 项（含数组项）在真实 audio.xml 的 `audioTagKind` → **{random:17, effect:13}、missing=[]**；`pickPlayerAudioTag(6,'jump')='TF_JUMP'`、`(6,'attack')=''`。
- **攻击候选实存核对**（真实 audio.xml）：`R_TF_ATK12`=random（成员 TF_ATK12_01/02）、`TF_ATK12_01/02`、`TF_ATK3`、`TF_ATK4`、`TF_DASHATK`、`TF_JUMPATK` 均 effect；`R_FG_HIT` random；`MF_1ATK`、`MF_DASHATK` effect。`R_GN_ATK/R_FG_ATK/R_MF_ATK` 精确 grep 不存在（仅 `R_TF_ATK12`）。都未接，只记录。
- **测试**：`t137Audio.test.ts` L219 `assert.equal(pickPlayerAudioTag(6,'jump'), 'TF_JUMP')`、L221 attack `''`；`T142-R20-F2-TAGS`（L357）断言 TF_JUMP 存在 + thief 属 + 全表 missing=[] + 候选存在未接 + 源码锚点 `6: { damage: 'R_TF_DMG', die: 'TF_DIE', jump: 'TF_JUMP' }`；`t137AudioEvents.test.ts` L269-276 job6 `stepDungeon(KeyC)` 后 `sfxCalls` 含 `TF_JUMP`。**不再有「无 TF_JUMP」错误断言**（仅更正注释）。
- **t137 报告**：L3 更正块；§2 表 job 6 行（L67）已写 `**TF_JUMP**`；§5（L126）t137Audio 7→10；§6 #7（L147）改「job 6 的 TF_JUMP 真实存在…旧文称…为事实错误」；无残留错误。
- **job2/5/7 复核**：t142 报告 §2 已逐项列出；与我的 grep 一致（无 `R_GN_ATK/R_FG_ATK/R_MF_ATK`；`GN_JUMP/R_GN_DMG/R_GN_DIE`、`FG_JUMP/R_FG_DMG/R_FG_DIE`、`MF_JUMP/R_MF_DMG/MF_DIE` 映射正确）。

---

## 4. R20-F3（女枪 BBQ #14 时长 510）复核 —— 关闭

- **表**：`SKILL_PRESENTATION` 8 键（`0:46,0:8,0:5,0:77,2:12,2:14,5:14,2:47`）；`'5:14'` L152-162：`job:5, skillId:14, name:'BBQ', motions:['aerialknee'], motionAnis:['character/gunner/atanimation/aerialknee.ani'], segmentFx:[null], fallbackMs:[510], certainty:'data'`。`lookupSkillPresentation` 先精确键、job 5 仅在无独立条目时回退 `2:*`。
- **独立探针**（`%TEMP%\t144-preload-probe.mjs`）：`lookup(5,14)` → `['character/gunner/atanimation/aerialknee.ani']` `[510]` job 5；`lookup(2,14)` → `['character/gunner/animation/aerialknee.ani']` `[750]`；`lookup(5,12)`/`(5,47)` 回退 `2:12`/`2:47`（时长一致，女枪 atanimation 真实 400/200、200）；`skillPresentationPreloadAnis()` 32 项且含 `character/gunner/atanimation/aerialknee.ani`。
- **真实引擎独立探针**（重跑 `%TEMP%\t140-fem-bbq-probe.mjs`，用真实组件 + 真实夹具 + 女枪 `atanimation` 动画）：**job 2 #14 `maxHoldMs=750`，job 5 #14 `maxHoldMs=510`**，`pMotion=aerialknee`。round-20 时 job 5 为 750 → 已修正。
- **夹具真实性**：`t143-fem-manifest.json` 5 条（fem0 aerialknee 548、fem1 subweaponfrontrapid1 354、fem2 subweaponfrontrapid2 165、fem3 attack1 262、fem4 attack2 406）**与真实 PVF 读出的字节逐字节相等**；独立解析 `parseBinaryAni` 全部无诊断：aerialknee 5 帧 `[150,80,80,80,120]`=510、rapid1 6 帧=400、rapid2 2 帧=200、attack1 `[100,100,10000]` 非哨兵 200、attack2 非哨兵 450。
- **测试**：`t138SkillPresentation.test.ts` `T138-TABLE-GUNNER` 断言 `'5:14'`/`5:14` 查找/`2:14` 对照/女枪 #12/#47 一致性/真实 atanimation 时长；`t138SkillPresentationEngine.test.ts` harness 改为 `gunnerDir = selfJob === 5 ? 'character/gunner/atanimation' : 'character/gunner/animation'`（L169），`layerDir` 用真实目录（L191）；`T138-ENGINE-GUNNER-DURATION` 新增 job5 `#14=510`（含前置 `layerDir==='character/gunner/atanimation'` 断言）、job5 `#12=2000`/`#47=200`；`T138-ENGINE-PRELOAD` 断言预载含 `character/gunner/atanimation/aerialknee.ani`（L632）。实测 data 7/7、engine 6/6。
- **t138 报告更正**：开头 t143 更正块（L6）、结论第 3 条（L11）、表键规则（L38）、#14 男女枪两行（L48）、`data` 确定度男女枪分开核对（L68）、测试要点（L107/L112）、遗留 #6（L125）、文末「t143 更正记录」（L131-136）。
- 遗留（如实）：女枪 #12/#47 仍回退男枪表（`motionAnis` 为 `animation/` 路径；实际绘制走 rig.layerDir `atanimation/`；帧数不同 6 vs 5 但总长同），报告 §6.1 已列；BBQ draw/loop 阈值未数据化；`aerialkneekick.ani` 不在女枪目录（overAnis 保持效应侧路径）。

---

## 5. R20-F4（受击闪白 sprite 补 `f.flipV`）复核 —— 关闭

- **签名核对**（`glRenderer.ts` L257-274）：`drawSprite(gpu, sx, sy, sw, sh, dx, dy, dw, dh, flipX=false, r=1, g=1, b=1, a=1, blend=BlendMode.Normal, flipY=false)` —— 16 个形参，**第 16 参 = `flipY`**，第 15 参 = `blend`（`BlendMode.Additive`）。
- **本体对照**：`pvfCatalog.ts` L2291 `drawAniAt` 末参 `f.flipV`（已传）；闪白旋转分支 `dungeonEngine.ts` L6846 `f.flipH, f.flipV, 1, 1, 1, fa, BlendMode.Additive`（已传）。
- **修复**：`dungeonEngine.ts` L6853 `r.drawSprite(spr.gpu, spr.sx, spr.sy, spr.w, spr.h, dx, dy, spr.w, spr.h, effFlipX, 1, 1, 1, fa, BlendMode.Additive, f.flipV)` —— 参数位正确（`dx, dy, dw=spr.w, dh=spr.h, flipX=effFlipX, r/g/b=1, a=fa, blend=Additive, flipY=f.flipV`）；`rg flipV` 在 dungeonEngine 仅 3 处命中（L6846/L6851-6852 注释/L6853），无其它逻辑改动；文件 344,119→344,382 B（+263 B 含注释）。
- **测试**：`t139ImpactBatch1.test.ts` 源码锚点 L85 已随新形态更新；新增 `T139-HITFLASH-SPRITE-FLIPV`（L539）：`makeSpriteFlashProbe(flipV)` 给 `res` 提供 `getCachedAni`/`ensureImg` 与最小内联 damage `.ani`（1 帧、`flipV`、无旋转），`renderer.drawSprite` 记录参数、`drawSpriteRotated` 抛错；断言 `sprites.length===1`、`a[9]=false`、`a[10..12]=1`、`a[13]≈0.6`、`a[14]=1`（Additive）、`a[15]===flipV`（true/false 两向）——非自证循环（走真实 `renderMonster` → sprite 路径）。
- **可选 low 已处理**：`T138-MOONLIGHT-0x0F`（`t138SkillPresentation.test.ts`）改为显式期望数组（upperslashafter 5×0；tripleslash1..5 各 5×0；hardattack 18×0；hardattackchargeafter 11×0）并加真实几何：`moonlightslash1` 帧 2 `{x:-2,y:-15,z:25,w:170,h:30,d:120}`、`moonlightslashfull` 帧 1 `{x:-81,y:-30,z:0,w:237,h:60,d:174}`。独立探针 `%TEMP%\t144-moon-fem-probe.mjs`：`moonlightslash1` 帧 3 同框 `{x:-2,y:-15,z:25,w:170,h:30,d:120}`、`moonlightslashfull` 帧 1..5 均 `{x:-81,y:-30,z:0,w:237,h:60,d:174}` → 与断言一致。
- **T139-HITFLASH-RENDER**（矩形回退，11→12 中保留）仍通过；生产 sprite 路径由新测例覆盖。

---

## 6. 测试真实性（读码 + 独立运行）

- `t137Audio.test.ts` **10/10**（原 7 + `T142-R20-F1-DREAMMAN`、`T142-R20-F1-CHIEFMONG`、`T142-R20-F2-TAGS`）：逐项读取真实 audio.xml/真实夹具；分布用真实随机 4000 次（阈值 01/02 各 1600–2400，旧实现 ~13 会失败）；`R_SM_ATK` 6000 次各 ≥1200；嵌套/循环断言；全表 30 项 missing=[] 真实文件核对；源码锚点 `if (depth > 0 && hasConcreteSameName(tags, key)) return cur`。
- `t137AudioEvents.test.ts` **12/12**：`T137-PLAYER-JUMP` job6 段改为真实 `stepDungeon(KeyC)` 后断言 `sfxCalls` 含 `'TF_JUMP'`；其余事件用例未改、仍过。
- `t138SkillPresentation.test.ts` **7/7**（女枪表/夹具/预载/月光斩几何）；`t138SkillPresentationEngine.test.ts` **6/6**（真实引擎 Z 键施放；女枪 harness 用真实 `atanimation` 目录，`layerDir` 前置断言）。
- `t139ImpactBatch1.test.ts` **12/12**（原 11 + sprite flipV 生产路径）；`t66-p1-engine.test.ts` **9/9**（未改，B-08 护栏仍 12）。
- 无自证循环；新增测试均驱动真实模块/真实引擎或断言真实 PVF 夹具。

---

## 7. 回归 / 门禁 / 独立构建 / artifacts

### 7.1 独立复跑（cwd=`web-client/` 除另注）

| 项 | 结果 |
|---|---|
| `npx tsc --noEmit` | **exit 0** |
| `tests/data-pvf/t137Audio.test.ts` | **10/10** |
| `tests/battle/t137AudioEvents.test.ts` | 12/12 |
| `tests/data-pvf/t138SkillPresentation.test.ts` | 7/7 |
| `tests/battle/t138SkillPresentationEngine.test.ts` | 6/6 |
| `tests/battle/t139ImpactBatch1.test.ts` | **12/12** |
| `tests/battle/t66-p1-engine.test.ts` | 9/9 |
| `tests/battle/*.test.ts` | **226/226** |
| `tests/data-pvf/*.test.ts` | **200/200** |
| `tests/physics` / `acceptance` / `integration` | 52/52、41/41、11/11 |
| `tests-protocol` / `tests-protocol-ui` | 72/72、32/32 |
| `npm run test:wasm` | 5 files / 1,140 frames / 100% bit-exact |
| `tests/baseline/*.test.mjs` | **13/14**（唯一失败 = `dist 与当前 src 重建产物等价`；tracked dist 未重建，预期） |

### 7.2 独立临时构建（不覆盖 tracked dist）

`npx vite build --outDir %TEMP%\t144-build-<id> --emptyOutDir` → **exit 0**（1.36s）。产物：`assets/index-8pATNjAV.js` **799,347 B** `f1fee8ec1d0d5c9d`、`assets/pvfWorker-BZWuN4Ks.js` **91,768 B** `1114182ba8bfac4f`、`assets/index-CoKsg9pB.css` 5,040 B `22f00de222a73bdf`、`index.html` 5,057 B `7e0b4435b204fe83`（临时）、`wasm/core.wasm` 5,133,579 B `59b75e7271e1ef37`、`wasm/wasm_exec.js` 17,567 B `4703f2fbe910e05f`。与 round-20 时（t139 源码）的临时产物 `index-DwBK-UXu.js` 798,900 B / `pvfWorker-CjVZ-gCL.js` 91,642 B 不同 → 反映 t142/t143 源码变更（+5:14 数据、hasConcreteSameName、worker 守卫、flipV、测试不计入）。**tracked dist 仍是旧产物**（`index-B5s1MVga.js` 783,105 B 10:48:48），两者不一致属预期。

### 7.3 门禁（输出在 `%TEMP%\t144-*`）

- `scan-unverified-semantics` default：exit 0；summary `{blockers:0,warnings:0,infos:50,consumedSemantics:108,fallbacks:132,fallbackConsumed:40,codeMagic:929,commentMagic:478,ignoredHits:483}`；coverage `78/14/64`（`audioXml.ts`/`playerAudioTags.ts`/`skillPresentation.ts` 仍在 missing，未改审计扫描清单，非阻断）。`--strict` exit 0。与 t142/t143 报告一致。
- `scan-behavior-drift` default：exit 0；summary `{blockers:0,warnings:0,infos:0,models:4}`；`monster.moveSpeed 1052/0`、`attackSpeed 1052/0`、`hitReaction 2537/0`、`hitstun 292/0`，ratioRange 1..1。`--strict` exit 0。`--demo t48` exit 2（预期示例退出码）。`scan-unverified-semantics.test.mjs` **21/21**。
- **artifacts（未刷新）**：`scripts/acceptance/artifacts/acceptance-report.json` 11:55:54 `f6e3b7872faa6567` 25,393 B、17/17、**405/405**、fail 0；`behavior-drift-gate-status.json` 11:55:52、`unverified-semantics-gate-status.json` 11:55:12。**均早于 t137/t138/t139 与 t142/t143**，不含新增测试；本轮独立运行为准，未把 405 当作覆盖新测试的证据。

---

## 8. 遗留 / 观察（如实）

① tracked dist 未重建（`index-B5s1MVga.js` 10:48:48）→ 四批修复对用户 `/webplay/` 尚未生效，需 captain 重建后重跑 acceptance。② acceptance artifacts 未刷新（11:55:54 405/405）。③ worker 降级路径：直接向 worker 传同名具体标签 `DREAMMAN_DMG_01` 时固定播 01 而非随机（主线程正常路径已 50/50；`t142` 报告 §5.2 已列 Low，可接受）。④ `audioTagKind('DREAMMAN_DMG_01')` 仍为 `'random'`（诊断用途，`pickBgmTagFromMapSounds` 只看 `music`，不影响）。⑤ 女枪 #12/#47 仍回退男枪表（时长一致 400/200、200；帧数不同 6 vs 5 但总长同；实际绘制走 rig.layerDir `atanimation/`）；BBQ draw/loop 阈值未数据化。⑥ 全库 1,369 个 `.mob` 音效标签中 61 个（4.5%）audio.xml 不存在（数据缺失，引擎不猜、每标签一次告警；未登记全量清单）。⑦ foreman 夹具行尾 `\r\r\n` 未统一（4,484 vs 真实 4,361 B，语义等价；t143 报告归并行任务）。⑧ 未浏览器实听/实看/抓帧；帧精确触发时刻、事件语义、连击公式（仅 0/3 样本）、闪白 200ms/0.6、`updefault.ani` 中性默认、红字 RGB/13px、`[shake screen]` 强度作像素幅度均 provisional/待证。⑨ 未做项：GROUP 仅解析不播、`.act [SOUND]`、环境音/脚步/拾取/UI、其余职业/技能、多段伤害/帧判定、`.atk [hit info]`、命中震屏/残影/CF-19/Exp 浮字、顿帧保持 0（报告已列）。⑩ `T139-HITFLASH-RENDER` 仅覆盖矩形回退路径（新 `T139-HITFLASH-SPRITE-FLIPV` 补了 sprite 路径）。⑪ 61/1,369 与 artifacts 等既有遗留未变。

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
node scripts/audit/scan-unverified-semantics.mjs --out "$env:TEMP\t144-gate.json" --quiet   # + --strict
node scripts/audit/scan-behavior-drift.mjs --out "$env:TEMP\t144-behavior.json" --quiet   # + --strict / --demo t48
node --test scripts/audit/scan-unverified-semantics.test.mjs
npx vite build --outDir "$env:TEMP\t144-build-<id>" --emptyOutDir
# 探针（%TEMP%）：t144-f1f2-probe.mjs / t144-chiefmong-map.mjs / t144-preload-probe.mjs / t144-moon-fem-probe.mjs / t140-fem-bbq-probe.mjs（重跑）
```
真实 PVF 只读来源：`game-files/ch12/audio.xml`（763,079 B）、`game-files/ch12/Script.pvf`（`web-client/tools/pvf_reader.py`）、`%TEMP%\t127-mobs.json`（1,135 `.mob`）。

---

## 10. 结论与建议

- **verdict = `pass`**：R20-F1/F2/F3/F4 四条 findings 均经独立数据/引擎/测试复核关闭（F1 抽样 2037/1963≈50/50 与 chiefmong 两变体可播；F2 `TF_JUMP` 加回且全表 30 项 missing=[]；F3 女枪 #14 `maxHoldMs=510`/男枪 750 真实引擎实测；F4 第 16 参 `f.flipV` 参数位正确且新断言覆盖生产 sprite 路径），无新阻断；tsc、全部套件、门禁（default+strict）、demo、自检、独立构建均通过。
- **仍需 captain 完成的收尾**（不影响 verdict）：① 重建 tracked dist（当前为 10:48 旧产物，四批修复对用户还不生效）；② 重跑 `run-acceptance` 并刷新 artifacts（当前 11:55 的 405/405 不含新增测试，预计 battle 226、data-pvf 200，总测试数按实际）；③ browser-qa 在 `/webplay/` 实听/实看确认（音效出声、技能动作/特效/时长、受击闪白、连击 HUD、暴击/红字）。
- 遗留（如实，未变）：未浏览器实测；事件精确帧待证；GROUP/.act [SOUND]/环境音/脚步/拾取/UI 未接；其余职业/技能仍通用分支；连击公式仅 0/3 样本；闪白/updefault/红字/震屏强度 provisional；61/1,369 mob 标签在 audio.xml 缺失；女枪 #12/#47 仍回退男枪表；BBQ draw/loop 未数据化；顿帧保持 0。
