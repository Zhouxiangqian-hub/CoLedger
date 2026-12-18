import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
STATIC_DIR = BASE_DIR / "static"

# 切换存储源只需修改 DATABASE_URL：
#   MySQL:  mysql+pymysql://coledger:coledger_local@127.0.0.1:3306/coledger?charset=utf8mb4
#   SQLite: sqlite:///./coledger.db
DATABASE_URL = os.getenv(
    "DATABASE_URL",
    "mysql+pymysql://coledger:coledger_local@127.0.0.1:3306/coledger?charset=utf8mb4",
)
APP_ENV = os.getenv('APP_ENV','development').lower()
JWT_SECRET = os.getenv("JWT_SECRET", "coledger-local-dev-secret-change-me-in-production")
JWT_ALGORITHM = "HS256"
TOKEN_TTL_HOURS = int(os.getenv("TOKEN_TTL_HOURS", "72"))
QUOTE_CACHE_TTL = int(os.getenv("QUOTE_CACHE_TTL", "60"))
MX_DATA_SKILL_DIR = os.getenv("MX_DATA_SKILL_DIR", os.path.expanduser("~/.agents/skills/mx-data"))
APP_NAME = "合账 CoLedger"
APP_VERSION = "2.0.0"
APP_HOST = os.getenv('APP_HOST','127.0.0.1')
AUTO_SEED = os.getenv('AUTO_SEED','0' if APP_ENV=='production' else '1').lower() not in {'0','false','no'}
ALLOW_REGISTRATION = os.getenv('ALLOW_REGISTRATION','false' if APP_ENV=='production' else 'true').lower() not in {'0','false','no'}
BOOTSTRAP_ADMIN_NAME = os.getenv('BOOTSTRAP_ADMIN_NAME','').strip()
BOOTSTRAP_ADMIN_EMAIL = os.getenv('BOOTSTRAP_ADMIN_EMAIL','').strip().lower()
BOOTSTRAP_ADMIN_PASSWORD = os.getenv('BOOTSTRAP_ADMIN_PASSWORD','')
BOOTSTRAP_FAMILY_NAME = os.getenv('BOOTSTRAP_FAMILY_NAME','家庭账本').strip()
ALLOWED_EMAIL_DOMAINS = {x.strip().lower() for x in os.getenv('ALLOWED_EMAIL_DOMAINS','').split(',') if x.strip()}
ALLOWED_HOSTS = [x.strip() for x in os.getenv('ALLOWED_HOSTS','localhost,127.0.0.1,testserver').split(',') if x.strip()]

# 固定汇率（基准币种 CNY）。生产环境可替换为每日汇率表。
FX_RATES = {"CNY": 1.0, "HKD": 0.92, "USD": 7.20}
FX_LABELS = {"CNY": "人民币", "HKD": "港币", "USD": "美元"}
