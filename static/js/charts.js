function escAttr(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function smooth(points) {
  return points.reduce((d, p, i, a) => {
    if (i === 0) return `M${p[0].toFixed(2)},${p[1].toFixed(2)}`;
    const prev = a[i - 1];
    const cx = (prev[0] + p[0]) / 2;
    return `${d} C${cx.toFixed(2)},${prev[1].toFixed(2)} ${cx.toFixed(2)},${p[1].toFixed(2)} ${p[0].toFixed(2)},${p[1].toFixed(2)}`;
  }, '');
}

function yuanExact(cents) {
  const v = (Number(cents) || 0) / 100;
  return `¥${v.toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

/**
 * 折线 / 面积图（服务端数据单位为分）
 */
export function lineChart({
  labels = [], series = [], yfmt = v => String(Math.round(v / 100)), height = 238,
  activeIndex = null, reference = null, referenceLabel = '', area = true, lastLabel = true,
  labelEvery = null,
}) {
  const W = 760, H = height, pl = 8, pr = 16, pt = 32, pb = 30;
  if (!labels.length || !series.length) return `<div class="empty" style="padding:24px 0"><b>暂无趋势数据</b><p>记录几笔流水后，这里会出现趋势。</p></div>`;
  const allValues = [];
  series.forEach(s => (s.values || []).forEach(v => { if (Number.isFinite(Number(v))) allValues.push(Number(v)); }));
  if (reference != null && Number.isFinite(Number(reference))) allValues.push(Number(reference));
  let lo = Math.min(...allValues), hi = Math.max(...allValues);
  if (lo === hi) { const pad = Math.max(1, Math.abs(lo) * 0.1); lo -= pad; hi += pad; }
  const pad = (hi - lo) * 0.12;
  lo = Math.max(0, lo - pad);
  hi = hi + pad * 0.9;
  const n = labels.length;
  const X = i => pl + (W - pl - pr) * (n === 1 ? 0.5 : i / (n - 1));
  const Y = v => pt + (H - pt - pb) * (1 - (v - lo) / (hi - lo));
  const uid = `ln${Math.random().toString(36).slice(2, 8)}`;

  let grid = '';
  for (let k = 0; k <= 3; k++) {
    const val = lo + (hi - lo) * (k / 3);
    const y = Y(val);
    grid += `<line x1="${pl}" y1="${y.toFixed(1)}" x2="${W - pr}" y2="${y.toFixed(1)}" stroke="#E3EAF6" stroke-width="1" stroke-dasharray="2 5"/>`;
    grid += `<text x="${pl}" y="${(y - 5).toFixed(1)}" font-size="9.5" fill="#8593AE">${escAttr(yfmt(val))}</text>`;
  }
  let xStep = labelEvery || Math.max(1, Math.ceil(n / 7));
  if (n <= 7) xStep = 1;
  let xlab = '';
  for (let i = 0; i < n; i++) {
    if (i % xStep !== 0 && i !== n - 1) continue;
    if (i === n - 1 && (n - 1) % xStep !== 0 && (n - 1 - Math.floor((n - 1) / xStep) * xStep) < xStep * 0.45) continue;
    xlab += `<text x="${X(i).toFixed(1)}" y="${H - 8}" font-size="9.5" fill="#8593AE" text-anchor="${i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}">${escAttr(labels[i])}</text>`;
  }

  const dense = n > 18;
  const baseFs = dense ? 10.5 : n > 12 ? 11.5 : n > 6 ? 12.5 : 13.5; // 点位数值字体再大一号
  let defs = '', paths = '', dots = '', valLabels = '', tips = '';
  series.forEach((s, si) => {
    const vals = (s.values || []).map(v => Number(v) || 0);
    const color = s.color || '#4C7DFF';
    const pts = vals.map((v, i) => [X(i), Y(v)]);
    const d = smooth(pts);
    if (area && si === 0) {
      defs += `<linearGradient id="${uid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${color}" stop-opacity=".2"/><stop offset="100%" stop-color="${color}" stop-opacity="0"/></linearGradient>`;
      paths += `<path d="${d} L${X(n - 1).toFixed(2)},${H - pb} L${X(0).toFixed(2)},${H - pb} Z" fill="url(#${uid})"/>`;
    }
    paths += `<path class="chart-line" d="${d}" fill="none" stroke="${color}" stroke-width="${si === 0 ? 2.2 : 1.7}" stroke-linecap="round" stroke-linejoin="round" ${s.dash ? `stroke-dasharray="${s.dash}"` : ''}/>`;

    const active = activeIndex != null && pts[activeIndex] ? pts[activeIndex] : null;
    if (active) {
      dots += `<circle cx="${active[0].toFixed(2)}" cy="${active[1].toFixed(2)}" r="6.5" fill="${color}" fill-opacity=".14"/><circle cx="${active[0].toFixed(2)}" cy="${active[1].toFixed(2)}" r="3.2" fill="${color}" stroke="#FAF7EF" stroke-width="1.6"/>`;
    }

    const lastEdges = [-Infinity, -Infinity];
    pts.forEach((p, i) => {
      const v = vals[i];
      const isLast = i === n - 1;
      const r = isLast ? 3.9 : (n > 24 ? 2.1 : 2.6);
      dots += `<circle class="chart-pt${isLast ? ' is-last' : ''}" cx="${p[0].toFixed(2)}" cy="${p[1].toFixed(2)}" r="${r}" fill="#FFFFFF" stroke="${color}" stroke-width="${isLast ? 2 : 1.7}"/>`;

      // 每个点位直接标注数值
      const txt = yfmt(v);
      const fs = isLast && lastLabel ? baseFs + 1.4 : baseFs;
      const approxW = Math.max(6, txt.length * fs * 0.62);
      const anchor = i === 0 ? 'start' : isLast ? 'end' : 'middle';
      let lx;
      if (anchor === 'start') lx = Math.max(pl, Math.min(W - pr - approxW, p[0] - 1));
      else if (anchor === 'end') lx = Math.min(W - pr, Math.max(pl + approxW, p[0] + 1));
      else lx = Math.max(pl + approxW / 2, Math.min(W - pr - approxW / 2, p[0]));
      const left = anchor === 'start' ? lx : anchor === 'end' ? lx - approxW : lx - approxW / 2;
      const right = left + approxW;
      let tier = 0;
      if (left < lastEdges[0] + 4) tier = 1;
      lastEdges[tier] = right;
      const off = tier === 0 ? -8 : -19;
      const strong = (isLast && lastLabel) || si === 0;
      valLabels += `<text class="pt-val${isLast && lastLabel ? ' is-last' : ''}" x="${lx.toFixed(1)}" y="${(p[1] + off).toFixed(1)}" text-anchor="${anchor}" font-size="${fs.toFixed(1)}" font-family="Songti SC, serif" font-weight="${strong ? 600 : 500}" fill="${v === 0 ? '#A6B4CB' : color}" stroke="#FFFFFF" stroke-width="2.4" paint-order="stroke" stroke-linejoin="round">${escAttr(txt)}</text>`;

      // 悬浮即时提示（不依赖浏览器原生 title 延迟）
      const tipTxt = `${labels[i]}${s.name ? ' · ' + s.name : ''} ${yuanExact(v)}`;
      const tw = Math.min(W - 16, tipTxt.length * 6.2 + 18);
      const tx = Math.max(pl + tw / 2, Math.min(W - pr - tw / 2, p[0]));
      const ty = p[1] - 26 < 24 ? Math.min(H - 10, p[1] + 26) : p[1] - 26;
      const hitR = Math.max(5, Math.min(13, n > 1 ? (W - pl - pr) / (n - 1) * 0.5 : 14));
      tips += `<g class="pt-g"><circle class="chart-hit" cx="${p[0].toFixed(2)}" cy="${p[1].toFixed(2)}" r="${hitR.toFixed(1)}" fill="transparent" aria-label="${escAttr(tipTxt)}"/><g class="pt-tip" transform="translate(${tx.toFixed(1)},${ty.toFixed(1)})" aria-hidden="true"><rect x="${(-tw / 2).toFixed(1)}" y="-17" width="${tw.toFixed(1)}" height="23" rx="7.5" fill="#1D2D4D" opacity=".94"/><text x="0" y="-1.5" text-anchor="middle" font-size="10" fill="#FFFFFF" font-weight="600">${escAttr(tipTxt)}</text></g></g>`;
    });
  });

  let refSvg = '';
  if (reference != null && Number.isFinite(Number(reference))) {
    const ry = Y(Number(reference));
    refSvg = `<line x1="${pl}" y1="${ry.toFixed(1)}" x2="${W - pr}" y2="${ry.toFixed(1)}" stroke="#FFA940" stroke-width="1.4" stroke-dasharray="5 5"/>${referenceLabel ? `<text x="${W - pr - 2}" y="${(ry - 5).toFixed(1)}" text-anchor="end" font-size="9.5" fill="#F09A2E">${escAttr(referenceLabel)}</text>` : ''}`;
  }

  return `<div class="chart-box"><svg class="line-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="趋势图"><defs>${defs}</defs>${grid}${refSvg}${xlab}${paths}${dots}${valLabels}${tips}</svg></div>`;
}

/**
 * 财富增长瀑布（数据单位为分）
 */
export function waterfallChart(items = []) {
  const W = 680, H = 232, pl = 8, pr = 8, pt = 28, pb = 48;
  if (!items.length) return '';
  let running = 0;
  const steps = [];
  items.forEach(it => {
    const v = Number(it.value_cents) || 0;
    if (it.type === 'total') {
      steps.push({ ...it, bottom: v, top: v, start: v, end: v, isTotal: true });
      running = v;
    } else {
      const start = running;
      const end = running + v;
      steps.push({ ...it, bottom: Math.min(start, end), top: Math.max(start, end), start, end, isTotal: false });
      running = end;
    }
  });
  const lows = steps.map(s => s.isTotal ? s.top : Math.min(s.bottom, s.top));
  const highs = steps.map(s => s.isTotal ? s.top : Math.max(s.bottom, s.top));
  let lo = Math.min(...lows), hi = Math.max(...highs);
  if (hi === lo) { hi += 1; lo -= 1; }
  const pad = (hi - lo) * 0.16;
  lo -= pad; hi += pad * 0.9;
  const n = steps.length;
  const gap = 18;
  const bw = Math.min(86, (W - pl - pr - gap * (n - 1)) / n);
  const totalW = bw * n + gap * (n - 1);
  const startX = (W - totalW) / 2;
  const Y = v => pt + (H - pt - pb) * (1 - (v - lo) / (hi - lo));
  const colorOf = (s) => s.isTotal ? '#4C7DFF' : (Number(s.value_cents) >= 0 ? '#22C7B8' : '#FF7A9C');

  let grid = '';
  for (let k = 1; k <= 3; k++) {
    const v = lo + (hi - lo) * (k / 4);
    const y = Y(v);
    grid += `<line x1="${pl}" y1="${y.toFixed(1)}" x2="${W - pr}" y2="${y.toFixed(1)}" stroke="#E3EAF6" stroke-width="1" stroke-dasharray="2 5"/>`;
  }
  let bars = '', labels = '', conns = '';
  steps.forEach((s, i) => {
    const x = startX + i * (bw + gap);
    const yTop = Y(s.isTotal ? s.top : s.top);
    const yBottom = Y(s.isTotal ? lo : s.bottom);
    const h = Math.max(2, yBottom - yTop);
    bars += `<rect class="wf-bar${s.isTotal ? ' is-total' : ''}" x="${x.toFixed(1)}" y="${yTop.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="5" fill="${colorOf(s)}" opacity="${s.isTotal ? 0.96 : 0.9}"><title>${escAttr(s.label)} ${escAttr((Number(s.value_cents) / 1000000).toFixed(1))} 万</title></rect>`;
    const vWan = Number(s.value_cents) / 1000000;
    const valTxt = s.isTotal ? vWan.toFixed(1) : `${vWan > 0 ? '+' : vWan < 0 ? '−' : ''}${Math.abs(vWan).toFixed(1)}`;
    labels += `<text x="${(x + bw / 2).toFixed(1)}" y="${(yTop - 8).toFixed(1)}" text-anchor="middle" font-size="11.5" font-family="Songti SC, serif" font-weight="600" fill="${s.isTotal ? '#4C7DFF' : Number(s.value_cents) >= 0 ? '#2A9D8F' : '#E8668A'}">${valTxt}</text>`;
    labels += `<text x="${(x + bw / 2).toFixed(1)}" y="${H - 25}" text-anchor="middle" font-size="10.5" fill="#3D4C68">${escAttr(s.label)}</text>`;
    if (s.sub) labels += `<text x="${(x + bw / 2).toFixed(1)}" y="${H - 10}" text-anchor="middle" font-size="9" fill="#8593AE">${escAttr(s.sub)}</text>`;
    if (i > 0) {
      const prev = steps[i - 1];
      const prevX = startX + (i - 1) * (bw + gap) + bw;
      const curX = x;
      const level = Y(prev.end);
      const level2 = Y(s.isTotal ? s.top : s.start);
      conns += `<path d="M${prevX.toFixed(1)},${level.toFixed(1)} L${curX.toFixed(1)},${level2.toFixed(1)}" stroke="#D5DFEF" stroke-width="1" stroke-dasharray="3 4" fill="none"/>`;
    }
  });
  return `<div class="chart-box"><svg class="line-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="财富增长瀑布">${grid}${conns}${bars}${labels}</svg></div>`;
}

/**
 * 南丁格尔玫瑰图：等角扇区，半径按数值平方根映射，使扇区面积与占比近似成正比。
 * rows: [{ name, value, color }]
 */
export function roseChart(rows = [], opts = {}) {
  const W = 360, H = 288, cx = 180, cy = 144, R = 112, r0 = 12;
  const valid = rows.map(r => ({ ...r, _v: Math.max(0, Number(r.value) || 0) }))
    .filter(r => r._v > 0).sort((a, b) => b._v - a._v);
  if (!valid.length) {
    return `<div class="empty" style="padding:34px 0"><b>暂无配置数据</b><p>添加目标权重后，这里会显示玫瑰图。</p></div>`;
  }
  const total = valid.reduce((s, r) => s + r._v, 0);
  const max = Math.max(...valid.map(r => r._v), 1);
  const n = valid.length;
  const step = (Math.PI * 2) / n;
  const gap = Math.min(step * 0.08, 0.035);
  let paths = '';
  valid.forEach((r, i) => {
    const a0 = -Math.PI / 2 + i * step + gap / 2;
    const a1 = -Math.PI / 2 + (i + 1) * step - gap / 2;
    const rr = r0 + (R - r0) * Math.sqrt(r._v / max);
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const p = (rad, ang) => [cx + rad * Math.cos(ang), cy + rad * Math.sin(ang)];
    const [x0, y0] = p(r0, a0), [x1, y1] = p(rr, a0), [x2, y2] = p(rr, a1), [x3, y3] = p(r0, a1);
    const d = `M${x0.toFixed(2)},${y0.toFixed(2)} L${x1.toFixed(2)},${y1.toFixed(2)} A${rr.toFixed(2)},${rr.toFixed(2)} 0 ${large} 1 ${x2.toFixed(2)},${y2.toFixed(2)} L${x3.toFixed(2)},${y3.toFixed(2)} A${r0},${r0} 0 ${large} 0 ${x0.toFixed(2)},${y0.toFixed(2)} Z`;
    const pct = total ? r._v / total * 100 : 0;
    paths += `<path class="rose-seg" d="${d}" fill="${r.color || '#4C7DFF'}" tabindex="0" role="img" aria-label="${escAttr(r.name || '')} ${pct.toFixed(1)}%"><title>${escAttr(r.name || '')} ${pct.toFixed(1)}%</title></path>`;
  });
  let rings = '';
  [0.33, 0.66, 1].forEach(t => {
    const rad = r0 + (R - r0) * t;
    rings += `<circle cx="${cx}" cy="${cy}" r="${rad.toFixed(1)}" fill="none" stroke="#E3EAF6" stroke-width="1" stroke-dasharray="2 5"/>`;
  });
  return `<div class="chart-box rose-box"><svg class="rose-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="南丁格尔玫瑰图"><g>${rings}${paths}</g><circle cx="${cx}" cy="${cy}" r="${r0 - 3}" fill="#fff" stroke="#E3EAF6" stroke-width="1"/></svg></div>`;
}

function heatShort(cents) {
  const v = (Number(cents) || 0) / 100;
  if (Math.abs(v) >= 10000) return `${(v / 10000).toFixed(v >= 100000 ? 0 : 1)}万`;
  return String(Math.round(v));
}

function periodHeatHTML(cal) {
  const cells = Array.isArray(cal.cells) ? cal.cells : [];
  if (!cells.length) return '';
  const maxExp = Math.max(1, ...cells.map(c => Number(c.expense_cents) || 0));
  const cols = cal.gran === 'month' ? 4 : Math.min(3, cells.length);
  const items = cells.map(c => {
    const inc = Number(c.income_cents) || 0, exp = Number(c.expense_cents) || 0;
    const ratio = exp > 0 ? Math.sqrt(exp / maxExp) : 0;
    const alpha = exp > 0 ? (0.08 + ratio * 0.38).toFixed(3) : 0;
    const cls = ['cal-cell', 'cal-pcell', exp > 0 ? 'has-exp' : '', inc > 0 ? 'has-inc' : '', c.is_today ? 'today' : '', c.future ? 'future' : ''].filter(Boolean).join(' ');
    const tip = `${c.label}${c.sub ? `（${c.sub}）` : ''} · 支出 ${yuanExact(exp)}${inc ? ` · 收入 ${yuanExact(inc)}` : ''}${c.net_cents ? ` · 结余 ${yuanExact(c.net_cents)}` : ''}`;
    return `<div class="${cls}" style="${exp > 0 ? `background:rgba(76,125,255,${alpha})` : ''}" title="${escAttr(tip)}">
      <div class="cp-head"><b class="cd">${escAttr(c.label)}</b>${c.sub ? `<small>${escAttr(c.sub)}</small>` : ''}</div>
      <div class="cp-nums"><span class="ce money${exp > 0 ? '' : ' zero'}">${exp > 0 ? '-' : ''}${heatShort(exp)}</span>${inc > 0 ? `<span class="ci money">+${heatShort(inc)}</span>` : ''}</div>
    </div>`;
  }).join('');
  const foot = `<div class="cal-foot">
      <span class="cal-leg"><i class="l0"></i><i class="l1"></i><i class="l2"></i><i class="l3"></i><span>支出由少到多</span></span>
      <span class="cal-net">合计收支 <b class="money up">+${heatShort(cal.total_income_cents || 0)}</b> / <b class="money down">-${heatShort(cal.total_expense_cents || 0)}</b></span>
    </div>`;
  return `<div class="cal-heat period" role="img" aria-label="收支日历"><div class="cal-period-grid" style="--cal-cols:${cols}">${items}</div>${foot}</div>`;
}

/**
 * 收支日历热力图。
 * day：{ days:[{date, day, income_cents, expense_cents, net_cents, future, is_today}], first_weekday }
 * week/month/year：{ granules: cells:[{label, sub, income_cents, expense_cents, net_cents, future, is_today}] }
 */
export function calendarHeatHTML(cal, opts = {}) {
  if (!cal) return '';
  if (!Array.isArray(cal.days) || !cal.days.length) return Array.isArray(cal.cells) ? periodHeatHTML(cal) : '';
  const compact = !!opts.compact;
  const maxExp = Math.max(1, ...cal.days.map(d => Number(d.expense_cents) || 0));
  const WD = ['一', '二', '三', '四', '五', '六', '日'];
  const blanks = Array.from({ length: Math.max(0, Math.min(6, Number(cal.first_weekday) || 0)) }, () => '<span class="cal-blank" aria-hidden="true"></span>').join('');
  const cells = cal.days.map(d => {
    const inc = Number(d.income_cents) || 0, exp = Number(d.expense_cents) || 0;
    const ratio = exp > 0 ? Math.sqrt(exp / maxExp) : 0;
    const alpha = exp > 0 ? (0.08 + ratio * 0.38).toFixed(3) : 0;
    const cls = ['cal-cell', exp > 0 ? 'has-exp' : '', inc > 0 ? 'has-inc' : '', d.is_today ? 'today' : '', d.future ? 'future' : ''].filter(Boolean).join(' ');
    const tip = `${d.date} · 支出 ¥${(exp / 100).toFixed(2)}${inc ? ` · 收入 ¥${(inc / 100).toFixed(2)}` : ''}${d.net_cents ? ` · 结余 ¥${(d.net_cents / 100).toFixed(2)}` : ''}`;
    const body = compact
      ? `<span class="cd">${d.day}</span>${exp > 0 ? `<span class="ce money">-${heatShort(exp)}</span>` : (d.future ? '' : '<span class="ce zero">0</span>')}`
      : `<span class="cd">${d.day}</span>${exp > 0 ? `<span class="ce money">-${heatShort(exp)}</span>` : ''}${inc > 0 ? `<span class="ci money">+${heatShort(inc)}</span>` : ''}`;
    return `<div class="${cls}" style="${exp > 0 ? `background:rgba(76,125,255,${alpha})` : ''}" title="${escAttr(tip)}">${body}</div>`;
  }).join('');
  const grid = `<div class="cal-grid">${WD.map(w => `<span class="cal-wd">${w}</span>`).join('')}${blanks}${cells}</div>`;
  if (compact) return `<div class="cal-heat compact" aria-label="本月每日支出热力图">${grid}</div>`;
  const foot = `<div class="cal-foot">
      <span class="cal-leg"><i class="l0"></i><i class="l1"></i><i class="l2"></i><i class="l3"></i><span>支出由少到多</span></span>
      <span class="cal-net">本月收支 <b class="money up">+${heatShort(cal.total_income_cents)}</b> / <b class="money down">-${heatShort(cal.total_expense_cents)}</b></span>
    </div>`;
  return `<div class="cal-heat" role="img" aria-label="本月收支日历热力图">${grid}${foot}</div>`;
}
