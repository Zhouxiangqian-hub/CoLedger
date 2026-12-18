from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session

from .constants import permissions_for
from .database import get_db
from .models import Membership, User
from .security import decode_token


class Ctx:
    def __init__(self, user: User, membership: Membership, db: Session):
        self.user = user
        self.membership = membership
        self.db = db
        self.family_id = membership.family_id
        self.role = membership.role

    @property
    def perms(self):
        return permissions_for(self.role)

    def can(self, key: str) -> bool:
        return bool(self.perms.get(key))


def get_ctx(request: Request, db: Session = Depends(get_db)) -> Ctx:
    auth = request.headers.get("Authorization", "")
    token = auth[7:].strip() if auth.lower().startswith("bearer ") else ""
    payload = decode_token(token) if token else None
    if not payload:
        raise HTTPException(status_code=401, detail="登录状态已失效，请重新登录")
    user = db.get(User, int(payload.get("sub", 0)))
    if not user:
        raise HTTPException(status_code=401, detail="用户不存在")
    membership = (
        db.query(Membership)
        .filter(Membership.family_id == int(payload.get("fid", 0)), Membership.user_id == user.id, Membership.status == "active")
        .first()
    )
    if not membership:
        raise HTTPException(status_code=403, detail="你已不在该家庭中")
    return Ctx(user=user, membership=membership, db=db)


def require_perm(key: str):
    def _dep(ctx: Ctx = Depends(get_ctx)) -> Ctx:
        if not ctx.can(key):
            raise HTTPException(status_code=403, detail="当前身份无权执行该操作")
        return ctx
    return _dep


def require_role(*roles: str):
    def _dep(ctx: Ctx = Depends(get_ctx)) -> Ctx:
        if ctx.role not in roles:
            raise HTTPException(status_code=403, detail="当前身份无权执行该操作")
        return ctx
    return _dep
