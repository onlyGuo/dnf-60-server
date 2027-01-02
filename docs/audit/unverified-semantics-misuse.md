# 未实证语义误用审计（t57 · 全面排查 B）

> **任务**：t57（`web-auditor`，attempt_id `5954ee78-cb14-4b45-9f89-20b40209ce76`），用户 2027-01-01 14:18 要求「全面排查，这种类似的错误不要再犯」。
> **起因**：t49 把 `.map [monster]` 的 `[fixed]` 标记误当「原地不追击」玩法语义（约 99.4% 的 `.map` 行带 `[fixed]` 且常与 `[normal]` 共存），导致几乎全部怪物站桩；t55 已撤销该推断。
> **目的**：对 Web 客户端**当前工作区**中所有「把未实证的值 / 标记 / 公式 / 时序当真实玩法行为」的消费点做一次系统性排查，按 A–E 分类，给 `file:line` 证据、requiredFix 与优先级，供 captain 在 t55 完成后建批量修复任务。
> **写范围**：仅 `docs/audit/unverified-semantics-misuse.md`。**只读审计**，未修改 `web-client/src`、`web-client/core`、测试、dist、Java；`.agent-teams/` 只读。
> **结论先行**：共登记 **A 类 14 项、B 类 22 项、C 类 10 项、D 类 15 项、E 类 14 项**（可在 §3 分类表逐条核对）。按优先级：**P0 共 6 项**（A-01、A-02、A-03、A-04、B-06、E-13），P1 为 A-05/A-06/A-08/A-09/A-11/A-12/A-14 与 B-01..B-14、B-18/B-19、E-06（详 §3 每行末列）。

## 0. 快照与阅读说明（必读）

### 0.1 快照时点

审计期间 t55 仍在改 `dungeonEngine.ts` / `monsterAi.ts` / `battleTiming.ts`。本文行号以 **14:28:52 冻结字节**为基准（与 captain 抽查口径一致），并补采 **14:33:07** 复核快照的行号；两快照间只有 `dungeonEngine.ts` 变化（+8 行），其余文件哈希未变。**14:33 之后 t55 若继续改动，行号会位移**——引用请以「文件:行 + 片段 + 函数名」三要素核对；本文行号除标注「14:28」外均为 14:33 快照。

| 文件 | 14:28:52 冻结快照 | 14:33:07 复核快照 | 行数(14:33) | 备注 |
|---|---|---|---|---|
| `web-client/src/dungeonEngine.ts` | SHA256 前16 `0636F0CB5EF5DB34`，6056 行，14:28:52（captain 复核 255,962 B） | `99B09227838463E0`，6064 行，256,834 B，14:33:07 | 6064 | 唯一仍在变的文件；+8 行为 t55 在枪手 jumpattack / 意图块附近插入，结论未变 |
| `web-client/src/main.ts` | `59547DD79AE77A03`，6118 行，242,562 B，10:34:07 | 同 | 6118 | 未变 |
| `web-client/src/pvfCatalog.ts` | `92790CE6601D1301`，3158 行，120,692 B，10:13:42 | 同 | 3158 | 未变 |
| `web-client/src/data-pvf/monsterAi.ts` | `72A0EA8E1D9DF86D`，774 行，37,685 B，14:22:39 | 同 | 774 | 未变 |
| `web-client/src/data-pvf/combat.ts` | `AB8E40D9A69CF31A`，538 行，32,724 B，10:13:07 | 同 | 538 | 未变 |
| `web-client/src/data-pvf/mapParser.ts` | `7AAAE97508CB7AAF`，135 行，5,593 B，10:13:07 | 同 | 135 | 未变 |
| `web-client/src/data/battleTiming.ts` | `2253A2AB33F9BA07`，512 行，27,515 B，14:23:10 | 同 | 512 | 未变 |
| `web-client/src/data/physicsProfile.ts` | `CCC92B0E773DCA4C`，1228 行，54,603 B，07:54:27 | 同 | 1228 | 未变 |
| `web-client/src/data-pvf/mobParser.ts` | `3F86105B990C125D`，388 行，02:51:46 | 同 | 388 | 参考 |
| `web-client/src/data/profiles/ch12.profile.json` | `818C9B4F27AD55D9`，335 行，01:15:27 | 同 | 335 | 参考（combat/monster 段 status） |
| `web-client/src/data/profiles/ch12.lineA.json` | `0E9ACA67F3A135BA`，127 行，07:47:40 | 同 | 127 | 参考（lineA provisional 项） |

> 14:28 与 14:33 两快照中本审计**结论一致**：t55 未撤销任何已发现的 A/B 项。`isBoss`（:1031）、HP（:1104）、`live.role`（:1112）在两快照中行号相同。

### 0.2 证据分级与口径

- `[IDA]` / `[PVF]` / `[脚本]` / `[t2]` / `[t3]` / `[t5]` / `[t8]` / `[t11]` / `[t33]`：既有逆向文档的事实或数据入口（§6 引用）。本审计**不新增逆向结论**，只做消费点比对。
- **verified**：A12 有静态/动态证据的常量或数据入口（如 `hit.knockbackDefault=400`、`hit.knockbackHeavy=800`、`hit.hitstopScaleMs=333`、`tickHz=60`、`gravity=1500`、`.mob [attack speed]` 1000=100%、`.map [boss]`、`spawnIndex`、`.ani` 0x0F 帧框存在、`.atk` 的 `[damage reaction]`/`[lift up]`/`[push aside]`/`[damage bonus]` 标签语义）。
- **provisional**：profile 已登记、有来源但公式/语义未定位（例：`monster.damage.*`、`hitStopRaw=60`、lineA `invuln`/`downTicks`/`liftUpVz`/`jumpVzFallback`）。
- **unverified / 未登记**：既无 profile verified 也无显式回退表的 web 旧硬编码（例：`maxHoldMs` 字面量、状态异常时长、`rawAtk` 自造下限、15 处硬编码矩形）。

### 0.3 分类定义（任务口径）

| 类别 | 含义 | 判定要点 |
|---|---|---|
| **A** | 错误推断：未实证的标记/值/公式被直接当玩法行为，**语义本身也可能错** | 行为取决于 A12 未确认的语义（`.atk [hit info]` 数值、`[HP MAX]` 绝对值、背击暴击率替换、首个 0x0F 帧当命中时点…）。**A 不等于「已告警可忽略」**，每条都带 requiredFix。 |
| **B** | 静默回退：未实证值被当真实行为，且**没有告警 / 没有登记** | `PROVISIONAL_FALLBACKS[...]` 直读绕过 `need()`；lineA provisional 值运行时无逐项告警；字面量 `maxHoldMs` / 硬编码矩形 / 状态异常时长 / 消耗品 35% |
| **C** | 已实证且实现正确（对照基线） | 有 t2/t3/t5/t8 或脚本证据，代码按证据实现 |
| **D** | 已显式回退 + 告警 + 登记（可接受但列出） | 走 `resolveCoef`/`need()`/`pick()` 且有 `fallbackUsed` + 运行时 `warnOnce` 输出；或注释明确 provisional 且有告警 |
| **E** | 应数据化但尚未做（遗留） | 已解析未消费（`.ai`、`aiPattern`、`sight/vision/warlike/keepDistance/cooltime`、`[ratio]/[half]/immune-*`、`rollHitVariance` 等） |

> **告警机制现状（决定 B 类判定）**：引擎的 `warnOnce`（`dungeonEngine.ts:720-724`）只做 `console.warn` 去重（Set `warnedCombat`），**没有 UI/诊断面板上报**；`main.ts` 在启动时输出 `loadRes.warnings`（`:494`）与 `vres.warnings`（`:469`），但 `parsePhysicsProfile`（`physicsProfile.ts:214-505`）**只对「字段缺失/非法」告警**，对**已存在但为 provisional 的值不告警**。因此「profile 里写了 provisional 值」≠「运行时有告警」，这正是 B-02/B-03 的判定依据。

---

## 1. 执行摘要（高风险 Top，按严重度）

| # | 级别 | ID | file:line（14:33） | 一句话 |
|---|---|---|---|---|
| 1 | **P0 / A** | A-01 | `dungeonEngine.ts:1031` / `:1104` / `:1112` | `isBoss = sp.role===3` 或「Boss 房最后一只怪」：Boss 房最后一只普通怪被标成 Boss（显示/目标/名字前缀/血条按 Boss），但 **HP 用 `sp.role` 计算** → 显示 Boss、血量普通（不自洽） |
| 2 | **P0 / A** | A-02 | `combat.ts:288-295` | 背击时 `effectiveCritRate = combat.crit.backAttackRate`（ch12 unverified → 回退表 0）**替换**主暴击率 → 背击暴击率恒 0，比正面 28% 还低；「独立/叠加」语义未实证 |
| 3 | **P0 / A** | A-03 | `monsterAi.ts:547-552` | `.mob [ability category] [HP MAX]` 绝对值当 ×100 百分比缩放（goblin `* 70`→×0.7、foreman `* 800`→×8）；HP 公式整体 provisional（有全局告警） |
| 4 | **P0 / A** | A-04 | `monsterAi.ts:81-90`、`:108-114` | `.atk [hit info]` 取**第一个正数**当攻击距离（t3 U5：两数值含义未确认），直接决定 reach、发起攻击与命中 |
| 5 | **P1 / A** | A-05 | `monsterAi.ts:333-350`、`:408`、`dungeonEngine.ts:4568` | 「首个 0x0F 帧框帧起点 = 命中时点」是 t55 的推断（激活/去重语义未定位）；`hitPoint = !attackDidHit && elapsed>=windup && stateMs<windup` 在跨帧/大步长时可能漏判 |
| 6 | **P1 / A** | A-06 | `monsterAi.ts:77-79`、`aniParser.ts:38-40`、`dungeonEngine.ts:4719` | `.ani` 攻击盒被折算成「远端距离」当「进入攻击距离」阈值；PC 如何把 3D 盒转成发起阈值未实证 |
| 7 | **P1 / B** | B-01 | `dungeonEngine.ts:4723-4725` | 意图块**直读** `PROVISIONAL_FALLBACKS['ext:monster.moveSpeed.yScale']` 等并 `?? 0.65/12/6`，绕过 `need()` → 无 `warnings`/`fallbackUsed`，且将来 profile 覆盖会与 `decideMonsterAction`（`monsterAi.ts:462-465` 用 `need()`）分叉 |
| 8 | **P1 / B** | B-02 | `dungeonEngine.ts:4395` / `:4619` / `:4397` / `:4445` / `:4453` | lineA provisional 值（`hitStopRaw=60→199ms`、`hitRecoveryMs=500`、`hitstunAfterHitMs=320`、`downTicks=42`）当真实受击/倒地行为，**运行时无逐项告警** |
| 9 | **P1 / B** | B-03 | `dungeonEngine.ts:1340` / `:3272` / `:3354` / `:4611` / `:1472` / `:3797` / `:3899` | lineA `invuln`（2000/1500/1300/650）、掉落物重力 1980、投掷物重力 900/1512 直读 → 真实行为、无告警 |
| 10 | **P1 / B** | B-04 | `dungeonEngine.ts:2311-2324`、`:1903` | 技能/普攻伤害：`.skl [level info]` 缺失时回退 `rawAtk*(1.65+0.13*Lv)` **无告警**；`rawAtk = max(physAtk, magAtk, 65+selfLevel*22)`（普攻 `45+selfLevel*18`）自造下限直接进伤害、无告警 |
| 11 | **P1 / B** | B-05 | `dungeonEngine.ts:4360-4366`、`:2310`、`:2330` | 状态异常时长硬编码（感电 8000ms + 24% 附加伤害、冰冻 3500、眩晕 2400）与 `miracleVisionMs=35000`/`buffMul=1.26`，**无告警/未登记** |
| 12 | **P0 / B** | B-06 | `dungeonEngine.ts:1565-1568`、`main.ts:1093-1110` | 消耗品固定 `+35% HP/MP`，且**先本地回血再发 1:47**、失败只 toast 不回滚（SKILL-06） |
| 13 | **P1 / B** | B-07 | 15 处 `applyHitboxDamage`、14 处字面 `maxHoldMs`（§3 B-07 全列） | 技能/冲刺/空射/投掷物的**硬编码矩形**与**硬编码动作时长**（旧 web 参数）继续决定命中与节奏；仅 `t55:skill-rect-fallback` 一条告警覆盖其中一个分支，多数矩形无逐处告警 |
| 14 | **P1 / B** | B-08 | `battleTiming.ts:403`、`:410-417`、`dungeonEngine.ts:4253` | 玩家近战 Y 容差 42 与怪物 28 被提升为「必命中」同源公式；42 是旧 web 值（非 A12 实证），**无告警** |
| 15 | **P2 / A** | A-07 | `dungeonEngine.ts:1372-1384` | 枪手（job 2/5）`growType===2` 硬编码赠送 #41（Lv≥25）、#34（Lv≥18），注释却写「Lv.30+ Launchers」→ 客户端旁路低于服务端学技能权威 |

> 完整分类矩阵见 §3；「必须修复 / 可接受但需标注 / 已实证·待数据化」三清单见 §4。

---

## 2. 任务点名项逐条对照（快速索引）

> 对应任务「重点核查（至少，不限于）1–6」。每项给结论与落点 ID。

| 点名项 | 结论 | 落点 |
|---|---|---|
| 1) `.map [fixed]`→fixed→不追击 | **已撤销**（t55）：`fixed` 仅诊断字段，不再禁移动；另有 `warnOnce('t55:fixed-not-immobile:'+id)` 说明未实证 | C-01；B-07（相关硬编码仍多） |
| `.map [ratio]/[champion]/[super champion]/[normal]` | `[boss]`→role3、`[champion]`→role1、`[super champion]`→role2 已解析（role 仅用于 `isChamp` 槽位匹配）；`[ratio]/[normal]` 解析但**无消费**；`[half]/immune-*` **未解析**（仅进 tags） | E-01；A-01（role 与 isBoss 兜底不一致）；A-13 |
| `isBoss` 自造兜底 | **存在**：Boss 房最后一只非 Boss 怪被标 Boss；且 HP 用 `sp.role` 计算、live.role=4 → 显示 Boss 血量普通 | A-01 |
| role 1/2 精英血倍率 | `role 1`/`role 2` 同用 `champMul=1.85`；`superChampion` 无独立倍率（未实证） | A-13；D-02（HP 公式整体 provisional，有告警） |
| `.map` 列 5..7 | 只读 `p[5]` 作 `z`（旧兼容字段，Java 不读）；`p[6]/p[7]` 未解析；`p[1] relativeLevel`、`p[2] levelParam` 解析但引擎不用（等级用 0:29 `sp.level`） | E-02、E-03 |
| 2) `thinkTermMs`/`destinationChangeTermMs` 消费 | **t55 已消费**（以前只进 caps）：作为「重新评估追/停的周期」「重选目的地的周期」→ 自造语义（PC `.ai` 未接），有 `t55:think-intent` 一次告警；周期内可能保持旧意图/旧目的地 | A-14（语义推断）；D-12（告警） |
| `yScale 0.65` | 意图块**直读回退表**（绕过 need/warnings）；`decideMonsterAction` 用 `need()`（有 warnings） → 两路径分叉风险 | B-01；D-05 |
| `moveSpeed` 直接 px/s | `.mob [move speed]` 当 px/s × dt，`toPxPerSec` 系数（unverified → 回退 1.0 告警） | D-04（有告警） |
| `keepDistanceWithTarget`/`sight`/`warlike`/`vision` | 解析进 caps/progression 但 `decideMonsterAction` **完全不读**（无行为）；`cooltime` 同样只复制不消费 | E-05 |
| 攻击 `windup 220/total 520` 来源 | 回退表 `ext:monster.attack.windupMs/totalMs`（web 现状，有 `need()` 告警）；t55 起优先 `.mob [attack motion]` `.ani` 帧时序（首个 0x0F 帧起点=windup，推断） | D-05；A-05 |
| `attackDelay` jitter 0.75/0.35 | `need('ext:monster.attack.delayJitterMin'/'Range')` 回退表 + warnings；`attackDelay` 缺失回退 1500 + warnings | D-05；D-04 |
| `reachPx 72/180` 与 `verticalTolerance 28` 引擎/决策同源 | `attackYTol = decision.attackVerticalTolerancePx ?? 28`（t55 O3 已同源）；`monsterAttackBoxHalfDepth` 用同一 tol；`t52:mob-atk-y` 告警。**但 28/72/180 本身是回退表 provisional**；`?? 28` 在 decision 缺失时静默 | D-05/D-06；B-01（`?? 28` 兜底） |
| 3) 暴击 0.28 / 暴伤 1.5 / 背击 1.08 / 浮动 0.92–1.08 | 全在 `PROVISIONAL_FALLBACKS`，经 `resolveCoef`/`resolveCoefRange` 告警；**但 `resolveCoefRange('combat.variance.damageRoll', undefined, ...)` 第二参数硬传 undefined** → profile 若有值也永远走回退并告警 | D-01；B-21（wiring bug） |
| 技能倍率 1.65+0.13L | `.skl [level info]` 行存在时用 row[0]/100 与 row[3]（**推断、无告警**）；行缺失时引擎 inline 回退 `1.65+0.13*Lv` **无告警** | A-08；B-04 |
| 冷却 700/25000/2400、MP 16+3L | 回退表 + `resolveCoef`/`resolveCooldown`/`resolveMpCost` 逐项告警（缺 `[cool time]` 用 2400 等）；`weaponCooldownMul`/`weaponMpMul` 引擎**未传** | D-01、D-14；E-07 |
| `[damage]/[damage bonus]/[absolute damage]` 语义 | 已解析（`atkParser` 269-282；`damagePercent` 字段名不同），但 **`computeDamage` 调用未传 `atk`/`skillMultiplier`** → 走回退 100/0/0 并告警；普攻另经 `composeBasicAttackDamageTs` 用 `damageBonus` | E-06；D-01 |
| `.atk [hit info]` 未确认 | 首正数当 reach（A-04）；`hitInfo.kind/blood` 未消费（E-06） | A-04；E-06 |
| 4) 受击动作固定 damage1 | 玩家受击 `pMotion='damage1'`（down 走其它分支），有 `t49:hurt-anim` 告警 | A-11 |
| 受击硬直 199 / 击退 400 / accel 2010 | `hitStopRaw=60`（provisional 工具默认）→ `trunc(0.6*333)=199ms`；击退 `knockbackDefault=400`（t1 实证）；accel `trunc(1000*400/199)=2010`（Go 默认式，未定位）；玩家反馈有 provisional 告警，但 mob 侧无逐项告警 | A-12；B-02；D-09 |
| invuln 650 | `lineA.invuln.monsterHitMs=650` 直读，provisional、无运行告警 | B-03 |
| hitstop | `lineA.hitstop.ticks=0` 默认禁用（独立顿帧未定位，配置等待）；`hitStopRaw` 仍用于硬直（见上） | D-15（不启用）；B-02 |
| attack1/2 fallback（x16,y-16,w112,h32,d92） | `lineA.hitboxes.playerAttack1/2Fallback`（旧 Go `sim.go:327-330`，t2 §4 未定位）；`.ani` 未就绪或帧号 2..5 时使用，无逐处告警 | B-10；A-05（帧窗口自造） |
| 近战 Y 容差 42 vs 怪物 28 | 42 = 旧版近战 py±42，web 现状（非 A12 实证）→ `meleeAttackYHalfDepth` 无告警；28 = 回退表 `ext:monster.attack.verticalTolerancePx`，经 `need()` 有告警 + `t52:mob-atk-y` | B-09；D-05 |
| 5) ~15 处 `applyHitboxDamage` 硬编码 | **15 处**（1956, 2049, 2923, 2974, 3002, 3164, 3382, 3658, 3737, 3776, 3865, 3888, 3929, 3978, 4064）：冲刺/跳跃普攻无帧框分支、技能 `t55:skill-rect-fallback` 一处告警、其余技能/投射物/爆炸矩形无告警 | B-07 |
| 技能 `maxHoldMs` 字面量 | 14 处（13 个纯数字 + `isBoost ? 4200 : 2600`）：2342:520, 2376:2400, 2407:4200/2600, 2439:2000, 2468:1350, 2497:560, 2525:520, 2579:2200, 2611:560, 2639:1200, 2670:560, 2730:1150, 2760:320, 2813:280；另有 `:1924/:2101/:2880` 来自 `.ani` 基时长（D-10 数据驱动部分）、`:2962` `genDur ? ... : 360` 回退 | B-08；D-10 |
| 状态异常硬编码（8000/24%/3500/2400） | 无告警/未登记；`statusKind` 由技能表硬编码指定（2560/2795/2907/3709） | B-05 |
| 读条 `[casting time]` | 已用 `.skl` 值（`resolveSkillActionTiming`），读条期间冻结动作时钟 + `castSpeed ÷ scale` 为 provisional，有 `t49:cast-rule` 告警 | D-10、D-12 |
| 消耗品 35% | 固定 35%，先本地回血再发 1:47，失败不回滚 | B-06 |
| 学习技能旁路 | 枪手 growType 2 硬编码送 #41/#34 | A-07 |
| 6) 数据驱动接口 | `.mob [attack info]` 只取首个 `.atk`、`[attack motion]` 只取 [0]；`cooltimeMs`/`weight`/`aiPattern` 不消费；`.ai` 不加载；`combat.ts` 的 `rollHitVariance`/`applyAttributeReadScale`/`statusPermilleToRate`/`applySkillFlatScale` 未被引擎调用；`lineA.floatRandom` 未消费；`resolveMonsterHitstunMs` 未被调用 | E-04、E-05、E-06、E-07、E-08、E-09、E-10、E-11 |
| `0:29` 坐标/`spawnIndex` | `spawnIndex` 按 `.map` 数据行号（无效行占号）匹配；位次缺失时 1049-1054 回退找未用槽位；出生点保留 `.map` 原坐标（越界只告警）；**缺槽位时用 `base ± 42/±18` 自造散布**（1061-1069） | C-02、C-03；B-14 |
| 「`[fixed]` 类高频标记被当限制语义」其它候选 | 扫描 `isFixed/isRatio/isNormal/isChampion/isSuperChampion/tags`：`isRatio/isNormal` 无消费；`isChampion/isSuperChampion` 只用于槽位匹配；**没有**除 `[fixed]` 外的「tag→禁止/限制」消费 | C-01、E-01 |

---

## 3. 分类矩阵（逐项）

> 列：**ID** / **类别** / **file:line**（14:33 快照；`dungeonEngine.ts` 为 `web-client/src/dungeonEngine.ts`，其余带目录）/ **当前行为** / **实证状态/来源** / **风险** / **requiredFix** / **优先级**。行号如因 t55 继续改动漂移，以片段为准。

### 3.1 A 类（错误推断：未实证标记/值/公式直接决定玩法行为）

| ID | 类别 | file:line | 当前行为 | 实证状态/来源 | 风险 | requiredFix | 优先级 |
|---|---|---|---|---|---|---|---|
| A-01 | A | `dungeonEngine.ts:1031`（兜底）、`:1032`（isChamp）、`:1045`/`:1050`（槽位匹配）、`:1104`（HP 用 sp.role）、`:1112`（live.role=isBoss?4:sp.role）、`:292-294`、`:5566/:5670/:5680` | `isBoss = sp.role===3` 或「当前房是 bossX/bossY 且是最后一只怪」；`isChamp = !isBoss && (role 1/2)`；HP 计算传 `sp.role`（role=4 不给 bossMul）；live.role=4 让 UI/`isBossRole`（3 或 4）按 Boss 显示 `[领主]`/血条色/目标 | 协议 role 0..3、3=Boss（t3 §6.4，本文件 :292/:1030 注释）；**无**「Boss 房最后一只=Boss」的证据；`computeMonsterMaxHp` 仅 role===3 应用 `bossMul=3.8`（`monsterAi.ts:541-545`，且 unverified） | Boss 房最后一只普通怪被误标 Boss（名字前缀/血条/目标/评分/阴影）；HP 却按普通怪 → 数值与显示不自洽；真 Boss 若 0:29 未给 3 会被当普通怪，HP 也普通 | 删除自造兜底；`isBoss` 只取 `sp.role===3`（若 `.map [boss]` 行可作交叉校验需先实证，不可单独定 Boss）；HP 与 live.role 用同一个判定（`computeMonsterMaxHp(..., isBoss?3:sp.role, ...)`）并同步 `isBossRole` 注释/role 4 语义；补单测：Boss 房最后一只 role=0/1/2 怪→不标 Boss、无 bossMul；role=3→标 Boss 且有 bossMul | **P0** |
| A-02 | A | `combat.ts:286-295`（背击分支）、`:25-27`（回退表 `combat.crit.rate=0.28`、`combat.crit.backAttackRate=0`）；`dungeonEngine.ts:4328-4332`（调用只传 profile/attackPower/backAttack） | 背击时 `effectiveCritRate` = `args.backAttackCritRate`（未传）→ `resolveCoef('combat.crit.backAttackRate')`（ch12 unverified → 回退 0）；`crit = draw() < effectiveCritRate` → 背击暴击率恒 0；正面 0.28 | t2 §5.3：背击独立暴击率未在 DNF.exe 定位；ch12.profile `combat.crit.backAttackRate` status `unverified`；回退表 note「背击独立暴击率未定位」 | 背击必不暴击（且比正面还低）；背击伤害期望系统性偏低；「独立/叠加/替换」语义完全未实证 | 未实证前**不得把背击暴击率替换为 0**：要么保持主暴击率（不做背击替换），要么把「独立暴击率」做成显式可配置且无 verified 值时报错/告警并沿用主暴击率；`backAttackMultiplier=1.08` 同样 provisional；补单测：backAttack=true 时若 profile 无 verified 的 backAttackRate，暴击率应等于主暴击率（或按明确 policy），不得为 0 | **P0** |
| A-03 | A | `monsterAi.ts:547-552`（`mobHpScale = hpMaxMultiplier/100`）；`mobParser.ts:321-335`（读 `[HP MAX]` `*` N）；`dungeonEngine.ts:1096`、`:1104`；ch12.profile `monster.damage.*` 全 `unverified` | `.mob [ability category]` 的 `[HP MAX] * N` 被当百分比倍率（`N/100`）乘到 HP 上：goblin `* 70`→×0.7、foreman `* 800`→×8 | t3 §2/§3：客户端怪 HP 由 0:29 与 `.mob [ability category]` 驱动，但公式未定位；`computeMonsterMaxHp` 无条件 `warnings.push('HP 公式为 web 现状回退…')`（561-562） | HP 直接错：普通怪血变 0.7 倍、头目 8 倍（或真实语义是加法/绝对值/千分比） | 未实证前停止把 `[HP MAX]` 值 `/100` 当倍率：保留解析作诊断或显式 provisional 配置（profile key 已有 `ext:monster.damage.hpMaxMultiplierBase=100`）；按 t3 用 0:29 / 真实公式补证后实现；补单测（70/800 两个样本 HP 期望） | **P0** |
| A-04 | A | `monsterAi.ts:81-90`、`:108-114`（`atkHitInfoReachCandidate` 取首个正数）；`dungeonEngine.ts:4780-4805`（`atk.hitInfo.values` 传入）；`:441`（发起条件） | `.ani` 无 0x0F 框时，取 `.atk [hit info]` 的 `values` 中**第一个有限正数**当 `reachPx`（有 warnings+fallbackUsed `atk.hitInfo.unconfirmed`）→ 直接决定「何时发起攻击」（`absDx<=reach && absDy<=tol && cooldown<=0`）与攻击盒宽度（`:4570`、`:4594-4601`） | t3 §10 U5：`.atk [hit info]` 两数值含义未确认（[blow]/[cut]… + 2 数值，+392/+400）；atkParser 36-40 仅解析 `kind/blood/values` | 攻距错误：可能过远（数值非距离/概率/时间）或过近，怪物站桩/隔空打/贴身打不到 | 从 reach 链移除 hit-info 候选（仅作诊断记录，不参与行为）；reach 回退改为 `.ani` 0x0F 帧框（语义亦需实证）、profile reach（provisional 告警）或回退；补单测：hit info [a,b] 不得改变 reach；补单测 after t3 U5 校准 | **P0** |
| A-05 | A | `monsterAi.ts:333-350`（`baseTotalMs/baseWindupMs`）、`:402-431`（`:408` hitPoint）；`battleTiming.ts:430-450`（`monsterAttackAniTiming`）；`dungeonEngine.ts:4564-4567`（`t55:mob-attack-timing` 告警）、`:4568` | 有 `.mob [attack motion]` 的 `.ani` 时：`baseTotalMs`=非哨兵帧 delay 累加；`baseWindupMs`=首个含 0x0F 帧框帧的起点（无框 → total/2）；再 ÷ attackSpeedScale；`hitPoint = !attackDidHit && elapsed>=windupMs && stateMs<windupMs` → 在「跨过 windup」的 tick 触发一次命中 | t3 §4.2/§6：0x0F 帧框是攻击判定帧（数据高）；但「首个框帧起点=命中时点」为 provisional 解释；激活/去重语义未定位（t1 §8.2）；`t55:mob-attack-timing` 一次性告警 | 命中时点偏移（早/晚一帧或更多）；`stateMs<windup` 条件下若某 tick 直接越过且 `elapsed-dt` 已 ≥windup（如 dt 抖动/大步长/重入）→ **永不触发 hitPoint**（怪出招不打人）；无框帧时 total/2 也是自造 | 把「命中时点」改为可配置/可实证的帧激活语义；至少把 `hitPoint` 判定改成 `!attackDidHit && elapsed >= windupMs`（保证跨帧不漏）或记录 `prevElapsed`；保留 `t55:mob-attack-timing` 告警并升级为故障诊断；补单测：dt=16.7 与 dt=100（大步长）、windup 极小（1ms）均有命中；无 0x0F 帧框（total/2）行为标注 provisional | **P1** |
| A-06 | A | `aniParser.ts:36-45`（`aniAttackReachPx`：max abs 远端）；`monsterAi.ts:77-80`（`source:'ani.attackBoxes'`，**无 warnings/fallbackUsed**）；`dungeonEngine.ts:4780-4805`；`monsterAi.ts:441` | `.ani` 0x0F 帧框被折算成 `max(abs(x), abs(x+w))` 的最大远端当「进入攻击距离」阈值（`reachPx`），直接影响发起攻击 | `aniParser.ts:38-40` 自注「PC 端如何把盒转为『进入攻击距离』阈值未逐项实证（provisional）」 | 怪提前/滞后进入攻击态；近战/远程行为整体偏移 | 明确标注 provisional 并输出 warnings/fallbackUsed（当前 `source='ani.attackBoxes'` 直接 return，无告警）；经 profile 可配置阈值/系数；与 `.atk` 盒/ hurtbox 的关系按 t3 实证后替换；补单测覆盖 max abs 折算 | **P1** |
| A-07 | A | `dungeonEngine.ts:1372-1384`（`:1382-1384` 硬编码赠 #41/#34） | 枪手（job 2/5）且 `growType===2`：`skillId===41 && selfLevel>=25` → 返回 1；`skillId===34 && selfLevel>=18` → 返回 1；注释写「Lv.30+ Launchers」 | 无 PVF/协议证据；服务端 `skills.js` 是学技能权威（t2 §6 / t8 §2.2 `1:31 BUY_SKILL`）；与注释阈值矛盾 | 客户端旁路低于服务端学技能记录：未学也能施放（技能/冷却不同步），或该赠送本不存在 | 删除硬编码旁路；技能可用性完全来自 `0:19`/`1:31`；若 PC 确有职业赠送需在服务端与客户端同源实现并实证；补单测：未学 #41/#34 拒绝施放 | **P2** |
| A-08 | A | `combat.ts:324-337`（`resolveSkillMultiplierFromLevelInfo`：row[0]/100、row[3]）；`dungeonEngine.ts:2320`（`rawAtk*mul.multiplier + mul.flatBonus`） | 把 `.skl [level info]` 第 0 列/100 当倍率、第 3 列当固定加值；**row 存在时不产生任何 warning** | t2 §3.2：数据高、组合低（第 0 列可能是百分比，第 3 列固定加值）；组合公式未定位 | 技能伤害系统性偏差（倍率单位/列含义若不同）；无告警无法察觉 | 标注 provisional 并向引擎输出 warning（row 存在也告警一次）；用 profile 可配置列映射/单位；待 t4/静态复核后收敛；补单测（row[0]=150,row[3]=20 → 预期伤害） | **P1** |
| A-09 | A | `combat.ts:345-355`（2 值线性插值）、`:391-393`、`:515-517`；`battleTiming.ts:166-178`（`skillCastingBaseMs` 同样 2 值插值）；`dungeonEngine.ts:2278-2293` | `.skl [consume MP]` / `[cool time]` / `[casting time]` 的 2 值被当「1 级 / 满级」并在 `[1, maxLevel]`（缺省 maxLevel=2）线性插值；≥3 值按 level-1 索引；**无 warning** | t2 §3.1：2 个 float = 1 级 / 满级（推断）；maxLevel 缺省 2 亦是假设 | 技能 MP/CD/读条与 PC 不一致；maxLevel 未就绪时低等级技能插值错 | 输出 provisional warning；maxLevel 缺省不应用 2（用 `spec.maxLevel` 或显示「未知」并回退到第 1 值）；按 t2 校准 2 值语义；补单测（2 值 × maxLevel=5） | **P1** |
| A-10 | A | `combat.ts:408-411`、`:527-529`；`sklParser.ts:220`（`skillCommandAdvantage = {cooldownRaw: adv[0], mpRaw: adv[1]}`）；`dungeonEngine.ts:2284`、`:2292` | `[skill command advantage]` 按 0.1% 单位 `×(1 - raw*0.001)` 与武器倍率乘在同一序列（应用顺序注释自认 provisional）；无 warning | t2 §3.3：0.1% 单位（10/20 → 冷却 −1.0% / MP −2.0%）为推断，应用顺序未定位 | MP/CD 数值偏差；两值交换（cooldownRaw/mpRaw 顺序）可能反 | 输出 warning；按顺序参数化（profile 可配）并在实证后固定；补单测（adv=[10,20] → MP/CD 期望） | **P2** |
| A-11 | A | `dungeonEngine.ts:4644`（`pMotion='damage1'`）、`:4647`（`t49:hurt-anim` warnOnce）；`physicsProfile` 未按 reaction 区分 | 玩家被怪命中且 `nextHp>0` 时无条件 `pMotion='damage1'`（不区分 damage/damage2/down）；有 `warnOnce('t49:hurt-anim')` 一次告警 | `.chr` motion 的伤害动作区分未按受击类型映射；t3/t2 未给出映射 | 受击表现与 PC 不一致（击倒/重击仍播 damage1）；与玩家自身状态机的 down 分支可能冲突 | 从 `.chr` motion 名称/受击类型映射（`.atk [damage reaction]` → damage1/damage2/down）；映射未实证前保持现有告警并在 profile 给可配置动作名；补单测（reaction=down → down 动作/倒地状态） | **P1** |
| A-12 | A | `battleTiming.ts:275-290`（`resolvePlayerHurtFeedback`）；`dungeonEngine.ts:4617-4637`（`:4635` pHitstunMs、`:4636` pHurtVx、`:4637` pHurtAccel） | 玩家受击硬直 = `pHit.delayMs`（来自 hitStopRaw=60 的 199ms）或 320 回退；击退初速=400（`hit.knockbackDefault`）；accel=trunc(1000×400/199)=2010；有 `warnOnce('t49:[t49] 玩家受击反馈…provisional')`（`:4632`） | PC 玩家受击硬直/击退公式未定位（t3 U6 / t49 注释）；hitStopRaw=60 是工具默认、`uncertain:true` | 玩家受击硬直/击退速度与 PC 不一致（手感/连段被影响） | 保留告警并在 profile 暴露可调（hitStopRaw 已有）；t4 校准后替换；把 hitStopRaw 的 provisional/uncertain 在运行时明确输出（relates B-02）；补单测（hitStopRaw 变体 → delay/accel） | **P1** |
| A-13 | A | `monsterAi.ts:541-545`（`roleKind`、`roleMul`）、`:561-564`；ch12.profile `monster.damage.championMul/bossMul` 均 `unverified` | role 1 与 role 2（champion / superChampion）同用 `champMul=1.85`；role 3 用 `bossMul=3.8`；HP 公式整体 provisional（全局 warnings 一条） | 协议 role 0..3 语义（t3 §6.4）；**无** champion 1.85 / superChampion 同倍率 / boss 3.8 的证据（ch12.profile unverified） | 精英/超级精英/Boss 血量都可能错（role 1/2 是否应有不同倍率未知） | 把 role 1/2 的倍率拆为独立系数并入 profile（或明确标注 provisional 且保留告警）；补单测 role=1/2/3 的血量期望；t4 校准 | **P2** |
| A-14 | A | `dungeonEngine.ts:4693-4714`（intent 块：`advanceMonsterIntentTimers` 调用 4696-4701、`destDue` 写入 `aiDestX/Y=this.px/py` 4704-4707、`thinkDue` 写 `aiChasing = decision.action === 'move'` 4708-4710）、`:4719`（`decision.action === 'move' \|\| m.aiChasing`）、`:4726-4736`（`monsterChaseStep` 朝 `aiDest`）、`battleTiming.ts:470-486`（`advanceMonsterIntentTimers`）、`:493-512`（`monsterChaseStep`）；`monsterAi.ts:192-193`、`:368-369`（`thinkTermMs`/`destinationChangeTermMs` 进 decision 输出） | t55 把 `.mob [think term]` / `[destination change term]` 当「重评追/停的周期」「重选目的地的周期」：thinkDue 时 `aiChasing = decision.action==='move'`；destDue 时目的地=玩家**当时**坐标快照；两次到期之间不重评（`decision.action==='move' \|\| m.aiChasing` 使已判 stay 的怪仍朝旧目的地移动）；有 `t55:think-intent` 一次性告警（`:4710-4713`） | t3 §3.1 仅证实 `.mob` 存在这两字段与取值；**PC 由 `.ai`/CNRDAIThink 驱动**（`dungeonEngine.ts:4694` 自注未接；`.ai` 未加载，E-04）；把周期当追/停节拍、目的地=玩家快照均无 PC 证据（t55 自造语义） | 怪物追/停周期与 PC 不同（`thinkTerm` 可达 3000ms → 长周期内意图冻结）；追向旧目的地会越过/停住/来回摆动；玩家移动时怪可能追旧位置；节拍与 `.ai` 的 Event/Action/MoveMethod 语义冲突 | 未接 `.ai` 前不得用 think/dest 当追/停节拍：回退到「每 tick 按 `decision.action` 行动」的旧行为并显式告警（保留 t55:think-intent 提示说明占位）；或实现 `.ai`（DestinationSelect/CNRDAIThink）再接入；若暂留占位，profile 开关 + 列入 provisional 清单 + 单测（think=500/3000、玩家移动后的目的地行为） | **P1** |

---

### 3.2 B 类（静默回退：未实证值/字面量被当真实行为，**无运行时告警或未登记**）

| ID | 类别 | file:line | 当前行为 | 实证状态/来源 | 风险 | requiredFix | 优先级 |
|---|---|---|---|---|---|---|---|
| B-01 | B | `dungeonEngine.ts:4723-4725`（yScale/stopDx/stopDy 直读回退表）；`:4726-4736`（`monsterChaseStep`）；`:4587`（`decision.attackVerticalTolerancePx ?? 28`）；`battleTiming.ts:493-512`（纯函数无 warnings） | 意图块用 `PROVISIONAL_FALLBACKS['ext:monster.moveSpeed.yScale']?.value ?? 0.65` 等 3 个常量，**绕过 `need()`**；`monsterChaseStep` 不产 warnings；`attackYTol` 在 decision 未给时静默用 28 | 回退表本身有 source/note（`combat.ts` 回退表 `ext:*` 条目）；但此直读路径既不产 `warnings` 也不进 `fallbackUsed`。`decideMonsterAction` 侧 `need()`（`monsterAi.ts:462-465`）才告警 | `yScale=0.65`/停步阈值未实证；若将来 profile 提供值，引擎的意图块与 decide 用的值分叉；`?? 28` 在决策缺值时静默 | 三值改为经 `resolveCoef`/`need()` 或由 `decideMonsterAction` 输出（同一来源）并登记 `fallbackUsed`；去掉 `?? 28` 裸兜底（至少 warnOnce）；补单测：profile 覆盖 yScale 时意图块与 decide 同值 | P1 |
| B-02 | B | `dungeonEngine.ts:4393-4397`（mob：hitStopRaw/hitRecovery）、`:4445`（downTicks）、`:4453`（hitstunAfterHitMs）、`:4617-4627`（player：hitStopRaw→199ms、hitRecoveryMs=500、hitstunAfterHitMs=320）；`physicsProfile.ts:937-1002`（`:942`、`:949/953/986`） | `hitStopRaw=60`（provisional/工具默认、`uncertain:true`）→ `s=0.6` → `delay=trunc(0.6*333)=199ms`、`accel=trunc(1000*400/199)=2010`；`fallbacks.hitRecoveryMs=500`、`hitstunAfterHitMs=320`、`downTicks=42`、`liftUpVz.scale=1.0` 直接当真实硬直/倒地/浮空行为；mob 侧 **无逐项运行告警**（`computeHitReaction` 仅在 reaction=3 告警；player 侧 `resolvePlayerHurtFeedback` 有一条总 warning） | `ch12.lineA.json`：`hitStopRaw.value=60, uncertain:true, source: 工具默认…`；`fallbacks.hitRecoveryMs=500`、`hitstunAfterHitMs=320`（旧 TS 兜底、无 PC 证据）；`downTicks.source: 旧值，待校准`；`liftUpVz.provisional:true`。`parsePhysicsProfile` 仅对**缺失**字段告警（`physicsProfile.ts:250-310`） | 怪物受击硬直 199ms、倒地 42tick、浮空初速比例全按 provisional 值跑；玩家与怪不一致/无警告，调试难以发现 | 让 lineA provisional 项在运行时**逐项 warnOnce（或 boot 诊断汇总上报）**，或在 `parsePhysicsProfile` 对 `uncertain/provisional` 项生成可见 warnings；`hitStopRaw`/`downTicks`/`liftUpVz.scale` 纳入 profile 校准清单；补单测：profile 值变化→硬直/倒地时间按式变化 | P1 |
| B-03 | B | `dungeonEngine.ts:1340`（invuln.onCharacterLiveMs=2000）、`:3272`（grabMs=1500）、`:3354`（grabLoopMs=1300）、`:4611`（monsterHitMs=650）、`:1472`（掉落物重力 1980）、`:3797`（stinger 900）、`:3899`（grenade 1512）、`:1584-1585`（backstep 4.4 / 4.2）、`:1589`（jumpVzFallback 430）；`physicsProfile.ts:994`（decaySwitch）、`:1173`（hitGroundedFriction 0.92）、`:1208`（downFriction 0.82） | 复活/受击/抓取无敌、掉落物/投掷物重力、后跳、跳高（`.chr [jump power]` 缺失时）、摩擦与衰减开关全部直读 `lineA.*`/profile 常量（数值本身 provisional），**无逐项告警** | `ch12.lineA.json`：`invuln.provisional:true, source 旧 TS 硬编码（2000/1500/1300/650）无 PC 证据`；`droppedItemGravity 0.55 px/tick²`、`projectileGravity stinger 0.25/grenade 0.42`（旧值×60²）；`backstep` 旧 TS；`jumpVzFallback` 待 t4；`decaySwitch 字段语义未确认`（t1 §11#7）；`downFriction 0.82 / hitGroundedFriction 0.92` 无 source | 无敌窗、重力、后跳/跳跃手感、击退衰减与 PC 不一致；且无告警 | 同 B-02（运行期可见）；逐项列入 profile 校准清单（t4）；把 `decaySwitch`/friction 的 source 补齐并告警；补单测（不同 invuln/gravity 配置） | P1 |
| B-04 | B | `dungeonEngine.ts:2311`（`rawAtk = max(physAtk, magAtk, 65+selfLevel*22)`）、`:2322-2324`（`else baseSkillDmg = rawAtk*(1.65+level*0.13)`，**else 分支无 warning**）；`:1903`（普攻 `baseAtk = max(physAtk, magAtk, 45+selfLevel*18)`）；`combat.ts:266-269`（`skillLevel` 回退式） | 技能倍率行缺失时用旧式 `1.65+0.13*Lv`（无告警）；技能与普攻攻击力都带自造下限 `max(53/65 + 18/22*Lv)` → 低等级/低属性角色的伤害被托底 | 回退表有 `combat.multiplier.skillLevelBase/Step`（1.65/0.13，provisional）；`rawAtk`/`baseAtk` 下限无来源（web 旧值）；`resolveSkillMultiplierFromLevelInfo` 缺行时才有 warning（`combat.ts:329-332`），但引擎的 else 分支自己算，**没走它** → 无告警 | 技能/普攻伤害下限错误（低级角色打出的伤害被人为抬高）；倍率回退不可见 | else 分支改走 `resolveSkillMultiplierFromLevelInfo(null, …)` 以取得 warning；`rawAtk`/`baseAtk` 下限移除或外置为 profile/回退表并告警；补单测（Lv1 角色 physAtk=10 → 不得被 67 托底，除非已登记回退） | P1 |
| B-05 | B | `dungeonEngine.ts:4360-4366`（electro 8000 / `max(12, round(baseDamage*0.24))` / freeze 3500 / stun 2400）、`:2310`（`buffMul = miracleVisionMs>0 ? 1.26 : 1.0`）、`:2330`（`miracleVisionMs=35000`）；技能指定 statusKind 的硬编码：`:2560`、`:2795`、`:2907`、`:3709` | 感电/冰冻/眩晕时长与感电附加伤害（24%）直接硬编码；潜能爆发 buff 倍率 1.26、持续 35s 硬编码；击飞/眩晕由技能 id 指定而非 `.atk [active status]` 数据 | `.atk [active status]`（+476 索引 / +180/+156 表）已在 t2 §2.2 记载为数据入口，但 Web 未接入；无告警/未登记 | 状态异常数值与 PC 不符；感电额外伤害直接加进伤害；buff 强度/时长错误 | 接入 `.atk [active status]`（持续/概率/层数）与 `.skl` 数据；未接入前把硬编码值移入 profile 或显式回退表并**逐项告警**；补单测（状态时长/附加伤害） | P1 |
| B-06 | B | `dungeonEngine.ts:1565-1568`（`sendUseStackable` 后立即 `healHp/healMp=round(max*0.35)` 并 `onModifyHpMp`）；`main.ts:1093-1110`（`onStackableUsed` 只减数量，失败只 toast）；`main.ts:4486`（城镇右键直接发 `sendUseStackable`） | 副本内按 Digit1..6：先发 `1:47`，随即本地 `+35% HP/MP`；`1:47` 失败**不回滚**；恢复量固定 35%，不读 PVF 消耗品数据；城镇路径无本地回血 | 服务端 `1:47` 是成功权威（t8 §2.2：收成功后客户端才执行 PVF 效果）；t5 已导出 stackable 数据（`analysis/pvf`，但 Web 未读）；35% 无来源 | 消耗品失败时玩家白回血；恢复量与 PC 不符；服务端与客户端不同步 | 收到 `1:47` 成功 ack 后再应用效果（失败不预加/回滚）；恢复量从 PVF stackable 定义（HP/MP 数值、冷却、限制）读取；城镇/副本限制按服务端；补单测（失败不加血；成功按 PVF 数值并扣 1 个） | **P0** |
| B-07 | B | 15 处 `this.applyHitboxDamage(`：`dungeonEngine.ts:1956`（冲刺普攻无帧框分支）、`:2049`（跳跃普攻无帧框分支）、`:2923`（技能，前有 `t55:skill-rect-fallback` 告警 `:2919-2921`）、`:2974`、`:3002`、`:3164`、`:3382`、`:3658`、`:3737`、`:3776`、`:3865`、`:3888`、`:3929`、`:3978`、`:4064` | 冲刺/跳跃/技能/手雷/光束/爆炸/穿刺弹等命中判定是**硬编码矩形**（如 `p.x±195, p.y±110`、`p.x±180, p.y±96`、`p.x±120, p.y±64`、`this.px±` 等），Z 深度用 `hb.playerAttackZMin/playerAttackDepth`；仅 `:2923` 前有 `t55:skill-rect-fallback` 一次告警（且 `warnOnce` 去重后只出现一次），其余 14 处**无逐处告警/登记** | 矩形尺寸来自旧 TS 技能表（注释多处写「旧一次性矩形」）；`.ani` 0x0F 帧框是可用数据（`sampleFrameBoxes`）但未全部接入；t2 §4/BOX-01 要求帧级判定 | 技能命中盒与 PC 不符（过宽/过窄），且无告警；`applyHitboxDamage` 每调用对盒内所有怪命中（无「每动作一次」限制 → 多段命中） | 逐技能接 `.ani` 0x0F 帧框（或用技能 `.skl`/PVF 数据）替换矩形；过渡期把每个矩形登记进回退表并逐处 `warnOnce`（带 skillId/动作名）；补单测：各技能命中范围与帧窗口；把 15 处全部列入「必须修复」跟踪 | P1 |
| B-08 | B | `dungeonEngine.ts:2342`(520)、`:2376`(2400)、`:2407`(isBoost?4200:2600)、`:2439`(2000)、`:2468`(1350)、`:2497`(560)、`:2525`(520)、`:2579`(2200)、`:2611`(560)、`:2639`(1200)、`:2670`(560)、`:2730`(1150)、`:2760`(320)、`:2813`(280)；`:2962`（`genDur ? genDur.durationMs : 360`） | 14 处 `maxHoldMs` 是纯字面量（技能最长持续时间/蓄力上限），只有 `:1924/:2101/:2880` 来自 `.ani` 基时长（`dashTiming/comboTiming/skTiming.baseMs`）；`:2962` 用 `genDur ? … : 360` 兜底；**全部无告警/未登记** | 无 PVF/`.skl` 出处；t48/t49 注释承认旧 `maxHoldMs` 为硬编码；`.ani` 帧时长可用（`aniActionDurationMs`） | 技能持续/蓄力/段数与 PC 不同（尤其长按技能）；`360` 兜底不可见 | 用 `.ani` 总时长/`.skl` 数据驱动；未接入前登记进回退表并逐技能告警；补单测（每技能 maxHoldMs 与 `.ani`/`.skl` 一致） | P1 |
| B-09 | B | `battleTiming.ts:403`（`PLAYER_MELEE_VERTICAL_TOLERANCE_PX = 42`）、`:410-417`（`meleeAttackYHalfDepth`：`max(boxHalfH, tol+2-targetHalfH)`）；`dungeonEngine.ts:4253`（`yHalf = meleeAttackYHalfDepth({boxHalfH, targetHalfH: mobDim.halfH})`）、`:4255`（替换 `atkBox.y/h`） | 近战 Y 命中不是由帧框/受击盒决定，而是先取 `boxHalfH` 再用容差 42 扩成「abs(dy)≤42 必相交」；42 = 旧版近战py±42（web 现状），**无告警/未登记**；`stepMeleeFrameHitFor` 只对近战这样做 | `battleTiming.ts:397-403` 注释：42 是「旧版近战 Y 半幅（web 现状，非 A12 实证）」；t50 实测 X 普攻频繁打空后为修复而引入 | 近战命中范围被人为扩大（可能打到 PC 打不到的怪）；与怪物 28 容差不同源；无告警 | 容差移入 profile/回退表并 `warnOnce`；实证 PC 是否用 Y 容差后替换；补单测（abs(dy)=42 与 43 边界；不同 `targetHalfH`） | P1 |
| B-10 | B | `dungeonEngine.ts:1951`（`fallbackBox {x:-12,y:-34,w:108,h:68}` 局部框）、`:2043`（`fallbackBox {x:-16,y:-38,w:126,h:76}`）、`:4230-4232`（`playerAttack1/2Fallback`，`frameIdx` 2..5）；`ch12.lineA.json` `hitboxes.playerAttack1/2Fallback = {x:16,y:-16,w:112,h:32,d:92}` | 普攻 `attack1/2` 的 `.ani` 无 0x0F 框时（或 `.ani` 未就绪）→ 用 profile fallback 框；帧号 `2..5` 有效窗也是硬编码（旧 Go `sim.go:327-330` 等价）；冲刺/跳跃无帧框分支的局部框（`-12/-34/108/68`、`-16/-38/126/76`）在代码里写死；**均无逐处告警**（与 `.atk` 未就绪告警不同） | `ch12.lineA.json` 注：`playerAttack1/2Fallback` 来自旧 Go `sim.go:327-330`（t2 §4 未定位）；attack3 帧 2/3 为 PVF 实测；帧窗 2..5 是旧实现假定 | 普攻命中范围/帧窗口可能错；`fallbackBox` 与 profile 表两套值并存，易混 | 统一到 profile 可配置表并逐处 `warnOnce`（带动作名）；帧窗 2..5 需实证（t2 §4）否则只作 provisional 并告警；补单测（无帧框 → fallback；帧 2..5 边界） | P1 |
| B-11 | B | `dungeonEngine.ts`：`:2381`(×2.25)、`:2412`(isBoost?0.44:0.36)、`:2444`(×0.28)、`:2473`(×0.34)、`:2502`(×2.15)、`:2530`(×3.1)、`:2554`(×3.1)、`:2584`(×3.45)、`:2616`(×0.92)、`:2644`(×2.1)、`:2704`(×0.42)、`:2735`(×0.36)、`:2765`(×1.75)、`:2789`(×1.85)、`:2837`(×1.45)、`:2886`(×1.55)、`:2899`(×1.55)、`:2928`(×1.55)、`:2967`(×2.1)、`:2979`(×2.1)；`:3273`(×1.4)、`:3318`(×1.8 末段)、`:3387`(×1.5)、`:3502`(full?1.38:1.0)、`:3515`(×mul)、`:3605`(full?1.35:1.0)、`:3656`(fullCharge?1.42:1.0) | 各技能的「攻击力倍率」「蓄力倍率」「爆炸/抓取伤害倍率」「连发每段倍率」等 20+ 个数字全部硬编码（如 `baseSkillDmg*2.25`、*0.28、*3.45、*0.92、*2.1…）；`isFullCharge`/`full`/`isBoost` 是布尔判定 | 无 PVF/`.skl` 出处（技能表现参数）；t2 §3.2 只给 `[level info]` 倍率数据入口；无告警/未登记 | 技能伤害与 PC 差异大（倍率是核心数值）；且无法按版本切换 | 把技能倍率移入数据表（`.skl`/技能表）或 profile「技能参数」；过渡期登记回退表并逐技能 `warnOnce`；补单测（每个技能倍率与数据一致） | P1 |
| B-12 | B | `dungeonEngine.ts`：`:3160-3161`（`tickInterval = isBoostFlame ? 170 : 220`、`reachX = isBoostFlame ? 410 : 290`）、`:3221`（`>=95 && shotsFired<20`）、`:3301`（`>=92 && shotsFired<10`）、`:3373`（`>=145 && shotsFired<5`）、`:3886`（`tickAccumMs >= 240`）、`:4000`（`round(p.damage*0.35)`）、`:1993`（`pvz=2.5*tickHz`）、`:1994`（`recoilVx=-dir*1.6`）、`:2011`（`vx=dir*bSpec.speed*0.86`）、`:2013`（`vz:-4.6`）、`:1908`（`recoilVx = dir*5.2`）、`:2458`（`dir*3.2`）、`:2720`（`dir*2.6`）、`:2854`（`dir*2.8`）、`:2869`（`skPush = isMach ? 54 : 18`）、`:2870`（`skLPxPerSec = (isMach?1.8:isWindmill?2.4:6.0)*tickHz`）、`:3221/:3301/:3373`（连发间隔/上限） | 技能连发间隔（ms）、每轮弹量、火焰 tick 间隔、光束长度、反冲速度、浮空/击退（`skPush`/`skLPxPerSec`）、爆炸伤害、`0.86` 速度系数、`-4.6` 俯角等全是字面量；**无告警/未登记** | 无 t2/t3 出处（多数是旧 TS 手调）；`isMach/isWindmill/isBoostFlame/fullCharge` 由技能 id/名称硬编码判定（`skillId===7`/`瞬踢`、`skillId===73`/`加农炮` 等） | 枪手/法师/格斗多数技能的弹道、连发、范围与 PC 不一致；无告警 | 建立技能参数数据表（PVF `.skl`/技能脚本可承载则接，不行则 profile 表）；过渡期逐项登记并告警；补单测（连发间隔/弹量/伤害） | P1 |
| B-13 | B | `dungeonEngine.ts:1792-1843`（`resolveGunnerBulletAssets`：`:1814-1816` speed 10.5/range 390/pierce 3、`:1823-1825` 16.5/540/2、`:1832-1834` 14.0/440/1、`:1840-1842` 15.0/470/1）；`pierceLeft` 字面量：`:2558`(99)、`:2708`(999)、`:2793`(99)、`:2841`(2)、`:3244`(2)、`:3435`(1)、`:3519`(99)、`:3563`(99)、`:3609`(1)、`:3707`(99)、`:3835`(99)、`:4017`(1) | 枪手子弹发射器的速度/射程/穿透是硬编码 4 组；各技能/法术的穿透值 `pierceLeft` 用 99/999 当「无限穿透」、2/1 等字面量；**无告警/未登记**（t55 只把枪手 jumpattack 的**命中参数**改为 `.atk`，见 D-11/D-12） | 无 PVF/`.atk` 出处；`.atk` 的 `[pierce]`/`[hit info]` 未消费（grep 无）；t2 §2.2 无穿透标签证据 | 子弹射程/速度/穿透数量与 PC 不同；`99/999` 是占位魔法数 | 从 `.atk`/被动对象数据接穿透/射程；过渡期登记并告警；补单测（射程内命中、超出消失、穿透数） | P1 |
| B-14 | B | `dungeonEngine.ts:1121`（`facingLeft: mx >= this.px`）、`:1125`（`stateMs: (i * 170) % 600`）、`:1129`（`aiCooldownMs: 650 + (i % 4) * 260`）、`:1132`（`fadeMs: 500`）；`:1061-1069`（缺槽位/无 pvfSpots 时的自造散布：`base.x ± 42`、`base.y ± 18`、`minX+140+spanX*t ± 32`、`my=minY+((i*41)%…)`） | 怪物出生：朝向按 `mx>=px` 布尔；初始 `stateMs`/`aiCooldownMs` 按序号交错（人为错峰）；`fadeMs=500`；找不到 `.map` 槽位（或 PVF 无 monsters）时**自造坐标散布**；**全部无告警/未登记** | 无 PVF/协议出处（旧 TS 手感参数）；`.map` 原坐标是数据（C-03），自造散布不是 | 出生朝向/首次出手节奏可能与 PC 不同；缺槽位时怪物站位随机偏离 | 初值改为数据/可配置或至少标注 provisional + `warnOnce`；缺槽位时优先告警并要求修数据（禁止静默散布，或把散布移入配置并告警）；补单测（缺槽位应报数据缺失而非静默散点） | P2 |

| B-15 | B | `dungeonEngine.ts:2081`（`const mult = comboStep === 3 ? 1.42 : comboStep === 2 ? 1.16 : 1.0`）、`:4378`（`comboExpireMs = 2800`）、`:4364-4375`（`totalHitsDealt++`、`bonusTechHits++` 条件 `isAerialHit \|\| isBackHit \|\| comboCount>=2`、`comboCount++`、`maxCombo`）、`:2051-2058`（`resolveComboWindowMs`） | 普攻连段伤害倍率 1.42/1.16/1.0 硬编码；连击过期 2800ms；连击/技术分输入由 `isAerialHit/isBackHit/comboCount` 的布尔规则累加（影响「战斗评分」与 0:31 本地 `1:49` 发送）；连段窗口 = 缩放后时长 + 250ms grace（`COMBO_RESET_GRACE_MS`，provisional，有注释无告警） | 无 PVF/协议证据；t8：1:49 是本地评分（客户端计算、服务端只收 `body[0]`）；评分的「连击/技术/背击/浮空」规则未定位 | 连段伤害与评分与 PC 不一致；`2800`/`250`/`1.42/1.16` 无告警 | 连段倍率/连击窗/评分规则移入数据或 profile；未实证前登记并告警；补单测（连段 1/2/3 伤害、窗口边界） | P2 |
| B-16 | B | `dungeonEngine.ts:3272-3382`（抓取状态机：`:3272` `invulnMs=grabMs`、`:3273` `damageSingleMonster(hit, round(baseDamage*1.4), …)`、`:3318` 末段 `×1.8`、`:3354` `invulnMs=grabLoopMs`、`:3379` `damageSingleMonster(gt, act.baseDamage, isLast?44:0, isLast?3.5:0, 'down', pctx)`、`:3382` `applyHitboxDamage(±96, ±48)`）；`LiveMonster.grabbedByPlayer` | 抓取（投技）为自造状态机：抓取物体/玩家无敌窗/末段伤害倍率/抓取后砸地范围（X±96、Y±48）均为硬编码，且 `grabbedByPlayer` 期间跳过受击（`:4402`）；无告警/未登记（`grabMs/grabLoopMs` 见 B-03） | 抓取技能数据/`.ani`/`.atk` 未定位；t3 U6/hit 公式未定位 | 投技命中范围/伤害/时长与 PC 不一致；被抓期间无敌可能导致其他攻击打空 | 抓取参数移入技能数据/profile 并告警；`grabbedByPlayer` 的无敌/可被击规则需实证；补单测（抓取→末段伤害→落地） | P2 |
| B-17 | B | `dungeonEngine.ts:2329`（`skillId===62 \|\| skName.includes('潜能爆发')`）、`:2566`（`skillId===71 \|\| 压缩量子`）、`:2598`（`skillId===75 \|\| 80 \|\| 刺弹`）、`:2627`（`73 \|\| 加农炮`）、`:2658`（`54 \|\| 卫星射线`）、`:2848-2851`（`skillId===4 \|\| 7 \|\| 3 \|\| 膝撞/瞬踢/…`、`skillMotion = isWindmill ? 'windmillroll' : 'fastknee'`）、`:2849`（`isMach = skillId===7 \|\| 瞬踢`）、不一一列举（`isGunner`/`isWindmill`/`isBoost` 等布尔由 id/中文名推断） | 技能分支用**技能 id + 中文技能名**做字符串/数字硬编码判定（如 `瞬踢`、`膝撞`、`刺弹`、`加农炮`、`卫星射线`），并据此决定动作 `.ani`、反应、击退、状态；无告警/未登记 | 技能 id→动作/数据的映射未定位（t2 §3.4/§7 #6）；中文名随 locale 变（换 PVF/改译名即失效） | 换 PVF/A5 或本地化后技能分支错位（例如不叫「瞬踢」就进错分支）；新增技能需硬编码 | 按 `.skl`/技能脚本 → 动作名映射驱动，去掉中文名判断；未接入前登记并告警；补单测（按 id 而非名称分支） | P2 |
| B-18 | B | `pvfCatalog.ts:2865-2885`（`[greed]` 解析：`mazeW/mazeH`、`inGreed` 累积、`greedStr`、`tokens[off]`、`ch >= 'A' && ch <= 'P' ? code-65 : 0` → `doorGrid`）、`:2917-2919`；`dungeonEngine.ts:4838-4839`（`getCurrentRoomDoorMask`）、`:4866`（`canGo`）、`:5715-5750`（`.map` 门/墙显示）；`pvfCatalog.ts:354`（`4-bit mask: 1=Right, 2=Up, 4=Left, 8=Down`） | `[greed]` 网格每格 2 字符、字母 A..P 映射为 4-bit 门掩码（1/2/4/8）；该解码**直接决定房间连通性与可走门**；无告警/未实证（注释未标 provisional，`@` 未识别字符静默为 0） | 未在 t2/t3/t5/t8 找到 `[greed]` 编码语义的实证（t8 只提 `.map [greed]/[boss map] -1 -1` 用于 Boss 房判定）；A..P = 0..15 的映射是代码推断 | 房间连通/门位/墙位可能与 PC 不同（走错房/门锁/墙挡路）；无法察觉 | 补 `[greed]` 编码实证；至少在 parse 时对非法字符/未知编码输出诊断（当前 `?? '@'` 与 `else 0` 静默）；过渡期把解码规则写进 profile 并告警；补单测（A..P 各值 → mask；非法字符） | P1 |
| B-19 | B | `pvfCatalog.ts:2963-2972`（`width = parsed.width ? max(20, width) : 36`、`weight = max(15000, w) : 45000`、`hitRecovery = max(100, r) : 500`、`moveSpeed = max(80, s) : 300`、`attackDelayMs = max(400, d) : 1500`、`sight = max(120, v) : 300`、`floatingHeight = max(0, f) : 0`）；`pvfCatalog.ts:2959-2960` 只记录 `parsed.diagnostics`（`unknownFields` 等，运行时不输出） | `.mob` 缺字段时用旧 web 默认值并下限 clamp（36/45000/500/300/1500/300、下限 20/15000/100/80/400/120）；**无运行时告警**（只进 diagnostics）；这些值直接影响 HP 公式（`weight`→被击退、`hitRecovery`→硬直）、AI 速度/攻击周期、sight/视野 | `pvfCatalog.ts:2958` 自注「旧字段保持既有回退语义（缺省与下限 clamp 属 web 现状回退，不是 PC 事实）」；ch12.profile 的 `monster.rhythm.*` 是 unverified，但 `moveSpeed/toPxPerSec` 是 unverified | 缺字段怪物行为（速度/周期/硬直/权重）偏差且无告警；下限 clamp 会掩盖小值数据 | 缺失/越界走 `resolveCoef`/回退表并 `warnOnce`（带字段名）；下限 clamp 外置为配置并标注；补单测（缺字段 → 告警 + 已知回退值） | P1 |
| B-20 | B | `mobParser.ts:291-293`（`case 'attack kind': if (kv.v.toLowerCase().includes('range combat')) isRanged = true`）、`:345-346`（`if (!isRanged && /range combat/i.test(text)) isRanged = true`）；`pvfCatalog.ts:2967`、`:3014`；`dungeonEngine.ts:4793`、`:4814` | `isRanged` 由 `[attack kind]` 含 `range combat` 判定，且**整文件正则兜底**（任意位置出现 `range combat` 即判远程）；`isRanged` 决定 `reachPx.melee/ranged`（72/180 回退）与 `monsterReachInput` 分支 | `[attack kind]` 枚举语义与 `range combat` 文案的对应未在 t3 实证（t3 只给 `[attack kind]` 字段存在）；整文件正则可能误命中注释/其它字段 | 近战/远程分类错 → reach 回退选错档（72 vs 180）→ 怪站桩或隔空打 | 只认 `[attack kind]` 结构化值并限定取值集合；整文件正则去掉或仅诊断告警；未见过的取值输出诊断；补单测（attack kind 值 → isRanged；注释含 range combat 不误判） | P2 |
| B-21 | B | `combat.ts:282-284`（`resolveCoefRange('combat.variance.damageRoll', undefined, warnings, fallbackUsed)`，**第二参数硬传 undefined**） | 伤害浮动区间永远取回退表 0.92..1.08；即使将来 profile.combat 提供 `variance.damageRoll` 也会被忽略；每次 `computeDamage` 都告警 `使用显式回退占位 0.92..1.08`（被去重为一次） | `ch12.profile` 没有 `combat.variance.damageRoll`（只有 horizontal/vertical）；t2 §5.3 伤害浮动未定位 | 配置失效（profile 值不生效）；`rollHitVariance` 已有 profile 读取路径但引擎未调用（E-09） | 传 `profile?.combat?.variance?.damageRoll`（与 `resolveCoefRange` 签名一致）；补单测（profile 提供 0.9..1.1 时生效） | P2 |
| B-22 | B | `physicsProfile.ts:739-740`（`normReaction`：非 down/none/damage except human 一律 `'damage'`）；`battleTiming.ts:329-331`（`resolveMotionAttackHit` 同规则）；`pvfCatalog/atkParser.ts:49-50`（`damageReactionCode`）、`:136-139`（`parseHitInfo` kind/blood）、`atkParser.ts:22-34`（`AtkAttackType`/`attackKind`/`ignoreDefense`/`element`） | 未知 `[damage reaction]` 一律归一成 `damage`（即普通受击）；`[attack type]`（physic/magic/ignore defense，图 +24 已实证）、`[elemental property]`（+60/+476）、`[critical hit]`/`[stuck]`/`[bounce]`/`[knuck back]`/`[force hit stun time]` 等字段**已解析但引擎不消费**（grep 仅 `hitWav` 用于音效、`stuck` 用于投掷物粘附） | t2 §2.2 列了这些标签→偏移的映射（数据入口高）；`damageReactionCode` 0..3 有枚举（`atkParser`） | 未知反应的归一化掩盖数据异常（应告警）；属性/暴击/击退/浮空/减速等大量 `.atk` 字段不生效 → 伤害与 PC 不一致（主要归 E-06，此处记录归一化的静默部分） | 归一化时对未知反应值输出诊断（一次/每个值）；`[damage reaction]` 按 code 处理（0..3）而非字符串猜；其余标签归 §3.5 E-06 统一接线 | P2 |

---

### 3.3 C 类（已实证且实现正确）

| ID | 类别 | file:line | 当前行为 | 实证状态/来源 | 风险 | 建议/requiredFix | 优先级 |
|---|---|---|---|---|---|---|---|
| C-01 | C | `dungeonEngine.ts:4720-4750`（注释 + 移动分支；`:4746-4749` `t55:fixed-not-immobile` warnOnce）；`:1138`（`fixed` 仅诊断字段） | **t55 已撤销** t49 的「`.map [fixed]` → 原地不追击」推断：所有怪物按意图参与移动/追击，`fixed` 只保留诊断并在怪移动时 `warnOnce` 说明「语义未实证」 | 任务描述 + t55；`.map` 约 99.4% 行带 `[fixed]` 且常与 `[normal]` 共存（t55 统计）；t3 U7：`[fixed]/[ratio]` 玩法语义未实证 | 无（已撤销） | 保留；后续若从 PC 实证到 `[fixed]` 语义，再按数据化方式接入（不可再「仅凭标记就禁移动」） | — |
| C-02 | C | `mapParser.ts:5/13/105-125`（`spawnIndex` 行号含无效行）；`dungeonEngine.ts:1034-1058`（按 `spawnIndex` 匹配 `.map` 槽位，未用槽位时回退） | `spawnIndex` = `[monster]` 段内数据行号（含不满足 Java 加入条件的无效行占号）；引擎按 `sp.spawnIndex` 找 `.map` 行，而不是按数组下标；找不到时用未占槽位 | 与 Java `DungeonCatalog.java:323-356` 对齐（mapParser 文件头、t8/ROOM-02）；t49 修正 | 无（实现正确） | 保留；补单测（无效行占号样本、重复 spawnIndex） | — |
| C-03 | C | `dungeonEngine.ts:1071-1078`（保留 `.map` 原坐标；越界只 `warnOnce('t49mobout:…')`）；`:1057-1060`（取 spot 的 x/y） | 出生点使用 `.map` 行坐标，不 clamp 到 walkRect；越出可走矩形只告警 | t49 从实测/协议推得（服务端/PC 用 `.map` 坐标）；`.map` 行是数据源 | 无（数据忠实） | 保留；若 PC 实证需要 clamp，再改为显式配置 | — |
| C-04 | C | `monsterAi.ts:164-172`（`attackSpeedPermilleBase = resolveCoef('monster.attackSpeed.permilleBase')`，`attackSpeedScale = raw/permilleBase`）；ch12.profile `monster.attackSpeed.permilleBase = 1000 verified` | `.mob [attack speed]` 千分比（1000=100%）→ 除以 verified 基准 1000 得 scale；缺失走回退 1000 并告警 | t3 §3.1（`.mob [attack speed]` 1000=100%） | 无（单位口径正确）。**缩放方向（duration ÷ scale）仍是 provisional** → D-04/D-05 注明 | 保留 | — |
| C-05 | C | `dungeonEngine.ts:4202-4271`（`stepMeleeFrameHitFor`：`sampleFrameBoxes(ani.frames, animClock)`、`boxToWorld`、`damageSingleMonster`）；`physicsProfile.ts:1077-1091`（`sampleFrameBoxes`） | 近战（含 attack3 帧 2/3、冲刺/跳跃有框动作）按 `.ani` 0x0F 帧框做 X/Z 判定；每动作 `hitMobs` 去重 | t2 §4.3：attack3 帧 2/3 攻击框为 PVF 实测；t49 帧级判定（BOX-01/06） | 无（帧框数据正确）；但 fallback 帧窗 2..5/无框分支是自造 → B-10 | 保留；继续把其余技能接帧框（见 B-07） | — |
| C-06 | C | `battleTiming.ts:228-246`（`mobAttackBoxAt`：`facingLeft ? x-reach : x`，`w=reach`）；`dungeonEngine.ts:4570/4594-4601`（用 `facingLeft`、`reach`、`halfDepth`、`height` 构盒） | 怪物攻击盒「单侧朝前」：面向左 `x=[x-reach,x]`、面向右 `[x,x+reach]`（t49 修正；旧为对称 `x±reach`，背对也能打到身后） | t49 修正说明 + t2 §4/BOX-05 | 无（实现正确） | 保留 | — |
| C-07 | C | `physicsProfile.ts:730-763`（`resolveBasicAttackHit`：`.atk` 就绪取 `damageReaction/liftUp(px/s)/damageBonus/pushAside`）；`battleTiming.ts:321-348`（`resolveMotionAttackHit` 同源）；`dungeonEngine.ts:2194-2202`（`.atk` 未就绪回退 `lineA.attackFallbacks` 并 `warnOnce`）；`:1892-1897`（`motionAttackHit`）；`:2186-2190` | 普攻/冲刺/跳跃 `.atk` 命中参数优先取 PVF 值；未就绪时显式回退 profile `attackFallbacks` 并告警（`[line-a] 普攻 … .atk 未就绪`）；`damageReaction` 归一（`battleTiming.ts:329-331`） | t2 §2.2（`[damage reaction]`/`[lift up]`/`[damage bonus]`/`[push aside]` 标签→偏移）；t49 数据化；回退表来源 `lineA.attackFallbacks` | 无（数据入口正确、回退有告警）；但 `damageBonus` 的「乘区」组合仍是 provisional（D-01） | 保留 | — |
| C-08 | C | `main.ts:429-494`（`resolvePhysicsVersion` / `probePvfStructureFromManifest` / `loadPhysicsProfileDetailed` / `showVersionReject`）、`:522-529`（pvfWorker 版本结果 `mode`/`engineConstantsAllowed` 门禁）；`physicsProfile.ts:588-696`（`resolvePhysicsVersion`/`identifyPhysicsProfileId`） | 版本身份以内容指纹（`Script.pvf`/`DNF.exe` sha）为准；`rejected`/`pvf-only` 拒绝进入依赖引擎常量的玩法（不套用 A12 常量）；`drifted`/`compatible` 告警后使用 | t6/t11：`version-profile` 契约、A5 draft `engine=null` 禁继承；换 PVF 兼容设计 | 无（机制正确）；但告警仅 `console.warn`（告警可见性，见 D-13） | 保留；把 warnings 接到可见诊断面板（见 D-13） | — |
| C-09 | C | `physicsProfile.ts:937-1002`（`computeHitReaction` 结构：reaction1/2/else、decay 分支、warning for reaction=3）；`dungeonEngine.ts:4393-4398`（`hit.warnings` 去重输出 `hitwarn:`）；`:4609-4615`（玩家） | 受击处理的**结构**（重/轻反应、else 分支、减速、reaction=3 告警、hit warnings 去重）按 t1 §5.2 实现；数值来源另见 B-02/D-08 | t1 §5.2（`sub_5062F0` 结构）；`hit.warnings` 的 `reaction=3` 告警已登记（`physicsProfile.ts:957-963`） | 无（结构正确）；数值 provisional → B-02；`decaySwitch` 语义未确认 → B-03 | 保留；数值按 B-02 接告警/校准 | — |
| C-10 | C | `dungeonEngine.ts:4416-4440`（起身无敌/无敌窗）；ch12.profile `engine.hit.standUpInvincibleMs.pve=500`；`physicsProfile.ts:1032-1037`（`standUpInvincibleTicks`）；`dungeonEngine.ts:4470-4480`（`m.wokeUp → invulnMs=standUpInvincibleMs.pve`） | 倒地起身给 `standUpInvincibleMs.pve`（500ms）无敌；无敌期间不受伤害/受击 | t1 §5.2 / ch12.profile engine 段（静态实证）；engine 值来自已验证 profile | 无（数值已验证） | 保留 | — |

---

### 3.4 D 类（已显式回退 + 告警 + 登记，可接受但列出）

| ID | 类别 | file:line | 当前行为 | 实证状态/来源 | 风险 | 建议/requiredFix | 优先级 |
|---|---|---|---|---|---|---|---|
| D-01 | D | `combat.ts:24-105`（`PROVISIONAL_FALLBACKS` 全表）、`:122-143`（`resolveCoef`：provisional 告警、缺失走回退表 + `fallbackUsed`）；引擎输出：`dungeonEngine.ts:2296`、`:4335`、`:4563`、`:4690` | 暴击率 0.28、暴伤 1.5、背击倍率 1.08、伤害浮动 0.92–1.08、技能等级式 1.65+0.13Lv、冷却 700/25000/2400、MP 16+3L、`damagePercent=100`/`damageBonus=0`/`absoluteDamage=0`/`skillMultiplier=1`、monster 公式系数、attack 时序系数等**逐项走 `resolveCoef`**：unverified → 使用回退表值 + 写 `warnings`/`fallbackUsed`，引擎 `warnOnce('combat:'+w)` 打印一次 | ch12.profile `combat.*`/`monster.damage.*` 均为 `unverified`；t2 §5.3 公式未定位；回退表 source 注明 web 现状 | 数值与 PC 不一致（但行为可见告警）；**背击暴击率=0 的语义错误另见 A-02**；`variance.damageRoll` 配置失效见 B-21 | 保留回退表与告警；按 A-02/A-08/A-09 修语义；校准后逐项更新 profile status；补单测（每项回退值/告警文本） | P2（多数）；A-02/A-08/A-09 为 P0/P1 |
| D-02 | D | `monsterAi.ts:532-566`（`computeMonsterMaxHp`：hpBase/hpPerLevel/hpPerLevelSquared/diffMul/bossMul/champMul/levelScale/hpMin 皆 `resolveCoef`；`:561-562` 无条件 `warnings.push` + `provisional:true`）；`dungeonEngine.ts:1104-1106`（`warnOnce('mobhp:'+w)`） | 怪物 HP 公式 `(hpBase + lv²*hpPerLevelSq + lv*hpPerLevel) * diffMul * roleMul * levelScale * mobHpScale`，基线 95/38/7.5/0.35/3.8/1.85/1.35/60，全部经回退表并告警；每次构造 HP 的 warnings 被 `warnOnce` 去重 | ch12.profile `monster.damage.*` unverified；t3 §2 公式未定位；`mobhp:` 告警可见 | 数值偏差可见；`[HP MAX]` 缩放本身应归 A-03；role 1/2 同倍率见 A-13 | 保留；按 A-03/A-13 修语义；校准后替换系数 | P2（公式回退本身可接受） |
| D-03 | D | `monsterAi.ts:575-597`（`computeMonsterAttackDamage`：attackBase 12/attackPerLevel 4.5/attackDifficultyMul 0.25/minAttack 6/diffMax 4 走回退；`:593-594` push warning + `provisional:true`）；`dungeonEngine.ts:4605-4606`（`warnOnce`） | 怪物对玩家伤害 `max(6, round((12 + lv*4.5) * (1 + diff*0.25)))`，回退表 + 告警 | 同 D-02；t3 §2：PC 由 `.atk`/`.skl` 驱动 | 数值偏差可见；`.atk` 数据未接（E-06） | 保留；接 `.atk` 数据后替换（E-06） | P2 |
| D-04 | D | `monsterAi.ts:147-193`（`resolveMonsterProgression`）：`:156-160`（缺 move speed → 300 + warning）、`:161-162`（`toPxPerSec` 1.0 回退告警）、`:164-172`（attack speed 缺 → 1000 + warning）、`:175-190`（`pick()`：attackDelay 1500/think 500/dest 500，缺失走回退表并告警）；引擎 `dungeonEngine.ts:4690` `warnCombatOnce(decision.warnings)` | `.mob` 缺失/非法时用回退表（300 px/s、toPx 1.0、1000‰、1500/500/500ms）并有 `warnings`/`fallbackUsed`；`attackDelay`/`think`/`dest` 从 `.mob` 读取（数据优先） | ch12.profile `monster.moveSpeed.toPxPerSec`/`rhythm.*` unverified；回退表 source 标明 web 现状 | `moveSpeed` 的 `toPxPerSec` 语义（是否再缩放）未定位 → 速度可能整体偏移，但有告警；`think/attackDelay` 语义本身是未实证推断（A-06） | 保留回退；`toPxPerSec` 校准（t3 U4）；think 节拍见 A-06 | P2 |
| D-05 | D | `monsterAi.ts:303-491` 的 `need()`（`:306` 等）：`:338-350`（windup 220 / total 520）、`:352`（verticalTolerance 28）、`:390-391`（downMs 620 / hitstunFallback 320）、`:408`（hitPoint）、`:415-417`（jitter 0.75/0.35）、`:441`（发起条件）、`:459`（chaseFactor 0.85 / chaseDyLimit 20）、`:462-465`（moveStop 12/6、yScale 0.65）、`:411-418`（attackDelay÷scale × jitter） | 全部走 `need(key)` → `resolveCoef` → 回退表 + `warnings`/`fallbackUsed`；`decision.warnings` 由引擎 `warnCombatOnce`（`:4563` 攻击中、`:4690` stay/move）输出一次 | ch12.profile `monster.*` 多数 unverified；回退表 `ext:*` 值 source=web 现状；t3 §3/§4 | 数值与 PC 不同（但告警可见）；windup 语义（A-05）、think 语义（A-06）、Y 容差 28 未实证 | 保留回退；按 A-05/A-06 修语义；校准后替换；补单测（decision 各分支） | P2 |
| D-06 | D | `monsterAi.ts:92-104`（`resolveMonsterReach`：profile provisional 告警；无 profile/c或回退 → `resolveCoef` 72/180 + warning + fallbackUsed） | reach 回退到 72（近战）/180（远程），逐项告警；profile 有 provisional 值时告警使用 | 回退表 `monster.reachPx.melee/ranged` 72/180（web 现状）；t3 §6.1：攻击判定由 `.atk`/`.ani` 框驱动 | 数值偏差可见 | 保留；`hit info` 分支（A-04）与 `.ani` 分支（A-06）需修 | P2 |
| D-07 | D | `monsterAi.ts:658-739`（`resolveHurtDims`）：`:674-678`（采用 `.ani` 0x0E → warning + `fallbackUsed 'ext:mob.hurt.aniDamageBoxes'`）、`:683-693`（halfW 缺失回退 22 + warning；width → halfW 无告警，但 `minHalfW` 走 `resolveCoef` → 告警）、`:701-706`（depth → halfH + provisional warning + `depthAdopted`）、`:707-711`（depth 缺失回退 16 + warning）、`:713-723`（height 回退 76/28/92 + warning）；引擎 `dungeonEngine.ts:4281-4288`（`mobHurtDimsOf` 输出 `hurtdims:`）、`:4305-4310`、`:4575-4580` | `.ani` 0x0E → halfW/height 优先（provisional 告警）；`.mob/.chr depth` → halfH（provisional 告警 + `ext:*depthAdopted` 登记）；缺省 halfW 22/halfH 16/height 76（怪）/28（down）/92（玩家）并告警；`floatingHeight` 仅回传渲染不参与 hurtbox | ch12.profile `ext:mob.hurt.*`/`ext:player.hurt.*` 全部 web 现状；t48 语义未逐项实证（`0x0E`→hurtbox、depth→halfH） | hurtbox 尺寸偏差（可见告警）；`halfW = max(22, round(width/2))` 的 22 下限未实证（属于回退表，有告警） | 保留回退与告警；实证 0x0E/depth 语义后更新；补单测（不同 width/depth/0x0E） | P2 |
| D-08 | D | `physicsProfile.ts:957-963`（reaction=3 告警，`specialReaction3` 未反编译）；`dungeonEngine.ts:4393-4398`（`hit.warnings` → `warnedKeys` 去重 `console.warn('[line-a] …')`）；`:4623`（`pHit.warnings`） | `damage except human`（reaction=3）走 else 分支并告警（每次去重）；`computeHitReaction` 的 warnings 输出 | `specialReaction3.enabled=false`（ch12.lineA.json，`sub_56CE30` 未反编译）；t1 §5.2 | 可接受（已禁用 + 告警） | 保留；反编译 `sub_56CE30` 后再启用 | — |
| D-09 | D | `battleTiming.ts:275-290`（`resolvePlayerHurtFeedback` 总是 `warnings.push('[t49] 玩家受击反馈…provisional')`、`provisional:true`）；`dungeonEngine.ts:4624-4632`（`warnOnce('t49:'+w)`） | 玩家受击硬直/击退（`hitstunMs`、`knockbackMs`、`knockbackAccel`）由 `hitStopRaw` 的 delay 与 `knockbackDefault` 推导，有总告警（每文案一次） | t3 U6/ t49 注释：玩家受击公式未定位；`knockbackDefault=400` 为 t1 静态实证；`hitStopRaw=60` provisional | 数值偏差可见；输入基值 provisional（B-02） | 保留告警；基值按 B-02 统一告警/校准 | P2 |
| D-10 | D | `battleTiming.ts:49-64`（`resolvePlayerSpeedScale` 每次消费都告警 provisional 规则）、`:129-163`（`resolveBasicAttackTiming`：`.ani` 基时长；未就绪回退 240/320/310 + warning；÷scale）、`:194-211`（`resolveSkillActionTiming`：casting/attack scale + warnings）；`dungeonEngine.ts:1872`（`t49:${w}`）、`:3038`（`t49:${w}`）、`:3048`（`t49:cast-rule`） | 玩家 attack/cast speed 千分比 → `scale=attr/1000`；动作时长 = 基时长 ÷ scale（provisional 规则，t52 起**每次消费都告警**）；`.ani` 未就绪 → 回退 240/320/310ms + warning；读条 `[casting time]` 用 castSpeed 缩放、读条期间冻结动作时钟 | t48 核对：`attackSpeed = getInt16(/10)` 还原 `.chr` 千分比；**「÷scale」无 PC EXE 实证**（battleTiming 头部注释、t52 补告警）；t1 §8.2 | 攻速/施放对动作/读条的影响与 PC 不同（可见告警）；`[casting time]` 2 值插值见 A-09 | 保留告警；t4 校准动作/读条缩放；补单测 | P2 |
| D-11 | D | `physicsProfile.ts:741-763`（`resolveBasicAttackHit` 回退表 `lineA.attackFallbacks`）；`battleTiming.ts:306-348`（`MOTION_ATTACK_FALLBACKS` + `resolveMotionAttackHit` warning `[t49] dashattack 的 .atk 未就绪…`）；`dungeonEngine.ts:1892-1897`（`motionAttackHit` 输出 `t49:${w}`）、`:2194-2202`（`atk-fallback:` warnOnce） | 普攻/冲刺/跳跃 `.atk` 未就绪时用显式回退表（剑士/枪手实际 PVF 值；`gunner.attack3` 暂用手炮子弹 `.atk` jumpbullethandcannon 实测值作占位）并 `warnOnce`；就绪后即用 PVF | ch12.lineA.json `attackFallbacks` source 注明；t48/t49 注释；`gunner.attack3` 非手炮第 3 段仍是 provisional（profile source 标注） | 仅 `.atk` 未就绪窗口生效（通常很短）；手炮 attack3 占位值可能错 | 保留告警；`gunner.attack3` 单独接 `.atk`（手炮第三段数据路径）；补单测 | P2 |
| D-12 | D | `dungeonEngine.ts:4564-4567`（`t55:mob-attack-timing`）、`:4590-4593`（`t52:mob-atk-y`）、`:4710-4713`（`t55:think-intent`）、`:2919-2921`（`t55:skill-rect-fallback`）、`:3048`（`t49:cast-rule`）、`:3035`（`t52:skill-spec-missing`）、`:4647`（`t49:hurt-anim`）、`:1074-1077`（`t49mobout:`）、`:4746-4749`（`t55:fixed-not-immobile:`）、`:1985-1988`（`t55:jump:gunner-bullet`）、`:2149-2152`（`t49:jump:gunner-bullet`? 枪手 jumpattack 子弹路径，t55 已改） | 上述一次性/每怪一次 `warnOnce` 覆盖 t55/t52/t49 的 provisional 行为并说明「未实证」 | t49/t52/t55 注释与既有文档；`warnOnce`（`:720-724`）去重 | 可接受（有告警），但**部分告警所述行为本身是 A/B 项**（如 A-05/A-06/A-11/B-07/B-09/B-10） | 保留告警；把告警接到诊断面板（见 §4.2）并逐项关闭对应问题 | — |
| D-13 | D | `main.ts:469`（`vres.warnings` console.warn）、`:487`（`matched!=exact`）、`:494`（`loadRes.warnings` 去重输出）；`physicsProfile.ts:214-310`（parse 时对缺失/非法/缺失 attackFallbacks 告警，`laWarnings`） | 版本/物理 profile 加载的 warnings 只在启动时 `console.warn`；`pvf-only/rejected` 有遮罩拒绝（C-08） | t6/t11 版本契约；t46 线 A | 告警只进控制台 → 玩家/测试不易发现（告警可见性缺陷，本条即登记）；`provisional` 字段存在时**不产生** warnings → B-02/B-03 | 启动/副本内建立诊断面板（或 `/webplay` 调试页）显示版本、profile status、`uncertain/provisional` 与 warnings；把 B-02/B-03 接进去 | P2 |
| D-14 | D | `combat.ts:386-425`（`resolveCooldown`：缺 cool time → 2400 + warning；clamp 700..25000 走 `resolveCoef` + warning；`weaponCooldownMul` 已实现）；`:511-538`（`resolveMpCost`：缺 consume MP → 16+3L + warning；`weaponMpMul` 已实现）；`dungeonEngine.ts:2278-2293`、`:2296`（`warnOnce('skill:'+w)`） | 技能 CD/MP 从 `.skl` 数据（`coolTimeMs`/`consumeMp`）→ `resolveSkillSeriesValue`；缺数据走回退表（2400 / 16+3L）+ `resolveCoef` 对 clamp 700/25000 告警；`commandAdvantageRaw` 由 spec 传入 | t2 §3.1/§3.3：`.skl` 为数据入口；clamp/default 为 web 现状（回退表 unverified）；`weapon*Mul` 已实现但未传（E-07） | 数值偏差可见（有告警）；2 值插值语义（A-09）与 advantage（A-10）是推断 | 保留；按 A-09/A-10 修语义；传 `weaponCooldownMul/weaponMpMul`（E-07） | P2 |
| D-15 | D | ch12.lineA.json：`hitstop.ticks=0`、`groundBounce.enabled=false`、`specialReaction3.enabled=false`；`dungeonEngine.ts:4174-4175`、`:4270-4271`（仅 `ticks>0` 才启用顿帧）；`physicsProfile.ts:1185-1189`（groundBounce 仅在 enabled 时）；`:994`（decaySwitch） | 未定位的独立顿帧/落地 Z 弹跳/reaction=3 特殊分支默认**禁用**并配置化；启用时按配置行为 | t1 §8.1（独立顿帧未定位）；ch12.lineA.json 注释（`uncertain:true` / 无 PC 静态证据） | 无（默认禁用）；`decaySwitch` 语义未确认但默认 true（见 B-03） | 保留；等 t4 校准后按 profile 开启；补单测（非零配置） | — |

---

### 3.5 E 类（应数据化但尚未做 / 已解析未消费）

| ID | 类别 | file:line | 当前行为 | 实证状态/来源 | 风险 | 建议/requiredFix | 优先级 |
|---|---|---|---|---|---|---|---|
| E-01 | E | `mapParser.ts:56-67`（tags 正则收集；`isRatio/isNormal` 解析；`isChampion/isSuperChampion`→role）、`:78-84`；`pvfCatalog.ts:1264-1268`（映射进 `MapMonsterPlacement`）；`dungeonEngine.ts` 仅用 `isFixed`（诊断）/`isBoss`（槽位匹配） | `[ratio]`/`[normal]` 字段解析后**无任何消费**；`[half]`、`immune-*` 等未解析（只进 `tags` 数组）；`[champion]/[super champion]` 只通过 `role` 用于 `isChamp` 槽位匹配，不参与 HP/攻击（HP 用 `sp.role`） | t3 U7：`[fixed]/[ratio]` 语义未实证；t8/ROOM-02：`kindOrRole` 才定 role；`[half]/immune-*` 未在 t2/t3 找到语义 | 这些标记若在 PC 有玩法语义，Web 完全不生效（`ratio`/`half`/`immune` 类怪行为缺失） | 先实证语义（t3 U7 补充）；未实证前**只能解析、不得臆断**（保持现状）；在 `MapMonsterPlacement` 文档/诊断输出「未消费标记」清单；补单测：解析 tags 不变 | P2 |
| E-02 | E | `mapParser.ts:54`（`z = strictInt(tokens[5]) ?? 0`）；文件头 `:7`（p[5] 起仅兼容旧客户端字段，Java 不读）；`mapParser.ts:47-53`（只读 p[0..4]） | `.map [monster]` 列 5..7：仅 p[5] → `z`（兼容字段，不参与玩法校验）；p[6]/p[7] 未解析；Java `DungeonCatalog.java:323-356` 只取 5 列 | t5/Java 对账（`p[0..4]` 为 mobId/relativeLevel/levelParam/x/y）；`.map` 列 5..7 语义未确认 | 若 PC 使用第 6/7 列（z/朝向/标记等），Web 忽略 → 出生位置/行为缺失 | 用 `.map` 样本 + PC 实测确认列语义；暂不做行为；在解析诊断中标注未被消费的列；补单测 | P2 |
| E-03 | E | `mapParser.ts:50-51`（`relativeLevel`、`levelParam`）；`pvfCatalog.ts:1254-1261`（映射 `champType`/`relativeLevel`/`levelParam`）；`dungeonEngine.ts:1081`（`lv = Math.max(1, sp.level \|\| 1)`） | `.map` 的 `relativeLevel`（第 2 列 ≠0）与 `levelParam`（第 3 列）被解析并映射，但引擎怪物等级只取 `sp.level`（0:29）；两者关系（relativeLevel 时= basis+levelParam）未实现 | mapParser 注释：`p[1] relativeLevel 标志`、`p[2] levelParameter`（Java 只取 5 列，等级语义待对齐）；t3 §6.4 | 若 PC 用 `.map` 等级参数（相对等级）而 0:29 `sp.level` 与之不同 → 怪物等级/属性错 | 实证 relativeLevel/levelParam 语义与 `sp.level` 的关系；如 PC 用 `.map` 列，则在 `spawn` 时按 `basisLevel + levelParam` 计算并告警；补单测（relative × absolute） | P2 |
| E-04 | E | `mobParser.ts:104`（`parseAiPattern`）、`:319`（`case 'ai pattern'`）；`pvfCatalog.ts:402`（`aiPattern?: Record<string,string[]>`）、`:3034`（映射）；`dungeonEngine.ts`/`monsterAi.ts` 无 `aiPattern`/`.ai` 引用（grep 仅解析/映射） | `.mob [ai pattern]` 解析为「难度 → [Event,DestinationSelect,Action,MoveMethod] 的 `.ai` 路径」，但**未加载 `.ai` 文件、未解释脚本**；`decideMonsterAction` 是自造状态机；PC 由 `.ai`/`CNRDAIThink` 驱动 | t3 §4/§6：`.ai` DestinationSelect/CNRDAIThink 是 PC 状态机；`dungeonEngine.ts:4694` 注释「PC 的 .ai/CNRDAIThink 未接」 | 怪物 AI 与 PC 完全不同（追逐/攻击/移动方式/巡逻）；换 PVF 的 `.ai` 也不生效 | 加载 `.ai` 并解释（或至少接 `[ai pattern]` 的移动方式）；短期把「未接 `.ai`」作为显式回退与诊断输出（已有 think-intent 告警但不覆盖 `.ai` 缺失）；补单测/对照样本 | P2（核心玩法缺口，若 t20 排期可升 P1） |
| E-05 | E | `monsterAi.ts:128-132`（`MonsterProgression` 字段 `cooltimeMs/sightPx/visionPx/warlike/keepDistancePx`）、`:206-210`（复制）、`dungeonEngine.ts:1088-1092`/`:4810-4818`（`MonsterCaps`）；`decideMonsterAction`（`monsterAi.ts:303-491`）**不引用**这些字段；`weight` 同样（`monsterAi.ts:196-216` 不复制 weight） | `sight`/`vision`/`warlike`/`keepDistanceWithTarget`/`cooltime`/`weight` 解析进 caps/progression 但**没有行为**；`decide` 只用位置、reach、tolerance、cooldown、moveSpeed 等 | t3 §3.1：字段存在；语义（视野/仇恨/保持距离/权重）未定位；`t48` 只做数据搬运 | 这些怪行为（视野、警戒、保持距离、cooltime 轮换）全不生效；`weight` 已从旧 `weightScale` 公式移除后无替代 | 逐个实证字段语义后接入 `decide`；在 `MonsterProgression.warnings`/诊断中输出「已解析未消费字段」；补单测（给 keepDistance 时行为应改变） | P2 |
| E-06 | E | `dungeonEngine.ts:4328-4332`（`computeDamage` 调用只传 `profile/attackPower/backAttack`，**未传 `atk`/`skillMultiplier`/`skillFlatBonus`/`skillLevel`**）；`combat.ts:273-280`（`damagePercent/damageBonus/absoluteDamage` 走 `resolveAtkNumber` 回退 100/0/0）；`atkParser.ts:42-69`（`attackType/attackKind/ignoreDefense/element/damage/damageBonus/absoluteDamage/criticalHit/stuck/knuckBack/bounce/forceHitStunTime/weaponDamageApply/attackEnemy/attackDirection/hitDirection/hitInfo`）；`pvfCatalog.ts:458-489` | `.atk` 的 `[damage]`/`[absolute damage]`/`[damage bonus]`（computeDamage 路径）**从未被传入**（普攻另有 `composeBasicAttackDamageTs` 用 `damageBonus`）；`[attack type]`/`[weapon damage apply]`/`[attack enemy]`/`[elemental property]`/`[active status]`（属性/概率/持续）/`[critical hit]`/`[stuck]`/`[knuck back]`/`[bounce]`/`[force hit stun time]`/`[attack direction]`/`[hit direction]` 等已解析但无消费（仅 `hitWav` 用于可破坏物音效、`stuck` 用于投掷物粘附、`damageReaction/liftUp/pushAside/damageBonus` 用于普攻命中） | t2 §2.2：`.atk` 标签→偏移映射（数据入口高，t2 §7 #1–#3 合成公式低）；t2 §2.2 全表；atkParser 只解析 6 个旧字段+部分扩展 | 怪物/普攻/技能的属性、元素、暴击标签、击退/浮空/硬直/吸蓝/吸血、`damage` 百分比与绝对伤害都不生效或走回退（有告警）；伤害/状态与 PC 系统性偏差 | 统一接线：`computeDamage` 传入 `.atk`（把 `damage` 映射到 `damagePercent` 或改参数名），技能伤害走同一合成；逐字段接属性/元素/状态（按 t2 §2.2 t4 校准）；移出未用字段到诊断清单；补单测（每字段对伤害的影响） | **P1**（本审计最大的「已解析未消费」缺口） |
| E-07 | E | `dungeonEngine.ts:2278-2293`（`resolveMpCost` / `resolveCooldown` 调用只传 `commandAdvantageRaw`，**未传 `weaponCooldownMul`/`weaponMpMul`**）；`combat.ts:365-366/405-407`（`weaponCooldownMul` 已实现）、`:433/526`（`weaponMpMul` 已实现）；`pvfCatalog.ts:437`、`sklParser.ts:61/220` | `.chr [weapon skill info]` 对应物理/魔法冷却倍率、MP 倍率在 `combat.ts` 有实现，但引擎**从不传入** → 永远按 1（无武器倍率、无告警）；`[skill command advantage]` 只传 adv 的 `mpRaw`/`cooldownRaw` | t2 §3.3/§6：`[weapon sk…]` 冷却/MP 倍率是数据入口；`combat.ts` 的 API 已设计 | 技能 MP/冷却与 PC 不同（缺武器/职业倍率）；换武器/职业无差异 | 从 `pctx`/`.chr` 读取武器 skill info 的冷却/MP 倍率并传入；补单测（倍率 ≠ 1 时 CD/MP 变化） | P2 |
| E-08 | E | `combat.ts:447-477`（`applyAttributeReadScale` ×10.0、`statusPermilleToRate` ×0.01、`applySkillFlatScale` ×0.9）、`:491-509`（`rollHitVariance` 0.9–1.1 / 0.8–1.2 区间）；ch12.profile `combat.scales.attributeRead/statusRate/skillFlat`、`combat.variance.horizontal/vertical` 均为 `verified`；`ch12.lineA.json` `floatRandom.vertical/horizontal`（source 明示「仅配置记录、运行时未消费」） | 这些 helper 与 profile 的 verified 系数**未被引擎调用**（grep：dungeonEngine/main 无调用）；击退/浮空随机浮动（t1 §1.1 的 verified 区间）没有应用到 `vx`/`vz`；属性 ×10 / 状态千分比 / 技能压平缩放亦未接 | t1 §1.1（dbl_10D6538/5540 0.9~1.1、dbl_10D6548/5550 0.8~1.2）；t2 §5.2（flt_10DC9CC=10.0、flt_10C26DC=0.01、flt_10DC1C0=0.9，均为 verified） | 已实证的随机浮动/属性缩放/状态率/压平缩放不生效 → 命中/击退/受击数值与 PC 不同（且「verified 配置闲置」造成“已数据化”假象） | 接 `rollHitVariance` 到击退/浮空初速（vx/vz）、`applyAttributeReadScale` 到属性读入、`statusPermilleToRate` 到 `[human active status rate]`、`applySkillFlatScale` 到 `.skl` 属性压平；`floatRandom` 与 `combat.variance.*` 二选一统一；补单测 | P2 |
| E-09 | E | `monsterAi.ts:494-510`（`resolveMonsterHitstunMs`：offset 520 − rec*0.22，clamp 220..560，缺 hitRecovery → 500，均回退表 + warnings）；grep：全仓仅此定义、**无调用**；引擎实际用 `computeHitReaction`（`dungeonEngine.ts:4393-4397`）与 `.mob hitRecovery` | 怪物受击硬直函数已实现但**死代码**；服务器/文档说「怪物硬直可能沿用玩家公式」未证实，运行时走 hitStopRaw/玩家式延时 | t3 U6：怪物是否沿用玩家受击公式未证实；`monster.hitRecovery.*` 系数为 provisional（回退表） | 怪物受击硬直（199ms）与 `.mob [hit recovery]` 公式脱节；死代码误导维护 | 二选一：接入 `resolveMonsterHitstunMs`（若证据支持怪物用该式）或在运行时用 `.mob hitRecovery` 计算并告警；移除死代码；补单测（hitRecovery 变化 → 硬直变化） | P2 |
| E-10 | E | `dungeonEngine.ts:1018`（`def?.attackInfoPaths?.find(p => /\.atk$/i.test(p)) ?? ''`：**只取首个 `.atk`**）、`:1020`（`mobAtkPaths.push(full)`）；`:4771`（`const rel = m.def?.attackMotionPaths?.[0] ?? ''`：**只取首个 attack motion**）；`pvfCatalog.ts:388-402` | `.mob [attack info]` 的多条（通常每行对应一个 `[cooltime]`）、`[attack motion]` 多条（多段/多武器）被忽略，仅用第一个；`cooltimeMs`（monsterAi 206）也不消费（见 E-05） | t3 §3.1：`attack info`/`cooltime` 成对；t5 `.mob` 字段解析已支持数组；`cooltime` 每行 ms | 多段攻击/多武器怪物只会用第一段 `.atk` 与第一个动作 → 冷却轮换/第二段数据缺失 | 按 [attack info]/[cooltime]/[attack motion] 数组建立动作序列与选择策略；未实现前诊断「只使用了第 0 项」；补单测 | P2 |
| E-11 | E | `pvfCatalog.ts:2968`（`weight = parsed.weight ? Math.max(15000, parsed.weight) : 45000`）；`dungeonEngine.ts:1094`（`weight: def.weight`）、`:4821`（`monsterCapsOf`）；`monsterAi.ts:116-216`（`MonsterProgression` 不复制 weight，`decide` 不用） | `.mob [weight]` 解析并 clamp（下限 15000、缺省 45000）后传入 `MonsterCaps`，但**无消费**（旧 `weightScale=45000/weight` 击退公式已移除，新公式未替代） | t3 §3.1：`weight` 与击退/硬直相关（旧公式）；t48 移除旧公式后未接替代 | 体重较重/轻的怪物击退距离无差异（与 PC 不同） | 按 t3/t4 实证 weight 在击退/硬直公式中的作用后接入；把「weight 已解析未消费」写入诊断（B-19 的下限告警也需补） | P2 |
| E-12 | E | `dungeonEngine.ts:4165-4170`（`applyHitboxDamage` 对盒内每个怪调 `damageSingleMonster`，无「每动作/每帧一次」限制）；`:4257`（`melee.hitMobs.add` 每动作去重）；`:4568-4569`（`attackDidHit` 单一标志）；`:4570` 起（怪攻击）；投射物 `hitMobIds`/`pierceLeft`（如 `:201?`? 探测字段 `hitMobIds: new Set()`/`pierceLeft`，搜索见 `:1996?`/`:2016`） | 命中激活/去重语义是自造：近战每动作每目标一次、技能每次调用全命中（无帧级激活/单次限制）、怪物攻击用单一 `attackDidHit`、投射物用 `hitMobIds`+`pierceLeft` | t1 §8.2 / t2 §2.2：EXE 的激活/去重函数未定位；`[is hit number increasing]`（+472）标签存在；t8 BOX-04 | 多段技能命中次数、穿透、重复命中去重与 PC 不同（DPS 偏差） | 把「每次激活命中一次」语义参数化（按 `.ani` 帧窗口/`.skl` 段数）；补 golden/录屏（多段技能每段次数、穿透数）；未实证前保留并告警 | P2 |
| E-13 | E | `dungeonEngine.ts:1559-1573`（副本消耗品只用固定 35%，无 PVF 读取）；`main.ts:1093-1110`/`:4486`（只发请求/减数量）；`analysis/pvf` 有 stackable 数据（t5 §6 `scripts/*.json` 等） | 消耗品效果（HP/MP 数值、冷却组、地图限制、`[waste]/[throw]` 等）**未读 PVF**；仅 1:47 成功由服务端判定 | 服务端 `1:47` 成功才执行 PVF 效果（t8 §2.2 / `1_47`）；`lastConsumable` 记录解析结果；t5 导出 stackable 数据 | 恢复量/冷却/限制与 PC 不符（并见 B-06 的时序问题） | 读取 PVF stackable 定义（`[use info]`/`[stat]`/HP/MP 恢复、冷却组、地图限制）；收到 `1:47` 成功后再应用；补单测与 E2E | P0（与 B-06 同批） |
| E-14 | E | `physicsProfile.ts:704-722`（`JOB_DIR` 8 职业硬编码）、`pvfCatalog.ts:498+`（`JOB_CONFIG`）、`dungeonEngine.ts:1877-1889`（`JOB_INFO_DIR`：0/2/5）、`:2301`（`isGunner = job 2 或 5`）、`:2848-2851`（技能 id/中文名） | 职业→目录/动作/技能分支的映射硬编码 8 职业与技能 id/中文名；换 PVF（A5 无 thief/atgunner 等）或改译名时失效 | t6 §6：硬编码 8 职业/密钥/OPFS 名；t11 裁决（A5 需重新逆向） | 换 PVF/A5 时职业/技能/资源路径错位；新增职业需改代码 | 按 t6 profile 的 `pvf.` 字段/职业表驱动；`authority.protocol.cmdKey` 替换 `A12_KEY`；补 profile 兼容测试（A5 draft） | P2（换 PVF 前提） |

---

## 4. 三张清单

### 4.1 必须修复（A 类全部 + B 类全部 + 相关 E 项；按优先级排序）

| 批次 | ID | 级别 | 一句话 requiredFix | 建议验收 |
|---|---|---|---|---|
| **P0** | A-01 | P0 | 删除 `isBoss` 自造兜底，仅 `sp.role===3`；HP 与显示用同一判定 | 单测：Boss 房最后一只普通怪不标 Boss、HP 无 bossMul；role 3 有 bossMul |
| **P0** | A-02 | P0 | 背击不得把主暴击率替换为 0；无 verified 时保持主暴击率/显式 policy | 单测：backAttack 无 profile 值时 critRate=0.28，不出现 `effectiveCritRate=0` |
| **P0** | A-03 | P0 | `.mob [HP MAX]` 不得当 ×100 百分比缩放（未实证前仅诊断/可配置 provisional） | 单测：goblin 70、foreman 800 的 HP 不再 ×0.7/×8（或按实证语义） |
| **P0** | A-04 | P0 | `.atk [hit info]` 不得当攻击距离；reach 链移除该候选（仅诊断） | 单测：hit info [a,b] 不改变 reach；`.ani` 无框 + profile 缺 → 回退 72/180 且告警 |
| **P0** | B-06 | P0 | 消耗品等 `1:47` 成功 ack 后再按 PVF 数值应用；失败不预加/回滚 | 单测 + 联调：失败不加血；成功按 PVF 数值回血并扣 1 个 |
| **P0** | E-13 | P0 | 读取 PVF stackable 数据（HP/MP 数值、冷却、地图限制） | 单测：技能表/用例数据 → 回血数值一致 |
| **P1** | A-05 | P1 | 命中时点语义（首个 0x0F 帧起点）标 provisional/可配置；`hitPoint` 改 `!attackDidHit && elapsed>=windupMs` | 单测：dt=16.7/100ms、windup=1；无框（total/2）有告警 |
| **P1** | A-06 | P1 | `.ani` 远端→发起阈值：输出 warnings/fallbackUsed，profile 可配 | 单测：warning 出现；阈值随 profile 变化 |
| **P1** | A-08 | P1 | `.skl [level info]` 列语义标 provisional 并输出 warning（row 存在也告警） | 单测：row[0]=150,row[3]=20 → warning + 伤害预期 |
| **P1** | A-09 | P1 | \[consume MP]/[cool time]/[casting time]\ 2 值插值标 provisional + warning；maxLevel 未知不得默认 2 | 单测：2 值 × maxLevel=5；maxLevel 缺失时行为/告警 |
| **P1** | A-14 | P1 | .mob [think term]/[destination change term] 不得在 .ai 未接时当追/停节拍：回退到每 tick 按 decision 行动或实现 .ai；保留 provisional 告警 | 单测：think=500/3000；玩家移动后怪不追旧目的地 |
| **P1** | A-11 | P1 | 受击动作按 `.atk [damage reaction]`/`.chr motion` 映射，不固定 damage1 | 单测：reaction=down → 正确动作 |
| **P1** | A-12 | P1 | 玩家受击硬直/击退保持告警并把 hitStopRaw 的 provisional/uncertain 在运行时输出 | 单测：hitStopRaw 变体 → delay/accel 变化 + warning |
| **P1** | B-01 | P1 | 意图块 yScale/stopDx/stopDy 走 `need()`/`resolveCoef` 或从 `decision` 输出；去 `?? 28` 静默 | 单测：profile 覆盖 yScale 时 decide 与 chase 同值 + warnings |
| **P1** | B-02 | P1 | lineA provisional（hitStopRaw/hitRecoveryMs/hitstunAfterHitMs/downTicks/liftUpVz.scale）运行时逐项告警/诊断；`parsePhysicsProfile` 对 uncertain/provisional 产 warnings | 单测：boot/首次消费出现对应 warnings；profile 变值 → 行为变化 |
| **P1** | B-03 | P1 | invuln/重力/backstep/jumpVz/decaySwitch/friction 同上（可见告警 + 校准清单） | 单测：同上 |
| **P1** | B-04 | P1 | 技能回退式走 `resolveSkillMultiplierFromLevelInfo` 以产 warning；`rawAtk`/`baseAtk` 自造下限移除或外置并告警 | 单测：Lv1 低属性不被托底；回退时出现 warning |
| **P1** | B-05 | P1 | 状态异常/潜能爆发数值接 `.atk [active status]` 或回退表并告警 | 单测：状态时长/附加伤害随配置变化 |
| **P1** | B-07 | P1 | 15 处 `applyHitboxDamage` 硬编码矩形：逐技能接 `.ani` 0x0F 帧框；过渡期登记 + 逐处 warnOnce | 单测：每个技能命中盒/帧窗；告警清单不含 15 处 |
| **P1** | B-08 | P1 | 14 处 `maxHoldMs` 字面量改 `.ani`/`.skl` 驱动；`:2962 :360` 回退告警 | 单测：技能持续 = 数据值 |
| **P1** | B-09 | P1 | 近战 Y 容差 42 移入 profile 并告警；按实证修正 | 单测：容差变体 → 命中边界变化；warning 出现 |
| **P1** | B-10 | P1 | fallback 框/帧窗 2..5 统一配置 + 逐处告警；帧窗需实证 | 单测：无帧框→fallback；帧 2..5 边界；warning 出现 |
| **P1** | B-11 | P1 | 技能倍率（20+ 字面量）入数据表/profile；过渡期登记 + 告警 | 单测：倍率来自数据；无字面量残留 |
| **P1** | B-12 | P1 | 技能运行时字面量（连发间隔/弹量/光束/反冲/爆炸/抓取倍率）入数据；登记告警 | 单测：连发间隔/弹量/伤害来自数据 |
| **P1** | B-13 | P1 | 枪手子弹资产（speed/range/pierce）与 `pierceLeft` 99/999 入数据；接 `.atk` 穿透 | 单测：射程/穿透数字来自数据；无 99/999 魔法数 |
| **P1** | B-18 | P1 | `[greed]` 门掩码编码需实证；非法字符/未知编码输出诊断；规则入 profile | 单测：A..P → mask 表；非法字符诊断 |
| **P1** | B-19 | P1 | `.mob` 缺省/clamp 走回退表 + warnOnce；下限外置 | 单测：缺字段 → warning + 已知回退值 |
| **P1** | E-06 | P1 | `computeDamage` 传 `.atk`（damage/damagePercent/absoluteDamage 等）并接 `attackType/element/active status/...` | 单测：`.atk` 字段生效；各字段对伤害/状态的用例 |
| **P2** | A-07 | P2 | 删除 #41/#34 学技能旁路，按服务端技能记录 | 单测：未学拒绝施放 |
| **P2** | A-10 | P2 | `[skill command advantage]` 单位/顺序告警 + 参数化 | 单测：adv=[10,20] → 预期 MP/CD |
| **P2** | A-13 | P2 | role 1/2/Boss HP 倍率独立/可配（实证后） | 单测：role 1/2/3 期望 HP |
| **P2** | B-14 | P2 | 出生朝向/交错/散布改为数据或告警；缺槽位不得静默散点 | 单测：缺槽位 → 数据缺失告警 |
| **P2** | B-15 | P2 | 连段倍率/连击窗/评分输入入数据并告警 | 单测：连段与窗口边界 |
| **P2** | B-16 | P2 | 抓取参数/无敌/末段伤害入数据并告警 | 单测：抓取→末段→落地 |
| **P2** | B-17 | P2 | 技能分支去中文名/id 硬编码，按 `.skl` 数据 | 单测：按 id/数据分支 |
| **P2** | B-20 | P2 | `isRanged` 只认 `[attack kind]` 枚举；去整文件正则 | 单测：注释含 range combat 不误判 |
| **P2** | B-21 | P2 | `resolveCoefRange('combat.variance.damageRoll', profile?..., …)` 传真实 profile | 单测：profile 区间生效 |
| **P2** | B-22 | P2 | 未知 damageReaction 输出诊断；按 code 处理 | 单测：未知反应有警告 |
| **P2** | E-07/E-11/E-14 | P2 | 传 weapon 倍率、接 weight、去职业/技能 id 硬编码（换 PVF 前提） | 单测 + profile 兼容 |

### 4.2 可接受但需标注（D 类 + 部分 C 类的边界声明）

| ID | 标注内容 |
|---|---|
| D-01 | 回退表逐项有 `warnings/fallbackUsed`；**背击暴击率 0 的语义错误已单列 A-02**；`damageRoll` 配置失效见 B-21 |
| D-02 | HP 公式整体 provisional + 全局告警；`[HP MAX]` 语义错误见 A-03；role 1/2 同倍率见 A-13 |
| D-03 | 怪物攻击伤害公式回退 + 告警；`.atk` 未接见 E-06 |
| D-04 | `moveSpeed` 300 / `toPxPerSec` 1.0 / `attackSpeed` 1000 / `attackDelay` 1500 / `think` 500 / `dest` 500 回退有告警；`toPxPerSec` 是否再缩放未定位（t3 U4）；think 节拍语义见 A-06 |
| D-05 | `windup 220/total 520/verticalTolerance 28/moveStop 12/6/yScale 0.65/chaseFactor 0.85/chaseDyLimit 20/jitter 0.75/0.35/downMs 620/hitstunFallback 320` 逐项 `need()` 告警；语义（A-05/A-06）另列 |
| D-06 | reach 回退 72/180 告警；`hit info`（A-04）/`.ani`（A-06）另列 |
| D-07 | hurtbox 回退（22/16/76/28/92）与 depth→halfH/0x0E 告警 + 登记；语义未实证 |
| D-08 | reaction=3 告警；`specialReaction3` 默认禁用 |
| D-09 | 玩家受击反馈总告警；基值 provisional 见 B-02 |
| D-10 | 攻速/施放 ÷scale 规则每次消费告警；`[casting time]` 2 值插值见 A-09 |
| D-11 | 普攻/冲刺/跳跃 `.atk` 未就绪回退告警；`gunner.attack3` 占位见 profile 注释 |
| D-12 | 各类一次性 `warnOnce`（t55/t52/t49）已输出；告警所指行为仍属 A/B 项，需逐项关闭 |
| D-13 | 版本/profile warnings 仅 console.warn；需接诊断面板（B-18/23） |
| D-14 | 技能 CD/MP 回退与 clamp 告警；2 值插值/advantage 见 A-09/A-10；weapon 倍率未传见 E-07 |
| D-15 | `hitstop.ticks=0`/`groundBounce.enabled=false`/`specialReaction3.enabled=false` 默认禁用（配置化）；`decaySwitch` 语义未确认见 B-03 |
| C-04 | 单位口径（1000=100%）正确；缩放方向 provisional（见 D-04/D-05 与 A-06） |
| C-05 | 帧框 X/Z 判定正确；fallback 帧窗/无框分支为 provisional（B-10） |
| C-07 | `.atk` 命中标签数据入口正确；`damageBonus` 乘区组合仍 provisional（D-01） |
| C-08 | 版本门禁正确；告警可见性需补（D-13） |

### 4.3 已实证 / 待数据化（C 类 + E 类）

| ID | 状态 | 下一步（数据化/遗留） |
|---|---|---|
| C-01 | 已修正（t55）：`[fixed]` 推断已撤销 | 等 PC 实证 `[fixed]` 语义后再决定是否消费；保持仅诊断 |
| C-02 | 已实证实现（spawnIndex 行号含无效行） | 加单测样本（无效行占号） |
| C-03 | 已实证实现（保留 `.map` 坐标 + 越界告警） | 若 PC 需 clamp，改显式配置 |
| C-04 | 已实证（`.mob [attack speed]` 1000=100%） | 缩放方向待 t4 校准 |
| C-05 | 已实证（0x0F 帧框/attack3 帧 2/3） | 其余技能继续接帧框（B-07） |
| C-06 | 已实证（单侧朝前攻击盒，t49） | 加单测（背对打不到身后） |
| C-07 | 已实证（`.atk` 命中标签读取、未就绪回退告警） | `.atk` 其余字段接入（E-06） |
| C-08 | 已实证（版本指纹 + pvf-only/rejected 门禁） | warnings 接诊断面板 |
| C-09 | 已实证（受击反应结构/告警去重） | 数值按 B-02/D-08 校准 |
| C-10 | 已实证（起身无敌 500ms，engine verified） | 加单测（起身无敌窗） |
| E-01 | 待数据化：`[ratio]/[normal]/[half]/immune-*` 未消费/未解析 | 实证 t3 U7 后再接；未实证前不臆断 |
| E-02 | 待数据化：`.map` 列 5..7 未确认 | 用 `.map` 样本/PC 实测确认列语义 |
| E-03 | 待数据化：`relativeLevel`/`levelParam` 未消费（用 `sp.level`） | 实证等级列与 `sp.level` 关系 |
| E-04 | 待数据化：`.ai`/`aiPattern` 未接（PC `.ai` 未加载） | 加载 `.ai` 并解释（DestinationSelect/CNRDAIThink） |
| E-05 | 待数据化：sight/vision/warlike/keepDistance/cooltime 不消费 | 逐个实证后接入 `decide` |
| E-06 | 待数据化（P1）：`.atk` 多字段未接；`computeDamage` 未传 `atk` | 统一接线并单测 |
| E-07 | 待数据化：weaponCooldownMul/weaponMpMul 未传 | 从 `.chr weapon skill info` 读取并传入 |
| E-08 | 待数据化：`rollHitVariance`/`applyAttributeReadScale`/`statusPermilleToRate`/`applySkillFlatScale` 未调用；`floatRandom` 未消费 | 接入 verified 系数 |
| E-09 | 待数据化：`resolveMonsterHitstunMs` 死代码 | 接入或用 `.mob hitRecovery` 计算并删除死代码 |
| E-10 | 待数据化：`[attack info]`/`[attack motion]` 仅取首个；`cooltime` 不消费 | 按数组建立攻击序列 |
| E-11 | 待数据化：`weight` 不消费 | 实证 weight 在击退/硬直的作用后接入 |
| E-12 | 待数据化：命中激活/去重语义未定位；单次/多段/穿透 | 按 `.ani` 帧窗口/`.skl` 段数参数化 + golden |
| E-13 | 待数据化（P0，与 B-06 同批）：消耗品效果未读 PVF | 读 stackable 数据 + ack 后应用 |
| E-14 | 待数据化（换 PVF 前提）：职业/技能 id/中文名/密钥硬编码 | 按 t6 profile 字段驱动（JOB/协议密钥/OPFS 命名） |

---

## 5. 修复顺序建议（给 captain 建任务用）

1. **P0 批（约 1 天）**：A-01（isBoss+HP 同源）、A-02（背击不替 0）、A-03（HP MAX 不 /100）、A-04（hit info 不作 reach）、B-06+E-13（消耗品 ack 后按 PVF，同一处改动）。这 6 项都是「玩家可见数值直接错」，修完即可消除最显性偏差。
2. **P1 语义批**：A-05/A-06/A-14（怪物攻击时序/请求距离/think 节拍语义 + 告警）、A-08/A-09（`.skl` 列/2 值插值语义 + 告警）、A-11/A-12（受击动作/玩家受击反馈）、B-01..B-14（lineA 全部 provisional 可见化；技能矩形/时长/倍率/连发/子弹入数据；近战容差）、B-18/B-19（`[greed]`、`.mob` clamp）。
3. **P1 数据化批**：E-06（`.atk` 接线——最大缺口）、B-21（damageRoll 接线）。
4. **P2 批**：A-07/A-10/A-13、B-15..B-17/B-20/B-22、E-01..E-05/E-07..E-14。
5. **通用治理**：把 `warnOnce` 的 console 告警接到可导出诊断（`/webplay` 调试面板 + `window.__webDiagnostics`），开副本时不清空（或按房间累计），并输出 profile provisional/uncertain 清单（D-13 / B-02 / B-03）。

**验收口径**：
- 每个 P0/P1 项必须有单测（node:test）覆盖「当前错误行为 → 修复后期望行为」；A 类项还要有「告警/登记」断言（`fallbackUsed`/`warnings` 含对应 key）。
- `ch12.profile.json`/`ch12.lineA.json` 每个 `unverified`/`provisional`/`uncertain` 字段都应出现在 §4.2/§4.3 的清单中（一次性对照表，禁止新增未登记项）。
- `docs/audit` 与 `docs/compare` 的 ID 可以交叉：A-01↔ROOM-02/AI-05、A-02↔DMG-02、A-03↔DMG-06/§AI、A-04/A-06↔BOX-05、A-05↔AI-06、B-07↔BOX-01/BOX-04/SKILL-03、B-06↔SKILL-06、E-06↔DMG-01、E-04↔AI-02/AI-06、E-08↔MOVE/CAL。
- 复跑 `grep`（§6）确认没有新增直接读取 `PROVISIONAL_FALLBACKS[`（除回退表自身定义）与未登记字面量。

---

## 6. 复现方法（可复跑）

只读命令（`pwsh`，工作区根）：

```powershell
# 1) 直接读回退表（B-01；预期只剩 3 处 + 1 注释）
Select-String -Path web-client\src\dungeonEngine.ts,web-client\src\main.ts,web-client\src\pvfCatalog.ts,web-client\src\data-pvf\monsterAi.ts,web-client\src\data\battleTiming.ts,web-client\src\data\physicsProfile.ts -Pattern 'PROVISIONAL_FALLBACKS\['

# 2) lineA provisional 直读（B-02/B-03）
Select-String -Path web-client\src\dungeonEngine.ts -Pattern 'lineA\.invuln|lineA\.backstep|lineA\.jumpVzFallback|lineA\.droppedItemGravity|lineA\.projectileGravity|lineA\.downTicks|lineA\.liftUpVz|lineA\.hitStopRaw|lineA\.fallbacks|lineA\.hitboxes'

# 3) 硬编码矩形（B-07）与 maxHoldMs（B-08）
Select-String -Path web-client\src\dungeonEngine.ts -Pattern 'this\.applyHitboxDamage\('
Select-String -Path web-client\src\dungeonEngine.ts -Pattern 'maxHoldMs:'

# 4) `.map` 标记/列（E-01/E-02）与是否消费
Select-String -Path web-client\src\dungeonEngine.ts,web-client\src\pvfCatalog.ts,web-client\src\data-pvf\mapParser.ts -Pattern 'isFixed|isRatio|isNormal|isChampion|isSuperChampion|relativeLevel|levelParam|half|immune'
Select-String -Path web-client\src\dungeonEngine.ts,web-client\src\main.ts,web-client\src\data-pvf\monsterAi.ts -Pattern 'aiPattern|\.ai\b|sightPx|visionPx|warlike|keepDistance|cooltimeMs'

# 5) combat 未接/未调用（E-06/E-07/E-08）
Select-String -Path web-client\src\dungeonEngine.ts -Pattern 'computeDamage\(|resolveCooldown\(|resolveMpCost\(|weaponCooldownMul|weaponMpMul|rollHitVariance|applyAttributeReadScale|statusPermilleToRate|applySkillFlatScale|resolveMonsterHitstunMs'
Select-String -Path web-client\src\dungeonEngine.ts -Pattern 'attackInfoPaths|attackMotionPaths'

# 6) 快照
Get-FileHash web-client\src\dungeonEngine.ts,web-client\src\data-pvf\monsterAi.ts,web-client\src\data-pvf\combat.ts,web-client\src\data\battleTiming.ts,web-client\src\data\physicsProfile.ts -Algorithm SHA256
```

### 6.1 已核查但未列为问题的点

- `Math.random()` 仅用于伤害文本 x 抖动（`dungeonEngine.ts:4372-4378`）与 `decideMonsterAction` 的 jitter（有 RNG 注入参数，测试可确定）→ 表现层/可测试，不列为语义误用。
- `warnOnce` 去重（`:720-724`）、`warnCombatOnce`（`:4832-4834`）实现正确；`warnedCombat.clear()`（`:826`）在 `enterDungeon/loadRoom` 附近重置 → 告警每局重放；属于「可见性」问题（B-18/D-13）。
- `t55` 新函数 `monsterAttackAniTiming`/`advanceMonsterIntentTimers`/`monsterChaseStep`（`battleTiming.ts:430-512`）为纯函数、可测试；语义推断已列 A-05/A-06。
- `.atk [damage bonus]` 在普攻路径由 `hit.damageBonus` 消费（`dungeonEngine.ts:1940/:2030/:2119/:2164` 的 `composeBasicAttackDamageTs`）；`computeDamage` 路径未传 `atk` 的缺口见 E-06。
- `.map [boss]` → role 3 的判定顺序（boss > super champion > champion > normal）与 Java 对齐（mapParser:67），为 C；仅 isBoss 兜底（A-01）另行。
- `isBossRole(role)` 3||4（`:293-294`）：在 A-01 修复后应回到 3（或保留 4 作内部兼容并注明）。

### 6.2 限制与未覆盖范围

- 本审计只覆盖点名文件（`dungeonEngine.ts`、`main.ts`、`data-pvf/{monsterAi,combat,mapParser}.ts`、`data/battleTiming.ts`、`data/physicsProfile.ts`、`pvfCatalog.ts`）的消费点；`a12Client.ts` 协议字段、`pvfFormat.ts` 底层解析、`core/sim` 的 Go 内核、服务端 Java 不在范围内（仅作为 t8/t10 的交叉引用）。
- 未对运动（walk/dash/air）的 `physicsProfile` 移动公式逐项复核（属线 A 已审计范围，本文只引用其已验证部分）。
- `.ani` 帧框/帧时序的实证以 t2 §4 为准，本审计未重新解析 PVF 数据（离线 `analysis/pvf` 只作字段存在性引用）。
- 快照为 14:28:52 / 14:33:07；**t55 之后的行号可能继续位移**，以片段/函数名定位为准。

---

## 7. 引用

- t1：`docs/reverse/motion-physics.md`（§1.1 随机浮动区间、§4 重力/移动、§5.2 受击 `sub_5062F0`、§8.1 独立顿帧/tvmp、§8.2 激活/去重未定位、§11 待定）。
- t2：`docs/reverse/combat-skill-damage.md`（§2.2 `.atk` 58 标签→偏移；§2.4 `[damage]/[damage bonus]/[absolute damage]` 语义确定度；§3.1 `.skl` 标签；§3.2 `[level info]` 列；§3.3 `[skill command advantage]` 0.1%；§4 `.ani` 帧框/帧时序；§5.2 属性 ×10/状态 ×0.01/技能压平 ×0.9；§5.3 最终伤害/暴击/背击公式未定位；§6 客户端本地计算；§7 #1–#3/#6）。
- t3：`docs/reverse/monster-dungeon-ai.md`（§2 怪物 HP 由 0:29/`.mob` 驱动；§3.1 `.mob` 字段（move speed px/s、attack speed 1000=100%、attack delay/think term/destination change term/cooltime/sight/vision/warlike/weight/hit recovery）；§3.3/§6.1 攻击判定；§4 `.ai`/CNRDAIThink；§5.3/§10 U4 `moveSpeed` 缩放；§6.4 role 0..3 3=Boss；§10 U5 `[hit info]` 两数值含义未确认；U6 怪物受击公式；U7 `[fixed]/[ratio]` 语义未实证）。
- t4：`docs/reverse/tvmp-calibration.md`（vz/实时重力/hitstop 未取得原版实测；替代方案）。
- t5：`docs/reverse/pvf-data-fields.md`（`.mob`/`.atk`/`.skl`/`.chr` 解析导出；`.ani` 缺陷；stackable 数据；§11 换 PVF 兼容）。
- t6：`docs/design/versioned-pvf-schema.md`（`dnf/version-profile/1`、A5 draft `engine=null` 禁继承、`pvf-only`/`rejected`、`combat/monster` 可选段、硬编码外置清单、`fallback-policy`）。
- t8：`docs/reverse/protocol-boundary.md`（§2 权威边界：伤害/技能 CD/MP 客户端本地、消耗品成功后才执行；§5 字段漂移；112 缺口）。
- t10：`docs/compare/web-vs-pc.md`（ID 交叉：DMG-01..06、SKILL-01..10、AI-01..09、ROOM-01..07、BOX-01..06、RESULT、CAL-01..07；本审计 ID 可与其交叉）。
- t7：`docs/audit/web-current-state.md`（旧现状；本审计的 B 类多为其 W-*/AI-* 的细化）。
- t33：`docs/design/examples/fallback-policy.json`（`provisionalFallbacks` 登记，与 `combat.ts PROVISIONAL_FALLBACKS` 对齐）。
- 源码：`web-client/src/dungeonEngine.ts`、`main.ts`、`pvfCatalog.ts`、`data-pvf/{monsterAi,combat,mapParser,mobParser,aniParser,atkParser,sklParser}.ts`、`data/{battleTiming,physicsProfile}.ts`、`data/profiles/{ch12.profile.json,ch12.lineA.json}`。

---

*本文件为只读审计产出（写范围仅 `docs/audit/**`）；未修改产品源码、测试、dist、Java。行号基于 14:33:07 复核快照（`99B09227`，6064 行）；冻结对照为 14:28:52（`0636F0CB`，6056 行）；t55 之后可能继续位移。*