from datetime import date

from fastapi import APIRouter, Depends, HTTPException

from ..audit import log_audit
from ..config import FX_RATES
from ..constants import (
    ACCOUNT_TYPE_MAP, HOLDING_TYPE_MAP, HOLDING_TYPES, CLASS_LIBRARY,
)
from ..deps import Ctx, get_ctx, require_perm
from ..finance import (
    account_group, account_hidden_from, account_visible_to, asset_overview, build_holdings,
    compute_account_values, fx_rate, holding_market_cents, member_map, num, pivot_view, visible_accounts, yuan_to_cents,
)
from ..models import Account, AiPlan, AssetClass, AssetSubclass, Holding, Membership, Quote, RebalanceTask
from ..quote_service import fetch_quotes, normalize_code, provider_status
from ..schemas import AccountIn, AccountUpdate, ClassCreate, ClassUpdate, HoldingIn, HoldingUpdate, TargetsIn

router = APIRouter(prefix="/api", tags=["assets"])


def _owner_name(ctx, user_id):
    from ..models import User
    u = ctx.db.get(User, user_id)
    return u.name if u else "-"


def _account_dto(ctx, row, owner_names):
    a = row["account"]
    return {
        "id": a.id, "name": a.name, "type": a.type,
        "type_label": ACCOUNT_TYPE_MAP.get(a.type, {}).get("label", a.type),
        "group": row["group"], "institution": a.institution or "", "currency": a.currency or "CNY",
        "opening_balance_cents": a.opening_balance_cents, "value_cents": row["value_cents"],
        "opening_balance_display_cents": int(round(a.opening_balance_cents * fx_rate(a.currency))),
        "visibility": a.visibility, "owner_user_id": a.owner_user_id,
        "owner_name": owner_names.get(a.owner_user_id, "-"),
        "include_in_networth": bool(a.include_in_networth), "note": a.note or "",
        "created_at": a.created_at.isoformat() if a.created_at else None,
    }


@router.get("/accounts")
def list_accounts(ctx: Ctx = Depends(get_ctx)):
    owner_names = {m["id"]: m["name"] for m in member_map(ctx.db, ctx.family_id)}
    all_rows = compute_account_values(ctx, include_all=True)
    items = [_account_dto(ctx,r,owner_names) for r in all_rows if account_visible_to(r['account'],ctx)]
    hidden = [r for r in all_rows if ctx.can('view_reports') and r['account'].include_in_networth and r['group']!='liability' and account_hidden_from(r['account'],ctx)]
    return {
        "items": items,
        "hidden_private": {"value_cents": int(sum(r["value_cents"] for r in hidden if r["group"] != "liability"))},
    }


def _validate_account_body(ctx, data: dict, existing: Account | None = None):
    name = data.get("name", existing.name if existing else "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="账户名称不能为空")
    typ = data.get("type", existing.type if existing else "bank")
    if typ not in ACCOUNT_TYPE_MAP:
        raise HTTPException(status_code=400, detail="账户类型不合法")
    visibility = data.get("visibility", existing.visibility if existing else "shared")
    if visibility not in ("shared", "private"):
        raise HTTPException(status_code=400, detail="可见性不合法")
    currency = data.get("currency", existing.currency if existing else "CNY")
    if currency not in FX_RATES:
        raise HTTPException(status_code=400, detail="币种仅支持 CNY / HKD / USD")
    owner_id = data.get("owner_user_id", existing.owner_user_id if existing else ctx.user.id) or ctx.user.id
    member_ids = [m["id"] for m in member_map(ctx.db, ctx.family_id)]
    if owner_id not in member_ids:
        raise HTTPException(status_code=400, detail="账户归属人不在当前家庭")
    opening = data.get("opening_balance")
    if opening is not None:
        opening_cents = yuan_to_cents(opening)
    elif existing:
        opening_cents = existing.opening_balance_cents
    else:
        opening_cents = 0
    if typ == "liability" and opening_cents < 0:
        raise HTTPException(status_code=400, detail="负债余额请输入正数")
    include = data.get("include_in_networth", existing.include_in_networth if existing else True)
    return {
        "name": name, "type": typ, "institution": (data.get("institution", existing.institution if existing else "") or "")[:80],
        "currency": currency, "opening_balance_cents": opening_cents, "visibility": visibility,
        "owner_user_id": owner_id, "include_in_networth": bool(include),
        "note": (data.get("note", existing.note if existing else "") or "")[:160],
    }


@router.post("/accounts")
def create_account(body: AccountIn, ctx: Ctx = Depends(require_perm("manage_accounts"))):
    vals = _validate_account_body(ctx, body.model_dump())
    max_sort = max([a.sort or 0 for a in ctx.db.query(Account).filter(Account.family_id == ctx.family_id).all()] or [0])
    acc = Account(family_id=ctx.family_id, sort=max_sort + 1, **vals)
    ctx.db.add(acc)
    ctx.db.flush()
    log_audit(ctx, "account.create", f"新建账户「{acc.name}」", "account", acc.id, {"type": acc.type, "visibility": acc.visibility})
    ctx.db.commit()
    ctx.db.refresh(acc)
    return {"ok": True, "id": acc.id}


@router.patch("/accounts/{account_id}")
def update_account(account_id: int, body: AccountUpdate, ctx: Ctx = Depends(require_perm("manage_accounts"))):
    acc = ctx.db.query(Account).filter(Account.id == account_id, Account.family_id == ctx.family_id).first()
    if not acc:
        raise HTTPException(status_code=404, detail="账户不存在")
    if account_hidden_from(acc, ctx):
        raise HTTPException(status_code=404, detail="账户不存在")
    changes=body.model_dump(exclude_unset=True)
    if changes.get('currency') and changes['currency']!=acc.currency:
        from ..models import Transaction
        used=ctx.db.query(Transaction).filter((Transaction.account_id==acc.id)|(Transaction.to_account_id==acc.id)).count()
        used+=ctx.db.query(Holding).filter(Holding.account_id==acc.id).count()
        if used: raise HTTPException(400,'账户已有流水或持仓，不能更改币种；请新建账户并迁移记录。')
    vals = _validate_account_body(ctx, changes, existing=acc)
    new_type = vals["type"]
    if new_type != "investment":
        has_holdings = ctx.db.query(Holding).filter(Holding.account_id == acc.id).count() > 0
        if has_holdings:
            raise HTTPException(status_code=400, detail="该账户下仍有持仓，不能改为非投资账户")
    for k, v in vals.items():
        setattr(acc, k, v)
    log_audit(ctx, "account.update", f"修改账户「{acc.name}」", "account", acc.id, {"type": acc.type, "visibility": acc.visibility})
    ctx.db.commit()
    return {"ok": True, "id": acc.id}


@router.delete("/accounts/{account_id}")
def delete_account(account_id: int, ctx: Ctx = Depends(require_perm("manage_accounts"))):
    acc = ctx.db.query(Account).filter(Account.id == account_id, Account.family_id == ctx.family_id).first()
    if not acc:
        raise HTTPException(status_code=404, detail="账户不存在")
    if account_hidden_from(acc, ctx):
        raise HTTPException(status_code=404, detail="账户不存在")
    from ..models import Transaction
    tx_count = ctx.db.query(Transaction).filter(
        (Transaction.account_id == acc.id) | (Transaction.to_account_id == acc.id)
    ).count()
    h_count = ctx.db.query(Holding).filter(Holding.account_id == acc.id).count()
    if tx_count or h_count:
        raise HTTPException(status_code=400, detail=f"该账户下还有 {tx_count} 笔流水、{h_count} 个持仓，请先清理后再删除")
    log_audit(ctx, "account.delete", f"删除账户「{acc.name}」", "account", acc.id)
    ctx.db.delete(acc)
    ctx.db.commit()
    return {"ok": True}


# ---------------- 持仓 ----------------

def _normalize_code(code: str) -> str:
    c = (code or "").strip().upper()
    if c and not c.startswith("_"):
        c = normalize_code(c)
    return c


def _validate_holding(ctx, data: dict, existing: Holding | None = None):
    name = (data.get("name", existing.name if existing else "") or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="持仓名称不能为空")
    account_id = data.get("account_id", existing.account_id if existing else None)
    acc = ctx.db.query(Account).filter(Account.id == account_id, Account.family_id == ctx.family_id).first()
    if not acc:
        raise HTTPException(status_code=404, detail="投资账户不存在")
    if account_group(acc) != "investment":
        raise HTTPException(status_code=400, detail="持仓只能挂在投资账户下")
    if account_hidden_from(acc, ctx):
        raise HTTPException(status_code=404, detail="投资账户不存在")
    class_id = data.get("asset_class_id", existing.asset_class_id if existing else None)
    cls = ctx.db.query(AssetClass).filter(AssetClass.id == class_id, AssetClass.family_id == ctx.family_id).first()
    if not cls:
        raise HTTPException(status_code=400, detail="资产类别不存在")
    typ = data.get("type", existing.type if existing else "fund")
    if typ not in HOLDING_TYPE_MAP:
        raise HTTPException(status_code=400, detail="持仓类型不合法")
    currency = data.get("currency", existing.currency if existing else "CNY")
    if currency not in FX_RATES:
        raise HTTPException(status_code=400, detail="币种仅支持 CNY / HKD / USD")
    def f(key, default=0.0):
        v = data.get(key, getattr(existing, key) if existing else default)
        return float(v) if v is not None else default
    qty = f("quantity")
    avg = f("avg_cost")
    price = f("latest_price")
    if qty < 0 or avg < 0 or price < 0:
        raise HTTPException(status_code=400, detail="数量、成本与价格不能为负")
    manual = bool(data.get("manual", existing.manual if existing else (not bool(data.get("code", existing.code if existing else "")))))
    code = _normalize_code(data.get("code", existing.code if existing else ""))
    prev_close = data.get("prev_close", existing.prev_close if existing else None)
    pct = data.get("pct_change", existing.pct_change if existing else None)
    return {
        "name": name[:100], "code": code, "type": typ, "account_id": account_id, "asset_class_id": class_id,
        "quantity": qty, "avg_cost": avg, "latest_price": price, "currency": currency,
        "industry": (data.get("industry", existing.industry if existing else "") or "")[:40],
        "manual": manual, "prev_close": float(prev_close) if prev_close is not None else None,
        "pct_change": float(pct) if pct is not None else None,
    }


@router.get("/holdings")
def list_holdings(ctx: Ctx = Depends(require_perm('view_reports'))):
    items = build_holdings(ctx, include_zero=True)
    latest = max((h["quote_time"] for h in items if not h['manual'] and h["quote_time"]), default="")
    return {
        "items": items, "latest_quote_time": latest,
        "quote_provider": provider_status(),
        "manual_count": sum(1 for h in items if h["manual"]),
    }


@router.post("/holdings")
def create_holding(body: HoldingIn, ctx: Ctx = Depends(require_perm("manage_holdings"))):
    vals = _validate_holding(ctx, body.model_dump())
    if vals["manual"]:
        vals["quote_kind"] = "manual"
        vals["quote_source"] = "手动估值"
        vals["quote_time"] = date.today().isoformat()
    else:
        q = ctx.db.get(Quote, vals["code"]) if vals["code"] else None
        if q and q.price is not None and not vals["latest_price"]:
            vals["latest_price"] = float(q.price)
            vals["prev_close"] = float(q.prev_close) if q.prev_close is not None else vals["prev_close"]
            vals["pct_change"] = float(q.pct) if q.pct is not None else vals["pct_change"]
        vals["quote_kind"] = "snapshot"
        vals["quote_source"] = "妙想（东方财富）"
        vals["quote_time"] = q.quote_time if q else ""
    max_sort = max([h.sort or 0 for h in ctx.db.query(Holding).filter(Holding.family_id == ctx.family_id).all()] or [0])
    h = Holding(family_id=ctx.family_id, sort=max_sort + 1, **vals)
    ctx.db.add(h)
    ctx.db.flush()
    log_audit(ctx, "holding.create", f"新增持仓「{h.name}」", "holding", h.id, {"code": h.code, "asset_class_id": h.asset_class_id})
    ctx.db.commit()
    return {"ok": True, "id": h.id}


@router.patch("/holdings/{holding_id}")
def update_holding(holding_id: int, body: HoldingUpdate, ctx: Ctx = Depends(require_perm("manage_holdings"))):
    h = ctx.db.query(Holding).filter(Holding.id == holding_id, Holding.family_id == ctx.family_id).first()
    if not h:
        raise HTTPException(status_code=404, detail="持仓不存在")
    acc = ctx.db.get(Account, h.account_id)
    if acc and account_hidden_from(acc, ctx):
        raise HTTPException(status_code=404, detail="持仓不存在")
    vals = _validate_holding(ctx, body.model_dump(exclude_unset=True), existing=h)
    for k, v in vals.items():
        setattr(h, k, v)
    if h.manual:
        h.quote_kind = "manual"
        h.quote_source = "手动估值"
        h.quote_time = date.today().isoformat()
    else:
        h.quote_kind = "snapshot"
        h.quote_source = h.quote_source or "妙想（东方财富）"
    log_audit(ctx, "holding.update", f"修改持仓「{h.name}」", "holding", h.id,
              {"quantity": float(h.quantity), "asset_class_id": h.asset_class_id, "manual": bool(h.manual)})
    ctx.db.commit()
    return {"ok": True, "id": h.id}


@router.delete("/holdings/{holding_id}")
def delete_holding(holding_id: int, ctx: Ctx = Depends(require_perm("manage_holdings"))):
    h = ctx.db.query(Holding).filter(Holding.id == holding_id, Holding.family_id == ctx.family_id).first()
    if not h:
        raise HTTPException(status_code=404, detail="持仓不存在")
    acc = ctx.db.get(Account, h.account_id)
    if acc and account_hidden_from(acc, ctx):
        raise HTTPException(status_code=404, detail="持仓不存在")
    log_audit(ctx, "holding.delete", f"删除持仓「{h.name}」", "holding", h.id, {"code": h.code})
    ctx.db.delete(h)
    ctx.db.commit()
    return {"ok": True}



def _supersede_generated_plans(ctx):
    ctx.db.query(AiPlan).filter(AiPlan.family_id == ctx.family_id, AiPlan.status == "generated").update({"status": "superseded"})

# ---------------- 资产类别 ----------------

def _class_dto(c: AssetClass):
    return {
        "id": c.id, "key": c.key, "name": c.name, "color": c.color, "builtin": bool(c.builtin),
        "expected_return": num(c.expected_return), "target_weight": num(c.target_weight), "sort": c.sort,
        "subclasses": [
            {"id": s.id, "name": s.name, "target_weight": num(s.target_weight), "sort": s.sort}
            for s in sorted(c.subclasses, key=lambda x: (x.sort or 0, x.id or 0))
        ],
    }


@router.get("/asset-classes")
def list_classes(ctx: Ctx = Depends(require_perm('view_reports'))):
    classes = ctx.db.query(AssetClass).filter(AssetClass.family_id == ctx.family_id).order_by(AssetClass.sort, AssetClass.id).all()
    library = [lib for lib in CLASS_LIBRARY if lib["name"] not in {c.name for c in classes}]
    return {"items": [_class_dto(c) for c in classes], "library": library}


def _check_weight_sum(classes, exclude_id=None, override=None):
    total = 0.0
    for c in classes:
        if exclude_id and c.id == exclude_id:
            continue
        total += float(override if c.id == exclude_id else num(c.target_weight))
    return total


@router.post("/asset-classes")
def create_class(body: ClassCreate, ctx: Ctx = Depends(require_perm("manage_classes"))):
    name = body.name.strip()
    classes = ctx.db.query(AssetClass).filter(AssetClass.family_id == ctx.family_id).all()
    if any(c.name == name for c in classes):
        raise HTTPException(status_code=400, detail="已存在同名配置类别")
    if body.target_weight > 0 and _check_weight_sum(classes) + body.target_weight > 100.2:
        raise HTTPException(status_code=400, detail="目标权重合计不能超过 100%，请先调低其他类别")
    c = AssetClass(family_id=ctx.family_id, key="custom", name=name, color=body.color, expected_return=body.expected_return,
                   target_weight=body.target_weight, builtin=False, sort=max([x.sort or 0 for x in classes] or [0]) + 1)
    ctx.db.add(c)
    ctx.db.flush()
    log_audit(ctx, "class.create", f"新增配置类别「{c.name}」", "asset_class", c.id, {"expected_return": body.expected_return})
    _supersede_generated_plans(ctx)
    ctx.db.commit()
    return {"ok": True, "item": _class_dto(c)}


@router.patch("/asset-classes/{class_id}")
def update_class(class_id: int, body: ClassUpdate, ctx: Ctx = Depends(require_perm("manage_classes"))):
    c = ctx.db.query(AssetClass).filter(AssetClass.id == class_id, AssetClass.family_id == ctx.family_id).first()
    if not c:
        raise HTTPException(status_code=404, detail="配置类别不存在")
    data = body.model_dump(exclude_unset=True)
    classes = ctx.db.query(AssetClass).filter(AssetClass.family_id == ctx.family_id).all()
    if "name" in data and data["name"] is not None:
        new_name = data["name"].strip()
        if not new_name:
            raise HTTPException(status_code=400, detail="类别名称不能为空")
        if any(x.name == new_name and x.id != c.id for x in classes):
            raise HTTPException(status_code=400, detail="已存在同名配置类别")
        c.name = new_name
    if "color" in data and data["color"]:
        c.color = data["color"]
    if "expected_return" in data and data["expected_return"] is not None:
        c.expected_return = data["expected_return"]
    if "target_weight" in data and data["target_weight"] is not None:
        others = sum(num(x.target_weight) for x in classes if x.id != c.id)
        if others + float(data["target_weight"]) > 100.2:
            raise HTTPException(status_code=400, detail="目标权重合计不能超过 100%，请使用「编辑目标配置」统一调整")
        c.target_weight = data["target_weight"]
    log_audit(ctx, "class.update", f"修改配置类别「{c.name}」", "asset_class", c.id)
    _supersede_generated_plans(ctx)
    ctx.db.commit()
    return {"ok": True, "item": _class_dto(c)}


@router.delete("/asset-classes/{class_id}")
def delete_class(class_id: int, ctx: Ctx = Depends(require_perm("manage_classes"))):
    c = ctx.db.query(AssetClass).filter(AssetClass.id == class_id, AssetClass.family_id == ctx.family_id).first()
    if not c:
        raise HTTPException(status_code=404, detail="配置类别不存在")
    if c.builtin:
        raise HTTPException(status_code=400, detail="内置四类资产可改名、改参数，但不能删除")
    h_count = ctx.db.query(Holding).filter(Holding.asset_class_id == c.id).count()
    if h_count:
        raise HTTPException(status_code=400, detail=f"该类别下还有 {h_count} 个持仓，请先调整持仓归类")
    classes = ctx.db.query(AssetClass).filter(AssetClass.family_id == ctx.family_id).all()
    removed = num(c.target_weight)
    rest = [x for x in classes if x.id != c.id]
    rest_sum = sum(num(x.target_weight) for x in rest)
    for x in rest:
        if rest_sum > 0:
            x.target_weight = round(num(x.target_weight) / rest_sum * 100, 2)
        elif removed > 0:
            x.target_weight = round(100.0 / len(rest), 2) if rest else 0
    # 及时清理引用：调仓任务随类别删除，旧方案因配置变化失效
    ctx.db.query(RebalanceTask).filter(RebalanceTask.family_id == ctx.family_id, RebalanceTask.asset_class_id == c.id).delete(synchronize_session=False)
    ctx.db.query(AiPlan).filter(AiPlan.family_id == ctx.family_id, AiPlan.status.in_(["generated", "adopted"])).update({"status": "superseded"}, synchronize_session=False)
    log_audit(ctx, "class.delete", f"删除配置类别「{c.name}」并重新分配目标权重", "asset_class", c.id, {"removed_weight": removed})
    ctx.db.delete(c)
    ctx.db.commit()
    return {"ok": True}


@router.put("/asset-classes/targets")
def update_targets(body: TargetsIn, ctx: Ctx = Depends(require_perm("manage_classes"))):
    classes = ctx.db.query(AssetClass).filter(AssetClass.family_id == ctx.family_id).order_by(AssetClass.sort, AssetClass.id).all()
    ids = [c.id for c in classes]
    items = body.items
    if len(items) != len(classes) or {i.id for i in items} != set(ids):
        raise HTTPException(status_code=400, detail="请为全部配置类别设置目标权重")
    total = sum(i.target_weight for i in items)
    if abs(total - 100.0) > 0.2:
        raise HTTPException(status_code=400, detail=f"目标权重合计需为 100%，当前为 {total:.1f}%")
    by_id = {i.id: i for i in items}
    for item in items:
        subs = item.subclasses or []
        names = [s.name.strip() for s in subs]
        if any(not name for name in names):
            raise HTTPException(status_code=400, detail="二级子类名称不能为空")
        if len(set(names)) != len(names):
            raise HTTPException(status_code=400, detail="同一类别下的二级子类不能重名")
        if subs and abs(sum(s.target_weight for s in subs) - 100.0) > 0.2:
            raise HTTPException(status_code=400, detail="同一类别下的二级子类目标占比合计需为 100%")
    existing_subs = {
        s.id: s for s in ctx.db.query(AssetSubclass).filter(AssetSubclass.family_id == ctx.family_id).all()
    }
    for c in classes:
        item = by_id[c.id]
        c.target_weight = item.target_weight
        keep_ids = set()
        for idx, sub in enumerate(item.subclasses or [], start=1):
            name = sub.name.strip()
            if sub.id is not None:
                row = existing_subs.get(sub.id)
                if row is None or row.asset_class_id != c.id:
                    raise HTTPException(status_code=400, detail="二级子类不存在或不属于当前类别")
                row.name = name
                row.target_weight = sub.target_weight
                row.sort = idx
                keep_ids.add(row.id)
            else:
                row = AssetSubclass(
                    family_id=ctx.family_id, asset_class_id=c.id, name=name,
                    target_weight=sub.target_weight, sort=idx,
                )
                ctx.db.add(row)
                ctx.db.flush()
                keep_ids.add(row.id)
        for row in list(c.subclasses):
            if row.id not in keep_ids:
                ctx.db.delete(row)
    log_audit(
        ctx, "class.targets", "更新目标配置权重与二级子类", "asset_class", "",
        {str(i.id): {"target_weight": i.target_weight, "subclasses": [s.model_dump() for s in i.subclasses]} for i in items},
    )
    _supersede_generated_plans(ctx)
    ctx.db.commit()
    ctx.db.expire_all()
    classes = ctx.db.query(AssetClass).filter(AssetClass.family_id == ctx.family_id).order_by(AssetClass.sort, AssetClass.id).all()
    return {"ok": True, "items": [_class_dto(c) for c in classes]}


# ---------------- 资产视图与行情 ----------------

@router.get("/assets/overview")
def overview(ctx: Ctx = Depends(require_perm('view_reports'))):
    return asset_overview(ctx)


@router.get("/pivot")
def pivot(ctx: Ctx = Depends(get_ctx)):
    if not ctx.can("view_reports"):
        raise HTTPException(status_code=403, detail="当前身份不可查看资产透视")
    return pivot_view(ctx)


@router.post("/quotes/refresh")
def refresh_quotes(ctx: Ctx = Depends(require_perm("manage_holdings"))):
    db, fid = ctx.db, ctx.family_id
    holdings = (db.query(Holding).join(Account, Holding.account_id==Account.id)
                .filter(Holding.family_id==fid, Holding.manual.is_(False), Holding.code!='',
                        (Account.visibility=='shared') | (Account.owner_user_id==ctx.user.id)).all())
    codes = [h.code for h in holdings if h.code]
    if not codes:
        raise HTTPException(status_code=400, detail="没有可刷新的代码持仓（手动估值持仓不参与行情刷新）")
    result = fetch_quotes(codes)
    if not result.get("quotes"):
        msg = result.get("error") or "; ".join(f"{e['code']}: {e['error']}" for e in result.get("errors", [])) or "行情获取失败"
        raise HTTPException(status_code=502, detail=f"行情刷新失败：{msg[:200]}")
    updated = 0
    account_by_holding={h.id:ctx.db.get(Account,h.account_id) for h in holdings}
    for code, q in result["quotes"].items():
        quote = db.get(Quote, code)
        if not quote:
            quote = Quote(code=code)
            db.add(quote)
        quote.name = q.get("name") or quote.name or ""
        quote.price = q.get("price")
        quote.prev_close = q.get("prevClose")
        quote.pct = q.get("pct")
        quote.quote_time = q.get("time") or ""
        quote.kind = q.get("kind") or "realtime"
        quote.source = result.get("source") or "妙想（东方财富）"
        for h in holdings:
            account=account_by_holding[h.id]
            may_update=account.visibility=='shared' or account.owner_user_id==ctx.user.id
            if may_update and h.code == code and q.get("price") is not None:
                h.latest_price = q["price"]
                h.prev_close = q.get("prevClose") if q.get("prevClose") is not None else h.prev_close
                h.pct_change = q.get("pct") if q.get("pct") is not None else h.pct_change
                h.quote_time = q.get("time") or ""
                h.quote_kind = q.get("kind") or "realtime"
                h.quote_source = result.get("source") or "妙想（东方财富）"
                updated += 1
    log_audit(ctx, "quotes.refresh", f"刷新妙想行情：更新 {updated} 个持仓，{len(result.get('errors', []))} 个失败",
              "quote", "", {"codes": list(result["quotes"].keys()), "errors": result.get("errors", [])})
    db.commit()
    return {
        "ok": True, "updated": updated, "errors": result.get("errors", []),
        "meta": {"source": result.get("source"), "time": result.get("time"), "mode": "live"},
    }
