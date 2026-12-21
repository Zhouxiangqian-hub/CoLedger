import json
from datetime import date

from fastapi import APIRouter, Depends, HTTPException

from ..audit import log_audit
from ..config import ALLOWED_EMAIL_DOMAINS
from ..constants import (
    ACCOUNT_TYPE_MAP, CLASS_LIBRARY, CURRENCY_COLORS, CURRENCY_LABELS, EXPENSE_CATS,
    ROLE_DESCRIPTIONS, ROLE_LABELS, SAMPLE_BILL, TRANSACTION_TYPES, permissions_for,
)
from ..deps import Ctx, get_ctx, require_perm
from ..finance import account_visible_to, build_holdings, member_map, visible_accounts, yuan_to_cents
from ..ledger_service import visible_transactions
from ..models import Account, AiPlan, AssetClass, AuditLog, Budget, Family, Goal, Holding, Membership, RebalanceTask, Transaction, User
from ..schemas import FamilyUpdate, MemberCreate, MemberUpdate
from ..security import hash_password, verify_password

router = APIRouter(prefix="/api", tags=["family"])

COLORS = ["#4C7DFF", "#FFB547", "#9B8CFF", "#22C7B8", "#FF7A9C", "#38BDF8"]


@router.get("/family")
def get_family(ctx: Ctx = Depends(get_ctx)):
    fam = ctx.db.get(Family, ctx.family_id)
    members = member_map(ctx.db, ctx.family_id)
    if ctx.role == 'kid':
        members = [m for m in members if m['id']==ctx.user.id]
    elif ctx.role in ('member','advisor'):
        members = [{**m,'email':'' if m['id']!=ctx.user.id else m['email']} for m in members]
    for m in members:
        m["is_self"] = m["id"] == ctx.user.id
    return {
        "family": {"id": fam.id, "name": fam.name, "base_currency": fam.base_currency, "cpi_rate": float(fam.cpi_rate)},
        "members": members,
        "roles": [{"key": k, "label": v, "description": ROLE_DESCRIPTIONS[k]} for k, v in ROLE_LABELS.items()],
        "permissions": permissions_for(ctx.role),
        "permission_matrix": _matrix(),
    }


def _matrix():
    rows = [
        ("记一笔 / 编辑流水", {"owner": "✓", "admin": "✓", "member": "✓", "kid": "仅个人", "advisor": "—"}),
        ("管理账户与持仓", {"owner": "✓", "admin": "✓", "member": "—", "kid": "—", "advisor": "—"}),
        ("查看家庭净资产", {"owner": "✓", "admin": "✓", "member": "汇总", "kid": "—", "advisor": "✓"}),
        ("查看流水明细", {"owner": "✓", "admin": "✓", "member": "按可见", "kid": "仅本人", "advisor": "—"}),
        ("预算 / 目标管理", {"owner": "✓", "admin": "✓", "member": "✓", "kid": "—", "advisor": "—"}),
        ("编辑配置类别", {"owner": "✓", "admin": "✓", "member": "—", "kid": "—", "advisor": "—"}),
        ("邀请 / 管理成员", {"owner": "✓", "admin": "邀请", "member": "—", "kid": "—", "advisor": "—"}),
        ("采纳 AI 方案 / 生成调仓任务", {"owner": "✓", "admin": "✓", "member": "—", "kid": "—", "advisor": "—"}),
        ("查看审计 / 导出数据", {"owner": "✓", "admin": "查看/导出", "member": "—", "kid": "—", "advisor": "—"}),
    ]
    return [{"capability": name, **{k: v for k, v in roles.items()}} for name, roles in rows]


@router.patch("/family")
def update_family(body: FamilyUpdate, ctx: Ctx = Depends(require_perm("manage_family"))):
    fam = ctx.db.get(Family, ctx.family_id)
    diff = {}
    if body.name is not None and body.name.strip() and body.name.strip() != fam.name:
        diff["name"] = {"from": fam.name, "to": body.name.strip()}
        fam.name = body.name.strip()
    if body.cpi_rate is not None and float(fam.cpi_rate) != body.cpi_rate:
        diff["cpi_rate"] = {"from": float(fam.cpi_rate), "to": body.cpi_rate}
        fam.cpi_rate = body.cpi_rate
    if diff:
        log_audit(ctx, "family.update", "更新家庭设置", "family", fam.id, diff)
        ctx.db.commit()
    return {"ok": True, "family": {"id": fam.id, "name": fam.name, "base_currency": fam.base_currency, "cpi_rate": float(fam.cpi_rate)}}


@router.post("/family/members")
def add_member(body: MemberCreate, ctx: Ctx = Depends(require_perm("manage_members"))):
    db = ctx.db
    role = body.role
    if role not in ROLE_LABELS or role == "owner":
        raise HTTPException(status_code=400, detail="角色不合法：户主唯一，不能新增户主")
    if ctx.role == "admin" and role == "admin":
        raise HTTPException(status_code=403, detail="财务管理员只能邀请成员、子女或顾问")
    email = body.email.strip().lower()
    if ALLOWED_EMAIL_DOMAINS and email.rsplit('@',1)[-1] not in ALLOWED_EMAIL_DOMAINS:
        raise HTTPException(status_code=400, detail='该邮箱域名不在家庭邀请范围内')
    existing = db.query(User).filter(User.email == email).first()
    if existing:
        if db.query(Membership).filter(Membership.family_id == ctx.family_id, Membership.user_id == existing.id).first():
            raise HTTPException(status_code=400, detail="该用户已是家庭成员")
        raise HTTPException(status_code=400, detail="该邮箱已属于另一个家庭；当前版本一个账号仅支持一个家庭，请使用新邮箱邀请成员")
    else:
        user = User(email=email, name=body.name.strip(), password_hash=hash_password(body.password))
        db.add(user)
        db.flush()
    count = db.query(Membership).filter(Membership.family_id == ctx.family_id).count()
    user.avatar_color = body.avatar_color or COLORS[count % len(COLORS)]
    membership = Membership(family_id=ctx.family_id, user_id=user.id, role=role)
    db.add(membership)
    db.flush()
    log_audit(ctx, "member.add", f"添加成员「{user.name}」为{ROLE_LABELS.get(role, role)}", "member", membership.id)
    db.commit()
    return {
        "ok": True,
        "member": {"id": user.id, "membership_id": membership.id, "name": user.name, "email": user.email, "role": role,
                   "role_label": ROLE_LABELS.get(role, role), "avatar_color": user.avatar_color},
    }


@router.patch("/family/members/{membership_id}")
def update_member(membership_id: int, body: MemberUpdate, ctx: Ctx = Depends(get_ctx)):
    db = ctx.db
    m = db.query(Membership).filter(Membership.id == membership_id, Membership.family_id == ctx.family_id).first()
    if not m:
        raise HTTPException(status_code=404, detail="成员不存在")
    if m.role == "owner":
        raise HTTPException(status_code=400, detail="不能修改户主身份")
    if not ctx.can("manage_roles"):
        raise HTTPException(status_code=403, detail="只有户主可以调整成员角色")
    if body.role not in ROLE_LABELS or body.role == "owner":
        raise HTTPException(status_code=400, detail="角色不合法：户主唯一")
    user = db.get(User, m.user_id)
    old_role = m.role
    m.role = body.role
    if body.name and body.name.strip():
        user.name = body.name.strip()
    if body.avatar_color and body.avatar_color.startswith("#"):
        user.avatar_color = body.avatar_color
    log_audit(ctx, "member.update", f"将「{user.name}」角色由 {ROLE_LABELS.get(old_role, old_role)} 调整为 {ROLE_LABELS.get(body.role, body.role)}",
              "member", m.id, {"role": {"from": old_role, "to": body.role}})
    db.commit()
    return {"ok": True}


@router.delete("/family/members/{membership_id}")
def remove_member(membership_id: int, ctx: Ctx = Depends(require_perm("manage_members"))):
    db = ctx.db
    m = db.query(Membership).filter(Membership.id == membership_id, Membership.family_id == ctx.family_id).first()
    if not m:
        raise HTTPException(status_code=404, detail="成员不存在")
    if m.role == "owner":
        raise HTTPException(status_code=400, detail="不能移除户主")
    if m.user_id == ctx.user.id:
        raise HTTPException(status_code=400, detail="不能移除自己")
    if ctx.role == "admin" and m.role == "admin":
        raise HTTPException(status_code=403, detail="财务管理员不能移除其他管理员")
    owner = db.query(Membership).filter(Membership.family_id == ctx.family_id, Membership.role == "owner").first()
    accounts = db.query(Account).filter(Account.family_id == ctx.family_id, Account.owner_user_id == m.user_id).all()
    private = [a for a in accounts if a.visibility == "private"]
    if private:
        raise HTTPException(status_code=400, detail="该成员名下还有私密账户，请先由本人处理后再移除")
    for a in accounts:
        a.owner_user_id = owner.user_id if owner else ctx.user.id
    user = db.get(User, m.user_id)
    log_audit(ctx, "member.remove", f"移除成员「{user.name if user else m.user_id}」", "member", m.id)
    db.delete(m)
    db.commit()
    return {"ok": True}


@router.get("/audit")
def audit_list(limit: int = 60, ctx: Ctx = Depends(require_perm("view_audit"))):
    rows = (
        ctx.db.query(AuditLog)
        .filter_by(family_id=ctx.family_id)
        .order_by(AuditLog.id.desc())
        .limit(min(max(limit, 1), 200))
        .all()
    )
    logs = []
    for row in rows:
        # Another person's financial event can refer to a private or deleted account.
        prefix = row.action.split('.')[0]
        redact = row.actor_id != ctx.user.id and prefix in {'transaction','account','holding','quotes'}
        logs.append({'id':row.id, 'actor_name':'家庭成员' if redact else row.actor_name,'action':row.action,'target_type':row.target_type,
                     'target_id':'' if redact else row.target_id,
                     'summary':'已更新财务记录 · 详情仅操作人可见' if redact else row.summary,
                     'diff':None if redact else row.diff_json,
                     'created_at':row.created_at.isoformat() if row.created_at else None})
    return {'logs':logs}


@router.get("/family/export")
def export_family(ctx: Ctx = Depends(require_perm("export_data"))):
    db, fid = ctx.db, ctx.family_id
    fam = db.get(Family, fid)
    accounts = visible_accounts(ctx)
    acc_ids = {a.id for a in accounts}
    holdings = [h for h in db.query(Holding).filter(Holding.family_id == fid).all() if h.account_id in acc_ids]
    txs = visible_transactions(ctx) if ctx.can("view_ledger") else []
    payload = {
        "exported_at": date.today().isoformat(),
        "family": {"name": fam.name, "base_currency": fam.base_currency, "cpi_rate": float(fam.cpi_rate)},
        "members": member_map(db, fid),
        "accounts": [{"name": a.name, "type": a.type, "institution": a.institution, "currency": a.currency,
                      "opening_balance": a.opening_balance_cents / 100, "visibility": a.visibility, "note": a.note} for a in accounts],
        "transactions": [{"date": t.date.isoformat(), "type": t.type, "amount": t.amount_cents / 100,
                          "category1": t.category1, "category2": t.category2, "account_id": t.account_id,
                          "shared": t.shared, "note": t.note, "recurring": t.recurring} for t in txs],
        "holdings": [{"name": h.name, "code": h.code, "type": h.type, "account_id": h.account_id,
                      "quantity": float(h.quantity), "avg_cost": float(h.avg_cost), "latest_price": float(h.latest_price),
                      "currency": h.currency, "manual": h.manual} for h in holdings],
        "goals": [{"name": g.name, "target": g.target_cents / 100, "saved": g.saved_cents / 100,
                   "target_date": g.target_date.isoformat(), "monthly": g.monthly_cents / 100, "rate": float(g.rate)} for g in db.query(Goal).filter_by(family_id=fid)],
        "budgets": [{"category1": b.category1, "amount": b.amount_cents / 100} for b in db.query(Budget).filter_by(family_id=fid)],
        "asset_classes": [{"name": c.name, "color": c.color, "expected_return": float(c.expected_return),
                           "target_weight": float(c.target_weight), "builtin": bool(c.builtin)} for c in db.query(AssetClass).filter_by(family_id=fid)],
    }
    return payload
