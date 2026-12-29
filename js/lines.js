/* Схемы в виде линий метро: счёт это станция, перевод это перегон. */
(function (root) {
  const E = root.TraceEngine;
  const COLOR = { chain: 'var(--red)', split: 'var(--amber)', cycle: 'var(--blue)', collect: 'var(--green)', threshold: 'var(--ink)', night: 'var(--violet)', travel: 'var(--slate)', transit: 'var(--red)' };
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const short = id => { const m = /(\d{3,})$/.exec(id); return m ? (m[1].length > 5 ? '…' + m[1].slice(-4) : m[1]) : id.length > 7 ? id.slice(0, 6) + '…' : id; };
  const brief = n => n >= 1e6 ? (n / 1e6).toFixed(1).replace('.0', '').replace('.', ',') + '\u00a0млн' : Math.round(n / 1000) + 'к';

  const node = (x, y, id, o = {}) => `<g class="node" tabindex="0" role="button" data-acc="${esc(id)}" aria-label="Счёт ${esc(id)}"><rect x="${x - 22}" y="${y - 20}" width="44" height="46" style="fill:transparent;stroke:none"/>${o.end ? `<rect x="${x - 8}" y="${y - 8}" width="16" height="16"/>` : `<circle cx="${x}" cy="${y}" r="${o.r || 9}"/>`}${o.label === false ? '' : `<text x="${x}" y="${y + (o.up ? -18 : 28)}" text-anchor="${o.anchor || 'middle'}">${esc(short(id))}</text>`}</g>`;
  const track = (d, c, w = 8) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
  const sum = (x, y, t, a = 'middle') => `<text class="sum" x="${x}" y="${y}" text-anchor="${a}">${esc(t)}</text>`;

  /** SVG одной схемы шириной w. big рисует её крупно для первого экрана. */
  function draw(s, w, big) {
    const c = COLOR[s.type], L = 24, R = w - 24, lw = big ? 14 : 8, r = big ? 13 : 9; let h = 120, out = '';
    if (s.type === 'chain' || s.type === 'transit') {
      const n = s.nodes.length, gap = (R - L) / (n - 1), y0 = big ? 40 : 34, y1 = y0 + (big ? Math.max(34, Math.min(56, gap * .55)) : 34), d = y1 - y0, k = L + Math.max(gap / 2 - d / 2, r + 2);
      out = track(`M${L} ${y0}H${k}L${k + d} ${y1}H${R}`, c, lw);
      s.nodes.forEach((id, i) => { out += node(L + gap * i, i ? y1 : y0, id, { end: i === n - 1, r, up: !i }); });
      s.tx.forEach((e, i) => { out += i ? sum(L + gap * (i + .5), y1 - (big ? 18 : 14), brief(e.amount)) : sum(L + gap * .5 + 14, y0 - 2, brief(e.amount), 'start'); });
      h = y1 + 44;
    } else if (s.type === 'cycle') {
      const n = s.nodes.length, x0 = L, x1 = Math.min(R, 400), y0 = 40, y1 = 108;
      const at = n === 3 ? [[x0 + 40, y0], [x1 - 40, y0], [(x0 + x1) / 2, y1]] : [];
      if (n !== 3) { const top = Math.ceil(n / 2), bot = n - top; for (let i = 0; i < top; i++) at.push([x0 + 40 + (x1 - x0 - 80) * (top > 1 ? i / (top - 1) : .5), y0]); for (let i = 0; i < bot; i++) at.push([x1 - 40 - (x1 - x0 - 80) * (bot > 1 ? i / (bot - 1) : .5), y1]); }
      out = track(`M${x0 + 34} ${y0}H${x1 - 34}L${x1} ${y0 + 34}L${x1 - 34} ${y1}H${x0 + 34}L${x0} ${y0 + 34}Z`, c, lw);
      const mx = (x0 + x1) / 2; out += `<path d="M${mx - 5} ${y0 - 9}l9 9l-9 9" fill="none" stroke="var(--bg)" stroke-width="3"/>`;
      out += sum(mx, (y0 + y1) / 2 + 5, brief(s.tx[0].amount) + ' → ' + brief(s.tx[s.tx.length - 1].amount));
      at.forEach(([x, y], i) => { out += node(x, y, s.nodes[i], { up: y === y0 }); }); h = 146;
    } else if (s.type === 'split') {
      const y = 74, x1 = L + (R - L) * .26, x3 = L + (R - L) * .74, m = s.mids.length, xm = (x1 + x3) / 2, dy = 44;
      out = track(`M${L} ${y}H${x1}`, c, lw) + track(`M${x3} ${y}H${R}`, c, lw);
      const ys = s.mids.map((_, i) => y + (i - (m - 1) / 2) * Math.min(dy, 100 / (m - 1)));
      ys.forEach(v => { const q = Math.abs(v - y); out += track(`M${x1} ${y}L${x1 + q} ${v}H${x3 - q}L${x3} ${y}`, c, lw - 3); });
      out += sum((L + x1) / 2, y - 14, brief(s.tx[0].amount)) + node(L, y, s.nodes[0]) + node(x1, y, s.hub);
      s.mids.forEach((id, i) => { out += node(xm, ys[i], id, { r: 7, label: false }) + `<text x="${xm + 13}" y="${ys[i] - 8}">${esc(short(id))}</text>`; });
      out += node(R, y, s.end, { end: true }); h = 142;
    } else if (s.type === 'collect' || s.type === 'night') {
      const flip = s.type === 'night', side = flip ? s.nodes.slice(1) : s.nodes.slice(0, -2), n = side.length, y0 = 34, y1 = 74, d = y1 - y0;
      const X = x => flip ? w - x : x, xh = flip ? R : L + (R - L) * .82, step = (xh - d - 16 - L) / Math.max(1, n - 1);
      side.forEach((id, i) => { const x = L + step * i; out += track(`M${X(x)} ${y0}L${X(x + d)} ${y1}H${X(xh)}`, c, 5); });
      if (!flip) out += track(`M${xh} ${y1}H${R}`, c, lw);
      side.forEach((id, i) => { out += node(X(L + step * i), y0, id, { r: 6, label: false }) + (step > 40 ? `<text x="${X(L + step * i)}" y="${y0 - 14}" text-anchor="middle">${esc(short(id))}</text>` : ''); });
      if (!flip && step <= 40) out += sum(L, 14, n + ' отправителей', 'start');
      out += flip ? node(L, y1, s.hub) : node(xh, y1, s.hub) + node(R, y1, s.end, { end: true }); h = 116;
      out += flip ? sum(R, y1 + 28, E.hm(s.tx[0].t) + ', ' + brief(E.sum(s.tx)), 'end') : sum(xh - 34, y1 + 28, brief(s.out.amount), 'end');
    } else if (s.type === 'threshold') {
      const n = Math.min(s.tx.length, 8), y = 56, g = 9;
      for (let i = 0; i < n; i++) { const v = y + (i - (n - 1) / 2) * g, q = Math.abs(v - y); out += track(`M${L} ${y}H${L + 16}L${L + 16 + q} ${v}H${R - 16 - q}L${R - 16} ${y}H${R}`, c, 4); }
      out += sum(w / 2, 16, s.tx.length + ' × чуть меньше ' + brief(s.limit)) + node(L, y, s.nodes[0]) + node(R, y, s.nodes[1], { end: true }); h = 100;
    } else if (s.type === 'travel') {
      const y = 48; out = `<path d="M${L} ${y}H${R}" stroke="${c}" stroke-width="8" stroke-dasharray="2 14" stroke-linecap="round"/>`;
      out += `<circle class="st" cx="${L}" cy="${y}" r="9"/><circle class="st" cx="${R}" cy="${y}" r="9"/>` + `<text x="${L - 9}" y="${y + 30}">${esc(s.prev.city)}, ${E.hm(s.prev.t)}</text><text x="${R + 9}" y="${y + 30}" text-anchor="end">${esc(s.tx[0].city)}, ${E.hm(s.tx[0].t)}</text>` + sum(w / 2, y - 18, s.km + ' км за ' + E.span(s.tx[0].t - s.prev.t)); h = 92;
    }
    return `<svg class="metro${big ? ' big' : ''}" viewBox="0 0 ${w} ${h}" height="${h}" role="group" aria-label="${esc(s.title)}"><g class="${big ? 'big' : ''}">${out}</g></svg>`;
  }
  root.TraceLines = { draw, COLOR, esc, short, brief };
})(this);
