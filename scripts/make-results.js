// Пересчитывает results.csv тем же движком, что и сайт: node scripts/make-results.js [файл.csv]
const fs = require('fs'), path = require('path');
const P = require('../js/parse.js'), E = require('../js/engine.js');
const root = path.join(__dirname, '..'), file = process.argv[2] || path.join(root, 'data/transactions.csv');
const parsed = P.parseTransactions(P.decode(fs.readFileSync(file)));
if (!parsed.ok) { console.error(parsed.message); process.exit(1); }
const a = E.analyze(parsed.tx), out = path.join(root, 'results.csv');
fs.writeFileSync(out, E.resultsCsv(parsed.tx, a));
const n = l => [...a.res.values()].filter(r => r.level === l).length;
console.log(`Записано ${parsed.tx.length} оценок в results.csv. Высокий: ${n('high')}, средний: ${n('mid')}, низкий: ${n('low')}. Пропущено строк: ${parsed.errors.length}`);
