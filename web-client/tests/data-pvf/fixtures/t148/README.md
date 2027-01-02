# t148 技能表现第二批 — 真实 `.ani` 夹具

来源：`game-files/ch12/Script.pvf`（2011 国服 A12），只读提取的原始二进制字节（未改写）。
提取工具：`web-client/tools/pvf_reader.py`（`PvfReader.read_bytes(path)` 原样写字节）。
解析验证：产品 `src/pvfFormat.ts` 的 `parseBinaryAni(path, bytes, diag)`（全部无诊断）。

## 文件

`t148-ani-manifest.json` 逐条列出 49 个文件（`a00.bin`..`a48.bin`，合计 17,197 B）：

- **动作**（`character/<job>/animation/`）：
  - 剑士：`vaneslashtry` / `vaneslash`（#58）、`ghoststepslashready` / `ghoststepslashmove`（#60）、`hopsmashready` / `hopsmash`（#65）、`momentaryslash`（#9）；
  - 格斗：`crashlowkick`（#4）、`liftupper`（#5）、`closepunch`（#19）、`singlekick`（#46）、`whirlwindkick`（#58）；
  - 法师：`thrust`（#4）、`upperswing`（#12）、`swing`（#13）、`handstrike`（#14，含 10000ms 哨兵帧 → 非哨兵 620ms）；
  - 圣职：`antiairupper`（#1）、`giantswing`（#5）、`choppinghammer`（#33）、`duckingstraight`（#56）；
  - 盗贼：`flamecut`（#5）、`shuriken`（#24）、`anklecut`（#26）。
- **段特效**（`character/<job>/effect/animation/`）：`vaneslash/dust`、`vaneslash/smash`、`ghoststepslash/move`、`ghoststepslash/slash1`、
  `hopsmash/smash`、`hopsmash/sword`、`momentaryslash`、`crashlowkick/kick`、`closepunchexecute`、`singlekick`、`whirlwindkick`、
  `thrustover`、`upperswing`（法师）、`swing`（法师）、`handstrike`（法师，含 10000ms 哨兵帧 → 非哨兵 560ms）、
  `antiairupper/front`、`giantswing/finish`、`choppinghammer`（圣职）、`duckingstraight`、`flamecut`（盗贼）、`shuriken/kunai_air_none`、`anklecut/spin1`。
- **命中特效候选**（`common/hiteffect/animation/`）：`slashsmall1`、`slashsmall2`、`slashlarge1`、`magichit1`。

## 用途

`tests/data-pvf/t148SkillBatch2.test.ts`（表断言 / 真实 `.ani` 非哨兵时长对照 / 夹具可解析 / 候选统计）
与 `tests/battle/t148SkillBatch2Engine.test.ts`（真实引擎按 Z 施放 20 技能、多段切换、哨兵帧特效寿命、未映射技能去占位、预载与锚点）。

与 t138 夹具（`fixtures/t138/`，含 t143 女枪 atanimation）共用清单读取；同名路径不重复入本目录（如 `common/hiteffect/animation/slashsmall1.ani` 复用 t138）。

注意：这些字节只用于证明「时长来自真实 `.ani` 帧 delay 累计（非哨兵）」与「文件可被产品解析器解析」；
映射（技能 → 动作/特效）为命名/前缀候选推断（`certainty:'inferred'`），PC 内部映射未动态实证；候选推导工具见
`web-client/tools/derive_skill_presentation.py`，输出 `docs/verify/t148-candidates.json`，说明见 `docs/verify/t148-skill-batch2.md`。
