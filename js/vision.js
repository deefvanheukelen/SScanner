// Dependency-free document Computer Vision. Coordinates are normalized [0,1].
// The same routines run in a Web Worker or (as fallback) on the main thread.
const clamp=(v,min=0,max=255)=>Math.max(min,Math.min(max,v));
export const fullQuad=()=>[{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}];
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const cross=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
export function area(p){return Math.abs(p.reduce((s,a,i)=>{const b=p[(i+1)%p.length];return s+a.x*b.y-b.x*a.y},0))/2}
export function validQuad(p,min=.008){return Array.isArray(p)&&p.length===4&&p.every(q=>Number.isFinite(q.x)&&Number.isFinite(q.y)&&q.x>=0&&q.x<=1&&q.y>=0&&q.y<=1)&&area(p)>min&&p.every((q,i)=>cross(q,p[(i+1)%4],p[(i+2)%4])>1e-5&&dist(q,p[(i+1)%4])>.025)}
function convexHull(points){
  points.sort((a,b)=>a.x-b.x||a.y-b.y); const lo=[],hi=[];
  for(const p of points){while(lo.length>1&&cross(lo.at(-2),lo.at(-1),p)<=0)lo.pop();lo.push(p)}
  for(let i=points.length-1;i>=0;i--){const p=points[i];while(hi.length>1&&cross(hi.at(-2),hi.at(-1),p)<=0)hi.pop();hi.push(p)}
  lo.pop();hi.pop();return lo.concat(hi)
}
function toQuad(hull){
  if(hull.length<4)return null;const p=hull.slice();
  while(p.length>4){let idx=0,best=Infinity;for(let i=0;i<p.length;i++){const cost=Math.abs(cross(p[(i+p.length-1)%p.length],p[i],p[(i+1)%p.length]));if(cost<best){best=cost;idx=i}}p.splice(idx,1)}
  // Sorted hull is clockwise in image coordinates. Choose visual top-left.
  let start=0;for(let i=1;i<4;i++)if(p[i].x+p[i].y<p[start].x+p[start].y)start=i;
  return p.slice(start).concat(p.slice(0,start))
}
function otsu(hist,n){let sum=0;for(let i=0;i<256;i++)sum+=i*hist[i];let back=0,bs=0,best=-1,t=128;for(let i=0;i<256;i++){back+=hist[i];if(!back)continue;const front=n-back;if(!front)break;bs+=i*hist[i];const d=bs/back-(sum-bs)/front,score=back*front*d*d;if(score>best){best=score;t=i}}return t}
function percentile(hist,n,q){let s=0;for(let i=0;i<256;i++){s+=hist[i];if(s>=n*q)return i}return 255}
function components(mask,w,h,visit,minFraction=.035,workspace){
  // Reuse flood-fill buffers and don't allocate arrays or closures for every
  // pixel / tiny speck. Build row extrema only for sufficiently large regions.
  const seen=workspace?.seen||new Uint8Array(mask.length),queue=workspace?.queue||new Int32Array(mask.length);
  seen.fill(0);const minX=new Int16Array(h),maxX=new Int16Array(h),minimum=w*h*minFraction;
  for(let start=0;start<mask.length;start++){
    if(!mask[start]||seen[start])continue;
    let head=0,tail=1;queue[0]=start;seen[start]=1;
    while(head<tail){
      const k=queue[head++],x=k%w;
      let j=k-1;if(x>0&&mask[j]&&!seen[j]){seen[j]=1;queue[tail++]=j}
      j=k+1;if(x<w-1&&mask[j]&&!seen[j]){seen[j]=1;queue[tail++]=j}
      j=k-w;if(k>=w&&mask[j]&&!seen[j]){seen[j]=1;queue[tail++]=j}
      j=k+w;if(j<mask.length&&mask[j]&&!seen[j]){seen[j]=1;queue[tail++]=j}
    }
    if(tail<minimum||tail>w*h*.95)continue;
    minX.fill(w);maxX.fill(-1);let ymin=h,ymax=0;
    for(let i=0;i<tail;i++){
      const k=queue[i],x=k%w,y=(k/w)|0;
      if(x<minX[y])minX[y]=x;if(x>maxX[y])maxX[y]=x;if(y<ymin)ymin=y;if(y>ymax)ymax=y;
    }
    if(ymax-ymin<h*.12)continue;
    const points=[];
    for(let y=ymin;y<=ymax;y++)if(maxX[y]>=0){points.push({x:minX[y]/(w-1),y:y/(h-1)});if(maxX[y]!==minX[y])points.push({x:maxX[y]/(w-1),y:y/(h-1)})}
    visit(points,tail);
  }
}
function grayAndGradient(data,w,h){
  const n=w*h,g=new Uint8Array(n),hist=new Uint32Array(256),grad=new Float32Array(n);let sharp=0,interior=0;
  for(let i=0,j=0;i<n;i++,j+=4){const r=data[j],green=data[j+1],b=data[j+2];
    // Ordinary invoice paper is usually neutral; a pale wooden table can
    // have nearly identical luminance but a different colour.
    const chroma=Math.max(r,green,b)-Math.min(r,green,b);
    g[i]=clamp(Math.round(r*.299+green*.587+b*.114-.48*chroma));hist[g[i]]++}
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){const k=y*w+x;const dx=g[k+1]-g[k-1],dy=g[k+w]-g[k-w];grad[k]=Math.sqrt(dx*dx+dy*dy);if(x>w*.12&&x<w*.88&&y>h*.12&&y<h*.88){const lap=4*g[k]-g[k-1]-g[k+1]-g[k-w]-g[k+w];sharp+=lap*lap;interior++}}
  return {g,hist,grad,sharpness:sharp/Math.max(1,interior)}
}
function edgeStrength(q,grad,w,h){let count=0,total=0,weakCount=0,weakTotal=0;
  for(let i=0;i<4;i++){const a=q[i],b=q[(i+1)%4];for(let j=1;j<=23;j++){const t=j/24,x=Math.round((a.x+(b.x-a.x)*t)*(w-1)),y=Math.round((a.y+(b.y-a.y)*t)*(h-1));let m=0;for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){const xx=x+dx,yy=y+dy;if(xx>0&&xx<w-1&&yy>0&&yy<h-1)m=Math.max(m,grad[yy*w+xx])}total+=Math.min(1,m/38);if(m>20)count++;weakTotal+=Math.min(1,m/6);if(m>=2.7)weakCount++}}
  return {strength:total/92,coverage:count/92,weakStrength:weakTotal/92,weakCoverage:weakCount/92}
}
// A page edge usually separates lighter paper on the inside from its
// surroundings. An interior phone shadow has the reverse polarity. Measure
// across each side in pixel coordinates instead of rewarding any dark outline.
function mean3x3(g,w,h){
  const mean=new Float32Array(g.length);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const k=y*w+x;
    if(x>0&&x<w-1&&y>0&&y<h-1){mean[k]=(g[k-w-1]+g[k-w]+g[k-w+1]+g[k-1]+g[k]+g[k+1]+g[k+w-1]+g[k+w]+g[k+w+1])/9;continue}
    let sum=0,count=0;
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const xx=x+dx,yy=y+dy;if(xx>=0&&xx<w&&yy>=0&&yy<h){sum+=g[yy*w+xx];count++}}
    mean[k]=sum/count;
  }
  return mean;
}
function paperEvidence(q,mean,w,h){
  let positive=0,negative=0,strongSides=0,total=0,weakPositive=0,weakNegative=0,weakSides=0,farPositive=0,farNegative=0,farTotal=0,farSides=0,stepSides=0,localSides=0;
  // Reuse the precomputed neighborhood means across all edge candidates.
  const sample=(x,y)=>mean[Math.round(y)*w+Math.round(x)];
  for(let i=0;i<4;i++){
    const a={x:q[i].x*(w-1),y:q[i].y*(h-1)},b={x:q[(i+1)%4].x*(w-1),y:q[(i+1)%4].y*(h-1)};
    const length=dist(a,b),nx=-(b.y-a.y)/length,ny=(b.x-a.x)/length;
    if(length<8)continue;
    let sidePositive=0,sideCount=0,sideWeak=0,sideFar=0,farCount=0,sideStep=0,sideLocal=0,localCount=0;
    for(let j=2;j<=18;j++){
      const t=j/20,x=a.x+(b.x-a.x)*t,y=a.y+(b.y-a.y)*t;
      let inner=0,outer=0,k=0;
      for(const d of [4,6,8]){
        const ix=x+nx*d,iy=y+ny*d,ox=x-nx*d,oy=y-ny*d;
        if(ix<0||ix>w-1||iy<0||iy>h-1||ox<0||ox>w-1||oy<0||oy>h-1)continue;
        inner+=sample(ix,iy);outer+=sample(ox,oy);k++;
      }
      if(!k)continue;
      total++;sideCount++;
      const delta=(inner-outer)/k;
      if(delta>=10){positive++;sidePositive++}
      else if(delta<=-10)negative++;
      if(delta>=2.2){weakPositive++;sideWeak++}else if(delta<=-2.2)weakNegative++;
      // A focused transition at the proposed boundary, not a gradual light
      // ramp along a shadow or an arbitrary line through a printed table.
      let local=-Infinity;
      for(const off of [-2,0,2]){
        const ix=x+nx*(off+2),iy=y+ny*(off+2),ox=x+nx*(off-2),oy=y+ny*(off-2);
        if(ix<1||ix>w-2||iy<1||iy>h-2||ox<1||ox>w-2||oy<1||oy>h-2)continue;
        local=Math.max(local,sample(ix,iy)-sample(ox,oy));
      }
      if(Number.isFinite(local)){localCount++;if(delta>=1.8&&local>=Math.max(1.0,delta*.44))sideLocal++}
      // A printed rule has approximately the same paper on both sides.
      // Compare bands farther away, not just the white/black ink boundary.
      const far=Math.min(13,Math.max(7,length*.075)),ix=x+nx*far,iy=y+ny*far,ox=x-nx*far,oy=y-ny*far;
      if(ix>=1&&ix<w-1&&iy>=1&&iy<h-1&&ox>=1&&ox<w-1&&oy>=1&&oy<h-1){
        const d=sample(ix,iy)-sample(ox,oy);farCount++;farTotal++;
        if(d>=2.0){farPositive++;sideFar++}else if(d<=-2.0)farNegative++;
        if(Math.abs(delta)>=2.0&&Math.abs(d)>=1.5&&delta*d>0)sideStep++;
      }
    }
    if(sideCount>=9&&sidePositive/sideCount>=.35)strongSides++;
    if(sideCount>=9&&sideWeak/sideCount>=.60)weakSides++;
    if(farCount>=7&&sideFar/farCount>=.48)farSides++;
    if(farCount>=7&&sideStep/farCount>=.46)stepSides++;
    if(localCount>=7&&sideLocal/localCount>=.54)localSides++;
  }
  return {positive:positive/Math.max(1,total),negative:negative/Math.max(1,total),strongSides,total,weakPositive:weakPositive/Math.max(1,total),weakNegative:weakNegative/Math.max(1,total),weakSides,farPositive:farPositive/Math.max(1,farTotal),farNegative:farNegative/Math.max(1,farTotal),farSides,stepSides,localSides};
}
// Recover straight outer edges even when shadows break a connected contour.
// Vote for persistent intensity steps, not narrow printed rules. Work on
// the same 320px analysis image; never allocate a full-resolution Hough map.
function outerLineCandidates(smooth,w,h,visit,seed){
  const n=w*h;
  const slopes=[-.48,-.36,-.25,-.17,-.10,-.05,0,.05,.10,.17,.25,.36,.48];
  const find=(vertical,sign)=>{
    const across=vertical?w:h,along=vertical?h:w,center=(along-1)/2,candidates=[];
    const values=new Float32Array(n),stride=vertical?1:w;
    for(let a=3;a<along-3;a++)for(let b=3;b<across-3;b++){
      const k=vertical?a*w+b:b*w+a,d=Math.min(6,b-1,across-b-2);
      const near=(smooth[k+2*stride]-smooth[k-2*stride])*sign;
      const far=(smooth[k+d*stride]-smooth[k-d*stride])*sign;
      // The step has to persist beyond a thin printed line.
      if(near>=1.4&&far>=1.3)values[k]=Math.min(14,Math.sqrt(near*far));
    }
    const bins=new Float32Array(across+2);
    for(const slope of slopes){
      bins.fill(0);
      for(let a=3;a<along-3;a+=2){const shift=slope*(a-center);
        for(let b=3;b<across-3;b++){const k=vertical?a*w+b:b*w+a,v=values[k];if(!v)continue;
          const bin=Math.round(b-shift);if(bin>=1&&bin<across)bins[bin]+=v;
        }
      }
      for(let b=2;b<across-2;b++){
        if((sign>0&&b>across*.65)||(sign<0&&b<across*.35))continue;
        if(bins[b]<bins[b-1]||bins[b]<bins[b+1])continue;
        const score=(bins[b]+.65*(bins[b-1]+bins[b+1]))/(along/2);
        if(score>=1.15)candidates.push({b,slope,center,score});
      }
    }
    candidates.sort((a,b)=>b.score-a.score);const best=[];
    for(const line of candidates){
      if(best.some(l=>Math.abs(l.b-line.b)<6&&Math.abs(l.slope-line.slope)*along<12))continue;
      best.push(line);if(best.length===4)break;
    }
    // Retain a weak outer-zone alternative even if a shadow or grid
    // produces stronger lines near the centre of the frame.
    for(const line of candidates.filter(v=>sign>0?v.b<across*.23:v.b>across*.77)){
      if(best.some(l=>Math.abs(l.b-line.b)<5&&Math.abs(l.slope-line.slope)*along<10))continue;
      best.push(line);if(best.length>=6)break;
    }
    return best;
  };
  const top=find(false,1),bottom=find(false,-1),left=find(true,1),right=find(true,-1);
  if(seed){
    const fromSeed=(p,q,vertical)=>{
      const a=vertical?p.y*(h-1):p.x*(w-1),b=vertical?q.y*(h-1):q.x*(w-1),v=vertical?p.x*(w-1):p.y*(h-1),z=vertical?q.x*(w-1):q.y*(h-1),center=(vertical?h-1:w-1)/2;
      if(Math.abs(b-a)<8)return null;const slope=(z-v)/(b-a);
      if(Math.abs(slope)>.65)return null;
      return {b:v+slope*(center-a),slope,center,score:3};
    };
    for(const [list,a,b,v] of [[top,0,1,false],[right,1,2,true],[bottom,3,2,false],[left,0,3,true]]){
      const line=fromSeed(seed[a],seed[b],v);if(line)list.push(line);
    }
  }
  // A page corner just outside the image cannot be captured automatically.
  // Allow a clipped side as a last candidate, but only when the other
  // three detected sides and the photometric checks support the document.
  for(const [list,b,center] of [[left,0,(h-1)/2],[right,w-1,(h-1)/2],[top,0,(w-1)/2],[bottom,h-1,(w-1)/2]])list.push({b,slope:0,center,score:0,clipped:true});
  const intersection=(v,t)=>{
    const vx=v.b-v.slope*v.center,ty=t.b-t.slope*t.center,den=1-v.slope*t.slope;
    const x=(vx+v.slope*ty)/den,y=ty+t.slope*x;
    if(x<-.065*w||y<-.065*h||x>1.065*w||y>1.065*h)return null;
    return {x:clamp(x/(w-1),0,1),y:clamp(y/(h-1),0,1)}
  };
  const combos=[];
  for(const l of left)for(const r of right)for(const t of top)for(const b of bottom){
    if([l,r,t,b].filter(v=>v.clipped).length>1||r.b-l.b<w*.23||b.b-t.b<h*.20)continue;
    const q=[intersection(l,t),intersection(r,t),intersection(r,b),intersection(l,b)];
    if(q.some(p=>!p)||!validQuad(q,.14))continue;
    const a=area(q);if(a>.94)continue;
    const norm=(v,list)=>Math.min(1,v.score/Math.max(1,list[0]?.score||1));
    const votes=(norm(l,left)+norm(r,right)+norm(t,top)+norm(b,bottom))/4;
    const rough=.30*a+.70*votes;
    if(q.filter(p=>p.x<.012||p.x>.988||p.y<.012||p.y>.988).length>=2)continue;
    combos.push({q,rough});
  }
  combos.sort((a,b)=>b.rough-a.rough);
  for(const {q,rough} of combos.slice(0,55))visit(q,rough);
}
// Sub-pixel-style local line adjustment after the coarse line search.
// Keeping both endpoints tied to a single edge prevents snapping a corner
// independently onto a nearby printed table line.
function refineLines(q,g,w,h){
  const pts=q.map(p=>({x:p.x*(w-1),y:p.y*(h-1)})),reach=Math.min(9,Math.max(3,Math.round(Math.min(w,h)*.05)));
  const offsets=[-reach,-reach*2/3,-reach/3,0,reach/3,reach*2/3,reach];
  const sample=(x,y)=>{
    x=Math.round(x);y=Math.round(y);if(x<1||x>=w-1||y<1||y>=h-1)return NaN;
    const k=y*w+x;return (g[k]*2+g[k-1]+g[k+1]+g[k-w]+g[k+w])/6;
  };
  const lines=[];
  for(let i=0;i<4;i++){
    const a=pts[i],b=pts[(i+1)%4],len=dist(a,b),nx=-(b.y-a.y)/len,ny=(b.x-a.x)/len;
    const evaluate=(u,v)=>{
      let sum=0,count=0;
      for(let j=2;j<=18;j++){const t=j/20,off=u+(v-u)*t,x=a.x+(b.x-a.x)*t+nx*off,y=a.y+(b.y-a.y)*t+ny*off;
        const near=sample(x+nx*2,y+ny*2)-sample(x-nx*2,y-ny*2);
        const far=sample(x+nx*6,y+ny*6)-sample(x-nx*6,y-ny*6);
        if(Number.isFinite(near)&&Number.isFinite(far)){count++;if(near>0&&far>0)sum+=Math.min(12,near,far)}
      }
      return count>=12?sum/count-.018*(Math.abs(u)+Math.abs(v)):-Infinity;
    };
    let u0=0,v0=0,base=evaluate(0,0),score=base;
    for(const u of offsets)for(const v of offsets){const f=evaluate(u,v);if(f>score+.05){score=f;u0=u;v0=v}}
    if(score<base+.28){u0=v0=0}
    lines.push([{x:a.x+nx*u0,y:a.y+ny*u0},{x:b.x+nx*v0,y:b.y+ny*v0}]);
  }
  const refined=[];
  for(let i=0;i<4;i++){
    const [a,b]=lines[(i+3)%4],[c,d]=lines[i],ux=b.x-a.x,uy=b.y-a.y,vx=d.x-c.x,vy=d.y-c.y,den=ux*vy-uy*vx;
    if(Math.abs(den)<1e-5)return q;
    const t=((c.x-a.x)*vy-(c.y-a.y)*vx)/den;
    const p={x:(a.x+t*ux)/(w-1),y:(a.y+t*uy)/(h-1)};
    if(dist(p,q[i])>.065)return q;
    refined.push(p);
  }
  return validQuad(refined,.075)?refined:q;
}
// A strong edge can bound the table or a cover instead of the sheet.
// Compare colour on both sides to the actual interior of the proposed
// document. Normalized colour is largely independent of illumination,
// so a warm tabletop stays distinguishable even under a phone shadow.
function refinePaperBoundary(q,data,w,h){
  const pts=q.map(p=>({x:p.x*(w-1),y:p.y*(h-1)})),f1=new Float32Array(w*h),f2=new Float32Array(w*h);
  for(let i=0,k=0;i<f1.length;i++,k+=4){
    const r=data[k],g=data[k+1],b=data[k+2],sum=Math.max(90,r+g+b);
    f1[i]=3*(r-g)/sum;f2[i]=3*(b-g)/sum;
  }
  const rs=[],bs=[];
  for(let j=2;j<=8;j++)for(let i=2;i<=8;i++){
    const u=i/10,v=j/10,x=(pts[0].x*(1-u)+pts[1].x*u)*(1-v)+(pts[3].x*(1-u)+pts[2].x*u)*v,
      y=(pts[0].y*(1-u)+pts[1].y*u)*(1-v)+(pts[3].y*(1-u)+pts[2].y*u)*v,k=Math.round(y)*w+Math.round(x);
    rs.push(f1[k]);bs.push(f2[k]);
  }
  const median=a=>a.sort((x,y)=>x-y)[a.length>>1],r0=median(rs),b0=median(bs);
  // Don't infer a dominant paper colour from a multicolour photograph.
  if(median(rs.map(v=>Math.abs(v-r0)))+median(bs.map(v=>Math.abs(v-b0)))>.065)return q;
  const colour=new Float32Array(w*h);let different=0;
  for(let i=0;i<colour.length;i++){colour[i]=Math.hypot(f1[i]-r0,f2[i]-b0);if(colour[i]>.11)different++}
  if(different<colour.length*.025)return q;
  const mean=mean3x3(colour,w,h);
  const sample=(x,y)=>x>=1&&y>=1&&x<w-2&&y<h-2?mean[Math.round(y)*w+Math.round(x)]:NaN;
  let changed=false;
  const lines=pts.map((a,i)=>{
    const b=pts[(i+1)%4],c=pts[(i+2)%4],d=pts[(i+3)%4],len=dist(a,b),nx=-(b.y-a.y)/len,ny=(b.x-a.x)/len;
    const span=((c.x+d.x-a.x-b.x)*nx+(c.y+d.y-a.y-b.y)*ny)/2;
    const reach=Math.min(65,span*.26),step=Math.max(2,Math.round(span*.017));
    // Sustained colour difference, with a precise edge and a paper-like
    // inside band; dark/light lines on the same sheet don't qualify.
    const evalLine=(u,v)=>{
      let score=0,supported=0,count=0,local=0;
      for(let j=2;j<=18;j++){
        const t=j/20,off=u+(v-u)*t,x=a.x+(b.x-a.x)*t+nx*off,y=a.y+(b.y-a.y)*t+ny*off;
        const inner1=sample(x+nx*5,y+ny*5),inner2=sample(x+nx*11,y+ny*11);
        const outer1=sample(x-nx*5,y-ny*5),outer2=sample(x-nx*11,y-ny*11);
        const close=sample(x-nx*2,y-ny*2)-sample(x+nx*2,y+ny*2);
        if(!Number.isFinite(inner1+inner2+outer1+outer2+close))continue;
        count++;
        const inn=(inner1+inner2)/2,outer=(outer1+outer2)/2,delta=outer-inn;
        if(inn<.095&&delta>.065&&outer>.095&&outer1-inner1>.04){
          supported++;if(close>.03)local++;
          score+=.45*Math.min(1,delta/.17)+.55*Math.min(1,Math.max(0,close)/.13);
        }
      }
      return {score:score/17-.055*(Math.abs(u)+Math.abs(v))/Math.max(1,span),support:supported/17,local:local/17,count};
    };
    const baseline=evalLine(0,0);
    // Already a well-supported paper boundary: keep it in place.
    if(reach<5||baseline.support>=.76&&baseline.local>=.53)return [a,b];
    let best=baseline,bu=0,bv=0;
    for(let u=-span*.055;u<=reach;u+=step)for(let v=-span*.055;v<=reach;v+=step){
      if(Math.abs(u-v)>span*.25)continue;
      const f=evalLine(u,v);
      if(f.count>=12&&f.support>=.70&&f.local>=.53&&f.score>best.score+.005){best=f;bu=u;bv=v}
    }
    const u0=bu,v0=bv;
    for(let u=u0-step;u<=u0+step;u++)for(let v=v0-step;v<=v0+step;v++){
      const f=evalLine(u,v);
      if(f.count>=12&&f.support>=.70&&f.local>=.53&&f.score>best.score+.002){best=f;bu=u;bv=v}
    }
    if(best.score<baseline.score+.14||best.support<.70||best.local<.53)return [a,b];
    changed=true;
    return [{x:a.x+nx*bu,y:a.y+ny*bu},{x:b.x+nx*bv,y:b.y+ny*bv}];
  });
  if(!changed)return q;
  const out=[];
  for(let i=0;i<4;i++){
    const [a,b]=lines[(i+3)%4],[c,d]=lines[i],ux=b.x-a.x,uy=b.y-a.y,vx=d.x-c.x,vy=d.y-c.y,den=ux*vy-uy*vx;
    if(Math.abs(den)<1e-5)return q;
    const t=((c.x-a.x)*vy-(c.y-a.y)*vx)/den,
      x=(a.x+t*ux)/(w-1),y=(a.y+t*uy)/(h-1);
    if(x<-.023||x>1.023||y<-.023||y>1.023)return q;
    out.push({x:clamp(x,0,1),y:clamp(y,0,1)});
  }
  return validQuad(out,.075)&&area(out)>=area(q)*.63?out:q;
}
// Detection accepts only image pixels. ISO paper dimensions never enter
// candidate selection; receipts, cards and landscape sheets are equal candidates.
export function detectDocument({data,width:w,height:h}){
  if(w<30||h<30)return {quad:null,confidence:0,sharpness:0};
  const n=w*h,{g,hist,grad,sharpness}=grayAndGradient(data,w,h),mean=mean3x3(g,w,h);let best=null,bestScore=.52,bestStrong=false,bestRank=.52,bestLine=false;const workspace={seen:new Uint8Array(n),queue:new Int32Array(n)};
  const consider=(points,count,edge=false,line=false,rough=0)=>{
    const hull=convexHull(points),quad=toQuad(hull);if(!quad||!validQuad(quad,.075))return;
    const a=area(quad),ha=area(hull);if(a>.94||a/ha<.76)return;
    const touches=quad.filter(p=>p.x<.012||p.x>.988||p.y<.012||p.y>.988).length;
    if(touches>=2)return;
    const {strength,coverage,weakStrength,weakCoverage}=edgeStrength(quad,grad,w,h);
    if(weakCoverage<(line?.48:.58))return;
    const fill=count/(n*Math.max(ha,.001));if(!edge&&fill<.42)return;
    const evidence=paperEvidence(quad,mean,w,h);
    // Favour a complete, light sheet; reject the dark phone silhouette and
    // ambiguous closed outlines. Some unsupported samples are allowed for a
    // shadow crossing an actual page edge.
    if(evidence.total<(line?33:45))return;
    const strong=coverage>=.45&&strength>=.37&&evidence.strongSides>=3&&evidence.positive>=.50&&evidence.negative<=.27&&evidence.farSides>=2&&evidence.farPositive>=.40&&evidence.localSides>=3;
    // At low contrast, require consistent light-paper polarity along all
    // four edges, not merely a faint rectangle or a patch of wood grain.
    const weak=weakCoverage>=.72&&weakStrength>=.36&&evidence.weakSides===4&&evidence.weakPositive>=.76&&evidence.weakNegative<=.10&&!touches&&a>=.10&&evidence.farSides>=3&&evidence.farPositive>=.57&&evidence.localSides>=3;
    // Lines can bridge broken corners, but still need three sustained
    // transitions and enough positive paper evidence to reject a table/grid.
    const nearBorder=quad.some(p=>p.x<.028||p.x>.972||p.y<.028||p.y>.972);
    const xs=quad.map(p=>p.x),ys=quad.map(p=>p.y);
    const spansFrame=(Math.min(...xs)<.04&&Math.max(...xs)>.96)||(Math.min(...ys)<.04&&Math.max(...ys)>.96);
    const broken=line&&a>=.23&&evidence.weakSides>=3&&evidence.farNegative<=.30&&(nearBorder?spansFrame&&evidence.localSides>=3&&evidence.stepSides>=2:evidence.localSides===4&&evidence.stepSides>=3)&&evidence.farSides>=2&&evidence.farPositive>=.48&&evidence.weakPositive>=.47&&evidence.weakNegative<=.28&&weakCoverage>=.52;
    if(!strong&&!weak&&!broken)return;
    const angles=quad.map((p,i)=>{const a=quad[(i+3)%4],b=quad[(i+1)%4];return Math.abs(((a.x-p.x)*(b.x-p.x)+(a.y-p.y)*(b.y-p.y))/(dist(a,p)*dist(b,p)))});
    const angleScore=1-angles.reduce((s,v)=>s+v,0)/4;if(angleScore<.32||(!strong&&angleScore<.45))return;
    let score=strong?
      .23*strength+.14*coverage+.28*Math.min(1,a/.72)+.10*(a/ha)+.08*angleScore+.17*evidence.positive-(.10*evidence.negative)-(touches*.13)-(edge?.035:0):
      .12*weakStrength+.12*weakCoverage+.30*Math.min(1,a/.72)+.12*(a/ha)+.10*angleScore+.24*evidence.weakPositive-.15*evidence.weakNegative-.055-(edge?.035:0);
    if(broken&&!strong&&!weak)score=Math.max(score,.61+.10*Math.min(1,a/.7)+.035*evidence.stepSides);
    const confidence=nearBorder?Math.min(score,.70):score; // manual only near the image edge
    // Prefer larger trustworthy outside quadrilaterals over tables/boxes
    // nested inside a page. Do not trade away the minimum evidence gates.
    const rank=score+.18*a+.045*evidence.farSides+.16*angleScore+.10*evidence.localSides+(line?.23*rough:0);
    if(rank>bestRank){bestRank=rank;bestScore=confidence;best=quad;bestLine=line;bestStrong=strong&&evidence.positive>=.84&&coverage>=.85&&a>=.46}
  };
  // Look for light paper at several brightness levels. Lower thresholds keep
  // shadowed portions of a page connected when the background is darker;
  // high percentile thresholds help with pale backgrounds and uneven light.
  const t=otsu(hist,n),p55=percentile(hist,n,.55),p80=percentile(hist,n,.8),mask=new Uint8Array(n);
  const ts=[...new Set([t,t+22,t-22,t-38,p55-8,p80-10,p80-28,p80-1,p80-2,p80-4,p80-7,p55-1,p55-3].map(v=>Math.round(clamp(v))))];
  let passes=0;
  for(const threshold of ts){
    if(threshold<12||threshold>254)continue;
    for(let i=0;i<n;i++)mask[i]=g[i]>threshold;
    components(mask,w,h,(p,c)=>consider(p,c),.035,workspace);
    // Stop only for a large page with strong, consistent outer edges. Weak
    // or ambiguous scenes still use all thresholds and contour fallbacks.
    if(++passes>=2&&bestStrong&&bestScore>=.91)break;
  }
  if(!best||bestScore<.78){
    mask.fill(0);for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){const i=y*w+x;if(grad[i]>39){mask[i]=mask[i-1]=mask[i+1]=mask[i-w]=mask[i+w]=1}}
    components(mask,w,h,(p,c)=>consider(p,c,true),.012,workspace)
  }
  // Faint contours can survive a gradual lighting change even when no
  // global intensity threshold separates all of the sheet from the table.
  if(!best||bestScore<.72){
    const smooth=new Float32Array(n);
    for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
      const i=y*w+x;
      smooth[i]=(g[i-w-1]+g[i-w]+g[i-w+1]+g[i-1]+g[i]+g[i+1]+g[i+w-1]+g[i+w]+g[i+w+1])/9;
    }
    // First prefer sharper contours. If that fails, trace very faint lines,
    // requiring the same four-sided, positive paper evidence above.
    const softGrad=new Float32Array(n);
    for(let y=2;y<h-2;y++)for(let x=2;x<w-2;x++){
      const i=y*w+x,dx=smooth[i+1]-smooth[i-1],dy=smooth[i+w]-smooth[i-w];
      softGrad[i]=dx*dx+dy*dy;
    }
    for(const limit of [14.44,4.0,2.25]){
      mask.fill(0);
      for(let y=2;y<h-2;y++)for(let x=2;x<w-2;x++){
        const i=y*w+x;if(softGrad[i]>=limit)mask[i]=mask[i-1]=mask[i+1]=mask[i-w]=mask[i+w]=1;
      }
      components(mask,w,h,(p,c)=>consider(p,c,true),.012,workspace);
      if(bestScore>=.75)break;
    }
  }
  if(!best||!bestStrong||bestScore<.79){
    outerLineCandidates(mean,w,h,(q,rough)=>consider(q,0,true,true,rough),best);
  }
  if(bestLine&&best&&bestScore>=.72&&!best.some(p=>p.x<.028||p.x>.972||p.y<.028||p.y>.972))best=refineLines(best,g,w,h);
  if(best&&bestScore>=.62)best=refinePaperBoundary(best,data,w,h);
  return {quad:bestScore>=.62?best:null,confidence:bestScore>=.62?bestScore:0,sharpness}
}
// A second pass on the captured still, at up to 1000px, only searches
// narrow bands around the already validated quadrilateral. In contrast to
// coarse contours, fit a single straight line from the sustained transition
// across most of each side; a rounded corner or a protruding binding hole
// cannot pull a single corner onto the desk. No change to a manually set crop.
export function refineCapturedQuad({data,width:w,height:h},q){
  if(!validQuad(q,.075)||Math.min(w,h)<50)return q;
  const pts=q.map(p=>({x:p.x*(w-1),y:p.y*(h-1)})),reach=Math.max(4,Math.min(24,Math.round(Math.min(w,h)*.039)));
  const g=new Float32Array(w*h),c1=new Float32Array(w*h),c2=new Float32Array(w*h);
  for(let k=0,i=0;k<g.length;k++,i+=4){
    const r=data[i],green=data[i+1],b=data[i+2],sum=Math.max(90,r+green+b);
    g[k]=r*.299+green*.587+b*.114-.48*(Math.max(r,green,b)-Math.min(r,green,b));
    c1[k]=100*3*(r-green)/sum;c2[k]=100*3*(b-green)/sum;
  }
  const sample=(a,x,y)=>{
    if(x<0||y<0||x>w-1||y>h-1)return NaN;
    const ix=x|0,iy=y|0,fx=x-ix,fy=y-iy,k=iy*w+ix,jx=ix<w-1?1:0,jy=iy<h-1?w:0;
    return (a[k]*(1-fx)+a[k+jx]*fx)*(1-fy)+(a[k+jy]*(1-fx)+a[k+jx+jy]*fx)*fy
  };
  const n=35,band=reach*2+1;
  let changed=false;
  const lines=pts.map((a,i)=>{
    const b=pts[(i+1)%4],len=dist(a,b),nx=-(b.y-a.y)/len,ny=(b.x-a.x)/len;
    if(len<65)return [a,b];
    const evidence=new Float32Array(n*band),strong=new Uint8Array(n*band);
    // Compare each side to the paper a little further inward: normalized
    // colour distinguishes wood even when luminance is nearly identical.
    for(let j=0;j<n;j++){
      const t=.09+.82*j/(n-1),x=a.x+(b.x-a.x)*t,y=a.y+(b.y-a.y)*t;
      const ref1=sample(c1,x+nx*(reach+11),y+ny*(reach+11)),ref2=sample(c2,x+nx*(reach+11),y+ny*(reach+11));
      for(let off=-reach;off<=reach;off++){
        const xx=x+nx*off,yy=y+ny*off,k=j*band+off+reach;
        const at=(array,d)=>sample(array,xx+nx*d,yy+ny*d);
        const near=at(g,1.7)-at(g,-1.7),far=(at(g,5)+at(g,9)-at(g,-5)-at(g,-9))/2;
        if(!Number.isFinite(near+far))continue;
        const colour=d=>Math.hypot(at(c1,d)-ref1,at(c2,d)-ref2);
        const inn=(colour(5)+colour(9))/2,outer=(colour(-5)+colour(-9))/2;
        const nearColor=colour(-1.7)-colour(1.7),farColor=outer-inn;
        const lum=near>1&&far>1?Math.min(36,near,far*1.35):0;
        const chroma=inn<8&&nearColor>1&&farColor>2?Math.min(36,nearColor*2.7,farColor*2.0):0;
        // Only reward real, persistent steps: a narrow grid rule yields
        // essentially the same colour and brightness on both sides.
        const strength=Math.max(lum,chroma);
        evidence[k]=strength;
        strong[k]=strength>=2.4?1:0;
      }
    }
    const score=(u,v)=>{
      let sum=0,support=0;
      for(let j=0;j<n;j++){
        const t=.09+.82*j/(n-1),off=Math.round(u+(v-u)*t),k=j*band+off+reach;
        // A 1px tolerance also permits stair-stepping in the sampled image.
        const a=evidence[k],b=off>-reach?evidence[k-1]*.83:0,c=off<reach?evidence[k+1]*.83:0;
        sum+=Math.max(a,b,c);support+=Math.max(strong[k],off>-reach?strong[k-1]:0,off<reach?strong[k+1]:0)
      }
      return {value:sum/n-.035*(Math.abs(u)+Math.abs(v)),support:support/n};
    };
    let best=score(0,0),u0=0,v0=0;
    const baseline=best;
    for(let u=-reach;u<=reach;u++)for(let v=-reach;v<=reach;v++){
      if(Math.abs(u-v)>reach*1.6)continue;
      const f=score(u,v);
      if(f.support>=.66&&f.value>best.value){best=f;u0=u;v0=v}
    }
    if(best.support<.72||best.value<2.1)return [a,b]; // no unsupported trimming
    if(best.value<baseline.value+.28){u0=v0=0;best=baseline}
    if(best.support<.72)return [a,b];
    // Aim just inside a verified edge, by less than two analysis pixels.
    // Avoid a fixed percentage inset that would cut off content on small pages.
    const inset=best.value>5?1.6:.6;
    changed=true;
    return [{x:a.x+nx*(u0+inset),y:a.y+ny*(u0+inset)},{x:b.x+nx*(v0+inset),y:b.y+ny*(v0+inset)}]
  });
  if(!changed)return q;
  const out=[];
  for(let i=0;i<4;i++){
    const [a,b]=lines[(i+3)%4],[c,d]=lines[i],ux=b.x-a.x,uy=b.y-a.y,vx=d.x-c.x,vy=d.y-c.y,den=ux*vy-uy*vx;
    if(Math.abs(den)<1e-5)return q;
    const t=((c.x-a.x)*vy-(c.y-a.y)*vx)/den,x=(a.x+t*ux)/(w-1),y=(a.y+t*uy)/(h-1);
    if(x<-.008||x>1.008||y<-.008||y>1.008)return q;
    out.push({x:clamp(x,0,1),y:clamp(y,0,1)});
  }
  return validQuad(out,.075)&&area(out)>area(q)*.86&&area(out)<area(q)*1.14?out:q;
}
// Build a projective mapping from a unit output rectangle to a quadrilateral.
export function homography(q){
  const [a,b,c,d]=q,dx1=b.x-c.x,dx2=d.x-c.x,dy1=b.y-c.y,dy2=d.y-c.y,dx3=a.x-b.x+c.x-d.x,dy3=a.y-b.y+c.y-d.y;
  let g=0,h=0;const den=dx1*dy2-dx2*dy1;
  if(Math.abs(dx3)+Math.abs(dy3)>1e-9){if(Math.abs(den)<1e-12)throw new Error('Ongeldige hoeken');g=(dx3*dy2-dx2*dy3)/den;h=(dx1*dy3-dx3*dy1)/den}
  return [b.x-a.x+g*b.x,d.x-a.x+h*d.x,a.x,b.y-a.y+g*b.y,d.y-a.y+h*d.y,a.y,g,h]
}
// ISO 216 dimensions in millimetres. Use the actual rounded standard sizes,
// not sqrt(2), so the output and PDF media box agree exactly.
export const PAPER_MM={a0:[841,1189],a1:[594,841],a2:[420,594],a3:[297,420],a4:[210,297],a5:[148,210],a6:[105,148]};
export function normalizePaper(format,fallback='a4'){return format==='original'||Object.hasOwn(PAPER_MM,format)?format:fallback}
export function paperDimensions(format,landscape=false){
  const mm=PAPER_MM[format];return mm?(landscape?[mm[1],mm[0]]:mm.slice()):null
}
// A paper format defines the outer sheet, never the aspect ratio of its content.
export const GEOMETRY_VERSION=2;
export function requiresRewarp(page){
  return normalizePaper(page.format)!=='original'&&page.geometryVersion!==GEOMETRY_VERSION;
}
export function paperFitGeometry(naturalW,naturalH,maxSide,format){
  const mm=paperDimensions(format,naturalW>naturalH);
  let width,height;
  if(mm){
    // Use the smallest sheet containing the natural crop at its native
    // resolution, subject to the selected resolution limit.
    const factor=Math.min(maxSide/Math.max(...mm),Math.max(naturalW/mm[0],naturalH/mm[1]));
    width=Math.max(2,Math.round(mm[0]*factor));height=Math.max(2,Math.round(mm[1]*factor));
  }else{
    const factor=Math.min(1,maxSide/Math.max(naturalW,naturalH));
    width=Math.max(2,Math.round(naturalW*factor));height=Math.max(2,Math.round(naturalH*factor));
  }
  if(!mm)return {width,height,cw:width,ch:height,x:0,y:0};
  const scale=Math.min(1,width/naturalW,height/naturalH);
  const cw=Math.min(width,Math.max(2,Math.round(naturalW*scale))),ch=Math.min(height,Math.max(2,Math.round(naturalH*scale)));
  return {width,height,cw,ch,x:Math.floor((width-cw)/2),y:Math.floor((height-ch)/2)};
}
export function warpDocument({data,width,height},quad,maxSide=2600,format="original"){
  if(!validQuad(quad))throw new Error('De hoeken vormen geen geldige pagina.');
  const q=quad.map(p=>({x:p.x*(width-1),y:p.y*(height-1)}));
  const naturalW=Math.max(dist(q[0],q[1]),dist(q[3],q[2])),naturalH=Math.max(dist(q[0],q[3]),dist(q[1],q[2]));
  const {width:w,height:h,cw,ch,x:ox,y:oy}=paperFitGeometry(naturalW,naturalH,maxSide,format);
  // Normalized bounds survive resizing and restoring a saved base JPEG.
  const content=(cw===w&&ch===h)?null:{x:ox/w,y:oy/h,w:cw/w,h:ch/h};
  const M=homography(q),out=new Uint8ClampedArray(w*h*4);
  if(content)out.fill(255);
  const maxX=width-1,maxY=height-1,stride=width*4,invW=1/(cw-1),invH=1/(ch-1);
  const stepX=M[0]*invW,stepY=M[3]*invW,stepD=M[6]*invW;
  for(let y=0;y<ch;y++){
    let k=((y+oy)*w+ox)*4;
    const v=y*invH;
    let nx=M[1]*v+M[2],ny=M[4]*v+M[5],den=M[7]*v+1;
    for(let x=0;x<cw;x++,k+=4,nx+=stepX,ny+=stepY,den+=stepD){
      const sx=Math.max(0,Math.min(maxX,nx/den)),sy=Math.max(0,Math.min(maxY,ny/den));
      const ix=sx|0,iy=sy|0,fx=sx-ix,fy=sy-iy;
      const j=iy*stride+ix*4,jx=j+(ix<maxX?4:0),jy=j+(iy<maxY?stride:0),jxy=jy+(ix<maxX?4:0);
      const a=(1-fx)*(1-fy),b=fx*(1-fy),c=(1-fx)*fy,d=fx*fy;
      out[k]=data[j]*a+data[jx]*b+data[jy]*c+data[jxy]*d;
      out[k+1]=data[j+1]*a+data[jx+1]*b+data[jy+1]*c+data[jxy+1]*d;
      out[k+2]=data[j+2]*a+data[jx+2]*b+data[jy+2]*c+data[jxy+2]*d;
      out[k+3]=255;
    }
  }
  return {data:out,width:w,height:h,content}
}
// Bump whenever Auto or Zwart-wit changes, so previews and exports of older
// scans can be rebuilt from the stored unfiltered source.
export const FILTER_VERSION=5;
export function requiresRefilter(page){
  // Improvements since v3 affect Auto only. Existing v3 and v4
  // black-and-white pages already contain the current grayscale rendering.
  return page.filter==='auto'?page.filterVersion!==FILTER_VERSION:page.filter==='bw'&&![3,4,FILTER_VERSION].includes(page.filterVersion);
}
// A coarse field describes illumination across entire sheets. A second,
// much finer paper-percentile grid follows a crease / shadow boundary.
// Reject fine estimates outside the neighboring coarse paper range, so
// gray printed headers and dark pen marks are not treated as a shadow.
function paperGrid(gray,w,h,block,quantile){
  const cols=Math.ceil(w/block),rows=Math.ceil(h/block),values=new Float32Array(cols*rows),hist=new Uint32Array(256);
  for(let by=0;by<rows;by++)for(let bx=0;bx<cols;bx++){
    hist.fill(0);let count=0;
    for(let y=by*block;y<Math.min(h,(by+1)*block);y++)for(let x=bx*block;x<Math.min(w,(bx+1)*block);x++){hist[gray[y*w+x]]++;count++}
    values[by*cols+bx]=Math.max(65,percentile(hist,count,quantile))
  }
  return {values,cols,rows,block}
}
function medianGuide(gray,w,h,x,y,radius,values){
  const cx=Math.round(x),cy=Math.round(y);let n=0;
  for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
    const v=gray[clamp(cy+dy*radius,0,h-1)*w+clamp(cx+dx*radius,0,w-1)];
    let k=n++;while(k>0&&values[k-1]>v){values[k]=values[k-1];k--}values[k]=v;
  }
  return values[4]
}
// Build this small edge-aligned brightness map only once per filter, never
// a full-resolution second RGBA image. A brightness guide drawn from nearby
// pixels (median, not the individual ink pixel) selects the correct side
// of an abrupt illumination step, instead of averaging across the crease.
function autoLighting(gray,w,h,coarse){
  let min=255,max=0;for(const value of coarse.values){min=Math.min(min,value);max=Math.max(max,value)}
  if(max-min<9)return null; // uniform illumination needs no fine map
  const block=Math.max(5,Math.round(Math.max(w,h)/105)),fine=paperGrid(gray,w,h,block,.82);
  const step=Math.max(1,Math.ceil(Math.max(w,h)/640)),mw=Math.ceil(w/step),mh=Math.ceil(h/step),map=new Float32Array(mw*mh);
  const guideValues=new Uint8Array(9);
  for(let my=0;my<mh;my++){
    const y=Math.min(h-1,my*step),gy=clamp(y/coarse.block-.5,0,coarse.rows-1),y0=gy|0,y1=Math.min(coarse.rows-1,y0+1),fy=gy-y0;
    for(let mx=0;mx<mw;mx++){
      const x=Math.min(w-1,mx*step),gx=clamp(x/coarse.block-.5,0,coarse.cols-1),x0=gx|0,x1=Math.min(coarse.cols-1,x0+1),fx=gx-x0,C=coarse.values;
      const a=C[y0*coarse.cols+x0],b=C[y0*coarse.cols+x1],c=C[y1*coarse.cols+x0],d=C[y1*coarse.cols+x1];
      const local=(a*(1-fx)+b*fx)*(1-fy)+(c*(1-fx)+d*fx)*fy,low=Math.min(a,b,c,d),high=Math.max(a,b,c,d);
      const spread=high-low;
      if(spread<9){map[my*mw+mx]=local;continue}
      const u=clamp(x/fine.block-.5,0,fine.cols-1),v=clamp(y/fine.block-.5,0,fine.rows-1),ix=u|0,iy=v|0;
      const guide=medianGuide(gray,w,h,x,y,Math.max(1,Math.round(step*.8)),guideValues);
      let weighted=0,total=0,spatial=0,spatialTotal=0;
      // Use nearby tiles from both sides of the shadow. A wider search
      // fills tiles crossed diagonally by the crease with true paper tones.
      for(let j=Math.max(0,iy-1);j<=Math.min(fine.rows-1,iy+2);j++)for(let i=Math.max(0,ix-1);i<=Math.min(fine.cols-1,ix+2);i++){
        const candidate=fine.values[j*fine.cols+i];
        if(candidate<low-4||candidate>high+4)continue;
        const dist2=(i-u)*(i-u)+(j-v)*(j-v),space=1/(.4+dist2*dist2);
        const delta=Math.abs(candidate-guide),z=delta/6,weight=space/(1+z*z*z*z);
        weighted+=weight*candidate;total+=weight;spatial+=space*candidate;spatialTotal+=space;
      }
      if(!spatialTotal){map[my*mw+mx]=local;continue}
      const near=spatial/spatialTotal,edge=total>1e-6?weighted/total:near;
      // If the guide lands on actual dark ink rather than paper, the
      // spatial estimate stays in control. No forced black/white threshold.
      const trust=clamp((guide-low+8)/10,0,1)*clamp((high+8-guide)/10,0,1);
      const adapt=clamp((spread-9)/12,0,1);
      let target=near+(edge-near)*trust;
      // A crease can also have a narrow, softly shaded ridge on its dark
      // side. Only near a verified paper lighting transition, permit a
      // restrained correction supported by a second, wider neighborhood.
      // Fine one-pixel rules and isolated pen strokes do not control it.
      if(spread>=18&&target<high-8&&guide<target-3&&guide>=low*.83){
        const wide=Math.max(guide,medianGuide(gray,w,h,x,y,Math.max(2,step*2),guideValues));
        const dip=Math.min(low*.11,Math.max(0,target-wide));
        if(wide>=low*.83)target-=dip*.78;
      }
      map[my*mw+mx]=local+(target-local)*adapt;
    }
  }
  return {map,mw,mh,step}
}
// Detect a second kind of illumination defect that high-percentile tiles
// miss entirely: a slender, low-contrast crease with a sharp light boundary
// on one side and a gradual fade back to the paper on the other. Work on
// a small paper-tone map, not on the original ink. A constant gray table
// cell or a printed line does not have the same asymmetric light profile.
function creaseLighting(gray,w,h,coarse,lighting){
  if(Math.min(w,h)<90)return lighting;
  // No shadow or ink in a genuinely uniform input. Test a sparse sample
  // before spending time constructing the detailed paper map.
  let min=255,max=0;
  for(let y=0;y<h;y+=Math.max(1,Math.floor(h/75)))for(let x=0;x<w;x+=Math.max(1,Math.floor(w/75))){
    const v=gray[y*w+x];min=Math.min(min,v);max=Math.max(max,v)
  }
  if(max-min<5)return lighting;
  const step=Math.max(1,Math.ceil(Math.max(w,h)/720)),mw=Math.ceil(w/step),mh=Math.ceil(h/step),size=mw*mh;
  const base=new Float32Array(size),paper=new Float32Array(size),residual=new Float32Array(size);
  const values=new Uint8Array(9);
  const interp=(grid,gw,gh,x,y)=>{
    x=clamp(x,0,gw-1);y=clamp(y,0,gh-1);
    const ix=x|0,iy=y|0,jx=Math.min(gw-1,ix+1),jy=Math.min(gh-1,iy+1),a=x-ix,b=y-iy;
    return (grid[iy*gw+ix]*(1-a)+grid[iy*gw+jx]*a)*(1-b)+(grid[jy*gw+ix]*(1-a)+grid[jy*gw+jx]*a)*b
  };
  let candidates=0;
  for(let y=0;y<mh;y++)for(let x=0;x<mw;x++){
    const sx=Math.min(w-1,x*step),sy=Math.min(h-1,y*step),k=y*mw+x;
    base[k]=lighting?interp(lighting.map,lighting.mw,lighting.mh,sx/lighting.step,sy/lighting.step):
      interp(coarse.values,coarse.cols,coarse.rows,sx/coarse.block-.5,sy/coarse.block-.5);
    // Upper neighborhood median excludes thin graph lines and pen strokes.
    medianGuide(gray,w,h,sx,sy,Math.max(1,step),values);const a=values[6];
    medianGuide(gray,w,h,sx,sy,Math.max(2,step*2),values);
    paper[k]=Math.max(a,values[5]);
    residual[k]=Math.max(0,base[k]-paper[k]);
    if(residual[k]>=6&&residual[k]<65&&paper[k]>95)candidates++;
  }
  if(candidates<size*.001)return lighting;
  const mask=new Float32Array(size),normalX=new Float32Array(size),normalY=new Float32Array(size);
  const r=(x,y)=>interp(residual,mw,mh,x,y);
  const length=Math.max(mw,mh),scale=Math.max(.65,length/560);
  let seeds=0;
  for(let y=3;y<mh-3;y+=2)for(let x=3;x<mw-3;x+=2){
    const k=y*mw+x;if(residual[k]>57||paper[k]<95||residual[k]<1)continue;
    const dx=r(x+2,y)-r(x-2,y),dy=r(x,y+2)-r(x,y-2),mag=Math.hypot(dx,dy);
    if(mag<4.2)continue;
    const nx=dx/mag,ny=dy/mag,tx=-ny,ty=nx;
    const profile=d=>r(x+nx*d*scale,y+ny*d*scale);
    const light=profile(-4),near=profile(3),mid=profile(6),deep=profile(10),peak=Math.max(near,mid,deep);
    if(peak<7||peak>60||peak-light<5||light>peak*.55)continue;
    // A real crease typically has a series of intermediate shades as it
    // flattens out. Reject uniform bands and two-sided sharp ink rectangles.
    const fade=[profile(12),profile(18),profile(25),profile(34),profile(43)];
    let gradual=0,falling=0,previous=peak,end=43;
    for(let i=0;i<fade.length;i++){
      const v=fade[i];
      if(v>peak*.16&&v<peak*.88)gradual++;
      if(previous-v>=Math.max(1.0,peak*.055))falling++;
      previous=v;
      if(v<=Math.max(2.5,peak*.13)){end=[12,18,25,34,43][i];break}
    }
    if(gradual<2||falling<2||previous>peak*.62)continue;
    // Confirm the same oriented edge along the fold, not a local speck
    // or an isolated letter. Samples on both sides of the seed must agree.
    let left=0,right=0;
    for(const t of [-13,-7,7,13]){
      const xx=x+tx*t*scale,yy=y+ty*t*scale;
      if(xx<3||xx>mw-4||yy<3||yy>mh-4)continue;
      const p=r(xx+nx*5*scale,yy+ny*5*scale),q=r(xx-nx*4*scale,yy-ny*4*scale);
      if(p-q>=Math.max(3,peak*.24)&&p>=peak*.36&&p<70){if(t<0)left++;else right++}
    }
    if(!left||!right)continue;
    seeds++;
    const strength=clamp(.84+(peak-light-5)/35,.84,1);
    for(let d=-2;d<=end*scale;d+=1)for(let t=-3;t<=3;t++){
      const xx=Math.round(x+nx*d+tx*t),yy=Math.round(y+ny*d+ty*t);
      if(xx<0||xx>=mw||yy<0||yy>=mh)continue;
      const i=yy*mw+xx;
      if(strength>mask[i]){mask[i]=strength;normalX[i]=nx;normalY[i]=ny}
    }
  }
  if(seeds<Math.max(8,Math.round(length*.022)))return lighting;
  // A drawing, grid crossing or changing fold depth may interrupt the
  // local edge detector. Bridge gaps only along two corroborating segments
  // with the same orientation. No extension into arbitrary dark shapes.
  const bridges=new Float32Array(size),bridgeSource=new Int32Array(size),directions=Array.from({length:12},(_,i)=>({x:Math.cos(i*Math.PI/12),y:Math.sin(i*Math.PI/12)}));
  const reach=Math.max(20,Math.round(length*.12));
  for(let y=2;y<mh-2;y++)for(let x=2;x<mw-2;x++){
    const k=y*mw+x;if(mask[k]||residual[k]<3||residual[k]>62||paper[k]<95)continue;
    let best=0,source=-1;
    for(const dir of directions){
      let negative=-1,positive=-1,negDist=0,posDist=0;
      for(let d=4;d<=reach;d+=4){
        for(const sign of [-1,1]){
          if(sign<0?negative>=0:positive>=0)continue;
          const xx=Math.round(x+dir.x*d*sign),yy=Math.round(y+dir.y*d*sign);
          if(xx<0||xx>=mw||yy<0||yy>=mh)continue;
          const i=yy*mw+xx;
          if(mask[i]>.7&&Math.abs(normalX[i]*dir.x+normalY[i]*dir.y)<.35){
            if(sign<0){negative=i;negDist=d}else{positive=i;posDist=d}
          }
        }
        if(negative>=0&&positive>=0)break;
      }
      if(negative<0||positive<0||Math.abs(normalX[negative]*normalX[positive]+normalY[negative]*normalY[positive])<.84)continue;
      const weight=.97*Math.min(mask[negative],mask[positive]);
      if(weight>best){best=weight;source=negDist<posDist?negative:positive}
    }
    if(source>=0){bridges[k]=best;bridgeSource[k]=source}
  }
  for(let i=0;i<size;i++)if(bridges[i]){
    mask[i]=bridges[i];normalX[i]=normalX[bridgeSource[i]];normalY[i]=normalY[bridgeSource[i]]
  }
  const map=new Float32Array(base),along=new Uint8Array(13);
  for(let y=0;y<mh;y++)for(let x=0;x<mw;x++){
    const k=y*mw+x;
    let index=k,weight=mask[k];
    if(!weight){
      // Bridge tiny gaps at crossings with printed or drawn content.
      for(let oy=-2;oy<=2;oy++)for(let ox=-2;ox<=2;ox++){
        const xx=x+ox,yy=y+oy;if(xx<0||xx>=mw||yy<0||yy>=mh)continue;
        const i=yy*mw+xx,v=mask[i]*.80;if(v>weight){weight=v;index=i}
      }
    }
    if(!weight||base[k]<110)continue;
    const nx=normalX[index],ny=normalY[index],tx=-ny,ty=nx;
    // Follow the crease rather than looking over the sharp edge. The upper
    // percentile along the fold ignores crossings with text and graph lines.
    for(let j=0;j<13;j++){
      const sx=clamp(Math.round((x+tx*(j-6)*1.8)*step),0,w-1),sy=clamp(Math.round((y+ty*(j-6)*1.8)*step),0,h-1);
      const v=gray[sy*w+sx];let n=j;while(n>0&&along[n-1]>v){along[n]=along[n-1];n--}along[n]=v
    }
    const estimate=Math.max(along[8],paper[k]-5,base[k]*.77);
    const dip=clamp(base[k]-estimate,0,base[k]*.23);
    map[k]=base[k]-dip*weight;
  }
  return {map,mw,mh,step}
}
export function filterImage({data,width,height,content=null},mode){
  // Filter only actual document pixels. Work in-place on the output copy,
  // with an offset and stride, rather than allocate two more full rasters.
  let ox=0,oy=0,w=width,h=height;
  if(content){
    const x=Math.max(0,Math.round(content.x*width)),y=Math.max(0,Math.round(content.y*height));
    const cw=Math.min(width-x,Math.round((content.x+content.w)*width)-x),ch=Math.min(height-y,Math.round((content.y+content.h)*height)-y);
    if(cw>0&&ch>0){ox=x;oy=y;w=cw;h=ch;}
  }
  const out=new Uint8ClampedArray(data),stride=width*4;
  if(w!==width||h!==height){
    out.fill(255,0,oy*stride);out.fill(255,(oy+h)*stride);
    for(let y=oy;y<oy+h;y++){
      out.fill(255,y*stride,(y*width+ox)*4);
      out.fill(255,(y*width+ox+w)*4,(y+1)*stride);
    }
  }
  const result={data:out,width,height,content};
  if(mode==='color')return result;
  const gray=new Uint8Array(w*h);
  for(let y=0;y<h;y++)for(let x=0,k=((y+oy)*width+ox)*4;x<w;x++,k+=4)gray[y*w+x]=Math.round(data[k]*.299+data[k+1]*.587+data[k+2]*.114);
  if(mode==='gray'){
    for(let y=0;y<h;y++)for(let x=0,k=((y+oy)*width+ox)*4;x<w;x++,k+=4)out[k]=out[k+1]=out[k+2]=gray[y*w+x];
    return result;
  }
  // Estimate the lighting over larger areas, not at individual characters
  // or narrow printed bands. A high percentile deliberately ignores ink.
  const block=Math.max(16,Math.round(Math.max(w,h)/16));
  const coarse=paperGrid(gray,w,h,block,.90),{cols,rows,values:bg}=coarse;
  const lighting=mode==='auto'?creaseLighting(gray,w,h,coarse,autoLighting(gray,w,h,coarse)):null;
  // Continuous, monotonic tone curve. The previous narrow curve mapped
  // gray headers AND their dark text to black. Retain the full tonal range,
  // keep antialiased letter edges thin, and never dilate ink into neighbors.
  const bwCurve=new Uint8Array(1025);
  if(mode==='bw')for(let j=0;j<=1024;j++)bwCurve[j]=Math.round(255*Math.pow(clamp((j/1024-.035)/.96,0,1),1.65));
  // Both lighting maps use a separable bilinear interpolation; compute
  // horizontal indices/weights once, then reuse them in all output rows.
  const grid=lighting?lighting.map:bg,gridW=lighting?lighting.mw:cols,gridH=lighting?lighting.mh:rows,step=lighting?lighting.step:block,offset=lighting?0:.5;
  const xStart=new Int32Array(w),xEnd=new Int32Array(w),xWeight=new Float32Array(w);
  for(let x=0;x<w;x++){
    const u=clamp(x/step-offset,0,gridW-1),ix=u|0;
    xStart[x]=ix;xEnd[x]=Math.min(gridW-1,ix+1);xWeight[x]=u-ix
  }
  for(let y=0;y<h;y++){
    const v=clamp(y/step-offset,0,gridH-1),iy=v|0,row0=iy*gridW,row1=Math.min(gridH-1,iy+1)*gridW,fy=v-iy;
    for(let x=0;x<w;x++){
      const a=xStart[x],b=xEnd[x],fx=xWeight[x];
      const local=(grid[row0+a]*(1-fx)+grid[row0+b]*fx)*(1-fy)+(grid[row1+a]*(1-fx)+grid[row1+b]*fx)*fy;
      const i=y*w+x,k=((y+oy)*width+ox+x)*4;
      if(mode==='bw'){
        const ratio=gray[i]/Math.max(65,local);
        const bw=bwCurve[Math.min(1024,Math.round(ratio*1024))];
        out[k]=out[k+1]=out[k+2]=bw;
      }else{
        // A little more white on neutral paper highlights. Keep color in
        // text, stamps, and photos; do not threshold faint gray print.
        const factor=Math.min(2.65,255/Math.max(75,local));
        const chroma=Math.max(data[k],data[k+1],data[k+2])-Math.min(data[k],data[k+1],data[k+2]);
        const white=.86*clamp((gray[i]/Math.max(75,local)-.965)/.035,0,1)*clamp((42-chroma)/24,0,1);
        for(let c=0;c<3;c++){
          const value=clamp(255-(255-data[k+c]*factor)*1.30);
          out[k+c]=value+(255-value)*white;
        }
      }
    }
  }
  return result
}
