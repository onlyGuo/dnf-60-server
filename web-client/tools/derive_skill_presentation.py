#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""t148（技能表现第二批）只读推导工具：为真实 A12 PVF 生成「技能 → 动作/特效/.atk」候选与统计。

只读 Script.pvf（不修改任何 PVF/资源），不参与产品运行。产出：
  - docs/verify/t148-candidates.json（默认 --out）：每个技能的候选（附匹配规则/确定度 exact|fuzzy|none）与统计；
  - 供 SKILL_PRESENTATION 选型/复核；映射确定度仍需人工核对（本工具只给 exact/fuzzy/none 候选，不自动入表）。

匹配规则（与报告 docs/verify/t148-skill-batch2.md 一致）：
  - 技能 stem = `skill/<job>skill.lst` 中 `.skl` 文件名的 stem（小写，去 .skl）；
  - 动作候选 = `.chr` 的 `[etc motion]` + `[attack motion]` 的动作 stem（basename 去 .ani）：
      exact   : 动作 stem == 技能 stem，且 `character/<aniDir>/<stem>.ani` 在 PVF 中存在；
      prefix  : (动作 stem.startswith(技能 stem) 或 技能 stem.startswith(动作 stem)) 且较短者长度 >= 4（fuzzy）；
      contains: 互相包含且较短者长度 >= 4（fuzzy；不含已归 prefix/exact 者）；
      none    : 无可用的真实动作候选；
  - 特效候选 = `character/<effectDir>/effect/animation/**` 的 `.ani`：
      exact   : 文件 basename stem == 技能 stem；
      prefix  : basename stem 与技能 stem 互为前缀（>=4）；
      dir-exact: 父目录名 == 技能 stem（同目录多文件，如 `vaneslash/upper.ani`；fuzzy 级）；
      contains: 互相包含（>=4）；其余不列（none）。
  - `.atk` 候选 = `character/<attackinfoDir>/<stem>.atk` 存在即 exact，否则 none。
  - 统计口径：技能 = 各职业技能列表行（A12 共 1,248 行）；另给 `sklFiles`（PVF `skill/**/*.skl` 文件数）以便与 t135 的 1,351 口径对照。

用法（仓库根）：
  python web-client/tools/derive_skill_presentation.py --out docs/verify/t148-candidates.json
  python web-client/tools/derive_skill_presentation.py --selftest
"""
import argparse
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
sys.path.insert(0, HERE)
from pvf_reader import PvfReader  # noqa: E402

# 与 src/pvfCatalog.ts 的 skillLstFiles / JOB_CONFIG.aniDir 保持一致（t138/t148 只读复核）
JOBS = {
    0: ('skill/swordmanskill.lst', 'swordman', 'character/swordman/swordman.chr', 'swordman'),
    1: ('skill/fighterskill.lst', 'fighter', 'character/fighter/fighter.chr', 'fighter'),
    2: ('skill/gunnerskill.lst', 'gunner', 'character/gunner/gunner.chr', 'gunner'),
    3: ('skill/mageskill.lst', 'mage', 'character/mage/mage.chr', 'mage'),
    4: ('skill/priestskill.lst', 'priest', 'character/priest/priest.chr', 'priest'),
    5: ('skill/atgunnerskill.lst', 'gunner', 'character/gunner/atgunner.chr', 'gunner'),
    6: ('skill/thiefskill.lst', 'thief', 'character/thief/thief.chr', 'thief'),
    7: ('skill/atfighterskill.lst', 'fighter', 'character/fighter/atfighter.chr', 'fighter'),
}
ANI_DIR = {0: 'character/swordman/animation', 1: 'character/fighter/animation', 2: 'character/gunner/animation',
           3: 'character/mage/animation', 4: 'character/priest/animation', 5: 'character/gunner/atanimation',
           6: 'character/thief/animation', 7: 'character/fighter/atanimation'}
FX_DIR = {0: 'character/swordman/effect/animation', 1: 'character/fighter/effect/animation', 2: 'character/gunner/effect/animation',
          3: 'character/mage/effect/animation', 4: 'character/priest/effect/animation', 5: 'character/gunner/effect/animation',
          6: 'character/thief/effect/animation', 7: 'character/fighter/effect/animation'}
ATK_DIR = {0: 'character/swordman/attackinfo', 1: 'character/fighter/attackinfo', 2: 'character/gunner/attackinfo',
           3: 'character/mage/attackinfo', 4: 'character/priest/attackinfo', 5: 'character/gunner/attackinfo',
           6: 'character/thief/attackinfo', 7: 'character/fighter/attackinfo'}

MIN_FUZZY_LEN = 4


def _stem_of(path):
    """取路径 basename 的 stem（小写，去 .ani/.skl/.atk）。"""
    base = path.replace('\\', '/').rsplit('/', 1)[-1]
    for ext in ('.ani', '.skl', '.atk'):
        if base.lower().endswith(ext):
            base = base[: -len(ext)]
            break
    return base.strip().lower()


def match_motions(skill_stem, motion_stems):
    """返回动作候选列表（规则 exact|prefix|contains）与总体确定度（exact|fuzzy|none）。

    motion_stems: [{'stem','section','raw'}]（已过滤为真实 `.ani` 存在）。
    纯函数，可由 --selftest / 小夹具单测。
    """
    s = skill_stem.lower()
    out = []
    seen = set()
    exact = [m for m in motion_stems if m['stem'] == s and m['stem'] not in seen and not seen.add(m['stem'])]
    for m in exact:
        out.append({'stem': m['stem'], 'rule': 'exact', 'certainty': 'exact', 'section': m.get('section'), 'raw': m.get('raw')})
    prefix, contains = [], []
    for m in motion_stems:
        ms = m['stem']
        if ms in seen:
            continue
        short = min(len(ms), len(s))
        if short >= MIN_FUZZY_LEN and (ms.startswith(s) or s.startswith(ms)):
            prefix.append(m)
        elif short >= MIN_FUZZY_LEN and (ms in s or s in ms):
            contains.append(m)
    for m in prefix:
        out.append({'stem': m['stem'], 'rule': 'prefix', 'certainty': 'fuzzy', 'section': m.get('section'), 'raw': m.get('raw')})
    for m in contains:
        out.append({'stem': m['stem'], 'rule': 'contains', 'certainty': 'fuzzy', 'section': m.get('section'), 'raw': m.get('raw')})
    certainty = 'exact' if exact else ('fuzzy' if (prefix or contains) else 'none')
    return {'certainty': certainty, 'candidates': out}


def match_effects(skill_stem, fx_paths):
    """特效候选：exact（basename 同名）> dir-exact（父目录同名）> prefix/contains（basename 互为前缀/包含）。"""
    s = skill_stem.lower()
    exact, dir_exact, prefix, contains = [], [], [], []
    for p in fx_paths:
        base = _stem_of(p)
        parent = p.replace('\\', '/').rsplit('/', 2)[-2].lower() if '/' in p else ''
        if base == s:
            exact.append({'path': p, 'rule': 'exact', 'certainty': 'exact'})
        elif parent == s:
            dir_exact.append({'path': p, 'rule': 'dir-exact', 'certainty': 'fuzzy'})
        elif min(len(base), len(s)) >= MIN_FUZZY_LEN and (base.startswith(s) or s.startswith(base)):
            prefix.append({'path': p, 'rule': 'prefix', 'certainty': 'fuzzy'})
        elif min(len(base), len(s)) >= MIN_FUZZY_LEN and (base in s or s in base):
            contains.append({'path': p, 'rule': 'contains', 'certainty': 'fuzzy'})
    cands = exact + dir_exact + prefix + contains
    cert = 'exact' if exact else ('fuzzy' if (dir_exact or prefix or contains) else 'none')
    return {'certainty': cert, 'candidates': cands}


def match_atk(skill_stem, atk_paths):
    """`.atk`：同名 exact；否则 none（不猜前缀）。"""
    s = skill_stem.lower()
    for p in atk_paths:
        if _stem_of(p) == s:
            return {'atk': p, 'certainty': 'exact'}
    return {'atk': None, 'certainty': 'none'}


def _lower_map(keys):
    m = {}
    for k in keys:
        m.setdefault(k.lower(), k)
    return m


def derive(pvf_path):
    with PvfReader(pvf_path) as r:
        keys = list(r.entries.keys())
        low = _lower_map(keys)
        skills_all = []
        by_job = {}
        skl_files = sum(1 for k in keys if k.lower().startswith('skill/') and k.lower().endswith('.skl'))
        for job in sorted(JOBS):
            lst_path, _, chr_path, _ = JOBS[job]
            lk = low.get(lst_path.lower())
            ck = low.get(chr_path.lower())
            if not lk or not ck:
                continue
            rows = re.findall(r'^\s*(\d+)\s+`([^`]+)`', r.read_bytes(lk).decode('cp949', 'replace'), re.M)
            ct = r.read_bytes(ck).decode('cp949', 'replace')
            motions = []
            seen_m = set()
            for sec in ('etc motion', 'attack motion'):
                mm = re.search(r'\[%s\]([\s\S]*?)\[/%s\]' % (sec, sec), ct, re.I)
                if not mm:
                    continue
                for raw in re.findall(r'`([^`]+)`', mm.group(1)):
                    st = _stem_of(raw)
                    if not st or st in seen_m:
                        continue
                    if (ANI_DIR[job] + '/' + st + '.ani').lower() not in low:
                        continue  # 只收真实 `.ani` 存在的动作（t135：ghoststepslash.ani 等不在 animation 目录）
                    seen_m.add(st)
                    motions.append({'stem': st, 'section': sec, 'raw': raw.strip().strip('`')})
            fx_prefix = FX_DIR[job].lower() + '/'
            fx_paths = [low[k] for k in keys if k.lower().endswith('.ani') and k.lower().startswith(fx_prefix)]
            atk_prefix = ATK_DIR[job].lower() + '/'
            atk_paths = [low[k] for k in keys if k.lower().endswith('.atk') and k.lower().startswith(atk_prefix)]
            stats = {'skills': 0, 'motionExact': 0, 'motionFuzzy': 0, 'motionNone': 0,
                     'fxExact': 0, 'fxFuzzy': 0, 'fxNone': 0, 'atkExact': 0, 'atkNone': 0}
            for n, f in rows:
                sid = int(n)
                stem = _stem_of(f)
                skl = 'skill/' + f.strip().strip('`').lower()
                if skl not in low:
                    # 列表写 `Swordman/UpperSlash.skl` → 目录常为小写；若仍缺失则标记（不应发生）
                    skl_actual = None
                else:
                    skl_actual = low[skl]
                mo = match_motions(stem, motions)
                fx = match_effects(stem, fx_paths)
                at = match_atk(stem, atk_paths)
                rec = {
                    'job': job, 'skillId': sid, 'stem': stem, 'skl': f.strip().strip('`'),
                    'motionRule': mo['certainty'], 'motionCandidates': mo['candidates'],
                    'fxRule': fx['certainty'], 'fxCandidates': fx['candidates'][:12],
                    'atk': at['atk'], 'atkRule': at['certainty'],
                }
                skills_all.append(rec)
                stats['skills'] += 1
                stats['motion' + mo['certainty'].capitalize()] += 1
                stats['fx' + fx['certainty'].capitalize()] += 1
                stats['atk' + at['certainty'].capitalize()] += 1
            by_job[str(job)] = stats
        total = {'skills': len(skills_all), 'motionExact': 0, 'motionFuzzy': 0, 'motionNone': 0,
                 'fxExact': 0, 'fxFuzzy': 0, 'fxNone': 0, 'atkExact': 0, 'atkNone': 0}
        for st in by_job.values():
            for k in total:
                if k != 'skills':
                    total[k] += st[k]
        return {'schema': 't148-skill-candidates/1', 'source': 'game-files/ch12/Script.pvf',
                'rules': {'minFuzzyLen': MIN_FUZZY_LEN, 'motion': 'exact|prefix|contains|none', 'fx': 'exact|dir-exact|prefix|contains|none', 'atk': 'exact|none'},
                'counts': {'skillListRows': len(skills_all), 'sklFilesInPvf': skl_files, 'byJob': by_job, 'total': total},
                'skills': skills_all}


def _table_keys():
    """从 SKILL_PRESENTATION 读取当前登记键（只读正则；用于 selected 复核）。"""
    ts = os.path.join(REPO_ROOT, 'web-client', 'src', 'data-pvf', 'skillPresentation.ts')
    if not os.path.exists(ts):
        return []
    txt = open(ts, encoding='utf-8').read()
    return re.findall(r"^\s*'(\d+:\d+)':\s*\{", txt, re.M)


def selftest():
    """小夹具：验证 exact/prefix/contains/none 与特效/atk 规则。"""
    ms = [{'stem': 'upperslashafter', 'section': 'etc motion', 'raw': 'Animation/UpperSlashAfter.ani'},
          {'stem': 'tripleslash1', 'section': 'etc motion', 'raw': 'Animation/TripleSlash1.ani'},
          {'stem': 'foo', 'section': 'etc motion', 'raw': 'Animation/Foo.ani'}]
    r = match_motions('tripleslash', ms)
    assert r['certainty'] == 'fuzzy' and [c['rule'] for c in r['candidates']] == ['prefix'], r
    r = match_motions('foo', ms)
    assert r['certainty'] == 'exact' and r['candidates'][0]['rule'] == 'exact', r
    r = match_motions('nothing', ms)
    assert r['certainty'] == 'none' and r['candidates'] == [], r
    r = match_motions('upper', ms)  # 'upper' 是 'upperslashafter' 的前缀（较短者 5 >= 4）→ fuzzy prefix
    assert r['certainty'] == 'fuzzy' and r['candidates'][0]['rule'] == 'prefix', r
    r = match_motions('ab', [{ 'stem': 'abcd', 'section': 'etc motion', 'raw': '' }])
    assert r['certainty'] == 'none', '短于 4 的 stem 不产生 fuzzy 候选'
    fx = match_effects('vaneslash', ['character/swordman/effect/animation/vaneslash/upper.ani',
                                      'character/swordman/effect/animation/vaneslash/smash.ani',
                                      'character/swordman/effect/animation/vaneslash.ani'])
    assert fx['certainty'] == 'exact' and any(c['rule'] == 'exact' for c in fx['candidates']), fx
    fx2 = match_effects('foo', ['character/x/effect/animation/bar/one.ani'])
    assert fx2['certainty'] == 'none', fx2
    atk = match_atk('swing', ['character/mage/attackinfo/Swing.atk'])
    assert atk['certainty'] == 'exact' and atk['atk'].endswith('Swing.atk'), atk
    assert match_atk('swing', ['character/mage/attackinfo/SwingEx.atk'])['certainty'] == 'none'
    return True


def main():
    ap = argparse.ArgumentParser(description='t148 只读技能候选推导（PVF skill/.chr/effect/.atk）')
    ap.add_argument('--pvf', default=os.path.join(REPO_ROOT, 'game-files', 'ch12', 'Script.pvf'))
    ap.add_argument('--out', default=os.path.join(REPO_ROOT, 'docs', 'verify', 't148-candidates.json'))
    ap.add_argument('--selftest', action='store_true')
    args = ap.parse_args()
    if args.selftest:
        selftest()
        print('selftest ok')
        return 0
    res = derive(args.pvf)
    keys = _table_keys()
    by_key = {}
    for rec in res['skills']:
        by_key['%d:%d' % (rec['job'], rec['skillId'])] = rec
    selected = []
    for k in keys:
        rec = by_key.get(k) or {}
        selected.append({'key': k, 'motionRule': rec.get('motionRule'), 'motions': [c['stem'] for c in rec.get('motionCandidates', [])],
                         'fx': rec.get('fxCandidates', [])[:6], 'atk': rec.get('atk')})
    res['selected'] = selected
    res['generatedBy'] = 'web-client/tools/derive_skill_presentation.py'
    with open(args.out, 'w', encoding='utf-8') as f:
        json.dump(res, f, ensure_ascii=False, indent=1)
    t = res['counts']['total']
    print('skills', t['skills'], '| sklFiles', res['counts']['sklFilesInPvf'])
    print('motion exact/fuzzy/none =', t['motionExact'], t['motionFuzzy'], t['motionNone'])
    print('fx exact/fuzzy/none =', t['fxExact'], t['fxFuzzy'], t['fxNone'])
    print('atk exact/none =', t['atkExact'], t['atkNone'])
    print('selected table keys =', len(keys), '| missing in candidates:', [k for k in keys if k not in by_key])
    print('wrote', args.out)
    return 0


if __name__ == '__main__':
    sys.exit(main())
