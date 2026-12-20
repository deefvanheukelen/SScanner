// Browser-local OCR. Assets are shipped with the app, not loaded from a CDN.
// TSV is intentionally used to keep the result small and independent of the
// internal block object format of the OCR engine.
export function parseOcrWords(tsv,width,height){
  const words=[];
  for(const row of String(tsv||'').split(/\r?\n/)){
    const c=row.split('\t');if(c.length<12||c[0]!=='5')continue;
    const [x,y,w,h,confidence]=c.slice(6,11).map(Number),text=c.slice(11).join(' ').trim().normalize('NFC');
    if(!text||text.length>180||![x,y,w,h,confidence].every(Number.isFinite)||w<1||h<1||confidence<0||x<0||y<0||x+w>width+1||y+h>height+1)continue;
    words.push({text,x,y,w:Math.min(w,width-x),h:Math.min(h,height-y),confidence,line:c.slice(1,5).join(':')});
    if(words.length>=20000)break;
  }
  return words
}
let enginePromise=null;
function loadEngine(){
  if(globalThis.Tesseract?.createWorker)return Promise.resolve(globalThis.Tesseract);
  if(!enginePromise)enginePromise=new Promise((resolve,reject)=>{
    const script=document.createElement('script');script.src=new URL('ocr/tesseract.min.js',document.baseURI).href;
    const fail=()=>{clearTimeout(timer);script.remove();reject(new Error('Tekstherkenning kon niet worden geladen. Controleer of de OCR-bestanden op GitHub staan.'))};
    const timer=setTimeout(fail,25000);
    script.onload=()=>{clearTimeout(timer);globalThis.Tesseract?.createWorker?resolve(globalThis.Tesseract):fail()};
    script.onerror=fail;document.head.append(script);
  }).catch(error=>{enginePromise=null;throw error});
  return enginePromise
}
function bounded(promise,ms,message){
  let timer;return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(message)),ms)})]).finally(()=>clearTimeout(timer))
}
export async function makeOcrSession(onStatus=()=>{},signal){
  let worker,closed=false,rejectFailure;
  const failure=new Promise((_,reject)=>{rejectFailure=reject});
  failure.catch(()=>{});
  const abort=()=>rejectFailure(new Error('Tekstherkenning is gestopt.'));
  const detach=()=>signal?.removeEventListener('abort',abort);
  signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
  try{
    const engine=await Promise.race([loadEngine(),failure]),base=new URL('ocr/',document.baseURI).href;
    const initializing=engine.createWorker('eng',1,{
      workerPath:base+'worker.min.js',workerBlobURL:false,corePath:base+'tesseract-core-lstm.js',langPath:base.slice(0,-1),
      gzip:true,cacheMethod:'none',logger:m=>{if(!closed)onStatus(m.status==='recognizing text'?Math.round(m.progress*100):null)},
      errorHandler:e=>rejectFailure(new Error(String(e?.message||e)))
    },{load_system_dawg:'0',load_freq_dawg:'0',load_punc_dawg:'0',load_number_dawg:'0'});
    initializing.then(w=>{if(closed)w.terminate().catch(()=>{})},()=>{});
    worker=await bounded(Promise.race([initializing,failure]),60000,'Tekstherkenning kon niet opstarten.');
  }catch(e){closed=true;detach();throw e}
  return {
    async recognize(canvas){
      if(closed||signal?.aborted)throw new Error('Tekstherkenning is gestopt.');
      const result=await bounded(Promise.race([worker.recognize(canvas,{tessedit_pageseg_mode:'3'}, {text:true,tsv:true}),failure]),120000,'Tekstherkenning duurde te lang.');
      return parseOcrWords(result.data.tsv,canvas.width,canvas.height)
    },
    async close(){if(closed)return;closed=true;detach();try{await worker.terminate()}catch{}}
  }
}
