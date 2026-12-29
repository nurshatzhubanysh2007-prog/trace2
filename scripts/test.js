// Проверки движка: node scripts/test.js
const assert = require('assert'), fs = require('fs'), path = require('path');
const P = require('../js/parse.js'), E = require('../js/engine.js'), A = require('../js/assistant.js'), C = require('../js/crypto.js'), B = require('../js/board.js');
const root = path.join(__dirname, '..'), HEAD = P.COLUMNS.join(',');
const test = (name, fn) => { fn(); console.log('ок  ' + name); };
const demo = P.parseTransactions(fs.readFileSync(path.join(root, 'data/transactions.csv'), 'utf8')), a = E.analyze(demo.tx);

test('демо-файл читается целиком', () => { assert.equal(demo.tx.length, 1000); assert.equal(demo.errors.length, 0); });
test('results.csv совпадает с движком', () => assert.equal(fs.readFileSync(path.join(root, 'results.csv'), 'utf8'), E.resultsCsv(demo.tx, a)));
test('оценки 0–100, 1–3 причины, баллы сходятся', () => {
  for (const r of [...a.res.values(), ...a.accounts.values()]) { assert(Number.isInteger(r.score) && r.score >= 0 && r.score <= 100); assert(r.reasons.length >= 1 && r.reasons.length <= 3 && r.reasons.every(Boolean)); }
  for (const r of a.res.values()) assert.equal(r.parts.reduce((s, p) => s + p.points, 0), r.score);
});
test('город, канал и возраст не единственная причина высокого риска', () => { for (const r of a.res.values()) if (r.level === 'high') assert(r.parts.some(p => !['travel', 'newAccount'].includes(p.key) && p.points >= 10)); });
test('порядок строк не меняет оценки', () => { const b = E.analyze([...demo.tx].reverse()); for (const e of demo.tx) assert.equal(b.res.get(e.id).score, a.res.get(e.id).score); });
test('файлы с ошибками не роняют разбор', () => {
  assert(!P.parseTransactions('').ok); assert(!P.parseTransactions('a,b\n1,2').ok); assert(!P.parseTransactions(HEAD).ok);
  const r = P.parseTransactions(HEAD + '\nT1,2026-11-14 03:12:45,A,B,100,web,X,5\nT1,2026-11-14 03:12:45,A,B,100,web,X,5\nT2,вчера,A,B,100,web,X,5\nT3,2026-11-14 03:12:45,A,B,-5,web,X,5\nT4,2026-11-14');
  assert.equal(r.tx.length, 1); assert.equal(r.errors.length, 4); E.analyze(r.tx);
});
test('разделители ; и табуляция, колонка id, кавычки', () => { for (const s of [';', '\t']) assert.equal(P.parseTransactions(['id', ...P.COLUMNS.slice(1)].join(s) + '\r\n' + ['T1', '2026-11-14 03:12:45', 'A', 'B', '"49 900"', 'web', '"Ак""тобе"', '5'].join(s)).tx[0].amount, 49900); });

test('своя таблица: русские заголовки, другой порядок, нет части колонок', () => {
  const p = P.parseTransactions('Дата;Сумма;Получатель;Отправитель\n14.11.2026 03:12;49 900,50 ₸;B;A'); assert(!p.ok && p.needMap);
  const m = P.parseTransactions('Дата;Сумма;Получатель;Отправитель\n14.11.2026 03:12;49 900,50 ₸;B;A', { ...p.guess, city: -1 });
  assert(m.ok); assert.deepEqual([m.tx[0].from, m.tx[0].amount, m.tx[0].t, m.tx[0].age], ['A', 49900.5, Date.UTC(2026, 10, 14, 3, 12), null]); assert.equal(E.analyze(m.tx).res.get(m.tx[0].id).parts.some(x => x.key === 'newAccount'), false);
});
test('суммы и даты в разной записи', () => { assert.equal(P.parseAmount('1,234.50'), 1234.5); assert.equal(P.parseAmount('1.234,50'), 1234.5); assert.equal(P.parseAmount('12,500'), 12500); assert.equal(P.parseAmount('12,5'), 12.5); assert(Number.isNaN(P.parseTime('31.02.2026 10:00'))); });
test('другой масштаб сумм: схемы те же', () => { const b = E.analyze(demo.tx.map(e => ({ ...e, amount: e.amount / 500 }))); const n = t => b.schemes.filter(s => s.type === t).length; assert.equal(n('chain'), 5); assert.equal(n('cycle'), 2); assert.equal(n('collect'), 2); E.analyze(demo.tx); });

/* Новые данные, которых движок не видел: другие счета, суммы и даты. */
const row = (i, t, f, to, m, ch = 'mobile', city = 'Алматы', age = 400) => ({ id: 'N' + i, t: Date.UTC(2027, 2, 1) + t * 6e4, from: f, to, amount: m, channel: ch, city, age });
const noise = Array.from({ length: 200 }, (_, i) => row('n' + i, 600 + i * 137 % 840 + (i % 20) * 1440, 'U' + i % 25, 'S' + i % 3, 4000 + i * 911 % 21000));
const high = (extra) => { const b = E.analyze([...noise, ...extra]); return extra.map(e => b.res.get(e.id).level); };
const all = (name, tx) => test('новые данные: ' + name, () => assert.deepEqual(high(tx), tx.map(() => 'high')));
all('цепочка', [row(1, 700, 'U1', 'M1', 350000), row(2, 730, 'M1', 'M2', 330000), row(3, 770, 'M2', 'M3', 300000)]);
all('круг', [row(1, 700, 'U1', 'U2', 180000), row(2, 900, 'U2', 'U3', 177000), row(3, 1100, 'U3', 'U1', 174000)]);
all('сборщик', [...Array.from({ length: 7 }, (_, i) => row(i, 700 + i * 90, 'U' + i, 'K', 20000 + i * 1000)), row(9, 1400, 'K', 'Z', 155000)]);
all('дробление', [1, 2, 3, 4].map(i => row(i, 700 + i * 30, 'U5', 'Q', 199500)));
test('новые данные: карта в двух городах', () => {
  const b = E.analyze([...noise, row('p', 1440, 'U0', 'S0', 15000, 'card'), row('q', 1452, 'U0', 'S1', 60000, 'card', 'Астана')]);
  assert.equal(b.res.get('Nq').level, 'high'); assert.equal(b.res.get('Np').level, 'low');
});
test('новые данные: обычные операции почти без ложных тревог', () => { const b = E.analyze(noise); assert(b.tx.filter(e => b.res.get(e.id).level === 'high').length <= 2); });
test('справка есть у каждого счёта', () => { for (const id of a.accounts.keys()) assert(A.briefing(a, id).advice.length); });
test('кошельки: учебный пример', () => assert.equal(C.match(a, C.parse(C.DEMO).list).hits.length, 4));
test('доска: подозрительная, обычная, пустая связь и пробная цепочка', () => {
  const L = (from, to, own = []) => ({ from, to, own }), own = (i, f, to, m, amount) => ({ id: 'Проба-' + i, t: Date.UTC(2026, 11, 5, 12, m), from: f, to, amount, channel: 'mobile', city: '', age: null, own: true });
  const bad = B.check(a, [L('ACC0214', 'ACC0127'), L('ACC0127', 'ACC0108')]); assert.equal(bad.status, 'high'); assert(['ACC0127', 'ACC0108'].includes(bad.focus));
  assert.equal(B.check(a, [L('ACC0010', 'ACC0002')]).status, 'low'); assert.equal(B.check(a, [L('ACC0060', 'ACC0001')]).status, 'none');
  const t = B.check(a, [L('ACC0010', 'X1', [own(1, 'ACC0010', 'X1', 0, 300000)]), L('X1', 'X2', [own(2, 'X1', 'X2', 20, 290000)]), L('X2', 'X3', [own(3, 'X2', 'X3', 40, 280000)])]);
  assert.equal(t.status, 'high'); assert(t.rows.every(r => r.level === 'high')); assert.equal(E.resultsCsv(demo.tx, a), fs.readFileSync(path.join(root, 'results.csv'), 'utf8'));
  for (let i = 0; i < 50; i++) assert(B.deal(a).length >= 3);
});
