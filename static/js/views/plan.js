import { API } from '../api.js';
import { App } from '../store.js';
import {
  esc, money, wan, wanNum, pct, compact, dateShort, dateFull, icon, ringHTML, emptyState, toast, openModal,
  confirmDialog, hydrateIcons, setBtnLoading, goalStatusBadge, pctPlain,
} from '../ui.js?v=20261232';
import { roseChart } from '../charts.js?v=20261232';

let selectedVariant = null;
let selectedPlanId = null;
let planData = null;
let allocChartMode = 'stack';
let allocChartScope = 'target';

function goalCard(g, canManage) {
  const p = Math.min(100, Number(g.progress_pct || 0));
  const color = g.color || '#4C7DFF';
  let hint = '';
  if (g.status === 'done') hint = '目标已达成。可以保留作为纪念，或新建下一个目标。';
  else if (g.status === 'behind') hint = `按当前月供还差一些：测算每月需存 <b>${money(g.needed_monthly_cents, { decimals: 0 })}</b>，已设 <b>${money(g.monthly_cents, { decimals: 0 })}</b>。可提高月供、延后日期或降低目标。`;
  else hint = `按现有计划每月存 <b>${money(g.monthly_cents, { decimals: 0 })}</b>，预计按期达成。测算已考虑年化 ${Number(g.rate).toFixed(1)}% 的复利。`;
  return `<div class="goal-card" data-goal-id="${g.id}" style="--gc:${color}">
    <div class="gc-top">
      <div class="gc-title">
        <span class="gc-ico" style="background:linear-gradient(135deg, ${color}30, ${color}10);color:${color}">${icon('target')}</span>
        <div><div class="gc-name">${esc(g.name)}</div><div class="gc-date">目标日 ${esc(g.target_date.slice(0, 7))} · 剩余 ${g.months_left} 个月</div></div>
      </div>
      <div class="gc-actions">${goalStatusBadge(g.status)}${canManage ? `<button class="icon-btn sm" data-goal-edit="${g.id}" aria-label="编辑目标">${icon('edit')}</button><button class="icon-btn sm" data-goal-del="${g.id}" aria-label="删除目标">${icon('trash')}</button>` : ''}</div>
    </div>
    <div class="gc-big">${wanNum(g.saved_cents, 1)}<small>万 / 目标 ${wanNum(g.target_cents, 1)} 万</small></div>
    <div class="track gc-track"><i style="width:${p}%;background:${color}"></i></div>
    <div class="gc-meta"><span>进度 <b>${p.toFixed(0)}%</b></span><span>还差 <b>${wan(g.gap_cents, { decimals: 1 })}</b></span><span>已设月供 <b>${money(g.monthly_cents, { decimals: 0 })}</b></span></div>
    <div class="gc-hint">${hint}</div>
  </div>`;
}

const FALLBACK_GOAL_COLORS = ['#4C7DFF', '#22C7B8', '#FFB547', '#9B8CFF', '#FF7A9C', '#38BDF8', '#4ED39A', '#FFD166', '#B79CFF', '#FF8F6B'];

function openGoalModal(goal = null, existingGoals = []) {
  const isEdit = !!goal;
  const palette = (App.state.meta?.goal_colors?.length ? App.state.meta.goal_colors : FALLBACK_GOAL_COLORS);
  const taken = new Set(existingGoals.filter(x => x.id !== goal?.id).map(x => x.color).filter(Boolean));
  const freeColors = palette.filter(c => !taken.has(c));
  const allTaken = freeColors.length === 0;
  const initialColor = goal?.color || freeColors[0] || palette[(existingGoals.length || 0) % palette.length];
  const fields = `
    <div class="field"><label>目标名称</label><input class="input" name="name" maxlength="40" value="${esc(goal?.name || '')}" placeholder="例如：子女教育金 / 换房首付" required /></div>
    <div class="two">
      <div class="field"><label>目标金额（元）</label><input class="input" name="target" inputmode="decimal" value="${goal ? (goal.target_cents / 100).toFixed(2) : ''}" placeholder="1500000" /></div>
      <div class="field"><label>已备金额（元）</label><input class="input" name="saved" inputmode="decimal" value="${goal ? (goal.saved_cents / 100).toFixed(2) : '0'}" placeholder="0" /></div>
    </div>
    <div class="two">
      <div class="field"><label>目标日期</label><input class="input" type="month" name="target_date" value="${goal ? goal.target_date.slice(0, 7) : ''}" /></div>
      <div class="field"><label>计划每月存入（元）</label><input class="input" name="monthly" inputmode="decimal" value="${goal ? (goal.monthly_cents / 100).toFixed(2) : '0'}" placeholder="0" /></div>
    </div>
    <div class="field"><label>预期年化收益率（%）</label><input class="input" name="rate" inputmode="decimal" value="${goal ? Number(goal.rate).toFixed(1) : '4.5'}" placeholder="4.5" /><div class="form-hint">系统会按「已备金额 + 每月存入」复利测算到期能否达成，并给出需要的月供。</div></div>
    <div class="field">
      <label>目标颜色</label>
      <div class="goal-colors" id="goalColors" role="group" aria-label="选择目标颜色">
        ${palette.map(c => {
          const usedByOther = taken.has(c) && c !== initialColor;
          const disabled = usedByOther && !allTaken;
          return `<button type="button" class="goal-color ${c === initialColor ? 'on' : ''} ${usedByOther ? 'taken' : ''}" data-color="${c}" style="--gc:${c}" aria-pressed="${c === initialColor}" ${disabled ? 'disabled' : ''} title="${disabled ? '其他目标正在使用该颜色' : '选择这个颜色'}"></button>`;
        }).join('')}
      </div>
      <input type="hidden" name="color" value="${initialColor}" />
      <div class="form-hint">每个目标使用不同颜色，卡片图标与进度条会随颜色变化；首选主题蓝。</div>
    </div>
    <output id="projection" class="value-preview" aria-live="polite"></output>
    <div class="form-error" id="goalError" hidden></div>`;
  openModal({
    title: isEdit ? '编辑目标' : '新建家庭目标',
    subtitle: '目标是方向：先定金额与日期，再让配置与月供服务于它。',
    body: `<form class="form" id="goalForm">${fields}</form>`,
    footer: `${isEdit ? `<button class="btn danger" id="goalDeleteBtn" type="button">${icon('trash')} 删除</button>` : ''}<span class="grow"></span><button class="btn" data-close type="button">取消</button><button class="btn primary" id="goalSaveBtn" type="button">${isEdit ? '保存修改' : '创建目标'}</button>`,
    onMount(root, api) {
      const err = root.querySelector('#goalError');
      const form = root.querySelector('#goalForm');
      const colorInput = form.querySelector('input[name="color"]');
      root.querySelectorAll('.goal-color').forEach(btn => btn.addEventListener('click', () => {
        if (btn.disabled) return;
        colorInput.value = btn.dataset.color;
        root.querySelectorAll('.goal-color').forEach(x => {
          const on = x === btn;
          x.classList.toggle('on', on);
          x.setAttribute('aria-pressed', String(on));
        });
      }));
      function preview() {
        const fields = form.elements;
        const out = root.querySelector('#projection');
        const [year,month]=fields.target_date.value.split('-').map(Number);
        const [now,mm]=App.state.today.split('-').map(Number);
        const n = Math.max(0,12*(year-now)+month-mm);
        const rate = Number(fields.rate.value)/1200;
        const growth = Math.pow(1+rate,n);
        const factor = rate ? (growth-1)/rate : n;
        const balance = Number(fields.saved.value)*growth;
        const needed = Math.max(0,Number(fields.target.value)-balance);
        const gap = needed - factor * Number(fields.monthly.value);
        if (!fields.target_date.value || !(+fields.target.value>0) || !Number.isFinite(gap) || rate<0 || rate>.025) {
          out.textContent = '填写目标金额和日期，预览每月需要存多少钱。'; return;
        }
        out.textContent = n ? `剩余 ${n} 个月，每月需存 ${money(Math.round(needed/factor*100))}。${gap>0.005?`按计划到期还差 ${money(Math.round(gap*100))}。`:'按计划可达成。'}` : `已到目标月份，尚需 ${money(Math.round(needed*100))}。`;
      }
      form.oninput=preview;
      form.onsubmit=e=>{e.preventDefault();root.querySelector('#goalSaveBtn').click();};
      preview();
      const showErr = msg => { err.hidden = false; err.textContent = msg; };
      root.querySelector('#goalSaveBtn').addEventListener('click', async e => {
        const f = root.querySelector('#goalForm');
        const fd = new FormData(f);
        const name = String(fd.get('name') || '').trim();
        const target = Number(fd.get('target')), saved = Number(fd.get('saved') || 0), monthly = Number(fd.get('monthly') || 0), rate = Number(fd.get('rate') || 0);
        const target_date = String(fd.get('target_date') || '');
        if (!name) return showErr('请输入目标名称');
        if (!target_date) return showErr('请选择目标日期');
        if (!Number.isFinite(target) || target <= 0) return showErr('目标金额需大于 0');
        if (![saved, monthly, rate].every(v => Number.isFinite(v) && v >= 0)) return showErr('已备、月供、收益率需为不小于 0 的数字');
        const payload = { name, target, saved, target_date, monthly, rate, color: String(fd.get('color') || colorInput.value || initialColor) };
        const btn = e.currentTarget; setBtnLoading(btn, true);
        try {
          if (isEdit) await API.patch(`/api/goals/${goal.id}`, payload);
          else await API.post('/api/goals', payload);
          toast(isEdit ? '目标已更新' : `已创建目标「${name}」`);
          api.close(true);
          await App.reloadView();
        } catch (e2) { showErr(e2.message || '保存失败'); setBtnLoading(btn, false); }
      });
      root.querySelector('#goalDeleteBtn')?.addEventListener('click', async () => {
        const ok = await confirmDialog({ title: '删除目标？', message: `将删除目标「${esc(goal.name)}」。这不会影响任何账户或流水，只移除目标与测算。`, confirmText: '确认删除', danger: true });
        if (!ok) return;
        try { await API.del(`/api/goals/${goal.id}`); api.close(true); toast('目标已删除'); await App.reloadView(); }
        catch (e2) { showErr(e2.message || '删除失败'); }
      });
    },
  });
}

const ALLOC_CHART_MODES = [
  { key: 'stack', label: '堆叠条形图' },
  { key: 'donut', label: '环形图' },
  { key: 'rose', label: '南丁格尔玫瑰图' },
  { key: 'compare', label: '对比条形图' },
];

const round1 = v => Math.round((Number(v) || 0) * 10) / 10;
const round2 = v => Math.round((Number(v) || 0) * 100) / 100;

function hexToRgb(hex) {
  let h = String(hex || '').trim().replace('#', '');
  if (h.length === 3) h = h.split('').map(x => x + x).join('');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return [76, 125, 255];
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function mixHex(base, target, amount) {
  const a = hexToRgb(base), b = hexToRgb(target);
  const mix = a.map((v, i) => Math.round(v + (b[i] - v) * amount));
  return '#' + mix.map(v => v.toString(16).padStart(2, '0')).join('');
}

function subclassColor(base, idx) {
  if (!idx) return base || '#4C7DFF';
  const toWhite = idx % 2 === 1;
  const amount = Math.min(0.58, 0.24 + Math.floor((idx - 1) / 2) * 0.14);
  return mixHex(base || '#4C7DFF', toWhite ? '#FFFFFF' : '#173A72', amount);
}

function allocTargetRows(classes) {
  const rows = [];
  (classes || []).forEach(c => {
    const cw = Number(c.target_weight) || 0;
    const subs = (c.subclasses || []).filter(s => Number(s.target_weight) > 0);
    if (subs.length) {
      subs.forEach((s, i) => {
        const w = cw * Number(s.target_weight) / 100;
        if (w <= 0) return;
        rows.push({
          name: `${c.name} · ${s.name}`, parentName: c.name, level: 1,
          color: subclassColor(c.color, i), weight: round2(w),
          target_cents: Math.round((Number(c.target_cents) || 0) * Number(s.target_weight) / 100),
        });
      });
    } else if (cw > 0) {
      rows.push({
        name: c.name, parentName: c.name, level: 0, color: c.color,
        weight: cw, target_cents: Number(c.target_cents) || 0,
      });
    }
  });
  return rows;
}

function allocActualRows(classes) {
  return (classes || []).filter(c => Number(c.actual_weight) > 0).map(c => ({
    name: c.name, color: c.color, weight: Number(c.actual_weight) || 0,
    value_cents: Number(c.actual_cents) || 0,
  }));
}

function stackSegmentsHtml(rows) {
  return rows.map(r => `<i style="width:${Math.max(0, Number(r.weight) || 0).toFixed(2)}%;background:${r.color}" title="${esc(r.name)} ${Number(r.weight).toFixed(1)}%"></i>`).join('');
}

function allocCompareHtml(classes) {
  if (!(classes || []).length) return emptyState('暂无配置数据', '添加资产类别后，这里会显示实际与目标对比。', 'assets');
  return `<div class="alloc-compare">${classes.map(c => {
    const actual = Number(c.actual_weight) || 0;
    const target = Number(c.target_weight) || 0;
    const max = Math.max(actual, target, 1);
    return `<div class="alloc-compare-row">
      <div class="ac-name"><i style="background:${c.color}"></i><span title="${esc(c.name)}">${esc(c.name)}</span></div>
      <div class="ac-bars">
        <div class="ac-line"><small>实际</small><div class="ac-track"><i style="width:${(actual / max * 100).toFixed(1)}%;background:${c.color}"></i></div><b>${actual.toFixed(1)}%</b></div>
        <div class="ac-line target"><small>目标</small><div class="ac-track"><i style="width:${(target / max * 100).toFixed(1)}%;background:${subclassColor(c.color, 1)}"></i></div><b>${target.toFixed(1)}%</b></div>
      </div>
    </div>`;
  }).join('')}</div>`;
}

function allocLegendHtml(classes, mode, scope) {
  const showActualOnly = (mode === 'donut' || mode === 'rose') && scope === 'actual';
  if (showActualOnly) {
    const rows = allocActualRows(classes);
    if (!rows.length) return '';
    return `<div class="alloc-legend">${rows.map(r => `<div class="alloc-leg-row"><i style="background:${r.color}"></i><span class="n">${esc(r.name)}</span><span class="v">${r.weight.toFixed(1)}%</span><span class="m money">${wan(r.value_cents, { decimals: 1 })}</span></div>`).join('')}</div>`;
  }
  const out = [];
  (classes || []).forEach(c => {
    const subs = c.subclasses || [];
    out.push(`<div class="alloc-leg-row parent"><i style="background:${c.color}"></i><span class="n">${esc(c.name)}</span><span class="v">目标 ${Number(c.target_weight).toFixed(1)}%</span><span class="m">实际 ${Number(c.actual_weight).toFixed(1)}%</span></div>`);
    if (subs.length) {
      subs.forEach((s, i) => {
        const globalW = Number(c.target_weight) * Number(s.target_weight) / 100;
        out.push(`<div class="alloc-leg-row sub"><i style="background:${subclassColor(c.color, i)}"></i><span class="n">${esc(s.name)}</span><span class="v">${globalW.toFixed(1)}%</span><span class="m">类内 ${Number(s.target_weight).toFixed(0)}%</span></div>`);
      });
    }
  });
  return out.length ? `<div class="alloc-legend">${out.join('')}</div>` : '';
}

function allocVisualHtml(data) {
  const classes = data.classes || [];
  const mode = ALLOC_CHART_MODES.some(m => m.key === allocChartMode) ? allocChartMode : 'stack';
  const scope = allocChartScope === 'actual' ? 'actual' : 'target';
  const targetRows = allocTargetRows(classes);
  const actualRows = allocActualRows(classes);
  const investable = Number(data.investable_cents) || 0;
  let title = '', subtitle = '', body = '';
  if (mode === 'stack') {
    title = '实际 vs 目标配置';
    subtitle = '目标配置按二级子类拆分；实际持仓按一级类别归类';
    const actualExp = Number(data.actual_expected_return) || 0;
    const targetExp = Number(data.target_expected_return) || 0;
    body = `<div class="alloc-stack-view">
      <div class="alloc-bar-row"><div class="ab-head"><span><i class="ab-dot actual"></i>当前实际配置</span><b>预期年化 ${actualExp.toFixed(2)}%</b></div><div class="stack-bars alloc-stack tall">${stackSegmentsHtml(actualRows) || '<i style="width:100%;background:var(--paper-3)"></i>'}</div></div>
      <div class="alloc-bar-row"><div class="ab-head"><span><i class="ab-dot target"></i>目标配置</span><b>预期年化 ${targetExp.toFixed(2)}%</b></div><div class="stack-bars alloc-stack tall">${stackSegmentsHtml(targetRows) || '<i style="width:100%;background:var(--paper-3)"></i>'}</div></div>
    </div>`;
  } else if (mode === 'donut') {
    const rows = (scope === 'target' ? targetRows : actualRows).map(r => ({ ...r, value: r.weight }));
    title = `${scope === 'target' ? '目标配置' : '实际持仓'} · 环形占比`;
    subtitle = scope === 'target' ? '按目标权重展示，含二级子类拆分' : '按实际持仓市值展示一级类别占比';
    body = `<div class="alloc-donut-wrap">${ringHTML(rows, `万元 · ${scope === 'target' ? '目标配置' : '实际持仓'}`, wanNum(investable, 1))}</div>`;
  } else if (mode === 'rose') {
    const rows = (scope === 'target' ? targetRows : actualRows).map(r => ({ ...r, value: r.weight }));
    title = `${scope === 'target' ? '目标配置' : '实际持仓'} · 南丁格尔玫瑰`;
    subtitle = '等角扇区，半径按权重平方根映射，面积近似对应占比';
    body = `<div class="alloc-rose-wrap">${roseChart(rows)}</div>`;
  } else {
    title = '类别 · 实际 vs 目标';
    subtitle = '按一级类别逐项对比，适合观察每一类的偏离';
    body = allocCompareHtml(classes);
  }
  const tabs = ALLOC_CHART_MODES.map(m => `<button type="button" class="alloc-chart-tab ${m.key === mode ? 'on' : ''}" data-alloc-mode="${m.key}" aria-pressed="${m.key === mode}" title="${m.label}">${m.label}</button>`).join('');
  const scopeToggle = (mode === 'donut' || mode === 'rose')
    ? `<div class="alloc-scope-toggle" role="group" aria-label="图表数据范围"><button type="button" class="${scope === 'target' ? 'on' : ''}" data-alloc-scope="target" aria-pressed="${scope === 'target'}">目标配置</button><button type="button" class="${scope === 'actual' ? 'on' : ''}" data-alloc-scope="actual" aria-pressed="${scope === 'actual'}">实际持仓</button></div>`
    : '';
  return `<div class="alloc-visual">
    <div class="alloc-chart-top">
      <div><div class="kpi-label">配置图谱</div><div class="alloc-chart-title">${title}</div><div class="card-note">${subtitle}</div></div>
      <div class="alloc-chart-tools">
        <div class="alloc-chart-tabs" role="group" aria-label="配置图表类型">${tabs}</div>
        ${scopeToggle}
      </div>
    </div>
    <div class="alloc-chart-stage">${body}</div>
    ${allocLegendHtml(classes, mode, scope)}
  </div>`;
}

function bindAllocationCharts(container, data) {
  const rerender = () => {
    const visual = container.querySelector('.alloc-visual');
    if (!visual) return;
    visual.outerHTML = allocVisualHtml(data);
    bindAllocationCharts(container, data);
  };
  container.querySelectorAll('[data-alloc-mode]').forEach(btn => btn.addEventListener('click', () => {
    allocChartMode = btn.dataset.allocMode;
    rerender();
  }));
  container.querySelectorAll('[data-alloc-scope]').forEach(btn => btn.addEventListener('click', () => {
    allocChartScope = btn.dataset.allocScope;
    rerender();
  }));
}

function allocationHtml(data) {
  const classes = data.classes || [];
  const canEdit = App.can('manage_classes');
  const rows = classes.map(c => {
    const diff = c.target_weight - c.actual_weight;
    const subs = c.subclasses || [];
    const subChips = subs.length
      ? `<div class="alloc-subchips">${subs.map((s, i) => `<span title="${esc(c.name)} · 类内 ${Number(s.target_weight).toFixed(0)}% · 全局 ${(Number(c.target_weight) * Number(s.target_weight) / 100).toFixed(1)}%"><i style="background:${subclassColor(c.color, i)}"></i>${esc(s.name)} ${Number(s.target_weight).toFixed(0)}%</span>`).join('')}</div>`
      : '';
    return `<tr><td><span class="cn"><i style="background:${c.color}"></i>${esc(c.name)}${c.builtin ? '' : ' <span class="badge grey" style="padding:0 5px;font-size:9px">自建</span>'}</span>${subChips}</td><td class="num">${c.actual_weight.toFixed(1)}%</td><td class="num">${c.target_weight.toFixed(1)}%</td><td class="num ${Math.abs(diff) <= 2 ? '' : diff > 0 ? 'delta-pos' : 'delta-neg'}">${diff > 0 ? '+' : ''}${diff.toFixed(1)}%</td><td class="num">${money(c.target_cents, { decimals: 0 })}</td></tr>`;
  }).join('');
  const drift = classes.reduce((m, c) => Math.max(m, Math.abs(c.actual_weight - c.target_weight)), 0);
  return `<div class="alloc-wrap">
    ${allocVisualHtml(data)}
    <div>
      <div class="table-wrap"><table class="alloc-table"><thead><tr><th>配置类别</th><th>实际</th><th>目标</th><th>偏离</th><th>目标金额</th></tr></thead><tbody>${rows}</tbody></table></div>
      ${canEdit ? `<div style="margin-top:10px;display:flex;justify-content:flex-end"><button class="btn sm" id="editConfigBtn">${icon('settings')} 编辑目标配置</button></div>` : ''}
      <div class="card-note" style="margin-top:8px;line-height:1.6">内置四类可改名、改预期收益与目标权重，但不能删除；每个类别下可添加二级子类按类内占比拆分目标。可投资资产 ${wan(data.investable_cents, { decimals: 1 })}，当前最大偏离 <b>${drift.toFixed(1)} 个百分点</b>。</div>
    </div>
  </div>`;
}

function openConfigModal(classes) {
  let draft = classes.map(c => ({
    ...c,
    target_weight: Number(c.target_weight) || 0,
    expected_return: Number(c.expected_return) || 0,
    subclasses: (c.subclasses || []).map((s, i) => ({
      id: s.id, name: s.name, target_weight: Number(s.target_weight) || 0,
      _tmp: s.id != null ? `s${s.id}` : `ns0${i}`,
    })),
    _deleted: false, isNew: false,
    _orig: { name: c.name, color: c.color, expected_return: Number(c.expected_return) || 0 },
  }));
  const library = App.state.meta.class_library || [];
  let seq = 0;
  const activeDraft = () => draft.filter(d => !d._deleted);
  const body = `
    <div class="card-note" style="margin-bottom:10px;line-height:1.65">修改类别名称、颜色、预期年化与目标权重，目标权重合计必须为 100%。每个类别下可添加二级子类，二级子类按「类内占比」拆分该类别目标，类内合计需为 100%。删除自定义类别时，系统会把它原有的目标权重按比例分给其余类别；若类别下仍有持仓则不能删除。</div>
    <div id="classRows"></div>
    <div style="margin-top:12px;padding-top:11px;border-top:1px dashed var(--line)">
      <div class="kpi-label" style="margin-bottom:7px">新增自定义类别</div>
      <div style="display:grid;grid-template-columns:1fr 1.2fr 78px 78px auto;gap:7px;align-items:center" id="addClassRow">
        <select class="select" id="addClassLib"><option value="">从类别库选择…</option>${library.map(l => `<option value="${esc(l.name)}">${esc(l.name)} · 预期 ${l.expected_return}%</option>`).join('')}<option value="__custom__">自定义类别…</option></select>
        <input class="input" id="addClassName" maxlength="20" placeholder="类别名称，例如：黄金" />
        <input class="input" id="addClassColor" type="color" value="#9B8CFF" style="padding:3px" title="类别颜色" />
        <input class="input" id="addClassExp" inputmode="decimal" value="5.0" title="预期年化 %" placeholder="预期 %" />
        <button class="btn sm" id="addClassBtn" type="button">${icon('plus')} 添加</button>
      </div>
      <div class="form-hint" style="margin-top:6px">预期年化为长期假设，仅用于方案测算与加权收益展示，不代表承诺收益；二级子类将同步用于配置图表与目标拆分展示。</div>
    </div>
    <div class="form-error" id="classError" hidden style="margin-top:10px"></div>`;
  openModal({
    title: '编辑目标配置', subtitle: '让配置服务于目标；类别、二级子类与权重变化会即时反映在规划、透视与 AI 方案里。', xwide: true, body,
    footer: `<div class="foot-note" id="classTotal">目标合计 0%</div><button class="btn" data-close type="button">取消</button><button class="btn primary" id="classSaveBtn" type="button">保存全部修改</button>`,
    onMount(root, api) {
      const rowsBox = root.querySelector('#classRows');
      const err = root.querySelector('#classError');
      const totalEl = root.querySelector('#classTotal');
      const showErr = msg => { err.hidden = false; err.textContent = msg; err.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };
      const clearErr = () => { err.hidden = true; err.textContent = ''; };
      const findDraft = key => draft.find(d => String(d._tmp || d.id) === String(key));
      const findSub = key => {
        for (const d of activeDraft()) {
          const s = (d.subclasses || []).find(x => String(x._tmp || x.id) === String(key));
          if (s) return { sub: s, owner: d };
        }
        return null;
      };
      const subSum = d => (d.subclasses || []).reduce((s, x) => s + (Number(x.target_weight) || 0), 0);
      const updateTotal = () => {
        const total = activeDraft().reduce((s, d) => s + (Number(d.target_weight) || 0), 0);
        totalEl.innerHTML = `目标合计 <b style="color:${Math.abs(total - 100) <= 0.2 ? 'var(--green)' : 'var(--red)'};font-family:var(--serif);font-size:15px">${total.toFixed(1)}%</b>`;
      };
      const updateSubTotal = (block, d) => {
        const el = block?.querySelector('.sub-total b');
        if (!el) return;
        const total = subSum(d);
        el.textContent = `${total.toFixed(1)}%`;
        el.style.color = Math.abs(total - 100) <= 0.2 ? 'var(--green)' : 'var(--red)';
      };
      const renderRows = () => {
        const list = activeDraft();
        rowsBox.innerHTML = `<div class="class-head-row"><span>色</span><span>类别名称</span><span>预期年化 %</span><span>目标权重 %</span><span></span></div>
        ${list.map(d => {
          const key = d._tmp || d.id;
          const subs = d.subclasses || [];
          const subTotal = subSum(d);
          const subHtml = subs.length
            ? `<div class="sub-list">${subs.map((s, si) => {
                const sk = s._tmp || s.id;
                return `<div class="sub-row" data-sub-key="${sk}">
                  <span class="sub-branch" style="background:${subclassColor(d.color, si)}"></span>
                  <input class="input" data-sf="name" value="${esc(s.name || '')}" maxlength="40" placeholder="子类名称，例如：A股" aria-label="二级子类名称" />
                  <div class="sub-weight"><input class="input" data-sf="target_weight" inputmode="decimal" value="${Number(s.target_weight).toFixed(1)}" aria-label="二级子类占比" /><span>%</span></div>
                  <button type="button" class="icon-btn sm" data-sf-del="${sk}" aria-label="删除二级子类">${icon('trash')}</button>
                </div>`;
              }).join('')}</div>
              <div class="sub-total">类内合计 <b style="color:${Math.abs(subTotal - 100) <= 0.2 ? 'var(--green)' : 'var(--red)'}">${subTotal.toFixed(1)}%</b><span>按类内占比拆分「${esc(d.name || '未命名类别')}」的目标权重</span></div>`
            : `<div class="sub-empty">未细分。添加二级子类后，配置图表与目标配置会按类内占比拆分展示。</div>`;
          return `<div class="class-block" data-class-block="${key}">
            <div class="class-row" data-key="${key}" style="display:grid;grid-template-columns:34px 1.2fr 78px 78px 30px;gap:7px;align-items:center;margin-bottom:6px">
              <input type="color" data-cf="color" value="${esc(d.color || '#4C7DFF')}" style="width:34px;height:34px;border:1px solid var(--line);border-radius:8px;padding:2px;background:#fff" title="类别颜色" />
              <div><input class="input" data-cf="name" value="${esc(d.name)}" maxlength="20" /><div class="card-note" style="margin-top:2px">${d.builtin ? '内置类别 · 可改名不可删除' : d.isNew ? '新增 · 保存后生效' : '自定义类别'}</div></div>
              <input class="input" data-cf="expected_return" inputmode="decimal" value="${Number(d.expected_return).toFixed(1)}" title="预期年化 %" />
              <input class="input" data-cf="target_weight" inputmode="decimal" value="${Number(d.target_weight).toFixed(1)}" title="目标权重 %" />
              <button type="button" class="icon-btn sm" data-cf-del="${key}" ${d.builtin ? 'disabled title="内置类别可改名、改参数，但不能删除"' : ''} aria-label="删除类别">${icon(d.builtin ? 'lock' : 'trash')}</button>
            </div>
            <div class="sub-panel">
              <div class="sub-panel-head"><span><b>二级子类</b><small>类内占比</small></span><button type="button" class="sub-add-btn" data-sub-add="${key}">${icon('plus')} 添加二级子类</button></div>
              ${subHtml}
            </div>
          </div>`;
        }).join('')}`;
        updateTotal();
      };
      rowsBox.addEventListener('input', e => {
        const subRow = e.target.closest('[data-sub-key]');
        if (subRow) {
          const found = findSub(subRow.dataset.subKey);
          const f = e.target.dataset.sf;
          if (!found || !f) return;
          found.sub[f] = f === 'target_weight' ? Number(e.target.value) : e.target.value;
          updateSubTotal(subRow.closest('.class-block'), found.owner);
          clearErr();
          return;
        }
        const row = e.target.closest('.class-row[data-key]'); if (!row) return;
        const d = findDraft(row.dataset.key); const f = e.target.dataset.cf; if (!d || !f) return;
        if (f === 'target_weight' || f === 'expected_return') d[f] = Number(e.target.value);
        else d[f] = e.target.value;
        if (f === 'target_weight') updateTotal();
        clearErr();
      });
      rowsBox.addEventListener('click', e => {
        const addSubBtn = e.target.closest('[data-sub-add]');
        if (addSubBtn) {
          const d = findDraft(addSubBtn.dataset.subAdd); if (!d) return;
          d.subclasses = d.subclasses || [];
          const n = d.subclasses.length + 1;
          const w = Math.round(100 / n * 10) / 10;
          d.subclasses.forEach(s => { s.target_weight = w; });
          if (d.subclasses.length) {
            const diff = Math.round((100 - w * n) * 10) / 10;
            d.subclasses[0].target_weight = Math.round((d.subclasses[0].target_weight + diff) * 10) / 10;
          }
          const ns = { id: null, _tmp: `ns${Date.now()}${seq++}`, name: '', target_weight: w };
          d.subclasses.push(ns);
          renderRows(); clearErr();
          rowsBox.querySelector(`[data-sub-key="${ns._tmp}"] [data-sf="name"]`)?.focus();
          return;
        }
        const delSubBtn = e.target.closest('[data-sf-del]');
        if (delSubBtn) {
          const found = findSub(delSubBtn.dataset.sfDel); if (!found) return;
          const { sub, owner } = found;
          const idx = owner.subclasses.indexOf(sub);
          if (idx >= 0) owner.subclasses.splice(idx, 1);
          if (owner.subclasses.length) {
            const sum = subSum(owner);
            if (sum > 0) owner.subclasses.forEach(s => { s.target_weight = Math.round((Number(s.target_weight) || 0) / sum * 1000) / 10; });
            else owner.subclasses.forEach(s => { s.target_weight = Math.round(100 / owner.subclasses.length * 10) / 10; });
            const diff = Math.round((100 - subSum(owner)) * 10) / 10;
            if (Math.abs(diff) > 0) owner.subclasses[0].target_weight = Math.round((owner.subclasses[0].target_weight + diff) * 10) / 10;
          }
          renderRows(); clearErr();
          return;
        }
        const b = e.target.closest('[data-cf-del]'); if (!b || b.disabled) return;
        const d = findDraft(b.dataset.cfDel); if (!d) return;
        if (d.builtin) return;
        if ((d.actual_cents || 0) > 0) { showErr(`「${d.name}」下仍有持仓，不能删除。请先在「资产与账户」把相关持仓改到其他类别。`); return; }
        d._deleted = true;
        const active = activeDraft();
        if (active.length) {
          const removedW = Number(d.target_weight) || 0;
          const restSum = active.reduce((s, x) => s + (Number(x.target_weight) || 0), 0);
          if (restSum > 0) active.forEach(x => { x.target_weight = Math.round((Number(x.target_weight) || 0) / restSum * 1000) / 10; });
          else if (removedW > 0) active.forEach(x => { x.target_weight = Math.round(100 / active.length * 10) / 10; });
          const total = active.reduce((s, x) => s + x.target_weight, 0);
          const diff = Math.round((100 - total) * 10) / 10;
          if (Math.abs(diff) > 0) active[0].target_weight = Math.round((active[0].target_weight + diff) * 10) / 10;
        }
        renderRows(); clearErr();
      });
      const libSel = root.querySelector('#addClassLib'), nm = root.querySelector('#addClassName'), col = root.querySelector('#addClassColor'), exp = root.querySelector('#addClassExp');
      libSel.addEventListener('change', () => {
        const item = library.find(l => l.name === libSel.value);
        if (item) { nm.value = item.name; col.value = item.color; exp.value = Number(item.expected_return).toFixed(1); }
        else if (libSel.value === '__custom__') { nm.value = ''; col.value = '#9B8CFF'; exp.value = '5.0'; nm.focus(); }
      });
      root.querySelector('#addClassBtn').addEventListener('click', () => {
        clearErr();
        const name = nm.value.trim();
        if (!name) return showErr('请输入新增类别名称');
        if (activeDraft().some(d => d.name === name)) return showErr(`已存在同名类别「${name}」`);
        const er = Number(exp.value); if (!Number.isFinite(er) || er < 0 || er > 30) return showErr('预期年化需在 0–30% 之间');
        draft.push({ id: null, _tmp: `new${Date.now()}${seq++}`, key: 'custom', name, color: col.value, expected_return: er, target_weight: 0, builtin: false, isNew: true, actual_cents: 0, _deleted: false, subclasses: [] });
        renderRows();
        nm.value = ''; libSel.value = ''; exp.value = '5.0'; col.value = '#9B8CFF';
        nm.focus();
      });
      root.querySelector('#classSaveBtn').addEventListener('click', async e => {
        clearErr();
        // 同步未触发 input 的值
        rowsBox.querySelectorAll('.class-row[data-key]').forEach(row => {
          const d = findDraft(row.dataset.key); if (!d) return;
          row.querySelectorAll('[data-cf]').forEach(inp => {
            const f = inp.dataset.cf;
            if (f === 'target_weight' || f === 'expected_return') d[f] = Number(inp.value);
            else d[f] = inp.value;
          });
        });
        rowsBox.querySelectorAll('[data-sub-key]').forEach(row => {
          const found = findSub(row.dataset.subKey); if (!found) return;
          row.querySelectorAll('[data-sf]').forEach(inp => {
            const f = inp.dataset.sf;
            found.sub[f] = f === 'target_weight' ? Number(inp.value) : inp.value;
          });
        });
        const active = activeDraft();
        if (!active.length) return showErr('至少保留一个配置类别（内置四类不可删除）');
        if (active.some(d => !String(d.name || '').trim())) return showErr('类别名称不能为空');
        const names = active.map(d => d.name.trim());
        if (new Set(names).size !== names.length) return showErr('存在同名类别，请修改后再保存');
        if (active.some(d => !Number.isFinite(Number(d.expected_return)) || Number(d.expected_return) < 0 || Number(d.expected_return) > 30)) return showErr('预期年化需在 0–30% 之间');
        const total = active.reduce((s, d) => s + (Number(d.target_weight) || 0), 0);
        if (Math.abs(total - 100) > 0.2) return showErr(`目标权重合计需为 100%，当前为 ${total.toFixed(1)}%。请调整后再保存。`);
        if (active.some(d => !Number.isFinite(Number(d.target_weight)) || Number(d.target_weight) < 0)) return showErr('目标权重不能为负');
        for (const d of active) {
          const subs = d.subclasses || [];
          if (!subs.length) continue;
          const label = d.name.trim() || '未命名类别';
          if (subs.some(s => !String(s.name || '').trim())) return showErr(`「${label}」存在空的二级子类名称`);
          const subNames = subs.map(s => s.name.trim());
          if (new Set(subNames).size !== subNames.length) return showErr(`「${label}」下存在同名二级子类`);
          if (subs.some(s => !Number.isFinite(Number(s.target_weight)) || Number(s.target_weight) < 0)) return showErr(`「${label}」的二级子类占比不能为负`);
          const st = subs.reduce((s, x) => s + (Number(x.target_weight) || 0), 0);
          if (Math.abs(st - 100) > 0.2) return showErr(`「${label}」的二级子类占比合计需为 100%，当前为 ${st.toFixed(1)}%`);
        }
        const btn = e.currentTarget; setBtnLoading(btn, true);
        try {
          const removed = draft.filter(d => d._deleted && !d.isNew);
          for (const d of removed) { await API.del(`/api/asset-classes/${d.id}`); d._savedDeleted = true; }
          draft = draft.filter(d => !(d._deleted && !d.isNew));
          for (const d of active) {
            if (d.isNew) continue;
            const orig = d._orig || {};
            if (d.name !== orig.name || d.color !== orig.color || Number(d.expected_return) !== Number(orig.expected_return)) {
              const res = await API.patch(`/api/asset-classes/${d.id}`, { name: d.name.trim(), color: d.color, expected_return: Number(d.expected_return) });
              d._orig = { name: res.item.name, color: res.item.color, expected_return: res.item.expected_return };
            }
          }
          for (const d of active) {
            if (!d.isNew) continue;
            const res = await API.post('/api/asset-classes', { name: d.name.trim(), color: d.color, expected_return: Number(d.expected_return), target_weight: 0 });
            d.id = res.item.id; d.isNew = false;
          }
          const items = active.map(d => ({
            id: d.id,
            target_weight: Math.round(Number(d.target_weight) * 10) / 10,
            subclasses: (d.subclasses || []).map(s => ({
              ...(s.id != null ? { id: s.id } : {}),
              name: s.name.trim(),
              target_weight: Math.round(Number(s.target_weight) * 10) / 10,
            })),
          }));
          await API.put('/api/asset-classes/targets', { items });
          toast('目标配置已保存，规划与 AI 方案将使用新配置');
          api.close(true);
          await App.reloadView();
        } catch (e2) {
          showErr(e2.message || '保存失败，请检查配置后重试');
          setBtnLoading(btn, false);
        }
      });
      renderRows();
    },
  });
}

function buildTasksHtml(data, canAdopt) {
  const tasks = data.tasks || [];
  const pending = tasks.filter(t => t.status === 'pending');
  return tasks.length ? `<div style="margin-top:14px;border-top:1px dashed var(--line);padding-top:12px">
    <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin-bottom:8px"><b style="font-family:var(--serif);font-size:14px">调仓任务清单</b><span class="card-note">${pending.length} 项待执行 · 共 ${tasks.length} 项记录 · 仅记录，不自动下单</span></div>
    <div class="task-list">${tasks.map(t => {
      const isBuy = t.action === 'buy';
      const canEdit = canAdopt && t.status === 'pending';
      return `<div class="task-row ${t.status}">
        <span class="t-ico ${t.action}">${isBuy ? '买' : '卖'}</span>
        <div class="t-main"><b>${esc(t.class_name)} · ${isBuy ? '买入' : '卖出'} ${money(Math.abs(t.delta_cents), { decimals: 0 })}</b><small>${t.status === 'pending' ? `建议 ${t.due_date || '30 天内'} 前完成` : t.status === 'done' ? `已完成${t.completed_at ? ' · ' + dateShort(t.completed_at.slice(0, 10)) : ''}` : '已取消'}</small></div>
        ${t.status === 'pending' ? '<span class="badge gold">待执行</span>' : t.status === 'done' ? '<span class="badge green">已完成</span>' : '<span class="badge grey">已取消</span>'}
        ${canEdit ? `<button class="btn sm" data-task-done="${t.id}">完成</button><button class="icon-btn sm" data-task-cancel="${t.id}" aria-label="取消任务">${icon('close')}</button>` : ''}
      </div>`;
    }).join('')}</div></div>` : '';
}

function aiHtml(data) {
  const plan = data.ai_plan;
  const agent = data.agent || {};
  const canAdopt = App.can('adopt_ai');
  const canHold = App.can('manage_holdings');
  const agentReady = !!agent.ready;
  const engine = plan?.engine || (agentReady ? 'agent' : 'rules');
  const model = plan?.model || agent.model || '';
  const usedSkills = plan?.skills_used?.length ? plan.skills_used : (agent.available_skills || []);
  const skillText = usedSkills.join('、');
  const introTitle = engine === 'agent' ? 'Agent 金融分析' : engine === 'rules_fallback' ? 'Agent 暂不可用，已回退本地规则' : agentReady ? (plan ? '当前为本地规则方案 · Agent 已就绪' : 'Agent 已就绪，可生成分析') : '本地规则测算';
  const introText = engine === 'agent'
    ? `${model || '模型'} 读取当前持仓、目标与配置偏离${skillText ? `，并按需调用 ${skillText} 获取金融数据` : ''}后给出三套建议。仅分析共享投资持仓与目标，不发送私密账户；确认后只生成调仓清单，不会自动交易。`
    : engine === 'rules_fallback'
      ? `本次 Agent 调用失败，已保留可用的本地规则测算结果。原因：${plan?.fallback_error || '模型服务暂不可用'}`
      : agentReady
        ? `${plan ? '当前方案为本地规则结果；' : ''}已配置 ${model || '模型'}，点击下方按钮可让 Agent${skillText ? `结合 ${skillText} ` : ''}重新分析当前资产与持仓。`
        : '当前未配置 Agent 模型，使用内置三套风险模板；配置模型与金融 skill 后会自动切换为 Agent 分析。';
  const intro = `<div class="ai-intro ${engine === 'rules_fallback' ? 'warn' : engine === 'agent' ? 'agent' : ''}"><span class="ai-seal">${icon('spark')}</span><div><b>${esc(introTitle)}</b><p>${esc(introText)}</p></div></div>`;
  const headerBtn = canAdopt && plan ? `<button class="btn sm" id="aiGenerateBtn">${icon('spark')} ${engine === 'agent' ? 'Agent 重新分析' : '重新测算'}</button>` : '';
  if (!plan || !(plan.variants || []).length) {
    return `<div class="card-head"><div><div class="card-title">配置方案对比</div><div class="card-sub">Agent 读取持仓与目标，结合金融 skill 给出配置建议</div></div></div>${intro}
      ${canAdopt && data.investable_cents>0 ? `<button class="btn primary" id="aiGenerateBig">${icon('spark')} ${agentReady ? '让 Agent 分析并生成方案' : '测算 3 套方案'}</button>` : `<p class="card-sub">${canAdopt?'先在共享投资账户中添加持仓。':'由户主或财务管理员生成方案后，可在此查看。'}</p>`}
      ${buildTasksHtml(data, canAdopt)}`;
  }
  if (selectedPlanId !== plan.id) {
    selectedPlanId = plan.id;
    selectedVariant = plan.selected_key || (plan.variants.find(v => v.key === 'balanced')?.key) || plan.variants[0].key;
  }
  const key = plan.variants.some(v => v.key === selectedVariant) ? selectedVariant : plan.variants[0].key;
  const v = plan.variants.find(x => x.key === key) || plan.variants[0];
  const variantCards = plan.variants.map(x => {
    const buySell = (x.targets || []).filter(t => t.action !== 'hold').length;
    return `<button type="button" class="variant ${x.key === key ? 'on' : ''}" data-variant="${x.key}">
      <div class="v-name">${esc(x.name)}<small>${esc(x.risk_label)}</small></div>
      <div class="v-meta"><span>预期年化 <b>${x.expected_return.toFixed(2)}%</b></span><span>权益 <b>${x.equity_weight.toFixed(0)}%</b></span><span>调仓 <b>${buySell} 项</b></span></div>
      <div class="v-tone">${esc(x.tone)}</div>
    </button>`;
  }).join('');
  const targetRows = [...(v.targets || [])].sort((a, b) => b.weight - a.weight).map(t => {
    const delta = t.delta_cents;
    return `<tr><td><span class="cn"><i style="background:${t.color}"></i>${esc(t.name)}</span></td><td class="num">${t.weight.toFixed(1)}%</td><td class="num">${t.target_cents ? money(t.target_cents, { decimals: 0 }) : '—'}</td><td class="num ${delta > 0 ? 'delta-pos' : delta < 0 ? 'delta-neg' : ''}">${t.action === 'hold' ? '—' : `${delta > 0 ? '买入 ' : '卖出 '}${money(Math.abs(delta), { decimals: 0 })}`}</td></tr>`;
  }).join('');
  const adopted = plan.status === 'adopted' && plan.selected_key === key;
  const tasksListHtml = buildTasksHtml(data, canAdopt);
  const engineBadge = engine === 'agent'
    ? `<span class="badge blue">Agent${model ? ' · ' + esc(model) : ''}</span>`
    : engine === 'rules_fallback' ? '<span class="badge red">Agent 回退规则</span>' : '<span class="badge grey">本地规则</span>';
  const skillBadge = usedSkills.length ? `<span class="badge grey">skill · ${esc(usedSkills.join(' / '))}</span>` : '';
  const elapsedBadge = plan.elapsed_ms ? `<span class="card-note">分析耗时 ${(Number(plan.elapsed_ms) / 1000).toFixed(1)}s</span>` : '';
  const analysisHtml = plan.analysis ? `<div class="agent-analysis">
    <div class="agent-analysis-head"><span class="ai-seal">${icon('spark')}</span><div><b>Agent 综合分析</b><small>基于当前持仓、目标与已调用 skill 返回的信息</small></div></div>
    <p>${esc(plan.analysis)}</p>
    ${(plan.risks || []).length ? `<div class="agent-risks"><b>风险与局限</b><ul>${plan.risks.map(r => `<li>${esc(r)}</li>`).join('')}</ul></div>` : ''}
    ${plan.disclaimer && engine === 'agent' ? `<div class="agent-disclaimer">${esc(plan.disclaimer)}</div>` : ''}
  </div>` : '';
  const evidenceHtml = (plan.skill_evidence || []).length ? `<details class="agent-skills">
    <summary>查看 Agent 调用的金融 skill（${plan.skill_evidence.length} 次）</summary>
    <div class="agent-skill-list">${plan.skill_evidence.map(call => {
      const ok = call.ok !== false;
      return `<div class="agent-skill-call ${ok ? '' : 'err'}">
        <div class="asc-head"><span class="badge ${ok ? 'green' : 'red'}">${esc(call.label || call.skill || 'skill')}</span><b>${esc(call.query || '')}</b></div>
        ${call.summary ? `<pre>${esc(call.summary)}</pre>` : ''}
      </div>`;
    }).join('')}</div>
  </details>` : '';
  return `<div class="card-head"><div><div class="card-title">配置方案对比</div><div class="card-sub">${engine === 'agent' ? 'Agent 分析于' : '生成于'} ${plan.created_at ? dateShort(plan.created_at.slice(0, 10)) : '—'} · ${plan.status === 'adopted' ? '已采纳，如需更新任务请重新分析' : '待人工确认'}</div></div>${headerBtn}</div>
    <div class="agent-meta-row">${engineBadge}${skillBadge}${elapsedBadge}${plan.status === 'generated' ? '<span class="badge gold">待确认</span>' : ''}</div>
    ${intro}
    ${analysisHtml}
    ${evidenceHtml}
    <div class="variant-grid">${variantCards}</div>
    <div class="card" style="box-shadow:none;background:rgba(255,255,255,.42);padding:14px 15px">
      <div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start;flex-wrap:wrap;margin-bottom:6px">
        <div><div style="font-family:var(--serif);font-size:16px;font-weight:600">${esc(v.name)} · ${esc(v.risk_label)}</div><div class="card-sub">预期年化 <b>${v.expected_return.toFixed(2)}%</b> · 权益类权重 <b>${v.equity_weight.toFixed(0)}%</b> · 可投资 ${wan(data.investable_cents, { decimals: 1 })}</div></div>
        ${adopted ? '<span class="badge green">当前已采纳</span>' : plan.selected_key === key ? '<span class="badge gold">待人工确认</span>' : `<span class="badge grey">对比版本</span>`}
      </div>
      <div class="two" style="gap:18px;align-items:start">
        <div><div class="kpi-label" style="margin-bottom:6px">为什么这样配</div><ul class="ai-rationale">${(v.rationale || []).map(r => `<li>${esc(r)}</li>`).join('')}</ul></div>
        <div><div class="kpi-label" style="margin-bottom:6px">目标权重与调仓动作</div><div class="table-wrap"><table class="alloc-table"><thead><tr><th>类别</th><th>权重</th><th>目标金额</th><th>动作</th></tr></thead><tbody>${targetRows}</tbody></table></div></div>
      </div>
      <div class="ai-actions">
        <span class="note">${canAdopt ? '采纳后会更新各类别目标权重，并生成 30 天内到期的调仓任务；不会自动下单，也不构成投资建议。' : `当前身份「${esc(App.state.roleLabel)}」为只读，不能采纳方案。`}</span>
        ${canAdopt && plan.status==='generated' ? `<button class="btn primary" id="aiAdoptBtn" data-key="${key}">确认配比并生成调仓任务</button>` : ''}
      </div>
    </div>
    ${tasksListHtml}`;
}

function bindAi(container, data) {
  const canAdopt = App.can('adopt_ai');
  const agentReady = !!data.agent?.ready;
  const doGenerate = async btn => {
    if (!btn) return; setBtnLoading(btn, true, agentReady ? 'Agent 分析中，请稍候…' : '正在测算…');
    try {
      const res = await API.post('/api/plan/ai/generate');
      const plan = res?.ai_plan;
      selectedPlanId = null; selectedVariant = null;
      if (plan?.engine === 'agent') toast(`Agent 已生成 3 套配置方案${plan.model ? '（' + plan.model + '）' : ''}，请人工审阅`);
      else if (plan?.engine === 'rules_fallback') toast(`Agent 暂不可用，已回退本地规则：${plan.fallback_error || '模型服务异常'}`, 'info', 5200);
      else toast('已生成 3 套配置方案，请对比后人工确认');
      await App.reloadView();
    } catch (err) { toast(err.message || '生成失败', 'error', 5200); setBtnLoading(btn, false); }
  };
  container.querySelector('#aiGenerateBtn')?.addEventListener('click', e => doGenerate(e.currentTarget));
  container.querySelector('#aiGenerateBig')?.addEventListener('click', e => doGenerate(e.currentTarget));
  container.querySelectorAll('[data-variant]').forEach(b => b.addEventListener('click', () => {
    selectedVariant = b.dataset.variant;
    const box = container.querySelector('#aiBox');
    if (box) { box.innerHTML = aiHtml(data); hydrateIcons(box); bindAi(container, data); }
  }));
  container.querySelector('#aiAdoptBtn')?.addEventListener('click', async e => {
    const btn = e.currentTarget; const key = btn.dataset.key;
    const plan = data.ai_plan; const v = plan.variants.find(x => x.key === key);
    const ok = await confirmDialog({
      title: '采纳这套配置方案？',
      message: `将把目标配置更新为「${esc(v.name)}」，并生成 ${(v.targets || []).filter(t => t.action !== 'hold').length} 项调仓任务。已有待执行任务会被取消，系统不会自动下单。`,
      confirmText: '确认采纳',
    });
    if (!ok) return;
    setBtnLoading(btn, true);
    try {
      const res = await API.post(`/api/plan/ai/${plan.id}/adopt`, { variant_key: key });
      selectedVariant = key;
      toast(`已采纳「${v.name}」，生成 ${res.adopt_result?.tasks_created ?? 0} 项调仓任务`);
      await App.reloadView();
    } catch (err) { toast(err.message || '采纳失败', 'error'); setBtnLoading(btn, false); }
  });
  container.querySelectorAll('[data-task-done]').forEach(b => b.addEventListener('click', async () => {
    try { await API.patch(`/api/rebalance-tasks/${b.dataset.taskDone}`, { status: 'done' }); toast('调仓任务已标记为完成'); await App.reloadView(); }
    catch (err) { toast(err.message || '操作失败', 'error'); }
  }));
  container.querySelectorAll('[data-task-cancel]').forEach(b => b.addEventListener('click', async () => {
    try { await API.patch(`/api/rebalance-tasks/${b.dataset.taskCancel}`, { status: 'cancelled' }); toast('调仓任务已取消'); await App.reloadView(); }
    catch (err) { toast(err.message || '操作失败', 'error'); }
  }));
}

export async function renderPlan(container, intent={}) {
  const data = await API.get('/api/plan/overview');
  if (!container.isConnected) return;
  planData = data;
  const canGoals = App.can('manage_goals');
  const canAdopt = App.can('adopt_ai');
  const canHold = App.can('manage_holdings');
  const goals = data.goals || [];
  const holdings = data.holdings || [];
  App.setPage('理财规划', `${goals.length} 个目标 · 持仓市值 ${money(data.investable_cents)}`);

  const html = `
    <div class="card fade-up" style="margin-bottom:16px">
      <div class="card-head">
        <div><div class="card-title">家庭目标</div><div class="card-sub">目标可新建 / 编辑 / 删除 · 系统按复利测算所需月供与在轨状态</div></div>
        <div class="page-actions">${canGoals ? `<button class="btn sm primary" id="addGoalBtn">${icon('plus')} 新建目标</button>` : ''}</div>
      </div>
      ${goals.length ? `<div class="plan-goals">${goals.map(g => goalCard(g, canGoals)).join('')}</div>` : emptyState('还没有家庭目标', '先把最想实现的那件事写下来：教育金、换房、退休或一次旅行。', 'target', canGoals ? '<button class="btn sm primary" id="emptyAddGoal">新建第一个目标</button>' : '')}
    </div>
    <div class="card fade-up d1" style="margin-bottom:16px">
      <div class="card-head">
        <div><div class="card-title">资产配置</div><div class="card-sub">实际归类来自持仓 · 目标权重用于偏离度、AI 方案与调仓测算</div></div>
        <span class="badge ${Math.abs(data.actual_expected_return - data.target_expected_return) < 1 ? 'green' : 'gold'}">实际预期 ${data.actual_expected_return.toFixed(2)}% / 目标 ${data.target_expected_return.toFixed(2)}%</span>
      </div>
      ${allocationHtml(data)}
    </div>
    <div class="card fade-up d2" style="margin-bottom:16px">
      <div class="card-head">
        <div><div class="card-title">家庭投资组合</div><div class="card-sub">仅统计计入净资产的共享投资账户 · 行情截至 ${esc(data.latest_quote_time || '暂无报价')}</div></div>
        <div class="page-actions"><span class="badge grey">${holdings.length} 个持仓</span>${canHold ? `<button class="btn sm" id="planRefreshQuotes">${icon('refresh')} 刷新行情</button>` : ''}<button class="btn sm ghost" id="goAssetsBtn">管理持仓 ${icon('arrowRight')}</button></div>
      </div>
      ${holdings.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>持仓</th><th>账户</th><th>类别</th><th class="th-r">市值</th><th class="th-r">今日盈亏</th><th class="th-r">累计收益</th><th class="th-r">占比</th></tr></thead><tbody>${holdings.map(h => `<tr>
        <td><div class="acct"><span class="ic" style="background:${h.asset_class_color}18;color:${h.asset_class_color};border-color:${h.asset_class_color}40">${esc((h.name || '?').slice(0, 1))}</span><div class="nm"><b>${esc(h.name)}</b><small>${h.code ? `<span class="code-pill">${esc(h.code)}</span>` : ''} ${esc(h.type_label)}${h.manual ? ' · 手动估值' : h.quote_kind === 'nav' ? ' · T-1 净值' : ''}</small></div></div></td>
        <td><span class="card-note">${esc(h.account_name)}</span></td>
        <td><span class="cat-tag" style="--tag:${h.asset_class_color};color:${h.asset_class_color};background:linear-gradient(135deg, ${h.asset_class_color}26, ${h.asset_class_color}0B)">${esc(h.asset_class_name)}</span></td>
        <td class="r"><div class="n">${money(h.market_cents, { decimals: 0 })}</div></td>
        <td class="r tnum ${h.today_pnl_cents >= 0 ? 'hold-pos' : 'hold-neg'}">${h.today_pnl_cents ? `${h.today_pnl_cents > 0 ? '+' : '−'}${money(Math.abs(h.today_pnl_cents), { decimals: 0 })}` : '—'}<div class="card-note">${h.pct_change != null ? pct(h.pct_change, 2) : ''}</div></td>
        <td class="r tnum ${h.total_pnl_cents >= 0 ? 'hold-pos' : 'hold-neg'}">${h.total_pnl_cents >= 0 ? '+' : '−'}${money(Math.abs(h.total_pnl_cents), { decimals: 0 })}<div class="card-note">成本 ${money(h.cost_cents, { decimals: 0 })}</div></td>
        <td class="r tnum">${h.weight_pct.toFixed(1)}%</td>
      </tr>`).join('')}</tbody></table></div>` : emptyState('还没有持仓', '在「资产与账户」里添加持仓后，这里会跟踪实时市值与收益。', 'assets', '<button class="btn sm" id="emptyGoAssets">去添加持仓</button>')}
    </div>
    <div class="card fade-up d3" id="aiCard">
      <div id="aiBox">${aiHtml(data)}</div>
    </div>`;

  container.innerHTML = html;
  hydrateIcons(container);

  // goals
  const openGoal = id => { const g = goals.find(x => x.id === Number(id)); if (g) openGoalModal(g, goals); };
  container.querySelector('#addGoalBtn')?.addEventListener('click', () => openGoalModal(null, goals));
  container.querySelector('#emptyAddGoal')?.addEventListener('click', () => openGoalModal(null, goals));
  container.querySelectorAll('[data-goal-edit]').forEach(b => b.addEventListener('click', () => openGoal(b.dataset.goalEdit)));
  container.querySelectorAll('[data-goal-del]').forEach(b => b.addEventListener('click', async () => {
    const g = goals.find(x => x.id === Number(b.dataset.goalDel)); if (!g) return;
    const ok = await confirmDialog({ title: '删除目标？', message: `将删除目标「${esc(g.name)}」。这不会影响账户与流水，只移除目标与测算。`, confirmText: '确认删除', danger: true });
    if (!ok) return;
    try { await API.del(`/api/goals/${g.id}`); toast('目标已删除'); await App.reloadView(); }
    catch (err) { toast(err.message || '删除失败', 'error'); }
  }));
  // allocation edit
  container.querySelector('#editConfigBtn')?.addEventListener('click', () => openConfigModal(data.classes || []));
  bindAllocationCharts(container, data);
  // portfolio actions
  container.querySelector('#goAssetsBtn')?.addEventListener('click', () => App.go('assets',{panel:'holdings'}));
  container.querySelector('#emptyGoAssets')?.addEventListener('click', () => App.go('assets'));
  container.querySelector('#planRefreshQuotes')?.addEventListener('click', async e => {
    const btn = e.currentTarget; setBtnLoading(btn, true, '正在刷新…');
    try { const res = await API.post('/api/quotes/refresh'); toast(`行情已更新：${res.updated} 个持仓`); await App.reloadView(); }
    catch (err) { toast(err.message || '行情刷新失败', 'error', 4500); setBtnLoading(btn, false); }
  });
  // AI
  bindAi(container, data);
  if (intent.goal) {
    const el=container.querySelector(`[data-goal-id="${intent.goal}"]`);
    el?.classList.add('highlight'); el?.scrollIntoView({block:'center'});
    if (canGoals) openGoal(intent.goal);
  }
}
