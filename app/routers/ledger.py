from datetime import date
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException

from ..audit import log_audit
from ..categories import catalog, ensure_family_categories, resolve_category
from ..constants import ACCOUNT_TYPE_MAP, SAMPLE_BILL, TRANSACTION_TYPES
from ..deps import Ctx, get_ctx, require_perm
from ..finance import account_hidden_from, account_visible_to, member_map, yuan_to_cents
from ..ledger_service import ledger_view, transaction_to_dto, visible_transactions
from ..models import Account, Budget, BudgetSetting, Transaction, User
from ..nlp_service import parse_transaction_text, query_ledger_text
from ..schemas import BudgetsIn, TaskUpdate, TextIn, TransactionIn, TransactionUpdate

router = APIRouter(prefix="/api", tags=["ledger"])
TX_TYPES = {t["key"] for t in TRANSACTION_TYPES}
CASH_GROUPS = {"cash"}


def _parse_date(value: str) -> date:
    try:
        return date.fromisoformat(value)
    except Exception:
        raise HTTPException(status_code=400, detail="日期格式应为 YYYY-MM-DD")


def _get_account(ctx, account_id: int, allow_investment=False):
    acc = ctx.db.query(Account).filter(Account.id == account_id, Account.family_id == ctx.family_id).first()
    if not acc:
        raise HTTPException(status_code=404, detail="账户不存在")
    if not account_visible_to(acc, ctx):
        raise HTTPException(status_code=403, detail="无权使用该账户")
    if ctx.role == "kid" and acc.owner_user_id != ctx.user.id:
        raise HTTPException(status_code=403, detail="子女只能记录本人账户的流水")
    grp = ACCOUNT_TYPE_MAP.get(acc.type, {}).get("group")
    if not allow_investment and grp not in CASH_GROUPS:
        raise HTTPException(status_code=400, detail="记账账户需为现金、银行卡、电子钱包或定期存款账户")
    return acc


def _validate_and_build(ctx, data: dict, existing: Transaction | None = None):
    tx_type = data.get("type", existing.type if existing else "支出")
    if tx_type not in TX_TYPES:
        raise HTTPException(status_code=400, detail="流水类型不合法")
    amount = data.get("amount")
    if amount is not None and (not Decimal(str(amount)).is_finite() or Decimal(str(amount)).as_tuple().exponent < -2 or amount > 9_000_000_000_000):
        raise HTTPException(400, '金额超出范围或小数超过两位')
    amount_cents = yuan_to_cents(amount) if amount is not None else existing.amount_cents
    if amount_cents <= 0:
        raise HTTPException(status_code=400, detail="金额必须大于 0")
    account_id = data.get("account_id", existing.account_id if existing else None)
    if not account_id:
        raise HTTPException(status_code=400, detail="请选择账户")
    account = _get_account(ctx, account_id)
    to_account_id = data.get("to_account_id", existing.to_account_id if existing else None)
    if tx_type == "转账":
        if not to_account_id or to_account_id == account_id:
            raise HTTPException(status_code=400, detail="转账需选择不同的转入账户")
        if _get_account(ctx, to_account_id).currency != account.currency:
            raise HTTPException(400, '转账请使用同币种账户')
    else:
        to_account_id = None
    member_id = data.get("member_id", existing.member_id if existing else None) or ctx.user.id
    if ctx.role == "kid":
        member_id = ctx.user.id
    member = ctx.db.query(User).filter(User.id == member_id, User.id.in_([m["id"] for m in member_map(ctx.db, ctx.family_id)])).first()
    if not member:
        raise HTTPException(status_code=400, detail="成员不在当前家庭")
    d = data.get("date", existing.date.isoformat() if existing else date.today().isoformat())
    tx_date = _parse_date(d) if isinstance(d, str) else d
    if not tx_date or tx_date > date.today():
        raise HTTPException(400, '请选择今天或之前的日期')
    category1 = data.get("category1", existing.category1 if existing else "") or ""
    category2 = data.get("category2", existing.category2 if existing else "") or ""
    if tx_type == "转账":
        category1, category2 = "转账", ""
    else:
        ensure_family_categories(ctx.db, ctx.family_id)
        kind = "income" if tx_type in ("收入", "报销") else "expense"
        category1, category2 = resolve_category(ctx.db, ctx.family_id, kind, category1, category2)
    shared = data.get("shared", existing.shared if existing else True)
    if ctx.role == "kid":
        shared = False
    note = (data.get("note", existing.note if existing else "") or "")[:160]
    recurring = data.get("recurring", existing.recurring if existing else False)
    return {
        "type": tx_type, "amount_cents": amount_cents, "category1": category1, "category2": category2,
        "account_id": account_id, "to_account_id": to_account_id, "member_id": member_id,
        "shared": bool(shared), "date": tx_date, "note": note, "recurring": bool(recurring),
    }


def _can_modify(ctx, t: Transaction) -> bool:
    if not ctx.can("write_ledger"):
        return False
    acc = ctx.db.get(Account, t.account_id)
    if not acc or not account_visible_to(acc, ctx):
        return False
    if t.to_account_id and not account_visible_to(ctx.db.get(Account,t.to_account_id),ctx):
        return False
    if ctx.role == "kid":
        return t.member_id == ctx.user.id and acc.owner_user_id == ctx.user.id
    if ctx.role in ("owner", "admin"):
        return True
    return t.created_by == ctx.user.id or t.member_id == ctx.user.id


@router.get("/ledger")
def get_ledger(month: str | None = None, member_id: int | None = None, category1: str = "", shared: str = "",
               keyword: str = "", gran: str = "day", ctx: Ctx = Depends(get_ctx)):
    if not ctx.can("view_ledger"):
        raise HTTPException(status_code=403, detail="当前身份不可查看流水明细")
    if gran not in ("day", "week", "month", "year"):
        gran = "day"
    if month and (len(month)!=7 or _parse_date(month+'-01').year < 2):
        raise HTTPException(400, '请选择有效月份')
    return ledger_view(ctx, month=month, member_id=member_id, category1=category1, shared=shared,
                       keyword=keyword, gran=gran)


@router.post("/transactions")
def create_transaction(body: TransactionIn, ctx: Ctx = Depends(require_perm("write_ledger"))):
    t = _stage(ctx, _validate_and_build(ctx, body.model_dump()))
    ctx.db.commit()
    return {"ok": True, "item": transaction_to_dto(ctx, t)}


@router.post('/transactions/batch')
def batch(items: list[TransactionIn], ctx: Ctx = Depends(require_perm('write_ledger'))):
    if not 1 <= len(items) <= 100:
        raise HTTPException(400, '单次可提交 1 到 100 笔')
    rows = [_validate_and_build(ctx, item.model_dump()) for item in items]
    try:
        for row in rows:
            _stage(ctx, row)
        ctx.db.commit()
    except Exception:
        ctx.db.rollback()
        raise
    return {'count':len(rows), 'total_cents':sum(row['amount_cents'] for row in rows)}


def _stage(ctx, vals):
    t = Transaction(family_id=ctx.family_id, created_by=ctx.user.id, **vals)
    ctx.db.add(t)
    ctx.db.flush()
    log_audit(ctx, "transaction.create", f"记一笔：{vals['type']} ¥{vals['amount_cents'] / 100:,.2f} · {vals['category1']}{(' / ' + vals['category2']) if vals['category2'] else ''}",
              "transaction", t.id, {"amount_cents": vals["amount_cents"], "type": vals["type"], "date": vals["date"].isoformat()})
    return t


@router.patch("/transactions/{tx_id}")
def update_transaction(tx_id: int, body: TransactionUpdate, ctx: Ctx = Depends(require_perm("write_ledger"))):
    t = ctx.db.query(Transaction).filter(Transaction.id == tx_id, Transaction.family_id == ctx.family_id).first()
    if not t:
        raise HTTPException(status_code=404, detail="流水不存在")
    if not _can_modify(ctx, t):
        raise HTTPException(status_code=403, detail="只能修改自己记录的流水")
    vals = _validate_and_build(ctx, body.model_dump(exclude_unset=True), existing=t)
    for k, v in vals.items():
        setattr(t, k, v)
    log_audit(ctx, "transaction.update", f"修改流水 #{t.id}：{t.type} ¥{t.amount_cents / 100:,.2f} · {t.category1}",
              "transaction", t.id, {"amount_cents": t.amount_cents, "type": t.type, "date": t.date.isoformat()})
    ctx.db.commit()
    ctx.db.refresh(t)
    return {"ok": True, "item": transaction_to_dto(ctx, t)}


@router.delete("/transactions/{tx_id}")
def delete_transaction(tx_id: int, ctx: Ctx = Depends(require_perm("write_ledger"))):
    t = ctx.db.query(Transaction).filter(Transaction.id == tx_id, Transaction.family_id == ctx.family_id).first()
    if not t:
        raise HTTPException(status_code=404, detail="流水不存在")
    if not _can_modify(ctx, t):
        raise HTTPException(status_code=403, detail="只能删除自己记录的流水")
    log_audit(ctx, "transaction.delete", f"删除流水 #{t.id}：{t.type} ¥{t.amount_cents / 100:,.2f} · {t.category1}",
              "transaction", t.id, {"amount_cents": t.amount_cents, "type": t.type, "date": t.date.isoformat()})
    ctx.db.delete(t)
    ctx.db.commit()
    return {"ok": True}


@router.post("/ledger/parse")
def parse_text(body: TextIn, ctx: Ctx = Depends(require_perm("write_ledger"))):
    members = member_map(ctx.db, ctx.family_id)
    accounts = [a for a in ctx.db.query(Account).filter(Account.family_id == ctx.family_id).order_by(Account.sort, Account.id).all()
                if account_visible_to(a, ctx) and ACCOUNT_TYPE_MAP.get(a.type, {}).get("group") == "cash"]
    ensure_family_categories(ctx.db, ctx.family_id)
    draft = parse_transaction_text(
        body.text, date.today(), members, accounts, ctx.user,
        expense_cats=catalog(ctx.db, ctx.family_id, "expense"),
        income_cats=catalog(ctx.db, ctx.family_id, "income"),
    )
    return {"draft": draft}


@router.post("/ledger/query")
def query_text(body: TextIn, ctx: Ctx = Depends(require_perm("view_ledger"))):
    answer = query_ledger_text(body.text, ctx, date.today())
    answer["lines"] = [{"label": x["label"], "value_cents": x["value_cents"]} for x in answer.get("lines", [])]
    return {"answer": answer}


@router.get("/ledger/sample-bill")
def sample_bill(ctx: Ctx = Depends(require_perm("write_ledger"))):
    today = date.today()
    return {
        "merchant": SAMPLE_BILL["merchant"],
        "date": today.isoformat(),
        "notice": "示例票据识别结果（演示 OCR，可在入账前逐笔修改）",
        "items": [dict(x, date=today.isoformat(), shared=True, member_id=ctx.user.id, account_id=None) for x in SAMPLE_BILL["items"]],
    }


@router.get("/budgets")
def get_budgets(ctx: Ctx = Depends(require_perm('manage_budgets'))):
    rows = ctx.db.query(Budget).filter(Budget.family_id == ctx.family_id).all()
    setting = ctx.db.query(BudgetSetting).filter(BudgetSetting.family_id == ctx.family_id).first()
    return {
        "total_cents": setting.total_cents if setting else 0,
        "items": [{"category1": b.category1, "category2": b.category2 or "", "amount_cents": b.amount_cents} for b in rows],
    }


@router.put("/budgets")
def put_budgets(body: BudgetsIn, ctx: Ctx = Depends(require_perm("manage_budgets"))):
    ensure_family_categories(ctx.db, ctx.family_id)
    tree = {c["name"]: set(c["subs"]) for c in catalog(ctx.db, ctx.family_id, "expense")}
    entries = []
    seen_pairs = set()
    by_root: dict[str, set[str]] = {}
    for item in body.items:
        name = (item.category1 or "").strip()
        sub = (item.category2 or "").strip()
        if not name:
            raise HTTPException(status_code=400, detail="预算子项大类不能为空")
        if len(name) > 40 or len(sub) > 40:
            raise HTTPException(status_code=400, detail="预算子项名称最多 40 个字符")
        if name not in tree:
            raise HTTPException(status_code=400, detail=f"未知预算大类：{name}；请先在分类管理中创建该大类")
        if sub and sub not in tree[name]:
            raise HTTPException(status_code=400, detail=f"未知预算子类：{name} / {sub}")
        pair = (name, sub)
        if pair in seen_pairs:
            raise HTTPException(status_code=400, detail=f"预算子项重复：{name}{' / ' + sub if sub else ''}")
        seen_pairs.add(pair)
        by_root.setdefault(name, set()).add(sub)
        entries.append((item, name, sub))
    for root, subs in by_root.items():
        if "" in subs and len(subs) > 1:
            raise HTTPException(status_code=400, detail=f"「{root}」不能同时设置整体预算和子类预算，请保留其中一种")
    sub_cents = sum(yuan_to_cents(item.amount) for item, _, _ in entries if item.amount > 0)
    if body.total is None:
        total_cents = sub_cents  # 未单独设置总预算：由子项汇总
    else:
        total_cents = yuan_to_cents(body.total)
        if sub_cents > total_cents:
            raise HTTPException(status_code=400, detail="子项分摊合计不能超过总预算")
    ctx.db.query(Budget).filter(Budget.family_id == ctx.family_id).delete()
    saved = 0
    for item, name, sub in entries:
        if item.amount > 0:
            ctx.db.add(Budget(family_id=ctx.family_id, category1=name, category2=sub, amount_cents=yuan_to_cents(item.amount)))
            saved += 1
    setting = ctx.db.query(BudgetSetting).filter(BudgetSetting.family_id == ctx.family_id).first()
    if setting is None:
        if total_cents > 0:
            ctx.db.add(BudgetSetting(family_id=ctx.family_id, total_cents=total_cents))
    else:
        setting.total_cents = total_cents
    log_audit(ctx, "budget.update", f"更新月度预算：总预算 ¥{total_cents / 100:,.0f}，{saved} 个子项", "budget", "")
    ctx.db.commit()
    return {"ok": True, "total_cents": total_cents, "allocated_cents": sub_cents}
