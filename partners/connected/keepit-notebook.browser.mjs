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
// The app's own limits on what a page may load (as in partners/connected/index.html): data: pictures may be shown
// but not fetched, so a test that ignores this can't see a blank-picture bug.
const html = '<!doctype html><meta http-equiv="Content-Security-Policy" content="connect-src \'self\'; img-src \'self\' blob: data:"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0">'
  + '<div id="tools" class="note-toolbar"></div><div class="note-canvas" style="height:calc(100vh - 60px);overflow:auto;display:flex;flex-direction:column"><div class="note-editor" id="ed"></div></div></body>';
const server = createServer((req, res) => {
  const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
  if (pathname === '/notebook.html') { res.writeHead(200, {'Content-Type': 'text/html'}).end(html); return; }
  const path = resolve(root, '.' + pathname);
  if (!path.startsWith(root + sep)) { res.writeHead(403).end(); return; }
  try { res.writeHead(200, {'Content-Type': {'.js': 'text/javascript', '.mjs': 'text/javascript', '.png': 'image/png', '.pdf': 'application/pdf'}[extname(path)] || 'application/octet-stream'}).end(readFileSync(path)); }
  catch { res.writeHead(404).end(); }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const origin = 'http://127.0.0.1:' + server.address().port;
const shots = process.env.SHOTS; if (shots) mkdirSync('/tmp/sk', {recursive: true});

async function stroke(page, n, from, to) {
  // bring the part of the page being written on to the middle of the screen
  await page.evaluate(([n, fy]) => { const w = document.querySelectorAll('.nb-page')[n], r = w.getBoundingClientRect(), sc = document.querySelector('.nb-scroll'), v = sc.getBoundingClientRect(), y = r.top + r.height * fy; if (y < v.top + 60 || y > v.bottom - 60) sc.scrollTop += y - (v.top + v.height / 2); }, [n, (from[1] + to[1]) / 2]);
  await page.waitForTimeout(50);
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
        // A browser crash (for example out of shared memory in CI) shows up as "execution context destroyed"; name it.
        page.on('crash', () => console.error(`BROWSER PAGE CRASHED (${size} ${name})`));
        await page.goto(origin + '/notebook.html');
        // The Journal must never navigate away from itself (that would lose unsaved ink). If anything does, say what and where.
        page.on('framenavigated', f => { if (f === page.mainFrame()) console.error(`UNEXPECTED NAVIGATION (${size}) to ${f.url()}`); });
        await page.evaluate(() => addEventListener('beforeunload', () => console.error('beforeunload', new Error().stack)));
        page.on('console', m => { if (/beforeunload/.test(m.text())) console.error(m.text()); });
        await page.evaluate(async path => {
          localStorage.clear();
          const nb = window.nb = await import('/' + path);
          const book = await nb.blankNotebook();
          window.changes = 0;
          window.editor = nb.mountNotebook({element: document.getElementById('ed'), toolbar: document.getElementById('tools'), document: book.document, assets: book.assets, onChange: (d, assets) => { window.changes++; window.lastAssets = assets; }});
        }, notebookPath);
        await page.locator('.nb-page').first().waitFor();
        // A5 portrait by default, one page, numbered
        const ratio = await page.locator('.nb-page').first().evaluate(e => e.offsetHeight / e.offsetWidth);
        assert.ok(Math.abs(ratio - 210 / 148) < .02, 'A5 page');
        assert.match(await page.locator('.nb-no').first().textContent(), /Page 1 of 1/);
        // Every control is a labelled touch-size button
        for (const label of ['Pencil', 'Technical pen', 'Fountain pen', 'Marker', 'Highlighter', 'Blender', 'Eraser', 'Select', 'Tool settings', 'Undo', 'Redo', 'View: zoom, whole page, finger drawing', 'Guides: ruler, set square, protractor', 'Insert a picture', 'Add page', 'Pages', 'Paper style', 'Layers']) {
          const b = page.getByRole('button', {name: label, exact: true}); await b.scrollIntoViewIfNeeded(); const box = await b.boundingBox();
          assert.ok(box && box.width >= 36 && box.height >= 36, label + ' is a touch target');
        }
        assert.equal(await page.getByRole('button', {name: 'Pencil', exact: true}).getAttribute('aria-pressed'), 'true', 'the pencil is the first tool');
        // The colour palette: pens start in charcoal, the highlighter in gold; "All colours" offers all 25.
        assert.deepEqual(await page.evaluate(() => { const st = window.editor.state().settings; return [st.technical.color, st.highlighter.color]; }), ['#202426', '#e5ac3e']);
        await page.getByRole('button', {name: 'Technical pen', exact: true}).click();
        await page.getByRole('button', {name: 'All colours'}).click();
        const swatches = page.getByRole('dialog', {name: 'All colours'}).locator('.nb-palette button');
        assert.equal(await swatches.count(), 25);
        await page.getByRole('dialog', {name: 'All colours'}).getByRole('button', {name: 'Colour Moss'}).click();
        assert.equal(await page.evaluate(() => window.editor.state().settings.technical.color), '#65776d');
        assert.equal(await page.getByRole('button', {name: 'All colours'}).getAttribute('aria-pressed'), 'true', 'a colour from the full palette shows on the All colours button');
        await page.getByRole('button', {name: 'Colour Charcoal'}).click();
        await page.getByRole('button', {name: 'Pencil', exact: true}).click();
        // Write with the technical pen, then highlight, then erase the highlight as a whole stroke, then undo
        await page.getByRole('button', {name: 'Technical pen', exact: true}).click();
        await stroke(page, 0, [.2, .3], [.7, .32]);
        await stroke(page, 0, [.2, .4], [.6, .42]);
        await page.getByRole('button', {name: 'Highlighter', exact: true}).click();
        await stroke(page, 0, [.2, .5], [.7, .5]);
        let strokes = await page.evaluate(() => window.editor.pages()[0].strokes.map(s => s.tool));
        assert.deepEqual(strokes, ['technical', 'technical', 'highlighter']);
        await page.evaluate(() => { window.editor.state().settings.eraser.mode = 'stroke'; });
        await page.getByRole('button', {name: 'Eraser', exact: true}).click();
        await stroke(page, 0, [.45, .45], [.46, .55]);
        strokes = await page.evaluate(() => window.editor.pages()[0].strokes.map(s => s.tool));
        assert.deepEqual(strokes, ['technical', 'technical'], 'the whole-stroke eraser removes the stroke it touches');
        await page.getByRole('button', {name: 'Undo', exact: true}).click();
        assert.equal(await page.evaluate(() => window.editor.pages()[0].strokes.length), 3, 'undo brings it back');
        // The technical pen keeps its set width, in millimetres on paper
        const w = await page.evaluate(() => window.editor.pages()[0].strokes[0].points.filter((_, i) => i % 3 === 2));
        assert.ok(w.every(x => Math.abs(x - .3) < .01), 'technical pen width ' + w.slice(0, 3));
        // and comes in calibrated widths, one tap each
        await page.getByRole('button', {name: 'Technical pen', exact: true}).click();
        for (const mm of ['0.3', '0.5', '0.8', '1.2']) assert.ok(await page.getByRole('button', {name: `Pen width ${mm} mm`, exact: true}).isVisible(), mm + ' mm on the toolbar');
        assert.equal(await page.getByRole('button', {name: 'Pen width 0.3 mm', exact: true}).getAttribute('aria-pressed'), 'true');
        if (shots) await page.screenshot({path: `/tmp/sk/notebook-${size.toLowerCase()}-writing.png`});
        // A second page, as a daily planner for a set date
        await page.getByRole('button', {name: 'Technical pen', exact: true}).click();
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
        await page.keyboard.press('Escape'); await page.evaluate(() => window.editor.closePanels());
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
        await page.evaluate(() => window.editor.closePanels());
        // Apple Pencil: hover shows the nib; pressure and tilt shape the pen; the fountain nib follows the barrel roll
        const pencil = await page.evaluate(async () => {
          const wrap = document.querySelectorAll('.nb-page')[0], r = wrap.getBoundingClientRect();
          const fire = (type, x, y, extra = {}) => wrap.dispatchEvent(new PointerEvent(type, {bubbles: true, cancelable: true, pointerId: 77, pointerType: 'pen', clientX: r.left + r.width * x, clientY: r.top + r.height * y, ...extra}));
          fire('pointermove', .5, .8, {buttons: 0});
          const dot = document.querySelector('.nb-hover'), hover = {shown: !dot.hidden, width: parseFloat(dot.style.width)};
          const draw = (pts, extra) => { fire('pointerdown', ...pts[0], {buttons: 1, ...extra}); for (const p of pts.slice(1)) fire('pointermove', ...p, {buttons: 1, ...extra}); fire('pointerup', ...pts.at(-1), {buttons: 0, ...extra}); };
          const widths = () => { const s = window.editor.pages()[0].strokes.at(-1), st = s.stride === 4 ? 4 : 3; return s.points.filter((_, i) => i % st === 2); };
          document.querySelector('[aria-label="Pencil"]').click();
          draw([[.2, .85], [.3, .85], [.4, .85]], {pressure: .2}); const light = Math.max(...widths());
          draw([[.2, .88], [.3, .88], [.4, .88]], {pressure: .9}); const heavy = Math.max(...widths());
          const shade = window.editor.pages()[0].strokes.at(-1).points[3];
          draw([[.2, .8], [.3, .8], [.4, .8]], {pressure: .9, tiltX: 55, tiltY: 20}); const tilted = window.editor.pages()[0].strokes.at(-1);
          document.querySelector('[aria-label="Fountain pen"]').click();
          // Nib rolled to 180° (flat, like 0°): a horizontal stroke runs along the nib (thin), a vertical one across it (wide)
          draw([[.2, .9], [.3, .9], [.4, .9]], {pressure: .5, twist: 180}); const along = Math.max(...widths().slice(1));
          draw([[.5, .6], [.5, .65], [.5, .7]], {pressure: .5, twist: 180}); const across = Math.max(...widths().slice(1));
          const tool = window.editor.pages()[0].strokes.at(-1).tool;
          return {hover, light, heavy, along, across, tool, shade, tiltShade: tilted.points[3], tiltWidth: tilted.points[2], carriesTilt: new PointerEvent('pointermove', {pointerType: 'pen', pressure: .9, tiltX: 55, tiltY: 20}).tiltX === 55};
        });
        assert.ok(pencil.hover.shown && pencil.hover.width >= 4, 'hover shows where the nib will land');
        assert.ok(pencil.heavy > pencil.light * 1.5, 'pressure makes the pencil heavier');
        // Some test engines (WebKit on Linux) drop tilt from simulated pointer events; a real Apple Pencil sends it.
        // The tilt shading itself is checked in every engine through inkPoint below and in the unit tests.
        if (pencil.carriesTilt) assert.ok(pencil.tiltWidth > pencil.heavy * 1.5 && pencil.tiltShade < pencil.shade, 'a pencil laid low shades wider and lighter');
        const leaning = await page.evaluate(() => { const set = {size: .5, pressure: .6, tilt: 1, curve: 1}, at = ev => window.nb.inkPoint('pencil', set, {pointerType: 'pen', pressure: .9, ...ev});
          return {upright: at({}), tilted: at({tiltX: 55, tiltY: 20}), altitude: at({altitudeAngle: 32 * Math.PI / 180})}; });
        for (const t of [leaning.tilted, leaning.altitude]) assert.ok(t.w > leaning.upright.w * 1.5 && t.a < leaning.upright.a, 'a pencil laid low shades wider and lighter');
        assert.equal(pencil.tool, 'fountain'); assert.ok(pencil.across > pencil.along * 2, 'the broad nib is wide across, thin along');
        // Tapping the tool in use goes back to the previous tool (one-tap pen/eraser switch)
        await page.getByRole('button', {name: 'Fountain pen', exact: true}).click();
        assert.equal(await page.getByRole('button', {name: 'Pencil', exact: true}).getAttribute('aria-pressed'), 'true');
        await page.getByRole('button', {name: 'Eraser', exact: true}).click();
        await page.getByRole('button', {name: 'Eraser', exact: true}).click();
        assert.equal(await page.getByRole('button', {name: 'Pencil', exact: true}).getAttribute('aria-pressed'), 'true', 'eraser ⇄ pencil in one tap');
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
        await page.evaluate(() => { window.editor.state().settings.eraser.mode = 'partial'; });
        // Partial eraser: removes only the ink it passes over, as an eraser stroke kept with the page
        const inked = n => page.evaluate(n => { let k = 0, h = 0; for (const c of [...document.querySelectorAll('.nb-page')[n].querySelectorAll('canvas')].slice(1)) { if (!c.width) continue; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 4) { if (d[i] > 20) k++; h = (h * 31 + d[i]) | 0; } } return {k, h}; }, n);
        await page.getByRole('button', {name: 'Marker', exact: true}).click();
        await stroke(page, last, [.15, .7], [.85, .7]);
        const unerased = await inked(last);
        await page.getByRole('button', {name: 'Eraser', exact: true}).click();
        await stroke(page, last, [.5, .6], [.51, .8]);
        const after = await inked(last); // after erasing
        assert.ok(after.k < unerased.k, 'the partial eraser removes ink'); assert.equal(await page.evaluate(n => window.editor.pages()[n].strokes.at(-1).tool, last), 'erase');
        assert.ok(await page.evaluate(n => window.editor.pages()[n].strokes.filter(s => s.tool === 'marker').length, last) === 1, 'the marker stroke itself is kept');
        // Blender: smudges the ink it passes over
        await page.getByRole('button', {name: 'Pencil', exact: true}).click();
        await stroke(page, last, [.15, .55], [.85, .56]);
        const unblended = await inked(last);
        await page.getByRole('button', {name: 'Blender', exact: true}).click();
        await stroke(page, last, [.3, .5], [.32, .62]);
        assert.notEqual((await inked(last)).h, unblended.h, 'the blender moves ink'); assert.equal(await page.evaluate(n => window.editor.pages()[n].strokes.at(-1).tool, last), 'blend');
        // Ruler: a wobbly line started just outside its edge runs straight along it, at the ruler's angle
        const straight = await page.evaluate(n => {
          window.editor.setRuler({page: n, cx: 74, cy: 60, angle: 30});
          const ed = window.editor, wrap = document.querySelectorAll('.nb-page')[n], r = wrap.getBoundingClientRect(), k = r.width / 148;
          const a = 30 * Math.PI / 180, ux = Math.cos(a), uy = Math.sin(a), nx = -uy, ny = ux;
          const at = (t, off) => [r.left + (74 + ux * t + nx * (7 + off)) * k, r.top + (60 + uy * t + ny * (7 + off)) * k];
          document.querySelector('[aria-label="Technical pen"]').click();
          const fire = (type, [x, y]) => wrap.dispatchEvent(new PointerEvent(type, {bubbles: true, cancelable: true, pointerId: 91, pointerType: 'pen', pressure: .5, clientX: x, clientY: y, buttons: type === 'pointerup' ? 0 : 1}));
          fire('pointerdown', at(-40, 2)); for (let t = -38; t <= 40; t += 2) fire('pointermove', at(t, 2 + Math.sin(t) * 1.5)); fire('pointerup', at(40, 1));
          const s = ed.pages()[n].strokes.at(-1), d = [];
          for (let i = 0; i < s.points.length; i += 3) d.push((s.points[i] - 74) * nx + (s.points[i + 1] - 60) * ny);
          return {spread: Math.max(...d) - Math.min(...d), len: Math.hypot(s.points.at(-3) - s.points[0], s.points.at(-2) - s.points[1])};
        }, last);
        assert.ok(straight.spread < .05 && straight.len > 70, 'ruled line is straight: ' + JSON.stringify(straight));
        // The pencil landing on the ruler itself never moves it: the line runs along the nearer edge.
        const onRuler = await page.evaluate(n => {
          const ed = window.editor, before = ed.state().ruler, wrap = document.querySelectorAll('.nb-page')[n], sc = document.querySelector('.nb-scroll');
          const r0 = wrap.getBoundingClientRect(), v = sc.getBoundingClientRect(); sc.scrollTop += r0.top + 60 * r0.width / 148 - (v.top + v.height / 2);
          const r = wrap.getBoundingClientRect(), k = r.width / 148;
          const a = 30 * Math.PI / 180, ux = Math.cos(a), uy = Math.sin(a), nx = -uy, ny = ux, count = ed.pages()[n].strokes.length;
          const at = (t, off) => [r.left + (74 + ux * t + nx * off) * k, r.top + (60 + uy * t + ny * off) * k];
          const fire = (type, [x, y]) => (document.elementFromPoint(x, y) || wrap).dispatchEvent(new PointerEvent(type, {bubbles: true, cancelable: true, pointerId: 92, pointerType: 'pen', pressure: .5, clientX: x, clientY: y, buttons: type === 'pointerup' ? 0 : 1}));
          const target = document.elementFromPoint(...at(-30, 4))?.closest('.nb-ruler');
          fire('pointerdown', at(-30, 4)); for (let t = -28; t <= 30; t += 2) fire('pointermove', at(t, 4 + Math.sin(t))); fire('pointerup', at(30, 4));
          const s = ed.pages()[n].strokes.at(-1), d = []; for (let i = 0; i < s.points.length; i += 3) d.push((s.points[i] - 74) * nx + (s.points[i + 1] - 60) * ny);
          const after = ed.state().ruler;
          return {landedOnRuler: !!target, moved: after.cx !== before.cx || after.cy !== before.cy || after.angle !== before.angle, added: ed.pages()[n].strokes.length - count, edge: Math.min(...d), spread: Math.max(...d) - Math.min(...d)};
        }, last);
        assert.ok(onRuler.landedOnRuler && !onRuler.moved && onRuler.added === 1, 'the pencil on the ruler writes and never moves it: ' + JSON.stringify(onRuler));
        assert.ok(onRuler.spread < .05 && onRuler.edge > 7, 'it runs along the outside of the nearer edge: ' + JSON.stringify(onRuler));
        // Anywhere else on the page, a line drawn while the ruler is out runs parallel to it.
        const parallel = await page.evaluate(n => {
          const ed = window.editor, wrap = document.querySelectorAll('.nb-page')[n], r = wrap.getBoundingClientRect(), k = r.width / 148;
          const a = 30 * Math.PI / 180, ux = Math.cos(a), uy = Math.sin(a), nx = -uy, ny = ux;
          const at = (t, off) => [r.left + (40 + ux * t + nx * off) * k, r.top + (110 + uy * t + ny * off) * k];
          const fire = (type, [x, y]) => wrap.dispatchEvent(new PointerEvent(type, {bubbles: true, cancelable: true, pointerId: 94, pointerType: 'pen', pressure: .5, clientX: x, clientY: y, buttons: type === 'pointerup' ? 0 : 1}));
          fire('pointerdown', at(0, 0)); for (let t = 1; t <= 40; t++) fire('pointermove', at(t, Math.sin(t / 3) * 2.5)); fire('pointerup', at(40, 1));
          const s = ed.pages()[n].strokes.at(-1), d = [], along = [];
          for (let i = 0; i < s.points.length; i += strideOf(s)) { d.push((s.points[i] - 40) * nx + (s.points[i + 1] - 110) * ny); along.push((s.points[i] - 40) * ux + (s.points[i + 1] - 110) * uy); }
          function strideOf(s) { return s.stride || 3; }
          return {spread: Math.max(...d) - Math.min(...d), length: Math.max(...along) - Math.min(...along)};
        }, last);
        assert.ok(parallel.spread < .02 && parallel.length > 30, 'a line away from the ruler runs parallel to it: ' + JSON.stringify(parallel));
        // ...but only for drawing tools: the eraser still goes where the pencil goes.
        await page.evaluate(() => window.editor.closePanels());
        const toolBefore = {pencil: 'Pencil', technical: 'Technical pen', fountain: 'Fountain pen', marker: 'Marker', highlighter: 'Highlighter'}[await page.evaluate(() => window.editor.state().tool)];
        await page.getByRole('button', {name: 'Eraser', exact: true}).click();
        const erased = await page.evaluate(n => {
          const ed = window.editor, wrap = document.querySelectorAll('.nb-page')[n], r = wrap.getBoundingClientRect(), k = r.width / 148, before = ed.pages()[n].strokes.length;
          const fire = (type, x, y) => wrap.dispatchEvent(new PointerEvent(type, {bubbles: true, cancelable: true, pointerId: 95, pointerType: 'pen', pressure: .5, clientX: r.left + x * k, clientY: r.top + y * k, buttons: type === 'pointerup' ? 0 : 1}));
          fire('pointerdown', 30, 130); for (let t = 1; t <= 20; t++) fire('pointermove', 30 + t, 130 + Math.sin(t / 2) * 4); fire('pointerup', 50, 130);
          const s = ed.pages()[n].strokes.at(-1), ys = []; for (let i = 1; i < s.points.length; i += s.stride || 3) ys.push(s.points[i]);
          return {tool: s.tool, added: ed.pages()[n].strokes.length - before, wave: Math.max(...ys) - Math.min(...ys)};
        }, last);
        assert.ok(erased.tool === 'erase' && erased.wave > 3, 'the eraser is not straightened by the ruler: ' + JSON.stringify(erased));
        await page.getByRole('button', {name: toolBefore, exact: true}).click();
        // Set square and protractor: along the long edge of the set square, and round the protractor's arc
        const guided = await page.evaluate(n => {
          const ed = window.editor, wrap = document.querySelectorAll('.nb-page')[n], r = wrap.getBoundingClientRect(), k = r.width / 148;
          const px = (x, y) => [r.left + x * k, r.top + y * k];
          const fire = (type, [x, y]) => wrap.dispatchEvent(new PointerEvent(type, {bubbles: true, cancelable: true, pointerId: 93, pointerType: 'pen', pressure: .5, clientX: x, clientY: y, buttons: type === 'pointerup' ? 0 : 1}));
          const draw = pts => { fire('pointerdown', px(...pts[0])); for (const q of pts.slice(1)) fire('pointermove', px(...q)); fire('pointerup', px(...pts.at(-1))); return ed.pages()[n].strokes.at(-1).points; };
          ed.setRuler({page: n, kind: 'square', cx: 74, cy: 100, angle: 0});
          // hypotenuse from (104,110) to (44,50) in page mm; outward normal (1,-1)/√2
          const hyp = []; for (let t = .1; t <= .9; t += .02) { const x = 104 - 60 * t, y = 110 - 60 * t; hyp.push([x + 2.5 + Math.sin(t * 40) * .8, y - 2.5]); }
          const p1 = draw(hyp), off = []; for (let i = 0; i < p1.length; i += 3) off.push(((p1[i] - 104) + -(p1[i + 1] - 110)) / Math.SQRT2);
          ed.setRuler({page: n, kind: 'protractor', cx: 74, cy: 140, angle: 0});
          const arc = []; for (let t = .2; t <= 2.9; t += .05) arc.push([74 + (52 + Math.sin(t * 9) * .7) * Math.cos(Math.PI + t), 140 + (52 + Math.sin(t * 9) * .7) * Math.sin(Math.PI + t)]);
          const p2 = draw(arc), rad = []; for (let i = 0; i < p2.length; i += 3) rad.push(Math.hypot(p2[i] - 74, p2[i + 1] - 140));
          return {square: Math.max(...off) - Math.min(...off), protractor: Math.max(...rad) - Math.min(...rad), radius: rad[3]};
        }, last);
        assert.ok(guided.square < .05, 'set square edge is straight: ' + JSON.stringify(guided));
        assert.ok(guided.protractor < .08 && guided.radius > 50, 'the protractor arc is round: ' + JSON.stringify(guided));
        if (shots && size === 'IPAD') await page.screenshot({path: `/tmp/sk/guides-${name}.png`});
        for (let i = 0; i < 5; i++) await page.getByRole('button', {name: 'Undo', exact: true}).click(); // take the guide lines and the erasing off again
        await page.getByRole('button', {name: 'Guides: ruler, set square, protractor'}).click();
        await page.getByRole('button', {name: 'Put the guide away'}).click();
        // Select (rectangle): pick the straight line and move it 10 mm to the right; undo puts it back
        await page.evaluate(() => { window.editor.state().settings.select.mode = 'rect'; });
        await page.getByRole('button', {name: 'Select', exact: true}).click();
        const moved = await page.evaluate(async n => {
          const ed = window.editor, wrap = document.querySelectorAll('.nb-page')[n], r = wrap.getBoundingClientRect(), k = r.width / 148;
          const P = (x, y) => [r.left + x * k, r.top + y * k];
          const fire = (type, [x, y]) => wrap.dispatchEvent(new PointerEvent(type, {bubbles: true, cancelable: true, pointerId: 92, pointerType: 'mouse', button: 0, clientX: x, clientY: y, buttons: type === 'pointerup' ? 0 : 1}));
          const line = ed.pages()[n].strokes.at(-1), x0 = line.points[0];
          fire('pointerdown', P(30, 30)); fire('pointermove', P(120, 50)); fire('pointermove', P(125, 105)); fire('pointerup', P(125, 105));
          const picked = ed.state().selected;
          const mid = [(line.points[0] + line.points.at(-3)) / 2, (line.points[1] + line.points.at(-2)) / 2];
          fire('pointerdown', P(...mid)); fire('pointermove', P(mid[0] + 5, mid[1])); fire('pointermove', P(mid[0] + 10, mid[1])); fire('pointerup', P(mid[0] + 10, mid[1]));
          const after = ed.pages()[n].strokes.find(s => s.tool === 'technical' && Math.abs(s.points[0] - x0 - 10) < .2);
          return {picked, moved: !!after};
        }, last);
        assert.ok(moved.picked >= 1 && moved.moved, 'selected ink moves: ' + JSON.stringify(moved));
        await page.getByRole('button', {name: 'Delete selection', exact: true}).waitFor();
        await page.getByRole('button', {name: 'Undo', exact: true}).click();
        await page.getByRole('button', {name: 'Pencil', exact: true}).click();
        // Zoom: pages are redrawn from the ink lines, so pixels per screen point stay at full sharpness when zoomed in
        await page.getByRole('button', {name: 'View: zoom, whole page, finger drawing', exact: true}).click();
        await page.getByRole('button', {name: 'Zoom in', exact: true}).click(); await page.getByRole('button', {name: 'Zoom in', exact: true}).click();
        assert.equal(await page.getByRole('button', {name: 'Zoom to page width'}).textContent(), '156%');
        const sharp = await page.evaluate(() => { const c = [...document.querySelectorAll('.nb-page canvas:nth-of-type(2)')].find(x => x.width > 0); return c.width / parseFloat(c.style.width) / Math.min(3, devicePixelRatio); });
        assert.ok(sharp > .99, 'ink drawn at full screen resolution when zoomed: ' + sharp);
        await page.getByRole('button', {name: 'Zoom to page width'}).click();
        assert.equal(await page.getByRole('button', {name: 'View: zoom, whole page, finger drawing', exact: true}).textContent(), '100%', 'the zoom shows on the toolbar');
        await page.keyboard.press('Escape');
        // Fine tuning: a setting changed in Tune is kept for next time
        await page.getByRole('button', {name: 'Tool settings', exact: true}).click();
        await page.getByLabel('Smoothing').fill('0.6');
        assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('keepit-notebook-tools')).settings.pencil.smoothing), .6);
        await page.getByRole('img', {name: 'Sample stroke'}).waitFor();
        if (shots) await page.screenshot({path: `/tmp/sk/notebook-${size.toLowerCase()}-tune.png`});
        await page.evaluate(() => window.editor.closePanels());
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
        // Layers: a new page has Sketch below and Writing above; drawing goes on the layer in use; erasing on one layer
        // never touches another; hide, blend, merge down and undo
        await page.getByRole('button', {name: 'Add page', exact: true}).click();
        const lp = await page.evaluate(() => window.editor.pages().findIndex(p => !p.strokes.length));
        assert.deepEqual(await page.evaluate(n => window.editor.pages()[n].layers.map(l => l.name), lp), ['Sketch', 'Writing']);
        await page.getByRole('button', {name: 'Marker', exact: true}).click();
        await stroke(page, lp, [.15, .3], [.85, .3]); // on Writing
        await page.getByRole('button', {name: 'Layers', exact: true}).click();
        await page.getByRole('button', {name: 'Draw on Sketch'}).click();
        await page.evaluate(() => window.editor.closePanels());
        await stroke(page, lp, [.15, .4], [.85, .4]); // on Sketch
        assert.deepEqual(await page.evaluate(n => window.editor.pages()[n].strokes.map(s => s.layer || 0), lp), [1, 0]);
        const layerInk = n => page.evaluate(n => [...document.querySelectorAll('.nb-page')[n].querySelectorAll('canvas')].slice(1, 3).map(c => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let k = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 20) k++; return k; }), n);
        const [sketch0, writing0] = await layerInk(lp);
        await page.getByRole('button', {name: 'Eraser', exact: true}).click();
        await stroke(page, lp, [.5, .25], [.51, .45]); // across both strokes, erasing on Sketch only
        const [sketch1, writing1] = await layerInk(lp);
        assert.ok(sketch1 < sketch0 && writing1 === writing0, 'erasing on Sketch leaves Writing untouched');
        await page.getByRole('button', {name: 'Layers', exact: true}).click();
        await page.getByRole('button', {name: 'Hide Sketch'}).click();
        assert.equal(await page.evaluate(n => document.querySelectorAll('.nb-page')[n].querySelectorAll('canvas')[1].style.display, lp), 'none');
        await page.getByRole('button', {name: 'Show Sketch'}).click();
        await page.getByLabel('Writing blend mode').selectOption('multiply');
        assert.equal(await page.evaluate(n => document.querySelectorAll('.nb-page')[n].querySelectorAll('canvas')[2].style.mixBlendMode, lp), 'multiply');
        if (shots) await page.screenshot({path: `/tmp/sk/notebook-${size.toLowerCase()}-layers-panel.png`});
        await page.getByRole('button', {name: 'Add a layer'}).click();
        assert.equal(await page.evaluate(n => window.editor.pages()[n].layers.length, lp), 3);
        // a new layer goes just above the one in use (Sketch); merging a Multiply layer asks first, because the blend is not kept
        assert.deepEqual(await page.evaluate(n => window.editor.pages()[n].layers.map(l => l.name), lp), ['Sketch', 'Layer 3', 'Writing']);
        page.once('dialog', d => d.accept());
        await page.getByRole('button', {name: 'Merge Writing down'}).click();
        assert.deepEqual(await page.evaluate(n => [window.editor.pages()[n].layers.map(l => l.name), window.editor.pages()[n].strokes.map(s => s.layer || 0)], lp), [['Sketch', 'Layer 3'], [2, 0, 0]]); // writing, sketch, and the eraser stroke on Sketch
        await page.evaluate(() => window.editor.closePanels());
        await page.getByRole('button', {name: 'Undo', exact: true}).click();
        assert.deepEqual(await page.evaluate(n => window.editor.pages()[n].layers.map(l => l.name), lp), ['Sketch', 'Layer 3', 'Writing'], 'undo brings the layer back');
        // Landscape paper
        await page.getByRole('button', {name: 'Paper style', exact: true}).click();
        await page.getByLabel('Orientation').selectOption('landscape');
        await page.getByRole('dialog', {name: /Paper for page/}).getByRole('button', {name: 'Grid', exact: true}).click();
        assert.deepEqual(await page.evaluate(n => window.editor.pages()[n].mm, lp), [210, 148]);
        if (shots) await page.screenshot({path: `/tmp/sk/notebook-${size.toLowerCase()}-layers.png`});
        await page.getByRole('button', {name: 'Pencil', exact: true}).click();
        // PDF beside the page: any PDF from the library, switched freely; page jumps are remembered; a region can be
        // captured onto the page as a picture on the layer in use
        await page.evaluate(() => { const pdf = fetch('/fixtures/synthetic-text-5-pages.pdf').then(r => r.blob()); globalThis.keepitPdfLibrary = {list: async () => [{id: 'pdf-a', name: 'Study A'}, {id: 'pdf-b', name: 'Study B'}], read: async () => pdf}; });
        await page.getByRole('button', {name: 'PDF beside the page', exact: true}).click();
        await page.getByRole('button', {name: 'Open Study A'}).click();
        const pane = page.getByRole('region', {name: 'PDF beside the page'});
        await pane.getByText('/ 5').waitFor();
        await page.waitForFunction(() => document.querySelector('.nb-ref-page canvas')?.width > 0, null, {timeout: 15000});
        assert.equal(await page.evaluate(() => document.querySelector('.nb-shell').classList.contains('nb-stack')), size === 'IPHONE', 'side by side on iPad, stacked on iPhone');
        await page.getByRole('button', {name: 'Choose another PDF'}).click();
        await page.getByRole('button', {name: 'Open Study B'}).click();
        await page.waitForFunction(() => document.querySelector('.nb-ref-name').textContent === 'Study B');
        await page.getByLabel('PDF page', {exact: true}).fill('3'); await page.getByLabel('PDF page', {exact: true}).press('Enter');
        await page.waitForFunction(() => JSON.parse(localStorage.getItem('keepit-journal-pdf-pages') || '{}')['pdf-b'] === 3, null, {timeout: 5000});
        await page.getByRole('button', {name: 'PDF beside the page', exact: true}).click();
        assert.match(await page.getByRole('dialog', {name: 'PDF beside the page'}).textContent(), /Recent[\s\S]*Study B[\s\S]*Study A[\s\S]*Your library/);
        await page.evaluate(() => window.editor.closePanels());
        const imagesBefore = await page.evaluate(() => window.editor.pages().reduce((n, p) => n + p.images.length, 0));
        await page.getByRole('button', {name: 'Capture a region onto the page'}).click();
        await page.waitForFunction(() => [...document.querySelectorAll('.nb-ref-page')].some(p => p.querySelector('canvas')));
        const slot = await page.evaluate(() => { const sc = document.querySelector('.nb-ref-scroll').getBoundingClientRect(); const p = [...document.querySelectorAll('.nb-ref-page')].find(x => { const r = x.getBoundingClientRect(); return r.top < sc.bottom - 40 && r.bottom > sc.top + 40; }); const r = p.getBoundingClientRect(); return {x: r.left, y: Math.max(r.top, sc.top), w: r.width, h: Math.min(r.bottom, sc.bottom) - Math.max(r.top, sc.top)}; });
        await page.mouse.move(slot.x + slot.w * .2, slot.y + slot.h * .2); await page.mouse.down();
        await page.mouse.move(slot.x + slot.w * .6, slot.y + slot.h * .5, {steps: 5}); await page.mouse.up();
        await page.waitForFunction(n => window.editor.pages().reduce((k, p) => k + p.images.length, 0) === n + 1, imagesBefore, {timeout: 10000});
        const pic = await page.evaluate(() => { const p = window.editor.pages().find(p => p.images.length); const im = p.images.at(-1); return {layer: im.layer, w: im.w, src: im.src.slice(0, 22), current: p.layers.at(-1).id}; });
        assert.equal(pic.src, 'data:image/png;base64,'); assert.ok(pic.w > 5, 'captured at its real size');
        // The capture lands selected, ready to move or turn; the turn buttons rotate a picture too.
        assert.deepEqual(await page.evaluate(() => [window.editor.state().tool, window.editor.state().selectedPictures]), ['select', 1]);
        await page.getByRole('button', {name: 'Turn right 90°'}).click();
        assert.equal(await page.evaluate(() => window.editor.pages().flatMap(p => p.images).at(-1).rot), 90, 'the picture turned');
        if (shots) await page.screenshot({path: `/tmp/sk/capture-turned-${size.toLowerCase()}.png`});
        await page.evaluate(() => window.editor.closePanels());
        // With the pencil, a hand resting on the PDF neither starts nor spoils a capture.
        await page.getByRole('button', {name: 'Capture a region onto the page'}).click();
        // iPad: a pencil touch on the PDF while capturing is kept from scrolling it; a finger still scrolls.
        assert.deepEqual(await page.evaluate(() => {
          const sc = document.querySelector('.nb-ref-scroll'), touch = kind => { try { return new TouchEvent('touchstart', {cancelable: true, bubbles: true, changedTouches: [new Touch({identifier: kind === 'stylus' ? 1 : 2, target: sc, touchType: kind})]}); } catch { return null; } };
          const pen = touch('stylus'), finger = touch('direct'); if (!pen || pen.changedTouches[0].touchType !== 'stylus') return [true, false]; // only Safari knows a stylus touch
          sc.dispatchEvent(pen); sc.dispatchEvent(finger); return [pen.defaultPrevented, finger.defaultPrevented];
        }), [true, false]);
        const palm = await page.evaluate(async () => {
          const sc = document.querySelector('.nb-ref-scroll'), v = sc.getBoundingClientRect();
          const slot = [...document.querySelectorAll('.nb-ref-page')].find(x => { const r = x.getBoundingClientRect(); return r.top < v.bottom - 40 && r.bottom > v.top + 40; }), r = slot.getBoundingClientRect();
          const at = (fx, fy) => ({clientX: r.left + r.width * fx, clientY: Math.max(v.top + 5, r.top) + Math.min(r.height, v.height - 10) * fy});
          const fire = (target, type, id, kind, pt) => target.dispatchEvent(new PointerEvent(type, {bubbles: true, cancelable: true, pointerId: id, pointerType: kind, buttons: type === 'pointerup' ? 0 : 1, ...pt}));
          const before = window.editor.pages().reduce((k, p) => k + p.images.length, 0);
          fire(slot, 'pointerdown', 31, 'pen', at(.2, .2));
          fire(slot, 'pointerdown', 32, 'touch', at(.7, .8)); // the palm comes down
          fire(sc, 'pointermove', 31, 'pen', at(.4, .35)); fire(sc, 'pointermove', 32, 'touch', at(.72, .82));
          fire(sc, 'pointerup', 32, 'touch', at(.72, .82)); // and lifts before the pencil
          fire(sc, 'pointermove', 31, 'pen', at(.55, .5)); fire(sc, 'pointerup', 31, 'pen', at(.55, .5));
          for (let i = 0; i < 100 && window.editor.pages().reduce((k, p) => k + p.images.length, 0) === before; i++) await new Promise(r => setTimeout(r, 50));
          return {added: window.editor.pages().reduce((k, p) => k + p.images.length, 0) - before, leftover: document.querySelectorAll('.nb-marquee').length};
        });
        assert.deepEqual(palm, {added: 1, leftover: 0}, 'the pencil captures despite the palm');
        // Insert a picture from the device: it lands on the page in view, selected
        const picsBefore = await page.evaluate(() => window.editor.pages().reduce((k, p) => k + p.images.length, 0));
        const chooser = page.waitForEvent('filechooser');
        await page.getByRole('button', {name: 'Insert a picture'}).click();
        await (await chooser).setFiles({name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAAFklEQVR4XmM8ISfHgA0wYRVlYCBDAgBmJgEMaF/H9wAAAABJRU5ErkJggg==', 'base64')});
        await page.waitForFunction(n => window.editor.pages().reduce((k, p) => k + p.images.length, 0) === n + 1, picsBefore, {timeout: 10000});
        const inserted = await page.evaluate(() => { const im = window.editor.pages().flatMap(p => p.images).at(-1); return {ratio: Math.round(im.h / im.w * 100) / 100, selected: window.editor.state().selectedPictures, shown: !!im.img}; });
        assert.deepEqual(inserted, {ratio: .5, selected: 1, shown: true}, 'the picture keeps its shape, shows and is selected');
        await page.evaluate(() => window.editor.closePanels());
        if (shots) await page.screenshot({path: `/tmp/sk/notebook-${size.toLowerCase()}-pdf.png`});
        await page.getByRole('button', {name: 'Close the PDF', exact: true}).first().click();
        assert.equal(await page.evaluate(() => document.querySelector('.nb-ref').hidden), true);
        // Autosave: shortly after writing stops, the pages reach the note's draft
        await page.waitForFunction(() => window.changes > 0, null, {timeout: 8000});
        // ...as a light draft (150 dpi) while writing; saving makes every page at full quality again (below, 300 dpi)
        const autosaves = await page.evaluate(() => window.changes);
        await stroke(page, 0, [.3, .3], [.5, .32]);
        await page.waitForFunction(n => window.changes > n, autosaves, {timeout: 10000});
        const draftWidths = await page.evaluate(async () => Promise.all(window.lastAssets.map(async a => (await createImageBitmap(a.blob)).width)));
        assert.ok(draftWidths.some(w => [148, 210].some(mm => w === Math.round(mm * 150 / 25.4))), 'the page just written was autosaved as a draft: ' + draftWidths);
        // Saving: every page becomes a PNG picture with its ink inside; reopening restores it exactly
        const result = await page.evaluate(async () => {
          const before = window.editor.pages().map(p => JSON.stringify(window.nb.pageRecord(p)));
          const {document: doc, assets} = await window.editor.read();
          const pngs = await Promise.all(assets.map(async a => [...new Uint8Array(await a.blob.slice(0, 8).arrayBuffer())]));
          window.editor.destroy();
          const again = window.nb.mountNotebook({element: document.getElementById('ed'), toolbar: document.getElementById('tools'), document: doc, assets, onChange() {}});
          await again.read();
          const after = again.pages().map(p => JSON.stringify(window.nb.pageRecord(p)));
          const bmp = await createImageBitmap(assets[0].blob); const width = bmp.width;
          return {width, figures: doc.content.length, notebook: window.nb.isNotebook(doc), alt: doc.content.every(n => n.attrs.alt === window.nb.PAGE_ALT), png: pngs.every(b => b[1] === 80 && b[2] === 78 && b[3] === 71), same: JSON.stringify(before) === JSON.stringify(after), names: assets.map(a => a.name)};
        });
        assert.equal(result.figures, 4); assert.equal(result.width, Math.round(148 * 300 / 25.4), 'pages are saved at 300 dpi'); assert.ok(result.notebook && result.alt && result.png, 'pages are PNG figures'); assert.ok(result.same, 'reopened pages are identical');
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
        // Ink has no holes: a tight back-and-forth scribble (where outlines used to cross themselves) is solid all along
        // its path, and a see-through stroke is one even tone where it crosses itself.
        const solid = await page.evaluate(() => {
          const nb = window.nb, out = {};
          for (const tool of ['highlighter', 'marker', 'technical']) {
            // back and forth like scribbling over a word, with the small jitter real pencil input has
            let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - .5;
            const pts = []; for (let i = 0; i <= 400; i++) { const t = i / 400, tri = Math.abs(((t * 10) % 2) - 1); pts.push(5 + tri * 35 + rnd() * .3, 15 + t * 8 + rnd() * .3, (tool === 'technical' ? .5 : tool === 'marker' ? 3 : 6) * (1 + rnd() * .4)); }
            const c = document.createElement('canvas'); c.width = c.height = 600; const x = c.getContext('2d'); x.scale(12, 12);
            nb.drawStroke(x, {tool, color: '#ff0000', opacity: .5, points: pts});
            const d = x.getImageData(0, 0, 600, 600).data, alphas = new Set(); let holes = 0;
            for (let i = 0; i < pts.length; i += 3) { const px = Math.round(pts[i] * 12), py = Math.round(pts[i + 1] * 12), a = d[(py * 600 + px) * 4 + 3]; if (a === 0) holes++; else alphas.add(Math.round(a / 8)); }
            out[tool] = {holes, tones: alphas.size};
          }
          return out;
        });
        for (const [tool, r] of Object.entries(solid)) assert.ok(r.holes === 0 && r.tones === 1, tool + ' ink is solid and even: ' + JSON.stringify(solid));
        // KI-079: a drawing from the earlier sketchbook opens in the Journal's drawing window with its layers and strokes,
        // on one page, and saves as a Journal page.
        await page.evaluate(async drawingPath => {
          const old = await import('/' + drawingPath), k = 300 / 25.4;
          const c = document.createElement('canvas'); c.width = Math.round(148 * k); c.height = Math.round(105 * k);
          const png = await new Promise(r => c.toBlob(r, 'image/png'));
          const blob = await old.packPage(png, {version: 1, mm: [148, 105], size: 'A5', guide: 'Dots', guideSpacing: 'Medium', guidePrint: true, dpi: 300, activeLayer: 0,
            layers: [{id: 0, name: 'Base', visible: true, opacity: 1, blend: 'source-over'}, {id: 1, name: 'Shading', visible: false, opacity: .5, blend: 'multiply'}],
            strokes: [{id: 1, layer: 0, opacity: 1, tool: 'Pen', color: '#1b2a38', soft: 1, points: [{x: 20 * k, y: 30 * k, width: 4}, {x: 120 * k, y: 60 * k, width: 4}]},
              {id: 2, layer: 1, opacity: .7, tool: 'Pencil', color: '#664422', soft: 1, points: [{x: 30 * k, y: 70 * k, width: 6}, {x: 100 * k, y: 80 * k, width: 6}]}]});
          const page = window.nb.fromSketch(await old.readPage(blob)); await window.nb.decodeImages(page);
          window.converted = new Promise(ok => window.nb.journalDrawing({page, commit: async file => ok(file)}));
        }, modules.paths.drawing);
        const win = page.getByRole('dialog', {name: 'Note drawing'});
        await win.locator('.nb-page').first().waitFor();
        assert.equal(await win.getByRole('button', {name: 'Add page', exact: true}).isVisible(), false, 'a drawing is one page');
        // Changing the paper of a drawing with its own size keeps the size, and does not change the Journal's default paper.
        const defaultBefore = await page.evaluate(() => localStorage.getItem('keepit-notebook-styles'));
        await win.getByRole('button', {name: 'Paper style', exact: true}).click();
        await win.getByRole('button', {name: 'Grid', exact: true}).click();
        assert.equal(await page.evaluate(() => localStorage.getItem('keepit-notebook-styles')), defaultBefore);
        await win.getByRole('button', {name: 'Layers', exact: true}).click();
        assert.equal(await win.getByRole('button', {name: 'Show Shading'}).count(), 1, 'the hidden layer is still there, still hidden');
        assert.equal(await win.getByRole('button', {name: 'Hide Base'}).count(), 1);
        if (shots && size === 'IPAD') await page.screenshot({path: `/tmp/sk/journal-old-sketch-${name}.png`});
        await win.getByRole('button', {name: 'Save drawing'}).click();
        const reopened = await page.evaluate(async () => { const f = await window.converted; const p = await window.nb.readNotebookPage(f); return {name: f.name, mm: p.mm, strokes: p.strokes.map(s => [s.tool, s.layer || 0]), layers: p.layers.map(l => l.name), paper: p.style.template}; });
        assert.deepEqual(reopened, {name: 'KeepIt drawing.png', mm: [148, 105], strokes: [['pen', 0], ['pencil', 1]], layers: ['Base', 'Shading'], paper: 'grid'});
        await win.waitFor({state: 'detached'});
        // Phone and iPad: nothing scrolls sideways
        assert.ok(await page.evaluate(() => document.querySelector('.note-canvas').scrollWidth <= innerWidth + 1), 'no sideways scrolling');
        assert.deepEqual(errors, [], errors.join('\n'));
        await page.close();
        console.log(`KEEPIT_NOTEBOOK_${size}_${name}_PASS`);
      }
    } finally { await browser.close(); }
  }
} finally { server.close(); }
