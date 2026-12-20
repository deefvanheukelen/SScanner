import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {appViewportMetrics,installAppViewport} from '../js/layout.js';

test('App shell takes the smaller visual viewport rather than an oversized layout viewport',()=>{
  assert.deepEqual(appViewportMetrics({innerHeight:800,clientHeight:800,visualHeight:728,screenHeight:800,screenWidth:393,android:true,standalone:true}),{height:728,guard:0});
  assert.deepEqual(appViewportMetrics({innerHeight:800,clientHeight:776,visualHeight:776,screenHeight:800,screenWidth:393,android:true,standalone:true}),{height:776,guard:48});
  assert.deepEqual(appViewportMetrics({innerHeight:800,clientHeight:800,visualHeight:800,screenHeight:800,screenWidth:393,android:true,standalone:true}),{height:800,guard:56});
});
test('Keyboard shrink, normal browser, pinch and landscape do not add an extra navigation reservation',()=>{
  assert.deepEqual(appViewportMetrics({innerHeight:776,clientHeight:776,visualHeight:420,screenHeight:800,screenWidth:393,android:true,standalone:true}),{height:420,guard:0});
  assert.deepEqual(appViewportMetrics({innerHeight:776,clientHeight:776,visualHeight:388,visualScale:2,screenHeight:800,screenWidth:393,android:true,standalone:true}),{height:776,guard:48});
  assert.deepEqual(appViewportMetrics({innerHeight:776,screenHeight:800,screenWidth:393,android:true,standalone:false}),{height:776,guard:0});
  assert.deepEqual(appViewportMetrics({innerHeight:370,screenHeight:393,screenWidth:800,android:true,standalone:true}),{height:370,guard:0});
  assert.deepEqual(appViewportMetrics({}),{height:null,guard:0});
});
test('Viewport values update automatically when Android reports a different visible height',()=>{
  const values={},windowEvents={},viewportEvents={};
  const doc={documentElement:{clientHeight:800,style:{setProperty:(name,value)=>values[name]=value}},addEventListener(){}};
  const win={innerHeight:800,visualViewport:{height:800,scale:1,addEventListener:(name,fn)=>viewportEvents[name]=fn},
    screen:{height:800,width:393},navigator:{userAgent:'Mozilla/5.0 (Linux; Android 15)'},
    matchMedia:query=>({matches:query.includes('standalone'),addEventListener(){}}),addEventListener:(name,fn)=>windowEvents[name]=fn};
  installAppViewport(win,doc);
  assert.equal(values['--app-visible-height'],'800px');assert.equal(values['--android-nav-guard'],'56px');
  win.visualViewport.height=728;viewportEvents.resize();
  assert.equal(values['--app-visible-height'],'728px');assert.equal(values['--android-nav-guard'],'0px');
  win.visualViewport.height=465;viewportEvents.resize();assert.equal(values['--app-visible-height'],'465px');
  win.visualViewport.height=728;windowEvents.pageshow();assert.equal(values['--app-visible-height'],'728px');
});
test('The content, not the action bar, scrolls and page dragging uses the same content pane',async()=>{
  const css=await readFile(new URL('../css/styles.css',import.meta.url),'utf8');
  const app=await readFile(new URL('../js/app.js',import.meta.url),'utf8');
  const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
  assert.match(css,/body\{position:fixed;inset:0;[^}]*--app-visible-height[^}]*--android-nav-guard/);
  assert.match(css,/\.screen>\.content\{[^}]*min-height:0;[^}]*overflow-y:auto/);
  assert.match(css,/\.screen>\.bottom-bar\{position:static;flex:0 0 auto/);
  assert.match(css,/main\{align-self:stretch;height:auto;min-height:0/);
  assert.match(html,/class="content home-content" id="homeContent"/);
  assert.match(app,/scroller:\$\('homeContent'\)/);
  assert.match(app,/syncAppViewport\(\);window.scrollTo/);
  assert.match(html,/#cropScreen:not\(\[hidden\]\),#filterScreen:not\(\[hidden\]\)\{[^}]*height:auto/);
});
