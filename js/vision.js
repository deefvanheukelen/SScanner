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
function components(mask,w,h,visit){
  // Connected foreground; retain at most two points per row for convex hull.
  const seen=new Uint8Array(mask.length),queue=new Int32Array(mask.length);
  for(let start=0;start<mask.length;start++){
    if(!mask[start]||seen[start])continue;
    let head=0,tail=1;queue[0]=start;seen[start]=1;
    const minX=new Int16Array(h);minX.fill(w);const maxX=new Int16Array(h);maxX.fill(-1);
    let ymin=h,ymax=0;
    while(head<tail){
      const k=queue[head++],x=k%w,y=(k/w)|0;
      if(x<minX[y])minX[y]=x;if(x>maxX[y])maxX[y]=x;if(y<ymin)ymin=y;if(y>ymax)ymax=y;
      if(x>0)push(k-1);if(x<w-1)push(k+1);if(y>0)push(k-w);if(y<h-1)push(k+w);
      function push(j){if(mask[j]&&!seen[j]){seen[j]=1;queue[tail++]=j}}
    }
    if(tail<w*h*.035||ymax-ymin<h*.12)continue;
    const points=[];for(let y=ymin;y<=ymax;y++)if(maxX[y]>=0){points.push({x:minX[y]/(w-1),y:y/(h-1)});if(maxX[y]!==minX[y])points.push({x:maxX[y]/(w-1),y:y/(h-1)})}
    visit(points,tail)
  }
}
function grayAndGradient(data,w,h){
  const n=w*h,g=new Uint8Array(n),hist=new Uint32Array(256),grad=new Float32Array(n);let sharp=0,interior=0;
  for(let i=0,j=0;i<n;i++,j+=4){g[i]=Math.round(data[j]*.299+data[j+1]*.587+data[j+2]*.114);hist[g[i]]++}
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){const k=y*w+x;const dx=g[k+1]-g[k-1],dy=g[k+w]-g[k-w];grad[k]=Math.hypot(dx,dy);if(x>w*.12&&x<w*.88&&y>h*.12&&y<h*.88){const lap=4*g[k]-g[k-1]-g[k+1]-g[k-w]-g[k+w];sharp+=lap*lap;interior++}}
  return {g,hist,grad,sharpness:sharp/Math.max(1,interior)}
}
function edgeStrength(q,grad,w,h){let count=0,total=0;
  for(let i=0;i<4;i++){const a=q[i],b=q[(i+1)%4];for(let j=1;j<=23;j++){const t=j/24,x=Math.round((a.x+(b.x-a.x)*t)*(w-1)),y=Math.round((a.y+(b.y-a.y)*t)*(h-1));let m=0;for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){const xx=x+dx,yy=y+dy;if(xx>0&&xx<w-1&&yy>0&&yy<h-1)m=Math.max(m,grad[yy*w+xx])}total+=Math.min(1,m/38);if(m>20)count++}}
  return {strength:total/92,coverage:count/92}
}
export function detectDocument({data,width:w,height:h}){
  if(w<30||h<30)return {quad:null,sharpness:0};
  const n=w*h,{g,hist,grad,sharpness}=grayAndGradient(data,w,h);let best=null,bestScore=.30;
  const consider=(points,count,edge=false)=>{
    const hull=convexHull(points),quad=toQuad(hull);if(!quad||!validQuad(quad,.075))return;
    const a=area(quad),ha=area(hull);if(a>.94||a/ha<.76)return;
    const touches=quad.filter(p=>p.x<.012||p.x>.988||p.y<.012||p.y>.988).length;
    if(touches>=2)return;
    const {strength,coverage}=edgeStrength(quad,grad,w,h);
    if(coverage<.45||strength<.37)return;
    const fill=count/(n*Math.max(ha,.001));if(!edge&&fill<.42)return;
    const angles=quad.map((p,i)=>{const a=quad[(i+3)%4],b=quad[(i+1)%4];return Math.abs(((a.x-p.x)*(b.x-p.x)+(a.y-p.y)*(b.y-p.y))/(dist(a,p)*dist(b,p)))});
    const angleScore=1-angles.reduce((s,v)=>s+v,0)/4;if(angleScore<.32)return;
    const score=.35*strength+.22*coverage+.21*Math.min(1,a/.56)+.12*(a/ha)+.10*angleScore-(touches*.13)-(edge?.035:0);
    if(score>bestScore){bestScore=score;best=quad}
  };
  // Try light and dark surfaces at several global thresholds. Text holes do not
  // break the surrounding paper component. Edge contours provide a fallback.
  const t=otsu(hist,n),p55=percentile(hist,n,.55),p80=percentile(hist,n,.8),mask=new Uint8Array(n);
  const ts=[...new Set([t,clamp(t+22),clamp(t-22),p55,p80].map(Math.round))];
  for(const threshold of ts){if(threshold<12||threshold>247)continue;for(let mode=0;mode<2;mode++){for(let i=0;i<n;i++)mask[i]=mode?g[i]>threshold:g[i]<=threshold;components(mask,w,h,(p,c)=>consider(p,c))}}
  if(!best||bestScore<.7){
    mask.fill(0);for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){const i=y*w+x;if(grad[i]>39){mask[i]=mask[i-1]=mask[i+1]=mask[i-w]=mask[i+w]=1}}
    components(mask,w,h,(p,c)=>consider(p,c,true))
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
  for(let y=0;y<h;y++){const v=y/(h-1);for(let x=0;x<w;x++){
    const u=x/(w-1),den=M[6]*u+M[7]*v+1;
    const sx=clamp((M[0]*u+M[1]*v+M[2])/den,0,width-1),sy=clamp((M[3]*u+M[4]*v+M[5])/den,0,height-1);
    const ix=Math.floor(sx),iy=Math.floor(sy),fx=sx-ix,fy=sy-iy,j=(iy*width+ix)*4,jx=(iy*width+Math.min(width-1,ix+1))*4,jy=(Math.min(height-1,iy+1)*width+ix)*4,jxy=(Math.min(height-1,iy+1)*width+Math.min(width-1,ix+1))*4,k=(y*w+x)*4;
    for(let c=0;c<3;c++)out[k+c]=(data[j+c]*(1-fx)+data[jx+c]*fx)*(1-fy)+(data[jy+c]*(1-fx)+data[jxy+c]*fx)*fy;out[k+3]=255
  }}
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
