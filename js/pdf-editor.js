// Tools: a PDF editor and a PDF compressor that run in this browser. Files are never uploaded.
//
// The editor shows every page (pdf.js draws them) with a layer on top for what you add: text,
// pictures, white-out, highlights, boxes, lines, arrows, pen drawings and a signature. Pages can be
// turned, moved, deleted, and pages from other PDFs or blank pages added. Download writes a new
// PDF with pdf-lib: the original pages are copied as they are (their text stays selectable) and
// your additions are drawn on top.

import { h } from './pages.js?v=900710ccab';
import { openPdf } from './pdf-text.js?v=a04f386fa7';
import {
  buildPdf, checkEditable, compressLossless, compressPictures, drawPage, LEVELS, FONTS, LINE_HEIGHT,
  cssFont, strokePath, formatBytes, saveFile, baseName,
} from './pdf-tools.js?v=0b4ca0c355';

let ctx = null; // { toast, go, setTitle }

/** The Tools styles load with this module, so the start screen never downloads them. */
export const cssReady = new Promise((resolve) => {
  const href = new URL('../css/pdf.css?v=68ab5d7d34', import.meta.url).href;
  if (document.querySelector(`link[href="${href}"]`)) { resolve(); return; }
  const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href });
  link.onload = link.onerror = () => resolve();
  document.head.append(link);
});
export function initTools(context) { ctx = context; }

export const MAX_PDF_BYTES = 150 * 1024 * 1024;
const PAGE_GAP = 22;

const I = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICON = {
  tools: I('<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18v3h3l6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/>'),
  pdf: I('<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/>'),
  edit: I('<path d="M13 3H6v18h12v-7"/><path d="M18.5 2.5l3 3L13 14l-4 1 1-4z"/>'),
  note: I('<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>'),
  squeeze: I('<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5"/><path d="M12.5 10.5v7M10 15l2.5 2.5L15 15"/>'),
  select: I('<path d="M5 3l14 8-6 1.6L10 19z"/>'),
  text: I('<path d="M5 6V4h14v2M12 4v16M9 20h6"/>'),
  image: I('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5L5 20"/>'),
  cover: I('<rect x="3" y="7" width="18" height="10" rx="1.5"/><path d="M7 3l3 4M14 3l3 4"/>'),
  highlight: I('<path d="M9 11l-5 5v4h4l5-5"/><path d="M9 11l6-6 4 4-6 6z"/><path d="M14 20h7"/>'),
  box: I('<rect x="4" y="5" width="16" height="14" rx="1.5"/>'),
  line: I('<path d="M5 19L19 5"/>'),
  arrow: I('<path d="M5 19L19 5M10 5h9v9"/>'),
  pen: I('<path d="M4 20c3-1 4-5 7-6s4 3 7 1"/><path d="M16 4l4 4-8 8-4 0 0-4z"/>'),
  sign: I('<path d="M3 17c3-6 5-9 6-8s-3 8-1 8 3-5 5-5-1 4 1 4 3-2 3-2"/><path d="M3 21h18"/>'),
  undo: I('<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>'),
  redo: I('<path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>'),
  minus: I('<path d="M5 12h14"/>'),
  plus: I('<path d="M12 5v14M5 12h14"/>'),
  download: I('<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>'),
  close: I('<path d="M6 6l12 12M18 6L6 18"/>'),
  left: I('<path d="M4 9a8 8 0 1 1 1.5 7"/><path d="M4 4v5h5"/>'),
  right: I('<path d="M20 9a8 8 0 1 0-1.5 7"/><path d="M20 4v5h-5"/>'),
  up: I('<path d="M12 19V5M6 11l6-6 6 6"/>'),
  down: I('<path d="M12 5v14M6 13l6 6 6-6"/>'),
  trash: I('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>'),
  upload: I('<path d="M12 16V4M7 9l5-5 5 5M5 20h14"/>'),
  lock: I('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
  photo: I('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5L5 20"/>'),
  photoSqueeze: I('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M6 12h4M8.5 10l1.5 2-1.5 2M18 12h-4M15.5 10L14 12l1.5 2"/>'),
  resize: I('<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 15h6V9"/><path d="M15 15L8 8"/>'),
  convert: I('<path d="M4 8h13l-3-3M20 16H7l3 3"/>'),
};

const TOOLS = [
  ['select', 'Select', 'V', 'Select, move and resize what you added'],
  ['text', 'Text', 'T', 'Click on a page to type'],
  ['image', 'Image', 'I', 'Add a picture'],
  ['cover', 'White-out', 'W', 'Drag over text to cover it, then type new text on top. The old text is hidden, not removed from the file'],
  ['highlight', 'Highlight', 'H', 'Drag to highlight'],
  ['box', 'Box', 'R', 'Drag to draw a box'],
  ['line', 'Line', 'L', 'Drag to draw a line'],
  ['arrow', 'Arrow', 'A', 'Drag to draw an arrow'],
  ['pen', 'Pen', 'P', 'Draw freely'],
  ['sign', 'Sign', 'S', 'Draw your signature and place it'],
];
const DRAW_TOOLS = new Set(['cover', 'highlight', 'box', 'line', 'arrow', 'pen']);
const DEFAULTS = {
  text: { color: '#1a1a1a', size: 14, font: 'Helvetica', bold: false },
  cover: { color: '#ffffff' },
  highlight: { color: '#ffd84d' },
  box: { color: '#d0312d', width: 2 },
  line: { color: '#1a1a1a', width: 2 },
  arrow: { color: '#d0312d', width: 2 },
  pen: { color: '#1f3a93', width: 2 },
  sign: { color: '#1f3a93', width: 2 },
};

// ---------------------------------------------------------------- state

/**
 * ed = {
 *   name, sources: [{ name, bytes, task, doc }], pages: [{ uid, src, index, turn, w, h, objs }],
 *   assets: Map(id -> { bytes, mime, url }), tool, sel: { page, id } | null, editing: id | null,
 *   undo: [], redo: [], zoom, props: {...}, dirty, current: uid, sig: strokes | null
 * }
 */
let ed = null;
let ui = null; // DOM of the mounted editor
let uidN = 0;
const nid = (p = 'o') => `${p}${Date.now().toString(36)}${(++uidN).toString(36)}`;

function freshState(name) {
  return {
    name, sources: [], pages: [], assets: new Map(), tool: 'select', sel: null, editing: null,
    undo: [], redo: [], zoom: 1, props: structuredClone(DEFAULTS), dirty: false, current: null, sig: null,
  };
}

const pageOf = (uid) => ed.pages.find((p) => p.uid === uid);
const objOf = (sel) => sel && pageOf(sel.page)?.objs.find((o) => o.id === sel.id);
const typing = (t) => t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

function closeDoc() {
  if (!ed) return;
  for (const s of ed.sources) s.task?.destroy();
  for (const a of ed.assets.values()) if (a.url) URL.revokeObjectURL(a.url);
  ed = null;
}

window.addEventListener('beforeunload', (e) => { if (ed?.dirty) { e.preventDefault(); e.returnValue = ''; } });

// ---------------------------------------------------------------- undo

const snap = () => JSON.stringify(ed.pages);
function commit() {
  ed.undo.push(snap());
  if (ed.undo.length > 100) ed.undo.shift();
  ed.redo = [];
  ed.dirty = true;
  syncBar();
}
function restore(from, to) {
  if (!from.length) return;
  to.push(snap());
  ed.pages = JSON.parse(from.pop());
  ed.sel = null; ed.editing = null;
  ed.dirty = true;
  layoutPages();
  renderThumbs();
  syncBar();
}
const undo = () => restore(ed.undo, ed.redo);
const redo = () => restore(ed.redo, ed.undo);

// ---------------------------------------------------------------- reading files

async function readFile(file) {
  if (file.size > MAX_PDF_BYTES) throw new Error(`This PDF is larger than ${formatBytes(MAX_PDF_BYTES)}`);
  return new Uint8Array(await file.arrayBuffer());
}

async function addSource(file) {
  const bytes = await readFile(file);
  await checkEditable(bytes);
  const { task, doc } = await openPdf(bytes);
  const src = ed.sources.push({ name: file.name, bytes, task, doc }) - 1;
  const pages = [];
  for (let i = 0; i < doc.numPages; i++) {
    const vp = (await doc.getPage(i + 1)).getViewport({ scale: 1 });
    pages.push({ uid: nid('p'), src, index: i, turn: 0, w: vp.width, h: vp.height, objs: [] });
  }
  return pages;
}

async function openFile(file) {
  if (!file) return;
  if (!/pdf$/i.test(file.type) && !/\.pdf$/i.test(file.name)) { ctx.toast('Choose a PDF file'); return; }
  const prev = ed;
  ed = freshState(file.name);
  const here = () => ui?.root && location.hash.startsWith('#/tools/pdf');
  if (here()) showLoading(ui.root, `Opening ${file.name}…`);
  try {
    ed.pages = await addSource(file);
  } catch (e) {
    ed = prev;
    ctx.toast(e.message || 'This PDF could not be opened');
    if (here()) mount(ui.root);
    return;
  }
  if (prev) { for (const s of prev.sources) s.task?.destroy(); for (const a of prev.assets.values()) if (a.url) URL.revokeObjectURL(a.url); }
  ed.current = ed.pages[0]?.uid;
  if (here()) mount(ui.root);
}

function showLoading(root, text) {
  root.replaceChildren(h('div', { class: 'page-inner' }, h('div', { class: 'pe-loading', role: 'status' }, h('span', { class: 'pe-spin' }), text)));
}

// ---------------------------------------------------------------- Tools page

/**
 * Every tool on the Tools page. Add a new tool here: it gets a tile, search and a group.
 * id becomes the tile's id ("tool-<id>"); group puts tiles under a heading.
 */
export const TOOL_LIST = [
  { id: 'pdf', group: 'PDF', href: '#/tools/pdf', icon: 'edit', title: 'PDF editor', text: 'Text, images, highlights, signature', tags: 'edit sign fill annotate merge rotate pages' },
  { id: 'compress', group: 'PDF', href: '#/tools/compress', icon: 'squeeze', title: 'Compress PDF', text: 'Shrink a PDF for email', tags: 'shrink reduce size' },
  { id: 'notes', group: 'PDF', href: '#/notes', icon: 'note', title: 'Notes to PDF', text: 'Download a note as a PDF', tags: 'markdown export' },
  { id: 'image', group: 'Image', href: '#/tools/image', icon: 'photo', title: 'Image editor', text: 'Crop, rotate, filters, text, blur', tags: 'photo picture edit crop rotate straighten flip filter brightness contrast text sticker draw blur pixelate redact' },
  { id: 'image-compress', group: 'Image', href: '#/tools/image-compress', icon: 'photoSqueeze', title: 'Compress image', text: 'Smaller photos, many at once', tags: 'photo picture shrink reduce size kb jpg png webp batch zip' },
  { id: 'image-resize', group: 'Image', href: '#/tools/image-resize', icon: 'resize', title: 'Resize image', text: 'Change size in pixels or %', tags: 'photo picture scale dimensions width height batch' },
  { id: 'image-convert', group: 'Image', href: '#/tools/image-convert', icon: 'convert', title: 'Convert image', text: 'To JPG, PNG or WebP', tags: 'photo picture format jpg jpeg png webp change' },
];

export function renderTools(root) {
  ctx.setTitle('Tools');
  const tile = (t) => h('a', { class: 'tool-tile', href: t.href, id: `tool-${t.id}`, 'data-search': `${t.title} ${t.text} ${t.tags || ''}`.toLowerCase() },
    h('span', { class: 'tt-icon', html: ICON[t.icon] || ICON.tools }),
    h('span', { class: 'tt-body' }, h('strong', {}, t.title), h('span', { class: 'tt-text' }, t.text)));
  const groups = [...new Set(TOOL_LIST.map((t) => t.group))];
  const sections = groups.map((g) => h('section', { class: 'tool-group' },
    h('h2', { class: 'tool-group-title' }, g),
    h('div', { class: 'tool-grid' }, TOOL_LIST.filter((t) => t.group === g).map(tile))));
  const none = h('p', { class: 'tools-none', hidden: true }, 'No tool matches that.');
  const search = h('input', { type: 'search', class: 'tools-search', id: 'tools-search', placeholder: `Search ${TOOL_LIST.length} tools`, 'aria-label': 'Search tools', autocomplete: 'off' });
  search.addEventListener('input', () => {
    const q = search.value.trim().toLowerCase();
    let shown = 0;
    for (const sec of sections) {
      let n = 0;
      for (const a of sec.querySelectorAll('.tool-tile')) { const on = !q || a.dataset.search.includes(q); a.hidden = !on; n += on; }
      sec.hidden = !n; shown += n;
    }
    none.hidden = shown > 0;
  });
  root.replaceChildren(h('div', { class: 'page-inner tools-page' },
    h('div', { class: 'page-head' }, h('h1', { class: 'page-title' }, 'Tools'), search),
    h('p', { class: 'page-sub' }, 'Everyday file tools that work right here. Offline too, free, and your files never leave this device.'),
    ...sections, none,
    h('p', { class: 'tools-trust', html: `${ICON.lock}<span>Nothing is uploaded: every tool runs in this browser tab. PDFs you download carry a small Cloudless-AI footer; pictures stay unmarked.</span>` })));
}

function dropZone({ id, title, text, accept = 'application/pdf,.pdf', onFile }) {
  const input = h('input', { type: 'file', accept, id, class: 'visually-hidden', tabindex: -1 });
  input.addEventListener('change', () => { const f = input.files[0]; input.value = ''; onFile(f); });
  const zone = h('div', { class: 'pe-drop' },
    h('span', { class: 'pe-drop-icon', html: ICON.upload }),
    h('strong', {}, title),
    h('p', {}, text),
    h('button', { type: 'button', class: 'btn accent', onclick: () => input.click() }, 'Choose a PDF'),
    h('span', { class: 'pe-drop-note', html: `${ICON.lock}<span>Your file stays on this device</span>` }),
    input);
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('over'));
  zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('over'); onFile(e.dataTransfer.files[0]); });
  return zone;
}

// ---------------------------------------------------------------- PDF editor page

export function renderPdfEditor(root) {
  ctx.setTitle('PDF editor', { crumb: { label: 'Tools', href: '#/tools' } });
  mount(root);
}

function mount(root) {
  ui?.io?.disconnect();
  ui?.ro?.disconnect();
  ui = { root, pageEls: new Map() };
  if (!ed) {
    root.replaceChildren(h('div', { class: 'page-inner' },
      h('div', { class: 'page-head' }, h('h1', { class: 'page-title' }, 'PDF editor')),
      h('p', { class: 'page-sub' }, 'Open a PDF to add text, pictures, highlights and a signature, hide old text, or rearrange its pages. Download a fresh copy when you are done.'),
      dropZone({ id: 'pe-file', title: 'Drop a PDF here', text: 'or choose one from this device', onFile: openFile })));
    return;
  }
  const fileIn = (id, accept, fn) => {
    const i = h('input', { type: 'file', accept, id, class: 'visually-hidden', tabindex: -1 });
    i.addEventListener('change', () => { const f = [...i.files]; i.value = ''; fn(f); });
    return i;
  };
  const imgIn = fileIn('pe-image', 'image/png,image/jpeg,image/webp,image/gif', (f) => f[0] && addImage(f[0]));
  const addIn = fileIn('pe-add-pdf', 'application/pdf,.pdf', (f) => f[0] && mergePdf(f[0]));

  const tools = h('div', { class: 'pe-tools', role: 'toolbar', 'aria-label': 'Editing tools' },
    TOOLS.map(([id, label, key, tip]) => h('button', {
      type: 'button', class: 'pe-tool', 'data-tool': id, title: `${tip} (${key})`, 'aria-label': label,
      onclick: () => pickTool(id),
      html: `${ICON[id]}<span>${label}</span>`,
    })));
  const props = h('div', { class: 'pe-props', 'aria-label': 'Style' });
  const bar = h('div', { class: 'pe-bar' },
    h('div', { class: 'pe-file' }, h('strong', { title: ed.name }, ed.name), h('span', { class: 'pe-count' })),
    h('div', { class: 'pe-actions' },
      h('button', { type: 'button', class: 'icon-btn', id: 'pe-undo', title: 'Undo (Ctrl Z)', 'aria-label': 'Undo', onclick: undo, html: ICON.undo }),
      h('button', { type: 'button', class: 'icon-btn', id: 'pe-redo', title: 'Redo (Ctrl Shift Z)', 'aria-label': 'Redo', onclick: redo, html: ICON.redo }),
      h('span', { class: 'pe-sep' }),
      h('button', { type: 'button', class: 'icon-btn', title: 'Zoom out', 'aria-label': 'Zoom out', onclick: () => setZoom(ed.zoom / 1.2), html: ICON.minus }),
      h('button', { type: 'button', class: 'btn sm pe-zoom', id: 'pe-zoom', title: 'Fit to width', onclick: () => setZoom(1) }, '100%'),
      h('button', { type: 'button', class: 'icon-btn', title: 'Zoom in', 'aria-label': 'Zoom in', onclick: () => setZoom(ed.zoom * 1.2), html: ICON.plus }),
      h('span', { class: 'pe-sep' }),
      h('button', { type: 'button', class: 'btn sm', id: 'pe-close', onclick: () => { if (!ed.dirty || confirm('Close this PDF? Changes you have not downloaded will be lost.')) { closeDoc(); mount(root); } } }, 'Close'),
      h('button', { type: 'button', class: 'btn accent', id: 'pe-download', onclick: download, html: `${ICON.download}<span>Download PDF</span>` })));
  const thumbs = h('div', { class: 'pe-thumbs', 'aria-label': 'Pages' });
  const side = h('aside', { class: 'pe-side' }, thumbs,
    h('div', { class: 'pe-side-foot' },
      h('button', { type: 'button', class: 'btn sm', id: 'pe-add', onclick: () => addIn.click(), html: `${ICON.plus}<span>Add PDF</span>` }),
      h('button', { type: 'button', class: 'btn sm', id: 'pe-blank', onclick: addBlank, html: `${ICON.plus}<span>Blank page</span>` })));
  const pagesEl = h('div', { class: 'pe-pages' });
  const main = h('div', { class: 'pe-main', tabindex: -1 }, pagesEl);
  const hint = h('div', { class: 'pe-hint', 'aria-live': 'polite' });
  const wrap = h('div', { class: 'pe', 'data-tool': ed.tool }, bar, h('div', { class: 'pe-toolrow' }, tools, props), h('div', { class: 'pe-body' }, side, h('div', { class: 'pe-stagebox' }, main, hint)), imgIn, addIn);
  root.replaceChildren(wrap);
  Object.assign(ui, { wrap, bar, tools, props, thumbs, pagesEl, main, hint, imgIn, addIn });

  ui.io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) paintPage(e.target.dataset.uid);
  }, { root: main, rootMargin: '700px 0px' });
  ui.ro = new ResizeObserver(() => { const w = main.clientWidth; if (w && w !== ui.lastW) { ui.lastW = w; layoutPages(); } });
  ui.ro.observe(main);
  main.addEventListener('scroll', () => {
    const mid = main.scrollTop + main.clientHeight / 3;
    const el = [...pagesEl.children].find((n) => n.offsetTop + n.offsetHeight > mid);
    if (el && el.dataset.uid !== ed.current) { ed.current = el.dataset.uid; markThumb(); }
  }, { passive: true });
  main.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
  main.addEventListener('drop', onDropFiles);
  layoutPages();
  renderThumbs();
  pickTool(ed.tool);
}

function scale() {
  const maxW = Math.max(...ed.pages.map((p) => (p.turn % 180 ? p.h : p.w)), 100);
  const avail = Math.max(200, (ui.main?.clientWidth || 800) - 48);
  return Math.min(1.6, avail / maxW) * ed.zoom;
}

function setZoom(z) {
  ed.zoom = Math.min(4, Math.max(0.25, z));
  const keep = ui.main.scrollTop / Math.max(1, ui.main.scrollHeight);
  layoutPages();
  ui.main.scrollTop = keep * ui.main.scrollHeight;
}

// ---------------------------------------------------------------- pages in the main view

function pageEl(p) {
  let el = ui.pageEls.get(p.uid);
  if (el) return el;
  const canvas = h('canvas', { class: 'pe-canvas', 'aria-hidden': 'true' });
  const layer = h('div', { class: 'pe-layer' });
  const stage = h('div', { class: 'pe-stage' }, canvas, layer);
  const wrap = h('div', { class: 'pe-page', 'data-uid': p.uid, role: 'group' }, stage, h('span', { class: 'pe-num' }));
  el = { wrap, stage, canvas, layer, painted: 0 };
  ui.pageEls.set(p.uid, el);
  layer.addEventListener('pointerdown', (e) => onPointerDown(e, p.uid));
  layer.addEventListener('dblclick', (e) => {
    const t = e.target.closest('[data-id]');
    const o = t && pageOf(p.uid)?.objs.find((x) => x.id === t.dataset.id);
    if (o?.type === 'text') startEditing(p.uid, o.id);
  });
  ui.io.observe(wrap);
  return el;
}

function layoutPages() {
  if (!ui?.pagesEl) return;
  const s = scale();
  ui.s = s;
  const live = new Set(ed.pages.map((p) => p.uid));
  for (const [uid, el] of ui.pageEls) if (!live.has(uid)) { ui.io.unobserve(el.wrap); ui.pageEls.delete(uid); }
  ui.pagesEl.replaceChildren(...ed.pages.map((p, i) => {
    const el = pageEl(p);
    const W = p.w * s, H = p.h * s;
    const turned = p.turn % 180 !== 0;
    el.wrap.style.width = `${turned ? H : W}px`;
    el.wrap.style.height = `${turned ? W : H}px`;
    el.stage.style.width = `${W}px`;
    el.stage.style.height = `${H}px`;
    const t = { 0: '', 90: `translate(${H}px,0) rotate(90deg)`, 180: `translate(${W}px,${H}px) rotate(180deg)`, 270: `translate(0,${W}px) rotate(270deg)` }[p.turn];
    el.stage.style.transform = t;
    el.wrap.setAttribute('aria-label', `Page ${i + 1}`);
    el.wrap.querySelector('.pe-num').textContent = `${i + 1} / ${ed.pages.length}`;
    if (el.painted && Math.abs(el.painted - s) > 0.01) el.stale = true;
    renderLayer(p.uid);
    return el.wrap;
  }));
  // Pages already on screen at a new zoom: redraw them sharp.
  for (const p of ed.pages) { const el = ui.pageEls.get(p.uid); if (el.stale && near(el.wrap)) paintPage(p.uid); }
  const z = document.getElementById('pe-zoom');
  if (z) z.textContent = `${Math.round(ed.zoom * 100)}%`;
  syncBar();
}

const near = (n) => { const r = n.getBoundingClientRect(); return r.bottom > -700 && r.top < innerHeight + 700; };

async function paintPage(uid) {
  const p = pageOf(uid);
  const el = ui?.pageEls.get(uid);
  if (!p || !el || el.busy) return;
  const s = ui.s;
  if (el.painted && !el.stale) return;
  el.busy = true;
  try {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (p.src === -1) {
      el.canvas.width = Math.ceil(p.w * s * dpr); el.canvas.height = Math.ceil(p.h * s * dpr);
      const c = el.canvas.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, el.canvas.width, el.canvas.height);
    } else {
      const page = await ed.sources[p.src].doc.getPage(p.index + 1);
      await drawPage(page, el.canvas, s * dpr);
    }
    el.painted = s; el.stale = false;
  } catch { /* a page that fails to draw stays blank; it is still copied into the download */ } finally {
    el.busy = false;
  }
  if (ui?.s && Math.abs(ui.s - el.painted) > 0.01 && near(el.wrap)) { el.stale = true; paintPage(uid); }
}

// ---------------------------------------------------------------- objects on a page

function renderLayer(uid) {
  const p = pageOf(uid);
  const el = ui?.pageEls.get(uid);
  if (!p || !el) return;
  const s = ui.s;
  const svgNS = 'http://www.w3.org/2000/svg';
  let svg = null;
  const nodes = [];
  for (const o of p.objs) {
    const selected = ed.sel?.page === uid && ed.sel.id === o.id;
    if (['line', 'arrow', 'ink'].includes(o.type)) {
      if (!svg) {
        svg = document.createElementNS(svgNS, 'svg');
        svg.setAttribute('class', 'pe-svg');
        svg.setAttribute('viewBox', `0 0 ${p.w} ${p.h}`);
        svg.setAttribute('preserveAspectRatio', 'none');
      }
      const d = strokePath(o);
      const g = document.createElementNS(svgNS, 'g');
      g.setAttribute('data-id', o.id);
      g.setAttribute('class', `pe-obj pe-stroke${selected ? ' sel' : ''}`);
      const hit = document.createElementNS(svgNS, 'path');
      hit.setAttribute('d', d); hit.setAttribute('class', 'pe-hit'); hit.setAttribute('stroke-width', Math.max(o.width + 8, 14 / s));
      const line = document.createElementNS(svgNS, 'path');
      line.setAttribute('d', d); line.setAttribute('stroke', o.color); line.setAttribute('stroke-width', o.width);
      line.setAttribute('fill', 'none'); line.setAttribute('stroke-linecap', 'round'); line.setAttribute('stroke-linejoin', 'round');
      g.append(hit, line);
      if (selected) {
        const b = bounds(o);
        const r = document.createElementNS(svgNS, 'rect');
        Object.entries({ x: b.x - 4, y: b.y - 4, width: b.w + 8, height: b.h + 8, class: 'pe-selbox', 'stroke-width': 1.5 / s }).forEach(([k, v]) => r.setAttribute(k, v));
        g.append(r);
      }
      svg.append(g);
      if (selected && o.type !== 'ink') {
        for (const end of ['1', '2']) nodes.push(h('span', { class: 'pe-handle end', 'data-end': end, 'data-for': o.id, style: `left:${o[`x${end}`] * s}px;top:${o[`y${end}`] * s}px` }));
      }
      continue;
    }
    const n = h('div', { class: `pe-obj pe-${o.type}${selected ? ' sel' : ''}`, 'data-id': o.id });
    n.style.left = `${o.x * s}px`;
    n.style.top = `${o.y * s}px`;
    if (o.type === 'text') {
      n.style.font = cssFont(o, s);
      n.style.lineHeight = String(LINE_HEIGHT);
      n.style.color = o.color;
      n.textContent = o.text;
      if (ed.editing === o.id) {
        n.contentEditable = 'plaintext-only';
        if (n.contentEditable !== 'plaintext-only') n.contentEditable = 'true';
        n.spellcheck = true;
        n.setAttribute('role', 'textbox');
        n.setAttribute('aria-label', 'Text');
        n.addEventListener('input', () => { o.text = n.innerText.replace(/\n$/, ''); });
        n.addEventListener('blur', () => { if (n.isConnected) stopEditing(uid, o.id); });
        n.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); n.blur(); } e.stopPropagation(); });
      }
    } else {
      n.style.width = `${o.w * s}px`;
      n.style.height = `${o.h * s}px`;
      if (o.type === 'image') n.append(h('img', { src: ed.assets.get(o.asset)?.url, alt: '', draggable: 'false' }));
      if (o.type === 'cover') n.style.background = o.color;
      if (o.type === 'highlight') n.style.background = o.color;
      if (o.type === 'box') { n.style.borderColor = o.color; n.style.borderWidth = `${Math.max(1, o.width * s)}px`; }
      if (selected) n.append(h('span', { class: 'pe-handle', 'data-for': o.id, title: 'Drag to resize' }));
    }
    nodes.push(n);
  }
  el.layer.replaceChildren(...(svg ? [svg] : []), ...nodes);
  if (ed.editing) {
    const t = el.layer.querySelector(`[data-id="${ed.editing}"]`);
    if (t && document.activeElement !== t) {
      t.focus();
      const r = document.createRange(); r.selectNodeContents(t); r.collapse(false);
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
    }
  }
}

function bounds(o) {
  if (o.type === 'ink') {
    const pts = o.strokes.flat();
    const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
    const x = Math.min(...xs), y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }
  if (o.type === 'line' || o.type === 'arrow') {
    const x = Math.min(o.x1, o.x2), y = Math.min(o.y1, o.y2);
    return { x, y, w: Math.abs(o.x2 - o.x1), h: Math.abs(o.y2 - o.y1) };
  }
  return { x: o.x, y: o.y, w: o.w || 0, h: o.h || 0 };
}

function moveObj(o, from, dx, dy) {
  if (o.type === 'ink') o.strokes = from.strokes.map((st) => st.map(([x, y]) => [x + dx, y + dy]));
  else if (o.type === 'line' || o.type === 'arrow') Object.assign(o, { x1: from.x1 + dx, y1: from.y1 + dy, x2: from.x2 + dx, y2: from.y2 + dy });
  else Object.assign(o, { x: from.x + dx, y: from.y + dy });
}

/** Pointer position on the page in points, undoing any turn the page is shown with. */
function toPage(e, uid) {
  const p = pageOf(uid);
  const el = ui.pageEls.get(uid);
  const r = el.wrap.getBoundingClientRect();
  const s = ui.s;
  const rx = e.clientX - r.left, ry = e.clientY - r.top;
  const Ws = p.w * s, Hs = p.h * s;
  const [x, y] = { 0: [rx, ry], 90: [ry, Hs - rx], 180: [Ws - rx, Hs - ry], 270: [Ws - ry, rx] }[p.turn];
  return [Math.min(p.w, Math.max(0, x / s)), Math.min(p.h, Math.max(0, y / s))];
}

function select(uid, id) {
  const before = ed.sel?.page;
  ed.sel = id ? { page: uid, id } : null;
  if (before && before !== uid) renderLayer(before);
  if (uid) renderLayer(uid);
  ed.current = uid || ed.current;
  renderProps();
}

function startEditing(uid, id, before = snap()) {
  if (ed.editing && ed.editing !== id) document.activeElement?.blur?.();
  ed.editing = id;
  ed.editSnap = before; // undo goes back to this once typing ends
  ed.sel = { page: uid, id };
  renderLayer(uid);
  renderProps();
}

function stopEditing(uid, id) {
  if (ed.editing !== id) return;
  ed.editing = null;
  const p = pageOf(uid);
  const o = p?.objs.find((x) => x.id === id);
  if (o && !o.text.trim()) {
    p.objs = p.objs.filter((x) => x !== o);
    if (ed.sel?.id === id) ed.sel = null;
  }
  if (ed.editSnap && ed.editSnap !== snap()) {
    ed.undo.push(ed.editSnap);
    ed.redo = [];
    ed.dirty = true;
  }
  ed.editSnap = null;
  renderLayer(uid);
  renderProps();
  syncBar();
}

function addObj(uid, o) {
  const p = pageOf(uid);
  commit();
  o.id = nid();
  p.objs.push(o);
  return o;
}

function deleteSelected() {
  const o = objOf(ed.sel);
  if (!o) return;
  commit();
  const p = pageOf(ed.sel.page);
  p.objs = p.objs.filter((x) => x !== o);
  const uid = ed.sel.page;
  ed.sel = null; ed.editing = null;
  renderLayer(uid);
  renderProps();
}

// ---------------------------------------------------------------- drawing and dragging

function onPointerDown(e, uid) {
  if (e.button > 0) return;
  const tool = ed.tool;
  let target = e.target.closest('[data-id], .pe-handle');
  // With the Text tool, a click on a white-out or picture starts new text on top of it.
  if (target && tool === 'text' && pageOf(uid).objs.find((q) => q.id === (target.dataset.for || target.dataset.id))?.type !== 'text') target = null;
  const [x, y] = toPage(e, uid);
  const layer = ui.pageEls.get(uid).layer;
  ed.current = uid;

  if (ed.editing) {
    const t = e.target.closest('[data-id]');
    if (t?.dataset.id === ed.editing) return; // clicks inside the text being typed
    document.activeElement?.blur?.();
  }

  // Grab a handle or an object.
  if (target && (tool === 'select' || tool === 'text' || tool === 'image' || tool === 'sign')) {
    const id = target.dataset.for || target.dataset.id;
    const o = pageOf(uid).objs.find((q) => q.id === id);
    if (!o) return;
    e.preventDefault();
    if (tool !== 'select') pickTool('select');
    select(uid, id);
    const from = structuredClone(o);
    let moved = false;
    const end = target.dataset.end;
    const resize = target.classList.contains('pe-handle') && !end;
    drag(layer, e, (ev) => {
      const [px, py] = toPage(ev, uid);
      if (!moved) { if (Math.hypot(px - x, py - y) < 1.5) return; commit(); moved = true; }
      if (end) { o[`x${end}`] = px; o[`y${end}`] = py; } else if (resize) {
        let w = Math.max(6, px - from.x), hh = Math.max(6, py - from.y);
        if (o.type === 'image' && !ev.shiftKey) hh = w * (from.h / from.w);
        o.w = w; o.h = hh;
      } else moveObj(o, from, px - x, py - y);
      renderLayer(uid);
    });
    return;
  }

  if (tool === 'select' || tool === 'image' || tool === 'sign') { select(null, null); return; }

  if (tool === 'text') {
    e.preventDefault();
    const pr = ed.props.text;
    const before = snap(); // an empty text box is not a change until something is typed
    const o = { type: 'text', x, y: Math.max(0, y - pr.size * 0.6), text: '', ...pr, id: nid() };
    pageOf(uid).objs.push(o);
    startEditing(uid, o.id, before);
    return;
  }

  if (!DRAW_TOOLS.has(tool)) return;
  e.preventDefault();
  const pr = ed.props[tool];
  let o;
  if (tool === 'pen') o = addObj(uid, { type: 'ink', strokes: [[[x, y]]], color: pr.color, width: pr.width });
  else if (tool === 'line' || tool === 'arrow') o = addObj(uid, { type: tool, x1: x, y1: y, x2: x, y2: y, color: pr.color, width: pr.width });
  else o = addObj(uid, { type: tool, x, y, w: 0, h: 0, color: pr.color, ...(tool === 'box' ? { width: pr.width } : {}) });
  ed.sel = { page: uid, id: o.id };
  renderLayer(uid);
  drag(layer, e, (ev) => {
    const [px, py] = toPage(ev, uid);
    if (o.type === 'ink') {
      const st = o.strokes[0]; const [lx, ly] = st[st.length - 1];
      if (Math.hypot(px - lx, py - ly) > 0.8) st.push([px, py]);
    } else if (o.type === 'line' || o.type === 'arrow') { o.x2 = px; o.y2 = py; } else {
      o.x = Math.min(x, px); o.y = Math.min(y, py); o.w = Math.abs(px - x); o.h = Math.abs(py - y);
    }
    renderLayer(uid);
  }, () => {
    const p = pageOf(uid);
    if (o.type === 'line' || o.type === 'arrow') {
      if (Math.hypot(o.x2 - o.x1, o.y2 - o.y1) < 4) { o.x2 = Math.min(p.w, o.x1 + 100); o.y2 = o.y1; }
    } else if (o.type !== 'ink' && (o.w < 4 || o.h < 4)) {
      const d = { cover: [140, 22], highlight: [140, 18], box: [140, 70] }[o.type];
      o.w = d[0]; o.h = d[1]; o.x = Math.min(o.x, p.w - o.w); o.y = Math.max(0, Math.min(o.y - o.h / 2, p.h - o.h));
    }
    select(uid, o.id);
  });
}

function drag(layer, e, onMove, onUp) {
  layer.setPointerCapture?.(e.pointerId);
  const move = (ev) => onMove(ev);
  const up = (ev) => {
    layer.removeEventListener('pointermove', move);
    layer.removeEventListener('pointerup', up);
    layer.removeEventListener('pointercancel', up);
    onUp?.(ev);
  };
  layer.addEventListener('pointermove', move);
  layer.addEventListener('pointerup', up);
  layer.addEventListener('pointercancel', up);
}

// ---------------------------------------------------------------- tools and the style bar

function pickTool(id) {
  if (!ed || !ui?.wrap) return;
  if (id === 'image') { ui.imgIn.click(); id = 'select'; } else if (id === 'sign') { openSignature(); id = 'select'; }
  ed.tool = id;
  ui.wrap.dataset.tool = id;
  ui.tools.querySelectorAll('.pe-tool').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === id)));
  const tip = TOOLS.find((t) => t[0] === id)?.[3] || '';
  ui.hint.textContent = id === 'select' ? '' : tip;
  if (id !== 'select' && ed.sel) select(null, null);
  renderProps();
}

/** The object the style bar edits, or the tool whose defaults it sets. */
function propTarget() {
  const o = objOf(ed.sel);
  if (o) return { o, kind: o.type === 'ink' ? 'pen' : o.type };
  if (ed.props[ed.tool]) return { o: null, kind: ed.tool };
  return null;
}

function renderProps() {
  if (!ui?.props) return;
  const t = propTarget();
  if (!t || t.kind === 'image') {
    ui.props.replaceChildren(...(t?.o ? [h('button', { type: 'button', class: 'btn sm', onclick: deleteSelected, html: `${ICON.trash}<span>Delete</span>` })] : []));
    return;
  }
  const v = t.o || ed.props[t.kind];
  const set = (k, val) => {
    if (t.o) { commit(); t.o[k] = val; renderLayer(ed.sel.page); }
    const d = ed.props[t.kind === 'ink' ? 'pen' : t.kind];
    if (d && k in d) d[k] = val;
  };
  const kids = [h('label', { class: 'pe-color', title: 'Colour' },
    h('input', { type: 'color', value: v.color, 'aria-label': 'Colour', onchange: (e) => set('color', e.target.value) }))];
  if (t.kind === 'text') {
    kids.push(
      h('select', { class: 'pe-select', 'aria-label': 'Font', onchange: (e) => set('font', e.target.value) },
        Object.entries(FONTS).map(([k, f]) => h('option', { value: k, selected: v.font === k }, f.label))),
      h('label', { class: 'pe-num-in' }, h('span', {}, 'Size'),
        h('input', { type: 'number', min: 6, max: 120, step: 1, value: v.size, 'aria-label': 'Text size', onchange: (e) => set('size', Math.min(120, Math.max(6, +e.target.value || 14))) })),
      h('button', { type: 'button', class: `btn sm pe-bold${v.bold ? ' on' : ''}`, 'aria-pressed': String(!!v.bold), title: 'Bold', onclick: () => { set('bold', !v.bold); renderProps(); } }, 'B'));
  }
  if (['box', 'line', 'arrow', 'pen', 'ink', 'sign'].includes(t.kind)) {
    kids.push(h('label', { class: 'pe-num-in' }, h('span', {}, 'Width'),
      h('input', { type: 'number', min: 0.5, max: 20, step: 0.5, value: v.width, 'aria-label': 'Line width', onchange: (e) => set('width', Math.min(20, Math.max(0.5, +e.target.value || 2))) })));
  }
  if (t.o) kids.push(h('button', { type: 'button', class: 'btn sm', onclick: deleteSelected, html: `${ICON.trash}<span>Delete</span>` }));
  ui.props.replaceChildren(...kids);
}

function syncBar() {
  if (!ui?.bar || !ed) return;
  const u = document.getElementById('pe-undo'), r = document.getElementById('pe-redo');
  if (u) u.disabled = !ed.undo.length;
  if (r) r.disabled = !ed.redo.length;
  const c = ui.bar.querySelector('.pe-count');
  if (c) c.textContent = `${ed.pages.length} page${ed.pages.length === 1 ? '' : 's'}${ed.dirty ? ' · edited' : ''}`;
}

// ---------------------------------------------------------------- pictures and signatures

function visiblePage() {
  return pageOf(ed.current) ? ed.current : ed.pages[0]?.uid;
}

async function addImage(file, at = null, uid = visiblePage()) {
  if (!/^image\/(png|jpe?g|webp|gif)$/.test(file.type)) { ctx.toast('Choose a PNG, JPG, WebP or GIF picture'); return; }
  if (file.size > 25 * 1024 * 1024) { ctx.toast('That picture is too big (over 25 MB)'); return; }
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bmp;
  try { bmp = await createImageBitmap(new Blob([bytes], { type: file.type })); } catch { ctx.toast('That picture could not be read'); return; }
  const id = nid('img');
  ed.assets.set(id, { bytes, mime: file.type, url: URL.createObjectURL(new Blob([bytes], { type: file.type })) });
  const p = pageOf(uid);
  const w = Math.min(p.w * 0.45, bmp.width * 0.75);
  const hh = w * (bmp.height / bmp.width);
  bmp.close?.();
  const [cx, cy] = at || [p.w / 2, p.h / 2];
  const o = addObj(uid, { type: 'image', asset: id, x: Math.max(0, cx - w / 2), y: Math.max(0, cy - hh / 2), w, h: hh });
  pickTool('select');
  select(uid, o.id);
  if (!at) ui.pageEls.get(uid)?.wrap.scrollIntoView({ block: 'nearest' });
}

function onDropFiles(e) {
  const files = [...(e.dataTransfer?.files || [])];
  if (!files.length) return;
  e.preventDefault();
  const pageNode = e.target.closest?.('.pe-page');
  const uid = pageNode?.dataset.uid || visiblePage();
  for (const f of files) {
    if (/^image\//.test(f.type)) addImage(f, pageNode ? toPage(e, uid) : null, uid);
    else if (/pdf$/i.test(f.type) || /\.pdf$/i.test(f.name)) mergePdf(f);
  }
}

function openSignature() {
  const dlg = h('dialog', { class: 'dialog pe-sign-dlg', 'aria-label': 'Draw your signature' });
  const canvas = h('canvas', { class: 'pe-sign-pad', width: 560, height: 200 });
  const c = canvas.getContext('2d');
  let strokes = ed.sig ? structuredClone(ed.sig) : [];
  const color = ed.props.sign.color;
  const paint = () => {
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.strokeStyle = color; c.lineWidth = 2.5; c.lineCap = 'round'; c.lineJoin = 'round';
    for (const st of strokes) { c.beginPath(); st.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); if (st.length === 1) c.lineTo(st[0][0] + 0.1, st[0][1]); c.stroke(); }
  };
  const pt = (e) => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) * canvas.width / r.width, (e.clientY - r.top) * canvas.height / r.height]; };
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    const st = [pt(e)]; strokes.push(st); paint();
    const mv = (ev) => { st.push(pt(ev)); paint(); };
    const up = () => { canvas.removeEventListener('pointermove', mv); canvas.removeEventListener('pointerup', up); };
    canvas.addEventListener('pointermove', mv); canvas.addEventListener('pointerup', up);
  });
  const place = () => {
    if (!strokes.length) { ctx.toast('Draw your signature first'); return; }
    ed.sig = structuredClone(strokes);
    const uid = visiblePage();
    const p = pageOf(uid);
    const pts = strokes.flat();
    const minX = Math.min(...pts.map((q) => q[0])), minY = Math.min(...pts.map((q) => q[1]));
    const bw = Math.max(1, Math.max(...pts.map((q) => q[0])) - minX), bh = Math.max(...pts.map((q) => q[1])) - minY;
    const k = Math.min(p.w * 0.35, 170) / bw;
    const ox = (p.w - bw * k) / 2, oy = (p.h - bh * k) / 2;
    const o = addObj(uid, { type: 'ink', strokes: strokes.map((st) => st.map(([x, y]) => [ox + (x - minX) * k, oy + (y - minY) * k])), color, width: ed.props.sign.width });
    dlg.close();
    select(uid, o.id);
    ui.pageEls.get(uid)?.wrap.scrollIntoView({ block: 'nearest' });
    ctx.toast('Signature added. Drag it into place.');
  };
  dlg.append(h('div', { class: 'dialog-body' },
    h('header', { class: 'dialog-head' }, h('h2', {}, 'Your signature'),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onclick: () => dlg.close(), html: ICON.close })),
    h('p', { class: 'muted pe-sign-tip' }, 'Draw with your mouse, finger or pen. It is added as sharp lines, not a picture.'),
    canvas,
    h('div', { class: 'row-end' },
      h('button', { type: 'button', class: 'btn', onclick: () => { strokes = []; paint(); } }, 'Clear'),
      h('button', { type: 'button', class: 'btn accent', id: 'pe-sign-use', onclick: place }, 'Add signature'))));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  paint();
}

// ---------------------------------------------------------------- pages: thumbnails and changes

function renderThumbs() {
  if (!ui?.thumbs) return;
  const cache = ui.thumbCache || (ui.thumbCache = new Map());
  ui.thumbs.replaceChildren(...ed.pages.map((p, i) => {
    let canvas = cache.get(p.uid);
    if (!canvas) {
      canvas = h('canvas', { class: 'pe-th-canvas', 'aria-hidden': 'true' });
      cache.set(p.uid, canvas);
      paintThumb(p, canvas);
    }
    const k = 96 / Math.max(p.w, p.h);
    canvas.style.width = `${p.w * k}px`;
    canvas.style.height = `${p.h * k}px`;
    canvas.style.transform = p.turn ? `rotate(${p.turn}deg)` : '';
    const btn = (icon, label, fn, dis = false) => h('button', { type: 'button', class: 'pe-th-btn', title: label, 'aria-label': `${label}, page ${i + 1}`, disabled: dis, html: icon, onclick: (e) => { e.stopPropagation(); fn(); } });
    const item = h('div', { class: `pe-th${p.uid === ed.current ? ' on' : ''}`, 'data-uid': p.uid, draggable: 'true' },
      h('button', { type: 'button', class: 'pe-th-view', 'aria-label': `Go to page ${i + 1}`, onclick: () => { ed.current = p.uid; markThumb(); ui.pageEls.get(p.uid)?.wrap.scrollIntoView({ block: 'start' }); } },
        h('span', { class: 'pe-th-box' }, canvas), h('span', { class: 'pe-th-n' }, String(i + 1))),
      h('div', { class: 'pe-th-tools' },
        btn(ICON.left, 'Turn left', () => turnPage(p.uid, -90)),
        btn(ICON.right, 'Turn right', () => turnPage(p.uid, 90)),
        btn(ICON.up, 'Move up', () => movePage(p.uid, i - 1), i === 0),
        btn(ICON.down, 'Move down', () => movePage(p.uid, i + 1), i === ed.pages.length - 1),
        btn(ICON.trash, 'Delete page', () => deletePage(p.uid))));
    item.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/x-pe-page', p.uid); e.dataTransfer.effectAllowed = 'move'; item.classList.add('dragging'); });
    item.addEventListener('dragend', () => item.classList.remove('dragging'));
    item.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('text/x-pe-page')) { e.preventDefault(); item.classList.add('drop'); } });
    item.addEventListener('dragleave', () => item.classList.remove('drop'));
    item.addEventListener('drop', (e) => {
      const from = e.dataTransfer.getData('text/x-pe-page');
      item.classList.remove('drop');
      if (from && from !== p.uid) { e.preventDefault(); movePage(from, ed.pages.findIndex((q) => q.uid === p.uid)); }
    });
    return item;
  }));
  for (const [uid, c] of cache) if (!pageOf(uid)) cache.delete(uid) && (c.width = 0);
}

async function paintThumb(p, canvas) {
  const k = 96 / Math.max(p.w, p.h) * Math.min(2, window.devicePixelRatio || 1);
  try {
    if (p.src === -1) {
      canvas.width = Math.ceil(p.w * k); canvas.height = Math.ceil(p.h * k);
      const c = canvas.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, canvas.width, canvas.height);
    } else await drawPage(await ed.sources[p.src].doc.getPage(p.index + 1), canvas, k);
  } catch { /* leave it blank */ }
}

function markThumb() {
  ui?.thumbs?.querySelectorAll('.pe-th').forEach((n) => n.classList.toggle('on', n.dataset.uid === ed.current));
}

function turnPage(uid, by) {
  commit();
  const p = pageOf(uid);
  p.turn = ((p.turn + by) % 360 + 360) % 360;
  layoutPages();
  renderThumbs();
}

function movePage(uid, to) {
  const from = ed.pages.findIndex((p) => p.uid === uid);
  if (from < 0 || to < 0 || to >= ed.pages.length || to === from) return;
  commit();
  const [p] = ed.pages.splice(from, 1);
  ed.pages.splice(to, 0, p);
  layoutPages();
  renderThumbs();
  ui.thumbs.querySelector(`[data-uid="${uid}"] .pe-th-view`)?.focus();
}

function deletePage(uid) {
  if (ed.pages.length === 1) { ctx.toast('A PDF needs at least one page'); return; }
  commit();
  ed.pages = ed.pages.filter((p) => p.uid !== uid);
  if (ed.sel?.page === uid) ed.sel = null;
  if (ed.current === uid) ed.current = ed.pages[0].uid;
  layoutPages();
  renderThumbs();
  renderProps();
  ctx.toast('Page deleted', { action: { label: 'Undo', run: undo } });
}

function addBlank() {
  const at = Math.max(0, ed.pages.findIndex((p) => p.uid === ed.current));
  const ref = ed.pages[at];
  commit();
  const p = { uid: nid('p'), src: -1, index: 0, turn: 0, w: ref ? ref.w : 595.28, h: ref ? ref.h : 841.89, objs: [] };
  ed.pages.splice(at + 1, 0, p);
  ed.current = p.uid;
  layoutPages();
  renderThumbs();
  ui.pageEls.get(p.uid)?.wrap.scrollIntoView({ block: 'start' });
}

async function mergePdf(file) {
  ctx.toast(`Adding ${file.name}…`);
  try {
    const pages = await addSource(file);
    commit();
    ed.pages.push(...pages);
    layoutPages();
    renderThumbs();
    ctx.toast(`Added ${pages.length} page${pages.length === 1 ? '' : 's'} from ${file.name}`);
  } catch (e) {
    ctx.toast(e.message || 'That PDF could not be added');
  }
}

// ---------------------------------------------------------------- download

async function download() {
  if (ed.editing) document.activeElement?.blur?.();
  const b = document.getElementById('pe-download');
  b.disabled = true;
  const label = b.querySelector('span');
  label.textContent = 'Saving…';
  try {
    const bytes = await buildPdf({
      sources: ed.sources.map((s) => s.bytes),
      pages: ed.pages.map(({ src, index, turn, w, h: hh, objs }) => ({ src, index, turn, w, h: hh, objs })),
      assets: ed.assets,
    });
    const name = `${baseName(ed.name)}-edited.pdf`;
    saveFile(bytes, name);
    ed.dirty = false;
    syncBar();
    ctx.toast(`Saved ${name} (${formatBytes(bytes.length)})`);
  } catch (e) {
    ctx.toast(e.message || 'The PDF could not be saved');
  } finally {
    b.disabled = false;
    label.textContent = 'Download PDF';
  }
}

// ---------------------------------------------------------------- keyboard

document.addEventListener('keydown', (e) => {
  if (!ed || !ui?.wrap?.isConnected || document.querySelector('dialog[open]')) return;
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  if (mod && k === 'z') { if (typing(e.target)) return; e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
  if (mod && k === 'y') { if (typing(e.target)) return; e.preventDefault(); redo(); return; }
  if (typing(e.target) || mod || e.altKey) return;
  if ((e.key === 'Delete' || e.key === 'Backspace') && ed.sel) { e.preventDefault(); deleteSelected(); return; }
  if (e.key === 'Escape') { if (ed.sel) select(null, null); else pickTool('select'); return; }
  if (e.key === 'Enter' && ed.sel && objOf(ed.sel)?.type === 'text') { e.preventDefault(); startEditing(ed.sel.page, ed.sel.id); return; }
  if (e.key.startsWith('Arrow') && ed.sel) {
    const o = objOf(ed.sel);
    const step = e.shiftKey ? 10 : 1;
    const [dx, dy] = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    e.preventDefault();
    commit();
    moveObj(o, structuredClone(o), dx, dy);
    renderLayer(ed.sel.page);
    return;
  }
  const t = TOOLS.find((x) => x[2].toLowerCase() === k);
  if (t && !e.shiftKey) { e.preventDefault(); pickTool(t[0]); }
});

// ---------------------------------------------------------------- Compress page

export function renderCompress(root) {
  ctx.setTitle('Compress PDF', { crumb: { label: 'Tools', href: '#/tools' } });
  const box = h('div', { class: 'pc-body' });
  const page = h('div', { class: 'page-inner' },
    h('div', { class: 'page-head' }, h('h1', { class: 'page-title' }, 'Compress PDF')),
    h('p', { class: 'page-sub' }, 'Make a PDF smaller, right here on this device. Nothing is uploaded.'),
    box);
  root.replaceChildren(page);
  const start = () => box.replaceChildren(dropZone({ id: 'pc-file', title: 'Drop a PDF here', text: 'or choose one from this device', onFile: pick }));

  async function pick(file) {
    if (!file) return;
    if (!/pdf$/i.test(file.type) && !/\.pdf$/i.test(file.name)) { ctx.toast('Choose a PDF file'); return; }
    let bytes, pages;
    try {
      bytes = await readFile(file);
      const { task, doc } = await openPdf(bytes, { forText: true });
      pages = doc.numPages;
      task.destroy();
    } catch (e) { ctx.toast(e.message || 'This PDF could not be opened'); return; }
    const opts = [
      ['keep', 'Keep everything', 'Text stays selectable and pictures keep their quality. Smaller saving.'],
      ...Object.entries(LEVELS).map(([k, l]) => [k, l.label, `Pages become pictures (${l.dpi} dpi). ${l.note}. Text can no longer be selected.`]),
    ];
    const form = h('form', { class: 'pc-form card' },
      h('div', { class: 'pc-file' }, h('span', { class: 'pc-icon', html: ICON.pdf }),
        h('div', {}, h('strong', {}, file.name), h('span', { class: 'muted' }, ` ${formatBytes(bytes.length)} · ${pages} page${pages === 1 ? '' : 's'}`)),
        h('button', { type: 'button', class: 'btn sm', onclick: start }, 'Choose another')),
      h('fieldset', { class: 'pc-levels' }, h('legend', {}, 'How small?'),
        opts.map(([v, label, note]) => h('label', { class: 'pc-level' },
          h('input', { type: 'radio', name: 'level', value: v, checked: v === 'medium' }),
          h('span', {}, h('strong', {}, label), h('small', {}, note))))),
      h('div', { class: 'row-end' }, h('button', { type: 'submit', class: 'btn accent', id: 'pc-go' }, 'Compress')),
      h('div', { class: 'pc-result', 'aria-live': 'polite' }));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const level = form.elements.level.value;
      const go = form.querySelector('#pc-go');
      const res = form.querySelector('.pc-result');
      go.disabled = true;
      res.replaceChildren(h('span', { class: 'pe-loading' }, h('span', { class: 'pe-spin' }), 'Working…'));
      try {
        const out = level === 'keep'
          ? await compressLossless(bytes)
          : await compressPictures(bytes, { level, onProgress: (n, total) => { res.lastChild.lastChild.textContent = `Page ${n} of ${total}…`; } });
        const saved = 1 - out.length / bytes.length;
        const name = `${baseName(file.name)}-compressed.pdf`;
        if (saved <= 0.01) {
          res.replaceChildren(h('p', { class: 'pc-same' }, `This PDF is already compact: the result would be ${formatBytes(out.length)}, not smaller than ${formatBytes(bytes.length)}. Keep your original${level === 'keep' ? ', or try a picture level for a bigger saving' : ''}.`));
        } else {
          res.replaceChildren(
            h('p', { class: 'pc-sizes' }, h('span', {}, formatBytes(bytes.length)), ' → ', h('strong', {}, formatBytes(out.length)), h('span', { class: 'pc-saved' }, ` ${Math.round(saved * 100)}% smaller`)),
            h('button', { type: 'button', class: 'btn accent', id: 'pc-download', onclick: () => saveFile(out, name), html: `${ICON.download}<span>Download ${name}</span>` }));
        }
      } catch (err) {
        res.replaceChildren(h('p', { class: 'pc-same' }, err.message || 'This PDF could not be compressed'));
      } finally {
        go.disabled = false;
      }
    });
    box.replaceChildren(form);
  }
  start();
}

// Tests reach the editor state through this.
export const _editor = () => ed;
