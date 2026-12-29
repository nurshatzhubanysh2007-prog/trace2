/* Движок риска. Один и тот же код считает оценки в браузере и в scripts/make-results.js,
   поэтому results.csv и интерфейс всегда совпадают. Город, канал и возраст счёта
   сами по себе не дают высокий риск: они только дополняют другие признаки. */
(function (root) {
  const MIN = 60e3, HOUR = 3600e3;
  /* Все пороги и веса в одном месте. */
  const CFG = {
    high: 70, medium: 40,
    bigAmount: 100000,           // меньшие суммы не считаются крупными, см. setScale
    newAccountDays: 35,
    chain: { step: HOUR, keepMin: 0.8, points: 78 },
    transit: { points: 52 },
    split: { step: 1.5 * HOUR, points: 78 },
    cycle: { step: 6 * HOUR, total: 24 * HOUR, keepMin: 0.9, points: 76 },
    collect: { window: 48 * HOUR, senders: 5, out: 0.8, points: 74 },
    threshold: { count: 3, window: 24 * HOUR, gap: 0.02, points: 74 },
    night: { from: 0, to: 6, count: 4, window: 30 * MIN, points: 74 },
    travel: { speed: 250, points: 58 },   // км/ч: быстрее по дороге не доехать
    merchantSenders: 10
  };
  /* Порог крупной суммы рассчитан на обычные переводы в 3–30 тысяч тенге.
     Если в загруженной таблице масштаб другой, берём 10 обычных сумм. */
  let BIG = CFG.bigAmount;
  const setScale = usual => { BIG = usual >= 3000 && usual <= 30000 ? CFG.bigAmount : usual * 10; };
  const CITY = { 'алматы': [43.24, 76.89], 'астана': [51.13, 71.43], 'шымкент': [42.34, 69.6], 'актобе': [50.28, 57.21], 'караганда': [49.8, 73.1], 'уральск': [51.23, 51.37], 'атырау': [47.1, 51.92], 'актау': [43.65, 51.16], 'павлодар': [52.29, 76.95], 'костанай': [53.21, 63.63], 'тараз': [42.9, 71.37], 'кызылорда': [44.85, 65.51], 'семей': [50.41, 80.23], 'петропавловск': [54.87, 69.14], 'кокшетау': [53.28, 69.39], 'талдыкорган': [45.02, 78.37], 'туркестан': [43.3, 68.25], 'усть-каменогорск': [49.95, 82.61] };

  /* ---------- форматирование ---------- */
  const NB = '\u00a0';
  const money = n => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, NB) + NB + '₸';
  const p2 = n => String(n).padStart(2, '0');
  const hm = t => { const d = new Date(t); return p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes()); };
  const day = t => { const d = new Date(t); return p2(d.getUTCDate()) + '.' + p2(d.getUTCMonth() + 1); };
  const stamp = t => day(t) + ' ' + hm(t);
  const plural = (n, a, b, c) => { const x = n % 100, y = n % 10; return n + NB + (x > 10 && x < 20 ? c : y === 1 ? a : y > 1 && y < 5 ? b : c); };
  const span = ms => { const m = Math.round(ms / MIN); return m < 1 ? 'меньше минуты' : m < 90 ? m + NB + 'мин' : m < 2880 ? (m / 60).toFixed(1).replace('.0', '').replace('.', ',') + NB + 'ч' : Math.round(m / 1440) + NB + 'дн.'; };
  const times = r => (r >= 10 ? String(Math.round(r)) : r.toFixed(1).replace('.0', '').replace('.', ',')) + (r < 10 && r % 1 >= 0.05 && r % 1 < 0.95 ? ' раза' : [2, 3, 4].includes(Math.round(r) % 10) && ![12, 13, 14].includes(Math.round(r) % 100) ? ' раза' : ' раз');
  const median = a => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const sum = a => a.reduce((x, e) => x + e.amount, 0);
  const uniq = a => [...new Set(a)];
  const level = s => s >= CFG.high ? 'high' : s >= CFG.medium ? 'mid' : 'low';
  const LEVEL = { high: 'высокий', mid: 'средний', low: 'низкий' };

  function distance(a, b) {
    const p = CITY[a.toLowerCase()], q = CITY[b.toLowerCase()]; if (!p || !q) return 0;
    const r = Math.PI / 180, h = Math.sin((q[0] - p[0]) * r / 2) ** 2 + Math.cos(p[0] * r) * Math.cos(q[0] * r) * Math.sin((q[1] - p[1]) * r / 2) ** 2;
    return Math.round(12742 * Math.asin(Math.sqrt(h)));
  }

  /* ---------- индекс счетов ---------- */
  function buildIndex(tx) {
    const acc = new Map();
    const get = id => { if (!acc.has(id)) acc.set(id, { id, out: [], in: [], ageAt: null }); return acc.get(id); };
    for (const e of tx) { const s = get(e.from); s.out.push(e); s.ageAt = e.age; get(e.to).in.push(e); }
    for (const a of acc.values()) a.merchant = !a.out.length && uniq(a.in.map(e => e.from)).length >= CFG.merchantSenders;
    return acc;
  }

  /* ---------- поиск схем: каждая возвращает {type, tx, roles, title, text} ---------- */

  /** Цепочка посредников: деньги быстро идут A → B → C → …, почти без потерь. */
  function findChains(tx, acc) {
    const big = tx.filter(e => e.amount >= BIG), used = new Set(), found = [];
    const next = e => acc.get(e.to).out.filter(f => f.t > e.t && f.t - e.t <= CFG.chain.step && f.amount <= e.amount && f.amount >= e.amount * CFG.chain.keepMin);
    for (const start of big) {
      if (used.has(start)) continue;
      let best = [];
      (function walk(path, seen) {
        if (path.length > best.length) best = path;
        if (path.length < 12) for (const f of next(path[path.length - 1])) if (!seen.has(f.to)) walk([...path, f], new Set(seen).add(f.to));
      })([start], new Set([start.from, start.to]));
      if (best.length < 2) continue;
      best.forEach(e => used.add(e));
      const nodes = [start.from, ...best.map(e => e.to)], mules = nodes.slice(1, -1), full = best.length > 2;
      const last = best[best.length - 1];
      found.push({
        type: full ? 'chain' : 'transit', tx: best, nodes,
        title: full ? 'Цепочка из ' + mules.length + NB + 'посредников' : 'Транзитный счёт ' + mules[0],
        text: money(start.amount) + ' прошли через ' + plural(mules.length, 'счёт', 'счёта', 'счетов') + ' за ' + span(last.t - start.t) + ', до конца дошло ' + Math.round(last.amount / start.amount * 100) + '%',
        roles: Object.fromEntries(nodes.map((n, i) => [n, i === 0 ? 'source' : i === nodes.length - 1 ? 'end' : 'mule']))
      });
    }
    return found;
  }

  /** Разделение и сбор: сумму делят на несколько счетов и снова собирают на одном. */
  function findSplits(tx, acc) {
    const found = [];
    for (const e of tx) {
      if (e.amount < BIG) continue;
      const parts = acc.get(e.to).out.filter(f => f.t > e.t && f.t - e.t <= CFG.split.step);
      if (parts.length < 2 || uniq(parts.map(f => f.to)).length < 2 || sum(parts) < e.amount * 0.8 || sum(parts) > e.amount) continue;
      const back = {};
      for (const f of parts) for (const g of acc.get(f.to).out)
        if (g.t > f.t && g.t - f.t <= CFG.split.step && g.amount <= f.amount && g.amount >= f.amount * 0.8) (back[g.to] = back[g.to] || []).push(g);
      const joined = Object.values(back).sort((a, b) => b.length - a.length)[0];
      if (!joined || joined.length < 2) continue;
      const all = [e, ...parts, ...joined], end = joined[0].to, last = joined[joined.length - 1];
      const roles = { [e.from]: 'source', [e.to]: 'mule', [end]: 'end' }; parts.forEach(f => { roles[f.to] = 'mule'; });
      found.push({ type: 'split', tx: all, nodes: uniq(all.flatMap(x => [x.from, x.to])), roles, hub: e.to, end, mids: uniq(parts.map(f => f.to)), title: 'Разделили и собрали снова',
        text: money(e.amount) + ' разделили на ' + plural(parts.length, 'перевод', 'перевода', 'переводов') + ' и собрали на ' + end + ' за ' + span(Math.max(...joined.map(g => g.t)) - e.t) });
    }
    return found;
  }

  /** Круговой маршрут: деньги возвращаются на исходный счёт. */
  function findCycles(tx, acc) {
    const found = [], used = new Set();
    for (const start of tx) {
      if (start.amount < BIG || used.has(start)) continue;
      const stack = [[start]]; let hit = null, guard = 0;
      while (stack.length && !hit && guard++ < 5000) {
        const path = stack.pop(), e = path[path.length - 1];
        if (path.length > 8) continue;
        for (const f of acc.get(e.to).out) {
          if (f.t <= e.t || f.t - e.t > CFG.cycle.step || f.t - start.t > CFG.cycle.total || f.amount > e.amount || f.amount < e.amount * CFG.cycle.keepMin) continue;
          if (f.to === start.from) { if (path.length >= 2) { hit = [...path, f]; break; } }
          else if (!path.some(p => p.from === f.to)) stack.push([...path, f]);
        }
      }
      if (!hit) continue;
      hit.forEach(e => used.add(e));
      const nodes = hit.map(e => e.from), last = hit[hit.length - 1];
      found.push({ type: 'cycle', tx: hit, nodes, roles: Object.fromEntries(nodes.map(n => [n, 'loop'])), title: 'Круговой маршрут через ' + plural(nodes.length, 'счёт', 'счёта', 'счетов'),
        text: money(start.amount) + ' обошли круг и за ' + span(last.t - start.t) + ' вернулись на ' + start.from + ': пришло назад ' + money(last.amount) });
    }
    return found;
  }

  /** Счёт-сборщик: много разных отправителей, затем почти всё уходит одним переводом. */
  function findCollectors(tx, acc) {
    const found = [];
    for (const a of acc.values()) for (const o of a.out) {
      if (o.amount < BIG) continue;
      const ins = a.in.filter(e => e.t < o.t && o.t - e.t <= CFG.collect.window), senders = uniq(ins.map(e => e.from));
      const total = sum(ins);
      if (senders.length < CFG.collect.senders || o.amount < total * CFG.collect.out || o.amount > total) continue;
      const roles = { [a.id]: 'collector', [o.to]: 'end' }; senders.forEach(s => { roles[s] = roles[s] || 'payer'; });
      found.push({ type: 'collect', tx: [...ins, o], nodes: [...senders, a.id, o.to], roles, hub: a.id, end: o.to, out: o, title: 'Счёт-сборщик ' + a.id,
        text: plural(senders.length, 'человек перевёл', 'человека перевели', 'человек перевели') + ' ' + money(total) + ', затем ' + Math.round(o.amount / total * 100) + '% ушло на ' + o.to });
    }
    return found;
  }

  /** Ближайшая круглая сумма (1, 2 или 5 с нулями), если до неё не хватает не больше 2%. */
  const roundLimit = x => { const k = 10 ** Math.floor(Math.log10(x)); for (const base of [2 * k, 5 * k, 10 * k]) if (x < base && x >= base * (1 - CFG.threshold.gap)) return base; return 0; };

  /** Дробление: серия переводов одному получателю чуть ниже круглого порога. */
  function findThreshold(tx, acc) {
    const found = [];
    for (const a of acc.values()) {
      const groups = {};
      for (const e of a.out) { const l = roundLimit(e.amount); if (l >= BIG / 2) (groups[e.to + '|' + l] = groups[e.to + '|' + l] || []).push(e); }
      for (const [key, list] of Object.entries(groups)) for (let i = 0; i < list.length;) {
        const run = list.filter((e, j) => j >= i && e.t - list[i].t <= CFG.threshold.window);
        if (run.length >= CFG.threshold.count) {
          const [to, l] = key.split('|');
          found.push({ type: 'threshold', tx: run, nodes: [a.id, to], limit: +l, roles: { [a.id]: 'splitter', [to]: 'gets' }, title: 'Дробление под порог ' + money(+l),
            text: plural(run.length, 'перевод', 'перевода', 'переводов') + ' на ' + to + ' за ' + span(run[run.length - 1].t - run[0].t) + ', все чуть ниже ' + money(+l) + ', вместе ' + money(sum(run)) });
        }
        i += run.length;
      }
    }
    return found;
  }

  const isNight = t => { const h = new Date(t).getUTCHours(); return h >= CFG.night.from && h < CFG.night.to; };

  /** Ночная серия: несколько переводов разным людям за минуты. */
  function findNight(tx, acc) {
    const found = [];
    for (const a of acc.values()) {
      const list = a.out.filter(e => isNight(e.t));
      for (let i = 0; i < list.length;) {
        const run = list.filter((e, j) => j >= i && e.t - list[i].t <= CFG.night.window), to = uniq(run.map(e => e.to));
        if (run.length >= CFG.night.count && to.length >= 3) {
          found.push({ type: 'night', tx: run, nodes: [a.id, ...to], hub: a.id, roles: { [a.id]: 'burst', ...Object.fromEntries(to.map(x => [x, 'burstTo'])) }, title: 'Ночная серия с ' + a.id,
            text: plural(run.length, 'перевод', 'перевода', 'переводов') + ' разным получателям за ' + span(run[run.length - 1].t - run[0].t) + ', начало в ' + hm(run[0].t) + ', всего ' + money(sum(run)) });
          i += run.length;
        } else i++;
      }
    }
    return found;
  }

  /** Карта в двух городах: между операциями меньше времени, чем нужно на дорогу. */
  function findTravel(tx, acc) {
    const found = [], physical = e => e.channel === 'card' || e.channel === 'atm';
    for (const a of acc.values()) {
      const list = a.out.filter(physical);
      for (let i = 1; i < list.length; i++) {
        const e = list[i], p = list[i - 1], km = distance(p.city, e.city), h = (e.t - p.t) / HOUR;
        if (km < 100 || km / Math.max(h, 1 / 60) <= CFG.travel.speed) continue;
        found.push({ type: 'travel', tx: [e], nodes: [a.id, e.to], prev: p, km, roles: { [a.id]: 'travel' }, title: 'Карта ' + a.id + ' в двух городах',
          text: p.city + ' в ' + hm(p.t) + ', через ' + span(e.t - p.t) + ' ' + e.city + '. Между ними ' + km + NB + 'км по прямой' });
        i++; // обратная поездка к привычному городу не новая схема
      }
    }
    return found;
  }

  /* ---------- оценка операции ---------- */
  const SCHEME = {
    chain: { name: 'Цепочка посредников', own: false }, transit: { name: 'Транзитный счёт', own: false },
    split: { name: 'Разделили и собрали', own: true }, cycle: { name: 'Круговой маршрут', own: true },
    collect: { name: 'Счёт-сборщик', own: false }, threshold: { name: 'Дробление под порог', own: false },
    night: { name: 'Ночная серия', own: false }, travel: { name: 'Карта в двух городах', own: true },
    amount: { name: 'Необычная сумма', own: false }
  };
  function schemeReason(s, e) {
    const i = s.tx.indexOf(e);
    switch (s.type) {
      case 'chain': return i === 0 ? 'с этого перевода начинается цепочка: деньги прошли ещё ' + plural(s.tx.length - 1, 'счёт', 'счёта', 'счетов') + ' за ' + span(s.tx[s.tx.length - 1].t - e.t)
        : 'шаг ' + (i + 1) + ' из ' + s.tx.length + ' в цепочке: ' + e.from + ' переслал ' + Math.round(e.amount / s.tx[i - 1].amount * 100) + '% денег через ' + span(e.t - s.tx[i - 1].t) + ' после получения';
      case 'transit': return 'деньги пришли на ' + s.nodes[1] + ' и почти полностью ушли дальше через ' + span(s.tx[1].t - s.tx[0].t);
      case 'split': return 'часть схемы: ' + money(s.tx[0].amount) + ' разделили между ' + s.mids.length + NB + 'счетами и снова собрали на ' + s.end;
      case 'cycle': return 'шаг ' + (i + 1) + ' из ' + s.tx.length + ' по кругу: деньги вернулись на ' + s.nodes[0] + ' через ' + span(s.tx[s.tx.length - 1].t - s.tx[0].t);
      case 'collect': return e === s.out ? 'счёт собрал деньги от ' + (s.nodes.length - 2) + NB + 'разных людей и сразу отправил ' + Math.round(e.amount / sum(s.tx.slice(0, -1)) * 100) + '% дальше'
        : 'один из ' + (s.nodes.length - 2) + NB + 'отправителей на счёт-сборщик ' + s.hub + ', который переслал всё на ' + s.end;
      case 'threshold': return plural(s.tx.length, 'перевод', 'перевода', 'переводов') + ' одному получателю чуть ниже ' + money(s.limit) + ' за ' + span(s.tx[s.tx.length - 1].t - s.tx[0].t);
      case 'night': return 'один из ' + s.tx.length + NB + 'переводов разным людям за ' + span(s.tx[s.tx.length - 1].t - s.tx[0].t) + ' ночью, этот в ' + hm(e.t);
      case 'travel': return 'картой платили в городе ' + s.prev.city + ' за ' + span(e.t - s.prev.t) + ' до этого, а до города ' + e.city + ' ' + s.km + NB + 'км';
    }
  }
  /** Баллы за превышение обычной суммы: плавно растут, без резкого порога. */
  function amountPoints(r) {
    const k = [[1, 0], [2, 6], [3, 14], [5, 26], [8, 42], [12, 64], [16, 74], [30, 82], [100, 88]];
    if (r <= 1) return 0;
    for (let i = 1; i < k.length; i++) if (r <= k[i][0]) { const [a, x] = k[i - 1], [b, y] = k[i]; return Math.round(x + (y - x) * Math.log(r / a) / Math.log(b / a)); }
    return 88;
  }

  function scoreTransaction(e, acc, schemes, all) {
    const a = acc.get(e.from), others = a.out.filter(x => x !== e).map(x => x.amount);
    const usual = others.length >= 2 ? median(others) : all.median, ratio = e.amount / usual;
    const parts = [], add = (key, points, text) => { if (points) parts.push({ key, points, text }); };
    schemes.forEach((s, i) => add(s.type, i ? 6 : CFG[s.type].points, schemeReason(s, e)));
    const strong = schemes.length > 0;

    let ap = amountPoints(ratio);
    if (strong) ap = ratio >= 5 ? 14 : ratio >= 2 ? 12 : Math.min(ap, 4); else if (e.amount < BIG) ap = Math.min(ap, 45);
    add('amount', ap, ratio >= 2 ? (others.length >= 2 ? 'сумма в ' + times(ratio) + ' выше обычной для счёта (' + money(usual) + ')' : 'сумма в ' + times(ratio) + ' выше обычной по файлу, своей истории у счёта почти нет') : 'сумма близка к обычной для счёта');

    if (isNight(e.t) && !schemes.some(s => s.type === 'night')) add('night', 8, 'перевод в ' + hm(e.t) + ' ночи');
    if (e.age !== null && e.age <= CFG.newAccountDays) add('newAccount', e.amount >= 5 * all.median ? 10 : 4, 'счёту отправителя всего ' + plural(e.age, 'день', 'дня', 'дней'));
    const first = !a.out.some(x => x.to === e.to && x.t < e.t);
    if (first && ratio >= 3) add('newReceiver', 5, 'новый получатель: раньше в файле на ' + e.to + ' не переводили');
    const lim = roundLimit(e.amount);
    if (lim >= BIG / 2 && !schemes.some(s => s.type === 'threshold')) add('nearLimit', 10, 'сумма чуть ниже круглого порога ' + money(lim));

    let raw = parts.reduce((x, p) => x + p.points, 0);
    // Крупная оплата продавцу похожа на покупку: просим проверить, но не поднимаем до высокого.
    if (!strong && acc.get(e.to).merchant && raw > 62) { parts.push({ key: 'merchant', points: 62 - raw, text: 'получатель похож на магазин: ему платят многие, сам он денег не отправляет' }); raw = 62; }
    else if (raw > 100) { parts.push({ key: 'cap', points: 100 - raw, text: 'шкала заканчивается на 100' }); raw = 100; }
    if (!parts.length) parts.push({ key: 'usual', points: 0, text: 'сумма не выше обычной для счёта, других признаков нет' });
    const reasons = parts.filter(p => p.key !== 'cap').sort((x, y) => (y.key === 'merchant') - (x.key === 'merchant') || y.points - x.points);
    const list = reasons.slice(0, 3); // причина-скидка всегда видна
    if (list.length > 1 && list[0].key === 'merchant') { list.push(list.shift()); }
    const strongAmount = !strong && raw >= CFG.medium && ratio >= 5;
    return { score: raw, level: level(raw), parts, reasons: list.map(p => p.text), ratio, usual, types: strong ? uniq(schemes.map(s => s.type)) : strongAmount ? ['amount'] : [], schemes };
  }

  /* ---------- оценка счёта ---------- */
  const ROLE = {
    mule: [92, 'промежуточный счёт: получил деньги и почти сразу переслал дальше'],
    collector: [94, 'собрал деньги от многих людей и переслал почти всё одним переводом'],
    end: [82, 'конечный получатель: сюда пришли деньги после пересылок'],
    loop: [84, 'участник кругового маршрута: деньги вернулись на исходный счёт'],
    splitter: [80, 'дробит сумму на переводы чуть ниже круглого порога'],
    gets: [72, 'получает серию переводов чуть ниже круглого порога'],
    burst: [82, 'за минуты ночью разослал деньги разным людям, доступ к счёту мог получить посторонний'],
    travel: [74, 'картой платили в двух городах быстрее, чем можно доехать'],
    source: [66, 'с него начинается пересылка денег: владелец может быть пострадавшим'],
    payer: [48, 'перевёл деньги на счёт-сборщик: владелец может быть пострадавшим'],
    burstTo: [46, 'получил перевод из ночной серии']
  };
  function scoreAccount(a, res, schemes) {
    const items = [];
    for (const s of schemes) { const r = s.roles[a.id]; if (r) items.push({ points: s.type === 'transit' ? Math.min(ROLE[r][0], 60) : ROLE[r][0], text: ROLE[r][1], scheme: s }); }
    for (const e of a.out) { const r = res.get(e.id); if (!r.schemes.length && r.level !== 'low') items.push({ points: r.score, text: 'перевод ' + e.id + ' на ' + money(e.amount) + ' в ' + times(r.ratio) + ' выше обычного' }); }
    for (const e of a.in) { const r = res.get(e.id); if (!r.schemes.length && r.level === 'high') items.push({ points: 45, text: 'получил необычно крупный перевод ' + e.id + ' на ' + money(e.amount) }); }
    if (a.merchant) {
      return { score: 8, level: 'low', reasons: ['похож на магазин или сервис: ' + plural(uniq(a.in.map(e => e.from)).length, 'плательщик', 'плательщика', 'плательщиков') + ', исходящих нет'], items: [] };
    }
    items.sort((x, y) => y.points - x.points);
    if (!items.length) {
      const top = Math.max(0, ...a.out.map(e => res.get(e.id).score)), recipients = uniq(a.out.map(e => e.to)).length;
      const text = recipients >= 10 && !a.in.length ? 'похоже на выплаты: много получателей, привычные для счёта суммы, рабочее время' : top >= 15 ? 'есть слабые признаки, но схем не найдено' : 'заметных признаков риска нет';
      return { score: Math.min(39, 3 + Math.round(top * 0.8)), level: 'low', reasons: [text], items: [] };
    }
    const seen = new Set(), uniqueItems = items.filter(i => !seen.has(i.text) && seen.add(i.text));
    const score = Math.min(100, items[0].points + Math.min(8, 3 * (uniqueItems.length - 1)));
    return { score, level: level(score), reasons: uniqueItems.slice(0, 3).map(i => i.text), items: uniqueItems };
  }

  /* ---------- Isolation Forest: второе мнение, на оценку не влияет ---------- */
  function isolationForest(tx, res) {
    if (tx.length < 20) return new Map();
    let seed = 42; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
    const X = tx.map(e => { const r = res.get(e.id), h = new Date(e.t).getUTCHours(); return [Math.log(e.amount), Math.log(Math.max(r.ratio, 0.05)), Math.min(h, 24 - h), Math.log((e.age === null ? 365 : e.age) + 1)]; });
    const size = Math.min(256, X.length), limit = Math.ceil(Math.log2(size)), c = n => n < 2 ? 0 : 2 * (Math.log(n - 1) + 0.5772) - 2 * (n - 1) / n;
    const grow = (rows, d) => {
      if (d >= limit || rows.length < 2) return { n: rows.length };
      const f = Math.floor(rnd() * 4); let lo = Infinity, hi = -Infinity;
      for (const r of rows) { if (r[f] < lo) lo = r[f]; if (r[f] > hi) hi = r[f]; }
      if (lo === hi) return { n: rows.length };
      const v = lo + rnd() * (hi - lo);
      return { f, v, l: grow(rows.filter(r => r[f] < v), d + 1), r: grow(rows.filter(r => r[f] >= v), d + 1) };
    };
    const trees = Array.from({ length: 100 }, () => grow(Array.from({ length: size }, () => X[Math.floor(rnd() * X.length)]), 0));
    const depth = (n, x) => { let d = 0; while (n.l) { n = x[n.f] < n.v ? n.l : n.r; d++; } return d + c(n.n); };
    return new Map(tx.map((e, i) => [e.id, 2 ** -(trees.reduce((s, t) => s + depth(t, X[i]), 0) / trees.length / c(size))]));
  }

  /** Группы счетов, связанных подозрительными переводами (связные компоненты без магазинов). */
  function findGroups(tx, res, acc) {
    const parent = new Map(), find = x => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
    const edges = tx.filter(e => res.get(e.id).level === 'high' && !acc.get(e.to).merchant);
    for (const e of edges) { for (const x of [e.from, e.to]) if (!parent.has(x)) parent.set(x, x); parent.set(find(e.from), find(e.to)); }
    const g = {};
    for (const x of parent.keys()) (g[find(x)] = g[find(x)] || { accounts: [], tx: [] }).accounts.push(x);
    for (const e of edges) g[find(e.from)].tx.push(e);
    return Object.values(g).sort((a, b) => b.accounts.length - a.accounts.length);
  }

  /** Полный расчёт по списку операций. */
  function analyze(input) {
    const tx = [...input].sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : 1));
    const acc = buildIndex(tx), all = { median: median(tx.map(e => e.amount)) };
    setScale(all.median);
    const splits = findSplits(tx, acc), inSplit = new Set(splits.flatMap(s => s.tx));
    const cycles = findCycles(tx, acc), inCycle = new Set(cycles.flatMap(s => s.tx));
    const collectors = findCollectors(tx, acc), inCollect = new Set(collectors.flatMap(s => s.tx));
    // одна операция не должна попасть сразу в несколько похожих схем пересылки
    const chains = findChains(tx.filter(e => !inSplit.has(e) && !inCycle.has(e) && !inCollect.has(e)), acc)
      .filter(s => !s.tx.some(e => inSplit.has(e) || inCycle.has(e)));
    const order = ['chain', 'split', 'cycle', 'collect', 'threshold', 'night', 'travel', 'transit'];
    const schemes = [...chains, ...splits, ...cycles, ...collectors, ...findThreshold(tx, acc), ...findNight(tx, acc), ...findTravel(tx, acc)]
      .sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type) || a.tx[0].t - b.tx[0].t);
    schemes.forEach((s, i) => { s.id = i; s.start = s.tx[0].t; });
    const byTx = new Map(); schemes.forEach(s => s.tx.forEach(e => byTx.set(e.id, [...(byTx.get(e.id) || []), s])));
    const res = new Map(tx.map(e => [e.id, scoreTransaction(e, acc, (byTx.get(e.id) || []).sort((a, b) => CFG[b.type].points - CFG[a.type].points), all)]));
    const accounts = new Map([...acc.values()].map(a => [a.id, Object.assign(a, scoreAccount(a, res, schemes), { schemes: schemes.filter(s => s.roles[a.id]) })]));
    const ml = isolationForest(tx, res);
    return { tx, byId: new Map(tx.map(e => [e.id, e])), res, accounts, schemes, groups: findGroups(tx, res, acc), ml, total: sum(tx), median: all.median };
  }

  /** results.csv: ровно две колонки, порядок как в исходном файле. */
  const resultsCsv = (input, a) => 'transaction_id,risk_score\n' + input.map(e => e.id + ',' + a.res.get(e.id).score).join('\n') + '\n';

  /** Precision и recall, если в файле есть разметка. */
  function quality(a) {
    let tp = 0, fp = 0, fn = 0; const wrong = [], missed = [];
    for (const e of a.tx) { const p = a.res.get(e.id).level === 'high'; if (p && e.label) tp++; else if (p) { fp++; wrong.push(e); } else if (e.label) { fn++; missed.push(e); } }
    return { tp, fp, fn, precision: tp + fp ? tp / (tp + fp) : 0, recall: tp + fn ? tp / (tp + fn) : 0, wrong, missed };
  }

  const api = { CFG, SCHEME, LEVEL, ROLE, analyze, resultsCsv, quality, money, stamp, hm, day, span, plural, sum, uniq, level, times };
  if (typeof module !== 'undefined') module.exports = api; else root.TraceEngine = api;
})(this);
