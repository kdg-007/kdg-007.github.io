/* ThinkIt Timeline: events on a time line you can set to even spacing, to scale, or compressed.
   Pages: an overview of everything plus one page per era, side by side. Words float above and below
   the line (the same layout engine as TravelIt's day spread) and print one A3 landscape sheet per era.
   The page model lives in the ThinkIt project (page.timelineData) and is edited here through the host. */
import {placeSpread, leaderPaths, lightItem} from '/partners/design/spread-layout.js?v=1';
import {parseWhen, describeWhen, timeScale, byWhen, whenText} from './timeline-dates.js?v=tl-6';

const CHANNEL = 'thinkit-timeline-v1', MAX = 8 * 1024 * 1024;
const PALETTE = ['#2f5fb3', '#2e8a5b', '#c0661c', '#7a4fb0', '#c2413b', '#13838a', '#8a6d1d', '#566573'];
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const uid = () => (crypto.randomUUID?.() || Math.random().toString(36).slice(2) + Date.now().toString(36));
// Limits are generous and only ever raised: a saved timeline must never lose words when a later version opens it.
// When an import goes past one, it says so rather than cutting quietly.
const L = {events: 3000, bullets: 40, bullet: 1000, text: 20000, title: 500, when: 120, note: 2000, eras: 200, categories: 100, sources: 300, source: 2000, why: 8000, recall: 4000, notes: 8000};
const clip = (v, n) => { const t = String(v ?? '');if (t.length > n) clip.cut++;return t.slice(0, n); };clip.cut = 0;

let model = blank(), pageId = null, session = null, ready = false, sendTimer = null, layoutTimer = null;
const ui = {page: 'all', dock: null};

function blank() {
  return {format: 'thinkit-timeline', version: 1, title: '', subtitle: '', series: '', footer: '', scale: 'even', squeeze: 3,
    categories: [['Laws / codes', 0], ['Institutions', 1], ['Practice', 2], ['Education', 3], ['Public health', 4], ['Modernization', 5]].map(([name, i]) => ({id: uid(), name, color: PALETTE[i]})),
    sources: [], eras: [], events: []};
}
/** Accepts what was saved, drops anything unexpected, and keeps sizes sensible. */
export function normalize(input) {
  const m = input && input.format === 'thinkit-timeline' && input.version === 1 ? input : blank();
  const color = c => /^#[0-9a-f]{6}$/i.test(c) ? c : PALETTE[0];
  const out = {format: 'thinkit-timeline', version: 1, title: clip(m.title, L.title), subtitle: clip(m.subtitle, 1000), series: clip(m.series, L.title), footer: clip(m.footer, 300),
    scale: ['even', 'true', 'compressed'].includes(m.scale) ? m.scale : 'even', squeeze: Math.min(8, Math.max(1.5, +m.squeeze || 3)),
    categories: (Array.isArray(m.categories) ? m.categories : []).slice(0, L.categories).map(c => ({id: clip(c.id || uid(), 64), name: clip(c.name, 120), color: color(c.color)})),
    sources: (Array.isArray(m.sources) ? m.sources : []).slice(0, L.sources).map(s => ({key: clip(s.key, 24), text: clip(s.text, L.source)})),
    eras: (Array.isArray(m.eras) ? m.eras : []).slice(0, L.eras).map(e => ({id: clip(e.id || uid(), 64), title: clip(e.title, L.title), subtitle: clip(e.subtitle, 1000), from: clip(e.from, 80), to: clip(e.to, 80),
      range: clip(e.range, L.when), why: clip(e.why, L.why), recall: clip(e.recall, L.recall), notes: clip(e.notes, L.notes)})),
    events: (Array.isArray(m.events) ? m.events : []).slice(0, L.events).map((e, i) => ({id: clip(e.id || uid(), 64), when: clip(e.when, L.when), note: clip(e.note, L.note), title: clip(e.title, L.title), text: clip(e.text, 3000),
      bullets: (Array.isArray(e.bullets) ? e.bullets : []).slice(0, L.bullets).map(b => clip(b, L.bullet)), category: clip(e.category, 64), sources: clip(e.sources, 40), era: clip(e.era, 64), order: Number.isFinite(+e.order) ? +e.order : i}))};
  if (!out.categories.length) out.categories = blank().categories;
  return out;
}

/* ---------- Pages: everything, then one per era ---------- */
const cat = id => model.categories.find(c => c.id === id) || model.categories[0];
const withWhen = e => ({...e, when: parseWhen(e.when), whenText: e.when});
function eraOf(e, eras) {
  if (e.era && eras.some(x => x.id === e.era)) return e.era;
  for (const era of eras) { const a = parseWhen(era.from), b = parseWhen(era.to);
    if (a.ok && e.when.ok && e.when.start >= a.start - 1e-6 && (!b.ok || e.when.start < b.end - 1e-6)) return era.id; }
  return null;
}
function pages() {
  const all = model.events.map(withWhen).sort(byWhen), out = [];
  const span = spanOf;
  out.push({id: 'all', title: model.title || 'Timeline', subtitle: model.subtitle, range: span(all), events: all, overview: true});
  for (const era of model.eras) { const ev = all.filter(e => eraOf(e, model.eras) === era.id);
    out.push({id: era.id, era, title: era.title || 'Era', subtitle: era.subtitle, range: era.range || span(ev), events: ev}); }
  return out;
}

/* ---------- Long pages: split into parts that fit, in date order ---------- */
// Each event's size at full scale is measured once (cached by its content), then a page whose events
// need more room than its stage offers becomes "1 of 3", "2 of 3"… On the All page with eras, the
// overview shows the eras themselves (tap one to open it) and the events with their notes stay on the era pages.
const sizes = new Map();
function measure(events) {
  const key = e => JSON.stringify([e.id, e.title, e.text, e.bullets, e.whenText, e.sources]), todo = events.filter(e => !sizes.has(key(e)));
  if (todo.length) {
    const box = document.createElement('div');box.className = 'stage';box.style.cssText = 'position:absolute;left:-99999px;top:0;width:4000px;visibility:hidden;--s:1';
    box.innerHTML = todo.map(unitHtml).join('');$('#spreads').append(box);
    [...box.children].forEach((u, i) => sizes.set(key(todo[i]), [u.offsetWidth, u.offsetHeight]));box.remove();
    if (sizes.size > 4000) sizes.clear();
  }
  return events.map(e => sizes.get(key(e)) || [250, 120]);
}
/* "Fit" spacing (the Even button): events keep their order but sit as close as their words allow, on two
   tiers above and below the line; the line's spacing is not uniform. Spare room is shared out evenly. */
const FIT = {gap: 16, step: 24, mark: 14};
function packRow(sizes) {
  const right = [-Infinity, -Infinity], out = [];let prev = -Infinity;
  for (const [w, h] of sizes) { const side = right[0] <= right[1] ? 0 : 1;
    const left = Math.max(right[side] + FIT.gap, prev + FIT.step - FIT.mark, 0);
    right[side] = left + w;prev = left + FIT.mark;out.push({side, left, w, h, x: left + FIT.mark}); }
  return {out, width: Math.max(0, ...right.filter(Number.isFinite))};
}
function splitFit(p, W, s) {
  const sizes = measure(p.events).map(([w, h]) => [w * s, h * s]), room = W - 42, parts = [];let start = 0;
  for (let i = 1; i <= p.events.length; i++) {
    if (i === p.events.length || packRow(sizes.slice(start, i + 1)).width > room) { parts.push(p.events.slice(start, i));start = i; }
  }
  return parts;
}
function splitPage(p, {W, H, scale = 1, fill = 0.5}) {
  if (model.scale === 'even' && !p.erasView) {
    const parts = p.events.length > 1 ? splitFit(p, W, scale) : [p.events];
    return parts.length <= 1 ? [p] : parts.map((events, i) => ({...p, id: i ? `${p.id}~${i + 1}` : p.id, base: p.id, part: i + 1, parts: parts.length, events, range: spanOf(events) || p.range}));
  }
  if (p.events.length < 4) return [p];
  const area = measure(p.events).map(([w, h]) => (w + 14) * (h + 14) * scale * scale), total = area.reduce((a, b) => a + b, 0);
  const room = W * Math.max(200, H - 50) * fill, k = Math.min(Math.ceil(total / room), Math.ceil(p.events.length / 2));
  if (k <= 1) return [p];
  const parts = [], target = total / k;let chunk = [], acc = 0;
  p.events.forEach((e, i) => { chunk.push(e);acc += area[i];
    const left = p.events.length - i - 1, still = k - parts.length - 1;
    if (still > 0 && left >= still && (acc >= target || left === still)) { parts.push(chunk);chunk = [];acc = 0; } });
  if (chunk.length) parts.push(chunk);
  return parts.map((events, i) => ({...p, id: i ? `${p.id}~${i + 1}` : p.id, base: p.id, part: i + 1, parts: parts.length, events, range: spanOf(events) || p.range}));
}
function spanOf(list) { const ok = list.filter(e => e.when.ok); if (!ok.length) return '';
  const a = ok[0].whenText.replace(/\*$/, ''), b = ok.at(-1).whenText.replace(/\*$/, '');return a === b ? a : `${a} – ${b}`; }
/** The All page when it is too long to read whole and eras exist: one entry per era. */
function eraOverview(p) {
  const events = model.eras.map(era => { const ev = p.events.filter(e => eraOf(e, model.eras) === era.id), ok = ev.filter(e => e.when.ok);if (!ev.length) return null;
    const start = Math.min(...ok.map(e => e.when.start)), end = Math.max(...ok.map(e => e.when.end));
    return {id: 'era:' + era.id, eraLink: era.id, title: era.title, text: era.subtitle || '', bullets: [`${ev.length} milestone${ev.length === 1 ? '' : 's'} · tap to open`], sources: '', category: '',
      when: {ok: ok.length > 0, start, end, label: era.range || spanOf(ev), approx: false, uncertain: false}, whenText: era.range || spanOf(ev), order: 0}; }).filter(Boolean);
  return {...p, events, erasView: true};
}
// How tightly each page is packed starts hopeful and loosens only for pages that turned out too tall.
const FILLS = [0.85, 0.7, 0.58, 0.48, 0.4, 0.32], packing = new Map();
function shownPages(geom) {
  return pages().flatMap(p => { const g = {...geom, fill: FILLS[packing.get(p.id) || 0]};
    // With eras, a long master timeline shows the eras; a short one keeps all its events on one page.
    if (p.overview && model.eras.length > 1) return p.events.length > 24 && splitPage(p, g).length > 1 ? [eraOverview(p)] : [p];
    return splitPage(p, g); });
}
const screenGeom = () => ({W: Math.max(320, $('#spreads').clientWidth - 36), H: Math.max(360, innerHeight - 48 - 150), scale: model.scale === 'even' ? 0.94 : 1});
let shown = [];
const baseOf = id => String(id).split('~')[0];

/* ---------- Drawing a page ---------- */
const scaleNote = () => ({even: 'In order · spaced to fit the notes, not to scale', true: 'To scale', compressed: 'To scale · ⫽ marks shortened gaps'}[model.scale]);
function spreadHtml(p, {print = false, index = 0, total = 1, from = 0, to = 0, count = 0} = {}) {
  const used = new Set(p.erasView ? [] : p.events.map(e => cat(e.category)?.id)), cats = model.categories.filter(c => used.has(c.id));
  const keys = new Set(p.events.flatMap(e => (e.sources || '').split(/[\/,;\s]+/).filter(Boolean)));
  const srcs = model.sources.filter(s => keys.has(s.key));
  const notes = [p.era?.notes, ...p.events.filter(e => e.when.uncertain && e.note).map(e => `${e.whenText.replace(/\*$/, '')}*: ${e.note}`)].filter(Boolean);
  const foot = p.era && (!p.parts || p.part === p.parts) && (p.era.why || p.era.recall || notes.length || srcs.length);
  return `<section class="spread${print ? ' sheet' : ''}" data-page="${esc(p.id)}">
   <header class="sh"><div class="sh-main">${model.series ? `<span class="series">${esc(model.series)}</span>` : ''}<h1>${esc(p.title)}${p.part > 1 ? ' <span class="cont">continued</span>' : ''}</h1>${p.subtitle ? `<p class="sub">${esc(p.subtitle)}</p>` : ''}</div>
    <div class="sh-side">${print && total > 1 ? `<span class="series">${String(index + 1).padStart(2, '0')} of ${String(total).padStart(2, '0')}</span>` : !print && p.parts > 1 ? `<span class="series">Part ${p.part} of ${p.parts}</span>` : ''}<b class="range">${esc(p.range)}</b></div></header>
   <div class="legend">${cats.map(c => `<span><i style="background:${c.color}"></i>${esc(c.name)}</span>`).join('')}${p.erasView ? `<span>${p.events.length} eras · tap one to read its milestones and notes</span>` : ''}<span class="grow"></span><span class="scale-note">${scaleNote()}</span></div>
   <div class="stage" data-page="${esc(p.id)}"><svg class="lines" aria-hidden="true"></svg><div class="axis"></div>
    ${p.events.map(unitHtml).join('') || `<p class="empty">${p.overview ? 'No events yet. Tap “Import” to bring in a spreadsheet, or “+ Event” to add one.' : 'No events fall in this era yet. Check its From and To dates in “Eras & key”.'}</p>`}</div>
   ${foot ? `<footer class="ef"><div class="ef-why">${p.era.why ? `<h3>Why this era matters</h3><p>${esc(p.era.why)}</p>` : ''}</div>
     ${p.era.recall ? `<div class="ef-recall"><h3>Remember</h3><p>${esc(p.era.recall)}</p></div>` : ''}
     ${notes.length || srcs.length ? `<div class="ef-notes">${notes.length ? `<h3>Date notes</h3>${notes.map(n => `<p>${esc(n)}</p>`).join('')}` : ''}${srcs.length ? `<h3>Sources</h3><p>${srcs.map(s => `<b>${esc(s.key)}</b> ${esc(s.text)}`).join(' · ')}</p>` : ''}</div>` : ''}</footer>` : ''}
   ${print ? `<div class="pf"><span>${esc(model.footer || model.title)}${model.footer ? '' : ' · A3 landscape'}</span><span>${count ? `${String(from).padStart(2, '0')}–${String(to).padStart(2, '0')} of ${count} events` : ''}</span></div>` : ''}
  </section>`;
}
function unitHtml(e) {
  const c = e.eraLink ? {color: 'var(--ink)'} : cat(e.category), bullets = e.bullets.filter(Boolean);
  const act = e.eraLink ? `data-act="page" data-page="${esc(e.eraLink)}" aria-label="Open ${esc(e.title)}"` : `data-act="edit" data-id="${esc(e.id)}" aria-label="Edit ${esc(e.title || 'event')}"`;
  return `<div class="unit${e.when.ok ? '' : ' undated'}${e.eraLink ? ' era-unit' : ''}" data-id="${esc(e.id)}" style="--c:${c.color}">
   <div class="u-text${(e.text || '').length + bullets.join('').length > 240 ? ' long' : ''}" ${act} role="button" tabindex="0">
    <span class="u-time">${esc(e.when.label || 'No date')}${e.when.uncertain ? '*' : ''}</span>
    <b class="u-title">${esc(e.title || 'Untitled event')}</b>
    ${e.text ? `<div class="u-para">${esc(e.text).split(/\n{2,}/).map(t => `<p>${t.replace(/\n/g, '<br>')}</p>`).join('')}</div>` : ''}
    ${bullets.length ? `<ul class="u-notes">${bullets.map(b => `<li>${esc(b)}</li>`).join('')}</ul>` : ''}
    ${e.sources ? `<span class="u-src">${esc(e.sources)}</span>` : ''}
   </div></div>`;
}
/** Lays out one page's stage: the scale, the line with its markers and the floating events. */
function layoutStage(stage, p, height) {
  const W = stage.clientWidth;if (!W) return null;
  stage._events = p.events;stage._sc = null;
  const H = height || Math.max(360, Math.floor(innerHeight - stage.getBoundingClientRect().top - (stage.parentElement.querySelector('.ef')?.offsetHeight || 0) - 18));
  if (!height) stage.style.height = H + 'px';
  stage.style.minHeight = '';
  if (model.scale === 'even' && !p.erasView) { const fit = layoutFit(stage, p, W, H, !!height);if (fit) return fit; }
  const pad = 16, band = 50, units = [...stage.querySelectorAll('.unit')], byId = new Map(p.events.map(e => [e.id, e]));
  const sc = timeScale(p.events, model.scale, pad + 12, W - pad - 22, model.squeeze);stage._sc = sc;
  const anchor = u => { const e = byId.get(u.dataset.id); return e?.when.ok ? sc.x(e) : pad + 12; };
  const plan = placeSpread({W, H, units, anchor, pad, band, gap: 14,
    // Notes always stay. Busy pages shrink a little, then the page grows taller and scrolls rather than hiding anything.
    steps: [...(height ? [[1.7, 'full'], [1.55, 'full'], [1.4, 'full'], [1.28, 'full']] : []), [1.15, 'full'], [1.05, 'full'], [1, 'full'], [0.93, 'full'], [0.88, 'full'], ...(height ? [[0.82, 'full'], [0.76, 'full']] : [])],
    apply: (s, mode) => { stage.style.setProperty('--s', s);stage.dataset.detail = mode; }});
  if (plan.HH > H) stage.style.minHeight = plan.HH + 'px';
  const axis = stage.querySelector('.axis');axis.style.top = (plan.mid - band / 2) + 'px';
  let html = `<div class="ax-line"></div><i class="ax-arrow"></i>`;
  if (p.overview && !p.erasView && model.eras.length && model.scale !== 'even') for (const era of model.eras) {
    const ev = p.events.filter(e => eraOf(e, model.eras) === era.id && e.when.ok);if (!ev.length) continue;
    const a = Math.min(...ev.map(sc.x)) - 10, b = Math.max(...ev.map(e => sc.xEnd(e))) + 10;
    html += `<span class="ax-era" style="left:${a}px;width:${Math.max(30, b - a)}px">${esc(era.title)}</span>`;
  }
  for (const k of sc.ticks) html += `<span class="ax-tick" style="left:${k.x}px">${esc(k.label)}</span>`;
  for (const x of sc.breaks) html += `<span class="ax-break" style="left:${x}px" title="Shortened gap">⫽</span>`;
  for (const e of p.events) { if (!e.when.ok) continue; const x = sc.x(e), x2 = sc.xEnd(e), c = cat(e.category).color;
    if (x2 - x > 8) html += `<i class="ax-range" data-id="${esc(e.id)}" style="left:${x}px;width:${x2 - x}px;background:${c}"></i>`;
    html += `<button tabindex="-1" class="ax-mark${e.when.uncertain || e.when.approx ? ' soft' : ''}" data-act="light" data-id="${esc(e.id)}" style="left:${x}px;--c:${c}" aria-label="${esc(e.eraLink ? `${e.title} era` : e.title)}"></button>`; }
  axis.innerHTML = html;
  const svg = stage.querySelector('.lines');svg.setAttribute('viewBox', `0 0 ${W} ${plan.HH}`);
  svg.innerHTML = leaderPaths(plan, {textWidth: u => u.querySelector('.u-text').offsetWidth, dot: 0});
  return plan;
}

function layoutFit(stage, p, W, H, print) {
  const pad = 14, band = 44, gap = 10, units = [...stage.querySelectorAll(".unit")], room = W - 2 * pad - 10;
  let best = null, wide = null;  // the largest size that fits across and down; else the smallest that fits across (the page then scrolls)
  for (const s of print ? [1.4, 1.3, 1.2, 1.1, 1.02, 0.95, 0.88, 0.82, 0.76] : [1.08, 1, 0.94, 0.88]) {
    stage.style.setProperty('--s', s);for (const u of units) { u.style.left = '0px';u.style.top = '0px'; }
    const pk = packRow(units.map(u => [u.offsetWidth, u.offsetHeight]));
    const up = Math.max(0, ...pk.out.filter(o => !o.side).map(o => o.h)), dn = Math.max(0, ...pk.out.filter(o => o.side).map(o => o.h));
    best = {s, pk, up, dn, need: 2 * pad + up + dn + band + 2 * gap};
    if (pk.width <= room) { wide = best;if (best.need <= H) break; }
  }
  if (wide && best !== wide) best = wide;
  // Too many for two tiers across this page (an All page kept whole): stack them as the other scales do.
  if (best.pk.width > room) return null;
  stage.style.setProperty('--s', best.s);stage.dataset.detail = 'full';
  const n = units.length, extra = Math.max(0, room - best.pk.width), shift = i => n > 1 ? extra * i / (n - 1) : extra / 2;
  const HH = Math.max(H, best.need), axisTop = (HH - best.need) / 2 + pad + best.up + gap, mid = axisTop + band / 2;
  const out = units.map((u, i) => { const o = best.pk.out[i], x = pad + o.left + shift(i), top = o.side ? axisTop + band + gap : axisTop - gap - o.h;
    u.style.left = x + 'px';u.style.top = top + 'px';u.dataset.side = o.side ? 'below' : 'above';
    return {u, w: o.w, h: o.h, side: o.side, x, top, a: x + FIT.mark}; });
  if (HH > H) stage.style.minHeight = HH + 'px';
  const axis = stage.querySelector('.axis');axis.style.top = axisTop + 'px';
  const byId = new Map(p.events.map(e => [e.id, e]));
  axis.innerHTML = `<div class="ax-line"></div><i class="ax-arrow"></i>` + out.map(o => { const e = byId.get(o.u.dataset.id), c = cat(e?.category).color;
    return `<button tabindex="-1" class="ax-mark${e?.when.uncertain || e?.when.approx ? ' soft' : ''}" data-act="light" data-id="${esc(o.u.dataset.id)}" style="left:${o.a}px;--c:${c}" aria-label="${esc(e?.title || '')}"></button>`; }).join('');
  const svg = stage.querySelector('.lines');svg.setAttribute('viewBox', `0 0 ${W} ${HH}`);
  svg.innerHTML = leaderPaths({mid, band, out}, {textWidth: u => u.querySelector('.u-text').offsetWidth, dot: 0});
  return {HH, mid, band, out, sc: best.s};
}

/* ---------- Screen ---------- */
function renderBar() {
  const list = pages();
  $('#pageSel').innerHTML = list.map(p => `<option value="${esc(p.id)}">${esc(p.overview ? (list.length > 1 ? 'All' : model.title || 'Timeline') : p.title)}</option>`).join('');
  markPage();
  for (const b of document.querySelectorAll('[data-act=scale]')) b.setAttribute('aria-pressed', String(b.dataset.v === model.scale));
  $('#squeezeBox').hidden = model.scale !== 'compressed';$('#squeeze').value = model.squeeze;
}
function render() {
  const list = shown = shownPages(screenGeom());if (!list.some(p => p.id === ui.page)) ui.page = list.some(p => p.id === baseOf(ui.page)) ? baseOf(ui.page) : 'all';
  renderBar();
  $('#spreads').innerHTML = list.map(p => spreadHtml(p)).join('');
  const tight = layoutAll();
  if (tight.length && (render.depth || 0) < 5) { for (const id of tight) packing.set(id, (packing.get(id) || 0) + 1);
    render.depth = (render.depth || 0) + 1;try { return render(); } finally { render.depth--; } }
  showPage(ui.page, false);
  renderDock();
}
function layoutAll() {
  const list = shown, tight = new Set();
  for (const stage of document.querySelectorAll('#spreads .stage')) { const p = list.find(x => x.id === stage.dataset.page), plan = layoutStage(stage, p);
    const id = baseOf(p.id);
    if (plan && !p.overview && model.scale !== 'even' && p.events.length >= 4 && plan.HH > parseFloat(stage.style.height) + 24 && (packing.get(id) || 0) < FILLS.length - 1) tight.add(id); }
  return [...tight];
}
function relayout() { clearTimeout(layoutTimer);layoutTimer = setTimeout(() => { const keep = $('#spreads').scrollLeft;render();$('#spreads').scrollLeft = keep; }, 120); }
/** The pager shows which page (All or an era) is open and, for a long era, which part of it. */
function markPage() {
  const sel = $('#pageSel');if (sel.value !== baseOf(ui.page)) sel.value = baseOf(ui.page);
  const p = shown.find(x => x.id === ui.page), i = shown.indexOf(p);
  $('#partOf').textContent = p?.parts > 1 ? `${p.part}/${p.parts}` : '';
  document.querySelector('[data-act=prev]').disabled = i <= 0;document.querySelector('[data-act=next]').disabled = i < 0 || i >= shown.length - 1;
}
function showPage(id, smooth) {
  const box = $('#spreads'), n = box.querySelector(`.spread[data-page="${CSS.escape(id)}"]`);if (!n) return;
  // Glide to a neighbouring page; jump straight to a far one.
  const far = Math.abs(n.offsetLeft - box.offsetLeft - box.scrollLeft) > box.clientWidth * 1.5;
  box.scrollTo({left: n.offsetLeft - box.offsetLeft, behavior: smooth && !far ? 'smooth' : 'auto'});ui.page = id;markPage();
}
// After a swipe, settle on the nearest whole page (never half of two).
$('#spreads').addEventListener('scroll', () => { clearTimeout(showPage.t);showPage.t = setTimeout(() => {
  const box = $('#spreads'), i = Math.round(box.scrollLeft / box.clientWidth), n = box.querySelectorAll('.spread')[i];if (!n) return;
  ui.page = n.dataset.page;markPage();
  if (Math.abs(n.offsetLeft - box.offsetLeft - box.scrollLeft) > 2) box.scrollTo({left: n.offsetLeft - box.offsetLeft, behavior: 'smooth'}); }, 140); }, {passive: true});
$('#pageSel').addEventListener('change', ev => showPage(ev.target.value, true));

/* ---------- Editing beside the page (a docked panel, not a dialog) ---------- */
const opts = (list, value) => list.map(([v, t]) => `<option value="${esc(v)}"${v === value ? ' selected' : ''}>${esc(t)}</option>`).join('');
function renderDock() {
  const dock = $('#dock'), d = ui.dock;document.body.classList.toggle('dock-open', !!d);dock.hidden = !d;if (!d) { dock.innerHTML = ''; return; }
  const key = JSON.stringify({...d, open: undefined});
  if (dock.dataset.key === key && dock.contains(document.activeElement)) return; // keep typing undisturbed
  dock.dataset.key = key;
  if (d.kind === 'event') { const e = model.events.find(x => x.id === d.id);if (!e) { ui.dock = null;return renderDock(); }
    dock.innerHTML = `<form class="dk" data-kind="event" data-id="${esc(e.id)}"><header><b>Event</b><button type="button" data-act="close">Done</button></header>
     <label>When<input name="when" value="${esc(e.when)}" placeholder="18 Jun 1955 · 1913–1921 · 17th century · Early 1900s*" autocomplete="off"></label><small class="hint" id="whenHint">${esc(describeWhen(parseWhen(e.when)))}</small>
     <label>Title<input name="title" value="${esc(e.title)}" placeholder="What happened"></label>
     <label>Notes <small>(free text, shown in full)</small><textarea name="text" rows="5" placeholder="What happened, why it matters, who was involved">${esc(e.text || '')}</textarea></label>
     <label>Points <small>(one per line)</small><textarea name="bullets" rows="4">${esc(e.bullets.join('\n'))}</textarea></label>
     <div class="two"><label>Category<select name="category">${opts(model.categories.map(c => [c.id, c.name]), e.category || model.categories[0].id)}</select></label>
      <label>Sources<input name="sources" value="${esc(e.sources)}" placeholder="N/H"></label></div>
     <label>Era<select name="era"><option value="">By its date</option>${opts(model.eras.map(x => [x.id, x.title || 'Era']), e.era)}</select></label>
     <label>Date note <small>(why it is uncertain; end the date with * to show it)</small><textarea name="note" rows="2">${esc(e.note)}</textarea></label>
     <footer><button type="button" class="danger" data-act="delete">Delete</button><button type="button" data-act="duplicate">Duplicate</button></footer></form>`;
  } else if (d.kind === 'settings') {
    dock.innerHTML = `<form class="dk" data-kind="settings"><header><b>Eras &amp; key</b><button type="button" data-act="close">Done</button></header>
     <fieldset><legend>Document</legend><label>Title<input name="title" value="${esc(model.title)}"></label><label>Subtitle<input name="subtitle" value="${esc(model.subtitle)}"></label>
      <label>Series line <small>(small text above the title)</small><input name="series" value="${esc(model.series)}"></label><label>Footer <small>(bottom of printed pages)</small><input name="footer" value="${esc(model.footer)}"></label></fieldset>
     <fieldset><legend>Categories</legend>${model.categories.map((c, i) => `<div class="row" data-cat="${i}"><input type="color" name="cat-color" value="${c.color}" aria-label="Color"><input name="cat-name" value="${esc(c.name)}" aria-label="Category name"><button type="button" class="x" data-act="cat-del" data-i="${i}" aria-label="Remove ${esc(c.name)}">×</button></div>`).join('')}<button type="button" data-act="cat-add">+ Category</button></fieldset>
     <fieldset><legend>Sources</legend>${model.sources.map((s, i) => `<div class="row" data-src="${i}"><input name="src-key" value="${esc(s.key)}" class="key" aria-label="Key" placeholder="N"><input name="src-text" value="${esc(s.text)}" aria-label="Citation" placeholder="Who / where"><button type="button" class="x" data-act="src-del" data-i="${i}" aria-label="Remove">×</button></div>`).join('')}<button type="button" data-act="src-add">+ Source</button></fieldset>
     <fieldset><legend>Eras <small>(each becomes its own page)</small></legend>${model.eras.map((x, i) => `<details class="era" data-era="${i}" ${d.open === i ? 'open' : ''}><summary>${esc(x.title || 'New era')} <small>${esc(x.from)}${x.to ? ' – ' + esc(x.to) : ''}</small></summary>
       <label>Title<input name="era-title" value="${esc(x.title)}"></label><label>Subtitle<input name="era-subtitle" value="${esc(x.subtitle)}"></label>
       <div class="two"><label>From<input name="era-from" value="${esc(x.from)}" placeholder="1935"></label><label>To<input name="era-to" value="${esc(x.to)}" placeholder="1954"></label></div>
       <label>Range shown <small>(optional)</small><input name="era-range" value="${esc(x.range)}" placeholder="1935–1954"></label>
       <label>Why this era matters<textarea name="era-why" rows="4">${esc(x.why)}</textarea></label><label>Remember <small>(a short recall box)</small><textarea name="era-recall" rows="2">${esc(x.recall)}</textarea></label>
       <label>Notes<textarea name="era-notes" rows="2">${esc(x.notes)}</textarea></label><button type="button" class="danger" data-act="era-del" data-i="${i}">Remove era</button></details>`).join('')}<button type="button" data-act="era-add">+ Era</button></fieldset></form>`;
  } else if (d.kind === 'paste') {
    dock.innerHTML = `<form class="dk" data-kind="paste"><header><b>Import</b><button type="button" data-act="close">Cancel</button></header>
     <label class="pick">Choose a spreadsheet…<input type="file" id="importFile" accept=".xlsx,.csv,.tsv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" hidden></label>
     <p class="hint">Excel (.xlsx) or CSV. Every sheet is read by its first row: <b>Date · Title</b> (milestones, with Notes, Points, Category, Source, Era), <b>Era · Period</b> (eras) and <b>Key · Reference</b> (sources). Other sheets are skipped.</p>
     <div id="importPlan"></div>
     <h4 class="or">Or paste rows</h4>
     <p class="hint">Copy rows from a spreadsheet or type one event per line. Columns: <b>Date · Title · Points · Category · Source</b>. Separate points with “;”. With a first row naming the columns you can add <b>Notes</b> (free text) and <b>Era</b> (eras are created by name). You can also paste a list of eras (<b>Era · Period · Scope</b>) or a source key (<b>Key · Reference · URL</b>).</p>
     <textarea name="table" rows="12" placeholder="1902&#9;Plumbing trade recognized&#9;Government recognizes the trade; Manila is the model&#9;Institutions&#9;N"></textarea>
     <p class="hint" id="pasteHint"></p><footer><button type="button" class="primary" data-act="paste-add">Add</button></footer></form>`;
    renderImportPlan();
  }
}
function setEvent(id, patch) { const e = model.events.find(x => x.id === id);if (!e) return;Object.assign(e, patch);changed(); }
function changed(rerender = true) { save();if (rerender) relayout(); }

document.addEventListener('input', ev => {
  const f = ev.target.closest('form.dk');if (!f) return;const n = ev.target.name, v = ev.target.value;
  if (f.dataset.kind === 'event') {
    if (n === 'when') $('#whenHint').textContent = describeWhen(parseWhen(v));
    if (n === 'bullets') setEvent(f.dataset.id, {bullets: v.split('\n').map(s => s.replace(/^\s*[•\-–*]\s*/, '').trimEnd()).slice(0, L.bullets)});
    else if (['when', 'title', 'text', 'sources', 'note', 'category', 'era'].includes(n)) setEvent(f.dataset.id, {[n]: v});
  } else if (f.dataset.kind === 'settings') {
    const row = ev.target.closest('[data-cat],[data-src],[data-era]');
    if (['title', 'subtitle', 'series', 'footer'].includes(n)) { model[n] = v;changed(); }
    else if (n === 'cat-name' || n === 'cat-color') { model.categories[+row.dataset.cat][n === 'cat-name' ? 'name' : 'color'] = v;changed(); }
    else if (n === 'src-key' || n === 'src-text') { model.sources[+row.dataset.src][n === 'src-key' ? 'key' : 'text'] = v;changed(); }
    else if (n.startsWith('era-')) { model.eras[+row.dataset.era][n.slice(4)] = v;changed(); }
  } else if (f.dataset.kind === 'paste') { $('#pasteHint').textContent = pasteSummary(readPaste(v)); }
});
/* ---------- Importing a whole spreadsheet file ---------- */
// The workbook reader is TravelIt's: local, size-bounded, no formulas, macros or network.
const EXCEL_READER = '/partners/travelit/thinkit/afda98f5ced9406d0fe5/js/excel-reader.js';
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function cellText(c, date1904) {
  if (!c || c.value === null || c.value === undefined) return '';
  if (typeof c.value === 'number' && /[dmy]/i.test(c.format || '') && !/^\[?h/i.test(c.format)) {
    const d = new Date(Date.UTC(date1904 ? 1904 : 1899, date1904 ? 0 : 11, date1904 ? 1 : 30) + Math.round(c.value * 864e5));
    return `${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  }
  return String(c.value).trim();
}
const colIndex = letters => [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
async function readWorkbookFile(file) {
  const name = file.name.replace(/\.[^.]+$/, '');
  if (!/\.xlsx$/i.test(file.name)) return {name, sheets: [{name, ...readPaste(await file.text())}]};
  const {readExcelWorkbook} = await import(EXCEL_READER);
  const book = readExcelWorkbook(new Uint8Array(await file.arrayBuffer()));
  return {name, sheets: book.sheets.map(sh => {
    const rows = sh.rows.map(r => { const out = [];for (const [col, c] of Object.entries(r.cells)) out[colIndex(col)] = cellText(c, book.date1904);return Array.from(out, v => v || ''); })
      .filter(r => r.some(Boolean));
    return {name: sh.name, ...readPaste(rows, {strict: true})};
  })};
}
let pendingImport = null;
function renderImportPlan() {
  const box = $('#importPlan');if (!box) return;const imp = pendingImport;if (!imp) { box.innerHTML = '';return; }
  const what = {events: n => `${n} milestone${n === 1 ? '' : 's'}`, eras: n => `${n} era${n === 1 ? '' : 's'}`, sources: n => `${n} source${n === 1 ? '' : 's'}`};
  const used = imp.sheets.filter(s => s.kind !== 'other' && s.rows.length), skipped = imp.sheets.filter(s => !used.includes(s));
  const bad = used.filter(s => s.kind === 'events').flatMap(s => s.rows).filter(r => !parseWhen(r.when).ok).length;
  box.innerHTML = `<div class="plan"><b>${esc(imp.name)}</b><ul>${used.map(s => `<li><b>${esc(s.name)}</b> · ${what[s.kind](s.rows.length)}</li>`).join('')}</ul>
   ${skipped.length ? `<p class="hint">Skipped: ${skipped.map(s => esc(s.name)).join(', ')}</p>` : ''}${bad ? `<p class="hint warn">${bad} milestone${bad === 1 ? ' has a date' : 's have dates'} I can’t place; they will show as “No date” until edited.</p>` : ''}
   ${!used.length ? '<p class="hint warn">No sheet here starts with Date and Title columns.</p>' : model.events.length
     ? `<footer><button type="button" class="primary" data-act="import-replace">Replace this timeline</button><button type="button" data-act="import-add">Add to it</button></footer>`
     : `<footer><button type="button" class="primary" data-act="import-add">Import</button></footer>`}</div>`;
}
// Said out loud, never silent: rows past the page limit, or text longer than a field holds.
const cutNote = () => (skipped ? ` · ${skipped} row${skipped === 1 ? '' : 's'} not added: a timeline holds up to ${L.events} milestones` : '') + (clip.cut ? ` · ${clip.cut} long entr${clip.cut === 1 ? 'y was' : 'ies were'} shortened` : '');
function applyImport(replace) {
  const imp = pendingImport;if (!imp) return;pendingImport = null;clip.cut = 0;skipped = 0;
  if (replace) { model.events = [];model.eras = [];model.sources = []; }
  if (!model.events.length) model.categories = [];  // a fresh timeline takes the spreadsheet's own categories
  const order = {eras: 0, sources: 1, events: 2}, used = imp.sheets.filter(s => s.kind in order && s.rows.length).sort((a, b) => order[a.kind] - order[b.kind]);
  let added = 0;
  for (const sh of used) { if (sh.kind === 'events' && !model.categories.length && !sh.rows.some(r => r.category)) model.categories.push({id: uid(), name: 'General', color: PALETTE[0]});
    if (sh.kind === 'events') added += sh.rows.length;addPaste(sh); }
  if (!model.categories.length) model.categories.push({id: uid(), name: 'General', color: PALETTE[0]});
  if (replace || !model.title || /^(timeline|untitled)( \d+)?$/i.test(model.title)) model.title = imp.name.replace(/[_]+/g, ' ').replace(/^thinkit\s+/i, '').trim().slice(0, 200) || model.title;
  changed(false);ui.dock = null;ui.page = 'all';render();
  notice(`Imported ${added - skipped} milestone${added - skipped === 1 ? '' : 's'}${model.eras.length ? ` in ${model.eras.length} eras` : ''}${cutNote()}`, !!(skipped || clip.cut));
}
document.addEventListener('change', async ev => {
  if (ev.target.id !== 'importFile' || !ev.target.files?.[0]) return;const file = ev.target.files[0];ev.target.value = '';
  try { notice('Reading ' + file.name + '…');pendingImport = await readWorkbookFile(file);renderImportPlan();notice('Check what will be imported'); }
  catch (err) { pendingImport = null;renderImportPlan();notice(err.message || 'This file could not be read.', true); }
});
document.addEventListener('change', ev => { if (ev.target.closest('form.dk') && ev.target.tagName === 'SELECT') ev.target.dispatchEvent(new Event('input', {bubbles: true})); });

/* ---------- Pasting a table ---------- */
const splitRows = text => String(text || '').split(/\r?\n/).filter(l => l.trim()).map(l => l.includes('\t') ? l.split('\t') : l.includes('|') ? l.split('|') : csv(l)).map(r => r.map(c => c.trim()));
/** What a pasted table holds: events, a list of eras (Era · Period · Scope) or a source key (Key · Reference · URL). */
function readPaste(input, {strict = false} = {}) {
  const rows = Array.isArray(input) ? input : splitRows(input), head = (rows[0] || []).map(c => c.toLowerCase()), col = re => head.findIndex(c => re.test(c));
  const at = (r, i) => i >= 0 ? (r[i] || '') : '';
  if (col(/^key$/) >= 0 && col(/^(reference|source|name|text)/) >= 0) {
    const k = col(/^key$/), t = col(/^(reference|source|name|text)/), u = col(/^(url|link)/);
    return {kind: 'sources', rows: rows.slice(1).map(r => ({key: at(r, k), text: [at(r, t), at(r, u)].filter(Boolean).join(' — ')})).filter(r => r.key && r.text)};
  }
  if (col(/^(era|period name)$/) >= 0 && col(/^(title|event|date|when)$/) < 0) {
    const e = col(/^(era|period name)$/), when = col(/(period|range|dates?|years?)/), scope = col(/^(scope|subtitle|summary|description)/),
      why = col(/^why/), recall = col(/^(remember|recall)/), notes = col(/^notes?$/);
    return {kind: 'eras', rows: rows.slice(1).map(r => { const range = at(r, when), [from = '', to = ''] = range.split(/\s*[–—]\s*|\s+-\s+|(?<=\d)-(?=\d)/);
      return {title: at(r, e), range, from: parseWhen(from).ok ? from : '', to: parseWhen(to).ok ? to : '', subtitle: at(r, scope), why: at(r, why), recall: at(r, recall), notes: at(r, notes)}; }).filter(r => r.title)};
  }
  // A whole workbook is read sheet by sheet: a sheet only counts as events when its first row names a date and a title.
  if (strict && !(col(/^(date|when|year)/) >= 0 && col(/^(title|event|milestone|what)/) >= 0)) return {kind: 'other', rows: []};
  return {kind: 'events', rows: readTable(rows)};
}
function pasteSummary({kind, rows}) {
  if (!rows.length) return '';
  if (kind === 'sources') return `Source key: ${rows.length} source${rows.length === 1 ? '' : 's'} found (${rows.map(r => r.key).join(', ')})`;
  if (kind === 'eras') return `Eras: ${rows.length} found · ${rows.filter(r => r.from).length} with readable periods`;
  const bad = rows.filter(x => !parseWhen(x.when).ok).length, eras = new Set(rows.map(r => r.era).filter(Boolean));
  return `${rows.length} event${rows.length === 1 ? '' : 's'} found · ${bad ? `${bad} without a readable date` : 'all with readable dates'}${eras.size ? ` · ${eras.size} era${eras.size === 1 ? '' : 's'}` : ''}`;
}
function addPaste({kind, rows}) {
  if (kind === 'sources') { for (const r of rows) { const old = model.sources.find(x => x.key.toLowerCase() === r.key.toLowerCase());
    if (old) old.text = clip(r.text, L.source);else model.sources.push({key: clip(r.key, 24), text: clip(r.text, L.source)}); } changed();return `${rows.length} source${rows.length === 1 ? '' : 's'} in the key`; }
  if (kind === 'eras') { for (const r of rows) { let era = model.eras.find(x => x.title.toLowerCase() === r.title.toLowerCase());
    if (!era) { era = {id: uid(), title: clip(r.title, L.title), subtitle: '', from: '', to: '', range: '', why: '', recall: '', notes: ''};model.eras.push(era); }
    for (const k of ['subtitle', 'from', 'to', 'range', 'why', 'recall', 'notes']) if (r[k]) era[k] = clip(r[k], {why: L.why, recall: L.recall, notes: L.notes, subtitle: 1000}[k] || L.when); }
    changed();return `${rows.length} era${rows.length === 1 ? '' : 's'} set`; }
  addRows(rows);return `Added ${rows.length} event${rows.length === 1 ? '' : 's'}`;
}
function readTable(input) {
  const rows = Array.isArray(input) ? input.slice() : splitRows(input);
  if (!rows.length) return [];
  const names = {when: /^(date|when|year|time)/i, title: /^(title|event|milestone|what)/i, bullets: /^(points|bullets|details|key points)/i, text: /^(notes?|description|text|summary|comment)/i, category: /^(category|type|theme)/i, sources: /^(source|ref)/i, era: /^(era|period)/i};
  let cols = {when: 0, title: 1, bullets: 2, category: 3, sources: 4, era: -1, text: -1};
  if (rows[0].some(c => names.when.test(c)) && rows[0].some(c => names.title.test(c))) {
    cols = Object.fromEntries(Object.entries(names).map(([k, re]) => [k, rows[0].findIndex(c => re.test(c))]));rows.shift();
  }
  const at = (r, k) => cols[k] >= 0 ? (r[cols[k]] || '') : '';
  return rows.map(r => ({when: at(r, 'when'), title: at(r, 'title'), text: at(r, 'text'), bullets: at(r, 'bullets').split(/\s*[;•]\s*/).filter(Boolean), category: at(r, 'category'), sources: at(r, 'sources'), era: at(r, 'era')})).filter(r => r.when || r.title).slice(0, 600);
}
function csv(line) { const out = [];let cur = '', q = false;for (const ch of line) { if (ch === '"') q = !q;else if (ch === ',' && !q) { out.push(cur);cur = ''; } else cur += ch; }out.push(cur);return out; }
let skipped = 0;
function addRows(rows) {
  for (const r of rows) {
    if (model.events.length >= L.events) { skipped++;continue; }
    let c = model.categories.find(x => x.name.toLowerCase() === r.category.toLowerCase());
    if (!c && r.category) { c = {id: uid(), name: clip(r.category, 80), color: PALETTE[model.categories.length % PALETTE.length]};model.categories.push(c); }
    let era = r.era && model.eras.find(x => x.title.toLowerCase() === r.era.toLowerCase());
    if (r.era && !era) { era = {id: uid(), title: clip(r.era, L.title), subtitle: '', from: '', to: '', range: '', why: '', recall: '', notes: ''};model.eras.push(era); }
    model.events.push({id: uid(), when: clip(r.when, L.when), note: '', title: clip(r.title, L.title), text: clip(r.text, L.text), bullets: r.bullets.slice(0, L.bullets).map(b => clip(b, L.bullet)), category: (c || model.categories[0]).id, sources: clip(r.sources, 40), era: era?.id || '', order: model.events.length});
  }
  changed();
}

/* ---------- Clicks ---------- */
document.addEventListener('click', async ev => {
  const el = ev.target.closest('[data-act]');if (!el) return;const a = el.dataset.act, id = el.dataset.id;
  if (el.tagName === 'BUTTON') ev.preventDefault();
  if (a === 'scale') { model.scale = el.dataset.v;changed(); }
  else if (a === 'page') showPage(el.dataset.page, true);
  else if (a === 'prev' || a === 'next') { const i = shown.findIndex(x => x.id === ui.page) + (a === 'next' ? 1 : -1);if (shown[i]) showPage(shown[i].id, true); }
  else if (a === 'edit') { ui.dock = {kind: 'event', id};render();setTimeout(() => $('#dock [name=title]')?.focus({preventScroll: true}), 30); }
  else if (a === 'light') { const st = el.closest('.stage'), on = st.classList.contains('lit') && st.querySelector('.unit.on')?.dataset.id === id;lightItem(st, on ? null : id, '.unit,.axis [data-id],.lines [data-id]'); }
  else if (a === 'add') { const last = pages().find(p => p.id === baseOf(ui.page))?.era;const e = {id: uid(), when: '', note: '', title: '', bullets: [], category: model.categories[0].id, sources: '', era: last?.id || '', order: model.events.length};
    model.events.push(e);ui.dock = {kind: 'event', id: e.id};changed(false);render();setTimeout(() => $('#dock [name=when]')?.focus(), 30); }
  else if (a === 'settings') { ui.dock = {kind: 'settings'};render(); }
  else if (a === 'paste') { ui.dock = {kind: 'paste'};render(); }
  else if (a === 'close') { ui.dock = null;save(true);render(); }
  else if (a === 'delete') { const e = model.events.find(x => x.id === ui.dock?.id);if (e && confirm(`Delete “${e.title || 'this event'}”?`)) { model.events = model.events.filter(x => x !== e);ui.dock = null;changed(false);render(); } }
  else if (a === 'duplicate') { const e = model.events.find(x => x.id === ui.dock?.id);if (e) { const c = {...structuredClone(e), id: uid(), order: model.events.length};model.events.push(c);ui.dock = {kind: 'event', id: c.id};changed(false);render(); } }
  else if (a === 'cat-add') { model.categories.push({id: uid(), name: 'New category', color: PALETTE[model.categories.length % PALETTE.length]});ui.dock.key = Math.random();changed(false);render(); }
  else if (a === 'cat-del') { if (model.categories.length > 1) { const [c] = model.categories.splice(+el.dataset.i, 1);for (const e of model.events) if (e.category === c.id) e.category = model.categories[0].id;ui.dock.key = Math.random();changed(false);render(); } }
  else if (a === 'src-add') { model.sources.push({key: '', text: ''});ui.dock.key = Math.random();changed(false);render(); }
  else if (a === 'src-del') { model.sources.splice(+el.dataset.i, 1);ui.dock.key = Math.random();changed(false);render(); }
  else if (a === 'era-add') { model.eras.push({id: uid(), title: 'New era', subtitle: '', from: '', to: '', range: '', why: '', recall: '', notes: ''});ui.dock.open = model.eras.length - 1;ui.dock.key = Math.random();changed(false);render(); }
  else if (a === 'era-del') { const [x] = model.eras.splice(+el.dataset.i, 1);for (const e of model.events) if (e.era === x.id) e.era = '';ui.dock.key = Math.random();changed(false);render(); }
  else if (a === 'import-add' || a === 'import-replace') applyImport(a === 'import-replace');
  else if (a === 'paste-add') { const got = readPaste($('#dock textarea').value);if (!got.rows.length) return notice('Nothing to add yet: paste rows with a date and a title.', true);
    clip.cut = 0;skipped = 0;const done = addPaste(got);ui.dock = null;render();notice(done + cutNote(), !!(skipped || clip.cut)); }
  else if (a === 'print') requestPrint();
});
document.addEventListener('keydown', ev => {
  if (ev.key === 'Escape' && ui.dock) { ui.dock = null;render(); }
  if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.matches?.('.u-text[data-act]')) { ev.preventDefault();ev.target.click(); }
});
// Pencil hover (or a pointer) brings one event forward with its marker and leader line.
document.addEventListener('pointerover', ev => { if (ev.pointerType === 'touch') return;const st = ev.target.closest?.('#spreads .stage');if (!st) return;
  const u = ev.target.closest('.unit,.ax-mark');lightItem(st, u?.dataset.id || null, '.unit,.axis [data-id],.lines [data-id]'); });
document.addEventListener('pointerleave', ev => { if (ev.target.classList?.contains('stage')) lightItem(ev.target, null, '.unit,.axis [data-id],.lines [data-id]'); }, true);
document.addEventListener('toggle', ev => { const d = ev.target.closest?.('details.era');if (d && d.open && ui.dock) ui.dock.open = +d.dataset.era; }, true);
$('#squeeze').addEventListener('input', ev => { model.squeeze = +ev.target.value;changed(); });
let lastW = innerWidth, lastH = innerHeight;
addEventListener('resize', () => { if (Math.abs(innerWidth - lastW) > 2 || Math.abs(innerHeight - lastH) > 40) { lastW = innerWidth;lastH = innerHeight;relayout(); } });

/* ---------- Apple Pencil: drag an event's marker along the line to give it a new date ---------- */
// To scale (or compressed), the date follows the line. Evenly spaced, the event goes between its new neighbours.
// The old date is kept for a two-finger tap (undo); a finger still scrolls.
const moves = [];let drag = null;
function dateAt(stage, x, id) {
  const sc = stage._sc, events = stage._events || [], self = events.find(e => e.id === id);
  if (sc?.t && model.scale !== 'even') { const t = sc.t(x), perPx = Math.abs(sc.t(x + 1) - t);return whenText(t, perPx < 1 / 36); }  // months only when each month spans a few points
  const marks = [...stage.querySelectorAll('.axis .ax-mark')].filter(m => m.dataset.id !== id).map(m => ({x: parseFloat(m.style.left), e: events.find(v => v.id === m.dataset.id)})).filter(m => m.e?.when.ok).sort((a, b) => a.x - b.x);
  const after = marks.findIndex(m => m.x > x), prev = after < 0 ? marks.at(-1) : marks[after - 1], next = after < 0 ? null : marks[after];
  if (!prev && !next) return self?.whenText || '';
  if (!prev) return whenText(next.e.when.start - 1);
  if (!next) return whenText(prev.e.when.end);
  const a = prev.e.when.start, b = next.e.when.start, fine = b - a < 2;
  return whenText(fine ? (a + b) / 2 : Math.round((a + b) / 2), fine);
}
// The Pencil drags a dot straight away; a finger first presses and holds on it.
let hold = null;
function startDrag(ev, mark) {
  const e = model.events.find(x => x.id === mark.dataset.id);if (!e) return;
  const stage = mark.closest('.stage'), axis = stage.querySelector('.axis');
  const tip = document.createElement('span');tip.className = 'ax-drag';tip.hidden = true;axis.append(tip);
  drag = {id: ev.pointerId, mark, e, stage, axis, tip, x0: ev.clientX, left: parseFloat(mark.style.left), moved: false, when: ''};
  mark.classList.add('ax-dragging');
}
document.addEventListener('pointerdown', ev => {
  const mark = ev.target.closest?.('#spreads .axis .ax-mark');if (!mark) return;
  if (ev.pointerType === 'touch') { clearTimeout(hold?.timer);const at = {pointerId: ev.pointerId, clientX: ev.clientX};hold = {id: ev.pointerId, x: ev.clientX, y: ev.clientY, timer: setTimeout(() => { hold = null;startDrag(at, mark); }, 400)};return; }
  if (ev.pointerType !== 'pen') return;
  ev.preventDefault();try { mark.setPointerCapture(ev.pointerId); } catch {}
  startDrag(ev, mark);
}, true);
// Safari would otherwise scroll the page under a moving Pencil (or a held finger) and cancel the drag.
document.addEventListener('touchstart', ev => { if ([...ev.changedTouches].some(t => t.touchType === 'stylus') && ev.target.closest?.('.ax-mark')) ev.preventDefault(); }, {passive: false});
document.addEventListener('touchmove', ev => { if (drag) ev.preventDefault(); }, {passive: false});
document.addEventListener('pointermove', ev => {
  if (hold && ev.pointerId === hold.id && Math.hypot(ev.clientX - hold.x, ev.clientY - hold.y) > 8) { clearTimeout(hold.timer);hold = null; }
  if (!drag || ev.pointerId !== drag.id) return;ev.preventDefault();
  const w = drag.axis.clientWidth, x = Math.max(8, Math.min(w - 8, drag.left + ev.clientX - drag.x0));
  if (Math.abs(ev.clientX - drag.x0) > 5) drag.moved = true;
  drag.mark.style.left = x + 'px';drag.when = dateAt(drag.stage, x, drag.e.id) + (drag.e.when.endsWith?.('*') ? '*' : '');
  drag.tip.style.left = x + 'px';drag.tip.textContent = drag.when;drag.tip.hidden = !drag.moved;
}, true);
const endDrag = ev => {
  if (hold && ev.pointerId === hold.id) { clearTimeout(hold.timer);hold = null; }
  if (!drag || ev.pointerId !== drag.id) return;
  const d = drag;drag = null;d.tip.remove();d.mark.classList.remove('ax-dragging');
  if (ev.type === 'pointercancel' || !d.moved || !d.when || d.when === d.e.when) { d.mark.style.left = d.left + 'px';return; }
  moves.push({id: d.e.id, when: d.e.when});
  notice(`Moved “${d.e.title || 'event'}” to ${d.when}. Two-finger tap to undo.`);
  setEvent(d.e.id, {when: d.when});
};
document.addEventListener('pointerup', endDrag, true);document.addEventListener('pointercancel', endDrag, true);
{ const touch = new Map();let tap = null;
  document.addEventListener('pointerdown', ev => { if (ev.pointerType !== 'touch') return;touch.set(ev.pointerId, [ev.clientX, ev.clientY]);if (touch.size === 1) tap = {t: ev.timeStamp, n: 0, moved: false};if (tap) tap.n = Math.max(tap.n, touch.size); }, true);
  document.addEventListener('pointermove', ev => { const p = touch.get(ev.pointerId);if (p && tap && Math.hypot(ev.clientX - p[0], ev.clientY - p[1]) > 12) tap.moved = true; }, true);
  const lift = ev => { if (!touch.delete(ev.pointerId) || touch.size || !tap) return;const t = tap;tap = null;
    if (t.n === 2 && !t.moved && ev.timeStamp - t.t < 350 && ev.type !== 'pointercancel' && moves.length) { const m = moves.pop();setEvent(m.id, {when: m.when});notice('Date move undone.'); } };
  document.addEventListener('pointerup', lift, true);document.addEventListener('pointercancel', lift, true); }

/* ---------- Print: one A3 landscape sheet per era (or one sheet when there are no eras) ---------- */
async function requestPrint() {
  const list = pages(), root = $('#printRoot'), count = list[0].events.length;
  // Long eras continue on further A3 sheets; if a sheet still overflows, split more finely and try again.
  let crowded = [], sheets = [];
  for (const fill of [0.9, 0.75, 0.62, 0.5, 0.4, 0.3, 0.22]) {
    const logical = list.length > 1 ? list.filter(p => !p.overview) : list;
    sheets = logical.flatMap(p => splitPage(p, {W: 1491, H: 730, scale: model.scale === 'even' ? 0.45 + fill * 0.8 : 1.12, fill}));let from = 1;
    root.innerHTML = sheets.map((p, i) => { const html = spreadHtml(p, {print: true, index: i, total: sheets.length, from, to: from + p.events.length - 1, count});from += p.events.length;return html; }).join('');
    await document.fonts?.ready;crowded = [];
    for (const sheet of root.querySelectorAll('.sheet')) { const stage = sheet.querySelector('.stage'), p = sheets.find(x => x.id === stage.dataset.page);
      const plan = layoutStage(stage, p, stage.clientHeight);if (plan && plan.HH > stage.clientHeight + 2) crowded.push(p.title); }
    if (!crowded.length) break;
  }
  if (crowded.length) return notice(`Some events are too long for an A3 page in: ${[...new Set(crowded)].join(', ')}. Shorten their notes.`, true);
  save(true);window.focus();window.print();
}

/* ---------- Saving through the ThinkIt project ---------- */
function notice(text, error = false) { const s = $('#status');s.textContent = text;error ? s.dataset.error = '1' : delete s.dataset.error; }
function save(now = false) {
  clearTimeout(sendTimer);
  const send = () => { if (!ready || !pageId) return;
    try { const data = {...model, updatedAt: new Date().toISOString()};
      if (new TextEncoder().encode(JSON.stringify(data)).length > MAX) throw Error('This timeline is larger than 8 MiB. Shorten some points.');
      if (!parent.thinkItAcceptTimelineEdit?.(window, {session, pageId, model: data})) throw Error('This timeline could not update the open project. Keep this page open and try again.');
      notice('Saved in the project');
    } catch (err) { notice(err.message, true); } };
  if (now) send();else sendTimer = setTimeout(send, 400);
}
window.addEventListener('message', e => {
  if (e.origin !== location.origin || e.source !== parent || e.data?.channel !== CHANNEL) return;
  if (e.data.type === 'theme') { document.body.dataset.theme = e.data.theme === 'dark' ? 'dark' : 'light';return; }
  if (e.data.type === 'command' && e.data.action === 'print' && e.data.session === session && e.data.pageId === pageId) { requestPrint();return; }
  // The project was replaced by a copy of itself: hand it the editor's current timeline again.
  if (e.data.type === 'command' && e.data.action === 'resend' && e.data.session === session && e.data.pageId === pageId) { if (ready) save(true);return; }
  if (e.data.type === 'title' && e.data.session === session && e.data.pageId === pageId) { if (!model.title) { model.title = String(e.data.title || '').slice(0, 200);render(); } return; }
  if (e.data.type !== 'load') return;
  if (typeof e.data.pageId !== 'string' || !e.data.pageId || e.data.pageId.length > 256) return;
  pageId = e.data.pageId;session = e.data.session;ready = false;model = normalize(e.data.model);
  if (!e.data.model && e.data.title) model.title = String(e.data.title).slice(0, 200);
  ui.page = 'all';ui.dock = null;document.body.dataset.theme = e.data.theme === 'dark' ? 'dark' : 'light';
  render();ready = true;notice(model.events.length ? `${model.events.length} events` : 'Ready');
});
render();
parent.postMessage({channel: CHANNEL, type: 'ready'}, location.origin);
