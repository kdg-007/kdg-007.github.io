// FundIt acceptance tests (FundIt_Handover acceptance.csv T01–T25 and fixtures.json). Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as F from '../app/engine.mjs';
import {encryptBackup, decryptBackup} from '../app/backup.mjs';

const P = n => n * 100; // pesos to centavos
const fixtures = JSON.parse(readFileSync(new URL('./fixtures.json', import.meta.url)));
function setup(cash = 40000) {
  const ws = F.createWorkspace({currency: 'PHP'});
  const bank = F.addAccount(ws, {name: 'Bank', type: 'bank', openingMinor: P(cash), openingDate: '2027-01-01'});
  return {ws, bank};
}
const monthly = (anchor, extra = {}) => ({freq: 'monthly', anchor, ...extra});

test('T01 a monthly template generates each month once, however often it runs', () => {
  const {ws} = setup();
  F.addObligation(ws, {name: 'Rent', amountMinor: P(15000), schedule: monthly('2027-01-05')});
  F.ensureOccurrences(ws, '2027-01-31'); F.ensureOccurrences(ws, '2027-01-31');
  assert.equal(ws.occurrences.length, 1);
});

test('T02 unknown insurance frequency stays unresolved, with no invented due date', () => {
  const {ws} = setup();
  F.addObligation(ws, {name: 'Insurance', amountMinor: P(3500), schedule: null});
  const c = F.createCycle(ws, {start: '2027-01-01', end: '2027-01-15'});
  const rev = F.generatePlan(ws, c.id, {asOf: '2027-01-01'});
  assert.equal(ws.occurrences.length, 0);
  assert.equal(rev.unresolved.length, 1);
  assert.match(rev.unresolved[0].reason, /not known/);
  const fx = fixtures.cases.find(x => x.id === 'unknown_frequency');
  assert.equal(fx.expected_status, 'unresolved');
});

test('T03 a monthly grocery budget already funded gets nothing more in the second cycle', () => {
  const {ws} = setup(20000);
  F.addObligation(ws, {name: 'Groceries', categoryId: 'cat-food', amountMinor: P(6000), schedule: {freq: 'budget', anchor: '2027-01-01'}});
  const c1 = F.createCycle(ws, {start: '2027-01-01', end: '2027-01-15'});
  F.generatePlan(ws, c1.id, {asOf: '2027-01-01'}); F.approvePlan(ws, c1.id);
  const c2 = F.createCycle(ws, {start: '2027-01-16', end: '2027-01-31'});
  const rev = F.generatePlan(ws, c2.id, {asOf: '2027-01-16'});
  assert.equal(F.sum(rev.allocations.filter(a => a.name === 'Groceries').map(a => a.amountMinor)), 0);
  assert.equal(fixtures.cases.find(x => x.id === 'monthly_cap').expected_remaining_minor, 0);
});

test('T04 salary 40,000 against 43,000 of commitments shows a 3,000 shortfall', () => {
  const {ws} = setup(40000);
  for (const [name, amount] of [['Rent', 15000], ['Loan', 10000], ['Food', 6000], ['Utilities', 3000], ['Tuition', 9000]]) F.addObligation(ws, {name, amountMinor: P(amount), priority: 'essential', schedule: monthly('2027-01-10')});
  const c = F.createCycle(ws, {start: '2027-01-01', end: '2027-01-31'});
  const rev = F.generatePlan(ws, c.id, {asOf: '2027-01-01'});
  assert.equal(rev.shortfallMinor, P(3000));
  assert.equal(F.sum(rev.unfunded.map(u => u.missingMinor)), P(3000));
  assert.throws(() => F.approvePlan(ws, c.id), /Confirm/);
  assert.equal(F.approvePlan(ws, c.id, {acknowledge: true}).acknowledged, true);
});

test('fixture payday_basic leaves 6,000 unallocated', () => {
  const fx = fixtures.cases.find(x => x.id === 'payday_basic');
  const ws = F.createWorkspace(); F.addAccount(ws, {name: 'Bank', openingMinor: fx.available_minor, openingDate: '2027-01-01'});
  for (const r of fx.requirements) F.addObligation(ws, {name: r.name, amountMinor: r.minor, schedule: monthly('2027-01-10')});
  const c = F.createCycle(ws, {start: '2027-01-01', end: '2027-01-31'});
  assert.equal(F.generatePlan(ws, c.id, {asOf: '2027-01-01'}).leftoverMinor, fx.expected_unallocated_minor);
  assert.equal(fixtures.cases.find(x => x.id === 'shortfall').expected_shortfall_minor, P(3000));
});

test('T05 and T06 support inside a recipient package is allocated once; rounding 35,922 to 36,000 adds a 78 allocation', () => {
  const {ws} = setup(60000);
  const mom = F.addPerson(ws, {name: 'Recipient A'});
  F.addObligation(ws, {name: 'Support', amountMinor: P(20000), recipientId: mom.id, schedule: monthly('2027-01-10')});
  F.addObligation(ws, {name: 'Medicine', amountMinor: P(15922), recipientId: mom.id, schedule: monthly('2027-01-10')});
  const c = F.createCycle(ws, {start: '2027-01-01', end: '2027-01-31'});
  const rev = F.generatePlan(ws, c.id, {asOf: '2027-01-01'});
  assert.equal(rev.allocations.filter(a => a.name === 'Support').length, 1);
  const pkg = rev.packages[0];
  assert.equal(pkg.linesMinor, P(35922));
  F.roundPackage(ws, c.id, pkg.key, P(36000));
  const rounding = rev.allocations.find(a => a.kind === 'rounding');
  assert.equal(rounding.amountMinor, P(78));
  assert.equal(fixtures.cases.find(x => x.id === 'rounding').expected_rounding_minor, 7800);
  assert.equal(F.sum(pkg.lines.map(l => l.amountMinor)) + pkg.roundingMinor, pkg.totalMinor);
  assert.throws(() => F.roundPackage(ws, c.id, pkg.key, P(35000)), /Round up only/);
});

test('T07 salary expected 45,000 but 40,000 received shows a 5,000 variance and revises unpaid lines', () => {
  const {ws, bank} = setup(0);
  const src = F.addIncomeSource(ws, {name: 'Salary', accountId: bank.id, expectedMinor: P(45000), schedule: monthly('2027-01-15')});
  F.addObligation(ws, {name: 'Rent', amountMinor: P(30000), schedule: monthly('2027-01-20'), priority: 'essential', fundingAccountId: bank.id});
  F.addObligation(ws, {name: 'Savings', amountMinor: P(15000), schedule: monthly('2027-01-25'), priority: 'optional', fundingAccountId: bank.id});
  const c = F.createCycle(ws, {start: '2027-01-15', end: '2027-01-31'});
  const r1 = F.generatePlan(ws, c.id, {mode: 'forecast', asOf: '2027-01-15'});
  assert.equal(r1.shortfallMinor, 0);
  F.approvePlan(ws, c.id);
  const occ = ws.incomeOccurrences.find(o => o.sourceId === src.id);
  assert.equal(F.receiveIncome(ws, occ.id, {amountMinor: P(40000), date: '2027-01-15'}).varianceMinor, P(-5000));
  const r2 = F.generatePlan(ws, c.id, {asOf: '2027-01-15'});
  assert.equal(r2.no, 2);
  assert.equal(r2.shortfallMinor, P(5000));
  assert.equal(r2.allocations.find(a => a.name === 'Savings').amountMinor, P(10000));
});

test('T08 a card purchase and its repayment count as one expense', () => {
  const {ws, bank} = setup();
  const card = F.addAccount(ws, {name: 'Card', type: 'credit'});
  F.recordExpense(ws, {date: '2027-01-02', accountId: card.id, amountMinor: P(1000), categoryId: 'cat-shopping'});
  F.recordTransfer(ws, {date: '2027-01-20', fromId: bank.id, toId: card.id, amountMinor: P(1000)});
  assert.equal(F.expenseTotal(ws), P(1000));
  assert.equal(F.balance(ws, card.id), 0);
});

test('T09 an internal transfer is neither income nor expense', () => {
  const {ws, bank} = setup();
  const wallet = F.addAccount(ws, {name: 'Wallet', type: 'wallet'});
  F.recordTransfer(ws, {date: '2027-01-03', fromId: bank.id, toId: wallet.id, amountMinor: P(5000)});
  assert.equal(F.expenseTotal(ws), 0); assert.equal(F.incomeTotal(ws), 0);
});

test('T10 an expense advanced by someone else and later reimbursed counts once', () => {
  const {ws, bank} = setup();
  const p = F.addPerson(ws, {name: 'Friend'});
  F.recordAdvanced(ws, {date: '2027-01-04', personId: p.id, amountMinor: P(800), categoryId: 'cat-food'});
  assert.equal(F.owedTo(ws, p.id), P(800));
  F.recordReimbursement(ws, {date: '2027-01-06', personId: p.id, accountId: bank.id, amountMinor: P(800)});
  assert.equal(F.expenseTotal(ws), P(800)); assert.equal(F.owedTo(ws, p.id), 0);
});

test('T11 statement arithmetic that differs by 1 is flagged before it is kept', () => {
  const {ws} = setup();
  const card = F.addAccount(ws, {name: 'Card', type: 'credit'});
  const fx = fixtures.cases.find(x => x.id === 'statement');
  const s = {accountId: card.id, statementDate: '2027-01-25', dueDate: '2027-02-15', openingMinor: fx.opening_minor, purchasesMinor: fx.purchases_minor, installmentsMinor: fx.installments_minor, interestMinor: fx.interest_minor, feesMinor: fx.fees_minor, paymentsMinor: fx.payments_minor, creditsMinor: fx.credits_minor};
  assert.equal(F.statementClosing(s), fx.expected_closing_minor);
  assert.throws(() => F.addStatement(ws, {...s, closingMinor: fx.expected_closing_minor + 100}), /differ/);
  assert.equal(F.addStatement(ws, {...s, closingMinor: fx.expected_closing_minor, minimumMinor: P(500)}).verification, 'matches');
});

test('T12 a loan past maturity but unpaid stays visible in the next plan', () => {
  const {ws} = setup();
  F.addObligation(ws, {name: 'Loan', amountMinor: P(5000), priority: 'essential', schedule: monthly('2026-11-10'), endDate: '2026-12-10'});
  F.ensureOccurrences(ws, '2027-01-31');
  const c = F.createCycle(ws, {start: '2027-01-01', end: '2027-01-31'});
  const rev = F.generatePlan(ws, c.id, {asOf: '2027-01-01'});
  assert.equal(rev.allocations.filter(a => a.name === 'Loan').length, 2);
  assert.ok(rev.allocations.every(a => a.overdue));
});

test('T13 with no current minimum, no repayment is called compliant', () => {
  const {ws} = setup();
  const card = F.addAccount(ws, {name: 'Card', type: 'credit'});
  assert.equal(F.repaymentCheck(ws, card.id, P(5000)).compliant, null);
});

test('T14 revising income on a part-paid plan leaves paid lines unchanged', () => {
  const {ws, bank} = setup(30000);
  F.addObligation(ws, {name: 'Rent', amountMinor: P(15000), schedule: monthly('2027-01-05'), fundingAccountId: bank.id});
  F.addObligation(ws, {name: 'Food', amountMinor: P(6000), schedule: monthly('2027-01-06'), fundingAccountId: bank.id});
  const c = F.createCycle(ws, {start: '2027-01-01', end: '2027-01-31'});
  F.generatePlan(ws, c.id, {asOf: '2027-01-01'}); F.approvePlan(ws, c.id);
  const rent = F.latestRevision(c).allocations.find(a => a.name === 'Rent');
  F.executeAllocation(ws, c.id, rent.id, {date: '2027-01-05'});
  F.recordExpense(ws, {date: '2027-01-07', accountId: bank.id, amountMinor: P(12000), categoryId: 'cat-health', memo: 'Emergency'});
  const r2 = F.generatePlan(ws, c.id, {asOf: '2027-01-07'});
  const rent2 = r2.allocations.find(a => a.name === 'Rent');
  assert.equal(rent2.amountMinor, P(15000)); assert.equal(rent2.executedMinor, P(15000));
  assert.equal(r2.allocations.find(a => a.name === 'Food').amountMinor, P(3000));
  assert.equal(r2.shortfallMinor, P(3000));
});

test('T15 a received salary already in the balance is counted once', () => {
  const {ws, bank} = setup(0);
  const src = F.addIncomeSource(ws, {name: 'Salary', accountId: bank.id, expectedMinor: P(40000), schedule: monthly('2027-01-15')});
  F.ensureIncome(ws, '2027-01-31');
  F.receiveIncome(ws, ws.incomeOccurrences[0].id, {amountMinor: P(40000), date: '2027-01-15'});
  const c = F.createCycle(ws, {start: '2027-01-15', end: '2027-01-31'});
  assert.equal(F.generatePlan(ws, c.id, {mode: 'forecast', asOf: '2027-01-15'}).resourcesMinor, P(40000));
  assert.ok(src);
});

test('T16 a bill before the next income warns of negative cash', () => {
  const {ws, bank} = setup(5000);
  F.addIncomeSource(ws, {name: 'Salary', accountId: bank.id, expectedMinor: P(40000), schedule: monthly('2027-01-30')});
  F.addObligation(ws, {name: 'Rent', amountMinor: P(15000), schedule: monthly('2027-01-10')});
  const f = F.forecast(ws, {from: '2027-01-01', days: 40});
  assert.equal(f.firstNegative, '2027-01-10');
  assert.match(f.warning, /before the next income/);
});

test('T17 a 3,000 fund with 10,000 eligible and 8,000 reserved has a 1,000 backing gap', () => {
  assert.deepEqual(F.fundBacking(null, {eligibleMinor: P(10000), reservedMinor: P(8000), newTargetMinor: P(3000)}), {backedMinor: P(2000), gapMinor: P(1000)});
});

test('T21 importing the same CSV twice flags duplicates and adds no entries', () => {
  const {ws, bank} = setup();
  const csv = 'Date,Description,Amount\n2027-01-03,Grocery,-1250.50\n2027-01-04,Refund,300\n2027-01-03,Grocery,-1250.50\n';
  const p1 = F.previewCsv(ws, csv, {accountId: bank.id});
  assert.equal(p1[2].duplicate, 'Repeated in this file');
  assert.equal(F.commitCsv(ws, p1, {accountId: bank.id}), 2);
  const p2 = F.previewCsv(ws, csv, {accountId: bank.id});
  assert.ok(p2.every(r => r.duplicate));
  assert.equal(F.commitCsv(ws, p2, {accountId: bank.id}), 0);
});

test('T22 a day-31 monthly schedule lands on the last day of February and returns to March 31', () => {
  const dates = F.scheduleDates({freq: 'monthly', anchor: '2027-01-31'}, '2027-02-01', '2027-03-31').map(d => d.nominal);
  assert.deepEqual(dates, ['2027-02-28', '2027-03-31']);
});

test('T23 a corrected entry keeps the original, with a balanced reversal and replacement', () => {
  const {ws, bank} = setup();
  const j = F.recordExpense(ws, {date: '2027-01-05', accountId: bank.id, amountMinor: P(999), categoryId: 'cat-food'});
  F.reverseJournal(ws, j.id); F.recordExpense(ws, {date: '2027-01-05', accountId: bank.id, amountMinor: P(99), categoryId: 'cat-food'});
  assert.ok(ws.journals.includes(j)); assert.ok(j.reversedBy);
  assert.equal(F.expenseTotal(ws), P(99));
  assert.throws(() => F.reverseJournal(ws, j.id), /already/);
  assert.doesNotThrow(() => F.validateWorkspace(ws));
});

test('T24 a missing exchange rate marks the total incomplete instead of counting it as zero', () => {
  const {ws} = setup();
  F.addAccount(ws, {name: 'USD savings', type: 'bank', currency: 'USD', openingMinor: 10000});
  const cash = F.liquidCash(ws, {asOf: '2027-01-02'});
  assert.deepEqual(cash.incomplete, ['USD']);
  ws.settings.rates.USD = '56.10';
  assert.equal(F.liquidCash(ws, {asOf: '2027-01-02'}).amountMinor, P(40000) + 561000);
});

test('T25 plans and entries work with no network at all', () => {
  const {ws, bank} = setup();
  F.recordExpense(ws, {date: '2027-01-02', accountId: bank.id, amountMinor: P(100)});
  const c = F.createCycle(ws, {start: '2027-01-01', end: '2027-01-31'});
  assert.ok(F.generatePlan(ws, c.id, {asOf: '2027-01-02'}));
});

test('T20 an encrypted backup restores the same ledger on a clean install', async () => {
  const {ws, bank} = setup();
  F.recordExpense(ws, {date: '2027-01-02', accountId: bank.id, amountMinor: P(100)});
  const blob = await encryptBackup(JSON.stringify(ws), 'correct horse battery');
  assert.ok(!blob.includes('Bank'));
  await assert.rejects(decryptBackup(blob, 'wrong'), /passphrase/);
  const restored = F.validateWorkspace(JSON.parse(await decryptBackup(blob, 'correct horse battery')));
  assert.equal(F.balance(restored, bank.id), P(39900));
});

test('journals must balance and posted amounts are whole minor units', () => {
  const {ws, bank} = setup();
  assert.throws(() => F.postJournal(ws, {date: '2027-01-01', type: 'x', postings: [{l: 'acct:' + bank.id, d: 100}, {l: 'exp:cat-other', c: 99}]}), /balance/);
  assert.throws(() => F.postJournal(ws, {date: '2027-01-01', type: 'x', postings: [{l: 'a', d: 1.5}, {l: 'b', c: 1.5}]}), /whole/);
  assert.equal(F.parseMoney('1,250.50'), 125050);
  assert.equal(F.parseMoney('1.234'), null);
});

test('executing a plan line cannot overdraw a cash account', () => {
  const {ws, bank} = setup(1000);
  F.addObligation(ws, {name: 'Rent', amountMinor: P(800), schedule: monthly('2027-01-05'), fundingAccountId: bank.id});
  const c = F.createCycle(ws, {start: '2027-01-01', end: '2027-01-31'});
  F.generatePlan(ws, c.id, {asOf: '2027-01-01'}); F.approvePlan(ws, c.id);
  const a = F.latestRevision(c).allocations[0];
  F.recordExpense(ws, {date: '2027-01-02', accountId: bank.id, amountMinor: P(500)});
  assert.throws(() => F.executeAllocation(ws, c.id, a.id, {date: '2027-01-05'}), /Not enough/);
});

test('bank kinds, money owed to me, and time deposits kept out of spendable cash', () => {
  const {ws, bank} = setup(10000);
  assert.equal(bank.subtype, 'savings');
  F.addAccount(ws, {name: 'Time deposit', type: 'bank', subtype: 'time-deposit', openingMinor: P(50000), openingDate: '2027-01-01'});
  const owed = F.addAccount(ws, {name: 'Loan to cousin', type: 'receivable', openingMinor: P(3000), openingDate: '2027-01-01'});
  assert.equal(F.liquidCash(ws, {asOf: '2027-01-02'}).amountMinor, P(10000));
  F.recordTransfer(ws, {date: '2027-01-03', fromId: owed.id, toId: bank.id, amountMinor: P(1000), memo: 'Collected'});
  assert.equal(F.owedToMe(ws), P(2000)); assert.equal(F.expenseTotal(ws), 0); assert.equal(F.incomeTotal(ws), 0);
  assert.throws(() => F.addAccount(ws, {name: 'x', type: 'bank', subtype: 'weird'}), /kind/);
});

test('automatic exchange rates are used unless you set your own', () => {
  const {ws} = setup(0);
  F.addAccount(ws, {name: 'USD', type: 'bank', currency: 'USD', openingMinor: 10000, openingDate: '2027-01-01'});
  assert.deepEqual(F.liquidCash(ws, {asOf: '2027-01-02'}).incomplete, ['USD']);
  assert.equal(F.setAutoRates(ws, {USD: '58.25'}, {date: '2027-01-02', source: 'test'}), true);
  assert.equal(F.setAutoRates(ws, {USD: '58.25'}, {date: '2027-01-02', source: 'test'}), false);
  assert.equal(F.liquidCash(ws, {asOf: '2027-01-02'}).amountMinor, 582500);
  ws.settings.rates.USD = '56';
  assert.equal(F.liquidCash(ws, {asOf: '2027-01-02'}).amountMinor, 560000);
  assert.equal(F.rateFor(ws, 'USD').source, 'yours');
});

test('spending in a budgeted category uses up the budget and the money set aside for it; reversing gives it back', () => {
  const {ws, bank} = setup(20000);
  F.setCategoryBudget(ws, {categoryId: 'cat-food', amountMinor: P(6000), month: '2027-01'});
  F.ensureOccurrences(ws, '2027-02-28');
  const c = F.createCycle(ws, {start: '2027-01-01', end: '2027-01-15'});
  F.generatePlan(ws, c.id, {asOf: '2027-01-01'}); F.approvePlan(ws, c.id);
  assert.equal(F.reservedTotal(ws), P(6000));
  const j = F.recordExpense(ws, {date: '2027-01-05', accountId: bank.id, amountMinor: P(2500), categoryId: 'cat-food'});
  assert.equal(F.reservedTotal(ws), P(3500), 'set-aside money is drawn down, not counted twice');
  let b = F.budgetVsActual(ws, '2027-01');
  assert.deepEqual(b.rows.find(r => r.categoryId === 'cat-food'), {categoryId: 'cat-food', name: 'Food', budgetMinor: P(6000), billsMinor: 0, extraMinor: P(6000), spentMinor: P(2500), leftMinor: P(3500), state: 'within'});
  F.recordExpense(ws, {date: '2027-01-20', accountId: bank.id, amountMinor: P(4000), categoryId: 'cat-food'});
  assert.equal(F.budgetVsActual(ws, '2027-01').rows[0].state, 'over');
  F.recordExpense(ws, {date: '2027-01-21', accountId: bank.id, amountMinor: P(300), categoryId: 'cat-leisure'});
  assert.equal(F.budgetVsActual(ws, '2027-01').unbudgetedMinor, P(300));
  F.reverseJournal(ws, j.id);
  assert.equal(F.budgetVsActual(ws, '2027-01').rows[0].spentMinor, P(4000));
  assert.equal(F.reservedTotal(ws), P(2500), 'reversal puts back what that entry drew down (the later 4,000 used the other 3,500)');
  assert.throws(() => F.executeAllocation(ws, c.id, F.latestRevision(c).allocations[0].id, {date: '2027-01-06'}), /used up by your spending/);
  // Changing the budget from February keeps January's.
  F.setCategoryBudget(ws, {categoryId: 'cat-food', amountMinor: P(7000), month: '2027-02'}); F.ensureOccurrences(ws, '2027-03-31');
  assert.equal(F.budgetVsActual(ws, '2027-01').rows[0].budgetMinor, P(6000));
  assert.equal(F.budgetVsActual(ws, '2027-02').rows.find(r => r.categoryId === 'cat-food').budgetMinor, P(7000));
  F.setCategoryBudget(ws, {categoryId: 'cat-food', amountMinor: 0, month: '2027-03'}); F.ensureOccurrences(ws, '2027-04-30');
  assert.equal(F.budgetVsActual(ws, '2027-03').rows.length, 0);
  assert.equal(F.budgetVsActual(ws, '2027-02').rows.find(r => r.categoryId === 'cat-food').budgetMinor, P(7000));
});

test('net worth counts what you own and owe, leaves out money held for others, and tracks month ends', () => {
  const {ws, bank} = setup(30000);
  const card = F.addAccount(ws, {name: 'Card', type: 'credit', openingMinor: P(5000), openingDate: '2027-01-01'});
  F.addAccount(ws, {name: 'Held', type: 'custody', openingMinor: P(9000), openingDate: '2027-01-01'});
  F.addAccount(ws, {name: 'Owed to me', type: 'receivable', openingMinor: P(1000), openingDate: '2027-01-01'});
  assert.deepEqual(F.netWorth(ws, {asOf: '2027-01-31'}), {ownMinor: P(31000), assetsMinor: 0, oweMinor: P(5000), netMinor: P(26000), incomplete: []});
  F.recordIncome(ws, {date: '2027-02-15', accountId: bank.id, amountMinor: P(40000)});
  F.recordExpense(ws, {date: '2027-02-16', accountId: card.id, amountMinor: P(1000), categoryId: 'cat-food'});
  const series = F.netWorthSeries(ws, {months: 3, on: '2027-02-20'});
  assert.deepEqual(series.map(p => [p.month, p.netMinor]), [['2027-01', P(26000)], ['2027-02', P(65000)]]);
  assert.deepEqual(F.monthlyFlows(ws, {months: 2, on: '2027-02-20'}).at(-1), {month: '2027-02', incomeMinor: P(40000), spendingMinor: P(1000)});
});

test('a condo under mortgage and a car: value and loan both count, revaluing changes net worth but not income', () => {
  const {ws, bank} = setup(50000);
  const mortgage = F.addAccount(ws, {name: 'Mortgage', type: 'loan', openingMinor: P(3000000), openingDate: '2027-01-01'});
  const condo = F.addAccount(ws, {name: 'Condo', type: 'asset', subtype: 'property', linkedLoanId: mortgage.id, openingMinor: P(5000000), openingDate: '2027-01-01'});
  F.addAccount(ws, {name: 'Car', type: 'asset', subtype: 'vehicle', openingMinor: P(800000), openingDate: '2027-01-01'});
  assert.equal(F.liquidCash(ws, {asOf: '2027-01-02'}).amountMinor, P(50000), 'assets are not spendable cash');
  let nw = F.netWorth(ws, {asOf: '2027-01-02'});
  assert.deepEqual([nw.ownMinor, nw.assetsMinor, nw.oweMinor, nw.netMinor], [P(5850000), P(5800000), P(3000000), P(2850000)]);
  F.recordLoanPayment(ws, {date: '2027-01-10', fromId: bank.id, loanId: mortgage.id, principalMinor: P(20000), interestMinor: P(15000)});
  assert.deepEqual(F.assetEquity(ws, condo.id), {valueMinor: P(5000000), loanMinor: P(2980000), equityMinor: P(2020000)});
  F.revalueAsset(ws, {accountId: condo.id, valueMinor: P(5200000), date: '2027-01-31'});
  assert.equal(F.netWorth(ws, {asOf: '2027-01-31'}).netMinor, P(2850000) - P(15000) + P(200000), 'principal paid moves money, interest is spending, revaluation adds value');
  assert.equal(F.incomeTotal(ws), 0); assert.equal(F.expenseTotal(ws), P(15000));
  assert.throws(() => F.revalueAsset(ws, {accountId: bank.id, valueMinor: 1, date: '2027-01-31'}), /Only property/);
});

test('documents are linked from KeepIt, and key terms and dates are kept with the account or commitment', () => {
  const {ws} = setup(1000);
  const mortgage = F.addAccount(ws, {name: 'Mortgage', type: 'loan', openingMinor: P(3000000), openingDate: '2027-01-01'});
  const ins = F.addObligation(ws, {name: 'Life insurance', categoryId: 'cat-insurance', amountMinor: P(2500), schedule: {freq: 'monthly', anchor: '2027-01-15'}});
  const ref = {scope: 'sha256:abc', itemId: 'item-1', kind: 'file', title: 'Mortgage contract.pdf'};
  assert.ok(F.linkDocument(ws, {entityType: 'account', entityId: mortgage.id, ref}));
  assert.equal(F.linkDocument(ws, {entityType: 'account', entityId: mortgage.id, ref}), null, 'linking the same file twice adds nothing');
  F.setKeyTerms(ws, {entityType: 'account', entityId: mortgage.id, facts: [{label: 'Interest rate (% a year)', value: '6.5'}, {label: '', value: 'ignored'}], dates: [{label: 'Rate repricing', date: '2027-06-01'}]});
  F.setKeyTerms(ws, {entityType: 'obligation', entityId: ins.id, facts: [{label: 'Policy number (last 4)', value: '4417'}], dates: [{label: 'Renewal', date: '2027-03-01'}]});
  assert.throws(() => F.setKeyTerms(ws, {entityType: 'obligation', entityId: ins.id, facts: [{label: 'Account', value: '1234 5678 9012 3456'}]}), /last few digits/);
  assert.deepEqual(F.keyDates(ws, {from: '2027-01-01', to: '2027-12-31'}).map(k => [k.label, k.name]), [['Renewal', 'Life insurance'], ['Rate repricing', 'Mortgage']]);
  const cal = F.calendarItems(ws, {from: '2027-02-01', to: '2027-03-31'});
  assert.ok(cal.some(i => i.title === 'Renewal: Life insurance' && i.state === 'reminder'));
  F.unlinkDocument(ws, {entityType: 'account', entityId: mortgage.id, documentId: mortgage.documents[0].id});
  assert.equal(mortgage.documents.length, 0);
  F.validateWorkspace(ws);
});

// ---------- editing accounts after they are created ----------
test('account details can be edited at any time; the change is in the audit trail', () => {
  const {ws, bank} = setup();
  F.recordExpense(ws, {date: '2027-01-03', accountId: bank.id, amountMinor: P(500), categoryId: 'cat-food'});
  F.updateAccount(ws, bank.id, {name: 'Payroll savings', subtype: 'current', institution: 'Sample Bank', masked: '1234'});
  const a = F.account(ws, bank.id);
  assert.deepEqual([a.name, a.subtype, a.institution, a.masked], ['Payroll savings', 'current', 'Sample Bank', '1234']);
  assert.equal(F.balance(ws, bank.id), P(39500), 'balance untouched');
  assert.match(ws.audit.at(-1).detail, /name/);
  assert.throws(() => F.updateAccount(ws, bank.id, {masked: '4000123412341234'}), /last four digits/);
  assert.throws(() => F.updateAccount(ws, bank.id, {name: '  '}), /name/);
});

test('correcting the starting balance keeps later entries and records the correction', () => {
  const {ws, bank} = setup(40000);
  F.recordExpense(ws, {date: '2027-01-03', accountId: bank.id, amountMinor: P(500), categoryId: 'cat-food'});
  F.updateAccount(ws, bank.id, {openingMinor: P(42000)});
  assert.equal(F.balance(ws, bank.id), P(41500));
  assert.equal(F.openingOf(ws, bank.id).amountMinor, P(42000));
  const openings = ws.journals.filter(j => j.source === 'opening:' + bank.id);
  assert.equal(openings.length, 3, 'old opening, its reversal, new opening: nothing deleted');
  assert.equal(openings.filter(j => j.type === 'opening' && !j.reversedBy).length, 1);
  // Moving the start date changes balances only from the new date.
  F.updateAccount(ws, bank.id, {openingDate: '2027-01-02'});
  assert.equal(F.balance(ws, bank.id, {asOf: '2027-01-01'}), 0);
  assert.equal(F.balance(ws, bank.id), P(41500));
  // Starting from zero removes the opening entry's effect.
  F.updateAccount(ws, bank.id, {openingMinor: 0});
  assert.equal(F.balance(ws, bank.id), -P(500));
});

test('type and currency changes that would change what the history means are refused once there are entries', () => {
  const {ws, bank} = setup();
  F.recordExpense(ws, {date: '2027-01-03', accountId: bank.id, amountMinor: P(500), categoryId: 'cat-food'});
  F.updateAccount(ws, bank.id, {type: 'wallet'});
  assert.equal(F.account(ws, bank.id).type, 'wallet', 'cash, bank and e-wallet are interchangeable');
  assert.equal(F.account(ws, bank.id).subtype, null);
  assert.throws(() => F.updateAccount(ws, bank.id, {type: 'loan'}), /already has entries/);
  assert.throws(() => F.updateAccount(ws, bank.id, {currency: 'USD'}), /currency can’t change/);
  assert.deepEqual(F.accountEditLimits(ws, bank.id).types, ['cash', 'bank', 'wallet']);
});

test('with only a starting balance, an account can become any type; a loan keeps the amount owed', () => {
  const ws = F.createWorkspace({currency: 'PHP'});
  const a = F.addAccount(ws, {name: 'Car loan', type: 'bank', openingMinor: P(300000), openingDate: '2027-01-01'});
  assert.equal(F.accountEditLimits(ws, a.id).busy, false);
  F.updateAccount(ws, a.id, {type: 'loan'});
  assert.equal(F.balance(ws, a.id), P(300000), 'owed amount shown positive');
  assert.equal(F.netWorth(ws, {asOf: '2027-02-01'}).netMinor, -P(300000), 'now counted as owed, not owned');
  F.updateAccount(ws, a.id, {type: 'credit', creditLimitMinor: P(50000)});
  assert.equal(ws.obligations.filter(o => o.kind === 'card' && o.linkedAccountId === a.id && o.status === 'active').length, 1);
  F.updateAccount(ws, a.id, {type: 'cash'});
  assert.equal(ws.obligations.find(o => o.linkedAccountId === a.id).status, 'retired');
  assert.equal(F.account(ws, a.id).creditLimitMinor, null);
  F.updateAccount(ws, a.id, {currency: 'USD'});
  assert.equal(ws.journals.find(j => j.type === 'opening' && !j.reversedBy && j.source === 'opening:' + a.id).currency, 'USD');
});

test('an asset can be linked to its loan later; archived accounts can be restored', () => {
  const ws = F.createWorkspace({currency: 'PHP'});
  const loan = F.addAccount(ws, {name: 'Mortgage', type: 'loan', openingMinor: P(2000000), openingDate: '2027-01-01'});
  const condo = F.addAccount(ws, {name: 'Condo', type: 'asset', subtype: 'property', openingMinor: P(3500000), openingDate: '2027-01-01'});
  F.updateAccount(ws, condo.id, {linkedLoanId: loan.id});
  assert.equal(F.assetEquity(ws, condo.id).equityMinor, P(1500000));
  assert.throws(() => F.updateAccount(ws, condo.id, {linkedLoanId: condo.id}), /loan account/);
  F.archiveAccount(ws, loan.id);
  assert.equal(F.account(ws, loan.id).archived, true);
  F.restoreAccount(ws, loan.id);
  assert.equal(F.account(ws, loan.id).archived, false);
});

// ---------- Developer recommendations v1.1: funding rules, reservations, safeguards (synthetic) ----------
// Paid twice a month: the 15th and the last day. Pay plans run payday to the day before the next payday.
function payroll(cash = 0) {
  const ws = F.createWorkspace({currency: 'PHP'});
  const bank = F.addAccount(ws, {name: 'Bank', type: 'bank', openingMinor: P(cash), openingDate: '2026-12-01'});
  const pay = F.addIncomeSource(ws, {name: 'Salary', accountId: bank.id, expectedMinor: P(20000), schedule: {freq: 'semimonthly', anchor: '2026-12-15', days: [15, 'last']}});
  return {ws, bank, pay};
}
const plan = (ws, start, end, asOf = start) => { const c = F.createCycle(ws, {start, end}); const r = F.generatePlan(ws, c.id, {asOf}); return {c, r}; };
const line = (r, name) => r.allocations.find(a => a.name === name);
const getPaid = (ws, pay, date) => { F.ensureIncome(ws, date); const io = ws.incomeOccurrences.find(o => o.sourceId === pay.id && o.date === date); F.receiveIncome(ws, io.id, {amountMinor: io.expectedMinor}); };

test('twice-a-month pay: 15th and last day, February and year end included', () => {
  const dates = F.scheduleDates({freq: 'semimonthly', anchor: '2026-12-15', days: [15, 'last']}, '2026-12-01', '2027-03-31').map(x => x.nominal);
  assert.deepEqual(dates, ['2026-12-15', '2026-12-31', '2027-01-15', '2027-01-31', '2027-02-15', '2027-02-28', '2027-03-15', '2027-03-31']);
});

test('AT-01 monthly groceries funded once on the first payday (when chosen), even after that plan is closed', () => {
  const {ws, bank, pay} = payroll(10000);
  F.setCategoryBudget(ws, {categoryId: 'cat-food', amountMinor: P(3000), month: '2027-01', funding: {mode: 'due'}}); // default is now every payday
  const {c: c1, r: r1} = plan(ws, '2027-01-01', '2027-01-14');
  assert.equal(line(r1, 'Food budget (Jan)').amountMinor, P(3000));
  F.approvePlan(ws, c1.id, {acknowledge: true});
  F.recordExpense(ws, {date: '2027-01-10', accountId: bank.id, amountMinor: P(1000), categoryId: 'cat-food'});
  const closed = F.closeCycle(ws, c1.id, {on: '2027-01-15'});
  assert.equal(closed.carriedMinor, P(2000), 'the rest of the month\'s grocery money stays set aside');
  getPaid(ws, pay, '2027-01-15');
  const {r: r2} = plan(ws, '2027-01-15', '2027-01-30');
  assert.equal(r2.allocations.filter(a => a.categoryId === 'cat-food').length, 0, 'second payday allocates nothing for groceries');
  assert.equal(F.reservedTotal(ws), P(2000));
  F.recordExpense(ws, {date: '2027-01-20', accountId: bank.id, amountMinor: P(500), categoryId: 'cat-food'});
  assert.equal(F.reservedTotal(ws), P(1500), 'spending uses the carried grocery money');
});

test('AT-02 monthly support split 50/50 across the two paydays', () => {
  const {ws, pay} = payroll(10000);
  F.addObligation(ws, {name: 'Family support', amountMinor: P(4000), schedule: monthly('2027-01-31', {day: 'last'}), funding: {mode: 'split', parts: 2}});
  const {c: c1, r: r1} = plan(ws, '2027-01-15', '2027-01-30');
  assert.equal(line(r1, 'Family support').amountMinor, P(2000));
  assert.match(line(r1, 'Family support').note, /Part 1 of 2/);
  F.approvePlan(ws, c1.id); F.closeCycle(ws, c1.id, {on: '2027-01-31'});
  getPaid(ws, pay, '2027-01-31');
  const {r: r2} = plan(ws, '2027-01-31', '2027-02-14');
  assert.equal(line(r2, 'Family support').amountMinor, P(2000));
  assert.equal(line(r2, 'Family support').earlierMinor, P(2000), 'the first half is shown as set aside earlier');
});

test('AT-03 loan due the 25th: half from the month-end pay, half from the 15th, one payment of 8,000', () => {
  const {ws, bank, pay} = payroll(10000);
  const loan = F.addObligation(ws, {name: 'Loan', amountMinor: P(8000), schedule: monthly('2027-01-25'), fundingAccountId: bank.id, funding: {mode: 'split', parts: 2}});
  const {c: c1, r: r1} = plan(ws, '2026-12-31', '2027-01-14');
  assert.equal(line(r1, 'Loan').amountMinor, P(4000), 'month-end pay sets aside the first half');
  assert.equal(line(r1, 'Loan').dueDate, '2027-01-25');
  F.approvePlan(ws, c1.id);
  F.closeCycle(ws, c1.id, {on: '2027-01-15'});
  assert.equal(F.reservedFor(ws, ws.occurrences.find(o => o.obligationId === loan.id).id), P(4000), 'first contribution survives closing the plan');
  getPaid(ws, pay, '2027-01-15');
  const {c: c2, r: r2} = plan(ws, '2027-01-15', '2027-01-30');
  assert.equal(line(r2, 'Loan').amountMinor, P(4000), 'next contribution is the other 4,000');
  F.approvePlan(ws, c2.id);
  F.executeAllocation(ws, c2.id, line(r2, 'Loan').id, {date: '2027-01-25'});
  const occ = ws.occurrences.find(o => o.obligationId === loan.id && o.dueDate === '2027-01-25');
  assert.equal(F.settledAmount(occ), P(8000));
  assert.equal(occ.settlements.length, 1, 'one payment');
  assert.equal(F.reservedTotal(ws), 0, 'both halves used, nothing left locked');
  assert.equal(F.balance(ws, bank.id), P(10000 + 20000 - 8000));
});

test('AT-04 rent due the 5th is funded from the month-end pay and linked to next month\'s bill', () => {
  const {ws} = payroll(15000);
  const rent = F.addObligation(ws, {name: 'Rent', amountMinor: P(12000), schedule: monthly('2027-01-05')});
  const {c, r} = plan(ws, '2026-12-31', '2027-01-14');
  assert.equal(line(r, 'Rent').amountMinor, P(12000));
  assert.equal(line(r, 'Rent').dueDate, '2027-01-05');
  F.approvePlan(ws, c.id);
  const {r: again} = plan(ws, '2027-01-15', '2027-01-30');
  assert.equal(line(again, 'Rent'), undefined, 'no duplicate monthly rent in the 15th plan');
  assert.equal(ws.occurrences.filter(o => o.obligationId === rent.id && o.dueDate.startsWith('2027-01')).length, 1);
});

test('AT-05 day-31 and month-end schedules clamp in February and return to the 31st; a holiday shift keeps its key', () => {
  const s = {freq: 'monthly', anchor: '2027-01-31'};
  assert.deepEqual(F.scheduleDates(s, '2027-01-01', '2027-03-31').map(x => x.nominal), ['2027-01-31', '2027-02-28', '2027-03-31']);
  assert.deepEqual(F.scheduleDates({...s, anchor: '2028-01-31'}, '2028-02-01', '2028-02-29').map(x => x.nominal), ['2028-02-29'], 'leap year');
  const shifted = F.scheduleDates({freq: 'monthly', anchor: '2027-01-31', adjust: 'previous'}, '2027-01-01', '2027-01-31', ['2027-01-29']);
  assert.equal(shifted[0].nominal, '2027-01-31'); assert.equal(shifted[0].due, '2027-01-28', 'Sunday and a holiday Friday: paid Thursday');
});

test('AT-07 a must-pay-in-full bill is never part-funded', () => {
  const {ws} = payroll(10000);
  F.addObligation(ws, {name: 'Tuition', amountMinor: P(12000), schedule: monthly('2027-01-10'), locked: true});
  F.addObligation(ws, {name: 'Water', amountMinor: P(500), schedule: monthly('2027-01-12')});
  const {c, r} = plan(ws, '2026-12-31', '2027-01-14');
  assert.equal(line(r, 'Tuition').amountMinor, 0, 'nothing set aside rather than a misleading part');
  assert.equal(r.unfunded.find(u => u.name === 'Tuition').missingMinor, P(12000));
  assert.match(r.unfunded.find(u => u.name === 'Tuition').reason, /Must be paid in full/);
  assert.equal(line(r, 'Water').amountMinor, P(500), 'the money goes to what can be paid');
  assert.equal(r.shortfallMinor, P(2500));
  assert.throws(() => F.approvePlan(ws, c.id), /Confirm/);
});

test('AT-11 two people supported through one recipient: one transfer, items kept', () => {
  const {ws} = payroll(20000);
  const spouse = F.addPerson(ws, {name: 'Partner'}), mum = F.addPerson(ws, {name: 'Parent'}), kid = F.addPerson(ws, {name: 'Child'});
  F.addObligation(ws, {name: 'Parent support', amountMinor: P(3000), schedule: monthly('2027-01-10'), recipientId: spouse.id, beneficiaryId: mum.id});
  F.addObligation(ws, {name: 'School allowance', amountMinor: P(2000), schedule: monthly('2027-01-10'), recipientId: spouse.id, beneficiaryId: kid.id});
  const {r} = plan(ws, '2026-12-31', '2027-01-14');
  assert.equal(r.packages.length, 1);
  assert.equal(r.packages[0].recipientId, spouse.id);
  assert.equal(r.packages[0].totalMinor, P(5000));
  assert.deepEqual(r.allocations.map(a => a.beneficiaryId).sort(), [mum.id, kid.id].sort());
  assert.equal(r.allocations.length, 2, 'no duplicate direct allocations');
});

test('AT-13 partial payment, then closing the plan keeps the rest set aside unless released', () => {
  const {ws, bank} = payroll(20000);
  const elec = F.addObligation(ws, {name: 'Electricity', amountMinor: P(3000), schedule: monthly('2027-01-12'), fundingAccountId: bank.id});
  const gym = F.addObligation(ws, {name: 'Gym', amountMinor: P(1000), schedule: monthly('2027-01-12'), priority: 'optional'});
  const {c, r} = plan(ws, '2026-12-31', '2027-01-14');
  F.approvePlan(ws, c.id);
  F.executeAllocation(ws, c.id, line(r, 'Electricity').id, {amountMinor: P(1000), date: '2027-01-10'});
  const out = F.closeCycle(ws, c.id, {release: [line(r, 'Gym').id], on: '2027-01-15'});
  assert.equal(out.carriedMinor, P(2000)); assert.equal(out.releasedMinor, P(1000));
  assert.equal(F.reservedTotal(ws), P(2000));
  F.releaseReservation(ws, c.id, line(r, 'Electricity').id);
  assert.equal(F.reservedTotal(ws), 0, 'released only by an explicit choice');
  assert.equal(F.occurrenceState(ws, ws.occurrences.find(o => o.obligationId === elec.id), '2027-01-11'), 'part paid', 'the bill stays due');
  void gym;
});

test('AT-14 paying a bill outside the plan uses its set-aside money; regenerating counts it once', () => {
  const {ws, bank} = payroll(20000);
  const net = F.addObligation(ws, {name: 'Internet', amountMinor: P(1500), schedule: monthly('2027-01-08')});
  const {c, r} = plan(ws, '2026-12-31', '2027-01-14');
  F.approvePlan(ws, c.id);
  assert.equal(F.reservedTotal(ws), P(1500));
  const occ = ws.occurrences.find(o => o.obligationId === net.id);
  F.payOccurrence(ws, occ.id, {date: '2027-01-05', accountId: bank.id, amountMinor: P(1500)});
  assert.equal(F.reservedTotal(ws), 0, 'no money stays locked for a paid bill');
  assert.equal(line(r, 'Internet').executedMinor, P(1500));
  const again = F.generatePlan(ws, c.id, {asOf: '2027-01-06'});
  assert.equal(again.allocations.filter(a => a.name === 'Internet' && a.amountMinor - (a.executedMinor || 0) > 0).length, 0, 'not planned again');
  assert.equal(F.expenseTotal(ws), P(1500), 'payment counted once');
  // Reversing the payment restores both the bill and the set-aside money.
  F.reverseJournal(ws, occ.settlements[0].journalId);
  assert.equal(F.settledAmount(occ), 0);
  assert.equal(F.reservedFor(ws, occ.id), P(1500), 'the set-aside money is set aside again');
});

test('AT-15 paying more than was set aside needs an explicit extra payment', () => {
  const {ws, bank} = payroll(20000);
  const net = F.addObligation(ws, {name: 'Internet', amountMinor: P(1500), schedule: monthly('2027-01-08'), fundingAccountId: bank.id});
  const {c, r} = plan(ws, '2026-12-31', '2027-01-14');
  F.approvePlan(ws, c.id);
  assert.throws(() => F.executeAllocation(ws, c.id, line(r, 'Internet').id, {amountMinor: P(1800)}), /Confirm it as an extra payment/);
  F.executeAllocation(ws, c.id, line(r, 'Internet').id, {amountMinor: P(1800), allowExtra: true});
  assert.equal(F.settledAmount(ws.occurrences.find(o => o.obligationId === net.id)), P(1800));
  assert.equal(F.reservedTotal(ws), 0);
  const occ2 = ws.occurrences.find(o => o.obligationId === net.id);
  assert.throws(() => F.payOccurrence(ws, occ2.id, {date: '2027-01-09', accountId: bank.id, amountMinor: P(100)}), /extra payment/);
});

test('AT-19 an instalment past its end date waits for confirmation before it is ended', () => {
  const {ws, bank} = payroll(20000);
  const tv = F.addObligation(ws, {name: 'TV instalment', amountMinor: P(1000), schedule: monthly('2026-11-20'), endDate: '2027-01-20'});
  F.ensureOccurrences(ws, '2027-03-31');
  assert.equal(ws.occurrences.filter(o => o.obligationId === tv.id).length, 3, 'no payments after the end date');
  assert.deepEqual(F.maturityReviews(ws, '2027-01-15'), []);
  const [review] = F.maturityReviews(ws, '2027-01-21');
  assert.equal(review.name, 'TV instalment'); assert.equal(review.unpaidMinor, P(3000));
  assert.throws(() => F.confirmMatured(ws, tv.id), /still unpaid/);
  for (const o of ws.occurrences.filter(o => o.obligationId === tv.id)) F.payOccurrence(ws, o.id, {date: o.dueDate, accountId: bank.id, amountMinor: P(1000)});
  F.confirmMatured(ws, tv.id);
  assert.equal(F.byId(ws.obligations, tv.id).status, 'retired');
  assert.equal(F.overview(ws, {on: '2027-01-21'}).maturity.length, 0);
});

test('AT-26 a draft line cannot be given more than it needs; totals stay consistent', () => {
  const {ws} = payroll(20000);
  F.addObligation(ws, {name: 'Water', amountMinor: P(500), schedule: monthly('2027-01-12')});
  const {c, r} = plan(ws, '2026-12-31', '2027-01-14');
  assert.throws(() => F.setAllocationAmount(ws, c.id, line(r, 'Water').id, P(600)), /can't be given more/);
  F.setAllocationAmount(ws, c.id, line(r, 'Water').id, P(300));
  const rev = F.latestRevision(c);
  assert.equal(rev.allocatedMinor, P(300)); assert.equal(rev.unfunded[0].missingMinor, P(200));
});

test('funding rules: shares must add to 100%, and a missed payday catches up in the next plan', () => {
  assert.throws(() => F.checkFunding({mode: 'split', parts: 2, shares: [6000, 3000]}), /100%/);
  const {ws, pay} = payroll(20000);
  F.addObligation(ws, {name: 'Premium', amountMinor: P(9000), schedule: monthly('2027-02-25'), funding: {mode: 'split', parts: 3, shares: [3000, 3000, 4000]}});
  const slots = F.fundingSlots(ws, (F.ensureOccurrences(ws, '2027-01-01'), ws.occurrences.find(o => o.dueDate === '2027-02-25')));
  assert.deepEqual(slots.map(x => [x.date, x.amountMinor]), [['2027-01-15', P(2700)], ['2027-01-31', P(2700)], ['2027-02-15', P(3600)]], 'the last three paydays before it is due');
  // No plan was made for the 15th; the plan from the 31st catches up parts 1 and 2.
  getPaid(ws, pay, '2027-01-15');
  const {r} = plan(ws, '2027-01-31', '2027-02-14');
  assert.equal(line(r, 'Premium').amountMinor, P(5400));
  assert.match(line(r, 'Premium').note, /Part 2 of 3/);
});

test('stopping an income keeps received pay and removes expected pay from that date', () => {
  const {ws, pay} = payroll(0);
  getPaid(ws, pay, '2027-01-15');
  F.ensureIncome(ws, '2027-03-01');
  F.stopIncomeSource(ws, pay.id, {from: '2027-01-20'});
  assert.equal(ws.incomeOccurrences.filter(o => o.sourceId === pay.id && o.date >= '2027-01-20').length, 0);
  assert.equal(ws.incomeOccurrences.filter(o => o.journalId).length, 1, 'received pay stays');
  F.ensureIncome(ws, '2027-04-01');
  assert.equal(ws.incomeOccurrences.filter(o => o.sourceId === pay.id && o.date >= '2027-01-20').length, 0, 'not regenerated');
});

// ---------- lessons from the earlier personal budget workbook (synthetic figures) ----------
test('accounts with a job: a plan lists the money to move into them, and moving it is recorded once', () => {
  const ws = F.createWorkspace({currency: 'PHP'});
  const payroll = F.addAccount(ws, {name: 'Payroll', type: 'bank', openingMinor: P(50000), openingDate: '2027-01-01'});
  const bills = F.addAccount(ws, {name: 'Bills account', type: 'bank', purpose: 'Bill payments', openingDate: '2027-01-01'});
  const daily = F.addAccount(ws, {name: 'Daily', type: 'wallet', purpose: 'Daily expenses', openingDate: '2027-01-01'});
  assert.equal(F.account(ws, bills.id).purpose, 'Bill payments');
  F.addIncomeSource(ws, {name: 'Pay', accountId: payroll.id, expectedMinor: P(40000), schedule: {freq: 'monthly', anchor: '2027-01-15'}});
  F.addObligation(ws, {name: 'Mortgage', amountMinor: P(19000), schedule: monthly('2027-01-19'), fundingAccountId: bills.id});
  F.addObligation(ws, {name: 'Car loan', amountMinor: P(15000), schedule: monthly('2027-01-20'), fundingAccountId: bills.id});
  F.addObligation(ws, {name: 'Water', amountMinor: P(600), schedule: monthly('2027-01-20'), fundingAccountId: daily.id});
  F.addObligation(ws, {name: 'Gym', amountMinor: P(1000), schedule: monthly('2027-01-20'), fundingAccountId: payroll.id});
  const c = F.createCycle(ws, {start: '2027-01-15', end: '2027-01-29'}); F.generatePlan(ws, c.id, {asOf: '2027-01-15'}); F.approvePlan(ws, c.id);
  const moves = F.accountMoves(ws, c.id);
  assert.deepEqual(moves.map(m => [F.account(ws, m.toAccountId).name, m.leftMinor]).sort(), [['Bills account', P(34000)], ['Daily', P(600)]]);
  F.recordAccountMove(ws, c.id, {toAccountId: bills.id, amountMinor: P(34000), date: '2027-01-15'});
  assert.equal(F.accountMoves(ws, c.id).find(m => m.toAccountId === bills.id).leftMinor, 0);
  assert.equal(F.balance(ws, bills.id), P(34000)); assert.equal(F.balance(ws, payroll.id), P(16000));
  assert.equal(F.expenseTotal(ws), 0, 'moving money between your accounts is not spending');
  const mo = F.monthlyOverview(ws);
  assert.equal(mo.accounts[bills.id], P(34000)); assert.equal(mo.incomeMinor, P(40000));
});

test('category groups and subcategories: needs, wants, savings and debt; roll-up into main categories', () => {
  const ws = F.createWorkspace({currency: 'PHP'});
  const bank = F.addAccount(ws, {name: 'Bank', type: 'bank', openingMinor: P(10000), openingDate: '2027-01-01'});
  const elec = F.addCategory(ws, {name: 'Electricity', parentId: 'cat-utilities'});
  const dining = F.addCategory(ws, {name: 'Dining out', group: 'want'});
  assert.equal(F.categoryGroup(ws, elec.id), 'need', 'takes the group of its main category');
  assert.equal(F.categoryLabel(ws, elec.id), 'Utilities › Electricity');
  assert.throws(() => F.addCategory(ws, {name: 'Deeper', parentId: elec.id}), /main category/);
  assert.throws(() => F.updateCategory(ws, 'cat-utilities', {parentId: 'cat-housing'}), /own subcategories/);
  assert.throws(() => F.updateCategory(ws, dining.id, {group: 'luxury'}), /needs, wants/);
  F.recordExpense(ws, {date: '2027-01-05', accountId: bank.id, amountMinor: P(3000), categoryId: elec.id});
  F.recordExpense(ws, {date: '2027-01-06', accountId: bank.id, amountMinor: P(500), categoryId: 'cat-utilities'});
  F.recordExpense(ws, {date: '2027-01-07', accountId: bank.id, amountMinor: P(2000), categoryId: dining.id});
  F.recordExpense(ws, {date: '2027-01-08', accountId: bank.id, amountMinor: P(700), categoryId: 'cat-other'});
  assert.deepEqual(F.spendingByGroup(ws), {need: P(3500), want: P(2000), save: 0, none: P(700)});
  const main = F.spendingByMainCategory(ws);
  assert.equal(main['cat-utilities'].totalMinor, P(3500)); assert.equal(main['cat-utilities'].parts[elec.id], P(3000));
  F.updateCategory(ws, 'cat-other', {group: 'save'});
  assert.equal(F.spendingByGroup(ws).save, P(700));
});

test('loan schedule: projected payoff from the rate and payment; plan payments split interest from principal', () => {
  const ws = F.createWorkspace({currency: 'PHP'});
  const bank = F.addAccount(ws, {name: 'Bank', type: 'bank', openingMinor: P(100000), openingDate: '2027-01-01'});
  const loan = F.addAccount(ws, {name: 'Personal loan', type: 'loan', openingMinor: P(120000), openingDate: '2027-01-01', ratePct: 12, paymentMinor: P(10000)});
  const s = F.loanSchedule(ws, loan.id, {from: '2027-01-01'});
  assert.equal(s.rows[0].interestMinor, P(1200)); assert.equal(s.rows[0].principalMinor, P(8800));
  assert.equal(s.months, 13); assert.equal(s.rows.at(-1).balanceMinor, 0);
  assert.equal(s.rows[1].date, '2027-03-01');
  assert.ok(s.totalInterestMinor > P(8000) && s.totalInterestMinor < P(9000));
  const bill = F.addObligation(ws, {name: 'Loan payment', amountMinor: P(10000), schedule: monthly('2027-01-25'), payToAccountId: loan.id, fundingAccountId: bank.id});
  F.payOccurrence(ws, (F.ensureOccurrences(ws, '2027-01-31'), ws.occurrences.find(o => o.obligationId === bill.id)).id, {date: '2027-01-25', accountId: bank.id, amountMinor: P(10000)});
  assert.equal(F.balance(ws, loan.id), P(111200), 'principal 8,800 off the balance');
  assert.equal(F.expenseTotal(ws), P(1200), 'interest 1,200 is spending');
  F.updateAccount(ws, loan.id, {paymentMinor: P(1000)});
  assert.equal(F.loanSchedule(ws, loan.id, {from: '2027-02-01'}).never, true, 'a payment below the interest never pays it off');
  F.updateAccount(ws, loan.id, {ratePct: null});
  assert.equal(F.loanSchedule(ws, loan.id, {from: '2027-02-01'}).ready, false, 'no rate: asks for it instead of guessing');
});

test('depreciation: straight-line suggestion, applied only when accepted, never below the end value', () => {
  const ws = F.createWorkspace({currency: 'PHP'});
  const car = F.addAccount(ws, {name: 'Car', type: 'asset', subtype: 'vehicle', openingMinor: P(960000), openingDate: '2027-01-15', depreciation: {lifeYears: 8, residualMinor: P(0)}});
  assert.equal(F.depreciatedValue(ws, car.id, '2027-02-14'), P(960000), 'a month is not up yet');
  assert.equal(F.depreciatedValue(ws, car.id, '2027-02-15'), P(950000), '960,000 over 96 months: 10,000 a month');
  const sug = F.depreciationSuggestion(ws, car.id, '2028-01-15');
  assert.deepEqual(sug, {suggestedMinor: P(840000), currentMinor: P(960000)});
  assert.equal(F.balance(ws, car.id), P(960000), 'nothing changes until accepted');
  F.revalueAsset(ws, {accountId: car.id, valueMinor: sug.suggestedMinor, date: '2028-01-15', memo: 'Depreciation'});
  assert.equal(F.depreciationSuggestion(ws, car.id, '2028-01-15'), null);
  assert.equal(F.expenseTotal(ws), 0, 'depreciation changes net worth, not spending');
  F.updateAccount(ws, car.id, {depreciation: {lifeYears: 8, residualMinor: P(200000)}});
  assert.equal(F.depreciatedValue(ws, car.id, '2040-01-01'), P(200000));
});

test('a subcategory set back to "same as main" follows its main category again', () => {
  const ws = F.createWorkspace({currency: 'PHP'});
  const sub = F.addCategory(ws, {name: 'Takeout', parentId: 'cat-food', group: 'want'});
  assert.equal(F.categoryGroup(ws, sub.id), 'want');
  F.updateCategory(ws, sub.id, {group: null});
  assert.equal(F.categoryGroup(ws, sub.id), 'need');
  F.updateCategory(ws, 'cat-food', {group: ''});
  assert.equal(F.categoryGroup(ws, 'cat-food'), null, 'deliberately not grouped');
  assert.equal(F.categoryGroup(ws, sub.id), null);
});

test('start over empties the workspace but keeps its identity, settings and an audit note', () => {
  const ws = F.createWorkspace({currency: 'PHP'});
  ws.settings.rates = {USD: {rate: 58}}; ws.settings.hide = true;
  F.addAccount(ws, {name: 'Bank', type: 'bank', openingMinor: P(1000), openingDate: '2027-01-01'});
  F.addObligation(ws, {name: 'Rent', amountMinor: P(500), schedule: monthly('2027-01-05')});
  ws.revision = 7;
  const fresh = F.startOver(ws);
  assert.equal(fresh.id, ws.id); assert.equal(fresh.revision, 7);
  assert.deepEqual([fresh.accounts.length, fresh.obligations.length, fresh.journals.length, fresh.people.length], [0, 0, 0, 0]);
  assert.deepEqual(fresh.settings, ws.settings); assert.notEqual(fresh.settings, ws.settings, 'a copy, not shared');
  assert.match(fresh.audit[0].detail, /cleared 1 accounts, 1 commitments, 1 entries; previous revision 7/);
  assert.equal(F.validateWorkspace(fresh), fresh);
  assert.equal(ws.accounts.length, 1, 'the old workspace object is untouched');
});

test('on payday, expected pay not yet received counts before that day\'s bills', () => {
  const {ws, bank} = setup(0);
  F.addIncomeSource(ws, {name: 'Salary', accountId: bank.id, expectedMinor: P(40000), schedule: monthly('2027-01-15')});
  F.addObligation(ws, {name: 'Parking', amountMinor: P(4000), schedule: monthly('2027-01-15')});
  const f = F.forecast(ws, {from: '2027-01-15', days: 10});
  assert.equal(f.firstNegative, null);
  assert.equal(f.series[0].cashMinor, P(36000));
});

test('payday loads: each payday covers the bills up to the next one, by group, next to its pay', () => {
  const {ws, bank} = setup(0);
  const food = ws.categories.find(c => c.name === 'Food'), fun = F.addCategory(ws, {name: 'Fun', kind: 'expense', group: 'want'});
  F.addIncomeSource(ws, {name: 'Salary', accountId: bank.id, expectedMinor: P(30000), schedule: {freq: 'semimonthly', days: [15, 'last'], anchor: '2027-01-15'}});
  F.addObligation(ws, {name: 'Rent', amountMinor: P(20000), categoryId: food.id, schedule: monthly('2027-01-20')});
  F.addObligation(ws, {name: 'Movies', amountMinor: P(1000), categoryId: fun.id, schedule: monthly('2027-02-02')});
  const loads = F.paydayLoads(ws, {from: '2027-01-15', count: 2});
  assert.deepEqual(loads.map(x => x.date), ['2027-01-15', '2027-01-31']);
  assert.equal(loads[0].payMinor, P(30000)); assert.equal(loads[0].totalMinor, P(20000));
  assert.equal(loads[1].want, P(1000));
  const mo = F.monthlyOverview(ws); assert.equal(mo.mains[food.id], P(20000));
});

test('a loan ends: by date or payments left; later due dates go, paid ones stay', () => {
  const {ws, bank} = setup(100000);
  const ob = F.addObligation(ws, {name: 'Car loan', amountMinor: P(15000), schedule: monthly('2027-01-05')});
  F.ensureOccurrences(ws, '2027-12-31');
  const jan = ws.occurrences.find(o => o.obligationId === ob.id && o.dueDate === '2027-01-05');
  F.payOccurrence(ws, jan.id, {date: '2027-01-05', accountId: bank.id, amountMinor: P(15000)});
  assert.equal(F.endAfterPayments(ws, ob, 3, '2027-01-06'), '2027-04-05', 'Feb, Mar, Apr');
  F.setObligationEnd(ws, ob.id, '2027-04-05');
  assert.deepEqual(ws.occurrences.filter(o => o.obligationId === ob.id).map(o => o.dueDate).sort(), ['2027-01-05', '2027-02-05', '2027-03-05', '2027-04-05']);
  assert.equal(F.paymentsLeft(ws, ob, '2027-01-06'), 3);
  F.ensureOccurrences(ws, '2028-06-30');
  assert.equal(ws.occurrences.filter(o => o.obligationId === ob.id && o.dueDate > '2027-04-05').length, 0, 'none made after the end');
  F.setObligationEnd(ws, ob.id, null); F.ensureOccurrences(ws, '2027-08-31');
  assert.ok(ws.occurrences.some(o => o.obligationId === ob.id && o.dueDate === '2027-08-05'), 'clearing the end brings the schedule back');
  assert.equal(F.nextOpenDue(ws, ob.id, '2027-01-01'), '2027-02-05', 'the paid January one is not "next"');
});

test('an account whose balance was never given is left out of net worth until it is set', () => {
  const {ws, bank} = setup(1000);
  const card = F.addAccount(ws, {name: 'Visa', type: 'credit', openingMinor: 0, openingDate: '2027-01-01'}); card.balanceUnknown = true;
  F.recordExpense(ws, {date: '2027-01-03', accountId: card.id, amountMinor: P(500), categoryId: 'cat-food'});
  let nw = F.netWorth(ws, {asOf: '2027-01-10'});
  assert.deepEqual(nw.incomplete, ['Visa']); assert.equal(nw.oweMinor, 0);
  F.updateAccount(ws, card.id, {openingMinor: P(20000), openingDate: '2027-01-01'});
  nw = F.netWorth(ws, {asOf: '2027-01-10'});
  assert.equal(card.balanceUnknown, undefined); assert.equal(nw.oweMinor, P(20500));
});

test('flexible amounts sit beside bills, never on top of the same money: bill payments count against the bill', () => {
  const {ws, bank} = setup(100000);
  F.addIncomeSource(ws, {name: 'Salary', accountId: bank.id, expectedMinor: P(50000), schedule: {freq: 'semimonthly', days: [15, 30], anchor: '2027-01-15'}});
  const housing = F.addCategory(ws, {name: 'Housing', kind: 'expense'});
  F.addObligation(ws, {name: 'Mortgage', amountMinor: P(19000), categoryId: housing.id, schedule: monthly('2027-01-19')});
  const groc = F.addObligation(ws, {name: 'Groceries sent', amountMinor: P(10000), categoryId: 'cat-food', schedule: monthly('2027-01-15')});
  F.addObligation(ws, {name: 'Life insurance', amountMinor: P(6000), schedule: {freq: 'quarterly', anchor: '2027-03-10'}});
  F.setCategoryBudget(ws, {categoryId: 'cat-food', amountMinor: P(6000), month: '2027-01'}); // groceries bought yourself
  F.ensureOccurrences(ws, '2027-02-28');
  const flexOcc = ws.occurrences.find(o => o.periodStart === '2027-01-01');
  assert.equal(flexOcc.amountMinor, P(6000)); assert.equal(flexOcc.billsMinor, P(10000), 'shown beside it, not subtracted');
  assert.deepEqual(F.currentVersion(F.categoryBudget(ws, 'cat-food')).funding, {mode: 'split', parts: F.MONTH_PAYDAYS}, 'spread over the month');
  // Paying the grocery bill does not use the flexible amount; buying groceries yourself does
  const billOcc = ws.occurrences.find(o => o.obligationId === groc.id && o.dueDate === '2027-01-15');
  F.payOccurrence(ws, billOcc.id, {date: '2027-01-15', accountId: bank.id, amountMinor: P(10000)});
  F.recordExpense(ws, {date: '2027-01-16', accountId: bank.id, amountMinor: P(1200), categoryId: 'cat-food'});
  const row = F.budgetVsActual(ws, '2027-01').rows.find(r => r.categoryId === 'cat-food');
  assert.deepEqual([row.budgetMinor, row.spentMinor, row.leftMinor], [P(6000), P(1200), P(4800)]);
  // The monthly plan: income − bills − non-monthly set-aside − flexible = left
  const plan = F.monthPlan(ws, '2027-01');
  assert.equal(plan.totals.incomeMinor, P(100000));
  assert.equal(plan.totals.billsMinor, P(29000));
  assert.equal(plan.totals.nonMonthlyMinor, P(2000), 'quarterly 6,000 = 2,000 a month');
  assert.equal(plan.totals.flexibleMinor, P(6000));
  assert.equal(plan.totals.leftMinor, P(100000 - 29000 - 2000 - 6000));
  assert.equal(plan.totals.billsPaidMinor, P(10000)); assert.equal(plan.totals.flexibleSpentMinor, P(1200));
  assert.equal(plan.nonMonthly[0].nextDue, '2027-03-10');
  // Home's month overview agrees
  assert.equal(F.monthlyOverview(ws).totalMinor, P(19000 + 10000 + 2000 + 6000));
});

test('budgets typed as category totals become just the flexible part, once, and the change is recorded', () => {
  const {ws} = setup(0);
  const housing = F.addCategory(ws, {name: 'Housing', kind: 'expense'});
  F.addObligation(ws, {name: 'Mortgage', amountMinor: P(21720), categoryId: housing.id, schedule: monthly('2027-01-19')});
  F.addObligation(ws, {name: 'Groceries sent', amountMinor: P(10000), categoryId: 'cat-food', schedule: monthly('2027-01-15')});
  F.setCategoryBudget(ws, {categoryId: housing.id, amountMinor: P(19000), month: '2027-01'});
  F.setCategoryBudget(ws, {categoryId: 'cat-food', amountMinor: P(16000), month: '2027-01'});
  F.setCategoryBudget(ws, {categoryId: 'cat-transport', amountMinor: P(8000), month: '2027-01'}); // no bills: unchanged
  F.ensureOccurrences(ws, '2027-02-28');
  delete ws.settings.flexibleBudgets; F.validateWorkspace(ws);
  assert.equal(F.categoryBudget(ws, housing.id), null, 'covered by the bills: no flexible amount left');
  assert.equal(F.currentVersion(F.categoryBudget(ws, 'cat-food')).amountMinor, P(6000));
  assert.equal(F.currentVersion(F.categoryBudget(ws, 'cat-transport')).amountMinor, P(8000));
  assert.deepEqual(ws.settings.flexibleConverted.map(c => [c.name, c.fromMinor / 100, c.toMinor / 100]), [['Housing', 19000, 0], ['Food', 16000, 6000]]);
  F.validateWorkspace(ws);
  assert.equal(F.currentVersion(F.categoryBudget(ws, 'cat-food')).amountMinor, P(6000), 'only once');
  assert.equal(F.monthlyOverview(ws).totalMinor, P(21720 + 10000 + 6000 + 8000));
});

test('budgets saved before were set aside all at once: opening the workspace spreads them over the month, once', () => {
  const {ws} = setup(0);
  const b = F.setCategoryBudget(ws, {categoryId: 'cat-food', amountMinor: P(5000), month: '2027-01', funding: {mode: 'due'}});
  delete ws.settings.budgetsSpread;
  F.validateWorkspace(ws);
  assert.deepEqual(F.currentVersion(b).funding, {mode: 'split', parts: F.MONTH_PAYDAYS});
  F.reviseObligation(ws, b.id, {funding: {mode: 'due'}, from: '2027-02-01'});
  F.validateWorkspace(ws);
  assert.deepEqual(F.currentVersion(b).funding, {mode: 'due'}, 'a later deliberate choice is respected');
});

test('changing a bill updates every later due date, not every other one', () => {
  const {ws} = setup(0);
  const sss = F.addObligation(ws, {name: 'SSS', amountMinor: P(3800), schedule: monthly('2027-01-10')});
  F.ensureOccurrences(ws, '2027-12-31');
  F.reviseObligation(ws, sss.id, {amountMinor: P(5000), from: '2027-03-10'});
  F.ensureOccurrences(ws, '2027-12-31');
  const amounts = ws.occurrences.filter(o => o.obligationId === sss.id).sort((a, b) => a.dueDate.localeCompare(b.dueDate)).map(o => o.amountMinor / 100);
  assert.deepEqual(amounts, [3800, 3800, 5000, 5000, 5000, 5000, 5000, 5000, 5000, 5000, 5000, 5000]);
  // Repair of a workspace saved with the old bug: stale due dates are regenerated on the right terms
  const stale = ws.occurrences.find(o => o.obligationId === sss.id && o.dueDate === '2027-05-10'); stale.versionId = sss.versions[0].id; stale.amountMinor = P(3800);
  delete ws.settings.occurrencesHealed; F.validateWorkspace(ws); F.ensureOccurrences(ws, '2027-12-31');
  assert.equal(ws.occurrences.find(o => o.obligationId === sss.id && o.dueDate === '2027-05-10').amountMinor, P(5000));
});
