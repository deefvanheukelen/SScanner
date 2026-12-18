import {fullQuad,validQuad} from './vision.js';
// Canvas touch editor. Source and coordinates are independent of screen size.
export class CropEditor {
  constructor(canvas){this.canvas=canvas;this.ctx=canvas.getContext('2d');this.drag=null;this.image=null;this.points=fullQuad();
    canvas.addEventListener('pointerdown',e=>this.down(e));canvas.addEventListener('pointermove',e=>this.move(e));canvas.addEventListener('pointerup',e=>this.up(e));canvas.addEventListener('pointercancel',e=>this.up(e));canvas.addEventListener('lostpointercapture',()=>{this.drag=null;this.draw()});this.resize=new ResizeObserver(()=>this.draw());this.resize.observe(canvas)
  }
  set(image,points){this.image=image;this.points=points.map(p=>({...p}));this.drag=null;this.draw()}
  get(){return this.points.map(p=>({...p}))}
  position(e){const r=this.canvas.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top}}
  screen(p){return {x:this.rect.x+p.x*this.rect.w,y:this.rect.y+p.y*this.rect.h}}
  down(e){if(!this.image||!this.rect||this.drag!==null)return;const pos=this.position(e);let which=-1,d=40;this.points.forEach((p,i)=>{const s=this.screen(p),n=Math.hypot(s.x-pos.x,s.y-pos.y);if(n<d){d=n;which=i}});if(which===-1)return;this.drag=which;this.pointerId=e.pointerId;const origin=this.screen(this.points[which]);this.offset={x:origin.x-pos.x,y:origin.y-pos.y};this.canvas.setPointerCapture(e.pointerId);e.preventDefault();this.draw()}
  move(e){if(this.drag===null||e.pointerId!==this.pointerId)return;const pos=this.position(e),clamp=v=>Math.max(0,Math.min(1,v));const p={x:clamp((pos.x+this.offset.x-this.rect.x)/this.rect.w),y:clamp((pos.y+this.offset.y-this.rect.y)/this.rect.h)},next=this.get();next[this.drag]=p;if(validQuad(next)){this.points=next;this.draw()}e.preventDefault()}
  up(e){if(e.pointerId!==this.pointerId)return;this.drag=null;if(this.canvas.hasPointerCapture(e.pointerId))this.canvas.releasePointerCapture(e.pointerId);this.draw()}
  draw(){
    const c=this.canvas,box=c.getBoundingClientRect(),w=box.width,h=box.height;if(!w||!h||!this.image)return;
    const dpr=Math.min(devicePixelRatio||1,2);c.width=Math.round(w*dpr);c.height=Math.round(h*dpr);const ctx=this.ctx;ctx.setTransform(dpr,0,0,dpr,0,0);
    const pad=17,s=Math.min((w-pad*2)/this.image.width,(h-pad*2)/this.image.height);if(s<=0)return;const iw=this.image.width*s,ih=this.image.height*s;this.rect={x:(w-iw)/2,y:(h-ih)/2,w:iw,h:ih};
    const r=this.rect,ps=this.points.map(p=>this.screen(p));ctx.drawImage(this.image,r.x,r.y,r.w,r.h);ctx.beginPath();ctx.rect(r.x,r.y,r.w,r.h);ps.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();ctx.fillStyle='rgba(0,0,0,.50)';ctx.fill('evenodd');ctx.beginPath();ps.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();ctx.strokeStyle='#49e5ac';ctx.lineWidth=2.5;ctx.stroke();
    ps.forEach((p,i)=>{ctx.beginPath();ctx.arc(p.x,p.y,i===this.drag?12:10,0,Math.PI*2);ctx.fillStyle='#fff';ctx.fill();ctx.strokeStyle='#176ac4';ctx.lineWidth=3;ctx.stroke()});
    // Magnifier while dragging, placed away from the active finger.
    if(this.drag!==null){const p=this.points[this.drag],cx=w/2,cy=this.screen(p).y<h/2?h-52:52,rad=Math.min(43,w/5),zoom=2.8,sw=rad*2/(zoom*s),sh=sw;ctx.save();ctx.beginPath();ctx.arc(cx,cy,rad,0,Math.PI*2);ctx.clip();ctx.fillStyle='#18232c';ctx.fillRect(cx-rad,cy-rad,rad*2,rad*2);ctx.drawImage(this.image,p.x*this.image.width-sw/2,p.y*this.image.height-sh/2,sw,sh,cx-rad,cy-rad,rad*2,rad*2);ctx.restore();ctx.beginPath();ctx.arc(cx,cy,rad,0,Math.PI*2);ctx.strokeStyle='#fff';ctx.lineWidth=3;ctx.stroke();ctx.beginPath();ctx.moveTo(cx-10,cy);ctx.lineTo(cx+10,cy);ctx.moveTo(cx,cy-10);ctx.lineTo(cx,cy+10);ctx.strokeStyle='#49e5ac';ctx.lineWidth=1.5;ctx.stroke()}
  }
}
