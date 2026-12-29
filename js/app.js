/* Интерфейс: связывает разделы с движком. Все значения из файлов экранируются через esc(). */
{
  const E = TraceEngine, P = TraceParse, L = TraceLines, G = TraceGraph, A = TraceAssistant, R = TraceReport, C = TraceCrypto, B = TraceBoard;
  const $ = id => document.getElementById(id), { esc, brief } = L, { money, stamp } = E;
  const PAGE = 25, SIZE_LIMIT = 100000;
  const S = { a: null, input: [], demo: '', dataPage: 0, riskPage: 0, mode: 'tx', acc: '', depth: 2, view: '', marks: new Set(), pick: new Set(), sort: ['', 1], raw: null, line: '', timers: [] };
  try { S.marks = new Set(JSON.parse(localStorage.getItem('trace-marks') || '[]')); } catch (e) { /* хранилище недоступно */ }

  const badge = r => `<span class="badge ${r.level}" title="${E.LEVEL[r.level]} риск">${r.score}</span>`;
  const accBtn = id => `<button class="link" data-acc="${esc(id)}">${esc(id)}</button>`;
  const markBtn = id => `<button class="link" data-mark="${esc(id)}" aria-pressed="${S.marks.has(id)}">${S.marks.has(id) ? 'Отмечено, снять' : 'Отметить для проверки'}</button>`;
  const say = t => { $('notice').textContent = t; $('notice').hidden = !t; clearTimeout(say.t); if (t) say.t = setTimeout(() => say(''), 9000); };
  const press = (box, btn) => [...$(box).children].forEach(b => { b.classList.toggle('on', b === btn); b.setAttribute('aria-pressed', b === btn); });

  /* ---------- загрузка ---------- */
  function load(text, name, map) {
    let p; try { p = P.parseTransactions(text, map); } catch (e) { console.error(e); p = { ok: false, errors: [], checks: [], message: 'Файл не похож на таблицу с транзакциями.' }; }
    if (p.ok && p.tx.length > SIZE_LIMIT) p = { ...p, ok: false, message: 'В таблице больше 100 000 операций. Разделите файл на части, иначе браузер не справится.' };
    $('checks').innerHTML = p.checks.map(c => `<li class="${c.found ? '' : 'no'}">${c.found ? '✓' : 'нет'} ${c.name}${c.source ? ' из «' + esc(c.source) + '»' : ''}</li>`).join('');
    const warn = [];
    if (p.ok && p.missing.length) warn.push('Нет колонок: ' + p.missing.join(', ') + '. Признаки, которым они нужны, не считались.' + (p.missing.includes('transaction_id') ? ' Номера операций присвоены по порядку строк.' : ''));
    if (p.ok && p.noTime) warn.push('У ' + p.noTime + ' операций нет времени, только дата. Цепочки, ночные серии и другие признаки по времени на них не сработают.');
    const lines = p.errors.slice(0, 6).map(e => `<li>Строка ${e.line}: ${esc(e.text)}</li>`).join(''), title = p.message || (p.errors.length ? 'Пропущено строк: ' + p.errors.length + '. Остальные загружены.' : '');
    $('dataErrors').innerHTML = title || warn.length ? `<div class="err" role="alert">${title ? `<b>${esc(title)}</b>` : ''}${lines ? `<ul>${lines}</ul>` : ''}${p.errors.length > 6 ? `<p class="note">И ещё ${p.errors.length - 6}</p>` : ''}${warn.map(w => `<p>${esc(w)}</p>`).join('')}${p.ok || !S.a ? '' : '<p class="note">Ниже остались данные из предыдущего файла.</p>'}</div>` : '';
    showMapper(p.needMap ? p : null, text, name);
    if (!p.ok) { $('fileName').textContent = name + ' не загружен'; return false; }
    S.input = p.tx; S.a = E.analyze(p.tx); S.dataPage = S.riskPage = 0; S.line = ''; S.pick.clear(); if (S.depth === -1) S.depth = 2;
    S.order = new Map(p.tx.map((e, i) => [e.id, i])); S.name = name; $('fileName').textContent = name; $('nowFile').textContent = 'Сейчас открыт файл: ' + name;
    $('accList').innerHTML = [...S.a.accounts.values()].sort((x, y) => y.score - x.score).slice(0, 500).map(x => `<option value="${esc(x.id)}">риск ${x.score}</option>`).join('');
    const main = S.a.schemes[0]; S.acc = main ? main.hub || main.nodes[1] || main.nodes[0] : [...S.a.accounts.values()].sort((x, y) => y.score - x.score)[0].id;
    $('graphAcc').value = $('invAcc').value = S.acc; $('inv').innerHTML = $('cryptoOut').innerHTML = $('qualityOut').innerHTML = '';
    const opts = k => '<option value="">Все</option>' + E.uniq(p.tx.map(e => e[k])).filter(Boolean).sort().slice(0, 300).map(v => `<option>${esc(v)}</option>`).join('');
    $('dfChannel').innerHTML = opts('channel'); $('dfCity').innerHTML = opts('city'); resetFilters(); $('riskSearch').value = $('riskLevel').value = '';
    endTour(); T.nodes = []; S.showLines = false;
    if (p.hasLabel) showQuality();
    renderAll(); return true;
  }
  /** Форма «какая колонка что значит» для таблицы с другими заголовками. */
  const FIELD = { transaction_id: 'Номер операции', timestamp: 'Дата и время', sender_account: 'Счёт отправителя', receiver_account: 'Счёт получателя', amount: 'Сумма', channel: 'Канал', city: 'Город', sender_account_age_days: 'Возраст счёта, дней' };
  function showMapper(p, text, name) {
    const box = $('mapper'); box.hidden = !p; if (!p) return;
    box.innerHTML = `<h3>Укажите, где что в вашей таблице</h3><p class="note">Нужны дата, отправитель, получатель и сумма. Остальное можно пропустить.</p><div class="grid">${P.COLUMNS.map(c => `<label>${FIELD[c]}${P.REQUIRED.includes(c) ? ', обязательно' : ''}<select id="map-${c}" data-c="${c}"><option value="-1">${P.REQUIRED.includes(c) ? 'Выберите колонку' : 'Нет в таблице'}</option>${p.header.map((h, i) => `<option value="${i}"${p.guess[c] === i ? ' selected' : ''}>${esc(h || 'Колонка ' + (i + 1))}</option>`).join('')}</select><small></small></label>`).join('')}</div><button class="btn">Проверить таблицу</button><p class="note" id="mapMsg" role="alert"></p>`;
    const hint = sel => { const ex = p.sample.map(r => r[sel.value]).filter(Boolean).slice(0, 2).join(', '); sel.nextElementSibling.textContent = ex ? 'Например: ' + ex : ''; };
    box.querySelectorAll('select').forEach(x => { hint(x); x.onchange = () => hint(x); });
    box.onsubmit = ev => { ev.preventDefault(); const map = Object.fromEntries([...box.querySelectorAll('select')].map(x => [x.dataset.c, +x.value])), miss = P.REQUIRED.filter(c => map[c] < 0);
      if (miss.length) { $('mapMsg').textContent = 'Осталось выбрать: ' + miss.map(c => FIELD[c].toLowerCase()).join(', ') + '.'; return; }
      if (load(text, name, map)) done(name); else $('dataErrors').scrollIntoView({ block: 'center' }); };
  }
  const done = name => { say('Таблица ' + name + ' проверена. Операций: ' + S.a.tx.length + ', схем: ' + S.a.schemes.length + ', высокий риск: ' + S.a.tx.filter(e => S.a.res.get(e.id).level === 'high').length + '.'); go('map'); };

  /** Первый лист Excel в текст CSV. Библиотека загружается только для таких файлов. */
  async function excel(buffer) {
    if (!window.XLSX) await new Promise((ok, no) => { const el = document.createElement('script'); el.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'; el.onload = ok; el.onerror = () => { el.remove(); no(new Error('no-xlsx')); }; document.head.append(el); });
    const wb = XLSX.read(buffer, { cellNF: true }), sh = wb.Sheets[wb.SheetNames[0]]; if (!sh || !sh['!ref']) return '';
    const rg = XLSX.utils.decode_range(sh['!ref']), p2 = n => String(n).padStart(2, '0'), out = [];
    for (let i = rg.s.r; i <= rg.e.r; i++) { const row = []; for (let c = rg.s.c; c <= rg.e.c; c++) { const x = sh[XLSX.utils.encode_cell({ r: i, c })]; let v = '';
      if (x && x.v != null) { if (x.t === 'n' && x.z && XLSX.SSF.is_date(x.z)) { const d = XLSX.SSF.parse_date_code(x.v); v = d.y + '-' + p2(d.m) + '-' + p2(d.d) + (x.v % 1 || /h/i.test(x.z) ? ' ' + p2(d.H) + ':' + p2(d.M) + ':' + p2(Math.floor(d.S)) : ''); } else v = String(x.v); }
      row.push('"' + v.replace(/"/g, '""') + '"'); } out.push(row.join(',')); }
    return out.join('\n');
  }
  async function readFile(input, use) {
    const f = input.files ? input.files[0] : input; if (!f) return; say('Читаем ' + f.name + '…');
    try { const buf = await f.arrayBuffer(), text = /\.xlsx?$/i.test(f.name) ? await excel(buf) : P.decode(buf); await new Promise(r => setTimeout(r, 30)); say(''); use(text, f.name); }
    catch (e) { console.error(e); say(e.message === 'no-xlsx' ? 'Для Excel нужен интернет: модуль чтения не загрузился. Сохраните таблицу как CSV и загрузите её.' : 'Не удалось прочитать файл ' + f.name + '. Сохраните его как CSV и попробуйте ещё раз.'); }
    if (input.files) input.value = '';
  }
  const loadOwn = (text, name) => { if (load(text, name)) done(name); else { go('data'); setTimeout(() => ($('mapper').hidden ? $('dataErrors') : $('mapper')).scrollIntoView({ block: 'start' }), 60); } };

  /* ---------- выбор счетов: общий для таблицы, рисков и графа ---------- */
  const chosen = e => !S.pick.size || S.pick.has(e.from) || S.pick.has(e.to);
  function renderPicked() {
    const ids = [...S.pick]; document.querySelectorAll('[data-picked]').forEach(b => { b.innerHTML = `<button class="btn quiet" data-pick>${ids.length ? 'Изменить выбор' : 'Выбрать счета'}</button>` + (ids.length ? ids.slice(0, 6).map(i => `<button class="tag" data-unpick="${esc(i)}" aria-label="Убрать ${esc(i)}">${esc(i)} ✕</button>`).join('') + (ids.length > 6 ? `<span>и ещё ${ids.length - 6}</span>` : '') + '<button class="link" data-unpick="">Показать все счета</button>' : '<span class="note">Показаны все счета</span>'); });
  }
  function applyPick() { S.dataPage = S.riskPage = 0; if (!S.pick.size && S.depth === -1) { S.depth = 2; press('graphDepth', $('graphDepth').querySelector('[data-d="2"]')); } renderPicked(); renderData(); renderRisks(); if (S.view === 'graph') renderGraph(); }
  const turn = x => E.sum(x.in) + E.sum(x.out);
  function pickMatches() {
    const q = $('pickSearch').value.trim().toLowerCase(), by = $('pickSort').value, list = [...S.a.accounts.values()].filter(x => x.id.toLowerCase().includes(q)), val = { score: x => x.score, turn, count: x => x.in.length + x.out.length }[by];
    const name = (x, y) => x.id.localeCompare(y.id, 'ru', { numeric: true }); return val ? list.map(x => [val(x), x]).sort((x, y) => y[0] - x[0] || name(x[1], y[1])).map(x => x[1]) : list.sort(name);
  }
  function renderPick() {
    const list = pickMatches();
    $('pickInfo').textContent = 'Выбрано: ' + S.pick.size + '. Найдено: ' + list.length + (list.length > 200 ? ', показаны первые 200, уточните поиск' : '');
    $('pickList').innerHTML = list.slice(0, 200).map(x => `<li><label><input type="checkbox" data-p="${esc(x.id)}"${S.pick.has(x.id) ? ' checked' : ''}>${badge(x)}<span><b>${esc(x.id)}</b><small>${E.plural(x.in.length + x.out.length, 'операция', 'операции', 'операций')}, оборот ${money(turn(x))}</small></span></label></li>`).join('') || '<li>Такого счёта нет. Проверьте номер.</li>';
    $('pickDone').textContent = S.pick.size ? 'Показать ' + E.plural(S.pick.size, 'счёт', 'счёта', 'счетов') : 'Показать все счета';
  }

  /* ---------- схемы ---------- */
  const width = el => Math.max(280, Math.round(el.clientWidth || 340));
  const mainAcc = s => s.hub || (s.type === 'chain' || s.type === 'transit' ? s.nodes[1] : s.nodes[0]);
  function renderMap() {
    const a = S.a, open = S.showLines;
    $('mapTitle').textContent = 'Найдите подозрительные переводы'; drawBoard();
    $('kpi').innerHTML = kpi([['Операций', a.tx.length], ['Счетов', a.accounts.size], ['Общая сумма', money(a.total)]]);
    $('found').hidden = !open; $('showLines').textContent = open ? 'Скрыть найденные схемы' : 'Показать найденные схемы'; $('showLines').setAttribute('aria-expanded', open); if (!open) return;
    $('foundTitle').textContent = a.schemes.length ? E.plural(a.schemes.length, 'схема', 'схемы', 'схем') + ' на ' + brief(E.sum(E.uniq(a.schemes.flatMap(s => s.tx)))) + '\u00a0₸' : 'Схем в этом файле не найдено';
    const types = E.uniq(a.schemes.map(s => s.type));
    $('lineFilter').innerHTML = `<button data-t="" class="${S.line ? '' : 'on'}">Все, ${a.schemes.length}</button>` + types.map(t => `<button data-t="${t}" class="${S.line === t ? 'on' : ''}"><i style="background:${L.COLOR[t]}"></i>${E.SCHEME[t].name}, ${a.schemes.filter(s => s.type === t).length}</button>`).join('');
    const list = a.schemes.filter(s => !S.line || s.type === S.line), box = $('lines');
    box.innerHTML = list.map(() => '<article class="line"></article>').join('');
    list.forEach((s, i) => { const el = box.children[i]; el.innerHTML = `<h3>${esc(s.title)}</h3><p>${stamp(s.start)}. ${esc(s.text)}</p>${L.draw(s, width(el))}<div class="foot"><button class="link" data-inv="${esc(mainAcc(s))}">Расследовать ${esc(mainAcc(s))}</button><button class="link" data-graph="${esc(mainAcc(s))}">На графе</button></div>`; });
  }
  const kpi = rows => rows.map(([k, v, hot]) => `<div class="${hot ? 'hot' : ''}"><dt>${k}</dt><dd>${esc(typeof v === 'number' ? v.toLocaleString('ru-RU') : v)}</dd></div>`).join('');

  /* ---------- доска связей ---------- */
  const T = { nodes: [], links: [], sel: '', out: null, past: [], edit: -1, seq: 0 }; // состояние доски
  const inFile = id => S.a.accounts.has(id), tip = t => { $('bTip').textContent = t; };
  const HINT = 'Шаг 1. Нажмите на счёт, откуда ушли деньги.';
  const keep = () => { T.past.push(JSON.stringify([T.nodes, T.links])); if (T.past.length > 40) T.past.shift(); T.out = null; T.edit = -1; $('bOut').innerHTML = ''; };
  function place(id, near) {
    const w = $('bSvg').clientWidth || 340, h = 400, free = []; // ищем свободное место на сетке
    for (let y = 60; y <= h - 50; y += 70) for (let x = 48; x <= w - 48; x += Math.max(80, (w - 96) / Math.max(1, Math.floor((w - 96) / 130)) - .01)) free.push([x, y]);
    const gap = ([x, y]) => Math.min(999, ...T.nodes.map(n => Math.hypot(n.x - x, n.y - y))), ok = free.filter(p => gap(p) > 62);
    const at = near ? ok.sort((p, q) => Math.hypot(p[0] - near.x - 90, p[1] - near.y) - Math.hypot(q[0] - near.x - 90, q[1] - near.y))[0] : ok.sort((p, q) => gap(q) - gap(p))[0];
    T.nodes.push({ id, x: at ? at[0] : 48 + (T.nodes.length * 53) % (w - 96), y: at ? at[1] : h - 50 });
  }
  function dealBoard() { T.nodes = []; T.links = []; T.past = []; T.sel = ''; T.out = null; T.edit = -1; $('bOut').innerHTML = ''; B.deal(S.a).forEach(id => place(id)); tip(HINT); drawBoard(); }
  function connect(from, to) {
    T.sel = ''; if (from === to) { tip(HINT); return drawBoard(); }
    if (T.links.some(l => l.from === from && l.to === to)) tip('Связь ' + from + ' → ' + to + ' уже есть.');
    else { keep(); T.links.push({ from, to, own: [] }); tip('Связь добавлена. Шаг 2. Нажмите «Проверить связь» или продолжите линию.'); }
    drawBoard();
  }
  function tapNode(id) { endTour(); if (T.sel) return connect(T.sel, id); T.sel = id; tip('Теперь нажмите на счёт, куда пришли деньги. Подсказка ниже.'); drawBoard(); }
  /** Перегон между станциями: прямая и поворот на 45 градусов. */
  function rail(p, q) {
    const dx = q.x - p.x, dy = q.y - p.y, ax = Math.abs(dx), ay = Math.abs(dy), sx = Math.sign(dx) || 1, sy = Math.sign(dy) || 1, d = Math.min(ax, ay), pts = [[p.x, p.y]];
    if (ax > ay) { const s = (ax - d) / 2; pts.push([p.x + sx * s, p.y], [p.x + sx * (s + d), q.y]); } else { const s = (ay - d) / 2; pts.push([p.x, p.y + sy * s], [q.x, p.y + sy * (s + d)]); }
    pts.push([q.x, q.y]); const m = [(p.x + q.x) / 2, (p.y + q.y) / 2], ang = Math.atan2(pts[2][1] - pts[1][1], pts[2][0] - pts[1][0]) * 180 / Math.PI;
    return { d: 'M' + pts.map(v => v.map(n => n.toFixed(1)).join(' ')).join('L'), m, ang };
  }
  function paintBoard() {
    const at = new Map(T.nodes.map(n => [n.id, n]));
    $('bSvg').innerHTML = T.links.map((l, i) => { const p = at.get(l.from), q = at.get(l.to), pair = T.links.some(z => z.from === l.to && z.to === l.from), o = pair ? (l.from < l.to ? 7 : -7) : 0, k = rail({ x: p.x, y: p.y + o }, { x: q.x, y: q.y + o }), lv = T.out ? T.out.rows[i].level : ''; return `<path class="l ${lv}" d="${k.d}"/><path class="ar" transform="translate(${k.m[0].toFixed(1)} ${k.m[1].toFixed(1)}) rotate(${k.ang.toFixed(1)})" d="M-4 -7L4 0L-4 7"/>`; }).join('')
      + T.nodes.map(n => `<g class="n${T.sel === n.id ? ' sel' : ''}${inFile(n.id) ? '' : ' new'}" data-n="${esc(n.id)}" tabindex="0" role="button" aria-pressed="${T.sel === n.id}" aria-label="Счёт ${esc(n.id)}" transform="translate(${n.x.toFixed(1)} ${n.y.toFixed(1)})"><circle class="hit0" r="28"/><circle class="c" r="13"/><text y="33">${esc(L.short(n.id))}</text></g>`).join('');
  }
  function drawBoard() {
    if (!T.nodes.length) return; paintBoard(); const a = S.a, x = T.sel && a.accounts.get(T.sel);
    const next = x ? E.uniq([...x.out].sort((p, q) => q.amount - p.amount).map(e => e.to)).filter(i => i !== T.sel && !T.links.some(l => l.from === T.sel && l.to === i)) : [];
    $('bNext').innerHTML = !T.sel ? '' : next.length ? `<span class="note">${esc(T.sel)} переводил на:</span>` + next.slice(0, 8).map(i => `<button data-next="${esc(i)}">${esc(i)}</button>`).join('') : `<span class="note">Переводов с ${esc(T.sel)} в файле нет. Можно соединить его с другим счётом и добавить пробный перевод.</span>`;
    $('bLinks').innerHTML = T.links.map((l, i) => { const real = a.tx.filter(e => e.from === l.from && e.to === l.to), t = [real.length ? E.plural(real.length, 'перевод', 'перевода', 'переводов') + ' в файле, ' + money(E.sum(real)) : 'переводов в файле нет', ...l.own.map(e => 'пробный: ' + money(e.amount) + ', ' + stamp(e.t))].join('; ');
      return `<li><span><b>${esc(l.from)} → ${esc(l.to)}</b><small>${t}</small></span><button class="link" data-own="${i}">Пробный перевод</button><button class="link" data-flip="${i}">Развернуть</button><button class="link" data-cut="${i}">Удалить</button>${T.edit === i ? ownForm(l) : ''}</li>`; }).join('');
    $('bCheck').disabled = !T.links.length; $('bUndo').disabled = !T.past.length; $('bClear').disabled = !T.links.length;
  }
  function ownForm(l) { // время по умолчанию: вскоре после того, как деньги пришли на этот счёт
    const before = T.links.filter(z => z.to === l.from).flatMap(z => [...z.own, ...S.a.tx.filter(e => e.from === z.from && e.to === z.to)]).sort((p, q) => q.amount - p.amount)[0], t = before ? before.t + 20 * 6e4 : S.a.tx[S.a.tx.length - 1].t;
    return `<form class="own" id="ownForm"><label>Сумма, ₸<input type="number" id="ownSum" min="1" step="any" required inputmode="decimal" value="${before ? Math.round(before.amount * .95) : Math.round(S.a.median)}"></label><label>Дата и время<input type="datetime-local" id="ownTime" required value="${new Date(t).toISOString().slice(0, 16)}"></label><button class="btn">Добавить</button></form>`;
  }
  /* пример: сайт сам проходит все шаги и объясняет их */
  let tour = null;
  function endTour() { if (tour) { tour = null; $('tour').hidden = true; } }
  function startTour() {
    const a = S.a, s = a.schemes.find(z => z.type === 'chain'), e0 = [...a.tx].sort((p, q) => a.res.get(q.id).score - a.res.get(p.id).score)[0], path = s ? s.tx.slice(0, 3) : [e0], ids = E.uniq(path.flatMap(e => [e.from, e.to]));
    T.nodes = []; T.links = []; T.past = []; T.sel = ''; T.out = null; T.edit = -1; $('bOut').innerHTML = '';
    const w = $('bSvg').clientWidth || 340; ids.forEach((id, i) => T.nodes.push({ id, x: 44 + (w - 88) * (ids.length > 1 ? i / (ids.length - 1) : .5), y: i ? 230 : 110 }));
    const link = e => { T.sel = ''; T.links.push({ from: e.from, to: e.to, own: [] }); }, f = path[0];
    tour = [
      ['Каждый кружок это счёт. Под ним последние цифры номера. Проверим, куда ушли деньги со счёта ' + f.from + '.', () => {}],
      ['Нажимаем на ' + f.from + '. Кружок закрасился: счёт выбран.', () => { T.sel = f.from; }],
      ['Нажимаем на ' + f.to + '. Появилась линия: ' + f.from + ' перевёл ему ' + money(f.amount) + '.', () => link(f)],
      ...(path.length > 1 ? [['Идём дальше. Через ' + E.span(path[1].t - f.t) + ' ' + f.to + ' отправил почти все деньги следующему счёту, а тот ещё одному.', () => path.slice(1).forEach(link)]] : []),
      ['Нажимаем «Проверить связь».', () => checkBoard(true)]];
    $('tour').hidden = false; $('tourNext').textContent = 'Дальше'; tourStep(); $('tour').scrollIntoView({ block: 'start' });
  }
  function tourStep() {
    if (!tour) return; if (!tour.length) { endTour(); dealBoard(); tip('Теперь попробуйте сами. ' + HINT); return; }
    const [text, act] = tour.shift(); act(); let t = text;
    if (!tour.length) { t += { high: ' Линия красная: переводы подозрительные. Причины и кнопка расследования под доской.', mid: ' Линия жёлтая: перевод стоит уточнить. Причины под доской.' }[T.out.status] || ' Линия зелёная: всё в порядке.'; $('tourNext').textContent = 'Попробовать самому'; }
    $('tourEnd').hidden = !tour.length; $('tourText').textContent = t; tip(''); drawBoard(); if (T.sel) $('bNext').innerHTML = '';
  }
  function checkBoard(quiet) {
    const o = T.out = B.check(S.a, T.links), b = o.analysis, A2 = r => b.res.get(r.top.id), n = o.rows.filter(r => r.level === 'none'); T.edit = -1; T.sel = '';
    const line = r => `<li><b>${esc(r.link.from)} → ${esc(r.link.to)}</b>: ${r.top ? esc(A2(r).reasons.slice(0, 2).join('; ')) + `. <span class="note">${r.top.own ? 'пробный перевод' : esc(r.top.id)}, риск ${A2(r).score}</span>` : 'переводов в эту сторону нет' + (r.back ? ', но есть ' + r.back + ' в обратную. Нажмите «Развернуть»' : '')}</li>`;
    const list = `<ul>${o.rows.map(line).join('')}</ul>`, trial = o.trial ? '<p class="note">Проверено вместе с пробными переводами. В данные файла и results.csv они не попадают.</p>' : '';
    const other = o.elsewhere.length ? `<p>При этом ${o.elsewhere.slice(0, 3).map(x => accBtn(x.id) + ' участвует ещё в ' + (x.n === 1 ? 'одной подозрительной операции' : x.n + ' подозрительных операциях')).join(', ')} вне этой линии.</p>` : '';
    const ask = `<p><b>Начать расследование по счёту ${esc(o.focus)}?</b></p><div class="acts"><button class="btn go" id="bYes">Да, расследовать</button><button class="btn quiet" id="bNo">Не сейчас</button></div>`;
    const V = {
      high: ['Подозрительное движение денег', '<p>Ваша догадка похожа на правду. Это ещё не доказательство, нужна проверка.</p>', ask],
      mid: ['Есть что уточнить', '<p>Явной схемы нет, но перевод выделяется.</p>', ask],
      low: ['Движение денег в порядке', '<p>Подозрение не подтвердилось: в этих переводах признаков риска не видно.</p>', ''],
      none: ['Между этими счетами нет переводов', '<p>Проверять пока нечего. Соедините другие счета или добавьте пробный перевод, чтобы посмотреть, что скажет система.</p>', '']
    }[o.status];
    const gap = o.status === 'low' && n.length ? '<p>Для связей без переводов вывода нет.</p>' : '';
    $('bOut').innerHTML = `<div class="verdict ${o.status}"><h2>${V[0]}</h2>${V[1]}${list}${gap}${other}${trial}${V[2]}</div>`;
    if (o.focus) { $('bYes').onclick = () => { S.acc = o.focus; if (inFile(o.focus)) $('graphAcc').value = o.focus; $('invAcc').value = o.focus; investigate(o.focus, o.trial ? b : S.a); go('investigate'); scrollTo(0, 0); }; $('bNo').onclick = e => { e.target.closest('.acts').previousElementSibling.remove(); e.target.closest('.acts').outerHTML = '<p class="note">Хорошо. К проверке можно вернуться в любой момент.</p>'; }; }
    tip('Проверено. Красная линия подозрительная, жёлтую стоит уточнить, зелёная обычная.'); drawBoard(); if (!quiet) $('bOut').scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
  }

  /* ---------- данные ---------- */
  function pager(box, page, total, set, size = PAGE) {
    const pages = Math.max(1, Math.ceil(total / size));
    $(box).innerHTML = pages < 2 ? '' : `<button class="btn quiet" ${page ? '' : 'disabled'}>Назад</button><span>${page + 1} из ${pages}</span><button class="btn quiet" ${page < pages - 1 ? '' : 'disabled'}>Дальше</button>`;
    const b = $(box).querySelectorAll('button'); if (b.length) { b[0].onclick = () => set(page - 1); b[1].onclick = () => set(page + 1); }
  }
  const COLS = [['id', 'Операция'], ['t', 'Время'], ['from', 'Отправитель'], ['to', 'Получатель'], ['amount', 'Сумма', 1], ['channel', 'Канал'], ['city', 'Город'], ['age', 'Возраст счёта', 1], ['risk', 'Риск', 1]];
  function resetFilters() { ['dataSearch', 'dfLevel', 'dfChannel', 'dfCity', 'dfMin', 'dfMax', 'dfFrom', 'dfTo', 'dfSort'].forEach(i => { $(i).value = ''; }); S.sort = ['', 1]; S.dataPage = 0; }
  /** Операции таблицы после фильтров и сортировки. Их же скачивает кнопка. */
  function dataList() {
    const a = S.a, v = i => $(i).value, q = v('dataSearch').trim().toLowerCase(), min = +v('dfMin') || 0, max = +v('dfMax') || Infinity, from = v('dfFrom') ? Date.parse(v('dfFrom')) : -Infinity, to = v('dfTo') ? Date.parse(v('dfTo')) + 864e5 : Infinity;
    const list = S.input.filter(e => chosen(e) && (!q || (e.id + ' ' + e.from + ' ' + e.to + ' ' + e.city + ' ' + e.channel).toLowerCase().includes(q)) && (!v('dfLevel') || a.res.get(e.id).level === v('dfLevel')) && (!v('dfChannel') || e.channel === v('dfChannel')) && (!v('dfCity') || e.city === v('dfCity')) && e.amount >= min && e.amount <= max && e.t >= from && e.t < to);
    const [k, d] = S.sort; if (!k) return list; const val = k === 'risk' ? e => a.res.get(e.id).score : e => e[k] === null ? -1 : e[k], comp = new Intl.Collator('ru', { numeric: true }).compare;
    return list.sort((x, y) => { const p = val(x), z = val(y); return d * (typeof p === 'number' ? p - z : comp(p, z)) || S.order.get(x.id) - S.order.get(y.id); });
  }
  function renderData() {
    const a = S.a, list = dataList(), size = +$('dfSize').value, high = list.filter(e => a.res.get(e.id).level === 'high').length; S.dataPage = Math.min(S.dataPage, Math.max(0, Math.ceil(list.length / size) - 1));
    $('dataKpi').innerHTML = kpi([['Транзакций', a.tx.length], ['Счетов', a.accounts.size], ['Общая сумма', money(a.total)], ['Период', E.day(a.tx[0].t) + ' – ' + E.day(a.tx[a.tx.length - 1].t)]]);
    $('dataCount').textContent = `Показано ${list.length} из ${a.tx.length} на ${money(E.sum(list))}, высокий риск у ${high}. Нажмите на заголовок колонки, чтобы отсортировать.`;
    $('dataTable').innerHTML = '<thead><tr>' + COLS.map(([k, n, num]) => `<th${num ? ' class="num"' : ''}${S.sort[0] === k ? ` aria-sort="${S.sort[1] > 0 ? 'ascending' : 'descending'}"` : ''}><button data-sort="${k}">${n}${S.sort[0] === k ? (S.sort[1] > 0 ? ' ↑' : ' ↓') : ''}</button></th>`).join('') + '</tr></thead><tbody>' + (list.slice(S.dataPage * size, (S.dataPage + 1) * size).map(e => `<tr><td>${esc(e.id)}<td>${stamp(e.t)}<td>${accBtn(e.from)}<td>${accBtn(e.to)}<td class="num">${money(e.amount)}<td>${esc(e.channel)}<td>${esc(e.city)}<td class="num">${e.age === null ? '' : e.age + ' дн.'}<td class="num">${badge(a.res.get(e.id))}</tr>`).join('') || '<tr><td colspan="9">Ничего не найдено. Измените или сбросьте фильтры.</td></tr>') + '</tbody>';
    pager('dataPager', S.dataPage, list.length, p => { S.dataPage = p; renderData(); $('dataCount').scrollIntoView({ block: 'start' }); }, size);
  }
  function sortBy(k) { const first = ['amount', 'risk', 't', 'age'].includes(k) ? -1 : 1; S.sort = S.sort[0] === k ? [k, -S.sort[1]] : [k, first]; S.dataPage = 0; const key = S.sort.join(':'), box = $('dfSort'); box.value = [...box.options].some(o => o.value === key) ? key : 'custom'; renderData(); $('dataTable').querySelector(`[data-sort="${k}"]`).focus({ preventScroll: true }); }

  /* ---------- риски ---------- */
  const partName = p => esc(p.text);
  const breakdown = r => '<b>Из чего сложилась оценка</b>' + (r.parts.map(p => `<div class="pt"><b>${p.points > 0 ? '+' : ''}${p.points}</b><span>${partName(p)}<i class="${p.points < 0 ? 'neg' : ''}" style="width:${Math.min(100, Math.abs(p.points))}%"></i></span></div>`).join(''));
  const riskSorts = () => { $('riskSort').innerHTML = (S.mode === 'tx' ? [['', 'Сначала рискованные'], ['amount', 'Сначала крупные'], ['fresh', 'Сначала новые'], ['old', 'Сначала старые']] : [['', 'Сначала рискованные'], ['amount', 'Сначала с большим оборотом'], ['count', 'Сначала самые активные']]).map(o => `<option value="${o[0]}">${o[1]}</option>`).join(''); };
  function renderRisks() {
    const a = S.a, q = $('riskSearch').value.trim().toLowerCase(), lv = $('riskLevel').value, ty = $('riskType').value, tx = S.mode === 'tx';
    let list = tx ? a.tx.map(e => ({ e, r: a.res.get(e.id), key: e.id, text: e.id + e.from + ' ' + e.to })) : [...a.accounts.values()].map(x => ({ x, r: x, key: x.id, text: x.id }));
    list = list.filter(o => (tx ? chosen(o.e) : !S.pick.size || S.pick.has(o.key)) && (!q || o.text.toLowerCase().includes(q)) && (!lv || (lv === 'marked' ? S.marks.has(o.key) : o.r.level === lv)) && (!ty || (tx ? o.r.types.includes(ty) : o.x.schemes.some(s => s.type === ty) || (ty === 'amount' && o.x.out.some(e => a.res.get(e.id).types.includes('amount'))))));
    const by = $('riskSort').value, num = { amount: o => tx ? o.e.amount : turn(o.x), count: o => tx ? 0 : o.x.in.length + o.x.out.length, fresh: o => tx ? o.e.t : 0, old: o => tx ? -o.e.t : 0 }[by];
    if (num) list.forEach(o => { o.v = num(o); });
    list.sort((p, z) => (num ? z.v - p.v : 0) || z.r.score - p.r.score || (tx ? z.e.amount - p.e.amount : p.key < z.key ? -1 : 1));
    $('riskCount').textContent = (tx ? 'Операций: ' : 'Счетов: ') + list.length + '. ' + $('riskSort').selectedOptions[0].textContent;
    const why = r => `<ul>${r.reasons.map(t => `<li>${esc(t)}</li>`).join('')}</ul>`;
    $('riskList').innerHTML = list.slice(S.riskPage * PAGE, (S.riskPage + 1) * PAGE).map(o => tx
      ? `<li><div class="row">${badge(o.r)}<div><span class="amt">${money(o.e.amount)}</span><div>${accBtn(o.e.from)} → ${accBtn(o.e.to)}</div><small>${esc(o.key)}, ${stamp(o.e.t)}, ${esc(o.e.city)}, ${esc(o.e.channel)}</small></div>${why(o.r)}<div class="side"><button class="link" data-more="${esc(o.key)}" aria-expanded="false">Состав оценки</button>${markBtn(o.key)}</div></div></li>`
      : `<li><div class="row">${badge(o.r)}<div><span class="amt">${accBtn(o.key)}</span><small>Поступило ${money(E.sum(o.x.in))}, отправлено ${money(E.sum(o.x.out))}</small></div>${why(o.r)}<div class="side"><button class="link" data-inv="${esc(o.key)}">Расследовать</button>${markBtn(o.key)}</div></div></li>`).join('') || `<li>${lv === 'marked' ? 'Пока ничего не отмечено. Нажмите «Отметить для проверки» у операции или счёта.' : 'Ничего не найдено. Измените фильтры.'}</li>`;
    pager('riskPager', S.riskPage, list.length, p => { S.riskPage = p; renderRisks(); $('riskList').scrollIntoView({ block: 'start' }); });
  }

  /* ---------- граф ---------- */
  let box = [0, 0, 100, 100], full = box, g = null;
  const setBox = b => { box = b; $('graphSvg').setAttribute('viewBox', b.join(' ')); };
  function stopPlay() { S.timers.forEach(clearTimeout); S.timers = []; $('graphSvg').classList.remove('play'); $('play').textContent = 'Показать движение денег'; }
  function renderGraph() {
    stopPlay(); const a = S.a, x = a.accounts.get(S.acc), svg = $('graphSvg'); if (!x) return;
    const near = G.neighbourhood(a, S.acc, S.depth, $('graphOnly').checked, S.pick); let w = svg.clientWidth || 700, h = svg.clientHeight || 500;
    const grow = Math.max(1, Math.sqrt(near.nodes.length * 7500 / (w * h))); w *= grow; h *= grow; // на узком экране много узлов: поле шире, дальше масштаб
    g = G.layout(near, w, h);
    svg.innerHTML = '<defs>' + [['m', 'var(--soft)'], ['ms', 'var(--red)']].map(([i, c]) => `<marker id="${i}" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="13" markerHeight="13" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0L10 5L0 10z" fill="${c}"/></marker>`).join('') + '</defs>'
      + g.edges.map((e, i) => `<path class="e${e.bad ? ' s' : ''}" data-e="${i}" d="M${e.p[0].toFixed(1)} ${e.p[1].toFixed(1)}Q${e.p.slice(2).map(v => v.toFixed(1)).join(' ')}" stroke-width="${e.width.toFixed(1)}" marker-end="url(#${e.bad ? 'ms' : 'm'})"><title>${esc(e.from)} → ${esc(e.to)}: ${money(e.sum)}, ${e.tx.length} оп.</title></path>`).join('')
      + g.edges.map((e, i) => e.bad && g.edges.filter(z => z.bad).length < 32 ? `<text class="el" data-e="${i}" x="${(e.p[0] + 2 * e.p[2] + e.p[4]) / 4}" y="${(e.p[1] + 2 * e.p[3] + e.p[5]) / 4 - 5}">${brief(e.sum)}</text>` : '').join('')
      + g.nodes.map(n => `<g class="n ${n.acc.level}${n.d ? '' : ' root'}${n.acc.merchant ? ' shop' : ''}" data-acc="${esc(n.id)}" tabindex="0" role="button" aria-label="${esc(n.id)}, риск ${n.acc.score}" transform="translate(${n.x.toFixed(1)} ${n.y.toFixed(1)})"><title>${esc(n.id)}, риск ${n.acc.score}</title><circle r="19"/><text y="4.5">${esc(L.short(n.id))}</text></g>`).join('');
    full = [0, 0, w, h]; setBox(full);
    $('graphInfo').textContent = S.depth === -1 ? `Выбранные счета и переводы между ними. Счетов: ${g.nodes.length}, связей: ${g.edges.length}.` + (g.hidden ? ` Ещё ${g.hidden} с меньшим риском скрыто.` : '') : `${S.acc}, риск ${x.score} из 100. ` + (S.depth === 0 && !x.schemes.length ? 'Этот счёт не входит в найденные схемы. Выберите 1 или 2 шага.' : `Показано счетов: ${g.nodes.length}, связей: ${g.edges.length}.` + (g.hidden ? ` Ещё ${g.hidden} с меньшим риском скрыто, чтобы граф читался.` : '') + (x.schemes[0] ? ' ' + x.schemes[0].title + ': ' + x.schemes[0].text + '.' : ''));
    $('play').disabled = !g.edges.length;
  }
  /** Подсвечивает переводы в том порядке, в каком шли деньги. */
  function play() {
    if (S.timers.length) return stopPlay();
    const svg = $('graphSvg'), steps = g.edges.map((e, i) => ({ i, e, t: Math.min(...(e.bad ? e.tx.filter(z => S.a.res.get(z.id).level === 'high') : e.tx).map(z => z.t)) })).filter(s => s.e.bad || !g.edges.some(z => z.bad)).sort((p, q) => p.t - q.t);
    svg.querySelectorAll('.lit,.now').forEach(n => n.classList.remove('lit', 'now')); svg.classList.add('play'); $('play').textContent = 'Остановить';
    const gap = Math.min(900, 14000 / steps.length);
    steps.forEach((s, k) => S.timers.push(setTimeout(() => { svg.querySelectorAll('.now').forEach(n => n.classList.remove('now')); svg.querySelectorAll(`[data-e="${s.i}"]`).forEach(n => n.classList.add('lit', 'now')); $('graphInfo').textContent = `${stamp(s.t)}: ${s.e.from} → ${s.e.to}, ${money(s.e.sum)}. Шаг ${k + 1} из ${steps.length}`; }, 200 + k * gap)));
    S.timers.push(setTimeout(stopPlay, 1800 + steps.length * gap));
  }
  const zoom = (k, mx = .5, my = .5) => { const w = Math.min(full[2] * 1.5, Math.max(full[2] / 6, box[2] * k)), h = w * full[3] / full[2]; setBox([box[0] + (box[2] - w) * mx, box[1] + (box[3] - h) * my, w, h]); };
  function renderGroups() {
    $('groups').innerHTML = S.a.groups.slice(0, 12).map(z => { const top = z.accounts.map(i => S.a.accounts.get(i)).sort((p, q) => q.score - p.score); return `<div><h3>${E.plural(z.accounts.length, 'счёт', 'счёта', 'счетов')}, ${E.plural(z.tx.length, 'перевод', 'перевода', 'переводов')}</h3><p>${money(E.sum(z.tx))}</p><div class="links">${top.slice(0, 5).map(x => `<button class="${x.level}" data-graph="${esc(x.id)}">${esc(x.id)}</button>`).join('')}</div></div>`; }).join('') || '<p>Групп не найдено.</p>';
  }
  const setAcc = (id, go) => { id = String(id).trim(); if (!S.a.accounts.has(id)) id = [...S.a.accounts.keys()].find(k => k.toLowerCase() === id.toLowerCase()) || id; if (!S.a.accounts.has(id)) { say(id ? 'Счёта ' + id + ' нет в этом файле.' : 'Введите номер счёта.'); return false; } S.acc = id; $('graphAcc').value = $('invAcc').value = id; if (go) go(); return true; };

  /* ---------- карточка счёта ---------- */
  function activity(x, w) {
    const a = S.a, d0 = Math.floor(a.tx[0].t / 864e5), n = Math.floor(a.tx[a.tx.length - 1].t / 864e5) - d0 + 1, days = Array.from({ length: n }, () => [0, 0]);
    x.in.forEach(e => { days[Math.floor(e.t / 864e5) - d0][0] += e.amount; }); x.out.forEach(e => { days[Math.floor(e.t / 864e5) - d0][1] += e.amount; });
    const max = Math.max(1, ...days.flat()), bw = w / n, H = v => v ? Math.max(2, v / max * 46) : 0;
    return `<svg class="act" viewBox="0 0 ${w} 130" role="img" aria-label="Поступления и отправки по дням">${days.map(([i, o], k) => `<g><title>${E.day((d0 + k) * 864e5)}: поступило ${money(i)}, отправлено ${money(o)}</title><rect x="${k * bw}" y="0" width="${bw}" height="112" fill="transparent"/><rect x="${k * bw + bw * .15}" y="${56 - H(i)}" width="${bw * .7}" height="${H(i)}" fill="var(--blue)"/><rect x="${k * bw + bw * .15}" y="${58}" width="${bw * .7}" height="${H(o)}" fill="var(--red)"/></g>`).join('')}<path d="M0 57H${w}" stroke="var(--soft)"/><text x="0" y="126">${E.day(a.tx[0].t)}</text><text x="${w}" y="126" text-anchor="end">${E.day(a.tx[a.tx.length - 1].t)}</text></svg>`;
  }
  const txMini = (list, a = S.a) => `<ul class="mini">${list.map(e => `<li>${badge(a.res.get(e.id))}<div>${accBtn(e.from)} → ${accBtn(e.to)}<small>${esc(e.id)}, ${stamp(e.t)}. ${esc(a.res.get(e.id).reasons[0])}</small></div><b>${money(e.amount)}</b></li>`).join('')}</ul>`;
  function openCard(id) {
    const a = S.a, x = a.accounts.get(id); if (!x) return; const f = A.facts(a, id), last = f.all[f.all.length - 1], days = E.uniq(f.all.map(e => Math.floor(e.t / 864e5))).length;
    const flagged = f.bad.length ? f.bad : f.mid, w = Math.min(536, innerWidth - 36);
    $('cardBody').innerHTML = `<div class="head"><h2 id="cardTitle">Счёт ${esc(id)}</h2><button class="x" data-close aria-label="Закрыть">✕</button></div>
      <div class="score"><strong>${x.score}</strong><span>из 100, ${E.LEVEL[x.level]} риск</span></div><div class="meter ${x.level}"><i style="width:${x.score}%"></i></div>
      <ul>${x.reasons.map((r, i) => `<li>${esc(r)}${x.items[i] && x.items[i].scheme ? `. <span class="note">${esc(x.items[i].scheme.text)}</span>` : ''}</li>`).join('')}</ul>
      <div class="acts"><button class="btn" data-inv="${esc(id)}">Расследовать</button><button class="btn quiet" data-graph="${esc(id)}">На графе</button><button class="btn quiet" data-only="${esc(id)}">Операции в таблице</button>${markBtn(id)}</div>
      <dl class="facts"><div><dt>Всего поступило</dt><dd>${money(f.inSum)}</dd></div><div><dt>Всего отправлено</dt><dd>${money(f.outSum)}</dd></div><div><dt>Связанных счетов</dt><dd>${f.links.length}</dd></div><div><dt>Подозрительных операций</dt><dd>${f.bad.length} из ${f.all.length}</dd></div><div><dt>Активных дней</dt><dd>${days}</dd></div><div><dt>Возраст счёта</dt><dd>${x.ageAt == null ? 'нет данных' : x.ageAt + ' дн.'}</dd></div></dl>
      <h3>Активность по дням</h3><p class="note">Вверх поступления, вниз отправки. Последняя операция ${stamp(last.t)}</p>${activity(x, w)}
      <h2>Связанные счета</h2><div class="links">${f.links.slice(0, 14).map(l => `<button class="${l.level}" data-acc="${esc(l.id)}">${esc(l.id)}, ${l.merchant ? 'магазин' : 'риск ' + l.score}</button>`).join('')}</div>${f.links.length > 14 ? `<p class="note">И ещё ${f.links.length - 14}. Все видны на графе и в отчёте CSV.</p>` : ''}
      <h2>${f.bad.length ? 'Подозрительные операции' : f.mid.length ? 'Операции среднего риска' : 'Последние операции'}</h2>${txMini((flagged.length ? flagged : [...f.all].reverse()).slice(0, 12))}
      <h2>Отчёт</h2><div class="acts"><button class="btn quiet" data-pdf="${esc(id)}">Скачать PDF</button><button class="btn quiet" data-csv="${esc(id)}">Скачать CSV</button></div>`;
    if (!$('card').open) $('card').showModal(); $('card').scrollTop = 0;
  }

  /* ---------- расследование ---------- */
  function investigate(id, a = S.a) {
    const trial = a !== S.a; const b = A.briefing(a, id), x = b.facts.x;
    $('inv').innerHTML = `${trial ? '<p class="err">Справка учитывает ваши пробные переводы. В файле их нет.</p>' : ''}<div class="who"><strong>${x.score}<small> из 100</small></strong><div><h2>Счёт ${esc(id)}</h2><p>${E.LEVEL[x.level]} риск. Поступило ${money(b.facts.inSum)}, отправлено ${money(b.facts.outSum)}</p></div></div>
      <div class="brief"><div><h2>Почему такая оценка</h2><ul>${b.why.map(w => `<li>${esc(w.text)}${w.scheme ? `. <span class="note">${esc(w.scheme.text)}</span>` : ''}</li>`).join('')}</ul>
      <h2>Какие операции это показывают</h2>${b.tx.length ? txMini(b.tx, a) : '<p>Подозрительных операций у счёта нет.</p>'}</div>
      <div><h2>Что проверить</h2><ol>${b.advice.map(v => `<li>${esc(v.text)}${v.tx.length ? ` <span class="note">${v.tx.map(e => esc(e.id)).join(', ')}</span>` : ''}</li>`).join('')}</ol>
      <h2>С кем связан</h2><div class="links">${b.links.map(l => `<button class="${l.level}" data-acc="${esc(l.id)}">${esc(l.id)}, ${l.merchant ? 'магазин' : 'риск ' + l.score}</button>`).join('')}</div>
      <div class="acts" style="margin-top:18px"${trial ? ' hidden' : ''}><button class="btn quiet" data-acc="${esc(id)}">Карточка</button><button class="btn quiet" data-graph="${esc(id)}">Граф</button><button class="btn quiet" data-pdf="${esc(id)}">Скачать PDF</button></div></div></div>`;
  }
  const renderInvTop = () => { $('invTop').innerHTML = [...S.a.accounts.values()].sort((x, y) => y.score - x.score).slice(0, 8).map(x => `<button data-inv="${esc(x.id)}">${esc(x.id)}, ${x.score}</button>`).join(''); };

  /* ---------- кошельки, метод ---------- */
  function showCrypto(text, name) {
    const p = C.parse(text); if (!p.ok) { $('cryptoOut').innerHTML = `<div class="err" role="alert"><b>${esc(p.message)}</b></div>`; return; }
    const m = C.match(S.a, p.list), ws = Object.entries(m.wallets).sort((x, y) => y[1].length - x[1].length);
    $('cryptoOut').innerHTML = `<h2>${esc(name)}: совпадений ${m.hits.length} из ${p.list.length}</h2>` + (ws.length ? `<div class="hits">${ws.map(([w, hs]) => `<div class="hit"><h3>Кошелёк ${esc(w)}</h3><p>${hs.length > 1 ? 'Возможно, связан с несколькими счетами: ' + hs.length : 'Возможная связь с одним счётом'}</p>${hs.map(h => `<p>${accBtn(h.bank.to)} получил ${money(h.bank.amount)} (${esc(h.bank.id)}, ${stamp(h.bank.t)}). Через ${E.span(h.crypto.t - h.bank.t)} на кошелёк пришло ${money(h.crypto.amount)}, ${Math.round(h.share * 100)}% суммы.</p>`).join('')}</div>`).join('')}</div>` : '<p>Похожих по сумме и времени переводов не нашлось.</p>') + (p.bad ? `<p class="note">Пропущено нечитаемых строк: ${p.bad}</p>` : '');
  }
  function showQuality() {
    const q = E.quality(S.a), pc = v => Math.round(v * 100) + '%', names = l => l.slice(0, 12).map(e => esc(e.id)).join(', ') + (l.length > 12 ? ' и ещё ' + (l.length - 12) : '');
    $('qualityOut').innerHTML = `<dl class="kpi">${kpi([['Precision', pc(q.precision)], ['Recall', pc(q.recall)], ['Ложные тревоги', q.fp], ['Пропуски', q.fn]])}</dl><p style="margin-top:16px">Найдено верно: ${q.tp}.${q.fp ? ' Ложные тревоги: ' + names(q.wrong) + '.' : ''}${q.fn ? ' Пропущены: ' + names(q.missed) + '.' : ''}</p>`;
  }
  function loadLabels(text) {
    const t = P.table(text, { is_suspicious: 'label', is_fraud: 'label', suspicious: 'label', id: 'transaction_id' }), i = t.header.indexOf('transaction_id'), k = t.header.indexOf('label');
    if (i < 0 || k < 0) { $('qualityOut').innerHTML = '<div class="err" role="alert"><b>Нужны колонки transaction_id и label.</b></div>'; return; }
    const set = new Set(t.rows.filter(r => /^(1|true|yes|да)$/i.test((r[k] || '').trim())).map(r => r[i].trim())); S.a.tx.forEach(e => { e.label = set.has(e.id); }); showQuality();
  }
  function renderMethod() {
    const c = E.CFG, rows = [
      ['Цепочка посредников', 'три и больше перевода подряд, каждый не позже часа после предыдущего, на шаге теряется не больше 20%', c.chain.points],
      ['Разделили и собрали, свой признак', 'крупную сумму делят на несколько счетов, и все они пересылают деньги на один', c.split.points],
      ['Круговой маршрут, свой признак', 'деньги за сутки возвращаются на исходный счёт. Для обычного платежа в этом нет смысла, зато так создают видимость оборота', c.cycle.points],
      ['Счёт-сборщик', 'от пяти разных людей за двое суток, затем больше 80% уходит одним переводом', c.collect.points],
      ['Дробление под порог', 'от трёх переводов одному получателю за сутки, каждый не больше чем на 2% ниже круглой суммы', c.threshold.points],
      ['Ночная серия', 'от четырёх переводов разным людям за полчаса между 00:00 и 06:00', c.night.points],
      ['Карта в двух городах, свой признак', 'картой платят в другом городе раньше, чем туда можно доехать: быстрее ' + c.travel.speed + ' км/ч. До высокого уровня доходит только вместе с необычной суммой', c.travel.points],
      ['Транзитный счёт', 'деньги пришли и в течение часа почти полностью ушли, посредник один', c.transit.points],
      ['Сумма выше обычной', 'сравниваем с медианой остальных переводов счёта. Рост плавный, для сумм до 100 000 ₸ не больше 45', '0–88'],
      ['Дополнительные признаки', 'ночное время, счёт моложе 35 дней, новый получатель, одиночная сумма под порогом', '4–10'],
      ['Скидка для магазина', 'получателю платят от 10 разных людей, сам он денег не отправляет: оценка не выше 62', 'до 62']];
    $('rules').innerHTML = '<thead><tr><th>Признак<th>Что ищем<th class="num">Баллы</tr></thead><tbody>' + rows.map(r => `<tr><td><b>${r[0]}</b><td>${r[1]}<td class="num">${r[2]}</tr>`).join('') + '</tbody>';
    const a = S.a, high = a.tx.filter(e => a.res.get(e.id).level === 'high'), top = new Set([...a.ml].sort((x, y) => y[1] - x[1]).slice(0, high.length).map(x => x[0])), both = high.filter(e => top.has(e.id)).length;
    $('mlOut').textContent = a.ml.size && high.length ? `Модель без учителя ищет выбросы по сумме, часу и возрасту счёта и ничего не знает о связях. Среди ${high.length} самых необычных для неё операций ${both} совпали с нашими ${high.length} операциями высокого риска. Остальные ${high.length - both} видны только по схемам движения денег, поэтому оценку мы строим на правилах, а модель оставляем для сравнения.` : 'Слишком мало операций для модели.';
  }

  /* ---------- общее ---------- */
  function renderAll() {
    $('riskType').innerHTML = '<option value="">Все причины</option>' + E.uniq(S.a.tx.flatMap(e => S.a.res.get(e.id).types)).map(t => `<option value="${t}">${E.SCHEME[t].name}</option>`).join('');
    riskSorts(); renderPicked(); press('graphDepth', $('graphDepth').querySelector(`[data-d="${S.depth}"]`)); renderData(); renderRisks(); renderGroups(); renderInvTop(); renderMethod(); show();
  }
  function show() {
    const views = ['map', 'data', 'risks', 'graph', 'investigate', 'crypto', 'method'], v = views.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'map';
    views.forEach(n => { $('v-' + n).hidden = n !== v; }); document.querySelectorAll('#nav a').forEach(l => { if (l.hash === '#' + v) { l.setAttribute('aria-current', 'page'); $('nav').scrollLeft = l.offsetLeft - $('nav').offsetLeft - 40; } else l.removeAttribute('aria-current'); });
    if (v !== S.view) scrollTo(0, 0); S.view = v; stopPlay(); if (!S.a) return;
    if (v === 'map') { if (!T.nodes.length) dealBoard(); renderMap(); } if (v === 'graph') renderGraph(); if (v === 'investigate' && !$('inv').innerHTML) investigate(S.acc);
  }
  const go = v => { if (location.hash === '#' + v) show(); else location.hash = v; };

  document.addEventListener('click', ev => {
    const t = ev.target.closest('[data-acc],[data-inv],[data-graph],[data-mark],[data-more],[data-pdf],[data-csv],[data-close],[data-pick],[data-unpick],[data-only],[data-sort]'); if (!t || !S.a) return; const d = t.dataset;
    if ('close' in d) $('card').close();
    else if ('pick' in d) openPick();
    else if ('unpick' in d) { if (d.unpick) S.pick.delete(d.unpick); else S.pick.clear(); applyPick(); }
    else if (d.only) { resetFilters(); S.pick = new Set([d.only]); $('card').close(); applyPick(); go('data'); setTimeout(() => $('dataCount').scrollIntoView({ block: 'center' }), 60); }
    else if (d.sort) sortBy(d.sort);
    else if (d.acc) { if (!dragged) openCard(d.acc); }
    else if (d.inv) setAcc(d.inv, () => { $('card').close(); investigate(d.inv); go('investigate'); scrollTo(0, 0); });
    else if (d.graph) setAcc(d.graph, () => { $('card').close(); go('graph'); scrollTo(0, 0); });
    else if (d.mark) { S.marks.has(d.mark) ? S.marks.delete(d.mark) : S.marks.add(d.mark); try { localStorage.setItem('trace-marks', JSON.stringify([...S.marks])); } catch (e) { /* хранилище недоступно */ } document.querySelectorAll('[data-mark]').forEach(b => { if (b.dataset.mark === d.mark) b.outerHTML = markBtn(d.mark); }); }
    else if (d.more) { const li = t.closest('li'), open = li.querySelector('.more'); t.setAttribute('aria-expanded', !open); if (open) open.remove(); else li.insertAdjacentHTML('beforeend', `<div class="more">${breakdown(S.a.res.get(d.more))}<p class="note">Isolation Forest, для сравнения: ${Math.round((S.a.ml.get(d.more) || 0) * 100)} из 100</p></div>`); }
    else if (d.csv) saveFile(t, d.csv + '_report.csv', async () => R.accountCsv(S.a, d.csv), 'text/csv');
    else if (d.pdf) saveFile(t, d.pdf + '_report.pdf', () => R.accountPdf(S.a, d.pdf), 'application/pdf');
  });
  document.addEventListener('keydown', ev => { if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.matches('g[data-acc]')) { ev.preventDefault(); openCard(ev.target.dataset.acc); } });
  async function saveFile(btn, name, make, type) { const old = btn.textContent; btn.disabled = true; btn.textContent = 'Готовим файл…'; try { await R.save(name, await make(), type); } catch (e) { const t = e && /declin|cancel/i.test(e.code || '') ? '' : 'Не удалось сохранить ' + name + '. Попробуйте ещё раз.'; if (t) { $('card').close(); say(t); console.error(e); } } btn.disabled = false; btn.textContent = old; }
  const openPick = () => { $('pickSearch').value = $('pickPaste').value = ''; renderPick(); $('pick').showModal(); $('pick').scrollTop = 0; };
  $('pickSearch').oninput = $('pickSort').onchange = renderPick;
  $('pickList').onchange = e => { const id = e.target.dataset.p; if (e.target.checked) S.pick.add(id); else S.pick.delete(id); const top = $('pick').scrollTop; $('pickInfo').textContent = 'Выбрано: ' + S.pick.size; $('pickDone').textContent = S.pick.size ? 'Показать ' + E.plural(S.pick.size, 'счёт', 'счёта', 'счетов') : 'Показать все счета'; $('pick').scrollTop = top; };
  $('pickHigh').onclick = () => { S.a.accounts.forEach(x => { if (x.level === 'high') S.pick.add(x.id); }); renderPick(); };
  $('pickFound').onclick = () => { pickMatches().forEach(x => S.pick.add(x.id)); renderPick(); };
  $('pickNone').onclick = () => { S.pick.clear(); renderPick(); };
  $('pickPaste').onchange = () => { const ids = $('pickPaste').value.split(/[\s,;]+/).filter(Boolean), known = new Map([...S.a.accounts.keys()].map(i => [i.toLowerCase(), i])), miss = ids.filter(i => !known.has(i.toLowerCase())); ids.forEach(i => { const k = known.get(i.toLowerCase()); if (k) S.pick.add(k); }); renderPick(); if (miss.length) $('pickInfo').textContent += '. Нет в файле: ' + miss.slice(0, 5).join(', '); };
  $('pickDone').onclick = $('pickClose').onclick = () => $('pick').close();
  $('pick').onclose = () => { if (S.pick.size && S.view === 'graph') { S.depth = -1; press('graphDepth', $('graphDepth').querySelector('[data-d="-1"]')); } applyPick(); };
  $('pick').addEventListener('click', e => { if (e.target === $('pick')) $('pick').close(); });
  $('card').addEventListener('click', e => { if (e.target === $('card')) $('card').close(); });

  $('file').onchange = e => readFile(e.target, loadOwn); $('cryptoFile').onchange = e => readFile(e.target, showCrypto); $('labels').onchange = e => readFile(e.target, loadLabels);
  $('drop').ondragover = e => { e.preventDefault(); $('drop').classList.add('over'); }; $('drop').ondragleave = () => $('drop').classList.remove('over');
  $('drop').ondrop = e => { e.preventDefault(); $('drop').classList.remove('over'); readFile(e.dataTransfer.files[0], loadOwn); };
  $('demo').onclick = () => { if (S.demo) load(S.demo, 'transactions.csv, демо-файл'); else say('Демо-файл не загрузился. Выберите data/transactions.csv вручную.'); };
  $('cryptoDemo').onclick = () => S.a && showCrypto(C.DEMO, 'Учебный пример');
  $('showLines').onclick = () => { if (S.a) { S.showLines = !S.showLines; renderMap(); } };
  /* доска: нажатие соединяет, перетаскивание двигает кружок */
  const bs = $('bSvg'); let grab = null;
  bs.onpointerdown = e => { const t = e.target.closest('[data-n]'); if (!t) { if (T.sel) { T.sel = ''; tip(HINT); drawBoard(); } return; } grab = { n: T.nodes.find(n => n.id === t.dataset.n), x: e.clientX, y: e.clientY, moved: false }; bs.setPointerCapture(e.pointerId); };
  bs.onpointermove = e => { if (!grab) return; const dx = e.clientX - grab.x, dy = e.clientY - grab.y; if (!grab.moved && Math.hypot(dx, dy) < 7) return; grab.moved = true; const b = bs.getBoundingClientRect(); grab.n.x = Math.min(b.width - 28, Math.max(28, e.clientX - b.left)); grab.n.y = Math.min(b.height - 42, Math.max(24, e.clientY - b.top)); paintBoard(); };
  bs.onpointerup = () => { const g0 = grab; grab = null; if (g0 && !g0.moved) tapNode(g0.n.id); }; bs.onpointercancel = () => { grab = null; };
  bs.onkeydown = e => { const t = e.target.closest('[data-n]'); if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); const id = t.dataset.n; tapNode(id); [...bs.querySelectorAll('[data-n]')].find(n => n.dataset.n === id).focus(); } };
  $('bNext').onclick = e => { const id = e.target.dataset.next; if (!id) return; const from = T.sel; if (!T.nodes.some(n => n.id === id)) { if (T.nodes.length >= 16) { tip('На доске уже 16 счетов. Нажмите «Другие счета», чтобы начать заново.'); return; } const near = T.nodes.find(n => n.id === from); keep(); place(id, near); T.links.push({ from, to: id, own: [] }); T.sel = ''; tip('Связь добавлена. Шаг 2. Нажмите «Проверить связь» или продолжите линию.'); drawBoard(); } else connect(from, id); };
  const addNode = () => { if (!S.a) return; let id = $('bAcc').value.trim(); if (!id) { tip('Введите номер счёта.'); return; } id = [...S.a.accounts.keys()].find(k => k.toLowerCase() === id.toLowerCase()) || id.slice(0, 40); if (T.nodes.some(n => n.id === id)) { tip(id + ' уже на доске.'); return; } if (T.nodes.length >= 16) { tip('На доске уже 16 счетов. Нажмите «Другие счета», чтобы начать заново.'); return; } keep(); place(id); $('bAcc').value = ''; tip(inFile(id) ? id + ' добавлен.' : id + ' добавлен. В файле его нет, поэтому для него нужны пробные переводы.'); drawBoard(); };
  $('bAdd').onclick = addNode; $('bAcc').onkeydown = e => { if (e.key === 'Enter') addNode(); };
  $('bDeal').onclick = () => { if (S.a) { endTour(); dealBoard(); $('bSvg').scrollIntoView({ block: 'center' }); } }; $('bCheck').onclick = () => { if (S.a && T.links.length) { endTour(); checkBoard(); } };
  $('tourGo').onclick = () => S.a && startTour(); $('tourNext').onclick = tourStep; $('tourEnd').onclick = () => { endTour(); dealBoard(); };
  $('bUndo').onclick = () => { if (!T.past.length) return; [T.nodes, T.links] = JSON.parse(T.past.pop()); T.sel = ''; T.out = null; T.edit = -1; $('bOut').innerHTML = ''; tip('Последний шаг отменён.'); drawBoard(); };
  $('bClear').onclick = () => { keep(); T.links = []; T.sel = ''; tip(HINT); drawBoard(); };
  $('bLinks').onclick = e => { const d = e.target.dataset; if (d.cut) { keep(); T.links.splice(+d.cut, 1); drawBoard(); } else if (d.flip) { const l = T.links[+d.flip]; if (T.links.some(z => z.from === l.to && z.to === l.from)) { tip('Обратная связь уже есть.'); return; } keep(); T.links[+d.flip] = { from: l.to, to: l.from, own: l.own.map(o => ({ ...o, from: l.to, to: l.from })) }; drawBoard(); } else if (d.own) { T.edit = T.edit === +d.own ? -1 : +d.own; drawBoard(); if ($('ownSum')) $('ownSum').focus(); } };
  $('bLinks').onsubmit = e => { e.preventDefault(); const i = T.edit, l = T.links[i], sum = +$('ownSum').value, t = P.parseTime($('ownTime').value); if (!(sum > 0) || Number.isNaN(t)) { tip('Укажите сумму больше нуля и дату.'); return; } keep(); const x = S.a.accounts.get(l.from); T.links[i].own.push({ id: 'Проба-' + ++T.seq, t, from: l.from, to: l.to, amount: sum, channel: 'mobile', city: '', age: x ? x.ageAt : null, own: true }); tip('Пробный перевод добавлен. Нажмите «Проверить связь».'); drawBoard(); };
  $('lineFilter').onclick = e => { const b = e.target.closest('button'); if (b) { S.line = b.dataset.t; renderMap(); } };
  $('dataFilters').oninput = e => { if (!S.a) return; if (e.target.id === 'dfSort' && e.target.value !== 'custom') { const [k, d] = e.target.value.split(':'); S.sort = [k || '', +d || 1]; } S.dataPage = 0; renderData(); };
  $('dfReset').onclick = () => { if (S.a) { resetFilters(); S.pick.clear(); applyPick(); } };
  $('saveTable').onclick = e => S.a && saveFile(e.target, 'trace_table.csv', async () => R.tableCsv(S.a, dataList()), 'text/csv');
  $('template').onclick = e => saveFile(e.target, 'trace_template.csv', async () => '\uFEFF' + P.COLUMNS.join(',') + '\nT000001,2026-11-14 03:12:45,ACC0001,ACC0002,49900,mobile,Актобе,12\nT000002,2026-11-14 10:05:00,ACC0002,ACC0003,15000,card,Алматы,340\n', 'text/csv');
  ['riskSearch', 'riskLevel', 'riskType', 'riskSort'].forEach(i => { $(i).oninput = () => { if (S.a) { S.riskPage = 0; renderRisks(); } }; });
  $('riskMode').onclick = e => { const b = e.target.closest('button'); if (b && S.a) { S.mode = b.dataset.m; S.riskPage = 0; press('riskMode', b); riskSorts(); renderRisks(); } };
  $('saveResults').onclick = e => S.a && saveFile(e.target, 'results.csv', async () => E.resultsCsv(S.input, S.a), 'text/csv');
  $('graphDepth').onclick = e => { const b = e.target.closest('button'); if (b && S.a) { if (b.dataset.d === '-1' && !S.pick.size) { openPick(); return; } S.depth = +b.dataset.d; press('graphDepth', b); renderGraph(); } };
  $('graphOnly').onchange = () => S.a && renderGraph(); $('graphAcc').onchange = () => S.a && setAcc($('graphAcc').value, renderGraph); $('graphCard').onclick = () => S.a && openCard(S.acc); $('play').onclick = () => g && play();
  $('invGo').onclick = () => S.a && setAcc($('invAcc').value, () => investigate(S.acc)); $('invAcc').onkeydown = e => { if (e.key === 'Enter') $('invGo').click(); };
  $('zin').onclick = () => zoom(.75); $('zout').onclick = () => zoom(1.33); $('zfit').onclick = () => setBox(full);

  /* перетаскивание и масштаб графа, на телефоне двумя пальцами */
  const svg = $('graphSvg'), touches = new Map(); let dragged = false, pinch = 0;
  svg.onpointerdown = e => { touches.set(e.pointerId, [e.clientX, e.clientY]); dragged = false; pinch = 0; };
  svg.onpointermove = e => { const p = touches.get(e.pointerId); if (!p) return; const k = box[2] / svg.clientWidth, dx = e.clientX - p[0], dy = e.clientY - p[1];
    if (touches.size === 1) { if (!dragged && Math.hypot(dx, dy) < 6) return; if (!dragged) { dragged = true; svg.setPointerCapture(e.pointerId); } setBox([box[0] - dx * k, box[1] - dy * k, box[2], box[3]]); }
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    if (touches.size === 2) { dragged = true; const [q, z] = [...touches.values()], d = Math.hypot(q[0] - z[0], q[1] - z[1]); if (pinch) zoom(pinch / d); pinch = d; } };
  svg.onpointerup = svg.onpointercancel = e => { touches.delete(e.pointerId); pinch = 0; setTimeout(() => { dragged = false; }, 30); };
  svg.addEventListener('wheel', e => { e.preventDefault(); const r = svg.getBoundingClientRect(); zoom(e.deltaY > 0 ? 1.12 : .89, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height); }, { passive: false });

  addEventListener('hashchange', show); let lastW = innerWidth, wait;
  addEventListener('resize', () => { if (innerWidth === lastW) return; lastW = innerWidth; clearTimeout(wait); wait = setTimeout(show, 150); });

  show();
  fetch('data/transactions.csv').then(r => { if (!r.ok) throw new Error(r.status); return r.text(); }).then(t => { S.demo = t; if (!S.a) load(t, 'transactions.csv, демо-файл'); })
    .catch(e => { console.error(e); if (!S.a) { $('mapTitle').textContent = 'Загрузите файл с операциями'; $('bOut').innerHTML = '<p>Демо-файл не открылся. Если вы открыли index.html двойным щелчком, перейдите в «Данные» и выберите data/transactions.csv.</p>'; go('data'); } });
}
