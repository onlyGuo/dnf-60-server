# t26 独立验证：逐项覆盖矩阵（由脚本生成，勿手改）

- 生成时间：2026-12-31T20:38:07.411Z
- 数据来源：`docs/verify/protocol/evidence/protocol-independent.json`（`web-client/scripts/protocol/verify-protocol.mjs` 生成）
- 被测提交：`c25029db41a1289398e826f2bc0520da66a00f74`（工作区未提交快照；测试时间 2027-01-01 03:29–03:50 +08:00）
- 口径：id/名称/组来自 `src/main/resources/scripts-ch12/channel/1_*.js`；优先级来自 `docs/reverse/protocol-boundary.md`（t8）并已与 `src/protocol/ids.ts` 三方对齐；"回包分发"= `dispatchProtocolReply` 以空体调用返回 true；"UI"= t22 `actions.ts` 直接 `p.sendXxx` 调用（actions）或 `state.ts` 回调链（state-auto）。

## 1. 汇总

| 检查 | 结果 |
|---|---|
| 服务端命令脚本 | 157 个，唯一 id 157 个 |
| C2S 常量表 | 157 个，与脚本 id 集合一致=true，名称不一致=0 |
| 既有 45 项 | a12Client sendCmd 提取 45 个，与 EXISTING_C2S_IDS 一致=true |
| 112 缺口 | 提取 112，t8 文档 112，一致=true；P0 46/P1 54/P2 12 与 t8 一致=true；分组不一致=0 |
| 发送门面 | 方法 108 个，覆盖缺口 112/112，未覆盖 0（遥测 39/41/127/133/207 由 sendTelemetry 动态发号=true） |
| 回包分发（1:x） | 112 项登记且空体调用返回 true=112，抛异常=0，isProtocolReplyId 全 true=true |
| 下行通知（0:x） | t8 表 66 项（59 行），实现 MISSING_S2C_IDS 66 项，集合一致=true；动态全零体返回 true=66，抛异常=0 |
| 表外补充下行 | 81, 220, 226, 231, 233 |
| 声明回调 | 138 个；dispatch 触发 134 个；declaredNotTriggered=4（其中 a12Client 触发 4 个既有修复，仅  永不触发） |
| t8 建议回调覆盖（动态） | 66 项中 66 项按名称命中；4 项为命名差异（非缺口，见 §4） |
| UI P0 覆盖 | 44/46（actions 直接 43 + state 自动链 71）；未覆盖：3,18 |
| UI 全部 | actions 调用 70 个方法 → 70 个命令 id；state 自动链 1 个（71）；合计 71 个缺口 id 有 UI 入口；P1 覆盖 25/54、P2 覆盖 2/12 |
| t22 挂载 | state 包装回调 79 个，均有声明=true；main.ts 是否引用 protocol-ui=false（尚未接线） |

## 2. 按组统计（112 项）

| 组 | P0 | P1 | P2 | 合计 | 有发送方法 | 有回包分发 | 有 UI（actions/state） |
|---|---|---|---|---|---|---|---|
| 组队 | 6 | 4 | 1 | 11 | 11 | 11 | 9 |
| 账号 | 1 | 0 | 0 | 1 | 1 | 1 | 0 |
| 物品 | 3 | 7 | 0 | 10 | 10 | 10 | 3 |
| 社交 | 6 | 2 | 0 | 8 | 8 | 8 | 8 |
| 系统 | 0 | 1 | 5 | 6 | 6 | 6 | 0 |
| 副本 | 0 | 5 | 0 | 5 | 5 | 5 | 0 |
| 决斗 | 9 | 1 | 1 | 11 | 11 | 11 | 11 |
| GM | 0 | 0 | 1 | 1 | 1 | 1 | 0 |
| 商业 | 0 | 3 | 1 | 4 | 4 | 4 | 0 |
| 公会 | 11 | 5 | 0 | 16 | 16 | 16 | 16 |
| 强化 | 0 | 3 | 0 | 3 | 3 | 3 | 0 |
| 个人商店 | 3 | 3 | 0 | 6 | 6 | 6 | 6 |
| 时装 | 0 | 4 | 0 | 4 | 4 | 4 | 0 |
| 副职业 | 0 | 9 | 1 | 10 | 10 | 10 | 10 |
| 拍卖 | 7 | 1 | 0 | 8 | 8 | 8 | 8 |
| 设置 | 0 | 2 | 1 | 3 | 3 | 3 | 0 |
| NPC | 0 | 0 | 1 | 1 | 1 | 1 | 0 |
| 角色 | 0 | 1 | 0 | 1 | 1 | 1 | 0 |
| 邮件 | 0 | 2 | 0 | 2 | 2 | 2 | 0 |
| 技能 | 0 | 1 | 0 | 1 | 1 | 1 | 0 |

## 3. 112 项补齐命令逐项覆盖

| 号 | 名称 | 组 | 优先级 | 脚本 | 发送门面 | 编码器 | 回包分发 | UI |
|---|---|---|---|---|---|---|---|---|
| 2 | SET_IP | 组队 | P1 | `1_2_SET_IP.js` | sendSetIp | encodeSetIp | ✓ | — |
| 3 | EXIT | 账号 | P0 | `1_3_EXIT.js` | sendExitGame | encodeExit | ✓ | — |
| 10 | REQ_PEER | 组队 | P0 | `1_10_REQ_PEER.js` | sendReqPeer | encodeReqPeer | ✓ | actions |
| 11 | RES_PEER | 组队 | P0 | `1_11_RES_PEER.js` | sendResPeer | encodeResPeer | ✓ | actions |
| 12 | SET_PARTY_INFO | 组队 | P0 | `1_12_SET_PARTY_INFO.js` | sendSetPartyInfo | encodeSetPartyInfo | ✓ | actions |
| 13 | LEAVE_PARTY | 组队 | P0 | `1_13_LEAVE_PARTY.js` | sendLeaveParty | encodeLeaveParty | ✓ | actions |
| 14 | WALKOUT_PARTY | 组队 | P0 | `1_14_WALKOUT_PARTY.js` | sendKickParty | encodeWalkoutParty | ✓ | actions |
| 18 | DELETE_ITEM | 物品 | P0 | `1_18_DELETE_ITEM.js` | sendDeleteItems | encodeDeleteItems | ✓ | — |
| 26 | SET_TRADE_STATE | 社交 | P0 | `1_26_SET_TRADE_STATE.js` | sendSetTradeState | encodeSetTradeState | ✓ | actions |
| 29 | LOTTERY | 物品 | P1 | `1_29_LOTTERY.js` | sendOpenLottery | encodeLottery | ✓ | — |
| 32 | USE_ETC_ITEM | 物品 | P1 | `1_32_USE_ETC_ITEM.js` | sendUseEtcItem | encodeUseEtcItem | ✓ | — |
| 39 | TELEMETRY_39 | 系统 | P2 | `1_39_TELEMETRY_39.js` | sendTelemetry | encodeTelemetry | ✓ | — |
| 41 | TELEMETRY_41 | 系统 | P2 | `1_41_TELEMETRY_41.js` | sendTelemetry | encodeTelemetry | ✓ | — |
| 50 | DROP_ITEM | 副本 | P1 | `1_50_DROP_ITEM.js` | sendDropItemInDungeon | encodeDropItemInDungeon | ✓ | — |
| 51 | USE_EQUIP | 物品 | P1 | `1_51_USE_EQUIP.js` | sendReportEquipWear | encodeReportEquipWear | ✓ | — |
| 53 | MAKE_PVP_ROOM | 决斗 | P0 | `1_53_MAKE_PVP_ROOM.js` | sendMakePvpRoom | encodeMakePvpRoom | ✓ | actions |
| 54 | ENTER_PVP_ROOM | 决斗 | P0 | `1_54_ENTER_PVP_ROOM.js` | sendEnterPvpRoom | encodeEnterPvpRoom | ✓ | actions |
| 55 | SET_PVP_SEAT_STATE | 决斗 | P0 | `1_55_SET_PVP_SEAT_STATE.js` | sendSetPvpSeat | encodeSetPvpSeat | ✓ | actions |
| 56 | SET_PVP_READY_STATE | 决斗 | P0 | `1_56_SET_PVP_READY_STATE.js` | sendSetPvpReady | encodeSetPvpReady | ✓ | actions |
| 57 | SET_PVP_TEAM_MODE | 决斗 | P0 | `1_57_SET_PVP_TEAM_MODE.js` | sendSetPvpMode | encodeSetPvpMode | ✓ | actions |
| 58 | DIE_PVP_CHARACTER | 决斗 | P0 | `1_58_DIE_PVP_CHARACTER.js` | sendPvpDied | encodePvpDied | ✓ | actions |
| 59 | PVP_TIME_OUT | 决斗 | P2 | `1_59_PVP_TIME_OUT.js` | sendPvpTimeout | encodePvpTimeout | ✓ | actions |
| 60 | END_PVP_RESULT | 决斗 | P0 | `1_60_END_PVP_RESULT.js` | sendConfirmPvpResult | encodePvpEndResult | ✓ | actions |
| 61 | RES_PVP_RANK | 决斗 | P0 | `1_61_RES_PVP_RANK.js` | sendPvpReport | encodePvpReport | ✓ | actions |
| 62 | SET_PVP_MAP_INDEX | 决斗 | P1 | `1_62_SET_PVP_MAP_INDEX.js` | sendSetPvpMap | encodeSetPvpMap | ✓ | actions |
| 63 | ADD_FRIEND | 社交 | P0 | `1_63_ADD_FRIEND.js` | sendAddFriend | encodeNameCmd | ✓ | actions |
| 64 | REMOVE_FRIEND | 社交 | P0 | `1_64_REMOVE_FRIEND.js` | sendRemoveFriend | encodeNameCmd | ✓ | actions |
| 65 | DEBUG_COMMAND | GM | P2 | `1_65_DEBUG_COMMAND.js` | sendGmCommand | encodeGmCommand | ✓ | — |
| 67 | BUY_CERASHOP_ITEM | 商业 | P1 | `1_67_BUY_CERASHOP_ITEM.js` | sendBuyCashShop | encodeBuyCashShop | ✓ | — |
| 68 | A12_CASH_BUTTON_PROBE | 商业 | P2 | `1_68_A12_CASH_BUTTON_PROBE.js` | sendCashButtonProbe | encodeCashButtonProbe | ✓ | — |
| 70 | CALL_GUILD_MEMBERS | 公会 | P0 | `1_70_CALL_GUILD_MEMBERS.js` | sendGuildMembers | encodeEmpty | ✓ | actions |
| 71 | CALL_GUILD_CREATE_RIGHT | 公会 | P0 | `1_71_CALL_GUILD_CREATE_RIGHT.js` | sendCreateGuild | encodeEmpty | ✓ | state-auto（71 查重通过后自动） |
| 76 | CALL_GUILD_LEVEL_UP | 公会 | P0 | `1_76_CALL_GUILD_LEVEL_UP.js` | sendGuildLevelUp | encodeEmpty | ✓ | actions |
| 77 | GUILD_INFO | 公会 | P1 | `1_77_GUILD_INFO.js` | sendGuildInfo | encodeEmpty | ✓ | actions |
| 79 | REQUEST_MEMBER_ENTER | 组队 | P1 | `1_79_REQUEST_MEMBER_ENTER.js` | sendMentorRequest | encodeMentorRequest | ✓ | actions |
| 80 | REQUEST_MEMBER_ENTER_REPLY | 组队 | P1 | `1_80_REQUEST_MEMBER_ENTER_REPLY.js` | sendReplyMentor | encodeMentorReply | ✓ | actions |
| 81 | MEMBER_SECEDE | 组队 | P1 | `1_81_MEMBER_SECEDE.js` | sendSeverMentor | encodeMentorSecede | ✓ | actions |
| 82 | CALL_MEMBER_LIST | 社交 | P1 | `1_82_CALL_MEMBER_LIST.js` | sendRequestMentorList | encodeMentorList | ✓ | actions |
| 84 | MOD_ITEM_ATTR | 强化 | P1 | `1_84_MOD_ITEM_ATTR.js` | sendModItemAttr | encodeModItemAttr | ✓ | — |
| 85 | BUY_PRIVATE_STORE_ITEM | 个人商店 | P0 | `1_85_BUY_PRIVATE_STORE_ITEM.js` | sendBuyPrivateStore | encodePrivateStoreBuy | ✓ | actions |
| 86 | ENTER_PRIVATE_STORE | 个人商店 | P0 | `1_86_ENTER_PRIVATE_STORE.js` | sendEnterPrivateStore | encodePrivateStoreEnter | ✓ | actions |
| 87 | EXIT_PRIVATE_STORE | 个人商店 | P1 | `1_87_EXIT_PRIVATE_STORE.js` | sendExitPrivateStore | encodePrivateStoreEmpty | ✓ | actions |
| 88 | CREATE_PRIVATE_STORE | 个人商店 | P1 | `1_88_CREATE_PRIVATE_STORE.js` | sendCreatePrivateStore | encodePrivateStoreEmpty | ✓ | actions |
| 89 | REMOVE_PRIVATE_STORE | 个人商店 | P1 | `1_89_REMOVE_PRIVATE_STORE.js` | sendRemovePrivateStore | encodePrivateStoreEmpty | ✓ | actions |
| 90 | COMPLETE_PRIVATE_STORE | 个人商店 | P0 | `1_90_COMPLETE_PRIVATE_STORE.js` | sendCompletePrivateStore | encodePrivateStoreComplete | ✓ | actions |
| 101 | QUICK_JOIN_ROOM | 决斗 | P0 | `1_101_QUICK_JOIN_ROOM.js` | sendQuickJoinPvp | encodeQuickJoin | ✓ | actions |
| 102 | COMPOUND_AVATAR | 时装 | P1 | `1_102_COMPOUND_AVATAR.js` | sendCompoundAvatar | encodeCompoundAvatar | ✓ | — |
| 127 | A12_COMMAND_127 | 系统 | P2 | `1_127_A12_COMMAND_127.js` | sendTelemetry | encodeTelemetry | ✓ | — |
| 128 | REGISTER_TO_BLACKLIST | 社交 | P0 | `1_128_REGISTER_TO_BLACKLIST.js` | sendAddBlacklist | encodeNameCmd | ✓ | actions |
| 129 | DELETE_TO_BLACKLIST | 社交 | P0 | `1_129_DELETE_TO_BLACKLIST.js` | sendRemoveBlacklist | encodeNameCmd | ✓ | actions |
| 130 | REQUEST_BLACKLIST | 社交 | P0 | `1_130_REQUEST_BLACKLIST.js` | sendRequestBlacklist | encodeRequestBlacklist | ✓ | actions |
| 131 | CHANGE_HOST | 组队 | P0 | `1_131_CHANGE_HOST.js` | sendChangePartyHost | encodeChangeHost | ✓ | actions |
| 133 | TELEMETRY_133 | 系统 | P2 | `1_133_TELEMETRY_133.js` | sendTelemetry | encodeTelemetry | ✓ | — |
| 136 | SET_SUB_GUILD_MASTER | 公会 | P0 | `1_136_SET_SUB_GUILD_MASTER.js` | sendSetGuildGrade | encodeSetGuildGrade | ✓ | actions |
| 149 | CALL_GUILD_MEMBERS_NEXT | 公会 | P1 | `1_149_CALL_GUILD_MEMBERS_NEXT.js` | sendGuildMembersNext | encodeEmpty | ✓ | actions |
| 150 | CALL_GUILD_ALL_MEMBERS | 公会 | P0 | `1_150_CALL_GUILD_ALL_MEMBERS.js` | sendGuildAllMembers | encodeEmpty | ✓ | actions |
| 151 | CALL_GUILD_ALL_MEMBERS_NEXT | 公会 | P1 | `1_151_CALL_GUILD_ALL_MEMBERS_NEXT.js` | sendGuildAllMembersNext | encodeEmpty | ✓ | actions |
| 161 | CALL_GUILD_INVITE | 公会 | P0 | `1_161_CALL_GUILD_INVITE.js` | sendGuildInvite | encodeGuildInvite | ✓ | actions |
| 162 | REPLY_GUILD_INVITE | 公会 | P0 | `1_162_REPLY_GUILD_INVITE.js` | sendReplyGuildInvite | encodeReplyGuildInvite | ✓ | actions |
| 163 | REQUEST_GUILD_SECEDE | 公会 | P0 | `1_163_REQUEST_GUILD_SECEDE.js` | sendGuildSecede | encodeGuildSecede | ✓ | actions |
| 164 | NOTIFY_MESSAGE_TO_GUILD | 公会 | P1 | `1_164_NOTIFY_MESSAGE_TO_GUILD.js` | sendGuildMessage | encodeGuildMessage | ✓ | actions |
| 165 | GUILD_MASTER_DELEGATE | 公会 | P0 | `1_165_GUILD_MASTER_DELEGATE.js` | sendGuildDelegate | encodeGuildDelegate | ✓ | actions |
| 166 | CHECK_GUILD_NAME_DOUBLE | 公会 | P0 | `1_166_CHECK_GUILD_NAME_DOUBLE.js` | sendCheckGuildName | encodeCheckGuildName | ✓ | actions |
| 167 | CHECK_GUILD_ADDRESS_DOUBLE | 公会 | P0 | `1_167_CHECK_GUILD_ADDRESS_DOUBLE.js` | sendCheckGuildAddress | encodeCheckGuildAddress | ✓ | actions |
| 168 | OPEN_GUILD_CREATE_WINDOW | 公会 | P1 | `1_168_OPEN_GUILD_CREATE_WINDOW.js` | sendOpenGuildCreate | encodeEmpty | ✓ | actions |
| 169 | DEATHTOWER_STAGE_COMMAND | 副本 | P1 | `1_169_DEATHTOWER_STAGE_COMMAND.js` | sendTowerStage | encodeTowerStage | ✓ | — |
| 170 | USE_BOOSTER_ITEM | 物品 | P1 | `1_170_USE_BOOSTER_ITEM.js` | sendUseBooster | encodeUseBooster | ✓ | — |
| 179 | TRY_ENCHANT | 副职业 | P2 | `1_179_TRY_ENCHANT.js` | sendTryEnchant | encodeTryEnchant | ✓ | actions |
| 192 | AUCTION_ASK_AVERAGE_PRICE | 拍卖 | P0 | `1_192_AUCTION_ASK_AVERAGE_PRICE.js` | sendAuctionAverage | encodeAuctionAverage | ✓ | actions |
| 193 | AUCTION_REGIST_ITEM | 拍卖 | P0 | `1_193_AUCTION_REGIST_ITEM.js` | sendAuctionRegist | encodeAuctionRegist | ✓ | actions |
| 194 | AUCTION_REGIST_CANCEL | 拍卖 | P0 | `1_194_AUCTION_REGIST_CANCEL.js` | sendAuctionCancel | encodeAuctionCancel | ✓ | actions |
| 195 | AUCTION_BIDDING | 拍卖 | P0 | `1_195_AUCTION_BIDDING.js` | sendAuctionBid | encodeAuctionBid | ✓ | actions |
| 196 | AUCTION_SEARCH_BY_ITEM_KEY | 拍卖 | P0 | `1_196_AUCTION_SEARCH_BY_ITEM_KEY.js` | sendAuctionSearchByItem | encodeAuctionSearchByItem | ✓ | actions |
| 197 | AUCTION_SEARCH_BY_NO_ITEM_KEY | 拍卖 | P1 | `1_197_AUCTION_SEARCH_BY_NO_ITEM_KEY.js` | sendAuctionSearchByCondition | encodeAuctionSearchByCondition | ✓ | actions |
| 198 | AUCTION_MY_REGISTED_ITEM_INFO | 拍卖 | P0 | `1_198_AUCTION_MY_REGISTED_ITEM_INFO.js` | sendMyAuctions | encodeAuctionMine | ✓ | actions |
| 199 | AUCTION_MY_BIDDING_INFO | 拍卖 | P0 | `1_199_AUCTION_MY_BIDDING_INFO.js` | sendMyBids | encodeAuctionMine | ✓ | actions |
| 204 | DUNGEON_EVENT_STORY_PAUSE | 副本 | P1 | `1_204_DUNGEON_EVENT_STORY_PAUSE.js` | sendStoryPause | encodeStoryPause | ✓ | — |
| 207 | CLIENT_STATISTICS | 系统 | P2 | `1_207_CLIENT_STATISTICS.js` | sendTelemetry | encodeTelemetry | ✓ | — |
| 210 | SAVE_GAME_OPTION_1 | 设置 | P1 | `1_210_SAVE_GAME_OPTION_1.js` | sendSaveGameOptions | encodeSaveGameOptions | ✓ | — |
| 211 | SAVE_GAME_OPTION_2 | 设置 | P2 | `1_211_SAVE_GAME_OPTION_2.js` | sendTelemetry211 | encodeTelemetry211 | ✓ | — |
| 214 | USE_AVATAR_EMBLEM | 时装 | P1 | `1_214_USE_AVATAR_EMBLEM.js` | sendUseAvatarEmblem | encodeUseAvatarEmblem | ✓ | — |
| 215 | DISJOINT_AVATAR | 时装 | P1 | `1_215_DISJOINT_AVATAR.js` | sendDisjointAvatar | encodeDisjointAvatar | ✓ | — |
| 218 | INVEST_ITEM_AMPLIFY_OPTION | 强化 | P1 | `1_218_INVEST_ITEM_AMPLIFY_OPTION.js` | sendAmplifyItem | encodeAmplify | ✓ | — |
| 219 | ADD_AVATAR_SOCKET | 时装 | P1 | `1_219_ADD_AVATAR_SOCKET.js` | sendAddAvatarSocket | encodeAddAvatarSocket | ✓ | — |
| 220 | GET_FREE_COIN | 物品 | P1 | `1_220_GET_FREE_COIN.js` | sendGetFreeCoin | encodeGetFreeCoin | ✓ | — |
| 221 | MULTI_BOX_LOTTERY | 物品 | P1 | `1_221_MULTI_BOX_LOTTERY.js` | sendOpenMultiBox | encodeMultiBoxLottery | ✓ | — |
| 227 | UDP_CHARACTERISTIC | 组队 | P2 | `1_227_UDP_CHARACTERISTIC.js` | sendUdpCharacteristic | encodeUdpCharacteristic | ✓ | — |
| 234 | USE_VENDING_MACHINE | 商业 | P1 | `1_234_USE_VENDING_MACHINE.js` | sendUseVendingMachine | encodeUseVendingMachine | ✓ | — |
| 235 | SAVE_GAME_OPTION_2_CN | 设置 | P1 | `1_235_SAVE_KEY_BINDINGS_CN.js` | sendSaveKeyBindings | encodeSaveKeyBindings | ✓ | — |
| 241 | GIVE_GIFT_TO_NPC | NPC | P2 | `1_241_GIVE_GIFT_TO_NPC.js` | sendGiveGift | encodeGiveGift | ✓ | — |
| 253 | CREATE_DISJOINT_STORE | 副职业 | P1 | `1_253_CREATE_DISJOINT_STORE.js` | sendCreateDisjointStore | encodeCreateDisjointStore | ✓ | actions |
| 254 | REQUEST_DISJOINT_ITEM | 副职业 | P1 | `1_254_REQUEST_DISJOINT_ITEM.js` | sendRequestDisjoint | encodeRequestDisjoint | ✓ | actions |
| 255 | REPAIR_DISJOINT_MACHINE | 副职业 | P1 | `1_255_REPAIR_DISJOINT_MACHINE.js` | sendRepairDisjointMachine | encodeExpertEmpty | ✓ | actions |
| 257 | COMPOUND_ITEM_BY_EXPERT_JOB | 副职业 | P1 | `1_257_COMPOUND_ITEM_BY_EXPERT_JOB.js` | sendExpertCompound | encodeExpertCompound | ✓ | actions |
| 258 | GIVEUP_EXPERT_JOB | 副职业 | P1 | `1_258_GIVEUP_EXPERT_JOB.js` | sendGiveupExpertJob | encodeExpertEmpty | ✓ | actions |
| 259 | UPGRADE_DISJOINT_MACHINE | 副职业 | P1 | `1_259_UPGRADE_DISJOINT_MACHINE.js` | sendUpgradeDisjointMachine | encodeExpertEmpty | ✓ | actions |
| 260 | ENTER_DISJOINT_STORE | 副职业 | P1 | `1_260_ENTER_DISJOINT_STORE.js` | sendEnterDisjointStore | encodeEnterDisjointStore | ✓ | actions |
| 261 | CLOSE_DISJOINT_STORE | 副职业 | P1 | `1_261_CLOSE_DISJOINT_STORE.js` | sendCloseDisjointStore | encodeExpertEmpty | ✓ | actions |
| 270 | LEARN_EXPERT_RECIPE | 副职业 | P1 | `1_270_LEARN_EXPERT_RECIPE.js` | sendLearnExpertRecipe | encodeLearnExpertRecipe | ✓ | actions |
| 273 | CHANGE_EMOTION | 社交 | P1 | `1_273_CHANGE_EMOTION.js` | sendChangeEmotion | encodeChangeEmotion | ✓ | actions |
| 274 | DIE_BLOOD_MONSTER | 副本 | P1 | `1_274_DIE_BLOOD_MONSTER.js` | sendAltarDieMonsters | encodeAltarDieMonsters | ✓ | — |
| 277 | BLOOD_ROUND_UI_PREPARE_FINISH | 副本 | P1 | `1_277_BLOOD_ROUND_UI_PREPARE_FINISH.js` | sendAltarPrepareFinish | encodeAltarPrepareFinish | ✓ | — |
| 286 | REQUEST_ITEM_LOCK | 物品 | P0 | `1_286_REQUEST_ITEM_LOCK.js` | sendLockItem | encodeItemLock | ✓ | actions |
| 287 | REQUEST_ITEM_UNLOCK | 物品 | P0 | `1_287_REQUEST_ITEM_UNLOCK.js` | sendUnlockItem | encodeItemLock | ✓ | actions |
| 288 | REQUEST_ITEM_UNLOCK_CANCEL | 物品 | P1 | `1_288_REQUEST_ITEM_UNLOCK_CANCEL.js` | sendCancelUnlock | encodeItemLock | ✓ | actions |
| 290 | ENCHANT_BY_BEAD | 强化 | P1 | `1_290_ENCHANT_BY_BEAD.js` | sendEnchantByBead | encodeBeadEnchant | ✓ | — |
| 296 | CHANGE_CHARAC_SLOT | 角色 | P1 | `1_296_CHANGE_CHARAC_SLOT.js` | sendReorderCharacters | encodeReorderCharacters | ✓ | — |
| 297 | A12_COMMAND_297 | 系统 | P1 | `1_297_LOADING_ACK.js` | sendLoadingAck | encodeLoadingAck | ✓ | — |
| 298 | MAILBOX_SEND_MULTI | 邮件 | P1 | `1_298_MAILBOX_SEND_MULTI.js` | sendMailMulti | encodeMailSendMulti | ✓ | — |
| 299 | QUERY_CHARAC_INFO_MAILBOX | 邮件 | P1 | `1_299_QUERY_CHARAC_INFO_MAILBOX.js` | sendQueryMailRecipient | encodeQueryMailRecipient | ✓ | — |
| 305 | SECRET_SHOP_BUY | 商业 | P1 | `1_305_SECRET_SHOP_BUY.js` | sendSecretShopBuy | encodeSecretShopBuy | ✓ | — |
| 351 | CHANGE_SKILL_COMMAND | 技能 | P1 | `1_351_CHANGE_SKILL_COMMAND.js` | sendChangeSkillCommand | encodeChangeSkillCommand | ✓ | — |

> 说明：P2 遥测 39/41/127/133/207 的发送由 `sendTelemetry(id, payload)` 完成（1 个方法覆盖 5 个号），`sendTelemetry211` 覆盖 211；其余缺口一方法一号。P2 中 59/68/227/211/39/41/127/133/207 无回包或静默，`dispatchProtocolReply` 仍登记为 true 以消费帧。

## 4. 66 项下行通知逐项对照（t8 §4）

| 0:x | 名称（t8） | 实际触发回调（动态全零体 256B） | t8 建议 | 覆盖判定 |
|---|---|---|---|---|
| 3 | USER_STATE（选择界面成员状态） | onPartySelectionState | onPartySelectionState | ✓ |
| 7 | PARTY_INVITE | onPartyInvite | onPartyInvite | ✓ |
| 8 | PARTY_ACCEPTED | onPartyAccepted | onPartyAccepted | ✓ |
| 9 | PARTY_INFO | onPartyInfo | onPartyInfo | ✓ |
| 10 | PARTY_KICK | onPartyKick | onPartyKick | ✓ |
| 11 | PARTY_IPINFO | onPartyIpInfo |  | ✓ |
| 26 | HOST_INFO（房主槽位） | onPartyHost | onPartyHost | ✓ |
| 15 | TRADE_OFFER | onTradeOffer | onTradeOffer | ✓ |
| 16 | TRADE_CLOSE | onTradeClose | onTradeClose | ✓ |
| 17 | TRADE_STATE | onTradeState | onTradeState | ✓ |
| 18 | TRADE_DONE | onTradeDone | onTradeDone | ✓ |
| 41 | PVP_ROOMS | onPvpRooms | onPvpRooms | ✓ |
| 42 | PVP_ROOM_STATE | onPvpRoomState | onPvpRoomState | ✓ |
| 43 | PVP_SEATS | onPvpSeats | onPvpSeats | ✓ |
| 44 | PVP_READY | onPvpReady | onPvpReady | ✓ |
| 45 | PVP_START | onPvpStart | onPvpStart | ✓ |
| 46 | PVP_DEATH | onPvpDeath | onPvpDeath | ✓ |
| 47 | PVP_RESULT | onPvpResult | onPvpResult | ✓ |
| 48 | PVP_RECORD | onPvpRecord | onPvpRecord | ✓ |
| 49 | PVP_REQUEST_RESULT | onPvpReportRequest | onPvpReportRequest | ✓ |
| 54 | FRIEND_ONLINE | onFriendStatus | onFriendStatus | ✓ |
| 55 | FRIEND_OFFLINE | onFriendStatus |  | ✓ |
| 56 | FRIEND_LIST | onFriendList | onFriendList | ✓ |
| 65 | WHISPER | onWhisper | onWhisper | ✓ |
| 130 | MEGAPHONE | onMegaphone | onMegaphone | ✓ |
| 59 | GUILD_MEMBER_LEFT | onGuildMemberLeft | onGuildMemberLeft | ✓ |
| 70 | GUILD_INFO | onGuildInfo | onGuildInfo | ✓ |
| 71 | GUILD_CREATED | onGuildCreated | onGuildCreated | ✓ |
| 139 | GUILD_MEMBER_GRADE | onGuildGrade | onGuildGrade | ✓ |
| 152 | GUILD_GRADE_CHANGED | onGuildGradeChanged | onGuildGradeChanged | ✓ |
| 153 | GUILD_MESSAGE | onGuildMessage | onGuildMessage | ✓ |
| 159 | GUILD_INVITATION | onGuildInvite | onGuildInvite | ✓ |
| 160 | GUILD_INVITATION_RESULT | onGuildInviteResult | onGuildInviteResult | ✓ |
| 161 | GUILD_DELEGATED | onGuildDelegated | onGuildDelegated | ✓ |
| 162 | GUILD_YOU_ARE_MASTER | onYouAreGuildMaster | onYouAreGuildMaster | ✓ |
| 73 | MENTOR_INVITE | onMentorInvite | onMentorInvite | ✓ |
| 74 | MENTOR_RESULT | onMentorResult | onMentorResult | ✓ |
| 4 | STAMINA_TICK（城镇定时恢复虚弱） | onStamina | onStamina, onStamina | ✓ |
| 270 | ITEM_LOCK_LIST | onItemLockList | onItemLockList | ✓ |
| 34 | PLAY_RESULT | onPlayResult | onPlayResult | ✓ |
| 40 | DROP_ITEM | onDropItem | onDropItem | ✓ |
| 183 | STORY_PAUSE | onStoryPause | onStoryPause | ✓ |
| 225 | ROOM_CLEAR_GATE（仅 C# 命名；A12 实际是祭坛 START_MAP） | onAltarStartMap | onAltarStartMap | ✓ |
| 176 | COMIC_CUT | onComicCut | onComicCut | ✓ |
| 187 | GAME_OPTION | onGameOptions | onGameOptions | ✓ |
| 252 | GM_AUTH | onGmAuth | onGmAuth | ✓ |
| 138 | GM_QUERY_ACCOUNT | onGmQueryAccount | onGmQueryAccount | ✓ |
| 191 | 免费复活币资格 | onFreeCoinEligibility | onFreeCoinEligibility | ✓ |
| 197 | AUCTION_SERVICE_STATE | onAuctionServiceState | onAuctionServiceState | ✓ |
| 82 | 售出通知（店主） | onStoreSold | onStoreSold | ✓ |
| 83 | 摊位库存更新 | onStoreStock | onStoreStock | ✓ |
| 66 | 会员/仓库扩容状态 | onCashShopStatus | onCashShopStatus | ✓ |
| 219 | 副职业信息 | onExpertInfo | onExpertInfo | ✓ |
| 283 | 神秘商店商品表 | onSecretShop | onSecretShop | ✓ |
| 208 | 好感度/心情 | onNpcFavor | onNpcFavor, onNpcMood | ✓ |
| 209 | 好感度/心情 | onNpcMood | onNpcFavor, onNpcMood | ✓ |
| 154 | TOWER_INFO | onTowerInfo | onTowerInfo | ✓ |
| 155 | TOWER_FLOOR | onTowerFloor | onTowerFloor | ✓ |
| 156 | 塔排行/奖励/可再入场 | onTowerRanking | onTowerRanking, onTowerReward, onTowerEplp | ✓ |
| 157 | 塔排行/奖励/可再入场 | onTowerReward | onTowerRanking, onTowerReward, onTowerEplp | ✓ |
| 158 | 塔排行/奖励/可再入场 | onTowerEplp | onTowerRanking, onTowerReward, onTowerEplp | ✓ |
| 222 | 祭坛结算/奖励展示/刷怪/疯狂属性/倒计时 | onAltarResult | onAltar* | ✓ |
| 223 | 祭坛结算/奖励展示/刷怪/疯狂属性/倒计时 | onAltarItems | onAltar* | ✓ |
| 224 | 祭坛结算/奖励展示/刷怪/疯狂属性/倒计时 | onAltarSpawn | onAltar* | ✓ |
| 227 | 祭坛结算/奖励展示/刷怪/疯狂属性/倒计时 | onAltarCrazy | onAltar* | ✓ |
| 229 | 祭坛结算/奖励展示/刷怪/疯狂属性/倒计时 | onAltarCountdown | onAltar* | ✓ |

> 4 项 △ 均为 t8 表使用旧名/简写，不是缺口：225 A12 实际为祭坛 START_MAP（服务端 `altar.js:19`、`dungeon.js:1417`），实现用 `onAltarStartMap`；209 实现用更精确的 `onNpcMood`；157/158 实现用 `onTowerReward`、`onTowerEplp`（t8 行内简写 `onTowerRanking/Reward/Eplp`，156 实际命中 `onTowerRanking`）。0:16/0:4 动态命中 `onTradeClose`、`onStamina`（G 的静态检查曾误报，已改动态）。

## 5. P0（46 项）UI 覆盖

| 号 | 名称 | 发送门面 | UI 入口 |
|---|---|---|---|
| 3 | EXIT | sendExitGame | 未覆盖（t22 自述边界） |
| 10 | REQ_PEER | sendReqPeer | 面板动作（actions.ts） |
| 11 | RES_PEER | sendResPeer | 面板动作（actions.ts） |
| 12 | SET_PARTY_INFO | sendSetPartyInfo | 面板动作（actions.ts） |
| 13 | LEAVE_PARTY | sendLeaveParty | 面板动作（actions.ts） |
| 14 | WALKOUT_PARTY | sendKickParty | 面板动作（actions.ts） |
| 18 | DELETE_ITEM | sendDeleteItems | 未覆盖（t22 自述边界） |
| 26 | SET_TRADE_STATE | sendSetTradeState | 面板动作（actions.ts） |
| 53 | MAKE_PVP_ROOM | sendMakePvpRoom | 面板动作（actions.ts） |
| 54 | ENTER_PVP_ROOM | sendEnterPvpRoom | 面板动作（actions.ts） |
| 55 | SET_PVP_SEAT_STATE | sendSetPvpSeat | 面板动作（actions.ts） |
| 56 | SET_PVP_READY_STATE | sendSetPvpReady | 面板动作（actions.ts） |
| 57 | SET_PVP_TEAM_MODE | sendSetPvpMode | 面板动作（actions.ts） |
| 58 | DIE_PVP_CHARACTER | sendPvpDied | 面板动作（actions.ts） |
| 60 | END_PVP_RESULT | sendConfirmPvpResult | 面板动作（actions.ts） |
| 61 | RES_PVP_RANK | sendPvpReport | 面板动作（actions.ts） |
| 63 | ADD_FRIEND | sendAddFriend | 面板动作（actions.ts） |
| 64 | REMOVE_FRIEND | sendRemoveFriend | 面板动作（actions.ts） |
| 70 | CALL_GUILD_MEMBERS | sendGuildMembers | 面板动作（actions.ts） |
| 71 | CALL_GUILD_CREATE_RIGHT | sendCreateGuild | state-auto（166+167 查重通过后自动发 71） |
| 76 | CALL_GUILD_LEVEL_UP | sendGuildLevelUp | 面板动作（actions.ts） |
| 85 | BUY_PRIVATE_STORE_ITEM | sendBuyPrivateStore | 面板动作（actions.ts） |
| 86 | ENTER_PRIVATE_STORE | sendEnterPrivateStore | 面板动作（actions.ts） |
| 90 | COMPLETE_PRIVATE_STORE | sendCompletePrivateStore | 面板动作（actions.ts） |
| 101 | QUICK_JOIN_ROOM | sendQuickJoinPvp | 面板动作（actions.ts） |
| 128 | REGISTER_TO_BLACKLIST | sendAddBlacklist | 面板动作（actions.ts） |
| 129 | DELETE_TO_BLACKLIST | sendRemoveBlacklist | 面板动作（actions.ts） |
| 130 | REQUEST_BLACKLIST | sendRequestBlacklist | 面板动作（actions.ts） |
| 131 | CHANGE_HOST | sendChangePartyHost | 面板动作（actions.ts） |
| 136 | SET_SUB_GUILD_MASTER | sendSetGuildGrade | 面板动作（actions.ts） |
| 150 | CALL_GUILD_ALL_MEMBERS | sendGuildAllMembers | 面板动作（actions.ts） |
| 161 | CALL_GUILD_INVITE | sendGuildInvite | 面板动作（actions.ts） |
| 162 | REPLY_GUILD_INVITE | sendReplyGuildInvite | 面板动作（actions.ts） |
| 163 | REQUEST_GUILD_SECEDE | sendGuildSecede | 面板动作（actions.ts） |
| 165 | GUILD_MASTER_DELEGATE | sendGuildDelegate | 面板动作（actions.ts） |
| 166 | CHECK_GUILD_NAME_DOUBLE | sendCheckGuildName | 面板动作（actions.ts） |
| 167 | CHECK_GUILD_ADDRESS_DOUBLE | sendCheckGuildAddress | 面板动作（actions.ts） |
| 192 | AUCTION_ASK_AVERAGE_PRICE | sendAuctionAverage | 面板动作（actions.ts） |
| 193 | AUCTION_REGIST_ITEM | sendAuctionRegist | 面板动作（actions.ts） |
| 194 | AUCTION_REGIST_CANCEL | sendAuctionCancel | 面板动作（actions.ts） |
| 195 | AUCTION_BIDDING | sendAuctionBid | 面板动作（actions.ts） |
| 196 | AUCTION_SEARCH_BY_ITEM_KEY | sendAuctionSearchByItem | 面板动作（actions.ts） |
| 198 | AUCTION_MY_REGISTED_ITEM_INFO | sendMyAuctions | 面板动作（actions.ts） |
| 199 | AUCTION_MY_BIDDING_INFO | sendMyBids | 面板动作（actions.ts） |
| 286 | REQUEST_ITEM_LOCK | sendLockItem | 面板动作（actions.ts） |
| 287 | REQUEST_ITEM_UNLOCK | sendUnlockItem | 面板动作（actions.ts） |

> 未覆盖：3 EXIT（t22 未做独立按钮；main.ts 已有返回选角 1:7 流程）、18 DELETE_ITEM（无面板按钮；`ProtocolCommands.sendDeleteItems` 已就绪）。71 不是 actions 直接按钮，但 `state.ts` 的 `onGuildCheckResult` 在名称/地址查重都通过后自动 `sendCreateGuild`（168→166→167→71 链），合计 44/46，与 t22 自述一致。1:179 为 P2，UI 有按钮并提示服务端未实现边界（恒回 {0,17}）。

## 6. 独立脚本发现（事实项）

| ID | 级别 | 事实 |
|---|---|---|

## 7. 0:7 / 0:8 交易邀请、1:234、1:49 动态证据（t35 修复后）

```json
{
  "I": {
    "partyInvite": {
      "handled": true,
      "fired": [
        {
          "cb": "onPartyInvite",
          "args": [
            {
              "type": 0,
              "actor": 1234,
              "arg": 42,
              "fatigueUsed": 30,
              "stamina": 77
            }
          ]
        }
      ]
    },
    "tradeInvite": {
      "handled": true,
      "firedCbs": [
        "onTradeInvite"
      ],
      "decoded": {
        "actor": 1234,
        "arg": 42,
        "createdAt": 1790000000
      },
      "dispatchedAsTrade": true
    },
    "partyAccepted": [
      "onPartyAccepted"
    ],
    "tradeAccepted": {
      "handled": true,
      "firedCbs": [
        "onTradeAccepted"
      ],
      "decodedAs": {
        "actor": 1234,
        "arg": 42,
        "createdAt": 1790000000
      },
      "dispatchedAsTrade": true
    },
    "expectedTradeBodyHex": "d2 04 01 2a 00 00 00 80 3b b1 6a",
    "expectedTradeAccBodyHex": "d2 04 01 2a 00 00 00 00 80 3b b1 6a",
    "smallCreatedAt": [
      {
        "createdAt": 0,
        "firedCbs": [
          "onTradeInvite"
        ],
        "decoded": {
          "actor": 9,
          "arg": 7,
          "createdAt": 0
        },
        "dispatchedAsTrade": true
      },
      {
        "createdAt": 1,
        "firedCbs": [
          "onTradeInvite"
        ],
        "decoded": {
          "actor": 9,
          "arg": 7,
          "createdAt": 1
        },
        "dispatchedAsTrade": true
      },
      {
        "createdAt": 65535,
        "firedCbs": [
          "onTradeInvite"
        ],
        "decoded": {
          "actor": 9,
          "arg": 7,
          "createdAt": 65535
        },
        "dispatchedAsTrade": true
      },
      {
        "createdAt": 65536,
        "firedCbs": [
          "onTradeInvite"
        ],
        "decoded": {
          "actor": 9,
          "arg": 7,
          "createdAt": 65536
        },
        "dispatchedAsTrade": true
      },
      {
        "createdAt": 1000,
        "firedCbs": [
          "onTradeInvite"
        ],
        "decoded": {
          "actor": 9,
          "arg": 7,
          "createdAt": 1000
        },
        "dispatchedAsTrade": true
      }
    ],
    "pass": true
  },
  "M": {
    "afterPartyThenTradeInvite": {
      "partyInviteActor": 1234,
      "tradeInviteActor": 1234,
      "tradeInviteCreatedAt": 1790000000
    },
    "afterTradeAccepted_0_8": {
      "partyResult": "",
      "partyInvitePending": false,
      "tradeAccepted": {
        "actor": 1234,
        "arg": 42,
        "createdAt": 1790000000
      },
      "tradeOpen": true
    },
    "createdAtSmall_1000": {
      "partyInviteActor": null,
      "tradeInviteActor": 9
    },
    "tradeInviteOnly_0_7": {
      "partyInviteActor": null,
      "tradeInviteActor": 1234,
      "tradeInviteCreatedAt": 1790000000
    },
    "partyAcceptedOnly_0_8": {
      "partyInvitePending": false,
      "partyResult": "队员 1234 已接受邀请",
      "tradeAccepted": null,
      "tradeOpen": false
    },
    "pass": true
  },
  "J2": {
    "serverRowBytes": 26,
    "dispatchHandled": true,
    "changesCount": 2,
    "changesLens": [
      25,
      25
    ],
    "rowAContentMatches": true,
    "rowBContentMatches": true,
    "readerRemainingAfterDispatch": 0,
    "header": {
      "ok": true,
      "slot": 3,
      "materialLeft": 9,
      "rewardItemId": 1001,
      "rewardCount": 5
    },
    "serverWriteRowBytes": 25,
    "legacyStaticSimulation": {
      "simulatedBytesPerRow": 25,
      "simulatedChangeLen": 24,
      "simulatedLeftover": 27
    },
    "pass": true
  },
  "J3": {
    "defaultGrades": [
      99,
      97,
      95,
      81,
      76,
      71,
      66,
      61
    ],
    "defaultByte": 95,
    "injectedGrades": [
      90,
      85,
      80,
      75,
      70,
      65,
      60,
      55
    ],
    "injectedByte": 80,
    "injectedTopByte": 90,
    "resetGrades": [
      99,
      97,
      95,
      81,
      76,
      71,
      66,
      61
    ],
    "resetByte": 95,
    "pass": true
  }
}
```

## 8. 关键编码器独立字节对拍

| 用例 | 结果 |
|---|---|
| 1:10 REQ_PEER（目标 0x1234, type 1, arg 0x01020304） | pass |
| 1:11 RES_PEER 接受（actor 0x1234, type 0, arg 0, extra 0） | pass |
| 1:11 RES_PEER 拒绝（[7]=0x83） | pass |
| 1:12 SET_PARTY_INFO 预设标题=1 上限=4（6 字节：01 04 00 00） | pass |
| 1:30 CHANGE_SKILLSLOT（tree 0, A 1, B 2）→ 01 02 三个字节带 tree=0 | pass |
| 1:49 SET_PLAY_RESULT 55 → 单字节 0x37 | pass |
| 1:49 SET_PLAY_RESULT 8000(>100) + rankCode 85 → 0x5F(95) | pass |
| 1:194 AUCTION_REGIST_CANCEL id 0x01020304 → 低 u32 + 高 u32 0 | pass |
| 1:195 AUCTION_BIDDING amount 500 + id 0x01020304 → 8 字节（u32+u64 低高） | pass |
| 1:221 MULTI_BOX_LOTTERY kind 0, box 3, key 4 | pass |
| 1:65 GM LEVEL 7 → 07 0x07 | pass |
| 1:286 REQUEST_ITEM_LOCK wire 0 slot 0x0102 | pass |
| 1:61 RES_PVP_RANK 66 字节：score[0]=5 写 offset22、elapsed=1000 写 offset58 | pass |
