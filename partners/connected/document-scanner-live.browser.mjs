// KeepIt document scanner, live camera: a simulated camera shows a page on a
// desk (synthetic only). Checks the outline, automatic capture once steady,
// no double capture of the same page, manual shutter, and camera refusal.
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

// The simulated camera: a 1280x960 canvas stream. window.__cam.quad moves the page,
// window.__cam.quad = null shows the bare desk, window.__cam.refuse denies access.
const camera = () => {
  window.__cam = { quad: [[380, 140], [900, 170], [930, 840], [330, 810]], refuse: false, tracks: [] };
  // Replace the camera on the prototype too, so every route to it is simulated.
  const fake = async () => {
    if (window.__cam.refuse) throw new DOMException('Permission denied', 'NotAllowedError');
    const c = document.createElement('canvas'); c.width = 1280; c.height = 960;
    const g = c.getContext('2d');
    let t = 0;
    const draw = () => {
      t++;
      g.fillStyle = '#4b3a2a'; g.fillRect(0, 0, 1280, 960);
      for (let i = 0; i < 40; i++) { g.strokeStyle = 'rgba(25,15,5,.25)'; g.lineWidth = 5; g.beginPath(); g.moveTo(0, i * 25); g.bezierCurveTo(400, i * 25 + 14, 900, i * 25 - 14, 1280, i * 25 + 6); g.stroke(); }
      const q = window.__cam.quad;
      if (q) {
        const j = (t % 2) * 0.6; // a hand never holds perfectly still
        g.fillStyle = '#efede6'; g.beginPath(); q.forEach((p, i) => i ? g.lineTo(p[0] + j, p[1]) : g.moveTo(p[0] + j, p[1])); g.closePath(); g.fill();
        const lerp = (a, b, s) => [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s];
        g.strokeStyle = '#2b2d36'; g.lineWidth = 6;
        for (let k = 0; k < 16; k++) {
          const s = 0.12 + k * 0.048, L = lerp(q[0], q[3], s), R = lerp(q[1], q[2], s);
          g.beginPath(); g.moveTo(...lerp(L, R, 0.1)); g.lineTo(...lerp(L, R, k % 4 === 3 ? 0.5 : 0.9)); g.stroke();
        }
      }
    };
    draw(); setInterval(draw, 66);
    const stream = c.captureStream(15);
    window.__cam.tracks.push(...stream.getTracks());
    return stream;
  };
  if (window.MediaDevices) MediaDevices.prototype.getUserMedia = fake;
  navigator.mediaDevices ??= {};
  try { navigator.mediaDevices.getUserMedia = fake; } catch {}
};
const shot = async (page, name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const doneCount = async dialog => +((await dialog.getByRole('button', { name: /^Done/ }).textContent()).match(/\d+/)?.[0] || 0);

try {
  for (const engine of process.env.KEEPIT_BROWSER_ENGINE === 'chromium' ? [chromium] : [chromium, webkit]) {
    const browser = await engine.launch({ headless: true });
    try {
      const page = await browser.newPage({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2 });
      const errors = []; page.on('pageerror', e => errors.push(e.message));
      await page.addInitScript(camera);
      await page.goto(origin + '/scan.html');
      const open = start => page.evaluate(async start => {
        const m = await import('/partners/connected/document-scanner.mjs?v=2');
        window.result = m.scanDocument({ start }).then(f => f && f.arrayBuffer().then(b => ({ name: f.name, type: f.type, head: new TextDecoder('latin1').decode(new Uint8Array(b)) })));
      }, start);
      await open('live');
      const dialog = page.getByRole('dialog', { name: 'Scan document' }), tag = engine.name();
      await dialog.getByRole('button', { name: 'Take picture' }).waitFor({ timeout: 10000 }).catch(async e => { throw Error('Live camera did not open; scanner said: ' + await dialog.locator('.kscan-status').textContent() + ' (' + await page.locator('dialog.kscan').getAttribute('data-camera') + ')', { cause: e }); });
      for (const name of ['Take picture', 'Automatic capture', 'Done', 'Camera app', 'Photos']) assert.equal(await dialog.getByRole('button', { name, exact: true }).isVisible(), true, name + ' button shown');
      assert.equal(await dialog.getByRole('button', { name: 'Automatic capture' }).getAttribute('aria-pressed'), 'true');

      // The outline follows the page, then the picture is taken by itself.
      await page.waitForFunction(() => document.querySelector('.kscan-quad polygon').getAttribute('points'));
      await shot(page, tag + '-live-1-outline');
      await dialog.getByText(/Page 1 saved/).waitFor({ timeout: 20000 });
      assert.equal(await doneCount(dialog), 1);
      await shot(page, tag + '-live-2-captured');

      // The same page is not taken twice.
      await page.waitForTimeout(2500);
      assert.equal(await doneCount(dialog), 1, 'same page not captured again');
      await dialog.getByText(/Got it\. Show the next page/).waitFor();

      // Swapping pages (the page leaves the view for a moment): the next one is taken too.
      await page.evaluate(() => { window.__cam.quad = null; });
      await page.waitForTimeout(700);
      await page.evaluate(() => { window.__cam.quad = [[370, 150], [890, 160], [935, 845], [325, 815]]; });
      await dialog.getByText(/Page 2 saved/).waitFor({ timeout: 20000 });

      // Automatic capture off: the shutter takes the page.
      await dialog.getByRole('button', { name: 'Automatic capture' }).click();
      assert.equal(await dialog.getByRole('button', { name: 'Automatic capture' }).getAttribute('aria-pressed'), 'false');
      await page.evaluate(() => { window.__cam.quad = [[420, 180], [880, 150], [920, 800], [400, 830]]; });
      await dialog.getByText('Page found. Tap the shutter.').waitFor({ timeout: 15000 });
      await page.waitForTimeout(1500);
      assert.equal(await doneCount(dialog), 2, 'nothing taken without the shutter');
      await dialog.getByRole('button', { name: 'Take picture' }).click();
      await dialog.getByText(/Page 3 saved/).waitFor({ timeout: 20000 });

      // No page in view: the shutter opens the corner editor instead.
      await page.evaluate(() => { window.__cam.quad = null; });
      await dialog.getByText(/Point the camera at the next page/).waitFor({ timeout: 15000 });
      await dialog.getByRole('button', { name: 'Take picture' }).click();
      await dialog.getByText(/Couldn’t find the page edges/).waitFor({ timeout: 15000 });
      assert.equal(await page.evaluate(() => window.__cam.tracks.every(t => t.readyState === 'ended')), true, 'camera released while adjusting');
      await page.keyboard.press('Escape');
      await dialog.getByRole('button', { name: 'Save 3 pages' }).waitFor();

      // Each saved page is straightened and white at the corners.
      const look = await page.evaluate(async () => {
        const img = document.querySelector('.kscan-review');
          for (let i = 0; i < 100 && !(img.getAttribute('src') && img.complete && img.naturalWidth); i++) await new Promise(r => setTimeout(r, 50));
        // Read the page from the file the scanner made (not the screen), and redraw until it is really drawn.
        const bmp = await createImageBitmap(await (await fetch(img.getAttribute('src'))).blob());
        const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
        const g = c.getContext('2d', {willReadFrequently: true});
        for (let i = 0; i < 20; i++) { g.drawImage(bmp, 0, 0); if (g.getImageData(c.width >> 1, c.height >> 1, 1, 1).data[3]) break; await new Promise(r => setTimeout(r, 100)); }
        const at = (x, y) => g.getImageData(x, y, 1, 1).data[1];
        let sum = 0; const d = g.getImageData(0, 0, c.width, c.height).data; for (let i = 1; i < d.length; i += 4 * 97) sum += d[i];
        return { corners: [at(6, 6), at(c.width - 7, 6), at(6, c.height - 7), at(c.width - 7, c.height - 7)], size: c.width + 'x' + c.height, mean: Math.round(sum / (d.length / (4 * 97))), open: document.querySelector('dialog.kscan').open, label: img.alt };
      });
      look.corners.forEach(v => assert.ok(v > 200, 'page corner is paper: ' + JSON.stringify(look)));
      await shot(page, tag + '-live-3-review');

      // Add page goes back to the live camera.
      await dialog.getByRole('button', { name: 'Add page' }).click();
      await dialog.getByRole('button', { name: 'Take picture' }).waitFor({ timeout: 10000 }).catch(async e => { throw Error('Live camera did not reopen; scanner said: ' + await dialog.locator('.kscan-status').textContent() + ' (' + await page.locator('dialog.kscan').getAttribute('data-camera') + ')', { cause: e }); });
      await dialog.getByRole('button', { name: 'Done (3)' }).click();
      await dialog.getByRole('button', { name: 'Save 3 pages' }).click();
      const pdf = await page.evaluate(() => window.result);
      assert.equal(pdf.type, 'application/pdf');
      assert.match(pdf.head, /\/Count 3/);
      assert.equal(await page.evaluate(() => window.__cam.tracks.every(t => t.readyState === 'ended')), true, 'camera released after saving');

      // Camera access refused: a clear message and the Camera app instead.
      await page.evaluate(() => { window.__cam.refuse = true; });
      await open('live');
      await dialog.getByText(/Camera access is off for KeepIt/).waitFor();
      assert.equal(await dialog.getByRole('button', { name: 'Use Camera app' }).isVisible(), true);
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      assert.equal(await page.evaluate(() => window.result), null);
      assert.deepEqual(errors, []);
      await page.close();
    } finally { await browser.close(); }
    console.log('DOCUMENT_SCANNER_LIVE_PASS ' + engine.name());
  }
} finally { server.close(); }
