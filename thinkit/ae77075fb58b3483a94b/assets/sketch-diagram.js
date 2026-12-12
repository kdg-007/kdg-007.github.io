/* ThinkIt with Apple Pencil. A small bar at the bottom left picks what the Pencil does; a finger always pans,
   zooms, selects and moves, and never draws.
   Shapes (default): draw a box, rounded box, circle, diamond or slanted box and it becomes that shape at the
     size drawn, with its label box open for handwriting. A line from shape to shape connects them (curved if
     drawn curved; from a decision, its label opens for "Yes" / "No"); a line out of a shape adds the next one.
     A small "V" at a connector's end puts an arrowhead there. Scribble over things to remove them; circle shapes
     to select them. Tap selects; two taps open the label of a shape or connector.
   Pen / Highlighter: freehand ink over the diagram, pressure-sensitive, kept with the page. Eraser removes ink.
   Outline view: in the WBS column, → indents, ← outdents, ^ between rows inserts one, a line across deletes.
   Everywhere: two-finger tap undoes, three-finger tap redoes; hovering the Pencil shows where it will touch.
   Every change goes through the editor (ThinkItSketchHost), so it is saved and undoable like any other edit. */
(() => {
  'use strict';
  const SVG = 'http://www.w3.org/2000/svg', KEY = 'thinkit.sketch.v1', PREFS = 'thinkit.pencil.v1', MODES = new Set(['flow', 'mind', 'org']);
  const SHAPE = {
    flow: {box: 'process', roundbox: 'terminator', ellipse: 'terminator', diamond: 'decision', slanted: 'data', triangle: 'process', document: 'document', note: 'note'},
    org: {box: 'person', roundbox: 'team', ellipse: 'team', diamond: 'vacancy', slanted: 'department', triangle: 'person', document: 'person', note: 'person'},
    mind: {box: 'subtopic', roundbox: 'subtopic', ellipse: 'idea', diamond: 'milestone', slanted: 'idea', triangle: 'idea', document: 'subtopic', note: 'idea'},
  };
  const NAME = {process: 'process step', terminator: 'start / end', decision: 'decision', data: 'input / output', document: 'document', subprocess: 'subprocess', database: 'database', note: 'annotation', person: 'person', team: 'team', vacancy: 'vacancy', department: 'department', subtopic: 'subtopic', idea: 'idea', milestone: 'milestone', topic: 'topic'};
  const COLORS = {pen: ['#1f2a2e', '#d1432b', '#2563eb', '#0d7a6e'], highlighter: ['#facc15', '#4ade80', '#f472b6', '#60a5fa']};
  const TOOLS = [['shapes', 'Shapes', '<path d="M3 4h8v6H3zM17 3l4 4-4 4-4-4z"/><circle cx="7" cy="17" r="3.5"/><path d="M14 17h7"/>'],
    ['pen', 'Pen', '<path d="M4 20l4-1 11-11-3-3L5 16z"/><path d="M14 6l3 3"/>'],
    ['highlighter', 'Highlight', '<path d="M9 14l-4 4v2h4l4-4"/><path d="M9 14l6-10 5 5-10 6z"/>'],
    ['eraser', 'Erase', '<path d="M8 20h12"/><path d="M4 15l8-9 7 7-6 7H9z"/>']];
  let host = null, layer = null, inkLayer = null, bar = null, stroke = null, hover = null, lastTap = null, hintAt = 0;
  const load = () => { try { return JSON.parse(localStorage.getItem(PREFS) || '{}'); } catch { return {}; } };
  const prefs = Object.assign({tool: 'shapes', pen: COLORS.pen[0], highlighter: COLORS.highlighter[0], showInk: true}, load());
  let enabled = (() => { try { return localStorage.getItem(KEY) !== '0'; } catch { return true; } })();
  const save = () => { try { localStorage.setItem(PREFS, JSON.stringify(prefs));localStorage.setItem(KEY, enabled ? '1' : '0'); } catch {} };
  const live = () => host && MODES.has(host.mode()) && !host.outlineActive();
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const k = () => host.view().k || 1;
  const uid = () => 'ink_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  function hint(text, force = false) { if (!force && Date.now() - hintAt < 4000) return;hintAt = Date.now();host.toast(text); }
  const once = (key, text) => { try { if (localStorage.getItem('thinkit.pencil.tip.' + key)) return;localStorage.setItem('thinkit.pencil.tip.' + key, '1'); } catch {} hint(text, true); };

  function ensureLayers() {
    const cam = host.camera;
    if (!inkLayer) { inkLayer = document.createElementNS(SVG, 'g');inkLayer.id = 'inkLayer';inkLayer.setAttribute('pointer-events', 'none'); }
    if (!layer) { layer = document.createElementNS(SVG, 'g');layer.id = 'sketchLayer';layer.setAttribute('pointer-events', 'none'); }
    if (cam.lastChild !== layer || layer.previousSibling !== inkLayer) { cam.appendChild(inkLayer);cam.appendChild(layer); }
  }

  /* ---------- Ink kept with the page ---------- */
  // Writing inside a shape belongs to it: it moves and resizes with the shape (and hides if the shape is removed).
  function placement(s) {
    if (!s.on) return {ok: true, t: null, map: q => q};
    const n = host.nodes().find(x => x.id === s.on);if (!n) return {ok: false};
    const b = s.base, sx = n.w / (b.w || 1), sy = n.h / (b.h || 1);
    return {ok: true, t: `translate(${n.x} ${n.y}) scale(${sx} ${sy}) translate(${-b.x} ${-b.y})`, map: q => [n.x + (q[0] - b.x) * sx, n.y + (q[1] - b.y) * sy, q[2]]};
  }
  function inkPath(s) {
    const p = s.pts, el = document.createElementNS(SVG, 'path');
    if (s.tool === 'highlighter') {
      el.setAttribute('class', 'ink-hl');el.setAttribute('stroke', s.c);el.setAttribute('stroke-width', s.w);
      el.setAttribute('d', p.length < 2 ? `M${p[0][0]} ${p[0][1]}l0.1 0` : 'M' + p.map(q => `${q[0]} ${q[1]}`).join('L'));return el;
    }
    el.setAttribute('class', 'ink-pen');el.setAttribute('fill', s.c);
    if (p.length < 2) { const r = s.w * 0.6;el.setAttribute('d', `M${p[0][0] - r} ${p[0][1]}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`);return el; }
    // A filled outline whose width follows the pressure, like a real pen.
    const left = [], right = [];
    for (let i = 0; i < p.length; i++) {
      const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)];let nx = -(b[1] - a[1]), ny = b[0] - a[0];const L = Math.hypot(nx, ny) || 1;nx /= L;ny /= L;
      const w = s.w * (0.35 + 0.9 * (p[i][2] ?? 0.5)) / 2;
      left.push(`${(p[i][0] + nx * w).toFixed(1)} ${(p[i][1] + ny * w).toFixed(1)}`);right.push(`${(p[i][0] - nx * w).toFixed(1)} ${(p[i][1] - ny * w).toFixed(1)}`);
    }
    el.setAttribute('d', `M${left.join('L')}L${right.reverse().join('L')}Z`);return el;
  }
  function paintInk() {
    if (!host || !host.camera) return;ensureLayers();
    inkLayer.replaceChildren();inkLayer.style.display = prefs.showInk ? '' : 'none';
    if (!MODES.has(host.mode())) return;
    for (const s of host.ink()) { const at = placement(s);if (!at.ok) continue;const el = inkPath(s);el.dataset.inkId = s.id;if (at.t) el.setAttribute('transform', at.t);inkLayer.appendChild(el); }
  }

  /* ---------- Hover: where the Pencil will touch ---------- */
  function showHover(p) {
    ensureLayers();
    if (!hover) hover = document.createElementNS(SVG, 'circle');
    if (hover.parentNode !== layer) layer.appendChild(hover);
    const tool = enabled ? prefs.tool : 'shapes', r = tool === 'eraser' ? 12 : tool === 'highlighter' ? 8 : 3.2;
    hover.setAttribute('class', 'sketch-hover ' + tool);hover.setAttribute('cx', p.x);hover.setAttribute('cy', p.y);hover.setAttribute('r', r / k());
    hover.style.fill = tool === 'pen' ? prefs.pen : tool === 'highlighter' ? prefs.highlighter : '';hover.style.display = '';
  }
  const hideHover = () => { if (hover) hover.style.display = 'none'; };

  /* ---------- Drawing ---------- */
  function pointsOf(e) {
    const list = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
    return (list.length ? list : [e]).map(ev => ({...host.worldPoint(ev), p: ev.pressure || 0.5}));
  }
  function paint() {
    const p = stroke.pts;
    if (stroke.tool === 'pen' || stroke.tool === 'highlighter') {
      const el = inkPath({tool: stroke.tool, c: stroke.color, w: stroke.width, pts: p.map(q => [q.x, q.y, q.p])});
      stroke.path.setAttribute('d', el.getAttribute('d'));return;
    }
    let d = `M${p[0].x.toFixed(1)} ${p[0].y.toFixed(1)}`;
    for (let i = 1; i < p.length - 1; i++) { const mx = (p[i].x + p[i + 1].x) / 2, my = (p[i].y + p[i + 1].y) / 2;d += `Q${p[i].x.toFixed(1)} ${p[i].y.toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`; }
    if (p.length > 1) d += `L${p.at(-1).x.toFixed(1)} ${p.at(-1).y.toFixed(1)}`;
    stroke.path.setAttribute('d', d);
  }
  function fade(path, miss) { path.classList.add(miss ? 'sketch-miss' : 'sketch-done');setTimeout(() => path.remove(), miss ? 700 : 260); }
  function segDist(p, a, b) { const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L));return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy); }
  function eraseAt(p) {
    const tol = 12 / k();
    for (const s of host.ink()) {
      if (stroke.erase.has(s.id)) continue;
      const at = placement(s);if (!at.ok) continue;
      const pts = s.pts.map(at.map).map(q => ({x: q[0], y: q[1]})), pad = tol + (s.w || 2) / 2;
      if (pts.some((q, i) => (i ? segDist(p, pts[i - 1], q) : dist(p, q)) < pad)) { stroke.erase.add(s.id);inkLayer.querySelector(`[data-ink-id="${s.id}"]`)?.classList.add('ink-erasing'); }
    }
  }

  // The editor's own handles (connector ends, bends, resize corners, ports) always work with the Pencil, and
  // pressing and holding still on a shape or connector picks it up, so things can be moved and reconnected.
  const HANDLES = '[data-edge-handle],[data-resize],[data-anno-resize]';
  let forwarding = false;
  function handOver(target, e) {
    forwarding = true;
    try { target.dispatchEvent(new PointerEvent('pointerdown', {pointerId: e.id, pointerType: 'pen', isPrimary: true, clientX: e.cx, clientY: e.cy, button: 0, buttons: 1, pressure: 0.5, bubbles: true, cancelable: true, composed: true})); }
    finally { forwarding = false; }
  }
  function pickUp() {
    const s = stroke;if (!s) return;
    stroke = null;s.path?.remove();
    const edgeEl = s.target.closest('[data-edge-id]'), nodeEl = s.target.closest('[data-node-id],[data-annotation-id]');
    if (nodeEl) { handOver(s.target, s);return; }
    if (edgeEl) {
      host.selectEdge(edgeEl.dataset.edgeId);
      // Held near a connector's end: that end comes along, to be dropped on another shape.
      const near = [...host.canvas.querySelectorAll('[data-edge-handle]')].map(h => { const b = h.getBoundingClientRect();return {h, d: Math.hypot(b.left + b.width / 2 - s.cx, b.top + b.height / 2 - s.cy)}; }).sort((a, b) => a.d - b.d)[0];
      if (near && near.d < 36) handOver(near.h, s);
      else once('handles', 'Connector selected. Drag a round handle at either end onto another shape, or the middle handle to move its bend.');
    }
  }
  function down(e) {
    if (forwarding) return;
    if (!enabled || e.pointerType !== 'pen' || !live() || e.button > 0) return;
    if (e.target.closest(HANDLES)) { if (host.isEditing()) host.finishEdit();return; }
    e.preventDefault();e.stopImmediatePropagation();settleHelp();firstUse();
    if (host.isEditing()) host.finishEdit();
    hideHover();ensureLayers();
    try { host.canvas.setPointerCapture(e.pointerId); } catch {}
    const tool = prefs.tool, first = {...host.worldPoint(e), p: e.pressure || 0.5};
    stroke = {id: e.pointerId, tool, pts: [first], t0: e.timeStamp, cx: e.clientX, cy: e.clientY, sx: e.clientX, sy: e.clientY, target: e.target};
    if (tool === 'shapes' && e.target.closest('[data-node-id],[data-edge-id],[data-annotation-id]')) stroke.hold = setTimeout(pickUp, 330);
    if (tool === 'eraser') { stroke.erase = new Set();showHover(first);eraseAt(first);return; }
    const path = document.createElementNS(SVG, 'path');
    if (tool === 'pen' || tool === 'highlighter') {
      if (!prefs.showInk) { prefs.showInk = true;save();paintInk();syncBar(); }
      stroke.color = prefs[tool];stroke.width = (tool === 'pen' ? 3.2 : 18) / k();
      path.setAttribute('class', tool === 'pen' ? 'ink-pen' : 'ink-hl');
      if (tool === 'pen') path.setAttribute('fill', stroke.color);else { path.setAttribute('stroke', stroke.color);path.setAttribute('stroke-width', stroke.width); }
    } else { path.setAttribute('class', 'sketch-ink');path.setAttribute('stroke-width', ((1.6 + 2.2 * (e.pressure || 0.5)) / k()).toFixed(2)); }
    layer.appendChild(path);stroke.path = path;paint();
  }
  function move(e) {
    if (stroke && e.pointerId === stroke.id) {
      e.preventDefault();e.stopImmediatePropagation();const pts = pointsOf(e);stroke.pts.push(...pts);stroke.cx = e.clientX;stroke.cy = e.clientY;
      if (stroke.hold && Math.hypot(e.clientX - stroke.sx, e.clientY - stroke.sy) > 6) { clearTimeout(stroke.hold);stroke.hold = null; }
      if (stroke.tool === 'eraser') { showHover(pts.at(-1));pts.forEach(eraseAt); } else paint();
      return;
    }
    if (e.pointerType === 'pen' && !e.buttons && enabled && live()) { showHover(host.worldPoint(e));firstUse(); }
  }
  function up(e) {
    if (!stroke || e.pointerId !== stroke.id) { if (e.pointerType === 'pen') hideHover();return; }
    e.preventDefault();e.stopImmediatePropagation();
    const s = stroke;stroke = null;clearTimeout(s.hold);
    if (e.type === 'pointercancel') { s.path?.remove();paintInk();return; }
    try {
      if (s.tool === 'eraser') { hideHover();if (s.erase.size) host.setInk(list => list.filter(x => !s.erase.has(x.id)));else hint('The eraser removes pen and highlighter ink. To remove a shape, scribble over it in Shapes.');return; }
      if (s.tool === 'pen' || s.tool === 'highlighter') { keepInk(s);return; }
      act(s);
    } catch (err) { console.error(err);if (s.path) fade(s.path, true); }
  }
  function keepInk(s) {
    const r = window.ThinkItSketchShapes.classify(s.pts, {scale: k()});
    if (r.type === 'tap' && s.tool === 'highlighter') { s.path.remove();return; }  // a pen tap is a dot; neither selects anything
    const step = Math.max(1, Math.floor(s.pts.length / 1500)), q = v => Math.round(v * 10) / 10;
    const pts = s.pts.filter((_, i) => i % step === 0 || i === s.pts.length - 1).map(p => [q(p.x), q(p.y), Math.round((p.p ?? 0.5) * 100) / 100]);
    const mark = {id: uid(), tool: s.tool, c: s.color, w: q(s.width), pts}, home = holder(r.box || window.ThinkItSketchShapes.bounds(s.pts));
    if (home) Object.assign(mark, {on: home.id, base: {x: home.x, y: home.y, w: home.w, h: home.h}});
    host.setInk(list => [...list, mark]);
    s.path.remove();
  }
  // The shape a mark was written inside (smaller than the shape, wholly within it), if any.
  function holder(b) {
    return host.nodes().reverse().find(n => b.x >= n.x - 4 && b.y >= n.y - 4 && b.x + b.w <= n.x + n.w + 4 && b.y + b.h <= n.y + n.h + 4 && b.w * b.h < 0.6 * n.w * n.h) || null;
  }

  /* ---------- Shapes: turning the stroke into the diagram ---------- */
  function nodeAt(p, pad = 0) { return host.nodes().reverse().find(n => p.x >= n.x - pad && p.x <= n.x + n.w + pad && p.y >= n.y - pad && p.y <= n.y + n.h + pad) || null; }
  function edgeAt(p, tol) { return host.edges().find(e => e.points.some((q, i) => i && segDist(p, e.points[i - 1], q) < tol)) || null; }
  // A small "V" drawn at a connector's end: an arrowhead there.
  function arrowhead(pts) {
    if (host.mode() !== 'flow' || pts.length < 4) return false;
    const b = window.ThinkItSketchShapes.bounds(pts);
    if (Math.hypot(b.w, b.h) * k() > 80) return false;
    const a = pts[0], c = pts.at(-1), chord = dist(a, c) || 1;
    let apex = pts[0], far = 0;for (const p of pts) { const d = segDist(p, a, c);if (d > far) { far = d;apex = p; } }
    if (far < 0.35 * chord || chord * k() < 8) return false;
    const tol = 28 / k();
    for (const e of host.edges()) {
      if (e.kind === 'primary') continue;
      const s = e.points[0], t = e.points.at(-1);
      if (dist(apex, t) < tol) { if (e.heads.end === 'none') host.setEdge(e.id, {arrowEnd: 'filled'});return true; }
      if (dist(apex, s) < tol) { if (e.heads.start === 'none') host.setEdge(e.id, {arrowStart: 'filled'});return true; }
    }
    return false;
  }

  // Only a line that really bows (a quarter of its length or more) becomes a curved connector; a wobbly straight
  // line keeps ThinkIt's normal straight / right-angled route.
  function clearlyCurved(pts) {
    const a = pts[0], b = pts.at(-1), L = dist(a, b);if (L < 1) return false;
    let far = 0, side = 0;for (const p of pts) { const d = ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / L;if (Math.abs(d) > Math.abs(far)) far = d;side += Math.sign(d); }
    return Math.abs(far) > 0.25 * L && Math.abs(side) > pts.length * 0.6;
  }
  /* Flowchart shapes finished with a second stroke, the way they are drawn on paper:
     two side lines inside a box → subprocess; a curve across the top → database; a wave along the bottom → document. */
  function addOn(r, s) {
    if (host.mode() !== 'flow') return false;
    const b = r.box, n = host.nodes().reverse().find(n => b.x >= n.x - 0.1 * n.w && b.x + b.w <= n.x + n.w * 1.1 && b.y >= n.y - 0.25 * n.h && b.y + b.h <= n.y + n.h * 1.25);
    if (!n || !['process', 'subprocess', 'document', 'database', 'data'].includes(n.shape)) return false;
    let kind = null;const cy = b.y + b.h / 2, wide = b.w > 0.72 * n.w && b.x < n.x + 0.18 * n.w && b.x + b.w > n.x + 0.82 * n.w;  // edge to edge, unlike writing
    if ((r.type === 'line' || r.type === 'curve') && b.h > 0.55 * n.h && b.w < 0.25 * b.h && (b.x + b.w / 2 < n.x + 0.25 * n.w || b.x + b.w / 2 > n.x + 0.75 * n.w)) kind = 'subprocess';
    else if (wide && cy < n.y + 0.35 * n.h && b.h < 0.6 * n.h && ['curve', 'ellipse', 'roundbox', 'line'].includes(r.type) && (r.type !== 'line' || b.h > 0.08 * n.h)) kind = 'database';
    else if (wide && cy > n.y + 0.65 * n.h && b.h < 0.5 * n.h && b.h > 0.12 * n.h && (r.type === 'curve' || r.type === 'line') && waves(s.pts)) kind = 'document';
    if (!kind) return false;
    fade(s.path);
    if (n.shape !== kind && host.setShape(n.id, kind)) host.toast(`Changed to ${NAME[kind] || kind}. Two-finger tap to undo.`);
    return true;
  }
  function waves(pts) {
    let turns = 0, dir = 0;const step = Math.max(1, Math.floor(pts.length / 24));
    for (let i = step; i < pts.length; i += step) { const d = pts[i].y - pts[i - step].y;if (Math.abs(d) < 1) continue;const g = Math.sign(d);if (dir && g !== dir) turns++;dir = g; }
    return turns >= 1;
  }
  function keepWriting(s) {
    const q = v => Math.round(v * 10) / 10, home = holder(window.ThinkItSketchShapes.bounds(s.pts));
    const pts = s.pts.map(p => [q(p.x), q(p.y), Math.round((p.p ?? 0.5) * 100) / 100]);
    host.setInk(list => [...list, {id: uid(), tool: 'pen', c: prefs.pen, w: q(3.2 / k()), pts, on: home.id, base: {x: home.x, y: home.y, w: home.w, h: home.h}}]);
    s.path.remove();once('writing', 'Writing inside a shape stays as your handwriting and moves with the shape. Tap the shape twice to type a name instead.');
  }
  function act(s) {
    const r = window.ThinkItSketchShapes.classify(s.pts, {scale: k()}), tol = 18 / k();
    if (r.type === 'tap') {
      s.path.remove();
      // A tap on a shape's small buttons (add a child, collapse) presses them; a stroke starting there still draws.
      const button = s.target.closest('[data-action],[data-collapse-node]');if (button) { handOver(button, s);return; }
      const n = nodeAt(r.at), now = Date.now();
      const twice = id => { const yes = lastTap && lastTap.id === id && now - lastTap.t < 450;lastTap = yes ? null : {id, t: now};return yes; };
      if (n) { if (twice(n.id)) host.edit(n.id);else host.select(n.id);return; }
      const ed = edgeAt(r.at, 12 / k());
      if (ed) { if (twice(ed.id)) host.editEdge(ed.id);else host.selectEdge(ed.id);return; }
      lastTap = null;host.clear();return;
    }
    if ((r.type === 'line' || r.type === 'curve') && arrowhead(s.pts)) { fade(s.path);return; }
    if (r.type === 'scratch') {
      const b = r.box, inside = q => q.x >= b.x - 6 && q.x <= b.x + b.w + 6 && q.y >= b.y - 6 && q.y <= b.y + b.h + 6;
      // Only a scribble that covers a good part of a shape removes it (a zigzag letter written inside does not).
      const nodes = host.nodes().filter(n => inside({x: n.x + n.w / 2, y: n.y + n.h / 2}) && b.w * b.h > 0.35 * n.w * n.h).map(n => n.id);
      const edges = nodes.length ? [] : host.edges().filter(e => { const m = e.points[Math.floor(e.points.length / 2)], a = e.points[Math.floor((e.points.length - 1) / 2)];return inside(m) || inside({x: (a.x + m.x) / 2, y: (a.y + m.y) / 2}); }).map(e => e.id);
      if (!nodes.length && !edges.length) { fade(s.path, true);hint('Scribble over a shape or connector to remove it. For ink, use the eraser.');return; }
      fade(s.path);host.remove({nodes, edges});
      return;
    }
    if (addOn(r, s)) return;
    // Writing inside a shape (strokes smaller than the shape, wholly within it) stays as handwriting on that shape.
    if (r.type !== 'scratch' && holder(r.box)) { keepWriting(s);return; }
    if (r.type === 'line' || r.type === 'curve') {
      const a = nodeAt(r.from, tol), b = nodeAt(r.to, tol);
      if (a && b && a.id !== b.id) {
        fade(s.path);
        const id = host.connect(a.id, b.id, clearlyCurved(s.pts) && host.mode() === 'flow' ? {route: 'curve'} : null);
        if (!id) { hint('Those two are already connected.');return; }
        host.clear();
        if (host.mode() === 'flow' && host.shapeOf(a.id) === 'decision') once('decision', 'Tap the connector twice to write its answer, like "Yes" or "No".');
        return;
      }
      if (a && !b && dist(r.from, r.to) > 40 / k()) { fade(s.path);if (host.grow(a.id, r.to)) host.clear();return; }
      fade(s.path, true);hint('Draw a line from one shape to another to connect them, or out of a shape to add the next one.');
      return;
    }
    // A closed shape. Drawn over an existing shape (about the same place and size) it changes that shape's kind;
    // drawn well around shapes it selects them; elsewhere it becomes a new shape.
    const b = r.box, mode0 = host.mode(), area = q => Math.max(0, q.w) * Math.max(0, q.h);
    const overlap = n => { const x0 = Math.max(n.x, b.x), y0 = Math.max(n.y, b.y), x1 = Math.min(n.x + n.w, b.x + b.w), y1 = Math.min(n.y + n.h, b.y + b.h), i = area({w: x1 - x0, h: y1 - y0});return i / (area(n) + area(b) - i || 1); };
    const over = host.nodes().map(n => ({n, o: overlap(n)})).sort((p, q) => q.o - p.o)[0];
    if (over && over.o > 0.45) {
      fade(s.path);
      const kind = SHAPE[mode0][r.type] || SHAPE[mode0].box, was = over.n.shape;
      if (kind === was) return;
      if (host.setShape(over.n.id, kind)) host.toast(`Changed to ${NAME[kind] || 'that shape'}. Two-finger tap to undo.`);
      return;
    }
    const around = host.nodes().filter(n => n.x >= b.x - 4 && n.y >= b.y - 4 && n.x + n.w <= b.x + b.w + 4 && n.y + n.h <= b.y + b.h + 4);
    if (around.length) { fade(s.path);host.clear();around.forEach((n, i) => host.select(n.id, i > 0));if (around.length > 1) host.toast(`${around.length} shapes selected. Move them with your finger.`);return; }
    const mode = host.mode();let shape = SHAPE[mode][r.type] || SHAPE[mode].box;
    if (mode === 'mind' && r.type === 'ellipse' && !host.nodes().some(n => n.shape === 'topic')) shape = 'topic';
    const w = Math.min(560, Math.max(r.type === 'diamond' ? 110 : 90, b.w)), h = Math.min(380, Math.max(r.type === 'diamond' ? 70 : 44, b.h));
    const snap = v => Math.round(v / 4) * 4, box = {x: snap(b.x + b.w / 2 - w / 2), y: snap(b.y + b.h / 2 - h / 2), w: snap(w), h: snap(h)};
    fade(s.path);
    // Nothing is selected and no box opens, so drawing carries straight on. Write inside the shape, or tap it twice to type.
    const id = host.addShape(shape, box);
    if (id) { host.clear();once('label', `Added a ${NAME[shape] || 'shape'}. Write its name inside it, or tap it twice to type one.`); }
  }

  /* ---------- Outline view: Pencil marks in the WBS column ---------- */
  let oStroke = null, oSvg = null;
  const OUTLINE_TIP = 'Pencil in the outline: in the WBS column, draw → to indent, ← to outdent, ^ between rows to insert one, or a line across a row to delete it. Write names straight into the boxes.';
  function outlineDown(e) {
    if (!enabled || e.pointerType !== 'pen' || !host.outlineActive() || e.target.closest('input,textarea,select,button,a')) return;
    const scroll = document.getElementById('t22OutlineScroll');if (!scroll) return;
    e.preventDefault();e.stopImmediatePropagation();
    try { scroll.setPointerCapture(e.pointerId); } catch {}
    if (!oSvg) { oSvg = document.createElementNS(SVG, 'svg');oSvg.setAttribute('class', 'outline-ink'); }
    document.body.appendChild(oSvg);
    const path = document.createElementNS(SVG, 'path');oSvg.replaceChildren(path);
    oStroke = {id: e.pointerId, pts: [{x: e.clientX, y: e.clientY}], path};
  }
  function outlineMove(e) {
    if (!oStroke || e.pointerId !== oStroke.id) { if (e.pointerType === 'pen' && !e.buttons && enabled && host?.outlineActive()) once('outline', OUTLINE_TIP);return; }
    e.preventDefault();e.stopImmediatePropagation();
    const list = typeof e.getCoalescedEvents === 'function' && e.getCoalescedEvents().length ? e.getCoalescedEvents() : [e];
    oStroke.pts.push(...list.map(ev => ({x: ev.clientX, y: ev.clientY})));
    oStroke.path.setAttribute('d', 'M' + oStroke.pts.map(p => `${p.x} ${p.y}`).join('L'));
  }
  function outlineRows() { return [...document.querySelectorAll('#t22OutlineRows [data-row-id]')].map(el => ({el, r: el.getBoundingClientRect()})).filter(o => o.r.height); }
  function outlineUp(e) {
    if (!oStroke || e.pointerId !== oStroke.id) return;
    e.preventDefault();e.stopImmediatePropagation();
    const s = oStroke;oStroke = null;setTimeout(() => oSvg?.remove(), 180);
    if (e.type === 'pointercancel') return;
    const p = s.pts, a = p[0], z = p.at(-1), dx = z.x - a.x, dy = z.y - a.y, b = window.ThinkItSketchShapes.bounds(p), rows = outlineRows();
    const hit = rows.find(o => a.y >= o.r.top && a.y <= o.r.bottom) || null;
    // ^ : its tip points at the gap where the new row goes.
    let apex = a;for (const q of p) if (q.y < apex.y) apex = q;
    if (b.w > 10 && b.w < 120 && Math.abs(dy) < 18 && a.y - apex.y > 10 && z.y - apex.y > 10) {
      const above = rows.filter(o => (o.r.top + o.r.bottom) / 2 < apex.y + 4).at(-1);
      if (!above) { hint('Draw ^ just below a row to insert a new one after it.', true);return; }
      const id = host.outlineInsertAfter(above.el.dataset.rowId);
      if (id) setTimeout(() => { const input = document.querySelector(`#t22OutlineRows input[data-field="label"][data-node-id="${id}"]`);if (input) { input.focus();input.select(); } }, 80);
      return;
    }
    if (!hit) return;
    const id = hit.el.dataset.rowId;
    if (Math.abs(dx) < 8 && Math.abs(dy) < 8) { host.select(id);return; }
    if (Math.abs(dy) < Math.max(30, Math.abs(dx) * 0.35)) {
      if (dx > 200) { const name = hit.el.querySelector('input[data-field="label"]')?.value || 'the item';if (host.outlineDelete(id)) hint(`Deleted “${name}”. Two-finger tap to undo.`, true);return; }
      if (dx > 24) { host.outlineDepth(id, 1);return; }
      if (dx < -24) { host.outlineDepth(id, -1);return; }
    }
    hint('In the WBS column: → indents, ← outdents, ^ inserts a row, a line across a row deletes it.', true);
  }

  /* ---------- Swimlanes: drag an activity into another lane with the Pencil ---------- */
  let lane = null;
  const laneAt = (x, y) => [...document.querySelectorAll('#sw1Panel rect[data-sw1-lane]')].find(r => { const b = r.getBoundingClientRect();return x >= b.left && x <= b.right && y >= b.top && y <= b.bottom; }) || null;
  // The Pencil drags straight away; a finger first presses and holds (so a quick finger swipe still scrolls).
  let laneHold = null;
  function laneStart(e, g) {
    const m = g.ownerSVGElement.getScreenCTM();
    lane = {id: e.pointerId, g, node: g.dataset.sw1Id, x: e.clientX, y: e.clientY, scale: m ? m.a : 1, from: laneAt(e.clientX, e.clientY), moved: false, touch: e.pointerType === 'touch'};
    g.classList.add('sw1-dragging');once('lanes', 'Drag an activity into another lane to change who is responsible.');
  }
  function laneDown(e) {
    const g = e.target.closest?.('#sw1Panel g.sw1-activity[data-sw1-id]');
    if (!g || !host.swimlaneActive() || host.mode() !== 'flow') return;
    if (e.pointerType === 'touch') {
      clearTimeout(laneHold?.timer);
      const at = {pointerId: e.pointerId, pointerType: 'touch', clientX: e.clientX, clientY: e.clientY};
      laneHold = {id: e.pointerId, x: e.clientX, y: e.clientY, g, timer: setTimeout(() => { if (!laneHold) return;g.classList.add('sw1-holding');laneStart(at, g);laneHold = null; }, 420)};
      return;
    }
    if (e.pointerType !== 'pen' || !enabled) return;
    e.preventDefault();e.stopImmediatePropagation();
    try { g.setPointerCapture(e.pointerId); } catch {}
    laneStart(e, g);
  }
  function laneMove(e) {
    if (laneHold && e.pointerId === laneHold.id && Math.hypot(e.clientX - laneHold.x, e.clientY - laneHold.y) > 8) { clearTimeout(laneHold.timer);laneHold = null; }
    if (!lane || e.pointerId !== lane.id) return;
    e.preventDefault();e.stopImmediatePropagation();
    const dx = e.clientX - lane.x, dy = e.clientY - lane.y;if (Math.hypot(dx, dy) > 6) lane.moved = true;
    lane.g.setAttribute('transform', `translate(${dx / lane.scale} ${dy / lane.scale})`);
    const over = laneAt(e.clientX, e.clientY);document.querySelectorAll('#sw1Panel .sw1-drop').forEach(r => r !== over && r.classList.remove('sw1-drop'));
    if (over && over !== lane.from) over.classList.add('sw1-drop');
  }
  function laneUp(e) {
    if (laneHold && e.pointerId === laneHold.id) { clearTimeout(laneHold.timer);laneHold = null; }
    if (!lane || e.pointerId !== lane.id) return;
    e.preventDefault();e.stopImmediatePropagation();
    const d = lane;lane = null;d.g.removeAttribute('transform');d.g.classList.remove('sw1-dragging', 'sw1-holding');
    document.querySelectorAll('#sw1Panel .sw1-drop').forEach(r => r.classList.remove('sw1-drop'));
    if (e.type === 'pointercancel' || !d.moved) return;
    const to = laneAt(e.clientX, e.clientY);
    if (!to || to === d.from) return;
    const who = to.dataset.sw1Lane || '';
    if (host.setResponsible(d.node, who)) host.toast(who ? `Now with ${to.dataset.sw1Label || who}. Two-finger tap to undo.` : 'Now unassigned. Two-finger tap to undo.');
  }

  /* ---------- Two-finger tap: undo. Three-finger tap: redo. ---------- */
  const touches = new Map();let tap = null;
  function touchDown(e) {
    if (e.pointerType !== 'touch' || !(live() || host.outlineActive() || host.swimlaneActive())) return;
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

  /* ---------- The Pencil bar ---------- */
  const icon = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  function syncBar() {
    if (!bar) return;
    bar.classList.toggle('off', !enabled);
    bar.querySelectorAll('[data-tool]').forEach(b => b.setAttribute('aria-pressed', String(enabled && prefs.tool === b.dataset.tool)));
    const colors = bar.querySelector('.pb-colors'), tool = prefs.tool;
    colors.hidden = !enabled || !COLORS[tool];
    colors.innerHTML = COLORS[tool] ? COLORS[tool].map(c => `<button type="button" class="pb-color" data-color="${c}" aria-label="Colour ${c}" aria-pressed="${prefs[tool] === c}" style="--c:${c}"></button>`).join('') : '';
    const eye = bar.querySelector('[data-act=ink]');eye.hidden = !enabled;eye.setAttribute('aria-pressed', String(!prefs.showInk));eye.querySelector('span').textContent = prefs.showInk ? 'Hide ink' : 'Show ink';
    const power = bar.querySelector('[data-act=power]');power.setAttribute('aria-label', enabled ? 'Turn Pencil tools off' : 'Turn Pencil tools on');power.querySelector('span').textContent = enabled ? '' : 'Pencil off';
  }
  // A short guide: opens by itself the first time the Pencil touches ThinkIt, and from the ? button.
  let help = null;
  const HELP = [['Shapes', [['Draw a box, circle or diamond', 'it becomes that shape; write its name inside it, or tap it twice to type'], ['Draw a line between two shapes', 'they connect; out into space adds the next shape'], ['Draw a small V at a line\'s end', 'adds an arrowhead'], ['Scribble over something', 'removes it'], ['Draw a shape over another', 'changes its kind (words and connections stay)'], ['Add a stroke inside a box', 'two side lines: subprocess · a curve across the top: database · a wave along the bottom: document'], ['Draw around shapes', 'selects them'], ['Tap · tap twice', 'select · edit the words'], ['Press and hold, then move', 'moves a shape; near a line\'s end, drags that end to another shape'], ['Selected: drag a round handle', 'resize, reconnect an end, or move a bend']]],
    ['Pen, Highlight, Erase', [['Pen and Highlight', 'write and mark over the diagram; saved with the page'], ['Erase', 'rub out ink'], ['Hide ink', 'shows the clean diagram']]],
    ['Outline, Swimlanes, Timeline', [['Outline (WBS column)', '→ indent · ← outdent · ^ insert · line across = delete'], ['Swimlanes', 'drag an activity into another person\'s lane'], ['Timeline', 'drag an event\'s dot along the line to change its date']]],
    ['Fingers', [['One finger', 'scrolls, zooms, selects and moves; it never draws'], ['Two-finger tap', 'undo'], ['Three-finger tap', 'redo']]]];
  function toggleHelp(force) {
    if (!help) {
      help = document.createElement('div');help.className = 'pencil-help';help.setAttribute('role', 'dialog');help.setAttribute('aria-label', 'Apple Pencil in ThinkIt');
      help.innerHTML = `<header><b>Apple Pencil in ThinkIt</b><button type="button" data-act="close" aria-label="Close">×</button></header>` +
        HELP.map(([title, rows]) => `<section><h4>${title}</h4>${rows.map(([a, b]) => `<p><span>${a}</span><em>${b}</em></p>`).join('')}</section>`).join('');
      help.addEventListener('click', e => { if (e.target.closest('[data-act=close]')) toggleHelp(false); });
      bar.parentNode.append(help);
    }
    help.hidden = force === undefined ? !help.hidden : !force;help.openedAt = Date.now();
  }
  // Drawing again (after a moment to read) puts the guide away without needing the close button.
  const settleHelp = () => { if (help && !help.hidden && Date.now() - help.openedAt > 1500) help.hidden = true; };
  const firstUse = () => { try { if (localStorage.getItem('thinkit.pencil.tip.guide')) return;localStorage.setItem('thinkit.pencil.tip.guide', '1'); } catch { return; } toggleHelp(true); };
  function refreshBar() { if (bar) bar.hidden = !live(); }
  function buildBar(wrap) {
    bar = document.createElement('div');bar.className = 'pencil-bar';bar.setAttribute('role', 'toolbar');bar.setAttribute('aria-label', 'Apple Pencil tools');
    bar.innerHTML = TOOLS.map(([id, label, d]) => `<button type="button" data-tool="${id}" title="${label}">${icon(d)}<span>${label}</span></button>`).join('') +
      '<div class="pb-colors"></div><button type="button" data-act="ink" title="Show or hide ink">' + icon('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>') + '<span>Hide ink</span></button>' +
      '<button type="button" data-act="help" title="What the Pencil can do" aria-label="What the Pencil can do">' + icon('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6"/><path d="M12 17h.01"/>') + '</button>' +
      '<button type="button" data-act="power" title="Pencil tools on or off">' + icon('<path d="M12 3v8"/><path d="M6.3 7.3a8 8 0 1 0 11.4 0"/>') + '<span></span></button>';
    bar.addEventListener('click', e => {
      const b = e.target.closest('button');if (!b) return;
      if (b.dataset.tool) { enabled = true;prefs.tool = b.dataset.tool;if (prefs.tool === 'shapes') once('shapes', 'Shapes: draw a box, circle or diamond to add a shape, a line between shapes to connect them, and scribble over something to remove it. Your finger still moves and selects.'); }
      else if (b.dataset.color) prefs[prefs.tool] = b.dataset.color;
      else if (b.dataset.act === 'help') { toggleHelp();return; }
      else if (b.dataset.act === 'ink') { prefs.showInk = !prefs.showInk;paintInk(); }
      else if (b.dataset.act === 'power') { enabled = !enabled;if (!enabled) { hideHover();stroke?.path?.remove();stroke = null; } }
      save();syncBar();
    });
    wrap.append(bar);syncBar();
    // On a narrower canvas only the chosen tool keeps its name, so the bar stays clear of the zoom buttons.
    const fit = () => bar.classList.toggle('compact', wrap.clientWidth < 1100);fit();
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => requestAnimationFrame(fit)).observe(wrap);
  }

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
    const scroll = document.getElementById('t22OutlineScroll');
    if (scroll) {
      scroll.addEventListener('pointerdown', outlineDown, true);scroll.addEventListener('pointermove', outlineMove, true);
      scroll.addEventListener('pointerup', outlineUp, true);scroll.addEventListener('pointercancel', outlineUp, true);
      for (const [t, fn] of [['pointerdown', touchDown], ['pointermove', touchMove], ['pointerup', touchUp], ['pointercancel', touchUp]]) scroll.addEventListener(t, fn, true);
    }
    // Safari scrolls a panel when the Pencil moves across it, which cancels a drag or a mark. Stop that for the
    // Pencil only where it is drawing or dragging; a finger still scrolls (and a held finger drag stops scrolling).
    const stylus = e => [...(e.changedTouches || [])].some(t => t.touchType === 'stylus');
    const noPencilScroll = (el, where) => el && el.addEventListener('touchstart', e => { if (enabled && stylus(e) && where(e.target)) e.preventDefault(); }, {passive: false});
    noPencilScroll(document.getElementById('t22OutlineScroll'), t => !t.closest('input,textarea,select,button,a'));
    // On the canvas, a resting Pencil must never start Safari's text selection or its Copy / Look Up menu.
    noPencilScroll(wrap, t => !t.closest('input,textarea,select,button,a,.pencil-bar,.pencil-help'));
    noPencilScroll(document.getElementById('sw1Panel'), t => !!t.closest('g.sw1-activity'));
    document.getElementById('sw1Panel')?.addEventListener('touchmove', e => { if (lane) e.preventDefault(); }, {passive: false});
    const panel = document.getElementById('sw1Panel');
    if (panel) for (const [t, fn] of [['pointerdown', laneDown], ['pointermove', laneMove], ['pointerup', laneUp], ['pointercancel', laneUp], ['pointerdown', touchDown], ['pointermove', touchMove], ['pointerup', touchUp], ['pointercancel', touchUp]]) panel.addEventListener(t, fn, true);
    const style = document.createElement('style');
    style.textContent = `#sketchLayer .sketch-ink{fill:none;stroke:#0d7a6e;stroke-linecap:round;stroke-linejoin:round;opacity:.9}
#sketchLayer .sketch-done{transition:opacity .25s;opacity:0}
#sketchLayer .sketch-miss{stroke:#c2410c;transition:opacity .6s .1s;opacity:0}
#sketchLayer .sketch-hover{fill:#0d7a6e;opacity:.55}#sketchLayer .sketch-hover.eraser{fill:none;stroke:#5d6a69;stroke-width:1;opacity:.9}#sketchLayer .sketch-hover.highlighter{opacity:.4}
.ink-hl{fill:none;stroke-linecap:round;stroke-linejoin:round;opacity:.38;mix-blend-mode:multiply}.ink-pen{stroke:none}.ink-erasing{opacity:.15}
.sw1-dragging{opacity:.85;filter:drop-shadow(0 6px 10px rgba(0,0,0,.25))}#sw1Panel rect.sw1-drop{stroke:#0d7a6e;stroke-width:3;fill:#e3f3ef}
.pencil-help{position:absolute;left:14px;bottom:92px;z-index:7;width:min(430px,calc(100% - 28px));max-height:calc(100% - 110px);overflow:auto;background:var(--surface,#fff);border:1px solid var(--border,#d6d3cc);border-radius:14px;box-shadow:0 10px 30px rgba(0,0,0,.18);padding:12px 14px 6px;font:13px/1.35 system-ui,-apple-system,sans-serif;color:var(--ink,#17201f)}
.pencil-help[hidden]{display:none}.pencil-help header{display:flex;justify-content:space-between;align-items:center;margin-bottom:4px}.pencil-help header b{font-size:15px}.pencil-help header button{border:0;background:none;font-size:22px;line-height:1;cursor:pointer;color:inherit;padding:2px 6px}
.pencil-help h4{margin:10px 0 4px;font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:#0d7a6e}.pencil-help p{display:grid;grid-template-columns:44% 1fr;gap:10px;margin:0;padding:4px 0;border-top:1px solid var(--border,#eee)}.pencil-help p span{font-weight:600}.pencil-help p em{font-style:normal;color:var(--muted,#5d6a69)}
#canvasWrap,#canvasWrap *{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}
#canvasWrap textarea,#canvasWrap input,#canvasWrap [contenteditable=true]{-webkit-user-select:text;user-select:text}
/* More room to draw: the rows above the canvas are slimmer, and page tabs, views and levels share one row. */
.topbar{height:50px!important;min-height:50px!important}.brand-text small{display:none}.document-title-wrap{display:grid!important;grid-template-columns:auto minmax(0,1fr);column-gap:10px;row-gap:1px;align-content:center}.document-title-wrap .document-title{grid-column:1/-1}#keepitProjectSync{overflow:hidden;text-overflow:ellipsis;min-width:0}
.di-ribbon{height:42px!important;min-height:42px!important;padding-top:4px!important;padding-bottom:4px!important}
.di-ribbon-btn{flex-direction:row!important;min-height:32px!important;gap:5px!important;padding:2px 9px!important}
#diCompactRow{display:flex;align-items:center;gap:8px;min-height:38px;border-bottom:1px solid var(--border);background:var(--surface2);overflow-x:auto;scrollbar-width:none;flex:none}
#diCompactRow>*{border-bottom:0!important;background:transparent!important;min-height:36px!important;flex:none}
#diCompactRow .page-tabs{flex:0 1 auto;min-width:120px;height:36px!important;padding-top:3px}
#diCompactRow .t22-view-help{display:none}
#diCompactRow .flow-focus-bar{margin-left:auto;padding:0 10px}
.outline-ink{position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:50}.outline-ink path{fill:none;stroke:#0d7a6e;stroke-width:2.5;stroke-linecap:round;stroke-linejoin:round}
.pencil-bar{position:absolute;left:14px;bottom:44px;z-index:6;display:flex;align-items:center;gap:2px;padding:4px;border-radius:14px;border:1px solid var(--border,#d6d3cc);background:var(--surface,#fff);box-shadow:var(--shadow,0 2px 8px rgba(0,0,0,.12));font:600 12.5px/1 system-ui,-apple-system,sans-serif}
.pencil-bar button{display:flex;align-items:center;gap:5px;height:34px;min-width:34px;padding:0 10px;border:0;border-radius:10px;background:transparent;color:var(--ink,#17201f);cursor:pointer;font:inherit}
.pencil-bar button svg{width:17px;height:17px;flex:none}.pencil-bar button[aria-pressed=true]{background:#0d7a6e;color:#fff}
.pencil-bar .pb-colors{display:flex;gap:5px;padding:0 6px;border-left:1px solid var(--border,#e3ded4);border-right:1px solid var(--border,#e3ded4);margin:0 2px}
.pencil-bar .pb-colors[hidden]{display:none}
.pencil-bar .pb-color{min-width:22px!important;width:22px;height:22px!important;padding:0!important;border-radius:50%!important;background:var(--c)!important;box-shadow:inset 0 0 0 2px rgba(255,255,255,.9)}
.pencil-bar .pb-color[aria-pressed=true]{outline:2px solid #0d7a6e;outline-offset:1px}
.pencil-bar [data-act=ink][aria-pressed=true]{color:#0d7a6e}.pencil-bar [hidden]{display:none}
.pencil-bar.off button[data-tool],.pencil-bar.off [data-act=ink]{display:none}.pencil-bar.off [data-act=power]{color:#5d6a69}
.pencil-bar button{white-space:nowrap}
.pencil-bar.compact button[data-tool]:not([aria-pressed=true]) span,.pencil-bar.compact [data-act=ink] span{display:none}
.pencil-bar.compact button{padding:0 8px}`;
    document.head.append(style);
    buildBar(wrap);
    // One row for the diagram tabs, the Diagram / Outline / Swimlanes switch and the levels picker.
    const tabs = document.getElementById('pageTabs'), views = document.getElementById('t22ViewBar'), levels = document.getElementById('flowFocusBar');
    if (tabs && views && !document.getElementById('diCompactRow')) { const row = document.createElement('div');row.id = 'diCompactRow';tabs.before(row);row.append(tabs, views);if (levels) row.append(levels); }
    host.afterRender = paintInk;paintInk();
    // For prints and exports: the same ink with its look written on each mark (no page styles there).
    host.inkVisible = () => prefs.showInk;
    host.inkElement = k => { const el = inkPath(k), at = placement(k);el.removeAttribute('class');if (at.t) el.setAttribute('transform', at.t);if (!at.ok) el.setAttribute('display', 'none');
      if (k.tool === 'highlighter') el.setAttribute('style', `fill:none;stroke:${k.c};stroke-width:${k.w};stroke-linecap:round;stroke-linejoin:round;opacity:.38;mix-blend-mode:multiply`);
      else el.setAttribute('style', `fill:${k.c};stroke:none`);
      return el; };
    refreshBar();setInterval(refreshBar, 700);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);else start();
})();
