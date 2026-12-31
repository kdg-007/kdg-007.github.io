import assert from 'node:assert/strict';
import { createServer } from 'node:https';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';

const require=createRequire(resolve('package.json'));
const { chromium,webkit }=require('playwright');
const root=resolve('.'),temp=mkdtempSync(join(tmpdir(),'thinkit-tl-'));
const key=join(temp,'key.pem'),cert=join(temp,'cert.pem');
execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,
 '-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1'],{stdio:'ignore'});
const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.webmanifest':'application/manifest+json'};
const server=createServer({key:readFileSync(key),cert:readFileSync(cert)},async(req,res)=>{
 try{
  const url=new URL(req.url,'https://127.0.0.1');
  const path=resolve(root,'.'+url.pathname+(url.pathname.endsWith('/')?'index.html':''));
  assert.ok(path.startsWith(root+sep));
  const bytes=await readFile(path);
  res.writeHead(200,{'Content-Type':mime[extname(path)]||'application/octet-stream','Cache-Control':'no-store'});
  res.end(bytes);
 }catch{res.writeHead(404).end();}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const origin='https://127.0.0.1:'+server.address().port;

// FundIt end to end in the real suite page: first use, accounts, income, bills, a pay plan with a shortfall,
// approval, paying a line, a card statement check, reload persistence, KeepIt capture and the LiveIt calendar feed.
// Dates as FundIt sees them: the calendar day in Manila (the page runs in Asia/Manila), not the test machine's day.
// The page runs on a fixed clock (Dec 15, 2026, 10:00 in Manila): these checks name real dates, so they must
// not change meaning as the calendar moves on (they broke at New Year when "Jan 30, 2027" lost its year).
const CLOCK=new Date('2026-12-15T02:00:00Z');
const manilaToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(CLOCK);
const day=n=>{const t=new Date(manilaToday()+'T00:00:00Z');t.setUTCDate(t.getUTCDate()+n);return t.toISOString().slice(0,10);};
async function check(browser,name){
 const context=await browser.newContext({viewport:{width:1180,height:860},ignoreHTTPSErrors:true,serviceWorkers:'block',timezoneId:'Asia/Manila',acceptDownloads:true});
 await context.clock.install({time:CLOCK});
 try{
  await context.route('https://api.frankfurter.dev/**',route=>route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify([{date:'2026-12-11',base:'PHP',quote:'USD',rate:0.017167}])}));
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  await page.goto(origin+'/partners/connected/?connected-app=fundit',{waitUntil:'domcontentloaded'});
  const app=page.frameLocator('iframe[title="FundIt money workspace"]');
  await app.getByRole('button',{name:'Start FundIt'}).click();
  await app.getByRole('heading',{name:'Welcome to FundIt'}).waitFor();
  assert.equal(await app.locator('.stat').count(),0,'no zero balances before any account exists');
  const sheet=app.locator('#sheet-form'),reveal=async n=>{const el=sheet.locator(`[name="${n}"]`).first();if(await el.count()&&!(await el.isVisible()))await el.evaluate(e=>{const d=e.closest('details');if(d)d.open=true;});return el;},fill=async(n,v)=>(await reveal(n)).fill(v),pick=async(n,label)=>(await reveal(n)).selectOption({label});
  const shot=async n=>{if(process.env.SHOTS)await page.screenshot({path:`/tmp/sk/fundit-${n}.png`});};
  const save=async()=>{await sheet.locator('[data-submit]').click();await app.locator('#sheet[open]').waitFor({state:'detached'}).catch(()=>{});await page.waitForTimeout(150);};
  // Income first, creating its account in the same form
  await app.getByRole('button',{name:'Set up income'}).first().click();
  assert.equal(await sheet.locator('[name="accountId"]').inputValue(),'__new');
  await fill('name','Salary');await fill('n-name','Payroll');await fill('n-opening','40,000');await fill('amount','45000');await fill('anchor',day(10));await shot('income');await save();
  await app.locator('#nav a[href="#accounts"]').click();await app.getByRole('heading',{name:'Accounts',exact:true}).waitFor();
  assert.match(await app.locator('main').textContent(),/Payroll[\s\S]*Savings account[\s\S]*40,000\.00/);
  // The account form asks the right question for each type
  await app.getByRole('button',{name:'Add an account'}).click();
  const label=cls=>sheet.locator('.'+cls+' > span').textContent();
  assert.equal(await label('acct-balance'),'Balance today');assert.equal(await sheet.locator('.acct-limit').isVisible(),false);
  await pick('type','Credit card');
  await shot('credit');assert.equal(await label('acct-balance'),'Amount you owe on the card today');assert.equal(await sheet.locator('.acct-bank').isVisible(),false);assert.equal(await sheet.locator('.acct-limit').isVisible(),true);
  await fill('name','Visa');await fill('opening','0');await fill('limit','50000');await save();
  await app.getByRole('button',{name:'Add an account'}).click();await pick('type','Money owed to me');
  assert.equal(await label('acct-balance'),'Amount owed to you today');assert.equal(await sheet.locator('.acct-digits').isVisible(),false);
  await fill('name','Lent to friend');await fill('opening','2000');await save();
  assert.match(await app.locator('main').textContent(),/Money owed to me[\s\S]*Lent to friend/);
  // Exchange rates arrive by themselves for a foreign-currency account
  await app.getByRole('button',{name:'Add an account'}).click();await fill('name','Dollar savings');await fill('opening','0');await fill('currency','USD');await save();
  await app.locator('#nav a[href="#settings"]').click();
  await app.getByText('1 USD = 58.251296 PHP').waitFor();await shot('rates');assert.match(await app.locator('main').textContent(),/Automatic/);
  await app.locator('#nav a[href="#home"]').click();
  await app.locator('#nav a[href="#bills"]').click();
  const bill=async(name,amount,{freq='Monthly',anchor=day(3),priority,type}={})=>{await app.getByRole('button',{name:'Add a bill'}).first().click();await fill('name',name);if(type)await pick('amountType',type);if(amount)await fill('amount',amount);await pick('freq',freq);if(freq!=='Not known yet')await fill('anchor',anchor);if(priority)await pick('priority',priority);await save();};
  await bill('Rent','15000',{anchor:day(12),priority:'Essential: fund first'});
  await bill('Tuition','35000',{anchor:day(14)});
  await bill('Insurance','3500',{freq:'Not known yet'});
  await app.locator('.item',{hasText:'Rent'}).waitFor();
  assert.match(await app.locator('main').textContent(),/Insurance[\s\S]*When due not known/);
  // Plan: the payday on day 10 brings 45,000 against 50,000 of bills after it → that pay period is short by 5,000, nothing dropped
  const fr=()=>page.frames().find(f=>/\/partners\/fundit\/app\//.test(f.url()));
  await fr().evaluate(m=>sessionStorage.setItem('fundit.month',m),day(10).slice(0,7));
  await app.locator('#nav a[href="#plan"]').click();await app.getByRole('heading',{name:'Plan',exact:true}).waitFor();
  const main=()=>app.locator('main').textContent();
  const pp=()=>app.locator('section.pp',{has:app.getByRole('button',{name:'Pay Tuition'})});
  await pp().waitFor();
  assert.match(await pp().textContent(),/Salary[\s\S]*₱45,000\.00[\s\S]*Rent[\s\S]*Tuition[\s\S]*Short\s*₱5,000\.00/);
  assert.match(await main(),/When due not known[\s\S]*Insurance/);
  // A short pay period: move a bill to the next one, then put it back
  await pp().getByRole('button',{name:'More for Tuition'}).click();await sheet.getByRole('button',{name:'Move to the next pay period'}).click();
  await app.locator('#toast',{hasText:'Moved to the next pay period'}).waitFor();
  assert.match(await app.locator('section.pp',{has:app.getByRole('button',{name:'Pay Rent'})}).textContent(),/Left from this pay\s*₱30,000\.00/);
  await fr().evaluate(m=>sessionStorage.setItem('fundit.month',m),(([y,m])=>m===12?`${y+1}-01`:`${y}-${String(m+1).padStart(2,'0')}`)(day(10).slice(0,7).split('-').map(Number)));await app.locator('#nav a[href="#bills"]').click();await app.locator('#nav a[href="#plan"]').click();
  await app.locator('.mp-row',{hasText:'moved here'}).filter({hasText:'Tuition'}).waitFor();
  await app.locator('.mp-row',{hasText:'moved here'}).getByRole('button',{name:'More for Tuition'}).click();await sheet.getByRole('button',{name:'Put it back where it belongs'}).click();await app.locator('#toast',{hasText:'Put back'}).waitFor();
  await fr().evaluate(m=>sessionStorage.setItem('fundit.month',m),day(10).slice(0,7));await app.locator('#nav a[href="#bills"]').click();await app.locator('#nav a[href="#plan"]').click();
  await pp().waitFor();assert.match(await pp().textContent(),/Short\s*₱5,000\.00/);
  await shot('plan');
  // Pay Rent from Payroll with one tap and a save
  await app.getByRole('button',{name:'Pay Rent'}).click();await save();
  await app.locator('.mp-row',{hasText:'Rent'}).locator('.chip',{hasText:'paid'}).waitFor();
  await app.locator('#nav a[href="#home"]').click();await app.getByRole('heading',{name:'Today'}).waitFor();
  assert.match(await main(),/Free to spend\s*₱[\d,]+\s*Cash ₱25,000/);
  await shot('home');
  // A card purchase and its repayment count once in reports
  const quick=async(amount,memo,acct,cat)=>{await app.getByRole('button',{name:'Add expense'}).click();await sheet.getByRole('heading',{name:'Quick add'}).waitFor();await fill('amount',amount);await fill('memo',memo);await sheet.locator('input[name="accountId"]+span',{hasText:new RegExp('^'+acct+'$')}).click();await sheet.locator('input[name="categoryId"]+span',{hasText:new RegExp('^'+cat+'$')}).click();await save();};
  await quick('1000','Shoes','Visa','Food');
  await app.locator('#nav a[href="#reports"]').click();await app.getByRole('heading',{name:'Spending by category'}).waitFor();await app.getByText('₱16,000.00').first().waitFor();assert.match(await main(),/Spending\s*₱16,000\.00/);assert.match(await main(),/Food\s*₱1,000\.00/);
  // Statement arithmetic is checked before saving
  await app.locator('#nav a[href="#debt"]').click();await app.getByRole('button',{name:'Add a statement'}).click();
  await fill('openingMinor','0');await fill('purchasesMinor','1000');await fill('paymentsMinor','0');await fill('closingMinor','1001');
  await sheet.getByText('Differs by').waitFor();await save();
  assert.match(await sheet.locator('[data-error]').textContent(),/differ/);
  await fill('closingMinor','1000');await fill('minimumMinor','500');await save();await app.getByText('₱500.00').first().waitFor();
  await shot('debt');
  assert.match(await main(),/Minimum due\s*₱500\.00/);
  // Spending money: an amount for Food; spending you record counts against it automatically (by calendar month)
  await fr().evaluate(m=>sessionStorage.setItem('fundit.month',m),day(0).slice(0,7));
  await app.locator('#nav a[href="#plan"]').click();await app.getByRole('heading',{name:'Spending money'}).waitFor();
  await app.locator('details.mp-more').evaluate(d=>{d.open=true;}).catch(()=>{});
  await app.locator('[data-budget="cat-food"]').fill('6000');await app.getByRole('button',{name:'Save spending money'}).click();
  const foodRow=app.locator('.mp-flex',{has:app.locator('[data-budget="cat-food"]')});
  await foodRow.getByText('₱5K left').waitFor();assert.match(await foodRow.textContent(),/₱1,000\.00/);
  await app.locator('#nav a[href="#home"]').click();await quick('5500','Groceries','Payroll','Food');
  await app.locator('#nav a[href="#plan"]').click();await app.locator('.mp-flex',{has:app.locator('[data-budget="cat-food"]')}).getByText('₱500 over').waitFor();
  assert.match(await main(),/Pay[\s\S]*Covers[\s\S]*(Left this month|Short this month)/);
  // Bills list leaves spending money to the Plan
  await app.locator('#nav a[href="#bills"]').click();assert.doesNotMatch(await main(),/Food budget/);
  // Dashboard: net worth, budget bars, charts with hover values and a table view
  await app.locator('#nav a[href="#home"]').click();await app.getByRole('heading',{name:'Spending money',exact:true}).waitFor();
  assert.match(await main(),/Net worth\s*₱/);assert.match(await main(),/Food\s*₱500 over/);
  for(const l of ['Where a month of pay goes','What each coming payday covers','Projected cash, next 60 days'])assert.ok(await app.locator(`svg[aria-label="${l}"]`).count(),l);
  await app.locator('svg[aria-label="What each coming payday covers"] .hit').first().hover();await app.locator('.tip',{hasText:/pay ₱[\d,]+\.\d\d · to cover/}).waitFor();
  await app.locator('#nav a[href="#reports"]').click();await app.getByRole('heading',{name:'Reports'}).waitFor();
  assert.ok(await app.locator('svg[aria-label^="Income and spending"]').count());
  const hit=app.locator('svg[aria-label^="Income and spending"] .hit').last();await hit.hover();
  await app.locator('.tip',{hasText:/income ₱[\d,]+\.\d\d · spending ₱21,500\.00/}).waitFor();
  // A condo under mortgage counts its value and its loan; updating the value is not income
  await app.locator('#nav a[href="#accounts"]').click();await app.getByRole('button',{name:'Add an account'}).click();
  await pick('type','Loan');await fill('name','Condo mortgage');await fill('opening','3000000');await save();
  await app.getByRole('button',{name:'Add an account'}).click();await pick('type','Property, vehicle or other asset');
  assert.equal(await sheet.locator('.acct-balance > span').textContent(),'Estimated value today');
  await fill('name','Condo');await fill('opening','5000000');await pick('linkedLoanId','Condo mortgage');await save();
  assert.match(await main(),/Condo[\s\S]*owe ₱3,000,000\.00 on Condo mortgage · your share ₱2,000,000\.00/);
  await app.locator('a.item').filter({has:app.locator('.title',{hasText:/^Condo$/})}).click();await app.getByRole('button',{name:'Update value'}).click();await fill('amount','5200000');await save();
  assert.match(await main(),/your share ₱2,200,000\.00/);
  // Documents: linked from KeepIt (simulated library), opened from FundIt, key terms typed in
  await fr().evaluate(()=>{window.__opened=[];window.fundItKeepItLinks={list:async()=>[{scope:'sha256:t',itemId:'i-1',kind:'file',title:'Mortgage contract',filename:'Mortgage contract.pdf'},{scope:'sha256:t',itemId:'i-2',kind:'note',title:'Condo notes',filename:''}],open:async r=>{window.__opened.push(r.itemId);},addFile:async(f,{title})=>({scope:'sha256:t',itemId:'i-new',kind:'file',title})};});
  await app.getByRole('button',{name:'Attach from KeepIt'}).click();await sheet.locator('[name="q"]').fill('mortgage');
  await sheet.locator('.item',{hasText:'Mortgage contract'}).getByRole('button',{name:'Link'}).click();
  await app.locator('.item',{hasText:'Mortgage contract'}).getByRole('button',{name:'Open'}).click();
  assert.deepEqual(await fr().evaluate(()=>window.__opened),['i-1']);
  await app.getByRole('button',{name:'Edit key terms'}).click();
  assert.equal(await sheet.locator('[name="dl-0"]').inputValue(),'Insurance renewal');
  await fill('fl-0','Purchase price');await fill('fv-0','₱4,800,000');await fill('dd-0',day(20));await save();
  assert.match(await main(),/Purchase price\s*₱4,800,000[\s\S]*Insurance renewal[\s\S]*in 20 days/);
  await app.getByRole('heading',{name:'Documents and key terms'}).scrollIntoViewIfNeeded();await shot('docs');
  const cal=await fr().evaluate(()=>JSON.parse(localStorage.getItem('fundit.calendar.v1')).items);
  assert.ok(cal.some(i=>i.title==='Insurance renewal: Condo'),'key dates go to the LiveIt calendar');
  await app.locator('#nav a[href="#home"]').click();await app.getByRole('heading',{name:'Spending money',exact:true}).waitFor();
  assert.match(await main(),/property and vehicles ₱5,200,000\b/);
  await shot('dashboard');
  // Accounts stay editable: details any time, a corrected starting balance keeps later entries
  await app.locator('#nav a[href="#accounts"]').click();
  await app.locator('a.item').filter({has:app.locator('.title',{hasText:/^Payroll$/})}).click();
  const bal=async()=>Number((await app.locator('main h1 + div.num, main .row.between > .num').first().textContent()).replace(/[^\d.-]/g,''));
  const before=await bal();
  await app.getByRole('button',{name:'Edit',exact:true}).click();
  assert.equal(await sheet.locator('[name="name"]').inputValue(),'Payroll');
  assert.equal(await sheet.locator('[name="opening"]').inputValue(),'40000.00');
  assert.equal(await sheet.locator('.acct-balance > span').textContent(),'Starting balance');
  await fill('name','Payroll savings');await fill('institution','Sample Bank');await fill('masked','1234');await fill('opening','41000');await shot('edit-account');await save();
  await app.getByRole('heading',{name:'Payroll savings'}).waitFor();
  assert.equal(await bal(),before+1000,'starting balance corrected by 1,000; later entries kept');
  assert.match(await main(),/Starting balance corrected/);
  // A card with purchases can't turn into something else or change currency
  await app.locator('#nav a[href="#accounts"]').click();
  await app.locator('a.item').filter({has:app.locator('.title',{hasText:/^Visa$/})}).click();
  await app.getByRole('button',{name:'Edit',exact:true}).click();
  const allowed=await sheet.locator('[name="type"]').evaluate(s=>[...s.options].filter(o=>!o.disabled).map(o=>o.value));
  assert.deepEqual(allowed,['credit'],'a used card cannot become another kind of account');
  assert.equal(await sheet.locator('[name="currency"]').getAttribute('readonly'),'');
  assert.match(await sheet.textContent(),/its type stays the same/);
  await fill('limit','60000');await save();
  assert.match(await main(),/limit ₱60,000\.00/);
  // Archive and restore
  await app.locator('#nav a[href="#accounts"]').click();
  await app.locator('a.item').filter({has:app.locator('.title',{hasText:/^Lent to friend$/})}).click();
  await app.getByRole('button',{name:'Archive'}).click();await app.getByRole('button',{name:'Restore'}).or(app.getByRole('heading',{name:'Accounts',exact:true})).first().waitFor();
  await app.locator('#nav a[href="#accounts"]').click();await app.getByRole('heading',{name:'Accounts',exact:true}).waitFor();
  assert.match(await main(),/Archived[\s\S]*Lent to friend/);assert.doesNotMatch(await main(),/Money owed to me[\s\S]*Lent to friend[\s\S]*Archived/);
  await app.locator('a.item').filter({has:app.locator('.title',{hasText:/^Lent to friend$/})}).click();
  await app.getByText(/Archived: hidden from totals/).waitFor();
  await app.getByRole('button',{name:'Restore'}).click();await app.getByRole('button',{name:'Archive'}).waitFor();
  await app.locator('#nav a[href="#accounts"]').click();await app.getByRole('heading',{name:'Accounts',exact:true}).waitFor();
  assert.match(await main(),/Money owed to me[\s\S]*Lent to friend/);assert.doesNotMatch(await main(),/Archived[\s\S]*Lent to friend/);
  // Pay on the Plan: Mark received records the salary in its account
  await fr().evaluate(m=>sessionStorage.setItem('fundit.month',m),day(10).slice(0,7));
  await app.locator('#nav a[href="#plan"]').click();await pp().waitFor();
  await pp().getByRole('button',{name:'Mark received'}).click();await save();await app.locator('#toast',{hasText:'Income recorded'}).waitFor();
  await pp().locator('.chip',{hasText:'received'}).waitFor();
  await fr().evaluate(()=>sessionStorage.removeItem('fundit.month'));
  // A bill funded over several paydays; who it is for and who receives the money
  await app.locator('#nav a[href="#bills"]').click();
  await app.getByRole('button',{name:'Add a bill'}).first().click();
  assert.equal(await sheet.locator('[name="fundParts"]').isVisible(),false);
  await fill('name','Car loan');await fill('amount','8000');await fill('anchor',day(20));
  await pick('fundMode','A little every payday until it is due');assert.equal(await sheet.locator('[name="fundParts"]').isVisible(),true);await fill('fundParts','2');
  assert.ok(await sheet.locator('[name="beneficiaryId"]').count());assert.ok(await sheet.locator('[name="recipientId"]').count());
  await save();await app.locator('.item a.main',{hasText:'Car loan'}).click();await app.getByRole('heading',{name:'Car loan'}).waitFor();
  assert.match(await main(),/A little every payday, over 2 paydays before it is due/);
  // Pay twice a month
  await app.locator('#nav a[href="#home"]').click();await app.getByRole('heading',{name:'Today'}).waitFor();
  await app.getByText(/Your income \(1\)/).click();assert.ok(await app.getByRole('button',{name:'Stop'}).isVisible());
  await app.getByRole('button',{name:'Set up another income'}).click();
  assert.equal(await sheet.locator('[name="day1"]').isVisible(),false);
  await pick('freq','Twice a month');assert.equal(await sheet.locator('[name="day1"]').isVisible(),true);
  assert.equal(await sheet.locator('[name="day2"]').inputValue(),'last');
  await app.locator('#sheet').getByRole('button',{name:'Close'}).click();
  // Restore a backup still opens a file picker
  await app.locator('#nav a[href="#settings"]').click();
  const [chooser]=await Promise.all([page.waitForEvent('filechooser',{timeout:5000}),app.getByRole('button',{name:'Restore a backup'}).click()]);
  assert.ok(chooser,'backup restore opens a file picker');
  // Import a FundIt workbook: preview first, then add; nothing twice
  await app.getByRole('button',{name:'Import a FundIt workbook…'}).click();
  const [book]=await Promise.all([page.waitForEvent('filechooser'),sheet.getByRole('button',{name:'Choose workbook…'}).click()]);
  await book.setFiles(new URL('../fundit/tests/profile-sample.xlsx',import.meta.url).pathname);
  await sheet.locator('table',{hasText:'Already in FundIt'}).waitFor();
  assert.match((await sheet.locator('table').textContent()).replace(/\s+/g,''),/Bills11010/,'11 bills to add, 0 already there, 1 not imported, no problems');
  await sheet.locator('summary',{hasText:/^Bills$/}).click();assert.match(await sheet.textContent(),/No first_due_date: imported as “when due not known”/);
  await shot('import-preview');
  await sheet.locator('[data-submit]').click();await app.locator('#toast',{hasText:/Imported \d+ items/}).waitFor();
  await app.locator('#nav a[href="#bills"]').click();await app.locator('.item a.main',{hasText:'Market money'}).waitFor();
  await app.locator('#nav a[href="#settings"]').click();await app.getByRole('button',{name:'Import a FundIt workbook…'}).click();
  const [book2]=await Promise.all([page.waitForEvent('filechooser'),sheet.getByRole('button',{name:'Choose workbook…'}).click()]);
  await book2.setFiles(new URL('../fundit/tests/profile-sample.xlsx',import.meta.url).pathname);
  await sheet.locator('table',{hasText:'Already in FundIt'}).waitFor();
  await sheet.locator('[data-submit]').click();await sheet.locator('[data-error]',{hasText:'Nothing new to import'}).waitFor();
  await app.locator('#sheet').getByRole('button',{name:'Close'}).click();
  // Loan payoff estimate, depreciation, account jobs (from the imported sample)
  await app.locator('#nav a[href="#accounts"]').click();await app.getByRole('heading',{name:'Accounts',exact:true}).waitFor();
  assert.match(await main(),/Bill payments · Savings account/,'what the account is for shows in the list');
  await app.locator('a.item').filter({has:app.locator('.title',{hasText:/^Personal loan$/})}).click();
  await app.getByRole('heading',{name:'Payoff estimate'}).waitFor();assert.match(await main(),/Paid off by[\s\S]*Interest still to pay/);await shot('loan');
  await app.locator('#nav a[href="#accounts"]').click();await app.getByRole('heading',{name:'Accounts',exact:true}).waitFor();await app.locator('a.item').filter({has:app.locator('.title',{hasText:/^Family car$/})}).click();
  await app.getByText(/Depreciates over 8 years/).waitFor();
  // Categories: subcategories and kinds in Settings
  await app.locator('#nav a[href="#settings"]').click();await app.getByRole('heading',{name:'Settings',exact:true}).waitFor();
  assert.match(await main(),/Utilities[\s\S]*› Electricity/);
  await app.locator('[data-cat-group="cat-other"]').selectOption('want');await app.locator('#toast',{hasText:'Saved'}).waitFor();
  await page.waitForTimeout(300);await shot('categories');
  await app.locator('#nav a[href="#reports"]').click();await app.getByRole('heading',{name:'Spending by kind'}).waitFor();
  assert.match(await main(),/Wants/);assert.match(await main(),/An average month[\s\S]*Paid from[\s\S]*Bills account/);await shot('reports-kinds');
  // The Plan page has no approve or close step
  await app.locator('#nav a[href="#plan"]').click();await app.getByRole('heading',{name:'Plan',exact:true}).waitFor();
  assert.equal(await app.getByRole('button',{name:/Approve plan|Close plan|New pay plan/}).count(),0);await shot('plan-page');
  // Hide amounts blurs figures
  await app.getByRole('button',{name:'Hide amounts'}).click();assert.equal(await app.locator('html').getAttribute('data-hide'),'true');
  // Everything survives a reload, and the KeepIt adapter captures one verifiable workspace
  await page.reload({waitUntil:'domcontentloaded'});
  const frame=()=>page.frames().find(f=>f.url().includes('/partners/fundit/app/'));
  await page.waitForFunction(()=>document.querySelector('iframe[title="FundIt money workspace"]')?.contentWindow?.FundItTest?.store?.state);
  const cap=await frame().evaluate(()=>window.keepItAppFiles.capture());
  const ws=JSON.parse(cap.payload);assert.equal(ws.schema,'fundit-workspace-v1');assert.equal(cap.empty,false);assert.equal(ws.accounts.length,10,'six made by hand plus four from the workbook');assert.equal(ws.settings.autoRates.USD.rate,'58.251296');
  assert.ok(ws.journals.every(j=>j.postings.reduce((a,p)=>a+p.d-p.c,0)===0),'every journal balances');
  const feed=await frame().evaluate(()=>JSON.parse(localStorage.getItem('fundit.calendar.v1')));
  assert.ok(feed.items.some(i=>i.title==='Rent'));assert.ok(feed.items.every(i=>!('amountMinor' in i)),'no amounts leave FundIt for the calendar');
  // Opening a KeepIt version over unsynced local edits is refused (the shell then keeps a recovery copy)
  await assert.rejects(frame().evaluate(p=>window.keepItAppFiles.open(p,'999'),cap.payload),/changed/);
  assert.equal(await page.locator('#connected-apps-list a',{hasText:'FundIt'}).count(),1,'FundIt is in the Apps menu');
  assert.deepEqual(errors,[],errors.join('\n'));
 }finally{await context.close();}
}
const engines=process.env.STABILITY_CHROMIUM_ONLY?[['chromium',chromium]]:[['chromium',chromium],['webkit',webkit]];
try{for(const [name,engine] of engines){const browser=await engine.launch({headless:true});try{await check(browser,name);console.log(`FUNDIT_FIRST_USE_PAYDAY_PLAN_STATEMENT_RELOAD_${name.toUpperCase()}_PASS`);}finally{await browser.close();}}}
finally{server.close();rmSync(temp,{recursive:true,force:true});}
