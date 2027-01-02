# 协议客户端层实现（t21 · `protocol-engineer`）

> 状态：t21 实现完成（2027-01-01）。范围：`web-client/src/protocol/**`（新增）、`web-client/src/a12Client.ts`（扩展）、`web-client/tests-protocol/**`（新增）、本文件。
> 未改：`main.ts`、`dungeonEngine.ts`、`input.ts`、`types.ts`、`pvf*.ts`、`core/**`、`public/wasm/**`、`src/main/java/**`、`package.json`、`tsconfig.json`。
> 证据口径：`docs/reverse/protocol-boundary.md`（t8 最终版，474 行；P0 46 / P1 54 / P2 12 = 112）与 `docs/design/web-parity-plan.md`（t11，§4.3）。字段逐项取自 `src/main/resources/scripts-ch12/channel/1_*.js` 与 `lib/*.js` 的 reader/writer。

---

## 1. 结论摘要

| 项 | 结果 |
|---|---|
| 既有上行命令 | **45 个全部保留**（`sendCmd` 调用与既有 45 个 `A12Callbacks` 回调未破坏；单测 `ids-coverage.test.ts` 核对 a12Client.ts 的 `sendCmd` 集合 = 45） |
| 补齐上行（缺口 112） | **112/112 已实现**：`src/protocol/encode.ts` 编码器 + `src/protocol/commands.ts` 的 `A12Client.protocol` 发送门面（P0 46、P1 54、P2/边界 12） |
| 下行通知缺口（66） | **66/66 已解码**（`src/protocol/notify.ts` + `dispatchProtocolNotify`），另补 5 个表外号（0:81/0:220/0:226/0:231/0:233） |
| 已覆盖 45 项字段漂移 | t8 §5 的 **3 必修 + 5 交互缺口全部修复**（见 §4） |
| transport 抽象 | A12 密钥与封帧迁至 `src/protocol/transports/a12.ts`；共享 `transport.ts` 不含密钥；`A12Client(core, gatewayBase?, transport?)` 可注入 ch5 等 |
| 类型/构建/golden | `npx tsc --noEmit` exit 0；`npm run build` exit 0（28 modules）；`npm run test:wasm` 4 文件 900 帧 0 diff |
| 协议单测 | `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test "tests-protocol/*.test.ts"`：**61 pass / 0 fail**（5 个测试文件；t35 修复后） |

---

## 2. 文件清单与职责

| 文件 | 职责 |
|---|---|
| `src/protocol/codec.ts` | `ByteWriter` / `ByteReader` / `encodeGbk`（从 a12Client.ts 迁出，行为不变；`a12Client.ts` 顶部 `export { … }` 保持既有导入路径） |
| `src/protocol/ids.ts` | `C2S`（157 个命令号，与 scripts-ch12/channel 的 `@id/@name` 完全一致）、`S2C` 常量、`EXISTING_C2S_IDS`（45）、`PRIORITY_P0/P1/P2`（46/54/12）、`MISSING_S2C_IDS`（66）、`EXTRA_S2C_IDS`（5）、`commandMeta()`、`missingByGroup()`、`groupOf()`、`priorityOf()` |
| `src/protocol/types.ts` | 全部结构化类型（`PartyInfo`、`AuctionList`、`PvpResult`、`GuildInfo`、`FriendListEntry`、`PrivateStoreBrowse`……）与 `ERROR_TEXT` 错误码表 |
| `src/protocol/callbacks.ts` | `ProtocolCallbacks`（新增可选回调；`A12Callbacks extends ProtocolCallbacks`） |
| `src/protocol/notify.ts` | cls=0 下行解码（66 缺口 + 5 表外）与 cls=1 回包辅助解码（`decodeGuildMembers`、`decodeAuctionList`、`decodeBlacklist`、`decodePrivateStoreBrowse/Buy`、`decodeMentorList` 等）；`decodePartyInvite`/`decodePartyAccepted` 保留 u8 `type` 并区分组队/交易两种尾部布局（t35 RV-01/02） |
| `src/protocol/dispatch.ts` | `dispatchProtocolNotify`（cls=0 分发）、`dispatchProtocolReply`（cls=1 112 缺口回包分发）、`isProtocolReplyId` |
| `src/protocol/encode.ts` | 112 个缺口命令的 C2S 编码器 + 字段漂移修复编码（`encodeChangeSkillSlot` 3 字节、`encodePlayResult` 首字节评分）+ `GM_CMD` |
| `src/protocol/rankConfig.ts` | 1:49 评分映射的版本配置层（t35 RV-05）：`A12_RANK_CODES`/`A12_DEFAULT_RANK_GRADES`/`A12_CODE_TO_GRADE`、`parseA12RankConfig`（解析 PVF `etc/ranksysteminfo.etc`，同 settlement.loadRankConfig 口径）、`get/set/resetPlayResultRankConfig`、`buildA12PlayResult`（与服务端同构，用于对拍/预览） |
| `src/protocol/commands.ts` | `ProtocolCommands`：按组的高层发送门面（112 个方法，全部落到 `sendCmd`） |
| `src/protocol/transport.ts` | `ProtocolTransport` 接口、`createTransportForProfile(core, profileId)`、`createDefaultTransport(core)`（无任何密钥字面量；非 ch12/ch5 显式抛错） |
| `src/protocol/transports/a12.ts` | A12 profile 专属：`A12_CMD_KEY_TEXT`（`7:;:78675;51;385`，即原 a12Client.ts 的 `A12_KEY`）、`A12_TRANSPORT_PROFILE`、`createA12Transport(core)`（13 字节头 + AES-128-ECB + crc；下行 zlib/去混淆） |
| `src/protocol/index.ts` | 对外出口；`ProtocolRegistry`（112 条声明式注册表，`list/byPriority/byGroup/get/has`）、`ProtocolDispatcher`（对象化分发入口）、`createCollectingSender()`（测试用） |
| `src/a12Client.ts` | 扩展：`A12Callbacks extends ProtocolCallbacks`；`transport` 注入；`public readonly protocol: ProtocolCommands`；`sendCmd` 走 transport；`drainFrames` 走 `transport.decodeBody` + 可选 `transport.dispatchIncoming`；`dispatch` 末尾接协议层兜底；§4 字段漂移修复 |
| `tests-protocol/ts-resolve-hook.mjs` | Node 24 ESM 解析钩子：无扩展名相对说明符补 `.ts` |
| `tests-protocol/ids-coverage.test.ts` | 命令表/优先级/分组 vs 脚本的逐项断言（7 用例） |
| `tests-protocol/encode.test.ts` | 112 编码器逐组字节对拍 + 漂移修复 + 门面覆盖 + 1:49 逐档/配置注入/回退与 buildA12PlayResult 对拍（16 用例） |
| `tests-protocol/notify.test.ts` | 下行解码逐组对拍 + 0:7/0:8 两体（组队/交易）逐字节对拍（10 用例） |
| `tests-protocol/dispatch.test.ts` | 分发回调与错误分支 + 0:7/0:8 按 type 分派 + 1:234 两段变化项 26 字节/项（19 用例） |
| `tests-protocol/client-transport.test.ts` | transport 注入、A12 帧字段、漂移修复与新增回调经 A12Client 的集成（9 用例） |

---

## 3. 接入方式（给 t20 integrator 与 t22）

### 3.1 A12Client（向后兼容）

```ts
// 既有（main.ts:399）：默认 A12 transport
this.client = new A12Client(this.core)
// 未来 ch5（t24/t20）：注入 ch5 transport（由 src/ch5/** 提供）
const client = new A12Client(core, gatewayBase, createCh5Transport(core))
```

- 既有 45 个 `sendCmd` 高层方法不变；`main.ts`、`dungeonEngine.ts`、`pvfPanels.ts` 的导入与 `callbacks` 赋值**无需改动**即可编译（新增回调全部是可选成员）。
- `client.transportProfileId` 可判断当前是 `ch12` 还是 `ch5`。
- `client.protocol`（`ProtocolCommands`）是全部 112 个缺口命令的发送入口：

```ts
client.protocol.sendAddFriend('角色名')
client.protocol.sendMakePvpRoom(0, '房名', 1, '', false)
client.protocol.sendAuctionSearchByItem(0, 0, 31, 0, [itemId])
client.protocol.sendSaveKeyBindings(new Uint8Array(160))
```

- 新回调在 `client.callbacks = { …, onPartyInfo: (p) => …, onAuctionRows: (l) => … }` 里按需添加（t22 的 UI 模块消费）。t20 在 `bindProtocolCallbacks()` 里把 t22 模块的回调挂到这些成员即可（**不要在 main.ts 内重写解码**）。

### 3.2 ProtocolRegistry / ProtocolDispatcher

```ts
import { registry, ProtocolDispatcher } from './protocol'
registry.list()            // 112 条 {id,name,group,priority}
registry.byPriority('P0')  // 46 条
registry.byGroup()         // { 公会: [70,71,…], 组队: [...], … }
```

`ProtocolDispatcher` 是 `dispatchProtocolNotify/Reply` 的对象化入口（A12Client 内部直接调这两个函数，不经过它）。t26 验证脚本可直接 `new ProtocolDispatcher(cb).notify(9, bytes)` 回放。

### 3.3 transport 接口（t24 实现 ch5 用）

```ts
export interface ProtocolTransport {
  readonly profileId: string
  readonly cmdKey: Uint8Array | null   // ch5 未确认时为 null，禁止回退 A12
  readonly scriptShell: boolean         // 服务端是否做 a12Decrypt（A12=true，ch5=false）
  readonly encryptsUplink: boolean
  encodeCommand(id: number, body: Uint8Array, seq: number): Uint8Array | null
  decodeBody(bodyRaw: Uint8Array): Uint8Array
  dispatchIncoming?(cls: number, id: number, plain: Uint8Array): boolean
}
```

- 默认：`createDefaultTransport(core)` → `createA12Transport(core)`（`cmdKey` 为 A12 密钥，13 字节线上头 + AES-128-ECB + CRC；下行 0x78 压缩走 zlib 再反混淆）。
- `createTransportForProfile(core, 'ch5')` **显式抛错**而不是回退 A12 密钥（单测已断言）。
- ch5 的 cmdKey/包壳/帧头由 t24 按真实 A5 客户端与服务端实测填入 `src/ch5/**` 的 transport；必要时用 `dispatchIncoming` 覆盖下行分发。
- `a12Client.ts` 的 `fetchChannels()`（Bridge 握手）仍使用原有 Bridge 帧，不经过频道 transport（与本次范围无关，保持行为不变）。

### 3.4 已知边界与后续项（不改 Java）

| 项 | 说明 | 是否需要改服务端 |
|---|---|---|
| 1:179 TRY_ENCHANT | `channel/1_179_TRY_ENCHANT.js` 固定回 `{0,17}`；客户端已提供 `protocol.sendTryEnchant` 与 `onExpertEnchantResult`，但不会成功 | 需服务端实现附魔规则（不在本轮） |
| 1:77 / 1:149 / 1:151 | 服务端收到后重发同步，不回对应 1:x；客户端已提供 send 与对应 onGuildMembers 分页解码（1:70/149/150/151） | 脚本现状即可，无需改 |
| 1:2 SET_IP / P2P | 外网 IP 必须等于 TCP 来源；Web 端经本机 WebSocket↔TCP 桥，无法登记真实外网地址；无 UDP | 不可在纯 Web 补齐（已提供编码器供诊断/未来中继） |
| 1:59 / 1:227 / 1:211 / 1:68 | 服务端不回包或忽略；客户端只提供常量/编码器与静默分发 | 无 |
| 1:102 / 1:241 / 1:85–90 / 1:196-197 / 1:65 | 服务端简化实现（见 t8 §7）；客户端按真实回包解码并暴露错误码 | 无（行为按服务端现状） |
| 1:130 黑名单 | 服务端按角色存（A12 按账号）；客户端按 A12 回包 `{1,数,N×(lenStr+3字节日期)}` 解码 | 无 |
| 1:65 GM 子命令 4 | 服务端未实现（回失败）；客户端已编码 | 需服务端实现 |

---

## 4. 已覆盖 45 项的字段漂移修复（t8 §5，本轮必修）

| 项 | 修复前 | 修复后 | 单测 |
|---|---|---|---|
| 1:30 CHANGE_SKILLSLOT | 发 2 字节 `u8 A + u8 B`；回包读 `u8 ok + u8 A + u8 B` | `sendChangeSkillSlot` 发 3 字节 `[tree=0, A, B]`（`encodeChangeSkillSlot`）；回包按 `{1, tree, A, B}` 解析（t8 §5：ch12 服务端 `1_30_CHANGE_SKILLSLOT.js` 读 `tree,a,b` 并回 `{1,tree,a,b}`） | `client-transport.test.ts` 字段漂移修复①、`encode.test.ts` |
| 0:53 CERA | `if (remaining>=4) u32()` → 把 `u8 1` 混进金额 | 先读 `u8` 标志（=1 时）再 `u32` 余额；兼容旧 4 字节帧 | 字段漂移修复② |
| 1:49 SET_PLAY_RESULT | 固定 44 字节且 `body[0]=0` → 服务端恒按 0 分 | `encodePlayResult(score, rankCode)` 只发 1 字节首字节：`score ∈ 0..100` 直接使用（实时评分）；`score>100`（dungeonEngine 的 0..8000+ 累计分）按当前生效的 `[rank grade]` 表（`rankConfig.ts`，A12 默认 99/97/95/81/76/71/66/61）把 rankCode 105/95/85/70/55/45/40/35 映射为该档位分数（35 以下/非法 → 30）；表可由 profile/PVF 注入（`setPlayResultRankConfig`），缺失/不足 5 档回退默认；新增 `onPlayResultAck` 接 1:49 回包 | 字段漂移修复③、t35 RV-05（逐档/注入/对拍 4 用例） |
| 1:15 START_GAME | 仅 0x16 触发 `onDungeonEntered(false,0x16)` | 首字节恒 0 不作为成功标志：第二字节为结果码，`onStartGameResult(code)`（0x15 = 成功进入选择界面，0x16 = 疲劳不足）；0x16 仍额外触发既有 `onDungeonEntered(false,0x16)` | 交互缺口修复、t35 RV-06 |
| 1:21 BUY_ITEM | `remaining()===4` 误当 Cera 同步；多行仅处理最后一条（实际 ch12 每行一条 1:21，逐帧回调） | 去掉 `remaining()===4` 分支；每帧一条逐条 `onShopBought`（解码不变，已对拍 `shop.buyReply`：`u8 1 + 4×u32 + u16 + u32 + u32 + u8 + u16 + 2×u32`） | 交互缺口修复 |
| 1:46 GET_ITEM | 无回包分支（背包满 `{0,4}` 无提示） | 新增 `id===46`：`onGetItemResult(ok, err)` | 交互缺口修复 |
| 1:48 MOVE_MAP | 无回包分支（spinner 靠 4.5s 超时） | 新增 `id===48`：`onMoveMapResult(ok, err)`（`{1}` / `{0,19}` / `{0,22}`） | 交互缺口修复 |
| 1:19 targetWire=4 / wire=2 | — | 属于 UI 入口（t22 / main.ts）；协议层 `sendMoveItem` 原样透传 wire，`trade.handleMove`（space 4）与仓库（space 2）在服务端已支持 | — |

> 说明：`1:49` 只采信 `body[0]` 是服务端 `settlement.js:159-181` 的实现口径（t8 §5 定稿），旧 `@desc` 偏移 12/20/24 不作为依据；本次只发 1 字节首字节，不发送旧 44 字节布局。
> **t35 RV-05 最终口径（b：配置驱动映射）**：保留「0..100 直接发实时评分、>100 按 rankCode 映射」的 t21 设计，但映射表不再硬编码在 `encode.ts`，而是 `rankConfig.ts` 的版本配置数据：默认值 = A12 `[rank grade]`（`[99,97,95,81,76,71,66,61]`，与 `settlement.js DEFAULT_RANK_GRADES` 一致），并可用 `parseA12RankConfig(pvfText)` + `setPlayResultRankConfig(cfg)` 从版本 profile / PVF `etc/ranksysteminfo.etc` 注入；缺失/解析为空/不足 5 档整表回退默认（与服务端 `grades.length >= 5 ? grades : DEFAULT_RANK_GRADES` 一致）。默认表下用 `buildA12PlayResult` 对拍：无耗时奖励时服务端反推 `rankCode` = 本地 `computedRankIdx` 段位（105/95/85/70/55/45/40/35 逐档一致，`encode.test.ts` 3 个对拍用例）；有耗时奖励（`timeBonus>0`）时服务端段位只升不降（服务端语义，非映射失配）。换 PVF 的接线由 t20/数据层在启动或切版本时调用 `setPlayResultRankConfig(parseA12RankConfig(text))`（本层不依赖 `main.ts`/pvf*.ts）。

---

## 5. 112 个上行缺口逐项清单（名称/分组/优先级取自脚本 `@name`/`@category`/t8 §3 优先级）

> 组名与 `scripts-ch12/channel/1_*.js` 的 `@category` 完全一致（单测 `ids-coverage.test.ts` 逐项断言）。发送方法名为 `client.protocol.<name>`（见 `commands.ts`），编码器见 `encode.ts` 同名函数。

### 5.1 P0（46 项，本轮全部编码器 + 回包解码 + 回调）

| 号 | 名称 | 分组 | 脚本 | 发送方法 | 回包回调 | 下行/关联 |
|---|---|---|---|---|---|---|
| 3 | EXIT | 账号 | `1_3_EXIT.js` | `sendExitGame` | `onExitResult` | — |
| 10 | REQ_PEER | 组队 | `1_10_REQ_PEER.js` | `sendReqPeer` | `onPartyInviteResult`（`{1}` / `{0,err,type}`） | 0:7 按 u8 type 分派：type=0 → `onPartyInvite`；type=1 交易邀请（11 字节 `u16+u8 1+u32 arg+u32 createdAt`）→ `onTradeInvite`（t35 RV-01，见 §6 注） |
| 11 | RES_PEER | 组队 | `1_11_RES_PEER.js` | `sendResPeer` | `onPartyRespondResult`（接受 `{1,u16,u8 type,u8 0}`；拒绝 `{0,0,type}`） | 0:8 按 u8 type 分派：type=0 组队（7 字节）→ `onPartyAccepted`；type=1 交易接受（12 字节 `u16+u8 1+u32 arg+u8 0+u32 createdAt`）→ `onTradeAccepted`（t35 RV-02） |
| 12 | SET_PARTY_INFO | 组队 | `1_12_SET_PARTY_INFO.js` | `sendSetPartyInfo` | `onPartySetResult` | 0:9 → `onPartyInfo` |
| 13 | LEAVE_PARTY | 组队 | `1_13_LEAVE_PARTY.js` | `sendLeaveParty` | `onPartyLeaveResult` | 0:9 模式 2/3 |
| 14 | WALKOUT_PARTY | 组队 | `1_14_WALKOUT_PARTY.js` | `sendKickParty(seat)` | `onPartyKickResult` | 0:10 → `onPartyKick` |
| 18 | DELETE_ITEM | 物品 | `1_18_DELETE_ITEM.js` | `sendDeleteItems` | `onDeleteItemsResult` | — |
| 26 | SET_TRADE_STATE | 社交 | `1_26_SET_TRADE_STATE.js` | `sendSetTradeState` | `onTradeStateResult` | 0:15/16/17/18 → `onTradeOffer/Close/State/Done` |
| 53 | MAKE_PVP_ROOM | 决斗 | `1_53_MAKE_PVP_ROOM.js` | `sendMakePvpRoom` | `onPvpReply`（仅失败） | 0:41 → `onPvpRooms`、0:23 → `onUserArea` |
| 54 | ENTER_PVP_ROOM | 决斗 | `1_54_ENTER_PVP_ROOM.js` | `sendEnterPvpRoom` | `onPvpReply`（成功带 `ready[8]`） | 0:41/0:43 → `onPvpSeats` |
| 55 | SET_PVP_SEAT_STATE | 决斗 | `1_55_SET_PVP_SEAT_STATE.js` | `sendSetPvpSeat` | `onPvpReply`（失败） | 0:43 |
| 56 | SET_PVP_READY_STATE | 决斗 | `1_56_SET_PVP_READY_STATE.js` | `sendSetPvpReady` | `onPvpReply` | 0:44 → `onPvpReady`、0:45 → `onPvpStart`、0:42 → `onPvpRoomState` |
| 57 | SET_PVP_TEAM_MODE | 决斗 | `1_57_SET_PVP_TEAM_MODE.js` | `sendSetPvpMode` | `onPvpReply` | 0:43 |
| 58 | DIE_PVP_CHARACTER | 决斗 | `1_58_DIE_PVP_CHARACTER.js` | `sendPvpDied` | `onPvpReply` | 0:46 → `onPvpDeath`、0:49 → `onPvpReportRequest` |
| 60 | END_PVP_RESULT | 决斗 | `1_60_END_PVP_RESULT.js` | `sendConfirmPvpResult` | `onPvpReply` | 0:44/0:43/0:42 |
| 61 | RES_PVP_RANK | 决斗 | `1_61_RES_PVP_RANK.js` | `sendPvpReport(scores[8], elapsedMs)` | `onPvpReply` | 0:47 → `onPvpResult`、0:48 → `onPvpRecord` |
| 63 | ADD_FRIEND | 社交 | `1_63_ADD_FRIEND.js` | `sendAddFriend` | `onFriendAddResult` | 0:54/0:55 → `onFriendStatus` |
| 64 | REMOVE_FRIEND | 社交 | `1_64_REMOVE_FRIEND.js` | `sendRemoveFriend` | `onFriendRemoveResult` | — |
| 70 | CALL_GUILD_MEMBERS | 公会 | `1_70_CALL_GUILD_MEMBERS.js` | `sendGuildMembers` | `onGuildMembers`（`cmd=70`，含续页识别） | 1:149 续页 |
| 71 | CALL_GUILD_CREATE_RIGHT | 公会 | `1_71_CALL_GUILD_CREATE_RIGHT.js` | `sendCreateGuild` | `onGuildSimpleResult(71,…)` | 0:71 → `onGuildCreated`、0:139/0:70 |
| 76 | CALL_GUILD_LEVEL_UP | 公会 | `1_76_CALL_GUILD_LEVEL_UP.js` | `sendGuildLevelUp` | `onGuildSimpleResult(76,…)` | — |
| 85 | BUY_PRIVATE_STORE_ITEM | 个人商店 | `1_85_BUY_PRIVATE_STORE_ITEM.js` | `sendBuyPrivateStore` | `onPrivateStoreBought` | 异步回包（可能迟） |
| 86 | ENTER_PRIVATE_STORE | 个人商店 | `1_86_ENTER_PRIVATE_STORE.js` | `sendEnterPrivateStore` | `onStoreBrowse` | — |
| 90 | COMPLETE_PRIVATE_STORE | 个人商店 | `1_90_COMPLETE_PRIVATE_STORE.js` | `sendCompletePrivateStore` | `onPrivateStoreActionResult(90,…)` | 0:81 → `onStoreTitle` |
| 101 | QUICK_JOIN_ROOM | 决斗 | `1_101_QUICK_JOIN_ROOM.js` | `sendQuickJoinPvp` | `onPvpReply(101,…)` | 0:41/0:43 |
| 128 | REGISTER_TO_BLACKLIST | 社交 | `1_128_REGISTER_TO_BLACKLIST.js` | `sendAddBlacklist` | `onBlacklistResult(128,…)` | 1:64 可能同时回 |
| 129 | DELETE_TO_BLACKLIST | 社交 | `1_129_DELETE_TO_BLACKLIST.js` | `sendRemoveBlacklist` | `onBlacklistResult(129,…)` | — |
| 130 | REQUEST_BLACKLIST | 社交 | `1_130_REQUEST_BLACKLIST.js` | `sendRequestBlacklist` | `onBlacklistList` | — |
| 131 | CHANGE_HOST | 组队 | `1_131_CHANGE_HOST.js` | `sendChangePartyHost` | `onPartyHostResult` | 0:26 → `onPartyHost` |
| 136 | SET_SUB_GUILD_MASTER | 公会 | `1_136_SET_SUB_GUILD_MASTER.js` | `sendSetGuildGrade` | `onGuildGradeResult` | 0:152 → `onGuildGradeChanged` |
| 150 | CALL_GUILD_ALL_MEMBERS | 公会 | `1_150_CALL_GUILD_ALL_MEMBERS.js` | `sendGuildAllMembers` | `onGuildMembers`（`cmd=150`） | 1:151 续页 |
| 161 | CALL_GUILD_INVITE | 公会 | `1_161_CALL_GUILD_INVITE.js` | `sendGuildInvite` | `onGuildSimpleResult(161,…)` | 0:159 → `onGuildInvite` |
| 162 | REPLY_GUILD_INVITE | 公会 | `1_162_REPLY_GUILD_INVITE.js` | `sendReplyGuildInvite(accept)` | `onGuildSimpleResult(162,…)`（拒绝不回包） | 0:160 → `onGuildInviteResult` |
| 163 | REQUEST_GUILD_SECEDE | 公会 | `1_163_REQUEST_GUILD_SECEDE.js` | `sendGuildSecede(name='')` | `onGuildSecedeResult` | 0:59 → `onGuildMemberLeft` |
| 165 | GUILD_MASTER_DELEGATE | 公会 | `1_165_GUILD_MASTER_DELEGATE.js` | `sendGuildDelegate` | `onGuildSimpleResult(165,…)` | 0:161 → `onGuildDelegated`、0:162 → `onYouAreGuildMaster` |
| 166 | CHECK_GUILD_NAME_DOUBLE | 公会 | `1_166_CHECK_GUILD_NAME_DOUBLE.js` | `sendCheckGuildName` | `onGuildCheckResult('name',…,…)` | — |
| 167 | CHECK_GUILD_ADDRESS_DOUBLE | 公会 | `1_167_CHECK_GUILD_ADDRESS_DOUBLE.js` | `sendCheckGuildAddress` | `onGuildCheckResult('address',…,…)` | — |
| 192 | AUCTION_ASK_AVERAGE_PRICE | 拍卖 | `1_192_AUCTION_ASK_AVERAGE_PRICE.js` | `sendAuctionAverage` | `onAuctionAverage` | — |
| 193 | AUCTION_REGIST_ITEM | 拍卖 | `1_193_AUCTION_REGIST_ITEM.js` | `sendAuctionRegist` | `onAuctionActionResult('regist',…,…)` | 0:14 |
| 194 | AUCTION_REGIST_CANCEL | 拍卖 | `1_194_AUCTION_REGIST_CANCEL.js` | `sendAuctionCancel` | `onAuctionActionResult('cancel',…,…)` | 0:14 |
| 195 | AUCTION_BIDDING | 拍卖 | `1_195_AUCTION_BIDDING.js` | `sendAuctionBid` | `onAuctionActionResult('bid',…,…)` | 0:14 |
| 196 | AUCTION_SEARCH_BY_ITEM_KEY | 拍卖 | `1_196_AUCTION_SEARCH_BY_ITEM_KEY.js` | `sendAuctionSearchByItem` | `onAuctionRows`（`kind:'search'`） | — |
| 198 | AUCTION_MY_REGISTED_ITEM_INFO | 拍卖 | `1_198_AUCTION_MY_REGISTED_ITEM_INFO.js` | `sendMyAuctions` | `onAuctionRows`（`kind:'mine'`） | 先领系统邮件副作用 |
| 199 | AUCTION_MY_BIDDING_INFO | 拍卖 | `1_199_AUCTION_MY_BIDDING_INFO.js` | `sendMyBids` | `onAuctionRows`（`kind:'bids'`） | 同上 |
| 286 | REQUEST_ITEM_LOCK | 物品 | `1_286_REQUEST_ITEM_LOCK.js` | `sendLockItem` | `onItemLockResult`（`cmd:286`） | 0:270 → `onItemLockList` |
| 287 | REQUEST_ITEM_UNLOCK | 物品 | `1_287_REQUEST_ITEM_UNLOCK.js` | `sendUnlockItem` | `onItemLockResult`（`cmd:287`，成功带 `unlockSeconds`） | 0:270 |

### 5.2 P1（54 项，编码器 + 必要回包/下行解码与回调；UI 由 t22 取舍）

| 号 | 名称 | 分组 | 脚本 | 发送方法 | 回包回调 / 下行 |
|---|---|---|---|---|---|
| 2 | SET_IP | 组队 | `1_2_SET_IP.js` | `sendSetIp(nat,inner,outer,port,mtu,extra)` | 无回包 |
| 29 | LOTTERY | 物品 | `1_29_LOTTERY.js` | `sendOpenLottery` | `onLotteryResult`（含 `deleteOnly` 兼容路径） |
| 32 | USE_ETC_ITEM | 物品 | `1_32_USE_ETC_ITEM.js` | `sendUseEtcItem` | `onEtcItemResult` |
| 50 | DROP_ITEM | 副本 | `1_50_DROP_ITEM.js` | `sendDropItemInDungeon` | `onDropItemResult`；0:40 → `onDropItem` |
| 51 | USE_EQUIP | 物品 | `1_51_USE_EQUIP.js` | `sendReportEquipWear` | `onEquipWearResult` |
| 62 | SET_PVP_MAP_INDEX | 决斗 | `1_62_SET_PVP_MAP_INDEX.js` | `sendSetPvpMap` | `onPvpReply` |
| 67 | BUY_CERASHOP_ITEM | 商业 | `1_67_BUY_CERASHOP_ITEM.js` | `sendBuyCashShop(entries)` | `onCashShopBuyResult`（多条逐条）；0:66 → `onCashShopStatus` |
| 77 | GUILD_INFO | 公会 | `1_77_GUILD_INFO.js` | `sendGuildInfo` | 无回包（服务端重发同步） |
| 79 | REQUEST_MEMBER_ENTER | 组队 | `1_79_REQUEST_MEMBER_ENTER.js` | `sendMentorRequest` | `onMentorRequestResult`；0:73 → `onMentorInvite` |
| 80 | REQUEST_MEMBER_ENTER_REPLY | 组队 | `1_80_REQUEST_MEMBER_ENTER_REPLY.js` | `sendReplyMentor(decision)` | `onMentorReplyResult`；0:74 → `onMentorResult` |
| 81 | MEMBER_SECEDE | 组队 | `1_81_MEMBER_SECEDE.js` | `sendSeverMentor` | `onMentorSecedeResult` |
| 82 | CALL_MEMBER_LIST | 社交 | `1_82_CALL_MEMBER_LIST.js` | `sendRequestMentorList` | `onMentorList`（`decodeMentorList`） |
| 84 | MOD_ITEM_ATTR | 强化 | `1_84_MOD_ITEM_ATTR.js` | `sendModItemAttr` | `onModItemAttrResult` |
| 87 | EXIT_PRIVATE_STORE | 个人商店 | `1_87_EXIT_PRIVATE_STORE.js` | `sendExitPrivateStore` | `onPrivateStoreActionResult(87,…)` |
| 88 | CREATE_PRIVATE_STORE | 个人商店 | `1_88_CREATE_PRIVATE_STORE.js` | `sendCreatePrivateStore` | `onPrivateStoreActionResult(88,…)` |
| 89 | REMOVE_PRIVATE_STORE | 个人商店 | `1_89_REMOVE_PRIVATE_STORE.js` | `sendRemovePrivateStore` | `onPrivateStoreActionResult(89,…)`；0:81 空标题 |
| 102 | COMPOUND_AVATAR | 时装 | `1_102_COMPOUND_AVATAR.js` | `sendCompoundAvatar` | `onAvatarCompoundResult` |
| 149 | CALL_GUILD_MEMBERS_NEXT | 公会 | `1_149_CALL_GUILD_MEMBERS_NEXT.js` | `sendGuildMembersNext` | `onGuildMembers`（`cmd=149, append=true`） |
| 151 | CALL_GUILD_ALL_MEMBERS_NEXT | 公会 | `1_151_CALL_GUILD_ALL_MEMBERS_NEXT.js` | `sendGuildAllMembersNext` | `onGuildMembers`（`cmd=151, append=true`） |
| 164 | NOTIFY_MESSAGE_TO_GUILD | 公会 | `1_164_NOTIFY_MESSAGE_TO_GUILD.js` | `sendGuildMessage` | `onGuildSimpleResult(164,…)`；0:153 → `onGuildMessage` |
| 168 | OPEN_GUILD_CREATE_WINDOW | 公会 | `1_168_OPEN_GUILD_CREATE_WINDOW.js` | `sendOpenGuildCreate` | 无回包 |
| 169 | DEATHTOWER_STAGE_COMMAND | 副本 | `1_169_DEATHTOWER_STAGE_COMMAND.js` | `sendTowerStage` | `onTowerStageResult`；0:154/155/156/157/158 → `onTowerInfo/Floor/Ranking/Reward/Eplp` |
| 170 | USE_BOOSTER_ITEM | 物品 | `1_170_USE_BOOSTER_ITEM.js` | `sendUseBooster` | `onBoosterResult` |
| 197 | AUCTION_SEARCH_BY_NO_ITEM_KEY | 拍卖 | `1_197_AUCTION_SEARCH_BY_NO_ITEM_KEY.js` | `sendAuctionSearchByCondition` | 回包号 **1:196** → `onAuctionRows('search')` |
| 204 | DUNGEON_EVENT_STORY_PAUSE | 副本 | `1_204_DUNGEON_EVENT_STORY_PAUSE.js` | `sendStoryPause` | 无回包；0:183 → `onStoryPause` |
| 210 | SAVE_GAME_OPTION_1 | 设置 | `1_210_SAVE_GAME_OPTION_1.js` | `sendSaveGameOptions(48B)` | 无回包；0:187 → `onGameOptions` |
| 214 | USE_AVATAR_EMBLEM | 时装 | `1_214_USE_AVATAR_EMBLEM.js` | `sendUseAvatarEmblem` | `onAvatarEmblemResult` |
| 215 | DISJOINT_AVATAR | 时装 | `1_215_DISJOINT_AVATAR.js` | `sendDisjointAvatar` | `onAvatarDisjointResult` |
| 218 | INVEST_ITEM_AMPLIFY_OPTION | 强化 | `1_218_INVEST_ITEM_AMPLIFY_OPTION.js` | `sendAmplifyItem` | `onAmplifyResult` |
| 219 | ADD_AVATAR_SOCKET | 时装 | `1_219_ADD_AVATAR_SOCKET.js` | `sendAddAvatarSocket` | `onAvatarSocketResult` |
| 220 | GET_FREE_COIN | 物品 | `1_220_GET_FREE_COIN.js` | `sendGetFreeCoin` | `onFreeCoinResult`；0:191 → `onFreeCoinEligibility` |
| 221 | MULTI_BOX_LOTTERY | 物品 | `1_221_MULTI_BOX_LOTTERY.js` | `sendOpenMultiBox` | `onMultiBoxResult` |
| 234 | USE_VENDING_MACHINE | 商业 | `1_234_USE_VENDING_MACHINE.js` | `sendUseVendingMachine` | `onVendingMachineResult` |
| 235 | SAVE_GAME_OPTION_2_CN | 设置 | `1_235_SAVE_KEY_BINDINGS_CN.js` | `sendSaveKeyBindings(bytes)` | 无回包（`@name` 是 `SAVE_GAME_OPTION_2_CN`，t8 称键位保存） |
| 253 | CREATE_DISJOINT_STORE | 副职业 | `1_253_CREATE_DISJOINT_STORE.js` | `sendCreateDisjointStore` | `onExpertSimpleResult(253,…)`；0:220 → `onDisjointStoreInfo` |
| 254 | REQUEST_DISJOINT_ITEM | 副职业 | `1_254_REQUEST_DISJOINT_ITEM.js` | `sendRequestDisjoint` | `onExpertDisjointResult` |
| 255 | REPAIR_DISJOINT_MACHINE | 副职业 | `1_255_REPAIR_DISJOINT_MACHINE.js` | `sendRepairDisjointMachine` | `onExpertManageResult(255,…)` |
| 257 | COMPOUND_ITEM_BY_EXPERT_JOB | 副职业 | `1_257_COMPOUND_ITEM_BY_EXPERT_JOB.js` | `sendExpertCompound` | `onExpertProduceResult` |
| 258 | GIVEUP_EXPERT_JOB | 副职业 | `1_258_GIVEUP_EXPERT_JOB.js` | `sendGiveupExpertJob` | `onExpertManageResult(258,…)`；0:219 → `onExpertInfo` |
| 259 | UPGRADE_DISJOINT_MACHINE | 副职业 | `1_259_UPGRADE_DISJOINT_MACHINE.js` | `sendUpgradeDisjointMachine` | `onExpertManageResult(259,…)` |
| 260 | ENTER_DISJOINT_STORE | 副职业 | `1_260_ENTER_DISJOINT_STORE.js` | `sendEnterDisjointStore` | `onExpertStoreEnter` |
| 261 | CLOSE_DISJOINT_STORE | 副职业 | `1_261_CLOSE_DISJOINT_STORE.js` | `sendCloseDisjointStore` | `onExpertSimpleResult(261,…)`；0:231 → `onDisjointStoreClosed` |
| 270 | LEARN_EXPERT_RECIPE | 副职业 | `1_270_LEARN_EXPERT_RECIPE.js` | `sendLearnExpertRecipe` | `onExpertLearnResult`；0:219、0:233 → `onSharedEffect` |
| 273 | CHANGE_EMOTION | 社交 | `1_273_CHANGE_EMOTION.js` | `sendChangeEmotion` | `onEmotionResult` |
| 274 | DIE_BLOOD_MONSTER | 副本 | `1_274_DIE_BLOOD_MONSTER.js` | `sendAltarDieMonsters` | 无回包 |
| 277 | BLOOD_ROUND_UI_PREPARE_FINISH | 副本 | `1_277_BLOOD_ROUND_UI_PREPARE_FINISH.js` | `sendAltarPrepareFinish` | 无回包；0:229 → `onAltarCountdown` |
| 288 | REQUEST_ITEM_UNLOCK_CANCEL | 物品 | `1_288_REQUEST_ITEM_UNLOCK_CANCEL.js` | `sendCancelUnlock` | `onItemLockResult(cmd:288,…)` |
| 290 | ENCHANT_BY_BEAD | 强化 | `1_290_ENCHANT_BY_BEAD.js` | `sendEnchantByBead` | `onBeadEnchantResult` |
| 296 | CHANGE_CHARAC_SLOT | 角色 | `1_296_CHANGE_CHARAC_SLOT.js` | `sendReorderCharacters` | 无回包 |
| 297 | A12_COMMAND_297 | 系统 | `1_297_LOADING_ACK.js` | `sendLoadingAck` | `onLoadingAck` |
| 298 | MAILBOX_SEND_MULTI | 邮件 | `1_298_MAILBOX_SEND_MULTI.js` | `sendMailMulti` | `onMailMultiResult` |
| 299 | QUERY_CHARAC_INFO_MAILBOX | 邮件 | `1_299_QUERY_CHARAC_INFO_MAILBOX.js` | `sendQueryMailRecipient` | `onMailRecipientResult` |
| 305 | SECRET_SHOP_BUY | 商业 | `1_305_SECRET_SHOP_BUY.js` | `sendSecretShopBuy` | `onSecretShopBuyResult`；0:283 → `onSecretShop` |
| 351 | CHANGE_SKILL_COMMAND | 技能 | `1_351_CHANGE_SKILL_COMMAND.js` | `sendChangeSkillCommand` | `onSkillCommandResult` |

### 5.3 P2 / 边界（12 项：只做命令常量/编码器、静默或边界标注；无 UI）

| 号 | 名称 | 分组 | 脚本 | 处理 |
|---|---|---|---|---|
| 39 | TELEMETRY_39 | 系统 | `1_39_TELEMETRY_39.js` | `sendTelemetry(39)`；服务端静默，无回包 |
| 41 | TELEMETRY_41 | 系统 | `1_41_TELEMETRY_41.js` | `sendTelemetry(41)`；同上 |
| 127 | A12_COMMAND_127 | 系统 | `1_127_A12_COMMAND_127.js` | `sendTelemetry(127)`；同上 |
| 133 | TELEMETRY_133 | 系统 | `1_133_TELEMETRY_133.js` | `sendTelemetry(133)`；同上 |
| 207 | CLIENT_STATISTICS | 系统 | `1_207_CLIENT_STATISTICS.js` | `sendTelemetry(207)`；同上 |
| 211 | SAVE_GAME_OPTION_2 | 设置 | `1_211_SAVE_GAME_OPTION_2.js` | `sendTelemetry211()`（A12 遥测，服务端直接忽略；不主动调用） |
| 59 | PVP_TIME_OUT | 决斗 | `1_59_PVP_TIME_OUT.js` | `sendPvpTimeout()`；不回包（服务端有计时兜底） |
| 68 | A12_CASH_BUTTON_PROBE | 商业 | `1_68_A12_CASH_BUTTON_PROBE.js` | `sendCashButtonProbe()`；回 `{1, u32, u32}` → `onCashButtonProbe` |
| 179 | TRY_ENCHANT | 副职业 | `1_179_TRY_ENCHANT.js` | `sendTryEnchant()`；**服务端未实现，固定回 `{0,17}`** → `onExpertEnchantResult(false,17)`（边界） |
| 227 | UDP_CHARACTERISTIC | 组队 | `1_227_UDP_CHARACTERISTIC.js` | `sendUdpCharacteristic()`；仅日志，无回包 |
| 241 | GIVE_GIFT_TO_NPC | NPC | `1_241_GIVE_GIFT_TO_NPC.js` | `sendGiveGift()`；`onNpcGiftResult`；0:208/0:209 → `onNpcFavor/onNpcMood`（服务端规则简化） |
| 65 | DEBUG_COMMAND | GM | `1_65_DEBUG_COMMAND.js` | `sendGmCommand(cmd, arg)`；`onGmCommandResult`；0:12 系统提示/`0:138` → `onGmQueryAccount`、0:252 → `onGmAuth` |

> 合计：P0 46 + P1 54 + P2 12 = **112**。`ids-coverage.test.ts` 断言 `PRIORITY_P0/P1/P2` 无重复且并集 = `scripts-ch12/channel` 的 157 个 id − 既有 45。

---

## 6. 下行通知（cls=0）缺口 66 项 + 5 表外号的解码与回调

`src/protocol/notify.ts` 解码 + `src/protocol/dispatch.ts:dispatchProtocolNotify` 分发；`A12Client.dispatch` 的 `switch (id)` 加 `default:` 转入（既有 28 个分支保留不动）。

| 组 | 号 → 回调 |
|---|---|
| 组队 | 0:3 `onPartySelectionState` · 0:7 `onPartyInvite`（type=0；type=1 走 `onTradeInvite`，t35 RV-01） · 0:8 `onPartyAccepted`（type=0；type=1 走 `onTradeAccepted`，t35 RV-02） · 0:9 `onPartyInfo` · 0:10 `onPartyKick` · 0:11 `onPartyIpInfo` · 0:26 `onPartyHost` |
| 交易 | 0:15 `onTradeOffer` · 0:16 `onTradeClose(code,reason)` · 0:17 `onTradeState` · 0:18 `onTradeDone` · 0:7 type=1 `onTradeInvite` · 0:8 type=1 `onTradeAccepted` |
| 决斗 | 0:41 `onPvpRooms` · 0:42 `onPvpRoomState` · 0:43 `onPvpSeats` · 0:44 `onPvpReady` · 0:45 `onPvpStart` · 0:46 `onPvpDeath` · 0:47 `onPvpResult` · 0:48 `onPvpRecord` · 0:49 `onPvpReportRequest` |
| 好友/社交 | 0:54/0:55 `onFriendStatus` · 0:56 `onFriendList` · 0:65 `onWhisper` · 0:130 `onMegaphone` |
| 师徒 | 0:73 `onMentorInvite` · 0:74 `onMentorResult` |
| 公会 | 0:59 `onGuildMemberLeft` · 0:70 `onGuildInfo` · 0:71 `onGuildCreated` · 0:139 `onGuildGrade` · 0:152 `onGuildGradeChanged` · 0:153 `onGuildMessage` · 0:159 `onGuildInvite` · 0:160 `onGuildInviteResult` · 0:161 `onGuildDelegated` · 0:162 `onYouAreGuildMaster` |
| 物品/状态 | 0:4 → 复用 `A12Callbacks.onStamina` · 0:270 `onItemLockList` |
| 副本/结算 | 0:34 `onPlayResult` · 0:40 `onDropItem` · 0:183 `onStoryPause` · 0:225 `onAltarStartMap`（**A12 下 0:225 是祭坛 START_MAP，不再是 ROOM_CLEAR_GATE**，见 t3） |
| 系统 | 0:176 `onComicCut` · 0:187 `onGameOptions` · 0:252 `onGmAuth` · 0:138 `onGmQueryAccount` · 0:191 `onFreeCoinEligibility` |
| 拍卖 | 0:197 `onAuctionServiceState` |
| 个人商店 | 0:82 `onStoreSold` · 0:83 `onStoreStock` |
| 商城/物品 | 0:66 `onCashShopStatus`（`u16 2` 会员 / `u16 7` 仓库扩容） · 0:219 `onExpertInfo` · 0:283 `onSecretShop` · 0:208 `onNpcFavor` · 0:209 `onNpcMood` |
| 塔 | 0:154 `onTowerInfo` · 0:155 `onTowerFloor` · 0:156 `onTowerRanking` · 0:157 `onTowerReward` · 0:158 `onTowerEplp` |
| 祭坛 | 0:222 `onAltarResult` · 0:223 `onAltarItems` · 0:224 `onAltarSpawn` · 0:227 `onAltarCrazy` · 0:229 `onAltarCountdown` |
| 表外补充（`EXTRA_S2C_IDS`） | 0:81 `onStoreTitle`（sendToArea 摊位标题/收摊） · 0:220 `onDisjointStoreInfo` · 0:226 `onAltarDungeonInfo`（`dungeon.js:1404` isAltar 时发） · 0:231 `onDisjointStoreClosed` · 0:233 `onSharedEffect` |

单测 `dispatch.test.ts` 覆盖全部组（66 号逐一有 case 断言：`dispatchProtocolNotify` 对 `MISSING_S2C_IDS` 全部返回 true）。

**交易邀请/接受（0:7 / 0:8）说明（t35 RV-01/02 已修复）**：`PartyInvite`/`PartyAccepted` 现均含 `type: number`，解码器保存 u8 `type` 并按真实布局读取：
- 0:7 type=1 交易（`trade.js:60`）：`u16 actor + u8 1 + u32 arg + u32 createdAt`（**11 字节**；`fatigueUsed`/`stamina` 置 0，`createdAt` 填 u32）；`dispatch` case 7 只触发 `onTradeInvite({actor, arg, createdAt})`，不再触发 `onPartyInvite`。
- 0:7 type=0 组队（`party.js:278`）：`u16 actor + u8 0 + u32 arg + u16 fatigueUsed + u16 stamina`（11 字节）→ `onPartyInvite`。
- 0:8 type=1 交易（`trade.js beginPeer`）：`u16 actor + u8 1 + u32 arg + u8 0 + u32 createdAt`（**12 字节**）→ `onTradeAccepted({actor, arg, createdAt})`；type=0 组队（`party.js:327`，7 字节 `u16+u8 0+u32 inviterActor`）→ `onPartyAccepted`。
- t22 `protocol-ui/state.ts` 的启发式（`stamina>100 || fatigueUsed>156`）已删除，改按 `inv.type`/协议层分派；0:8 type=1 设 `tradeAccepted` + `tradeOpen=true`，不再误报「队员已接受邀请」。
- 字节级回归：`notify.test.ts` 两体逐字节对拍（含 createdAt=0/1/65536 不被误判）、`dispatch.test.ts` 按 type 分派（只触发对应回调）、t26 独立脚本 `checks.I` 已确认 `tradeInvite.firedCbs=['onTradeInvite']`、`tradeAccepted.firedCbs=['onTradeAccepted']`。

---

## 7. 验证记录（命令 / 退出码 / 摘要）

在 `F:\Project\IdeaProject\dnf-60-server\web-client` 执行：

| 命令 | 退出码 | 结果 |
|---|---|---|
| `npx tsc --noEmit` | 0 | 无错误（全仓含 data-pvf 等其它线） |
| `npm run build` | 0 | vite 6.4.6，28 modules，产出 `index-DRkQJnQZ.js` 458.89 kB / `pvfWorker-CEZj4cPo.js` 58.08 kB / `index-CoKsg9pB.css` 5.04 kB / `index.html` 5.06 kB（约 1.03s；esbuild 无警告，已移除重复的 `case 59`） |
| `npm run test:wasm` | 0 | 4 文件 900 帧 0 diff（`01_move_dash_turn` 240、`02_jump_air` 180、`03_combo_buffer_cancel` 180、`04_hit_hitstop_juggle` 300；100% bit-exact vs native） |
| `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test "tests-protocol/*.test.ts"` | 0 | **52 tests / 52 pass / 0 fail**（ids-coverage 7、encode 12、notify 8、dispatch 16、client-transport 9） |
| `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test tests-protocol/notify.test.ts`（单文件复跑） | 0 | 8 / 8 |
| `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test tests-protocol/encode.test.ts` | 0 | 12 / 12 |
| `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test tests-protocol/dispatch.test.ts` | 0 | 16 / 16 |
| `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test tests-protocol/client-transport.test.ts` | 0 | 9 / 9 |
| `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test tests-protocol/ids-coverage.test.ts` | 0 | 7 / 7 |

**t35 修复轮复验（repair-round-2，RV-01～RV-08）**：

| 命令 | 退出码 | 结果 |
|---|---|---|
| `npx tsc --noEmit` | 0 | 无错误（全仓） |
| `npm run build` | 0 | vite 6.4.6，31 modules；`dist/assets/index-DbdAXJfS.js` 477.95 kB、`pvfWorker-CbkANNv1.js` 58.33 kB、`index-CoKsg9pB.css` 5.04 kB、`dist/index.html` 5.06 kB（约 2.06s；构建产物已从备份恢复，未留改动） |
| `npm run test:wasm` | 0 | 4 文件 900 帧 0 diff（100% bit-exact vs native） |
| `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test "tests-protocol/*.test.ts"` | 0 | **61 tests / 61 pass / 0 fail**（ids-coverage 7、encode 16、notify 10、dispatch 19、client-transport 9；较 t21 的 52 增加 9 条：RV-01/02 两体 4 条、1:234 两段 1 条、1:49 逐档/对拍/注入 3 条+parse 1 条） |
| `node --experimental-transform-types --import ./tests-protocol-ui/ts-resolve-hook.mjs --test "tests-protocol-ui/*.test.ts"` | 0 | 19 tests / 19 pass / 0 fail（更新为按 `onTradeInvite`/`onTradeAccepted` 与 `type` 判定） |
| `node --experimental-transform-types --import ./scripts/protocol/ts-resolve-hook.mjs scripts/protocol/verify-protocol.mjs --out <临时文件>`（t26 独立脚本，未覆盖其证据） | 0 | `SUMMARY ids=157/112 notSent=0 replyNotTrue=0 notifyNotTrue=0 declaredNotTriggered=4 highFindings=0`；`checks.I.tradeInvite.firedCbs=['onTradeInvite']`、`tradeInvite.decoded={actor:1234,arg:42,createdAt:1790000000}`、`tradeAccepted.firedCbs=['onTradeAccepted']`、`J`（1:49 55→0x37、8000+85→0x5F）全 pass、`J2.dispatchHandled=true`、`J2.changesFirstLen=25`（=serverWriteRowBytes）、`declaredNotTriggered` 仅剩 `onPlayResultAck/onGetItemResult/onMoveMapResult/onStartGameResult`（a12Client 既有分支，属正常） |

> 独立脚本残留说明：`t26` 的 `checks.J2.leftoverAfterClientReadingOneRow=1` 来自脚本自身第 367-372 行对旧读法（`rd.bytes(24)`）的静态模拟（`clientReadsPerRow: 25` 为脚本硬编码），并非产品行为；产品 `dispatch case 234` 现按 `remaining()>=26` + `r.bytes(25)` 读取，`dispatch.test.ts` 两段变化项用例断言每段 25 字节且 reader 剩余 0。脚本仍据该静态字段产出 `F-PROTO-234-ROW-SIZE`（medium，非 high，exit 0）；按「独立验证不可篡改」原则，t35 未改 t26 脚本，建议 t26 所有者把 J2 改为读取产品 `changes` 长度/用两段样本验证无剩余。

**注（dist）**：`npm run build` 按 t20/后续会重建 `web-client/dist`（哈希随源码变），t21 不改 dist（不在写范围）；dist 重建与 tracked 行尾核对归 t20（t9 基线 §9）。

### 7.1 单测覆盖的契约点

- **命令表一致性**：`C2S` 157 个名称/号 vs `scripts-ch12/channel/*.js` 的 `@id/@name`；`EXISTING_C2S_IDS` vs a12Client.ts 的 `sendCmd\(` 45 个；缺口 112 = 157−45；分组计数（公会16/组队11/决斗11/副职业10/物品10/拍卖8/社交8/个人商店6/系统6/副本5/时装4/商业4/强化3/设置3/邮件2/各 1）；`S2C` 缺口 66 唯一。
- **编码器**：逐组期望字节（LE、长度前缀、GBK 长度、固定宽度姓名、u64 低/高位、66 字节决斗上报的 `[22..53]` 与 `[58..61]` 偏移、67 多件结构、102 的 22 字节、132/160/48 字节设置长度校验依据等）。
- **解码器**：逐组 writer 顺序（含空位判定 `actor=0xFFFF/flag=0xFF`、模式 0/1/3 的队伍信息、拍卖三种行、公会分页 append、塔排行 6 条与空记录等价性、祭坛 15 字节怪行、0:225 START_MAP 9 字段）。
- **分发**：0:x 通知到回调、1:x 回包成功/失败码分支、`{0,err}` 通用与特殊（54 ready[8]、11 接受/拒绝、63/64/128/129、136/163/166/167、67 多条、102/214/215、257/258/259、241、65、299 等）。
- **transport**：13 字节头（cls/id/total/crc/seq）、A12 密钥二进制相等与 `core.aesEncrypt` 调用、`encodeCommand` 加密失败返回 null、`decodeBody` 0x78 9C/DA 走 zlib、失败回退；`createTransportForProfile('ch5')` 抛错；`A12Client` 注入 transport 后 `sendCmd` 走其 `encodeCommand`。
- **A12Client 集成**：字段漂移 3 项 + 交互缺口 4 项（1:15/1:21/1:46/1:48）+ 新回调经默认分支触发 + 既有回调（0:136 `onUnlockInput`）不受影响。

---

## 8. 未完成项 / 边界与后续（不改 Java）

1. **P0 之外的协议 UI**：t21 只交付客户端层（编解码/发送/分发/回调）；组队面板、公会窗口、拍卖行、摊位、决斗房等渲染与交互由 **t22** `src/protocol-ui/**` 实现并挂到 `main.ts`（t20）。未界面化的 P1/P2 在 t22 文档列明。
2. **1:179 TRY_ENCHANT 服务端未实现**：`1_179_TRY_ENCHANT.js` 固定 `{0,17}`；Web 端编码器/回调齐备但无成功路径（t8 §7 边界表）。
3. **1:2 SET_IP / P2P**：Web 端经本机 WebSocket↔TCP 桥，外网 IP 无法等于真实来源地址；`encodeSetIp` 已提供但正常 UI 不应调用；无 UDP（P2P 地址交换只解码 `onPartyIpInfo` 供显示/调试）。
4. **交易 type 1 的 0:7/0:8（t35 RV-01/02 已修复）**：`PartyInvite`/`PartyAccepted` 已增 `type: number` 与 `createdAt?`/`arg?`，`dispatch` 按 `type` 分派组队/交易回调；t22 启发式已删除。`onReorderCharactersResult` 声明已按 t35 RV-04 删除（1:296 服务端无回包，`dispatch` case 296 仅 `return true`）：角色排序由 UI 本地乐观更新，不设结果回调。
5. **40 项「已覆盖但无回包分支」的既有命令**（1:72/73/75/142 等）不在 t8 §5 必修列表，未改；1:74、0:35、0:2、1:4、1:17 等的「一致项」按 t8 保留原解析。
6. **ch5/A5**：A12 transport 拆分为 `transports/a12.ts` 并支持注入（单测验证注入路径）；ch5 的 cmdKey/包壳/帧头由 t24 实现（`createTransportForProfile` 对 `ch5` 显式抛错，不会用 A12 密钥冒充），t20 在启动时按版本 profile 选 transport 并传入 `new A12Client(core, gatewayBase, transport)`。
7. **`package.json` 的 test 脚本**：按 t11 §4.5 归 t20 统一添加（t21 未改 `package.json`）；t20 可加入：
   `"test:protocol": "node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test \"tests-protocol/*.test.ts\""`。
8. **真实浏览器端到端**：t21 只做无浏览器单测 + tsc/build/test:wasm；浏览器实测（登录→城镇→协议面板）由 t18/t20/t26/t31 执行。本层在浏览器与 Node 均无 DOM 依赖（仅依赖 `DnfCoreWasm` 加密原语在 transport 层，测试用假 core）。
9. **0:34 的 `onPlayResult` 与既有 `onDungeonClearReward`(0:35) 并存**：0:34 的独立 7 字节通知是 t8 §4 新增解码；main.ts 的 `onDungeonClearReward` 未改，t20 可把 `onPlayResult` 接给结算 UI。
10. **0:53 兼容分支**：除 ch12 标准 5 字节外保留旧 4 字节回退（`remaining()>=4`），避免其它版本/测试夹具回归；ch12 走标准路径。

---

## 9. 变更文件清单（t21 写范围 + t35 修复轮）

- 新增：`web-client/src/protocol/codec.ts`、`ids.ts`、`types.ts`、`callbacks.ts`、`notify.ts`、`dispatch.ts`、`encode.ts`、`commands.ts`、`transport.ts`、`index.ts`、`transports/a12.ts`
- 新增：`web-client/tests-protocol/ts-resolve-hook.mjs`、`ids-coverage.test.ts`、`encode.test.ts`、`notify.test.ts`、`dispatch.test.ts`、`client-transport.test.ts`
- 修改：`web-client/src/a12Client.ts`（头部导入/导出、`A12Callbacks extends ProtocolCallbacks`、`transport` 注入与 `protocol` 门面、`sendCmd`/`drainFrames` 走 transport、`dispatch` 兜底、§4 漂移修复与 1:46/1:48/1:49 分支、1:15 `onStartGameResult`、1:21 去 Cera 分支）
- 新增：`docs/impl/protocol-layer.md`（本文件）
- 未改：`main.ts`、`dungeonEngine.ts`、`input.ts`、`types.ts`、`pvf*.ts`、`core/**`、`public/wasm/**`、`src/main/java/**`、`package.json`、`tsconfig.json`、`web-client/dist/**`（由 `npm run build` 自动重写，归 t20 统一处理）

**t35（repair-round-2，RV-01～RV-08）**：

- 新增：`web-client/src/protocol/rankConfig.ts`（1:49 评分映射配置层：`parseA12RankConfig`/`setPlayResultRankConfig`/`getPlayResultRankGrades`/`resetPlayResultRankConfig`/`buildA12PlayResult`）
- 修改：`web-client/src/protocol/types.ts`（`PartyInvite`/`PartyAccepted` 增 `type`、`createdAt?`、`arg?`；`PartyAccepted.inviterActor` 语义注明）
- 修改：`web-client/src/protocol/notify.ts`（`decodePartyInvite`/`decodePartyAccepted` 按 type 分支：0:7 交易 11 字节、0:8 交易 12 字节）
- 修改：`web-client/src/protocol/dispatch.ts`（case 7/8 按 type 分派 onPartyInvite/onTradeInvite 与 onPartyAccepted/onTradeAccepted；case 234 `remaining()>=26` + `u8()` + `bytes(25)`）
- 修改：`web-client/src/protocol/callbacks.ts`（`onTradeInvite`/`onTradeAccepted` 改用 `TradeInvite`/`TradeAccepted`；删除永不触发的 `onReorderCharactersResult`；`onStartGameResult(code: number)`）
- 修改：`web-client/src/protocol/encode.ts`（`encodePlayResult` 改从 `rankConfig` 取值映射，不再硬编码 99/97/95/…）
- 修改：`web-client/src/protocol/index.ts`（导出 `rankConfig` API 供 t20/PVF 接线）
- 修改：`web-client/src/a12Client.ts`（1:15 丢弃恒 0 首字节、按第二字节 `code` 调 `onStartGameResult(code)`）
- 修改：`web-client/src/protocol-ui/state.ts`（删除启发式，`onPartyInvite` 改按 `inv.type`；`onTradeInvite`/`onTradeAccepted` 处理 createdAt 与 tradeOpen）
- 修改：`web-client/tests-protocol/{notify,dispatch,encode,client-transport}.test.ts`（0:7/0:8 两体、1:234 两段、1:15 新语义、1:49 逐档/对拍/注入/回退）
- 修改：`web-client/tests-protocol-ui/{ui-mount,ui-actions}.test.ts`（启发式用例改为 type/onTradeInvite 语义）
- 修改：`docs/impl/protocol-layer.md`（本文件 §2/§4/§6/§7/§8/§9）、`docs/impl/protocol-ui.md`（删除启发式表述、§6/§7/§8 同步）、`docs/reverse/protocol-boundary.md`（1:234 26 字节/项、0:225 祭坛 START_MAP、1:102 durability、塔 157/158 回调名、0:208/0:209 回调名、1:192 无失败分支、0:7/0:8 两体）
- 未改（t35 同范围）：`main.ts`、`dungeonEngine.ts`、`input.ts`、`types.ts`、`pvf*.ts`、`core/**`、`public-wasm/**`、`src/main/java/**`、`package.json`、`tsconfig.json`、`scripts/protocol/verify-protocol.mjs`（t26 独立验证脚本，不篡改）；`web-client/dist` 已恢复为构建前（其他线）状态
