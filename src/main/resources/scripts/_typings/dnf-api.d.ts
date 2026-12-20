/**
 * DNF 国服 60 版本服务端 —— JS 协议脚本 API 声明（供 Monaco 编辑器语法提示）。
 *
 * 脚本类型：
 *  - 协议脚本（PROTOCOL）：定义 `function handle(s, pkt) {}`，收到对应 (来源, cls, 协议号) 的包时执行。
 *  - 公共库（LIBRARY）：用 `module.exports = {...}` 导出，其他脚本 `require('库名')` 引用。
 *  - 事件脚本（EVENT）：定义 `function handle(s, ...args) {}`，内置事件：
 *      channel.connect(s)            频道 TCP 建立（应下发频道信息 cls=0 id=1）
 *      channel.disconnect(s)         频道断开（存档会在之后自动保存）
 *      bridge.connect(s) / bridge.disconnect(s)   网关 7000~7004 连接
 *      packet.unhandled(s, pkt)      没有对应协议脚本的包
 *      udp.packet(null, peer, data)  UDP 5063 收到数据
 *      server.start(null)            服务端启动完成
 *      server.minute(null)           每分钟一次（每日重置、活动开关等）
 *
 * 线程模型：每个会话的全部处理固定在同一条业务线程，`s.ch` 等存档对象只能在本会话处理函数中修改。
 * 存档自动保存：每次处理函数 / 定时器回调结束后，`s.account`、`s.ch` 上的所有修改自动写入 MySQL。
 * 热更新：在控制台保存脚本立即生效，玩家不掉线；公共库修改后所有引用方自动重新加载。
 */

// ============================================================================
// 数据包读写
// ============================================================================

/** 上行包读取器（小端序）。越界读取返回 0 / 空字符串，不抛异常。 */
interface PacketReader {
  /** 帧类型（频道上行一般为 1）。 */
  cls(): number;
  /** 协议号。 */
  id(): number;
  /** 上行序列号。 */
  seq(): number;
  /** 来源：'CHANNEL' | 'BRIDGE' | 'UDP'。 */
  scope(): string;
  /** 载荷总长度。 */
  length(): number;
  /** 当前读取位置。 */
  offset(): number;
  /** 剩余可读字节数。 */
  remaining(): number;
  /** 跳转到指定位置。 */
  seek(offset: number): PacketReader;
  /** 跳过 n 字节。 */
  skip(n: number): PacketReader;
  /** 读无符号 8 位。 */
  u8(): number;
  /** 读有符号 8 位。 */
  i8(): number;
  /** 读无符号 16 位。 */
  u16(): number;
  /** 读有符号 16 位。 */
  i16(): number;
  /** 读无符号 32 位。 */
  u32(): number;
  /** 读有符号 32 位。 */
  i32(): number;
  /** 读 64 位整数。 */
  i64(): number;
  /** 读 32 位浮点。 */
  f32(): number;
  /** 读取 n 个原始字节。 */
  bytes(n: number): Bytes;
  /** 读取剩余全部字节。 */
  rest(): Bytes;
  /** 固定长度字符串（遇 \0 截断），默认 GBK 编码。 */
  fixedStr(n: number, charset?: 'GBK' | 'UTF-8' | 'ASCII'): string;
  /** u32 长度前缀的字符串，默认 GBK。 */
  lenStr(charset?: 'GBK' | 'UTF-8' | 'ASCII'): string;
  /** u16 长度前缀的 GBK 字符串。 */
  shortStr(): string;
  /** 以 \0 结尾的 GBK 字符串。 */
  cstr(): string;
  /** 不移动位置查看 offset 处的字节。 */
  peek(offset: number): number;
  /** 原始载荷副本。 */
  raw(): Bytes;
  /** 十六进制预览。 */
  hex(): string;
}

/** 下行包构造器（小端序），所有写方法返回自身，可链式调用。 */
interface PacketWriter {
  u8(v: number): PacketWriter;
  i8(v: number): PacketWriter;
  u16(v: number): PacketWriter;
  i16(v: number): PacketWriter;
  u32(v: number): PacketWriter;
  i32(v: number): PacketWriter;
  i64(v: number): PacketWriter;
  f32(v: number): PacketWriter;
  /** 写 1 字节 0/1。 */
  bool(v: boolean): PacketWriter;
  /** 写入原始字节：字节数组、Uint8Array、数字数组或另一个 writer。 */
  bytes(data: BytesLike): PacketWriter;
  /** 写入 n 个 0。 */
  zero(n: number): PacketWriter;
  /** 固定宽度字符串，超长截断（保留 \0），不足补 0，默认 GBK。 */
  fixedStr(s: string, width: number, charset?: 'GBK' | 'UTF-8' | 'ASCII'): PacketWriter;
  /** u32 长度 + 字符串字节（不含 \0），默认 GBK。 */
  lenStr(s: string, charset?: 'GBK' | 'UTF-8' | 'ASCII'): PacketWriter;
  /** u16 长度 + GBK 字符串。 */
  shortStr(s: string): PacketWriter;
  /** GBK 字符串 + \0。 */
  cstr(s: string): PacketWriter;
  /** 回填指定位置的 u8。 */
  setU8(offset: number, v: number): PacketWriter;
  /** 回填指定位置的 u16（先写占位、最后填数量时使用）。 */
  setU16(offset: number, v: number): PacketWriter;
  /** 回填指定位置的 u32。 */
  setU32(offset: number, v: number): PacketWriter;
  /** 当前长度（也是下一个写入位置）。 */
  length(): number;
  /** 导出字节数组。 */
  toBytes(): Bytes;
  /** 十六进制预览。 */
  hex(): string;
}

/** Java 字节数组（可按下标读取，元素为 -128..127）。 */
interface Bytes { readonly length: number; [index: number]: number; }
/** 可作为载荷发送的数据。 */
type BytesLike = PacketWriter | Bytes | Uint8Array | number[] | null | undefined;

/** 创建一个新的下行包构造器。 */
declare function writer(): PacketWriter;
/** 用字节数组创建读取器（解析嵌套结构时使用）。 */
declare function reader(data: BytesLike): PacketReader;

// ============================================================================
// 存档
// ============================================================================

/** 数据库中的一行（camelCase 字段名）。修改字段即标记为待保存。 */
interface Row { [column: string]: any; }

/** 物品行（character_items），键 [space, slot]。 */
interface ItemRow extends Row {
  characterId: number;
  /** 空间：0=背包（含穿戴栏、金币、复活币） 1=个人仓库 2=账号金库 3=时装 …（脚本约定） */
  space: number;
  slot: number;
  itemId: number;
  count: number;
  /** 强化等级。 */
  upgrade: number;
  durability: number;
  /** 品级 0=最下级 1=下级 2=中级 3=上级 4=最上级。 */
  grade: number;
  amplifyType: number;
  amplifyValue: number;
  seal: number;
  locked: number;
  /** 到期时间（unix 秒），0 为永久。 */
  expireAt: number;
  extra: Bytes | null;
}

/** 技能行（character_skills），键 [tree, skillId]。 */
interface SkillRow extends Row { characterId: number; tree: number; skillId: number; level: number; slot: number; }
/** 任务行（character_quests），键 [questId]。state 1=进行中 2=已完成。 */
interface QuestRow extends Row { characterId: number; questId: number; state: number; progress: number; slot: number; }
/** 副本进度行（character_dungeons），键 [dungeonId]。 */
interface DungeonRow extends Row { characterId: number; dungeonId: number; maxDifficulty: number; clearCount: number; bestRank: number; bestTimeMs: number; }

/**
 * 子表行集合（某角色名下的一张表），按主键升序。
 * 键：物品 [space, slot]、技能 [tree, skillId]、任务 [questId]、副本 [dungeonId]。
 */
interface RowSet<R extends Row = Row> {
  /** 按键取一行，例：items.get(0, 9)。不存在返回 null。 */
  get(...keys: number[]): R | null;
  /** 是否存在。 */
  has(...keys: number[]): boolean;
  /** 新增或修改一行：items.put([0, 9], { itemId: 27000, count: 1 })。返回该行。 */
  put(keys: number[], values: Partial<R>): R;
  /** 删除一行，返回是否存在。 */
  remove(...keys: number[]): boolean;
  /** 把一行移动到新键（目标有行则互换）：items.move([0, 9], [0, 10])。 */
  move(from: number[], to: number[]): void;
  /** 全部行（按键升序）。 */
  list(): R[];
  /** 第一个键等于 first 的全部行，例：items.where(0) 为背包空间全部物品。 */
  where(first: number): R[];
  /** 行数。 */
  size(): number;
  /** 删除全部行。 */
  clear(): void;
}

/** 角色标志位（新手引导、隐藏副本解锁、称号……）。kind 为分类字符串。 */
interface FlagSet {
  /** 是否设置。例：flags.has('tutorial', 30) */
  has(kind: string, flagId: number): boolean;
  /** 取值（未设置为 0）。 */
  get(kind: string, flagId: number): number;
  /** 设置（默认值 1）。 */
  set(kind: string, flagId: number, value?: number): void;
  /** 清除。 */
  remove(kind: string, flagId: number): boolean;
  /** 某分类下所有已设置的编号（升序）。 */
  list(kind: string): number[];
  /** 全部分类。 */
  kinds(): string[];
}

/** JSON 扩展存储：任意新进展无需改表即可持久化。 */
interface KvStore {
  /** 读取（不存在返回 def）。 */
  get<T = any>(key: string, def?: T): T;
  /** 写入任意可 JSON 序列化的值。 */
  set(key: string, value: any): void;
  has(key: string): boolean;
  remove(key: string): void;
  keys(): string[];
}

/** 角色存档 `s.ch`：直接读写 characters 表字段，子表通过集合访问。 */
interface Character extends Row {
  readonly id: number;
  readonly accountId: number;
  slot: number;
  displayOrder: number;
  name: string;
  /** 职业：0=鬼剑士 1=格斗家 2=神枪手 3=魔法师 4=圣职者 5=女枪手。 */
  job: number;
  /** 转职。 */
  growType: number;
  awakening: number;
  level: number;
  exp: number;
  gold: number;
  sp: number;
  tp: number;
  /** 所在城镇。 */
  village: number;
  /** 所在区域。 */
  area: number;
  posX: number;
  posY: number;
  direction: number;
  /** 已用疲劳。 */
  fatigueUsed: number;
  fatigueMax: number;
  fatigueBuff: number;
  /** 上次疲劳重置的游戏日（server.gameDay()）。 */
  fatigueResetDay: number;
  /** 健康度 0..100（100 无虚弱）。 */
  stamina: number;
  staminaUpdatedAt: number;
  winPoint: number;
  pvpGrade: number;
  pvpPoint: number;
  bonusStr: number;
  bonusVit: number;
  bonusInt: number;
  bonusSpr: number;
  tutorialDone: number;
  expertJob: number;
  expertLevel: number;
  expertExp: number;
  skillTree: number;
  lastDgnVillage: number;
  lastDgnArea: number;
  lastDgnX: number;
  lastDgnY: number;
  playSeconds: number;
  /** 物品，键 [space, slot]。 */
  readonly items: RowSet<ItemRow>;
  /** 技能，键 [tree, skillId]。 */
  readonly skills: RowSet<SkillRow>;
  /** 任务，键 [questId]。 */
  readonly quests: RowSet<QuestRow>;
  /** 副本进度，键 [dungeonId]。 */
  readonly dungeons: RowSet<DungeonRow>;
  /** 标志位。 */
  readonly flags: FlagSet;
  /** JSON 扩展存储。 */
  readonly kv: KvStore;
}

/** 账号存档 `s.account`（点券 cera 属于账号）。 */
interface Account extends Row {
  readonly id: number;
  readonly username: string;
  /** 0=玩家 1=GM 2=超级管理员。 */
  readonly role: number;
  readonly status: number;
  /** 点券。 */
  cera: number;
  /** 代币券。 */
  ceraPoint: number;
  maxSlots: number;
  readonly isGm: boolean;
  readonly isAdmin: boolean;
  /** 客户端设置：settings.gameOptions（210）、settings.keyBindings（211/235），字节数组。 */
  readonly settings: Row;
  readonly kv: KvStore;
}

// ============================================================================
// 会话
// ============================================================================

/** 当前会话（处理函数第一个参数）。 */
interface Session {
  readonly id: number;
  /** 'CHANNEL' | 'BRIDGE'。 */
  readonly scope: string;
  /** 本地监听端口。 */
  readonly port: number;
  /** 频道号（网关会话为 0）。 */
  readonly channelId: number;
  readonly channelName: string;
  readonly remoteIp: string;
  readonly connectedAt: number;
  /** 已登录账号，未登录为 null。 */
  readonly account: Account | null;
  readonly accountId: number;
  /** 当前角色存档，未选角色为 null。 */
  readonly ch: Character | null;
  readonly isGm: boolean;
  readonly closed: boolean;
  /** 会话临时状态（副本实例、翻牌状态……），断线即丢弃；需要持久化的请写进 s.ch / kv。 */
  data: any;

  /** 发送一帧：cls 0=通知 1=命令应答。 */
  send(cls: number, id: number, data?: BytesLike): void;
  /** 发送通知帧（cls=0）。 */
  notify(id: number, data?: BytesLike): void;
  /** 发送命令应答帧（cls=1）。 */
  reply(id: number, data?: BytesLike): void;
  /** 发送原始字节（不加帧头）。 */
  raw(data: BytesLike): void;
  /** 断开连接。 */
  close(reason?: string): void;

  /** 校验游戏登录（账号 + 票据或密码），成功返回账号 id，失败抛出错误。 */
  verifyLogin(username: string, secret: string): number;
  /** 绑定账号到会话（默认踢掉该账号其他频道连接），返回账号存档。 */
  login(accountId: number, kickOthers?: boolean): Account;
  /** 载入角色存档（校验归属；该角色在别处在线会先保存并断开对方）。 */
  selectCharacter(characterId: number): Character;
  /** 保存并卸载当前角色（返回选角界面时调用）。 */
  unselectCharacter(): void;
  /** 立即保存（通常不需要，处理结束会自动保存）。 */
  flush(): void;

  /** 延时执行（在本会话线程，结束后自动保存），返回定时器编号。 */
  setTimeout(fn: () => void, ms: number): number;
  /** 周期执行（最小 50ms）。 */
  setInterval(fn: () => void, ms: number): number;
  clearTimer(id: number): void;
  /** 清除本会话全部定时器。 */
  clearTimers(): void;
}

/** 其他会话的受限视图：可发包、读基础信息；修改对方存档请用 post。 */
interface RemoteSession {
  readonly id: number;
  readonly scope: string;
  readonly channelId: number;
  readonly accountId: number;
  readonly username: string | null;
  readonly characterId: number;
  readonly characterName: string | null;
  readonly level: number;
  readonly job: number;
  readonly village: number;
  readonly area: number;
  readonly posX: number;
  readonly posY: number;
  readonly closed: boolean;
  send(cls: number, id: number, data?: BytesLike): void;
  notify(id: number, data?: BytesLike): void;
  reply(id: number, data?: BytesLike): void;
  /** 发送原始字节（不加帧头，调用方自行组帧；例如 require('proto').zlibFrame(...) 的结果）。 */
  raw(data: BytesLike): void;
  /** 在对方会话线程执行公共库函数：lib.fn(对方s, ...args)。 */
  post(lib: DnfLibraryName | string, fn: string, ...args: any[]): void;
  kick(reason?: string): void;
}

// ============================================================================
// 全局对象
// ============================================================================

/** 频道信息（server.config.channels 的元素；来自数据库 server_channels，控制台可改、运行时生效）。 */
interface ChannelInfo {
  /** 频道号（客户端以 "Channel N" 匹配映射）。 */
  id: number;
  /** 监听端口。 */
  port: number;
  /** 频道显示名。 */
  name: string;
  /** 最大人数。 */
  maxUsers: number;
  /** 当前在线角色数。 */
  users: number;
  /** 频道类型：'normal' 普通 / 'pvp' 决斗频道。 */
  type: 'normal' | 'pvp' | string;
  /** 频道最终对外 IPv4：频道地址覆盖优先，否则继承服务器（域名已解析）；解析从未成功时为空串。 */
  host: string;
  /** 是否启用（配置）。 */
  enabled: boolean;
  /** 是否正在监听（运行中）。下发给客户端的频道列表只应包含运行中的频道。 */
  running: boolean;
}

/** 服务端配置（server.config）。 */
interface ServerConfigInfo {
  /** 服务器名称。 */
  serverName: string;
  /** 对外地址模式：'fixed' 固定 IP / 'ddns' 域名。 */
  publicHostMode: 'fixed' | 'ddns' | string;
  /** 对外地址值（IPv4 或域名）。 */
  publicHostValue: string;
  /** 服务器对外 IPv4（ddns 时为定时解析的结果，失败保留上次结果）。 */
  publicIp: string;
  /** 兼容旧脚本：等于 publicIp。 */
  publicHost: string;
  /** 对外 Web 地址（无尾斜杠），例如 http://dnf.example.com:8080。 */
  webUrl: string;
  /** 服务器组号。 */
  serverGroup: number;
  /** UDP 端口。 */
  udpPort: number;
  /** 网关端口列表（修改需重启）。 */
  bridgePorts: number[];
  /** 全部频道（含未启用/未运行的，按排序）。 */
  channels: ChannelInfo[];
}

/** 服务端全局功能。 */
interface ServerApi {
  /** 当前毫秒时间戳。 */
  readonly now: number;
  /** 当前 unix 秒。 */
  readonly unix: number;
  /** 脚本仓库代次（每次保存脚本 +1）。 */
  readonly generation: number;
  /** 在线角色数。 */
  readonly online: number;
  /** 服务端配置（每次访问都是最新值）。 */
  readonly config: ServerConfigInfo;
  /** 已选择角色的在线会话。 */
  sessions(): RemoteSession[];
  session(id: number): RemoteSession | null;
  byCharacter(characterId: number): RemoteSession | null;
  byName(characterName: string): RemoteSession | null;
  /** 广播给在线角色（channelId 为 0 时全服），返回发送数。 */
  broadcast(cls: number, id: number, data: BytesLike, channelId?: number): number;
  /** 在指定会话线程执行公共库函数。 */
  post(sessionId: number, lib: DnfLibraryName | string, fn: string, ...args: any[]): boolean;
  /** 全局延时任务（在当前线程执行）。 */
  setTimeout(fn: () => void, ms: number): number;
  setInterval(fn: () => void, ms: number): number;
  clearTimer(id: number): void;
  /** 全局共享数据（内存，跨线程；值经 JSON 复制）。 */
  sharedGet<T = any>(key: string, def?: T): T;
  sharedSet(key: string, value: any): void;
  /** 原子比较并写入：当前值（按 JSON 比较）等于 expected 时写入 value 并返回 true；expected 传 null 表示「键不存在」，value 传 null 表示删除。 */
  sharedCompareAndSet(key: string, expected: any, value: any): boolean;
  /** 读取服务端数据目录（data/）下的文本文件，默认 GBK；不存在返回 null。 */
  readDataFile(name: string, charset?: string): string | null;
  /** 持久化的全局数据（server_kv 表）。 */
  kvGet<T = any>(key: string, def?: T): T;
  kvSet(key: string, value: any): void;
  /** 游戏日序号（北京时间 06:00 为日界线）。 */
  gameDay(unixSeconds?: number): number;
}

/** 角色主表行（列表用）。 */
interface CharacterRow extends Row { id: number; accountId: number; slot: number; name: string; job: number; growType: number; level: number; }

/** 数据库访问。当前角色请用 s.ch（自动保存）。 */
interface DbApi {
  /** 账号下未删除的角色（按 displayOrder, slot, id）。 */
  characters(accountId: number): CharacterRow[];
  /** 读取某角色某空间的物品（只读快照，用于选角界面外观）。 */
  items(characterId: number, space?: number): ItemRow[];
  /** 角色名是否已存在。 */
  nameExists(name: string): boolean;
  /** 创建角色，返回角色 id。values 为 characters 字段（camelCase）。 */
  createCharacter(accountId: number, values: Partial<Character>): number;
  /** 软删除角色。 */
  deleteCharacter(characterId: number): void;
  /** 读取角色主表（snake_case 字段）。 */
  character(characterId: number): Row | null;
  /** 参数化查询，返回行数组（列名同数据库）。例：db.query('SELECT * FROM mails WHERE character_id = ?', s.ch.id) */
  query(sql: string, ...params: any[]): Row[];
  /** 查询单行。 */
  queryOne(sql: string, ...params: any[]): Row | null;
  /** 执行增删改，返回影响行数。 */
  exec(sql: string, ...params: any[]): number;
  /** 执行 INSERT 并返回自增主键。 */
  insert(sql: string, ...params: any[]): number;
  /** 事务：回调内的数据库操作要么全部成功，要么在抛错时全部回滚；返回回调的返回值。 */
  tx<T>(fn: () => T): T;
}

/** PVF 标签段。 */
interface PvfNode {
  /** 标签名（小写，不含方括号）。 */
  readonly name: string;
  /** 值（数字或字符串；<n::key> 已解析为中文）。 */
  readonly values: any[];
  /** 块状标签的子标签。 */
  readonly children: PvfNode[];
  size(): number;
  num(i: number, def?: number): number;
  dbl(i: number, def?: number): number;
  str(i: number, def?: string): string;
  nums(): number[];
  strs(): string[];
  child(name: string): PvfNode | null;
  childrenOf(name: string): PvfNode[];
}

/** 解析后的 PVF 脚本文件。 */
interface PvfScript {
  readonly path: string;
  readonly sections: PvfNode[];
  has(tag: string): boolean;
  /** 第一个同名顶层标签，例：get('[minimum level]') 或 get('minimum level')。 */
  get(tag: string): PvfNode | null;
  all(tag: string): PvfNode[];
  num(tag: string, def?: number): number;
  dbl(tag: string, def?: number): number;
  str(tag: string, def?: string): string;
  values(tag: string): any[];
}

/** Script.pvf 访问 + 静态目录（pvf.items / pvf.quests …，见 PvfCatalogMap）。 */
interface PvfApi extends PvfCatalogMap {
  readonly loaded: boolean;
  /** 已注册的静态目录名称。 */
  readonly catalogNames: string[];
  exists(path: string): boolean;
  /** 原始文本。 */
  text(path: string): string | null;
  /** 解析后的脚本（带缓存）。例：pvf.script('character/swordman/swordman.chr') */
  script(path: string): PvfScript | null;
  /** .lst 列表：{ 编号: 完整路径 }。 */
  lst(path: string): { [id: string]: string };
  /** 字符串表取值：string(3, 'name_45438')。 */
  string(table: number, key: string): string | null;
  /** 解析 '<3::name_45438>' 为中文。 */
  resolve(link: string): string;
}

/** 静态目录类型（详见 docs/PVF_CATALOGS.md）。 */
interface PvfCatalogMap {
  /** 物品目录：装备 + 可堆叠物品。 */
  readonly items: ItemCatalog;
  /** 职业、属性、经验表、技能。 */
  readonly jobs: JobCatalog;
  /** 任务目录。 */
  readonly quests: QuestCatalog;
  /** 副本、地图、副本实例、经验公式。 */
  readonly dungeons: DungeonCatalog;
  /** 怪物与掉落。 */
  readonly monsters: MonsterCatalog;
  /** 城镇、赛丽亚房间、返回点。 */
  readonly towns: TownCatalog;
  /** 服务端规则（data/ 目录配置 + SP/经验/体力/时间规则）。 */
  readonly rules: RulesCatalog;
  /** NPC 与 NPC 商店。 */
  readonly npcs: NpcCatalog;
  /** 杂项（教程、经验参数）。 */
  readonly etc: EtcCatalog;
}

/** 物品编号 + 数量。 */
interface ItemCount {
  /** 物品编号（注明处 0 = 金币）。 */
  readonly itemId: number;
  /** 数量。 */
  readonly count: number;
}

/** 物品定义。 */
interface ItemDef {
  /** 物品编号。 */
  readonly id: number;
  /** 中文名（可能为空串）。 */
  readonly name: string;
  /** 说明（[explain] / [flavor text]）。 */
  readonly explain: string;
  /** PVF 路径。 */
  readonly path: string;
  /** "equipment" 或 "stackable"。 */
  readonly kind: 'equipment' | 'stackable';
  /** 分类键（weapon/armor/accessory/title/avatar/creature/artifact/equipOther/consumable/material/expertMaterial/recipe/quest/legacy/cash/card/other）。 */
  readonly category: string;
  /** [equipment type] 原值（如 "[coat]"），可堆叠物品为空串。 */
  readonly equipType: string;
  /** [equipment type] 后的数字，无则 -1。 */
  readonly equipTypeCode: number;
  /** [stackable type] 原值（如 "[waste]"），装备为空串。 */
  readonly stackableType: string;
  /** [stackable type] 后的数字，无则 -1。 */
  readonly stackableTypeCode: number;
  /** 穿戴栏位（tab=3 槽位）：武器 9、称号 10、上衣 11、头肩 12、下装 13、鞋 14、腰带 15、项链 16、手镯 17、戒指 18；时装 0..8；宠物 19、宠物装备 20..22；非装备 -1。 */
  readonly wearSlot: number;
  /** 背包页签（C# 行为：固定 0 主背包）。 */
  readonly invTab: number;
  /** 主背包起始槽位（装备 9、消耗品 41、材料 73、副职材料 105、任务 137）。 */
  readonly slotStart: number;
  /** 主背包结束槽位（40 / 72 / 104 / 136 / 168）。 */
  readonly slotEnd: number;
  /** A12 物品空间：0 主背包、1 时装栏、7 宠物栏（仅参考）。 */
  readonly space: number;
  /** A12 空间内起始槽位。 */
  readonly spaceSlotStart: number;
  /** A12 空间内结束槽位。 */
  readonly spaceSlotEnd: number;
  /** 是否任务物品。 */
  readonly isQuestItem: boolean;
  /** [minimum level]。 */
  readonly minLevel: number;
  /** [rarity] 0 普通 1 高级 2 稀有 3 神器 4 史诗 5 勇者。 */
  readonly rarity: number;
  /** [grade] 装备等级档（强化费用/分解用）。 */
  readonly grade: number;
  /** 最大耐久（装备缺省 30，可堆叠 0）。 */
  readonly durability: number;
  /** [price] 商店购买价（金币）。 */
  readonly price: number;
  /** [value] 回收基础价（金币）。 */
  readonly value: number;
  /** [creation rate] 随机掉落权重（时装/宠物/称号为 0）。 */
  readonly creationRate: number;
  /** 堆叠上限（装备 1，可堆叠缺省 1000000）。 */
  readonly stackLimit: number;
  /** 可用职业（"all"、"swordman"、"at gunner" …）。 */
  readonly usableJobs: string[];
  /** 可用职业位掩码（bit0 鬼剑士 … bit6，all = 0x7F）。 */
  readonly usableJobMask: number;
  /** [attach type] 原值（如 "[free]"、"[trade]"、"[sealing]"）。 */
  readonly attachType: string;
  /** [item group name]。 */
  readonly itemGroup: string;
  /** [weight]（克）。 */
  readonly weight: number;
  /** [sub type]，无则 -1。 */
  readonly subType: number;
  /** 图标 IMG 路径（如 "Item/IconArmor.img"）。 */
  readonly iconImg: string;
  /** 图标帧号，无则 -1。 */
  readonly iconFrame: number;
  /** 不可分解。 */
  readonly impossibleDisjoint: boolean;
  /** 以点券/勋章等其它货币计价。 */
  readonly otherCurrency: boolean;
  /** 是否装备。 */
  isEquipment(): boolean;
  /** 是否可堆叠物品。 */
  isStackable(): boolean;
  /** 稀有度截断到 0..5。 */
  commerceRarity(): number;
  /** 出售/分解用价值（[value]，缺失时退回 [price]）。 */
  commerceValue(): number;
  /** 职业 job 能否使用。 */
  usableBy(job: number): boolean;
  /** NPC 回收价（满耐久、1 个）。 */
  sellPrice(): number;
  /** NPC 回收价：单价 = value × 比例 / 1000，装备按当前/最大耐久折算，再乘数量。 */
  sellPrice(curDurability: number, count: number): number;
  /** 修理缺失 durabilityMissing 点耐久的费用（强化 +0）。 */
  repairCost(durabilityMissing: number): number;
  /** 修理到满耐久的费用（按强化等级乘 upgrade.etc 修理倍率）。 */
  repairCostAt(curDurability: number, upgrade: number): number;
  /** 能否丢弃。 */
  canDestroy(): boolean;
  /** 能否 NPC 分解。 */
  canDisjoint(): boolean;
  /** 从 currentLevel 强化到下一级的报价与规则，不可强化返回 null。 */
  upgradeRule(currentLevel: number): UpgradeQuote | null;
  /** 强化失败结果码：1 保持、2 降级、3 破坏。 */
  upgradeFailureResult(currentLevel: number): number;
  /** 强化破坏时的额外补偿数量（A12）。 */
  upgradeDestructionBonus(level: number): number;
  /** 掷一次分解产出（[0] 为晶块，可能有 [1] 额外产物）。 */
  rollDisjoint(alwaysJackpot: boolean): ItemCount[];
}

/** 强化报价（etc/upgrade.etc）。 */
interface UpgradeQuote {
  /** 当前强化等级。 */
  readonly currentLevel: number;
  /** 金币费用。 */
  readonly gold: number;
  /** 失败概率（十万分率）。成功判定：random(100000) >= failureProbability。 */
  readonly failureProbability: number;
  /** 成功率（百分比）。 */
  readonly successRate: number;
  /** 失败惩罚：1 保持、2 降级、3 破坏。 */
  readonly penalty: number;
  /** 降级级数。 */
  readonly downgrade: number;
  /** 强化材料物品编号。 */
  readonly material: number;
  /** 材料数量。 */
  readonly materialCount: number;
  /** 稀有度破坏等级（-1 未配置）。 */
  readonly destroyLevel: number;
  /** 稀有度最大强化等级（-1 未配置）。 */
  readonly maxLevel: number;
  /** 失败最终结果码（达到破坏等级为 3）。 */
  readonly failureResult: number;
  /** 失败后的强化等级。 */
  readonly levelAfterFailure: number;
  /** 成功后达到全服公告等级。 */
  readonly notice: boolean;
  /** 已达最大强化等级。 */
  atMax(): boolean;
  /** 掷一次，true = 成功。 */
  roll(): boolean;
}

/** 物品分类统计。 */
interface ItemCategoryInfo {
  /** 分类键。 */
  readonly key: string;
  /** 中文名。 */
  readonly name: string;
  /** 可检索物品数。 */
  readonly count: number;
}

/** 物品目录 pvf.items。 */
interface ItemCatalog {
  /** 按编号取物品，不存在返回 null。 */
  get(id: number): ItemDef | null;
  /** 是否存在（0 = 金币视为存在）。 */
  exists(id: number): boolean;
  /** 物品总数。 */
  size(): number;
  /** 全部物品（按编号）。 */
  all(): ItemDef[];
  /** 检索（只含有名称且不含“不使用”的物品）。query 匹配名称或编号；其余参数 null/-1 表示不限；limit 缺省 200，最大 1000。 */
  search(query: string | null, category: string | null, minLevel: number | null, maxLevel: number | null,
         rarity: number | null, offset: number | null, limit: number | null): ItemDef[];
  /** 与 search 相同条件的总数。 */
  count(query: string | null, category: string | null, minLevel: number | null, maxLevel: number | null, rarity: number | null): number;
  /** 随机装备（按 [creation rate] 加权，稀有度向下回退），无结果 null。 */
  randomEquipment(minLv: number, maxLv: number, rarity: number): ItemDef | null;
  /** 分类键列表。 */
  categories(): string[];
  /** 分类中文名。 */
  categoryName(key: string): string;
  /** 分类统计。 */
  categoryInfos(): ItemCategoryInfo[];
  /** NPC 回收比例（千分率，pricetable.tbl）。 */
  sellRatePermille(): number;
  /** 强化规则可用。 */
  upgradeAvailable(): boolean;
  /** 强化表行数。 */
  upgradeSteps(): number;
  /** 分解规则可用。 */
  disjointAvailable(): boolean;
  /** 分解基础产物（无色小晶块 3037）。 */
  disjointCubeItem(): number;
  /** 预热（构建全部索引）。 */
  warmUp(): void;
}

/** 职业定义。 */
interface JobDef {
  /** 职业编号 0..5。 */
  readonly job: number;
  /** [job] 标签（"swordman" …）。 */
  readonly tag: string;
  /** 中文名。 */
  readonly name: string;
  /** .chr 路径。 */
  readonly path: string;
  /** 各转职名称（下标 = growType）。 */
  readonly growTypeNames: string[];
  /** 技能列表路径。 */
  readonly skillListPath: string;
  /** 转职数量。 */
  growTypeCount(): number;
  /** 转职名称。 */
  growTypeName(growType: number): string;
}

/** 职业基础属性（PVF 原值；*10 字段为 87 字节属性块写入值）。 */
interface JobStats {
  readonly job: number;
  readonly growType: number;
  readonly level: number;
  /** HP 上限。 */
  readonly hpMax: number;
  /** MP 上限。 */
  readonly mpMax: number;
  /** 力量。 */
  readonly strength: number;
  /** 体力。 */
  readonly vitality: number;
  /** 智力。 */
  readonly intelligence: number;
  /** 精神。 */
  readonly spirit: number;
  /** 火抗。 */
  readonly fireResistance: number;
  /** 冰抗。 */
  readonly waterResistance: number;
  /** 暗抗。 */
  readonly darkResistance: number;
  /** 光抗。 */
  readonly lightResistance: number;
  /** 负重上限（克）。 */
  readonly inventoryLimit: number;
  /** HP 回复。 */
  readonly hpRegen: number;
  /** MP 回复。 */
  readonly mpRegen: number;
  /** 移动速度。 */
  readonly moveSpeed: number;
  /** 攻击速度。 */
  readonly attackSpeed: number;
  /** 施放速度。 */
  readonly castSpeed: number;
  /** 硬直。 */
  readonly hitRecovery: number;
  /** 跳跃力。 */
  readonly jumpPower: number;
  /** 体重（克）。 */
  readonly weight: number;
  /** [jump speed]。 */
  readonly jumpSpeed: number;
  /** 属性块 [0..3] i32。 */ readonly hpMax10: number;
  /** 属性块 [4..7] i32。 */ readonly mpMax10: number;
  /** 属性块 [8..9] u16。 */ readonly strength10: number;
  /** 属性块 [10..11] u16。 */ readonly vitality10: number;
  /** 属性块 [12..13] u16。 */ readonly intelligence10: number;
  /** 属性块 [14..15] u16。 */ readonly spirit10: number;
  /** 属性块 [16..17] i16。 */ readonly fireResistance10: number;
  /** 属性块 [18..19] i16。 */ readonly waterResistance10: number;
  /** 属性块 [20..21] i16。 */ readonly darkResistance10: number;
  /** 属性块 [22..23] i16。 */ readonly lightResistance10: number;
  /** 属性块 [58..61] i32。 */ readonly inventoryLimit10: number;
  /** 属性块 [62..63] i16。 */ readonly hpRegen10: number;
  /** 属性块 [64..65] i16。 */ readonly mpRegen10: number;
  /** 属性块 [66..69] i32。 */ readonly moveSpeed10: number;
  /** 属性块 [70..71] u16。 */ readonly attackSpeed10: number;
  /** 属性块 [72..73] u16。 */ readonly castSpeed10: number;
  /** 属性块 [74..75] i16。 */ readonly hitRecovery10: number;
  /** 属性块 [76..77] i16。 */ readonly jumpPower10: number;
  /** 属性块 [78..81] i32。 */ readonly weight10: number;
  /** 87 字节属性块（stamina 写入 [82]）；可选附加四维（整数点）。可直接 writer.raw(...)。 */
  statBlob(stamina: number, bonusStr?: number, bonusVit?: number, bonusInt?: number, bonusSpr?: number): any;
}

/** 技能编号 + 等级（+ 默认快捷栏槽位，255 = 不入栏）。 */
interface SkillLevel {
  readonly skillId: number;
  readonly level: number;
  readonly slot: number;
}

/** 技能定义。 */
interface SkillDef {
  /** 技能编号。 */
  readonly id: number;
  /** 职业。 */
  readonly job: number;
  /** 中文名。 */
  readonly name: string;
  /** .skl 路径。 */
  readonly path: string;
  /** [type] 原值（"[active]" / "[passive]"）。 */
  readonly type: string;
  /** 主动技能。 */
  readonly isActive: boolean;
  /** [skill class] 0..4（调色板组）。 */
  readonly skillClass: number;
  /** [required level]。 */
  readonly requiredLevel: number;
  /** [required level range]（计算时至少按 1）。 */
  readonly levelStep: number;
  /** [maximum level]。 */
  readonly maxLevel: number;
  /** 是否有 [growtype maximum level]。 */
  readonly hasGrowTypeMaxLevel: boolean;
  /** 各转职最大等级（5 项）。 */
  readonly growTypeMaxLevels: number[];
  /** 各转职 SP 折扣百分比（5 项）。 */
  readonly growTypeFitness: number[];
  /** [purchase cost]。 */
  readonly purchaseCost: number;
  /** C# ConsumeSp 回退值（缺省 20）。 */
  readonly consumeSp: number;
  /** 前置技能。 */
  readonly preRequired: SkillLevel[];
  /** 图标 IMG。 */
  readonly iconImg: string;
  /** 图标帧。 */
  readonly iconFrame: number;
  /** 该转职最大等级（0 = 不能学）。 */
  maxLevelFor(growType: number): number;
  /** 该转职可学。 */
  availableFor(growType: number): boolean;
  /** 学习一级消耗 SP。 */
  spCost(growType: number): number;
  /** 从 currentLevel 升级所需角色等级。 */
  requiredLevelAt(currentLevel: number): number;
  /** 是否满足 SP/等级/上限（不含前置）。 */
  canLearn(growType: number, charLevel: number, currentLevel: number, sp: number): boolean;
  /** 第一个未满足的前置技能（learned 为已学列表），全部满足返回 null。 */
  missingPreRequired(learned: SkillLevel[]): SkillLevel | null;
  /** 以并列数组检查前置技能。 */
  preRequiredMet(ids: number[], levels: number[]): boolean;
}

/** 职业目录 pvf.jobs。 */
interface JobCatalog {
  /** 职业定义。 */
  get(job: number): JobDef | null;
  /** 全部职业。 */
  all(): JobDef[];
  /** 基础属性：初值 + (level-1) × 转职成长。 */
  stats(job: number, growType: number, level: number): JobStats;
  /** exptable.tbl 原始阈值（[i] = 升到 i+2 级所需累计经验）。 */
  expThresholds(): number[];
  /** 累计经验表，下标 = 等级（[0]=[1]=0）。 */
  expTable(): number[];
  /** 达到 level 级所需累计经验。 */
  expForLevel(level: number): number;
  /** 累计经验对应的等级（上限 60）。 */
  levelForExp(exp: number): number;
  /** 从当前等级按经验连续升级后的等级（C# NormalizeLevel）。 */
  normalizeLevel(level: number, exp: number): number;
  /** 等级上限 60。 */
  maxLevel(): number;
  /** 满级封顶后的可得经验。 */
  cappedExpGain(level: number, current: number, requested: number): number;
  /** 职业全部技能。 */
  skills(job: number): SkillDef[];
  /** 某转职可学的技能。 */
  skillsFor(job: number, growType: number): SkillDef[];
  /** 技能定义，不在职业技能表中返回 null。 */
  skill(job: number, skillId: number): SkillDef | null;
  /** .chr [initial value][skill] 原始列表。 */
  initialSkills(job: number): SkillLevel[];
  /** 新建角色自带技能（含后跳 169，slot 为默认快捷栏）。 */
  defaultSkills(job: number, growType: number): SkillLevel[];
  /** 转职获得的技能。 */
  growTypeSkills(job: number, growType: number): SkillLevel[];
  /** 学习新技能分配的槽位（0..5 后调色板，255 不入栏）。 */
  assignLearnSlot(job: number, skillId: number, occupied: number[]): number;
  /** 转职/奖励发放技能的槽位（0..11，255 不入栏）。 */
  assignGrantSlot(job: number, skillId: number, occupied: number[]): number;
  /** 分组调色板中第一个空闲槽，255 无。 */
  paletteSlot(skillClass: number, occupied: number[]): number;
}

/** [target character] 规则。 */
interface QuestTarget {
  readonly job: string;
  readonly growType: number;
  readonly secondGrowType: number;
}

/** 怪物掉落任务道具规则。 */
interface QuestMonsterDrop {
  readonly monsterId: number;
  readonly dungeonId: number;
  readonly difficulty: number;
  readonly itemId: number;
  readonly count: number;
  /** 概率（百分比）。 */
  readonly probPercent: number;
  /** 最多持有。 */
  readonly maxCount: number;
}

/** 通关奖励任务道具规则。 */
interface QuestClearDrop {
  readonly dungeonId: number;
  readonly difficulty: number;
  readonly itemId: number;
  readonly count: number;
  readonly probPercent: number;
  readonly maxCount: number;
}

/** 任务定义。 */
interface QuestDef {
  readonly id: number;
  readonly name: string;
  readonly path: string;
  /** 废弃任务。 */
  readonly isUnused: boolean;
  readonly exposedByNpc: boolean;
  readonly firstExposedByNpc: boolean;
  /** [event] 事件任务。 */
  readonly isEvent: boolean;
  /** 需要宠物种类，-1 无。 */
  readonly requiredCreatureKind: number;
  /** 需要 PVP 段位，0 无。 */
  readonly requiredPvpRank: number;
  /** [grade] 原值。 */
  readonly grade: string;
  /** [type] 原值（"[meet npc]"、"[hunt monster]" …）。 */
  readonly questType: string;
  readonly subType: number;
  /** [reward type]（"[item]"，含 "grow type" 为转职）。 */
  readonly rewardType: string;
  /** 难度首字母。 */
  readonly difficulty: string;
  readonly ignoreQuestLevelForExp: boolean;
  /** 接取 NPC。 */
  readonly npcIndex: number;
  /** 交付 NPC。 */
  readonly completeNpcIndex: number;
  readonly minLevel: number;
  readonly maxLevel: number;
  /** [job] 原值（"[all]" …）。 */
  readonly job: string;
  /** [grow type]，-1 不限。 */
  readonly growType: number;
  readonly targetCharacters: QuestTarget[];
  readonly exceptionalGrowTypes: number[];
  /** 金币倍率（百分比）。 */
  readonly goldMultiple: number;
  /** [int data]。 */
  readonly intData: number[];
  /** 全部前置任务。 */
  readonly preRequiredQuests: number[];
  /** 前置任务分组（任意一组全部完成即可）。 */
  readonly preRequiredQuestGroups: number[][];
  /** 互斥任务。 */
  readonly collisionQuests: number[];
  /** 接取时发放的道具。 */
  readonly dependGiveItems: ItemCount[];
  /** 奖励物品。 */
  readonly rewardItems: ItemCount[];
  /** 奖励原始整数。 */
  readonly rewardRawInts: number[];
  /** 可选奖励。 */
  readonly selectRewardItems: ItemCount[];
  readonly monsterRewardItems: QuestMonsterDrop[];
  readonly clearRewardItems: QuestClearDrop[];
  /** 可重复（repeat/daily）。 */
  isRepeatable(): boolean;
  /** 转职任务。 */
  isGrowTypeReward(): boolean;
  /** 转职任务的新 growType，否则 -1。 */
  rewardGrowType(): number;
}

/** 已完成任务位图分组。 */
interface QuestBucket {
  /** 分组号 0..9。 */
  readonly index: number;
  /** 64 字节位图（writer.raw(mask)）。 */
  readonly mask: any;
}

/** 任务目录 pvf.quests。 */
interface QuestCatalog {
  get(id: number): QuestDef | null;
  exists(id: number): boolean;
  all(): QuestDef[];
  size(): number;
  /** 按名称/编号检索。 */
  search(query: string | null, offset: number, limit: number): QuestDef[];
  count(query: string | null): number;
  /** 可接任务（规则同 C# GetAvailableQuestIds）。 */
  available(job: number, growType: number, level: number, cleared: number[], active: number[]): QuestDef[];
  /** 可接任务编号。 */
  availableIds(job: number, growType: number, level: number, cleared: number[], active: number[]): number[];
  /** 职业/转职匹配。 */
  matchesJob(quest: QuestDef, job: number, growType: number): boolean;
  /** 任务经验。 */
  expReward(quest: QuestDef, level: number): number;
  /** 任务金币（explicitGold 为 [gold multiple] 不适用时的显式金币）。 */
  goldReward(quest: QuestDef, level: number, explicitGold?: number): number;
  /** 打包 trigger。 */
  packTrigger(c0: number, c1: number, c2: number): number;
  /** 拆分 trigger → [c0, c1, c2]。 */
  unpackTrigger(value: number): number[];
  /** 接任务时的初始 trigger。 */
  initialTrigger(quest: QuestDef): number;
  /** 应用客户端进度标志（0/16/32/64/1）。 */
  applyProgressFlag(current: number, flag: number): number;
  /** trigger 全部归零。 */
  triggerDone(trigger: number): boolean;
  /** questmappingtable：任务 → 位序号，-1 未映射。 */
  mapping(questId: number): number;
  mappingCount(): number;
  mappedQuests(): number[];
  /** 选角包已完成任务位图。 */
  clearedBuckets(cleared: number[]): QuestBucket[];
}

/** 网格坐标。 */
interface GridPos {
  readonly x: number;
  readonly y: number;
}

/** 副本定义。 */
interface DungeonDef {
  readonly id: number;
  readonly name: string;
  readonly path: string;
  readonly folderKey: string;
  /** 最低进入等级。 */
  readonly minLevel: number;
  /** 基准等级。 */
  readonly basisLevel: number;
  /** 经验倍率。 */
  readonly expIncreasingPoint: number;
  readonly gridWidth: number;
  readonly gridHeight: number;
  /** 门掩码（下标 y × gridWidth + x；bit0 右 bit1 上 bit2 左 bit3 下）。 */
  readonly cellGateMasks: number[];
  readonly startPositions: GridPos[];
  readonly bossPositions: GridPos[];
  readonly hasBossRoom: boolean;
  /** 门票物品（0 无）。 */
  readonly requiredItem: number;
  readonly requiredItemCount: number;
  readonly requiredItemConsume: boolean;
  readonly eventRequiredItem: number;
  readonly eventRequiredItemCount: number;
  readonly necessaryParty: number;
  /** 异次元分组（0 非异次元）。 */
  readonly dimensionGroup: number;
  readonly dailyEntryLimit: number;
  readonly dungeonType: string;
  readonly isTower: boolean;
  readonly isAltar: boolean;
  readonly isAncient: boolean;
  readonly isEvent: boolean;
  readonly isHell: boolean;
  readonly usesFatigue: boolean;
  readonly usesCof: boolean;
  /** 虚弱时可进入。 */
  readonly weaknessExempt: boolean;
  /** 格子门掩码。 */
  gateMask(x: number, y: number): number;
}

/** 地图刷怪点。 */
interface MapMonster {
  readonly spawnIndex: number;
  readonly monsterId: number;
  readonly minDifficulty: number;
  readonly x: number;
  readonly y: number;
  /** 0 普通 1 精英 2 超级精英 3 Boss。 */
  readonly role: number;
}

/** 地图被动对象。 */
interface MapObject {
  readonly index: number;
  readonly objectId: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** 地图定义。 */
interface MapDef {
  readonly id: number;
  readonly name: string;
  readonly path: string;
  readonly folderKey: string;
  readonly dungeonIds: number[];
  readonly isBossMap: boolean;
  readonly isStartCandidate: boolean;
  readonly isQuestOrSpecialMap: boolean;
  readonly capableGateMask: number;
  readonly monsters: MapMonster[];
  readonly npcs: number[];
  readonly passiveObjects: MapObject[];
}

/** 副本实例中的怪物。 */
interface DungeonMonster {
  /** 对象编号（从 100 起）。 */
  readonly objId: number;
  readonly spawnIndex: number;
  readonly monsterId: number;
  level: number;
  /** 0 普通 1 精英 2 超级精英 3 Boss。 */
  role: number;
  readonly x: number;
  readonly y: number;
  isBoss(): boolean;
}

/** 副本实例中的房间（可变）。 */
interface DungeonRoom {
  readonly x: number;
  readonly y: number;
  readonly mapId: number;
  readonly gateMask: number;
  readonly isStartRoom: boolean;
  readonly isBossRoom: boolean;
  /** 存活怪物（可增删）。 */
  readonly aliveMonsters: DungeonMonster[];
  /** 已击杀怪物。 */
  readonly killedMonsters: DungeonMonster[];
  /** 已破坏的被动对象编号。 */
  readonly destroyedObjects: number[];
  /** 已进入过。 */
  visited: boolean;
  /** 已清理。 */
  cleared: boolean;
  monster(objId: number): DungeonMonster | null;
  /** 击杀：移入 killedMonsters，清空时 cleared = true。 */
  killMonster(objId: number): DungeonMonster | null;
  /** 追加怪物（objId 自动分配）。 */
  addMonster(monsterId: number, level: number, role: number, x: number, y: number): DungeonMonster;
  isCleared(): boolean;
  aliveCount(): number;
  bossAlive(): boolean;
  destroyObject(objectId: number): void;
  isObjectDestroyed(objectId: number): boolean;
  /** dir：0 右 1 上 2 左 3 下。 */
  hasGate(dir: number): boolean;
}

/** 副本实例（只由创建它的会话线程使用）。 */
interface DungeonInstance {
  readonly dungeonId: number;
  readonly difficulty: number;
  readonly basisLevel: number;
  readonly expIncreasingPoint: number;
  readonly gridWidth: number;
  readonly gridHeight: number;
  readonly startX: number;
  readonly startY: number;
  /** 无 Boss 房为 255。 */
  readonly bossX: number;
  readonly bossY: number;
  readonly hasBossRoom: boolean;
  readonly rooms: DungeonRoom[];
  cleared: boolean;
  startTimeMs: number;
  killCount: number;
  totalScore: number;
  currentX: number;
  currentY: number;
  roomKey(x: number, y: number): number;
  room(x: number, y: number): DungeonRoom | null;
  startRoom(): DungeonRoom | null;
  bossRoom(): DungeonRoom | null;
  currentRoom(): DungeonRoom | null;
  findMonster(objId: number): DungeonMonster | null;
  clearedRoomCount(): number;
  elapsedSeconds(): number;
}

/** 通关经验。 */
interface ClearExp {
  readonly base: number;
  readonly rank: number;
  readonly total: number;
}

/** 副本目录 pvf.dungeons。 */
interface DungeonCatalog {
  get(id: number): DungeonDef | null;
  exists(id: number): boolean;
  all(): DungeonDef[];
  ids(): number[];
  /** 按相对 dungeon/ 的路径查编号，-1 无。 */
  idByPath(relPath: string): number;
  map(id: number): MapDef | null;
  allMaps(): MapDef[];
  /** 副本选图池。 */
  mapPool(dungeonId: number): MapDef[];
  /** 生成副本实例（不存在返回 null）。 */
  buildInstance(dungeonId: number, difficulty: number): DungeonInstance | null;
  /** 击杀经验（C# ComputeMonsterExp）。 */
  monsterExp(mobLv: number, role: number, diff: number, expMult: number, charLv: number): number;
  /** 通关经验（rankGrade 为评分码 55/70/85/95/105）。 */
  clearExp(basisLv: number, diff: number, expMult: number, rankGrade: number): ClearExp;
  difficultyExpRates(): number[];
  rankExpRates(): number[];
  partyExpRates(): number[];
  /** 评分等级 0..8 → 加成下标 0..4。 */
  rankBonusIndexFromGrade(rankGrade: number): number;
  /** 通关后解锁难度。 */
  unlockedDifficulty(currentDiff: number, rankBonusIndex: number): number;
  /** 上行包是否为可破坏物破坏，返回对象模板编号或 -1（传 reader.raw()）。 */
  passiveObjectTemplate(body: any): number;
}

/** 掉落表项。 */
interface MonsterDropEntry {
  readonly itemId: number;
  /** 万分率。 */
  readonly prob: number;
}

/** 怪物定义。 */
interface MonsterDef {
  readonly id: number;
  readonly name: string;
  readonly path: string;
  readonly exists: boolean;
  readonly minLevel: number;
  readonly maxLevel: number;
  readonly items: MonsterDropEntry[];
  readonly championItems: MonsterDropEntry[];
  readonly categories: string[];
  readonly isNamed: boolean;
}

/** 掉落结果。 */
interface DropRoll {
  /** 0 = 金币。 */
  readonly itemId: number;
  /** 数量或金币金额。 */
  readonly count: number;
  readonly durability: number;
  readonly rarity: number;
  isGold(): boolean;
}

/** 怪物目录 pvf.monsters。 */
interface MonsterCatalog {
  get(id: number): MonsterDef;
  exists(id: number): boolean;
  size(): number;
  /** 怪物等级（fallback 在 [level] 区间内取之，否则取下限）。 */
  level(id: number, fallback: number): number;
  roleOfKind(kind: number): number;
  /** 击杀掉落（role 0..3，difficulty 0..3）。 */
  rollDrops(monsterId: number, level: number, role: number, difficulty: number): DropRoll[];
  /** 黄金卡费用。 */
  goldCardCost(dungeonLevel: number): number;
  /** 通关翻牌。 */
  rollClearCard(dungeonLevel: number, difficulty: number, isGold: boolean): DropRoll;
  /** 掉落装备等级窗口 [min, max]。 */
  equipLevelWindow(level: number): number[];
  /** 世界掉落抽一个物品，0 无。 */
  rollWorldDrop(level: number): number;
}

/** 城镇区域。 */
interface TownArea {
  readonly areaId: number;
  readonly mapPath: string;
  /** normal / gate / dungeon gate …。 */
  readonly areaType: string;
  readonly gateSpawnX: number;
  readonly gateSpawnY: number;
  readonly hasDungeonReturnPos: boolean;
  readonly dungeonReturnX: number;
  readonly dungeonReturnY: number;
  readonly typeData: number[];
}

/** 城镇定义。 */
interface TownDef {
  readonly village: number;
  readonly name: string;
  readonly path: string;
  readonly gateAreaId: number;
  readonly gateX: number;
  readonly gateY: number;
  readonly dungeonMustBeCleared: number;
  readonly areas: TownArea[];
  area(areaId: number): TownArea | null;
}

/** 城镇目录 pvf.towns。 */
interface TownCatalog {
  get(village: number): TownDef | null;
  all(): TownDef[];
  /** 7/8 → 2，存在原样，否则 1。 */
  normalizeVillage(village: number): number;
  /** 赛丽亚房间区域与出生点。 */
  gateArea(village: number): { readonly area: number; readonly x: number; readonly y: number };
  /** 副本返回城镇的安全坐标。 */
  safeReturn(village: number, area: number, fallbackX: number, fallbackY: number): { readonly x: number; readonly y: number };
  /** 解除虚弱费用表（下标 = 等级-1）。 */
  staminaRecoveryCosts(): number[];
  /** 解除虚弱费用：table[lv-1] × (100 - 体力) / 90。 */
  staminaRecoveryCost(level: number, stamina: number): number;
}

/** 每日补充道具规则。 */
interface DailyItemRule {
  readonly itemId: number;
  readonly minLevel: number;
  readonly targetCount: number;
  readonly expiresUtc: number;
  readonly replace: boolean;
}

/** 常开日程。 */
interface OpenSchedule {
  /** 0 副本 1 任务。 */
  readonly type: number;
  readonly id: number;
  readonly knownInPvf: boolean;
}

/** 决斗频道规则。 */
interface PvpChannelRule {
  readonly channel: number;
  readonly minRank: number;
  readonly maxRank: number;
  readonly type: number;
  readonly reinforcement: number;
  readonly minLevel: number;
  readonly maxLevel: number;
  readonly mode: number;
  readonly teamSize: number;
}

/** 规则目录 pvf.rules（data/ 目录配置 + 规则函数）。 */
interface RulesCatalog {
  /** disjoint.ini AlwaysJackpot。 */
  readonly disjointAlwaysJackpot: boolean;
  /** dungeon_tickets.ini Ancient。 */
  readonly ticketCheckAncient: boolean;
  /** dungeon_tickets.ini Hell。 */
  readonly ticketCheckHell: boolean;
  /** 疲劳上限 156。 */
  readonly maxFatigue: number;
  /** 体力恢复间隔（秒）。 */
  readonly staminaRecoverIntervalSec: number;
  /** 每次恢复体力。 */
  readonly staminaRecoverGain: number;
  readonly clientIp: string;
  readonly entrancePort: number;
  readonly natPrimaryPort: number;
  readonly natSecondaryPort: number;
  readonly relayTcpPort: number;
  readonly relayUdpPort: number;
  /** 红纸掉率（万分率）。 */
  readonly seriaRedPaperBasisPoints: number;
  /** 鞭炮掉率（万分率）。 */
  readonly seriaFirecrackerBasisPoints: number;
  readonly villageSiegeEnabled: boolean;
  readonly villageSiegeAlwaysOpen: boolean;
  readonly villageSiegeResetAnchor: string;
  readonly villageSiegeWindows: string;
  /** 数据目录。 */
  dataDir(): string;
  /** 重新读取配置。 */
  reload(): void;
  /** sp_table.etc（下标 = 等级）。 */
  spTable(): number[];
  spForLevel(level: number): number;
  /** 累计经验对应的累计 SP。 */
  skillPointsAtExp(exp: number): number;
  /** 经验增加获得的 SP。 */
  spGainForExpDelta(oldExp: number, newExp: number): number;
  /** 等级差经验倍率。 */
  expPenalty(characterLevel: number, monsterLevel: number): number;
  cofWirePercent(cofPoints: number): number;
  applyCofPenalty(amount: number, cofPoints: number): number;
  applyMonsterKillExp(charLevel: number, mobLevel: number, rawExp: number, cofPoints: number): number;
  rankBonusRates(): number[];
  /** 时间戳式体力恢复（可指定间隔与增量）。 */
  staminaRecover(current: number, lastTs: number, now: number, intervalSec?: number, gain?: number): { readonly stamina: number; readonly ts: number };
  quickRecoverCost(level: number, stamina: number): number;
  unixNow(): number;
  /** 游戏日（06:00 UTC+8 重置）。 */
  gameDayAt(utcSeconds: number): number;
  currentGameDay(): number;
  dailyItems(): DailyItemRule[];
  openSchedules(): OpenSchedule[];
  isAlwaysOpenDungeon(dungeonId: number): boolean;
  pvpChannels(): PvpChannelRule[];
}

/** NPC 定义。 */
interface NpcDef {
  readonly id: number;
  readonly name: string;
  readonly fieldName: string;
  readonly path: string;
  readonly roles: string[];
  /** 商店编号，-1 无。 */
  readonly shopId: number;
}

/** NPC 商店。 */
interface ShopDef {
  readonly id: number;
  readonly path: string;
  readonly npcId: number;
  readonly type: string;
  readonly items: number[];
  readonly groups: number[][];
  readonly message: string;
}

/** NPC 目录 pvf.npcs。 */
interface NpcCatalog {
  get(id: number): NpcDef | null;
  all(): NpcDef[];
  shop(shopId: number): ShopDef | null;
  allShops(): ShopDef[];
  shopOfNpc(npcId: number): ShopDef | null;
  npcSells(npcId: number, itemId: number): boolean;
}

/** 教程奖励。 */
interface TutorialReward {
  readonly tutorialIndex: number;
  /** 0 = 金币。 */
  readonly itemId: number;
  readonly count: number;
}

/** serverparameter.etc 经验参数。 */
interface ExpParameters {
  readonly clear: number;
  readonly monster: number;
  readonly party: number[];
  readonly difficulty: number[];
  readonly rank: number[];
  readonly monsterKind: number[];
  readonly cofIncrease: number;
  readonly cofDecrease: number;
  readonly cofThreshold: number;
  readonly cofExpDecrease: number;
}

/** 杂项目录 pvf.etc。 */
interface EtcCatalog {
  /** 教程副本编号。 */
  tutorialDungeonId(): number;
  tutorialRewards(): TutorialReward[];
  expParameters(): ExpParameters;
}

/** 工具函数。 */
interface UtilApi {
  /** [min, max] 闭区间随机整数。 */
  random(min: number, max: number): number;
  /** [0, 1) 随机小数。 */
  randomFloat(): number;
  /** 千分比概率：chance(300) 有 30% 返回 true。 */
  chance(permille: number): boolean;
  /** 字符串 → GBK 字节。 */
  gbk(s: string): Bytes;
  /** GBK 字节 → 字符串。 */
  fromGbk(b: BytesLike): string;
  utf8(s: string): Bytes;
  hex(b: BytesLike, max?: number): string;
  fromHex(hex: string): Bytes;
  /** zlib 压缩（带 78 9C 头）。 */
  zlib(b: BytesLike): Bytes;
  unzlib(b: BytesLike): Bytes;
  /** AES-128-ECB 加密（自动 16 字节补零），key 为 16 字节字符串或字节，默认全 0。 */
  aesEncrypt(b: BytesLike, key?: string | BytesLike): Bytes;
  aesDecrypt(b: BytesLike, key?: string | BytesLike): Bytes;
  /** 创建 n 字节的 0 数组。 */
  bytes(n: number): Bytes;
  /** 拼接多段字节。 */
  concat(...parts: BytesLike[]): Bytes;
  clamp(v: number, min: number, max: number): number;
  unixNow(): number;
  now(): number;
}

/** 日志（输出到控制台「实时日志」，自动带会话与脚本名）。 */
interface LogApi {
  debug(...args: any[]): void;
  info(...args: any[]): void;
  warn(...args: any[]): void;
  error(...args: any[]): void;
}

/** UDP 对端（udp.packet 事件）。 */
interface UdpPeer {
  ip(): string;
  port(): number;
  send(data: BytesLike): void;
  sendTo(ip: string, port: number, data: BytesLike): void;
}

/** 服务端全局功能。 */
declare const server: ServerApi;
/** 数据库访问。 */
declare const db: DbApi;
/** Script.pvf 与静态目录。 */
declare const pvf: PvfApi;
/** 工具函数。 */
declare const util: UtilApi;
/** 日志。 */
declare const log: LogApi;
declare const console: LogApi & { log(...args: any[]): void };
/** 帧类型常量。 */
declare const CLS: { readonly NOTIFY: 0; readonly COMMAND: 1 };
/** 条件不成立时抛错，中止本次处理。 */
declare function assert(cond: any, msg?: string): asserts cond;
/** 内置公共库名称（见 docs/SCRIPTS.md）。 */
type DnfLibraryName = 'proto' | 'charstats' | 'charlist' | 'inventory' | 'skills' | 'quests' | 'exp' | 'town'
  | 'fatigue' | 'gm' | 'settings' | 'tutorial' | 'mail';
/** 引用公共库。 */
declare function require(name: DnfLibraryName | string): any;
/** 公共库导出对象。 */
declare const module: { exports: any };
declare const exports: any;
