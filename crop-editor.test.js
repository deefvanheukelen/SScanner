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
  assert.ok(g.radius>=140&&g.zoom===8);
  assert.ok(g.x-g.radius>=0&&g.x+g.radius<=390&&g.y-g.radius>=0&&g.y+g.radius<=700);
});

test('Pinch-out can show the full photo, even when automatically focused on a tiny document',()=>{
  const r=cropViewport(390,640,1920,1080,q,true,.001);
  const fit=cropViewport(390,640,1920,1080,q,false);
  assert.equal(r.scale,fit.scale);
});
function mockElements(){
  const listeners=new Map(),paint=[],children=[];
  const stage={
    style:{},getBoundingClientRect:()=>({width:390,height:640,left:0,top:0}),
    addEventListener(name,fn){listeners.set(name,fn)},
    insertBefore(el,ref){el.parentElement=this;children.splice(Math.max(0,children.indexOf(ref)),0,el)},
    setPointerCapture(){},hasPointerCapture(){return false}
  };
  const ctx=new Proxy({}, {get:(o,k)=>o[k]??((...args)=>{if(k==='drawImage')paint.push(args)})});
  const raster={style:{},hidden:true,removeAttribute(k){delete this[k]}};
  const overlay={style:{},width:1,height:1,getContext:()=>ctx};
  children.push(raster,overlay);
  const image={width:1920,height:1080,style:{},classList:{add(){}},remove(){const i=children.indexOf(this);if(i>=0)children.splice(i,1)},toBlob(callback){this.completeEncoding=()=>callback(new Blob(['raster'],{type:'image/jpeg'}))}};
  function touch(name,points){let prevented=false;listeners.get(name)({changedTouches:points.map(([identifier,clientX,clientY])=>({identifier,clientX,clientY})),preventDefault(){prevented=true}});assert.ok(prevented,name)}
  const zoomLabel={hidden:true,textContent:""};
  return {stage,raster,overlay,image,touch,children,paint,zoomLabel};
}
test('Both previews render the source immediately, switch to a native image, and pinch using real touch event handlers',async()=>{
  const {CropEditor,ImageViewer}=await import('../js/crop-editor.js');
  const previous={ResizeObserver:globalThis.ResizeObserver,requestAnimationFrame:globalThis.requestAnimationFrame,devicePixelRatio:globalThis.devicePixelRatio};
  globalThis.ResizeObserver=class{observe(){}};
  globalThis.requestAnimationFrame=()=>1;
  globalThis.devicePixelRatio=3;
  try{
    for(const Type of [CropEditor,ImageViewer]){
      const {stage,raster,overlay,image,touch,children,zoomLabel}=mockElements();
      const viewer=new Type(stage,raster,Type===CropEditor?overlay:null,zoomLabel);
      viewer.set(image,Type===CropEditor?q:fullQuad(),Type===CropEditor);
      assert.equal(viewer.display,image);
      assert.ok(children.includes(image));assert.ok(parseFloat(image.style.width)>=366);
      image.completeEncoding();assert.ok(raster.src.startsWith('blob:'));
      raster.onload();
      assert.equal(viewer.display,raster);assert.equal(raster.hidden,false);assert.ok(!children.includes(image));
      assert.ok(parseFloat(raster.style.width)>=366);
      if(Type===CropEditor){assert.equal(overlay.width,780);assert.equal(overlay.height,1280)}
      const old=viewer.rect.scale,points=viewer.get();
      touch('touchstart',[[1,140,320]]);touch('touchstart',[[2,250,320]]);
      assert.equal(zoomLabel.hidden,false);assert.equal(zoomLabel.textContent,"100%");
      touch('touchmove',[[2,325,320]]);viewer.draw();
      assert.ok(viewer.rect.scale>old);
      assert.equal(zoomLabel.textContent,Math.round(viewer.zoom*100)+"%");
      assert.deepEqual(viewer.get(),points);
      touch('touchend',[[2,325,320],[1,140,320]]);
      const expanded=viewer.rect.scale;
      touch('touchstart',[[1,80,320],[2,300,320]]);touch('touchmove',[[1,145,320],[2,235,320]]);viewer.draw();
      assert.ok(viewer.rect.scale<expanded);assert.deepEqual(viewer.get(),points);
      assert.equal(zoomLabel.textContent,Math.round(viewer.zoom*100)+"%");
      touch('touchend',[[1,145,320],[2,235,320]]);
      viewer.clear();assert.equal(zoomLabel.hidden,true);assert.equal(raster.hidden,true);assert.equal(viewer.display,null);
    }
  }finally{for(const [k,v] of Object.entries(previous))if(v===undefined)delete globalThis[k];else globalThis[k]=v}
});
test('Native image decoding failure keeps the actual cropped raster visible',async()=>{
  const {ImageViewer}=await import('../js/crop-editor.js');
  const previous={ResizeObserver:globalThis.ResizeObserver,requestAnimationFrame:globalThis.requestAnimationFrame};
  globalThis.ResizeObserver=class{observe(){}};globalThis.requestAnimationFrame=()=>1;
  try{
    const {stage,raster,image,children}=mockElements(),viewer=new ImageViewer(stage,raster);
    viewer.set(image);image.completeEncoding();raster.onerror();
    assert.equal(viewer.display,image);assert.equal(raster.hidden,true);assert.ok(children.includes(image));
    viewer.clear();
  }finally{for(const [k,v] of Object.entries(previous))if(v===undefined)delete globalThis[k];else globalThis[k]=v}
});

test('Zoom percentage hides shortly after a pinch ends and resets for a new image',async()=>{
  const {ImageViewer}=await import('../js/crop-editor.js');
  const previous={ResizeObserver:globalThis.ResizeObserver,requestAnimationFrame:globalThis.requestAnimationFrame};
  globalThis.ResizeObserver=class{observe(){}};globalThis.requestAnimationFrame=()=>1;
  try{
    const {stage,raster,image,touch,zoomLabel}=mockElements(),viewer=new ImageViewer(stage,raster,null,zoomLabel);
    viewer.set(image);assert.equal(zoomLabel.hidden,true);
    touch('touchstart',[[1,100,300],[2,200,300]]);
    touch('touchmove',[[2,300,300]]);
    assert.equal(zoomLabel.textContent,'200%');
    await new Promise(resolve=>setTimeout(resolve,850));
    assert.equal(zoomLabel.hidden,false,'remains visible during pinch');
    touch('touchend',[[1,100,300],[2,300,300]]);
    assert.equal(zoomLabel.hidden,false);
    await new Promise(resolve=>setTimeout(resolve,850));
    assert.equal(zoomLabel.hidden,true);
    viewer.set(image);assert.equal(viewer.zoom,1);assert.equal(zoomLabel.hidden,true);
    viewer.clear();
  }finally{for(const [k,v] of Object.entries(previous))if(v===undefined)delete globalThis[k];else globalThis[k]=v}
});

test('All four crop edges can be moved by touch, parallel to themselves, without changing opposite corners',async()=>{
  const {CropEditor}=await import('../js/crop-editor.js');
  const previous={ResizeObserver:globalThis.ResizeObserver,requestAnimationFrame:globalThis.requestAnimationFrame};
  globalThis.ResizeObserver=class{observe(){}};globalThis.requestAnimationFrame=()=>1;
  try{
    const rect=[{x:.22,y:.22},{x:.78,y:.22},{x:.78,y:.78},{x:.22,y:.78}];
    for(let i=0;i<4;i++){
      const {stage,raster,overlay,image,touch}=mockElements(),viewer=new CropEditor(stage,raster,overlay);
      viewer.set(image,rect,false);
      const a=viewer.screen(rect[i]),b=viewer.screen(rect[(i+1)%4]),pos={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
      const direction=[[0,-18],[18,0],[0,18],[-18,0]][i];
      const next=[pos.x+direction[0],pos.y+direction[1]];
      touch('touchstart',[[1,pos.x,pos.y]]);assert.equal(viewer.drag,'edge');
      touch('touchmove',[[1,...next]]);touch('touchend',[[1,...next]]);
      const result=viewer.get();
      for(let j=0;j<4;j++){
        if(j===i||j===(i+1)%4){
          assert.ok(Math.abs(result[j].x-rect[j].x-direction[0]/viewer.rect.w)<1e-8);
          assert.ok(Math.abs(result[j].y-rect[j].y-direction[1]/viewer.rect.h)<1e-8);
        }else assert.deepEqual(result[j],rect[j]);
      }
      viewer.clear();
    }
  }finally{for(const [k,v] of Object.entries(previous))if(v===undefined)delete globalThis[k];else globalThis[k]=v}
});
test('Skewed edge stays parallel, clamps at image and quad boundaries, and a second finger restores the initial crop',async()=>{
  const {CropEditor}=await import('../js/crop-editor.js');
  const {validQuad}=await import('../js/vision.js');
  const previous={ResizeObserver:globalThis.ResizeObserver,requestAnimationFrame:globalThis.requestAnimationFrame};
  globalThis.ResizeObserver=class{observe(){}};globalThis.requestAnimationFrame=()=>1;
  try{
    const {stage,raster,overlay,image,touch}=mockElements(),v=new CropEditor(stage,raster,overlay);
    const points=[{x:.15,y:.18},{x:.85,y:.29},{x:.81,y:.80},{x:.19,y:.75}];
    v.set(image,points,false);
    const a=v.screen(points[0]),b=v.screen(points[1]),x=(a.x+b.x)/2,y=(a.y+b.y)/2;
    touch('touchstart',[[1,x,y]]);assert.equal(v.drag,'edge');
    touch('touchmove',[[1,x,y+1000]]);
    let result=v.get();assert.ok(validQuad(result));
    assert.ok(Math.abs((result[1].x-result[0].x)-(points[1].x-points[0].x))<1e-8);
    assert.ok(Math.abs((result[1].y-result[0].y)-(points[1].y-points[0].y))<1e-8);
    touch('touchmove',[[1,x,y-1000]]);result=v.get();assert.ok(validQuad(result));
    assert.ok(Math.min(result[0].y,result[1].y)<1e-8);
    touch('touchstart',[[2,x+45,y+45]]);assert.deepEqual(v.get(),points);
    touch('touchmove',[[2,x+80,y+80]]);assert.deepEqual(v.get(),points);
    touch('touchend',[[1,x,y-1000],[2,x+80,y+80]]);
    v.set(image,points,false);
    const p=v.screen(points[0]);
    touch('touchstart',[[1,p.x,p.y]]);assert.equal(v.drag,0);
    touch('touchmove',[[1,p.x+8,p.y+8]]);touch('touchend',[[1,p.x+8,p.y+8]]);
    assert.notDeepEqual(v.get()[0],points[0]);assert.deepEqual(v.get().slice(1),points.slice(1));
    v.clear();
  }finally{for(const [k,v] of Object.entries(previous))if(v===undefined)delete globalThis[k];else globalThis[k]=v}
});

test('Page carousel follows the finger, eases from release position, and commits only after transition',async()=>{
  const {PageSwipeViewer}=await import('../js/crop-editor.js');
  const previous={ResizeObserver:globalThis.ResizeObserver,requestAnimationFrame:globalThis.requestAnimationFrame};
  globalThis.ResizeObserver=class{observe(){}};globalThis.requestAnimationFrame=()=>1;
  try{
    const {stage,raster,image,touch,zoomLabel}=mockElements(),events=new Map(),track={style:{},addEventListener(k,fn){events.set(k,fn)},removeEventListener(k,fn){if(events.get(k)===fn)events.delete(k)}};
    const side=()=>({hidden:true,removeAttribute(k){delete this[k]}});
    let commits=[],prepared=[];
    const v=new PageSwipeViewer(stage,raster,zoomLabel,{track,current:stage,previous:side(),next:side(),canNavigate:()=>true,onNavigate:async direction=>{prepared.push(direction);return()=>commits.push(direction)}});
    const blob=new Blob(['page'],{type:'image/jpeg'});
    v.set(image);v.setNeighbors(blob,blob,true);
    touch('touchstart',[[1,320,300]]);touch('touchmove',[[1,220,300]]);
    assert.equal(v.offset,-100);assert.equal(track.style.transition,'none');
    touch('touchend',[[1,220,300]]);assert.equal(v.offset,-390);assert.deepEqual(commits,[]);assert.deepEqual(prepared,[1]);
    assert.match(track.style.transition,/cubic-bezier/);
    events.get('transitionend')({target:track,propertyName:'transform'});
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(commits,[1]);assert.equal(v.offset,0);assert.equal(v.animating,false);
    // A diagonal/vertical swipe remains on the current page.
    touch('touchstart',[[1,300,200]]);touch('touchmove',[[1,270,440]]);touch('touchend',[[1,270,440]]);
    await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(commits,[1]);
    // Pinch cancels a page drag. After zooming, horizontal movement pans.
    touch('touchstart',[[1,300,300]]);touch('touchmove',[[1,250,300]]);
    assert.equal(v.offset,-50);
    touch('touchstart',[[2,150,300]]);assert.equal(v.offset,0);
    touch('touchmove',[[2,70,300]]);touch('touchend',[[1,250,300],[2,70,300]]);
    assert.ok(v.zoom>1.015);
    touch('touchstart',[[1,300,300]]);touch('touchmove',[[1,140,300]]);assert.equal(v.drag,'pan');
    touch('touchend',[[1,140,300]]);assert.deepEqual(commits,[1]);assert.equal(v.offset,0);
    v.clear();
  }finally{for(const [k,v] of Object.entries(previous))if(v===undefined)delete globalThis[k];else globalThis[k]=v}
});

test('Page carousel cancels short or cancelled drags and never wraps at the first page',async()=>{
  const {PageSwipeViewer}=await import('../js/crop-editor.js');
  const previous={ResizeObserver:globalThis.ResizeObserver,requestAnimationFrame:globalThis.requestAnimationFrame};
  globalThis.ResizeObserver=class{observe(){}};globalThis.requestAnimationFrame=()=>1;
  try{
    const {stage,raster,image,touch,zoomLabel}=mockElements(),events=new Map(),track={style:{},addEventListener(k,fn){events.set(k,fn)},removeEventListener(k,fn){if(events.get(k)===fn)events.delete(k)}};
    const side=()=>({hidden:true,removeAttribute(k){delete this[k]}});
    let navigations=0;
    const v=new PageSwipeViewer(stage,raster,zoomLabel,{track,current:stage,previous:side(),next:side(),canNavigate:dir=>dir===1,onNavigate:async()=>{navigations++;return()=>{}}});
    const settle=async()=>{events.get('transitionend')?.({target:track,propertyName:'transform'});await new Promise(resolve=>setImmediate(resolve));};
    v.set(image);v.setNeighbors(null,new Blob(['next'],{type:'image/jpeg'}),true);
    touch('touchstart',[[1,100,300]]);touch('touchmove',[[1,280,300]]);
    assert.ok(v.offset>0&&v.offset<180,'resistance at boundary');
    touch('touchend',[[1,280,300]]);await settle();assert.equal(navigations,0);assert.equal(v.offset,0);
    touch('touchstart',[[1,300,300]]);touch('touchmove',[[1,274,300]]);
    touch('touchend',[[1,274,300]]);await settle();assert.equal(navigations,0);assert.equal(v.offset,0);
    touch('touchstart',[[1,300,300]]);touch('touchmove',[[1,120,300]]);
    touch('touchcancel',[[1,120,300]]);await settle();assert.equal(navigations,0);assert.equal(v.offset,0);
    v.clear();
  }finally{for(const [k,v] of Object.entries(previous))if(v===undefined)delete globalThis[k];else globalThis[k]=v}
});
