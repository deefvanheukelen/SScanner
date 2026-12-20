// Increment only the app-shell cache on each published update. The stable
// IndexedDB document database and manifest identity must remain untouched.
const CACHE='sumpel-scan-v0.1.28',FILES=['./','./index.html','./manifest.webmanifest?v=0.1.28','./icons/icon-192.png?v=0.1.28','./icons/icon-512.png?v=0.1.28','./icons/icoon_transp.webp?v=0.1.28'];
// Local OCR engine assets are versioned independently so a normal update
// does not repeatedly download the large language and WASM files.
const OCR_CACHE='sumpel-scanner-ocr-engine-v1',OCR_FILES=['./ocr/tesseract.min.js','./ocr/worker.min.js','./ocr/tesseract-core-lstm.js','./ocr/tesseract-core-lstm.wasm','./ocr/eng.traineddata.gz'];
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const shell=await caches.open(CACHE);
  await shell.addAll(FILES.map(url=>new Request(url,{cache:'reload'})));
  // A missing OCR asset must not break installation of the regular scanner.
  try{
    const engine=await caches.open(OCR_CACHE),missing=[];
    for(const url of OCR_FILES)if(!await engine.match(url))missing.push(url);
    if(missing.length)await engine.addAll(missing);
  }catch{}
  await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>/^sumpel-scan-v\d+\.\d+\.\d+$/.test(k)&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
  const req=event.request,url=new URL(req.url);
  if(req.method!=='GET'||url.origin!==self.location.origin||!url.href.startsWith(self.registration.scope))return;
  const ocr=OCR_FILES.some(file=>new URL(file,self.registration.scope).href===url.href);
  event.respondWith((async()=>{
    if(ocr){
      const cache=await caches.open(OCR_CACHE),saved=await cache.match(req);
      if(saved)return saved;
      const response=await fetch(req);
      if(response.ok)try{await cache.put(req,response.clone())}catch{}
      return response
    }
    const c=await caches.open(CACHE);
    if(req.mode==='navigate'){
      try{const response=await fetch(req,{cache:'no-store'});if(response.ok)await c.put(req,response.clone());return response}
      catch{return (await c.match(req))||(await c.match('./index.html'))||Response.error()}
    }
    return (await c.match(req))||fetch(req)
  })())
});
