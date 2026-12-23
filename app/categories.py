"""家庭级两级收支分类（大类 / 子类）的默认初始化与目录查询。"""
from __future__ import annotations

from .constants import EXPENSE_CATS, INCOME_CATS
from .models import Budget, Category, SubCategory, Transaction

KIND_LABELS = {"expense": "支出", "income": "收入"}


def ensure_family_categories(db, family_id: int) -> bool:
    """为家庭补齐默认分类（幂等）。返回是否新建。"""
    if db.query(Category).filter(Category.family_id == family_id).count() > 0:
        return False
    for kind, defaults in (("expense", EXPENSE_CATS), ("income", INCOME_CATS)):
        for i, c in enumerate(defaults, 1):
            cat = Category(
                family_id=family_id, kind=kind, name=c["name"],
                icon=(c.get("icon") or c["name"][:1])[:2],
                builtin=True, sort=i * 10,
            )
            db.add(cat)
            db.flush()
            for j, sub in enumerate(c.get("subs") or [], 1):
                db.add(SubCategory(family_id=family_id, category_id=cat.id, name=sub, builtin=True, sort=j * 10))
    db.flush()
    return True


def ensure_all_families_categories() -> None:
    from .database import SessionLocal
    from .models import Family

    db = SessionLocal()
    try:
        changed = False
        for (fid,) in db.query(Family.id).all():
            if ensure_family_categories(db, fid):
                changed = True
        if changed:
            db.commit()
    finally:
        db.close()


def catalog(db, family_id: int, kind: str) -> list[dict]:
    """返回前端使用的分类树：[{id,name,icon,buildin,subs:[名称],sub_items:[{id,name}]}]"""
    if kind not in KIND_LABELS:
        kind = "expense"
    rows = (
        db.query(Category)
        .filter(Category.family_id == family_id, Category.kind == kind)
        .order_by(Category.sort, Category.id)
        .all()
    )
    sub_rows = (
        db.query(SubCategory)
        .filter(SubCategory.family_id == family_id)
        .order_by(SubCategory.sort, SubCategory.id)
        .all()
    )
    by_cat: dict[int, list[SubCategory]] = {}
    for s in sub_rows:
        by_cat.setdefault(s.category_id, []).append(s)
    out = []
    for c in rows:
        subs = by_cat.get(c.id, [])
        out.append({
            "id": c.id, "name": c.name, "icon": c.icon or c.name[:1], "builtin": bool(c.builtin),
            "subs": [s.name for s in subs],
            "sub_items": [{"id": s.id, "name": s.name} for s in subs],
        })
    return out


def category_icons(db, family_id: int) -> dict[str, str]:
    icons = {}
    for kind in ("expense", "income"):
        for c in catalog(db, family_id, kind):
            icons[c["name"]] = c["icon"]
    return icons


def resolve_category(db, family_id: int, kind: str, category1: str, category2: str = "") -> tuple[str, str]:
    """按当前家庭分类校验流水分类；无效大类回退到「其他支出/其他收入」，无效子类回退到首个子类。"""
    tree = catalog(db, family_id, kind)
    selected = next((c for c in tree if c["name"] == category1), None)
    fallback_name = "其他收入" if kind == "income" else "其他支出"
    if selected is None:
        selected = next((c for c in tree if c["name"] == fallback_name), None) or (tree[0] if tree else None)
    if selected is None:
        return (category1 or fallback_name), (category2 or "")
    subs = selected["subs"]
    if not subs:
        return selected["name"], ""
    if category2 not in subs:
        category2 = subs[0]
    return selected["name"], category2


def rename_category(
    db, family_id: int, *, kind: str, old_c1: str, old_c2: str = "", new_c1: str = "", new_c2: str = "",
) -> None:
    """大类或子类改名时同步历史流水与预算。"""
    old_c2 = old_c2 or ""
    if old_c2:
        # 子类改名：只改 category2
        (db.query(Transaction)
         .filter(Transaction.family_id == family_id, Transaction.category1 == old_c1, Transaction.category2 == old_c2)
         .update({"category2": new_c2}, synchronize_session=False))
        (db.query(Budget)
         .filter(Budget.family_id == family_id, Budget.category1 == old_c1, Budget.category2 == old_c2)
         .update({"category2": new_c2}, synchronize_session=False))
    else:
        # 大类改名：只改 category1（子类名保持不变）
        (db.query(Transaction)
         .filter(Transaction.family_id == family_id, Transaction.category1 == old_c1)
         .update({"category1": new_c1}, synchronize_session=False))
        (db.query(Budget)
         .filter(Budget.family_id == family_id, Budget.category1 == old_c1)
         .update({"category1": new_c1}, synchronize_session=False))
