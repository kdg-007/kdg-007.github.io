import test from 'node:test';
import assert from 'node:assert/strict';
import {parseWhen, timeScale} from '../../thinkit/ae77075fb58b3483a94b/assets/timeline-dates.js';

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
