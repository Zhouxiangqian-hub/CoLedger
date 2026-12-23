const ICONS = {
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1.6"/><rect x="14" y="3" width="7" height="5" rx="1.6"/><rect x="14" y="12" width="7" height="9" rx="1.6"/><rect x="3" y="16" width="7" height="5" rx="1.6"/>',
  ledger: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4Z"/>',
  assets: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5"/><path d="m3 16 9 5 9-5"/>',
  pivot: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18"/><path d="M12 3a14 14 0 0 0 0 18"/>',
  plan: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/>',
  family: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="M18 6 6 18M6 6l12 12"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4Z"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M10 11v6M14 11v6"/>',
  refresh: '<path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 21v-5h5"/><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M9.9 4.2A10.8 10.8 0 0 1 12 4c6.5 0 10 8 10 8a17.5 17.5 0 0 1-3.2 4.2"/><path d="M6.6 6.6A17.6 17.6 0 0 0 2 12s3.5 7 10 7a10.4 10.4 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/><path d="m2 2 20 20"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  arrowUpRight: '<path d="M7 17 17 7M7 7h10v10"/>',
  arrowLeft: '<path d="M19 12H5M11 18l-6-6 6-6"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  alert: '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 2.4 17.5A2 2 0 0 0 4.1 20.5h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/>',
  spark: '<path d="m12 3 1.9 5.4L19 10l-5.1 1.6L12 17l-1.9-5.4L5 10l5.1-1.6L12 3Z"/><path d="m19 16 .8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16Z"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/>',
  more: '<circle cx="5" cy="12" r="1" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="currentColor"/><circle cx="19" cy="12" r="1" fill="currentColor"/>',
  receipt: '<path d="M4 2v20l3-2 3 2 2-2 2 2 3-2 3 2V2l-3 2-3-2-2 2-2-2-3 2-3-2Z"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  message: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z"/>',
  wallet: '<path d="M20 12V8H6a2 2 0 0 1 0-4h12v4"/><path d="M4 6v14a2 2 0 0 0 2 2h14v-4"/><path d="M18 12a2 2 0 0 0 0 4h4v-4Z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
  userPlus: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 0 1-4 0v-.09A1.7 1.7 0 0 0 9 19.36a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.64 15a1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 0 1 0-4h.09A1.7 1.7 0 0 0 4.64 9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.64h.01A1.7 1.7 0 0 0 10 3.08V3a2 2 0 0 1 4 0v.09A1.7 1.7 0 0 0 15 4.64a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.36 9v.01A1.7 1.7 0 0 0 20.92 10H21a2 2 0 0 1 0 4h-.09A1.7 1.7 0 0 0 19.4 15Z"/>',
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11Z"/>',
  filter: '<path d="M22 3H2l8 9.46V19l4 2v-8.54L22 3Z"/>',
  play: '<path d="m6 3 14 9-14 9V3Z"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
};
export function icon(name, cls = '') {
  const svg = ICONS[name] || ICONS.dot || '<circle cx="12" cy="12" r="3"/>';
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" class="${cls}" aria-hidden="true">${svg}</svg>`;
}
export function hydrateIcons(root = document) {
  root.querySelectorAll('[data-icon]').forEach(el => {
    if (!el.dataset.iconDone) {
      el.innerHTML = icon(el.dataset.icon);
      el.dataset.iconDone = '1';
    }
  });
}

export function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
export const num = v => Number(v || 0);

export function yuanNum(cents, decimals = 2) {
  const v = num(cents) / 100;
  return v.toLocaleString('zh-CN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}
export function money(cents, opts = {}) {
  const { sign = false, decimals = 2 } = opts;
  const v = num(cents);
  const neg = v < 0;
  const prefix = sign && v > 0 ? '+' : neg ? '−' : '';
  return `${prefix}¥${(Math.abs(v) / 100).toLocaleString('zh-CN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
}
export function money0(cents, opts = {}) { return money(cents, { ...opts, decimals: 0 }); }
export function wan(cents, opts = {}) {
  const { decimals = 1, sign = false, unit = true } = opts;
  const v = num(cents) / 1000000;
  const s = (sign && v > 0 ? '+' : '') + Math.abs(v).toLocaleString('zh-CN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  const prefix = v < 0 ? '−' : '';
  return unit ? `${prefix}${s} 万` : `${prefix}${s}`;
}
export function wanNum(cents, decimals = 1, sign = false) {
  const v = num(cents) / 1000000;
  return (sign && v > 0 ? '+' : '') + (v < 0 ? '−' : '') + Math.abs(v).toFixed(decimals);
}
export function pct(v, decimals = 1) {
  const n = num(v);
  return `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(decimals)}%`;
}
export function pctPlain(v, decimals = 0) { return `${num(v).toFixed(decimals)}%`; }
export function compact(cents) {
  const v = num(cents) / 100;
  const a = Math.abs(v);
  if (a >= 100000000) return `${(v / 100000000).toFixed(1)}亿`;
  if (a >= 10000) return `${(v / 10000).toFixed(a >= 100000 ? 0 : 1)}万`;
  if (a >= 1000) return `${(v / 1000).toFixed(1)}k`;
  return `${Math.round(v)}`;
}
export function dateObj(iso) { return new Date(`${iso}T00:00:00`); }
const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
export function dateShort(iso) {
  if (!iso) return '—';
  const d = dateObj(iso);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}
export function dateFull(iso) {
  if (!iso) return '—';
  const d = dateObj(iso);
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${WEEK[d.getDay()]}`;
}
export function dateDay(iso) {
  const d = dateObj(iso);
  return `${WEEK[d.getDay()]} · ${d.getMonth() + 1}月${d.getDate()}日`;
}
export function dateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = n => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function monthLabel(ym) {
  const [y, m] = String(ym).split('-');
  return `${y}年${Number(m)}月`;
}
export function shiftMonth(ym, delta) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
export function todayISO() { return new Date().toISOString().slice(0, 10); }

export function toast(message, type = 'success', duration = 3400) {
  const root = document.getElementById('toastRoot');
  if (!root) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  const ico = type === 'error' ? '!' : type === 'info' ? 'i' : '✓';
  el.innerHTML = `<span class="t-ico">${ico}</span><span>${esc(message)}</span>`;
  root.appendChild(el);
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 260);
  }, duration);
}

let modalCloser = null;
function containFocus(wrap) {
  const previous = document.activeElement;
  const dialog = wrap.querySelector('[role]');
  dialog.setAttribute('aria-label',dialog.querySelector('h3').textContent);
  const below = wrap.previousElementSibling || document.querySelector('#shell');
  below.inert=true;
  wrap.addEventListener('keydown',event=>{
    if (event.key!=='Tab') return;
    const controls=[...wrap.querySelectorAll('button,input,select,textarea,a[href]')].filter(el=>!el.disabled && el.getClientRects().length);
    const first=controls[0], last=controls.at(-1);
    if (event.shiftKey && document.activeElement===first) {event.preventDefault();last?.focus();}
    if (!event.shiftKey && document.activeElement===last) {event.preventDefault();first?.focus();}
  });
  return () => {below.inert=false; previous?.focus({preventScroll:true});};
}
export function openModal({ title, subtitle = '', body = '', footer = '', wide = false, xwide = false, onMount, onClose, dismissible = true }) {
  const root = document.getElementById('modalRoot');
  if (!root) return null;
  if (modalCloser) modalCloser(true);
  const wrap = document.createElement('div');
  wrap.className = 'modal-backdrop';
  wrap.innerHTML = `<div class="modal ${xwide ? 'xwide' : wide ? 'wide' : ''}" role="dialog" aria-modal="true">
    <div class="modal-head"><div><h3>${esc(title)}</h3>${subtitle ? `<p>${subtitle}</p>` : ''}</div><button class="icon-btn" data-close aria-label="关闭">${icon('close')}</button></div>
    <div class="modal-body">${body}</div>
    ${footer ? `<div class="modal-foot">${footer}</div>` : ''}
  </div>`;
  root.appendChild(wrap);
  const restore = containFocus(wrap);
  document.body.style.overflow = 'hidden';
  hydrateIcons(wrap);
  let closed = false;
  const close = (silent = false) => {
    if (closed) return;
    closed = true;
    wrap.remove();
    restore();
    if (!root.querySelector('.modal-backdrop')) document.body.style.overflow = '';
    document.removeEventListener('keydown', onKey);
    if (modalCloser === close) modalCloser = null;
    if (!silent && typeof onClose === 'function') onClose();
  };
  const onKey = e => { if (e.key === 'Escape' && dismissible) close(); };
  document.addEventListener('keydown', onKey);
  wrap.addEventListener('mousedown', e => { if (e.target === wrap && dismissible) close(); });
  wrap.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => close()));
  modalCloser = close;
  const modal = wrap.querySelector('.modal');
  const api = { root: modal, wrap, close };
  if (typeof onMount === 'function') onMount(modal, api);
  const firstInput = modal.querySelector('input:not([type=hidden]):not([type=checkbox]), select, textarea');
  (firstInput || modal.querySelector('button')).focus({preventScroll:true});
  return api;
}
export function closeModal() { if (modalCloser) modalCloser(); }

export function confirmDialog({ title, message, confirmText = '确认', cancelText = '取消', danger = false }) {
  return new Promise(resolve => {
    const root = document.getElementById('modalRoot');
    if (!root) { resolve(window.confirm(message)); return; }
    const wrap = document.createElement('div');
    wrap.className = 'modal-backdrop confirm';
    wrap.innerHTML = `<div class="modal" role="alertdialog" aria-modal="true" style="max-width:440px">
      <div class="modal-head"><div><h3>${esc(title)}</h3></div></div>
      <div class="modal-body"><p style="font-size:12.5px;line-height:1.8;color:var(--ink-2)">${message}</p></div>
      <div class="modal-foot"><button class="btn" data-cancel>${esc(cancelText)}</button><button class="btn ${danger ? 'danger' : 'primary'}" data-ok>${esc(confirmText)}</button></div>
    </div>`;
    root.appendChild(wrap);
    const restore=containFocus(wrap);
    let settled = false;
    const finish = val => {
      if (settled) return;
      settled = true;
      wrap.remove();
      restore();
      document.removeEventListener('keydown', onKey, true);
      resolve(val);
    };
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); finish(false); } };
    document.addEventListener('keydown', onKey, true);
    wrap.querySelector('[data-cancel]').addEventListener('click', () => finish(false));
    wrap.querySelector('[data-ok]').addEventListener('click', () => finish(true));
    wrap.addEventListener('mousedown', e => { if (e.target === wrap) finish(false); });
    wrap.querySelector(danger?'[data-cancel]':'[data-ok]').focus();
  });
}

export function emptyState(title, text = '', iconName = 'inbox', action = '') {
  return `<div class="empty"><div class="empty-ico">${icon(iconName)}</div><b>${esc(title)}</b>${text ? `<p>${text}</p>` : ''}${action || ''}</div>`;
}

export function conicGradient(rows) {
  const total = rows.reduce((s, r) => s + Math.max(0, num(r.value_cents ?? r.value)), 0);
  if (!rows.length || total <= 0) return '#E7E0CF';
  let acc = 0;
  const parts = [];
  rows.forEach((r, i) => {
    const start = acc / total * 100;
    acc += Math.max(0, num(r.value_cents ?? r.value));
    const end = acc / total * 100;
    if (end > start) parts.push(`${r.color || '#22C7B8'} ${start.toFixed(2)}% ${end.toFixed(2)}%`);
  });
  return `conic-gradient(${parts.join(', ')})`;
}
export function ringHTML(rows, centerLabel, centerValue, opts = {}) {
  const size = opts.size === 'sm' ? 'sm' : '';
  const valid = rows.map(r => ({ ...r, _v: Math.max(0, num(r.value_cents ?? r.value)) })).filter(r => r._v > 0);
  const total = valid.reduce((s, r) => s + r._v, 0);
  if (!total) {
    return `<div class="ring ${size}"><svg viewBox="0 0 140 140" aria-hidden="true"><circle class="ring-track" cx="70" cy="70" r="54" fill="none" stroke="#EAF0FB" stroke-width="20"/></svg><div class="ring-c"><b class="money">${centerValue}</b><small>${esc(centerLabel)}</small></div></div>`;
  }
  let acc = 0;
  const segs = valid.map(r => {
    const pct = r._v / total * 100;
    const start = acc; acc += pct;
    const color = r.color || '#4C7DFF';
    const tip = `${r.name || ''} ${pct.toFixed(1)}%`;
    const act = opts.active && opts.active === r.name ? ' is-active' : '';
    return `<circle class="ring-seg${act}" data-ring-name="${esc(r.name || '')}" cx="70" cy="70" r="54" pathLength="100" fill="none" stroke="${color}" stroke-width="20" stroke-dasharray="${Math.max(0.01, pct - 0.8).toFixed(2)} 100" stroke-dashoffset="${(-start).toFixed(2)}"><title>${esc(tip)}</title></circle>`;
  }).join('');
  return `<div class="ring ${size}"><svg viewBox="0 0 140 140" aria-hidden="true"><circle class="ring-track" cx="70" cy="70" r="54" fill="none" stroke="#EAF0FB" stroke-width="20"/>${segs}</svg><div class="ring-c"><b class="money">${centerValue}</b><small>${esc(centerLabel)}</small></div></div>`;
}
export function legendHTML(rows, fmt = (v) => wan(v)) {
  if (!rows.length) return `<div class="card-note">暂无数据</div>`;
  return rows.map(r => `<div class="legend-row" data-ring-name="${esc(r.name || '')}"><i style="background:${r.color || '#22C7B8'}"></i><span class="n">${esc(r.name)}</span><span class="v money">${fmt(r.value_cents ?? r.value)}</span><span class="p">${Number(r.pct || 0).toFixed(0)}%</span></div>`).join('');
}
export function sliceBarsHTML(rows, fmt = (v) => wan(v, { decimals: 1 })) {
  if (!rows.length) return '';
  const max = Math.max(...rows.map(r => num(r.value_cents)), 1);
  return rows.map(r => `<div class="slice-bar-row"><span class="nm">${esc(r.name)}</span><div class="tr"><i style="width:${Math.max(2, num(r.value_cents) / max * 100).toFixed(1)}%;background:${r.color || '#22C7B8'}"></i></div><span class="vl money">${fmt(r.value_cents)}</span></div>`).join('');
}

export function goalStatusBadge(status) {
  const map = { on: ['green', '在轨'], behind: ['gold', '需加把劲'], done: ['green', '已完成'] };
  const [cls, label] = map[status] || ['grey', status];
  return `<span class="badge ${cls}">${label}</span>`;
}
export function txTypeLabel(t) { return t || '支出'; }
export function catIcon(name, cats) {
  const all = [...(cats?.expense_cats || []), ...(cats?.income_cats || [])];
  return all.find(c => c.name === name)?.icon || '记';
}
export function downloadJSON(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function debounce(fn, wait = 250) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), wait); };
}
export function setBtnLoading(btn, loading, text) {
  if (!btn) return;
  if (loading) {
    btn.dataset.original = btn.innerHTML;
    btn.classList.add('loading');
    btn.disabled = true;
    if (text) btn.innerHTML = text;
  } else {
    btn.classList.remove('loading');
    btn.disabled = false;
    if (btn.dataset.original) { btn.innerHTML = btn.dataset.original; delete btn.dataset.original; }
  }
}
export function pageHead(leftHtml, rightHtml = '') {
  return `<div class="page-head"><div>${leftHtml}</div><div class="page-actions">${rightHtml}</div></div>`;
}
export function catListFor(meta, type) {
  if (type === '收入' || type === '报销') return meta?.income_cats || [];
  return meta?.expense_cats || [];
}

/* 环形图与图例联动：鼠标停在某个类别占比（环段或图例）时，只突出该类别 */
function ringScope(el) {
  return el.closest('.ring-wrap') || el.closest('.look-col') || el.closest('.card') || document;
}
function setRingActive(scope, name) {
  if (!scope) return;
  scope.querySelectorAll('.ring-seg, .legend-row').forEach(el => {
    el.classList.toggle('is-active', !!name && el.dataset.ringName === name);
  });
}
if (typeof document !== 'undefined') {
  document.addEventListener('pointerover', e => {
    const seg = e.target.closest?.('.ring-seg');
    const row = e.target.closest?.('.legend-row');
    if (seg) setRingActive(ringScope(seg), seg.dataset.ringName || '');
    else if (row) setRingActive(ringScope(row), row.dataset.ringName || '');
  });
  document.addEventListener('pointerout', e => {
    const seg = e.target.closest?.('.ring-seg');
    const row = e.target.closest?.('.legend-row');
    if (!seg && !row) return;
    const to = e.relatedTarget;
    if (to && (to.closest?.('.ring-seg') || to.closest?.('.legend-row'))) return;
    setRingActive(ringScope(seg || row), '');
  });
}
