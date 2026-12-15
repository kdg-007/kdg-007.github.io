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
// FundIt start over, then import: a workbook fills an empty FundIt, Start over empties it (here and for KeepIt),
// importing again works, and the earlier version can be restored. Synthetic sample by default;
// IMPORT_WORKBOOK=<path> also imports that workbook and prints what it produced (nothing asserted about its contents).
const sample=new URL('../fundit/tests/profile-sample.xlsx',import.meta.url).pathname, extra=process.env.IMPORT_WORKBOOK;
async function check(browser,name){
 const phone=!!process.env.PHONE;
 const context=await browser.newContext({viewport:phone?{width:393,height:852}:{width:1180,height:860},...(phone?{isMobile:true,hasTouch:true,deviceScaleFactor:2}:{}),ignoreHTTPSErrors:true,serviceWorkers:'block',timezoneId:'Asia/Manila',acceptDownloads:true,colorScheme:process.env.DARK?'dark':'light'});
 try{
  await context.route('https://api.frankfurter.dev/**',route=>route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:'[]'}));
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  await page.goto(origin+'/partners/connected/?connected-app=fundit',{waitUntil:'domcontentloaded'});
  const app=page.frameLocator('iframe[title="FundIt money workspace"]'),frame=page.frame({url:/\/partners\/fundit\/app\//});
  const sheet=app.locator('#sheet-form'),shot=async n=>{if(process.env.SHOTS)await page.screenshot({path:`/tmp/sk/startover-${n}.png`});};
  const nav=async(h,heading)=>{const link=app.locator(`#nav a[href="#${h}"]`);if(await link.isVisible())await link.click();else await page.frames().find(f=>/\/partners\/fundit\/app\//.test(f.url())).evaluate(x=>{location.hash=x;},'#'+h);if(heading)await app.getByRole('heading',{name:heading,exact:true}).waitFor();else await page.waitForTimeout(400);};
  const ws=()=>page.frames().find(f=>/\/partners\/fundit\/app\//.test(f.url())).evaluate(()=>{const w=window.FundItTest.store.state;return w&&{id:w.id,revision:w.revision,accounts:w.accounts.length,people:w.people.length,obligations:w.obligations.length,incomes:w.incomeSources.length,journals:w.journals.length,cycles:w.cycles.length,currency:w.settings.currency};});
  const importFile=async path=>{
   await nav('settings','Settings');await app.getByRole('button',{name:'Import a FundIt workbook…'}).click();
   const [chooser]=await Promise.all([page.waitForEvent('filechooser'),sheet.getByRole('button',{name:'Choose workbook…'}).click()]);
   await chooser.setFiles(path);
   await sheet.locator('[data-preview] table, [data-preview] .notice.bad').first().waitFor();
   const table=(await sheet.locator('[data-preview] table').count())?(await sheet.locator('[data-preview] table').textContent()).replace(/\s+/g,' '):'';
   const problems=await sheet.locator('[data-preview] .notice.bad').allTextContents();
   await sheet.locator('[data-submit]').click();
   await app.locator('#toast',{hasText:/Imported \d+ item/}).waitFor();
   return {table,problems};
  };
  await app.getByRole('button',{name:'Start FundIt'}).click();await app.getByRole('heading',{name:'Welcome to FundIt'}).waitFor();
  // 1. Import into a new FundIt
  const first=await importFile(sample);
  assert.deepEqual(first.problems,[]);
  const a=await ws();
  assert.deepEqual([a.accounts,a.people,a.obligations,a.incomes],[4,2,12,2],'4 accounts, 2 people, 11 bills + 1 budget, 2 incomes');
  await page.frames().find(f=>/\/partners\/fundit\/app\//.test(f.url())).evaluate(()=>sessionStorage.setItem('fundit.month','2027-01')); // the sample's pay starts in January 2027
  await nav('plan','Plan');await app.getByRole('button',{name:'Mark received'}).first().click();await sheet.locator('[data-submit]').click();
  await sheet.waitFor({state:'hidden'});assert.equal((await ws()).journals,a.journals+1,'pay recorded before starting over');
  // 2. Start over: needs the typed words; offers a backup; keeps settings and identity
  await nav('settings','Settings');await app.getByRole('button',{name:'Start over…'}).click();
  assert.match(await sheet.textContent(),/This removes 4 accounts, 12 bills and spending amounts and \d+ entries/);
  assert.ok(await sheet.getByRole('button',{name:'Download a locked backup first'}).isVisible());
  await sheet.locator('[name="confirm"]').fill('yes');await sheet.locator('[data-submit]').click();
  await sheet.locator('[data-error]',{hasText:'Type START OVER to confirm.'}).waitFor();
  await shot('confirm');
  await sheet.locator('[name="confirm"]').fill('start over');await sheet.locator('[data-submit]').click();
  await app.locator('#toast',{hasText:'Started over'}).waitFor();
  await app.getByRole('heading',{name:'Welcome to FundIt'}).waitFor();
  const b=await ws();
  assert.deepEqual([b.accounts,b.people,b.obligations,b.incomes,b.journals,b.cycles],[0,0,0,0,0,0],'everything cleared');
  assert.equal(b.id,a.id,'same workspace, so KeepIt saves the empty one over the old copy');
  assert.ok(b.revision>a.revision,'a newer version');assert.equal(b.currency,'PHP','settings stay');
  // 3. Import again into the emptied FundIt
  const again=await importFile(sample);
  assert.match(again.table,/Bills11010/,'all bills are new again, none "already in FundIt"');
  const c=await ws();assert.deepEqual([c.accounts,c.people,c.obligations,c.incomes],[4,2,12,2]);
  await nav('bills');await app.locator('.item a.main',{hasText:'Market money'}).waitFor();await shot('reimported');
  // 4. The data from before starting over can be brought back
  await nav('settings','Settings');await app.getByRole('button',{name:'Earlier versions'}).click();
  await sheet.getByRole('heading',{name:'Earlier versions on this device'}).waitFor();await sheet.locator('.item',{hasText:'start over'}).first().waitFor();
  const items=sheet.locator('.item'),n=await items.count();let at=-1;
  for(let i=0;i<n;i++)if((await items.nth(i).textContent()).includes('start over')){at=i;break;}
  assert.ok(at>=0&&at+1<n,'the start-over save and the one before it are listed');
  await items.nth(at+1).getByRole('button',{name:'Restore'}).click();
  await page.waitForTimeout(500);
  const d=await ws();assert.deepEqual([d.obligations,d.journals],[12,a.journals+1],'the data from just before starting over, with its entries');assert.ok(d.revision>c.revision,'restored as the newest version');
  await app.locator('#sheet').getByRole('button',{name:'Close'}).click().catch(()=>{});
  // 5. Optional: the owner's own workbook into an emptied FundIt (results printed, not asserted)
  if(extra){
   await nav('settings','Settings');await app.getByRole('button',{name:'Start over…'}).click();await sheet.locator('[name="confirm"]').fill('START OVER');await sheet.locator('[data-submit]').click();
   await app.locator('#toast',{hasText:'Started over'}).waitFor();
   const r=await importFile(extra);
   console.log('WORKBOOK preview:',r.table,'problems:',r.problems.join(' | ')||'none');
   console.log('WORKBOOK imported:',JSON.stringify(await ws()));
   if(process.env.PLAN_SHOT){await page.frames().find(f=>/\/partners\/fundit\/app\//.test(f.url())).evaluate(m=>sessionStorage.setItem('fundit.month',m),process.env.PLAN_MONTH||'2026-12');await nav('plan','Plan');await page.setViewportSize({width:+(process.env.VW||1180),height:3200});await page.waitForTimeout(500);await page.screenshot({path:'/tmp/sk/plan-page.png'});await page.setViewportSize(phone?{width:393,height:852}:{width:1180,height:860});console.log('WORKBOOK plan:',(await app.locator('main').textContent()).replace(/\s+/g,' ').slice(0,900));}
   if(process.env.SET_BUDGETS){ // private replay: "Category=amount;…" typed as spending money on the Plan
    await nav('plan','Plan');
    await app.locator('details.mp-more').evaluate(d=>{d.open=true;}).catch(()=>{});
    for(const pair of process.env.SET_BUDGETS.split(';').filter(Boolean)){const [n,a]=pair.split('=');const row=app.locator('.mp-flex',{has:app.locator('.n strong',{hasText:new RegExp('(^|› )'+n+'$')})});await row.locator('input[data-budget]').fill(a);}
    if(process.env.SET_BUDGETS.length>1)await app.getByRole('button',{name:'Save spending money'}).click();await page.waitForTimeout(600);
    await app.locator('details.mp-more').evaluate(d=>{d.open=false;}).catch(()=>{});
    if(process.env.SHOTS){await page.setViewportSize({width:+(process.env.VW||1180),height:2600});await page.waitForTimeout(300);await page.screenshot({path:'/tmp/sk/startover-workbook-budgets.png'});await page.setViewportSize({width:+(process.env.VW||1180),height:+(process.env.VH||860)});}
    console.log('WORKBOOK monthly plan:',(await app.locator('main').textContent()).replace(/\s+/g,' ').slice(0,1500));
   }
   await nav('home');if(process.env.SHOTS){await page.setViewportSize({width:+(process.env.VW||1180),height:+(process.env.VH||2400)});await page.waitForTimeout(500);await page.screenshot({path:'/tmp/sk/startover-workbook-home.png'});await page.setViewportSize(phone?{width:393,height:852}:{width:1180,height:860});}
   if(phone){await page.screenshot({path:'/tmp/sk/phone-home.png'});await app.locator('main, #view').first().evaluate(()=>0);
    await app.getByRole('button',{name:'Quick add'}).click();await sheet.waitFor();await page.waitForTimeout(400);await page.screenshot({path:'/tmp/sk/phone-expense.png'});
    await sheet.locator('[name="amount"]').fill('250');await sheet.locator('.qa-chip',{hasText:'Food'}).first().click();await page.screenshot({path:'/tmp/sk/phone-expense2.png'});
    await sheet.locator('[data-submit]').click();await app.locator('#toast',{hasText:'Added ₱250.00 · Food'}).waitFor();await page.screenshot({path:'/tmp/sk/phone-after.png'});
    await app.getByRole('button',{name:'More'}).click();await page.waitForTimeout(300);await page.screenshot({path:'/tmp/sk/phone-more.png'});await sheet.getByRole('link',{name:'Settings'}).click();await page.waitForTimeout(300);}
   await nav('bills');await shot('workbook-bills');
   await nav('budgets');await shot('workbook-reports');
   await nav('plan','Plan');await page.waitForTimeout(500);
   console.log('WORKBOOK first plan:',(await app.locator('main').textContent()).replace(/\s+/g,' ').slice(0,1400));
   await shot('workbook-plan');
  }
  assert.deepEqual(errors,[]);
 }finally{await context.close();}
 console.log('FUNDIT_START_OVER_AND_IMPORT_'+name+'_PASS');
}
try{
 for(const [engine,name] of [[chromium,'CHROMIUM'],...(process.env.KEEPIT_BROWSER_ENGINE==='chromium'||process.env.STABILITY_CHROMIUM_ONLY?[]:[[webkit,'WEBKIT']])]){
  const browser=await engine.launch({headless:true});
  try{await check(browser,name);}finally{await browser.close();}
 }
}finally{server.close();rmSync(temp,{recursive:true,force:true});}
