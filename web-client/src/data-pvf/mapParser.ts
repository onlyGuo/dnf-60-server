// `.map [monster]` 数据行纯解析（t48）：与 Java 服务端 `DungeonCatalog.java:323-356` 的解析口径对齐。
// Java 口径（权威对照，不改 Java）：
//   - `[monster]` 段内每个非空（strip 去 // 注释后）且不以 `[` 开头的行：
//       `mob = p.length >= 5 ? toInt(p[0]) : null`；`mob != null && 0 <= mob <= 65535` → 加入 mobs；
//       随后**无论该行是否有效** `monsterLine++`（spawnIndex 为该行的全局行号，含无效行占号）。
//   - 列语义（A12 monster_level.h / dungeon_data.cpp）：p[0] mobId、p[1] relativeLevel 标志、p[2] levelParameter、
//     p[3] x、p[4] y（Java 只取这 5 列；p[5] 起在本解析器的 `z` 仅为兼容旧客户端字段，未在 Java 使用）。
//   - role：整行小写含 `[boss]` → 3；否则 `[super champion]` → 2；否则 `[champion]` → 1；否则 0。
//   - 行尾标记（反引号包裹）：[fixed]/[ratio]/[normal]/[champion]/[boss]/[super champion]/... 本解析器全部收入 `tags`；
//     **[fixed]/[ratio] 的玩法语义未实证（t3 U7）→ 仅解析不臆断**，由消费方自行决定并标 provisional。
export interface ParsedMapMonsterLine {
  /** Java DungeonCatalog.monsterLine：`[monster]` 段内数据行序号（0 起；无效行也占号） */
  spawnIndex: number
  mobId: number
  /** 第 2 列 != 0（Java relativeLevel） */
  relativeLevel: boolean
  /** 第 3 列（Java levelParam；旧客户端 `champType` 同值，名字是历史误称） */
  levelParam: number
  x: number
  y: number
  /** 第 6 列（若存在且为整数；Java 不读，仅旧客户端兼容字段） */
  z: number
  /** 行尾标记（小写，去重）：fixed/ratio/normal/champion/super champion/boss/... */
  tags: string[]
  isFixed: boolean
  isRatio: boolean
  isNormal: boolean
  isChampion: boolean
  isSuperChampion: boolean
  isBoss: boolean
  /** 0=normal 1=champion 2=superChampion 3=boss（与 Java DungeonCatalog 同判定顺序） */
  role: 0 | 1 | 2 | 3
}

function strictInt(token: string | undefined): number | null {
  if (token === undefined) return null
  const t = token.trim()
  if (!/^[+-]?\d+$/.test(t)) return null
  const v = Number(t)
  if (!Number.isFinite(v) || v < -2147483648 || v > 2147483647) return null
  return v
}

/** 解析 `[monster]` 段内的一行。返回 null 表示该行不满足 Java 的加入条件（仍由调用方占用 spawnIndex）。 */
export function parseMapMonsterDataLine(line: string, spawnIndex: number): ParsedMapMonsterLine | null {
  const tokens = line.trim().split(/[ \t]+/).filter((t) => t.length > 0)
  if (tokens.length < 5) return null
  const mobId = strictInt(tokens[0])
  if (mobId === null || mobId < 0 || mobId > 65535) return null
  const relativeLevel = (strictInt(tokens[1]) ?? 0) !== 0
  const levelParam = strictInt(tokens[2]) ?? 0
  const x = strictInt(tokens[3]) ?? 0
  const y = strictInt(tokens[4]) ?? 0
  const z = strictInt(tokens[5]) ?? 0

  const low = line.toLowerCase()
  const tagSet = new Set<string>()
  for (const m of low.matchAll(/\[([a-z0-9 _-]+)\]/g)) tagSet.add(m[1].trim())
  const tags = Array.from(tagSet)
  const has = (t: string): boolean => low.includes(`[${t}]`)
  const isBoss = has('boss')
  const isSuperChampion = has('super champion')
  const isChampion = has('champion')
  const isFixed = has('fixed')
  const isRatio = has('ratio')
  const isNormal = has('normal')
  const role: 0 | 1 | 2 | 3 = isBoss ? 3 : isSuperChampion ? 2 : isChampion ? 1 : 0

  return {
    spawnIndex,
    mobId,
    relativeLevel,
    levelParam,
    x,
    y,
    z,
    tags,
    isFixed,
    isRatio,
    isNormal,
    isChampion,
    isSuperChampion,
    isBoss,
    role,
  }
}

export interface ParsedMapMonsterSection {
  /** 所有满足 Java 加入条件的行（数组下标 ≠ spawnIndex 当存在无效行占号时） */
  rows: ParsedMapMonsterLine[]
  /** `[monster]` 段内全部数据行数（Java monsterLine 最终值） */
  dataLineCount: number
  /** 不满足 Java 加入条件但仍占号的行（如 sample/mapsample.map 的说明/标记行） */
  invalidLines: Array<{ spawnIndex: number; text: string }>
}

/**
 * 解析整段 `.map` 文本里的 `[monster]` 段（供单测/离线核对；pvfCatalog 的流式解析共用 parseMapMonsterDataLine）。
 * 规则：`[monster]` 开始；遇到 `[/monster]` 或下一个以 `[` 开头的行终止（与 Java 的 inMonster 状态机一致，注释先剥 `//`）。
 */
export function parseMapMonsterSection(text: string): ParsedMapMonsterSection {
  const rows: ParsedMapMonsterLine[] = []
  const invalidLines: Array<{ spawnIndex: number; text: string }> = []
  let inMonster = false
  let spawnIndex = 0
  let dataLineCount = 0
  for (const raw of text.split(/\r?\n/)) {
    const c = raw.indexOf('//')
    const line = (c >= 0 ? raw.slice(0, c) : raw).trim()
    if (!line) continue
    const low = line.toLowerCase()
    if (low.startsWith('[/monster]')) {
      inMonster = false
      continue
    }
    if (inMonster) {
      if (line.startsWith('[')) {
        inMonster = false
        // 落入下方开段判断（Java i-- 后重处理该行）
      } else {
        const idx = spawnIndex++
        dataLineCount++
        const row = parseMapMonsterDataLine(line, idx)
        if (row) rows.push(row)
        else invalidLines.push({ spawnIndex: idx, text: line })
        continue
      }
    }
    if (line.startsWith('[')) {
      if (low.startsWith('[monster]')) inMonster = true
      continue
    }
  }
  return { rows, dataLineCount, invalidLines }
}
