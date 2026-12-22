"""后端冒烟测试：使用独立 SQLite 文件，不依赖本机 MySQL。

运行：python3 -m unittest tests.test_smoke -v
"""
import os
import unittest
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory

TEST_DIR = TemporaryDirectory(prefix='coledger-')
DB_FILE = Path(TEST_DIR.name) / 'smoke.db'
os.environ["DATABASE_URL"] = f"sqlite:///{DB_FILE}"
os.environ["AUTO_SEED"] = "1"
os.environ["APP_ENV"] = "test"

from fastapi.testclient import TestClient  # noqa: E402
from app.main import app  # noqa: E402

DEMO_PW = "demo1234"


class CoLedgerSmokeTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        cls.client.__enter__()
        cls.owner = cls._login("linchuan@coledger.local")
        cls.today = date.today().isoformat()
        cls.month = date.today().strftime("%Y-%m")

    @classmethod
    def tearDownClass(cls):
        cls.client.__exit__(None, None, None)
        from app.database import engine
        engine.dispose()
        TEST_DIR.cleanup()

    @classmethod
    def _login(cls, email):
        r = cls.client.post("/api/auth/login", json={"email": email, "password": DEMO_PW})
        assert r.status_code == 200, r.text
        return {"Authorization": "Bearer " + r.json()["token"]}

    def test_01_health_login_dashboard(self):
        h = self.client.get("/api/health").json()
        self.assertTrue(h["ok"])
        self.assertEqual(h["storage"], "sqlite")
        me = self.client.get("/api/auth/me", headers=self.owner).json()
        self.assertEqual(me["role"], "owner")
        d = self.client.get("/api/dashboard", headers=self.owner)
        self.assertEqual(d.status_code, 200)
        data = d.json()
        self.assertGreater(data["net_worth_cents"], 0)
        self.assertEqual(data['trend'][-1]['net_worth_cents'],data['net_worth_cents'])
        self.assertEqual(sum(r['value_cents'] for r in data['waterfall'][:-1]),data['net_worth_cents'])
        self.assertEqual(len(data["goals"]), 4)

    def test_02_ledger_crud_and_nlp(self):
        ledger = self.client.get(f"/api/ledger?month={self.month}", headers=self.owner).json()
        accounts = self.client.get("/api/accounts", headers=self.owner).json()["items"]
        cash = next(a for a in accounts if a["group"] == "cash")
        before = ledger["summary"]["expense_cents"]
        r = self.client.post("/api/transactions", headers=self.owner, json={
            "type": "支出", "amount": 32.5, "category1": "餐饮美食", "category2": "外卖",
            "account_id": cash["id"], "date": self.today, "note": "测试外卖", "shared": True,
        })
        self.assertEqual(r.status_code, 200, r.text)
        tid = r.json()["item"]["id"]
        after = self.client.get(f"/api/ledger?month={self.month}", headers=self.owner).json()["summary"]["expense_cents"]
        self.assertEqual(after - before, 3250)
        r = self.client.patch(f"/api/transactions/{tid}", headers=self.owner, json={"amount": 40})
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(r.json()["item"]["amount_cents"], 4000)
        self.assertEqual(self.client.delete(f"/api/transactions/{tid}", headers=self.owner).status_code, 200)
        parse = self.client.post("/api/ledger/parse", headers=self.owner, json={"text": "昨天中午外卖 32块5"}).json()["draft"]
        self.assertEqual(parse["amount"], 32.5)
        self.assertEqual(parse["category1"], "餐饮美食")
        ans = self.client.post("/api/ledger/query", headers=self.owner, json={"text": "本月餐饮花了多少"}).json()["answer"]
        self.assertIn("餐饮美食", ans["title"])
        self.assertGreater(ans["value_cents"], 0)

    def test_03_assets_pivot_quotes_holdings(self):
        ov = self.client.get("/api/assets/overview", headers=self.owner).json()
        self.assertGreater(ov["portfolio_value_cents"], 0)
        self.assertEqual(sum(g["value_cents"] for g in ov["asset_groups"]), ov["total_assets_cents"])
        pivot = self.client.get("/api/pivot", headers=self.owner).json()
        self.assertEqual(set(pivot["slices"].keys()), {"member", "currency", "liquidity", "risk"})
        self.assertGreater(pivot["lookthrough"]["portfolio_value_cents"], 0)
        self.assertEqual(pivot["lookthrough"]["disclosure_coverage_pct"], 100.0)
        accounts = self.client.get("/api/accounts", headers=self.owner).json()["items"]
        inv = next(a for a in accounts if a["group"] == "investment")
        cls = self.client.get("/api/asset-classes", headers=self.owner).json()["items"][2]
        r = self.client.post("/api/holdings", headers=self.owner, json={
            "name": "测试货基", "code": "", "type": "cash", "account_id": inv["id"], "asset_class_id": cls["id"],
            "quantity": 1, "avg_cost": 1000, "latest_price": 1000, "currency": "CNY", "manual": True,
        })
        self.assertEqual(r.status_code, 200, r.text)
        hid = r.json()["id"]
        self.assertEqual(self.client.patch(f"/api/holdings/{hid}", headers=self.owner, json={"latest_price": 1050}).status_code, 200)
        self.assertEqual(self.client.delete(f"/api/holdings/{hid}", headers=self.owner).status_code, 200)

    def test_04_plan_goals_ai(self):
        r = self.client.post("/api/goals", headers=self.owner, json={
            "name": "测试目标", "target": 100000, "saved": 10000, "target_date": "2028-06", "monthly": 2000, "rate": 3,
        })
        self.assertEqual(r.status_code, 200, r.text)
        gid = r.json()["item"]["id"]
        self.assertEqual(self.client.patch(f"/api/goals/{gid}", headers=self.owner, json={"monthly": 2500}).status_code, 200)
        r = self.client.post("/api/plan/ai/generate", headers=self.owner)
        self.assertEqual(r.status_code, 200, r.text)
        data = r.json()
        plan = data["ai_plan"]
        self.assertEqual(len(plan["variants"]), 3)
        for v in plan["variants"]:
            self.assertAlmostEqual(sum(t["weight"] for t in v["targets"]), 100.0, delta=0.1)
        r = self.client.post(f"/api/plan/ai/{plan['id']}/adopt", headers=self.owner, json={"variant_key": "balanced"})
        self.assertEqual(r.status_code, 200, r.text)
        tasks = r.json()["tasks"]
        self.assertTrue(tasks)
        self.assertEqual(self.client.patch(f"/api/rebalance-tasks/{tasks[0]['id']}", headers=self.owner, json={"status": "done"}).status_code, 200)
        self.assertEqual(self.client.delete(f"/api/goals/{gid}", headers=self.owner).status_code, 200)

    def test_05_roles_and_permissions(self):
        member = self._login("suyue@coledger.local")
        advisor = self._login("zhanglv@coledger.local")
        kid = self._login("xiaoman@coledger.local")
        self.assertEqual(self.client.get("/api/dashboard", headers=kid).status_code, 403)
        self.assertEqual(self.client.get(f"/api/ledger?month={self.month}", headers=advisor).status_code, 403)
        self.assertEqual(self.client.post("/api/plan/ai/generate", headers=advisor).status_code, 403)
        self.assertEqual(self.client.post("/api/plan/ai/999/adopt", headers=member, json={"variant_key": "balanced"}).status_code, 403)
        self.assertEqual(self.client.post("/api/accounts", headers=member, json={"name": "x", "type": "bank"}).status_code, 403)
        self.assertEqual(self.client.post("/api/transactions", headers=advisor, json={"type": "支出", "amount": 1}).status_code, 403)

    def test_06_family_privacy_and_budget(self):
        owner_accounts = self.client.get("/api/accounts", headers=self.owner).json()
        self.assertGreater(owner_accounts["hidden_private"]["value_cents"],0)
        sumin = self._login("sumin@coledger.local")
        sumin_accounts = self.client.get("/api/accounts", headers=sumin).json()["items"]
        self.assertTrue(any(a["visibility"] == "private" for a in sumin_accounts))
        self.assertFalse(any(a["visibility"] == "private" for a in owner_accounts["items"]))
        cats = [c["name"] for c in self.client.get("/api/meta", headers=self.owner).json()["expense_cats"]]
        r = self.client.put("/api/budgets", headers=self.owner, json={"items": [{"category1": cats[0], "amount": 4000}]})
        self.assertEqual(r.status_code, 200, r.text)
        kid = self._login("xiaoman@coledger.local")
        ledger = self.client.get(f"/api/ledger?month={self.month}", headers=kid).json()
        self.assertEqual(ledger["budgets"], [])
        self.assertEqual(self.client.get("/api/audit", headers=sumin).status_code, 200)

    def test_07_batch_is_atomic(self):
        cash = next(a for a in self.client.get('/api/accounts',headers=self.owner).json()['items'] if a['group']=='cash')
        entry = {'date':self.today,'account_id':cash['id'],'type':'支出','amount':12.34,'note':'批次测试'}
        url = '/api/transactions/batch'
        before = self.client.get('/api/dashboard',headers=self.owner).json()
        response = self.client.post(url,headers=self.owner,json=[entry,dict(entry,amount=1.234)])
        self.assertEqual(response.status_code,400)
        self.assertEqual(before['net_worth_cents'],self.client.get('/api/dashboard',headers=self.owner).json()['net_worth_cents'])
        response = self.client.post(url,headers=self.owner,json=[entry,dict(entry,amount=0.05)])
        self.assertEqual(response.json(),{'count':2,'total_cents':1239})
        after = self.client.get('/api/dashboard',headers=self.owner).json()
        self.assertEqual(before['net_worth_cents']-after['net_worth_cents'],1239)
        self.assertEqual(after['recent'][0]['label'],'批次测试')

    def test_08_drill_totals_and_visibility(self):
        ov = self.client.get('/api/assets/overview',headers=self.owner).json()
        pivot = self.client.get('/api/pivot',headers=self.owner).json()
        for rows in pivot['slices'].values():
            self.assertEqual(sum(r['value_cents'] for r in rows),ov['total_assets_cents'])
            for row in rows:
                if row.get('private'):
                    self.assertNotIn('items',row)
                else:
                    self.assertEqual(sum(x['value_cents'] for x in row['items']),row['value_cents'])
        ledger = self.client.get('/api/ledger',headers=self.owner).json()
        self.assertNotIn('私房钱',str(ledger['items']))
        self.assertTrue(all('pct' in r for r in ledger['share']['rows']))
        advisor = self._login('zhanglv@coledger.local')
        self.assertEqual(self.client.get('/api/dashboard',headers=advisor).json()['recent'],[])
        kid = self._login('xiaoman@coledger.local')
        for endpoint in ('assets/overview','goals','holdings','budgets'):
            self.assertEqual(self.client.get('/api/'+endpoint,headers=kid).status_code,403)

    def test_09_calendar_week_rollover(self):
        from app.ledger_service import build_trend
        from types import SimpleNamespace
        items = [SimpleNamespace(date=date(2024,12,d),amount_cents=100) for d in (1,31)]
        weekly = build_trend(items,'2024-12','week',date(2025,1,3))
        self.assertEqual(weekly['values'],[100,0,0,0,0,100])
        daily = build_trend(items,'2024-12','day',date(2024,12,2))
        self.assertEqual(daily['avg_cents'],50)

    def test_10_foreign_currency_reporting(self):
        account = self.client.post('/api/accounts',headers=self.owner,json={
            'name':'美元旅行金','type':'bank','currency':'USD','opening_balance':300}).json()['id']
        response=self.client.post('/api/transactions',headers=self.owner,json={
            'account_id':account,'date':self.today,'type':'支出','amount':20,'note':'旅途咖啡',
            'category1':'餐饮美食','category2':'咖啡奶茶'})
        entry=response.json()['item']
        self.assertEqual((entry['amount_cents'],entry['cny_cents']),(2000,14400))
        dashboard=self.client.get('/api/dashboard',headers=self.owner).json()
        ledger=self.client.get('/api/ledger',headers=self.owner).json()
        self.assertEqual(dashboard['recent'][0]['amount_cents'],14400)
        self.assertEqual(dashboard['month_summary']['expense_cents'],ledger['trend']['total_cents'])
        self.assertEqual(ledger['share']['total_cents'],ledger['trend']['total_cents'])

    def test_11_allocation_subclasses(self):
        from copy import deepcopy
        overview = self.client.get('/api/plan/overview', headers=self.owner).json()
        classes = overview['classes']
        base_items = [
            {'id': c['id'], 'target_weight': c['target_weight'],
             'subclasses': [{'id': s['id'], 'name': s['name'], 'target_weight': s['target_weight']} for s in c.get('subclasses', [])]}
            for c in classes
        ]
        first = classes[0]
        bad = deepcopy(base_items)
        bad[0]['subclasses'] = [
            {'name': 'A股', 'target_weight': 60}, {'name': '港股', 'target_weight': 30},
        ]
        r = self.client.put('/api/asset-classes/targets', headers=self.owner, json={'items': bad})
        self.assertEqual(r.status_code, 400, r.text)
        good = deepcopy(base_items)
        good[0]['subclasses'] = [
            {'name': 'A股', 'target_weight': 60}, {'name': '港股', 'target_weight': 40},
        ]
        r = self.client.put('/api/asset-classes/targets', headers=self.owner, json={'items': good})
        self.assertEqual(r.status_code, 200, r.text)
        rows = self.client.get('/api/plan/overview', headers=self.owner).json()['classes']
        row = next(c for c in rows if c['id'] == first['id'])
        self.assertEqual([(s['name'], s['target_weight']) for s in row['subclasses']], [('A股', 60.0), ('港股', 40.0)])
        saved = row['subclasses'][0]
        good[0]['subclasses'] = [{'id': saved['id'], 'name': 'A股核心', 'target_weight': 100}]
        r = self.client.put('/api/asset-classes/targets', headers=self.owner, json={'items': good})
        self.assertEqual(r.status_code, 200, r.text)
        classes_api = self.client.get('/api/asset-classes', headers=self.owner).json()['items']
        cls_row = next(c for c in classes_api if c['id'] == first['id'])
        self.assertEqual([(s['id'], s['name'], s['target_weight']) for s in cls_row['subclasses']], [(saved['id'], 'A股核心', 100.0)])
        restore = deepcopy(base_items)
        r = self.client.put('/api/asset-classes/targets', headers=self.owner, json={'items': restore})
        self.assertEqual(r.status_code, 200, r.text)


    def test_12_plan_agent_tools_and_fallback(self):
        import json
        from unittest.mock import patch
        from app.agent_service import PlanAgentError

        data = self.client.get('/api/plan/overview', headers=self.owner).json()
        agent = data['agent']
        self.assertIn('mx-data', agent['configured_skills'])
        classes = data['classes']
        ids = [str(c['id']) for c in classes]

        def weights(equity, bond, cash, alt):
            return {ids[0]: equity, ids[1]: bond, ids[2]: cash, ids[3]: alt}

        raw = {
            'analysis': '当前权益超配，建议结合目标进度逐步回到目标区间。',
            'recommended': 'balanced',
            'variants': [
                {'key': 'steady', 'name': '稳健版', 'tone': '控制波动', 'rationale': ['降低权益'],
                 'weights': weights(45, 35, 10, 10)},
                {'key': 'balanced', 'name': '平衡版', 'tone': '兼顾增长', 'rationale': ['逐步再平衡'],
                 'weights': weights(55, 30, 10, 5)},
                {'key': 'defensive', 'name': '防守版', 'tone': '保护目标', 'rationale': ['提高固收'],
                 'weights': weights(30, 45, 15, 10)},
            ],
            'risks': ['模型建议依赖输入数据'],
            'disclaimer': '仅供人工确认',
        }
        tool_msg = {'role': 'assistant', 'content': '', 'tool_calls': [{
            'id': 'call_1', 'type': 'function',
            'function': {'name': 'query_market_data', 'arguments': json.dumps({'query': '沪深300ETF 510300.SH 最新价'})},
        }]}
        final_msg = {'role': 'assistant', 'content': json.dumps(raw, ensure_ascii=False)}
        env = {
            'PLAN_AGENT_API_KEY': 'test-key', 'PLAN_AGENT_MODEL': 'mock-model',
            'PLAN_AGENT_BASE_URL': 'https://example.invalid/v1', 'PLAN_AGENT_MAX_ROUNDS': '2',
        }
        with patch.dict(os.environ, env, clear=False):
            with patch('app.agent_service.chat_completion', side_effect=[tool_msg, final_msg]) as chat, \
                 patch('app.agent_service.execute_skill_tool', return_value={'ok': True, 'content': 'mock quote'}) as skill:
                r = self.client.post('/api/plan/ai/generate', headers=self.owner)
                self.assertEqual(r.status_code, 200, r.text)
                plan = r.json()['ai_plan']
                self.assertEqual(plan['engine'], 'agent')
                self.assertEqual(plan['model'], 'mock-model')
                self.assertEqual(plan['skills_used'], ['mx-data'])
                self.assertEqual(len(plan['skill_evidence']), 1)
                self.assertEqual(plan['selected_key'], 'balanced')
                self.assertIn('当前权益超配', plan['analysis'])
                self.assertEqual({v['key'] for v in plan['variants']}, {'steady', 'balanced', 'defensive'})
                self.assertEqual(chat.call_count, 2)
                skill.assert_called_once_with('query_market_data', '沪深300ETF 510300.SH 最新价')
            with patch('app.agent_service.chat_completion', side_effect=PlanAgentError('mock outage')):
                r = self.client.post('/api/plan/ai/generate', headers=self.owner)
                self.assertEqual(r.status_code, 200, r.text)
                plan = r.json()['ai_plan']
                self.assertEqual(plan['engine'], 'rules_fallback')
                self.assertIn('mock outage', plan['fallback_error'])
                self.assertEqual(len(plan['variants']), 3)
            with patch.dict(os.environ, {'PLAN_AGENT_FALLBACK_RULES': '0'}, clear=False), \
                 patch('app.agent_service.chat_completion', side_effect=PlanAgentError('mock outage')):
                r = self.client.post('/api/plan/ai/generate', headers=self.owner)
                self.assertEqual(r.status_code, 400, r.text)
                self.assertIn('mock outage', r.json()['detail'])


if __name__ == "__main__":
    unittest.main()
