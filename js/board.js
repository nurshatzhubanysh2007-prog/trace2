/* Доска связей: человек сам соединяет счета, а движок проверяет его догадку.
   Пробные переводы живут только здесь: в оценки файла и results.csv они не попадают. */
(function (root) {
  const E = root.TraceEngine || require('./engine.js');

  /** links: [{from, to, own:[операции]}] -> {status, rows, focus, elsewhere, analysis, trial}
      status: high, mid, low или none (между счетами нет ни одного перевода). */
  function check(a, links) {
    const own = links.flatMap(l => l.own), b = own.length ? E.analyze([...a.tx, ...own]) : a, res = e => b.res.get(e.id);
    const rows = links.map(l => {
      const tx = b.tx.filter(e => e.from === l.from && e.to === l.to).sort((p, q) => res(q).score - res(p).score);
      return { link: l, tx, top: tx[0] || null, level: tx.length ? res(tx[0]).level : 'none', back: a.tx.filter(e => e.from === l.to && e.to === l.from).length };
    });
    const status = ['high', 'mid', 'low', 'none'].find(s => rows.some(r => r.level === s)) || 'none';
    const ids = E.uniq(links.flatMap(l => [l.from, l.to])), score = id => b.accounts.has(id) ? b.accounts.get(id).score : 0;
    const hot = rows.filter(r => r.level === status && status !== 'low' && status !== 'none');
    const focus = E.uniq(hot.flatMap(r => [r.link.from, r.link.to])).sort((p, q) => score(q) - score(p))[0] || null;
    const seen = new Set(rows.flatMap(r => r.tx.map(e => e.id)));
    const elsewhere = ids.map(id => ({ id, n: b.accounts.has(id) ? [...b.accounts.get(id).out, ...b.accounts.get(id).in].filter(e => !seen.has(e.id) && res(e).level === 'high').length : 0 })).filter(x => x.n);
    return { status, rows, focus, elsewhere, analysis: b, trial: own.length > 0 };
  }

  /** Стартовый набор: пара счетов с обычным переводом и пара с подозрительным, вперемешку. */
  function deal(a, rnd = Math.random) {
    const pick = l => l[Math.floor(rnd() * l.length)], take = level => a.tx.filter(e => a.res.get(e.id).level === level && e.from !== e.to && !a.accounts.get(e.to).merchant);
    const out = []; for (const l of ['low', 'high']) { const list = take(l); if (list.length) { const e = pick(list); out.push(e.from, e.to); } }
    const ids = E.uniq(out).slice(0, 6); for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
    return ids.length ? ids : [...a.accounts.keys()].slice(0, 5);
  }
  const api = { check, deal };
  if (typeof module !== 'undefined') module.exports = api; else root.TraceBoard = api;
})(this);
