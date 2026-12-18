import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
const scripts=[...html.matchAll(/<script id="(sumpel-(?:bootstrap|runtime))">([\s\S]*?)<\/script>/g)];
const markup=html.replace(/<script[\s\S]*?<\/script>/g,'');
function browser(draft=null,settings=null){
  const nodes=new Map(),docListeners={},pixelReads=[],encodes=[],writes=[],savedSettings={value:settings?JSON.stringify(settings):null};
  function element(id=''){
    const el={id,style:{},hidden:false,disabled:false,dataset:{},listeners:{},children:[],classList:{add(){}},
      addEventListener(name,fn){this.listeners[name]=fn},removeAttribute(name){delete this[name]},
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
  nodes.get('scanAction').append(nodes.get('scanButton'),nodes.get('scanOptions'));
  nodes.get('scanOptions').append(nodes.get('scanSingle'),nodes.get('scanMultiple'));
  for(const [stage,raster] of [['cropStage','cropRaster'],['filterStage','filterPreview']])nodes.get(stage).append(nodes.get(raster));
  const doc={documentElement:{dataset:{}},getElementById(id){assert.ok(nodes.has(id),'Unknown element '+id);return nodes.get(id)},querySelectorAll(){return []},createElement:()=>element(),createElementNS:()=>element(),addEventListener(name,fn){docListeners[name]=fn},hidden:false};
  const context={document:doc,navigator:{},localStorage:{getItem(){return savedSettings.value},setItem(key,value){savedSettings.value=value}},ResizeObserver:class{observe(){}},matchMedia:()=>({matches:false,addEventListener(){}}),requestAnimationFrame:()=>1,addEventListener(){},scrollTo(){},location:{reload(){}},setTimeout:()=>1,clearTimeout(){},console:{error(){},warn(){}},isSecureContext:true,Blob,TextEncoder,URL,structuredClone,crypto:globalThis.crypto,performance,Image:class{naturalWidth=180;naturalHeight=180;async decode(){}},ImageData:class{constructor(data,width,height){Object.assign(this,{data,width,height})}}};
  if(draft)context.indexedDB={open(){
    const req={result:{transaction(){const tx={objectStore(){return {
      get(){const r={result:draft};queueMicrotask(()=>r.onsuccess());return r},
      put(value){writes.push(value);queueMicrotask(()=>tx.oncomplete?.())}
    }}};return tx}}};
    queueMicrotask(()=>req.onsuccess());return req
  }};
  context.window=context;
  function enableCamera(width=180,height=180){
    const video=nodes.get('video');Object.assign(video,{videoWidth:width,videoHeight:height,readyState:1,play:async()=>{}});
    context.navigator.mediaDevices={getUserMedia:async()=>{const track={stop(){},getCapabilities(){return {}}};return {getTracks:()=>[track],getVideoTracks:()=>[track]}}};
  }
  return {context:vm.createContext(context),nodes,docListeners,savedSettings,enableCamera,pixelReads,encodes,writes};
}
async function boot(b){
  for(const [,name,source] of scripts)new vm.Script(source,{filename:name+'.js'}).runInContext(b.context);
  await new Promise(resolve=>setImmediate(resolve));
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
  assert.equal(nodes.get('appVersion').textContent,'v0.1.12');
  assert.equal(nodes.get('startupWarning').hidden,true);
  assert.equal(nodes.get('scanButton').disabled,false);
  assert.equal(nodes.get('importButton').disabled,false);
  assert.equal(nodes.get('menuButton').disabled,false);
  // Settings opens and importing triggers the actual file input.
  nodes.get('menuButton').onclick();assert.equal(nodes.get('settingsDialog').open,true);
  nodes.get('importButton').onclick();assert.equal(nodes.get('fileInput').clicked,true);
  // Scannen is now a disclosure, not a direct camera action.
  assert.equal(nodes.get('cameraScreen').hidden,true);
  nodes.get('scanButton').onclick();
  assert.equal(nodes.get('scanOptions').hidden,false);
  assert.equal(nodes.get('cameraScreen').hidden,true);
  await nodes.get('scanSingle').onclick();
  assert.equal(nodes.get('scanOptions').hidden,true);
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

test('Page overview renames a page and launches single-page and combined PDF export correctly',async()=>{
  const blob=new Blob(['test'],{type:'image/jpeg'});
  const page={id:'a',image:blob,source:blob,base:blob,filter:'auto',format:'a4',turns:0};
  const {context,nodes}=browser({name:'Facturen',pages:[page,{...page,id:'b'}]});
  for(const [,name,source] of scripts)new vm.Script(source,{filename:name+'.js'}).runInContext(context);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(nodes.get('appVersion').textContent,'v0.1.12');
  assert.equal(nodes.get('pageList').children.length,2);
  assert.equal(nodes.get('exportButton').hidden,false);
  const cards=nodes.get('pageList').children;
  const firstName=cards[0].children[1].children[0].children[0];
  firstName.listeners.click();
  assert.equal(nodes.get('renameDialog').open,true);
  nodes.get('pageNameInput').value='Factuur december';
  nodes.get('renameForm').listeners.submit({preventDefault(){}});
  assert.equal(nodes.get('pageList').children[0].children[1].children[0].children[0].textContent,'Factuur december');
  const buttons=nodes.get('pageList').children[0].children[1].children[2].children;
  assert.equal(buttons.length,5);
  buttons[4].listeners.click();
  assert.equal(nodes.get('exportName').textContent,'Factuur december');assert.equal(nodes.get('pdfName').value,'Factuur december');assert.equal(nodes.get('exportPageCount').textContent,'1 pagina');
  nodes.get('backButton').onclick();
  nodes.get('exportButton').onclick();
  assert.equal(nodes.get('exportPageCount').textContent,"2 pagina's");assert.equal(nodes.get('pdfName').value,'Facturen');
});

test('Scan menu opens over the button, closes on Escape or an outside click, and starts the chosen mode',async()=>{
  const b=await boot(browser()),n=b.nodes;
  assert.equal(n.get('scanOptions').hidden,true);
  n.get('scanButton').onclick();assert.equal(n.get('scanButton')['aria-expanded'],'true');
  b.docListeners.click({target:n.get('scanSingle')});assert.equal(n.get('scanOptions').hidden,false);
  b.docListeners.click({target:n.get('documentName')});assert.equal(n.get('scanOptions').hidden,true);
  n.get('scanButton').onclick();b.docListeners.keydown({key:'Escape',preventDefault(){}});
  assert.equal(n.get('scanOptions').hidden,true);assert.equal(n.get('scanButton').focused,true);
  n.get('scanButton').onclick();await n.get('scanMultiple').onclick();
  assert.equal(n.get('cameraScreen').hidden,false);assert.equal(n.get('scanOptions').hidden,true);
});
test('Cancel from a newly captured photo goes directly back to the camera, with no confirmation or saved page',async()=>{
  const b=browser();b.enableCamera();await boot(b);const n=b.nodes;
  await n.get('scanSingle').onclick();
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
  await n.get('scanSingle').onclick();await n.get('captureButton').onclick();
  n.get('fullImage').onclick();await n.get('confirmCrop').onclick();
  assert.equal(n.get('filterPaper').value,'original');assert.equal(n.get('filterScreen').hidden,false);
  const image=n.get('filterStage').children[0];assert.equal(image.width,image.height);
  n.get('filterPaper').value='a4';n.get('filterPaper').onchange();
  await new Promise(resolve=>setImmediate(resolve));
  const changed=n.get('filterStage').children[0];assert.ok(changed.height>changed.width);
  n.get('editCrop').onclick();n.get('fullImage').onclick();n.get('cancelCrop').onclick();
  assert.equal(n.get('filterScreen').hidden,false);assert.equal(n.get('filterPaper').value,'a4');
  assert.equal(n.get('filterStage').children[0],changed,'cancel preserves previous enhanced image');
  assert.ok(!n.get('confirmDialog').open);
});
test('Multiple page mode saves and returns to camera; one-page mode returns to the overview',async()=>{
  const b=browser(null,{filter:'color'});b.enableCamera();await boot(b);const n=b.nodes;
  await n.get('scanMultiple').onclick();await n.get('captureButton').onclick();
  n.get('fullImage').onclick();await n.get('confirmCrop').onclick();await n.get('savePage').onclick();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(n.get('cameraScreen').hidden,false);assert.equal(n.get('cameraPageNumber').textContent,'2');
  n.get('backButton').onclick();assert.equal(n.get('pageList').children.length,1);
  await n.get('scanSingle').onclick();await n.get('captureButton').onclick();n.get('fullImage').onclick();
  await n.get('confirmCrop').onclick();await n.get('savePage').onclick();
  assert.equal(n.get('homeScreen').hidden,false);assert.equal(n.get('pageList').children.length,2);
});
test('Clicking the page image opens the same edit screen as the pencil',async()=>{
  const blob=new Blob(['test'],{type:'image/jpeg'}),page={id:'a',image:blob,source:blob,base:blob,filter:'color',format:'original',turns:0,points:[{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}]};
  const b=await boot(browser({pages:[page]})),n=b.nodes;
  const card=n.get('pageList').children[0],thumbnail=card.children[0];
  assert.equal(thumbnail.className,'page-thumb-button');
  assert.equal(thumbnail.children[0].className,'page-thumb');
  assert.equal(card.children[1].children[1].textContent,'Origineel · Origineel');
  await thumbnail.listeners.click();assert.equal(n.get('filterScreen').hidden,false);
  n.get('editCrop').onclick();n.get('cancelCrop').onclick();
  assert.equal(n.get('filterScreen').hidden,false);
});
test('PDF export defaults to one Original option which retains each saved page format',()=>{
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
  await n.get('scanSingle').onclick();await n.get('captureButton').onclick();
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
