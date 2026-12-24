# 合账 CoLedger · 家庭与个人财务管理平台

> 一家人共用一本账——权限分得清、资产看得全、目标管得住、AI 帮得上。

一个可自托管的全栈产品：**FastAPI + MySQL + 原生模块化前端**。金额以「分」存储，权限在后端强制校验，数据经 SQLAlchemy 仓储层访问；可通过 `DATABASE_URL` 切换 SQLite 等存储源。家庭服务器、HTTPS 远程访问和备份说明见 [`DEPLOY_HOME.md`](DEPLOY_HOME.md)。

在线试用： https://jumi.cc.cd/#dashboard
---

## 1. 本机开发与试用

```bash
# 已安装依赖且本机 MySQL 正常运行时
cd /Users/xxz/coledger
./run.sh
# 打开 http://127.0.0.1:8787
```

全新开发机安装：`python3 -m pip install -r requirements.txt`、`brew services start mysql`、`export COLEDGER_DB_PASS="$(openssl rand -hex 24)"`、`./scripts/init_mysql.sh`；复制 `.env.development.example` 为 `.env`，将刚生成的密码填入 `DATABASE_URL` 再运行。首次开发启动自动载入演示家庭。生产部署使用独立配置且不载入演示数据，见 [`DEPLOY_HOME.md`](DEPLOY_HOME.md)。

> 下方演示账号只用于本机体验；不要把示例数据库、演示账号或演示数据迁到公网家庭账本。

### 演示账号（密码均为 `demo1234`）

| 姓名 | 邮箱 | 角色 | 体验重点 |
|---|---|---|---|
| 林川 | `linchuan@coledger.local` | 户主 | 全部权限：账户、持仓、配置、AI 方案采纳、成员管理、审计 |
| 苏敏 | `sumin@coledger.local` | 财务管理员 | 管理账户/资产/预算，可邀请成员，但不能改户主与成员角色 |
| 苏悦 | `suyue@coledger.local` | 成员 | 记账、看家庭汇总、参与目标与预算；不能改账户/持仓/配置 |
| 林小满 | `xiaoman@coledger.local` | 子女 | 财商模式：仅进入个人记账，只看到自己的零花账户与流水 |
| 张律 | `zhanglv@coledger.local` | 顾问 | 只读看大盘、资产、透视与规划；无流水、无任何写操作 |

登录页可一键切换演示身份，也可以直接「创建家庭」注册新账号。

---

## 2. 产品功能

| 模块 | 能力 |
|---|---|
| **财务概览** | 净资产及变动明细、本月结余、名义与实际购买力趋势、资产分布、最近流水、目标进度与预算入口 |
| **收支账本** | 手动记、说说记、批量记（一次提交 1–100 笔支出）；按月检索、按天分组、筛选、编辑删除、分类预算、消费分析、成员占比 |
| **资产与账户** | 现金/银行/电子钱包/定期/投资/房产/其他/负债账户；账户当前余额编辑；持仓（基金、ETF、股票、银行理财等）市值 = 数量 × 价格 × 汇率；今日/累计盈亏；YTD 行情刷新；公开/私密账户 |
| **资产透视** | 按成员、币种、流动性、风险四个切面；点击切片下钻到可见的账户/持仓；保密桶只汇总不下钻；基金底层穿透（资产大类、行业、重仓股） |
| **理财规划** | 家庭目标 CRUD + 复利月供测算/在轨状态；实际配置 vs 目标配置；目标权重与类别编辑（内置四类可改名改参数不可删，自定义类别可从类别库添加/删除/自动重分配）；每个类别可添加二级子类并按类内占比拆分；配置图谱支持堆叠条形图、环形图、南丁格尔玫瑰图、对比条形图切换；持仓收益；Agent 配置分析（读取当前持仓/目标，可按需挂载 mx-data、mx-search 金融 skill 并调用工具，未配置或失败时回退本地规则模板）；采纳后生成调仓任务并跟踪完成/取消 |
| **家庭与权限** | 成员邀请/编辑/移除、角色模型、权限矩阵、审计日志、家庭名称/CPI 设置、导出可见数据 JSON |

### 视觉与交互（Harbor）

- 海湾帆船插画与图标位于 `static/harbor.svg`、`static/mark.svg`，视觉层为 `static/css/harbor.css` 和基础 `app.css`。无需构建。
- 点击首页净资产下方的变动数字查看归因；点击资产分类、目标或流水直达对应明细。趋势图可用鼠标、触屏或方向键逐点查看。
- `N` 快速记账，保存后回到原页面。浏览器支持前进、后退和刷新当前模块。账本中的「消费分析」展示按整月计算的趋势及占比。
- 隐私模式隐藏主内容和提示，浏览器记住选择；这是屏幕遮挡功能，不是退出账号。
- 可用性细节：加载/空/错误状态、表单校验、toast、确认弹窗、按钮加载态、键盘 `⌘/Ctrl+Enter` 保存、`Esc` 关闭、减少动效偏好适配。

---

## 3. 技术架构

```text
static/ (原生 ES Modules + 手写 SVG 图表)
        │  fetch /api/*  (JWT Bearer)
        ▼
app/main.py  FastAPI
        ├─ routers/  auth · dashboard · family · ledger · assets · plan
        ├─ services  finance(资产/透视) · ledger_service · nlp_service
        │            plan_service(配置方案) · agent_service(Agent) · financial_skills(金融skill) · quote_service(妙想)
        ├─ models.py SQLAlchemy 2 ORM（MySQL / SQLite 通用）
        └─ database.py  DATABASE_URL 切换存储源
```

- **认证**：邮箱 + PBKDF2-SHA256 密码；JWT（PyJWT，HS256，默认 72h）。
- **金额**：后端一律用整数「分」（`BigInteger`），展示层做万/亿格式化。
- **持仓**：`市值 = 数量 × 最新价 × 汇率`；`成本 = 数量 × 平均成本`；汇率常量 `CNY=1 / HKD=0.92 / USD=7.20`。
- **行情**：复用本地妙想 skill `~/.agents/skills/mx-data`，服务端读取 `MX_APIKEY`（不暴露给前端）；60 秒缓存、2 并发、重试；更新 `quotes` 表与持仓价格。手动估值持仓不参与刷新。没有 API Key 时仍可用内置快照与全部功能。
- **配置 Agent**：可选接入任意 OpenAI-compatible Chat Completions 模型（`PLAN_AGENT_BASE_URL/API_KEY/MODEL`），通过 tool calling 挂载本地金融 skill（默认 `PLAN_AGENT_SKILLS=mx-data,mx-search`）。Agent 读取共享投资持仓、类别、目标快照后，可按需调用 `mx-data` 查行情/财务/资金、调用 `mx-search` 查研报/政策/新闻，再输出三套类别权重与理由；服务端校验权重并统一计算目标金额、调仓差额与风险等级。未配置模型时使用本地规则模板；配置了 Agent 但模型失败时按 `PLAN_AGENT_FALLBACK_RULES` 回退并明确提示。始终「只建议、人工确认、不自动交易」。
- **审计**：记账、账户/持仓/类别/成员/预算/目标变更、AI 生成与采纳、行情刷新、家庭设置都会写入 `audit_logs`。

### 存储源切换

默认使用本机 MySQL：

```bash
DATABASE_URL=mysql+pymysql://coledger:coledger_local@127.0.0.1:3306/coledger?charset=utf8mb4
```

切换到 SQLite 只需换一行（无需改任何业务代码）：

```bash
DATABASE_URL=sqlite:///./coledger.db ./run.sh
```

已实际验证：SQLite 下启动、自动种子、登录、大盘、流水、资产、透视、AI 与目标写入全部通过。生产如需正式迁移，可在现有 SQLAlchemy 模型上接入 Alembic；仓储边界已集中在 `app/models.py` + 各 service，替换为 PostgreSQL 等高可用库同样只需更换驱动 URL 并补充迁移。

---

## 4. 权限与隐私模型

三层：**角色（功能权限） × 数据范围（行级） × 字段脱敏（列级）**。

| 能力 | 户主 | 管理员 | 成员 | 子女 | 顾问 |
|---|---|---|---|---|---|
| 记账 / 编辑流水 | ✓ | ✓ | ✓ | 仅个人 | — |
| 管理账户与持仓 | ✓ | ✓ | — | — | — |
| 查看家庭净资产 | ✓ | ✓ | 汇总 | — | ✓ |
| 查看流水明细 | ✓ | ✓ | 按可见 | 仅本人 | — |
| 预算 / 目标管理 | ✓ | ✓ | ✓ | — | — |
| 编辑配置类别 | ✓ | ✓ | — | — | — |
| 邀请 / 管理成员 | ✓ | 邀请 | — | — | — |
| 采纳 AI 方案 / 调仓任务 | ✓ | ✓ | — | — | — |
| 查看审计 / 导出数据 | ✓ | ✓ | — | — | — |

关键保障：

- 私密账户**仅归属人本人可见**。其他成员（包括户主/管理员）在账户、持仓、流水明细中看不到；只以「保密桶」计入家庭总资产与对应切片汇总。
- 资产透视的保密桶不可下钻；成员/子女/顾问均受同一规则约束。
- 子女仅可记本人账户、本人流水，无法进入大盘、资产、规划与家庭模块。
- 所有权限在后端依赖 `require_perm` / `require_role` 强制校验，前端只做展示裁剪。

---

## 5. 核心口径

| 指标 | 口径 |
|---|---|
| 现金账户估值 | 基准余额 + 已记录流水净额（收入/报销为 +，支出/借还为 −，转账一减一加） |
| 投资账户估值 | 账户内现金 + 持仓市值之和 |
| 总资产 / 负债 / 净资产 | 总资产 = 所有计入净资产的非负债账户价值；净资产 = 总资产 − 总负债 |
| 今日盈亏 | `市值 × 涨跌幅 / (100 + 涨跌幅)`（或昨收计算） |
| 累计盈亏 | 市值 − 成本 |
| 本月收支 | 收入 = 收入 + 报销；支出 = 支出；转账与借还不计入消费；储蓄率 = 结余 / 收入 |
| 真实购买力增长 | `(期末/期初) / (1+CPI)^年数 − 1` |
| 净资产变动 | 期初快照 + 区间可见收支结余 + 其他变动 = 当前净资产。其他变动包括估值和账户调整，不等同于投资回报。CPI 仅用于折算购买力。 |
| 目标月供 | 已备金额按年化复利增长后，差额按年金公式求月供；`月供需 ≤ 已设月供 × 1.02` 记为在轨 |
| 基金穿透 | 基金按 `fund_components` 披露权重穿透；直接股票按 100% 权益 + 行业计入；银行理财按债券、存款按现金映射；披露覆盖率单独展示 |

> 所有模拟数据中的银行理财、基金披露持仓、行情快照均为演示口径；生产环境请替换为持牌行情与真实披露数据。

---

## 6. 目录结构

```text
/Users/xxz/coledger/
├─ app/
│  ├─ main.py                  FastAPI 入口、静态托管、异常处理
│  ├─ config.py                DATABASE_URL / JWT / 汇率 / 行情配置
│  ├─ database.py              SQLAlchemy engine / Session
│  ├─ models.py                User/Family/Membership/Account/Transaction/Budget/
│  │                           AssetClass/Holding/FundComponent/Goal/AiPlan/
│  │                           RebalanceTask/NetWorthSnapshot/Quote/AuditLog
│  ├─ constants.py             分类、账户类型、权限、类别库、示例票据
│  ├─ finance.py               账户估值、资产概览、透视与穿透
│  ├─ ledger_service.py        流水筛选、汇总、趋势、成员占比、预算
│  ├─ nlp_service.py           说说记解析、自然语言问数
│  ├─ plan_service.py          目标测算、规则化 AI 方案、采纳与调仓任务
│  ├─ quote_service.py         妙想 mx-data 行情适配与缓存
│  ├─ dashboard_service.py     大盘 KPI、趋势、瀑布、提醒
│  ├─ seed.py                  演示数据与 --reset 重置
│  ├─ routers/                 auth · dashboard · family · ledger · assets · plan
│  └─ ...
├─ static/
│  ├─ index.html
│  ├─ css/app.css              基础布局与响应式
│  ├─ css/harbor.css           当前主题
│  └─ js/
│     ├─ main.js               登录、壳层、导航、路由、隐私模式
│     ├─ store.js · api.js · ui.js · charts.js
│     └─ views/                dashboard · ledger · assets · pivot · plan · family
├─ tests/test_smoke.py         后端冒烟测试（独立 SQLite，不污染 MySQL）
├─ scripts/init_mysql.sh       创建数据库与账号
├─ run.sh                      启动脚本
├─ requirements.txt · .env.example · schema.sql
├─ screenshots/                桌面与移动端页面截图
├─ README.md
└─ DESIGN.md                   产品设计方案（已同步落地实现）
```

---

## 7. 常用命令

```bash
# 重置演示数据（会清空业务表并重新写入林家演示数据）
python3 -m app.seed --reset

# 启动
./run.sh

# 后端冒烟测试（SQLite 临时库，11 项）
python3 -m unittest tests.test_smoke -v

# 健康检查
curl http://127.0.0.1:8787/api/health
```

### 行情刷新

- 设置 `MX_APIKEY` 后，在「资产与账户」或「理财规划」点击「刷新行情」，会通过本地 `mx-data` skill 拉取 7 个代码持仓的最新价/净值并更新数据库。
- 环境变量：`MX_APIKEY`、`MX_DATA_SKILL_DIR`（默认 `~/.agents/skills/mx-data`）。
- 刷新失败会保留现有数据并提示，不会把持仓清零或伪装成实时行情。

### 配置 Agent（可选）

- 设置 `PLAN_AGENT_API_KEY`、`PLAN_AGENT_MODEL`、`PLAN_AGENT_BASE_URL` 后，「配置方案对比」会由 Agent 读取当前持仓/目标并通过工具调用金融 skill 后生成三套建议；输出会保存模型名、分析结论、调用过的 skill 与工具结果摘要。
- 默认挂载：`PLAN_AGENT_SKILLS=mx-data,mx-search`。`mx-data` 用 `MX_DATA_SKILL_DIR`（默认 `~/.agents/skills/mx-data`），`mx-search` 用 `MX_SEARCH_SKILL_DIR`；两者共用 `MX_APIKEY`。
- 也可直接使用 `OPENAI_API_KEY` / `OPENAI_BASE_URL` / `OPENAI_MODEL`。模型需支持 OpenAI tool calling；推理模型可能需要更大的 `PLAN_AGENT_MAX_TOKENS`（如 Kimi 示例：`PLAN_AGENT_BASE_URL=https://api.moonshot.cn/v1`、`PLAN_AGENT_MODEL=kimi-k2.6`、`PLAN_AGENT_MAX_TOKENS=12000`）。
- 未配置模型时自动使用本地规则模板；配置后模型调用失败默认回退规则模板，并记录失败原因（`PLAN_AGENT_FALLBACK_RULES=1`，设为 `0` 则直接报错）。

---

## 8. 已实现边界与后续建议

**已实现并验证**：MySQL 持久化与 SQLite 切换、五角色权限、同源币种核算、快捷/批量记账、首页到明细下钻、资产穿透、目标实时月供预览、过期 AI 方案拦截、部署模式保护、备份脚本；11 项 SQLite 后端测试与桌面/手机浏览器流程检查通过。

**当前边界**：

1. 一个账号当前只加入一个家庭；添加成员需使用未注册邮箱。
2. 说说记与问数为本地规则解析。批量记支持手动录入或载入示例小票，尚未接入 OCR。
3. 配置方案支持可选 Agent（OpenAI-compatible 模型 + tool calling 挂载 `mx-data` / `mx-search` 金融 skill）；未配置模型或模型调用失败时使用/回退可解释规则模板。Agent 只给建议，不自动交易。
4. 账户按原币记账，预算、流水统计、问数和概览按固定汇率折算人民币；转账需要同币种。CPI 是家庭级假设。家庭投资规划仅统计计入净资产的共享持仓。
5. 基金穿透为演示披露数据；生产需接基金定期报告/数据商。
6. 未做自动交易、券商下单、多端离线冲突合并、短信/推送提醒。
7. 演示持仓的初始价格与 2026-12-17 快照对齐；实时刷新后在当前运行环境中会显示真实拉取结果。

后续可优先做：Agent 工具权限与调用配额、Alembic 迁移、多家庭切换、每日汇率表、交易日历与除权除息、预算周期与周期账自动生成、年度报告。
