import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const root=new URL('../',import.meta.url);
const read=name=>readFile(new URL(name,root),'utf8');
test('PWA manifest requests standalone without browser title bar or immersive fullscreen, scoped to the GitHub project and caches the application shell',async()=>{
  const manifest=JSON.parse(await read('manifest.webmanifest'));
  const html=await read('index.html'),sw=await read('sw.js'),app=await read('js/app.js');
  const pkg=JSON.parse(await read('package.json'));
  assert.equal(manifest.display,'standalone');
  assert.ok(!manifest.display_override.includes('fullscreen'));
  assert.match(html,/viewport-fit=auto/);
  assert.ok(manifest.display_override.includes('standalone'));
  assert.equal(manifest.id,'./');assert.equal(manifest.start_url,'./index.html');assert.equal(manifest.scope,'./');
  for(const size of [192,512]){
    const icon=manifest.icons.find(icon=>icon.sizes===size+'x'+size);
    assert.ok(icon);
    const png=await readFile(new URL(icon.src,root));
    assert.equal(png.readUInt32BE(16),size);assert.equal(png.readUInt32BE(20),size);
    assert.ok(sw.includes(icon.src));
  }
  assert.ok(sw.includes('icons/icoon_transp.webp?v='+pkg.version));
  assert.ok(html.includes('src="icons/icoon_transp.webp?v='+pkg.version+'"'));
  assert.match(html,/<div class="brand-mark" id="brandMark"><img src="icons\/icoon_transp\.webp\?v=[^"]+"/);
  assert.match(html,/<img src="icons\/icoon_transp\.webp\?v=[^"]+" alt="" width="36" height="36">/);
  assert.match(html,/\.brand-mark\{width:42px;height:42px;flex:0 0 42px;display:flex;align-items:center;justify-content:center;background:transparent\}/);
  assert.match(html,/\.brand-mark img\{display:block;width:36px;height:36px;flex:0 0 36px;object-fit:contain\}/);
  const brand=await readFile(new URL('icons/icoon_transp.webp',root));
  assert.equal(brand.toString('ascii',0,4),'RIFF');assert.equal(brand.toString('ascii',8,12),'WEBP');
  assert.equal(brand.toString('ascii',12,16),'VP8X');assert.ok(brand[20]&0x10,'header icon keeps its alpha channel');
  assert.match(html,/<symbol id="i-menu" viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h16"\/><\/symbol>/);
  assert.ok(!html.includes('id="renameDialog"'));
  assert.ok(!html.includes('id="clearDocument"'));
  for(const id of ['documentsScreen','documentList','newDocument','documentCount','renameDocumentDialog'])assert.ok(html.includes('id="'+id+'"'));
  assert.ok(!html.includes('Alle beeldverwerking gebeurt lokaal.'));
  assert.ok(html.includes('class="small-text app-settings-version">Sumpel Scanner v'+pkg.version));
  assert.ok(html.includes('.app-settings-version{text-align:center}'));
  assert.ok(!app.includes('requestFullscreen'));
  assert.ok(sw.includes('sumpel-scan-v'+pkg.version));
  assert.ok(html.includes('href="manifest.webmanifest?v='+pkg.version+'"'));
  assert.ok(html.includes('id="sumpel-runtime"'));
  assert.ok(!/<script[^>]+src=/.test(html));
  assert.ok(app.includes("APP_VERSION='"+pkg.version+"'"));
  assert.ok(html.includes('id="appVersion"'));
  assert.ok(!sw.includes('./js/v015/'));
  assert.ok(!sw.includes('./js/app.js'));
  assert.match(html,/<img id="filterPreview"/);
  for(const id of ['installHome','installButton','installDialog','cropStage','filterStage','filterPreview','cropZoomValue','filterZoomValue'])assert.ok(html.includes('id="'+id+'"'));
  for(const id of ['cropZoom','cropPlus','cropMinus'])assert.ok(!html.includes('id="'+id+'"'));
  assert.ok(html.includes('minmax(0,1fr) auto auto auto'));
  assert.ok(app.includes('viewer.replaceImage(result,blob)'));
  assert.ok(!html.includes('id="scanOptions"'));
  for(const id of ['filterTrack','filterCurrent','filterPrevious','filterNext','filterPageNumber'])assert.ok(html.includes('id="'+id+'"'));
  assert.ok(app.includes('beforeinstallprompt'));assert.ok(app.includes('appinstalled'));
  const ids=[...html.replace(/<script[\s\S]*?<\/script>/g,'').matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(new Set(ids).size,ids.length);
  for(const [,id] of app.matchAll(/\$\('([^']+)'\)/g))assert.ok(ids.includes(id),'missing DOM id: '+id);
});

test('Editor is contained in the main layout instead of covering the global back arrow',async()=>{
  const html=await read('index.html');
  assert.match(html,/#cropScreen:not\(\[hidden\]\),#filterScreen:not\(\[hidden\]\)\{\s*position:relative;/);
  assert.match(html,/body\.editor-active \.topbar\{min-height:calc\(44px/);
});
test('Service worker activation removes only older app-shell caches, not unrelated data',async()=>{
  const vm=await import('node:vm');
  const sw=await read('sw.js'),version=JSON.parse(await read('package.json')).version,events={},removed=[];
  const caches={keys:async()=>['sumpel-scan-v0.1.18','sumpel-scan-v0.1.19','sumpel-scan-v'+version,'sumpel-scan-documents','another-app'],delete:async key=>{removed.push(key)}};
  let claimed=false;
  const context={caches,self:{addEventListener:(name,fn)=>{events[name]=fn},clients:{claim(){claimed=true}}},indexedDB:{deleteDatabase(){throw Error('Document database must not be deleted')}}};
  vm.runInNewContext(sw,context);
  let completion;events.activate({waitUntil:p=>{completion=p}});await completion;
  assert.deepEqual(removed,['sumpel-scan-v0.1.18','sumpel-scan-v0.1.19']);assert.equal(claimed,true)
});

test('Page grip is in the leftmost dedicated grid column, PDF includes all three letters and selected check is centered',async()=>{
  const html=await read('index.html'),css=await read('css/styles.css');
  assert.match(css,/\.page-drag-handle\{grid-column:1;grid-row:1;align-self:stretch/);
  assert.match(css,/\.page-sortable \.page-thumb-button\{grid-column:2;grid-row:1\}/);
  assert.match(css,/\.page-sortable \.page-info\{grid-column:3;grid-row:1\}/);
  assert.match(css,/\.selection-check\{display:grid;place-items:center;[^}]*padding:0;/);
  assert.match(css,/\.selection-check svg\{display:block;width:20px;height:20px;/);
  assert.match(html,/<symbol id="i-pdf"[^>]*>[\s\S]*?<text[^>]*>[\s\S]*?>PDF<\/tspan><\/text><\/g><\/symbol>/);
});

test('The supplied PDF artwork is reused for every PDF action and the all-pages label is not duplicated',async()=>{
  const svg=await read('icons/pdf.svg'),html=await read('index.html');
  const icon=html.match(/<symbol id="i-pdf"[^>]*>[\s\S]*?<\/symbol>/)[0];
  const viewBox=svg.match(/viewBox="([^"]+)"/)[1];
  assert.ok(icon.includes('viewBox="'+viewBox+'"'));
  const paths=[...svg.matchAll(/\bd="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(paths.length,2);
  for(const d of paths)assert.ok(icon.includes('d="'+d+'"'));
  assert.ok(icon.includes('>PDF</tspan>'));
  const all=html.match(/<button id="exportButton"[^>]*>[\s\S]*?<\/button>/)[0];
  assert.match(all,/<use href="#i-pdf"\/><\/svg>Alle<\/button>/);
  assert.match(all,/aria-label="Alle pagina’s exporteren als PDF"/);
});
