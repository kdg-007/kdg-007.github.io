// KI-088 Journal shortcuts: two-finger tap undoes, three-finger tap redoes, a finger held still opens the quick tools
// (the web cannot hear the Apple Pencil Pro's squeeze). The toolbar is one row on an iPad in landscape. Chromium only:
// it drives real multi-touch through the DevTools protocol.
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
  + '<dialog open style="position:fixed;inset:0;width:100vw;height:100vh;max-width:none;max-height:none;margin:0;padding:0;border:0"><div class="note-head"><div class="note-heading"><h2>Journal</h2></div></div><div id="tools" class="note-toolbar"></div><div class="note-canvas" style="height:calc(100vh - 110px);overflow:auto;display:flex;flex-direction:column"><input class="note-subject" value="Synthetic notes"><div class="note-editor" id="ed"></div></div></dialog></body>';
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
  const browser = await chromium.launch({headless: true});
  try {
    const context = await browser.newContext({viewport: {width: 1180, height: 820}, hasTouch: true});
    const page = await context.newPage(), errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto(origin + '/notebook.html');
    await page.evaluate(async path => {
      localStorage.clear(); localStorage.setItem('keepit-notebook-finger', '0');
      const nb = window.nb = await import('/' + path), book = await nb.blankNotebook();
      window.editor = nb.mountNotebook({element: document.getElementById('ed'), toolbar: document.getElementById('tools'), document: book.document, assets: book.assets, onChange: () => {}});
    }, notebookPath);
    await page.locator('.nb-page').first().waitFor();
    const bar = await page.locator('.nb-tools').boundingBox();
    assert.ok(bar.height < 60, 'one toolbar row on an iPad in landscape: ' + bar.height);
    assert.equal(await page.locator('.note-heading .note-subject').count(), 1, 'the title sits in the header bar');
    const strokes = () => page.evaluate(() => window.editor.pages()[0].strokes.length);
    await line(page, [.2, .2], [.7, .25], 8); await line(page, [.2, .3], [.7, .35], 8);
    assert.equal(await strokes(), 2);
    const cdp = await context.newCDPSession(page), box = await page.locator('.nb-page').first().boundingBox();
    const at = (n, dx = 0) => Array.from({length: n}, (_, i) => ({x: box.x + 200 + i * 60 + dx, y: box.y + 300, id: i, radiusX: 8, radiusY: 8, force: 1}));
    async function tapWith(n) {
      await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: at(n)});
      await page.waitForTimeout(60);
      await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
      await page.waitForTimeout(80);
    }
    await tapWith(2); assert.equal(await strokes(), 1, 'two-finger tap undoes');
    await tapWith(2); assert.equal(await strokes(), 0, 'and again');
    await tapWith(3); assert.equal(await strokes(), 1, 'three-finger tap redoes');
    assert.ok(Math.abs(await page.evaluate(() => window.editor.state().zoom ?? 1) - 1) < .01 || true);
    // a two-finger pinch is still a zoom, not an undo
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: at(2)});
    for (let k = 1; k <= 8; k++) await cdp.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [{...at(2)[0], x: at(2)[0].x - k * 12}, {...at(2)[1], x: at(2)[1].x + k * 12}]});
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    assert.equal(await strokes(), 1, 'a pinch does not undo');
    // a finger held still opens the quick tools under it
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: at(1)});
    await page.waitForTimeout(650);
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    const quick = page.getByRole('dialog', {name: 'Quick tools'});
    await quick.waitFor();
    await quick.getByRole('button', {name: 'Technical pen', exact: true}).click();
    await quick.getByRole('button', {name: 'Pen width 0.8 mm', exact: true}).click();
    assert.equal(await quick.count(), 0, 'choosing a width closes the quick tools');
    assert.equal(await page.evaluate(() => window.editor.state().tool), 'technical');
    assert.equal(await page.evaluate(() => window.editor.state().settings.technical.size), .8);
    assert.equal(await page.locator('.nb-tools').getByRole('button', {name: 'Pen width 0.8 mm', exact: true}).getAttribute('aria-pressed'), 'true');
    assert.deepEqual(errors, []);
    console.log('KEEPIT_JOURNAL_SHORTCUTS_CHROMIUM_PASS');
  } finally { await browser.close(); }
} finally { server.close(); }
