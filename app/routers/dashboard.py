from datetime import date

from fastapi import APIRouter, Depends, HTTPException

from ..config import APP_NAME, APP_VERSION, FX_LABELS, FX_RATES
from ..categories import catalog, ensure_family_categories
from ..constants import (
    ACCOUNT_TYPES, ASSET_GROUP_LABELS, CLASS_LIBRARY, CURRENCY_COLORS, CURRENCY_LABELS, MEMBER_COLORS,
    GOAL_COLORS, HOLDING_TYPES, ROLE_DESCRIPTIONS, ROLE_LABELS,
    SAMPLE_BILL, TRANSACTION_TYPES, permissions_for,
)
from ..dashboard_service import dashboard_view
from ..deps import Ctx, get_ctx
from ..finance import member_map

router = APIRouter(prefix="/api", tags=["dashboard"])


@router.get("/dashboard")
def dashboard(ctx: Ctx = Depends(get_ctx)):
    if not ctx.can("view_reports"):
        raise HTTPException(status_code=403, detail="当前身份不可查看家庭资产大盘")
    data = dashboard_view(ctx)
    members = member_map(ctx.db, ctx.family_id) if ctx.can('view_ledger') else []
    data["members"] = [
        {k:v for k,v in m.items() if k!='email'} if ctx.role not in ('owner','admin') else m
        for m in members
    ]
    data["permissions"] = permissions_for(ctx.role)
    return data


@router.get("/meta")
def meta(ctx: Ctx = Depends(get_ctx)):
    if ensure_family_categories(ctx.db, ctx.family_id):
        ctx.db.commit()
    return {
        "app": {"name": APP_NAME, "version": APP_VERSION},
        "today": date.today().isoformat(),
        "current_month": date.today().strftime("%Y-%m"),
        "expense_cats": catalog(ctx.db, ctx.family_id, "expense"),
        "income_cats": catalog(ctx.db, ctx.family_id, "income"),
        "transaction_types": TRANSACTION_TYPES,
        "account_types": ACCOUNT_TYPES,
        "asset_group_labels": ASSET_GROUP_LABELS,
        "holding_types": HOLDING_TYPES,
        "class_library": CLASS_LIBRARY,
        "member_colors": MEMBER_COLORS,
        "roles": [{"key": k, "label": v, "description": ROLE_DESCRIPTIONS[k]} for k, v in ROLE_LABELS.items()],
        "currencies": [{"code": k, "label": CURRENCY_LABELS[k], "color": CURRENCY_COLORS[k], "fx": FX_RATES[k]} for k in FX_RATES],
        "fx_labels": FX_LABELS,
        "goal_colors": GOAL_COLORS,
        "sample_bill": SAMPLE_BILL,
        "permissions": permissions_for(ctx.role),
    }
