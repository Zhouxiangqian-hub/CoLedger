from datetime import date

from fastapi import APIRouter, Depends, HTTPException

from ..audit import log_audit
from ..constants import GOAL_COLORS
from ..deps import Ctx, get_ctx, require_perm
from ..finance import yuan_to_cents
from ..models import Goal, RebalanceTask
from ..plan_service import adopt_plan, generate_ai_plan, goal_calc, goal_color, plan_overview
from ..schemas import AdoptIn, GoalIn, GoalUpdate, TaskUpdate
from ..timeutil import utcnow

router = APIRouter(prefix="/api", tags=["plan"])


def _parse_goal_date(value: str) -> date:
    value = (value or "").strip()
    try:
        if len(value) == 7:
            y, m = value.split("-")
            return date(int(y), int(m), 1)
        return date.fromisoformat(value)
    except Exception:
        raise HTTPException(status_code=400, detail="目标日期格式应为 YYYY-MM 或 YYYY-MM-DD")


@router.get("/goals")
def list_goals(ctx: Ctx = Depends(get_ctx)):
    if not ctx.can("view_reports"):
        raise HTTPException(status_code=403, detail="当前身份不可查看目标")
    rows = ctx.db.query(Goal).filter(Goal.family_id == ctx.family_id).order_by(Goal.sort, Goal.id).all()
    return {"items": [goal_calc(g) for g in rows]}


@router.post("/goals")
def create_goal(body: GoalIn, ctx: Ctx = Depends(require_perm("manage_goals"))):
    target_date = _parse_goal_date(body.target_date)
    existing = ctx.db.query(Goal).filter(Goal.family_id == ctx.family_id).all()
    max_sort = max([g.sort or 0 for g in existing] or [0])
    color = body.color.upper() if body.color else ""
    if not color:
        used = {goal_color(g) for g in existing}
        color = next((c for c in GOAL_COLORS if c not in used), GOAL_COLORS[len(existing) % len(GOAL_COLORS)])
    g = Goal(family_id=ctx.family_id, name=body.name.strip(), target_cents=yuan_to_cents(body.target),
             saved_cents=yuan_to_cents(body.saved), target_date=target_date, monthly_cents=yuan_to_cents(body.monthly),
             rate=body.rate, color=color, sort=max_sort + 1)
    ctx.db.add(g)
    ctx.db.flush()
    log_audit(ctx, "goal.create", f"新建目标「{g.name}」：目标 ¥{g.target_cents / 100:,.0f}", "goal", g.id)
    ctx.db.commit()
    return {"ok": True, "item": goal_calc(g)}


@router.patch("/goals/{goal_id}")
def update_goal(goal_id: int, body: GoalUpdate, ctx: Ctx = Depends(require_perm("manage_goals"))):
    g = ctx.db.query(Goal).filter(Goal.id == goal_id, Goal.family_id == ctx.family_id).first()
    if not g:
        raise HTTPException(status_code=404, detail="目标不存在")
    data = body.model_dump(exclude_unset=True)
    if "name" in data and data["name"]:
        g.name = data["name"].strip()
    if "target" in data and data["target"] is not None:
        g.target_cents = yuan_to_cents(data["target"])
    if "saved" in data and data["saved"] is not None:
        g.saved_cents = yuan_to_cents(data["saved"])
    if "monthly" in data and data["monthly"] is not None:
        g.monthly_cents = yuan_to_cents(data["monthly"])
    if "rate" in data and data["rate"] is not None:
        g.rate = data["rate"]
    if "target_date" in data and data["target_date"]:
        g.target_date = _parse_goal_date(data["target_date"])
    if data.get("color"):
        g.color = data["color"].upper()
    log_audit(ctx, "goal.update", f"修改目标「{g.name}」", "goal", g.id)
    ctx.db.commit()
    return {"ok": True, "item": goal_calc(g)}


@router.delete("/goals/{goal_id}")
def delete_goal(goal_id: int, ctx: Ctx = Depends(require_perm("manage_goals"))):
    g = ctx.db.query(Goal).filter(Goal.id == goal_id, Goal.family_id == ctx.family_id).first()
    if not g:
        raise HTTPException(status_code=404, detail="目标不存在")
    log_audit(ctx, "goal.delete", f"删除目标「{g.name}」", "goal", g.id)
    ctx.db.delete(g)
    ctx.db.commit()
    return {"ok": True}


@router.get("/plan/overview")
def overview(ctx: Ctx = Depends(get_ctx)):
    if not ctx.can("view_reports"):
        raise HTTPException(status_code=403, detail="当前身份不可查看理财规划")
    return plan_overview(ctx)


@router.post("/plan/ai/generate")
def generate(ctx: Ctx = Depends(require_perm("adopt_ai"))):
    try:
        plan = generate_ai_plan(ctx)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    data = plan_overview(ctx)
    data["generated_plan_id"] = plan.id
    return data


@router.post("/plan/ai/{plan_id}/adopt")
def adopt(plan_id: int, body: AdoptIn, ctx: Ctx = Depends(require_perm("adopt_ai"))):
    try:
        result = adopt_plan(ctx, plan_id, body.variant_key)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    data = plan_overview(ctx)
    data["adopt_result"] = result
    return data


@router.patch("/rebalance-tasks/{task_id}")
def update_task(task_id: int, body: TaskUpdate, ctx: Ctx = Depends(require_perm("adopt_ai"))):
    t = ctx.db.query(RebalanceTask).filter(RebalanceTask.id == task_id, RebalanceTask.family_id == ctx.family_id).first()
    if not t:
        raise HTTPException(status_code=404, detail="调仓任务不存在")
    if body.status not in ("pending", "done", "cancelled"):
        raise HTTPException(status_code=400, detail="任务状态不合法")
    t.status = body.status
    t.completed_at = utcnow() if body.status == "done" else None
    log_audit(ctx, "rebalance.update", f"调仓任务 #{t.id} 状态更新为 {body.status}", "rebalance_task", t.id,
              {"status": body.status, "delta_cents": t.delta_cents})
    ctx.db.commit()
    return {"ok": True, "task": {"id": t.id, "status": t.status}}
