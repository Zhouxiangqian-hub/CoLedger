# 家庭服务器部署与远程访问

## 结论

可以。闲置电脑同时运行 CoLedger 和 MySQL 时，**业务数据就存放在那台电脑的 MySQL 数据目录**；手机、平板和其他电脑只通过 HTTPS 访问应用，不需要安装数据库客户端。

当前开发机的数据位置已确认：Homebrew MySQL datadir 为 `/opt/homebrew/var/mysql/`，数据库名 `coledger`；开发应用监听 `127.0.0.1:8787`。MySQL 已改为监听 loopback，不接受家庭网络上的数据库直连。新服务器上的 datadir 由其 MySQL 安装决定（Linux 通常是 `/var/lib/mysql/`）。

**建议优先级**：

1. 仅家庭成员访问：Tailscale 私有网络 + HTTPS Serve，不开路由器入站端口。
2. 任何浏览器都要访问：Cloudflare Tunnel + Cloudflare Access，或 Caddy + HTTPS；不要把 8787 或 3306 直接转发到公网。

不建议为了可访问而直接暴露 MySQL。即使公网方案，3306/33060 仍只监听本机。

## 家庭局域网服务器准备

常年运行的 Linux 小主机 / NAS / Mac mini 都可以。保持有线网络、关闭自动睡眠，最好有 UPS。先在服务器本机完成：

1. 安装 MySQL 8+、Python 3.12+，复制本项目到 `/opt/coledger`（Linux）或用户目录（macOS）。
2. 将 MySQL `bind-address` 设为 `127.0.0.1` 后重启数据库。Linux 示例 `/etc/mysql/mysql.conf.d/coledger.cnf`：

   ```ini
   [mysqld]
   bind-address=127.0.0.1
   mysqlx-bind-address=127.0.0.1
   port=3306
   ```

   macOS/Homebrew 可参考 `deploy/mysql-loopback.cnf.example`，默认配置位置是 `/opt/homebrew/etc/my.cnf`。用 `SHOW GLOBAL VARIABLES WHERE Variable_name IN ('bind_address','mysqlx_bind_address');` 验证两项均为 `127.0.0.1`。不要对局域网或公网开放 3306/33060。

3. 生成独立的数据库账号密码，建立空数据库：

   ```bash
   export COLEDGER_DB_PASS="$(openssl rand -hex 24)"
   ./scripts/init_mysql.sh
   ```

   记录生成的密码，在 `.env` 的 `DATABASE_URL` 中使用同一个密码。不要复用 MySQL root 账号。Ubuntu/Debian 若 root 只允许 socket 登录，可加 `MYSQL_USE_SUDO=1 MYSQL_BIN=/usr/bin/mysql`。

4. 创建 Python 虚拟环境、安装依赖、配置生产环境：

   ```bash
   cd /opt/coledger
   python3 -m venv .venv
   .venv/bin/pip install -r requirements.txt
   cp .env.example .env
   chmod 600 .env
   ```

   在 `.env` 中设置唯一域名和密钥：

   ```dotenv
   APP_ENV=production
   APP_HOST=127.0.0.1
   PORT=8787
   ALLOWED_HOSTS=localhost,127.0.0.1,ledger.example.com
   TRUSTED_PROXIES=127.0.0.1
   DATABASE_URL=mysql+pymysql://coledger_app:<数据库密码>@127.0.0.1:3306/coledger?charset=utf8mb4
   JWT_SECRET=<至少32字符的随机值>
   AUTO_SEED=0
   ALLOW_REGISTRATION=0
   BOOTSTRAP_ADMIN_NAME=<户主称呼>
   BOOTSTRAP_ADMIN_EMAIL=<户主邮箱>
   BOOTSTRAP_ADMIN_PASSWORD=<至少16字符的唯一密码>
   BOOTSTRAP_FAMILY_NAME=<家庭名称>
   ```

   生成密钥可用 `openssl rand -hex 32`。密码只写入权限为 `600` 的环境文件，特殊字符需按 `.env` 语法引用。首位户主创建成功后，从环境文件移除 `BOOTSTRAP_ADMIN_PASSWORD` 并重启。

   检查生产配置并启动：

   ```bash
   .venv/bin/python -m app.check_deployment
   ./run.sh
   ```

   空库生产启动不会填入演示数据；未设置首位户主配置时会拒绝启动。生产 API 文档和开放注册默认关闭。

## 开机自启

### Linux / systemd

按实际路径调整 `deploy/coledger.service.example`，放到 `/etc/systemd/system/coledger.service`。更安全的做法是把环境文件放在 `/etc/coledger/coledger.env`、设为 `root:coledger` 且权限 `640`，并在 unit 中设置 `EnvironmentFile`；服务用户仅获项目读取权限。

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now coledger
sudo systemctl status coledger
```

启动成功后，移除 `/etc/coledger/coledger.env` 中的 `BOOTSTRAP_ADMIN_*`，然后 `sudo systemctl restart coledger`。若通过 Cloudflare/Caddy/Tailscale 从专用域名访问，将该精确域名填进 `ALLOWED_HOSTS`。

### macOS / LaunchAgent

让常用用户登录后常驻：复制 `deploy/com.coledger.app.plist.example` 到 `~/Library/LaunchAgents/com.coledger.app.plist`，替换 `REPLACE_ME` 为实际用户名和项目路径；`PYTHON` 应指向项目的 `.venv/bin/python`，并先创建日志目录：

```bash
mkdir -p ~/Library/Logs
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.coledger.app.plist
launchctl kickstart -k gui/$(id -u)/net.coledger.web
launchctl print gui/$(id -u)/net.coledger.web
```

LaunchAgent 随用户登录启动；若重启后无人登录，可在 macOS 开启自动登录、改用 LaunchDaemon，或选择 Linux/systemd 小主机。不要以 root 运行 Web 应用。长期作服务器的 Mac 应在「系统设置 → 能源」关闭自动睡眠、开启断电后自动启动；MacBook 合盖通常仍会睡眠，更适合 Mac mini / 台式机。

每日自动备份用 `deploy/com.coledger.backup.plist.example`：同样替换 `REPLACE_ME` 后复制到 `~/Library/LaunchAgents/net.coledger.backup.plist` 并 `launchctl bootstrap gui/$(id -u) ...`。备份存于 `~/Library/Application Support/CoLedger/backups`，仍应另存到加密外置盘或可信异地存储。

## 远程访问方式 A：Tailscale（家庭私有，优先推荐）

1. 在家用服务器和家人手机/电脑安装 Tailscale，加入同一个 tailnet。
2. 保持应用只监听 `127.0.0.1:8787`，`ALLOWED_HOSTS` 加入该服务器的 MagicDNS 主机名。
3. 在 Tailscale Serve 将 HTTPS 主机转发到 `http://127.0.0.1:8787`。Serve 命令会随客户端版本更新，按 Tailscale 管理页生成的命令启用；验证状态后把 `APP_HOST` 与 `TRUSTED_PROXIES` 保持 loopback。
4. 家人通过 Tailscale 主机名打开 HTTPS 地址。关闭 Tailscale Serve 后，外网无法访问；无需路由器端口映射。

这是最适合只给家庭成员使用的方案。不要启用 Funnel，除非你明确需要公开服务。

## 远程访问方式 B：Cloudflare Tunnel + Access（公网域名，不开入站端口）

适合家庭成员不想安装 Tailscale、需要用普通浏览器访问的情况。

1. 准备自己的域名并接入 Cloudflare。
2. 在家用服务器安装 `cloudflared`，创建 Tunnel，将 `ledger.example.com` 的流量转发到 `http://127.0.0.1:8787`，并配置 cloudflared 开机自启。
3. 在 Cloudflare Access 创建应用策略，只允许家庭成员的指定邮箱登录；不要把 Tunnel 设成任何人都能访问。
4. `.env` 设置 `ALLOWED_HOSTS=ledger.example.com,localhost,127.0.0.1`、`APP_HOST=127.0.0.1`、`TRUSTED_PROXIES=127.0.0.1`。
5. 域名只指向 Tunnel。路由器不需要开放 80/443 入站；MySQL 端口始终只在 loopback。

域名与 Access 配置属于 Cloudflare 账户侧，需由账户持有人完成授权；隧道凭证应视同密码保管。

## 远程访问方式 C：自有域名 + Caddy（需要路由器转发）

1. 域名 DNS/DDNS 指向家庭公网 IP；确认 ISP 未使用 CGNAT。若是 CGNAT，改用上面的 Tunnel/Tailscale。
2. Caddy 使用 `deploy/Caddyfile.example` 自动申请和续签 HTTPS 证书，`ALLOWED_HOSTS` 配为自己的精确域名。
3. 路由器仅将 **80/443 转发给 Caddy**。Caddy 再反向代理到 `127.0.0.1:8787`。
4. 防火墙拒绝外部访问 `8787`、`3306`、`33060` 和数据库管理端口；SSH 也只允许密钥登录并限制来源。
5. 公网登录页目前没有 MFA；至少使用强唯一密码、HTTPS、IP/访问策略限制和快速安全更新。若要给不熟悉的用户开放，不应仅靠应用密码，先在代理前配置 Access / VPN。

### macOS + 自有公网域名：直接 Caddy 的具体步骤

macOS 非 root 用户不能绑定 80/443 端口（本机已实测），所以 Caddy 必须以 root 的 Homebrew 服务运行，CoLedger 本身仍以普通用户运行并只监听 `127.0.0.1:8787`。

1. 将域名 `ledger.example.com` 的 DNS `A` 记录指向家庭公网 IPv4（如有固定 IPv6 可添加 `AAAA`）。如果使用 Cloudflare 代理（橙云），要么改为 DNS-only 再走 Caddy，要么直接使用上面的 Cloudflare Tunnel 方案。
2. 在路由器把外部 **TCP 80 和 443** 转发到 Mac 的固定局域网 IP；不要转发 8787、3306、33060。路由器 WAN IP 与 `curl -4 ifconfig.me` 不一致、或 WAN 地址属于 `100.64.0.0/10` 时通常是 CGNAT，端口转发不可用，应改用 Tunnel 或 Tailscale。中国大陆家宽还可能需要备案且运营商可能封锁 80/443，请先确认线路条件。
3. 安装并配置 Caddy：

   ```bash
   brew install caddy
   sudo cp deploy/Caddyfile.example /opt/homebrew/etc/Caddyfile
   # 将文件里的 ledger.example.com 改为自己的域名
   sudo caddy validate --config /opt/homebrew/etc/Caddyfile
   sudo brew services start caddy
   ```

   因为绑定低端口，必须用 `sudo brew services`；Caddy 自动申请/续期 Let's Encrypt 证书，并要求域名和 80/443 已可从公网到达。Homebrew Caddy 的证书数据目录是 `/opt/homebrew/var/lib`，升级与备份时留意。
4. macOS 防火墙若开启，在「系统设置 → 网络 → 防火墙 → 选项」允许 `/opt/homebrew/opt/caddy/bin/caddy` 接受入站连接。无需对公网开放任何数据库端口。
5. `.env` 设置 `ALLOWED_HOSTS=ledger.example.com,localhost,127.0.0.1`、`APP_HOST=127.0.0.1`、`TRUSTED_PROXIES=127.0.0.1`。启动 CoLedger 的 LaunchAgent 后，手机用 `https://ledger.example.com` 验证登录、登出与 HTTPS 证书续期。
6. 动态公网 IP 需要 DDNS：在路由器或域名商处更新 `A` 记录。若不想暴露家庭 IP、没有公网 IP 或 80/443 被封，优先选 Cloudflare Tunnel（macOS 无需 root 绑定低端口）。

## 备份与恢复

`scripts/backup_mysql.sh` 通过临时权限 `600` 的 MySQL 客户端凭据文件，生成压缩备份到 `~/coledger-backups/`。备份目录默认权限 `700`、文件 `600`。生产计划任务可安装 `deploy/coledger-backup.service.example` 与 `deploy/coledger-backup.timer.example` 每天执行；也可用 cron。备份应另存一份到加密外置盘或可信异地存储。

```bash
# 使用项目 .env
./scripts/backup_mysql.sh

# systemd 部署时
ENV_FILE=/etc/coledger/coledger.env ./scripts/backup_mysql.sh

# 恢复到已创建的空数据库（先停应用，确认备份文件后执行）
gzip -dc ~/coledger-backups/coledger-YYYYMMDD-HHMMSS.sql.gz | mysql -u coledger_app -p coledger
```

定期在隔离数据库恢复一次，确认备份可用；不要只把备份留在同一块硬盘。

## 从当前开发机迁移

当前开发库包含演示家庭和演示流水，**不建议原样导出到家用生产服务器**。推荐在服务器新建空数据库、用 bootstrap 创建自己的户主家庭，再录入真实账户/数据。若确需搬迁已有真实数据，先确认源库中没有演示/测试家庭，做备份、检查家庭与成员表后再迁移；导出 JSON 目前用于备份/检查，不是数据库完整恢复包。

## 公司电脑写代码 → 家里 Mac 运行

**代码通过私有 Git 仓库同步，数据只在家庭 MySQL 中。**

1. 在公司电脑初始化 Git 并推送到 GitHub 私有仓库（当前项目还没有 `.git` 目录，需要你先建立仓库并授权）：

   ```bash
   cd /Users/xxz/coledger
   chmod +x run.sh scripts/*.sh
   git init
   git add .
   git status                 # 确认没有 .env、数据库文件、备份、截图
   git commit -m "CoLedger Harbor"
   gh repo create coledger --private --source=. --remote=origin --push
   ```

   没有 `gh` 就在 GitHub 网页创建**私有**仓库，再按页面提示 `git remote add origin ...` 和 `git push -u origin main`。`.gitignore` 已排除 `.env*`（保留两个示例模板）、`*.db`、`*.sql.gz`、`backups/`、`screenshots/` 和 `.venv/`。**不要提交真实密码、MX_APIKEY、生产 `.env`、数据库备份或家庭流水。**

2. 在家里 Mac 上安装 `git`、Homebrew 工具，并用**只读 Deploy Key**（更安全）或 GitHub 登录拉取：

   ```bash
   brew install git mysql python@3.12 caddy
   brew services start mysql
   mkdir -p ~/coledger && cd ~/coledger
   git clone git@github.com:<你的账号>/coledger.git .
   python3.12 -m venv .venv
   .venv/bin/pip install -r requirements.txt
   ```

   然后按前面的步骤初始化 MySQL、创建生产 `.env`、安装 LaunchAgent 和公网入口。公司电脑和家里 Mac 之间用 GitHub 只传代码；`.env` 和数据库要各自在部署机准备。

3. 日常发布：公司电脑 `git push`；家里 Mac 执行：

   ```bash
   ./scripts/update_macos.sh
   ```

   脚本会拒绝脏工作区，`git pull --ff-only`，安装依赖，运行 `app.check_deployment`，最后 `launchctl kickstart -k gui/$(id -u)/net.coledger.web` 重启应用。上线前先用 `python3 -m app.seed --reset` **不要**在生产库运行；生产库的数据不要走 Git。

4. 域名解析与 Caddy/Tunnel 配置不随代码提交。DNS、路由器端口转发和证书首次配置时在家庭 Mac 完成；后续代码更新通常无需重新配置。若通过 Cloudflare Tunnel，可额外安装 cloudflared 并让它开机启动。

> 注意：当前项目用 `create_all` 建表，尚未引入 Alembic。未来若改了表结构，代码更新后还需要单独做数据库迁移，不要假设 `git pull` 会自动修改已有生产表。

## 公网发布前检查

- `APP_ENV=production`，唯一的 `JWT_SECRET`，唯一 DB 用户/强密码，生产种子/开放注册关闭。
- MySQL `bind_address=127.0.0.1`，应用 `APP_HOST=127.0.0.1`，`ALLOWED_HOSTS` 是精确域名。
- 仅 HTTPS 入口；代理前加家庭成员访问策略；`/api/docs` 已在生产关闭。
- MySQL 不做端口转发、不做公网监听；防火墙和路由器规则复查。
- 备份加密/异地保存并实际恢复演练；主机更新、磁盘加密、自动休眠关闭。
