"""Stage 1 Asset Pipeline: Extract chunked WebP sprite atlases, PVF physics/ani metadata,
WAV SFX, and OGG BGM from DNF 2011 CN A12 into web-client/public/assets/.

Never dumps the full 2.5 GB client into static files — exports small, SHA-256 hashed
streaming chunks listed in manifest.json for lazy loading + OPFS caching.
"""
from __future__ import annotations
import hashlib
import json
import pathlib
import re
import shutil
import sys
from typing import Dict, List, Optional, Tuple
from PIL import Image

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from pvf_reader import PvfReader
from npk_reader import list_npk_entries, read_npk_entry, parse_img_v2, decode_img_frame
from ani_parser import parse_ani

A12_ROOT = pathlib.Path(r"D:\DNF\国服\A12")
OUT_ROOT = HERE.parent / "public" / "assets"
PACKS_DIR = OUT_ROOT / "packs"


def sha256_file(p: pathlib.Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def parse_chr_physics(text: str) -> Dict:
    stats: Dict[str, object] = {}
    want = {
        "[move speed]": "moveSpeed",
        "[attack speed]": "attackSpeed",
        "[cast speed]": "castSpeed",
        "[hit recovery]": "hitRecovery",
        "[jump power]": "jumpPower",
        "[jump speed]": "jumpSpeed",
        "[weight]": "weight",
        "[hp max]": "hpMax",
        "[mp max]": "mpMax",
    }
    in_init = False
    for raw in text.splitlines():
        line = raw.split("//", 1)[0].strip()
        if not line:
            continue
        low = line.lower()
        if low.startswith("[initial value]"):
            in_init = True
            continue
        if low.startswith("[growtype"):
            in_init = False
            continue
        if low.startswith("[width]") and "width" not in stats:
            parts = line[7:].strip().split()
            if len(parts) >= 2:
                stats["width"] = int(float(parts[0]))
                stats["depth"] = int(float(parts[1]))
            continue
        if in_init:
            for tag, key in want.items():
                if low.startswith(tag) and key not in stats:
                    val = line[len(tag) :].strip().split()[0]
                    stats[key] = float(val)
    return stats


def parse_atk(text: str) -> Dict:
    out: Dict[str, object] = {
        "damageBonus": 0,
        "attackType": "physic",
        "reaction": "damage",
        "pushAside": 30,
        "liftUp": 0,
        "direction": "hit horizon",
        "hitStop": 60,
    }
    for raw in text.splitlines():
        line = raw.split("//", 1)[0].strip()
        low = line.lower()
        if low.startswith("[damage bonus]"):
            out["damageBonus"] = int(float(line[14:].strip().split()[0]))
        elif low.startswith("[attack type]"):
            m = re.search(r"\[([^\]]+)\]", line[13:])
            if m:
                out["attackType"] = m.group(1)
        elif low.startswith("[damage reaction]"):
            m = re.search(r"\[([^\]]+)\]", line[17:])
            if m:
                out["reaction"] = m.group(1)
        elif low.startswith("[push aside]"):
            out["pushAside"] = float(line[12:].strip().split()[0])
        elif low.startswith("[lift up]"):
            out["liftUp"] = float(line[9:].strip().split()[0])
        elif low.startswith("[attack direction]"):
            m = re.search(r"\[([^\]]+)\]", line[18:])
            if m:
                out["direction"] = m.group(1)
        elif low.startswith("[hit delay]") or low.startswith("[hitstop]"):
            toks = re.findall(r"-?\d+(?:\.\d+)?", line)
            if toks:
                out["hitStop"] = int(float(toks[0]))
    return out


class AtlasPacker:
    """Simple shelf packer outputting RGBA atlas PNG/WebP + frame rect/anchor JSON."""

    def __init__(self, max_width: int = 2048, pad: int = 2):
        self.max_width = max_width
        self.pad = pad
        self.items: List[Tuple[str, Image.Image, int, int, int, int]] = []

    def add(self, key: str, img: Image.Image, key_x: int, key_y: int, cw: int, ch: int) -> None:
        self.items.append((key, img, key_x, key_y, cw, ch))

    def pack(self, out_webp: pathlib.Path, out_json: pathlib.Path, quality: int = 88) -> Dict:
        # Sort tallest first for dense shelves
        sorted_items = sorted(self.items, key=lambda it: -it[1].height)
        x = self.pad
        y = self.pad
        row_h = 0
        placed = []
        atlas_w = 0
        for key, img, kx, ky, cw, ch in sorted_items:
            w, h = img.size
            if x + w + self.pad > self.max_width and x > self.pad:
                x = self.pad
                y += row_h + self.pad
                row_h = 0
            placed.append((key, img, x, y, w, h, kx, ky, cw, ch))
            x += w + self.pad
            if x > atlas_w:
                atlas_w = x
            if h > row_h:
                row_h = h
        atlas_h = y + row_h + self.pad
        # Round up to multiple of 4 (nice for GPU / WebP)
        atlas_w = max(4, (atlas_w + 3) & ~3)
        atlas_h = max(4, (atlas_h + 3) & ~3)

        canvas = Image.new("RGBA", (atlas_w, atlas_h), (0, 0, 0, 0))
        frames_meta: Dict[str, Dict] = {}
        for key, img, px, py, w, h, kx, ky, cw, ch in placed:
            canvas.paste(img, (px, py))
            frames_meta[key] = {
                "x": px,
                "y": py,
                "w": w,
                "h": h,
                "kx": kx,
                "ky": ky,
                "cw": cw,
                "ch": ch,
            }
        out_webp.parent.mkdir(parents=True, exist_ok=True)
        canvas.save(out_webp, "WEBP", quality=quality, method=4)
        meta = {
            "image": out_webp.name,
            "width": atlas_w,
            "height": atlas_h,
            "count": len(frames_meta),
            "frames": frames_meta,
        }
        out_json.write_text(json.dumps(meta, separators=(",", ":")), encoding="utf-8")
        return meta


def find_img_blob(npk_path: pathlib.Path, want_substr: str) -> Optional[Tuple[str, bytes]]:
    if not npk_path.exists():
        return None
    for e in list_npk_entries(npk_path):
        if want_substr in e.name:
            return e.name, read_npk_entry(e)
    return None


def add_img_frames(packer: AtlasPacker, prefix: str, npk_path: pathlib.Path, img_substr: str, indices: List[int]) -> int:
    found = find_img_blob(npk_path, img_substr)
    if not found:
        print(f"  [warn] missing {img_substr} in {npk_path.name}")
        return 0
    _name, blob = found
    _ver, frames, _db = parse_img_v2(blob)
    added = 0
    for idx in sorted(set(indices)):
        res = decode_img_frame(blob, frames, idx)
        if not res:
            continue
        im, fm = res
        packer.add(f"{prefix}:{idx}", im, fm.key_x, fm.key_y, fm.canvas_w, fm.canvas_h)
        added += 1
    return added


def main() -> None:
    if PACKS_DIR.exists():
        shutil.rmtree(PACKS_DIR)
    PACKS_DIR.mkdir(parents=True, exist_ok=True)

    print("1) Extracting core PVF physics + .ani + .atk (Swordman, Gunner, Goblin, NPCs) ...")
    sm_anim_names = ["stay", "move", "dash", "jump", "attack1", "attack2", "attack3", "damage1", "down"]
    gn_anim_names = ["stay", "move", "dash", "jump", "attack1", "attack2", "damage1", "down"]
    gob_anim_names = ["stay", "move", "attack1", "damage1", "down"]

    sm_anims: Dict[str, Dict] = {}
    gn_anims: Dict[str, Dict] = {}
    gob_anims: Dict[str, Dict] = {}
    npc_anims: Dict[str, Dict] = {}
    sm_used_sprites = set()
    gn_used_sprites = set()
    gob_used_sprites = set()
    seria_sprites = set()
    linus_sprites = set()

    with PvfReader(A12_ROOT / "Script.pvf") as pvf:
        sm_chr = parse_chr_physics(pvf.read_bytes("character/swordman/swordman.chr").decode("cp949", "replace"))
        gn_chr = parse_chr_physics(pvf.read_bytes("character/gunner/gunner.chr").decode("cp949", "replace"))
        sm_atks = {
            "attack1": parse_atk(pvf.read_bytes("character/swordman/attackinfo/attack1.atk").decode("cp949", "replace")),
            "attack2": parse_atk(pvf.read_bytes("character/swordman/attackinfo/attack2.atk").decode("cp949", "replace")),
            "attack3": parse_atk(pvf.read_bytes("character/swordman/attackinfo/attack3.atk").decode("cp949", "replace")),
        }
        for nm in sm_anim_names:
            raw = pvf.read_bytes(f"character/swordman/animation/{nm}.ani")
            a = parse_ani(nm, raw)
            sm_anims[nm] = a.to_dict()
            for f in a.frames:
                sm_used_sprites.add(f.sprite_index)

        for nm in gn_anim_names:
            raw = pvf.read_bytes(f"character/gunner/animation/{nm}.ani")
            a = parse_ani(nm, raw)
            gn_anims[nm] = a.to_dict()
            for f in a.frames:
                gn_used_sprites.add(f.sprite_index)

        for nm in gob_anim_names:
            raw = pvf.read_bytes(f"monster/goblin/animation_goblin/{nm}.ani")
            a = parse_ani(nm, raw)
            gob_anims[nm] = a.to_dict()
            for f in a.frames:
                gob_used_sprites.add(f.sprite_index)

        for npc_key, ani_path, target_set in [
            ("seria", "npc/animation/npc_se.ani", seria_sprites),
            ("linus", "npc/animation/linus.ani", linus_sprites),
        ]:
            if ani_path in pvf.entries:
                try:
                    a = parse_ani(npc_key, pvf.read_bytes(ani_path))
                    npc_anims[npc_key] = a.to_dict()
                    for f in a.frames:
                        target_set.add(f.sprite_index)
                except Exception as ex:
                    print(f"  [warn] {ani_path}: {ex}")

    core_data = {
        "schema": 2,
        "source": "DNF 2011 CN A12 Script.pvf",
        "tickHz": 60,
        "tickMs": 1000 / 60,
        "swordman": {
            "physics": sm_chr,
            "attacks": sm_atks,
            "animations": sm_anims,
        },
        "gunner": {
            "physics": gn_chr,
            "animations": gn_anims,
        },
        "npcs": npc_anims,
        "goblin": {
            "hpMax": 1200,
            "width": 36,
            "depth": 12,
            "weight": 55000.0,
            "hitRecovery": 250.0,
            "animations": gob_anims,
        },
    }
    core_path = PACKS_DIR / "core.json"
    core_path.write_text(json.dumps(core_data, separators=(",", ":")), encoding="utf-8")
    print(f"   core.json: {core_path.stat().st_size:,} bytes | sm={len(sm_used_sprites)}, gn={len(gn_used_sprites)}, gob={len(gob_used_sprites)}, seria={len(seria_sprites)}, linus={len(linus_sprites)}")

    ip2 = A12_ROOT / "ImagePacks2"

    print("2) Packing Swordman layered WebP atlas ...")
    sm_idx_list = sorted(sm_used_sprites)
    sm_packer = AtlasPacker(max_width=2048, pad=2)
    sm_layers = [
        ("body", ip2 / "sprite_character_swordman_equipment_avatar_skin.NPK", "sm_body0000.img"),
        ("coat", ip2 / "sprite_character_swordman_equipment_avatar_coat.NPK", "sm_coat0000a.img"),
        ("pants", ip2 / "sprite_character_swordman_equipment_avatar_pants.NPK", "sm_pants0000a.img"),
        ("hair", ip2 / "sprite_character_swordman_equipment_avatar_hair.NPK", "sm_hair0000a.img"),
        ("shoes", ip2 / "sprite_character_swordman_equipment_avatar_shoes.NPK", "sm_shoes0000a.img"),
        ("weapon", ip2 / "sprite_character_swordman_equipment_weapon_katana.NPK", "katana0000b.img"),
    ]
    for lname, npk, sub in sm_layers:
        n = add_img_frames(sm_packer, lname, npk, sub, sm_idx_list)
        if n == 0 and lname == "weapon":
            n = add_img_frames(sm_packer, lname, ip2 / "sprite_character_swordman_equipment_weapon_lswd.NPK", "lswd0000b.img", sm_idx_list)
        print(f"   sm {lname:<7}: {n} frames")
    sm_meta = sm_packer.pack(PACKS_DIR / "swordman_atlas.webp", PACKS_DIR / "swordman_atlas.json", quality=88)
    print(f"   swordman_atlas.webp: {(PACKS_DIR/'swordman_atlas.webp').stat().st_size:,} bytes ({sm_meta['width']}x{sm_meta['height']})")

    print("3) Packing Male Gunner layered WebP atlas ...")
    gn_idx_list = sorted(gn_used_sprites)
    gn_packer = AtlasPacker(max_width=2048, pad=2)
    gn_layers = [
        ("body", ip2 / "sprite_character_gunner_equipment_avatar_skin.NPK", "gn_body0000.img"),
        ("coat", ip2 / "sprite_character_gunner_equipment_avatar_coat.NPK", "gn_coat0000a.img"),
        ("pants", ip2 / "sprite_character_gunner_equipment_avatar_pants.NPK", "gn_pants0000a.img"),
        ("hair", ip2 / "sprite_character_gunner_equipment_avatar_hair.NPK", "gn_hair0000a.img"),
        ("shoes", ip2 / "sprite_character_gunner_equipment_avatar_shoes.NPK", "gn_shoes0000a.img"),
        ("weapon", ip2 / "sprite_character_gunner_equipment_weapon_hcan.NPK", "hcan0000b.img"),
    ]
    for lname, npk, sub in gn_layers:
        n = add_img_frames(gn_packer, lname, npk, sub, gn_idx_list)
        print(f"   gn {lname:<7}: {n} frames")
    gn_meta = gn_packer.pack(PACKS_DIR / "gunner_atlas.webp", PACKS_DIR / "gunner_atlas.json", quality=86)
    print(f"   gunner_atlas.webp: {(PACKS_DIR/'gunner_atlas.webp').stat().st_size:,} bytes ({gn_meta['width']}x{gn_meta['height']})")

    print("4) Packing Goblin WebP atlas ...")
    gob_packer = AtlasPacker(max_width=1024, pad=2)
    n_gob = add_img_frames(gob_packer, "goblin", ip2 / "sprite_monster_goblin.NPK", "body1.img", sorted(gob_used_sprites))
    gob_meta = gob_packer.pack(PACKS_DIR / "goblin_atlas.webp", PACKS_DIR / "goblin_atlas.json", quality=88)
    print(f"   goblin: {n_gob} frames | {(PACKS_DIR/'goblin_atlas.webp').stat().st_size:,} bytes ({gob_meta['width']}x{gob_meta['height']})")

    print("5) Packing Town NPCs (Seria + Linus) WebP atlas ...")
    npc_packer = AtlasPacker(max_width=1024, pad=2)
    npc_npk = ip2 / "sprite_map_npc.NPK"
    n_se = add_img_frames(npc_packer, "seria", npc_npk, "npc_se.img", sorted(seria_sprites) or list(range(8)))
    n_li = add_img_frames(npc_packer, "linus", npc_npk, "linus.img", sorted(linus_sprites) or list(range(8)))
    npc_meta = npc_packer.pack(PACKS_DIR / "npc_town_atlas.webp", PACKS_DIR / "npc_town_atlas.json", quality=88)
    print(f"   npc_town: seria={n_se}, linus={n_li} | {(PACKS_DIR/'npc_town_atlas.webp').stat().st_size:,} bytes ({npc_meta['width']}x{npc_meta['height']})")

    print("6) Packing Seria's Room WebP atlas ...")
    base_map_npk = ip2 / "sprite_map.NPK"
    seria_packer = AtlasPacker(max_width=2048, pad=2)
    for img_name in ["gate.img", "gateback.img", "gatedoor.img", "gatepillar.img", "gatepillarlight.img", "gatelight.img", "gatelight1.img", "gateoutlight.img", "gatestorage.img"]:
        add_img_frames(seria_packer, img_name[:-4], base_map_npk, img_name, [0])
    seria_meta = seria_packer.pack(PACKS_DIR / "map_seria_atlas.webp", PACKS_DIR / "map_seria_atlas.json", quality=86)
    print(f"   map_seria: {seria_meta['count']} sprites | {(PACKS_DIR/'map_seria_atlas.webp').stat().st_size:,} bytes ({seria_meta['width']}x{seria_meta['height']})")

    print("7) Packing Elvengard & Lorien WebP atlas ...")
    elv_packer = AtlasPacker(max_width=2048, pad=2)
    for img_name in [
        "00far0.img", "00mid0.img", "00tile.img",
        "01far1.img", "01mid1.img", "01tile00.img", "01tile01.img", "01tile02.img", "01tile03.img",
        "elvenbgate.img", "elvensgate.img", "elvenrdg.img", "elvenldg.img", "elvenrtw.img", "elvenltw.img",
        "elvenpath.img", "elvengardobject00.img", "elvengardobject01.img", "elvengardobject02.img",
        "elvengardobject03.img", "elvengardobject04.img",
    ]:
        add_img_frames(elv_packer, img_name[:-4], base_map_npk, img_name, [0])
    pg_npk = ip2 / "sprite_map_pathgate.NPK"
    for img_name in ["granflorissidedoor01.img", "granflorissidegate01.img", "granflorisupgate01.img", "granflorisdowngate01.img", "granfloristree01.img", "granfloristree02.img"]:
        add_img_frames(elv_packer, img_name[:-4], pg_npk, img_name, [0])
    elv_meta = elv_packer.pack(PACKS_DIR / "map_elvengard_atlas.webp", PACKS_DIR / "map_elvengard_atlas.json", quality=84)
    print(f"   map_elvengard: {elv_meta['count']} sprites | {(PACKS_DIR/'map_elvengard_atlas.webp').stat().st_size:,} bytes ({elv_meta['width']}x{elv_meta['height']})")

    print("8) Packing Hendon Myre scene WebP atlas ...")
    map_packer = AtlasPacker(max_width=2048, pad=2)
    map_npk = ip2 / "sprite_map_hendonmyre.NPK"
    for tile_name in ["hmtile.img", "hmtileex.img", "hmwall.img", "hmmid01.img", "brtile01.img", "brtile02.img", "brtile03.img", "brtile04.img", "brwall00.img", "barrels.img", "bridge.img", "basilica01.img"]:
        add_img_frames(map_packer, tile_name[:-4], map_npk, tile_name, [0])
    for e in list_npk_entries(map_npk):
        bn = pathlib.Path(e.name).stem
        if any(k in bn for k in ("far", "bg", "sky", "tree", "house", "lamp", "flag")):
            blob = read_npk_entry(e)
            _v, frms, _db = parse_img_v2(blob)
            res = decode_img_frame(blob, frms, 0)
            if res:
                im, fm = res
                map_packer.add(f"{bn}:0", im, fm.key_x, fm.key_y, fm.canvas_w, fm.canvas_h)
    map_meta = map_packer.pack(PACKS_DIR / "map_hendon_atlas.webp", PACKS_DIR / "map_hendon_atlas.json", quality=86)
    print(f"   map_hendon: {map_meta['count']} sprites | {(PACKS_DIR/'map_hendon_atlas.webp').stat().st_size:,} bytes ({map_meta['width']}x{map_meta['height']})")

    print("9) Extracting real SFX (.wav) & BGM (.ogg) ...")
    sfx_dir = PACKS_DIR / "sfx"
    bgm_dir = PACKS_DIR / "bgm"
    sfx_dir.mkdir(parents=True, exist_ok=True)
    bgm_dir.mkdir(parents=True, exist_ok=True)

    want_sfx = [
        (A12_ROOT / "SoundPacks" / "sounds_char_swordman.npk", ["sm_atk_01.wav", "sm_atk_02.wav", "sm_atk_03.wav", "sm_jump.wav", "sm_dmg_01.wav"]),
        (A12_ROOT / "SoundPacks" / "sounds_char_swordman_weapon.npk", ["kata_01.wav", "kata_02.wav", "kata_03.wav", "kata_hit_01.wav", "kata_hit_02.wav"]),
    ]
    sfx_files = []
    for npk, names in want_sfx:
        wset = set(names)
        for e in list_npk_entries(npk):
            bn = pathlib.Path(e.name).name.lower()
            if bn in wset:
                out = sfx_dir / bn
                out.write_bytes(read_npk_entry(e))
                sfx_files.append(f"packs/sfx/{bn}")
    print(f"   SFX extracted: {len(sfx_files)} files")

    bgm_list = [
        ("bgm_select", "characterSelectStage_new.ogg"),
        ("bgm_seria", "gate_new.ogg"),
        ("bgm_elvengard", "forest_town.ogg"),
        ("bgm_lorien", "forest01_new.ogg"),
        ("bgm_hendon", "hendonmyre.ogg"),
    ]
    bgm_packs = []
    for pid, fn in bgm_list:
        src = A12_ROOT / "Music" / fn
        if src.exists():
            dst = bgm_dir / fn
            shutil.copy2(src, dst)
            print(f"   BGM copied: {fn} ({dst.stat().st_size:,} bytes)")
            bgm_packs.append((pid, f"packs/bgm/{fn}"))

    def file_entry(rel: str) -> Dict:
        fp = OUT_ROOT / rel
        return {"path": rel, "size": fp.stat().st_size, "sha256": sha256_file(fp)}

    packs = [
        {"id": "core", "priority": 0, "preload": True, "files": [file_entry("packs/core.json")]},
        {"id": "swordman", "priority": 1, "preload": True, "files": [file_entry("packs/swordman_atlas.webp"), file_entry("packs/swordman_atlas.json")]},
        {"id": "goblin", "priority": 2, "preload": True, "files": [file_entry("packs/goblin_atlas.webp"), file_entry("packs/goblin_atlas.json")]},
        {"id": "npc_town", "priority": 3, "preload": True, "files": [file_entry("packs/npc_town_atlas.webp"), file_entry("packs/npc_town_atlas.json")]},
        {"id": "map_seria", "priority": 4, "preload": True, "files": [file_entry("packs/map_seria_atlas.webp"), file_entry("packs/map_seria_atlas.json")]},
        {"id": "gunner", "priority": 5, "preload": False, "files": [file_entry("packs/gunner_atlas.webp"), file_entry("packs/gunner_atlas.json")]},
        {"id": "map_elvengard", "priority": 6, "preload": False, "files": [file_entry("packs/map_elvengard_atlas.webp"), file_entry("packs/map_elvengard_atlas.json")]},
        {"id": "map_hendon", "priority": 7, "preload": False, "files": [file_entry("packs/map_hendon_atlas.webp"), file_entry("packs/map_hendon_atlas.json")]},
        {"id": "sfx_swordman", "priority": 8, "preload": False, "files": [file_entry(r) for r in sorted(sfx_files)]},
    ]
    for i, (pid, rel) in enumerate(bgm_packs):
        packs.append({"id": pid, "priority": 10 + i, "preload": False, "files": [file_entry(rel)]})

    total_bytes = sum(f["size"] for p in packs for f in p["files"])
    preload_bytes = sum(f["size"] for p in packs if p["preload"] for f in p["files"])
    manifest = {
        "schema": 2,
        "version": "a12-web-playable-1",
        "source": "DNF 2011 CN A12",
        "totalBytes": total_bytes,
        "preloadBytes": preload_bytes,
        "packs": packs,
    }
    (OUT_ROOT / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"\nDONE! Total packs size: {total_bytes/1048576:.2f} MB (initial preload: {preload_bytes/1048576:.2f} MB)")


if __name__ == "__main__":
    main()
