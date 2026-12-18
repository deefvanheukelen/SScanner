import {fullQuad,validQuad} from './vision.js?v=0.1.4';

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
  const radius=Math.min(126,w*.32,h*.30),gap=8;
  return {radius,x:corner.x<w/2?w-radius-gap:radius+gap,
    y:corner.y<h/2?h-radius-gap:radius+gap,zoom:8};
}
// A stage owns layout; the backing canvas may never determine its size.
export class ImageViewer {
  constructor(canvas,stage=canvas.parentElement){
    Object.assign(this,{canvas,stage,ctx:canvas.getContext('2d'),image:null,points:fullQuad(),focused:false,zoom:1,pan:{x:0,y:0},revision:0,drag:null,pointers:new Map(),pinch:null,frame:null,rect:null});
    this.focusPoints=this.points;
    canvas.style.touchAction='none';
    canvas.addEventListener('pointerdown',e=>this.down(e));
    canvas.addEventListener('pointermove',e=>this.move(e));
    for(const name of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(name,e=>this.up(e));
    canvas.addEventListener('wheel',e=>{
      if(!this.rect)return;
      e.preventDefault();this.revision++;const pos=this.position(e);
      this.zoomAt(this.zoom*Math.exp(-e.deltaY*.002),this.originalAt(pos),pos);
    },{passive:false});
    this.resize=new ResizeObserver(()=>this.scheduleDraw());this.resize.observe(stage);
  }
  get(){return this.points.map(p=>({...p}))}
  set(image,points=fullQuad(),focused=false){
    this.image=image;this.points=points.map(p=>({...p}));this.drag=null;this.pinch=null;this.pointers.clear();
    this.focused=focused;this.focusPoints=this.get();this.zoom=1;this.pan={x:0,y:0};this.revision++;this.rect=null;
    this.draw();this.scheduleDraw();
  }
  clear(){this.image=null;this.rect=null;this.pointers.clear();this.drag=null;this.pinch=null;this.ctx.clearRect(0,0,this.canvas.width,this.canvas.height)}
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
    this.draw();
  }
  pair(){const [a,b]=this.pointers.values();return {mid:{x:(a.x+b.x)/2,y:(a.y+b.y)/2},distance:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))}}
  startPinch(){
    const pair=this.pair();this.drag=null;
    this.pinch={distance:pair.distance,zoom:this.zoom,anchor:this.originalAt(pair.mid)};
    this.scheduleDraw();
  }
  down(e){
    if(!this.image||!this.rect||this.pointers.size>=2)return;
    const pos=this.position(e);this.pointers.set(e.pointerId,pos);this.revision++;
    this.canvas.setPointerCapture(e.pointerId);e.preventDefault();
    if(this.pointers.size===2){this.startPinch();return}
    this.startDrag(pos);this.scheduleDraw();
  }
  startDrag(pos){this.drag='pan';this.last=pos}
  move(e){
    if(!this.pointers.has(e.pointerId)||!this.rect)return;
    const pos=this.position(e);this.pointers.set(e.pointerId,pos);e.preventDefault();
    if(this.pinch&&this.pointers.size===2){
      const pair=this.pair();this.zoomAt(this.pinch.zoom*pair.distance/this.pinch.distance,this.pinch.anchor,pair.mid);return;
    }
    if(this.drag==='pan'){
      this.pan.x+=pos.x-this.last.x;this.pan.y+=pos.y-this.last.y;this.last=pos;this.scheduleDraw()
    }else if(typeof this.drag==='number')this.moveCorner(pos);
  }
  up(e){
    if(!this.pointers.delete(e.pointerId))return;
    this.pinch=null;this.drag=null;
    if(this.pointers.size===1){this.drag='pan';this.last=this.pointers.values().next().value}
    if(this.canvas.hasPointerCapture(e.pointerId))this.canvas.releasePointerCapture(e.pointerId);
    this.scheduleDraw();
  }
  scheduleDraw(){if(this.frame===null)this.frame=requestAnimationFrame(()=>{this.frame=null;this.draw()})}
  draw(){
    const c=this.canvas,box=this.stage.getBoundingClientRect(),w=box.width,h=box.height;
    if(!w||!h||!this.image)return;
    // Explicit CSS dimensions separate CSS pixels from physical pixels, even
    // if an older stylesheet is still present or the phone changes orientation.
    c.style.position='absolute';c.style.inset='0';c.style.width=w+'px';c.style.height=h+'px';c.style.display='block';c.style.objectFit='fill';
    const dpr=Math.min(globalThis.devicePixelRatio||1,2),cw=Math.max(1,Math.round(w*dpr)),ch=Math.max(1,Math.round(h*dpr));
    if(c.width!==cw)c.width=cw;if(c.height!==ch)c.height=ch;
    const ctx=this.ctx;ctx.setTransform(cw/w,0,0,ch/h,0,0);ctx.clearRect(0,0,w,h);
    this.rect=this.viewport(w,h);if(!this.rect)return;
    const r=this.rect;this.pan={x:r.x-r.baseX,y:r.y-r.baseY};
    ctx.drawImage(this.image,r.x,r.y,r.w,r.h);
    this.drawOverlay(ctx,w,h,r);
  }
  drawOverlay(){}
}

export class CropEditor extends ImageViewer {
  set(image,points,focused=true){super.set(image,points,focused)}
  startDrag(pos){
    let which=-1,d=32;
    this.points.forEach((p,i)=>{const s=this.screen(p),n=Math.hypot(s.x-pos.x,s.y-pos.y);if(n<d){d=n;which=i}});
    if(which>=0){this.drag=which;const origin=this.screen(this.points[which]);this.offset={x:origin.x-pos.x,y:origin.y-pos.y}}
    else super.startDrag(pos);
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
