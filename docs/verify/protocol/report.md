# 协议补齐独立验证报告（t26 · protocol-verifier）

> 验证对象：t21 协议客户端层（`web-client/src/protocol/**`、`a12Client.ts` 扩展）+ t22 协议交互模块（`web-client/src/protocol-ui/**`）。
> 验证依据：`docs/reverse/protocol-boundary.md`（t8 最终版）、`docs/impl/protocol-layer.md`、`docs/impl/protocol-ui.md`、服务端脚本 `src/main/resources/scripts-ch12/**`。
> 本任务只写 `docs/verify/protocol/**` 与 `web-client/scripts/protocol/**`；未修改任何产品源码。

---

## 1. 结论摘要

| 项 | 结果 | 证据 |
|---|---|---|
| `npx tsc --noEmit` | **PASS** exit 0 | §2.1 |
| `npm run build` | **PASS** exit 0（30 modules，1.16s） | §2.2；build 改写的 tracked `dist` 已精确还原，见 §2.3 |
| `npm run test:wasm` | **PASS** exit 0；4 文件 / 900 帧 / 0 diff / 100% bit-exact | §2.4 |
| 协议层 node:test（t21 自测） | **PASS** 52/52（t26 首轮）；t35 修复后 **61/61**，exit 0 | §2.5、§13 |
| UI 模块 node:test（t22 自测） | **PASS** 19/19，exit 0 | §2.6 |
| 独立核对脚本（t26） | **PASS** exit 0；157 脚本 = 45 既有 + 112 缺口；112 项均有发送方法/编码器/回包登记；66 项下行全部解帧不抛异常；P0 UI 44/46（与 t22 自述一致） | §2.7、§3、§4 |
| 对照 t8 补齐清单 | **112/112 命令有编码器 + 发送门面 + 回包登记**；66/66 下行通知有解码与回调；0:225、塔 157/158、0:209 的 4 项为 t8 表命名差异（非缺口） | `coverage-matrix.md` §3/§4 |
| 已覆盖 45 项字段漂移 | t8 §5 的 3 必修（1:30 / 0:53 / 1:49）+ 5 交互缺口（1:15 / 1:21 / 1:46 / 1:48 / 1:19 空间 4 入口）在代码与单测层均有对应修复 | §5 |
| 缺陷 | t26 首轮发现 **4 项 medium**（F-01…F-04）；**t35 已全部修复，t26 独立脚本复验 findings=0（§13）** | §7、§13 |
| 未完成项 | UI 未接入 `main.ts`（t20 待办，K 项 `mainTsProtocolUiRefs=false`）；P0 的 1:3 / 1:18 无 UI 按钮（t22 自述边界）；P1/P2 大部分未界面化（t21 已有编码器/回调）；真实联机 / 浏览器 E2E 未做 | §8 |
| 产品源码越界 | 未发现 t22 改动范围外产品文件的证据；但工作区存在并行任务改动、且 t21/t22 未提交，属间接核对 | §9 |

一句话结论：**t21 的 112 + 66 覆盖在命令号、门面、编码器、回包/下行分发和大部分回调上都成立，t22 的 UI 覆盖与自述一致。t26 首轮发现的 4 项 medium 缺陷（F-01 0:7 交易 type 丢弃、F-02 0:8 交易接受误解码、F-03 1:234 售货机回包逐项错位、F-04 死回调）已由 t35（RV-01～RV-04）修复，t26 独立复验 findings=0 并关闭；剩余为未接线（main.ts 尚无 protocol-ui）、P0 的 3/18 无按钮、P1/P2 未界面化与真实 E2E 未做。**

---

## 2. 环境、被测快照与命令执行记录

### 2.1 被测快照（并行任务进行中）

- 仓库 HEAD：`c25029db41a1289398e826f2bc0520da66a00f74`（未提交；t21/t22 成果均为工作区新增/修改）。
- 工具链：Node v24.14.0、npm 11.9.0、vite 6.4.6（build 输出）、TypeScript ^5.9.0。
- 采样时间：2027-01-01 03:28–03:54 +08:00（协议/UI 测试时 `git rev-parse HEAD` 于 03:29:48 记录为上述 HEAD）。
- 工作区并行变化（**非本任务改动**）：`git status --short` 在开工（03:28）与 03:31:52 快照显示 `web-client/core/{cmd/golden/main.go,cmd/wasm/main.go,diff_runner.exe,golden.exe,sim/sim.go}`、`web-client/public/wasm/core.wasm`、`web-client/src/{a12Client.ts,dungeonEngine.ts,input.ts,main.ts,pvfCatalog.ts,pvfFormat.ts,pvfWorker.ts,types.ts}`、`web-client/tests/golden/04_hit_hitstop_juggle.jsonl`、`web-client/tsconfig.json`、`client-patch-ch12/manifest.json` 为 M；`docs/audit|compare|design|impl|reverse|test|verify`、`analysis/`、`web-client/src/{protocol,protocol-ui,data,data-pvf}`、`web-client/tests-protocol*`、`web-client/scripts/` 为未跟踪。t21 自述 `a12Client.ts` 改动 239 行、当前 `git diff --numstat` 为 `+69 / −170`（合计 239 行），一致；`main.ts` 的 49 行改动来自其他任务。**03:52:28 快照**另新增 `web-client/core/sim/{physics_probe.go,profile.go,profiles/}`（未跟踪）与 `web-client/tests/{data-pvf,golden/legacy,physics}/`（未跟踪），为并行线（物理/数据类）产物，不属 t21/t22/t26。
- 本任务在验证期间**没有**修改 `web-client/src/**`、`web-client/core/**`、`src/main/java/**`；对 `dist` 的唯一操作是 §2.3 的「还原自己 build 造成的改写」。

### 2.2 命令与退出码（实测）

| # | 命令（工作目录/说明） | 退出码 | 关键输出摘要 |
|---|---|---|---|
| 1 | `cd web-client; npx tsc --noEmit` | **0** | 无类型错误；仅 `npm warn Unknown user config "electron_mirror"`（npm 配置警告，非 TS 输出） |
| 2 | `cd web-client; npm run build` | **0** | `vite v6.4.6 building for production... ✓ 30 modules transformed. ✓ built in 1.16s`；产物 `dist/index.html 5.06 kB`、`dist/assets/pvfWorker-CEZj4cPo.js 58.08 kB`、`dist/assets/index-CoKsg9pB.css 5.04 kB`、`dist/assets/index-YfAIqm-n.js 475.54 kB` |
| 3 | `cd web-client; npm run test:wasm` | **0** | `PASS WASM 01_move_dash_turn.jsonl (240 frames, 0 diff)`、`02_jump_air.jsonl (180)`、`03_combo_buffer_cancel.jsonl (180)`、`04_hit_hitstop_juggle.jsonl (300)`；`ALL WASM GOLDEN PASSED: 4 files, 900 frames, 100% bit-exact vs native` |
| 4 | `cd web-client; node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test "tests-protocol/*.test.ts"` | **0** | `tests 52 / pass 52 / fail 0 / cancelled 0 / skipped 0`，duration 623.1ms（Node 24 `ExperimentalWarning: Transform Types` 属预期） |
| 5 | `cd web-client; node --experimental-transform-types --import ./tests-protocol-ui/ts-resolve-hook.mjs --test "tests-protocol-ui/*.test.ts"` | **0** | `tests 19 / pass 19 / fail 0 / cancelled 0 / skipped 0`，duration 504.4ms |
| 6 | `cd web-client; node --experimental-transform-types --import ./scripts/protocol/ts-resolve-hook.mjs scripts/protocol/verify-protocol.mjs --out ../docs/verify/protocol/evidence/protocol-independent.json` | **0** | `SUMMARY ids=157/112 notSent=0 replyNotTrue=0 notifyNotTrue=0 declaredNotTriggered=7 uiP0=44/46 highFindings=0` |
| 7 | `node web-client/scripts/protocol/gen-matrix.mjs`（仓库根） | **0** | `written: ...\docs\verify\protocol\coverage-matrix.md (328 lines)`，32,126 字节 |

> 协议层/UI 测试命令来自 `docs/impl/protocol-layer.md` §1、`docs/impl/protocol-ui.md` §7 的口径，本次独立重跑，不依赖其结果。
> 独立脚本 #6 在调试过程中曾出现自身缺陷（t8 P2 列表行解析、变量名、遥测动态 id 口径、G 静态正则、H 漏 state.ts、J2 调错 `dispatchProtocolNotify`、L 默认参数括号），均已在本脚本内修正；**脚本自身的修正不属于产品失败**。产品侧发现的失败（§7）是另一回事。

**最终复核（2027-01-01 03:53:57 +08:00，HEAD `c25029db41a1289398e826f2bc0520da66a00f74`）**：在并行任务持续改动工作区的情况下再次运行只读命令，结果全部通过 —— `npx tsc --noEmit` exit 0；`npm run test:wasm` exit 0（4 files / 900 frames / 100% bit-exact）；`tests-protocol` 52/52 pass exit 0；`tests-protocol-ui` 19/19 pass exit 0；独立核对脚本 exit 0（`SUMMARY ids=157/112 notSent=0 replyNotTrue=0 notifyNotTrue=0 declaredNotTriggered=7 uiP0=44/46 highFindings=0`）；`gen-matrix.mjs` exit 0（328 行）。此轮**未重跑 `npm run build`**：build 已于 03:30 执行并 exit 0（§2.2 #2），且会再次改写 tracked dist（并行任务已在 03:39:48 重建 dist，见 §2.3），故避免二次污染；当前 `git status -- web-client/dist` 的 D/M/未跟踪均为并行任务产物（`index-BofeWPuO.js` 等），本任务未再触碰。本轮未新增产品源码修改。

### 2.3 build 对 tracked `dist` 的改写与还原（已知坑的实测确认）

构建前 `git status --short -- web-client/dist` 仅有 ` M web-client/dist/wasm/core.wasm`（该文件在 tasks 之前已被其他线改动，非本次）。执行 `npm run build` 后：

- 删除：`dist/assets/index-B-xcyYiT.js`（390,755 B）、`dist/assets/pvfWorker-C3QyqKSe.js`（21,749 B）
- 新增（未跟踪）：`dist/assets/index-YfAIqm-n.js`（475,544 B）、`dist/assets/pvfWorker-CEZj4cPo.js`（58,080 B）
- 修改：`dist/index.html`（5,058 → 5,057 B）、`dist/assets/index-CoKsg9pB.css`（5,041 → 5,040 B）

还原动作（验证专属副作用清理，不触及源码）：删除 2 个新增未跟踪产物，执行 `git restore --source=HEAD -- dist/index.html dist/assets/index-CoKsg9pB.css dist/assets/index-B-xcyYiT.js dist/assets/pvfWorker-C3QyqKSe.js`。还原后 `git status --short -- web-client/dist` 仅剩原有的 ` M dist/wasm/core.wasm`；4 个文件 SHA256/大小恢复为构建前值（`index.html 848755FE…5058`、`index-B-xcyYiT.js 95BFE3A0…390755`、`index-CoKsg9pB.css D8A0D629…5041`、`pvfWorker-C3QyqKSe.js A6A8078D…21749`）。

> **归属说明（避免误记）**：03:39:48 出现 `dist/assets/{index-BofeWPuO.js,pvfWorker-CEZj4cPo.js}` 与 `dist/index.html 5057 B`、`dist/assets/index-CoKsg9pB.css 5040 B` 的新产物，且 `index-B-xcyYiT.js`/`pvfWorker-C3QyqKSe.js` 消失——**这不是本任务的 build**（本任务的 build 产物是 `index-YfAIqm-n.js 475,544 B`，已在 03:31 还原）。该时间戳说明并行任务（t20/线 A 等）在我还原之后又构建并改写了 `dist`；本任务不与其竞争，**当前 `git status -- web-client/dist` 的 M/D/未跟踪归并行任务，t20 应以最终工作区状态重建并处理行尾**。本节仅记录本任务 build 的副作用与还原。

### 2.4 独立核对脚本的覆盖口径（`web-client/scripts/protocol/verify-protocol.mjs`）

只读产品源码与服务端脚本；脚本输出的证据 JSON 在 `docs/verify/protocol/evidence/protocol-independent.json`（61.7 KB）。检查项：

- **A**：`scripts-ch12/channel` 157 个脚本的 `@id/@name/@category` 与 `ids.ts` 的 C2S 157 个常量（id 集合、名称）。
- **B**：从 `a12Client.ts` 正则提取的既有 `sendCmd(<id>)` 45 个 + 缺口 112 个，与 t8 文档 §3 尾部的 P0/P1/P2 数字清单逐项比对（P2 行写作 `P2（12，含边界）`，解析时取反引号内列表）；分组成员核对。
- **C**：`commands.ts` 发送门面 108 个方法 → C2S 映射；遥测 39/41/127/133/207 由 `sendTelemetry(id)` 动态发号（签名显式列 5 个 id，方法体 `this.send(id, enc.encodeTelemetry(...))`）。
- **D**：112 个缺口号逐个调用 `dispatchProtocolReply`（空体 ByteReader，越界读返回 0），要求返回 true 且不抛异常；`isProtocolReplyId` 全 true。
- **E**：66 个下行号（从 t8 文档 §4 的 59 行表格解析，合并行拆开）逐号调用 `dispatchProtocolNotify`（空体），要求返回 true 且不抛异常；集合与 `MISSING_S2C_IDS` 完全一致；表外 5 个（81/220/226/231/233）。
- **F**：`ProtocolCallbacks` 声明的 139 个回调 vs `dispatch.ts` 触发 132 个 vs `a12Client.ts` 触发的既有 4 个修复回调。
- **G**：66 个 t8 行按 id 拆分，对每个号用 **256B 全零体 + Proxy 回调** 动态捕获实际触发的 `cb.onXxx`；t8 建议回调做通配/简写展开后比对（225、209、157、158 为命名差异，见 §4.3）。
- **H**：t22 UI 覆盖：扫描 `actions.ts` 中 `p.sendXxx(`（70 方法 → 70 个 id）与 `state.ts` 中 `protocol.sendXxx(`（仅 `sendCreateGuild` → 71），以及 `state.ts` 的 79 个回调 wrap。
- **I**：0:7 组队/交易邀请体、0:8 组队/交易接受体的**动态字节对照**（服务端脚本真实布局）：验证按 `type` 分派（type=1 → `onTradeInvite`/`onTradeAccepted`），以及 `createdAt∈{0,1,65535,65536,1000}` 小值不再走启发式误判（t26 首轮曾验证旧启发式；t35 后改为按 type 分派口径）。
- **J**：12 组编码器独立手算字节对拍（见 §5.1）+ 1:61 66 字节偏移（22..53 / 58..61）检查。
- **J2**：**1:234 售货机回包**字节对拍：按服务端 `1_234_USE_VENDING_MACHINE.js` + `inv.writeRow` 构造真实字节，走 `dispatchProtocolReply` 捕获 `onVendingMachineResult`，记录 `changes` 长度与剩余字节。
- **K**：接线/范围：`main.ts` 是否引用 protocol-ui/protocol、protocol-ui 的外部 import、a12Client 是否含 protocol-ui。
- **L**：112 项逐项明细（id/名称/组/优先级/脚本/门面/编码器/回包分发/UI 入口），供 `coverage-matrix.md` 生成。
- **M**：用真实 `ProtocolUiModule` 挂载最小上下文，回放 0:7 组队/交易体、0:8 交易接受体、`createdAt=1000` 的交易邀请体，读取 t22 UI state。

---

## 3. 覆盖矩阵（摘要）

逐项 112 行 + 66 行 + P0 46 行见 **`docs/verify/protocol/coverage-matrix.md`**（328 行，32 KB）。此处只给按组/按优先级汇总。

### 3.1 命令表三方对齐

| 来源 | 数量 | 结论 |
|---|---|---|
| `scripts-ch12/channel/1_*.js` | 157（唯一 id 157） | 基准 |
| `src/protocol/ids.ts` `C2S` | 157 | id 集合完全一致；名称（`@name`）不一致 0 个 |
| `a12Client.ts` `sendCmd(<id>)` | 45（与 `EXISTING_C2S_IDS` 一致） | 既有 45 项保留 |
| 缺口（157 − 45） | 112 | 与 t8 文档 P0/P1/P2 清单完全一致：**P0 46 / P1 54 / P2 12** |
| 分组（`groupOf` vs `@category`） | 112 项 0 不一致 | 组队 11（含 79/80/81/227）、公会 16、拍卖 8、决斗 11、个人商店 6、社交 8、物品 10、时装 4、商业 4、强化 3、副职业 10、系统 6、副本 5、设置 3、邮件 2；GM/角色/账号/技能/NPC/交易 各 1 |

### 3.2 发送/编码/回包/UI 覆盖（112 项）

| 组 | 合计 | 有发送方法 | 有编码器 | 回包分发返回 true | 有 UI（actions 或 state-auto） |
|---|---|---|---|---|---|
| 组队 | 11 | 11 | 11 | 11 | 9（10/11/12/13/14/131、79/80/81；2 与 227 无 UI） |
| 公会 | 16 | 16 | 16 | 16 | 16（70/76/77/136/149/150/151/161-168 为 actions；71 为 state 自动链） |
| 拍卖 | 8 | 8 | 8 | 8 | 8（192-199） |
| 决斗 | 11 | 11 | 11 | 11 | 11（53-62、101） |
| 社交（交易 26、好友/黑名单 63/64/128/129/130、82、273） | 8 | 8 | 8 | 8 | 8 |
| 个人商店 | 6 | 6 | 6 | 6 | 6（85-90） |
| 物品 | 10 | 10 | 10 | 10 | 3（286/287/288；18/29/32/51/170/220/221 无 UI） |
| 强化 | 3 | 3 | 3 | 3 | 0（84/218/290） |
| 时装 | 4 | 4 | 4 | 4 | 0（102/214/215/219） |
| 商业 | 4 | 4 | 4 | 4 | 0（67/68/234/305） |
| 副职业 | 10 | 10 | 10 | 10 | 10（含 179 只提示边界） |
| NPC | 1 | 1 | 1 | 1 | 0（241 无 UI） |
| 副本 | 5 | 5 | 5 | 5 | 0（50/169/204/274/277 无 UI） |
| 系统 | 6 | 6 | 6 | 6 | 0（遥测） |
| 设置 | 3 | 3 | 3 | 3 | 0（210/211/235） |
| GM | 1 | 1 | 1 | 1 | 0（65） |
| 邮件 | 2 | 2 | 2 | 2 | 0（298/299） |
| 账号 | 1 | 1 | 1 | 1 | 0（3 EXIT） |
| 角色 | 1 | 1 | 1 | 1 | 0（296） |
| 技能 | 1 | 1 | 1 | 1 | 0（351） |
| **合计** | **112** | **112** | **112** | **112** | **actions 70 个 id + state-auto 71 号 1 个 = 71 个缺口 id 有 UI 入口（P0 44/46）** |

- 发送门面：`ProtocolCommands.prototype` 方法 108 个（112 个号：5 个遥测由 `sendTelemetry` 覆盖，其余 1:1）。
- 112 个缺口 `isProtocolReplyId` 全为 true；回包 `dispatchProtocolReply` 空体调用 112/112 返回 true、0 抛异常。
- 注意：**返回 true ≠ 服务端一定回包**：1:77/149/151/296 等本来不回包（见 §5.3 边界），t21 只是把帧消费掉。

### 3.3 下行通知（66 项，t8 §4）

- 集合一致：t8 解析 66 个号（59 行合并），`MISSING_S2C_IDS` 66 个，双向差集为空；实现另有 5 个表外号（0:81 / 0:220 / 0:226 / 0:231 / 0:233）。
- 动态全零体 256B：66/66 `dispatchProtocolNotify` 返回 true、0 抛异常；G 项动态捕获回调 66 个号全部命中某个 `cb.onXxx`。
- 按名称与 t8「建议回调」比对 62/66 命中；4 项为命名差异（不是缺口）：
  - **0:225**：t8 写 ROOM_CLEAR_GATE / `onRoomClearedGate`；A12 服务端实际把 225 用作祭坛 START_MAP（`lib/altar.js:19` `N_ALTAR_START_MAP = 225`、`startMapBody` 13 字节；`lib/dungeon.js:1417`、`:1541/:1593/:1669` 注释 `A12: 0:225 is Altar START_MAP, do not send ROOM_CLEAR_GATE`），实现用 `onAltarStartMap`，**符合服务端 A12 现状**。
  - **0:209**：t8 建议 `onNpcFavor`（208 用），实现为更精确的 `onNpcMood`。
  - **0:157 / 0:158**：t8 行内简写 `onTowerRanking/Reward/Eplp`，实现为 `onTowerReward` / `onTowerEplp`（0:156→`onTowerRanking`）。
- 0:4 复用既有 `onStamina`（`a12Client` 的 `A12Callbacks` 成员），t8 表格也标注 onStamina；0:16/0:4 在 G 的旧静态正则下曾误报，已改动态捕获，动态命中 `onTradeClose`、`onStamina`。

---

## 4. 字段编解码核对（逐组要点）

核对方法：读取 `web-client/src/protocol/encode.ts`（657 行）与 `notify.ts`/`dispatch.ts` 全文，逐项与服务端 `channel/1_*.js`、`lib/*.js` 的 `pkt.u8/u16/u32/lenStr/seek/peek` 读取和 `writer()` 写入顺序比对；对 12 组编码做独立手算字节对拍（§5.1）；对 0:7/0:8/1:234 做动态字节回放。下表只列**核对过的关键点与差异**，未列出的项见 `coverage-matrix.md`（每项有门面/编码器/回包登记证据）。

### 4.1 组队 / 师徒

| 协议 | 核对内容 | 结论 |
|---|---|---|
| 2 SET_IP | 编码 `u8 nat + u32 inner + u32 outer + u16 port + u32 mtu + u32 len + bytes`；服务端 `party.registerPeerAddress` 要求 `pkt.length()>=19`、`outer == TCP remoteIp`（`s.remoteIp`） | 字段一致；Web 桥下 `remoteIp=127.0.0.1` 无法登记真实外网 IP —— **边界成立**（§5.3） |
| 10 REQ_PEER | 编码 `u16 target + u8 type + u32 arg`；服务端 `1_10` 读 target/type/arg，`type=1` 委托 `trade.handlePeer`（`pkt.peek(2)===1`）| 一致；交易路径 `onTradeInvite` 不触发见 F-01 |
| 11 RES_PEER | 编码 `u16 source + u8 type + u32 arg + u8 flag`（拒绝 0x83）；服务端 `1_11` 读 source/type、`seek(7)` 判拒绝；`trade.handlePeer` 读 peek(0..1) actor、peek(3..6) arg、成功回 `{1,u16 actor,u8 1,u8 0}` | 一致；`onPartyRespondResult` 对交易成功回包正常（type=1） |
| 12 SET_PARTY_INFO | 编码 `u8 title + [title==0: u32 len + name≤31] + u8 capacity + 2 零字节`；服务端 `party.setInfo` 读 title/name/capacity（不读末尾 2 字节） | 一致（末尾 2 字节被服务端忽略，无害） |
| 13/14/131 | `13` 空体；`14` u8 seat；`131` u8 seat | 一致 |
| 79/80/81/82 | 79 lenStr 名字；80 u8 decision；81 lenStr；82 空体 | 一致 |
| 227 | `u16 + u16 + u16` | 一致 |
| **0:7 / 0:8** | 服务端 `party.js:278` 组队邀请 `u16 actor + u8 0 + u32 arg + u16 fatigueUsed + u16 stamina`；`trade.js:60` 交易邀请 `u16 actor + u8 1 + u32 arg + u32 createdAt`；`trade.js:96` 交易接受 `u16 actor + u8 1 + u32 arg + u8 0 + u32 createdAt`（12 字节）；`party.js:327` 组队接受 `u16 actor + u8 0 + u32 inviterActor`（7 字节）。实现：`decodePartyInvite` 读 `r.u8()` **丢弃**、`decodePartyAccepted` 无 type 分支 | **F-01 / F-02 缺陷**（§7） |

### 4.2 交易 / 社交 / 公会 / 拍卖 / 决斗 / 个人商店

| 协议 | 核对内容 | 结论 |
|---|---|---|
| 26 SET_TRADE_STATE | `u8 state`；服务端 `trade.setState` 不读多余字节 | 一致；回包/通知（0:15/16/17/18）已解码（0:15/16/17/18 动态命中 onTradeOffer/onTradeClose/onTradeState/onTradeDone） |
| 63/64/128/129/130/273 | 名字类 lenStr；130 空；273 u16 表情 | 一致；1:63 回包 `{1,名字,等级,职业,转职,u32 角色id,频道,频道}` 解码多读 1 字节（服务端写 2 个 u8 频道）——已处理 |
| 70/71/76/77/136/149/150/151/161/162/163/164/165/166/167/168 | 空体或 lenStr/u8；`1:136` 成功 `{1,u8 0,名字,u8 职位}` 有解码；`1:163` 成功 `{1,u8 1/2,公会名,名字}`；`1:70/150` 成员首页带 `guildId/name/points/total`，续页 149/151 仅 `u8 1 + u32 guildId + u8 count + 成员行`，`decodeGuildMembers` 的 `append` 分支（cmd 149/151 跳过头部）**与服务端 `sendMembers` 的 `if (!offset)` 逻辑一致** | 一致 |
| 192 | 编码 `u32 物品 + u8 强化`；服务端 `askAverage` 成功回 `{1,u32 均价}`（无失败分支）；t21 的失败分支（error 151 硬编码）为死代码 | 一致（死分支无害） |
| 193/194/195 | 193 = `u8 space,u8 slot,u32 item,u32 count,u32 bid,u32 buyout`（18 字节）✓；194 = `u32 id + u32 0`（脚本读 `id=pkt.u32(); high=pkt.u32()`，high 非 0 回 151）✓；195 = `u32 amount + u32 id + u32 0`（12 字节，`seek/peek` 顺序同脚本）✓ | 一致 |
| 196/197 | 196 `u32 offset,u8 min,u8 max,u8 n,u16 category,N×u32`；197 `u32 offset,u16 category,u8 rarity,u8 min,u8 max,u8 minLv,u8 maxLv`（11 字节）；197 回包号是 1:196，t21 对 196/197 都登记且 `decodeAuctionList` 的 search/mine/bids 分支与服务端 `rowsBody`：search=`u32 total+u16 count`、mine=`u8 count`、bids=`u16 count` + 行内容（u64→lo/hi、search 额外 `u32 0xFFFFFFFF` 与尾 `u32 0`、fixed 21/13 字节卖家名、bids 额外 `u32 highest+u32 0`、`writeItem` 35 字节）——逐项比对一致 | 一致 |
| 53/54/55/56/57/58/59/60/61/62/101 | 53 标题 0 才带名+u16 map+u8 有密码+[u32 len+密码]+u8 练习；54 u16 room+u8 有密码+[密码]；61 66 字节（[22..53] 8×u32 得分，[58..61] u32 毫秒），服务端 `pkt.seek(22)`、`pkt.seek(58)` 读取；59/60/62 空/单字节等 | 一致（1:54 成功回 `{1,8×u8 ready}` 的读取与服务端脚本描述一致；J 中 encodePvpReport 偏移检查 pass） |
| 85/86/87/88/89/90 | 86 浏览每条 = u16 slot+u32 price+u32 itemId+u32 count+u8 upgrade+u16 durability+u32 enchant+u8 ampType+u16 ampVal = 24 字节，`decodePrivateStoreBrowse` 按 24 读 ✓；85 成功回 `{1,u32 gold,u32 winPoint,u32 cera,u16 slot,u32 itemId,u32 wireCount,u8 upgrade,u16 durability,u32 enchant,u8 ampType,u16 ampVal}` 与 `deliver()` 逐字节一致 ✓；87-90 回 `{1}/{0,err}` readSimple ✓ | 一致 |
| 0:81/82/83 | 服务端 `sendToArea(0,81, u16 actor + u32 0)`（空标题）、82 `u8 1+u32 gold+u32 item+u16 slot+u32 count+lenStr buyer+u32 amount+u32 0`、83 `u16 slot+u32 left`；t21 decodeStoreTitle/Sold/Stock 一致 | 一致 |

### 4.3 物品 / 强化 / 时装 / 商业 / 副职业 / NPC / 副本 / 系统

| 协议 | 核对内容 | 结论 |
|---|---|---|
| 18 | `u8 space + u8 n + N×(u16 reason,u16 slot,u32 item,u32 count)`；成功回 `{1,u8 space,u8 n,N×(u16 slot,u32 count)}`，失败 `{0,u8 err,u8 space}` 解码一致 | 一致 |
| 29/32/51/170/220/221 | 29 礼盒成功 `{1,u16 槽,u16 结果槽,u32 物品,u32 数量,u16 耐久,u8 强化,u8 增幅类型,u16 增幅数值}`（19 字节）`decodeLottery` 按剩余 ≤2/≥15 区分 C# 删除分支，与服务端实现相容；32 成功 `{1,u16 槽,u8 效果,u32 值,u16 SP,u16 TP}` ✓；170 `{1,u16 槽,u32 剩余,u16 数,N×(u32,u32)}` ✓；221 `{1,u8 kind,u16 box,u16 key,u16 n,N×(u16 slot,u32 item,u32 count,u16 durability,u8 notice==2)}` 与服务端 1_221 13 字节/项一致 ✓ | 一致 |
| 286/287/288 | 均为 `u8 wire + u16 slot`（3 字节）；287 成功回 `{1,u8 wire,u16 slot,u32 unlockSeconds}`，286/288 无该 u32；解码按 `id===287 && remaining>=4` 读取 ✓ | 一致 |
| 84/218/290 | 84 `u16 slot+u32 item+u16 wax`；218 `u8 mode+u16 slot+u32 item+u16 matSlot+u32 matItem`；290 `u8 0+u16 bead+u8 0+u16 equip` | 一致 |
| 102 | 请求 22 字节顺序与 `1_102` channel 读取顺序一致（见上条 `encodeCompoundAvatar`）；成功回 `{1,u8 consumed,u8 n,N×(u8 wire,u16 slot,u32 count max1),u16 res.slot,u32 itemId,u32 remainingSeconds,u16 durability,u32 30,30 字节 sockets}`，`case 102` 逐项读取一致；t8 表写的「u16 属性选项」实为服务端 `u16(res.durability)`，t21 取名 durability（未暴露 t8 的属性选项值，服务端也不发） | 一致（t8 表字段名过时，以服务端为准） |
| 67 | 请求 `u8 0 + u8 件数 + N×(u8 payment,u8 option,u8 period,u32 goods,u8 opts,u32×+u8, u8 choices,u32+u16+u16)` 与 `cashshop.purchase` 的 A12 读取顺序一致（核对服务端 `cashshop.js` 读包段）；回包每件 `{u8 ok,[u8 err],u8 0,u32 category,u32 goods,u32 ordinal,u32 total,u32 0xFFFFFFFF,[u16 n,N×(u32,u32)]}`，`case 67` 的 while 解析与服务端 `buyReply` 一致；多帧（每件单独 reply）逐帧回调 | 一致 |
| 234 | 请求 `u32 machine,u32 group,u16 slot` ✓；**回包每条变化项：服务端 `1_234` 写 `u8 0 + inv.writeRow(row)` = 1+25=26 字节**。t26 首轮发现 t21 的 `case 234` 用 `r.u8(); r.bytes(24)` = 25 字节/项（F-03）；**t35 RV-03 已修为 `remaining()>=26` + `r.u8(); r.bytes(25)`**，修正后的独立 J2 以 N=2 条服务端真实字节回放产品 dispatch 验证 `changesLens=[25,25]`、内容一致、reader 剩余 0（`pass=true`，见 §13） | **已修复（t35）**；服务端 `writeRow` 25 字节：2+4+4+1+2+1+4+1+2+4；t8 表写的「21 字节记录」同样过时（t35 RV-08 已同步） |
| 305/68/179/241/253/254/255/257/258/259/260/261/270 | `encodeSecretShopBuy` u32+u32；68 空；179 `u8 mode+[0/1: u32 recipe,u8 n,N×(u8,u16)]` 与服务端 1_179 读取段一致；241 13 字节 ✓；253 `u32 len+标题+u32 fee+u16 x+u16 y` ✓；254 `u16 owner+u16 slot+u8 wire` ✓；`1:254` 成功 `{1,u16 槽,u8 空间,u8 产物数,N×(u16,u32,u32),u32 金币,u32 耐久}` ✓；255/258/259 `{1,u32 gold,u32/u8 value}`（258 的 value 是 u8，`case 255/258/259` 已按 id 区分）✓；257 `{1,u8 产物数,N×(u32,u32),u32 成功,u32 失败,u8 消耗数,N×(u8,u16,u32),u8 0}` ✓；260 `{1,u8 level,u32 fee,u32 endurance}` ✓；261/253 readSimple ✓；270 `{1,u16 槽}` ✓ | 一致（179 服务端恒回 {0,17}，边界） |
| 50/169/204/274/277 | 50 `i16 x+i16 y+u8 tab+u16 slot+u32 count+u8 flag`，成功 `{1,u8 tab,u16 slot,u32 count}` ✓；169 u8 stage；204 `u8 pause+u8 phase`；274 `u8 n+N×u16`；277 空 | 一致 |
| 3/296/351/297/210/235/65/298/299 | 3 发 `u8 0`（服务端不读、回 `{1}`）✓；296 `u32 from+u32 to`（不回包）✓；351 空；297 空；210 `u32 48+48 字节`（`settings.saveOptions` 读 u32 len 后 48 字节）✓；235 `u32 len+键位` ✓；65 子命令（parse 顺序：LEVEL u8、JOB u8+u8、SKILL u8+u8、ITEM u32+u32、EXP u32、MOVE u8+u8+u16+u16、KICK/QUERY lenStr）与 `encodeGmCommand` 一致 ✓；298 `lenStr recipient+u32 gold+u8 n(2..10)+N×(u8 space,u16 slot,u32 item,u32 count)+lenStr body+u32 0` 与 `mail.readSend` 一致（服务端不读尾 0，无害）✓；299 lenStr 名字 ✓ | 一致 |
| 39/41/127/133/207/211 | `sendTelemetry(id, payload)` 动态 id；`sendTelemetry211` 发 C2S.SAVE_GAME_OPTION_2 (211) | 一致（P2 静默边界） |

### 4.4 已覆盖 45 项的字段漂移修复（t8 §5）

| 项 | t21 实现（已读源码） | 独立证据 | 结论 |
|---|---|---|---|
| 1:30 CHANGE_SKILLSLOT | `a12Client.ts:579 sendChangeSkillSlot` 发 `encodeChangeSkillSlot(0, slotA, slotB)`（3 字节）；回包分支 `id===30` 读 `ok, tree, slotA, slotB` | 服务端 `1_30` 读 `pkt.u8×3`、回 `{1,tree,a,b}`（`pkt.remaining()<3` 直接 return）；J 项独立对拍 `[00,01,02]` pass；`tests-protocol/client-transport.test.ts` 用例 pass | **已修复** |
| 0:53 CERA | `a12Client.ts:1502 case 53`：`remaining>=5` 时读 `flag=u8`、`flag===1` 才读 `u32`；`remaining==4` 保留旧回退 | 服务端 `cashshop.sendCera` 写 `u8 1 + u32 余额`（5 字节）；t21 单测 pass | **已修复** |
| 1:49 SET_PLAY_RESULT | `sendPlayResult` 用 `encodePlayResult(score, rankCode)`；service 只读 `raw[0]`；0..100 直接发送，>100 按 rankCode 映射（99/97/95/81/76/71/66/61/30） | J 项：55→0x37 pass；8000+rankCode85→0x5F(95) pass；服务端 `1_49` 与 `settlement.playResult` 仅采信首字节；t21 单测 pass | **已修复**；见 §10 的 t27 注意点（映射策略与 t8 建议不同） |
| 1:15 START_GAME | `id===15` 新分支：`ok=u8`、`code=ok?0:r.u8()`，回调 `onStartGameResult(ok,code)`，`code===0x16` 仍触 `onDungeonEntered(false,0x16)` | 服务端 `1_15` 回 `{0,0x15}`/`{0,0x16,…}`；t21 单测「交互缺口修复」pass | **已修复** |
| 1:21 BUY_ITEM | 逐帧回调；`r.remaining()>=28` 才读 `gold,winPoint,0,cera,slot,itemId,count`（旧 `remaining()===4` Cera 分支删除） | 服务端 `shop.buyReply` 成功 34 字节（前缀 1+4+4+4+4+2+4+4）；J 未覆盖该回包；t21 单测 pass | **已修复**（未做独立字节回放，代码审阅） |
| 1:46 GET_ITEM | 新增 `id===46`：`ok=u8`，失败读 err，回调 `onGetItemResult` | 服务端 `drops.js` 成功 `{1}`、失败 `{0,3}`；t21 单测 pass | **已修复** |
| 1:48 MOVE_MAP | 新增 `id===48`：`ok=u8`，失败读 err，回调 `onMoveMapResult` | 服务端 `1_48` 成功 `{1}`、失败 `{0,19/22}`；t21 单测 pass | **已修复** |
| 1:19 空间 4 入口 | `a12Client.sendMoveItem` 不限制 wire；t22 `actions.ts` 的 `trade:put/gold/take` 调 `env.sendMoveItem(…,4,…)`（`tradeOpen` 场景） | `a12Client.ts:552` 直接发 `u8 srcWire … u8 dstWire`，无校验；t22 `ui-actions.test.ts` 的「交易面板」用例验证 space 4 放/取 | **入口已提供**；真实点击依赖 t20 在 `main.ts` 注入 `sendMoveItem` |
| 1:49 回包 / 0:34 / 0:35 / 1:74 / 1:4 / 1:1 / 1:25 等 | 已逐字节核对 | — | 一致（t8 §5 标注无需改） |

---

## 5. 独立行为验证证据

### 5.1 编码器手算字节对拍（J 项，12 组全 pass）

期望值按服务端脚本独立手算（不取自 t21 测试）：1:10（`34 12 01 04 03 02 01`）、1:11 接受（8 字节，末字节 00）、1:11 拒绝（末字节 83）、1:12（`01 04 00 00`）、1:30（`00 01 02`）、1:49（0x37 / 0x5F）、1:194（`04 03 02 01 00 00 00 00`）、1:195（amount 500 + id 0x01020304 → 12 字节）、1:221（`00 03 00 04 00`）、1:65 LEVEL 7（`07 07`）、1:286（`00 02 01`）、1:61（66 字节，offset 22 写 5、offset 58 写 1000）——全部 pass。

### 5.2 0:7 / 0:8 动态字节对照（I 项 + M 项，t22 挂载真实模块）

服务端真实布局构造的两组字节（hex）：

- 交易邀请（0:7 type=1，arg 42，createdAt 1790000000）：`d2 04 01 2a 00 00 00 80 3b b1 6a`
- 交易接受（0:8 type=1，arg 42，0，createdAt 1790000000）：`d2 04 01 2a 00 00 00 00 80 3b b1 6a`

**t26 首轮（t35 前）结果（历史，已修复）**：0:7 交易体被 `onPartyInvite` 接收、`onTradeInvite` 不触发；0:8 交易体被 `onPartyAccepted` 按 7 字节组队体解码（`inviterActor=42`），t22 显示「队员 1234 已接受邀请」、`tradeAccepted=null`、`tradeOpen=false`；0:7 交易 `createdAt=0/1/65536` 时启发式误判为组队。**该轮发现的 F-01/F-02 已由 t35 RV-01/RV-02 修复，见 §13。** 当前（t35 后）独立脚本动态结果：

| 输入 | `dispatchProtocolNotify` 触发（t35 后） | 解码结果 | t22 UI state（M 项） |
|---|---|---|---|
| 0:7 组队（type=0，fatigue=30，stamina=77） | `onPartyInvite` | `{type:0,actor:1234,arg:42,fatigueUsed:30,stamina:77}` | `partyInvite.actor=1234` |
| 0:7 交易（type=1，arg=42，createdAt=1790000000） | **`onTradeInvite`**（`onPartyInvite` 不触发） | `{actor:1234,arg:42,createdAt:1790000000}`（`decodePartyInvite` 内部 type=1 时 fatigueUsed/stamina 置 0） | 仅交易邀请（u4）→ `partyInvite=null`、`tradeInvite={actor:1234,createdAt:1790000000}`；先组队后交易（u1）→ `partyInvite.actor=1234` 与 `tradeInvite.actor=1234` 同时保留（t22 未清前一个邀请，属 UI 状态边界，见 §10） |
| 0:8 组队（type=0，actor 1234，inviterActor 5678） | `onPartyAccepted` | `{type:0,actor:1234,inviterActor:5678}` | `partyResult="队员 1234 已接受邀请"` |
| 0:8 交易（type=1，12 字节） | **`onTradeAccepted`**（`onPartyAccepted` 不触发） | `{actor:1234,arg:42,createdAt:1790000000}` | `partyResult=""`（不再误报组队接受）、`tradeAccepted={actor:1234,arg:42,createdAt:1790000000}`、**`tradeOpen=true`**、`partyInvitePending=false` |
| 0:7 交易 `createdAt` ∈ {0,1,65535,65536,1000}（边界） | 全部 `onTradeInvite` | `createdAt` 原值还原（0/1/65535/65536/1000） | 全部 `tradeInvite.actor=9`、`partyInvite=null` —— 按 type 分派，不再依赖时间大小 |

`state.ts` 的启发式 `if (inv.stamina > 100 || inv.fatigueUsed > 156)` 已删除（t35）；`onPartyInvite` 仅保留 `if (inv.type === 1)` 的防御判定，`onTradeAccepted` 设 `tradeAccepted` + `tradeOpen=true`。

### 5.3 t21 边界复核（对照服务端脚本）

| 边界 | 服务端实证 | 判定 |
|---|---|---|
| 1:2 SET_IP / P2P | `lib/party.js registerPeerAddress`：`pkt.length()<19` 返回 false；`outer !== connected`（TCP 源 IP）返回 false；Web 经 `127.0.0.1` bridge 无法登记；无 UDP | 成立（编码器存在但 Web 不可用于真实 P2P） |
| 1:77 / 1:149 / 1:151 不回包 | `1_77` 调 `guild.sync(s)`（重发 0:139/0:70/1:70，无 reply）；`1_149`/`1_151` 调 `sendMembers(s,false/true)` 重发列表（reply 编号为 70/150 或续页），不回 `1:149/151` | 成立（实现把这些号的回包分支登记为消费帧，无实际回包） |
| 1:179 TRY_ENCHANT | `channel/1_179_TRY_ENCHANT.js` 固定 `s.reply(179, writer().u8(0).u8(17))` | 成立（服务端未实现，P2 边界） |
| 0:225 | `lib/altar.js:19` `N_ALTAR_START_MAP=225`、`startMapBody` 13 字节；`dungeon.js:1417` 祭坛进图下发；`combat.js:151`、`dungeon.js:1541/1593/1669` 均注释 A12 不再用 ROOM_CLEAR_GATE | 实现 `onAltarStartMap` 的 7 字段（x/y/seed/hellDiff/mode/mapId）**符合 A12 服务端**；t8 §4 的 onRoomClearedGate 表已过时 |
| 1:296 不回包 | `channel/1_296_CHANGE_CHARAC_SLOT.js` 无 reply（只更新 display_order） | 成立；t35 RV-04 已删除 `onReorderCharactersResult` 声明（`callbacks.ts` 现无该成员），F-04 关闭 |

### 5.4 t22 UI 动态行为（M 项 + 代码核对）

- `ProtocolUiModule.init` 可挂载、wrap 79 个回调并保留原回调（`tests-protocol-ui/ui-mount.test.ts` 7 用例 pass），destroy 可还原（t22 单测）；`main.ts` 无 protocol-ui 引用 → **UI 在运行时不生效（t20 未接线）**。
- t35 后 0:7 交易邀请走 `onTradeInvite`，0:8 交易接受走 `onTradeAccepted` 并设 `tradeAccepted`/`tradeOpen=true`（M 项 pass）；不再有启发式与误报。
- P0 UI 覆盖 44/46（actions 直接 43 + state 自动 1），缺 3、18，与 t22 自述一致（H 项独立扫描）。
- 边界：若同一会话先后收到组队邀请与交易邀请，`state.partyInvite` 不会被交易邀请清除（M 项 `afterPartyThenTradeInvite` 两邀请并存）；建议 t22 在收到交易邀请时清 `partyInvite`/`partyInvitePending`（不影响 t35 结论，属残余 UI 状态小事）。

---

## 6. 命令/退出码汇总（便于复核）

见 §2.2 表（7 条命令，全部 exit 0，除脚本迭代期间的自测失败已在本脚本内修正）。**t26 首轮**独立脚本结果：`ids=157/112 notSent=0 replyNotTrue=0 notifyNotTrue=0 declaredNotTriggered=7 uiP0=44/46 highFindings=0`。**t35 修复后（2027-01-01 04:34:50 复核）**：`ids=157/112 notSent=0 replyNotTrue=0 notifyNotTrue=0 declaredNotTriggered=4 uiP0=44/46 highFindings=0`，`findings=[]`（详见 §13）。

独立脚本相关文件（均在写范围内）：

- `web-client/scripts/protocol/verify-protocol.mjs` — 主核对脚本（A–M 项）
- `web-client/scripts/protocol/ts-resolve-hook.mjs` — Node 24 解析钩子（补 `.ts`，仅本脚本使用）
- `web-client/scripts/protocol/gen-matrix.mjs` — 由证据 JSON 生成覆盖矩阵
- `docs/verify/protocol/evidence/protocol-independent.json` — 证据（61,707 B）
- `docs/verify/protocol/coverage-matrix.md` — 逐项矩阵（328 行）

---

## 7. 缺陷与未完成项

### 7.1 缺陷（t26 首轮发现，**t35 已全部修复，t26 复验关闭**）

> **状态（2027-01-01 04:34:50 复核，§13）**：F-01/F-02/F-03 已由 t35 的 RV-01/RV-02/RV-03 修复，F-04 由 RV-04 删除声明；t26 独立脚本重跑后 `findings=[]`、`checks.I.pass=true`、`checks.J2.pass=true`（N=2 条 changes 各 25 字节、reader 剩余 0）、`checks.M.pass=true`。下表保留首轮事实与修复前后证据，供 t36/t40 复审引用。

| ID | 首轮事实（t26，t35 前） | 首轮复现证据 | t35 修复后独立复验（§13） |
|---|---|---|---|
| **F-01**（t35 RV-01） | `decodePartyInvite` 丢弃 0:7 的 `type` 字节；`PartyInvite` 无 `type`；交易邀请（type=1）与组队邀请共用解码，`onTradeInvite` 不触发；t22 用 `stamina>100 \|\| fatigueUsed>156` 启发式（`createdAt` 小值会误判组队） | 首轮 `checks.I.tradeInvite.firedCbs=["onPartyInvite"]`、`decoded={actor:1234,arg:42,fatigueUsed:15232,stamina:27313}` | `PartyInvite.type/createdAt?` 已增；`dispatch` 按 type 分派；独立动态：交易→`onTradeInvite`、`decoded={actor:1234,arg:42,createdAt:1790000000}`；`createdAt∈{0,1,65535,65536,1000}` 全部 `onTradeInvite` 且 createdAt 正确还原 |
| **F-02**（t35 RV-02） | 0:8 交易接受（12 字节 `u16+u8 1+u32 arg+u8 0+u32 createdAt`）被按 7 字节组队体解码，`inviterActor=arg`、尾部 5 字节未读；`onTradeAccepted` 不触发；t22 误报「队员 1234 已接受邀请」且 `tradeAccepted=null`、`tradeOpen=false` | 首轮 `checks.I.tradeAccepted.decodedAs={actor:1234,inviterActor:42}`、`checks.M.afterTradeAccepted_0_8={partyResult:"队员 1234 已接受邀请",tradeAccepted:null,tradeOpen:false}` | `PartyAccepted.type/arg?/createdAt?` 已增；独立动态：0:8 交易→`onTradeAccepted`、`{actor:1234,arg:42,createdAt:1790000000}`；t22 `partyResult=""`、`tradeAccepted` 已设、`tradeOpen=true`；0:8 组队仍走 `onPartyAccepted`（`partyResult="队员 1234 已接受邀请"`） |
| **F-03**（t35 RV-03） | 服务端每条变化项 `u8 0 + inv.writeRow(25)` = 26 字节；t21 `case 234` 用 `remaining()>=25` + `r.u8(); r.bytes(24)`（25 字节/项）→ `changes[0]` 仅 24 字节、多条目错位 | 首轮 `checks.J2`（脚本当时自建的旧读法静态模拟）`{serverRowBytes:26, changesFirstLen:24, clientReadsPerRow:25, leftoverAfterClientReadingOneRow:1}` —— **该 static 25/24 是脚本未同步的假阳性口径，不是产品返回** | 产品 `dispatch.ts` `case 234` 现为 `remaining()>=26`、`r.u8(); r.bytes(25)`；**修正后的 J2 真正调用产品 dispatch**：N=2 条服务端真实字节 → `dispatchHandled=true`、`changesCount=2`、`changesLens=[25,25]`、content 与两条 writeRow 逐字节一致、`readerRemainingAfterDispatch=0`、`pass=true` |
| **F-04**（t35 RV-04） | `onReorderCharactersResult` 声明但 dispatch/a12Client 从不触发（1:296 服务端不回包） | 首轮 `checks.F.declaredNeverTriggeredAnywhere` 含该项（低危） | t35 已从 `callbacks.ts` 删除该声明；当前 `checks.F.declaredNeverTriggeredAnywhere=[]`、`declaredCount=138`、`declaredNotTriggered=4`（4 个均由 `a12Client.ts` 既有分支触发：`onPlayResultAck`/`onGetItemResult`/`onMoveMapResult`/`onStartGameResult`，由 `a12Client.ts` 内调用而非 `dispatchProtocolReply`） |

> 非缺陷但需知晓：当前 `checks.F.declaredNotTriggered` 的 4 个（`onPlayResultAck`、`onGetItemResult`、`onMoveMapResult`、`onStartGameResult`）由 `a12Client.ts` 的既有回复分支触发（`dispatchProtocolReply` 不触发），属正常；`declaredNeverTriggeredAnywhere=[]`。

### 7.2 未完成项（不是缺陷；属任务边界/下游依赖）

1. **UI 未接线**：`main.ts` 无 `protocol-ui` / `protocol` 引用（K 项），`protocolUi.init/handleEvent/render/destroy` 只能由 t20 集成；当前 `/webplay/` 运行时看不到 9 个面板。t22 自身只交付「库」。
2. **P0 的 1:3 EXIT 与 1:18 DELETE_ITEM 无 UI 动作**（UI P0 = 44/46）：t21 的 `ProtocolCommands.sendExitGame` / `sendDeleteItems` 已就绪；`ui-actions` 测试只断言「带输入的动作在无 prompt 时只提示不发包」；待 t20 接线时在背包/菜单挂或明确降级。
3. **P1/P2 未界面化项**：独立扫描 actions 覆盖 P1 25/54、P2 2/12（actions 70 id 中 P1 25 + P2 2，其余为 P0）；t22 自述清单（时装、商城、强化、塔/祭坛、GM、邮件多附件/查收件人、掉落/丢弃、设置保存、技能指令、角色排序等）一致。t21 的编码器/回调均在。
4. **1:179 附魔**：P2 边界；UI 有按钮但只提示服务端未实现（恒回 {0,17}）。
5. **真实联机/浏览器 E2E 未做**：本任务仅静态 + 单元 + 字节回放（Node），未启真实双客户端、未在浏览器操作面板（t9 的浏览器冒烟是登录界面级冒烟，不含协议面板）。
6. **t8 表过时点（需文档同步，不是实现缺口）**：0:225 应为祭坛 START_MAP（非 ROOM_CLEAR_GATE）；1:102 回包字段是 durability 非「属性选项」；1:234 记录大小 21→25；塔 157/158 回调名。

---

## 8. t22 自述边界复核（队长关注的 4 点）

1. **0:7 交易邀请 type 启发式**（`protocol-ui/state.ts:193-206`、`docs/impl/protocol-ui.md` §6）：**t26 首轮（t35 前）复核**认为它是协议层缺陷的权宜：t21 的 `decodePartyInvite` 丢弃 type 字节，服务端 `trade.js:60` 明确发 `u8 1`，`party.js:278` 组队发 `u8 0`；`onTradeInvite`/`onTradeAccepted` 声明但 dispatch 未触发（F-01/F-02），t22 的阈值在 `createdAt=0/1/65536` 等小值会误分类（I 项）。**t35 后（§13 复核）**：`PartyInvite`/`PartyAccepted` 已增 `type`，dispatch 按 `type===1` 分派到 `onTradeInvite`/`onTradeAccepted`，t22 `state.ts` 已删除启发式并改按 type 处理；独立动态 I/M 项全部 pass（交易邀请/接受不再误报，`createdAt∈{0,1,65535,65536,1000}` 均正确走 `onTradeInvite`）。仍余一件 UI 状态边界：**同一会话先后收到组队邀请与交易邀请时，`state.partyInvite` 不会被交易邀请清除**（M 项 `afterPartyThenTradeInvite={partyInviteActor:1234,tradeInviteActor:1234}`）；单独交易邀请时 `partyInvite=null`（u4）。建议 t22 在收到交易邀请时清 `partyInvite`/`partyInvitePending`，不影响 t35 修复结论。
2. **P0 46 项中 44 项有面板动作，1:18 丢弃与 1:3 EXIT 未做独立按钮，1:179 附魔只发并提示边界**：独立扫描确认 —— actions.ts 直接 70 方法/70 id，P0 直接覆盖 43 项 + `state.ts` 自动链 `sendCreateGuild`（71：166+167 查重通过后自动发）→ **44/46**，未覆盖 {3, 18}；1:179 为 P2（t8 P2 列表含 179），actions 有 `sendTryEnchant` 且文案提示服务端未实现，与服务端 `channel/1_179` 恒回 {0,17} 一致。**结论：t22 自述准确。**
3. **t21 边界**：1:2 外网 IP 必须等于 TCP 源（`party.registerPeerAddress`）→ Web 桥恒 127.0.0.1，无法登记真实外网 IP；1:77/149/151 服务端重发同步不回包（channel 脚本确认）；0:225 在 A12 是祭坛 START_MAP（`altar.js:19`、`dungeon.js:1417/1541/1593/1669`、`combat.js:151`），t21 按 `onAltarStartMap` 解码正确（t8 §4 的 ROOM_CLEAR_GATE 过时）；1:179 恒 {0,17}；1:296 不回包。**均复核成立。**
4. **t22 是否确实未改 main.ts / dungeonEngine.ts / input.ts / types.ts / pvf*.ts / core / public-wasm / a12Client.ts**：
   - 能直接验证的：`a12Client.ts` 不含 `protocol-ui` 引用；当前 diff 为 `+69/−170` = 239 变更行，与 t21 自述 239 行一致；`src/protocol-ui/**` 8 个文件无模块外依赖（仅相对导入 `../a12Client` 类型、`../protocol/*`）；`main.ts` 当前无 `protocolUi/ProtocolUiModule` 引用（t20 未接线）；`web-client/src/*.ts` 中除 a12Client 外无 `protocol/` 引用。
   - **不能直接验证的**：工作区里 `main.ts`（+49 行）、`dungeonEngine.ts`（+220 行）、`input.ts`（+60 行）、`types.ts`（+6 行）、`pvfCatalog.ts`（+313 行）、`pvfFormat.ts`（+61 行）、`pvfWorker.ts`（+169 行）、`core/**`、`public/wasm/core.wasm` 均为 M，是并行任务（线 A / t12 / t13 / t20 等）改动；t21/t22 均未提交，没有可归属的 commit/diff 快照。**结论：在可观测范围内未发现 t22 越界改 product 源码，但「未改动」只能由无 git 历史的工作区间接推断；建议队长/t27 在提交前用 `git diff --stat` 与 t21/t22 的文件清单逐一对照。**
   - 本次核实 `git status --short` 采样（03:31:52）与开工（03:28–03:29）一致：没有新增产品源码 M 文件；本任务新增仅 `docs/verify/protocol/**` 与 `web-client/scripts/protocol/**`。

---

## 9. 写范围与越界自检

- 新增/修改（本任务）：`docs/verify/protocol/report.md`、`docs/verify/protocol/coverage-matrix.md`、`docs/verify/protocol/evidence/protocol-independent.json`、`web-client/scripts/protocol/{verify-protocol.mjs,ts-resolve-hook.mjs,gen-matrix.mjs}`。
- 未修改：`web-client/src/**`、`web-client/core/**`、`web-client/public/**`、`web-client/tests/**`、`web-client/tests-protocol/**`、`web-client/tests-protocol-ui/**`、`src/main/java/**`、`package.json`、`tsconfig.json`。
- 本任务 `npm run build` 的唯一副作用是改写了 tracked `web-client/dist`（4 个文件）+ 2 个未跟踪产物；已在 03:31 按 §2.3 还原到构建前（当时仅剩原有的 `dist/wasm/core.wasm` M）。**03:39:48 之后当前 `dist` 的 M/D/未跟踪产物（`index-BofeWPuO.js`、`pvfWorker-CEZj4cPo.js` 等）是并行任务重建的，不是本任务所为，归属并行任务**，本任务未再触碰。
- 未修改产品源码的复核：`git status --short` 中 `web-client/src/**`、`web-client/core/**`、`web-client/public/**`、`web-client/tests/**`、`src/main/java/**` 的所有 M/未跟踪项在开工时即存在且由并行任务持有；本任务新增文件仅 §9 第一条所列 6 个（均在 `docs/verify/protocol/**` 与 `web-client/scripts/protocol/**`）。
- 诊断性读取：`.agent-teams/web-client-reverse-parity/` 未改。

---

## 10. t27 审查注意点（按优先级）

1. **交易邀请的两类缺陷（F-01/F-02）**：**t35 RV-01/RV-02 已修复，t26 独立复验通过（§13）**——`PartyInvite`/`PartyAccepted` 增 `type`，`dispatch` 按 `type===1` 分派 `onTradeInvite`/`onTradeAccepted`，t22 启发式已删并按 type 设 `tradeAccepted/tradeOpen=true`。t27 可直接引用 §13 的 `checks.I`/`checks.M` 证据；唯余 UI 状态小事：同一会话先组队后交易邀请同时存在 `partyInvite`+`tradeInvite`（建议 t22 清 partyInvite），不影响修复结论。
2. **F-03（1:234 售货机回包）**：**t35 RV-03 已修复**，产品 `case 234` 改为 26 字节/项（`remaining()>=26`、`r.u8(); r.bytes(25)`）；t26 修正后的 J2 以 N=2 条真实服务端字节回放产品 dispatch，`changesCount=2`、`changesLens=[25,25]`、内容逐字节一致、`readerRemainingAfterDispatch=0`、`pass=true`（旧 J2 的 24/25 字段为脚本自身硬编码假阳性，已删除出 finding）。t8 文档的 21 字节描述已按 t35 RV-08 同步。
3. **1:49 评分映射策略**：**t35 RV-05 已改为配置驱动**——保留「0..100 直接发实时评分、>100 按 rankCode 映射」设计，但映射表移入 `src/protocol/rankConfig.ts`：默认 A12 `[rank grade]` = [99,97,95,81,76,71,66,61]（与 `settlement.js` 默认一致），`parseA12RankConfig(pvfText)` + `setPlayResultRankConfig(cfg)` 可按 PVF 注入，缺失/不足 5 档整表回退默认；独立 J3 验证：默认 `encodePlayResult(8000,85)=95`、注入 `[90,85,80,75,70,65,60,55]` 后 =80（rankCode 105→90）、`resetPlayResultRankConfig()` 后恢复 95——pass。**t20/t39 接线提醒**：换 PVF 时需在启动/切版本调用 `setPlayResultRankConfig(parseA12RankConfig(text))`，否则仍用默认 A12 表（不调用时行为与 A12 一致）。t27 需确认该接线在 t20/t39 中落实。
4. **UI 未接线**：`main.ts` 无 protocol-ui / protocol 引用（t26 首轮 K 项，t35 后复核仍为 false），`/webplay/` 当前不会有面板；t27 的浏览器验收需等 t20 接线后重测，否则只能验 UI 模块单测（19/19）。
5. **P0 的 3/18 无按钮**、P1 仅 25/54、P2 仅 2/12 有 UI：确认接受作为首期范围，或在 t20 接线时补齐；`onReorderCharactersResult` 已按 t35 RV-04 删除声明（不再有死回调）。
6. **提交前范围核对**：t21/t22/t35 均未提交（HEAD `c25029d`）；建议按文件清单（`src/protocol/**`、`src/protocol-ui/**`、`tests-protocol*/**`、`docs/impl/protocol*.md`、`src/a12Client.ts`）对 `git diff` 逐一归属，防并行线互相覆盖。t35 后 `a12Client.ts` 的 diff 为 +73/−172 = 245 变更行（t26 首轮为 239 行），变化归 t35。
7. **t8 表过时处同步**：0:225 → onAltarStartMap；1:102 durability；1:234 记录 25 字节；塔 157/158 回调名；1:192 无失败分支；0:209 onNpcMood —— 已按 t35 RV-08 同步到 `docs/impl/protocol-layer.md`/`protocol-ui.md`/`protocol-boundary.md`（文档侧，不改产品行为）。
8. **独立验证未做的**：真实 WebSocket/服务端联调（含 1:67 多帧、1:26 异步、交易两阶段提交、1:70/150 分页 96 人边界、120s+ 包体长度）；浏览器内 9 面板点击；`0:53`/`1:49`/`1:15` 等既有 45 项修复仅以源码审阅 + t21 自测（t35 后 61 例）为证（独立脚本未构造 A12Client 实例回放全部）。

---

## 11. 残余不确定性

- 独立脚本的编码字节对拍只覆盖 12 组手算样例 + 1:234 / 0:7 / 0:8 / 1:49 动态往返；其余 112 项是「源码逐组比对服务端读取顺序 + t21 自测（t35 后 61 例）」的静态/间接证据，未全部做独立字节级对拍（未发现新的字节差异，但抽查强度不等同于全量对拍）。
- 回调 G 项用 256B 全零体（计数为 0 的循环不展开），能证明「该号被解帧且触发某个回调」，但不证明回调载荷的每个字段值；字段级见 §4 的逐组核对。
- 并行任务持续修改工作区（main.ts/dungeonEngine/input 等）；本报告首轮反映 2027-01-01 03:28–03:54 +08:00 的采样（最终只读复核 03:53:57），**t35 修复后复验于 2027-01-01 04:29–04:35 +08:00（§13）**；t13/t12 的契约校验报告见 `docs/verify/line-b/`（若已存在），与本报告不冲突但被测对象不同。
- t22 的 `run-store` 路径依赖 `getBagItems` 返回的背包槽位；`pack` 未提供时 UI 提示而不发包（安全降级），独立脚本只以静态+单测覆盖。
- t35 后复核未重跑 `npm run build`（t26 首轮已执行 exit 0 并记录；build 会改写 tracked dist，属 t20 重建范围）；独立复验只读产品代码与运行 Node 动态回放。

---

## 13. t35 修复后复核（2027-01-01 04:29–04:35 +08:00）

**触发**：队长转达 t35 已完成 RV-01～RV-08（tests-protocol 61 pass），并指出 t26 脚本 `checks.J2` 仍以自身硬编码旧读法（`rd.bytes(24)`/25 字节每项）产出 `F-PROTO-234-ROW-SIZE` —— 那是脚本未同步 t35 的假阳性，不是产品行为。t35 的修复范围含 `src/protocol/types.ts`、`rankConfig.ts`、`index.ts`、`protocol-ui/state.ts`（按 type 改启发式）、`notify.ts`、`dispatch.ts`、`encode.ts`、`callbacks.ts`、`a12Client.ts` 等。

**复核时的被测快照**：HEAD `c25029db41a1289398e826f2bc0520da66a00f74`（仍未提交），2027-01-01 04:29:41 / 04:34:50 / 04:34:09 采样；`a12Client.ts` diff 为 `+73 / −172 = 245` 变更行（首轮 239 行，变化归 t35）。本任务只改 `web-client/scripts/protocol/verify-protocol.mjs`、`gen-matrix.mjs` 与 `docs/verify/protocol/**`；未改产品源码。

### 13.1 脚本修正（J2 假阳性消除）

1. **J2（1:234 售货机回包）**：旧版是脚本自己用 `ByteReader` 模拟「25 字节/项、r.bytes(24)」的读法，只反映脚本口径，不反映产品；它产出的 `leftoverAfterClientReadingOneRow=1`、`changesFirstLen=24` 在 t26 首轮确实对应 t21 的旧实现（当时产品 `case 234` 就是 `remaining()>=25` + `r.bytes(24)`），但 **t35 RV-03 已将产品修为 26 字节/项**。本次改为**真正调用产品 `dispatchProtocolReply(cb, 234, reader)`**：
   - 输入：服务端 `1_234_USE_VENDING_MACHINE.js:20` 真实布局 —— 头 `u8 1 + u16 slot(3) + u32 materialLeft(9) + u32 rewardItemId(1001) + u32 rewardCount(5) + u32 0xFFFFFFFF + u32 0` + `u16 n=2` + 两条 `u8 0 + writeRow(25 字节)`（A: slot 10/itemId 1001/count 5/durability 100；B: slot 20/itemId 2002/count 7/durability 250），每条 26 字节。
   - 断言：`dispatchHandled=true`、`changesCount=2`、`changesLens=[25,25]`、`rowAContentMatches=true`、`rowBContentMatches=true`（逐字节等于服务端 writeRow）、`readerRemainingAfterDispatch=0`、头部字段（ok/slot/materialLeft/rewardItemId/rewardCount）一致 → `checks.J2.pass=true`。
   - 旧静态模拟仅保留为 `legacyStaticSimulation` 对照字段（`simulatedBytesPerRow=25`、`simulatedChangeLen=24`、两段样本下 `simulatedLeftover=27`），**不参与 finding**；旧字段 `leftoverAfterClientReadingOneRow` / `clientReadsPerRow` / `changesFirstLen` 已从证据中移除，避免再被误引用。
2. **I（0:7/0:8）**：按当前 type 分派重写断言 —— `tradeInvite.firedCbs==['onTradeInvite']`、`decoded={actor:1234,arg:42,createdAt:1790000000}`；`tradeAccepted.firedCbs==['onTradeAccepted']`、`decodedAs={actor:1234,arg:42,createdAt:1790000000}`；组队仍为 `onPartyInvite`/`onPartyAccepted`；`smallCreatedAt∈{0,1,65535,65536,1000}` 全部 `onTradeInvite` 且 createdAt 原值还原（不再走启发式）→ `checks.I.pass=true`。
3. **M（t22 UI 动态）**：真实 `ProtocolUiModule` 挂载；0:8 交易接受 → `partyResult=""`、`tradeAccepted={actor:1234,arg:42,createdAt:1790000000}`、`tradeOpen=true`、`partyInvitePending=false`（不再误报「队员已接受邀请」）；0:8 组队仍 `partyResult="队员 1234 已接受邀请"`、`tradeOpen=false`；单独 0:7 交易邀请 → `partyInvite=null`、`tradeInvite` 正确；0:7 交易 `createdAt=1000` → `tradeInvite.actor=9`、`partyInvite=null` → `checks.M.pass=true`。保留观察：先组队后交易时 `partyInvite` 仍残留（状态边界）。
4. **findings 逻辑**：F-PROTO-07-TYPE/F-08-TYPE 仅在实际仍触发 `onPartyInvite`/`onPartyAccepted` 时产出；新增正向判定（未触发 `onTradeInvite`/`onTradeAccepted`、I/M/J2/J3 pass 失败）才产出；`F-PROTO-234-ROW-SIZE` 仅在 `J2.pass=false` 时产出；F-04 随 `onReorderCharactersResult` 从 `callbacks.ts` 移除而不再出现。
5. **新增 J3（t35 RV-05）**：默认 `getPlayResultRankGrades()` = `[99,97,95,81,76,71,66,61]`、`encodePlayResult(8000,85)`=95；`parseA12RankConfig('[rank grade]\n90 85 80 75 70 65 60 55\n')` + `setPlayResultRankConfig` 后 `encodePlayResult(8000,85)`=80、`(8000,105)`=90；`resetPlayResultRankConfig()` 后恢复 95 → `checks.J3.pass=true`。

### 13.2 复验命令与结果（2027-01-01 04:34:50 +08:00，HEAD c25029d）

| 命令 | 退出码 | 结果 |
|---|---|---|
| `npx tsc --noEmit`（web-client） | **0** | 无类型错误（npm warn electron_mirror 仅配置警告） |
| `npm run test:wasm`（web-client） | **0** | 4 文件 / 900 帧 / 0 diff / 100% bit-exact vs native |
| `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test "tests-protocol/*.test.ts"` | **0** | **61 tests / 61 pass / 0 fail**（2357.3 ms；t21 首轮 52 条，t35 增 9 条） |
| `node --experimental-transform-types --import ./tests-protocol-ui/ts-resolve-hook.mjs --test "tests-protocol-ui/*.test.ts"` | **0** | **19 tests / 19 pass / 0 fail**（1751.9 ms） |
| `node --experimental-transform-types --import ./scripts/protocol/ts-resolve-hook.mjs scripts/protocol/verify-protocol.mjs --out ../docs/verify/protocol/evidence/protocol-independent.json` | **0** | `SUMMARY ids=157/112 notSent=0 replyNotTrue=0 notifyNotTrue=0 declaredNotTriggered=4 uiP0=44/46 highFindings=0`；`findings=[]`；`checks.I.pass=true`、`checks.J2.pass=true`、`checks.J3.pass=true`、`checks.M.pass=true`；`checks.F.declaredCount=138`、`declaredNeverTriggeredAnywhere=[]` |
| `node web-client/scripts/protocol/gen-matrix.mjs`（仓库根） | **0** | `written docs/verify/protocol/coverage-matrix.md (324 lines)`（重新生成；§6 findings 为空、§7 含 I/M/J2/J3 证据） |

未重跑 `npm run build`：首轮已执行 exit 0 并记录（§2.2 #2），build 会改写 tracked `web-client/dist`（当前 dist 属并行任务重建），避免二次污染；t20 负责最终重建。本轮未触碰产品源码与 dist。

### 13.3 F-01～F-04 关闭状态（供 t36/t40 复审引用）

| 首轮缺陷 | t35 修复 | t26 独立复验证据（本次证据 JSON） | 状态 |
|---|---|---|---|
| F-01 0:7 交易 type 丢弃 / `onTradeInvite` 不触发 | RV-01：`PartyInvite.type`、`decodePartyInvite` 按 type 读 `u32 createdAt`、dispatch 分流 | `checks.I.tradeInvite={firedCbs:['onTradeInvite'],decoded:{actor:1234,arg:42,createdAt:1790000000},dispatchedAsTrade:true}`；`smallCreatedAt` 全 `onTradeInvite` | **已修复，关闭** |
| F-02 0:8 交易接受按组队体误解码 / t22 误报 | RV-02：`PartyAccepted.type/arg?/createdAt?`、`decodePartyAccepted` 按 12 字节体读、dispatch 触发 `onTradeAccepted`；t22 `state.ts` 改按 type | `checks.I.tradeAccepted={firedCbs:['onTradeAccepted'],decodedAs:{actor:1234,arg:42,createdAt:1790000000}}`；`checks.M.afterTradeAccepted_0_8={partyResult:'',tradeAccepted:{...},tradeOpen:true}`；`checks.M.pass=true` | **已修复，关闭** |
| F-03 1:234 变化项 25 vs 26 字节 | RV-03：`dispatch.ts case 234` → `remaining()>=26`、`r.u8(); r.bytes(25)` | 修正后 `checks.J2={serverRowBytes:26,dispatchHandled:true,changesCount:2,changesLens:[25,25],rowAContentMatches:true,rowBContentMatches:true,readerRemainingAfterDispatch:0,pass:true}` | **已修复，关闭**（旧 J2 的 24/25 字段为脚本假阳性，已移除） |
| F-04 `onReorderCharactersResult` 死回调 | RV-04：从 `callbacks.ts` 删除声明 | `checks.F.declaredNeverTriggeredAnywhere=[]`；`declaredCount=138`；`declaredNotTriggered=4`（均由 `a12Client.ts` 既有分支触发） | **已修复，关闭** |
| （首轮注意点）1:49 映射硬编码 | RV-05：`rankConfig.ts` 默认表 + `parseA12RankConfig`/`setPlayResultRankConfig` 注入 + 回退默认 | `checks.J3.pass=true`（默认 95 / 注入 80、105→90 / reset 后 95） | **已改为配置驱动**；t20/t39 换 PVF 时需接线调用 |

> 本次证据 JSON 已重写覆盖（`generatedAt=2026-12-31T20:34:09Z` = 2027-01-01 04:34:09 +08:00）；`coverage-matrix.md` 已重新生成（324 行）。旧版证据中的 `F-PROTO-234-ROW-SIZE` 与 `leftoverAfterClientReadingOneRow/clientReadsPerRow/changesFirstLen` 字段已废弃，勿再引用。

---

## 12. 引用

- t8 清单：`docs/reverse/protocol-boundary.md`（§3.1–3.8、§4、§5、§6–§8）
- t21 实现：`docs/impl/protocol-layer.md`、`web-client/src/protocol/**`
- t22 实现：`docs/impl/protocol-ui.md`、`web-client/src/protocol-ui/**`
- 服务端脚本：`src/main/resources/scripts-ch12/channel/1_*.js`、`lib/{party,trade,guild,auction,pvp,privatestore,friends,mentor,mail,settings,cashshop,inventory,lottery,altar,dungeon,combat,settlement,npcgift,shop,fatigue}.js`
- 证据：`docs/verify/protocol/evidence/protocol-independent.json`、`docs/verify/protocol/coverage-matrix.md`
- 脚本：`web-client/scripts/protocol/{verify-protocol.mjs,ts-resolve-hook.mjs,gen-matrix.mjs}`
