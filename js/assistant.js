/* Справка по счёту: собирается по правилам из посчитанных признаков, без внешних сервисов. */
(function (root) {
  const E = root.TraceEngine || require('./engine.js');

  function facts(a, id) {
    const x = a.accounts.get(id), all = [...x.out, ...x.in].sort((p, q) => p.t - q.t);
    const bad = all.filter(e => a.res.get(e.id).level === 'high').sort((p, q) => a.res.get(q.id).score - a.res.get(p.id).score || q.amount - p.amount);
    const mid = all.filter(e => a.res.get(e.id).level === 'mid');
    const links = {}; for (const e of all) { const o = e.from === id ? e.to : e.from; if (o === id) continue; const l = links[o] = links[o] || { id: o, in: 0, out: 0, bad: 0, n: 0 }; l.n++; l[e.from === id ? 'out' : 'in'] += e.amount; if (a.res.get(e.id).level === 'high') l.bad++; }
    return { x, all, bad, mid, links: Object.values(links).map(l => ({ ...l, score: a.accounts.get(l.id).score, level: a.accounts.get(l.id).level, merchant: a.accounts.get(l.id).merchant })).sort((p, q) => q.bad - p.bad || q.score - p.score || (q.in + q.out) - (p.in + p.out)), inSum: E.sum(x.in), outSum: E.sum(x.out) };
  }

  /** Что проверить: зависит от роли счёта в схеме. Никаких блокировок и обвинений. */
  function advice(a, f) {
    const id = f.x.id, list = [], add = (text, tx) => list.push({ text, tx: tx || [] });
    for (const s of f.x.schemes) {
      const role = s.roles[id], mine = s.tx.filter(e => e.from === id || e.to === id), out = mine.find(e => e.from === id), inn = mine.find(e => e.to === id);
      if (role === 'mule') add('Сравнить поступление и отправку: сколько денег осталось на счёте и кто дал поручение на перевод', [inn, out].filter(Boolean));
      if (role === 'source') add('Связаться с владельцем и спросить, сам ли он сделал перевод: доступ к счёту мог получить посторонний', [out]);
      if (role === 'end') add('Проверить, что стало с деньгами после поступления: в файле дальнейших операций по ним может не быть', [inn]);
      if (role === 'collector') add('Спросить нескольких отправителей, за что они платили, и проверить получателя итогового перевода', [s.out]);
      if (role === 'payer') add('Уточнить у владельца, за что он платил: он может быть пострадавшим', [out]);
      if (role === 'loop') add('Запросить назначение каждого перевода в круге: есть ли сделка или долг, которые его объясняют', s.tx);
      if (role === 'splitter' || role === 'gets') add('Выяснить, почему сумму ' + E.money(E.sum(s.tx)) + ' перевели частями по чуть меньше ' + E.money(s.limit), s.tx.slice(0, 3));
      if (role === 'burst') add('Проверить вход в приложение перед ' + E.hm(s.tx[0].t) + ': новое устройство или смена пароля. Спросить владельца о ночных переводах', s.tx);
      if (role === 'burstTo') add('Проверить, знаком ли получатель с отправителем ' + s.hub, [inn]);
      if (role === 'travel') add('Уточнить, у кого карта: возможна копия карты или дополнительная карта у родственника. Сравнить с операцией ' + s.prev.id, s.tx);
    }
    for (const e of [...f.bad, ...f.mid]) if (!a.res.get(e.id).schemes.length && e.from === id) add('Запросить подтверждение крупного платежа: это может быть обычная покупка', [e]);
    for (const e of f.x.in) if (!a.res.get(e.id).schemes.length && a.res.get(e.id).level === 'high') add('Уточнить у получателя, за что пришли деньги', [e]);
    if (!list.length) add('Срочных проверок нет. Можно посмотреть карточку и граф, чтобы убедиться');
    return list.slice(0, 5);
  }

  /** Короткая справка из 4 частей. */
  function briefing(a, id) {
    const f = facts(a, id), x = f.x;
    const why = x.reasons.map((text, i) => ({ text, scheme: x.items[i] && x.items[i].scheme }));
    return { facts: f, why, tx: f.bad.concat(f.bad.length ? [] : f.mid).slice(0, 6), links: f.links.slice(0, 8), advice: advice(a, f) };
  }

  const api = { facts, briefing };
  if (typeof module !== 'undefined') module.exports = api; else root.TraceAssistant = api;
})(this);
