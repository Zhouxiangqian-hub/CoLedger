from pathlib import Path
import time
from collections import defaultdict, deque
from threading import Lock

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware
from sqlalchemy import inspect, text
from sqlalchemy.exc import IntegrityError
from starlette.exceptions import HTTPException as StarletteHTTPException

from .config import ALLOWED_HOSTS, APP_ENV, APP_NAME, APP_VERSION, AUTO_SEED, DATABASE_URL, JWT_SECRET, STATIC_DIR
from .database import Base, engine
from .routers import assets, auth, categories, dashboard, family, ledger, plan

app = FastAPI(title=APP_NAME, version=APP_VERSION,
              docs_url=None if APP_ENV=='production' else '/api/docs', redoc_url=None,
              openapi_url=None if APP_ENV=='production' else '/api/openapi.json')
app.include_router(categories.router)
app.add_middleware(TrustedHostMiddleware,allowed_hosts=ALLOWED_HOSTS)
_auth_attempts=defaultdict(deque)
_auth_lock=Lock()


def _ensure_schema():
    """轻量增量迁移：为旧库补充新增列，并按排序回填目标默认色。"""
    insp = inspect(engine)
    tables = set(insp.get_table_names())
    if "goals" in tables:
        cols = {c["name"] for c in insp.get_columns("goals")}
        if "color" not in cols:
            with engine.begin() as conn:
                conn.execute(text("ALTER TABLE goals ADD COLUMN color VARCHAR(16) NULL"))
    if "goals" in tables:
        from .constants import GOAL_COLORS
        with engine.begin() as conn:
            rows = conn.execute(text("SELECT id, sort FROM goals WHERE color IS NULL OR color = ''")).fetchall()
            for gid, sort in rows:
                idx = (max(1, int(sort or 1)) - 1) % len(GOAL_COLORS)
                conn.execute(text("UPDATE goals SET color = :c WHERE id = :id"), {"c": GOAL_COLORS[idx], "id": gid})
    if "budgets" in tables:
        cols = {c["name"] for c in insp.get_columns("budgets")}
        if "category2" not in cols:
            with engine.begin() as conn:
                conn.execute(text("ALTER TABLE budgets ADD COLUMN category2 VARCHAR(40) NOT NULL DEFAULT ''"))
        if engine.dialect.name == "mysql":
            with engine.begin() as conn:
                exists = conn.execute(text(
                    "SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() "
                    "AND table_name = 'budgets' AND index_name = 'uq_budget_cat'"
                )).scalar()
                if exists:
                    conn.execute(text("ALTER TABLE budgets DROP INDEX uq_budget_cat"))


@app.on_event("startup")
def _startup():
    if APP_ENV=='production' and (JWT_SECRET=='coledger-local-dev-secret-change-me-in-production' or len(JWT_SECRET)<32):
        raise RuntimeError('生产环境必须设置至少 32 字符的随机 JWT_SECRET')
    Base.metadata.create_all(bind=engine)
    _ensure_schema()
    if AUTO_SEED:
        from .seed import seed_if_empty
        seed_if_empty()
    else:
        from .seed import bootstrap_owner_if_empty
        bootstrap_owner_if_empty()
    from .seed import ensure_demo_family
    ensure_demo_family()
    from .categories import ensure_all_families_categories
    ensure_all_families_categories()


@app.middleware('http')
async def security_and_rate_limit(request: Request, call_next):
    path=request.url.path
    rate_key=None
    if path in {'/api/auth/login','/api/auth/register'}:
        now=time.monotonic();key=(request.client.host if request.client else 'unknown',path)
        max_count,window=(12,300) if path.endswith('login') else (4,3600)
        with _auth_lock:
            q=_auth_attempts[key]
            while q and now-q[0]>window:q.popleft()
            if len(q)>=max_count:
                return JSONResponse(status_code=429,content={'detail':'尝试次数过多，请稍后再试','ok':False},headers={'Retry-After':str(max(1,int(window-(now-q[0]))))})
        rate_key=key
    response=await call_next(request)
    if rate_key and response.status_code in {400,401,422}:
        with _auth_lock:
            _auth_attempts[rate_key].append(time.monotonic())
    response.headers.setdefault('X-Content-Type-Options','nosniff')
    response.headers.setdefault('Referrer-Policy','strict-origin-when-cross-origin')
    response.headers.setdefault('X-Frame-Options','DENY')
    response.headers.setdefault('Permissions-Policy','camera=(), microphone=(), geolocation=()')
    response.headers.setdefault('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'")
    if path.startswith('/api/'):
        response.headers.setdefault('Cache-Control','no-store')
    return response


@app.exception_handler(StarletteHTTPException)
async def http_exc_handler(request: Request, exc: StarletteHTTPException):
    detail = exc.detail
    if isinstance(detail, dict):
        detail = detail.get("message") or str(detail)
    return JSONResponse(status_code=exc.status_code, content={"detail": detail, "ok": False})


@app.exception_handler(RequestValidationError)
async def validation_exc_handler(request: Request, exc: RequestValidationError):
    errors = exc.errors()
    first = errors[0] if errors else {}
    loc = ".".join(str(x) for x in first.get("loc", []) if x not in ("body", "query", "path"))
    msg = first.get("msg", "参数不合法")
    return JSONResponse(status_code=422, content={"detail": f"参数校验失败：{loc or '请求'} - {msg}", "ok": False, "errors": [
        {"loc": list(e.get("loc", [])), "msg": e.get("msg", ""), "type": e.get("type", "")} for e in errors
    ]})


@app.exception_handler(IntegrityError)
async def integrity_exc_handler(request: Request, exc: IntegrityError):
    return JSONResponse(status_code=409, content={"detail": "数据冲突：请检查是否重复或存在关联数据", "ok": False})


app.include_router(auth.router)
app.include_router(dashboard.router)
app.include_router(family.router)
app.include_router(ledger.router)
app.include_router(assets.router)
app.include_router(plan.router)

if (STATIC_DIR / "css").exists():
    app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


@app.get("/", include_in_schema=False)
def index():
    return FileResponse(str(STATIC_DIR / "index.html"))


@app.get("/favicon.ico", include_in_schema=False)
def favicon():
    return JSONResponse(status_code=204, content=None)


@app.get("/api/health")
def health():
    from sqlalchemy import text
    backend = engine.url.get_backend_name()
    db_ok = True
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
    except Exception:
        db_ok = False
    public={"ok":db_ok,"app":APP_NAME,"version":APP_VERSION}
    if APP_ENV!='production': public.update({"storage":backend,"database":engine.url.database,"db_ok":db_ok})
    return public
