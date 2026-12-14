// KeepIt document scanner: image processing (no DOM). Finds a page in a photo,
// straightens it (perspective correction), cleans it up, and writes a PDF.
// Pure functions over {data:Uint8ClampedArray(RGBA), width, height}.

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export function grayOf({ data, width, height }) {
  const g = new Float32Array(width * height);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = 0.299 * data[j] + 0.587 * data[j + 1] + 0.114 * data[j + 2];
  return g;
}

function downsample(g, w, h, f) {
  if (f <= 1) return { g, w, h };
  const W = Math.floor(w / f), H = Math.floor(h / f), out = new Float32Array(W * H), n = f * f;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let s = 0;
    for (let dy = 0; dy < f; dy++) { const r = (y * f + dy) * w + x * f; for (let dx = 0; dx < f; dx++) s += g[r + dx]; }
    out[y * W + x] = s / n;
  }
  return { g: out, w: W, h: H };
}

function blur(g, w, h, r) {
  const t = new Float32Array(g.length), o = new Float32Array(g.length), n = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const row = y * w; let s = 0;
    for (let k = -r; k <= r; k++) s += g[row + clamp(k, 0, w - 1)];
    for (let x = 0; x < w; x++) { t[row + x] = s / n; s += g[row + clamp(x + r + 1, 0, w - 1)] - g[row + clamp(x - r, 0, w - 1)]; }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += t[clamp(k, 0, h - 1) * w + x];
    for (let y = 0; y < h; y++) { o[y * w + x] = s / n; s += t[clamp(y + r + 1, 0, h - 1) * w + x] - t[clamp(y - r, 0, h - 1) * w + x]; }
  }
  return o;
}

function sobel(g, w, h) {
  const gx = new Float32Array(w * h), gy = new Float32Array(w * h), mag = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const a = g[i - w - 1], b = g[i - w], c = g[i - w + 1], d = g[i - 1], f = g[i + 1], p = g[i + w - 1], q = g[i + w], r = g[i + w + 1];
    const sx = c + 2 * f + r - a - 2 * d - p, sy = p + 2 * q + r - a - 2 * b - c;
    gx[i] = sx; gy[i] = sy; mag[i] = Math.hypot(sx, sy);
  }
  return { gx, gy, mag };
}

function otsu(g) {
  const hist = new Float64Array(256);
  for (let i = 0; i < g.length; i++) hist[clamp(g[i] | 0, 0, 255)]++;
  let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 0, t = 128;
  for (let i = 0; i < 256; i++) {
    wB += hist[i]; if (!wB) continue;
    const wF = g.length - wB; if (!wF) break;
    sumB += i * hist[i];
    const mB = sumB / wB, mF = (sum - sumB) / wF, v = wB * wF * (mB - mF) ** 2;
    if (v > best) { best = v; t = i; }
  }
  return t;
}

function percentile(arr, p) {
  const step = Math.max(1, Math.floor(arr.length / 40000)), s = [];
  for (let i = 0; i < arr.length; i += step) s.push(arr[i]);
  s.sort((a, b) => a - b);
  return s[clamp(Math.floor(p * (s.length - 1)), 0, s.length - 1)] || 0;
}

function morph(mask, w, h, grow) { // 3x3 dilate (grow) or erode
  const t = new Uint8Array(mask.length), o = new Uint8Array(mask.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, a = mask[i], l = x > 0 ? mask[i - 1] : a, r = x < w - 1 ? mask[i + 1] : a;
    t[i] = grow ? (a | l | r) : (a & l & r);
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, a = t[i], u = y > 0 ? t[i - w] : a, d = y < h - 1 ? t[i + w] : a;
    o[i] = grow ? (a | u | d) : (a & u & d);
  }
  return o;
}

function components(mask, w, h, minArea) {
  const labels = new Int32Array(w * h), comps = [], stack = [];
  let next = 0;
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || labels[s]) continue;
    const id = ++next; let area = 0; labels[s] = id; stack.push(s);
    while (stack.length) {
      const i = stack.pop(); area++;
      const x = i % w, y = (i - x) / w;
      if (x > 0 && mask[i - 1] && !labels[i - 1]) { labels[i - 1] = id; stack.push(i - 1); }
      if (x < w - 1 && mask[i + 1] && !labels[i + 1]) { labels[i + 1] = id; stack.push(i + 1); }
      if (y > 0 && mask[i - w] && !labels[i - w]) { labels[i - w] = id; stack.push(i - w); }
      if (y < h - 1 && mask[i + w] && !labels[i + w]) { labels[i + w] = id; stack.push(i + w); }
    }
    if (area >= minArea) comps.push({ id, area });
  }
  comps.sort((a, b) => b.area - a.area);
  return { labels, comps };
}

function boundary(labels, w, h, id) {
  const pts = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (labels[i] !== id) continue;
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1 || labels[i - 1] !== id || labels[i + 1] !== id || labels[i - w] !== id || labels[i + w] !== id) pts.push([x + 0.5, y + 0.5]);
  }
  return pts;
}

const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

export function convexHull(points) {
  const p = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

const tri = (a, b, c) => Math.abs(cross(a, b, c)) / 2;

export function maxAreaQuad(hull) {
  let P = hull;
  if (P.length > 72) { const step = P.length / 72; P = Array.from({ length: 72 }, (_, i) => hull[Math.floor(i * step)]); }
  const n = P.length; if (n < 4) return null;
  let best = 0, quad = null;
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    let a1 = 0, k1 = -1, a2 = 0, k2 = -1;
    for (let k = i + 1; k < j; k++) { const a = tri(P[i], P[k], P[j]); if (a > a1) { a1 = a; k1 = k; } }
    for (let k = j + 1; k < i + n; k++) { const a = tri(P[j], P[k % n], P[i]); if (a > a2) { a2 = a; k2 = k % n; } }
    if (k1 >= 0 && k2 >= 0 && a1 + a2 > best) { best = a1 + a2; quad = [P[i], P[k1], P[j], P[k2]]; }
  }
  return quad && orderQuad(quad);
}

// Order corners: top-left, top-right, bottom-right, bottom-left (clockwise on screen).
export function orderQuad(q) {
  const cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4;
  const s = q.map(p => [p[0], p[1]]).sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  let start = 0; for (let i = 1; i < 4; i++) if (s[i][0] + s[i][1] < s[start][0] + s[start][1]) start = i;
  return [0, 1, 2, 3].map(i => s[(start + i) % 4]);
}

export function quadArea(q) {
  let a = 0; for (let i = 0; i < 4; i++) { const p = q[i], r = q[(i + 1) % 4]; a += p[0] * r[1] - r[0] * p[1]; }
  return Math.abs(a) / 2;
}

export function isReasonableQuad(q) {
  if (!q || q.length !== 4) return false;
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[(i + 3) % 4], b = q[i], c = q[(i + 1) % 4], z = cross(a, b, c);
    if (!z) return false;
    if (sign && Math.sign(z) !== sign) return false;
    sign = Math.sign(z);
    const v1 = [a[0] - b[0], a[1] - b[1]], v2 = [c[0] - b[0], c[1] - b[1]];
    const ang = Math.acos(clamp((v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(...v1) * Math.hypot(...v2)), -1, 1)) * 180 / Math.PI;
    if (ang < 35 || ang > 145) return false;
  }
  return true;
}

// How strongly each side lies on one consistent edge. Signed gradient across the
// side must keep the same direction (paper vs. table); text and noise flip sign
// and cancel out. The weakest side counts as much as the average.
function edgeScore(q, gx, gy, w, h, norm) {
  const sides = [];
  for (let s = 0; s < 4; s++) {
    const a = q[s], b = q[(s + 1) % 4], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len;
    let sum = 0, n = 0;
    for (let t = 0.08; t <= 0.92; t += 0.03) {
      const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
      let m = 0;
      for (let d = -2; d <= 2; d++) {
        const xx = Math.round(x + nx * d), yy = Math.round(y + ny * d);
        if (xx < 1 || yy < 1 || xx >= w - 1 || yy >= h - 1) continue;
        const i = yy * w + xx, v = gx[i] * nx + gy[i] * ny;
        if (Math.abs(v) > Math.abs(m)) m = v;
      }
      sum += clamp(m / norm, -1, 1); n++;
    }
    sides.push(n ? Math.abs(sum) / n : 0);
  }
  const mean = sides.reduce((x, y) => x + y, 0) / 4;
  return 0.5 * mean + 0.5 * Math.min(...sides);
}

function lineFit(pts) {
  let mx = 0, my = 0; for (const p of pts) { mx += p[0]; my += p[1]; } mx /= pts.length; my /= pts.length;
  let sxx = 0, syy = 0, sxy = 0; for (const p of pts) { const dx = p[0] - mx, dy = p[1] - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
  const th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  return { x: mx, y: my, dx: Math.cos(th), dy: Math.sin(th) };
}

function intersect(l1, l2) {
  const det = l1.dx * l2.dy - l1.dy * l2.dx;
  if (Math.abs(det) < 1e-6) return null;
  const t = ((l2.x - l1.x) * l2.dy - (l2.y - l1.y) * l2.dx) / det;
  return [l1.x + l1.dx * t, l1.y + l1.dy * t];
}

// Snap each side of a rough quad to the strongest nearby edge, then re-intersect.
function refineQuad(q, gx, gy, mag, w, h) {
  const diag = Math.hypot(w, h), R = Math.max(5, Math.round(diag * 0.022)), lines = [];
  for (let s = 0; s < 4; s++) {
    const a = q[s], b = q[(s + 1) % 4], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len, pts = [];
    for (let t = 0.1; t <= 0.9; t += 0.8 / 40) {
      const x0 = a[0] + (b[0] - a[0]) * t, y0 = a[1] + (b[1] - a[1]) * t;
      let best = 0, bx = 0, by = 0;
      for (let d = -R; d <= R; d++) {
        const x = Math.round(x0 + nx * d), y = Math.round(y0 + ny * d);
        if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) continue;
        const i = y * w + x, v = Math.abs(gx[i] * nx + gy[i] * ny);
        if (v > best) { best = v; bx = x; by = y; }
      }
      if (best > 0) pts.push([bx, by, best]);
    }
    if (pts.length < 8) return null;
    const strong = percentile(Float32Array.from(pts.map(p => p[2])), 0.5) * 0.5;
    let use = pts.filter(p => p[2] >= strong);
    let line = lineFit(use);
    for (let it = 0; it < 2; it++) {
      const res = use.map(p => Math.abs((p[0] - line.x) * -line.dy + (p[1] - line.y) * line.dx));
      const med = percentile(Float32Array.from(res), 0.5);
      const keep = use.filter((_, i) => res[i] <= Math.max(1.5, med * 2.5));
      if (keep.length < 6) break;
      use = keep; line = lineFit(use);
    }
    lines.push(line);
  }
  const out = [];
  for (let s = 0; s < 4; s++) { const p = intersect(lines[(s + 3) % 4], lines[s]); if (!p) return null; out.push(p); }
  const limit = diag * 0.05;
  for (let i = 0; i < 4; i++) if (Math.hypot(out[i][0] - q[i][0], out[i][1] - q[i][1]) > limit) return null;
  return isReasonableQuad(out) ? orderQuad(out) : null;
}

// Finds the page in a photo. Returns corners in the image's pixel coordinates
// (TL, TR, BR, BL), found=false with a default inset rectangle when unsure.
export function detectDocument(image) {
  const { width: W, height: H } = image;
  const fallback = [[W * 0.06, H * 0.06], [W * 0.94, H * 0.06], [W * 0.94, H * 0.94], [W * 0.06, H * 0.94]];
  const full = blur(grayOf(image), W, H, 1);
  const f = Math.max(1, Math.round(Math.max(W, H) / 420));
  const { g, w, h } = downsample(full, W, H, f);
  const bg = blur(blur(g, w, h, 2), w, h, 2);
  const { gx, gy, mag } = sobel(bg, w, h);
  const norm = Math.max(1, percentile(mag, 0.985));
  const total = w * h, minArea = total * 0.08, candidates = [];
  const consider = mask => {
    const { labels, comps } = components(mask, w, h, minArea);
    for (const c of comps.slice(0, 3)) {
      const q = maxAreaQuad(convexHull(boundary(labels, w, h, c.id)));
      if (q && isReasonableQuad(q)) candidates.push(q);
    }
  };
  const t = otsu(bg), bright = new Uint8Array(total), dark = new Uint8Array(total);
  for (let i = 0; i < total; i++) { bright[i] = bg[i] > t ? 1 : 0; dark[i] = bright[i] ? 0 : 1; }
  consider(morph(morph(bright, w, h, false), w, h, true));
  consider(morph(morph(dark, w, h, false), w, h, true));
  // Region enclosed by edges: everything not reachable from the photo border.
  const thr = Math.max(percentile(mag, 0.8), norm * 0.18);
  let edges = new Uint8Array(total); for (let i = 0; i < total; i++) edges[i] = mag[i] > thr ? 1 : 0;
  edges = morph(edges, w, h, true);
  const outside = new Uint8Array(total), stack = [];
  const seed = i => { if (!edges[i] && !outside[i]) { outside[i] = 1; stack.push(i); } };
  for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
  while (stack.length) {
    const i = stack.pop(), x = i % w;
    if (x > 0) seed(i - 1); if (x < w - 1) seed(i + 1); if (i >= w) seed(i - w); if (i < total - w) seed(i + w);
  }
  const inside = new Uint8Array(total); for (let i = 0; i < total; i++) inside[i] = outside[i] ? 0 : 1;
  consider(morph(inside, w, h, false));
  const scored = [];
  for (const q of candidates) {
    const areaFrac = quadArea(q) / total, m = Math.min(w, h) * 0.025;
    if (q.every(p => (p[0] < m || p[0] > w - m) && (p[1] < m || p[1] > h - m))) continue; // the photo frame, not a page
    const s = edgeScore(q, gx, gy, w, h, norm) * (0.4 + 0.6 * Math.sqrt(areaFrac));
    if (globalThis.SCAN_DEBUG) console.log(q.map(p => p.map(Math.round)), areaFrac.toFixed(2), s.toFixed(2));
    scored.push({ q, s, areaFrac });
  }
  // A block of text on the page also has edges; prefer the largest outline that
  // is nearly as convincing as the best one.
  const top = Math.max(0, ...scored.map(c => c.s));
  const pick = scored.filter(c => c.s >= top * 0.72).sort((a, b) => b.areaFrac - a.areaFrac)[0];
  const best = pick?.q, bestScore = pick?.s || 0;
  if (!best || bestScore < 0.18) return { quad: fallback, found: false, score: bestScore };
  let quad = best.map(p => [(p[0]) * f, (p[1]) * f]);
  const fs = sobel(full, W, H), refined = refineQuad(quad, fs.gx, fs.gy, fs.mag, W, H);
  if (refined) quad = refined;
  quad = quad.map(p => [clamp(p[0], 0, W), clamp(p[1], 0, H)]);
  return { quad, found: true, score: bestScore };
}

// Homography mapping output rectangle (0..w, 0..h) onto the quad.
export function homography(quad, w, h) {
  const src = [[0, 0], [w, 0], [w, h], [0, h]], A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = quad[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  for (let c = 0; c < 8; c++) { // Gaussian elimination with partial pivoting
    let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
    for (let r = 0; r < 8; r++) if (r !== c) {
      const k = A[r][c] / A[c][c];
      for (let k2 = c; k2 < 8; k2++) A[r][k2] -= k * A[c][k2];
      b[r] -= k * b[c];
    }
  }
  return [...b.map((v, i) => v / A[i][i]), 1];
}

// True width:height of the page, recovered from the perspective of a camera
// whose optical centre is the photo centre (Zhang & He, whiteboard scanning).
export function pageRatio(quad, imageW, imageH) {
  const c = [imageW / 2, imageH / 2], [tl, tr, br, bl] = quad.map(p => [p[0] - c[0], p[1] - c[1], 1]);
  const X = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const D = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const m1 = tl, m2 = tr, m3 = bl, m4 = br;
  const k2 = D(X(m1, m4), m3) / D(X(m2, m4), m3), k3 = D(X(m1, m4), m2) / D(X(m3, m4), m2);
  const n2 = m2.map((v, i) => k2 * v - m1[i]), n3 = m3.map((v, i) => k3 * v - m1[i]);
  if (![k2, k3, ...n2, ...n3].every(Number.isFinite)) return null;
  const diag = Math.hypot(imageW, imageH);
  let f2 = -(n2[0] * n3[0] + n2[1] * n3[1]) / (n2[2] * n3[2]);
  // When an edge pair is parallel in the photo the lens can't be measured;
  // assume a phone's standard wide camera (about 0.75 x the photo diagonal).
  if (!(Number.isFinite(f2) && f2 > (diag * 0.3) ** 2 && f2 < (diag * 3) ** 2)) f2 = (diag * 0.75) ** 2;
  const r = Math.sqrt((n2[0] ** 2 + n2[1] ** 2) / f2 + n2[2] ** 2) / Math.sqrt((n3[0] ** 2 + n3[1] ** 2) / f2 + n3[2] ** 2);
  return Number.isFinite(r) && r > 0.1 && r < 10 ? r : null;
}

export function outputSize(quad, maxSide = 2400, imageW, imageH) {
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let w = Math.max(d(quad[0], quad[1]), d(quad[3], quad[2])), h = Math.max(d(quad[0], quad[3]), d(quad[1], quad[2]));
  const r = imageW && imageH ? pageRatio(quad, imageW, imageH) : null;
  if (r) { if (w / h < r) w = h * r; else h = w / r; }
  const s = Math.min(1, maxSide / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * s)), height: Math.max(1, Math.round(h * s)) };
}

// Straightens the quad region into a width x height image (bilinear sampling).
export function warpPerspective(image, quad, width, height) {
  const { data: s, width: W, height: H } = image, out = new Uint8ClampedArray(width * height * 4);
  const m = homography(quad, width, height);
  for (let y = 0; y < height; y++) {
    const yy = y + 0.5;
    for (let x = 0; x < width; x++) {
      const xx = x + 0.5, z = m[6] * xx + m[7] * yy + m[8];
      let u = (m[0] * xx + m[1] * yy + m[2]) / z - 0.5, v = (m[3] * xx + m[4] * yy + m[5]) / z - 0.5;
      u = clamp(u, 0, W - 1.001); v = clamp(v, 0, H - 1.001);
      const x0 = u | 0, y0 = v | 0, fx = u - x0, fy = v - y0, i = (y0 * W + x0) * 4, j = i + W * 4, o = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) {
        const top = s[i + c] + (s[i + 4 + c] - s[i + c]) * fx, bot = s[j + c] + (s[j + 4 + c] - s[j + c]) * fx;
        out[o + c] = top + (bot - top) * fy;
      }
      out[o + 3] = 255;
    }
  }
  return { data: out, width, height };
}

export function rotate90(image, turns) {
  turns = ((turns % 4) + 4) % 4;
  if (!turns) return image;
  const { data, width: w, height: h } = image, W = turns % 2 ? h : w, H = turns % 2 ? w : h, out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [X, Y] = turns === 1 ? [h - 1 - y, x] : turns === 2 ? [w - 1 - x, h - 1 - y] : [y, w - 1 - x];
    const i = (y * w + x) * 4, o = (Y * W + X) * 4;
    out[o] = data[i]; out[o + 1] = data[i + 1]; out[o + 2] = data[i + 2]; out[o + 3] = 255;
  }
  return { data: out, width: W, height: H };
}

export const MODES = Object.freeze({ color: 'Colour', gray: 'Greyscale', bw: 'Black & white', original: 'Original' });

// Paper-white estimate per block, so shadows and uneven light are removed.
function whiteMap(data, w, h) {
  const B = Math.max(16, Math.round(Math.max(w, h) / 40)), gw = Math.ceil(w / B), gh = Math.ceil(h / B);
  const lum = new Float32Array(gw * gh), rgb = new Float32Array(gw * gh * 3);
  for (let by = 0; by < gh; by++) for (let bx = 0; bx < gw; bx++) {
    const hist = new Uint32Array(256), x1 = Math.min(w, bx * B + B), y1 = Math.min(h, by * B + B);
    let n = 0;
    for (let y = by * B; y < y1; y += 2) for (let x = bx * B; x < x1; x += 2) {
      const i = (y * w + x) * 4; hist[(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) | 0]++; n++;
    }
    let acc = 0, t = 255; for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc >= n * 0.1) { t = v; break; } }
    let r = 0, g = 0, b = 0, c = 0;
    for (let y = by * B; y < y1; y += 2) for (let x = bx * B; x < x1; x += 2) {
      const i = (y * w + x) * 4;
      if (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2] >= t) { r += data[i]; g += data[i + 1]; b += data[i + 2]; c++; }
    }
    const k = by * gw + bx; rgb[k * 3] = r / c; rgb[k * 3 + 1] = g / c; rgb[k * 3 + 2] = b / c; lum[k] = t;
  }
  // Blocks that are mostly ink or photo borrow the brightest neighbouring paper.
  for (let pass = 0; pass < 3; pass++) {
    const copy = rgb.slice(), l2 = lum.slice();
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      const k = y * gw + x; let bk = k;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const yy = y + dy, xx = x + dx; if (yy < 0 || xx < 0 || yy >= gh || xx >= gw) continue;
        if (l2[yy * gw + xx] > l2[bk]) bk = yy * gw + xx;
      }
      if (l2[k] < l2[bk] * 0.82) { lum[k] = l2[bk]; for (let c = 0; c < 3; c++) rgb[k * 3 + c] = copy[bk * 3 + c]; }
    }
  }
  for (let pass = 0; pass < 2; pass++) {
    const copy = rgb.slice();
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) for (let c = 0; c < 3; c++) {
      let s = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const yy = y + dy, xx = x + dx; if (yy < 0 || xx < 0 || yy >= gh || xx >= gw) continue;
        s += copy[(yy * gw + xx) * 3 + c]; n++;
      }
      rgb[(y * gw + x) * 3 + c] = Math.max(40, s / n);
    }
  }
  return { rgb, gw, gh, B };
}

export function enhance(image, mode = 'color') {
  const { data, width: w, height: h } = image, out = new Uint8ClampedArray(data.length);
  if (mode === 'original') { out.set(data); return { data: out, width: w, height: h }; }
  const { rgb, gw, gh, B } = whiteMap(data, w, h), curve = new Uint8ClampedArray(256), bw = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) {
    curve[v] = 255 * Math.pow(v / 255, 1.45);
    bw[v] = v < 150 ? 0 : v > 205 ? 255 : (v - 150) / 55 * 255;
  }
  for (let y = 0; y < h; y++) {
    const gyf = clamp((y + 0.5) / B - 0.5, 0, gh - 1), gy0 = gyf | 0, gy1 = Math.min(gh - 1, gy0 + 1), fy = gyf - gy0;
    for (let x = 0; x < w; x++) {
      const gxf = clamp((x + 0.5) / B - 0.5, 0, gw - 1), gx0 = gxf | 0, gx1 = Math.min(gw - 1, gx0 + 1), fx = gxf - gx0;
      const a = (gy0 * gw + gx0) * 3, b = (gy0 * gw + gx1) * 3, c = (gy1 * gw + gx0) * 3, d = (gy1 * gw + gx1) * 3, i = (y * w + x) * 4;
      const n = [0, 0, 0];
      for (let k = 0; k < 3; k++) {
        const top = rgb[a + k] + (rgb[b + k] - rgb[a + k]) * fx, bot = rgb[c + k] + (rgb[d + k] - rgb[c + k]) * fx;
        n[k] = clamp(data[i + k] / (top + (bot - top) * fy) * 255, 0, 255) | 0;
      }
      if (mode === 'color') { out[i] = curve[n[0]]; out[i + 1] = curve[n[1]]; out[i + 2] = curve[n[2]]; }
      else {
        const l = (0.299 * n[0] + 0.587 * n[1] + 0.114 * n[2]) | 0, v = mode === 'bw' ? bw[l] : curve[l];
        out[i] = out[i + 1] = out[i + 2] = v;
      }
      out[i + 3] = 255;
    }
  }
  return { data: out, width: w, height: h };
}

// Minimal PDF: one JPEG image per page, long side 842 pt (A4 height).
export function buildPdf(pages, { title = 'Scanned document' } = {}) {
  if (!pages.length) throw Error('Scan at least one page.');
  const enc = new TextEncoder(), chunks = [], offsets = [];
  let pos = 0;
  const push = x => { const b = typeof x === 'string' ? enc.encode(x) : x; chunks.push(b); pos += b.length; };
  const obj = (n, body) => { offsets[n] = pos; push(n + ' 0 obj\n'); for (const part of [].concat(body)) push(part); push('\nendobj\n'); };
  const esc = s => String(s).replace(/[^\x20-\x7e]/g, '').replace(/[\\()]/g, m => '\\' + m).slice(0, 200);
  push('%PDF-1.4\n'); push(new Uint8Array([37, 226, 227, 207, 211, 10]));
  const kids = pages.map((_, i) => (4 + i * 3) + ' 0 R').join(' ');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  obj(3, `<< /Title (${esc(title)}) /Producer (KeepIt scanner) >>`);
  pages.forEach((p, i) => {
    const n = 4 + i * 3, s = 842 / Math.max(p.width, p.height), pw = +(p.width * s).toFixed(2), ph = +(p.height * s).toFixed(2);
    const content = `q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q`;
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 ${n + 1} 0 R >> >> /Contents ${n + 2} 0 R >>`);
    obj(n + 1, [`<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.bytes.length} >>\nstream\n`, p.bytes, '\nendstream']);
    obj(n + 2, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  });
  const count = 4 + pages.length * 3, xref = pos;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let i = 1; i < count; i++) push(String(offsets[i]).padStart(10, '0') + ' 00000 n \n');
  push(`trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(pos); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

export function scanFileName(date = new Date(), ext = 'pdf') {
  const p = n => String(n).padStart(2, '0');
  return `Scan ${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())} ${p(date.getHours())}.${p(date.getMinutes())}.${ext}`;
}
