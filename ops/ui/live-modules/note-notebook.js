// Handwritten notebook (KI-077): a note made only of pages, written with Apple Pencil, a finger or a mouse.
// Each page is saved in the note as a PNG picture, so it shows in any viewer, the reader and exports. The page's
// paper and ink travel inside the PNG in a private chunk ("kiNb"), so the page stays editable stroke by stroke.
// Points are millimetres on paper, so a page looks the same at any screen size or export resolution.
import {p as makeAsset} from './chunk-G42SHEZJ.js';

export const PAGE_ALT = 'KeepIt notebook page.png';
export const SIZES = {A5: [148, 210], A4: [210, 297], A6: [105, 148], B5: [176, 250], Letter: [215.9, 279.4]};
// Built-in page types. Users save their own named styles on top of these.
export const TEMPLATES = [
  ['blank', 'Blank'], ['ruled', 'Ruled'], ['margin', 'Ruled with margin'], ['grid', 'Grid'], ['dots', 'Dots'],
  ['cornell', 'Cornell notes'], ['todo', 'To-do list'], ['meeting', 'Meeting notes'],
  ['daily', 'Daily planner'], ['weekly', 'Weekly planner'], ['monthly', 'Monthly calendar'],
];
export const DATED = new Set(['daily', 'weekly', 'monthly', 'meeting', 'todo']);
const SPACING = {ruled: 7.1, margin: 7.1, grid: 5, dots: 5, cornell: 7.1, todo: 8.5, meeting: 7.1, daily: 7.1, weekly: 6, monthly: 6, blank: 7.1};
export function defaultStyle(template = 'ruled') {
  return {template, size: 'A5', spacing: SPACING[template] ?? 7.1, margin: template === 'margin' ? 22 : 0, top: 0, columns: 1, header: false, line: '#a9bdc8', accent: '#d98282', paper: '#ffffff'};
}
const isColor = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const num = (v, lo, hi, d) => Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d;
export function cleanStyle(s = {}) {
  const base = defaultStyle(TEMPLATES.some(t => t[0] === s.template) ? s.template : 'ruled');
  const size = Object.hasOwn(SIZES, s.size) ? s.size : 'A5';
  return {template: base.template, size, spacing: num(s.spacing, 3, 20, base.spacing), margin: num(s.margin, 0, 80, base.margin), top: num(s.top, 0, 80, 0),
    columns: Math.round(num(s.columns, 1, 3, 1)), header: !!s.header, line: isColor(s.line) ? s.line : base.line, accent: isColor(s.accent) ? s.accent : base.accent, paper: isColor(s.paper) ? s.paper : base.paper,
    ...(typeof s.name === 'string' && s.name.trim() ? {name: s.name.trim().slice(0, 60)} : {})};
}
export function todayISO(d = new Date()) { return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); }
export function newPage(style = defaultStyle(), date = todayISO()) {
  const s = cleanStyle(style);
  return {version: 1, kind: 'keepit-notebook-page', mm: [...SIZES[s.size]], style: s, date, strokes: []};
}

// ---- Saving pages inside PNG files ------------------------------------------------------------
const chunkType = new TextEncoder().encode('kiNb');
function crc32(bytes) {
  let value = 0xffffffff;
  for (const byte of bytes) { value ^= byte; for (let i = 0; i < 8; i++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0); }
  return (value ^ 0xffffffff) >>> 0;
}
const round = v => Math.round(v * 100) / 100;
// Only what is needed to redraw the page is kept: tool, colour, opacity and [x, y, width] in millimetres.
export function pageRecord(page) {
  return {version: 1, kind: 'keepit-notebook-page', mm: page.mm.map(round), style: cleanStyle(page.style), date: page.date,
    strokes: page.strokes.map(s => ({tool: s.tool, color: s.color, opacity: s.opacity, points: s.points.map(round)}))};
}
export async function packNotebookPage(png, page) {
  const bytes = new Uint8Array(await png.arrayBuffer());
  const json = new TextEncoder().encode(JSON.stringify(pageRecord(page)));
  const chunk = new Uint8Array(json.length + 12), view = new DataView(chunk.buffer);
  view.setUint32(0, json.length); chunk.set(chunkType, 4); chunk.set(json, 8);
  view.setUint32(chunk.length - 4, crc32(chunk.subarray(4, -4)));
  // The chunk goes just before IEND (the last 12 bytes of every PNG).
  return new Blob([bytes.slice(0, -12), chunk, bytes.slice(-12)], {type: 'image/png'});
}
export function validPage(p) {
  return !!p && p.version === 1 && p.kind === 'keepit-notebook-page' && Array.isArray(p.mm) && p.mm.length === 2 && p.mm.every(v => Number.isFinite(v) && v >= 20 && v <= 600)
    && Array.isArray(p.strokes) && p.strokes.length <= 20000 && p.strokes.every(s => ['pen', 'fountain', 'highlighter', 'line'].includes(s.tool) && isColor(s.color) && Number.isFinite(s.opacity)
      && Array.isArray(s.points) && s.points.length >= 3 && s.points.length % 3 === 0 && s.points.every(Number.isFinite));
}
export async function readNotebookPage(png) {
  if (!png) return null;
  const bytes = new Uint8Array(await png.arrayBuffer()), view = new DataView(bytes.buffer);
  for (let i = 8; i + 12 <= bytes.length;) {
    const length = view.getUint32(i), end = i + length + 12;
    if (end > bytes.length) break;
    if (chunkType.every((b, j) => bytes[i + 4 + j] === b)) {
      if (crc32(bytes.subarray(i + 4, end - 4)) !== view.getUint32(end - 4)) return null;
      try {
        const p = JSON.parse(new TextDecoder().decode(bytes.subarray(i + 8, end - 4)));
        if (validPage(p)) return {...p, style: cleanStyle(p.style), date: typeof p.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.date) ? p.date : todayISO()};
      } catch {}
      return null;
    }
    i = end;
  }
  return null;
}
// A notebook note is a note whose body is only notebook pages.
export function isNotebook(doc) {
  const content = doc?.content;
  return Array.isArray(content) && content.length > 0 && content.every(n => n?.type === 'figure' && n.attrs?.alt === PAGE_ALT);
}

// ---- Drawing the paper -------------------------------------------------------------------------
// ctx is scaled so that 1 unit = 1 mm.
function weekStartDay() {
  try { const l = new Intl.Locale(navigator.language || 'en'); const w = l.getWeekInfo?.() || l.weekInfo; if (w?.firstDay) return w.firstDay % 7; } catch {}
  return 1;
}
const parseDate = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const fmt = (d, o) => d.toLocaleDateString(undefined, o);
export function drawPaper(ctx, page) {
  const s = page.style, [W, H] = page.mm, sp = s.spacing, ink = '#5d7380';
  ctx.save();
  ctx.fillStyle = s.paper; ctx.fillRect(0, 0, W, H);
  ctx.lineCap = 'butt'; ctx.textBaseline = 'alphabetic';
  const line = (x0, y0, x1, y1, color = s.line, w = .2) => { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.strokeStyle = color; ctx.lineWidth = w; ctx.stroke(); };
  const rect = (x, y, w, h, color = s.line, lw = .25) => { ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.strokeRect(x, y, w, h); };
  const text = (t, x, y, size = 3.2, weight = 600, color = ink, align = 'left') => { ctx.fillStyle = color; ctx.font = `${weight} ${size}px -apple-system, "Segoe UI", system-ui, sans-serif`; ctx.textAlign = align; ctx.fillText(t, x, y); };
  const ruled = (x0, x1, y0, y1, step = sp) => { for (let y = y0; y <= y1 + .01; y += step) line(x0, y, x1, y); };
  const box = (x, y, size = 3.6) => rect(x, y - size, size, size, ink, .25);
  const date = parseDate(page.date || todayISO());
  const side = 8, top0 = Math.max(s.top, 0);
  // A header band with a date line, for any style that asks for it.
  let top = top0;
  if (s.header && !['cornell', 'daily', 'weekly', 'monthly', 'meeting', 'todo'].includes(s.template)) {
    text('Date', side, top + 8, 2.6, 500, ink); line(side + 9, top + 8.6, W * .5, top + 8.6, ink, .2);
    line(0, top + 13, W, top + 13, s.line, .35); top += 13;
  }
  const t = s.template;
  if (t === 'ruled' || t === 'margin') {
    ruled(0, W, Math.max(top + sp, 14), H - 6);
    if (t === 'margin' || s.margin) line(s.margin || 22, top, s.margin || 22, H, s.accent, .3);
  } else if (t === 'grid' || t === 'dots') {
    const ox = (W % sp) / 2, oy = top + ((H - top) % sp) / 2;
    if (t === 'grid') { for (let x = ox; x <= W; x += sp) line(x, top, x, H, s.line, .15); for (let y = oy; y <= H; y += sp) line(0, y, W, y, s.line, .15); }
    else { ctx.fillStyle = s.line; for (let x = ox; x <= W; x += sp) for (let y = oy; y <= H; y += sp) { ctx.beginPath(); ctx.arc(x, y, .32, 0, Math.PI * 2); ctx.fill(); } }
  } else if (t === 'cornell') {
    const head = top + 16, foot = H - Math.round(H * .2), cue = Math.round(W * .3);
    text('Topic', side, top + 7, 2.6, 500); line(side + 10, top + 7.6, W - side, top + 7.6, ink, .2);
    text(fmt(date, {day: 'numeric', month: 'short', year: 'numeric'}), W - side, top + 13, 2.4, 500, ink, 'right');
    line(0, head, W, head, ink, .35); line(cue, head, cue, foot, s.accent, .35); line(0, foot, W, foot, ink, .35);
    ruled(0, W, head + sp, foot - 2);
    text('Cues', 3, head + 4.2, 2.3, 600, ink); text('Notes', cue + 3, head + 4.2, 2.3, 600, ink); text('Summary', 3, foot + 4.5, 2.3, 600, ink);
    ruled(0, W, foot + sp + 1.5, H - 5);
  } else if (t === 'todo') {
    text('To do', side, top + 11, 5, 700); text(fmt(date, {weekday: 'short', day: 'numeric', month: 'short', year: 'numeric'}), W - side, top + 11, 2.6, 500, ink, 'right');
    line(side, top + 14, W - side, top + 14, ink, .35);
    for (let y = top + 14 + sp; y <= H - 8; y += sp) { box(side + 1, y - 1.6); line(side + 7, y, W - side, y); }
  } else if (t === 'meeting') {
    text('Meeting', side, top + 10, 4.6, 700); line(side + 22, top + 10.6, W - side, top + 10.6, ink, .2);
    text('Date', side, top + 18, 2.6, 500); text(fmt(date, {day: 'numeric', month: 'short', year: 'numeric'}), side + 10, top + 18, 2.8, 500, '#2d4654');
    text('Time', W * .55, top + 18, 2.6, 500); line(W * .55 + 9, top + 18.6, W - side, top + 18.6, ink, .2);
    text('Attendees', side, top + 26, 2.6, 500); line(side + 18, top + 26.6, W - side, top + 26.6, ink, .2); line(side, top + 33.6, W - side, top + 33.6, ink, .2);
    const actions = H - 58; line(0, top + 38, W, top + 38, ink, .35);
    text('Notes', side, top + 43, 2.6, 600); ruled(0, W, top + 38 + sp + 3, actions - 3);
    rect(side, actions, W - 2 * side, H - actions - 8, ink, .35); text('Actions', side + 3, actions + 5, 2.6, 600);
    text('Owner', W - side - 40, actions + 5, 2.3, 500); text('Due', W - side - 16, actions + 5, 2.3, 500);
    for (let y = actions + 12; y <= H - 11; y += 7.5) { box(side + 3, y - 1.4); line(side + 9, y, W - side - 3, y); }
    line(W - side - 42, actions + 7, W - side - 42, H - 8, s.line, .2); line(W - side - 18, actions + 7, W - side - 18, H - 8, s.line, .2);
  } else if (t === 'daily') {
    text(fmt(date, {weekday: 'long'}), side, top + 10, 5, 700); text(fmt(date, {day: 'numeric', month: 'long', year: 'numeric'}), side, top + 16, 2.8, 500);
    line(0, top + 20, W, top + 20, ink, .35);
    const split = Math.round(W * .58), y0 = top + 26, hours = 14, step = (H - 8 - y0) / hours;
    for (let h = 0; h <= hours; h++) {
      const y = y0 + h * step; line(side + 9, y, split - 4, y, s.line, .25);
      if (h < hours) { text(String(7 + h).padStart(2, '0') + ':00', side, y + 3, 2.2, 500); ctx.setLineDash([.6, .9]); line(side + 9, y + step / 2, split - 4, y + step / 2, s.line, .15); ctx.setLineDash([]); }
    }
    line(split, top + 20, split, H - 6, s.line, .3);
    const rx = split + 4; text('Top priorities', rx, y0 + 1, 2.5, 600);
    for (let i = 1; i <= 3; i++) { const y = y0 + 1 + i * 7; box(rx, y - 1.2); line(rx + 6, y, W - side, y); }
    const todo = y0 + 31; text('To do', rx, todo, 2.5, 600);
    for (let y = todo + 7; y <= todo + 7 * 8; y += 7) { box(rx, y - 1.2); line(rx + 6, y, W - side, y); }
    const notes = todo + 7 * 8 + 9; text('Notes', rx, notes, 2.5, 600); ruled(rx, W - side, notes + 6, H - 8);
  } else if (t === 'weekly') {
    const ws = weekStartDay(), start = new Date(date); start.setDate(date.getDate() - ((date.getDay() - ws + 7) % 7));
    const end = new Date(start); end.setDate(start.getDate() + 6);
    let range; try { range = new Intl.DateTimeFormat(undefined, {day: 'numeric', month: 'short', year: 'numeric'}).formatRange(start, end); } catch { range = fmt(start, {day: 'numeric', month: 'short', year: 'numeric'}) + ' – ' + fmt(end, {day: 'numeric', month: 'short', year: 'numeric'}); }
    text('Week', side, top + 10, 5, 700); text(range, side + 17, top + 10, 2.8, 500);
    line(0, top + 14, W, top + 14, ink, .35);
    const cols = 2, rows = 4, gx = side, gw = (W - 2 * side - 4) / cols, y0 = top + 18, gh = (H - 8 - y0 - 3 * rows) / rows;
    for (let i = 0; i < 8; i++) {
      const c = Math.floor(i / rows), r = i % rows, x = gx + c * (gw + 4), y = y0 + r * (gh + 3);
      rect(x, y, gw, gh, s.line, .3);
      if (i < 7) { const d = new Date(start); d.setDate(start.getDate() + i); text(fmt(d, {weekday: 'short'}), x + 2.5, y + 5, 2.6, 700); text(fmt(d, {day: 'numeric', month: 'short'}), x + gw - 2.5, y + 5, 2.3, 500, ink, 'right'); }
      else text('Notes', x + 2.5, y + 5, 2.6, 700);
      ruled(x + 2, x + gw - 2, y + 7 + sp, y + gh - 1.5);
    }
  } else if (t === 'monthly') {
    const first = new Date(date.getFullYear(), date.getMonth(), 1), ws = weekStartDay();
    text(fmt(first, {month: 'long'}), side, top + 11, 5.5, 700); text(String(first.getFullYear()), W - side, top + 11, 3, 500, ink, 'right');
    const lead = (first.getDay() - ws + 7) % 7, days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate(), weeks = Math.ceil((lead + days) / 7);
    const gx = side, gw = (W - 2 * side) / 7, y0 = top + 20, gh = Math.min(19, (H * .66 - y0) / weeks);
    for (let i = 0; i < 7; i++) { const d = new Date(2024, 0, 7 + ((ws + i) % 7)); text(fmt(d, {weekday: 'narrow'}), gx + i * gw + gw / 2, y0 - 2, 2.4, 600, ink, 'center'); }
    for (let cell = 0; cell < weeks * 7; cell++) {
      const x = gx + (cell % 7) * gw, y = y0 + Math.floor(cell / 7) * gh, day = cell - lead + 1;
      if (day < 1 || day > days) { ctx.fillStyle = '#f2f5f6'; ctx.fillRect(x, y, gw, gh); }
      rect(x, y, gw, gh, s.line, .25);
      if (day >= 1 && day <= days) text(String(day), x + 1.6, y + 3.8, 2.4, 600);
    }
    const notes = y0 + weeks * gh + 8; text('Notes', side, notes, 2.6, 600); ruled(side, W - side, notes + 5, H - 8);
  }
  // Extra columns (custom styles): evenly spaced dividers.
  if (s.columns > 1) for (let c = 1; c < s.columns; c++) line(W * c / s.columns, top + 4, W * c / s.columns, H - 4, s.line, .3);
  ctx.restore();
}

// ---- Ink ---------------------------------------------------------------------------------------
// points: flat [x, y, width, ...] in millimetres. A smooth curve runs through the midpoints, so writing stays round
// without lag. Each segment takes its own width, which gives the pen its pressure.
export function drawStroke(ctx, s, from = 0) {
  const p = s.points, n = p.length / 3;
  if (!n) return;
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = s.color;
  if (s.tool === 'highlighter') { ctx.globalAlpha = s.opacity; ctx.globalCompositeOperation = 'multiply'; }
  const X = i => p[i * 3], Y = i => p[i * 3 + 1], Wd = i => p[i * 3 + 2];
  if (s.tool === 'line' || s.tool === 'highlighter' || n < 3) {
    ctx.beginPath(); ctx.moveTo(X(0), Y(0));
    if (n === 1) ctx.lineTo(X(0) + .01, Y(0));
    for (let i = 1; i < n; i++) ctx.lineTo(X(i), Y(i));
    ctx.lineWidth = Wd(0); ctx.stroke(); ctx.restore(); return;
  }
  for (let i = Math.max(1, from); i < n; i++) {
    const mx0 = i === 1 ? X(0) : (X(i - 2) + X(i - 1)) / 2, my0 = i === 1 ? Y(0) : (Y(i - 2) + Y(i - 1)) / 2;
    const mx1 = (X(i - 1) + X(i)) / 2, my1 = (Y(i - 1) + Y(i)) / 2;
    ctx.beginPath(); ctx.moveTo(mx0, my0); ctx.quadraticCurveTo(X(i - 1), Y(i - 1), mx1, my1);
    ctx.lineWidth = (Wd(i - 1) + Wd(i)) / 2; ctx.stroke();
  }
  if (from <= n - 1 && n >= 2) { ctx.beginPath(); ctx.moveTo((X(n - 2) + X(n - 1)) / 2, (Y(n - 2) + Y(n - 1)) / 2); ctx.lineTo(X(n - 1), Y(n - 1)); ctx.lineWidth = Wd(n - 1); ctx.stroke(); }
  ctx.restore();
}
// Is (x, y) within r millimetres of the stroke? Used by the eraser.
export function strokeHits(s, x, y, r) {
  const p = s.points;
  for (let i = 0; i < p.length; i += 3) {
    const reach = r + p[i + 2] / 2;
    if (Math.abs(p[i] - x) <= reach && Math.abs(p[i + 1] - y) <= reach && Math.hypot(p[i] - x, p[i + 1] - y) <= reach) return true;
    if (i >= 3) { // the segment between points, so a fast stroke is still caught
      const ax = p[i - 3], ay = p[i - 2], bx = p[i], by = p[i + 1], dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
      if (len > 0) { const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len)); if (Math.hypot(ax + t * dx - x, ay + t * dy - y) <= reach) return true; }
    }
  }
  return false;
}
// Paper, any picture the page started from, then ink, at pxPerMm.
export async function renderPage(page, pxPerMm, {base} = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(page.mm[0] * pxPerMm); canvas.height = Math.round(page.mm[1] * pxPerMm);
  const ctx = canvas.getContext('2d');
  ctx.scale(canvas.width / page.mm[0], canvas.height / page.mm[1]);
  drawPaper(ctx, page);
  if (base) ctx.drawImage(base, 0, 0, page.mm[0], page.mm[1]);
  for (const s of page.strokes) drawStroke(ctx, s);
  return canvas;
}
const EXPORT_PX_PER_MM = 200 / 25.4; // 200 dpi: sharp on screen and in print, a few hundred KB a page
export async function pageAsset(page) {
  const canvas = await renderPage(page, EXPORT_PX_PER_MM, {base: page.baseImage});
  const png = await new Promise((ok, fail) => canvas.toBlob(b => b ? ok(b) : fail(Error('Could not save a notebook page: the device is low on memory. Close other apps, then try again.')), 'image/png'));
  canvas.width = canvas.height = 0; // give the memory back straight away (iPad)
  return makeAsset(await packNotebookPage(png, page), PAGE_ALT);
}
export async function blankNotebook(style = loadStyles().current) {
  const page = newPage(style), asset = await pageAsset(page);
  return {document: {type: 'doc', content: [{type: 'figure', attrs: {assetId: asset.id, alt: PAGE_ALT, width: 100, align: 'center'}}]}, assets: [asset]};
}

// ---- Named styles (kept on this device; a notebook's own pages carry theirs to other devices) -------------
const STYLE_KEY = 'keepit-notebook-styles';
export function loadStyles() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(STYLE_KEY) || '{}') || {}; } catch {}
  const custom = Array.isArray(saved.custom) ? saved.custom.map(cleanStyle).filter(s => s.name).slice(0, 100) : [];
  return {custom, current: cleanStyle(saved.current || defaultStyle('ruled'))};
}
export function saveStyles(state) {
  try { localStorage.setItem(STYLE_KEY, JSON.stringify({custom: state.custom.map(cleanStyle), current: cleanStyle(state.current)})); } catch {}
}

// ---- The notebook editor -----------------------------------------------------------------------
const STYLE = `
.nb{position:relative;display:flex;flex-direction:column;align-items:center;gap:6px;padding:14px 10px 40px;background:#e9edef;min-height:100%;box-sizing:border-box}
[data-theme=dark] .nb{background:#23272d}
.nb-page{position:relative;background:#fff;box-shadow:0 1px 3px #0003,0 6px 18px #00000014;flex:none;touch-action:pan-x pan-y pinch-zoom;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}
.nb.nb-finger .nb-page{touch-action:none}
.nb-page canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
.nb-hover{position:fixed;z-index:25;pointer-events:none;border-radius:50%;transform:translate(-50%,-50%);box-shadow:0 0 0 1px #fff9,0 0 0 2px #0004;opacity:.85}
.nb-hover[hidden]{display:none}
.nb-hover.nb-erase{background:none!important;border:1.5px solid #173449}
.nb-page.nb-current{outline:2px solid #0d747566;outline-offset:3px}
.nb-no{font:12px/1.2 -apple-system,system-ui,sans-serif;color:#5d7380;margin:2px 0 10px}
.nb-tools{display:flex;align-items:center;gap:6px;width:100%;overflow-x:auto;scrollbar-width:thin;padding:2px 0}
.nb-group{display:flex;align-items:center;gap:3px;flex:none}
.nb-group+.nb-group{border-left:1px solid var(--note-line,#84979f38);padding-left:6px}
.note-toolbar .nb-tools button{min-width:36px;min-height:36px}
.nb-tools button[aria-pressed=true]{background:var(--accent-soft,#dfeeea);border-color:#0d7475}
.nb-swatch{width:36px;padding:0!important;display:inline-grid;place-items:center}
.nb-swatch i{display:block;width:18px;height:18px;border-radius:50%;background:var(--c);box-shadow:inset 0 0 0 1px #0003}
.nb-size i{display:block;border-radius:50%;background:currentColor}
.nb-count{font:600 12px -apple-system,system-ui,sans-serif;color:#5d7380;padding:0 4px;white-space:nowrap}
.nb-pop{position:fixed;z-index:30;max-width:min(560px,calc(100vw - 16px));max-height:min(72vh,640px);overflow:auto;background:var(--surface,#fff);color:var(--text,#173249);border:1px solid var(--note-line,#84979f38);border-radius:12px;box-shadow:0 14px 40px #0003;padding:12px;box-sizing:border-box}
.nb-pop h3{margin:2px 0 8px;font-size:14px}.nb-pop h4{margin:12px 0 6px;font-size:12px;color:#5d7380;text-transform:uppercase;letter-spacing:.03em}
.nb-thumbs{display:grid;grid-template-columns:repeat(auto-fill,minmax(92px,1fr));gap:8px}
.nb-thumb{display:flex;flex-direction:column;align-items:center;gap:4px;padding:6px;border:1px solid var(--note-line,#84979f38);border-radius:8px;background:none;color:inherit;font:12px/1.2 -apple-system,system-ui,sans-serif;cursor:pointer;text-align:center}
.nb-thumb[aria-current=true]{border-color:#0d7475;background:var(--accent-soft,#dfeeea)}
.nb-thumb canvas{width:72px;height:auto;box-shadow:0 1px 2px #0003;background:#fff}
.nb-pagecard{display:flex;flex-direction:column;align-items:center;gap:4px}
.nb-pagecard .nb-row{display:flex;gap:4px}
.nb-pagecard button{min-width:36px;min-height:32px}
.nb-form{display:grid;grid-template-columns:auto 1fr;gap:8px 10px;align-items:center;font-size:13px}
.nb-form input:not([type=checkbox]):not([type=color]),.nb-form select{min-height:34px;width:100%;box-sizing:border-box}
.nb-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}
.nb-actions button,.nb-pop .nb-btn{min-height:36px;padding:0 12px}
`;
let styleAdded = false;
function el(tag, text, cls) { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; }
function button(label, onClick, {text = label, cls = '', pressed} = {}) {
  const b = el('button', text, cls); b.type = 'button'; b.setAttribute('aria-label', label); b.title = label;
  if (pressed !== undefined) b.setAttribute('aria-pressed', String(pressed));
  b.addEventListener('click', onClick); return b;
}
const PENS = ['#1b2a38', '#1f5fbf', '#c0392b', '#1e8449', '#8e44ad'];
const HIGHLIGHTS = ['#ffe14d', '#9be37a', '#ff9ad5', '#8fd3ff'];
const SIZES_MM = {pen: [.3, .5, .9], fountain: [.6, 1, 1.6], highlighter: [3, 5, 8], line: [.3, .5, .9], eraser: [1.5, 3, 6]};
const FINGER_KEY = 'keepit-notebook-finger';

export function mountNotebook({element, toolbar, document: doc, assets = [], onChange, onError = () => {}}) {
  if (!styleAdded) { const s = el('style'); s.textContent = STYLE; document.head.append(s); styleAdded = true; }
  const byId = new Map(assets.map(a => [a.id, a]));
  const root = el('div', null, 'nb'); root.setAttribute('aria-label', 'Notebook pages');
  element.replaceChildren(root);
  const scroller = element.closest('.note-canvas') || element;
  const entries = []; // {page, asset, dirty, view}
  const styles = loadStyles();
  let tool = 'pen', sizeIndex = 1, editable = true, destroyed = false, current = 0, fit = 'width';
  const colorFor = {pen: PENS[0], fountain: PENS[0], line: PENS[0], highlighter: HIGHLIGHTS[0]};
  let previousTool = 'eraser';
  let finger = (() => { try { const v = localStorage.getItem(FINGER_KEY); return v == null ? matchMedia('(max-width: 700px)').matches : v === '1'; } catch { return false; } })();
  let penSeen = false, inking = null; // inking: {cancel} while a stroke is being drawn anywhere in the notebook
  const MAX_STROKES = 20000;
  const history = [], redo = [];

  // ---- toolbar
  const hoverDot = el('div', null, 'nb-hover'); hoverDot.hidden = true; root.append(hoverDot);
  const tools = el('div', null, 'nb-tools'); tools.setAttribute('role', 'group'); tools.setAttribute('aria-label', 'Writing tools');
  const toolButtons = {};
  const toolGroup = el('div', null, 'nb-group');
  for (const [id, label] of [['pen', 'Pen'], ['fountain', 'Fountain pen'], ['highlighter', 'Highlighter'], ['eraser', 'Eraser'], ['line', 'Straight line']]) {
    // Tapping the tool already in use goes back to the previous one: a one-tap pen ⇄ eraser switch.
    toolButtons[id] = button(label, () => setTool(id === tool && previousTool !== id ? previousTool : id), {text: {pen: '✎ Pen', fountain: '✒ Fountain', highlighter: '▍ Highlight', eraser: '⌫ Erase', line: '╱ Line'}[id], pressed: id === tool});
    toolGroup.append(toolButtons[id]);
  }
  const colorGroup = el('div', null, 'nb-group'), sizeGroup = el('div', null, 'nb-group');
  const undoBtn = button('Undo', () => undo(), {text: '↶'}), redoBtn = button('Redo', () => redoStep(), {text: '↷'});
  const pageCount = el('span', '', 'nb-count'); pageCount.setAttribute('aria-live', 'polite');
  const addBtn = button('Add page', () => addPage(), {text: '+ Page'});
  const pagesBtn = button('Pages', () => pagesPanel(), {text: 'Pages'});
  const paperBtn = button('Paper style', () => paperPanel(), {text: 'Paper'});
  const fingerBtn = button('Draw with finger', () => setFinger(!finger), {text: '☝ Finger', pressed: finger});
  const fitBtn = button('Show the whole page', () => { fit = fit === 'width' ? 'page' : 'width'; fitBtn.setAttribute('aria-pressed', String(fit === 'page')); layout(); scrollToPage(current); }, {text: '⤢ Whole page', pressed: false});
  const histGroup = el('div', null, 'nb-group'); histGroup.append(undoBtn, redoBtn);
  const pageGroup = el('div', null, 'nb-group'); pageGroup.append(pageCount, addBtn, pagesBtn, paperBtn);
  const viewGroup = el('div', null, 'nb-group'); viewGroup.append(fingerBtn, fitBtn);
  tools.append(toolGroup, colorGroup, sizeGroup, histGroup, pageGroup, viewGroup);
  toolbar.replaceChildren(tools);
  function setTool(id) {
    if (id !== tool) previousTool = tool;
    tool = id; for (const [k, b] of Object.entries(toolButtons)) b.setAttribute('aria-pressed', String(k === id));
    renderColors(); renderSizes();
  }
  function renderColors() {
    colorGroup.replaceChildren();
    if (tool === 'eraser') { colorGroup.hidden = true; return; }
    colorGroup.hidden = false;
    const list = tool === 'highlighter' ? HIGHLIGHTS : PENS;
    for (const c of list) {
      const b = button('Colour ' + c, () => { colorFor[tool] = c; if (tool !== 'highlighter') colorFor.pen = colorFor.fountain = colorFor.line = c; renderColors(); }, {text: '', cls: 'nb-swatch', pressed: colorFor[tool] === c});
      const dot = el('i'); dot.style.setProperty('--c', c); b.append(dot); colorGroup.append(b);
    }
    const pick = el('input'); pick.type = 'color'; pick.value = colorFor[tool]; pick.setAttribute('aria-label', 'Other colour'); pick.title = 'Other colour';
    pick.style.cssText = 'width:36px;height:36px;padding:2px;border:0;background:none';
    pick.addEventListener('change', () => { colorFor[tool] = pick.value; if (tool !== 'highlighter') colorFor.pen = colorFor.fountain = colorFor.line = pick.value; renderColors(); });
    colorGroup.append(pick);
  }
  function renderSizes() {
    sizeGroup.replaceChildren();
    SIZES_MM[tool].forEach((mm, i) => {
      const b = button(['Fine', 'Medium', 'Bold'][i] + (tool === 'eraser' ? ' eraser' : ' line'), () => { sizeIndex = i; renderSizes(); }, {text: '', cls: 'nb-size', pressed: sizeIndex === i});
      const dot = el('i'); const d = [4, 7, 11][i] + 'px'; dot.style.width = dot.style.height = d; b.append(dot); sizeGroup.append(b);
    });
  }
  function setFinger(on) {
    finger = on; fingerBtn.setAttribute('aria-pressed', String(on)); root.classList.toggle('nb-finger', on);
    try { localStorage.setItem(FINGER_KEY, on ? '1' : '0'); } catch {}
  }
  setTool('pen'); setFinger(finger);
  let twoFinger = null;
  const centroid = ev => { const t = [...ev.touches]; return [t.reduce((a, x) => a + x.clientX, 0) / t.length, t.reduce((a, x) => a + x.clientY, 0) / t.length]; };
  root.addEventListener('touchstart', ev => {
    if (finger && ev.touches.length >= 2 && ![...ev.touches].some(t => t.touchType === 'stylus')) { if (inking?.touch) inking.cancel(); twoFinger = centroid(ev); }
  }, {passive: false});
  root.addEventListener('touchmove', ev => {
    if (twoFinger && ev.touches.length >= 2) { const c = centroid(ev); scroller.scrollBy(twoFinger[0] - c[0], twoFinger[1] - c[1]); twoFinger = c; ev.preventDefault(); return; }
    if (inking || finger || [...ev.changedTouches].some(t => t.touchType === 'stylus')) ev.preventDefault();
  }, {passive: false});
  root.addEventListener('touchend', ev => { if (ev.touches.length < 2) twoFinger = null; });

  // ---- pages
  function makeView(entry) {
    const wrap = el('div', null, 'nb-page'), canvas = el('canvas'), no = el('div', '', 'nb-no');
    canvas.setAttribute('role', 'img');
    wrap.append(canvas); entry.view = {wrap, canvas, no, painted: false};
    attachInk(entry);
    return entry;
  }
  function numberPages() {
    entries.forEach((e, i) => { e.view.no.textContent = `Page ${i + 1} of ${entries.length}`; e.view.canvas.setAttribute('aria-label', `Page ${i + 1} of ${entries.length}, ${TEMPLATES.find(t => t[0] === e.page.style.template)?.[1] || 'page'}`); e.view.wrap.classList.toggle('nb-current', i === current && entries.length > 1); });
    pageCount.textContent = `${Math.min(current + 1, entries.length)} / ${entries.length}`;
  }
  function rebuild() {
    root.replaceChildren(...entries.flatMap(e => [e.view.wrap, e.view.no]), hoverDot);
    numberPages(); layout();
  }
  const dpr = () => Math.min(2, devicePixelRatio || 1);
  function cssWidth(page) {
    const avail = Math.max(200, (scroller.clientWidth || element.clientWidth || 600) - 24);
    const byWidth = Math.min(avail, 900);
    if (fit === 'width') return byWidth;
    const availH = Math.max(240, (scroller.clientHeight || innerHeight) - 50);
    return Math.min(byWidth, availH * page.mm[0] / page.mm[1]);
  }
  function layout() {
    for (const e of entries) {
      const w = Math.round(cssWidth(e.page)), h = Math.round(w * e.page.mm[1] / e.page.mm[0]);
      if (e.view.w !== w || e.view.h !== h) { e.view.w = w; e.view.h = h; e.view.wrap.style.width = w + 'px'; e.view.wrap.style.height = h + 'px'; e.view.painted = false; }
    }
    paintVisible();
  }
  // Only pages on or near the screen keep pixels, so long notebooks stay light on iPad memory.
  function paintVisible() {
    const view = scroller.getBoundingClientRect();
    for (const e of entries) {
      const r = e.view.wrap.getBoundingClientRect(), near = r.bottom > view.top - view.height && r.top < view.bottom + view.height;
      if (near && !e.view.painted) paint(e);
      else if (!near && e.view.painted) { e.view.canvas.width = e.view.canvas.height = 0; e.view.painted = false; }
    }
  }
  function paint(e) {
    const c = e.view.canvas, scale = dpr();
    c.width = Math.round(e.view.w * scale); c.height = Math.round(e.view.h * scale);
    const ctx = c.getContext('2d');
    ctx.setTransform(c.width / e.page.mm[0], 0, 0, c.height / e.page.mm[1], 0, 0);
    drawPaper(ctx, e.page);
    if (e.page.baseImage) ctx.drawImage(e.page.baseImage, 0, 0, e.page.mm[0], e.page.mm[1]);
    for (const s of e.page.strokes) drawStroke(ctx, s);
    e.view.painted = true;
  }
  function pageContext(e) {
    const c = e.view.canvas; if (!e.view.painted) paint(e);
    const ctx = c.getContext('2d'); ctx.setTransform(c.width / e.page.mm[0], 0, 0, c.height / e.page.mm[1], 0, 0); return ctx;
  }
  function updateCurrent() {
    const view = scroller.getBoundingClientRect(); let best = current, area = -1;
    entries.forEach((e, i) => { const r = e.view.wrap.getBoundingClientRect(); const a = Math.max(0, Math.min(r.bottom, view.bottom) - Math.max(r.top, view.top)); if (a > area) { area = a; best = i; } });
    if (best !== current) { current = best; numberPages(); }
  }
  function scrollToPage(i) { const e = entries[i]; if (!e) return; current = i; numberPages(); e.view.wrap.scrollIntoView({block: 'start'}); paintVisible(); }
  const onScroll = () => { paintVisible(); updateCurrent(); };
  scroller.addEventListener('scroll', onScroll, {passive: true});
  const resize = new ResizeObserver(() => layout()); resize.observe(scroller);

  // ---- ink
  function attachInk(entry) {
    const wrap = entry.view.wrap;
    let active = null, live = null, last = null, pointer = null;
    // Apple Pencil must not scroll the page; fingers scroll unless finger drawing is on.
    // Apple Pencil never scrolls; a palm anywhere in the notebook does not scroll while a stroke is being drawn.
    wrap.addEventListener('touchstart', ev => { if ([...ev.changedTouches].some(t => t.touchType === 'stylus') || inking || finger && ev.touches.length < 2) ev.preventDefault(); }, {passive: false});
    const toMm = ev => { const r = wrap.getBoundingClientRect(); return [(ev.clientX - r.left) / r.width * entry.page.mm[0], (ev.clientY - r.top) / r.height * entry.page.mm[1]]; };
    // Pressure always shapes the pen. Apple Pencil tilt widens the line a little when the pencil is laid low, as a real
    // nib does. The fountain pen has a broad nib: the line is wide across the nib and thin along it. The nib turns with
    // the barrel (Apple Pencil Pro roll, reported as "twist" where Safari supports it), otherwise with the pencil's tilt
    // direction, otherwise it stays at a 45° calligraphy angle.
    const width = (ev, from) => {
      const base = SIZES_MM[tool][sizeIndex];
      if (tool !== 'pen' && tool !== 'fountain') return base;
      const pen = ev.pointerType === 'pen', p = pen ? (ev.pressure || .5) : .5;
      const tilt = pen ? Math.min(1, Math.hypot(ev.tiltX || 0, ev.tiltY || 0) / 60) : 0;
      let w = base * (.55 + .9 * p) * (1 + .35 * tilt * tilt);
      if (tool === 'fountain') {
        const nib = pen && ev.twist ? ev.twist * Math.PI / 180 : pen && (ev.tiltX || ev.tiltY) ? Math.atan2(ev.tiltY, ev.tiltX) + Math.PI / 2 : Math.PI / 4;
        const [x, y] = toMm(ev), dir = from ? Math.atan2(y - from[1], x - from[0]) : nib + Math.PI / 2;
        w *= .25 + .75 * Math.abs(Math.sin(dir - nib));
      }
      return Math.round(Math.max(.08, w) * 100) / 100;
    };
    // Hover: a dot the size and colour of the nib shows where the pencil will land (Apple Pencil hover, or a mouse).
    const hover = ev => {
      if (ev.buttons || pointer != null || !editable || entry.locked || (ev.pointerType !== 'pen' && ev.pointerType !== 'mouse')) { hoverDot.hidden = true; return; }
      const mm = tool === 'eraser' ? SIZES_MM.eraser[sizeIndex] : tool === 'pen' || tool === 'fountain' ? SIZES_MM[tool][sizeIndex] : SIZES_MM[tool][sizeIndex];
      const px = Math.max(4, mm * wrap.clientWidth / entry.page.mm[0]);
      hoverDot.hidden = false; hoverDot.classList.toggle('nb-erase', tool === 'eraser');
      Object.assign(hoverDot.style, {left: ev.clientX + 'px', top: ev.clientY + 'px', width: px + 'px', height: px + 'px', background: tool === 'eraser' ? 'none' : colorFor[tool], opacity: tool === 'highlighter' ? '.5' : '.85'});
    };
    wrap.addEventListener('pointermove', hover);
    wrap.addEventListener('pointerleave', () => { hoverDot.hidden = true; });
    const overlay = () => {
      if (live) return live;
      live = el('canvas'); live.width = entry.view.canvas.width; live.height = entry.view.canvas.height; wrap.append(live);
      return live;
    };
    const clearOverlay = () => { live?.remove(); live = null; };
    const drawOverlay = () => {
      const c = overlay(), ctx = c.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, c.width, c.height);
      ctx.setTransform(c.width / entry.page.mm[0], 0, 0, c.height / entry.page.mm[1], 0, 0);
      drawStroke(ctx, active);
    };
    function erase(x, y) {
      const r = SIZES_MM.eraser[sizeIndex] / 2, removed = [];
      entry.page.strokes = entry.page.strokes.filter((s, i) => { if (strokeHits(s, x, y, r)) { removed.push({index: i, stroke: s}); return false; } return true; });
      if (removed.length) { active.removed.push(removed); paint(entry); } // one group per pass, so undo can put them back in order
    }
    const cancel = () => { // drop the stroke in progress (a palm or a two-finger scroll started it)
      if (active && !active.erase) paint(entry);
      active = null; pointer = null; clearOverlay(); inking = null;
    };
    wrap.addEventListener('pointerdown', ev => {
      if (!editable) return;
      if (ev.pointerType === 'pen') penSeen = true;
      // Once a Pencil has been used, fingers never ink (palm rejection), even with finger drawing on.
      if (ev.pointerType === 'touch' && (!finger || penSeen || twoFinger)) return;
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      if (inking) { if (ev.pointerType === 'pen' && inking.touch) inking.cancel(); else return; } // the Pencil takes over from a palm
      if (entry.locked) { onError(Error('This page was saved without its ink, so it can only be viewed. Add a page to keep writing.')); return; }
      if (entry.page.strokes.length >= MAX_STROKES && tool !== 'eraser') { onError(Error('This page is full. Add a page to keep writing.')); return; }
      ev.preventDefault(); pointer = ev.pointerId; hoverDot.hidden = true; try { wrap.setPointerCapture?.(ev.pointerId); } catch {}
      inking = {cancel, touch: ev.pointerType === 'touch'};
      if (entries.indexOf(entry) !== current) { current = entries.indexOf(entry); numberPages(); }
      const [x, y] = toMm(ev);
      if (tool === 'eraser') { active = {erase: true, removed: []}; erase(x, y); return; }
      active = {tool, color: colorFor[tool], opacity: tool === 'highlighter' ? .35 : 1, points: [x, y, width(ev)]};
      last = [x, y];
      if (tool === 'pen' || tool === 'fountain') drawStroke(pageContext(entry), active); else drawOverlay();
    });
    wrap.addEventListener('pointermove', ev => {
      if (ev.pointerId !== pointer || !active) return;
      ev.preventDefault();
      const merged = ev.getCoalescedEvents?.(), events = merged?.length ? merged : [ev];
      if (active.erase) { for (const e of events) erase(...toMm(e)); return; }
      if (active.tool === 'line') { const [x, y] = toMm(ev); active.points = [...active.points.slice(0, 3), x, y, active.points[2]]; drawOverlay(); return; }
      const before = active.points.length / 3;
      for (const e of events) {
        const [x, y] = toMm(e);
        if (Math.hypot(x - last[0], y - last[1]) < .15) continue;
        active.points.push(Math.round(x * 100) / 100, Math.round(y * 100) / 100, width(e, last)); last = [x, y];
      }
      if (active.tool === 'pen' || active.tool === 'fountain') drawStroke(pageContext(entry), active, Math.max(1, before - 1)); else drawOverlay();
    });
    const end = ev => {
      if (ev.pointerId !== pointer) return;
      pointer = null; inking = null;
      const done = active; active = null; clearOverlay();
      if (!done) return;
      if (done.erase) { if (done.removed.length) commit({type: 'erase', entry, removed: done.removed}); return; }
      if (done.points.length < 6) done.points.push(done.points[0] + .01, done.points[1], done.points[2]); // a dot
      entry.page.strokes.push(done);
      if (done.tool !== 'pen' && done.tool !== 'fountain') drawStroke(pageContext(entry), done);
      commit({type: 'add', entry, stroke: done});
    };
    wrap.addEventListener('pointerup', end); wrap.addEventListener('pointercancel', end);
  }

  // ---- history and saving
  function commit(step) { history.push(step); redo.length = 0; changed(step.entry); refreshHistory(); }
  function refreshHistory() { undoBtn.disabled = !history.length; redoBtn.disabled = !redo.length; }
  function apply(step, back) {
    const e = step.entry;
    if (step.type === 'add') { if (back) e.page.strokes.splice(e.page.strokes.lastIndexOf(step.stroke), 1); else e.page.strokes.push(step.stroke); }
    else if (step.type === 'erase') {
      // Later passes are undone first; within a pass the positions are ascending in the list as it was then.
      if (back) for (const group of [...step.removed].reverse()) for (const r of group) e.page.strokes.splice(r.index, 0, r.stroke);
      else { const gone = new Set(step.removed.flat().map(r => r.stroke)); e.page.strokes = e.page.strokes.filter(s => !gone.has(s)); }
    } else if (step.type === 'style') { e.page.style = back ? step.from.style : step.to.style; e.page.mm = back ? step.from.mm : step.to.mm; e.page.date = back ? step.from.date : step.to.date; layout(); }
    if (entries.includes(e)) { paint(e); changed(e); }
  }
  function undo() { const s = history.pop(); if (!s) return; apply(s, true); redo.push(s); refreshHistory(); }
  function redoStep() { const s = redo.pop(); if (!s) return; apply(s, false); history.push(s); refreshHistory(); }
  let timer = 0, syncing = Promise.resolve();
  function changed(entry) { if (entry) { entry.dirty = true; entry.gen = (entry.gen || 0) + 1; } clearTimeout(timer); timer = setTimeout(() => sync().catch(onError), 1500); }
  function documentNow() {
    return {type: 'doc', content: entries.map(e => ({type: 'figure', attrs: {assetId: e.asset.id, alt: PAGE_ALT, width: 100, align: 'center'}}))};
  }
  // A page is marked clean only once its picture was made from exactly the ink it has now. If making the picture fails
  // (an iPad low on memory), the page stays dirty and its last good picture is kept, so nothing is lost or locked.
  async function flushPages() {
    for (const [i, e] of entries.entries()) if (e.dirty || !e.asset) {
      const gen = e.gen || 0;
      try { const asset = await pageAsset(e.page); e.asset = asset; if ((e.gen || 0) === gen) e.dirty = false; }
      catch (error) { if (!e.asset) throw Error(`Page ${i + 1} could not be saved yet: ${error.message}`); onError(error); }
    }
    return {document: documentNow(), assets: entries.map(e => e.asset)};
  }
  // Every save runs one after another, so a later save never sends older pictures.
  function queue(job) { const run = syncing.catch(() => {}).then(job); syncing = run.then(() => {}, () => {}); return run; }
  function sync() {
    clearTimeout(timer);
    return queue(async () => { if (destroyed) return; const r = await flushPages(); if (!destroyed) onChange?.(r.document, r.assets); });
  }
  const onHide = () => { if ((document.visibilityState === 'hidden') && entries.some(e => e.dirty)) sync().catch(onError); };
  document.addEventListener('visibilitychange', onHide); addEventListener('pagehide', onHide);

  // ---- page operations
  function addPage(at = current + 1, style = styles.current) {
    const prev = entries[current]?.page;
    const entry = makeView({page: newPage(style, todayISO()), asset: null, dirty: true});
    void prev;
    entries.splice(at, 0, entry); current = at; rebuild(); changed(); scrollToPage(at);
    return entry;
  }
  function movePage(i, d) { const j = i + d; if (j < 0 || j >= entries.length) return; [entries[i], entries[j]] = [entries[j], entries[i]]; current = j; rebuild(); changed(); }
  function deletePage(i) {
    if (entries.length === 1) { alert('A notebook keeps at least one page. Delete the note itself to remove it.'); return false; }
    if ((entries[i].page.strokes.length || entries[i].page.baseImage) && !confirm(`Delete page ${i + 1}? Its writing will be removed from this note.`)) return false;
    entries.splice(i, 1); current = Math.min(i, entries.length - 1);
    for (let k = history.length - 1; k >= 0; k--) if (!entries.includes(history[k].entry)) history.splice(k, 1);
    redo.length = 0; refreshHistory(); rebuild(); changed(); return true;
  }
  function setPageStyle(i, style, date) {
    const e = entries[i]; if (!e) return;
    if (e.locked) { onError(Error('This page was saved without its ink, so its paper cannot be changed.')); return; }
    const from = {style: e.page.style, mm: e.page.mm, date: e.page.date}, s = cleanStyle(style);
    const to = {style: s, mm: [...SIZES[s.size]], date: date || e.page.date};
    e.page.style = to.style; e.page.mm = to.mm; e.page.date = to.date;
    history.push({type: 'style', entry: e, from, to}); redo.length = 0; refreshHistory();
    styles.current = s; saveStyles(styles);
    layout(); paint(e); changed(e); numberPages();
  }

  // ---- pop-up panels
  let pop = null;
  function closePanels() { const was = !!pop; pop?.remove(); pop = null; document.removeEventListener('pointerdown', outside, true); return was; }
  function outside(ev) { if (pop && !pop.contains(ev.target) && !tools.contains(ev.target)) closePanels(); }
  function openPanel(anchor, title) {
    closePanels();
    pop = el('div', null, 'nb-pop'); pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', title);
    const h = el('h3', title); pop.append(h);
    (element.closest('dialog') || document.body).append(pop);
    const r = anchor.getBoundingClientRect();
    const panel = pop; requestAnimationFrame(() => { if (!panel.isConnected) return; const w = panel.offsetWidth; panel.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left)) + 'px'; panel.style.top = Math.min(r.bottom + 6, Math.max(8, innerHeight - panel.offsetHeight - 8)) + 'px'; });
    setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
    return pop;
  }
  function thumb(page, w = 72) {
    const c = el('canvas'); c.width = w * 2; c.height = Math.round(w * 2 * page.mm[1] / page.mm[0]);
    const ctx = c.getContext('2d'); ctx.scale(c.width / page.mm[0], c.height / page.mm[1]); drawPaper(ctx, page);
    if (page.baseImage) ctx.drawImage(page.baseImage, 0, 0, page.mm[0], page.mm[1]);
    for (const s of page.strokes || []) drawStroke(ctx, s);
    return c;
  }
  function paperPanel() {
    const e = entries[current], p = openPanel(paperBtn, `Paper for page ${current + 1}`);
    const date = el('input'); date.type = 'date'; date.value = e.page.date || todayISO(); date.setAttribute('aria-label', 'Date printed on the page');
    const size = el('select'); size.setAttribute('aria-label', 'Page size'); for (const k of Object.keys(SIZES)) size.add(new Option(k, k)); size.value = e.page.style.size;
    const form = el('div', null, 'nb-form'); form.append(el('label', 'Date'), date, el('label', 'Size'), size); p.append(form);
    const choose = style => { setPageStyle(current, {...style, size: style.name ? style.size : size.value}, date.value || todayISO()); closePanels(); };
    p.append(el('h4', 'Page types'));
    const grid = el('div', null, 'nb-thumbs');
    for (const [id, label] of TEMPLATES) {
      const style = {...defaultStyle(id), size: size.value}, b = el('button', null, 'nb-thumb'); b.type = 'button';
      b.setAttribute('aria-label', label); b.setAttribute('aria-current', String(!e.page.style.name && e.page.style.template === id));
      b.append(thumb({...newPage(style, date.value || todayISO()), strokes: []}), el('span', label)); b.addEventListener('click', () => choose(style)); grid.append(b);
    }
    p.append(grid);
    if (styles.custom.length) {
      p.append(el('h4', 'My styles'));
      const mine = el('div', null, 'nb-thumbs');
      for (const s of styles.custom) {
        const b = el('button', null, 'nb-thumb'); b.type = 'button'; b.setAttribute('aria-label', 'Style ' + s.name); b.setAttribute('aria-current', String(e.page.style.name === s.name));
        b.append(thumb(newPage(s, date.value || todayISO())), el('span', s.name)); b.addEventListener('click', () => choose(s)); mine.append(b);
      }
      p.append(mine);
    }
    const acts = el('div', null, 'nb-actions');
    acts.append(button('New style', () => styleEditor(null), {text: 'New style…', cls: 'nb-btn'}));
    if (styles.custom.length) acts.append(button('Edit my styles', () => styleList(), {text: 'Edit my styles…', cls: 'nb-btn'}));
    p.append(acts);
  }
  function styleList() {
    const p = openPanel(paperBtn, 'My styles');
    for (const s of styles.custom) {
      const row = el('div', null, 'nb-actions');
      row.append(el('span', s.name), button('Edit ' + s.name, () => styleEditor(s), {text: 'Edit', cls: 'nb-btn'}), button('Delete ' + s.name, () => {
        if (!confirm(`Delete the style “${s.name}”? Pages already using it keep their look.`)) return;
        styles.custom = styles.custom.filter(x => x !== s); saveStyles(styles); styleList();
      }, {text: 'Delete', cls: 'nb-btn'}));
      p.append(row);
    }
  }
  function styleEditor(existing) {
    const base = existing || {...entries[current].page.style}, p = openPanel(paperBtn, existing ? 'Edit style' : 'New style');
    const form = el('div', null, 'nb-form');
    const field = (label, input) => { const l = el('label', label), id = 'nb-f-' + Math.random().toString(36).slice(2); input.id = id; l.htmlFor = id; form.append(l, input); return input; };
    const input = (type, value, extra = {}) => { const i = el('input'); i.type = type; i.value = value; Object.assign(i, extra); return i; };
    const name = field('Name', input('text', existing?.name || '', {maxLength: 60, placeholder: 'e.g. My meeting page'}));
    const tpl = field('Page type', el('select')); for (const [id, label] of TEMPLATES) tpl.add(new Option(label, id)); tpl.value = base.template;
    const size = field('Size', el('select')); for (const k of Object.keys(SIZES)) size.add(new Option(k, k)); size.value = base.size;
    const spacing = field('Line spacing (mm)', input('number', base.spacing, {min: 3, max: 20, step: .1, inputMode: 'decimal'}));
    const margin = field('Left margin line (mm, 0 = none)', input('number', base.margin, {min: 0, max: 80, step: 1, inputMode: 'decimal'}));
    const top = field('Space at top (mm)', input('number', base.top, {min: 0, max: 80, step: 1, inputMode: 'decimal'}));
    const columns = field('Columns', el('select')); for (const n of [1, 2, 3]) columns.add(new Option(String(n), String(n))); columns.value = String(base.columns);
    const header = field('Date line at top', input('checkbox', '', {checked: base.header}));
    const line = field('Line colour', input('color', base.line));
    const accent = field('Margin colour', input('color', base.accent));
    const paper = field('Paper', el('select')); for (const [v, l] of [['#ffffff', 'White'], ['#fbf6e9', 'Cream'], ['#f3f4f2', 'Light grey']]) paper.add(new Option(l, v)); paper.value = ['#ffffff', '#fbf6e9', '#f3f4f2'].includes(base.paper) ? base.paper : '#ffffff';
    p.append(form);
    const preview = el('div'); preview.style.cssText = 'display:flex;justify-content:center;margin-top:10px';
    const read = () => cleanStyle({name: name.value, template: tpl.value, size: size.value, spacing: Number(spacing.value), margin: Number(margin.value), top: Number(top.value), columns: Number(columns.value), header: header.checked, line: line.value, accent: accent.value, paper: paper.value});
    const show = () => { const c = thumb(newPage(read()), 120); c.style.width = '120px'; preview.replaceChildren(c); };
    form.addEventListener('input', show); form.addEventListener('change', show); show(); p.append(preview);
    const acts = el('div', null, 'nb-actions');
    acts.append(button('Save style and use it on this page', () => {
      const s = read(); if (!s.name) { name.focus(); name.setCustomValidity('Give the style a name.'); name.reportValidity(); name.setCustomValidity(''); return; }
      styles.custom = styles.custom.filter(x => x.name !== s.name && x !== existing); styles.custom.push(s); styles.custom.sort((a, b) => a.name.localeCompare(b.name));
      saveStyles(styles); setPageStyle(current, s); closePanels();
    }, {text: 'Save and use', cls: 'nb-btn'}), button('Cancel', () => closePanels(), {text: 'Cancel', cls: 'nb-btn'}));
    p.append(acts); name.focus();
  }
  function pagesPanel() {
    const p = openPanel(pagesBtn, 'Pages'), grid = el('div', null, 'nb-thumbs');
    entries.forEach((e, i) => {
      const card = el('div', null, 'nb-pagecard'), open = el('button', null, 'nb-thumb'); open.type = 'button';
      open.setAttribute('aria-label', `Go to page ${i + 1}`); open.setAttribute('aria-current', String(i === current));
      open.append(thumb(e.page), el('span', `Page ${i + 1}`)); open.addEventListener('click', () => { closePanels(); scrollToPage(i); });
      const row = el('div', null, 'nb-row');
      const up = button(`Move page ${i + 1} earlier`, () => { movePage(i, -1); pagesPanel(); }, {text: '←'}); up.disabled = i === 0;
      const down = button(`Move page ${i + 1} later`, () => { movePage(i, 1); pagesPanel(); }, {text: '→'}); down.disabled = i === entries.length - 1;
      const del = button(`Delete page ${i + 1}`, () => { if (deletePage(i)) pagesPanel(); }, {text: '🗑'});
      row.append(up, down, del); card.append(open, row); grid.append(card);
    });
    p.append(grid);
    const acts = el('div', null, 'nb-actions'); acts.append(button('Add a page at the end', () => { closePanels(); addPage(entries.length); }, {text: '+ Page at the end', cls: 'nb-btn'})); p.append(acts);
  }

  // ---- keyboard: undo and redo
  const onKey = ev => {
    if (!(ev.metaKey || ev.ctrlKey) || ev.key.toLowerCase() !== 'z' || ev.target.closest?.('input,textarea,select,[contenteditable=true]')) return;
    if (!element.isConnected) return;
    ev.preventDefault(); ev.shiftKey ? redoStep() : undo();
  };
  document.addEventListener('keydown', onKey);

  // ---- load the pages
  const ready = (async () => {
    for (const node of (doc?.content || []).filter(n => n.type === 'figure')) {
      const asset = byId.get(node.attrs.assetId);
      let page = asset ? await readNotebookPage(asset.blob) : null, locked = false;
      if (!page) {
        // A page without a readable ink record (damaged, or saved by a newer version) is shown as its picture and
        // kept exactly as it is: it can be viewed, moved or deleted, but not written on, so it is never re-saved.
        page = newPage({...defaultStyle('blank')}); locked = true;
        if (asset?.blob) try { page.baseImage = await createImageBitmap(asset.blob); page.mm = [148, Math.round(148 * page.baseImage.height / page.baseImage.width * 100) / 100]; } catch {}
      }
      if (!asset) continue; // nothing to show or keep
      entries.push(makeView({page, asset, dirty: false, locked}));
    }
    if (!entries.length) entries.push(makeView({page: newPage(styles.current), asset: null, dirty: true}));
    rebuild(); refreshHistory();
  })().catch(onError);

  return {
    // Reading also brings the device draft up to date, so a read never leaves the autosave behind.
    async read() { await ready; clearTimeout(timer); return queue(async () => { const r = await flushPages(); if (!destroyed) onChange?.(r.document, r.assets); return r; }); },
    focus() { entries[current]?.view.wrap.focus?.(); },
    closePanels,
    setEditable(v) { editable = !!v; },
    draw() {}, insertImage() {}, insertLink() {}, insertTable() {},
    pages: () => entries.map(e => e.page),
    destroy() {
      destroyed = true; clearTimeout(timer); closePanels(); resize.disconnect();
      scroller.removeEventListener('scroll', onScroll); document.removeEventListener('keydown', onKey); document.removeEventListener('visibilitychange', onHide);
      for (const e of entries) e.view.canvas.width = e.view.canvas.height = 0;
      element.replaceChildren(); toolbar.replaceChildren();
    },
  };
}
