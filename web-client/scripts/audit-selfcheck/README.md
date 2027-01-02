# audit-selfcheck（t75 行为层全盘自检，只读）

t75 的自动扫描与行为探针。**只读**：不修改产品源码、测试、dist、Java；不改变既有门禁（`scripts/audit/scan-unverified-semantics.mjs` 由 architect/t76 负责）。

## 文件

| 文件 | 作用 |
|---|---|
| `scan-behavior-audit.mjs` | 主扫描：遍历 `analysis/pvf/{params/mob,params/skl,params/atk,scripts/skl,scripts/mob}.json`（1,135 mob / 1,351 skl / 3,570 atk），导入 `web-client/src/data-pvf/*.ts`、`src/data/*.ts` 纯函数跑量级与行为探针，扫描源码消费点（`PROVISIONAL_FALLBACKS` 直读、lineA 直读、硬编码矩形/maxHoldMs/技能倍率/子弹等），输出 JSON + Markdown 摘要 |
| `ts-resolve-hook.mjs` | Node 24 直接加载 `web-client/src` 的 `.ts` 时解析省略扩展名的相对导入（如 physicsProfile 的 `./profileData`）；仅用于本脚本 |
| `out/scan-result.json` | v2 机器可读扫描结果（完整统计 + `samples`/`behaviour`/`sourceScan`/`fallbackKeys`） |
| `out/scan-summary.md`（= `out/scan-summary-v2.md`） | v2 人类可读摘要（由脚本生成） |
| `out/scan-summary-v1-buggy.md` / `out/scan-result-v1-buggy.json` | 首轮（20:00:38）产物，保留作勘误记录；**不要引用其中 §5/§4/§7 的错误样本**（见下「v1 勘误」） |

## 复跑（在 `web-client` 目录）

```powershell
cd web-client
node --experimental-strip-types scripts/audit-selfcheck/scan-behavior-audit.mjs
# 只输出 JSON（不打印 markdown 摘要）：追加 --json-only
# 改输出目录：追加 --out <dir>
```

- **退出码**：`0` = 扫描完成并写出产物；`1` = 运行错误（未捕获异常）。本脚本不因「发现异常」返回非 0（异常在 JSON 的 findings/统计里，由 t76/test-engineer 的门禁/巡检决定 fail 策略）。
- **输入快照**：`analysis/pvf/params/*.json`（t5 导出，131MB 级）；`web-client/src/**` 当前字节（t73 后：dungeonEngine 868eee51，monsterAi 600b3c1b（20:18:59 t78/R6-04 +24 行，1013 行），combat 01915afa，pvfCatalog 5b5852ff，main a33a9d97，battleTiming ed76aff4，physicsProfile 486889e0，mobDefaults 753bb32a；见 `docs/audit/self-audit-2.json` 的 snapshot）。
- **只读保证**：`fs.mkdirSync(out)` 与 `fs.writeFileSync(out/...)` 仅写本目录 `out/`；不改其它路径。

## v1 勘误（首轮 20:00 扫描的脚本 bug，v2 已修）

1. `params/mob.json` 的 `moveSpeed`/`attackSpeed`/`width` 是**数组**（`[min,max]` / `[w,h]`）——v1 直接传入 `resolveMobDefaults`/`resolveMonsterProgression`（`typeof !== 'number'` → 缺省 300）→ 全部样本显示 69.23 px/s。v2 用 `first()` 解包后：goblin 300→69.23、flaghillgab 400→92.31、golemmaster2 1400→126（**注意 chiefmong rawMove=0 仍是 69.23：这是真实产品问题 SA2-01（mobDefaults 把 0 当缺失→300），不是脚本 bug**）。
2. `HP MAX` 在 `abilityCategory[]`（`stat='HP MAX'` 的 `multiplier`），v1 读 `o.hpMaxMultiplier=undefined` → 样本 HP/percent 相同；v2 正确取 70/900/1160 等（goblin lv1/diff0/role0：HP 141；percent-of-base 99）。
3. `.skl [cool time]/[consume mp]/[casting time]` 是原始 `scripts/skl.json` 的**顶层 kv**（`params/skl.json` 是派生结构，无这些键）→ v1 统计 n=0；v2 读 raw：cool 600 值/300 技能、mp 682 值/341 技能、cast 374 值/187 技能。
4. `[think term]` 不在 `params/mob.json`（只有 `destinationChangeTerm`）——v2 从 `scripts/mob.json` 顶层 kv 统计 n=638（min10/median500/max3000）。
5. `intentTimersRemoved` 在 v1 布尔语义写反（显示 false）→ v2 改为「代码行（排除注释/字符串）无 `advanceMonsterIntentTimers(` / `monsterChaseStep(` 调用」→ true（残留 import 行 40/47 = R5-01 dead import）。
6. `directReadsOutsideCombat` v1=1 是 `battleTiming.ts:393` 的注释行 → v2 过滤注释 → 0。
7. 探针 v1 未按引擎顺序 `m.stateMs += dtMs`（引擎 `stepMonsters:4669` 后传 `stateMs: m.stateMs - dtMs`）→ attacks/hits=0；v2 修正后 goblin hits=1、speed2000 怪 hits=4。

## 给 t76 / test-engineer 的接入说明

- 全量发现与自动规则见 `docs/audit/self-audit-2.json` 的 `findings[]`（`automatable`/`autoRule`/`severity`）与 `autoRules[]`（AR-01..AR-20）。
- 建议把 `autoRules[]` 接成 `scripts/acceptance/run-acceptance.mjs` 的 `behavior-selfcheck` 套件（独立 suite，不影响既有 15 套）；`AR-01/04/05/07/10` 为高价值 fail 规则；`AR-19/20` 为回归守卫（守住 t61/t65/t66/t73 已修项）。
- 扫描统计：mob 1,135 / skl 1,351 / atk 3,570 / 回退键 132（numeric 87 / 非数值登记 45；profileStatus verified 7 / unverified 25 / no-profile-key 100）/ 源码消费点：直读回退表 0、lineA 直读 31、applyHitboxDamage 15、maxHoldMs 字面量 14、技能倍率字面量 24、pierce 99/999 7。
