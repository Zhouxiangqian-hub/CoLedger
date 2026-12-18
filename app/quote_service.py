import os
import re
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor

from .config import MX_DATA_SKILL_DIR, QUOTE_CACHE_TTL

SOURCE = "妙想（东方财富）"
_instruments = {
    "510300.SH": ("沪深300ETF", "510300", "stock"),
    "513100.SH": ("纳指100ETF", "513100", "stock"),
    "600519.SH": ("贵州茅台", "600519", "stock"),
    "00700.HK": ("腾讯控股", "00700", "stock"),
    "518880.SH": ("黄金ETF", "518880", "stock"),
    "005827.OF": ("易方达蓝筹精选", "005827", "fund"),
    "003095.OF": ("中欧医疗健康A", "003095", "fund"),
    "217022.OF": ("招商产业债券A", "217022", "fund"),
}
_cache: dict = {}
_cache_lock = threading.Lock()
_mx_cls = None
_mx_loaded = False


def _mx():
    global _mx_cls, _mx_loaded
    if _mx_loaded:
        return _mx_cls
    _mx_loaded = True
    try:
        if MX_DATA_SKILL_DIR not in sys.path:
            sys.path.insert(0, MX_DATA_SKILL_DIR)
        from mx_data import MXData  # type: ignore
        _mx_cls = MXData
    except Exception as exc:  # noqa
        print("[quotes] 无法加载 mx-data skill:", exc)
        _mx_cls = None
    return _mx_cls


def normalize_code(code: str) -> str:
    c = str(code or "").strip().upper()
    if c in _instruments:
        return c
    for k in _instruments:
        if k.split(".")[0] == c:
            return k
    return c


def _num(v):
    if v is None:
        return None
    m = re.search(r"-?\d+(?:\.\d+)?", str(v).replace(",", ""))
    return float(m.group()) if m else None


def _dto_list(result):
    if not isinstance(result, dict):
        return []
    d = result.get("data")
    if not isinstance(d, dict):
        return []
    inner = d.get("data")
    if not isinstance(inner, dict):
        return []
    sr = inner.get("searchDataResultDTO")
    if not isinstance(sr, dict):
        return []
    return sr.get("dataTableDTOList") or []


def _fetch_stock(code, name, num):
    mx = _mx()()
    result = mx.query(f"{name} {num} 最新价 涨跌幅 昨收价")
    price = pct = prev = None
    stamp = ""
    for dto in _dto_list(result):
        if not isinstance(dto, dict) or dto.get("dataTypeEnum") != "HQ":
            continue
        nm = dto.get("nameMap") or {}
        tb = dto.get("table") or {}
        for h in tb.get("headName") or []:
            if re.search(r"\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}", str(h)):
                stamp = str(h)
        for k, vals in tb.items():
            if k == "headName" or not isinstance(vals, list) or not vals:
                continue
            label = str(nm.get(k, ""))
            v = _num(vals[0])
            if v is None:
                continue
            if "最新价" in label:
                price = v
            elif "涨跌幅" in label:
                pct = v
            elif "昨收" in label:
                prev = v
    if pct is None and price is not None and prev:
        pct = round((price / prev - 1) * 100, 3)
    if prev is None and price is not None and pct is not None:
        prev = round(price / (1 + pct / 100), 4)
    if price is None and pct is None:
        raise RuntimeError("未解析到行情字段")
    return {
        "price": price, "prevClose": prev, "pct": pct,
        "time": stamp or time.strftime("%Y-%m-%d %H:%M"),
        "kind": "realtime", "name": name,
    }


def _fetch_fund(code, name, num):
    mx = _mx()()
    result = mx.query(f"{name} {num} 最新净值")
    price = prev = pct = None
    stamp = ""
    for dto in _dto_list(result):
        if not isinstance(dto, dict):
            continue
        nm = dto.get("nameMap") or {}
        tb = dto.get("table") or {}
        heads = tb.get("headName") or []
        for k, vals in tb.items():
            if k == "headName" or not isinstance(vals, list) or not vals:
                continue
            label = str(nm.get(k, ""))
            if "单位净值" in label or "最新净值" in label:
                nums = [_num(x) for x in vals if _num(x) is not None]
                if nums:
                    price = nums[0]
                if len(nums) > 1:
                    prev = nums[1]
                if heads:
                    stamp = re.sub(r"\(.*?\)", "", str(heads[0])).strip()
            elif "日增长率" in label and vals:
                v = _num(vals[0])
                if v is not None:
                    pct = v
    if pct is None and price is not None and prev:
        pct = round((price / prev - 1) * 100, 3)
    if price is None:
        raise RuntimeError("未解析到基金净值")
    return {
        "price": price, "prevClose": prev, "pct": pct,
        "time": stamp or time.strftime("%Y-%m-%d"),
        "kind": "nav", "name": name,
    }


def _load_one(code):
    code = normalize_code(code)
    now = time.time()
    with _cache_lock:
        hit = _cache.get(code)
        if hit and now - hit[0] < QUOTE_CACHE_TTL:
            return code, hit[1]
    info = _instruments.get(code)
    if info:
        name, num, typ = info
    elif code.endswith(".OF"):
        name, num, typ = code, code.split(".")[0], "fund"
    else:
        name, num, typ = code, code.split(".")[0], "stock"
    last_err = None
    quote = None
    for attempt in range(3):
        try:
            quote = _fetch_fund(code, name, num) if typ == "fund" else _fetch_stock(code, name, num)
            break
        except Exception as e:  # noqa
            last_err = e
            time.sleep(0.4 + attempt * 0.5)
    if quote is None:
        raise RuntimeError(str(last_err) if last_err else "行情获取失败")
    with _cache_lock:
        _cache[code] = (now, quote)
    return code, quote


def provider_status() -> dict:
    try:
        import importlib.util
        has_skill = importlib.util.find_spec("mx_data") is not None or os.path.exists(os.path.join(MX_DATA_SKILL_DIR, "mx_data.py"))
    except Exception:
        has_skill = False
    return {"source": SOURCE, "hasApiKey": bool(os.getenv("MX_APIKEY")), "hasSkill": bool(has_skill), "skill_dir": MX_DATA_SKILL_DIR}


def fetch_quotes(codes) -> dict:
    codes = [normalize_code(c) for c in (codes or []) if c]
    codes = list(dict.fromkeys(codes))
    if not os.getenv("MX_APIKEY"):
        return {"ok": False, "source": SOURCE, "error": "未设置 MX_APIKEY，无法获取实时行情", "quotes": {}, "errors": [{"code": "*", "error": "缺少 MX_APIKEY"}]}
    if _mx() is None:
        return {"ok": False, "source": SOURCE, "error": "mx-data skill 未加载", "quotes": {}, "errors": [{"code": "*", "error": "skill 未加载"}]}
    quotes, errors = {}, []
    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = {pool.submit(_load_one, c): c for c in codes}
        for fut, c in futures.items():
            try:
                code, q = fut.result()
                quotes[code] = q
            except Exception as e:  # noqa
                errors.append({"code": c, "error": str(e)[:200]})
    times = [q.get("time") or "" for q in quotes.values()]
    return {
        "ok": bool(quotes) or not errors, "source": SOURCE,
        "time": max(times) if times else "", "quotes": quotes, "errors": errors,
    }
