import calendar
from collections import defaultdict
from datetime import date, datetime, timedelta

from .constants import CATEGORY_ICONS, EXPENSE_CATS, INCOME_CATS
from .finance import account_visible_to, member_map, report_amount
from .models import Account, Budget, BudgetSetting, Transaction


def visible_transactions(ctx, accounts=None):
    if not ctx.can("view_ledger"):
        return []
    if accounts is None:
        accounts = {a.id: a for a in ctx.db.query(Account).filter(Account.family_id == ctx.family_id).all()}
    rows = (
        ctx.db.query(Transaction)
        .filter(Transaction.family_id == ctx.family_id)
        .order_by(Transaction.date.desc(), Transaction.id.desc())
        .all()
    )
    out = []
    for t in rows:
        acc = accounts.get(t.account_id)
        if acc is None:
            continue
        if not account_visible_to(acc, ctx):
            continue
        if t.to_account_id and (t.to_account_id not in accounts or not account_visible_to(accounts[t.to_account_id], ctx)):
            continue
        if ctx.role == "kid" and t.member_id != ctx.user.id:
            continue
        out.append(t)
    return out


def _month_bounds(ym: str):
    y, m = [int(x) for x in ym.split("-")]
    start = date(y, m, 1)
    end = date(y, m, calendar.monthrange(y, m)[1])
    return start, end


def _tx_dto(t: Transaction, accounts, users, members=None):
    acc = accounts.get(t.account_id)
    to_acc = accounts.get(t.to_account_id) if t.to_account_id else None
    u = users.get(t.member_id)
    return {
        "id": t.id, "type": t.type, "amount_cents": t.amount_cents,
        "currency": acc.currency, "cny_cents": report_amount(t, accounts),
        "category1": t.category1 or "", "category2": t.category2 or "",
        "icon": CATEGORY_ICONS.get(t.category1, "记"),
        "account_id": t.account_id, "account_name": acc.name if acc else "-",
        "to_account_id": t.to_account_id, "to_account_name": to_acc.name if to_acc else "",
        "member_id": t.member_id, "member_name": u.name if u else "-",
        "member_color": (u.avatar_color if u else "#4C7DFF") or "#4C7DFF",
        "shared": bool(t.shared), "date": t.date.isoformat(), "note": t.note or "",
        "recurring": bool(t.recurring),
    }


def ledger_view(ctx, month: str | None = None, member_id: int | None = None, category1: str = "",
                shared: str = "", keyword: str = "", gran: str = "day") -> dict:
    today = date.today()
    if not month or len(month) != 7:
        month = today.strftime("%Y-%m")
    start, end = _month_bounds(month)
    accounts = {a.id: a for a in ctx.db.query(Account).filter(Account.family_id == ctx.family_id).all()}
    from .models import User
    members = member_map(ctx.db, ctx.family_id)
    all_visible = visible_transactions(ctx, accounts)
    month_rows = [t for t in all_visible if start <= t.date <= end]
    users = {u.id: u for u in ctx.db.query(User).filter(User.id.in_({t.member_id for t in month_rows}))}

    # 列表筛选
    kw = (keyword or "").strip().lower()
    filtered = []
    for t in month_rows:
        if member_id and t.member_id != member_id:
            continue
        if category1 and t.category1 != category1:
            continue
        if shared == "1" and not t.shared:
            continue
        if shared == "0" and t.shared:
            continue
        if kw:
            hay = " ".join([
                t.note or "", t.category1 or "", t.category2 or "",
                accounts.get(t.account_id).name if accounts.get(t.account_id) else "",
            ]).lower()
            if kw not in hay:
                continue
        filtered.append(t)
    items = [dict(_tx_dto(t, accounts, users), editable=ctx.role in ('owner','admin') or ctx.user.id in (t.member_id, t.created_by)) for t in filtered]

    # 月度汇总（不受列表筛选影响）
    income = sum(report_amount(t,accounts) for t in month_rows if t.type in ("收入", "报销"))
    expense = sum(report_amount(t,accounts) for t in month_rows if t.type == "支出")
    net = income - expense
    savings_rate = round(net / income * 100, 1) if income > 0 else 0.0

    budgets_rows = [] if ctx.role == "kid" else ctx.db.query(Budget).filter(Budget.family_id == ctx.family_id).all()
    budget_setting = None if ctx.role == "kid" else ctx.db.query(BudgetSetting).filter(BudgetSetting.family_id == ctx.family_id).first()
    spent_by_cat = defaultdict(int)
    for t in month_rows:
        if t.type == "支出":
            spent_by_cat[t.category1 or "其他支出"] += report_amount(t,accounts)
    budgets = []
    for b in budgets_rows:
        spent = spent_by_cat.get(b.category1, 0)
        budgets.append({
            "id": b.id, "category1": b.category1, "amount_cents": b.amount_cents, "spent_cents": spent,
            "pct": round(spent / b.amount_cents * 100, 1) if b.amount_cents else 0.0,
        })
    budgets.sort(key=lambda x: -x["pct"])
    items_total = sum(b["amount_cents"] for b in budgets)
    total_set = budget_setting.total_cents if budget_setting else 0
    if total_set > 0:
        budget_total = total_set
        budget_spent = expense
        budget_source = "total"
    elif budgets:
        budget_total = items_total
        budget_spent = sum(b["spent_cents"] for b in budgets)
        budget_source = "items"
    else:
        budget_total = 0
        budget_spent = 0
        budget_source = "none"

    # 趋势
    expense_all = [t for t in all_visible if t.type == "支出"]
    trend = build_trend(expense_all, month, gran, today, accounts)

    # 成员占比
    by_member = defaultdict(int)
    for t in month_rows:
        if t.type == '支出':
            by_member[t.member_id] += report_amount(t,accounts)
    share_rows = []
    palette = ["#4C7DFF", "#22C7B8", "#FFB547", "#9B8CFF", "#FF7A9C", "#38BDF8"]
    for i, m in enumerate(members):
        v = by_member.get(m["id"], 0)
        if v:
            share_rows.append({"member_id": m["id"], "name": m["name"], "value_cents": v, "color": palette[i % len(palette)]})
    archived = expense - sum(r['value_cents'] for r in share_rows)
    if archived:
        share_rows.append({'member_id': None,'name':'历史成员','value_cents':archived,'color':'#A9B7D0'})
    for row in share_rows:
        row['pct'] = round(row['value_cents'] / expense * 100, 1)
    share_rows.sort(key=lambda x: -x["value_cents"])
    shared_cents = sum(report_amount(t,accounts) for t in month_rows if t.type == '支出' and t.shared)
    personal_cents = sum(report_amount(t,accounts) for t in month_rows if t.type == '支出' and not t.shared)
    expense_share = sum(by_member.values())

    # 可选月份列表
    months = sorted({t.date.strftime("%Y-%m") for t in all_visible} | {today.strftime("%Y-%m")}, reverse=True)

    return {
        "month": month, "items": items, "count": len(items), "months": months,
        "summary": {
            "income_cents": income, "expense_cents": expense, "net_cents": net,
            "savings_rate_pct": savings_rate, "tx_count": len(month_rows),
            "budget_total_cents": budget_total, "budget_spent_cents": budget_spent,
            "budget_pct": round(budget_spent / budget_total * 100, 1) if budget_total else 0.0,
            "budget_source": budget_source,
        },
        "budgets": budgets,
        "trend": trend,
        "share": {
            "rows": share_rows, "total_cents": expense_share,
            "shared_cents": shared_cents, "personal_cents": personal_cents,
            "shared_pct": round(shared_cents / (shared_cents+personal_cents) * 100, 1) if shared_cents+personal_cents else 0.0,
            "personal_pct": round(personal_cents / (shared_cents+personal_cents) * 100, 1) if shared_cents+personal_cents else 0.0,
        },
    }


def build_trend(expense_tx, month: str, gran: str, today: date, accounts=None) -> dict:
    def value(t):
        return report_amount(t,accounts) if accounts is not None else t.amount_cents
    y, m = [int(x) for x in month.split("-")]
    start, end = _month_bounds(month)
    days = today.day if (y,m)==(today.year,today.month) else end.day
    if gran == "day":
        values = [0] * days
        for t in expense_tx:
            if t.date.year == y and t.date.month == m and t.date.day <= days:
                values[t.date.day - 1] += value(t)
        labels = [f"{d}日" for d in range(1, days + 1)]
        current_index = today.day - 1 if (today.year == y and today.month == m) else days - 1
        total = sum(values)
        title = f"{y}年{m}月 · 每日支出"
        sub = f"共 {len([t for t in expense_tx if t.date.year == y and t.date.month == m])} 笔 · 日均 ¥{total / max(1, days) / 100:,.0f}"
        avg = total / max(1, days)
    elif gran == "week":
        first = start - timedelta(days=start.weekday())
        weeks = [first + timedelta(days=7*i) for i in range((start.weekday()+days+6)//7)]
        buckets = defaultdict(int)
        for t in expense_tx:
            if t.date.year == y and t.date.month == m and t.date.day <= days:
                buckets[t.date - timedelta(days=t.date.weekday())] += value(t)
        labels = [f"{max(w,start).day}–{min(days,(w-start).days+7)}日" for w in weeks]
        values = [buckets[w] for w in weeks]
        total = sum(values)
        avg = total / max(1, len(values))
        current_index = len(values) - 1
        title = f"{y}年{m}月 · 每周支出"
        sub = f"按自然周汇总 · 周均 ¥{avg / 100:,.0f}"
    elif gran == "month":
        values = [0] * (today.month if today.year == y else 12)
        for t in expense_tx:
            if t.date.year == y and t.date.month <= len(values):
                values[t.date.month - 1] += value(t)
        labels = [f"{i}月" for i in range(1, len(values)+1)]
        total = sum(values)
        avg = total / len(values)
        current_index = m - 1
        title = f"{y}年 · 每月支出"
        sub = f"合计 ¥{total / 100:,.0f} · 月均 ¥{avg / 100:,.0f}"
    else:
        years = sorted({t.date.year for t in expense_tx if t.date.year <= y})
        if len(years) < 5:
            years = list(range(y - 4, y + 1))
        if y not in years:
            years.append(y)
        years = [yr for yr in years if yr <= y][-6:]
        values = []
        for yr in years:
            values.append(sum(value(t) for t in expense_tx if t.date.year == yr))
        labels = [str(yr) for yr in years]
        total = sum(values)
        avg = total / max(1, len(values))
        current_index = len(labels) - 1
        title = f"{y}年及以前 · 每年支出"
        sub = f"年均 ¥{avg / 100:,.0f} · 共 {len(years)} 年"
    return {
        "gran": gran, "labels": labels, "values": values, "total_cents": total,
        "avg_cents": int(round(avg)), "current_index": max(0, current_index),
        "title": title, "subtitle": sub,
    }


def transaction_to_dto(ctx, t: Transaction, accounts=None, users=None):
    if accounts is None:
        accounts = {a.id: a for a in ctx.db.query(Account).filter(Account.family_id == ctx.family_id).all()}
    if users is None:
        from .models import User
        users = {t.member_id: ctx.db.get(User, t.member_id)}
    return _tx_dto(t, accounts, users)


def find_category(kind: str, text: str):
    cats = EXPENSE_CATS if kind == "支出" else INCOME_CATS
    for c in cats:
        if c["name"] in text:
            return c["name"], c["subs"][0]
        for s in c["subs"]:
            if s in text:
                return c["name"], s
    return ("其他支出", "其他") if kind == "支出" else ("其他收入", "其他")
