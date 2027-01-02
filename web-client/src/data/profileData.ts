// 由 src/data/profiles/*.json 机械生成的 TS 常量（tsconfig 未启用 resolveJsonModule，不能直接导入 JSON）。
// 数据源：docs/design/examples/*.profile.json（dnf/version-profile/1）与线 A 补充校准 ch12.lineA.json
// 一致性由 tests/physics/physics.test.ts「profile 数据同源」校验（TS 常量 === JSON 文件内容）。
// 重新生成：cd web-client; node tools/gen-profile-data.mjs

export const CH12_PROFILE: unknown = {
  "schemaVersion": 1,
  "profileId": "ch12",
  "displayName": "第十二章·天界玫瑰（2011 国服 A12）",
  "status": "baseline",
  "notes": "2027-01-01 实测采集：DNF.exe + Script.pvf 158170460 字节 / 205111 条目 + audio.xml。engine.* 常量来自 IDA 主代码段（分析脚本见 KEY_FUNCTIONS.md）。detect.manifestVersion 是采集时的清单摘要，随游戏目录文件变化会改变，不是版本身份；身份以 profileId + detect.pvf.sha256 为准。",
  "detect": {
    "manifestVersion": "c09ef03c5178c861",
    "pvf": {
      "size": 158170460,
      "sha256": "eae8983dfce9098dbf131a9dbe2581afc8b59528be5cc253aa263a923b19d652",
      "entries": 205111,
      "legacyXor": false,
      "etcParameterSha256": "d85ae14825ff29a0f97095faae614c2b127b0336836ac3d0ca132dbc7f24ba49",
      "header": {
        "guidLen": 36,
        "guid": "13ff9a94-0204-0410-845a-ceeffe637190",
        "formatVersion": 86826,
        "treeLength": 16325248,
        "treeKey": 445761668,
        "fileCount": 205111,
        "bodyBase": 16325304
      }
    },
    "exe": {
      "file": "DNF.exe",
      "size": 53784576,
      "sha256": "f8cb4d4ed0450fa68f7f516bb201283d41874ce7a506c6edb9d3896f1775dbb9"
    },
    "scriptVersion": "20110217",
    "entryCounts": {
      ".chr": 9,
      ".atk": 3570,
      ".skl": 1351,
      ".mob": 1135,
      ".ani": 117679,
      ".equ": 42031,
      ".stk": 6710,
      ".qst": 3292,
      ".dgn": 121,
      ".map": 2111,
      ".etc": 147,
      ".twn": 11,
      ".lst": 57,
      ".str": 52,
      ".npc": 86,
      ".shp": 50
    }
  },
  "engine": {
    "tickHz": 60,
    "movement": {
      "walk": {
        "x": 143,
        "xSlant": 119,
        "y": 114,
        "ySlant": 95
      },
      "dash": {
        "x": 286,
        "xSlant": 238,
        "y": 136,
        "ySlant": 114
      },
      "airYDivisor": 2,
      "dashJumpX": 286,
      "speedRateScale": 0.001,
      "speedRateMax": 1
    },
    "physics": {
      "gravity": 1500,
      "jumpVzFromPvf": true
    },
    "hit": {
      "recoveryMax": {
        "pve": 2000,
        "pvp": 3000
      },
      "delayMaxMs": {
        "pve": 500,
        "pvp": 500
      },
      "delayMinMs": {
        "pve": 0,
        "pvp": 0
      },
      "standUpInvincibleMs": {
        "pve": 500,
        "pvp": 700
      },
      "knockbackDefault": 400,
      "knockbackHeavy": 800,
      "hitstopScaleMs": 333,
      "knockbackDecelPerMs": 1000,
      "bounceFactor": -0.2
    }
  },
  "combat": {
    "crit": {
      "rate": {
        "status": "unverified",
        "value": null,
        "source": "docs/reverse/combat-skill-damage.md §5.3：暴击率合成公式未在 DNF.exe 定位；web 现状 28% 是硬编码，不得写成 verified"
      },
      "damageMultiplier": {
        "status": "unverified",
        "value": null,
        "source": "docs/reverse/combat-skill-damage.md §5.3：暴击伤害合成未定位；web 现状 ×1.5 无来源"
      },
      "backAttackRate": {
        "status": "unverified",
        "value": null,
        "source": "docs/reverse/combat-skill-damage.md §5.3：背击独立暴击率的数据入口已确认，合成公式未定位"
      },
      "backAttackMultiplier": {
        "status": "unverified",
        "value": null,
        "source": "docs/reverse/combat-skill-damage.md §5.3：背击倍率未定位；web 现状 ×1.08 无来源"
      }
    },
    "multiplier": {
      "skillLevelBase": {
        "status": "unverified",
        "value": null,
        "source": "docs/reverse/combat-skill-damage.md §5.3：技能倍率来自 .skl [level info] 第 0/3 列（数据高、组合低）；web 现状 1.65+level*0.13 是自造，不得写入 verified"
      },
      "skillLevelStep": {
        "status": "unverified",
        "value": null,
        "source": "同上：等级项系数未定位"
      },
      "damageBonusPercent": {
        "status": "unverified",
        "value": null,
        "source": "docs/reverse/combat-skill-damage.md §2.4：[damage bonus] 是 .atk 的百分比增量（数据高），其合成公式未定位；字段值由 .atk 直接读取，不由 profile 写死"
      }
    },
    "variance": {
      "horizontal": {
        "status": "verified",
        "min": 0.9,
        "max": 1.1,
        "source": "docs/reverse/motion-physics.md §1.1：dbl_10D6538=0.9(0x10D6538) / dbl_10D6540=1.1(0x10D6540)，00507FF0:823-824；击退/浮空水平随机浮动"
      },
      "vertical": {
        "status": "verified",
        "min": 0.8,
        "max": 1.2,
        "source": "docs/reverse/motion-physics.md §1.1：dbl_10D6548=0.8(0x10D6548) / dbl_10D6550=1.2(0x10D6550)，00507FF0:805/809；浮空竖直速度随机浮动"
      }
    },
    "cooldown": {
      "clampMinMs": {
        "status": "unverified",
        "value": null,
        "source": "docs/reverse/combat-skill-damage.md §3.3：.skl [cool time] 是 PVF 毫秒值；PC 是否有全局钳制未定位。web 现状 Math.max(700, …) 是回退，见 examples/fallback-policy.json provisionalFallbacks"
      },
      "clampMaxMs": {
        "status": "unverified",
        "value": null,
        "source": "同上：web 现状 Math.min(25000, …) 是回退，见 examples/fallback-policy.json provisionalFallbacks"
      }
    },
    "scales": {
      "attributeRead": {
        "status": "verified",
        "value": 10,
        "source": "docs/reverse/combat-skill-damage.md §5.2：flt_10DC9CC=10.0，t2_weaponinfo_ADA240.c 中 [physical attack] 等属性读入 ×10.0"
      },
      "statusRate": {
        "status": "verified",
        "value": 0.01,
        "source": "docs/reverse/combat-skill-damage.md §5.2：flt_10C26DC=0.01（[human active status rate] 千分比→倍率；同时用于受击恢复千分比→秒）"
      },
      "percent": {
        "status": "verified",
        "value": 100,
        "source": "docs/reverse/combat-skill-damage.md §5.2：flt_10C99A4=100.0（进度/百分比基准，KEY_FUNCTIONS）"
      },
      "skillFlat": {
        "status": "verified",
        "value": 0.9,
        "source": "docs/reverse/combat-skill-damage.md §5.2：flt_10DC1C0=0.9（sub_AFC3C0 L876 分支 sub_A51010 * flt_10DC1C0）；数值有地址实证，消费语义确定度中，使用方需留意"
      }
    }
  },
  "monster": {
    "moveSpeed": {
      "sourceTag": "move speed",
      "toPxPerSec": {
        "status": "unverified",
        "value": null,
        "source": "docs/reverse/monster-dungeon-ai.md §5.3/§10 U4：PVF 注释单位 px/sec，但 EXE 是否再缩放未定位；web 现状 clamp(moveSpeed/260,0.85,2.1) px/tick 是回退，见 provisionalFallbacks"
      }
    },
    "attackSpeed": {
      "sourceTag": "attack speed",
      "permilleBase": {
        "status": "verified",
        "value": 1000,
        "source": "docs/reverse/monster-dungeon-ai.md §3.1：[attack speed] 注释 1000=100%（动画整体速度），1,135 个 .mob 中 1000 出现 254 次"
      },
      "scalePolicy": "divide"
    },
    "rhythm": {
      "attackDelayFallbackMs": {
        "status": "unverified",
        "value": null,
        "source": "docs/reverse/monster-dungeon-ai.md §3.1：[attack delay] 517 个 .mob 实测 300..7000ms（1500/2000 最常见）；PC 标签缺失时缺省未定位。web 现状 1500+下限400 是回退"
      },
      "cooltimeFallbackMs": {
        "status": "unverified",
        "value": null,
        "source": "docs/reverse/monster-dungeon-ai.md §3.1：[cooltime] 664 个 .mob，每行 ms（与 [attack info] 一一对应，推断）；缺失缺省未定位"
      },
      "thinkTermFallbackMs": {
        "status": "unverified",
        "value": null,
        "source": "docs/reverse/monster-dungeon-ai.md §3.1：[think term] 648 个 .mob，10..3000ms（中位 500）；PC 缺省未定位"
      },
      "destinationChangeTermFallbackMs": {
        "status": "unverified",
        "value": null,
        "source": "docs/reverse/monster-dungeon-ai.md §3.1：[destination change term] 647 个 .mob，100..1e9ms（500/1000 最常见）；PC 缺省未定位"
      }
    },
    "damage": {
      "hpBase": {
        "status": "unverified",
        "value": null,
        "source": "docs/reverse/monster-dungeon-ai.md §2/§3：客户端怪物 HP 由服务端 0:29 下发、`.mob [ability category][HP MAX]` 是倍率；web 现状 (95+lv²×7.5+lv×38) 是自造，不得写入 verified"
      },
      "hpPerLevel": {
        "status": "unverified",
        "value": null,
        "source": "同上：公式未在 EXE 定位"
      },
      "hpPerLevelSquared": {
        "status": "unverified",
        "value": null,
        "source": "同上"
      },
      "attackBase": {
        "status": "unverified",
        "value": null,
        "source": "docs/reverse/monster-dungeon-ai.md §2：怪物攻击伤害由 .atk/.skl 驱动并客户端本地计算；web 现状 12+lv×4.5 是自造"
      },
      "attackPerLevel": {
        "status": "unverified",
        "value": null,
        "source": "同上"
      },
      "difficultyMul": {
        "status": "unverified",
        "value": null,
        "source": "同上：难度倍率由服务端/难度数据决定，客户端公式未定位"
      },
      "bossMul": {
        "status": "unverified",
        "value": null,
        "source": "docs/reverse/monster-dungeon-ai.md §6.4：Boss/精英晋升由服务端；web 现状 ×3.8/×1.85 无来源"
      },
      "championMul": {
        "status": "unverified",
        "value": null,
        "source": "同上"
      }
    },
    "hitRecovery": {
      "formulaScale": {
        "status": "unverified",
        "value": null,
        "source": "docs/reverse/monster-dungeon-ai.md §10 U6：怪物是否沿用玩家受击公式（sub_5062F0）未证实；web 现状 520-hitRecovery×0.22 是自造"
      },
      "formulaOffsetMs": {
        "status": "unverified",
        "value": null,
        "source": "同上"
      }
    },
    "reachPx": {
      "melee": {
        "status": "unverified",
        "value": null,
        "source": "docs/reverse/monster-dungeon-ai.md §6.1：攻击判定由 .atk/.ani 攻击框驱动；web 现状 72px 是自造"
      },
      "ranged": {
        "status": "unverified",
        "value": null,
        "source": "同上：web 现状 180px 是自造"
      }
    }
  },
  "pvf": {
    "file": "Script.pvf",
    "encoding": {
      "default": "cp949",
      "localized": "gbk",
      "localizedMarker": ".chn.",
      "path": "cp949",
      "aniTextFallback": "euc-kr"
    },
    "lists": {
      "character/character.lst": 8,
      "npc/npc.lst": null,
      "town/town.lst": null,
      "region/region.lst": null,
      "quest/quest.lst": null,
      "monster/monster.lst": null,
      "itemshop/itemshop.lst": null,
      "passiveobject/passiveobject.lst": null
    },
    "ruleFiles": [
      {
        "path": "etc/etcparameter.etc",
        "required": true,
        "tags": [
          "script version",
          "hit recovery max",
          "hit delay time max",
          "hit delay time min",
          "stand up invincible time",
          "damage fomula constant",
          "equipment weight constant"
        ]
      },
      {
        "path": "etc/serverparameter.etc",
        "required": false,
        "tags": [
          "escalade tutorial reward"
        ]
      }
    ],
    "scriptTypes": {
      ".chr": {
        "required": true,
        "binary": false,
        "fieldTable": "examples/pvf-fields-a12.json#/scriptTypes/.chr"
      },
      ".atk": {
        "required": true,
        "binary": false,
        "fieldTable": "examples/pvf-fields-a12.json#/scriptTypes/.atk"
      },
      ".ani": {
        "required": true,
        "binary": true,
        "fieldTable": "examples/pvf-fields-a12.json#/scriptTypes/.ani"
      },
      ".mob": {
        "required": true,
        "binary": false,
        "fieldTable": "examples/pvf-fields-a12.json#/scriptTypes/.mob"
      },
      ".skl": {
        "required": true,
        "binary": false,
        "fieldTable": "examples/pvf-fields-a12.json#/scriptTypes/.skl"
      },
      ".equ": {
        "required": false,
        "binary": false,
        "fieldTable": "examples/pvf-fields-a12.json#/scriptTypes/.equ"
      },
      ".stk": {
        "required": false,
        "binary": false,
        "fieldTable": "examples/pvf-fields-a12.json#/scriptTypes/.stk"
      },
      ".qst": {
        "required": false,
        "binary": false,
        "fieldTable": "examples/pvf-fields-a12.json#/scriptTypes/.qst"
      },
      ".dgn": {
        "required": false,
        "binary": false,
        "fieldTable": "examples/pvf-fields-a12.json#/scriptTypes/.dgn"
      },
      ".twn": {
        "required": false,
        "binary": false,
        "fieldTable": "examples/pvf-fields-a12.json#/scriptTypes/.twn"
      },
      ".npc": {
        "required": false,
        "binary": false,
        "fieldTable": "examples/pvf-fields-a12.json#/scriptTypes/.npc"
      },
      ".shp": {
        "required": false,
        "binary": false,
        "fieldTable": "examples/pvf-fields-a12.json#/scriptTypes/.shp"
      },
      ".map": {
        "required": false,
        "binary": false,
        "fieldTable": "examples/pvf-fields-a12.json#/scriptTypes/.map"
      }
    }
  },
  "assets": {
    "manifestApi": "/api/update/manifest",
    "fileApi": "/api/update/file?path={path}",
    "imageRoots": [
      "ImagePacks2",
      "ImagePacks4"
    ],
    "imagePrecedence": "ImagePacks2-first",
    "soundRoots": [
      "SoundPacks"
    ],
    "musicRoots": [
      "Music"
    ],
    "audioIndex": {
      "path": "audio.xml",
      "size": 763079,
      "sha256": "7f4c93c47b46d6172c651f42990a551ccab3cd5bc85a42251be88d4b85691a76"
    },
    "img": {
      "npkMagic": "NeoplePack_Bill",
      "npkNameKey": "puchikon@neople dungeon and fighter DNF…(补 DNF 至 255 字节, 末尾 0)",
      "versions": [
        1,
        2,
        4
      ],
      "formats": [
        "0x0e",
        "0x0f",
        "0x10"
      ],
      "compressions": [
        "0x05",
        "0x06"
      ],
      "refTag": "0x11"
    },
    "optionalRoots": [
      "Video",
      "fonts",
      "start",
      "Tenio"
    ]
  },
  "authority": {
    "versionTable": "client_versions",
    "builtinCodes": [
      "ch5",
      "ch12"
    ],
    "requestHeader": "X-Client-Version",
    "queryParam": "cv",
    "scriptsDir": "src/main/resources/scripts-ch12",
    "protocol": {
      "cmdKey": "7:;:78675;51;385"
    },
    "rules": {
      "characterLevelLimit": 60,
      "cofThreshold": 100,
      "cofPenaltyStep": 10,
      "maxFatigue": 156,
      "staminaRecoverIntervalSec": 60,
      "staminaRecoverGain": 10,
      "tutorialDungeonId": 10000,
      "tutorialMapId": 61000
    },
    "dataFiles": [
      "channel_info.etc",
      "daily_items.etc",
      "disjoint.ini",
      "dungeon_tickets.ini",
      "open_schedules.etc",
      "pvp_channels.etc",
      "seria_decoration.ini",
      "server.ini",
      "sp_table.etc",
      "village_siege.ini"
    ]
  },
  "compat": {
    "baselineFor": "ch12",
    "inherits": [],
    "inheritable": [
      "pvf.encoding",
      "pvf.file",
      "assets.img",
      "assets.manifestApi",
      "assets.fileApi",
      "engine.movement.speedRateScale",
      "engine.movement.speedRateMax",
      "engine.tickHz"
    ],
    "mustRevalidate": [
      "detect.pvf",
      "detect.exe",
      "detect.scriptVersion",
      "detect.entryCounts",
      "engine.movement.walk",
      "engine.movement.dash",
      "engine.movement.airYDivisor",
      "engine.movement.dashJumpX",
      "engine.physics.gravity",
      "engine.hit",
      "pvf.lists",
      "pvf.ruleFiles",
      "assets.audioIndex",
      "authority.scriptsDir",
      "authority.protocol.cmdKey",
      "authority.rules",
      "combat",
      "monster"
    ],
    "fallbackPolicy": "inherit-with-warnings",
    "driftPolicy": "accept-if-structure-ok"
  },
  "provenance": {
    "detect.manifestVersion": "GET /api/update/manifest → version（采集时 c09ef03c5178c861）",
    "detect.pvf.size": "Get-Item game-files/ch12/Script.pvf：158170460 字节",
    "detect.pvf.sha256": "Get-FileHash sha256",
    "detect.pvf.entries": "web-client/tools/pvf_reader.py：len(entries)=205111，fileCount 头字段 205111",
    "detect.pvf.legacyXor": "pvf_reader.py：_pvf_crc32(tree 明文, 种子=fileCount) == treeKey → legacy_xor=False（标准 rotr6-xor 变体）",
    "detect.pvf.header.guidLen": "PVF 头 u32 @0 = 36",
    "detect.pvf.header.guid": "PVF 头 guid[36] = ASCII '13ff9a94-0204-0410-845a-ceeffe637190'",
    "detect.pvf.header.formatVersion": "PVF 头 u32 @4+guidLen = 86826",
    "detect.pvf.header.treeLength": "PVF 头 u32 @4+guidLen+4 = 16325248",
    "detect.pvf.header.treeKey": "PVF 头 u32 @4+guidLen+8 = 445761668；CRC32(目录明文,seed=fileCount) 通过 → legacyXor=false",
    "detect.pvf.header.fileCount": "PVF 头 u32 @4+guidLen+12 = 205111",
    "detect.pvf.header.bodyBase": "4+36+16+16325248 = 16325304",
    "detect.pvf.etcParameterSha256": "etc/etcparameter.etc 解密后 56608 字节的 sha256",
    "detect.exe.sha256": "Get-FileHash game-files/ch12/DNF.exe；与 AGENTS.md §6 记录一致",
    "detect.exe.file": "清单 /api/update/manifest 中 DNF.exe 条目；game-files/ch12/DNF.exe（launcher/config 的 exe 字段同为 DNF.exe）",
    "detect.exe.size": "game-files/ch12/DNF.exe 53784576 字节（Get-Item；AGENTS.md §6）",
    "detect.scriptVersion": "etcparameter.etc 第 5 行 [script version] 20110217",
    "detect.entryCounts": "pvf_reader 遍历 205111 条目按扩展名计数（.ani 117679 含二进制帧，均属该扩展名）",
    "engine.tickHz": "web-client/src/main.ts:4 'fixed 60Hz logic step'；web-client/core/sim/sim.go:65 TickMs=1000/60",
    "engine.movement.walk": "DNF.exe 数据 flt_10D65C0=143 / flt_10D65C4=119 / flt_10D65B8=114 / flt_10D65BC=95；KEY_FUNCTIONS.md 第 52–53 行",
    "engine.movement.dash": "0x7D0423=0x11E(286)、0x7D0439=0xEE(238)、0x7D044F=0x88(136)、0x10D9C48=136/0x10D9C4C=286；sim.go 注释同",
    "engine.movement.airYDivisor": "0x509663 sar eax,1 → 114>>1=57、95>>1=47（sim.go:53-54）",
    "engine.movement.dashJumpX": "0x509497 push 0x11E 两次，Y=0（KEY_FUNCTIONS.md 第 56 行）",
    "engine.movement.speedRateScale": "flt_10C4BB8=0.001（KEY_FUNCTIONS.md 第 58 行）",
    "engine.movement.speedRateMax": "flt_10C8D88=1.0（KEY_FUNCTIONS.md 第 59 行）",
    "engine.physics.gravity": "0x6ED355/0x6EE2C6/0x6FA936 push 0xFFFFFA24(-1500) + sub_216410B；sim.go:66",
    "engine.physics.jumpVzFromPvf": "起跳 vz 在 .tvmp sub_1FB4D77，静态不可读；现网用 PVF [jump power]=430/490 实测对齐（KEY_FUNCTIONS.md §4.2）",
    "engine.hit.recoveryMax": "etc/etcparameter.etc 第 54 行 [hit recovery max] 2000 3000；EXE 0x182C0D8",
    "engine.hit.delayMaxMs": "etcparameter.etc 第 55 行 500 500；0x182C0E8",
    "engine.hit.delayMinMs": "etcparameter.etc 第 56 行 0 0；0x182C0F8",
    "engine.hit.standUpInvincibleMs": "etcparameter.etc 第 57 行 500 700；0x182C108",
    "engine.hit.knockbackDefault": "sub_5062F0：v2[2]==1→800；否则 400（KEY_FUNCTIONS.md 第 61 行）",
    "engine.hit.knockbackHeavy": "sub_5062F0：v2[2]==1→800（KEY_FUNCTIONS.md 第 61 行）",
    "engine.hit.hitstopScaleMs": "遗留字段名：实为受击硬直换算系数 flt_10D6444=333.0（hitDelayMs = hitRecoveryRaw×0.01×333），不是顿帧。t1/t34 更正：A12 全量 .atk 无 [hit stop] 标签，CAttackInfo+228 是 [human active status rate]（t2 §2.2），core.json hitStop:60 是 extract_pack 工具默认值；独立顿帧常量未定位，不得声称已还原",
    "engine.hit.knockbackDecelPerMs": "0x5064AF imul -1000：decel = -1000 × speed / hitDelayMs",
    "engine.hit.bounceFactor": "0x5075B8 imul 0x99999999; sar edx,1 → -0.2（KEY_FUNCTIONS.md 第 62 行）",
    "pvf.encoding.default": "pvfWorker.ts:496-498：.chn. → GBK，其余 → 默认解码器（CP949）",
    "pvf.encoding.localized": "同名实测：*.chn.str 文件 GBK 可解码、CP949 失败",
    "pvf.encoding.path": "pvfWorker.ts:367 目录路径 CP949；PvfArchive.java parseTree 用 windows-949",
    "pvf.encoding.aniTextFallback": "pvfFormat.ts:360 parseTextAniFallback 用 euc-kr",
    "pvf.lists.character/character.lst": "character/character.lst 实测 8 条（0 Swordman … 7 ATFighter），与 pvfCatalog JOB_CONFIG 8 职业一致",
    "pvf.ruleFiles": "实测 etc/etcparameter.etc 含列出的全部标签；etc/serverparameter.etc 由 EtcCatalog 读取",
    "assets.imagePrecedence": "pvfWorker.ts:283-285 注释与代码：ImagePacks2 置前、ImagePacks4 置后",
    "assets.audioIndex": "game-files/ch12/audio.xml 763079 字节，sha256 7f4c93c4…；MUSIC 170 / EFFECT 6445 / AMBIENT 571 / RANDOM 1298",
    "assets.img.versions": "pvfFormat.ts decodeNImgF：v1（'Neople Image Fi…' 15 字节前缀）/v2/v4",
    "assets.img.formats": "pvfFormat.ts decodePixels：0x0e ARGB1555、0x0f ARGB4444、0x10 ARGB8888(BGRA)",
    "assets.img.compressions": "pvfFormat.ts：comp===0x05 未压缩、0x06 zlib inflate",
    "assets.img.refTag": "pvfFormat.ts：fmt===0x11 引用帧（refIdx 跟随）",
    "authority.versionTable": "src/main/resources/db/migration/V7__client_versions.sql",
    "authority.builtinCodes": "V7 迁移插入 ch5/ch12（builtin=1）；V8 置 ch12 active",
    "authority.requestHeader": "ClientVersionService.java:54 HEADER=\"X-Client-Version\"",
    "authority.queryParam": "ClientVersionService.java:55 PARAM=\"cv\"",
    "authority.scriptsDir": "AGENTS.md §2：scripts-ch12 协议 162/库 44/事件 6，共 212 文件",
    "authority.protocol.cmdKey": "web-client/src/a12Client.ts:7 A12_KEY='7:;:78675;51;385'；docs/CLIENT_COMPAT.md 第 14 行",
    "authority.rules.characterLevelLimit": "RulesCatalog.java:31 CHARACTER_LEVEL_LIMIT=60",
    "authority.rules.cofThreshold": "RulesCatalog.java:33 COF_THRESHOLD=100",
    "authority.rules.cofPenaltyStep": "RulesCatalog.java:35 COF_PENALTY_STEP=10",
    "authority.rules.maxFatigue": "RulesCatalog.java:49 maxFatigue=156",
    "authority.rules.staminaRecoverIntervalSec": "RulesCatalog.java:51 60 秒",
    "authority.rules.staminaRecoverGain": "RulesCatalog.java:53 10",
    "authority.rules.tutorialDungeonId": "EtcCatalog.java:17 CS_TUTORIAL_DUNGEON=10000（优先读 dungeon.lst 中 Tutorial/Tutorial.dgn）",
    "authority.rules.tutorialMapId": "EtcCatalog.java:19 CS_TUTORIAL_MAP=61000",
    "authority.dataFiles": "data/ 目录 10 个文件（RulesCatalog 读取）",
    "combat": "rev2 可选段：verified 项有地址实证（variance 0.9/1.1 与 0.8/1.2 来自 motion-physics.md §1.1 dbl_10D6538/540/548/550；scales 10.0/0.01/100.0/0.9 来自 combat-skill-damage.md §5.2 flt_10DC9CC/10C26DC/10C99A4/10DC1C0）。crit/multiplier/cooldown 未在 DNF.exe 定位合成公式，全部 unverified(value=null)；web 现状 0.28/1.5/1.08/±8%/1.65+0.13L/700..25000 仅是 provisional 回退，见 fallback-policy.json provisionalFallbacks，不得视为 PC 事实",
    "monster": "rev2 可选段：唯一 verified 为 attackSpeed.permilleBase=1000（.mob [attack speed] 注释 1000=100%，monster-dungeon-ai.md §3.1）；moveSpeed.toPxPerSec、rhythm.* 缺省、damage.* 公式、hitRecovery 换算、reachPx 均未实证 → unverified(value=null)；web 现状 clamp(moveSpeed/260)、95+lv²×7.5+lv×38、12+lv×4.5、72/180 等是 provisional 回退，见 fallback-policy.json provisionalFallbacks",
    "compat.fallbackPolicy": "基线 profile 自身完整，回退策略用于其被其他 profile 继承时",
    "compat.driftPolicy": "PVF_EDITING.md：服务端可经 pvf_pending_edits/PvfWriter 改写 Script.pvf → sha256 漂移；以结构校验为准并告警"
  }
}

export const CH12_LINEA: unknown = {
  "schema": "line-a-physics/1",
  "profileId": "ch12",
  "status": "provisional",
  "notes": "线 A（物理/受击/判定）补充校准项。t6 engine 段之外的运行时可调项（schema engine 段 additionalProperties=false，不能并入 engine）。每项标注来源与不确定度。",
  "hitRecoveryPolicy": "pc-evidence",
  "pushAsidePolicy": "reaction",
  "playerCombo": {
    "reattackThresholdMs": 165,
    "resetGraceMs": 250,
    "provisional": true,
    "source": "t102（t95 §5 B3，[待证]）：旧 Web 自造连段阈值——可再攻击 phaseMs 阈值（基时长 165ms）与连段窗口容差（250ms，原 COMBO_RESET_GRACE_MS）；PC 连段窗口/可再攻击时机未定位（t95 §2.5/§6#2），默认保持现值，profile 可覆盖。"
  },
  "monsterCooldown": {
    "initialCooldownMs": 0,
    "initialCooldownStaggerMs": 0,
    "hitCooldownMode": "none",
    "provisional": true,
    "source": "t102（t95 §3.5/§5 A5，[待证]）：旧 Web 自造怪物初始冷却 650+(i%4)*260 与受击后 max(aiCooldownMs, hit.delayMs) 去除 → 默认 0 / none（不施加初始冷却、受击不额外抬 AI 冷却）；PC 字段/时机未定位，profile 可覆盖恢复。"
  },
  "townPortalTrigger": {
    "yTolerancePx": 6,
    "provisional": true,
    "source": "t111（t96 §4.5#2，[待证]）：旧 main.ts 自定 `[town movable area]` 门触发 Y 容差 ±6（无 PVF/C# 出处；PVF 只给 x y w h）→ 默认保留 6（非 PC 实证），可设 0 opt-in 严格按门矩形触发；PC 触发规则未实测（t97 城镇场景内未见地面传送门），不改触发方式/isMoving 门控/冷却/特殊值。"
  },
  "hitStopRaw": {
    "value": 60,
    "uncertain": true,
    "source": "provisional/工具默认：extract_pack.py:84 的默认字典；A12 全量 .atk（atk.json 3570 文件）中 hit stop/hitstop/hit delay/hit time/hit recovery 频次均为 0；v2[4] 的真实来源待 t4 动态校准。格式 = v2[4] 千分比样值，s = v2[4] * 0.01。"
  },
  "hitstop": {
    "ticks": 0,
    "uncertain": true,
    "source": "provisional/未定位：t1 §8.1 未能定位独立顿帧函数；旧 Go 4/4/7 tick 与 TS 2 tick 均无 EXE 出处，不保留。0=不启用独立顿帧；取得 t4 实测后只改 profile 此值（单测覆盖非零配置）。"
  },
  "decaySwitch": {
    "value": true,
    "source": "CSafeInt(this+0x2494)!=0 时才启用击退位移与线性减速（t1 §5.2）；字段语义未确认（t1 §11#7），PvE 正常受击默认 true。"
  },
  "floatRandom": {
    "vertical": [
      0.8,
      1.2
    ],
    "horizontal": [
      0.9,
      1.1
    ],
    "enabled": true,
    "source": "仅配置记录、运行时未消费（待 t20/t4）：t1 §6.2 静态实证区间 dbl_10D6548/550 (0.8~1.2，竖直初速 vz) 与 dbl_10D6538/540 (0.9~1.1，高度参数 v262)；消费点未定位，Go/TS 运行时均未应用（保持 golden 04 可复现）。"
  },
  "liftUpVz": {
    "scale": 1,
    "provisional": true,
    "source": "provisional/待 t4：浮空初速 vz = .atk [lift up] × scale；真实 vz 来自 .tvmp sub_1FB4D77（静态不可读）。旧 Go 的 1.58 经验系数无 EXE 证据，已移除；1.0 = 直接以 PVF [lift up] 为 vz0。"
  },
  "groundBounce": {
    "enabled": false,
    "factor": 0.32,
    "threshold": -180,
    "source": "Z 轴落地弹跳无 PC 静态证据（t1 §7：0x5075B8 是 X 轴水平 -0.2）；旧 Go 0.32 与 TS 0.28 均作废，默认禁用。"
  },
  "horizontalBounce": {
    "enabledOnLand": true,
    "provisional": true,
    "source": "公式实证：X 轴 vx = trunc(vx × -0.2)（0x5075B8，t1 §7），系数取 engine.hit.bounceFactor。触发条件（phys+0xDC==4、this+0x22F0 标记）静态未完全定位，本轮以「浮空落地」与「撞世界 X 边界」为触发近似，标 provisional。"
  },
  "downTicks": {
    "value": 42,
    "provisional": true,
    "source": "provisional/旧值：倒地持续 tick（旧 Go 42/弹跳后 48，无出处）；Go/TS 统一为一个可配置值，待 t4 校准。"
  },
  "specialReaction3": {
    "enabled": false,
    "source": "reaction=3 ([damage except human]) → sub_56CE30 未反编译（t1 §11#8）；缺省不启用，按 else 分支计算并告警（Go/TS 均不崩）。"
  },
  "jumpVzFallbackPxPerSec": {
    "value": 430,
    "provisional": true,
    "source": "provisional：[jump power] 取不到时的缺省（.chr 剑士 430；sim.go 旧 fallback 值）；.tvmp sub_1FB4D77 静态不可读，待 t4 动态校准。"
  },
  "input": {
    "dashTapWindowFrames": 16,
    "keys": {
      "left": "ArrowLeft",
      "right": "ArrowRight",
      "up": "ArrowUp",
      "down": "ArrowDown",
      "jump": "KeyC",
      "attack": "KeyX",
      "skill1": "KeyZ",
      "dashKeys": [
        "ShiftLeft",
        "ShiftRight"
      ]
    },
    "source": "旧 TS input.ts 键位与双击窗口（MOVE-07 P1：PC 键位由 1:235 配置、t4 未实测；外置以便各版本覆盖，不是 A12 实证）"
  },
  "downFriction": 0.82,
  "hitGroundedFriction": 0.92,
  "actionWalkSpeedFactor": 0.78,
  "droppedItemGravityPxPerSecSq": {
    "value": 1980,
    "provisional": true,
    "source": "provisional：旧 TS 掉落物重力 0.55 px/tick²（×60²=1980 px/s²）换算为统一单位；无 PC 证据（线 B/t20 数据化掉落物物理）。"
  },
  "projectileGravityPxPerSecSq": {
    "stinger": 900,
    "grenade": 1512,
    "provisional": true,
    "source": "provisional：旧 TS 投掷物重力 stinger 0.25 px/tick²(×60²=900)、grenade 0.42 px/tick²(×60²=1512)；投掷物其余水平/垂直单位仍为 px/tick（整条投掷物数据化归 t20）。"
  },
  "invuln": {
    "onCharacterLiveMs": 2000,
    "grabMs": 1500,
    "grabLoopMs": 1300,
    "monsterHitMs": 650,
    "provisional": true,
    "source": "provisional：旧 TS 硬编码无敌毫秒值（线上复活 2000 / 抓取 1500 / 抓取循环 1300 / 怪物命中玩家 650）；无 PC 证据，外置以便按版本覆盖。"
  },
  "fallbacks": {
    "hitRecoveryMs": 500,
    "hitstunAfterHitMs": 320,
    "source": "旧 TS 兜底值：.mob [hit recovery] 缺失时 500；受击硬直兜底 320ms（无 PC 证据，登记待 t4/t20 校准；Go 内核用 core.json goblin.hitRecovery 数值，无此兜底，仅 TS 使用）。"
  },
  "attackFallbacks": {
    "attack1": {
      "reaction": "damage",
      "damageBonus": -15,
      "pushAside": 30,
      "liftUp": 30
    },
    "attack2": {
      "reaction": "damage",
      "damageBonus": 0,
      "pushAside": 30,
      "liftUp": 0
    },
    "attack3": {
      "reaction": "down",
      "damageBonus": 20,
      "pushAside": 40,
      "liftUp": 300
    },
    "gunner": {
      "attack1": {
        "reaction": "down",
        "damageBonus": -30,
        "pushAside": 150,
        "liftUp": 100
      },
      "attack2": {
        "reaction": "down",
        "damageBonus": -20,
        "pushAside": 150,
        "liftUp": 100
      },
      "attack3": {
        "reaction": "down",
        "damageBonus": 0,
        "pushAside": 200,
        "liftUp": 200
      }
    },
    "source": "线 A 显式回退表：顶层 attack1..3 为剑士，与 core.json swordman.attacks 同值（A12 PVF character/swordman/attackinfo/attack1..3.atk 的 [damage reaction]/[damage bonus]/[push aside]/[lift up] 导出，dmg 为整数、liftUp px/s、pushAside 本内核不参与 sub_5062F0 初速）；gunner.attack1/2 为 A12 PVF character/gunner/(at)attackinfo/attack1..2.atk 实测值（down/100/-30/150 与 down/100/-20/150），gunner.attack3 无对应 attack3.atk（PVF 实测），取手炮子弹 passiveobject/character/gunner/attackinfo/jumpbullethandcannon.atk 实测（down/200/无 damage bonus→0/200），属 provisional（非手炮武器第 3 段仍用该回退）；仅在运行时 .atk 尚未就绪时使用并去重告警，就绪后以 PVF .atk 为准（见 docs/impl/line-a-physics.md §9#19）。"
  },
  "backstep": {
    "recoilVxPerTick": 4.4,
    "vzPerTick": 4.2,
    "note": "provisional：后跳（技能 #169）旧 TS 自造值；统一换算为 px/s ×60 = 264 / 252"
  },
  "hitboxes": {
    "playerAttackDepth": 92,
    "playerAttackZMin": 0,
    "mobHurtHeightDefault": 76,
    "mobHurtHeightDown": 28,
    "playerHurtHalfW": 22,
    "playerHurtHalfH": 16,
    "playerHurtHeight": 92,
    "mobHurtHalfW": 22,
    "mobHurtHalfH": 16,
    "playerAttack1Fallback": {
      "x": 16,
      "y": -16,
      "z": 0,
      "w": 112,
      "h": 32,
      "d": 92
    },
    "playerAttack2Fallback": {
      "x": 16,
      "y": -16,
      "z": 0,
      "w": 112,
      "h": 32,
      "d": 92
    },
    "source": "playerAttack1/2Fallback 来自旧 Go sim.go:327-330（attack1/2 .ani 无 0x0F 攻击框，t2 §4 指出可能为武器判定/引擎默认盒，未定位 → provisional 可配置表）；attack3 帧 2/3 攻击框来自 PVF .ani 实测（t2 §4.3）；mob hurtbox 优先由 .mob width/depth/floatingHeight 数据驱动，缺省用此表。"
  },
  "hintErrors": {
    "get-item:4": "物品栏空间不足！",
    "move-map:19": "无法换房：目标房间不存在或不相邻",
    "move-map:22": "无法换房：当前状态不可换房",
    "drop-item:0": "丢弃失败",
    "dungeon-enter:22": "今日疲劳值已耗尽，无法进入地下城",
    "dungeon-enter:8": "进入地下城条件不符",
    "dungeon-enter:27": "深渊派对入场材料不足，无法进入地下城",
    "use-coin:2": "复活币不足，无法复活",
    "use-coin:19": "当前状态无法使用复活币",
    "use-stackable:19": "该消耗品当前无法使用（仅限特定场景或冷却中）",
    "buy-item:10": "金币不足，无法购买",
    "buy-item:17": "无法购买该物品",
    "buy-item:18": "物品栏空间不足！",
    "sell-item:1": "无法出售该物品",
    "sell-item:23": "任务物品无法出售",
    "compound:4": "物品栏空间不足！",
    "compound:10": "金币、材料或技能不足，无法生产",
    "compound:17": "无法生产该物品"
  },
  "hintErrorsSource": "t116（t109 HINT-ERR-07）：错误码→提示文案表（键 kind:code；由 main.ts loadHintTexts 注入 HintRuntime.overrides；缺键回退 errorText 内置默认）。PVF 无统一 ErrorCode→文案表（t96 §5.2）；get-item:4/buy-item:18/compound:4 复用 etc/etc.chn.str game_server_msg_133 清洗句「物品栏空间不足！」；dungeon-enter:22 与 dungeonEngine 本地疲劳提示统一；其余为说明性中文（PC 未实测文案）。"
}

export const CH5_PROFILE: unknown = {
  "schemaVersion": 1,
  "profileId": "ch5",
  "displayName": "第五章·进化之光（国服 A5）",
  "status": "draft",
  "notes": "A5 兼容草稿。截至 2027-01-01，game-files/ch5 与 game-files/client 均不存在，A5 的 Script.pvf 与音频/NPK 资源未落盘；本 profile 只填写已核实项（补丁集 DNF_test.exe 指纹、scripts/ 目录、client_versions 路径规则、继承白名单），engine 与 detect.pvf 置 null。禁止在 engine 为 null 时套用 A12 的行走/重力/受击常量冒充 A5 事实——运行时只能进入 pvf-only 模式并显式告警；t23/t25（ch5-engineer）采集到真实 A5 资源后，把本文件提升为 status=candidate 并填入实测值。",
  "detect": {
    "manifestVersion": null,
    "pvf": null,
    "exe": {
      "file": "DNF_test.exe",
      "size": 25829376,
      "sha256": "1d04ba539b8865a7e2080e64c4cc4967e7b7ea8819d14e861d928f810cea23a1"
    },
    "scriptVersion": null
  },
  "engine": null,
  "combat": null,
  "monster": null,
  "pvf": {
    "file": "Script.pvf",
    "encoding": {
      "default": "cp949",
      "localized": "gbk",
      "localizedMarker": ".chn.",
      "path": "cp949",
      "aniTextFallback": "euc-kr"
    },
    "lists": {
      "character/character.lst": null,
      "npc/npc.lst": null,
      "town/town.lst": null,
      "region/region.lst": null,
      "quest/quest.lst": null,
      "monster/monster.lst": null,
      "itemshop/itemshop.lst": null,
      "passiveobject/passiveobject.lst": null
    },
    "ruleFiles": [
      {
        "path": "etc/etcparameter.etc",
        "required": true,
        "tags": [
          "script version",
          "hit recovery max",
          "hit delay time max",
          "hit delay time min",
          "stand up invincible time",
          "damage fomula constant",
          "equipment weight constant"
        ]
      }
    ],
    "scriptTypes": {
      ".chr": {
        "required": true,
        "binary": false,
        "fieldTable": "examples/pvf-fields-a12.json#/scriptTypes/.chr"
      },
      ".atk": {
        "required": true,
        "binary": false,
        "fieldTable": "examples/pvf-fields-a12.json#/scriptTypes/.atk"
      },
      ".ani": {
        "required": true,
        "binary": true,
        "fieldTable": "examples/pvf-fields-a12.json#/scriptTypes/.ani"
      },
      ".mob": {
        "required": true,
        "binary": false,
        "fieldTable": "examples/pvf-fields-a12.json#/scriptTypes/.mob"
      },
      ".skl": {
        "required": true,
        "binary": false,
        "fieldTable": "examples/pvf-fields-a12.json#/scriptTypes/.skl"
      },
      ".equ": {
        "required": false,
        "binary": false,
        "fieldTable": "examples/pvf-fields-a12.json#/scriptTypes/.equ"
      },
      ".stk": {
        "required": false,
        "binary": false,
        "fieldTable": "examples/pvf-fields-a12.json#/scriptTypes/.stk"
      },
      ".qst": {
        "required": false,
        "binary": false,
        "fieldTable": "examples/pvf-fields-a12.json#/scriptTypes/.qst"
      },
      ".dgn": {
        "required": false,
        "binary": false,
        "fieldTable": "examples/pvf-fields-a12.json#/scriptTypes/.dgn"
      },
      ".twn": {
        "required": false,
        "binary": false,
        "fieldTable": "examples/pvf-fields-a12.json#/scriptTypes/.twn"
      },
      ".npc": {
        "required": false,
        "binary": false,
        "fieldTable": "examples/pvf-fields-a12.json#/scriptTypes/.npc"
      },
      ".shp": {
        "required": false,
        "binary": false,
        "fieldTable": "examples/pvf-fields-a12.json#/scriptTypes/.shp"
      },
      ".map": {
        "required": false,
        "binary": false,
        "fieldTable": "examples/pvf-fields-a12.json#/scriptTypes/.map"
      }
    }
  },
  "assets": {
    "manifestApi": "/api/update/manifest",
    "fileApi": "/api/update/file?path={path}",
    "imageRoots": [
      "ImagePacks2",
      "ImagePacks4"
    ],
    "imagePrecedence": "ImagePacks2-first",
    "soundRoots": [
      "SoundPacks"
    ],
    "musicRoots": [
      "Music"
    ],
    "audioIndex": null,
    "img": {
      "npkMagic": "NeoplePack_Bill",
      "npkNameKey": "puchikon@neople dungeon and fighter DNF…(补 DNF 至 255 字节, 末尾 0)",
      "versions": [
        1,
        2,
        4
      ],
      "formats": [
        "0x0e",
        "0x0f",
        "0x10"
      ],
      "compressions": [
        "0x05",
        "0x06"
      ],
      "refTag": "0x11"
    },
    "optionalRoots": [
      "Video",
      "fonts",
      "start",
      "Tenio"
    ]
  },
  "authority": {
    "versionTable": "client_versions",
    "builtinCodes": [
      "ch5",
      "ch12"
    ],
    "requestHeader": "X-Client-Version",
    "queryParam": "cv",
    "scriptsDir": "src/main/resources/scripts",
    "protocol": {
      "cmdKey": null
    },
    "rules": {
      "characterLevelLimit": 60,
      "cofThreshold": 100,
      "cofPenaltyStep": 10,
      "maxFatigue": 156,
      "staminaRecoverIntervalSec": 60,
      "staminaRecoverGain": 10,
      "tutorialDungeonId": 10000,
      "tutorialMapId": 61000
    },
    "dataFiles": [
      "channel_info.etc",
      "daily_items.etc",
      "disjoint.ini",
      "dungeon_tickets.ini",
      "open_schedules.etc",
      "pvp_channels.etc",
      "seria_decoration.ini",
      "server.ini",
      "sp_table.etc",
      "village_siege.ini"
    ]
  },
  "compat": {
    "baselineFor": "ch12",
    "inherits": [
      "ch12"
    ],
    "inheritable": [
      "pvf.encoding",
      "pvf.file",
      "assets.img",
      "assets.manifestApi",
      "assets.fileApi",
      "assets.imagePrecedence",
      "assets.soundRoots",
      "assets.musicRoots",
      "assets.imageRoots"
    ],
    "mustRevalidate": [
      "detect.*",
      "engine.*",
      "pvf.lists",
      "pvf.ruleFiles",
      "assets.audioIndex",
      "authority.scriptsDir",
      "authority.protocol.cmdKey",
      "authority.rules",
      "combat",
      "monster"
    ],
    "fallbackPolicy": "pvf-only",
    "driftPolicy": "reject"
  },
  "provenance": {
    "engine": "null：A5 的 DNF_test.exe 尚未逆向/实测，引擎常量未知；运行时禁止套用 A12 常量，进入 pvf-only 模式并告警",
    "detect.manifestVersion": "null：A5 游戏目录未就绪，尚无清单摘要",
    "detect.pvf": "null：A5 Script.pvf 未落盘（game-files/ch5、game-files/client 均不存在）",
    "detect.scriptVersion": "null：A5 etc/etcparameter.etc [script version] 尚未读取",
    "detect.exe.sha256": "client-patch/DNF_test.exe：25829376 字节，sha256 1d04ba53…（Get-FileHash，2027-01-01）",
    "detect.exe.size": "client-patch/DNF_test.exe 字节数 25829376（Get-Item，2027-01-01）",
    "detect.exe.file": "client-patch/manifest.json 的 DNF_test.exe 条目；AGENTS.md §2：A5 主程序 DNF_test.exe",
    "status": "game-files/ch5 与 game-files/client 当前不存在；A5 Script.pvf 资源由 t23 准备",
    "assets.audioIndex": "null：A5 尚无 audio.xml 实测；提升为 candidate 前必须填入真实 path/size/sha256",
    "authority.scriptsDir": "src/main/resources/scripts：212 文件（与 scripts-ch12 同一计数，实测目录存在）",
    "authority.protocol.cmdKey": "null：A5 协议脚本 scripts/lib/proto.js 不内置 A12 密钥；客户端 A5 线格式待 t8/t21 补齐，禁止套用 A12 密钥",
    "pvf.file": "ClientVersionService.rootFor：DEFAULT（ch5）→ dnf.paths.game-root（./game-files/client）；pvf 缺省 = root/Script.pvf",
    "pvf.lists": "全部 null：A5 各 .lst 条目数待实测；提升为 candidate 前须逐项填写",
    "pvf.ruleFiles": "待 A5 PVF 实测：标签列表沿用 A5 etcparameter.etc 的预期标签，是否存在由 t23 验证",
    "authority.rules": "RulesCatalog.java（服务端全局单例常量，与激活版本无关：60/100/10/156/60/10）；EtcCatalog.java:17,19（10000/61000）。data/*.ini 覆盖值由服务端决定，客户端只读",
    "compat.inheritable": "继承白名单只含 PVF/资源容器格式与编码规则（与客户端主程序无关）；engine/detect 一律不继承",
    "compat.fallbackPolicy": "pvf-only：engine 为 null 时的运行模式，直到 t23/t25 实测完 A5 引擎常量",
    "compat.driftPolicy": "reject：A5 资源未就绪，任何指纹不匹配都应拒绝并按 crashtoast 提示，禁止静默套用",
    "combat": "null：A5 的暴击/倍率/浮动/冷却钳制等系数未实测，禁止继承 A12 combat 段（combat/monster 不在 inheritable 白名单；即使 inheritance 允许也只取白名单项）；保持 null 直到 DNF_test.exe 与 A5 PVF 实证",
    "monster": "null：A5 的怪物速度/节奏/伤害/硬直/攻击距离换算系数未实测，禁止继承 A12 monster 段；保持 null 直到 A5 资源与主程序实证"
  }
}
