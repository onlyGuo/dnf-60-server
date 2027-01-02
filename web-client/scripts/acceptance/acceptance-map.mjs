// t17 验收矩阵映射：docs/compare/web-vs-pc.md 的每个 P0/P1 差异项 → 自动化验收测试（passed）或明确阻塞原因（partial/blocked）。
// 状态口径：
//   passed  = 本轮有自动化测试断言且通过（模块/数据/协议层或运行时已接线）；
//   partial = 模块或数据层已通过，但运行时接线/端到端未完成（附阻塞原因）；
//   blocked = 未实现或依赖未到（t4 动态校准受阻 / t24 ch5 / t8 待确认 / 非 t12/t13/t21/t22 范围）。
// 注意：passed 仅指「该差异项的验收断言通过」；带 provisional 的物理/公式值按 t4 口径不算 PC 实测。
// ROOM-02（t10 P0 整项）：状态由 room02-status.mjs 动态检测（D1 仅为其一子项；全子项通过才 passed，否则 partial 并列缺口）。
// D1 子项由 d1-status.mjs 判（协议+引擎 + 真实测试输出 + analysis/e2e-run2 产物交叉核对；文档措辞仅辅助）。

import { detectRoom02 } from './room02-status.mjs'

const ROOM02 = detectRoom02()

const P = ['tests/acceptance/physics-acceptance.test.ts', 'tests/physics/physics.test.ts']
const D = ['tests/acceptance/data-acceptance.test.ts', 'tests/data-pvf/']
const PR = ['tests/acceptance/protocol-acceptance.test.ts', 'tests-protocol/', 'tests-protocol-ui/']

const map = {}
const set = (ids, def) => {
  for (const id of ids) {
    if (map[id]) throw new Error(`映射重复：${id}`)
    map[id] = def
  }
}

// ---- 通过（模块 + 运行时已接线，或协议/数据层自动化验收通过）----
set(['MOVE-01', 'MOVE-02', 'MOVE-03', 'MOVE-04', 'MOVE-05', 'MOVE-06'], {
  status: 'passed',
  tests: P,
  note: 'physics-acceptance MOVE-01..06：速度表 143/119/114/95、286/238/136/114、空中 57/47、冲刺跳 286/0、千分比 /1000、25 槽不 clamp；运行时 main.ts 与 dungeonEngine.ts 均调用 computeMoveVelocity（静态断言）。',
})
set(['JUMP-02'], { status: 'passed', tests: P, note: 'gravity=1500（Go/TS profile engine 同源）；半隐式 Euler 峰值 58.083 = golden 02；自由落体 2s 离散 -3025 px。' })
set(['STUN-01', 'KNOCK-01', 'KNOCK-02'], {
  status: 'passed',
  tests: P,
  note: 'computeHitReaction 分支（damage 800/199ms accel -4020、down 400/199 -2010、else 400/150 -2666、-1→0/30ms、v2[6] 覆盖）；线性减速离散位移 86.3 px / 12 tick；运行时 dungeonEngine 已接 computeHitReaction。',
})
set(['KNOCK-03'], { status: 'passed', tests: P, note: 'forceZeroMove / reactionMarker / explicitDelayMs 分支已测；reaction=3 的 sub_56CE30 未反编译 → 缺省按 else 并告警（CAL-05 blocked）。' })
set(['BOUNCE-01', 'BOUNCE-02'], {
  status: 'passed',
  tests: P,
  note: 'bounceHorizontal trunc(vx×-0.2) 仅 X 轴；groundBounce.enabled=false（无 PC 证据默认禁用）；standUpInvincibleTicks PvE 30 / PvP 42；运行时 invulnMs=standUpInvincibleMs.pve。',
})
set(['BOX-01'], {
  status: 'passed',
  tests: P,
  note: '3D AABB boxesOverlap、makeHurtBox；运行时 boxesOverlap/mobHurtBox/playerHurtBox；t49 普攻（含冲刺/跳跃）帧级 0x0F 框（stepMeleeFrameHitFor/resolveMotionAttackHit/sampleFrameBoxes，tests/battle T49-ANI-FRAMES 通过）；t55 枪手 #4/#7/#3 改 .ani 0x0F 帧级（T55-SKILL-FRAME）；attack1/2 无 0x0F 帧框仍用 profile fallback（provisional）；其余技能命中仍约 14–15 处矩形（t49/t55 §11 遗留，见 §5.3 CE-03）。',
})
set(['BOX-03'], {
  status: 'partial',
  tests: P,
  reason: 't49 已接 hurtbox 数据化：mobHurtBox=resolveMobHurtDims（.mob width/depth + .ani 0x0E 帧框 damageBoxHurtDimsFromAni + 回退）、playerHurtBox=resolvePlayerHurtDims（.chr width/depth），tests/battle T49-HURT-DIMS + tests/data-pvf t48CombatData 通过；floatingHeight 仅回传渲染偏移、不参与受击盒尺寸；depth→halfH、0x0E 采用均 provisional 告警。**仍缺 golden 浮空怪场景（.mob width>44 / floatingHeight / .ani 0x0E 帧框 hurtbox）→ R2-A10 blocked，不视为已覆盖 BOX-03**；见 §5.2。',
})
set(['BOX-05'], {
  status: 'partial',
  tests: P,
  reason: 't49 已接怪物攻击：mobAttackBoxAt 单侧朝向（tests/battle T49-MOB-ATTACK-BOX 通过）、decideMonsterAction 传 aniAttackReachPx/atkHitInfoValues（.ani 0x0F → .atk hit info → profile → 72/180 最后兜底）、windup/total 用 t48 攻速缩放后的 decision.attack；t55 已把怪物攻击 windup/total 数据化（有 .mob [attack motion] 且 .ani 已缓存时走 .ani 帧时序，T55-ATTACK-ANI/T55-ATTACK-ANI-ENGINE 通过；无 attackAni 仍回退 220/520）、攻击命中块 attackYTol 与 decide 同源；但 .atk [hit info] 语义仍未确认、无 attack motion 的怪仍用回退、.ai 攻击帧时序未接 → 未达「从 .mob/.atk/.ani 构造完整攻击（帧、框、反应、伤害）」验收（§5.3 CE-04 partial）。',
})

set(['DMG-01'], { status: 'passed', tests: D, note: '.atk 解析器真实夹具：damage -15/physic/damage/push 30/liftUp 30/hit down；hitStop 缺失为 undefined + 诊断；pvfCatalog 已接 parseAtkScript。' })
set(['DMG-02'], { status: 'passed', tests: D, note: '真实 A12 导出 attack1/2/3：-15/0(缺省)/+20、reaction damage/damage/down、liftUp 30/0/300；core.json 同步。' })
set(['DMG-04'], { status: 'partial', tests: D, reason: 'chrParser 真实夹具通过（gunner/atfighter；t48 补 .chr width/depth→玩家 hurtbox）且 main.ts 已接 moveAttrScale(selfMoveSpeed)、t49 已接 selfAttackSpeed/selfCastSpeed（tests/battle T49-SPEED/T49-SRC-MAIN 通过）；但验收要求的 swordman.chr 850/850/700/600/430/68000 断言、analysis/pvf/params/chr.json 对齐与界面显示校验未见 → 仍 partial。' })
set(['SKILL-01'], { status: 'passed', tests: D, note: 'sklParser 真实夹具 moonlightslash/jumppowerup/upperslash：consume mp/cool time/level info/static data/pvp overlay/command advantage。' })
set(['AI-01'], { status: 'partial', tests: [...D, 'tests/battle/t55-monster.test.ts'], reason: 'mobParser 已解析 .mob aiPattern（botticelli 5 难度×4 路径）；.ai think 树解释器仍未实现（t13 文档 §10 自述；t55 §13.4 遗留：CNRDAIThink 全量状态机/DestinationSelect/Action/MoveMethod/keep distance/intelligence/sight/warlike/cooltime 未接），运行时为数据化 decideMonsterAction；t55 的 thinkTerm/destination 节拍占位已由 t66（A-14）撤销（语义未实证、PC 由 .ai/CNRDAIThink 驱动），改为每 tick 按 decision.action 行动（decision.dx/dy）；.mob [think term]/[destination change term] 仅解析诊断、不参与行为（告警 t55:think-intent 保留改说明）；T66-A14/T55-THINK-DEST（t66 改写）通过 → partial（§5.3 CE-07 blocked（验收目标未落地））。' })
set(['AI-02'], { status: 'partial', tests: [...D, 'tests/battle/t55-monster.test.ts'], reason: 't20 已接 decideMonsterAction → resolveMonsterProgression；**t73 已回退未实证的 `.mob [move speed]` px/s 直消费**（t3 §5.2 U4 / t56 unverified）为旧 Web 显式 provisional 包络 clamp(moveSpeed/260,0.85,2.1) px/tick × 60Hz（goblin 300→69.230769 px/s、botticelli 900→126 封顶、800/2000→126、1→51、≤0→0 不移动、缺省 300→69.23；告警+登记 ext:monster.moveSpeed.*；T73-MOVE-SPEED 通过，原 T55-MOVE-SPEED 更新）；t73 步进限幅 clampMonsterChaseStep 不越过玩家、出生越界不瞬移（clampMonsterMoveToWalkRect）；**t74 已完成：`.mob [move speed]` 直接 px/s 被反证（玩家 .chr 780~960 vs 实测行走 143 px/s）；怪物基准未定位、真实换算仍 unresolved；69.2/126 仅旧 Web 历史包络、非 PC 事实 → CE-16 partial**；t48 已落地 attackSpeedScale（goblin 400→550/1300/3750）；t49 已做出生点不 clamp、spawnOf 行号匹配；t55 已撤销 [fixed]→不追击错误推断（CE-06/CE-11 passed，默认所有怪可移动/追击）；t66（A-14）撤销 t55 的 thinkTerm/destinationChangeTerm 占位节拍（未实证），改为每 tick 按 decision.action 行动（decision.dx/dy 由 decide 同源）；t65（B-01）move 分支输出 moveYScale/moveStopDxPx/moveStopDyPx（profile 可覆盖、缺省 0.65/12/6 + 告警 + 登记）；但 .ai MoveMethod/[keep distance with target]/thinkTerm 语义（PC 原版）仍未接 → 未达 AI-02 验收（§5.3 CE-07 blocked（验收目标未落地））。' })
set(['AI-03'], { status: 'passed', tests: D, note: 't20 运行时接 computeMonsterMaxHp（.mob HP MAX 乘子 + 等级/难度缩放；role 3=Boss/4 单测通过）；t61（A-03）HP MAX 绝对值（goblin 70/foreman 800）默认 ignore 不缩放 + 告警 + 登记 ext:monster.damage.hpMaxMultiplierIgnored，仅显式 hpMaxPolicy=percent-of-base 才 ÷100（t61/A-03 用例通过）；HP 系数仍为 web 回退占位（provisional，去重告警）——验收允许「公式未定位前 profile 系数 + provisional」；tests/data-pvf（含 t61P0Data）、tests/acceptance 通过；t63 复审（round-4）A-03 独立复核通过（goblin 70/foreman 800 不缩放，HP 2083 不变；显式 percent-of-base 才 ÷100）。' })
set(['AI-04'], { status: 'partial', tests: [...D, 'tests-integration/dungeon-revisit.test.ts'], reason: 't20 已接 spawnIndex 匹配 .map [monster]（tests-integration 用例 7 通过）；t48 全量核对 2110/2111 图一致（唯一例外 sample/mapsample.map），t49 已改为 spawnOf 按 .map 原始行号匹配（不再 pvfSpots[spawnIndex] 下标）、出生点不 clamp（CE-06 passed）；t55 已撤销 [fixed]→不追击错误推断（[fixed] 不再禁止移动，CE-11 passed）；但 .map [greed] capableGateMask、[type] [boss]、.dgn [boss map] -1 -1 仍未读取 → 未达 AI-04 验收。' })
set(['AI-05'], { status: 'passed', tests: [...D, 'tests-integration/dungeon-revisit.test.ts', 'tests/battle/t62-p0.test.ts'], note: 't62（A-01）已接：isBoss = sp.role === 3，删除「Boss 房末位即 Boss」自造兜底（T62-A01-BOSS-ROOM-LAST-NORMAL 通过：Boss 房最后一只 role 0/1/2 保持原 role、HP 无 bossMul；T62-A01-ROLE3-BOSS：role 3 → live.role=4 且 HP 用 isBoss?3:sp.role 含 bossMul）；role 1/2 = champion/super champion（isChamp）、role 5..8 APC 不判 Boss（tests-integration 用例 8 通过）；Boss 房由服务端 0:29 role 体现；t63 复审（round-4）A-01 独立复核通过（HP/显示/目标同源）。' })
set(['AI-06'], { status: 'partial', tests: [...D, 'tests/battle/t55-monster.test.ts', 'tests/battle/t62-p0.test.ts'], reason: 't20 已接 decideMonsterAction（数据化状态机）；t48 已落地 attackSpeedScale；t49 已接 mobAttackBoxAt 单侧朝向、reach 数据链、受击反馈、读条/攻速缩放；t55 已接 thinkTerm/destination 节拍（t66/A-14 撤销占位实现，改为每 tick 按 decision.action 行动：T66-A14/T55-THINK-DEST 改写通过）、怪物攻击 .ani 帧时序（T55-ATTACK-ANI）、枪手 #4/#7/#3 与通用职业技能 attack2 时长/帧级部分数据化（T55-SKILL-FRAME）；t62 已接 Boss 判定与 HP 同源（A-01）；t66 已接 A-11 受击动作按 .atk [damage reaction]、A-12 hitStopRaw 变体、B-04 攻击力下限移除、B-05 状态异常时长/倍率回退表化、B-07/B-08/B-10 逐处告警登记（T66-A11/A12/B04/B05/B07/B08/B10 通过）；t65 已接 A-05 hitPoint 跨 windup 恰一次、A-06 ani reach 候选告警、B-09 近战 Y 容差 profile 化；t73 已把怪物移动速度回退旧 Web 包络（goblin 300→69.230769 px/s、≤0→0 不动、步进不越过、出生越界不瞬移；PC 真实换算仍待 t74 实证）；但 .ai 解释器未实现（AI-01）、CNRDAIThink 全量状态机未接、其余技能动作 .ani 总时长未逐个接、B-07 仍 15 处矩形/B-08 仍 15 处字面量（仅登记+告警，未数据化）、无 attack motion 的怪仍回退 220/520（约 59.4% .mob 无 [attack motion]）→ 未达 AI-06 验收「给定 .ai/.mob 样本跑 1s 逻辑断言状态序列」。' })
set(['AI-07'], { status: 'partial', tests: [...D, 'tests/battle/t55-monster.test.ts', 'tests/data-pvf/t61P0Data.test.ts'], reason: 't20 已接 computeMonsterAttackDamage；t49 已传 aniAttackReachPx、mobAtkBox 按 m.facingLeft 单侧；t55 已把怪物攻击 windup/total 用 .mob [attack motion] .ani 帧时序（T55-ATTACK-ANI/T55-ATTACK-ANI-ENGINE 通过）；t61（A-04）.atk [hit info] 仅诊断告警不再作 reach 候选（reach 链：ani.attackBoxes → profile.reachPx → 回退 72/180，t61/A-04 用例通过）；但无 attackAni 的怪仍回退 220/520、.atk [hit info] 语义仍未确认、.ai 攻击帧时序未接 → 未达 AI-07 验收（§5.3 CE-04 partial）；t63 复审 A-04 通过（附残留 low BF-R4-05：source 死成员/占位键，t68 清理）。' })
set(['AI-08'], { status: 'partial', tests: [...D, 'tests/battle/battle-feel.test.ts'], reason: 't20 怪物受击走 computeHitReaction（STUN-01/KNOCK-01/02 已接）；t49 玩家受击反馈已接（resolvePlayerHurtFeedback：硬直 199ms/击退 400/accel 2010，tests/battle T49-HURT-FEEDBACK 通过）；t66（A-11）玩家受击动作按 .atk [damage reaction] 映射（resolvePlayerHurtMotion：down→down；damage/缺失→damage1；damage2 未实证不采用；profile.lineA.hurtMotionByReaction 可覆盖；T66-A11 通过）、t66（A-12）hitStopRaw 变体 → delay/accel 变化（T66-A12 通过）；t65（A-12）明确 hitStopRaw=60 uncertain 与 accel=2010 并逐项告警；但 resolveMonsterHitstunMs 未接（wiring pending AI-08 仍 open）、.mob weight 参与击退未校准 → 仍 partial。' })
set(['AI-09'], { status: 'partial', tests: [...PR, 'tests-integration/dungeon-revisit.test.ts'], reason: 't20 已落地：onBreakableDestroyed → sendDieMonster(poId, actorId, true) + 0:29 对象条目绑定掉落（tests-integration 用例 10 通过；P-1:42 编码通过；ROOM-02-ISOBJECT-142 子项 passed）；但验收要求 WS 抓包/服务端日志/换房不复活回归的 1:42 isObject=true 证据未取得（t20 E2E 只验证打怪 1:42 isObject=false 路径）→ 如实保留 partial。' })
set(['RESULT-01'], { status: 'partial', tests: PR, reason: '0:34 decodePlayResult 已通过（dispatch case 34 → onPlayResult）；main.ts 仍未消费 onPlayResult（仅 0:35 onDungeonClearReward）；t20 E2E 未到 Boss 房、无 0:35→0:72/0:73 4 卡→0:74→0:34 证据（未达成）→ 结算 UI 优先服务端值未验证。' })
set(['RESULT-02'], { status: 'passed', tests: PR, note: '0:35 CLEAR_REWARD 解码在 a12Client case 35 既有实现，dungeonEngine.onDungeonClearReward 消费；P-NEWCALLBACK/t14 回归保持。' })
set(['RESULT-04'], { status: 'passed', tests: PR, note: '1:49 首字节 = 实时评分（0..100）或 rankCode 映射（8000/105→99、4500/85→95、80→80）；dungeonEngine.ts:925 sendPlayResult(rawScore, rankCode) 已接 encodePlayResult。' })
set(['PROTO-01', 'PROTO-02', 'PROTO-03'], { status: 'passed', tests: PR, note: 'P-DRIFT①②③：1:30 三字节 [tree,A,B] 回包 {1,tree,A,B}；0:53 先 u8 标志再 u32；1:49 首字节 0..100。' })
set(['PROTO-04', 'PROTO-05', 'PROTO-06', 'PROTO-07', 'PROTO-08'], { status: 'passed', tests: PR, note: 'P-INTERACT（1:15/1:21/1:46/1:48 回调）、P-1:19（MOVE_ITEMSPACE 18 字节）与 tests-protocol 52 项通过。' })
set(['PROTO-09', 'PROTO-11', 'PROTO-16'], { status: 'passed', tests: PR, note: 'P-1:19/1:25/1:17 编码字段断言；P-TRANSPORT 13 字节头 + CRC 输入长度 18；1:25 onEquipRepaired 既有分支。' })

set(['PVF-01', 'PVF-02', 'PVF-03', 'PVF-04', 'PVF-05'], { status: 'passed', tests: D, note: 'aniParser 修 0x0B ge6=4B、文本/二进制判定、0x18/0x1A/0x01 与 0x12/0x1C 标签；data-acceptance PVF-01..05 断言通过。' })
set(['PVF-08', 'PVF-09', 'PVF-10', 'PVF-11'], { status: 'passed', tests: D, note: 'mob/skl/atk/chr 真实夹具解析 + pvfCatalog 接入（atk/chr/mob/skl 四解析器）；字段消费到运行时由 t20 完成。' })
set(['PVF-13'], { status: 'passed', tests: D, note: 't20 运行时接线：main.ts L519-527 消费 res.version（rejected/pvf-only/!engineConstantsAllowed → showVersionReject 遮罩并 return；A12 exact 进入玩法）；pvfWorker resolveVersionProfile 已接；tests/data-pvf versionProfile 通过（pvfWorker 版本解析）；A5 真实资源切换仍 blocked（A5 项）。' })
set(['PVF-17'], { status: 'passed', tests: ['tests/physics/wasm-crosscheck.test.ts', 'tests/physics/physics.test.ts'], note: 'Go/TS profile 同源（core/sim/profiles 与 src/data/profiles 字节一致）+ physicsProbe 跨内核逐项对拍通过；TS 运行时仍不再调用 wasm step（按 t12 设计：纯函数同源 + 对拍），非交互性能路径。' })

// ---- P1 项 ----
set(['MOVE-07'], { status: 'partial', tests: P, reason: 'input.ts 已支持 setKeyConfig（profile.lineA.input，dashTapWindowFrames=16）与双击/Shift；1:235 键位保存未发送、双击窗口无 t4 实测（t4 阻塞）。' })
set(['MOVE-08'], { status: 'partial', tests: P, reason: 'main.ts sendTownMove 已按 hypot(vel) 实际上报速度；0:22 onUserMove 仍只取 actorId/x/y/dir，忽略他人 speed（wiring-audit pending MOVE-08 仍 open）。' })
set(['MOVE-09'], { status: 'partial', tests: P, reason: 'tickHz=60 固定步进已按 profile；积分次序/步长实测待 t4（CAL-04），rAF 累加器与 old catch-up 仍在 main.ts。' })
set(['JUMP-01'], { status: 'blocked', tests: P, reason: 't4 动态校准受阻：vz 采用 [jump power] 430 为 provisional（Go/TS profile 均标 provisional，未取得原版实测）；不得当作已实证通过。' })
set(['JUMP-03'], { status: 'partial', tests: P, reason: 'profile 录有 0.8~1.2 / 0.9~1.1 区间（单测验证存在），但 Go/TS 运行时未消费 floatRandom（line-a §9 #6）；浮空初速随机待 t4。' })
set(['HITSTOP-01', 'HITSTOP-02'], { status: 'blocked', tests: P, reason: 't4 未定位独立 hitstop：A12 全量 .atk 无 hit stop 标签，hitStopRaw=60 为工具默认 provisional，profile hitstop.ticks=0 默认不启用；冻结范围/弹道时序未实现（line-a §9 #1/#2）。' })
set(['BOX-02'], { status: 'partial', tests: P, reason: '投射物伤害经 applyHitboxDamage 使用 3D AABB（boxesOverlap + hurtbox）；无投射物专项验收/发射时序对照（BOX-06 类）。' })
set(['BOX-04'], { status: 'blocked', tests: [], reason: '命中去重/单次命中数语义未定位（sub_56CE30/box 激活与去重函数未反编译，t4/CAL-05 阻塞），未实现去重集合。' })
set(['BOX-06'], { status: 'partial', tests: [...P, 'tests/battle/battle-feel.test.ts', 'tests/battle/t55-monster.test.ts'], reason: 't49 普攻（含冲刺/跳跃）已改 .ani 0x0F 帧级 + sampleFrameBoxes、技能读条 .skl [casting time] 已接、攻速/施放缩放时钟已接；t55 部分：枪手 #4/#7/#3 改 .ani 0x0F 帧级（T55-SKILL-FRAME；无框回落矩形 t55:skill-rect-fallback）、通用职业技能 attack2 时长经 aniActionDurationMs 数据化、枪手 jumpattack 子弹改读 .atk；但 attack1/2 无帧框仍走 profile fallback，技能命中仍约 14–15 处 applyHitboxDamage 矩形（投射物/爆炸/无 0x0F 技能），枪手蓄力/连射 maxHoldMs 字面量，其余技能动作 .ani 总时长未逐个接 → partial（t49/t55 §11/§13.4 遗留）。' })
set(['DMG-05'], { status: 'partial', tests: D, reason: 'chrParser weaponHitInfo/weaponSkillInfo 6 行解析通过；运行时未消费武器命中/技能倍率表（wiring 未见 weaponSkillInfo 消费）。' })
set(['DMG-03'], { status: 'partial', tests: [...D, 'tests/data-pvf/t61P0Data.test.ts'], reason: 't20 已接 computeDamage（暴击/背击/浮动经 profile.combat + 显式回退表；旧 Math.random<0.28 已清除）；t61（A-02）已修：未 verified 的 back attack crit rate 不再替换为 0，保持主暴击率并告警 + 登记 keepMainRate（explicit-backAttack / profile-verified-backAttack 才采用；t61/A-02 用例通过）；但调用未传 rng（默认 Math.random，不可复现；A-09 待）、属性/命中/防御/元素未读、未取得 PC 实测校准（t4 受阻）；公式本身 provisional；t63 复审（round-4）A-02 独立复核通过（未 verified 保持主暴击率 0.28、不采用回退 0）。' })
set(['DMG-06'], { status: 'partial', tests: D, reason: 't20 computeDamage 已接（旧硬编码清除）；但 dungeonEngine L3846 调用未传 rng，rng 缺省 Math.random → 战斗随机不可回放（验收要求注入 RNG/同 seed 可复现；wiring-audit pending DMG-06 仍 open）。' })
set(['SKILL-02'], { status: 'partial', tests: [...D, 'tests/battle/t55-monster.test.ts'], reason: '技能表仍硬编码（名称匹配分支），t20 仅接了 MP/冷却/倍率（resolveMpCost/resolveCooldown/resolveSkillMultiplierFromLevelInfo）；t49 已接技能读条 [casting time] 与动作/读条时钟缩放（T49-SKILL/T49-CLOCK 通过）；t55 已把枪手 #4/#7/#3 与通用职业技能 attack2 的时长数据化（T55-SKILL-FRAME）；但 [type]/[command]/动作名/.ani 名/static data 数据驱动与其他技能动作 .ani 总时长未完成 → partial。' })
set(['SKILL-03'], { status: 'blocked', tests: [...D, 'tests/battle/battle-feel.test.ts', 'tests/battle/t55-monster.test.ts'], reason: '帧事件驱动状态机未完成：t49 仅接普攻/冲刺/跳跃 .ani 时长与技能读条 [casting time]；t55 把枪手 #4/#7/#3 与通用职业技能 attack2 的时长/帧级部分数据化（T55-SKILL-FRAME）；t66（B-07）15 处 applyHitboxDamage 逐处 warnOnce 登记（t66:skill-rect）、t66（B-08）15 处 maxHoldMs 逐处登记（t66:skill-hold，数值未改）、t66（B-10）帧窗 2..5 与 fallbackBox 逐处动作名告警；但其余技能动作 .ani 总时长未逐个接、命中框仍 15 处硬编码矩形（未数据化）、取消帧/连段窗口未数据化（t49/t55 遗留）→ blocked。' })
set(['SKILL-04'], { status: 'partial', tests: D, reason: 't20 已接 resolveMpCost/resolveCooldown（L1932/1940，含 commandAdvantageRaw；旧 Math.max(700, Math.min(25000…)) 硬编码已清除）；但武器 [weapon skill info] 倍率未传、onSkillCooldown 事件供 UI 未见、HITSTOP-02 时钟不统一 → 仍 partial。' })
set(['SKILL-05'], { status: 'blocked', tests: [], reason: '已学技能旁路/技能等级未实现（t20 接线范围）。' })
set(['SKILL-06'], { status: 'partial', tests: [...PR, 'tests/battle/t62-p0.test.ts', 'tests/data-pvf/t61P0Data.test.ts'], reason: 't62（B-06）+ t61（E-13）已接：1:47 成功 ack 后由 main.onStackableUsed(ok, slot) → resolveStackableAck 按 PVF stackable 数值恢复 HP/MP 并扣 1 个（T62-B06-NO-PREHEAL/ACK-FAIL/ACK-SUCCESS-PVF/ACK-FALLBACK/T62-E13-PVF-VALUES 通过）；失败不改 HP/MP 不扣数量不预加；数值未就绪显式回退 35% + 告警；冷却/限制仅诊断不拦截（语义未实证、服务端权威）；A12 stackable 无地图/城镇限制字段；t63 复审（round-4）：B-06 与 E-13 数据侧通过；但 E-13 引擎侧 `%`/aux/target 为 provisional 假设、当前 warnings=[] 未告警未登记（BF-R4-01 high 阻断，t68 修）；buff 类/状态类效果仅按 0 恢复未应用、城镇成功 ack 无引擎飘字/动画 → partial（不写成「E-13 语义正确」）。' })
set(['SKILL-07', 'SKILL-08'], { status: 'blocked', tests: [], reason: '状态异常/潜能爆发等 buff 尚未数据化实现（t12/t13 范围外，t20 接线）。' })
set(['SKILL-09'], { status: 'blocked', tests: [], reason: '技能动作/ani 映射未实现（运行时仍旧技能表）。' })
set(['SKILL-10'], { status: 'partial', tests: [...D, 'tests/battle/battle-feel.test.ts'], reason: 't20 已接 resolveSkillMultiplierFromLevelInfo（L1973；.skl [level info] 第 0/3 列；缺行显式回退 1.65+0.13×Lv）；t49 已接技能读条 [casting time] 与攻速/施放缩放（T49-SKILL/T49-CLOCK 通过）；但验收要求「帧事件表驱动、每个技能按 .ani 帧激活攻击框/判定」未实现（技能动作 .ani 总时长未逐个接、技能命中仍 15 处硬编码矩形；SKILL-03 未做）→ 仍 partial（t49 §11 遗留；§5.3 CE-03 partial）。' })
set(['ROOM-01'], { status: 'blocked', tests: [], reason: '房间门掩码 .dgn [greed]/canGo 与 .map [boss map] 未读取（t3 分析；t20 未接）。' })
// ROOM-02 是 t10 的 P0 整项（不止 D1）：D1 重访 8 字节 + 首访对象条目 + hellEnabled + cleared(mode=2) 首访 +
// spawnIndex 索引 .map [monster] + role===3=Boss + 1:42 isObject=true。按 captain 裁决：
//   ROOM-02 状态 = D1 子项通过 AND 其余子项全部落地并验证 → passed；其余未修/未证 → partial（逐条列缺口），不得仅因 D1 通过而 passed。
// 状态由 room02-status.mjs 动态检测（D1 子项内部由 d1-status.mjs 判：协议+引擎+真实测试输出+analysis/e2e-run2 产物，文档仅辅助）。
set(['ROOM-02'], {
  status: ROOM02.verdict === 'passed' ? 'passed' : 'partial',
  tests: [...PR, 'tests/acceptance/d1-revisit-acceptance.test.ts', 'tests-integration/dungeon-revisit.test.ts'],
  ...(ROOM02.verdict === 'passed'
    ? { note: `ROOM-02 全子项通过（由 room02-status.mjs 动态判定）：${ROOM02.reason}` }
    : {
        reason: `ROOM-02 整项 partial（${ROOM02.passedCount}/${ROOM02.totalCount} 子项通过；由 room02-status.mjs 动态判定，D1 子项=${ROOM02.d1Verdict}）：${ROOM02.gaps.join('；')}`,
      }),
})
set(['ROOM-03'], { status: 'blocked', tests: [], reason: '0:28 后 4 字节/Boss 房语义未处理（t3 分析）。' })
set(['ROOM-04'], { status: 'partial', tests: ['tests-integration/dungeon-revisit.test.ts'], reason: 't20 已接 0:29 对象条目绑定预生成掉落（tests-integration 用例 10 通过）；击杀掉落显示坐标（x=m.x+i*22,y=m.y）/1:46 近怪保证/换房清空未按 t3 核对实现 → partial。' })
set(['ROOM-05'], { status: 'blocked', tests: [], reason: '翻牌 3950ms 自动翻牌 / 1:73/1:75 ack 时序未实现（t3/t8）；t20 E2E 未到 Boss 房、无 0:35→0:72/0:73 4 卡→0:74 证据（未达成）。' })
set(['ROOM-07'], { status: 'blocked', tests: [], reason: '经验/掉落/金币/物品归属（0:37/0:35 等）未逐项核对实现。' })
set(['ROOM-06'], { status: 'partial', tests: PR, reason: '1:49 body[0] 0..100 已修（P-DRIFT③）且 sendPlayResult 已按实时分；0:34 解码通过但 main.ts 未接 onPlayResult；t20 E2E 未到 Boss 房、0:35→0:72/0:73 4 卡→0:74→0:34/1:49 未达成（Boss/翻牌未达成，如实记录）→ partial。' })
set(['RESULT-03'], { status: 'blocked', tests: [], reason: '1:72/1:73/1:74/1:75 自动翻牌时序未实现/未验证。' })
set(['RESULT-05'], { status: 'partial', tests: [], reason: 't20 运行时已调用 sendUseCoin(44)/sendDieCharacter(43)/sendGiveupGame(45)（dungeonEngine L1384/L4108，main.ts L3004/3014/3330）；但 1:43/1:44/1:45 ack 解析未见、复活 HP/MP/无敌未实测、无浏览器死→复活回归证据（wiring-audit pending RESULT-05 仍 open）。' })
set(['PROTO-15'], { status: 'blocked', tests: PR, reason: 'A12 1:1 LOGIN 回调存在；A5 布局/切换依赖 ch5（t24 未实现）。' })
set(['PVF-12'], { status: 'blocked', tests: [], reason: '文本编码/GB18030 回退未实现（data-pvf 未做该改造）。' })
set(['PVF-14'], { status: 'blocked', tests: [], reason: '公开 API 不返回激活 clientVersion（服务端/版本识别侧未改；t6/t24 范围）。' })
set(['PVF-15'], { status: 'blocked', tests: [], reason: '展示/目录/职业硬编码外置未完成（t13 不在范围）。' })
set(['PVF-16'], { status: 'blocked', tests: D, reason: 'tests/core.json 仍保留 hitStop:60 工具默认值（data-acceptance DMG-02 记录），未清理为纯 PVF 事实；line-a §9 #1 已声明 provisional。' })

// ---- ch5 / A5（t24 未实现：web-client/src/ch5、tests-ch5 不存在）----
set(['A5-05', 'A5-13', 'A5-14', 'A5-16'], {
  status: 'blocked',
  tests: D,
  reason: 'ch5 兼容未实现（t24 未启动/未交付：src/ch5 不存在）；仅已验证安全拒绝：A5 draft engine=null→pvf-only 不套 A12（data-acceptance 通过）、ch5 transport 抛错、缓存命名空间隔离；真实 A5 资源/引擎常量/协议布局待 t23/t24/t25/t31。',
})
set(['A5-01', 'A5-02', 'A5-04', 'A5-06', 'A5-07', 'A5-08', 'A5-09', 'A5-10', 'A5-11', 'A5-12', 'A5-15'], {
  // A5-03 在矩阵中为 P2（不属 P0/P1 强制映射；见 P2_IDS）
  status: 'blocked',
  tests: PR,
  reason: 'ch5 协议/资源/版本适配未实现（t24/t23 未交付）；createTransportForProfile("ch5") 被显式拒绝（禁止 A12 冒充）。',
})

// ---- .tvmp 动态校准（t4 受阻）----
set(['CAL-01', 'CAL-02', 'CAL-03', 'CAL-04', 'CAL-05', 'CAL-06', 'CAL-07'], {
  status: 'blocked',
  tests: P,
  reason: 't4 动态校准受阻（hook 命中 0 次、DirectInput 注入未生效），未取得原版实测；对应数值为 provisional 并在 profile/文档标注（t4 §7 替代方案）。',
})

// P2 8 项 + 无优先级 PROTO-10 不作为 P0/P1 强制映射（矩阵文档另列）
export const ACCEPTANCE_MAP = map
export const P2_IDS = ['RESULT-06', 'PROTO-12', 'PROTO-13', 'PROTO-14', 'PVF-06', 'PVF-07', 'A5-03', 'A5-17']
export const UNRATED_IDS = ['PROTO-10']
