// Some installed Android web apps report a viewport that extends below the
// three-button navigation bar. Size the shell to the visible viewport and
// reserve only a possible missing system area. Screen sizes are CSS pixels.
export function appViewportMetrics({innerHeight,clientHeight,visualHeight,visualScale=1,screenHeight,screenWidth,android=false,standalone=false}={}){
  const valid=n=>Number.isFinite(n)&&n>0;
  const heights=[innerHeight,clientHeight].filter(valid);
  if(valid(visualHeight)&&Math.abs(visualScale-1)<.02)heights.push(visualHeight);
  if(!heights.length)return {height:null,guard:0};
  const height=Math.floor(Math.min(...heights));
  const portrait=!valid(screenWidth)||!valid(screenHeight)||screenHeight>=screenWidth;
  // A normal portrait Android screen has about 24 CSS px of status bar and
  // up to 48 CSS px for button navigation. If both are already excluded,
  // there is no additional reservation. Clamp the fallback to 56 px so
  // unusual screen metrics do not create an oversized empty area.
  const excluded=valid(screenHeight)?Math.max(0,screenHeight-height):72;
  const guard=android&&standalone&&portrait?Math.max(0,Math.min(56,Math.ceil(72-excluded))):0;
  return {height,guard}
}
export function installAppViewport(win=window,doc=document){
  const style=doc.documentElement?.style;
  // A CSS svh/dvh fallback remains in effect if the browser lacks metrics.
  if(!style?.setProperty)return ()=>{};
  const viewport=win.visualViewport,standalone=win.matchMedia?.('(display-mode: standalone)'),minimal=win.matchMedia?.('(display-mode: minimal-ui)');
  function sync(){
    const {height,guard}=appViewportMetrics({
      innerHeight:win.innerHeight,clientHeight:doc.documentElement.clientHeight,
      visualHeight:viewport?.height,visualScale:viewport?.scale??1,
      screenHeight:win.screen?.height,screenWidth:win.screen?.width,
      android:/Android/i.test(win.navigator?.userAgent||''),
      standalone:!!(standalone?.matches||minimal?.matches||win.navigator?.standalone)
    });
    if(height!==null)style.setProperty('--app-visible-height',height+'px');
    style.setProperty('--android-nav-guard',guard+'px')
  }
  sync();
  win.addEventListener('resize',sync);win.addEventListener('orientationchange',sync);win.addEventListener('pageshow',sync);
  viewport?.addEventListener?.('resize',sync);viewport?.addEventListener?.('scroll',sync);
  standalone?.addEventListener?.('change',sync);minimal?.addEventListener?.('change',sync);
  doc.addEventListener?.('visibilitychange',sync);
  return sync
}
