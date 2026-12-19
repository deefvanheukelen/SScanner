// Pointer-driven ordering: only the grip captures touch, so ordinary vertical
// scrolling and tapping a scan are unaffected. The DOM is a live preview;
// the document is changed once, on release, never during a drag.
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
export class PageReorder{
  constructor({list,scroller,bottomBar,canStart,onDrop}){
    Object.assign(this,{list,scroller,bottomBar,canStart,onDrop});
    this.drag=null;this.frame=null;this.animations=new Map();
    list.addEventListener('pointermove',ev=>this.move(ev));
    list.addEventListener('pointerup',ev=>this.end(ev));
    list.addEventListener('pointercancel',ev=>this.abort(ev));
    list.addEventListener('lostpointercapture',ev=>this.abort(ev))
  }
  begin(ev,card,index){
    if(this.drag||!this.canStart()||ev.isPrimary===false||ev.button!==0||this.list.children.length<2)return;
    const rect=card.getBoundingClientRect();
    ev.preventDefault();
    // Capture on the stable list, never the moving tile.
    try{this.list.setPointerCapture(ev.pointerId)}catch{return}
    this.drag={pointerId:ev.pointerId,card,index,from:index,original:[...this.list.children],
      x:ev.clientX,y:ev.clientY,startX:ev.clientX,startY:ev.clientY,
      offsetX:ev.clientX-rect.left,offsetY:ev.clientY-rect.top,width:rect.width,height:rect.height,ghost:null}
  }
  move(ev){
    const d=this.drag;if(!d||d.pointerId!==ev.pointerId)return;
    ev.preventDefault();d.x=ev.clientX;d.y=ev.clientY;
    if(!d.ghost){
      if(Math.hypot(d.x-d.startX,d.y-d.startY)<5)return;
      this.activate(d)
    }
    this.update(d);this.scheduleScroll()
  }
  activate(d){
    const ghost=d.card.cloneNode(true);
    ghost.classList.add('page-drag-ghost');ghost.setAttribute('aria-hidden','true');ghost.inert=true;
    ghost.style.width=d.width+'px';ghost.style.height=d.height+'px';
    document.body.append(ghost);d.ghost=ghost;
    d.card.classList.add('page-drag-placeholder');this.list.classList.add('page-dragging')
  }
  update(d){
    d.ghost.style.transform='translate3d('+(d.x-d.offsetX)+'px,'+(d.y-d.offsetY)+'px,0)';
    const cards=[...this.list.children],box=this.list.getBoundingClientRect();
    // Use layout coordinates rather than animated bounding boxes. This also
    // supports the two-column tablet/desktop grid without a separate code path.
    const x=d.x-d.offsetX+d.width/2-box.left,y=d.y-d.offsetY+d.height/2-box.top;
    let target=d.index,best=Infinity;
    cards.forEach((card,i)=>{
      const cx=card.offsetLeft+card.offsetWidth/2,cy=card.offsetTop+card.offsetHeight/2;
      const distance=(cx-x)**2+(cy-y)**2;
      if(distance<best){best=distance;target=i}
    });
    if(target===d.index)return;
    const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const other=cards.filter(card=>card!==d.card),before=new Map();
    if(!reduced)for(const card of other)before.set(card,card.getBoundingClientRect());
    // Move the existing placeholder, keeping the gesture and ghost intact.
    if(target===other.length)this.list.append(d.card);else this.list.insertBefore(d.card,other[target]);
    d.index=target;
    if(!reduced)for(const card of other){
      this.animations.get(card)?.cancel();
      const old=before.get(card),next=card.getBoundingClientRect(),dx=old.left-next.left,dy=old.top-next.top;
      if((dx||dy)&&typeof card.animate==='function'){
        const animation=card.animate([{transform:'translate3d('+dx+'px,'+dy+'px,0)'},{transform:'translate3d(0,0,0)'}],{duration:165,easing:'cubic-bezier(.2,.8,.2,1)'});
        this.animations.set(card,animation)
      }
    }
  }
  scheduleScroll(){
    if(this.frame!==null)return;
    this.frame=requestAnimationFrame(()=>{this.frame=null;this.autoScroll()})
  }
  autoScroll(){
    const d=this.drag;if(!d?.ghost)return;
    const area=this.scroller.getBoundingClientRect(),bar=this.bottomBar.getBoundingClientRect();
    const top=area.top,bottom=Math.min(area.bottom,bar.top),edge=Math.min(75,(bottom-top)/4);
    if(edge<=0)return;
    const velocity=d.y<top+edge?-clamp((top+edge-d.y)/edge,0,1)*18:d.y>bottom-edge?clamp((d.y-(bottom-edge))/edge,0,1)*18:0;
    const old=this.scroller.scrollTop,next=clamp(old+velocity,0,Math.max(0,this.scroller.scrollHeight-this.scroller.clientHeight));
    if(next===old)return;
    this.scroller.scrollTop=next;this.update(d);this.scheduleScroll()
  }
  end(ev){
    const d=this.drag;if(!d||d.pointerId!==ev.pointerId)return;
    if(d.ghost){
      d.x=ev.clientX;d.y=ev.clientY;this.update(d);ev.preventDefault()
    }
    const moved=Boolean(d.ghost)&&d.index!==d.from;
    const from=d.from,to=d.index;
    this.finish(false);
    if(moved)this.onDrop(from,to)
  }
  abort(ev){if(this.drag?.pointerId===ev.pointerId)this.cancel()}
  cancel(){if(this.drag)this.finish(true)}
  finish(restore){
    const d=this.drag;if(!d)return;
    this.drag=null;
    if(this.frame!==null){cancelAnimationFrame(this.frame);this.frame=null}
    for(const animation of this.animations.values())animation.cancel();
    this.animations.clear();
    if(d.ghost){
      if(restore)for(const card of d.original)this.list.append(card);
      d.ghost.remove();d.card.classList.remove('page-drag-placeholder');this.list.classList.remove('page-dragging')
    }
    try{if(this.list.hasPointerCapture(d.pointerId))this.list.releasePointerCapture(d.pointerId)}catch{}
  }
}
