# t141 最终验收 + 矩阵刷新（append-only）：12:13 表现层反馈（音效/技能表现/打击感）第一批 + R20-F1..F4 修复

- 任务：t141（test-engineer；attempt_id `c495bb56-e6da-4652-b06e-b0bfe1f49343`，attempt 1；2027-01-02 15:59–16:10）。
- 写范围：`docs/test/acceptance-matrix.md`、`web-client/scripts/acceptance/render-matrix.mjs`（+运行自动 artifacts）、本文件。未改产品源码/测试/dist/audit 脚本/其它文档。

## 1. 输入（落盘实测）

- `docs/review/battle-feel/round-21.md` 27,949 B / 146 非空行（split 196 行）/ sha256 `a414e6adec371904…` / 15:59:05：**verdict=pass**，R20-F1/F2/F3/F4 全部关闭，无新阻断。
- `docs/review/battle-feel/round-20.md` 48,347 B / 174 非空行（split 237 行）/ `db5af882…` / 15:37:58：verdict=needs_revision（t140=failed；R20-F1/F2/F3 medium、R20-F4 low）。
- 报告：t137 21,202 B 158 行 `8c4096a7…` 15:48:54（含 t142 更正）；t138 25,181 B 137 行 `60dfb3bf…` 15:46:07（含 t143 更正）；t139 14,099 B 92 行 `e511a9ce…` 15:14:52；t142 14,196 B 107 行 `d2c41d86…` 15:49:58；t143 17,743 B 148 行 `75c32df3…` 15:48:06。
- 审计：`docs/audit/audio-gap-2027-01-02.md` 55,065 B / `.json` 54,036 B（items 43 = 34 事件 AUD-01..34 + 9 基础设施 AUD-BASE-01..09）；`skill-presentation-gap-2027-01-02.md` 49,454 B / `.json`；`combat-feel-gap-2027-01-02.md` 37,880 B（CF-01..30）。
- dist（captain 16:00:30 重建）：`index-8pATNjAV.js` **799,347 B** sha256 `f1fee8ec1d0d5c9d100772c6acf481e08f710be46cf5776a24958d41d5ac1209`；`pvfWorker-BZWuN4Ks.js` 91,768 B `1114182b…`；`index.html` 5,057 B `7e0b4435…`（引用新入口）；CSS 5,040 B `22f00de2…`、wasm 未变；旧 `index-B5s1MVga.js` / `pvfWorker-198r-1f8.js` 已不存在。与 round-21 §7.2 独立临时构建 6/6 一致。
- **t145（browser-qa，新 dist 浏览器实听/实看/抓帧）in_progress、`analysis/e2e-final11/**` README 未落盘 → 不写其结论**。

## 2. 全量验收重跑（16:00:35–16:03:12，后台 job）

- `node web-client/scripts/acceptance/run-acceptance.mjs`：**ACCEPTANCE PASSED: suites 17/17, tests 422/422, failed=0, skipped=0**。
- 阶段（tests/pass）：acceptance 41/41；physics 52/52；**data-pvf 200/200**（原 183 → +17：t137Audio 10、t138 data 7 等）；protocol 72/72；protocol-ui 32/32；integration 11/11；baseline 14/14（dist 已重建，dist-consistency 恢复）；tsc exit 0；wasm、d1、room02、CE、check-map、wiring-audit、unverified-semantics-gate（106,026ms）、behavior-drift-gate（21,864ms）、vite build（临时 outDir，1,664ms）全部 passed。
- **新 acceptance-report.json**：generatedAt `2027-01-02T08:03:12.480Z`、mtime `2027-01-02T08:03:12.482Z`（本地 16:03:12）、**25,471 B**、sha256 `266fe3c007b0…`、17/17、**422/422**、failed=0、skipped=0。
- 测试口径：422 = acceptance 41 + physics 52 + **data-pvf 200** + protocol 72 + protocol-ui 32 + integration 11 + baseline 14；`tests/battle` 不计入 run-acceptance 总数，由 CE 阶段执行并计入 CE tests（battle 226 = 原 196 + t137AudioEvents 12 等新增/更新；实际 CE suites：battle 226/226、integration 11/11、data 25/25）。
- **vite build 阶段（临时 outDir）未覆盖 tracked dist**：跑后 `dist/assets/index-8pATNjAV.js` 仍 799,347 B `f1fee8ec…`、`pvfWorker-BZWuN4Ks.js` 91,768 B、index.html 5,057 B 16:00:30 未变（与 captain 重建一致；无需告知 hash 变化）。

## 3. artifacts（本轮重跑）

| artifact | 时间/大小 | 读数 |
|---|---|---|
| `acceptance-report.json` | 16:03:12、25,471 B、sha `266fe3c007b0…` | generatedAt 2027-01-02T08:03:12.480Z；17/17、422/422、failed=0、skipped=0 |
| `combat-experience-status.json` | 16:01:02、53,371 B、sha `b24fb84ad25ec134…` | **partial 10/17**（passed CE-01/02/06/08/09/10/11/12/13/14；partial CE-03/04/05/07/15/16/17；**blocked 0**）；tests **262/262**（battle 226/226 + integration 11/11 + data 25/25，含 t137/t138/t139/t142/t143 新增/更新）、stale=false、shaMatch=true、checkedAt 2027-01-02T08:01:02.406Z；CE-07 partial/landed=true |
| `combat-experience-test-output.json` | 16:01:02、69,597 B | cases 262（含 T137-* 12、T138-* 7、T139-* 12 等） |
| `unverified-semantics-gate-status.json` | 16:02:48、3,231 B | passed 3/3（G1 strict exit 0、blockers 0、warnings 0、infos 50、consumed 108、fallbacks 132、fallbackConsumed 40、codeMagic 929、commentMagic 478、自检 21/21） |
| `behavior-drift-gate-status.json` | 16:03:10、15,562 B | passed 3/3（A exit 0、{blockers 0,warnings 0,infos 0,models 4}） |
| `d1-status` / `room02-status` | 16:00:55 / 16:00:56 | passed 无 stale；room02 passed 7/7 |
| `wiring-audit.json` | 16:07:49（render-matrix 既有行为重写，21,386 B 同大小） | wired 57/57、legacy 13/13、pending 9/9、pendingUnexpectedlyFixed [] |
| dist | 16:00:30 | index-8pATNjAV.js 799,347 B f1fee8ec…（未变） |

## 4. 矩阵改动（render-matrix.mjs）

- **新增独立章节 `## 5.5 2027-01-02 12:13 表现层反馈（音效/技能表现/打击感）`**（§6 之前，17,067 字符含任务状态段），子节：
  - 起因与证据索引（t132–t136；AUD 43 条 = 34 事件 + 9 基础设施；CF 30 项；t137/t138/t139 修复；t140 round-20 needs_revision → t142/t143 修复 → t144 round-21 pass；dist index-8pATNjAV.js 799,347 B f1fee8ec…；t141 重跑 17/17、422/422；t145 进行中不写结论）。
  - 证据计数（t133/t135/t136 口径）：audio.xml EFFECT **6,445**（含 1 空）、RANDOM **1,298 组 / ITEM 3,239**、GROUP **64 组 / 130 ITEM**、MUSIC **170**（+1 .ogg EFFECT → **171**）、AMBIENT **571**；`.atk [hit wav]` **3,027 行 / 2,997 文件 / 290 唯一 wav**（t133 口径；t135 的 3,078/437 为另一口径不混用）；`.ani sound` **812 文件 / 1,102 帧 / 537 标签**；技能 `.skl` **1,351** 个、枪手 **21 skillId** 有专属实现、非枪手约 **1,300+** 落通用分支、全库 **0 个技能音效字段**；CF 30 项。
  - **§5.5.1 AUD 43 条逐项状态**（表 43 行）：落地（t137/t142）——AUD-01/02（选角 BGM M_CHARACTER_SELECT_NEW、map.sounds 首个 MUSIC）、AUD-08（挥砍起手 R_SM_ATK；job 2/5/6/7 无 R_XX_ATK 仍静默）、AUD-09（hitWav 近战/冲刺/跳跃+子弹）、AUD-14（玩家受击 R_SM_DMG）、AUD-28/29/30/31（怪物 attack/damage/die/appear 四声）、AUD-33（talkWav 去重后 NPC 语音可播）、AUD-34（已实现）、AUD-BASE-01/02/04/09（全局手势 unlock/重试+RANDOM 加权解析、t142 同名自引用 50/50、变体缓存、回归测试）；部分——AUD-10（子弹命中；技能 hitWav 未接）、AUD-13、AUD-15（死亡已接/复活未接）、AUD-17（起跳已接含 t142 TF_JUMP；落地/后跳未接）、AUD-BASE-03（GROUP 只解析不播）、AUD-BASE-05、AUD-BASE-07、AUD-BASE-08；遗留——AUD-03/04/05/06/07（环境音/AMBIENT/ambient sound/field wav/门音）、AUD-11/12（技能施放/爆炸/终结音）、AUD-16、AUD-18/19（脚步/前冲后撤）、AUD-20/21（拾取/金币）、AUD-22/23（任务/升级）、AUD-24/25/26/27（UI/错误/装备/消耗品）、AUD-32（.act [SOUND]）、AUD-BASE-06（混音属性未消费）。
  - **§5.5.2 CF 30 项本轮状态**（表 30 行）：落地——CF-07 受击闪白（t139 200ms/0.6 provisional）、CF-12 命中音效（t137）、CF-13 怪物四声、CF-15 .ani 帧 sound、CF-16 BGM、CF-17 技能震屏数据化（t138）、CF-20 暴击「暴击 N」、CF-21 玩家受击红字、CF-24 「N Hit Combo!」、CF-25 连击杀伤率/评分上限 100+两档样本表、CF-27 命中火花（t138 slashsmall1 + t139 updefault 默认）；既有未改——CF-03/04/05/06/08/09/10/11/28；保持/不适用/遗留——CF-01/02/30 顿帧 PC 无证据保持 0 禁用；CF-18 命中/受击震屏无证据不做；CF-19/22/23/26 未做；CF-29 残影无证据不做；CF-14 部分（.chr [weapon wav] 未接）。
  - **§5.5.3 技能表现第一批（t138 + t143）**：剑士 #46 上挑 500ms、#8 三段斩 580×5、#5 鬼斩 950+650、#77 月光斩 620+620+550（真实动作/段特效/命中特效；不再 attack2+fireexplosion+360ms；伤害/判定未改）；枪手 #12 格林 2000（.skl 列 2）、#14 BBQ 男 750/女 510（t143 独立 5:14 + atanimation + 预载 + 引擎测试）、#47 浮空弹 200；普攻命中 slashsmall1；震屏 6 处 applySkillShake；预载 32 项 + SWORDMAN_SKILL_MOTIONS 11 stem；确定度 data/inferred（映射 PC 未动态实证）；测试 t138 data 7/7、engine 6/6、t139 12/12、t137Audio 10/10、t137AudioEvents 12/12、battle 226/226、data-pvf 200/200。
  - **§5.5.4 round-20（t140，needs_revision）与 round-21（t144，pass）**：round-20 主体通过 + R20-F1（DREAMMAN_DMG_01 自引用 RANDOM 抽样 3985/15≈99.6/0.4 vs PVF 50/50，chiefmong damageSound）、R20-F2（job 6 缺 jump TF_JUMP 而真实 audio.xml L1547 存在；t137Audio 错误断言固化）、R20-F3（女枪 BBQ #14 回退男枪 750ms 而女枪 atanimation 真实 510ms）、R20-F4（闪白 sprite drawSprite 漏传 f.flipV）4 findings + low 观察；round-21 **verdict=pass**：R20-F1 独立 4000 次 {01:2037, 02:1963}≈50/50、固定 rng 0/0.49999→01/0.5/0.99999→02、R_SM_ATK 6000 次三档、chiefmong 夹具与 PVF normEqual 且两变体可播、t137 报告已更正；R20-F2 表 6:{damage,die,jump:'TF_JUMP'}、全表 30 项 missing=[]、job6 真实施放 sfxCalls 含 TF_JUMP、攻击候选实存但语义未确认未接、无残留错误断言；R20-F3 lookup(5,14)→5:14 atanimation 510、lookup(2,14)→750、真实引擎 job2 #14=750/job5 #14=510、预载含 atanimation、fem0..fem4 与真实 PVF 逐字节相等、t138 报告更正；R20-F4 L6853 第 16 参 f.flipV、T139-HITFLASH-SPRITE-FLIPV 生产 sprite 路径两向、T138-MOONLIGHT-0x0F 实义断言；独立复跑全绿（battle 226/226、data-pvf 200/200、physics 52/52、acceptance 41/41、integration 11/11、protocol 72/72、protocol-ui 32/32、wasm 5/1140/0、baseline 当时 13/14 因 dist 未重建、t141 时 14/14）；low/遗留（worker 降级路径固定 01、audioTagKind 仍 'random'、女枪 #12/#47 仍回退男枪表、61/1,369 mob 标签缺失、foreman \r\r\n、未浏览器实听/实看、连击仅 0/3 样本、闪白/updefault/红字/震屏强度 provisional 等）。
  - **§5.5.5 遗留**：未实测（t145 in_progress、README 未落盘，不写结论）；音效遗留清单；技能表现遗留清单；打击感遗留清单。
  - 末尾「任务状态（t132–t145，动态）」段。
- 交付行：done-list 加 t137/t138/t139/t142/t143，并改「t140 round-20 复审=needs_revision（failed：R20-F1..F4）→ t142/t143（R20 修复）→ t144 round-21 复审 verdict=pass（R20-F1..F4 关闭）」；状态串加 t137/t138/t139/t140/t141/t142/t143/t144/t145（动态 teamTaskStatus）。
- §2 标题：改为「artifacts 来自 t141 重跑全量验收（tracked dist index-8pATNjAV.js 799,347 B f1fee8ec… 16:00:30 重建；ACCEPTANCE PASSED 17/17、422/422、failed=0、skipped=0；acceptance-report 2027-01-02T08:03:12.480Z、25471 B、sha 266fe3c007b0…；422 = acceptance 41+physics 52+data-pvf 200+protocol 72+protocol-ui 32+integration 11+baseline 14；tests/battle 226/226 由 CE 阶段执行并计入 CE tests 262/262）；t141 补记 12:13 表现层反馈（音效/技能表现/打击感）与 t137–t144 文案并重渲染」。
- §6 标题：`…t98..t145 遗留`；wiring 说明改为「t141 按 t124..t139 最终字节重核（t141 无产品改动）」。
- §5.3 CE 现状整行替换为 t141 版：CE 保持 **partial 10/17**（tests 262/262，battle 226/226 + integration 11/11 + data 25/25；stale=false、shaMatch=true、checkedAt 2027-01-02T08:01:02.406Z；53,371 B；sha b24fb84ad25ec134…）——passed CE-01/02/06/08/09/10/11/12/13/14；partial CE-03/04/05/07/15/16/17；blocked 0；CE-07 仍 partial（landed=true）；攻速 CE-05 仍 partial/待证；t137/t138/t139/t142/t143 与 t140/t144 均不改变 CE 17 项判定（新增测试计入 CE tests、t141 未改 combat-experience-status.mjs）；dist 16:00:30 重建 index-8pATNjAV.js。

## 5. 渲染过程与核对

- 章节文本先写入 `%TEMP%\t141-chapter.txt`，修正：`<EFFECT .../>` 示例改回尖括号并把文件路径改为 `/` 分隔；2 处裸反引号（`<EFFECT ID="TF_JUMP" ...>` 的代码样式）转义为 `\``；2 处单引号 push 行内嵌 ASCII 单引号（`jump: 'TF_JUMP'`、`6:{damage:'R_TF_DMG', die:'TF_DIE', jump:'TF_JUMP'}`）转义为 `\'`。
- 补丁（t141-patch.mjs）：§6 前插入章节+任务状态（17,067 字符）；交付行、§2、§6、CE 注记、wiring 说明替换成功；`node --check render-matrix.mjs` exit 0。
- 渲染：`node web-client/scripts/acceptance/render-matrix.mjs` exit 0（脚本内部打印 wrote … (548 lines)，以文件实测为准）。
- **矩阵 docs/test/acceptance-matrix.md（t141 标 completed 前）：mtime 2027-01-02T08:07:49.261Z（本地 16:07:49）、319,817 B（较 t131 的 293,576 B +26,241）、573 行（+106）、生成时间 08:07:42.802Z、无 NaN**；标 completed 后重渲染一次，最终数值见 append-only 证据。
- 渲染后核对 true：`## 5.5 2027-01-02 12:13 表现层反馈（音效/技能表现/打击感）`、§5.5.1–§5.5.5、AUD-BASE-01、AUD-33、CF-01/07/17/27、EFFECT **6,445**、ITEM 3,239、GROUP 64 组 / 130 ITEM、MUSIC **170**、`3,027 行 / 2,997 文件 / 290 唯一 wav`、`812 文件 / 1,102 帧 / 537 标签`、1,351、R20-F1、R20-F4、round-20、round-21、verdict=pass、t137/t140/t144/t145 状态、CE 现状（t141 核对）、partial 10/17、tests 262/262、blocked 0、405/405、422/422、266fe3c007b0、25471 B。

## 6. 备注

- round-21 verdict=pass（t144），R20-F1..F4 全部关闭；round-20 verdict=needs_revision（t140=failed）。t137–t144 状态：t140 failed；t142/t143/t144 completed；t141 completed（本任务）；**t145 in_progress（浏览器实测，不写结论）**。
- 仅改 `render-matrix.mjs`（223,910→约 254 KB）与 `docs/test/acceptance-matrix.md`（+自动 artifacts 重写）、新建本文件；未改产品源码/测试/dist/audit 脚本/其它文档；%TEMP%\t141-* 已清理。
