// Локальный сервер без зависимостей: node scripts/serve.js, затем http://localhost:8000
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..'), port = +process.env.PORT || 8000;
const TYPE = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.csv': 'text/csv', '.md': 'text/plain' };
http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  const file = path.resolve(root, '.' + (url === '/' ? '/index.html' : url));
  if (!file.startsWith(root + path.sep) || path.relative(root, file).split(path.sep).some(p => p.startsWith('.'))) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => { if (err) { res.writeHead(404); return res.end('Не найдено'); } res.writeHead(200, { 'Content-Type': (TYPE[path.extname(file)] || 'application/octet-stream') + '; charset=utf-8' }); res.end(data); });
}).listen(port, '127.0.0.1', () => console.log('TRACE Lite: http://localhost:' + port));
