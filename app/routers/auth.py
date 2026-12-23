from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..audit import log_audit
from ..constants import BUILTIN_CLASSES, PERMISSION_KEYS, ROLE_DESCRIPTIONS, ROLE_LABELS, permissions_for
from ..config import ALLOW_REGISTRATION, ALLOWED_EMAIL_DOMAINS
from ..database import get_db
from ..deps import Ctx, get_ctx
from ..models import Account, AssetClass, Family, Membership, User
from ..schemas import LoginIn, RegisterIn
from ..security import create_token, hash_password, verify_password

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _payload(user: User, membership: Membership, family: Family):
    return {
        "token": create_token(user.id, membership.family_id, membership.role),
        "user": {"id": user.id, "name": user.name, "email": user.email, "avatar_color": user.avatar_color or "#4C7DFF"},
        "family": {"id": family.id, "name": family.name, "base_currency": family.base_currency, "cpi_rate": float(family.cpi_rate)},
        "role": membership.role, "role_label": ROLE_LABELS.get(membership.role, membership.role),
        "role_description": ROLE_DESCRIPTIONS.get(membership.role, ""),
        "permissions": permissions_for(membership.role),
    }


def _first_membership(db: Session, user_id: int):
    return db.query(Membership).filter(Membership.user_id == user_id, Membership.status == "active").order_by(Membership.id).first()


@router.post("/login")
def login(body: LoginIn, db: Session = Depends(get_db)):
    email = body.email.strip().lower()
    if ALLOWED_EMAIL_DOMAINS and email.rsplit('@',1)[-1] not in ALLOWED_EMAIL_DOMAINS:
        raise HTTPException(400, '该邮箱域名不在家庭邀请范围内')
    user = db.query(User).filter(User.email == email).first()
    if not user or not verify_password(body.password, user.password_hash):
        raise HTTPException(status_code=401, detail="邮箱或密码不正确")
    membership = _first_membership(db, user.id)
    if not membership:
        raise HTTPException(status_code=403, detail="该账号尚未加入任何家庭")
    family = db.get(Family, membership.family_id)
    return _payload(user, membership, family)


@router.post("/register")
def register(body: RegisterIn, db: Session = Depends(get_db)):
    if not ALLOW_REGISTRATION:
        raise HTTPException(status_code=403, detail="家庭注册已关闭，请联系当前管理员邀请你加入")
    email = body.email.strip().lower()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=400, detail="该邮箱已注册，请直接登录或更换邮箱")
    user = User(email=email, name=body.name.strip(), password_hash=hash_password(body.password), avatar_color="#4C7DFF")
    db.add(user)
    db.flush()
    family = Family(name=body.family_name.strip())
    db.add(family)
    db.flush()
    membership = Membership(family_id=family.id, user_id=user.id, role="owner")
    db.add(membership)
    db.flush()
    from ..categories import ensure_family_categories
    ensure_family_categories(db, family.id)
    for c in BUILTIN_CLASSES:
        db.add(AssetClass(family_id=family.id, key=c["key"], name=c["name"], color=c["color"],
                          expected_return=c["expected_return"], target_weight=c["target_weight"],
                          builtin=True, sort=c["sort"]))
    db.add(Account(family_id=family.id, name="日常现金账户", type="bank", institution="", opening_balance_cents=0,
                   visibility="shared", owner_user_id=user.id, sort=1))
    db.add(Account(family_id=family.id, name="投资账户", type="investment", institution="", opening_balance_cents=0,
                   visibility="shared", owner_user_id=user.id, sort=2))
    db.flush()
    ctx = Ctx(user=user, membership=membership, db=db)
    log_audit(ctx, "family.create", f"创建家庭「{family.name}」", "family", family.id)
    db.commit()
    db.refresh(user)
    db.refresh(membership)
    db.refresh(family)
    return _payload(user, membership, family)


@router.get("/me")
def me(ctx: Ctx = Depends(get_ctx)):
    db = ctx.db
    family = db.get(Family, ctx.family_id)
    return {
        "user": {"id": ctx.user.id, "name": ctx.user.name, "email": ctx.user.email, "avatar_color": ctx.user.avatar_color or "#4C7DFF"},
        "family": {"id": family.id, "name": family.name, "base_currency": family.base_currency, "cpi_rate": float(family.cpi_rate)},
        "role": ctx.role, "role_label": ROLE_LABELS.get(ctx.role, ctx.role),
        "role_description": ROLE_DESCRIPTIONS.get(ctx.role, ""),
        "permissions": permissions_for(ctx.role),
    }


@router.get("/demo-users")
def demo_users(db: Session = Depends(get_db)):
    demo_emails = [
        "linchuan@coledger.local", "sumin@coledger.local", "suyue@coledger.local",
        "xiaoman@coledger.local", "zhanglv@coledger.local",
    ]
    out = []
    for email in demo_emails:
        row = (
            db.query(User, Membership)
            .join(Membership, Membership.user_id == User.id)
            .filter(User.email == email)
            .first()
        )
        if not row:
            continue
        u, m = row
        out.append({
            "email": u.email, "name": u.name, "role": m.role, "role_label": ROLE_LABELS.get(m.role, m.role),
            "role_description": ROLE_DESCRIPTIONS.get(m.role, ""), "avatar_color": u.avatar_color or "#4C7DFF",
        })
    return {"users": out, "demo_password": "demo1234"}


@router.get('/setup-status')
def setup_status(db:Session=Depends(get_db)):
    empty=db.query(User).count()==0
    return {'needs_setup':empty,'allow_registration':ALLOW_REGISTRATION}
