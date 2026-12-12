/* ThinkIt: sketch with Apple Pencil and the sketch becomes the diagram.
   - Draw a box, rounded box, circle, diamond or slanted box: it becomes that kind of shape, at the size drawn,
     and a label box opens (write in it with the Pencil, or type).
   - Draw a line from one shape to another: they are connected (in mind maps and org charts, the second shape
     goes under the first). A line from a shape out into space adds the next shape there.
   - Scribble over shapes or connectors: they are removed. Circle existing shapes: they are selected.
   - Tap with the Pencil to select; tap twice to edit the label. Your finger still pans, zooms, selects and moves.
   - Two-finger tap undoes, three-finger tap redoes. Hovering the Pencil shows where ink will land.
   Every change goes through the editor (ThinkItSketchHost), so it is saved and undoable like any other edit. */
(() => {
  'use strict';
  const SVG = 'http://www.w3.org/2000/svg', KEY = 'thinkit.sketch.v1', MODES = new Set(['flow', 'mind', 'org']);
  const SHAPE = {
    flow: {box: 'process', roundbox: 'terminator', ellipse: 'terminator', diamond: 'decision', slanted: 'data', triangle: 'process'},
    org: {box: 'person', roundbox: 'team', ellipse: 'team', diamond: 'vacancy', slanted: 'department', triangle: 'person'},
    mind: {box: 'subtopic', roundbox: 'subtopic', ellipse: 'idea', diamond: 'milestone', slanted: 'idea', triangle: 'idea'},
  };
  const NAME = {process: 'process step', terminator: 'start / end', decision: 'decision', data: 'input / output', person: 'person', team: 'team', vacancy: 'vacancy', department: 'department', subtopic: 'subtopic', idea: 'idea', milestone: 'milestone', topic: 'topic'};
  let host = null, layer = null, pill = null, stroke = null, hover = null, lastTap = null, hintAt = 0;
  let enabled = (() => { try { return localStorage.getItem(KEY) !== '0'; } catch { return true; } })();
  const live = () => host && MODES.has(host.mode());
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  function ensureLayer() {
    if (layer?.isConnected && layer.parentNode === host.camera && host.camera.lastChild === layer) return layer;
    layer ||= document.createElementNS(SVG, 'g');
    layer.id = 'sketchLayer';layer.setAttribute('pointer-events', 'none');host.camera.appendChild(layer);
    return layer;
  }
  const k = () => host.view().k || 1;
  function hint(text, force = false) { if (!force && Date.now() - hintAt < 4000) return;hintAt = Date.now();host.toast(text); }

  /* ---------- Hover: a dot where the ink will land ---------- */
  function showHover(p) {
    ensureLayer();
    if (!hover) { hover = document.createElementNS(SVG, 'circle');hover.setAttribute('class', 'sketch-hover'); }
    if (hover.parentNode !== layer) layer.appendChild(hover);
    hover.setAttribute('cx', p.x);hover.setAttribute('cy', p.y);hover.setAttribute('r', 3.2 / k());hover.style.display = '';
  }
  const hideHover = () => { if (hover) hover.style.display = 'none'; };

  /* ---------- Ink ---------- */
  function pointsOf(e) {
    const list = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
    return (list.length ? list : [e]).map(ev => host.worldPoint(ev));
  }
  function paint() {
    const p = stroke.pts;let d = `M${p[0].x.toFixed(1)} ${p[0].y.toFixed(1)}`;
    for (let i = 1; i < p.length - 1; i++) { const mx = (p[i].x + p[i + 1].x) / 2, my = (p[i].y + p[i + 1].y) / 2;d += `Q${p[i].x.toFixed(1)} ${p[i].y.toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`; }
    if (p.length > 1) d += `L${p.at(-1).x.toFixed(1)} ${p.at(-1).y.toFixed(1)}`;
    stroke.path.setAttribute('d', d);
  }
  function fade(path, miss) { path.classList.add(miss ? 'sketch-miss' : 'sketch-done');setTimeout(() => path.remove(), miss ? 700 : 260); }

  function down(e) {
    if (!enabled || e.pointerType !== 'pen' || !live() || e.button > 0) return;
    e.preventDefault();e.stopImmediatePropagation();
    if (host.isEditing()) host.finishEdit();
    hideHover();ensureLayer();
    try { host.canvas.setPointerCapture(e.pointerId); } catch {}
    const path = document.createElementNS(SVG, 'path');path.setAttribute('class', 'sketch-ink');
    path.setAttribute('stroke-width', ((1.6 + 2.2 * (e.pressure || 0.5)) / k()).toFixed(2));layer.appendChild(path);
    stroke = {id: e.pointerId, pts: [host.worldPoint(e)], t0: e.timeStamp, path};paint();
  }
  function move(e) {
    if (stroke && e.pointerId === stroke.id) { e.preventDefault();e.stopImmediatePropagation();stroke.pts.push(...pointsOf(e));paint();return; }
    if (e.pointerType === 'pen' && !e.buttons && enabled && live()) showHover(host.worldPoint(e));
  }
  function up(e) {
    if (!stroke || e.pointerId !== stroke.id) { if (e.pointerType === 'pen') hideHover();return; }
    e.preventDefault();e.stopImmediatePropagation();
    const s = stroke;stroke = null;
    if (e.type === 'pointercancel') { s.path.remove();return; }
    try { act(s); } catch (err) { console.error(err);fade(s.path, true); }
  }

  /* ---------- Turning the stroke into the diagram ---------- */
  function nodeAt(p, pad = 0) { return host.nodes().reverse().find(n => p.x >= n.x - pad && p.x <= n.x + n.w + pad && p.y >= n.y - pad && p.y <= n.y + n.h + pad) || null; }
  function segDist(p, a, b) { const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L));return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy); }
  function edgeAt(p, tol) { return host.edges().find(e => e.points.some((q, i) => i && segDist(p, e.points[i - 1], q) < tol)) || null; }

  function act(s) {
    const r = window.ThinkItSketchShapes.classify(s.pts, {scale: k()}), tol = 18 / k();
    if (r.type === 'tap') {
      s.path.remove();
      const n = nodeAt(r.at), now = Date.now();
      if (n) { if (lastTap && lastTap.id === n.id && now - lastTap.t < 450) { host.edit(n.id);lastTap = null; } else { host.select(n.id);lastTap = {id: n.id, t: now}; } return; }
      const ed = edgeAt(r.at, 10 / k());if (ed) host.selectEdge(ed.id);else host.clear();
      return;
    }
    if (r.type === 'scratch') {
      const b = r.box, inside = q => q.x >= b.x - 6 && q.x <= b.x + b.w + 6 && q.y >= b.y - 6 && q.y <= b.y + b.h + 6;
      const nodes = host.nodes().filter(n => inside({x: n.x + n.w / 2, y: n.y + n.h / 2})).map(n => n.id);
      const edges = nodes.length ? [] : host.edges().filter(e => { const m = e.points[Math.floor(e.points.length / 2)], a = e.points[Math.floor((e.points.length - 1) / 2)];return inside(m) || inside({x: (a.x + m.x) / 2, y: (a.y + m.y) / 2}); }).map(e => e.id);
      if (!nodes.length && !edges.length) { fade(s.path, true);hint('Scribble over a shape or connector to remove it.');return; }
      fade(s.path);host.remove({nodes, edges});
      return;
    }
    if (r.type === 'line' || r.type === 'curve') {
      const a = nodeAt(r.from, tol), b = nodeAt(r.to, tol);
      if (a && b && a.id !== b.id) { fade(s.path);if (!host.connect(a.id, b.id)) hint('Those two are already connected.');return; }
      if (a && !b && dist(r.from, r.to) > 40 / k()) { fade(s.path);const id = host.grow(a.id, r.to);if (id) host.edit(id);return; }
      fade(s.path, true);hint('Draw a line from one shape to another to connect them, or out of a shape to add the next one.');
      return;
    }
    // A closed shape. Around existing shapes, it selects them; elsewhere it becomes a new shape.
    const b = r.box, around = host.nodes().filter(n => n.x >= b.x - 4 && n.y >= b.y - 4 && n.x + n.w <= b.x + b.w + 4 && n.y + n.h <= b.y + b.h + 4);
    if (around.length) { fade(s.path);host.clear();around.forEach((n, i) => i ? host.select(n.id, true) : host.select(n.id));if (around.length > 1) host.toast(`${around.length} shapes selected. Move them with your finger.`);return; }
    const mode = host.mode();let shape = SHAPE[mode][r.type] || SHAPE[mode].box;
    if (mode === 'mind' && r.type === 'ellipse' && !host.nodes().some(n => n.shape === 'topic')) shape = 'topic';
    const w = Math.min(560, Math.max(r.type === 'diamond' ? 110 : 90, b.w)), h = Math.min(380, Math.max(r.type === 'diamond' ? 70 : 44, b.h));
    const snap = v => Math.round(v / 4) * 4, box = {x: snap(b.x + b.w / 2 - w / 2), y: snap(b.y + b.h / 2 - h / 2), w: snap(w), h: snap(h)};
    fade(s.path);
    const id = host.addShape(shape, box);
    if (id) { host.edit(id);if (!sessionStorage.getItem('thinkit.sketch.labelHint')) { sessionStorage.setItem('thinkit.sketch.labelHint', '1');host.toast(`Added a ${NAME[shape] || 'shape'}. Write its name with the Pencil in the box, or type.`); } }
  }

  /* ---------- Two-finger tap: undo. Three-finger tap: redo. ---------- */
  const touches = new Map();let tap = null;
  function touchDown(e) {
    if (e.pointerType !== 'touch' || !live()) return;
    touches.set(e.pointerId, {x: e.clientX, y: e.clientY});
    if (!tap || touches.size === 1) tap = {t: e.timeStamp, max: 0, moved: false};
    tap.max = Math.max(tap.max, touches.size);
  }
  function touchMove(e) { const t = touches.get(e.pointerId);if (t && tap && Math.hypot(e.clientX - t.x, e.clientY - t.y) > 12) tap.moved = true; }
  function touchUp(e) {
    if (!touches.delete(e.pointerId) || touches.size || !tap) return;
    const ok = !tap.moved && e.timeStamp - tap.t < 350 && e.type !== 'pointercancel', n = tap.max;tap = null;
    if (ok && n === 2) host.undo();else if (ok && n === 3) host.redo();
  }

  /* ---------- The Sketch switch ---------- */
  function setEnabled(on) {
    enabled = on;try { localStorage.setItem(KEY, on ? '1' : '0'); } catch {}
    pill.setAttribute('aria-pressed', String(on));pill.classList.toggle('on', on);
    if (!on) { hideHover();stroke?.path.remove();stroke = null; }
    if (on) hint('Sketch is on. With Apple Pencil, draw a box, circle or diamond to add a shape, a line between shapes to connect them, and scribble over something to remove it. Your finger still moves and selects.', true);
  }
  function refreshPill() { if (pill) pill.hidden = !live(); }

  function start() {
    host = window.ThinkItSketchHost;
    if (!host || !window.ThinkItSketchShapes) return setTimeout(start, 150);
    const c = host.canvas, wrap = document.getElementById('canvasWrap') || c.parentNode;
    // Listen on the canvas's container while events travel down, so the Pencil and multi-finger taps are seen
    // before the editor's own gestures; only events on the canvas itself count (not the label box).
    const on = (type, fn) => wrap.addEventListener(type, e => { if (c.contains(e.target) || (stroke && e.pointerId === stroke.id)) fn(e); }, true);
    on('pointerdown', down);on('pointermove', move);on('pointerup', up);on('pointercancel', up);
    c.addEventListener('pointerleave', e => { if (e.pointerType === 'pen' && !stroke) hideHover(); });
    on('pointerdown', touchDown);on('pointermove', touchMove);on('pointerup', touchUp);on('pointercancel', touchUp);
    const style = document.createElement('style');
    style.textContent = `#sketchLayer .sketch-ink{fill:none;stroke:#0d7a6e;stroke-linecap:round;stroke-linejoin:round;opacity:.9}
#sketchLayer .sketch-done{transition:opacity .25s;opacity:0}
#sketchLayer .sketch-miss{stroke:#c2410c;transition:opacity .6s .1s;opacity:0}
#sketchLayer .sketch-hover{fill:#0d7a6e;opacity:.55}
.sketch-toggle{position:absolute;left:14px;bottom:44px;z-index:6;display:flex;align-items:center;gap:6px;height:34px;padding:0 13px;border-radius:17px;border:1px solid var(--border,#d6d3cc);background:var(--surface,#fff);color:var(--ink,#17201f);font:600 13px/1 system-ui,-apple-system,sans-serif;box-shadow:var(--shadow,0 2px 8px rgba(0,0,0,.12));cursor:pointer}
.sketch-toggle.on{background:#0d7a6e;border-color:#0d7a6e;color:#fff}
.sketch-toggle svg{width:16px;height:16px}`;
    document.head.append(style);
    pill = document.createElement('button');pill.type = 'button';pill.className = 'sketch-toggle';pill.title = 'Sketch with Apple Pencil: drawings become diagram shapes';
    pill.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l4-1 11-11-3-3L5 16z"/><path d="M14 6l3 3"/></svg><span>Sketch</span>';
    pill.addEventListener('click', () => setEnabled(!enabled));
    wrap.append(pill);
    pill.setAttribute('aria-pressed', String(enabled));pill.classList.toggle('on', enabled);
    refreshPill();setInterval(refreshPill, 700);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);else start();
})();
