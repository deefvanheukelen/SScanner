import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
const scripts=[...html.matchAll(/<script id="(sumpel-(?:bootstrap|runtime))">([\s\S]*?)<\/script>/g)];
const markup=html.replace(/<script[\s\S]*?<\/script>/g,'');
function browser(){
  const nodes=new Map();
  for(const [,id] of markup.matchAll(/\bid="([^"]+)"/g)){
    nodes.set(id,{id,style:{},hidden:false,disabled:false,dataset:{},listeners:{},classList:{add(){}},addEventListener(name,fn){this.listeners[name]=fn},removeAttribute(){},setAttribute(){},replaceChildren(){},getContext(){return {clearRect(){}}},getBoundingClientRect(){return {width:390,height:640,left:0,top:0}},click(){this.clicked=true},showModal(){this.open=true},close(){this.open=false}});
  }
  const doc={documentElement:{dataset:{}},getElementById(id){assert.ok(nodes.has(id),'Unknown element '+id);return nodes.get(id)},querySelectorAll(){return []},addEventListener(){},hidden:false};
  const context={document:doc,navigator:{},localStorage:{getItem(){return null},setItem(){}},ResizeObserver:class{observe(){}},matchMedia:()=>({matches:false,addEventListener(){}}),requestAnimationFrame:()=>1,addEventListener(){},scrollTo(){},location:{reload(){}},setTimeout:()=>1,clearTimeout(){},console:{error(){},warn(){}},isSecureContext:true,Blob,TextEncoder,URL,structuredClone,crypto:globalThis.crypto};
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
  assert.equal(nodes.get('appVersion').textContent,'v0.1.6');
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
