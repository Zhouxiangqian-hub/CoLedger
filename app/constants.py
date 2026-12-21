ROLE_LABELS = {
    "owner": "户主",
    "admin": "财务管理员",
    "member": "成员",
    "kid": "子女",
    "advisor": "顾问",
}

ROLE_DESCRIPTIONS = {
    "owner": "创建并拥有家庭，拥有全部权限",
    "admin": "管理账户、资产、预算与成员邀请，不可变更户主",
    "member": "记自己的账、查看家庭汇总、参与目标与预算",
    "kid": "财商模式：仅个人零花账户与自己的流水",
    "advisor": "只读查看授权报表与投资数据，不能记账或修改",
}

PERMISSION_KEYS = [
    "view_reports", "view_ledger", "write_ledger", "manage_goals", "manage_budgets",
    "manage_accounts", "manage_holdings", "manage_classes", "adopt_ai",
    "manage_members", "manage_roles", "manage_family", "view_audit", "export_data",
]

PERMISSIONS = {
    "owner": {k: True for k in PERMISSION_KEYS},
    "admin": {
        "view_reports": True, "view_ledger": True, "write_ledger": True,
        "manage_goals": True, "manage_budgets": True, "manage_accounts": True,
        "manage_holdings": True, "manage_classes": True, "adopt_ai": True,
        "manage_members": True, "manage_roles": False, "manage_family": True,
        "view_audit": True, "export_data": True,
    },
    "member": {
        "view_reports": True, "view_ledger": True, "write_ledger": True,
        "manage_goals": True, "manage_budgets": True, "manage_accounts": False,
        "manage_holdings": False, "manage_classes": False, "adopt_ai": False,
        "manage_members": False, "manage_roles": False, "manage_family": False,
        "view_audit": False, "export_data": False,
    },
    "kid": {
        "view_reports": False, "view_ledger": True, "write_ledger": True,
        "manage_goals": False, "manage_budgets": False, "manage_accounts": False,
        "manage_holdings": False, "manage_classes": False, "adopt_ai": False,
        "manage_members": False, "manage_roles": False, "manage_family": False,
        "view_audit": False, "export_data": False,
    },
    "advisor": {
        "view_reports": True, "view_ledger": False, "write_ledger": False,
        "manage_goals": False, "manage_budgets": False, "manage_accounts": False,
        "manage_holdings": False, "manage_classes": False, "adopt_ai": False,
        "manage_members": False, "manage_roles": False, "manage_family": False,
        "view_audit": False, "export_data": False,
    },
}


def permissions_for(role: str) -> dict:
    return dict(PERMISSIONS.get(role, PERMISSIONS["member"]))


EXPENSE_CATS = [
    {"name": "餐饮美食", "icon": "餐", "subs": ["外卖", "买菜", "咖啡奶茶", "餐厅聚餐", "零食水果"]},
    {"name": "交通出行", "icon": "行", "subs": ["地铁公交", "打车", "加油停车", "机票火车"]},
    {"name": "居住生活", "icon": "居", "subs": ["房贷还款", "房租物业", "水电燃气", "家居日用", "维修家政"]},
    {"name": "购物消费", "icon": "购", "subs": ["服饰鞋包", "数码家电", "美妆个护", "其他购物"]},
    {"name": "子女教育", "icon": "育", "subs": ["学费", "兴趣班", "书籍文具", "亲子活动"]},
    {"name": "医疗健康", "icon": "医", "subs": ["门诊购药", "体检保健", "运动健身"]},
    {"name": "休闲娱乐", "icon": "乐", "subs": ["电影演出", "旅行度假", "游戏会员", "聚会娱乐"]},
    {"name": "人情往来", "icon": "礼", "subs": ["礼物红包", "孝敬长辈", "请客送礼"]},
    {"name": "金融保险", "icon": "险", "subs": ["保险保费", "手续费", "利息支出"]},
    {"name": "学习成长", "icon": "学", "subs": ["课程培训", "书籍订阅"]},
    {"name": "其他支出", "icon": "其", "subs": ["其他"]},
]

INCOME_CATS = [
    {"name": "工资薪金", "icon": "薪", "subs": ["工资", "奖金"]},
    {"name": "投资理财", "icon": "投", "subs": ["基金分红", "利息收入", "股票收益"]},
    {"name": "经营副业", "icon": "副", "subs": ["副业收入", "稿费"]},
    {"name": "报销退款", "icon": "报", "subs": ["报销", "退款"]},
    {"name": "礼金馈赠", "icon": "礼", "subs": ["红包礼金", "压岁钱"]},
    {"name": "其他收入", "icon": "其", "subs": ["其他"]},
]

CATEGORY_ICONS = {c["name"]: c["icon"] for c in EXPENSE_CATS + INCOME_CATS}

TRANSACTION_TYPES = [
    {"key": "支出", "label": "支出", "hint": "计入消费与预算"},
    {"key": "收入", "label": "收入", "hint": "工资、分红等"},
    {"key": "转账", "label": "转账", "hint": "账户间转移，不计收支"},
    {"key": "报销", "label": "报销", "hint": "报销到账，计入收入"},
    {"key": "借还", "label": "借还", "hint": "借出/还款，不计消费"},
]

ACCOUNT_TYPES = [
    {"key": "bank", "label": "银行储蓄卡", "group": "cash", "icon": "卡"},
    {"key": "ewallet", "label": "电子钱包", "group": "cash", "icon": "钱"},
    {"key": "cash", "label": "现金 / 私房钱", "group": "cash", "icon": "现"},
    {"key": "deposit", "label": "定期存款", "group": "cash", "icon": "定"},
    {"key": "investment", "label": "投资账户", "group": "investment", "icon": "投"},
    {"key": "property", "label": "房产", "group": "property", "icon": "房"},
    {"key": "other", "label": "其他资产", "group": "other", "icon": "物"},
    {"key": "liability", "label": "负债", "group": "liability", "icon": "债"},
]
ACCOUNT_TYPE_MAP = {t["key"]: t for t in ACCOUNT_TYPES}
ASSET_GROUP_LABELS = {"cash": "现金及存款", "investment": "投资资产", "property": "房产", "other": "其他资产", "liability": "负债"}
ASSET_GROUP_COLORS = {"property": "#4C7DFF", "investment": "#22C7B8", "cash": "#FFB547", "other": "#9B8CFF", "liability": "#FF6B8B"}

# 年轻、明快的图表调色板（蓝 / 青 / 橙 / 紫 / 玫红 ...）
CHART_PALETTE = ["#4C7DFF", "#22C7B8", "#FFB547", "#9B8CFF", "#FF7A9C", "#38BDF8", "#4ED39A", "#FFD166", "#B79CFF", "#7C93FF"]
MEMBER_COLORS = ["#4C7DFF", "#FFB547", "#9B8CFF", "#22C7B8", "#FF7A9C", "#38BDF8"]
LEGACY_COLOR_MAP = {
    "#123D33": "#4C7DFF", "#B58B4A": "#FFB547", "#6F8B7C": "#22C7B8", "#6C5B7B": "#9B8CFF",
    "#A8442F": "#FF6B8B", "#3F5D70": "#38BDF8", "#C2B49A": "#9B8CFF", "#3E6B5A": "#4ED39A",
    "#B89345": "#FFC94D", "#8B6F5A": "#FF8AA8", "#95705B": "#FFA96B", "#7FA092": "#5AD8C8",
    "#8796ae": "#A9B7D0", "#9daac1": "#A9B7D0", "#93A8B8": "#7CD8F0",
}
CAST_GROUPS = ["cash", "investment", "property", "other"]

HOLDING_TYPES = [
    {"key": "fund", "label": "公募基金", "icon": "基"},
    {"key": "etf", "label": "ETF", "icon": "E"},
    {"key": "stock", "label": "股票", "icon": "股"},
    {"key": "wealth", "label": "银行理财", "icon": "理"},
    {"key": "bond", "label": "债券", "icon": "债"},
    {"key": "cash", "label": "货币 / 现金管理", "icon": "货"},
    {"key": "other", "label": "其他", "icon": "其"},
]
HOLDING_TYPE_MAP = {t["key"]: t for t in HOLDING_TYPES}

BUILTIN_CLASSES = [
    {"key": "equity", "name": "权益类", "color": "#4C7DFF", "expected_return": 7.0, "target_weight": 45, "sort": 1},
    {"key": "bond", "name": "固收类", "color": "#FFB547", "expected_return": 3.5, "target_weight": 35, "sort": 2},
    {"key": "cash", "name": "现金类", "color": "#22C7B8", "expected_return": 1.8, "target_weight": 10, "sort": 3},
    {"key": "alt", "name": "另类资产", "color": "#9B8CFF", "expected_return": 6.0, "target_weight": 10, "sort": 4},
]

CLASS_LIBRARY = [
    {"name": "红利低波", "color": "#4ED39A", "expected_return": 6.0, "target_weight": 0},
    {"name": "黄金", "color": "#FFC94D", "expected_return": 5.0, "target_weight": 0},
    {"name": "海外权益", "color": "#38BDF8", "expected_return": 8.0, "target_weight": 0},
    {"name": "REITs", "color": "#FF8AA8", "expected_return": 5.5, "target_weight": 0},
    {"name": "可转债", "color": "#FFA96B", "expected_return": 4.0, "target_weight": 0},
    {"name": "货币基金", "color": "#5AD8C8", "expected_return": 1.8, "target_weight": 0},
]

# 家庭目标候选颜色：首选主题蓝，其余为活泼明快的辅助色，建议每个目标取不同颜色
GOAL_COLORS = [
    "#4C7DFF", "#22C7B8", "#FFB547", "#9B8CFF", "#FF7A9C",
    "#38BDF8", "#4ED39A", "#FFD166", "#B79CFF", "#FF8F6B",
]

SAMPLE_BILL = {
    "merchant": "永辉超市 · 中关村店",
    "date_offset": 0,
    "items": [
        {"note": "永辉超市 · 生鲜蔬菜", "amount": 86.40, "category1": "餐饮美食", "category2": "买菜", "type": "支出"},
        {"note": "永辉超市 · 日用百货", "amount": 32.50, "category1": "居住生活", "category2": "家居日用", "type": "支出"},
        {"note": "瑞幸咖啡 · 拿铁", "amount": 19.90, "category1": "餐饮美食", "category2": "咖啡奶茶", "type": "支出"},
        {"note": "滴滴出行 · 快车", "amount": 36.50, "category1": "交通出行", "category2": "打车", "type": "支出"},
    ],
}

CURRENCY_LABELS = {"CNY": "人民币", "HKD": "港币", "USD": "美元"}
CURRENCY_COLORS = {"CNY": "#4C7DFF", "HKD": "#FFB547", "USD": "#22C7B8"}
LIQUIDITY_ORDER = ["高流动性", "中流动性", "低流动性"]
LIQUIDITY_COLORS = {"高流动性": "#22C7B8", "中流动性": "#4C7DFF", "低流动性": "#9B8CFF"}
RISK_ORDER = ["低风险", "中风险", "高风险"]
RISK_COLORS = {"低风险": "#22C7B8", "中风险": "#FFB547", "高风险": "#FF6B8B"}
