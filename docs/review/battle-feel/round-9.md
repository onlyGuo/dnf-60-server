# 战斗体验复审 · 第 9 轮（t88 回退复核，轻量独立确认）

- 任务：`t90`（review，attempt `a0818450-df91-41d2-a152-13976759ff2a`，attempt 1）。
- 被审：`t88`（web-engineer-1，monster 朝向；已复核回退）。
- 审查者：`reviewer`；时间 2027-01-02 03:30–03:40（Asia/Shanghai）；工作区 `F:\Project\IdeaProject\dnf-60-server`。
- 依据：t88 报告 `docs/verify/line-a/t88-monster-facing.md`（`a1842efa` 14,048 B 03:27:41）；`docs/impl/battle-feel.md` §5 注记（`63ca96d2` 83,903 B 03:27:40）；`docs/review/battle-feel/round-8.md`；`analysis/e2e-final6/README.md`（03:13:23）；真实数据 `analysis/pvf/ani.json`、`analysis/pvf/params/mob.json`。
- 写范围：**只写本文件** 与 `%TEMP%` 产物（`t90-build-*`、`t90-build-dir.txt`）。未改产品源码 / 测试 / dist / scripts / 其它文档；未重跑全套 run-acceptance（按任务「轻量」要求）。
- **不采信自述**：以下结论来自本轮读码 + grep + 独立测试/构建 + 数据核对。

---

## 0. 结论

**verdict = `pass`（status = completed）。** t88 回退干净：**产品行为净改动 0**（独立临时构建产物与 tracked dist 6/6 字节一致），tracked dist 仍是 round-8（t87）复审通过的那份（`index-CceF_ZJN.js` `20e40a6f…` 736,625 B，22:22:36 未被覆盖），因此 **round-8 的 pass 结论仍绑定当前 dist**。t88 测试 6/6 真实性成立（真实 `renderMonster` 实参捕获、真实 `decideMonsterAction`/`monsterAttackAniTiming`/`sampleAniFrame`，非自证循环）；报告/注记中的攻击时钟与数据声明与代码、真实数据一致，未把 provisional/未实证写成 PC 事实或「已修」。3 条 low 观察（R9-L1..L3，均不阻断）。

---

## 1. 字节绑定（22:28→03:30 未漂移）

| 文件 | sha256 | 大小 (B) | mtime | 说明 |
|---|---|---|---|---|
| `web-client/src/dungeonEngine.ts`（t88 后） | `d059bc541baa3c31` | 294,674 | 03:19:53 | round-8 时为 `fab6b4b2…` 294,186（+488 B，全为注释；见 §4） |
| `web-client/dist/assets/index-CceF_ZJN.js` | `20e40a6f2adbb146…b00e8` | 736,625 | 22:22:36 | **与 round-8 / t87 复审通过字节完全相同**，未被 t88 覆盖 |
| `web-client/dist/assets/pvfWorker-CrRJIPu0.js` | `096a36a1606e716d` | 87,368 | 22:22:36 | 相同 |
| `web-client/dist/assets/index-CoKsg9pB.css` | `22f00de222a73bdf` | 5,040 | 22:22:36 | 相同 |
| `web-client/dist/index.html` | `f63fda2bc87f36ba` | 5,057 | 22:22:36 | 相同；引用 `./assets/index-CceF_ZJN.js` |
| `web-client/public/wasm/core.wasm` | `59b75e7271e1ef37` | 5,133,579 | 07:52:14 | 未变 |
| `web-client/tests/battle/t88-monster-facing.test.ts` | `786adcafbc1c8bf2` | 16,066 | 03:20:59 | 新增 |
| `docs/verify/line-a/t88-monster-facing.md` | `a1842efa0a1eff25` | 14,048 | 03:27:41 | 报告 |
| `docs/impl/battle-feel.md` | `63ca96d2c41eafb8` | 83,903 | 03:27:40 | §5 追加注记 |
| `web-client/src/data/physicsProfile.ts` / `main.ts` / `monsterAi.ts` / `combat.ts` / `profiles.ts` | `fd91152e` / `e1800269` / `d432a47c` / `c97c2190` / `3b661ffd` | 未变 | round-8 快照同值 | 未被 t88 触碰 |
| `docs/audit/pvf-semantics-evidence.json` | `76c5e7689bd29a07` | 293,644 | 22:24:41 | 未变 |
| `web-client/scripts/acceptance/artifacts/acceptance-report.json` | `c14a272edcbcf6ed` | 24,791 | 03:26:24 | t88 回退后快照；实测 `suiteCount=17 passedSuites=17 totalTests=358 totalPass=358 totalFail=0` |

**独立临时构建**（`npx vite build --outDir %TEMP%\t90-build-<id> --emptyOutDir`，exit 0）与 tracked `dist/` 归一后 **6/6 IDENTICAL**：

| 产物 | 结果 | 大小 (B) | sha256（前 16） |
|---|---|---|---|
| `assets/index-CceF_ZJN.js` | **IDENTICAL** | 736,625 | `20e40a6f2adbb146` |
| `assets/index-CoKsg9pB.css` | IDENTICAL | 5,040 | `22f00de222a73bdf` |
| `assets/pvfWorker-CrRJIPu0.js` | IDENTICAL | 87,368 | `096a36a1606e716d` |
| `index.html` | IDENTICAL | 4,948→tracked 5,057（CRLF 归一） | `f63fda2bc87f36ba` |
| `wasm/core.wasm` | IDENTICAL | 5,132,890 | `59b75e7271e1ef37` |
| `wasm/wasm_exec.js` | IDENTICAL | 16,992 | `4703f2fbe910e05f` |

→ 当前源码（含 t88 的 3 行注释）构建产物与 round-8 验证过的 tracked dist **逐字节一致**，佐证 t88 净行为改动 0。

---

## 2. t88 测试真实性（独立 6/6）

独立运行：`node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t88-monster-facing.test.ts` → **6/6 pass**，exit 0；`npx tsc --noEmit` → 0；`tests/battle/*.test.ts` 全量 → **79/79**。

| 测试 | 断言内容 | 真实性判断 |
|---|---|---|
| **T88-FACING** | 去注释源码含 `drawAniAt(r, aniPath, sx, drawY, animClock, !m.facingLeft, 0, 0, alpha)`；`monsterFlipX` 不存在；玩家渲染用 `flipX: this.pFacingLeft`；`pvfCatalog.ts` 的 `effFlipX = flipX !== f.flipH` 未改 | 源码锚点（去注释），有效；`monsterFlipX` 在源码/产物中确实为 0（见 §4） |
| **T88-RENDER** | **真实 `PvfDungeonEngine.renderMonster`**（stub renderer + 捕获 `catalog.drawAniAt` 实参）：`facingLeft=false → flipX=1`；`facingLeft=true → flipX=0`；`attack → attack1.ani` 且 flipX=0；`hit → damage.ani` flipX=1；`dead → down.ani` flipX=0；`stateMs=240 → animClock=240`；`freezeMs>0 → animClock=0`；回 stay `stateMs=0 → stay.ani, clock 0` | **非自证循环**：捕获的是真实引擎渲染路径传给 drawAniAt 的实参，直接锁定旧 `!m.facingLeft` 行为 |
| **T88-AI** | 真实 `decideMonsterAction`（A12 profile）：玩家在右 `facingLeft=false`、`!facingLeft=true`；玩家在左 `true`/`false`；attack 状态返回 `s.facingLeft` 不变 | 与渲染同一个 `facingLeft` 语义，逻辑对照成立；`!facingLeft` 取反与 `T88-RENDER` 的 `!m.facingLeft` 同构（渲染侧已独立捕获） |
| **T88-CLOCK**（有 attackAni） | engine 循环约定（`stateMs += DT`、decide 输入 `stateMs - DT`、`nextStateMs` 回写）→ `monsterAttackAniTiming(goblinAttackAni)` = `{total 520, hitFrameStart 240, hitFrameEnd 320}`；全 tick windup 240/total 520；首命中 stateMs∈[240,240+DT)；stateMs 单调；≥520 才结束；endTick 30..33；回 stay stateMs=0；源码锚点 `stateMs: m.stateMs - dtMs`、`m.stateMs = decision.nextStateMs`、stay 分支 `m.stateMs = 0`、`attackDidHit` 复位 | 使用真实 `decideMonsterAction` 与真实 `monsterAttackAniTiming`；循环是测试内模拟引擎约定 + 源码锚点；非无意义断言 |
| **T88-CLOCK**（无 attackAni） | 无 attackAni → legacy **220/520**、首 tick 不命中、首命中 ≈220ms、回 stay stateMs=0 | 同上；验证 fallback 时钟一致性 |
| **T88-ANIM** | 真实 `sampleAniFrame` + 真实 5 帧数据：0/50→帧0、100→帧1、239→帧2、240→帧3、319→帧3、320→帧4、400/519→帧4、520→模回帧0；断言 `animClock = m.freezeMs > 0 ? 0 : m.stateMs` | 有效；520 回绕帧为 `sampleAniFrame` 取模的纯函数性质，并注明引擎在 ≥520 同 tick 转 stay（stateMs=0）故不显示回绕帧（由 T88-CLOCK 与源码锚点支撑） |

无自证循环/无效断言；仅低风险观察见 §5 R9-L1/L2。

---

## 3. 结论与代码/数据一致性（逐项核对）

| 声明（t88 报告 / battle-feel §5 注记） | 本轮核对结果 |
|---|---|
| 素材默认朝左；`renderMonster` 旧 `!m.facingLeft` 正确 | 当前 `dungeonEngine.ts:6010` = `this.catalog.drawAniAt(r, aniPath, sx, drawY, animClock, !m.facingLeft, 0, 0, alpha)`；`:6007-6009` 3 行复核注释；`pvfCatalog.ts:2165/2238` `effFlipX = flipX !== f.flipH` 未改 |
| 旧 dist t82 实测：玩家在怪左→怪朝左、玩家在怪右→怪朝右（两侧面向玩家） | `analysis/e2e-final6/README.md`（03:13:23）§5.3 原文一致：`t82-atk1`（怪在玩家右侧）头/眼/嘴朝画面左、棒向左伸向玩家；`t82-atk2` 怪在玩家左侧、头/眼朝画面右；README 自注「仅限本 dist 本轮抓帧」「单次观察、样本小，不能替代逐帧动画级验证」「未做新 dist 复测」——t88 报告引用一致，无夸大 |
| goblin 有 `.mob [attack motion]` → `anis.attack` = `Animation_Goblin2/Attack1.ani` | 真实 `mob.json`：`monster/goblin/goblin.mob` `motions["attack motion"] = ["Animation_Goblin2/Attack1.ani","Animation_Goblin2/Stay.ani"]`；`pvfCatalog.ts:3056-3066` `atkRel = parsed.attackMotionPaths[0] ?? ''` → `attack = resolveM(atkRel, stay)`（取首个）；夹具 `goblin.mob.txt` L51-54 同 |
| goblin Attack1.ani 5 帧 80/80/80/80/200=520ms、帧 3 0x0F、windup 240、loop=false、无 flipH | 真实 `analysis/pvf/ani.json` → `monster/goblin/animation_goblin2/attack1.ani`：`loop=false`、`totalMs=520`、`frames=5`、`delays=[80,80,80,80,200]`、`attackBoxes=[null,null,null,[[23,-10,7,31,20,32]],null]`（帧 3 即第 4 帧 0x0F 框）、无 `flipH`、`posX=[-91×5]`、`posY=[-152×5]`。windup = 80×3 = **240**（帧 3 起点）——与 `monsterAttackAniTiming` 断言 `{520,240,320}` 一致 |
| 真实 `.mob` 1135：461 有 / 674 无（59.38%）+ 6 空数组；无 `[attack motion]` → attack 图像回退 stay、已知未修 | 独立 python 遍历 `analysis/pvf/params/mob.json`（1135 条，字段为 `motions["attack motion"]`）：**has(非空) 461 / no(字段缺失) 668 / empty[] 6 / 其他 0** → `668+6 = 674`（59.38%）；空数组 6 名与报告逐一一致（`monster/goblin/sample.mob`、`sample2.mob`、`monster/gunner/robot/fightingspirit.mob`、`monster/zealotrebirth/rebirthbrother.mob`、`monster/zepplin/tower_zepplin.mob`、`monster/zepplin/zepplin.mob`）；样本 botticelli/chiefmong 等无 attack motion、goblin/sample 空数组均属实 |
| `stateMs` 与 `decide` elapsed 同步；legacy 240/520、fallback 220/520；≥520 同 tick 转 stay | 源码锚点：`dungeonEngine.ts:4890 m.stateMs += dtMs`；`:4978 / :5127 stateMs: m.stateMs - dtMs`；`:5109 if (decision.nextState === 'stay') { :5111 m.stateMs = 0 ; :5114 ` else m.stateMs = decision.nextStateMs`；`:4998 m.attackDidHit = true`、`:5161 m.attackDidHit = false`；`renderMonster` 中 `const animClock = m.freezeMs > 0 ? 0 : m.stateMs`；T88-CLOCK/ANIM 断言通过 |
| hit→damage、dead→down 模拟同一 flipX；攻击中不转向 | `renderMonster` 映射 `aniKey = m.state === 'dead' ? 'down' : m.state === 'hit' ? 'damage' : m.state`；flipX 统一 `!m.facingLeft`；T88-RENDER 已捕获 5 个状态；T88-AI 断言 attack 状态返回 `s.facingLeft`（不重算）——报告写明「PC 面向切换规则未定位、未实证，不改」 |
| 无过度声明（未把 provisional/未实证写成 PC 事实或「已修」） | 报告 §6 与注记明确：无 attack motion 回退 stay「已知数据缺失回退、未修」；攻击中不转向「未实证、不改」；素材朝向依据为旧 dist t82 实测（README 自注样本局限、未做新 dist 复测）；T88 测试注释写明「PC 面向切换规则未定位、未实证」「t88 曾误判…已回退」。**未见**「朝向/攻速/硬直已证正确」等表述 |

---

## 4. 无遗留误改与 round-8 绑定

- **`monsterFlipX` 残留**：`web-client/src`、`web-client/dist`、`web-client/scripts` 中均 **0 命中**（dist 中 `rg -c` 无输出）；仅在 `tests/battle/t88-monster-facing.test.ts`（断言不存在）、`docs/impl/battle-feel.md`、`docs/verify/line-a/t88-monster-facing.md`、`scripts/acceptance/render-matrix.mjs`（团队文案）与 `artifacts/combat-experience-test-output.json`（测试名）出现——非产品代码。
- **`!m.facingLeft`**：`web-client/src` 仅 `dungeonEngine.ts:6010` 一处（renderMonster）；`:6007` 注释一行提及。`facingLeft` 其他位置（`:1428` 初始化 `facingLeft: mx >= this.px`、`:4719` 背击判定、`:4984/:5036/:5133` 传 decide 的 state、`:5141 m.facingLeft = decision.facingLeft`）为既有逻辑，未改。
- **无越界改动**：03:00 后 `web-client/src` 仅 `dungeonEngine.ts` 变更（`d059bc54` 294,674 B +488 B）；`main.ts` / `monsterAi.ts` / `physicsProfile.ts` / `combat.ts` / `profiles.ts` / `pvfCatalog.ts` 等 sha 未变；其余 03:00–03:33 改动为 t88 测试/文档、t82 README/raw、以及 test-engineer 的 artifacts 与 `scripts/acceptance/render-matrix.mjs`（自动产物/团队文案，含 t90 占位，不改产品行为）。
- **round-8 结论绑定**：tracked dist `index-CceF_ZJN.js` `20e40a6f…` 736,625 B / `index.html` `f63fda2b…` / `pvfWorker-CrRJIPu0.js` `096a36a1…` / CSS `22f00de2…` 均与 round-8（t87）复审快照逐字节相同（22:22:36 未重建未覆盖）；独立构建 6/6 IDENTICAL。→ **round-8 的 pass 仍绑定当前 dist**；t88 仅注释/测试/文档差异，不改变产品行为。
- **t88 回退后验证复核**：`acceptance-report.json`（03:26:24 `c14a272e`）实测 `17/17 suites、358/358 tests、failed=0`；`tests/battle/*.test.ts` 独立复跑 **79/79**；t88 单测 **6/6**；`tsc` 0。

---

## 5. 低风险观察（不阻断）

| ID | 级别 | 观察 | 建议 |
|---|---|---|---|
| **R9-L1** | low | `T88-CLOCK` 的两条用例是测试内模拟引擎循环（`stateMs += DT` / `stateMs - DT` / `nextStateMs` 回写）并用源码字符串锚点校验约定，不是驱动真实 `stepMonsters`；`T88-AI` 的 `!aRight.facingLeft` 是测试对 decide 输出的取反（与渲染侧 `!m.facingLeft` 同构，但由 T88-RENDER 独立捕获补强）。 | 如后续要更硬，可加一条经真实 `stepDungeon`/`stepMonsters` 的时钟用例；现状对「约定同步」已足够。 |
| **R9-L2** | low | `goblinAttackAni` 是测试内联对象（5 帧 80/80/80/80/200、帧 3 `[23,-10,7,31,20,32]`、无 flipH），与真实 `analysis/pvf/ani.json` 一致（本轮已比对），但测试不直接读 ani.json，数据更新时不会自动跟随。 | 可在测试注释保留 ani.json 路径（已有）；或加一条读真实 JSON 的一致性断言。 |
| **R9-L3** | low（口径说明） | 「素材默认朝左」的证据是旧 dist `index-CceF_ZJN.js` 的 t82 浏览器抓帧（README §5.3 自注单次观察、样本小、未做新 dist 复测），本轮不复核浏览器；报告未将其写成 PC 源码级事实，属**观察证据**。round-9 不重跑浏览器，沿用该证据边界。 | 无需动作；若后续要更强证据，由 browser-qa 在新 dist 上补一次两侧对照（行为未变，预期一致）。 |

---

## 6. 复跑命令（cwd=`web-client`，轻量）

```powershell
npx tsc --noEmit
npx vite build --outDir $env:TEMP\t90-build-<id> --emptyOutDir   # 与 tracked dist 6/6 IDENTICAL（见 §1）
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/t88-monster-facing.test.ts   # 6/6
node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts   # 79/79
python 核对 analysis/pvf/ani.json（monster/goblin/animation_goblin2/attack1.ani）与 analysis/pvf/params/mob.json（motions["attack motion"] 1135 条：461/668/6 → 674=59.38%）
python 读 web-client/scripts/acceptance/artifacts/acceptance-report.json（suiteCount 17/passedSuites 17/totalTests 358/totalPass 358/totalFail 0）
```
