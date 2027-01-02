"""CP949 文本 PVF 脚本（.chr / .atk / .mob / .skl 等）的通用解析器。

A12 客户端 Script.pvf 内除 `.ani` 外，上述四类均为文本键值脚本，不是二进制：
    [key] value            —— 行内键值（kv）
    [key]                  —— 块（section）开始，闭合为 [/key]；
                               若全文件不存在 [/key]（如 chr 的 [initial value]、[growtype N]、
                               skl 的 [icon]、[explain]），则块在遇到下一个纯 [xxx] 块行时自动结束。
    // 注释                 —— 行尾或整行注释
    `...`                  —— 枚举值包裹（如 `[physic]`）
    <table::key>           —— 本地化字符串引用（table 号 :: key）

解析结果保留原始顺序与行号，逐行无损（每个非空行的内容都可以在 items / raw / loose 中找到）。
"""
from __future__ import annotations

import re
from typing import Any, Dict, List, Optional, Tuple

_TAG_RE = re.compile(r"^\[([^\]]+)\]\s*(.*)$")
_CLOSE_RE = re.compile(r"^\[/([^\]]+)\]\s*$")
_REF_RE = re.compile(r"<(\d+)::([^>]+)>")
_ENUM_RE = re.compile(r"`([^`]*)`")
_NUM_RE = re.compile(r"^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$")

DEFAULT_ENCODING = "cp949"


def decode_pvf_text(raw: bytes, encoding: str = DEFAULT_ENCODING) -> Tuple[str, int]:
    """按 codec 解码，返回 (文本, 无法解码的替换字符数)。"""
    text = raw.decode(encoding, "replace")
    return text, text.count("\ufffd")


def split_comment(line: str) -> Tuple[str, str]:
    """拆分行内注释。返回 (内容, 注释)。注释不含开头的 //。"""
    i = line.find("//")
    if i < 0:
        return line.strip(), ""
    return line[:i].strip(), line[i + 2 :].strip()


def _scan_lines(text: str) -> List[Tuple[int, str, str]]:
    lines: List[Tuple[int, str, str]] = []
    for lineno, raw in enumerate(text.splitlines(), 1):
        content, comment = split_comment(raw)
        if not content:
            continue
        lines.append((lineno, content, comment))
    return lines


def parse_text_script(text: str) -> Dict[str, Any]:
    """解析为有序节点树（kv / sec），并保证行级无损。"""
    scanned = _scan_lines(text)
    has_close = set()
    for _lineno, content, _comment in scanned:
        m = _CLOSE_RE.match(content)
        if m:
            has_close.add(m.group(1).strip().lower())

    root: Dict[str, Any] = {"items": [], "loose": [], "orphanCloses": []}
    stack: List[Dict[str, Any]] = [root]

    for lineno, content, comment in scanned:
        m = _CLOSE_RE.match(content)
        if m:
            name = m.group(1).strip().lower()
            idx = -1
            for i in range(len(stack) - 1, 0, -1):
                if stack[i]["k"] == name:
                    idx = i
                    break
            if idx < 0:
                # 没有对应的打开块：记录为孤立闭合，不中断解析
                stack[-1].setdefault("orphanCloses", []).append({"line": lineno, "text": content})
            else:
                # 关闭该块及其上所有未闭合的子块
                del stack[idx:]
            continue

        m = _TAG_RE.match(content)
        if m:
            key = m.group(1).strip().lower()
            rest = m.group(2).strip()
            if rest:
                item: Dict[str, Any] = {"t": "kv", "k": key, "v": rest, "line": lineno}
                if comment:
                    item["c"] = comment
                stack[-1]["items"].append(item)
            else:
                # 纯 [key] 块行：先关闭自动结束（无 [/key]）的栈顶块
                while len(stack) > 1 and not stack[-1]["closed"]:
                    stack.pop()
                sec: Dict[str, Any] = {
                    "t": "sec",
                    "k": key,
                    "closed": key in has_close,
                    "line": lineno,
                    "raw": [],
                    "items": [],
                }
                if comment:
                    sec["c"] = comment
                stack[-1]["items"].append(sec)
                stack.append(sec)
            continue

        rec: Dict[str, Any] = {"line": lineno, "text": content}
        if comment:
            rec["c"] = comment
        if len(stack) > 1:
            stack[-1]["raw"].append(rec)
        else:
            root["loose"].append(rec)

    result: Dict[str, Any] = {"items": root["items"], "loose": root["loose"]}
    if root.get("orphanCloses"):
        result["orphanCloses"] = root["orphanCloses"]
    return result


def walk_items(items: List[Dict[str, Any]]):
    """深度优先遍历所有节点（含嵌套 sec 的 items）。"""
    for it in items:
        yield it
        if it.get("t") == "sec":
            yield from walk_items(it.get("items", []))


def top_kv(items: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """只取顶层 kv 节点。"""
    return [it for it in items if it.get("t") == "kv"]


def top_sections(items: List[Dict[str, Any]], key: Optional[str] = None) -> List[Dict[str, Any]]:
    secs = [it for it in items if it.get("t") == "sec"]
    if key is not None:
        secs = [s for s in secs if s["k"] == key]
    return secs


def kv_map(items: List[Dict[str, Any]], lower_key: bool = True) -> Dict[str, List[str]]:
    """把 kv 节点按 key 聚合为按出现顺序排列的值列表。"""
    out: Dict[str, List[str]] = {}
    for it in top_kv(items):
        k = it["k"].lower() if lower_key else it["k"]
        out.setdefault(k, []).append(it["v"])
    return out


def first_kv(items: List[Dict[str, Any]], key: str) -> Optional[str]:
    k = key.lower()
    for it in top_kv(items):
        if it["k"] == k:
            return it["v"]
    return None


def parse_number(token: str) -> Any:
    """数字 token 转 int/float，失败则返回原字符串。"""
    t = token.strip()
    if _NUM_RE.match(t):
        if any(c in t for c in ".eE"):
            try:
                return float(t)
            except ValueError:
                return t
        try:
            return int(t)
        except ValueError:
            return t
    return t


def parse_numbers(text: str) -> List[Any]:
    """按空白切分并转换数字（保留非数字 token 原样，便于诊断异常行）。"""
    return [parse_number(tok) for tok in text.split() if tok]


def extract_refs(text: str) -> List[str]:
    """提取 <table::key> 引用，返回 ["table::key", ...]。"""
    return [f"{m.group(1)}::{m.group(2)}" for m in _REF_RE.finditer(text)]


def extract_enums(text: str) -> List[str]:
    """提取反引号包裹的枚举（去掉外层 ` 与 `[ ]`）。"""
    out: List[str] = []
    for m in _ENUM_RE.finditer(text):
        v = m.group(1).strip()
        if v.startswith("[") and v.endswith("]"):
            v = v[1:-1].strip()
        out.append(v)
    return out


def extract_paths(text: str) -> List[str]:
    """提取反引号包裹的路径（以 .ani/.atk/.img 等结尾），保留原始大小写。"""
    out: List[str] = []
    for m in _ENUM_RE.finditer(text):
        v = m.group(1).strip()
        if re.search(r"\.(ani|atk|img|dgn|map|obj|til|tile)$", v, re.I):
            out.append(v)
    return out


def raw_texts(sec: Dict[str, Any]) -> List[str]:
    """sec 的 raw 行纯内容列表（含行内注释原文，去首尾空白）。"""
    return [r["text"] for r in sec.get("raw", [])]


def raw_clean(sec: Dict[str, Any]) -> List[str]:
    """sec 的 raw 行去注释后的内容列表。"""
    out: List[str] = []
    for r in sec.get("raw", []):
        content, _ = split_comment(r["text"])
        if content:
            out.append(content)
    return out
