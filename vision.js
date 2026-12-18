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
function paperEvidence(q,g,w,h){
  let positive=0,negative=0,strongSides=0,total=0,weakPositive=0,weakNegative=0,weakSides=0;
  // Average small neighbourhoods to suppress sensor noise and fine wood grain.
  const sample=(x,y)=>{
    x=Math.round(x);y=Math.round(y);let value=0,count=0;
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
      const xx=x+dx,yy=y+dy;if(xx<0||xx>=w||yy<0||yy>=h)continue;
      value+=g[yy*w+xx];count++;
    }
    return value/count;
  };
  for(let i=0;i<4;i++){
    const a={x:q[i].x*(w-1),y:q[i].y*(h-1)},b={x:q[(i+1)%4].x*(w-1),y:q[(i+1)%4].y*(h-1)};
    const length=dist(a,b),nx=-(b.y-a.y)/length,ny=(b.x-a.x)/length;
    if(length<8)continue;
    let sidePositive=0,sideCount=0,sideWeak=0;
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
    }
    if(sideCount>=9&&sidePositive/sideCount>=.35)strongSides++;
    if(sideCount>=9&&sideWeak/sideCount>=.60)weakSides++;
  }
  return {positive:positive/Math.max(1,total),negative:negative/Math.max(1,total),strongSides,total,weakPositive:weakPositive/Math.max(1,total),weakNegative:weakNegative/Math.max(1,total),weakSides};
}
export function detectDocument({data,width:w,height:h}){
  if(w<30||h<30)return {quad:null,confidence:0,sharpness:0};
  const n=w*h,{g,hist,grad,sharpness}=grayAndGradient(data,w,h);let best=null,bestScore=.52,bestStrong=false;const workspace={seen:new Uint8Array(n),queue:new Int32Array(n)};
  const consider=(points,count,edge=false)=>{
    const hull=convexHull(points),quad=toQuad(hull);if(!quad||!validQuad(quad,.075))return;
    const a=area(quad),ha=area(hull);if(a>.94||a/ha<.76)return;
    const touches=quad.filter(p=>p.x<.012||p.x>.988||p.y<.012||p.y>.988).length;
    if(touches>=2)return;
    const {strength,coverage,weakStrength,weakCoverage}=edgeStrength(quad,grad,w,h);
    if(weakCoverage<.58)return;
    const fill=count/(n*Math.max(ha,.001));if(!edge&&fill<.42)return;
    const evidence=paperEvidence(quad,g,w,h);
    // Favour a complete, light sheet; reject the dark phone silhouette and
    // ambiguous closed outlines. Some unsupported samples are allowed for a
    // shadow crossing an actual page edge.
    if(evidence.total<45)return;
    const strong=coverage>=.45&&strength>=.37&&evidence.strongSides>=3&&evidence.positive>=.50&&evidence.negative<=.27;
    // At low contrast, require consistent light-paper polarity along all
    // four edges, not merely a faint rectangle or a patch of wood grain.
    const weak=weakCoverage>=.72&&weakStrength>=.36&&evidence.weakSides===4&&evidence.weakPositive>=.76&&evidence.weakNegative<=.10&&!touches&&a>=.10;
    if(!strong&&!weak)return;
    const angles=quad.map((p,i)=>{const a=quad[(i+3)%4],b=quad[(i+1)%4];return Math.abs(((a.x-p.x)*(b.x-p.x)+(a.y-p.y)*(b.y-p.y))/(dist(a,p)*dist(b,p)))});
    const angleScore=1-angles.reduce((s,v)=>s+v,0)/4;if(angleScore<.32||(!strong&&angleScore<.45))return;
    const score=strong?
      .23*strength+.14*coverage+.28*Math.min(1,a/.72)+.10*(a/ha)+.08*angleScore+.17*evidence.positive-(.10*evidence.negative)-(touches*.13)-(edge?.035:0):
      .12*weakStrength+.12*weakCoverage+.30*Math.min(1,a/.72)+.12*(a/ha)+.10*angleScore+.24*evidence.weakPositive-.15*evidence.weakNegative-.055-(edge?.035:0);
    if(score>bestScore){bestScore=score;best=quad;bestStrong=strong&&evidence.positive>=.84&&coverage>=.85&&a>=.46}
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
  return {quad:best,confidence:best?bestScore:0,sharpness}
}
// Build a projective mapping from a unit output rectangle to a quadrilateral.
export function homography(q){
  const [a,b,c,d]=q,dx1=b.x-c.x,dx2=d.x-c.x,dy1=b.y-c.y,dy2=d.y-c.y,dx3=a.x-b.x+c.x-d.x,dy3=a.y-b.y+c.y-d.y;
  let g=0,h=0;const den=dx1*dy2-dx2*dy1;
  if(Math.abs(dx3)+Math.abs(dy3)>1e-9){if(Math.abs(den)<1e-12)throw new Error('Ongeldige hoeken');g=(dx3*dy2-dx2*dy3)/den;h=(dx1*dy3-dx3*dy1)/den}
  return [b.x-a.x+g*b.x,d.x-a.x+h*d.x,a.x,b.y-a.y+g*b.y,d.y-a.y+h*d.y,a.y,g,h]
}
export function warpDocument({data,width,height},quad,maxSide=2600){
  if(!validQuad(quad))throw new Error('De hoeken vormen geen geldige pagina.');
  const q=quad.map(p=>({x:p.x*(width-1),y:p.y*(height-1)}));
  let w=Math.max(dist(q[0],q[1]),dist(q[3],q[2])),h=Math.max(dist(q[0],q[3]),dist(q[1],q[2]));
  const scale=Math.min(1,maxSide/Math.max(w,h));w=Math.max(2,Math.round(w*scale));h=Math.max(2,Math.round(h*scale));
  const M=homography(q),out=new Uint8ClampedArray(w*h*4);
  const maxX=width-1,maxY=height-1,stride=width*4,invW=1/(w-1),invH=1/(h-1);
  const stepX=M[0]*invW,stepY=M[3]*invW,stepD=M[6]*invW;
  let k=0;
  for(let y=0;y<h;y++){
    const v=y*invH;
    let nx=M[1]*v+M[2],ny=M[4]*v+M[5],den=M[7]*v+1;
    for(let x=0;x<w;x++,k+=4,nx+=stepX,ny+=stepY,den+=stepD){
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
  return {data:out,width:w,height:h}
}
export function filterImage({data,width:w,height:h},mode){
  const out=new Uint8ClampedArray(data);if(mode==='color')return {data:out,width:w,height:h};
  const n=w*h,gray=new Uint8Array(n);
  for(let i=0,k=0;i<n;i++,k+=4)gray[i]=Math.round(data[k]*.299+data[k+1]*.587+data[k+2]*.114);
  if(mode==='gray'){for(let i=0,k=0;i<n;i++,k+=4)out[k]=out[k+1]=out[k+2]=gray[i];return {data:out,width:w,height:h}}
  // Local background estimation from high luminance percentile in blocks.
  // Interpolation prevents block seams and preserves small text and color.
  const block=Math.max(16,Math.round(Math.max(w,h)/24)),cols=Math.ceil(w/block),rows=Math.ceil(h/block),bg=new Float32Array(cols*rows),hist=new Uint32Array(256);
  for(let by=0;by<rows;by++)for(let bx=0;bx<cols;bx++){
    hist.fill(0);let count=0;for(let y=by*block;y<Math.min(h,(by+1)*block);y++)for(let x=bx*block;x<Math.min(w,(bx+1)*block);x++){hist[gray[y*w+x]]++;count++}
    bg[by*cols+bx]=Math.max(65,percentile(hist,count,.83))
  }
  for(let y=0;y<h;y++){const gy=clamp(y/block-.5,0,rows-1),y0=Math.floor(gy),y1=Math.min(rows-1,y0+1),fy=gy-y0;
    for(let x=0;x<w;x++){const gx=clamp(x/block-.5,0,cols-1),x0=Math.floor(gx),x1=Math.min(cols-1,x0+1),fx=gx-x0;
      const local=(bg[y0*cols+x0]*(1-fx)+bg[y0*cols+x1]*fx)*(1-fy)+(bg[y1*cols+x0]*(1-fx)+bg[y1*cols+x1]*fx)*fy,i=y*w+x,k=i*4;
      if(mode==='bw'){const bw=gray[i]<Math.max(45,local*.8-9)?0:255;out[k]=out[k+1]=out[k+2]=bw}
      else {const factor=Math.min(2.4,245/Math.max(85,local));for(let c=0;c<3;c++)out[k+c]=clamp((data[k+c]*factor-128)*1.12+128)}
    }
  }
  return {data:out,width:w,height:h}
}
