import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
const scripts=[...html.matchAll(/<script id="(sumpel-(?:bootstrap|runtime))">([\s\S]*?)<\/script>/g)];
const markup=html.replace(/<script[\s\S]*?<\/script>/g,'');
function browser(draft=null,settings=null,database=null){
  const nodes=new Map(),docListeners={},windowListeners={},pixelReads=[],encodes=[],writes=[],savedSettings={value:settings?JSON.stringify(settings):null};
  function element(id=''){
    const el={id,style:{},hidden:false,disabled:false,dataset:{},listeners:{},children:[],className:'',classList:{add(...names){el.className=[...new Set((el.className||'').split(' ').filter(Boolean).concat(names))].join(' ')},remove(...names){el.className=(el.className||'').split(' ').filter(n=>!names.includes(n)).join(' ')}},
      addEventListener(name,fn){this.listeners[name]=fn},removeEventListener(name,fn){if(this.listeners[name]===fn)delete this.listeners[name]},removeAttribute(name){delete this[name]},
      setAttribute(name,value){this[name]=value},
      replaceChildren(...args){this.children=[];this.append(...args)},
      append(...args){for(const arg of args){if(arg.parent)arg.remove();this.children.push(arg);arg.parent=this}},
      insertBefore(child,ref){if(child.parent)child.remove();const where=this.children.indexOf(ref);this.children.splice(where<0?this.children.length:where,0,child);child.parent=this},
      remove(){if(this.parent)this.parent.children=this.parent.children.filter(c=>c!==this);this.parent=null},
      cloneNode(deep){const copy=element();copy.className=this.className;copy.textContent=this.textContent;if(deep)copy.append(...this.children.map(c=>c.cloneNode(true)));return copy},
      setPointerCapture(id){this.captured=id},hasPointerCapture(id){return this.captured===id},releasePointerCapture(){this.captured=null},
      contains(target){return this===target||this.children.some(c=>c.contains?.(target))},
      getContext(){return new Proxy({getImageData:(x,y,w,h)=>{pixelReads.push([w,h]);return {data:new Uint8ClampedArray(w*h*4).fill(220),width:w,height:h}}},{get:(obj,key)=>obj[key]??(()=>{})})},
      getBoundingClientRect(){return {width:390,height:640,left:0,top:0}},
      click(){this.clicked=true},showModal(){this.open=true},close(){this.open=false},focus(){this.focused=true},select(){},
      toBlob(fn,type='image/jpeg'){encodes.push([this.width,this.height]);fn(new Blob(['mock-image'],{type}))}
    };return el
  }
  for(const [,attrs,id] of markup.matchAll(/<[^<>]+?([^<>]*?\bid="([^"]+)"[^<>]*)>/g)){
    const el=element(id);el.hidden=/(?:^|\s)hidden(?:\s|$|=)/.test(attrs);
    el.disabled=/(?:^|\s)disabled(?:\s|$|=)/.test(attrs);nodes.set(id,el)
  }
  // Mock the few parent/child relations used by the app's events.
  nodes.get('cropStage').append(nodes.get('cropRaster'));
  nodes.get('filterStage').append(nodes.get('filterTrack'));
  nodes.get('filterTrack').append(nodes.get('filterPrevious'),nodes.get('filterCurrent'),nodes.get('filterNext'));
  nodes.get('filterCurrent').append(nodes.get('filterPreview'));
  const doc={body:element('body'),documentElement:{dataset:{}},getElementById(id){assert.ok(nodes.has(id),'Unknown element '+id);return nodes.get(id)},querySelectorAll(){return []},querySelector(){return {value:'normal'}},createElement:()=>element(),createElementNS:()=>element(),addEventListener(name,fn){docListeners[name]=fn},hidden:false};
  const history={state:null,entries:0,pushState(state){this.state=state;this.entries++},back(){this.state=null;this.entries=Math.max(0,this.entries-1);return windowListeners.popstate?.({state:null})}};
  const context={document:doc,history,navigator:{},localStorage:{getItem(key){return savedSettings[key]??(key==='sumpel-scan-settings'?savedSettings.value:null)},setItem(key,value){savedSettings[key]=value;if(key==='sumpel-scan-settings')savedSettings.value=value}},ResizeObserver:class{observe(){}},matchMedia:()=>({matches:false,addEventListener(){}}),requestAnimationFrame:()=>1,cancelAnimationFrame(){},addEventListener(name,fn){windowListeners[name]=fn},scrollTo(){},location:{reload(){}},setTimeout:()=>1,clearTimeout(){},console:{error(){},warn(){}},isSecureContext:true,Blob,TextEncoder,TextDecoder,URL,structuredClone,crypto:globalThis.crypto,performance,File,Image:class{naturalWidth=180;naturalHeight=180;async decode(){}},ImageData:class{constructor(data,width,height){Object.assign(this,{data,width,height})}}};
  // Key-aware IndexedDB mock: requests run asynchronously and transaction
  // completion happens only after all request callbacks have scheduled writes.
  // A shared map also supports a real simulated close/reopen.
  const data=database||new Map(draft?[['current',structuredClone(draft)]]:[]);
  const cloneStored=(value,key)=>key==='phone-folder-v1'&&value?{...value,handle:value.handle}:structuredClone(value);
  context.indexedDB={open(){
    const req={result:{transaction(){
      let pending=0,finished=false;
      const tx={objectStore(){return {
        get(key){const r={};schedule(()=>{r.result=cloneStored(data.get(key),key);r.onsuccess?.()});return r},
        getAllKeys(){const r={};schedule(()=>{r.result=[...data.keys()];r.onsuccess?.()});return r},
        put(value,key){const copy=cloneStored(value,key);schedule(()=>{data.set(key,copy);if(key.startsWith('document:'))writes.push(copy)})},
        delete(key){schedule(()=>data.delete(key))}
      }},abort(){finished=true;tx.onabort?.()}};
      function check(){if(!pending&&!finished){finished=true;tx.oncomplete?.()}}
      function schedule(fn){pending++;queueMicrotask(()=>{if(finished)return;fn();pending--;queueMicrotask(check)})}
      queueMicrotask(check);return tx
    }}};
    queueMicrotask(()=>req.onsuccess());return req
  }};
  context.window=context;
  function enableCamera(width=180,height=180){
    const video=nodes.get('video');Object.assign(video,{videoWidth:width,videoHeight:height,readyState:1,play:async()=>{}});
    context.navigator.mediaDevices={getUserMedia:async()=>{const track={stop(){},getCapabilities(){return {}}};return {getTracks:()=>[track],getVideoTracks:()=>[track]}}};
  }
  return {context:vm.createContext(context),nodes,docListeners,windowListeners,history,savedSettings,enableCamera,pixelReads,encodes,writes,data};
}
async function boot(b,{open=true}={}){
  for(const [,name,source] of scripts)new vm.Script(source,{filename:name+'.js'}).runInContext(b.context);
  await new Promise(resolve=>setImmediate(resolve));
  if(b.context.showDirectoryPicker){for(let i=0;i<200&&!b.context.document.documentElement.dataset.appReady;i++)await new Promise(resolve=>setTimeout(resolve,10))}
  if(open){
    assert.equal(b.nodes.get('documentsScreen').hidden,false);
    const card=b.nodes.get('documentList').children[0];
    if(card)await card.children[0].listeners.click();else b.nodes.get('newDocument').onclick();
  }
  return b;
}
test('The actual distributed HTML starts with no external JavaScript files available',async()=>{
  assert.equal(scripts.length,2);
  assert.ok(!/<script[^>]+src=/.test(html));
  const {context,nodes}=browser();
  // Execute the exact inline code, not just imported utility functions.
  for(const [,name,source] of scripts)new vm.Script(source,{filename:name+'.js'}).runInContext(context);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(context.document.documentElement.dataset.appReady,'true');
  assert.equal(nodes.get('appVersion').textContent,'v0.1.32');
  assert.equal(nodes.get('startupWarning').hidden,true);
  assert.equal(nodes.get('scanButton').disabled,false);
  assert.equal(nodes.get('importButton').disabled,false);
  assert.equal(nodes.get('menuButton').disabled,false);
  assert.equal(nodes.get('documentsScreen').hidden,false);
  assert.equal(nodes.get('homeScreen').hidden,true);
  assert.equal(nodes.get('newDocument').disabled,false);
  // Settings opens and importing triggers the actual file input.
  nodes.get('menuButton').onclick();assert.equal(nodes.get('settingsDialog').open,true);nodes.get('closeSettings').onclick();
  nodes.get('newDocument').onclick();
  nodes.get('importButton').onclick();assert.equal(nodes.get('fileInput').clicked,true);
  // Scannen opens the camera directly, without a mode menu.
  assert.equal(nodes.get('cameraScreen').hidden,true);
  assert.equal(nodes.has('scanOptions'),false);
  await nodes.get('scanButton').onclick();
  assert.equal(nodes.get('cameraScreen').hidden,false);
  assert.equal(nodes.get('cameraError').hidden,false);
});
test('Startup errors are shown with a reload action instead of an indefinite loading label',()=>{
  const {context,nodes}=browser();
  new vm.Script(scripts[0][2]).runInContext(context);
  context.sumpelStartupFailure();
  assert.equal(nodes.get('startupWarning').hidden,false);
  assert.equal(nodes.get('appVersion').textContent,'App niet gestart');
  assert.equal(typeof nodes.get('startupRetry').onclick,'function');
});

test('Page overview uses fixed titles and keeps image editing and PDF export available',async()=>{
  const blob=new Blob(['test'],{type:'image/jpeg'});
  const page={id:'a',image:blob,source:blob,base:blob,filter:'auto',format:'a4',turns:0};
  const {context,nodes}=browser({name:'Facturen',pages:[{...page,name:'Factuur december'},{...page,id:'b'}]});
  for(const [,name,source] of scripts)new vm.Script(source,{filename:name+'.js'}).runInContext(context);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(nodes.get('appVersion').textContent,'v0.1.32');
  await nodes.get('documentList').children[0].children[0].listeners.click();
  assert.equal(nodes.get('pageList').children.length,2);
  assert.equal(nodes.get('exportButton').hidden,false);
  const cards=nodes.get('pageList').children;
  const firstName=cards[0].children[1].children[0];
  const secondName=cards[1].children[1].children[0];
  assert.equal(firstName.textContent,'Factuur december','existing custom title is preserved');
  assert.equal(secondName.textContent,'Pagina 2');
  assert.equal(firstName.listeners.click,undefined);
  assert.equal(secondName.listeners.click,undefined);
  assert.equal(firstName.children.length,0);
  assert.equal(secondName.children.length,0);
  assert.equal(nodes.has('renameDialog'),false);
  assert.equal(typeof cards[0].children[0].listeners.click,'function');
  const buttons=nodes.get('pageList').children[0].children[1].children[2].children;
  assert.equal(buttons.length,5);
  buttons[4].listeners.click();
  assert.equal(nodes.get('exportName').textContent,'Factuur december');assert.equal(nodes.get('pdfName').value,'Factuur december');assert.equal(nodes.get('exportPageCount').textContent,'1 pagina');assert.equal(nodes.get('exportPaper').value,'a4');
  nodes.get('backButton').onclick();
  nodes.get('exportButton').onclick();
  assert.equal(nodes.get('exportPageCount').textContent,"2 pagina's");assert.equal(nodes.get('pdfName').value,'Facturen');assert.equal(nodes.get('exportPaper').value,'a4');
});

test('One scan button opens the camera directly, without a page-count chooser',async()=>{
  const b=browser();b.enableCamera();await boot(b);const n=b.nodes;
  assert.equal(n.has('scanOptions'),false);assert.equal(n.has('scanSingle'),false);assert.equal(n.has('scanMultiple'),false);
  await n.get('scanButton').onclick();assert.equal(n.get('cameraScreen').hidden,false);
});
test('Cancel from a newly captured photo goes directly back to the camera, with no confirmation or saved page',async()=>{
  const b=browser();b.enableCamera();await boot(b);const n=b.nodes;
  await n.get('scanButton').onclick();
  await n.get('captureButton').onclick();
  assert.equal(n.get('cropScreen').hidden,false);
  assert.equal(n.get('cameraOverlay').hidden,true,'no live crop frame');
  assert.equal(n.has('cropPaper'),false,'crop editor has no format selector');
  n.get('cancelCrop').onclick();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(n.get('cameraScreen').hidden,false);assert.equal(n.get('cropScreen').hidden,true);
  assert.ok(!n.get('confirmDialog').open);assert.equal(n.get('pageList').children.length,0);
  assert.equal(n.get('captureButton').disabled,false);
});
test('A legacy A4 default becomes Original and square scans stay square until a format is chosen after crop',async()=>{
  const b=browser(null,{paper:'a4',filter:'color'});b.enableCamera();await boot(b);const n=b.nodes;
  n.get('menuButton').onclick();assert.equal(n.get('defaultPaper').value,'original');n.get('closeSettings').onclick();
  await n.get('scanButton').onclick();await n.get('captureButton').onclick();
  n.get('fullImage').onclick();await n.get('confirmCrop').onclick();
  assert.equal(n.get('filterPaper').value,'original');assert.equal(n.get('filterScreen').hidden,false);
  const image=n.get('filterCurrent').children[0];assert.equal(image.width,image.height);
  n.get('filterPaper').value='a4';n.get('filterPaper').onchange();
  await new Promise(resolve=>setImmediate(resolve));
  const changed=n.get('filterCurrent').children[0];assert.ok(changed.height>changed.width);
  await n.get('editCrop').onclick();n.get('fullImage').onclick();n.get('cancelCrop').onclick();
  assert.equal(n.get('filterScreen').hidden,false);assert.equal(n.get('filterPaper').value,'a4');
  assert.equal(n.get('filterCurrent').children[0],changed,'cancel preserves previous enhanced image');
  assert.ok(!n.get('confirmDialog').open);
});
test('Every scan adds a page to the existing document and returns to the overview',async()=>{
  const b=browser(null,{filter:'color'});b.enableCamera();await boot(b);const n=b.nodes;
  for(let i=1;i<=2;i++){
    await n.get('scanButton').onclick();
    assert.equal(n.get('cameraPageNumber').textContent,String(i));
    await n.get('captureButton').onclick();
    n.get('fullImage').onclick();await n.get('confirmCrop').onclick();await n.get('savePage').onclick();
    assert.equal(n.get('homeScreen').hidden,false);assert.equal(n.get('pageList').children.length,i);
  }
});
test('Clicking the page image opens the same edit screen as the pencil',async()=>{
  const blob=new Blob(['test'],{type:'image/jpeg'}),page={id:'a',image:blob,source:blob,base:blob,filter:'color',format:'original',turns:0,points:[{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}]};
  const b=await boot(browser({pages:[page]})),n=b.nodes;
  const card=n.get('pageList').children[0],thumbnail=card.children[0];
  assert.equal(thumbnail.className,'page-thumb-button');
  assert.equal(thumbnail.children[0].className,'page-thumb');
  assert.equal(card.children[1].children[1].textContent,'Origineel · Origineel');
  await thumbnail.listeners.click();assert.equal(n.get('filterScreen').hidden,false);
  await n.get('editCrop').onclick();n.get('cancelCrop').onclick();
  assert.equal(n.get('filterScreen').hidden,false);
});
test('PDF export has an Original option retaining individual saved page formats',()=>{
  const select=markup.match(/<select id="exportPaper">([\s\S]*?)<\/select>/)[1];
  assert.match(select,/<option value="scan" selected>Origineel<\/option>/);
  assert.equal((select.match(/>Origineel<\/option>/g)||[]).length,1);
  assert.ok(!select.includes('Geen formaat')&&!select.includes('Zoals gescand'));
});
test('An imported photo returns to the overview on cancel; an explicit paper preference applies only on crop confirmation',async()=>{
  const b=await boot(browser(null,{paperAfterCrop:'a4',filter:'color'})),n=b.nodes;
  const file=new Blob(['photo'],{type:'image/jpeg'});
  await n.get('fileInput').listeners.change({target:{files:[file]}});
  assert.equal(n.get('cropScreen').hidden,false);assert.equal(n.has('cropPaper'),false);
  assert.equal(n.get('cameraOverlay').hidden,true,'no live crop frame');
  n.get('cancelCrop').onclick();
  assert.equal(n.get('homeScreen').hidden,false);assert.ok(!n.get('confirmDialog').open);
  await n.get('fileInput').listeners.change({target:{files:[file]}});
  n.get('fullImage').onclick();
  await n.get('confirmCrop').onclick();
  assert.equal(n.get('filterPaper').value,'a4');
});

test('Saving a large photo reuses the already encoded original and performs no additional pixel processing or large JPEG encoding',async()=>{
  const b=browser({name:'',pages:[]},{filter:'color'});b.enableCamera(2800,3600);await boot(b);
  const n=b.nodes;
  await n.get('scanButton').onclick();await n.get('captureButton').onclick();
  n.get('fullImage').onclick();await n.get('confirmCrop').onclick();
  const priorReads=b.pixelReads.length,priorEncodes=b.encodes.length;
  await n.get('savePage').onclick();
  assert.equal(n.get('homeScreen').hidden,false);
  assert.equal(b.pixelReads.length,priorReads,'no second warp/filter during Save');
  assert.equal(b.encodes.filter(([w,h])=>Math.max(w,h)>260).length,b.encodes.slice(0,priorEncodes).filter(([w,h])=>Math.max(w,h)>260).length,'no large JPEG encode during Save');
  assert.ok(b.encodes.slice(priorEncodes).every(([w,h])=>Math.max(w,h)<=260));
  const page=b.writes.at(-1).pages[0];
  assert.equal(page.recipeVersion,1);assert.ok(page.source instanceof Blob);
  assert.ok(page.thumb instanceof Blob);assert.equal(page.base,undefined);
  assert.equal(n.get('toast').textContent,'Pagina opgeslagen');
  await n.get('pageList').children[0].children[0].listeners.click();
  assert.equal(n.get('filterScreen').hidden,false,'new recipe-only pages can be reopened');
  const restored=await boot(browser({pages:[page]}));
  assert.equal(restored.nodes.get('pageList').children.length,1,'recipe-only page survives reload');
  await restored.nodes.get('pageList').children[0].children[0].listeners.click();
  assert.equal(restored.nodes.get('filterScreen').hidden,false,'restored recipe can be edited');
});

test('Mixed-format PDF keeps each page format, and changing a page format is reflected upon export',async()=>{
  const blob=new Blob(['page'],{type:'image/jpeg'}),q=[{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}];
  const p={id:'a',source:blob,image:blob,thumb:blob,preview:blob,recipeVersion:1,filter:'color',format:'a4',geometryVersion:2,turns:0,points:q};
  const b=await boot(browser({pages:[p,{...p,id:'b',format:'a5'}]})),n=b.nodes;
  n.get('exportButton').onclick();assert.equal(n.get('exportPaper').value,'scan');
  n.get('backButton').onclick();
  await n.get('pageList').children[1].children[0].listeners.click();
  n.get('filterPaper').value='a3';n.get('filterPaper').onchange();
  await new Promise(resolve=>setImmediate(resolve));await n.get('savePage').onclick();
  assert.equal(n.get('filterScreen').hidden,false);assert.equal(n.get('filterPageNumber').textContent,'2 / 2');
  n.get('backButton').onclick();
  n.get('pageList').children[1].children[1].children[2].children[4].listeners.click();
  assert.equal(n.get('exportPaper').value,'a3');
});
test('Distributed HTML swipes from page 3 to 4 and back, without changing edited data or starting camera',async()=>{
  const q=[{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}];
  const pages=Array.from({length:5},(_,i)=>{const blob=new Blob(['page'+i],{type:'image/jpeg'});return {id:String(i),source:blob,image:blob,thumb:blob,preview:blob,recipeVersion:1,filter:'color',format:'original',geometryVersion:2,turns:0,points:q}});
  const b=await boot(browser({pages})),n=b.nodes;
  const stage=n.get('filterStage'),track=n.get('filterTrack'),previousWrites=b.writes.length;
  const touch=(name,x,y=300)=>stage.listeners[name]({changedTouches:[{identifier:1,clientX:x,clientY:y}],preventDefault(){}});
  const settle=async()=>{if(track.listeners.transitionend)track.listeners.transitionend({target:track,propertyName:'transform'});await new Promise(resolve=>setImmediate(resolve));};
  await n.get('pageList').children[2].children[0].listeners.click();
  assert.equal(n.get('filterPageNumber').textContent,'3 / 5');
  touch('touchstart',320);touch('touchmove',190);
  assert.equal(track.style.transform,'translate3d(-130px,0,0)');
  touch('touchend',190);assert.match(track.style.transition,/cubic-bezier/);
  assert.equal(n.get('filterPageNumber').textContent,'3 / 5');await settle();
  assert.equal(n.get('filterPageNumber').textContent,'4 / 5');assert.equal(track.style.transform,'translate3d(0px,0,0)');
  touch('touchstart',70);touch('touchmove',210);touch('touchend',210);await settle();
  assert.equal(n.get('filterPageNumber').textContent,'3 / 5');
  assert.equal(n.get('cameraScreen').hidden,true);
  await n.get('rotatePreview').onclick();
  touch('touchstart',320);touch('touchmove',150);touch('touchend',150);await settle();
  assert.equal(n.get('filterPageNumber').textContent,'3 / 5','unsaved edits protected');
  assert.match(n.get('toast').textContent,/Sla de wijzigingen/);
  assert.equal(b.writes.length,previousWrites);
});

test('Existing single draft migrates atomically into the document library and survives restart without duplication',async()=>{
  const blob=new Blob(['migration'],{type:'image/jpeg'});
  const page={id:'a',source:blob,image:blob,base:blob,format:'a4',filter:'color'};
  const b=await boot(browser({name:'Mijn facturen',pages:[page]}),{open:false}),n=b.nodes;
  assert.equal(n.get('documentsScreen').hidden,false);
  assert.equal(n.get('documentCount').textContent,'1 document');
  assert.equal(n.get('documentList').children[0].children[1].children[0].children[0].textContent,'Mijn facturen');
  assert.equal(b.data.has('current'),false);
  assert.equal(b.data.get('document:legacy-current').pages[0].id,'a');
  const reopened=await boot(browser(null,null,b.data),{open:false});
  assert.equal(reopened.nodes.get('documentList').children.length,1);
  assert.equal(reopened.writes.length,0);
  await reopened.nodes.get('documentList').children[0].children[0].listeners.click();
  assert.equal(reopened.nodes.get('documentName').value,'Mijn facturen');
  assert.equal(reopened.nodes.get('pageList').children.length,1);
});
test('Document library keeps two independent documents, allows direct rename/export/delete and persists through restart',async()=>{
  const b=await boot(browser(null,{filter:'color'}),{open:false}),n=b.nodes;
  b.enableCamera();
  const settle=()=>new Promise(resolve=>setImmediate(resolve));
  const cardNamed=name=>n.get('documentList').children.find(card=>card.children[1].children[0].children[0].textContent===name);
  async function create(name){
    n.get('newDocument').onclick();assert.equal(n.get('homeScreen').hidden,false);assert.equal(n.get('pageList').children.length,0);
    n.get('documentName').value=name;n.get('documentName').listeners.input();await settle();
    await n.get('scanButton').onclick();assert.equal(n.get('cameraPageNumber').textContent,'1');
    await n.get('captureButton').onclick();n.get('fullImage').onclick();await n.get('confirmCrop').onclick();await n.get('savePage').onclick();
    n.get('backButton').onclick();assert.equal(n.get('documentsScreen').hidden,false)
  }
  await create('Facturen');await create('Notities');
  assert.equal(n.get('documentCount').textContent,'2 documenten');
  for(const name of ['Facturen','Notities'])assert.equal(cardNamed(name).children[1].children[0].children[1].textContent,'1 pagina');
  // Rename without changing the saved pages or the neighbouring document.
  cardNamed('Facturen').children[1].children[1].children[0].listeners.click();
  assert.equal(n.get('renameDocumentDialog').open,true);
  n.get('renameDocumentName').value='Facturen december';
  await n.get('renameDocumentForm').listeners.submit({preventDefault(){}});
  assert.ok(cardNamed('Facturen december'));assert.ok(cardNamed('Notities'));assert.equal(cardNamed('Facturen'),undefined);
  await cardNamed('Facturen december').children[1].children[1].children[1].listeners.click();
  assert.equal(n.get('pdfName').value,'Facturen december');assert.equal(n.get('exportPageCount').textContent,'1 pagina');
  n.get('backButton').onclick();assert.equal(n.get('documentsScreen').hidden,false);
  await cardNamed('Notities').children[0].listeners.click();
  assert.equal(n.get('documentName').value,'Notities');assert.equal(n.get('pageList').children.length,1);
  n.get('backButton').onclick();
  let deleting=cardNamed('Notities').children[1].children[1].children[2].listeners.click();
  n.get('confirmNo').onclick();await deleting;assert.ok(cardNamed('Notities'));
  deleting=cardNamed('Notities').children[1].children[1].children[2].listeners.click();
  n.get('confirmYes').onclick();await deleting;assert.equal(n.get('documentCount').textContent,'1 document');
  const reopen=await boot(browser(null,null,b.data),{open:false});
  assert.equal(reopen.nodes.get('documentList').children.length,1);
  assert.equal(reopen.nodes.get('documentList').children[0].children[1].children[0].children[0].textContent,'Facturen december');
  await reopen.nodes.get('documentList').children[0].children[0].listeners.click();
  assert.equal(reopen.nodes.get('pageList').children.length,1);
});
// A named draft is intentionally temporary until the first page is saved.
test('An empty new document is never saved, even when it has been named',async()=>{
  const b=await boot(browser(),{open:false}),n=b.nodes;
  n.get('newDocument').onclick();n.get('backButton').onclick();assert.equal(n.get('documentCount').textContent,'0 documenten');
  n.get('newDocument').onclick();n.get('documentName').value='Nog te scannen';n.get('documentName').listeners.input();
  await new Promise(resolve=>setImmediate(resolve));
  n.get('backButton').onclick();assert.equal(n.get('documentCount').textContent,'0 documenten');
  assert.equal([...b.data.keys()].some(k=>k.startsWith('document:')),false);
  assert.equal(n.has('clearDocument'),false);
});
async function scanOne(b){
  b.enableCamera();
  const n=b.nodes;
  await n.get('scanButton').onclick();await n.get('captureButton').onclick();n.get('fullImage').onclick();
  await n.get('confirmCrop').onclick();await n.get('savePage').onclick();
}
test('When IndexedDB is unavailable the library clearly warns and retains session-only scanned documents for export',async()=>{
  const b=browser(null,{filter:'color'});b.context.indexedDB=undefined;await boot(b,{open:false});const n=b.nodes;
  assert.equal(n.get('documentsStorageWarning').hidden,false);
  n.get('newDocument').onclick();n.get('documentName').value='Tijdelijk';n.get('documentName').listeners.input();
  await scanOne(b);n.get('backButton').onclick();assert.equal(n.get('documentList').children.length,1);
  await n.get('documentList').children[0].children[0].listeners.click();
  assert.equal(n.get('documentName').value,'Tijdelijk');assert.equal(n.get('pageList').children.length,1);assert.equal(n.get('storageWarning').hidden,false);
});

// The actual bundled grip handlers and storage, with deterministic grid
// geometry (the runtime test does not require a physical touchscreen).
function sortGeometry(b,columns=1){
  const n=b.nodes,list=n.get('pageList'),screen=n.get('homeContent');
  const width=330/columns,height=126;
  Object.assign(screen,{scrollTop:0,scrollHeight:900,clientHeight:410,getBoundingClientRect:()=>({top:0,bottom:410})});
  n.get('pageActions').getBoundingClientRect=()=>({top:360,bottom:410});
  list.getBoundingClientRect=()=>({left:10,top:50-screen.scrollTop,width:330});
  list.children.forEach(card=>{
    Object.defineProperties(card,{
      offsetLeft:{get:()=>list.children.indexOf(card)%columns*width},
      offsetTop:{get:()=>Math.floor(list.children.indexOf(card)/columns)*height},
      offsetWidth:{get:()=>width-8},
      offsetHeight:{get:()=>height-10}
    });
    card.getBoundingClientRect=()=>({left:10+card.offsetLeft,top:50-screen.scrollTop+card.offsetTop,width:card.offsetWidth,height:card.offsetHeight})
  });
  return {list,screen}
}
const dragPageEvent=(x,y,id=5)=>({pointerId:id,button:0,isPrimary:true,clientX:x,clientY:y,preventDefault(){}});
function testPages(count){
  return Array.from({length:count},(_,i)=>{const blob=new Blob(['p'+i],{type:'image/jpeg'});return {id:String(i),name:'Scan '+(i+1),source:blob,image:blob,thumb:blob,base:blob,filter:'color',format:'a4',turns:0}})
}
test('Page grip previews a multi-position move, saves exactly once upon release and preserves order on reopen',async()=>{
  const b=await boot(browser({name:'Volgorde',pages:testPages(4)})),n=b.nodes;
  const {list}=sortGeometry(b),initial=[...list.children],before=b.writes.length;
  const grip=initial[0].children[2];
  assert.equal(grip.className,'page-drag-handle');assert.equal(grip.title,'Versleep om de volgorde te wijzigen');
  grip.listeners.pointerdown(dragPageEvent(310,70));
  list.listeners.pointermove(dragPageEvent(310,70+2*126));
  assert.deepEqual(list.children,[initial[1],initial[2],initial[0],initial[3]]);
  assert.equal(b.writes.length,before,'hover never writes the document');
  assert.equal(b.context.document.body.children.length,1,'drag has a floating visible preview');
  list.listeners.pointerup(dragPageEvent(310,70+2*126));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(b.context.document.body.children.length,0);
  assert.equal(b.writes.length,before+1);
  assert.deepEqual(b.writes.at(-1).pages.map(p=>p.id),['1','2','0','3']);
  // A page-level arrow still performs an adjacent move after dragging.
  await n.get('pageList').children[2].children[1].children[2].children[1].listeners.click();
  const reopened=await boot(browser(null,null,b.data));
  const names=reopened.nodes.get('pageList').children.map(card=>card.children[1].children[0].textContent);
  assert.deepEqual(names,['Scan 2','Scan 1','Scan 3','Scan 4']);
});
test('Dragging a page in the two-column layout can be cancelled or released in a new column without duplicate pages',async()=>{
  const b=await boot(browser({pages:testPages(4)})),{list}=sortGeometry(b,2),initial=[...list.children],before=b.writes.length;
  const grip=initial[0].children[2];
  // Small accidental motion and a second pointer never change ordering.
  grip.listeners.pointerdown(dragPageEvent(145,70));list.listeners.pointermove(dragPageEvent(146,71));list.listeners.pointerup(dragPageEvent(146,71));
  assert.deepEqual(list.children,initial);assert.equal(b.writes.length,before);
  grip.listeners.pointerdown(dragPageEvent(145,70));list.listeners.pointermove(dragPageEvent(310,196,6));
  assert.deepEqual(list.children,initial);
  list.listeners.pointermove(dragPageEvent(310,196));assert.deepEqual(list.children,[initial[1],initial[2],initial[3],initial[0]]);
  list.listeners.pointercancel(dragPageEvent(310,196));assert.deepEqual(list.children,initial);assert.equal(b.writes.length,before);
  grip.listeners.pointerdown(dragPageEvent(145,70));list.listeners.pointermove(dragPageEvent(310,196));list.listeners.pointerup(dragPageEvent(310,196));
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(b.writes.at(-1).pages.map(p=>p.id),['1','2','3','0']);
});
test('A page drag auto-scrolls the list near its edge and cancellation restores the original order',async()=>{
  const b=await boot(browser({pages:testPages(6)})),{list,screen}=sortGeometry(b),initial=[...list.children],before=b.writes.length;
  let frame=null;b.context.requestAnimationFrame=fn=>{frame=fn;return 99};b.context.cancelAnimationFrame=()=>{frame=null};
  initial[0].children[2].listeners.pointerdown(dragPageEvent(310,70));
  list.listeners.pointermove(dragPageEvent(310,350));
  assert.ok(frame);for(let i=0;i<5;i++){const tick=frame;assert.ok(tick);tick()}
  assert.ok(screen.scrollTop>0);
  list.listeners.pointercancel(dragPageEvent(310,350));assert.deepEqual(list.children,initial);
  assert.equal(b.writes.length,before);assert.equal(frame,null);
});

test('Save and cancel edits on an existing page stay in preview and permit swipe in both directions',async()=>{
  const b=await boot(browser({pages:recipePages(5)})),n=b.nodes,stage=n.get('filterStage'),track=n.get('filterTrack');
  const touch=(name,x)=>stage.listeners[name]({changedTouches:[{identifier:1,clientX:x,clientY:300}],preventDefault(){}});
  const swipe=async(from,to)=>{touch('touchstart',from);touch('touchmove',to);touch('touchend',to);track.listeners.transitionend?.({target:track,propertyName:'transform'});await new Promise(resolve=>setImmediate(resolve))};
  await n.get('pageList').children[2].children[0].listeners.click();
  const before=b.writes.length;
  await n.get('rotatePreview').onclick();await n.get('savePage').onclick();
  assert.equal(n.get('filterScreen').hidden,false);assert.equal(n.get('filterPageNumber').textContent,'3 / 5');
  assert.equal(b.writes.length,before+1);assert.equal(b.writes.at(-1).pages[2].turns,1);
  await n.get('rotatePreview').onclick();await n.get('cancelFilter').onclick();
  assert.equal(n.get('filterScreen').hidden,false);assert.equal(n.get('filterPageNumber').textContent,'3 / 5');assert.ok(!n.get('confirmDialog').open);assert.equal(b.writes.length,before+1);
  // A subsequent edit starts from the saved turn, not the discarded one.
  await n.get('rotatePreview').onclick();await n.get('savePage').onclick();assert.equal(b.writes.at(-1).pages[2].turns,2);
  await swipe(320,130);assert.equal(n.get('filterPageNumber').textContent,'4 / 5');
  await swipe(70,240);assert.equal(n.get('filterPageNumber').textContent,'3 / 5');
  await n.get('savePage').onclick();await n.get('cancelFilter').onclick();assert.equal(n.get('filterScreen').hidden,false);
  n.get('backButton').onclick();assert.equal(n.get('homeScreen').hidden,false);
});
test('Page tiles multi-select and delete, cancelling leaves all pages intact, and no reorder handles in selection',async()=>{
  const b=await boot(browser({name:'Pagina’s',pages:testPages(5)})),n=b.nodes,list=n.get('pageList');
  n.get('selectPages').onclick();assert.equal(n.get('pageActions').hidden,true);assert.equal(n.get('pageBulkActions').hidden,false);assert.equal(n.get('deletePages').disabled,true);
  list.children[1].children[0].listeners.click();list.children[3].children[2].listeners.click();
  assert.equal(n.get('pageCount').textContent,'2 geselecteerd');assert.match(list.children[1].className,/is-selected/);assert.doesNotMatch(list.children[1].className,/page-sortable/);
  let deleting=n.get('deletePages').onclick();n.get('confirmNo').onclick();await deleting;assert.equal(list.children.length,5);
  const writes=b.writes.length;
  deleting=n.get('deletePages').onclick();n.get('confirmYes').onclick();await deleting;
  assert.equal(n.get('pageActions').hidden,false);assert.equal(n.get('pageCount').textContent,"3 pagina's");
  assert.equal(b.writes.length,writes+1);assert.deepEqual(b.writes.at(-1).pages.map(p=>p.id),['0','2','4']);
  const reopened=await boot(browser(null,null,b.data));assert.equal(reopened.nodes.get('pageList').children.length,3);
  n.get('selectPages').onclick();n.get('selectAllPages').onclick();assert.equal(n.get('pageCount').textContent,'3 geselecteerd');
  n.get('deselectAllPages').onclick();assert.equal(n.get('pageCount').textContent,'0 geselecteerd');
  n.get('backButton').onclick();assert.equal(n.get('homeScreen').hidden,false);assert.equal(n.get('pageActions').hidden,false);
});
test('Deleting the final page also deletes its document, returns to Documents, and keeps other documents',async()=>{
  const db=libraryOf([{name:'Laatste',count:1},{name:'Behouden',count:2}]),b=await boot(browser(null,null,db),{open:false}),n=b.nodes;
  const card=n.get('documentList').children.find(c=>c.children[1].children[0].children[0].textContent==='Laatste');
  await card.children[0].listeners.click();
  const button=n.get('pageList').children[0].children[1].children[2].children[3];
  let deleting=button.listeners.click();assert.match(n.get('confirmMessage').textContent,/lege document/);
  n.get('confirmNo').onclick();await deleting;
  assert.equal(n.get('pageList').children.length,1);
  deleting=button.listeners.click();n.get('confirmYes').onclick();await deleting;
  assert.equal(n.get('documentsScreen').hidden,false);assert.equal(n.get('documentCount').textContent,'1 document');
  assert.equal(db.has('document:d0'),false);assert.equal(db.get('document:d1').pages.length,2);
  assert.ok(db.get('deleted-documents').some(d=>d.id==='d0'));
  const next=await boot(browser(null,null,db),{open:false});
  assert.equal(next.nodes.get('documentList').children[0].children[1].children[0].children[0].textContent,'Behouden')
});
test('Deleting all selected pages removes the document and does not persist an empty snapshot',async()=>{
  const db=libraryOf([{name:'Alles',count:3}]),b=await boot(browser(null,null,db)),n=b.nodes;
  const writes=b.writes.length;n.get('selectPages').onclick();n.get('selectAllPages').onclick();
  const deleting=n.get('deletePages').onclick();n.get('confirmYes').onclick();await deleting;
  assert.equal(n.get('documentsScreen').hidden,false);assert.equal(n.get('documentsEmpty').hidden,false);
  assert.equal(db.has('document:d0'),false);assert.equal(b.writes.length,writes);
  const reopened=await boot(browser(null,null,db),{open:false});assert.equal(reopened.nodes.get('documentCount').textContent,'0 documenten')
});
test('On update, verified older empty documents are cleaned up but nonempty documents are preserved',async()=>{
  const db=libraryOf([{name:'Leeg',count:0},{name:'Behouden',count:1},{name:'Leeg 2',count:0}]),b=await boot(browser(null,null,db),{open:false});
  assert.equal(b.nodes.get('documentCount').textContent,'1 document');
  assert.equal(db.has('document:d0'),false);assert.equal(db.has('document:d2'),false);assert.equal(db.get('document:d1').pages.length,1);
  assert.equal(db.get('deleted-documents').filter(d=>d.deleted).length,2)
});
test('A stale summary that looks empty does not delete a record containing a page',async()=>{
  const db=libraryOf([{name:'Niet leeg',count:1}]);db.get('documents-index')[0].pageCount=0;
  const b=await boot(browser(null,null,db),{open:false});
  assert.equal(db.get('document:d0').pages.length,1);assert.equal(b.nodes.get('documentCount').textContent,'1 document');
  assert.equal(b.nodes.get('documentList').children[0].children[1].children[0].children[1].textContent,'1 pagina')
});
function recipePages(count){
  const q=[{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}];
  return testPages(count).map(p=>({...p,points:q,preview:p.image,recipeVersion:1,geometryVersion:2,format:'a4'}))
}
function libraryOf(docs){
  const data=new Map(),index=[];
  docs.forEach((d,i)=>{const doc={id:'d'+i,name:d.name,pages:recipePages(d.count),updatedAt:100-i};data.set('document:'+doc.id,doc);index.push({id:doc.id,name:doc.name,updatedAt:doc.updatedAt,pageCount:doc.pages.length,thumb:doc.pages[0]?.thumb||null})});
  data.set('documents-index',index);return data
}
test('Document tile multi-selection, cancellation and atomic bulk deletion survive reopening',async()=>{
  const b=await boot(browser(null,null,libraryOf([{name:'Een',count:1},{name:'Twee',count:2},{name:'Drie',count:1}])),{open:false}),n=b.nodes,list=n.get('documentList');
  n.get('selectDocuments').onclick();n.get('selectAllDocuments').onclick();assert.equal(n.get('documentCount').textContent,'3 geselecteerd');
  list.children[1].children[1].children[0].listeners.click();assert.equal(n.get('documentCount').textContent,'2 geselecteerd');
  let deleting=n.get('deleteDocuments').onclick();n.get('confirmNo').onclick();await deleting;assert.equal(list.children.length,3);
  deleting=n.get('deleteDocuments').onclick();n.get('confirmYes').onclick();await deleting;
  assert.equal(n.get('documentCount').textContent,'1 document');assert.equal(n.get('documentActions').hidden,false);
  assert.deepEqual([...b.data.keys()].sort(),['deleted-documents','document:d1','documents-index']);assert.equal(b.data.get('document:d1').pages.length,2);
  const reopened=await boot(browser(null,null,b.data),{open:false});assert.equal(reopened.nodes.get('documentList').children[0].children[1].children[0].children[0].textContent,'Twee');
});
test('One tap shares a prepared PDF synchronously; setting changes cancel stale results and renaming does not re-encode',async()=>{
  const b=browser(null,null,libraryOf([{name:'Facturen',count:2}]));
  let gesture=false,shared=null,shareCount=0,releaseDecode;
  b.context.navigator.canShare=()=>true;
  b.context.navigator.share=data=>{assert.equal(gesture,true,'share must run synchronously in the tap');shared=data;shareCount++;return Promise.resolve()};
  await boot(b);
  const n=b.nodes,OriginalImage=b.context.Image;
  let hold=true;
  b.context.Image=class extends OriginalImage{async decode(){if(hold){hold=false;await new Promise(resolve=>{releaseDecode=resolve})}}};
  n.get('exportButton').onclick();
  assert.equal(n.get('sharePdf').disabled,true);assert.equal(n.get('pdfPreparation').hidden,false);
  await new Promise(resolve=>setImmediate(resolve));assert.equal(typeof releaseDecode,'function');
  n.get('exportPaper').value='a5';n.get('exportPaper').onchange();
  n.get('exportPaper').value='a3';n.get('exportPaper').onchange();
  n.get('pdfName').value='Nieuwe naam';n.get('pdfName').listeners.input();
  releaseDecode();
  for(let i=0;i<100&&n.get('sharePdf').disabled;i++)await new Promise(resolve=>setImmediate(resolve));
  assert.equal(n.get('sharePdf').disabled,false);assert.equal(n.get('pdfPreparation').hidden,true);
  assert.match(n.get('pdfResultText').textContent,/Nieuwe naam\.pdf/);
  const encodesBefore=b.encodes.length;
  n.get('pdfName').value='Definitieve naam';n.get('pdfName').listeners.input();
  assert.equal(n.get('sharePdf').disabled,false);assert.equal(b.encodes.length,encodesBefore);
  gesture=true;const sharing=n.get('sharePdf').onclick();gesture=false;await sharing;
  assert.equal(shareCount,1);assert.equal(shared.files[0].name,'Definitieve naam.pdf');
  const pdf=Buffer.from(await shared.files[0].arrayBuffer()).toString('latin1');
  assert.match(pdf,/\/Count 2\b/);assert.match(pdf,/\/MediaBox \[0 0 841\.88976 1190\.55118\]/);
  n.get('exportPaper').value='a4';n.get('exportPaper').onchange();assert.equal(n.get('sharePdf').disabled,true);
  n.get('backButton').onclick();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(n.get('homeScreen').hidden,false);assert.equal(n.get('pdfResult').hidden,true);
});
test('Export types load local OCR only on demand and share a searchable PDF on the first tap',async()=>{
  const b=browser(null,null,libraryOf([{name:'Teksttest',count:1}]));
  b.context.AbortController=AbortController;b.context.document.baseURI='https://example.test/SScanner/';
  let created=0,recognitions=0,terminated=0,gesture=false,shared;
  b.context.Tesseract={createWorker:async(lang,oem,opts)=>{
    created++;assert.equal(lang,'eng');assert.equal(oem,1);
    assert.equal(opts.workerPath,'https://example.test/SScanner/ocr/worker.min.js');
    assert.equal(opts.langPath,'https://example.test/SScanner/ocr');
    return {recognize:async()=>{recognitions++;return {data:{tsv:'5\t1\t1\t1\t1\t1\t12\t10\t55\t14\t99\tControle'}}},terminate:async()=>{terminated++}}
  }};
  b.context.navigator.canShare=()=>true;b.context.navigator.share=data=>{assert.equal(gesture,true);shared=data;return Promise.resolve()};
  await boot(b);
  const n=b.nodes;n.get('exportButton').onclick();
  for(let i=0;i<100&&n.get('sharePdf').disabled;i++)await new Promise(resolve=>setImmediate(resolve));
  assert.equal(created,0);assert.equal(n.get('pdfType').value,'standard');
  n.get('pdfType').value='searchable';n.get('pdfType').onchange();
  assert.equal(n.get('sharePdf').disabled,true);
  for(let i=0;i<100&&n.get('sharePdf').disabled;i++)await new Promise(resolve=>setImmediate(resolve));
  assert.equal(n.get('sharePdf').disabled,false);assert.equal(created,1);assert.equal(recognitions,1);assert.equal(terminated,1);
  assert.match(n.get('pdfOcrNote').textContent,/1 woorden herkend/);
  gesture=true;const sharing=n.get('sharePdf').onclick();gesture=false;await sharing;
  const bytes=Buffer.from(await shared.files[0].arrayBuffer()).toString('latin1');
  assert.match(bytes,/3 Tr.*436F6E74726F6C65/);
  n.get('pdfType').value='rebuilt';n.get('pdfType').onchange();
  for(let i=0;i<100&&n.get('sharePdf').disabled;i++)await new Promise(resolve=>setImmediate(resolve));
  assert.match(n.get('pdfOcrNote').textContent,/Geen pagina met voldoende/);assert.equal(n.get('sharePdf').disabled,false);
  n.get('backButton').onclick();assert.equal(n.get('homeScreen').hidden,false)
});
test('Switching back to standard cancels ongoing OCR and never exposes a stale searchable file',async()=>{
  const b=browser(null,null,libraryOf([{name:'Teksttest',count:1}]));
  b.context.AbortController=AbortController;b.context.document.baseURI='https://example.test/SScanner/';
  let started=false,closed=false,shared;
  b.context.Tesseract={createWorker:async()=>({recognize:()=>{started=true;return new Promise(()=>{})},terminate:async()=>{closed=true}})};
  b.context.navigator.canShare=()=>true;b.context.navigator.share=async data=>{shared=data};
  await boot(b);
  const n=b.nodes;n.get('exportButton').onclick();n.get('pdfType').value='searchable';n.get('pdfType').onchange();
  for(let i=0;i<100&&!started;i++)await new Promise(resolve=>setImmediate(resolve));
  assert.equal(started,true);assert.equal(n.get('sharePdf').disabled,true);
  n.get('pdfType').value='standard';n.get('pdfType').onchange();
  for(let i=0;i<100&&n.get('sharePdf').disabled;i++)await new Promise(resolve=>setImmediate(resolve));
  assert.equal(closed,true);assert.equal(n.get('sharePdf').disabled,false);assert.equal(n.get('pdfOcrNote').hidden,true);
  await n.get('sharePdf').onclick();const content=Buffer.from(await shared.files[0].arrayBuffer()).toString('latin1');
  assert.ok(!content.includes('/BaseFont /Helvetica'));
});
test('Selected documents export as a ZIP with unique PDF filenames or one combined PDF; share sends both files',async()=>{
  const b=browser(null,null,libraryOf([{name:'Zelfde',count:1},{name:'Zelfde',count:2},{name:'Niet geselecteerd',count:1}]));
  const generated=[];b.context.URL=class extends URL{static createObjectURL(blob){if(blob.type==='application/pdf'||blob.type==='application/zip')generated.push(blob);return URL.createObjectURL(blob)}};
  let shared=null;b.context.navigator.share=async data=>{shared=data};b.context.navigator.canShare=()=>true;
  await boot(b,{open:false});const n=b.nodes,list=n.get('documentList');
  n.get('selectDocuments').onclick();list.children[0].children[0].listeners.click();list.children[1].children[0].listeners.click();
  await n.get('exportDocuments').onclick();
  assert.equal(n.get('exportGroupOptions').hidden,false);assert.equal(n.get('exportGrouping').value,'separate');assert.equal(n.get('fileExtension').textContent,'.zip');assert.equal(n.get('exportPageCount').textContent,"3 pagina's");
  for(let i=0;i<100&&n.get('sharePdf').disabled;i++)await new Promise(resolve=>setImmediate(resolve));
  assert.equal(n.get('sharePdf').disabled,false);
  assert.match(n.get('pdfResultText').textContent,/Documenten\.zip/);
  await n.get('sharePdf').onclick();assert.deepEqual(Array.from(shared.files,f=>f.name),['Zelfde.pdf','Zelfde (2).pdf']);
  await n.get('downloadPdf').onclick();
  const zip=generated.at(-1);assert.equal(zip.type,'application/zip');const data=Buffer.from(await zip.arrayBuffer());
  assert.equal(data.readUInt32LE(0),0x04034b50);assert.ok(data.includes(Buffer.from('Zelfde.pdf')));assert.ok(data.includes(Buffer.from('Zelfde (2).pdf')));assert.ok(!data.includes(Buffer.from('Niet geselecteerd')));
  n.get('exportGrouping').value='combined';n.get('exportGrouping').onchange();assert.equal(n.get('fileExtension').textContent,'.pdf');assert.equal(n.get('pdfResult').hidden,true);
  await n.get('downloadPdf').onclick();assert.match(n.get('pdfResultText').textContent,/Documenten\.pdf/);
  const pdf=Buffer.from(await generated.at(-1).arrayBuffer()).toString('latin1');assert.match(pdf,/\/Count 3\b/);
  n.get('backButton').onclick();assert.equal(n.get('documentsScreen').hidden,false);assert.equal(n.get('documentCount').textContent,'2 geselecteerd');
});

test('Update repairs a missing or incomplete document index, including old drafts, without changing original scans',async()=>{
  const db=libraryOf([{name:'Oud document',count:2},{name:'Niet in index',count:3}]);
  const original=db.get('document:d0'),orphan=db.get('document:d1');
  const draft={name:'Oud concept',pages:recipePages(1)};
  db.set('current',draft);
  // A stale summary and an interrupted earlier migration must not hide records.
  db.set('documents-index',[{id:'d0',name:original.name,pageCount:2,updatedAt:100,thumb:original.pages[0].thumb},{id:'missing',name:'Niet bestaand',pageCount:1}]);
  const b=await boot(browser(null,null,db),{open:false}),n=b.nodes;
  assert.equal(n.get('documentCount').textContent,'3 documenten');
  assert.equal(db.has('current'),false);
  assert.deepEqual(db.get('document:d0'),original);assert.deepEqual(db.get('document:d1'),orphan);
  assert.equal(db.get('document:legacy-current').name,'Oud concept');
  const bytes=await db.get('document:legacy-current').pages[0].source.text();assert.equal(bytes,await draft.pages[0].source.text());
  const reloaded=await boot(browser(null,null,db),{open:false});assert.equal(reloaded.nodes.get('documentCount').textContent,'3 documenten');
  // An old version writing a second draft cannot overwrite the migrated one.
  db.set('current',{name:'Nieuw oud concept',pages:recipePages(2)});
  const again=await boot(browser(null,null,db),{open:false});assert.equal(again.nodes.get('documentCount').textContent,'4 documenten');
  assert.equal(db.get('document:legacy-current').name,'Oud concept');
  assert.equal(db.get('document:legacy-recovered-1').name,'Nieuw oud concept');
});
test('Slow database opening keeps the loading indication until the actual documents are retrieved',async()=>{
  const b=browser(null,null,libraryOf([{name:'Bewaard',count:2}]));
  const n=b.nodes,open=b.context.indexedDB.open;let resume;
  b.context.indexedDB.open=()=>{const req=open();const proxy={result:req.result};req.onsuccess=()=>{resume=()=>proxy.onsuccess()};return proxy};
  for(const [,name,source] of scripts)new vm.Script(source,{filename:name+'.js'}).runInContext(b.context);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(n.get('documentsLoading').hidden,false);assert.equal(n.get('documentsEmpty').hidden,true);assert.equal(n.get('newDocument').disabled,true);
  resume();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(n.get('documentCount').textContent,'1 document');assert.equal(n.get('documentsLoading').hidden,true);
  assert.equal(n.get('newDocument').disabled,false);
});
test('After temporary database failure, retry merges documents already on disk and saves session-only documents',async()=>{
  const b=browser(null,null,libraryOf([{name:'Reeds opgeslagen',count:1}])),n=b.nodes;
  const idb=b.context.indexedDB;b.context.indexedDB=undefined;await boot(b,{open:false});
  assert.equal(n.get('documentsEmpty').hidden,true);assert.equal(n.get('documentsStorageWarning').hidden,false);
  n.get('newDocument').onclick();n.get('documentName').value='Tijdelijk';n.get('documentName').listeners.input();await scanOne(b);n.get('backButton').onclick();
  b.context.indexedDB=idb;b.docListeners.visibilitychange();await new Promise(r=>setImmediate(r));
  assert.equal(n.get('documentsStorageWarning').hidden,true);assert.equal(n.get('documentCount').textContent,'2 documenten');
  assert.equal(b.data.get('document:d0').name,'Reeds opgeslagen');
  const reload=await boot(browser(null,null,b.data),{open:false});assert.equal(reload.nodes.get('documentCount').textContent,'2 documenten');
});
test('Persistent local storage is requested once and never deletes stored documents even if permission is denied',async()=>{
  const b=browser(null,null,libraryOf([{name:'Bewaard',count:1}]));
  let calls=0;b.context.navigator.storage={persisted:async()=>false,persist:async()=>{calls++;return false}};
  await boot(b,{open:false});const n=b.nodes;
  await n.get('documentList').children[0].children[0].listeners.click();await new Promise(resolve=>setImmediate(resolve));
  n.get('backButton').onclick();n.get('menuButton').onclick();assert.equal(calls,1);
  assert.equal(n.has('localStorageStatus'),false);
  assert.equal(b.data.get('document:d0').pages.length,1);
});
test('System Back leaves the saved-page editor for its pages, then the document library, without closing the app',async()=>{
  const b=await boot(browser({pages:recipePages(3)})),n=b.nodes;
  assert.equal(b.history.entries,1);
  await n.get('pageList').children[1].children[0].listeners.click();
  assert.match(b.context.document.body.className,/editor-active/);
  assert.equal(n.get('backButton').hidden,false);
  await n.get('rotatePreview').onclick();await n.get('savePage').onclick();
  assert.equal(n.get('filterPageNumber').textContent,'2 / 3');
  await b.history.back();assert.equal(n.get('homeScreen').hidden,false);
  assert.doesNotMatch(b.context.document.body.className,/editor-active/);
  assert.equal(b.history.entries,1);
  await b.history.back();assert.equal(n.get('documentsScreen').hidden,false);assert.equal(n.get('documentList').children.length,1);
  assert.equal(b.history.entries,1);
});
test('System Back respects the pending-edit confirmation, dismisses dialogs and selection before leaving a screen',async()=>{
  const b=await boot(browser({pages:recipePages(2)})),n=b.nodes;
  await n.get('pageList').children[0].children[0].listeners.click();await n.get('rotatePreview').onclick();
  const waiting=b.history.back();assert.equal(n.get('confirmDialog').open,true);
  await b.history.back();await waiting;
  assert.equal(n.get('filterScreen').hidden,false);assert.equal(n.get('confirmDialog').open,false);
  const leaving=b.history.back();n.get('confirmYes').onclick();await leaving;
  assert.equal(n.get('homeScreen').hidden,false);
  n.get('selectPages').onclick();await b.history.back();assert.equal(n.get('homeScreen').hidden,false);assert.equal(n.get('pageBulkActions').hidden,true);
  n.get('menuButton').onclick();await b.history.back();assert.equal(n.get('settingsDialog').open,false);assert.equal(n.get('homeScreen').hidden,false);
  await b.history.back();assert.equal(n.get('documentsScreen').hidden,false);
});
test('System Back follows the camera -> crop -> improve path in reverse for a new scan',async()=>{
  const b=browser();b.enableCamera();await boot(b);const n=b.nodes;
  await n.get('scanButton').onclick();await n.get('captureButton').onclick();
  assert.equal(n.get('cropScreen').hidden,false);
  n.get('fullImage').onclick();await n.get('confirmCrop').onclick();
  assert.equal(n.get('filterScreen').hidden,false);
  await b.history.back();assert.equal(n.get('cropScreen').hidden,false);
  await b.history.back();assert.equal(n.get('cameraScreen').hidden,false);
  await b.history.back();assert.equal(n.get('homeScreen').hidden,false);
  await b.history.back();assert.equal(n.get('documentsScreen').hidden,false);assert.equal(n.get('documentList').children.length,0);
});

test('Both document and page selection expose separate select/deselect-all buttons for a partial selection and use a vector check',async()=>{
  const b=await boot(browser(null,null,libraryOf([{name:'Een',count:3},{name:'Twee',count:2},{name:'Drie',count:1}])),{open:false}),n=b.nodes;
  function verify(kind,list){
    const select=n.get('select'+kind),all=n.get('selectAll'+kind),none=n.get('deselectAll'+kind);
    const count=n.get(kind==='Pages'?'pageCount':'documentCount');
    select.onclick();assert.equal(all.hidden,false);assert.equal(none.hidden,true);
    list.children[0].children[0].listeners.click();
    assert.equal(all.hidden,false);assert.equal(none.hidden,false);assert.equal(count.textContent,'1 geselecteerd');
    const check=list.children[0].children[2];
    assert.equal(check['aria-pressed'],'true');assert.equal(check.children.length,1);assert.equal(check.children[0].children[0].href,'#i-check');
    list.children[1].children[0].listeners.click();assert.equal(all.hidden,false);assert.equal(none.hidden,false);
    none.onclick();assert.equal(count.textContent,'0 geselecteerd');assert.equal(check.children.length,0);assert.equal(none.hidden,true);
    all.onclick();assert.equal(count.textContent,'3 geselecteerd');assert.equal(all.hidden,true);assert.equal(none.hidden,false);
    none.onclick();assert.equal(count.textContent,'0 geselecteerd');assert.equal(all.hidden,false);assert.equal(none.hidden,true);
    select.onclick();assert.equal(all.hidden,true);assert.equal(none.hidden,true)
  }
  verify('Documents',n.get('documentList'));
  await n.get('documentList').children[0].children[0].listeners.click();
  verify('Pages',n.get('pageList'))
});

// Independent OPFS simulation: this deliberately survives a complete loss of
// the IndexedDB map and a brand-new JS context, like an independent disk store.
function attachReserve(b,files=new Map(),{failWrite=false}={}){
  const handles={
    async getFileHandle(name,{create=false}={}){
      if(!files.has(name)&&!create)throw Object.assign(new Error('Missing'),{name:'NotFoundError'});
      return {kind:'file',getFile:async()=>files.get(name)||new Blob([]),
        async createWritable(){
          let next;
          return {async write(data){if(failWrite)throw Error('Disk full');next=data},async close(){files.set(name,next)},async abort(){}}
        }}
    },
    async removeEntry(name){if(!files.has(name))throw Object.assign(new Error('Missing'),{name:'NotFoundError'});files.delete(name)},
    async *entries(){for(const name of files.keys())yield [name,await this.getFileHandle(name)]}
  };
  b.context.navigator.storage={persisted:async()=>true,getDirectory:async()=>({getDirectoryHandle:async(name)=>{
    assert.equal(name,'sumpel-scanner-reserve-v1');return handles
  }})};
  return files
}
test('An upgrade seeds a separate reserve and a completely erased IndexedDB is rebuilt losslessly from it',async()=>{
  const db=libraryOf([{name:'Facturen',count:3},{name:'Notities',count:2}]),original=structuredClone(db.get('document:d0'));
  const b=browser(null,null,db),files=attachReserve(b);await boot(b,{open:false});
  assert.equal(files.size,2);assert.equal(b.nodes.has('reserveStatus'),false);
  const empty=new Map(),next=browser(null,null,empty);attachReserve(next,files);await boot(next,{open:false});
  assert.equal(next.nodes.get('documentCount').textContent,'2 documenten');
  assert.equal(next.nodes.get('recoveryNotice').hidden,true);
  assert.equal(next.nodes.has('recoverEmpty'),false);assert.equal(next.nodes.has('restoreEmpty'),false);
  const restored=empty.get('document:d0');assert.equal(restored.name,original.name);
  for(let i=0;i<original.pages.length;i++){
    assert.deepEqual(restored.pages[i].points,original.pages[i].points);
    assert.equal(await restored.pages[i].source.text(),await original.pages[i].source.text());
    assert.equal(restored.pages[i].format,original.pages[i].format)
  }
  await next.nodes.get('documentList').children.find(card=>card.children[1].children[0].children[0].textContent==='Facturen').children[0].listeners.click();
  assert.equal(next.nodes.get('pageList').children.length,3)
});
test('Changes and deliberate deletion are mirrored; deletion is not resurrected from reserve after loss of IndexedDB',async()=>{
  const b=browser(null,null,libraryOf([{name:'Een',count:1},{name:'Twee',count:1}])),files=attachReserve(b);await boot(b,{open:false});
  const n=b.nodes;await n.get('documentList').children[0].children[0].listeners.click();
  n.get('documentName').value='Een aangepast';n.get('documentName').listeners.input();await new Promise(r=>setImmediate(r));n.get('backButton').onclick();
  const deleting=n.get('documentList').children.find(card=>card.children[1].children[0].children[0].textContent==='Twee').children[1].children[1].children[2].listeners.click();
  n.get('confirmYes').onclick();await deleting;
  const next=browser(null,null,new Map());attachReserve(next,files);await boot(next,{open:false});
  assert.equal(next.nodes.get('documentCount').textContent,'1 document');
  assert.equal(next.nodes.get('documentList').children[0].children[1].children[0].children[0].textContent,'Een aangepast')
});
test('Reserve remains usable when IndexedDB fails, and new edits recover when IndexedDB becomes available again',async()=>{
  const b=browser(null,null,libraryOf([{name:'Oud',count:1}])),files=attachReserve(b);await boot(b,{open:false});
  const offline=browser(null,null,new Map());attachReserve(offline,files);offline.context.indexedDB=undefined;await boot(offline,{open:false});
  const n=offline.nodes;assert.equal(n.get('documentCount').textContent,'1 document');await n.get('documentList').children[0].children[0].listeners.click();
  n.get('documentName').value='Nieuw';n.get('documentName').listeners.input();await new Promise(r=>setImmediate(r));n.get('backButton').onclick();
  const next=browser(null,null,new Map());attachReserve(next,files);await boot(next,{open:false});
  assert.equal(next.nodes.get('documentList').children[0].children[1].children[0].children[0].textContent,'Nieuw');
});
test('The settings and empty overview have no manual backup or storage controls',async()=>{
  const b=await boot(browser(),{open:false});
  b.nodes.get('menuButton').onclick();
  for(const id of ['reserveStatus','checkStorage','createBackup','restoreBackup','backupInput','localStorageStatus','retryDocumentsStorage','retryPageStorage']){
    assert.equal(b.nodes.has(id),false,id);
  }
  assert.equal(b.nodes.get('settingsDialog').open,true);
  assert.equal(b.nodes.get('documentsEmpty').hidden,false);
});

test('A transient database open error is retried silently during startup, without manual recovery',async()=>{
  const b=browser(null,null,libraryOf([{name:'Oud bestand',count:2}]));
  const open=b.context.indexedDB.open;let attempts=0;
  b.context.indexedDB.open=()=>{
    if(++attempts>1)return open();
    const req={error:Error('Temporary storage error')};queueMicrotask(()=>req.onerror?.());return req
  };
  await boot(b,{open:false});
  assert.equal(attempts,2);assert.equal(b.nodes.get('documentCount').textContent,'1 document');
  assert.equal(b.nodes.get('documentsStorageWarning').hidden,true);
  assert.equal(b.nodes.get('recoveryNotice').hidden,true)
});

test('A truly empty library has no recovery controls; missing known IDs are not mistaken for a new library',async()=>{
  const data=libraryOf([{name:'Eerder bewaard',count:1}]);
  const first=await boot(browser(null,null,data),{open:false});
  const marker=first.savedSettings['sumpel-scanner-document-ids'];assert.equal(marker,'["d0"]');
  const next=browser(null,null,new Map());
  next.savedSettings['sumpel-scanner-document-ids']=marker;
  await boot(next,{open:false});
  assert.equal(next.nodes.get('documentsEmpty').hidden,true);
  assert.equal(next.nodes.get('recoveryNotice').hidden,false);
  assert.equal(next.savedSettings['sumpel-scanner-document-ids'],marker,'do not forget missing IDs');
  // The actual records become accessible again while the app is in background.
  for(const [key,value] of data)next.data.set(key,value);
  next.docListeners.visibilitychange();await new Promise(r=>setImmediate(r));
  assert.equal(next.nodes.get('documentCount').textContent,'1 document');
  assert.equal(next.nodes.get('recoveryNotice').hidden,true);
  const empty=await boot(browser(),{open:false});
  assert.equal(empty.nodes.get('documentsEmpty').hidden,false);
  assert.equal(empty.nodes.has('recoverEmpty'),false);assert.equal(empty.nodes.has('restoreEmpty'),false)
});

function attachCacheReserve(b,files=new Map()){
  b.context.location.origin='https://scanner.example';
  // Blob-backed cache responses avoid Node's asynchronous stream scheduling
  // in this deterministic startup harness.
  b.context.Response=class{constructor(blob){this.data=blob}async blob(){return this.data}clone(){return new this.constructor(this.data)}};
  b.context.caches={open:async name=>{
    assert.equal(name,'sumpel-scanner-reserve-v1');
    return {match:async key=>files.get(typeof key==='string'?key:key.url)?.clone(),
      put:async(key,response)=>files.set(key,response.clone()),delete:async key=>files.delete(key),keys:async()=>[...files.keys()].map(url=>({url}))}
  }};
  return files
}
test('When OPFS cannot write, the independent local cache restores originals automatically on restart and respects deletion',async()=>{
  const db=libraryOf([{name:'Herstelbaar',count:2}]);
  const b=browser(null,null,db),files=attachReserve(b,new Map(),{failWrite:true}),cached=attachCacheReserve(b);
  await boot(b,{open:false});assert.equal(cached.size,1);
  const next=browser(null,null,new Map());attachReserve(next,files,{failWrite:true});attachCacheReserve(next,cached);
  await boot(next,{open:false});
  assert.equal(next.nodes.get('documentCount').textContent,'1 document');
  assert.equal(next.nodes.get('recoveryNotice').hidden,true);
  assert.equal(await next.data.get('document:d0').pages[0].source.text(),await db.get('document:d0').pages[0].source.text());
  const deleting=next.nodes.get('documentList').children[0].children[1].children[1].children[2].listeners.click();
  next.nodes.get('confirmYes').onclick();await deleting;
  const last=browser(null,null,new Map());attachReserve(last,files,{failWrite:true});attachCacheReserve(last,cached);
  await boot(last,{open:false});assert.equal(last.nodes.get('documentCount').textContent,'0 documenten')
});

test('A new service worker update waits until editing has ended and reloads without uninstalling',async()=>{
  const b=browser(null,null,libraryOf([{name:'Blijft bewaard',count:1}]));let reloads=0,updates=0;const handlers={};
  b.context.location.reload=()=>{reloads++};
  b.context.navigator.serviceWorker={controller:{},addEventListener:(name,fn)=>{handlers[name]=fn},register:async()=>({update:async()=>{updates++}})};
  await boot(b,{open:false});
  assert.equal(updates,1);
  await b.nodes.get('documentList').children[0].children[0].listeners.click();
  handlers.controllerchange();assert.equal(reloads,0);
  b.nodes.get('backButton').onclick();assert.equal(reloads,1);
  assert.equal(b.data.get('document:d0').name,'Blijft bewaard')
});

test('A v0.1.24 two-page document is visible immediately in the v0.1.32 overview and opens with original page bytes',async()=>{
  const db=libraryOf([{name:'Mijn nieuwe document',count:2}]);
  const before=structuredClone(db.get('document:d0'));
  const b=browser(null,null,db);
  b.savedSettings['sumpel-scanner-document-ids']='["d0"]';
  await boot(b,{open:false});
  assert.equal(b.nodes.get('documentCount').textContent,'1 document');
  assert.equal(b.nodes.get('documentList').children[0].children[1].children[0].children[0].textContent,before.name);
  await b.nodes.get('documentList').children[0].children[0].listeners.click();
  assert.equal(b.nodes.get('pageList').children.length,2);
  assert.deepEqual(db.get('document:d0'),before);
  for(let i=0;i<2;i++)assert.equal(await db.get('document:d0').pages[i].source.text(),await before.pages[i].source.text())
});

test('Deletion erases document data and thumbnails from IndexedDB, OPFS and Cache Storage and cannot be undone by stale copies',async()=>{
  const {encodeBackup,decodeBackup}=await import('../js/backup.js');
  const db=libraryOf([{name:'Te verwijderen',count:2},{name:'Behouden',count:1}]);
  const stale=structuredClone(db.get('document:d0'));
  const survivor=structuredClone(db.get('document:d1'));
  const b=browser(null,null,db),files=attachReserve(b),cached=attachCacheReserve(b);
  await boot(b,{open:false});
  const key='https://scanner.example/.__sumpel_scanner_reserve_v1__/doc-d0.sscan';
  cached.set(key,new b.context.Response(encodeBackup([stale])));
  const tile=b.nodes.get('documentList').children.find(card=>card.children[1].children[0].children[0].textContent==='Te verwijderen');
  const deleting=tile.children[1].children[1].children[2].listeners.click();
  b.nodes.get('confirmYes').onclick();await deleting;
  assert.equal(db.has('document:d0'),false);
  assert.equal(db.get('documents-index').some(x=>x.id==='d0'),false);
  for(const marker of [db.get('deleted-documents').find(x=>x.id==='d0'),
    ...(await decodeBackup(files.get('doc-d0.sscan'))),...(await decodeBackup(await cached.get(key).blob()))]){
    assert.deepEqual(Object.keys(marker).sort(),['deleted','id','updatedAt']);
    assert.equal(marker.deleted,true)
  }
  // Another store may still return a newer stale file after being unavailable.
  // Even an anomalous later timestamp cannot override deliberate deletion.
  cached.set(key,new b.context.Response(encodeBackup([{...stale,updatedAt:Date.now()+1000000}])));
  const next=browser(null,null,new Map());attachReserve(next,files);attachCacheReserve(next,cached);
  await boot(next,{open:false});
  assert.equal(next.nodes.get('documentCount').textContent,'1 document');
  assert.equal(next.data.has('document:d0'),false);
  assert.equal((await decodeBackup(await cached.get(key).blob()))[0].deleted,true);
  assert.equal(await next.data.get('document:d1').pages[0].source.text(),await survivor.pages[0].source.text())
});

test('A stale backup is physically removed from OPFS if overwriting its marker fails',async()=>{
  const {encodeBackup}=await import('../js/backup.js');
  const db=libraryOf([{name:'Te wissen',count:2}]);
  const files=new Map([['doc-d0.sscan',encodeBackup([db.get('document:d0')])]]);
  const b=browser(null,null,db);attachReserve(b,files,{failWrite:true});
  await boot(b,{open:false});
  const deleting=b.nodes.get('documentList').children[0].children[1].children[1].children[2].listeners.click();
  b.nodes.get('confirmYes').onclick();await deleting;
  assert.equal(db.has('document:d0'),false);
  assert.equal(files.has('doc-d0.sscan'),false);
  const next=browser(null,null,db);attachReserve(next,files,{failWrite:true});
  await boot(next,{open:false});assert.equal(next.nodes.get('documentCount').textContent,'0 documenten')
});

// A directory backed by actual files outside the fake browser database. This
// simulates the File System Access API permission boundary and persists across
// completely independent browser contexts; it is not an OPFS substitute.
async function deviceFiles(t){
  const fs=await import('node:fs/promises'),os=await import('node:os'),path=await import('node:path');
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'sumpel-phone-test-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  let permission='granted',failWrite=false,picks=0,requests=0;
  function missing(e){if(e.code==='ENOENT')throw Object.assign(Error('Missing'),{name:'NotFoundError'});throw e}
  function allowed(){if(permission!=='granted')throw Object.assign(Error('Denied'),{name:'NotAllowedError'})}
  function dir(folder){
    return {kind:'directory',name:folder===root?'Documents':path.basename(folder),
      async queryPermission(){return permission},async requestPermission(){requests++;return permission='granted'},
      async isSameEntry(other){return other.name===this.name},
      async getDirectoryHandle(name,{create=false}={}){allowed();const child=path.join(folder,name);try{if(create)await fs.mkdir(child,{recursive:true});else await fs.stat(child)}catch(e){missing(e)}return dir(child)},
      async getFileHandle(name,{create=false}={}){allowed();const file=path.join(folder,name);try{await fs.stat(file)}catch(e){if(e.code==='ENOENT'&&create)await fs.writeFile(file,Buffer.alloc(0));else missing(e)}
        return {kind:'file',async getFile(){allowed();return new Blob([await fs.readFile(file)])},async createWritable(){allowed();let pending;
          return {async write(data){if(failWrite)throw Error('Disk full');pending=data},async close(){allowed();await fs.writeFile(file,Buffer.from(await pending.arrayBuffer()))},async abort(){}}
        }}
      },
      async *entries(){allowed();for(const name of await fs.readdir(folder)){const stat=await fs.stat(path.join(folder,name));yield [name,stat.isDirectory()?dir(path.join(folder,name)):await this.getFileHandle(name)]}},
      async removeEntry(name){allowed();await fs.unlink(path.join(folder,name))}
    }
  }
  const parent=dir(root);
  return {root,attach(b){b.context.showDirectoryPicker=async options=>{picks++;assert.equal(options.mode,'readwrite');assert.equal(options.startIn,'documents');permission='granted';return parent}},get picks(){return picks},get requests(){return requests},deny(){permission='prompt'},setFail(v){failWrite=v},
    async read(id){const file=await fs.readFile(path.join(root,'Sumpel Scanner','doc-'+id+'.sscan'));return (await (await import('../js/backup.js')).decodeBackup(new Blob([file])))[0]},
    async names(){return fs.readdir(path.join(root,'Sumpel Scanner'))}
  }
}
async function connectBackup(b){await b.nodes.get('syncPhoneFolder').onclick()}
test('Optional phone backup copies existing scans and restores them after complete browser storage loss',async t=>{
  const storage=await deviceFiles(t),db=libraryOf([{name:'Facturen',count:2}]),original=structuredClone(db.get('document:d0'));
  const b=browser(null,null,db);storage.attach(b);await boot(b,{open:false});
  assert.equal(b.nodes.get('newDocument').disabled,false);
  assert.equal(b.nodes.get('phoneFolderSetup').hidden,true);
  await connectBackup(b);
  assert.equal(storage.picks,1);
  assert.equal(b.nodes.get('phoneFolderSetup').hidden,true);
  assert.equal(b.nodes.get('newDocument').disabled,false);
  assert.deepEqual(await storage.names(),['doc-d0.sscan']);
  const copied=await storage.read('d0');assert.equal(copied.name,original.name);
  for(let i=0;i<2;i++)assert.equal(await copied.pages[i].source.text(),await original.pages[i].source.text());
  const reopened=browser(null,null,db);storage.attach(reopened);await boot(reopened,{open:false});
  assert.equal(storage.picks,1,'no picker during a normal update');
  assert.equal(reopened.nodes.get('documentCount').textContent,'1 document');
  await reopened.nodes.get('documentList').children[0].children[0].listeners.click();
  assert.equal(reopened.nodes.get('pageList').children.length,2);
  // All browser data (including its folder handle) has been erased.
  const wiped=browser(null,null,new Map());storage.attach(wiped);await boot(wiped,{open:false});
  assert.equal(wiped.nodes.get('documentsEmpty').hidden,false);
  await connectBackup(wiped);
  assert.equal(storage.picks,2,'browser reset requires a new permission');
  assert.equal(wiped.nodes.get('documentCount').textContent,'1 document');
  await wiped.nodes.get('documentList').children[0].children[0].listeners.click();
  assert.equal(wiped.nodes.get('pageList').children.length,2)
});
test('Phone backup automatically stores new documents, changes and deletions when permission is granted',async t=>{
  const storage=await deviceFiles(t),b=browser();storage.attach(b);await boot(b,{open:false});
  await connectBackup(b);b.nodes.get('newDocument').onclick();
  b.nodes.get('documentName').value='Nieuwe scan';b.nodes.get('documentName').listeners.input();await scanOne(b);
  for(let n=0;n<100;n++){await new Promise(r=>setTimeout(r,10));if((await storage.names()).length){try{const id=(await storage.names())[0].slice(4,-6);if((await storage.read(id)).name==='Nieuwe scan')break}catch{}}}
  const [file]=await storage.names(),id=file.slice(4,-6);
  assert.equal((await storage.read(id)).name,'Nieuwe scan');
  b.nodes.get('backButton').onclick();
  const next=browser(null,null,b.data);storage.attach(next);await boot(next,{open:false});
  assert.equal(next.nodes.get('documentCount').textContent,'1 document');
  await next.nodes.get('documentList').children[0].children[0].listeners.click();
  const deleting=next.nodes.get('pageList').children[0].children[1].children[2].children[3].listeners.click();
  next.nodes.get('confirmYes').onclick();await deleting;
  const marker=await storage.read(id);assert.equal(marker.deleted,true);assert.equal(marker.pages,undefined);
  const wipe=browser();storage.attach(wipe);await boot(wipe,{open:false});await connectBackup(wipe);
  assert.equal(wipe.nodes.get('documentCount').textContent,'0 documenten')
});
test('Revoked folder permission never blocks normal startup, editing, creating or deleting scans',async t=>{
  const storage=await deviceFiles(t),b=browser(null,null,libraryOf([{name:'Scan',count:1}]));storage.attach(b);await boot(b,{open:false});await connectBackup(b);
  storage.deny();
  const reopened=browser(null,null,b.data);storage.attach(reopened);await boot(reopened,{open:false});
  assert.equal(reopened.nodes.get('phoneFolderSetup').hidden,true);
  assert.equal(reopened.nodes.get('newDocument').disabled,false);
  assert.equal(reopened.nodes.get('documentCount').textContent,'1 document');
  await reopened.nodes.get('documentList').children[0].children[0].listeners.click();
  assert.equal(reopened.nodes.get('pageList').children.length,1);
  reopened.nodes.get('documentName').value='Bewerkt';reopened.nodes.get('documentName').listeners.input();
  for(let n=0;n<100&&b.data.get('document:d0').name!=='Bewerkt';n++)await new Promise(r=>setTimeout(r,10));
  assert.equal(b.data.get('document:d0').name,'Bewerkt');
  assert.equal((await storage.read('d0')).name,'Scan');
  await reopened.nodes.get('backButton').onclick();
  reopened.nodes.get('newDocument').onclick();
  reopened.nodes.get('documentName').value='Nieuw';reopened.nodes.get('documentName').listeners.input();await scanOne(reopened);
  for(let n=0;n<100&&![...b.data.values()].some(d=>d?.name==='Nieuw');n++)await new Promise(r=>setTimeout(r,10));
  assert.equal(storage.picks,1);assert.equal(storage.requests,0);
  const next=browser(null,null,b.data);storage.attach(next);await boot(next,{open:false});
  assert.equal(next.nodes.get('documentCount').textContent,'2 documenten');
  assert.equal(next.nodes.get('phoneFolderSetup').hidden,true);
  const cards=next.nodes.get('documentList').children;
  const original=cards.find(c=>c.children[1].children[0].children[0].textContent==='Bewerkt');
  assert.ok(original);
  const deleting=original.children[1].children[1].children[2].listeners.click();
  next.nodes.get('confirmYes').onclick();await deleting;
  assert.equal(b.data.has('document:d0'),false);
  assert.equal(storage.requests,0);
  // A later optional sync propagates the deletion and new document.
  await connectBackup(next);
  assert.equal(storage.picks,1);assert.equal(storage.requests,1);
  assert.equal((await storage.read('d0')).deleted,true);
  storage.deny();
  const final=browser(null,null,b.data);storage.attach(final);await boot(final,{open:false});
  assert.equal(final.nodes.get('phoneFolderSetup').hidden,true);
  assert.equal(final.nodes.get('documentCount').textContent,'1 document');
  assert.equal(storage.requests,1);
});
test('One-time v0.1.29 external-only migration preserves original photo bytes across repeated launches with no permission',async t=>{
  const storage=await deviceFiles(t),db=libraryOf([{name:'Externe scan',count:2},{name:'Alleen in de map',count:3}]),original=structuredClone(db.get('document:d0')),remoteOnly=structuredClone(db.get('document:d1'));
  const b=browser(null,null,db);storage.attach(b);await boot(b,{open:false});await connectBackup(b);
  // Recreate a genuine pre-v0.1.30 installation: handle + external files,
  // but no IDB full-resolution scan (v0.1.29 saved only in the directory).
  const config=db.get('phone-folder-v1');delete config.localReady;
  db.delete('document:d0');db.delete('document:d1');db.delete('documents-index');
  // Also migrate a pending update that was not written to the old folder.
  db.set('phone-pending:d0',{...original,name:'Laatste versie',updatedAt:original.updatedAt+1});
  storage.deny();
  const migration=browser(null,null,db);storage.attach(migration);await boot(migration,{open:false});
  assert.equal(migration.nodes.get('phoneFolderSetup').hidden,false);
  assert.equal(migration.nodes.get('newDocument').disabled,true);
  assert.equal(storage.requests,0,'never prompt automatically');
  await migration.nodes.get('connectPhoneFolder').onclick();
  assert.equal(storage.requests,1);
  assert.equal(migration.nodes.get('phoneFolderSetup').hidden,true);
  assert.equal(db.get('phone-folder-v1').localReady,true);
  assert.equal(db.get('document:d0').name,'Laatste versie');
  assert.equal(db.has('phone-pending:d0'),false);
  assert.equal(db.get('document:d1').name,'Alleen in de map');
  for(let i=0;i<3;i++)assert.equal(await db.get('document:d1').pages[i].source.text(),await remoteOnly.pages[i].source.text());
  for(let i=0;i<2;i++)assert.equal(await db.get('document:d0').pages[i].source.text(),await original.pages[i].source.text());
  for(let i=0;i<3;i++){
    storage.deny();
    const next=browser(null,null,db);storage.attach(next);await boot(next,{open:false});
    assert.equal(next.nodes.get('phoneFolderSetup').hidden,true);
    assert.equal(next.nodes.get('newDocument').disabled,false);
    assert.equal(next.nodes.get('documentCount').textContent,'2 documenten');
    await next.nodes.get('documentList').children[0].children[0].listeners.click();
    assert.equal(next.nodes.get('pageList').children.length,2);
    assert.equal(storage.requests,1);
  }
  assert.equal(storage.picks,1);
});
test('An external backup file removed manually does not delete the live local document',async t=>{
  const storage=await deviceFiles(t),db=libraryOf([{name:'Oude scan',count:1}]),b=browser(null,null,db);
  storage.attach(b);await boot(b,{open:false});await connectBackup(b);
  const fs=await import('node:fs/promises'),path=await import('node:path');
  await fs.unlink(path.join(storage.root,'Sumpel Scanner','doc-d0.sscan'));
  const next=browser(null,null,db);storage.attach(next);await boot(next,{open:false});
  assert.equal(next.nodes.get('documentCount').textContent,'1 document');assert.deepEqual(await storage.names(),['doc-d0.sscan'])
});
test('A failed backup write leaves the previous physical scan intact and does not lose the local update',async t=>{
  const storage=await deviceFiles(t),b=browser(null,null,libraryOf([{name:'Origineel',count:1}]));
  storage.attach(b);await boot(b,{open:false});await connectBackup(b);
  await b.nodes.get('documentList').children[0].children[0].listeners.click();
  storage.setFail(true);b.nodes.get('documentName').value='Bijgewerkt';b.nodes.get('documentName').listeners.input();
  for(let n=0;n<100&&b.data.get('document:d0').name!=='Bijgewerkt';n++)await new Promise(r=>setTimeout(r,10));
  assert.equal((await storage.read('d0')).name,'Origineel');
  assert.equal(b.data.get('document:d0').name,'Bijgewerkt');
  storage.deny();
  const offline=browser(null,null,b.data);storage.attach(offline);await boot(offline,{open:false});
  assert.equal(offline.nodes.get('phoneFolderSetup').hidden,true);
  assert.equal(offline.nodes.get('documentCount').textContent,'1 document');
  storage.setFail(false);await connectBackup(offline);
  assert.equal((await storage.read('d0')).name,'Bijgewerkt');
  assert.equal(offline.data.has('phone-pending:d0'),false);
});
