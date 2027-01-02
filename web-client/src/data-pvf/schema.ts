// 由 docs/design/schemas/version-profile.schema.json 机械生成（dnf/version-profile/1 rev2）。
// 用于运行时 validateVersionProfile 的 JSON Schema 子集校验；修改 schema 后需同步重建。
export const VERSION_PROFILE_SCHEMA: Record<string, unknown> = {
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "dnf/version-profile/1",
  "title": "DNF 客户端版本 Profile（版本化 PVF/引擎/资源/服务端权威配置）",
  "description": "一个 profile 对应一个 client_versions.code（如 ch12 / ch5）。数值均按运行时可直接消费的扁平形式给出；provenance 记录每个数值的证据位置（IDA 地址、源码行、PVF 实测）。详细设计见 docs/design/versioned-pvf-schema.md。rev2（t33，2027-01-01）向后兼容扩展：新增可选 combat / monster 段（仅版本化系数，可为 null/coef/coefRange；无实证数值不得写死），并在 $defs 规范 matched / mode 枚举与 resolution 映射（取消 default）。schemaVersion 仍为 1，旧 profile 不加 combat/monster 仍通过。",
  "type": "object",
  "additionalProperties": false,
  "required": [
    "schemaVersion",
    "profileId",
    "displayName",
    "status",
    "detect",
    "engine",
    "pvf",
    "assets",
    "authority",
    "compat"
  ],
  "properties": {
    "schemaVersion": {
      "const": 1
    },
    "profileId": {
      "type": "string",
      "pattern": "^[a-z][a-z0-9_-]{0,31}$",
      "description": "与 client_versions.code 相同（ClientVersionService.CODE 正则，见 ClientVersionService.java:58）"
    },
    "displayName": {
      "type": "string",
      "minLength": 1
    },
    "status": {
      "enum": [
        "baseline",
        "candidate",
        "draft"
      ],
      "description": "baseline=A12 实测基线；candidate=资源齐备待实测；draft=字段未验证，仅占位"
    },
    "notes": {
      "type": "string"
    },
    "detect": {
      "$ref": "#/$defs/detect"
    },
    "engine": {
      "$ref": "#/$defs/engine"
    },
    "combat": {
      "$ref": "#/$defs/combat"
    },
    "monster": {
      "$ref": "#/$defs/monster"
    },
    "pvf": {
      "$ref": "#/$defs/pvf"
    },
    "assets": {
      "$ref": "#/$defs/assets"
    },
    "authority": {
      "$ref": "#/$defs/authority"
    },
    "compat": {
      "$ref": "#/$defs/compat"
    },
    "provenance": {
      "type": "object",
      "description": "键为 profile 内的点分路径，值为证据（IDA 地址/源码 文件:行/PVF 实测/命令）。校验器会检查每个键对应的路径在 profile 中存在。",
      "additionalProperties": {
        "type": "string",
        "minLength": 1
      }
    }
  },
  "$defs": {
    "n": {
      "type": "number"
    },
    "nonNeg": {
      "type": "number",
      "minimum": 0
    },
    "positive": {
      "type": "number",
      "exclusiveMinimum": 0
    },
    "speed4": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "x",
        "xSlant",
        "y",
        "ySlant"
      ],
      "properties": {
        "x": {
          "$ref": "#/$defs/positive"
        },
        "xSlant": {
          "$ref": "#/$defs/positive"
        },
        "y": {
          "$ref": "#/$defs/positive"
        },
        "ySlant": {
          "$ref": "#/$defs/positive"
        }
      }
    },
    "pvePvp": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "pve",
        "pvp"
      ],
      "properties": {
        "pve": {
          "$ref": "#/$defs/n"
        },
        "pvp": {
          "$ref": "#/$defs/n"
        }
      }
    },
    "coef": {
      "description": "版本化系数（rev2）。null=未证实且无回退；对象必须带 status/source。verified：value 必须为数字、不得 fallback；provisional：value 必须为数字且 fallback=true，表示非 PC 实证的显式回退占位（使用时告警）；unverified：value 必须为 null（记录已评估但无可信数值）。",
      "oneOf": [
        {
          "type": "null"
        },
        {
          "type": "object",
          "additionalProperties": false,
          "required": [
            "status",
            "value",
            "source"
          ],
          "properties": {
            "status": {
              "enum": [
                "verified",
                "provisional",
                "unverified"
              ]
            },
            "value": {
              "type": [
                "number",
                "null"
              ]
            },
            "source": {
              "type": "string",
              "minLength": 1
            },
            "fallback": {
              "type": "boolean",
              "description": "provisional 必须为 true；verified 不得为 true"
            },
            "note": {
              "type": "string"
            }
          }
        }
      ]
    },
    "coefRange": {
      "description": "版本化系数区间（rev2），应用于随机浮动上下限。语义同 coef：verified 时 min/max 为数字且 min<=max；provisional 时数字且 fallback=true；unverified 时 min/max 为 null。",
      "oneOf": [
        {
          "type": "null"
        },
        {
          "type": "object",
          "additionalProperties": false,
          "required": [
            "status",
            "min",
            "max",
            "source"
          ],
          "properties": {
            "status": {
              "enum": [
                "verified",
                "provisional",
                "unverified"
              ]
            },
            "min": {
              "type": [
                "number",
                "null"
              ]
            },
            "max": {
              "type": [
                "number",
                "null"
              ]
            },
            "source": {
              "type": "string",
              "minLength": 1
            },
            "fallback": {
              "type": "boolean"
            },
            "note": {
              "type": "string"
            }
          }
        }
      ]
    },
    "combat": {
      "description": "可选段（rev2）：版本化战斗系数（暴击/倍率/浮动/冷却钳制/属性缩放）。未证实字段必须为 null 或 unverified/provisional 标记；不得把 web 端现状硬编码写成 verified。缺失该段等价于整体未提供（不继承、不套用）。",
      "oneOf": [
        {
          "type": "null"
        },
        {
          "type": "object",
          "additionalProperties": false,
          "properties": {
            "crit": {
              "oneOf": [
                {
                  "type": "null"
                },
                {
                  "type": "object",
                  "additionalProperties": false,
                  "properties": {
                    "rate": {
                      "$ref": "#/$defs/coef",
                      "description": "暴击率合成系数（未定位合成公式 → null）"
                    },
                    "damageMultiplier": {
                      "$ref": "#/$defs/coef"
                    },
                    "backAttackRate": {
                      "$ref": "#/$defs/coef"
                    },
                    "backAttackMultiplier": {
                      "$ref": "#/$defs/coef"
                    }
                  }
                }
              ]
            },
            "multiplier": {
              "oneOf": [
                {
                  "type": "null"
                },
                {
                  "type": "object",
                  "additionalProperties": false,
                  "properties": {
                    "skillLevelBase": {
                      "$ref": "#/$defs/coef",
                      "description": "技能倍率等级项基数（PC 未定位 → null；web 自造见 fallback-policy.provisionalFallbacks）"
                    },
                    "skillLevelStep": {
                      "$ref": "#/$defs/coef"
                    },
                    "damageBonusPercent": {
                      "$ref": "#/$defs/coef"
                    }
                  }
                }
              ]
            },
            "variance": {
              "oneOf": [
                {
                  "type": "null"
                },
                {
                  "type": "object",
                  "additionalProperties": false,
                  "properties": {
                    "horizontal": {
                      "$ref": "#/$defs/coefRange",
                      "description": "击退/浮空水平随机浮动（A12 实证 0.9~1.1）"
                    },
                    "vertical": {
                      "$ref": "#/$defs/coefRange",
                      "description": "浮空竖直速度随机浮动（A12 实证 0.8~1.2）"
                    }
                  }
                }
              ]
            },
            "cooldown": {
              "oneOf": [
                {
                  "type": "null"
                },
                {
                  "type": "object",
                  "additionalProperties": false,
                  "properties": {
                    "clampMinMs": {
                      "$ref": "#/$defs/coef",
                      "description": "技能冷却下限钳制（PC 未定位 → null；web 现状 700 见 provisionalFallbacks）"
                    },
                    "clampMaxMs": {
                      "$ref": "#/$defs/coef",
                      "description": "技能冷却上限钳制（PC 未定位 → null；web 现状 25000 见 provisionalFallbacks）"
                    }
                  }
                }
              ]
            },
            "scales": {
              "oneOf": [
                {
                  "type": "null"
                },
                {
                  "type": "object",
                  "additionalProperties": false,
                  "properties": {
                    "attributeRead": {
                      "$ref": "#/$defs/coef",
                      "description": "[physical attack] 等属性读入缩放（A12 flt_10DC9CC=10.0）"
                    },
                    "statusRate": {
                      "$ref": "#/$defs/coef",
                      "description": "千分比→倍率（A12 flt_10C26DC=0.01）"
                    },
                    "percent": {
                      "$ref": "#/$defs/coef",
                      "description": "进度/百分比基准（A12 flt_10C99A4=100.0）"
                    },
                    "skillFlat": {
                      "$ref": "#/$defs/coef",
                      "description": ".skl 属性压平缩放（A12 flt_10DC1C0=0.9；数值有地址实证，但消费语义未证实 → note 标注，不改 status）"
                    }
                  }
                }
              ]
            }
          }
        }
      ]
    },
    "monster": {
      "description": "可选段（rev2）：版本化怪物系数（速度/攻击节奏/伤害/硬直/攻击距离）。PVF 字段本身（[move speed]/[attack delay]/[cooltime] 等）由 .mob 读取，本段只放把 PVF 数值转成运行时行为的版本系数；无实证一律 null 或 provisional。",
      "oneOf": [
        {
          "type": "null"
        },
        {
          "type": "object",
          "additionalProperties": false,
          "properties": {
            "moveSpeed": {
              "oneOf": [
                {
                  "type": "null"
                },
                {
                  "type": "object",
                  "additionalProperties": false,
                  "properties": {
                    "sourceTag": {
                      "type": "string",
                      "minLength": 1
                    },
                    "toPxPerSec": {
                      "$ref": "#/$defs/coef",
                      "description": "PVF [move speed] 数值 → px/s 的乘数（A12 是否直接 px/s 未实证 → null；web 现状 /260 见 provisionalFallbacks）"
                    }
                  }
                }
              ]
            },
            "attackSpeed": {
              "oneOf": [
                {
                  "type": "null"
                },
                {
                  "type": "object",
                  "additionalProperties": false,
                  "properties": {
                    "sourceTag": {
                      "type": "string",
                      "minLength": 1
                    },
                    "permilleBase": {
                      "$ref": "#/$defs/coef",
                      "description": "PVF [attack speed] 的 100% 基准（A12 注释 1000=100%）"
                    },
                    "scalePolicy": {
                      "type": "string",
                      "enum": [
                        "legacy",
                        "divide"
                      ],
                      "description": "t102（t95 §2.2/§3.5）：攻速缩放策略。'divide'（默认；A12 基线显式）= 动作时长/windup ÷ attackSpeedScale（PVF [attack speed] 注释 1000=100% 调动画整体速度的语义依据；EXE 消费点未定位 → provisional）；'legacy' = 显式 opt-in 旧 Web 不缩放基线（220/520 + attackDelay×jitter）"
                    }
                  }
                }
              ]
            },
            "rhythm": {
              "oneOf": [
                {
                  "type": "null"
                },
                {
                  "type": "object",
                  "additionalProperties": false,
                  "properties": {
                    "attackDelayFallbackMs": {
                      "$ref": "#/$defs/coef",
                      "description": ".mob [attack delay] 缺失时的缺省 ms（PC 缺省未证实 → null）"
                    },
                    "cooltimeFallbackMs": {
                      "$ref": "#/$defs/coef"
                    },
                    "thinkTermFallbackMs": {
                      "$ref": "#/$defs/coef"
                    },
                    "destinationChangeTermFallbackMs": {
                      "$ref": "#/$defs/coef"
                    }
                  }
                }
              ]
            },
            "damage": {
              "oneOf": [
                {
                  "type": "null"
                },
                {
                  "type": "object",
                  "additionalProperties": false,
                  "properties": {
                    "hpBase": {
                      "$ref": "#/$defs/coef",
                      "description": "怪物 HP 公式常数（PC 客户端血量为数据驱动，未定位该公式 → null）"
                    },
                    "hpPerLevel": {
                      "$ref": "#/$defs/coef"
                    },
                    "hpPerLevelSquared": {
                      "$ref": "#/$defs/coef"
                    },
                    "attackBase": {
                      "$ref": "#/$defs/coef"
                    },
                    "attackPerLevel": {
                      "$ref": "#/$defs/coef"
                    },
                    "difficultyMul": {
                      "$ref": "#/$defs/coef"
                    },
                    "bossMul": {
                      "$ref": "#/$defs/coef"
                    },
                    "championMul": {
                      "$ref": "#/$defs/coef"
                    }
                  }
                }
              ]
            },
            "hitRecovery": {
              "oneOf": [
                {
                  "type": "null"
                },
                {
                  "type": "object",
                  "additionalProperties": false,
                  "properties": {
                    "formulaScale": {
                      "$ref": "#/$defs/coef",
                      "description": "怪物是否沿用玩家硬直公式未证实（t3 U6）→ null"
                    },
                    "formulaOffsetMs": {
                      "$ref": "#/$defs/coef"
                    }
                  }
                }
              ]
            },
            "reachPx": {
              "oneOf": [
                {
                  "type": "null"
                },
                {
                  "type": "object",
                  "additionalProperties": false,
                  "properties": {
                    "melee": {
                      "$ref": "#/$defs/coef",
                      "description": "近战攻击距离（PVF [keep distance with target]/攻击框驱动，web 现状 72/180 未实证 → null）"
                    },
                    "ranged": {
                      "$ref": "#/$defs/coef"
                    }
                  }
                }
              ]
            }
          }
        }
      ]
    },
    "matched": {
      "description": "版本匹配结果枚举（rev2 统一；取消 default/fallback）。exact=code+指纹精确；drifted=code/exe 命中但 pvf sha 漂移且结构校验通过且 driftPolicy 允许；compatible=无 code 但软指纹（exe/结构）命中；unknown=未命中任何已登记 profile。",
      "enum": [
        "exact",
        "drifted",
        "compatible",
        "unknown"
      ]
    },
    "mode": {
      "description": "运行模式枚举（rev2 统一；取消 default）。唯一映射：matched=unknown → mode=rejected（不进入任何玩法）；matched∈{exact,drifted,compatible} 且 profile.engine!==null 且 profile.compat.fallbackPolicy!=='pvf-only' → mode 取 matched 的对应值（即 exact/drifted/compatible）；matched∈{exact,drifted,compatible} 但 profile.engine===null 或 fallbackPolicy==='pvf-only' → mode=pvf-only（命中 profile 且引擎常量未校准，告警；不进入依赖引擎常量的玩法）。禁止把 unknown 映射到 pvf-only。",
      "enum": [
        "exact",
        "drifted",
        "compatible",
        "pvf-only",
        "rejected"
      ]
    },
    "resolution": {
      "description": "resolveProfile 的规范输出（D2 按此返回；校验器以 examples/resolution-cases.json 回归）。engineConstantsAllowed 仅 mode∈{exact,drifted,compatible} 为 true。",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "matched",
        "mode",
        "profileId",
        "engineConstantsAllowed",
        "warnings"
      ],
      "properties": {
        "matched": {
          "$ref": "#/$defs/matched"
        },
        "mode": {
          "$ref": "#/$defs/mode"
        },
        "profileId": {
          "type": [
            "string",
            "null"
          ]
        },
        "engineConstantsAllowed": {
          "type": "boolean"
        },
        "warnings": {
          "type": "array",
          "items": {
            "type": "string"
          }
        }
      }
    },
    "detect": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "manifestVersion",
        "pvf",
        "exe",
        "scriptVersion"
      ],
      "description": "版本检测指纹。值为 null 表示该版本尚未采集（候选/草稿 profile 允许），此时只能按结构检测降级运行。",
      "properties": {
        "manifestVersion": {
          "type": [
            "string",
            "null"
          ],
          "description": "/api/update/manifest 的 version（GameFileService.recomputeVersion：路径排序 + sha256 的摘要前 16 hex）"
        },
        "pvf": {
          "oneOf": [
            {
              "type": "null"
            },
            {
              "type": "object",
              "additionalProperties": false,
              "required": [
                "size",
                "sha256",
                "entries",
                "header",
                "legacyXor"
              ],
              "properties": {
                "size": {
                  "$ref": "#/$defs/positive"
                },
                "sha256": {
                  "type": "string",
                  "pattern": "^[0-9a-f]{64}$"
                },
                "entries": {
                  "$ref": "#/$defs/positive"
                },
                "legacyXor": {
                  "type": "boolean"
                },
                "header": {
                  "type": "object",
                  "additionalProperties": false,
                  "required": [
                    "guidLen",
                    "guid",
                    "formatVersion",
                    "treeLength",
                    "treeKey",
                    "fileCount",
                    "bodyBase"
                  ],
                  "properties": {
                    "guidLen": {
                      "$ref": "#/$defs/positive"
                    },
                    "guid": {
                      "type": "string",
                      "minLength": 1
                    },
                    "formatVersion": {
                      "$ref": "#/$defs/n"
                    },
                    "treeLength": {
                      "$ref": "#/$defs/positive"
                    },
                    "treeKey": {
                      "$ref": "#/$defs/n"
                    },
                    "fileCount": {
                      "$ref": "#/$defs/positive"
                    },
                    "bodyBase": {
                      "$ref": "#/$defs/n"
                    }
                  }
                },
                "etcParameterSha256": {
                  "type": "string",
                  "pattern": "^[0-9a-f]{64}$"
                }
              }
            }
          ]
        },
        "exe": {
          "oneOf": [
            {
              "type": "null"
            },
            {
              "type": "object",
              "additionalProperties": false,
              "required": [
                "file",
                "size",
                "sha256"
              ],
              "properties": {
                "file": {
                  "type": "string",
                  "minLength": 1
                },
                "size": {
                  "$ref": "#/$defs/positive"
                },
                "sha256": {
                  "type": "string",
                  "pattern": "^[0-9a-f]{64}$"
                }
              }
            }
          ]
        },
        "scriptVersion": {
          "type": [
            "string",
            "null"
          ],
          "description": "etc/etcparameter.etc 的 [script version] 原值（A12 实测 20110217）"
        },
        "entryCounts": {
          "type": "object",
          "description": "按扩展名统计的 PVF 条目数，用于结构检测（允许区间由 detection.thresholds 给出）",
          "additionalProperties": {
            "$ref": "#/$defs/nonNeg"
          }
        }
      }
    },
    "engine": {
      "oneOf": [
        {
          "type": "null",
          "description": "null=该版本引擎常量未逆向，禁止运行时套用 A12 常量；只能以 pvf-only 模式运行并显式告警"
        },
        {
          "type": "object",
          "additionalProperties": false,
          "required": [
            "tickHz",
            "movement",
            "physics",
            "hit"
          ],
          "properties": {
            "tickHz": {
              "type": "number",
              "exclusiveMinimum": 0,
              "maximum": 240
            },
            "movement": {
              "type": "object",
              "additionalProperties": false,
              "required": [
                "walk",
                "dash",
                "airYDivisor",
                "dashJumpX",
                "speedRateScale",
                "speedRateMax"
              ],
              "properties": {
                "walk": {
                  "$ref": "#/$defs/speed4"
                },
                "dash": {
                  "$ref": "#/$defs/speed4"
                },
                "airYDivisor": {
                  "$ref": "#/$defs/positive",
                  "description": "普通跳空中 Y 速度 = floor(walk.y / divisor)，A12=2 → 57/47"
                },
                "dashJumpX": {
                  "$ref": "#/$defs/n",
                  "description": "前冲跳 X 速度（A12=286，Y=0）"
                },
                "speedRateScale": {
                  "$ref": "#/$defs/positive",
                  "description": "moveSpeed 千分比转倍率的除数（A12 0.001，即 /1000）"
                },
                "speedRateMax": {
                  "$ref": "#/$defs/positive",
                  "description": "getMoveSpeedRate 上限（A12 1.0）"
                }
              }
            },
            "physics": {
              "type": "object",
              "additionalProperties": false,
              "required": [
                "gravity",
                "jumpVzFromPvf"
              ],
              "properties": {
                "gravity": {
                  "$ref": "#/$defs/positive",
                  "description": "Z 加速度绝对值 px/s²（A12=1500，EXE push 0xFFFFFA24=-1500）"
                },
                "jumpVzFromPvf": {
                  "const": true,
                  "description": "起跳初速取 .chr [jump power]（.tvmp 内无法静态读出；改为数据驱动）"
                }
              }
            },
            "hit": {
              "type": "object",
              "additionalProperties": false,
              "required": [
                "recoveryMax",
                "delayMaxMs",
                "delayMinMs",
                "standUpInvincibleMs",
                "knockbackDefault",
                "knockbackHeavy",
                "hitstopScaleMs",
                "knockbackDecelPerMs",
                "bounceFactor"
              ],
              "properties": {
                "recoveryMax": {
                  "$ref": "#/$defs/pvePvp"
                },
                "delayMaxMs": {
                  "$ref": "#/$defs/pvePvp"
                },
                "delayMinMs": {
                  "$ref": "#/$defs/pvePvp"
                },
                "standUpInvincibleMs": {
                  "$ref": "#/$defs/pvePvp"
                },
                "knockbackDefault": {
                  "$ref": "#/$defs/positive",
                  "description": "受击初速默认档 px/s（A12=400）"
                },
                "knockbackHeavy": {
                  "$ref": "#/$defs/positive",
                  "description": "受击初速重档 px/s（A12=800）"
                },
                "hitstopScaleMs": {
                  "$ref": "#/$defs/positive",
                  "description": "遗留命名：实为受击硬直时长换算系数 flt_10D6444=333.0（hitDelayMs = hitRecoveryRaw × 0.01 × 333.0）。与顿帧（hit stop）无关：t1/t34 更正，A12 全量 .atk 无 [hit stop] 标签，CAttackInfo+228 是 [human active status rate]，core.json hitStop:60 是 extract_pack 工具默认值；独立顿帧常量未定位，不得据此字段声称已还原顿帧。"
                },
                "knockbackDecelPerMs": {
                  "$ref": "#/$defs/positive",
                  "description": "击退减速度 = -(decelPerMs × speed) / hitDelayMs，A12=1000"
                },
                "bounceFactor": {
                  "$ref": "#/$defs/n",
                  "description": "水平反弹系数（A12=-0.2，floor）"
                }
              }
            }
          }
        }
      ]
    },
    "pvf": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "file",
        "encoding",
        "lists",
        "ruleFiles",
        "scriptTypes"
      ],
      "properties": {
        "file": {
          "type": "string",
          "minLength": 1
        },
        "encoding": {
          "type": "object",
          "additionalProperties": false,
          "required": [
            "default",
            "localized",
            "localizedMarker",
            "path",
            "aniTextFallback"
          ],
          "properties": {
            "default": {
              "type": "string",
              "minLength": 1,
              "description": "非 .chn. 文本脚本解码（A12=cp949）"
            },
            "localized": {
              "type": "string",
              "minLength": 1,
              "description": "含 localizedMarker 的文本解码（A12=gbk）"
            },
            "localizedMarker": {
              "type": "string",
              "minLength": 1,
              "description": "A12='.chn.'"
            },
            "path": {
              "type": "string",
              "minLength": 1,
              "description": "目录路径字节解码（A12=cp949）"
            },
            "aniTextFallback": {
              "type": "string",
              "minLength": 1,
              "description": "文本 .ani 回退解码（A12=euc-kr）"
            }
          }
        },
        "lists": {
          "type": "object",
          "description": "核心 .lst 索引 → 期望条目数（null=不约束）。缺失即视为该版本不兼容。",
          "additionalProperties": {
            "type": [
              "integer",
              "null"
            ],
            "minimum": 0
          },
          "required": [
            "character/character.lst",
            "npc/npc.lst",
            "town/town.lst",
            "region/region.lst",
            "quest/quest.lst",
            "monster/monster.lst"
          ]
        },
        "ruleFiles": {
          "type": "array",
          "description": "PVF 内规则参数文件（etc/*.etc）及其必需标签。required=true 表示缺标签必须告警/失败。",
          "items": {
            "type": "object",
            "additionalProperties": false,
            "required": [
              "path",
              "required",
              "tags"
            ],
            "properties": {
              "path": {
                "type": "string",
                "minLength": 1
              },
              "required": {
                "type": "boolean"
              },
              "tags": {
                "type": "array",
                "items": {
                  "type": "string",
                  "minLength": 1
                }
              }
            }
          }
        },
        "scriptTypes": {
          "type": "object",
          "description": "按扩展名的脚本处理声明；字段表引用 docs/design/examples/pvf-fields-a12.json（或各版本自己的字段表）。",
          "additionalProperties": {
            "type": "object",
            "additionalProperties": false,
            "required": [
              "required",
              "binary",
              "fieldTable"
            ],
            "properties": {
              "required": {
                "type": "boolean"
              },
              "binary": {
                "type": "boolean"
              },
              "fieldTable": {
                "type": "string",
                "minLength": 1,
                "description": "相对 docs/design 的引用，可带 JSON Pointer，如 examples/pvf-fields-a12.json#/scriptTypes/.chr"
              }
            }
          }
        }
      }
    },
    "assets": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "manifestApi",
        "fileApi",
        "imageRoots",
        "imagePrecedence",
        "soundRoots",
        "musicRoots",
        "audioIndex",
        "img",
        "optionalRoots"
      ],
      "properties": {
        "manifestApi": {
          "type": "string",
          "minLength": 1
        },
        "fileApi": {
          "type": "string",
          "minLength": 1,
          "description": "含 {path} 占位"
        },
        "imageRoots": {
          "type": "array",
          "minItems": 1,
          "items": {
            "type": "string",
            "minLength": 1
          }
        },
        "imagePrecedence": {
          "enum": [
            "ImagePacks2-first",
            "ImagePacks4-first"
          ]
        },
        "soundRoots": {
          "type": "array",
          "minItems": 1,
          "items": {
            "type": "string",
            "minLength": 1
          }
        },
        "musicRoots": {
          "type": "array",
          "minItems": 1,
          "items": {
            "type": "string",
            "minLength": 1
          }
        },
        "audioIndex": {
          "oneOf": [
            {
              "type": "null",
              "description": "null=该版本 audio.xml 尚未实测/不存在"
            },
            {
              "type": "object",
              "additionalProperties": false,
              "required": [
                "path",
                "size",
                "sha256"
              ],
              "properties": {
                "path": {
                  "type": "string",
                  "minLength": 1
                },
                "size": {
                  "$ref": "#/$defs/positive"
                },
                "sha256": {
                  "type": "string",
                  "pattern": "^[0-9a-f]{64}$"
                }
              }
            }
          ]
        },
        "img": {
          "type": "object",
          "additionalProperties": false,
          "required": [
            "npkMagic",
            "npkNameKey",
            "versions",
            "formats",
            "compressions",
            "refTag"
          ],
          "properties": {
            "npkMagic": {
              "type": "string",
              "minLength": 1
            },
            "npkNameKey": {
              "type": "string",
              "minLength": 1
            },
            "versions": {
              "type": "array",
              "minItems": 1,
              "items": {
                "type": "integer",
                "minimum": 1
              }
            },
            "formats": {
              "type": "array",
              "minItems": 1,
              "items": {
                "type": "string",
                "pattern": "^0x[0-9a-f]{2}$"
              }
            },
            "compressions": {
              "type": "array",
              "minItems": 1,
              "items": {
                "type": "string",
                "pattern": "^0x[0-9a-f]{2}$"
              }
            },
            "refTag": {
              "type": "string",
              "pattern": "^0x[0-9a-f]{2}$"
            }
          }
        },
        "optionalRoots": {
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1
          }
        }
      }
    },
    "authority": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "versionTable",
        "builtinCodes",
        "requestHeader",
        "queryParam",
        "scriptsDir",
        "protocol",
        "rules",
        "dataFiles"
      ],
      "properties": {
        "versionTable": {
          "type": "string",
          "minLength": 1
        },
        "builtinCodes": {
          "type": "array",
          "minItems": 1,
          "items": {
            "type": "string",
            "minLength": 1
          }
        },
        "requestHeader": {
          "type": "string",
          "minLength": 1
        },
        "queryParam": {
          "type": "string",
          "minLength": 1
        },
        "scriptsDir": {
          "type": "string",
          "minLength": 1
        },
        "protocol": {
          "type": "object",
          "additionalProperties": false,
          "required": [
            "cmdKey"
          ],
          "properties": {
            "cmdKey": {
              "type": [
                "string",
                "null"
              ],
              "minLength": 1,
              "description": "A12 cls=1 频道上行密钥（a12Client.ts:7）；属于协议层，随版本而非 EXE。null=该版本协议未逆向，禁止套用 A12 密钥"
            }
          }
        },
        "rules": {
          "type": "object",
          "additionalProperties": false,
          "required": [
            "characterLevelLimit",
            "cofThreshold",
            "cofPenaltyStep",
            "maxFatigue",
            "staminaRecoverIntervalSec",
            "staminaRecoverGain",
            "tutorialDungeonId",
            "tutorialMapId"
          ],
          "properties": {
            "characterLevelLimit": {
              "$ref": "#/$defs/positive"
            },
            "cofThreshold": {
              "$ref": "#/$defs/nonNeg"
            },
            "cofPenaltyStep": {
              "$ref": "#/$defs/nonNeg"
            },
            "maxFatigue": {
              "$ref": "#/$defs/positive"
            },
            "staminaRecoverIntervalSec": {
              "$ref": "#/$defs/positive"
            },
            "staminaRecoverGain": {
              "$ref": "#/$defs/nonNeg"
            },
            "tutorialDungeonId": {
              "$ref": "#/$defs/nonNeg"
            },
            "tutorialMapId": {
              "$ref": "#/$defs/nonNeg"
            }
          }
        },
        "dataFiles": {
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1
          }
        }
      }
    },
    "compat": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "baselineFor",
        "inherits",
        "inheritable",
        "mustRevalidate",
        "fallbackPolicy",
        "driftPolicy"
      ],
      "properties": {
        "baselineFor": {
          "type": "string",
          "minLength": 1
        },
        "inherits": {
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1
          }
        },
        "inheritable": {
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1
          }
        },
        "mustRevalidate": {
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1
          }
        },
        "fallbackPolicy": {
          "enum": [
            "inherit-with-warnings",
            "strict",
            "pvf-only"
          ],
          "description": "inherit-with-warnings=白名单内可继承并告警；strict=任何未核实项拒绝运行；pvf-only=忽略引擎常量只按 PVF 渲染（A5 草稿用，直到引擎常量实测）"
        },
        "driftPolicy": {
          "enum": [
            "accept-if-structure-ok",
            "warn-and-accept",
            "reject"
          ],
          "description": "服务端可经 PVF_EDITING 修改 Script.pvf，sha256 会漂移。accept-if-structure-ok=PVF 头/列表/必填标签校验通过则据 code 继续使用本 profile，仅记录漂移告警；reject=sha256 严格匹配才可加载"
        }
      }
    }
  }
};
