/* Крипто-модуль: ищет переводы на кошельки, похожие по сумме и времени на поступления подозрительных счетов. */
(function (root) {
  const P = root.TraceParse || require('./parse.js'), HOURS = 3, KEEP = 0.93;
  const NEED = ['tx_hash', 'timestamp', 'wallet_from', 'wallet_to', 'amount_kzt'];
  const DEMO = `tx_hash,timestamp,wallet_from,wallet_to,amount_kzt
0xdemo01,2026-11-12 11:20:00,WALLET_SHOP,WALLET_A19,42000
0xdemo02,2026-11-15 16:12:00,WALLET_EXCH,WALLET_M01,665000
0xdemo03,2026-11-15 18:40:00,WALLET_EXCH,WALLET_B77,120000
0xdemo04,2026-11-18 21:25:00,WALLET_EXCH,WALLET_M01,561000
0xdemo05,2026-11-20 09:05:00,WALLET_C31,WALLET_A19,15500
0xdemo06,2026-11-21 13:20:00,WALLET_EXCH,WALLET_M02,402000
0xdemo07,2026-11-23 10:00:00,WALLET_EXCH,WALLET_B77,88000
0xdemo08,2026-11-24 14:02:00,WALLET_EXCH,WALLET_M01,396500
0xdemo09,2026-11-27 17:45:00,WALLET_C31,WALLET_D05,230000
`;
  function parse(text) {
    const { header, rows } = P.table(text), missing = NEED.filter(n => !header.includes(n));
    if (missing.length) return { ok: false, message: 'Не хватает колонок: ' + missing.join(', ') };
    const at = k => header.indexOf(k), list = []; let bad = 0;
    for (const r of rows) { const e = { hash: r[at('tx_hash')], t: P.parseTime(r[at('timestamp')] || ''), from: r[at('wallet_from')], to: r[at('wallet_to')], amount: P.parseAmount(r[at('amount_kzt')] || '') }; if (e.t && e.amount > 0) list.push(e); else bad++; }
    return { ok: true, list, bad };
  }
  /** Сравниваем только с операциями высокого риска: иначе случайных совпадений слишком много. */
  function match(a, list) {
    const hits = [];
    for (const c of list) {
      const near = a.tx.filter(e => a.res.get(e.id).level === 'high' && c.t > e.t && c.t - e.t <= HOURS * 36e5 && c.amount <= e.amount && c.amount >= e.amount * KEEP).sort((p, q) => q.t - p.t)[0];
      if (near) hits.push({ bank: near, crypto: c, share: c.amount / near.amount });
    }
    const wallets = {}; hits.forEach(h => { (wallets[h.crypto.to] = wallets[h.crypto.to] || []).push(h); });
    return { hits, wallets };
  }
  const api = { parse, match, DEMO };
  if (typeof module !== 'undefined') module.exports = api; else root.TraceCrypto = api;
})(this);
