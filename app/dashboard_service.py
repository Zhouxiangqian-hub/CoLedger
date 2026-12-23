from calendar import monthrange
from collections import defaultdict
from datetime import date

from .constants import ROLE_LABELS
from .finance import account_hidden_from, asset_overview, build_holdings, num, report_amount
from .ledger_service import build_calendar
from .models import Account, Budget, Family, NetWorthSnapshot, Transaction
from .plan_service import goals_for


def _quarter_label(d: date) -> str:
    return f"{d.year % 100:02d}Q{(d.month - 1) // 3 + 1}"


def _upsert_snapshot(db, fid: int, today: date, total_assets: int, total_liabilities: int, net_worth: int):
    snap = db.query(NetWorthSnapshot).filter(NetWorthSnapshot.family_id == fid, NetWorthSnapshot.date == today).first()
    if snap:
        snap.total_assets_cents = total_assets
        snap.total_liabilities_cents = total_liabilities
        snap.net_worth_cents = net_worth
    else:
        db.add(NetWorthSnapshot(family_id=fid, date=today, total_assets_cents=total_assets,
                                total_liabilities_cents=total_liabilities, net_worth_cents=net_worth))
    db.commit()


def dashboard_view(ctx) -> dict:
    db, fid = ctx.db, ctx.family_id
    today = date.today()
    family = db.get(Family, fid)
    cpi = num(family.cpi_rate) if family else 2.6
    ov = asset_overview(ctx)
    _upsert_snapshot(db, fid, today, ov["total_assets_cents"], ov["total_liabilities_cents"], ov["net_worth_cents"])

    all_tx = db.query(Transaction).filter(Transaction.family_id == fid).all()
    accounts = {a.id:a for a in db.query(Account).filter(Account.family_id==fid)}
    hidden_ids = {a.id for a in accounts.values() if account_hidden_from(a, ctx)}
    report_tx = [t for t in all_tx if t.account_id not in hidden_ids and t.to_account_id not in hidden_ids and t.date <= today]
    month_start = today.replace(day=1)
    # 当月可见收支
    m_income = sum(report_amount(t,accounts) for t in report_tx if t.date >= month_start and t.type in ("收入", "报销"))
    m_expense = sum(report_amount(t,accounts) for t in report_tx if t.date >= month_start and t.type == "支出")
    m_net = m_income - m_expense
    savings_rate = round(m_net / m_income * 100, 1) if m_income > 0 else 0.0

    budgets = db.query(Budget).filter(Budget.family_id == fid).all()
    month_by_cat = defaultdict(int)
    month_by_pair = defaultdict(int)
    for t in report_tx:
        if t.date >= month_start and t.date <= today and t.type == "支出":
            amt = report_amount(t, accounts)
            month_by_cat[t.category1 or "其他支出"] += amt
            month_by_pair[(t.category1 or "其他支出", t.category2 or "")] += amt
    budget_rows = []
    for b in budgets:
        c2 = b.category2 or ""
        spent = month_by_pair.get((b.category1, c2), 0) if c2 else month_by_cat.get(b.category1, 0)
        budget_rows.append({
            "category1": b.category1, "category2": c2,
            "label": f"{b.category1} / {c2}" if c2 else b.category1,
            "amount_cents": b.amount_cents, "spent_cents": spent,
            "pct": round(spent / b.amount_cents * 100, 1) if b.amount_cents else 0.0,
        })

    # 净资产趋势：按日快照逐点展示（跳过启用家庭账本前的 0 值占位日）。
    snaps = db.query(NetWorthSnapshot).filter(NetWorthSnapshot.family_id == fid).order_by(NetWorthSnapshot.date).all()
    trend_points = []
    today_snaps = [s for s in snaps if s.date <= today]
    first_nz = next((i for i, s in enumerate(today_snaps) if s.net_worth_cents), len(today_snaps))
    chart_snaps = today_snaps[first_nz:] if first_nz < len(today_snaps) else today_snaps
    if chart_snaps:
        first_date = chart_snaps[0].date
        for s in chart_snaps:
            years = max(0.0, (s.date - first_date).days / 365.25)
            real = int(round(s.net_worth_cents / pow(1 + cpi / 100, years)))
            trend_points.append({
                "date": s.date.isoformat(), "label": _quarter_label(s.date),
                "net_worth_cents": s.net_worth_cents, "real_cents": real,
            })
    # 年度起点
    year_start_date = date(today.year, 1, 1)
    start_snap = None
    for s in snaps:
        if s.date <= year_start_date:
            start_snap = s
        else:
            break
    if start_snap is None and snaps:
        start_snap = snaps[0]
    start_nw = start_snap.net_worth_cents if start_snap else ov["net_worth_cents"]
    start_date = start_snap.date if start_snap else year_start_date
    ytd_delta = ov["net_worth_cents"] - start_nw
    ytd_pct = round(ytd_delta / start_nw * 100, 1) if start_nw else 0.0
    years_frac = max(0.0, (today - start_date).days / 365.25)
    real_growth_pct = round(((ov["net_worth_cents"] / start_nw) / pow(1 + cpi / 100, years_frac) - 1) * 100, 1) if start_nw else 0.0

    # 名义变动与购买力折算分开；未归因金额不等于投资收益。
    period = [t for t in report_tx if start_date < t.date <= today]
    ytd_income = sum(report_amount(t,accounts) for t in period if t.type in ("收入", "报销"))
    ytd_expense = sum(report_amount(t,accounts) for t in period if t.type == "支出")
    salary_savings = ytd_income - ytd_expense
    other_change = ytd_delta - salary_savings
    waterfall = [
        {"label": "期初净资产", "value_cents": int(start_nw), "type": "total"},
        {"label": "收支结余", "value_cents": salary_savings, "type": "up" if salary_savings >= 0 else "down"},
        {"label": "其他变动", "value_cents": other_change, "type": "up" if other_change >= 0 else "down"},
        {"label": "当前净资产", "value_cents": int(ov["net_worth_cents"]), "type": "total"},
    ]

    goals = goals_for(ctx) if ctx.can('view_reports') else []
    on_track = sum(1 for g in goals if g["status"] != "behind")

    reminders = []
    days_left = monthrange(today.year, today.month)[1] - today.day
    for b in sorted(budget_rows, key=lambda x: -x["pct"]):
        if b["pct"] >= 85:
            reminders.append({
                "icon": "预", "kind": "budget",
                "text": f"{b['label']}预算已用 {b['pct']:.0f}%（¥{b['spent_cents'] / 100:,.0f} / ¥{b['amount_cents'] / 100:,.0f}），本月还剩 {days_left} 天",
            })
    behind = [g for g in goals if g["status"] == "behind"]
    for g in behind[:2]:
        reminders.append({
            "icon": "标", "kind": "goal",
            "text": f"目标「{g['name']}」当前落后，按测算每月需存 ¥{g['needed_monthly_cents'] / 100:,.0f}（已设 ¥{g['monthly_cents'] / 100:,.0f}）",
        })
    mortgage = next((t for t in sorted(report_tx, key=lambda x: (x.date, x.id), reverse=True) if t.recurring and t.category1 == "居住生活"), None)
    if mortgage and ctx.can('view_ledger'):
        reminders.append({
            "icon": "贷", "kind": "recurring",
            "text": f"周期性支出「{mortgage.note or mortgage.category2 or '房贷'}」¥{report_amount(mortgage,accounts) / 100:,.0f}，上次扣款 {mortgage.date.isoformat()}",
        })

    asset_groups = ov["asset_groups"]
    top_group = max(asset_groups, key=lambda g: g["value_cents"]) if asset_groups else None
    insight = f"{top_group['name']}占总资产 {top_group['pct']:.0f}%，" if top_group else ""
    insight += f"可投资资产占 {ov['investable_ratio_pct']:.0f}%，负债率 {ov['debt_ratio_pct']:.1f}%。"
    wf_insight = f"期内净资产变化 {ytd_delta / 1_000_000:+,.2f} 万元，其中可见收支结余 {salary_savings / 1_000_000:+,.2f} 万元，其他变动 {other_change / 1_000_000:+,.2f} 万元。"
    recent = []
    if ctx.can('view_ledger'):
        for t in sorted(report_tx, key=lambda x: (x.date, x.id), reverse=True)[:5]:
            recent.append({"id": t.id, "date": t.date.isoformat(), "type": t.type,
                           "category": t.category1, "label": t.note or t.category2 or t.category1,
                           "amount_cents": report_amount(t,accounts), "member_id": t.member_id})

    # 今日资产收益盈亏（仅可见持仓，按当前行情相对昨收计算）
    holdings = build_holdings(ctx, include_zero=True) if ctx.can("view_reports") else []
    market_total = sum(h["market_cents"] for h in holdings)
    today_total = sum(h["today_pnl_cents"] for h in holdings)
    base_total = market_total - today_total
    today_pct = round(today_total / base_total * 100, 2) if base_total > 0 else 0.0
    movers = sorted(
        holdings,
        key=lambda h: (-abs(h["today_pnl_cents"]), -h["market_cents"], h["name"]),
    )
    today_assets = {
        "today_pnl_cents": int(today_total),
        "today_pct": today_pct,
        "market_cents": int(market_total),
        "holding_count": len(holdings),
        "up_count": sum(1 for h in holdings if h["today_pnl_cents"] > 0),
        "down_count": sum(1 for h in holdings if h["today_pnl_cents"] < 0),
        "flat_count": sum(1 for h in holdings if not h["today_pnl_cents"]),
        "quote_time": ov["latest_quote_time"],
        "movers": [{
            "name": h["name"], "code": h["code"], "type_label": h["type_label"],
            "asset_class_name": h["asset_class_name"], "asset_class_color": h["asset_class_color"],
            "today_pnl_cents": int(h["today_pnl_cents"]),
            "pct_change": h["pct_change"], "market_cents": int(h["market_cents"]),
        } for h in movers],
    }

    return {
        "today": today.isoformat(), "current_month": today.strftime("%Y-%m"),
        "today_assets": today_assets,
        "family": {"id": family.id, "name": family.name, "base_currency": family.base_currency, "cpi_rate": cpi} if family else None,
        "net_worth_cents": ov["net_worth_cents"], "total_assets_cents": ov["total_assets_cents"],
        "total_liabilities_cents": ov["total_liabilities_cents"], "account_count": ov["account_count"],
        "ytd_delta_cents": int(ytd_delta), "ytd_pct": ytd_pct,
        "year_start_cents": int(start_nw), "year_start_date": start_date.isoformat(),
        "real_growth_pct": real_growth_pct, "cpi_rate": cpi,
        "month_summary": {"income_cents": int(m_income), "expense_cents": int(m_expense), "net_cents": int(m_net), "savings_rate_pct": savings_rate},
        "calendar": build_calendar(report_tx, today.strftime("%Y-%m"), accounts, today),
        "recent": recent, "budgets": sorted(budget_rows, key=lambda row: -row['pct']) if ctx.can('view_reports') else [],
        "ytd_savings_cents": int(salary_savings),
        "trend": trend_points, "waterfall": waterfall, "waterfall_insight": wf_insight,
        "asset_groups": asset_groups, "asset_insight": insight,
        "investable_ratio_pct": ov["investable_ratio_pct"], "debt_ratio_pct": ov["debt_ratio_pct"],
        "portfolio_value_cents": ov["portfolio_value_cents"],
        "goals": goals[:4], "goals_total": len(goals), "goals_on_track": on_track,
        "reminders": reminders[:5] if ctx.can('view_reports') else [],
        "has_hidden_private": ov["has_hidden_private"],
        "latest_quote_time": ov["latest_quote_time"],
        "role_label": ROLE_LABELS.get(ctx.role, ctx.role),
    }
