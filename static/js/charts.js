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

/**
 * 折线 / 面积图（服务端数据单位为分）
 */
export function lineChart({
  labels = [], series = [], yfmt = v => String(Math.round(v / 100)), height = 238,
  activeIndex = null, reference = null, referenceLabel = '', area = true, lastLabel = true,
  labelEvery = null,
}) {
  const W = 760, H = height, pl = 8, pr = 16, pt = 20, pb = 30;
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

  let defs = '', paths = '', dots = '';
  series.forEach((s, si) => {
    const vals = (s.values || []).map(v => Number(v) || 0);
    const pts = vals.map((v, i) => [X(i), Y(v)]);
    const d = smooth(pts);
    if (area && si === 0) {
      defs += `<linearGradient id="${uid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${s.color || '#4C7DFF'}" stop-opacity=".2"/><stop offset="100%" stop-color="${s.color || '#4C7DFF'}" stop-opacity="0"/></linearGradient>`;
      paths += `<path d="${d} L${X(n - 1).toFixed(2)},${H - pb} L${X(0).toFixed(2)},${H - pb} Z" fill="url(#${uid})"/>`;
    }
    paths += `<path class="chart-line" d="${d}" fill="none" stroke="${s.color || '#4C7DFF'}" stroke-width="${si === 0 ? 2.2 : 1.7}" stroke-linecap="round" stroke-linejoin="round" ${s.dash ? `stroke-dasharray="${s.dash}"` : ''}/>`;
    const last = pts[pts.length - 1];
    const active = activeIndex != null && pts[activeIndex] ? pts[activeIndex] : null;
    dots += `<circle class="chart-dot" cx="${last[0].toFixed(2)}" cy="${last[1].toFixed(2)}" r="${si === 0 ? 3.8 : 3}" fill="#FFFFFF" stroke="${s.color || '#4C7DFF'}" stroke-width="2"/>`;
    if (lastLabel) {
      const ly = last[1] + (si === 0 ? -11 : 15);
      dots += `<text x="${(last[0] - 5).toFixed(2)}" y="${ly.toFixed(2)}" text-anchor="end" font-size="${si === 0 ? 11.5 : 10.5}" font-family="Songti SC, serif" font-weight="${si === 0 ? 600 : 400}" fill="${s.color || '#4C7DFF'}">${escAttr(yfmt(vals[vals.length - 1]))}</text>`;
    }
    if (active) {
      dots += `<circle cx="${active[0].toFixed(2)}" cy="${active[1].toFixed(2)}" r="6" fill="${s.color || '#4C7DFF'}" fill-opacity=".14"/><circle cx="${active[0].toFixed(2)}" cy="${active[1].toFixed(2)}" r="3.2" fill="${s.color || '#4C7DFF'}" stroke="#FAF7EF" stroke-width="1.6"/>`;
    }
    // hover targets
    pts.forEach((p, i) => {
      if (i % Math.max(1, Math.floor(n / 24)) !== 0 && i !== n - 1) return;
      dots += `<circle class="chart-hit" cx="${p[0].toFixed(2)}" cy="${p[1].toFixed(2)}" r="12" fill="transparent"><title>${escAttr(labels[i])} · ${escAttr(s.name || '')} ${escAttr(yfmt(vals[i]))}</title></circle>`;
    });
  });

  let refSvg = '';
  if (reference != null && Number.isFinite(Number(reference))) {
    const ry = Y(Number(reference));
    refSvg = `<line x1="${pl}" y1="${ry.toFixed(1)}" x2="${W - pr}" y2="${ry.toFixed(1)}" stroke="#FFA940" stroke-width="1.4" stroke-dasharray="5 5"/>${referenceLabel ? `<text x="${W - pr - 2}" y="${(ry - 5).toFixed(1)}" text-anchor="end" font-size="9.5" fill="#F09A2E">${escAttr(referenceLabel)}</text>` : ''}`;
  }

  return `<div class="chart-box"><svg class="line-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="趋势图"><defs>${defs}</defs>${grid}${refSvg}${xlab}${paths}${dots}</svg></div>`;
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
