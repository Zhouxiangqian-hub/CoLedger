"""Local financial skill adapters exposed to the plan agent as LLM tools.

Each skill is a local "SKILL.md + Python client" directory.  The agent runtime
only loads skills explicitly listed in PLAN_AGENT_SKILLS and exposes a narrow
query tool for each of them.
"""
from __future__ import annotations

import importlib.util
import os
from pathlib import Path
from typing import Any, Callable

MAX_TOOL_CHARS = int(os.getenv("PLAN_AGENT_SKILL_MAX_CHARS", "6000"))

SKILL_SPECS: dict[str, dict[str, Any]] = {
    "mx-data": {
        "label": "妙想金融数据",
        "tool_name": "query_market_data",
        "description": (
            "查询东方财富妙想金融数据：个股/ETF/基金/指数最新行情、估值、财务指标、"
            "资金流向、股东与公司信息等。输入一句具体的中文自然语言查询，例如"
            "“沪深300ETF 510300.SH 最新价 涨跌幅”“贵州茅台 市盈率 近三年净利润”。"
        ),
        "path_env": "MX_DATA_SKILL_DIR",
        "default_paths": ("~/.agents/skills/mx-data",),
        "module_file": "mx_data.py",
        "required_env": "MX_APIKEY",
        "query_description": "一句具体、范围适中的中文金融数据查询",
    },
    "mx-search": {
        "label": "妙想资讯搜索",
        "tool_name": "search_financial_news",
        "description": (
            "搜索东方财富妙想的金融资讯、研报、公告、政策与事件解读。适合查询"
            "“某类资产近期市场环境/政策/机构观点/风险事件”，输入中文自然语言问句。"
        ),
        "path_env": "MX_SEARCH_SKILL_DIR",
        "default_paths": ("~/.agents/skills/mx-search", "~/.config/opencode/skills/mx-search", "~/.claude/skills/mx-search"),
        "module_file": "mx_search.py",
        "required_env": "MX_APIKEY",
        "query_description": "一句具体的中文金融资讯搜索问句",
    },
}

_MODULES: dict[str, Any] = {}


def _skill_path(key: str) -> Path | None:
    spec = SKILL_SPECS[key]
    candidates: list[str] = []
    if os.getenv(spec["path_env"]):
        candidates.append(os.environ[spec["path_env"]])
    candidates.extend(spec["default_paths"])
    for candidate in candidates:
        p = Path(os.path.expanduser(candidate))
        if (p / spec["module_file"]).exists():
            return p
    return None


def _load_module(key: str):
    if key in _MODULES:
        return _MODULES[key]
    spec = SKILL_SPECS[key]
    path = _skill_path(key)
    if path is None:
        raise RuntimeError(f"{key} skill 未找到")
    module_file = path / spec["module_file"]
    module_name = f"_coledger_skill_{key.replace('-', '_')}"
    module_spec = importlib.util.spec_from_file_location(module_name, module_file)
    if module_spec is None or module_spec.loader is None:
        raise RuntimeError(f"{key} skill 无法加载")
    module = importlib.util.module_from_spec(module_spec)
    module_spec.loader.exec_module(module)
    _MODULES[key] = module
    return module


def configured_skill_keys() -> list[str]:
    raw = os.getenv("PLAN_AGENT_SKILLS", "mx-data,mx-search")
    keys = [x.strip().lower() for x in raw.split(",") if x.strip()]
    return [k for k in keys if k in SKILL_SPECS]


def skill_status(key: str) -> dict[str, Any]:
    spec = SKILL_SPECS[key]
    path = _skill_path(key)
    has_module = path is not None
    required = spec.get("required_env")
    has_env = bool(os.getenv(required)) if required else True
    if not has_module:
        reason = "本地 skill 未找到"
    elif not has_env:
        reason = f"缺少 {required}"
    else:
        reason = ""
    return {
        "key": key,
        "label": spec["label"],
        "tool": spec["tool_name"],
        "path": str(path) if path else "",
        "available": has_module and has_env,
        "reason": reason,
    }


def skills_status() -> dict[str, Any]:
    configured = configured_skill_keys()
    rows = [skill_status(k) for k in configured]
    return {
        "configured": configured,
        "skills": rows,
        "available": [r["key"] for r in rows if r["available"]],
    }


def openai_tools() -> list[dict[str, Any]]:
    tools: list[dict[str, Any]] = []
    for key in configured_skill_keys():
        info = skill_status(key)
        if not info["available"]:
            continue
        spec = SKILL_SPECS[key]
        tools.append({
            "type": "function",
            "function": {
                "name": spec["tool_name"],
                "description": spec["description"],
                "parameters": {
                    "type": "object",
                    "properties": {
                        "query": {"type": "string", "description": spec["query_description"]},
                    },
                    "required": ["query"],
                },
            },
        })
    return tools


def _clip(text: str, limit: int = MAX_TOOL_CHARS) -> str:
    text = str(text or "").strip()
    if len(text) <= limit:
        return text
    return text[:limit] + f"\n…（内容已截断，原始长度 {len(text)} 字符）"


def _query_mx_data(query: str) -> dict[str, Any]:
    module = _load_module("mx-data")
    mx_cls = getattr(module, "MXData")
    result = mx_cls().query(query)
    tables, conditions, total_rows, error = mx_cls.parse_result(result)
    if error:
        return {"ok": False, "error": _clip(error, 600)}
    lines: list[str] = []
    if conditions:
        lines.append("查询条件：")
        lines.extend(conditions[:4])
        lines.append("")
    lines.append(f"结果：{len(tables)} 个表，共 {total_rows} 行")
    for table in tables[:4]:
        rows = table.get("rows") or []
        fields = table.get("fieldnames") or []
        lines.append("")
        lines.append(f"【{table.get('sheet_name') or '结果'}】")
        if fields:
            lines.append(" | ".join(str(f) for f in fields))
            lines.append(" | ".join(["---"] * len(fields)))
            for row in rows[:10]:
                lines.append(" | ".join(str(row.get(f, "")) for f in fields))
            if len(rows) > 10:
                lines.append(f"…另有 {len(rows) - 10} 行")
    return {
        "ok": True,
        "content": _clip("\n".join(lines)),
        "tables": len(tables),
        "rows": total_rows,
    }


def _query_mx_search(query: str) -> dict[str, Any]:
    module = _load_module("mx-search")
    mx_cls = getattr(module, "MXSearch")
    result = mx_cls().search(query)
    if isinstance(result, dict) and result.get("status") not in (None, 0, "0"):
        return {"ok": False, "error": _clip(f"状态码 {result.get('status')}：{result.get('message', '')}", 600)}
    pretty = mx_cls.format_pretty(result)
    if not pretty or "未找到相关资讯" in pretty:
        return {"ok": True, "content": pretty or "未找到相关资讯"}
    return {"ok": True, "content": _clip(pretty)}


_EXECUTORS: dict[str, Callable[[str], dict[str, Any]]] = {
    "mx-data": _query_mx_data,
    "mx-search": _query_mx_search,
}


def execute_skill_tool(tool_name: str, query: str) -> dict[str, Any]:
    key = next((k for k, spec in SKILL_SPECS.items() if spec["tool_name"] == tool_name), None)
    if key is None:
        return {"ok": False, "error": f"未知工具：{tool_name}"}
    info = skill_status(key)
    if not info["available"]:
        return {"ok": False, "error": info["reason"] or "skill 不可用"}
    query = str(query or "").strip()
    if not query:
        return {"ok": False, "error": "query 不能为空"}
    if len(query) > 300:
        return {"ok": False, "error": "query 过长，请控制在 300 字以内"}
    try:
        return _EXECUTORS[key](query)
    except Exception as exc:  # noqa
        return {"ok": False, "error": _clip(str(exc), 600)}
