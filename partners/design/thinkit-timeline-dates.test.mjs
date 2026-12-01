import test from 'node:test';
import assert from 'node:assert/strict';
import {parseWhen, describeWhen, timeScale, yearTicks} from '../../thinkit/ae77075fb58b3483a94b/assets/timeline-dates.js';

test('dates are read the way history notes write them', () => {
  const at = t => { const w = parseWhen(t);return [Math.floor(w.start), Math.floor(w.end - 1e-6), w.precision, w.approx, w.uncertain]; };
  assert.deepEqual(at('17th century'), [1600, 1699, 'century', false, false]);
  assert.deepEqual(at('18th–19th centuries'), [1700, 1899, 'century', false, false]);
  assert.deepEqual(at('Early 1900s*'), [1900, 1933, 'century', true, true]);
  assert.deepEqual(at('Early 20th century'), [1900, 1933, 'century', true, false]);
  assert.deepEqual(at('1913–1921*'), [1913, 1921, 'range', false, true]);
  assert.deepEqual(at('1913-21'), [1913, 1921, 'range', false, false]);
  assert.deepEqual(at('After 1935; by 1948*'), [1936, 1948, 'range', true, true]);
  assert.deepEqual(at('26 Oct 1936'), [1936, 1936, 'day', false, false]);
  assert.deepEqual(at('June 18, 1955'), [1955, 1955, 'day', false, false]);
  assert.deepEqual(at('Jul 1956'), [1956, 1956, 'month', false, false]);
  assert.deepEqual(at('mid 1950s'), [1953, 1956, 'decade', true, false]);
  assert.deepEqual(at('c. 1880'), [1880, 1880, 'year', true, false]);
  assert.deepEqual(at('3500 BCE*'), [-3500, -3500, 'year', false, true]);
  assert.deepEqual(at('10000–8000 BCE*'), [-10000, -8000, 'range', false, true]);
  assert.deepEqual(at('30–20 BCE'), [-30, -20, 'range', false, false]);
  assert.deepEqual(at('200 BCE–600 CE'), [-200, 600, 'range', false, false]);
  assert.deepEqual(at('70–80 CE'), [70, 80, 'range', false, false]);
  assert.deepEqual(at('6th century BCE'), [-599, -500, 'century', false, false]);
  assert.deepEqual(at('1580s–17th century*'), [1580, 1699, 'range', false, true]);
  assert.deepEqual(at('1633–1640s'), [1633, 1649, 'range', false, false]);
  assert.deepEqual(at('1830s–1860s'), [1830, 1869, 'range', false, false]);
  assert.ok(parseWhen('9600–8200 BCE').start < parseWhen('3500 BCE').start && parseWhen('312 BCE').start < parseWhen('AD 79').start);
  assert.equal(describeWhen(parseWhen('200 BCE–600 CE')), 'Placed at 200 BCE–600 CE (a span)');
  assert.equal(parseWhen('soon').ok, false);
  assert.ok(parseWhen('18 Jun 1955').start < parseWhen('Jul 1956').start);
  assert.ok(parseWhen('18 Sep 1957').start > parseWhen('Jul 1956').start);
});

test('three time scales: even, to scale and compressed', () => {
  const ev = ['1600', '1902', '1935', '1955', '1959'].map((w, i) => ({id: String(i), when: parseWhen(w)}));
  const even = timeScale(ev, 'even', 0, 1000), real = timeScale(ev, 'true', 0, 1000), squeeze = timeScale(ev, 'compressed', 0, 1000, 2);
  const gaps = sc => ev.slice(1).map((e, i) => sc.x(e) - sc.x(ev[i]));
  assert.ok(Math.max(...gaps(even)) - Math.min(...gaps(even)) < 1e-6, 'even spacing');
  assert.ok(gaps(real)[0] > 10 * gaps(real)[3], 'to scale: 1600→1902 dwarfs 1955→1959');
  assert.ok(gaps(squeeze)[0] < gaps(real)[0] / 2 && squeeze.breaks.length >= 1, 'compressed: long gaps are cut and marked');
  assert.ok(ev.every((e, i) => !i || squeeze.x(e) > squeeze.x(ev[i - 1])), 'order kept');
});

test('ticks read BCE and CE across the year 1', () => {
  assert.deepEqual(yearTicks(-10500, 2100, 1100).map(k => k.label), ['10000 BCE', '8000 BCE', '6000 BCE', '4000 BCE', '2000 BCE', '1 CE', '2000 CE']);
});
