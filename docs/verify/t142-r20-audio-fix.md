# t142：round-20 复审修复（R20-F1/F2 音效）—— 2027-01-02

任务：t142（web-engineer-2，attempt `5e31a4b6-1ec1-4ba2-92a9-562bd736a20d`），依据 round-20 复审 `docs/review/battle-feel/round-20.md`（48,347 B，verdict=needs_revision；R20-F1/F2 medium 归本任务，R20-F3/F4 归 web-engineer-1）。写范围：`web-client/src/data-pvf/audioXml.ts`、`web-client/src/data-pvf/playerAudioTags.ts`、`web-client/src/pvfWorker.ts`（解析层需要：阻止 worker 对同名具体标签的二次随机）、`tests/data-pvf/t137Audio.test.ts`、`tests/battle/t137AudioEvents.test.ts`、新夹具 `tests/data-pvf/fixtures/t142/chiefmong.mob.txt`、`docs/verify/t137-audio-batch1.md`（更正）、本报告与门禁证据。**未改** dungeonEngine.ts/main.ts/技能表现/打击感文件、Java/PVF/矩阵/audit，**未重建 tracked dist**（仍 `index-B5s1MVga.js` 783,105 B，10:48:48）。

**结论先行**：两条 medium 已修并有关闭证据——
- **R20-F1（RANDOM 同名自引用偏斜）**：`resolveAudioTagVariant` 对**成员**（depth≥1）命中同名具体标签（effects/music）时按终态返回，不再把同名 EFFECT 当 RANDOM 展开；worker 对同名具体标签不再二次随机。修后真实 `DREAMMAN_DMG_01`（RANDOM 50/50，成员同名 01+02）4,000 次抽样 **01:1981 / 02:2019（≈50/50）**，旧实现同探针 **02:3987 / 01:13（≈99.7/0.3）**（reviewer 为 3985/15）。`chiefmong.mob [damage sound] DREAMMAN_DMG_01` → 固定 rng 0→01→`dreamman_dmg_01.wav`、0.9→02→`dreamman_dmg_02.wav`。真嵌套夹具（`R_TEST_NESTED → R_SM_ATK → SM_ATK_0x`）与 8 层防环不回归。
- **R20-F2（job6 TF_JUMP）**：真实 `audio.xml` L1547 `<EFFECT ID="TF_JUMP" FILE="sounds\char\thief\tf_jump.wav"/>` 存在；`PLAYER_AUDIO_TAGS[6]` 加回 `jump:'TF_JUMP'`，暗夜使者起跳恢复有声；测试/注释/t137 报告全部更正；全表逐项在真实 audio.xml 核对 `missing=[]`（全部为 EFFECT 或 RANDOM 组，30 项）。攻击候选 `R_TF_ATK12`/`TF_ATK12_01/02`/`TF_ATK3/4` 真实存在但语义未确认 → 仅记录，仍未接（不猜）。

---

## 1. R20-F1 关闭证据（RANDOM 同名自引用）

**真实数据（`game-files/ch12/audio.xml`，763,079 B）**：
- L11391 `EFFECT DREAMMAN_DMG_01` → `sounds/mon/actx_1/dreamman_dmg_01.wav`；L11392 `EFFECT DREAMMAN_DMG_02` → `.../dreamman_dmg_02.wav`
- L11518-11520 `RANDOM DREAMMAN_DMG_01` 成员 `{tag:'DREAMMAN_DMG_01',prob:50},{tag:'DREAMMAN_DMG_02',prob:50}`
- 全库自引用 RANDOM 组（某成员 TAG === 组 ID）仅此 1 个（`Object.entries(randomItems)` 扫描：`['DREAMMAN_DMG_01']`）；同时是 EFFECT 与 RANDOM 组名的 member 也仅此 1 个。
- 受影响调用：真实 `monster/act8/chiefmong/chiefmong.mob` 的 `[damage sound] \`DREAMMAN_DMG_01\` //20`（`[die sound]`/`[ambient sound]` 为注释行不解析；夹具 `tests/data-pvf/fixtures/t142/chiefmong.mob.txt`，7,052 B）。

**根因**：`resolveAudioTagVariant`（原 `audioXml.ts` L284-299）把选出的成员无条件继续展开；选回同名成员 `DREAMMAN_DMG_01` 时又命中 `randomItems` 再掷，直到 8 层上限才返回，几何分布 P(最终 02)=1−(0.5)^8≈99.6%。

**修法**：
1. `audioXml.ts` 新增 `hasConcreteSameName(tags, key)`（`tags.effects[key] || tags.music[key]`）；`resolveAudioTagVariant` 在**深度 > 0（成员）**且命中同名具体标签时 → `return cur` 终态（L305）。顶层请求（depth 0）仍是 RANDOM 组 → 正常按 PROB 展开（`DREAMMAN_DMG_01` 请求 → 50/50 选 01/02）。真嵌套成员（纯 RANDOM 组名、不命中具体标签）照常展开；8 层上限保留。
2. `pvfWorker.ts` `loadAudioByTagOrPath`（L1012-1017）：RANDOM 展开增加守卫 `!(audioTags.effects?.[key] || audioTags.music?.[key])`——主线程 `GameAudio.resolvePlayableTag` 已选出具体变体（`DREAMMAN_DMG_01`）再传给 worker 时，worker 不得再次随机（否则 01 再 50% 变 02 → 总分布 ≈25/75）。纯 RANDOM-only 组名（`R_SM_ATK`/`R_TF_DMG` 等无同名具体标签）仍由 worker 兜底展开。

**抽样数字（真实 audio.xml，修前/修后，同一探针）**：

| 项 | 修前 | 修后 |
|---|---|---|
| `resolveAudioTagVariant(tags,'DREAMMAN_DMG_01')` ×4000 | `{DREAMMAN_DMG_02:3987, DREAMMAN_DMG_01:13}`（≈99.7%:0.3%；reviewer 3985/15） | `{DREAMMAN_DMG_02:2019, DREAMMAN_DMG_01:1981}`（≈50.5%:49.5%） |
| 固定 rng 0 / 0.49999 / 0.5 / 0.99999 | （选回自身重掷） | `01 / 01 / 02 / 02` |
| `R_SM_ATK` ×6000（普通 RANDOM 回归） | — | `SM_ATK_01:1930 / 02:2035 / 03:2035`（≈33/33/34） |
| 夹具 `R_TEST_NESTED`（rng 0 / 0.99） | — | `SM_ATK_01 / SM_ATK_03`（仍展开） |
| 纯循环 RANDOM（`R_A→R_B→R_A`，无具体标签） | — | 返回 `R_A`（8 层上限终止，不无限循环） |
| `chiefmong.mob` damageSound（rng 0 / 0.9） | — | `DREAMMAN_DMG_01 → dreamman_dmg_01.wav` / `DREAMMAN_DMG_02 → dreamman_dmg_02.wav` |

**测试**（`tests/data-pvf/t137Audio.test.ts` 追加）：`T142-R20-F1-DREAMMAN`（真实 audio.xml：EFFECT/RANDOM 结构、全库仅一组自引用、固定 rng 边界、4000 次 01/02 各在 1600–2400、R_SM_ATK 6000 次仍三档、真嵌套/防环回归、源码锚点）、`T142-R20-F1-CHIEFMONG`（真实 chiefmong.mob fixture：`damageSound=DREAMMAN_DMG_01`、die/ambient 注释不解析、rng 两边界→两 wav、400 次两变体均出现）。

**t137 报告更正**（`docs/verify/t137-audio-batch1.md`）：§1 原「1 处引用自身（非真嵌套）」改为实际语义与后果（自引用+同名 EFFECT；旧实现在成员侧继续展开 → 99.7% 偏 02；影响 chiefmong damageSound；t142 已修，抽样 01:1981/02:2019）；报告开头加 t142 更正指引。

---

## 2. R20-F2 关闭证据（job6 TF_JUMP + 全表核对）

- 真实 `audio.xml` L1547 `<EFFECT ID="TF_JUMP" FILE="sounds\char\thief\tf_jump.wav"/>` 存在（本次独立复核：`p.effects['TF_JUMP']==='sounds/char/thief/tf_jump.wav'`，属 `sounds\char\thief\` = 暗夜使者 job 6）。
- 修：`playerAudioTags.ts` 文件头注释（L18-25 更正「无 TF_JUMP」为事实错误；记录攻击候选）与 L56-57：`6: { damage: 'R_TF_DMG', die: 'TF_DIE', jump: 'TF_JUMP' }`。
- 测试更正：
  - `t137Audio.test.ts` `T137-PLAYER-TAGS`：原 `pickPlayerAudioTag(6,'jump') === ''` → `'TF_JUMP'`（附 R20-F2 说明）；新增 `attack` 仍 `''` 断言（候选未接）。
  - `t137AudioEvents.test.ts` `T137-PLAYER-JUMP`：原 job6「无标签不播 / 无 JUMP」→ 现在 `stepDungeon(KeyC)` 后 `sfxCalls` 含 `TF_JUMP`。
  - `t137Audio.test.ts` `T137-SOURCE`：worker 旧 `if (audioTags.randomItems…` 断言同步为多行守卫形态（`audioTags.randomItems?.[key]?.length || audioTags.random[key]?.length` + `!(audioTags.effects?.[key] \|\| audioTags.music?.[key])`）。
- 新增 `T142-R20-F2-TAGS`（真实 audio.xml）：TF_JUMP 存在且属 thief；`pickPlayerAudioTag(6,'jump')==='TF_JUMP'`；**全表逐项**（`PLAYER_AUDIO_TAGS` 所有 job/event/数组项，共 **30 项**）在真实 audio.xml 存在 → `missing=[]`，且每项都是 EFFECT 或 RANDOM 组（非 GROUP/AMBIENT/未知）；攻击候选仅记录未接（`R_TF_ATK12` 成员 `TF_ATK12_01/02`、`TF_ATK12_01/02`、`TF_ATK3/4` 存在；`pickPlayerAudioTag(6,'attack')===''`）。
- t137 报告更正：§2 表 job 6 行（`—（无 TF_JUMP）` → `**TF_JUMP**` + 攻击候选说明）；§6 #7 改为「job 2/5/6/7 均无 R_XX_ATK 挥砍组；job 6 TF_JUMP 真实存在已加回；攻击候选 R_TF_ATK12/TF_ATK* 等仅记录未接」；§5 测试列表同步（t137Audio 7→10、battle T137-PLAYER-JUMP job6 说明）。

**全表复核 job 2/5/7（reviewer 只点 job 6）**：逐项查真实 audio.xml——
- **job 2 神枪手（GN）**：无 `R_GN_ATK`/`GN_*ATK` 挥砍组；`GN_JUMP`/`R_GN_DMG`/`R_GN_DIE` 存在（映射正确）；无其它可确认的挥砍事件标签 → 无误判缺失。
- **job 5 女枪手（FG）**：无 `R_FG_ATK`/`FG_*ATK`；仅有 `R_FG_HIT`（成员 `FG_HIT_01/02`，HIT 命名，**是否普攻挥砍音未证** → 未接、记录）；`FG_JUMP`/`R_FG_DMG`/`R_FG_DIE` 存在（映射正确）。
- **job 7 男格斗家（MF）**：无 `R_MF_ATK*` 随机组；有 `MF_1ATK..4ATK`、`MF_DASHATK`、`MF_JUMPATK` 等具体 EFFECT（**是否普攻挥砍音未证** → 未接、记录）；`MF_JUMP`/`R_MF_DMG`/`MF_DIE` 存在（映射正确）。
- **job 6 暗夜使者（TF）**：现 `TF_JUMP`/`R_TF_DMG`/`TF_DIE` 均存在；攻击候选 `R_TF_ATK12`（RANDOM→`TF_ATK12_01/02` 各 50）、`TF_ATK12_01/02`、`TF_ATK3`、`TF_ATK4`、`TF_DASHATK`、`TF_JUMPATK` 等真实存在（`sounds\char\thief\`）→ 语义（是否普攻挥砍音）未确认，**仍不接**，记录于 `playerAudioTags.ts` 文件头与本报告。
- 结论：除 job 6 的 `TF_JUMP`（已修）外，无其它被误判缺失的已映射标签；`R_GN_ATK/R_FG_ATK/R_MF_ATK` 确实不存在（未被误报为缺失）。

---

## 3. 改动文件（t142）

| 文件 | 改动 |
|---|---|
| `web-client/src/data-pvf/audioXml.ts` | 增 `hasConcreteSameName`（L280-283）；`resolveAudioTagVariant` 成员（depth>0）命中同名具体标签 → 终态（L305）；doc 更新（L284-299 说明 R20-F1） |
| `web-client/src/pvfWorker.ts` | `loadAudioByTagOrPath` RANDOM 展开加 `!(audioTags.effects?.[key] \|\| audioTags.music?.[key])` 守卫（L1012-1017） |
| `web-client/src/data-pvf/playerAudioTags.ts` | job6 加 `jump:'TF_JUMP'`（L56-57）；文件头注释更正/攻击候选记录（L18-25、L32） |
| `web-client/tests/data-pvf/t137Audio.test.ts` | `T137-PLAYER-TAGS` job6 断言改正、`T137-SOURCE` worker 断言更新、追加 `T142-R20-F1-DREAMMAN`/`T142-R20-F1-CHIEFMONG`/`T142-R20-F2-TAGS`（7→10 项） |
| `web-client/tests/battle/t137AudioEvents.test.ts` | `T137-PLAYER-JUMP` job6 段改为播 `TF_JUMP`（R20-F2） |
| `web-client/tests/data-pvf/fixtures/t142/chiefmong.mob.txt`（新，7,052 B） | 真实 `monster/act8/chiefmong/chiefmong.mob` 文本（damageSound=`DREAMMAN_DMG_01`） |
| `docs/verify/t137-audio-batch1.md` | §1 自引用语义/后果更正；§2 job6 行；§5 测试计数/用例；§6 #7；开头 t142 更正指引（t142 后 21,202 B） |
| `docs/verify/t142-r20-audio-fix.md`（本报告） | — |
| `docs/verify/t142-gate.json`、`t142-behavior-drift.json` | t142 门禁证据 |

未改 Java/PVF/矩阵/`scripts/acceptance`/audit；未重建 tracked dist（`dist/assets/index-B5s1MVga.js` 783,105 B 10:48:48 不变）。

---

## 4. 测试与验证（最终代码）

- `npx tsc --noEmit` → exit 0
- `node --test tests/data-pvf/t137Audio.test.ts` → **10/10**（原 7 + t142 3）
- `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t137AudioEvents.test.ts` → **12/12**
- 全量回归：`tests/data-pvf/*.test.ts` → **200/200**（原 197 + t142 3）；`tests/battle/*.test.ts` → **226/226**（t143 并行后实际；本任务未新增 battle 用例，仅改 T137-PLAYER-JUMP 断言）；`tests/physics` 52/52、`tests/acceptance` 41/41、`tests-protocol` 72/72、`tests-protocol-ui` 32/32、`tests-integration` 11/11。
- 自检 21/21：`t66-p1-engine.test.ts` 9/9 + `t137AudioEvents.test.ts` 12/12 = 21。
- `tests/baseline` 13/14（`dist-consistency` 预期失败：tracked dist 未重建）。
- 门禁（仓库根）：`scan-unverified-semantics` exit 0，summary `{blockers:0,warnings:0,infos:50,consumedSemantics:108,fallbacks:132,fallbackConsumed:40,codeMagic:929,commentMagic:478,ignoredHits:483}`，coverage 78/14/64（本轮未新增 src 文件；`audioXml.ts`/`playerAudioTags.ts` 原已在 missing 名单）；`--strict` exit 0；`scan-behavior-drift` exit 0 `{0,0,0,models:4}`；`--strict` exit 0；`--demo t48` exit 2。证据 `docs/verify/t142-gate.json`（705,720 B）、`t142-behavior-drift.json`（3,181,876 B）。

---

## 5. 遗留

1. **攻击候选未接（不猜）**：job 6 `R_TF_ATK12`/`TF_ATK12_01/02`/`TF_ATK3/4`/`TF_DASHATK`、job 5 `R_FG_HIT`/`FG_HIT_*`、job 7 `MF_1ATK..4ATK`/`MF_DASHATK` 等真实存在，但「是否为普攻挥砍起手音」缺 PC 证据（t132 调用点未定位）→ 仍不接，`pickPlayerAudioTag(job,'attack')` 对 2/5/6/7 仍为 `''`。需 PC 录屏/反编译定位后另批接入。
2. **worker 兜底降级路径**：`loadAudioByTagOrPath` 对同名具体标签（`DREAMMAN_DMG_01`）不再随机。正式路径（`GameAudio.resolvePlayableTag` → 主线程 `resourceManager.resolveAudioTagVariant`）已按 50/50 解析，worker 只接收具体变体；若某调用方绕过主线程直接向 worker 传 `DREAMMAN_DMG_01`（无主线程 audioTags 的降级场景），将固定播 01 的 wav 而非随机。可接受（不会静默、不偏到 02），如需也可在 worker 侧携带「已解析」标志（未做，超出本轮范围）。
3. **`audioTagKind(tags,'DREAMMAN_DMG_01')` 仍返回 `'random'`**（同名 RANDOM 优先；仅诊断/BGM 选择用，`pickBgmTagFromMapSounds` 只看 `music`，不受影响）。
4. **未浏览器实听**：抽样/路径为纯函数与真实数据断言；`/webplay/` 实际出声需 captain 重建 dist 后实听确认（tracked dist 未重建；`index-B5s1MVga.js` 仍是 10:48:48）。
5. **round-20 其它低优先观察未动**（不属于 R20-F1/F2，且部分文件不在本任务写范围）：foreman 夹具 `\r\r\n` 行尾（4,484 B vs 真实 4,361 B，语义相同——本轮新夹具 `chiefmong.mob.txt` 用 `newline=''` 写 CP949→UTF-8 原样，7,052 B 与真实文本一致）；全库 61/1,369 `.mob` 音效标签在 audio.xml 不存在（数据本身缺失，引擎不猜、每标签一次告警；未登记全量清单）；`t137-audio-batch1.md` 的 §5 历史计数（t137 时点 208/190）已在头部注明为历史快照。
6. **t137 报告 §5 历史回归计数（battle 208 / data-pvf 190）**保留为 t137 时点快照并加说明；最终套件计数以本报告 §4 为准。
7. **tracked dist 未重建**（captain 统一重建后再转 acceptance）。

---

## 6. 复审记录

（待 reviewer 复审后追加。）
