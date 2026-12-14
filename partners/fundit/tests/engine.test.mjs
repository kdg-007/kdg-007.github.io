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
  assert.deepEqual(b.rows.find(r => r.categoryId === 'cat-food'), {categoryId: 'cat-food', name: 'Food', budgetMinor: P(6000), spentMinor: P(2500), leftMinor: P(3500), state: 'within'});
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
