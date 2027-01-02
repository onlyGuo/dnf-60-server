# t143：round-20 复审修复 —— R20-F3 女枪 BBQ #14 用女枪 atanimation 510ms + R20-F4 受击闪白 sprite 补 flipV（2027-01-02）

任务：t143（web-engineer-1，attempt `b9115274-afb6-4fb4-88fd-18682a48c2ba`）。依据：`docs/review/battle-feel/round-20.md`（verdict=needs_revision；R20-F3 medium、R20-F4 low）。
范围：只改 `web-client/src/data-pvf/skillPresentation.ts`、`web-client/src/dungeonEngine.ts`（闪白 sprite 的 flipV + 必要注释）、`tests/data-pvf/t138SkillPresentation.test.ts`、`tests/battle/t138SkillPresentationEngine.test.ts`、`tests/battle/t139ImpactBatch1.test.ts`、`tests/data-pvf/fixtures/t138/`（女枪 atanimation 夹具）、`docs/verify/t138-skill-batch1.md`；**未改** `audioXml.ts` / `playerAudioTags.ts`（web-engineer-2 并行 t142）、未改 `pvfCatalog.ts`（无需：`skillPresentationPreloadAnis()` 遍历表自动带出女枪路径，`preloadEffectAnis` 合并在 t138 已有）、不改 Java/PVF/dist/audit。

**结论先行**：
1. **R20-F3 关闭**：`SKILL_PRESENTATION` 新增 `'5:14'`（女枪 BBQ，`character/gunner/atanimation/aerialknee.ani`，`fallbackMs:[510]`，`certainty:'data'`）；`lookupSkillPresentation(5,14)` 返回女枪条目（510ms/atanimation），不再回退男枪 `2:14`（750ms/animation）；`lookupSkillPresentation(2,14)` 仍男枪 750ms。预载自动含女枪路径。真实引擎实测 job 5 #14 `maxHoldMs=510`、job 2 #14 `maxHoldMs=750`。
2. **R20-F4 关闭**：`dungeonEngine.ts` 受击闪白 sprite 的 `drawSprite` 调用末尾补第 16 参 `f.flipV`（现 L6853）；新增 `T139-HITFLASH-SPRITE-FLIPV` 用 sprite 生产路径断言 `drawSprite` 第 15 参=`Additive`、第 16 参=帧 `flipV`（true/false 两向）。
3. **可选 low 顺手完成**：`T138-MOONLIGHT-0x0F` 的同义反复断言改成显式真值（帧数×0 期望数组 + 真实框几何值）；`T139-HITFLASH-RENDER` 补生产 sprite（非矩形回退）路径参数断言。
4. **t138 报告更正**：开头加 t143 更正注记；结论第 3 条、改动表、表键/回退说明、#14 表行（拆男枪/女枪两行）、确定度、测试要点、遗留第 6 条均已更正；文末追加「t143 更正记录」。

---

## 1. R20-F3 —— 女枪 BBQ #14 时长（medium）

### 1.1 真实数据（只读 PVF；产品 `parseBinaryAni` + `aniActionDurationMs`）

| 文件 | 字节 | 帧 delay | 非哨兵累计 | 说明 |
|---|---|---|---|---|
| `character/gunner/atanimation/aerialknee.ani`（**女枪**） | 548 | `[150,80,80,80,120]`（5 帧） | **510ms** | `atgunner.chr [etc motion] ATAnimation/AerialKnee.ani` → `JOB_CONFIG[5].aniDir='character/gunner/atanimation'`（`pvfCatalog.ts` L646） |
| `character/gunner/animation/aerialknee.ani`（**男枪**） | 490 | `[250,80,300,70,50]`（5 帧） | **750ms** | `gunner.chr [etc motion] Animation/AerialKnee.ani` |
| `character/gunner/atanimation/subweaponfrontrapid1.ani`（女枪 #12） | 354 | `[50,50,100,100,50,50]`（6 帧） | **400ms** | 与男枪表 `2:12` 的第 1 段 400ms 一致（男枪为 5 帧 `[100,100,100,50,50]`，总长同） |
| `character/gunner/atanimation/subweaponfrontrapid2.ani`（女枪 #12） | 165 | `[100,100]`（2 帧，loop） | **200ms** | 与男枪 200ms 一致 |
| `character/gunner/atanimation/attack1.ani`（女枪 #47） | 262 | `[100,100,10000]`（3 帧；10000 哨兵） | **200ms**（total 10200） | 与男枪 `attack1.ani` 非哨兵 200ms 一致 |
| `character/gunner/atanimation/attack2.ani`（女枪，参考） | 406 | `[100,200,50,50,50,10000]`（6 帧） | 450ms（非哨兵） | 仅作目录核对，未入表 |
| `character/gunner/atanimation/aerialkneekick.ani` | — | — | — | PVF 中该路径不存在（`aerialkneekick.ani` 仍走既有 `character/gunner/effect/animation/aerialkneekick.ani`，本批不改特效） |

说明：
- 女枪与男枪是两套 `.ani`（目录/字节/帧均不同）：女枪 aerialknee 510ms、男枪 750ms；#12/#47 时长相同（400/200、200），**只有 #14 原先不一致**（t138 `lookupSkillPresentation(5,14)` 回退 `2:14` → 750ms，女枪实际 510ms，多 240ms 空窗）。
- #12 的 `maxHoldMs` 仍读 `.skl [level info]` 第 2 列（`skill/atgunner/gatling.skl` 同样是 2000；reviewer 已核）；因 #12/#47 无独立 `5:*` 条目，`lookupSkillPresentation(5,12)`/`(5,47)` 仍回退男枪表，时长与女枪真实动画一致，已补数据断言。

### 1.2 修法（选「表加 `'5:14'`」）

**选表加条目而非按 rig.layerDir 动态派生**：表现表是纯数据（无 rig 依赖、可被数据表测试直接对照真实 `.ani` 字节），与 t138 已有「job 5 有独立条目则先取」的 `lookupSkillPresentation` 逻辑一致；且女枪 #14 的源文件路径（`atgunner.chr` → `ATAnimation/`）可与男枪条目分开记录，确定度均为 `data`。若按 layerDir 动态派生需把 `lookupSkillPresentation` 传入 rig，改动面更大、表不再自描述。

改动（`web-client/src/data-pvf/skillPresentation.ts`）：
- 表新增 `'5:14'` 条目（L149-162）：`job:5`、`skillId:14`、`name:'BBQ'`、`motions:['aerialknee']`、`motionAnis:['character/gunner/atanimation/aerialknee.ani']`、`segmentFx:[null]`、`fallbackMs:[510]`、`certainty:'data'`；`source` 记 `atgunner.chr [etc motion] ATAnimation/AerialKnee.ani（atanimation 目录）；真实 .ani 5 帧 [150,80,80,80,120]=510ms（548B）`。
- `lookupSkillPresentation` 注释更新：先精确键（`'5:14'` 独立 510ms）；`job===5` 仅在无独立条目时回退 `2:*`（#12/#47）。
- 未改引擎：`castPlayerSkill` 的 #14 分支 `bbqHoldMs = this.skillPresentationDurationMs(pres, 0) ?? 750` 现在拿到女枪 `pres`，`motionAnis[0]` 为 atanimation 路径；`res.getCachedAni` 有缓存时取真实 `.ani` 510ms，未缓存时用同值 `fallbackMs` 510。`pMotion='aerialknee'` 经 rig body `layerDir`（女枪真实为 `character/gunner/atanimation`）绘制。
- 预载：`skillPresentationPreloadAnis()` 遍历 `SKILL_PRESENTATION` 所有 `motionAnis`（L181-190），自动包含 `character/gunner/atanimation/aerialknee.ani`；`preloadResultSprites` 已 `[...GUNNER_COMBAT_ANIS, ...skillPresentationPreloadAnis()]`（无需改 `pvfCatalog.ts`）。
- 夹具（`tests/data-pvf/fixtures/t138/`）：新增 `fem0.bin`（atanimation/aerialknee，548B）、`fem1.bin`（subweaponfrontrapid1，354B）、`fem2.bin`（subweaponfrontrapid2，165B）、`fem3.bin`（attack1，262B）、`fem4.bin`（attack2，406B）+ `t143-fem-manifest.json`（真实 PVF 原字节；产品解析全部无诊断）；`README.md` 已补女枪目录说明。

### 1.3 测试证据（真实引擎；harness 改真实 layerDir）

- `tests/data-pvf/t138SkillPresentation.test.ts` 的 `T138-TABLE-GUNNER` 增补：
  - `SKILL_PRESENTATION['5:14']`：`motionAnis=['character/gunner/atanimation/aerialknee.ani']`、`fallbackMs=[510]`、`certainty:'data'`；真实夹具帧 `[150,80,80,80,120]`、`durOf(...)=510`；
  - `durOf('character/gunner/animation/aerialknee.ani')=750`；`lookupSkillPresentation(5,14) === '5:14'` 且 `!== '2:14'`；`lookupSkillPresentation(2,14) === '2:14'`（路径 `character/gunner/animation/aerialknee.ani`）；
  - 女枪 #12/#47 回退一致性：`lookupSkillPresentation(5,12)===e12`、`(5,47)===e47`，并断言女枪真实 atanimation：`subweaponfrontrapid1=400`、`subweaponfrontrapid2=200`、`attack1` total 10200/非哨兵 200。
  - `T138-PRELOAD` 关键路径新增 `'character/gunner/atanimation/aerialknee.ani'`（且该路径在夹具 manifest 中、可解析无诊断）。
- `tests/battle/t138SkillPresentationEngine.test.ts`：
  - harness 改为按职业真实目录：`gunnerDir = selfJob === 5 ? 'character/gunner/atanimation' : 'character/gunner/animation'`，`rig.layers[0].layerDir` 与 `layerAnis` 均用该目录（**job 5 不再用男枪层掩盖**）；测试前置断言 `layerDir==='character/gunner/atanimation'`。
  - `T138-ENGINE-GUNNER-DURATION` 新增：真实 `stepDungeon(KeyZ)` 施放女枪 #14 → `activeAction.kind==='bbq'`、`maxHoldMs===510`、`pMotion==='aerialknee'`、`overAnis` 保持 `aerialkneekick.ani`；同一测试保留男枪 #14 `maxHoldMs===750`。
  - 同测试新增女枪 #12（`.skl` 行 2000 → `maxHoldMs===2000`）与女枪 #47（`attack1` 非哨兵 → `maxHoldMs===200`）一致性断言。
  - `T138-ENGINE-PRELOAD` 预载断言新增女枪 `character/gunner/atanimation/aerialknee.ani`。
- 实测结果：`t138` data-pvf **7/7**、`t138` engine + `t139` 合计 **18/18**（6 + 12）通过；tsc exit 0。

---

## 2. R20-F4 —— 受击闪白 sprite 漏传 `f.flipV`（low）

### 2.1 传参位置核实

- `drawSprite` 签名（`web-client/src/glRenderer.ts` L257 起）：
  `drawSprite(gpu, sx, sy, sw, sh, dx, dy, dw, dh, flipX=false, r=1, g=1, b=1, a=1, blend=BlendMode.Normal, flipY=false)` —— 共 16 个形参，**第 16 参 `flipY` 即帧的垂直翻转**（`BlendMode` 枚举 `Normal=0, Additive=1`）。
- 本体对照：`pvfCatalog.ts` L2291 `drawAniAt` 末尾 `..., blend, f.flipV)`（已传）；`dungeonEngine.ts` 闪白旋转分支 L6846 `f.flipH, f.flipV, 1, 1, 1, fa, BlendMode.Additive`（已传）；仅**非旋转 sprite 分支**漏传。
- 修复：`web-client/src/dungeonEngine.ts` 现 L6853：
  `r.drawSprite(spr.gpu, spr.sx, spr.sy, spr.w, spr.h, dx, dy, spr.w, spr.h, effFlipX, 1, 1, 1, fa, BlendMode.Additive, f.flipV)`
  （原调用末尾 `BlendMode.Additive)` → `BlendMode.Additive, f.flipV)`；并在上方补注释说明与本体/旋转分支一致）。仅视觉叠加，无逻辑/判定改动。
- 注：t138 夹具 46 个 `.ani` 共 278 帧 `flipV` 全 0（reviewer 观察），故该 bug 当前素材下不显；全库 `.ani` 未统计，修后对 `flipV=true` 帧生效。

### 2.2 测试证据

- `tests/battle/t139ImpactBatch1.test.ts`：
  - 源码锚点（L84）更新为带 `, f.flipV` 的完整调用；`T139-HITFLASH-RENDER`（矩形回退路径）保持通过。
  - 新增 `T139-HITFLASH-SPRITE-FLIPV（t143）`：`makeSpriteFlashProbe(flipV)` 给 `res` 提供 `getCachedAni`/`ensureImg` 与 1 帧带 `flipV` 的 damage `.ani`（无旋转/无缩放），记录 `renderer.drawSprite` 参数；断言：
    - hit@0 命中态走 sprite 闪白叠加（`sprites.length===1`，非矩形回退、非 `drawSpriteRotated`）；
    - 参数 `[9]=effFlipX=false`、`[10..12]=1,1,1`、`[13]≈0.6`、`[14]=1`（`BlendMode.Additive`）、`[15]===flipV`（`true`/`false` 两向）；
    - 该测试不新造 `.ani` 夹具（复用最小内联 ani + 记录器）。
- 结果：t139 **12/12** 通过（原 11 + 新增 1）。

---

## 3. 可选 low（顺手完成）

- `T138-MOONLIGHT-0x0F`：原「上挑/三段斩/鬼斩动作无 0x0F 框」断言是同义反复（比较同一表达式）。已改为显式期望数组（每个动作帧数 × 0：upperslashafter 5、tripleslash1..5 各 5、hardattack 18、hardattackchargeafter 11）；并增加真实框几何真值：`moonlightslash1` 帧 2 `{x:-2,y:-15,z:25,w:170,h:30,d:120}`、`moonlightslashfull` 帧 1 `{x:-81,y:-30,z:0,w:237,h:60,d:174}`（产品解析实测）。
- `T139-HITFLASH-RENDER` 的补充（生产 sprite 路径）见 §2.2。
- `61/1,369 mob 音效标签在 audio.xml 不存在（4.5%）` 属音频侧已知遗留（web-engineer-2 并行 t142 / audio 范围，未改 `audioXml.ts`/`playerAudioTags.ts`，不在本任务改标签映射）；`foreman` 夹具行尾 `\r\r\n` 归测试夹具/并行任务，未动。

---

## 4. 改动文件

| 文件 | 改动 |
|---|---|
| `web-client/src/data-pvf/skillPresentation.ts` | 新增 `'5:14'`（女枪 BBQ，atanimation 路径、`fallbackMs:[510]`、`certainty:'data'`）；`lookupSkillPresentation` 注释更新（先精确键，女枪无独立条目才回退）。7 → 8 个表键。 |
| `web-client/src/dungeonEngine.ts` | 闪白 sprite `drawSprite` 调用末尾补 `, f.flipV`（现 L6853）+ 注释；无其它逻辑改动。 |
| `web-client/tests/data-pvf/t138SkillPresentation.test.ts` | 读 `t143-fem-manifest.json`；`T138-TABLE-GUNNER` 加女枪 5:14 / 男枪 2:14 / 女枪 #12/#47 一致性断言；`T138-PRELOAD` 加 atanimation 路径；`T138-MOONLIGHT-0x0F` 改有实义断言。 |
| `web-client/tests/battle/t138SkillPresentationEngine.test.ts` | 加载女枪夹具；harness `gunnerDir` 按职业真实 layerDir；新增女枪 #14=510、女枪 #12/#47 一致性、预载 atanimation 断言。 |
| `web-client/tests/battle/t139ImpactBatch1.test.ts` | 更新闪白源码锚点（含 `f.flipV`）；新增 `T139-HITFLASH-SPRITE-FLIPV` 生产 sprite 路径 additive + flipV 断言。 |
| `web-client/tests/data-pvf/fixtures/t138/fem0.bin..fem4.bin`、`t143-fem-manifest.json`、`README.md` | 新增女枪 atanimation 真实 `.ani` 夹具（5 文件 1,735 B）+ 清单 + README 说明。 |
| `docs/verify/t138-skill-batch1.md` | 更正女枪 #14 表/时长/映射/确定度/测试要点/遗留；加 t143 更正注记与文末更正记录。 |
| `docs/verify/t143-r20-skill-fix.md` | 本报告。 |

未改：`pvfCatalog.ts`（预载无需改；`atanimation` 已由表带出）、`audioXml.ts`、`playerAudioTags.ts`、Java、PVF、矩阵、audit 脚本、tracked `dist`。

---

## 5. 验证与计数（2027-01-02 实测，t142 并行后）

| 命令（cwd 默认 `web-client`） | 结果 |
|---|---|
| `npx tsc --noEmit` | **exit 0**（无输出错误） |
| `node --experimental-transform-types --test tests/data-pvf/t138SkillPresentation.test.ts` | **7/7** 通过 |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t138SkillPresentationEngine.test.ts tests/battle/t139ImpactBatch1.test.ts` | **18/18** 通过（6 + 12；t139 原 11 + 新增 1） |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts` | **226/226** 通过（t142 并行后实际计数） |
| `node --experimental-transform-types --test tests/data-pvf/*.test.ts` | **200/200** 通过 |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/*.test.ts` | **52/52** |
| `node --experimental-transform-types --import ./tests/acceptance/ts-resolve-hook.mjs --test tests/acceptance/*.test.ts` | **41/41** |
| `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test tests-protocol/*.test.ts` | **72/72** |
| `node --experimental-transform-types --import ./tests-protocol-ui/ts-resolve-hook.mjs --test tests-protocol-ui/*.test.ts` | **32/32** |
| `node --experimental-transform-types --import ./tests-integration/ts-resolve-hook.mjs --test tests-integration/*.test.ts` | **11/11** |
| `node --test tests/baseline/*.test.mjs` | **13/14**（仅 `dist-consistency` 预期失败：tracked dist 未重建） |

**门禁（cwd = 仓库根）**：

| 命令 | 结果 |
|---|---|
| `node web-client/scripts/audit/scan-unverified-semantics.mjs --out "$env:TEMP\\t143-gate-default.json" --quiet` | exit 0；blockers 0 / warnings 0 / infos 50；`consumedSemantics 108 / fallbacks 132 / fallbackConsumed 40 / codeMagic 929 / commentMagic 478 / ignoredHits 483`；coverage `discovered 78 / scanned 14 / missing 64` |
| 同上 `+ --strict` | exit 0（同 0/0/50） |
| `node web-client/scripts/audit/scan-behavior-drift.mjs --out "$env:TEMP\\t143-drift-default.json" --quiet` | exit 0；blockers 0 / warnings 0 / infos 0 / models 4 |
| 同上 `+ --strict` | exit 0（同 0/0/0/4） |

说明：本轮 `codeMagic 929 / commentMagic 478 / ignoredHits 483` 与 t138 时记录的 `922 / 462 / 482` 有差异（期间有并行任务 t142 的源码/测试改动，以及本轮新增的 `5:14` 数据条目与夹具断言）；**blockers / warnings 仍为 0**，无新增阻断；`t143` 新改动未新增门禁规则/脚本修改。`skillPresentation.ts` 仍在 coverage `missing`（未改 audit 扫描清单，按约束）。

**tracked dist 未变**：`web-client/dist/assets/index-B5s1MVga.js` = 783,105 B、2027-01-02 10:48:48、sha256 `9DECF873412928488EB3BB66B61DE458F277DA895AD8313A94805D38921E86D2`（与 t138 交付时一致）。

---

## 6. 遗留 / 观察（如实）

1. **女枪 #12/#47 仍回退男枪表**：时长已核对一致（女枪 atanimation 真实 400/200ms、attack1 非哨兵 200ms），但表中 `2:12`/`2:47` 的 `motionAnis` 是男枪 `animation/` 路径，女枪实际绘制走 rig.layerDir（`atanimation/`，`ensurePaperdollMotion` 按层目录）。若未来 PC 实测显示女枪 #12/#47 动作路径需独立表现（如帧数不同：女枪 subweaponfrontrapid1 6 帧 vs 男枪 5 帧，总长同 400），可按 `5:14` 的方式加独立 `5:12`/`5:47` 条目；本批时长无差，故不改。
2. **BBQ 的 draw 300ms / loop 1020ms 结束阈值** 仍是 t138 遗留硬编码，未随 `maxHoldMs`（男枪 750/女枪 510）数据化（避免改变手感/时序，待 PC 实证）。
3. **`aerialkneekick.ani` 不在女枪 atanimation 目录**（PVF 无 `character/gunner/atanimation/aerialkneekick.ani`）；#14 `overAnis` 仍为既有 `character/gunner/effect/animation/aerialkneekick.ani`（特效侧，非动作目录），未改。
4. **flipV**：t138 夹具 278 帧 flipV 全 0，修复当前素材下不显；全库 `.ani` 帧 flipV 分布未统计；本次仅按 R20-F4 修 drawSprite 传参并可测。
5. **`61/1,369 mob 音效标签在 audio.xml 不存在（4.5%）`**：音频侧已知遗留（t142/web-engineer-2 范围；本任务未改标签映射/audioXml/playerAudioTags）。
6. **`foreman` 夹具行尾 `\r\r\n`**：测试夹具/并行任务范围，未动。
7. 未重建 tracked dist（`dist-consistency` baseline 仍预期失败）；未改 audit 脚本（`skillPresentation.ts` 仍 coverage `missing`）。
