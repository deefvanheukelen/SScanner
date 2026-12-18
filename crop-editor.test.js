import test from 'node:test';
import assert from 'node:assert/strict';
import {cropViewport} from '../js/crop-editor.js';
import {fullQuad} from '../js/vision.js';
const q=[{x:.35,y:.12},{x:.65,y:.14},{x:.67,y:.84},{x:.33,y:.86}];
function shown(r,p){return {x:r.x+p.x*r.w,y:r.y+p.y*r.h}}
test('Focus enlarges a portrait document in a landscape camera image without losing corners',()=>{
  const w=390,h=640,fit=cropViewport(w,h,1920,1080,q,false),focus=cropViewport(w,h,1920,1080,q,true);
  assert.ok(focus.scale>fit.scale*2);
  for(const p of q){const v=shown(focus,p);assert.ok(v.x>=focus.pad-1e-8&&v.x<=w-focus.pad+1e-8);assert.ok(v.y>=focus.pad-1e-8&&v.y<=h-focus.pad+1e-8)}
});
test('Zooming out shows the entire unmodified original image',()=>{
  const r=cropViewport(390,640,1920,1080,q,false);
  assert.ok(r.x>=0&&r.y>=0&&r.x+r.w<=390&&r.y+r.h<=640);
  assert.equal(r.w/r.h,1920/1080);
});
test('Fitting the entire page is safe on a short landscape screen',()=>{
  const r=cropViewport(800,230,1080,1920,fullQuad(),true);
  assert.ok(r.x>=0&&r.y>=0&&r.x+r.w<=800&&r.y+r.h<=230);
});
test('Viewport mapping is reversible and does not change original crop coordinates',()=>{
  const original=JSON.stringify(q),r=cropViewport(390,640,1920,1080,q,true);
  for(const p of q){const v=shown(r,p);assert.ok(Math.abs((v.x-r.x)/r.w-p.x)<1e-10);assert.ok(Math.abs((v.y-r.y)/r.h-p.y)<1e-10)}
  assert.equal(JSON.stringify(q),original);
});
test('Larger user zoom permits panning to both original image boundaries',()=>{
  const w=390,h=730,iw=1920,ih=1080;
  const left=cropViewport(w,h,iw,ih,q,false,3,{x:1e6,y:1e6});
  const right=cropViewport(w,h,iw,ih,q,false,3,{x:-1e6,y:-1e6});
  assert.ok(left.scale>cropViewport(w,h,iw,ih,q,false).scale*2.9);
  assert.ok(Math.abs(left.x-left.pad)<1e-8);
  assert.ok(Math.abs(right.x+right.w-(w-right.pad))<1e-8);
});
test('Phone magnifier is large and stays in the work area',async()=>{
  const {magnifierGeometry}=await import('../js/crop-editor.js');
  const g=magnifierGeometry(390,700,{x:40,y:40});
  assert.ok(g.radius>=120&&g.zoom===8);
  assert.ok(g.x-g.radius>=0&&g.x+g.radius<=390&&g.y-g.radius>=0&&g.y+g.radius<=700);
});

test('Pinch-out can show the full photo, even when automatically focused on a tiny document',()=>{
  const r=cropViewport(390,640,1920,1080,q,true,.001);
  const fit=cropViewport(390,640,1920,1080,q,false);
  assert.equal(r.scale,fit.scale);
});
test('Both editors draw into the stage at CSS-pixel size and support two-finger pinch',async()=>{
  const {CropEditor,ImageViewer}=await import('../js/crop-editor.js');
  const previous={ResizeObserver:globalThis.ResizeObserver,requestAnimationFrame:globalThis.requestAnimationFrame,devicePixelRatio:globalThis.devicePixelRatio};
  globalThis.ResizeObserver=class{observe(){}};
  globalThis.requestAnimationFrame=()=>1;
  globalThis.devicePixelRatio=3;
  try{
    for(const Type of [CropEditor,ImageViewer]){
      const stage={getBoundingClientRect:()=>({width:390,height:640,left:0,top:0})};
      const calls=[];const ctx=new Proxy({}, {get:(o,k)=>o[k]??((...args)=>{if(k==='drawImage')calls.push(args)})});
      const canvas={style:{},width:1,height:1,getContext:()=>ctx,addEventListener(){},setPointerCapture(){},hasPointerCapture(){return false}};
      const viewer=new Type(canvas,stage),image={width:1920,height:1080};
      viewer.set(image,Type===CropEditor?q:fullQuad(),Type===CropEditor);
      assert.equal(canvas.style.width,'390px');assert.equal(canvas.style.height,'640px');
      assert.equal(canvas.width,780);assert.equal(canvas.height,1280);
      assert.equal(calls[0][0],image);assert.ok(calls[0][3]>=366);
      const event=(id,x,y)=>({pointerId:id,clientX:x,clientY:y,preventDefault(){}});
      const old=viewer.rect.scale,points=viewer.get();
      viewer.down(event(1,140,320));viewer.down(event(2,250,320));viewer.move(event(2,325,320));
      assert.ok(viewer.rect.scale>old);
      assert.deepEqual(viewer.get(),points);
      viewer.up(event(2,325,320));viewer.up(event(1,140,320));
    }
  }finally{for(const [k,v] of Object.entries(previous))if(v===undefined)delete globalThis[k];else globalThis[k]=v}
});
