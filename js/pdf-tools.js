/**
 * PDF tools that run in the browser: build an edited PDF and make a PDF smaller.
 * Nothing is uploaded. pdf-lib (vendor/pdf-lib, MIT) writes the PDF, pdf.js (vendor/pdfjs,
 * Apache-2.0) draws pages. Both load only when a tool is used.
 *
 * Positions are in PDF points (1/72 inch) measured from the top-left corner of the page as it
 * is shown, before any turn the person adds in the editor. That is the frame people draw in.
 */
import { openPdf } from './pdf-text.js?v=a04f386fa7';

let libP = null;
export function pdfLib() {
  if (!libP) {
    libP = import('../vendor/pdf-lib/pdf-lib.esm.min.js');
    libP.catch(() => { libP = null; });
  }
  return libP;
}

export const FONTS = {
  Helvetica: { css: 'Helvetica, Arial, "Liberation Sans", sans-serif', std: ['Helvetica', 'HelveticaBold'], label: 'Sans' },
  Times: { css: '"Times New Roman", Times, "Liberation Serif", serif', std: ['TimesRoman', 'TimesRomanBold'], label: 'Serif' },
  Courier: { css: '"Courier New", Courier, "Liberation Mono", monospace', std: ['Courier', 'CourierBold'], label: 'Mono' },
};
export const LINE_HEIGHT = 1.2;

export function cssFont(o, scale = 1) {
  return `${o.bold ? '700' : '400'} ${o.size * scale}px ${(FONTS[o.font] || FONTS.Helvetica).css}`;
}

/** Where the first baseline sits below the top of a text box, as the browser lays it out. */
const baselines = new Map();
export function baselineRatio(o) {
  const key = `${o.font}|${o.bold ? 1 : 0}`;
  if (!baselines.has(key)) {
    const c = document.createElement('canvas').getContext('2d');
    c.font = cssFont({ ...o, size: 100 });
    const m = c.measureText('Hg');
    const asc = m.fontBoundingBoxAscent ?? 90;
    const desc = m.fontBoundingBoxDescent ?? 22;
    baselines.set(key, ((LINE_HEIGHT * 100 - (asc + desc)) / 2 + asc) / 100);
  }
  return baselines.get(key);
}

export function hexRgb(hex) {
  const n = parseInt(String(hex || '#000').replace('#', '').padEnd(6, '0').slice(0, 6), 16);
  return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
}

const norm = (deg) => ((Math.round(deg / 90) * 90) % 360 + 360) % 360;

/**
 * Matrix from the shown page (origin bottom-left, y up, in points) to PDF user space,
 * for a page whose own /Rotate is `rot` and whose visible box is `box`.
 */
export function displayMatrix(rot, { x, y, width: W, height: H }) {
  switch (norm(rot)) {
    case 90: return [0, 1, -1, 0, x + W, y];
    case 180: return [-1, 0, 0, -1, x + W, y + H];
    case 270: return [0, -1, 1, 0, x, y + H];
    default: return [1, 0, 0, 1, x, y];
  }
}

/** SVG path (y down, points) for a line, an arrow or a pen drawing. */
export function strokePath(o) {
  const f = (n) => Math.round(n * 100) / 100;
  if (o.type === 'ink') {
    return o.strokes.filter((s) => s.length).map((s) => (s.length === 1 ? [s[0], [s[0][0] + 0.01, s[0][1]]] : s)
      .map(([x, y], i) => `${i ? 'L' : 'M'}${f(x)} ${f(y)}`).join(' ')).join(' ');
  }
  let d = `M${f(o.x1)} ${f(o.y1)} L${f(o.x2)} ${f(o.y2)}`;
  if (o.type === 'arrow') {
    const a = Math.atan2(o.y2 - o.y1, o.x2 - o.x1);
    const len = Math.max(9, o.width * 4);
    for (const t of [a + 2.6, a - 2.6]) d += ` M${f(o.x2)} ${f(o.y2)} L${f(o.x2 + len * Math.cos(t))} ${f(o.y2 + len * Math.sin(t))}`;
  }
  return d;
}

/** Text as a picture, for letters the PDF's built-in fonts cannot write (Hindi, emoji, ...). */
async function textPicture(o) {
  const k = 4;
  const lines = o.text.split('\n');
  const c = document.createElement('canvas').getContext('2d');
  c.font = cssFont(o);
  const w = Math.max(1, ...lines.map((l) => c.measureText(l).width));
  const hgt = lines.length * LINE_HEIGHT * o.size;
  c.canvas.width = Math.ceil(w * k) + 2;
  c.canvas.height = Math.ceil(hgt * k) + 2;
  c.scale(k, k);
  c.font = cssFont(o);
  c.fillStyle = o.color;
  c.textBaseline = 'alphabetic';
  const b = baselineRatio(o) * o.size;
  lines.forEach((l, i) => c.fillText(l, 0, b + i * LINE_HEIGHT * o.size));
  const blob = await new Promise((r) => c.canvas.toBlob(r, 'image/png'));
  return { bytes: new Uint8Array(await blob.arrayBuffer()), w: c.canvas.width / k, h: c.canvas.height / k };
}

/** Turn any picture into PNG bytes (for WebP, GIF, ...), via a canvas. */
export async function toPng(bytes, mime) {
  const bmp = await createImageBitmap(new Blob([bytes], { type: mime }));
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  c.getContext('2d').drawImage(bmp, 0, 0);
  bmp.close?.();
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}

async function loadForEdit(lib, bytes) {
  try {
    return await lib.PDFDocument.load(bytes, { updateMetadata: false });
  } catch (e) {
    if (/encrypt/i.test(e?.message || e?.name || '')) throw new Error('This PDF is protected against changes, so it cannot be edited here');
    throw new Error('This PDF could not be read; it may be broken');
  }
}

// ---------------------------------------------------------------- branding

export const SITE_URL = 'https://lokendra-builds.github.io/Cloudless-AI/';
export const BRAND_TEXT = 'Made with Cloudless-AI';
export const SITE_HOST = 'lokendra-builds.github.io/Cloudless-AI';
// The logo's cloud, swoosh and sparkle (assets/cloud-mark.svg), drawn in a 110 x 72 box.
const MARK = {
  cloud: 'M36 62H78a14 14 0 0 0 3-27.7A24 24 0 0 0 36.5 28.5A16 16 0 0 0 13 50',
  swoosh: 'M3 57C19 75 39 63 53 52C65 43 77 35 91 40C81 31 66 33 51 44C37 54 21 66 3 57Z',
  spark: 'M96 2C96.9 10 99.1 12.1 107 13C99.1 13.9 96.9 16 96 24C95.1 16 92.9 13.9 85 13C92.9 12.1 95.1 10 96 2Z',
};

/** Name the app in the file's details. */
function stampInfo(doc) {
  doc.setProducer('Cloudless-AI (pdf-lib)');
  doc.setCreator(`Cloudless-AI · ${SITE_URL}`);
  doc.setModificationDate(new Date());
}

/**
 * A footer at the bottom of every page as it is shown (whatever its turn): a thin separator line,
 * then, centred below it, the cloud mark, "Made with Cloudless-AI" and the site's address.
 * The whole line links to the site.
 */
async function brandPages(lib, doc) {
  const { StandardFonts, rgb, pushGraphicsState, popGraphicsState, concatTransformationMatrix, LineCapStyle, PDFString } = lib;
  stampInfo(doc);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const size = 7.5;
  const k = 0.085; // mark scale: 110 x 72 -> about 9.4 x 6.1 pt
  const mw = 110 * k, mh = 72 * k;
  const made = 'Made with ', name = 'Cloudless-AI', dot = '  ·  ';
  const wMade = font.widthOfTextAtSize(made, size), wName = bold.widthOfTextAtSize(name, size);
  const wDot = font.widthOfTextAtSize(dot, size), wUrl = font.widthOfTextAtSize(SITE_HOST, size);
  const grey = rgb(0.45, 0.43, 0.4), ink = rgb(0.24, 0.23, 0.21), orange = rgb(...hexRgb('#e07b4c')), link = rgb(...hexRgb('#a24c31'));
  const rule = rgb(...hexRgb('#d9d4c7'));
  for (const page of doc.getPages()) {
    const rot = norm(page.getRotation().angle);
    const box = page.getCropBox();
    const m = displayMatrix(rot, box);
    const Wd = rot % 180 ? box.height : box.width;
    const withUrl = Wd >= mw + 3.5 + wMade + wName + wDot + wUrl + 40;
    const total = mw + 3.5 + wMade + wName + (withUrl ? wDot + wUrl : 0);
    if (Wd < total + 20) continue;
    const x = (Wd - total) / 2, base = 10;
    const inset = Math.min(48, Wd * 0.08);
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...m));
    page.drawLine({ start: { x: inset, y: base + mh + 6 }, end: { x: Wd - inset, y: base + mh + 6 }, thickness: 0.5, color: rule });
    const top = base + mh - 0.5; // the mark's top edge, y up
    page.drawSvgPath(MARK.cloud, { x, y: top, scale: k, borderColor: grey, borderWidth: 7, borderLineCap: LineCapStyle.Round });
    page.drawSvgPath(MARK.swoosh, { x, y: top, scale: k, color: orange });
    page.drawSvgPath(MARK.spark, { x, y: top, scale: k, color: orange });
    let tx = x + mw + 3.5;
    const y = base + 0.6;
    page.drawText(made, { x: tx, y, size, font, color: grey }); tx += wMade;
    page.drawText(name, { x: tx, y, size, font: bold, color: ink }); tx += wName;
    if (withUrl) {
      page.drawText(dot, { x: tx, y, size, font, color: grey }); tx += wDot;
      page.drawText(SITE_HOST, { x: tx, y, size, font, color: link });
    }
    page.pushOperators(popGraphicsState());
    // Clickable area, in the page's own (unturned) space.
    const pts = [[x - 2, base - 3], [x + total + 2, base + mh + 2]].map(([u, v]) => [m[0] * u + m[2] * v + m[4], m[1] * u + m[3] * v + m[5]]);
    const rect = [Math.min(pts[0][0], pts[1][0]), Math.min(pts[0][1], pts[1][1]), Math.max(pts[0][0], pts[1][0]), Math.max(pts[0][1], pts[1][1])];
    const annot = doc.context.register(doc.context.obj({
      Type: 'Annot', Subtype: 'Link', Rect: rect, Border: [0, 0, 0],
      A: { Type: 'Action', S: 'URI', URI: PDFString.of(SITE_URL) },
    }));
    page.node.addAnnot(annot);
  }
}

/** Throws a friendly Error when pdf-lib cannot open the PDF for changes. */
export async function checkEditable(bytes) {
  await loadForEdit(await pdfLib(), bytes);
}

/**
 * Build the edited PDF.
 *   sources: [Uint8Array]  the PDFs the pages come from
 *   pages:   [{ src, index, turn, w, h, objs }]  in the new order; src -1 is a blank page of w x h
 *   assets:  Map(id -> { bytes, mime })  pictures used by image objects
 * Returns the new PDF as a Uint8Array.
 */
export async function buildPdf({ sources, pages, assets = new Map(), title = '' }) {
  const lib = await pdfLib();
  const { PDFDocument, StandardFonts, rgb, degrees, pushGraphicsState, popGraphicsState, concatTransformationMatrix, LineCapStyle, BlendMode } = lib;
  const out = await PDFDocument.create();
  const docs = [];
  for (const [i, b] of sources.entries()) if (pages.some((p) => p.src === i)) docs[i] = await loadForEdit(lib, b);

  // Copy each source's pages once, in one go per source.
  const copied = new Map();
  for (const [i, d] of docs.entries()) {
    if (!d) continue;
    const want = [...new Set(pages.filter((p) => p.src === i).map((p) => p.index))];
    const got = await out.copyPages(d, want);
    want.forEach((idx, k) => copied.set(`${i}:${idx}`, got[k]));
  }

  const fonts = new Map();
  const font = async (o) => {
    const name = (FONTS[o.font] || FONTS.Helvetica).std[o.bold ? 1 : 0];
    if (!fonts.has(name)) fonts.set(name, await out.embedFont(StandardFonts[name]));
    return fonts.get(name);
  };
  const images = new Map();
  const image = async (id) => {
    if (!images.has(id)) {
      const a = assets.get(id);
      if (!a) throw new Error('A picture in this PDF is missing');
      let img;
      if (/jpe?g/.test(a.mime)) img = await out.embedJpg(a.bytes);
      else img = await out.embedPng(/png/.test(a.mime) ? a.bytes : await toPng(a.bytes, a.mime));
      images.set(id, img);
    }
    return images.get(id);
  };

  for (const p of pages) {
    let page;
    if (p.src === -1) page = out.addPage([p.w, p.h]);
    else {
      const cp = copied.get(`${p.src}:${p.index}`);
      // The same source page used twice needs its own copy.
      page = out.getPages().includes(cp) ? out.addPage((await out.copyPages(docs[p.src], [p.index]))[0]) : out.addPage(cp);
    }
    const own = norm(page.getRotation().angle);
    if (p.turn) page.setRotation(degrees(norm(own + p.turn)));
    if (!p.objs?.length) continue;

    const box = p.src === -1 ? { x: 0, y: 0, width: p.w, height: p.h } : page.getCropBox();
    const Hd = own % 180 ? box.width : box.height;
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...displayMatrix(own, box)));
    for (const o of p.objs) {
      const color = o.color ? rgb(...hexRgb(o.color)) : undefined;
      if (o.type === 'text') {
        if (!o.text.trim()) continue;
        const f = await font(o);
        let ok = true;
        try { for (const l of o.text.split('\n')) f.encodeText(l); } catch { ok = false; }
        if (ok) {
          const b = baselineRatio(o) * o.size;
          o.text.split('\n').forEach((l, i) => {
            if (l) page.drawText(l, { x: o.x, y: Hd - (o.y + b + i * LINE_HEIGHT * o.size), size: o.size, font: f, color });
          });
        } else {
          const pic = await textPicture(o);
          const img = await out.embedPng(pic.bytes);
          page.drawImage(img, { x: o.x, y: Hd - o.y - pic.h, width: pic.w, height: pic.h });
        }
      } else if (o.type === 'image') {
        page.drawImage(await image(o.asset), { x: o.x, y: Hd - o.y - o.h, width: o.w, height: o.h });
      } else if (o.type === 'cover') {
        page.drawRectangle({ x: o.x, y: Hd - o.y - o.h, width: o.w, height: o.h, color });
      } else if (o.type === 'highlight') {
        page.drawRectangle({ x: o.x, y: Hd - o.y - o.h, width: o.w, height: o.h, color, opacity: 0.4, blendMode: BlendMode.Multiply });
      } else if (o.type === 'box') {
        page.drawRectangle({ x: o.x, y: Hd - o.y - o.h, width: o.w, height: o.h, borderColor: color, borderWidth: o.width });
      } else if (['line', 'arrow', 'ink'].includes(o.type)) {
        page.drawSvgPath(strokePath(o), { x: 0, y: Hd, borderColor: color, borderWidth: o.width, borderLineCap: LineCapStyle.Round });
      }
    }
    page.pushOperators(popGraphicsState());
  }
  if (title) out.setTitle(title);
  await brandPages(lib, out);
  return out.save({ useObjectStreams: true });
}

// ---------------------------------------------------------------- making PDFs smaller

/** Save the PDF again in a tighter layout. Keeps text, links and quality exactly. */
export { brandPages };

export async function compressLossless(bytes) {
  const lib = await pdfLib();
  const doc = await loadForEdit(lib, bytes);
  await brandPages(lib, doc);
  return doc.save({ useObjectStreams: true });
}

export const LEVELS = {
  low: { label: 'Smallest', dpi: 72, quality: 0.5, note: 'Fine on screens, blurry when printed' },
  medium: { label: 'Balanced', dpi: 110, quality: 0.65, note: 'Good for sharing and email' },
  high: { label: 'Sharp', dpi: 150, quality: 0.8, note: 'Prints well, smaller saving' },
};

/** Draw one pdf.js page onto a canvas at `scale` (1 = 72 dpi), on white. */
export async function drawPage(page, canvas, scale, rotation) {
  const vp = page.getViewport({ scale, rotation });
  canvas.width = Math.max(1, Math.floor(vp.width));
  canvas.height = Math.max(1, Math.floor(vp.height));
  const c = canvas.getContext('2d');
  c.fillStyle = '#fff';
  c.fillRect(0, 0, canvas.width, canvas.height);
  const task = page.render({ canvasContext: c, canvas, viewport: vp });
  await task.promise;
  return vp;
}

/**
 * Redraw every page as a JPEG picture. Much smaller for scans and photo-heavy PDFs, but the
 * text can no longer be selected or searched.
 */
export async function compressPictures(bytes, { level = 'medium', onProgress } = {}) {
  const { dpi, quality } = LEVELS[level] || LEVELS.medium;
  const lib = await pdfLib();
  const { task, doc } = await openPdf(bytes);
  try {
    const out = await lib.PDFDocument.create();
    const canvas = document.createElement('canvas');
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const size = page.getViewport({ scale: 1 });
      await drawPage(page, canvas, dpi / 72);
      page.cleanup();
      const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', quality));
      const img = await out.embedJpg(new Uint8Array(await blob.arrayBuffer()));
      out.addPage([size.width, size.height]).drawImage(img, { x: 0, y: 0, width: size.width, height: size.height });
      onProgress?.(n, doc.numPages);
    }
    canvas.width = canvas.height = 0;
    await brandPages(lib, out);
    return out.save({ useObjectStreams: true });
  } finally {
    task.destroy();
  }
}

export function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function saveFile(bytes, name, mime = 'application/pdf') {
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export const baseName = (name) => String(name || 'document').replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80) || 'document';
