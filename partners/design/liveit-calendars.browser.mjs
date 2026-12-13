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
const image={name:"proof.png",mimeType:"image/png",buffer:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a8SsAAAAASUVORK5CYII=","base64")};
const paths=['/thinkit/','/partners/connected/?connected-app=thinkit'];


// Outside calendars are simulated: Microsoft Graph and Google Calendar answers come from this test, and the
// sign-in step is replaced by a test key (only on 127.0.0.1). Everything else is the real LiveIt.
const pad=n=>String(n).padStart(2,'0'),day=(d,n=0)=>{const t=new Date(d.getFullYear(),d.getMonth(),d.getDate()+n);return `${t.getFullYear()}-${pad(t.getMonth()+1)}-${pad(t.getDate())}`;};
async function check(browser,name){
 const context=await browser.newContext({viewport:{width:1180,height:820},ignoreHTTPSErrors:true,serviceWorkers:'block',timezoneId:'Asia/Manila',acceptDownloads:true});
 const writes=[];let outlookTitle='Outlook standup',outlookGone=false;
 try{
  await context.addInitScript(d=>{window.__liveitCalendarTest={token:acct=>'test-'+acct,connect(){}};if(!localStorage.getItem('fundit.calendar.v1'))localStorage.setItem('fundit.calendar.v1',JSON.stringify({items:[{id:'b1',date:d,title:'Water bill',state:'open'}]}));},day(new Date(),4));
  await context.route('**/*',async route=>{const req=route.request(),u=new URL(req.url());
   const json=(v,status=200)=>route.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*'},body:v===null?'':JSON.stringify(v)});
   if(req.method()==='OPTIONS'&&/graph\.microsoft|googleapis/.test(u.host))return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}});
   if(u.host==='graph.microsoft.com'){
    if(req.method()!=='GET'){writes.push([req.method(),u.pathname,req.postData()&&JSON.parse(req.postData())]);if(req.method()==='PATCH')outlookTitle=JSON.parse(req.postData()).subject;if(req.method()==='DELETE')outlookGone=true;return json(req.method()==='DELETE'?null:{id:'new'},req.method()==='DELETE'?204:200);}
    if(u.pathname.endsWith('/me/calendars'))return json({value:[{id:'c1',name:'Calendar',hexColor:'#2563eb',canEdit:true,isDefaultCalendar:true},{id:'c2',name:'Holidays',canEdit:false}]});
    const t=new Date();if(u.pathname.includes('/c2/'))return json({value:[{id:'h1',subject:'Bonifacio Day',isAllDay:true,start:{dateTime:day(t,2)+'T00:00:00.0000000'},end:{dateTime:day(t,3)+'T00:00:00.0000000'}}]});
    return json({value:outlookGone?[]:[{id:'o1',subject:outlookTitle,isAllDay:false,start:{dateTime:day(t)+'T09:00:00.0000000'},end:{dateTime:day(t)+'T09:30:00.0000000'},webLink:'https://outlook.live.com/calendar/item/o1',location:{displayName:'Teams'}}]});
   }
   if(u.host==='www.googleapis.com'){
    if(req.method()!=='GET'){writes.push([req.method(),u.pathname,req.postData()&&JSON.parse(req.postData())]);return json({id:'g-new'});}
    if(u.pathname.endsWith('/calendarList'))return json({items:[{id:'primary',summary:'me@gmail.com',accessRole:'owner',backgroundColor:'#d1432b',primary:true}]});
    const t=new Date();return json({items:[{id:'g1',summary:'Dinner with family',start:{dateTime:day(t,1)+'T19:00:00+08:00'},end:{dateTime:day(t,1)+'T21:00:00+08:00'},htmlLink:'https://calendar.google.com/event?eid=g1'}]});
   }
   return u.origin===origin?route.continue():route.abort();});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  await page.goto(origin+'/partners/connected/?connected-app=liveit',{waitUntil:'domcontentloaded'});
  const live=page.frameLocator('iframe[title="LiveIt journal workspace"]');
  await page.waitForFunction(()=>document.querySelector('iframe[title="LiveIt journal workspace"]')?.contentWindow?.LiveItCalendarAccounts);
  const frame=page.frames().find(f=>f.url().includes('/connected-w18e-c15396/'));
  await live.locator('[data-action="scope"][data-scope="personal"]').first().click();
  await live.locator('[data-action="nav"][data-view="calendar"]:visible').first().click();
  // Connect Outlook and Google from the Calendars screen.

  await live.getByRole('button',{name:'Calendars…'}).click();const dlg=live.locator('#calendarAccounts');await dlg.waitFor();
  await dlg.locator('[data-ca-acct=outlook] [data-ca=connect]').click();
  await dlg.locator('[data-ca-google-id]').fill('123-abc.apps.googleusercontent.com');await dlg.locator('[data-ca-acct=google] [data-ca=connect]').click();
  await frame.evaluate(()=>window.LiveItCalendarAccounts.refresh());
  await dlg.locator('[data-ca-acct=outlook] .ca-status').filter({hasText:/events/}).waitFor();
  assert.match(await dlg.locator('[data-ca-acct=outlook]').textContent(),/Holidays.*view only/s,'calendars listed, read-only ones marked');
  await dlg.locator('[data-ca=close]').click();
  // Their events appear in LiveIt's calendar, in each account's colour.
  const today=day(new Date());
  await live.locator(`.calendar-cell[data-date="${today}"] .calendar-mark.external`,{hasText:'Outlook standup'}).waitFor();
  await live.locator(`.calendar-cell[data-date="${day(new Date(),1)}"] .calendar-mark.external`,{hasText:'Dinner with family'}).waitFor();
  await live.locator(`.calendar-cell[data-date="${day(new Date(),2)}"] .calendar-mark.external`,{hasText:'Bonifacio Day'}).waitFor();
  // FundIt bills appear by name only (no amounts) in Personal.
  await live.locator(`.calendar-cell[data-date="${day(new Date(),4)}"] .calendar-mark.external`,{hasText:'Water bill'}).waitFor();
  await live.locator(`.calendar-cell[data-date="${today}"]`).click();
  const card=live.locator('.feed-card.external',{hasText:'Outlook standup'});await card.waitFor();
  assert.match(await card.textContent(),/Outlook · Calendar.*09:00/s);
  // Edit it: the change goes to Outlook (nothing is copied into LiveIt's own records).
  const before=await frame.evaluate(()=>window.LiveItDemo.state().records.length);
  await card.getByRole('button',{name:'Outlook standup'}).click();const det=live.locator('#externalEvent');await det.waitFor();
  assert.match(await det.textContent(),/Teams/);await det.locator('[data-ca=edit]').click();
  await det.locator('[data-f=title]').fill('Outlook standup (moved)');await det.locator('[data-f=time]').fill('10:00');await det.locator('[data-f=endTime]').fill('10:30');await det.locator('[data-ca=save]').click();
  await live.locator('.feed-card.external',{hasText:'Outlook standup (moved)'}).waitFor();
  const patch=writes.find(w=>w[0]==='PATCH');assert.equal(patch[1],'/v1.0/me/events/o1');assert.equal(patch[2].subject,'Outlook standup (moved)');assert.equal(patch[2].start.dateTime,today+'T10:00:00');assert.equal(patch[2].start.timeZone,'Asia/Manila');
  assert.equal(await frame.evaluate(()=>window.LiveItDemo.state().records.length),before,'outside events are not stored as LiveIt records');
  // Delete asks first, then removes it from Outlook.
  await live.locator('.feed-card.external',{hasText:'Outlook standup (moved)'}).getByRole('button').first().click();await det.locator('[data-ca=delete]').click();
  await live.locator('.feed-card.external',{hasText:'Outlook standup'}).waitFor({state:'detached'});assert.ok(writes.some(w=>w[0]==='DELETE'&&w[1]==='/v1.0/me/events/o1'));
  // Add an event to Google from the Calendars screen.
  await live.getByRole('button',{name:'Calendars…'}).click();await dlg.locator('[data-f=target]').selectOption({label:'Google · me@gmail.com'});
  await dlg.locator('[data-f=title]').fill('Dentist');await dlg.locator('[data-f=day]').fill(day(new Date(),3));await dlg.locator('[data-f=endDay]').fill(day(new Date(),3));await dlg.locator('[data-f=time]').fill('15:00');await dlg.locator('[data-f=endTime]').fill('16:00');
  await dlg.locator('[data-ca=create]').click();for(let i=0;i<30&&!writes.some(w=>w[0]==='POST'&&w[1].includes('googleapis')||w[0]==='POST'&&w[1].includes('/calendars/primary'));i++)await page.waitForTimeout(100);
  const post=writes.find(w=>w[0]==='POST'&&w[1].includes('/calendars/primary/events'));assert.ok(post,'created in Google');assert.equal(post[2].summary,'Dentist');assert.equal(post[2].start.dateTime,day(new Date(),3)+'T15:00:00');
  // Hide a calendar; show an account in Work instead.
  await dlg.locator('[data-ca-cal=outlook][value=c2]').uncheck();await frame.evaluate(()=>window.LiveItCalendarAccounts.refresh());
  assert.equal(await frame.evaluate(d=>window.LiveItCalendarAccounts.listForDay(d,'personal').length,day(new Date(),2)),0,'hidden calendar not shown');
  await dlg.locator('[data-ca-ws=google]').selectOption('work');
  assert.equal(await frame.evaluate(d=>window.LiveItCalendarAccounts.listForDay(d,'personal').length,day(new Date(),1)),0);assert.equal(await frame.evaluate(d=>window.LiveItCalendarAccounts.listForDay(d,'work').length,day(new Date(),1)),1);
  // iCloud and anything else: import a calendar file, then export LiveIt events.
  const ics=['BEGIN:VCALENDAR','VERSION:2.0','BEGIN:VEVENT','UID:i1','DTSTART;VALUE=DATE:'+day(new Date(),5).replace(/-/g,''),'DTEND;VALUE=DATE:'+day(new Date(),6).replace(/-/g,''),'SUMMARY:iCloud family day','END:VEVENT',
   'BEGIN:VEVENT','UID:i2','DTSTART;TZID=Asia/Manila:'+day(new Date(),6).replace(/-/g,'')+'T140000','DTEND;TZID=Asia/Manila:'+day(new Date(),6).replace(/-/g,'')+'T153000','SUMMARY:Parent-teacher meeting','END:VEVENT','END:VCALENDAR'].join('\r\n');
  await dlg.locator('[data-ca-import]').setInputFiles({name:'icloud.ics',mimeType:'text/calendar',buffer:Buffer.from(ics)});
  await page.waitForFunction(()=>document.querySelector('iframe[title="LiveIt journal workspace"]').contentWindow.LiveItDemo.state().records.filter(r=>r.categories?.includes('Imported')).length===2);
  const imported=await frame.evaluate(()=>window.LiveItDemo.state().records.filter(r=>r.categories?.includes('Imported')).map(r=>[r.body,r.allDay,r.time,r.endTime,r.workspace]).sort());
  assert.deepEqual(imported,[['Parent-teacher meeting',false,'14:00','15:30','personal'],['iCloud family day',true,'12:00','','personal']]);
  await dlg.locator('[data-ca-import]').setInputFiles({name:'icloud.ics',mimeType:'text/calendar',buffer:Buffer.from(ics)});await page.waitForTimeout(400);
  assert.equal(await frame.evaluate(()=>window.LiveItDemo.state().records.filter(r=>r.categories?.includes('Imported')).length),2,'importing again adds no duplicates');
  const [dl]=await Promise.all([page.waitForEvent('download'),dlg.locator('[data-ca=export][data-ws=personal]').click()]);
  const out=readFileSync(await dl.path(),'utf8');assert.match(out,/SUMMARY:Parent-teacher meeting/);assert.match(out,/DTSTART;TZID=Asia\/Manila:\d{8}T140000/);
  // Reopening keeps the connections and shows the last events straight away.
  await page.reload({waitUntil:'domcontentloaded'});await page.waitForFunction(()=>document.querySelector('iframe[title="LiveIt journal workspace"]')?.contentWindow?.LiveItCalendarAccounts);
  const f2=page.frames().find(f=>f.url().includes('/connected-w18e-c15396/'));assert.deepEqual(await f2.evaluate(()=>window.LiveItCalendarAccounts.accounts()),['outlook','google']);
  assert.deepEqual(errors,[],errors.join('\n'));
 }finally{await context.close();}
}
const engines=process.env.STABILITY_CHROMIUM_ONLY?[['chromium',chromium]]:[['chromium',chromium],['webkit',webkit]];
try{for(const [name,engine] of engines){const browser=await engine.launch({headless:true});try{await check(browser,name);console.log(`LIVEIT_CALENDAR_ACCOUNTS_OUTLOOK_GOOGLE_ICS_${name.toUpperCase()}_PASS`);}finally{await browser.close();}}}
finally{server.close();rmSync(temp,{recursive:true,force:true});}
