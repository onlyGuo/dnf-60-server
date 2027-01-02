// t137（P0 音效第一批）：audio.xml 解析（RANDOM TAG+PROB / GROUP / 属性）、PROB 加权、标签解析、BGM 选择、
// 玩家事件标签映射、`.mob` 五类音效字段（真实 foreman 夹具）、pvfWorker/audio/main/dungeonEngine 源码锚点。
// 真实数据：game-files/ch12/audio.xml（763,079 B；t132/t133）。夹具 tests/data-pvf/fixtures/t137/ 为从真实文件逐字抽取的片段。
// 运行：cd web-client; node --test tests/data-pvf/t137Audio.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  parseAudioXml,
  pickWeightedRandom,
  resolveAudioTagVariant,
  pickBgmTagFromMapSounds,
  audioTagKind,
  type AudioTagMap,
} from '../../src/data-pvf/audioXml.ts'
import { pickPlayerAudioTag, PLAYER_AUDIO_TAGS } from '../../src/data-pvf/playerAudioTags.ts'
import { parseMobScript } from '../../src/data-pvf/mobParser.ts'

const here = (rel: string): string => fileURLToPath(new URL(rel, import.meta.url))
const readText = (rel: string): string => fs.readFileSync(here(rel), 'utf8').replace(/\r\n/g, '\n')

const subsetXml = readText('./fixtures/t137/audio-subset.xml')
const foremanMob = readText('./fixtures/t137/foreman_gonlinitem.mob.txt')
const realAudioPath = here('../../../game-files/ch12/audio.xml')
const hasRealAudio = fs.existsSync(realAudioPath)
// t142（R20-F1）：真实 chiefmong.mob（monster/act8/chiefmong/chiefmong.mob）——damageSound = `DREAMMAN_DMG_01`（自引用 RANDOM 组）
const chiefmongMobPath = here('./fixtures/t142/chiefmong.mob.txt')
const hasChiefmongMob = fs.existsSync(chiefmongMobPath)
const chiefmongMob = hasChiefmongMob ? fs.readFileSync(chiefmongMobPath, 'utf8').replace(/\r\n/g, '\n') : ''

/* ============================== 1) audio.xml 解析（真实片段夹具） ============================== */

test('T137-PARSE-SUBSET：EFFECT/MUSIC/AMBIENT/RANDOM(TAG+PROB)/GROUP 解析；空 EFFECT 跳过；属性留存', () => {
  const p = parseAudioXml(subsetXml)
  // EFFECT：真实文件 6,445 含 1 个空 <EFFECT/> → 夹具 skipped=1
  assert.equal(p.effects['SM_ATK_01'], 'sounds/char/swordman/sm_atk_01.wav')
  assert.equal(p.effects['SM_DIE'], 'sounds/char/swordman/sm_die.wav')
  assert.equal(p.stats.skipped, 1, '空 <EFFECT/> 跳过')
  // MUSIC：audio.xml 内 FILE 原文（反斜杠→'/'，保留大小写；manifest 映射在 worker 侧）
  assert.equal(p.music['M_FOREST_TOWN'], 'music/forest_town.ogg')
  assert.equal(p.music['M_CHARACTER_SELECT_NEW'], 'music/characterSelectStage_new.ogg')
  assert.equal(p.music['M_CHARACTERSELECTSTAGE_NEW'], undefined, '旧硬编码标签不在 audio.xml')
  // AMBIENT：单独归类 + 同时保留在 effects（旧 loadAudioByTagOrPath 语义：AMBIENT 的 wav 可当 sfx 播）
  assert.equal(p.ambient['MOSQUITO_LOOP'], 'sounds/effect/amb/mosquito.wav')
  assert.equal(p.effects['MOSQUITO_LOOP'], 'sounds/effect/amb/mosquito.wav')
  // 属性（仅解析留存；本批不消费混音）
  assert.deepEqual(p.attrs['SM_ATK_01'], { volumeAdjust: 0, priority: 0 })
  assert.deepEqual(p.attrs['M_FOREST_TOWN'], { loopDelay: 0, volumeAdjust: 0 })
  assert.deepEqual(p.attrs['MOSQUITO_LOOP'], { loopDelay: 30, loopDelayRange: 10 })
  assert.deepEqual(p.attrs['R_SM_ATK'], undefined, 'R_SM_ATK 无顶层数值属性')
  // RANDOM：旧实现按 ID="..." 抽子项 → 0/1298；真实是 <ITEM TAG=.. PROB=..>
  assert.deepEqual(p.randomItems['R_SM_ATK'], [
    { tag: 'SM_ATK_01', prob: 33 },
    { tag: 'SM_ATK_02', prob: 33 },
    { tag: 'SM_ATK_03', prob: 34 },
  ])
  assert.deepEqual(p.random['R_SM_ATK'], ['SM_ATK_01', 'SM_ATK_02', 'SM_ATK_03'], '旧 random 字段保持（无 PROB）')
  assert.deepEqual(p.randomItems['R_SM_DMG'], [
    { tag: 'SM_DMG_01', prob: 33 },
    { tag: 'SM_DMG_02', prob: 33 },
    { tag: 'SM_DMG_03', prob: 34 },
  ])
  assert.deepEqual(p.randomItems['R_PR_ATK_01'], [
    { tag: 'PR_ATK_01', prob: 25 },
    { tag: 'PR_ATK_02', prob: 25 },
    { tag: 'PR_ATK_03', prob: 25 },
    { tag: 'PR_ATK_ONE', prob: 25 },
  ])
  // GROUP：TAG + DELAY/DELAY_RANGE（秒）；成员可引用 RANDOM
  const g = p.groups['G_BACK_SUPLEX_START']
  assert.ok(g && g.length >= 1, 'GROUP 已解析')
  assert.equal(g[0].tag, 'FT_BACK_SUPLEX')
  assert.equal(g[0].delay, 0.5)
  assert.equal(g[0].delayRange, 0)
  assert.equal(p.stats.randomGroups, 5, '夹具 5 个 RANDOM（R_SM_ATK/R_SM_DMG/R_PR_ATK_01/R_TEST_NESTED/R_TEST_BADPROB）')
  assert.equal(p.stats.groups, 1)
  assert.equal(p.stats.groupItems, g.length)
  // 非法 PROB（0/非数）按 1 处理 + warnings
  assert.deepEqual(p.randomItems['R_TEST_BADPROB'], [
    { tag: 'SM_ATK_01', prob: 1 },
    { tag: 'SM_ATK_02', prob: 1 },
  ])
  assert.ok(p.warnings.length >= 2, '非法 PROB 记 warnings')
})

test('T137-WEIGHTED：PROB 加权选择（固定 rng 边界）；RANDOM 先选变体再解析（支持嵌套）；非 RANDOM 原样返回', () => {
  const p = parseAudioXml(subsetXml)
  const tags: AudioTagMap = p
  const items = p.randomItems['R_SM_ATK']
  // 33/33/34 → 边界：rng<0.33→01；[0.33,0.66)→02；≥0.66→03
  assert.equal(pickWeightedRandom(items, () => 0.0), 'SM_ATK_01')
  assert.equal(pickWeightedRandom(items, () => 0.329), 'SM_ATK_01')
  assert.equal(pickWeightedRandom(items, () => 0.33), 'SM_ATK_02')
  assert.equal(pickWeightedRandom(items, () => 0.659), 'SM_ATK_02')
  assert.equal(pickWeightedRandom(items, () => 0.66), 'SM_ATK_03')
  assert.equal(pickWeightedRandom(items, () => 0.999), 'SM_ATK_03')
  // 固定 rng 解析标签：R_SM_ATK → SM_ATK_0x（主线程用实际变体做缓存键，旧实现按组名缓存永远同变体）
  assert.equal(resolveAudioTagVariant(tags, 'R_SM_ATK', () => 0.0), 'SM_ATK_01')
  assert.equal(resolveAudioTagVariant(tags, 'R_SM_ATK', () => 0.5), 'SM_ATK_02')
  assert.equal(resolveAudioTagVariant(tags, 'R_SM_ATK', () => 0.9), 'SM_ATK_03')
  // 嵌套 RANDOM：R_TEST_NESTED → R_SM_ATK → SM_ATK_0x
  assert.equal(resolveAudioTagVariant(tags, 'R_TEST_NESTED', () => 0.0), 'SM_ATK_01')
  assert.equal(resolveAudioTagVariant(tags, 'R_TEST_NESTED', () => 0.99), 'SM_ATK_03')
  // 非 RANDOM / 未知 / 路径原样
  assert.equal(resolveAudioTagVariant(tags, 'SM_ATK_01'), 'SM_ATK_01')
  assert.equal(resolveAudioTagVariant(tags, 'M_FOREST_TOWN'), 'M_FOREST_TOWN')
  assert.equal(resolveAudioTagVariant(tags, 'NO_SUCH_TAG'), 'NO_SUCH_TAG')
  assert.equal(resolveAudioTagVariant(tags, 'sounds/x/y.wav'), 'sounds/x/y.wav')
  assert.equal(resolveAudioTagVariant(null, 'R_SM_ATK'), 'R_SM_ATK', '无标签表原样')
  // 兼容旧结构（只有 random: string[]）：等概率
  const legacy = { music: {}, effects: {}, random: { R_X: ['A', 'B'] } }
  assert.equal(resolveAudioTagVariant(legacy, 'R_X', () => 0.0), 'A')
  assert.equal(resolveAudioTagVariant(legacy, 'R_X', () => 0.6), 'B')
})

test('T137-BGM-PICK：从 map.sounds 选首个 MUSIC 标签；无 MUSIC 返回 null（不播）；EFFECT 开头不再误当 BGM', () => {
  const p = parseAudioXml(subsetXml)
  assert.equal(pickBgmTagFromMapSounds(['SM_ATK_01', 'M_FOREST_TOWN'], p), 'M_FOREST_TOWN', '首标签 EFFECT → 取后面的 MUSIC')
  assert.equal(pickBgmTagFromMapSounds(['M_FOREST_TOWN', 'SM_ATK_01'], p), 'M_FOREST_TOWN')
  assert.equal(pickBgmTagFromMapSounds(['sm_atk_01', ' m_character_select_new '], p), 'M_CHARACTER_SELECT_NEW', '大小写/空白容错')
  assert.equal(pickBgmTagFromMapSounds(['SM_ATK_01', 'R_SM_ATK'], p), null, '无 MUSIC → null（调用方告警一次并跳过）')
  assert.equal(pickBgmTagFromMapSounds([], p), null)
  assert.equal(pickBgmTagFromMapSounds(['M_FOREST_TOWN'], null), null, '标签表未加载 → null')
  assert.equal(audioTagKind(p, 'M_FOREST_TOWN'), 'music')
  assert.equal(audioTagKind(p, 'R_SM_ATK'), 'random')
  assert.equal(audioTagKind(p, 'G_BACK_SUPLEX_START'), 'group')
  assert.equal(audioTagKind(p, 'SM_ATK_01'), 'effect')
  assert.equal(audioTagKind(p, 'MOSQUITO_LOOP'), 'ambient')
  assert.equal(audioTagKind(p, 'NO_SUCH_TAG'), 'unknown')
})

/* ============================== 2) 真实 audio.xml 全量统计（存在时运行） ============================== */

test('T137-REAL-AUDIO：真实 audio.xml 全量解析统计（1,298 RANDOM/3,239 ITEM/64 GROUP/130 成员）', { skip: !hasRealAudio }, () => {
  const xml = fs.readFileSync(realAudioPath, 'utf8')
  const p = parseAudioXml(xml)
  // 与 t133 文档的差异说明：MUSIC 170 + EFFECT FINALSPIRIT（.ogg；旧规则 .ogg 归 music）= 171；
  // EFFECT 6,445 含 1 个空 → 6,444 有效，其中 FINALSPIRIT 归 music → 6,443 + AMBIENT 571 = effects 7,014。
  assert.equal(p.stats.randomGroups, 1298)
  assert.equal(p.stats.randomItems, 3239)
  assert.equal(p.stats.groups, 64)
  assert.equal(p.stats.groupItems, 130)
  assert.equal(p.stats.ambient, 571)
  assert.equal(p.stats.music, 171, 'MUSIC 170 + EFFECT .ogg 1')
  assert.equal(p.stats.effects, 7014, 'EFFECT 有效 6443（去空、去 .ogg）+ AMBIENT 571')
  assert.equal(p.stats.skipped, 1, '空 <EFFECT/>')
  assert.equal(p.warnings.length, 0, '真实文件 PROB/DELAY 全部合法')
  // 具体值
  assert.deepEqual(p.randomItems['R_SM_ATK'], [
    { tag: 'SM_ATK_01', prob: 33 },
    { tag: 'SM_ATK_02', prob: 33 },
    { tag: 'SM_ATK_03', prob: 34 },
  ])
  assert.equal(p.groups['G_BACK_SUPLEX_START'][0].tag, 'FT_BACK_SUPLEX')
  assert.equal(p.music['M_CHARACTER_SELECT_NEW'], 'music/characterSelectStage_new.ogg')
  assert.equal(p.music['M_CHARACTERSELECTSTAGE_NEW'], undefined)
  assert.equal(p.randomItems['R_GN_ATK'], undefined, '男枪手无 R_GN_ATK 标签（audio.xml 实测）')
  assert.ok(p.randomItems['R_GN_DMG'] && p.randomItems['R_GN_DIE'], 'R_GN_DMG / R_GN_DIE 存在')
  assert.ok(p.effects['WZ_ATK_01'], 'WZ_ 位于 sounds/char/wizard → 魔法师前缀（不是格斗家）')
  assert.ok(p.effects['FT_ATK_01'], 'FT_ 位于 sounds/char/fighter → 格斗家前缀')
  // 所有 RANDOM 成员的 PROB 都为正有限值；RANDOM 子项全部是字符串
  let bad = 0
  for (const items of Object.values(p.randomItems)) for (const it of items) if (!Number.isFinite(it.prob) || it.prob <= 0) bad++
  assert.equal(bad, 0)
  // 玩家映射的每个标签都真实存在
  const lookup = (t: string): boolean => !!(p.effects[t] || p.music[t] || p.randomItems[t] || p.groups[t])
  const missing: string[] = []
  for (const [job, ev] of Object.entries(PLAYER_AUDIO_TAGS)) {
    for (const [k, v] of Object.entries(ev as Record<string, string | string[]>)) {
      for (const t of Array.isArray(v) ? v : [v]) if (!lookup(t)) missing.push(`${job}:${k}:${t}`)
    }
  }
  assert.deepEqual(missing, [], 'PLAYER_AUDIO_TAGS 全部标签在 audio.xml 存在')
  // 加权选择在真实数据上分布合理（固定 rng 边界，不依赖随机）
  const rSm = p.randomItems['R_SM_ATK']
  assert.equal(pickWeightedRandom(rSm, () => 0.0), 'SM_ATK_01')
  assert.equal(pickWeightedRandom(rSm, () => 0.33), 'SM_ATK_02')
  assert.equal(pickWeightedRandom(rSm, () => 0.66), 'SM_ATK_03')
})

/* ============================== 3) 玩家事件标签映射 ============================== */

test('T137-PLAYER-TAGS：职业前缀实测（WZ=魔法师 / FT=格斗家）；圣职者按连段；无标签职业不猜（返回空串）', () => {
  assert.equal(pickPlayerAudioTag(0, 'attack'), 'R_SM_ATK')
  assert.equal(pickPlayerAudioTag(0, 'damage'), 'R_SM_DMG')
  assert.equal(pickPlayerAudioTag(0, 'die'), 'SM_DIE')
  assert.equal(pickPlayerAudioTag(0, 'jump'), 'SM_JUMP')
  assert.equal(pickPlayerAudioTag(1, 'attack'), 'R_FT_ATK')
  assert.equal(pickPlayerAudioTag(1, 'damage'), 'R_FT_DMG')
  assert.equal(pickPlayerAudioTag(1, 'die'), 'R_FT_DIE')
  assert.equal(pickPlayerAudioTag(1, 'jump'), 'FT_JUMP')
  // job 2 神枪手：无 R_GN_ATK → attack 不播（返回 ''）；受击/死亡/跳跃有
  assert.equal(pickPlayerAudioTag(2, 'attack'), '')
  assert.equal(pickPlayerAudioTag(2, 'damage'), 'R_GN_DMG')
  assert.equal(pickPlayerAudioTag(2, 'die'), 'R_GN_DIE')
  assert.equal(pickPlayerAudioTag(2, 'jump'), 'GN_JUMP')
  // job 3 魔法师 = WZ（wizard 目录），不是格斗家
  assert.equal(pickPlayerAudioTag(3, 'attack'), 'R_WZ_ATK')
  assert.equal(pickPlayerAudioTag(3, 'damage'), 'R_WZ_DMG')
  assert.equal(pickPlayerAudioTag(3, 'die'), 'WZ_DIE')
  assert.equal(pickPlayerAudioTag(3, 'jump'), 'WZ_JUMP')
  // job 4 圣职者：三段普攻 R_PR_ATK_01..03
  assert.equal(pickPlayerAudioTag(4, 'attack', 1), 'R_PR_ATK_01')
  assert.equal(pickPlayerAudioTag(4, 'attack', 2), 'R_PR_ATK_02')
  assert.equal(pickPlayerAudioTag(4, 'attack', 3), 'R_PR_ATK_03')
  assert.equal(pickPlayerAudioTag(4, 'attack', 9), 'R_PR_ATK_03', '越界钳制到末段')
  assert.equal(pickPlayerAudioTag(4, 'attack', 0), 'R_PR_ATK_01')
  assert.equal(pickPlayerAudioTag(4, 'damage'), 'R_PR_DMG')
  assert.equal(pickPlayerAudioTag(4, 'die'), 'PR_DIE')
  assert.equal(pickPlayerAudioTag(4, 'jump'), 'PR_JUMP')
  // job 5 女枪手 = FG；job 6 暗夜使者 = TF（t142/R20-F2 更正：TF_JUMP 真实存在，audio.xml L1547）；job 7 男格斗家 = MF
  assert.equal(pickPlayerAudioTag(5, 'attack'), '')
  assert.equal(pickPlayerAudioTag(5, 'damage'), 'R_FG_DMG')
  assert.equal(pickPlayerAudioTag(5, 'die'), 'R_FG_DIE')
  assert.equal(pickPlayerAudioTag(5, 'jump'), 'FG_JUMP')
  assert.equal(pickPlayerAudioTag(6, 'damage'), 'R_TF_DMG')
  assert.equal(pickPlayerAudioTag(6, 'die'), 'TF_DIE')
  assert.equal(pickPlayerAudioTag(6, 'jump'), 'TF_JUMP', 'R20-F2：TF_JUMP 真实存在（sounds/char/thief/tf_jump.wav）→ 暗夜使者起跳有声')
  // 攻击仍无表的映射（候选 R_TF_ATK12/TF_ATK* 语义未确认 → 不猜；job2/5/7 同）
  assert.equal(pickPlayerAudioTag(6, 'attack'), '', 'job6 攻击未接（R_TF_ATK12 候选语义未确认）')
  assert.equal(pickPlayerAudioTag(7, 'attack'), '')
  assert.equal(pickPlayerAudioTag(7, 'damage'), 'R_MF_DMG')
  assert.equal(pickPlayerAudioTag(7, 'die'), 'MF_DIE')
  assert.equal(pickPlayerAudioTag(7, 'jump'), 'MF_JUMP')
  // 未知职业
  assert.equal(pickPlayerAudioTag(99, 'attack'), '')
})

/* ============================== 4) .mob 五类音效（真实 foreman 夹具） ============================== */

test('T137-MOB-SOUNDS：真实 foreman .mob 解析 [damage sound]/[die sound]；注释掉的 [attack sound]/[appear sound]/[ambient sound] 不解析', () => {
  // 真实夹具含：
  //   //[attack sound] `GOLEM_ATK`
  //   //[appear sound] `R_BASHI_MEET` //100
  //   [damage sound] `R_GOBLIN_DMG` //20
  //   [die sound] `R_GOBLIN_DIE`
  //   //[ambient sound] `R_GOLEM_AMB`
  const p = parseMobScript(foremanMob, 'monster/newmonsters/goblin/foreman_gonlin/foreman_gonlinitem.mob')
  assert.equal(p.damageSound, 'R_GOBLIN_DMG')
  assert.equal(p.dieSound, 'R_GOBLIN_DIE')
  assert.equal(p.attackSound, undefined, '注释掉的 [attack sound] 不得当有效值')
  assert.equal(p.appearSound, undefined, '注释掉的 [appear sound] 不得当有效值')
  assert.equal(p.ambientSound, undefined, '注释掉的 [ambient sound] 不得当有效值')
})

/* ============================== 5) 源码锚点（接线不回归） ============================== */

test('T137-SOURCE：pvfWorker 用 parseAudioXml（旧 ID= 抽 RANDOM 已移除）；main 旧 BGM 标签已清；unlock 手势入口；talkWav 单播', () => {
  const worker = readText('../../src/pvfWorker.ts')
  assert.ok(worker.includes("from './data-pvf/audioXml.ts'"), 'pvfWorker 导入纯函数模块')
  assert.ok(worker.includes('const parsed = parseAudioXml(xml)'), 'loadAudioXml 用 parseAudioXml')
  assert.ok(worker.includes('randomItems: parsed.randomItems'), 'audioTags 带 randomItems')
  assert.ok(worker.includes('audioTags.randomItems?.[key]?.length || audioTags.random[key]?.length'), 'loadAudioByTagOrPath 识别 RANDOM')
  assert.ok(worker.includes('!(audioTags.effects?.[key] || audioTags.music?.[key])'), 't142（R20-F1）：worker 对同名具体标签不再二次随机')
  assert.ok(worker.includes('resolveAudioTagVariant(audioTags, key)'), 'worker 兜底按 PROB 加权解析')
  assert.ok(!worker.includes("const itemRe = /ID=\"([^\"]+)\"/gi"), '旧 RANDOM ID= 子项抽取已移除')
  assert.ok(worker.includes('tag: res.tag'), 'loadAudio 回传实际变体标签')
  const audio = readText('../../src/audio.ts')
  assert.ok(audio.includes('resolvePlayableTag'), 'GameAudio 先解析 RANDOM 变体再缓存')
  assert.ok(audio.includes('public unlockFailures = 0'), 'unlock 失败计数')
  assert.ok(audio.includes('async setEnabled(on: boolean)'), '设置开关停/恢复')
  assert.ok(audio.includes('console.warn(`[audio] unlock 失败'), 'unlock 失败不静默')
  const main = readText('../../src/main.ts')
  assert.ok(!main.includes('M_CHARACTERSELECTSTAGE_NEW'), '旧 BGM 标签已清除')
  assert.equal((main.match(/playBgmTag\('M_CHARACTER_SELECT_NEW'\)/g) ?? []).length, 3, '三处角色选择 BGM 改真实标签')
  assert.ok(main.includes('this.res.pickBgmTagFromMapSounds(map.sounds)'), '城镇地图 BGM 选首个 MUSIC')
  assert.ok(main.includes('pickBgmTagFromMapSounds'), '地图 BGM 用纯函数')
  assert.ok(main.includes("document.addEventListener('pointerdown', tryGestureUnlock"), 'pointerdown 解锁（登录/注册按钮覆盖）')
  assert.ok(main.includes("document.addEventListener('keydown', tryGestureUnlock"), 'keydown 解锁（Enter/纯键盘覆盖）')
  assert.ok(main.includes('this.audio.setEnabled(false)'), 'settings:toggle_audio 关闭时停 BGM')
  assert.ok(main.includes('this.audio.unlock().then('), 'settings:toggle_audio 开启时 unlock')
  assert.ok(!main.includes("this.audio.enabled = !this.audio.enabled"), '旧只翻转 enabled 已移除')
  // talkWav：openNpcDialog 不再播（interactWithNpcPlacement 单点播一次）
  const openIdx = main.indexOf('private openNpcDialog(def: NpcDef, customText?: string): void {')
  const openBody = main.slice(openIdx, openIdx + 420)
  assert.ok(!openBody.includes('playSfxTag(def.talkWav)'), 'openNpcDialog 不重复播 talkWav')
  assert.ok(main.includes('interactWithNpcPlacement') && main.includes('if (def.talkWav) void this.audio.playSfxTag(def.talkWav)'), 'interact 处播一次')
  const engine = readText('../../src/dungeonEngine.ts')
  assert.ok(engine.includes('pickBgmTagFromMapSounds'), '地下城房间 BGM 选首个 MUSIC')
  assert.ok(engine.includes('vfx.soundKeys') && engine.includes('sampleAniFrame(ani, vfx.elapsedMs)'), '.ani VFX 帧 sound 逐帧采样')
  assert.ok(engine.includes('pickPlayerAudioTag(job, event, comboStep)') && engine.includes('this.playPlayerSfx(pctx.selfJob'), '玩家事件标签由映射函数驱动')
  assert.ok(engine.includes('this.playPlayerSfx(pctx.selfJob, \'jump\')'), '跳跃事件')
  assert.ok(engine.includes('atkHitWav('), '命中 hitWav 来源= .atk hitWav')
  assert.ok(engine.includes('mob.def?.damageSound') && engine.includes('mob.def?.dieSound'), '怪物受击/死亡音效')
  assert.ok(engine.includes('m.def?.attackSound'), '怪物攻击发起音效')
  assert.ok(engine.includes('if (def?.appearSound)'), '怪物出现音效')
})

/* ============================== 6) t142（R20-F1/F2 复审修复） ============================== */

test('T142-R20-F1-DREAMMAN：自引用 RANDOM 组 DREAMMAN_DMG_01（成员同名 EFFECT 01/02 各 50）→ 同名成员按终态返回，抽样≈50/50（旧 99.7% 偏 02）', { skip: !hasRealAudio }, () => {
  const xml = fs.readFileSync(realAudioPath, 'utf8')
  const p = parseAudioXml(xml)
  // 真实数据：同名具体标签（EFFECT）+ 同名 RANDOM 组
  assert.equal(p.effects['DREAMMAN_DMG_01'], 'sounds/mon/actx_1/dreamman_dmg_01.wav')
  assert.equal(p.effects['DREAMMAN_DMG_02'], 'sounds/mon/actx_1/dreamman_dmg_02.wav')
  assert.deepEqual(p.randomItems['DREAMMAN_DMG_01'], [
    { tag: 'DREAMMAN_DMG_01', prob: 50 },
    { tag: 'DREAMMAN_DMG_02', prob: 50 },
  ])
  assert.equal(p.randomItems['DREAMMAN_DMG_02'], undefined, '02 只有 EFFECT，不是 RANDOM 组')
  // 全库仅此一组自引用（确认修法覆盖且不误伤其它组）
  const selfRef = Object.entries(p.randomItems).filter(([id, items]) => items.some((i) => i.tag === id)).map(([id]) => id)
  assert.deepEqual(selfRef, ['DREAMMAN_DMG_01'], '全库自引用 RANDOM 组仅 DREAMMAN_DMG_01')
  // 固定 rng 边界：<0.5 → 01（不为 0），>=0.5 → 02
  assert.equal(resolveAudioTagVariant(p, 'DREAMMAN_DMG_01', () => 0.0), 'DREAMMAN_DMG_01', 'rng 0 → 选回自身成员 01 时应为终态 01（旧实现会再掷 → 02）')
  assert.equal(resolveAudioTagVariant(p, 'DREAMMAN_DMG_01', () => 0.49999), 'DREAMMAN_DMG_01')
  assert.equal(resolveAudioTagVariant(p, 'DREAMMAN_DMG_01', () => 0.5), 'DREAMMAN_DMG_02')
  assert.equal(resolveAudioTagVariant(p, 'DREAMMAN_DMG_01', () => 0.99999), 'DREAMMAN_DMG_02')
  // 多次分布：4000 次两者都应显著出现（旧实现 ~3987/13 → 01 失败）
  const cnt: Record<string, number> = { DREAMMAN_DMG_01: 0, DREAMMAN_DMG_02: 0 }
  for (let i = 0; i < 4000; i++) {
    const v = resolveAudioTagVariant(p, 'DREAMMAN_DMG_01')
    assert.ok(v === 'DREAMMAN_DMG_01' || v === 'DREAMMAN_DMG_02', `只应返回 01/02（实际 ${v}）`)
    cnt[v]++
  }
  assert.ok(cnt.DREAMMAN_DMG_01 >= 1600 && cnt.DREAMMAN_DMG_01 <= 2400, `01 应≈50%（实际 ${cnt.DREAMMAN_DMG_01}/4000；旧实现 ~13）`)
  assert.ok(cnt.DREAMMAN_DMG_02 >= 1600 && cnt.DREAMMAN_DMG_02 <= 2400, `02 应≈50%（实际 ${cnt.DREAMMAN_DMG_02}/4000）`)
  // 不误伤普通 RANDOM 组：R_SM_ATK 仍按 33/33/34 展开到具体 EFFECT
  const cntSm: Record<string, number> = {}
  for (let i = 0; i < 6000; i++) {
    const v = resolveAudioTagVariant(p, 'R_SM_ATK')
    cntSm[v] = (cntSm[v] || 0) + 1
  }
  for (const t of ['SM_ATK_01', 'SM_ATK_02', 'SM_ATK_03']) assert.ok((cntSm[t] || 0) >= 1200, `R_SM_ATK 仍三档展开（${t}=${cntSm[t] || 0}/6000）`)
  // 真嵌套（夹具 R_TEST_NESTED → R_SM_ATK → SM_ATK_0x）仍可展开
  const fx = parseAudioXml(subsetXml)
  assert.equal(resolveAudioTagVariant(fx, 'R_TEST_NESTED', () => 0.0), 'SM_ATK_01')
  assert.equal(resolveAudioTagVariant(fx, 'R_TEST_NESTED', () => 0.99), 'SM_ATK_03')
  // 纯循环（无同名具体标签）仍由 8 层上限终止、不无限循环
  const cyc: any = { music: {}, effects: {}, random: {}, randomItems: { R_A: [{ tag: 'R_B', prob: 100 }], R_B: [{ tag: 'R_A', prob: 100 }] } }
  assert.equal(resolveAudioTagVariant(cyc, 'R_A'), 'R_A', '纯循环 RANDOM 组在 8 层上限处终止返回当前串')
  // 源码锚点：成员（depth>0）命中同名具体标签 → 终态
  assert.ok(readText('../../src/data-pvf/audioXml.ts').includes('if (depth > 0 && hasConcreteSameName(tags, key)) return cur'), 'audioXml：同名具体标签终态规则')
})

test('T142-R20-F1-CHIEFMONG：真实 chiefmong.mob damageSound=DREAMMAN_DMG_01 → 解析出 01/02 两种 wav（固定 rng 两边界），不再 99.7% 偏 02', { skip: !hasRealAudio || !hasChiefmongMob }, () => {
  const p = parseAudioXml(fs.readFileSync(realAudioPath, 'utf8'))
  const mp = parseMobScript(chiefmongMob, 'monster/act8/chiefmong/chiefmong.mob')
  assert.equal(mp.damageSound, 'DREAMMAN_DMG_01', '真实 chiefmong [damage sound] = DREAMMAN_DMG_01')
  assert.equal(mp.dieSound, undefined, 'chiefmong [die sound] 为注释行（不解析）')
  assert.equal(mp.ambientSound, undefined, 'chiefmong [ambient sound] 为注释行（不解析）')
  // 固定 rng：0 → 01 → dreamman_dmg_01.wav；0.9 → 02 → dreamman_dmg_02.wav
  const v0 = resolveAudioTagVariant(p, mp.damageSound!, () => 0.0)
  const v9 = resolveAudioTagVariant(p, mp.damageSound!, () => 0.9)
  assert.equal(v0, 'DREAMMAN_DMG_01')
  assert.equal(v9, 'DREAMMAN_DMG_02')
  assert.equal(p.effects[v0], 'sounds/mon/actx_1/dreamman_dmg_01.wav', '播放路径 01 → 具体 wav')
  assert.equal(p.effects[v9], 'sounds/mon/actx_1/dreamman_dmg_02.wav', '播放路径 02 → 具体 wav')
  // 多次：两者都出现（旧实现只 02 主导）
  const seen = new Set<string>()
  for (let i = 0; i < 400; i++) seen.add(resolveAudioTagVariant(p, mp.damageSound!))
  assert.deepEqual([...seen].sort(), ['DREAMMAN_DMG_01', 'DREAMMAN_DMG_02'], 'chiefmong 受击音两变体均可播')
})

test('T142-R20-F2-TAGS：job6 TF_JUMP 真实存在（thief 目录 EFFECT）→ 加回 jump；全表标签逐项在真实 audio.xml 存在（missing=[] 真实文件核对）；攻击候选仅记录未接', { skip: !hasRealAudio }, () => {
  const p = parseAudioXml(fs.readFileSync(realAudioPath, 'utf8'))
  // TF_JUMP 真实存在且属 thief（job 6）
  assert.equal(p.effects['TF_JUMP'], 'sounds/char/thief/tf_jump.wav', 'TF_JUMP 真实存在（R20-F2：旧称缺失为误判）')
  assert.equal(pickPlayerAudioTag(6, 'jump'), 'TF_JUMP')
  // 全表逐项核对：每个标签在真实 audio.xml 中存在（EFFECT / MUSIC / RANDOM 组 / GROUP 之一），不能只对表自测
  const lookup = (t: string): boolean => !!(p.effects[t] || p.music[t] || p.randomItems[t] || p.groups[t])
  const missing: string[] = []
  let checked = 0
  for (const [job, ev] of Object.entries(PLAYER_AUDIO_TAGS)) {
    for (const [k, v] of Object.entries(ev as Record<string, string | string[]>)) {
      for (const t of Array.isArray(v) ? v : [v]) {
        checked++
        if (!lookup(t)) missing.push(`${job}:${k}:${t}`)
      }
    }
  }
  assert.ok(checked >= 30, `全表检查项数（实际 ${checked}）`)
  assert.deepEqual(missing, [], 'PLAYER_AUDIO_TAGS 全部标签在真实 audio.xml 中存在')
  // 表内所有 event 标签都必须是「具体 EFFECT 或 RANDOM 组」（不能是 GROUP/AMBIENT/未知）
  for (const [job, ev] of Object.entries(PLAYER_AUDIO_TAGS)) {
    for (const [k, v] of Object.entries(ev as Record<string, string | string[]>)) {
      for (const t of Array.isArray(v) ? v : [v]) {
        assert.ok(p.effects[t] || p.randomItems[t], `${job}:${k}:${t} 应为 EFFECT 或 RANDOM 组`)
      }
    }
  }
  // 攻击候选（真实存在、语义未确认 → 表内仍未接 → 返回 ''；不猜）
  assert.ok(p.randomItems['R_TF_ATK12'], 'job6 攻击候选 R_TF_ATK12 真实存在（RANDOM）')
  assert.deepEqual(p.randomItems['R_TF_ATK12'].map((i) => i.tag), ['TF_ATK12_01', 'TF_ATK12_02'], 'R_TF_ATK12 = TF_ATK12_01/02')
  assert.ok(p.effects['TF_ATK12_01'] && p.effects['TF_ATK12_02'], 'TF_ATK12_01/02 真实存在')
  assert.ok(p.effects['TF_ATK3'] && p.effects['TF_ATK4'], 'TF_ATK3/4 真实存在（thief 目录）')
  assert.equal(pickPlayerAudioTag(6, 'attack'), '', '攻击候选语义未确认 → 仍未接（不猜）')
  // 全表复核 job 2/5/7：确实无误判缺失（它们没有 R_XX_ATK 类挥砍组；FG 仅 R_FG_HIT，语义为 HIT 非挥砍）
  assert.equal(p.randomItems['R_GN_ATK'], undefined)
  assert.equal(p.randomItems['R_FG_ATK'], undefined)
  assert.equal(p.randomItems['R_MF_ATK'], undefined)
  assert.ok(p.randomItems['R_FG_HIT'], 'FG 仅有 R_FG_HIT（HIT 命名，非挥砍组；未接）')
  assert.equal(pickPlayerAudioTag(2, 'attack'), '')
  assert.equal(pickPlayerAudioTag(5, 'attack'), '')
  assert.equal(pickPlayerAudioTag(7, 'attack'), '')
  // 源码锚点：表已加 TF_JUMP
  const src = readText('../../src/data-pvf/playerAudioTags.ts')
  assert.ok(src.includes("6: { damage: 'R_TF_DMG', die: 'TF_DIE', jump: 'TF_JUMP' }"), 'job6 jump=TF_JUMP')
  assert.ok(src.includes('R_TF_ATK12'), '攻击候选 R_TF_ATK12 在注释/报告记录')
})
