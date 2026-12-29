/* Выгрузки: CSV и PDF-отчёт по счёту. PDF собирается из страниц-картинок, поэтому кириллица видна везде. */
(function (root) {
  const E = root.TraceEngine, A = root.TraceAssistant, G = root.TraceGraph, L = root.TraceLines;

  async function save(filename, data, type) {
    const blob = data instanceof Blob ? data : new Blob([data], { type });
    if (root.claude && root.claude.use) { const d = await root.claude.use('downloads'); if (d) return d.save({ filename, data: blob }); }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  const cell = s => /[",\n;]/.test(s) ? '"' + String(s).replace(/"/g, '""') + '"' : s;
  const accountCsv = (a, id) => tableCsv(a, A.facts(a, id).all);
  function tableCsv(a, list) {
    return '\uFEFFtransaction_id,timestamp,sender_account,receiver_account,amount,channel,city,sender_account_age_days,risk_score,level,reasons\n' + list.map(e => { const r = a.res.get(e.id); return [e.id, new Date(e.t).toISOString().slice(0, 19).replace('T', ' '), e.from, e.to, e.amount, e.channel, e.city, e.age === null ? '' : e.age, r.score, E.LEVEL[r.level], r.reasons.join('; ')].map(cell).join(','); }).join('\n') + '\n';
  }

  function pages(a, id) {
    const W = 1240, H = 1754, M = 90, list = []; let c, y;
    const page = () => { const cv = document.createElement('canvas'); cv.width = W; cv.height = H; c = cv.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, W, H); c.fillStyle = '#e6261f'; c.fillRect(0, 0, W, 14); y = M; list.push(cv); };
    const text = (s, size = 24, bold, color = '#101214', x = M) => {
      c.font = (bold ? '700 ' : '400 ') + size + 'px "Golos Text", Arial, sans-serif'; let line = '';
      const put = () => { if (y + size * 1.4 > H - 80) { page(); c.font = (bold ? '700 ' : '400 ') + size + 'px "Golos Text", Arial, sans-serif'; } c.fillStyle = color; c.fillText(line, x, y + size); y += size * 1.4; };
      for (const w of s.split(' ')) { if (line && c.measureText(line + ' ' + w).width > W - M - x) { put(); line = w; } else line = line ? line + ' ' + w : w; } put();
    };
    const b = A.briefing(a, id), f = b.facts, x = f.x;
    page();
    text('TRACE Lite. Справка для аналитика', 22, false, '#5a6067'); text('Счёт ' + id, 50, true);
    text('Риск ' + x.score + ' из 100, уровень ' + E.LEVEL[x.level], 30, true, x.level === 'high' ? '#c81f19' : '#101214'); y += 8;
    text('Поступило ' + E.money(f.inSum) + ', отправлено ' + E.money(f.outSum) + '. Связанных счетов: ' + f.links.length + '. Подозрительных операций: ' + f.bad.length + '.'); y += 16;
    text('Почему такая оценка', 30, true); b.why.forEach(w => text('• ' + w.text + (w.scheme ? '. ' + w.scheme.text : ''))); y += 16;
    const g = G.layout(G.neighbourhood(a, id, x.schemes.length ? 0 : 1, false), W - 2 * M, 560); if (y + 620 > H - 80) page();
    text('Граф связей', 30, true); c.save(); c.translate(M, y); c.fillStyle = '#f1f3f5'; c.fillRect(0, 0, W - 2 * M, 560);
    for (const e of g.edges) { const p = e.p, ang = Math.atan2(p[5] - p[3], p[4] - p[2]); c.strokeStyle = c.fillStyle = e.bad ? '#e6261f' : '#9aa3ab'; c.lineWidth = e.width; c.beginPath(); c.moveTo(p[0], p[1]); c.quadraticCurveTo(p[2], p[3], p[4], p[5]); c.stroke(); c.beginPath(); c.moveTo(p[4] + 8 * Math.cos(ang), p[5] + 8 * Math.sin(ang)); c.lineTo(p[4] - 9 * Math.cos(ang - .7), p[5] - 9 * Math.sin(ang - .7)); c.lineTo(p[4] - 9 * Math.cos(ang + .7), p[5] - 9 * Math.sin(ang + .7)); c.fill(); }
    c.textAlign = 'center'; c.font = '700 15px "Golos Text", Arial, sans-serif';
    for (const n of g.nodes) { const l = n.acc.level; c.fillStyle = l === 'high' ? '#e6261f' : l === 'mid' ? '#ffb400' : '#fff'; c.strokeStyle = n.d ? '#5a6067' : '#101214'; c.lineWidth = n.d ? 2 : 6; c.beginPath(); c.arc(n.x, n.y, 21, 0, 7); c.fill(); c.stroke(); c.fillStyle = l === 'high' ? '#fff' : '#101214'; c.fillText(L.short(n.id), n.x, n.y + 5); }
    c.restore(); c.textAlign = 'left'; y += 584;
    text('Операции, вызвавшие подозрение', 30, true); if (!b.tx.length) text('Таких операций нет.');
    b.tx.forEach(e => { const r = a.res.get(e.id); text(e.id + ', ' + E.stamp(e.t) + ', ' + e.from + ' → ' + e.to + ', ' + E.money(e.amount) + ', риск ' + r.score, 24, true); text(r.reasons.join('; '), 22, false, '#5a6067'); }); y += 16;
    text('Что проверить', 30, true); b.advice.forEach((v, i) => text((i + 1) + '. ' + v.text + (v.tx.length ? ' (' + v.tx.map(e => e.id).join(', ') + ')' : ''))); y += 20;
    text('Оценка подсказывает, где проверить внимательнее. Она не доказывает вину и не является основанием для заморозки денег. Решение принимает аналитик. Данные вымышлены.', 22, false, '#5a6067');
    return list;
  }

  /** Минимальный PDF: на каждой странице A4 одна JPEG-картинка. */
  async function pdf(canvases) {
    const enc = new TextEncoder(), parts = [], offs = []; let len = 0;
    const put = d => { const u = typeof d === 'string' ? enc.encode(d) : d; parts.push(u); len += u.length; };
    const obj = (n, d) => { offs[n] = len; put(n + ' 0 obj\n' + d); };
    put('%PDF-1.4\n'); obj(1, '<</Type/Catalog/Pages 2 0 R>>\nendobj\n');
    obj(2, '<</Type/Pages/Count ' + canvases.length + '/Kids[' + canvases.map((_, i) => 3 + i * 3 + ' 0 R').join(' ') + ']>>\nendobj\n');
    for (let i = 0; i < canvases.length; i++) {
      const n = 3 + i * 3, img = new Uint8Array(await (await new Promise(r => canvases[i].toBlob(r, 'image/jpeg', .9))).arrayBuffer()), draw = 'q 595 0 0 842 0 0 cm /I Do Q';
      obj(n, '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</XObject<</I ' + (n + 2) + ' 0 R>>>>/Contents ' + (n + 1) + ' 0 R>>\nendobj\n');
      obj(n + 1, '<</Length ' + draw.length + '>>stream\n' + draw + '\nendstream\nendobj\n');
      obj(n + 2, '<</Type/XObject/Subtype/Image/Width ' + canvases[i].width + '/Height ' + canvases[i].height + '/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ' + img.length + '>>stream\n'); put(img); put('\nendstream\nendobj\n');
    }
    const at = len, total = 3 + canvases.length * 3;
    put('xref\n0 ' + total + '\n0000000000 65535 f \n' + offs.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') + 'trailer<</Size ' + total + '/Root 1 0 R>>\nstartxref\n' + at + '\n%%EOF');
    return new Blob(parts, { type: 'application/pdf' });
  }
  root.TraceReport = { save, accountCsv, tableCsv, accountPdf: async (a, id) => { await document.fonts.ready; return pdf(pages(a, id)); } };
})(this);
