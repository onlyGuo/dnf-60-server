# t138 技能表现第一批 — 真实 `.ani` 夹具

来源：`game-files/ch12/Script.pvf`（2011 国服 A12），只读提取的原始二进制字节（未改写）。
提取工具：`web-client/tools/pvf_reader.py`（`PvfReader.read_bytes(path)` 原样写字节）。
解析验证：产品 `src/pvfFormat.ts` 的 `parseBinaryAni(path, bytes, diag)`。

## 文件

- `0.bin`..`46.bin`：`t138-ani-manifest.json` 逐条列出的真实 `.ani`：
  - 剑士动作：`upperslashafter` / `tripleslash1..5` / `hardattack` / `hardattackchargeafter` / `moonlightslash1,2,full`（`character/swordman/animation/`）；
  - 剑士技能特效候选：`vaneslash/upper`、`tripleslash/slash1..5`、`hardattack1/2`、`moonlightslash1/2/full`（`character/swordman/effect/animation/`）；
  - 枪手动作：`subweaponfrontrapid1/2`、`aerialknee`、`attack1`（`character/gunner/animation/`）；
  - 枪手特效：`liftshotup`、`gatling/frontrapid1a/1b`、`aerialkneekick`（`character/gunner/effect/animation/`）；
  - 其他复核用：`hardattackchargeafterdust`、`hardattackoncharge1/2`、`hardattackfullcharge1/2`、`weaponcombo/*`；
  - `46.bin` 缺失：`character/gunner/effect/animation/subweapon/gatling/gatlingup.ani`（PVF 无此路径，清单中 `missing:true`）。
- `h0.bin`..`h8.bin`：`t138-hitefx-manifest.json` 列出的 `common/hiteffect/animation/*` 候选
  （`slashsmall1/2/3`、`slashlarge1`、`criticalhit`、`hitparticle`、`knocksmall`、`magichit1`、`darkhit1`）。
- `fem0.bin`..`fem4.bin`（t143/R20-F3 新增）：`t143-fem-manifest.json` 列出的**女枪**真实 `.ani`：
  `character/gunner/atanimation/aerialknee.ani`（510ms，帧 `[150,80,80,80,120]`，548 B）、
  `subweaponfrontrapid1.ani`（400ms，6 帧）、`subweaponfrontrapid2.ani`（200ms，loop）、
  `attack1.ani`（`[100,100,10000]` 含哨兵 → 非哨兵 200ms）、`attack2.ani`（`[100,200,50,50,50,10000]`）。
  女枪目录是 `character/gunner/atanimation/`（`JOB_CONFIG[5].aniDir`；`atgunner.chr [etc motion]` 写 `ATAnimation/AerialKnee.ani`），
  与男枪 `character/gunner/animation/` 不是同一套文件；`aerialknee` 女枪 510ms vs 男枪 750ms。

## 用途

`tests/data-pvf/t138SkillPresentation.test.ts`（表断言 / 时长对照 / 产品解析无诊断）与
`tests/battle/t138SkillPresentationEngine.test.ts`（引擎级动作/特效/shake/普攻命中特效）。

注意：这些字节只用于证明「时长来自真实 `.ani` 帧 delay 累计」与「文件可被产品解析器解析」；
映射（技能 → 动作/特效）的确定度见 `src/data-pvf/skillPresentation.ts` 与 `docs/verify/t138-skill-batch1.md`。
