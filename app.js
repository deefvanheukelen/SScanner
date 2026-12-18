import {CameraScanner,cameraErrorMessage} from './camera.js';
import {CropEditor,ImageViewer} from './crop-editor.js';
import {fullQuad,validQuad,normalizePaper,FILTER_VERSION,GEOMETRY_VERSION,requiresRewarp} from './vision.js';
import {canvasBlob,imageFromBlob,detect,cropPreview,filter,rotate,drawScaled,PREVIEW_SIDE,SOURCE_SIDE,decodeSource} from './images.js';
import {readDraft,saveDraft} from './storage.js';
import {exportPdf,safeName,downloadBlob,QUALITY} from './pdf.js';
const $=id=>document.getElementById(id),screens=['home','camera','crop','filter','export'],titles={home:'Sumpel Scanner',camera:'Scannen',crop:'Pagina uitsnijden',filter:'Pagina verbeteren',export:'PDF exporteren'},filterNames={auto:'Automatisch verbeterd',color:'Origineel',gray:'Grijswaarden',bw:'Zwart-wit'};
const state={screen:'home',name:'',pages:[],settings:{auto:false,filter:'auto',paper:'original'},scanMode:'single',editor:null,pdf:null,exportPages:[],installEvent:null};
let thumbUrls=[],toastTimer,working=false,confirmResolve=null,storageAvailable=true,cameraRequest=0,detectRequest=0;
const APP_VERSION='0.1.12';
let renameIndex=null;
const editor=new CropEditor($('cropStage'),$('cropRaster'),$('cropCanvas'),$('cropZoomValue'));
const viewer=new ImageViewer($('filterStage'),$('filterPreview'),null,$('filterZoomValue'));
function setCrop(image,points,focused=true){editor.set(image,points,focused,state.editor?.sourceBlob||null)}
function plural(n){return n===1?'1 pagina':n+" pagina's"}
function message(text){$('toast').textContent=text;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3500)}
function busy(text){$('busyText').textContent=text;$('busy').hidden=false;working=true}
function idle(){$('busy').hidden=true;working=false}
async function task(label,fn){if(working)return;busy(label);try{await fn()}catch(e){console.error(e);message(e.message||'Er ging iets mis. Probeer opnieuw.')}finally{idle()}}
function show(name){
  setScanMenu(false);
  if(state.screen==='camera'&&name!=='camera'){cameraRequest++;camera.stop()}
  state.screen=name;for(const screen of screens)$(screen+'Screen').hidden=screen!==name;
  $('screenTitle').textContent=titles[name];$('appVersion').hidden=name!=='home';$('backButton').hidden=name==='home';$('brandMark').hidden=name!=='home';$('menuButton').hidden=name!=='home';
  window.scrollTo(0,0);if(name==='home')renderHome();if(name==='crop')editor.scheduleDraw();if(name==='filter')viewer.scheduleDraw()
}
function persist(){if(!storageAvailable)return Promise.resolve(false);return saveDraft({name:state.name,pages:state.pages}).then(()=>true).catch(e=>{console.warn(e);storageAvailable=false;$('storageWarning').hidden=false;message('Lokaal bewaren mislukt. Exporteer je document voordat je afsluit.');return false})}
function readSettings(){try{const s=JSON.parse(localStorage.getItem('sumpel-scan-settings')||'{}');state.settings={auto:s.auto===true,filter:filterNames[s.filter]?s.filter:'auto',paper:normalizePaper(s.paperAfterCrop??(s.paper&&s.paper!=='a4'?s.paper:'original'),'original')}}catch{}}
function saveSettings(){try{localStorage.setItem('sumpel-scan-settings',JSON.stringify({...state.settings,paperAfterCrop:state.settings.paper}))}catch{}}
function clearPreview(){viewer.clear()}
function clearEditor(){detectRequest++;state.editor=null;clearPreview();editor.clear();$('cropStatus').hidden=true;$('detectAgain').disabled=false}
function icon(name){const s=document.createElementNS('http://www.w3.org/2000/svg','svg'),u=document.createElementNS('http://www.w3.org/2000/svg','use');u.setAttribute('href','#i-'+name);s.append(u);return s}
function pageButton(label,ico,fn,disabled=false,cls=''){const b=document.createElement('button');b.type='button';b.title=label;b.setAttribute('aria-label',label);b.disabled=disabled;b.className=cls;b.append(icon(ico));b.addEventListener('click',fn);return b}
function pageName(p,i){return p.name?.trim()||'Pagina '+(i+1)}
function paperName(format){return normalizePaper(format)==='original'?'Origineel':normalizePaper(format).toUpperCase()}
function renamePage(i){
  if(working||!state.pages[i])return;
  renameIndex=i;$('pageNameInput').value=pageName(state.pages[i],i);$('renameDialog').showModal();$('pageNameInput').focus();$('pageNameInput').select();
}
$('closeRename').onclick=()=>{$('renameDialog').close();renameIndex=null};
$('renameDialog').addEventListener('cancel',()=>{renameIndex=null});
$('renameForm').addEventListener('submit',ev=>{
  ev.preventDefault();if(renameIndex===null||!state.pages[renameIndex])return;
  state.pages[renameIndex].name=$('pageNameInput').value.trim().slice(0,120);
  $('renameDialog').close();renameIndex=null;invalidatePdf();persist();renderHome();
});
function renderHome(){
  $('documentName').value=state.name;$('pageCount').textContent=plural(state.pages.length);$('exportButton').hidden=state.pages.length<2;$('exportButton').disabled=state.pages.length<2;$('emptyState').hidden=state.pages.length>0;
  thumbUrls.forEach(u=>URL.revokeObjectURL(u));thumbUrls=[];$('pageList').replaceChildren();
  state.pages.forEach((p,i)=>{
    const card=document.createElement('article');card.className='page-card';
    const thumb=document.createElement('button');thumb.type='button';thumb.className='page-thumb-button';thumb.setAttribute('aria-label',pageName(p,i)+' bewerken');thumb.title='Pagina bewerken';
    const img=document.createElement('img');img.className='page-thumb';img.alt=pageName(p,i);img.src=URL.createObjectURL(p.thumb||p.image);thumbUrls.push(img.src);thumb.append(img);thumb.addEventListener('click',()=>editPage(i));
    const info=document.createElement('div');info.className='page-info';const title=document.createElement('h3');const name=document.createElement('button');name.type='button';name.className='page-name';name.textContent=pageName(p,i);name.title='Paginanaam wijzigen';name.setAttribute('aria-label','Naam wijzigen: '+pageName(p,i));name.append(icon('edit'));name.addEventListener('click',()=>renamePage(i));title.append(name);const sub=document.createElement('p');sub.textContent=(filterNames[p.filter]||'Origineel')+' · '+paperName(p.format);
    const buttons=document.createElement('div');buttons.className='page-buttons';
    buttons.append(pageButton('Pagina '+(i+1)+' bewerken','edit',()=>editPage(i)),pageButton('Pagina '+(i+1)+' omhoog','up',()=>movePage(i,-1),i===0),pageButton('Pagina '+(i+1)+' omlaag','down',()=>movePage(i,1),i===state.pages.length-1),pageButton('Pagina '+(i+1)+' verwijderen','trash',()=>deletePage(i),false,'delete'),pageButton(pageName(p,i)+' exporteren als PDF','pdf',()=>startExport([p],i),false,'pdf-action'));
    info.append(title,sub,buttons);card.append(thumb,info);$('pageList').append(card)
  })
}
function invalidatePdf(){state.pdf=null;$('pdfResult').hidden=true}
function movePage(i,d){const j=i+d;if(j<0||j>=state.pages.length)return;[state.pages[i],state.pages[j]]=[state.pages[j],state.pages[i]];invalidatePdf();persist();renderHome()}
function confirm(title,text,yes='Verwijderen'){return new Promise(resolve=>{confirmResolve=resolve;$('confirmTitle').textContent=title;$('confirmMessage').textContent=text;$('confirmYes').textContent=yes;$('confirmDialog').showModal()})}
function closeConfirm(result){$('confirmDialog').close();const r=confirmResolve;confirmResolve=null;r?.(result)}
$('confirmNo').onclick=()=>closeConfirm(false);$('confirmYes').onclick=()=>closeConfirm(true);$('confirmDialog').addEventListener('cancel',e=>{e.preventDefault();closeConfirm(false)});
async function deletePage(i){if(await confirm('Pagina verwijderen?','Wil je pagina '+(i+1)+' uit dit document verwijderen?')){state.pages.splice(i,1);invalidatePdf();persist();renderHome()}}
const camera=new CameraScanner({video:$('video'),overlay:$('cameraOverlay'),status:s=>$('cameraStatus').textContent=s,onTorch:available=>{$('torchButton').hidden=!available;$('torchButton').setAttribute('aria-pressed','false')},onCaptureStart:(busy=true)=>{$('captureButton').disabled=busy},onCapture:(image,quad,sourceBlob)=>beginImage(image,quad,sourceBlob)});
function setAuto(value){state.settings.auto=value;saveSettings();camera.setAuto(value);$('manualMode').setAttribute('aria-pressed',String(!value));$('autoMode').setAttribute('aria-pressed',String(value));$('autoSetting').checked=value}
function openCamera(mode='single'){
  state.scanMode=mode==='multiple'?'multiple':'single';clearEditor();show('camera');
  $('cameraPageNumber').textContent=String(state.pages.length+1);setAuto(state.settings.auto);return startCamera()
}
function setScanMenu(open){
  $('scanOptions').hidden=!open;$('scanButton').setAttribute('aria-expanded',String(open));
}
$('scanButton').onclick=()=>{if(!working)setScanMenu($('scanOptions').hidden)};
$('scanSingle').onclick=()=>openCamera('single');
$('scanMultiple').onclick=()=>openCamera('multiple');
document.addEventListener('click',ev=>{
  if(!$('scanOptions').hidden&&!$('scanAction').contains(ev.target))setScanMenu(false);
});
document.addEventListener('keydown',ev=>{
  if(ev.key==='Escape'&&!$('scanOptions').hidden){ev.preventDefault();setScanMenu(false);$('scanButton').focus()}
});
async function startCamera(){
  const req=++cameraRequest;$('cameraError').hidden=true;$('cameraFrame').hidden=false;$('captureButton').disabled=true;
  try{const ready=await camera.start();if(ready&&req===cameraRequest&&state.screen==='camera')$('captureButton').disabled=false}
  catch(e){if(req!==cameraRequest||state.screen!=='camera')return;camera.stop();$('cameraErrorText').textContent=cameraErrorMessage(e);$('cameraError').hidden=false;$('cameraFrame').hidden=true;$('cameraStatus').textContent='Camera niet beschikbaar'}
}
$('retryCamera').onclick=startCamera;$('manualMode').onclick=()=>setAuto(false);$('autoMode').onclick=()=>setAuto(true);$('captureButton').onclick=()=>camera.capture();
$('torchButton').onclick=async()=>{try{$('torchButton').setAttribute('aria-pressed',String(await camera.toggleTorch()))}catch{message('Zaklamp niet beschikbaar op dit toestel.')}};
new ResizeObserver(()=>camera.paint()).observe($('cameraStage'));
function chooseFile(native=false){setScanMenu(false);const input=$(native?'captureInput':'fileInput');input.value='';input.click()}
for(const id of ['importButton','cameraImport','cameraGallery'])$(id).onclick=()=>chooseFile();$('nativeCamera').onclick=()=>chooseFile(true);
for(const id of ['fileInput','captureInput'])$(id).addEventListener('change',async e=>{const file=e.target.files?.[0];if(!file)return;camera.stop();await task('Foto openen…',async()=>{const {image,sourceBlob}=await decodeSource(file);await prepareImage(image,null,sourceBlob)});if(!state.editor&&state.screen==='camera')show('home')});
async function beginImage(image,quad,sourceBlob=null){
  // The photo and fresh live corners are already available. Show them
  // immediately instead of blocking on a duplicate detection or JPEG encode.
  prepareImage(image,quad,sourceBlob);
}
const insetQuad=()=>[{x:.05,y:.05},{x:.95,y:.05},{x:.95,y:.95},{x:.05,y:.95}];
function prepareImage(image,quad,sourceBlob=null){
  const points=quad||insetQuad(),origin=state.screen==='camera'?'camera':'home';
  state.editor={source:image,sourceBlob,points,previewBase:null,previewResult:null,filter:state.settings.filter,format:'original',turns:0,index:null,name:'',origin,cropReturn:origin};
  show('crop');setCrop(image,points,Boolean(quad));
  const e=state.editor;e.sourceEncoding=editor.encoded;
  e.sourceEncoding?.then(blob=>{if(blob&&!e.sourceBlob)e.sourceBlob=blob});
  // Refine from the actual captured image, even if auto mode had a live candidate.
  searchCorners();
}
async function searchCorners(){
  const e=state.editor;if(!e||state.screen!=='crop')return;
  const request=++detectRequest,revision=editor.revision,status=$('cropStatus');
  $('detectAgain').disabled=true;status.textContent='Randen zoeken…';status.hidden=false;
  try{
    const r=await detect(e.source);
    // Never overwrite a manually adjusted corner, zoom or pan if a
    // background detection completes after the user starts editing.
    if(request!==detectRequest||state.editor!==e||state.screen!=='crop'||revision!==editor.revision)return;
    if(r.quad&&r.confidence>=.62)setCrop(e.source,r.quad,true);
    else message('Geen duidelijke paginaranden gevonden. Versleep de hoeken of zijden.');
  }catch(e){if(request===detectRequest&&state.screen==='crop')message('Randen herkennen niet gelukt. Versleep de hoeken of zijden.')}
  finally{if(request===detectRequest){status.hidden=true;$('detectAgain').disabled=false}}
}
async function editPage(index){setScanMenu(false);await task('Pagina openen…',async()=>{
  const p=state.pages[index],source=await imageFromBlob(p.source,SOURCE_SIDE),format=normalizePaper(p.format),legacy=p.format!==format||requiresRewarp(p)||p.recipeVersion===1||!p.base;
  const previewBase=legacy?await cropPreview(source,p.points,format):await imageFromBlob(p.base,PREVIEW_SIDE,p.content||null);
  state.editor={source,sourceBlob:p.source,points:p.points,previewBase,previewResult:null,filter:p.filter,format,turns:p.turns||0,index,name:p.name||'',origin:'home',cropReturn:'filter'};
  show('filter');syncPaper();syncFilters();await preview(true)
})}
function syncPaper(){if(state.editor)$('filterPaper').value=state.editor.format}
$('filterPaper').onchange=()=>{
  const e=state.editor,format=normalizePaper($('filterPaper').value);
  if(!e||working||format===e.format){syncPaper();return}
  task('Paginaformaat aanpassen…',async()=>{
    try{
      const base=await cropPreview(e.source,e.points,format);
      e.format=format;e.previewBase=base;
      await preview(true);
    }finally{syncPaper()}
  });
};
function syncFilters(){document.querySelectorAll('[data-filter]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.filter===state.editor.filter)))}
async function preview(reset=false){
  const e=state.editor;if(!e?.previewBase)return;
  e.previewResult=null;
  const result=rotate(await filter(e.previewBase,e.filter),e.turns);
  if(state.editor===e&&state.screen==='filter'){e.previewResult=result;if(reset)viewer.set(result);else viewer.replaceImage(result)}
}
$('detectAgain').onclick=searchCorners;
$('fullImage').onclick=()=>setCrop(state.editor.source,fullQuad(),false);
$('confirmCrop').onclick=()=>task('Pagina rechtzetten…',async()=>{
  const e=state.editor;detectRequest++;$('cropStatus').hidden=true;$('detectAgain').disabled=false;
  const points=editor.get(),format=e.previewBase?e.format:state.settings.paper;
  // The format preference is applied only after the user confirms the
  // free crop. Neither detection nor the corner editor uses it.
  // Prepare only the preview. Full-quality rectification is performed
  // from the original photo at the chosen resolution when exporting PDF.
  e.previewBase=await cropPreview(e.source,points,format);
  e.format=format;e.points=points;
  editor.clear();show('filter');syncPaper();syncFilters();await preview(true)
});
$('editCrop').onclick=()=>{
  if(working||!state.editor)return;
  state.editor.cropReturn='filter';show('crop');setCrop(state.editor.source,state.editor.points,true);
  $('cropStatus').hidden=true;$('detectAgain').disabled=false;
};
$('filterChoices').addEventListener('click',ev=>{const b=ev.target.closest('button[data-filter]');if(!b||working||!state.editor||b.dataset.filter===state.editor.filter)return;task('Filter toepassen…',async()=>{state.editor.filter=b.dataset.filter;syncFilters();await preview()})});
$('rotatePreview').onclick=()=>task('Pagina draaien…',async()=>{state.editor.turns=(state.editor.turns+1)%4;viewer.zoom=1;viewer.pan={x:0,y:0};viewer.hideZoom();await preview()});
$('savePage').onclick=()=>task('Pagina opslaan…',async()=>{
  const e=state.editor;
  // Save the original photo plus a non-destructive recipe and a thumbnail
  // from the preview already on screen. Never rewarp/refilter at save time.
  if(!e.sourceBlob)e.sourceBlob=await e.sourceEncoding||await canvasBlob(e.source,.98);
  if(!e.previewResult)throw new Error('Het scanvoorbeeld is nog niet klaar.');
  const thumb=await canvasBlob(drawScaled(e.previewResult,260,'high'),.82);
  const p={id:e.index===null?(crypto.randomUUID?.()||String(Date.now())):state.pages[e.index].id,source:e.sourceBlob,points:e.points,image:thumb,thumb,recipeVersion:1,filter:e.filter,filterVersion:FILTER_VERSION,geometryVersion:GEOMETRY_VERSION,format:e.format,name:e.name||'',turns:e.turns};
  if(e.index===null)state.pages.push(p);else state.pages[e.index]=p;
  const continueScanning=e.index===null&&e.origin==='camera'&&state.scanMode==='multiple';
  invalidatePdf();
  const saved=await persist();
  if(continueScanning)openCamera('multiple');else{clearEditor();show('home')}
  message(saved?'Pagina opgeslagen':'Pagina toegevoegd · niet lokaal bewaard');
});
async function abandon(){if(working)return;if(state.editor&&await confirm('Bewerking annuleren?','De wijzigingen aan deze pagina worden niet opgeslagen.','Annuleren bevestigen')){clearEditor();show('home')}}
function cancelCrop(){
  if(working||!state.editor)return;
  const target=state.editor.cropReturn;
  if(target==='filter'){
    // Unconfirmed corner edits never changed state.editor.points. Keep the
    // existing improved raster, chosen format and filter exactly as they were.
    detectRequest++;editor.clear();$('cropStatus').hidden=true;$('detectAgain').disabled=false;show('filter');return;
  }
  if(target==='camera'){openCamera(state.scanMode);return}
  clearEditor();show('home');
}
$('cancelCrop').onclick=cancelCrop;$('cancelFilter').onclick=abandon;
$('backButton').onclick=()=>{if(working)return;if(state.screen==='crop')cancelCrop();else if(state.screen==='filter')abandon();else show('home')};
$('documentName').addEventListener('input',()=>{state.name=$('documentName').value;invalidatePdf();persist()});
function startExport(pages,index=null){
  if(!pages.length||working)return;
  state.exportPages=pages.slice();show('export');
  const docName=state.name.trim(),single=index!==null,p=pages[0],label=single?pageName(p,index):(docName||'Nieuw document');
  const filename=single?(p.name?.trim()||(state.pages.length===1?docName:docName?docName+' - '+label:label)||label):(docName||'Scan');
  $('exportName').textContent=label;$('exportPageCount').textContent=plural(pages.length);
  $('pdfName').value=filename.replace(/\.pdf$/i,'');$('exportPaper').value='scan';invalidatePdf();
  $('sharePdf').hidden=typeof navigator.share!=='function';$('downloadPdf').style.gridColumn=$('sharePdf').hidden?'1/-1':'';
}
$('exportButton').onclick=()=>startExport(state.pages);
for(const el of document.querySelectorAll('input[name=quality],#exportPaper,#pdfName'))el.addEventListener('input',invalidatePdf);
function pdfOptions(){return {quality:document.querySelector('input[name=quality]:checked').value,paper:$('exportPaper').value,name:safeName($('pdfName').value)}}
async function preparePdf(){
  const options=pdfOptions();if(state.pdf)return state.pdf;
  const resolutions=[];
  const blob=await exportPdf(state.exportPages,options.quality,options.paper,(i,n)=>{$('busyText').textContent='PDF maken · '+i+' van '+n},info=>resolutions.push(info));
  const dpis=resolutions.map(p=>p.dpi),min=Math.min(...dpis),max=Math.max(...dpis);
  $('pdfResolution').textContent=resolutions.length===1
    ?resolutions[0].width+' × '+resolutions[0].height+' px · '+min+' dpi'
    :(min===max?min+' dpi':min+'–'+max+' dpi')+' · '+resolutions.length+' pagina’s';
  const limited=options.quality==='high'&&resolutions.some(p=>Math.max(p.width,p.height)<QUALITY.high.size*.95);
  $('pdfQualityNote').hidden=!limited;
  if(limited)$('pdfQualityNote').textContent=resolutions.some(p=>Math.max(p.width,p.height)<=QUALITY.normal.size)
    ?'De bron bevat niet meer pixels dan Normaal. Maak een nieuwe foto voor extra detail.'
    :'De bronresolutie beperkt het maximum. Maak een nieuwe foto voor extra detail.';
  state.pdf={blob,name:options.name};$('pdfResult').hidden=false;$('pdfResultText').textContent=options.name+' · '+(blob.size<1024*1024?Math.max(1,Math.round(blob.size/1024))+' kB':(blob.size/1024/1024).toFixed(1)+' MB');return state.pdf
}
$('downloadPdf').onclick=()=>task('PDF maken…',async()=>{const pdf=await preparePdf();downloadBlob(pdf.blob,pdf.name);message('PDF klaar om te bewaren')});
$('downloadAgain').onclick=()=>{if(state.pdf)downloadBlob(state.pdf.blob,state.pdf.name)};
$('sharePdf').onclick=async()=>{
  if(working)return;
  // A file must already exist to call Web Share synchronously in a real
  // user gesture. First press prepares the file; second press opens sharing.
  if(!state.pdf){await task('PDF maken…',preparePdf);if(state.pdf)message('PDF is klaar. Tik opnieuw op Delen.');return}
  const {blob,name}=state.pdf,file=new File([blob],name,{type:'application/pdf'});
  try{if(navigator.canShare?.({files:[file]})){await navigator.share({files:[file],title:name})}else{downloadBlob(blob,name);message('Delen is niet beschikbaar. De PDF is gedownload.')}}catch(e){if(e.name!=='AbortError')message('Delen mislukt. Gebruik Download.')}
};
$('menuButton').onclick=()=>{setScanMenu(false);$('autoSetting').checked=state.settings.auto;$('defaultFilter').value=state.settings.filter;$('defaultPaper').value=state.settings.paper;$('settingsDialog').showModal()};
$('closeSettings').onclick=()=>$('settingsDialog').close();$('autoSetting').onchange=()=>setAuto($('autoSetting').checked);
$('defaultFilter').onchange=()=>{state.settings.filter=$('defaultFilter').value;saveSettings()};
$('defaultPaper').onchange=()=>{state.settings.paper=normalizePaper($('defaultPaper').value,'original');saveSettings()};
$('clearDocument').onclick=async()=>{$('settingsDialog').close();if(state.pages.length&&!(await confirm('Nieuw document starten?','Je huidige scans worden verwijderd. Exporteer eerst je PDF als je die wilt behouden.','Nieuw document')))return;state.pages=[];state.name='';invalidatePdf();persist();renderHome();message('Nieuw document gestart')};
const displayModes=['fullscreen','standalone','minimal-ui'].map(mode=>matchMedia('(display-mode: '+mode+')'));
let installConfirmed=false;
function installedMode(){return installConfirmed||displayModes.some(m=>m.matches)||navigator.standalone===true}
function syncInstall(){const installed=installedMode();$('installHome').hidden=installed;$('installButton').hidden=installed}
function installHelp(){
  if($('settingsDialog').open)$('settingsDialog').close();
  if(!$('installDialog').open)$('installDialog').showModal();
}
async function requestInstall(){
  if(installedMode())return;
  if($('settingsDialog').open)$('settingsDialog').close();
  const event=state.installEvent;
  if(!event){installHelp();return}
  state.installEvent=null;
  try{
    await event.prompt();
    // The appinstalled event, not acceptance of the prompt alone, confirms installation.
    await event.userChoice;syncInstall();
  }catch{installHelp()}
}
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();state.installEvent=e;syncInstall()});
$('installHome').onclick=requestInstall;$('installButton').onclick=requestInstall;
$('closeInstall').onclick=$('dismissInstall').onclick=()=>$('installDialog').close();
window.addEventListener('appinstalled',()=>{installConfirmed=true;state.installEvent=null;syncInstall();if($('installDialog').open)$('installDialog').close()});
for(const mode of displayModes)mode.addEventListener?.('change',syncInstall);
document.addEventListener('visibilitychange',()=>{if(document.hidden&&state.screen==='camera'){camera.stop();cameraRequest++;$('captureButton').disabled=true;$('cameraStatus').textContent='Camera gepauzeerd';$('cameraErrorText').textContent='De camera is gepauzeerd. Open hem opnieuw om verder te scannen.';$('cameraError').hidden=false;$('cameraFrame').hidden=true}});
window.addEventListener('pagehide',()=>camera.stop());
async function init(){
  readSettings();setAuto(state.settings.auto);$('scanButton').disabled=true;$('importButton').disabled=true;
  try{const draft=await Promise.race([readDraft(),new Promise((_,reject)=>setTimeout(()=>reject(new Error("Lokale opslag reageert niet")),2500))]);if(draft){state.name=draft.name||'';state.pages=(draft.pages||[]).filter(p=>p.image instanceof Blob&&p.source instanceof Blob&&(p.base instanceof Blob||p.recipeVersion===1&&validQuad(p.points)))}}catch(e){console.warn(e);storageAvailable=false;$('storageWarning').hidden=false}
  renderHome();setScanMenu(false);$('scanButton').disabled=false;$('importButton').disabled=false;
  syncInstall();$('menuButton').disabled=false;$('appVersion').textContent='v'+APP_VERSION;document.documentElement.dataset.appReady='true';$('startupWarning').hidden=true;
  if('serviceWorker'in navigator&&isSecureContext)navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(reg=>reg.update().catch(()=>{})).catch(e=>console.warn('Offline cache niet beschikbaar:',e))
}
init().catch(error=>{console.error(error);window.sumpelStartupFailure?.()});
