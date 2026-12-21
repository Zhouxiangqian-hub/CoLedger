import { API } from '../api.js';
import { App } from '../store.js';
import {
  esc, money, wan, wanNum, icon, ringHTML, legendHTML, sliceBarsHTML, emptyState, openModal, hydrateIcons,
} from '../ui.js?v=20261223';

const SLICE_META = [
  { key: 'member', title: '按成员', sub: '钱名义上归谁' },
  { key: 'currency', title: '按币种', sub: '汇率风险在哪里' },
  { key: 'liquidity', title: '按流动性', sub: '多快能变成现金' },
  { key: 'risk', title: '按风险', sub: '波动来自哪里' },
];

function openDrill(slice, row) {
  const {name, value_cents:total} = row;
  const meta = SLICE_META.find(s => s.key === slice);
  const isHidden = row.private;
  if (isHidden) {
    openModal({
      title: `切片明细 · ${meta.title} · ${name}`,
      subtitle: '隐私保护：这一桶只提供汇总，不提供明细。',
      body: `<div class="insight gold"><span class="mk">↳</span><span>该桶包含其他成员的私密账户。按产品规则，私密账户仅归属人本人可见；即使是户主，也只能看到它计入家庭总资产与对应切片的汇总金额，无法下钻到账户或流水。</span></div>`,
      footer: `<button class="btn primary" data-close>知道了</button>`,
    });
    return;
  }
  const items = row.items;
  const body = `<div class="statement">${items.map(x=>`<p><span>${esc(x.name)}<small class="card-sub"> · ${esc(x.sub)}</small></span><b>${money(x.value_cents)}</b></p>`).join('')}</div>`;
  openModal({
    title: `切片明细 · ${meta.title} · ${name}`,
    subtitle: `${items.length} 个项目 · 合计 ${money(total)}`,
    wide: true, body,
    footer: `<span class="foot-note">金额按当前汇率折算为人民币；私密账户不在明细中。</span><button class="btn primary" data-close>关闭</button>`,
  });
}

export async function renderPivot(container) {
  const data = await API.get('/api/pivot');
  if (!container.isConnected) return;
  const lt = data.lookthrough;
  App.setPage('资产透视', `总资产 ${money(data.total_assets_cents)} · 点击分类查看构成`);

  const slicesHtml = SLICE_META.map((s, i) => {
    const rows = data.slices[s.key] || [];
    return `<div class="pivot-slice fade-up d${i}">
      <div class="ps-head"><b>${s.title}</b><small>${s.sub}</small></div>
      <div class="slice-bars">${rows.map((r,index) => {
        const max = Math.max(...rows.map(x => x.value_cents), 1);
        return `<button type="button" class="slice-bar-row" data-slice="${s.key}" data-name="${esc(r.name)}" data-index="${index}">
          <span class="nm">${esc(r.name)}</span>
          <span class="tr"><i style="width:${Math.max(0, r.value_cents / max * 100).toFixed(1)}%;background:${r.color}"></i></span>
          <b>${money(r.value_cents)}</b>
          <span class="vl money">${r.pct.toFixed(1)}%</span>
        </button>`;
      }).join('')}</div>
      ${rows.length?'':'<p class="card-sub">暂无计入净资产的项目</p>'}
    </div>`;
  }).join('');

  const assetMix = lt.asset_mix || [];
  const industries = lt.industries || [];
  const stocks = lt.top_stocks || [];
  const topInd = industries.slice(0, 3);

  const lookHtml = lt.portfolio_value_cents ? `
    <div class="look-grid">
      <div class="look-col">
        <h4>穿透后资产大类 <small>${lt.fund_count} 只基金 + ${lt.direct_count} 个直接持仓</small></h4>
        <div class="ring-wrap" style="margin-top:2px">
          ${ringHTML(assetMix, '万元 · 穿透后', wanNum(lt.portfolio_value_cents, 1), { size: 'sm' })}
          <div class="legend-list">${legendHTML(assetMix, v => wanNum(v, 1))}</div>
        </div>
        <div class="insight" style="margin-top:12px"><span class="mk">↳</span><span>${assetMix.map(x => `${esc(x.name)} ${x.pct.toFixed(0)}%`).join(' · ')}。穿透后权益占比${assetMix.find(x => x.name === '权益')?.pct > 60 ? '偏高，组合波动主要来自权益市场' : '处于可控区间'}。</span></div>
      </div>
      <div class="look-col">
        <h4>申万行业分布 <small>按穿透后市值 / 组合净值</small></h4>
        ${industries.map(ind => `<div class="hbar-row"><span class="lb">${esc(ind.name)}</span><span class="tr"><i style="width:${Math.min(100, ind.pct / Math.max(industries[0]?.pct || 1, 1) * 100).toFixed(1)}%"></i></span><span class="vl">${ind.pct.toFixed(1)}%</span></div>`).join('')}
        <div class="card-note" style="margin-top:10px;line-height:1.65">前三大行业为 ${topInd.map(x => `${esc(x.name)}（${x.pct.toFixed(1)}%）`).join('、')}；行业集中度越高，单一行业回撤对组合的影响越大。</div>
      </div>
      <div class="look-col">
        <h4>重仓股 Top ${stocks.length} <small>占组合净值</small></h4>
        <div class="table-wrap"><table class="table" style="font-size:12px"><thead><tr><th>#</th><th>股票</th><th class="th-r">占组合</th></tr></thead><tbody>${stocks.map((st, i) => `<tr><td class="card-note">${String(i + 1).padStart(2, '0')}</td><td><b style="font-weight:500">${esc(st.name)}</b></td><td class="r"><span class="n" style="font-size:13px">${st.pct.toFixed(2)}%</span></td></tr>`).join('')}</tbody></table></div>
        <div class="card-note" style="margin-top:8px">直接持股按个股计入；基金按披露的前十大重仓与行业权重穿透。穿透结果仅用于分析，不构成投资建议。</div>
      </div>
    </div>` : emptyState('暂无可穿透持仓', '添加基金或股票持仓后，这里会展示底层资产、行业与重仓股。', 'pivot');

  container.innerHTML = `
    <div class="pivot-hero">${slicesHtml}</div>
    <div class="card fade-up" style="margin-bottom:16px">
      <div class="card-head">
        <div><div class="card-title">投资穿透</div><div class="card-sub">基金构成使用示例权重，覆盖率指匹配到示例的基金市值比例。行情日期 ${esc(lt.as_of || '暂无')}</div></div>
        <div class="chips"><span class="badge green">披露覆盖 ${lt.disclosure_coverage_pct.toFixed(0)}%</span><span class="badge grey">可投资 ${wan(lt.portfolio_value_cents, { decimals: 1 })}</span></div>
      </div>
      ${lookHtml}
      <div class="insight"><span class="mk">↳</span><span>穿透后共覆盖 ${wan(lt.portfolio_value_cents, { decimals: 1 })} 可投资资产：${assetMix.map(x => `${esc(x.name)} ${wan(x.value_cents, { decimals: 1 })}`).join('、')}。${stocks.length ? `第一大重仓股为「${esc(stocks[0].name)}」，占组合净值 ${stocks[0].pct.toFixed(2)}%。` : ''}基金披露存在滞后，银行理财与存款为手动估值口径，请结合最新披露复核。</span></div>
    </div>`;

  hydrateIcons(container);
  container.querySelectorAll('[data-slice]').forEach(btn => btn.addEventListener('click', () => {
    openDrill(btn.dataset.slice, data.slices[btn.dataset.slice][btn.dataset.index]);
  }));
}
