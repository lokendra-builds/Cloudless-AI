// Image tools: an image editor and a compressor (also used for resizing and converting).
// Everything runs in this browser tab on a canvas; pictures are never uploaded.
//
// The editor keeps a list of edits (see image-tools.js) and draws a preview from it, so every
// step can be undone and the saved picture is made at full size only when it is downloaded.

import { h } from './pages.js?v=900710ccab';
import { formatBytes, saveFile } from './pdf-tools.js?v=0b4ca0c355';
import * as T from './image-tools.js?v=b830847305';

let ctx = null; // { toast, go, setTitle }

function loadCss(path) {
  return new Promise((resolve) => {
    const href = new URL(path, import.meta.url).href;
    if (document.querySelector(`link[href="${href}"]`)) { resolve(); return; }
    const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href });
    link.onload = link.onerror = () => resolve();
    document.head.append(link);
  });
}
/** The Tools styles (shared with the PDF tools) and the picture styles load with this module. */
export const cssReady = Promise.all([loadCss('../css/pdf.css?v=68ab5d7d34'), loadCss('../css/image.css?v=4f6eb1b5c6')]);
export function initImageTools(context) { ctx = context; }

const I = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICON = {
  upload: I('<path d="M12 16V4M7 9l5-5 5 5M5 20h14"/>'),
  lock: I('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
  undo: I('<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>'),
  redo: I('<path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>'),
  minus: I('<path d="M5 12h14"/>'),
  plus: I('<path d="M12 5v14M5 12h14"/>'),
  download: I('<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>'),
  close: I('<path d="M6 6l12 12M18 6L6 18"/>'),
  trash: I('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>'),
  compare: I('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 2v20"/>'),
  left: I('<path d="M4 9a8 8 0 1 1 1.5 7"/><path d="M4 4v5h5"/>'),
  right: I('<path d="M20 9a8 8 0 1 0-1.5 7"/><path d="M20 4v5h-5"/>'),
  flipH: I('<path d="M12 3v18"/><path d="M9 7L4 17h5zM15 7l5 10h-5z"/>'),
  flipV: I('<path d="M3 12h18"/><path d="M7 9L17 4v5zM7 15l10 5v-5z"/>'),
  crop: I('<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M2 6h14a2 2 0 0 1 2 2v14"/>'),
  adjust: I('<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>'),
  filter: I('<circle cx="9" cy="9" r="6"/><circle cx="15" cy="15" r="6"/>'),
  draw: I('<path d="M4 20c3-1 4-5 7-6s4 3 7 1"/><path d="M16 4l4 4-8 8-4 0 0-4z"/>'),
  blur: I('<rect x="3" y="3" width="6" height="6"/><rect x="9" y="9" width="6" height="6"/><rect x="15" y="3" width="6" height="6"/><rect x="3" y="15" width="6" height="6"/><rect x="15" y="15" width="6" height="6"/>'),
  resize: I('<path d="M4 14v6h6M20 10V4h-6M4 20l7-7M20 4l-7 7"/>'),
  select: I('<path d="M5 3l14 8-6 1.6L10 19z"/>'),
  text: I('<path d="M5 6V4h14v2M12 4v16M9 20h6"/>'),
  pen: I('<path d="M4 20c3-1 4-5 7-6s4 3 7 1"/><path d="M16 4l4 4-8 8-4 0 0-4z"/>'),
  line: I('<path d="M5 19L19 5"/>'),
  arrow: I('<path d="M5 19L19 5M10 5h9v9"/>'),
  box: I('<rect x="4" y="5" width="16" height="14" rx="1.5"/>'),
  image: I('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5L5 20"/>'),
};

const TABS = [
  ['crop', 'Crop', 'Crop, turn and straighten'],
  ['adjust', 'Adjust', 'Light and colour'],
  ['filter', 'Filters', 'One-tap looks'],
  ['draw', 'Draw', 'Text, pen, arrows, boxes and stickers'],
  ['blur', 'Blur', 'Hide faces, number plates or anything private'],
  ['resize', 'Resize', 'Change the size in pixels'],
];
const DRAW_TOOLS = [
  ['select', 'Select', 'Select, move and resize'],
  ['text', 'Text', 'Click on the picture to add text'],
  ['pen', 'Pen', 'Draw freely'],
  ['line', 'Line', 'Drag to draw a line'],
  ['arrow', 'Arrow', 'Drag to draw an arrow'],
  ['box', 'Box', 'Drag to draw a box'],
];
const RATIOS = [
  ['free', 'Free', null],
  ['orig', 'Original', 'orig'],
  ['1:1', 'Square', 1],
  ['4:5', '4:5', 4 / 5],
  ['3:2', '3:2', 3 / 2],
  ['4:3', '4:3', 4 / 3],
  ['16:9', '16:9', 16 / 9],
  ['9:16', '9:16', 9 / 16],
  ['passport', 'Passport', 35 / 45],
];
const STICKERS = ['😀', '😂', '😍', '😎', '🥳', '👍', '❤️', '🔥', '⭐', '✨', '🎉', '💯', '✅', '❌', '⚠️', '📍', '➡️', '👉', '💡', '📌'];

const uid = () => Math.random().toString(36).slice(2, 9);
const clone = (v) => JSON.parse(JSON.stringify(v));
const freshState = () => ({ m: [...T.IDENTITY], angle: 0, crop: null, adj: { ...T.NO_ADJ }, filter: 'none', strength: 100, objs: [], resize: null });
const typing = (t) => t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

let ie = null;  // the open picture and its edits
let ui = null;  // the editor's elements

function showLoading(root, text) {
  root.replaceChildren(h('div', { class: 'page-inner' }, h('div', { class: 'pe-loading', role: 'status' }, h('span', { class: 'pe-spin' }), text)));
}

function dropZone({ id, title, text, button, multiple = false, onFiles }) {
  const input = h('input', { type: 'file', accept: T.IMAGE_TYPES, id, class: 'visually-hidden', tabindex: -1, multiple });
  input.addEventListener('change', () => { const f = [...input.files]; input.value = ''; if (f.length) onFiles(f); });
  const zone = h('div', { class: 'pe-drop ie-drop' },
    h('span', { class: 'pe-drop-icon', html: ICON.image }),
    h('strong', {}, title),
    h('p', {}, text),
    h('button', { type: 'button', class: 'btn accent', onclick: () => input.click() }, button),
    h('span', { class: 'pe-drop-note', html: `${ICON.lock}<span>Your pictures stay on this device</span>` }),
    input);
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('over'));
  zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('over'); const f = [...e.dataTransfer.files]; if (f.length) onFiles(f); });
  return zone;
}

// ---------------------------------------------------------------- editor: opening

export function renderImageEditor(root) {
  ctx.setTitle('Image editor', { crumb: { label: 'Tools', href: '#/tools' } });
  mount(root);
}

const onEditorPage = () => location.hash === '#/tools/image';

async function openFile(file, root = ui?.root) {
  if (!file) return;
  if (ie?.dirty && !confirm('Open another picture? Changes you have not downloaded will be lost.')) return;
  showLoading(root, 'Opening the picture…');
  let img;
  try { img = await T.loadImage(file); } catch (e) {
    ctx.toast(T.isImageError(e) ? e.message : 'This picture could not be opened. Try a JPG, PNG or WebP file.');
    if (onEditorPage()) mount(root);
    return;
  }
  const big = Math.max(img.w, img.h);
  ie = {
    img, src: img.canvas, name: img.name, st: freshState(), hist: [], pos: 0, dirty: false,
    tab: 'crop', draw: 'select', sel: null, zoom: 1, compare: false, ratio: 'free',
    style: { color: '#ff3b30', textColor: '#ffffff', width: 6, textSize: 7, font: 'sans', bold: true, shadow: true, text: 'Your text', fill: false, patch: 'blur', patchLevel: 40 },
    big,
  };
  ie.hist = [clone(ie.st)];
  if (img.scaled) ctx.toast(`This picture is very large, so it was opened at ${img.w} × ${img.h} pixels.`);
  if (onEditorPage()) mount(root);
}

function closePicture() {
  ie = null;
}

window.addEventListener('beforeunload', (e) => { if (ie?.dirty) { e.preventDefault(); e.returnValue = ''; } });

document.addEventListener('paste', (e) => {
  const files = [...(e.clipboardData?.files || [])].filter((f) => /^image\//.test(f.type));
  if (!files.length || typing(e.target)) return;
  if (onEditorPage() && ui?.root?.isConnected) { e.preventDefault(); openFile(files[0]); }
  else if (cp?.root?.isConnected && /^#\/tools\/image-(compress|resize|convert)$/.test(location.hash)) { e.preventDefault(); addFiles(files); }
});

// ---------------------------------------------------------------- editor: layout

function mount(root) {
  ui?.ro?.disconnect();
  ui = { root };
  if (!ie) {
    root.replaceChildren(h('div', { class: 'page-inner' },
      h('div', { class: 'page-head' }, h('h1', { class: 'page-title' }, 'Image editor')),
      h('p', { class: 'page-sub' }, 'Crop, turn and straighten a photo, fix its light and colour, add a filter, text, arrows or stickers, and blur anything private. Download it as JPG, PNG or WebP.'),
      dropZone({ id: 'ie-file', title: 'Drop a picture here', text: 'or choose one, or paste with Ctrl V. JPG, PNG, WebP, GIF, BMP and AVIF.', button: 'Choose a picture', onFiles: (f) => openFile(f[0], root) })));
    return;
  }
  const tabs = h('div', { class: 'ie-tabs', role: 'tablist', 'aria-label': 'Editing' },
    TABS.map(([id, label, tip]) => h('button', {
      type: 'button', role: 'tab', class: 'ie-tab', id: `ie-tab-${id}`, 'data-tab': id, title: tip,
      'aria-selected': String(ie.tab === id), onclick: () => setTab(id), html: `${ICON[id]}<span>${label}</span>`,
    })));
  const panel = h('div', { class: 'ie-panel-body', role: 'tabpanel' });
  const canvasEl = h('canvas', { class: 'ie-canvas', id: 'ie-canvas', 'aria-label': 'Your picture' });
  const crop = h('div', { class: 'ie-crop', hidden: true },
    ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map((k) => h('span', { class: `ie-ch ie-ch-${k}`, 'data-h': k })));
  const sel = h('div', { class: 'ie-sel', hidden: true }, h('span', { class: 'ie-handle', title: 'Drag to resize' }));
  const layer = h('div', { class: 'ie-layer' }, crop, sel);
  const box = h('div', { class: 'ie-box' }, canvasEl, layer);
  const stage = h('div', { class: 'ie-stage', tabindex: -1 }, box);
  const hint = h('div', { class: 'pe-hint ie-hint', 'aria-live': 'polite' });
  const dims = h('span', { class: 'pe-count', id: 'ie-dims' });
  const bar = h('div', { class: 'pe-bar' },
    h('div', { class: 'pe-file' }, h('strong', { title: ie.name }, ie.name), dims),
    h('div', { class: 'pe-actions' },
      h('button', { type: 'button', class: 'icon-btn', id: 'ie-undo', title: 'Undo (Ctrl Z)', 'aria-label': 'Undo', onclick: undo, html: ICON.undo }),
      h('button', { type: 'button', class: 'icon-btn', id: 'ie-redo', title: 'Redo (Ctrl Shift Z)', 'aria-label': 'Redo', onclick: redo, html: ICON.redo }),
      h('span', { class: 'pe-sep' }),
      h('button', { type: 'button', class: 'btn sm ie-compare', id: 'ie-compare', 'aria-pressed': 'false', title: 'Show the original picture', onclick: toggleCompare, html: `${ICON.compare}<span>Before</span>` }),
      h('span', { class: 'pe-sep' }),
      h('button', { type: 'button', class: 'icon-btn', title: 'Zoom out', 'aria-label': 'Zoom out', onclick: () => setZoom(ie.zoom / 1.25), html: ICON.minus }),
      h('button', { type: 'button', class: 'btn sm pe-zoom', id: 'ie-zoom', title: 'Fit to the screen', onclick: () => setZoom(1) }, 'Fit'),
      h('button', { type: 'button', class: 'icon-btn', title: 'Zoom in', 'aria-label': 'Zoom in', onclick: () => setZoom(ie.zoom * 1.25), html: ICON.plus }),
      h('span', { class: 'pe-sep' }),
      h('button', { type: 'button', class: 'btn sm', id: 'ie-close', onclick: () => { if (!ie.dirty || confirm('Close this picture? Changes you have not downloaded will be lost.')) { closePicture(); mount(root); } } }, 'Close'),
      h('button', { type: 'button', class: 'btn accent', id: 'ie-download', onclick: openExport, html: `${ICON.download}<span>Download</span>` })));
  const wrap = h('div', { class: 'pe ie', 'data-tab': ie.tab },
    bar,
    h('div', { class: 'ie-body' },
      h('div', { class: 'ie-stagebox' }, stage, hint),
      h('aside', { class: 'ie-panel' }, tabs, panel)));
  root.replaceChildren(wrap);
  Object.assign(ui, { wrap, bar, tabs, panel, canvas: canvasEl, crop, sel, layer, box, stage, hint, dims });

  layer.addEventListener('pointerdown', onDown);
  layer.addEventListener('dblclick', onDouble);
  stage.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
  stage.addEventListener('drop', (e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) openFile(f); });
  ui.ro = new ResizeObserver(() => { const k = `${stage.clientWidth}x${stage.clientHeight}`; if (k !== ui.lastSize) { ui.lastSize = k; layout(); } });
  ui.ro.observe(stage);
  setTab(ie.tab);
}

const here = () => ie && ui?.wrap?.isConnected;
const full = () => ({ x: 0, y: 0, ...T.baseSize(ie.src, ie.st.m) });

/** The part of the picture on screen: all of it while cropping, else the crop. */
function viewRect() {
  if (ie.compare) return { x: 0, y: 0, w: ie.src.width, h: ie.src.height };
  return ie.tab === 'crop' ? full() : T.cropRect(ie.src, ie.st);
}

function layout() {
  if (!here()) return;
  const V = viewRect();
  const pad = innerWidth < 760 ? 16 : 40;
  const availW = Math.max(60, ui.stage.clientWidth - pad), availH = Math.max(60, ui.stage.clientHeight - pad);
  const fit = Math.min(availW / V.w, availH / V.h, 4) * ie.zoom;
  const dpr = devicePixelRatio || 1;
  const rs = Math.min(1, fit * dpr, Math.sqrt(4_500_000 / (V.w * V.h)));
  ui.view = { V, fit, rs };
  ui.box.style.width = `${V.w * fit}px`;
  ui.box.style.height = `${V.h * fit}px`;
  $('ie-zoom').textContent = ie.zoom === 1 ? 'Fit' : `${Math.round(fit * 100)}%`;
  draw();
}

let frame = 0;
function schedule() {
  if (frame) return;
  frame = requestAnimationFrame(() => { frame = 0; draw(); });
}

function draw() {
  if (!here() || !ui.view) return;
  const { V, rs } = ui.view;
  const st = ie.compare ? freshState() : ie.st;
  const key = JSON.stringify([st.m, st.angle, st.adj, st.filter, st.strength, st.objs.filter(T.isPatch), V, rs]);
  if (key !== ui.pixKey) { ui.pix = T.renderPixels(ie.src, st, V, rs); ui.pixKey = key; }
  const c = ui.canvas;
  if (c.width !== ui.pix.width || c.height !== ui.pix.height) { c.width = ui.pix.width; c.height = ui.pix.height; }
  const g = c.getContext('2d');
  g.clearRect(0, 0, c.width, c.height);
  g.drawImage(ui.pix, 0, 0);
  if (!ie.compare) T.drawObjects(g, st.objs, V, rs);
  overlays();
  const out = T.outSize(ie.src, ie.st);
  ui.dims.textContent = `${out.w} × ${out.h} px`;
  $('ie-undo').disabled = ie.pos <= 0;
  $('ie-redo').disabled = ie.pos >= ie.hist.length - 1;
}

function overlays() {
  const { V, fit } = ui.view;
  const css = (r) => `left:${(r.x - V.x) * fit}px;top:${(r.y - V.y) * fit}px;width:${r.w * fit}px;height:${r.h * fit}px`;
  const cropping = ie.tab === 'crop' && !ie.compare;
  ui.crop.hidden = !cropping;
  if (cropping) ui.crop.style.cssText = css(T.cropRect(ie.src, ie.st));
  const o = !ie.compare && (ie.tab === 'draw' || ie.tab === 'blur') && ie.st.objs.find((x) => x.id === ie.sel);
  ui.sel.hidden = !o;
  if (o) {
    const b = T.objBox(o);
    const pad = 4 / fit;
    ui.sel.style.cssText = css({ x: b.x - pad, y: b.y - pad, w: b.w + pad * 2, h: b.h + pad * 2 });
    ui.sel.dataset.type = o.type;
  }
}

function setZoom(z) {
  ie.zoom = clamp(z, 0.25, 8);
  layout();
}

function toggleCompare() {
  ie.compare = !ie.compare;
  $('ie-compare').setAttribute('aria-pressed', String(ie.compare));
  ui.wrap.classList.toggle('comparing', ie.compare);
  hint(ie.compare ? 'Showing the original. Press Before again to go back.' : '');
  layout();
}

let hintTimer = 0;
function hint(text, ms = 0) {
  if (!ui?.hint) return;
  ui.hint.textContent = text;
  clearTimeout(hintTimer);
  if (ms) hintTimer = setTimeout(() => { if (ui?.hint) ui.hint.textContent = ''; }, ms);
}

const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------- editor: history

function commit() {
  if (JSON.stringify(ie.st) === JSON.stringify(ie.hist[ie.pos])) { draw(); return; }
  ie.hist = ie.hist.slice(0, ie.pos + 1);
  ie.hist.push(clone(ie.st));
  if (ie.hist.length > 100) ie.hist.shift();
  ie.pos = ie.hist.length - 1;
  ie.dirty = true;
  draw();
}

function restore(i) {
  ie.pos = i;
  ie.st = clone(ie.hist[i]);
  if (!ie.st.objs.some((o) => o.id === ie.sel)) ie.sel = null;
  ie.dirty = true;
  layout();
  renderPanel();
}
function undo() { if (ie.pos > 0) restore(ie.pos - 1); }
function redo() { if (ie.pos < ie.hist.length - 1) restore(ie.pos + 1); }

// ---------------------------------------------------------------- editor: panels

function setTab(id) {
  ie.tab = id;
  if (id !== 'draw' && id !== 'blur') ie.sel = null;
  else if (ie.sel && T.isPatch(ie.st.objs.find((o) => o.id === ie.sel) || {}) !== (id === 'blur')) ie.sel = null;
  ui.wrap.dataset.tab = id;
  ui.wrap.dataset.draw = ie.draw;
  for (const b of ui.tabs.children) b.setAttribute('aria-selected', String(b.dataset.tab === id));
  renderPanel();
  layout();
  const tips = { crop: 'Drag the corners to crop', draw: '', blur: 'Drag over the part to hide' };
  hint(tips[id] || '', 2500);
}

function renderPanel() {
  if (!here()) return;
  const build = { crop: cropPanel, adjust: adjustPanel, filter: filterPanel, draw: drawPanel, blur: blurPanel, resize: resizePanel }[ie.tab];
  ui.panel.replaceChildren(...build().filter(Boolean));
}

const section = (title, ...kids) => h('div', { class: 'ie-sec' }, title && h('h3', { class: 'ie-sec-title' }, title), ...kids);
const btn = (id, label, icon, onclick, extra = {}) => h('button', { type: 'button', class: 'btn sm', id, onclick, html: `${icon ? ICON[icon] : ''}<span>${label}</span>`, ...extra });

/** A labelled slider. onInput runs while dragging, the change is saved for undo when let go. */
function slider({ id, label, min, max, step = 1, value, onInput, fmt = (v) => String(v), reset = null, onCommit = commit }) {
  const out = h('output', { class: 'ie-val', for: id }, fmt(value));
  const input = h('input', { type: 'range', id, min, max, step, value, class: 'ie-range' });
  input.addEventListener('input', () => { out.textContent = fmt(+input.value); onInput(+input.value); });
  input.addEventListener('change', () => onCommit());
  if (reset != null) input.addEventListener('dblclick', () => { input.value = reset; out.textContent = fmt(reset); onInput(reset); onCommit(); });
  return h('label', { class: 'ie-slider' }, h('span', { class: 'ie-slider-top' }, h('span', {}, label), out), input);
}

function chips(items, current, onPick, cls = '') {
  return h('div', { class: `ie-chips ${cls}` }, items.map(([id, label, , tip]) => h('button', {
    type: 'button', class: 'ie-chip', 'data-id': id, 'aria-pressed': String(id === current), title: tip || label,
    onclick: () => onPick(id),
  }, label)));
}

// Crop, turn and straighten.

function cropPanel() {
  return [
    section('Crop', chips(RATIOS, ie.ratio, setRatio, 'ie-ratios')),
    section('Turn and flip',
      h('div', { class: 'ie-row' },
        btn('ie-rot-left', 'Left', 'left', () => turn(T.TURN_LEFT), { title: 'Turn left' }),
        btn('ie-rot-right', 'Right', 'right', () => turn(T.TURN_RIGHT), { title: 'Turn right' }),
        btn('ie-flip-h', 'Flip', 'flipH', () => turn(T.FLIP_H), { title: 'Flip left to right' }),
        btn('ie-flip-v', 'Flip', 'flipV', () => turn(T.FLIP_V), { title: 'Flip upside down' }))),
    section('',
      slider({ id: 'ie-angle', label: 'Straighten', min: -45, max: 45, step: 0.5, value: ie.st.angle, reset: 0, fmt: (v) => `${v}°`, onInput: (v) => { ie.st.angle = v; schedule(); } })),
    h('div', { class: 'ie-row' }, btn('ie-crop-reset', 'Reset crop and turns', '', () => {
      ie.st = { ...ie.st, m: [...T.IDENTITY], angle: 0, crop: null, resize: null, objs: [] };
      ie.ratio = 'free';
      ie.sel = null;
      commit(); renderPanel(); layout();
    }, { title: 'Undo all cropping, turning and drawing' })),
  ];
}

function ratioValue(id = ie.ratio) {
  const r = RATIOS.find((x) => x[0] === id)?.[2];
  if (r === 'orig') { const b = full(); return b.w / b.h; }
  return r || null;
}

function setRatio(id) {
  ie.ratio = id;
  const r = ratioValue();
  if (r) {
    const b = full();
    const cur = T.cropRect(ie.src, ie.st);
    let w = Math.min(b.w, b.h * r), hh = w / r;
    const cx = cur.x + cur.w / 2, cy = cur.y + cur.h / 2;
    const x = clamp(cx - w / 2, 0, b.w - w), y = clamp(cy - hh / 2, 0, b.h - hh);
    setCrop({ x, y, w, h: hh });
    commit();
  }
  renderPanel();
  layout();
}

function setCrop(r) {
  const b = full();
  const whole = r.x <= 0.5 && r.y <= 0.5 && Math.abs(r.w - b.w) < 1 && Math.abs(r.h - b.h) < 1;
  ie.st.crop = whole ? null : { x: r.x, y: r.y, w: r.w, h: r.h };
  if (ie.st.resize) {
    const c = T.cropRect(ie.src, ie.st);
    ie.st.resize = { w: ie.st.resize.w, h: Math.max(1, Math.round(ie.st.resize.w * c.h / c.w)) };
  }
}

function turn(t) {
  const { w, h: hh } = full();
  const st = ie.st;
  st.m = T.mulM(t, st.m);
  if (st.crop) st.crop = T.mapRect(t, w, hh, st.crop);
  st.objs = st.objs.map((o) => T.mapObject(t, w, hh, o));
  const quarter = t[0] === 0;
  if (quarter && st.resize) st.resize = { w: st.resize.h, h: st.resize.w };
  if (!quarter) st.angle = -st.angle;
  if (quarter && ie.ratio !== 'free' && ie.ratio !== 'orig') {
    const r = ratioValue();
    const flipped = RATIOS.find((x) => typeof x[2] === 'number' && Math.abs(x[2] - 1 / r) < 1e-6);
    ie.ratio = flipped ? flipped[0] : 'free';
  }
  commit();
  renderPanel();
  layout();
}

// Light and colour.

function adjustPanel() {
  return [
    section('Light and colour', ...T.ADJUSTMENTS.map(([k, label, min, max]) => slider({
      id: `ie-adj-${k}`, label, min, max, value: ie.st.adj[k] || 0, reset: 0,
      fmt: (v) => (k === 'hue' ? `${v}°` : v > 0 && min < 0 ? `+${v}` : String(v)),
      onInput: (v) => { ie.st.adj = { ...ie.st.adj, [k]: v }; schedule(); },
    }))),
    h('p', { class: 'ie-note' }, 'Double-click a slider to put it back.'),
    h('div', { class: 'ie-row' }, btn('ie-adj-reset', 'Reset light and colour', '', () => { ie.st.adj = { ...T.NO_ADJ }; commit(); renderPanel(); })),
  ];
}

// Looks.

function filterPanel() {
  const rect = T.cropRect(ie.src, ie.st);
  const k = 96 / Math.max(rect.w, rect.h);
  const grid = h('div', { class: 'ie-filters' }, T.FILTERS.map(([id, label]) => {
    const thumb = T.renderPixels(ie.src, { ...ie.st, filter: id, strength: 100, objs: [] }, rect, k);
    thumb.className = 'ie-filter-thumb';
    return h('button', {
      type: 'button', class: 'ie-filter', id: `ie-filter-${id}`, 'aria-pressed': String(ie.st.filter === id),
      onclick: () => { ie.st.filter = id; if (id !== 'none' && !ie.st.strength) ie.st.strength = 100; commit(); renderPanel(); },
    }, thumb, h('span', {}, label));
  }));
  return [
    section('Filters', grid),
    ie.st.filter !== 'none' && section('', slider({ id: 'ie-strength', label: 'Strength', min: 0, max: 100, value: ie.st.strength, reset: 100, fmt: (v) => `${v}%`, onInput: (v) => { ie.st.strength = v; schedule(); } })),
  ];
}

// Text, pen, shapes, stickers.

const selected = () => ie.st.objs.find((o) => o.id === ie.sel) || null;
const pxWidth = (v) => Math.max(1, Math.round(v / 1000 * ie.big));
const pxText = (v) => Math.max(6, Math.round(v / 100 * full().h));

function updateSelected(patch, save = false) {
  const o = selected();
  if (!o) return false;
  Object.assign(o, patch);
  if (save) commit(); else schedule();
  return true;
}

function drawPanel() {
  const s = ie.style;
  const o = selected();
  const isText = o ? o.type === 'text' : ie.draw === 'text';
  const tools = h('div', { class: 'ie-chips ie-drawtools', role: 'toolbar', 'aria-label': 'Drawing tools' }, DRAW_TOOLS.map(([id, label, tip]) => h('button', {
    type: 'button', class: 'ie-chip ie-dt', 'data-draw': id, 'aria-pressed': String(ie.draw === id), title: tip,
    onclick: () => pickDraw(id), html: `${ICON[id]}<span>${label}</span>`,
  })));
  const colorIn = h('input', { type: 'color', id: 'ie-color', value: isText ? (o?.color || s.textColor) : (o?.color || s.color), 'aria-label': 'Colour' });
  colorIn.addEventListener('input', () => {
    if (isText) s.textColor = colorIn.value; else s.color = colorIn.value;
    updateSelected({ color: colorIn.value });
  });
  colorIn.addEventListener('change', () => { if (selected()) commit(); });
  const kids = [section('', tools)];
  const swatches = h('div', { class: 'ie-swatches' }, ['#ffffff', '#111111', '#ff3b30', '#ff9500', '#ffcc00', '#34c759', '#0a84ff', '#af52de'].map((c) => h('button', {
    type: 'button', class: 'ie-swatch', style: `background:${c}`, title: c, 'aria-label': `Colour ${c}`,
    onclick: () => { colorIn.value = c; colorIn.dispatchEvent(new Event('input')); if (selected()) commit(); },
  })));
  kids.push(section('Colour', h('div', { class: 'ie-row' }, h('label', { class: 'pe-color' }, colorIn), swatches)));
  if (isText) {
    const ta = h('textarea', { id: 'ie-text', class: 'ie-textarea', rows: 2, placeholder: 'Type your text', 'aria-label': 'Text' });
    ta.value = o?.text ?? s.text;
    ta.addEventListener('input', () => { s.text = ta.value || 'Your text'; updateSelected({ text: ta.value }); });
    ta.addEventListener('change', () => { if (selected()) commit(); });
    const font = h('select', { id: 'ie-font', class: 'pe-select', 'aria-label': 'Font' }, Object.entries(T.IMG_FONTS).map(([k, f]) => h('option', { value: k }, f.label)));
    font.value = o?.font || s.font;
    font.addEventListener('change', () => { s.font = font.value; updateSelected({ font: font.value }, true); });
    const toggle = (id, label, key) => h('button', {
      type: 'button', class: 'btn sm ie-toggle', id, 'aria-pressed': String(o ? !!o[key] : s[key]),
      onclick: (e) => { const v = e.currentTarget.getAttribute('aria-pressed') !== 'true'; e.currentTarget.setAttribute('aria-pressed', String(v)); s[key] = v; updateSelected({ [key]: v }, true); },
    }, label);
    const sizePct = o ? Math.round(o.size / full().h * 1000) / 10 : s.textSize;
    kids.push(section('Text', ta,
      h('div', { class: 'ie-row' }, font, toggle('ie-bold', 'Bold', 'bold'), toggle('ie-shadow', 'Shadow', 'shadow')),
      slider({ id: 'ie-text-size', label: 'Size', min: 1, max: 40, step: 0.5, value: clamp(sizePct, 1, 40), fmt: (v) => `${v}%`, onInput: (v) => { s.textSize = v; if (!updateSelected({ size: pxText(v) })) return; } })));
  } else if (!o || o.type !== 'text') {
    const wv = o ? clamp(Math.round(o.width / ie.big * 1000), 1, 40) : s.width;
    kids.push(section('', slider({ id: 'ie-width', label: 'Thickness', min: 1, max: 40, value: wv, onInput: (v) => { s.width = v; updateSelected({ width: pxWidth(v) }); } })));
    if (ie.draw === 'box' || o?.type === 'box') {
      kids.push(h('div', { class: 'ie-row' }, h('button', {
        type: 'button', class: 'btn sm ie-toggle', id: 'ie-fill', 'aria-pressed': String(o ? !!o.fill : s.fill),
        onclick: (e) => { const v = e.currentTarget.getAttribute('aria-pressed') !== 'true'; e.currentTarget.setAttribute('aria-pressed', String(v)); s.fill = v; updateSelected({ fill: v }, true); },
      }, 'Filled box')));
    }
  }
  kids.push(section('Stickers', h('div', { class: 'ie-stickers', id: 'ie-stickers' }, STICKERS.map((e) => h('button', {
    type: 'button', class: 'ie-sticker', title: 'Add this sticker', 'aria-label': `Add sticker ${e}`, onclick: () => addSticker(e),
  }, e)))));
  if (o) kids.push(h('div', { class: 'ie-row' }, btn('ie-delete', 'Delete', 'trash', deleteSelected, { title: 'Delete (Del)' })));
  return kids;
}

function pickDraw(id) {
  ie.draw = id;
  ui.wrap.dataset.draw = id;
  if (id !== 'select') ie.sel = null;
  renderPanel();
  overlays();
  const tip = DRAW_TOOLS.find((t) => t[0] === id)?.[2];
  hint(tip || '', 2500);
}

function addSticker(e) {
  const V = T.cropRect(ie.src, ie.st);
  const o = { id: uid(), type: 'text', x: V.x + V.w / 2, y: V.y + V.h / 2, text: e, size: Math.round(Math.min(V.w, V.h) * 0.18), color: '#000000', font: 'sans', bold: false, shadow: false };
  ie.st.objs.push(o);
  ie.draw = 'select';
  ui.wrap.dataset.draw = 'select';
  ie.sel = o.id;
  commit();
  renderPanel();
  hint('Sticker added. Drag it into place.', 2500);
}

function deleteSelected() {
  if (!ie.sel) return;
  ie.st.objs = ie.st.objs.filter((o) => o.id !== ie.sel);
  ie.sel = null;
  commit();
  renderPanel();
}

// Blur and pixelate.

function blurPanel() {
  const s = ie.style;
  const o = selected();
  const mode = o ? o.type : s.patch === 'pixel' ? 'pixel' : 'blur';
  const level = o ? clamp(Math.round(o.amount / ie.big * 2000), 1, 100) : s.patchLevel;
  return [
    section('Hide part of the picture',
      h('p', { class: 'ie-note' }, 'Drag over faces, number plates, addresses or anything private. The hidden part cannot be recovered from the saved picture.'),
      chips([['blur', 'Blur'], ['pixel', 'Pixelate']], mode, (id) => { s.patch = id; if (o) updateSelected({ type: id }, true); renderPanel(); }, 'ie-patch-mode'),
      slider({ id: 'ie-patch-amount', label: 'Strength', min: 1, max: 100, value: level, onInput: (v) => { s.patchLevel = v; updateSelected({ amount: patchAmount(v) }); } })),
    o && h('div', { class: 'ie-row' }, btn('ie-delete', 'Remove', 'trash', deleteSelected)),
  ];
}
const patchAmount = (v) => Math.max(2, v / 2000 * ie.big);

// Resize.

function resizePanel() {
  const rect = T.cropRect(ie.src, ie.st);
  const out = T.outSize(ie.src, ie.st);
  const ratio = rect.w / rect.h;
  const lock = h('input', { type: 'checkbox', id: 'ie-lock', checked: ie.lockOff ? null : true });
  const wIn = h('input', { type: 'number', id: 'ie-w', min: 1, max: T.MAX_SIDE, value: out.w, 'aria-label': 'Width in pixels' });
  const hIn = h('input', { type: 'number', id: 'ie-h', min: 1, max: T.MAX_SIDE, value: out.h, 'aria-label': 'Height in pixels' });
  const apply = (from) => {
    let w = Math.round(+wIn.value), hh = Math.round(+hIn.value);
    if (lock.checked) { if (from === 'w') { hh = Math.max(1, Math.round(w / ratio)); hIn.value = hh; } else { w = Math.max(1, Math.round(hh * ratio)); wIn.value = w; } }
    if (!(w > 0 && hh > 0)) return;
    w = Math.min(w, T.MAX_SIDE); hh = Math.min(hh, T.MAX_SIDE);
    ie.st.resize = Math.round(rect.w) === w && Math.round(rect.h) === hh ? null : { w, h: hh };
    commit();
    note.textContent = sizeNote();
  };
  wIn.addEventListener('change', () => apply('w'));
  hIn.addEventListener('change', () => apply('h'));
  lock.addEventListener('change', () => { ie.lockOff = !lock.checked; });
  const sizeNote = () => { const o = T.outSize(ie.src, ie.st); return `Saved at ${o.w} × ${o.h} px. The picture is ${Math.round(rect.w)} × ${Math.round(rect.h)} px after cropping.`; };
  const note = h('p', { class: 'ie-note', id: 'ie-size-note' }, sizeNote());
  const pct = (p) => h('button', {
    type: 'button', class: 'ie-chip', onclick: () => {
      wIn.value = Math.max(1, Math.round(rect.w * p / 100)); hIn.value = Math.max(1, Math.round(rect.h * p / 100));
      ie.st.resize = p === 100 ? null : { w: +wIn.value, h: +hIn.value };
      commit(); note.textContent = sizeNote();
    },
  }, `${p}%`);
  return [
    section('Size in pixels',
      h('div', { class: 'ie-wh' },
        h('label', { class: 'pe-num-in' }, 'W', wIn),
        h('span', { class: 'ie-x' }, '×'),
        h('label', { class: 'pe-num-in' }, 'H', hIn)),
      h('label', { class: 'ie-check' }, lock, h('span', {}, 'Keep the shape'))),
    section('Quick sizes', h('div', { class: 'ie-chips' }, [25, 50, 75, 100].map(pct))),
    note,
  ];
}

// ---------------------------------------------------------------- editor: pointer

function toPic(e) {
  const r = ui.box.getBoundingClientRect();
  const { V, fit } = ui.view;
  return { x: V.x + (e.clientX - r.left) / fit, y: V.y + (e.clientY - r.top) / fit };
}

function drag(e, onMove, onUp) {
  e.preventDefault();
  const el = ui.layer;
  el.setPointerCapture(e.pointerId);
  const start = toPic(e);
  const mv = (ev) => onMove(toPic(ev), start, ev);
  const up = (ev) => {
    el.removeEventListener('pointermove', mv);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', up);
    onUp?.(toPic(ev), start);
  };
  el.addEventListener('pointermove', mv);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
}

function hitTest(p, patches) {
  const tol = 6 / ui.view.fit;
  for (let i = ie.st.objs.length - 1; i >= 0; i--) {
    const o = ie.st.objs[i];
    if (T.isPatch(o) !== patches) continue;
    const b = T.objBox(o);
    if (p.x >= b.x - tol && p.x <= b.x + b.w + tol && p.y >= b.y - tol && p.y <= b.y + b.h + tol) return o;
  }
  return null;
}

function onDown(e) {
  if (e.button !== 0 || ie.compare) return;
  const p = toPic(e);
  const t = e.target;
  if (ie.tab === 'crop') {
    const hnd = t.dataset.h || (t === ui.crop ? 'move' : null);
    if (hnd) cropDrag(e, hnd);
    return;
  }
  if (ie.tab !== 'draw' && ie.tab !== 'blur') return;
  const patches = ie.tab === 'blur';
  if (t.classList.contains('ie-handle')) { resizeDrag(e); return; }
  const tool = patches ? 'patch' : ie.draw;
  if (t === ui.sel && (tool === 'select' || tool === 'patch' || (tool === 'text' && selected()?.type === 'text'))) { moveDrag(e); return; }
  const hit = hitTest(p, patches);
  if (tool === 'select' || (tool === 'patch' && hit) || (tool === 'text' && hit?.type === 'text')) {
    const before = ie.sel;
    ie.sel = hit?.id || null;
    if (before !== ie.sel) renderPanel();
    overlays();
    if (hit) moveDrag(e);
    return;
  }
  if (tool === 'text') {
    e.preventDefault(); // keep the focus in the text box below
    const s = ie.style;
    const o = { id: uid(), type: 'text', x: p.x, y: p.y, text: s.text || 'Your text', size: pxText(s.textSize), color: s.textColor, font: s.font, bold: s.bold, shadow: s.shadow };
    ie.st.objs.push(o);
    ie.sel = o.id;
    commit();
    renderPanel();
    const ta = $('ie-text');
    ta?.focus();
    ta?.select();
    hint('Type to change the text. Drag it to move.', 3000);
    return;
  }
  // Draw a new shape or patch.
  const s = ie.style;
  let o;
  if (tool === 'patch') o = { id: uid(), type: s.patch, x: p.x, y: p.y, w: 0, h: 0, amount: patchAmount(s.patchLevel) };
  else if (tool === 'pen') o = { id: uid(), type: 'pen', pts: [[p.x, p.y]], color: s.color, width: pxWidth(s.width) };
  else if (tool === 'box') o = { id: uid(), type: 'box', x: p.x, y: p.y, w: 0, h: 0, color: s.color, width: pxWidth(s.width), fill: s.fill };
  else o = { id: uid(), type: tool, x1: p.x, y1: p.y, x2: p.x, y2: p.y, color: s.color, width: pxWidth(s.width) };
  ie.st.objs.push(o);
  ie.sel = null;
  overlays();
  drag(e, (q, a, ev) => {
    if (o.type === 'pen') o.pts.push([q.x, q.y]);
    else if (o.type === 'line' || o.type === 'arrow') {
      let { x, y } = q;
      if (ev.shiftKey) { const ang = Math.round(Math.atan2(y - a.y, x - a.x) / (Math.PI / 4)) * (Math.PI / 4); const d = Math.hypot(x - a.x, y - a.y); x = a.x + d * Math.cos(ang); y = a.y + d * Math.sin(ang); }
      o.x2 = x; o.y2 = y;
    } else {
      const b = full();
      const qx = clamp(q.x, 0, b.w), qy = clamp(q.y, 0, b.h);
      Object.assign(o, { x: Math.min(a.x, qx), y: Math.min(a.y, qy), w: Math.abs(qx - a.x), h: Math.abs(qy - a.y) });
    }
    schedule();
  }, () => {
    const tiny = 4 / ui.view.fit;
    const b = T.objBox(o);
    if (o.type !== 'pen' && b.w < tiny && b.h < tiny) { ie.st.objs = ie.st.objs.filter((x) => x !== o); draw(); return; }
    if (patches) { ie.sel = o.id; renderPanel(); }
    commit();
  });
}

function onDouble(e) {
  if (ie.tab !== 'draw') return;
  const hit = hitTest(toPic(e), false);
  if (hit?.type === 'text') {
    ie.sel = hit.id;
    renderPanel();
    overlays();
    const ta = $('ie-text');
    ta?.focus(); ta?.select();
  }
}

function moveDrag(e) {
  const o = selected();
  if (!o) return;
  const orig = clone(o);
  let moved = false;
  drag(e, (q, a) => {
    moved = true;
    Object.assign(o, T.moveObj(orig, q.x - a.x, q.y - a.y));
    schedule();
  }, () => { if (moved) commit(); });
}

function resizeDrag(e) {
  const o = selected();
  if (!o) return;
  const orig = clone(o);
  const box = T.objBox(orig);
  drag(e, (q) => {
    const sx = Math.max(0.05, (q.x - box.x) / box.w), sy = Math.max(0.05, (q.y - box.y) / box.h);
    Object.assign(o, T.scaleObj(orig, box, sx, o.type === 'text' ? sx : sy));
    schedule();
  }, () => commit());
}

function cropDrag(e, hnd) {
  const b = full();
  const r0 = { ...T.cropRect(ie.src, ie.st) };
  const ratio = ratioValue();
  const min = Math.min(24 / ui.view.fit, b.w, b.h);
  drag(e, (q, a) => {
    const dx = q.x - a.x, dy = q.y - a.y;
    let r;
    if (hnd === 'move') {
      r = { ...r0, x: clamp(r0.x + dx, 0, b.w - r0.w), y: clamp(r0.y + dy, 0, b.h - r0.h) };
    } else if (!ratio) {
      let L = r0.x, R = r0.x + r0.w, Tp = r0.y, B = r0.y + r0.h;
      if (hnd.includes('w')) L = clamp(L + dx, 0, R - min);
      if (hnd.includes('e')) R = clamp(R + dx, L + min, b.w);
      if (hnd.includes('n')) Tp = clamp(Tp + dy, 0, B - min);
      if (hnd.includes('s')) B = clamp(B + dy, Tp + min, b.h);
      r = { x: L, y: Tp, w: R - L, h: B - Tp };
    } else {
      r = ratioDrag(r0, hnd, dx, dy, ratio, b, min);
    }
    setCrop(r);
    schedule();
  }, () => commit());
}

/** Crop with a fixed shape: corners keep the opposite corner still, edges keep the middle. */
function ratioDrag(r0, hnd, dx, dy, ratio, b, min) {
  const hx = hnd.includes('e') ? 1 : hnd.includes('w') ? -1 : 0;
  const hy = hnd.includes('s') ? 1 : hnd.includes('n') ? -1 : 0;
  let w;
  if (hx && hy) {
    w = Math.max(r0.w + hx * dx, (r0.h + hy * dy) * ratio);
    const ax = hx > 0 ? r0.x : r0.x + r0.w, ay = hy > 0 ? r0.y : r0.y + r0.h;
    const maxW = Math.min(hx > 0 ? b.w - ax : ax, (hy > 0 ? b.h - ay : ay) * ratio);
    w = clamp(w, min, maxW);
    const hh = w / ratio;
    return { x: hx > 0 ? ax : ax - w, y: hy > 0 ? ay : ay - hh, w, h: hh };
  }
  if (hx) {
    const ax = hx > 0 ? r0.x : r0.x + r0.w, cy = r0.y + r0.h / 2;
    const maxW = Math.min(hx > 0 ? b.w - ax : ax, 2 * Math.min(cy, b.h - cy) * ratio);
    w = clamp(r0.w + hx * dx, min, maxW);
    const hh = w / ratio;
    return { x: hx > 0 ? ax : ax - w, y: cy - hh / 2, w, h: hh };
  }
  const ay = hy > 0 ? r0.y : r0.y + r0.h, cx = r0.x + r0.w / 2;
  const maxH = Math.min(hy > 0 ? b.h - ay : ay, 2 * Math.min(cx, b.w - cx) / ratio);
  const hh = clamp(r0.h + hy * dy, min, maxH);
  w = hh * ratio;
  return { x: cx - w / 2, y: hy > 0 ? ay : ay - hh, w, h: hh };
}

// ---------------------------------------------------------------- editor: keyboard

document.addEventListener('keydown', (e) => {
  if (!here() || document.querySelector('dialog[open]')) return;
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  if (mod && k === 'z') { if (typing(e.target)) return; e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
  if (mod && k === 'y') { if (typing(e.target)) return; e.preventDefault(); redo(); return; }
  if (typing(e.target) || mod || e.altKey) return;
  if ((e.key === 'Delete' || e.key === 'Backspace') && ie.sel) { e.preventDefault(); deleteSelected(); return; }
  if (e.key === 'Escape' && ie.sel) { ie.sel = null; renderPanel(); overlays(); return; }
  if (e.key.startsWith('Arrow') && ie.sel) {
    const o = selected();
    const step = (e.shiftKey ? 10 : 1) / ui.view.fit;
    const [dx, dy] = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    e.preventDefault();
    Object.assign(o, T.moveObj(o, dx, dy));
    commit();
  }
});

// ---------------------------------------------------------------- editor: download

function openExport() {
  const startType = T.FORMATS[ie.img.type] ? ie.img.type : 'image/jpeg';
  let type = startType, quality = 0.9, blob = null, token = 0;
  const finalCanvas = T.renderFinal(ie.src, ie.st);
  const dlg = h('dialog', { class: 'dialog ie-dlg', 'aria-label': 'Download picture' });
  const est = h('p', { class: 'ie-est', id: 'ie-est', role: 'status' }, 'Working out the size…');
  const qWrap = h('div', {});
  const save = h('button', { type: 'button', class: 'btn accent', id: 'ie-save', html: `${ICON.download}<span>Download</span>` });
  const measure = async () => {
    const my = ++token;
    est.textContent = 'Working out the size…';
    save.disabled = true;
    try {
      const b = await T.encode(finalCanvas, type, quality);
      if (my !== token) return;
      blob = b;
      const swapped = b.type !== type ? ` This browser cannot make ${T.FORMATS[type].label}, so it will be ${T.FORMATS[b.type]?.label || 'PNG'}.` : '';
      est.textContent = `${formatBytes(b.size)} · ${finalCanvas.width} × ${finalCanvas.height} px.${swapped}`;
      save.disabled = false;
    } catch (err) { if (my === token) est.textContent = err.message; }
  };
  let timer = 0;
  const remeasure = () => { clearTimeout(timer); timer = setTimeout(measure, 180); };
  const renderQuality = () => {
    qWrap.replaceChildren(T.FORMATS[type].lossy ? slider({
      id: 'ie-quality', label: 'Quality', min: 10, max: 100, value: Math.round(quality * 100), fmt: (v) => `${v}%`,
      onInput: (v) => { quality = v / 100; remeasure(); }, onCommit: () => {},
    }) : h('p', { class: 'ie-note' }, 'PNG keeps every pixel exactly. It is best for screenshots and pictures with see-through parts, and larger for photos.'));
  };
  const formats = h('div', { class: 'ie-chips ie-formats', role: 'radiogroup', 'aria-label': 'Format' }, Object.entries(T.FORMATS).map(([t, f]) => h('button', {
    type: 'button', class: 'ie-chip', role: 'radio', id: `ie-fmt-${f.ext}`, 'aria-checked': String(t === type),
    onclick: (ev) => {
      type = t;
      for (const b of formats.children) b.setAttribute('aria-checked', String(b === ev.currentTarget));
      renderQuality();
      measure();
    },
  }, f.label)));
  save.addEventListener('click', async () => {
    if (!blob) return;
    const name = `${T.imageBase(ie.name)}-edited.${T.extFor(blob.type)}`;
    saveFile(blob, name, blob.type);
    ie.dirty = false;
    dlg.close();
    ctx.toast(`Saved ${name}`);
  });
  dlg.append(h('div', { class: 'dialog-body' },
    h('header', { class: 'dialog-head' }, h('h2', {}, 'Download picture'),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onclick: () => dlg.close(), html: ICON.close })),
    h('div', { class: 'ie-sec' }, h('h3', { class: 'ie-sec-title' }, 'Format'), formats),
    qWrap,
    est,
    h('p', { class: 'ie-privacy', html: `${ICON.lock}<span>Hidden photo details (place, time, camera) are removed.</span>` }),
    h('div', { class: 'row-end' },
      h('button', { type: 'button', class: 'btn', onclick: () => dlg.close() }, 'Cancel'),
      save)));
  dlg.addEventListener('close', () => { token++; dlg.remove(); });
  document.body.append(dlg);
  renderQuality();
  dlg.showModal();
  measure();
}

// ---------------------------------------------------------------- compress, resize, convert

const VARIANTS = {
  compress: {
    title: 'Compress image', sub: 'Make photos and pictures smaller for email, forms and websites. Add as many as you like.',
    opts: { format: 'same', mode: 'quality', level: 'medium', targetKB: 200, resize: { kind: 'none', value: 1920 } }, suffix: 'compressed',
  },
  resize: {
    title: 'Resize image', sub: 'Change the size of one picture or many at once, by the longest side or by percent.',
    opts: { format: 'same', mode: 'quality', level: 'high', targetKB: 200, resize: { kind: 'long', value: 1920 } }, suffix: 'resized',
  },
  convert: {
    title: 'Convert image', sub: 'Change pictures to JPG, PNG or WebP. HEIC photos can be opened only where the browser supports them.',
    opts: { format: 'image/jpeg', mode: 'quality', level: 'high', targetKB: 200, resize: { kind: 'none', value: 1920 } }, suffix: '',
  },
};

let cp = null; // the compress page: { root, variant, opts, items, list, ... }

export function renderImageCompress(root, variant = 'compress') {
  const v = VARIANTS[variant] || VARIANTS.compress;
  ctx.setTitle(v.title, { crumb: { label: 'Tools', href: '#/tools' } });
  if (!cp || cp.variant !== variant) {
    for (const it of cp?.items || []) URL.revokeObjectURL(it.thumb);
    cp = { variant, opts: clone(v.opts), items: [], token: 0 };
  }
  cp.root = root;
  const o = cp.opts;
  const select = (id, label, options, value, onChange) => {
    const s = h('select', { id, class: 'pe-select' }, options.map(([val, text]) => h('option', { value: val }, text)));
    s.value = value;
    s.addEventListener('change', () => onChange(s.value));
    return h('label', { class: 'ic-field' }, h('span', {}, label), s);
  };
  const num = (id, label, value, onChange, unit) => {
    const i = h('input', { type: 'number', id, min: 1, value, class: 'ic-num' });
    i.addEventListener('change', () => { if (+i.value > 0) onChange(+i.value); });
    return h('label', { class: 'ic-field' }, h('span', {}, label), h('span', { class: 'ic-unit' }, i, unit && h('small', {}, unit)));
  };
  const opts = h('div', { class: 'ic-opts' });
  const renderOpts = () => {
    const fields = [
      select('ic-format', 'Save as', [['same', 'Same as now'], ['image/jpeg', 'JPG'], ['image/webp', 'WebP'], ['image/png', 'PNG']], o.format, (val) => { o.format = val; changed(); }),
      select('ic-mode', 'Make it', [['quality', 'By quality'], ['target', 'Under a size']], o.mode, (val) => { o.mode = val; renderOpts(); changed(); }),
      o.mode === 'quality'
        ? select('ic-level', 'Quality', [['low', 'Smallest file'], ['medium', 'Balanced'], ['high', 'Best quality']], o.level, (val) => { o.level = val; changed(); })
        : num('ic-target', 'At most', o.targetKB, (val) => { o.targetKB = val; changed(); }, 'KB'),
      select('ic-resize', 'Resize', [['none', 'Keep size'], ['long', 'Longest side'], ['percent', 'Percent']], o.resize.kind, (val) => {
        o.resize = { kind: val, value: val === 'percent' ? 50 : val === 'long' ? 1920 : o.resize.value }; renderOpts(); changed();
      }),
      o.resize.kind !== 'none' && num('ic-resize-value', o.resize.kind === 'percent' ? 'Percent' : 'Longest side', o.resize.value, (val) => { o.resize.value = val; changed(); }, o.resize.kind === 'percent' ? '%' : 'px'),
    ];
    opts.replaceChildren(...fields.filter(Boolean));
    if (o.format === 'image/png' || (o.format === 'same' && cp.items.some((it) => it.type === 'image/png'))) {
      opts.append(h('p', { class: 'ie-note ic-png-note' }, 'PNG keeps every pixel, so quality does not make it smaller. Choose JPG or WebP for a much smaller photo, or resize it.'));
    }
  };
  const list = h('div', { class: 'ic-list', id: 'ic-list' });
  const foot = h('div', { class: 'ic-foot', id: 'ic-foot' });
  const zone = dropZone({ id: 'ic-file', title: 'Drop pictures here', text: 'or choose them, or paste with Ctrl V. JPG, PNG, WebP, GIF, BMP and AVIF.', button: 'Choose pictures', multiple: true, onFiles: addFiles });
  Object.assign(cp, { list, foot, zone, renderOpts });
  renderOpts();
  root.replaceChildren(h('div', { class: 'page-inner ic-page' },
    h('div', { class: 'page-head' }, h('h1', { class: 'page-title' }, v.title)),
    h('p', { class: 'page-sub' }, v.sub),
    h('div', { class: 'ic-card' }, opts, zone, list, foot),
    h('p', { class: 'tools-trust', html: `${ICON.lock}<span>Nothing is uploaded. Hidden photo details (place, time, camera) are removed from the new copies.</span>` })));
  renderList();
}

function changed() {
  cp.renderOpts?.();
  for (const it of cp.items) { it.out = null; it.error = null; }
  renderList();
  processAll();
}

function addFiles(files) {
  const imgs = files.filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(f.name));
  if (!imgs.length) { ctx.toast('Those files are not pictures.'); return; }
  for (const f of imgs) {
    if (cp.items.length >= 200) { ctx.toast('Up to 200 pictures at a time.'); break; }
    cp.items.push({ id: uid(), file: f, name: f.name, type: f.type, size: f.size, thumb: URL.createObjectURL(f), out: null, error: null });
  }
  cp.renderOpts?.();
  renderList();
  processAll();
}

async function processAll() {
  const my = ++cp.token;
  for (const it of cp.items) {
    if (my !== cp.token) return;
    if (it.out || it.error) continue;
    it.busy = true;
    renderRow(it);
    try {
      const img = await T.loadImage(it.file);
      it.w = img.w; it.h = img.h;
      const res = await T.shrinkImage(img, cp.opts);
      if (my !== cp.token) return;
      const sameType = cp.opts.format === 'same' || cp.opts.format === it.type;
      const noResize = cp.opts.resize.kind === 'none' || (res.w === img.w && res.h === img.h);
      if (sameType && noResize && res.blob.size >= it.size && !img.scaled) it.out = { blob: it.file, w: img.w, h: img.h, kept: true };
      else it.out = res;
    } catch (e) {
      if (my !== cp.token) return;
      it.error = T.isImageError(e) ? e.message : 'This picture could not be read.';
    }
    it.busy = false;
    renderRow(it);
    renderFoot();
    await new Promise((r) => setTimeout(r, 0));
  }
}

function outName(it) {
  const suffix = VARIANTS[cp.variant].suffix;
  const type = it.out.kept ? it.type : it.out.blob.type;
  return `${T.imageBase(it.name)}${suffix ? `-${suffix}` : ''}.${it.out.kept ? (it.name.split('.').pop() || T.extFor(type)) : T.extFor(type)}`;
}

function renderList() {
  if (!cp?.list) return;
  cp.list.replaceChildren(...cp.items.map((it) => {
    it.row = h('div', { class: 'ic-row', 'data-id': it.id });
    renderRow(it);
    return it.row;
  }));
  cp.zone.classList.toggle('compact', cp.items.length > 0);
  renderFoot();
}

function renderRow(it) {
  if (!it.row) return;
  const remove = h('button', {
    type: 'button', class: 'icon-btn ic-remove', 'aria-label': `Remove ${it.name}`, title: 'Remove', html: ICON.close,
    onclick: () => { URL.revokeObjectURL(it.thumb); cp.items = cp.items.filter((x) => x !== it); renderList(); },
  });
  let status;
  if (it.error) status = h('span', { class: 'ic-error' }, it.error);
  else if (!it.out) status = h('span', { class: 'ic-busy' }, h('span', { class: 'pe-spin' }), it.busy ? 'Working…' : 'Waiting…');
  else {
    const n = it.out.blob.size;
    const pct = Math.round((1 - n / it.size) * 100);
    status = h('span', { class: 'ic-sizes' },
      h('span', { class: 'ic-old' }, formatBytes(it.size)), ' → ', h('strong', { class: 'ic-new' }, formatBytes(n)),
      it.out.kept ? h('span', { class: 'ic-badge same' }, 'Already small') : pct > 0 ? h('span', { class: 'ic-badge' }, `−${pct}%`) : h('span', { class: 'ic-badge up' }, `+${-pct}%`),
      it.out.missed ? h('span', { class: 'ic-warn' }, ' Could not get under the size') : null);
  }
  const dims = it.out && (it.out.w !== it.w || it.out.h !== it.h) ? `${it.w} × ${it.h} → ${it.out.w} × ${it.out.h} px` : it.w ? `${it.w} × ${it.h} px` : '';
  it.row.replaceChildren(
    h('img', { class: 'ic-thumb', src: it.thumb, alt: '', loading: 'lazy' }),
    h('div', { class: 'ic-info' }, h('strong', { class: 'ic-name', title: it.name }, it.name), h('span', { class: 'ic-dims' }, dims), status),
    it.out ? h('button', { type: 'button', class: 'btn sm ic-dl', 'aria-label': `Download ${it.name}`, onclick: () => saveFile(it.out.blob, outName(it), it.out.blob.type), html: `${ICON.download}<span>Download</span>` }) : h('span'),
    remove);
}

function renderFoot() {
  if (!cp?.foot) return;
  const done = cp.items.filter((it) => it.out);
  if (!cp.items.length) { cp.foot.replaceChildren(); return; }
  const before = done.reduce((s, it) => s + it.size, 0), after = done.reduce((s, it) => s + it.out.blob.size, 0);
  const saved = before - after;
  cp.foot.replaceChildren(
    h('span', { class: 'ic-total', id: 'ic-total' }, done.length
      ? `${done.length} of ${cp.items.length} ready · ${formatBytes(before)} → ${formatBytes(after)}${saved > 0 ? ` · saved ${Math.round(saved / before * 100)}%` : ''}`
      : 'Working…'),
    h('span', { class: 'ic-foot-btns' },
      h('button', { type: 'button', class: 'btn sm', id: 'ic-clear', onclick: () => { for (const it of cp.items) URL.revokeObjectURL(it.thumb); cp.items = []; cp.token++; renderList(); } }, 'Clear'),
      cp.items.length > 1 && h('button', {
        type: 'button', class: 'btn accent', id: 'ic-zip', disabled: done.length !== cp.items.length || null,
        onclick: downloadZip, html: `${ICON.download}<span>Download all (.zip)</span>`,
      })));
}

async function downloadZip() {
  const used = new Map();
  const files = [];
  for (const it of cp.items) {
    if (!it.out) continue;
    let name = outName(it);
    const n = used.get(name) || 0;
    used.set(name, n + 1);
    if (n) name = name.replace(/(\.[^.]+)$/, ` (${n + 1})$1`);
    files.push({ name, bytes: new Uint8Array(await it.out.blob.arrayBuffer()) });
  }
  const label = { compress: 'compressed', resize: 'resized', convert: 'converted' }[cp.variant];
  saveFile(T.makeZip(files), `pictures-${label}.zip`, 'application/zip');
}

/** For tests: the editor's state. */
export const _image = { get ie() { return ie; }, get cp() { return cp; } };
