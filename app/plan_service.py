import json
from collections import defaultdict
from datetime import date, timedelta

from .constants import BUILTIN_CLASSES, GOAL_COLORS
from .finance import build_holdings, holding_market_cents, num, yuan_to_cents
from .models import Account, AiPlan, AssetClass, AuditLog, Goal, Holding, RebalanceTask
from .timeutil import utcnow

VARIANT_BASE = {
    "steady": {"name": "稳健再平衡", "buckets": {"equity": 45, "bond": 35, "cash": 10, "alt": 10},
               "tone": "把权益拉回目标附近，优先用新增资金补齐固收、现金与另类资产，降低单一行业暴露。"},
    "balanced": {"name": "平衡增配", "buckets": {"equity": 55, "bond": 30, "cash": 10, "alt": 5},
                 "tone": "保留成长性的同时，用后续月结余逐步补齐固收与现金，适合不想一次性卖出权益的人。"},
    "defensive": {"name": "保守防守", "buckets": {"equity": 30, "bond": 45, "cash": 15, "alt": 10},
                  "tone": "以现金流与目标确定性优先，显著降低权益仓位，适合目标临近或风险承受力下降时。"},
}


def goal_color(g: Goal) -> str:
    """目标颜色：优先取已保存颜色；旧数据按排序回退到候选色，保证每个目标颜色不同。"""
    saved = (g.color or "").strip()
    if saved:
        return saved.upper()
    return GOAL_COLORS[(max(1, int(g.sort or 1)) - 1) % len(GOAL_COLORS)]


def goal_calc(g: Goal, today: date | None = None) -> dict:
    today = today or date.today()
    target = g.target_cents
    saved = g.saved_cents or 0
    gap = max(0, target - saved)
    ty, tm = g.target_date.year, g.target_date.month
    months = max(0, (ty - today.year) * 12 + (tm - today.month))
    rate = max(0.0, num(g.rate)) / 100 / 12
    growth = pow(1 + rate, months)
    fv_saved = saved * growth
    remain = max(0.0, target - fv_saved)
    if remain <= 0:
        need = 0.0
    elif months <= 0:
        need = remain
    elif rate == 0:
        need = remain / months
    else:
        need = remain * rate / (growth - 1)
    need_cents = int(round(need))
    monthly = g.monthly_cents or 0
    if saved >= target:
        status, status_label = "done", "已完成"
    elif need_cents <= monthly * 1.02:
        status, status_label = "on", "在轨"
    else:
        status, status_label = "behind", "需加把劲"
    return {
        "id": g.id, "name": g.name, "target_cents": target, "saved_cents": saved,
        "target_date": g.target_date.isoformat(), "monthly_cents": monthly,
        "rate": num(g.rate), "gap_cents": gap, "months_left": months,
        "fv_saved_cents": int(round(fv_saved)), "needed_monthly_cents": need_cents,
        "progress_pct": round(min(100.0, saved / target * 100), 1) if target else 0.0,
        "status": status, "status_label": status_label, "color": goal_color(g),
    }


def goals_for(ctx) -> list:
    rows = ctx.db.query(Goal).filter(Goal.family_id == ctx.family_id).order_by(Goal.sort, Goal.id).all()
    today = date.today()
    return [goal_calc(g, today) for g in rows]


def _class_bucket(c: AssetClass) -> str:
    if c.builtin and c.key in ("equity", "bond", "cash", "alt"):
        return c.key
    er = num(c.expected_return)
    if er >= 6.0:
        return "equity"
    if er >= 3.5:
        return "bond"
    if er <= 2.0:
        return "cash"
    return "alt"


def _build_targets(classes, buckets):
    by_bucket = defaultdict(list)
    for c in classes:
        by_bucket[_class_bucket(c)].append(c)
    targets = {}
    for bucket, base_weight in buckets.items():
        members = by_bucket.get(bucket, [])
        if not members:
            continue
        builtin = [c for c in members if c.builtin]
        custom = [c for c in members if not c.builtin]
        if not custom:
            if builtin:
                targets[builtin[0].id] = float(base_weight)
            continue
        cust_share = base_weight * 0.4
        builtin_share = base_weight * 0.6 if builtin else 0.0
        if builtin:
            targets[builtin[0].id] = targets.get(builtin[0].id, 0.0) + builtin_share
        else:
            cust_share = base_weight
        if custom:
            tw = sum(num(c.target_weight) for c in custom)
            for c in custom:
                if tw > 0:
                    w = cust_share * num(c.target_weight) / tw
                else:
                    w = cust_share / len(custom)
                targets[c.id] = targets.get(c.id, 0.0) + w
    # 规范化到 100
    all_ids = [c.id for c in classes]
    for cid in all_ids:
        targets.setdefault(cid, 0.0)
    total = sum(targets.values())
    if total > 0:
        for cid in targets:
            targets[cid] = round(targets[cid] / total * 100, 2)
        diff = round(100.0 - sum(targets.values()), 2)
        if diff != 0 and all_ids:
            targets[all_ids[0]] = round(targets[all_ids[0]] + diff, 2)
    return targets


def _actual_by_class(ctx):
    classes = ctx.db.query(AssetClass).filter(AssetClass.family_id == ctx.family_id).order_by(AssetClass.sort, AssetClass.id).all()
    holdings = (ctx.db.query(Holding).join(Account, Account.id == Holding.account_id)
                .filter(Holding.family_id == ctx.family_id, Account.visibility=='shared', Account.include_in_networth.is_(True)).all())
    actual = defaultdict(int)
    for h in holdings:
        actual[h.asset_class_id] += holding_market_cents(h)
    investable = sum(actual.values())
    return classes, actual, investable


def _generate_variants(ctx, classes, actual, investable):
    goals = goals_for(ctx)
    variants = []
    for key, cfg in VARIANT_BASE.items():
        targets = _build_targets(classes, cfg["buckets"])
        target_rows = []
        exp_return = 0.0
        equity_weight = 0.0
        for c in classes:
            w = targets.get(c.id, 0.0)
            actual_c = actual.get(c.id, 0)
            target_c = int(round(investable * w / 100))
            delta = target_c - actual_c
            target_rows.append({
                "class_id": c.id, "name": c.name, "color": c.color, "builtin": bool(c.builtin),
                "weight": w, "target_cents": target_c, "actual_cents": actual_c,
                "actual_weight": round(actual_c / investable * 100, 2) if investable else 0.0,
                "delta_cents": delta, "action": "buy" if delta > 10000 else ("sell" if delta < -10000 else "hold"),
            })
            exp_return += w / 100 * num(c.expected_return)
            if _class_bucket(c) == "equity":
                equity_weight += w
        if equity_weight >= 60:
            risk_label = "进取"
        elif equity_weight >= 40:
            risk_label = "平衡"
        else:
            risk_label = "稳健"
        over = sorted(target_rows, key=lambda r: r["actual_weight"] - r["weight"], reverse=True)
        over_rows = [r for r in over if r["actual_weight"] - r["weight"] > 3]
        under_rows = sorted(target_rows, key=lambda r: r["actual_weight"] - r["weight"])
        under_rows = [r for r in under_rows if r["weight"] - r["actual_weight"] > 3]
        rationale = []
        rationale.append(f"当前组合权益类实际占比 {(actual.get(next((c.id for c in classes if c.builtin and c.key == 'equity'), -1), 0) / investable * 100) if investable else 0:.0f}%，目标为 {equity_weight:.0f}%。")
        if over_rows:
            rationale.append("需要降低：" + "、".join(f"{r['name']}（超配 {r['actual_weight'] - r['weight']:.1f}%）" for r in over_rows[:3]) + "。")
        if under_rows:
            rationale.append("优先补齐：" + "、".join(f"{r['name']}（低配 {r['weight'] - r['actual_weight']:.1f}%）" for r in under_rows[:3]) + "。")
        behind = [g for g in goals if g["status"] == "behind"]
        if behind:
            rationale.append(f"{len(behind)} 个目标当前落后，建议优先补足现金与固收仓位，避免在目标临近时被迫卖出权益。")
        else:
            rationale.append("现有目标整体在轨，可在风险预算内保持长期配置，不追涨杀跌。")
        rationale.append("所有交易均需人工确认；系统只生成调仓清单，不会自动下单。")
        variants.append({
            "key": key, "name": cfg["name"], "tone": cfg["tone"], "risk_label": risk_label,
            "expected_return": round(exp_return, 2), "equity_weight": round(equity_weight, 1),
            "targets": target_rows, "rationale": rationale,
        })
    return variants


def generate_ai_plan(ctx) -> AiPlan:
    classes, actual, investable = _actual_by_class(ctx)
    if investable <= 0:
        raise ValueError("当前没有可投资持仓，无法生成配置方案")
    variants = _generate_variants(ctx, classes, actual, investable)
    context = {
        "generated_at": utcnow().isoformat(),
        "investable_cents": investable,
        "actual_weights": {str(c.id): round(actual.get(c.id, 0) / investable * 100, 2) for c in classes},
        "classes": [{"id": c.id, "name": c.name, "expected_return": num(c.expected_return), "target_weight": num(c.target_weight)} for c in classes],
        "goals": goals_for(ctx),
    }
    ctx.db.query(AiPlan).filter(AiPlan.family_id == ctx.family_id, AiPlan.status == "generated").update({"status": "superseded"})
    plan = AiPlan(
        family_id=ctx.family_id, created_by=ctx.user.id, context_json=context,
        variants_json={"variants": variants}, selected_key="balanced", status="generated",
    )
    ctx.db.add(plan)
    ctx.db.flush()
    ctx.db.add(AuditLog(family_id=ctx.family_id, actor_id=ctx.user.id, actor_name=ctx.user.name, action="ai.generate",
                        target_type="ai_plan", target_id=str(plan.id), summary="生成 3 套 AI 配置方案（待人工确认）"))
    ctx.db.commit()
    return plan


def plan_dto(plan: AiPlan, color_map: dict | None = None) -> dict:
    variants = (plan.variants_json or {}).get("variants", [])
    if color_map:
        variants = [
            {**v, "targets": [{**t, "color": color_map.get(t.get("class_id"), t.get("color"))} for t in v.get("targets", [])]}
            for v in variants
        ]
    return {
        "id": plan.id, "status": plan.status, "selected_key": plan.selected_key,
        "created_at": plan.created_at.isoformat() if plan.created_at else None,
        "adopted_at": plan.adopted_at.isoformat() if plan.adopted_at else None,
        "variants": variants,
    }


def adopt_plan(ctx, plan_id: int, variant_key: str) -> dict:
    plan = ctx.db.query(AiPlan).filter(AiPlan.id == plan_id, AiPlan.family_id == ctx.family_id).first()
    if not plan:
        raise ValueError("方案不存在")
    if plan.status != 'generated':
        raise ValueError('方案已采纳或已过期，请重新生成后再确认')
    variants = (plan.variants_json or {}).get("variants", [])
    variant = next((v for v in variants if v["key"] == variant_key), None)
    if not variant:
        raise ValueError("方案版本不存在")
    classes, actual, investable = _actual_by_class(ctx)
    classes_by_id = {c.id: c for c in classes}
    if (set(classes_by_id) != {r['class_id'] for r in variant['targets']}
            or any(actual.get(r['class_id'],0) != r['actual_cents'] for r in variant['targets'])):
        raise ValueError('持仓市值或分类已有变化，请重新测算后再确认')
    for row in variant["targets"]:
        c = classes_by_id.get(row["class_id"])
        if c:
            c.target_weight = row["weight"]
    # 取消之前未完成的调仓任务，避免重复
    ctx.db.query(RebalanceTask).filter(RebalanceTask.family_id == ctx.family_id, RebalanceTask.status == "pending").update({"status": "cancelled"})
    due = date.today() + timedelta(days=30)
    tasks = []
    for row in variant["targets"]:
        c = classes_by_id.get(row["class_id"])
        if not c:
            continue
        target_c = int(round(investable * row["weight"] / 100))
        actual_c = actual.get(c.id, 0)
        delta = target_c - actual_c
        if abs(delta) < 10000:
            continue
        task = RebalanceTask(
            family_id=ctx.family_id, plan_id=plan.id, asset_class_id=c.id,
            action="buy" if delta > 0 else "sell", delta_cents=delta, status="pending", due_date=due,
        )
        ctx.db.add(task)
        tasks.append(task)
    plan.status = "adopted"
    plan.selected_key = variant_key
    plan.adopted_by = ctx.user.id
    plan.adopted_at = utcnow()
    ctx.db.add(AuditLog(family_id=ctx.family_id, actor_id=ctx.user.id, actor_name=ctx.user.name, action="ai.adopt",
                        target_type="ai_plan", target_id=str(plan.id), summary=f"采纳方案「{variant['name']}」并生成 {len(tasks)} 项调仓任务",
                        diff_json={"variant": variant_key, "targets": variant["targets"]}))
    ctx.db.commit()
    return {"plan_id": plan.id, "tasks_created": len(tasks)}


def tasks_for(ctx) -> list:
    db, fid = ctx.db, ctx.family_id
    classes = {c.id: c for c in db.query(AssetClass).filter(AssetClass.family_id == fid).all()}
    rows = db.query(RebalanceTask).filter(RebalanceTask.family_id == fid).order_by(RebalanceTask.id.desc()).limit(24).all()
    return [{
        "id": t.id, "plan_id": t.plan_id, "asset_class_id": t.asset_class_id,
        "class_name": classes.get(t.asset_class_id).name if classes.get(t.asset_class_id) else "未知类别",
        "class_color": classes.get(t.asset_class_id).color if classes.get(t.asset_class_id) else "#4C7DFF",
        "action": t.action, "delta_cents": t.delta_cents, "status": t.status,
        "due_date": t.due_date.isoformat() if t.due_date else None,
        "created_at": t.created_at.isoformat() if t.created_at else None,
        "completed_at": t.completed_at.isoformat() if t.completed_at else None,
    } for t in rows]


def plan_overview(ctx) -> dict:
    db, fid = ctx.db, ctx.family_id
    classes, actual, investable = _actual_by_class(ctx)
    rows = []
    actual_exp = 0.0
    target_exp = 0.0
    for c in classes:
        a = actual.get(c.id, 0)
        w = num(c.target_weight)
        tgt = int(round(investable * w / 100))
        rows.append({
            "id": c.id, "key": c.key, "name": c.name, "color": c.color, "builtin": bool(c.builtin),
            "expected_return": num(c.expected_return), "target_weight": w,
            "actual_cents": int(a), "actual_weight": round(a / investable * 100, 2) if investable else 0.0,
            "target_cents": tgt, "delta_cents": tgt - int(a),
        })
        if investable:
            actual_exp += a / investable * 100 * num(c.expected_return) / 100
            target_exp += w / 100 * num(c.expected_return)
    holdings = build_holdings(ctx, shared_portfolio=True)
    latest = db.query(AiPlan).filter(AiPlan.family_id == fid, AiPlan.status.in_(["generated", "adopted"])).order_by(AiPlan.id.desc()).first()
    latest_adopted = db.query(AiPlan).filter(AiPlan.family_id == fid, AiPlan.status == "adopted").order_by(AiPlan.id.desc()).first()
    latest_time = max((h["quote_time"] for h in holdings if not h['manual'] and h["quote_time"]), default="")
    return {
        "goals": goals_for(ctx), "classes": rows, "investable_cents": int(investable),
        "actual_expected_return": round(actual_exp, 2), "target_expected_return": round(target_exp, 2),
        "holdings": holdings, "latest_quote_time": latest_time,
        "ai_plan": plan_dto(latest, {c.id: c.color for c in classes}) if latest else None,
        "adopted_plan": plan_dto(latest_adopted, {c.id: c.color for c in classes}) if latest_adopted else None,
        "tasks": tasks_for(ctx),
    }
