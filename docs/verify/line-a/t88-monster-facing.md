# t88 复核记录（怪物朝向：旧 `!m.facingLeft` 正确、已回退；攻击动作/动画时钟核对）

- **t122 更正（2027-01-02 09:xx，reverse-ai，attempt `d08ef457-caee-4b2f-81e0-58391a667bd9`）**：本记录「素材默认朝左、旧 `!m.facingLeft` 正确」与 t82 抓帧「两侧均面向玩家」的读图结论**被像素级判读推翻**（素材真实 IMG 像素默认朝右；t82/t113 放大抓帧显示哥布林背对玩家）。→ 正确翻转是 `flipX = m.facingLeft`（03:07 的 `monsterFlipX(m.facingLeft)` 方向正确，回退系误回退）。详见 `docs/reverse/monster-facing-material-table.md`。本文件其余（攻击/动画时钟核对、T88-* 测试列举）为历史记录；朝向约定及测试断言需在后续修复任务中同步更正。
- 任务：t88（web-engineer-1；attempt_id `8c2fe392-7178-425b-aba7-beac6d3303a2`）。
- 起因：用户 2027-01-02 02:42 要求关注「怪物攻击、动作、朝向」；captain 初步读码推断 `renderMonster` 的 flip 参数 `!m.facingLeft` 反了，t88 于 03:07 按此改 `monsterFlipX(m.facingLeft)` 并写测试。
- 03:13 browser-qa 用**旧 dist `index-CceF_ZJN.js`**（修改前字节）实测：怪物在玩家左/右两侧**都面向玩家**；captain 紧急暂停并指示独立复核素材默认朝向。**结论：旧代码 `!m.facingLeft` 正确；t88 已回退翻转改动，仅保留注释与核对测试。**

## 1. 复核结论与硬证据

**素材默认朝左**（不是朝右）→ 正确翻转为 `flipX = !m.facingLeft`（旧代码），t88 的 `monsterFlipX(m.facingLeft)` 误判并已回退。

| 证据 | 内容 | 推论 |
|---|---|---|
| browser-qa t82-atk1（旧 dist，`analysis/e2e-final6/raw/t82-atk1-montage.png`）| 玩家在画面左缘（x≈0–85）、哥布林在右（x≈85–185）→ 玩家在怪**左**侧 → `facingLeft = dxToTarget<0 = true` → 旧 `flipX = !true = false`（不翻转）→ 画面哥布林头/眼/嘴朝**左**、棒向左伸向玩家并出 `-17` | 不翻转 = 朝左 = 面向玩家 → **素材默认朝左**；旧代码正确 |
| browser-qa t82-atk2（旧 dist，`analysis/e2e-final6/raw/t82-atk2/0001_01705ms.jpg`）| 玩家右跑 700ms 穿过怪后停在右侧（玩家 x≈150–220、怪 x≈20–110）→ 玩家在怪**右**侧 → `facingLeft=false` → 旧 `flipX = !false = true`（翻转）→ 画面哥布林头/眼朝**右**、朝玩家，玩家头顶 `-17` | 翻转 = 朝右 = 面向玩家 → **素材默认朝左**；旧代码正确 |
| 真实 Goblin Attack1.ani（`analysis/pvf/ani.json` → `monster/goblin/animation_goblin2/attack1.ani`）| 5 帧 `posX=-91,posY=-152` 全同；帧**无 `flipH`** 字段；`drawAniAt` 的 `effFlipX = flipX !== f.flipH = flipX` | flip 完全由调用方 flipX 决定；素材朝向只能靠画面判读 |
| 玩家素材对照（`character/swordman/animation/attack3.ani` 帧 2 `attackBoxes [[-32,-13,0,179,26,94]]`、帧 3 `[[15,-13,1,137,26,138]]`）| 同一角色的攻击框可跨负/正两侧；帧框 x 符号是局部坐标，reach 提取用 `max(|x|,|x+w|)` 只看量值 | **前次误判根因**：把 Goblin 帧 3 的 0x0F 框 `x=23(+X)` 当作「素材朝右」不成立；`posX=-91` 与 `spr.keyX` 的锚点偏移也不代表朝向 |
| t71 旧截图 `analysis/e2e-final5/raw/observe/room1-chase-0000_00399ms.png`（captain 最初依据）| 单张静态帧判读与 t82 连续帧实测矛盾 | 以 t82 两侧对照 + 当前复核为准（t82 为新 dist 前同字节 `index-CceF_ZJN.js` 的实测） |

**素材朝向与 flip 对照（最终口径，玩家视角）**：

| 场景 | 逻辑 facingLeft（monsterAi `dxToTarget < 0`）| flipX（旧=`!facingLeft`，t88 后已恢复）| 素材 | 画面朝向 |
|---|---|---|---|
| 玩家在怪**左**侧 | `true` | `false`（不翻转）| 默认朝左 | 朝左 → 面向玩家 ✔ |
| 玩家在怪**右**侧 | `false` | `true`（翻转）| 默认朝左→翻转 | 朝右 → 面向玩家 ✔ |

（t88 误改 `monsterFlipX(facingLeft) = facingLeft` 会让玩家在怪右侧时翻转成朝左=背对玩家，与 t82 实测相反。）

## 2. t88 回退与净改动

- `web-client/src/dungeonEngine.ts`：删除 `monsterFlipX` 纯函数（0 引用）；`renderMonster` L6010 恢复 `this.catalog.drawAniAt(r, aniPath, sx, drawY, animClock, !m.facingLeft, 0, 0, alpha)`；仅新增 3 行注释（L6007-6009）写明复核结论与约定。
- 净行为改动 **0**：临时 build 产物 `index-CceF_ZJN.js` 736,625 B `20e40a6f2adbb146822f1531616fb634238da14f88f1ab1587a7106c6f3b00e8` 与 tracked dist（22:22:36，修改前）**字节完全一致**；`drawAniAt` 的 `effFlipX = flipX !== f.flipH`（`pvfCatalog.ts`）未动；逻辑朝向/攻击盒/命中判定全程未动。
- 快照：`dungeonEngine.ts` 294,674 B 03:19:53 `d059bc541baa3c318dfa74256b35c14e8835c0b34f136dbcbe66202128b91c86`（t88 开始时 294,186 B 21:50:09 `fab6b4b2…`，增量 +488 B 全为注释）；`tests/battle/t88-monster-facing.test.ts` 16,066 B 03:20:59 `786adcafbc1c8bf26fa0315b97070b1e377d48d0937f27e38e98185e6def4731`（新）。

## 3. 攻击 / 动作 / 动画时钟核对（如实，不改行为）

### 3.1 `[attack motion]` 有/无
- **有**（goblin：`motions["attack motion"]=["Animation_Goblin2/Attack1.ani","Animation_Goblin2/Stay.ani"]`；`loadMonsterDef` `atkRel=attackMotionPaths[0]` → `anis.attack=resolveM(atkRel, stay)` = Attack1.ani）：攻击中 `renderMonster` `aniKey = m.state = 'attack'` → 播放 `anis.attack` = Attack1.ani（5 帧 80/80/80/80/200=520ms，`loop=false`，帧 3 有 0x0F 框 `[23,-10,7,31,20,32]`，帧无 flipH）。实测画面（t82-atk1 帧 6/10/12…）可见前倾举棒/伸出→命中(-17)→收回，攻击动作正常播放。
- **无**（真实 `analysis/pvf/params/mob.json` 1135 条 `.mob`：**461 条有非空 `attack motion` 数组 / 674 条无（59.38%）**；另 6 条 `"attack motion":[]` 空数组（`monster/goblin/sample.mob`、`sample2.mob`、`monster/gunner/robot/fightingspirit.mob`、`monster/zealotrebirth/rebirthbrother.mob`、`monster/zepplin/tower_zepplin.mob`、`monster/zepplin/zepplin.mob`）也解析为空；文本搜索「有」467 / 无 668 即含这 6 条空数组）：`anis.attack` 回退 `stay`（`pvfCatalog.ts` `resolveM(atkRel, stay)`），攻击时 `renderMonster` 播放 `stay.ani`（如 goblin stay：1 帧 80ms loop=true）→ **看起来站着不动**。这是 t55 R3-05 已知数据缺失回退，**未修、如实记录**（不是本任务修复项）。样本（无 attack motion）：`monster/act8/botticelli/botticelli.mob`、`burnbotti/burnbotti.mob`、`chiefmong/chiefmong.mob`、`chiefmongghost/chiefmongghost.mob`、`chiefsars/chiefsars.mob`、`congcong/congcong.mob`、`blackscalemoussambani/blackscalemoussambani.mob` 等。**告警现状**：无 attack motion 且走 `decide` 时 `monsterAttackAniInput` 返回 undefined → 走 220/520 回退；引擎仅有去重文案 `t55:mob-attack-timing`（说明「优先 .ani；无 .ani 回退 220/520」），**未逐怪输出「该怪无 [attack motion]、anis.attack 回退 stay 动画」的告警**（如实记录，是否补告警待定，不在本任务范围）。

### 3.2 `stateMs` 与 `decide` elapsed / totalMs 同步
- `stepMonsters` 顶部 `m.stateMs += dtMs`；`decide` 输入 `stateMs: m.stateMs - dtMs` → 在 decide 内 `elapsed = s.stateMs + dtMs = m.stateMs`；渲染 `animClock = m.freezeMs>0 ? 0 : m.stateMs`（`renderMonster` L6005）→ **同一时钟**。
- 有 attackAni（goblin，t80 后 legacy 不除 attackSpeedScale）：`monsterAttackAniTiming` → `totalDurationMs 520 / hitFrameStartMs 240 / hitFrameEndMs 320`；`decide` `windupMs=240, totalMs=520`（240/520 由 `.ani` 派生，不除 0.4）；首次命中在 `elapsed >= 240`（DT=16.67ms 下实际 stateMs=250ms 的 tick）；`elapsed >= 520`（实际约 533ms 的 tick）→ `nextState='stay'`, `nextStateMs=0` → 引擎 `m.state='stay'; m.stateMs=0`。**不循环/不提前归零/不卡帧**（T88-CLOCK 断言 stateMs 单调递增至 ≥520）。
- 无 attackAni（无 `[attack motion]`）：legacy 220/520（回退表），首次命中 ≈220ms（实际 233ms tick），520ms 回 stay 归零。
- `sampleAniFrame` 对 `totalMs > 0` 恒取模：520ms 会回绕到帧 0；但引擎在 elapsed≥520 的**同一 tick** 转 stay 并 stateMs=0 → 渲染时钟变 0 → 切回 `stay.ani`，**不会以 Attack1 回绕帧显示**。帧区间采样（T88-ANIM）：0→帧0、100→帧1、239→帧2、240→帧3（起 0x0F 框）、320→帧4、519→帧4、520→模回帧0（引擎不出现）。
- `m.attackDidHit`：进入 attack 置 false、命中置 true（不重复命中）；`anti-hit` 由 `hitPoint && !attackDidHit` 保护。
- 备注（既有行为、非本次修复）：`freezeMs>0` 时 `animClock=0`（冻结停在第 0 帧）；解冻后时钟继续从原 `stateMs` 走。命中时点判定只看「未命中 && 已过 windup」，与动画解冻无关（t65/A-05）。

### 3.3 朝向在攻击中固定 / 玩家绕后不转身
- `decideMonsterAction`：`attack` 分支返回 `facingLeft: s.facingLeft`（不重算，`attack.facingLeft` 同）；仅 `stay/move` 分支 `facingLeft = dxToTarget < 0` 每 tick 重算并写回 `m.facingLeft`（引擎 L5139）。
- 因此 attack 状态中玩家绕到怪背后怪**不转身**（仍按进入攻击时的朝向出招；攻击盒 `mobAttackBoxAt({facingLeft: m.facingLeft})` 也按该朝向单侧）。**现状如此，PC 面向切换规则未定位、未实证**；不在本任务擅改。

### 3.4 受击 / 倒地 / 死亡朝向
- `renderMonster`：`state='hit'` → `damage` 动画；`state='dead'` → `down` 动画；`state='down'` → `down` 动画（`.mob anis` 键为 damage/damage2/down）。翻转同一 `!m.facingLeft`（T88-RENDER 断言 facingLeft=false→flipX=1、true→flipX=0 对 stay/attack/hit/dead 一致）。无需额外逻辑；未动。

## 4. 测试（新增 `web-client/tests/battle/t88-monster-facing.test.ts`，6/6）

| 测试 | 断言 |
|---|---|
| T88-FACING | 去注释代码含 `drawAniAt(r, aniPath, sx, drawY, animClock, !m.facingLeft, 0, 0, alpha)`；无 `monsterFlipX`；玩家渲染 `flipX: this.pFacingLeft`；`pvfCatalog.ts` 的 `effFlipX = flipX !== f.flipH` 未改 |
| T88-RENDER | 真实 `PvfDungeonEngine.renderMonster`（capture drawAniAt 参数）：facingLeft=false → flipX=1（翻转→朝右）；true → flipX=0（不翻转→朝左）；attack→anis.attack；hit→damage；dead→down；animClock=stateMs；freezeMs>0→0；回 stay→stay.ani、clock 0 |
| T88-AI | decide：玩家在右（target.x>x）→ facingLeft=false → flipX=!false=true（朝右面向玩家）；玩家在左 → facingLeft=true → flipX=false（朝左）；attack 状态返回 s.facingLeft（不转向，未实证不改） |
| T88-CLOCK | engine 循环模拟（stateMs+=DT、decide 输入 stateMs-DT、nextStateMs 回写）：.ani 240/520（legacy 不除 scale）；首命中 ≈240ms；stateMs 单调递增；≥520 后回 stay stateMs=0；endTick 30..33；源码锚点 `stateMs: m.stateMs - dtMs`、`m.stateMs = decision.nextStateMs`、stay 时 `m.stateMs = 0`、`attackDidHit` 复位 |
| T88-CLOCK | 无 attackAni（fallback）→ 220/520；首命中 ≈220ms；520 后回 stay 归零 |
| T88-ANIM | 真实 5 帧 80/80/80/80/200：采样 0→帧0、50→0、100→1、239→2、240→3、319→3、320→4、400→4、519→4、520→模回帧0（引擎 520 同 tick 转 stay 不出现）；animClock=stateMs（freeze 0） |

## 5. 验证（2027-01-02 03:19–03:27；回退后最终快照，tracked dist 未重建/不需重建）

| 项 | 命令（cwd=web-client 除非注明） | 结果 |
|---|---|---|
| tsc | `npx tsc --noEmit` | exit 0 |
| t88 新测 | `… --test tests/battle/t88-monster-facing.test.ts` | **6/6** |
| battle | `node --experimental-transform-types --import ./tests/physics/ts-resolve-hook.mjs --test tests/battle/*.test.ts` | **79/79** |
| data-pvf | `node --experimental-transform-types --test tests/data-pvf/*.test.ts` | **152/152** |
| physics | `… --test tests/physics/physics.test.ts tests/physics/wasm-crosscheck.test.ts` | **33/33**（run-acceptance 47/47） |
| integration | `node --experimental-transform-types --import ./tests-integration/ts-resolve-hook.mjs --test tests-integration/*.test.ts` | 11/11 |
| wasm | `npm run test:wasm` | 5 文件 1140 帧 100% bit-exact |
| 临时 build | `npm run build -- --outDir %TEMP%\t88-dist-check2 --emptyOutDir` | exit 0；`index-CceF_ZJN.js` 736,625 B `20e40a6f…`（**与 tracked dist 22:22:36 字节一致**）、CSS `index-CoKsg9pB.css` 5,040 B、`pvfWorker-CrRJIPu0.js` 87,368 B |
| run-acceptance | `node scripts/acceptance/run-acceptance.mjs` | **ACCEPTANCE PASSED: suites 17/17, tests 358/358, failed=0**（含 baseline 14/14、两门禁、vite build；dist 未重建亦通过，因产物字节与 dist 相同） |
| 主门禁 | `node web-client/scripts/audit/scan-unverified-semantics.mjs --out … --quiet` / `--strict --quiet`（cwd=仓库根） | **exit 0 / exit 0**；`summary={blockers:0, warnings:0, infos:50, consumedSemantics:107, fallbacks:132, fallbackConsumed:40, codeMagic:913, commentMagic:419, ignoredHits:457}` |
| 行为门禁 | `node web-client/scripts/audit/scan-behavior-drift.mjs --out … --quiet` / `--strict --quiet` | **exit 0 / exit 0**；`--demo t48` exit 2（期望）；`--demo t49`（主门禁）exit 2 |
| 主门禁自检 | `node --test web-client/scripts/audit/scan-unverified-semantics.test.mjs` | **21/21** |

## 6. 遗留 / 说明

- **朝向**：旧 `!m.facingLeft` 保留；t88 误判改动已回退（无残留 `monsterFlipX`）；t88 不改变朝向行为。是否要动朝向由 captain 依据旧 dist t82 实测（两侧面向玩家）与新判定再决定——本报告结论为**无需改动**。
- **无 `[attack motion]` 的怪（674/1135，59.38%）**：`anis.attack` 回退 stay 动画（攻击时看起来站着不动），t55 R3-05 已知数据缺失回退，未修；未逐怪告警（仅全局 `t55:mob-attack-timing` 文案）。可后续专项（需 PVF 数据/PC 行为实证）。
- **攻击中不转向**：`attack` 分支 `facingLeft: s.facingLeft` 现状保留，PC 面向切换规则未定位、未实证。
- **命中/朝向/攻击盒逻辑**：全程未改；t82 旧 dist 实测（`analysis/e2e-final6/README.md` §5.3）与本次复核一致。
- 未做：新 dist 的 browser-qa 朝向复测（无需，行为未变）；录屏级逐帧动画验证（t82 已有画面证据 + 本单测）；自由视角素材像素级朝向自动判定（无离线像素工具链）。
- 文档同步：`docs/impl/battle-feel.md` §5 补充朝向约定/t88 复核结论注记（见该文件）；本报告。
