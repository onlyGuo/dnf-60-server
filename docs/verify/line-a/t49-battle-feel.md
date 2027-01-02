# t49 战斗体验（引擎侧）验证记录

- 任务：t49（attempt `5bc401ad-c188-43bd-8032-bc5a346ee55c`），web-engineer-1
- 时间：2027-01-01
- 实现说明：`docs/impl/battle-feel.md`；线 A 追加：`docs/impl/line-a-physics.md` §14
- 改动文件：`web-client/src/dungeonEngine.ts`、`web-client/src/main.ts`、`web-client/src/data/battleTiming.ts`（新）、`web-client/tests/battle/battle-feel.test.ts`（新）、`web-client/dist/**`（`npm run build` 重写）、`docs/impl/battle-feel.md`（新）、`docs/impl/line-a-physics.md`、本文件
- 未改：`src/data-pvf/**`、`pvfCatalog.ts`、`pvfFormat.ts`、`a12Client.ts`、`input.ts`、`tests/acceptance/**`、`scripts/acceptance/**`、`tests/physics/**`、Go/wasm

## 命令与结果（cwd = `web-client`，除标注外）

| 命令 | 结果 |
|---|---|
| `npx tsc --noEmit` | exit 0 |
| `npm run build` | exit 0；dist 重建（`assets/index-CfHpdnGQ.js`、`assets/index-CoKsg9pB.css`、`assets/pvfWorker-MReVFexR.js`、`wasm/core.wasm`） |
| `npm run test:wasm` | PASS 5 files / 1140 frames / 0 diff / 100% bit-exact vs native |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/physics.test.ts tests/physics/wasm-crosscheck.test.ts` | 33/33 pass |
| `node --test tests/baseline/golden-fixtures.test.mjs tests/baseline/wasm-golden.test.mjs tests/baseline/dist-consistency.test.mjs` | 14/14 pass |
| `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts` | 12/12 pass |
| `node --test tests/data-pvf/*.test.ts` | 89/89 pass |
| `node scripts/acceptance/run-acceptance.mjs` | **ACCEPTANCE PASSED: suites 15/15, tests 281/281, failed=0, skipped=0**（含 tsc、tests/acceptance 41/41、physics 33/33、data-pvf 89/89、protocol 61/61、protocol-ui 32/32、tests-integration 11/11、baseline 14/14、test:wasm、d1-status、room02-status、combat-experience-status、check-map、wiring-audit、vite build 临时 outDir） |

## 说明

- 运行中一度出现 `tests-integration/dungeon-revisit.test.ts:237` 期望 500 实际 300：根因是旧集成测试桩的 `pvfMonsters` 元素没有 `spawnIndex` 字段，按 `.map` 行号 find 落空。已用 `spawnOf(p, idx)` 兼容：有 `spawnIndex` 按行号（真实数据），没有则按数组下标（旧桩）；重跑 11/11 通过。**未改** `tests-integration/**`。
- 本次未改 Go/wasm，`test:wasm` 5 files/1140 frames 0 diff 证明内核未变。
- provisional 告警全部经 `warnOnce` 去重输出（同 key 仅一次），登记见 `docs/impl/battle-feel.md` §9。