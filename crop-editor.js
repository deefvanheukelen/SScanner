import {fullQuad,validQuad} from './vision.js';
// Calculate a display-only viewport for a source image. Focus fits the
// selected document, not the entire camera sensor. Original pixels and
// normalized crop coordinates remain untouched.
export function cropViewport(w,h,iw,ih,points,focused=true){
  const pad=Math.min(13,w/8,h/8),aw=w-2*pad,ah=h-2*pad;
  if(aw<=0||ah<=0||iw<=0||ih<=0)return null;
  const fit=Math.min(aw/iw,ah/ih);
  let minX=0,maxX=1,minY=0,maxY=1;
  if(focused&&validQuad(points)){
    const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
    minX=Math.min(...xs);maxX=Math.max(...xs);minY=Math.min(...ys);maxY=Math.max(...ys);
    // Retain a small margin around the paper for precise handle placement.
    const extraX=(maxX-minX)*.045,extraY=(maxY-minY)*.045;
    minX=Math.max(0,minX-extraX);maxX=Math.min(1,maxX+extraX);
    minY=Math.max(0,minY-extraY);maxY=Math.min(1,maxY+extraY);
  }
  const scale=Math.max(fit,Math.min(aw/((maxX-minX)*iw),ah/((maxY-minY)*ih),fit*4));
  const dw=iw*scale,dh=ih*scale,cx=(minX+maxX)/2,cy=(minY+maxY)/2;
  const place=(size,drawn,center)=>drawn<=size-2*pad?(size-drawn)/2:Math.max(size-pad-drawn,Math.min(pad,size/2-center*drawn));
  return {x:place(w,dw,cx),y:place(h,dh,cy),w:dw,h:dh,scale,pad};
}
// Canvas touch editor. Source and coordinates are independent of screen size.
export class CropEditor {
  constructor(canvas){this.canvas=canvas;this.ctx=canvas.getContext('2d');this.drag=null;this.image=null;this.points=fullQuad();this.focused=true;this.focusPoints=this.points;this.viewSize=null;
    canvas.addEventListener('pointerdown',e=>this.down(e));canvas.addEventListener('pointermove',e=>this.move(e));canvas.addEventListener('pointerup',e=>this.up(e));canvas.addEventListener('pointercancel',e=>this.up(e));canvas.addEventListener('lostpointercapture',()=>{this.drag=null;this.draw()});this.resize=new ResizeObserver(()=>this.draw());this.resize.observe(canvas)
  }
  set(image,points,focused=true){this.image=image;this.points=points.map(p=>({...p}));this.drag=null;this.focused=focused;this.focusPoints=this.get();this.draw()}
  toggleFocus(){this.focused=!this.focused;this.focusPoints=this.get();this.draw();return this.focused}
  get(){return this.points.map(p=>({...p}))}
  position(e){const r=this.canvas.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top}}
  screen(p){return {x:this.rect.x+p.x*this.rect.w,y:this.rect.y+p.y*this.rect.h}}
  down(e){if(!this.image||!this.rect||this.drag!==null)return;const pos=this.position(e);let which=-1,d=40;this.points.forEach((p,i)=>{const s=this.screen(p),n=Math.hypot(s.x-pos.x,s.y-pos.y);if(n<d){d=n;which=i}});if(which===-1)return;this.drag=which;this.pointerId=e.pointerId;const origin=this.screen(this.points[which]);this.offset={x:origin.x-pos.x,y:origin.y-pos.y};this.canvas.setPointerCapture(e.pointerId);e.preventDefault();this.draw()}
  move(e){if(this.drag===null||e.pointerId!==this.pointerId)return;const pos=this.position(e),clamp=v=>Math.max(0,Math.min(1,v));const r=this.rect,box=this.canvas.getBoundingClientRect();
    const px=Math.max(r.pad,Math.min(box.width-r.pad,pos.x+this.offset.x)),py=Math.max(r.pad,Math.min(box.height-r.pad,pos.y+this.offset.y));
    const p={x:clamp((px-r.x)/r.w),y:clamp((py-r.y)/r.h)},next=this.get();next[this.drag]=p;if(validQuad(next)){this.points=next;this.draw()}e.preventDefault()}
  up(e){if(e.pointerId!==this.pointerId)return;this.drag=null;if(this.canvas.hasPointerCapture(e.pointerId))this.canvas.releasePointerCapture(e.pointerId);this.draw()}
  draw(){
    const c=this.canvas,box=c.getBoundingClientRect(),w=box.width,h=box.height;if(!w||!h||!this.image)return;
    const newSize=w+"x"+h;if(this.viewSize!==newSize&&this.drag===null)this.focusPoints=this.get();this.viewSize=newSize;
    const dpr=Math.min(devicePixelRatio||1,2);c.width=Math.round(w*dpr);c.height=Math.round(h*dpr);const ctx=this.ctx;ctx.setTransform(dpr,0,0,dpr,0,0);
    this.rect=cropViewport(w,h,this.image.width,this.image.height,this.focusPoints,this.focused);if(!this.rect)return;const s=this.rect.scale;
    const r=this.rect,ps=this.points.map(p=>this.screen(p));ctx.drawImage(this.image,r.x,r.y,r.w,r.h);ctx.beginPath();ctx.rect(r.x,r.y,r.w,r.h);ps.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();ctx.fillStyle='rgba(0,0,0,.50)';ctx.fill('evenodd');ctx.beginPath();ps.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();ctx.strokeStyle='#49e5ac';ctx.lineWidth=2.5;ctx.stroke();
    ps.forEach((p,i)=>{ctx.beginPath();ctx.arc(p.x,p.y,i===this.drag?12:10,0,Math.PI*2);ctx.fillStyle='#fff';ctx.fill();ctx.strokeStyle='#176ac4';ctx.lineWidth=3;ctx.stroke()});
    // Magnifier while dragging, placed away from the active finger.
    if(this.drag!==null){const p=this.points[this.drag],cx=w/2,cy=this.screen(p).y<h/2?h-52:52,rad=Math.min(43,w/5),zoom=2.8,sw=rad*2/(zoom*s),sh=sw;ctx.save();ctx.beginPath();ctx.arc(cx,cy,rad,0,Math.PI*2);ctx.clip();ctx.fillStyle='#18232c';ctx.fillRect(cx-rad,cy-rad,rad*2,rad*2);ctx.drawImage(this.image,p.x*this.image.width-sw/2,p.y*this.image.height-sh/2,sw,sh,cx-rad,cy-rad,rad*2,rad*2);ctx.restore();ctx.beginPath();ctx.arc(cx,cy,rad,0,Math.PI*2);ctx.strokeStyle='#fff';ctx.lineWidth=3;ctx.stroke();ctx.beginPath();ctx.moveTo(cx-10,cy);ctx.lineTo(cx+10,cy);ctx.moveTo(cx,cy-10);ctx.lineTo(cx,cy+10);ctx.strokeStyle='#49e5ac';ctx.lineWidth=1.5;ctx.stroke()}
  }
}
