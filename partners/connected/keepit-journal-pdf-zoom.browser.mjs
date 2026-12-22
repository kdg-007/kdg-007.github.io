// KI-089/KI-090 PDF beside the Journal: pages of any paper size fit the pane's width; fingers pinch-zoom the PDF (not the
// Journal page), a double-tap zooms in and back, ctrl + scroll zooms on a Mac; small print is redrawn sharply when zoomed;
// pages turn a quarter at a time (one or all), and the turn is remembered.
// Chromium only: real multi-touch through the DevTools protocol. Synthetic PDF.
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
// Three pages of different paper sizes, each with a line of very small print.
function mixedPdf() {
  const sizes = [[612, 792], [1584, 1224], [300, 420]], objects = ['<< /Type /Catalog /Pages 2 0 R >>', '', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  const kids = sizes.map((_, i) => `${4 + i * 2} 0 R`).join(' ');
  objects[1] = `<< /Type /Pages /Kids [${kids}] /Count ${sizes.length} >>`;
  sizes.forEach(([w, h], i) => {
    const content = `0 0 1 rg 20 ${h - 120} 120 80 re f BT /F1 4 Tf 30 ${h - 30} Td (Fine print on page ${i + 1}) Tj ET`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`);
    objects.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  });
  let out = '%PDF-1.4\n'; const offsets = [];
  objects.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` + offsets.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
const server = createServer((req, res) => {
  const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
  if (pathname === '/mixed.pdf') { res.writeHead(200, {'Content-Type': 'application/pdf'}).end(mixedPdf()); return; }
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
    const context = await browser.newContext({viewport: {width: 1180, height: 820}, hasTouch: true, deviceScaleFactor: 2});
    const page = await context.newPage(), errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto(origin + '/notebook.html');
    await page.evaluate(async path => {
      localStorage.clear();
      const pdf = fetch('/mixed.pdf').then(r => r.blob());
      globalThis.keepitPdfLibrary = {list: async () => [{id: 'mixed', name: 'Mixed sizes'}], read: async () => pdf};
      const nb = window.nb = await import('/' + path), book = await nb.blankNotebook();
      window.editor = nb.mountNotebook({element: document.getElementById('ed'), toolbar: document.getElementById('tools'), document: book.document, assets: book.assets, onChange: () => {}});
    }, notebookPath);
    await page.locator('.nb-page').first().waitFor();
    await page.getByRole('button', {name: 'PDF beside the page', exact: true}).click();
    await page.getByRole('button', {name: 'Open Mixed sizes'}).click();
    await page.waitForFunction(() => document.querySelector('.nb-ref-page canvas')?.width > 0, null, {timeout: 15000});
    const widths = () => page.locator('.nb-ref-page').evaluateAll(n => n.map(x => Math.round(x.getBoundingClientRect().width)));
    const w0 = await widths();
    if (process.env.SHOTS) await page.screenshot({path: process.env.SHOTS + '/pdf-fit.png'});
    assert.ok(Math.max(...w0) - Math.min(...w0) <= 1, 'every paper size fits the pane width: ' + w0);
    const scroller = page.locator('.nb-ref-scroll'), sb = await scroller.boundingBox(), journalZoom = await page.evaluate(() => window.editor.state().zoom);
    const cdp = await context.newCDPSession(page), cx = sb.x + 70, cy = sb.y + 65; // on the blue block, near the fine print
    // pinch out over the PDF
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x: cx - 40, y: cy, id: 1}, {x: cx + 40, y: cy, id: 2}]});
    for (let k = 1; k <= 10; k++) await cdp.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [{x: cx - 40 - k * 10, y: cy, id: 1}, {x: cx + 40 + k * 10, y: cy, id: 2}]});
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    await page.waitForTimeout(150);
    const w1 = await widths();
    assert.ok(w1[0] > w0[0] * 2.2, 'pinching zooms the PDF: ' + w0[0] + ' → ' + w1[0]);
    assert.equal(await page.evaluate(() => window.editor.state().zoom), journalZoom, 'the Journal page keeps its zoom');
    assert.ok(await scroller.evaluate(e => e.scrollWidth > e.clientWidth + 50), 'a zoomed page scrolls sideways');
    // small print is redrawn sharply where it is on screen
    await page.waitForFunction(() => document.querySelector('.nb-ref-detail')?.width > 0, null, {timeout: 8000});
    if (process.env.SHOTS) { await page.waitForTimeout(400); await page.screenshot({path: process.env.SHOTS + '/pdf-zoomed.png'}); }
    const sharp = await page.evaluate(() => { const c = document.querySelector('.nb-ref-detail'); return c.width / c.getBoundingClientRect().width; });
    assert.ok(sharp >= Math.min(2, await page.evaluate(() => devicePixelRatio)) - .05, 'drawn at screen sharpness: ' + sharp);
    // double-tap: back to the page width
    for (let k = 0; k < 2; k++) { await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x: cx, y: cy, id: 3}]}); await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []}); await page.waitForTimeout(80); }
    await page.waitForTimeout(100);
    assert.equal((await widths())[0], w0[0], 'double-tap goes back to the page width');
    // and in again on that spot
    for (let k = 0; k < 2; k++) { await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x: cx, y: cy, id: 4}]}); await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []}); await page.waitForTimeout(80); }
    await page.waitForTimeout(100);
    assert.ok((await widths())[0] > w0[0] * 2.3, 'double-tap zooms in');
    // ctrl + scroll (a trackpad pinch on a Mac)
    await page.mouse.move(cx, cy); await page.keyboard.down('Control'); await page.mouse.wheel(0, 300); await page.keyboard.up('Control');
    await page.waitForTimeout(100);
    assert.ok((await widths())[0] < w0[0] * 2.3, 'ctrl + scroll zooms out');
    assert.equal(await page.evaluate(() => window.editor.state().zoom), journalZoom);
    // turning pages: page 1 is portrait; turned right it becomes landscape and is drawn that way
    const shape = i => page.locator('.nb-ref-page').nth(i).evaluate(e => { const r = e.getBoundingClientRect(), c = e.querySelector('canvas'); return {ratio: r.height / r.width, canvas: c ? c.height / c.width : 0}; });
    await page.getByLabel('PDF page', {exact: true}).fill('1'); await page.getByLabel('PDF page', {exact: true}).press('Enter');
    assert.ok((await shape(0)).ratio > 1.2, 'portrait to begin with');
    await page.getByRole('button', {name: 'Rotate PDF pages', exact: true}).click();
    await page.getByRole('button', {name: 'Turn page 1 right', exact: true}).click();
    await page.waitForFunction(() => { const e = document.querySelector('.nb-ref-page'), c = e.querySelector('canvas'); return c && c.height < c.width; }, null, {timeout: 8000});
    const p1 = await shape(0);
    assert.ok(Math.abs(p1.ratio - 612 / 792) < .02 && Math.abs(p1.canvas - 612 / 792) < .02, 'page 1 turned to landscape: ' + JSON.stringify(p1));
    assert.ok((await shape(2)).ratio > 1.2, 'other pages stay as they were');
    if (process.env.SHOTS) { await page.getByRole('button', {name: 'Rotate PDF pages', exact: true}).click(); await page.waitForTimeout(200); await page.screenshot({path: process.env.SHOTS + '/pdf-rotate.png'}); await page.getByRole('button', {name: 'Rotate PDF pages', exact: true}).click(); }
    // all pages at once
    await page.getByRole('button', {name: 'Rotate PDF pages', exact: true}).click();
    await page.getByRole('button', {name: 'Turn all pages left', exact: true}).click();
    assert.ok((await shape(0)).ratio > 1.2, 'page 1 back upright');
    assert.ok((await shape(2)).ratio < .9, 'page 3 turned');
    // remembered for a library PDF
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('keepit-journal-pdf-turns')).mixed), {2: 270, 3: 270});
    await page.getByRole('button', {name: 'Close the PDF', exact: true}).click();
    await page.getByRole('button', {name: 'PDF beside the page', exact: true}).click();
    await page.getByRole('button', {name: /Open Mixed sizes/}).first().click();
    await page.waitForFunction(() => document.querySelectorAll('.nb-ref-page').length === 3);
    assert.ok((await shape(2)).ratio < .9, 'turns come back when the PDF is opened again');
    assert.deepEqual(errors, []);
    console.log('KEEPIT_JOURNAL_PDF_ZOOM_CHROMIUM_PASS');
  } finally { await browser.close(); }
} finally { server.close(); }
