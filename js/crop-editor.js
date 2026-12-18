import {fullQuad,validQuad} from './vision.js';

// View-only transform. It never warps or reduces the original photo.
export function cropViewport(w,h,iw,ih,points,focused=true,zoom=1,pan={x:0,y:0}){
  const pad=Math.min(12,w/8,h/8),aw=w-2*pad,ah=h-2*pad;
  if(aw<=0||ah<=0||iw<=0||ih<=0)return null;
  const fit=Math.min(aw/iw,ah/ih);
  let minX=0,maxX=1,minY=0,maxY=1;
  if(focused&&validQuad(points)){
    const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
    minX=Math.min(...xs);maxX=Math.max(...xs);minY=Math.min(...ys);maxY=Math.max(...ys);
    const extraX=(maxX-minX)*.022,extraY=(maxY-minY)*.022;
    minX=Math.max(0,minX-extraX);maxX=Math.min(1,maxX+extraX);
    minY=Math.max(0,minY-extraY);maxY=Math.min(1,maxY+extraY);
  }
  const baseScale=Math.max(fit,Math.min(aw/((maxX-minX)*iw),ah/((maxY-minY)*ih)));
  const scale=Math.max(fit,Math.min(baseScale*8,baseScale*zoom)),dw=iw*scale,dh=ih*scale,cx=(minX+maxX)/2,cy=(minY+maxY)/2;
  const place=(size,drawn,center,offset=0)=>drawn<=size-2*pad?(size-drawn)/2:Math.max(size-pad-drawn,Math.min(pad,size/2-center*drawn+offset));
  const baseX=place(w,dw,cx),baseY=place(h,dh,cy);
  const shifted=(size,drawn,base,offset)=>drawn<=size-2*pad?base:Math.max(size-pad-drawn,Math.min(pad,base+offset));
  return {x:shifted(w,dw,baseX,pan.x),y:shifted(h,dh,baseY,pan.y),w:dw,h:dh,scale,pad,baseX,baseY};
}
export function magnifierGeometry(w,h,corner){
  const radius=Math.min(145,w*.36,h*.34),gap=8;
  return {radius,x:Math.max(radius+gap,Math.min(w-radius-gap,w/2)),
    y:corner.y<h/2?h-radius-gap:radius+gap,zoom:8};
}

// The raster is a real image element at its natural resolution. A source
// canvas is mounted directly while its blob is prepared, no second rendering
// canvas and no device-pixel-ratio calculation for the photo itself.
export class ImageViewer {
  constructor(stage,raster,overlay=null,zoomLabel=null,rasterHost=stage){
    Object.assign(this,{stage,raster,rasterHost,zoomLabel,zoomTimer:null,canvas:overlay,ctx:overlay?.getContext('2d'),image:null,points:fullQuad(),focused:false,zoom:1,pan:{x:0,y:0},revision:0,drag:null,pointers:new Map(),pinch:null,frame:null,rect:null,display:null,url:null,generation:0});
    this.focusPoints=this.points;
    stage.style.touchAction='none';
    // Native TouchEvents cover Android browsers/PWAs; mouse/pen are separate.
    this.touchMode='ontouchstart' in globalThis || (globalThis.navigator?.maxTouchPoints||0)>0;
    for(const [name,handler] of [['touchstart','down'],['touchmove','move'],['touchend','up'],['touchcancel','up']]){
      stage.addEventListener(name,e=>{if(!this.image)return;e.preventDefault();
        for(const t of e.changedTouches)this[handler]({pointerId:t.identifier,clientX:t.clientX,clientY:t.clientY,preventDefault(){},nativeTouch:true,cancelled:name==='touchcancel'});
      },{passive:false});
    }
    for(const [name,handler] of [['pointerdown','down'],['pointermove','move'],['pointerup','up'],['pointercancel','up'],['lostpointercapture','up']]){
      stage.addEventListener(name,e=>{if(e.pointerType==='touch'&&this.touchMode)return;this[handler](e)});
    }
    stage.addEventListener('wheel',e=>{
      if(!this.rect)return;
      e.preventDefault();this.revision++;const pos=this.position(e);
      this.zoomAt(this.zoom*Math.exp(-e.deltaY*.002),this.originalAt(pos),pos);this.showZoom();
    },{passive:false});
    this.resize=new ResizeObserver(()=>this.scheduleDraw());this.resize.observe(stage);
  }
  get(){return this.points.map(p=>({...p}))}
  showZoom(hold=false){
    if(!this.zoomLabel)return;
    clearTimeout(this.zoomTimer);
    this.zoomLabel.textContent=Math.round(this.zoom*100)+'%';
    this.zoomLabel.hidden=false;
    if(!hold)this.zoomTimer=setTimeout(()=>this.hideZoom(),800);
  }
  hideZoom(){
    clearTimeout(this.zoomTimer);this.zoomTimer=null;
    if(this.zoomLabel)this.zoomLabel.hidden=true;
  }
  releaseRaster(){
    if(this.url)URL.revokeObjectURL(this.url);this.url=null;
    this.raster.removeAttribute('src');this.raster.hidden=true;
    if(this.display&&this.display!==this.raster)this.display.remove();
    this.display=null;
  }
  set(image,points=fullQuad(),focused=false,encodedBlob=null){
    // Reset geometry only for a new image. A selected filter does not reset
    // pinch/position if replaceImage() is used.
    this.hideZoom();this.points=points.map(p=>({...p}));this.drag=null;this.edgeDrag=null;this.pinch=null;this.pointers.clear();
    this.focused=focused;this.focusPoints=this.get();this.zoom=1;this.pan={x:0,y:0};this.revision++;this.rect=null;
    this.replaceImage(image,encodedBlob);
  }
  replaceImage(image,encodedBlob=null){
    if(!image||!image.width||!image.height)throw new Error('Geen geldig scanvoorbeeld.');
    if(image===this.image&&this.display){this.draw();return}
    const generation=++this.generation;
    this.releaseRaster();this.image=image;
    // The existing source canvas already has real pixels. Place it directly
    // on screen until the decoded native IMG is ready (no blank transition).
    this.display=image;image.classList.add('bitmap-layer');
    this.rasterHost.insertBefore(image,this.raster);this.draw();this.scheduleDraw();
    // A captured fallback canvas must be JPEG-encoded once anyway. Reuse
    // this same encoding for persistence, even if the viewer is closed.
    let finish;
    this.encoded=new Promise(resolve=>{finish=resolve});
    const commit=blob=>{
      finish(blob||null);
      if(!blob||generation!==this.generation)return;
      const url=URL.createObjectURL(blob);this.url=url;
      const loaded=()=>{
        if(generation!==this.generation)return;
        this.raster.hidden=false;this.display=this.raster;this.draw();image.remove();
      };
      this.raster.onload=loaded;
      this.raster.onerror=()=>{if(generation===this.generation){this.raster.hidden=true;this.display=image;this.draw()}};
      this.raster.src=url;
    };
    try{if(encodedBlob)commit(encodedBlob);else image.toBlob(commit,'image/jpeg',.98)}catch{
      finish(null); // The direct canvas stays visible if encoding fails.
    }
  }
  clear(){this.hideZoom();this.generation++;this.releaseRaster();this.image=null;this.encoded=null;this.rect=null;this.pointers.clear();this.drag=null;this.edgeDrag=null;this.pinch=null;if(this.ctx)this.ctx.clearRect(0,0,this.canvas.width,this.canvas.height)}
  position(e){const r=this.stage.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top}}
  screen(p){return {x:this.rect.x+p.x*this.rect.w,y:this.rect.y+p.y*this.rect.h}}
  originalAt(p){return {x:(p.x-this.rect.x)/this.rect.w,y:(p.y-this.rect.y)/this.rect.h}}
  viewport(w,h,zoom=this.zoom,pan=this.pan){return cropViewport(w,h,this.image.width,this.image.height,this.focusPoints,this.focused,zoom,pan)}
  zoomAt(zoom,anchor,pos){
    const box=this.stage.getBoundingClientRect();if(!box.width||!box.height)return;
    const base=this.viewport(box.width,box.height,1),fit=cropViewport(box.width,box.height,this.image.width,this.image.height,this.focusPoints,false);
    this.zoom=Math.max(fit.scale/base.scale,Math.min(8,zoom));
    const r=this.viewport(box.width,box.height,this.zoom,{x:0,y:0});
    this.pan={x:pos.x-anchor.x*r.w-r.baseX,y:pos.y-anchor.y*r.h-r.baseY};
    // Compute mapping immediately for the next event; paint at most once/frame.
    this.rect=this.viewport(box.width,box.height);this.scheduleDraw();
  }
  pair(){const [a,b]=this.pointers.values();return {mid:{x:(a.x+b.x)/2,y:(a.y+b.y)/2},distance:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))}}
  startPinch(){
    const pair=this.pair();this.drag=null;this.edgeDrag=null;
    if(this.startPoints)this.points=this.startPoints;
    this.pinch={distance:pair.distance,zoom:this.zoom,anchor:this.originalAt(pair.mid)};this.showZoom(true);
    this.scheduleDraw();
  }
  down(e){
    if(!this.image||!this.rect||this.pointers.size>=2||this.pointers.has(e.pointerId))return;
    const pos=this.position(e);this.pointers.set(e.pointerId,pos);this.revision++;
    if(!e.nativeTouch)try{this.stage.setPointerCapture(e.pointerId)}catch{}
    e.preventDefault();
    if(this.pointers.size===2){this.startPinch();return}
    this.startPoints=this.get();this.startDrag(pos);this.scheduleDraw();
  }
  startDrag(pos){this.drag='pan';this.last=pos}
  move(e){
    if(!this.pointers.has(e.pointerId)||!this.rect)return;
    const pos=this.position(e);this.pointers.set(e.pointerId,pos);e.preventDefault();
    if(this.pinch&&this.pointers.size===2){
      const pair=this.pair();this.zoomAt(this.pinch.zoom*pair.distance/this.pinch.distance,this.pinch.anchor,pair.mid);this.showZoom(true);return;
    }
    if(this.drag==='pan'){
      this.pan.x+=pos.x-this.last.x;this.pan.y+=pos.y-this.last.y;this.last=pos;this.scheduleDraw()
    }else if(typeof this.drag==='number')this.moveCorner(pos);
    else if(this.drag==='edge')this.moveEdge(pos);
  }
  up(e){
    if(!this.pointers.delete(e.pointerId))return;
    const wasPinching=Boolean(this.pinch);this.pinch=null;this.drag=null;this.edgeDrag=null;this.startPoints=null;
    if(wasPinching)this.showZoom();
    if(this.pointers.size===1){this.drag='pan';this.last=this.pointers.values().next().value}
    if(!e.nativeTouch&&this.stage.hasPointerCapture?.(e.pointerId))this.stage.releasePointerCapture(e.pointerId);
    this.scheduleDraw();
  }
  scheduleDraw(){if(this.frame===null)this.frame=requestAnimationFrame(()=>{this.frame=null;this.draw()})}
  draw(){
    const box=this.stage.getBoundingClientRect(),w=box.width,h=box.height;
    if(!w||!h||!this.image||!this.display)return;
    this.rect=this.viewport(w,h);if(!this.rect)return;
    const r=this.rect;this.pan={x:r.x-r.baseX,y:r.y-r.baseY};
    Object.assign(this.display.style,{position:'absolute',left:'0',top:'0',width:r.w+'px',height:r.h+'px',maxWidth:'none',maxHeight:'none',transform:'translate3d('+r.x+'px,'+r.y+'px,0)',display:'block',pointerEvents:'none'});
    if(!this.canvas)return;
    const c=this.canvas,dpr=Math.min(globalThis.devicePixelRatio||1,2),cw=Math.max(1,Math.round(w*dpr)),ch=Math.max(1,Math.round(h*dpr));
    c.style.width=w+'px';c.style.height=h+'px';
    if(c.width!==cw)c.width=cw;if(c.height!==ch)c.height=ch;
    const ctx=this.ctx;ctx.setTransform(cw/w,0,0,ch/h,0,0);ctx.clearRect(0,0,w,h);
    this.drawOverlay(ctx,w,h,r);
  }
  drawOverlay(){}
}

// A three-panel carousel. The current ImageViewer remains responsible for
// pinch zoom and panning; only a one-finger horizontal drag at fit size moves
// the track. Both neighboring images are mounted before the gesture starts.
export class PageSwipeViewer extends ImageViewer {
  constructor(stage,raster,zoomLabel,{track,current,previous,next,onNavigate,onBlocked,onError,canNavigate}){
    super(stage,raster,null,zoomLabel,current);
    Object.assign(this,{track,previous,next,onNavigate,onBlocked,onError,canNavigate,neighbors:{},offset:0,animating:false,swipeSerial:0,finishAnimation:null,swipeEnabled:false});
  }
  setNeighbors(previous,next,enabled=true){
    this.swipeEnabled=enabled;
    for(const [key,element,blob] of [['previous',this.previous,previous],['next',this.next,next]]){
      const old=this.neighbors[key];
      if(old?.blob===blob)continue;
      if(old?.url)URL.revokeObjectURL(old.url);
      if(blob){const url=URL.createObjectURL(blob);this.neighbors[key]={blob,url};element.src=url;element.hidden=false}
      else{delete this.neighbors[key];element.removeAttribute('src');element.hidden=true}
    }
  }
  setOffset(value){this.offset=value;this.track.style.transform='translate3d('+value+'px,0,0)'}
  stopMotion(){
    this.swipeSerial++;this.finishAnimation?.();this.finishAnimation=null;this.animating=false;
    this.track.style.transition='none';this.setOffset(0);this.gesture=null;
  }
  clear(){this.stopMotion();this.setNeighbors(null,null,false);super.clear()}
  down(e){if(!this.animating)super.down(e)}
  startDrag(pos){
    if(!this.swipeEnabled||this.zoom>1.015){super.startDrag(pos);return}
    this.drag='page';this.gesture={start:pos,last:pos,t:performance.now(),axis:null,dx:0};
    this.track.style.transition='none';
  }
  startPinch(){this.track.style.transition='none';this.setOffset(0);this.gesture=null;super.startPinch()}
  move(e){
    if(this.drag!=='page'||!this.gesture){super.move(e);return}
    if(!this.pointers.has(e.pointerId))return;
    const pos=this.position(e),g=this.gesture;this.pointers.set(e.pointerId,pos);e.preventDefault();
    const dx=pos.x-g.start.x,dy=pos.y-g.start.y;
    if(!g.axis&&Math.hypot(dx,dy)>9)g.axis=Math.abs(dx)>Math.abs(dy)*1.12?'x':'y';
    g.last=pos;g.dx=dx;
    if(g.axis!=='x')return;
    const width=this.stage.getBoundingClientRect().width,dir=dx<0?1:-1;
    const exists=dir===1?this.neighbors.next:this.neighbors.previous;
    this.setOffset(exists?Math.max(-width,Math.min(width,dx)):Math.max(-width*.18,Math.min(width*.18,dx*.23)));
  }
  animateTo(value,duration){
    this.finishAnimation?.();
    if(Math.abs(this.offset-value)<.5){this.setOffset(value);return Promise.resolve()}
    // CSS transition starts at the exact finger position, never at the
    // initial page position. Only transform is animated (compositor layer).
    this.track.style.transition='transform '+duration+'ms cubic-bezier(.22,.61,.36,1)';
    return new Promise(resolve=>{
      let timer=null;
      const done=()=>{
        clearTimeout(timer);this.track.removeEventListener('transitionend',end);
        if(this.finishAnimation===done)this.finishAnimation=null;
        resolve();
      };
      const end=e=>{if(e.target===this.track&&e.propertyName==='transform')done()};
      this.finishAnimation=done;this.track.addEventListener('transitionend',end);
      timer=setTimeout(done,duration+85);this.setOffset(value);
    });
  }
  async finishSwipe(direction){
    if(this.animating)return;
    const serial=++this.swipeSerial;this.animating=true;
    const width=this.stage.getBoundingClientRect().width;
    if(direction&&(!this.canNavigate?.(direction)||!(direction===1?this.neighbors.next:this.neighbors.previous))){
      this.onBlocked?.(direction);direction=0;
    }
    const reduce=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const target=direction?-direction*width:0,duration=reduce?0:Math.max(145,Math.min(260,Math.round(160+90*Math.abs(target-this.offset)/Math.max(1,width))));
    // Decode the destination concurrently with the transition. Until it is
    // ready the already mounted neighbor stays centered, never a blank frame.
    try{
      const motion=duration?this.animateTo(target,duration):(this.setOffset(target),Promise.resolve());
      const prepared=direction?this.onNavigate(direction):null;
      const [,apply]=await Promise.all([motion,prepared]);
      if(serial!==this.swipeSerial)return;
      if(direction&&typeof apply==='function'){
        this.track.style.transition='none';
        // Replace the center and reset the track in the same rendering frame.
        this.setOffset(0);apply();
      }else if(direction){await this.animateTo(0,190)}
    }catch(error){
      if(serial!==this.swipeSerial)return;
      await this.animateTo(0,190);this.onError?.(error);
    }finally{
      if(serial===this.swipeSerial){this.track.style.transition='none';this.setOffset(0);this.animating=false}
    }
  }
  up(e){
    if(this.drag==='page'&&this.gesture&&this.pointers.has(e.pointerId)){
      const g=this.gesture,w=this.stage.getBoundingClientRect().width,dx=g.dx,elapsed=Math.max(1,performance.now()-g.t);
      const cancelled=e.cancelled||e.type==='pointercancel'||e.type==='lostpointercapture';
      const advance=!cancelled&&g.axis==='x'&&(Math.abs(dx)>=w*.22||Math.abs(dx)>40&&Math.abs(dx)/elapsed>.45);
      this.gesture=null;super.up(e);
      // A vertical movement or small horizontal drag settles back to center.
      this.finishSwipe(advance?(dx<0?1:-1):0);return;
    }
    super.up(e);
  }
}

export class CropEditor extends ImageViewer {
  set(image,points,focused=true,encodedBlob=null){super.set(image,points,focused,encodedBlob)}
  startDrag(pos){
    const ps=this.points.map(p=>this.screen(p));
    const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
    // Corners remain easy to grab, but on a tiny document don't let their
    // touch zones cover the entire edge handle.
    let which=-1,d=Infinity;
    ps.forEach((p,i)=>{
      const radius=Math.min(32,.32*Math.min(distance(p,ps[(i+3)%4]),distance(p,ps[(i+1)%4])));
      const n=distance(p,pos);if(n<=radius&&n<d){d=n;which=i}
    });
    if(which>=0){
      this.drag=which;const origin=ps[which];this.offset={x:origin.x-pos.x,y:origin.y-pos.y};return;
    }
    // Hit-test the entire line, not just its midpoint handle.
    let nearest=null;
    for(let i=0;i<4;i++){
      const a=ps[i],b=ps[(i+1)%4],vx=b.x-a.x,vy=b.y-a.y,len=Math.hypot(vx,vy);
      if(len<1)continue;
      const t=((pos.x-a.x)*vx+(pos.y-a.y)*vy)/(len*len);
      if(t<0||t>1)continue;
      const gap=Math.hypot(pos.x-a.x-t*vx,pos.y-a.y-t*vy);
      if(gap<=24&&(!nearest||gap<nearest.gap))nearest={index:i,gap,nx:-vy/len,ny:vx/len};
    }
    if(nearest){
      this.drag='edge';this.edgeDrag={...nearest,pos:{...pos},points:this.get(),w:this.rect.w,h:this.rect.h};return;
    }
    super.startDrag(pos);
  }
  moveEdge(pos){
    const e=this.edgeDrag;if(!e)return;
    const ids=[e.index,(e.index+1)%4],dx=e.nx/e.w,dy=e.ny/e.h;
    // Translate both adjacent corners by the same vector, perpendicular
    // to the selected edge. It therefore stays parallel to itself.
    let delta=(pos.x-e.pos.x)*e.nx+(pos.y-e.pos.y)*e.ny,lo=-Infinity,hi=Infinity;
    for(const i of ids)for(const [v,step] of [[e.points[i].x,dx],[e.points[i].y,dy]]){
      if(Math.abs(step)<1e-12)continue;
      const a=-v/step,b=(1-v)/step;lo=Math.max(lo,Math.min(a,b));hi=Math.min(hi,Math.max(a,b));
    }
    delta=Math.max(lo,Math.min(hi,delta));
    const clamp=v=>Math.max(0,Math.min(1,v));
    const at=value=>e.points.map((p,i)=>ids.includes(i)?{x:clamp(p.x+value*dx),y:clamp(p.y+value*dy)}:{...p});
    let next=at(delta);
    if(!validQuad(next)){
      // Stop at the last valid convex quad rather than letting an edge
      // cross its opposite edge or suddenly reverse the corner ordering.
      let good=0,bad=1;
      for(let j=0;j<20;j++){const t=(good+bad)/2;if(validQuad(at(delta*t)))good=t;else bad=t}
      next=at(delta*good);
    }
    if(validQuad(next)){this.points=next;this.scheduleDraw()}
  }
  moveCorner(pos){
    const r=this.rect,box=this.stage.getBoundingClientRect(),clamp=v=>Math.max(0,Math.min(1,v));
    const px=Math.max(r.pad,Math.min(box.width-r.pad,pos.x+this.offset.x)),py=Math.max(r.pad,Math.min(box.height-r.pad,pos.y+this.offset.y));
    const next=this.get();next[this.drag]={x:clamp((px-r.x)/r.w),y:clamp((py-r.y)/r.h)};
    if(validQuad(next)){this.points=next;this.scheduleDraw()}
  }
  drawOverlay(ctx,w,h,r){
    const ps=this.points.map(p=>this.screen(p));
    ctx.beginPath();ctx.rect(r.x,r.y,r.w,r.h);
    ps.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();
    ctx.fillStyle='rgba(0,0,0,.32)';ctx.fill('evenodd');
    ctx.beginPath();ps.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();
    ctx.strokeStyle='#49e5ac';ctx.lineWidth=2.5;ctx.stroke();
    // Short, distinct midpoint handles indicate that the entire side is
    // draggable. The corners keep their own circular handles.
    ps.forEach((p,i)=>{
      const b=ps[(i+1)%4],dx=b.x-p.x,dy=b.y-p.y,len=Math.hypot(dx,dy);
      if(len<24)return;
      const cx=(p.x+b.x)/2,cy=(p.y+b.y)/2,half=Math.min(11,len*.15);
      const x=dx/len*half,y=dy/len*half;
      ctx.save();ctx.lineCap='round';ctx.beginPath();ctx.moveTo(cx-x,cy-y);ctx.lineTo(cx+x,cy+y);
      ctx.strokeStyle='#176ac4';ctx.lineWidth=11;ctx.stroke();
      ctx.strokeStyle=this.drag==='edge'&&this.edgeDrag?.index===i?'#49e5ac':'#fff';ctx.lineWidth=6;ctx.stroke();ctx.restore();
    });
    ps.forEach((p,i)=>{ctx.beginPath();ctx.arc(p.x,p.y,i===this.drag?12:10,0,Math.PI*2);ctx.fillStyle='#fff';ctx.fill();ctx.strokeStyle='#176ac4';ctx.lineWidth=3;ctx.stroke()});
    if(typeof this.drag==='number'){
      const p=this.points[this.drag],corner=this.screen(p),{x:cx,y:cy,radius:rad,zoom}=magnifierGeometry(w,h,corner);
      const sw=rad*2/(zoom*r.scale);
      ctx.save();ctx.beginPath();ctx.arc(cx,cy,rad,0,Math.PI*2);ctx.clip();
      ctx.fillStyle='#18232c';ctx.fillRect(cx-rad,cy-rad,rad*2,rad*2);
      ctx.drawImage(this.image,p.x*this.image.width-sw/2,p.y*this.image.height-sw/2,sw,sw,cx-rad,cy-rad,rad*2,rad*2);
      ctx.restore();ctx.beginPath();ctx.arc(cx,cy,rad,0,Math.PI*2);ctx.strokeStyle='#fff';ctx.lineWidth=3;ctx.stroke();
      ctx.beginPath();ctx.moveTo(cx-16,cy);ctx.lineTo(cx+16,cy);ctx.moveTo(cx,cy-16);ctx.lineTo(cx,cy+16);ctx.strokeStyle='#49e5ac';ctx.lineWidth=2;ctx.stroke();
    }
  }
}
