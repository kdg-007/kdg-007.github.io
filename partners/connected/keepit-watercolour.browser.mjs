// KI-085 watercolour: paint layers in the Journal. Colours mix like pigment on wet paper (blue + yellow make green),
// glaze when dry, survive a save and reopen, and undo stroke by stroke. Pens never go on a paint layer.
// Synthetic strokes only.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFileSync, mkdirSync} from 'node:fs';
import {resolve, sep, extname} from 'node:path';

const {chromium, webkit} = createRequire(resolve('package.json'))('playwright');
const root = resolve('.');
const modules = JSON.parse(readFileSync(resolve(root, 'ops/ui/LIVE_STABILITY_MODULES.json')));
const notebookPath = modules.paths.notebook;
const html = '<!doctype html><meta http-equiv="Content-Security-Policy" content="connect-src \'self\'; img-src \'self\' blob: data:"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0">'
  + '<div id="tools" class="note-toolbar"></div><div class="note-canvas" style="height:calc(100vh - 60px);overflow:auto;display:flex;flex-direction:column"><div class="note-editor" id="ed"></div></div></body>';
const server = createServer((req, res) => {
  const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
  if (pathname === '/notebook.html') { res.writeHead(200, {'Content-Type': 'text/html'}).end(html); return; }
  const path = resolve(root, '.' + pathname);
  if (!path.startsWith(root + sep)) { res.writeHead(403).end(); return; }
  try { res.writeHead(200, {'Content-Type': {'.js': 'text/javascript', '.mjs': 'text/javascript'}[extname(path)] || 'application/octet-stream'}).end(readFileSync(path)); }
  catch { res.writeHead(404).end(); }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const origin = 'http://127.0.0.1:' + server.address().port;
const shots = process.env.SHOTS; if (shots) mkdirSync(shots, {recursive: true});

async function line(page, from, to, steps = 24) {
  const box = await page.locator('.nb-page').first().boundingBox();
  await page.mouse.move(box.x + box.width * from[0], box.y + box.height * from[1]);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * to[0], box.y + box.height * to[1], {steps});
  await page.mouse.up();
}
// the saved page: its layers, and the colour of the paint at (fx, fy) of the page
const saved = (page, points) => page.evaluate(async points => {
  const {assets} = await window.editor.read(), p = await window.nb.readNotebookPage(assets[0].blob);
  const paint = p.layers.find(l => l.kind === 'paint'), out = {layers: p.layers.map(l => [l.name, l.kind || 'ink']), strokes: p.strokes.map(s => [s.tool, s.layer || 0]), paintId: paint?.id, px: []};
  if (paint?.paint) {
    const img = new Image(); img.src = paint.paint; await img.decode();
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    out.size = [c.width, c.height];
    for (const [fx, fy] of points) { const d = x.getImageData(Math.round(fx * c.width), Math.round(fy * c.height), 1, 1).data; out.px.push([...d]); }
  }
  return out;
}, points);
const hue = ([r, g, b]) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx === mn) return 0; let h = mx === r ? (g - b) / (mx - mn) : mx === g ? 2 + (b - r) / (mx - mn) : 4 + (r - g) / (mx - mn); return (h * 60 + 360) % 360; };

try {
  for (const [engine, name] of [[chromium, 'CHROMIUM'], ...(process.env.KEEPIT_BROWSER_ENGINE === 'chromium' ? [] : [[webkit, 'WEBKIT']])]) {
    const browser = await engine.launch({headless: true});
    try {
      const page = await browser.newPage({viewport: {width: 1180, height: 820}});
      const errors = []; page.on('pageerror', e => errors.push(e.message));
      await page.goto(origin + '/notebook.html');
      await page.evaluate(async path => {
        localStorage.clear();
        const nb = window.nb = await import('/' + path);
        const book = await nb.blankNotebook();
        window.editor = nb.mountNotebook({element: document.getElementById('ed'), toolbar: document.getElementById('tools'), document: book.document, assets: book.assets, onChange: () => {}});
      }, notebookPath);
      await page.locator('.nb-page').first().waitFor();
      // pigment mixing in the model itself
      const mixes = await page.evaluate(() => ({green: window.nb.kmMix('#002185', '#fcd200', .5), white: window.nb.kmMix('#ffffff', '#ffffff', .5)}));
      assert.ok(hue([1, 3, 5].map(i => parseInt(mixes.green.slice(i, i + 2), 16))) > 90 && hue([1, 3, 5].map(i => parseInt(mixes.green.slice(i, i + 2), 16))) < 160, 'blue + yellow make green, ' + mixes.green);
      assert.equal(mixes.white, '#ffffff');

      // the brush is in the toolbar, with pigment colours; the first stroke makes a paint layer under the writing
      const wc = page.getByRole('button', {name: 'Watercolour', exact: true});
      const box = await wc.boundingBox(); assert.ok(box && box.width >= 36 && box.height >= 36, 'a touch target');
      const bar = await page.locator('#tools').evaluate(t => [t.scrollWidth, t.clientWidth]);
      assert.ok(bar[0] <= bar[1] + 1, 'every tool fits the toolbar in landscape without scrolling: ' + bar);
      await wc.click();
      assert.ok(await page.getByRole('button', {name: 'Colour Lemon yellow', exact: true}).isVisible(), 'pigment quick colours');
      await page.getByRole('button', {name: 'Colour Ultramarine', exact: true}).click();
      await page.getByRole('button', {name: 'Pencil', exact: true}).click();
      await line(page, [.1, .1], [.9, .1], 10); // some writing first, on an ink layer
      await wc.click();
      await line(page, [.15, .4], [.85, .4]);
      await page.getByRole('button', {name: 'Colour Lemon yellow', exact: true}).click();
      await line(page, [.5, .3], [.5, .5]); // across the blue while it is still wet
      const t0 = Date.now();
      let s = await saved(page, [[.3, .4], [.5, .4], [.5, .48], [.5, .7]]);
      assert.deepEqual(s.layers[0], ['Paint', 'paint'], 'paint layer at the bottom, under the writing'); assert.ok(s.layers.slice(1).every(l => l[1] === 'ink'));
      assert.ok(s.px[0][3] > 40 && hue(s.px[0]) > 200 && hue(s.px[0]) < 250, 'blue wash ' + s.px[0]);
      assert.ok(s.px[1][3] > 40 && hue(s.px[1]) > 80 && hue(s.px[1]) < 170, 'yellow into wet blue turns green ' + s.px[1]);
      assert.ok(hue(s.px[2]) > 35 && hue(s.px[2]) < 70, 'yellow alone stays yellow ' + s.px[2]);
      assert.equal(s.px[3][3], 0, 'no paint where nothing was painted');
      assert.ok(s.size[0] >= 148 * 6, 'paint kept at about 200 dpi: ' + s.size);
      if (shots) await page.screenshot({path: shots + '/wc-wet-mix.png'});

      // pens on a paint layer write on the ink layer instead
      await page.getByRole('button', {name: 'Technical pen', exact: true}).click();
      await line(page, [.1, .55], [.6, .56], 8);
      s = await saved(page, []);
      assert.equal(s.strokes.length, 2, 'the pen stroke was kept');
      assert.ok(s.strokes.every(([, l]) => l !== s.paintId), 'no ink on the paint layer');

      // once dry (about four seconds), new paint glazes over with a crisp edge rather than running in
      await page.waitForTimeout(Math.max(0, 4800 - (Date.now() - t0)));
      s = await saved(page, [[.3, .4]]);
      await wc.click(); await page.getByRole('button', {name: 'Colour Rose', exact: true}).click();
      await line(page, [.3, .34], [.3, .46]);
      const dry = s.px[0];
      s = await saved(page, [[.3, .4], [.5, .4]]);
      assert.ok(s.px[0][3] > dry[3] + 20, 'glaze builds on the dry wash ' + s.px[0]);
      assert.ok(hue(s.px[0]) > hue(dry) + 8, 'rose over dry blue turns it toward violet ' + s.px[0] + ' from ' + dry);

      // undo takes off one stroke at a time
      await page.getByRole('button', {name: 'Undo', exact: true}).click();
      s = await saved(page, [[.3, .4]]);
      assert.ok(hue(s.px[0]) > 200 && hue(s.px[0]) < 250, 'undo lifts the glaze ' + s.px[0]);
      await page.getByRole('button', {name: 'Redo', exact: true}).click();

      // the eraser on a paint layer lifts paint
      await page.getByRole('button', {name: 'Layers', exact: true}).click();
      await page.getByRole('button', {name: 'Draw on Paint', exact: true}).click();
      await page.keyboard.press('Escape');
      await page.getByRole('button', {name: 'Eraser', exact: true}).click();
      for (let i = 0; i < 3; i++) await line(page, [.75, .36], [.75, .44]);
      s = await saved(page, [[.75, .4]]);
      assert.ok(s.px[0][3] < 40, 'paint lifted ' + s.px[0]);

      // save and reopen: the paint comes back exactly
      const before = await saved(page, [[.3, .4], [.5, .4]]);
      await page.evaluate(async () => {
        const {document: doc, assets} = await window.editor.read(); window.editor.destroy?.();
        document.getElementById('ed').replaceChildren();
        window.editor = window.nb.mountNotebook({element: document.getElementById('ed'), toolbar: document.getElementById('tools'), document: doc, assets, onChange: () => {}});
      });
      await page.locator('.nb-page').first().waitFor(); await page.waitForTimeout(300);
      const after = await saved(page, [[.3, .4], [.5, .4]]);
      assert.deepEqual(after.px, before.px, 'paint reopens unchanged');
      // and painting carries on, on the same layer
      await page.getByRole('button', {name: 'Watercolour', exact: true}).click();
      await line(page, [.2, .22], [.8, .22]);
      s = await saved(page, [[.5, .22], [.3, .4]]);
      assert.equal(s.layers.filter(l => l[1] === 'paint').length, 1, 'no second paint layer');
      assert.ok(s.px[0][3] > 40 && s.px[1][3] > 40, 'new and old paint together ' + JSON.stringify(s));
      if (shots) await page.screenshot({path: shots + '/wc-final.png'});

      // speed: one dab line across the page
      const ms = await page.evaluate(() => {
        const W = 1184, H = 1680, sf = {w: W, h: H, ppm: 8, data: {data: new Uint8ClampedArray(W * H * 4)}, wet: new Uint8Array(W * H)}, pg = window.nb.kmPigment('#2a3f9e');
        window.nb.paintBegin(sf, 'paint'); const t = performance.now(); for (let x = 100; x < 1100; x += 25) window.nb.paintTo(sf, x, 800, 40, .6, pg, .5); const a = performance.now() - t;
        window.nb.paintEnd(sf); return a / 40;
      });
      assert.ok(ms < 12, 'a frame of painting stays quick: ' + ms.toFixed(2) + ' ms per 25 px of brush travel');
      // overlapping washes stay smooth: no dab pattern or speckle where one crosses another
      const rough = await page.evaluate(() => {
        const W = 400, H = 200, sf = {w: W, h: H, ppm: 11, data: {data: new Uint8ClampedArray(W * H * 4)}, wet: new Uint8Array(W * H)}, nb = window.nb;
        for (const [c, y] of [['#2a3f9e', 90], ['#c2305a', 110]]) { nb.paintBegin(sf, 'paint'); for (let x = 40; x <= 360; x += 3) nb.paintTo(sf, x, y, 30, .45, nb.kmPigment(c), .5); nb.paintEnd(sf); }
        let worst = 0; const d = sf.data.data;
        for (let x = 120; x < 280; x++) for (let ch = 0; ch < 4; ch++) worst = Math.max(worst, Math.abs(d[(100 * W + x) * 4 + ch] - d[(100 * W + x + 1) * 4 + ch]));
        return worst;
      });
      assert.ok(rough <= 10, 'neighbouring pixels in an overlap differ by at most 10/255: ' + rough);
      assert.deepEqual(errors, []);
      console.log(`KEEPIT_WATERCOLOUR_${name}_PASS dab=${ms.toFixed(2)}ms`);
      await page.close();
    } finally { await browser.close(); }
  }
} finally { server.close(); }
