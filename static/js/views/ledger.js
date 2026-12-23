import { API, qs } from '../api.js';
import { App } from '../store.js';
import {
  esc, money, wan, wanNum, pct, compact, dateFull, dateShort, dateDay, monthLabel, shiftMonth, todayISO,
  icon, ringHTML, legendHTML, emptyState, toast, openModal, closeModal, confirmDialog, hydrateIcons,
  setBtnLoading, catListFor, catIcon, debounce, conicGradient,
} from '../ui.js?v=20261232';
import { lineChart, calendarHeatHTML } from '../charts.js?v=20261232';

const S = {
  month: App.state.currentMonth || '',
  gran: 'day',
  mode: 'manual',
  filters: { memberId: '', category1: '', shared: '', keyword: '' },
  data: null,
  accounts: [],
  members: [],
  form: { type: '支出', category1: '', category2: '', accountId: null, toAccountId: null, memberId: null, shared: true, date: '', note: '', recurring: false },
  chat: [],
  chatDraft: null,
  bill: null,
  billItems: [],
  billSaved: null,
  isKid: false,
  shareDim: 'user',
  shareCat: '',
  calGran: 'day',
  initializedFor: '',
  quick: null, limit: 12,
};
let requestId = 0;
const clearFilters = () => ({memberId:'',category1:'',shared:'',keyword:''});

async function afterEntry(date) {
  if (S.quick) {
    S.quick.close();
    return App.reloadView();
  }
  if (App.state.view !== 'ledger') return;
  S.month = date.slice(0,7);
  S.filters = clearFilters();
  await refresh();
}

export async function quickEntry() {
  if (!App.can('write_ledger') || S.quick) return;
  if (App.state.view === 'ledger' && $c('#txAmount')) {
    S.mode = 'manual'; renderMode();
    $c('#txAmount').focus({preventScroll:true});
    $c('#txAmount').scrollIntoView({block:'center'});
    return;
  }
  const page = App.navigation;
  try {
    const [accounts, family] = await Promise.all([API.get('/api/accounts'),API.get('/api/family')]);
    if (page !== App.navigation || S.quick || App.state.view === 'ledger') return;
    S.isKid = App.state.role === 'kid';
    S.accounts = accounts.items.filter(a=>a.group==='cash');
    S.members = family.members.filter(m=>m.role !== 'advisor');
    resetIfNeeded();
    resetForm();
    S.mode = 'manual'; S.billSaved = null; S.bill = null; S.chat=[]; S.chatDraft=null;
    const template = document.createElement('template');
    template.innerHTML = entryShell();
    S.quick = openModal({title:'记一笔',body:template.content.querySelector('.ld-left article').innerHTML,
      onClose:()=>{ S.quick=null; resetForm(); S.mode='manual'; S.chat=[]; S.chatDraft=null; S.bill=null; S.billItems=[]; S.billSaved=null; }});
    S.quick.root.classList.add('entry-modal');
    const saveBar=document.createElement('div');
    saveBar.className='modal-foot entry-footer';
    saveBar.innerHTML='<button type="button" class="btn primary block">保存流水</button>';
    S.quick.root.append(saveBar);
    saveBar.querySelector('button').onclick=()=>$c('#txForm').requestSubmit();
    bindManual(); bindModeTabs(); fillFormFromState();
    $c('#txAmount').focus({preventScroll:true});
  } catch(err) { toast(err.message, 'error'); }
}

const $c = (sel, root = document) => root.querySelector(sel);
const $$c = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function resetForm() {
  const meta = App.state.meta;
  const firstAccount = S.accounts[0]?.id || null;
  S.form = {
    type: '支出', category1: '', category2: '', accountId: firstAccount, toAccountId: null,
    memberId: App.state.user.id, shared: !S.isKid, date: App.state.today || todayISO(), note: '', recurring: false,
  };
}

function parseDateLocal(iso) { return new Date(`${iso}T00:00:00`); }

function entryShell() {
  const meta = App.state.meta;
  const types = meta.transaction_types || [];
  const memberOpts = (S.isKid ? S.members.filter(m => m.id === App.state.user.id) : S.members)
    .map(m => `<option value="${m.id}" ${m.id === S.form.memberId ? 'selected' : ''}>${esc(m.name)}${m.id === App.state.user.id ? '（我）' : ''}</option>`).join('');
  return `
  <div class="ld-layout">
    <div class="ld-left">
      <article class="card">
        <div class="card-head" style="margin-bottom:12px">
          <div class="card-title">记一笔</div><span class="card-note">金额单位：元</span>
        </div>
        <div class="tabs green ld-tabs" id="ldTabs">
          <button class="on" data-mode="manual"><b>手动记</b></button>
          <button data-mode="chat"><b>说说记</b></button>
          <button data-mode="bill"><b>批量记</b></button>
        </div>
        <div id="ldManual">
          <form class="form" id="txForm" autocomplete="off">
            <div class="type-chips" id="txType">${types.map(t => `<button type="button" class="chip ${t.key === S.form.type ? 'on' : ''}" data-type="${esc(t.key)}" title="${esc(t.hint)}">${esc(t.label)}</button>`).join('')}</div>
            <div class="amount-wrap">
              <span class="cur">¥</span>
              <input class="amount-input" id="txAmount" inputmode="decimal" placeholder="0.00" autocomplete="off" aria-label="金额" />
            </div>
            <div class="quick-amount-row" id="quickAmounts"><button type="button" class="chip" data-amt="20">20</button><button type="button" class="chip" data-amt="32">32</button><button type="button" class="chip" data-amt="50">50</button><button type="button" class="chip" data-amt="100">100</button><button type="button" class="chip" data-amt="200">200</button></div>
            <div class="field" id="catField"><div class="cat-head"><label>分类 · 先选大类，再选子类</label><button type="button" class="link-btn sm" id="catManageBtn">管理分类</button></div><div class="cat-grid" id="catRoots"></div><div class="cat-grid subs" id="catSubs"></div></div>
            <div class="quick-row">
              <span class="lbl">常用</span>
              <div class="chips" id="ldQuick">
                <button type="button" class="chip" data-quick="32,餐饮美食,外卖,外卖">外卖 ¥32</button>
                <button type="button" class="chip" data-quick="150,餐饮美食,买菜,买菜">买菜 ¥150</button>
                <button type="button" class="chip" data-quick="6,交通出行,地铁公交,地铁">地铁 ¥6</button>
                <button type="button" class="chip" data-quick="28,餐饮美食,咖啡奶茶,咖啡">咖啡 ¥28</button>
              </div>
            </div>
            <div class="two essential-fields">
              <div class="field"><label for="txAccount">账户</label><select id="txAccount" class="select"></select></div>
              <div class="field"><label for="txDate">日期</label><input class="input" type="date" id="txDate" value="${S.form.date}" max="${App.state.today}" /></div>
              <div class="field" id="toAccountField" hidden><label for="txToAccount">转入账户</label><select id="txToAccount" class="select"></select></div>
            </div>
            <div class="field"><input class="input" aria-label="备注" type="text" id="txNote" placeholder="添加备注（可选）" maxlength="60" /></div>
            <details class="entry-details" ${S.isKid?'hidden':''}><summary>付款人和归属</summary><div class="two">
              <div class="field" id="memberField"><label for="txMember">付款人</label><select id="txMember" class="select" ${S.isKid ? 'disabled' : ''}>${memberOpts}</select></div>
              <div class="field" ${S.isKid?'hidden':''}><label>归属</label><div class="chips" id="txShared" style="padding-top:3px"><button type="button" class="chip ${S.form.shared ? 'on' : ''}" data-shared="1">家庭共同</button><button type="button" class="chip ${!S.form.shared ? 'on' : ''}" data-shared="0">个人承担</button></div></div>
            </div></details>
            <div class="inline-save" style="display:flex;gap:9px;align-items:center;margin-top:2px">
              <button type="submit" class="btn primary" style="flex:1">保存并同步</button>
              <span class="card-note">⌘ / Ctrl + Enter</span>
            </div>
          </form>
        </div>
        <div id="ldChat" hidden></div>
        <div id="ldBill" hidden></div>
      </article>
    </div>
    <div class="stack">
      <article class="card" id="ldOverview"></article>
      <div class="tabs" id="ledgerPane"><button data-pane="entries" class="on">流水明细</button><button data-pane="stats">消费分析</button></div>
      <article class="card" id="ldListCard" style="padding-bottom:10px"></article>
      <div class="ld-bottom" hidden>
        <article class="card" id="ldCalCard"></article>
        <article class="card" id="ldTrendCard"></article>
        <article class="card" id="ldShareCard"></article>
        <article class="card" id="ldBudgetCard"></article>
      </div>
    </div>
  </div>`;
}

function accountOptions(selectedId = null, excludeId = null) {
  return S.accounts.filter(a => !excludeId || a.id !== excludeId)
    .map(a => `<option value="${a.id}" ${a.id === selectedId ? 'selected' : ''}>${esc(a.name)} · ${a.currency}${a.visibility === 'private' ? ' · 仅本人' : ''}</option>`).join('');
}

function nativeAmount(cents,id) {
  const currency = S.accounts.find(a=>a.id===Number(id))?.currency || 'CNY';
  return new Intl.NumberFormat('zh-CN',{style:'currency',currency}).format(cents/100);
}

function fillFormSelects() {
  const accSel = $c('#txAccount'), toSel = $c('#txToAccount');
  if (accSel) accSel.innerHTML = accountOptions(S.form.accountId);
  updateCurrency();
  if (toSel) {
    const other = S.accounts.find(a => a.id !== S.form.accountId)?.id || null;
    if (!S.form.toAccountId || S.form.toAccountId === S.form.accountId) S.form.toAccountId = other;
    toSel.innerHTML = accountOptions(S.form.toAccountId, S.form.accountId);
  }
}

function updateCurrency() {
  const currency=S.accounts.find(a=>a.id===S.form.accountId)?.currency || 'CNY';
  $c('#txForm .cur').textContent = ({USD:'$',HKD:'HK$',CNY:'¥'})[currency];
  $c('#ldQuick').parentElement.hidden=currency!=='CNY';
}

function renderCats() {
  const roots = $c('#catRoots'), subs = $c('#catSubs'), catField = $c('#catField'), toField = $c('#toAccountField');
  const isTransfer = S.form.type === '转账';
  if (catField) catField.hidden = isTransfer;
  if (toField) toField.hidden = !isTransfer;
  const memberField = $c('#memberField');
  if (memberField) memberField.hidden = isTransfer && false;
  if (isTransfer) return;
  const cats = catListFor(App.state.meta, S.form.type);
  const active = cats.find(c => c.name === S.form.category1);
  if (!active) { S.form.category1 = ''; S.form.category2 = ''; }
  roots.innerHTML = cats.map(c => `<button type="button" class="cat-chip ${c.name === S.form.category1 ? 'on' : ''}" data-cat="${esc(c.name)}"><i>${esc(c.icon || '记')}</i>${esc(c.name)}</button>`).join('');
  const current = cats.find(c => c.name === S.form.category1);
  if (current) {
    if (!current.subs.includes(S.form.category2)) S.form.category2 = current.subs[0];
    subs.innerHTML = current.subs.map(sub => `<button type="button" class="cat-chip sub ${sub === S.form.category2 ? 'on' : ''}" data-sub="${esc(sub)}">${esc(sub)}</button>`).join('');
  } else {
    subs.innerHTML = '';
    subs.style.display = 'none';
  }
  if (current) subs.style.display = '';
}

function fillFormFromState() {
  $$c('#txType .chip').forEach(b => b.classList.toggle('on', b.dataset.type === S.form.type));
  const amt = $c('#txAmount'); if (amt && document.activeElement !== amt) amt.value = S.form.amount || '';
  const note = $c('#txNote'); if (note) note.value = S.form.note || '';
  const date = $c('#txDate'); if (date) date.value = S.form.date || '';
  const member = $c('#txMember'); if (member) member.value = String(S.form.memberId);
  $$c('#txShared .chip').forEach(b => b.classList.toggle('on', (b.dataset.shared === '1') === !!S.form.shared));
  fillFormSelects();
  renderCats();
  updateDetails();
}

function updateDetails() {
  const summary=$c('.entry-details summary');
  const name=S.members.find(m=>m.id===S.form.memberId)?.name||'';
  if(summary) summary.textContent=`${name} · ${S.form.shared?'家庭共同':'个人承担'}　更改`;
}

async function refresh() {
  const current = ++requestId, page = App.navigation;
  const params = qs({ month: S.month, gran: S.gran, member_id: S.filters.memberId, category1: S.filters.category1, shared: S.filters.shared, keyword: S.filters.keyword });
  let data;
  try { data = await API.get(`/api/ledger${params}`); }
  catch(err) {
    if (current===requestId && page === App.navigation) {
      S.month=S.data.month; S.filters=S.lastFilters||clearFilters(); S.gran=S.data.trend.gran;
      renderOverview(); toast('更新失败，仍显示上次结果：'+err.message,'error');
    }
    return;
  }
  if (current !== requestId || page !== App.navigation) return;
  S.limit=12; S.lastFilters={...S.filters};
  S.data = data;
  if (data.month && data.month !== S.month) S.month = data.month;
  renderOverview();
  renderList();
  renderTrendCard();
  renderShareCard();
  renderBudgetCard();
  renderCalCard();
  App.setSync(`数据已同步 · ${monthLabel(S.month)} · ${data.count} 笔`);
  const input = $c('#ldKw');
  if (input && document.activeElement !== input) input.value = S.filters.keyword || '';
}

function monthOptions() {
  const months = [...new Set([S.month,...S.data.months])].sort().reverse();
  return months.map(m => `<option value="${m}" ${m === S.month ? 'selected' : ''}>${monthLabel(m)}</option>`).join('');
}

function renderOverview() {
  const box = $c('#ldOverview'); if (!box) return;
  const d = S.data, s = d.summary;
  const memberChips = S.members.map(m => `<button class="chip ${String(S.filters.memberId) === String(m.id) ? 'on' : ''}" data-who="${m.id}">${esc(m.name)}</button>`).join('');
  const catOpts = `<option value="">全部分类</option>${[...App.state.meta.expense_cats,...App.state.meta.income_cats,{name:'转账'}].map(c => `<option value="${esc(c.name)}" ${c.name === S.filters.category1 ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}`;
  const budget = (d.budgets || [])[0];
  const hasTotal = s.budget_source === 'total';
  const stripPct = hasTotal ? (s.budget_pct || 0) : (budget ? budget.pct : 0);
  const stripTitle = hasTotal
    ? `总预算执行 · <b>${(s.budget_pct || 0).toFixed(0)}%</b>${budget ? ` · 最高 ${esc(budget.category1)} ${budget.pct.toFixed(0)}%` : ''}`
    : (budget ? `预算执行 · 最高 <b>${esc(budget.category1)}</b> ${budget.pct.toFixed(0)}%` : '本月预算');
  const stripAmount = hasTotal
    ? `月度支出 ${money(s.budget_spent_cents, { decimals: 0 })} / 总预算 ${money(s.budget_total_cents, { decimals: 0 })}`
    : (budget ? `${money(budget.spent_cents, { decimals: 0 })} / ${money(budget.amount_cents, { decimals: 0 })}` : '尚未设置');
  const hasFilter = S.filters.memberId || S.filters.shared || S.filters.category1 || S.filters.keyword;
  box.innerHTML = `
    <div class="card-head" style="margin-bottom:10px">
      <div><div class="card-title">月度收支</div><div class="card-sub" id="ldListSub">全月 ${s.tx_count} 笔${hasFilter?' · 筛选仅影响流水明细':''}</div></div>
      <div class="month-nav">
        <button class="btn sm" id="ldPrev" aria-label="上个月">‹</button>
        <select class="month-select" id="ldMonthSel" aria-label="按月检索">${monthOptions()}</select>
        <button class="btn sm" id="ldNext" aria-label="下个月" ${S.month>=App.state.currentMonth?'disabled':''}>›</button>
      </div>
    </div>
    <div class="ld-summary">
      <div><div class="k">本月收入</div><div class="v money up">${money(s.income_cents, { decimals: 0 })}</div></div>
      <div><div class="k">本月支出</div><div class="v money">${money(s.expense_cents, { decimals: 0 })}</div></div>
      <div><div class="k">本月结余</div><div class="v money ${s.net_cents >= 0 ? 'up' : 'down'}">${money(s.net_cents, { decimals: 0 })}</div></div>
      <div><div class="k">储蓄率</div><div class="v">${s.savings_rate_pct.toFixed(0)}<small>%</small></div></div>
    </div>
    <div class="ld-filter-row">
      <div class="chips" id="ldWhoFilter" ${S.isKid?'hidden':''}>
        <button class="chip ${!S.filters.memberId && !S.filters.shared ? 'on' : ''}" data-who="all">全部</button>
        ${memberChips}
        <button class="chip ${S.filters.shared === '1' ? 'on' : ''}" data-who="shared">共同</button>
        <button class="chip ${S.filters.shared === '0' ? 'on' : ''}" data-who="personal">个人</button>
      </div>
      <div class="ld-search">
        <select class="select" id="ldCatFilter" aria-label="按分类筛选">${catOpts}</select>
        <input class="input" id="ldKw" type="search" placeholder="搜备注 / 商家，回车筛选" value="${esc(S.filters.keyword || '')}" />
        ${hasFilter ? '<button class="btn sm ghost" id="ldClearFilter">清空</button>' : ''}
      </div>
    </div>
    ${hasFilter ? `<div class="active-filters">
      ${S.filters.memberId ? `<button class="chip" data-clear="member">成员：${esc(S.members.find(m => String(m.id) === String(S.filters.memberId))?.name || '')} ×</button>` : ''}
      ${S.filters.category1 ? `<button class="chip" data-clear="cat">分类：${esc(S.filters.category1)} ×</button>` : ''}
      ${S.filters.shared ? `<button class="chip" data-clear="shared">归属：${S.filters.shared === '1' ? '共同' : '个人'} ×</button>` : ''}
      ${S.filters.keyword ? `<button class="chip" data-clear="kw">关键词：${esc(S.filters.keyword)} ×</button>` : ''}
    </div>` : ''}
    <button class="budget-strip" id="budgetStrip" ${App.can('manage_budgets')?'':'hidden'}>
      <div class="b-main">
        <div class="b-top"><span>${stripTitle}</span><span class="money">${stripAmount}</span></div>
        <div class="track ${stripPct >= 100 ? 'red' : stripPct >= 85 ? 'gold' : ''}"><i style="width:${Math.min(100, stripPct)}%"></i></div>
      </div>
      <span class="b-note">管理预算 ${icon('chevronRight')}</span>
    </button>`;

  $c('#ldPrev', box)?.addEventListener('click', () => { S.month = shiftMonth(S.month, -1); refresh(); });
  $c('#ldNext', box)?.addEventListener('click', () => { S.month = shiftMonth(S.month, 1); refresh(); });
  $c('#ldMonthSel', box)?.addEventListener('change', e => { S.month = e.target.value; refresh(); });
  $$c('#ldWhoFilter .chip', box).forEach(b => b.addEventListener('click', () => {
    const v = b.dataset.who;
    if (v === 'all') { S.filters.memberId = ''; S.filters.shared = ''; }
    else if (v === 'shared') { S.filters.memberId = ''; S.filters.shared = '1'; }
    else if (v === 'personal') { S.filters.memberId = ''; S.filters.shared = '0'; }
    else { S.filters.memberId = Number(v); S.filters.shared = ''; }
    refresh();
  }));
  $c('#ldCatFilter', box)?.addEventListener('change', e => { S.filters.category1 = e.target.value; refresh(); });
  const kw = $c('#ldKw', box);
  kw?.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); S.filters.keyword = kw.value.trim(); refresh(); } });
  kw?.addEventListener('search', () => { if (!kw.value && S.filters.keyword) { S.filters.keyword = ''; refresh(); } });
  $c('#ldClearFilter', box)?.addEventListener('click', () => { S.filters = { memberId: '', category1: '', shared: '', keyword: '' }; refresh(); });
  $$c('[data-clear]', box).forEach(b => b.addEventListener('click', () => {
    const k = b.dataset.clear;
    if (k === 'member') S.filters.memberId = '';
    if (k === 'cat') S.filters.category1 = '';
    if (k === 'shared') S.filters.shared = '';
    if (k === 'kw') S.filters.keyword = '';
    refresh();
  }));
  $c('#budgetStrip', box)?.addEventListener('click', openBudgetModal);
}

function txClass(type) {
  if (type === '收入' || type === '报销') return 'income';
  if (type === '转账' || type === '借还') return 'transfer';
  return 'expense';
}
function txSign(type) {
  if (type === '支出' || type === '借还') return '−';
  if (type === '收入' || type === '报销') return '+';
  return '';
}

function renderList() {
  const box = $c('#ldListCard'); if (!box) return;
  const d = S.data;
  if (!d.items.length) {
    box.innerHTML = `<div class="card-head" style="margin-bottom:2px"><div><div class="card-title" style="font-size:15px">${monthLabel(S.month)} 明细</div></div><span class="card-note">按月检索 · 点任意一笔可编辑 / 删除</span></div>${emptyState('这个筛选下没有流水', '换一个月份或清空筛选条件，或者现在就记一笔。', 'receipt', '<button class="btn sm primary" id="ldEmptyAdd">去记一笔</button>')}`;
    $c('#ldEmptyAdd', box)?.addEventListener('click', quickEntry);
    return;
  }
  const groups = new Map();
  let end = S.limit;
  while (end < d.items.length && d.items[end-1].date === d.items[end].date) end++;
  d.items.slice(0,end).forEach(t => { if (!groups.has(t.date)) groups.set(t.date, []); groups.get(t.date).push(t); });
  const html = Array.from(groups.entries()).map(([date, list]) => {
    const exp = list.filter(t => t.type === '支出').reduce((s, t) => s + t.cny_cents, 0);
    const inc = list.filter(t => t.type === '收入' || t.type === '报销').reduce((s, t) => s + t.cny_cents, 0);
    return `<div class="day-group">
      <div class="day-head"><b>${dateDay(date)}</b><span>${exp ? `支出 <span class="money">${money(exp, { decimals: 2 })}</span>` : ''}${exp && inc ? ' · ' : ''}${inc ? `收入 <span class="money">${money(inc, { decimals: 2 })}</span>` : ''}</span></div>
      ${list.map(t => {
        const cl = txClass(t.type);
        const sub = t.type === '转账' ? `→ ${esc(t.to_account_name || '')}` : (t.category2 && t.category2 !== t.category1 ? esc(t.category2) : '');
        return `<div class="tx-row" data-id="${t.id}" role="button" tabindex="0">
          <div class="tx-ico ${cl}">${esc(t.icon || '记')}</div>
          <div class="tx-main">
            <div class="tx-t1"><b>${esc(t.category1 || t.type)}${sub ? ` · ${sub}` : ''}</b>${t.note && t.note !== t.category2 ? ` <span class="muted">· ${esc(t.note)}</span>` : ''}</div>
            <div class="tx-t2"><span>${esc(t.member_name)}</span><span class="sep">·</span><span>${esc(t.account_name)}</span><span class="sep">·</span><span>${t.shared ? '家庭共同' : '个人承担'}</span>${t.recurring ? ' <span class="badge grey" style="padding:0 5px;font-size:9px">周期</span>' : ''}${t.type !== '支出' ? ` <span class="sep">·</span><span>${esc(t.type)}</span>` : ''}</div>
          </div>
          <div class="tx-amt ${cl}">${txSign(t.type)}${nativeAmount(t.amount_cents,t.account_id)}${t.currency!=='CNY'?`<div class="card-note">≈ ${money(t.cny_cents)}</div>`:''}</div>
        </div>`;
      }).join('')}
    </div>`;
  }).join('');
  const spent = d.items.reduce((sum,t)=>sum+(t.type==='支出'?t.cny_cents:0),0);
  box.innerHTML = `<div class="card-head"><div class="card-title">${monthLabel(S.month)} · ${d.count} 笔</div><span class="card-note">${d.count===d.summary.tx_count?'全月':'筛选结果'}支出 <span class="money">${money(spent)}</span></span></div>${html}
    ${end<d.count?`<button class="btn block" id="moreRows">更早的流水 · 还有 ${d.count-end} 笔</button>`:''}`;
  $c('#moreRows',box)?.addEventListener('click',()=>{ S.limit=end+12; renderList(); });
  $$c('.tx-row', box).forEach(row => {
    const open = () => {
      const t = S.data.items.find(x => String(x.id) === row.dataset.id);
      if (t) openTxModal(t);
    };
    row.addEventListener('click', open);
    row.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  });
}

function renderTrendCard() {
  const box = $c('#ldTrendCard'); if (!box) return;
  const tr = S.data.trend;
  const chart = lineChart({
    labels: tr.labels, series: [{ name: '支出', values: tr.values, color: '#4C7DFF' }],
    yfmt: v => compact(v), height: 238, activeIndex: tr.current_index, reference: tr.avg_cents,
    referenceLabel: `均值 ${compact(tr.avg_cents)}`, area: true, lastLabel: true,
  });
  box.innerHTML = `
    <div class="card-head">
      <div><div class="card-title">消费趋势</div><div class="card-sub">${esc(tr.title)} · ${esc(tr.subtitle)}</div></div>
      <div class="chips" id="trendGran">
        ${['day:按天', 'week:按周', 'month:按月', 'year:按年'].map(x => { const [k, l] = x.split(':'); return `<button class="chip ${S.gran === k ? 'on' : ''}" data-gran="${k}">${l}</button>`; }).join('')}
      </div>
    </div>
    ${chart}
    <div class="legend"><span><i style="background:#4C7DFF"></i>支出趋势</span><span><i class="dash"></i>均值线</span><span><i style="background:#FFB547;width:7px;height:7px;border-radius:50%"></i>当前区间</span><span style="margin-left:auto;color:var(--muted)">合计 <b style="color:var(--ink-2)">${money(tr.total_cents, { decimals: 0 })}</b></span></div>`;
  $$c('#trendGran .chip', box).forEach(b => b.addEventListener('click', () => {
    S.gran = b.dataset.gran;
    refresh();
  }));
}

function renderShareCard() {
  const box = $c('#ldShareCard'); if (!box) return;
  const dim = S.shareDim === 'cat' ? 'cat' : 'user';
  const tabs = `<div class="seg-tabs" id="shareTabs"><button type="button" data-dim="user" class="${dim === 'user' ? 'on' : ''}">按用户</button><button type="button" data-dim="cat" class="${dim === 'cat' ? 'on' : ''}">按分类</button></div>`;
  let inner = '';
  if (dim === 'user') {
    const sh = S.data.share;
    inner = sh.total_cents ? `<div class="ring-wrap">
      ${ringHTML(sh.rows, '本月支出', compact(sh.total_cents), { size: 'sm' })}
      <div class="legend-list">${legendHTML(sh.rows, v => money(v, { decimals: 0 }))}</div>
    </div>` : emptyState('本月还没有支出', '记一笔后，这里会显示每位成员的支出占比。', 'pivot');
    inner += `<div class="share-split">
      <div class="kpi-label">共同 vs 个人</div>
      <div class="splitbar"><i style="width:${sh.shared_pct}%;background:#4C7DFF"></i><i style="width:${sh.personal_pct}%;background:#FFB547"></i></div>
      <div class="labels"><span>共同 <b>${sh.shared_pct.toFixed(0)}% · <span class="money">${money(sh.shared_cents, { decimals: 0 })}</span></b></span><span>个人 <b>${sh.personal_pct.toFixed(0)}% · <span class="money">${money(sh.personal_cents, { decimals: 0 })}</span></b></span></div>
    </div>`;
  } else {
    const cs = S.data.category_share || { total_cents: 0, rows: [] };
    const rows = cs.rows || [];
    let selected = rows.find(r => r.name === S.shareCat) || null;
    if (!selected) S.shareCat = '';
    if (!rows.length) {
      inner = emptyState('本月还没有分类支出', '记一笔支出后，这里会按大类显示占比，点击大类可查看二级分类。', 'pivot');
    } else {
      const catLegend = rows.map(r => `<button type="button" class="legend-row cat-leg ${selected && selected.name === r.name ? 'is-active' : ''}" data-ring-name="${esc(r.name)}"><i style="background:${r.color || '#22C7B8'}"></i><span class="n">${esc(r.name)}</span><span class="v money">${money(r.value_cents, { decimals: 0 })}</span><span class="p">${Number(r.pct || 0).toFixed(1)}%</span></button>`).join('');
      const main = `<div class="ring-wrap cat-share">
        ${ringHTML(rows, selected ? selected.name : '本月支出', compact(selected ? selected.value_cents : cs.total_cents), { size: 'sm', active: selected ? selected.name : '' })}
        <div class="legend-list cat-legend">${catLegend}</div>
      </div>`;
      let drill;
      if (selected) {
        const subs = selected.subs || [];
        drill = `<div class="drill-panel" data-drill="${esc(selected.name)}">
          <div class="drill-head">
            <div><b>${esc(selected.name)} · 二级分类</b><small>占本月支出 ${Number(selected.pct || 0).toFixed(1)}% · 合计 ${money(selected.value_cents, { decimals: 0 })}</small></div>
            <button type="button" class="btn sm ghost" data-drill-back>${icon('arrowLeft')} 返回大类</button>
          </div>
          ${subs.length ? `<div class="ring-wrap drill-ring">
            ${ringHTML(subs, '二级分类', compact(selected.value_cents), { size: 'sm' })}
            <div class="legend-list">${legendHTML(subs, v => money(v, { decimals: 0 }))}</div>
          </div>` : `<div class="card-note" style="padding:6px 2px">该大类下暂无二级分类明细。</div>`}
        </div>`;
      } else {
        drill = `<div class="drill-hint">点击主饼图色块或右侧大类，自动展开该大类的二级分类饼图。</div>`;
      }
      inner = main + drill;
    }
  }
  box.innerHTML = `
    <div class="card-head">
      <div><div class="card-title">消费占比</div><div class="card-sub">${monthLabel(S.month)} · ${dim === 'user' ? '按成员统计支出' : '按分类统计支出 · 可下钻二级分类'}</div></div>
      ${tabs}
    </div>
    ${inner}`;
  $c('#shareTabs', box)?.addEventListener('click', e => {
    const b = e.target.closest('[data-dim]'); if (!b) return;
    S.shareDim = b.dataset.dim;
    S.shareCat = '';
    renderShareCard();
  });
  if (dim === 'cat' && (S.data.category_share?.rows || []).length) {
    $c('.cat-share', box)?.addEventListener('click', e => {
      const hit = e.target.closest('[data-ring-name]'); if (!hit) return;
      const name = hit.dataset.ringName || '';
      if (!name) return;
      S.shareCat = S.shareCat === name ? '' : name;
      renderShareCard();
    });
    $c('[data-drill-back]', box)?.addEventListener('click', () => { S.shareCat = ''; renderShareCard(); });
  }
}

function renderBudgetCard() {
  const box = $c('#ldBudgetCard'); if (!box) return;
  const budgets = S.data.budgets || [];
  const canManage = App.can('manage_budgets');
  const head = `<div class="card-head">
    <div><div class="card-title">月度预算进度</div><div class="card-sub">${monthLabel(S.month)} · 各预算子项消费进度</div></div>
    ${canManage ? `<button type="button" class="btn sm ghost" id="ldBudgetEdit">${icon('wallet')} 调整预算</button>` : ''}
  </div>`;
  if (!budgets.length) {
    box.innerHTML = `${head}${emptyState('还没有设置月度预算', canManage ? '预算子项与记账分类一致（大类 / 子类），保存后会实时显示每个子项的消费进度。' : '由家庭管理员设置预算后，这里会显示各子项进度。', 'wallet', canManage ? '<button type="button" class="btn sm primary" id="ldBudgetNew">去设置预算</button>' : '')}`;
    $c('#ldBudgetNew', box)?.addEventListener('click', openBudgetModal);
    return;
  }
  const total = budgets.reduce((acc, b) => acc + b.amount_cents, 0);
  const spent = budgets.reduce((acc, b) => acc + b.spent_cents, 0);
  const overallPct = total ? spent / total * 100 : 0;
  const rows = budgets.map(b => {
    const pct = Math.max(0, Number(b.pct) || 0);
    const over = b.spent_cents > b.amount_cents;
    const cls = over || pct >= 100 ? 'over' : pct >= 85 ? 'warn' : pct >= 60 ? 'mid' : '';
    const remain = b.amount_cents - b.spent_cents;
    return `<div class="bp-row ${cls}">
      <div class="bp-top">
        <span class="bp-name">${esc(b.label || b.category1)}</span>
        <span class="bp-nums money">${money(b.spent_cents, { decimals: 0 })}<small> / ${money(b.amount_cents, { decimals: 0 })}</small></span>
        <b class="bp-pct">${pct.toFixed(0)}%</b>
      </div>
      <div class="bp-track"><i style="width:${Math.min(100, pct).toFixed(1)}%"></i>${pct > 100 ? `<u style="width:${Math.min(100, pct - 100).toFixed(1)}%"></u>` : ''}</div>
      <div class="bp-sub">${over ? `超支 <span class="money">${money(-remain, { decimals: 0 })}</span>` : `已用 <span class="money">${money(b.spent_cents, { decimals: 0 })}</span> · 剩余 <span class="money">${money(remain, { decimals: 0 })}</span>`}</div>
    </div>`;
  }).join('');
  box.innerHTML = `${head}
    <div class="bp-sum">
      <div><span>预算合计</span><b class="money">${money(total, { decimals: 0 })}</b></div>
      <div><span>已消费</span><b class="money">${money(spent, { decimals: 0 })}</b></div>
      <div><span>剩余</span><b class="money ${total - spent < 0 ? 'down' : ''}">${money(total - spent, { decimals: 0 })}</b></div>
      <div><span>整体进度</span><b>${overallPct.toFixed(0)}%</b></div>
    </div>
    <div class="bp-list">${rows}</div>`;
  $c('#ldBudgetEdit', box)?.addEventListener('click', openBudgetModal);
}

function layoutCalCard() {
  const box = $c('#ldCalCard'); if (!box || !box.offsetParent) return;
  if (window.innerWidth <= 820) { box.style.height = ''; return; }
  const leftCard = $c('.ld-left .card'); if (!leftCard) return;
  const h = Math.round(leftCard.getBoundingClientRect().bottom - box.getBoundingClientRect().top);
  box.style.height = h > 320 ? `${h}px` : '';
}

function renderCalCard() {
  const box = $c('#ldCalCard'); if (!box) return;
  const cals = S.data.calendars || {};
  const gran = ['day', 'week', 'month', 'year'].includes(S.calGran) ? S.calGran : 'day';
  S.calGran = gran;
  const cal = cals[gran] || (gran === 'day' ? S.data.calendar : null) || {};
  const year = S.month.slice(0, 4), mm = Number(S.month.slice(5, 7));
  const subMap = {
    day: `${monthLabel(S.month)} · 每日收支热力，悬停查看当天收支`,
    week: `${year}年${mm}月 · 按自然周汇总收支`,
    month: `${year}年 · 每月收支汇总`,
    year: `${year}年及以前 · 每年收支汇总`,
  };
  const tabs = `<div class="seg-tabs cal-tabs" id="calTabs">${[['day', '按日'], ['week', '按周'], ['month', '按月'], ['year', '按年']].map(([k, l]) => `<button type="button" data-calgran="${k}" class="${gran === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  box.innerHTML = `<div class="card-head cal-card-head">
    <div><div class="card-title">收支日历</div><div class="card-sub">${subMap[gran]}</div></div>
    ${tabs}
  </div>
  <div class="cal-summary cal-card-sum"><span>收入 <b class="money up">+${compact(cal.total_income_cents || 0)}</b></span><span>支出 <b class="money down">-${compact(cal.total_expense_cents || 0)}</b></span><span>结余 <b class="money">${money(cal.net_cents || 0, { decimals: 0 })}</b></span></div>
  ${calendarHeatHTML(cal) || emptyState('当前区间暂无日历数据', '记一笔后这里会显示收支热力。', 'calendar')}`;
  $c('#calTabs', box)?.addEventListener('click', e => {
    const b = e.target.closest('[data-calgran]'); if (!b) return;
    S.calGran = b.dataset.calgran;
    renderCalCard();
  });
  layoutCalCard();
}

/* ---------------- category manager ---------------- */

async function openCategoryManager({ onChange } = {}) {
  let tree = { expense_cats: [], income_cats: [] };
  let kind = 'expense';
  const overlay = document.createElement('div');
  overlay.className = 'catmgr-backdrop';
  overlay.innerHTML = `<div class="catmgr" role="dialog" aria-modal="true" aria-label="管理分类">
    <div class="catmgr-head">
      <div><h3>管理分类</h3><p>大类与子类在「记账」和「月度预算」中共享；改名会同步历史流水与预算。</p></div>
      <button type="button" class="icon-btn" data-cm-close aria-label="关闭">${icon('close')}</button>
    </div>
    <div class="catmgr-body">
      <div class="seg-tabs" id="cmTabs"><button type="button" data-kind="expense" class="on">支出分类</button><button type="button" data-kind="income">收入分类</button></div>
      <div class="cm-list" id="cmList"></div>
      <div class="cm-add-row">
        <input class="input cm-icon-in" id="cmNewIcon" maxlength="2" placeholder="图标" aria-label="大类图标（1 个字）" />
        <input class="input" id="cmNewName" maxlength="20" placeholder="新增大类名称，如：宠物" aria-label="新增大类名称" />
        <button type="button" class="btn primary sm" id="cmAddCat">${icon('plus')} 新增大类</button>
      </div>
    </div>
  </div>`;
  document.body.appendChild(overlay);
  const list = overlay.querySelector('#cmList');
  const current = () => (kind === 'income' ? tree.income_cats : tree.expense_cats) || [];
  const apply = res => {
    if (res && res.expense_cats) tree = { expense_cats: res.expense_cats, income_cats: res.income_cats || tree.income_cats };
  };
  const notify = async () => { try { await onChange?.(); } catch (e) { console.error(e); } };

  function render() {
    overlay.querySelectorAll('#cmTabs button').forEach(b => b.classList.toggle('on', b.dataset.kind === kind));
    const cats = current();
    list.innerHTML = cats.length ? cats.map(c => `
      <div class="cm-cat" data-cid="${c.id}">
        <div class="cm-cat-head">
          <input class="input cm-ico" maxlength="2" value="${esc(c.icon || '')}" data-cat-icon="${c.id}" aria-label="${esc(c.name)} 图标" />
          <input class="input cm-cat-name" maxlength="20" value="${esc(c.name)}" data-cat-name="${c.id}" aria-label="大类名称" />
          <span class="badge ${c.builtin ? 'grey' : 'blue'}">${c.builtin ? '内置' : '自定义'}</span>
          <button type="button" class="icon-btn sm" data-cat-del="${c.id}" data-cat-label="${esc(c.name)}" aria-label="删除大类 ${esc(c.name)}" title="删除大类">${icon('trash')}</button>
        </div>
        <div class="cm-subs">
          ${(c.sub_items || []).map(sb => `<span class="cm-sub">
            <input class="input" maxlength="20" value="${esc(sb.name)}" data-sub-name="${sb.id}" aria-label="子类名称" />
            <button type="button" class="icon-btn xs" data-sub-del="${sb.id}" data-sub-label="${esc(sb.name)}" aria-label="删除子类 ${esc(sb.name)}" title="删除子类">${icon('close')}</button>
          </span>`).join('')}
          <span class="cm-sub-add">
            <input class="input" maxlength="20" placeholder="添加子类…" data-sub-new="${c.id}" aria-label="为 ${esc(c.name)} 添加子类" />
            <button type="button" class="icon-btn xs" data-sub-add="${c.id}" aria-label="添加子类" title="添加子类">${icon('plus')}</button>
          </span>
        </div>
        <div class="cm-cat-foot">大类「${esc(c.name)}」下 ${(c.sub_items || []).length} 个子类</div>
      </div>`).join('') : `<div class="budget-empty">还没有${kind === 'income' ? '收入' : '支出'}大类，在下方新增一个。</div>`;
  }

  async function refresh() {
    try {
      const res = await API.get('/api/categories');
      apply(res);
      render();
    } catch (err) { toast(err.message || '分类加载失败', 'error'); close(); }
  }

  function close() {
    window.removeEventListener('keydown', onKey, true);
    overlay.remove();
  }
  function onKey(e) {
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); }
  }
  window.addEventListener('keydown', onKey, true);
  overlay.querySelector('[data-cm-close]').addEventListener('click', close);
  overlay.addEventListener('mousedown', e => { if (e.target === overlay) close(); });

  overlay.querySelector('#cmTabs').addEventListener('click', e => {
    const b = e.target.closest('[data-kind]'); if (!b) return;
    kind = b.dataset.kind;
    render();
  });

  const addCat = async () => {
    const nameIn = overlay.querySelector('#cmNewName'), iconIn = overlay.querySelector('#cmNewIcon');
    const name = nameIn.value.trim();
    if (!name) { toast('请输入大类名称', 'error'); nameIn.focus(); return; }
    try {
      const res = await API.post('/api/categories', { kind, name, icon: iconIn.value.trim() });
      apply(res); nameIn.value = ''; iconIn.value = '';
      render(); await notify(); toast(`已新增${kind === 'income' ? '收入' : '支出'}大类「${name}」`);
    } catch (err) { toast(err.message || '新增失败', 'error'); nameIn.focus(); }
  };
  overlay.querySelector('#cmAddCat').addEventListener('click', addCat);
  overlay.querySelector('#cmNewName').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addCat(); } });

  list.addEventListener('change', async e => {
    const t = e.target;
    try {
      if (t.matches('[data-cat-name]')) {
        const name = t.value.trim();
        const cat = current().find(c => String(c.id) === String(t.dataset.catName));
        if (!name) { toast('大类名称不能为空', 'error'); render(); return; }
        if (cat && name === cat.name) return;
        const res = await API.patch(`/api/categories/${t.dataset.catName}`, { name });
        apply(res); render(); await notify(); toast(`大类已改名为「${name}」，历史流水与预算已同步`);
      } else if (t.matches('[data-cat-icon]')) {
        const res = await API.patch(`/api/categories/${t.dataset.catIcon}`, { icon: t.value.trim() });
        apply(res); render(); await notify();
      } else if (t.matches('[data-sub-name]')) {
        const name = t.value.trim();
        if (!name) { toast('子类名称不能为空', 'error'); render(); return; }
        const res = await API.patch(`/api/sub-categories/${t.dataset.subName}`, { name });
        apply(res); render(); await notify(); toast(`子类已改名为「${name}」`);
      }
    } catch (err) { toast(err.message || '保存失败', 'error'); await refresh(); }
  });

  list.addEventListener('click', async e => {
    const delCat = e.target.closest('[data-cat-del]');
    const delSub = e.target.closest('[data-sub-del]');
    const addSub = e.target.closest('[data-sub-add]');
    try {
      if (delCat) {
        const label = delCat.dataset.catLabel;
        const ok = await confirmDialog({ title: `删除大类「${label}」？`, message: `该大类及其所有子类会一并删除。若已有流水或预算使用「${esc(label)}」，需要先调整后再删除。`, confirmText: '确认删除', danger: true });
        if (!ok) return;
        const res = await API.del(`/api/categories/${delCat.dataset.catDel}`);
        apply(res); render(); await notify(); toast(`已删除大类「${label}」`);
      } else if (delSub) {
        const label = delSub.dataset.subLabel;
        const ok = await confirmDialog({ title: `删除子类「${label}」？`, message: `若已有流水或预算使用「${esc(label)}」，需要先调整后再删除；每个大类至少保留一个子类。`, confirmText: '确认删除', danger: true });
        if (!ok) return;
        const res = await API.del(`/api/sub-categories/${delSub.dataset.subDel}`);
        apply(res); render(); await notify(); toast(`已删除子类「${label}」`);
      } else if (addSub) {
        const cid = addSub.dataset.subAdd;
        const input = list.querySelector(`[data-sub-new="${cid}"]`);
        const name = (input?.value || '').trim();
        if (!name) { toast('请输入子类名称', 'error'); input?.focus(); return; }
        const res = await API.post(`/api/categories/${cid}/subs`, { name });
        apply(res); render(); await notify(); toast(`已添加子类「${name}」`);
        const again = list.querySelector(`[data-sub-new="${cid}"]`); again?.focus();
      }
    } catch (err) { toast(err.message || '操作失败', 'error'); await refresh(); }
  });

  list.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    const inp = e.target.closest?.('[data-sub-new]'); if (!inp) return;
    e.preventDefault();
    list.querySelector(`[data-sub-add="${inp.dataset.subNew}"]`)?.click();
  });

  await refresh();
}

/* ---------------- manual form ---------------- */

async function submitManual(e) {
  e?.preventDefault?.();
  const amtRaw = ($c('#txAmount')?.value || '').trim();
  const amount = Number(amtRaw);
  if (!/^\d+(\.\d{1,2})?$/.test(amtRaw) || amount <= 0) { toast('请输入正数，最多两位小数', 'error'); $c('#txAmount')?.focus(); return; }
  const type = S.form.type;
  if (type === '转账' && !S.form.toAccountId) { toast('请选择转入账户', 'error'); return; }
  if (type !== '转账' && !S.form.category1) { toast('请选择分类', 'error'); return; }
  const payload = {
    type, amount, category1: type === '转账' ? '转账' : S.form.category1, category2: type === '转账' ? '' : S.form.category2,
    account_id: S.form.accountId, to_account_id: type === '转账' ? S.form.toAccountId : null,
    member_id: S.isKid ? App.state.user.id : S.form.memberId, shared: S.isKid ? false : !!S.form.shared,
    date: S.form.date, note: S.form.note || '', recurring: !!S.form.recurring,
  };
  if (!payload.account_id) { toast('请选择账户', 'error'); return; }
  if (!payload.date) { toast('请选择日期', 'error'); return; }
  const btn = $c('#txForm button[type=submit]');
  if (btn.disabled) return;
  const page = App.navigation;
  setBtnLoading(btn, true);
  const quickSave=$c('.entry-footer button');
  setBtnLoading(quickSave,true);
  try {
    await API.post('/api/transactions', payload);
    if (App.navigation!==page || !btn.isConnected) return;
    toast(`${payload.type} ${nativeAmount(amount*100,payload.account_id)} 已记入 ${monthLabel(payload.date.slice(0,7))}`);
    S.form.amount = ''; S.form.note = ''; S.form.recurring = false;
    const amtEl = $c('#txAmount'); if (amtEl) amtEl.value = '';
    const noteEl = $c('#txNote'); if (noteEl) noteEl.value = '';
    await afterEntry(payload.date);
  } catch (err) {
    toast(err.message || '保存失败', 'error');
  } finally {
    setBtnLoading(btn, false);
    setBtnLoading(quickSave,false);
  }
}

function bindManual() {
  const form = $c('#txForm'); if (!form) return;
  const amountInput = $c('#txAmount');
  amountInput?.addEventListener('input', () => { S.form.amount = amountInput.value; });
  form.addEventListener('submit', submitManual);
  form.addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') submitManual(e); });
  $$c('#txType .chip').forEach(b => b.addEventListener('click', () => {
    S.form.type = b.dataset.type;
    if (S.form.type === '收入' || S.form.type === '报销') { S.form.category1 = ''; S.form.category2 = ''; }
    else if (S.form.type === '支出' || S.form.type === '借还') { if (!catListFor(App.state.meta, S.form.type).some(c => c.name === S.form.category1)) { S.form.category1 = ''; S.form.category2 = ''; } }
    if (S.form.type === '转账') { S.form.category1 = '转账'; S.form.category2 = ''; }
    fillFormFromState();
  }));
  $$c('#quickAmounts .chip').forEach(b => b.addEventListener('click', () => {
    amountInput.value = b.dataset.amt; S.form.amount = b.dataset.amt; amountInput.focus();
  }));
  $c('#catManageBtn')?.addEventListener('click', () => openCategoryManager({
    onChange: async () => {
      await App.loadMeta();
      renderCats();
      renderOverview();
      if (S.mode === 'chat') renderChat();
      if (S.mode === 'bill') renderBill();
    },
  }));
  $c('#ldQuick')?.addEventListener('click', e => {
    const b = e.target.closest('[data-quick]'); if (!b) return;
    let [amt, c1, c2, note] = b.dataset.quick.split(',');
    const qcats = catListFor(App.state.meta, '支出');
    const qcat = qcats.find(c => c.name === c1) || qcats[0];
    if (qcat) { c1 = qcat.name; if (!(qcat.subs || []).includes(c2)) c2 = qcat.subs?.[0] || ''; }
    S.form.type = '支出'; S.form.category1 = c1; S.form.category2 = c2; S.form.note = note; S.form.amount = amt;
    fillFormFromState();
    const amtEl = $c('#txAmount'); if (amtEl) amtEl.value = amt;
    const noteEl = $c('#txNote'); if (noteEl) noteEl.value = note;
  });
  $c('#catRoots')?.addEventListener('click', e => {
    const b = e.target.closest('[data-cat]'); if (!b) return;
    S.form.category1 = b.dataset.cat; S.form.category2 = '';
    renderCats();
  });
  $c('#catSubs')?.addEventListener('click', e => {
    const b = e.target.closest('[data-sub]'); if (!b) return;
    S.form.category2 = b.dataset.sub; renderCats();
  });
  $c('#txAccount')?.addEventListener('change', e => {
    S.form.accountId = Number(e.target.value);
    updateCurrency();
    const toSel = $c('#txToAccount');
    if (toSel) {
      if (S.form.toAccountId === S.form.accountId) S.form.toAccountId = S.accounts.find(a => a.id !== S.form.accountId)?.id || null;
      toSel.innerHTML = accountOptions(S.form.toAccountId, S.form.accountId);
      toSel.value = String(S.form.toAccountId);
    }
  });
  $c('#txToAccount')?.addEventListener('change', e => { S.form.toAccountId = Number(e.target.value); });
  $c('#txMember')?.addEventListener('change', e => { S.form.memberId = Number(e.target.value); updateDetails(); });
  $c('#txDate')?.addEventListener('change', e => { S.form.date = e.target.value; });
  $c('#txNote')?.addEventListener('input', e => { S.form.note = e.target.value; });
  $c('#txShared')?.addEventListener('click', e => {
    const b = e.target.closest('[data-shared]'); if (!b) return;
    S.form.shared = b.dataset.shared === '1';
    updateDetails();
    $$c('#txShared .chip').forEach(x => x.classList.toggle('on', x === b));
  });
}

/* ---------------- chat mode ---------------- */

function draftHtml() {
  const d = S.chatDraft; if (!d) return '';
  const isTransfer = d.type === '转账';
  const cats = catListFor(App.state.meta, d.type);
  let c1 = isTransfer ? '转账' : d.category1;
  let c2 = isTransfer ? '' : d.category2;
  let current = cats.find(c => c.name === c1);
  if (!isTransfer && cats.length) {
    if (!current) { current = cats[0]; c1 = current.name; d.category1 = c1; }
    if (!(current.subs || []).includes(c2)) { c2 = current.subs?.[0] || ''; d.category2 = c2; }
  }
  const subs = current ? (current.subs || []) : [];
  const memberOpts = (S.isKid ? S.members.filter(m => m.id === App.state.user.id) : S.members)
    .map(m => `<option value="${m.id}" ${Number(d.member_id) === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('');
  const typeOpts = (App.state.meta.transaction_types || []).map(t => `<option value="${esc(t.key)}" ${t.key === d.type ? 'selected' : ''}>${esc(t.label)}</option>`).join('');
  return `<div class="ai-card">
    <div class="ai-card-head"><span>识别到一笔流水，确认后入账</span><span class="badge gold">待确认</span></div>
    <div class="ai-rows">
      <div class="ai-row">
        <select class="select" data-df="type">${typeOpts}</select>
        <input class="input amt" data-df="amount" inputmode="decimal" value="${Number(d.amount || 0).toFixed(2)}" aria-label="金额" />
      </div>
      ${isTransfer ? `<div class="ai-row"><label>转入账户</label><select class="select" data-df="to_account_id"><option value="">请选择</option>${accountOptions(d.to_account_id,d.account_id)}</select></div>` : `
      <div class="ai-row">
        <select class="select" data-df="category1">${cats.map(c => `<option value="${esc(c.name)}" ${c.name === c1 ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
        <select class="select" data-df="category2">${subs.map(s => `<option value="${esc(s)}" ${s === c2 ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
      </div>`}
      <div class="ai-row">
        <select class="select" data-df="account_id">${accountOptions(d.account_id)}</select>
        <select class="select" data-df="member_id" ${S.isKid ? 'disabled' : ''}>${memberOpts}</select>
      </div>
      <div class="ai-row">
        <input class="input" type="date" data-df="date" value="${esc(d.date || App.state.today)}" max="${App.state.today}" />
        <select class="select" data-df="shared" ${S.isKid ? 'disabled' : ''}><option value="1" ${d.shared ? 'selected' : ''}>家庭共同</option><option value="0" ${!d.shared ? 'selected' : ''}>个人承担</option></select>
      </div>
      <div class="ai-row"><input class="input" type="text" data-df="note" maxlength="60" placeholder="备注" value="${esc(d.note || '')}" /></div>
    </div>
    <div class="ai-card-foot"><span class="hint">AI 只做解析与建议，入账前由你确认</span><button class="btn sm ghost" data-draft-cancel>取消</button><button class="btn sm primary" data-draft-save>确认入账</button></div>
  </div>`;
}

function renderChat() {
  const box = $c('#ldChat'); if (!box) return;
  const msgs = [];
  if (!S.chat.length) {
    S.chat.push({ role: 'ai', kind: 'text', text: '直接说一句，比如「昨天中午外卖 32 块」「本月餐饮花了多少」。我会先解析成待确认卡片，再由你确认入账；也可以直接问本月收支。' });
  }
  S.chat.forEach(m => {
    if (m.role === 'user') msgs.push(`<div class="msg user"><span>${esc(m.text)}</span></div>`);
    else if (m.kind === 'draft') msgs.push(`<div class="msg ai"><span class="ai-mark">合</span>${draftHtml()}</div>`);
    else if (m.kind === 'answer') {
      const a = m.answer;
      msgs.push(`<div class="msg ai"><span class="ai-mark">合</span><div class="answer-card"><div class="a-title">${esc(a.title)}</div><div class="a-val money">${money(a.value_cents, { decimals: 2 })}</div><div class="a-sub">${esc(a.sub)}</div>${(a.lines || []).length ? `<div class="a-lines">${a.lines.map(l => `<div><span>${esc(l.label)}</span><span class="money">${money(l.value_cents, { decimals: 0 })}</span></div>`).join('')}</div>` : ''}</div></div>`);
    } else if (m.kind === 'saved') msgs.push(`<div class="msg ai"><span class="ai-mark">合</span><span>${esc(m.text)}</span></div>`);
    else msgs.push(`<div class="msg ai"><span class="ai-mark">合</span><span>${esc(m.text)}</span></div>`);
  });
  box.innerHTML = `<div class="chat-box" id="chatBox">${msgs.join('')}</div>
    <div class="chips" style="margin-top:8px" id="chatQuick">
      <button class="chip" data-prompt="昨天中午外卖 32 块">昨天中午外卖 32 块</button>
      <button class="chip" data-prompt="今天打车 46 元">今天打车 46 元</button>
      <button class="chip" data-prompt="本月餐饮花了多少">本月餐饮花了多少</button>
      <button class="chip" data-prompt="这个月谁花得最多">这个月谁花得最多</button>
    </div>
    <div class="chat-input"><input class="input" id="chatInput" type="text" placeholder="试试：昨天买菜 86 元 / 本月收入多少" maxlength="120" /><button class="btn primary" id="chatSend">发送</button></div>`;
  const chatBox = $c('#chatBox', box); if (chatBox) chatBox.scrollTop = chatBox.scrollHeight;
  $c('#chatSend', box)?.addEventListener('click', () => sendChat($c('#chatInput', box).value));
  $c('#chatInput', box)?.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); sendChat(e.target.value); } });
  $$c('#chatQuick .chip', box).forEach(b => b.addEventListener('click', () => sendChat(b.dataset.prompt)));
  $c('#chatInput',box)?.focus({preventScroll:true});
  bindDraftEvents(box);
}

function bindDraftEvents(box) {
  if (!S.chatDraft) return;
  $$c('[data-df]', box).forEach(el => {
    const ev = el.tagName === 'SELECT' || el.type === 'date' ? 'change' : 'input';
    el.addEventListener(ev, () => {
      const key = el.dataset.df;
      let val = el.value;
      if (key === 'amount') val = Number(val);
      else if (['account_id','member_id','to_account_id'].includes(key)) val = Number(val);
      else if (key === 'shared') val = val === '1';
      S.chatDraft[key] = val;
      if (key === 'account_id' && S.chatDraft.type === '转账') {
        S.chatDraft.to_account_id = null; renderChat();
      } else if (key === 'type') {
        const cats = catListFor(App.state.meta, S.chatDraft.type);
        S.chatDraft.category1 = S.chatDraft.type === '转账' ? '转账' : (cats[0]?.name || '');
        S.chatDraft.category2 = S.chatDraft.type === '转账' ? '' : (cats[0]?.subs[0] || '');
        renderChat();
      } else if (key === 'category1') {
        const cat = catListFor(App.state.meta, S.chatDraft.type).find(c => c.name === S.chatDraft.category1);
        S.chatDraft.category2 = cat?.subs[0] || '';
        renderChat();
      }
    });
  });
  $c('[data-draft-cancel]', box)?.addEventListener('click', () => {
    S.chatDraft = null; S.chat = S.chat.filter(m => m.kind !== 'draft');
    S.chat.push({ role: 'ai', kind: 'text', text: '好的，已取消这笔，不会入账。' }); renderChat();
  });
  $c('[data-draft-save]', box)?.addEventListener('click', saveChatDraft);
}

async function sendChat(raw) {
  const text = String(raw || '').trim(); if (!text) return;
  const input = $c('#chatInput'); if (input) input.value = '';
  const panel = $c('#ldChat');
  S.chat.push({ role: 'user', text });
  renderChat();
  const isQuery = /多少|谁花|谁最|结余|收入|支出|花了|花费/.test(text) && !/[0-9０-９]/.test(text);
  try {
    if (isQuery) {
      const res = await API.post('/api/ledger/query', { text });
      if (!panel.isConnected) return;
      S.chat.push({ role: 'ai', kind: 'answer', answer: res.answer });
    } else {
      const res = await API.post('/api/ledger/parse', { text });
      if (!panel.isConnected) return;
      S.chatDraft = res.draft;
      S.chat = S.chat.filter(m => m.kind !== 'draft');
      S.chat.push({ role: 'ai', kind: 'draft' });
    }
  } catch (err) {
    S.chat.push({ role: 'ai', kind: 'text', text: `没解析成功：${err.message || '请换一种说法再试'}` });
  }
  renderChat();
}

async function saveChatDraft() {
  const d = S.chatDraft; if (!d) return;
  if (!d.amount || Number(d.amount) <= 0) { toast('金额需大于 0', 'error'); return; }
  const payload = {
    type: d.type, amount: Number(d.amount), category1: d.category1 || '其他支出', category2: d.category2 || '',
    account_id: Number(d.account_id), member_id: S.isKid ? App.state.user.id : Number(d.member_id),
    to_account_id: d.type==='转账'?d.to_account_id:null,
    shared: S.isKid ? false : !!d.shared, date: d.date, note: (d.note || '').slice(0, 60), recurring: false,
  };
  if (!payload.account_id) { toast('请选择账户', 'error'); return; }
  const btn = $c('[data-draft-save]'); setBtnLoading(btn, true);
  try {
    await API.post('/api/transactions', payload);
    if (!btn.isConnected) return;
    S.chatDraft = null;
    S.chat = S.chat.filter(m => m.kind !== 'draft');
    S.chat.push({ role: 'ai', kind: 'saved', text: `已入账：${payload.type} ${nativeAmount(Math.round(payload.amount*100),payload.account_id)} · ${payload.category1}${payload.category2 ? ' / ' + payload.category2 : ''}。` });
    renderChat();
    toast('流水已保存');
    await afterEntry(payload.date);
  } catch (err) {
    toast(err.message || '入账失败', 'error');
  } finally { setBtnLoading(btn, false); }
}

/* ---------------- bill mode ---------------- */

function renderBill() {
  const box = $c('#ldBill'); if (!box) return;
  if (S.billSaved) {
    box.innerHTML = `<div class="ai-card"><div class="ai-card-head">已批量入账</div>${S.billSaved.count} 笔 · 合计 ${nativeAmount(S.billSaved.total,S.billSaved.account)}<div class="ai-card-foot"><button class="btn sm primary" id="billAgain">再记一组</button></div></div>`;
    $c('#billAgain', box)?.addEventListener('click', () => { S.billSaved = null; S.bill = null; renderBill(); });
    return;
  }
  if (!S.bill) {
    box.innerHTML = `<div class="ai-card" style="text-align:center;padding:22px 14px">
      <div class="empty-ico" style="margin:0 auto 10px;width:42px;height:42px;border-radius:13px;display:grid;place-items:center;background:var(--paper-3);color:var(--muted)">${icon('receipt')}</div>
      <b>一次记录多笔支出</b>
      <p class="card-sub">共用一个账户与付款人，提交前可逐项修改。</p>
      <button class="btn primary" id="blankBill">开始录入</button>
      <button class="btn ghost" id="loadBillBtn">载入示例小票</button>
    </div>`;
    $c('#loadBillBtn', box)?.addEventListener('click', loadSampleBill);
    $c('#blankBill',box).onclick=()=>{
      S.bill={merchant:'批量支出',date:App.state.today};
      S.billItems=[{amount:0,note:'',category1:'其他支出',category2:'其他'}];renderBill();
    };
    return;
  }
  const total = S.billItems.reduce((s, it) => s + (Number(it.amount) * 100 || 0), 0);
  box.innerHTML = `<div class="bill-card">
    <div class="bill-head"><b>${esc(S.bill.merchant)}</b>${S.bill.notice?'<span class="badge gold">示例 · 提交会写入账本</span>':''}<input class="input" id="billDate" aria-label="入账日期" type="date" value="${esc(S.bill.date)}" max="${App.state.today}"></div>
    <div class="ai-rows" id="billRows">
      ${S.billItems.map((it, i) => `<div class="bill-row" data-bi="${i}">
        <input class="input" data-bf="note" value="${esc(it.note)}" placeholder="商户 / 备注" />
        <input class="input amt" aria-label="第 ${i+1} 笔金额" data-bf="amount" inputmode="decimal" placeholder="金额" value="${it.amount?esc(it.amount):''}" />
        <button class="icon-btn sm" data-bill-remove="${i}" aria-label="删除该笔">${icon('close')}</button>
        <select class="select" data-bf="category" aria-label="第 ${i+1} 笔分类">${App.state.meta.expense_cats.map(c=>`<optgroup label="${esc(c.name)}">${c.subs.map(s=>`<option value="${esc(c.name)}|${esc(s)}" ${it.category1===c.name && it.category2===s?'selected':''}>${esc(c.name)} · ${esc(s)}</option>`).join('')}</optgroup>`).join('')}</select>
      </div>`).join('')}
    </div>
    <div class="two" style="margin-top:8px">
      <div class="field"><label>入账账户</label><select class="select" id="billAccount">${accountOptions(S.accounts[0]?.id)}</select></div>
      <div class="field"><label>归属成员</label><select class="select" id="billMember">${(S.isKid ? S.members.filter(m => m.id === App.state.user.id) : S.members).map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select></div>
    </div>
    <div class="bill-foot"><div class="bill-total">共 ${S.billItems.length} 笔 · 合计<b>${nativeAmount(total,S.bill.account??S.accounts[0]?.id)}</b></div><div class="chips"><button class="btn sm ghost" id="billAddRow">+ 加一笔</button><button class="btn sm primary" id="billSave">全部入账</button></div></div>
  </div>`;
  const rows = $c('#billRows', box);
  for (const [id,key,initial] of [['billDate','date',App.state.today],['billMember','member',App.state.user.id],['billAccount','account',S.accounts[0]?.id]]) {
    const el=$c('#'+id,box); el.value=S.bill[key]??initial;
    el.onchange=()=>{S.bill[key]=el.value; if(key==='account') renderBill();};
  }
  rows?.addEventListener('input', e => {
    const row = e.target.closest('[data-bi]'); if (!row) return;
    const i = Number(row.dataset.bi); const f = e.target.dataset.bf; if (!f) return;
    if (f === 'category') [S.billItems[i].category1,S.billItems[i].category2]=e.target.value.split('|');
    else if (f === 'amount') S.billItems[i].amount = e.target.value;
    else S.billItems[i][f] = e.target.value;
    const t = S.billItems.reduce((s, it) => s + (Number(it.amount) * 100 || 0), 0);
    $c('.bill-total b',box).textContent=nativeAmount(t,$c('#billAccount',box).value);
  });
  rows?.addEventListener('click', e => {
    const b = e.target.closest('[data-bill-remove]'); if (!b) return;
    S.billItems.splice(Number(b.dataset.billRemove), 1); renderBill();
  });
  $c('#billAddRow', box)?.addEventListener('click', () => { S.billItems.push({ note: '', amount: 0, category1: '其他支出', category2: '其他', type: '支出' }); renderBill(); });
  $c('#billSave', box)?.addEventListener('click', async () => {
    if (!S.billItems.length) { toast('至少保留一笔', 'error'); return; }
    if (S.billItems.some(it => !(Number(it.amount) > 0))) { toast('每笔金额都需大于 0', 'error'); return; }
    const account_id = Number($c('#billAccount', box).value); const member_id = Number($c('#billMember', box).value);
    const btn = $c('#billSave', box); setBtnLoading(btn, true);
    const date = S.bill.date;
    if (!date || date>App.state.today || !account_id) { setBtnLoading(btn,false); toast('请检查日期和账户','error'); return; }
    try {
      const items=S.billItems.map(it=>({
          type: '支出', amount: Number(it.amount), category1: it.category1 || '其他支出', category2: it.category2 || '其他',
          account_id, member_id: S.isKid ? App.state.user.id : member_id, shared: !S.isKid, date: S.bill.date || App.state.today,
          note: (it.note || '').slice(0, 60), recurring: false,
        }));
      const {count,total_cents}=await API.post('/api/transactions/batch',items);
      if (!btn.isConnected) return;
      S.billSaved = { count, total: total_cents, account:account_id };
      renderBill();
      toast(`已批量入账 ${count} 笔，合计 ${nativeAmount(total_cents,account_id)}`);
      await afterEntry(date);
    } catch (err) { toast(err.network?'连接中断，请先核对流水再重试':err.message,'error'); }
    finally { setBtnLoading(btn, false); }
  });
}

async function loadSampleBill() {
  const btn = $c('#loadBillBtn'); setBtnLoading(btn, true);
  try {
    const data = await API.get('/api/ledger/sample-bill');
    if (!btn.isConnected) return;
    S.bill = data;
    S.billItems = (data.items || []).map(it => ({ ...it, account_id: S.accounts[0]?.id || null }));
    S.billSaved = null;
    renderBill();
  } catch (err) { toast(err.message || '示例小票加载失败', 'error'); }
  finally { setBtnLoading(btn, false); }
}

/* ---------------- edit modal ---------------- */

function openTxModal(t) {
  if (t.editable === false) return openModal({title:'流水详情',subtitle:'这笔流水仅可查看',body:`<div class="statement">${[['金额',nativeAmount(t.amount_cents,t.account_id)],['日期',t.date],['类型',t.type],['分类',t.category2||t.category1],['成员',t.member_name],['账户',t.account_name],['备注',t.note]].map(([k,v])=>`<p>${k}<b>${esc(v)}</b></p>`).join('')}</div>`});
  const isTransfer = t.type === '转账';
  const types = (App.state.meta.transaction_types || []).map(x => `<option value="${esc(x.key)}" ${x.key === t.type ? 'selected' : ''}>${esc(x.label)}</option>`).join('');
  const memberOpts = (S.isKid ? S.members.filter(m => m.id === App.state.user.id) : S.members).map(m => `<option value="${m.id}" ${m.id === t.member_id ? 'selected' : ''}>${esc(m.name)}</option>`).join('');
  const accOpts = accountOptions(t.account_id);
  const toOpts = accountOptions(t.to_account_id,t.account_id);
  const modal = openModal({
    title: '编辑流水',
    subtitle: `${esc(t.member_name)} · ${esc(t.account_name)} · ${esc(t.date)}`,
    body: `<form class="form" id="editTxForm">
      <div class="two"><div class="field"><label>类型</label><select class="select" name="type">${types}</select></div><div class="field"><label>金额</label><input class="input" name="amount" inputmode="decimal" value="${(t.amount_cents / 100).toFixed(2)}" /></div></div>
      <div class="two" id="editCatRow" ${isTransfer ? 'hidden' : ''}><div class="field"><label>一级分类（大类）</label><select class="select" name="category1"></select></div><div class="field"><label>二级分类（子类）</label><select class="select" name="category2"></select></div></div>
      <div class="two"><div class="field"><label>账户</label><select class="select" name="account_id">${accOpts}</select></div><div class="field" id="editToField" ${isTransfer ? '' : 'hidden'}><label>转入账户</label><select class="select" name="to_account_id">${toOpts}</select></div></div>
      <div class="two"><div class="field"><label>成员</label><select class="select" name="member_id" ${S.isKid ? 'disabled' : ''}>${memberOpts}</select></div><div class="field"><label>日期</label><input class="input" type="date" name="date" value="${esc(t.date)}" max="${App.state.today}" /></div></div>
      <div class="two"><div class="field"><label>归属</label><select class="select" name="shared" ${S.isKid ? 'disabled' : ''}><option value="1" ${t.shared ? 'selected' : ''}>家庭共同</option><option value="0" ${!t.shared ? 'selected' : ''}>个人承担</option></select></div><div class="field"><label>周期账</label><select class="select" name="recurring"><option value="0" ${!t.recurring ? 'selected' : ''}>否</option><option value="1" ${t.recurring ? 'selected' : ''}>是，每月重复</option></select></div></div>
      <div class="field"><label>备注</label><input class="input" name="note" maxlength="60" value="${esc(t.note || '')}" /></div>
    </form>`,
    footer: `<button class="btn danger" data-del>${icon('trash')} 删除</button><span class="grow"></span><button class="btn" data-close>取消</button><button class="btn primary" data-save>保存修改</button>`,
    onMount(root, api) {
      const form = $c('#editTxForm', root);
      let editCats = catListFor(App.state.meta, form.type.value);
      const syncEditSubs = (prefer) => {
        const cat = editCats.find(c => c.name === form.category1.value) || editCats[0];
        const subs = cat ? (cat.subs || []) : [];
        form.category2.innerHTML = subs.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
        if (prefer && subs.includes(prefer)) form.category2.value = prefer;
      };
      const fillEditCats = (prefer1, prefer2) => {
        editCats = catListFor(App.state.meta, form.type.value);
        form.category1.innerHTML = editCats.map(c => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join('');
        if (editCats.some(c => c.name === prefer1)) form.category1.value = prefer1;
        else if (editCats.length) form.category1.value = editCats[0].name;
        syncEditSubs(prefer2);
      };
      if (!isTransfer) fillEditCats(t.category1, t.category2);
      form.category1.addEventListener('change', () => syncEditSubs());
      form.account_id.onchange=()=>{
        form.to_account_id.innerHTML=accountOptions(+form.to_account_id.value,+form.account_id.value);
      };
      form.type.addEventListener('change', () => {
        const isT = form.type.value === '转账';
        $c('#editCatRow', root).hidden = isT;
        $c('#editToField', root).hidden = !isT;
        if (!isT) fillEditCats(form.category1.value, form.category2.value);
      });
      $c('[data-save]', root).addEventListener('click', async () => {
        const amount = Number(form.amount.value);
        if (!Number.isFinite(amount) || amount <= 0) { toast('金额需大于 0', 'error'); return; }
        const type = form.type.value;
        if (type === '转账' && !form.to_account_id.value) { toast('请选择转入账户', 'error'); return; }
        const payload = {
          type, amount, category1: type === '转账' ? '转账' : form.category1.value.trim(), category2: type === '转账' ? '' : form.category2.value.trim(),
          account_id: Number(form.account_id.value), to_account_id: type === '转账' ? Number(form.to_account_id.value) : null,
          member_id: S.isKid ? App.state.user.id : Number(form.member_id.value), shared: S.isKid ? false : form.shared.value === '1',
          date: form.date.value, note: form.note.value.trim(), recurring: form.recurring.value === '1',
        };
        const btn = $c('[data-save]', root); setBtnLoading(btn, true);
        try { await API.patch(`/api/transactions/${t.id}`, payload); toast('流水已更新，汇总已重算'); api.close(true); await refresh(); }
        catch (err) { toast(err.message || '保存失败', 'error'); setBtnLoading(btn, false); }
      });
      $c('[data-del]', root).addEventListener('click', async () => {
        const ok = await confirmDialog({ title: '删除这笔流水？', message: `将删除「${esc(t.category1)}${t.category2 ? ' / ' + esc(t.category2) : ''}」${nativeAmount(t.amount_cents,t.account_id)}，删除后无法恢复，所有汇总会立即重算。`, confirmText: '确认删除', danger: true });
        if (!ok) return;
        try { await API.del(`/api/transactions/${t.id}`); api.close(true); toast('流水已删除'); await refresh(); }
        catch (err) { toast(err.message || '删除失败', 'error'); }
      });
    },
  });
  return modal;
}

/* ---------------- budget modal ---------------- */

async function openBudgetModal() {
  let data;
  try { data = await API.get('/api/budgets'); } catch (err) { toast(err.message, 'error'); return; }
  let cats = App.state.meta.expense_cats || [];
  const storedTotal = (data.total_cents || 0) / 100;
  const loaded = (data.items || []).filter(b => b.amount_cents > 0).map(b => ({
    category1: b.category1, category2: b.category2 || '', amount: String(b.amount_cents / 100),
  }));
  const fmtMoney = v => Number(v || 0).toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const plainNum = v => String(Math.round((Number(v) || 0) * 100) / 100);
  const amtRe = /^\d+(\.\d{1,2})?$/;
  const hasCat = name => cats.some(c => c.name === name);
  const subListOf = name => (cats.find(c => c.name === name)?.subs) || [];
  let draft = loaded.filter(d => hasCat(d.category1) && (!d.category2 || subListOf(d.category1).includes(d.category2)));
  const initialTotal = storedTotal > 0 ? storedTotal : draft.reduce((acc, d) => acc + (Number(d.amount) || 0), 0);

  openModal({
    title: '月度预算',
    subtitle: '与记账分类一致：先选大类，再选子类（或整个大类）分摊预算；预算子项就是记账分类。',
    wide: true,
    body: `
      <div class="budget-total-row">
        <div class="field">
          <label for="budgetTotal">总预算（元）</label>
          <div class="budget-total-line">
            <input class="input" id="budgetTotal" inputmode="decimal" value="${initialTotal ? plainNum(initialTotal) : ''}" placeholder="例如：20000" aria-describedby="budgetMeter" />
            <button type="button" class="btn sm" id="sumBudgetBtn">按子项汇总</button>
          </div>
        </div>
        <div class="budget-meter" id="budgetMeter" aria-live="polite"></div>
      </div>
      <div class="budget-items-head"><b>预算子项</b><span class="card-note" id="budgetSubCount"></span></div>
      <div id="budgetItems" class="budget-items"></div>
      <div class="budget-tools">
        <button type="button" class="btn sm" id="budgetAddRow">${icon('plus')} 添加预算子项</button>
        <button type="button" class="btn sm ghost" id="budgetManageCats">${icon('settings')} 管理分类（大类 / 子类）</button>
      </div>
      <div class="form-hint">子项的大类、子类与记账侧完全一致；点击「管理分类」新增或改名后，记账时也能立即选到。同一大类下不能同时设置「整个大类」和子类预算。</div>`,
    footer: `<span class="foot-note">预算与流水实时联动；达到 85% 会在首页提醒。</span><button class="btn" data-close>取消</button><button class="btn primary" data-save>保存预算</button>`,
    onMount(root, api) {
      const itemsBox = root.querySelector('#budgetItems');
      const totalInput = root.querySelector('#budgetTotal');
      const meter = root.querySelector('#budgetMeter');
      const subCount = root.querySelector('#budgetSubCount');
      const addBtn = root.querySelector('#budgetAddRow');
      const manageBtn = root.querySelector('#budgetManageCats');
      const sumBtn = root.querySelector('#sumBudgetBtn');

      const amountOf = d => { const t = String(d.amount ?? '').trim(); return amtRe.test(t) ? Number(t) : 0; };
      const sumItems = () => draft.reduce((acc, d) => acc + amountOf(d), 0);
      const catOptions = sel => `<option value="">选择大类</option>` + cats.map(c => `<option value="${esc(c.name)}" ${c.name === sel ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
      const subOptions = (c1, sel) => {
        const subs = subListOf(c1);
        return `<option value="" ${!sel ? 'selected' : ''}>整个大类（不细分）</option>` + subs.map(s => `<option value="${esc(s)}" ${s === sel ? 'selected' : ''}>${esc(s)}</option>`).join('');
      };
      const updateMeter = () => {
        const sub = sumItems();
        const raw = totalInput.value.trim();
        const total = raw === '' ? sub : (amtRe.test(raw) ? Number(raw) : NaN);
        subCount.textContent = draft.length ? `${draft.length} 个预算子项 · 合计 ¥${fmtMoney(sub)}` : '暂无预算子项';
        if (!Number.isFinite(total)) {
          meter.className = 'budget-meter bad';
          meter.textContent = '总预算格式不正确，请输入非负数（最多两位小数）';
          return;
        }
        if (sub > total + 0.005) {
          meter.className = 'budget-meter bad';
          meter.textContent = `子项合计 ¥${fmtMoney(sub)}，超出总预算 ¥${fmtMoney(sub - total)}`;
        } else {
          meter.className = `budget-meter${total - sub <= 0.005 && total > 0 ? ' ok' : ''}`;
          meter.textContent = `总预算 ¥${fmtMoney(total)} · 已分配 ¥${fmtMoney(sub)} · 剩余 ¥${fmtMoney(total - sub)}`;
        }
      };
      const renderItems = () => {
        itemsBox.innerHTML = draft.length ? draft.map((d, i) => {
          const c2 = d.category2 && subListOf(d.category1).includes(d.category2) ? d.category2 : '';
          if (d.category2 && !c2) d.category2 = '';
          return `<div class="budget-item bi-pair" data-idx="${i}">
            <div class="bi-cats">
              <select class="select" data-c1="${i}" aria-label="预算子项 ${i + 1} 大类">${catOptions(d.category1)}</select>
              <select class="select" data-c2="${i}" aria-label="预算子项 ${i + 1} 子类">${subOptions(d.category1, c2)}</select>
            </div>
            <div class="bi-input"><span>¥</span><input class="input" inputmode="decimal" data-amt="${i}" value="${esc(d.amount)}" placeholder="0.00" aria-label="预算子项 ${i + 1} 金额" /></div>
            <button type="button" class="icon-btn sm" data-del="${i}" aria-label="删除预算子项 ${i + 1}">${icon('trash')}</button>
          </div>`;
        }).join('') : '<div class="budget-empty">还没有预算子项，点击下方「添加预算子项」，选择大类与子类并填写金额。</div>';
        updateMeter();
      };

      totalInput.addEventListener('input', updateMeter);
      sumBtn.addEventListener('click', () => {
        totalInput.value = plainNum(sumItems());
        updateMeter();
        toast('已按子项合计汇总总预算', 'info', 1800);
      });
      addBtn.addEventListener('click', () => {
        if (!cats.length) { toast('还没有支出分类，请先管理分类', 'error'); return; }
        draft.push({ category1: cats[0].name, category2: '', amount: '' });
        renderItems();
        itemsBox.querySelector(`[data-idx="${draft.length - 1}"] [data-amt]`)?.focus();
      });
      manageBtn.addEventListener('click', () => openCategoryManager({
        onChange: async () => {
          await App.loadMeta();
          cats = App.state.meta.expense_cats || [];
          draft = draft.filter(d => hasCat(d.category1));
          draft.forEach(d => { if (d.category2 && !subListOf(d.category1).includes(d.category2)) d.category2 = ''; });
          renderItems();
        },
      }));
      itemsBox.addEventListener('input', e => {
        const inp = e.target.closest('[data-amt]'); if (!inp) return;
        draft[Number(inp.dataset.amt)].amount = inp.value;
        updateMeter();
      });
      itemsBox.addEventListener('change', e => {
        const c1 = e.target.closest('[data-c1]');
        const c2 = e.target.closest('[data-c2]');
        if (c1) {
          const d = draft[Number(c1.dataset.c1)];
          d.category1 = c1.value; d.category2 = '';
          renderItems();
        } else if (c2) {
          draft[Number(c2.dataset.c2)].category2 = c2.value;
        }
      });
      itemsBox.addEventListener('click', e => {
        const btn = e.target.closest('[data-del]'); if (!btn) return;
        draft.splice(Number(btn.dataset.del), 1);
        renderItems();
      });

      root.querySelector('[data-save]').addEventListener('click', async () => {
        const rawTotal = totalInput.value.trim();
        if (rawTotal && !amtRe.test(rawTotal)) { totalInput.focus(); toast('总预算应为非负数，最多两位小数', 'error'); return; }
        for (let i = 0; i < draft.length; i++) {
          const rawAmt = String(draft[i].amount ?? '').trim();
          if (rawAmt !== '' && !amtRe.test(rawAmt)) { itemsBox.querySelector(`[data-idx="${i}"] [data-amt]`)?.focus(); toast('子项金额应为非负数，最多两位小数', 'error'); return; }
        }
        const active = draft.map((d, i) => ({ d, i, raw: String(d.amount ?? '').trim(), amount: amountOf(d) })).filter(x => x.raw !== '' && x.amount > 0);
        for (const x of active) {
          if (!hasCat(x.d.category1)) { toast('存在已失效的分类，请重新选择大类', 'error'); renderItems(); return; }
          if (x.d.category2 && !subListOf(x.d.category1).includes(x.d.category2)) { toast(`「${x.d.category1}」下不存在该子类，请重新选择`, 'error'); return; }
        }
        const seen = new Set();
        for (const x of active) {
          const pair = `${x.d.category1}\u0001${x.d.category2 || ''}`;
          if (seen.has(pair)) { toast(`预算子项重复：${x.d.category1}${x.d.category2 ? ' / ' + x.d.category2 : ''}`, 'error'); return; }
          seen.add(pair);
        }
        const rootSubs = new Map();
        for (const x of active) {
          const k = x.d.category1;
          if (!rootSubs.has(k)) rootSubs.set(k, new Set());
          rootSubs.get(k).add(x.d.category2 || '');
        }
        for (const [rootName, subsSet] of rootSubs) {
          if (subsSet.has('') && subsSet.size > 1) { toast(`「${rootName}」不能同时设置整个大类预算和子类预算，请保留其中一种`, 'error'); return; }
        }
        const items = active.map(x => ({ category1: x.d.category1, category2: x.d.category2 || '', amount: x.amount }));
        const sub = items.reduce((acc, x) => acc + x.amount, 0);
        const total = rawTotal === '' ? sub : Number(rawTotal);
        if (sub > total + 1e-9) { totalInput.focus(); toast('子项分摊合计不能超过总预算', 'error'); return; }
        const btn = root.querySelector('[data-save]'); setBtnLoading(btn, true);
        try {
          await API.put('/api/budgets', { total: rawTotal === '' ? null : total, items });
          toast('月度预算已保存');
          api.close(true);
          await refresh();
        } catch (err) { toast(err.message || '保存失败', 'error'); setBtnLoading(btn, false); }
      });
      renderItems();
    },
  });
}

/* ---------------- main render ---------------- */

export async function renderLedger(container, intent={}) {
  S.isKid = App.state.role === 'kid';
  ++requestId;
  resetIfNeeded();
  if (intent.month || intent.current || intent.budget) {
    S.month = intent.month || App.state.currentMonth;
    S.filters=clearFilters();
  }
  S.lastFilters={...S.filters};S.limit=12;
  if (!S.month) S.month = App.state.currentMonth;
  if (!S.form.accountId || !S.accounts.length) S.form.memberId = App.state.user.id;
  container.innerHTML = `<div class="page-loading"><i></i><span>正在整理你的账本…</span></div>`;
  const [ledger, accountsRes, family] = await Promise.all([
    API.get(`/api/ledger${qs({ month: S.month, gran: S.gran, member_id: S.filters.memberId, category1: S.filters.category1, shared: S.filters.shared, keyword: S.filters.keyword })}`),
    API.get('/api/accounts'),
    API.get('/api/family'),
  ]);
  if (!container.isConnected) return;
  S.data = ledger;
  S.month = ledger.month || S.month;
  S.accounts = (accountsRes.items || []).filter(a => a.group === 'cash');
  S.members = family.members.filter(m=>m.role!=='advisor');
  if (!S.accounts.some(a => a.id === S.form.accountId)) S.form.accountId = S.accounts[0]?.id || null;
  if (!S.members.some(m => m.id === S.form.memberId)) S.form.memberId = App.state.user.id;
  if (!S.form.date) S.form.date = App.state.today;
  if (!S.form.toAccountId) S.form.toAccountId = S.accounts.find(a => a.id !== S.form.accountId)?.id || null;
  App.setPage('收支账本','原币记账 · 人民币汇总');

  container.innerHTML = entryShell();
  hydrateIcons(container);
  fillFormSelects();
  renderCats();
  bindManual();
  bindModeTabs();
  resetFormIfNew();
  fillFormFromState();
  const pane = container.querySelector('#ledgerPane');
  pane.onclick = e => {
    const b = e.target.closest('[data-pane]'); if(!b)return;
    pane.querySelectorAll('button').forEach(x=>x.classList.toggle('on',x===b));
    $c('#ldListCard').hidden=b.dataset.pane==='stats';
    $c('.ld-bottom').hidden=b.dataset.pane!=='stats';
    $c('#ldOverview').classList.toggle('analysis',b.dataset.pane==='stats');
    if (b.dataset.pane === 'stats') requestAnimationFrame(layoutCalCard);
  };
  const leftCardEl = container.querySelector('.ld-left .card');
  if (leftCardEl) {
    const calRo = new ResizeObserver(() => {
      if (!leftCardEl.isConnected) { calRo.disconnect(); return; }
      layoutCalCard();
    });
    calRo.observe(leftCardEl);
  }
  // 同步表单默认值（不覆盖已有输入）
  const accSel = $c('#txAccount'); if (accSel && S.form.accountId) accSel.value = String(S.form.accountId);
  const memSel = $c('#txMember'); if (memSel && S.form.memberId) memSel.value = String(S.form.memberId);
  const dateSel = $c('#txDate'); if (dateSel && S.form.date) dateSel.value = S.form.date;
  renderMode();
  renderOverview();
  renderList();
  renderTrendCard();
  renderShareCard();
  renderBudgetCard();
  renderCalCard();
  renderChat();
  renderBill();
  if (intent.pane === 'stats') pane.querySelector('[data-pane="stats"]')?.click();
  const selected = ledger.items.find(t=>t.id===intent.entry);
  if (selected) openTxModal(selected);
  if (intent.budget && App.can('manage_budgets')) await openBudgetModal();
}

function resetIfNeeded() {
  // 若切换了家庭/用户，重置表单元信息
  const key = `${App.state.family?.id || ''}:${App.state.user?.id || ''}`;
  if (S.initializedFor !== key) {
    S.initializedFor = key;
    S.month=App.state.currentMonth;S.gran='day';S.mode='manual';S.shareDim='user';S.shareCat='';S.calGran='day';
    resetForm();
    S.filters = { memberId: '', category1: '', shared: '', keyword: '' };
    S.chat = [];
    S.chatDraft = null;
    S.bill = null; S.billItems = []; S.billSaved = null;
  }
}
function resetFormIfNew() {
  if (!S.form.date) S.form.date = App.state.today;
  if (!S.form.accountId) S.form.accountId = S.accounts[0]?.id || null;
  if (!S.form.memberId) S.form.memberId = App.state.user.id;
  if (!S.form.toAccountId) S.form.toAccountId = S.accounts.find(a => a.id !== S.form.accountId)?.id || null;
}

function bindModeTabs() {
  $$c('#ldTabs button').forEach(b => b.addEventListener('click', () => {
    S.mode = b.dataset.mode;
    renderMode();
  }));
}
function renderMode() {
  if (S.quick) $c('.entry-footer').hidden=S.mode!=='manual';
  $c('#ldTabs')?.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.mode === S.mode));
  const manual = $c('#ldManual'), chat = $c('#ldChat'), bill = $c('#ldBill');
  if (manual) manual.hidden = S.mode !== 'manual';
  if (chat) chat.hidden = S.mode !== 'chat';
  if (bill) bill.hidden = S.mode !== 'bill';
  if (S.mode === 'chat') { renderChat(); const i = $c('#chatInput'); if (i) setTimeout(() => i.focus(), 80); }
  if (S.mode === 'bill') renderBill();
}
