import re
from collections import defaultdict
from datetime import date, timedelta

from .categories import catalog
from .constants import EXPENSE_CATS, INCOME_CATS
from .finance import member_map, report_amount
from .models import Account
from .ledger_service import visible_transactions

CATEGORY_KEYWORDS = [
    ("餐饮美食", ["外卖", "午饭", "晚饭", "早饭", "早餐", "午餐", "晚餐", "吃饭", "咖啡", "奶茶", "买菜", "超市", "生鲜", "水果", "零食", "聚餐", "火锅", "餐厅", "瑞幸", "星巴克"]),
    ("交通出行", ["地铁", "公交", "打车", "滴滴", "高德", "加油", "停车", "机票", "火车", "高铁", "出行"]),
    ("居住生活", ["房贷", "房租", "物业", "水费", "电费", "燃气", "水电", "家居", "日用", "维修", "家政"]),
    ("购物消费", ["衣服", "鞋", "包", "数码", "手机", "家电", "美妆", "护肤", "购物", "淘宝", "京东", "拼多多"]),
    ("子女教育", ["学费", "兴趣班", "补课", "文具", "绘本", "亲子", "孩子", "小满"]),
    ("医疗健康", ["医院", "挂号", "买药", "药房", "门诊", "体检", "保健", "健身", "运动"]),
    ("休闲娱乐", ["电影", "演出", "旅行", "旅游", "度假", "游戏", "会员", "聚会", "KTV", "娱乐"]),
    ("人情往来", ["红包", "礼物", "孝敬", "请客", "送礼", "份子"]),
    ("金融保险", ["保险", "保费", "手续费", "利息"]),
    ("学习成长", ["课程", "培训", "买书", "书籍", "订阅", "学习"]),
]
SUB_KEYWORDS = {
    "外卖": ("餐饮美食", "外卖"), "咖啡": ("餐饮美食", "咖啡奶茶"), "奶茶": ("餐饮美食", "咖啡奶茶"),
    "买菜": ("餐饮美食", "买菜"), "超市": ("餐饮美食", "买菜"), "餐厅": ("餐饮美食", "餐厅聚餐"),
    "聚餐": ("餐饮美食", "餐厅聚餐"), "火锅": ("餐饮美食", "餐厅聚餐"), "水果": ("餐饮美食", "零食水果"),
    "地铁": ("交通出行", "地铁公交"), "公交": ("交通出行", "地铁公交"), "打车": ("交通出行", "打车"),
    "滴滴": ("交通出行", "打车"), "加油": ("交通出行", "加油停车"), "停车": ("交通出行", "加油停车"),
    "机票": ("交通出行", "机票火车"), "高铁": ("交通出行", "机票火车"), "火车": ("交通出行", "机票火车"),
    "房贷": ("居住生活", "房贷还款"), "房租": ("居住生活", "房租物业"), "物业": ("居住生活", "房租物业"),
    "水电": ("居住生活", "水电燃气"), "电费": ("居住生活", "水电燃气"), "水费": ("居住生活", "水电燃气"),
    "燃气": ("居住生活", "水电燃气"), "日用": ("居住生活", "家居日用"),
    "衣服": ("购物消费", "服饰鞋包"), "鞋": ("购物消费", "服饰鞋包"),
    "数码": ("购物消费", "数码家电"), "家电": ("购物消费", "数码家电"), "美妆": ("购物消费", "美妆个护"),
    "学费": ("子女教育", "学费"), "兴趣班": ("子女教育", "兴趣班"), "文具": ("子女教育", "书籍文具"),
    "医院": ("医疗健康", "门诊购药"), "买药": ("医疗健康", "门诊购药"), "药房": ("医疗健康", "门诊购药"),
    "体检": ("医疗健康", "体检保健"), "健身": ("医疗健康", "运动健身"),
    "电影": ("休闲娱乐", "电影演出"), "旅行": ("休闲娱乐", "旅行度假"), "旅游": ("休闲娱乐", "旅行度假"),
    "游戏": ("休闲娱乐", "游戏会员"), "会员": ("休闲娱乐", "游戏会员"), "聚会": ("休闲娱乐", "聚会娱乐"),
    "红包": ("人情往来", "礼物红包"), "礼物": ("人情往来", "礼物红包"), "保险": ("金融保险", "保险保费"),
    "课程": ("学习成长", "课程培训"), "培训": ("学习成长", "课程培训"),
}


def _extract_amount(text: str):
    cleaned = re.sub(r"\d{4}\s*年", " ", text)
    cleaned = re.sub(r"\d{1,2}\s*月\s*\d{1,2}\s*[日号]?", " ", cleaned)
    cleaned = re.sub(r"\d{1,2}\s*[日号](?=\s|$)", " ", cleaned)
    cleaned = re.sub(r"\d{1,2}\s*月", " ", cleaned)
    m = re.search(r"(\d+)\s*块\s*(\d)(?!\d)", cleaned)
    if m:
        return float(f"{m.group(1)}.{m.group(2)}")
    m = re.search(r"(?:¥|￥|rmb|RMB)?\s*(\d+(?:\.\d+)?)\s*(?:元|块钱|块|圆|rmb|RMB)?", cleaned)
    if m:
        try:
            return float(m.group(1))
        except ValueError:
            return None
    return None


def _extract_date(text: str, today: date) -> date:
    if "前天" in text:
        return today - timedelta(days=2)
    if "昨天" in text:
        return today - timedelta(days=1)
    if "今天" in text:
        return today
    m = re.search(r"(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?", text)
    if m:
        try:
            d = date(today.year, int(m.group(1)), int(m.group(2)))
            return d
        except ValueError:
            pass
    m = re.search(r"(\d{1,2})\s*[日号]", text)
    if m:
        try:
            return date(today.year, today.month, int(m.group(1)))
        except ValueError:
            pass
    return today


def parse_transaction_text(text: str, today: date, members: list, accounts: list, current_user, expense_cats=None, income_cats=None) -> dict:
    expense_cats = expense_cats if expense_cats is not None else EXPENSE_CATS
    income_cats = income_cats if income_cats is not None else INCOME_CATS
    expense_names = {c["name"] for c in expense_cats}
    income_names = {c["name"] for c in income_cats}
    expense_subs = {c["name"]: set(c.get("subs") or []) for c in expense_cats}
    income_subs = {c["name"]: set(c.get("subs") or []) for c in income_cats}
    text = (text or "").strip()
    amount = _extract_amount(text) or 0.0
    if "报销" in text:
        tx_type = "报销"
    elif any(k in text for k in ["转账", "转给", "转到"]):
        tx_type = "转账"
    elif any(k in text for k in ["借出", "还钱", "借了", "还款"]):
        tx_type = "借还"
    elif any(k in text for k in ["收入", "工资", "到账", "奖金", "分红", "利息", "红包收到", "退款"]):
        tx_type = "收入"
    else:
        tx_type = "支出"

    if tx_type == "收入":
        category1 = "其他收入"
        category2 = sorted(income_subs.get("其他收入") or ["其他"])[0]
        for c in income_cats:
            if c["name"] in text:
                category1, category2 = c["name"], (c.get("subs") or [""])[0]
                break
        for kw, (c1, c2) in [("工资", ("工资薪金", "工资")), ("奖金", ("工资薪金", "奖金")), ("分红", ("投资理财", "基金分红")),
                             ("利息", ("投资理财", "利息收入")), ("报销", ("报销退款", "报销")), ("退款", ("报销退款", "退款")),
                             ("压岁钱", ("礼金馈赠", "压岁金"))]:
            if kw in text and c1 in income_names and c2 in income_subs.get(c1, set()):
                category1, category2 = c1, c2
                break
        if tx_type == "报销" and "报销退款" in income_names:
            category1 = "报销退款"
            subs_r = sorted(income_subs.get("报销退款") or [""])
            category2 = "报销" if "报销" in subs_r else (subs_r[0] if subs_r else "")
    else:
        category1 = "其他支出"
        category2 = sorted(expense_subs.get("其他支出") or ["其他"])[0]
        for kw, (c1, c2) in SUB_KEYWORDS.items():
            if kw in text and c1 in expense_names and c2 in expense_subs.get(c1, set()):
                category1, category2 = c1, c2
                break
        else:
            for c1, kws in CATEGORY_KEYWORDS:
                if c1 in expense_names and any(k in text for k in kws):
                    category1 = c1
                    category2 = sorted(expense_subs.get(c1) or ["其他"])[0]
                    break
        for kw, (c1, c2) in SUB_KEYWORDS.items():
            if kw in text and c1 == category1 and c2 in expense_subs.get(c1, set()):
                category2 = c2
                break

    member_id = current_user.id
    member_name = current_user.name
    for m in members:
        if m["name"] in text:
            member_id = m["id"]
            member_name = m["name"]
            break

    shared = not any(k in text for k in ["个人", "自己", "私房", "我自己的"])
    note = text[:60]
    account = None
    if "私房" in text:
        account = next((a for a in accounts if a.visibility == "private" and a.owner_user_id == member_id), None)
    if account is None:
        if "微信" in text:
            account = next((a for a in accounts if "微信" in a.name), None)
        elif "支付宝" in text or "余额宝" in text:
            account = next((a for a in accounts if "支付宝" in a.name or "余额宝" in a.name), None)
        elif "现金" in text:
            account = next((a for a in accounts if a.type == "cash"), None)
    if account is None:
        account = next((a for a in accounts if a.owner_user_id == current_user.id), None) or (accounts[0] if accounts else None)

    return {
        "type": tx_type, "amount": round(amount, 2), "category1": category1, "category2": category2,
        "date": _extract_date(text, today).isoformat(), "note": note,
        "shared": shared, "member_id": member_id, "member_name": member_name,
        "account_id": account.id if account else None, "account_name": account.name if account else "",
        "to_account_id": None, "recurring": False, "text": text,
    }


def query_ledger_text(text: str, ctx, today: date) -> dict:
    text = (text or "").strip()
    expense_cats = catalog(ctx.db, ctx.family_id, "expense") or EXPENSE_CATS
    income_cats = catalog(ctx.db, ctx.family_id, "income") or INCOME_CATS
    accounts = {a.id:a for a in ctx.db.query(Account).filter(Account.family_id==ctx.family_id)}
    rows = visible_transactions(ctx,accounts)
    start = date(today.year, today.month, 1)
    import calendar
    end = date(today.year, today.month, calendar.monthrange(today.year, today.month)[1])
    label = f"{today.year}年{today.month}月"
    if "上月" in text or "上个月" in text:
        y, m = (today.year - 1, 12) if today.month == 1 else (today.year, today.month - 1)
        start = date(y, m, 1)
        end = date(y, m, calendar.monthrange(y, m)[1])
        label = f"{y}年{m}月"
    elif "今年" in text or "本年" in text:
        start, end, label = date(today.year, 1, 1), date(today.year, 12, 31), f"{today.year}年"
    elif "去年" in text:
        start, end, label = date(today.year - 1, 1, 1), date(today.year - 1, 12, 31), f"{today.year - 1}年"
    scope = [t for t in rows if start <= t.date <= end]

    all_cats = expense_cats + income_cats
    all_names = {c["name"] for c in all_cats}
    category = None
    for c in all_cats:
        if c["name"] in text:
            category = c["name"]
            break
    if not category:
        for c in all_cats:
            short = c["name"][:2]
            if len(short) == 2 and short != "其他" and short in text:
                category = c["name"]
                break
    valid_subs = {s for c in all_cats for s in (c.get("subs") or [])}
    for kw, (c1, c2) in SUB_KEYWORDS.items():
        if kw in text and c1 in all_names and c2 in valid_subs and (not category or c1==category):
            category = c1
            scope = [t for t in scope if t.category2==c2]
            label += ' · '+c2
            break
    if category and not any(kw in text for kw in SUB_KEYWORDS):
        scope = [t for t in scope if t.category1 == category]

    is_income = any(k in text for k in ["收入", "赚了", "挣了"]) or category in {c['name'] for c in income_cats}
    if is_income:
        scope = [t for t in scope if t.type in ('收入','报销')]
        total = sum(report_amount(t,accounts) for t in scope)
        title = f"{label}{(' · ' + category) if category else ''}收入"
    elif "结余" in text or "存下" in text or "省下" in text:
        inc = sum(report_amount(t,accounts) for t in scope if t.type in ("收入", "报销"))
        exp = sum(report_amount(t,accounts) for t in scope if t.type == "支出")
        total = inc - exp
        title = f"{label}结余"
    elif any(k in text for k in ["谁花", "谁最", "成员"]):
        by = defaultdict(int)
        for t in scope:
            if t.type == "支出":
                by[t.member_id] += report_amount(t,accounts)
        members = {m["id"]: m["name"] for m in member_map(ctx.db, ctx.family_id)}
        ordered = sorted(by.items(), key=lambda kv: -kv[1])
        lines = [{"label": members.get(mid, "-"), "value_cents": val} for mid, val in ordered[:5]]
        top_name, top_val = (members.get(ordered[0][0], "-"), ordered[0][1]) if ordered else ("-", 0)
        return {"title": f"{label} · 谁花得最多", "value_cents": top_val,
                "sub": f"{top_name} 支出最多，共 {len(scope)} 笔流水中按成员汇总", "lines": lines}
    else:
        scope = [t for t in scope if t.type == '支出']
        total = sum(report_amount(t,accounts) for t in scope)
        title = f"{label}{(' · ' + category) if category else ''}支出"

    n = len(scope)
    sub = f"统计范围：{label} · 共 {n} 笔相关流水"
    if category:
        sub += f" · 分类「{category}」"
    lines = []
    by_cat = defaultdict(int)
    for t in scope:
        if (is_income and t.type in ('收入','报销')) or (not is_income and t.type == "支出"):
            by_cat[t.category1] += report_amount(t,accounts)
    for c, v in sorted(by_cat.items(), key=lambda kv: -kv[1])[:4]:
        lines.append({"label": c, "value_cents": v})
    return {"title": title, "value_cents": total, "sub": sub, "lines": lines}
