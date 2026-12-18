import {fullQuad,validQuad} from './vision.js?v=0.1.3';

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
  const scale=baseScale*Math.max(1,Math.min(5,zoom)),dw=iw*scale,dh=ih*scale,cx=(minX+maxX)/2,cy=(minY+maxY)/2;
  const place=(size,drawn,center,offset=0)=>drawn<=size-2*pad?(size-drawn)/2:Math.max(size-pad-drawn,Math.min(pad,size/2-center*drawn+offset));
  const baseX=place(w,dw,cx),baseY=place(h,dh,cy);
  const shifted=(size,drawn,base,offset)=>drawn<=size-2*pad?base:Math.max(size-pad-drawn,Math.min(pad,base+offset));
  return {x:shifted(w,dw,baseX,pan.x),y:shifted(h,dh,baseY,pan.y),w:dw,h:dh,scale,pad,baseX,baseY};
}
export function magnifierGeometry(w,h,corner){
  const radius=Math.min(91,w*.24,h*.28),gap=9;
  return {radius,x:corner.x<w/2?w-radius-gap:radius+gap,
    y:corner.y<h/2?h-radius-gap:radius+gap,zoom:5};
}
export class CropEditor {
  constructor(canvas){
    Object.assign(this,{canvas,ctx:canvas.getContext('2d'),image:null,points:fullQuad(),focused:true,zoom:1,pan:{x:0,y:0},revision:0,drag:null,pointerId:null,viewSize:null,frame:null});
    this.focusPoints=this.points;
    canvas.addEventListener('pointerdown',e=>this.down(e));
    canvas.addEventListener('pointermove',e=>this.move(e));
    canvas.addEventListener('pointerup',e=>this.up(e));
    canvas.addEventListener('pointercancel',e=>this.up(e));
    canvas.addEventListener('lostpointercapture',e=>{if(e.pointerId===this.pointerId){this.drag=null;this.pointerId=null;this.scheduleDraw()}});
    this.resize=new ResizeObserver(()=>this.scheduleDraw());this.resize.observe(canvas);
  }
  get(){return this.points.map(p=>({...p}))}
  set(image,points,focused=true){
    this.image=image;this.points=points.map(p=>({...p}));this.drag=null;this.pointerId=null;
    this.focused=focused;this.focusPoints=this.get();this.zoom=1;this.pan={x:0,y:0};this.revision++;
    this.draw();
  }
  toggleFocus(){
    this.focused=!this.focused;this.focusPoints=this.get();this.zoom=1;this.pan={x:0,y:0};
    this.revision++;this.draw();return this.focused;
  }
  // Zoom is anchored at the middle of the visible viewport. Panning is
  // available by dragging the photo outside a corner handle.
  zoomBy(factor){
    if(!this.image||!this.rect)return;
    const box=this.canvas.getBoundingClientRect(),cx=box.width/2,cy=box.height/2;
    const ax=(cx-this.rect.x)/this.rect.w,ay=(cy-this.rect.y)/this.rect.h;
    const next=Math.max(1,Math.min(5,this.zoom*factor));
    if(next===this.zoom)return;
    this.zoom=next;this.revision++;
    if(next===1){this.pan={x:0,y:0};this.focusPoints=this.get();this.draw();return}
    const r=cropViewport(box.width,box.height,this.image.width,this.image.height,this.focusPoints,this.focused,this.zoom);
    if(r)this.pan={x:cx-ax*r.w-r.baseX,y:cy-ay*r.h-r.baseY};
    this.draw();
  }
  position(e){const r=this.canvas.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top}}
  screen(p){return {x:this.rect.x+p.x*this.rect.w,y:this.rect.y+p.y*this.rect.h}}
  down(e){
    if(!this.image||!this.rect||this.pointerId!==null)return;
    const pos=this.position(e);let which=-1,d=40;
    this.points.forEach((p,i)=>{const s=this.screen(p),n=Math.hypot(s.x-pos.x,s.y-pos.y);if(n<d){d=n;which=i}});
    this.pointerId=e.pointerId;this.revision++;
    if(which>=0){
      this.drag=which;const origin=this.screen(this.points[which]);this.offset={x:origin.x-pos.x,y:origin.y-pos.y};
    }else{this.drag='pan';this.last=pos}
    this.canvas.setPointerCapture(e.pointerId);e.preventDefault();this.scheduleDraw();
  }
  move(e){
    if(this.drag===null||e.pointerId!==this.pointerId)return;
    const pos=this.position(e),box=this.canvas.getBoundingClientRect(),r=this.rect;
    if(this.drag==='pan'){
      this.pan.x+=pos.x-this.last.x;this.pan.y+=pos.y-this.last.y;this.last=pos;this.scheduleDraw();e.preventDefault();return;
    }
    const clamp=v=>Math.max(0,Math.min(1,v));
    const px=Math.max(r.pad,Math.min(box.width-r.pad,pos.x+this.offset.x)),py=Math.max(r.pad,Math.min(box.height-r.pad,pos.y+this.offset.y));
    const p={x:clamp((px-r.x)/r.w),y:clamp((py-r.y)/r.h)},next=this.get();next[this.drag]=p;
    if(validQuad(next)){this.points=next;this.scheduleDraw()}
    e.preventDefault();
  }
  up(e){
    if(e.pointerId!==this.pointerId)return;
    this.drag=null;this.pointerId=null;
    if(this.canvas.hasPointerCapture(e.pointerId))this.canvas.releasePointerCapture(e.pointerId);
    this.scheduleDraw()
  }
  scheduleDraw(){if(this.frame===null)this.frame=requestAnimationFrame(()=>{this.frame=null;this.draw()})}
  draw(){
    const c=this.canvas,box=c.getBoundingClientRect(),w=box.width,h=box.height;
    if(!w||!h||!this.image)return;
    const newSize=w+"x"+h;
    if(this.viewSize!==newSize&&this.drag===null){this.focusPoints=this.get();this.pan={x:0,y:0}}
    this.viewSize=newSize;
    const dpr=Math.min(devicePixelRatio||1,2),cw=Math.round(w*dpr),ch=Math.round(h*dpr);
    if(c.width!==cw)c.width=cw;if(c.height!==ch)c.height=ch;
    const ctx=this.ctx;ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
    this.rect=cropViewport(w,h,this.image.width,this.image.height,this.focusPoints,this.focused,this.zoom,this.pan);
    if(!this.rect)return;
    const r=this.rect,ps=this.points.map(p=>this.screen(p));
    // Keep offsets clamped so reversing a swipe immediately reverses panning.
    this.pan={x:r.x-r.baseX,y:r.y-r.baseY};
    ctx.drawImage(this.image,r.x,r.y,r.w,r.h);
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
