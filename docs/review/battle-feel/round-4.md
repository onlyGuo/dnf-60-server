# 战斗体验修复独立复审 · 第 4 轮（t61+t62：t57 审计 P0——A-01..A-04、B-06、E-13）

- 任务：`t63`（review，attempt `e3e0e19d-87f8-4122-afda-2c1799aafbfd`，第 2 次尝试；第 1 次尝试 `e9741490…` 被重指派）。
- 被审任务：`t61`（web-engineer-2，数据侧，completed）、`t62`（web-engineer-1，引擎侧，completed）。
- 审查者：`reviewer`；时间 2027-01-01 15:46–16:12（Asia/Shanghai）；工作区 `F:\Project\IdeaProject\dnf-60-server`。
- 依据：`docs/audit/unverified-semantics-misuse.md`（t57，14:57，§4.1 P0：A-01..A-04、B-06、E-13）；`docs/design/unverified-semantics-policy.md`（t58 v1.0，R1–R8）；`docs/review/checklists/unverified-semantics.md`（U1–U10/G1–G4）；`docs/audit/pvf-semantics-evidence.json`（t56 权威证据表，14:48）；`docs/impl/battle-feel.md` §14、`docs/impl/line-b-data-ai.md` §13、`docs/verify/line-a/t62-p0-fixes.md`；`docs/review/battle-feel/round-1..3.md`。
- 写范围：**只写本文件**（`docs/review/battle-feel/round-4.md`）与 `%TEMP%` 探针/临时产物（`t63-probe.mjs`、`t63-probe-engine.mjs`、`t63-stk-parse.mjs`、`t63_stk_scan.py`、`t63_stk_dump.py`、`t63_stk_tags.py`、`t63-build-afd22954/`、`t63-acceptance.json`、`t63-gate.json`、`t63-demo-t49.json`、`t63-demo-seed.json`、`t63-replay-a12-scripts.json`、`t63-stk-texts.json`、`t63-stk-parse.out.txt`）。未改产品源码/测试/dist/Go。
- **自动产物说明**：我复跑 `run-acceptance`（含 `wiring-audit`、`combat-experience-status`）时，脚本按设计重写了 `web-client/scripts/acceptance/artifacts/*.json`（15:58:52–15:59:18）；我复跑门禁自检时，脚本按设计重写了 `web-client/scripts/audit/reports/demo-t49.json`、`unverified-semantics-report.json`（16:01:52–16:02:00）。这些是脚本输出，不是产品源码/测试改动。

## 0. 结论（verdict）

**`needs_revision`**（`status = failed`）。

- **通过（独立复核成立）**：**A-01**（Boss 判定只认 `sp.role===3`，HP/显示/目标同源，Boss 房末位普通怪不再标 Boss）、**A-02**（背击未 verified 保持主暴击率 0.28，不采用回退 0；显式输入或 profile verified 才采用；告警+登记 `keepMainRate`；`critRateSource` 记录）、**A-03**（HP MAX 默认 ignore：goblin 70/foreman 800 不再 ×0.7/×8，HP 2083 不变；显式 `percent-of-base` 才 ÷100；告警+登记 `hpMaxMultiplierIgnored/Scale`）、**A-04**（reach 链移除 `.atk [hit info]` 候选：仅诊断告警，回退 72/180；`.ani`/profile 优先；source 联合不再含 `atk.hitInfo.unconfirmed`）、**B-06**（Digit1..6 只发 1:47，不预加 HP/MP、不预飘字、不回调 onModifyHpMp；失败只 toast、不改状态、不扣数量；成功按 PVF 数值恢复并扣 1 个；城镇右键路径一致），以及 **E-13 数据侧**（`.stk` 解析/加载/诊断；全量 6,703 个真实 `.stk` 解析 0 threw；load/peek 返回 null 不 reject）。
- **不通过（必须修）**：
  1. **BF-R4-01（high，按 t58 U8 属阻断）**：E-13 引擎侧（t62 `consumableEffect.ts`）把 `.stk [hp recovery]/[mp recovery]` 的 **`%` = 上限百分比、立即全额恢复** 当作确定语义应用，并**静默忽略** `aux`（第 3 数；真实 83 行 ≠1000）与 `target=party`（真实 3 行）；t61 自己在 `stackableParser.ts:262-263` 明确该换算为 **provisional 语义假设** 并要求「消费方必须把这些告警并入自身的告警通道」，但 t62 未调用 `computeStackableRecoveryDelta`，`resolveConsumableRecover` 在 `source='pvf'` 时 `warnings=[]`（独立探针实测 apple_gold `% 50` → `source=pvf, warnings=0`）。同时服务端 `scripts-ch12/lib/consumable.js:76-89` 把第 3 数命名为 `durationMs`（时长 ms），与「立即全额」假设相冲突。且证据表 131 条**无 `.stk` 域条目**（G4 不通过）。→ **必须修**：provisional 告警 + 登记（证据表/回退表）+ 明确 aux/target 处理；不改公式也须显式告警。
  2. **BF-R4-02（medium）**：G4 证据表未登记本轮新增消费的 `.stk` 字段（`hp recovery`/`mp recovery`/`cool time`/`cooltime group`/`usable period`/`usable job`/`stack limit`/`minimum level`/`stackable type`）；`CONSUMABLE_FALLBACK_RATE=0.35` 未登记 `PROVISIONAL_FALLBACKS`；门禁 `DEFAULT_SRC_FILES`（`scan-unverified-semantics.mjs:36-43`）不含 `consumableEffect.ts`/`stackableParser.ts`/`stackableLoader.ts` → 门禁 15 warnings 对本轮新增 E-13 语义**零覆盖**（G1 的「无新增 blocker」是在覆盖缺口下得出的）。
  3. **BF-R4-03（medium；非 t61/t62 引入，归 t58/后续）**：门禁 G3 自检 **2/6 失败**、G2 默认证据表下 t49 形态**缺 R2 高频 blocker**。根因：t58 门禁/自检（14:36:52/14:38:04 落盘）按**种子表** `docs/design/examples/pvf-semantics-evidence.json` 写断言（id `map.monster.fixed` + `coverage.ratio` + `prohibitedPatterns`），而门禁默认优先读 **t56 权威表** `docs/audit/pvf-semantics-evidence.json`（14:48:07 落盘；id `map.monster.flag.fixed`、`coverage=null`、`highFrequency=true`、无 `prohibitedPatterns`）。t61/t62 未改这些文件（mtime 14:36/14:38/14:48 未变）。按复审清单 G3 当前不通过，R2 规则在当前默认配置下失效（t49 形态只剩 R1），需 t58/后续对齐证据表 schema 或门禁归一化。
- **非阻断 low**：BF-R4-04（`main.ts:1137` 写回门控丢弃纯负值/零恢复）、BF-R4-05（A-04 残留死类型成员/占位键）、BF-R4-06（文档口径与 provisional 标注缺口）。t59 的 R3-01..06 与 t57 §4.1 P1 批**均仍未修**（如实记录，非本轮范围）。

## 1. 快照与写范围

### 1.1 最终字节（15:46 首核、16:01 复核，均与 captain 15:45 清单一致，审查期间未变）

| 文件 | sha256（前 16） | 大小 (B) | mtime |
|---|---|---|---|
| `web-client/src/dungeonEngine.ts` | `700249c26f2fd158` | 258,407 | 15:33:23 |
| `web-client/src/main.ts` | `a9f60a411d2e1be8` | 245,468 | 15:33:11 |
| `web-client/src/data/consumableEffect.ts`（新，t62） | `289009c2ece64f74` | 10,633 | 15:33:55 |
| `web-client/src/data-pvf/combat.ts`（t61） | `130b7a9300de7b38` | 35,981 | 15:40:42 |
| `web-client/src/data-pvf/monsterAi.ts`（t61） | `384ced24bdcc0832` | 39,598 | 15:20:54 |
| `web-client/src/data-pvf/stackableParser.ts`（新，t61） | `095184e690de5b2d` | 11,790 | 15:38:58 |
| `web-client/src/data-pvf/stackableLoader.ts`（新，t61） | `64909065aa3b44ae` | 4,117 | 15:38:09 |
| `web-client/src/pvfCatalog.ts`（t61） | `543cd9b1ab7c06a2` | 124,060 | 15:34:42 |
| `web-client/dist/index.html` | `17c5c9b37ed4128b` | 5,057 | 15:45:54 |
| `web-client/dist/assets/index-_b_dgPY4.js` | `7394f20515aee7de` | 686,273 | 15:45:54 |
| `web-client/public/wasm/core.wasm` | `59b75e7271e1ef37` | 5,133,579 | 07:52:14 |
| `web-client/src/data/battleTiming.ts` | `2253a2ab33f9ba07` | 27,515 | 14:23:10（t55，未改） |

`dist/index.html` 引用 `./assets/index-_b_dgPY4.js`（15:45:54 由 captain 用 t61+t62 最终源码统一重建；不是 t55 的 `index-BEa1REvK.js`）。

### 1.2 15:00 后改动时间线（归属核对）

- **t61**：`monsterAi.ts` 15:20:54；`tests/data-pvf/fixtures/stackable-*.stk.txt` 8 个 15:22:59/15:31:30；`tests/data-pvf/combatMonster.test.ts`、`t48CombatData.test.ts` 15:30:00（3 处旧断言按新语义同步）；`scripts/line-b/verify-config-fallbacks.mjs` 15:32:51；`src/data-pvf/index.ts` 15:34:37（导出 stackable 解析/loader）；`pvfCatalog.ts` 15:34:42；`stackableLoader.ts` 15:38:09；`stackableParser.ts` 15:38:58；`tests/data-pvf/t61P0Data.test.ts` 15:38:59；`tests/data-pvf/fixtures/README.md` 15:39:16；`scripts/line-b/verify-stackable-catalog.mjs` 15:39:29；`docs/verify/line-b/evidence/*` 15:39:56–15:43:22；`combat.ts` 15:40:42；`docs/impl/line-b-data-ai.md` 15:43:21。
- **t62**：`main.ts` 15:33:11；`dungeonEngine.ts` 15:33:23；`tests/battle/t62-p0.test.ts` 15:33:46；`src/data/consumableEffect.ts` 15:33:55；`docs/impl/battle-feel.md`、`docs/impl/line-a-physics.md` 15:34:51；`docs/verify/line-a/t62-p0-fixes.md` 15:47:32。
- **captain**：`web-client/dist/**` 15:45:54 统一重建。
- **并行（非 t61/t62）**：t43 `scripts/acceptance/combat-experience-status.mjs` 15:53:38、`acceptance-map.mjs` 15:56:08、`render-matrix.mjs` 15:57:51、`docs/test/acceptance-matrix.md` 15:59:18；verifier `scripts/verify-integration/battle-feel-probe.ts` 15:48:05 与 `docs/verify/integration-final/evidence/probe-update-t61/*` 15:48:11；`scripts/acceptance/artifacts/*` 15:46:45–15:59:18（captain + 我的复跑）；t61/t62 未改 `scripts/acceptance`、`tests/acceptance`、`docs/test`、`scripts/verify-integration`。

### 1.3 写范围结论

- t61 严格在 `src/data-pvf/**` + `src/pvfCatalog.ts` + `tests/data-pvf/**` + `scripts/line-b/**` + `docs/impl/line-b-data-ai.md` + `docs/verify/line-b/**`（均其范围）；t62 严格在 `src/main.ts` + `src/dungeonEngine.ts` + `src/data/consumableEffect.ts`（新）+ `tests/battle/t62-p0.test.ts`（新）+ `docs/impl/battle-feel.md` + `docs/impl/line-a-physics.md` + `docs/verify/line-a/t62-p0-fixes.md`（均其范围）。
- outOfScope 未触碰：`src/main/java`、`game-files/ch12`（2026-12-30 未动）、`tests/acceptance`、`tests/physics`、`tests-integration`、`src/pvfFormat.ts`（02:36:55）、`src/pvfWorker.ts`（05:03:33）、`src/a12Client.ts`（08:10:03）、`src/input.ts`（03:36:17）均早于 15:00 未变；`tests/acceptance` 15:00 后无改动；`scripts/acceptance` 与 `docs/test/acceptance-matrix.md` 的 15:53–15:59 改动属 t43（test-engineer 刷新，非 t61/t62）；Go/wasm 未改；`core.wasm` 未变。

## 2. 逐项复验（读码 + 独立探针，不采信自述）

### 2.1 A-01 Boss 判定 / HP 同源（t62）— **通过**

- `dungeonEngine.ts:1042`：`const isBoss = sp.role === 3`（自造兜底 `|| (room.x === this.bossX && room.y === this.bossY && i === room.monsters.length - 1)` 已删除）；`:1043` `isChamp = !isBoss && (sp.role === 1 || sp.role === 2)` 未变。
- `:1117`：`computeMonsterMaxHp(this.versionProfile, lv, this.activeDifficulty, isBoss ? 3 : sp.role, playerLevel, mobCaps)`；`:1125`：`role: isBoss ? 4 : sp.role`；`:1160`：`if (isBoss) this.targetMonster = live`；`:1162-1164` 无 Boss 时目标回退首怪。`isBossRole(role)`（`:293-295`）认 3/4；显示/血条/名字前缀/阴影均走 `isBossRole(m.role/tm.role)`（`:5583`、`:5594-5596`、`:5687-5697`）。
- 独立引擎探针（真实 `PvfDungeonEngine` + `stepDungeon` 最小桩，Boss 房 1,2；goblin `hpMaxMultiplier=70`）：
  - `[A01-role0] Boss 房末位 role0：live.role=0 hpMax=190 = computeMonsterMaxHp(P,1,0,0,60,caps)=190（normal=190）targetRole=1 targetIsLast=false`
  - `[A01-role1] live.role=1 hpMax=351 = computeMonsterMaxHp(role=1)=351（champMul 1.85×190=351，无 bossMul）`
  - `[A01-role2] live.role=2 hpMax=351 = computeMonsterMaxHp(role=2)=351`
  - `[A01-role3] live.role=4 hpMax=721 = computeMonsterMaxHp(role=3)=721；normal=190；ratio=3.795（bossMul 3.8 经 baseHp 乘法后 round）；targetIsBoss=true`
  - 槽位匹配连锁 `[A01-slot]`：`.map` 槽 0（isBoss, x=300）与槽 1（normal, x=520）中，Boss 房末位 role0 落 x=520、role=0（旧逻辑会因 `bossSpot || Boss 房` 命中去 300 并被标 Boss）；首怪 x=300。→ 槽位匹配未被破坏，连锁正确。
  - 正常怪 HP 告警含 `t61/A-03`（goblin 70 被忽略）。
- 测试 `T62-A01-BOSS-ROOM-LAST-NORMAL` / `T62-A01-ROLE3-BOSS` / `T62-A01-SOURCE` 通过（我独立复跑 battle 37/37）。

### 2.2 A-02 背击暴击率（t61）— **通过**

- `combat.ts:301-330`：背击时 `effectiveCritRate = critRateUsed`（保持主暴击率）；仅 `args.backAttackCritRate` 有限数（`explicit-backAttack`）或 `profile.combat.crit.backAttackRate.status === 'verified'` 且值有限（`profile-verified-backAttack`）才替换；否则 `warnings.push('[combat.crit.backAttackRate] … 未 verified … 保持主暴击率 …')` + `fallbackUsed.push('ext:combat.crit.backAttackRate.keepMainRate')`。`critRateSource` 新增（`AccountingHit`）。
- 回退表 `combat.ts:27` 的 `combat.crit.backAttackRate.value=0` 仅登记占位，note 说明「不作为行为」；`:108` 新增 `ext:combat.crit.backAttackRate.keepMainRate`（source/note 含 t61 A-02）。门禁 A 类未报 `combat.crit.backAttackRate` 被消费（探针 `fallbackUsed` 不含该键）。
- 独立探针（真实 A12 profile，`critRate` 取 0.28/0.1 等）：
  - `[A02-1] 默认背击(rng=0.2): critRateUsed=0.28 source=main crit=true fallbackUsed含keepMain=true fallbackUsed含回退0键=false`
  - `[A02-2] rng=0.5: crit=false，critRateUsed=0.28`（与正面 0.28 同率）
  - `[A02-3] 正面: critRateUsed=0.28 source=main，无 keepMain 登记`
  - `[A02-4] 显式 0.9 → critRateUsed=0.9 source=explicit-backAttack crit=true`
  - `[A02-5] profile verified 0.9 → critRateUsed=0.9 source=profile-verified-backAttack`
  - `[A02-6] profile unverified 0.9（即便带值）→ critRateUsed=0.1 source=main keepMain=true`（不采用）
  - `[A02-7] A12 profile 原始 backAttackRate = {status:'unverified', value:null, source:'docs/reverse/combat-skill-damage.md §5.3…'}`
  - `[A02-8] backAttackMultiplierUsed=1.08 fallbackUsed含backAttackMultiplier=true`（仍 provisional，属既有 D-01；不在 A-02 范围）
- 引擎调用 `dungeonEngine.ts:4345-4349` 只传 `profile/attackPower/backAttack`（不传 `backAttackCritRate`）；告警经 `:4352 warnOnce('combat:'+w)` 去重。→ 默认背击按 0.28 暴击，不再恒 0。

### 2.3 A-03 `.mob [HP MAX]`（t61）— **通过**

- `monsterAi.ts:526-533` 新 `MonsterHpOptions{ hpMaxPolicy?: 'ignore' | 'percent-of-base' }`（默认 `{}` → `'ignore'`）；`:562-584`：`mobHpRaw` 有限且 >0 时，`'percent-of-base'` 才 `mobHpScale = mobHpRaw / base(100)` + 告警「显式启用 provisional 占位语义」+ `fallbackUsed.push('ext:monster.damage.hpMaxMultiplierScale')`；默认只告警「不参与 HP 缩放（t61/A-03…）」+ `fallbackUsed.push('ext:monster.damage.hpMaxMultiplierIgnored')`；缺失/0 不告警不登记。`dungeonEngine.ts:1117` 调用未传 options → 默认 ignore。
- 回退表 `combat.ts:109-111` 新增 `ext:monster.damage.hpMaxMultiplierIgnored` / `..Scale` 登记（非数值键，source/note 含 t61 A-03）；`:69` `hpMaxMultiplierBase=100` 保留。
- 独立探针：`[A03-1] base(no mob)=2083 goblin70=2083 foreman800=2083`（旧版应为 1458/16664）；`[A03-2] goblin warnings含t61/A-03=true fallbackUsed含Ignored=true`；`[A03-3] 显式 percent-of-base: 80→1666、1→60（hpMin 钳制）、fallbackUsed含Scale=true`；`[A03-4] 无 HP MAX 不告警不登记`；`[A03-5] role3+goblin70 默认=7914`（=2083×3.8=7915.4→7914，√）；`[A03-6] role1 champion=3853（champMul 1.85）；role=champion`；`[A03-7]` A12 profile monster.damage.* 均 `unverified, value:null`，HP 公式仍走 web 回退（provisional，告警经 `dungeonEngine.ts:1119 warnOnce('mobhp:'+w)` 去重）。
- `tests/data-pvf/t61P0Data.test.ts`（13 项）与引擎 `T62` 测试通过。

### 2.4 A-04 `.atk [hit info]`（t61）— **通过（附残留 low）**

- `monsterAi.ts:57-73` `MonsterReachInput.atkHitInfoValues` 仅诊断；`ResolvedReach.source = 'ani.attackBoxes' | 'atk.hitInfo.diagnostic-only' | 'profile.monster.reachPx' | 'fallback'`（**`atk.hitInfo.unconfirmed` 已移除**；`'atk.hitInfo.diagnostic-only'` 为从未返回的死成员，见 BF-R4-05）。
- `:80-108 resolveMonsterReach`：`hitNums` 非空 → 仅 push「`[monster.reachPx] 忽略 .atk [hit info] 数值 … t61/A-04 起不作为攻击距离候选（仅诊断）`」；随后 `aniReach>0` → `ani.attackBoxes`；profile `verified/provisional` → `profile.monster.reachPx`（provisional 时告警+登记）；否则 `resolveCoef(monster.reachPx.melee/ranged)` → 回退 72/180 + 告警 + `fallbackUsed`。
- `:110-120 atkHitInfoReachCandidate` 保留但 `@deprecated`（无生产调用；仅 `t61P0Data.test.ts` 调用）；`decideMonsterAction:327-330` 把 `input.reach` 传入 `resolveMonsterReach`；`dungeonEngine.ts:4797-4820 monsterReachInput` 仍把 `.atk hitInfo.values` 传入（**仅触发诊断告警**，不影响 reach）。
- 独立探针：`[A04-1] plain reach=72 source=fallback`；`[A04-2] hitInfo [200,1.0] → reach=72 source=fallback（同 plain）+ 告警含"忽略 .atk [hit info]" + fallbackUsed 不含 atk.hitInfo.unconfirmed`；`[A04-3] ani=120+hitInfo → 120 ani.attackBoxes`；`[A04-4] ranged hitInfo → 180 fallback`；`[A04-5] profile provisional 55 → 55（warnings=1）；ranged verified 200 + hitInfo [999,1] → 200（hitInfo 不生效）`；`[A04-6] monsterAi.ts 不含 'atk.hitInfo.unconfirmed'，含 'atk.hitInfo.diagnostic-only'`；`[A04-7] 引擎仍把 atk.hitInfo.values 传入 reach（仅诊断）`。
- 残留（low）：`combat.ts:68` 仍保留回退键 `atk.hitInfo.unconfirmed`（value 0，仅登记占位、无行为消费）；`monsterAi.ts:70` 死联合成员；`monsterAi.ts:114` deprecated 导出。→ BF-R4-05。

### 2.5 B-06 消耗品 ack 时序（t62）— **通过**

- `dungeonEngine.ts:1572-1590`：`clearPhase==='fighting'` 且 `Digit1..6` 命中且 `bagItems.get(3+i)` 存在 → 仅 `catalog.loadStackable(itemId)`（防御性，若存在）+ `this.client.sendUseStackable(bSlot, 0)`；**不**改 `pctx.hpCur/mpCur`、**不** `onModifyHpMp`、**不** push dmgText。`:714-721 pushHealFloatText(healHp, healMp)` 仅由 main 成功后调用（探针 `[B06-6]`：dungeonEngine 内调用 0 处、main 调用 1 处）。
- `main.ts:1109-1151 onStackableUsed`：`!ok` → `showToast('该消耗品只能在地下城中使用或处于冷却中', 130)` + `return`（不改 HP/MP、不扣数量、无回滚）；`ok` → `cur=bagItems.get(slot)`（缺失则 return）→ `resolveConsumableValues(cur.itemId)`（`peekStackable`→`consumableValuesFromPvf`）→ `resolveStackableAck({ok:true, count, hpCur, hpMax, mpCur, mpMax, values})`；`!res.applied` return；按 `res.healHp/healMp` 写 `this.hpCur/mpCur`（clamp）并 `pushHealFloatText`；`countAfter>0` → 更新 `cur.count` 与 `quickItems`，否则删 `bagItems`/`quickItems`；`recomputeBagWeight`。
- `a12Client.ts:1055-1065`：1:47 成功 `(true, u16 slot, u8 wire)`，失败 `(false, 0, u8 wire)`（main 回调只取 `ok, slot`，失败分支忽略 slot；副本/城镇均 send wire=0）。
- 城镇右键 `main.ts:4518-4531`：`wire===0 && det.kind==='stackable' && det.usableConsumable` → `void catalog.loadStackable(cell.itemId)` + `client.sendUseStackable(slot, 0)`，无本地预加（与 B-06 一致；ack 走同一 `onStackableUsed`）。
- 独立引擎探针（真实 `stepDungeon`）：`[B06-1] Digit1 → calls=[{slot:3,wire:0}]，hp=3000 mp=1000（before 3000/1000），hpEvents=0，healTexts=0`；`[B06-2] 后续 2 tick 仍 3000/1000，healTexts=0，calls=1`；`[B06-3] Digit6（空槽）不发送`；`[B06-4] ack(ok, apple_gold %50) → applied=true，heal=2500/1000，after=5000/2000，countAfter=1，source=pvf`（`pushHealFloatText` 后 healTexts `["+2500 HP"]`）；`[B06-5] ack(false) → applied=false，hp=3000，countAfter=2，warnings=0`；`[B06-7] dungeonEngine 无 hpMax*0.35/mpMax*0.35 残留；Digit 分支附近无 onModifyHpMp`。
- 其它本地预加残留检查：`sendUseStackable` 仅 2 处（engine:1586、main:4529）；`onModifyHpMp` 在 engine 的调用点仅 `:1352`（满血恢复）、`:2320`（技能 MP 消耗）、`:4626`（受击）——均非消耗品；无 `round(pctx.hpMax*0.35)`。
- 纯函数状态机：`resolveStackableAck` 失败 `applied=false`、不改、不扣；成功扣 1；`count<=0` → applied=false；`values=null/undefined` → 回退 35%（`CONSUMABLE_FALLBACK_RATE=0.35`）+ warning；`values={}`（就绪无恢复字段）→ `source=pvf`、0 恢复、仍扣 1、warnings=0（t62 设计；文档 §14.3）。

### 2.6 E-13 stackable 数据（t61 数据侧 / t62 引擎侧）— **数据侧通过；引擎侧有必改（BF-R4-01）**

- 数据侧 `stackableParser.ts`：`parseRecovery`（`:94-113`）解析真实格式 `` `%` 50 1000 `myself` `` → `{op, value, aux, target, raw}`；`parseStackableScript`（`:169-257`）读 `name/name2/stackableType(stackableTypeCode)/attachType/itemGroupName/grade/rarity/price/weight/stackLimit/minimumLevel/usablePeriod/coolTimeMs/coolTimeGroup/cooltimeMaintenance/effectMaintenance/hpRecovery/mpRecovery/activeStatusRecovery/usableJobs`；`recoverSwallowedKvs`（`:150-166`）仅恢复无闭合 `[explain]`/`[flavor text]` 吞掉的**已知顶层键**；不抛异常；非法值 → `stackable.badNumber/badRecovery/badActiveStatusRecovery` 诊断 + 字段 undefined。`computeStackableRecoveryDelta`（`:259-279`）为 `+` 与 `%` 都产 `provisional: true` + `[stackable.recovery] … provisional：aux 语义未实证` 告警（**t62 未使用**，见 BF-R4-01）。
- 数据侧 `stackableLoader.ts`：`load(itemId)` 缓存同一 Promise（`:58-98`）；找不到 itemId → null + `stackable.notFound`；`.stk` 读取失败/抛错/list 读失败 → null + `stackable.readFailed`（Promise 不 reject）；解析 warn 诊断带 `stackable:` / `stackable:<path>:` 前缀；`peek(itemId)` 只读 ready（`:101-103`）。`pvfCatalog.ts:2577-2611`：`loadStackable` 委托 + 同步诊断到 `dataDiagnostics`；`peekStackable` 未就绪 null 并触发异步 load；`PvfStackableDef` 导出（`pvfCatalog.ts:317`）。
- 独立复核（真实数据）：
  - **全量真实 `.stk` 回放**（`%TEMP%\t63-stk-parse.mjs`，真实 `Script.pvf` 6,703 个 `.stk` 文本，产品 `parseStackableScript`）：**threw=0**；`warnFiles=3`（`pvf.orphanClose` 600，来自通用解析器 `parsePvfScript`，非恢复字段）；`hpRecovery` 解析 161 / `mpRecovery` 150；原文含 `[hp recovery]` 165 / `[mp recovery]` 154，差 4 个文件均为**注释行**（`//[hp recovery]` 等，不解析正确），无漏解析。
  - 真实分布（独立扫描）：`hp recovery` `%` 112 / `+` 49；`mp recovery` `%` 115 / `+` 35（**`%` 合计 227/316**）；`aux`（第 3 数）：1000×228、2000×12、3000×30、5000×29、10000×4、30000×2、500×2、10×2、1×2 → **≠1000 共 83 行**；`target`：`myself` 316、`party` 3（`stackable/test2_stackable.stk`、`stackable/test7_stackable.stk`）；`%` 值 3–100（无 >100）；`+` 负值仅 1 行（`stackable/consumption_1233.stk` mp `+ -1100`，同文件 hp `+ 3670`）。
  - 夹具字段（探针）：apple_gold `%50/50` cool 10000 group 2 stack 1000 minLv 1；bake `+950` hp；ade_mana 无 hp/mp 恢复；ade_managm `%30` mp；aroma_elf `+160` mp；chaotictrump_apophis `[unlimited waste]`；consumption_1233 hp `+3670` / mp `+ -1100`。8 夹具解析均符合预期。
  - `verify-stackable-catalog.mjs` 独立重跑 **15/15**（缓存同一 Promise、peek 未就绪 null、notFound/readFailed 不 reject、诊断前缀、badRecovery）；`verify-config-fallbacks.mjs` 独立重跑 **39/39 pass, 0 fail**；真实 PVF 回放独立重跑：**files 6065 / parsed 6065 / threw 0 / genuineDiffCount 0**（`duplicateTagDiffs 60`，与 t48 基线一致）。
- 引擎侧（t62）：`consumableEffect.ts:135-146 consumableValuesFromPvf`：`+` → `hpFlat/mpFlat = value`（可负）；`%` → `hpRatePermille/mpRatePermille = value×10`（= `round(max×value/100)`）；`null/undefined` → null；`{}` → `{}`。`:81-120 resolveConsumableRecover`：`v` 为真值 → `healHp = round(hpFlat + hpMax×rate/1000)`、`hpAfter = clamp(hpCur+healHp, 0, hpMax)`、`source='pvf'`、**`warnings=[]`**；`v` 为 null/undefined → 35% 上限 + `warnings.push('[t62] 消耗品恢复量：PVF stackable 数值未就绪/缺失 → 回退固定 35% … provisional …')` + `source='fallback'`。`describeStackableGates`（`:219-232`）只列 coolTimeMs/coolTimeGroup/minimumLevel/stackLimit/usablePeriod/usableJobs 为「诊断消费，不拦截」。
  - 独立探针（映射/应用）：`[E13-map] apple_gold %50/50 → values={hpRatePermille:500, mpRatePermille:500} healHp=2500 healMp=1000 hpAfter=5000 mpAfter=2000 source=pvf warnings=0`；`bake +950 → {hpFlat:950} healHp=950 source=pvf warnings=0`；`ade_mana 无恢复 → {} heal=0/0 source=pvf warnings=0`；`consumption_1233 → {hpFlat:3670, mpFlat:-1100} healHp=3670 healMp=-1100 mpAfter=0 source=pvf warnings=0`；`[E13-PCT] apple_gold %50 → source=pvf warnings=[]`；**`[E13-NEG]` 同**。
  - **结论**：E-13 的「读 PVF 数据并按数值应用」成立；但 `%`/aux/target 语义的 provisional 性质未告警、未登记 → BF-R4-01（必改）。

## 3. 独立重跑（verify/测试/构建，cwd = `web-client`，全部为本人复跑）

| 命令 | 结果 |
|---|---|
| `npx tsc --noEmit` | exit 0（14.6s） |
| 临时 outDir `npx vite build --outDir %TEMP%/t63-build-afd22954 --emptyOutDir` | exit 0；产物 6 文件与 tracked `dist/` 行尾归一后 **6/6 IDENTICAL**（`assets/index-_b_dgPY4.js` 686,273；`index-CoKsg9pB.css` 5,040；`pvfWorker-MReVFexR.js` 87,347；`index.html` 4,948；`wasm/core.wasm` 5,132,890；`wasm/wasm_exec.js` 16,992） |
| `npm run test:wasm` | 5 files / 1140 frames / 0 diff，exit 0 |
| `tests/battle/*.test.ts`（physics hook） | **37/37** pass（battle-feel 13 + battle-behavior 8 + t55 6 + t62-p0 10），exit 0 |
| `tests/data-pvf/*.test.ts` | **107/107** pass（含 t61P0Data 13 新增；t48/t61 数据侧），exit 0 |
| `tests/physics`（physics.test.ts + wasm-crosscheck.test.ts） | 33/33，exit 0 |
| `tests/baseline/golden-fixtures + wasm-golden + dist-consistency` | 14/14，exit 0（dist 已重建，dist-consistency 通过） |
| `tests-integration/*.test.ts` | 11/11，exit 0 |
| `tests-protocol/*.test.ts` | 61/61，exit 0 |
| `tests-protocol-ui/*.test.ts` | 32/32，exit 0 |
| `tests/acceptance/*.test.ts` | 41/41，exit 0 |
| `node scripts/acceptance/run-acceptance.mjs --json %TEMP%/t63-acceptance.json` | exit 0：**15/15 suites，299/299 tests，failed=0，skipped=0**（tsc 0、acceptance 41、physics 33、data-pvf 107、protocol 61、protocol-ui 32、integration 11、baseline 14、wasm、d1-status、room02-status、combat-experience-status、check-map、wiring-audit、vite build 全 PASS） |
| `node scripts/acceptance/wiring-audit.mjs` | exit 0：wired 53/53、legacyCleared 13/13、pendingStillOpen 10/10 |
| `node scripts/line-b/verify-config-fallbacks.mjs`（protocol hook） | **39/39 pass，0 fail**；`fallback.unregistered-used-keys=[]` |
| `node scripts/line-b/verify-stackable-catalog.mjs` | **15/15 passed**；dataDiagnostics=4 |
| `node scripts/line-b/replay-a12-scripts.mjs --texts %TEMP%\t37-a12-scripts-text.json` | exit 0；files 6065 / parsed 6065 / threw 0 / comparedFields 54,774 / **genuineDiffCount 0**（diffByField 多为文本规范化差异，duplicateTagDiffs 60） |
| `node scripts/audit/scan-unverified-semantics.mjs --out %TEMP%\t63-gate.json` | **exit 0**；blockers 0；**warnings 15**（12 条 `map.type` import type 误报 + 3 条 `dungeonEngine.ts:4740-4742` R4 直读回退表）；infos 80；consumedSemantics 306；fallbacks 79；fallbackConsumed 37；codeMagic 447；commentMagic 230 |
| `--demo t49`（默认/权威表） | exit 2（`t49 BLOCKED`、hits=1、**仅 R1 blocker 1 条**（line 3）、`coveragePercent` 为空；`t55 PASS`）**缺 R2** → 见 BF-R4-03 |
| `--demo t49 --evidence docs/design/examples/pvf-semantics-evidence.json` | exit 2；`t49 BLOCKED` 含 **R1 + R2 各 2 条共 4 条 blocker**，`coveragePercent=99.98`；`t55 PASS` |
| `node --test scripts/audit/scan-unverified-semantics.test.mjs` | **6 tests：4 pass / 2 fail**（`t49 应含 R2` / `consumedSemantics 应含 map.monster.fixed`）→ 见 BF-R4-03 |
| 独立全量 `.stk` 回放（真实 `Script.pvf`；`%TEMP%\t63-stk-parse.mjs`） | 6,703 files；**threw 0**；warnFiles 3（`pvf.orphanClose` 600）；恢复字段解析 161 hp / 150 mp（差异均为注释行）；aux≠1000 83；party 3；`%` 无 >100 |
| 独立探针 1（纯函数：A-02/A-03/A-04/E-13/B-06） | `%TEMP%\t63-probe.mjs`（结果见 §2） |
| 独立引擎探针（真实 `PvfDungeonEngine`+`stepDungeon`：A-01/B-06） | `%TEMP%\t63-probe-engine.mjs`（结果见 §2） |

说明：`scripts/acceptance/artifacts/*.json`（15:58:52–15:59:18）与 `scripts/audit/reports/{demo-t49,unverified-semantics-report}.json`（16:01:52–16:02:00）为我复跑自动重写；产品源码/测试/dist 未改。CE 当前状态（我最后一次 run-acceptance 后）：`partial`，12/15 passed（CE-01/02/05/06/08/09/10/11/12/13/14/15 passed；CE-03/04/07 partial；R2-A10 blocked）；`docs/test/acceptance-matrix.md` 15:59:18 已由 t43 同步（CE-12..15 passed、t61+t62 行）。CE 脚本 15:53:38 已含 t62/t61 的 CE-12..15（t43 刷新，属并行，不在 t61/t62 写范围）。

## 4. 未实证语义复审（按 `docs/review/checklists/unverified-semantics.md`）

### 4.1 G1–G4

| 项 | 结果 | 说明 |
|---|---|---|
| **G1 门禁运行** | ✅ exit 0；blockers=0，warnings=15，infos=80 | 报告 `%TEMP%\t63-gate.json`（`--out %TEMP%`，未写仓库 `reports/` 以遵守写范围；复跑自检时脚本自动写了 `scripts/audit/reports/*`）。15 条 warning 逐条答复见 4.3。**但门禁未覆盖新增文件（BF-R4-02），0 blocker 不代表 E-13 合规。** |
| **G2 反例回归** | ⚠️ 部分不通过 | 默认（t56 权威表）：`t49 BLOCKED exit 2` 但只有 **R1**，`t55 PASS`；用种子表 `--evidence docs/design/examples/pvf-semantics-evidence.json` 才得 **R1+R2**、coverage 99.98%。→ BF-R4-03 |
| **G3 自检** | ❌ 6 项 2 失败 | 见 §3 与 BF-R4-03（t58 门禁 14:36/14:38 与 t56 权威表 14:48 的 id/coverage schema 未对齐；t61/t62 未触碰这些文件） |
| **G4 证据表同步** | ❌ 不通过 | 本轮新增消费的 `.stk` 字段在 `docs/audit/pvf-semantics-evidence.json`（131 条：`.map/.dgn/.mob/.atk/.skl/.chr/.ani/.etc/条件词表`）**无任何 `.stk` 域条目**；`CONSUMABLE_FALLBACK_RATE=0.35` 未入 `PROVISIONAL_FALLBACKS`。→ BF-R4-02；A-02/A-03/A-04 的登记与告警在回退表/告警通道内（见 4.2）。 |

### 4.2 三核对表（标记/值 → 消费点 → 实证来源 → 判定）

| 语义 ID / 值 | 等级（证据表/回退表） | 消费点（file:line） | 实证来源 | 判定 |
|---|---|---|---|---|
| `map.monster.flag.fixed` / `[fixed]` | unverified（t56 表） | `dungeonEngine.ts:1042`（isBoss 不看 fixed）、`:1151`（live.fixed 赋值）、`:4762`（仅诊断 warnOnce） | 证据表 `map.monster.flag.fixed`；t3 §10 U7（仅样本、无伪代码）；t55 撤销限制 | ✅ 通过（不用于限制行为；仅诊断/赋值） |
| `combat.crit.backAttackRate`（profile 值） | unverified, `value:null`（A12 profile） | `combat.ts:307-330`：保持主暴击率，不采用回退 0；告警 + `ext:combat.crit.backAttackRate.keepMainRate` 登记 | `combat.ts:27/108` 回退表 note；t2 §5.3「背击独立暴击率未定位」；ch12 profile `unverified` | ✅ 通过（不采用 0；显式/verified 才用；告警+登记） |
| `.mob [ability category][HP MAX]`（goblin 70 / foreman 800） | provisional（证据表 `mob.ability_category`；HP 公式 unverified） | `monsterAi.ts:563-584`：默认 ignore（不缩放）+ 告警 + `ext:monster.damage.hpMaxMultiplierIgnored`；仅显式 `percent-of-base` → `hpMaxMultiplier / 100` + `..Scale`；`dungeonEngine.ts:1117` 不传 options → ignore | 证据表 `mob.ability_category`（provisional）；t61 实测 70/800；HP 公式回退（`monster.damage.*` unverified） | ✅ 通过（默认忽略；不缩放；告警+登记；公式本身仍 provisional 有告警） |
| `.atk [hit info]`（两数值） | unverified（证据表 `atk.hit_info`） | `monsterAi.ts:85-91`：仅诊断告警；`resolveMonsterReach` 不采用；`dungeonEngine.ts:4815` 仍传入 → 只触发告警 | 证据表 `atk.hit_info`（unverified）；t3 §10 U5（两数值含义未确认） | ✅ 通过（仅诊断；回退 72/180 有告警） |
| `.stk [hp recovery]` / `[mp recovery]` `op`+`value`（`%` 当上限百分比、立即全额） | **无证据表条目**（未登记）；t61 源码注释标 provisional | `stackableParser.ts:94-113`（解析）；`consumableEffect.ts:135-146`（`%`→×10；`+`→flat）；`:90-105`（`hpAfter = clamp(hpCur + healHp)`；`source='pvf'`；`warnings=[]`） | t61 `stackableParser.ts:262-278`（provisional 假设+告警，**t62 未用**）；服务端 `scripts-ch12/lib/consumable.js:76-89` 把第 3 数命名 `durationMs`（时长）——与「立即全额」冲突；无两条独立 A12 实证 | ❌ **不通过**（provisional 被静默当行为；BF-R4-01） |
| `.stk` 第 3 数 `aux`（真实 83 行 ≠1000：2000/3000/5000/10000/30000/500/10/1） | 无条目 | `stackableParser.ts:101/109`（解析保留）；**t62 映射完全不消费**（`consumableValuesFromPvf` 只用 `op`/`value`） | 服务端 `consumable.js:88` 命名 `durationMs`；t61 注「aux 语义未实证」 | ❌ 不通过（静默忽略且无告警；BF-R4-01） |
| `.stk` `target`（`myself` 316 / `party` 3） | 无条目 | `stackableParser.ts:110`（解析）；t62 未消费；party 目标也按自身恢复 | 无 | ❌ 不通过（忽略且无告警；BF-R4-01） |
| `.stk [cool time]` / `[cooltime group]` / `[usable period]` / `[usable job]` / `[minimum level]` / `[stack limit]` | 无条目（t61 注语义未实证，原样保留） | `stackableParser.ts:209-213/254` 解析；`consumableEffect.ts:219-232 describeStackableGates`（诊断消费、**不拦截**）；`main.ts:1130-1135` 去重输出 | 无；t61 实测分布（cool time 1295 等） | ⚠️ 部分：仅诊断、不用于限制（符合 R3「未实证不限制玩法」）；但证据表未登记（BF-R4-02） |
| `CONSUMABLE_FALLBACK_RATE = 0.35` | 未入 `PROVISIONAL_FALLBACKS`（无键）；常量自带注释「provisional」 | `consumableEffect.ts:51/107-108`；`main.ts:1131-1135` `console.warn` + `stackableWarned` 去重 | 无（旧 35% 无出处，t57 B-06/E-13） | ⚠️ 部分：有告警但未登记回退表/证据表（BF-R4-02） |
| `monster.attack.windupMs/totalMs` 等回退 | provisional/unverified（回退表） | `monsterAi.ts` `resolveCoef/need` → warnings → `warnOnce` | 回退表 + 告警（既有） | ✅ 通过（既有；B-01 直读见 §6） |

### 4.3 U1–U10 逐条

| # | 结果 | 说明 |
|---|---|---|
| U1 新标记/字段消费有实证来源或显式回退+告警 | ❌ 不通过 | `.stk [hp recovery]/[mp recovery]`（`%`、`aux`、`target`）无证据表 entry、无 warning、未登记回退表 → 直接读字段参与 HP/MP 行为（BF-R4-01/02） |
| U2 不得用高频标记限制玩法 | ✅ 通过 | 本轮未新增高频标记限制；`[fixed]` 仍仅诊断（t55 状态保持）；A-01 删除 Boss 兜底、A-04 移除 hit info 候选均为「减少错误限制」 |
| U3 语义判定 ≥2 条独立证据或标未确认 | ⚠️ 部分不通过 | A-02/A-03/A-04 均显式 provisional/ignored；`.stk` `%`/aux/target 无两条独立证据（服务端 `durationMs` 命名与「立即全额」相反），却未标「未确认」也未告警 → 不通过（BF-R4-01） |
| U4 provisional/unverified 只能显式回退 + 去重告警 + 登记表 | ❌ 不通过 | `%`/aux/target 静默；`0.35` 有告警未登记；新增文件不在门禁扫描（BF-R4-01/02） |
| U5 逐项三核对（标记→消费点→证据来源）；provisional passed ≠ 语义正确 | ⚠️ 部分通过 | 本报告 §4.2 已列；A-01..A-04/B-06 有据；E-13 只能记「数据读取/解析通过 + provisional 语义未告警」——**不得写成「按 PVF 数值恢复=语义正确」** |
| U6 provisional 项在验收矩阵可见 | ⚠️ 待 t43 | CE 12/15（15:59 由 t43 刷新）；CE-15 的 `边界/provisional` 已写「% 上限百分比（×10 千分比）；35% 回退显式 provisional」，但**未写** `%`/aux/target 为未实证假设；建议 t43 补注。CE-03/04/07 partial、R2-A10 blocked 保持 |
| U7 反例回归夹具 | ⚠️ 部分 | t49/t55 夹具在；但默认权威表下 R2 不触发（BF-R4-03）；本轮未新增限制性语义，未新增反例夹具 |
| U8 类 [fixed] 错误推断 → blocker | ❌ 不通过（触发） | E-13 `%`/aux/target：未实证语义被静默当行为（无告警/登记）→ 按 U8/R8 判阻断 → verdict needs_revision |
| U9 门禁报告归档（JSON+退出码+summary；warning 逐条） | ⚠️ 部分通过 | G1 已跑并附 JSON + 15 warning 逐条（见 4.3 下方）；G3 失败 → BF-R4-03；门禁未覆盖新增文件 → BF-R4-02 |
| U10 状态真实（未达成/阻塞不得标通过） | ✅ 通过 | 未完成项如实：R3-01..06、P1 批、CE-03/04/07 partial、R2-A10 blocked、BF-R4-01/02 未修前不得写「E-13 完成」 |

**门禁 15 条 warning 逐条答复**（报告 `%TEMP%\t63-gate.json`，exit 0，blockers 0）：
1–8（`dungeonEngine.ts:6,28,29,54,56,75,76,78`）+ 9（`battleTiming.ts:11`）+ 10（`combat.ts:10`）+ 11–12（`monsterAi.ts:10,11`）= **12 条 `map.type` 误报**：均为 `import type { … }` / `type X` 类型导入被 scanner 的 identifier `type` 误命中（内容已逐行核对，非 `map.type` 读取）；非真实消费 → **waiver（t58 后续收窄 map.type 规则：限定 `map.type`/`pMap.type` 属性访问）**。
13–15（`dungeonEngine.ts:4740-4742`，`PROVISIONAL_FALLBACKS['ext:monster.moveSpeed.yScale'] ?? 0.65` / `moveStopDxPx ?? 12` / `moveStopDyPx ?? 6` 直读）：t55 意图块的 **B-01 P1 遗留**（t59 R3-04，行号 4723-4725→4740-4742 因 t62 增行）；t61/t62 未新增该直读；**非本轮 P0 范围** → 记为 t57 §4.1 B-01 未修项（见 §6）。

## 5. Findings（结构化；`severity` + `file:line` + `problem` + `requiredFix` + evidence）

| id | severity | file:line | problem | requiredFix | evidence |
|---|---|---|---|---|---|
| **BF-R4-01** | **high**（按清单 U8/R8「provisional 被静默当行为」属阻断） | `web-client/src/data/consumableEffect.ts:90-105`、`:135-146`；关联 `web-client/src/data-pvf/stackableParser.ts:262-278`、`web-client/src/main.ts:1119-1135` | t62 把 `.stk [hp recovery]/[mp recovery]` 的 `%` 当「上限百分比、立即全额恢复」的**确定语义**应用（`resolveConsumableRecover` 在 `source='pvf'` 时 `warnings=[]`），并静默忽略 `aux`（真实 83 行 ≠1000）与 `target=party`（3 行）。t61 已明确该换算为 **provisional 语义假设**、要求「消费方必须把这些告警并入自身的告警通道」，并提供了带 `provisional:true` + `[stackable.recovery]` 告警的 `computeStackableRecoveryDelta`；t62 未调用它，自行映射后未把 provisional 告警带入运行时。仓库内服务端 `scripts-ch12/lib/consumable.js:76-89` 又把第 3 数命名为 `durationMs`（时长 ms），与「立即全额」相反 —— 语义未确认却未经告警/登记直接生效。证据表 131 条无 `.stk` 条目（G4）。 | ① 在 `consumableValuesFromPvf`/`resolveConsumableRecover` 的 PVF 分支对 `%`、`+`（及忽略 `aux`、`target=party`）产出 dedupe provisional 告警（可复用 `computeStackableRecoveryDelta` 的 warnings 或自写含 `t62`/`provisional`/`aux` 的固定文案），由 `main.ts:1131-1135` 的 `stackableWarned` 去重输出；② 若不采用 aux/target，明确写「忽略（语义未实证）」并在 `PROVISIONAL_FALLBACKS` 登记新增键（如 `ext:consumable.recovery.pctOfMax`、`ext:consumable.recovery.auxIgnored`、`ext:consumable.recovery.partyTargetAsSelf`）；③ 在 `docs/audit/pvf-semantics-evidence.json` 登记 `stk.hp_recovery` / `stk.mp_recovery`（含 `op/value/aux/target`、`evidenceLevel: provisional|unverified`、sources：t61 全量统计 + 服务端 `consumable.js` 命名、coverage）；④ 补测试断言 `%`/aux 消费产生告警（更新 `t62-p0.test.ts` 的 `rPct/rPlus.warnings` 期望），并在 CE-15 / matrix 标注 provisional。**未修前不得把 E-13 记为「语义正确」**。 | 探针 `%TEMP%\t63-probe.mjs` `[E13-PCT] apple_gold %50 → source=pvf warnings=[]`；`[E13-map]` 4 例 `warnings=0`；全量真实扫描：`%` 227 行（hp 112/mp 115）、aux≠1000 83 行、party 3 行；`rg computeStackableRecoveryDelta` 无生产消费（仅 stackableParser 定义、tests、pvfCatalog 注释）；服务端 `lib/consumable.js:88` `durationMs` |
| **BF-R4-02** | medium | `web-client/scripts/audit/scan-unverified-semantics.mjs:36-43`；`web-client/src/data/consumableEffect.ts:51`；`docs/audit/pvf-semantics-evidence.json`（131 条，无 `.stk` 域） | G4 证据表未登记本轮新增消费的 `.stk` 字段（`hp recovery`/`mp recovery`/`cool time`/`cooltime group`/`usable period`/`usable job`/`stack limit`/`minimum level`/`stackable type`）；`CONSUMABLE_FALLBACK_RATE=0.35` 未登记 `PROVISIONAL_FALLBACKS`（仅常量+告警）；门禁 `DEFAULT_SRC_FILES` 只列 `dungeonEngine/battleTiming/combat/monsterAi/mapParser/mobParser`，不含 `consumableEffect.ts`/`stackableParser.ts`/`stackableLoader.ts` → 15 warnings 对 E-13 零覆盖。违反 policy §4「先登记再改代码」与 G4/U1/U4。 | ① t56 权威表补 `.stk` 条目（`stk.hp_recovery`、`stk.mp_recovery`、`stk.cool_time`、`stk.cooltime_group`、`stk.usable_period`、`stk.usable_job`、`stk.stack_limit`、`stk.minimum_level`、`stk.stackable_type`；含 `id/evidenceLevel/sources/coverage/identifiers`）；② `ext:consumable.recovery.fallbackRate35` 入 `PROVISIONAL_FALLBACKS`（或明确 waiver）；③ 门禁 `DEFAULT_SRC_FILES`/`DEFAULT_SCAN_FILES` 纳入三个新文件并重跑（t58/t56 属主）；④ 门禁报告附 t63 复审记录（G1 路径/退出码/summary）。 | 证据表 domains 统计（无 `.stk`）；`rg consumableEffect|stackableParser` 在 `scan-unverified-semantics.mjs` 0 命中；`DEFAULT_SRC_FILES` 6 文件（`:36-43`）；探针 `[B06-4]`/`[E13-PCT]` `warnings=[]`（除 fallback 外无告警） |
| **BF-R4-03** | medium（非 t61/t62 引入；归 t58/后续，阻断清单 G3/G2） | `web-client/scripts/audit/scan-unverified-semantics.test.mjs:30`、`:58`；`docs/audit/pvf-semantics-evidence.json`（`map.monster.flag.fixed`，coverage=null，无 prohibitedPatterns）；`web-client/scripts/audit/scan-unverified-semantics.mjs:125-190/306-321` | G3 自检 **2/6 失败**：① `t49 旧形态…应含 R2 高频 blocker` 失败；② `当前工作区扫描…应扫描到 map.monster.fixed 消费点` 失败（实际 id 为 `map.monster.flag.fixed`）。G2 默认（权威表）`--demo t49` 仅 R1、缺 R2（只有用种子表才 R1+R2、coverage 99.98）。根因：t58 门禁/自检（14:36:52/14:38:04）按种子表 schema 写断言；t56 权威表（14:48:07）字段为 `name/domain/pvf/evidenceLevel/...`，`coverage=null`（`highFrequency:true` 未被门禁折算 ratio），无 `prohibitedPatterns`，id 命名不同。t61/t62 未触碰这些文件。影响：默认配置下 R2（高频标记限制玩法）对 t49 形态**永久漏检**，只剩 R1；t49 反例回归不完整。 | 由 t58/architect（或后续任务）修：① 门禁 `loadEvidence` 归一 t56 表（`highFrequency:true` + `pvf.occurrences/files` → `coverage.ratio`；空 `prohibitedPatterns` 时对 restrict token 默认仍按 R2 判？按 t58 设计：`prohibited.length===0 || 任一项 startsWith('restrict')` 已允许空 → 只要补 ratio 即可）；② 统一 id 别名（`map.monster.fixed` ↔ `map.monster.flag.fixed`）或让权威表补 `coverage`/`prohibitedPatterns`；③ 重跑 `--demo t49` 与自检 6/6、`--strict`，把报告归档。**不影响 t61/t62 本轮 P0 修复本体，但清单 G3/G2 当前不通过，必须在 t43/后续验收前关闭。** | `node --test scripts/audit/scan-unverified-semantics.test.mjs` → 6 tests, 4 pass, 2 fail（错误 `应含 R2 高频 blocker`、`应扫描到 map.monster.fixed 消费点`）；`%TEMP%\t63-gate.json` summary（blockers 0）；`--demo t49`（默认）rules 仅 R1；`--evidence docs/design/examples/pvf-semantics-evidence.json` rules R1+R2、coveragePercent 99.98；文件 mtime：门禁 14:36:52、自检 14:38:04、种子表 14:35:34、权威表 14:48:07 |
| **BF-R4-04** | low | `web-client/src/main.ts:1137`；关联 `web-client/src/data/consumableEffect.ts:96-105`、`:196-200` | 成功 ack 后写回门控 `if (res.healHp > 0 || res.healMp > 0)`：若消耗品只有负值恢复（如仅 `mp + -1100`），`healHp=0, healMp=-1100` → 条件为假 → **不写回 `hpCur/mpCur`**（MP 扣减被丢弃，但数量仍扣 1）；真实唯一负值样本 `consumption_1233` 同时有 `hp +3670`（`healHp>0` 成立 → 写回两者），当前数据不触发；换 PVF 后可能触发。`pushHealFloatText` 只显示正量（负值不显示，可接受）。 | 成功 ack（`res.applied===true`）后直接写回 `res.hpCur/mpCur`（已 clamp 到 [0,max]），仅当数值实际变化才飘字；或条件改为 `res.hpCur !== hpCur || res.mpCur !== mpCur`。补单测（仅 mpFlat=-1100 的消耗品）验证 MP 被扣减。 | 探针 `%TEMP%\t63-probe-engine.mjs` `[B06-6] main.ts:1137-1141` 片段；`[E13-map] consumption_1233 mpAfter=0`（纯函数）；`t62-p0.test.ts:383-385` 只测纯函数 `rNeg.mpCur=0`，未测 main 写回分支 |
| **BF-R4-05** | low | `web-client/src/data-pvf/monsterAi.ts:70`、`:114`；`web-client/src/data-pvf/combat.ts:68` | A-04 残留：`ResolvedReach.source` 联合含 `'atk.hitInfo.diagnostic-only'`，但 `resolveMonsterReach` 的返回路径只会给 `ani.attackBoxes`/`profile.monster.reachPx`/`fallback`（死成员）；`combat.ts:68` 仍保留 `atk.hitInfo.unconfirmed` 回退键（value 0，仅登记占位、无行为消费）；`atkHitInfoReachCandidate` 仍导出（@deprecated，仅测试用）；`dungeonEngine.ts:4815` 仍传入 `.atk hitInfo.values`（只触发诊断告警，warnOnce 去重）。 | 清理死成员/占位键（或在 note 写明仅保留兼容），并给 `source` 联合加注释说明仅用于诊断标签；确认无调用方依赖 `'atk.hitInfo.diagnostic-only'` 字面量。 | `%TEMP%\t63-probe.mjs` `[A04-6]`/`[A04-7]`；`rg atk.hitInfo.unconfirmed` 仅 `combat.ts:68`（回退表）与测试断言；`t61P0Data.test.ts:208-209` 断言源码含 diagnostic-only 字面量（仅为字符串锚点） |
| **BF-R4-06** | low | `docs/impl/battle-feel.md` §14.3 / `docs/verify/line-a/t62-p0-fixes.md` §1（E-13 行）；`web-client/tests/battle/t62-p0.test.ts:356-365` | 文档把 `%` 恢复写作「按 PVF 数值」并只写「等价 t61 `round(max×value/100)`」，未写「`%`/aux/target 是 provisional 假设、未告警」；t62-p0 测试未断言 `%`/aux 的 provisional 告警（反而 `rPct/rPlus.warnings` 期望空）；`battle-feel.md:277` 仍写「约 14 处 applyHitboxDamage」（实测 15 处，t59 R3-06 未修）。 | 随 BF-R4-01 修时同步文档/测试（补 provisional 标注与告警断言）；R3-06 文档计数在后续 P1 批修。 | 探针 `[E13-PCT]`；`docs/impl/battle-feel.md:277`；`rg "applyHitboxDamage\(" src/dungeonEngine.ts` 实测 15 处 |

## 6. 遗留 / 未完成 / 观察（如实登记，不阻断本轮 P0 判定，但不得写成已完成）

- **t59 R3-01..06（P1 批，t61/t62 未顺带修；行号现状）**：
  - R3-01 `monsterAi.ts:414`：`hitPoint = !s.attackDidHit && elapsed >= windupMs && s.stateMs < windupMs` 仍会因冻结/眩晕跨 windup 漏判（t59 探针）；
  - R3-02 `dungeonEngine.ts:2878` 注释仍 `isWindmill?440:320`，`BASIC_ATTACK_FALLBACK_MS`（`battleTiming.ts:20-30`）无 fastknee/windmillroll，实际回退 240ms；
  - R3-03 通用职业技能 `maxHoldMs` 字面量（技能分支）未设 `actionScale`（t55 现状未改）；
  - R3-04 `dungeonEngine.ts:4740-4742` 意图块直读 `PROVISIONAL_FALLBACKS`（门禁 3 条 R4 warning；B-01 P1 未修）；
  - R3-05 `destinationChangeTermMs=1e9` 不重选（`battleTiming`/t55 逻辑未改）；59.4% `.mob` 无 `[attack motion]` 仍回退 220/520；
  - R3-06 `docs/impl/battle-feel.md:277` 仍写「约 14 处」`applyHitboxDamage`（实测 15 处）。
- **t57 §4.1 P1 批未开始**：A-05/A-06/A-08/A-09/A-11/A-12/A-14、B-01..B-14、B-18/B-19、E-06 等（A-07/A-10/A-13/B-14..B-22 部分 P2 亦未开始）；本轮仅关闭 A-01..A-04、B-06、E-13（E-13 引擎语义告警项见 BF-R4-01/02，仍需补）。
- **CE / R2-A10**：CE 已由 t43 在 15:59 刷新为 `partial 12/15`（CE-01/02/05/06/08/09/10/11/12/13/14/15 passed；CE-03/04/07 partial；R2-A10 blocked、BOX-03 partial）；`docs/test/acceptance-matrix.md` 15:59:18。我复跑 `run-acceptance` 重写了 `scripts/acceptance/artifacts/*.json`（15:58:52–15:59:18）；未跑浏览器端到端（t64 并行，未采信）；未重编 Go（未改 Go）。
- **verifier 探针更新（已由 verifier 完成）**：`scripts/verify-integration/battle-feel-probe.ts:78-79` 旧期望（reach 90 / `atk.hitInfo.unconfirmed`）已改为 A-04 语义（B6 期望 72/fallback + 告警 + 与不传 hit info 一致）；证据 `docs/verify/integration-final/evidence/probe-update-t61/`：`SUMMARY total=53 passed=53 failed=0`（15:48:11）。本轮不代改该文件。
- **观察（非 finding）**：
  - t61「A12 stackable 无地图限制字段」结论经独立扫描复核：无 `[usable map]/[apply map]/place/zone` 等使用限制标签；`[dungeon type]` 仅出现在 3 个 `consumption_1254/1255/1256.stk` 的 `[skill]` 块内（技能条件，非地图限制），且这些文件无 hp/mp recovery。t61 报告「无 map/place/zone 类标签」措辞略宽（字面含 `[dungeon type]`），不影响结论。
  - `hasConsumableValues`（`consumableEffect.ts:65-73`）未被调用（死导出）；`resolveConsumableRecover` 用 `if (v)` 判就绪（`{}` 真值 → 0 恢复、不回退 35%），与 t62 文档一致，非缺陷。
  - `stackableParser.ts:12`「全部语义未逐项实证…消费方须按未实证/provisional 告警」与 t62 的实现（无告警）不一致 → 已并入 BF-R4-01。
  - 全量真实 `.stk` 的 `pvf.orphanClose` 600（3 文件）为通用 `parsePvfScript` 诊断，t61 只在 stackable 侧做字段恢复，未改通用解析器（符合其范围）；`rawHasRecovery` 165/154 vs 解析 161/150 的 4 处差异均为 `//` 注释行。
  - t62-p0 测试的 `T62-B06-ACK-*` 是纯函数级，`T62-B06-NO-PREHEAL` 是真实 `stepDungeon`；main.ts 的 `onStackableUsed` 回调路径无浏览器级集成测试（本轮以读码+纯函数+引擎探针复核）。
- **本轮未有越界改动**：t61/t62 均未改 outOfScope；`tests/acceptance`、`src/main/java`、`game-files/ch12`、`pvfFormat/pvfWorker/a12Client/input` 未动；Go 未改。

## 7. 给 captain 的建议与复现

1. **不要整批返工**：A-01、A-02、A-03、A-04、B-06 与 E-13 数据侧（解析/加载/诊断）独立复核通过，可保留；**需补的最小修复是 E-13 引擎侧 provisional 语义的告警+登记+证据表**（BF-R4-01，high；BF-R4-02，medium）与 `main.ts:1137` 写回门控（BF-R4-04，low）；建议指派 1 个修复任务（web-engineer-1/2 中任一方；t62 文件 + t61/t56 证据表/门禁）。
2. **并行治理**：BF-R4-03（t58 门禁自检与 t56 权威表 schema 未对齐）由 architect/t58 或后续任务在 t43 验收前关闭；否则 `--demo t49` 默认缺 R2、G3 不通过，防复发机制不完备。
3. **验收状态**：t43 已在 15:53–15:59 刷新 CE 12/15（CE-12..15 passed）与 matrix；建议在 CE-15 的 provisional 行补注 `%`/aux/target 未实证、E-13 仍 provisional；不要将 E-13 写成「语义正确」。R2-A10 仍 blocked、BOX-03 partial。
4. **复现命令（cwd = `web-client`）**：
   - `npx tsc --noEmit`；临时 `npx vite build --outDir %TEMP%/t63-build-afd22954 --emptyOutDir`（与 `dist/` 归一 6/6 IDENTICAL）；`npm run test:wasm`
   - `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts`（37）
   - `node --experimental-transform-types --test tests/data-pvf/*.test.ts`（107）
   - `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/physics/physics.test.ts tests/physics/wasm-crosscheck.test.ts`（33）
   - `node --test tests/baseline/golden-fixtures.test.mjs tests/baseline/wasm-golden.test.mjs tests/baseline/dist-consistency.test.mjs`（14）
   - `node --experimental-transform-types --import ./tests-integration/ts-resolve-hook.mjs --test tests-integration/*.test.ts`（11）；`tests-protocol`（61）；`tests-protocol-ui`（32）；`tests/acceptance`（41）
   - `node scripts/acceptance/run-acceptance.mjs --json %TEMP%\t63-acceptance.json`（15/15、299/299）；`node scripts/acceptance/wiring-audit.mjs`（53/53）
   - `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs scripts/line-b/verify-config-fallbacks.mjs`（39/39）；`... scripts/line-b/verify-stackable-catalog.mjs`（15/15）；`... scripts/line-b/replay-a12-scripts.mjs --texts %TEMP%\t37-a12-scripts-text.json`（6065/0 threw/genuineDiff 0）
   - `node scripts/audit/scan-unverified-semantics.mjs --out %TEMP%\t63-gate.json`（exit 0，blockers 0，warnings 15）；`--demo t49`（默认：仅 R1）与 `--evidence docs/design/examples/pvf-semantics-evidence.json`（R1+R2、99.98%）；`node --test scripts/audit/scan-unverified-semantics.test.mjs`（4/6，2 fail）
   - 探针：`node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs %TEMP%\t63-probe.mjs`；`... %TEMP%\t63-probe-engine.mjs`；全量 `.stk`：`python %TEMP%\t63_stk_dump.py` 后 `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs %TEMP%\t63-stk-parse.mjs`