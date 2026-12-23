import calendar
from collections import defaultdict
from datetime import date, datetime, timedelta

from .categories import category_icons, ensure_family_categories
from .constants import CHART_PALETTE, EXPENSE_CATS, INCOME_CATS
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


def _tx_dto(t: Transaction, accounts, users, members=None, icons=None):
    acc = accounts.get(t.account_id)
    to_acc = accounts.get(t.to_account_id) if t.to_account_id else None
    u = users.get(t.member_id)
    return {
        "id": t.id, "type": t.type, "amount_cents": t.amount_cents,
        "currency": acc.currency, "cny_cents": report_amount(t, accounts),
        "category1": t.category1 or "", "category2": t.category2 or "",
        "icon": (icons or {}).get(t.category1, "记"),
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
    ensure_family_categories(ctx.db, ctx.family_id)
    icons = category_icons(ctx.db, ctx.family_id)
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
    items = [dict(_tx_dto(t, accounts, users, icons=icons), editable=ctx.role in ('owner','admin') or ctx.user.id in (t.member_id, t.created_by)) for t in filtered]

    # 月度汇总（不受列表筛选影响）
    income = sum(report_amount(t,accounts) for t in month_rows if t.type in ("收入", "报销"))
    expense = sum(report_amount(t,accounts) for t in month_rows if t.type == "支出")
    net = income - expense
    savings_rate = round(net / income * 100, 1) if income > 0 else 0.0

    budgets_rows = [] if ctx.role == "kid" else ctx.db.query(Budget).filter(Budget.family_id == ctx.family_id).all()
    budget_setting = None if ctx.role == "kid" else ctx.db.query(BudgetSetting).filter(BudgetSetting.family_id == ctx.family_id).first()
    spent_by_cat = defaultdict(int)
    spent_by_pair = defaultdict(int)
    for t in month_rows:
        if t.type == "支出":
            amt = report_amount(t, accounts)
            spent_by_cat[t.category1 or "其他支出"] += amt
            spent_by_pair[(t.category1 or "其他支出", t.category2 or "")] += amt
    budgets = []
    for b in budgets_rows:
        c2 = b.category2 or ""
        spent = spent_by_pair.get((b.category1, c2), 0) if c2 else spent_by_cat.get(b.category1, 0)
        budgets.append({
            "id": b.id, "category1": b.category1, "category2": c2,
            "label": f"{b.category1} / {c2}" if c2 else b.category1,
            "amount_cents": b.amount_cents, "spent_cents": spent,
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

    # 分类占比（大类 → 子类）
    cat_totals = defaultdict(int)
    sub_totals = defaultdict(lambda: defaultdict(int))
    for t in month_rows:
        if t.type == '支出':
            v = report_amount(t, accounts)
            c1 = t.category1 or '其他支出'
            c2 = t.category2 or '未细分'
            cat_totals[c1] += v
            sub_totals[c1][c2] += v
    category_rows = []
    for i, (c1, v) in enumerate(sorted(cat_totals.items(), key=lambda kv: -kv[1])):
        sub_rows = []
        for j, (c2, sv) in enumerate(sorted(sub_totals[c1].items(), key=lambda kv: -kv[1])):
            sub_rows.append({
                "name": c2, "value_cents": sv,
                "pct": round(sv / v * 100, 1) if v else 0.0,
                "color": CHART_PALETTE[(i + j + 1) % len(CHART_PALETTE)],
            })
        category_rows.append({
            "name": c1, "value_cents": v,
            "pct": round(v / expense * 100, 1) if expense else 0.0,
            "color": CHART_PALETTE[i % len(CHART_PALETTE)],
            "subs": sub_rows,
        })

    # 可选月份列表
    months = sorted({t.date.strftime("%Y-%m") for t in all_visible} | {today.strftime("%Y-%m")}, reverse=True)

    calendars = build_calendars(all_visible, month, accounts, today)
    return {
        "month": month, "items": items, "count": len(items), "months": months,
        "calendar": calendars["day"], "calendars": calendars,
        "category_share": {"total_cents": expense, "rows": category_rows},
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
    return _tx_dto(t, accounts, users, icons=category_icons(ctx.db, ctx.family_id))


def build_calendar(rows, month: str, accounts, today: date) -> dict:
    """按日汇总当月收入 / 支出 / 结余，供热力日历使用。"""
    y, m = [int(x) for x in month.split("-")]
    days_in = calendar.monthrange(y, m)[1]
    buckets = {d: {"income_cents": 0, "expense_cents": 0} for d in range(1, days_in + 1)}
    for t in rows:
        if t.date.year != y or t.date.month != m:
            continue
        d = t.date.day
        if t.type in ("收入", "报销"):
            buckets[d]["income_cents"] += report_amount(t, accounts)
        elif t.type == "支出":
            buckets[d]["expense_cents"] += report_amount(t, accounts)
    days, max_abs, total_in, total_out = [], 0, 0, 0
    for d in range(1, days_in + 1):
        inc, exp = buckets[d]["income_cents"], buckets[d]["expense_cents"]
        net = inc - exp
        total_in += inc
        total_out += exp
        max_abs = max(max_abs, abs(net))
        day = date(y, m, d)
        days.append({
            "date": day.isoformat(), "day": d, "income_cents": inc, "expense_cents": exp,
            "net_cents": net, "future": day > today, "is_today": day == today,
        })
    return {
        "month": month, "days": days, "first_weekday": (date(y, m, 1).weekday() + 1) % 7,
        "max_abs_cents": max_abs, "total_income_cents": total_in,
        "total_expense_cents": total_out, "net_cents": total_in - total_out,
    }


def _calendar_cell(label, sub, inc, exp, *, key="", future=False, is_today=False):
    return {
        "key": key, "label": label, "sub": sub,
        "income_cents": int(inc), "expense_cents": int(exp),
        "net_cents": int(inc) - int(exp),
        "future": bool(future), "is_today": bool(is_today),
    }


def _finish_calendar(gran, title, subtitle, cells, **extra):
    total_in = sum(c["income_cents"] for c in cells)
    total_out = sum(c["expense_cents"] for c in cells)
    out = {
        "gran": gran, "title": title, "subtitle": subtitle, "cells": cells,
        "total_income_cents": total_in, "total_expense_cents": total_out,
        "net_cents": total_in - total_out,
        "max_abs_cents": max([abs(c["net_cents"]) for c in cells] or [0]),
    }
    out.update(extra)
    return out


def build_calendars(rows, month: str, accounts, today: date) -> dict:
    """按日 / 周 / 月 / 年四种粒度汇总收支，供收支日历切换使用。"""
    y, m = [int(x) for x in month.split("-")]
    month_start, month_end = _month_bounds(month)
    today_ym = (today.year, today.month)
    visible = []
    for t in rows:
        acc = accounts.get(t.account_id)
        if acc is None:
            continue
        if t.type in ("收入", "报销", "支出"):
            visible.append((t, report_amount(t, accounts)))

    day_cal = build_calendar(rows, month, accounts, today)
    day_cal.update({"gran": "day", "title": f"{y}年{m}月", "subtitle": "每日收支"})

    # 周：与消费趋势一致，按自然周（周一起）切分所选月份
    week_cells = []
    w = month_start - timedelta(days=month_start.weekday())
    week_inc, week_exp = defaultdict(int), defaultdict(int)
    for t, amt in visible:
        if t.date.year == y and t.date.month == m:
            ws = t.date - timedelta(days=t.date.weekday())
            if t.type == "支出":
                week_exp[ws] += amt
            else:
                week_inc[ws] += amt
    while w <= month_end:
        ws, we = max(w, month_start), min(w + timedelta(days=6), month_end)
        week_cells.append(_calendar_cell(
            f"第{len(week_cells) + 1}周", f"{ws.month}/{ws.day}–{we.month}/{we.day}",
            week_inc.get(w, 0), week_exp.get(w, 0), key=w.isoformat(),
            future=ws > today, is_today=w <= today <= w + timedelta(days=6)))
        w += timedelta(days=7)
    week_cal = _finish_calendar("week", f"{y}年{m}月", "按周汇总", week_cells)

    # 月：所选年份的 1–12 月
    month_inc, month_exp = defaultdict(int), defaultdict(int)
    for t, amt in visible:
        if t.date.year == y:
            if t.type == "支出":
                month_exp[t.date.month] += amt
            else:
                month_inc[t.date.month] += amt
    month_cells = []
    for mm in range(1, 13):
        month_cells.append(_calendar_cell(
            f"{mm}月", "", month_inc.get(mm, 0), month_exp.get(mm, 0),
            key=f"{y}-{mm:02d}", future=(y, mm) > today_ym, is_today=(y, mm) == today_ym))
    month_cal = _finish_calendar("month", f"{y}年", "每月收支", month_cells)

    # 年：近 6 年（至所选年份）
    years = sorted({t.date.year for t, _ in visible if t.date.year <= y})
    if len(years) < 5:
        years = list(range(y - 4, y + 1))
    if y not in years:
        years.append(y)
    years = [yr for yr in years if yr <= y][-6:]
    y_inc, y_exp = defaultdict(int), defaultdict(int)
    for t, amt in visible:
        if t.date.year in years:
            if t.type == "支出":
                y_exp[t.date.year] += amt
            else:
                y_inc[t.date.year] += amt
    year_cells = [_calendar_cell(
        str(yr), "全年", y_inc.get(yr, 0), y_exp.get(yr, 0), key=str(yr), is_today=yr == today.year)
        for yr in years]
    year_cal = _finish_calendar("year", f"{y}年及以前", "每年收支", year_cells)

    return {"day": day_cal, "week": week_cal, "month": month_cal, "year": year_cal}


def find_category(kind: str, text: str):
    cats = EXPENSE_CATS if kind == "支出" else INCOME_CATS
    for c in cats:
        if c["name"] in text:
            return c["name"], c["subs"][0]
        for s in c["subs"]:
            if s in text:
                return c["name"], s
    return ("其他支出", "其他") if kind == "支出" else ("其他收入", "其他")
