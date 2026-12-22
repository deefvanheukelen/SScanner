import {CameraScanner,cameraErrorMessage} from './camera.js';
import {CropEditor,PageSwipeViewer} from './crop-editor.js';
import {fullQuad,validQuad,normalizePaper,FILTER_VERSION,GEOMETRY_VERSION,requiresRewarp,requiresRefilter} from './vision.js';
import {canvasBlob,imageFromBlob,detect,cropPreview,filter,rotate,drawScaled,PREVIEW_SIDE,SOURCE_SIDE,decodeSource} from './images.js';
import {readDocuments,readDocument,saveDocument,deleteStoredDocuments,documentSummary,protectStorage,storageReport,phoneFolderStatus,connectPhoneFolder} from './storage.js';
import {exportPdf,safeName,downloadBlob,QUALITY} from './pdf.js';
import {zipFiles} from './zip.js';
import {PageReorder} from './page-order.js';
import {installAppViewport} from './layout.js';
const $=id=>document.getElementById(id),screens=['documents','home','camera','crop','filter','export'],titles={documents:'Sumpel Scanner',home:'Document',camera:'Scannen',crop:'Pagina uitsnijden',filter:'Pagina verbeteren',export:'PDF exporteren'},filterNames={auto:'Automatisch verbeterd',color:'Origineel',gray:'Grijswaarden',bw:'Zwart-wit'};
const state={screen:'documents',documents:[],activeId:null,name:'',pages:[],exportReturn:'home',settings:{auto:false,filter:'auto',paper:'original'},editor:null,pdf:null,exportPages:[],exportDocuments:[],installEvent:null};
let thumbUrls=[],documentThumbUrls=[],renameDocumentId=null,toastTimer,working=false,confirmResolve=null,storageAvailable=true,storageLoading=true,cameraRequest=0,detectRequest=0;
let documentSelectionMode=false,pageSelectionMode=false;
const selectedDocuments=new Set(),selectedPages=new Set();
const APP_VERSION='0.1.32';
const syncAppViewport=installAppViewport();
const pageReorder=new PageReorder({list:$('pageList'),scroller:$('homeContent'),bottomBar:$('pageActions'),
  canStart:()=>!working&&state.screen==='home'&&!pageSelectionMode&&state.pages.length>1,
  onDrop:(from,to)=>movePageTo(from,to)});
const pendingDocuments=new Map(),storedDocuments=new Set();
const editor=new CropEditor($('cropStage'),$('cropRaster'),$('cropCanvas'),$('cropZoomValue'));
const previewCache=new Map(),previewJobs=new Map();
let preloadTimer=null;
const viewer=new PageSwipeViewer($('filterStage'),$('filterPreview'),$('filterZoomValue'),{
  track:$('filterTrack'),current:$('filterCurrent'),previous:$('filterPrevious'),next:$('filterNext'),
  canNavigate:direction=>{const e=state.editor;return !working&&state.screen==='filter'&&e?.index!==null&&e?.index!==undefined&&!e.dirty&&e.index+direction>=0&&e.index+direction<state.pages.length},
  onNavigate:async direction=>{
    const from=state.editor,index=from.index+direction;
    const e=await loadPageEditor(index);
    return ()=>{if(state.editor===from&&state.screen==='filter')mountPageEditor(e)};
  },
  onBlocked:()=>{if(state.editor?.dirty)message('Sla de wijzigingen eerst op of annuleer ze.')},
  onError:()=>message('Pagina kon niet worden geopend.')
});
function setCrop(image,points,focused=true){editor.set(image,points,focused,state.editor?.sourceBlob||null)}
function plural(n){return n===1?'1 pagina':n+" pagina's"}
function message(text){$('toast').textContent=text;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3500)}
function busy(text){$('busyText').textContent=text;$('busy').hidden=false;working=true}
function idle(){$('busy').hidden=true;working=false;applyPendingUpdate()}
async function task(label,fn){if(working)return;busy(label);try{await fn()}catch(e){console.error(e);message(e.message||'Er ging iets mis. Probeer opnieuw.')}finally{idle()}}
function show(name){
  if(name!=='home')pageReorder.cancel();
  if(state.screen==='camera'&&name!=='camera'){cameraRequest++;camera.stop()}
  state.screen=name;
  if(name==='crop'||name==='filter')document.body.classList.add('editor-active');else document.body.classList.remove('editor-active');
  if(name!=='documents')armBackHistory();
  for(const screen of screens)$(screen+'Screen').hidden=screen!==name;
  const main=name==='documents';
  $('screenTitle').textContent=titles[name];$('appVersion').hidden=!main;$('backButton').hidden=main;$('brandMark').hidden=!main;$('menuButton').hidden=!main&&name!=='home';
  syncAppViewport();window.scrollTo(0,0);if(main){renderDocuments();applyPendingUpdate()}if(name==='home')renderHome();if(name==='crop')editor.scheduleDraw();if(name==='filter')viewer.scheduleDraw()
}
function storageFailed(error){
  console.warn(error);storageAvailable=false;$('storageWarning').hidden=false;$('documentsStorageWarning').hidden=false;
}
function storageRestored(){
  storageAvailable=true;$('storageWarning').hidden=true;$('documentsStorageWarning').hidden=true
}
async function recoverStorage({retry=false}={}){
  // Read every local source automatically, and give temporary empty/error
  // responses another chance before displaying the document library.
  let recovered;
  try{recovered=await readDocuments()}catch(error){if(!retry)throw error}
  if(retry&&(!recovered||!recovered.length||storageReport().missing)){
    try{recovered=await readDocuments()}catch(error){if(!recovered)throw error}
  }
  storedDocuments.clear();for(const d of recovered)storedDocuments.add(d.id);
  state.documents=recovered;
  for(const snapshot of pendingDocuments.values())updateDocumentSummary(snapshot);
  for(const [id,snapshot] of [...pendingDocuments]){
    await saveDocument(snapshot);storedDocuments.add(id);
    if(pendingDocuments.get(id)===snapshot)pendingDocuments.delete(id)
  }
  if(!folderRequired()){
    const emptyIds=[];
    for(const summary of state.documents.filter(d=>d.pageCount===0)){
      const record=await readDocument(summary.id);
      if(!record||!Array.isArray(record.pages))continue;
      if(record.pages.length>0){updateDocumentSummary(record);continue}
      if((record.updatedAt||0)===(summary.updatedAt||0))emptyIds.push(summary.id)
    }
    if(emptyIds.length)await deleteDocumentRecords(emptyIds)
  }
  storageRestored();
  const report=storageReport();
  // Recovery is silent in the normal case: recovered documents are simply
  // shown in the overview without a recovery menu.
  $('recoveryNotice').hidden=!report.missing&&!report.cleanupPending;
  $('recoveryNotice').textContent=report.missing?'Niet alle eerder bewaarde documenten zijn toegankelijk. Sumpel probeert ze automatisch opnieuw te laden.':report.cleanupPending?'De lokale opslag wordt verder opgeschoond zodra deze beschikbaar is.':'';
}
// A missing database or an unfinished cleanup is retried in the foreground,
// without asking the user to restore anything or hunting through settings.
let storageRetryTimer=null,storageRetryDelay=5000;
function needsStorageRetry(){if(folderRequired())return false;const report=storageReport();return !storageAvailable||report.missing>0||report.cleanupPending}
function canRetryStorage(){return !storageLoading&&!working&&!document.hidden&&state.screen==='documents'&&!documentSelectionMode&&
  !$('settingsDialog').open&&!$('confirmDialog').open&&!$('renameDocumentDialog').open&&!reloading}
function scheduleStorageRetry(){
  clearTimeout(storageRetryTimer);
  if(!needsStorageRetry()){storageRetryDelay=5000;return}
  if(document.hidden)return;
  storageRetryTimer=setTimeout(()=>{
    if(document.hidden)return;
    if(!canRetryStorage()){scheduleStorageRetry();return}
    storageRetryDelay=Math.min(storageRetryDelay*3,120000);
    retryStorage()
  },storageRetryDelay);
}
function retryStorage(){
  return task('Documenten laden…',async()=>{
    try{await recoverStorage({retry:true})}
    catch(error){storageFailed(error)}
    if(state.screen==='documents')renderDocuments();else if(state.screen==='home')renderHome();
    scheduleStorageRetry()
  })
}
let triedStorageProtection=false;
async function requestStorageProtection(){
  if(triedStorageProtection||!navigator.storage)return;
  triedStorageProtection=true;
  await protectStorage()
}
function updateDocumentSummary(doc){
  const summary=documentSummary(doc);
  state.documents=[summary,...state.documents.filter(item=>item.id!==summary.id)];
}
function saveDocumentSnapshot(doc){
  // The pending snapshot is also available if writing fails, so a user can
  // still export the document from this session rather than losing it.
  const snapshot={...doc,pages:doc.pages.slice(),updatedAt:Math.max(Date.now(),(state.documents.find(d=>d.id===doc.id)?.updatedAt||0)+1)};
  updateDocumentSummary(snapshot);pendingDocuments.set(snapshot.id,snapshot);
  const wasUnavailable=!storageAvailable;
  return saveDocument(snapshot).then(async()=>{
    storedDocuments.add(snapshot.id);
    if(pendingDocuments.get(snapshot.id)===snapshot)pendingDocuments.delete(snapshot.id);
    if(wasUnavailable){try{await recoverStorage()}catch(error){storageFailed(error)}}
    applyPendingUpdate();return true
  }).catch(error=>{storageFailed(error);scheduleStorageRetry();message('Lokaal bewaren mislukt. Exporteer je document voordat je afsluit.');return false})
}
function persist(){
  if(!state.activeId)return Promise.resolve(false);
  // A draft is only a document after its first saved page, even if named.
  if(!state.pages.length)return Promise.resolve(true);
  return saveDocumentSnapshot({id:state.activeId,name:state.name,pages:state.pages})
}
function compatiblePages(pages){
  return (Array.isArray(pages)?pages:[]).filter(p=>p&&p.image instanceof Blob&&p.source instanceof Blob&&(p.base instanceof Blob||p.recipeVersion===1&&validQuad(p.points)))
}
function documentName(doc){return doc.name?.trim()||'Nieuw document'}
function releasePageThumbs(){pageReorder.cancel();thumbUrls.forEach(u=>URL.revokeObjectURL(u));thumbUrls=[];$('pageList').replaceChildren()}
function releaseDocumentThumbs(){documentThumbUrls.forEach(u=>URL.revokeObjectURL(u));documentThumbUrls=[];$('documentList').replaceChildren()}
function documentCount(n){return n===1?'1 document':n+' documenten'}
function syncSelection(kind){
  const docs=kind==='document',mode=docs?documentSelectionMode:pageSelectionMode,selected=docs?selectedDocuments:selectedPages,items=docs?state.documents:state.pages;
  const suffix=docs?'Documents':'Pages',count=docs?'documentCount':'pageCount';
  $(count).textContent=mode?selected.size+' geselecteerd':docs?(folderRequired()&&!items.length?'Niet verbonden':documentCount(items.length)):plural(items.length);
  $('select'+suffix).hidden=!items.length;
  $('select'+suffix).textContent=mode?'Klaar':'Selecteren';
  $('select'+suffix).setAttribute('aria-pressed',String(mode));
  $(kind+'SelectionTools').hidden=!mode;
  $(kind+'BulkActions').hidden=!mode;
  $(kind+'Actions').hidden=mode;
  $('selectAll'+suffix).hidden=!mode||selected.size>=items.length;
  $('deselectAll'+suffix).hidden=!mode||selected.size===0;
  $('delete'+suffix).disabled=!selected.size;
  if(docs)$('exportDocuments').disabled=!items.some(d=>selected.has(d.id)&&d.pageCount>0);
  else $('exportButton').hidden=mode||items.length<2;
  for(const card of $(kind+'List').children){
    if(!mode)continue;
    const checked=selected.has(card.selectionKey);
    if(checked)card.classList.add('is-selected');else card.classList.remove('is-selected');
    card.selectionButton.setAttribute('aria-pressed',String(checked));
    card.selectionButton.replaceChildren(...(checked?[icon('check')]:[]));
    const label=(checked?'Deselecteer ':'Selecteer ')+card.selectionLabel;
    card.selectionButton.setAttribute('aria-label',label);
    for(const target of card.selectionTargets){target.setAttribute('aria-label',label);target.setAttribute('aria-pressed',String(checked))}
  }
}
function selectMode(kind,enabled){
  if(working)return;
  if(enabled)armBackHistory();
  if(kind==='document'){documentSelectionMode=enabled;selectedDocuments.clear();renderDocuments()}
  else{pageSelectionMode=enabled;selectedPages.clear();renderHome()}
}
function toggleSelection(kind,key){
  if(working)return;
  const set=kind==='document'?selectedDocuments:selectedPages;
  if(set.has(key))set.delete(key);else set.add(key);syncSelection(kind)
}
function selectAll(kind){
  if(working)return;
  const docs=kind==='document',set=docs?selectedDocuments:selectedPages,items=docs?state.documents:state.pages;
  for(const item of items)set.add(docs?item.id:item);
  syncSelection(kind)
}
function deselectAll(kind){
  if(working)return;
  (kind==='document'?selectedDocuments:selectedPages).clear();syncSelection(kind)
}
function selectableCard(card,kind,key,label,thumb,open){
  card.classList.add('selectable-card');
  card.selectionKey=key;card.selectionLabel=label;card.selectionTargets=open?[thumb,open]:[thumb];
  const check=document.createElement('button');check.type='button';check.className='selection-check';
  const toggle=ev=>{ev?.stopPropagation?.();toggleSelection(kind,key)};
  card.selectionButton=check;check.addEventListener('click',toggle);
  thumb.addEventListener('click',toggle);if(open)open.addEventListener('click',toggle);
  card.addEventListener('click',toggle);card.append(check);
}
$('selectDocuments').onclick=()=>selectMode('document',!documentSelectionMode);
$('selectPages').onclick=()=>selectMode('page',!pageSelectionMode);
$('selectAllDocuments').onclick=()=>selectAll('document');
$('selectAllPages').onclick=()=>selectAll('page');
$('deselectAllDocuments').onclick=()=>deselectAll('document');
$('deselectAllPages').onclick=()=>deselectAll('page');
function folderRequired(){return phoneFolderStatus().needsImport}
function renderPhoneFolder(){
  const status=phoneFolderStatus(),needs=status.needsImport;
  $('phoneFolderSetup').hidden=storageLoading||!needs;
  $('phoneFolderTitle').textContent='Documenten eenmalig overnemen';
  $('phoneFolderText').textContent='Verbind je bestaande map nog één keer. Je scans worden lokaal in de app bewaard. Daarna hoef je de map niet meer te verbinden om je documenten te gebruiken.';
  if(status.error&&needs)$('phoneFolderText').textContent+=' '+status.error;
  $('connectPhoneFolder').hidden=!needs;
  $('connectPhoneFolder').textContent='Documenten overnemen';
  $('phoneFolderSettings').hidden=!status.supported;
  $('phoneFolderStatus').textContent='Je documenten worden lokaal bewaard. '+(status.ready?'Reservekopie: '+status.name:status.linked?'Reservekopie niet verbonden.':'Optionele reservekopie nog niet ingesteld.')+(status.error?' '+status.error:'');
  $('syncPhoneFolder').textContent=status.linked?'Reservekopie bijwerken':'Reservekopie koppelen';
  $('choosePhoneFolder').hidden=!status.linked;
  $('newDocument').disabled=storageLoading||needs;
}
function chooseFolder(choose=false){
  if(working||storageLoading)return;
  // The actual picker call starts in this click handler, before any await.
  return task('Documentmap verbinden…',async()=>{
    try{
      const connected=await connectPhoneFolder({choose});
      if(!connected)return;
      if($('settingsDialog').open)$('settingsDialog').close();
      await recoverStorage();
    }catch(error){message(error.message||'Documentmap niet bereikbaar.')}
    finally{renderDocuments();scheduleStorageRetry()}
  })
}
$('connectPhoneFolder').onclick=()=>chooseFolder();
$('syncPhoneFolder').onclick=()=>chooseFolder();
$('choosePhoneFolder').onclick=()=>chooseFolder(true);
function renderDocuments(){
  const list=$('documentList');releaseDocumentThumbs();
  renderPhoneFolder();$('documentCount').textContent=folderRequired()&&!state.documents.length?'Niet verbonden':documentCount(state.documents.length);
  $('documentsEmpty').hidden=state.documents.length>0||storageLoading||!storageAvailable||storageReport().missing>0||folderRequired();
  $('documentsLoading').hidden=!storageLoading;
  $('documentsStorageWarning').hidden=storageAvailable||folderRequired();
  [...state.documents].sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0)).forEach(doc=>{
    const card=document.createElement('article');card.className='document-card';
    const thumb=document.createElement('button');thumb.type='button';thumb.className='page-thumb-button';thumb.setAttribute('aria-label',documentName(doc)+' openen');
    if(doc.thumb instanceof Blob){
      const img=document.createElement('img');img.className='page-thumb';img.alt='';img.src=URL.createObjectURL(doc.thumb);documentThumbUrls.push(img.src);thumb.append(img)
    }else{
      const placeholder=document.createElement('span');placeholder.className='document-placeholder';placeholder.append(icon('document'));thumb.append(placeholder)
    }
    if(!documentSelectionMode)thumb.addEventListener('click',()=>openSavedDocument(doc.id));
    const details=document.createElement('div');details.className='page-info';
    const open=document.createElement('button');open.className='document-open';open.type='button';open.setAttribute('aria-label',documentName(doc)+' openen');
    const title=document.createElement('h3');title.textContent=documentName(doc);
    const sub=document.createElement('p');sub.textContent=plural(doc.pageCount);open.append(title,sub);if(!documentSelectionMode)open.addEventListener('click',()=>openSavedDocument(doc.id));
    const actions=document.createElement('div');actions.className='page-buttons';
    actions.append(pageButton(documentName(doc)+' hernoemen','edit',()=>renameSavedDocument(doc.id),folderRequired()),pageButton(documentName(doc)+' exporteren als PDF','pdf',()=>exportSavedDocument(doc.id),!doc.pageCount,'pdf-action'),pageButton(documentName(doc)+' verwijderen','trash',()=>removeSavedDocument(doc.id),folderRequired(),'delete'));
    details.append(open);if(!documentSelectionMode)details.append(actions);card.append(thumb,details);
    if(documentSelectionMode)selectableCard(card,'document',doc.id,documentName(doc),thumb,open);
    list.append(card)
  });syncSelection('document')
}
async function loadSavedDocument(id){
  const doc=pendingDocuments.get(id)||await readDocument(id);
  if(!doc)throw new Error('Document kon niet worden geopend.');
  return {...doc,pages:Array.isArray(doc.pages)?doc.pages:[]}
}
function openDocument(doc){
  const pages=compatiblePages(doc.pages);
  if(pages.length!==(doc.pages||[]).length)throw new Error('Dit document bevat onleesbare pagina’s. De originele gegevens zijn behouden.');
  documentSelectionMode=false;selectedDocuments.clear();pageSelectionMode=false;selectedPages.clear();
  clearEditor();previewCache.clear();previewJobs.clear();releaseDocumentThumbs();
  state.activeId=doc.id;state.name=doc.name||'';state.pages=pages;
  invalidatePdf();state.exportPages=[];state.exportDocuments=[];show('home')
}
function openSavedDocument(id){
  if(folderRequired()){message('Neem je bestaande documenten eerst eenmalig over.');return}
  requestStorageProtection();
  return task('Document openen…',async()=>openDocument(await loadSavedDocument(id)))
}
function newDocument(){
  if(working||folderRequired())return;
  requestStorageProtection();
  openDocument({id:crypto.randomUUID?.()||String(Date.now())+'-'+Math.random().toString(36).slice(2),name:'',pages:[]})
}
function returnToDocuments(){
  pageSelectionMode=false;selectedPages.clear();
  clearEditor();previewCache.clear();previewJobs.clear();releasePageThumbs();
  state.activeId=null;state.name='';state.pages=[];state.exportPages=[];state.exportDocuments=[];invalidatePdf();show('documents')
}
function renameSavedDocument(id){
  if(working||folderRequired())return;
  const doc=state.documents.find(d=>d.id===id);if(!doc)return;
  armBackHistory();renameDocumentId=id;$('renameDocumentName').value=documentName(doc);$('renameDocumentDialog').showModal();$('renameDocumentName').focus();$('renameDocumentName').select()
}
function closeRenameDocument(){$('renameDocumentDialog').close();renameDocumentId=null}
$('closeRenameDocument').onclick=$('cancelRenameDocument').onclick=closeRenameDocument;
$('renameDocumentDialog').addEventListener('cancel',()=>{renameDocumentId=null});
$('renameDocumentForm').addEventListener('submit',ev=>{
  ev.preventDefault();const id=renameDocumentId,name=$('renameDocumentName').value.trim().slice(0,120);
  if(!id||!name||working)return;
  closeRenameDocument();
  return task('Naam opslaan…',async()=>{
    const doc=await loadSavedDocument(id);
    const saved=await saveDocumentSnapshot({...doc,name});
    renderDocuments();message(saved?'Naam gewijzigd':'Naam gewijzigd · niet lokaal bewaard')
  })
});
// Use the same durable tombstones for whole-document deletion, the last
// page, and older empty records. Remove the UI only after the deletion is
// committed (or queued for reserve cleanup by the storage layer).
async function deleteDocumentRecords(ids){
  const outcome=await deleteStoredDocuments(ids),removed=new Set(ids);
  for(const id of removed){pendingDocuments.delete(id);storedDocuments.delete(id)}
  state.documents=state.documents.filter(d=>!removed.has(d.id));
  if(!outcome.complete){
    $('recoveryNotice').hidden=false;$('recoveryNotice').textContent='De lokale opslag wordt verder opgeschoond zodra deze beschikbaar is.';scheduleStorageRetry()
  }
  return outcome
}
async function removeSavedDocument(id){return removeDocuments([id])}
async function removeDocuments(ids){
  if(working||folderRequired())return;
  const docs=state.documents.filter(d=>ids.includes(d.id));if(!docs.length)return;
  const n=docs.length,one=n===1,description=one?'Wil je “'+documentName(docs[0])+'”, inclusief '+plural(docs[0].pageCount)+', verwijderen?':'Wil je '+n+' documenten en alle bijbehorende pagina’s verwijderen?';
  if(!await confirm(one?'Document verwijderen?':'Documenten verwijderen?',description))return;
  return task('Documenten verwijderen…',async()=>{
    let outcome;
    try{outcome=await deleteDocumentRecords(docs.map(d=>d.id))}
    catch(error){storageFailed(error);scheduleStorageRetry();throw new Error('Documenten konden niet worden verwijderd.')}
    documentSelectionMode=false;selectedDocuments.clear();renderDocuments();
    message(outcome.complete?(one?'Document verwijderd':n+' documenten verwijderd'):'Document uit het overzicht verwijderd · opslag wordt opgeschoond')
  })
}
$('deleteDocuments').onclick=()=>removeDocuments([...selectedDocuments]);
$('exportDocuments').onclick=()=>task('Documenten openen…',async()=>{
  const selected=[...state.documents].sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0)).filter(d=>selectedDocuments.has(d.id));
  const documents=[];
  for(const summary of selected){
    const doc=await loadSavedDocument(summary.id),pages=compatiblePages(doc.pages);
    if(pages.length)documents.push({name:documentName(doc),pages})
  }
  if(!documents.length)throw new Error('Geen leesbare pagina’s om te exporteren.');
  releaseDocumentThumbs();startExport(documents.flatMap(d=>d.pages),null,{name:documents.length===1?documents[0].name:'Documenten',returnTo:'documents',documents:documents.length>1?documents:[]});
  if(documents.length!==selected.length)message('Lege documenten worden niet geëxporteerd.')
});
function exportSavedDocument(id){
  return task('Document openen…',async()=>{
    const doc=await loadSavedDocument(id),pages=compatiblePages(doc.pages);if(!pages.length)throw new Error('Geen leesbare pagina’s om te exporteren.');
    releaseDocumentThumbs();startExport(pages,null,{name:doc.name,returnTo:'documents'})
  })
}
$('newDocument').onclick=newDocument;
function readSettings(){try{const s=JSON.parse(localStorage.getItem('sumpel-scan-settings')||'{}');state.settings={auto:s.auto===true,filter:filterNames[s.filter]?s.filter:'auto',paper:normalizePaper(s.paperAfterCrop??(s.paper&&s.paper!=='a4'?s.paper:'original'),'original')}}catch{}}
function saveSettings(){try{localStorage.setItem('sumpel-scan-settings',JSON.stringify({...state.settings,paperAfterCrop:state.settings.paper}))}catch{}}
function clearPreview(){clearTimeout(preloadTimer);viewer.clear();$('filterPageNumber').hidden=true}
function clearEditor(){detectRequest++;state.editor=null;clearPreview();editor.clear();$('cropStatus').hidden=true;$('detectAgain').disabled=false}
function icon(name){const s=document.createElementNS('http://www.w3.org/2000/svg','svg'),u=document.createElementNS('http://www.w3.org/2000/svg','use');u.setAttribute('href','#i-'+name);s.append(u);return s}
function pageButton(label,ico,fn,disabled=false,cls=''){const b=document.createElement('button');b.type='button';b.title=label;b.setAttribute('aria-label',label);b.disabled=disabled;b.className=cls;b.append(icon(ico));b.addEventListener('click',()=>{if(!working&&!disabled)return fn()});return b}
function pageName(p,i){return p.name?.trim()||'Pagina '+(i+1)}
function paperName(format){return normalizePaper(format)==='original'?'Origineel':normalizePaper(format).toUpperCase()}
function renderHome(){
  $('documentName').value=state.name;$('pageCount').textContent=plural(state.pages.length);$('exportButton').hidden=state.pages.length<2;$('exportButton').disabled=state.pages.length<2;$('emptyState').hidden=state.pages.length>0;
  releasePageThumbs();
  state.pages.forEach((p,i)=>{
    const card=document.createElement('article');card.className='page-card'+(state.pages.length>1&&!pageSelectionMode?' page-sortable':'');
    const thumb=document.createElement('button');thumb.type='button';thumb.className='page-thumb-button';thumb.setAttribute('aria-label',pageName(p,i)+' bewerken');thumb.title='Pagina bewerken';
    const img=document.createElement('img');img.className='page-thumb';img.alt=pageName(p,i);img.src=URL.createObjectURL(p.thumb||p.image);thumbUrls.push(img.src);thumb.append(img);if(!pageSelectionMode)thumb.addEventListener('click',()=>editPage(i));
    const info=document.createElement('div');info.className='page-info';const title=document.createElement('h3');title.className='page-name';title.textContent=pageName(p,i);const sub=document.createElement('p');sub.textContent=(filterNames[p.filter]||'Origineel')+' · '+paperName(p.format);
    const buttons=document.createElement('div');buttons.className='page-buttons';
    buttons.append(pageButton('Pagina '+(i+1)+' bewerken','edit',()=>editPage(i)),pageButton('Pagina '+(i+1)+' omhoog','up',()=>movePage(i,-1),i===0),pageButton('Pagina '+(i+1)+' omlaag','down',()=>movePage(i,1),i===state.pages.length-1),pageButton('Pagina '+(i+1)+' verwijderen','trash',()=>deletePage(i),false,'delete'),pageButton(pageName(p,i)+' exporteren als PDF','pdf',()=>startExport([p],i),false,'pdf-action'));
    info.append(title,sub);if(!pageSelectionMode)info.append(buttons);card.append(thumb,info);
    if(pageSelectionMode)selectableCard(card,'page',p,pageName(p,i),thumb);
    if(state.pages.length>1&&!pageSelectionMode){
      const grip=document.createElement('button');grip.type='button';grip.className='page-drag-handle';
      grip.title='Versleep om de volgorde te wijzigen';grip.setAttribute('aria-label',pageName(p,i)+' verslepen');
      grip.append(icon('grip'));grip.addEventListener('pointerdown',ev=>pageReorder.begin(ev,card,i));card.append(grip)
    }
    $('pageList').append(card)
  });syncSelection('page')
}
let pdfRevision=0,pdfJob=null,pdfAbort=null;
function invalidatePdf(){
  pdfRevision++;pdfAbort?.abort();state.pdf=null;$('pdfResult').hidden=true;$('downloadAgain').hidden=true;
  if(state.screen==='export'&&state.exportPages.length)queuePdfPreparation();
}
function movePage(i,d){return movePageTo(i,i+d)}
function movePageTo(from,to){
  if(working||pageSelectionMode||state.screen!=='home'||from===to||from<0||to<0||from>=state.pages.length||to>=state.pages.length)return;
  pageReorder.cancel();
  const [page]=state.pages.splice(from,1);state.pages.splice(to,0,page);
  invalidatePdf();const saved=persist();renderHome();return saved
}
function confirm(title,text,yes='Verwijderen'){armBackHistory();return new Promise(resolve=>{confirmResolve=resolve;$('confirmTitle').textContent=title;$('confirmMessage').textContent=text;$('confirmYes').textContent=yes;$('confirmDialog').showModal()})}
function closeConfirm(result){$('confirmDialog').close();const r=confirmResolve;confirmResolve=null;r?.(result)}
$('confirmNo').onclick=()=>closeConfirm(false);$('confirmYes').onclick=()=>closeConfirm(true);$('confirmDialog').addEventListener('cancel',e=>{e.preventDefault();closeConfirm(false)});
async function removePages(pages){
  if(working||state.screen!=='home')return;
  const chosen=new Set(pages),remaining=state.pages.filter(p=>!chosen.has(p)),n=state.pages.length-remaining.length;
  if(!n)return;
  const last=!remaining.length,id=state.activeId;
  const description='Wil je '+plural(n)+' uit dit document verwijderen?'+(last?' Het lege document wordt ook verwijderd.':'');
  if(!await confirm(n===1?'Pagina verwijderen?':'Pagina’s verwijderen?',description))return;
  return task('Pagina’s verwijderen…',async()=>{
    if(state.activeId!==id||state.screen!=='home')return;
    if(last){
      // Never save a zero-page snapshot or leave a stale backup that can
      // recreate the removed document. Keep the pages if deletion fails.
      let outcome;
      try{outcome=await deleteDocumentRecords([id])}
      catch(error){storageFailed(error);scheduleStorageRetry();throw new Error('Document kon niet worden verwijderd.')}
      returnToDocuments();
      message(outcome.complete?'Document verwijderd':'Document uit het overzicht verwijderd · opslag wordt opgeschoond');
      return
    }
    for(const p of chosen)previewCache.delete(p);
    state.pages=remaining;pageSelectionMode=false;selectedPages.clear();invalidatePdf();
    const saved=await persist();renderHome();message(saved?plural(n)+' verwijderd':'Pagina’s verwijderd · niet lokaal bewaard')
  })
}
async function deletePage(i){if(state.pages[i])return removePages([state.pages[i]])}
$('deletePages').onclick=()=>removePages([...selectedPages]);
const camera=new CameraScanner({video:$('video'),overlay:$('cameraOverlay'),status:s=>$('cameraStatus').textContent=s,onTorch:available=>{$('torchButton').hidden=!available;$('torchButton').setAttribute('aria-pressed','false')},onCaptureStart:(busy=true)=>{$('captureButton').disabled=busy},onCapture:(image,quad,sourceBlob)=>beginImage(image,quad,sourceBlob)});
function setAuto(value){state.settings.auto=value;saveSettings();camera.setAuto(value);$('manualMode').setAttribute('aria-pressed',String(!value));$('autoMode').setAttribute('aria-pressed',String(value));$('autoSetting').checked=value}
function openCamera(){
  clearEditor();show('camera');
  $('cameraPageNumber').textContent=String(state.pages.length+1);setAuto(state.settings.auto);return startCamera()
}
$('scanButton').onclick=()=>{if(!working)return openCamera()};
async function startCamera(){
  const req=++cameraRequest;$('cameraError').hidden=true;$('cameraFrame').hidden=false;$('captureButton').disabled=true;
  try{const ready=await camera.start();if(ready&&req===cameraRequest&&state.screen==='camera')$('captureButton').disabled=false}
  catch(e){if(req!==cameraRequest||state.screen!=='camera')return;camera.stop();$('cameraErrorText').textContent=cameraErrorMessage(e);$('cameraError').hidden=false;$('cameraFrame').hidden=true;$('cameraStatus').textContent='Camera niet beschikbaar'}
}
$('retryCamera').onclick=startCamera;$('manualMode').onclick=()=>setAuto(false);$('autoMode').onclick=()=>setAuto(true);$('captureButton').onclick=()=>camera.capture();
$('torchButton').onclick=async()=>{try{$('torchButton').setAttribute('aria-pressed',String(await camera.toggleTorch()))}catch{message('Zaklamp niet beschikbaar op dit toestel.')}};
new ResizeObserver(()=>camera.paint()).observe($('cameraStage'));
function chooseFile(native=false){const input=$(native?'captureInput':'fileInput');input.value='';input.click()}
for(const id of ['importButton','cameraImport','cameraGallery'])$(id).onclick=()=>chooseFile();$('nativeCamera').onclick=()=>chooseFile(true);
for(const id of ['fileInput','captureInput'])$(id).addEventListener('change',async e=>{const file=e.target.files?.[0];if(!file)return;camera.stop();await task('Foto openen…',async()=>{const {image,sourceBlob}=await decodeSource(file);await prepareImage(image,null,sourceBlob)});if(!state.editor&&state.screen==='camera')show('home')});
async function beginImage(image,quad,sourceBlob=null){
  // The photo and fresh live corners are already available. Show them
  // immediately instead of blocking on a duplicate detection or JPEG encode.
  prepareImage(image,quad,sourceBlob);
}
const insetQuad=()=>[{x:.05,y:.05},{x:.95,y:.05},{x:.95,y:.95},{x:.05,y:.95}];
function prepareImage(image,quad,sourceBlob=null){
  clearPreview();
  const points=quad||insetQuad(),origin=state.screen==='camera'?'camera':'home';
  state.editor={source:image,sourceBlob,points,previewBase:null,previewResult:null,filter:state.settings.filter,format:'original',turns:0,index:null,dirty:true,name:'',origin,cropReturn:origin};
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
    const r=await detect(e.source,{precise:true});
    // Never overwrite a manually adjusted corner, zoom or pan if a
    // background detection completes after the user starts editing.
    if(request!==detectRequest||state.editor!==e||state.screen!=='crop'||revision!==editor.revision)return;
    if(r.quad&&r.confidence>=.62)setCrop(e.source,r.quad,true);
    else message('Geen duidelijke paginaranden gevonden. Versleep de hoeken of zijden.');
  }catch(e){if(request===detectRequest&&state.screen==='crop')message('Randen herkennen niet gelukt. Versleep de hoeken of zijden.')}
  finally{if(request===detectRequest){status.hidden=true;$('detectAgain').disabled=false}}
}
// A saved page keeps its original source. Opening/browsing can reuse the
// existing screen image without recalculating it or decoding a full camera
// raster. Older pages are lazily rendered when first encountered.
function savedPreview(p){
  if(!p)return null;
  if(previewCache.has(p))return previewCache.get(p);
  if(p.format!==normalizePaper(p.format)||requiresRewarp(p)||requiresRefilter(p))return null;
  return p.preview instanceof Blob?p.preview:p.recipeVersion!==1?p.image:null;
}
function rememberPreview(p,blob){
  if(!blob||!state.pages.includes(p))return;
  previewCache.delete(p);previewCache.set(p,blob);
  while(previewCache.size>7)previewCache.delete(previewCache.keys().next().value);
}
function adjacentBlob(index){
  const p=state.pages[index];return p?(savedPreview(p)||p.thumb||p.image):null;
}
function syncSwipe(){
  const index=state.editor?.index,active=Number.isInteger(index);
  $('filterPageNumber').hidden=!active;
  if(active)$('filterPageNumber').textContent=(index+1)+' / '+state.pages.length;
  viewer.setNeighbors(active?adjacentBlob(index-1):null,active?adjacentBlob(index+1):null,active&&state.pages.length>1);
}
async function sourceForPreview(e){return e.source||imageFromBlob(e.sourceBlob,2200)}
async function ensureBase(e){
  if(e.previewBase)return e.previewBase;
  e.previewBase=e.storedBase?await imageFromBlob(e.storedBase,PREVIEW_SIDE,e.storedContent||null):await cropPreview(await sourceForPreview(e),e.points,e.format);
  return e.previewBase;
}
function pageEditor(p,index){
  const format=normalizePaper(p.format),fromSource=p.format!==format||requiresRewarp(p)||p.recipeVersion===1||!p.base;
  return {source:null,sourceBlob:p.source,points:p.points,previewBase:null,previewResult:null,screenBlob:null,storedBase:fromSource?null:p.base,storedContent:p.content||null,filter:p.filter,format,turns:p.turns||0,index,name:p.name||'',origin:'home',cropReturn:'filter',dirty:false};
}
async function renderPageImage(p){
  const e=pageEditor(p,null);return rotate(await filter(await ensureBase(e),e.filter),e.turns);
}
function prefetchPage(p){
  if(!p)return Promise.resolve(null);
  const known=savedPreview(p);if(known)return Promise.resolve(known);
  if(previewJobs.has(p))return previewJobs.get(p);
  const job=(async()=>{
    const blob=await canvasBlob(await renderPageImage(p),.92);rememberPreview(p,blob);return blob;
  })().finally(()=>{if(previewJobs.get(p)===job)previewJobs.delete(p)});
  previewJobs.set(p,job);return job;
}
function scheduleAdjacent(e){
  clearTimeout(preloadTimer);
  // Sequential, bounded prefetch: at most two neighboring previews; no
  // full-resolution masters or background work for all pages in a document.
  if(!Number.isInteger(e.index))return;
  preloadTimer=setTimeout(async()=>{
    for(const i of [e.index+1,e.index-1]){
      if(state.editor!==e||state.screen!=='filter'||e.dirty||working)break;
      try{await prefetchPage(state.pages[i]);if(state.editor===e&&state.screen==='filter'&&!viewer.animating&&viewer.drag!=='page')syncSwipe()}catch{}
    }
  },180);
}
async function loadPageEditor(index){
  const p=state.pages[index];if(!p)throw new Error('Pagina niet gevonden.');
  const e=pageEditor(p,index);
  // A stale/corrupt preview must never prevent access to the original.
  try{
    const blob=savedPreview(p)||await (previewJobs.get(p)||Promise.resolve(null));
    if(blob){e.previewResult=await imageFromBlob(blob,PREVIEW_SIDE);e.screenBlob=blob}
  }catch{previewCache.delete(p)}
  if(!e.previewResult)e.previewResult=rotate(await filter(await ensureBase(e),e.filter),e.turns);
  return e;
}
function usePreview(e,result,reset=false,blob=null){
  e.previewResult=result;e.screenBlob=blob;
  if(reset)viewer.set(result,fullQuad(),false,blob);else viewer.replaceImage(result,blob);
  // ImageViewer is already encoding the screen raster. Reuse its result
  // for future swipes/saves; never wait for another large encoding at Save.
  viewer.encoded?.then(encoded=>{
    if(encoded&&state.editor===e&&e.previewResult===result){
      e.screenBlob=encoded;
      if(!e.dirty&&Number.isInteger(e.index))rememberPreview(state.pages[e.index],encoded);
    }
  });
}
function mountPageEditor(e){
  state.editor=e;show('filter');syncPaper();syncFilters();
  usePreview(e,e.previewResult,true,e.screenBlob);syncSwipe();scheduleAdjacent(e);
}
async function editPage(index){await task('Pagina openen…',async()=>{
  clearEditor();mountPageEditor(await loadPageEditor(index));
})}
function syncPaper(){if(state.editor)$('filterPaper').value=state.editor.format}
$('filterPaper').onchange=()=>{
  const e=state.editor,format=normalizePaper($('filterPaper').value);
  if(!e||working||viewer.animating||format===e.format){syncPaper();return}
  task('Paginaformaat aanpassen…',async()=>{
    try{
      const base=await cropPreview(await sourceForPreview(e),e.points,format);
      e.format=format;e.previewBase=base;e.storedBase=null;e.dirty=true;
      await preview(true);
    }finally{syncPaper()}
  });
};
function syncFilters(){document.querySelectorAll('[data-filter]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.filter===state.editor.filter)))}
async function preview(reset=false){
  const e=state.editor;if(!e)return;
  const base=await ensureBase(e);e.previewResult=null;
  const result=rotate(await filter(base,e.filter),e.turns);
  if(state.editor===e&&state.screen==='filter'){usePreview(e,result,reset);syncSwipe()}
}
$('detectAgain').onclick=searchCorners;
$('fullImage').onclick=()=>setCrop(state.editor.source,fullQuad(),false);
$('confirmCrop').onclick=()=>task('Pagina rechtzetten…',async()=>{
  const e=state.editor;detectRequest++;$('cropStatus').hidden=true;$('detectAgain').disabled=false;
  const points=editor.get(),format=e.index!==null||e.previewResult?e.format:state.settings.paper;
  // The format preference is applied only after the user confirms the
  // free crop. Neither detection nor the corner editor uses it.
  // Prepare only the preview. Full-quality rectification is performed
  // from the original photo at the chosen resolution when exporting PDF.
  e.previewBase=await cropPreview(e.source,points,format);
  e.format=format;e.points=points;e.storedBase=null;e.dirty=true;
  editor.clear();show('filter');syncPaper();syncFilters();await preview(true)
});
$('editCrop').onclick=()=>{
  if(working||viewer.animating||!state.editor)return;
  return task('Foto openen…',async()=>{
    const e=state.editor;if(!e.source)e.source=await imageFromBlob(e.sourceBlob,SOURCE_SIDE);
    e.cropReturn='filter';show('crop');setCrop(e.source,e.points,true);
    $('cropStatus').hidden=true;$('detectAgain').disabled=false;
  });
};
$('filterChoices').addEventListener('click',ev=>{
  const b=ev.target.closest('button[data-filter]');if(!b||working||viewer.animating||!state.editor||b.dataset.filter===state.editor.filter)return;
  return task('Filter toepassen…',async()=>{state.editor.filter=b.dataset.filter;state.editor.dirty=true;syncFilters();await preview()});
});
$('rotatePreview').onclick=()=>{if(viewer.animating)return;return task('Pagina draaien…',async()=>{
  const e=state.editor;if(!e?.previewResult)return;
  e.turns=(e.turns+1)%4;e.dirty=true;
  usePreview(e,rotate(e.previewResult,1),true);syncSwipe();
})};
$('savePage').onclick=()=>{if(viewer.animating)return;return task('Pagina opslaan…',async()=>{
  const e=state.editor;
  if(e.index!==null&&!e.dirty)return;
  // Save the original photo plus a non-destructive recipe and a thumbnail
  // from the preview already on screen. Never rewarp/refilter at save time.
  if(!e.sourceBlob)e.sourceBlob=await e.sourceEncoding||await canvasBlob(e.source,.98);
  if(!e.previewResult)throw new Error('Het scanvoorbeeld is nog niet klaar.');
  const thumb=await canvasBlob(drawScaled(e.previewResult,260,'high'),.82);
  const p={id:e.index===null?(crypto.randomUUID?.()||String(Date.now())):state.pages[e.index].id,source:e.sourceBlob,points:e.points,image:thumb,thumb,preview:e.screenBlob||null,recipeVersion:1,filter:e.filter,filterVersion:FILTER_VERSION,geometryVersion:GEOMETRY_VERSION,format:e.format,name:e.name||'',turns:e.turns};
  const existing=Number.isInteger(e.index);
  if(!existing)state.pages.push(p);else{previewCache.delete(state.pages[e.index]);state.pages[e.index]=p}
  if(p.preview)rememberPreview(p,p.preview);
  invalidatePdf();
  const saved=await persist();
  if(existing){e.dirty=false;syncSwipe();scheduleAdjacent(e)}else{clearEditor();show('home')}
  message(saved?'Pagina opgeslagen':'Pagina opgeslagen in deze sessie · niet lokaal bewaard');
})};
async function cancelFilter(){
  if(working||viewer.animating||!state.editor)return;
  const e=state.editor;
  if(Number.isInteger(e.index)){
    if(!e.dirty)return;
    return task('Wijzigingen annuleren…',async()=>{mountPageEditor(await loadPageEditor(e.index))})
  }
  return abandon()
}
async function abandon(){if(working)return;if(state.editor&&(!state.editor.dirty||await confirm('Bewerking annuleren?','De wijzigingen aan deze pagina worden niet opgeslagen.','Annuleren bevestigen'))){clearEditor();show('home')}}
function cancelCrop(){
  if(working||!state.editor)return;
  const target=state.editor.cropReturn;
  if(target==='filter'){
    // Unconfirmed corner edits never changed state.editor.points. Keep the
    // existing improved raster, chosen format and filter exactly as they were.
    detectRequest++;editor.clear();$('cropStatus').hidden=true;$('detectAgain').disabled=false;show('filter');return;
  }
  if(target==='camera'){openCamera();return}
  clearEditor();show('home');
}
$('cancelCrop').onclick=cancelCrop;$('cancelFilter').onclick=cancelFilter;
// One same-document history entry represents the app's active navigation
// context. Do not keep a stale stack of transient camera/crop or swipe states.
// Re-arm when a system Back pops the entry and route through the same handlers
// as the visible arrow, including unsaved edits and open dialogs.
const BACK_MARKER='sumpelScannerBack';
function armBackHistory(){
  try{
    if(window.history?.pushState&&!window.history.state?.[BACK_MARKER])
      window.history.pushState({...(window.history.state||{}),[BACK_MARKER]:true},'')
  }catch(error){console.warn('Terugnavigatie niet beschikbaar',error)}
}
function hasBackTarget(){
  return state.screen!=='documents'||documentSelectionMode||working||
    ['confirmDialog','renameDocumentDialog','installDialog','settingsDialog'].some(id=>$(id).open)
}
function navigateBack(){
  if($('confirmDialog').open){closeConfirm(false);return}
  if($('renameDocumentDialog').open){closeRenameDocument();return}
  if($('installDialog').open){$('installDialog').close();return}
  if($('settingsDialog').open){$('settingsDialog').close();return}
  if(working)return;
  if(state.screen==='crop')return cancelCrop();
  if(state.screen==='filter'){
    const e=state.editor;
    if(e?.index===null&&e.source){
      // A new scan has a real previous crop screen; keep the original and the
      // confirmed corners available rather than discarding it.
      e.cropReturn=e.origin;show('crop');setCrop(e.source,e.points,true);return
    }
    return abandon()
  }
  if(state.screen==='home'&&pageSelectionMode)return selectMode('page',false);
  if(state.screen==='home'||(state.screen==='export'&&state.exportReturn==='documents'))return returnToDocuments();
  if(state.screen==='documents'){
    if(documentSelectionMode)selectMode('document',false);
    return
  }
  state.exportPages=[];state.exportDocuments=[];invalidatePdf();clearEditor();show('home')
}
$('backButton').onclick=navigateBack;
window.addEventListener('popstate',()=>{
  if(window.history?.state?.[BACK_MARKER])return;
  // At the installed app's root keep the user on Documents. In an ordinary
  // browser, once at root, further Back may leave the site normally.
  if(hasBackTarget()||installedMode()){
    armBackHistory();return navigateBack()
  }
});
// Register from the actual user gesture (before asynchronous document loading)
// so mobile browsers treat the history entry as user-initiated.
document.addEventListener('click',()=>{armBackHistory();requestStorageProtection()},true);
$('documentName').addEventListener('input',()=>{state.name=$('documentName').value;invalidatePdf();persist()});
function startExport(pages,index=null,{name=state.name,returnTo='home',documents=[]}={}){
  if(!pages.length)return;
  state.exportReturn=returnTo;state.exportPages=pages.slice();state.exportDocuments=documents;show('export');
  const docName=(name||'').trim(),single=index!==null,p=pages[0],label=single?pageName(p,index):(docName||'Nieuw document');
  const filename=single?(p.name?.trim()||(state.pages.length===1?docName:docName?docName+' - '+label:label)||label):(docName||'Scan');
  $('exportName').textContent=documents.length?documentCount(documents.length):label;$('exportPageCount').textContent=plural(pages.length);
  $('pdfName').value=filename.replace(/\.pdf$/i,'');const format=normalizePaper(p.format);$('exportPaper').value=format!=='original'&&pages.every(page=>normalizePaper(page.format)===format)?format:'scan';
  $('pdfType').value='standard';syncPdfType(false);
  $('exportGroupOptions').hidden=!documents.length;$('exportGrouping').value=documents.length?'separate':'combined';syncExportGrouping();
  $('sharePdf').hidden=typeof navigator.share!=='function';$('downloadPdf').style.gridColumn=$('sharePdf').hidden?'1/-1':'';
}
$('exportButton').onclick=()=>{if(!working)startExport(state.pages)};
for(const el of document.querySelectorAll('input[name=quality]'))el.addEventListener('change',invalidatePdf);
$('exportPaper').onchange=invalidatePdf;
function syncPdfType(refresh=true){
  const type=$('pdfType').value;
  $('pdfTypeHint').textContent=type==='searchable'?'Tekst wordt lokaal herkend en selecteerbaar; de scan blijft zichtbaar.':type==='rebuilt'?'Schoner papier, digitale tekst en lijnen waar herkenning betrouwbaar is. Controleer het resultaat; de originele scan blijft bewaard.':'De scan als PDF.';
  if(refresh)invalidatePdf()
}
$('pdfType').onchange=()=>syncPdfType();
$('pdfName').addEventListener('input',()=>{
  if(state.pdf){state.pdf.name=exportFilename(!!state.pdf.files);showPdfResult(state.pdf)}
});
function separateExport(){return state.exportDocuments.length>1&&$('exportGrouping').value==='separate'}
function syncExportGrouping(){
  const separate=separateExport();
  $('fileExtension').textContent=separate?'.zip':'.pdf';
  $('pdfNameLabel').textContent=separate?'Naam van ZIP-bestand':'Bestandsnaam';
  $('exportGroupHint').textContent=separate?'Download als ZIP of deel de PDF’s samen.':'Alle pagina’s worden samengevoegd in één PDF.';
  $('downloadPdf').replaceChildren(icon('download'));const label=document.createElement('span');label.textContent=separate?'ZIP downloaden':'Download';$('downloadPdf').append(label);
  invalidatePdf()
}
$('exportGrouping').onchange=syncExportGrouping;
function pdfOptions(){return {quality:document.querySelector('input[name=quality]:checked').value,paper:$('exportPaper').value,type:$('pdfType').value||'standard',name:safeName($('pdfName').value)}}
function exportFilename(separate){
  const name=safeName($('pdfName').value);
  return separate?name.replace(/\.pdf$/i,'').replace(/\.zip$/i,'')+'.zip':name;
}
function showPdfResult(pdf){
  $('pdfResult').hidden=false;
  $('pdfResultText').textContent=pdf.name+' · '+(pdf.blob.size<1024*1024?Math.max(1,Math.round(pdf.blob.size/1024))+' kB':(pdf.blob.size/1024/1024).toFixed(1)+' MB');
}
function pdfPreparing(text){
  $('pdfPreparation').hidden=false;$('pdfPreparation').textContent=text;$('pdfOcrNote').hidden=true;
  $('sharePdf').disabled=true;$('downloadPdf').disabled=true;$('retryPdf').hidden=true;
}
function queuePdfPreparation(){
  pdfPreparing('PDF voorbereiden…');
  if(pdfJob)return pdfJob;
  // Share must be invoked directly from the user's tap. Keep a ready file
  // instead of asynchronously generating it after the tap.
  pdfJob=Promise.resolve().then(async()=>{
    while(state.screen==='export'&&state.exportPages.length&&!state.pdf){
      const revision=pdfRevision,options=pdfOptions(),pages=state.exportPages.slice(),
        documents=state.exportDocuments.slice(),separate=separateExport();
      const current=()=>revision===pdfRevision&&state.screen==='export'&&state.exportPages.length>0;
      const controller=typeof AbortController==='function'?new AbortController():null;pdfAbort=controller;
      const resolutions=[];let blob,files=null,done=0,activePage=0;
      try{
        const makePdf=items=>exportPdf(items,options.quality,options.paper,i=>{
          activePage=done+i;
          if(current())$('pdfPreparation').textContent='PDF voorbereiden · '+activePage+' van '+pages.length;
        },info=>resolutions.push(info),current,{
          type:options.type,signal:controller?.signal,onOcrProgress:percent=>{
            if(current())$('pdfPreparation').textContent=activePage?'Tekst herkennen · '+activePage+' van '+pages.length+(percent===null?'':' · '+percent+'%'):'Tekstherkenning laden…'
          }
        });
        if(separate){
          files=[];const used=new Set();
          for(const doc of documents){
            if(!current())break;
            const base=safeName(doc.name).slice(0,-4);let filename=base+'.pdf',i=2;
            while(used.has(filename.toLowerCase()))filename=base+' ('+(i++)+').pdf';
            used.add(filename.toLowerCase());
            const file=await makePdf(doc.pages);
            if(!current())break;
            files.push({name:filename,blob:file});done+=doc.pages.length;
          }
          if(!current())continue;
          $('pdfPreparation').textContent='Bestanden voorbereiden…';blob=await zipFiles(files);
        }else blob=await makePdf(pages);
        if(!current())continue;
        const dpis=resolutions.map(p=>p.dpi),min=Math.min(...dpis),max=Math.max(...dpis);
        $('pdfResolution').textContent=resolutions.length===1
          ?resolutions[0].width+' × '+resolutions[0].height+' px · '+min+' dpi'
          :(min===max?min+' dpi':min+'–'+max+' dpi')+' · '+resolutions.length+' pagina’s';
        const limited=options.quality==='high'&&resolutions.some(p=>Math.max(p.width,p.height)<QUALITY.high.size*.95);
        $('pdfQualityNote').hidden=!limited;
        if(limited)$('pdfQualityNote').textContent=resolutions.some(p=>Math.max(p.width,p.height)<=QUALITY.normal.size)
          ?'De bron bevat niet meer pixels dan Normaal. Maak een nieuwe foto voor extra detail.'
          :'De bronresolutie beperkt het maximum. Maak een nieuwe foto voor extra detail.';
        if(options.type!=='standard'){
          const words=resolutions.reduce((n,p)=>n+(p.words||0),0),converted=resolutions.reduce((n,p)=>n+(p.converted||0),0),rules=resolutions.reduce((n,p)=>n+(p.vectorRules||0),0);
          const rebuiltPages=resolutions.filter(p=>p.rebuilt).length;
          $('pdfOcrNote').hidden=false;
          $('pdfOcrNote').textContent=options.type==='searchable'
            ?(words?words+' woorden herkend. Controleer belangrijke tekst.':'Geen betrouwbare tekst gevonden; originele scan behouden.')
            :!rebuiltPages?'Geen pagina met voldoende herkenbare tekst en lichte achtergrond. De scan blijft behouden.'
              :converted+' woorden digitaal · '+rules+' lijnen digitaal · '+(resolutions.length-rebuiltPages)+' pagina’s als scan behouden. Controleer het resultaat; cijfers en onzekere details blijven beeld.';
        }
        state.pdf={blob,name:exportFilename(separate),files};showPdfResult(state.pdf);
        $('pdfPreparation').hidden=true;$('sharePdf').disabled=false;$('downloadPdf').disabled=false;
      }catch(error){
        if(!current())continue;
        console.error(error);pdfPreparing(options.type==='standard'?'PDF kon niet worden voorbereid.':'Tekstherkenning mislukt. Probeer opnieuw of kies Standaard.');$('retryPdf').hidden=false;
        break;
      }
    }
  }).finally(()=>{pdfJob=null;pdfAbort=null});
  return pdfJob
}
$('retryPdf').onclick=()=>invalidatePdf();
$('downloadPdf').onclick=async()=>{
  if(working||state.screen!=='export')return;
  // Normally the disabled button is not clickable until the file is ready.
  if(!state.pdf&&pdfJob)await pdfJob;
  if(state.screen!=='export'||!state.pdf)return;
  downloadBlob(state.pdf.blob,state.pdf.name);$('downloadAgain').hidden=false;message('Bestand klaar om te bewaren')
};
$('downloadAgain').onclick=()=>{if(state.pdf)downloadBlob(state.pdf.blob,state.pdf.name)};
let sharingPdf=false;
$('sharePdf').onclick=async()=>{
  if(working||sharingPdf||!state.pdf||state.screen!=='export')return;
  const {blob,name,files}=state.pdf,file=new File([blob],name,{type:blob.type||'application/pdf'});
  sharingPdf=true;
  try{
    let shareFiles=files?files.map(f=>new File([f.blob],f.name,{type:'application/pdf'})):[file];
    if(!navigator.canShare?.({files:shareFiles}))shareFiles=[file];
    if(navigator.canShare?.({files:shareFiles}))await navigator.share({files:shareFiles,title:files?'Documenten':name});
    else{downloadBlob(blob,name);$('downloadAgain').hidden=false;message('Delen is niet beschikbaar. Het bestand is gedownload.')}
  }catch(e){if(e.name!=='AbortError')message('Delen mislukt. Gebruik Download.')}
  finally{sharingPdf=false}
};
$('menuButton').onclick=()=>{renderPhoneFolder();armBackHistory();requestStorageProtection();$('autoSetting').checked=state.settings.auto;$('defaultFilter').value=state.settings.filter;$('defaultPaper').value=state.settings.paper;$('settingsDialog').showModal()};
$('closeSettings').onclick=()=>$('settingsDialog').close();$('autoSetting').onchange=()=>setAuto($('autoSetting').checked);
$('defaultFilter').onchange=()=>{state.settings.filter=$('defaultFilter').value;saveSettings()};
$('defaultPaper').onchange=()=>{state.settings.paper=normalizePaper($('defaultPaper').value,'original');saveSettings()};
const displayModes=['fullscreen','standalone','minimal-ui'].map(mode=>matchMedia('(display-mode: '+mode+')'));
let installConfirmed=false;
function installedMode(){return installConfirmed||displayModes.some(m=>m.matches)||navigator.standalone===true}
function syncInstall(){const installed=installedMode();$('installHome').hidden=installed;$('installButton').hidden=installed}
function installHelp(){
  armBackHistory();  if($('settingsDialog').open)$('settingsDialog').close();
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
// Automatic update without reinstalling or clearing local site data.
let appRegistration=null,updatePending=false,previousController=!!navigator.serviceWorker?.controller,reloading=false;
function applyPendingUpdate(){
  if(!updatePending||reloading||document.hidden||storageLoading||working||pendingDocuments.size||state.screen!=='documents'||documentSelectionMode||$('settingsDialog').open||$('confirmDialog').open||$('renameDocumentDialog').open)return;
  reloading=true;location.reload()
}
function checkAppUpdate(){if(appRegistration)appRegistration.update().catch(()=>{})}
if(navigator.serviceWorker?.addEventListener)navigator.serviceWorker.addEventListener('controllerchange',()=>{
  if(previousController){updatePending=true;applyPendingUpdate()}
  previousController=!!navigator.serviceWorker.controller
});
document.addEventListener('visibilitychange',()=>{if(document.hidden)pageReorder.cancel();if(!document.hidden){checkAppUpdate();applyPendingUpdate()}if(canRetryStorage()&&!folderRequired()&&(phoneFolderStatus().ready||!state.documents.length||needsStorageRetry()))retryStorage();else if(!document.hidden&&needsStorageRetry())scheduleStorageRetry();if(document.hidden&&state.screen==='camera'){camera.stop();cameraRequest++;$('captureButton').disabled=true;$('cameraStatus').textContent='Camera gepauzeerd';$('cameraErrorText').textContent='De camera is gepauzeerd. Open hem opnieuw om verder te scannen.';$('cameraError').hidden=false;$('cameraFrame').hidden=true}});
window.addEventListener('pagehide',()=>{pageReorder.cancel();camera.stop()});
window.addEventListener('beforeunload',event=>{if(pendingDocuments.size){event.preventDefault();event.returnValue=''}});
async function init(){
  if(document.fullscreenElement&&document.exitFullscreen)document.exitFullscreen().catch(()=>{});
  readSettings();setAuto(state.settings.auto);$('newDocument').disabled=true;$('scanButton').disabled=true;$('importButton').disabled=true;
  try{
    await recoverStorage({retry:true})
  }catch(error){storageFailed(error)}
  storageLoading=false;
  scheduleStorageRetry();
  show('documents');$('scanButton').disabled=false;$('importButton').disabled=false;
  requestStorageProtection();syncInstall();$('menuButton').disabled=false;$('appVersion').textContent='v'+APP_VERSION;document.documentElement.dataset.appReady='true';$('startupWarning').hidden=true;
  if('serviceWorker'in navigator&&isSecureContext)navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(reg=>{appRegistration=reg;checkAppUpdate()}).catch(e=>console.warn('Offline cache niet beschikbaar:',e))
}
init().catch(error=>{console.error(error);window.sumpelStartupFailure?.()});
