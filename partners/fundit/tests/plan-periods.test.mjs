// The plan, by pay period: paydays come from each user's own income schedules, or the calendar month when there are
// none. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../app/engine.mjs?v=13';

const P = n => n * 100;
function setup() {
  const ws = F.createWorkspace({currency: 'PHP'});
  const bank = F.addAccount(ws, {name: 'Bank', type: 'bank', openingMinor: P(100000), openingDate: '2027-01-01'});
  return {ws, bank};
}
const income = (ws, bank, schedule, amount = 20000, name = 'Pay') => F.addIncomeSource(ws, {name, accountId: bank.id, expectedMinor: P(amount), schedule});
const bill = (ws, name, amount, schedule, extra = {}) => F.addObligation(ws, {name, amountMinor: P(amount), schedule, ...extra});
const occOf = (ws, ob, due) => ws.occurrences.find(o => o.obligationId === ob.id && (!due || o.dueDate === due));

test('twice a month on the 15th and last day: two periods, each bill in the period of the payday before it', () => {
  const {ws, bank} = setup();
  income(ws, bank, {freq: 'semimonthly', anchor: '2027-01-01', days: [15, 'last']});
  bill(ws, 'Water', 600, {freq: 'monthly', anchor: '2027-01-20'});
  bill(ws, 'Rent', 15000, {freq: 'monthly', anchor: '2027-02-05'});
  const pl = F.planMonth(ws, '2027-01', {on: '2027-01-16'});
  assert.equal(pl.mode, 'payday');
  assert.deepEqual(pl.periods.map(p => [p.start, p.end]), [['2027-01-15', '2027-01-30'], ['2027-01-31', '2027-02-14']]);
  assert.deepEqual(pl.periods[0].lines.map(l => l.name), ['Water']);
  assert.deepEqual(pl.periods[1].lines.map(l => l.name), ['Rent'], 'due Feb 5, paid from the Jan 31 pay');
  assert.equal(pl.periods[0].leftMinor, P(20000 - 600));
  assert.equal(pl.totals.incomeMinor, P(40000));
  assert.equal(pl.totals.coversMinor, pl.periods[0].coversMinor + pl.periods[1].coversMinor, 'a month is the sum of its periods');
  assert.equal(pl.periods[0].current, true);
});

test('other ways of being paid: weekly, every two weeks, several incomes on different days', () => {
  let {ws, bank} = setup();
  income(ws, bank, {freq: 'weekly', anchor: '2027-01-01'});
  assert.deepEqual(F.planMonth(ws, '2027-01').periods.map(p => p.payday), ['2027-01-01', '2027-01-08', '2027-01-15', '2027-01-22', '2027-01-29']);
  ({ws, bank} = setup());
  income(ws, bank, {freq: 'fortnightly', anchor: '2027-01-08'});
  const two = F.planMonth(ws, '2027-01').periods;
  assert.deepEqual(two.map(p => [p.start, p.end]), [['2027-01-08', '2027-01-21'], ['2027-01-22', '2027-02-04']]);
  ({ws, bank} = setup());
  income(ws, bank, {freq: 'monthly', anchor: '2027-01-10'}, 30000, 'Job');
  income(ws, bank, {freq: 'monthly', anchor: '2027-01-25'}, 8000, 'Rental income');
  const both = F.planMonth(ws, '2027-01').periods;
  assert.deepEqual(both.map(p => [p.payday, p.incomeMinor]), [['2027-01-10', P(30000)], ['2027-01-25', P(8000)]]);
});

test('no regular payday (a business, irregular earnings): the calendar month, with a quarterly bill saved up over three months', () => {
  const {ws} = setup();
  bill(ws, 'Insurance', 9000, {freq: 'quarterly', anchor: '2027-03-10'});
  assert.equal(F.planMode(ws), 'month');
  const jan = F.planMonth(ws, '2027-01'), mar = F.planMonth(ws, '2027-03');
  assert.equal(jan.periods.length, 1); assert.equal(jan.periods[0].byMonth, true);
  assert.deepEqual(jan.periods[0].lines.map(l => [l.type, l.amountMinor]), [['saving', P(3000)]]);
  assert.deepEqual(mar.periods[0].lines.map(l => [l.type, l.amountMinor, l.savedBeforeMinor]), [['bill', P(3000), P(6000)]]);
});

test('choosing "by calendar month" in Settings works even with a regular payday', () => {
  const {ws, bank} = setup();
  income(ws, bank, {freq: 'semimonthly', anchor: '2027-01-01', days: [15, 'last']});
  ws.settings.planBy = 'month';
  const pl = F.planMonth(ws, '2027-01');
  assert.equal(pl.mode, 'month'); assert.equal(pl.periods.length, 1); assert.equal(pl.totals.incomeMinor, P(40000));
});

test('move a bill to the next pay period, then put it back', () => {
  const {ws, bank} = setup();
  income(ws, bank, {freq: 'semimonthly', anchor: '2027-01-01', days: [15, 'last']});
  const ob = bill(ws, 'Phone', 1200, {freq: 'monthly', anchor: '2027-01-18'});
  F.planMonth(ws, '2027-01');
  const occ = occOf(ws, ob, '2027-01-18');
  assert.equal(F.moveToNextPeriod(ws, occ.id), '2027-01-31');
  let pl = F.planMonth(ws, '2027-01');
  assert.equal(pl.periods[0].lines.length, 0);
  assert.deepEqual(pl.periods[1].lines.filter(l => l.moved).map(l => l.name), ['Phone']);
  F.resetPlanDate(ws, occ.id);
  pl = F.planMonth(ws, '2027-01');
  assert.deepEqual(pl.periods[0].lines.map(l => l.name), ['Phone']);
});

test('items for one person are grouped, and Mark sent pays them all at once', () => {
  const {ws, bank} = setup();
  income(ws, bank, {freq: 'semimonthly', anchor: '2027-01-01', days: [15, 'last']});
  const helper = F.addPerson(ws, {name: 'Helper'});
  const a = bill(ws, 'Market money', 3000, {freq: 'monthly', anchor: '2027-01-16'}, {recipientId: helper.id});
  const b = bill(ws, 'Allowance', 2000, {freq: 'monthly', anchor: '2027-01-17'}, {recipientId: helper.id});
  bill(ws, 'Internet', 1500, {freq: 'monthly', anchor: '2027-01-19'});
  let p = F.planMonth(ws, '2027-01').periods[0];
  assert.equal(p.people.length, 1); assert.equal(p.people[0].totalMinor, P(5000)); assert.equal(p.people[0].sent, false);
  F.payTogether(ws, p.people[0].lines.map(l => l.occurrenceId), {date: '2027-01-15', accountId: bank.id});
  assert.deepEqual([a, b].map(x => F.settledAmount(occOf(ws, x))), [P(3000), P(2000)], 'both paid in full');
  p = F.planMonth(ws, '2027-01').periods[0];
  assert.equal(p.people[0].sent, true);
  assert.ok(ws.journals.every(j => j.postings.reduce((s, x) => s + x.d - x.c, 0) === 0), 'every journal balances');
});

test('set aside now: what the plan has claimed from pay already in, less what is paid', () => {
  const {ws, bank} = setup();
  income(ws, bank, {freq: 'semimonthly', anchor: '2027-01-01', days: [15, 'last']});
  const ob = bill(ws, 'Water', 600, {freq: 'monthly', anchor: '2027-01-20'});
  F.planMonth(ws, '2027-01');
  assert.equal(F.setAsideNow(ws, {on: '2027-01-14'}), 0, 'before the payday that covers it');
  assert.equal(F.setAsideNow(ws, {on: '2027-01-16'}), P(600));
  F.payTogether(ws, [occOf(ws, ob, '2027-01-20').id], {date: '2027-01-16', accountId: bank.id});
  assert.equal(F.setAsideNow(ws, {on: '2027-01-16'}), 0);
});

test('pay by pay: a quarterly bill is saved up from each payday since the last due date', () => {
  const {ws, bank} = setup();
  income(ws, bank, {freq: 'semimonthly', anchor: '2027-01-01', days: [15, 'last']});
  bill(ws, 'Insurance', 9000, {freq: 'quarterly', anchor: '2027-03-10'});
  const months = ['2027-01', '2027-02'].map(m => F.planMonth(ws, m));
  const shares = months.flatMap(pl => pl.periods.flatMap(p => p.lines.filter(l => l.name === 'Insurance')));
  assert.ok(shares.length >= 3, 'spread over several paydays');
  assert.ok(shares.slice(0, -1).every(l => l.type === 'saving'), 'saved up before it is due');
  assert.equal(shares.at(-1).type, 'bill', 'the last share is in the period the bill is due in');
  const all = ['2027-01', '2027-02', '2027-03'].flatMap(m => F.planMonth(ws, m).periods.flatMap(p => p.lines.filter(l => l.name === 'Insurance' && l.dueDate === '2027-03-10')));
  assert.equal(all.reduce((a, l) => a + l.amountMinor, 0), P(9000), 'the shares add up to the bill exactly');
});

test('bills due before the first known payday are not piled onto it', () => {
  const {ws, bank} = setup();
  income(ws, bank, {freq: 'monthly', anchor: '2027-03-25'});
  bill(ws, 'Phone', 1000, {freq: 'monthly', anchor: '2027-01-20'});
  const mar = F.planMonth(ws, '2027-03', {on: '2027-03-26'}).periods[0];
  assert.deepEqual(mar.lines.map(l => l.dueDate), ['2027-04-20'], 'only the next one; the Jan, Feb and Mar 20 bills are not piled onto the Mar 25 pay');
  assert.equal(mar.leftMinor, P(19000));
});

test('unpaid bills from before the records start are not counted as earlier or set aside', () => {
  const ws = F.createWorkspace({currency: 'PHP'});
  const bank = F.addAccount(ws, {name: 'Bank', type: 'bank', openingMinor: P(50000), openingDate: '2027-06-01'});
  income(ws, bank, {freq: 'monthly', anchor: '2027-01-10'});
  bill(ws, 'Phone', 1000, {freq: 'monthly', anchor: '2027-01-12'});
  const jun = F.planMonth(ws, '2027-06', {on: '2027-06-15'}).periods[0];
  assert.equal(jun.earlier.length, 0);
  assert.equal(F.setAsideNow(ws, {on: '2027-06-15'}), P(1000), 'only June');
});

test('the plan opens on the month of the period that contains today', () => {
  const {ws, bank} = setup();
  income(ws, bank, {freq: 'semimonthly', anchor: '2027-01-01', days: [15, 'last']});
  assert.equal(F.planMonthOf(ws, '2027-02-05'), '2027-01', 'Jan 31 – Feb 14 belongs to January');
  assert.equal(F.planMonthOf(ws, '2027-02-20'), '2027-02');
});
