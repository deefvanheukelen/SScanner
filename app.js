import {CameraScanner,cameraErrorMessage} from './camera.js';
import {CropEditor,ImageViewer} from './crop-editor.js';
import {fullQuad} from './vision.js';
import {canvasBlob,imageFromBlob,detect,crop,cropPreview,filter,rotate} from './images.js';
import {readDraft,saveDraft} from './storage.js';
import {exportPdf,safeName,downloadBlob} from './pdf.js';
const $=id=>document.getElementById(id),screens=['home','camera','crop','filter','export'],titles={home:'Sumpel Scanner',camera:'Pagina scannen',crop:'Pagina uitsnijden',filter:'Pagina verbeteren',export:'PDF exporteren'},filterNames={auto:'Automatisch verbeterd',color:'Origineel',gray:'Grijswaarden',bw:'Zwart-wit'};
const state={screen:'home',name:'',pages:[],settings:{auto:false,filter:'auto'},editor:null,pdf:null,installEvent:null};
let thumbUrls=[],toastTimer,working=false,confirmResolve=null,storageAvailable=true,cameraRequest=0,detectRequest=0;
const APP_VERSION='0.1.6';
const editor=new CropEditor($('cropStage'),$('cropRaster'),$('cropCanvas'));
const viewer=new ImageViewer($('filterStage'),$('filterPreview'));
function setCrop(image,points,focused=true){editor.set(image,points,focused)}
function plural(n){return n===1?'1 pagina':n+" pagina's"}
function message(text){$('toast').textContent=text;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3500)}
function busy(text){$('busyText').textContent=text;$('busy').hidden=false;working=true}
function idle(){$('busy').hidden=true;working=false}
async function task(label,fn){if(working)return;busy(label);try{await fn()}catch(e){console.error(e);message(e.message||'Er ging iets mis. Probeer opnieuw.')}finally{idle()}}
function show(name){
  if(state.screen==='camera'&&name!=='camera'){cameraRequest++;camera.stop()}
  state.screen=name;for(const screen of screens)$(screen+'Screen').hidden=screen!==name;
  $('screenTitle').textContent=titles[name];$('appVersion').hidden=name!=='home';$('backButton').hidden=name==='home';$('brandMark').hidden=name!=='home';$('menuButton').hidden=name!=='home';
  window.scrollTo(0,0);if(name==='home')renderHome();if(name==='crop')editor.scheduleDraw();if(name==='filter')viewer.scheduleDraw()
}
function persist(){if(!storageAvailable)return;saveDraft({name:state.name,pages:state.pages}).catch(e=>{console.warn(e);storageAvailable=false;$('storageWarning').hidden=false;message('Lokaal bewaren mislukt. Exporteer je document voordat je afsluit.')})}
function readSettings(){try{const s=JSON.parse(localStorage.getItem('sumpel-scan-settings')||'{}');state.settings={auto:s.auto===true,filter:filterNames[s.filter]?s.filter:'auto'}}catch{}}
function saveSettings(){try{localStorage.setItem('sumpel-scan-settings',JSON.stringify(state.settings))}catch{}}
function clearPreview(){viewer.clear()}
function clearEditor(){detectRequest++;state.editor=null;clearPreview();editor.clear();$('cropStatus').hidden=true;$('detectAgain').disabled=false}
function icon(name){const s=document.createElementNS('http://www.w3.org/2000/svg','svg'),u=document.createElementNS('http://www.w3.org/2000/svg','use');u.setAttribute('href','#i-'+name);s.append(u);return s}
function pageButton(label,ico,fn,disabled=false,cls=''){const b=document.createElement('button');b.type='button';b.title=label;b.setAttribute('aria-label',label);b.disabled=disabled;b.className=cls;b.append(icon(ico));b.addEventListener('click',fn);return b}
function renderHome(){
  $('documentName').value=state.name;$('pageCount').textContent=plural(state.pages.length);$('exportButton').disabled=!state.pages.length;$('emptyState').hidden=state.pages.length>0;
  thumbUrls.forEach(u=>URL.revokeObjectURL(u));thumbUrls=[];$('pageList').replaceChildren();
  state.pages.forEach((p,i)=>{
    const card=document.createElement('article');card.className='page-card';
    const img=document.createElement('img');img.className='page-thumb';img.alt='Pagina '+(i+1);img.src=URL.createObjectURL(p.thumb||p.image);thumbUrls.push(img.src);
    const info=document.createElement('div');info.className='page-info';const title=document.createElement('h3');title.textContent='Pagina '+(i+1);const sub=document.createElement('p');sub.textContent=filterNames[p.filter]||'Origineel';
    const buttons=document.createElement('div');buttons.className='page-buttons';
    buttons.append(pageButton('Pagina '+(i+1)+' bewerken','edit',()=>editPage(i)),pageButton('Pagina '+(i+1)+' omhoog','up',()=>movePage(i,-1),i===0),pageButton('Pagina '+(i+1)+' omlaag','down',()=>movePage(i,1),i===state.pages.length-1),pageButton('Pagina '+(i+1)+' verwijderen','trash',()=>deletePage(i),false,'delete'));
    info.append(title,sub,buttons);card.append(img,info);$('pageList').append(card)
  })
}
function invalidatePdf(){state.pdf=null;$('pdfResult').hidden=true}
function movePage(i,d){const j=i+d;if(j<0||j>=state.pages.length)return;[state.pages[i],state.pages[j]]=[state.pages[j],state.pages[i]];invalidatePdf();persist();renderHome()}
function confirm(title,text,yes='Verwijderen'){return new Promise(resolve=>{confirmResolve=resolve;$('confirmTitle').textContent=title;$('confirmMessage').textContent=text;$('confirmYes').textContent=yes;$('confirmDialog').showModal()})}
function closeConfirm(result){$('confirmDialog').close();const r=confirmResolve;confirmResolve=null;r?.(result)}
$('confirmNo').onclick=()=>closeConfirm(false);$('confirmYes').onclick=()=>closeConfirm(true);$('confirmDialog').addEventListener('cancel',e=>{e.preventDefault();closeConfirm(false)});
async function deletePage(i){if(await confirm('Pagina verwijderen?','Wil je pagina '+(i+1)+' uit dit document verwijderen?')){state.pages.splice(i,1);invalidatePdf();persist();renderHome()}}
const camera=new CameraScanner({video:$('video'),overlay:$('cameraOverlay'),status:s=>$('cameraStatus').textContent=s,onTorch:available=>{$('torchButton').hidden=!available;$('torchButton').setAttribute('aria-pressed','false')},onCapture:(image,quad)=>beginImage(image,quad)});
function setAuto(value){state.settings.auto=value;saveSettings();camera.setAuto(value);$('manualMode').setAttribute('aria-pressed',String(!value));$('autoMode').setAttribute('aria-pressed',String(value));$('autoSetting').checked=value}
function openCamera(){clearEditor();show('camera');$('cameraPageNumber').textContent=String(state.pages.length+1);setAuto(state.settings.auto);startCamera()}
async function startCamera(){
  const req=++cameraRequest;$('cameraError').hidden=true;$('cameraFrame').hidden=false;$('captureButton').disabled=true;
  try{const ready=await camera.start();if(ready&&req===cameraRequest&&state.screen==='camera')$('captureButton').disabled=false}
  catch(e){if(req!==cameraRequest||state.screen!=='camera')return;camera.stop();$('cameraErrorText').textContent=cameraErrorMessage(e);$('cameraError').hidden=false;$('cameraFrame').hidden=true;$('cameraStatus').textContent='Camera niet beschikbaar'}
}
$('scanButton').onclick=openCamera;$('retryCamera').onclick=startCamera;$('manualMode').onclick=()=>setAuto(false);$('autoMode').onclick=()=>setAuto(true);$('captureButton').onclick=()=>camera.capture();
$('torchButton').onclick=async()=>{try{$('torchButton').setAttribute('aria-pressed',String(await camera.toggleTorch()))}catch{message('Zaklamp niet beschikbaar op dit toestel.')}};
new ResizeObserver(()=>camera.paint()).observe($('cameraStage'));
function chooseFile(native=false){const input=$(native?'captureInput':'fileInput');input.value='';input.click()}
for(const id of ['importButton','cameraImport','cameraGallery'])$(id).onclick=()=>chooseFile();$('nativeCamera').onclick=()=>chooseFile(true);
for(const id of ['fileInput','captureInput'])$(id).addEventListener('change',async e=>{const file=e.target.files?.[0];if(!file)return;camera.stop();await task('Foto openen…',async()=>{const image=await imageFromBlob(file,3000);await prepareImage(image,null)});if(!state.editor&&state.screen==='camera')show('home')});
async function beginImage(image,quad){
  // The photo and fresh live corners are already available. Show them
  // immediately instead of blocking on a duplicate detection or JPEG encode.
  prepareImage(image,quad);
}
const insetQuad=()=>[{x:.05,y:.05},{x:.95,y:.05},{x:.95,y:.95},{x:.05,y:.95}];
function prepareImage(image,quad){
  const points=quad||insetQuad();
  state.editor={source:image,sourceBlob:null,points,base:null,baseBlob:null,previewBase:null,filter:state.settings.filter,turns:0,index:null,final:null};
  show('crop');setCrop(image,points,Boolean(quad));
  if(!quad)searchCorners();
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
    else message('Geen duidelijke paginaranden gevonden. Versleep de hoeken.');
  }catch(e){if(request===detectRequest&&state.screen==='crop')message('Randen herkennen niet gelukt. Versleep de hoeken.')}
  finally{if(request===detectRequest){status.hidden=true;$('detectAgain').disabled=false}}
}
async function editPage(index){await task('Pagina openen…',async()=>{
  const p=state.pages[index],source=await imageFromBlob(p.source),previewBase=await imageFromBlob(p.base,1280);
  state.editor={source,sourceBlob:p.source,points:p.points,base:null,baseBlob:p.base,previewBase,filter:p.filter,turns:p.turns,index,final:p.image};show('filter');viewer.set(state.editor.previewBase);syncFilters();await preview()
})}
function syncFilters(){document.querySelectorAll('[data-filter]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.filter===state.editor.filter)))}
async function preview(){
  const e=state.editor;if(!e?.previewBase)return;
  const result=rotate(await filter(e.previewBase,e.filter),e.turns);
  if(state.editor===e&&state.screen==='filter')viewer.replaceImage(result);
}
$('detectAgain').onclick=searchCorners;
$('fullImage').onclick=()=>setCrop(state.editor.source,fullQuad(),false);
$('confirmCrop').onclick=()=>task('Pagina rechtzetten…',async()=>{
  const e=state.editor;detectRequest++;$('cropStatus').hidden=true;$('detectAgain').disabled=false;
  const points=editor.get();
  // Prepare only the screen-size perspective preview. The full-resolution
  // rectification and JPEG files are produced later, when the user saves.
  e.previewBase=await cropPreview(e.source,points);
  e.points=points;e.base=null;e.baseBlob=null;e.final=null;
  editor.clear();show('filter');viewer.set(rotate(e.previewBase,e.turns));syncFilters();await preview()
});
$('editCrop').onclick=()=>{viewer.clear();show('crop');setCrop(state.editor.source,state.editor.points,true);$('cropStatus').hidden=true;$('detectAgain').disabled=false};
$('filterChoices').addEventListener('click',ev=>{const b=ev.target.closest('button[data-filter]');if(!b||working||!state.editor||b.dataset.filter===state.editor.filter)return;task('Filter toepassen…',async()=>{state.editor.filter=b.dataset.filter;state.editor.final=null;syncFilters();await preview()})});
$('rotatePreview').onclick=()=>task('Pagina draaien…',async()=>{state.editor.turns=(state.editor.turns+1)%4;state.editor.final=null;viewer.zoom=1;viewer.pan={x:0,y:0};await preview()});
$('savePage').onclick=()=>task('Pagina opslaan…',async()=>{
  const e=state.editor;
  if(!e.sourceBlob)e.sourceBlob=await canvasBlob(e.source,.96);
  if(!e.baseBlob){e.base=await crop(e.source,e.points);e.baseBlob=await canvasBlob(e.base,.96)}
  let image=e.final;
  if(!image){
    const base=e.base||await imageFromBlob(e.baseBlob,2600);
    image=await canvasBlob(rotate(await filter(base,e.filter),e.turns),.95);
  }
  const thumb=await canvasBlob(await imageFromBlob(image,260),.77);
  const p={id:e.index===null?(crypto.randomUUID?.()||String(Date.now())):state.pages[e.index].id,source:e.sourceBlob,points:e.points,base:e.baseBlob,image,thumb,filter:e.filter,turns:e.turns};
  if(e.index===null)state.pages.push(p);else state.pages[e.index]=p;
  invalidatePdf();persist();clearEditor();show('home');message('Pagina opgeslagen')
});
async function abandon(){if(working)return;if(state.editor&&await confirm('Bewerking annuleren?','De wijzigingen aan deze pagina worden niet opgeslagen.','Annuleren bevestigen')){clearEditor();show('home')}}
$('cancelCrop').onclick=abandon;$('cancelFilter').onclick=abandon;
$('backButton').onclick=()=>{if(working)return;if(state.screen==='crop'||state.screen==='filter')abandon();else show('home')};
$('documentName').addEventListener('input',()=>{state.name=$('documentName').value;invalidatePdf();persist()});
$('exportButton').onclick=()=>{if(!state.pages.length)return;show('export');$('exportName').textContent=state.name.trim()||'Nieuw document';$('exportPageCount').textContent=plural(state.pages.length);$('pdfName').value=state.name.trim()||'Scan';invalidatePdf();$('sharePdf').hidden=typeof navigator.share!=='function';if($('sharePdf').hidden)$('downloadPdf').style.gridColumn='1/-1';else $('downloadPdf').style.gridColumn=''};
for(const el of document.querySelectorAll('input[name=quality],input[name=paper],#pdfName'))el.addEventListener('input',invalidatePdf);
function pdfOptions(){return {quality:document.querySelector('input[name=quality]:checked').value,paper:document.querySelector('input[name=paper]:checked').value,name:safeName($('pdfName').value)}}
async function preparePdf(){
  const options=pdfOptions();if(state.pdf)return state.pdf;
  const blob=await exportPdf(state.pages,options.quality,options.paper,(i,n)=>{$('busyText').textContent='PDF maken · '+i+' van '+n});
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
$('menuButton').onclick=()=>{$('autoSetting').checked=state.settings.auto;$('defaultFilter').value=state.settings.filter;$('settingsDialog').showModal()};
$('closeSettings').onclick=()=>$('settingsDialog').close();$('autoSetting').onchange=()=>setAuto($('autoSetting').checked);
$('defaultFilter').onchange=()=>{state.settings.filter=$('defaultFilter').value;saveSettings()};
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
  try{const draft=await Promise.race([readDraft(),new Promise((_,reject)=>setTimeout(()=>reject(new Error("Lokale opslag reageert niet")),2500))]);if(draft){state.name=draft.name||'';state.pages=(draft.pages||[]).filter(p=>p.image instanceof Blob&&p.source instanceof Blob&&p.base instanceof Blob)}}catch(e){console.warn(e);storageAvailable=false;$('storageWarning').hidden=false}
  renderHome();$('scanButton').disabled=false;$('importButton').disabled=false;
  syncInstall();$('menuButton').disabled=false;$('appVersion').textContent='v'+APP_VERSION;document.documentElement.dataset.appReady='true';$('startupWarning').hidden=true;
  if('serviceWorker'in navigator&&isSecureContext)navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(reg=>reg.update().catch(()=>{})).catch(e=>console.warn('Offline cache niet beschikbaar:',e))
}
init().catch(error=>{console.error(error);window.sumpelStartupFailure?.()});
