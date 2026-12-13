// Connected first-party navigation, intentionally separate from KeepIt's note writer.
// App switching is user-initiated and opens another tab to protect unfinished drafts.
(() => {
 'use strict';
 const modes=Object.freeze([
  {id:'liveit',label:'LiveIt',help:'Today, tasks and journal'},
  {id:'keepit',label:'KeepIt',help:'Notes, files and photos'},
  {id:'thinkit',label:'ThinkIt',help:'Mind maps and diagrams'},
  {id:'travelit',label:'TravelIt',help:'Trips and activities'},
  {id:'fundit',label:'FundIt',help:'Money, bills and pay plans'}
 ]);
 // No app selector means the LiveIt dashboard, never a KeepIt library landing page.
 // KeepIt itself remains available only through the explicit app launcher.
 const selected=new URLSearchParams(location.search).getAll('connected-app');
 if(selected.length!==1 || !modes.some(mode=>mode.id===selected[0])){
  location.replace('/partners/connected/?connected-app=liveit');
  return;
 }
 const current=selected[0];
 // Small line icons drawn in the page, so they look the same on every device.
 const icon=(d,label='')=>'<svg class="suite-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+d+'</svg>'+(label?'<span class="suite-label">'+label+'</span>':'');
 const ICON={apps:'<rect x="4" y="4" width="6" height="6" rx="1.5"/><rect x="14" y="4" width="6" height="6" rx="1.5"/><rect x="4" y="14" width="6" height="6" rx="1.5"/><rect x="14" y="14" width="6" height="6" rx="1.5"/>',cloud:'<path d="M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.2 9.4 4.3 4.3 0 0 0 7 18z"/>'};
 document.documentElement.dataset.connectedApp=current;
 const nav=document.createElement('nav');
 nav.id='connected-apps-nav';nav.setAttribute('aria-label','Connected applications');
 const opener=document.createElement('button');
 opener.type='button';opener.id='connected-apps-toggle';opener.innerHTML=icon(ICON.apps,'Apps');opener.setAttribute('aria-label','Apps');
 opener.setAttribute('aria-expanded','false');opener.setAttribute('aria-controls','connected-apps-list');
 opener.setAttribute('title','Open another app without closing LiveIt');
 const list=document.createElement('div');list.id='connected-apps-list';list.hidden=true;
 for(const mode of modes){
  const link=document.createElement('a');
  const target=new URL('/partners/connected/',location.origin);
  target.searchParams.set('connected-app',mode.id);
  link.href=target.pathname+target.search;
  link.target='_blank';link.rel='noopener noreferrer';
  link.textContent=mode.label;
  link.title='Open '+mode.label+' in a new tab; existing drafts stay open';
  link.setAttribute('aria-current',mode.id===current?'page':'false');
  const small=document.createElement('small');small.textContent=mode.help;
  link.append(small);list.append(link);
 }
 // Note tools live in the shared Apps menu, not on top of the LiveIt canvas.
 if(current!=='keepit'&&current!=='fundit'){
  const toolsButton=document.createElement('button');
  toolsButton.id='connected-note-tools-toggle';
  toolsButton.type='button';
  toolsButton.textContent='Notes & integration';
  toolsButton.setAttribute('aria-controls','connected-note-tools');
  toolsButton.setAttribute('aria-expanded','false');
  toolsButton.title='Open KeepIt native note tools for this application';
  toolsButton.addEventListener('click',()=>{
   const drawer=document.getElementById('connected-note-tools');
   if(!drawer)return;
   drawer.open=!drawer.open;
   toolsButton.setAttribute('aria-expanded',String(drawer.open));
   list.hidden=true;
   opener.setAttribute('aria-expanded','false');
  });
  list.append(toolsButton);
 }
 const connection=document.createElement('button');
 connection.type='button';connection.id='connected-cloud-status';
 connection.setAttribute('aria-live','polite');
 connection.addEventListener('click',()=>document.getElementById('connect-onedrive')?.click());
 const updateConnection=detail=>{
  if(!detail?.message)return;
  connection.hidden=false;
  const labels={local:'Connect KeepIt',connected:'KeepIt connected',connecting:'Connecting…',waiting:'Sync waiting',signin:'Reconnect KeepIt','choose-folder':'Choose KeepIt folder',error:'Connection needs attention'};
  const short={local:'Connect',connected:'Synced',connecting:'Connecting…',waiting:'Waiting',signin:'Sign in','choose-folder':'Choose folder',error:'Sync issue'};
  connection.innerHTML=icon(ICON.cloud,short[detail.phase]||'Sync')+'<i class="suite-dot" aria-hidden="true"></i>';
  connection.setAttribute('aria-label',(labels[detail.phase]||'KeepIt connection')+' · '+detail.message);
  connection.dataset.phase=detail.phase;
  connection.title=detail.message+' · Open connection details';
 };
 window.addEventListener('keepit-connection-state',event=>updateConnection(event.detail));
 updateConnection(window.keepItConnectionState||{phase:'local',message:'Work stays on this device. Connect your KeepIt library to sync across devices.'});
 const cloudButton=document.createElement('button');cloudButton.type='button';cloudButton.textContent='OneDrive connection';cloudButton.id='connected-onedrive-toggle';cloudButton.addEventListener('click',()=>{list.hidden=true;opener.setAttribute('aria-expanded','false');document.getElementById('connect-onedrive')?.click();});list.append(cloudButton);
 function mountShellBar(host){
  document.title=current==='liveit'?'LiveIt — Today':modes.find(mode=>mode.id===current).label+' — LiveIt';
  const bar=document.createElement('div');
  bar.className='connected-shell-bar';
  bar.setAttribute('role','navigation');
  bar.setAttribute('aria-label','Application workspace');
  const home=document.createElement('a');
  home.className='connected-shell-home';
  home.href='/partners/connected/?connected-app=liveit';
  home.target='_blank';home.rel='noopener noreferrer';
  home.textContent='LiveIt';
  home.title='Open LiveIt home, leaving current drafts intact';
  if(current==='liveit')home.setAttribute('aria-current','page');
  const app=document.createElement('strong');
  app.className='connected-shell-current';
  app.textContent=current==='liveit'?'Today':modes.find(mode=>mode.id===current).label;
  bar.append(home,app,connection,nav);
  host.prepend(bar);
  host.dataset.connectedUi='ready';
  const finishOpening=()=>{
   delete document.documentElement.dataset.connectedStarting;
   window.dispatchEvent(new Event('connected-workspace-ready'));
  };
  const frame=host.querySelector('iframe');
  const reserve=()=>{
   const width=Math.ceil(bar.getBoundingClientRect().width)+24;
   host.style.setProperty('--connected-controls-width',width+'px');
   try{frame?.contentDocument?.documentElement.style.setProperty('--connected-controls-width',width+'px');}catch{}
  };
  new ResizeObserver(reserve).observe(bar);window.addEventListener('resize',reserve);
  if(frame)frame.addEventListener('load',reserve);
  reserve();
  if(frame){
   frame.addEventListener('load',finishOpening,{once:true});
   if(frame.contentDocument?.readyState==='complete'&&frame.contentDocument.URL!=='about:blank')finishOpening();
  }else finishOpening();
 }
 function presentConnectedWorkspace(){
  if(current==='keepit'){
   const library=document.querySelector('.library-main');
   if(!library)return false;
   mountShellBar(library);
   return true;
  }
  const host=current==='thinkit'
    ?document.getElementById('thinkit-host-panel')
    :document.querySelector('section[aria-label="'+({liveit:'LiveIt',fundit:'FundIt'}[current]||'TravelIt')+' connected workspace"]');
  const header=host?.querySelector(':scope > header');
  if(!header)return false;
  // FundIt has no KeepIt note tools: just the shared bar.
  if(current==='fundit'){header.remove();mountShellBar(host);return true;}
  const oldReturn=[...header.querySelectorAll('button')].find(button=>button.textContent.trim()==='Return to KeepIt');
  oldReturn?.remove();
  const drawer=document.createElement('details');
  drawer.id='connected-note-tools';
  drawer.className='connected-note-tools';
  const summary=document.createElement('summary');
  summary.textContent='KeepIt notes';
  summary.setAttribute('aria-label','Close KeepIt note tools');
  header.replaceWith(drawer);
  drawer.append(summary,header);
  mountShellBar(host);
  drawer.addEventListener('toggle',()=>{
   const toggle=document.getElementById('connected-note-tools-toggle');
   if(toggle)toggle.setAttribute('aria-expanded',String(drawer.open));
  });
  return true;
 }
 const note=document.createElement('p');note.className='connected-apps-notice';
 note.textContent='Notes and files are kept in KeepIt.';
 list.append(note);nav.append(opener,list);document.body.append(nav);
 if(!presentConnectedWorkspace()){
  const observer=new MutationObserver(()=>{
   if(presentConnectedWorkspace())observer.disconnect();
  });
  observer.observe(document.body,{childList:true,subtree:true});
 }
 opener.addEventListener('click',()=>{
  list.hidden=!list.hidden;opener.setAttribute('aria-expanded',String(!list.hidden));
 });
 document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!list.hidden){list.hidden=true;opener.setAttribute('aria-expanded','false');opener.focus();}
 });
 document.addEventListener('click',e=>{
  if(!list.hidden&&!nav.contains(e.target)){list.hidden=true;opener.setAttribute('aria-expanded','false');}
 });
 const wired=new WeakSet(),documents=new Set();
 function dismiss(source,target,escape=false){
  let closed=false;
  for(const doc of documents){
   if(doc!==document&&!doc.defaultView?.frameElement?.isConnected){documents.delete(doc);continue;}
   const inside=element=>!escape&&source===doc&&target&&element?.contains(target);
   const apps=doc.getElementById('connected-apps-list'),toggle=doc.getElementById('connected-apps-toggle');
   if(apps&&!apps.hidden&&!inside(apps)&&!inside(toggle)){
    apps.hidden=true;toggle?.setAttribute('aria-expanded','false');if(escape)toggle?.focus();closed=true;
   }
   const drawer=doc.getElementById('connected-note-tools');
   if(drawer?.open&&!inside(drawer)&&!inside(doc.getElementById('connected-note-tools-toggle'))){drawer.open=false;closed=true;}
   for(const menu of doc.querySelectorAll('details.action-menu[open],details.note-command-menu[open],details.apps-menu[open]')){
    if(!inside(menu)){menu.open=false;if(escape)menu.querySelector('summary')?.focus();closed=true;}
   }
   const popup=doc.getElementById('diMenuPopup');
   if(popup&&!popup.hidden&&!inside(doc.getElementById('diMenuBar'))){const trigger=doc.querySelector('#diMenuTabs [aria-expanded=true]');if(trigger){trigger.click();if(escape)trigger.focus();}closed=true;}
   const more=doc.getElementById('more-menu');
   if(more&&!more.hidden&&!inside(more)&&!inside(doc.getElementById('more-trigger'))){more.hidden=true;doc.getElementById('more-trigger')?.setAttribute('aria-expanded','false');closed=true;}
   const navigation=doc.getElementById('navigation-toggle');
   if(navigation&&doc.documentElement.dataset.navOpen==='true'&&!inside(doc.querySelector('.sidebar'))&&!inside(navigation)){
    doc.documentElement.dataset.navOpen='false';navigation.setAttribute('aria-expanded','false');if(escape)navigation.focus();closed=true;
   }
  }
  return closed;
 }
 function wire(doc){
  if(!doc||wired.has(doc))return;wired.add(doc);documents.add(doc);
  doc.addEventListener('pointerdown',event=>dismiss(doc,event.target),true);
  doc.addEventListener('keydown',event=>{
   if(event.key==='Escape'&&dismiss(doc,event.target,true)){event.preventDefault();event.stopPropagation();}
  },true);
  doc.addEventListener('click',event=>{
   const menu=doc.getElementById('connected-apps-list');
   if(menu?.contains(event.target)&&event.target.closest('a,button'))queueMicrotask(()=>{menu.hidden=true;doc.getElementById('connected-apps-toggle')?.setAttribute('aria-expanded','false');});
  },true);
  doc.addEventListener('toggle',event=>{
   const menu=event.target;
   if(!menu.matches?.('details.action-menu,details.note-command-menu,details.apps-menu')||!menu.open)return;
   const popup=menu.querySelector('.action-menu-items');if(!popup)return;
   // Details menus can sit at either viewport edge (especially on phones).
   popup.style.translate='';popup.style.top='';popup.style.bottom='';popup.style.maxHeight='';
   const view=doc.defaultView,rect=popup.getBoundingClientRect(),margin=12;
   const shift=rect.width>view.innerWidth-2*margin?margin-rect.left:Math.min(0,view.innerWidth-margin-rect.right)+Math.max(0,margin-rect.left);
   popup.style.translate=shift+'px 0';
   const below=view.innerHeight-rect.top-margin,above=menu.getBoundingClientRect().top-margin;
   if(below<150&&above>below){popup.style.top='auto';popup.style.bottom='calc(100% + 5px)';popup.style.maxHeight=Math.max(44,above)+'px';}
   else popup.style.maxHeight=Math.max(44,below)+'px';
  },true);
  const scan=()=>doc.querySelectorAll('iframe').forEach(frame=>{
   if(!frame.dataset.dismissWired){frame.dataset.dismissWired='true';frame.addEventListener('load',()=>{try{wire(frame.contentDocument);}catch{}});}
   try{wire(frame.contentDocument);}catch{}
  });
  new MutationObserver(scan).observe(doc,{childList:true,subtree:true});scan();
 }
 wire(document);
})();
