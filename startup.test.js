import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
const scripts=[...html.matchAll(/<script id="(sumpel-(?:bootstrap|runtime))">([\s\S]*?)<\/script>/g)];
const markup=html.replace(/<script[\s\S]*?<\/script>/g,'');
function browser(draft=null){
  const nodes=new Map();
  function element(id=''){return {id,style:{},hidden:false,disabled:false,dataset:{},listeners:{},children:[],classList:{add(){}},addEventListener(name,fn){this.listeners[name]=fn},removeAttribute(){},setAttribute(name,value){this[name]=value},replaceChildren(...args){this.children=args},append(...args){this.children.push(...args)},getContext(){return {clearRect(){}}},getBoundingClientRect(){return {width:390,height:640,left:0,top:0}},click(){this.clicked=true},showModal(){this.open=true},close(){this.open=false},focus(){},select(){}}}
  for(const [,id] of markup.matchAll(/\bid="([^"]+)"/g))nodes.set(id,element(id));
  const doc={documentElement:{dataset:{}},getElementById(id){assert.ok(nodes.has(id),'Unknown element '+id);return nodes.get(id)},querySelectorAll(){return []},createElement:()=>element(),createElementNS:()=>element(),addEventListener(){},hidden:false};
  const context={document:doc,navigator:{},localStorage:{getItem(){return null},setItem(){}},ResizeObserver:class{observe(){}},matchMedia:()=>({matches:false,addEventListener(){}}),requestAnimationFrame:()=>1,addEventListener(){},scrollTo(){},location:{reload(){}},setTimeout:()=>1,clearTimeout(){},console:{error(){},warn(){}},isSecureContext:true,Blob,TextEncoder,URL,structuredClone,crypto:globalThis.crypto};
  if(draft)context.indexedDB={open(){
    const req={result:{transaction(){return {objectStore(){return {get(){const r={result:draft};queueMicrotask(()=>r.onsuccess());return r},put(){}}}}}}};queueMicrotask(()=>req.onsuccess());return req
  }};
  context.window=context;
  return {context:vm.createContext(context),nodes};
}
test('The actual distributed HTML starts with no external JavaScript files available',async()=>{
  assert.equal(scripts.length,2);
  assert.ok(!/<script[^>]+src=/.test(html));
  const {context,nodes}=browser();
  // Execute the exact inline code, not just imported utility functions.
  for(const [,name,source] of scripts)new vm.Script(source,{filename:name+'.js'}).runInContext(context);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(context.document.documentElement.dataset.appReady,'true');
  assert.equal(nodes.get('appVersion').textContent,'v0.1.9');
  assert.equal(nodes.get('startupWarning').hidden,true);
  assert.equal(nodes.get('scanButton').disabled,false);
  assert.equal(nodes.get('importButton').disabled,false);
  assert.equal(nodes.get('menuButton').disabled,false);
  // Settings opens and importing triggers the actual file input.
  nodes.get('menuButton').onclick();assert.equal(nodes.get('settingsDialog').open,true);
  nodes.get('importButton').onclick();assert.equal(nodes.get('fileInput').clicked,true);
  // Even without a camera, the scan action opens the camera screen.
  nodes.get('scanButton').onclick();
  await new Promise(resolve=>setImmediate(resolve));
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
  assert.equal(nodes.get('appVersion').textContent,'v0.1.9');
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
