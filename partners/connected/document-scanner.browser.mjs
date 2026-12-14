// KeepIt document scanner screen: synthetic photos only.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFileSync, mkdirSync } from 'node:fs';
import { resolve, sep, extname } from 'node:path';

const { chromium, webkit } = createRequire(resolve('package.json'))('playwright');
const root = resolve('.'), shots = process.env.SCAN_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const server = createServer((req, res) => {
  const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
  if (pathname === '/scan.html') { res.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0"><p>KeepIt</p></body>'); return; }
  const path = resolve(root, '.' + pathname);
  if (!path.startsWith(root + sep)) { res.writeHead(403).end(); return; }
  try { res.writeHead(200, { 'Content-Type': { '.js': 'text/javascript', '.mjs': 'text/javascript' }[extname(path)] || 'application/octet-stream' }).end(readFileSync(path)); }
  catch { res.writeHead(404).end(); }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const origin = 'http://127.0.0.1:' + server.address().port;

// Draws a photo of a page on a wooden desk and hands it to the scanner's file input.
// An A4 page seen by a phone camera (focal 1600 px), tilted 28 and turned 12 degrees.
const PHOTO = [[604, 307], [1328, 262], [1331, 1120], [769, 1094]];
async function givePhoto(page, which, quad = PHOTO) {
  await page.evaluate(async ({ which, quad }) => {
    const W = 2000, H = 1500, c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.fillStyle = '#5a4330'; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 60; i++) { g.strokeStyle = `rgba(30,18,8,${0.15 + (i % 5) / 20})`; g.lineWidth = 6; g.beginPath(); g.moveTo(0, i * 27); g.bezierCurveTo(600, i * 27 + 20, 1300, i * 27 - 20, W, i * 27 + 10); g.stroke(); }
    g.fillStyle = '#efede6'; g.beginPath(); quad.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); g.closePath(); g.fill();
    // Text lines laid along the page.
    const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    g.strokeStyle = '#2b2d36'; g.lineWidth = 9;
    for (let k = 0; k < 18; k++) {
      const t = 0.12 + k * 0.042, L = lerp(quad[0], quad[3], t), R = lerp(quad[1], quad[2], t);
      const a = lerp(L, R, 0.1), b = lerp(L, R, k % 4 === 3 ? 0.55 : 0.9);
      g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke();
    }
    // A soft shadow across the right of the page.
    const sh = g.createLinearGradient(900, 0, 1600, 0); sh.addColorStop(0, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,0.25)');
    g.fillStyle = sh; g.beginPath(); quad.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); g.closePath(); g.fill();
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9));
    const input = document.querySelector(`dialog.kscan input[data-input="${which}"]`), dt = new DataTransfer();
    dt.items.add(new File([blob], 'IMG_0001.jpg', { type: 'image/jpeg' }));
    input.files = dt.files; input.dispatchEvent(new Event('change'));
  }, { which, quad });
}
const shot = async (page, name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };

try {
  for (const engine of process.env.KEEPIT_BROWSER_ENGINE === 'chromium' ? [chromium] : [chromium, webkit]) {
    const browser = await engine.launch({ headless: true });
    try {
      for (const viewport of [{ width: 1180, height: 820 }, { width: 390, height: 844 }]) {
        const page = await browser.newPage({ viewport, deviceScaleFactor: 2 });
        const errors = []; page.on('pageerror', e => errors.push(e.message));
        await page.goto(origin + '/scan.html');
        await page.evaluate(async () => {
          const m = await import('/partners/connected/document-scanner.mjs?v=2');
          window.result = m.scanDocument({ start: null }).then(f => f && f.arrayBuffer().then(b => ({ name: f.name, type: f.type, size: f.size, head: new TextDecoder('latin1').decode(new Uint8Array(b)) })));
        });
        const dialog = page.getByRole('dialog', { name: 'Scan document' });
        await dialog.waitFor();
        const tag = engine.name() + '-' + viewport.width;
        for (const name of ['Scan with camera', 'Use Camera app', 'Choose photos', 'Cancel']) {
          const box = await dialog.getByRole('button', { name, exact: true }).boundingBox();
          assert.ok(box.height >= 44 && box.width >= 44, name + ' is a touch-size button');
        }
        await shot(page, tag + '-1-start');

        // Photo in: the corners are found close to the real page corners.
        await givePhoto(page, 'camera');
        await dialog.getByText(/Drag the corners to adjust/).waitFor();
        const found = await page.evaluate(() => {
          const s = document.querySelector('.kscan-stage').getBoundingClientRect(), v = document.querySelector('.kscan-view').getBoundingClientRect();
          return [...document.querySelectorAll('.kscan-handle')].map(h => { const r = h.getBoundingClientRect(); return [(r.left + r.width / 2 - v.left) / v.width * 2000, (r.top + r.height / 2 - v.top) / v.height * 1500]; });
        });
        found.forEach((p, i) => assert.ok(Math.hypot(p[0] - PHOTO[i][0], p[1] - PHOTO[i][1]) < 30, `corner ${i} found near the page corner (${p.map(Math.round)})`));
        await shot(page, tag + '-2-corners');

        // Dragging a corner shows the magnifier and moves the corner.
        const h0 = dialog.getByRole('button', { name: /^Top-left corner/ }), b0 = await h0.boundingBox();
        await page.mouse.move(b0.x + 24, b0.y + 24); await page.mouse.down();
        await page.mouse.move(b0.x + 70, b0.y + 60, { steps: 6 });
        assert.equal(await page.locator('.kscan-loupe').isVisible(), true, 'magnifier shows while dragging');
        await shot(page, tag + '-3-loupe');
        await page.mouse.up();
        assert.equal(await page.locator('.kscan-loupe').isVisible(), false);
        const moved = await h0.boundingBox();
        assert.ok(moved.x - b0.x > 30, 'corner moved with the finger');
        // Keyboard: arrow keys nudge a corner.
        await h0.focus(); await page.keyboard.press('Shift+ArrowLeft');
        assert.ok((await h0.boundingBox()).x < moved.x - 5);
        await dialog.getByRole('button', { name: 'Find edges' }).click();
        await dialog.getByText('Edges found.').waitFor();

        // Keep: the straightened page is upright and white edge to edge.
        await dialog.getByRole('button', { name: 'Keep scan' }).click();
        await dialog.getByText(/Saved page 1/).waitFor();
        const look = await page.evaluate(async () => {
          const img = document.querySelector('.kscan-review');
          for (let i = 0; i < 100 && !(img.getAttribute('src') && img.complete && img.naturalWidth); i++) await new Promise(r => setTimeout(r, 50));
          // Read the page from the file the scanner made (not the screen), and redraw until it is really drawn.
          const bmp = await createImageBitmap(await (await fetch(img.getAttribute('src'))).blob());
          const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
          const g = c.getContext('2d', {willReadFrequently: true});
          for (let i = 0; i < 20; i++) { g.drawImage(bmp, 0, 0); if (g.getImageData(c.width >> 1, c.height >> 1, 1, 1).data[3]) break; await new Promise(r => setTimeout(r, 100)); }
          const at = (x, y) => g.getImageData(x, y, 1, 1).data[1];
          let ink = 0; for (let y = 0; y < c.height; y += 2) if (at(Math.round(c.width * 0.3), y) < 90) ink++;
          return { w: c.width, h: c.height, corners: [at(6, 6), at(c.width - 7, 6), at(6, c.height - 7), at(c.width - 7, c.height - 7)], ink };
        });
        assert.ok(look.h > look.w, 'portrait page');
        assert.ok(Math.abs(look.w / look.h - 210 / 297) < 0.05, 'A4 proportions recovered (' + (look.w / look.h).toFixed(3) + ')');
        look.corners.forEach(v => assert.ok(v > 200, 'page corner is clean paper, not desk (' + v + ')'));
        assert.ok(look.ink > 20, 'text lines kept');
        assert.equal(await dialog.getByRole('button', { name: 'Colour' }).getAttribute('aria-pressed'), 'true');
        await shot(page, tag + '-4-review');

        await dialog.getByRole('button', { name: 'Black & white' }).click();
        await page.waitForFunction(() => document.querySelector('[data-mode=bw]').getAttribute('aria-pressed') === 'true');
        assert.equal(await dialog.getByRole('button', { name: 'Black & white' }).getAttribute('aria-pressed'), 'true');
        await dialog.getByRole('button', { name: 'Rotate page' }).click();
        await page.waitForFunction(() => { const i = document.querySelector('.kscan-review'); return i.complete && i.naturalWidth > i.naturalHeight; });
        await shot(page, tag + '-5-bw-rotated');

        // Second page; then save both as one PDF.
        await givePhoto(page, 'camera', [[300, 200], [1700, 160], [1750, 1350], [260, 1300]]);
        await dialog.getByText(/Drag the corners to adjust/).waitFor();
        await dialog.getByRole('button', { name: 'Keep scan' }).click();
        await dialog.getByText(/Saved page 2/).waitFor();
        assert.equal(await dialog.getByRole('button', { name: 'Black & white' }).getAttribute('aria-pressed'), 'true', 'new pages keep the last look');
        assert.equal(await dialog.getByRole('group', { name: 'Scanned pages' }).getByRole('button').count(), 2);
        assert.equal(await dialog.getByRole('option', { name: 'Image (JPEG)' }).isDisabled(), true, 'several pages save as one PDF');
        // Crop again replaces the page rather than adding one.
        await dialog.getByRole('button', { name: 'Page 1' }).click();
        await dialog.getByRole('button', { name: 'Crop' }).click();
        await dialog.getByRole('button', { name: 'Keep scan' }).waitFor();
        await dialog.getByRole('button', { name: 'Keep scan' }).click();
        await dialog.getByText(/Saved page 1/).waitFor();
        assert.equal(await dialog.getByRole('group', { name: 'Scanned pages' }).getByRole('button').count(), 2);
        await shot(page, tag + '-6-two-pages');
        await dialog.getByRole('button', { name: 'Save 2 pages' }).click();
        const pdf = await page.evaluate(() => window.result);
        assert.match(pdf.name, /^Scan \d{4}-\d\d-\d\d \d\d\.\d\d\.pdf$/);
        assert.equal(pdf.type, 'application/pdf');
        assert.match(pdf.head, /^%PDF-1\.4/);
        assert.match(pdf.head, /\/Count 2/);
        assert.equal((pdf.head.match(/\/Subtype \/Image/g) || []).length, 2);
        assert.equal(await page.locator('dialog.kscan').count(), 0, 'scanner closed');

        // One page as an image; Cancel asks before discarding a scan.
        await page.evaluate(async () => {
          const m = await import('/partners/connected/document-scanner.mjs?v=2');
          window.result = m.scanDocument({ start: null }).then(f => f && { name: f.name, type: f.type });
        });
        await givePhoto(page, 'library');
        await dialog.getByRole('button', { name: 'Keep scan' }).click();
        await dialog.getByText(/Saved page 1/).waitFor();
        page.once('dialog', d => d.dismiss());
        await dialog.getByRole('button', { name: 'Cancel' }).click();
        assert.equal(await dialog.isVisible(), true, 'kept after declining to discard');
        await dialog.getByLabel('Save as').selectOption('jpeg');
        await dialog.getByRole('button', { name: 'Save', exact: true }).click();
        const jpg = await page.evaluate(() => window.result);
        assert.equal(jpg.type, 'image/jpeg'); assert.match(jpg.name, /\.jpg$/);

        // No page in view: the scanner says so and offers corners to drag.
        await page.evaluate(async () => {
          const m = await import('/partners/connected/document-scanner.mjs?v=2');
          window.result = m.scanDocument({ start: null });
        });
        await givePhoto(page, 'camera', [[-50, -50], [2050, -50], [2050, 1550], [-50, 1550]]);
        await dialog.getByText(/Couldn’t find the page edges/).waitFor();
        await dialog.getByRole('button', { name: 'Cancel' }).click();
        assert.equal(await page.evaluate(() => window.result), null);
        assert.deepEqual(errors, []);
        await page.close();
      }
    } finally { await browser.close(); }
    console.log('DOCUMENT_SCANNER_PASS ' + engine.name());
  }
} finally { server.close(); }
