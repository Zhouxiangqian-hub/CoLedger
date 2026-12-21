import { API } from '../api.js';
import { App } from '../store.js';
import {
  esc, money, money0, wan, wanNum, pct, compact, dateShort, dateTime, icon, ringHTML, legendHTML,
  emptyState, toast, openModal, confirmDialog, hydrateIcons, setBtnLoading, pageHead,
} from '../ui.js?v=20261223';

const GROUP_ORDER = ['cash', 'investment', 'property', 'other', 'liability'];
const GROUP_LABEL = { cash: '现金及存款', investment: '投资账户', property: '房产', other: '其他资产', liability: '负债' };
const GROUP_COLOR = { cash: '#FFB547', investment: '#22C7B8', property: '#4C7DFF', other: '#9B8CFF', liability: '#FF6B8B' };
const TYPE_ICON = { bank: '卡', ewallet: '钱', cash: '现', deposit: '定', investment: '投', property: '房', other: '物', liability: '债' };
const TYPE_CLASS = { ewallet: 'gold', investment: 'blue', property: '', other: 'gold', liability: 'red' };

let state = {};

function accountName(a) { return `${a.name}`; }
function priceLabel(v, currency = 'CNY') {
  const n = Number(v) || 0;
  const sym = currency === 'HKD' ? 'HK$' : currency === 'USD' ? '$' : '¥';
  return `${sym}${n.toLocaleString('zh-CN', { minimumFractionDigits: n < 10 ? 4 : 2, maximumFractionDigits: n < 10 ? 4 : 2 })}`;
}

function holdingsTableRows(items, canEdit) {
  return items.map(h => {
    const today = h.today_pnl_cents || 0;
    const total = h.total_pnl_cents || 0;
    const chg = h.pct_change;
    const qLabel = h.manual ? '<span class="badge grey">手动估值</span>' : (h.quote_kind === 'nav' ? '<span class="badge gold">净值</span>' : h.quote_kind === 'realtime' ? '<span class="badge green">实时</span>' : '<span class="badge grey">快照</span>');
    return `<tr>
      <td><div class="acct"><span class="ic ${h.asset_class_key === 'bond' ? 'gold' : h.asset_class_key === 'cash' ? 'blue' : ''}">${esc((h.name || '?').slice(0, 1))}</span><div class="nm"><b>${esc(h.name)}</b><small>${h.code ? `<span class="code-pill">${esc(h.code)}</span>` : ''} ${esc(h.type_label)} · ${esc(h.account_name)}</small></div></div></td>
      <td><span class="cat-tag" style="--tag:${h.asset_class_color};color:${h.asset_class_color};background:linear-gradient(135deg, ${h.asset_class_color}26, ${h.asset_class_color}0B)">${esc(h.asset_class_name)}</span></td>
      <td class="r tnum">${Number(h.quantity).toLocaleString('zh-CN', { maximumFractionDigits: 2 })}<div class="card-note">${h.currency !== 'CNY' ? `汇率 ${h.fx_rate}` : esc(h.currency_label)}</div></td>
      <td class="r tnum">${priceLabel(h.latest_price, h.currency)}<div class="card-note">成本 ${priceLabel(h.avg_cost)}</div></td>
      <td class="r tnum"><span class="${today >= 0 ? 'hold-pos' : 'hold-neg'}">${today ? `${today > 0 ? '+' : '−'}${money(Math.abs(today), { decimals: 0 }).replace('¥', '¥')}` : '—'}</span><div class="card-note">${chg != null ? pct(chg, 2) : '—'} ${qLabel}</div></td>
      <td class="r"><div class="n">${money(h.market_cents, { decimals: 0 })}</div><div class="card-note ${total >= 0 ? 'hold-pos' : 'hold-neg'}">累计 ${total >= 0 ? '+' : '−'}${money(Math.abs(total), { decimals: 0 })} · ${h.weight_pct.toFixed(1)}%</div></td>
      ${canEdit ? `<td class="r"><div class="row-actions"><button class="icon-btn sm" data-hold-edit="${h.id}" aria-label="编辑持仓">${icon('edit')}</button><button class="icon-btn sm" data-hold-del="${h.id}" aria-label="删除持仓">${icon('trash')}</button></div></td>` : ''}
    </tr>`;
  }).join('');
}

function accountsTable(accounts, canEdit) {
  if (!accounts.length) return emptyState('还没有可见账户', '新增一个银行账户、电子钱包或投资账户开始管理资产。', 'wallet');
  const byGroup = new Map();
  accounts.forEach(a => { if (!byGroup.has(a.group)) byGroup.set(a.group, []); byGroup.get(a.group).push(a); });
  const rows = [];
  GROUP_ORDER.forEach(g => {
    const list = byGroup.get(g); if (!list || !list.length) return;
    const sum = list.reduce((s, a) => s + (a.include_in_networth?a.value_cents:0), 0);
    rows.push(`<tr><td colspan="${canEdit ? 5 : 4}" style="padding:8px 9px;background:rgba(255,255,255,.38);border-top:1px solid var(--line);border-bottom:1px solid var(--line-soft)">
      <div style="display:flex;justify-content:space-between;gap:10px;align-items:center;font-size:12px;color:var(--muted)"><span style="display:inline-flex;align-items:center;gap:7px"><i style="width:7px;height:7px;border-radius:2px;background:${GROUP_COLOR[g]};display:inline-block"></i><b style="color:var(--ink-2);font-weight:600">${GROUP_LABEL[g]}</b> · ${list.length} 个账户</span><span class="tnum">${money(g==='liability'?-sum:sum)}</span></div></td></tr>`);
    list.forEach(a => {
      const isPrivate = a.visibility === 'private';
      rows.push(`<tr data-account-group="${g}">
        <td><div class="acct"><span class="ic ${TYPE_CLASS[a.type] || ''}">${TYPE_ICON[a.type] || '账'}</span><div class="nm"><b>${esc(a.name)}</b><small>${esc(a.type_label)}${a.institution ? ' · ' + esc(a.institution) : ''}${a.note ? ' · ' + esc(a.note) : ''}</small></div></div></td>
        <td><span style="font-size:11.5px">${esc(a.owner_name)}</span><div class="card-note">${isPrivate ? '<span class="scope own">仅本人可见</span>' : '<span class="scope all">家庭可见</span>'}</div></td>
        <td class="r tnum"><div class="n">${money(a.group === 'liability' ? -a.value_cents : a.value_cents)}</div><div class="card-note">${a.currency !== 'CNY' ? esc(a.currency) + ' · 已折算' : 'CNY'}</div></td>
        <td><span class="card-note">${a.include_in_networth ? '计入净资产' : '不计入净资产'}</span></td>
        ${canEdit ? `<td class="r"><div class="row-actions"><button class="icon-btn sm" data-acc-edit="${a.id}" aria-label="编辑账户">${icon('edit')}</button><button class="icon-btn sm" data-acc-del="${a.id}" aria-label="删除账户">${icon('trash')}</button></div></td>` : ''}
      </tr>`);
    });
  });
  return `<div class="table-wrap"><table class="table"><thead><tr><th>账户</th><th>归属 / 可见性</th><th class="th-r">当前估值</th><th>口径</th>${canEdit ? '<th class="th-r">操作</th>' : ''}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
}

function classLegend(classes, investable) {
  return classes.map(c => `<div class="legend-row" data-ring-name="${esc(c.name)}"><i style="background:${c.color}"></i><span class="n">${esc(c.name)} <span style="color:var(--faint);font-size:10px">目标 ${c.target_weight.toFixed(0)}%</span></span><span class="v money">${wanNum(c.actual_cents, 1)}</span><span class="p">${c.actual_weight.toFixed(0)}%</span></div>`).join('');
}

function modalShell({ title, subtitle, fields, saveText, onSave, onDelete, isEdit }) {
  if (!isEdit) onDelete=null;
  return openModal({
    title, subtitle,
    body: `<form class="form" id="entityForm">${fields}<div class="form-error" id="entityError" hidden></div></form>`,
    footer: `${onDelete ? `<button class="btn danger" id="entityDelete" type="button">${icon('trash')} 删除</button>` : ''}<span class="grow"></span><button class="btn" data-close type="button">取消</button><button class="btn primary" id="entitySave" type="button">${esc(saveText)}</button>`,
    onMount(root, api) {
      const err = root.querySelector('#entityError');
      const form = root.querySelector('form');
      const code = form.elements.code, manual = form.elements.manual;
      if (code && !isEdit) code.oninput = () => { manual.checked = !code.value.trim(); };
      if (form.elements.quantity) {
        const preview = document.createElement('output');
        preview.className = 'value-preview';
        form.elements.quantity.closest('.three').after(preview);
        const update = () => {
          const e=form.elements;
          const fx=metaRate(e.currency.value);
          const value=+e.quantity.value * +e.latest_price.value * fx;
          preview.textContent=Number.isFinite(value)?`预计市值 ${money(Math.round(value*100))} · 汇率 ${fx}`:'请检查数量和价格';
        };
        form.addEventListener('input',update); update();
      }
      form.onsubmit = e => { e.preventDefault();root.querySelector('#entitySave').click(); };
      const showErr = msg => { err.hidden = false; err.textContent = msg; };
      root.querySelector('#entitySave').addEventListener('click', async () => {
        const btn = root.querySelector('#entitySave'); setBtnLoading(btn, true);
        try { await onSave(root, api, showErr); }
        catch (e) { showErr(e.message || '保存失败'); }
        finally { setBtnLoading(btn, false); }
      });
      if (onDelete) root.querySelector('#entityDelete').addEventListener('click', () => onDelete(root, api, showErr));
    },
  });
}

function metaRate(currency) { return App.state.meta.currencies.find(c=>c.code===currency)?.fx || 1; }

function openAccountModal(account = null) {
  const meta = App.state.meta;
  const members = state.members || [];
  const isEdit = !!account;
  const types = meta.account_types || [];
  const currentValueYuan = account ? (account.value_cents / 100 / metaRate(account.currency)).toFixed(2) : '';
  const openingYuan = account ? (account.opening_balance_cents / 100) : '';
  const isInvestment = account?.group === 'investment';
  const isCNY = (account?.currency || 'CNY') === 'CNY';
  const fields = `
    <div class="two">
      <div class="field"><label>账户名称</label><input class="input" name="name" maxlength="60" value="${esc(account?.name || '')}" placeholder="例如：招行储蓄卡 · 日常" required /></div>
      <div class="field"><label>账户类型</label><select class="select" name="type">${types.map(t => `<option value="${t.key}" ${((account?.type) || 'bank') === t.key ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}</select></div>
    </div>
    <div class="two">
      <div class="field"><label>机构 / 来源</label><input class="input" name="institution" maxlength="40" value="${esc(account?.institution || '')}" placeholder="例如：招商银行" /></div>
      <div class="field"><label>币种</label><select class="select" name="currency">${(meta.currencies || []).map(c => `<option value="${c.code}" ${((account?.currency) || 'CNY') === c.code ? 'selected' : ''}>${esc(c.label)} ${c.code}</option>`).join('')}</select></div>
    </div>
    <div class="field"><label>${isInvestment ? '账户内现金' : '当前余额'}（原币）</label><input class="input" name="balance" inputmode="decimal" value="${isInvestment ? openingYuan : currentValueYuan}" placeholder="0.00" /><div class="form-hint">按所选币种填写，投资账户只填现金，不含持仓市值。</div></div>
    <div class="two">
      <div class="field"><label>归属人</label><select class="select" name="owner_user_id">${members.map(m => `<option value="${m.id}" ${Number(account?.owner_user_id || App.state.user.id) === m.id ? 'selected' : ''}>${esc(m.name)} · ${esc(m.role_label)}</option>`).join('')}</select></div>
      <div class="field"><label>可见性</label><select class="select" name="visibility"><option value="shared" ${(account?.visibility || 'shared') === 'shared' ? 'selected' : ''}>家庭可见</option><option value="private" ${account?.visibility === 'private' ? 'selected' : ''}>私密 · 仅归属人本人可见</option></select></div>
    </div>
    <div class="two">
      <div class="field"><label>计入净资产</label><select class="select" name="include_in_networth"><option value="1" ${(account?.include_in_networth ?? true) ? 'selected' : ''}>计入</option><option value="0" ${account && !account.include_in_networth ? 'selected' : ''}>不计入</option></select></div>
      <div class="field"><label>备注</label><input class="input" name="note" maxlength="80" value="${esc(account?.note || '')}" placeholder="可不填" /></div>
    </div>`;
  modalShell({
    title: isEdit ? '编辑账户' : '新增账户',
    subtitle: isEdit ? '调整余额、归属或可见性；私密账户严格仅本人可见。' : '可添加银行、电子钱包、定期、投资、房产、其他资产或负债账户。',
    fields, isEdit, saveText: isEdit ? '保存修改' : '创建账户',
    async onSave(root, api, showErr) {
      const f = root.querySelector('#entityForm');
      const form = new FormData(f);
      const name = String(form.get('name') || '').trim();
      if (!name) { showErr('请输入账户名称'); return; }
      const currency = form.get('currency');
      const type = form.get('type');
      const typeObj = types.find(t => t.key === type);
      let openingYuan;
      if (isEdit) {
        const desired = Number(form.get('balance'));
        if (!Number.isFinite(desired) || !String(form.get('balance')).trim() || (type==='liability' && desired < 0)) { showErr('请输入合法的余额'); return; }
        const desiredCents = Math.round(desired * 100);
        if (isInvestment) openingYuan = desired;
        else {
          const currentNativeCents=Math.round(account.value_cents/metaRate(account.currency));
          openingYuan = (account.opening_balance_cents + desiredCents - currentNativeCents) / 100;
        }
      } else {
        openingYuan = Number(form.get('balance') || 0);
        if (!Number.isFinite(openingYuan) || openingYuan < 0) { showErr('请输入合法的余额'); return; }
      }
      const payload = {
        name, type, institution: String(form.get('institution') || '').trim(), currency,
        opening_balance: openingYuan, visibility: form.get('visibility'), owner_user_id: Number(form.get('owner_user_id')),
        include_in_networth: form.get('include_in_networth') === '1', note: String(form.get('note') || '').trim(),
      };
      if (isEdit) await API.patch(`/api/accounts/${account.id}`, payload);
      else await API.post('/api/accounts', payload);
      toast(isEdit ? '账户已更新' : `已创建账户「${name}」`);
      api.close(true);
      await App.reloadView();
    },
    async onDelete(root, api) {
      const ok = await confirmDialog({ title: '删除账户？', message: `将删除账户「${esc(account.name)}」。仅当账户下没有流水和持仓时才能删除。`, confirmText: '确认删除', danger: true });
      if (!ok) return;
      try { await API.del(`/api/accounts/${account.id}`); api.close(true); toast('账户已删除'); await App.reloadView(); }
      catch (e) { const err = root.querySelector('#entityError'); err.hidden = false; err.textContent = e.message || '删除失败'; }
    },
  });
}

function openHoldingModal(holding = null) {
  const meta = App.state.meta;
  const classes = state.classes || [];
  const invAccounts = (state.accounts || []).filter(a => a.group === 'investment');
  const isEdit = !!holding;
  if (!invAccounts.length) { toast('请先新增一个投资账户，再添加持仓', 'error'); return; }
  const fields = `
    <div class="two">
      <div class="field"><label>持仓名称</label><input class="input" name="name" maxlength="60" value="${esc(holding?.name || '')}" placeholder="例如：沪深300ETF" required /></div>
      <div class="field"><label>代码（可选）</label><input class="input" name="code" maxlength="20" value="${esc(holding?.code || '')}" placeholder="510300.SH / 005827.OF / 00700.HK" /></div>
    </div>
    <div class="two">
      <div class="field"><label>持仓类型</label><select class="select" name="type">${(meta.holding_types || []).map(t => `<option value="${t.key}" ${((holding?.type) || 'fund') === t.key ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}</select></div>
      <div class="field"><label>所属投资账户</label><select class="select" name="account_id">${invAccounts.map(a => `<option value="${a.id}" ${(holding?.account_id || invAccounts[0].id) === a.id ? 'selected' : ''}>${esc(a.name)} · ${esc(a.owner_name)}</option>`).join('')}</select></div>
    </div>
    <div class="two">
      <div class="field"><label>资产类别</label><select class="select" name="asset_class_id">${classes.map(c => `<option value="${c.id}" ${(holding?.asset_class_id || classes[0]?.id) === c.id ? 'selected' : ''}>${esc(c.name)} · 预期 ${c.expected_return}%</option>`).join('')}</select></div>
      <div class="field"><label>币种</label><select class="select" name="currency">${(meta.currencies || []).map(c => `<option value="${c.code}" ${((holding?.currency) || 'CNY') === c.code ? 'selected' : ''}>${esc(c.label)} ${c.code} · 折算 ${c.fx}</option>`).join('')}</select></div>
    </div>
    <div class="three">
      <div class="field"><label>持有数量</label><input class="input" name="quantity" inputmode="decimal" value="${holding ? holding.quantity : ''}" placeholder="0" /></div>
      <div class="field"><label>平均成本（CNY/份）</label><input class="input" name="avg_cost" inputmode="decimal" value="${holding ? holding.avg_cost : ''}" placeholder="0.0000" /></div>
      <div class="field"><label>最新价 / 净值</label><input class="input" name="latest_price" inputmode="decimal" value="${holding ? holding.latest_price : ''}" placeholder="0.0000" /></div>
    </div>
    <div class="two">
      <div class="field"><label>涨跌幅（%，可选）</label><input class="input" name="pct_change" inputmode="decimal" value="${holding?.pct_change != null ? holding.pct_change : ''}" placeholder="例如 0.18 或 -0.58" /></div>
      <div class="field"><label>行业（直接持股时填写）</label><input class="input" name="industry" maxlength="20" value="${esc(holding?.industry || '')}" placeholder="例如：食品饮料" /></div>
    </div>
    <label class="check-row"><input type="checkbox" name="manual" ${(!isEdit && !holding?.code) || holding?.manual ? 'checked' : ''} /> 手动估值（不参与行情刷新；银行理财、存款等使用）</label>
    <div class="form-hint">市值 = 数量 × 最新价 × 汇率；成本 = 数量 × 平均成本。场外基金展示 T-1 净值，港股按 0.92 折算为人民币。带代码的持仓可点击「刷新行情」更新价格。</div>`;
  modalShell({
    title: isEdit ? '编辑持仓' : '新增持仓',
    subtitle: '持仓是分析层唯一事实源；资产透视、目标配置与 AI 方案都从这里读取。',
    fields, isEdit, saveText: isEdit ? '保存修改' : '添加持仓',
    async onSave(root, api, showErr) {
      const f = root.querySelector('#entityForm');
      const form = new FormData(f);
      const name = String(form.get('name') || '').trim();
      const quantity = Number(form.get('quantity') || 0), avg = Number(form.get('avg_cost') || 0), price = Number(form.get('latest_price') || 0);
      if (!name) { showErr('请输入持仓名称'); return; }
      if (![quantity, avg, price].every(v => Number.isFinite(v) && v >= 0)) { showErr('数量、成本、价格需为不小于 0 的数字'); return; }
      const pctRaw = String(form.get('pct_change') || '').trim();
      const payload = {
        name, code: String(form.get('code') || '').trim().toUpperCase(), type: form.get('type'), account_id: Number(form.get('account_id')),
        asset_class_id: Number(form.get('asset_class_id')), quantity, avg_cost: avg, latest_price: price, currency: form.get('currency'),
        industry: String(form.get('industry') || '').trim(), manual: form.get('manual') === 'on',
        prev_close: holding?.prev_close ?? null, pct_change: pctRaw === '' ? null : Number(pctRaw),
      };
      if (isEdit) await API.patch(`/api/holdings/${holding.id}`, payload);
      else await API.post('/api/holdings', payload);
      toast(isEdit ? '持仓已更新' : `已添加持仓「${name}」`);
      api.close(true);
      await App.reloadView();
    },
    async onDelete(root, api) {
      const ok = await confirmDialog({ title: '删除持仓？', message: `将删除「${esc(holding.name)}」${holding.code ? `（${esc(holding.code)}）` : ''}，相关配置与透视将立即重算。`, confirmText: '确认删除', danger: true });
      if (!ok) return;
      try { await API.del(`/api/holdings/${holding.id}`); api.close(true); toast('持仓已删除'); await App.reloadView(); }
      catch (e) { const err = root.querySelector('#entityError'); err.hidden = false; err.textContent = e.message || '删除失败'; }
    },
  });
}

export async function renderAssets(container, intent={}) {
  const [ov, accountsRes, holdingsRes, family] = await Promise.all([
    API.get('/api/assets/overview'), API.get('/api/accounts'), API.get('/api/holdings'), API.get('/api/family'),
  ]);
  if (!container.isConnected) return;
  state = { ov, accounts: accountsRes.items || [], holdings: holdingsRes.items || [], classes: ov.classes || [], members: family.members || [], holdingsRes, accountsRes };
  const canAccounts = App.can('manage_accounts'), canHoldings = App.can('manage_holdings');
  const qp = holdingsRes.quote_provider || {};
  const hidden = accountsRes.hidden_private || { value_cents: 0 };
  const hasHidden = hidden.value_cents !== 0;
  const hasLive = !!holdingsRes.latest_quote_time;
  const manualCount = holdingsRes.manual_count || 0;
  const codeCount = state.holdings.length - manualCount;

  App.setPage('资产与账户', `${state.accounts.length} 个可见账户 · ${state.holdings.length} 个持仓`);

  const html = `
  <div class="quote-bar">
    <div class="q-main"><i class="dot-live ${hasLive ? '' : 'stale'}"></i><b>行情 · ${esc(qp.source || '妙想（东方财富）')}</b><span class="card-note">最近更新 ${esc(holdingsRes.latest_quote_time || '尚未刷新')}</span><span class="badge grey">${codeCount} 个代码持仓</span><span class="badge grey">${manualCount} 个手动估值</span>${!qp.hasApiKey ? '<span class="badge gold">未配置 MX_APIKEY</span>' : ''}</div>
    <div class="actions">
      ${canHoldings ? `<button class="btn sm primary" id="addHoldingBtn">${icon('plus')} 新增持仓</button>` : ''}
      ${canAccounts ? `<button class="btn sm" id="addAccountBtn">${icon('plus')} 新增账户</button>` : ''}
      ${canHoldings ? `<button class="btn sm" id="refreshQuotesBtn">${icon('refresh')} 刷新行情</button>` : ''}
    </div>
  </div>
  <div class="tiles">
      <div class="tile fade-up"><div class="k">总资产</div><div class="v money">${wanNum(ov.total_assets_cents, 1)}<small>万</small></div><div class="s">${state.accounts.length} 个可见账户 · 已汇总保密资产</div></div>
    <div class="tile fade-up d1"><div class="k">总负债</div><div class="v money">${wanNum(ov.total_liabilities_cents, 1)}<small>万</small></div><div class="s">负债率 ${ov.debt_ratio_pct.toFixed(1)}% · ${ov.debt_ratio_pct < 40 ? '健康' : '需关注'}</div></div>
    <div class="tile fade-up d2"><div class="k">净资产</div><div class="v money">${wanNum(ov.net_worth_cents, 1)}<small>万</small></div><div class="s">总资产 − 总负债</div></div>
    <div class="tile fade-up d3"><div class="k">共享投资持仓</div><div class="v money">${wanNum(ov.portfolio_value_cents, 1)}<small>万</small></div><div class="s">占总资产 ${ov.investable_ratio_pct.toFixed(1)}% · 仅计入账资产</div></div>
  </div>
  <div class="grid asset-rings">
    <article class="card ring-panel span-4 fade-up">
      <div class="card-head" style="margin-bottom:4px"><div><div class="card-title">现金、存款与理财</div><div class="card-sub">合计 ${wan(ov.cash_total_cents, { decimals: 1 })} · 占总资产 ${(ov.total_assets_cents ? ov.cash_total_cents / ov.total_assets_cents * 100 : 0).toFixed(1)}%</div></div></div>
      <div class="ring-wrap">${ringHTML(ov.cash_rows, '万元 · 现金类', wanNum(ov.cash_total_cents, 1))}<div class="legend-list">${legendHTML(ov.cash_rows, v => wanNum(v, 1))}</div></div>
      <div class="insight"><span class="mk">↳</span><span>${ov.cash_rows[0] ? `占比最高的是「${esc(ov.cash_rows[0].name)}」${ov.cash_rows[0].pct.toFixed(0)}%；` : ''}活期与货基负责日常流动性，定期与理财承担稳健收益。${hasHidden ? '家庭中还包含仅归属人可见的私密资产；总览保留汇总，明细不显示。' : ''}</span></div>
    </article>
    <article class="card ring-panel span-4 fade-up d1">
      <div class="card-head" style="margin-bottom:4px"><div><div class="card-title">投资持仓结构</div><div class="card-sub">可投资资产 ${wan(ov.portfolio_value_cents, { decimals: 1 })} · ${state.holdings.length} 个持仓</div></div></div>
      <div class="ring-wrap">${ringHTML(ov.investment_rows, '万元 · 可投资', wanNum(ov.portfolio_value_cents, 1))}<div class="legend-list">${legendHTML(ov.investment_rows, v => wanNum(v, 1))}</div></div>
      <div class="insight"><span class="mk">↳</span><span>${ov.investment_rows[0] ? `「${esc(ov.investment_rows[0].name)}」占 ${ov.investment_rows[0].pct.toFixed(0)}%，是组合最大头；` : ''}去「资产透视 → 纵向穿透」看基金底层资产、行业与重仓股。</span></div>
    </article>
    <article class="card ring-panel span-4 fade-up d2">
      <div class="card-head" style="margin-bottom:4px"><div><div class="card-title">资产类别与目标配置</div><div class="card-sub">实际归类 vs 目标权重 · 可投资 ${wan(ov.portfolio_value_cents, { decimals: 1 })}</div></div></div>
      <div class="ring-wrap">${ringHTML(state.classes.map(c => ({...c,value_cents:c.actual_cents})), '万元 · 按类别', wanNum(ov.portfolio_value_cents, 1))}<div class="legend-list">${classLegend(state.classes, ov.portfolio_value_cents)}</div></div>
      <div class="insight"><span class="mk">↳</span><span>${(() => { const top = [...state.classes].sort((a, b) => Math.abs(b.actual_weight - b.target_weight) - Math.abs(a.actual_weight - a.target_weight))[0]; return top && Math.abs(top.actual_weight - top.target_weight) > 5 ? `「${esc(top.name)}」偏离目标 ${Math.abs(top.actual_weight - top.target_weight).toFixed(0)} 个百分点，去「理财规划」查看再平衡建议。` : '当前实际配置与目标基本一致，可在理财规划中微调目标权重。'; })()}</span></div>
    </article>
  </div>
  <div class="tabs inventory-tabs"><button data-panel="accounts">账户清单</button><button data-panel="holdings">投资持仓</button><button data-panel="mix">结构分析</button></div>
  <div class="inventory">
    <article class="card" id="holdingsPanel">
      <div class="card-head"><div><div class="card-title">投资持仓</div><div class="card-sub">市值按数量 × 价格 × 汇率实时计算 · 累计收益 = 市值 − 成本</div></div><span class="card-note">${state.holdings.length} 个持仓 · 行情 ${esc(holdingsRes.latest_quote_time || '快照')}</span></div>
      ${state.holdings.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>持仓</th><th>类别</th><th class="th-r">数量</th><th class="th-r">价格 / 成本</th><th class="th-r">今日</th><th class="th-r">市值 / 累计</th>${canHoldings ? '<th></th>' : ''}</tr></thead><tbody>${holdingsTableRows(state.holdings, canHoldings)}</tbody></table></div>` : emptyState('还没有持仓', '在投资账户下添加基金、股票或银行理财，开始跟踪收益与配置。', 'assets', canHoldings ? '<button class="btn sm primary" id="emptyAddHolding">新增持仓</button>' : '')}
      <div class="card-note" style="margin-top:10px;line-height:1.6">口径：场外基金为 T-1 净值；股票 / ETF 为最新价；港股按 0.92 汇率折算人民币；银行理财为手动估值。持仓编辑后，下次行情刷新以代码行情为准。</div>
    </article>
    <article class="card" id="accountsPanel">
      <div class="card-head"><div><div class="card-title">账户</div><div class="card-sub">${state.accounts.length} 个可见账户${hasHidden ? ' · 私密资产已并入汇总' : ''}</div></div>${canAccounts ? `<button class="link-btn" id="headAddAccount">新增账户 ${icon('plus')}</button>` : ''}</div>
      ${accountsTable(state.accounts, canAccounts)}
      ${hasHidden ? `<div class="private-note">${icon('lock')} <span>存在仅归属人本人可见的账户；仅汇总到家庭总资产，不暴露数量或明细。</span></div>` : ''}
    </article>
  </div>`;

  container.innerHTML = html;
  hydrateIcons(container);
  const panels = {accounts: container.querySelector('#accountsPanel'), holdings:container.querySelector('#holdingsPanel'), mix:container.querySelector('.asset-rings')};
  container.querySelector('.inventory-tabs').after(panels.mix);
  function selectPanel(key) {
    container.querySelectorAll('[data-panel]').forEach(b=>b.classList.toggle('on',b.dataset.panel===key));
    Object.entries(panels).forEach(([id,el])=>el.hidden=id!==key);
    container.dataset.selected=key;
  }
  container.querySelectorAll('[data-panel]').forEach(b=>b.onclick=()=>selectPanel(b.dataset.panel));
  selectPanel(intent.panel||'accounts');
  if (intent.group) {
    const rows = panels.accounts.querySelectorAll(`[data-account-group="${intent.group}"]`);
    rows.forEach(r=>r.classList.add('highlight'));
    if (rows.length) rows[0].scrollIntoView({block:'center'});
    else toast('该分类暂无可见账户','info');
  }

  container.querySelector('#refreshQuotesBtn')?.addEventListener('click', async e => {
    const btn = e.currentTarget; setBtnLoading(btn, true, '正在刷新…');
    try {
      const res = await API.post('/api/quotes/refresh');
      toast(`行情已更新：${res.updated} 个持仓，来源 ${res.meta.source} ${res.meta.time || ''}`);
      await App.reloadView();
    } catch (err) {
      toast(err.message || '行情刷新失败，已保留现有数据', 'error', 5000);
      setBtnLoading(btn, false);
    }
  });
  const openAcc = id => { const a = state.accounts.find(x => x.id === Number(id)); if (a) openAccountModal(a); };
  const openHold = id => { const h = state.holdings.find(x => x.id === Number(id)); if (h) openHoldingModal(h); };
  container.querySelector('#addAccountBtn')?.addEventListener('click', () => openAccountModal());
  container.querySelector('#headAddAccount')?.addEventListener('click', () => openAccountModal());
  container.querySelector('#addHoldingBtn')?.addEventListener('click', () => openHoldingModal());
  container.querySelector('#emptyAddHolding')?.addEventListener('click', () => openHoldingModal());
  container.querySelectorAll('[data-acc-edit]').forEach(b => b.addEventListener('click', () => openAcc(b.dataset.accEdit)));
  container.querySelectorAll('[data-hold-edit]').forEach(b => b.addEventListener('click', () => openHold(b.dataset.holdEdit)));
  container.querySelectorAll('[data-acc-del]').forEach(b => b.addEventListener('click', async () => {
    const a = state.accounts.find(x => x.id === Number(b.dataset.accDel)); if (!a) return;
    const ok = await confirmDialog({ title: '删除账户？', message: `将删除账户「${esc(a.name)}」。仅当账户下没有流水和持仓时才能删除。`, confirmText: '确认删除', danger: true });
    if (!ok) return;
    try { await API.del(`/api/accounts/${a.id}`); toast('账户已删除'); await App.reloadView(); }
    catch (err) { toast(err.message || '删除失败', 'error', 4500); }
  }));
  container.querySelectorAll('[data-hold-del]').forEach(b => b.addEventListener('click', async () => {
    const h = state.holdings.find(x => x.id === Number(b.dataset.holdDel)); if (!h) return;
    const ok = await confirmDialog({ title: '删除持仓？', message: `将删除「${esc(h.name)}」${h.code ? `（${esc(h.code)}）` : ''}，资产透视与配置将立即重算。`, confirmText: '确认删除', danger: true });
    if (!ok) return;
    try { await API.del(`/api/holdings/${h.id}`); toast('持仓已删除'); await App.reloadView(); }
    catch (err) { toast(err.message || '删除失败', 'error'); }
  }));
}
