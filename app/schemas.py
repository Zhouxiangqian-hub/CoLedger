import re
from datetime import date
from typing import Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator


class LoginIn(BaseModel):
    email: str
    password: str


def _check_strong_password(value: str) -> str:
    if len(value) < 8:
        raise ValueError("密码至少 8 位")
    if not (re.search(r"[a-z]", value) and re.search(r"[A-Z]", value) and re.search(r"\d", value)):
        raise ValueError("密码必须同时包含大写字母、小写字母和数字")
    return value


class RegisterIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    email: str = Field(min_length=3, max_length=160)
    password: str = Field(min_length=8, max_length=72)
    family_name: str = Field(min_length=1, max_length=120)

    @field_validator("password")
    @classmethod
    def _strong_password(cls, value: str) -> str:
        return _check_strong_password(value)


class FamilyUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    cpi_rate: Optional[float] = Field(default=None, ge=0, le=20)


class MemberCreate(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    email: str = Field(min_length=3, max_length=160)
    password: str = Field(min_length=8, max_length=72)
    role: str = "member"
    avatar_color: Optional[str] = None

    @field_validator("password")
    @classmethod
    def _strong_password(cls, value: str) -> str:
        return _check_strong_password(value)


class MemberUpdate(BaseModel):
    role: str
    name: Optional[str] = None
    avatar_color: Optional[str] = None


class AccountIn(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    type: str
    institution: str = ""
    currency: str = "CNY"
    opening_balance: float = 0
    visibility: str = "shared"
    owner_user_id: Optional[int] = None
    include_in_networth: bool = True
    note: str = ""


class AccountUpdate(BaseModel):
    name: Optional[str] = None
    type: Optional[str] = None
    institution: Optional[str] = None
    currency: Optional[str] = None
    opening_balance: Optional[float] = None
    visibility: Optional[str] = None
    owner_user_id: Optional[int] = None
    include_in_networth: Optional[bool] = None
    note: Optional[str] = None


class HoldingIn(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    code: str = ""
    type: str = "fund"
    account_id: int
    asset_class_id: int
    quantity: float = Field(default=0, ge=0)
    avg_cost: float = Field(default=0, ge=0)
    latest_price: float = Field(default=0, ge=0)
    currency: str = "CNY"
    industry: str = ""
    manual: bool = False
    prev_close: Optional[float] = None
    pct_change: Optional[float] = None


class HoldingUpdate(BaseModel):
    name: Optional[str] = None
    code: Optional[str] = None
    type: Optional[str] = None
    account_id: Optional[int] = None
    asset_class_id: Optional[int] = None
    quantity: Optional[float] = Field(default=None, ge=0)
    avg_cost: Optional[float] = Field(default=None, ge=0)
    latest_price: Optional[float] = Field(default=None, ge=0)
    currency: Optional[str] = None
    industry: Optional[str] = None
    manual: Optional[bool] = None
    prev_close: Optional[float] = None
    pct_change: Optional[float] = None


class ClassCreate(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    color: str = "#4C7DFF"
    expected_return: float = Field(default=5.0, ge=0, le=30)
    target_weight: float = Field(default=0, ge=0, le=100)


class ClassUpdate(BaseModel):
    name: Optional[str] = None
    color: Optional[str] = None
    expected_return: Optional[float] = Field(default=None, ge=0, le=30)
    target_weight: Optional[float] = Field(default=None, ge=0, le=100)


class SubclassItem(BaseModel):
    id: Optional[int] = None
    name: str = Field(min_length=1, max_length=60)
    target_weight: float = Field(ge=0, le=100)


class TargetItem(BaseModel):
    id: int
    target_weight: float = Field(ge=0, le=100)
    subclasses: list[SubclassItem] = Field(default_factory=list)


class TargetsIn(BaseModel):
    items: list[TargetItem]


class GoalIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    target: float = Field(gt=0)
    saved: float = Field(default=0, ge=0)
    target_date: str
    monthly: float = Field(default=0, ge=0)
    rate: float = Field(default=4.5, ge=0, le=30)
    color: Optional[str] = Field(default=None, pattern=r"^#[0-9A-Fa-f]{6}$")


class GoalUpdate(BaseModel):
    name: Optional[str] = None
    target: Optional[float] = Field(default=None, gt=0)
    saved: Optional[float] = Field(default=None, ge=0)
    target_date: Optional[str] = None
    monthly: Optional[float] = Field(default=None, ge=0)
    rate: Optional[float] = Field(default=None, ge=0, le=30)
    color: Optional[str] = Field(default=None, pattern=r"^#[0-9A-Fa-f]{6}$")


class TransactionIn(BaseModel):
    type: str
    amount: float = Field(gt=0)
    category1: str = ""
    category2: str = ""
    account_id: int
    to_account_id: Optional[int] = None
    member_id: Optional[int] = None
    shared: bool = True
    date: str
    note: str = Field(default="", max_length=160)
    recurring: bool = False


class TransactionUpdate(BaseModel):
    type: Optional[str] = None
    amount: Optional[float] = Field(default=None, gt=0)
    category1: Optional[str] = None
    category2: Optional[str] = None
    account_id: Optional[int] = None
    to_account_id: Optional[int] = None
    member_id: Optional[int] = None
    shared: Optional[bool] = None
    date: Optional[str] = None
    note: Optional[str] = None
    recurring: Optional[bool] = None


class BudgetItem(BaseModel):
    category1: str = Field(min_length=1, max_length=40)
    category2: str = Field(default="", max_length=40)
    amount: float = Field(ge=0)


class CategoryIn(BaseModel):
    kind: str = "expense"
    name: str = Field(min_length=1, max_length=20)
    icon: str = Field(default="", max_length=2)


class CategoryUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=20)
    icon: Optional[str] = Field(default=None, max_length=2)


class SubCategoryIn(BaseModel):
    name: str = Field(min_length=1, max_length=20)


class SubCategoryUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=20)


class BudgetsIn(BaseModel):
    total: Optional[float] = Field(default=None, ge=0)
    items: list[BudgetItem]


class TextIn(BaseModel):
    text: str = Field(min_length=1, max_length=300)


class AdoptIn(BaseModel):
    variant_key: str


class TaskUpdate(BaseModel):
    status: str
