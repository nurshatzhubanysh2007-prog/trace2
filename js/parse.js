/* Чтение CSV: разделитель, кодировка, проверка колонок и строк. Ошибка в файле не роняет приложение. */
(function (root) {
  const COLUMNS = ['transaction_id', 'timestamp', 'sender_account', 'receiver_account', 'amount', 'channel', 'city', 'sender_account_age_days'];
  /* Без этих колонок считать нечего. Остальные желательны: без них часть признаков не работает. */
  const REQUIRED = ['timestamp', 'sender_account', 'receiver_account', 'amount'];
  const NAMES = {
    transaction_id: 'id tx_id transaction номер номер_операции операция id_операции', timestamp: 'date datetime time дата дата_и_время время дата_операции',
    sender_account: 'sender from from_account отправитель счет_отправителя счёт_отправителя откуда', receiver_account: 'receiver recipient beneficiary to to_account получатель счет_получателя счёт_получателя куда',
    amount: 'sum value amount_kzt сумма сумма_перевода сумма_в_тенге', channel: 'type канал канал_операции способ', city: 'location город город_операции',
    sender_account_age_days: 'age_days account_age_days sender_age_days возраст_счета возраст_счёта', label: 'is_suspicious is_fraud suspicious разметка'
  };
  const ALIASES = {}; for (const [k, v] of Object.entries(NAMES)) v.split(' ').forEach(a => { ALIASES[a] = k; });

  /** Байты файла в текст: сначала UTF-8, затем Windows-1251 (так сохраняет старый Excel). */
  function decode(buffer) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buffer); }
    catch (e) { return new TextDecoder('windows-1251').decode(buffer); }
  }

  function splitRows(text, sep) {
    const rows = []; let row = [], cell = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') quoted = false;
        else cell += c;
      } else if (c === '"' && cell === '') quoted = true;
      else if (c === sep) { row.push(cell); cell = ''; }
      else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
      else if (c !== '\r') cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(r => r.some(x => x.trim() !== ''));
  }

  /** Таблица с заголовком -> {header, rows}. Общая для банковского и крипто-файла. */
  function table(text, aliases) {
    text = String(text).replace(/^\uFEFF/, '');
    const first = text.split('\n', 1)[0] || '';
    const sep = [',', ';', '\t'].sort((a, b) => first.split(b).length - first.split(a).length)[0];
    const rows = splitRows(text, sep);
    const original = (rows.shift() || []).map(h => h.trim()), header = original.map(h => { const k = h.toLowerCase().replace(/\s+/g, '_'); return (aliases || {})[k] || k; });
    return { header, rows, original };
  }

  /** Понимает 2026-11-14 03:12:45 и 14.11.2026 03:12. Дата без времени считается полднем. */
  function parseTime(s) {
    let m = /^(\d{4})-(\d\d?)-(\d\d?)(?:[ T]+(\d\d?):(\d\d)(?::(\d\d))?.*)?$/.exec(s.trim());
    if (!m) { const r = /^(\d\d?)[./](\d\d?)[./](\d{4})(?:,?[ T]+(\d\d?):(\d\d)(?::(\d\d))?.*)?$/.exec(s.trim()); if (r) m = [r[0], r[3], r[2], r[1], r[4], r[5], r[6]]; }
    if (!m) return NaN;
    const h = m[4] === undefined ? 12 : +m[4], min = +(m[5] || 0), t = Date.UTC(+m[1], m[2] - 1, +m[3], h, min, +(m[6] || 0)), d = new Date(t);
    return d.getUTCMonth() === m[2] - 1 && d.getUTCDate() === +m[3] && d.getUTCHours() === h && min < 60 ? t : NaN;
  }
  /** Понимает 49900, 49 900, 49 900,50, 49,900.50 и знак валюты. */
  function parseAmount(s) {
    let x = s.replace(/[\s\u00a0\u202f]|₸|тг\.?|тенге|kzt/gi, '');
    if (x.includes(',') && x.includes('.')) x = x.lastIndexOf(',') > x.lastIndexOf('.') ? x.replace(/\./g, '').replace(',', '.') : x.replace(/,/g, '');
    else if (/^\d{1,3}(,\d{3})+$/.test(x)) x = x.replace(/,/g, ''); else x = x.replace(',', '.');
    return x === '' ? NaN : Number(x);
  }

  /** Читает операции. map: {поле: номер колонки или -1}, если человек сам указал соответствие.
      -> {ok, tx, errors:[{line,text}], checks:[{name,found,source}], message, needMap, header, sample, guess} */
  function parseTransactions(text, map) {
    const { header, rows, original } = table(text, ALIASES);
    const guess = Object.fromEntries([...COLUMNS, 'label'].map(c => [c, header.indexOf(c)])), at = Object.assign({}, guess, map);
    const checks = COLUMNS.map(name => ({ name, found: at[name] >= 0, source: at[name] >= 0 && original[at[name]] !== name ? original[at[name]] : '' }));
    const missing = checks.filter(c => !c.found).map(c => c.name), need = map ? missing.filter(m => REQUIRED.includes(m)) : missing;
    const info = { checks, header: original, sample: rows.slice(0, 3), guess };
    if (need.length) return { ...info, ok: false, tx: [], errors: [], needMap: original.length >= 4 && rows.length > 0, message: 'В файле не хватает колонок: ' + need.join(', ') + '.' };
    const tx = [], errors = [], seen = new Set(), hasLabel = at.label >= 0; let noTime = 0;
    rows.forEach((r, i) => {
      const get = k => at[k] >= 0 ? (r[at[k]] || '').trim() : '', bad = [];
      const id = at.transaction_id >= 0 ? get('transaction_id') : 'R' + String(i + 1).padStart(6, '0');
      const t = parseTime(get('timestamp')), amount = parseAmount(get('amount')), age = at.sender_account_age_days >= 0 ? parseAmount(get('sender_account_age_days')) : null;
      if (!id) bad.push('нет номера операции');
      else if (seen.has(id)) bad.push('номер ' + id + ' повторяется');
      if (Number.isNaN(t)) bad.push('дата не читается, нужен вид 2026-11-14 03:12:45');
      if (!(amount > 0) || !Number.isFinite(amount)) bad.push('сумма должна быть числом больше нуля');
      if (!get('sender_account') || !get('receiver_account')) bad.push('не указан счёт');
      if (age !== null && !(age >= 0)) bad.push('возраст счёта должен быть числом от нуля');
      if (bad.length) { errors.push({ line: i + 2, text: bad.join('; ') }); return; }
      seen.add(id); if (!get('timestamp').includes(':')) noTime++;
      const row = { id, t, from: get('sender_account'), to: get('receiver_account'), amount, channel: get('channel').toLowerCase(), city: get('city'), age };
      if (hasLabel) row.label = /^(1|true|yes|да)$/i.test(get('label'));
      tx.push(row);
    });
    if (!tx.length) return { ...info, ok: false, tx, errors, needMap: original.length >= 4 && rows.length > 0, message: 'Колонки на месте, но ни одну строку прочитать не удалось.' };
    return { ...info, ok: true, tx, errors, hasLabel, missing, noTime, message: '' };
  }

  const api = { COLUMNS, REQUIRED, decode, table, parseTime, parseAmount, parseTransactions };
  if (typeof module !== 'undefined') module.exports = api; else root.TraceParse = api;
})(this);
