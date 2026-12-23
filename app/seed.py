import calendar
import random
import sys
from datetime import date, timedelta
from decimal import Decimal

from .audit import log_audit
from .constants import BUILTIN_CLASSES, GOAL_COLORS
from .config import BOOTSTRAP_ADMIN_EMAIL, BOOTSTRAP_ADMIN_NAME, BOOTSTRAP_ADMIN_PASSWORD, BOOTSTRAP_FAMILY_NAME
from .database import Base, SessionLocal, engine
from .deps import Ctx
from .finance import account_flows, holding_market_cents
from .models import (
    Account, AiPlan, AssetClass, AssetSubclass, AuditLog, Budget, BudgetSetting, Family, FundComponent, Goal, Holding,
    Membership, NetWorthSnapshot, Quote, RebalanceTask, Transaction, User,
)
from .security import hash_password

DEMO_PASSWORD = "demo1234"
DEMO_EMAILS = (
    "linchuan@coledger.local", "sumin@coledger.local", "suyue@coledger.local",
    "xiaoman@coledger.local", "zhanglv@coledger.local",
)
QUOTE_TIME = "2026-12-17 10:54"
NAV_TIME = "2026-12-16"

SNAPSHOT_QUOTES = {
    "510300.SH": ("沪深300ETF", 4.075, 4.071, 0.1, QUOTE_TIME, "realtime"),
    "513100.SH": ("纳指100ETF", 2.315, 2.275, 1.76, QUOTE_TIME, "realtime"),
    "600519.SH": ("贵州茅台", 1516.84, 1514.0, 0.19, QUOTE_TIME, "realtime"),
    "00700.HK": ("腾讯控股", 340.4, 342.4, -0.58, QUOTE_TIME, "realtime"),
    "005827.OF": ("易方达蓝筹精选", 1.3811, 1.3867, -0.404, NAV_TIME, "nav"),
    "003095.OF": ("中欧医疗健康A", 1.8351, 1.8145, 1.135, NAV_TIME, "nav"),
    "217022.OF": ("招商产业债券A", 1.87, 1.8704, -0.021, NAV_TIME, "nav"),
}

FUND_COMPONENTS = {
    "005827.OF": {
        "asset": [("权益", 88), ("债券", 5), ("现金", 7)],
        "industry": [("食品饮料", 30), ("医药生物", 18), ("传媒互联网", 15), ("银行", 12), ("其他", 25)],
        "stock": [("贵州茅台", 9.2), ("腾讯控股", 8.5), ("五粮液", 7.8), ("泸州老窖", 6.4), ("招商银行", 5.2), ("美团", 4.1)],
    },
    "003095.OF": {
        "asset": [("权益", 89), ("债券", 3), ("现金", 8)],
        "industry": [("医药生物", 92), ("其他", 8)],
        "stock": [("药明康德", 9.8), ("恒瑞医药", 8.6), ("迈瑞医疗", 7.9), ("爱尔眼科", 6.2), ("片仔癀", 4.8)],
    },
    "217022.OF": {
        "asset": [("债券", 92), ("现金", 8)],
        "industry": [("利率债", 45), ("信用债", 35), ("可转债", 12), ("其他", 8)],
        "stock": [],
    },
    "510300.SH": {
        "asset": [("权益", 98), ("现金", 2)],
        "industry": [("银行", 22), ("食品饮料", 12), ("电子", 11), ("电力设备", 10), ("医药生物", 9), ("非银金融", 8), ("其他", 28)],
        "stock": [("贵州茅台", 4.2), ("宁德时代", 3.1), ("招商银行", 2.8), ("中国平安", 2.5), ("五粮液", 2.2)],
    },
    "513100.SH": {
        "asset": [("权益", 97), ("现金", 3)],
        "industry": [("信息技术", 58), ("通信服务", 15), ("可选消费", 15), ("医疗保健", 8), ("其他", 4)],
        "stock": [("英伟达", 8.5), ("苹果", 7.8), ("微软", 7.2), ("亚马逊", 4.5), ("谷歌", 4.0), ("Meta", 3.5)],
    },
}


def seed(db):
    rng = random.Random(20261217)
    today = date.today()
    pw = hash_password(DEMO_PASSWORD)

    family = Family(name="林家 · 家庭账本", base_currency="CNY", cpi_rate=2.6)
    db.add(family)
    db.flush()
    fid = family.id
    from .categories import ensure_family_categories
    ensure_family_categories(db, fid)

    people = [
        ("林川", "linchuan@coledger.local", "owner", "#4C7DFF"),
        ("苏敏", "sumin@coledger.local", "admin", "#FFB547"),
        ("苏悦", "suyue@coledger.local", "member", "#22C7B8"),
        ("林小满", "xiaoman@coledger.local", "kid", "#9B8CFF"),
        ("张律", "zhanglv@coledger.local", "advisor", "#38BDF8"),
    ]
    users = {}
    for i, (name, email, role, color) in enumerate(people):
        u = User(email=email, name=name, password_hash=pw, avatar_color=color)
        db.add(u)
        db.flush()
        users[name] = u
        db.add(Membership(family_id=fid, user_id=u.id, role=role))
    db.flush()

    classes = {}
    for i, c in enumerate(BUILTIN_CLASSES):
        ac = AssetClass(family_id=fid, key=c["key"], name=c["name"], color=c["color"],
                        expected_return=c["expected_return"], target_weight=c["target_weight"], builtin=True, sort=c["sort"])
        db.add(ac)
        db.flush()
        classes[c["key"]] = ac

    # ---------- 账户 ----------
    accounts = {}
    account_defs = [
        ("招行储蓄卡 · 日常", "bank", "bank", "招商银行", "CNY", "shared", "林川", 98_400_00, 1, "家庭日常收支主账户"),
        ("微信零钱", "ewallet", "cash", "微信支付", "CNY", "shared", "林川", 8_400_00, 2, ""),
        ("支付宝 · 余额宝", "ewallet", "cash", "支付宝", "CNY", "shared", "苏敏", 96_000_00, 3, "货币基金，T+0 可用"),
        ("定期存款", "deposit", "cash", "招商银行", "CNY", "shared", "林川", 300_000_00, 4, "三年期定期，2027-06 到期"),
        ("应急现金", "cash", "cash", "家庭现金", "CNY", "shared", "苏敏", 12_000_00, 5, "家庭应急备用金"),
        ("苏敏 · 私房钱", "cash", "cash", "个人现金", "CNY", "private", "苏敏", 48_000_00, 6, "仅苏敏本人可见，家庭汇总计入保密桶"),
        ("林小满 · 零花", "ewallet", "cash", "微信零钱", "CNY", "private", "林小满", 3_200_00, 7, "财商账户，仅本人与本人流水可见"),
        ("平安证券 · A股", "investment", "investment", "平安证券", "CNY", "shared", "林川", 0, 10, ""),
        ("招商银行 · 基金", "investment", "investment", "招商银行", "CNY", "shared", "苏敏", 0, 11, ""),
        ("招银理财 · 稳健", "investment", "investment", "招商银行", "CNY", "shared", "林川", 0, 12, ""),
        ("富途证券 · 港股", "investment", "investment", "富途证券", "CNY", "shared", "林川", 0, 13, ""),
        ("自住房产", "property", "asset", "不动产", "CNY", "shared", "林川", 3_400_000_00, 20, "2021 年购入，按周边成交价年更"),
        ("家用车", "other", "asset", "车辆", "CNY", "shared", "林川", 130_000_00, 21, "按二手车估值年更"),
        ("住房公积金", "other", "asset", "公积金中心", "CNY", "shared", "林川", 180_000_00, 22, ""),
        ("保单现金价值", "other", "asset", "保险", "CNY", "shared", "苏敏", 80_000_00, 23, "重疾 + 寿险现金价值"),
        ("住房按揭贷款", "liability", "liability", "招商银行", "CNY", "shared", "林川", 985_000_00, 30, "等额本息，剩余 18 年"),
    ]
    for name, typ, group, inst, cur, vis, owner, opening, sort, note in account_defs:
        a = Account(family_id=fid, name=name, type=typ, institution=inst, currency=cur, opening_balance_cents=opening,
                    visibility=vis, owner_user_id=users[owner].id, include_in_networth=True, note=note, sort=sort)
        db.add(a)
        db.flush()
        accounts[key_of(name)] = a
        setattr(a, "_seed_group", group)

    # ---------- 行情快照 ----------
    for code, (name, price, prev, pct, qt, kind) in SNAPSHOT_QUOTES.items():
        db.add(Quote(code=code, name=name, price=price, prev_close=prev, pct=pct, quote_time=qt, kind=kind,
                     source="妙想（东方财富）"))

    # ---------- 持仓 ----------
    holding_defs = [
        ("沪深300ETF", "510300.SH", "etf", "平安证券 · A股", "equity", 78500, 3.62, 4.075, "CNY", "", False, 1),
        ("纳指100ETF", "513100.SH", "etf", "平安证券 · A股", "equity", 34500, 2.25, 2.315, "CNY", "", False, 2),
        ("贵州茅台", "600519.SH", "stock", "平安证券 · A股", "equity", 150, 1220.0, 1516.84, "CNY", "食品饮料", False, 3),
        ("易方达蓝筹精选", "005827.OF", "fund", "招商银行 · 基金", "equity", 178000, 1.45, 1.3811, "CNY", "", False, 4),
        ("中欧医疗健康A", "003095.OF", "fund", "招商银行 · 基金", "equity", 99000, 1.92, 1.8351, "CNY", "", False, 5),
        ("招商产业债券A", "217022.OF", "fund", "招商银行 · 基金", "bond", 74800, 1.76, 1.87, "CNY", "", False, 6),
        ("腾讯控股", "00700.HK", "stock", "富途证券 · 港股", "equity", 280, 245.0, 340.4, "HKD", "传媒互联网", False, 7),
        ("招银理财 · 稳健增利", "", "wealth", "招银理财 · 稳健", "bond", 1, 410000.0, 420000.0, "CNY", "固收理财", True, 8),
    ]
    for name, code, typ, acc_name, cls_key, qty, avg, price, cur, industry, manual, sort in holding_defs:
        q = SNAPSHOT_QUOTES.get(code)
        h = Holding(
            family_id=fid, account_id=accounts[key_of(acc_name)].id, name=name, code=code, type=typ,
            asset_class_id=classes[cls_key].id, quantity=qty, avg_cost=avg, latest_price=price, currency=cur,
            prev_close=q[2] if q else None, pct_change=q[3] if q else None, industry=industry,
            quote_time=(today.isoformat() if manual else (q[4] if q else "")),
            quote_kind=("manual" if manual else (q[5] if q else "snapshot")),
            quote_source=("手动估值" if manual else "妙想（东方财富）"), manual=manual, sort=sort,
        )
        db.add(h)
    db.flush()

    for code, groups in FUND_COMPONENTS.items():
        for ctype, rows in groups.items():
            for name, w in rows:
                db.add(FundComponent(fund_code=code, component_type=ctype, name=name, weight=w))

    # ---------- 目标 / 预算 ----------
    goals = [
        ("子女教育金", 1_200_000_00, 816_000_00, date(2032, 9, 1), 6_200_00, 4.5, 1),
        ("换房首付", 1_500_000_00, 615_000_00, date(2029, 6, 1), 13_500_00, 4.5, 2),
        ("退休储备", 5_000_000_00, 1_680_000_00, date(2045, 1, 1), 9_000_00, 4.5, 3),
        ("环球旅行", 150_000_00, 132_000_00, date(2027, 2, 1), 9_000_00, 2.0, 4),
    ]
    for name, target, saved, dt, monthly, rate, sort in goals:
        db.add(Goal(family_id=fid, name=name, target_cents=target, saved_cents=saved, target_date=dt,
                    monthly_cents=monthly, rate=rate, sort=sort,
                    color=GOAL_COLORS[(sort - 1) % len(GOAL_COLORS)]))

    budget_defs = [
        ("餐饮美食", 4_500), ("交通出行", 1_500), ("居住生活", 12_000), ("购物消费", 3_500),
        ("子女教育", 4_000), ("医疗健康", 1_500), ("休闲娱乐", 2_000), ("人情往来", 2_000),
        ("学习成长", 1_000), ("其他支出", 2_000),
    ]
    for cat, amt in budget_defs:
        db.add(Budget(family_id=fid, category1=cat, category2="", amount_cents=amt * 100))
    db.add(BudgetSetting(family_id=fid, total_cents=40_000 * 100))

    # ---------- 流水 ----------
    tx_list = []

    def add_tx(d, typ, cents, c1, c2, acc_name, member_name, shared=True, note="", recurring=False):
        if d > today:
            return
        tx_list.append(Transaction(
            family_id=fid, type=typ, amount_cents=int(cents), category1=c1, category2=c2,
            account_id=accounts[key_of(acc_name)].id,
            to_account_id=accounts[key_of(note.split("|TO|")[1])].id if "|TO|" in note else None,
            member_id=users[member_name].id, created_by=users[member_name].id if member_name != "张律" else users["林川"].id,
            shared=shared, date=d, note=note.split("|TO|")[0][:160], recurring=recurring,
        ))

    adults = ["林川", "林川", "林川", "苏敏", "苏敏", "苏敏", "苏悦"]
    shared_accs = ["招行储蓄卡 · 日常"] * 5 + ["支付宝 · 余额宝"] * 3 + ["微信零钱"] * 2

    templates = [
        ("餐饮美食", "外卖", 2800, 6800, 2, 4, 1.0),
        ("餐饮美食", "买菜", 8000, 26000, 1, 3, 1.0),
        ("餐饮美食", "咖啡奶茶", 1800, 4500, 1, 3, 1.0),
        ("餐饮美食", "餐厅聚餐", 18000, 46000, 0, 1, 0.7),
        ("餐饮美食", "零食水果", 3000, 9000, 1, 2, 1.0),
        ("交通出行", "地铁公交", 600, 1400, 1, 3, 1.0),
        ("交通出行", "打车", 2600, 7800, 1, 2, 0.9),
        ("交通出行", "加油停车", 24000, 46000, 0, 1, 0.5),
        ("居住生活", "家居日用", 5000, 26000, 1, 2, 1.0),
        ("购物消费", "服饰鞋包", 18000, 72000, 0, 1, 0.6),
        ("购物消费", "数码家电", 22000, 160000, 0, 1, 0.25),
        ("购物消费", "美妆个护", 12000, 52000, 0, 1, 0.5),
        ("购物消费", "其他购物", 5000, 22000, 0, 1, 0.5),
        ("子女教育", "兴趣班", 80000, 128000, 1, 1, 1.0),
        ("子女教育", "书籍文具", 4500, 18000, 0, 2, 0.8),
        ("子女教育", "亲子活动", 12000, 38000, 0, 1, 0.5),
        ("医疗健康", "门诊购药", 5000, 32000, 0, 1, 0.45),
        ("医疗健康", "运动健身", 9000, 32000, 0, 1, 0.35),
        ("休闲娱乐", "电影演出", 8000, 24000, 0, 1, 0.45),
        ("休闲娱乐", "游戏会员", 2800, 9900, 0, 1, 0.6),
        ("休闲娱乐", "聚会娱乐", 12000, 45000, 0, 1, 0.4),
        ("人情往来", "礼物红包", 18000, 80000, 0, 1, 0.35),
        ("人情往来", "孝敬长辈", 50000, 150000, 0, 1, 0.22),
        ("学习成长", "课程培训", 30000, 110000, 0, 1, 0.2),
        ("学习成长", "书籍订阅", 4000, 14000, 0, 1, 0.4),
        ("居住生活", "维修家政", 12000, 50000, 0, 1, 0.12),
    ]

    y, m = 2024, 1
    while (y, m) <= (today.year, today.month):
        last_day = calendar.monthrange(y, m)[1]
        if (y, m) == (today.year, today.month):
            last_day = min(last_day, today.day)
        d10 = date(y, m, min(10, last_day))
        # 工资
        add_tx(d10, "收入", 28000_00, "工资薪金", "工资", "招行储蓄卡 · 日常", "林川", True, "林川工资", True)
        add_tx(d10, "收入", 13000_00, "工资薪金", "工资", "招行储蓄卡 · 日常", "苏敏", True, "苏敏工资", True)
        add_tx(d10, "收入", 5000_00, "工资薪金", "工资", "招行储蓄卡 · 日常", "苏悦", True, "苏悦工资", True)
        if m == 1 and last_day >= 20:
            add_tx(date(y, 1, 20), "收入", 30000_00, "工资薪金", "奖金", "招行储蓄卡 · 日常", "林川", True, "年度奖金")
            add_tx(date(y, 1, 20), "收入", 10000_00, "工资薪金", "奖金", "招行储蓄卡 · 日常", "苏敏", True, "年度奖金")
        if m == 7 and last_day >= 12:
            add_tx(date(y, 7, 12), "收入", 28000_00, "投资理财", "基金分红", "支付宝 · 余额宝", "林川", True, "基金分红")
        # 房贷
        if last_day >= 25:
            add_tx(date(y, m, 25), "支出", 8650_00, "居住生活", "房贷还款", "招行储蓄卡 · 日常", "林川", True, "房贷月供", True)
        # 日常固定
        if last_day >= 8:
            add_tx(date(y, m, 8), "支出", rng.randint(26000, 46000), "居住生活", "水电燃气", "招行储蓄卡 · 日常", "苏敏", True, "水电燃气缴费", False)
        # 每月私房钱 & 零花钱
        if last_day >= 5:
            add_tx(date(y, m, 5), "转账", 1500_00, "转账", "", "招行储蓄卡 · 日常", "苏敏", False, "每月私房钱|TO|苏敏 · 私房钱")
            add_tx(date(y, m, 5), "支出", rng.randint(6000, 36000), "餐饮美食" if rng.random() < 0.5 else "购物消费",
                   "咖啡奶茶" if rng.random() < 0.5 else "美妆个护", "苏敏 · 私房钱", "苏敏", False, "个人小确幸")
        if last_day >= 1:
            add_tx(date(y, m, 1), "转账", 500_00, "转账", "", "招行储蓄卡 · 日常", "林小满", False, "零花钱|TO|林小满 · 零花")
            add_tx(date(y, m, min(6, last_day)), "支出", rng.randint(800, 3200), "餐饮美食", "零食水果", "林小满 · 零花", "林小满", False, "放学小零食")
            if last_day >= 12:
                add_tx(date(y, m, min(12, last_day)), "支出", rng.randint(1200, 5800), "子女教育", "书籍文具", "林小满 · 零花", "林小满", False, "文具 / 课外书")
            if last_day >= 20:
                add_tx(date(y, m, min(20, last_day)), "支出", rng.randint(1500, 6800), "休闲娱乐", "游戏会员" if rng.random() < 0.5 else "电影演出",
                       "林小满 · 零花", "林小满", False, "周末娱乐")
        # 浮动支出
        for cat1, cat2, lo, hi, nlo, nhi, prob in templates:
            n = rng.randint(nlo, nhi)
            if n == 0 and rng.random() < prob:
                n = 1
            for _ in range(n):
                day = rng.randint(1, last_day)
                amt = rng.randint(lo, hi)
                member = "林小满" if cat1 == "子女教育" and rng.random() < 0.6 else rng.choice(adults)
                if member == "苏敏" and cat1 in ("餐饮美食", "购物消费") and rng.random() < 0.12 and last_day >= 5:
                    acc = "苏敏 · 私房钱"
                    shared = False
                else:
                    acc = rng.choice(shared_accs)
                    shared = True
                add_tx(date(y, m, day), "支出", amt, cat1, cat2, acc, member, shared, cat2)
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)

    # 12 月餐饮预算对齐到约 92%
    dec_start = date(today.year, today.month, 1)
    private_ids = {a.id for a in accounts.values() if a.visibility == "private"}
    dec_dining = sum(t.amount_cents for t in tx_list if t.date >= dec_start and t.type == "支出" and t.category1 == "餐饮美食" and t.account_id not in private_ids)
    if dec_dining < 4_140_00:
        tx_list.append(Transaction(
            family_id=fid, type="支出", amount_cents=4_140_00 - dec_dining, category1="餐饮美食", category2="餐厅聚餐",
            account_id=accounts[key_of("招行储蓄卡 · 日常")].id, member_id=users["林川"].id, created_by=users["林川"].id,
            shared=True, date=min(today, date(today.year, today.month, 14)), note="周末家庭聚餐", recurring=False,
        ))
    db.add_all(tx_list)
    db.flush()

    # 调整现金账户期初余额，使演示数据落在目标余额（同时保证净资产约 506.8 万）
    flows = account_flows(db, fid)
    holdings_mv = 0
    for h in db.query(Holding).filter(Holding.family_id == fid).all():
        holdings_mv += holding_market_cents(h)
    property_value = sum(a.opening_balance_cents for a in accounts.values() if a.type == "property")
    other_value = sum(a.opening_balance_cents for a in accounts.values() if a.type == "other")
    liabilities = sum(a.opening_balance_cents for a in accounts.values() if a.type == "liability")
    target_net = 5_068_000_00
    target_assets = target_net + liabilities
    target_cash_total = target_assets - property_value - other_value - holdings_mv
    non_zh = sum(a.opening_balance_cents for name, a in accounts.items() if a.type in ("bank", "ewallet", "cash", "deposit") and name != "招行储蓄卡 · 日常")
    for name, a in accounts.items():
        if a.type not in ("bank", "ewallet", "cash", "deposit"):
            continue
        target = target_cash_total - non_zh if name == "招行储蓄卡 · 日常" else a.opening_balance_cents
        a.opening_balance_cents = int(target - flows.get(a.id, 0))

    # ---------- 净资产快照 ----------
    nw_points = [
        (date(2023, 3, 31), 3_320_000_00), (date(2023, 6, 30), 3_420_000_00),
        (date(2023, 9, 30), 3_550_000_00), (date(2023, 12, 31), 3_700_000_00),
        (date(2024, 3, 31), 3_820_000_00), (date(2024, 6, 30), 3_920_000_00),
        (date(2024, 9, 30), 4_020_000_00), (date(2024, 12, 31), 4_100_000_00),
        (date(2025, 3, 31), 4_180_000_00), (date(2025, 6, 30), 4_270_000_00),
        (date(2025, 9, 30), 4_370_000_00), (date(2025, 12, 31), 4_482_000_00),
    ]
    for d, nw in nw_points:
        if d < today:
            db.add(NetWorthSnapshot(family_id=fid, date=d, total_assets_cents=nw + liabilities,
                                    total_liabilities_cents=liabilities, net_worth_cents=nw))

    ctx = Ctx(user=users["林川"], membership=db.query(Membership).filter_by(family_id=fid, user_id=users["林川"].id).first(), db=db)
    log_audit(ctx, "family.create", "创建家庭「林家 · 家庭账本」并完成初始化", "family", fid)
    log_audit(ctx, "seed.demo", "载入演示数据：16 个账户、8 个持仓、4 个目标、月度预算与历史流水", "family", fid)
    db.commit()
    print(f"[seed] family={fid} users={len(users)} accounts={len(accounts)} holdings={len(holding_defs)} tx={len(tx_list)}")
    print(f"[seed] demo password={DEMO_PASSWORD}")


def key_of(name: str) -> str:
    return name.replace(" ", "").replace("·", "·")


def seed_if_empty():
    db = SessionLocal()
    try:
        if db.query(User).count() > 0:
            return
        seed(db)
    finally:
        db.close()


def ensure_demo_family():
    """确保「体验示例家庭」存在（任何环境都提供演示账号），已有则跳过。"""
    db = SessionLocal()
    try:
        if db.query(User).filter(User.email.in_(DEMO_EMAILS)).first():
            return
        seed(db)
    finally:
        db.close()


def bootstrap_owner_if_empty():
    """无演示数据部署时，仅用显式环境变量创建第一个家庭管理员。"""
    db=SessionLocal()
    try:
        if db.query(User).count():
            return
        if not (BOOTSTRAP_ADMIN_NAME and BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD):
            raise RuntimeError('生产环境空数据库：请设置 BOOTSTRAP_ADMIN_NAME、BOOTSTRAP_ADMIN_EMAIL、BOOTSTRAP_ADMIN_PASSWORD。')
        if len(BOOTSTRAP_ADMIN_PASSWORD)<16:
            raise RuntimeError('BOOTSTRAP_ADMIN_PASSWORD 至少 16 个字符。')
        family=Family(name=BOOTSTRAP_FAMILY_NAME or '家庭账本',base_currency='CNY',cpi_rate=2.6)
        db.add(family);db.flush()
        user=User(email=BOOTSTRAP_ADMIN_EMAIL,name=BOOTSTRAP_ADMIN_NAME,
                  password_hash=hash_password(BOOTSTRAP_ADMIN_PASSWORD),avatar_color='#4C7DFF')
        db.add(user);db.flush()
        membership=Membership(family_id=family.id,user_id=user.id,role='owner')
        db.add(membership);db.flush()
        from .categories import ensure_family_categories
        ensure_family_categories(db, family.id)
        for c in BUILTIN_CLASSES:
            db.add(AssetClass(family_id=family.id,key=c['key'],name=c['name'],color=c['color'],
                              expected_return=c['expected_return'],target_weight=c['target_weight'],
                              builtin=True,sort=c['sort']))
        db.add(Account(family_id=family.id,name='日常账户',type='bank',currency='CNY',owner_user_id=user.id,sort=1))
        db.add(Account(family_id=family.id,name='投资账户',type='investment',currency='CNY',owner_user_id=user.id,sort=2))
        db.add(AuditLog(family_id=family.id,actor_id=user.id,actor_name=user.name,action='family.bootstrap',
                        target_type='family',target_id=str(family.id),summary='初始化家庭管理员与空账本'))
        db.commit()
        print('[setup] 已初始化首个家庭管理员。')
    finally:
        db.close()


def main():
    reset = "--reset" in sys.argv
    Base.metadata.create_all(bind=engine)
    if reset:
        db = SessionLocal()
        try:
            db.query(RebalanceTask).delete()
            db.query(AiPlan).delete()
            db.query(FundComponent).delete()
            db.query(Holding).delete()
            db.query(Transaction).delete()
            db.query(Budget).delete()
            db.query(Goal).delete()
            db.query(NetWorthSnapshot).delete()
            db.query(Quote).delete()
            db.query(AuditLog).delete()
            db.query(Account).delete()
            db.query(AssetSubclass).delete()
            db.query(AssetClass).delete()
            db.query(Membership).delete()
            db.query(Family).delete()
            db.query(User).delete()
            db.commit()
            seed(db)
        finally:
            db.close()
    else:
        seed_if_empty()


if __name__ == "__main__":
    main()
