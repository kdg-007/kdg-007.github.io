// KI-077 handwritten notebook: pages only, A5 by default, writing, erasing, undo, extra pages, page styles
// (planner templates and a named custom style), and a lossless round trip of every page through the saved note.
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
const html = '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0">'
  + '<div id="tools" class="note-toolbar"></div><div class="note-canvas" style="height:calc(100vh - 60px);overflow:auto"><div class="note-editor" id="ed"></div></div></body>';
const server = createServer((req, res) => {
  const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
  if (pathname === '/notebook.html') { res.writeHead(200, {'Content-Type': 'text/html'}).end(html); return; }
  const path = resolve(root, '.' + pathname);
  if (!path.startsWith(root + sep)) { res.writeHead(403).end(); return; }
  try { res.writeHead(200, {'Content-Type': {'.js': 'text/javascript', '.png': 'image/png'}[extname(path)] || 'application/octet-stream'}).end(readFileSync(path)); }
  catch { res.writeHead(404).end(); }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const origin = 'http://127.0.0.1:' + server.address().port;
const shots = process.env.SHOTS; if (shots) mkdirSync('/tmp/sk', {recursive: true});

async function stroke(page, n, from, to) {
  const box = await page.locator('.nb-page').nth(n).boundingBox();
  await page.mouse.move(box.x + box.width * from[0], box.y + box.height * from[1]);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * (from[0] + to[0]) / 2, box.y + box.height * (from[1] + to[1]) / 2 + 6, {steps: 6});
  await page.mouse.move(box.x + box.width * to[0], box.y + box.height * to[1], {steps: 6});
  await page.mouse.up();
}
try {
  for (const [engine, name] of [[chromium, 'CHROMIUM'], ...(process.env.KEEPIT_BROWSER_ENGINE === 'chromium' ? [] : [[webkit, 'WEBKIT']])]) {
    const browser = await engine.launch({headless: true});
    try {
      for (const [size, viewport] of [['IPAD', {width: 1180, height: 820}], ['IPHONE', {width: 390, height: 844}]]) {
        const page = await browser.newPage({viewport});
        const errors = []; page.on('pageerror', e => errors.push(e.message));
        await page.goto(origin + '/notebook.html');
        await page.evaluate(async path => {
          localStorage.clear();
          const nb = window.nb = await import('/' + path);
          const book = await nb.blankNotebook();
          window.changes = 0;
          window.editor = nb.mountNotebook({element: document.getElementById('ed'), toolbar: document.getElementById('tools'), document: book.document, assets: book.assets, onChange: () => { window.changes++; }});
        }, notebookPath);
        await page.locator('.nb-page').first().waitFor();
        // A5 portrait by default, one page, numbered
        const ratio = await page.locator('.nb-page').first().evaluate(e => e.offsetHeight / e.offsetWidth);
        assert.ok(Math.abs(ratio - 210 / 148) < .02, 'A5 page');
        assert.match(await page.locator('.nb-no').first().textContent(), /Page 1 of 1/);
        // Every control is a labelled touch-size button
        for (const label of ['Pen', 'Fountain pen', 'Highlighter', 'Eraser', 'Straight line', 'Undo', 'Redo', 'Add page', 'Pages', 'Paper style', 'Draw with finger']) {
          const b = page.getByRole('button', {name: label, exact: true}); const box = await b.boundingBox();
          assert.ok(box && box.width >= 36 && box.height >= 36, label + ' is a touch target');
        }
        // Write, then highlight, then erase the highlight, then undo the erase
        await stroke(page, 0, [.2, .3], [.7, .32]);
        await stroke(page, 0, [.2, .4], [.6, .42]);
        await page.getByRole('button', {name: 'Highlighter', exact: true}).click();
        await stroke(page, 0, [.2, .5], [.7, .5]);
        let strokes = await page.evaluate(() => window.editor.pages()[0].strokes.map(s => s.tool));
        assert.deepEqual(strokes, ['pen', 'pen', 'highlighter']);
        await page.getByRole('button', {name: 'Eraser', exact: true}).click();
        await stroke(page, 0, [.45, .45], [.46, .55]);
        strokes = await page.evaluate(() => window.editor.pages()[0].strokes.map(s => s.tool));
        assert.deepEqual(strokes, ['pen', 'pen'], 'the eraser removes the stroke it touches');
        await page.getByRole('button', {name: 'Undo', exact: true}).click();
        assert.equal(await page.evaluate(() => window.editor.pages()[0].strokes.length), 3, 'undo brings it back');
        // Pen widths follow pressure but stay in millimetres on paper
        const w = await page.evaluate(() => window.editor.pages()[0].strokes[0].points[2]);
        assert.ok(w > .2 && w < 1.2, 'pen width ' + w + ' mm');
        if (shots) await page.screenshot({path: `/tmp/sk/notebook-${size.toLowerCase()}-writing.png`});
        // A second page, as a daily planner for a set date
        await page.getByRole('button', {name: 'Pen', exact: true}).click();
        await page.getByRole('button', {name: 'Add page', exact: true}).click();
        await page.locator('.nb-page').nth(1).waitFor();
        assert.match(await page.locator('.nb-no').nth(1).textContent(), /Page 2 of 2/);
        await page.getByRole('button', {name: 'Paper style', exact: true}).click();
        const paper = page.getByRole('dialog', {name: /Paper for page 2/});
        await paper.getByLabel('Date printed on the page').fill('2026-12-16');
        await paper.getByRole('button', {name: 'Daily planner', exact: true}).click();
        assert.deepEqual(await page.evaluate(() => [window.editor.pages()[1].style.template, window.editor.pages()[1].date]), ['daily', '2026-12-16']);
        await page.locator('.nb-page').nth(1).scrollIntoViewIfNeeded();
        await stroke(page, 1, [.2, .3], [.5, .3]);
        if (shots) await page.screenshot({path: `/tmp/sk/notebook-${size.toLowerCase()}-daily.png`});
        // A named custom style is saved on the device and used on the page
        await page.getByRole('button', {name: 'Paper style', exact: true}).click();
        await page.getByRole('button', {name: 'New style', exact: true}).click();
        const editor = page.getByRole('dialog', {name: 'New style'});
        await editor.getByLabel('Name').fill('Wide margin meeting');
        await editor.getByLabel('Page type').selectOption('meeting');
        await editor.getByLabel('Left margin line (mm, 0 = none)').fill('30');
        await editor.getByRole('button', {name: 'Save style and use it on this page'}).click();
        const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('keepit-notebook-styles')));
        assert.equal(saved.custom[0].name, 'Wide margin meeting'); assert.equal(saved.custom[0].template, 'meeting'); assert.equal(saved.current.name, 'Wide margin meeting');
        await page.getByRole('button', {name: 'Paper style', exact: true}).click();
        await page.getByRole('dialog', {name: /Paper for page/}).getByRole('button', {name: 'Style Wide margin meeting'}).waitFor();
        await page.keyboard.press('Escape'); await page.mouse.click(5, 5);
        // Every planner page type draws without errors
        const kinds = await page.evaluate(async () => {
          const out = [];
          for (const [id] of window.nb.TEMPLATES) { const c = await window.nb.renderPage(window.nb.newPage(window.nb.defaultStyle(id), '2026-12-15'), 4); out.push([id, c.width, c.height]); }
          return out;
        });
        assert.equal(kinds.length, 11); assert.ok(kinds.every(k => k[1] === Math.round(148 * 4) && k[2] === Math.round(210 * 4)));
        // Pages overview: move page 2 before page 1
        await page.getByRole('button', {name: 'Pages', exact: true}).click();
        await page.getByRole('button', {name: 'Move page 2 earlier'}).click();
        assert.deepEqual(await page.evaluate(() => window.editor.pages().map(p => p.style.template)), ['meeting', 'ruled']);
        await page.mouse.click(5, 5);
        // Apple Pencil: hover shows the nib; pressure and tilt shape the pen; the fountain nib follows the barrel roll
        const pencil = await page.evaluate(async () => {
          const wrap = document.querySelectorAll('.nb-page')[0], r = wrap.getBoundingClientRect();
          const fire = (type, x, y, extra = {}) => wrap.dispatchEvent(new PointerEvent(type, {bubbles: true, cancelable: true, pointerId: 77, pointerType: 'pen', clientX: r.left + r.width * x, clientY: r.top + r.height * y, ...extra}));
          fire('pointermove', .5, .8, {buttons: 0});
          const dot = document.querySelector('.nb-hover'), hover = {shown: !dot.hidden, width: parseFloat(dot.style.width)};
          const draw = (pts, extra) => { fire('pointerdown', ...pts[0], {buttons: 1, ...extra}); for (const p of pts.slice(1)) fire('pointermove', ...p, {buttons: 1, ...extra}); fire('pointerup', ...pts.at(-1), {buttons: 0, ...extra}); };
          const widths = () => { const s = window.editor.pages()[0].strokes.at(-1); return s.points.filter((_, i) => i % 3 === 2); };
          draw([[.2, .85], [.3, .85], [.4, .85]], {pressure: .2}); const light = Math.max(...widths());
          draw([[.2, .88], [.3, .88], [.4, .88]], {pressure: .9}); const heavy = Math.max(...widths());
          document.querySelector('[aria-label="Fountain pen"]').click();
          // Nib rolled to 180° (flat, like 0°): a horizontal stroke runs along the nib (thin), a vertical one across it (wide)
          draw([[.2, .9], [.3, .9], [.4, .9]], {pressure: .5, twist: 180}); const along = Math.max(...widths().slice(1));
          draw([[.5, .6], [.5, .65], [.5, .7]], {pressure: .5, twist: 180}); const across = Math.max(...widths().slice(1));
          const tool = window.editor.pages()[0].strokes.at(-1).tool;
          return {hover, light, heavy, along, across, tool};
        });
        assert.ok(pencil.hover.shown && pencil.hover.width >= 4, 'hover shows where the nib will land');
        assert.ok(pencil.heavy > pencil.light * 1.5, 'pressure makes the line heavier');
        assert.equal(pencil.tool, 'fountain'); assert.ok(pencil.across > pencil.along * 2, 'the broad nib is wide across, thin along');
        // Tapping the tool in use goes back to the previous tool (one-tap pen/eraser switch)
        await page.getByRole('button', {name: 'Fountain pen', exact: true}).click();
        assert.equal(await page.getByRole('button', {name: 'Pen', exact: true}).getAttribute('aria-pressed'), 'true');
        await page.getByRole('button', {name: 'Eraser', exact: true}).click();
        await page.getByRole('button', {name: 'Eraser', exact: true}).click();
        assert.equal(await page.getByRole('button', {name: 'Pen', exact: true}).getAttribute('aria-pressed'), 'true', 'eraser ⇄ pen in one tap');
        // Escape closes only the pop-up (the note editor checks closePanels() before closing the note)
        await page.getByRole('button', {name: 'Paper style', exact: true}).click();
        assert.equal(await page.evaluate(() => window.editor.closePanels()), true);
        assert.equal(await page.evaluate(() => window.editor.closePanels()), false);
        // Erasing two strokes in one gesture and undoing puts them back in their original order
        await page.getByRole('button', {name: 'Add page', exact: true}).click();
        const last = await page.evaluate(() => window.editor.pages().findIndex(p => !p.strokes.length)); // the page just added
        await page.locator('.nb-page').nth(last).scrollIntoViewIfNeeded();
        await stroke(page, last, [.2, .2], [.8, .2]); await stroke(page, last, [.2, .3], [.3, .3]); await stroke(page, last, [.2, .4], [.8, .4]);
        const ids = await page.evaluate(n => window.editor.pages()[n].strokes.map(s => s.points[1].toFixed(1)), last);
        await page.getByRole('button', {name: 'Eraser', exact: true}).click();
        { const b = await page.locator('.nb-page').nth(last).boundingBox();
          await page.mouse.move(b.x + b.width * .65, b.y + b.height * .15); await page.mouse.down();
          await page.mouse.move(b.x + b.width * .65, b.y + b.height * .45, {steps: 20}); await page.mouse.up(); }
        assert.equal(await page.evaluate(n => window.editor.pages()[n].strokes.length, last), 1, 'the short middle stroke stays');
        await page.getByRole('button', {name: 'Undo', exact: true}).click();
        assert.deepEqual(await page.evaluate(n => window.editor.pages()[n].strokes.map(s => s.points[1].toFixed(1)), last), ids, 'same order after undo');
        await page.getByRole('button', {name: 'Pen', exact: true}).click();
        // A failed page picture (iPad low on memory) keeps the ink and the last good picture, then saves next time
        const before = await page.evaluate(async () => (await window.editor.read()).assets.map(a => a.id));
        await page.locator('.nb-page').nth(0).scrollIntoViewIfNeeded();
        await stroke(page, 0, [.3, .7], [.6, .72]);
        const count0 = await page.evaluate(() => window.editor.pages()[0].strokes.length);
        const failed = await page.evaluate(async () => {
          const orig = HTMLCanvasElement.prototype.toBlob; let calls = 0;
          HTMLCanvasElement.prototype.toBlob = function (cb, ...rest) { if (!calls++) return cb(null); return orig.call(this, cb, ...rest); };
          try { return (await window.editor.read()).assets.map(a => a.id); } finally { HTMLCanvasElement.prototype.toBlob = orig; }
        });
        assert.equal(failed[0], before[0], 'the last good picture is kept when making the new one fails');
        const retried = await page.evaluate(async () => { const r = await window.editor.read(); const p = await window.nb.readNotebookPage(r.assets[0].blob); return {id: r.assets[0].id, strokes: p.strokes.length}; });
        assert.notEqual(retried.id, before[0]); assert.equal(retried.strokes, count0, 'the next save has all the ink');
        // Autosave: shortly after writing stops, the pages reach the note's draft
        await page.waitForFunction(() => window.changes > 0, null, {timeout: 8000});
        // Saving: every page becomes a PNG picture with its ink inside; reopening restores it exactly
        const result = await page.evaluate(async () => {
          const before = window.editor.pages().map(p => JSON.stringify(window.nb.pageRecord(p)));
          const {document: doc, assets} = await window.editor.read();
          const pngs = await Promise.all(assets.map(async a => [...new Uint8Array(await a.blob.slice(0, 8).arrayBuffer())]));
          window.editor.destroy();
          const again = window.nb.mountNotebook({element: document.getElementById('ed'), toolbar: document.getElementById('tools'), document: doc, assets, onChange() {}});
          await again.read();
          const after = again.pages().map(p => JSON.stringify(window.nb.pageRecord(p)));
          return {figures: doc.content.length, notebook: window.nb.isNotebook(doc), alt: doc.content.every(n => n.attrs.alt === window.nb.PAGE_ALT), png: pngs.every(b => b[1] === 80 && b[2] === 78 && b[3] === 71), same: JSON.stringify(before) === JSON.stringify(after), names: assets.map(a => a.name)};
        });
        assert.equal(result.figures, 3); assert.ok(result.notebook && result.alt && result.png, 'pages are PNG figures'); assert.ok(result.same, 'reopened pages are identical');
        // A page saved without its ink record is kept exactly as it was: shown, never re-saved, not writable
        const locked = await page.evaluate(async () => {
          const c = document.createElement('canvas'); c.width = 296; c.height = 420; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 296, 420); x.fillStyle = '#c00'; x.fillRect(40, 40, 100, 20);
          const blob = await new Promise(ok => c.toBlob(ok, 'image/png'));
          const asset = {id: crypto.randomUUID(), name: window.nb.PAGE_ALT, mime: 'image/png', digest: 'x', blob};
          const doc = {type: 'doc', content: [{type: 'figure', attrs: {assetId: asset.id, alt: window.nb.PAGE_ALT, width: 100, align: 'center'}}]};
          document.getElementById('ed').replaceChildren();
          const errors = [];
          const ed = window.nb.mountNotebook({element: document.getElementById('ed'), toolbar: document.getElementById('tools'), document: doc, assets: [asset], onChange() {}, onError: e => errors.push(e.message)});
          const r = await ed.read();
          window.lockedEditor = ed; window.lockedErrors = errors;
          return {same: r.assets[0] === asset, pages: r.document.content.length};
        });
        assert.ok(locked.same, 'the original picture is kept, not redrawn'); assert.equal(locked.pages, 1);
        await stroke(page, 0, [.2, .5], [.6, .5]);
        assert.equal(await page.evaluate(() => window.lockedEditor.pages()[0].strokes.length), 0, 'no writing on a view-only page');
        assert.match(await page.evaluate(() => window.lockedErrors.join(' ')), /can only be viewed/);
        await page.evaluate(() => window.lockedEditor.destroy());
        // Phone and iPad: nothing scrolls sideways
        assert.ok(await page.evaluate(() => document.querySelector('.note-canvas').scrollWidth <= innerWidth + 1), 'no sideways scrolling');
        assert.deepEqual(errors, [], errors.join('\n'));
        await page.close();
        console.log(`KEEPIT_NOTEBOOK_${size}_${name}_PASS`);
      }
    } finally { await browser.close(); }
  }
} finally { server.close(); }
