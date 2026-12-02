/* ThinkIt Timeline pages: the project keeps page.timelineData; the editor runs in #tlFrame (timeline.html). */
function mountThinkItTimeline({getDocument,getPage,makeSession,markDirty}){
 const channel='thinkit-timeline-v1';
 const frame=document.getElementById('tlFrame');
 let ready=false,projectId=null,pageRef=null,session=null,pageId=null,title=null,theme=null;
 function validModel(model){
  return model?.format==='thinkit-timeline'&&model.version===1&&Array.isArray(model.events)&&model.events.length<=3000&&
   Array.isArray(model.categories)&&Array.isArray(model.eras)&&Array.isArray(model.sources)&&
   new TextEncoder().encode(JSON.stringify(model)).length<=24*1024*1024;
 }
 function send(type,data){frame.contentWindow.postMessage({channel,session,pageId,type,...data},location.origin);}
 function activate(){
  const page=getPage();
  if(page?.mode!=='timeline'||!document.body.classList.contains('tl-active'))return;
  if(!frame.getAttribute('src')){frame.src='/thinkit/ae77075fb58b3483a94b/timeline.html?v=tl-5';return;}
  // ThinkIt may swap in a fresh copy of the same project (after saving or a file switch); only a different
  // project starts a new editor session, so edits made meanwhile are not refused or lost.
  const doc=getDocument();if(projectId!==(doc?.id||doc)){projectId=doc?.id||doc;session=makeSession();pageId=null;}
  if(!ready)return;
  const nextTheme=document.documentElement.style.colorScheme||document.body.dataset.theme;
  if(pageId!==page.id){pageId=page.id;pageRef=page;title=page.name;theme=nextTheme;send('load',{model:page.timelineData,title,theme});return;}
  if(pageRef!==page){pageRef=page;send('command',{action:'resend'});}
  if(title!==page.name){title=page.name;send('title',{title});}
  if(theme!==nextTheme){theme=nextTheme;send('theme',{theme});}
 }
 // Accept edits only from the current editor session for the open page.
 window.thinkItAcceptTimelineEdit=(source,message)=>{
  const page=getPage();
  const doc=getDocument();
  if(source!==frame.contentWindow||projectId!==(doc?.id||doc)||message?.session!==session||
   message.pageId!==pageId||page?.mode!=='timeline'||page.id!==pageId||!validModel(message.model))return false;
  if(JSON.stringify(page.timelineData)!==JSON.stringify(message.model)){page.timelineData=message.model;markDirty();}
  return true;
 };
 window.addEventListener('message',event=>{
  if(event.origin!==location.origin||event.source!==frame.contentWindow||event.data?.channel!==channel||event.data.type!=='ready')return;
  ready=true;pageId=null;activate();
 });
 new MutationObserver(activate).observe(document.documentElement,{attributeFilter:['style']});
 return {activate,validModel,print(){if(ready)send('command',{action:'print'});}};
}
