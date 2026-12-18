#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
APP_ENV="${APP_ENV:-development}"
if [ ! -f .env ] && [ "$APP_ENV" = production ]; then
  echo "生产启动缺少 .env；复制 .env.example，填写密钥、域名、数据库和首位管理员配置。" >&2
  exit 1
fi
if [ ! -f .env ]; then
  echo "警告：使用仅限本机开发的默认配置；公网部署必须配置生产 .env。" >&2
fi
if [ -f .env ]; then set -a; source .env; set +a; fi
export APP_ENV="${APP_ENV:-development}"
if [ "$APP_ENV" != production ]; then
  export DATABASE_URL="${DATABASE_URL:-mysql+pymysql://coledger:coledger_local@127.0.0.1:3306/coledger?charset=utf8mb4}"
  export JWT_SECRET="${JWT_SECRET:-local-development-secret-not-for-production}"
  export AUTO_SEED="${AUTO_SEED:-1}"
  export ALLOW_REGISTRATION="${ALLOW_REGISTRATION:-1}"
fi
: "${DATABASE_URL:?必须配置 DATABASE_URL}"
: "${JWT_SECRET:?必须配置 JWT_SECRET}"
PYTHON="${PYTHON:-python3}"
PORT="${PORT:-8787}"
APP_HOST="${APP_HOST:-127.0.0.1}"
echo "合账 CoLedger： http://${APP_HOST}:${PORT} (${APP_ENV:-development})"
"$PYTHON" -m app.check_deployment
exec "$PYTHON" -m uvicorn app.main:app --host "$APP_HOST" --port "$PORT" --proxy-headers --forwarded-allow-ips="${TRUSTED_PROXIES:-127.0.0.1}"
