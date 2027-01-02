# t122 更正落地：怪物渲染朝向翻转修正（captain 直接修改）

- 时间：2027-01-02 09:26（Asia/Shanghai）
- 起因：用户 2027-01-02 03:43 实机反馈「①怪物朝向不对」；t122（reverse-ai，`docs/reverse/monster-facing-material-table.md`）用真实 PVF `.ani`→NPK IMG 原图 + 红像素左右度量 + 3× 放大判读，**推翻 t88/t94 的「素材默认朝左」**：15 个代表怪种中 14 个素材**默认朝右**（goblin/foreman_gonlinitem/botticelli(stay, move)/blackscalemoussambani/babydragon/beastmasterlooger/kinol/seagab 高置信；bantu 系 6 个中置信；无任何默认朝左；chiefmong 正面长袍左右对称未能判定）。captain 复核：`analysis/facing/frames/goblin__stay__f0.png` 与头部特写红眼/尖耳/獠牙/木棒均在画面右侧，确认素材默认朝右。
- 根因：`renderMonster` 用 `flipX = !m.facingLeft`，与素材相反 → 玩家在左（facingLeft=true）时 flipX=false（不翻，素材朝右=背对）；玩家在右（facingLeft=false）时 flipX=true（翻成朝左=背对）——两侧都背对玩家。t88/t94 当时把 t82 抓帧看反了；t88 03:07 的 `m.facingLeft` 方向本来正确，回退是误回退。

## 改动
1) `web-client/src/dungeonEngine.ts` `renderMonster`（约 L6222-6227）：
   - `drawAniAt(r, aniPath, sx, drawY, animClock, m.facingLeft, 0, 0, alpha)`（原 `!m.facingLeft`）；
   - 注释改为 t122 像素级依据（素材默认朝右；facingLeft=true→flipX=true 翻转朝左面向玩家；false→不翻转朝右）；仅视觉，逻辑朝向/单侧攻击盒/命中判定（`m.facingLeft`）不变。
2) `web-client/tests/battle/t88-monster-facing.test.ts`：顶部注释与 T88-FACING/T88-RENDER/T88-AI 断言反转为新行为（`m.facingLeft`；facingLeft=false→flipX=0、true→flipX=1；hit/dead/attack 同步；旧 `!m.facingLeft` 代码锚点必须 0 命中；`monsterFlipX` 不引入）。
3) `web-client/tests/battle/t101ActMonsterAnis.test.ts` L115：源码锚点 `!m.facingLeft` → `m.facingLeft`。

## 测试（修改后立即快照）
- `npx tsc --noEmit` → exit 0。
- `tests/battle/t88-monster-facing.test.ts` + `t101ActMonsterAnis.test.ts` → 12/12 pass（t88 6 项：FACING/RENDER/AI/CLOCK×2/ANIM；t101 6 项）。
- 搜索 `web-client/src`、`web-client/tests`：`!m.facingLeft` 仅剩注释/断言字符串（代码 0 命中）。

## 并行与后续
- 当时 web-engineer-2 的 t121（提示第四批）与 web-engineer-1 的 t124（`.ai` 门控）正并行改 `dungeonEngine.ts`；已通知两者保留该行 `m.facingLeft`、不要整文件回写旧字节，并在合并后重跑 t88/t101。captain 复查 t121 的并行改动后 L6226 仍为 `m.facingLeft`。
- **tracked dist 尚未重建（仍 08:38:39 的 index-CxSgU7TF.js，不含本修复）**；待 t121/t124 完成后由 captain 统一重建 dist、跑全量验收，再请 browser-qa 复测：goblin 两侧（玩家左→怪朝左面向玩家、玩家右→怪朝右面向玩家；含 t82/t113 旧证据方向将反转）与 foreman/botticelli 各一帧（可达时），并安排 reviewer 复审（round-18）。
- 遗留：chiefmong 素材左右对称未能判定；botticelli 的 24 attack action 与 blackscalemoussambani damage/down 部分 IMG 解码失败未判定（t122 报告如实记录）；素材默认朝向数据驱动字段（profile/每动画 `materialBaseFlip`）未加，当前按 14/15 代表怪种全朝右统一改为 `m.facingLeft`。
