// Document scanner engine: synthetic photos only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { detectDocument, homography, warpPerspective, outputSize, pageRatio, enhance, rotate90, buildPdf, orderQuad, scanFileName } from './document-scan-engine.mjs';

function inv3(m) {
  const [a, b, c, d, e, f, g, h, i] = m, A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C;
  return [A, -(b * i - c * h), b * f - c * e, B, a * i - c * g, -(a * f - c * d), C, -(a * h - b * g), a * e - b * d].map(v => v / det);
}
let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

// Renders a "photo": textured background + an A4 page with text lines at the quad.
function scene({ W = 1200, H = 900, quad, bg = [70, 55, 40], paper = [238, 236, 228], shade = 0, noise = 18 }) {
  const pw = 210, ph = 297, m = inv3(homography(quad, pw, ph)), data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const o = (y * W + x) * 4;
    let acc = [0, 0, 0];
    for (const [sx, sy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) { // 4x supersample
      const X = x + sx, Y = y + sy, z = m[6] * X + m[7] * Y + m[8], u = (m[0] * X + m[1] * Y + m[2]) / z, v = (m[3] * X + m[4] * Y + m[5]) / z;
      let c;
      if (u >= 0 && v >= 0 && u <= pw && v <= ph) {
        const line = v > 30 && v < 270 && u > 20 && u < 190 && (v % 9) < 3 && ((u * 7 + Math.floor(v / 9) * 13) % 37) > 5;
        c = line ? [40, 40, 50] : paper;
        const k = 1 - shade * (x / W); c = c.map(ch => ch * k);
      } else c = bg.map((ch, i) => ch + 25 * Math.sin(x / 13 + i) * Math.cos(y / 29));
      acc = acc.map((s, i) => s + c[i] / 4);
    }
    const n = (rnd() - 0.5) * noise;
    data[o] = acc[0] + n; data[o + 1] = acc[1] + n; data[o + 2] = acc[2] + n; data[o + 3] = 255;
  }
  return { data, width: W, height: H };
}

const err = (a, b) => Math.max(...a.map((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1])));

const cases = {
  'tilted page on a dark desk': { quad: [[310, 90], [860, 140], [930, 820], [250, 780]] },
  'page on a light grey table': { quad: [[200, 60], [760, 40], [820, 860], [150, 820]], bg: [175, 175, 170], noise: 10 },
  'strong perspective (photo taken at an angle)': { quad: [[420, 120], [780, 120], [1050, 860], [150, 860]] },
  'rotated about 25 degrees with uneven light': { quad: [[480, 40], [960, 260], [700, 860], [210, 640]], shade: 0.35 },
  'page nearly filling the photo': { quad: [[45, 35], [1160, 50], [1170, 875], [30, 860]] },
  'receipt (long and narrow)': { quad: [[520, 30], [700, 40], [690, 880], [505, 870]], bg: [40, 60, 90] },
};
for (const [name, c] of Object.entries(cases)) {
  test('finds the page: ' + name, () => {
    const r = detectDocument(scene(c));
    assert.equal(r.found, true, 'page found (score ' + r.score.toFixed(2) + ')');
    const e = err(r.quad, c.quad);
    assert.ok(e < 1500 * 0.012, 'corners within 1.2% of the photo diagonal; worst ' + e.toFixed(1) + ' px');
  });
}

test('no page in the photo: reports not found and offers an inset frame', () => {
  const W = 400, H = 300, data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < data.length; i += 4) { const v = 90 + rnd() * 40; data[i] = data[i + 1] = data[i + 2] = v; data[i + 3] = 255; }
  const r = detectDocument({ data, width: W, height: H });
  assert.equal(r.found, false);
  assert.equal(r.quad.length, 4);
});

test('straightening produces an upright page with the right proportions', () => {
  const quad = cases['strong perspective (photo taken at an angle)'].quad, img = scene({ quad });
  const r = detectDocument(img), size = outputSize(r.quad, 1000, img.width, img.height);
  const out = warpPerspective(img, r.quad, size.width, size.height);
  // Paper fills the result: corners and the centre margin are bright.
  const at = (x, y) => out.data[(y * out.width + x) * 4];
  for (const [x, y] of [[4, 4], [out.width - 5, 4], [4, out.height - 5], [out.width - 5, out.height - 5]]) assert.ok(at(x, y) > 180, 'corner is paper');
  assert.equal(size.height > size.width, true, 'portrait');
});

test('homography maps the rectangle corners onto the quad', () => {
  const q = [[10, 20], [200, 15], [220, 300], [5, 280]], m = homography(q, 100, 140);
  const map = (x, y) => { const z = m[6] * x + m[7] * y + m[8]; return [(m[0] * x + m[1] * y + m[2]) / z, (m[3] * x + m[4] * y + m[5]) / z]; };
  assert.ok(err([map(0, 0), map(100, 0), map(100, 140), map(0, 140)], q) < 1e-6);
});

test('orderQuad returns top-left, top-right, bottom-right, bottom-left', () => {
  assert.deepEqual(orderQuad([[90, 95], [10, 5], [5, 90], [100, 10]]), [[10, 5], [100, 10], [90, 95], [5, 90]]);
});

test('clean-up whitens shaded paper and keeps ink dark', () => {
  const img = scene({ W: 600, H: 800, quad: [[0, 0], [600, 0], [600, 800], [0, 800]], shade: 0.45, noise: 6 });
  for (const mode of ['color', 'gray', 'bw']) {
    const out = enhance(img, mode), px = (x, y) => out.data[(y * 600 + x) * 4 + 1];
    assert.ok(px(580, 10) > 225, mode + ': shaded paper corner becomes white (' + px(580, 10) + ')');
    assert.ok(px(30, 10) > 225, mode + ': bright paper corner stays white');
  }
  const bw = enhance(img, 'bw');
  let ink = 0; for (let y = 100; y < 700; y++) { const v = bw.data[(y * 600 + 300) * 4]; if (v < 60) ink++; }
  assert.ok(ink > 60, 'text lines stay dark in black & white');
  assert.deepEqual(enhance(img, 'original').data, img.data);
});

test('rotate turns the page a quarter at a time', () => {
  const img = { data: new Uint8ClampedArray([1, 0, 0, 255, 2, 0, 0, 255, 3, 0, 0, 255, 4, 0, 0, 255, 5, 0, 0, 255, 6, 0, 0, 255]), width: 3, height: 2 };
  const r = rotate90(img, 1);
  assert.equal(r.width, 2); assert.equal(r.height, 3);
  assert.deepEqual([...r.data].filter((_, i) => i % 4 === 0), [4, 1, 5, 2, 6, 3]);
  assert.deepEqual(rotate90(rotate90(img, 3), 1).data, img.data);
});

test('PDF has one page per scan with a valid cross-reference table', () => {
  const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
  const pdf = buildPdf([{ bytes: fakeJpeg, width: 1240, height: 1754 }, { bytes: fakeJpeg, width: 1754, height: 1240 }], { title: 'Lease (page 1)' });
  const text = new TextDecoder('latin1').decode(pdf);
  assert.match(text, /^%PDF-1\.4/);
  assert.match(text, /\/Count 2/);
  assert.match(text, /\/Title \(Lease \\\(page 1\\\)\)/);
  assert.match(text, /\/MediaBox \[0 0 595\.26 842\]/);
  assert.match(text, /\/MediaBox \[0 0 842 595\.26\]/);
  const xref = +text.match(/startxref\n(\d+)/)[1];
  assert.equal(text.slice(xref, xref + 4), 'xref');
  const offsets = [...text.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map(m => +m[1]);
  offsets.forEach((o, i) => assert.equal(text.slice(o, o + String(i + 1).length + 6), (i + 1) + ' 0 obj', 'object ' + (i + 1) + ' offset'));
  assert.throws(() => buildPdf([]));
});

test('file name carries the date and time', () => {
  assert.equal(scanFileName(new Date(2026, 11, 14, 9, 5)), 'Scan 2026-12-14 09.05.pdf');
});

test('page proportions are recovered from a photo taken at an angle', () => {
  // A 210 x 297 mm page seen by a camera (focal 1500 px) tilted and turned.
  const f = 1500, W = 1600, H = 1200, dist = 600;
  const view = (tilt, pan) => ([x, y]) => {
    let X = x - 105, Y = (y - 148.5) * Math.cos(tilt), Z = (y - 148.5) * Math.sin(tilt);
    [X, Z] = [X * Math.cos(pan) + Z * Math.sin(pan), -X * Math.sin(pan) + Z * Math.cos(pan)];
    Z += dist; return [W / 2 + f * X / Z, H / 2 + f * Y / Z];
  };
  for (const [tilt, pan, tol] of [[35, 20, 0.01], [40, 0, 0.05], [5, 3, 0.03]]) {
    const quad = [[0, 0], [210, 0], [210, 297], [0, 297]].map(view(tilt * Math.PI / 180, pan * Math.PI / 180));
    const r = pageRatio(quad, W, H);
    assert.ok(Math.abs(r - 210 / 297) < tol, `tilt ${tilt} pan ${pan}: ratio ${r.toFixed(3)}`);
    const size = outputSize(quad, 2000, W, H);
    assert.ok(Math.abs(size.width / size.height - 210 / 297) < tol + 0.002);
  }
});
