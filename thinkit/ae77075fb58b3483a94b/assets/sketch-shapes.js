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
    if (dist(start, end) < 0.2 * diag) closeAt = r.length - 1;
    else for (let i = Math.floor(r.length * 0.72); i < r.length; i++) if (dist(r[i], start) < 0.1 * diag) { closeAt = i; break; }
    // A scribble-out doubles back again and again; a triangle turns sharply too, but only three times and closes.
    if (turns >= (closeAt < 0 ? 3 : 5) && L > 2 * diag) return {type: 'scratch', box: b};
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
    const loop = r.slice(0, closeAt + 1), fill = area(loop) / (b.w * b.h || 1);
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    const radial = loop.map(q => Math.hypot((q.x - cx) / (b.w / 2 || 1), (q.y - cy) / (b.h / 2 || 1)));
    const mean = radial.reduce((s, v) => s + v, 0) / radial.length, spread = Math.sqrt(radial.reduce((s, v) => s + (v - mean) ** 2, 0) / radial.length) / mean;
    const c = corners(loop, 0.08 * diag);
    const result = type => ({type, box: b, fill, spread, corners: c.length});
    // Measured on the loop: how much of its box it fills, and how evenly it keeps its distance from the centre
    // (a circle is even; corners stick out). Corners settle the near cases.
    if (fill < 0.62) return result(spread > 0.2 || c.length === 3 ? 'triangle' : 'diamond');
    if (spread < 0.05) return result('ellipse');
    if (spread < 0.09) return result(fill > 0.8 ? 'roundbox' : 'ellipse');
    if (fill > 0.85) return result('box');
    if (c.length === 3 && spread > 0.2) return result('triangle');
    return result('slanted');
  }

  const api = {classify, resample, simplify, bounds, length};
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ThinkItSketchShapes = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
