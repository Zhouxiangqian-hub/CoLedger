#!/usr/bin/env bash
# Run on the home Mac after pushing code from the company Mac.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -n "$(git status --porcelain)" ]; then
  echo "工作区有未提交的修改，请先检查。部署机不应直接改代码。" >&2
  git status --short
  exit 1
fi
git pull --ff-only

if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

if [ ! -x .venv/bin/python ]; then
  echo "缺少 .venv，请先按 DEPLOY_HOME.md 完成首次安装。" >&2
  exit 1
fi

.venv/bin/pip install -q -r requirements.txt
.venv/bin/python -m app.check_deployment
launchctl kickstart -k "gui/$(id -u)/net.coledger.web"
echo "已更新并重启 net.coledger.web。请访问你的 HTTPS 域名确认。"
