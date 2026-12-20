// KI-087: non-working days at a glance in LiveIt's calendar (connected build). Weekends and Philippine holidays are
// tinted and marked by shape, each day says what it is, days off follow the person's own working days, and items in a
// day come in a fixed order (all-day first, then by time). Synthetic events only.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync, statSync} from 'node:fs';
import {resolve, extname, sep} from 'node:path';
import {createRequire} from 'node:module';
const {chromium, webkit} = createRequire(resolve('package.json'))('playwright');
const root = resolve('.');
const mime = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json'};
const server = createServer((req, res) => {
  const p = new URL(req.url, 'http://x').pathname, f = resolve(root, '.' + p + (p.endsWith('/') ? 'index.html' : ''));
  try { if (!f.startsWith(root + sep) || !statSync(f).isFile()) throw 0; res.writeHead(200, {'Content-Type': mime[extname(f)] || 'application/octet-stream'}).end(readFileSync(f)); }
  catch { res.writeHead(404).end(); }
});
await new Promise(ok => server.listen(0, '127.0.0.1', ok));
const origin = 'http://127.0.0.1:' + server.address().port;
try {
  for (const [engine, name] of [[chromium, 'CHROMIUM'], ...(process.env.KEEPIT_BROWSER_ENGINE === 'chromium' ? [] : [[webkit, 'WEBKIT']])]) {
    const browser = await engine.launch({headless: true});
    try {
      const page = await browser.newPage({viewport: {width: 1180, height: 900}});
      const errors = []; page.on('pageerror', e => errors.push(e.message));
      await page.clock.setFixedTime(new Date('2026-12-22T10:00:00+08:00'));
      await page.goto(origin + '/partners/liveit/thinkit/connected-w18e-c15396/index.html');
      await page.locator('[data-action="nav"][data-view="calendar"]:visible').first().click();
      // a timed event and an all-day trip; the trip comes first in its day
      async function event(body, date, time, allDay) {
        await page.locator('[data-action="capture"][data-type="event"]').first().click();
        await page.fill('#captureBody', body); await page.fill('#captureDate', date);
        if (allDay) await page.check('#captureAllDay'); else await page.fill('#captureTime', time);
        await page.locator('dialog[open] button[type=submit], dialog[open] .button.primary').first().click();
        await page.locator('[data-action="nav"][data-view="calendar"]:visible').first().click();
      }
      await event('Synthetic review', '2026-12-16', '14:00');
      await event('Synthetic standup', '2026-12-16', '09:30');
      await event('Synthetic outing', '2026-12-16', null, true);
      await page.locator('[data-action="calendar-mode"][data-mode="month"]').first().click();
      const cell = d => page.locator(`.calendar-grid [data-action="calendar-day"][data-date="${d}"]`);
      // kinds of day
      assert.match(await cell('2026-12-25').getAttribute('class'), /day-regular/);
      assert.match(await cell('2026-12-25').getAttribute('aria-label'), /Christmas Day \(Regular holiday\)/);
      assert.match(await cell('2026-12-24').getAttribute('class'), /day-special/);
      assert.match(await cell('2026-12-19').getAttribute('class'), /day-weekend/);
      assert.match(await cell('2026-12-19').getAttribute('aria-label'), /day off/);
      assert.match(await cell('2026-12-21').getAttribute('class'), /day-work\b/);
      assert.equal(await cell('2026-12-25').locator('.calendar-dayname').textContent(), 'Christmas Day', 'the holiday is named in its day');
      assert.equal(await cell('2026-12-25').locator('.day-marker.filled').count(), 1, 'a regular holiday has a filled dot, not colour alone');
      assert.equal(await cell('2026-12-24').locator('.day-marker.ring').count(), 1, 'a special non-working day has a ring');
      assert.equal(await cell('2026-12-22').locator('.calendar-daynum.is-today').count(), 1, 'today is marked');
      // the tints are quiet and differ from a working day
      const bg = async d => cell(d).evaluate(e => getComputedStyle(e).backgroundColor);
      const [work, off, hol] = [await bg('2026-12-21'), await bg('2026-12-19'), await bg('2026-12-25')];
      assert.notEqual(work, off); assert.notEqual(work, hol);
      const sat = c => { const n = c.match(/[\d.]+/g).map(Number), k = c.startsWith('color(') ? 1 : 255, [r, g, b] = c.startsWith('color(') ? n.slice(0, 3) : n.slice(0, 3); return (Math.max(r, g, b) - Math.min(r, g, b)) / k; };
      assert.ok(sat(hol) < .12, 'holiday tint stays muted: ' + hol);
      // order inside a day: all-day first, then by time
      const marks = await cell('2026-12-16').locator('.calendar-mark').allTextContents();
      assert.match(marks[0], /Synthetic outing/); assert.match(marks[1], /9:30a/); assert.match(marks[2], /\+1 more/);
      assert.ok(await page.locator('.day-legend').isVisible(), 'a legend explains the marks');
      // your own working days: Saturday becomes a working day
      await page.locator('[data-action="days-off"]').click();
      await page.locator('[data-action="days-work"][data-day="5"]').click();
      assert.match(await cell('2026-12-19').getAttribute('class'), /day-work\b/);
      assert.match(await cell('2026-12-26').getAttribute('class'), /day-work\b/);
      // holidays can be turned off
      await page.locator('[data-action="days-holidays"][data-value="none"]').click();
      assert.match(await cell('2026-12-25').getAttribute('class'), /day-work\b/);
      await page.locator('[data-action="days-holidays"][data-value="ph"]').click();
      await page.locator('[data-action="days-work"][data-day="5"]').click();
      // the week view names its weekdays; the day view says what the day is before anything else
      await page.locator('[data-action="calendar-mode"][data-mode="week"]').first().click();
      assert.match(await page.locator('.calendar-week .calendar-head').first().textContent(), /Mon/);
      await page.locator('[data-action="calendar-mode"][data-mode="month"]').first().click();
      await cell('2026-12-25').click();
      const banner = page.locator('.day-banner');
      assert.match(await banner.textContent(), /Christmas Day · Regular holiday · not a working day/);
      const order = await page.locator('.day-banner, [aria-label="Scheduled and due"]').evaluateAll(n => n.map(x => x.className || x.getAttribute('aria-label')));
      assert.match(order[0], /day-banner/);
      assert.deepEqual(errors, []);
      console.log(`LIVEIT_DAYS_OFF_AT_A_GLANCE_${name}_PASS`);
    } finally { await browser.close(); }
  }
} finally { server.close(); }
