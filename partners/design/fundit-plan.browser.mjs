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
const manilaToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const day=n=>{const t=new Date(manilaToday()+'T00:00:00Z');t.setUTCDate(t.getUTCDate()+n);return t.toISOString().slice(0,10);};
// FundIt on an iPhone-sized screen: bottom tab bar with the + button, quick add (amount, one tap for category and account),
// The Plan page, at iPad and iPhone sizes: one card per pay period with pay, a grouped "Send to" line, bills and what is
// left; each everyday task from the redesign plan takes three taps or fewer. Made-up data only: one person paid twice a
// month, one helper who receives money for several items.
const sizes=[['IPAD',{width:1180,height:820},false],['IPHONE',{width:393,height:852},true]];
async function check(browser,name,[size,viewport,phone]){
 const context=await browser.newContext({viewport,hasTouch:phone,isMobile:phone&&name!=='WEBKIT'?true:undefined,ignoreHTTPSErrors:true,serviceWorkers:'block',timezoneId:'Asia/Manila'});
 try{
  await context.route('https://api.frankfurter.dev/**',route=>route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'[]'}));
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/partners/connected/?connected-app=fundit',{waitUntil:'domcontentloaded'});
  const app=page.frameLocator('iframe[title="FundIt money workspace"]'),sheet=app.locator('#sheet-form');
  const frame=()=>page.frames().find(f=>/\/partners\/fundit\/app\//.test(f.url()));
  const shot=async n=>{if(process.env.SHOTS)await page.screenshot({path:`/tmp/sk/plan-${size.toLowerCase()}-${n}.png`});};
  await app.getByRole('button',{name:'Start FundIt'}).click();await app.getByRole('heading',{name:'Welcome to FundIt'}).waitFor();
  // Set up: pay on the 15th and the last day; bills two days after the current period's payday
  await frame().evaluate(async today=>{
   const {store,F}=window.FundItTest,ws=structuredClone(store.state);
   const bank=F.addAccount(ws,{name:'Bank',type:'bank',openingMinor:5000000,openingDate:'2026-01-01'});
   F.addIncomeSource(ws,{name:'Salary',accountId:bank.id,expectedMinor:3000000,schedule:{freq:'semimonthly',anchor:'2026-01-01',days:[15,'last']}});
   const p=F.payPeriods(ws,today.slice(0,7)).concat(F.payPeriods(ws,F.monthKey(F.addMonthsClamped(today.slice(0,7)+'-01',-1,1)))).find(x=>x.start<=today&&today<=x.end);
   const due=F.addDays(p.start,2>F.daysBetween(p.start,p.end)?0:2),helper=F.addPerson(ws,{name:'Helper'});
   F.addObligation(ws,{name:'Market money',categoryId:'cat-food',recipientId:helper.id,amountMinor:400000,schedule:{freq:'monthly',anchor:due}});
   F.addObligation(ws,{name:'Allowance',recipientId:helper.id,amountMinor:300000,schedule:{freq:'monthly',anchor:due}});
   F.addObligation(ws,{name:'Internet',amountMinor:150000,schedule:{freq:'monthly',anchor:due}});
   F.addObligation(ws,{name:'Water',amountMinor:60000,schedule:{freq:'monthly',anchor:due}});
   sessionStorage.setItem('fundit.month',p.payday.slice(0,7));
   await store.replace(ws,'test setup');location.hash='#home';
  },manilaToday());
  await app.getByRole('heading',{name:'Today'}).waitFor();
  // Taps are counted from Home for each task; opening Plan is one of them
  let taps=0;const tap=async l=>{taps++;await l.click();};
  const openPlan=async()=>{await tap(phone?app.locator('#tabbar a[href="#plan"]'):app.locator('#nav a[href="#plan"]'));await app.getByRole('heading',{name:'Plan',exact:true}).waitFor();};
  const home=async()=>{await frame().evaluate(()=>{location.hash='#home';});await app.getByRole('heading',{name:'Today'}).waitFor();taps=0;};
  const now=()=>app.locator('section.pp.now');
  const task=async(label,max,fn)=>{await home();await fn();assert.ok(taps<=max,`${label}: ${taps} taps, at most ${max}`);console.log(`  ${size} ${label}: ${taps} taps`);};
  // 1. See what this pay must cover and what is left (and the month line)
  await task('see this pay',1,async()=>{await openPlan();await now().waitFor();
   assert.match(await now().textContent(),/Salary[\s\S]*₱30,000\.00[\s\S]*Send to Helper[\s\S]*₱7,000\.00[\s\S]*Internet[\s\S]*Water[\s\S]*Left from this pay\s*₱20,900\.00/);
   assert.match(await app.locator('.mp-sum').textContent(),/Pay₱[\d,]+\.\d\d−Covers₱[\d,]+\.\d\d=Left this month/);});
  // The whole page fits the screen width: nothing to scroll sideways
  assert.ok(await frame().evaluate(()=>document.scrollingElement.scrollWidth<=innerWidth+1),'no sideways scrolling');
  if(phone)for(const b of await now().getByRole('button').all()){const r=await b.boundingBox();assert.ok(r.height>=26&&r.width>=26,'buttons big enough to tap');}
  await shot('plan');
  // 2. Record that pay arrived
  await task('pay arrived',3,async()=>{await openPlan();await tap(now().getByRole('button',{name:'Mark received'}));await tap(sheet.locator('[data-submit]'));await app.locator('#toast',{hasText:'Income recorded'}).waitFor();});
  await now().locator('.chip',{hasText:'received'}).waitFor();
  // 3. Send the helper the money for everything in their line, in one go
  await task('send to a person',3,async()=>{await openPlan();await tap(now().getByRole('button',{name:'Mark sent'}));
   {const t=await sheet.textContent();assert.match(t,/Market money/);assert.match(t,/Allowance/);assert.match(t,/Total ₱7,000\.00/);}await tap(sheet.locator('[data-submit]'));await app.locator('#toast',{hasText:'Marked as sent'}).waitFor();});
  await now().locator('.pp-person .chip',{hasText:'sent'}).waitFor();
  // 4. Pay a bill
  await task('pay a bill',3,async()=>{await openPlan();await tap(now().getByRole('button',{name:'Pay Internet'}));await tap(sheet.locator('[data-submit]'));await app.locator('#toast',{hasText:'Payment recorded'}).waitFor();});
  await now().locator('.mp-row',{hasText:'Internet'}).locator('.chip',{hasText:'paid'}).waitFor();
  // 5. Push a bill to the next pay period
  await task('move to next period',3,async()=>{await openPlan();await tap(now().getByRole('button',{name:'More for Water'}));await tap(sheet.getByRole('button',{name:'Move to the next pay period'}));await app.locator('#toast',{hasText:'Moved'}).waitFor();});
  assert.doesNotMatch(await now().textContent(),/Water/,'gone from this period');
  await app.locator('.mp-row',{hasText:'moved here'}).filter({hasText:'Water'}).waitFor().catch(async()=>{ // the next period may be next month
   await frame().evaluate(()=>{const m=sessionStorage.getItem('fundit.month');const [y,mo]=m.split('-').map(Number);sessionStorage.setItem('fundit.month',mo===12?`${y+1}-01`:`${y}-${String(mo+1).padStart(2,'0')}`);location.hash='#bills';});
   await openPlan();await app.locator('.mp-row',{hasText:'moved here'}).filter({hasText:'Water'}).waitFor();});
  // 6. The record: opening balance, pay received, two sent items and one bill paid, every entry balanced
  const ws=await frame().evaluate(()=>{const w=window.FundItTest.store.state;return {n:w.journals.length,ok:w.journals.every(j=>j.postings.reduce((a,p)=>a+p.d-p.c,0)===0)};});
  assert.equal(ws.n,5);assert.ok(ws.ok,'every entry balances');
  await shot('after');
  assert.deepEqual(errors,[],errors.join('\n'));
 }finally{await context.close();}
 console.log(`FUNDIT_PLAN_${size}_${name}_PASS`);
}
try{
 for(const [engine,name] of [[chromium,'CHROMIUM'],...(process.env.KEEPIT_BROWSER_ENGINE==='chromium'||process.env.STABILITY_CHROMIUM_ONLY?[]:[[webkit,'WEBKIT']])]){
  const browser=await engine.launch({headless:true});
  try{for(const s of sizes)await check(browser,name,s);}finally{await browser.close();}
 }
}finally{server.close();rmSync(temp,{recursive:true,force:true});}
