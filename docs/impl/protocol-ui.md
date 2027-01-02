# 协议交互模块实现（t22 · `protocol-engineer`）

> 状态：t22 实现完成（2027-01-01）；t39 修复轮（t28 审查 RV-UI-01..11，2027-01-01）已落地。范围：`web-client/src/protocol-ui/**`（新增）、`web-client/tests-protocol-ui/**`（新增）、本文件。
> 未改：`a12Client.ts`、`protocol/**`（t21 成果，仅 import）、`main.ts`、`dungeonEngine.ts`、`input.ts`、`types.ts`、`pvf*.ts`、`core/**`、`src/main/java/**`、`package.json`、`tsconfig.json`。
> 依据：`docs/impl/protocol-layer.md`（t21）、`docs/reverse/protocol-boundary.md`（t8）、`docs/design/web-parity-plan.md`（t11 §4.3）。

---

## 1. 结论摘要

| 项 | 结果 |
|---|---|
| 挂载接口 | 导出 `init(ctx)` / `handleEvent(ev)` / `render(ctx)` / `syncDomInputs()` / `destroy()`（`src/protocol-ui/index.ts`），另有 `ProtocolUiModule` 类（测试用隔离实例）与单例 `protocolUi` |
| 面板 | 9 个：队伍、交易、公会、拍卖行、决斗场、好友/黑名单/师徒、个人商店(摊位)、物品锁、副职业；页签可互相切换，标题栏 `×`（`ui:close`）与 `Escape` 关闭 |
| 行为 | 通过 `A12Client.protocol`（t21 `ProtocolCommands`）发起 P0 46 项中全部有界面意义的命令；P1 覆盖好友/师徒/表情/物品锁/副职业面板动作；P2/边界只做提示（1:179 等）。**时装/试衣类（1:102/214/215/219）未做面板**（见 §6 未界面化清单），本声明不再声称覆盖 |
| 回调聚合 | `attachCallbacks(cb, handle)` 就地包装 `A12Callbacks` 的协议回调并保留原回调，`destroy()` 完整还原；状态在 `ProtocolUiState` 聚合 |
| 邀请横幅 | 未打开面板时，收到组队/交易/公会/师徒邀请在画面顶部显示可点击横幅（接受/拒绝） |
| 类型/构建/golden | `npx tsc --noEmit` exit 0；`npm run build` exit 0（28 modules）；`npm run test:wasm` 4 文件 900 帧 0 diff |
| 模块单测 | `node --experimental-transform-types --import ./tests-protocol-ui/ts-resolve-hook.mjs --test "tests-protocol-ui/*.test.ts"`：t39 后 **32 pass / 0 fail**（2 个测试文件；t22 当时为 19） |
| t21 回归 | `tests-protocol` 在 t35 修复后为 **61 pass / 0 fail**（t35 改协议层与 UI 测试；t22 原始回归为 52） |

---

## 2. 文件清单与职责

| 文件 | 职责 |
|---|---|
| `src/protocol-ui/types.ts` | `ProtocolUiContext`（挂载上下文）、`ProtocolRenderCtx`（render 参数）、`ProtocolDrawApi`（rect/outline/text/measure 原语）、`ProtocolUiEvent`（click/key/open）、`ProtocolPanelId`、`ProtocolHitRect`、`ProtocolUiBagItem`、`ProtocolUiClient` |
| `src/protocol-ui/handle.ts` | `ProtocolUiHandle`（state/client/now/openPanel/remountStoreListing）与 `ProtocolUiEnv`（toast/prompt/bag/selfName/selfActor/currentPanel/sendMoveItem） |
| `src/protocol-ui/state.ts` | `ProtocolUiState`（全部面板的状态镜像）与 `attachCallbacks(cb, h)`（包装 60+ 回调，保留原回调，返回解绑函数） |
| `src/protocol-ui/widgets.ts` | 绘制小部件：`frame`（面板框 + 标题栏 + `ui:close`）、`button`、`row`、`text`、`clipText`、`TONE_COLORS` |
| `src/protocol-ui/panels.ts` | 9 个面板的渲染与命中矩形登记：`renderPanel(env, r)`、`hitAt(x,y)`、`PANEL_X/Y/W/H`、`PANEL_TITLES`、自动换行按钮组 `autoButtons` |
| `src/protocol-ui/actions.ts` | `dispatchHit(env, id)`：命中 id → 调 `client.protocol.sendXxx(...)` / 更新本地选中状态；所有输入经 `env.prompt` |
| `src/protocol-ui/module.ts` | `ProtocolUiModule`：实现挂载生命周期（包装/还原回调、render 缓存命中、click/key/open 分发、面板可见性通知、`errorText`） |
| `src/protocol-ui/index.ts` | 对外出口：`init`/`handleEvent`/`render`/`syncDomInputs`/`destroy`、`isInitialized`、单例 `protocolUi`、`ProtocolUiModule`、类型与常量 |
| `tests-protocol-ui/ts-resolve-hook.mjs` | Node 24 解析钩子（无扩展名相对导入补 `.ts`） |
| `tests-protocol-ui/harness.ts` | 测试夹具：假 draw（记录文本）、收集式 `ProtocolCommands`、队列式 prompt、`makeHarness`/`hasText` |
| `tests-protocol-ui/ui-mount.test.ts` | 挂载/还原/可见性/事件/状态聚合/邀请横幅/公会续页/0:7 0:8 type 回放/destroy→init 重置/0:160/0:59（14 用例） |
| `tests-protocol-ui/ui-actions.test.ts` | 9 面板渲染 + 动作 → 真实命令号/字节断言/公会视图切换/条件翻页/取消语义/遗漏按钮（18 用例） |

---

## 3. 挂载接口（t11 §4.3 约定）

```ts
export function init(ctx: ProtocolUiContext): void
export function handleEvent(ev: ProtocolUiEvent): boolean
export function render(ctx: ProtocolRenderCtx): void
export function syncDomInputs(): void
export function destroy(): void
export function isInitialized(): boolean
```

### 3.1 `ProtocolUiContext`（init 参数）

```ts
interface ProtocolUiContext {
  client: { protocol: ProtocolCommands; callbacks: A12Callbacks }   // A12Client 本身满足
  toast?: (msg: string, durationTicks?: number) => void             // main.ts 的 showToast
  prompt?: (label: string, initial?: string) => string | null       // 文本输入；null=未接入或用户取消 → 一律不发送并提示（t39 RV-UI-04），'' 才是留空默认语义
  getScreen?: () => string                                          // 'town' | 'dungeon' | 'dungeon_select' 时才渲染
  getSelfName?: () => string
  getSelfActorId?: () => number
  getBagItems?: () => ProtocolUiBagItem[]                           // 背包（slot/itemId/count/upgrade/durability/seal/locked）
  now?: () => number                                                // 毫秒时钟（决斗上报 elapsed）
  log?: (msg: string) => void
  sendMoveItem?: (srcWire, srcSlot, srcItem, count, dstWire, dstSlot, dstItem) => void  // 交易栏放/取（1:19）
  onPanelVisibilityChange?: (open: boolean) => void                 // 面板开关通知（隐藏聊天框/暂停输入）
}
```

> **prompt 语义（t39 RV-UI-04）**：`actions.ts` 的 `askText/askInt/askInts` 把 `null`（未提供 prompt 或用户取消）当「撤销」——不发送任何请求、不写本地草稿/状态，并 toast（未接入时 module 提示「未接入 prompt」，取消时提示「已取消输入，未发送」）；空串 `''` 是显式留空（如 `pvp:die` → 0xFFFF、`pvp:create` 地图默认 1、`pvp:report` 全 0、`party:set` 默认标题 1）。`pvp:enter` 有密码房取消不发 1:54、`expert:store_create` 手续费取消不发 1:253、`store:add` 数量取消不入草稿、`expert:compound` 次数取消不发 1:257。

### 3.2 `ProtocolRenderCtx` 与绘制适配器

`render(ctx)` 只需要 `draw: ProtocolDrawApi`（+ 可选 mouseX/mouseY 做 hover）：

```ts
// main.ts 内（t20 集成时加入）—— 适配现有 GL2SpriteRenderer 与 WebGLTextAtlas：
const draw: ProtocolDrawApi = {
  rect: (x, y, w, h, r, g, b, a) => this.renderer.drawRect(x, y, w, h, r, g, b, a),
  outline: (x, y, w, h, r, g, b, a, t = 1) => this.renderer.drawOutline(x, y, w, h, r, g, b, a, t),
  text: (s, x, y, opt) => this.text.drawText(s, x, y, opt),   // textAtlas.drawText(text, x, y, {align,size,r,g,b,bold})
  measure: (s, size, bold) => this.text.measureWidth(s, size, bold),
}
```

- 坐标系：960×480 逻辑画布；面板固定在游戏区左 640 内（`PANEL_X=28, PANEL_Y=28, PANEL_W=586, PANEL_H=424`），不遮挡右 320 聊天栏。
- 绘制完全基于矩形/描边/文本原语，不依赖贴图/字体资源（与 PVF 无关），任何 PVF 版本均可用。
- 每次 `render` 重建命中矩形；`handleEvent({type:'click',x,y})` 用最近一次 render 的命中（倒序查，后画的在上层）派发动作。

### 3.3 事件 `ProtocolUiEvent`

```ts
type ProtocolUiEvent =
  | { type: 'click'; x: number; y: number }     // 画布逻辑坐标（960×480）；命中 → dispatchHit → 返回 true
  | { type: 'key'; code: string }               // 'Escape' 关闭面板（面板打开时返回 true；其它键不消费）
  | { type: 'open'; panel: ProtocolPanelId }    // 打开/切换面板（'none' 关闭）；HUD 按钮/快捷键由此接入
```

### 3.4 接线步骤（t20 integrator，`main.ts`）

1. **import**：`import * as protocolUi from './protocol-ui'`（不会与现有面板冲突；本模块只在 `init` 后生效）。
2. **init**（建议放在 `bindProtocolCallbacks()` 里 `this.client.callbacks = {…}` 之后，或启动末尾；t39 后 `init` 自身会**重置全部 state**（RV-UI-07），换角色/重登直接 `destroy()` 或重新 `init` 都会清空旧状态）：
   ```ts
   protocolUi.init({
     client: this.client,
     toast: (m, d) => this.showToast(m, d),
     prompt: (label, initial) => window.prompt(label, initial),     // 或复用一个 DOM 输入框
     getScreen: () => this.screen,
     getSelfName: () => this.selfName,
     getSelfActorId: () => this.selfActorId,
     getBagItems: () => Array.from(this.bagItems.values()).map(c => ({ slot: c.slot, itemId: c.itemId, count: c.count, upgrade: c.upgrade, durability: c.durability, seal: c.seal })),
     sendMoveItem: (sw, ss, si, c, dw, ds, di) => this.client.sendMoveItem(sw, ss, si, c, dw, ds, di),
     onPanelVisibilityChange: (open) => { /* 可选：隐藏聊天输入框/暂停移动输入 */ },
   })
   ```
   > 注意：`init` 会就地包装 `ctx.client.callbacks` 的协议回调并保留原值；若 `bindProtocolCallbacks()` 之后重新给 `this.client.callbacks` 赋新对象，需要再调一次 `protocolUi.init(ctx)`（或把 init 放在赋值之后）。
3. **事件分发**：
   - 画布点击：在 `main.ts` 处理 `snap.mouseClicked` 的最前面（`handleUiClick` 之前）加
     `if (protocolUi.handleEvent({ type: 'click', x: snap.mouseX, y: snap.mouseY })) return`。
   - 键盘：在 `justPressedCodes` 分发处（处理 Escape 的地方）加 `if (protocolUi.handleEvent({ type: 'key', code })) return`。
   - HUD 按钮/快捷键：`protocolUi.handleEvent({ type: 'open', panel: 'party' | 'trade' | 'guild' | 'auction' | 'pvp' | 'friends' | 'store' | 'itemlock' | 'expert' })`。
4. **render**：`main.ts` 的 `render()` 末尾（`r.end()` 之前或 scissor 重置到全画布后）：
   ```ts
   protocolUi.render({ draw, mouseX: mp.x, mouseY: mp.y })
   ```
5. **syncDomInputs**：面板开关会通过 `onPanelVisibilityChange` 通知；也可以在每帧调用 `protocolUi.syncDomInputs()`（无副作用，仅状态变化时回调）。
6. **destroy**：回登录/断开/重建客户端时 `protocolUi.destroy()`（还原被包装的回调、关闭面板，并**复位 state**：旧队伍/邀请/拍卖/摊位/公会状态不残留，t39 RV-UI-07）。

---

## 4. 覆盖清单（面板 × 动作 × 命令号）

> 「命令号」为 t21 `C2S` 常量（与 scripts-ch12 脚本一致）。`prompt` 说明需要的输入（未接入 prompt 时只提示、不发包）。

### 4.1 队伍面板（`party`）

| 动作 id | 行为 | 命令号 |
|---|---|---|
| `party:set` | prompt 标题(0..6)/上限(1..4)/自定义队名 | 12 SET_PARTY_INFO（u8 标题 +[u32 名] + u8 上限 + 2 字节） |
| `party:invite` | prompt 目标 actor | 10 REQ_PEER（type 0） |
| `party:accept` / `party:reject` | 应答当前 0:7 组队邀请 | 11 RES_PEER（接受 flag=0、拒绝 flag=0x83） |
| `party:leave` | 离开队伍 | 13 LEAVE_PARTY |
| `party:seat:<i>` → `party:kick` | 选中座位后踢出 | 14 WALKOUT_PARTY |
| `party:seat:<i>` → `party:host` | 选中座位后移交队长 | 131 CHANGE_HOST |

状态显示：0:9 队伍信息（模式/标题/上限/4 座位/队长）、0:3 选择界面成员、0:26 房主、0:11 P2P 地址（仅存）、0:10 踢出、0:8 接受、0:7 邀请（弹横幅）。

### 4.2 交易面板（`trade`）

| 动作 id | 行为 | 命令号 |
|---|---|---|
| `trade:invite` | prompt 目标 actor（type=1 交易邀请） | 10 REQ_PEER（type 1） |
| `trade:accept` / `trade:reject` | 应答交易邀请（0:7 type=1 → 协议层 `onTradeInvite` 写入 `state.tradeInvite`，见 §6） | 11 RES_PEER（type 1；拒绝 0x83） |
| `trade:ready` / `trade:confirm` / `trade:cancel` / `trade:reset` | 交易状态 1/3/2/4 | 26 SET_TRADE_STATE |
| `trade:bag:<i>` → `trade:put` | 把选中背包物品放入交易栏 | **既有 1:19 MOVE_ITEMSPACE**（space 0→4，经 ctx.sendMoveItem；需 integrator 适配） |
| `trade:gold` | 放入金币（来源槽 0、物品 0） | 同上（1:19） |
| `trade:take:<i>` | 从 0:15 列表项取回 | 同上（space 4→0） |

状态显示：0:15 对方放入的条目（交易槽/物品/数量/强化/耐久/均价）、0:17 双方状态、0:16 关闭、0:18 完成清单、1:26 回包（失败才提示，成功由 0:17/0:18 驱动）。**以通知为准**（t8 注明 1:26 成功回包可能迟于提交）。

### 4.3 好友 / 黑名单 / 师徒面板（`friends`）

| 动作 id | 行为 | 命令号 |
|---|---|---|
| `friends:add` | prompt 角色名 | 63 ADD_FRIEND |
| `friends:friend:<i>` → `friends:remove` | 删除选中好友（或 prompt 名字） | 64 REMOVE_FRIEND |
| `friends:black_list` | 拉取黑名单 | 130 REQUEST_BLACKLIST |
| `friends:black_add` | prompt 名字 | 128 REGISTER_TO_BLACKLIST |
| `friends:black:<i>` → `friends:black_remove` | 移出选中黑名单 | 129 DELETE_TO_BLACKLIST |
| `friends:emotion` | prompt 表情编号 | 273 CHANGE_EMOTION |
| `friends:mentor_list` | 师徒列表 | 82 CALL_MEMBER_LIST |
| `friends:mentor_invite` | prompt 名字 | 79 REQUEST_MEMBER_ENTER |
| `friends:mentor_accept` / `friends:mentor_reject` | 应答 0:73 邀请 | 80 REQUEST_MEMBER_ENTER_REPLY（1 / 2） |
| `friends:mentor_secede` | prompt 名字 | 81 MEMBER_SECEDE |

状态显示：0:56 好友列表、0:54/0:55 上下线、1:130 黑名单（含日期）、0:73/0:74 师徒、1:63/64/128/129/273 结果 → 日志行；会话级日志在面板底部显示。

### 4.4 公会面板（`guild`）

| 动作 id | 行为 | 命令号 |
|---|---|---|
| `guild:members` / `guild:all` / `guild:next` | 在线/全部成员/续页 | 70 / 150 / 149 或 151（按上次 cmd 选） |
| `guild:info` | 重发同步（服务端不回 1:77） | 77 GUILD_INFO |
| `guild:create` | prompt 名称+地址 → 168 开窗 → 166 名称查重 → 167 地址查重 → 两项通过后自动提交 | 168 / 166 / 167 / 71 |
| `guild:open_create` | 清空查重状态（168） | 168 |
| `guild:invite` | prompt 名字 | 161 CALL_GUILD_INVITE |
| `guild:accept` / `guild:reject` | 应答 0:159 公会邀请 | 162 REPLY_GUILD_INVITE |
| `guild:leave` | 自己退出（空名字） | 163 REQUEST_GUILD_SECEDE |
| `guild:select:<i>` → `guild:expel` | 开除选中成员（或 prompt 名字） | 163 |
| `guild:select:<i>` → `guild:grade` | prompt 职位（0/2/3/4） | 136 SET_SUB_GUILD_MASTER |
| `guild:message` | prompt 公告 ≤100 字节 | 164 NOTIFY_MESSAGE_TO_GUILD |
| `guild:select:<i>` → `guild:delegate` | 转让会长（或 prompt 名字） | 165 GUILD_MASTER_DELEGATE |
| `guild:levelup` | 公会升级 | 76 CALL_GUILD_LEVEL_UP |

状态显示：0:70 信息、0:139 职位、0:152 变更、0:153 公告、0:159/0:160 邀请与结果（0:160 首字节 0=拒绝、1=接受、其它=错误码 → 显示「公会邀请失败（错误码 N）」，t39 RV-UI-08）、0:161/0:162 转让/成为会长、0:59 成员离开（在线与全部两个列表同时过滤，t39 RV-UI-11）、0:71 创建、1:136/163/166/167 回包与查重状态。

**成员分页（t39 RV-UI-01/02）**：服务端对一次 70/150 请求会连续回多帧（每页 ≤96，续页 149/151 不带 guildName/points/totalMembers，最多 300 人）。`onGuildMembers` 在 `page.append===true` 时把本页成员**追加**到对应列表（70/149 → `guildMembers`，150/151 → `guildMembersAll`，按名字去重），并保留首页的 `guildName/points/totalMembers/guildId`；`append===false` 时重建该列表并记头部。`state.guildView` 记录当前查看的列表（online/all）：`guild:members`/`guild:all` 设置它，`guild:next` 按视图发 149 或 151，面板按 `guildView` 选列表（不再用 `guildMembersAll || guildMembers` 遮蔽）；标题显示「已加载 N/共 M 人」。

### 4.5 拍卖行面板（`auction`）

| 动作 id | 行为 | 命令号 |
|---|---|---|
| `auction:search_item` | prompt 物品编号（逗号分隔，1..20） | 196（offset=0, minUp=0, maxUp=31, category=0） |
| `auction:search_cond` | prompt 最低等级,最高等级 | 197（offset=0, 稀有度 6=不限, 强化 0..31） |
| `auction:prev` / `auction:next` | 按**上次完整查询参数**重发（物品：items+minUp/maxUp/category；条件：minL/maxL/rarity/minUp/maxUp/category），offset ±60 | 196 / 197 |
| `auction:mine` / `auction:bids` | 我的上架 / 我的竞拍 | 198 / 199 |
| `auction:row:<i>` → `auction:avg` | 选中行的物品/强化查均价（未选中时 prompt 物品编号） | 192 |
| `auction:row:<i>` → `auction:bid` | prompt 出价金额（默认建议 min(一口价, 当前价+1 或 +5%)） | 195 |
| `auction:row:<i>` → `auction:buyout` | 直接按一口价出价 | 195 |
| `auction:row:<i>` → `auction:cancel` | 取消选中拍卖（只能取消自己的未到期拍卖，服务端 151 校验） | 194 |
| `auction:bag:<i>` → `auction:regist` | prompt 起拍价,一口价 | 193（space 0, 选中背包槽/物品/数量） |

状态显示：0:197 拍卖行开放（未开放时标题提示）、1:192 均价、1:193/194/195 结果、1:196/198/199 列表（search/mine/bids 三种行布局，t21 `decodeAuctionList`），每页 60；**1:198/199 会先隐式领取拍卖行系统邮件**（t8 注：后续 0:14 由既有背包回调处理）。

翻页参数保存于 `state.auctionLastQuery`（t39 RV-UI-03）：条件搜索「1,60」→ 下一页仍发 `minL=1,maxL=60`（不再落回 0..255）；按物品搜索保存 `minUp=0,maxUp=31,category=0` 与物品列表。文档与实现一致、`ui-actions.test.ts` 有字节断言。

### 4.6 决斗场面板（`pvp`）

| 动作 id | 行为 | 命令号 |
|---|---|---|
| `pvp:create` | prompt 地图（默认 1），标题=1 预设、无密码、非练习 | 53 MAKE_PVP_ROOM |
| `pvp:room:<i>` → `pvp:enter` | 进入选中房间（有密码时 prompt 密码）；未选中时 prompt 房间号 | 54 ENTER_PVP_ROOM |
| `pvp:quick` | 快速加入 | 101 QUICK_JOIN_ROOM |
| `pvp:ready` / `pvp:unready` | 准备 / 取消准备 | 56 SET_PVP_READY_STATE |
| `pvp:mode` | prompt 线上模式 0..4 | 57 SET_PVP_TEAM_MODE |
| `pvp:map` | prompt 地图序号 | 62 SET_PVP_MAP_INDEX |
| `pvp:seat` | prompt 座位 0..7 + 状态（0..4 / 254 离开 / 255 关空座） | 55 SET_PVP_SEAT_STATE |
| `pvp:die` | prompt 击杀者 actor（空 = 0xFFFF） | 58 DIE_PVP_CHARACTER |
| `pvp:timeout` | 超时（本服扩展，无回包） | 59 PVP_TIME_OUT |
| `pvp:report` | 收到 0:49 后上报：8 项得分（prompt，**留空=全 0**，取消/未接入=不发） + 战斗毫秒（`now()-开战时刻`） | 61 RES_PVP_RANK（66 字节） |
| `pvp:confirm` | 收到 0:47 后确认结算 | 60 END_PVP_RESULT |

状态显示：0:41 房间列表（最多显示 4 条 + 人数/密码标记）、0:42 房间状态、0:43 座位/准备、0:44 准备、0:45 开战、0:46 阵亡、0:47 结算、0:48 战绩、0:49 上报提示。

### 4.7 个人商店（摊位）面板（`store`）

| 动作 id | 行为 | 命令号 |
|---|---|---|
| `store:browse` | prompt 店主 actor | 86 ENTER_PRIVATE_STORE |
| `store:row:<i>` → `store:buy` | prompt 数量（默认 1） | 85 BUY_PRIVATE_STORE_ITEM |
| `store:exit` | 离开摊位 | 87 EXIT_PRIVATE_STORE |
| `store:create` | 进入摆摊设置 | 88 CREATE_PRIVATE_STORE |
| `store:bag:<i>` → `store:add` | prompt 单价+数量 → 加入本地草稿（摊位格 = 草稿序号，最多 14 件） | —（本地） |
| `store:draft:<i>` → `store:draft_remove` | 移除草稿项 | —（本地） |
| `store:complete` | prompt 标题（1..40 字节）→ 提交全部草稿 | 90 COMPLETE_PRIVATE_STORE |
| `store:remove` | 收摊 | 89 REMOVE_PRIVATE_STORE |

状态显示：1:86 摊位列表（格/物品/数量/单价/强化/耐久）、0:81 摊位标题（同区域，含空标题=收摊）、0:82 售出通知、0:83 库存变化（`remountStoreListing` 同步已浏览列表，0 则移除）、1:85 购买回包、1:87–90 结果。

**完成摆摊（t39 RV-UI-09）**：收到 `onPrivateStoreActionResult(90,true)` 后清空 `storeDraft/storeTitle/storeBagSelected/storeDraftSelected`，再次「完成摆摊」不会复用旧草稿（空草稿只提示「至少一件商品」、不发 1:90）。

### 4.8 物品锁面板（`itemlock`）

| 动作 id | 行为 | 命令号 |
|---|---|---|
| `lock:bag:<i>` → `lock:lock` | 上锁选中背包物品 | 286 REQUEST_ITEM_LOCK（wire 0） |
| `lock:row:<i>` → `lock:unlock` | 解锁选中已锁物品（wire/slot 取 0:270 列表） | 287 REQUEST_ITEM_UNLOCK |
| `lock:row:<i>` → `lock:cancel` | 取消解锁选中 | 288 REQUEST_ITEM_UNLOCK_CANCEL |

状态显示：0:270 列表、1:286/287/288 结果。

### 4.9 副职业面板（`expert`）

| 动作 id | 行为 | 命令号 |
|---|---|---|
| `expert:repair` / `expert:upgrade` / `expert:giveup` | 修理/升级分解机、放弃副职业 | 255 / 259 / 258 |
| `expert:store_create` | prompt 标题+手续费 | 253 CREATE_DISJOINT_STORE |
| `expert:enter_store` | prompt 店主 actor | 260 ENTER_DISJOINT_STORE |
| `expert:store_close` | 关分解店 | 261 CLOSE_DISJOINT_STORE |
| `expert:bag:<i>` → `expert:disjoint` | prompt 店主 actor（默认自己）→ 分解选中装备 | 254 REQUEST_DISJOINT_ITEM |
| `expert:bag:<i>` → `expert:learn` | prompt 配方编号 | 270 LEARN_EXPERT_RECIPE |
| `expert:compound` | prompt 配方编号+次数 | 257 COMPOUND_ITEM_BY_EXPERT_JOB |
| `expert:enchant` | 发送 TRY_ENCHANT 模式 2 并提示服务端未实现 | 179（边界：恒回 {0,17}） |

状态显示：0:219 副职业信息、0:220/0:231/0:233 分解店广播、1:253/254/255/257/258/259/260/261/270 结果、最近日志行。

### 4.10 P0（46 项）界面覆盖对照

| P0 命令号 | 面板/入口 | 状态 |
|---|---|---|
| 10, 11, 12, 13, 14, 131 | 队伍 | ✅ 动作齐全（含邀请横幅） |
| 26 | 交易 | ✅ 状态 1/3/2/4 + 1:19 放/取（依赖 ctx.sendMoveItem） |
| 53–58, 60, 61, 101 | 决斗场 | ✅ 含 0:49 后 1:61 上报（66 字节） |
| 63, 64, 128, 129, 130 | 好友/黑名单 | ✅ |
| 70, 71, 76, 136, 150, 161, 162, 163, 165, 166, 167 | 公会 | ✅ 含 168→166→167→71 创建链 |
| 85, 86, 90 | 个人商店 | ✅（87/88/89 亦覆盖） |
| 192–196, 198, 199 | 拍卖行 | ✅ 含 197 条件搜索 |
| 286, 287 | 物品锁 | ✅（288 亦覆盖） |
| 18 DELETE_ITEM | — | ⚠️ 未做面板按钮：丢弃物品属背包交互，`ProtocolCommands.sendDeleteItems`（t21）已就绪，由 t20 在背包界面接既有入口或后续补「丢弃选中」按钮 |
| 3 EXIT | — | ⚠️ 未做独立按钮：main.ts 已有「返回选角」按钮（走 1:7 返回选角流程）；`protocol.sendExitGame()`（t21）可在集成时挂到「退出游戏」菜单项 |

> 其余 P1 面板（好友/黑名单/师徒、物品锁、副职业）与全部 P0 面板动作在 `tests-protocol-ui/ui-actions.test.ts` 有命令号/字节断言。P1/P2 其余未界面化项见 §6。

### 4.11 其它自动行为

- 收到 `0:49`（决斗请求上报）时，面板显示「上报成绩 1:61」按钮（需用户点击）。得分默认全 0，可 prompt 输入 8 项；elapsed = `now()` − 开战时刻（0:45）。
- `1:49` 回包/`0:34` 结算：`onPlayResult` 更新 `state.playResult` 与日志（t21 已解码 `0:34`，主循环原有 `onDungeonClearReward` 不冲突）。
- 私聊 0:65 / 喇叭 0:130 文本累积到 `state.whisperLines` / `megaphoneLines`（t22 不新增聊天渲染，main.ts 的聊天栏可自行读取；主循环聊天入口仍为既有 `client.sendChat`）。

---

## 5. 模块接口（供 t20 集成与 t22 后续）

```ts
// 状态（ProtocolUiState）：可按需读取渲染
state.party / partyInvite / partyPending / partySeatSelected / partyHost / partySelection / partyIpInfo
state.tradeOpen / tradeInvite / tradeAccepted / tradeOffers / tradeStates / tradeDone / tradeCloseCode
state.friends / friendSelected / blacklist / blacklistSelected / mentorList / mentorInvite
state.guildInfo / guildGrade / guildMembers / guildMembersAll / guildView / guildInvite / guildInviteResult / guildGradeCheck / guildCreatePending
state.auctionList / auctionSelected / auctionAverage / auctionOpen / auctionOffset / auctionLastQuery(完整搜索参数)
state.pvpRooms / pvpRoomState / pvpSeats / pvpReady / pvpStart / pvpResult / pvpRecord / pvpReportRequested
state.storeBrowse / storeSelected / storeDraft / storeSetup / storeTitles / storeSold / storeStock
state.itemLocks / expertInfo / npcFavor / playResult / gmAuth
state.lines（最近日志）/ whisperLines / megaphoneLines
```

- `ProtocolUiModule` 可 `new` 隔离实例（单测用），单例在 `index.ts` 的 `protocolUi`。
- **不修改 `main.ts`** 的前提：`render` 只画在 960×480 逻辑坐标；`handleEvent` 返回布尔（是否消费）；`init` 只包装 `client.callbacks`（destroy 还原）。

---

## 6. 协议层缺口 / 边界与需要 integrator 配合的点

| 项 | 说明 | 是否需要改 Java/协议层 |
|---|---|---|
| **交易邀请/接受 type（t35 + t39 已修复）** | 协议层按真实字节修复（t35 RV-01/02）：`PartyInvite`/`PartyAccepted` 含 `type` 与交易尾部 `arg`/`createdAt`；`dispatch` 按 type 分派——0:7 type=1 只触发 `onTradeInvite`（设置 `state.tradeInvite`），0:8 type=1 只触发 `onTradeAccepted`（设置 `state.tradeAccepted` 且 `tradeOpen=true`，不误报组队），type=0 仍走 `onPartyInvite`/`onPartyAccepted`。`state.ts`（t39 RV-UI-05/06）`onPartyInvite` 优先按 `inv.type`：1=交易、0=组队，仅 `type` 缺失的旧帧/兼容对象保留 `stamina>100 || fatigueUsed>156` 启发式回退；`onPartyAccepted` 对 type=1 防御性设 `tradeAccepted/tradeOpen`、不写组队文案、不动 `partyInvitePending`（createdAt=0/1/65536 均按 type 正确归类）。`trade:accept` 成功后清 `tradeInvite=null`（t39 RV-UI-05）。 | 否（已解决，不改 Java） |
| **1:19 交易栏放入/取回** | 不在 t21 的 112 缺口（既有命令）；`A12Client.sendMoveItem` 已支持任意 wire/space（space 4 = 交易栏）。t22 通过 `ProtocolUiContext.sendMoveItem` 可选回调调用；未提供时交易面板提示「需要 integrator 适配」。**金币放入用 (space 0, slot 0, itemId 0, amount)**。 | 否 |
| **交易邀请接受参数 arg** | t22 的 `trade:accept` 调用 `sendResPeer(actor, 1, true, inv.arg)`，其中 `inv.arg` 就是 0:7 的 u32 参数（与 t8 的 `trade.accept(s, actor, arg)` / `invite(s, actor, arg)` 语义一致）；服务端 accept 还校验 `inv0.fromActor === actor` 与过期时间，arg 仅用于 0:8 回传给邀请方。`createdAt` 由协议层从 0:7 交易体尾部 u32 解出，只用于 `TradeInvite.createdAt` 展示，不参与发送。 | 否 |
| **1:179 TRY_ENCHANT** | 服务端未实现，回 `{0,17}`；t22 面板提供按钮并提示边界。 | 需服务端实现（不改） |
| **1:2 SET_IP / P2P** | 不在 t22 界面（无 UDP/无法登记真实外网 IP）；`ProtocolCommands.sendSetIp` 可用，未接 UI。 | 否 |
| **1:65 GM 命令、1:3 EXIT、1:298/299 邮件等** | 属 P1/P2 或已有 main.ts 界面（退出/邮件在 main.ts 已有入口）；t22 未重复做界面。 | 否 |
| **1:102/214/215/219 时装、1:67/68/234/305 商城、1:84/218/290 强化、1:169/204/274/277 塔/祭坛** | P1/P2 界面不在 t22 本轮范围（按 t11「界面/流程按 t8/t11 优先级取舍」）；t21 编码器/回调齐备，后续可加面板。 | 否 |
| **私聊/喇叭收发** | t21 已解码 0:65/0:130（t22 累积到 state）；1:17 的类型扩展发送接口（私聊/喇叭）在 t21 未提供编码器（1:17 属既有 45 项，未在缺口内）。main.ts 现有 `client.sendChat(text, type)` 只发区域/队聊；如需私聊输入，集成阶段可扩展 `sendChat` 或在 t21 后续补 `encodeChatExtended`。 | 否（协议层可选后续） |
| **0:34 结算提示** | t22 仅把 `onPlayResult` 结果记入 `state.playResult` 与日志；结算画面仍由 main.ts 既有 `onDungeonClearReward`（0:35）渲染。 | 否 |
| **提示条与输入框** | 文本输入走 `ctx.prompt`（integrator 可用 `window.prompt` 或自建输入框）；`syncDomInputs` 无 DOM 操作，只通过 `onPanelVisibilityChange` 通知面板开关。 | 否 |

---

## 7. 验证记录（命令 / 退出码 / 摘要）

在 `F:\Project\IdeaProject\dnf-60-server\web-client` 执行：

| 命令 | 退出码 | 结果 |
|---|---|---|
| `npx tsc --noEmit` | 0 | 无错误（全仓，含 protocol-ui 与 t21 协议层） |
| `npm run build` | 0 | **t22 当时快照**：vite 6.4.6，30 modules；`index-YfAIqm-n.js` 475.54 kB、`pvfWorker-CEZj4cPo.js` 58.08 kB、`index-CoKsg9pB.css` 5.04 kB、`index.html` 5.06 kB（约 1.20s）。**产物哈希在后续并行任务与 t39 后会变化（非缺陷）**；t39 实测为 31 modules、`index-QK5AwGxK.js` 477.95 kB / `pvfWorker-Ip_U3kRz.js` 58.67 kB（中途构建曾为 `index-DEbrv8C-.js` / `pvfWorker-BYWSOIZs.js`），构建后已恢复构建前 dist |
| `npm run test:wasm` | 0 | 4 文件 900 帧 0 diff |
| `node --experimental-transform-types --import ./tests-protocol-ui/ts-resolve-hook.mjs --test "tests-protocol-ui/*.test.ts"` | 0 | **32 tests / 32 pass / 0 fail**（t39 后：ui-mount 14 + ui-actions 18；t22 当时为 19 = 7+12） |
| `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test "tests-protocol/*.test.ts"` | 0 | 61 tests / 61 pass（t35 修复后的协议层回归） |

**注（dist）**：`npm run build` 可能改写 tracked `web-client/dist`（t9 基线 §9）；t22 不改 dist，t20 统一重建并核对。若构建后 `git status` 显示 dist 变动，t22 已在完成后恢复 dist 到 HEAD（与 t21 相同的处理）。

**t39 修复轮复验（2026-12-31 20:40–20:50 UTC / 2027-01-01 04:40–04:50 +08:00）**：

| 命令 | 退出码 | 结果 |
|---|---|---|
| `npx tsc --noEmit`（全仓） | 0 | 无错误。t39 期间曾因并行线 `src/pvfWorker.ts` 的 3 个错误（437/448 `currentManifest`、580 `loadAudioXml` 缺 return，属 t37 中间态、非 t39 引入）exit 2；web-engineer-2 于 04:55:34 修复后复跑 exit 0。 |
| `npx tsc -p <临时 tsconfig，仅含 src/protocol-ui、src/protocol、src/a12Client.ts> --noEmit` | 0 | 阻塞期间用于证明 t39 改动范围无类型错误（排除 pvfWorker.ts 后无错误） |
| `node --experimental-transform-types --import ./tests-protocol-ui/ts-resolve-hook.mjs --test "tests-protocol-ui/*.test.ts"` | 0 | **32 tests / 32 pass / 0 fail**（ui-mount 14 + ui-actions 18；t22 当时 19） |
| `node --experimental-transform-types --import ./tests-protocol/ts-resolve-hook.mjs --test "tests-protocol/*.test.ts"` | 0 | 61 tests / 61 pass / 0 fail（与 t35 一致） |
| `node --experimental-transform-types --import ./scripts/protocol/ts-resolve-hook.mjs scripts/protocol/verify-protocol.mjs --out <临时文件>` | 0 | `SUMMARY ids=157/112 notSent=0 replyNotTrue=0 notifyNotTrue=0 declaredNotTriggered=4 uiP0=44/46 highFindings=0`（t26 脚本在 t39 改动后仍解析通过；其 M 项真实 ProtocolUiModule 0:8 交易/组队断言 pass） |
| `npm run build` | 0 | vite 6.4.6，31 modules；最终一次（pvfWorker 修复后）`index-QK5AwGxK.js` 477.95 kB、`pvfWorker-Ip_U3kRz.js` 58.67 kB、`index-CoKsg9pB.css` 5.04 kB、`index.html` 5.06 kB（约 1.00s）；此前 t39 中途构建为 `index-DEbrv8C-.js`/`pvfWorker-BYWSOIZs.js`（哈希随并行线改动变化，非缺陷）。每次均构建前备份、构建后恢复（未污染 tracked dist）。 |
| `npm run test:wasm` | 0 | 4 文件 900 帧 0 diff（100% bit-exact vs native） |

### 7.1 单测覆盖点

- `ui-mount.test.ts`（14 用例）：init 包装回调并保留原回调（原回调被调用）、包装内异常隔离、destroy 完整还原 + **state 复位**（t39 RV-UI-07）、幂等 destroy、重复 init 重新包装、未 init 时安全空转、面板可见性通知（openPanel/Escape/关闭）、open/key/click 消费规则、40+ 回调 → state 聚合（按 type 判定：`onPartyInvite` type=0 即使尾部数值异常仍为组队、`onTradeInvite` → tradeInvite、`onTradeAccepted` → tradeAccepted+tradeOpen、0:83→0:82 库存刷新移除、交易 done 清空、师徒、表情、结算、聊天、GM）、邀请横幅渲染与点击接受（发 1:11 RES_PEER 且第 8 字节非 0x83）；**t39 新增**：公会 70(96)+149(4) 与 150(96)+151(4) 两帧续页（100 人、不重复、guildName/points/totalMembers/guildId 保留、重复续页去重）、0:8 type=0（7 字节）/type=1（12 字节）回放、0:7 type=1 的 createdAt=0/1/65536 边界 + type=0 高 fatigue 仍组队 + 旧帧启发式回退、destroy→init 全部状态清零、0:160 的 38/103 错误码与 0/1 语义、0:59 同时过滤在线与全部列表。
- `ui-actions.test.ts`（18 用例）：9 个面板逐个渲染（标题/页签/按钮命中清单/文本不抛异常）、点按钮 → 断言 `client.protocol` 收集到的**命令号与字节**：12/10/13/14/131、11 accept/reject 0x83、26 状态 1/3/2/4、1:19 放入/金币/取回（经 ctx.sendMoveItem）、63/64/128/129/130/273/79/80/81/82、168→166→167→71 创建链（先名称 ok 不创建、地址 ok 后自动 71）、70/150、76/77/136/161/162/163/165/164、196/197/198/199/192/193/195/194/翻页 offset 60、53/54/101/56/57/58/59/60/61（66 字节 + elapsed 23456 落 [58..61]）、86/85/87/88/89/90/本地草稿、286/287/288、179/253/254/255/257/258/259/260/261/270、页签切换与 `ui:close`、非 town 屏幕不渲染；**t39 新增**：公会 `all→members→next`=149 / `members→all→next`=151 与面板视图、`pvp:seat(55)` 实际点击（旧版遗漏）、条件搜索 1,60 → next/prev 仍带 1,60 的 11 字节断言、prompt:null 9 面板全部带头输入动作不发包、用户取消（null）5 个关键动作不发包/不置 pvpReported/不入草稿、留空空串仍为默认语义、`store:complete`(90 成功) 后草稿/标题/选中清空、`auction:prev` 无查询只提示、`store:draft_remove` 选中草稿行后移除、`guild:open_create` 发 168。
- **未覆盖声明（真实覆盖以测试文件 grep 为准）**：`1:214/215/219`、`1:102` 时装/试衣面板无 UI（§6 已列未界面化）；`1:84/218/290` 强化、`1:67/68/234/305` 商城、`1:169/204/274/277` 塔/祭坛无面板；`auction:search_item` 翻页只断言 offset（其 minUp/maxUp/category 由实现常量保存，条件翻页有完整字节断言）。本文件旧版误列的「试衣类」已删除，`pvp:seat`、`auction:prev`、`store:draft_remove`、`guild:open_create` 四个按钮已由 t39 补齐点击。

---

## 8. 未完成项 / 后续建议

1. **t20 接线**：`main.ts` 的 `bindProtocolCallbacks()` 后调用 `protocolUi.init(ctx)`；`fixedStep` 的 `mouseClicked`/`justPressedCodes` 分发前调用 `handleEvent`；`render()` 末尾调用 `render({draw, mouseX, mouseY})`；回选角/断连调用 `destroy()`。HUD 入口（如社区菜单/快捷键）用 `handleEvent({type:'open', panel})` 打开 9 个面板之一。
2. **提示与输入 UI**：`ctx.prompt` 由 integrator 提供（`window.prompt` 最简单；更优为复用 main.ts 现有输入框 DOM + 回车确认，保持 `syncDomInputs` 的面板可见性通知）。
3. **交易邀请精确 type（t35 + t39 已完成）**：协议层 `PartyInvite`/`PartyAccepted` 已增 `type` 并由 `dispatch` 分派；t22 优先按 `type` 判定，仅旧帧（type 缺失）保留启发式回退，`onTradeInvite`/`onTradeAccepted` 由协议层触发，`onPartyAccepted` 对 type=1 防御不误报。见 §6。
4. **P1/P2 其余协议的界面**（时装合成/镶嵌/分解、商城购买、强化/增幅/宝珠、塔/祭坛、GM 命令、邮件多附件/查收件人、掉落/丢弃、设置保存、技能指令、角色排序、找回镜头等）：t21 已备编码器/回调，t22 本轮只做 P0 面板与常用 P1 面板（好友/黑名单/师徒、物品锁、副职业），其余未界面化项在文档列明（见 §4.10 / §6）。
5. **私聊/喇叭输入**：0:65/0:130 已显示准备；发送私聊类型消息需扩展 `sendChat`（1:17 类型扩展），属协议层可选后续。
6. **浏览器端到端**：t22 仅模块级单测 + tsc/build/test:wasm；真实浏览器加载 `/webplay/` 后的面板交互由 t18/t20/t31 验证（需要在 main.ts 接线后）。
7. **多行/滚动**：公会/拍卖/好友列表按固定行数窗口显示（公会 9 行随选中滚动；拍卖 10 行随选中滚动；好友 6 行）。超过的数据仍完整保存在 state 中，后续可加翻页控件。

---

## 9. 变更文件清单（t22 写范围 + t39 修复轮）

- 新增：`web-client/src/protocol-ui/{types,handle,state,widgets,panels,actions,module,index}.ts`
- 新增：`web-client/tests-protocol-ui/{ts-resolve-hook.mjs,harness.ts,ui-mount.test.ts,ui-actions.test.ts}`
- 新增：`docs/impl/protocol-ui.md`（本文件）
- 未改：`a12Client.ts`、`protocol/**`、`main.ts`、`dungeonEngine.ts`、`input.ts`、`types.ts`、`pvf*.ts`、`core/**`、`public/wasm/**`、`src/main/java/**`、`package.json`、`tsconfig.json`、`web-client/dist/**`（`npm run build` 的副作用已恢复）

**t39（t28 审查 RV-UI-01..11）**：修改 `web-client/src/protocol-ui/{state,actions,panels,module,index}.ts`、`web-client/tests-protocol-ui/{ui-mount,ui-actions}.test.ts`、`docs/impl/protocol-ui.md`；新增 §7.1 声明的用例。未改 `a12Client.ts`、`protocol/**`、`main.ts`、`dungeonEngine.ts`、`input.ts`、`types.ts`、`pvf*.ts`、`core/**`、`src/main/java/**`。要点：RV-UI-01 续页追加+头部保留；RV-UI-02 `guildView` 与按视图发 149/151/渲染；RV-UI-03 条件翻页保存完整参数；RV-UI-04 null 不发送（9 面板）、空串默认保留；RV-UI-05/06 按 type 分派/防御（旧帧启发式回退）、`trade:accept` 清邀请；RV-UI-07 `init/destroy` 用 `state.reset()` 全量复位；RV-UI-08 0:160 decision>1 显示错误码；RV-UI-09 90 成功后清草稿/标题/选中；RV-UI-10 文档覆盖声明与测试一致、构建哈希标注 t22 快照；RV-UI-11 0:59 同时过滤两列表。t39 后 tests-protocol-ui 32 pass（19→32），tests-protocol 61 pass，tsc/build/test:wasm 见 §7。
