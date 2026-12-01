/**
 * Picture tools that run in the browser: open a picture, turn, crop, adjust, add things on top,
 * and save it again as JPG, PNG or WebP. Nothing is uploaded and no library is needed: a canvas
 * does the work. Saving through a canvas also drops the hidden details a camera stores in a
 * photo (EXIF: place, time, camera).
 *
 * The editor keeps an edit list instead of changing pixels, so every step can be undone:
 *   m        a 2x2 matrix [a, b, c, d] for quarter turns and flips (canvas order)
 *   angle    a small turn to straighten the picture, in degrees; the picture is enlarged to fill
 *   crop     {x, y, w, h} in the turned picture, or null for all of it
 *   adj      exposure, brightness, contrast, saturation, warmth, hue, sharpen, blur, vignette
 *   filter   a look (bw, sepia, vivid...) and its strength
 *   objs     text, pen strokes, lines, arrows, boxes, and blur or pixel patches
 *   resize   {w, h} of the saved picture, or null for the crop size
 * Positions are in pixels of the turned picture (before the crop).
 */

export const MAX_IMAGE_BYTES = 80 * 1024 * 1024;
export const MAX_PIXELS = 40_000_000;
export const IMAGE_TYPES = 'image/jpeg,image/png,image/webp,image/gif,image/bmp,image/avif,.jpg,.jpeg,.png,.webp,.gif,.bmp,.avif';

export const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });

class ImageError extends Error {}

/** Decode a picture file into a canvas, the right way up (phones store a turn flag in the file). */
export async function loadImage(file) {
  if (!file) throw new ImageError('No picture was chosen.');
  if (file.size > MAX_IMAGE_BYTES) throw new ImageError(`This picture is larger than ${MAX_IMAGE_BYTES / 1024 / 1024} MB.`);
  const heic = /\.(heic|heif)$/i.test(file.name || '') || /hei[cf]/i.test(file.type || '');
  let src = null;
  try { src = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { src = await viaImg(file).catch(() => null); }
  if (!src || !src.width) {
    throw new ImageError(heic
      ? 'This browser cannot open HEIC photos. On an iPhone, choose "Most Compatible" in Camera settings, or send the photo as JPG.'
      : 'This picture could not be opened. Try a JPG, PNG or WebP file.');
  }
  let w = src.width, h = src.height, scaled = false;
  if (w * h > MAX_PIXELS) { const k = Math.sqrt(MAX_PIXELS / (w * h)); w = Math.floor(w * k); h = Math.floor(h * k); scaled = true; }
  const c = canvas(w, h);
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, w, h);
  src.close?.();
  return { canvas: c, w, h, scaled, type: file.type || '', name: file.name || 'picture', size: file.size };
}

function viaImg(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode')); };
    img.src = url;
  });
}

export const isImageError = (e) => e instanceof ImageError;

// ---------------------------------------------------------------- turning

export const IDENTITY = [1, 0, 0, 1];
export const TURN_RIGHT = [0, 1, -1, 0];
export const TURN_LEFT = [0, -1, 1, 0];
export const FLIP_H = [-1, 0, 0, 1];
export const FLIP_V = [1, 0, 0, -1];

/** T after M, both in canvas order [a, b, c, d] (x' = a x + c y, y' = b x + d y). */
export function mulM(t, m) {
  return [t[0] * m[0] + t[2] * m[1], t[1] * m[0] + t[3] * m[1], t[0] * m[2] + t[2] * m[3], t[1] * m[2] + t[3] * m[3]];
}

/** Size of the picture after its quarter turns. */
export function baseSize(src, m) {
  return m[0] === 0 ? { w: src.height, h: src.width } : { w: src.width, h: src.height };
}

/** How much a picture turned by `deg` must grow to leave no empty corners. */
export function fillScale(w, h, deg) {
  const t = Math.abs(deg) * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
  return Math.max((w * c + h * s) / w, (w * s + h * c) / h);
}

/** Where a point of a w x h picture lands after the turn or flip T. */
export function mapPoint(t, w, h, x, y) {
  const cx = x - w / 2, cy = y - h / 2;
  const nx = t[0] * cx + t[2] * cy, ny = t[1] * cx + t[3] * cy;
  const nw = t[0] === 0 ? h : w, nh = t[0] === 0 ? w : h;
  return [nx + nw / 2, ny + nh / 2];
}

export function mapRect(t, w, h, r) {
  const [x1, y1] = mapPoint(t, w, h, r.x, r.y);
  const [x2, y2] = mapPoint(t, w, h, r.x + r.w, r.y + r.h);
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
}

/** Move every object (and the crop) along with a quarter turn or flip of the picture. */
export function mapObject(t, w, h, o) {
  const p = (x, y) => mapPoint(t, w, h, x, y);
  if (o.type === 'text') { const [x, y] = p(o.x, o.y); return { ...o, x, y }; }
  if (o.type === 'line' || o.type === 'arrow') { const [x1, y1] = p(o.x1, o.y1); const [x2, y2] = p(o.x2, o.y2); return { ...o, x1, y1, x2, y2 }; }
  if (o.type === 'pen') return { ...o, pts: o.pts.map(([x, y]) => p(x, y)) };
  return { ...o, ...mapRect(t, w, h, o) };
}

// ---------------------------------------------------------------- colour

// A colour matrix: three rows [r, g, b, offset], applied to values from 0 to 1.
const I3 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
const LR = 0.2126, LG = 0.7152, LB = 0.0722;

/** A after B: B is applied first. */
function mul(a, b) {
  const o = new Array(12);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 4; j++) {
      let s = 0;
      for (let k = 0; k < 3; k++) s += a[i * 4 + k] * b[k * 4 + j];
      o[i * 4 + j] = s + (j === 3 ? a[i * 4 + 3] : 0);
    }
  }
  return o;
}
const chain = (...ms) => ms.reduce((acc, m) => mul(m, acc), I3); // applied left to right
const scaleM = (k) => [k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0];
const offsetM = (r, g, b) => [1, 0, 0, r, 0, 1, 0, g, 0, 0, 1, b];
const contrastM = (f) => [f, 0, 0, 0.5 * (1 - f), 0, f, 0, 0.5 * (1 - f), 0, 0, f, 0.5 * (1 - f)];
function satM(s) {
  const r = LR * (1 - s), g = LG * (1 - s), b = LB * (1 - s);
  return [r + s, g, b, 0, r, g + s, b, 0, r, g, b + s, 0];
}
function hueM(deg) {
  const t = deg * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
  return [
    0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928, 0,
    0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.140, 0.072 - c * 0.072 - s * 0.283, 0,
    0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072, 0,
  ];
}
const SEPIA = [0.393, 0.769, 0.189, 0, 0.349, 0.686, 0.168, 0, 0.272, 0.534, 0.131, 0];
const mix = (m, t) => m.map((v, i) => I3[i] + (v - I3[i]) * t);

/** The looks, in the order they are shown. */
export const FILTERS = [
  ['none', 'Original', I3],
  ['vivid', 'Vivid', chain(satM(1.45), contrastM(1.12))],
  ['warm', 'Warm', chain(satM(1.1), offsetM(0.07, 0.02, -0.06))],
  ['cool', 'Cool', chain(satM(0.95), offsetM(-0.05, 0.005, 0.08))],
  ['bw', 'B&W', chain(satM(0), contrastM(1.1))],
  ['noir', 'Noir', chain(satM(0), contrastM(1.45), offsetM(-0.03, -0.03, -0.03))],
  ['sepia', 'Sepia', SEPIA],
  ['vintage', 'Vintage', chain(mix(SEPIA, 0.45), contrastM(0.85), offsetM(0.05, 0.02, -0.03))],
  ['fade', 'Fade', chain(satM(0.75), contrastM(0.8), offsetM(0.04, 0.04, 0.04))],
  ['dramatic', 'Dramatic', chain(scaleM(0.95), satM(0.85), contrastM(1.35))],
];
const FILTER_MAP = Object.fromEntries(FILTERS.map(([id, , m]) => [id, m]));

export const ADJUSTMENTS = [
  ['exposure', 'Exposure', -100, 100],
  ['brightness', 'Brightness', -100, 100],
  ['contrast', 'Contrast', -100, 100],
  ['saturation', 'Saturation', -100, 100],
  ['warmth', 'Warmth', -100, 100],
  ['hue', 'Hue', -180, 180],
  ['sharpen', 'Sharpen', 0, 100],
  ['blur', 'Blur', 0, 100],
  ['vignette', 'Vignette', 0, 100],
];
export const NO_ADJ = Object.fromEntries(ADJUSTMENTS.map(([k]) => [k, 0]));

export function colorMatrix(st) {
  const a = { ...NO_ADJ, ...st.adj };
  const w = a.warmth / 100;
  const user = chain(
    scaleM(2 ** (a.exposure / 100)),
    offsetM(a.brightness / 100 * 0.3, a.brightness / 100 * 0.3, a.brightness / 100 * 0.3),
    contrastM(1 + a.contrast / 100 * (a.contrast > 0 ? 1 : 0.9)),
    satM(1 + a.saturation / 100),
    offsetM(w * 0.09, w * 0.015, -w * 0.09),
    hueM(a.hue),
  );
  return mul(mix(FILTER_MAP[st.filter] || I3, (st.strength ?? 100) / 100), user);
}
const isIdentity = (m) => m.every((v, i) => Math.abs(v - I3[i]) < 1e-6);

function applyMatrix(d, m) {
  const [a0, a1, a2, a3, b0, b1, b2, b3, c0, c1, c2, c3] = m;
  const o0 = a3 * 255, o1 = b3 * 255, o2 = c3 * 255;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    d[i] = a0 * r + a1 * g + a2 * b + o0;
    d[i + 1] = b0 * r + b1 * g + b2 * b + o1;
    d[i + 2] = c0 * r + c1 * g + c2 * b + o2;
  }
}

// ---------------------------------------------------------------- blur and sharpen

function boxPass(src, dst, w, h, r, horizontal) {
  const len = horizontal ? w : h, lines = horizontal ? h : w;
  const step = horizontal ? 4 : w * 4, lineStep = horizontal ? w * 4 : 4;
  const k = 1 / (2 * r + 1);
  for (let l = 0; l < lines; l++) {
    const base = l * lineStep;
    for (let c = 0; c < 4; c++) {
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += src[base + Math.min(len - 1, Math.max(0, i)) * step + c];
      for (let i = 0; i < len; i++) {
        dst[base + i * step + c] = sum * k;
        sum += src[base + Math.min(len - 1, i + r + 1) * step + c] - src[base + Math.max(0, i - r) * step + c];
      }
    }
  }
}

/** Blur pixels in place (three box blurs are close to a Gaussian blur). Edges do not fade. */
export function blurData(img, radius) {
  const r = Math.round(radius);
  if (r < 1) return;
  const { width: w, height: h, data } = img;
  const tmp = new Uint8ClampedArray(data.length);
  for (let n = 0; n < 3; n++) { boxPass(data, tmp, w, h, r, true); boxPass(tmp, data, w, h, r, false); }
}

function sharpenData(img, amount, radius) {
  const soft = new ImageData(new Uint8ClampedArray(img.data), img.width, img.height);
  blurData(soft, radius);
  const d = img.data, s = soft.data, k = amount * 1.6;
  for (let i = 0; i < d.length; i += 4) {
    d[i] += (d[i] - s[i]) * k;
    d[i + 1] += (d[i + 1] - s[i + 1]) * k;
    d[i + 2] += (d[i + 2] - s[i + 2]) * k;
  }
}

function blurPatch(g, x, y, w, h, radius) {
  const r = Math.max(1, Math.round(radius));
  const W = g.canvas.width, H = g.canvas.height;
  const x0 = Math.max(0, Math.floor(x - r * 2)), y0 = Math.max(0, Math.floor(y - r * 2));
  const x1 = Math.min(W, Math.ceil(x + w + r * 2)), y1 = Math.min(H, Math.ceil(y + h + r * 2));
  if (x1 <= x0 || y1 <= y0) return;
  const img = g.getImageData(x0, y0, x1 - x0, y1 - y0);
  blurData(img, r);
  const dx = Math.max(0, Math.round(x)) - x0, dy = Math.max(0, Math.round(y)) - y0;
  g.putImageData(img, x0, y0, dx, dy, Math.min(W, Math.round(x + w)) - x0 - dx, Math.min(H, Math.round(y + h)) - y0 - dy);
}

function pixelPatch(g, x, y, w, h, block) {
  const b = Math.max(2, block);
  const tw = Math.max(1, Math.ceil(w / b)), th = Math.max(1, Math.ceil(h / b));
  const small = canvas(tw, th);
  const sg = small.getContext('2d');
  sg.imageSmoothingQuality = 'high';
  sg.drawImage(g.canvas, x, y, w, h, 0, 0, tw, th);
  g.save();
  g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.imageSmoothingEnabled = false;
  g.drawImage(small, 0, 0, tw, th, x, y, tw * b, th * b);
  g.restore();
}

// ---------------------------------------------------------------- drawing

export const IMG_FONTS = {
  sans: { label: 'Sans', css: 'system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif' },
  serif: { label: 'Serif', css: 'Georgia, "Times New Roman", serif' },
  mono: { label: 'Mono', css: 'ui-monospace, "Cascadia Mono", Menlo, Consolas, monospace' },
  display: { label: 'Bold display', css: 'Impact, "Arial Black", "Helvetica Neue", sans-serif' },
  hand: { label: 'Handwriting', css: '"Segoe Print", "Comic Sans MS", "Bradley Hand", cursive' },
};
const LINE = 1.25;
const fontOf = (o) => `${o.bold ? 700 : 400} ${o.size}px ${(IMG_FONTS[o.font] || IMG_FONTS.sans).css}`;
let measureCtx = null;

/** The box an object covers, in picture pixels. */
export function objBox(o) {
  if (o.type === 'text') {
    measureCtx ||= canvas(1, 1).getContext('2d');
    measureCtx.font = fontOf(o);
    const lines = String(o.text || ' ').split('\n');
    const w = Math.max(o.size * 0.4, ...lines.map((l) => measureCtx.measureText(l || ' ').width));
    const h = lines.length * o.size * LINE;
    return { x: o.x - w / 2, y: o.y - h / 2, w, h };
  }
  if (o.type === 'line' || o.type === 'arrow' || o.type === 'pen') {
    const pts = o.type === 'pen' ? o.pts : [[o.x1, o.y1], [o.x2, o.y2]];
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const pad = (o.width || 2) / 2 + (o.type === 'arrow' ? o.width * 2 + 4 : 0);
    const x = Math.min(...xs) - pad, y = Math.min(...ys) - pad;
    return { x, y, w: Math.max(...xs) + pad - x, h: Math.max(...ys) + pad - y };
  }
  return { x: o.x, y: o.y, w: o.w, h: o.h };
}

/** Move an object by (dx, dy). */
export function moveObj(o, dx, dy) {
  if (o.type === 'line' || o.type === 'arrow') return { ...o, x1: o.x1 + dx, y1: o.y1 + dy, x2: o.x2 + dx, y2: o.y2 + dy };
  if (o.type === 'pen') return { ...o, pts: o.pts.map(([x, y]) => [x + dx, y + dy]) };
  return { ...o, x: o.x + dx, y: o.y + dy };
}

/** Grow or shrink an object from its box's top-left corner. */
export function scaleObj(o, box, sx, sy) {
  const px = (x) => box.x + (x - box.x) * sx, py = (y) => box.y + (y - box.y) * sy;
  if (o.type === 'text') {
    const k = Math.max(0.05, sy);
    return { ...o, size: Math.max(4, o.size * k), x: box.x + box.w * k / 2, y: box.y + box.h * k / 2 };
  }
  if (o.type === 'line' || o.type === 'arrow') return { ...o, x1: px(o.x1), y1: py(o.y1), x2: px(o.x2), y2: py(o.y2) };
  if (o.type === 'pen') return { ...o, pts: o.pts.map(([x, y]) => [px(x), py(y)]) };
  return { ...o, w: Math.max(2, o.w * sx), h: Math.max(2, o.h * sy) };
}

function drawObj(g, o, scale) {
  g.save();
  g.strokeStyle = g.fillStyle = o.color || '#000';
  g.lineWidth = o.width || 2;
  g.lineCap = g.lineJoin = 'round';
  if (o.type === 'text') {
    g.font = fontOf(o);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (o.shadow) {
      g.shadowColor = 'rgba(0,0,0,.6)';
      g.shadowBlur = o.size * 0.18 * scale;
      g.shadowOffsetY = o.size * 0.04 * scale;
    }
    const lines = String(o.text || '').split('\n');
    const lh = o.size * LINE;
    lines.forEach((l, i) => g.fillText(l, o.x, o.y - (lines.length * lh) / 2 + lh * (i + 0.5)));
  } else if (o.type === 'box') {
    if (o.fill) g.fillRect(o.x, o.y, o.w, o.h);
    else g.strokeRect(o.x, o.y, o.w, o.h);
  } else if (o.type === 'line' || o.type === 'arrow') {
    g.beginPath(); g.moveTo(o.x1, o.y1); g.lineTo(o.x2, o.y2); g.stroke();
    if (o.type === 'arrow') {
      const a = Math.atan2(o.y2 - o.y1, o.x2 - o.x1), L = o.width * 3 + 8;
      g.beginPath();
      g.moveTo(o.x2 - L * Math.cos(a - 0.45), o.y2 - L * Math.sin(a - 0.45));
      g.lineTo(o.x2, o.y2);
      g.lineTo(o.x2 - L * Math.cos(a + 0.45), o.y2 - L * Math.sin(a + 0.45));
      g.stroke();
    }
  } else if (o.type === 'pen') {
    g.beginPath();
    o.pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    if (o.pts.length === 1) g.lineTo(o.pts[0][0] + 0.01, o.pts[0][1]);
    g.stroke();
  }
  g.restore();
}

// ---------------------------------------------------------------- rendering

export const isPatch = (o) => o.type === 'blur' || o.type === 'pixel';

/**
 * The picture with its turns, straightening, colour, blur patches and vignette, but not the
 * things drawn on top. `rect` is the part to draw (in turned-picture pixels), at `scale`.
 */
export function renderPixels(src, st, rect, scale) {
  const c = canvas(rect.w * scale, rect.h * scale);
  const g = c.getContext('2d', { willReadFrequently: true });
  const { w: bw, h: bh } = baseSize(src, st.m);
  g.imageSmoothingQuality = 'high';
  g.setTransform(scale, 0, 0, scale, -rect.x * scale, -rect.y * scale);
  g.translate(bw / 2, bh / 2);
  if (st.angle) { g.rotate(st.angle * Math.PI / 180); const k = fillScale(bw, bh, st.angle); g.scale(k, k); }
  g.transform(st.m[0], st.m[1], st.m[2], st.m[3], 0, 0);
  g.drawImage(src, -src.width / 2, -src.height / 2);
  g.setTransform(1, 0, 0, 1, 0, 0);

  const a = { ...NO_ADJ, ...st.adj };
  const m = colorMatrix(st);
  const big = Math.max(bw, bh) * scale;
  if (!isIdentity(m) || a.blur || a.sharpen) {
    const img = g.getImageData(0, 0, c.width, c.height);
    if (!isIdentity(m)) applyMatrix(img.data, m);
    if (a.blur) blurData(img, a.blur / 100 * 0.012 * big);
    if (a.sharpen) sharpenData(img, a.sharpen / 100, Math.max(1, Math.round(scale * 1.5)));
    g.putImageData(img, 0, 0);
  }
  for (const o of st.objs) {
    if (!isPatch(o)) continue;
    const x = (o.x - rect.x) * scale, y = (o.y - rect.y) * scale, w = o.w * scale, h = o.h * scale;
    if (o.type === 'pixel') pixelPatch(g, x, y, w, h, Math.round(o.amount * scale));
    else blurPatch(g, x, y, w, h, o.amount * scale);
  }
  if (a.vignette) {
    const cx = (bw / 2 - rect.x) * scale, cy = (bh / 2 - rect.y) * scale;
    const far = Math.hypot(bw, bh) / 2 * scale;
    const grad = g.createRadialGradient(cx, cy, far * 0.35, cx, cy, far);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, `rgba(0,0,0,${(a.vignette / 100 * 0.85).toFixed(3)})`);
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = grad;
    g.fillRect(0, 0, c.width, c.height);
    g.globalCompositeOperation = 'source-over';
  }
  return c;
}

/** Draw the things on top (text, strokes, boxes) onto a canvas that shows `rect` at `scale`. */
export function drawObjects(g, objs, rect, scale) {
  g.save();
  g.setTransform(scale, 0, 0, scale, -rect.x * scale, -rect.y * scale);
  for (const o of objs) if (!isPatch(o)) drawObj(g, o, scale);
  g.restore();
}

export const cropRect = (src, st) => st.crop || { x: 0, y: 0, ...baseSize(src, st.m) };

/** The finished picture at its saved size. */
export function renderFinal(src, st) {
  const rect = cropRect(src, st);
  const out = outSize(src, st);
  const scale = Math.max(out.w / rect.w, out.h / rect.h);
  const c = renderPixels(src, st, rect, scale);
  drawObjects(c.getContext('2d'), st.objs, rect, scale);
  if (c.width === out.w && c.height === out.h) return c;
  return resample(c, out.w, out.h);
}

export const MAX_SIDE = 12000;
export function outSize(src, st) {
  const rect = cropRect(src, st);
  const s = st.resize || { w: Math.round(rect.w), h: Math.round(rect.h) };
  return { w: Math.min(MAX_SIDE, Math.max(1, Math.round(s.w))), h: Math.min(MAX_SIDE, Math.max(1, Math.round(s.h))) };
}

/** Resize a canvas; big reductions go in halves so fine detail does not turn grainy. */
export function resample(src, w, h) {
  let cur = src;
  while (cur.width / 2 >= w && cur.height / 2 >= h) {
    const half = canvas(cur.width / 2, cur.height / 2);
    const g = half.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(cur, 0, 0, half.width, half.height);
    cur = half;
  }
  const out = canvas(w, h);
  const g = out.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(cur, 0, 0, w, h);
  return out;
}

// ---------------------------------------------------------------- saving

export const FORMATS = {
  'image/jpeg': { label: 'JPG', ext: 'jpg', lossy: true },
  'image/png': { label: 'PNG', ext: 'png', lossy: false },
  'image/webp': { label: 'WebP', ext: 'webp', lossy: true },
};

/**
 * Encode a canvas. JPG has no see-through parts, so they turn white. A browser that cannot make
 * the format asked for gives PNG instead; the returned blob's type says what was made.
 */
export function encode(c, type = 'image/jpeg', quality = 0.9) {
  let from = c;
  if (type === 'image/jpeg') {
    from = canvas(c.width, c.height);
    const g = from.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(c, 0, 0);
  }
  return new Promise((resolve, reject) => from.toBlob((b) => (b ? resolve(b) : reject(new Error('This picture is too large to save here.'))), type, quality));
}

export const extFor = (type) => FORMATS[type]?.ext || 'png';
export const imageBase = (name) => String(name || 'picture').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80) || 'picture';

export const LEVELS = { low: 0.5, medium: 0.72, high: 0.86 };

/**
 * Make a smaller copy of a picture.
 * opts: { format: 'same' | mime, mode: 'quality' | 'target', level, targetKB, resize: { kind: 'none' | 'long' | 'percent', value } }
 */
export async function shrinkImage(img, opts) {
  let type = opts.format === 'same' ? (FORMATS[img.type] ? img.type : 'image/jpeg') : opts.format;
  let { w, h } = img;
  const rz = opts.resize || { kind: 'none' };
  let k = 1;
  if (rz.kind === 'long' && rz.value > 0) k = Math.min(1, rz.value / Math.max(w, h));
  if (rz.kind === 'percent' && rz.value > 0) k = Math.min(4, rz.value / 100);
  const sized = (f) => {
    const W = Math.max(1, Math.round(w * k * f)), H = Math.max(1, Math.round(h * k * f));
    return W === img.canvas.width && H === img.canvas.height ? img.canvas : resample(img.canvas, W, H);
  };
  if (opts.mode !== 'target') {
    const c = sized(1);
    const blob = await encode(c, type, LEVELS[opts.level] || LEVELS.medium);
    return { blob, w: c.width, h: c.height };
  }
  const goal = Math.max(1, opts.targetKB) * 1024;
  let f = 1, last = null;
  for (let round = 0; round < 14; round++) {
    const c = sized(f);
    if (!FORMATS[type]?.lossy) {
      last = { blob: await encode(c, type), w: c.width, h: c.height };
      if (last.blob.size <= goal) return last;
    } else {
      let lo = 0.05, hi = 0.95, best = null;
      for (let i = 0; i < 7; i++) {
        const q = (lo + hi) / 2;
        const blob = await encode(c, type, q);
        if (blob.size <= goal) { best = { blob, w: c.width, h: c.height }; lo = q; } else { hi = q; }
        last = { blob, w: c.width, h: c.height };
      }
      if (best) return best;
      const floor = await encode(c, type, 0.05);
      last = { blob: floor, w: c.width, h: c.height };
      if (floor.size <= goal) return last;
    }
    if (c.width <= 16 || c.height <= 16) break;
    f *= 0.8;
  }
  return { ...last, missed: true };
}

// ---------------------------------------------------------------- zip

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
export function crc32(b) {
  let c = ~0;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (~c) >>> 0;
}

/** A plain .zip (pictures are already packed, so files are stored as they are). */
export function makeZip(files) {
  const enc = new TextEncoder();
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const parts = [], central = [];
  let off = 0, cdSize = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.bytes), n = f.bytes.length;
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
    lh.setUint16(10, time, true); lh.setUint16(12, date, true); lh.setUint32(14, crc, true);
    lh.setUint32(18, n, true); lh.setUint32(22, n, true); lh.setUint16(26, name.length, true);
    parts.push(lh.buffer, name, f.bytes);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
    ch.setUint16(12, time, true); ch.setUint16(14, date, true); ch.setUint32(16, crc, true);
    ch.setUint32(20, n, true); ch.setUint32(24, n, true); ch.setUint16(28, name.length, true); ch.setUint32(42, off, true);
    central.push(ch.buffer, name);
    off += 30 + name.length + n;
    cdSize += 46 + name.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, off, true);
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
}
