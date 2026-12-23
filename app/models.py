from datetime import datetime

from sqlalchemy import (
    BigInteger, Boolean, Column, Date, DateTime, Float, ForeignKey, Integer,
    JSON, Numeric, String, Text, UniqueConstraint,
)
from sqlalchemy.orm import relationship

from .database import Base
from .timeutil import utcnow


class User(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True, autoincrement=True)
    email = Column(String(160), unique=True, nullable=False, index=True)
    name = Column(String(60), nullable=False)
    password_hash = Column(String(255), nullable=False)
    avatar_color = Column(String(16), default="#4C7DFF")
    created_at = Column(DateTime, default=utcnow)
    memberships = relationship("Membership", back_populates="user", cascade="all, delete-orphan")


class Family(Base):
    __tablename__ = "families"
    id = Column(Integer, primary_key=True, autoincrement=True)
    name = Column(String(120), nullable=False)
    base_currency = Column(String(8), default="CNY")
    cpi_rate = Column(Numeric(5, 2), default=2.6)
    created_at = Column(DateTime, default=utcnow)


class Membership(Base):
    __tablename__ = "memberships"
    __table_args__ = (UniqueConstraint("family_id", "user_id", name="uq_membership"),)
    id = Column(Integer, primary_key=True, autoincrement=True)
    family_id = Column(Integer, ForeignKey("families.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    role = Column(String(16), nullable=False, default="member")  # owner/admin/member/kid/advisor
    status = Column(String(16), default="active")
    joined_at = Column(DateTime, default=utcnow)
    user = relationship("User", back_populates="memberships")


class Account(Base):
    __tablename__ = "accounts"
    id = Column(Integer, primary_key=True, autoincrement=True)
    family_id = Column(Integer, ForeignKey("families.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(100), nullable=False)
    type = Column(String(24), nullable=False)  # bank/ewallet/cash/deposit/investment/property/other/liability
    institution = Column(String(80), default="")
    currency = Column(String(8), default="CNY")
    opening_balance_cents = Column(BigInteger, default=0)
    visibility = Column(String(16), default="shared")  # shared/private
    owner_user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    include_in_networth = Column(Boolean, default=True)
    note = Column(String(160), default="")
    sort = Column(Integer, default=0)
    created_at = Column(DateTime, default=utcnow)
    updated_at = Column(DateTime, default=utcnow, onupdate=utcnow)


class Transaction(Base):
    __tablename__ = "transactions"
    id = Column(Integer, primary_key=True, autoincrement=True)
    family_id = Column(Integer, ForeignKey("families.id", ondelete="CASCADE"), nullable=False, index=True)
    type = Column(String(16), nullable=False)  # expense/income/transfer/reimburse/loan
    amount_cents = Column(BigInteger, nullable=False)
    category1 = Column(String(40), default="")
    category2 = Column(String(40), default="")
    account_id = Column(Integer, ForeignKey("accounts.id"), nullable=False, index=True)
    to_account_id = Column(Integer, ForeignKey("accounts.id"), nullable=True)
    member_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    created_by = Column(Integer, ForeignKey("users.id"), nullable=False)
    shared = Column(Boolean, default=True)
    date = Column(Date, nullable=False, index=True)
    note = Column(String(160), default="")
    recurring = Column(Boolean, default=False)
    created_at = Column(DateTime, default=utcnow)
    updated_at = Column(DateTime, default=utcnow, onupdate=utcnow)


class Category(Base):
    __tablename__ = "categories"
    __table_args__ = (UniqueConstraint("family_id", "kind", "name", name="uq_category_name"),)
    id = Column(Integer, primary_key=True, autoincrement=True)
    family_id = Column(Integer, ForeignKey("families.id", ondelete="CASCADE"), nullable=False, index=True)
    kind = Column(String(16), nullable=False, default="expense")  # expense/income
    name = Column(String(40), nullable=False)
    icon = Column(String(8), default="")
    builtin = Column(Boolean, default=False)
    sort = Column(Integer, default=0)
    created_at = Column(DateTime, default=utcnow)


class SubCategory(Base):
    __tablename__ = "sub_categories"
    __table_args__ = (UniqueConstraint("category_id", "name", name="uq_sub_category_name"),)
    id = Column(Integer, primary_key=True, autoincrement=True)
    family_id = Column(Integer, ForeignKey("families.id", ondelete="CASCADE"), nullable=False, index=True)
    category_id = Column(Integer, ForeignKey("categories.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(40), nullable=False)
    builtin = Column(Boolean, default=False)
    sort = Column(Integer, default=0)
    created_at = Column(DateTime, default=utcnow)


class Budget(Base):
    __tablename__ = "budgets"
    id = Column(Integer, primary_key=True, autoincrement=True)
    family_id = Column(Integer, ForeignKey("families.id", ondelete="CASCADE"), nullable=False, index=True)
    category1 = Column(String(40), nullable=False)
    category2 = Column(String(40), nullable=False, default="")  # 空串：按整个大类预算；否则为子类预算
    amount_cents = Column(BigInteger, default=0)


class BudgetSetting(Base):
    __tablename__ = "budget_settings"
    id = Column(Integer, primary_key=True, autoincrement=True)
    family_id = Column(Integer, ForeignKey("families.id", ondelete="CASCADE"), nullable=False, unique=True, index=True)
    total_cents = Column(BigInteger, default=0)


class AssetClass(Base):
    __tablename__ = "asset_classes"
    id = Column(Integer, primary_key=True, autoincrement=True)
    family_id = Column(Integer, ForeignKey("families.id", ondelete="CASCADE"), nullable=False, index=True)
    key = Column(String(40), default="")
    name = Column(String(60), nullable=False)
    color = Column(String(16), default="#4C7DFF")
    expected_return = Column(Numeric(6, 2), default=5.0)
    target_weight = Column(Numeric(6, 2), default=0)
    builtin = Column(Boolean, default=False)
    sort = Column(Integer, default=0)
    created_at = Column(DateTime, default=utcnow)
    subclasses = relationship(
        "AssetSubclass", back_populates="asset_class",
        cascade="all, delete-orphan", order_by="AssetSubclass.sort, AssetSubclass.id",
    )


class AssetSubclass(Base):
    __tablename__ = "asset_subclasses"
    id = Column(Integer, primary_key=True, autoincrement=True)
    family_id = Column(Integer, ForeignKey("families.id", ondelete="CASCADE"), nullable=False, index=True)
    asset_class_id = Column(Integer, ForeignKey("asset_classes.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(60), nullable=False)
    target_weight = Column(Numeric(6, 2), default=0)
    sort = Column(Integer, default=0)
    created_at = Column(DateTime, default=utcnow)
    asset_class = relationship("AssetClass", back_populates="subclasses")


class Holding(Base):
    __tablename__ = "holdings"
    id = Column(Integer, primary_key=True, autoincrement=True)
    family_id = Column(Integer, ForeignKey("families.id", ondelete="CASCADE"), nullable=False, index=True)
    account_id = Column(Integer, ForeignKey("accounts.id"), nullable=False, index=True)
    name = Column(String(100), nullable=False)
    code = Column(String(24), default="", index=True)
    type = Column(String(24), default="fund")  # stock/fund/etf/wealth/bond/cash/other
    asset_class_id = Column(Integer, ForeignKey("asset_classes.id"), nullable=False, index=True)
    quantity = Column(Numeric(18, 4), default=0)
    avg_cost = Column(Numeric(18, 4), default=0)  # CNY per unit
    latest_price = Column(Numeric(18, 4), default=0)  # native currency per unit
    currency = Column(String(8), default="CNY")
    prev_close = Column(Numeric(18, 4), nullable=True)
    pct_change = Column(Numeric(8, 3), nullable=True)
    industry = Column(String(40), default="")
    quote_time = Column(String(40), default="")
    quote_kind = Column(String(20), default="manual")  # snapshot/realtime/nav/manual
    quote_source = Column(String(40), default="")
    manual = Column(Boolean, default=False)  # True: 不参与行情刷新
    sort = Column(Integer, default=0)
    created_at = Column(DateTime, default=utcnow)
    updated_at = Column(DateTime, default=utcnow, onupdate=utcnow)


class FundComponent(Base):
    __tablename__ = "fund_components"
    id = Column(Integer, primary_key=True, autoincrement=True)
    fund_code = Column(String(24), nullable=False, index=True)
    component_type = Column(String(16), nullable=False)  # asset/industry/stock
    name = Column(String(80), nullable=False)
    weight = Column(Numeric(8, 3), nullable=False)  # percent


class Goal(Base):
    __tablename__ = "goals"
    id = Column(Integer, primary_key=True, autoincrement=True)
    family_id = Column(Integer, ForeignKey("families.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(80), nullable=False)
    target_cents = Column(BigInteger, nullable=False)
    saved_cents = Column(BigInteger, default=0)
    target_date = Column(Date, nullable=False)
    monthly_cents = Column(BigInteger, default=0)
    rate = Column(Numeric(5, 2), default=4.5)
    color = Column(String(16), nullable=True)
    sort = Column(Integer, default=0)
    created_at = Column(DateTime, default=utcnow)
    updated_at = Column(DateTime, default=utcnow, onupdate=utcnow)


class AiPlan(Base):
    __tablename__ = "ai_plans"
    id = Column(Integer, primary_key=True, autoincrement=True)
    family_id = Column(Integer, ForeignKey("families.id", ondelete="CASCADE"), nullable=False, index=True)
    created_by = Column(Integer, ForeignKey("users.id"), nullable=False)
    context_json = Column(JSON, nullable=False)
    variants_json = Column(JSON, nullable=False)
    selected_key = Column(String(24), default="balanced")
    status = Column(String(24), default="generated")  # generated/adopted/superseded
    adopted_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    adopted_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=utcnow)


class RebalanceTask(Base):
    __tablename__ = "rebalance_tasks"
    id = Column(Integer, primary_key=True, autoincrement=True)
    family_id = Column(Integer, ForeignKey("families.id", ondelete="CASCADE"), nullable=False, index=True)
    plan_id = Column(Integer, ForeignKey("ai_plans.id", ondelete="CASCADE"), nullable=False, index=True)
    asset_class_id = Column(Integer, ForeignKey("asset_classes.id"), nullable=False)
    action = Column(String(8), nullable=False)  # buy/sell/hold
    delta_cents = Column(BigInteger, nullable=False)  # signed
    status = Column(String(16), default="pending")  # pending/done/cancelled
    due_date = Column(Date, nullable=True)
    created_at = Column(DateTime, default=utcnow)
    completed_at = Column(DateTime, nullable=True)


class NetWorthSnapshot(Base):
    __tablename__ = "net_worth_snapshots"
    __table_args__ = (UniqueConstraint("family_id", "date", name="uq_snapshot_day"),)
    id = Column(Integer, primary_key=True, autoincrement=True)
    family_id = Column(Integer, ForeignKey("families.id", ondelete="CASCADE"), nullable=False, index=True)
    date = Column(Date, nullable=False)
    total_assets_cents = Column(BigInteger, nullable=False)
    total_liabilities_cents = Column(BigInteger, nullable=False)
    net_worth_cents = Column(BigInteger, nullable=False)


class Quote(Base):
    __tablename__ = "quotes"
    code = Column(String(24), primary_key=True)
    name = Column(String(80), default="")
    price = Column(Numeric(18, 4), nullable=True)
    prev_close = Column(Numeric(18, 4), nullable=True)
    pct = Column(Numeric(8, 3), nullable=True)
    quote_time = Column(String(40), default="")
    kind = Column(String(20), default="realtime")
    source = Column(String(60), default="妙想（东方财富）")
    updated_at = Column(DateTime, default=utcnow, onupdate=utcnow)


class AuditLog(Base):
    __tablename__ = "audit_logs"
    id = Column(Integer, primary_key=True, autoincrement=True)
    family_id = Column(Integer, ForeignKey("families.id", ondelete="CASCADE"), nullable=False, index=True)
    actor_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    actor_name = Column(String(60), default="")
    action = Column(String(40), nullable=False)
    target_type = Column(String(40), default="")
    target_id = Column(String(40), default="")
    summary = Column(String(240), default="")
    diff_json = Column(JSON, nullable=True)
    created_at = Column(DateTime, default=utcnow, index=True)
