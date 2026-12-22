"""OpenAI-compatible tool-calling agent for family allocation advice."""
from __future__ import annotations

import json
import os
import re
import time
from dataclasses import dataclass
from typing import Any

import httpx

from .financial_skills import (
    SKILL_SPECS, execute_skill_tool, openai_tools, skills_status,
)

VARIANT_KEYS = ("steady", "balanced", "defensive")
VARIANT_DEFAULT_NAMES = {
    "steady": "稳健再平衡",
    "balanced": "平衡增配",
    "defensive": "保守防守",
}


class PlanAgentError(RuntimeError):
    pass



def _sanitize_error(text: Any) -> str:
    s = str(text or "")
    s = re.sub(r"\b(?:ak|sk|org|proj)-[A-Za-z0-9_-]{4,}\b", "[redacted]", s, flags=re.I)
    s = re.sub(r"(?i)(bearer\s+)[A-Za-z0-9._-]{8,}", r"\1[redacted]", s)
    s = re.sub(r"\b[A-Za-z0-9_-]{32,}\b", "[redacted]", s)
    return s[:400]


def _env_bool(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() not in {"0", "false", "no", "off", ""}


def _env_int(name: str, default: int) -> int:
    try:
        return max(1, int(os.getenv(name, str(default))))
    except Exception:
        return default


def _env_float(name: str, default: float) -> float:
    try:
        return max(5.0, float(os.getenv(name, str(default))))
    except Exception:
        return default


@dataclass
class AgentSettings:
    base_url: str
    api_key: str
    model: str
    max_rounds: int = 3
    timeout: float = 90.0
    max_tokens: int = 12000
    fallback_rules: bool = True

    @property
    def configured(self) -> bool:
        return bool(self.api_key.strip() and self.model.strip() and self.base_url.strip())

    @property
    def chat_url(self) -> str:
        base = self.base_url.rstrip("/")
        return base if base.endswith("/chat/completions") else f"{base}/chat/completions"


def get_agent_settings() -> AgentSettings:
    base_url = (
        os.getenv("PLAN_AGENT_BASE_URL")
        or os.getenv("OPENAI_BASE_URL")
        or "https://api.openai.com/v1"
    ).strip()
    api_key = (
        os.getenv("PLAN_AGENT_API_KEY")
        or os.getenv("OPENAI_API_KEY")
        or ""
    ).strip()
    model = (
        os.getenv("PLAN_AGENT_MODEL")
        or os.getenv("OPENAI_MODEL")
        or ""
    ).strip()
    return AgentSettings(
        base_url=base_url,
        api_key=api_key,
        model=model,
        max_rounds=_env_int("PLAN_AGENT_MAX_ROUNDS", 3),
        timeout=_env_float("PLAN_AGENT_TIMEOUT_SECONDS", 90.0),
        max_tokens=_env_int("PLAN_AGENT_MAX_TOKENS", 12000),
        fallback_rules=_env_bool("PLAN_AGENT_FALLBACK_RULES", True),
    )


def agent_status() -> dict[str, Any]:
    settings = get_agent_settings()
    skills = skills_status()
    return {
        "configured": settings.configured,
        "ready": settings.configured,
        "model": settings.model if settings.configured else "",
        "fallback_rules": settings.fallback_rules,
        "configured_skills": skills["configured"],
        "available_skills": skills["available"],
        "skills": [{k: v for k, v in row.items() if k != "path"} for row in skills["skills"]],
    }


def chat_completion(settings: AgentSettings, messages: list[dict[str, Any]],
                    tools: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "model": settings.model,
        "messages": messages,
        "max_tokens": settings.max_tokens,
    }
    temperature = os.getenv("PLAN_AGENT_TEMPERATURE", "").strip()
    if temperature:
        try:
            payload["temperature"] = float(temperature)
        except ValueError:
            pass
    if tools:
        payload["tools"] = tools
        payload["tool_choice"] = "auto"
    headers = {
        "Authorization": f"Bearer {settings.api_key}",
        "Content-Type": "application/json",
    }
    try:
        response = httpx.post(settings.chat_url, headers=headers, json=payload, timeout=settings.timeout)
    except Exception as exc:  # noqa
        raise PlanAgentError(f"Agent 模型请求失败：{type(exc).__name__}: {_sanitize_error(exc)[:180]}") from exc
    if response.status_code >= 400:
        detail = response.text[:400]
        try:
            body = response.json()
            detail = str(body.get("error", body))[:400]
        except Exception:
            pass
        raise PlanAgentError(f"Agent 模型返回 {response.status_code}：{_sanitize_error(detail)}")
    try:
        body = response.json()
        message = (body.get("choices") or [{}])[0].get("message")
    except Exception as exc:  # noqa
        raise PlanAgentError(f"Agent 模型响应无法解析：{_sanitize_error(exc)[:160]}") from exc
    if not isinstance(message, dict):
        raise PlanAgentError("Agent 模型未返回有效消息")
    return message


def _clip(text: Any, limit: int) -> str:
    s = str(text or "").strip()
    return s if len(s) <= limit else s[:limit] + "…"


def _extract_json(text: str) -> dict[str, Any]:
    raw = str(text or "").strip()
    raw = re.sub(r"^```(?:json)?\s*", "", raw, flags=re.I)
    raw = re.sub(r"\s*```$", "", raw)
    try:
        parsed = json.loads(raw)
    except Exception:
        start, end = raw.find("{"), raw.rfind("}")
        if start < 0 or end <= start:
            raise PlanAgentError("Agent 未返回 JSON 方案")
        try:
            parsed = json.loads(raw[start:end + 1])
        except Exception as exc:  # noqa
            raise PlanAgentError(f"Agent JSON 解析失败：{str(exc)[:160]}") from exc
    if not isinstance(parsed, dict):
        raise PlanAgentError("Agent 返回的 JSON 不是对象")
    return parsed


def _system_prompt(snapshot: dict[str, Any], skills: dict[str, Any]) -> str:
    class_ids = [str(c["id"]) for c in snapshot.get("classes", [])]
    count = len(class_ids)
    shared_classes = "、".join(f"{c['id']}={c['name']}" for c in snapshot.get("classes", []))
    skill_lines = []
    for row in skills.get("skills", []):
        if row.get("available"):
            skill_lines.append(f"- {row['key']}（{row['label']}），工具名 {row['tool']}")
        else:
            skill_lines.append(f"- {row['key']}（{row['label']}）当前不可用：{row.get('reason', '未知原因')}")
    skills_text = "\n".join(skill_lines) or "- 当前未挂载金融 skill"
    return f"""你是一个审慎、专业的家庭资产配置分析 Agent。你的任务是分析用户当前的家庭资产、持仓、目标与配置偏离，给出三套可执行的目标配置建议。你不执行交易、不直接修改任何数据，只输出分析建议，最终由人工确认。

你必须遵守：
1. 只能依据 <portfolio_snapshot> 中的数据和金融 skill 工具返回的信息；不得编造最新行情、新闻、收益或宏观数据。数据缺失或工具失败时要明确说明。
2. 目标权重只能分配到给定的一级资产类别 id，不能新增或删除类别。三套方案 key 必须分别是 steady、balanced、defensive，每套必须覆盖全部 {count} 个类别（权重可以为 0），合计必须为 100。
3. 结合家庭目标进度、目标月供与落后情况、风险承受力、当前实际配置与目标偏离、持仓集中度、币种、持仓类型、预期收益等给出合理建议。不要给出具体个股买卖指令，只给资产类别层面的配置与调仓方向。
4. 可挂载的金融 skill 如下：
{skills_text}
   当可用且与判断相关时，至少调用一次 skill 获取有价值的最新信息（例如关键持仓的行情/估值/财务/资金，或相关市场环境/政策/研报）；控制查询范围，不要请求多年逐日等大表。工具失败时可换个更具体的问句重试一次，仍失败则在分析中注明局限。
5. 不要解释你的思维链，只给出简洁、可核验的分析结论。
6. 最终只输出一个合法 JSON 对象，不要 Markdown 代码块，不要前后缀。格式：
{{
  "analysis": "一段整体诊断，说明当前结构、偏离、目标匹配度、主要风险与配置思路",
  "recommended": "balanced",
  "variants": [
    {{
      "key": "steady",
      "name": "稳健再平衡",
      "risk_label": "稳健",
      "tone": "一句话说明这版方案适合什么情况",
      "rationale": ["理由1", "理由2", "理由3"],
      "weights": {{"类别id字符串": 数值, "...": 0}}
    }},
    {{"key": "balanced", "name": "平衡增配", "risk_label": "平衡", "tone": "...", "rationale": ["..."], "weights": {{}}}},
    {{"key": "defensive", "name": "保守防守", "risk_label": "稳健", "tone": "...", "rationale": ["..."], "weights": {{}}}}
  ],
  "risks": ["主要风险或不确定性1", "风险2"],
  "disclaimer": "本建议基于当前数据与模型分析，不构成投资承诺，需人工确认"
}}

当前一级类别 id：{shared_classes}。所有 weights 的键必须严格使用这些 id（字符串形式）：{", ".join(class_ids)}。"""


def _user_prompt(snapshot: dict[str, Any]) -> str:
    return (
        f"今天是 {snapshot.get('today', '')}。以下是家庭可投资资产与目标的完整快照。\n"
        "请先判断是否需要调用已挂载的金融 skill；如需要，使用工具获取最新增量信息，"
        "再综合快照给出三套目标配置方案。最终必须返回约定 JSON。\n\n"
        "<portfolio_snapshot>\n"
        + json.dumps(snapshot, ensure_ascii=False, indent=2)
        + "\n</portfolio_snapshot>"
    )


def _normalize_weights(weights: Any, class_ids: list[str]) -> dict[str, float]:
    if not isinstance(weights, dict):
        raise PlanAgentError("Agent 方案的 weights 不是对象")
    got = {str(k): v for k, v in weights.items()}
    missing = [cid for cid in class_ids if cid not in got]
    extra = [cid for cid in got if cid not in class_ids]
    if missing:
        raise PlanAgentError(f"Agent 方案缺少类别 id：{', '.join(missing)}")
    if extra:
        raise PlanAgentError(f"Agent 方案包含未知类别 id：{', '.join(extra)}")
    nums: dict[str, float] = {}
    for cid in class_ids:
        try:
            value = float(got[cid])
        except Exception:
            raise PlanAgentError(f"Agent 方案权重不是数字：{cid}")
        if value < 0 or value > 100:
            raise PlanAgentError(f"Agent 方案权重超出范围：{cid}={value}")
        nums[cid] = value
    total = sum(nums.values())
    if abs(total - 100.0) > 0.6:
        raise PlanAgentError(f"Agent 方案权重合计不是 100%（实际 {total:.2f}%）")
    scaled = {cid: round(v / total * 100, 2) for cid, v in nums.items()}
    diff = round(100.0 - sum(scaled.values()), 2)
    if diff and class_ids:
        scaled[class_ids[0]] = round(scaled[class_ids[0]] + diff, 2)
    return scaled


def _normalize_result(raw: dict[str, Any], snapshot: dict[str, Any], settings: AgentSettings,
                      evidence: list[dict[str, Any]], started_at: float) -> dict[str, Any]:
    class_ids = [str(c["id"]) for c in snapshot.get("classes", [])]
    variants_raw = raw.get("variants")
    if not isinstance(variants_raw, list):
        raise PlanAgentError("Agent 返回缺少 variants 列表")
    by_key: dict[str, dict[str, Any]] = {}
    for v in variants_raw:
        if isinstance(v, dict):
            key = str(v.get("key") or "").strip()
            if key in VARIANT_KEYS:
                by_key[key] = v
    missing = [k for k in VARIANT_KEYS if k not in by_key]
    if missing:
        raise PlanAgentError(f"Agent 返回缺少方案：{', '.join(missing)}")
    variants: list[dict[str, Any]] = []
    for key in VARIANT_KEYS:
        v = by_key[key]
        weights = _normalize_weights(v.get("weights"), class_ids)
        rationale = v.get("rationale")
        if isinstance(rationale, str):
            rationale = [rationale]
        if not isinstance(rationale, list):
            rationale = []
        rationale = [_clip(x, 360) for x in rationale if str(x or "").strip()][:6]
        if not rationale:
            rationale = ["基于当前家庭持仓与目标状态给出的配置建议。"]
        variants.append({
            "key": key,
            "name": _clip(v.get("name") or VARIANT_DEFAULT_NAMES[key], 40),
            "risk_label": _clip(v.get("risk_label") or "", 12),
            "tone": _clip(v.get("tone") or "", 220),
            "rationale": rationale,
            "weights": weights,
            "source": "agent",
        })
    recommended = str(raw.get("recommended") or "balanced").strip().lower()
    if recommended not in VARIANT_KEYS:
        recommended = "balanced"
    risks = raw.get("risks")
    if isinstance(risks, str):
        risks = [risks]
    if not isinstance(risks, list):
        risks = []
    risks = [_clip(x, 320) for x in risks if str(x or "").strip()][:8]
    skills_used: list[str] = []
    for item in evidence:
        if item.get("ok") and item.get("skill") and item["skill"] not in skills_used:
            skills_used.append(item["skill"])
    return {
        "analysis": _clip(raw.get("analysis") or "", 3000),
        "recommended": recommended,
        "variants": variants,
        "risks": risks,
        "disclaimer": _clip(raw.get("disclaimer") or "本建议基于当前数据与模型分析，不构成投资承诺，需人工确认。", 300),
        "model": settings.model,
        "skills_used": skills_used,
        "tool_calls": evidence,
        "elapsed_ms": int((time.monotonic() - started_at) * 1000),
    }


def run_plan_agent(snapshot: dict[str, Any], settings: AgentSettings | None = None) -> dict[str, Any]:
    settings = settings or get_agent_settings()
    if not settings.configured:
        raise PlanAgentError("Agent 未配置模型或 API Key")
    started_at = time.monotonic()
    skill_info = skills_status()
    tools = openai_tools()
    tool_keys = {spec["tool_name"]: key for key, spec in SKILL_SPECS.items()}
    messages: list[dict[str, Any]] = [
        {"role": "system", "content": _system_prompt(snapshot, skill_info)},
        {"role": "user", "content": _user_prompt(snapshot)},
    ]
    evidence: list[dict[str, Any]] = []
    skill_calls = 0
    max_skill_calls = 6
    final_content = ""

    for round_index in range(settings.max_rounds):
        message = chat_completion(settings, messages, tools=tools or None)
        tool_calls = message.get("tool_calls") or []
        content = message.get("content") or ""
        if not tool_calls:
            final_content = content
            if content.strip():
                try:
                    raw = _extract_json(content)
                    return _normalize_result(raw, snapshot, settings, evidence, started_at)
                except PlanAgentError as exc:
                    if round_index < settings.max_rounds - 1:
                        messages.append({"role": "assistant", "content": content})
                        messages.append({
                            "role": "user",
                            "content": f"上一次输出无法解析为约定 JSON（{exc}）。请只返回合法 JSON 对象，不要 Markdown 或解释。",
                        })
                        continue
                    raise
            if round_index < settings.max_rounds - 1:
                messages.append({"role": "assistant", "content": content})
                messages.append({"role": "user", "content": "请返回最终 JSON 配置方案。"})
                continue
            raise PlanAgentError("Agent 未返回方案内容")

        assistant_message: dict[str, Any] = {
            "role": "assistant",
            "content": content,
            "tool_calls": tool_calls,
        }
        if message.get("reasoning_content"):
            assistant_message["reasoning_content"] = message["reasoning_content"]
        messages.append(assistant_message)

        for call in tool_calls:
            if skill_calls >= max_skill_calls:
                result = {"ok": False, "error": "本次分析已达到工具调用上限，请基于已有结果直接输出最终 JSON。"}
                call_id = call.get("id") or f"call_{round_index}_{skill_calls}"
                name = ((call.get("function") or {}).get("name") or "")
                messages.append({"role": "tool", "tool_call_id": call_id, "name": name,
                                 "content": json.dumps(result, ensure_ascii=False)})
                continue
            call_id = call.get("id") or f"call_{round_index}_{skill_calls}"
            fn = call.get("function") or {}
            tool_name = str(fn.get("name") or "")
            try:
                args = json.loads(fn.get("arguments") or "{}")
            except Exception:
                args = {}
            query = str(args.get("query") or "")
            skill_key = tool_keys.get(tool_name, "")
            if not skill_key:
                result = {"ok": False, "error": f"未知工具：{tool_name}"}
            elif not query.strip():
                result = {"ok": False, "error": "query 不能为空"}
            else:
                skill_calls += 1
                result = execute_skill_tool(tool_name, query)
            summary = result.get("content") if result.get("ok") else result.get("error", "")
            evidence.append({
                "skill": skill_key,
                "label": SKILL_SPECS.get(skill_key, {}).get("label", ""),
                "tool": tool_name,
                "query": _clip(query, 240),
                "ok": bool(result.get("ok")),
                "summary": _clip(summary, 700),
                "elapsed_ms": 0,
            })
            messages.append({
                "role": "tool", "tool_call_id": call_id, "name": tool_name,
                "content": json.dumps(result, ensure_ascii=False),
            })

    messages.append({
        "role": "user",
        "content": "已达到工具调用轮次上限。请停止调用工具，基于已有信息直接输出最终约定 JSON。",
    })
    message = chat_completion(settings, messages, tools=None)
    final_content = message.get("content") or ""
    raw = _extract_json(final_content)
    return _normalize_result(raw, snapshot, settings, evidence, started_at)
