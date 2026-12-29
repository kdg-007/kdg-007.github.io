// KI-093 Finding a PDF beside the Journal among thousands, and opening it visibly.
// - Every word typed must appear, in any order and case, with accents and - _ . ignored; names and tags are searched.
// - The best matches come first; only 50 are drawn, with "Show more"; Enter opens the top match.
// - Choosing a PDF shows the pane at once with the PDF's name and progress; if it cannot open, the pane says why and offers Try again.
// Synthetic library of 3,000 PDFs with made-up names. Chromium and WebKit.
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

try {
  for (const [engine, name] of process.env.STABILITY_CHROMIUM_ONLY || process.env.KEEPIT_BROWSER_ENGINE === 'chromium' ? [[chromium, 'CHROMIUM']] : [[chromium, 'CHROMIUM'], [webkit, 'WEBKIT']]) {
    const browser = await engine.launch({headless: true});
    try {
      const page = await browser.newPage({viewport: {width: 1180, height: 820}}), errors = []; page.on('pageerror', e => errors.push(e.message));
      await page.goto(origin + '/notebook.html');
      await page.evaluate(async path => {
        localStorage.clear();
        const words = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Kappa', 'Sigma', 'Omega', 'Theta', 'Lambda', 'Zeta'];
        const list = Array.from({length: 3000}, (_, i) => ({id: 'p' + i, name: `${1990 + i % 35}-${words[i % 10]}-${words[(i * 7) % 10]}-Handbook-${i}`, bytes: 1e6 + i * 1000, date: new Date(Date.UTC(2020, 0, 1 + i)).toISOString(), tags: i % 100 === 0 ? ['facade'] : [], kind: ''}));
        list.push({id: 'glass', name: '2007-Schöne-Glass-Construction_Manual', bytes: 48e6, date: '2026-12-01T00:00:00Z', tags: ['envelope'], kind: 'Manual'});
        list.push({id: 'broken', name: 'Broken Sample', bytes: 1000, date: '2026-01-01T00:00:00Z', tags: [], kind: ''});
        window.reads = [];
        let release; window.releaseRead = () => release?.();
        const pdf = fetch('/mixed.pdf').then(r => r.blob());
        globalThis.keepitPdfLibrary = {list: async () => list, read: async id => {
          window.reads.push(id);
          if (id === 'broken') throw new Error('OneDrive did not answer.');
          if (id === 'glass') await new Promise(ok => { release = ok; });
          return pdf;
        }};
        const nb = window.nb = await import('/' + path), book = await nb.blankNotebook();
        window.editor = nb.mountNotebook({element: document.getElementById('ed'), toolbar: document.getElementById('tools'), document: book.document, assets: book.assets, onChange: () => {}});
      }, notebookPath);
      await page.locator('.nb-page').first().waitFor();
      await page.getByRole('button', {name: 'PDF beside the page', exact: true}).click();
      const find = page.getByRole('searchbox', {name: 'Find a PDF'}), rows = page.locator('.nb-pdf-row'), count = page.locator('.nb-pdf-count');
      await rows.first().waitFor();
      assert.equal(await rows.count(), 50, 'only 50 drawn at first');
      assert.match(await count.innerText(), /3,002 PDFs in your library/);
      await page.getByRole('button', {name: 'Show more PDFs'}).click();
      assert.equal(await rows.count(), 150, 'more on request');
      // Words in any order, any case, accents and separators ignored.
      await find.fill('manual GLASS schone');
      await page.waitForFunction(() => document.querySelectorAll('.nb-pdf-row').length === 1 && document.querySelectorAll('.nb-pdf-row mark').length === 3);
      assert.match(await count.innerText(), /^1 of 3,002 PDFs match/);
      assert.deepEqual(await page.locator('.nb-pdf-row mark').allInnerTexts(), ['Schöne', 'Glass', 'Manual'], 'the matched words are marked');
      assert.match(await rows.first().innerText(), /48 MB/);
      // A tag finds it too; the best match (start of a word in the name) comes before a tag-only match.
      await find.fill('facade');
      await page.waitForFunction(() => document.querySelectorAll('.nb-pdf-row').length === 30);
      await find.fill('envelope');
      await page.waitForFunction(() => document.querySelector('.nb-pdf-row')?.title === '2007-Schöne-Glass-Construction_Manual');
      // Many matches: start of the name ranks first.
      await find.fill('2007 kappa');
      await page.waitForFunction(() => /^2007-.*Kappa/.test(document.querySelector('.nb-pdf-row')?.title || ''));
      await find.fill('no such words here');
      await page.waitForFunction(() => /No PDF matches/.test(document.querySelector('.nb-pdf-count')?.textContent || ''));
      // Enter opens the top match; the pane shows straight away while the PDF is still coming.
      await find.fill('glass manual');
      await page.waitForFunction(() => document.querySelectorAll('.nb-pdf-row').length === 1 && document.querySelectorAll('.nb-pdf-row mark').length === 2);
      await find.press('Enter');
      await page.locator('.nb-ref-status').getByText(/Getting|Opening/).waitFor();
      assert.match(await page.locator('.nb-ref-status').innerText(), /2007-Schöne-Glass-Construction_Manual \(48 MB\)/);
      assert.equal(await page.locator('.nb-ref-name').innerText(), '2007-Schöne-Glass-Construction_Manual');
      await page.evaluate(() => window.releaseRead());
      await page.waitForFunction(() => document.querySelector('.nb-ref-page canvas')?.width > 0, null, {timeout: 15000});
      assert.equal(await page.locator('.nb-ref-status').count(), 0);
      // A PDF that cannot be read says so in the pane, with Try again.
      await page.getByRole('button', {name: 'Choose another PDF'}).click();
      await find.fill('broken');
      await page.getByRole('button', {name: 'Open Broken Sample'}).click();
      await page.locator('.nb-ref-status').getByText('Could not open Broken Sample. OneDrive did not answer.').waitFor();
      await page.locator('.nb-ref-status').getByRole('button', {name: 'Try again'}).click();
      await page.waitForFunction(() => window.reads.filter(r => r === 'broken').length === 2);
      // Recent opens are listed first when nothing is typed.
      await page.locator('.nb-ref-status').getByRole('button', {name: 'Choose another PDF'}).click();
      await page.locator('.nb-pdf-items h4').first().waitFor();
      assert.equal(await page.locator('.nb-pdf-items h4').first().textContent(), 'Recent');
      assert.equal(await rows.first().getAttribute('title'), '2007-Schöne-Glass-Construction_Manual', 'the PDF opened last is first under Recent');
      assert.deepEqual(errors, []);
      console.log(`KEEPIT_JOURNAL_PDF_FINDER_${name}_PASS`);
    } finally { await browser.close(); }
  }
} finally { server.close(); }
