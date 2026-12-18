from collections import defaultdict
from decimal import Decimal, ROUND_HALF_UP

from .config import FX_LABELS, FX_RATES
from .constants import (
    ACCOUNT_TYPE_MAP, ASSET_GROUP_COLORS, ASSET_GROUP_LABELS, CAST_GROUPS,
    CURRENCY_COLORS, CURRENCY_LABELS, HOLDING_TYPE_MAP, LIQUIDITY_COLORS,
    RISK_COLORS, ROLE_LABELS,
)
from .models import Account, AssetClass, FundComponent, Holding, Membership, Transaction, User


def yuan_to_cents(value) -> int:
    if value is None or value == "":
        return 0
    d = Decimal(str(value))
    return int((d * 100).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def num(v) -> float:
    return float(v or 0)


def fx_rate(currency: str) -> float:
    return FX_RATES.get(currency or "CNY", 1.0)


def report_amount(transaction, accounts):
    rate = Decimal(str(fx_rate(accounts[transaction.account_id].currency)))
    return int((transaction.amount_cents * rate).quantize(Decimal('1'), rounding=ROUND_HALF_UP))


def account_group(account: Account) -> str:
    return ACCOUNT_TYPE_MAP.get(account.type, {}).get("group", "other")


def is_private_account(account: Account) -> bool:
    return account.visibility == "private"


def account_hidden_from(account: Account, ctx) -> bool:
    """私房钱严格仅本人可见：即便是户主也看不到其他成员的私密账户明细。"""
    return is_private_account(account) and account.owner_user_id != ctx.user.id


def account_visible_to(account: Account, ctx) -> bool:
    if ctx.role == "kid":
        return account.owner_user_id == ctx.user.id
    return not account_hidden_from(account, ctx)


def visible_accounts(ctx, include_private_hidden=False):
    rows = ctx.db.query(Account).filter(Account.family_id == ctx.family_id).order_by(Account.sort, Account.id).all()
    if include_private_hidden:
        return rows
    return [a for a in rows if account_visible_to(a, ctx)]


def member_map(db, family_id: int):
    rows = (
        db.query(Membership, User)
        .join(User, User.id == Membership.user_id)
        .filter(Membership.family_id == family_id)
        .order_by(Membership.id)
        .all()
    )
    return [
        {
            "id": m.user_id, "membership_id": m.id, "name": u.name, "email": u.email,
            "role": m.role, "role_label": ROLE_LABELS.get(m.role, m.role),
            "avatar_color": u.avatar_color or "#123D33", "joined_at": m.joined_at.isoformat() if m.joined_at else None,
        }
        for m, u in rows
    ]


def transactions_for_family(db, family_id: int):
    return (
        db.query(Transaction)
        .filter(Transaction.family_id == family_id)
        .order_by(Transaction.date.desc(), Transaction.id.desc())
        .all()
    )


def account_flows(db, family_id: int):
    flows = defaultdict(int)
    for t in db.query(Transaction).filter(Transaction.family_id == family_id).all():
        if t.type in ("支出", "借还"):
            flows[t.account_id] -= t.amount_cents
        elif t.type in ("收入", "报销"):
            flows[t.account_id] += t.amount_cents
        elif t.type == "转账":
            flows[t.account_id] -= t.amount_cents
            if t.to_account_id:
                flows[t.to_account_id] += t.amount_cents
    return flows


def holding_market_cents(h: Holding) -> int:
    return yuan_to_cents(Decimal(str(h.quantity)) * Decimal(str(h.latest_price)) * Decimal(str(fx_rate(h.currency))))


def holding_cost_cents(h: Holding) -> int:
    return yuan_to_cents(Decimal(str(h.quantity)) * Decimal(str(h.avg_cost)))


def holding_today_cents(h: Holding) -> int:
    if h.pct_change is not None:
        pct = num(h.pct_change)
        if pct > -99:
            return int(round(holding_market_cents(h) * pct / (100 + pct)))
    if h.prev_close is not None:
        return int(round(num(h.quantity) * (num(h.latest_price) - num(h.prev_close)) * fx_rate(h.currency) * 100))
    return 0


def holding_dto(h: Holding, classes=None) -> dict:
    mv = holding_market_cents(h)
    cost = holding_cost_cents(h)
    today = holding_today_cents(h)
    cls = classes.get(h.asset_class_id) if classes else None
    return {
        "id": h.id, "account_id": h.account_id, "name": h.name, "code": h.code or "",
        "type": h.type, "type_label": HOLDING_TYPE_MAP.get(h.type, {}).get("label", h.type),
        "asset_class_id": h.asset_class_id,
        "asset_class_name": cls.name if cls else "", "asset_class_color": cls.color if cls else "#123D33",
        "asset_class_key": cls.key if cls else "",
        "quantity": num(h.quantity), "avg_cost": num(h.avg_cost), "latest_price": num(h.latest_price),
        "currency": h.currency or "CNY", "currency_label": CURRENCY_LABELS.get(h.currency, h.currency or "CNY"),
        "fx_rate": fx_rate(h.currency), "prev_close": num(h.prev_close) if h.prev_close is not None else None,
        "pct_change": num(h.pct_change) if h.pct_change is not None else None,
        "industry": h.industry or "", "quote_time": h.quote_time or "",
        "quote_kind": h.quote_kind or "manual", "quote_source": h.quote_source or "",
        "manual": bool(h.manual), "market_cents": mv, "cost_cents": cost,
        "today_pnl_cents": today, "total_pnl_cents": mv - cost,
        "weight_pct": 0.0,
    }


def build_holdings(ctx, *, visible_only=True, include_zero=False, shared_portfolio=False):
    classes = {c.id: c for c in ctx.db.query(AssetClass).filter(AssetClass.family_id == ctx.family_id).all()}
    accounts = {a.id: a for a in ctx.db.query(Account).filter(Account.family_id == ctx.family_id).all()}
    rows = ctx.db.query(Holding).filter(Holding.family_id == ctx.family_id).order_by(Holding.sort, Holding.id).all()
    out = []
    for h in rows:
        acc = accounts.get(h.account_id)
        if acc is None:
            continue
        if visible_only and not account_visible_to(acc, ctx):
            continue
        if shared_portfolio and (acc.visibility != 'shared' or not acc.include_in_networth):
            continue
        dto = holding_dto(h, classes)
        dto["account_name"] = acc.name
        dto["account_type"] = acc.type
        out.append(dto)
    total = sum(x["market_cents"] for x in out)
    for x in out:
        x["weight_pct"] = round(x["market_cents"] / total * 100, 2) if total else 0.0
    return [x for x in out if include_zero or x["market_cents"] != 0]


def compute_account_values(ctx, include_all=False):
    """返回全部（或可见）账户的估值与分组。"""
    accounts = ctx.db.query(Account).filter(Account.family_id == ctx.family_id).order_by(Account.sort, Account.id).all()
    if not include_all:
        accounts = [a for a in accounts if account_visible_to(a, ctx)]
    flows = account_flows(ctx.db, ctx.family_id)
    holdings = ctx.db.query(Holding).filter(Holding.family_id == ctx.family_id).all()
    mv_by_account = defaultdict(int)
    for h in holdings:
        mv_by_account[h.account_id] += holding_market_cents(h)
    out = []
    for a in accounts:
        grp = account_group(a)
        base = a.opening_balance_cents + flows.get(a.id, 0)
        rate = fx_rate(a.currency)
        if grp == "liability":
            value = int(round(a.opening_balance_cents * rate))
        elif grp == "investment":
            value = int(round(base * rate)) + mv_by_account.get(a.id, 0)
        else:
            value = int(round(base * rate))
        out.append({"account": a, "group": grp, "value_cents": value, "cash_component_cents": 0 if grp == "investment" else value})
    return out


def asset_overview(ctx) -> dict:
    db, fid = ctx.db, ctx.family_id
    all_accounts = db.query(Account).filter(Account.family_id == fid).all()
    all_holdings = db.query(Holding).filter(Holding.family_id == fid).all()
    included = {a.id for a in all_accounts if a.include_in_networth}
    all_holdings = [h for h in all_holdings if h.account_id in included]
    by_account = defaultdict(int)
    for h in all_holdings:
        by_account[h.account_id] += holding_market_cents(h)
    shared_accounts = {a.id for a in all_accounts if a.visibility == 'shared'}
    portfolio = [h for h in all_holdings if h.account_id in shared_accounts]
    holdings_mv = sum(holding_market_cents(h) for h in portfolio)
    flows = account_flows(db, fid)
    by_group = defaultdict(int)
    total_assets = 0
    total_liabilities = 0
    hidden_private_cents = 0
    hidden_private_count = 0
    cash_breakdown = defaultdict(int)
    for a in all_accounts:
        if not a.include_in_networth:
            continue
        grp = account_group(a)
        rate = fx_rate(a.currency)
        if grp == "liability":
            value = int(round(a.opening_balance_cents * rate))
            if a.include_in_networth:
                total_liabilities += value
            continue
        base = a.opening_balance_cents + flows.get(a.id, 0)
        value = int(round(base * rate)) + (by_account[a.id] if grp == "investment" else 0)
        if a.include_in_networth:
            total_assets += value
            by_group[grp] += value
        if account_hidden_from(a, ctx):
            hidden_private_cents += value
            hidden_private_count += 1
            if grp == "cash":
                cash_breakdown["保密账户"] += value
        else:
            if grp == "cash":
                cash_breakdown[ACCOUNT_TYPE_MAP.get(a.type, {}).get("label", "其他现金")] += value
    total_assets = int(total_assets)
    total_liabilities = int(total_liabilities)
    net_worth = total_assets - total_liabilities

    classes = db.query(AssetClass).filter(AssetClass.family_id == fid).order_by(AssetClass.sort, AssetClass.id).all()
    class_actual = defaultdict(int)
    for h in portfolio:
        class_actual[h.asset_class_id] += holding_market_cents(h)
    class_rows = []
    for c in classes:
        actual = class_actual.get(c.id, 0)
        class_rows.append({
            "id": c.id, "key": c.key, "name": c.name, "color": c.color, "builtin": bool(c.builtin),
            "expected_return": num(c.expected_return), "target_weight": num(c.target_weight),
            "actual_cents": actual, "actual_weight": round(actual / holdings_mv * 100, 2) if holdings_mv else 0.0,
        })

    inv_breakdown = defaultdict(int)
    for h in portfolio:
        label = HOLDING_TYPE_MAP.get(h.type, {}).get("label", "其他")
        if h.type == "etf":
            label = "公募基金"
        inv_breakdown[label] += holding_market_cents(h)

    def ring_rows(mapping, total, palette):
        items = sorted(mapping.items(), key=lambda kv: -kv[1])
        rows = []
        for i, (name, value) in enumerate(items):
            rows.append({"name": name, "value_cents": int(value), "pct": round(value / total * 100, 2) if total else 0.0, "color": palette[i % len(palette)]})
        return rows

    cash_rows = ring_rows(cash_breakdown, sum(cash_breakdown.values()), ["#B58B4A", "#6F8B7C", "#123D33", "#93A8B8", "#C2B49A", "#6C5B7B"])
    inv_rows = ring_rows(inv_breakdown, holdings_mv, ["#123D33", "#B58B4A", "#3F5D70", "#6F8B7C", "#6C5B7B", "#C2B49A"])
    group_rows = []
    for grp in CAST_GROUPS:
        val = int(by_group.get(grp, 0))
        group_rows.append({
            "key": grp, "name": ASSET_GROUP_LABELS[grp], "value_cents": val,
            "pct": round(val / total_assets * 100, 2) if total_assets else 0.0, "color": ASSET_GROUP_COLORS[grp],
        })

    latest_quote = ""
    for h in portfolio:
        if not h.manual and h.quote_time and h.quote_time > latest_quote:
            latest_quote = h.quote_time

    return {
        "total_assets_cents": total_assets, "total_liabilities_cents": total_liabilities,
        "net_worth_cents": net_worth, "portfolio_value_cents": int(holdings_mv),
        "account_count": sum(1 for a in all_accounts if account_visible_to(a,ctx)),
        "debt_ratio_pct": round(total_liabilities / total_assets * 100, 2) if total_assets else 0.0,
        "investable_ratio_pct": round(holdings_mv / total_assets * 100, 2) if total_assets else 0.0,
        "asset_groups": group_rows,
        "cash_rows": cash_rows, "cash_total_cents": sum(cash_breakdown.values()),
        "investment_rows": inv_rows, "investment_total_cents": int(holdings_mv),
        "classes": class_rows,
        "hidden_private_cents": int(hidden_private_cents), "has_hidden_private": bool(hidden_private_count),
        "latest_quote_time": latest_quote,
    }


def _holding_risk(h: Holding, class_obj: AssetClass = None) -> str:
    if class_obj:
        if class_obj.key == "equity":
            return "高风险"
        if class_obj.key == "bond":
            return "中风险"
        if class_obj.key == "cash":
            return "低风险"
        if class_obj.key == "alt":
            return "中风险"
        er = num(class_obj.expected_return)
        return "高风险" if er >= 6 else ("中风险" if er >= 3.5 else "低风险")
    if h.type in ("stock", "etf", "fund"):
        return "高风险"
    if h.type in ("wealth", "bond", "other"):
        return "中风险"
    return "低风险"


def _holding_liquidity(h: Holding) -> str:
    if h.type in ("cash",):
        return "高流动性"
    if h.type in ("stock", "etf", "fund", "bond"):
        return "中流动性"
    return "低流动性"


def pivot_view(ctx) -> dict:
    db, fid = ctx.db, ctx.family_id
    accounts = db.query(Account).filter(Account.family_id == fid).all()
    holdings = db.query(Holding).filter(Holding.family_id == fid).all()
    classes = {c.id: c for c in db.query(AssetClass).filter(AssetClass.family_id == fid).all()}
    members = {m["id"]: m for m in member_map(db, fid)}
    flows = account_flows(db, fid)
    holdings_by_acc = defaultdict(list)
    for h in holdings:
        holdings_by_acc[h.account_id].append(h)

    units = []  # 资产单元
    hidden_units = []
    hidden_account_ids = set()
    for a in accounts:
        grp = account_group(a)
        if grp == "liability" or not a.include_in_networth:
            continue
        hidden = account_hidden_from(a, ctx)
        if hidden:
            hidden_account_ids.add(a.id)
        owner = members.get(a.owner_user_id, {"name": "家庭成员", "avatar_color": "#123D33"})
        rate = fx_rate(a.currency)
        base_cents = int(round((a.opening_balance_cents + flows.get(a.id, 0)) * rate))
        hs = holdings_by_acc.get(a.id, [])
        if grp != "investment":
            if base_cents != 0:
                if grp == "property":
                    liq, risk = "低流动性", "中风险"
                elif grp == "other":
                    liq, risk = "低流动性", "低风险"
                else:
                    liq, risk = ("中流动性" if a.type == "deposit" else "高流动性"), "低风险"
                u = {
                    "value_cents": base_cents, "owner": owner["name"], "owner_color": owner["avatar_color"],
                    "currency": a.currency or "CNY", "liquidity": liq, "risk": risk, "hidden": hidden,
                    "name": a.name, "sub": ACCOUNT_TYPE_MAP[a.type]['label'],
                }
                (hidden_units if hidden else units).append(u)
        else:
            if base_cents != 0:
                u = {"name":a.name,"sub":"账户内现金", "value_cents": base_cents, "owner": owner["name"], "owner_color": owner["avatar_color"],
                     "currency": a.currency or "CNY", "liquidity": "高流动性", "risk": "低风险", "hidden": hidden}
                (hidden_units if hidden else units).append(u)
            for h in hs:
                mv = holding_market_cents(h)
                if mv == 0:
                    continue
                u = {
                    "value_cents": mv, "owner": owner["name"], "owner_color": owner["avatar_color"],
                    "currency": h.currency or "CNY", "liquidity": _holding_liquidity(h), "risk": _holding_risk(h, classes.get(h.asset_class_id)),
                    "name":h.name, "sub":a.name,
                    "hidden": hidden,
                }
                (hidden_units if hidden else units).append(u)

    hidden_total = sum(u["value_cents"] for u in hidden_units)
    total_assets = sum(u["value_cents"] for u in units) + hidden_total

    def aggregate(key, order=None, color_map=None, labels=None, hidden_label="保密"):
        acc = defaultdict(int)
        details = defaultdict(list)
        colors = {}
        for u in units:
            k = u[key]
            if labels and k in labels:
                k = labels[k]
            acc[k] += u["value_cents"]
            details[k].append({field:u[field] for field in ('name','sub','value_cents')})
            colors.setdefault(k, color_map.get(k, "#6F8B7C") if color_map else "#6F8B7C")
        keys = dict.fromkeys([k for k in (order or []) if k in acc] + list(acc))
        result = [{'name':k, 'value_cents':acc[k], 'color':colors[k],
                   'items':sorted(details[k],key=lambda x:-x['value_cents'])} for k in keys]
        if hidden_units:
            result.append({'name':hidden_label,'value_cents':hidden_total,'color':'#9daac1','private':True})
        for row in result:
            row['pct'] = round(row['value_cents']/total_assets*100,2) if total_assets else 0.0
        return result

    member_order = [m["name"] for m in members.values()]
    member_colors = {m["name"]: m["avatar_color"] for m in members.values()}
    currency_colors = {CURRENCY_LABELS.get(k, k): CURRENCY_COLORS.get(k, "#6F8B7C") for k in CURRENCY_LABELS}
    slices = {
        "member": aggregate("owner", member_order, member_colors, hidden_label="其他（保密）"),
        "currency": aggregate("currency", ["CNY", "HKD", "USD"], currency_colors, labels=CURRENCY_LABELS, hidden_label="保密"),
        "liquidity": aggregate("liquidity", ["高流动性", "中流动性", "低流动性"], LIQUIDITY_COLORS, hidden_label="保密"),
        "risk": aggregate("risk", ["低风险", "中风险", "高风险"], RISK_COLORS, hidden_label="保密"),
    }

    # 穿透视图
    comps_by_code = defaultdict(list)
    for c in db.query(FundComponent).filter(FundComponent.fund_code.in_([h.code for h in holdings if h.code])).all():
        comps_by_code[c.fund_code].append(c)
    account_by_id = {a.id: a for a in accounts}
    visible_holdings = [h for h in holdings if h.account_id in account_by_id and account_by_id[h.account_id].include_in_networth and not account_hidden_from(account_by_id[h.account_id], ctx)]
    asset_mix = defaultdict(float)
    industry_mix = defaultdict(float)
    stock_mix = defaultdict(float)
    fund_total = 0.0
    fund_with_comps = 0.0
    for h in visible_holdings:
        mv = holding_market_cents(h) / 100.0
        if mv <= 0:
            continue
        comps = comps_by_code.get(h.code, []) if h.code else []
        if comps:
            fund_total += mv
            fund_with_comps += mv
            for c in comps:
                w = num(c.weight) / 100.0 * mv
                if c.component_type == "asset":
                    asset_mix[c.name] += w
                elif c.component_type == "industry":
                    industry_mix[c.name] += w
                elif c.component_type == "stock":
                    stock_mix[c.name] += w
        elif h.type == "stock":
            asset_mix["权益"] += mv
            industry_mix[h.industry or "其他"] += mv
            stock_mix[h.name] += mv
        elif h.type in ("fund", "etf"):
            fund_total += mv
            asset_mix["权益" if classes.get(h.asset_class_id) and classes[h.asset_class_id].key == "equity" else "其他"] += mv
            industry_mix["未披露"] += mv
        elif h.type in ("wealth", "bond"):
            asset_mix["债券"] += mv
            industry_mix["固收理财"] += mv
        elif h.type == "cash":
            asset_mix["现金"] += mv
            industry_mix["现金管理"] += mv
        else:
            asset_mix["其他"] += mv
            industry_mix["其他"] += mv

    portfolio_value = sum(holding_market_cents(h) for h in visible_holdings)
    mix_total = sum(asset_mix.values()) or 1.0
    asset_colors = {"权益": "#123D33", "债券": "#B58B4A", "现金": "#6F8B7C", "其他": "#C2B49A"}
    asset_rows = [{"name": k, "value_cents": int(round(v * 100)), "pct": round(v / mix_total * 100, 2), "color": asset_colors.get(k, "#6C5B7B")}
                  for k, v in sorted(asset_mix.items(), key=lambda kv: -kv[1])]
    ind_total = sum(industry_mix.values()) or 1.0
    industries = [{"name": k, "value_cents": int(round(v * 100)), "pct": round(v / ind_total * 100, 2)} for k, v in sorted(industry_mix.items(), key=lambda kv: -kv[1])[:8]]
    top = sorted(stock_mix.items(), key=lambda kv: -kv[1])[:8]
    top_total = sum(v for _, v in top) or 1.0
    stocks = [{"name": k, "value_cents": int(round(v * 100)), "pct": round(v / mix_total * 100, 2), "portfolio_pct": round(v / mix_total * 100, 2)} for k, v in top]

    return {
        "total_assets_cents": int(total_assets),
        "hidden_private_cents": int(hidden_total), "has_hidden_private": bool(hidden_account_ids),
        "slices": slices,
        "lookthrough": {
            "portfolio_value_cents": int(portfolio_value),
            "asset_mix": asset_rows, "industries": industries, "top_stocks": stocks,
            "fund_count": sum(1 for h in visible_holdings if h.type in ("fund", "etf")),
            "direct_count": sum(1 for h in visible_holdings if h.type not in ("fund", "etf")),
            "disclosure_coverage_pct": round(fund_with_comps / fund_total * 100, 1) if fund_total else 0.0,
            "overall_coverage_pct": round(sum(v for k, v in asset_mix.items()) * 100 / portfolio_value * 100, 1) if portfolio_value else 0.0,
            "as_of": max((h.quote_time for h in visible_holdings if h.quote_time), default=""),
        },
    }
