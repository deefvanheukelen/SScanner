// Conservative mixed-content reconstruction. All processing is on a disposable
// export copy; the saved source remains untouched.
const lum=(d,i)=>(d[i]*77+d[i+1]*150+d[i+2]*29)>>8;
const chroma=(d,i)=>Math.max(d[i],d[i+1],d[i+2])-Math.min(d[i],d[i+1],d[i+2]);
const clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
export function isTextHeavy(words){
  const credible=words.filter(w=>w.confidence>=65&&/[\p{L}\p{N}]/u.test(w.text));
  return credible.length>=8&&new Set(credible.map(w=>w.line)).size>=3&&credible.reduce((n,w)=>n+w.text.length,0)>=35
}
export function selectableWords(words){
  return words.filter(w=>w.confidence>=55&&/[\p{L}\p{N}]/u.test(w.text)).map(w=>({...w,visible:false}))
}
// Large-tile upper percentiles estimate illumination rather than local ink.
// Only neutral, light pixels are whitened. Colored/dark material stays in the
// residual image. This is intentionally not an aggressive binary threshold.
function normalizeBackground(data,w,h){
  const step=clamp(Math.round(Math.max(w,h)/50),24,75),nx=Math.ceil(w/step),ny=Math.ceil(h/step),bg=new Float32Array(nx*ny);
  let count=0,paper=0;
  for(let ty=0;ty<ny;ty++)for(let tx=0;tx<nx;tx++){
    const bins=new Uint32Array(256);let n=0,samples=0;
    for(let y=ty*step;y<Math.min(h,(ty+1)*step);y+=3)for(let x=tx*step;x<Math.min(w,(tx+1)*step);x+=3){
      const i=(y*w+x)*4,v=lum(data,i);samples++;count++;
      if(chroma(data,i)<=38&&v>=125){bins[v]++;n++;paper++}
    }
    let top=255,seen=0;
    if(n>=samples*.45){for(let v=255;v>=125;v--){seen+=bins[v];if(seen>=n*.22){top=v;break}}}
    bg[ty*nx+tx]=top
  }
  if(paper<count*.57)return false;
  // A fold often stretches across the whole sheet. A robust row/column
  // upper percentile captures narrow, neutral shadows that are too small
  // for the local tile grid, while leaving most printed shaded boxes alone.
  function axisBackground(vertical){
    const len=vertical?w:h,across=vertical?h:w,values=new Float32Array(len),bins=new Uint32Array(256);
    for(let q=0;q<len;q++){
      bins.fill(0);let n=0,samples=0;
      for(let p=0;p<across;p+=4){
        const i=(vertical?p*w+q:q*w+p)*4,v=lum(data,i);samples++;
        if(v>=125&&chroma(data,i)<=38){bins[v]++;n++}
      }
      let top=255,seen=0;
      if(n>=samples*.65)for(let v=255;v>=125;v--){seen+=bins[v];if(seen>=n*.10){top=v;break}}
      values[q]=top
    }
    return values
  }
  const rows=axisBackground(false),cols=axisBackground(true);
  // Interpolation avoids artifacts along grid boundaries.
  for(let y=0;y<h;y++){
    const fy=clamp(y/step-.5,0,ny-1),y0=Math.floor(fy),y1=Math.min(ny-1,y0+1),dy=fy-y0;
    for(let x=0;x<w;x++){
      const i=(y*w+x)*4,v=lum(data,i),s=chroma(data,i);
      if(v<125||s>36)continue;
      const fx=clamp(x/step-.5,0,nx-1),x0=Math.floor(fx),x1=Math.min(nx-1,x0+1),dx=fx-x0;
      const tile=(bg[y0*nx+x0]*(1-dx)+bg[y0*nx+x1]*dx)*(1-dy)+(bg[y1*nx+x0]*(1-dx)+bg[y1*nx+x1]*dx)*dy;
      const level=Math.min(tile,rows[y],cols[x]);
      // Preserve contrast of strokes (including light-gray print); only
      // very near-paper pixels become white. Darker material is untouched.
      const delta=level-v;
      if(delta>43||level<135)continue;
      const gain=Math.max(0,255-level)*clamp((43-delta)/43,0,1);
      const add=delta<=5&&s<=24?255-Math.min(data[i],data[i+1],data[i+2]):gain;
      for(let k=0;k<3;k++)data[i+k]=clamp(Math.round(data[i+k]+add),0,255);
    }
  }
  return true
}
function box(w,pad,W,H){return {l:clamp(Math.floor(w.x-pad),0,W),t:clamp(Math.floor(w.y-pad),0,H),r:clamp(Math.ceil(w.x+w.w+pad),0,W),b:clamp(Math.ceil(w.y+w.h+pad),0,H)}}
function overlap(a,b){return a.l<b.r&&a.r>b.l&&a.t<b.b&&a.b>b.t}
function white(data,W,b){
  for(let y=b.t;y<b.b;y++)for(let x=b.l;x<b.r;x++){const i=(y*W+x)*4;data[i]=data[i+1]=data[i+2]=255}
}
function wordCandidate(data,W,H,word,boxes,index){
  // Leave numerals, IDs, punctuation, non-Latin symbols and short or doubtful
  // words as pixels even when OCR believes it has read them. In technical
  // scans a guessed measurement must never replace its original appearance.
  if(word.confidence<(word.text.length>=5?92:96)||!/^\p{Script=Latin}{3,}$/u.test(word.text)||word.h<8||word.h>H*.09)return null;
  const pad=clamp(Math.round(word.h*.10),2,5),b=box(word,pad,W,H);
  if(b.l===0||b.t===0||b.r===W||b.b===H||boxes.some((other,i)=>i!==index&&overlap(b,other)))return null;
  let dark=0,colored=0,light=0,edge=0,edgeDark=0,minX=W,maxX=0,minY=H,maxY=0;
  const strokes=[];
  const area=(b.r-b.l)*(b.b-b.t);
  for(let y=b.t;y<b.b;y++)for(let x=b.l;x<b.r;x++){
    const i=(y*W+x)*4,v=lum(data,i);
    if(chroma(data,i)>24)colored++;
    if(v>=235)light++;
    if(v<175){dark++;minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y)}
    if(x===b.l||x===b.r-1||y===b.t||y===b.b-1){edge++;if(v<225)edgeDark++}
  }
  if(colored>area*.015||light<area*.48||dark<area*.035||dark>area*.55||edgeDark>edge*.025||maxX<=minX||maxY<=minY)return null;
  const inkHeight=maxY-minY+1;
  for(let y=minY;y<=maxY;y++){
    let run=0;
    for(let x=minX;x<=maxX+1;x++){
      if(x<=maxX&&lum(data,(y*W+x)*4)<175)run++;
      else if(run){if(run<=inkHeight*.35)strokes.push(run);run=0}
    }
  }
  strokes.sort((a,b)=>a-b);
  const stroke=strokes[Math.floor(strokes.length/2)]||0;
  return {b,strokeRatio:stroke/inkHeight,x:minX,y:minY,w:maxX-minX+1,h:inkHeight}
}
// Only near-solid, long, thin black/grey rules are promoted to vector
// rectangles. Short strokes, handwriting, colored lines, and areas close to
// OCR boxes are intentionally retained in the residual scan.
function vectorRules(data,W,H,boxes){
  const rules=[],minThickness=Math.max(2,Math.round(Math.min(W,H)*.005));
  for(const vertical of [false,true]){
    const across=vertical?H:W,down=vertical?W:H,minLen=Math.max(55,Math.floor(across*(vertical?.12:.16)));
    const groups=[];let active=[];
    for(let q=0;q<down;q++){
      const next=[];
      let p=0;
      const ink=(p,q)=>{const i=(vertical?p*W+q:q*W+p)*4;return lum(data,i)<116&&chroma(data,i)<22};
      while(p<across){
        if(!ink(p,q)){p++;continue}
        const start=p++;while(p<across&&ink(p,q))p++;
        if(p-start<minLen)continue;
        const old=active.find(g=>Math.abs(g.start-start)<=1&&Math.abs(g.end-p)<=1);
        if(old){old.last=q;old.start=Math.max(old.start,start);old.end=Math.min(old.end,p);next.push(old)}
        else{const g={first:q,last:q,start,end:p};groups.push(g);next.push(g)}
      }
      active=next;
      if(groups.length>2000)break
    }
    for(const g of groups){
      const thick=g.last-g.first+1;
      if(thick>minThickness||g.end-g.start<minLen)continue;
      const b=vertical?{l:g.first,r:g.last+1,t:g.start,b:g.end}:{l:g.start,r:g.end,t:g.first,b:g.last+1};
      if(boxes.some(o=>overlap(b,o)))continue;
      const area=(b.r-b.l)*(b.b-b.t);let total=0,black=0;
      for(let y=b.t;y<b.b;y++)for(let x=b.l;x<b.r;x++){const i=(y*W+x)*4;total+=lum(data,i);if(lum(data,i)<116&&chroma(data,i)<22)black++}
      if(black<area*.98)continue;
      rules.push({x:b.l,y:b.t,w:b.r-b.l,h:b.b-b.t,gray:total/area/255});white(data,W,b)
    }
  }
  return rules
}
export function reconstructPixels(pixels,words,canEncode=()=>true){
  const {width:w,height:h,data}=pixels;
  let text=selectableWords(words);
  if(!isTextHeavy(words))return {text,rules:[],converted:0,reconstructed:false,empty:false};
  // This guard is checked before modifying any pixels. A photo/non-paper
  // page gets a searchable but otherwise visually unchanged export.
  if(!normalizeBackground(data,w,h))return {text,rules:[],converted:0,reconstructed:false,empty:false};
  const boxes=words.map(word=>box(word,1,w,h)),byWord=new Map(),claimed=[];
  for(let i=0;i<words.length;i++){
    const word=words[i];if(!canEncode(word.text))continue;
    const candidate=wordCandidate(data,w,h,word,boxes,i);
    if(!candidate||claimed.some(b=>overlap(b,candidate.b)))continue;
    claimed.push(candidate.b);
    white(data,w,candidate.b);byWord.set(word,candidate);
  }
  // Choose weight consistently for a line, not on the basis of a short
  // word's shape. Large uppercase titles retain a heavier font.
  const heights=words.filter(word=>word.confidence>=65).map(word=>word.h).sort((a,b)=>a-b);
  const typicalHeight=heights[Math.floor(heights.length/2)]||1,weights=new Map();
  for(const [word,c] of byWord){
    const line=weights.get(word.line)||[];line.push(c.strokeRatio);weights.set(word.line,line)
  }
  const lineBold=new Map([...weights].map(([line,ratios])=>[line,ratios.length>=3&&ratios.filter(r=>r>.20).length/ratios.length>=.75]));
  // Match by index; selectability keeps original OCR ordering. Replaced
  // words are visible text while everything else remains invisible OCR.
  text=words.filter(word=>word.confidence>=55&&/[\p{L}\p{N}]/u.test(word.text)).map(word=>{
    const c=byWord.get(word);return c?{...word,x:c.x,y:c.y,w:c.w,h:c.h,visible:true,font:lineBold.get(word.line)||(word.text===word.text.toUpperCase()&&word.h>typicalHeight*1.35)?'Helvetica-Bold':'Helvetica'}:{...word,visible:false};
  });
  const rules=vectorRules(data,w,h,boxes);
  let empty=true;
  for(let i=0;i<data.length;i+=4)if(data[i]!==255||data[i+1]!==255||data[i+2]!==255){empty=false;break}
  return {text,rules,converted:byWord.size,reconstructed:true,empty}
}
