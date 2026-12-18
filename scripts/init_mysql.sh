#!/usr/bin/env bash
set -euo pipefail
MYSQL_BIN="${MYSQL_BIN:-/opt/homebrew/opt/mysql/bin/mysql}"
ROOT_USER="${MYSQL_ROOT_USER:-root}"
ROOT_PASS="${MYSQL_ROOT_PASSWORD:-}"
APP_USER="${COLEDGER_DB_USER:-coledger_app}"
APP_PASS="${COLEDGER_DB_PASS:-}"
DB_NAME="${COLEDGER_DB_NAME:-coledger}"

if [[ ! "$APP_PASS" =~ ^[A-Za-z0-9_-]{24,}$ ]]; then
  echo "请先设置 COLEDGER_DB_PASS 为至少 24 位 URL 安全随机密码，例如 openssl rand -hex 24。" >&2
  exit 1
fi
if [[ ! "$APP_USER" =~ ^[a-zA-Z0-9_]+$ || ! "$DB_NAME" =~ ^[a-zA-Z0-9_]+$ ]]; then
  echo "数据库名和用户名只允许英文字母、数字、下划线。" >&2
  exit 1
fi
ROOT_CNF=""
cleanup() { [ -z "$ROOT_CNF" ] || rm -f "$ROOT_CNF"; }
trap cleanup EXIT
if [ -n "$ROOT_PASS" ]; then
  ROOT_CNF="$(mktemp)"
  chmod 600 "$ROOT_CNF"
  printf '[client]\nuser=%s\npassword=%s\n' "$ROOT_USER" "$ROOT_PASS" > "$ROOT_CNF"
  AUTH=(--defaults-extra-file="$ROOT_CNF")
else
  AUTH=(-u"$ROOT_USER")
fi
if [ "${MYSQL_USE_SUDO:-0}" = 1 ]; then MYSQL_CMD=(sudo "$MYSQL_BIN" "${AUTH[@]}"); else MYSQL_CMD=("$MYSQL_BIN" "${AUTH[@]}"); fi

"${MYSQL_CMD[@]}" <<SQL
CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS '${APP_USER}'@'localhost' IDENTIFIED BY '${APP_PASS}';
CREATE USER IF NOT EXISTS '${APP_USER}'@'127.0.0.1' IDENTIFIED BY '${APP_PASS}';
GRANT ALL PRIVILEGES ON \`${DB_NAME}\`.* TO '${APP_USER}'@'localhost';
GRANT ALL PRIVILEGES ON \`${DB_NAME}\`.* TO '${APP_USER}'@'127.0.0.1';
FLUSH PRIVILEGES;
SQL

echo "MySQL schema 已建立：${DB_NAME}。应用账号仅允许本机连接。"
echo "将 DATABASE_URL 设置为 mysql+pymysql://${APP_USER}:<secret>@127.0.0.1:3306/${DB_NAME}?charset=utf8mb4"
