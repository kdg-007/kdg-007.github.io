/* ThinkIt sketch shapes: tells what one Pencil stroke is, so a sketch can become a diagram.
   A closed stroke is a box, rounded box, circle/ellipse, diamond, slanted box or triangle; an open stroke is a
   line (straight, curved, or with an arrowhead drawn in the same stroke); a back-and-forth zigzag is a
   scribble-out; a dot is a tap. Pure functions, used by sketch-diagram.js and by the tests. */
(function (root) {
  'use strict';
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const length = p => { let L = 0; for (let i = 1; i < p.length; i++) L += dist(p[i - 1], p[i]); return L; };
  function bounds(p) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const q of p) { x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y); }
    return {x: x0, y: y0, w: x1 - x0, h: y1 - y0};
  }
  /** n points evenly spaced along the stroke. */
  function resample(p, n) {
    const L = length(p);
    if (!L) return Array.from({length: n}, () => ({x: p[0].x, y: p[0].y}));
    const step = L / (n - 1), out = [{x: p[0].x, y: p[0].y}];
    let acc = 0, prev = p[0];
    for (let i = 1; i < p.length && out.length < n; i++) {
      let cur = p[i], d = dist(prev, cur);
      while (acc + d >= step && out.length < n) {
        const t = (step - acc) / d, q = {x: prev.x + t * (cur.x - prev.x), y: prev.y + t * (cur.y - prev.y)};
        out.push(q); prev = q; d = dist(prev, cur); acc = 0;
      }
      acc += d; prev = cur;
    }
    while (out.length < n) out.push({x: p.at(-1).x, y: p.at(-1).y});
    return out;
  }
  /** Ramer–Douglas–Peucker simplification of an open polyline. */
  function simplify(p, eps) {
    if (p.length < 3) return p.slice();
    let idx = 0, max = 0;
    const a = p[0], b = p.at(-1), L = dist(a, b) || 1e-9;
    for (let i = 1; i < p.length - 1; i++) {
      const d = Math.abs((b.x - a.x) * (a.y - p[i].y) - (a.x - p[i].x) * (b.y - a.y)) / L;
      if (d > max) { max = d; idx = i; }
    }
    if (max <= eps) return [a, b];
    return [...simplify(p.slice(0, idx + 1), eps).slice(0, -1), ...simplify(p.slice(idx), eps)];
  }
  const area = p => { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a.x * b.y - b.x * a.y; } return Math.abs(s) / 2; };
  /** How often the pen doubled back on itself (turns sharper than ~115°). */
  function reversals(r, w = 3) {
    let n = 0, cool = 0;
    for (let i = w; i < r.length - w; i++) {
      if (cool) { cool--; continue; }
      const ax = r[i].x - r[i - w].x, ay = r[i].y - r[i - w].y, bx = r[i + w].x - r[i].x, by = r[i + w].y - r[i].y;
      const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
      if (la && lb && (ax * bx + ay * by) / (la * lb) < -0.42) { n++; cool = w; }
    }
    return n;
  }
  /** Corners of a closed loop: simplify from the point farthest from the start so a corner is never lost at the seam. */
  function corners(loop, eps) {
    let far = 0;
    loop.forEach((q, i) => { if (dist(q, loop[0]) > dist(loop[far], loop[0])) far = i; });
    const a = simplify([...loop.slice(0, far + 1)], eps), b = simplify([...loop.slice(far), loop[0]], eps);
    let pts = [...a.slice(0, -1), ...b.slice(0, -1)];
    // Merge corners that sit close together (a wobble, or the stroke's start and end meeting).
    const min = eps * 1.4;
    let merged = true;
    while (merged && pts.length > 2) {
      merged = false;
      for (let i = 0; i < pts.length; i++) {
        const j = (i + 1) % pts.length;
        if (dist(pts[i], pts[j]) < min) { pts[i] = {x: (pts[i].x + pts[j].x) / 2, y: (pts[i].y + pts[j].y) / 2}; pts.splice(j, 1); merged = true; break; }
      }
    }
    // Drop corners that are nearly straight (angle close to 180°).
    pts = pts.filter((q, i) => {
      const a = pts[(i - 1 + pts.length) % pts.length], c = pts[(i + 1) % pts.length];
      const ux = a.x - q.x, uy = a.y - q.y, vx = c.x - q.x, vy = c.y - q.y;
      return (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1) > -0.94;
    });
    return pts;
  }
  const axisDev = (a, b) => { const ang = Math.abs(Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI) % 90; return Math.min(ang, 90 - ang); };

  /**
   * @param {{x:number,y:number}[]} points the stroke, in diagram units
   * @param {{scale?:number}} options scale = screen pixels per diagram unit (for telling a tap from a stroke)
   */
  function classify(points, {scale = 1} = {}) {
    const pts = points.filter((q, i) => i === 0 || dist(q, points[i - 1]) > 0);
    if (pts.length < 2) return {type: 'tap', at: points[0], box: bounds(points)};
    const b = bounds(pts), diag = Math.hypot(b.w, b.h), L = length(pts);
    if (diag * scale < 12 && L * scale < 20) return {type: 'tap', at: pts[0], box: b};
    const r = resample(pts, 72), start = r[0], end = r.at(-1);
    const turns = reversals(r);
    // Closed when the end comes back near the start, or crosses back over the beginning of the stroke.
    let closeAt = -1;
    if (dist(start, end) < 0.3 * diag) closeAt = r.length - 1;
    else for (let i = Math.floor(r.length * 0.72); i < r.length; i++) if (dist(r[i], start) < 0.1 * diag) { closeAt = i; break; }
    // A scribble-out doubles back again and again; a triangle turns sharply too, but only three times and closes.
    // (A closed shape's outline is under about three times its box's diagonal; a zigzag back and forth is longer.)
    if (turns >= 3 && L > 2 * diag && (closeAt < 0 || turns >= 5 || L > 3.3 * diag)) return {type: 'scratch', box: b};
    if (closeAt < 0) {
      const straight = dist(start, end) / L;
      if (straight > 0.9) return {type: 'line', from: start, to: end, box: b};
      // An arrow in one stroke: a straight run, then a short hook back for the head.
      let far = 0;
      r.forEach((q, i) => { if (dist(q, start) > dist(r[far], start)) far = i; });
      const main = r.slice(0, far + 1);
      if (far > 8 && dist(start, r[far]) / length(main) > 0.9 && length(r.slice(far)) < 0.45 * L) return {type: 'line', from: start, to: r[far], arrow: true, box: b};
      return {type: 'curve', from: start, to: end, points: r, box: b};
    }
    if (Math.min(b.w, b.h) < 0.12 * Math.max(b.w, b.h)) return {type: 'line', from: start, to: r[Math.floor(r.length / 2)], box: b};
    return closedShape(resample(pts.slice(0, Math.max(2, Math.round((closeAt + 1) / r.length * pts.length))), 160), b);
  }

  /* A closed stroke is read the way a person would: how close the drawing comes to each corner of its box
     (a box reaches all four; a slanted box only two opposite ones; an annotation misses one; a circle, pill or
     diamond none), whether its top and bottom run flat, and whether the bottom waves (a document). */
  function features(loop, b) {
    const m = Math.min(b.w, b.h) || 1, corners = [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]];
    const c = corners.map(([x, y]) => Math.min(...loop.map(q => Math.hypot(q.x - x, q.y - y))) / m);
    const edge = (top) => { const cols = 24, out = [];
      for (let i = 1; i < cols; i++) { const x = b.x + b.w * i / cols, band = loop.filter(q => Math.abs(q.x - x) <= b.w / cols);
        if (band.length) out.push(top ? Math.min(...band.map(q => q.y)) : Math.max(...band.map(q => q.y))); else out.push(null); }
      return out; };
    const top = edge(true), bottom = edge(false);
    const flat = (vals, ref) => vals.filter(v => v !== null && Math.abs(v - ref) < 0.09 * b.h).length / vals.length;
    // Waviness of the bottom: after removing its overall tilt, does it go down and up again by a fair amount?
    const bv = bottom.slice(2, -2).map((v, i, arr) => v ?? arr[i - 1] ?? b.y + b.h), n = bv.length;
    const slope = (bv[n - 1] - bv[0]) / (n - 1), de = bv.map((v, i) => v - (bv[0] + slope * i));
    const sm = de.map((v, i) => (de[Math.max(0, i - 1)] + v + de[Math.min(n - 1, i + 1)]) / 3);
    let turns = 0, dir = 0;for (let i = 1; i < n; i++) { const d = sm[i] - sm[i - 1];if (Math.abs(d) < 0.006 * b.h) continue;const sgn = Math.sign(d);if (dir && sgn !== dir) turns++;dir = sgn; }
    const wave = (Math.max(...sm) - Math.min(...sm)) / b.h;
    // How much the sides lean, against how much the whole drawing is tilted (top and bottom edges):
    // a slanted box leans its sides but keeps top and bottom level; a tilted box tilts everything alike.
    const fit = (pts, ux, uy) => { if (pts.length < 4) return 0;const mx = pts.reduce((s, q) => s + ux(q), 0) / pts.length, my = pts.reduce((s, q) => s + uy(q), 0) / pts.length;
      let num = 0, den = 0;for (const q of pts) { num += (ux(q) - mx) * (uy(q) - my);den += (ux(q) - mx) ** 2; }return den ? Math.atan(num / den) * 180 / Math.PI : 0; };
    const midY = q => q.y > b.y + 0.2 * b.h && q.y < b.y + 0.8 * b.h, midX = q => q.x > b.x + 0.2 * b.w && q.x < b.x + 0.8 * b.w;
    const leanL = fit(loop.filter(q => q.x < b.x + 0.35 * b.w && midY(q)), q => q.y, q => q.x), leanR = fit(loop.filter(q => q.x > b.x + 0.65 * b.w && midY(q)), q => q.y, q => q.x);
    const tiltT = fit(loop.filter(q => q.y < b.y + 0.3 * b.h && midX(q)), q => q.x, q => q.y), tiltB = fit(loop.filter(q => q.y > b.y + 0.7 * b.h && midX(q)), q => q.x, q => q.y);
    const lean = Math.sign(leanL) === Math.sign(leanR) ? Math.min(Math.abs(leanL), Math.abs(leanR)) : 0, tilt = (Math.abs(tiltT) + Math.abs(tiltB)) / 2;
    return {c, topFlat: flat(top, b.y), bottomFlat: flat(bottom, b.y + b.h), wave, turns, lean, tilt};
  }
  function closedShape(loop, b0) {
    const b = bounds(loop), fill = area(loop) / (b.w * b.h || 1), f = features(loop, b), c = f.c;
    const near = c.map(v => v < 0.15), nNear = near.filter(Boolean).length, out = type => ({type, box: b0, fill, ...f});
    // Pointed shapes fill about half their box.
    if (fill < 0.68) {
      if (near[2] && near[3] && !near[0] && !near[1] || near[0] && near[1] && !near[2] && !near[3]) return out('triangle');
      if (nNear === 0) return out(c.every(v => v > 0.22) ? 'diamond' : 'ellipse');
    }
    if (near[0] && near[1] && f.wave > 0.075 && f.turns >= 2 && f.topFlat > 0.55) return out('document');
    const order = [0, 1, 2, 3].sort((i, j) => c[j] - c[i]), sc = order.map(i => c[i]);
    // A slanted box reaches two opposite corners and misses the other two by a good way.
    const leans = f.lean > 8 && f.lean - f.tilt > 5;
    if (sc[1] > 0.18 && sc[3] < 0.13 && (order[0] + order[1]) % 2 === 0 && leans) return out('slanted');
    if (f.lean > 10 && f.lean - f.tilt > 8 && sc[3] < 0.2 && sc[1] > 0.15) return out('slanted');
    // Missing every corner: rounded all round. A pill fills more of its box and runs flat along top and bottom.
    if (sc[3] >= 0.12) return out(fill < 0.79 || (fill < 0.82 && (f.topFlat + f.bottomFlat) / 2 < 0.7) ? 'ellipse' : 'roundbox');
    // Missing just one corner, clearly: an annotation (a folded or cut corner).
    if (sc[0] > 0.15 && sc[0] - sc[1] > 0.065) return out('note');
    return out('box');
  }

  const api = {classify, resample, simplify, bounds, length};
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ThinkItSketchShapes = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
