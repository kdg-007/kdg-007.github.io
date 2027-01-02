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

// Dates as FundIt sees them: the calendar day in Manila (the page runs in Asia/Manila), not the test machine's day.
// The page runs on a fixed clock (Dec 15, 2026, 10:00 in Manila): these checks name real dates, so they must
// not change meaning as the calendar moves on (they broke at New Year when "Jan 30, 2027" lost its year).
const CLOCK=new Date('2026-12-15T02:00:00Z');
const manilaToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(CLOCK);
const day=n=>{const t=new Date(manilaToday()+'T00:00:00Z');t.setUTCDate(t.getUTCDate()+n);return t.toISOString().slice(0,10);};
// FundIt editing made easy: a bill edited in one form (amount from the next payment, name and category at once), a loan's end
// by payments left, quarterly and set-date bills (quarterly set aside every payday), Pay from Home, and correcting an entry.
const sample=new URL('../fundit/tests/profile-sample.xlsx',import.meta.url).pathname;
async function check(browser,name){
 const context=await browser.newContext({viewport:{width:1180,height:860},ignoreHTTPSErrors:true,serviceWorkers:'block',timezoneId:'Asia/Manila',acceptDownloads:true});
 await context.clock.install({time:CLOCK});
 try{
  await context.route('https://api.frankfurter.dev/**',route=>route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'[]'}));
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  await page.goto(origin+'/partners/connected/?connected-app=fundit',{waitUntil:'domcontentloaded'});
  const app=page.frameLocator('iframe[title="FundIt money workspace"]'),sheet=app.locator('#sheet-form');
  const frame=()=>page.frames().find(f=>/\/partners\/fundit\/app\//.test(f.url()));
  const ws=()=>frame().evaluate(()=>window.FundItTest.store.state);
  const go=async h=>{await app.locator(`#nav a[href="#${h}"]`).click();};
  const reveal=async n=>{const el=sheet.locator(`[name="${n}"]`).first();if(!(await el.isVisible()))await el.evaluate(e=>{const d=e.closest('details');if(d)d.open=true;});return el;};
  const fill=async(n,v)=>(await reveal(n)).fill(v),pick=async(n,label)=>(await reveal(n)).selectOption({label}),save=()=>sheet.locator('[data-submit]').click(),saved=async()=>{await save();await app.locator('#sheet').waitFor({state:'hidden'});};
  const shot=async n=>{if(process.env.SHOTS)await page.screenshot({path:`/tmp/sk/edit-${n}.png`});};
  await app.getByRole('button',{name:'Start FundIt'}).click();await app.getByRole('heading',{name:'Welcome to FundIt'}).waitFor();
  await go('settings');await app.getByRole('button',{name:'Import a FundIt workbook…'}).click();
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),sheet.getByRole('button',{name:'Choose workbook…'}).click()]);await chooser.setFiles(sample);
  await sheet.locator('[data-preview] table').waitFor();await save();await app.locator('#toast',{hasText:/Imported/}).waitFor();
  const ob=async n=>(await ws()).obligations.find(o=>o.name===n);
  // 1. Edit straight from the Bills list: the amount changes from the next payment; name and category change at once
  await go('bills');await app.getByRole('button',{name:'Edit School fees'}).click();await app.getByRole('heading',{name:'Edit School fees'}).waitFor();
  assert.equal(await sheet.locator('[name="amount"]').inputValue(),'3000.00');
  assert.match(await sheet.textContent(),/with the [A-Z][a-z]{2} 30, 2027 payment/);
  await fill('amount','3500');await fill('name','School fees (new rate)');await shot('edit-bill');await saved();
  let s=await ws(),o=s.obligations.find(x=>x.name==='School fees (new rate)');
  assert.ok(o,'renamed');assert.equal(o.versions.at(-1).amountMinor,350000);
  // The upcoming payments are rebuilt just after the save; on a slow machine (seen in WebKit) that can finish a moment later.
  await frame().waitForFunction(id=>window.FundItTest.store.state.occurrences.some(x=>x.obligationId===id&&x.dueDate==='2027-01-30'),o.id,{timeout:10000});s=await ws();
  assert.equal(s.occurrences.find(x=>x.obligationId===o.id&&x.dueDate==='2027-01-30').amountMinor,350000,'the next payment uses the new amount');
  assert.equal(s.obligations.filter(x=>x.name.startsWith('School fees')).length,1,'edited, not a new bill');
  // Only the name changed: no new version
  await app.getByRole('button',{name:'Edit Power'}).click();await fill('name','Electricity');await saved();
  assert.equal((await ob('Electricity')).versions.length,1);
  // 2. A loan ends: payments left works out the last date; the bill page shows it
  await app.locator('.item a.main',{hasText:/^Loan/}).click();await app.getByRole('heading',{name:/^Loan/}).waitFor();
  await app.getByRole('button',{name:'Set end'}).click();await fill('n','3');await saved();
  assert.match(await app.locator('main').textContent(),/Ends[\s\S]*3 payments left/);
  const loan=await ob('Loan');assert.ok(loan.versions.every(v=>v.endDate));
  assert.equal((await ws()).occurrences.filter(x=>x.obligationId===loan.id&&x.dueDate>loan.versions[0].endDate).length,0);
  // ...or in the Edit form, with the payments-left helper
  await app.getByRole('button',{name:'Edit',exact:true}).click();assert.equal(await sheet.locator('[name="paymentsLeft"]').inputValue(),'3');
  await fill('paymentsLeft','5');assert.match(await sheet.locator('[data-end-note]').textContent(),/last payment/);await saved();
  assert.match(await app.locator('main').textContent(),/5 payments left/);
  // 3. Quarterly: set aside a little every payday by default (2 paydays a month × 3 months)
  await go('bills');await app.getByRole('button',{name:'Add a bill'}).first().click();
  await fill('name','Life plan');await fill('amount','9000');await pick('freq','Quarterly (every 3 months)');await fill('anchor',day(40));
  assert.equal(await (await reveal('fundMode')).inputValue(),'split');assert.equal(await sheet.locator('[name="fundParts"]').inputValue(),'6');
  await shot('quarterly');await saved();
  const lp=await ob('Life plan');assert.deepEqual(lp.versions[0].funding,{mode:'split',parts:6});assert.equal(lp.versions[0].schedule.freq,'quarterly');
  // On set dates
  await app.getByRole('button',{name:'Add a bill'}).first().click();await fill('name','Enrolment');await fill('amount','12000');await pick('freq','On set dates');
  await sheet.locator('input[name="dates"]').first().fill(day(20));await sheet.getByRole('button',{name:'Add a date'}).click();await sheet.locator('input[name="dates"]').nth(1).fill(day(120));
  await saved();
  const en=await ob('Enrolment');assert.deepEqual(en.versions[0].schedule.dates,[day(20),day(120)]);
  // Twice a month
  await app.getByRole('button',{name:'Add a bill'}).first().click();await fill('name','Pocket money');await fill('amount','1000');await pick('freq','Twice a month');
  await sheet.locator('[name="day1"]').selectOption('15');await sheet.locator('[name="day2"]').selectOption('last');await saved();
  assert.deepEqual((await ob('Pocket money')).versions[0].schedule.days,[15,'last']);
  // 4. Pay from Home: a bill due in 3 days has a Pay button in Due soon
  await app.getByRole('button',{name:'Add a bill'}).first().click();await fill('name','Water bill');await fill('amount','600');await fill('anchor',day(3));await saved();
  await go('home');await app.getByRole('button',{name:'Pay Water bill'}).click();await app.getByRole('heading',{name:'Pay Water bill'}).waitFor();await save();
  await app.locator('#toast',{hasText:'Payment recorded.'}).waitFor();await shot('home');
  // 5. Correct a wrong entry: Edit replaces it (the original is reversed on its own date)
  await frame().evaluate(()=>{location.hash='#add';});await app.getByRole('heading',{name:'Quick add'}).waitFor();
  await sheet.locator('[name="amount"]').fill('450');await sheet.locator('.qa-chip',{hasText:/^Food$/}).click();await save();await app.locator('#toast',{hasText:/Added ₱450/}).waitFor();
  await go('activity');const row=app.locator('.item',{hasText:'₱450.00'}).first();await row.getByRole('button',{name:/^Edit/}).click();
  await app.getByRole('heading',{name:'Edit entry'}).waitFor();assert.equal(await sheet.locator('[name="amount"]').inputValue(),'450.00');
  assert.equal(await sheet.locator('input[name="categoryId"]:checked').getAttribute('value'),'cat-food');
  await sheet.locator('[name="amount"]').fill('540');await save();await app.locator('#toast',{hasText:/Saved ₱540/}).waitFor();
  s=await ws();const food=s.journals.filter(j=>j.categoryId==='cat-food'&&j.type==='expense');
  assert.equal(food.length,2);assert.ok(food.find(j=>j.postings[0].d===45000).reversedBy,'original reversed');assert.ok(food.find(j=>j.postings[0].d===54000&&!j.reversedBy));
  const pay=s.journals.find(j=>j.memo==='Water bill');assert.ok(pay);
  assert.equal(await app.locator('.item',{hasText:'Water bill'}).getByRole('button',{name:/^Edit/}).count(),0,'a bill payment keeps Reverse only, so the bill stays right');
  // 6. Plan: pay periods from the sample's paydays; a quarterly bill is saved up across the pay periods before it is due
  await frame().evaluate(()=>{sessionStorage.setItem('fundit.month','2027-01');});await go('plan');await app.getByRole('heading',{name:'Plan',exact:true}).waitFor();await app.getByText('January 2027').waitFor(); // the sample's bills start in January 2027
  assert.ok(await app.locator('section.pp').count()>=1,'at least one pay period card');
  assert.match(await app.locator('.mp-sum').textContent(),/Pay₱[\d,]+\.\d\d−Covers₱[\d,]+\.\d\d=(Left this month|Short this month)/);
  await app.locator('details.mp-more').evaluate(d=>{d.open=true;});
  const foodRow=app.locator('.mp-flex',{has:app.locator('[data-budget="cat-food"]')});
  await foodRow.locator('input[data-budget]').fill('2500');await app.getByRole('button',{name:'Save spending money'}).click();
  await app.locator('#toast',{hasText:'Spending money saved'}).waitFor();
  s=await ws();const fb=s.obligations.find(o=>o.name==='Food budget');assert.deepEqual(fb.versions.at(-1).funding,{mode:'split',parts:26},'spread over the month');
  await app.locator('details.mp-more').evaluate(d=>{d.open=true;}).catch(()=>{});assert.equal(await app.locator('[data-budget="cat-food"]').inputValue(),'2500.00');
  assert.match(await app.locator('main').textContent(),/Spending money[\s\S]*Food/,'spending money shows in the pay period cards');
  // 7. Export data as readable JSON
  await go('settings');await app.getByRole('button',{name:'Export data (JSON)'}).click();
  const [dl]=await Promise.all([page.waitForEvent('download'),sheet.locator('[data-submit]').click()]);
  const exported=JSON.parse(readFileSync(await dl.path(),'utf8'));assert.equal(exported.schema,s.schema);assert.ok(exported.obligations.some(o=>o.name==='Food budget'));
  assert.deepEqual(errors,[],errors.join('\n'));
 }finally{await context.close();}
 console.log('FUNDIT_EDIT_BILLS_ENDS_SCHEDULES_PAY_AND_CORRECT_'+name+'_PASS');
}
try{
 for(const [engine,name] of [[chromium,'CHROMIUM'],...(process.env.KEEPIT_BROWSER_ENGINE==='chromium'||process.env.STABILITY_CHROMIUM_ONLY?[]:[[webkit,'WEBKIT']])]){
  const browser=await engine.launch({headless:true});
  try{await check(browser,name);}finally{await browser.close();}
 }
}finally{server.close();rmSync(temp,{recursive:true,force:true});}
