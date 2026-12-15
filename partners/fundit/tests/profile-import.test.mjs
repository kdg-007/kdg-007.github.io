// FundIt workbook import (format fundit-import v1). Synthetic sample only: tests/profile-sample.xlsx.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as F from '../app/engine.mjs?v=11';
import {readXlsx, sheetObjects} from '../app/xlsx-read.mjs';
import {analyseProfile, importProfile, normaliseHeader, dateOf} from '../app/profile-import.mjs';

const P = n => n * 100;
async function load(path = new URL('./profile-sample.xlsx', import.meta.url)) {
  const book = await readXlsx(readFileSync(path));
  return {sheets: Object.fromEntries(Object.entries(book).map(([k, rows]) => [k, sheetObjects(rows, normaliseHeader)]))};
}
const fresh = () => F.createWorkspace({currency: 'PHP'});
const rowOf = (r, id) => r.rows.find(x => x.id === id);

test('the reader returns values, dates as Excel day numbers, and ignores other sheets', async () => {
  const book = await readXlsx(readFileSync(new URL('./profile-sample.xlsx', import.meta.url)));
  assert.deepEqual(Object.keys(book).slice(0, 4), ['How to fill', 'Manifest', 'Categories', 'Accounts']);
  assert.equal(book.Accounts[1][1], 'Main bank');
  assert.equal(dateOf(book.Bills[1][8]), '2027-01-05');
  assert.equal(book.Income[2][3], 31000.5);
});

test('preview changes nothing and explains every row', async () => {
  const ws = fresh(), before = JSON.stringify(ws), r = analyseProfile(ws, await load());
  assert.equal(JSON.stringify(ws), before, 'preview only');
  assert.deepEqual(r.errors, []);
  assert.equal(r.counts.Bills.create, 11); assert.equal(r.counts.Bills.skip, 1);
  assert.match(rowOf(r, 'B-10').notes.join(' '), /Twice a month, on day 15 and day 30/);
  assert.match(rowOf(r, 'B-11').notes.join(' '), /a little every payday, over 6 paydays/, 'quarterly: spread over the paydays until due');
  assert.equal(r.counts.Accounts.create, 4); assert.equal(r.counts.Accounts.skip, 1);
  assert.equal(r.counts.Categories.create, 3, 'Utilities already exists'); assert.equal(r.counts.Categories.existing, 1);
  assert.match(rowOf(r, 'B-04').notes.join(' '), /when due not known/);
  assert.match(rowOf(r, 'B-05').notes.join(' '), /not known/);
  assert.match(rowOf(r, 'B-06').notes.join(' '), /not being imported; left empty/, 'loan account left out, so the link is dropped with a note');
  assert.match(rowOf(r, 'B-07').notes.join(' '), /before 2027-01-03/);
  assert.match(rowOf(r, 'B-04').notes.join(' '), /New category "Telecommunications"/);
});

test('import creates accounts, people, income, bills and budgets with their rules; nothing is invented', async () => {
  const ws = fresh(); importProfile(ws, await load());
  const bank = ws.accounts.find(a => a.externalId === 'ACC-01');
  assert.equal(F.balance(ws, bank.id), P(50000));
  assert.equal(ws.accounts.length, 4, 'excluded loan not created');
  const byName = n => ws.accounts.find(a => a.name === n);
  assert.equal(byName('Bills account').purpose, 'Bill payments');
  assert.equal(F.loanSchedule(ws, byName('Personal loan').id, {from: '2027-01-03'}).months, 13);
  assert.equal(F.depreciatedValue(ws, byName('Family car').id, '2028-01-03'), P(840000));
  const cat = n => ws.categories.find(c => c.name === n);
  assert.equal(F.categoryLabel(ws, cat('Electricity').id), 'Utilities › Electricity'); assert.equal(F.categoryGroup(ws, cat('Electricity').id), 'need');
  assert.equal(F.categoryLabel(ws, cat('Fuel').id), 'Car costs › Fuel'); assert.equal(F.categoryGroup(ws, cat('Fuel').id), 'need');
  assert.equal(F.categoryGroup(ws, cat('Dining out').id), 'want');
  // A built-in category's group is filled in from the workbook only if you never chose one.
  const ws2 = fresh(); F.updateCategory(ws2, 'cat-family-support', {group: 'need'});
  const input2 = await load(); input2.sheets.Categories.push({category: 'Family support', group: 'want'}, {category: 'Leisure', group: 'save'});
  importProfile(ws2, input2);
  assert.equal(F.categoryGroup(ws2, 'cat-family-support'), 'need', 'your choice stays');
  assert.equal(F.categoryGroup(ws2, 'cat-leisure'), 'save', 'never chosen: taken from the workbook');
  assert.equal(ws.obligations.find(o => o.externalId === 'B-09').categoryId, cat('Electricity').id, 'a bill can name "Main › Sub"');
  assert.equal(ws.obligations.find(o => o.externalId === 'BUD-01').fundingAccountId, bank.id);
  assert.deepEqual(ws.people.map(p => p.name).sort(), ['Alex', 'Sam']);
  const payB = ws.incomeSources.find(s => s.externalId === 'INC-02');
  assert.equal(payB.versions[0].expectedMinor, 3100050);
  assert.equal(payB.versions[0].schedule.day, 30);
  F.ensureIncome(ws, '2027-03-31');
  assert.deepEqual(ws.incomeOccurrences.filter(o => o.sourceId === payB.id).map(o => o.date), ['2027-01-30', '2027-02-28', '2027-03-30'], 'the 30th, clamped in February');
  const ob = id => ws.obligations.find(o => o.externalId === id), v = id => F.currentVersion(ob(id));
  assert.equal(v('B-01').locked, true); assert.equal(v('B-01').priority, 'essential'); assert.equal(ob('B-01').fundingAccountId, byName('Bills account').id);
  assert.deepEqual(v('B-02').funding, {mode: 'split', parts: 2});
  assert.deepEqual(v('B-06').funding, {mode: 'split', parts: 2, shares: [5000, 5000]});
  assert.equal(ob('B-06').payToAccountId, null);
  const alex = ws.people.find(p => p.name === 'Alex'), sam = ws.people.find(p => p.name === 'Sam');
  assert.equal(ob('B-03').recipientId, alex.id); assert.equal(ob('B-03').beneficiaryId, sam.id);
  assert.equal(v('B-04').schedule, null, 'no due date invented');
  assert.equal(v('B-07').endDate, '2027-03-02');
  assert.ok(ws.categories.some(c => c.name === 'Telecommunications' && c.kind === 'expense'));
  const transport = F.categoryBudget(ws, 'cat-transport');
  assert.equal(F.currentVersion(transport).funding.mode, 'split');
  assert.equal(F.categoryBudget(ws, ws.categories.find(c => c.name === 'Dining out').id), null, 'excluded budget is not created (the category comes from the Categories sheet)');
  // The imported profile plans: transfers to Alex grouped, market money and loan split over two paydays.
  const c = F.createCycle(ws, {start: '2027-01-15', end: '2027-01-29'}), rev = F.generatePlan(ws, c.id, {asOf: '2027-01-15'});
  const line = n => rev.allocations.find(a => a.name === n);
  assert.equal(line('Market money').amountMinor, P(4000));
  assert.equal(line('Loan').amountMinor, P(6000), 'due inside this plan: all of it');
  assert.equal(line('Transport budget (Jan)').amountMinor, P(3000), 'budget spread over the month\'s two paydays');
  assert.equal(rev.packages.find(p => p.recipientId === alex.id).linesMinor, P(6000), 'market money half plus the 15th allowance');
  // Twice a month, quarterly and set dates.
  const obN = n => ws.obligations.find(o => o.name === n), dates = n => ws.occurrences.filter(o => o.obligationId === obN(n).id).map(o => o.dueDate).sort();
  F.ensureOccurrences(ws, '2027-12-31');
  assert.deepEqual(dates('Allowance').slice(0, 4), ['2027-01-15', '2027-01-30', '2027-02-15', '2027-02-28']);
  assert.deepEqual(dates('Life insurance').slice(0, 3), ['2027-03-10', '2027-06-10', '2027-09-10']);
  assert.deepEqual(F.currentVersion(obN('Life insurance')).funding, {mode: 'split', parts: 6});
  assert.deepEqual(dates('Tuition instalments'), ['2027-02-01', '2027-06-01', '2027-10-01']);
  assert.equal(F.monthlyEquivalent(F.currentVersion(obN('Life insurance'))), P(2000));
  assert.equal(F.monthlyEquivalent(F.currentVersion(obN('Tuition instalments'))), P(3750), 'three payments over a year');
});

test('importing the same workbook twice adds nothing', async () => {
  const ws = fresh(), input = await load();
  importProfile(ws, input);
  const counts = ['accounts', 'people', 'incomeSources', 'obligations', 'categories'].map(k => ws[k].length);
  const again = importProfile(ws, input);
  assert.deepEqual(['accounts', 'people', 'incomeSources', 'obligations', 'categories'].map(k => ws[k].length), counts);
  assert.equal(again.rows.filter(x => x.action === 'create').length, 0);
  assert.ok(again.counts.Bills.existing >= 8);
});

test('bad references and values are rejected row by row; a wrong format stops the import', async () => {
  const input = await load();
  input.sheets.Bills.push({bill_id: 'B-99', name: 'Mystery', amount: 'lots', frequency: 'sometimes', send_to: 'P-404', first_due_date: '2027-02-30'});
  input.sheets.Bills.push({bill_id: 'B-01', name: 'Duplicate rent', amount: 1});
  const ws = fresh(), r = importProfile(ws, input);
  const bad = rowOf(r, 'B-99');
  assert.equal(bad.action, 'error');
  assert.match(bad.notes.join(' '), /not an amount/); assert.match(bad.notes.join(' '), /frequency "sometimes"/);
  assert.match(bad.notes.join(' '), /P-404" is not in the People sheet/); assert.match(bad.notes.join(' '), /not a date/);
  assert.equal(r.rows.filter(x => x.id === 'B-01' && x.action === 'error').length, 1, 'duplicate ID rejected');
  assert.ok(!ws.obligations.some(o => o.name === 'Mystery'));
  const wrong = analyseProfile(fresh(), {sheets: {Manifest: [{field: 'format', value: 'something-else'}, {field: 'version', value: 1}]}});
  assert.match(wrong.errors.join(' '), /format/);
  const dollars = analyseProfile(fresh(), {sheets: {Manifest: [{field: 'format', value: 'fundit-import'}, {field: 'version', value: 1}, {field: 'currency', value: 'USD'}]}});
  assert.match(dollars.errors.join(' '), /USD/);
});

test('the reader refuses things that are not workbooks', async () => {
  await assert.rejects(readXlsx(new TextEncoder().encode('date,amount\n2027-01-01,5')), /not an Excel workbook/);
  await assert.rejects(readXlsx(new Uint8Array(11 * 2 ** 20)), /too large/);
});

test('an account with no balance in the workbook is imported as "balance not set", never as a made-up zero', () => {
  const ws = fresh();
  const r = importProfile(ws, {sheets: {Manifest: [{field: 'format', value: 'fundit-import'}, {field: 'version', value: 1}, {field: 'currency', value: 'PHP'}, {field: 'as_of', value: '2027-01-03'}],
    Accounts: [{account_id: 'C-1', name: 'Visa', type: 'credit'}, {account_id: 'A-1', name: 'Payroll', type: 'bank', opening_balance: 1000}]}});
  assert.deepEqual(r.errors, []);
  assert.match(r.rows.find(x => x.id === 'C-1').notes.join(' '), /balance not set/);
  assert.equal(ws.accounts.find(a => a.name === 'Visa').balanceUnknown, true);
  assert.equal(ws.accounts.find(a => a.name === 'Payroll').balanceUnknown, undefined);
  assert.ok(ws.obligations.some(o => o.kind === 'card' && o.name === 'Visa payment'), 'its payment waits for a statement');
});
