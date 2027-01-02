# A12（ch12）PVF/NPK 数据字段解析报告（阶段 A）

> 任务：t5 — PVF/NPK 全量参数导出：`.chr/.atk/.ani/.mob/.skl` 字段表与 JSON 参数集
> 来源：`game-files/ch12/Script.pvf`（2011 国服 A12，`DNF.exe` 同目录）
> 生成日期：2027-01-01
> 产物：`analysis/pvf/`（12 个 JSON + `manifest.json`）、解析/导出脚本在 `web-client/tools/`
> 本文件为字段事实来源；`analysis/pvf/*.json` 为机器可读全量数据。

## 0. 结论摘要

1. **`.chr / .atk / .mob / .skl` 都是 CP949 文本键值脚本，不是二进制**；只有 `.ani` 是二进制（117,633 个），另有 22 个源码式文本 `.ani`、24 个 0 字节空 `.ani`。
2. `.ani` 二进制格式已做到 **117,633 个文件全部“恰好解析到文件末尾”零字节漂移**（旧 `web-client/tools/ani_parser.py` 只能完整解析 69,618 个，约 59%）。依据是 `web-client/src/pvfFormat.ts` 的 `parseBinaryAni` 标签表 + 对未知标签做字节级验证与 4 处修正（见 §8.1）。
3. 运行时 `pvfFormat.ts` 当前实现仍有 1,178 个 `.ani` 解析不完整（763 个帧数被误判、415 个尾部字节未消费、9 个二进制被误判为文本回退），**建议 D2 按 §8.1 修正**；本次 t5 范围不含 `web-client/src`，仅给出证据与差异。
4. 与 t6（`docs/design/examples/pvf-fields-a12.json`）的引擎消费字段对齐：**checked 4 类、matched 91、missingInPvf 0**；t6 中 4 处与实测不符之处见 §8.3。
5. 所有导出文件 sha256 已写入 `analysis/pvf/manifest.json` 并在生成末尾回读校验：**12/12 一致**。

## 1. 数据来源与指纹

| 项 | 值 |
| --- | --- |
| 文件 | `game-files/ch12/Script.pvf` |
| 大小 | 158,170,460 字节 |
| sha256 | `eae8983dfce9098dbf131a9dbe2581afc8b59528be5cc253aa263a923b19d652` |
| PVF 树版本（`version`） | `0x1532a`（十进制 86826） |
| `fileCount` / `entriesParsed` | 205,111 / 205,111 |
| 加密模式 | `legacyXor = false`（新式 `rotr32(v ^ key, 6)`） |
| `body_base` | 16,325,304 |
| NPK 包 | 1,107 个（ImagePacks2 978、ImagePacks4 79、SoundPacks 50） |
| NPK 条目 | 53,754 个；包总大小 2,299,903,607 字节 |
| 解析器 | Python 3.14.9（`C:\Users\86462\.venvs\dnf-reverse\Scripts\python.exe`） |

依据：`web-client/tools/pvf_reader.py`（与 Java 端 `PvfArchive.java` 对齐）读取容器；`npk_reader.py` 读取 NPK 表（名字 XOR 键 `puchikon@neople dungeon and fighter DNF…`）。t6 独立核对的指纹（sha `eae8983d…`、205,111 条目、formatVersion 86826、legacyXor=false）与本表一致。

## 2. 产物清单与校验和

| 文件 | 大小（字节） | sha256 |
| --- | ---: | --- |
| `manifest.json` | 12,751 | `c132bd9237238eb333dac49bdfae696ab3b81c88c75fed81a6bb8f3c46241c17` |
| `pvf-index.json` | 20,343,418 | `e0c18df6f2fc4d5890a70bff0ced3b6a92d29e32253206df497408e4b9166350` |
| `scripts/chr.json` | 260,712 | `314e807f6834eacfb44709f838d363d33d39e62f3cf1245eba6bd50a55c3353d` |
| `scripts/atk.json` | 4,096,064 | `1f5352269922cac4a2692fbe0d13cf89586af267859a477e96689546bd6061f8` |
| `scripts/mob.json` | 7,846,483 | `9c004c54a295abe0d6e8d7de8bb7f2e13332f1cb3b7ef8124de4a9f5d08d2e2c` |
| `scripts/skl.json` | 7,498,686 | `5ebc93cbfe65609c2c9cf7c240c0c056ca99a6e62175707c71d37096381d9da5` |
| `params/chr.json` | 82,740 | `14e2f5b30ad762b61da99e89c3396e6050bbbec2ed9db21bb58bfd224393fe79` |
| `params/atk.json` | 1,420,432 | `e088a836ef0605f54e922adfcd28311352a385ed786d911091bf3a0782027870` |
| `params/mob.json` | 1,898,322 | `4be15259cd422df28443cff692b4d1500fb06905fd5d06d0cf447e663c9cee33` |
| `params/skl.json` | 2,727,496 | `444beadc5e77712546ecb28431c0e263437066183cc504855e6e44e832585dba` |
| `ani.json` | 86,861,707 | `8595bd8c4e54e8e0dd41b59671e1986500cc221baeeb28e8b90291739484ec1a` |
| `fields-a12.json` | 129,024 | `a9d2b449514ba5310b2b94b97488c592562132afa593f899d05a53214cf65ec2` |
| `npk-index.json` | 4,147,642 | `a095237b8b9375975f120446829622abd08e3dcd5620b3c51f55e8e6d6b0c08f` |

> `manifest.json` 记录生成时间 `2027-01-01T01:19:29+0800`、校验时间 `01:20:07+0800`、总耗时 38.04s；其中 `verify` 块对 12 个导出文件回读 sha256 全部 `matches: true`。
> `manifest.json` 本身不在自校验范围内：重跑导出或 `--manifest-only` 会刷新时间戳/`verifiedAt`，从而改变其 sha256；其值以最新一次全量导出后的本节为准。

各文件用途：

- `pvf-index.json`：全量 205,111 条目索引 `[number, path, length, key, offset]`（按 number 排序），可用于按 path 定位与复算解密。
- `scripts/*.json`：**无损解析树**。`files[path].items` 是有序节点数组：
  - kv 节点 `{"t":"kv","k":键,"v":原始值串,"line":行号[, "c":行内注释]}`；
  - sec 节点 `{"t":"sec","k":块名,"closed":是否有 `[/k]`,"line":行号,"items":[...],"raw":[{"line","text"[,"c"]}]}`；
  - `loose` 为顶层无键行；`orphanCloses` 为无对应开块的 `[/x]`；每文件附原始 `size/sha256/lossy`。
- `params/*.json`：**派生参数视图**（按已知字段名数值化，驼峰命名），`files[path]` 为结构化对象，同时保留 `other` 兜底。下游引擎应优先消费此文件；发现缺字段时回看 `scripts/*.json`。
- `ani.json`：`files[path]` 为解析结果，帧字段名与 `pvfFormat.ts` 的 `AniFrameDef` 对齐（`imageIndex/spriteIndex/posX/posY/delayMs/scaleX/scaleY/rotation/r/g/b/a/graphicEffect/flipH/flipV/attackBoxes/damageBoxes/sound`），默认值省略；文件尾附 `stats/count/bytes/errors`。
- `npk-index.json`：`index[].entries` 为 `[name, offset, size]`，`byDir` 为按目录汇总。
- `fields-a12.json`：字段汇总表（键 → 次数/文件数/值类型/样例）、`.ani` 标签表与 t6 对齐结果。

## 3. 复现命令

在仓库根 `F:\Project\IdeaProject\dnf-60-server` 下：

```powershell
# 全量导出（约 40s；再次运行覆盖 analysis/pvf/）
& 'C:\Users\86462\.venvs\dnf-reverse\Scripts\python.exe' web-client/tools/export_a12_params.py

# 只导出某几类（chr,atk,mob,skl,ani,npk,pvf-index,fields）
& 'C:\Users\86462\.venvs\dnf-reverse\Scripts\python.exe' web-client/tools/export_a12_params.py --types chr,atk,skl

# 只回读校验（不重新解析 PVF）
& 'C:\Users\86462\.venvs\dnf-reverse\Scripts\python.exe' web-client/tools/export_a12_params.py --manifest-only
```

默认参数：`--pvf game-files/ch12/Script.pvf --game-root game-files/ch12 --out analysis/pvf`。
换 PVF 时只需改 `--pvf/--game-root/--out`，脚本不硬编码职业、怪物、技能名。

回归护栏（本次改动未触碰以下文件，运行结果与改动前一致）：

```powershell
cd web-client; node tools/wasm_diff_runner.mjs
# ALL WASM GOLDEN PASSED: 4 files, 900 frames, 100% bit-exact vs native
```

新增脚本（未修改既有 `pvf_reader.py / npk_reader.py / ani_parser.py / extract_pack.py / wasm_diff_runner.mjs`）：

| 脚本 | 作用 |
| --- | --- |
| `web-client/tools/pvf_script_parser.py` | 四类 CP949 文本脚本的通用 KV/块解析器（保留行号与注释，自动闭合无 `[/x]` 的块） |
| `web-client/tools/ani_parser_v2.py` | `.ani` 解析器 v2（二进制 + 文本 + 空），含修正后的标签表与 `stats` 收集 |
| `web-client/tools/export_a12_params.py` | 全量导出器（PVF 索引、scripts、params、ani、fields、npk、manifest+sha256 校验） |

## 4. 全量统计

PVF 扩展名 Top 20（完整表见 `manifest.json` 的 `source.extStats`，共 62 种扩展名/无扩展名）：

| 扩展名 | 条目数 | 原始字节 |
| --- | ---: | ---: |
| `.ani` | 117,679 | 26,158,494 |
| `.equ` | 42,031 | 37,402,442 |
| `.act` | 8,933 | 6,974,622 |
| `.stk` | 6,710 | 7,800,026 |
| `.key` | 4,102 | 442,121 |
| `.obj` | 3,906 | 1,999,859 |
| `.ai` | 3,740 | 2,037,273 |
| `.atk` | 3,570 | 2,216,418 |
| `.qst` | 3,292 | 2,785,513 |
| `.ptl` | 2,621 | 1,593,798 |
| `.map` | 2,111 | 5,062,452 |
| `.til` | 2,090 | 1,320,959 |
| `.skl` | 1,351 | 4,006,131 |
| `.mob` | 1,135 | 4,636,939 |
| `.chr` | 9 | 148,720 |

（其余条目数 >100 的扩展名：`.als` 544、`.aic` 353、`.etc` 147、`.dgn` 121、`.npc` 86、`.cre` 67、`.wrd` 61、`.lst` 57、`.str` 52、`.shp` 50、`.apd` 38、`.ui` 36、`.tbl` 23、`.wdm` 17、`.sd` 16、`.txt` 14、`.rtf` 12、`.twn` 11、`.lay`/`.ora` 8、`.cbt`/`.hsp` 6、`.kor` 5、`.dat`/`.jap`/`.exj`/`.mm` 4、`.rgn` 3、`.vm`/`.pet`/`.tlk` 2，其余为 1。）

五类重点脚本：

| 类 | 文件数 | 原始字节 | 解析结果 |
| --- | ---: | ---: | --- |
| `.chr` | 9 | 148,720 | 9 个全量树 + 派生参数，0 错；解码损失 0 |
| `.atk` | 3,570 | 2,216,418 | 3,570 全量，0 错；损失 0 |
| `.mob` | 1,135 | 4,636,939 | 1,135 全量，0 错；**解码损失 4 个字符（2 个文件，见 §10）** |
| `.skl` | 1,351 | 4,006,131 | 1,351 全量，0 错；损失 0 |
| `.ani` | 117,679 | 26,158,494 | binary 117,633 / text 22 / empty 24；**0 错位** |

`.ani` 全量统计（来自 `ani.json` 的 `stats`；帧/图像/box 的数值含 22 个文本 `.ani` 的 90 帧、22 images、46 damage box、3 attack box；二进制部分 117,633 个文件为 654,853 帧、116,068 images、83,756 damage box、23,865 attack box；标签频次/帧数分布只覆盖二进制）：

| 项 | 数量 |
| --- | ---: |
| 文件 | binary 117,633；text 22；empty 24 |
| 帧总数 | 654,943（binary 654,853 + text 90） |
| 图像模板数（`images` 条目） | 116,090（binary 116,068 + text 22） |
| 帧头 damage box（`0x0E`） | 83,802（binary 83,756 + text 46） |
| 帧头 attack box（`0x0F`） | 23,868（binary 23,865 + text 3） |
| 帧属性总数 | 958,460（二进制） |
| 全局标签总数 | 35,426（二进制） |
| `graphicEffect` 值分布 | 2:113,683；5:1,208（+3B）；6:24（+4B）；4:471；3:335；1:263 |
| 帧数为 0 的二进制文件 | 26（frames 为空，`totalMs` 最小 16） |
| 最大帧数 | 166（二进制） |

帧数分布 Top 10（二进制）：1 帧 22,376 个；5 帧 15,890；4 帧 13,482；6 帧 13,132；2 帧 11,740；3 帧 7,941；7 帧 7,672；8 帧 7,577；9 帧 3,156；10 帧 2,632。

NPK 按目录：

| 目录 | 包数 | 条目数 | 包字节 |
| --- | ---: | ---: | ---: |
| `ImagePacks2` | 978 | 36,713 | 1,792,611,938 |
| `ImagePacks4` | 79 | 10,760 | 117,036,856 |
| `SoundPacks` | 50 | 6,281 | 390,254,813 |

## 5. 文本脚本通用语法（`.chr / .atk / .mob / .skl`）

A12 实测规则（`pvf_script_parser.py` 实现，全量 6,065 个文件 0 异常）：

| 结构 | 规则 | 确定度 |
| --- | --- | --- |
| 编码 | CP949（韩文注释/名称）；个别中文用 GBK 字节（见 §10） | 高 |
| 注释 | `//` 起行内注释（整行或行尾）；不解析 `/* */` | 高 |
| 键值行 | `[key] value` —— 括号内键名大小写不敏感，统一转小写；`value` 为原样字符串 | 高 |
| 块开始 | `[key]`（括号后无内容） | 高 |
| 块结束 | `[/key]`；块可嵌套（如 `.skl` 的 `[dungeon]` 内 `[level info]`、`.atk` 的 `[pvp]`） | 高 |
| 自动闭合 | 全文件无 `[/key]` 的块（`.chr` 的 `[initial value]`、`[growtype N]`、`[awakening N]`；`.skl` 的 `[icon]` 等）在遇到下一个纯 `[xxx]` 行时结束 | 高（经 parse 结果与人工对照） |
| 原始行 | 块内非 `[` 开头的行（数值行、字符串行）保留在 `raw`，去注释后在 `raw_clean` | 高 |
| 枚举 | 反引号包裹 `` `[physic]` `` | 高 |
| 字符串引用 | `<table::key>` → `string.lst` 第 table 号表（`*.chn.str` 为 GBK） | 高（t6 已有约定，本次仅提取引用） |
| 路径 | 反引号内以 `.ani/.atk/.img/.dgn/.map/.obj/.til/.tile` 结尾（相对或绝对 PVF 路径） | 高 |

> 无损性：`scripts/*.json` 保留每个非空内容行的行号、原文与注释；`lossyChars` 统计替换字符（U+FFFD）数量。除 §10 的 4 个字符外，其余全部无损。

<!--FIELDS:START-->
## 6. 文本脚本字段表（A12 全量实测）

> 列说明：**出现次数**=该键在全量文件中的所有出现次数（含 `[initial value]`、`growtype N` 等重复段内的出现）；**文件数**=包含该键的文件数；
> **值类型**=`number`（单个数值）、`number[]`（多数值）、`enum`（反引号枚举）、`quoted`（反引号字符串/路径）、`string-link`（`<n::key>`）、`string`（其它）、`block`（块，无值）。
> 样例只取第一个出现值（截断 70 字符），完整值与注释请查 `analysis/pvf/scripts/<ext>.json`。字段语义由字段名、文件注释与 t6/消费端代码归纳；确定度见 §9。

### 6.1 `.chr`（9 个文件，91 个键）

结构：顶层标量 + 自动闭合段 `[initial value]`、`[growtype N]`、`[awakening N]`（块内为同名数值；无 `[/…]`）+
带闭合的 `[skill]`、`[attack motion]`、`[etc motion]`、`[ghost motion]`、`[weapon wav]`、`[weapon hit info]`、`[weapon skill info]` 等。
关键语义（按 t6 与实测）：`job`=职业枚举标签（如 `[at fighter]`、`[swordman]`）；`width`=`宽度 深度`；`growtype name`/`awakening name`=<0::…> 本地化名；
`initial value`/`growtype N`/`awakening N` 内为各属性初值/成长（`hp max`、`mp max`、`physical attack`、`physical defense`、`magical attack`、`magical defense`、
`inventory limit`、`mp regen speed`、`move speed`、`attack speed`、`cast speed`、`hit recovery`、`jump power`、`weight`、`jump speed` 等），`[skill]` 块内为 `技能号 等级` 对；
`* motion`/`* info` 为动画/攻击信息路径；`module damage rate` 为 4 个场景倍率；`* resistance` 为抗性；`body image path` 为外观图模板。

| 键 | 出现次数 | 文件数 | 值类型（次数） | 样例 |
| --- | ---: | ---: | --- | --- |
| `hp max` | 136 | 9 | number×136 | `210.0` |
| `inventory limit` | 136 | 9 | number×136 | `36000.0` |
| `magical attack` | 136 | 9 | number×136 | `4.0` |
| `magical defense` | 136 | 9 | number×136 | `4.0` |
| `mp max` | 136 | 9 | number×136 | `110.0` |
| `mp regen speed` | 136 | 9 | number×136 | `50.0` |
| `physical attack` | 136 | 9 | number×136 | `7.0` |
| `physical defense` | 136 | 9 | number×136 | `7.0` |
| `hit recovery` | 134 | 9 | number×134 | `600.0` |
| `module damage rate` | 128 | 9 | number[]×128 | `0.85 1.0 1.0 0.85` |
| `awakening skill` | 76 | 8 | block×76 | `` |
| `weapon wav` | 51 | 9 | block×51 | `` |
| `skill` | 48 | 9 | block×48 | `` |
| `awakening 1` | 38 | 8 | block×38 | `` |
| `awakening 2` | 38 | 8 | block×38 | `` |
| `awakening name` | 38 | 8 | string-link×38 | `<0::growtype_name_122> <0::growtype_name_123>` |
| `attack speed` | 14 | 9 | number×14 | `950.0` |
| `cast speed` | 14 | 9 | number×14 | `700.0` |
| `jump power` | 14 | 9 | number×14 | `470.0` |
| `move speed` | 14 | 9 | number×14 | `880.0` |
| `weight` | 14 | 9 | number×14 | `50000.0` |
| `attack info` | 9 | 9 | block×9 | `` |
| `attack motion` | 9 | 9 | block×9 | `` |
| `buff motion` | 9 | 9 | quoted×9 | `` `ATAnimation/Buff.ani` `` |
| `damage motion 1` | 9 | 9 | quoted×9 | `` `ATAnimation/Damage1.ani` `` |
| `damage motion 2` | 9 | 9 | quoted×9 | `` `ATAnimation/Damage2.ani` `` |
| `dark resistance` | 9 | 4 | number×9 | `-20.0` |
| `dash motion` | 9 | 9 | quoted×9 | `` `ATAnimation/Dash.ani` `` |
| `dashattack info` | 9 | 9 | quoted×9 | `` `ATAttackInfo/DashAttack.atk` `` |
| `dashattack motion` | 9 | 9 | quoted×9 | `` `ATAnimation/DashAttack.ani` `` |
| `down motion` | 9 | 9 | quoted×9 | `` `ATAnimation/Down.ani` `` |
| `etc attack info` | 9 | 9 | block×9 | `` |
| `etc motion` | 9 | 9 | block×9 | `` |
| `getitem motion` | 9 | 9 | quoted×9 | `` `ATAnimation/GetItem.ani` `` |
| `growtype 1` | 9 | 9 | block×9 | `` |
| `growtype 2` | 9 | 9 | block×9 | `` |
| `growtype 3` | 9 | 9 | block×9 | `` |
| `growtype 4` | 9 | 9 | block×9 | `` |
| `growtype 5` | 9 | 9 | block×9 | `` |
| `growtype name` | 9 | 9 | string-link×8, quoted×1 | `<0::growtype_name_0> <0::growtype_name_5> <0::growtype_name_10> <0:...` |
| `initial value` | 9 | 9 | block×9 | `` |
| `job` | 9 | 9 | enum×9 | `` `[at fighter]` `` |
| `jump motion` | 9 | 9 | quoted×9 | `` `ATAnimation/Jump.ani` `` |
| `jumpattack info` | 9 | 9 | quoted×9 | `` `ATAttackInfo/JumpAttack.atk` `` |
| `jumpattack motion` | 9 | 9 | quoted×9 | `` `ATAnimation/JumpAttack.ani` `` |
| `light resistance` | 9 | 4 | number×9 | `20.0` |
| `move motion` | 9 | 9 | quoted×9 | `` `ATAnimation/Move.ani` `` |
| `overturn motion` | 9 | 9 | quoted×9 | `` `ATAnimation/Overturn.ani` `` |
| `rest motion` | 9 | 9 | quoted×9 | `` `ATAnimation/Rest.ani` `` |
| `sit motion` | 9 | 9 | quoted×9 | `` `ATAnimation/Sit.ani` `` |
| `throw motion 1-1` | 9 | 9 | quoted×9 | `` `ATAnimation/ThrowPrepare.ani` `` |
| `throw motion 1-2` | 9 | 9 | quoted×9 | `` `ATAnimation/Throw.ani` `` |
| `throw motion 2-1` | 9 | 9 | quoted×9 | `` `ATAnimation/ShootPrepare.ani` `` |
| `throw motion 2-2` | 9 | 9 | quoted×9 | `` `ATAnimation/Shoot.ani` `` |
| `waiting motion` | 9 | 9 | quoted×9 | `` `ATAnimation/Stay.ani` `` |
| `weapon hit info` | 9 | 9 | block×9 | `` |
| `weapon skill info` | 9 | 9 | block×9 | `` |
| `width` | 9 | 9 | number[]×9 | `40 10` |
| `back motion` | 8 | 8 | quoted×8 | `` `ATAnimation/LiftUpper.ani` `` |
| `body image path` | 8 | 8 | quoted×8 | `` `Character/fighter/ATEquipment/Avatar/skin/fm_body%04d.img` `` |
| `ghost motion` | 8 | 8 | block×8 | `` |
| `jump speed` | 8 | 8 | number×8 | `110` |
| `simple move motion` | 8 | 8 | quoted×8 | `` `ATAnimation/SIMPLE_Move.ani` `` |
| `simple rest motion` | 8 | 8 | quoted×8 | `` `ATAnimation/SIMPLE_Rest.ani` `` |
| `upgrade weapon attack power rate` | 8 | 8 | block×8 | `` |
| `weapon durability decrease rate` | 8 | 8 | number[]×8 | `1.0 1.05 0.95 1.0 1.05 1.0` |
| `throw motion 3-1` | 7 | 7 | quoted×7 | `` `ATAnimation/ChargePrepare.ani` `` |
| `throw motion 3-2` | 7 | 7 | quoted×7 | `` `ATAnimation/Charge.ani` `` |
| `bleeding resistance` | 6 | 1 | number×6 | `32.3` |
| `blind resistance` | 6 | 1 | number×6 | `10` |
| `curse resistance` | 6 | 1 | number×6 | `10` |
| `deadlystrike resistance` | 6 | 1 | number×6 | `2` |
| `deelement resistance` | 6 | 1 | number×6 | `1` |
| `fire resistance` | 6 | 1 | number×6 | `99.2` |
| `freeze resistance` | 6 | 1 | number×6 | `39` |
| `growtype 6` | 6 | 6 | block×6 | `` |
| `lightning resistance` | 6 | 1 | number×6 | `24` |
| `piercing resistance` | 6 | 1 | number×6 | `12` |
| `poison resistance` | 6 | 1 | number×6 | `11` |
| `sleep resistance` | 6 | 1 | number×6 | `33` |
| `slow resistance` | 6 | 1 | number×6 | `18` |
| `stone resistance` | 6 | 1 | number×6 | `3` |
| `stun resistance` | 6 | 1 | number×6 | `33` |
| `water resistance` | 6 | 1 | number×6 | `30.3` |
| `hp regen speed` | 4 | 1 | number×4 | `0` |
| `throw motion 4-1` | 4 | 4 | quoted×4 | `` `ATAnimation/SetRobot.ani` `` |
| `throw motion 4-2` | 4 | 4 | quoted×4 | `` `ATAnimation/SetRobot.ani` `` |
| `category` | 2 | 1 | block×2 | `` |
| `confuse resistance` | 1 | 1 | number×1 | `10` |
| `hold resistance` | 1 | 1 | number×1 | `10` |
| `stuck resistance` | 1 | 1 | number×1 | `11` |

嵌套路径共 240 个（`fields-a12.json` 的 `scriptTypes[".chr"].paths`），前缀分布：`growtype 5/`×49、`initial value/`×36、`growtype 1/`×33、`growtype 2/`×32、`growtype 3/`×32、`growtype 4/`×31、`awakening 1/`×9、`awakening 2/`×9、`growtype 6/`×9。


### 6.2 `.atk`（3,570 个文件，52 个键）

结构：顶层 KV 为主；`[pvp]` 块内为 PVP 覆盖字段，可含同名键（如 `pvp/damage reaction`）；少数文件有 `[active status]` 等其它块。
关键语义：`attack type`（`[physic]`/`[magic]`）、`elemental property`（no element/fire/water/dark/light）、`damage reaction`（none/damage/down）、
`attack direction`、`hit wav`（音效 tag 字符串）、`damage bonus`、`weapon damage apply`、`attack enemy`/`attack friend`/`attack myself`、`push aside`、`lift up`、`knuck back`、
`bounce`、`stuck`、`damage`、`absolute damage`、`hit info`（**行内 kv**：标签 + 数值，如 `` `[blow]` `[no blood]` -1 -1 ``，不是块）、`active status`（状态枚举 + 5 个数值）。
注意：`.atk` 文件路径首段有 `character/<职业>/attackinfo/`，也有 `character/<职业>/atattackinfo/`（A12 实测目录名如此），路径大小写不敏感。

| 键 | 出现次数 | 文件数 | 值类型（次数） | 样例 |
| --- | ---: | ---: | --- | --- |
| `damage reaction` | 3,569 | 3,555 | enum×3569 | `` `[damage]` `` |
| `attack type` | 3,528 | 3,527 | enum×3528 | `` `[physic]` `` |
| `elemental property` | 3,466 | 3,460 | enum×3466 | `` `[no element]` `` |
| `hit info` | 3,315 | 3,293 | enum×3263, quoted×52 | `` `[blow]` `[no blood]` -1 -1 `` |
| `attack enemy` | 3,185 | 3,183 | number×3185 | `1` |
| `hit wav` | 3,027 | 2,997 | quoted×3027 | `` `DSTRAIGHT_HIT` `` |
| `lift up` | 2,965 | 2,954 | number×2965 | `0` |
| `push aside` | 2,920 | 2,916 | number×2920 | `0` |
| `attack direction` | 2,814 | 2,809 | enum×2814 | `` `[hit horizon]` `` |
| `weapon damage apply` | 2,745 | 2,744 | number×2745 | `1` |
| `damage bonus` | 1,820 | 1,805 | number×1820 | `-25` |
| `active status` | 770 | 740 | enum×767, block×2, quoted×1 | `` `[slow]` 0 0 0 0 0 `` |
| `knuck back` | 516 | 515 | number×516 | `0` |
| `damage` | 443 | 443 | number×443 | `0` |
| `absolute damage` | 167 | 167 | number×167 | `500` |
| `attack friend` | 131 | 130 | number×131 | `1` |
| `bounce` | 125 | 125 | number×125 | `1` |
| `stuck` | 120 | 120 | number×120 | `-1000` |
| `hit direction` | 73 | 73 | enum×73 | `` `[front]` `` |
| `monster damage rate` | 58 | 58 | number×58 | `100.0` |
| `pvp` | 48 | 48 | block×48 | `` |
| `mp drain` | 46 | 46 | number×46 | `35` |
| `attack myself` | 36 | 36 | number×36 | `-1` |
| `is hit number increasing` | 28 | 28 | number×28 | `0` |
| `ignore weight` | 26 | 26 | number×26 | `1` |
| `hp drain` | 13 | 13 | number×13 | `1` |
| `ignore super armor` | 13 | 12 | number×13 | `1` |
| `human damage rate` | 11 | 11 | number×11 | `50.0` |
| `weakness` | 9 | 9 | number[]×9 | `3.0 30.0` |
| `critical hit` | 5 | 5 | number×5 | `-1000` |
| `fort damage rate` | 4 | 4 | number×4 | `125.0` |
| `ignore defense` | 4 | 4 | number×4 | `1` |
| `stuck prob increase` | 3 | 3 | number×3 | `1` |
| `bleeding` | 1 | 1 | block×1 | `` |
| `bless` | 1 | 1 | block×1 | `` |
| `blind` | 1 | 1 | block×1 | `` |
| `confuse` | 1 | 1 | block×1 | `` |
| `curse` | 1 | 1 | block×1 | `` |
| `deadlystrike` | 1 | 1 | block×1 | `` |
| `deelement` | 1 | 1 | block×1 | `` |
| `element` | 1 | 1 | block×1 | `` |
| `force hit stun time` | 1 | 1 | number×1 | `1000` |
| `freeze` | 1 | 1 | block×1 | `` |
| `haste` | 1 | 1 | block×1 | `` |
| `hold` | 1 | 1 | block×1 | `` |
| `lightning` | 1 | 1 | block×1 | `` |
| `none` | 1 | 1 | block×1 | `` |
| `poison` | 1 | 1 | block×1 | `` |
| `sleep` | 1 | 1 | block×1 | `` |
| `slow` | 1 | 1 | block×1 | `` |
| `stone` | 1 | 1 | block×1 | `` |
| `stun` | 1 | 1 | block×1 | `` |

嵌套路径共 8 个（`fields-a12.json` 的 `scriptTypes[".atk"].paths`），前缀分布：`pvp/`×8。


### 6.3 `.mob`（1,135 个文件，196 个键）

结构：顶层大量标量 KV + 块（`[ability category]`、`[category]`、`[attack info]`、`[attack kind]`、`[item]`、`[common champion drop item]`、`[independent drop]`、
`[normal]/[expert]/[master]/[king]/[hero]`、`[attack action]`、`[ai pattern]`、`[speech on situation]`、`[int data]` 等）。部分块名与标量名同名（如 `normal`/`king`）
——统计中 `kinds` 同时含 `block` 与 `number[]`；读取时按上下文（块或行内）区分。
关键语义：`name`=<7::…> 本地化名；`level`=`最小 最大`；`move speed`/`attack speed`/`cast speed`/`hit recovery`/`weight`/`* resistance` 多为 `[min,max]` 区间；
`sight`、`attack delay`（ms）、`warlike`、`targeting nearest`、`width`（`宽 深`）；`ability category` 块行形如 `` `[HP MAX]` `*` 70 ``（属性 × 倍率）；
`category` 块为阵营/体型/战斗风格枚举；`attack info` 块为 `.atk` 路径；`attack kind` 块为多行数值；`item`/`* drop item` 块为 `物品号 概率…`；
`* motion`/`* action` 为 `.ani`/`.act` 路径；`face image`=`图片路径 帧号`；`die effect` 为 3 数值。

| 键 | 出现次数 | 文件数 | 值类型（次数） | 样例 |
| --- | ---: | ---: | --- | --- |
| `category` | 1,177 | 1,133 | block×1133, enum×44 | `` `[일반]` `` |
| `attack speed` | 1,136 | 1,133 | number[]×1136 | `1000 1000` |
| `move speed` | 1,136 | 1,133 | number[]×1136 | `700 700` |
| `ability category` | 1,135 | 1,135 | block×1135 | `` |
| `face image` | 1,135 | 1,126 | quoted×1135 | `` `Monster/MonsterFace.img` 455 `` |
| `level` | 1,135 | 1,135 | number[]×1135 | `68 70` |
| `name` | 1,135 | 1,135 | string-link×1132, quoted×3 | `<7::name_61192>` |
| `weight` | 1,135 | 1,135 | number[]×1135 | `19000 19000` |
| `hit recovery` | 1,133 | 1,133 | number[]×1133 | `1400 1400` |
| `attack info` | 1,118 | 1,114 | block×1118 | `` |
| `stuckbonus on damage` | 948 | 935 | number[]×943, block×5 | `10 10 10 10` |
| `die effect` | 939 | 939 | number[]×939 | `0 10 0` |
| `warlike` | 894 | 886 | number×894 | `70` |
| `cast speed` | 889 | 886 | number[]×889 | `2000 2100` |
| `common champion drop item` | 788 | 788 | block×788 | `` |
| `king` | 725 | 630 | block×624, number[]×101 | `0 0` |
| `master` | 725 | 630 | block×624, number[]×101 | `0 600` |
| `normal` | 724 | 629 | block×623, number[]×101 | `-40 2000` |
| `hero` | 695 | 600 | block×594, number[]×101 | `0 0` |
| `item` | 691 | 681 | block×691 | `` |
| `ability table` | 685 | 684 | number×685 | `0` |
| `floating height` | 682 | 682 | number×682 | `0` |
| `cooltime` | 664 | 664 | block×664 | `` |
| `ai pattern` | 654 | 654 | block×654 | `` |
| `think term` | 648 | 648 | number×648 | `200` |
| `destination change term` | 647 | 647 | number×647 | `1000` |
| `expert` | 624 | 624 | block×624 | `` |
| `lie frame` | 608 | 608 | number[]×608 | `2 3 2 3 4` |
| `keep distance with target` | 602 | 593 | number×602 | `200` |
| `waiting action` | 602 | 600 | quoted×602 | `` `Action/Stay.act` `` |
| `vision` | 594 | 593 | number×594 | `1000` |
| `move action` | 579 | 577 | quoted×579 | `` `Action/move.act` `` |
| `damage sound` | 541 | 525 | quoted×541 | `` `R_MOOSAM_DMG` `` |
| `sight` | 540 | 539 | number×540 | `400` |
| `damage action 1` | 534 | 532 | quoted×534 | `` `Action/Damage1.act` `` |
| `width` | 534 | 534 | number[]×534 | `20 5` |
| `waiting motion` | 533 | 533 | quoted×533 | `` `BabyDragonAnimation/Stay.ani` `` |
| `water resistance` | 532 | 532 | number[]×532 | `30 30` |
| `damage motion 1` | 529 | 529 | quoted×529 | `` `BabyDragonAnimation/Damage1.ani` `` |
| `die sound` | 524 | 510 | quoted×524 | `` `MOOSAM_DIE` `` |
| `attack delay` | 518 | 517 | number×518 | `800` |
| `damage action 2` | 517 | 516 | quoted×517 | `` `Action/Damage2.act` `` |
| `damage motion 2` | 515 | 515 | quoted×515 | `` `BabyDragonAnimation/Damage2.ani` `` |
| `move motion` | 505 | 505 | quoted×505 | `` `BabyDragonAnimation/Move.ani` `` |
| `attack action` | 493 | 493 | block×493 | `` |
| `dark resistance` | 491 | 491 | number[]×491 | `0 0` |
| `fire resistance` | 481 | 481 | number[]×481 | `-30 -30` |
| `attack kind` | 467 | 467 | block×467 | `` |
| `attack motion` | 467 | 467 | block×467 | `` |
| `freeze resistance` | 465 | 462 | number[]×463, block×2 | `100 100` |
| `light resistance` | 463 | 463 | number[]×462, string×1 | `0 0` |
| `hp regen speed` | 449 | 449 | number[]×449 | `0	0` |
| `overturn motion` | 446 | 446 | quoted×446 | `` `Animation/Overturn.ani` `` |
| `curse resistance` | 445 | 444 | number[]×443, block×2 | `50 50` |
| `down motion` | 438 | 438 | quoted×438 | `` `BabyDragonAnimation/Down.ani` `` |
| `overturn action` | 432 | 430 | quoted×432 | `` `Action/Overturn.act` `` |
| `sit motion` | 430 | 430 | quoted×430 | `` `BAAnimation/Sit.ani` `` |
| `sit action` | 429 | 427 | quoted×429 | `` `Action/Sit.act` `` |
| `down action` | 427 | 426 | quoted×427 | `` `Action/Down.act` `` |
| `stone resistance` | 399 | 398 | number[]×397, block×2 | `50 50` |
| `etc motion` | 397 | 397 | block×397 | `` |
| `int data` | 397 | 396 | block×397 | `` |
| `blind resistance` | 392 | 392 | number[]×390, block×2 | `50 50` |
| `stun resistance` | 390 | 389 | number[]×388, block×2 | `50 50` |
| `hold resistance` | 385 | 379 | number[]×383, block×2 | `50 50` |
| `poison resistance` | 383 | 382 | number[]×381, block×2 | `10 10` |
| `slow resistance` | 379 | 377 | number[]×379 | `50 50` |
| `sleep resistance` | 377 | 377 | number[]×375, block×2 | `50 50` |
| `confuse resistance` | 374 | 374 | number[]×372, block×2 | `50 50` |
| `speech on situation` | 373 | 373 | block×373 | `` |
| `mp regen speed` | 362 | 362 | number[]×362 | `0	0` |
| `lightning resistance` | 347 | 347 | number[]×345, block×2 | `-10 -10` |
| `bleeding resistance` | 336 | 336 | number[]×334, block×2 | `0 0` |
| `independent drop` | 316 | 316 | block×316 | `` |
| `burn resistance` | 299 | 299 | number[]×299 | `-10 -10` |
| `appear sound` | 292 | 289 | quoted×292 | `` `MOOSAM_MEET` `` |
| `intelligence` | 289 | 285 | number[]×289 | `70 70 3000` |
| `common champion elemental property` | 280 | 274 | block×280 | `` |
| `targeting nearest` | 270 | 269 | number×270 | `1` |
| `ambient sound` | 229 | 222 | quoted×229 | `` `MOOSAM_BIRD` `` |
| `list` | 219 | 52 | block×219 | `` |
| `keep range distance with target` | 213 | 212 | number[]×213 | `80 0 5 5` |
| `attack sound` | 199 | 194 | quoted×199 | `` `R_COROCO_SKILL` `` |
| `action list` | 160 | 160 | block×160 | `` |
| `last action` | 148 | 147 | quoted×148 | `` `Action/Die.act` `` |
| `targeting bonus` | 133 | 133 | block×133 | `` |
| `atk super on scr` | 126 | 83 | block×126 | `` |
| `targeting time term` | 124 | 124 | number×124 | `-1` |
| `etc attack info` | 109 | 109 | block×109 | `` |
| `piercing resistance` | 103 | 103 | number[]×101, block×2 | `20 20` |
| `ex` | 101 | 101 | number[]×101 | `-20 1000` |
| `level of difficulty` | 101 | 101 | block×101 | `` |
| `proc action` | 87 | 87 | quoted×87 | `` `action/Proc.act` `` |
| `set damage check` | 87 | 87 | number×87 | `5000` |
| `targeting high level` | 81 | 81 | number×81 | `1` |
| `targeting low hp` | 74 | 74 | number×74 | `1` |
| `jump power` | 71 | 71 | number[]×71 | `150 150` |
| `targeting low level` | 65 | 65 | number×65 | `1` |
| `etc action` | 62 | 62 | block×62 | `` |
| `hp regen rate` | 61 | 61 | number[]×61 | `0.0 0.0` |
| `jump speed` | 57 | 57 | number[]×57 | `100 100` |
| `throw attack` | 54 | 34 | block×54 | `` |
| `event super on scr` | 48 | 41 | block×48 | `` |
| `ready action` | 47 | 26 | block×47 | `` |
| `equipment` | 45 | 43 | block×45 | `` |
| `detail` | 44 | 11 | string-link×38, quoted×6 | `<7::pincers_skill02>` |
| `ridableskill explain` | 44 | 11 | block×44 | `` |
| `subtitle` | 44 | 11 | quoted×44 | `` `Super Bite` `` |
| `title` | 44 | 11 | quoted×44 | `` `묶어두기` `` |
| `add gravity in aerial` | 42 | 42 | number[]×42 | `1 10.0 -300.0` |
| `weapon break resistance` | 41 | 41 | number[]×41 | `100 100` |
| `jump motion` | 40 | 40 | quoted×40 | `` `EmreAnimation/ShortJump.ani` `` |
| `death tower item` | 38 | 38 | block×38 | `` |
| `change direction by target` | 35 | 35 | number×35 | `0` |
| `is direction to move` | 34 | 34 | number×34 | `1` |
| `summon skill status up rate` | 34 | 26 | block×34 | `` |
| `stuck resistance` | 30 | 30 | number[]×28, block×2 | `30 30` |
| `come in action` | 28 | 28 | quoted×28 | `` `Action/ComeIn.act` 200 300 `` |
| `super champion drop item` | 22 | 22 | block×22 | `` |
| `summon skill status up type` | 21 | 21 | number×21 | `1` |
| `attack down prob` | 20 | 20 | block×20 | `` |
| `monster title` | 20 | 20 | quoted×20 | `` `../title_ani/pirate_musam.ani` `` |
| `superarmor on attack` | 20 | 20 | number[]×19, number×1 | `1 50` |
| `spawn prob` | 18 | 18 | number×18 | `40` |
| `moveback action` | 17 | 16 | quoted×17 | `` `Action/back.act` `` |
| `jumpattack motion` | 13 | 13 | quoted×13 | `` `Animation_CuladSkeleton/JumpAttack.ani` `` |
| `hold attack` | 12 | 12 | block×12 | `` |
| `jumpattack info` | 12 | 12 | quoted×12 | `` `AttackInfo/JumpAttack.atk` `` |
| `ridableobject skill` | 12 | 12 | block×12 | `` |
| `targeting attacker` | 12 | 12 | number×12 | `1` |
| `damage time balance` | 11 | 11 | number[]×11 | `5 10 20 30` |
| `stun time balance` | 11 | 11 | number[]×11 | `5 10 20 30` |
| `dash attack` | 9 | 7 | block×9 | `` |
| `jump attack` | 9 | 7 | block×9 | `` |
| `out of targetting` | 9 | 9 | number×9 | `1` |
| `hell monster` | 8 | 8 | number×8 | `1` |
| `keep distance` | 8 | 8 | number×8 | `50` |
| `pvp` | 8 | 8 | block×8 | `` |
| `targeting downed` | 8 | 8 | number×8 | `1` |
| `targeting high hp` | 8 | 8 | number×8 | `1` |
| `targeting low physical defense` | 8 | 8 | number×8 | `1` |
| `counter attack` | 7 | 7 | block×7 | `` |
| `back vision` | 6 | 6 | number×6 | `-1` |
| `dash action` | 6 | 6 | quoted×6 | `` `Action/dash.act` `` |
| `no change target` | 6 | 6 | number×6 | `0` |
| `physical attack besed on diff` | 6 | 6 | block×6 | `` |
| `destroy count` | 5 | 5 | number×5 | `5` |
| `destroy count damage` | 5 | 5 | number×5 | `1` |
| `drop item offset` | 5 | 5 | number[]×5 | `0 0` |
| `is grabable` | 5 | 5 | number×5 | `0` |
| `targeting from direction` | 5 | 5 | number×5 | `1` |
| `dashattack action` | 4 | 4 | quoted×4 | `` `Action/Attack1.act` `` |
| `jump action` | 4 | 4 | quoted×4 | `` `Action/jump.act` `` |
| `overhead gauge type` | 4 | 4 | number×4 | `1` |
| `pattern` | 4 | 3 | block×4 | `` |
| `reflection object` | 4 | 4 | block×4 | `` |
| `warp attack` | 4 | 2 | block×4 | `` |
| `come in action ex` | 3 | 3 | quoted×3 | `` `Action/ComeIn.act` `Action/ComeIn1.act` 300 150 `` |
| `diving sight` | 3 | 3 | number[]×3 | `80 100` |
| `is on the object` | 3 | 3 | number[]×3 | `1 20` |
| `basic action` | 2 | 2 | quoted×2 | `` `Action/Stay.act` `` |
| `come in motion` | 2 | 2 | quoted×2 | `` `Animation_Goblin/GhoulGravelUp.ani` 300 150 `` |
| `fix direction` | 2 | 2 | number×2 | `1` |
| `flying mark` | 2 | 2 | number×2 | `0` |
| `hp max` | 2 | 2 | number[]×2 | `1000 3000` |
| `mp max` | 2 | 2 | number[]×2 | `2000 3000` |
| `dark attack` | 1 | 1 | number[]×1 | `400 450` |
| `deadlystrike resistance` | 1 | 1 | block×1 | `` |
| `deelement resistance` | 1 | 1 | block×1 | `` |
| `equipment magical defense` | 1 | 1 | number[]×1 | `60 80` |
| `equipment physical attack` | 1 | 1 | number[]×1 | `100 120` |
| `equipment physical defense` | 1 | 1 | number[]×1 | `50 80` |
| `explain` | 1 | 1 | string-link×1 | `<7::explain_59012>` |
| `fire attack` | 1 | 1 | number[]×1 | `200 250` |
| `jumpattack action` | 1 | 1 | quoted×1 | `` `Action/jumpAttack.act` `` |
| `layer` | 1 | 1 | enum×1 | `` `[normal]` `` |
| `light attack` | 1 | 1 | number[]×1 | `500 550` |
| `magical attack` | 1 | 1 | number[]×1 | `110 129` |
| `magical defense` | 1 | 1 | number[]×1 | `130 180` |
| `non targeted` | 1 | 1 | number×1 | `1` |
| `normal dash speed` | 1 | 1 | number[]×1 | `450 150` |
| `pattern cooltime` | 1 | 1 | block×1 | `` |
| `physical attack` | 1 | 1 | number[]×1 | `100 120` |
| `physical defense` | 1 | 1 | number[]×1 | `120 134` |
| `rigidity` | 1 | 1 | number[]×1 | `100 150` |
| `slant dash speed` | 1 | 1 | number[]×1 | `476 228` |
| `specific gen rate item` | 1 | 1 | block×1 | `` |
| `strong` | 1 | 1 | number[]×1 | `20000 30` |
| `target appendage` | 1 | 1 | quoted×1 | `` `DARK SCALP` `` |
| `targeting low magical attack` | 1 | 1 | number×1 | `0` |
| `targeting low magical defense` | 1 | 1 | number×1 | `1` |
| `targeting low physical attack` | 1 | 1 | number×1 | `1` |
| `targeting on attack` | 1 | 1 | number×1 | `1` |
| `targeting on damage` | 1 | 1 | number×1 | `0` |
| `water attack` | 1 | 1 | number[]×1 | `300 350` |
| `weak` | 1 | 1 | number[]×1 | `6000 30` |

嵌套路径共 159 个（`fields-a12.json` 的 `scriptTypes[".mob"].paths`），前缀分布：`targeting bonus/`×58、`summon skill status up rate/`×46、`stuckbonus on damage/`×23、`hold resistance/`×10、`ai pattern/`×5、`level of difficulty/`×5、`pattern cooltime/`×5、`ridableskill explain/`×4、`pvp/`×2、`independent drop/`×1。


### 6.4 `.skl`（1,351 个文件，60 个键）

结构：顶层 KV + 块（`[icon]`、`[command]`、`[pre required skill]`、`[static data]`、`[skill fitness growtype]`、`[purchase cost]`、`[consume item]`、`[special level up]` 等）+
`[dungeon]`、`[pvp]`、`[death tower]`、`[warroom]` 四种模式块（内部可再嵌 `[static data]`、`[level info]`、`[level property]` 与 `consume mp`/`cool time` 等 KV）。
关键语义：`name`/`name2`/`basic explain`/`explain`… 为 `<12::…>` 本地化引用；`type`（`[active]`/`[passive]` 等）、`skill class`、`maximum level`、`required level`、
`required level range`、`growtype maximum level`（数组）、`pre required skill` 块（`技能号 等级` 对）、`static data`（数值行）、`level info`（**首行整数为列数**，其后每行为对应等级的数据）、
`level property`（<12::…> 或三元组行）、`icon`（`` `路径.img` 索引`` 成对）、`command`（指令串）、`cool time`/`consume mp`/`casting time`/`start cool time`/`durability decrease rate`/`weapon effect type` 等。
`sample/skillscriptmoduleseparationsample.skl` 是语法样例文件（含 `[dungeon] , [/dungeon] = 던전, 마을` 这类非标准写法），解析器按 kv 原样保留。

| 键 | 出现次数 | 文件数 | 值类型（次数） | 样例 |
| --- | ---: | ---: | --- | --- |
| `level info` | 1,858 | 998 | block×1858 | `` |
| `static data` | 1,438 | 1,115 | block×1438 | `` |
| `icon` | 1,352 | 1,351 | block×1352 | `` |
| `growtype maximum level` | 1,351 | 1,351 | number[]×1351 | `2 2 2 3` |
| `maximum level` | 1,351 | 1,351 | number×1351 | `10` |
| `name` | 1,351 | 1,351 | string-link×1350, quoted×1 | `` `어류겐` `` |
| `name2` | 1,351 | 1,351 | string-link×1350, quoted×1 | `` `Big Fish Punch` `` |
| `skill class` | 1,351 | 1,351 | number×1351 | `1` |
| `skill fitness growtype` | 1,351 | 1,351 | block×1351 | `` |
| `type` | 1,351 | 1,351 | enum×1351 | `` `[active]` `` |
| `basic explain` | 1,349 | 1,349 | string-link×1349 | `<12::antiair_upper_basic_explain>` |
| `explain` | 1,348 | 1,348 | string-link×1187, block×161 | `<12::antiair_upper_explain>` |
| `required level` | 1,338 | 1,338 | number×1338 | `10` |
| `purchase cost` | 1,032 | 1,032 | block×1032 | `` |
| `level property` | 997 | 996 | block×997 | `` |
| `required level range` | 996 | 996 | number×996 | `3` |
| `pre required skill` | 947 | 947 | block×947 | `` |
| `pvp` | 942 | 941 | block×941, string×1 | `, [/pvp]			= 결투장, 마을에서 싸우자` |
| `cool time` | 939 | 652 | number[]×938, block×1 | `1000 2000` |
| `consume mp` | 745 | 668 | number[]×744, block×1 | `10.0 300.0` |
| `command` | 633 | 633 | block×633 | `` |
| `command key explain` | 613 | 610 | string-link×612, quoted×1 | `` `커맨드 : → ← ⓩ` `` |
| `durability decrease rate` | 586 | 586 | number×586 | `10` |
| `death tower` | 532 | 527 | block×531, string×1 | `, [/death tower]	= 사망의 탑` |
| `skill preloading image` | 524 | 524 | block×524 | `` |
| `dungeon` | 505 | 504 | block×504, string×1 | `, [/dungeon]		= 던전, 마을` |
| `warroom` | 502 | 501 | block×501, string×1 | `, [/warroom]		= 전쟁지역` |
| `casting time` | 363 | 288 | number[]×362, block×1 | `1000 500` |
| `skill command advantage` | 348 | 347 | number[]×348 | `50 50` |
| `feature skill type` | 330 | 318 | number×330 | `1` |
| `special purchase cost` | 319 | 319 | block×319 | `` |
| `special level up` | 302 | 176 | block×302 | `` |
| `weapon effect type` | 299 | 299 | enum×299 | `` `[none]` `` |
| `start cool time` | 266 | 266 | number[]×264, number×1, block×1 | `10000` |
| `consume item` | 251 | 238 | block×251 | `` |
| `shake screen` | 196 | 196 | number[]×196 | `2 200` |
| `feature skill index` | 182 | 182 | number×182 | `149` |
| `basic explain ex` | 174 | 174 | string-link×174 | `<12::basic_attack_up_ex_basic_explain2>` |
| `explain ex` | 174 | 174 | string-link×174 | `<12::basic_attack_up_ex_explain2>` |
| `skill under cooltime effect` | 85 | 85 | block×85 | `` |
| `auto cooltime apply` | 79 | 79 | number×79 | `0` |
| `command customizing` | 68 | 68 | number×68 | `0` |
| `second growtype maximum level` | 60 | 60 | number[]×60 | `0 0 1 0 0 0 0 0 0 0` |
| `skill fitness second growtype` | 60 | 60 | block×60 | `` |
| `skill under cooltime effect each` | 54 | 54 | block×54 | `` |
| `league ban` | 25 | 25 | number×25 | `1` |
| `steel learning skill` | 25 | 25 | block×25 | `` |
| `linked blast add point` | 18 | 16 | number×18 | `1` |
| `assault` | 16 | 16 | block×16 | `` |
| `purchase gold` | 16 | 16 | block×16 | `` |
| `purchase gsp` | 16 | 16 | block×16 | `` |
| `seal enable` | 13 | 13 | number×13 | `1` |
| `is linked blast` | 8 | 8 | number×8 | `1` |
| `limit count` | 6 | 6 | block×6 | `` |
| `auto limit count reduce` | 5 | 5 | number×5 | `0` |
| `maintain mp` | 5 | 5 | number[]×5 | `20.0 600.0` |
| `active seal enable` | 1 | 1 | number×1 | `1` |
| `growtype fitness` | 1 | 1 | number[]×1 | `0 0 0 10` |
| `linked blast dec point` | 1 | 1 | number×1 | `1` |
| `second growtype fitness` | 1 | 1 | number[]×1 | `0 0 1 0 0 0 0 0 0 0` |

嵌套路径共 61 个（`fields-a12.json` 的 `scriptTypes[".skl"].paths`），前缀分布：`level info/`×17、`icon/`×13、`pvp/`×9、`dungeon/`×8、`steel learning skill/`×6、`death tower/`×3、`explain/`×3、`assault/`×2。
<!--FIELDS:END-->

## 7. `.ani` 二进制字段表（偏移 / 类型 / 含义）

### 7.1 二进制文件布局

所有整数均为小端（LE）。偏移相对文件起始，遇到变长段后改为相对上一段末尾。`ani_parser_v2.parse_binary_ani` 以“解析位置恰好消费到文件末尾（`pos == len(data)`）”为硬约束：117,633 个二进制 `.ani` 全部满足。

| 偏移 | 类型 | 长度 | 字段 | 含义 / 备注 |
| --- | --- | ---: | --- | --- |
| 0x00 | u16 | 2 | frameCount | 帧数；实测最大 166；26 个文件为 0 |
| 0x02 | u16 | 2 | imageCount | 图像模板数 |
| 0x04 | imageCount × (u32 slen + slen 字节) | 变长 | images[] | latin1 字符串，模板如 `Character/.../xxx%04d.img` |
| images 末尾 | u16 | 2 | globalTagCount | 全局标签个数 |
| +2 | globalTagCount × (u16 tag + payload) | 变长 | globalTags | 见下方 §7.3 |
| 其后 | frameCount × 帧 | 变长 | frames[] | 每帧布局见下表 |

每帧布局（偏移相对帧起始）：

| 偏移 | 类型 | 长度 | 字段 | 含义 / 备注 |
| --- | --- | ---: | --- | --- |
| 0 | u16 | 2 | boxCount | 帧头 box 数，≤128 |
| +2 | boxCount × (u16 btag + 6 × i32) | 26×n | boxes | btag 0x0E=DAMAGE BOX、0x0F=ATTACK BOX；6×i32 = x, y, z, w, h, d |
| boxes 末尾 | i16 | 2 | imageIndex | 图像模板索引；**-1 表示空帧，此时不存在 spriteIndex** |
| 若 imageIndex ≥ 0 | u16 | 2 | spriteIndex | 图像内帧号 |
| （跳过条件后） | i32 | 4 | posX | 屏幕 X 偏移 |
|  | i32 | 4 | posY | 屏幕 Y 偏移 |
|  | u16 | 2 | propCount | 帧属性个数 |
|  | propCount × (u16 tag + payload) | 变长 | props | 见 §7.2 |
| 帧结束 | — | — | — | 最后一帧的 prop 结束后必须正好到文件末尾 |

默认语义（与 `pvfFormat.ts` 对齐，导出 `ani.json` 省略默认值）：`loop=false`、`shadow=true`（未声明 `0x01 SHADOW` 时）、`delayMs=100`（帧无 `0x0C DELAY` 时）、`scaleX=scaleY=1`、`rotation=0`、`r=g=b=a=255`、`flipH=flipV=false`、`graphicEffect=0`；`totalMs = Σ max(16, delayMs)` 且至少 16。帧属性 0x0E/0x0F 内联 box 形态在 A12 实测 0 次（全部 box 在帧头 boxCount 列表中），解析器保留兼容。

<!--ANI_TAGS:START-->
### 7.2 帧属性标签表（117,633 个二进制 `.ani` 实测）

| tag | 负载 | 含义 | 出现次数（二进制） | 文件数（估计） | 确定度 |
| --- | --- | --- | ---: | ---: | --- |
| `0x000C` | u32 | DELAY（毫秒） | 649,730 | — | 高 |
| `0x000B` | u16 (+3B 当值=5，+4B 当值=6) | GRAPHIC EFFECT | 115,984 | — | 高 |
| `0x0009` | 4 × u8 | RGBA | 69,448 | — | 高 |
| `0x0007` | 2 × f32 | IMAGE RATE（缩放） | 41,292 | — | 高 |
| `0x000A` | u8 | INTERPOLATION | 26,782 | — | 中 |
| `0x0008` | f32 | IMAGE ROTATE（旋转，弧度） | 25,815 | — | 高 |
| `0x000D` | u16 | DAMAGE TYPE | 18,482 | — | 中 |
| `0x0017` | u32 | SPECTRUM | 6,009 | — | 中 |
| `0x0018` | u16 | 未知（实测 2 字节） | 2,076 | — | 低（长度确定，语义未知） |
| `0x0010` | u32 len + bytes | PLAY SOUND（latin1 字符串） | 1,102 | — | 高 |
| `0x0001` | u8 | 未知（实测 1 字节；无公开语义） | 736 | — | 低（长度确定，语义未知） |
| `0x001A` | u32 | 未知（实测 4 字节） | 363 | — | 低（长度确定，语义未知） |
| `0x0019` | 0 字节 | 未知空标签 | 360 | — | 低（长度确定，语义未知） |
| `0x001B` | 4 × i16 | CLIP | 263 | — | 中 |
| `0x0011` | 0 字节 | PRELOAD | 18 | — | 中 |

`文件数（估计）` 一列未在导出中逐标签统计（为 0 标签的标签只在 `pvfFormat.ts` 表中存在、A12 实测 0 次：`0x000E`、`0x000F`、`0x0012`、`0x0013`、`0x0014`、`0x00FF`）。

### 7.3 全局标签表（文件头图片表之后的 `u16 count` 后的 tag 表）

| tag | 负载 | 含义 | 出现次数 | 确定度 |
| --- | --- | --- | ---: | --- |
| `0x0000` | u8 | LOOP | 17,641 | 高 |
| `0x0001` | u8 | SHADOW | 17,536 | 高 |
| `0x0012` | 15 字节 | 未知（15 字节；观测结构见 §7.7） | 200 | 低（长度确定，语义未知） |
| `0x001C` | u16（实测=1） | 未知（实测恒为 1） | 32 | 低（长度确定，语义未知） |
| `0x0003` | u16 | OPERATION | 17 | 中 |

### 7.4 `graphicEffect` 取值分布（帧属性 `0x0B` 的值 → 次数）

`2`→113,683、`5`→1,208、`4`→471、`3`→335、`1`→263、`6`→24。

### 7.5 文本 `.ani` 原键出现次数（22 个文本文件；`frameNNN` 为 `[FRAME000]`…`[FRAME011]` 合并）

`frameNNN`×90、`image`×90、`image pos`×90、`delay`×82、`damage box`×46、`interpolation`×28、`frame max`×22、`image rotate`×9、`attack box`×3、`loop`×3、`shadow`×1。
<!--ANI_TAGS:END-->

### 7.6 文本 `.ani` 与 0 字节 `.ani`

- **文本 `.ani`**：22 个文件，形如：

  ```
  [LOOP] 1
  [FRAME MAX] 12
  [FRAME000]
  [IMAGE] `Item/Title/animal_balloon1.img` 0
  [IMAGE POS] -126 -248
  [DELAY] 80
  ```

  帧内还出现 `[DAMAGE BOX] x y z w h d`（46 次）、`[ATTACK BOX] …`（3 次）、`[IMAGE ROTATE] f32`（9 次）、`[INTERPOLATION] n`（28 次）；全局有 `[LOOP]`（3 次）、`[SHADOW]`（1 次）。合计 90 帧、22 张图模板、46 damage box、3 attack box。解析按 CP949 文本读取，输出与二进制帧同构。
- **0 字节 `.ani`**：24 个占位文件，导出为 `format: "empty"`（`frames: []`、`totalMs: 16`），不是解析失败。
- **26 个二进制 `.ani` 声明的 frameCount=0**（frames 为空、`totalMs: 16`）；`pvfFormat.ts` 对空帧同样返回空 frames。
- **9 个二进制 `.ani` 的首字节是 0x23 或 0x5b**（帧数恰为 35 或 91），不能仅凭首字节判为文本：8 个以 `#` 开头（frameCount=35）、1 个以 `[` 开头（`equipment/character/common/title/titleanimation/membershop_everyone.ani`，frameCount=91）。完整清单见 §8.1。

### 7.7 全局标签 `0x12`（15 字节）的观测结构（低确定度）

`0x12` 出现 200 次（与 `0x1C` 的 32 次合计涉及 232 个二进制文件）。按字节位置可读为：

| 字节偏移 | 类型 | 例 1 值 | 例 2 值 | 猜测含义（低确定度） |
| --- | --- | --- | --- | --- |
| 0 | u8 | 1 | 1 | 标志（实测恒为 1） |
| 1 | u32 | 100 | 100 | 未知 |
| 5 | u32 | 2000 | 200 | 未知 |
| 9 | 3 × u8 | 255,255,255 | 255,255,255 | 疑似 RGB 颜色 |
| 12 | u16 | 155 | 640 | 未知（观测 0..1535） |
| 14 | u8 | 0 | 0 | 未知（观测恒为 0） |

原始字节已保存在 `ani.json` 的 `globalExtras[]`（`raw` 十六进制 + 解码字段）。语义未明：消费端应把它当作不透明负载按 15 字节跳过，不得据此改变渲染逻辑。

## 8. 与运行时 / 旧离线工具 / t6 的差异清单

### 8.1 `web-client/src/pvfFormat.ts`（运行时）现状与实测差异

运行时的标签表整体正确（`0x07/0x08/0x09/0x0B/0x10` 等与字节级证据一致），但仍有 4 处差异使部分 `.ani` 解析不完整：

| # | 位置（pvfFormat.ts） | 现状 | A12 实测 | 受影响文件 |
| --- | --- | --- | --- | --- |
| 1 | `0x0B GRAPHIC EFFECT` 值=6（行 258-263） | `pos += 6` | **`pos += 4`** | 6 个 `passiveobject/character/gunner/animation/veiledcut/*.ani` |
| 2 | 文本 `.ani` 判定（行 131） | `data[0] === 0x23 || data[0] === 0x5b` → 文本回退 | 还需前 64 字节全可打印 ASCII（允许 `\t\r\n`）且无 NUL | 9 个二进制 `.ani`（8 个 frameCount=35、1 个=91） |
| 3 | 帧属性未知 tag（行 319-322） | `pi = propCnt; break`（停止扫描） | 补负载：`0x01`=u8、`0x18`=u16、`0x1A`=u32 | 1,056 个文件含 0x01/0x18/0x1A |
| 4 | 全局标签未知 tag（行 173-175） | `break` | 补负载：`0x12`=15 字节、`0x1C`=u16（2 字节） | 232 个文件含 0x12/0x1C |

按 `pvfFormat.ts` 原逻辑对 117,679 个 `.ani` 重放的结果：

| 结果 | 数量 |
| --- | ---: |
| 恰好对齐（aligned） | 116,446 |
| 帧头 boxCount 越界停止（boxcnt_stop） | 763 |
| 尾部字节未消费（left） | 415 |
| 文本回退（其中真文本 22 + 误判二进制 9） | 31 |
| 0 字节空文件 | 24 |
| 合计 | 117,679 |

即 **1,178 个二进制文件（763+415）解析不完整 + 9 个被误判为文本 = 1,187 个文件受影响**；与 `ani_parser_v2`（117,633 个二进制全部对齐、22 文本、24 空、0 错误）相比，运行时仍差这些。

9 个被误判为文本的二进制 `.ani`（首字节 0x23/0x5b，前 64 字节含 NUL 或不可打印）：

- `equipment/character/common/title/titleanimation/chn_deathbringer.ani`（817B，frameCount=35）
- `equipment/character/common/title/titleanimation/chn_promise_of_glory.ani`（821B，35）
- `equipment/character/common/title/titleanimation/chn_mentor_unlimited.ani`（821B，35）
- `equipment/character/common/title/titleanimation/membershop_everyone.ani`（2,052B，**91**）
- `passiveobject/actionobject/monster/dimensiongate/cosmofiend/swaycle/animation/casting.ani`（966B，35）
- `monster/bantu/bashanimation/emre_adadada.ani`（2,232B，35）
- `monster/bantu/emreanimation/emre_adadada.ani`（2,232B，35）
- `monster/bantu/beanimation/emre_adadada.ani`（2,238B，35）
- `creature/psy/animation/psy_skill2.ani`（802B，35）

修正建议（不属 t5 写范围；供 D2/t13 落地）：在 `parseBinaryAni` 的帧属性 switch 中增加 `case 0x01: pos += 1`、`case 0x18: pos += 2`、`case 0x1A: pos += 4`；`0x0b` 的 `graphicEffect === 6` 改为 `pos += 4`；全局标签循环增加 `tag === 0x12 → pos += 15`、`tag === 0x1C → pos += 2`；文本判定改为与 `web-client/tools/ani_parser_v2.py` 的 `looks_like_text_ani` 相同（首字节 0x23/0x5b **且**前 64 字节全可打印 ASCII 且无 NUL）；`shadow` 默认 `true` 保留。完整参考实现：`ani_parser_v2.py`。

### 8.2 旧离线工具 `web-client/tools/ani_parser.py` 与运行时 / 实测的冲突

旧工具的帧属性标签表与运行时 `pvfFormat.ts`、与本次字节验证都冲突（异常前覆盖 69,618/117,679 = 59.2%，48,061 个抛错；且它不校验 `pos == len(data)`，无异常也不代表正确）。逐标签差异：

| tag | 旧 `ani_parser.py` | 运行时 `pvfFormat.ts` | 本次实测（字节级） | 结论 |
| --- | --- | --- | --- | --- |
| 0x01 | 未支持 | 未支持 | u8，736 次 | 两边都缺（长度确定、语义未知） |
| 0x07 | `RGBA` 4×u8 | `IMAGE RATE` 2×f32（8B） | 2×f32（41,292 次，如 1.2、1.2） | 旧错，运行时对 |
| 0x08 | `GRAPHIC_EFFECT` u16 | `IMAGE ROTATE` f32 | f32（25,815 次，如 -1.5708） | 旧错，运行时对 |
| 0x09 | `FLIP_TYPE` u16 | `RGBA` 4×u8 | 4×u8（69,448 次，如 ff 96 ff ff） | 旧错，运行时对 |
| 0x0A | `IMAGE_POS` 2×i32（8B） | `INTERPOLATION` u8 | u8（26,782 次） | 旧错，运行时对 |
| 0x0B | `IMAGE_RATE` 2×f32 | `GRAPHIC_EFFECT` u16 + extra | u16 +（5→3B、6→**4B**）（115,984 次） | 旧错；运行时语义对、6 的负载错 |
| 0x0C | `DELAY` u32 | `DELAY` u32 | u32（649,730 次） | 一致 |
| 0x0D | 注释为 ATTACK_BOX（u32，4B） | `DAMAGE_TYPE` u16 | u16（18,482 次） | 旧错，运行时对 |
| 0x0E | Box3D | `DAMAGE BOX` Box3D | 属性区 0 次（帧头 0x0E box 存在） | 一致（兼容保留） |
| 0x0F | Box3D（attack） | `ATTACK BOX` Box3D | 属性区 0 次（帧头 0x0F box 存在） | 一致 |
| 0x10 | `IMAGE_ROTATE` f32 | `PLAY SOUND` u32 len + str | u32 len + str（1,102 次） | 旧错，运行时对 |
| 0x11 | `INTERPOLATION` u8（1B） | `PRELOAD` 0B | 0B（18 次） | 旧错，运行时对 |
| 0x12 | `PRELOAD` u16（2B） | `SET FLAG` u32 | 帧属性 0 次 | 旧错，运行时对 |
| 0x13 | `DAMAGE_TYPE` u16 | `FLIP TYPE` u16 | 帧属性 0 次 | 旧错，运行时对 |
| 0x14 | f32（4B） | `LOOP START/END` u16 | 帧属性 0 次 | 旧错，运行时对 |
| 0x15 | u32 | （未列） | 帧属性 0 次 | 未知 |
| 0x17 | 未支持 | `SPECTRUM` u32 | u32（6,009 次） | 运行时对 |
| 0x18 | 未支持 | 未支持 | u16，2,076 次 | 两边都缺（长度确定、语义未知） |
| 0x19 | 未支持 | 0x19 no-op（0B） | 0B，360 次 | 运行时对 |
| 0x1A | 未支持 | 未支持 | u32，363 次 | 两边都缺（长度确定、语义未知） |
| 0x1B | 未支持 | `CLIP` 4×i16 | 4×i16，263 次 | 运行时对 |
| 0x00FF | 哨兵（0B） | 0B | 0 次 | 兼容保留 |

全局标签：旧只支持 0x00（LOOP u8）、0x01（SHADOW u8）、0x02/0x03（u16）；运行时还支持 0x0A（u8）、0x0B（u16）、0x14（u16）、0x15（u32）；实测 A12 出现 0x12（15B，200 次）、0x1C（u16，32 次）、0x03（17 次）。旧与运行时都缺 0x12/0x1C。

旧解析器另一处缺陷：imageIndex 用 u16 读取且无条件再读 spriteIndex；A12 存在 `imageIndex=-1` 的空帧（此时无 spriteIndex 字段），旧逻辑会错位；运行时用 i16 并跳过 spriteIndex，正确。

**结论：以 `pvfFormat.ts` 的语义为准，并叠加 §8.1 的 4 处修正；`ani_parser_v2.py` 是已实现该修正的 Python 参考版本。旧 `ani_parser.py` 仅作历史对照，不可作为字段事实源。**

### 8.3 与 t6 `docs/design/examples/pvf-fields-a12.json` 的对齐结果

- 自动核对（`fields-a12.json` → `alignment`）：`checkedExtensions` = `.chr .atk .mob .skl`；`matched` = 91；`missingInPvf` = []。t6 的 `.chr/.atk/.mob/.skl` 每个 `fields` 键都能在 A12 实测 `scriptTypes.<ext>.keys` 中找到（`growtype N` 为占位符，匹配到 `growtype 1..6`）。
- 4 处需更新 t6 的说明（已写入 `fields-a12.json` 的 `alignment.notes`）：
  1. `.atk` 的 `hit info` 在 t6 标为 `block`，实测为行内 kv（如 `` `[blow]` `[no blood]` -1 -1 ``，3,315 次 / 3,293 文件）。
  2. `.skl` 的 `level info` 首行整数为列数；本导出原样保留（`modes.*.levelInfo[0]` 为列数）。
  3. `.ani` 的 `0x0B GRAPHIC EFFECT`：t6 写 `6→+6B`，实测为 `4B`。
  4. `.ani` 未列帧属性 `0x01/0x18/0x1A` 与全局 `0x12/0x1C`；它们分别是 736/2,076/363 次与 200/32 次，且不补齐会导致 §8.1 的不完整解析。
- 另：t6 把 `.mob` 的 `waiting motion` 列为 required，但实测只有 533/1,135 个 `.mob` 出现该键（可缺省）；`.chr` 的 `[skill]` 块共 48 个（分布于 `initial value` 与各 `growtype N` 段）。

### 8.4 派生参数（params）的解析约定

- `params/*.json` 的 camelCase 键是 t6 原始键名的结构化视图，映射示例：`attack type`→`attackType`、`damage bonus`→`damageBonus`、`push aside`→`pushAside`、`hit wav`→`hitWav`、`hit info`→`hitInfo`；`move speed`→`moveSpeed`、`hit recovery`→`hitRecovery`、`ability category`→`abilityCategory`、`attack kind`→`attackKind`、`face image`→`faceImage`；`skill class`→`skillClass`、`maximum level`→`maximumLevel`、`required level`→`requiredLevel`、`growtype maximum level`→`growtypeMaximumLevel`、`pre required skill`→`preRequiredSkill`、`static data`→`staticData`。未特殊化的字段保留原样字符串（在 `other` / `kv` / `sections`）。
- `.mob` 区间字段统一为 `[min, max]`（如 `level` `[1,6]`、`move speed` `[300,300]`）；单值仍是标量。
- `.chr` 的 `initialValue`/`growtypes` 为数值化后的对象；`skills` 按 `initial`/`growtype N`/`awakening N` 归属 `技能号→等级` 对；`moduleDamageRate` 为按出现顺序的数组；`awakeningNames` 为引用数组；`growtype name` 为 `<0::…>` 引用或反引号直写名（见 §10 第 7 条）。
- `.skl` 的 `modes` 键为 `dungeon`/`pvp`/`death tower`/`warroom`，各自含 `staticData`、`levelInfo`（首行=列数）、`levelProperty`、`consume mp`、`cool time` 等；顶层的 `staticData`、`levelInfo`、`levelProperty` 来自不含模式包装的同名段（如存在）。
- 原始无损结构永远在 `scripts/<ext>.json`；派生参数缺字段时回看 `scripts` 的 `items`/`raw`。

## 9. 确定度分级

| 等级 | 判定标准 | 覆盖内容 |
| --- | --- | --- |
| **A（高）** | 全量字节/语法验证通过 + 可复算（sha256） | PVF 容器格式与 205,111 条目索引；NPK 索引（1,107 包 / 53,754 条目）；四类文本脚本语法（6,065 文件 0 异常）、键名/次数/值类型/样例；`.ani` 二进制布局与全部负载长度（117,633 文件 0 错位）；`.ani` 标签 0x07/0x08/0x09/0x0B（长度）/0x0C/0x10 的语义（与 `pvfFormat.ts` 一致 + 字节级对账） |
| **B（中）** | 字段名/注释/消费端代码（`pvfFormat.ts`、t6、Java catalog）一致，但未逐条用 EXE 反汇编证明 | `.ani` 0x0A INTERPOLATION、0x0D DAMAGE TYPE、0x11 PRELOAD、0x13 FLIP、0x14 LOOP、0x17 SPECTRUM、0x1B CLIP、全局 0x02/0x03/0x0A/0x0B/0x14/0x15；`graphicEffect` 5/6 附加字节语义；文本字段的业务含义（字段名+注释+t6 归纳） |
| **C（低）** | 仅由“字节长度枚举使全量恰好对齐”确定长度；语义未知 | 帧属性 0x01（u8，736 次）、0x18（u16，2,076 次）、0x1A（u32，363 次）、0x19（0B，360 次）；全局 0x12（15B，200 次，结构观测见 §7.7）、0x1C（u16=1，32 次） |
| **运行时约定** | 不是 PVF 数据事实，而是 `pvfFormat.ts` 行为 | `shadow` 未声明时默认 true；`loop` 默认 false；`delayMs` 默认 100、播放下限 16ms；默认颜色/缩放/旋转 |

> 数值字段的**存在性、类型（整数/浮点/枚举/引用）与出现次数**属于 A 级；其**业务含义**除表内注明外多为 B 级（按字段名与注释归纳）。`fields-a12.json` 的 `keys`/`paths` 是机器可读的全量依据。

## 10. 已知问题与边界

1. **`.mob` 的 4 个非 CP949 字符**：`monster/china_monster/event/gold_flag_cel/gold_flag_cel.mob` 与 `monster/china_monster/event/red_flag_cel/red_flag_cel.mob` 的 `[name]` 值为 GBK 字节（CP949 解码产生 2 个 U+FFFD/文件；`scripts/mob.json` 对应 `lossy:2`，全量 `lossyChars=4`）。GB18030 解码分别为 `繁荣之金色旗帜`、`昌盛之红色旗帜`。当前导出按 CP949 保留原文与替换字符；消费端如需展示中文名，建议对含 U+FFFD 的值用 `gb18030` 回退重解。
2. **`.ani` 占位/空**：24 个 0 字节 `.ani`（`format=empty`）与 26 个 `frameCount=0` 的二进制 `.ani`（`frames=[]`、`totalMs=16`）。这是数据事实，不是解析失败；渲染端应视作空动画。
3. **旧 `ani_parser.py` 错表**：保留未改（避免破坏既有脚本与 golden），冲突清单见 §8.2；新增 `ani_parser_v2.py` 作为事实版本。
4. **运行时 4 处缺陷**见 §8.1（写范围不含 `web-client/src`，未修改；建议 D2/t13 修复）。
5. **`sample/skillscriptmoduleseparationsample.skl`** 含非标准示例行（`[dungeon] , [/dungeon] = 던전, 마을` 等），解析器按 kv 原样保留；它不是正常技能脚本，不应作为解析规则依据。
6. **`.mob` 同名块/标量**：`normal`/`expert`/`master`/`king`/`hero` 既作 AI 列表块，又在 `[level of difficulty]` 等块内作为数值行；字段统计的 `kinds` 同时含 `block` 与 `number[]`。消费时必须按“块”或“行内 kv”的上下文区分，不能只看名字。
7. **`.chr` 的 `growtype name`**：9 个文件中 1 个（`sample/charactersample.chr`）用反引号直写 `기본`/`성장1검사`…，其余 8 个是 `<0::…>` 引用；下游需同时支持两种形态（`extract_enums` / `extract_refs`）。
8. **扩展名分类**：`manifest.source.extStats` 还列出 `ani__`、`ani_new`、`gdata_` 等罕见后缀（按最后一个 `.` 切分），导出器只处理 `.ani`（严格后缀）；换 PVF 时若出现新后缀需扩展 `TEXT_EXTS` / `ani` 分类。
9. **`.atk` 目录名**：同时存在 `character/<职业>/attackinfo/` 与 `character/<职业>/atattackinfo/`（A12 实测如此），路径不可硬编码其一。

## 11. 更换 PVF 的兼容性与下游消费

- **参数化**：`export_a12_params.py --pvf <path> --game-root <dir> --out <dir>`；无任何硬编码职业/怪物/技能名，所有统计/字段自动从新 PVF 产生（`manifest.source.extStats` 可作为版本指纹对照）。
- **未知 `.ani` 标签**：`ani_parser_v2.parse_ani_any` 遇到未知标签会抛 `AniFormatError`，导出器将其记入 `ani.json` 的 `errors`（当前 0 条）而不会静默错位。换 PVF 后若 `errors` 非空，应先补齐标签表再消费。
- **字段表**：新 PVF 的文本键会自动进入 `fields-a12.json` 的 `scriptTypes.<ext>.keys`（含新增键）；`alignment.missingInPvf` 会提示 t6 声明但新 PVF 不存在的键。
- **D2/t13 消费建议**：帧动画字段以 `ani.json`（`AniFrameDef` 同名映射）为准；运行时 `pvfFormat.ts` 按 §8.1 修正后应与 `ani.json` 全量一致；PVF 文本参数可优先读 `params/<ext>.json`，缺字段回看 `scripts/<ext>.json` 的原始 `items`/`raw`。
- **可复现自检**：`--manifest-only` 重新回读校验 12 个产物 sha256；`wasm_diff_runner.mjs` 本轮 4 文件 900 帧全部通过，未受本次新增工具影响。

## 12. 关键文件位置

- 解析/导出工具：`web-client/tools/pvf_reader.py`（既有，PVF 容器）、`npk_reader.py`（既有，NPK）、`pvf_script_parser.py`（新增）、`ani_parser_v2.py`（新增）、`export_a12_params.py`（新增）、`gen_pvf_fields_doc.py`（新增，生成本文档 §6–§7 的表格块）。
- 导出产物：`analysis/pvf/manifest.json`、`pvf-index.json`、`scripts/*.json`、`params/*.json`、`ani.json`、`fields-a12.json`、`npk-index.json`。
- 既有运行时：`web-client/src/pvfFormat.ts`（`.ani`/`.img` 解析）、`pvfCatalog.ts`（字段消费，t6 已列行号）。
