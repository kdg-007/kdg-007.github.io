// Handwritten notebook (KI-077): a note made only of pages, written with Apple Pencil, a finger or a mouse.
// Each page is saved in the note as a PNG picture, so it shows in any viewer, the reader and exports. The page's
// paper and ink travel inside the PNG in a private chunk ("kiNb"), so the page stays editable stroke by stroke.
// Points are millimetres on paper, so a page looks the same at any screen size or export resolution.
import {p as makeAsset} from './chunk-G42SHEZJ.js';

export const PAGE_ALT = 'KeepIt notebook page.png';
export const SIZES = {A5: [148, 210], A4: [210, 297], A3: [297, 420], A6: [105, 148], B5: [176, 250], Letter: [215.9, 279.4], Legal: [215.9, 355.6]};
// Layer blend modes (the same names in canvas and CSS, so the screen and the saved page agree).
export const BLENDS = [['normal', 'Normal'], ['multiply', 'Multiply'], ['screen', 'Screen'], ['overlay', 'Overlay'], ['darken', 'Darken'], ['lighten', 'Lighten'], ['difference', 'Difference'], ['exclusion', 'Exclusion'], ['hue', 'Hue'], ['saturation', 'Saturation'], ['color', 'Colour'], ['luminosity', 'Luminosity']];
const BLEND_SET = new Set(BLENDS.map(b => b[0]));
// Built-in page types. Users save their own named styles on top of these.
export const TEMPLATES = [
  ['blank', 'Blank'], ['ruled', 'Ruled'], ['margin', 'Ruled with margin'], ['grid', 'Grid'], ['dots', 'Dots'],
  ['cornell', 'Cornell notes'], ['todo', 'To-do list'], ['meeting', 'Meeting notes'],
  ['daily', 'Daily planner'], ['weekly', 'Weekly planner'], ['monthly', 'Monthly calendar'],
];
export const DATED = new Set(['daily', 'weekly', 'monthly', 'meeting', 'todo']);
const SPACING = {ruled: 7.1, margin: 7.1, grid: 5, dots: 5, cornell: 7.1, todo: 8.5, meeting: 7.1, daily: 7.1, weekly: 6, monthly: 6, blank: 7.1};
export function defaultStyle(template = 'ruled') {
  return {template, size: 'A5', landscape: false, spacing: SPACING[template] ?? 7.1, margin: template === 'margin' ? 22 : 0, top: 0, columns: 1, header: false, line: '#a9bdc8', accent: '#d98282', paper: '#ffffff'};
}
const isColor = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const num = (v, lo, hi, d) => Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d;
export function cleanStyle(s = {}) {
  const base = defaultStyle(TEMPLATES.some(t => t[0] === s.template) ? s.template : 'ruled');
  const size = Object.hasOwn(SIZES, s.size) ? s.size : 'A5';
  return {template: base.template, size, landscape: !!s.landscape, spacing: num(s.spacing, 3, 20, base.spacing), margin: num(s.margin, 0, 80, base.margin), top: num(s.top, 0, 80, 0),
    columns: Math.round(num(s.columns, 1, 3, 1)), header: !!s.header, line: isColor(s.line) ? s.line : base.line, accent: isColor(s.accent) ? s.accent : base.accent, paper: isColor(s.paper) ? s.paper : base.paper,
    ...(typeof s.name === 'string' && s.name.trim() ? {name: s.name.trim().slice(0, 60)} : {})};
}
export function todayISO(d = new Date()) { return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); }
export function sizeMm(style) { const [w, h] = SIZES[style.size] || SIZES.A5; return style.landscape ? [h, w] : [w, h]; }
// A new page starts with two layers: a sketch layer below and a writing layer above.
export function newLayer(id, name, kind) { return {id, name, visible: true, opacity: 1, blend: 'normal', ...(kind === 'paint' ? {kind} : {})}; }
export function newPage(style = defaultStyle(), date = todayISO(), {layers} = {}) {
  const s = cleanStyle(style);
  return {version: 1, kind: 'keepit-notebook-page', mm: sizeMm(s), style: s, date, layers: layers || [newLayer(0, 'Sketch'), newLayer(1, 'Writing')], images: [], strokes: []};
}
function cleanLayers(list) {
  const seen = new Set(), out = [];
  for (const l of Array.isArray(list) ? list : []) {
    if (!Number.isInteger(l?.id) || l.id < 0 || seen.has(l.id) || out.length >= 64) continue;
    seen.add(l.id);
    const layer = {id: l.id, name: typeof l.name === 'string' && l.name.trim() ? l.name.trim().slice(0, 60) : 'Layer ' + (out.length + 1), visible: l.visible !== false, opacity: num(l.opacity, 0, 1, 1), blend: BLEND_SET.has(l.blend) ? l.blend : 'normal'};
    if (isPaintLayer(l)) { layer.kind = 'paint'; const url = paintUrl(l); if (url && PAINT_URL.test(url) && url.length < 24e6) layer.paint = url; }
    out.push(layer);
  }
  return out.length ? out : [newLayer(0, 'Layer 1')];
}

// ---- Saving pages inside PNG files ------------------------------------------------------------
const chunkType = new TextEncoder().encode('kiNb');
function crc32(bytes) {
  let value = 0xffffffff;
  for (const byte of bytes) { value ^= byte; for (let i = 0; i < 8; i++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0); }
  return (value ^ 0xffffffff) >>> 0;
}
const round = v => Math.round(v * 100) / 100;
// Only what is needed to redraw the page is kept: tool, colour, opacity, the pencil's grain or the blender's strength,
// and [x, y, width(, opacity)] in millimetres.
// Layers keep their name, visibility, opacity and blend mode; each stroke and picture names its layer. Pictures on a
// layer (a captured PDF region, a sketchbook layer that was already pixels) keep their own PNG and size in millimetres.
export function pageRecord(page) {
  return {version: 1, kind: 'keepit-notebook-page', mm: page.mm.map(round), style: cleanStyle(page.style), date: page.date,
    layers: cleanLayers(page.layers),
    images: (page.images || []).map(i => ({layer: i.layer, x: round(i.x), y: round(i.y), w: round(i.w), h: round(i.h), ...(i.rot ? {rot: Math.round(i.rot * 10) / 10} : {}), src: i.src})),
    strokes: page.strokes.map(s => ({tool: s.tool, color: s.color, opacity: round(s.opacity), points: s.points.map(round), ...(s.layer ? {layer: s.layer} : {}),
      ...(s.stride === 4 ? {stride: 4} : {}), ...(Number.isFinite(s.grain) ? {grain: round(s.grain)} : {}), ...(Number.isFinite(s.strength) ? {strength: round(s.strength)} : {})}))};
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
    && Array.isArray(p.strokes) && p.strokes.length <= 20000 && p.strokes.every(s => {
      const st = s.stride === undefined ? 3 : s.stride;
      return ['pen', 'technical', 'fountain', 'pencil', 'marker', 'highlighter', 'line', 'erase', 'blend'].includes(s.tool) && isColor(s.color) && Number.isFinite(s.opacity)
        && (st === 3 || st === 4) && ['grain', 'strength'].every(k => s[k] === undefined || Number.isFinite(s[k]) && s[k] >= 0 && s[k] <= 1)
        && (s.layer === undefined || Number.isInteger(s.layer) && s.layer >= 0)
        && Array.isArray(s.points) && s.points.length >= st && s.points.length % st === 0 && s.points.every(Number.isFinite);
    })
    && (p.images === undefined || Array.isArray(p.images) && p.images.length <= 200 && p.images.every(i => Number.isInteger(i.layer) && ['x', 'y', 'w', 'h'].every(k => Number.isFinite(i[k])) && i.w > 0 && i.h > 0 && (i.rot === undefined || Number.isFinite(i.rot)) && typeof i.src === 'string' && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(i.src)))
    && (p.layers === undefined || Array.isArray(p.layers));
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
        // pages saved before layers had one layer: every stroke goes to it
        if (validPage(p)) return {...p, layers: cleanLayers(p.layers || [newLayer(0, 'Layer 1')]), images: p.images || [], style: cleanStyle(p.style), date: typeof p.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.date) ? p.date : todayISO()};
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
// ---- Ink ---------------------------------------------------------------------------------------
// Strokes are kept as lines on paper in millimetres, never as pixels, so they are drawn again sharply at any zoom and
// any export resolution. points: [x, y, width] per point (pencil strokes add opacity: stride 4).
// Pen-like tools are drawn as one filled outline whose edges follow the width at each point, with round ends: smooth
// at any magnification, with no beads where pieces overlap. Ink lives on its own layer above the paper, so the eraser
// and the blender work on ink only.
export const INK_TOOLS = ['pen', 'technical', 'fountain', 'pencil', 'marker', 'highlighter', 'line', 'erase', 'blend'];
const strideOf = s => s.stride === 4 ? 4 : 3;
// ---- How ink is laid down ----------------------------------------------------------------------------------
// A stroke is the sweep of its nib along a smoothed path: for each step, the outline around the nib at both ends.
// Every piece winds the same way, so filling them together gives one solid shape with no holes where the stroke
// turns back on itself, and one fill means a see-through stroke never darkens where it crosses itself.
const NIBS = {
  round: null,
  chisel: {angle: 78 * Math.PI / 180, ratio: .26, power: 6},  // highlighter: a broad flat tip held upright
  bullet: {angle: 55 * Math.PI / 180, ratio: .62, power: 2.6}, // marker: a firm, slightly flattened rounded tip
};
// The nib's outline as a unit polygon (vertices in order around it), more vertices for bigger nibs.
const nibShapes = new Map();
function nibShape(nib, r) {
  const n = Math.max(16, Math.min(72, 2 * Math.ceil(r * 22))), key = (nib ? nib.angle + ':' + nib.ratio : 'round') + ':' + n;
  let v = nibShapes.get(key);
  if (v) return v;
  v = new Float64Array(n * 2);
  const ca = nib ? Math.cos(nib.angle) : 1, sa = nib ? Math.sin(nib.angle) : 0, e = nib ? 2 / nib.power : 1;
  for (let k = 0; k < n; k++) {
    const t = k / n * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
    const u = Math.sign(c) * Math.pow(Math.abs(c), e), w = (nib ? nib.ratio : 1) * Math.sign(s) * Math.pow(Math.abs(s), e);
    v[2 * k] = u * ca - w * sa; v[2 * k + 1] = u * sa + w * ca;
  }
  nibShapes.set(key, v); return v;
}
// One step of the sweep: the back half of the nib at the first point, joined by the two outer edges to the front
// half of the nib at the next. Vertices are always walked in the same order, so every piece winds the same way.
function sweepInto(into, nib, x1, y1, r1, x2, y2, r2) {
  // Each piece is its own small path added to the stroke's: far quicker in browsers than one path of many pieces.
  const path = new Path2D();
  const v = nibShape(nib, Math.max(r1, r2)), n = v.length / 2, dx = x2 - x1, dy = y2 - y1;
  if (Math.hypot(dx, dy) <= Math.abs(r1 - r2) + 1e-6 || (dx === 0 && dy === 0)) {
    const [x, y, r] = r1 >= r2 ? [x1, y1, r1] : [x2, y2, r2];
    path.moveTo(x + v[0] * r, y + v[1] * r); for (let k = 1; k < n; k++) path.lineTo(x + v[2 * k] * r, y + v[2 * k + 1] * r); path.closePath(); into.addPath(path); return;
  }
  let a = 0, b = 0, best = -Infinity, worst = Infinity;
  for (let k = 0; k < n; k++) { const s = v[2 * k] * -dy + v[2 * k + 1] * dx; if (s > best) { best = s; a = k; } if (s < worst) { worst = s; b = k; } }
  const mid = (a + ((b - a + n) % n) / 2) % n | 0;
  if (v[2 * mid] * dx + v[2 * mid + 1] * dy > 0) [a, b] = [b, a]; // walk the first nib round its back
  path.moveTo(x1 + v[2 * a] * r1, y1 + v[2 * a + 1] * r1);
  for (let k = (a + 1) % n; ; k = (k + 1) % n) { path.lineTo(x1 + v[2 * k] * r1, y1 + v[2 * k + 1] * r1); if (k === b) break; }
  for (let k = b; ; k = (k + 1) % n) { path.lineTo(x2 + v[2 * k] * r2, y2 + v[2 * k + 1] * r2); if (k === a) break; }
  path.closePath(); into.addPath(path);
}
// The written points, with gentle curves (Catmull-Rom) filled in between points that are far apart.
// Covers the raw points a..b (inclusive).
function smoothed(p, st, a = 0, b = p.length / st - 1, rScale = 1) {
  const n = p.length / st, X = [], Y = [], R = [], A = [];
  const at = i => Math.max(0, Math.min(n - 1, i)), x = i => p[at(i) * st], y = i => p[at(i) * st + 1];
  // widths eased over neighbouring points, so small pressure jitter gives smooth edges rather than ragged ones
  const w = i => p[at(i) * st + 2] / 2 * rScale, r = i => Math.max(.01, (w(i - 2) + 2 * w(i - 1) + 3 * w(i) + 2 * w(i + 1) + w(i + 2)) / 9), al = i => st === 4 ? p[at(i) * st + 3] : 1;
  for (let i = a; i <= b; i++) {
    X.push(x(i)); Y.push(y(i)); R.push(r(i)); A.push(al(i));
    if (i === b) break;
    const len = Math.hypot(x(i + 1) - x(i), y(i + 1) - y(i)), steps = Math.min(8, Math.floor(len / Math.max(.25, Math.min(r(i), r(i + 1)) * .7)));
    for (let k = 1; k < steps; k++) {
      const t = k / steps, t2 = t * t, t3 = t2 * t;
      const cr = (a, b, c, d) => .5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      X.push(cr(x(i - 1), x(i), x(i + 1), x(i + 2))); Y.push(cr(y(i - 1), y(i), y(i + 1), y(i + 2)));
      R.push(r(i) + (r(i + 1) - r(i)) * t); A.push(al(i) + (al(i + 1) - al(i)) * t);
    }
  }
  return {X, Y, R, A};
}
// Pencil: pressure decides how much of the paper's tooth takes graphite (a light touch catches the high points, a
// firm one fills the valleys). Within one stroke the specks are solid, so where its tones meet, or where it crosses
// itself, nothing doubles up; the stroke as a whole then gets its strength from how hard it was pressed, as one layer,
// so going over an area again still builds the shading up, as graphite does.
const PENCIL_TONES = 6, pencilBand = a => Math.min(PENCIL_TONES, Math.max(1, Math.round(a * PENCIL_TONES)));
const strengths = new WeakMap();
export function pencilStrength(s) {
  const c = strengths.get(s); if (c && c.len === s.points.length) return c.v;
  const st = strideOf(s), p = s.points; let sum = 0, n = 0;
  for (let i = 3; i < p.length; i += st) { sum += st === 4 ? p[i] : 1; n++; }
  const v = Math.min(1, s.opacity) * (.38 + .58 * (n ? sum / n : 1));
  strengths.set(s, {len: p.length, v}); return v;
}
function pencilFill(ctx, path, color, grain, tone) {
  const pat = ctx.createPattern(pencilTile(color, grain, tone), 'repeat');
  pat.setTransform?.(new DOMMatrix().scale(TOOTH_MM / TOOTH_PX)); // the paper's tooth, fixed to the page
  ctx.fillStyle = pat; ctx.fill(path);
}
// the stroke's specks, solid: a denser core and a fringe a little wider where only the high points take graphite
function pencilSpecks(ctx, s, st, shapes) {
  for (const [key, shape] of shapes) { const t = +key.slice(1) / PENCIL_TONES; pencilFill(ctx, shape, s.color, s.grain ?? .6, key[0] === 'c' ? t : Math.max(.06, t * .45)); }
}
// Drawn once per stroke through one small canvas (at most about 2.5 million pixels; a bigger stroke is drawn a little
// softer and scaled up), then laid on the page at the stroke's strength.
let pencilBuf = null;
function drawPencil(ctx, s, st) {
  const p = s.points, m = ctx.getTransform();
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < p.length; i += st) { const r = p[i + 2] * .65 + .3; x0 = Math.min(x0, p[i] - r); y0 = Math.min(y0, p[i + 1] - r); x1 = Math.max(x1, p[i] + r); y1 = Math.max(y1, p[i + 1] + r); }
  const corners = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]);
  const dx = Math.max(0, Math.floor(Math.min(...corners.map(c => c[0])))), dy = Math.max(0, Math.floor(Math.min(...corners.map(c => c[1]))));
  const w = Math.min(ctx.canvas.width, Math.ceil(Math.max(...corners.map(c => c[0])))) - dx, h = Math.min(ctx.canvas.height, Math.ceil(Math.max(...corners.map(c => c[1])))) - dy;
  if (w <= 0 || h <= 0) return;
  const k = Math.min(1, Math.sqrt(2.5e6 / (w * h))), bw = Math.max(1, Math.ceil(w * k)), bh = Math.max(1, Math.ceil(h * k));
  const b = pencilBuf || (pencilBuf = document.createElement('canvas'));
  if (b.width < bw || b.height < bh) { b.width = Math.max(b.width, bw); b.height = Math.max(b.height, bh); }
  const x = b.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, bw, bh);
  x.setTransform(new DOMMatrix([k, 0, 0, k, 0, 0]).multiply(new DOMMatrix([1, 0, 0, 1, -dx, -dy])).multiply(m));
  pencilSpecks(x, s, st, toneShapes(s, st, pencilBand));
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = pencilStrength(s); ctx.drawImage(b, 0, 0, bw, bh, dx, dy, bw / k, bh / k); ctx.restore();
  if (b.width * b.height > 1.5e6) b.width = b.height = 0; // let a big one go (little canvas memory on iPad)
}
// While writing: only the newest part of the line is added to the preview, solid; the preview canvas carries the
// stroke's strength (see live()).
export function drawPencilPiece(ctx, s, from) {
  const st = strideOf(s), p = s.points, n = p.length / st, map = new Map(), tones = new Set();
  if (n === 1) { const t = pencilBand(st === 4 ? p[3] : 1); map.set('c' + t, strokeOutline(p, st, null, null, 0, 0, .85)); map.set('h' + t, strokeOutline(p, st, null, null, 0, 0, 1.12)); }
  else {
    for (let i = from; i <= n - 1; i++) tones.add(pencilBand(st === 4 ? p[i * st + 3] : 1));
    for (const t of tones) for (const [kind, scale] of [['c', .85], ['h', 1.12]]) map.set(kind + t, strokeOutline(p, st, null, a => pencilBand(a) === t, from, n - 1, scale));
  }
  pencilSpecks(ctx, s, st, map);
}
// The pencil's shape per tone, kept with the stroke and extended as it is written (like outlineOf).
const toneCache = new WeakMap();
function toneShapes(s, st, band) {
  const p = s.points, n = p.length / st, alpha = i => st === 4 ? p[i * st + 3] : 1;
  let c = toneCache.get(s);
  if (!c || c.settled > Math.max(0, n - 1) || checksum(p, c.settled * st) !== c.sum) c = {settled: 0, sum: 0, bands: new Map()};
  const add = (map, from, to) => {
    if (n === 1) { map.set('c' + band(alpha(0)), strokeOutline(p, st, null, null, 0, 0, .85)); map.set('h' + band(alpha(0)), strokeOutline(p, st, null, null, 0, 0, 1.12)); return; }
    const tones = new Set(); for (let i = from; i <= to; i++) tones.add(band(alpha(i)));
    for (const t of tones) for (const [kind, scale] of [['c', .85], ['h', 1.12]]) {
      const part = strokeOutline(p, st, null, a => band(a) === t, from, to, scale), key = kind + t;
      if (!map.has(key)) map.set(key, new Path2D()); map.get(key).addPath(part);
    }
  };
  const target = Math.max(0, n - 4);
  if (target > c.settled) { add(c.bands, c.settled, target); c.settled = target; c.sum = checksum(p, target * st); }
  toneCache.set(s, c);
  const all = new Map([...c.bands].map(([t, path]) => [t, new Path2D(path)]));
  add(all, c.settled, n - 1);
  return all;
}
const outlines = new WeakMap();
const SWEPT = new Set(['pen', 'technical', 'fountain', 'marker', 'highlighter']);
const nibFor = tool => tool === 'highlighter' ? NIBS.chisel : tool === 'marker' ? NIBS.bullet : NIBS.round;
// The swept shape of raw segments from..to-1 (segment i joins point i to i+1), optionally only where keep(alpha).
export function strokeOutline(p, stride = 3, nib = null, keep = null, from = 0, to = p.length / stride - 1, rScale = 1) {
  const path = new Path2D(), n = p.length / stride;
  if (!n) return path;
  if (n === 1) { const r = Math.max(.01, p[2] / 2 * rScale); sweepInto(path, nib, p[0], p[1], r, p[0], p[1], r); return path; }
  if (to <= from) return path;
  const {X, Y, R, A} = smoothed(p, stride, from, to, rScale), m = X.length;
  for (let i = 0; i < m - 1; i++) if (!keep || keep((A[i] + A[i + 1]) / 2)) sweepInto(path, nib, X[i], Y[i], R[i], X[i + 1], Y[i + 1], R[i + 1]);
  return path;
}
// Strokes keep their shape between draws. While a stroke is being written only its last few points are shaped again
// (the rest no longer changes), so even a long stroke follows the pen without lag.
const checksum = (p, k) => { let h = 0; for (let i = 0; i < k; i++) h = (h + p[i] * ((i % 13) + 1)) % 1e9; return h; };
function outlineOf(s, st, nib) {
  const p = s.points, n = p.length / st;
  let c = outlines.get(s);
  if (!c || c.nib !== nib || c.settled > Math.max(0, n - 1) || checksum(p, c.settled * st) !== c.sum) c = {nib, settled: 0, sum: 0, path: new Path2D()};
  const target = Math.max(0, n - 4);
  if (target > c.settled) { c.path.addPath(strokeOutline(p, st, nib, null, c.settled, target)); c.settled = target; c.sum = checksum(p, target * st); }
  outlines.set(s, c);
  if (n === 1) return strokeOutline(p, st, nib);
  const full = new Path2D(c.path); full.addPath(strokeOutline(p, st, nib, null, c.settled, n - 1));
  return full;
}
// The paper's tooth for the pencil: a seamless height map (fine bumps, a little fibre along the sheet), anchored to the
// page so the grain never swims. Graphite catches the high points first: a light touch leaves speckles on the tooth,
// pressing harder fills the valleys too, until the line is nearly solid. Tiles are kept per colour, grain and tone.
const TOOTH_PX = 256, TOOTH_MM = 4;
let tooth = null;
function toothMap() {
  if (tooth) return tooth;
  const N = TOOTH_PX, h = new Float32Array(N * N);
  let seed = 11; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const layer = (gx, gy, weight) => {
    const g = Float32Array.from({length: gx * gy}, rand), at = (i, j) => g[((j + gy) % gy) * gx + ((i + gx) % gx)];
    const ease = t => t * t * t * (t * (t * 6 - 15) + 10);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const fx = x / N * gx, fy = y / N * gy, i = Math.floor(fx), j = Math.floor(fy), u = ease(fx - i), v = ease(fy - j);
      const a = at(i, j) + (at(i + 1, j) - at(i, j)) * u, b = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * u;
      h[y * N + x] += (a + (b - a) * v) * weight;
    }
  };
  layer(32, 32, .22); layer(64, 64, .3); layer(128, 128, .3); layer(24, 96, .18); // fine tooth (0.03–0.12 mm), last: fibres
  // even out the heights (rank order) so "cover a fraction c of the paper" means exactly that
  let lo = Infinity, hi = -Infinity; for (const v of h) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const bins = new Uint32Array(4096), bin = v => Math.min(4095, Math.floor((v - lo) / (hi - lo || 1) * 4096));
  for (const v of h) bins[bin(v)]++;
  const cdf = new Float32Array(4096); let run = 0; for (let k = 0; k < 4096; k++) { run += bins[k]; cdf[k] = run / h.length; }
  const even = new Float32Array(N * N); for (let k = 0; k < h.length; k++) even[k] = cdf[bin(h[k])];
  return (tooth = even);
}
const pencilTiles = new Map();
function pencilTile(color, grain, tone) {
  const level = Math.max(1, Math.min(24, Math.round(tone * 24))), key = color + ':' + Math.round(grain * 10) + ':' + level;
  if (pencilTiles.has(key)) return pencilTiles.get(key);
  const t = level / 24, H = toothMap(), N = TOOTH_PX;
  // how much of the tooth takes graphite (some paper always shows), and how soft each speck's edge is
  const cover = .22 + .7 * t, edge = .04 + .1 * (1 - grain), th = 1 - cover;
  const tile = document.createElement('canvas'); tile.width = tile.height = N;
  const tctx = tile.getContext('2d'), img = tctx.createImageData(N, N);
  const [r, g, b] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
  for (let k = 0; k < N * N; k++) {
    const d = Math.max(0, Math.min(1, (H[k] - th + edge) / (2 * edge))), dep = d * d * (3 - 2 * d);
    img.data[k * 4] = r; img.data[k * 4 + 1] = g; img.data[k * 4 + 2] = b; img.data[k * 4 + 3] = Math.round(255 * dep);
  }
  tctx.putImageData(img, 0, 0);
  if (pencilTiles.size > 60) { for (const c of pencilTiles.values()) c.width = c.height = 0; pencilTiles.clear(); }
  pencilTiles.set(key, tile);
  return tile;
}
// Walk along a stroke dropping round dabs every `spacing(r)` millimetres. `state` keeps the leftover distance so a
// stroke drawn bit by bit while writing gives exactly the same dabs as the whole stroke drawn later.
function walk(s, from, state, spacing, dab) {
  const st = strideOf(s), p = s.points, n = p.length / st;
  const A = i => (st === 4 ? p[i * st + 3] : 1);
  if (from === 0) { state.left = 0; dab(p[0], p[1], p[2] / 2, A(0), p[0], p[1]); }
  for (let i = Math.max(1, from); i < n; i++) {
    const x0 = p[(i - 1) * st], y0 = p[(i - 1) * st + 1], x1 = p[i * st], y1 = p[i * st + 1], d = Math.hypot(x1 - x0, y1 - y0);
    let t = state.left, px = x0, py = y0;
    while (t <= d) {
      const f = d ? t / d : 1, r = (p[(i - 1) * st + 2] + (p[i * st + 2] - p[(i - 1) * st + 2]) * f) / 2, a = A(i - 1) + (A(i) - A(i - 1)) * f;
      const x = x0 + (x1 - x0) * f, y = y0 + (y1 - y0) * f;
      dab(x, y, r, a, px, py); px = x; py = y;
      t += Math.max(.02, spacing(r));
    }
    state.left = t - d;
  }
}
let smudgeTmp = null;
function smudgeDab(ctx, fx, fy, x, y, r, strength) {
  // Move a soft round patch of ink from where the blender was to where it is (in device pixels).
  const m = ctx.getTransform(), k = Math.hypot(m.a, m.b), R = Math.max(1, Math.round(r * k)), size = R * 2;
  const sx = Math.round(m.a * fx + m.c * fy + m.e - R), sy = Math.round(m.b * fx + m.d * fy + m.f - R);
  const dx = Math.round(m.a * x + m.c * y + m.e - R), dy = Math.round(m.b * x + m.d * y + m.f - R);
  const W = ctx.canvas.width, H = ctx.canvas.height;
  if (dx + size < 0 || dy + size < 0 || dx > W || dy > H) return;
  smudgeTmp ||= document.createElement('canvas');
  if (smudgeTmp.width < size || smudgeTmp.height < size) { smudgeTmp.width = Math.max(size, smudgeTmp.width); smudgeTmp.height = Math.max(size, smudgeTmp.height); }
  const t = smudgeTmp.getContext('2d');
  t.setTransform(1, 0, 0, 1, 0, 0); t.globalCompositeOperation = 'copy'; t.globalAlpha = 1;
  t.clearRect(0, 0, smudgeTmp.width, smudgeTmp.height);
  // copy the source patch, clipped to the canvas (Safari draws nothing for a source rectangle partly outside)
  const cx0 = Math.max(0, sx), cy0 = Math.max(0, sy), cx1 = Math.min(W, sx + size), cy1 = Math.min(H, sy + size);
  t.globalCompositeOperation = 'source-over';
  if (cx1 > cx0 && cy1 > cy0) t.drawImage(ctx.canvas, cx0, cy0, cx1 - cx0, cy1 - cy0, cx0 - sx, cy0 - sy, cx1 - cx0, cy1 - cy0);
  const g = t.createRadialGradient(R, R, 0, R, R, R); g.addColorStop(0, '#000'); g.addColorStop(.35, '#000d'); g.addColorStop(.75, '#0005'); g.addColorStop(1, '#0000');
  t.globalCompositeOperation = 'destination-in'; t.fillStyle = g; t.fillRect(0, 0, size, size);
  // result = ink × (1 − s·mask) + patch × s·mask: the ink and its transparency move together, like wet graphite.
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'destination-out'; ctx.globalAlpha = strength;
  const g2 = ctx.createRadialGradient(dx + R, dy + R, 0, dx + R, dy + R, R); g2.addColorStop(0, '#000'); g2.addColorStop(.35, '#000d'); g2.addColorStop(.75, '#0005'); g2.addColorStop(1, '#0000');
  ctx.fillStyle = g2; ctx.fillRect(dx, dy, size, size);
  ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(smudgeTmp, 0, 0, size, size, dx, dy, size, size);
  ctx.restore();
}
// Draw one stroke (or, with `from` and `state`, only its newest part while it is being written).
export function drawStroke(ctx, s, from = 0, state = {}) {
  const st = strideOf(s), p = s.points;
  if (p.length < st) return;
  ctx.save();
  ctx.fillStyle = ctx.strokeStyle = s.color;
  switch (s.tool) {
    case 'line': {
      ctx.lineCap = 'round'; ctx.lineWidth = p[2]; ctx.globalAlpha = s.opacity;
      ctx.beginPath(); ctx.moveTo(p[0], p[1]); for (let i = st; i < p.length; i += st) ctx.lineTo(p[i], p[i + 1]); ctx.stroke(); break;
    }
    case 'pencil': {
      drawPencil(ctx, s, st);
      break;
    }
    case 'erase':
      ctx.globalCompositeOperation = 'destination-out';
      walk(s, from, state, r => r * .3, (x, y, r) => { ctx.globalAlpha = s.opacity; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); });
      break;
    case 'blend':
      // many small, gentle pushes rather than a few strong ones: a smooth smear with no banding
      walk(s, from, state, r => r * .12, (x, y, r, a, px, py) => { if (px !== x || py !== y) smudgeDab(ctx, px, py, x, y, r, Math.min(.6, (s.strength ?? .5) * a * .28)); });
      break;
    case 'highlighter': // behind the writing already on the page, so the ink stays crisp on top
      ctx.globalCompositeOperation = state.live ? 'multiply' : 'destination-over'; ctx.globalAlpha = s.opacity; ctx.fill(outlineOf(s, st, NIBS.chisel)); break;
    case 'marker': // one shape, so a marker stroke never darkens where it crosses itself
      ctx.globalCompositeOperation = 'multiply'; ctx.globalAlpha = s.opacity; ctx.fill(outlineOf(s, st, NIBS.bullet)); break;
    default: // pen, technical pen, fountain pen
      ctx.globalAlpha = s.opacity; ctx.fill(outlineOf(s, st, NIBS.round));
  }
  ctx.restore();
}
// Is (x, y) within r millimetres of the stroke? Used by the whole-stroke eraser.
export function strokeHits(s, x, y, r) {
  const st = strideOf(s), p = s.points;
  for (let i = 0; i < p.length; i += st) {
    const reach = r + p[i + 2] / 2;
    if (Math.abs(p[i] - x) <= reach && Math.abs(p[i + 1] - y) <= reach && Math.hypot(p[i] - x, p[i + 1] - y) <= reach) return true;
    if (i >= st) {
      const ax = p[i - st], ay = p[i - st + 1], bx = p[i], by = p[i + 1], dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
      if (len > 0) { const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len)); if (Math.hypot(ax + t * dx - x, ay + t * dy - y) <= reach) return true; }
    }
  }
  return false;
}
// Paper and ink are drawn on separate layers and combined, so erasing and blending never touch the paper.
// Which layer a stroke or picture is on (a missing or unknown layer means the bottom one).
export function layerOf(page, item) { const id = item.layer || 0; return page.layers.some(l => l.id === id) ? id : page.layers[0].id; }
// One layer's pictures, then its strokes. Erasing and blending inside a layer touch that layer only.

// ---- Paint: watercolour on paint layers ------------------------------------------------------------------------------
// Ink stays as strokes. Paint lives on paint layers as colour on the page (a picture of the layer, about 200 dpi),
// because wet paint has to mix and bleed where it lands. A paint layer is saved inside the page as a PNG.
//
// Colours mix like pigment (blue + yellow make green), using the single-constant Kubelka-Munk model of spectral.js by
// Ronald van Wijnen (MIT License, (c) 2023 Ronald van Wijnen: https://github.com/rvanwijnen/spectral.js). Its 38-band
// tables are averaged here to 12 bands, which keeps every channel within 13/255 of the full model and is quick enough
// to run on every brush dab.
const KM_SPD = [[0.96856, 0.969878, 0.982921, 0.993884, 0.99578, 0.99111, 0.799327, 0.0806423, 0.0178553, 0.0145823, 0.0143795, 0.0143549],
  [0.56076, 0.885485, 0.983901, 0.461099, 0.0344972, 0.0363474, 0.284294, 0.940667, 0.807773, 0.569196, 0.51226, 0.501549],
  [0.0205931, 0.0214025, 0.0528999, 0.52488, 0.945744, 0.982795, 0.986603, 0.985596, 0.984194, 0.983698, 0.983575, 0.983507],
  [0.0314494, 0.0301012, 0.0171131, 0.00615062, 0.00424533, 0.00892202, 0.200741, 0.919136, 0.982048, 0.985331, 0.985506, 0.985515],
  [0.454061, 0.113501, 0.0157039, 0.543181, 0.966346, 0.962336, 0.712674, 0.0623615, 0.192476, 0.436693, 0.484284, 0.497744],
  [0.979015, 0.978315, 0.94713, 0.475379, 0.0542056, 0.0172277, 0.0134562, 0.0143416, 0.0154468, 0.0157169, 0.0157204, 0.0157027]];
const KM_CMF = [[0.00140467, 0.0389336, 0.125435, 0.0142939, 0.024087, 0.127619, 0.23865, 0.246377, 0.120088, 0.0117668, 0.00134608, 0.00016425],
  [0.00003906, 0.00140986, 0.0230668, 0.0700907, 0.209551, 0.286358, 0.229164, 0.128005, 0.0474781, 0.00429233, 0.00048609, 0.00005932],
  [0.00665497, 0.188684, 0.695598, 0.165216, 0.0281929, 0.00323602, 0.0004333, 0.00011273, 0.00000552, 0, 0, 0]];
const KM_XYZ_RGB = [[3.24306, -1.53838, -0.498933], [-0.968963, 1.87542, 0.041543], [0.0556839, -0.204174, 1.05799]];

const KM_N = 12, KM_LIN = new Float32Array(256), KM_OUT = new Uint8Array(4097);
for (let i = 0; i < 256; i++) { const x = i / 255; KM_LIN[i] = x < .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }
for (let i = 0; i <= 4096; i++) { const x = i / 4096; KM_OUT[i] = Math.round(255 * (x < .0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - .055)); }
const kmOut = v => KM_OUT[Math.max(0, Math.min(4096, Math.round(v * 4096)))];
function kmReflect(r, g, b, R) { // linear RGB -> reflectance curve
  const w = Math.min(r, g, b); r -= w; g -= w; b -= w;
  const c = Math.min(g, b), m = Math.min(r, b), y = Math.min(r, g), rr = Math.max(0, Math.min(r - b, r - g)), gg = Math.max(0, Math.min(g - b, g - r)), bb = Math.max(0, Math.min(b - g, b - r));
  for (let i = 0; i < KM_N; i++) R[i] = Math.max(1e-8, w + c * KM_SPD[0][i] + m * KM_SPD[1][i] + y * KM_SPD[2][i] + rr * KM_SPD[3][i] + gg * KM_SPD[4][i] + bb * KM_SPD[5][i]);
}
const kmLum = R => { let l = 0; for (let i = 0; i < KM_N; i++) l += R[i] * KM_CMF[1][i]; return l; };
// A pigment ready to mix: its absorption/scattering per band and its brightness.
export function kmPigment(hex) {
  const [r, g, b] = [1, 3, 5].map(i => KM_LIN[parseInt(hex.slice(i, i + 2), 16)]), R = new Float64Array(KM_N), KS = new Float64Array(KM_N);
  kmReflect(r, g, b, R); for (let i = 0; i < KM_N; i++) KS[i] = (1 - R[i]) ** 2 / (2 * R[i]);
  return {KS, L: kmLum(R), rgb: [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))};
}
const kmR = new Float64Array(KM_N);
// Mix pigment `pg` into the colour at data[i..i+2] (sRGB bytes), `t` being its share (0..1). Writes the result back.
function kmMixInto(data, i, pg, t) {
  kmReflect(KM_LIN[data[i]], KM_LIN[data[i + 1]], KM_LIN[data[i + 2]], kmR);
  const L1 = kmLum(kmR), t1 = L1 * (1 - t) ** 2, t2 = pg.L * t * t, c = t2 / (t1 + t2 || 1);
  let X = 0, Y = 0, Z = 0;
  for (let k = 0; k < KM_N; k++) {
    const ks = (1 - c) * ((1 - kmR[k]) ** 2 / (2 * kmR[k])) + c * pg.KS[k], R = 1 + ks - Math.sqrt(ks * ks + 2 * ks);
    X += R * KM_CMF[0][k]; Y += R * KM_CMF[1][k]; Z += R * KM_CMF[2][k];
  }
  data[i] = kmOut(KM_XYZ_RGB[0][0] * X + KM_XYZ_RGB[0][1] * Y + KM_XYZ_RGB[0][2] * Z);
  data[i + 1] = kmOut(KM_XYZ_RGB[1][0] * X + KM_XYZ_RGB[1][1] * Y + KM_XYZ_RGB[1][2] * Z);
  data[i + 2] = kmOut(KM_XYZ_RGB[2][0] * X + KM_XYZ_RGB[2][1] * Y + KM_XYZ_RGB[2][2] * Z);
}
export function kmMix(a, b, t) { const d = new Uint8ClampedArray([...kmPigment(a).rgb, 255]); kmMixInto(d, 0, kmPigment(b), t); return '#' + [0, 1, 2].map(i => d[i].toString(16).padStart(2, '0')).join(''); }

// A paint layer's surface: its colours and how much paint (alpha), how wet each spot is, and a canvas showing it.
export const SURF = Symbol('paint surface');
const PAINT_PPM = 11, PAINT_MAX_PX = 6.2e6, PAINT_URL = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;
function paintSize(page) {
  const area = page.mm[0] * page.mm[1], ppm = Math.min(PAINT_PPM, Math.sqrt(PAINT_MAX_PX / area));
  return {w: Math.max(1, Math.round(page.mm[0] * ppm)), h: Math.max(1, Math.round(page.mm[1] * ppm))};
}
function newSurface(page) {
  const {w, h} = paintSize(page), canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  return {w, h, ppm: w / page.mm[0], canvas, ctx, data: ctx.createImageData(w, h), wet: new Uint8Array(w * h), dirty: false, url: null, wetBox: null, timer: 0, painted: false};
}
export function isPaintLayer(l) { return l?.kind === 'paint'; }
export function paintSurface(page, layer) { return layer[SURF] || (layer.paint ? null : (layer[SURF] = newSurface(page))); }
// Pictures of paint layers saved earlier become surfaces again (called with decodeImages).
export async function decodePaint(page) {
  for (const l of page.layers || []) if (isPaintLayer(l) && !l[SURF]) {
    const s = newSurface(page);
    if (l.paint) try {
      const bmp = await decodePicture(l.paint); s.ctx.drawImage(bmp, 0, 0, s.w, s.h); bmp.close?.();
      s.data = s.ctx.getImageData(0, 0, s.w, s.h); s.url = l.paint; s.painted = true;
    } catch {}
    l[SURF] = s;
  }
}
// The saved form of a paint layer: a PNG of it, made again only after it was painted on.
function paintUrl(l) {
  const s = l[SURF]; if (!s) return PAINT_URL.test(l.paint || '') ? l.paint : undefined;
  if (s.dirty || (!s.url && s.painted)) { s.url = s.painted ? s.canvas.toDataURL('image/png') : null; s.dirty = false; }
  return s.url || undefined;
}

// ---- the brush on a paint surface. A stroke is a run of round dabs. Within one stroke the paint does not pile up
// where dabs overlap (each spot keeps the most it was given), so a stroke lays an even wash; a second stroke builds on
// it. Wet paper mixes the new colour into what is there like pigment and lets it spread; dry paper takes the new
// colour as a glaze over the old with a crisp edge. Pigment settles in the paper's tooth (granulation) and gathers at
// the rim of a wet wash, which dries darker there. Paper stays wet about four seconds after the brush leaves it.
const PAINT_TILE = 64, PAINT_MAX_A = 210, WET_SECONDS = 4;
export function paintBegin(s, mode) {
  s.cov = s.cov || new Uint8Array(s.w * s.h); s.pre = s.pre || new Uint8Array(s.w * s.h); s.before = new Map(); s.box = null; s.dirtyBox = null; s.mode = mode; s.last = null;
}
const growBox = (b, x0, y0, x1, y1) => b ? [Math.min(b[0], x0), Math.min(b[1], y0), Math.max(b[2], x1), Math.max(b[3], y1)] : [x0, y0, x1, y1];
function keepTiles(s, x0, y0, x1, y1) {
  const nx = Math.ceil(s.w / PAINT_TILE);
  for (let ty = Math.floor(y0 / PAINT_TILE); ty <= Math.floor(y1 / PAINT_TILE); ty++) for (let tx = Math.floor(x0 / PAINT_TILE); tx <= Math.floor(x1 / PAINT_TILE); tx++) {
    const key = ty * nx + tx; if (s.before.has(key)) continue;
    s.before.set(key, tileCopy(s, tx, ty));
  }
}
// A pixel as it was before the stroke began (its tile was kept when the stroke first reached it).
function beforePixel(s, x, y) {
  const tx = Math.floor(x / PAINT_TILE), ty = Math.floor(y / PAINT_TILE), t = s.before.get(ty * Math.ceil(s.w / PAINT_TILE) + tx);
  const w = Math.min(PAINT_TILE, s.w - tx * PAINT_TILE), o = ((y - ty * PAINT_TILE) * w + x - tx * PAINT_TILE) * 4;
  return [t[o], t[o + 1], t[o + 2], t[o + 3]];
}
function tileRect(s, tx, ty) { const x = tx * PAINT_TILE, y = ty * PAINT_TILE; return [x, y, Math.min(PAINT_TILE, s.w - x), Math.min(PAINT_TILE, s.h - y)]; }
function tileCopy(s, tx, ty) {
  const [x, y, w, h] = tileRect(s, tx, ty), out = new Uint8ClampedArray(w * h * 4), d = s.data.data;
  for (let r = 0; r < h; r++) out.set(d.subarray(((y + r) * s.w + x) * 4, ((y + r) * s.w + x + w) * 4), r * w * 4);
  return out;
}
export function tilePut(s, tx, ty, px) {
  const [x, y, w, h] = tileRect(s, tx, ty), d = s.data.data;
  for (let r = 0; r < h; r++) { d.set(px.subarray(r * w * 4, (r + 1) * w * 4), ((y + r) * s.w + x) * 4); s.wet.fill(0, (y + r) * s.w + x, (y + r) * s.w + x + w); }
  s.dirtyBox = growBox(s.dirtyBox, x, y, x + w - 1, y + h - 1);
}
// One dab at (cx, cy) in surface pixels, radius r, giving up to `amt` (0..1) of paint `pg` (from kmPigment).
// mode: 'paint', 'erase' (lifts paint off) or 'blend' (re-wets and softens what is there, so colours run together).
// The paper's grain for paint: the tooth, softened, so pigment settles in gentle patches a couple of millimetres
// across rather than in pixel-sized specks.
let grainCache = null;
function grainField() {
  if (grainCache) return grainCache;
  const T = toothMap(), N = TOOTH_PX, r = 4, a = new Float32Array(N * N), b = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let t = 0; for (let k = -r; k <= r; k++) t += T[y * N + ((x + k + N) & (N - 1))]; a[y * N + x] = t / (2 * r + 1); }
  let lo = 1, hi = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let t = 0; for (let k = -r; k <= r; k++) t += a[((y + k + N) & (N - 1)) * N + x]; b[y * N + x] = t / (2 * r + 1); lo = Math.min(lo, b[y * N + x]); hi = Math.max(hi, b[y * N + x]); }
  for (let i = 0; i < N * N; i++) b[i] = (b[i] - lo) / (hi - lo || 1);
  return grainCache = b;
}
export function paintDab(s, cx, cy, r, amt, pg, grain = .5) {
  const d = s.data.data, wet = s.wet, cov = s.cov, pre = s.pre, W = s.w, T = grainField(), mode = s.mode;
  // On paper still wet from an earlier stroke the paint blooms outward with a softer edge.
  const R = mode === 'paint' ? r * 1.2 : r;
  const x0 = Math.max(0, Math.floor(cx - R)), x1 = Math.min(W - 1, Math.ceil(cx + R)), y0 = Math.max(0, Math.floor(cy - R)), y1 = Math.min(s.h - 1, Math.ceil(cy + R));
  if (x0 > x1 || y0 > y1) return;
  keepTiles(s, x0, y0, x1, y1); s.box = growBox(s.box, x0, y0, x1, y1); s.dirtyBox = growBox(s.dirtyBox, x0, y0, x1, y1); s.painted = true;
  if (mode !== 'erase') s.wetBox = growBox(s.wetBox, x0, y0, x1, y1);
  const pr = pg?.rgb;
  for (let y = y0; y <= y1; y++) {
    const trow = (((y * .36) | 0) & (TOOTH_PX - 1)) * TOOTH_PX;
    for (let x = x0; x <= x1; x++) {
      const dist = Math.hypot(x - cx, y - cy); if (dist >= R) continue;
      const i = y * W + x, o = i * 4, soaked = mode === 'paint' && wet[i] > 90 && !cov[i], rr = soaked ? R : r; if (dist >= rr) continue;
      const g = T[trow + (((x * .36) | 0) & (TOOTH_PX - 1))];
      // a softly uneven rim, and pigment settling a little more where the paper is low
      let f = Math.min(1, (1 - dist / rr) * (soaked ? 1.8 : 3) - (1 - g) * grain * .12); if (f <= 0) continue;
      const a = amt * f * (1 + grain * .5 * (.5 - g));
      if (mode === 'erase') { d[o + 3] = Math.round(d[o + 3] * (1 - Math.min(1, a))); continue; }
      if (mode === 'blend') { blendPixel(s, x, y, Math.min(1, a)); wet[i] = 255; continue; }
      const c = cov[i] / 255; if (a <= c + .004) continue;
      if (!c) pre[i] = wet[i] ? 2 : 1;
      cov[i] = Math.min(255, Math.round(a * 255));
      // Worked out from the paper as it was before this stroke, never step by step, so overlapping dabs leave no pattern.
      const [r0, g0, b0, a0] = beforePixel(s, x, y), D = a0 / 255, wasWet = pre[i] === 2;
      if (D < .004) { d[o] = pr[0]; d[o + 1] = pr[1]; d[o + 2] = pr[2]; d[o + 3] = Math.round(a * 255); }
      else {
        d[o] = r0; d[o + 1] = g0; d[o + 2] = b0;
        if (Math.abs(r0 - pr[0]) + Math.abs(g0 - pr[1]) + Math.abs(b0 - pr[2]) > 6) kmMixInto(d, o, pg, a / ((wasWet ? D : D * .5) + a)); // a glaze on dry paint sits on top and counts for more
        d[o + 3] = Math.min(PAINT_MAX_A, a0 + Math.round(a * 255 * (wasWet ? .85 : 1))); // paint dropped into a wet wash spreads a little thinner
      }
      wet[i] = 255;
    }
  }
}
function blendPixel(s, x, y, k) {
  const d = s.data.data, W = s.w, H = s.h, o = (y * W + x) * 4;
  let r = 0, g = 0, b = 0, a = 0, n = 0;
  for (const [dx, dy] of [[0, 0], [-2, 0], [2, 0], [0, -2], [0, 2], [-2, -2], [2, 2], [-2, 2], [2, -2]]) {
    const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
    const q = (yy * W + xx) * 4, w = d[q + 3]; r += d[q] * w; g += d[q + 1] * w; b += d[q + 2] * w; a += w; n++;
  }
  if (!a) return;
  const m = k * .5;
  d[o] += (r / a - d[o]) * m; d[o + 1] += (g / a - d[o + 1]) * m; d[o + 2] += (b / a - d[o + 2]) * m; d[o + 3] += (a / n - d[o + 3]) * m;
}
// Dabs along the brush's path from the last point, close enough together to look continuous.
export function paintTo(s, x, y, r, amt, pg, grain) {
  const l = s.last; s.last = [x, y, r, amt];
  if (!l) { paintDab(s, x, y, r, amt, pg, grain); return; }
  const dist = Math.hypot(x - l[0], y - l[1]), step = Math.max(.75, Math.min(r, l[2]) * .22), n = Math.ceil(dist / step);
  for (let k = 1; k <= n; k++) { const t = k / n; paintDab(s, l[0] + (x - l[0]) * t, l[1] + (y - l[1]) * t, l[2] + (r - l[2]) * t, l[3] + (amt - l[3]) * t, pg, grain); }
}
// The stroke is done: wet paint spreads a little and gathers at its rim. Returns the undo record (before/after tiles).
export function paintEnd(s) {
  const tiles = [];
  if (s.box && s.mode === 'paint') settleWash(s);
  if (s.box) { const [x0, y0, x1, y1] = s.box; for (let y = y0; y <= y1; y++) { s.cov.fill(0, y * s.w + x0, y * s.w + x1 + 1); s.pre.fill(0, y * s.w + x0, y * s.w + x1 + 1); } }
  const nx = Math.ceil(s.w / PAINT_TILE);
  for (const [key, before] of s.before) { const tx = key % nx, ty = Math.floor(key / nx); tiles.push({tx, ty, before, after: tileCopy(s, tx, ty)}); }
  s.before = null; s.box = null; s.last = null; s.dirty = true;
  return tiles;
}
function settleWash(s) {
  const pad = 4, x0 = Math.max(0, s.box[0] - pad), y0 = Math.max(0, s.box[1] - pad), x1 = Math.min(s.w - 1, s.box[2] + pad), y1 = Math.min(s.h - 1, s.box[3] + pad);
  keepTiles(s, x0, y0, x1, y1); s.dirtyBox = growBox(s.dirtyBox, x0, y0, x1, y1);
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1, d = s.data.data, W = s.w, wet = s.wet, A = new Float32Array(bw * bh);
  // a little spreading on wet paper: paint flows toward wet neighbours with less
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) A[y * bw + x] = d[((y + y0) * W + x + x0) * 4 + 3];
    for (let y = 1; y < bh - 1; y++) for (let x = 1; x < bw - 1; x++) {
      const i = (y + y0) * W + x + x0; if (!wet[i]) continue;
      const k = y * bw + x, me = A[k]; let sum = 0, n = 0, best = -1, bestA = 0;
      for (const [q, j] of [[k - 1, i - 1], [k + 1, i + 1], [k - bw, i - W], [k + bw, i + W]]) if (wet[j]) { sum += A[q]; n++; if (A[q] > bestA) { bestA = A[q]; best = j; } }
      if (!n) continue;
      const next = me + (sum / n - me) * .35, o = i * 4;
      if (me < 1 && best >= 0 && next >= 1) { d[o] = d[best * 4]; d[o + 1] = d[best * 4 + 1]; d[o + 2] = d[best * 4 + 2]; } // colour comes with the paint
      d[o + 3] = Math.round(next);
    }
  }
  // where this paint dries it will gather at its rim (done once the whole wet patch dries, so washes that run into
  // each other while wet dry as one, without a seam between them)
  s.rims = s.rims || new Uint8Array(s.w * s.h);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const i = y * W + x; if (wet[i]) s.rims[i] = 1; }
}
// The rim: where a dried wash is denser than its surroundings (blurred over ~0.7 mm), it gets denser still.
function dryRims(s, b) {
  if (!s.rims) return;
  const x0 = b[0], y0 = b[1], x1 = b[2], y1 = b[3], bw = x1 - x0 + 1, bh = y1 - y0 + 1, d = s.data.data, W = s.w, A = new Float32Array(bw * bh);
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) A[y * bw + x] = d[((y + y0) * W + x + x0) * 4 + 3];
  const R = Math.max(2, Math.round(s.ppm * .7)), B = boxBlur(A, bw, bh, R);
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    const i = (y + y0) * W + x + x0; if (!s.rims[i]) continue; s.rims[i] = 0;
    const k = y * bw + x, rim = A[k] - B[k]; if (rim > 0) d[i * 4 + 3] = Math.min(PAINT_MAX_A, Math.round(A[k] + rim * .7));
  }
  s.dirtyBox = growBox(s.dirtyBox, x0, y0, x1, y1);
}
function boxBlur(src, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) { let acc = 0; const row = y * w; for (let x = -r; x <= r; x++) acc += src[row + Math.max(0, Math.min(w - 1, x))]; for (let x = 0; x < w; x++) { tmp[row + x] = acc / (2 * r + 1); acc += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)]; } }
  for (let x = 0; x < w; x++) { let acc = 0; for (let y = -r; y <= r; y++) acc += tmp[Math.max(0, Math.min(h - 1, y)) * w + x]; for (let y = 0; y < h; y++) { out[y * w + x] = acc / (2 * r + 1); acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x]; } }
  return out;
}
// Drying: called a few times a second while any of the surface is wet. Returns false once it is all dry.
// While the paper is wet, paint keeps flowing a little between wet neighbours, so colours dropped into each other
// melt together smoothly. Colour moves with the paint (weighted by how much paint each spot holds).
function paintFlow(s, k) {
  const b = s.wetBox, d = s.data.data, wet = s.wet, W = s.w, x0 = Math.max(1, b[0]), y0 = Math.max(1, b[1]), x1 = Math.min(W - 2, b[2]), y1 = Math.min(s.h - 2, b[3]);
  if (x0 > x1 || y0 > y1) return;
  const bw = x1 - x0 + 3, bh = y1 - y0 + 3, src = new Uint8ClampedArray(bw * bh * 4);
  for (let y = 0; y < bh; y++) src.set(d.subarray(((y + y0 - 1) * W + x0 - 1) * 4, ((y + y0 - 1) * W + x1 + 2) * 4), y * bw * 4);
  let touched = false;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = y * W + x; if (!wet[i]) continue;
    const q = ((y - y0 + 1) * bw + x - x0 + 1) * 4, me = src[q + 3];
    let r = src[q] * me, g = src[q + 1] * me, bl = src[q + 2] * me, a = me, n = 1;
    for (const [dq, dj] of [[-4, -1], [4, 1], [-bw * 4, -W], [bw * 4, W]]) {
      if (!wet[i + dj]) continue; const o = q + dq, w = src[o + 3];
      r += src[o] * w; g += src[o + 1] * w; bl += src[o + 2] * w; a += w; n++;
    }
    if (n === 1) continue;
    const m = k * wet[i] / 255, avg = a / n, o = i * 4, na = me + (avg - me) * m;
    if (a > 0 && Math.abs(na - me) + (me ? 0 : 1) > .3) {
      const t = me ? m * .5 : 1; d[o] += (r / a - d[o]) * t; d[o + 1] += (g / a - d[o + 1]) * t; d[o + 2] += (bl / a - d[o + 2]) * t;
      d[o + 3] = Math.round(na); touched = true;
    }
  }
  if (touched) s.dirtyBox = growBox(s.dirtyBox, x0, y0, x1, y1);
}
export function paintDry(s, seconds) {
  const b = s.wetBox; if (!b) return false;
  if (!s.before) for (let k = 0; k < 3; k++) paintFlow(s, .45); // not while a stroke is being painted on this surface
  const step = Math.max(1, Math.round(255 * seconds / WET_SECONDS)), wet = s.wet; let any = false;
  for (let y = b[1]; y <= b[3]; y++) for (let i = y * s.w + b[0], e = y * s.w + b[2]; i <= e; i++) if (wet[i]) { wet[i] = wet[i] > step ? wet[i] - step : 0; any = any || wet[i] > 0; }
  if (!any) { dryRims(s, b); s.wetBox = null; }
  return any;
}
// Show what changed: copy the changed part of the surface's pixels onto its canvas.
export function paintFlush(s) {
  const b = s.dirtyBox; if (!b) return null; s.dirtyBox = null;
  s.ctx.putImageData(s.data, 0, 0, b[0], b[1], b[2] - b[0] + 1, b[3] - b[1] + 1);
  return b;
}
function drawPaintLayer(ctx, page, l) {
  const s = l[SURF]; if (!s) return;
  ctx.save(); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(s.canvas, 0, 0, page.mm[0], page.mm[1]); ctx.restore();
}

// A picture on the page, turned about its centre when it has been rotated (rot, in degrees).
export function drawPicture(ctx, i) {
  if (!i.rot) { ctx.drawImage(i.img, i.x, i.y, i.w, i.h); return; }
  ctx.save(); ctx.translate(i.x + i.w / 2, i.y + i.h / 2); ctx.rotate(i.rot * Math.PI / 180); ctx.drawImage(i.img, -i.w / 2, -i.h / 2, i.w, i.h); ctx.restore();
}
// `within` ([x0, y0, x1, y1] in mm) skips ink wholly outside the part of the page being drawn (zoomed in).
export function drawLayer(ctx, page, layerId, {without, within} = {}) {
  const L = page.layers.find(l => l.id === layerId); if (isPaintLayer(L)) drawPaintLayer(ctx, page, L);
  for (const i of page.images || []) if (layerOf(page, i) === layerId && i.img && !without?.has(i) && meets(pictureBox(i), within)) drawPicture(ctx, i);
  for (const s of page.strokes) if (layerOf(page, s) === layerId && !without?.has(s) && meets(strokeBox(s), within)) drawStroke(ctx, s);
}
const boxes = new WeakMap();
export function strokeBox(s) {
  const c = boxes.get(s); if (c && c.len === s.points.length) return c.box;
  const st = strideOf(s), p = s.points; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  let wide = 0; for (let i = 0; i < p.length; i += st) wide = Math.max(wide, p[i + 2]);
  for (let i = 0; i < p.length; i += st) { const r = wide + 1; x0 = Math.min(x0, p[i] - r); y0 = Math.min(y0, p[i + 1] - r); x1 = Math.max(x1, p[i] + r); y1 = Math.max(y1, p[i + 1] + r); }
  const box = [x0, y0, x1, y1]; boxes.set(s, {len: p.length, box}); return box;
}
const pictureBox = i => { const r = Math.hypot(i.w, i.h) / 2, cx = i.x + i.w / 2, cy = i.y + i.h / 2; return [cx - r, cy - r, cx + r, cy + r]; };
const meets = (b, w) => !w || (b[0] <= w[2] && b[2] >= w[0] && b[1] <= w[3] && b[3] >= w[1]);
// A picture's data URL as a Blob, read directly: the app's security policy (connect-src) does not allow fetch() of
// data: URLs, so fetching them made every picture on a page come out blank.
export function dataUrlBlob(src) {
  const comma = src.indexOf(','), head = src.slice(5, comma), type = head.split(';')[0] || 'application/octet-stream';
  const bin = head.includes(';base64') ? atob(src.slice(comma + 1)) : decodeURIComponent(src.slice(comma + 1));
  const bytes = new Uint8Array(bin.length); for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
  return new Blob([bytes], {type});
}
export const decodePicture = src => createImageBitmap(dataUrlBlob(src));
export async function decodeImages(page) {
  for (const i of page.images || []) if (!i.img) try { i.img = await decodePicture(i.src); } catch {}
  await decodePaint(page);
}
// Paper, then each visible layer combined over it with its own opacity and blend mode.
export function renderLayers(page, pxPerMm, {base} = {}) {
  const w = Math.round(page.mm[0] * pxPerMm), h = Math.round(page.mm[1] * pxPerMm);
  const paper = document.createElement('canvas'), layer = document.createElement('canvas');
  paper.width = layer.width = w; paper.height = layer.height = h;
  const pc = paper.getContext('2d'), lc = layer.getContext('2d');
  pc.scale(w / page.mm[0], h / page.mm[1]);
  drawPaper(pc, page);
  if (base) pc.drawImage(base, 0, 0, page.mm[0], page.mm[1]);
  pc.setTransform(1, 0, 0, 1, 0, 0);
  for (const l of page.layers) {
    if (!l.visible || l.opacity <= 0) continue;
    lc.setTransform(1, 0, 0, 1, 0, 0); lc.clearRect(0, 0, w, h); lc.setTransform(w / page.mm[0], 0, 0, h / page.mm[1], 0, 0);
    drawLayer(lc, page, l.id);
    pc.globalAlpha = l.opacity; pc.globalCompositeOperation = l.blend === 'normal' ? 'source-over' : l.blend;
    pc.drawImage(layer, 0, 0);
  }
  pc.globalAlpha = 1; pc.globalCompositeOperation = 'source-over';
  layer.width = layer.height = 0;
  return paper;
}
export async function renderPage(page, pxPerMm, options) { return renderLayers(page, pxPerMm, options); }
const QUALITY_KEY = 'keepit-notebook-quality';
export function exportDpi() { try { return localStorage.getItem(QUALITY_KEY) === '400' ? 400 : 300; } catch { return 300; } }
export function setExportDpi(dpi) { try { localStorage.setItem(QUALITY_KEY, String(dpi === 400 ? 400 : 300)); } catch {} }
// While writing, drafts are saved lighter (150 dpi: a quarter of the pixels); every stroke is inside either way, so
// nothing can be lost. The full-quality page is made when the note is saved or read for keeping.
export const DRAFT_DPI = 150;
const AbortRender = Symbol('stale');
// renderLayers in small slices: it gives the main thread back every few milliseconds, so writing never stalls while a
// page is being saved, and stops early (returns null) once `stale()` says the page has changed again.
export async function renderLayersSliced(page, pxPerMm, {base, stale = () => false, slice = 6} = {}) {
  const w = Math.round(page.mm[0] * pxPerMm), h = Math.round(page.mm[1] * pxPerMm);
  const paper = document.createElement('canvas'), layer = document.createElement('canvas');
  paper.width = layer.width = w; paper.height = layer.height = h;
  const pc = paper.getContext('2d'), lc = layer.getContext('2d');
  let mark = performance.now();
  const pause = async () => {
    if (performance.now() - mark < slice) return;
    await new Promise(r => setTimeout(r, 0)); mark = performance.now();
    if (stale()) throw AbortRender;
  };
  try {
    pc.scale(w / page.mm[0], h / page.mm[1]);
    drawPaper(pc, page);
    if (base) pc.drawImage(base, 0, 0, page.mm[0], page.mm[1]);
    pc.setTransform(1, 0, 0, 1, 0, 0);
    for (const l of page.layers) {
      if (!l.visible || l.opacity <= 0) continue;
      lc.setTransform(1, 0, 0, 1, 0, 0); lc.clearRect(0, 0, w, h); lc.setTransform(w / page.mm[0], 0, 0, h / page.mm[1], 0, 0);
      if (isPaintLayer(l)) drawPaintLayer(lc, page, l);
      for (const i of page.images || []) if (layerOf(page, i) === l.id && i.img) { drawPicture(lc, i); await pause(); }
      for (const st of page.strokes) if (layerOf(page, st) === l.id) { drawStroke(lc, st); await pause(); }
      pc.globalAlpha = l.opacity; pc.globalCompositeOperation = l.blend === 'normal' ? 'source-over' : l.blend;
      pc.drawImage(layer, 0, 0);
    }
    pc.globalAlpha = 1; pc.globalCompositeOperation = 'source-over';
    return paper;
  } catch (e) { if (e === AbortRender) { paper.width = paper.height = 0; return null; } throw e; }
  finally { layer.width = layer.height = 0; }
}
export async function pageAsset(page, {dpi = exportDpi(), stale} = {}) {
  // 300 dpi by default (400 by choice): at least as sharp as the iPad screen, in the reader, exports and print.
  const canvas = stale ? await renderLayersSliced(page, dpi / 25.4, {base: page.baseImage, stale}) : renderLayers(page, dpi / 25.4, {base: page.baseImage});
  if (!canvas) return null; // the page changed while it was being drawn: it is saved again once writing pauses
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
.nb-host{overflow:hidden!important}
.nb-element{flex:1 1 auto;min-height:0;display:flex;flex-direction:column}
.nb-shell{flex:1 1 auto;min-height:0;height:100%;display:flex;width:100%}
.nb-shell.nb-right{flex-direction:row-reverse}.nb-shell.nb-stack{flex-direction:column}.nb-shell.nb-stack.nb-right{flex-direction:column-reverse}
.nb-scroll{flex:1 1 0;min-width:0;min-height:0;overflow:auto;overscroll-behavior:contain}
.nb-ref{flex:0 0 var(--nb-split,50%);min-width:0;min-height:0;display:flex;flex-direction:column;background:#f1f4f5}
.nb-ref[hidden],.nb-divider[hidden]{display:none}
.nb-ref-head{display:flex;gap:4px;align-items:center;padding:4px 6px;flex-wrap:wrap;border-bottom:1px solid #84979f38}
.nb-ref-head button{min-width:36px;min-height:36px}
.nb-ref-name{flex:1 1 120px;min-width:0;font:600 13px -apple-system,system-ui,sans-serif;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.nb-ref-head input{width:58px!important;max-width:58px!important;flex:none!important;min-height:32px;padding:2px 6px!important;box-sizing:border-box;font-size:15px}
.nb-ref-hint{flex-basis:100%;font:13px -apple-system,system-ui,sans-serif;color:#0d6b6c;padding:2px 2px 0}
.nb-ref-head button[aria-pressed=true]{background:#0d7475!important;color:#fff!important;border-color:#0d7475!important}
.nb-ref-scroll.nb-capturing.nb-pen-capture{touch-action:pan-x pan-y}
.nb-ref-scroll{flex:1;min-height:0;overflow:auto;position:relative;overscroll-behavior:contain}
.nb-ref-scroll.nb-capturing{touch-action:none;cursor:crosshair}
.nb-ref-page{position:relative;margin:8px auto;background:#fff;box-shadow:0 1px 3px #0003}
.nb-ref-page canvas{position:absolute;inset:0;width:100%;height:100%}
.nb-ref-page canvas.nb-ref-detail{inset:auto}
.nb-ref-scroll{touch-action:pan-x pan-y}
.nb-ref-scroll>div{transform-origin:0 0;will-change:auto}
.nb-divider{flex:0 0 12px;cursor:col-resize;background:#dfe6e9;touch-action:none;position:relative}
.nb-divider::after{content:"";position:absolute;inset:40% 4px;border-radius:2px;background:#9fb0b8}
.nb-stack .nb-divider{cursor:row-resize}.nb-stack .nb-divider::after{inset:4px 40%}
.nb-marquee{position:absolute;border:2px dashed #0d7475;background:#0d747518;pointer-events:none;z-index:2}
.nb-pdf-list{display:flex;flex-direction:column;gap:4px;min-width:min(380px,calc(100vw - 48px))}
.nb-pdf-list button{text-align:left;min-height:40px;padding:0 10px}
.nb-pdf-list input[type=search]{min-height:36px;margin-bottom:4px}
.nb-pdf-list{min-width:min(460px,calc(100vw - 48px))}
.nb-pdf-items{display:flex;flex-direction:column;gap:2px;max-height:min(62vh,560px);overflow:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}
.nb-pdf-items h4{margin:10px 4px 4px;text-transform:uppercase;letter-spacing:.04em}
button.nb-pdf-row,dialog.nb-studio .nb-pop button.nb-pdf-row{display:flex;flex-direction:column;align-items:flex-start;justify-content:center;gap:2px;text-align:left;width:100%;min-height:48px;padding:6px 12px;background:transparent}
.nb-pdf-name{font-weight:600;font-size:14px;line-height:1.25;overflow-wrap:anywhere}
.nb-pdf-name mark{background:#68cfcb55;color:inherit;border-radius:3px;padding:0 1px}
.nb-pdf-meta{font-weight:500;font-size:12px;opacity:.65}
.nb-pdf-count{padding:2px 4px 4px;white-space:normal}
.nb-pdf-sort{gap:6px;margin-bottom:2px}
.nb-pdf-sort[hidden]{display:none!important}
.nb-ref-status{display:flex;flex-direction:column;align-items:flex-start;gap:10px;padding:24px 18px;font:15px -apple-system,system-ui,sans-serif;color:inherit;max-width:480px}
.nb-ref-status p{margin:0;line-height:1.4}
.nb{position:relative;display:flex;flex-direction:column;align-items:flex-start;gap:6px;padding:14px 10px 40px;background:#e9edef;min-height:100%;width:max-content;min-width:100%;box-sizing:border-box;touch-action:pan-x pan-y}
[data-theme=dark] .nb{background:#23272d}
.nb-page{position:relative;isolation:isolate;margin:0 auto;background:#fff;box-shadow:0 1px 3px #0003,0 6px 18px #00000014;flex:none;touch-action:pan-x pan-y;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;overflow:hidden}
.nb.nb-finger .nb-page{touch-action:none}
.nb-page canvas{position:absolute;display:block;pointer-events:none}
.nb-page svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none}
.nb-page svg .nb-ruler{pointer-events:auto;cursor:grab;touch-action:none}
.nb-page.nb-current{outline:2px solid #0d747566;outline-offset:3px}
.nb-no{font:12px/1.2 -apple-system,system-ui,sans-serif;color:#5d7380;margin:2px auto 10px}
.nb-tools{display:flex;flex-wrap:wrap;align-items:center;gap:4px 6px;width:100%;overflow:visible;padding:2px 0}
.nb-tools .nb-range input{width:96px}
.nb-group{display:flex;align-items:center;gap:3px;flex:none}
.nb-group+.nb-group{border-left:1px solid var(--note-line,#84979f38);padding-left:6px}
.note-toolbar .nb-tools button{min-width:36px;min-height:36px}
.nb-tools button[aria-pressed=true]{background:var(--accent-soft,#dfeeea);border-color:#0d7475}
.nb-tool{font-size:17px;line-height:1;padding:0 6px!important}
.nb-swatch{width:36px;padding:0!important;display:inline-grid;place-items:center}
.nb-swatch i{display:block;width:18px;height:18px;border-radius:50%;background:var(--c);box-shadow:inset 0 0 0 1px #0003}
.nb-all-colours i{border-radius:4px;box-shadow:inset 0 0 0 1px #0003,0 0 0 2px #fff,0 0 0 3px #84979f}
.nb-palette{display:grid;grid-template-columns:repeat(5,44px);gap:6px}
.nb-palette .nb-swatch{min-width:44px!important;min-height:44px!important}
.nb-palette .nb-swatch i{width:26px;height:26px;margin:auto}
.nb-other-colour{display:flex;align-items:center;gap:8px;margin-top:10px;font:14px -apple-system,system-ui,sans-serif}
.nb-other-colour input{width:44px;height:36px;padding:2px;border:0;background:none}
.nb-range{display:flex;align-items:center;gap:4px;font:600 11px -apple-system,system-ui,sans-serif;color:#5d7380;white-space:nowrap}
.nb-range input{width:92px;accent-color:#0d7475}
.nb-count{font:600 12px -apple-system,system-ui,sans-serif;color:#5d7380;padding:0 4px;white-space:nowrap}
.nb-hover{position:fixed;z-index:25;pointer-events:none;border-radius:50%;transform:translate(-50%,-50%);box-shadow:0 0 0 1px #fff9,0 0 0 2px #0004;opacity:.85}
.nb-hover[hidden]{display:none}
.nb-hover.nb-erase{background:none!important;border:1.5px solid #173449}
.nb-pop,.nb-bar{position:fixed;z-index:30;background:var(--surface,#fff);color:var(--text,#173249);border:1px solid var(--note-line,#84979f38);box-shadow:0 14px 40px #0003;box-sizing:border-box}
.nb-pop{max-width:min(560px,calc(100vw - 16px));max-height:min(72vh,640px);overflow:auto;border-radius:12px;padding:12px}
.nb-bar{display:flex;gap:4px;align-items:center;padding:4px;border-radius:12px;flex-wrap:wrap;max-width:calc(100vw - 16px)}
.nb-bar button{min-height:36px;min-width:36px;padding:0 10px}
.nb-pop h3{margin:2px 0 8px;font-size:14px}.nb-pop h4{margin:12px 0 6px;font-size:12px;color:#5d7380;text-transform:uppercase;letter-spacing:.03em}
.nb-thumbs{display:grid;grid-template-columns:repeat(auto-fill,minmax(92px,1fr));gap:8px}
.nb-thumb{display:flex;flex-direction:column;align-items:center;gap:4px;padding:6px;border:1px solid var(--note-line,#84979f38);border-radius:8px;background:none;color:inherit;font:12px/1.2 -apple-system,system-ui,sans-serif;cursor:pointer;text-align:center}
.nb-thumb[aria-current=true]{border-color:#0d7475;background:var(--accent-soft,#dfeeea)}
.nb-thumb canvas{width:72px;height:auto;box-shadow:0 1px 2px #0003;background:#fff}
.nb-pagecard{display:flex;flex-direction:column;align-items:center;gap:4px}
.nb-pagecard .nb-row{display:flex;gap:4px}
.nb-pagecard button{min-width:36px;min-height:32px}
.nb-form{display:grid;grid-template-columns:auto 1fr auto;gap:8px 10px;align-items:center;font-size:13px}
.nb-form input:not([type=checkbox]):not([type=color]):not([type=range]),.nb-form select{min-height:34px;width:100%;box-sizing:border-box}
.nb-form input[type=range]{width:100%;accent-color:#0d7475}
.nb-form output{font:600 12px -apple-system,system-ui,sans-serif;color:#5d7380;min-width:42px;text-align:right}
.nb-preview{display:block;width:100%;max-width:520px;height:auto;margin:10px auto 0;border-radius:8px;box-shadow:inset 0 0 0 1px #84979f38}
.nb-layers{display:flex;flex-direction:column;gap:6px;min-width:min(420px,calc(100vw - 48px))}
.nb-layer{display:grid;grid-template-columns:36px 1fr auto;gap:6px;align-items:center;padding:6px;border:1px solid var(--note-line,#84979f38);border-radius:8px}
.nb-layer[aria-current=true]{border-color:#0d7475;background:var(--accent-soft,#dfeeea)}
.nb-layer .nb-lname{min-height:36px;text-align:left;font-weight:600;background:none;border:0;color:inherit;padding:0 4px}
.nb-layer .nb-lrow{grid-column:1/-1;display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.nb-layer .nb-lrow input[type=range]{width:110px;accent-color:#0d7475}
.nb-layer button{min-width:36px;min-height:36px}
.nb-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}
.nb-actions button,.nb-pop .nb-btn{min-height:36px;padding:0 12px}
/* ---- Studio: the Journal's dark workspace. Dark chrome so paper and colour stand out; one line-icon set; teal accent. */
.nb-icon{display:block;flex:none;pointer-events:none}
.nb-ib:not([hidden]){display:inline-flex!important;align-items:center;justify-content:center;gap:6px}
.nb-ib.nb-only{padding:0!important}
dialog.nb-studio{--surface:#1b1d22;--text:#e9ecef;--note-line:#ffffff14;--accent-soft:#68cfcb24;--st-bg:#111317;--st-bar:#1b1d22;--st-raise:#262a31;--st-raise2:#30353d;--st-line:#ffffff14;--st-dim:#a3abb5;--st-accent:#68cfcb;--st-on-accent:#0c2524;color-scheme:dark;background:var(--st-bg)!important;color:var(--text)}
dialog.nb-studio,dialog.nb-studio button,dialog.nb-studio input,dialog.nb-studio select{font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","Inter",system-ui,sans-serif}
dialog.nb-studio .note-body{background:var(--st-bg)}
dialog.nb-studio .note-head{background:var(--st-bar);border-bottom:1px solid var(--st-line);min-height:52px;padding-left:16px}
dialog.nb-studio .note-heading h2{font-size:15px;font-weight:650;letter-spacing:-.01em;color:#fff}
dialog.nb-studio .note-status{color:var(--st-dim)}
dialog.nb-studio .note-head button,dialog.nb-studio .note-command-menu>summary{background:transparent;border:1px solid transparent;color:var(--text);border-radius:10px;min-height:34px;padding:6px 12px;font-weight:550;transition:background .15s,color .15s}
dialog.nb-studio .note-head button:hover,dialog.nb-studio .note-command-menu>summary:hover{background:var(--st-raise)}
dialog.nb-studio .note-head button.primary{background:var(--st-accent);color:var(--st-on-accent);border-color:var(--st-accent);box-shadow:0 0 0 1px #68cfcb33,0 4px 14px #68cfcb2e}
dialog.nb-studio .note-head button[aria-expanded=true]{background:var(--st-raise2);border-color:var(--st-line)}
dialog.nb-studio .note-head .note-exit{background:var(--st-raise2);color:#fff;border-color:transparent}
dialog.nb-studio .note-command-panel{background:var(--st-raise);border:1px solid var(--st-line);border-radius:14px;box-shadow:0 18px 50px #0008}
dialog.nb-studio .note-toolbar{background:var(--st-bar);border-bottom:1px solid var(--st-line);padding:6px 10px 8px}
dialog.nb-studio .nb-tools{gap:6px 8px}
dialog.nb-studio .nb-group{background:#ffffff08;border:1px solid var(--st-line);border-radius:14px;padding:3px;gap:2px}
dialog.nb-studio .nb-group+.nb-group{border-left:1px solid var(--st-line);padding-left:3px}
dialog.nb-studio .nb-tools button{background:transparent;border:0;color:var(--st-dim);border-radius:11px;min-width:40px;min-height:40px;padding:0 10px;font-weight:600;font-size:13px;transition:background .15s,color .15s,box-shadow .15s}
dialog.nb-studio .nb-tools button:hover:not(:disabled){background:var(--st-raise);color:var(--text)}
dialog.nb-studio .nb-tools button:disabled{opacity:.35}
dialog.nb-studio .nb-tools button[aria-pressed=true]{background:var(--accent-soft);color:var(--st-accent);border:0;box-shadow:inset 0 0 0 1px #68cfcb59}
dialog.nb-studio .nb-tools .nb-tool[aria-pressed=true]{background:var(--st-accent);color:var(--st-on-accent);box-shadow:0 4px 14px #68cfcb40}
dialog.nb-studio .nb-swatch{min-width:34px!important;width:34px}
dialog.nb-studio .nb-swatch i{width:20px;height:20px;box-shadow:inset 0 0 0 1.5px #ffffff4d}
dialog.nb-studio .nb-swatch[aria-pressed=true]{background:transparent!important;box-shadow:none!important}
dialog.nb-studio .nb-swatch[aria-pressed=true] i{box-shadow:0 0 0 2px var(--st-bar),0 0 0 4px #fff}
dialog.nb-studio .nb-all-colours i{border-radius:50%;background:conic-gradient(#e94f4f,#f2c94c,#6fcf97,#56ccf2,#9b51e0,#e94f4f)!important;box-shadow:inset 0 0 0 1px #ffffff26}
dialog.nb-studio .nb-range{color:var(--st-dim);font-weight:600;letter-spacing:.02em;text-transform:uppercase;font-size:10px;padding:0 6px}
dialog.nb-studio .nb-count{color:var(--st-dim)}
dialog.nb-studio input[type=range]{-webkit-appearance:none;appearance:none;height:22px;background:transparent!important;border:0!important;box-shadow:none!important;padding:0!important;accent-color:var(--st-accent)}
dialog.nb-studio input[type=range]::-webkit-slider-runnable-track{height:4px;border-radius:2px;background:linear-gradient(90deg,var(--st-accent),#ffffff2e)}
dialog.nb-studio input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:18px;height:18px;margin-top:-7px;border-radius:50%;background:#fff;box-shadow:0 1px 4px #0009,0 0 0 3px #68cfcb55}
dialog.nb-studio input[type=range]::-moz-range-track{height:4px;border-radius:2px;background:#ffffff2e}
dialog.nb-studio input[type=range]::-moz-range-progress{height:4px;border-radius:2px;background:var(--st-accent)}
dialog.nb-studio input[type=range]::-moz-range-thumb{width:18px;height:18px;border:0;border-radius:50%;background:#fff;box-shadow:0 1px 4px #0009}
dialog.nb-studio .note-canvas{background:var(--st-bg)}
dialog.nb-studio .note-subject{background:var(--st-bg)!important;color:#fff!important;border:0!important;font-weight:700;letter-spacing:-.02em}
dialog.nb-studio .note-subject::placeholder{color:#6f7782}
dialog.nb-studio .nb{background:var(--st-bg)}
dialog.nb-studio .nb-page{box-shadow:0 0 0 1px #0006,0 12px 40px #0009,0 2px 6px #0006;border-radius:2px}
dialog.nb-studio .nb-page.nb-current{outline:2px solid #68cfcb80;outline-offset:4px}
dialog.nb-studio .nb-no{color:#6f7782}
dialog.nb-studio .nb-ref{background:#16181c}
dialog.nb-studio .nb-ref-head{background:var(--st-bar);border-bottom:1px solid var(--st-line);padding:6px 8px;gap:2px;flex-wrap:nowrap}
dialog.nb-studio .nb-ref-name{flex:1 1 40px}@media (max-width:600px){dialog.nb-studio .nb-ref-name{display:none}}
dialog.nb-studio .nb-ref-hint{display:none}
dialog.nb-studio .nb-ref-head:has(.nb-ref-hint:not([hidden])){flex-wrap:wrap}
dialog.nb-studio .nb-ref-head:has(.nb-ref-hint:not([hidden])) .nb-ref-hint{display:block}
dialog.nb-studio .nb-ref-name{color:#fff}
dialog.nb-studio .nb-ref-head button{background:transparent;border:0;color:var(--st-dim);border-radius:10px;min-height:36px;min-width:36px;padding:0 8px;font-weight:600;flex:none}
dialog.nb-studio .nb-ref-head button:hover{background:var(--st-raise);color:var(--text)}
dialog.nb-studio .nb-ref-head button[aria-pressed=true]{background:var(--st-accent)!important;color:var(--st-on-accent)!important}
dialog.nb-studio .nb-ref-head input{background:var(--st-raise);color:#fff;border:1px solid var(--st-line);border-radius:8px}
dialog.nb-studio .nb-ref-head span{color:var(--st-dim)}
dialog.nb-studio .nb-ref-hint{color:var(--st-accent)}
dialog.nb-studio .nb-ref-page{box-shadow:0 8px 30px #0008}
dialog.nb-studio .nb-divider{background:var(--st-bar)}
dialog.nb-studio .nb-divider::after{background:#ffffff3d}
dialog.nb-studio .nb-pop,dialog.nb-studio .nb-bar{background:#1e2126f2;-webkit-backdrop-filter:blur(20px) saturate(1.4);backdrop-filter:blur(20px) saturate(1.4);color:var(--text);border:1px solid #ffffff1c;box-shadow:0 24px 60px #000a,0 2px 8px #0006}
dialog.nb-studio .nb-pop{border-radius:18px;padding:16px}
dialog.nb-studio .nb-bar{border-radius:16px;padding:5px;gap:2px}
dialog.nb-studio .nb-pop h3{font-size:15px;font-weight:650;color:#fff;margin:0 0 12px}
dialog.nb-studio .nb-pop h4{color:var(--st-dim);font-size:11px}
dialog.nb-studio .nb-pop button,dialog.nb-studio .nb-bar button{background:var(--st-raise);color:var(--text);border:1px solid transparent;border-radius:10px;font-weight:600;font-size:13px;transition:background .15s}
dialog.nb-studio .nb-pop button:hover:not(:disabled),dialog.nb-studio .nb-bar button:hover:not(:disabled){background:var(--st-raise2)}
dialog.nb-studio .nb-pop button:disabled,dialog.nb-studio .nb-bar button:disabled{opacity:.35}
dialog.nb-studio .nb-bar button{background:transparent}
dialog.nb-studio .nb-pop button[aria-pressed=true]{background:var(--accent-soft);color:var(--st-accent);box-shadow:inset 0 0 0 1px #68cfcb59}
dialog.nb-studio .nb-pop .nb-btn{background:var(--st-raise2)}
dialog.nb-studio .nb-actions button:first-child{background:var(--st-accent);color:var(--st-on-accent)}
dialog.nb-studio .nb-pop select,dialog.nb-studio .nb-pop input:not([type=range]):not([type=checkbox]):not([type=color]){background:var(--st-bg);color:var(--text);border:1px solid #ffffff24;border-radius:9px;min-height:36px;padding:0 10px}
dialog.nb-studio .nb-layer{border:1px solid var(--st-line);border-radius:14px;background:#ffffff06;padding:8px;gap:8px}
dialog.nb-studio .nb-layer[aria-current=true]{border-color:#68cfcb80;background:var(--accent-soft)}
dialog.nb-studio .nb-layer .nb-lname{background:none!important;color:#fff;font-size:14px}
dialog.nb-studio .nb-layer button:not(.nb-lname){background:transparent;color:var(--st-dim)}
dialog.nb-studio .nb-layer button:not(.nb-lname):hover:not(:disabled){background:var(--st-raise2);color:var(--text)}
dialog.nb-studio .nb-thumb{border:1px solid var(--st-line);border-radius:12px;background:#ffffff06;color:var(--text)}
dialog.nb-studio .nb-thumb[aria-current=true]{border-color:#68cfcb80;background:var(--accent-soft)}
dialog.nb-studio .nb-form{color:var(--text)}
dialog.nb-studio .nb-form output{color:var(--st-dim)}
dialog.nb-studio .nb-preview{box-shadow:0 0 0 1px var(--st-line);border-radius:12px}
dialog.nb-studio .nb-other-colour{color:var(--text)}
dialog.nb-studio .nb-hover.nb-erase{border-color:#fff}
dialog.nb-studio .note-metadata{background:var(--st-bar);color:var(--text);border-left:1px solid var(--st-line)}
dialog.nb-studio .note-metadata select,dialog.nb-studio .note-metadata input,dialog.nb-studio .note-metadata textarea{background:var(--st-bg);color:var(--text);border:1px solid #ffffff24;border-radius:9px}
@media (prefers-reduced-motion:reduce){dialog.nb-studio *{transition:none!important}.nb-flash{animation:none}}
dialog.nb-studio .note-heading.nb-titled{display:flex;align-items:center;gap:12px;min-width:0;flex:1 1 auto}
dialog.nb-studio .note-heading.nb-titled h2{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
dialog.nb-studio .note-heading .note-subject{flex:1 1 auto;min-width:80px;max-width:640px;font-size:15px!important;font-weight:650;line-height:1.2;padding:6px 8px!important;margin:0!important;border-radius:8px;text-overflow:ellipsis;background:transparent!important}
dialog.nb-studio .note-heading .note-subject:focus{background:var(--st-raise)!important;outline:none}
dialog.nb-studio .note-heading .note-status{white-space:nowrap;font-size:12px}
dialog.nb-studio .note-head{min-height:48px;padding-top:4px;padding-bottom:4px}
dialog.nb-studio .note-toolbar{padding:5px 8px}
dialog.nb-studio .nb-tools{flex-wrap:wrap;gap:5px}
dialog.nb-studio .nb-tools button{min-width:36px;min-height:38px;padding:0 6px}
dialog.nb-studio .nb-swatch{min-width:28px!important;width:28px}
dialog.nb-studio .nb-range input{width:84px;margin:0}
dialog.nb-studio .nb-range{padding:0 6px 0 4px;gap:0}
dialog.nb-studio .nb-range>span{display:none}
dialog.nb-studio .nb-widths:not([hidden]){display:flex;gap:2px}
dialog.nb-studio .nb-tools .nb-width{min-width:30px;padding:0 5px;font-variant-numeric:tabular-nums;font-size:12px}
dialog.nb-studio .nb-pages-btn{gap:6px;padding:0 8px!important}
dialog.nb-studio .nb-pages-btn .nb-count{padding:0;color:inherit}
dialog.nb-studio .nb-view{font-variant-numeric:tabular-nums;min-width:56px!important}
dialog.nb-studio .nb-view-row{display:flex;gap:6px;margin-bottom:8px}
dialog.nb-studio .nb-pop .nb-group{display:flex;gap:6px;background:none;border:0;padding:0}
dialog.nb-studio .nb-pop .nb-ib{padding:0 12px!important;min-height:38px}
.nb-flash{position:fixed;left:50%;top:22%;transform:translateX(-50%);z-index:60;padding:8px 18px;border-radius:999px;background:#1e2126e6;color:#fff;font:600 14px -apple-system,system-ui,sans-serif;pointer-events:none;animation:nbflash .9s ease forwards}
@keyframes nbflash{0%{opacity:0;transform:translate(-50%,6px)}15%{opacity:1;transform:translate(-50%,0)}75%{opacity:1}100%{opacity:0}}
dialog.nb-studio .nb-quick{padding:10px;display:grid;gap:8px}
dialog.nb-studio .nb-quick h3{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
dialog.nb-studio .nb-quick-row{display:flex;flex-wrap:wrap;gap:4px;justify-content:center}
dialog.nb-studio .nb-quick-row button{min-width:42px;min-height:42px;background:transparent}
dialog.nb-studio .nb-quick-row .nb-tool[aria-pressed=true]{background:var(--st-accent);color:var(--st-on-accent)}
dialog.nb-studio .nb-quick-row .nb-width{padding:0 10px;font-size:13px}
@media (max-width:600px){dialog.nb-studio .note-heading .note-status{display:none}}
@media (max-width:600px){dialog.nb-studio .note-toolbar{padding:6px 0 8px}dialog.nb-studio .nb-tools{flex-wrap:nowrap;overflow-x:auto;overscroll-behavior-x:contain;scrollbar-width:none;padding:0 8px;scroll-padding:0 8px}dialog.nb-studio .nb-tools::-webkit-scrollbar{display:none}dialog.nb-studio .nb-group{flex:none}}
`;
let styleAdded = false;
function el(tag, text, cls) { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; }
function button(label, onClick, {text = label, cls = '', pressed, icon: name} = {}) {
  const m = !name && /^(\S+)(?:\s+(.*))?$/u.exec(text || ''), glyph = m && GLYPH_ICON[m[1]];
  if (glyph) { name = glyph; text = m[2] || ''; }
  const b = el('button', null, cls); b.type = 'button'; b.setAttribute('aria-label', label); b.title = label;
  const svg = name && typeof document !== 'undefined' ? icon(name) : null;
  if (svg) { b.append(svg); b.classList.add('nb-ib'); if (text) b.append(el('span', text)); else b.classList.add('nb-only'); } else b.textContent = text;
  if (pressed !== undefined) b.setAttribute('aria-pressed', String(pressed));
  b.addEventListener('click', onClick); return b;
}
const SVG = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs = {}) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
// ---- Icons: one consistent set of line icons (24 px grid, 1.75 px stroke, round ends), drawn for KeepIt.
const ICONS = {
  pencil: 'M4 20l1.2-4.6L15.6 5a2 2 0 012.8 0l.6.6a2 2 0 010 2.8L8.6 18.8z|M13.8 6.8l3.4 3.4|M5.2 15.4l3.4 3.4',
  technical: 'M14.5 3.5l6 6|M16 5l-8.5 8.5 3 3L19 8|M7.5 13.5L5.5 18.5l5-2|M5.5 18.5L3 21',
  fountain: 'M12 3c3.2 3 5.2 6 5.2 9.2L12 21l-5.2-8.8C6.8 9 8.8 6 12 3z|M12 21v-6.2|C12 12.6 1.6',
  marker: 'M9 3h6v5l2 2.5V21H7V10.5L9 8z|M7 14h10|M9 8h6',
  highlighter: 'M8.5 13.5L16 3l5 3.5-7.5 10.5z|M8.5 13.5l-1.5 4h4l2.5-.5|M4 21h16',
  blender: 'C9 12 5.5|C15 12 5.5',
  watercolour: 'M10.2 14.6L19.4 5.4a1.9 1.9 0 00-2.7-2.7L7.4 12|M7.4 12c-2 .2-3 1.6-3.2 3.4C4 17.8 3.4 19.4 2.5 20.5c3.4.4 6.4-.4 7.4-2.8.5-1.2.5-2.3.3-3.1z',
  eraser: 'M7.5 20h12|M4.6 14.6l8.8-8.8a2 2 0 012.8 0l3 3a2 2 0 010 2.8L12 19.8H9.8z|M9 10.2l5.4 5.4',
  select: 'D4 7V5a1 1 0 011-1h2|D10 4h4|D17 4h2a1 1 0 011 1v2|D20 10v4|D20 17v2a1 1 0 01-1 1h-2|D14 20h-4|D7 20H5a1 1 0 01-1-1v-2|D4 14v-4',
  undo: 'M9 14L4 9l5-5|M4 9h10.5a5.5 5.5 0 010 11H11',
  redo: 'M15 14l5-5-5-5|M20 9H9.5a5.5 5.5 0 000 11H13',
  minus: 'M5 12h14', plus: 'M12 5v14|M5 12h14',
  guides: 'M4 20V4l16 16z|M8 16v-4.2l4.2 4.2z|M4 8h2|M4 12h2',
  split: 'R3 4 8 16 1.5|R13 4 8 16 1.5|M15.5 9h3|M15.5 12h3|M15.5 15h2',
  picture: 'R3 5 18 14 2|C8.5 10 1.5|M21 16l-5-5-8.5 8',
  pageAdd: 'M14 3H6.5A1.5 1.5 0 005 4.5v15A1.5 1.5 0 006.5 21h11a1.5 1.5 0 001.5-1.5V8z|M14 3v5h5|M12 11.5v6|M9 14.5h6',
  pages: 'R4 4 7 7 1.5|R13 4 7 7 1.5|R4 13 7 7 1.5|R13 13 7 7 1.5',
  paper: 'M6.5 3h11A1.5 1.5 0 0119 4.5v15a1.5 1.5 0 01-1.5 1.5h-11A1.5 1.5 0 015 19.5v-15A1.5 1.5 0 016.5 3z|M8 8h8|M8 12h8|M8 16h5',
  layers: 'M12 3l9 4.8-9 4.8-9-4.8z|M3 12.2l9 4.8 9-4.8|M3 16.4l9 4.8 9-4.8',
  finger: 'M9 11.5V4.8a1.6 1.6 0 013.2 0v5.7|M12.2 10V8.8a1.6 1.6 0 013.2 0v2|M15.4 10.6a1.6 1.6 0 013.2 0V15a6 6 0 01-6 6h-.8a6 6 0 01-5-2.7L4 15.3a1.6 1.6 0 012.6-1.9L9 15.8',
  fit: 'M4 9V4h5|M20 9V4h-5|M4 15v5h5|M20 15v5h-5',
  tune: 'M4 6h9|M17 6h3|C15 6 2|M4 12h3|M11 12h9|C9 12 2|M4 18h11|M19 18h1|C17 18 2',
  trash: 'M4 7h16|M9.5 7V4.5h5V7|M6.5 7l1 13h9l1-13|M10.5 11v5.5|M13.5 11v5.5',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z|C12 12 3',
  eyeOff: 'M3 3l18 18|M10.6 6.1A9.6 9.6 0 0112 5.5C18 5.5 21.5 12 21.5 12a17 17 0 01-2.8 3.6|M6.4 7.4C4 9.1 2.5 12 2.5 12S6 18.5 12 18.5c1.6 0 3-.4 4.2-1|M9.9 9.9a3 3 0 004.2 4.2',
  up: 'M12 19V5|M6 11l6-6 6 6', down: 'M12 5v14|M6 13l6 6 6-6', left: 'M19 12H5|M11 6l-6 6 6 6', right: 'M5 12h14|M13 6l6 6-6 6',
  duplicate: 'R8 8 12 12 2|M16 8V5.5A1.5 1.5 0 0014.5 4h-9A1.5 1.5 0 004 5.5v9A1.5 1.5 0 005.5 16H8',
  merge: 'M12 3v11|M7 9.5l5 5 5-5|M4 20h16',
  rename: 'M4 20h4L19 9l-4-4L4 16z|M13.5 6.5l4 4',
  swap: 'M7 4L3 8l4 4|M3 8h14|M17 12l4 4-4 4|M21 16H7',
  capture: 'M4 8V5a1 1 0 011-1h3|M16 4h3a1 1 0 011 1v3|M20 16v3a1 1 0 01-1 1h-3|M8 20H5a1 1 0 01-1-1v-3|R8.5 8.5 7 7 1',
  library: 'M5 4h4v16H5z|M11 4h4v16h-4z|M16.5 5.2l3.8-1 3 14.5',
  close: 'M6 6l12 12|M18 6L6 18',
  turnLeft: 'M4 4v5h5|M4.5 9A8 8 0 1112 20', turnRight: 'M20 4v5h-5|M19.5 9A8 8 0 1012 20',
  copy: 'R8 8 12 12 2|M16 8V5.5A1.5 1.5 0 0014.5 4h-9A1.5 1.5 0 004 5.5v9A1.5 1.5 0 005.5 16H8',
  cut: 'C6 18 2.5|C18 18 2.5|M8 16.2L18 4|M16 16.2L6 4',
  paste: 'R5 5 14 16 2|M9 3h6v4H9z',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  pdf: 'M14 3H6.5A1.5 1.5 0 005 4.5v15A1.5 1.5 0 006.5 21h11a1.5 1.5 0 001.5-1.5V8z|M14 3v5h5|M8.5 13h7|M8.5 16.5h5',
  paintLayer: 'M12 3l9 4.8-9 4.8-9-4.8z|M3 12.2l9 4.8 9-4.8|M18.5 15.5s2 2.3 2 3.5a2 2 0 01-4 0c0-1.2 2-3.5 2-3.5z',
};
// 'M…' path, 'D…' dashed path, 'C x y r' circle, 'R x y w h r' rounded rectangle; parts separated by '|'.
export function icon(name) {
  const spec = ICONS[name]; if (!spec) return null;
  const svg = svgEl('svg', {viewBox: '0 0 24 24', width: 20, height: 20, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.75, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'nb-icon'});
  for (const part of spec.split('|')) {
    const kind = part[0], rest = part.slice(1).trim(), n = rest.split(/\s+/).map(Number);
    if (kind === 'C') svg.append(svgEl('circle', {cx: n[0], cy: n[1], r: n[2]}));
    else if (kind === 'R') svg.append(svgEl('rect', {x: n[0], y: n[1], width: n[2], height: n[3], rx: n[4] || 0}));
    else svg.append(svgEl('path', {d: kind === 'D' ? 'M' + rest : part}));
  }
  return svg;
}
// The glyphs buttons were written with, and the icon each now shows (a word after the glyph stays as its label).
const GLYPH_ICON = {'↶': 'undo', '↷': 'redo', '−': 'minus', '+': 'plus', '📐': 'guides', '📄': 'pdf', '🖼': 'picture', '☝': 'finger', '⤢': 'fit',
  '🗑': 'trash', '↑': 'up', '↓': 'down', '←': 'left', '→': 'right', '⧉': 'duplicate', '⤓': 'merge', '✎': 'rename', '⇄': 'swap', '⬚': 'capture',
  '⟲': 'turnLeft', '⟳': 'turnRight', '✕': 'close', '×': 'close', '👁': 'eye'};

// The colour palette, row by row as it is shown under "All colours": greys, strong colours, soft tints, muted earth
// tones and quiet blues and greens. The toolbar keeps a few of them at hand for each kind of tool.
export const PALETTE = [
  ['#202426', 'Charcoal'], ['#2f3537', 'Graphite'], ['#667177', 'Slate'], ['#b7bdc0', 'Silver'], ['#f7f8f6', 'Paper white'],
  ['#0d7475', 'Teal'], ['#e5ac3e', 'Gold'], ['#b84e5c', 'Rose red'], ['#98651c', 'Ochre'], ['#81738e', 'Mauve'],
  ['#e1e2d8', 'Stone'], ['#d4e9e7', 'Mint mist'], ['#f6e5bf', 'Cream'], ['#f3d9dd', 'Blush'], ['#e5dfec', 'Lilac mist'],
  ['#7a7f87', 'Steel'], ['#e1dcd2', 'Linen'], ['#b39b83', 'Taupe'], ['#65776d', 'Moss'], ['#c4d3d0', 'Sea glass'],
  ['#aebbaa', 'Sage'], ['#c4cbae', 'Celery'], ['#c4aa91', 'Sand'], ['#5e7892', 'Denim'], ['#b6ddea', 'Sky'],
];
// Quick colours for the watercolour brush: clear pigment colours that mix well (any colour can still be picked).
const WASHES = [['#2a3f9e', 'Ultramarine'], ['#f0c419', 'Lemon yellow'], ['#c2305a', 'Rose'], ['#a0522d', 'Burnt sienna'], ['#3f7a3a', 'Sap green'], ['#1f2a33', 'Payne’s grey']];
const colourName = c => PALETTE.find(([v]) => v === c)?.[1] || WASHES.find(([v]) => v === c)?.[1] || c;
const PENS = ['#202426', '#0d7475', '#b84e5c', '#5e7892', '#98651c', '#81738e'];
const HIGHLIGHTS = ['#e5ac3e', '#b6ddea', '#b84e5c', '#aebbaa', '#81738e']; // strong enough to show through a see-through highlighter
// Colours that were the starting colours before this palette: a tool still on one of them moves to the new start.
const OLD_DEFAULTS = {ink: '#1b2a38', highlighter: '#ffe14d'};
// Every tool, its icon and its starting settings. Sizes are millimetres on paper: [default, min, max, step].
export const TOOLS = {
  pencil: {label: 'Pencil', icon: '✏', size: [.5, .1, 3, .05], opacity: .9, smoothing: .2, pressure: .8, curve: 1, taper: 0, tilt: .7, grain: .6},
  technical: {label: 'Technical pen', icon: '✎', size: [.3, .1, 2, .05], opacity: 1, smoothing: .35, pressure: 0, curve: 1, taper: 0},
  fountain: {label: 'Fountain pen', icon: '✒', size: [1, .3, 4, .1], opacity: 1, smoothing: .45, pressure: .6, curve: 1, taper: .45, nib: -1, contrast: .75},
  marker: {label: 'Marker', icon: '▮', size: [2.5, .5, 8, .1], opacity: .75, smoothing: .4, pressure: .2, curve: 1, taper: 0},
  highlighter: {label: 'Highlighter', icon: '▍', size: [5, 2, 12, .5], opacity: .4, smoothing: .5, pressure: 0, curve: 1, taper: 0},
  blender: {label: 'Blender', icon: '☁', size: [4, 1, 15, .5], strength: .5, smoothing: .2, pressure: .5, curve: 1},
  watercolour: {label: 'Watercolour', icon: '💧', size: [8, 1, 40, .5], opacity: .4, smoothing: .2, pressure: .6, curve: 1, grain: .5},
  eraser: {label: 'Eraser', icon: '⌫', size: [3, .5, 20, .5], opacity: 1, smoothing: .1, pressure: .3, curve: 1, mode: 'partial'},
  select: {label: 'Select', icon: '⬚', mode: 'lasso'},
};
const INK = ['pencil', 'technical', 'fountain', 'marker'];
const TOOL_KEY = 'keepit-notebook-tools', FINGER_KEY = 'keepit-notebook-finger';
function defaults(id) { const d = TOOLS[id], o = {}; for (const [k, v] of Object.entries(d)) if (k !== 'label' && k !== 'icon') o[k] = Array.isArray(v) ? v[0] : v; o.color = id === 'highlighter' ? HIGHLIGHTS[0] : id === 'watercolour' ? WASHES[0][0] : PENS[0]; return o; }
function loadTools() {
  let saved = {}; try { saved = JSON.parse(localStorage.getItem(TOOL_KEY) || '{}') || {}; } catch {}
  const set = {};
  for (const id of Object.keys(TOOLS)) {
    const d = defaults(id), s = saved.settings?.[id] || {};
    set[id] = {...d};
    for (const k of Object.keys(d)) if (k === 'color' ? isColor(s[k]) : k === 'mode' ? typeof s[k] === 'string' : Number.isFinite(s[k])) set[id][k] = s[k];
    if (set[id].color === (id === 'highlighter' ? OLD_DEFAULTS.highlighter : OLD_DEFAULTS.ink)) set[id].color = d.color;
    if (Array.isArray(TOOLS[id].size)) set[id].size = num(set[id].size, TOOLS[id].size[1], TOOLS[id].size[2], d.size);
  }
  return {settings: set, tool: TOOLS[saved.tool] ? saved.tool : 'pencil'};
}
// The shape of one point of ink from what the Pencil reports. Pressure (with a soft-to-firm curve), tilt (the pencil
// shades wider and lighter when laid low), and for the fountain pen the angle of its broad nib: fixed, or following
// the barrel roll (Apple Pencil Pro "twist", where Safari reports it), or the pencil's tilt direction.
export function inkPoint(id, set, ev, dir) {
  const pen = ev.pointerType === 'pen', raw = pen ? (ev.pressure || .5) : .5, pc = Math.pow(Math.max(.01, raw), set.curve ?? 1);
  const pf = Math.max(.15, 1 + (set.pressure || 0) * (pc - .5) * 1.6);
  // How far the pen leans (0 upright, 1 at 60° or more), from tiltX/tiltY or, where only that is given, the altitude angle.
  const lean = Math.max(Math.hypot(ev.tiltX || 0, ev.tiltY || 0), Number.isFinite(ev.altitudeAngle) ? 90 - ev.altitudeAngle * 180 / Math.PI : 0);
  const tilt = pen ? Math.min(1, Math.max(0, lean) / 60) : 0;
  const azimuth = ev.tiltX || ev.tiltY ? Math.atan2(ev.tiltY, ev.tiltX) : Number.isFinite(ev.azimuthAngle) && tilt > 0 ? ev.azimuthAngle : null;
  let w = set.size * pf, a = 1;
  if (id === 'pencil') {
    w *= 1 + 2.2 * (set.tilt || 0) * tilt * tilt;
    a = Math.max(.12, Math.min(1, 1 - (set.pressure || 0) * .7 + (set.pressure || 0) * .7 * pc * 1.4)) * (1 - .55 * (set.tilt || 0) * tilt);
  }
  if (id === 'fountain') {
    const nib = set.nib >= 0 ? set.nib * Math.PI / 180 : pen && ev.twist ? ev.twist * Math.PI / 180 : pen && azimuth !== null ? azimuth + Math.PI / 2 : Math.PI / 4;
    const d = dir ?? nib + Math.PI / 2;
    w *= (1 - set.contrast) + set.contrast * Math.abs(Math.sin(d - nib));
  }
  return {w: Math.max(.04, w), a};
}

export function mountNotebook({element, toolbar, document: doc, assets = [], onChange, onError = () => {}, pages: givenPages = null, single = false, pdf = null}) {
  setTimeout(() => { try { toothMap(); } catch {} }, 400); // the pencil's paper, made before the first stroke needs it
  if (!styleAdded) { const s = el('style'); s.textContent = STYLE; document.head.append(s); styleAdded = true; }
  const studio = (toolbar || element)?.closest?.('dialog'); studio?.classList.add('nb-studio'); // the Journal's dark workspace
  // The title moves up into the header bar, so the page gets the room (it goes back when the Journal closes).
  const subject = studio?.querySelector('.note-subject'), heading = studio?.querySelector('.note-heading'), subjectHome = subject && [subject.parentNode, subject.nextSibling];
  if (subject && heading) { heading.prepend(subject); heading.classList.add('nb-titled'); }
  const byId = new Map(assets.map(a => [a.id, a]));
  const root = el('div', null, 'nb'); root.setAttribute('aria-label', 'Notebook pages');
  // The Journal scrolls its own pages, so a PDF can sit beside them (or above them on a phone) without scrolling away.
  const shell = el('div', null, 'nb-shell'), scroller = el('div', null, 'nb-scroll'), refPane = el('section', null, 'nb-ref'), divider = el('div', null, 'nb-divider');
  refPane.hidden = divider.hidden = true; refPane.setAttribute('aria-label', 'PDF beside the page');
  divider.setAttribute('role', 'separator'); divider.setAttribute('aria-label', 'Resize the PDF and the pages'); divider.tabIndex = 0;
  scroller.append(root); shell.append(refPane, divider, scroller); element.replaceChildren(shell);
  const host = element.closest('.note-canvas'); host?.classList.add('nb-host'); element.classList.add('nb-element');
  const entries = []; // {page, asset, dirty, gen, locked, view}
  const styles = loadStyles(), toolState = loadTools(), settings = toolState.settings;
  let tool = toolState.tool, previousTool = tool === 'eraser' ? 'pencil' : 'eraser', editable = true, destroyed = false, current = 0, zoom = 1, fitWhole = false;
  let finger = (() => { try { const v = localStorage.getItem(FINGER_KEY); return v == null ? matchMedia('(max-width: 700px)').matches : v === '1'; } catch { return false; } })();
  let penSeen = false, inking = null, ruler = null, sel = null, clipboard = null, lastInput = 0;
  const MAX_STROKES = 20000, BUDGET = 9e6, history = [], redo = [];
  const saveTools = () => { try { localStorage.setItem(TOOL_KEY, JSON.stringify({settings, tool})); } catch {} };
  const hoverDot = el('div', null, 'nb-hover'); hoverDot.hidden = true; root.append(hoverDot);

  // ---- toolbar
  const tools = el('div', null, 'nb-tools'); tools.setAttribute('role', 'group'); tools.setAttribute('aria-label', 'Writing tools');
  const toolButtons = {}, toolGroup = el('div', null, 'nb-group');
  for (const [id, d] of Object.entries(TOOLS)) {
    // Tapping the tool already in use goes back to the previous one: a one-tap pen ⇄ eraser switch.
    toolButtons[id] = button(d.label, () => setTool(id === tool && previousTool !== id ? previousTool : id), {text: '', icon: id, cls: 'nb-tool', pressed: id === tool});
    toolGroup.append(toolButtons[id]);
  }
  const colorGroup = el('div', null, 'nb-group'), tuneGroup = el('div', null, 'nb-group');
  const sizeRange = rangeControl('Size', v => { settings[tool].size = v; saveTools(); }), alphaRange = rangeControl('Opacity', v => { settings[tool][tool === 'blender' ? 'strength' : 'opacity'] = v; saveTools(); });
  const tuneBtn = button('Tool settings', () => tunePanel(), {text: '', icon: 'tune'});
  // Technical pens come in fixed, reliable widths (in mm), like a set of real ones.
  const PEN_WIDTHS = [.3, .5, .8, 1.2], widthGroup = el('div', null, 'nb-widths'), widthBtns = PEN_WIDTHS.map(w => {
    const b = button(`Pen width ${w} mm`, () => { settings[tool].size = w; saveTools(); renderControls(); }, {text: String(w), cls: 'nb-width'});
    widthGroup.append(b); return b;
  });
  tuneGroup.append(sizeRange.wrap, widthGroup, tuneBtn);
  const undoBtn = button('Undo', () => undo(), {text: '↶'}), redoBtn = button('Redo', () => redoStep(), {text: '↷'});
  const viewBtn = button('View: zoom, whole page, finger drawing', () => viewPanel(), {text: '100%', cls: 'nb-view'});
  const zoomOut = button('Zoom out', () => setZoom(zoom / 1.25), {text: '−'}), zoomLabel = button('Zoom to page width', () => { fitWhole = false; setZoom(1); }, {text: '100%'}), zoomIn = button('Zoom in', () => setZoom(zoom * 1.25), {text: '+'});
  const rulerBtn = button('Guides: ruler, set square, protractor', () => toggleRuler(), {text: '📐', pressed: false}), pdfBtn = button('PDF beside the page', () => pdfPanel(), {text: '', icon: 'split', pressed: false});
  const pictureBtn = button('Insert a picture', () => pickPicture(), {text: '', icon: 'picture'});
  const pageCount = el('span', '', 'nb-count'); pageCount.setAttribute('aria-live', 'polite');
  const addBtn = button('Add page', () => addPage(), {text: '', icon: 'pageAdd'}), pagesBtn = button('Pages', () => pagesPanel(), {text: '', icon: 'pages'}), paperBtn = button('Paper style', () => paperPanel(), {text: '', icon: 'paper'}), layersBtn = button('Layers', () => layersPanel(), {text: '', icon: 'layers'});
  // Off: fingers scroll and zoom and only the pencil writes. On: a finger writes too (for use without a pencil).
  const fingerBtn = button('Draw with finger', () => setFinger(!finger), {text: '', icon: 'finger', pressed: finger});
  const fitBtn = button('Show the whole page', () => { fitWhole = !fitWhole; fitBtn.setAttribute('aria-pressed', String(fitWhole)); setZoom(1); scrollToPage(current); }, {text: '', icon: 'fit', pressed: false});
  const group = (...xs) => { const g = el('div', null, 'nb-group'); g.append(...xs); return g; };
  if (single) { pageCount.hidden = addBtn.hidden = pagesBtn.hidden = true; }
  // One row: what is used all the time is on it; zoom, whole page and finger drawing sit behind the zoom button.
  pagesBtn.replaceChildren(pageCount); pagesBtn.classList.remove('nb-only'); pagesBtn.classList.add('nb-pages-btn');
  tools.append(toolGroup, colorGroup, tuneGroup, group(undoBtn, redoBtn), group(rulerBtn, pdfBtn, pictureBtn), group(pagesBtn, addBtn, paperBtn, layersBtn, viewBtn));
  function viewPanel() {
    const p = openPanel(viewBtn, 'View'), row = el('div', null, 'nb-view-row');
    row.append(zoomOut, zoomLabel, zoomIn); p.append(row, group(fitBtn, fingerBtn));
    for (const [b, t] of [[fitBtn, 'Whole page'], [fingerBtn, 'Draw with finger']]) { b.querySelector('span')?.remove(); b.append(el('span', t)); b.classList.remove('nb-only'); }
  }
  toolbar.replaceChildren(tools);
  function rangeControl(label, onInput) {
    const wrap = el('label', null, 'nb-range'), text = el('span', label), input = el('input');
    input.type = 'range'; input.setAttribute('aria-label', label);
    input.addEventListener('input', () => onInput(Number(input.value)));
    wrap.append(text, input); return {wrap, input, text};
  }
  function setTool(id) {
    if (id !== tool) { previousTool = tool; if (tool === 'select') clearSelection(); }
    tool = id; saveTools();
    for (const [k, b] of Object.entries(toolButtons)) b.setAttribute('aria-pressed', String(k === id));
    renderControls(); renderBar();
  }
  function palettePanel(anchor) {
    const set = settings[tool], p = openPanel(anchor, 'All colours'), grid = el('div', null, 'nb-palette');
    for (const [c, name] of PALETTE) {
      const b = button('Colour ' + name, () => { setColor(c); closePanels(); }, {text: '', cls: 'nb-swatch', pressed: set.color === c});
      const dot = el('i'); dot.style.setProperty('--c', c); b.append(dot); b.title = name; grid.append(b);
    }
    const other = el('label', null, 'nb-other-colour'), pick = el('input');
    pick.type = 'color'; pick.value = set.color; pick.setAttribute('aria-label', 'Other colour');
    pick.addEventListener('change', () => { setColor(pick.value); closePanels(); });
    other.append(pick, el('span', 'Other colour'));
    p.append(grid, other);
  }
  function renderControls() {
    const set = settings[tool], d = TOOLS[tool];
    colorGroup.replaceChildren(); colorGroup.hidden = !(INK.includes(tool) || tool === 'highlighter' || tool === 'watercolour');
    const quick = (tool === 'highlighter' ? HIGHLIGHTS : tool === 'watercolour' ? WASHES.map(w => w[0]) : PENS).slice(0, 5);
    if (!colorGroup.hidden) {
      for (const c of quick) {
        const b = button('Colour ' + colourName(c), () => setColor(c), {text: '', cls: 'nb-swatch', pressed: set.color === c});
        const dot = el('i'); dot.style.setProperty('--c', c); b.append(dot); colorGroup.append(b);
      }
      // the colour in use, when it isn't one of the quick ones, followed by the whole palette
      const allBtn = button('All colours', () => palettePanel(allBtn), {text: '', cls: 'nb-swatch nb-all-colours', pressed: !quick.includes(set.color)});
      const cur = el('i'); cur.style.setProperty('--c', set.color); allBtn.append(cur); colorGroup.append(allBtn);
    }
    const fixed = tool === 'technical';
    if (fixed && !PEN_WIDTHS.some(w => Math.abs(set.size - w) < .001)) { set.size = PEN_WIDTHS.reduce((a, w) => Math.abs(w - set.size) < Math.abs(a - set.size) ? w : a); saveTools(); }
    sizeRange.wrap.hidden = !d.size || fixed; widthGroup.hidden = !fixed;
    widthBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(fixed && Math.abs(set.size - PEN_WIDTHS[i]) < .001)));
    if (d.size) Object.assign(sizeRange.input, {min: d.size[1], max: d.size[2], step: d.size[3], value: set.size});
    const alphaKey = tool === 'blender' ? 'strength' : 'opacity';
    alphaRange.wrap.hidden = true; // opacity, strength and paint load live in Tune, to keep the toolbar to one row alphaRange.text.textContent = tool === 'blender' ? 'Strength' : tool === 'eraser' ? 'Hardness' : tool === 'watercolour' ? 'Paint load' : 'Opacity';
    alphaRange.input.setAttribute('aria-label', alphaRange.text.textContent);
    if (alphaKey in set) Object.assign(alphaRange.input, {min: .05, max: 1, step: .05, value: set[alphaKey]});
    tuneBtn.hidden = false;
  }
  function setColor(c) {
    settings[tool].color = c; if (INK.includes(tool)) for (const id of INK) settings[id].color = c;
    if (sel && tool === 'select') recolorSelection(c);
    saveTools(); renderControls();
  }
  function setFinger(on) { finger = on; fingerBtn.setAttribute('aria-pressed', String(on)); root.classList.toggle('nb-finger', on); try { localStorage.setItem(FINGER_KEY, on ? '1' : '0'); } catch {} }

  // ---- pages and their layers
  function makeView(entry) {
    const wrap = el('div', null, 'nb-page'), paper = el('canvas'), svg = svgEl('svg', {'aria-hidden': 'true'}), no = el('div', '', 'nb-no');
    wrap.setAttribute('role', 'img');
    wrap.append(paper, svg); entry.view = {wrap, paper, layers: new Map(), svg, no, painted: false, rect: null};
    if (!entry.page.layers.some(l => l.id === entry.layer)) entry.layer = entry.page.layers.at(-1).id;
    syncLayers(entry);
    attachInk(entry);
    return entry;
  }
  function numberPages() {
    entries.forEach((e, i) => { e.view.no.textContent = `Page ${i + 1} of ${entries.length}`; e.view.wrap.setAttribute('aria-label', `Page ${i + 1} of ${entries.length}, ${TEMPLATES.find(t => t[0] === e.page.style.template)?.[1] || 'page'}`); e.view.wrap.classList.toggle('nb-current', i === current && entries.length > 1); });
    pageCount.textContent = `${Math.min(current + 1, entries.length)} / ${entries.length}`;
  }
  function rebuild() { root.replaceChildren(...entries.flatMap(e => [e.view.wrap, e.view.no]), hoverDot); numberPages(); layout(); drawOverlays(); }
  const dpr = () => Math.min(3, devicePixelRatio || 1);
  function baseWidth(page) {
    const avail = Math.max(200, (scroller.clientWidth || element.clientWidth || 600) - 24), byWidth = Math.min(avail, 900);
    if (!fitWhole) return byWidth;
    return Math.min(byWidth, Math.max(240, (scroller.clientHeight || innerHeight) - 50) * page.mm[0] / page.mm[1]);
  }
  function layout() {
    for (const e of entries) {
      const w = Math.round(baseWidth(e.page) * zoom), h = Math.round(w * e.page.mm[1] / e.page.mm[0]);
      if (e.view.w !== w || e.view.h !== h) { e.view.w = w; e.view.h = h; e.view.wrap.style.width = w + 'px'; e.view.wrap.style.height = h + 'px'; e.view.painted = false; e.view.repaint = null; }
      e.view.svg.setAttribute('viewBox', `0 0 ${e.page.mm[0]} ${e.page.mm[1]}`); e.view.svg.setAttribute('preserveAspectRatio', 'none');
    }
    zoomLabel.textContent = viewBtn.textContent = Math.round(zoom * 100) + '%';
    paintVisible();
  }
  // The part of a page to keep in pixels: all of it when that fits the memory budget, otherwise the visible part
  // with a margin, redrawn from the ink lines as you scroll, so zoomed writing is always sharp.
  function regionFor(e) {
    const k = dpr(), w = e.view.w, h = e.view.h;
    if (w * h * k * k <= BUDGET) return {x: 0, y: 0, w, h, k};
    const r = e.view.wrap.getBoundingClientRect(), v = scroller.getBoundingClientRect();
    const mx = v.width * .35, my = v.height * .35;
    const x0 = Math.max(0, Math.floor(v.left - mx - r.left)), y0 = Math.max(0, Math.floor(v.top - my - r.top));
    const x1 = Math.min(w, Math.ceil(v.right + mx - r.left)), y1 = Math.min(h, Math.ceil(v.bottom + my - r.top));
    const rw = Math.max(1, x1 - x0), rh = Math.max(1, y1 - y0);
    return {x: x0, y: y0, w: rw, h: rh, k: Math.min(k, Math.sqrt(BUDGET / (rw * rh)))};
  }
  function covers(e) {
    const rect = e.view.rect; if (!rect || !e.view.painted) return false;
    if (rect.w === e.view.w && rect.h === e.view.h) return true;
    const r = e.view.wrap.getBoundingClientRect(), v = scroller.getBoundingClientRect();
    return v.left - r.left >= rect.x - 1 && v.top - r.top >= rect.y - 1 && Math.min(e.view.w, v.right - r.left) <= rect.x + rect.w + 1 && Math.min(e.view.h, v.bottom - r.top) <= rect.y + rect.h + 1;
  }
  function paintVisible() {
    const view = scroller.getBoundingClientRect();
    for (const e of entries) {
      const r = e.view.wrap.getBoundingClientRect(), near = r.bottom > view.top - view.height * .6 && r.top < view.bottom + view.height * .6;
      if (near && !covers(e)) { if (e.view.painted && !inking) repaintSoon(e); else paint(e); }
      else if (!near && e.view.painted) { e.view.repaint = null; for (const c of canvasesOf(e)) c.width = c.height = 0; if (e.view.live) { e.view.live.width = e.view.live.height = 0; e.view.live.dataset.rect = ''; } e.view.painted = false; }
    }
  }
  function transformFor(e, rect = e.view.rect) { const s = e.view.w / e.page.mm[0] * rect.k; return [s, 0, 0, s, -rect.x * rect.k, -rect.y * rect.k]; }
  function sizeCanvas(c, rect) { c.width = Math.max(1, Math.round(rect.w * rect.k)); c.height = Math.max(1, Math.round(rect.h * rect.k)); Object.assign(c.style, {left: rect.x + 'px', top: rect.y + 'px', width: rect.w + 'px', height: rect.h + 'px'}); }
  // One canvas per layer, stacked above the paper with the layer's opacity and blend mode, so drawing, erasing and
  // blending touch only the layer in use. Saved pages combine the layers the same way (renderLayers).
  function syncLayers(e) {
    const keep = new Set(e.page.layers.map(l => l.id));
    for (const [id, c] of e.view.layers) if (!keep.has(id)) { c.width = c.height = 0; c.remove(); e.view.layers.delete(id); }
    let after = e.view.paper;
    for (const l of e.page.layers) {
      let c = e.view.layers.get(l.id);
      if (!c) { c = el('canvas'); e.view.layers.set(l.id, c); }
      after.after(c); after = c;
      c.style.opacity = String(l.opacity); c.style.mixBlendMode = l.blend; c.style.display = l.visible ? '' : 'none';
    }
    e.view.painted = false;
  }
  const canvasesOf = e => [e.view.paper, ...e.view.layers.values()];
  const withinOf = (e, rect) => { if (rect.w === e.view.w && rect.h === e.view.h) return null; const f = e.page.mm[0] / e.view.w; return [rect.x * f, rect.y * f, (rect.x + rect.w) * f, (rect.y + rect.h) * f]; };
  function paint(e, {without} = {}) {
    e.view.repaint = null; // a newer full paint replaces any redraw still under way
    const rect = e.view.rect = regionFor(e), T = transformFor(e), within = withinOf(e, rect);
    for (const c of canvasesOf(e)) sizeCanvas(c, rect);
    const pc = e.view.paper.getContext('2d');
    pc.setTransform(...T); drawPaper(pc, e.page); if (e.page.baseImage) pc.drawImage(e.page.baseImage, 0, 0, e.page.mm[0], e.page.mm[1]);
    for (const l of e.page.layers) { const lc = e.view.layers.get(l.id).getContext('2d'); lc.setTransform(...T); drawLayer(lc, e.page, l.id, {without, within}); }
    e.view.painted = true;
  }
  // Scrolling past the drawn part of a zoomed page: the new part is drawn in small slices on fresh canvases while the
  // old ones stay on screen, then swapped in, so scrolling and pinching never stall. Given up if the page changes.
  function repaintSoon(e) {
    if (e.view.repaint) return;
    const job = e.view.repaint = {gen: e.gen || 0, w: e.view.w}, rect = regionFor(e), T = transformFor(e, rect), within = withinOf(e, rect);
    const fresh = canvasesOf(e).map(old => { const c = el('canvas'); c.style.cssText = old.style.cssText; sizeCanvas(c, rect); return c; });
    const gone = () => e.view.repaint !== job || (e.gen || 0) !== job.gen || !!inking || destroyed || e.view.w !== job.w;
    (async () => {
      let mark = performance.now();
      const pause = async () => { if (performance.now() - mark < 6) return true; await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))); mark = performance.now(); return !gone(); };
      const pc = fresh[0].getContext('2d'); pc.setTransform(...T); drawPaper(pc, e.page); if (e.page.baseImage) pc.drawImage(e.page.baseImage, 0, 0, e.page.mm[0], e.page.mm[1]);
      let k = 1;
      for (const l of e.page.layers) {
        const lc = fresh[k++].getContext('2d'); lc.setTransform(...T);
        if (isPaintLayer(l)) drawPaintLayer(lc, e.page, l);
        for (const i of e.page.images || []) if (layerOf(e.page, i) === l.id && i.img && meets(pictureBox(i), within)) { drawPicture(lc, i); if (!await pause()) return; }
        for (const st of e.page.strokes) if (layerOf(e.page, st) === l.id && meets(strokeBox(st), within)) { drawStroke(lc, st); if (!await pause()) return; }
      }
      if (gone()) return;
      const old = canvasesOf(e);
      old.forEach((c, i) => { c.replaceWith(fresh[i]); c.width = c.height = 0; });
      e.view.paper = fresh[0]; let j = 1; for (const l of e.page.layers) e.view.layers.set(l.id, fresh[j++]);
      e.view.rect = rect; e.view.painted = true;
    })().catch(onError).finally(() => { if (e.view.repaint === job) e.view.repaint = null; else fresh.forEach(c => { if (!c.isConnected) c.width = c.height = 0; }); });
  }
  function inkContext(e) { if (!e.view.painted) paint(e); const c = e.view.layers.get(e.layer).getContext('2d'); c.setTransform(...transformFor(e)); return c; }
  function overlayFor(e) {
    if (!e.view.painted) paint(e);
    // One preview canvas per page, kept between strokes (making a page-sized canvas per stroke is slow on iPad).
    const live = e.view.live || (e.view.live = el('canvas')), layerCanvas = e.view.layers.get(e.layer);
    if (live.previousSibling !== layerCanvas) layerCanvas.after(live);
    if (live.dataset.rect !== JSON.stringify(e.view.rect)) { sizeCanvas(live, e.view.rect); live.dataset.rect = JSON.stringify(e.view.rect); live.fresh = true; } // resized: the preview is drawn again in full
    live.style.display = ''; // (the page's canvas style would override `hidden`)
    const ctx = live.getContext('2d'); ctx.setTransform(...transformFor(e)); return ctx;
  }
  function clearOverlay(e) {
    const live = e.view.live; if (!live) return;
    const c = live.getContext('2d'); c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; c.clearRect(0, 0, live.width, live.height);
    live.style.opacity = ''; live.style.mixBlendMode = ''; live.style.display = 'none';
  }
  function updateCurrent() {
    const view = scroller.getBoundingClientRect(); let best = current, area = -1;
    entries.forEach((e, i) => { const r = e.view.wrap.getBoundingClientRect(); const a = Math.max(0, Math.min(r.bottom, view.bottom) - Math.max(r.top, view.top)); if (a > area) { area = a; best = i; } });
    if (best !== current) { current = best; numberPages(); if (ruler && ruler.entry !== entries[current] && !ruler.dragging) placeRuler(entries[current], ruler.kind); }
  }
  function scrollToPage(i) { const e = entries[i]; if (!e) return; current = i; numberPages(); e.view.wrap.scrollIntoView({block: 'start'}); paintVisible(); }
  let scrollFrame = 0;
  const onScroll = () => { if (!scrollFrame) scrollFrame = requestAnimationFrame(() => { scrollFrame = 0; if (!pinch) paintVisible(); updateCurrent(); positionBar(); }); };
  scroller.addEventListener('scroll', onScroll, {passive: true});
  const resize = new ResizeObserver(() => layout()); resize.observe(scroller);
  // Zoom keeps the point under the fingers (or the middle of the screen) in place.
  function setZoom(z, at) {
    z = Math.max(.5, Math.min(6, z));
    const v = scroller.getBoundingClientRect(), ax = at?.[0] ?? v.left + v.width / 2, ay = at?.[1] ?? v.top + v.height / 2;
    const e = entries.find(x => { const r = x.view.wrap.getBoundingClientRect(); return ay >= r.top && ay <= r.bottom; }) || entries[current];
    const r0 = e?.view.wrap.getBoundingClientRect(), fx = r0 ? (ax - r0.left) / r0.width : .5, fy = r0 ? (ay - r0.top) / r0.height : 0;
    zoom = z; layout();
    if (e) { const r1 = e.view.wrap.getBoundingClientRect(); scroller.scrollLeft += r1.left + fx * r1.width - ax; scroller.scrollTop += r1.top + fy * r1.height - ay; }
    paintVisible(); drawOverlays(); positionBar();
  }

  // ---- two fingers: pan and pinch to zoom (one finger scrolls, unless finger drawing is on)
  let pinch = null;
  const touchInfo = ev => { const t = [...ev.touches]; return {x: t.reduce((a, p) => a + p.clientX, 0) / t.length, y: t.reduce((a, p) => a + p.clientY, 0) / t.length, d: t.length > 1 ? Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) : 0}; };
  root.addEventListener('touchstart', ev => {
    if (ev.touches.length >= 2 && ![...ev.touches].some(t => t.touchType === 'stylus') && !inking?.pen && !refPane.contains(ev.target)) {
      if (inking?.touch) inking.cancel();
      const i = touchInfo(ev); pinch = {...i, zoom}; ev.preventDefault();
    }
  }, {passive: false});
  root.addEventListener('touchmove', ev => {
    if (pinch && ev.touches.length >= 2) {
      const i = touchInfo(ev); ev.preventDefault();
      // zoom only once the fingers clearly spread or close, so a two-finger tap (undo) leaves the zoom alone
      if (pinch.d && i.d && (pinch.zooming || Math.abs(i.d / pinch.d - 1) > .05)) { pinch.zooming = true; const z = pinch.zoom * i.d / pinch.d; if (Math.abs(z - zoom) > .01) setZoomLive(z, [i.x, i.y]); }
      scroller.scrollBy(pinch.x - i.x, pinch.y - i.y); pinch.x = i.x; pinch.y = i.y; return;
    }
    if (inking || finger || [...ev.changedTouches].some(t => t.touchType === 'stylus')) ev.preventDefault();
  }, {passive: false});
  // ---- finger shortcuts: two-finger tap undoes, three-finger tap redoes; touch and hold with a finger opens the
  // quick tools (the web cannot hear the Apple Pencil Pro's squeeze, so the hold stands in for it).
  let tap = null, hold = null;
  const clearHold = () => { if (hold) { clearTimeout(hold.timer); hold = null; } };
  root.addEventListener('touchstart', ev => {
    if ([...ev.touches].some(t => t.touchType === 'stylus') || refPane.contains(ev.target)) { tap = null; clearHold(); return; }
    const now = performance.now();
    if (!tap || ev.touches.length === ev.changedTouches.length) tap = {t: now, n: 0, moved: 0, pts: new Map()};
    for (const t of ev.changedTouches) tap.pts.set(t.identifier, [t.clientX, t.clientY]);
    tap.n = Math.max(tap.n, ev.touches.length);
    clearHold();
    if (ev.touches.length === 1 && !finger) { const t = ev.touches[0]; hold = {x: t.clientX, y: t.clientY, timer: setTimeout(() => { const h = hold; hold = null; tap = null; if (h && !destroyed) quickTools(h.x, h.y); }, 500)}; }
  }, {passive: true});
  root.addEventListener('touchmove', ev => {
    for (const t of ev.changedTouches) { const p = tap?.pts.get(t.identifier); if (p) tap.moved = Math.max(tap.moved, Math.hypot(t.clientX - p[0], t.clientY - p[1])); }
    if (hold && tap?.moved > 10) clearHold();
  }, {passive: true});
  root.addEventListener('touchend', ev => {
    clearHold();
    if (ev.touches.length || !tap) return;
    const t = tap; tap = null;
    if (performance.now() - t.t < 350 && t.moved < 14 && (t.n === 2 || t.n === 3) && !inking?.pen) { if (t.n === 2) { undo(); flash('Undo'); } else { redoStep(); flash('Redo'); } }
  });
  root.addEventListener('touchcancel', () => { tap = null; clearHold(); });
  function flash(text) {
    const f = el('div', text, 'nb-flash'); f.setAttribute('role', 'status'); (element.closest('dialog') || document.body).append(f);
    setTimeout(() => f.remove(), 900);
  }
  // The quick tools: every tool, the colours for the tool in use and, for the technical pen, its widths, right under the finger.
  function quickTools(x, y) {
    const p = openPanel({getBoundingClientRect: () => ({left: x - 150, top: y, right: x + 150, bottom: y + 8})}, 'Quick tools');
    p.classList.add('nb-quick');
    const draw = () => {
      p.querySelectorAll('.nb-quick-row').forEach(r => r.remove());
      const row = cls => { const r = el('div', null, 'nb-quick-row ' + cls); p.append(r); return r; };
      const tr = row('tools');
      for (const [id, d] of Object.entries(TOOLS)) tr.append(button(d.label, () => { setTool(id); draw(); }, {text: '', icon: id, cls: 'nb-tool', pressed: id === tool}));
      const set = settings[tool];
      if (INK.includes(tool) || tool === 'highlighter' || tool === 'watercolour') {
        const cr = row('colours');
        for (const c of tool === 'highlighter' ? HIGHLIGHTS : tool === 'watercolour' ? WASHES.map(w => w[0]) : PENS) {
          const b = button('Colour ' + colourName(c), () => { setColor(c); closePanels(); }, {text: '', cls: 'nb-swatch', pressed: set.color === c});
          const dot = el('i'); dot.style.setProperty('--c', c); b.append(dot); cr.append(b);
        }
      }
      if (tool === 'technical') { const wr = row('widths'); for (const w of PEN_WIDTHS) wr.append(button(`Pen width ${w} mm`, () => { set.size = w; saveTools(); renderControls(); closePanels(); }, {text: w + ' mm', cls: 'nb-width', pressed: Math.abs(set.size - w) < .001})); }
    };
    draw();
  }
  const endPinch = ev => { if (pinch && ev.touches.length < 2) { pinch = null; for (const x of entries) if (x.view.stale) { x.view.stale = false; x.view.painted = false; } paintVisible(); drawOverlays(); positionBar(); } };
  root.addEventListener('touchend', endPinch); root.addEventListener('touchcancel', endPinch);
  // While pinching only the page sizes change (the pixels stretch for a moment); the sharp redraw follows on release.
  function setZoomLive(z, at) {
    z = Math.max(.5, Math.min(6, z));
    const e = entries.find(x => { const r = x.view.wrap.getBoundingClientRect(); return at[1] >= r.top && at[1] <= r.bottom; }) || entries[current];
    const r0 = e.view.wrap.getBoundingClientRect(), fx = (at[0] - r0.left) / r0.width, fy = (at[1] - r0.top) / r0.height;
    zoom = z;
    for (const x of entries) {
      const w = Math.round(baseWidth(x.page) * zoom), h = Math.round(w * x.page.mm[1] / x.page.mm[0]), f = w / (x.view.w || w);
      x.view.w = w; x.view.h = h; x.view.wrap.style.width = w + 'px'; x.view.wrap.style.height = h + 'px';
      // stretch what is already drawn for the moment; it is redrawn sharply when the fingers lift
      if (x.view.rect) { const r = x.view.rect; Object.assign(r, {x: r.x * f, y: r.y * f, w: r.w * f, h: r.h * f, k: r.k / f}); for (const c of canvasesOf(x)) Object.assign(c.style, {left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px'}); }
      x.view.painted = x.view.painted && !!x.view.rect; x.view.stale = true;
    }
    zoomLabel.textContent = viewBtn.textContent = Math.round(zoom * 100) + '%';
    const r1 = e.view.wrap.getBoundingClientRect(); scroller.scrollLeft += r1.left + fx * r1.width - at[0]; scroller.scrollTop += r1.top + fy * r1.height - at[1];
  }

  // ---- guides: ruler, set square and protractor (Trace-style). Fingers move a guide (drag), turn it (the round handle,
  // snapping to 15°) or flip it by 90° (double-tap). The pencil never moves a guide: ink started on or just outside an
  // edge runs exactly along it, straight edges straight and the protractor's arc round.
  const GUIDES = {ruler: 'Ruler', square: 'Set square', protractor: 'Protractor'};
  function toggleRuler() { guidesPanel(); }
  function guidesPanel() {
    const p = openPanel(rulerBtn, 'Guides'), list = el('div', null, 'nb-list');
    for (const [kind, label] of Object.entries(GUIDES)) list.append(button(label, () => { showGuide(kind); closePanels(); }, {text: label, pressed: ruler?.kind === kind}));
    if (ruler) list.append(button('Put the guide away', () => { ruler = null; drawOverlays(); rulerBtn.setAttribute('aria-pressed', 'false'); closePanels(); }, {text: 'Put away'}));
    p.append(list);
  }
  function showGuide(kind) { if (ruler && ruler.kind !== kind) ruler = {...ruler, kind}; else if (!ruler) placeRuler(entries[current], kind); drawOverlays(); rulerBtn.setAttribute('aria-pressed', String(!!ruler)); }
  function placeRuler(e, kind = 'ruler') {
    if (!e) return;
    const r = e.view.wrap.getBoundingClientRect(), v = scroller.getBoundingClientRect();
    const cy = Math.min(e.page.mm[1] - 20, Math.max(20, ((Math.max(r.top, v.top) + Math.min(r.bottom, v.bottom)) / 2 - r.top) / r.height * e.page.mm[1]));
    ruler = {kind, entry: e, cx: e.page.mm[0] / 2, cy, angle: ruler?.angle ?? 0, len: Math.min(160, Math.hypot(...e.page.mm) * .8), h: 14};
    drawOverlays();
  }
  // The guide's outline in its own coordinates (millimetres, centred on cx, cy before turning).
  function guideEdges(g) {
    if (g.kind === 'square') { const L = 90; return {poly: [[-L / 3, L / 3], [2 * L / 3, L / 3], [-L / 3, -2 * L / 3]]}; }
    if (g.kind === 'protractor') { const R = 50; return {poly: [[-R, 0], [R, 0]], arc: R}; }
    const L = g.len / 2, H = g.h / 2; return {poly: [[-L, -H], [L, -H], [L, H], [-L, H]]};
  }
  function rulerSnap(e, x, y) {
    if (!ruler || ruler.entry !== e) return null;
    const a = ruler.angle * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
    const lx = (x - ruler.cx) * ca + (y - ruler.cy) * sa, ly = -(x - ruler.cx) * sa + (y - ruler.cy) * ca; // pen in guide coordinates
    const toPage = (u, v) => [ruler.cx + u * ca - v * sa, ruler.cy + u * sa + v * ca];
    const {poly, arc} = guideEdges(ruler), reach = 7;
    let best = null;
    const consider = (d, make) => { if (d > reach) return; if (!best || Math.abs(d) < Math.abs(best.d)) best = {d, make}; }; // the nearest edge
    if (arc) { // protractor: the flat base and the round edge
      const r = Math.hypot(lx, ly), inside = ly <= 0 && r <= arc;
      if (ly <= 1 && r > arc * .2) consider(r - arc, () => ({circle: true, cx: ruler.cx, cy: ruler.cy, R: arc}));
      if (Math.abs(lx) <= arc + 2 && (inside || ly > 0)) consider(ly, () => { const [ox, oy] = toPage(0, 0); return {ox, oy, ux: ca, uy: sa, nx: -sa, ny: ca}; });
      if (!best || (!inside && best.d < -1.5)) return null;
    } else {
      const n = poly.length, closed = n > 2; let inside = closed;
      for (let i = 0; i < n; i++) {
        const [x0, y0] = poly[i], [x1, y1] = poly[(i + 1) % n], len = Math.hypot(x1 - x0, y1 - y0), ux = (x1 - x0) / len, uy = (y1 - y0) / len;
        let nx = uy, ny = -ux; const mx = (x0 + x1) / 2, my = (y0 + y1) / 2; if (nx * -mx + ny * -my > 0) { nx = -nx; ny = -ny; } // outward
        const d = (lx - x0) * nx + (ly - y0) * ny, along = (lx - x0) * ux + (ly - y0) * uy;
        if (d > 0) inside = false;
        if (along < -2 || along > len + 2) continue;
        consider(d, () => { const [ox, oy] = toPage(x0, y0); return {ox, oy, ux: ux * ca - uy * sa, uy: ux * sa + uy * ca, nx: nx * ca - ny * sa, ny: nx * sa + ny * ca}; });
      }
      if (!best || (!inside && best.d < -1.5)) return null; // outside: only within reach of an edge; inside: the nearest edge
    }
    return best.make();
  }
  function drawRuler(e) {
    const g = svgEl('g', {class: 'nb-ruler', transform: `translate(${ruler.cx} ${ruler.cy}) rotate(${ruler.angle})`, 'aria-label': GUIDES[ruler.kind || 'ruler']});
    const ink = '#2b4a5e', face = {fill: '#f7fbff', 'fill-opacity': .72, stroke: '#3a6b8a', 'stroke-width': .25};
    const tick = (x1, y1, x2, y2) => g.append(svgEl('line', {x1, y1, x2, y2, stroke: ink, 'stroke-width': .12}));
    const text = (x, y, t, size = 2.4, rot = 0) => { const n = svgEl('text', {x, y, 'font-size': size, 'text-anchor': 'middle', fill: ink, 'font-family': 'system-ui, sans-serif', ...(rot ? {transform: `rotate(${rot} ${x} ${y})`} : {})}); n.textContent = t; g.append(n); };
    const {poly, arc} = guideEdges(ruler);
    let knobAt = [0, 0];
    if (ruler.kind === 'protractor') {
      g.append(svgEl('path', {d: `M ${-arc} 0 A ${arc} ${arc} 0 0 1 ${arc} 0 Z`, ...face}));
      for (let deg = 0; deg <= 180; deg++) {
        const t = Math.PI - deg * Math.PI / 180, c = Math.cos(t), sn = -Math.sin(t), l = deg % 10 === 0 ? 5 : deg % 5 === 0 ? 3.2 : 1.8;
        tick(arc * c, arc * sn, (arc - l) * c, (arc - l) * sn);
        if (deg % 10 === 0) text((arc - 8) * c, (arc - 8) * sn + .9, String(deg), 2.3);
      }
      tick(0, 0, 0, -6); tick(-3, 0, 3, 0); knobAt = [0, -arc * .45];
    } else if (ruler.kind === 'square') {
      g.append(svgEl('path', {d: 'M ' + poly.map(q => q.join(' ')).join(' L ') + ' Z', ...face}));
      const [a0, a1, a2] = poly, L = a1[0] - a0[0];
      for (let i = 0; i <= L - 4; i++) { const t = i % 10 === 0 ? 3.6 : i % 5 === 0 ? 2.4 : 1.3; tick(a0[0] + i, a0[1], a0[0] + i, a0[1] - t); tick(a0[0], a0[1] - i, a0[0] + t, a0[1] - i); if (i % 10 === 0 && i) { text(a0[0] + i, a0[1] - 5.6, String(i / 10)); } }
      knobAt = [a0[0] + L * .22, a0[1] - L * .22];
      text(a0[0] + 9, a0[1] - 9, '90°', 2.6); void a2;
    } else {
      const L = ruler.len, H = ruler.h;
      g.append(svgEl('rect', {x: -L / 2, y: -H / 2, width: L, height: H, rx: 1.2, ...face}));
      for (let i = 0; i <= Math.floor(L); i++) {
        const x = -L / 2 + i, t = i % 10 === 0 ? 3.6 : i % 5 === 0 ? 2.4 : 1.3;
        tick(x, -H / 2, x, -H / 2 + t); tick(x, H / 2, x, H / 2 - t);
        if (i % 10 === 0 && i) text(x, -H / 2 + 6.2, String(i / 10));
      }
      knobAt = [L / 2 - 6, 0];
    }
    const label = svgEl('text', {x: ruler.kind === 'ruler' ? 0 : knobAt[0], y: ruler.kind === 'ruler' ? 2.2 : knobAt[1] + 8, 'font-size': 3.4, 'text-anchor': 'middle', fill: '#0d7475', 'font-weight': 700, 'font-family': 'system-ui, sans-serif'});
    label.textContent = (((Math.round(ruler.angle) % 360) + 360) % 360) + '°'; g.append(label);
    const knob = svgEl('circle', {cx: knobAt[0], cy: knobAt[1], r: 3.4, fill: '#0d7475', 'fill-opacity': .9, class: 'nb-ruler-turn', 'aria-label': 'Turn the guide'});
    g.append(knob); e.view.svg.append(g);
    const toMm = ev => { const r = e.view.wrap.getBoundingClientRect(); return [(ev.clientX - r.left) / r.width * e.page.mm[0], (ev.clientY - r.top) / r.height * e.page.mm[1]]; };
    let drag = null, lastTap = 0;
    g.addEventListener('pointerdown', ev => {
      if (ev.pointerType === 'pen') return; // the pencil writes along the guide; it never moves it
      if (inking?.pen) { ev.preventDefault(); ev.stopPropagation(); return; } // nor does a hand resting on it while the pencil writes
      ev.preventDefault(); ev.stopPropagation(); try { g.setPointerCapture(ev.pointerId); } catch {}
      const [x, y] = toMm(ev), now = performance.now();
      if (ev.target === knob) drag = {turn: true, id: ev.pointerId};
      else { if (now - lastTap < 320) { ruler.angle = (ruler.angle + 90) % 360; drawOverlays(); lastTap = 0; return; } lastTap = now; drag = {dx: x - ruler.cx, dy: y - ruler.cy, id: ev.pointerId}; }
      ruler.dragging = true;
    });
    g.addEventListener('pointermove', ev => {
      if (!drag || ev.pointerId !== drag.id) return; ev.preventDefault(); const [x, y] = toMm(ev);
      if (drag.turn) { let a = Math.atan2(y - ruler.cy, x - ruler.cx) * 180 / Math.PI - Math.atan2(knobAt[1], knobAt[0]) * 180 / Math.PI; const snap = Math.round(a / 15) * 15; if (Math.abs(a - snap) < 2.5) a = snap; ruler.angle = a; }
      else { ruler.cx = Math.max(0, Math.min(e.page.mm[0], x - drag.dx)); ruler.cy = Math.max(0, Math.min(e.page.mm[1], y - drag.dy)); }
      g.setAttribute('transform', `translate(${ruler.cx} ${ruler.cy}) rotate(${ruler.angle})`); label.textContent = (((Math.round(ruler.angle) % 360) + 360) % 360) + '°';
    });
    const up = ev => { if (drag && ev.pointerId !== drag.id) return; drag = null; if (ruler) ruler.dragging = false; };
    g.addEventListener('pointerup', up); g.addEventListener('pointercancel', up);
  }

  // ---- area select: lasso or rectangle; move, resize, turn, recolour, copy, paste, delete
  const pointIn = (poly, x, y) => { let inside = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside; } return inside; };
  // A selection holds strokes and pictures from the layer in use.
  function boxOf(list, images = []) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const s of list) { const st = s.stride === 4 ? 4 : 3; for (let i = 0; i < s.points.length; i += st) { const r = s.points[i + 2] / 2; x0 = Math.min(x0, s.points[i] - r); y0 = Math.min(y0, s.points[i + 1] - r); x1 = Math.max(x1, s.points[i] + r); y1 = Math.max(y1, s.points[i + 1] + r); } }
    for (const im of images) {
      const a = (im.rot || 0) * Math.PI / 180, c = Math.abs(Math.cos(a)), sn = Math.abs(Math.sin(a)), hw = (im.w * c + im.h * sn) / 2, hh = (im.w * sn + im.h * c) / 2, cx = im.x + im.w / 2, cy = im.y + im.h / 2;
      x0 = Math.min(x0, cx - hw); y0 = Math.min(y0, cy - hh); x1 = Math.max(x1, cx + hw); y1 = Math.max(y1, cy + hh);
    }
    return {x0, y0, x1, y1};
  }
  const makeSel = (e, strokes, images) => strokes.size || images.size ? {entry: e, strokes, images, box: boxOf([...strokes], [...images])} : null;
  function selectIn(e, poly) {
    const strokes = new Set(e.page.strokes.filter(s => { if (layerOf(e.page, s) !== e.layer) return false; const st = s.stride === 4 ? 4 : 3, n = s.points.length / st; let k = 0; for (let i = 0; i < s.points.length; i += st) if (pointIn(poly, s.points[i], s.points[i + 1])) k++; return k / n >= .6; }));
    const images = new Set((e.page.images || []).filter(im => layerOf(e.page, im) === e.layer && pointIn(poly, im.x + im.w / 2, im.y + im.h / 2)));
    sel = makeSel(e, strokes, images);
    drawOverlays(); renderBar();
  }
  function clearSelection() { if (!sel) return false; sel = null; drawOverlays(); renderBar(); return true; }
  function transformStroke(s, m, scale) {
    const st = s.stride === 4 ? 4 : 3, p = s.points.slice();
    for (let i = 0; i < p.length; i += st) { const x = p[i], y = p[i + 1]; p[i] = Math.round((m.a * x + m.c * y + m.e) * 100) / 100; p[i + 1] = Math.round((m.b * x + m.d * y + m.f) * 100) / 100; p[i + 2] = Math.round(p[i + 2] * scale * 100) / 100; }
    return {...s, points: p};
  }
  // Pictures move, resize and turn with the selection.
  function transformImage(im, m, scale) {
    const cx = im.x + im.w / 2, cy = im.y + im.h / 2, nx = m.a * cx + m.c * cy + m.e, ny = m.b * cx + m.d * cy + m.f, w = im.w * scale, h = im.h * scale;
    const rot = ((((im.rot || 0) + Math.atan2(m.b, m.a) * 180 / Math.PI) % 360) + 540) % 360 - 180;
    return {...im, x: nx - w / 2, y: ny - h / 2, w, h, rot: Math.abs(rot) < .05 ? 0 : rot};
  }
  function replaceStrokes(e, next, label) {
    const before = e.page.strokes;
    e.page.strokes = next; history.push({type: 'replace', entry: e, before, after: next, label}); redo.length = 0; refreshHistory();
    paint(e); changed(e);
  }
  // Change the selected items (fn for strokes, fi for pictures; returning null removes the item) as one undo step.
  function applyToSelection(fn, fi = fn) {
    const e = sel.entry, strokes = new Set(), images = new Set(), was = sel;
    pageOp(e, () => {
      e.page.strokes = e.page.strokes.flatMap(s => { if (!was.strokes.has(s)) return [s]; const t = fn(s); if (t) strokes.add(t); return t ? [t] : []; });
      e.page.images = (e.page.images || []).flatMap(im => { if (!was.images.has(im)) return [im]; const t = fi(im); if (t) images.add(t); return t ? [t] : []; });
    });
    sel = makeSel(e, strokes, images); drawOverlays(); renderBar();
  }
  function recolorSelection(c) { applyToSelection(s => s.tool === 'erase' || s.tool === 'blend' ? s : {...s, color: c}, im => im); }
  function copySelection() { clipboard = {strokes: [...sel.strokes].map(s => ({...s, points: s.points.slice()})), images: [...sel.images].map(im => ({...im}))}; renderBar(); }
  const clipCount = () => (clipboard?.strokes?.length || 0) + (clipboard?.images?.length || 0);
  function pasteClipboard() {
    const e = entries[current]; if (!e || !clipCount() || e.locked) return;
    if (isPaintLayer(e.page.layers.find(l => l.id === e.layer))) inkLayerFor(e);
    const offset = sel?.entry === e ? 4 : 0, m = new DOMMatrix().translate(offset, offset);
    const copies = clipboard.strokes.map(s => ({...transformStroke(s, m, 1), layer: e.layer})), pics = clipboard.images.map(im => ({...transformImage(im, m, 1), layer: e.layer}));
    if (e.page.strokes.length + copies.length > MAX_STROKES) { onError(Error('This page is full. Add a page to keep writing.')); return; }
    pageOp(e, () => { e.page.strokes = [...e.page.strokes, ...copies]; e.page.images = [...(e.page.images || []), ...pics]; });
    sel = makeSel(e, new Set(copies), new Set(pics)); drawOverlays(); renderBar();
  }
  const bar = el('div', null, 'nb-bar'); bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', 'Selection'); bar.hidden = true;
  (element.closest('dialog') || document.body).append(bar);
  // Turn the selection about its centre (the ↻ handle above it turns freely, snapping every 15°).
  function turnSelection(deg) {
    if (!sel) return;
    const b = sel.box, cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, m = new DOMMatrix().translate(cx, cy).rotate(deg).translate(-cx, -cy);
    applyToSelection(s => transformStroke(s, m, 1), im => transformImage(im, m, 1));
  }
  function renderBar() {
    bar.replaceChildren();
    if (tool !== 'select' || (!sel && !clipCount())) { bar.hidden = true; return; }
    if (sel) {
      for (const c of PENS.slice(0, 4)) { const b = button('Recolour ' + colourName(c), () => recolorSelection(c), {text: '', cls: 'nb-swatch'}); const d = el('i'); d.style.setProperty('--c', c); b.append(d); bar.append(b); }
      bar.append(button('Turn left 90°', () => turnSelection(-90), {text: '', icon: 'turnLeft'}), button('Turn right 90°', () => turnSelection(90), {text: '', icon: 'turnRight'}));
      bar.append(button('Duplicate', () => { copySelection(); pasteClipboard(); }, {text: '', icon: 'duplicate'}), button('Copy', () => copySelection(), {text: '', icon: 'copy'}),
        button('Cut', () => { copySelection(); applyToSelection(() => null); }, {text: '', icon: 'cut'}), button('Delete selection', () => applyToSelection(() => null), {text: '', icon: 'trash'}));
    }
    if (clipCount()) bar.append(button('Paste', () => pasteClipboard(), {text: '', icon: 'paste'}));
    if (sel) bar.append(button('Done', () => clearSelection(), {text: 'Done', icon: 'check'}));
    bar.hidden = false; positionBar();
  }
  function positionBar() {
    if (bar.hidden) return;
    const e = sel?.entry || entries[current]; if (!e) return;
    const r = e.view.wrap.getBoundingClientRect(), k = r.width / e.page.mm[0];
    const top = sel ? r.top + sel.box.y0 * k - bar.offsetHeight - 52 : Math.max(r.top, scroller.getBoundingClientRect().top) + 8;
    const left = sel ? r.left + sel.box.x0 * k : r.left + 8;
    const roof = scroller.getBoundingClientRect().top + 4; // no room above (under the toolbar): show it below the selection
    bar.style.top = Math.max(8, Math.min(innerHeight - bar.offsetHeight - 8, top < roof && sel ? r.top + sel.box.y1 * k + 28 : top)) + 'px';
    bar.style.left = Math.max(8, Math.min(innerWidth - bar.offsetWidth - 8, left)) + 'px';
  }
  function drawOverlays() {
    for (const e of entries) {
      e.view.svg.replaceChildren();
      if (ruler?.entry === e) drawRuler(e);
      if (sel?.entry === e) {
        const k = e.view.w / e.page.mm[0], b = sel.box, pad = 1.2, hr = 9 / k;
        e.view.svg.append(svgEl('rect', {x: b.x0 - pad, y: b.y0 - pad, width: b.x1 - b.x0 + 2 * pad, height: b.y1 - b.y0 + 2 * pad, fill: '#0d747512', stroke: '#0d7475', 'stroke-width': 1.2, 'stroke-dasharray': '5 4', 'vector-effect': 'non-scaling-stroke'}));
        e.view.svg.append(svgEl('circle', {cx: b.x1 + pad, cy: b.y1 + pad, r: hr, fill: '#fff', stroke: '#0d7475', 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke'}));
        e.view.svg.append(svgEl('line', {x1: (b.x0 + b.x1) / 2, y1: b.y0 - pad, x2: (b.x0 + b.x1) / 2, y2: b.y0 - pad - 3 * hr, stroke: '#0d7475', 'stroke-width': 1.5, 'vector-effect': 'non-scaling-stroke'}));
        e.view.svg.append(svgEl('circle', {cx: (b.x0 + b.x1) / 2, cy: b.y0 - pad - 3 * hr, r: hr * 1.25, fill: '#0d7475', stroke: '#fff', 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke'}));
        const turn = svgEl('text', {x: (b.x0 + b.x1) / 2, y: b.y0 - pad - 3 * hr + hr * .55, 'font-size': hr * 1.6, 'text-anchor': 'middle', fill: '#fff', 'font-family': 'system-ui, sans-serif', 'pointer-events': 'none'});
        turn.textContent = '↻'; e.view.svg.append(turn);
      }
    }
  }

  // ---- ink, the eraser, the blender and selection on one page
  function attachInk(entry) {
    const wrap = entry.view.wrap;
    let active = null, last = null, pointer = null, lock = null, frame = 0, selDrag = null, lasso = null;
    wrap.addEventListener('touchstart', ev => { if ([...ev.changedTouches].some(t => t.touchType === 'stylus') || inking || finger && ev.touches.length < 2) ev.preventDefault(); }, {passive: false});
    const toMm = ev => { const r = wrap.getBoundingClientRect(); return [(ev.clientX - r.left) / r.width * entry.page.mm[0], (ev.clientY - r.top) / r.height * entry.page.mm[1]]; };
    const mmPerCssPx = () => entry.page.mm[0] / wrap.getBoundingClientRect().width;
    const set = () => settings[tool];
    const hover = ev => {
      if (ev.buttons || pointer != null || !editable || entry.locked || tool === 'select' || (ev.pointerType !== 'pen' && ev.pointerType !== 'mouse')) { hoverDot.hidden = true; return; }
      const px = Math.max(4, set().size / mmPerCssPx());
      hoverDot.hidden = false; hoverDot.classList.toggle('nb-erase', tool === 'eraser' || tool === 'blender');
      if (tool === 'watercolour') hoverDot.style.opacity = '.45';
      Object.assign(hoverDot.style, {left: ev.clientX + 'px', top: ev.clientY + 'px', width: px + 'px', height: px + 'px', background: tool === 'eraser' || tool === 'blender' ? 'none' : set().color, opacity: tool === 'highlighter' ? '.5' : '.85'});
    };
    wrap.addEventListener('pointermove', hover);
    wrap.addEventListener('pointerleave', () => { hoverDot.hidden = true; });
    const cancel = () => { if (active?.paint) { endPaint(); return; } if (active && !active.whole) paint(entry); clearOverlay(entry); active = null; pointer = null; inking = null; selDrag = null; lasso = null; drawOverlays(); };
    function wholeErase(x, y) {
      const r = set().size / 2, removed = [];
      entry.page.strokes = entry.page.strokes.filter((s, i) => { if (layerOf(entry.page, s) === entry.layer && s.tool !== 'erase' && s.tool !== 'blend' && strokeHits(s, x, y, r)) { removed.push({index: i, stroke: s}); return false; } return true; });
      if (removed.length) { active.removed.push(removed); paint(entry); }
    }
    function addPoint(ev) {
      let [x, y] = toMm(ev);
      if (lock?.circle) { const a = Math.atan2(y - lock.cy, x - lock.cx); x = lock.cx + lock.R * Math.cos(a); y = lock.cy + lock.R * Math.sin(a); lock.a = a; }
      else if (lock) { const t = (x - lock.ox) * lock.ux + (y - lock.oy) * lock.uy; x = lock.ox + lock.ux * t; y = lock.oy + lock.uy * t; }
      const st = active.stride, p = active.points, n = p.length / st;
      if (n) { // smoothing: the drawn point eases toward the pencil, steadier lines at the cost of a little lag
        const sm = lock ? 0 : set().smoothing * .85, lx = p[(n - 1) * st], ly = p[(n - 1) * st + 1];
        x = lx + (x - lx) * (1 - sm); y = ly + (y - ly) * (1 - sm);
        if (Math.hypot(x - lx, y - ly) < .5 * mmPerCssPx() / Math.max(1, dpr() / 2)) return false;
      }
      const dir = n ? Math.atan2(y - p[(n - 1) * st + 1], x - p[(n - 1) * st]) : undefined;
      let {w, a} = inkPoint(active.kind, set(), ev, dir);
      if (lock) { const off = w / 2 + .15; if (lock.circle) { x += Math.cos(lock.a) * off; y += Math.sin(lock.a) * off; } else { x += lock.nx * off; y += lock.ny * off; } }
      const taper = set().taper ? set().size * 8 * set().taper : 0;
      active.dist = (active.dist || 0) + (n ? Math.hypot(x - p[(n - 1) * st], y - p[(n - 1) * st + 1]) : 0);
      if (taper) w *= Math.max(.2, Math.min(1, active.dist / taper));
      p.push(Math.round(x * 100) / 100, Math.round(y * 100) / 100, Math.round(w * 100) / 100);
      if (st === 4) p.push(Math.round(a * 100) / 100);
      return true;
    }
    function endTaper(s) {
      const set_ = set(), taper = set_.taper ? set_.size * 8 * set_.taper : 0, st = s.stride, p = s.points;
      if (!taper) return;
      let d = 0;
      for (let i = p.length - st; i >= st; i -= st) { p[i + 2] = Math.round(p[i + 2] * Math.max(.2, Math.min(1, d / taper)) * 100) / 100; d += Math.hypot(p[i] - p[i - st], p[i + 1] - p[i - st + 1]); if (d > taper) break; }
    }
    function live() {
      frame = 0; if (!active) return;
      const k = active.kind;
      if (k === 'eraser' || k === 'blender') drawStroke(inkContext(entry), active.s, active.from, active.state);
      else if (SWEPT.has(active.s.tool) || active.s.tool === 'pencil') {
        // Only the newest part is drawn each frame, solid; the preview canvas carries the stroke's strength and blend,
        // so it looks as it will when saved and stays quick however long the stroke gets.
        const c = overlayFor(entry), sw = active.s, st = strideOf(sw), n = sw.points.length / st;
        if (c.canvas.fresh) { c.canvas.fresh = false; if (active.preview) active.preview.upTo = 0; }
        if (sw.tool === 'pencil') c.canvas.style.opacity = String(pencilStrength(sw)); // follows the pressure so far
        if (!active.preview) { active.preview = {upTo: 0}; if (sw.tool !== 'pencil') c.canvas.style.opacity = String(sw.opacity); if (sw.tool === 'marker' || sw.tool === 'highlighter') c.canvas.style.mixBlendMode = 'multiply'; }
        // the pencil adds only what is new (its soft specks would darken if drawn over again)
        if (sw.tool === 'pencil') drawPencilPiece(c, sw, active.preview.upTo);
        else { c.fillStyle = sw.color; c.fill(strokeOutline(sw.points, st, nibFor(sw.tool), null, Math.max(0, active.preview.upTo - 3), n - 1)); }
        active.preview.upTo = n - 1;
      }
      else { const c = overlayFor(entry); c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, c.canvas.width, c.canvas.height); c.restore(); drawStroke(c, active.s, 0, {live: true}); }
      active.from = active.s.points.length / active.stride;
    }
    function paintPoint(ev) {
      const [x, y] = toMm(ev), a = active, st = a.set, sf = a.surf, pen = ev.pointerType === 'pen', pr = pen ? (ev.pressure || .5) : .5;
      const {w} = inkPoint('watercolour', st, ev), load = a.paint && a.pg ? st.opacity * (.45 + .55 * Math.pow(Math.max(.01, pr), st.curve ?? 1)) : (st.strength ?? st.opacity ?? 1) * (pen ? .4 + .6 * pr : .7);
      paintTo(sf, x * sf.w / entry.page.mm[0], y * sf.h / entry.page.mm[1], w / 2 * sf.ppm, Math.min(1, load), a.pg, st.grain ?? .3);
    }
    function showPaint(e, layer, sf) {
      let b = paintFlush(sf); if (!b) return;
      const c = e.view.layers.get(layer.id); if (!c || !e.view.painted) return;
      b = [Math.max(0, b[0] - 1), Math.max(0, b[1] - 1), Math.min(sf.w - 1, b[2] + 1), Math.min(sf.h - 1, b[3] + 1)];
      const lc = c.getContext('2d'), kx = e.page.mm[0] / sf.w, ky = e.page.mm[1] / sf.h;
      // Replace exactly the screen pixels that changed (snapped to whole pixels), drawing from a slightly larger piece of
      // the paint so its smoothed edges have their real neighbours: no seams where one update meets the next.
      lc.setTransform(...transformFor(e)); const m = lc.getTransform();
      const X0 = Math.floor(b[0] * kx * m.a + m.e), Y0 = Math.floor(b[1] * ky * m.d + m.f), X1 = Math.ceil((b[2] + 1) * kx * m.a + m.e), Y1 = Math.ceil((b[3] + 1) * ky * m.d + m.f);
      const s0 = [Math.max(0, b[0] - 3), Math.max(0, b[1] - 3)], s1 = [Math.min(sf.w, b[2] + 4), Math.min(sf.h, b[3] + 4)];
      lc.setTransform(1, 0, 0, 1, 0, 0); lc.save(); lc.beginPath(); lc.rect(X0, Y0, X1 - X0, Y1 - Y0); lc.clip(); lc.clearRect(X0, Y0, X1 - X0, Y1 - Y0);
      lc.imageSmoothingQuality = 'high';
      lc.drawImage(sf.canvas, s0[0], s0[1], s1[0] - s0[0], s1[1] - s0[1], s0[0] * kx * m.a + m.e, s0[1] * ky * m.d + m.f, (s1[0] - s0[0]) * kx * m.a, (s1[1] - s0[1]) * ky * m.d);
      lc.restore(); lc.setTransform(m);
    }
    function endPaint() {
      const a = active; if (!a?.paint) return;
      active = null; pointer = null; inking = null; cancelAnimationFrame(frame); frame = 0;
      const tiles = paintEnd(a.surf); showPaint(entry, a.layer, a.surf); keepDrying(entry, a.layer, a.surf, () => showPaint(entry, a.layer, a.surf));
      if (tiles.length) commit({type: 'paint', entry, surf: a.surf, tiles});
    }
    wrap.addEventListener('pointerdown', ev => {
      lastInput = performance.now();
      if (!editable) return;
      if (ev.pointerType === 'pen') penSeen = true;
      if (ev.pointerType === 'touch' && (!finger || penSeen || pinch)) return;
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      if (inking) { if (ev.pointerType === 'pen' && inking.touch) inking.cancel(); else return; }
      if (entry.locked) { onError(Error('This page was saved without its ink, so it can only be viewed. Add a page to keep writing.')); return; }
      if (!entry.page.layers.find(l => l.id === entry.layer)?.visible) { onError(Error('The layer you are on is hidden. Show it in Layers, or pick another layer.')); return; }
      const [x, y] = toMm(ev);
      ev.preventDefault(); pointer = ev.pointerId; hoverDot.hidden = true; try { wrap.setPointerCapture?.(ev.pointerId); } catch {}
      inking = {cancel, touch: ev.pointerType === 'touch', pen: ev.pointerType === 'pen'};
      if (entries.indexOf(entry) !== current) { current = entries.indexOf(entry); numberPages(); }
      if (tool === 'select') {
        const k = wrap.getBoundingClientRect().width / entry.page.mm[0], tol = 16 / k;
        if (sel?.entry === entry) {
          const b = sel.box, cx = (b.x0 + b.x1) / 2, rotY = b.y0 - 1.2 - 27 / k;
          if (Math.hypot(x - cx, y - rotY) <= tol) selDrag = {mode: 'turn', cx, cy: (b.y0 + b.y1) / 2, a0: Math.atan2(y - (b.y0 + b.y1) / 2, x - cx)};
          else if (Math.hypot(x - b.x1 - 1.2, y - b.y1 - 1.2) <= tol) selDrag = {mode: 'scale', ox: b.x0, oy: b.y0, d0: Math.max(1, Math.hypot(x - b.x0, y - b.y0))};
          else if (x >= b.x0 - tol / 2 && x <= b.x1 + tol / 2 && y >= b.y0 - tol / 2 && y <= b.y1 + tol / 2) selDrag = {mode: 'move', x0: x, y0: y};
        }
        if (selDrag) { selDrag.m = new DOMMatrix(); selDrag.scale = 1; paint(entry, {without: new Set([...sel.strokes, ...sel.images])}); drawSelDrag(); return; }
        if (sel) clearSelection();
        lasso = [[x, y]]; return;
      }
      // Paint: the watercolour brush always works on a paint layer (one is made at the bottom of the page if there is
      // none); the eraser and the blender on a paint layer lift or soften paint. Pens go on a layer for ink.
      const onPaint = isPaintLayer(entry.page.layers.find(l => l.id === entry.layer));
      if (tool === 'watercolour' || onPaint && (tool === 'eraser' || tool === 'blender')) {
        const layer = tool === 'watercolour' ? paintLayerFor(entry) : entry.page.layers.find(l => l.id === entry.layer);
        const surf = layer && paintSurface(entry.page, layer);
        if (!surf) { cancel(); onError(Error('This paint layer is still loading. Try again in a moment.')); return; }
        if (!entry.view.painted) paint(entry);
        paintBegin(surf, tool === 'watercolour' ? 'paint' : tool === 'eraser' ? 'erase' : 'blend');
        active = {paint: true, layer, surf, pg: tool === 'watercolour' ? kmPigment(set().color) : null, set: {...set()}};
        paintPoint(ev); return;
      }
      if (onPaint && ['pencil', 'technical', 'fountain', 'marker', 'highlighter'].includes(tool)) inkLayerFor(entry);
      if (entry.page.strokes.length >= MAX_STROKES && !(tool === 'eraser' && set().mode === 'stroke')) { cancel(); onError(Error('This page is full. Add a page to keep writing.')); return; }
      if (tool === 'eraser' && set().mode === 'stroke') { active = {whole: true, removed: []}; wholeErase(x, y); return; }
      lock = ['pencil', 'technical', 'fountain', 'marker', 'highlighter'].includes(tool) ? rulerSnap(entry, x, y) : null;
      // With the ruler out, a line started anywhere else runs straight in the ruler's direction, as if a straight edge
      // lay along it there (Trace-style). Put the ruler away to write freely again.
      if (!lock && ruler?.kind === 'ruler' && ruler.entry === entry && ['pencil', 'technical', 'fountain', 'marker', 'highlighter'].includes(tool)) { const a = ruler.angle * Math.PI / 180; lock = {ox: x, oy: y, ux: Math.cos(a), uy: Math.sin(a), nx: 0, ny: 0}; }
      const s = set(), kind = tool;
      const strokeTool = {eraser: 'erase', blender: 'blend'}[kind] || kind;
      active = {kind, stride: kind === 'pencil' ? 4 : 3, state: {}, from: 0, s: {tool: strokeTool, color: kind === 'eraser' || kind === 'blender' ? '#000000' : s.color, opacity: kind === 'blender' ? 1 : s.opacity, points: []}};
      active.s.stride = active.stride; active.points = active.s.points; active.s.layer = entry.layer;
      if (kind === 'pencil') active.s.grain = s.grain;
      if (kind === 'blender') active.s.strength = s.strength;
      addPoint(ev); live();
    });
    function drawSelDrag() {
      const c = overlayFor(entry);
      c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, c.canvas.width, c.canvas.height); c.restore();
      for (const im of sel.images) if (im.img) drawPicture(c, transformImage(im, selDrag.m, selDrag.scale));
      for (const s of sel.strokes) drawStroke(c, transformStroke(s, selDrag.m, selDrag.scale));
      const b = sel.box, m = selDrag.m, pts = [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]].map(([x, y]) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]);
      entry.view.svg.replaceChildren(); if (ruler?.entry === entry) drawRuler(entry);
      entry.view.svg.append(svgEl('polygon', {points: pts.map(p => p.join(',')).join(' '), fill: 'none', stroke: '#0d7475', 'stroke-width': 1.2, 'stroke-dasharray': '5 4', 'vector-effect': 'non-scaling-stroke'}));
    }
    wrap.addEventListener('pointermove', ev => {
      if (ev.buttons) lastInput = performance.now();
      if (ev.pointerId !== pointer) return;
      ev.preventDefault();
      const merged = ev.getCoalescedEvents?.(), events = merged?.length ? merged : [ev];
      if (selDrag) {
        const [x, y] = toMm(ev), d = selDrag;
        if (d.mode === 'move') { d.m = new DOMMatrix().translate(x - d.x0, y - d.y0); d.scale = 1; }
        else if (d.mode === 'scale') { const f = Math.max(.1, Math.hypot(x - d.ox, y - d.oy) / d.d0); d.m = new DOMMatrix().translate(d.ox, d.oy).scale(f).translate(-d.ox, -d.oy); d.scale = f; }
        else { let a = (Math.atan2(y - d.cy, x - d.cx) - d.a0) * 180 / Math.PI; const snap = Math.round(a / 15) * 15; if (Math.abs(a - snap) < 3) a = snap; d.m = new DOMMatrix().translate(d.cx, d.cy).rotate(a).translate(-d.cx, -d.cy); d.scale = 1; }
        // at most once a frame: pencil strokes are redrawn whole while being moved
        if (!selDrag.frame) selDrag.frame = requestAnimationFrame(() => { if (selDrag) { selDrag.frame = 0; drawSelDrag(); } });
        return;
      }
      if (lasso) {
        for (const e of events) lasso.push(toMm(e));
        const poly = settings.select.mode === 'rect' ? rectPoly(lasso[0], lasso.at(-1)) : lasso;
        entry.view.svg.replaceChildren(); if (ruler?.entry === entry) drawRuler(entry);
        entry.view.svg.append(svgEl('polygon', {points: poly.map(p => p.join(',')).join(' '), fill: '#0d747510', stroke: '#0d7475', 'stroke-width': 1.2, 'stroke-dasharray': '4 4', 'vector-effect': 'non-scaling-stroke'}));
        return;
      }
      if (!active) return;
      if (active.paint) { for (const e of events) paintPoint(e); if (!frame) frame = requestAnimationFrame(() => { frame = 0; if (active?.paint) showPaint(entry, active.layer, active.surf); }); return; }
      if (active.whole) { for (const e of events) wholeErase(...toMm(e)); return; }
      let added = false; for (const e of events) added = addPoint(e) || added;
      if (added && !frame) frame = requestAnimationFrame(live);
    });
    const rectPoly = (a, b) => [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]];
    const end = ev => {
      if (ev.pointerId !== pointer) return;
      pointer = null; inking = null; cancelAnimationFrame(frame); frame = 0;
      if (selDrag) {
        const d = selDrag; selDrag = null; clearOverlay(entry);
        if (d.m.isIdentity) { paint(entry); drawOverlays(); return; }
        applyToSelection(s => transformStroke(s, d.m, d.scale), im => transformImage(im, d.m, d.scale)); return;
      }
      if (lasso) {
        const poly = settings.select.mode === 'rect' ? rectPoly(lasso[0], lasso.at(-1)) : lasso; lasso = null;
        if (poly.length >= 3) selectIn(entry, poly); else drawOverlays();
        return;
      }
      if (active?.paint) { paintPoint(ev); endPaint(); return; }
      const done = active;
      if (!done) return;
      if (done.whole) { active = null; if (done.removed.length) commit({type: 'remove', entry, removed: done.removed}); return; }
      if (ev.type === 'pointerup' && !lock) { // the line ends exactly where the pencil lifted
        const before = done.points.length; addPoint(ev);
        if (done.points.length === before && done.points.length >= done.stride) { const [x, y] = toMm(ev); done.points[before - done.stride] = Math.round(x * 100) / 100; done.points[before - done.stride + 1] = Math.round(y * 100) / 100; }
      }
      if (done.kind !== 'eraser' && done.kind !== 'blender') endTaper(done.s);
      live(); clearOverlay(entry); active = null;
      entry.page.strokes.push(done.s);
      if (done.kind !== 'eraser' && done.kind !== 'blender') drawStroke(inkContext(entry), done.s);
      lock = null;
      commit({type: 'add', entry, stroke: done.s});
    };
    wrap.addEventListener('pointerup', end); wrap.addEventListener('pointercancel', end);
  }

  // ---- history and saving
  function commit(step) { history.push(step); redo.length = 0; changed(step.entry); refreshHistory(); }
  function refreshHistory() { undoBtn.disabled = !history.length; redoBtn.disabled = !redo.length; }
  function apply(step, back) {
    const e = step.entry;
    if (step.type === 'add') { if (back) e.page.strokes.splice(e.page.strokes.lastIndexOf(step.stroke), 1); else e.page.strokes.push(step.stroke); }
    else if (step.type === 'remove') {
      if (back) for (const group of [...step.removed].reverse()) for (const r of group) e.page.strokes.splice(r.index, 0, r.stroke);
      else { const gone = new Set(step.removed.flat().map(r => r.stroke)); e.page.strokes = e.page.strokes.filter(s => !gone.has(s)); }
    } else if (step.type === 'replace') { e.page.strokes = back ? step.before : step.after; if (sel?.entry === e) sel = null; renderBar(); }
    else if (step.type === 'page') { restorePage(e, back ? step.before : step.after); if (sel?.entry === e) sel = null; renderBar(); }
    else if (step.type === 'paint') { for (const t of step.tiles) tilePut(step.surf, t.tx, t.ty, back ? t.before : t.after); paintFlush(step.surf); step.surf.dirty = true; step.surf.painted = true; }
    else if (step.type === 'style') { e.page.style = back ? step.from.style : step.to.style; e.page.mm = back ? step.from.mm : step.to.mm; e.page.date = back ? step.from.date : step.to.date; layout(); }
    if (entries.includes(e)) { paint(e); changed(e); drawOverlays(); }
  }
  function undo() { const s = history.pop(); if (!s) return; apply(s, true); redo.push(s); refreshHistory(); }
  function redoStep() { const s = redo.pop(); if (!s) return; apply(s, false); history.push(s); refreshHistory(); }
  let timer = 0, syncing = Promise.resolve();
  // Autosave waits for a pause in the writing (2.5 s with the pencil up), so it never competes with a stroke.
  const writingNow = () => !!inking || performance.now() - lastInput < 2500;
  function changed(entry) {
    if (entry) { entry.dirty = true; entry.gen = (entry.gen || 0) + 1; }
    if (!onChange) return;
    clearTimeout(timer);
    const later = () => { if (destroyed) return; if (writingNow()) { timer = setTimeout(later, 800); return; } sync().catch(onError); };
    timer = setTimeout(later, 2500);
  }
  function documentNow() { return {type: 'doc', content: entries.map(e => ({type: 'figure', attrs: {assetId: e.asset.id, alt: PAGE_ALT, width: 100, align: 'center'}}))}; }
  // A page is marked clean only once its picture was made from exactly the ink it has now. If making the picture fails
  // (an iPad low on memory), the page stays dirty and its last good picture is kept, so nothing is lost or locked.
  // draft: the autosave while writing (lighter pages, drawn in slices, given up if writing resumes);
  // otherwise full quality, and pages last saved as drafts are made again at full quality.
  async function flushPages({draft = false} = {}) {
    let behind = false;
    for (const [i, e] of entries.entries()) if (e.dirty || !e.asset || (!draft && e.draftAsset)) {
      const gen = e.gen || 0;
      try {
        const asset = await pageAsset(e.page, draft ? {dpi: DRAFT_DPI, stale: () => (e.gen || 0) !== gen || writingNow() || hiding} : {});
        if (!asset) { behind = true; continue; }
        e.asset = asset; e.draftAsset = draft; if ((e.gen || 0) === gen) e.dirty = false;
      } catch (error) { if (!e.asset) throw Error(`Page ${i + 1} could not be saved yet: ${error.message}`); onError(error); }
    }
    if (behind) changed(); // try again at the next pause
    return entries.every(e => e.asset) ? {document: documentNow(), assets: entries.map(e => e.asset)} : null;
  }
  function queue(job) { const run = syncing.catch(() => {}).then(job); syncing = run.then(() => {}, () => {}); return run; }
  function sync({draft = true} = {}) { clearTimeout(timer); return queue(async () => { if (destroyed) return; const r = await flushPages({draft}); if (r && !destroyed) onChange?.(r.document, r.assets); }); }
  // Leaving the app: any page that is changed or only saved as a draft is saved at full quality now (a draft still
  // being drawn gives way at once rather than making this wait behind it).
  let hiding = false;
  const onHide = () => {
    hiding = document.visibilityState === 'hidden';
    if (hiding && entries.some(e => e.dirty || e.draftAsset)) sync({draft: false}).catch(onError);
  };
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
    if ((entries[i].page.strokes.length || entries[i].page.images?.length || entries[i].page.baseImage) && !confirm(`Delete page ${i + 1}? Its writing will be removed from this note.`)) return false;
    entries.splice(i, 1); current = Math.min(i, entries.length - 1);
    for (let k = history.length - 1; k >= 0; k--) if (!entries.includes(history[k].entry)) history.splice(k, 1);
    redo.length = 0; refreshHistory(); rebuild(); changed(); return true;
  }
  function setPageStyle(i, style, date) {
    const e = entries[i]; if (!e) return;
    if (e.locked) { onError(Error('This page was saved without its ink, so its paper cannot be changed.')); return; }
    const from = {style: e.page.style, mm: e.page.mm, date: e.page.date}, s = cleanStyle(style);
    // A page of its own size (a converted sketch or photo) keeps that size when only its paper changes.
    const custom = String(e.page.mm) !== String(sizeMm(e.page.style)), resized = s.size !== e.page.style.size || s.landscape !== e.page.style.landscape;
    const to = {style: s, mm: custom && !resized ? [...e.page.mm] : sizeMm(s), date: date || e.page.date};
    e.page.style = to.style; e.page.mm = to.mm; e.page.date = to.date;
    history.push({type: 'style', entry: e, from, to}); redo.length = 0; refreshHistory();
    if (!single) { styles.current = s; saveStyles(styles); } // a drawing's paper is not the Journal's default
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
  function thumb(page, w = 72) { return renderLayers(page, w * 2 / page.mm[0], {base: page.baseImage}); }
  function paperPanel() {
    const e = entries[current], p = openPanel(paperBtn, `Paper for page ${current + 1}`);
    const date = el('input'); date.type = 'date'; date.value = e.page.date || todayISO(); date.setAttribute('aria-label', 'Date printed on the page');
    const size = el('select'); size.setAttribute('aria-label', 'Page size'); for (const k of Object.keys(SIZES)) size.add(new Option(k, k)); size.value = e.page.style.size;
    const orient = el('select'); orient.setAttribute('aria-label', 'Orientation'); orient.add(new Option('Portrait', 'portrait')); orient.add(new Option('Landscape', 'landscape')); orient.value = e.page.style.landscape ? 'landscape' : 'portrait';
    const form = el('div', null, 'nb-form'); form.append(el('label', 'Date'), date, el('span'), el('label', 'Size'), size, orient); p.append(form);
    const choose = style => { setPageStyle(current, style.name ? style : {...style, size: size.value, landscape: orient.value === 'landscape'}, date.value || todayISO()); closePanels(); };
    p.append(el('h4', 'Page types'));
    const grid = el('div', null, 'nb-thumbs');
    for (const [id, label] of single ? TEMPLATES.filter(t => ['blank', 'ruled', 'grid', 'dots'].includes(t[0])) : TEMPLATES) {
      const style = {...defaultStyle(id), size: size.value, landscape: orient.value === 'landscape'}, b = el('button', null, 'nb-thumb'); b.type = 'button';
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
    const field = (label, input) => { const l = el('label', label), id = 'nb-f-' + Math.random().toString(36).slice(2); input.id = id; l.htmlFor = id; form.append(l, input, el('span')); return input; };
    const input = (type, value, extra = {}) => { const i = el('input'); i.type = type; i.value = value; Object.assign(i, extra); return i; };
    const name = field('Name', input('text', existing?.name || '', {maxLength: 60, placeholder: 'e.g. My meeting page'}));
    const tpl = field('Page type', el('select')); for (const [id, label] of TEMPLATES) tpl.add(new Option(label, id)); tpl.value = base.template;
    const size = field('Size', el('select')); for (const k of Object.keys(SIZES)) size.add(new Option(k, k)); size.value = base.size;
    const landscape = field('Landscape', input('checkbox', '', {checked: !!base.landscape}));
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
    const read = () => cleanStyle({name: name.value, template: tpl.value, size: size.value, landscape: landscape.checked, spacing: Number(spacing.value), margin: Number(margin.value), top: Number(top.value), columns: Number(columns.value), header: header.checked, line: line.value, accent: accent.value, paper: paper.value});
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
    const q = el('div', null, 'nb-form'), ql = el('label', 'Saved page quality'), qs = el('select'); qs.id = 'nb-quality'; ql.htmlFor = 'nb-quality';
    qs.add(new Option('High · 300 dpi', '300')); qs.add(new Option('Ultra · 400 dpi (larger files)', '400')); qs.value = String(exportDpi());
    qs.addEventListener('change', () => { setExportDpi(Number(qs.value)); for (const e of entries) if (!e.locked) changed(e); });
    q.append(ql, qs, el('span')); q.style.marginTop = '12px'; p.append(q);
  }

  // ---- layers: every change is one undoable step
  let layerClipboard = null;
  const snap = e => ({layers: e.page.layers.map(l => ({...l})), strokes: e.page.strokes.slice(), images: (e.page.images || []).slice(), layer: e.layer});
  function restorePage(e, st) { e.page.layers = st.layers.map(l => ({...l})); e.page.strokes = st.strokes.slice(); e.page.images = st.images.slice(); e.layer = st.layer; syncLayers(e); }
  function pageOp(e, fn) {
    const before = snap(e); if (fn() === false) return; const after = snap(e);
    history.push({type: 'page', entry: e, before, after}); redo.length = 0; refreshHistory();
    syncLayers(e); paint(e); changed(e); drawOverlays();
  }
  const nextLayerId = e => Math.max(-1, ...e.page.layers.map(l => l.id)) + 1;
  function setLayer(e, id) { e.layer = id; if (sel?.entry === e) clearSelection(); }
  // The paint layer to paint on: the one in use, else the top paint layer, else a new one at the bottom of the page.
  function paintLayerFor(e) {
    const L = e.page.layers, cur = L.find(l => l.id === e.layer);
    if (isPaintLayer(cur)) return cur;
    let found = [...L].reverse().find(isPaintLayer);
    if (!found) { pageOp(e, () => { if (L.length >= 64) { onError(Error('A page can hold up to 64 layers.')); return false; } const id = nextLayerId(e); L.unshift(newLayer(id, 'Paint', 'paint')); e.layer = id; }); found = L.find(l => l.id === e.layer && isPaintLayer(l)); }
    if (found) setLayer(e, found.id);
    return found || null;
  }
  // Ink never goes on a paint layer: the nearest ink layer above it is used (one is made if there is none).
  function inkLayerFor(e) {
    const L = e.page.layers, i = L.findIndex(l => l.id === e.layer);
    const found = L.slice(i + 1).find(l => !isPaintLayer(l) && l.visible) || L.slice(0, i).reverse().find(l => !isPaintLayer(l) && l.visible);
    if (found) { setLayer(e, found.id); return; }
    pageOp(e, () => { const id = nextLayerId(e); L.splice(i + 1, 0, newLayer(id, 'Layer ' + (L.length + 1))); e.layer = id; });
  }
  // Wet paper dries a few times a second; nothing runs once every page is dry.
  const drying = new Map(); let dryTimer = 0;
  function keepDrying(e, layer, sf, show) {
    drying.set(sf, {e, layer, show}); if (dryTimer) return;
    dryTimer = setInterval(() => {
      for (const [sf2, w] of drying) { const still = paintDry(sf2, .25); w.show?.(); if (!still) drying.delete(sf2); }
      if (!drying.size || destroyed) { clearInterval(dryTimer); dryTimer = 0; }
    }, 250);
  }
  const cloneSurface = (page, l) => { const from = l[SURF]; if (!from) return {}; const to = newSurface(page); to.data.data.set(from.data.data); to.ctx.putImageData(to.data, 0, 0); to.painted = from.painted; to.dirty = true; return {[SURF]: to}; };
  function addLayer(e, kind) { pageOp(e, () => { if (e.page.layers.length >= 64) { onError(Error('A page can hold up to 64 layers.')); return false; } const id = nextLayerId(e), at = e.page.layers.findIndex(l => l.id === e.layer) + 1; e.page.layers.splice(at, 0, newLayer(id, kind === 'paint' ? 'Paint ' + (e.page.layers.filter(isPaintLayer).length + 1) : 'Layer ' + (e.page.layers.length + 1), kind)); e.layer = id; }); }
  function moveLayer(e, id, d) { pageOp(e, () => { const i = e.page.layers.findIndex(l => l.id === id), j = i + d; if (j < 0 || j >= e.page.layers.length) return false; const L = e.page.layers; [L[i], L[j]] = [L[j], L[i]]; }); }
  function copyLayerContent(e, from, to) {
    return {strokes: e.page.strokes.filter(s => layerOf(e.page, s) === from).map(s => ({...s, points: s.points.slice(), layer: to})),
      images: (e.page.images || []).filter(i => layerOf(e.page, i) === from).map(i => ({...i, layer: to}))};
  }
  function duplicateLayer(e, id) { pageOp(e, () => { const l = e.page.layers.find(x => x.id === id), nid = nextLayerId(e), c = copyLayerContent(e, id, nid); e.page.layers.splice(e.page.layers.indexOf(l) + 1, 0, {...l, id: nid, name: (l.name + ' copy').slice(0, 60), ...cloneSurface(e.page, l)}); e.page.strokes.push(...c.strokes); e.page.images.push(...c.images); e.layer = nid; }); }
  // Merging moves the upper layer's ink into the one below; its opacity is kept by fading each stroke.
  function mergeDown(e, id) {
    pageOp(e, () => {
      const i = e.page.layers.findIndex(l => l.id === id); if (i <= 0) return false;
      const up = e.page.layers[i], down = e.page.layers[i - 1];
      if (isPaintLayer(up) || isPaintLayer(down)) { onError(Error('Paint layers are kept apart from ink, so they cannot be merged.')); return false; }
      if (up.blend !== 'normal' && !confirm(`Merge “${up.name}” into “${down.name}”? Its ${up.blend} blend mode will not be kept.`)) return false;
      e.page.strokes = e.page.strokes.map(s => layerOf(e.page, s) === up.id ? {...s, layer: down.id, opacity: Math.round(s.opacity * up.opacity * 100) / 100} : s);
      e.page.images = e.page.images.map(im => layerOf(e.page, im) === up.id ? {...im, layer: down.id} : im);
      e.page.layers.splice(i, 1); e.layer = down.id;
    });
  }
  function deleteLayer(e, id) {
    pageOp(e, () => {
      if (e.page.layers.length === 1) { onError(Error('A page keeps at least one layer.')); return false; }
      const l = e.page.layers.find(x => x.id === id), has = l[SURF]?.painted || e.page.strokes.some(s => layerOf(e.page, s) === id) || e.page.images.some(im => layerOf(e.page, im) === id);
      if (has && !confirm(`Delete the layer “${l.name}” and everything on it?`)) return false;
      e.page.strokes = e.page.strokes.filter(s => layerOf(e.page, s) !== id); e.page.images = e.page.images.filter(im => layerOf(e.page, im) !== id);
      const i = e.page.layers.indexOf(l); e.page.layers.splice(i, 1); if (e.layer === id) e.layer = e.page.layers[Math.max(0, i - 1)].id;
    });
  }
  function copyLayer(e, id) { const l = e.page.layers.find(x => x.id === id); layerClipboard = {layer: {...l}, ...copyLayerContent(e, id, -1)}; }
  function pasteLayer(e) {
    if (!layerClipboard) return;
    pageOp(e, () => { const nid = nextLayerId(e), at = e.page.layers.findIndex(l => l.id === e.layer) + 1; e.page.layers.splice(at, 0, {...layerClipboard.layer, id: nid, name: (layerClipboard.layer.name + ' (pasted)').slice(0, 60)}); e.page.strokes.push(...layerClipboard.strokes.map(s => ({...s, points: s.points.slice(), layer: nid}))); e.page.images.push(...layerClipboard.images.map(im => ({...im, layer: nid}))); e.layer = nid; });
  }
  function setLayerProp(e, id, key, value, {live} = {}) {
    const l = e.page.layers.find(x => x.id === id); if (!l) return;
    if (live) { l[key] = value; syncLayers(e); paint(e); return; } // while a slider moves; the step is recorded on release
    pageOp(e, () => { l[key] = value; });
  }
  function layersPanel() {
    const e = entries[current]; if (!e) return;
    const p = openPanel(layersBtn, `Layers on page ${current + 1}`), list = el('div', null, 'nb-layers');
    for (const l of [...e.page.layers].reverse()) {
      const row = el('div', null, 'nb-layer'); row.setAttribute('aria-current', String(l.id === e.layer));
      const eye = button((l.visible ? 'Hide ' : 'Show ') + l.name, () => { setLayerProp(e, l.id, 'visible', !l.visible); layersPanel(); }, {text: '', icon: l.visible ? 'eye' : 'eyeOff', pressed: l.visible});
      const name = button('Draw on ' + l.name, () => { setLayer(e, l.id); layersPanel(); }, {text: l.name, cls: 'nb-lname'});
      const ren = button('Rename ' + l.name, () => { const v = prompt('Layer name', l.name); if (v != null && v.trim()) { setLayerProp(e, l.id, 'name', v.trim().slice(0, 60)); layersPanel(); } }, {text: '✎'});
      const op = el('input'); op.type = 'range'; op.min = '0'; op.max = '1'; op.step = '.05'; op.value = String(l.opacity); op.setAttribute('aria-label', l.name + ' opacity');
      const before = {v: l.opacity};
      op.addEventListener('input', () => setLayerProp(e, l.id, 'opacity', Number(op.value), {live: true}));
      op.addEventListener('change', () => { const v = Number(op.value); l.opacity = before.v; setLayerProp(e, l.id, 'opacity', v); before.v = v; });
      const blend = el('select'); blend.setAttribute('aria-label', l.name + ' blend mode'); for (const [v, t] of BLENDS) blend.add(new Option(t, v)); blend.value = l.blend;
      blend.addEventListener('change', () => setLayerProp(e, l.id, 'blend', blend.value));
      const idx = e.page.layers.indexOf(l);
      const up = button('Move ' + l.name + ' up', () => { moveLayer(e, l.id, 1); layersPanel(); }, {text: '↑'}); up.disabled = idx === e.page.layers.length - 1;
      const down = button('Move ' + l.name + ' down', () => { moveLayer(e, l.id, -1); layersPanel(); }, {text: '↓'}); down.disabled = idx === 0;
      const dup = button('Duplicate ' + l.name, () => { duplicateLayer(e, l.id); layersPanel(); }, {text: '⧉'});
      const merge = button('Merge ' + l.name + ' down', () => { mergeDown(e, l.id); layersPanel(); }, {text: '⤓'}); merge.disabled = idx === 0 || isPaintLayer(l) || isPaintLayer(e.page.layers[idx - 1]);
      const copy = button('Copy ' + l.name, () => { copyLayer(e, l.id); layersPanel(); }, {text: '', icon: 'copy'}); copy.disabled = isPaintLayer(l);
      if (isPaintLayer(l)) name.prepend(el('span', '🎨 '));
      const del = button('Delete ' + l.name, () => { deleteLayer(e, l.id); layersPanel(); }, {text: '🗑'}); del.disabled = e.page.layers.length === 1;
      const tools = el('div', null, 'nb-lrow'); tools.append(op, blend, up, down, dup, merge, copy, del);
      row.append(eye, name, ren, tools); list.append(row);
    }
    p.append(list);
    const acts = el('div', null, 'nb-actions');
    acts.append(button('Add a layer', () => { addLayer(e); layersPanel(); }, {text: 'Layer', icon: 'plus', cls: 'nb-btn'}),
      button('Add a paint layer (for watercolour)', () => { addLayer(e, 'paint'); layersPanel(); }, {text: 'Paint layer', icon: 'paintLayer', cls: 'nb-btn'}));
    if (layerClipboard) acts.append(button('Paste layer', () => { pasteLayer(e); layersPanel(); }, {text: 'Paste layer', cls: 'nb-btn'}));
    p.append(acts);
  }

  // ---- a PDF beside the page: any PDF from the KeepIt library (or this device), switched at any time and tied to no
  // page or Journal. The last page read in each PDF is remembered on this device. A region of the PDF can be captured
  // onto the page as a picture on the layer in use.
  const RECENT_KEY = 'keepit-journal-pdf-recent', PLACE_KEY = 'keepit-journal-pdf-pages', TURN_KEY = 'keepit-journal-pdf-turns';
  const store = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } };
  const keep = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  let ref = null, refToken = 0, side = 'left', split = .45, capturing = false;
  const refName = el('span', '', 'nb-ref-name'), refPageNo = el('input'), refCount = el('span', '', 'nb-count');
  refPageNo.type = 'number'; refPageNo.min = '1'; refPageNo.inputMode = 'numeric'; refPageNo.setAttribute('aria-label', 'PDF page');
  refPageNo.addEventListener('change', () => goToRefPage(Number(refPageNo.value)));
  const refScroll = el('div', null, 'nb-ref-scroll'), refPages = el('div'); refScroll.tabIndex = 0; refScroll.setAttribute('aria-label', 'PDF pages'); refScroll.append(refPages);
  const captureBtn = button('Capture a region onto the page', () => setCapturing(!capturing), {text: 'Capture', icon: 'capture', pressed: false});
  const keepBtn = button('Add this PDF to your library', () => addToLibrary(), {text: 'Library', icon: 'library'}); keepBtn.hidden = true;
  const captureHint = el('div', '', 'nb-ref-hint'); captureHint.setAttribute('role', 'status'); captureHint.hidden = true;
  const refHead = el('div', null, 'nb-ref-head');
  // Bookmarks of a library PDF: the same ones as in the KeepIt reader, synced through the KeepIt folder.
  const marks = () => (ref?.itemId && globalThis.keepitPdfLibrary?.bookmarks) || null;
  const refTop = () => Math.max(1, Number(refPageNo.value) || 1);
  const markBtn = button('Bookmark this PDF page', () => {
    const m = marks(); if (!m) return;
    const here = m.at(ref.itemId, refTop()); if (here) m.remove(here.id); else m.add(ref.itemId, refTop());
    refreshRefMarks();
  }, {text: '🔖', pressed: false});
  const marksBtn = button('Bookmarks in this PDF', () => marksPanel(), {text: 'Marks'});
  markBtn.hidden = marksBtn.hidden = true;
  function refreshRefMarks() {
    const m = marks(); markBtn.hidden = marksBtn.hidden = !m; if (!m) return;
    const here = m.at(ref.itemId, refTop()), n = m.list(ref.itemId).length;
    markBtn.setAttribute('aria-pressed', String(!!here)); markBtn.setAttribute('aria-label', here ? `Remove the bookmark on page ${refTop()}` : `Bookmark page ${refTop()}`);
    const t = marksBtn.querySelector('span') || marksBtn; t.textContent = n ? `Marks ${n}` : 'Marks';
  }
  const unMarks = globalThis.keepitPdfLibrary?.bookmarks?.onChange?.(() => { if (!destroyed && ref) refreshRefMarks(); });
  function marksPanel() {
    const m = marks(); if (!m) return;
    const p = openPanel(marksBtn, 'Bookmarks in ' + ref.name), list = el('div', null, 'nb-pdf-items'), items = m.list(ref.itemId);
    if (!items.length) list.append(el('p', 'No bookmarks yet. Tap 🔖 on a page to come back to it.', 'nb-count'));
    for (const b of items) {
      const row = el('button', null, 'nb-pdf-row'); row.type = 'button'; row.setAttribute('aria-label', `Go to ${b.label ? b.label + ', ' : ''}page ${b.page}`);
      row.append(el('span', b.label || `Page ${b.page}`, 'nb-pdf-name'), el('span', b.label ? `Page ${b.page}` : '', 'nb-pdf-meta'));
      row.addEventListener('click', () => { closePanels(); goToRefPage(b.page); });
      list.append(row);
    }
    p.append(list); m.sync?.();
  }
  const refZoomOut = button('Zoom the PDF out', () => setRefZoom(ref.zoom / 1.25), {text: '−'}), refZoomIn = button('Zoom the PDF in', () => setRefZoom(ref.zoom * 1.25), {text: '+'});
  const rotateBtn = button('Rotate PDF pages', () => rotatePanel(), {text: '', icon: 'turnRight'});
  refHead.append(refName, refPageNo, refCount, refZoomOut, refZoomIn, rotateBtn,
    markBtn, marksBtn, captureBtn, keepBtn, button('Swap sides', () => { side = side === 'left' ? 'right' : 'left'; layoutSplit(); }, {text: '⇄'}), button('Choose another PDF', () => pdfPanel(), {text: '', icon: 'pdf'}), button('Close the PDF', () => closePdf(), {text: '✕'}), captureHint);
  refPane.append(refHead, refScroll);
  // Finding a PDF among thousands: every word typed must appear (any order, any case, accents and - _ . ignored),
  // in the name or its tags and type; the best matches come first (start of the name, start of a word, opened lately).
  // Only the first 50 are drawn; more on request. Enter opens the top match.
  const fold = t => Array.from(String(t || ''), c => /[\s_\-.,;:()[\]{}/\\+]/.test(c) ? ' ' : (c.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()[0] || c.toLowerCase())).join('');
  const sizeText = b => !(b > 0) ? '' : b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b >= 1e6 ? (b / 1e6).toFixed(b >= 1e7 ? 0 : 1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB';
  const dateText = d => { const t = d ? new Date(d) : null; return t && !isNaN(t) ? t.toLocaleDateString(undefined, {year: 'numeric', month: 'short', day: 'numeric'}) : ''; };
  function pdfScore(entry, words, recentIds) {
    let score = recentIds.has(entry.id) ? 3 : 0;
    for (const w of words) {
      const at = entry.hay.indexOf(w);
      if (at < 0) { if (entry.extra.includes(w)) { score += 1; continue; } return -1; }
      score += at === 0 ? 6 : entry.hay[at - 1] === ' ' ? 4 : 2;
    }
    return score;
  }
  function pdfRow(entry, words, open) {
    const b = el('button', null, 'nb-pdf-row'); b.type = 'button'; b.setAttribute('aria-label', 'Open ' + entry.name); b.title = entry.name;
    const name = el('span', null, 'nb-pdf-name'), marks = new Array(entry.name.length).fill(false);
    for (const w of words) { let at = entry.hay.indexOf(w); while (at >= 0) { for (let k = at; k < at + w.length && k < marks.length; k++) marks[k] = true; at = entry.hay.indexOf(w, at + w.length); } }
    let run = '', on = false; const flush = () => { if (run) name.append(on ? el('mark', run) : document.createTextNode(run)); run = ''; };
    Array.from(entry.name).forEach((c, k) => { if (marks[k] !== on) { flush(); on = marks[k]; } run += c; }); flush();
    const meta = [sizeText(entry.bytes), dateText(entry.date), entry.kind, ...(entry.tags || []).slice(0, 3).map(t => '#' + t)].filter(Boolean).join(' · ');
    b.append(name); if (meta) b.append(el('span', meta, 'nb-pdf-meta'));
    b.addEventListener('click', open); return b;
  }
  async function pdfPanel() {
    const p = openPanel(pdfBtn, 'PDF beside the page'), list = el('div', null, 'nb-pdf-list');
    const find = el('input'); find.type = 'search'; find.placeholder = 'Find a PDF: any words from its name or tags'; find.setAttribute('aria-label', 'Find a PDF');
    find.autocomplete = 'off'; find.spellcheck = false; find.enterKeyHint = 'go';
    const sortRow = el('div', null, 'nb-view-row nb-pdf-sort'), count = el('p', '', 'nb-count nb-pdf-count'); count.setAttribute('role', 'status');
    const items = el('div', null, 'nb-pdf-items');
    let sort = store('keepit-journal-pdf-sort', 'name');
    const byName = button('Sort by name', () => { sort = 'name'; keep('keepit-journal-pdf-sort', sort); shown = PAGE; render(); }, {text: 'A–Z', pressed: sort === 'name'});
    const byNew = button('Newest first', () => { sort = 'new'; keep('keepit-journal-pdf-sort', sort); shown = PAGE; render(); }, {text: 'Newest', pressed: sort === 'new'});
    sortRow.append(byName, byNew);
    list.append(find, sortRow, count, items); p.append(list);
    const lib = globalThis.keepitPdfLibrary, recent = store(RECENT_KEY, []);
    items.append(el('p', 'Loading your PDFs…', 'nb-count'));
    let all = [];
    try { all = lib ? await lib.list() : []; } catch {}
    const entries = all.map(i => ({...i, hay: fold(i.name), extra: fold([...(i.tags || []), i.kind || ''].join(' '))}));
    const PAGE = 50; let shown = PAGE, top = null;
    const open = e => () => { closePanels(); openPdf({itemId: e.id, name: e.name, bytes: e.bytes}); };
    const render = () => {
      const words = fold(find.value).split(' ').filter(Boolean), rows = [], recentIds = new Set(recent.map(r => r.itemId));
      byName.setAttribute('aria-pressed', String(sort === 'name')); byNew.setAttribute('aria-pressed', String(sort === 'new'));
      sortRow.hidden = !!words.length;
      let matches;
      if (words.length) {
        matches = entries.map(e => [pdfScore(e, words, recentIds), e]).filter(([sc]) => sc >= 0).sort((a, b) => b[0] - a[0] || a[1].name.localeCompare(b[1].name)).map(([, e]) => e);
        count.textContent = matches.length ? `${matches.length.toLocaleString()} of ${entries.length.toLocaleString()} PDFs match` : `No PDF matches “${find.value.trim()}”.`;
      } else {
        matches = sort === 'new' ? [...entries].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || a.name.localeCompare(b.name)) : entries;
        count.textContent = entries.length ? `${entries.length.toLocaleString()} PDFs in your library` : '';
        const byId = new Map(entries.map(e => [e.id, e])), recents = recent.map(r => byId.get(r.itemId)).filter(Boolean);
        if (recents.length) { rows.push(el('h4', 'Recent')); for (const e of recents) rows.push(pdfRow(e, [], open(e))); rows.push(el('h4', sort === 'new' ? 'Your library, newest first' : 'Your library')); }
      }
      top = matches[0] || null;
      for (const e of matches.slice(0, shown)) rows.push(pdfRow(e, words, open(e)));
      if (matches.length > shown) rows.push(button('Show more PDFs', () => { shown += PAGE * 2; render(); }, {text: `Show more (${(matches.length - shown).toLocaleString()} more)`, cls: 'nb-btn'}));
      if (!all.length) rows.push(el('p', lib ? 'No PDFs in your library yet.' : 'Open your KeepIt library to list its PDFs.', 'nb-count'));
      const file = el('input'); file.type = 'file'; file.accept = 'application/pdf,.pdf'; file.hidden = true;
      file.addEventListener('change', () => { const f = file.files?.[0]; if (f) { closePanels(); openPdf({name: f.name.replace(/\.pdf$/i, ''), blob: f, file: f}); } });
      rows.push(file, button('Open a PDF from this device', () => file.click(), {text: 'From this device…', cls: 'nb-btn'}));
      if (ref) rows.push(button('Close the PDF', () => { closePanels(); closePdf(); }, {text: 'Close the PDF', cls: 'nb-btn'}));
      items.replaceChildren(...rows); items.scrollTop = 0;
    };
    let typing = 0; find.addEventListener('input', () => { clearTimeout(typing); shown = PAGE; typing = setTimeout(render, entries.length > 2000 ? 120 : 0); });
    find.addEventListener('keydown', ev => { if (ev.key === 'Enter' && top) { ev.preventDefault(); open(top)(); } });
    render();
    if (matchMedia('(pointer: fine)').matches) find.focus();
  }
  async function loadPdfJs() {
    const lib = await import('./chunk-WRLX6ZEL.js');
    lib.GlobalWorkerOptions.workerSrc = '/assets/pdf.worker-bb422f608044.mjs';
    return {lib, base: '/vendor/pdfjs/'};
  }
  // Opening shows straight away: the pane appears with the PDF's name and how it is getting on, since a large PDF
  // can take a while to come from OneDrive. If it cannot open, the pane says why and offers to try again.
  function refStatus(text, {retry = null} = {}) {
    const box = el('div', null, 'nb-ref-status'); box.setAttribute('role', 'status'); box.append(el('p', text));
    if (retry) box.append(button('Try again', retry, {text: 'Try again', cls: 'nb-btn'}), button('Choose another PDF', () => pdfPanel(), {text: 'Choose another PDF', cls: 'nb-btn'}));
    refPages.replaceChildren(box); refPages.style.transform = '';
  }
  async function openPdf(r) {
    const token = ++refToken, started = Date.now(), size = sizeText(r.bytes);
    setCapturing(false);
    refName.textContent = r.name; refName.title = r.name; refCount.textContent = ''; refPageNo.value = ''; refPageNo.disabled = true;
    refPane.hidden = divider.hidden = false; pdfBtn.setAttribute('aria-pressed', 'true');
    const say = what => { if (token === refToken) refStatus(`${what} ${r.name}${size ? ' (' + size + ')' : ''}…` + ((Date.now() - started) > 2500 ? ` ${Math.round((Date.now() - started) / 1000)} s` : '')); };
    say('Opening'); layoutSplit();
    const tick = setInterval(() => say(r.blob ? 'Opening' : 'Getting'), 1000);
    try {
      let blob = r.blob;
      if (!blob) { const lib = globalThis.keepitPdfLibrary; if (!lib) throw Error('Open your KeepIt library to show ' + r.name + '.'); blob = await lib.read(r.itemId); }
      if (token !== refToken || destroyed) return;
      const {lib, base} = await loadPdfJs();
      const task = lib.getDocument({data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false, enableXfa: false, maxImageSize: 16e6,
        cMapUrl: base + 'cmaps/', cMapPacked: true, standardFontDataUrl: base + 'standard_fonts/', wasmUrl: base + 'wasm/'});
      const doc = await task.promise;
      if (token !== refToken || destroyed) { task.destroy?.(); return; }
      ref?.task?.destroy?.();
      const sizes = await Promise.all(Array.from({length: doc.numPages}, (_, i) => doc.getPage(i + 1).then(pg => pg.getViewport({scale: 1})).catch(() => null)));
      const first = sizes.find(Boolean) || {width: 595, height: 842};
      const turns = (r.itemId && store(TURN_KEY, {})[r.itemId]) || {};
      ref = {itemId: r.itemId || null, name: r.name, file: r.itemId ? null : r.file || null, task, doc, zoom: 1, slots: sizes.map((v, i) => {
        const sl = {w0: (v || first).width, h0: (v || first).height, rot: [90, 180, 270].includes(turns[i + 1]) ? turns[i + 1] : 0, canvas: null, scale: 0, busy: false};
        return Object.assign(sl, turned(sl));
      })};
      refName.textContent = r.name; refName.title = r.name; refPageNo.max = String(doc.numPages); refCount.textContent = '/ ' + doc.numPages;
      keepBtn.hidden = !ref.file || !globalThis.keepitPdfLibrary?.add;
      refPages.replaceChildren(...ref.slots.map((sl, i) => { const d = el('div', null, 'nb-ref-page'); d.dataset.page = String(i + 1); d.setAttribute('aria-label', 'PDF page ' + (i + 1)); sl.el = d; return d; }));
      refPane.hidden = divider.hidden = false; pdfBtn.setAttribute('aria-pressed', 'true');
      if (ref.itemId) keep(RECENT_KEY, [{itemId: ref.itemId, name: r.name}, ...store(RECENT_KEY, []).filter(x => x.itemId !== ref.itemId)].slice(0, 6));
      layoutSplit(); sizeRefPages();
      goToRefPage(r.page || (ref.itemId && store(PLACE_KEY, {})[ref.itemId]) || 1);
      refreshRefMarks();
    } catch (err) {
      if (token === refToken) {
        const why = err?.message || 'Could not open the PDF.';
        if (ref) { ref?.task?.destroy?.(); ref = null; }
        refStatus(`Could not open ${r.name}. ${why}`, {retry: () => openPdf(r)}); onError(Error(why));
      }
    } finally { clearInterval(tick); if (token === refToken) refPageNo.disabled = !ref; }
  }
  function closePdf() {
    refToken++; setCapturing(false); ref?.task?.destroy?.();
    for (const sl of ref?.slots || []) { if (sl.canvas) sl.canvas.width = sl.canvas.height = 0; if (sl.detail) sl.detail.width = sl.detail.height = 0; }
    ref = null; refreshRefMarks(); refPages.replaceChildren(); refPane.hidden = divider.hidden = true; pdfBtn.setAttribute('aria-pressed', 'false'); layoutSplit();
  }
  async function addToLibrary() {
    const lib = globalThis.keepitPdfLibrary; if (!ref?.file || !lib?.add) return;
    keepBtn.disabled = true;
    try { const added = await lib.add(ref.file, ref.name); ref.itemId = added.id; ref.file = null; keepBtn.hidden = true; keep(RECENT_KEY, [{itemId: added.id, name: ref.name}, ...store(RECENT_KEY, [])].slice(0, 6)); }
    catch (err) { onError(Error(err?.message || 'Could not add the PDF.')); }
    finally { keepBtn.disabled = false; }
  }
  // Side by side on a tablet or computer; one above the other on a phone. The divider sets the share.
  function layoutSplit() {
    const stack = (element.clientWidth || innerWidth) < 700;
    shell.classList.toggle('nb-stack', stack); shell.classList.toggle('nb-right', side === 'right');
    shell.style.setProperty('--nb-split', Math.round(split * 100) + '%');
    requestAnimationFrame(() => { layout(); if (ref) { sizeRefPages(); renderRefVisible(); } });
  }
  divider.addEventListener('pointerdown', ev => {
    ev.preventDefault(); try { divider.setPointerCapture(ev.pointerId); } catch {}
    const r = shell.getBoundingClientRect(), stack = shell.classList.contains('nb-stack');
    const move = e => { let f = stack ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width; if (side === 'right') f = 1 - f; split = Math.max(.2, Math.min(.8, f)); shell.style.setProperty('--nb-split', Math.round(split * 100) + '%'); };
    const up = () => { divider.removeEventListener('pointermove', move); divider.removeEventListener('pointerup', up); divider.removeEventListener('pointercancel', up); layoutSplit(); };
    divider.addEventListener('pointermove', move); divider.addEventListener('pointerup', up); divider.addEventListener('pointercancel', up);
  });
  divider.addEventListener('keydown', ev => { const d = {ArrowLeft: -.05, ArrowUp: -.05, ArrowRight: .05, ArrowDown: .05}[ev.key]; if (d) { ev.preventDefault(); split = Math.max(.2, Math.min(.8, split + (side === 'right' ? -d : d))); layoutSplit(); } });
  // ---- turning pages: a page (or every page) turns a quarter at a time, for content set sideways or upside down.
  // The turn is remembered for PDFs from the library; capture takes the page as it is shown.
  const turned = sl => sl.rot % 180 ? {w: sl.h0, h: sl.w0} : {w: sl.w0, h: sl.h0};
  const viewOf = (pg, sl, scale) => pg.getViewport({scale, rotation: ((pg.rotate || 0) + sl.rot) % 360});
  function rotatePanel() {
    if (!ref) return;
    const p = openPanel(rotateBtn, 'Rotate pages'), n = Math.max(1, Math.min(ref.slots.length, Number(refPageNo.value) || 1)), row = el('div', null, 'nb-view-row');
    row.append(button(`Turn page ${n} left`, () => turnPages([n - 1], -90), {text: 'Page ' + n, icon: 'turnLeft'}), button(`Turn page ${n} right`, () => turnPages([n - 1], 90), {text: 'Page ' + n, icon: 'turnRight'}));
    const all = el('div', null, 'nb-view-row'), every = ref.slots.map((_, i) => i);
    all.append(button('Turn all pages left', () => turnPages(every, -90), {text: 'All pages', icon: 'turnLeft'}), button('Turn all pages right', () => turnPages(every, 90), {text: 'All pages', icon: 'turnRight'}));
    p.append(row, all);
  }
  function turnPages(list, by) {
    if (!ref) return;
    const keepPage = Number(refPageNo.value) || 1;
    for (const i of list) {
      const sl = ref.slots[i]; sl.rot = ((sl.rot + by) % 360 + 360) % 360; Object.assign(sl, turned(sl));
      if (sl.canvas) { sl.canvas.width = sl.canvas.height = 0; sl.canvas.remove(); sl.canvas = null; } sl.scale = 0;
      if (sl.detail) { sl.detail.width = sl.detail.height = 0; sl.detail.remove(); sl.detail = null; }
    }
    if (ref.itemId) { const all = store(TURN_KEY, {}), t = {}; ref.slots.forEach((sl, i) => { if (sl.rot) t[i + 1] = sl.rot; }); if (Object.keys(t).length) all[ref.itemId] = t; else delete all[ref.itemId]; keep(TURN_KEY, all); }
    sizeRefPages(); ref.slots[keepPage - 1]?.el.scrollIntoView({block: 'start'}); renderRefVisible();
  }
  // Every page fits the pane's width at 100%, whatever its paper size, so a small page is as readable as a large one.
  const refBase = sl => Math.max(.05, (refScroll.clientWidth - 20) / sl.w);
  function sizeRefPages() {
    if (!ref) return;
    for (const sl of ref.slots) { const k = refBase(sl) * ref.zoom; sl.el.style.width = Math.round(sl.w * k) + 'px'; sl.el.style.height = Math.round(sl.h * k) + 'px'; }
    refPages.style.width = ref.zoom > 1 ? Math.round((refScroll.clientWidth - 20) * ref.zoom + 20) + 'px' : '';
    renderRefVisible();
  }
  // Zoom keeps the point under the fingers (or the middle of the pane) where it is.
  const REF_ZOOM = [.5, 6];
  function setRefZoom(z, at) {
    if (!ref) return;
    const r = refScroll.getBoundingClientRect(), fx = at ? at[0] - r.left : r.width / 2, fy = at ? at[1] - r.top : r.height / 2;
    const cx = refScroll.scrollLeft + fx, cy = refScroll.scrollTop + fy, old = ref.zoom;
    ref.zoom = Math.max(REF_ZOOM[0], Math.min(REF_ZOOM[1], z)); const f = ref.zoom / old;
    sizeRefPages(); refScroll.scrollLeft = cx * f - fx; refScroll.scrollTop = cy * f - fy; renderRefVisible();
    zoomRefLabel();
  }
  const zoomRefLabel = () => { refZoomOut.title = refZoomIn.title = 'PDF at ' + Math.round((ref?.zoom || 1) * 100) + '%'; };
  // ---- pinch to zoom the PDF (fingers; the pencil still captures), double-tap to zoom in or back, ctrl/⌘ + scroll or a
  // trackpad pinch on a Mac. The pages stretch live under the fingers and are redrawn sharply when the fingers lift.
  let refPinch = null, refTap = 0;
  const refFingers = ev => { const t = [...ev.touches]; return {x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2, d: Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)}; };
  refScroll.addEventListener('touchstart', ev => {
    if (!ref || ev.touches.length !== 2 || [...ev.touches].some(t => t.touchType === 'stylus')) return;
    ev.preventDefault(); if (marq) { marq.box.remove(); marq = null; }
    const f = refFingers(ev), r = refScroll.getBoundingClientRect();
    refPinch = {...f, s: 1, ox: refScroll.scrollLeft + f.x - r.left, oy: refScroll.scrollTop + f.y - r.top, last: f};
    refPages.style.transformOrigin = refPinch.ox + 'px ' + refPinch.oy + 'px';
  }, {passive: false});
  refScroll.addEventListener('touchmove', ev => {
    if (!refPinch || ev.touches.length < 2) return; ev.preventDefault();
    const f = refFingers(ev); refPinch.last = f;
    refPinch.s = Math.max(REF_ZOOM[0] / ref.zoom, Math.min(REF_ZOOM[1] / ref.zoom, f.d / refPinch.d));
    refPages.style.transform = `translate(${f.x - refPinch.x}px, ${f.y - refPinch.y}px) scale(${refPinch.s})`;
  }, {passive: false});
  const endRefPinch = ev => {
    if (refPinch && ev.touches.length < 2) {
      const p = refPinch; refPinch = null; refPages.style.transform = ''; refPages.style.transformOrigin = '';
      if (!ref) return;
      const r = refScroll.getBoundingClientRect(), old = ref.zoom;
      ref.zoom = Math.max(REF_ZOOM[0], Math.min(REF_ZOOM[1], old * p.s)); const k = ref.zoom / old;
      sizeRefPages(); refScroll.scrollLeft = p.ox * k - (p.last.x - r.left); refScroll.scrollTop = p.oy * k - (p.last.y - r.top); renderRefVisible(); zoomRefLabel();
      refTap = 0; return;
    }
    // double-tap with a finger: zoom in on that spot, or back to the page width
    if (!ref || refPinch || ev.touches.length || capturing || ev.changedTouches.length !== 1 || ev.changedTouches[0].touchType === 'stylus') return;
    const t = ev.changedTouches[0], now = performance.now();
    if (now - refTap < 300) { refTap = 0; ev.preventDefault(); setRefZoom(ref.zoom > 1.05 ? 1 : 2.5, [t.clientX, t.clientY]); } else refTap = now;
  };
  refScroll.addEventListener('touchend', endRefPinch); refScroll.addEventListener('touchcancel', endRefPinch);
  refScroll.addEventListener('wheel', ev => {
    if (!ref || !(ev.ctrlKey || ev.metaKey)) return; ev.preventDefault();
    const dy = ev.deltaMode === 1 ? ev.deltaY * 16 : ev.deltaMode === 2 ? ev.deltaY * 400 : ev.deltaY;
    setRefZoom(ref.zoom * Math.exp(-dy / 300), [ev.clientX, ev.clientY]);
  }, {passive: false});
  let refGesture = 0;
  refScroll.addEventListener('gesturestart', ev => { if (!ref) return; ev.preventDefault(); refGesture = ref.zoom; });
  refScroll.addEventListener('gesturechange', ev => { if (!ref || !refGesture) return; ev.preventDefault(); setRefZoom(refGesture * ev.scale, [ev.clientX, ev.clientY]); });
  refScroll.addEventListener('gestureend', ev => { refGesture = 0; ev.preventDefault?.(); });
  function goToRefPage(n) {
    if (!ref) return; n = Math.max(1, Math.min(ref.slots.length, Math.round(n) || 1));
    refPageNo.value = String(n); ref.slots[n - 1].el.scrollIntoView({block: 'start'}); renderRefVisible();
  }
  let refFrame = 0;
  refScroll.addEventListener('scroll', () => { if (!refFrame) refFrame = requestAnimationFrame(() => { refFrame = 0; renderRefVisible(); }); }, {passive: true});
  // Only pages on or near the screen keep pixels; each is drawn at the screen's full sharpness for the current zoom.
  function renderRefVisible() {
    if (!ref) return;
    const v = refScroll.getBoundingClientRect(); let top = null;
    ref.slots.forEach((sl, i) => {
      const r = sl.el.getBoundingClientRect(), near = r.bottom > v.top - v.height && r.top < v.bottom + v.height;
      if (top == null && r.bottom > v.top + 20) top = i + 1;
      const sharp = r.width / sl.w * Math.min(2, devicePixelRatio || 1), want = Math.min(sharp, Math.sqrt(REF_PAGE_PX / (sl.w * sl.h)));
      sl.sharp = sharp;
      if (near && Math.abs(sl.scale - want) > .01 && !sl.busy) drawRefPage(i, want);
      else if (!near && sl.canvas) { sl.canvas.width = sl.canvas.height = 0; sl.canvas.remove(); sl.canvas = null; sl.scale = 0; }
      if (!near && sl.detail) { sl.detail.width = sl.detail.height = 0; sl.detail.remove(); sl.detail = null; }
    });
    if (top) { const was = refPageNo.value; refPageNo.value = String(top); if (ref.itemId) { const pl = store(PLACE_KEY, {}); pl[ref.itemId] = top; keep(PLACE_KEY, pl); } if (was !== refPageNo.value) refreshRefMarks(); }
    clearTimeout(refDetailTimer); refDetailTimer = setTimeout(renderRefDetail, 180);
  }
  // A whole page is kept at most this many pixels. Zoomed in further, the part on screen is drawn again at full
  // sharpness over it, so small print stays crisp without holding giant pictures of every page.
  const REF_PAGE_PX = 8e6; let refDetailTimer = 0, refDetailToken = 0;
  async function renderRefDetail() {
    if (!ref || refPinch) return;
    const token = ++refDetailToken, v = refScroll.getBoundingClientRect(), doc = ref.doc;
    for (const [i, sl] of ref.slots.entries()) {
      const r = sl.el.getBoundingClientRect(), on = r.bottom > v.top && r.top < v.bottom && r.right > v.left && r.left < v.right;
      if (!on || !sl.sharp || sl.sharp <= sl.scale * 1.05) { if (sl.detail) { sl.detail.width = sl.detail.height = 0; sl.detail.remove(); sl.detail = null; } continue; }
      const x0 = Math.max(0, v.left - r.left), y0 = Math.max(0, v.top - r.top), x1 = Math.min(r.width, v.right - r.left), y1 = Math.min(r.height, v.bottom - r.top);
      if (x1 - x0 < 4 || y1 - y0 < 4) continue;
      const k = sl.sharp / (r.width / sl.w), c = el('canvas', null, 'nb-ref-detail'), rot = sl.rot;
      c.width = Math.round((x1 - x0) * k); c.height = Math.round((y1 - y0) * k);
      try {
        const pg = await doc.getPage(i + 1), vp = viewOf(pg, sl, sl.sharp);
        await pg.render({canvasContext: c.getContext('2d'), viewport: vp, transform: [1, 0, 0, 1, -x0 * k, -y0 * k]}).promise;
      } catch { c.width = c.height = 0; continue; }
      if (token !== refDetailToken || !ref || ref.doc !== doc || rot !== sl.rot) { c.width = c.height = 0; return; }
      Object.assign(c.style, {left: x0 + 'px', top: y0 + 'px', width: (x1 - x0) + 'px', height: (y1 - y0) + 'px'});
      if (sl.detail) { sl.detail.width = sl.detail.height = 0; sl.detail.remove(); }
      sl.detail = c; sl.el.append(c);
    }
  }
  async function drawRefPage(i, scale) {
    const sl = ref.slots[i], doc = ref.doc; sl.busy = true;
    try {
      const rot = sl.rot, pg = await doc.getPage(i + 1), vp = viewOf(pg, sl, scale), c = el('canvas');
      c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      await pg.render({canvasContext: c.getContext('2d'), viewport: vp}).promise;
      if (!ref || ref.doc !== doc) { c.width = c.height = 0; return; }
      if (rot !== sl.rot) { c.width = c.height = 0; setTimeout(renderRefVisible); return; } // turned while drawing
      sl.canvas?.remove(); if (sl.canvas) sl.canvas.width = sl.canvas.height = 0;
      sl.canvas = c; sl.scale = scale; sl.el.append(c);
    } catch {} finally { sl.busy = false; }
  }
  // Capture: drag a box over the PDF; that region is drawn sharply (300 dpi) and placed on the page in use, on the
  // layer in use, at its real size (shrunk to fit if larger than the page). Select can then move or resize it.
  function setCapturing(on) {
    capturing = on && !!ref; captureBtn.setAttribute('aria-pressed', String(capturing));
    refScroll.classList.toggle('nb-capturing', capturing); refScroll.classList.toggle('nb-pen-capture', capturing && penSeen);
    captureHint.hidden = !capturing;
    captureHint.textContent = penSeen ? 'Drag over the PDF with the pencil to capture that part. Fingers still scroll.' : 'Drag over the PDF to capture that part.';
    if (!capturing && marq) { marq.box.remove(); marq = null; }
  }
  let marq = null;
  // iPad: a pencil drag must select, not scroll the PDF (fingers still scroll). pointerdown alone can't stop the scroll.
  refScroll.addEventListener('touchstart', ev => { if (capturing && [...ev.changedTouches].some(t => t.touchType === 'stylus')) ev.preventDefault(); }, {passive: false});
  refScroll.addEventListener('touchmove', ev => { if (marq && [...ev.touches].some(t => t.touchType === 'stylus')) ev.preventDefault(); }, {passive: false});
  refScroll.addEventListener('pointerdown', ev => {
    if (!capturing || !ref) return;
    if (ev.pointerType === 'pen') penSeen = true;
    // One drag at a time; once the pencil has been used, a resting hand or finger never starts or spoils a capture.
    if (marq || (ev.pointerType === 'touch' && penSeen)) return;
    const slotEl = ev.target.closest?.('.nb-ref-page'); if (!slotEl) return;
    ev.preventDefault(); try { refScroll.setPointerCapture(ev.pointerId); } catch {}
    const r = slotEl.getBoundingClientRect(), box = el('div', null, 'nb-marquee'); slotEl.append(box);
    marq = {slotEl, r, x0: ev.clientX - r.left, y0: ev.clientY - r.top, box, id: ev.pointerId};
  });
  refScroll.addEventListener('pointermove', ev => {
    if (!marq || ev.pointerId !== marq.id) return; ev.preventDefault();
    const x = Math.max(0, Math.min(marq.r.width, ev.clientX - marq.r.left)), y = Math.max(0, Math.min(marq.r.height, ev.clientY - marq.r.top));
    Object.assign(marq.box.style, {left: Math.min(x, marq.x0) + 'px', top: Math.min(y, marq.y0) + 'px', width: Math.abs(x - marq.x0) + 'px', height: Math.abs(y - marq.y0) + 'px'});
    marq.x1 = x; marq.y1 = y;
  });
  const endMarq = async ev => {
    if (!marq || ev.pointerId !== marq.id) return;
    const m = marq; marq = null; m.box.remove();
    if (m.x1 == null || Math.abs(m.x1 - m.x0) < 6 || Math.abs(m.y1 - m.y0) < 6) return;
    const i = Number(m.slotEl.dataset.page) - 1, sl = ref.slots[i], f = sl.w / m.r.width;
    captureHint.textContent = 'Capturing…';
    await capture(i, {x: Math.min(m.x0, m.x1) * f, y: Math.min(m.y0, m.y1) * f, w: Math.abs(m.x1 - m.x0) * f, h: Math.abs(m.y1 - m.y0) * f});
    setCapturing(false);
  };
  refScroll.addEventListener('pointerup', endMarq); refScroll.addEventListener('pointercancel', endMarq);
  async function capture(i, rect) { // rect in PDF points
    const e = entries[current]; if (!e || !ref) return;
    if (e.locked) { onError(Error('This page was saved without its ink, so it can only be viewed. Add a page to keep writing.')); return; }
    try {
      const pg = await ref.doc.getPage(i + 1), scale = Math.min(300 / 72, 4096 / Math.max(rect.w, rect.h));
      const vp = viewOf(pg, ref.slots[i], scale), full = el('canvas'); full.width = Math.round(vp.width); full.height = Math.round(vp.height);
      await pg.render({canvasContext: full.getContext('2d'), viewport: vp}).promise;
      const out = el('canvas'); out.width = Math.max(1, Math.round(rect.w * scale)); out.height = Math.max(1, Math.round(rect.h * scale));
      out.getContext('2d').drawImage(full, rect.x * scale, rect.y * scale, out.width, out.height, 0, 0, out.width, out.height);
      full.width = full.height = 0;
      // White becomes see-through (colour to alpha), so captured text and diagrams sit on the paper like ink.
      const octx = out.getContext('2d'), px = octx.getImageData(0, 0, out.width, out.height), d = px.data;
      for (let k = 0; k < d.length; k += 4) {
        const a = Math.max(255 - d[k], 255 - d[k + 1], 255 - d[k + 2]) / 255;
        if (a <= 0) { d[k + 3] = 0; continue; }
        for (let c = 0; c < 3; c++) d[k + c] = Math.round(255 - (255 - d[k + c]) / a);
        d[k + 3] = Math.round(a * d[k + 3]);
      }
      octx.putImageData(px, 0, 0);
      const src = out.toDataURL('image/png'); out.width = out.height = 0;
      await placePicture(e, src, rect.w * 25.4 / 72, rect.h * 25.4 / 72, .9);
    } catch (err) { onError(Error(err?.message || 'Could not capture that region.')); }
  }
  // A picture goes on the layer in use, in the middle of the part of the page in view, selected so it can be moved,
  // resized or turned straight away.
  async function placePicture(e, src, w, h, most) {
    if (isPaintLayer(e.page.layers.find(l => l.id === e.layer))) inkLayerFor(e);
    const fit = Math.min(1, e.page.mm[0] * most / w, e.page.mm[1] * most / h); w *= fit; h *= fit;
    const img = {layer: e.layer, x: (e.page.mm[0] - w) / 2, y: (e.page.mm[1] - h) / 2, w, h, src};
    try { img.img = await decodePicture(src); } catch {}
    const r = e.view.wrap.getBoundingClientRect(), v = scroller.getBoundingClientRect(), k = e.page.mm[0] / r.width;
    const cx = ((Math.max(r.left, v.left) + Math.min(r.right, v.right)) / 2 - r.left) * k, cy = ((Math.max(r.top, v.top) + Math.min(r.bottom, v.bottom)) / 2 - r.top) * k;
    if (Number.isFinite(cx) && Number.isFinite(cy) && r.bottom > v.top && r.top < v.bottom) { img.x = Math.max(0, Math.min(e.page.mm[0] - w, cx - w / 2)); img.y = Math.max(0, Math.min(e.page.mm[1] - h, cy - h / 2)); }
    pageOp(e, () => { e.page.images = [...(e.page.images || []), img]; });
    setTool('select'); sel = makeSel(e, new Set(), new Set([img])); drawOverlays(); renderBar();
    return img;
  }
  // Insert a picture from Photos, the camera or Files. Large photos are scaled to at most 2400 pixels on their long
  // side (plenty at 300 dpi for a picture on a page) so notes stay quick to save and sync.
  function pickPicture() {
    const e = entries[current]; if (!e) return;
    if (e.locked) { onError(Error('This page was saved without its ink, so it can only be viewed. Add a page to keep writing.')); return; }
    if (!e.page.layers.find(l => l.id === e.layer)?.visible) { onError(Error('The layer you are on is hidden. Show it in Layers, or pick another layer.')); return; }
    element.querySelectorAll('input.nb-picker').forEach(x => x.remove()); // one left over from a cancelled choice
    const input = el('input', null, 'nb-picker'); input.type = 'file'; input.accept = 'image/*'; input.hidden = true; element.append(input);
    input.addEventListener('cancel', () => input.remove());
    input.addEventListener('change', async () => {
      const file = input.files?.[0]; input.remove(); if (!file) return;
      try {
        const bmp = await createImageBitmap(file), f = Math.min(1, 2400 / Math.max(bmp.width, bmp.height)), ratio = bmp.height / bmp.width;
        const c = el('canvas'); c.width = Math.max(1, Math.round(bmp.width * f)); c.height = Math.max(1, Math.round(bmp.height * f));
        c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
        const photo = /jpe?g|heic|heif/i.test(file.type), src = c.toDataURL(photo ? 'image/jpeg' : 'image/png', .9); c.width = c.height = 0;
        await placePicture(e, src, 120, 120 * ratio, .6);
      } catch { onError(Error('Could not open that picture. Try a JPEG or PNG.')); }
    });
    input.click();
  }

  // ---- fine tuning for the tool in use, with a live sample stroke
  function tunePanel() {
    const id = tool, d = TOOLS[id], set = settings[id], p = openPanel(tuneBtn, d.label + ' settings');
    const form = el('div', null, 'nb-form');
    const slider = (key, label, min, max, step, show) => {
      const l = el('label', label), i = el('input'), out = el('output'), fid = 'nb-t-' + key;
      i.type = 'range'; i.id = fid; l.htmlFor = fid; Object.assign(i, {min, max, step, value: set[key]});
      out.textContent = show(set[key]);
      i.addEventListener('input', () => { set[key] = Number(i.value); out.textContent = show(set[key]); saveTools(); renderControls(); sample(); });
      form.append(l, i, out);
    };
    const choice = (key, label, options) => {
      const l = el('label', label), s = el('select'), fid = 'nb-t-' + key; s.id = fid; l.htmlFor = fid;
      for (const [v, t] of options) s.add(new Option(t, String(v))); s.value = String(set[key]);
      s.addEventListener('change', () => { set[key] = typeof set[key] === 'number' ? Number(s.value) : s.value; saveTools(); sample(); renderBar(); });
      form.append(l, s, el('span'));
    };
    const pct = v => Math.round(v * 100) + '%', mm = v => v.toFixed(2) + ' mm';
    if (d.size) slider('size', 'Size', d.size[1], d.size[2], d.size[3], mm);
    if ('opacity' in set) slider('opacity', id === 'eraser' ? 'Hardness' : id === 'watercolour' ? 'Paint load' : 'Opacity', .05, 1, .05, pct);
    if ('strength' in set) slider('strength', 'Strength', .05, 1, .05, pct);
    if ('smoothing' in set) slider('smoothing', 'Smoothing', 0, .9, .05, pct);
    if ('pressure' in set) slider('pressure', 'Pressure response', 0, 1, .05, pct);
    if ('curve' in set) slider('curve', 'Pressure curve (soft ↔ firm)', .4, 2.5, .05, v => v < .9 ? 'soft' : v > 1.15 ? 'firm' : 'even');
    if ('taper' in set) slider('taper', 'Taper at the ends', 0, 1, .05, pct);
    if ('tilt' in set) slider('tilt', 'Tilt shading', 0, 1, .05, pct);
    if ('grain' in set) slider('grain', id === 'watercolour' ? 'Granulation (pigment in the paper’s grain)' : 'Paper grain', 0, 1, .05, pct);
    if ('contrast' in set) slider('contrast', 'Thick–thin contrast', 0, .95, .05, pct);
    if ('nib' in set) choice('nib', 'Nib angle', [[-1, 'Follow the Pencil'], [0, '0°'], [30, '30°'], [45, '45°'], [60, '60°'], [90, '90°'], [135, '135°']]);
    if (id === 'eraser') choice('mode', 'Erases', [['partial', 'Only what it touches'], ['stroke', 'Whole strokes']]);
    if (id === 'select') choice('mode', 'Selects', [['lasso', 'Freehand (lasso)'], ['rect', 'Rectangle']]);
    p.append(form);
    const preview = el('canvas', null, 'nb-preview'); preview.width = 1040; preview.height = 260; preview.setAttribute('role', 'img'); preview.setAttribute('aria-label', 'Sample stroke'); p.append(preview);
    function sample() {
      const c = preview.getContext('2d'), W = 130, H = 32.5; c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#fff'; c.fillRect(0, 0, preview.width, preview.height); c.setTransform(8, 0, 0, 8, 0, 0);
      for (let y = 6; y < H; y += 7.1) { c.fillStyle = '#d7e2e8'; c.fillRect(0, y, W, .12); }
      if (id === 'select') return;
      if (id === 'watercolour') { // a real wash on a small surface, the same brush as on the page
        const sc = el('canvas'); sc.width = preview.width; sc.height = preview.height;
        const sx = sc.getContext('2d'), surf = {w: sc.width, h: sc.height, ppm: 8, canvas: sc, ctx: sx, data: sx.createImageData(sc.width, sc.height), wet: new Uint8Array(sc.width * sc.height)};
        const pg = kmPigment(set.color); paintBegin(surf, 'paint');
        for (let i = 0; i <= 120; i++) { const t = i / 120, x = (8 + t * 114) * 8, y = (H / 2 + Math.sin(t * Math.PI * 2.2) * 8) * 8, pr = .15 + .85 * Math.sin(t * Math.PI), {w} = inkPoint(id, set, {pointerType: 'pen', pressure: pr}); paintTo(surf, x, y, w * 4, set.opacity * (.45 + .55 * pr), pg, set.grain); }
        paintEnd(surf); paintFlush(surf); c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(sc, 0, 0); sc.width = sc.height = 0; return;
      }
      const wave = kind => { const s = {tool: {eraser: 'erase', blender: 'blend'}[kind] || kind, color: kind === 'eraser' || kind === 'blender' ? '#000000' : set.color, opacity: kind === 'blender' ? 1 : set.opacity ?? 1, points: [], stride: kind === 'pencil' ? 4 : 3, grain: set.grain, strength: set.strength};
        let px; for (let i = 0; i <= 120; i++) { const t = i / 120, x = 8 + t * 114, y = H / 2 + Math.sin(t * Math.PI * 2.2) * 8, pr = .15 + .85 * Math.sin(t * Math.PI), dir = px ? Math.atan2(y - px[1], x - px[0]) : undefined;
          const {w, a} = inkPoint(kind, kind === 'eraser' || kind === 'blender' ? set : set, {pointerType: 'pen', pressure: pr, tiltX: 18, tiltY: 10}, dir); s.points.push(x, y, w); if (s.stride === 4) s.points.push(a); px = [x, y]; }
        return s; };
      const ink = el('canvas'); ink.width = preview.width; ink.height = preview.height; const ic = ink.getContext('2d'); ic.setTransform(8, 0, 0, 8, 0, 0);
      if (id === 'eraser' || id === 'blender') { const base = {...defaults('marker'), color: '#5e7892'}; for (let i = 0; i < 4; i++) { const s = {tool: 'marker', color: base.color, opacity: .9, points: [], stride: 3}; for (let x = 10; x <= 120; x += 2) s.points.push(x, 8 + i * 5.5, 3.4); drawStroke(ic, s); } }
      drawStroke(ic, wave(id));
      c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(ink, 0, 0);
    }
    sample();
    const acts = el('div', null, 'nb-actions');
    acts.append(button('Reset ' + d.label + ' settings', () => { Object.assign(settings[id], defaults(id), {color: set.color}); saveTools(); renderControls(); tunePanel(); }, {text: 'Reset to default', cls: 'nb-btn'}));
    p.append(acts);
  }

  // ---- keyboard: undo and redo
  const onKey = ev => {
    if (!element.isConnected || ev.target.closest?.('input,textarea,select,[contenteditable=true]')) return;
    if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'z') { ev.preventDefault(); ev.shiftKey ? redoStep() : undo(); }
    else if ((ev.key === 'Delete' || ev.key === 'Backspace') && sel) { ev.preventDefault(); applyToSelection(() => null); }
  };
  document.addEventListener('keydown', onKey);

  setTool(tool); setFinger(finger);

  // ---- load the pages
  const ready = (async () => {
    if (givenPages) for (const page of givenPages) { await decodeImages(page); entries.push(makeView({page, asset: null, dirty: false})); }
    for (const node of (doc?.content || []).filter(n => n.type === 'figure')) {
      const asset = byId.get(node.attrs.assetId);
      let page = asset ? await readNotebookPage(asset.blob) : null, locked = false;
      if (!page) {
        // A page without a readable ink record (damaged, or saved by a newer version) is shown as its picture and
        // kept exactly as it is: it can be viewed, moved or deleted, but not written on, so it is never re-saved.
        page = newPage({...defaultStyle('blank')}); locked = true;
        if (asset?.blob) try { page.baseImage = await createImageBitmap(asset.blob); page.mm = [148, Math.round(148 * page.baseImage.height / page.baseImage.width * 100) / 100]; } catch {}
      }
      if (!asset) continue;
      await decodeImages(page);
      entries.push(makeView({page, asset, dirty: false, locked}));
    }
    if (!entries.length) entries.push(makeView({page: newPage(styles.current), asset: null, dirty: true}));
    rebuild(); refreshHistory();
    if (pdf?.itemId) openPdf(pdf);
  })().catch(onError);

  return {
    // Reading also brings the device draft up to date, so a read never leaves the autosave behind.
    async read() { await ready; clearTimeout(timer); return queue(async () => { const r = await flushPages(); if (!destroyed) onChange?.(r.document, r.assets); return r; }); }, // full quality
    focus() { entries[current]?.view.wrap.focus?.(); },
    closePanels() { return closePanels() || clearSelection(); },
    setEditable(v) { editable = !!v; },
    draw() {}, insertImage() {}, insertLink() {}, insertTable() {},
    pages: () => entries.map(e => e.page),
    ready: () => ready,
    changed: () => history.length > 0,
    reference: () => ref ? {itemId: ref.itemId, name: ref.name, page: Number(refPageNo.value) || 1} : null,
    state: () => ({tool, zoom, ruler: ruler && {kind: ruler.kind || 'ruler', cx: ruler.cx, cy: ruler.cy, angle: ruler.angle, h: ruler.h, page: entries.indexOf(ruler.entry)}, selected: sel ? sel.strokes.size : 0, selectedPictures: sel ? sel.images.size : 0, settings}),
    setRuler(r) { ruler = {kind: 'ruler', ...ruler, ...r, entry: entries[r.page ?? current], len: ruler?.len ?? 150, h: 14}; rulerBtn.setAttribute('aria-pressed', 'true'); drawOverlays(); },
    destroy() {
      destroyed = true; unMarks?.(); studio?.classList.remove('nb-studio');
      if (subject && subjectHome?.[0]?.isConnected) { subjectHome[0].insertBefore(subject, subjectHome[1]?.parentNode === subjectHome[0] ? subjectHome[1] : null); heading?.classList.remove('nb-titled'); } clearTimeout(timer); closePanels(); resize.disconnect(); bar.remove(); closePdf(); host?.classList.remove('nb-host'); element.classList.remove('nb-element');
      scroller.removeEventListener('scroll', onScroll); document.removeEventListener('keydown', onKey); document.removeEventListener('visibilitychange', onHide); removeEventListener('pagehide', onHide);
      for (const e of entries) for (const c of canvasesOf(e)) c.width = c.height = 0;
      element.replaceChildren(); toolbar.replaceChildren();
    },
  };
}

// ---- Sketches made before the Journal --------------------------------------------------------
// A sketchbook page (strokes in pixels at its own resolution, layers, pictures on layers, paper guides) becomes a
// Journal page in millimetres with the same layers, so it opens with every stroke still editable.
function fitScale([w, h]) {
  let f = Math.min(1, 600 / Math.max(w, h));
  if (Math.min(w, h) * f < 20) f = Math.min(600 / Math.max(w, h), 20 / Math.min(w, h));
  return f;
}
const OLD_TOOLS = {Pen: 'pen', Pencil: 'pencil', Marker: 'marker', Highlighter: 'highlighter', 'Straight line': 'line', Eraser: 'erase'};
const OLD_ALPHA = {Highlighter: .22, Pencil: .7};
const OLD_GUIDES = {Ruled: ['ruled', {Narrow: 6, Medium: 7.1, Wide: 8.7}], Grid: ['grid', {Narrow: 4, Medium: 5, Wide: 7}], Dots: ['dots', {Narrow: 4, Medium: 5, Wide: 7}]};
export function fromSketch(old) {
  const given = Array.isArray(old?.mm) && old.mm.length === 2 && old.mm.every(v => Number.isFinite(+v) && v > 0) ? old.mm.map(Number) : [148, 210];
  // The resolution the strokes were recorded at; older sketches without it used the sketchbook's own rule.
  const dpi = Number.isFinite(old.dpi) && old.dpi > 0 ? old.dpi : Math.min(6, 3072 / Math.max(...given)) * 25.4;
  // Pages are kept between 20 and 600 mm on each side, so very large or tiny papers are scaled as a whole.
  const fit = fitScale(given), mm = given.map(v => Math.round(v * fit * 100) / 100), k = dpi / 25.4 / fit;
  const guide = old.guidePrint === false ? null : OLD_GUIDES[old.guide];
  const style = cleanStyle({template: guide ? guide[0] : 'blank', spacing: guide ? guide[1][old.guideSpacing] || guide[1].Medium : undefined, size: Object.hasOwn(SIZES, old.size) ? old.size : 'A5', landscape: mm[0] > mm[1]});
  const layers = cleanLayers((old.layers || [{id: 0, name: 'Layer 1'}]).map(l => ({id: l.id, name: l.name, visible: l.visible, opacity: l.opacity, blend: l.blend === 'source-over' ? 'normal' : l.blend})));
  const images = [];
  // A photo drawn on sat under every layer, out of reach of the eraser: it gets a layer of its own at the bottom.
  if (typeof old.basePNG === 'string' && old.basePNG.startsWith('data:image/')) {
    const id = Math.max(-1, ...layers.map(l => l.id)) + 1;
    layers.unshift(newLayer(id, 'Photo')); images.push({layer: id, x: 0, y: 0, w: mm[0], h: mm[1], src: old.basePNG});
  }
  for (const l of old.layers || []) if (typeof l.raster === 'string' && l.raster.startsWith('data:image/')) images.push({layer: l.id, x: 0, y: 0, w: mm[0], h: mm[1], src: l.raster});
  const strokes = [];
  for (const s of old.strokes || []) {
    const tool = OLD_TOOLS[s.tool] || 'pen', pts = s.points || [];
    if (!pts.length) continue;
    const stride = tool === 'pencil' ? 4 : 3, points = [];
    for (const p of pts) { points.push(Math.round(p.x / k * 100) / 100, Math.round(p.y / k * 100) / 100, Math.max(.04, Math.round(p.width / k * 100) / 100)); if (stride === 4) points.push(1); }
    strokes.push({tool, color: isColor(s.color) ? s.color : '#202426', opacity: Number.isFinite(s.opacity) ? s.opacity : OLD_ALPHA[s.tool] ?? 1, points, ...(stride === 4 ? {stride, grain: .5} : {}), ...(s.layer ? {layer: s.layer} : {})});
  }
  return {version: 1, kind: 'keepit-notebook-page', mm, style, date: todayISO(), layers, images, strokes, reference: old.reference?.itemId ? {...old.reference} : null};
}

// ---- A drawing inside a typed note: the Journal's tools on one page, in a window over the note --------
// Done puts the page into the note as a picture (with its ink, layers and paper inside, so it opens again here).
export async function journalDrawing({page = null, base = null, pdf = null, commit}) {
  // The page is ready before the window opens, so its buttons always have an editor behind them.
  let start = page;
  if (!start) {
    start = newPage({...defaultStyle('blank'), landscape: true});
    // A plain picture being drawn on becomes the lowest layer's picture, sized to its proportions, so it is kept.
    if (base) try {
      const bmp = await createImageBitmap(base), ratio = bmp.height / bmp.width; bmp.close?.();
      const src = await new Promise((ok, fail) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = fail; r.readAsDataURL(base); });
      const given = [start.mm[0], start.mm[0] * ratio], f = fitScale(given), mm = given.map(v => Math.round(v * f * 100) / 100);
      start.mm = mm; start.style.landscape = mm[0] > mm[1]; start.images.push({layer: 0, x: 0, y: 0, w: mm[0], h: mm[1], src});
      await decodeImages(start);
    } catch {}
  }
  const dialog = el('dialog', null, 'nb-draw'); dialog.setAttribute('aria-label', 'Note drawing');
  dialog.style.cssText = 'inset:0;width:100vw;height:100dvh;max-width:none;max-height:none;margin:0;padding:0 env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px);box-sizing:border-box;border:0;display:flex;flex-direction:column;background:var(--surface,#fff)';
  const head = el('div'); head.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;padding:max(6px,env(safe-area-inset-top)) 10px 6px;border-bottom:1px solid #84979f38';
  const title = el('strong', page ? 'Edit drawing' : 'Drawing'); title.style.flex = '1';
  const status = el('span'); status.setAttribute('role', 'status'); status.style.cssText = 'order:9;flex-basis:100%;font-size:13px;color:#5b6b73';
  const cancel = button('Cancel', () => close(false), {text: 'Cancel'}), done = button(page ? 'Save drawing' : 'Insert drawing', () => finish());
  done.classList.add('primary');
  const toolbar = el('div', null, 'note-toolbar'); toolbar.style.cssText = 'padding:4px 8px;border-bottom:1px solid #84979f38';
  const canvas = el('div', null, 'note-canvas'); canvas.style.cssText = 'flex:1;min-height:0;display:flex;flex-direction:column;overflow:hidden';
  const area = el('div', null, 'note-editor'); canvas.append(area);
  head.append(title, cancel, done, status); dialog.append(head, toolbar, canvas);
  document.body.append(dialog); dialog.showModal();
  const editor = mountNotebook({element: area, toolbar, pages: [start], single: true, pdf: pdf || start.reference || null, onError: e => { status.textContent = e.message; }});
  dialog.addEventListener('cancel', ev => { ev.preventDefault(); if (!editor.closePanels()) close(false); });
  let busy = false;
  async function finish() {
    if (busy) return; busy = true; done.disabled = true; status.textContent = 'Saving…';
    try {
      await editor.ready();
      const p = editor.pages()[0], canvas = renderLayers(p, exportDpi() / 25.4, {base: p.baseImage});
      const png = await new Promise((ok, fail) => canvas.toBlob(b => b ? ok(b) : fail(Error('Could not save the drawing: the device is low on memory.')), 'image/png'));
      canvas.width = canvas.height = 0;
      const file = new File([await packNotebookPage(png, p)], 'KeepIt drawing.png', {type: 'image/png'});
      await commit(file, {reference: editor.reference()});
      close(true);
    } catch (err) { status.textContent = err?.message || 'Could not save the drawing.'; done.disabled = false; busy = false; }
  }
  function close(inserted) {
    if (!inserted && editor.changed() && !confirm('Discard the changes to this drawing?')) return;
    editor.destroy(); dialog.close(inserted ? 'inserted' : ''); dialog.remove();
  }
  return dialog;
}
