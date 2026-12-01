/**
 * A note as a PDF, made in the browser with pdf-lib: headings, paragraphs, bold and italic,
 * lists, quotes, code, tables and rules, on A4 pages with the Cloudless-AI footer.
 * Text stays real, selectable text. Words the PDF's built-in fonts cannot write (Hindi, emoji, ...)
 * are drawn as small sharp pictures, so every language still shows up.
 */
import { renderMarkdown } from './markdown.js?v=b5a8af910b';
import { pdfLib, brandPages, hexRgb } from './pdf-tools.js?v=0b4ca0c355';

const A4 = [595.28, 841.89];
const M = { left: 60, right: 60, top: 64, bottom: 58 };
const INK = '#1f1d1a', MUTED = '#6b665e', LINK = '#a24c31', CODE_BG = '#f4f2ec', RULE = '#dcd8cc';
const CSS = {
  sans: 'Helvetica, Arial, "Liberation Sans", "Noto Sans", "Noto Sans Devanagari", sans-serif',
  mono: '"Courier New", Courier, "Liberation Mono", "Noto Sans Mono", monospace',
};
const BLOCK = {
  p: { size: 11, lead: 1.5, after: 8 },
  h1: { size: 19, lead: 1.3, before: 12, after: 8, bold: true },
  h2: { size: 15.5, lead: 1.3, before: 10, after: 6, bold: true },
  h3: { size: 13, lead: 1.3, before: 8, after: 5, bold: true },
  h4: { size: 11.5, lead: 1.35, before: 6, after: 4, bold: true },
  code: { size: 9.5, lead: 1.4, after: 10, code: true },
  cell: { size: 10, lead: 1.35 },
};

export async function notePdf({ title = 'Untitled note', body = '', date = new Date() } = {}) {
  const lib = await pdfLib();
  const { PDFDocument, StandardFonts, rgb } = lib;
  const doc = await PDFDocument.create();
  const F = {};
  for (const [k, n] of Object.entries({ r: 'Helvetica', b: 'HelveticaBold', i: 'HelveticaOblique', bi: 'HelveticaBoldOblique', m: 'Courier', mb: 'CourierBold' })) F[k] = await doc.embedFont(StandardFonts[n]);
  const fontOf = (s) => (s.code ? (s.bold ? F.mb : F.m) : F[(s.bold ? 'b' : '') + (s.italic ? 'i' : '') || 'r']);
  const col = (hex) => rgb(...hexRgb(hex));
  const [W, H] = A4;
  const width = W - M.left - M.right;

  let page, y;
  const newPage = () => { page = doc.addPage(A4); y = M.top; };
  newPage();
  const room = (h) => { if (y + h > H - M.bottom) { newPage(); return true; } return false; };

  // ---- measuring and drawing words
  const okCache = new Map();
  const encodable = (font, t) => {
    const k = `${font.name}|${t}`;
    if (!okCache.has(k)) { let ok = true; try { font.encodeText(t); } catch { ok = false; } okCache.set(k, ok); }
    return okCache.get(k);
  };
  const ctx2d = document.createElement('canvas').getContext('2d');
  const cssFont = (s, size) => `${s.italic ? 'italic ' : ''}${s.bold ? '700' : '400'} ${size}px ${s.code ? CSS.mono : CSS.sans}`;
  const measure = (t, s, size) => {
    const f = fontOf(s);
    if (encodable(f, t)) return f.widthOfTextAtSize(t, size);
    ctx2d.font = cssFont(s, size);
    return ctx2d.measureText(t).width;
  };
  const pics = new Map();
  const picture = async (t, s, size, color) => {
    const k = `${t}|${cssFont(s, size)}|${color}`;
    if (!pics.has(k)) {
      const scale = 4, w = Math.ceil(measure(t, s, size)) + 2, h = Math.ceil(size * 1.5);
      const c = document.createElement('canvas');
      c.width = w * scale; c.height = h * scale;
      const g = c.getContext('2d');
      g.scale(scale, scale);
      g.font = cssFont(s, size);
      g.fillStyle = color;
      g.fillText(t, 0, size * 1.1);
      const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
      pics.set(k, { img: await doc.embedPng(new Uint8Array(await blob.arrayBuffer())), w, h });
    }
    return pics.get(k);
  };

  /** Split styled runs into lines no wider than `max`. */
  function wrap(runs, size, max) {
    const lines = [[]];
    let w = 0;
    const push = (t, s) => {
      const tw = measure(t, s, size);
      const line = lines[lines.length - 1];
      if (/^\s+$/.test(t)) { if (line.length || s.code) { const sp = s.code ? t : ' '; line.push({ t: sp, s, w: measure(sp, s, size) }); w += line[line.length - 1].w; } return; }
      if (w + tw > max && line.length) {
        while (line.length && line[line.length - 1].t === ' ') w -= line.pop().w;
        lines.push([]); w = 0;
      }
      if (tw > max) { // a word longer than the line: break it by letters
        let part = '';
        for (const ch of t) {
          if (measure(part + ch, s, size) > max && part) { lines[lines.length - 1].push({ t: part, s, w: measure(part, s, size) }); lines.push([]); part = ''; }
          part += ch;
        }
        t = part;
      }
      const cur = lines[lines.length - 1];
      const ww = measure(t, s, size);
      cur.push({ t, s, w: ww }); w = cur.reduce((a, b) => a + b.w, 0);
    };
    for (const r of runs) {
      if (r.br) { lines.push([]); w = 0; continue; }
      for (const tok of r.text.split(/(\s+)/)) if (tok) push(tok, r);
    }
    return lines.filter((l, i) => l.length || i === 0);
  }

  async function drawLine(line, x, top, size, lead, color) {
    const base = top + (lead * size - size) / 2 + size * 0.8;
    let cx = x;
    for (const tok of line) {
      const c = tok.s.link ? LINK : tok.s.color || color;
      const f = fontOf(tok.s);
      if (tok.t !== ' ') {
        if (encodable(f, tok.t)) page.drawText(tok.t, { x: cx, y: H - base, size, font: f, color: col(c) });
        else {
          const p = await picture(tok.t, tok.s, size, c);
          page.drawImage(p.img, { x: cx, y: H - (base - size * 1.1) - p.h, width: p.w, height: p.h });
        }
        if (tok.s.strike) page.drawLine({ start: { x: cx, y: H - base + size * 0.3 }, end: { x: cx + tok.w, y: H - base + size * 0.3 }, thickness: 0.6, color: col(c) });
      }
      if (tok.s.link) page.drawLine({ start: { x: cx, y: H - base - 1.5 }, end: { x: cx + tok.w, y: H - base - 1.5 }, thickness: 0.5, color: col(c) });
      cx += tok.w;
    }
  }

  /** Lay out a paragraph-like block. `deco(top, height)` draws extras (quote bar) beside each line. */
  async function para(runs, { size, lead, x = M.left, max = width, color = INK, deco = null, first = null }) {
    const lines = wrap(runs, size, max);
    for (const [i, line] of lines.entries()) {
      room(size * lead);
      if (i === 0 && first) first(y);
      deco?.(y, size * lead);
      await drawLine(line, x, y, size, lead, color);
      y += size * lead;
    }
  }

  // ---- HTML from the Markdown renderer -> styled runs
  function runsOf(node, s = {}) {
    const out = [];
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { if (n.data) out.push({ ...s, text: n.data }); continue; }
      if (n.nodeType !== 1) continue;
      const t = n.tagName;
      if (t === 'BR') { out.push({ br: true }); continue; }
      const ns = { ...s };
      if (t === 'STRONG' || t === 'B') ns.bold = true;
      if (t === 'EM' || t === 'I') ns.italic = true;
      if (t === 'CODE') ns.code = true;
      if (t === 'A') ns.link = true;
      if (t === 'DEL') ns.strike = true;
      out.push(...runsOf(n, ns));
    }
    return out;
  }

  // ---- title
  await para([{ text: title, bold: true }], { size: 22, lead: 1.25 });
  y += 2;
  await para([{ text: date.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) }], { size: 9.5, lead: 1.4, color: MUTED });
  y += 6;
  page.drawLine({ start: { x: M.left, y: H - y }, end: { x: W - M.right, y: H - y }, thickness: 0.75, color: col(RULE) });
  y += 16;

  const box = document.createElement('div');
  box.innerHTML = renderMarkdown(body);
  // A note that starts with its own title as a heading: do not print the title twice.
  const lead = box.firstElementChild;
  if (lead && /^H[12]$/.test(lead.tagName) && lead.textContent.trim().toLowerCase() === title.trim().toLowerCase()) lead.remove();

  async function block(el, { x = M.left, max = width, color = INK, deco = null } = {}) {
    const t = el.tagName;
    if (/^H[1-6]$/.test(t)) {
      const st = BLOCK[`h${Math.min(4, +t[1])}`];
      y += st.before;
      room(st.size * st.lead * 2); // keep a heading with the line after it
      await para(runsOf(el, { bold: true }), { ...st, x, max, color, deco });
      y += st.after;
    } else if (t === 'P') {
      await para(runsOf(el), { ...BLOCK.p, x, max, color, deco });
      y += BLOCK.p.after;
    } else if (t === 'UL' || t === 'OL') {
      let n = 0;
      for (const li of el.children) {
        n++;
        const mark = t === 'OL' ? `${n}.` : '•';
        const size = BLOCK.p.size;
        await para(runsOf(li), {
          ...BLOCK.p, x: x + 18, max: max - 18, color, deco,
          first: (top) => page.drawText(mark, { x: x + 4, y: H - (top + (BLOCK.p.lead * size - size) / 2 + size * 0.8), size, font: F.r, color: col(MUTED) }),
        });
        y += 3;
      }
      y += BLOCK.p.after - 3;
    } else if (t === 'BLOCKQUOTE') {
      const bar = (top, h) => page.drawRectangle({ x: x + 1, y: H - top - h, width: 2.5, height: h, color: col(RULE) });
      for (const c of el.children) await block(c, { x: x + 14, max: max - 14, color: MUTED, deco: bar });
    } else if (t === 'HR') {
      room(16);
      y += 6;
      page.drawLine({ start: { x, y: H - y }, end: { x: x + max, y: H - y }, thickness: 0.75, color: col(RULE) });
      y += 12;
    } else if (el.classList?.contains('code-block') || t === 'PRE') {
      const code = (el.querySelector('code') || el).textContent.replace(/\n$/, '');
      const st = BLOCK.code;
      const pad = 8;
      const lineH = st.size * st.lead;
      const s = { code: true };
      y += 2;
      const lines = code.split('\n').flatMap((l) => wrap([{ ...s, text: l.replace(/\t/g, '    ') || ' ' }], st.size, max - pad * 2));
      for (const [i, line] of lines.entries()) {
        const top = i === 0 ? pad : 0, bottom = i === lines.length - 1 ? pad : 0;
        if (room(lineH + top + bottom)) y += 0;
        page.drawRectangle({ x, y: H - y - lineH - top - bottom, width: max, height: lineH + top + bottom, color: col(CODE_BG) });
        await drawLine(line, x + pad, y + top, st.size, st.lead, INK);
        y += lineH + top + bottom;
      }
      y += st.after;
    } else if (el.classList?.contains('table-wrap') || t === 'TABLE') {
      const rows = [...el.querySelectorAll('tr')];
      const cols = Math.max(1, ...rows.map((r) => r.children.length));
      const cw = max / cols, pad = 5, st = BLOCK.cell;
      for (const r of rows) {
        const cells = [...r.children].map((c) => wrap(runsOf(c, { bold: c.tagName === 'TH' }), st.size, cw - pad * 2));
        const rh = Math.max(...cells.map((c) => c.length)) * st.size * st.lead + pad * 2;
        room(rh);
        if (r.parentElement.tagName === 'THEAD') page.drawRectangle({ x, y: H - y - rh, width: max, height: rh, color: col(CODE_BG) });
        for (const [ci, lines] of cells.entries()) {
          for (const [li, line] of lines.entries()) await drawLine(line, x + ci * cw + pad, y + pad + li * st.size * st.lead, st.size, st.lead, color);
        }
        page.drawLine({ start: { x, y: H - y - rh }, end: { x: x + max, y: H - y - rh }, thickness: 0.5, color: col(RULE) });
        y += rh;
      }
      y += 10;
    } else if (el.children?.length) {
      for (const c of el.children) await block(c, { x, max, color, deco });
    } else if (el.textContent.trim()) {
      await para(runsOf(el), { ...BLOCK.p, x, max, color, deco });
    }
  }
  for (const el of box.children) await block(el);
  if (!box.children.length) await para([{ text: 'This note is empty.', italic: true }], { ...BLOCK.p, color: MUTED });

  doc.setTitle(title);
  await brandPages(lib, doc);
  return doc.save({ useObjectStreams: true });
}

/** An SVG image as a one-page PDF: drawn sharp (3x) onto a page of its own size, at most A4. */
export async function svgPdf({ title = 'Image', svg = '' } = {}) {
  const lib = await pdfLib();
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  let img;
  try {
    img = new Image();
    img.src = url;
    await img.decode();
  } finally {
    URL.revokeObjectURL(url);
  }
  const w0 = img.naturalWidth || 600, h0 = img.naturalHeight || 400;
  const k = Math.min(1, 535 / w0, 760 / h0); // leave room for margins and the footer
  const w = w0 * k, h = h0 * k;
  const c = document.createElement('canvas');
  c.width = Math.ceil(w * 3); c.height = Math.ceil(h * 3);
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  const doc = await lib.PDFDocument.create();
  const png = await doc.embedPng(new Uint8Array(await blob.arrayBuffer()));
  const page = doc.addPage([Math.max(w + 60, 260), h + 90]);
  page.drawImage(png, { x: (page.getWidth() - w) / 2, y: 50, width: w, height: h });
  doc.setTitle(title);
  await brandPages(lib, doc);
  return doc.save({ useObjectStreams: true });
}
