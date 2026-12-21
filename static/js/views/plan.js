import { API } from '../api.js';
import { App } from '../store.js';
import {
  esc, money, wan, wanNum, pct, compact, dateShort, dateFull, icon, ringHTML, emptyState, toast, openModal,
  confirmDialog, hydrateIcons, setBtnLoading, goalStatusBadge, pctPlain,
} from '../ui.js?v=20261223';

let selectedVariant = null;
let selectedPlanId = null;
let planData = null;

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

function allocationHtml(data) {
  const classes = data.classes || [];
  const canEdit = App.can('manage_classes');
  const actualBars = classes.filter(c => c.actual_weight > 0).map(c => `<i style="width:${c.actual_weight}%;background:${c.color}" title="${esc(c.name)} ${c.actual_weight.toFixed(1)}%"></i>`).join('');
  const targetBars = classes.filter(c => c.target_weight > 0).map(c => `<i style="width:${c.target_weight}%;background:${c.color}" title="${esc(c.name)} ${c.target_weight.toFixed(1)}%"></i>`).join('');
  const rows = classes.map(c => {
    const diff = c.target_weight - c.actual_weight;
    return `<tr><td><span class="cn"><i style="background:${c.color}"></i>${esc(c.name)}${c.builtin ? '' : ' <span class="badge grey" style="padding:0 5px;font-size:9px">自建</span>'}</span></td><td class="num">${c.actual_weight.toFixed(1)}%</td><td class="num">${c.target_weight.toFixed(1)}%</td><td class="num ${Math.abs(diff) <= 2 ? '' : diff > 0 ? 'delta-pos' : 'delta-neg'}">${diff > 0 ? '+' : ''}${diff.toFixed(1)}%</td><td class="num">${money(c.target_cents, { decimals: 0 })}</td></tr>`;
  }).join('');
  const drift = classes.reduce((m, c) => Math.max(m, Math.abs(c.actual_weight - c.target_weight)), 0);
  return `<div class="alloc-wrap">
    <div>
      <div class="stack-row"><div class="sr-head"><span>当前实际配置</span><b>预期年化 ${data.actual_expected_return.toFixed(2)}%</b></div><div class="stack-bars">${actualBars || '<i style="width:100%;background:var(--paper-3)"></i>'}</div></div>
      <div class="stack-row"><div class="sr-head"><span>目标配置</span><b>预期年化 ${data.target_expected_return.toFixed(2)}%</b></div><div class="stack-bars">${targetBars || '<i style="width:100%;background:var(--paper-3)"></i>'}</div></div>
      <div class="insight" style="margin-top:12px"><span class="mk">↳</span><span>可投资资产 ${wan(data.investable_cents, { decimals: 1 })}。当前最大偏离 <b>${drift.toFixed(1)} 个百分点</b>。${drift > 5 ? '建议结合「AI 方案」或手动调整目标权重，并优先用新增资金靠近目标，减少一次性卖出带来的摩擦与税负。' : '实际配置与目标较为接近，保持纪律、定期复核即可。'}</span></div>
    </div>
    <div>
      <div class="table-wrap"><table class="alloc-table"><thead><tr><th>配置类别</th><th>实际</th><th>目标</th><th>偏离</th><th>目标金额</th></tr></thead><tbody>${rows}</tbody></table></div>
      ${canEdit ? `<div style="margin-top:10px;display:flex;justify-content:flex-end"><button class="btn sm" id="editConfigBtn">${icon('settings')} 编辑目标配置</button></div>` : ''}
      <div class="card-note" style="margin-top:8px;line-height:1.6">内置四类（权益 / 固收 / 现金 / 另类）可改名、改预期收益与目标权重，但不能删除；可新增「黄金 / 红利低波 / REITs」等自定义类别，并把持仓归入其中。</div>
    </div>
  </div>`;
}

function openConfigModal(classes) {
  let draft = classes.map(c => ({ ...c, _deleted: false, isNew: false, _orig: { name: c.name, color: c.color, expected_return: c.expected_return } }));
  const library = App.state.meta.class_library || [];
  let seq = 0;
  const activeDraft = () => draft.filter(d => !d._deleted);
  const body = `
    <div class="card-note" style="margin-bottom:10px;line-height:1.65">修改类别名称、颜色、预期年化与目标权重。目标权重合计必须为 100%。删除自定义类别时，系统会把它原有的目标权重按比例分给其余类别；若类别下仍有持仓则不能删除。</div>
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
      <div class="form-hint" style="margin-top:6px">预期年化为长期假设，仅用于方案测算与加权收益展示，不代表承诺收益。</div>
    </div>
    <div class="form-error" id="classError" hidden style="margin-top:10px"></div>`;
  openModal({
    title: '编辑目标配置', subtitle: '让配置服务于目标；类别与权重变化会即时反映在规划、透视与 AI 方案里。', wide: true, body,
    footer: `<div class="foot-note" id="classTotal">目标合计 0%</div><button class="btn" data-close type="button">取消</button><button class="btn primary" id="classSaveBtn" type="button">保存全部修改</button>`,
    onMount(root, api) {
      const rowsBox = root.querySelector('#classRows');
      const err = root.querySelector('#classError');
      const totalEl = root.querySelector('#classTotal');
      const showErr = msg => { err.hidden = false; err.textContent = msg; err.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };
      const clearErr = () => { err.hidden = true; err.textContent = ''; };
      const findDraft = key => draft.find(d => String(d._tmp || d.id) === String(key));
      const updateTotal = () => {
        const total = activeDraft().reduce((s, d) => s + (Number(d.target_weight) || 0), 0);
        totalEl.innerHTML = `目标合计 <b style="color:${Math.abs(total - 100) <= 0.2 ? 'var(--green)' : 'var(--red)'};font-family:var(--serif);font-size:15px">${total.toFixed(1)}%</b>`;
      };
      const renderRows = () => {
        const list = activeDraft();
        rowsBox.innerHTML = `<div style="display:grid;grid-template-columns:34px 1.2fr 78px 78px 30px;gap:7px;padding:0 2px 5px;font-size:9.5px;letter-spacing:.08em;color:var(--muted)"><span>色</span><span>类别名称</span><span>预期年化 %</span><span>目标权重 %</span><span></span></div>
        ${list.map(d => {
          const key = d._tmp || d.id;
          const removed = '';
          return `<div class="class-row" data-key="${key}" style="display:grid;grid-template-columns:34px 1.2fr 78px 78px 30px;gap:7px;align-items:center;margin-bottom:6px">
            <input type="color" data-cf="color" value="${esc(d.color || '#4C7DFF')}" style="width:34px;height:34px;border:1px solid var(--line);border-radius:8px;padding:2px;background:#fff" title="类别颜色" />
            <div><input class="input" data-cf="name" value="${esc(d.name)}" maxlength="20" /><div class="card-note" style="margin-top:2px">${d.builtin ? '内置类别 · 可改名不可删除' : d.isNew ? '新增 · 保存后生效' : '自定义类别'}</div></div>
            <input class="input" data-cf="expected_return" inputmode="decimal" value="${Number(d.expected_return).toFixed(1)}" title="预期年化 %" />
            <input class="input" data-cf="target_weight" inputmode="decimal" value="${Number(d.target_weight).toFixed(1)}" title="目标权重 %" />
            <button type="button" class="icon-btn sm" data-cf-del="${key}" ${d.builtin ? 'disabled title="内置类别可改名、改参数，但不能删除"' : ''} aria-label="删除类别">${icon(d.builtin ? 'lock' : 'trash')}</button>
          </div>`;
        }).join('')}`;
        updateTotal();
      };
      rowsBox.addEventListener('input', e => {
        const row = e.target.closest('[data-key]'); if (!row) return;
        const d = findDraft(row.dataset.key); const f = e.target.dataset.cf; if (!d || !f) return;
        if (f === 'target_weight' || f === 'expected_return') d[f] = Number(e.target.value);
        else d[f] = e.target.value;
        if (f === 'target_weight') updateTotal();
        clearErr();
      });
      rowsBox.addEventListener('click', e => {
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
        draft.push({ id: null, _tmp: `new${Date.now()}${seq++}`, key: 'custom', name, color: col.value, expected_return: er, target_weight: 0, builtin: false, isNew: true, actual_cents: 0, _deleted: false });
        renderRows();
        nm.value = ''; libSel.value = ''; exp.value = '5.0'; col.value = '#9B8CFF';
        nm.focus();
      });
      root.querySelector('#classSaveBtn').addEventListener('click', async e => {
        clearErr();
        // 同步未触发 input 的值
        rowsBox.querySelectorAll('[data-key]').forEach(row => {
          const d = findDraft(row.dataset.key); if (!d) return;
          row.querySelectorAll('[data-cf]').forEach(inp => {
            const f = inp.dataset.cf;
            if (f === 'target_weight' || f === 'expected_return') d[f] = Number(inp.value);
            else d[f] = inp.value;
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
          const newIds = {};
          for (const d of active) {
            if (!d.isNew) continue;
            const res = await API.post('/api/asset-classes', { name: d.name.trim(), color: d.color, expected_return: Number(d.expected_return), target_weight: 0 });
            d.id = res.item.id; d.isNew = false; d._tmp = null; newIds[d.name] = d.id;
          }
          const items = active.map(d => ({ id: d.id, target_weight: Math.round(Number(d.target_weight) * 10) / 10 }));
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
  const canAdopt = App.can('adopt_ai');
  const canHold = App.can('manage_holdings');
  const headerBtn = canAdopt && plan ? `<button class="btn sm" id="aiGenerateBtn">${icon('spark')} 重新测算</button>` : '';
  const intro = `<div class="ai-intro"><span class="ai-seal">${icon('spark')}</span><div><b>本地规则测算</b><p>对比三种目标配比与实际持仓的差额。确认后只生成调仓清单，不会自动交易。</p></div></div>`;
  if (!plan || !(plan.variants || []).length) {
    return `<div class="card-head"><div class="card-title">配置方案对比</div></div>${intro}
      ${canAdopt && data.investable_cents>0 ? `<button class="btn primary" id="aiGenerateBig">${icon('spark')} 测算 3 套方案</button>` : `<p class="card-sub">${canAdopt?'先在共享投资账户中添加持仓。':'由户主或财务管理员生成方案后，可在此查看。'}</p>`}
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
    const action = t.action === 'buy' ? `<span class="badge green">买入</span>` : t.action === 'sell' ? `<span class="badge red">卖出</span>` : `<span class="badge grey">持有</span>`;
    return `<tr><td><span class="cn"><i style="background:${t.color}"></i>${esc(t.name)}</span></td><td class="num">${t.weight.toFixed(1)}%</td><td class="num">${t.target_cents ? money(t.target_cents, { decimals: 0 }) : '—'}</td><td class="num ${delta > 0 ? 'delta-pos' : delta < 0 ? 'delta-neg' : ''}">${t.action === 'hold' ? '—' : `${delta > 0 ? '买入 ' : '卖出 '}${money(Math.abs(delta), { decimals: 0 })}`}</td></tr>`;
  }).join('');
  const adopted = plan.status === 'adopted' && plan.selected_key === key;
  const tasksListHtml = buildTasksHtml(data, canAdopt);
  return `<div class="card-head"><div><div class="card-title">配置方案对比</div><div class="card-sub">测算于 ${plan.created_at ? dateShort(plan.created_at.slice(0, 10)) : '—'} · ${plan.status === 'adopted' ? '已采纳，如需更新任务请重新测算' : '待确认'}</div></div>${headerBtn}</div>
    ${intro}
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
  const doGenerate = async btn => {
    if (!btn) return; setBtnLoading(btn, true, '正在测算…');
    try {
      await API.post('/api/plan/ai/generate');
      selectedPlanId = null; selectedVariant = null;
      toast('已生成 3 套配置方案，请对比后人工确认');
      await App.reloadView();
    } catch (err) { toast(err.message || '生成失败', 'error'); setBtnLoading(btn, false); }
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
