from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func

from ..audit import log_audit
from ..categories import KIND_LABELS, catalog, ensure_family_categories, rename_category
from ..deps import Ctx, get_ctx, require_perm
from ..models import Budget, Category, SubCategory, Transaction
from ..schemas import CategoryIn, CategoryUpdate, SubCategoryIn, SubCategoryUpdate

router = APIRouter(prefix="/api", tags=["categories"])

FALLBACK_NAMES = {"其他支出", "其他收入"}
MAX_CATEGORIES_PER_KIND = 40
MAX_SUBS_PER_CATEGORY = 30


def _clean_name(value: str) -> str:
    name = (value or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="分类名称不能为空")
    if len(name) > 20:
        raise HTTPException(status_code=400, detail="分类名称最多 20 个字符")
    return name


def _tree(ctx: Ctx, kind: str | None = None) -> dict:
    kinds = [kind] if kind in KIND_LABELS else ["expense", "income"]
    return {
        "ok": True,
        "expense_cats": catalog(ctx.db, ctx.family_id, "expense"),
        "income_cats": catalog(ctx.db, ctx.family_id, "income"),
        "kinds": kinds,
    }


def _get_cat(ctx: Ctx, cid: int) -> Category:
    cat = ctx.db.query(Category).filter(Category.id == cid, Category.family_id == ctx.family_id).first()
    if not cat:
        raise HTTPException(status_code=404, detail="分类不存在")
    return cat


def _get_sub(ctx: Ctx, sid: int) -> SubCategory:
    sub = ctx.db.query(SubCategory).filter(SubCategory.id == sid, SubCategory.family_id == ctx.family_id).first()
    if not sub:
        raise HTTPException(status_code=404, detail="子类不存在")
    return sub


@router.get("/categories")
def list_categories(ctx: Ctx = Depends(get_ctx)):
    if not ctx.can("view_ledger") and not ctx.can("view_reports"):
        raise HTTPException(status_code=403, detail="当前身份不可查看分类")
    if ensure_family_categories(ctx.db, ctx.family_id):
        ctx.db.commit()
    return _tree(ctx)


@router.post("/categories")
def create_category(body: CategoryIn, ctx: Ctx = Depends(require_perm("manage_budgets"))):
    kind = body.kind if body.kind in KIND_LABELS else "expense"
    name = _clean_name(body.name)
    ensure_family_categories(ctx.db, ctx.family_id)
    count = ctx.db.query(func.count(Category.id)).filter(Category.family_id == ctx.family_id, Category.kind == kind).scalar()
    if count >= MAX_CATEGORIES_PER_KIND:
        raise HTTPException(status_code=400, detail=f"每个{kinds_label(kind)}大类最多 {MAX_CATEGORIES_PER_KIND} 个")
    if ctx.db.query(Category).filter(Category.family_id == ctx.family_id, Category.kind == kind, Category.name == name).first():
        raise HTTPException(status_code=400, detail=f"已存在同名{kinds_label(kind)}大类：{name}")
    max_sort = ctx.db.query(func.max(Category.sort)).filter(Category.family_id == ctx.family_id, Category.kind == kind).scalar() or 0
    icon = (body.icon or "").strip()[:2] or name[:1]
    cat = Category(family_id=ctx.family_id, kind=kind, name=name, icon=icon, builtin=False, sort=int(max_sort) + 10)
    ctx.db.add(cat)
    ctx.db.flush()
    log_audit(ctx, "category.create", f"新增大类「{name}」", "category", cat.id, {"kind": kind, "name": name})
    ctx.db.commit()
    return {**_tree(ctx), "item": {"id": cat.id, "kind": kind, "name": name, "icon": icon, "subs": []}}


@router.patch("/categories/{cid}")
def update_category(cid: int, body: CategoryUpdate, ctx: Ctx = Depends(require_perm("manage_budgets"))):
    cat = _get_cat(ctx, cid)
    old = cat.name
    if body.name is not None:
        name = _clean_name(body.name)
        if name != old:
            clash = (ctx.db.query(Category)
                     .filter(Category.family_id == ctx.family_id, Category.kind == cat.kind, Category.name == name, Category.id != cat.id)
                     .first())
            if clash:
                raise HTTPException(status_code=400, detail=f"已存在同名大类：{name}")
            if old in FALLBACK_NAMES:
                raise HTTPException(status_code=400, detail="「其他支出 / 其他收入」为兜底分类，请勿改名")
            rename_category(ctx.db, ctx.family_id, kind=cat.kind, old_c1=old, new_c1=name)
            cat.name = name
    if body.icon is not None:
        cat.icon = (body.icon or "").strip()[:2] or cat.name[:1]
    log_audit(ctx, "category.update", f"修改大类「{old}」" + (f" → 「{cat.name}」" if cat.name != old else ""),
              "category", cat.id, {"from": old, "to": cat.name})
    ctx.db.commit()
    return _tree(ctx)


@router.delete("/categories/{cid}")
def delete_category(cid: int, ctx: Ctx = Depends(require_perm("manage_budgets"))):
    cat = _get_cat(ctx, cid)
    if cat.name in FALLBACK_NAMES:
        raise HTTPException(status_code=400, detail="「其他支出 / 其他收入」为兜底分类，不能删除")
    tx_count = ctx.db.query(func.count(Transaction.id)).filter(
        Transaction.family_id == ctx.family_id, Transaction.category1 == cat.name).scalar()
    if tx_count:
        raise HTTPException(status_code=400, detail=f"「{cat.name}」下还有 {tx_count} 笔流水，请先调整分类后再删除")
    budget_count = ctx.db.query(func.count(Budget.id)).filter(
        Budget.family_id == ctx.family_id, Budget.category1 == cat.name).scalar()
    if budget_count:
        raise HTTPException(status_code=400, detail=f"「{cat.name}」仍被预算使用，请先修改预算后再删除")
    remaining = ctx.db.query(func.count(Category.id)).filter(
        Category.family_id == ctx.family_id, Category.kind == cat.kind).scalar()
    if remaining <= 1:
        raise HTTPException(status_code=400, detail="至少保留一个分类")
    ctx.db.query(SubCategory).filter(SubCategory.category_id == cat.id).delete()
    name, kind, cat_id = cat.name, cat.kind, cat.id
    ctx.db.delete(cat)
    log_audit(ctx, "category.delete", f"删除大类「{name}」", "category", cat_id)
    ctx.db.commit()
    return _tree(ctx, kind)


@router.post("/categories/{cid}/subs")
def create_subcategory(cid: int, body: SubCategoryIn, ctx: Ctx = Depends(require_perm("manage_budgets"))):
    cat = _get_cat(ctx, cid)
    name = _clean_name(body.name)
    rows = ctx.db.query(SubCategory).filter(SubCategory.category_id == cat.id).all()
    if len(rows) >= MAX_SUBS_PER_CATEGORY:
        raise HTTPException(status_code=400, detail=f"每个大类最多 {MAX_SUBS_PER_CATEGORY} 个子类")
    if any(s.name == name for s in rows):
        raise HTTPException(status_code=400, detail=f"大类「{cat.name}」下已存在子类：{name}")
    max_sort = max([s.sort or 0 for s in rows] or [0])
    sub = SubCategory(family_id=ctx.family_id, category_id=cat.id, name=name, builtin=False, sort=int(max_sort) + 10)
    ctx.db.add(sub)
    ctx.db.flush()
    log_audit(ctx, "category.sub.create", f"子类「{cat.name} / {name}」", "category_sub", sub.id,
              {"category": cat.name, "name": name})
    ctx.db.commit()
    return {**_tree(ctx, cat.kind), "item": {"id": sub.id, "name": name}}


@router.patch("/sub-categories/{sid}")
def update_subcategory(sid: int, body: SubCategoryUpdate, ctx: Ctx = Depends(require_perm("manage_budgets"))):
    sub = _get_sub(ctx, sid)
    cat = _get_cat(ctx, sub.category_id)
    old = sub.name
    name = _clean_name(body.name)
    if name != old:
        clash = (ctx.db.query(SubCategory)
                 .filter(SubCategory.category_id == cat.id, SubCategory.name == name, SubCategory.id != sub.id).first())
        if clash:
            raise HTTPException(status_code=400, detail=f"大类「{cat.name}」下已存在子类：{name}")
        rename_category(ctx.db, ctx.family_id, kind=cat.kind, old_c1=cat.name, old_c2=old, new_c2=name)
        sub.name = name
    log_audit(ctx, "category.sub.update", f"修改子类「{cat.name} / {old}」→「{cat.name} / {sub.name}」",
              "category_sub", sub.id, {"from": old, "to": sub.name})
    ctx.db.commit()
    return _tree(ctx, cat.kind)


@router.delete("/sub-categories/{sid}")
def delete_subcategory(sid: int, ctx: Ctx = Depends(require_perm("manage_budgets"))):
    sub = _get_sub(ctx, sid)
    cat = _get_cat(ctx, sub.category_id)
    siblings = ctx.db.query(SubCategory).filter(SubCategory.category_id == cat.id).all()
    if len(siblings) <= 1:
        raise HTTPException(status_code=400, detail="每个大类至少保留一个子类")
    tx_count = ctx.db.query(func.count(Transaction.id)).filter(
        Transaction.family_id == ctx.family_id, Transaction.category1 == cat.name, Transaction.category2 == sub.name).scalar()
    if tx_count:
        raise HTTPException(status_code=400, detail=f"「{cat.name} / {sub.name}」下还有 {tx_count} 笔流水，请先调整分类后再删除")
    budget_count = ctx.db.query(func.count(Budget.id)).filter(
        Budget.family_id == ctx.family_id, Budget.category1 == cat.name, Budget.category2 == sub.name).scalar()
    if budget_count:
        raise HTTPException(status_code=400, detail=f"「{cat.name} / {sub.name}」仍被预算使用，请先修改预算后再删除")
    name = sub.name
    ctx.db.delete(sub)
    log_audit(ctx, "category.sub.delete", f"删除子类「{cat.name} / {name}」", "category_sub", sid)
    ctx.db.commit()
    return _tree(ctx, cat.kind)


def kinds_label(kind: str) -> str:
    return KIND_LABELS.get(kind, kind)
