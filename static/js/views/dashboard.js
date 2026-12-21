import { API } from '../api.js';
import { App } from '../store.js';
import { dateFull, dateShort, esc, money, pct, icon, openModal, goalStatusBadge } from '../ui.js?v=20261223';
import { waterfallChart } from '../charts.js?v=20261223';

const colors = {property:'#4C7DFF', investment:'#22C7B8', cash:'#FFB547', other:'#9B8CFF'};
const amount = cents => money(cents, { decimals: cents % 100 ? 2 : 0 });
const link = (text, page) => `<button class="link-btn" data-go="${page}">${text}${icon('chevronRight')}</button>`;

// Draw in CSS pixels so labels stay legible on the phone. Time, not record index, sets x.
function trendPanel(box, data) {
  const plot = box.querySelector('.plot');
  const history = data.trend;
  let range = 'all', lastWidth = 0;
  function draw() {
    const width = plot.clientWidth;
    if (!width) return;
    lastWidth = width;
    const end = Date.parse(data.today);
    const cutoff = new Date(end);
    cutoff.setUTCFullYear(cutoff.getUTCFullYear() - Number(range));
    const series = history.filter(p => range === 'all' || Date.parse(p.date) >= cutoff.getTime());
    box.querySelector('.period').textContent = `${series.length} 次记录 · 按年通胀 ${data.cpi_rate}% 折算`;
    if (series.length < 2) {
      plot.innerHTML = '<p class="empty">这段时间只有一次记录。<br>下次跨日查看概览时，会自动生成趋势。</p>';
      return;
    }
    const start = Date.parse(series[0].date), H = 210, left = 58, right = width - 12;
    const values = series.flatMap(p => [p.net_worth_cents,p.real_cents]);
    const unit = Math.max(...values.map(Math.abs)) >= 1e7 ? 1e6 : 100;
    const step0 = Math.max((Math.max(...values)-Math.min(...values))/4, 1);
    const magnitude = 10 ** Math.floor(Math.log10(step0));
    const step = [1,1.5,2,2.5,3,4,5,6,8,10].map(k => k*magnitude).find(s => s >= step0) || 10*magnitude;
    const low = Math.floor(Math.min(...values)/step)*step;
    const ticks = Math.max(2, Math.ceil((Math.max(...values)-low)/step));
    const y = v => H-32-(v-low)/(ticks*step)*(H-48);
    const xs = series.map(p => left + (Date.parse(p.date)-start)/(end-start)*(right-left));
    const line = field => series.map((p,i) => `${i?'L':'M'}${xs[i]},${y(p[field])}`).join(' ');
    const nominal = line('net_worth_cents');
    const axis = Array.from({length:ticks+1}, (_,i) => {
      const value = low+i*step;
      const text = (value/unit).toLocaleString('zh-CN',{maximumFractionDigits: Math.max(0, Math.ceil(Math.log10(unit/step))+1) });
      return `<path d="M${left} ${y(value)}H${right}" stroke="#e5eaf3" stroke-dasharray="3 4"/><text x="${left-10}" y="${y(value)+4}" text-anchor="end">${text}${unit===1e6?'万':''}</text>`;
    });
    let prev = -100;
    xs.forEach((x,i) => {
      const last = i === xs.length-1;
      if (!last && (x-prev<88 || x>right-90)) return;
      prev = x;
      const date = series[i].date;
      axis.push(`<text x="${x}" text-anchor="${last?'end':i?'middle':'start'}" y="${H-5}">${date.slice(end-start>31536000000?0:5, end-start>31536000000?7:10).replace('-', '/')}</text>`);
    });
    plot.innerHTML = `<svg viewBox="0 0 ${width} ${H}" aria-hidden="true">
      <defs><linearGradient id="sea" x2="0" y2="1"><stop stop-color="#4C7DFF" stop-opacity=".24"/><stop offset="1" stop-color="#4C7DFF" stop-opacity=".01"/></linearGradient></defs>
      ${axis.join('')}<path fill="url(#sea)" d="${nominal}V${H-32}H${left}Z"/>
      <path class="plot-real" fill="none" stroke="#22C7B8" stroke-width="2.2" stroke-dasharray="5 5" d="${line('real_cents')}"/>
      <path class="plot-line" fill="none" stroke="#4C7DFF" stroke-width="3" stroke-linejoin="round" d="${nominal}"/>
      <g id="cursor"><path stroke="#9DB6FF" stroke-dasharray="3 4" d="M0 12V${H-32}"/><circle r="5.5" stroke="white" stroke-width="2.2" fill="#4C7DFF"/></g></svg>
      <input type="range" min="0" max="${xs.length-1}" value="${xs.length-1}" aria-label="逐日查看净资产记录"/><output hidden></output>`;
    const input = plot.querySelector('input'), tip = plot.querySelector('output'), cursor = plot.querySelector('g');
    function inspect(index, show=true) {
      const point = series[index], x = xs[index];
      cursor.setAttribute('transform',`translate(${x} 0)`);
      cursor.querySelector('circle').setAttribute('cy',y(point.net_worth_cents));
      input.value = index;
      const text = `${point.date}\n净资产　${money(point.net_worth_cents)}\n购买力　${money(point.real_cents)}`;
      input.setAttribute('aria-valuetext',text);
      tip.textContent = text;
      tip.hidden = !show;
      tip.style.left = `${Math.max(0,Math.min(width-205,x>width/2?x-208:x+12))}px`;
    }
    function pointAt(event) {
      const x = event.clientX - plot.getBoundingClientRect().left;
      inspect(xs.reduce((best,v,i) => Math.abs(v-x)<Math.abs(xs[best]-x)?i:best,0));
    }
    input.onpointerdown = e => { e.preventDefault(); input.focus({preventScroll:true}); pointAt(e); };
    input.onpointermove = pointAt;
    input.onfocus = input.oninput = () => inspect(+input.value);
    input.onblur = () => inspect(xs.length-1,false);
    input.onpointerleave = e => { if (e.pointerType==='mouse') inspect(xs.length-1,false); };
    inspect(xs.length-1,false);
  }
  box.querySelectorAll('[data-range]').forEach(btn => btn.onclick = () => {
    range = btn.dataset.range;
    box.querySelectorAll('[data-range]').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
    draw();
  });
  const observer = new ResizeObserver(() => {
    if (!plot.isConnected) observer.disconnect();
    else if (lastWidth !== plot.clientWidth) draw();
  });
  observer.observe(plot);
  draw();
}

function breakdown(data) {
  const positive = data.year_start_cents > 0;
  openModal({title:'净资产变动', wide:true, subtitle:`${data.year_start_date} 至 ${data.today} · 图中单位万元`,
    body: `${waterfallChart(data.waterfall)}<div class="statement">${data.waterfall.map(row => `<p>${row.label}<b>${money(row.value_cents,{sign:row.type!=='total'})}</b></p>`).join('')}</div>
    <p class="card-sub">其他变动包括账户调整、持仓估值和未在可见收支中体现的变化，不能直接当作投资收益。</p>
    <div class="insight">「其他变动」是净资产减去可见收支结余后的余额，可能包括资产估值、账户调整、负债变化和不可见私密账户；不等于投资收益。按 ${data.cpi_rate}% 的年通胀假设，购买力变化为 ${pct(data.real_growth_pct)}。</div>`});
}

function composition(data) {
  const groups = [...data.asset_groups].sort((a,b)=>b.value_cents-a.value_cents);
  const total = data.total_assets_cents;
  let sum = 0;
  const arcs = groups.map(g => {
    if (total<=0 || g.value_cents<=0 || groups.some(x => x.value_cents<0)) return '';
    const part = g.value_cents / total * 100, start = sum;
    sum += part;
    return `<circle class="orbit-arc" cx="70" cy="70" r="57" pathLength="100" stroke="${colors[g.key]}" stroke-dasharray="${Math.max(.01,part-.7)} 100" stroke-dashoffset="${-start}"><title>${esc(g.name)} ${g.pct.toFixed(1)}% · ${amount(g.value_cents)}</title></circle>`;
  });
  return `<div class="distribution"><div class="orbit"><svg viewBox="0 0 140 140" fill="none" stroke-width="17" aria-hidden="true"><circle class="orbit-track" cx="70" cy="70" r="57" stroke="#EAF0FB"/>${arcs.join('')}</svg><div>总资产<strong>${Math.abs(total)>=1e6?(total/1e6).toFixed(1)+'万':amount(total)}</strong></div></div>
    <div class="distribution-list">${groups.map(g => `<button data-group="${g.key}"><i style="background:${colors[g.key]}"></i><span>${esc(g.name)}</span><b>${amount(g.value_cents)}</b><small>${g.pct.toFixed(1)}%</small></button>`).join('')}</div></div>`;
}

export async function renderDashboard(container) {
  const data = await API.get('/api/dashboard');
  if (!container.isConnected) return;
  const m = data.month_summary, canRead = App.can('view_ledger');
  const label = data.year_start_date === `${Number(data.today.slice(0,4))-1}-12-31` ? '较年初' : `较 ${data.year_start_date}`;
  App.setPage('财务概览', dateFull(data.today));
  const first = !data.total_assets_cents && !data.total_liabilities_cents && !m.income_cents && !m.expense_cents;
  const budgets = data.budgets || [];
  const barMax = Math.max(1,m.income_cents,m.expense_cents);
  const flow = (name,value) => `<div class="flow"><span>${name}</span><i><u style="width:${100*value/barMax}%"></u></i><b>${amount(value)}</b></div>`;
  container.innerHTML = `<div class="overview">
    <section class="balance"><div class="balance-title">家庭净资产 <span>人民币</span></div>
      <strong class="balance-figure">${money(data.net_worth_cents)}</strong>
      <button id="changeDetails">${data.year_start_date===data.today?'查看计算明细':`${label} <b>${money(data.ytd_delta_cents,{sign:true})}</b> ${data.year_start_cents>0?pct(data.ytd_pct):''}`}${icon('chevronRight')}</button>
      <div class="balance-pair"><button data-go="assets">总资产<b>${amount(data.total_assets_cents)}</b></button><button data-group="liability">总负债<b>${amount(data.total_liabilities_cents)}</b></button></div>
    </section>
    <section class="card cashflow"><div class="card-head"><h2>本月结余</h2>${canRead?link('查看账本','ledger'):''}</div>
      <strong>${amount(m.net_cents)}</strong><div class="saving">${m.income_cents?`储蓄率 ${m.savings_rate_pct}%`:'本月暂无收入'}</div>
      ${flow('收入',m.income_cents)}${flow('支出',m.expense_cents)}
    </section>
    ${first && App.can('manage_accounts')?`<section class="welcome"><b>从账户余额开始</b><span>填入当前余额，之后的每笔收支会自动更新净资产。</span>${link('设置余额','assets')}</section>`:''}
    <section class="card wealth-plot"><div class="card-head"><h2>净资产趋势</h2><div class="ranges">${[['1','1 年'],['3','3 年'],['all','全部']].map(([id,title])=>`<button data-range="${id}" aria-pressed="${id==='all'}">${title}</button>`).join('')}</div></div>
      <div class="plot-key"><span>净资产</span><span>实际购买力</span><small class="period"></small></div><div class="plot"></div></section>
    <section class="card composition"><div class="card-head"><h2>资产分布</h2>${link('多维透视','pivot')}</div>${composition(data)}</section>
    <section class="card activity"><div class="card-head"><h2>${canRead?'最近流水':'本月关注'}</h2>${canRead?link('全部流水','ledger'):''}</div>
      ${canRead ? (data.recent.map(t=>{
        const income = ['收入','报销'].includes(t.type), transfer=t.type==='转账';
        const member = data.members.find(a=>a.id===t.member_id);
        return `<button class="activity-row" data-entry="${t.id}" data-month="${t.date.slice(0,7)}"><i class="${income?'in':''}">${icon(transfer?'refresh':income?'arrowUpRight':'receipt')}</i><span>${esc(t.label||t.type)}<small>${esc(t.category)} · ${esc(member?.name||'历史成员')}</small></span><time>${dateShort(t.date)}</time><b class="${income?'up':''}">${transfer?'':income?'+':'−'}${amount(t.amount_cents)}</b></button>`;
      }).join('')||'<p class="empty">记下第一笔收支后，在这里快速回看。</p>') : data.reminders.map(r=>`<p class="reminder">${esc(r.text)}</p>`).join('')||'暂无提醒'}
    </section>
    <section class="card follow"><div class="card-head"><h2>目标进度</h2>${link('查看规划','plan')}</div>
      ${data.goals.map(g=>`<button data-goal="${g.id}" style="--gc:${g.color || '#4C7DFF'}"><span><i class="goal-dot" style="background:${g.color || '#4C7DFF'}"></i>${esc(g.name)} ${goalStatusBadge(g.status)}</span><b>${g.progress_pct}%</b><progress max="100" value="${g.progress_pct}"></progress></button>`).join('')||'<p class="card-sub">在理财规划中设定目标和每月存入金额。</p>'}
      ${canRead ? `<button class="budget-link" data-go="budget">${icon('wallet')}<span>${budgets.length ? `预算使用最高 · ${esc(budgets[0].category1)} ${budgets[0].pct}%`:'设置分类预算'}</span>${icon('chevronRight')}</button>`:''}
      ${data.reminders.filter(r=>r.kind==='recurring'&&canRead).map(r=>`<p class="card-note">${esc(r.text)}</p>`).join('')}
    </section></div>`;
  const find = s => container.querySelector(s);
  trendPanel(find('.wealth-plot'),data);
  find('#changeDetails').onclick = () => breakdown(data);
  container.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>{
    if (b.dataset.go==='budget') App.go('ledger',{budget:true});
    else App.go(b.dataset.go,{current:true});
  });
  container.querySelectorAll('[data-entry]').forEach(b=>b.onclick=()=>App.go('ledger',{month:b.dataset.month,entry:+b.dataset.entry}));
  container.querySelectorAll('[data-group]').forEach(b=>b.onclick=()=>App.go('assets',{group:b.dataset.group}));
  container.querySelectorAll('[data-goal]').forEach(b=>b.onclick=()=>App.go('plan',{goal:+b.dataset.goal}));
}
