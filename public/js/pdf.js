// Lille PDF-generator til print fra hjemmeskærmen på iPhone/iPad, hvor window.print()
// ikke gør noget. PDF'en sendes til delemenuen, som har "Udskriv".
// Bruger PDF'ens indbyggede Helvetica (WinAnsi), så ingen skrifttyper skal indlejres.

const W = 595, H = 842, M = 42; // A4 i punkter
const BOTTOM = H - M;

const WIN_ANSI = {
  '€': 0x80, '‚': 0x82, '„': 0x84, '…': 0x85, 'Š': 0x8a, 'Œ': 0x8c, 'Ž': 0x8e, '‘': 0x91, '’': 0x92,
  '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '™': 0x99, 'š': 0x9a, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f,
};
const FRACTIONS = { '⅓': '1/3', '⅔': '2/3', '⅛': '1/8' };
const encodable = c => c in WIN_ANSI || (c >= ' ' && c <= '~') || (c >= '\u00a0' && c <= '\u00ff');

/** Tegn uden for WinAnsi: brug grundbogstavet, hvis der er et (ő → o), ellers udelades de (emoji) */
export function toWinAnsi(v) {
  return [...String(v ?? '').normalize('NFC').replace(/\s/g, ' ')]
    .map(c => encodable(c) ? c : FRACTIONS[c] ?? [...c.normalize('NFKD')].filter(encodable).join(''))
    .join('').replace(/ {2,}/g, ' ').trim();
}

const FONTS = ['Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique'];
const CSS_FONT = ['', 'bold ', 'italic '];
let measureCtx;
function textWidth(str, size, font) {
  measureCtx ||= document.createElement('canvas').getContext('2d');
  measureCtx.font = `${CSS_FONT[font]}100px Helvetica, Arial, sans-serif`;
  return measureCtx.measureText(str).width * size / 100;
}

function wrap(v, max, size, font) {
  const lines = [];
  let line = '';
  for (let word of toWinAnsi(v).split(' ')) {
    const joined = line ? `${line} ${word}` : word;
    if (textWidth(joined, size, font) <= max) { line = joined; continue; }
    if (line) lines.push(line);
    // Et ord, der er bredere end linjen, brækkes
    while (word.length > 1 && textWidth(word, size, font) > max) {
      let n = word.length - 1;
      while (n > 1 && textWidth(word.slice(0, n), size, font) > max) n--;
      lines.push(word.slice(0, n));
      word = word.slice(n);
    }
    line = word;
  }
  if (line) lines.push(line);
  return lines;
}

function createPdf() {
  const pages = [];
  const page = n => { while (pages.length <= n) pages.push([]); return pages[n]; };
  const f = n => n.toFixed(2);
  return {
    /** y er tekstens grundlinje, målt fra sidens top */
    text(p, x, y, str, { size = 10, font = 0, gray = 0.07 } = {}) {
      const hex = [...str].map(c => (WIN_ANSI[c] ?? c.charCodeAt(0)).toString(16).padStart(2, '0')).join('');
      page(p).push(`${gray} g BT /F${font} ${size} Tf ${f(x)} ${f(H - y)} Td <${hex}> Tj ET`);
    },
    line(p, x1, y1, x2, y2, { gray = 0.87, width = 0.6 } = {}) {
      page(p).push(`${gray} G ${width} w ${f(x1)} ${f(H - y1)} m ${f(x2)} ${f(H - y2)} l S`);
    },
    box(p, x, y, w, h, gray) {
      page(p).push(`0.3 G 0.8 w ${gray === undefined ? '' : `${gray} g `}${f(x)} ${f(H - y - h)} ${f(w)} ${f(h)} re ${gray === undefined ? 'S' : 'f'}`);
    },
    blob() {
      page(0);
      const objs = [];
      const first = 3 + FONTS.length; // 1 = katalog, 2 = sider, derefter skrifttyper
      objs.push('<< /Type /Catalog /Pages 2 0 R >>');
      objs.push(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${first + i * 2} 0 R`).join(' ')}] >>`);
      for (const name of FONTS) objs.push(`<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`);
      const fonts = FONTS.map((_, i) => `/F${i} ${3 + i} 0 R`).join(' ');
      pages.forEach((ops, i) => {
        const stream = ops.join('\n');
        objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << ${fonts} >> >> /Contents ${first + i * 2 + 1} 0 R >>`);
        objs.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
      });
      let out = '%PDF-1.4\n';
      const offsets = objs.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
      const xref = out.length;
      out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
      out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
      return new Blob([out], { type: 'application/pdf' });
    },
  };
}

function heading(pdf, title, sub) {
  pdf.text(0, M, M + 16, toWinAnsi(title), { size: 18, font: 1 });
  pdf.text(0, M, M + 32, toWinAnsi(sub), { size: 10, gray: 0.35 });
  return M + 50;
}

/** columns: to lister af { title, items: [{ name, amount, checked }] } */
export function shoppingListPdf({ title, sub, columns }) {
  const pdf = createPdf();
  const top = heading(pdf, title, sub);
  const gap = 22, colW = (W - 2 * M - gap) / 2;

  columns.forEach((cats, c) => {
    const x = M + c * (colW + gap);
    let p = 0, y = top;
    const room = h => { if (y + h > BOTTOM) { p++; y = M; } };
    for (const cat of cats) {
      room(44); // overskriften må ikke stå alene nederst
      pdf.text(p, x, y + 10, toWinAnsi(cat.title).toUpperCase(), { size: 8.5, font: 1, gray: 0.35 });
      pdf.line(p, x, y + 15, x + colW, y + 15, { gray: 0.75, width: 1.4 });
      y += 18;
      for (const item of cat.items) {
        const amount = toWinAnsi(item.amount);
        const amountW = amount ? textWidth(amount, 10, 1) : 0;
        const lines = wrap(item.name, colW - 18 - (amountW ? amountW + 10 : 0), 10.5, 0);
        const h = 8 + Math.max(1, lines.length) * 13;
        room(h);
        const gray = item.checked ? 0.65 : 0.07;
        pdf.box(p, x + 1, y + 6, 9, 9);
        if (item.checked) {
          pdf.line(p, x + 3, y + 10.5, x + 5, y + 13, { gray: 0.3, width: 1.2 });
          pdf.line(p, x + 5, y + 13, x + 9, y + 7.5, { gray: 0.3, width: 1.2 });
        }
        lines.forEach((l, i) => {
          pdf.text(p, x + 18, y + 14 + i * 13, l, { size: 10.5, gray });
          if (item.checked) pdf.line(p, x + 18, y + 10.5 + i * 13, x + 18 + textWidth(l, 10.5, 0), y + 10.5 + i * 13, { gray });
        });
        if (amount) pdf.text(p, x + colW - amountW, y + 14, amount, { size: 10, font: 1, gray: item.checked ? 0.65 : 0.25 });
        pdf.line(p, x, y + h, x + colW, y + h);
        y += h;
      }
      y += 12;
    }
  });
  return pdf.blob();
}

/** days: [{ name, date, meals: [{ label, name, servings }], events: [tekst], note }] */
export function mealplanPdf({ title, sub, days }) {
  const pdf = createPdf();
  const right = W - M;
  let p = 0, y = heading(pdf, title, sub);
  const room = h => { if (y + h > BOTTOM) { p++; y = M; } };

  for (const day of days) {
    const rows = day.meals.map(m => ({ ...m, lines: wrap(m.name, right - M - 150, 11, 0) }));
    const extra = [
      ...day.events.flatMap(e => wrap(`• ${e}`, right - M - 20, 9.5, 0).map(t => ({ t, font: 0 }))),
      ...String(day.note || '').split('\n').flatMap(n => wrap(n, right - M - 20, 9.5, 2)).map(t => ({ t, font: 2 })),
    ];
    const height = 22 + (rows.length ? rows.reduce((s, r) => s + 9 + Math.max(1, r.lines.length) * 14, 0) : 23)
      + (extra.length ? 8 + extra.length * 13 : 0);
    room(Math.min(height, BOTTOM - M)); // hold dagen samlet på én side

    pdf.box(p, M, y, right - M, 22, 0.95);
    const name = toWinAnsi(day.name).toUpperCase();
    pdf.text(p, M + 10, y + 15, name, { size: 10, font: 1 });
    pdf.text(p, M + 18 + textWidth(name, 10, 1), y + 15, toWinAnsi(day.date), { size: 10, gray: 0.4 });
    y += 22;

    if (!rows.length) {
      pdf.text(p, M + 10, y + 15, 'Ingen retter', { size: 10, font: 2, gray: 0.4 });
      y += 23;
    }
    for (const r of rows) {
      const h = 9 + Math.max(1, r.lines.length) * 14;
      room(h);
      pdf.text(p, M + 10, y + 15, toWinAnsi(r.label).toUpperCase(), { size: 7.5, font: 1, gray: 0.4 });
      r.lines.forEach((l, i) => pdf.text(p, M + 90, y + 15 + i * 14, l, { size: 11 }));
      const s = toWinAnsi(r.servings);
      pdf.text(p, right - 10 - textWidth(s, 9.5, 0), y + 15, s, { size: 9.5, gray: 0.4 });
      y += h;
      pdf.line(p, M, y, right, y, { gray: 0.93 });
    }
    if (extra.length) y += 4;
    for (const { t, font } of extra) {
      room(13);
      pdf.text(p, M + 10, y + 10, t, { size: 9.5, font, gray: 0.3 });
      y += 13;
    }
    y += 12;
  }
  return pdf.blob();
}
