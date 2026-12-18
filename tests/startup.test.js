import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
const scripts=[...html.matchAll(/<script id="(sumpel-(?:bootstrap|runtime))">([\s\S]*?)<\/script>/g)];
const markup=html.replace(/<script[\s\S]*?<\/script>/g,'');
function browser(draft=null,settings=null,database=null){
  const nodes=new Map(),docListeners={},pixelReads=[],encodes=[],writes=[],savedSettings={value:settings?JSON.stringify(settings):null};
  function element(id=''){
    const el={id,style:{},hidden:false,disabled:false,dataset:{},listeners:{},children:[],classList:{add(){}},
      addEventListener(name,fn){this.listeners[name]=fn},removeEventListener(name,fn){if(this.listeners[name]===fn)delete this.listeners[name]},removeAttribute(name){delete this[name]},
      setAttribute(name,value){this[name]=value},
      replaceChildren(...args){this.children=[];this.append(...args)},
      append(...args){for(const arg of args){this.children.push(arg);arg.parent=this}},
      insertBefore(child,ref){const where=this.children.indexOf(ref);this.children.splice(where<0?this.children.length:where,0,child);child.parent=this},
      remove(){if(this.parent)this.parent.children=this.parent.children.filter(c=>c!==this)},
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
  const doc={documentElement:{dataset:{}},getElementById(id){assert.ok(nodes.has(id),'Unknown element '+id);return nodes.get(id)},querySelectorAll(){return []},createElement:()=>element(),createElementNS:()=>element(),addEventListener(name,fn){docListeners[name]=fn},hidden:false};
  const context={document:doc,navigator:{},localStorage:{getItem(){return savedSettings.value},setItem(key,value){savedSettings.value=value}},ResizeObserver:class{observe(){}},matchMedia:()=>({matches:false,addEventListener(){}}),requestAnimationFrame:()=>1,addEventListener(){},scrollTo(){},location:{reload(){}},setTimeout:()=>1,clearTimeout(){},console:{error(){},warn(){}},isSecureContext:true,Blob,TextEncoder,URL,structuredClone,crypto:globalThis.crypto,performance,Image:class{naturalWidth=180;naturalHeight=180;async decode(){}},ImageData:class{constructor(data,width,height){Object.assign(this,{data,width,height})}}};
  // Key-aware IndexedDB mock: requests run asynchronously and transaction
  // completion happens only after all request callbacks have scheduled writes.
  // A shared map also supports a real simulated close/reopen.
  const data=database||new Map(draft?[['current',structuredClone(draft)]]:[]);
  context.indexedDB={open(){
    const req={result:{transaction(){
      let pending=0,finished=false;
      const tx={objectStore(){return {
        get(key){const r={};schedule(()=>{r.result=structuredClone(data.get(key));r.onsuccess?.()});return r},
        put(value,key){const copy=structuredClone(value);schedule(()=>{data.set(key,copy);if(key.startsWith('document:'))writes.push(copy)})},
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
  return {context:vm.createContext(context),nodes,docListeners,savedSettings,enableCamera,pixelReads,encodes,writes,data};
}
async function boot(b,{open=true}={}){
  for(const [,name,source] of scripts)new vm.Script(source,{filename:name+'.js'}).runInContext(b.context);
  await new Promise(resolve=>setImmediate(resolve));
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
  assert.equal(nodes.get('appVersion').textContent,'v0.1.17');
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
  assert.equal(nodes.get('appVersion').textContent,'v0.1.17');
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
test('An unnamed empty new document is not saved; an explicitly named empty document can be reopened but not exported',async()=>{
  const b=await boot(browser(),{open:false}),n=b.nodes;
  n.get('newDocument').onclick();n.get('backButton').onclick();assert.equal(n.get('documentCount').textContent,'0 documenten');
  n.get('newDocument').onclick();n.get('documentName').value='Nog te scannen';n.get('documentName').listeners.input();
  await new Promise(resolve=>setImmediate(resolve));
  n.get('backButton').onclick();assert.equal(n.get('documentCount').textContent,'1 document');
  assert.equal(n.get('documentList').children[0].children[1].children[1].children[1].disabled,true);
  assert.equal(n.has('clearDocument'),false);
});
test('When IndexedDB is unavailable the library clearly warns and retains session-only documents for export',async()=>{
  const b=browser();b.context.indexedDB=undefined;await boot(b,{open:false});const n=b.nodes;
  assert.equal(n.get('documentsStorageWarning').hidden,false);
  n.get('newDocument').onclick();n.get('documentName').value='Tijdelijk';n.get('documentName').listeners.input();
  n.get('backButton').onclick();assert.equal(n.get('documentList').children.length,1);
  await n.get('documentList').children[0].children[0].listeners.click();
  assert.equal(n.get('documentName').value,'Tijdelijk');assert.equal(n.get('storageWarning').hidden,false);
});
