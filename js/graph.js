/* Граф соседей счёта: выбор узлов, раскладка силами, координаты для SVG и PDF. */
(function (root) {
  const E = root.TraceEngine;
  const LIMIT = { first: 26, total: 46 };

  /** depth 1 или 2: соседи на столько шагов. depth 0: все участники схем этого счёта. */
  function neighbourhood(a, id, depth, onlySuspicious, chosen) {
    const bad = e => a.res.get(e.id).level === 'high', ok = e => !onlySuspicious || bad(e);
    const near = x => { const m = new Map(); const acc = a.accounts.get(x); for (const e of [...acc.out, ...acc.in]) if (ok(e)) { const o = e.from === x ? e.to : e.from; const v = m.get(o) || { id: o, w: 0 }; v.w += (bad(e) ? 1e9 : 0) + e.amount; m.set(o, v); } m.delete(x); return [...m.values()].sort((p, q) => q.w - p.w).map(v => v.id); };
    const level = new Map([[id, 0]]); let hidden = 0;
    if (depth === -1) { level.clear(); const list = [...chosen].map(n => a.accounts.get(n)).sort((p, q) => q.score - p.score); list.slice(0, 60).forEach(x => level.set(x.id, x.id === id ? 0 : 1)); hidden = Math.max(0, list.length - 60); }
    else if (depth === 0) a.accounts.get(id).schemes.forEach(s => s.nodes.forEach(n => { if (!level.has(n)) level.set(n, 1); }));
    else {
      const ones = near(id); hidden += Math.max(0, ones.length - LIMIT.first);
      ones.slice(0, LIMIT.first).forEach(n => level.set(n, 1));
      if (depth === 2) {
        const seconds = [...level.keys()].slice(1).filter(n => !a.accounts.get(n).merchant).map(near); // магазин связал бы граф со всеми
        const skipped = new Set();
        for (let i = 0; seconds.some(s => i < s.length); i++) for (const s of seconds) if (s[i] && !level.has(s[i])) { if (level.size < LIMIT.total) level.set(s[i], 2); else skipped.add(s[i]); }
        hidden += [...skipped].filter(n => !level.has(n)).length;
      }
    }
    const pair = new Map();
    for (const e of a.tx) if (level.has(e.from) && level.has(e.to) && e.from !== e.to && ok(e)) {
      const k = e.from + '\n' + e.to, v = pair.get(k) || { from: e.from, to: e.to, tx: [], bad: false }; v.tx.push(e); v.bad = v.bad || bad(e); pair.set(k, v);
    }
    return { nodes: [...level].map(([n, d]) => ({ id: n, d, acc: a.accounts.get(n) })), edges: [...pair.values()], hidden };
  }

  function layout(g, w, h) {
    const n = g.nodes, at = new Map(), cx = w / 2, cy = h / 2; let i = 0;
    for (const v of n) { const ring = v.d === 0 ? 0 : v.d === 1 ? .25 : .42, ang = i++ * 2.39996; v.x = cx + Math.cos(ang) * w * ring; v.y = cy + Math.sin(ang) * h * ring; at.set(v.id, v); }
    const k = Math.sqrt(w * h / Math.max(4, n.length)) * .62;
    for (let step = 0; step < 320; step++) {
      const heat = Math.max(1, 26 * (1 - step / 320));
      for (const v of n) { v.fx = (cx - v.x) * .07; v.fy = (cy - v.y) * .09; }
      for (let p = 0; p < n.length; p++) for (let q = p + 1; q < n.length; q++) {
        let dx = n[p].x - n[q].x, dy = n[p].y - n[q].y, d = Math.hypot(dx, dy) || .1; const f = k * k / d / d * (d < 46 ? 3 : 1) * .9;
        n[p].fx += dx * f; n[p].fy += dy * f; n[q].fx -= dx * f; n[q].fy -= dy * f;
      }
      for (const e of g.edges) { const s = at.get(e.from), t = at.get(e.to), dx = t.x - s.x, dy = t.y - s.y, d = Math.hypot(dx, dy) || .1, f = d / k * .8; s.fx += dx * f * .5; s.fy += dy * f * .5; t.fx -= dx * f * .5; t.fy -= dy * f * .5; }
      for (const v of n) { const m = Math.hypot(v.fx, v.fy) || 1, c = Math.min(heat, m) / m; v.x = Math.min(w - 28, Math.max(28, v.x + v.fx * c)); v.y = Math.min(h - 28, Math.max(28, v.y + v.fy * c)); }
    }
    const both = new Set(g.edges.map(e => e.from + '\n' + e.to));
    for (const e of g.edges) {
      const s = at.get(e.from), t = at.get(e.to), d = Math.hypot(t.x - s.x, t.y - s.y) || 1, ux = (t.x - s.x) / d, uy = (t.y - s.y) / d, bend = both.has(e.to + '\n' + e.from) ? 16 : 0;
      e.p = [s.x + ux * 20, s.y + uy * 20, (s.x + t.x) / 2 - uy * bend, (s.y + t.y) / 2 + ux * bend, t.x - ux * 26, t.y - uy * 26];
      e.width = Math.min(6, 1.2 + Math.log10(E.sum(e.tx) / 1000 + 1) * 1.1); e.sum = E.sum(e.tx);
    }
    return g;
  }
  root.TraceGraph = { neighbourhood, layout };
})(this);
