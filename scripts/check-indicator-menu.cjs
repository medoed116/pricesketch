const {chromium}=require(process.env.PLAYWRIGHT_CORE_PATH||'playwright-core'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const baselineHtml=execFileSync('git',['show','origin/main:index.html'],{encoding:'utf8'});
const origin=process.env.MENU_URL||'http://127.0.0.1:4220/pricesketch/';
(async()=>{
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 try{
  const context=await browser.newContext({viewport:{width:320,height:640},hasTouch:true,isMobile:true}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(origin).origin?route.continue():route.abort());
  await context.addInitScript(()=>{
   localStorage.setItem('pricesketch.ui-cleanup.drawing-sentinel','unchanged');
   localStorage.setItem('replicatw.indicators.preferences',JSON.stringify({version:2,volume:true}));
   localStorage.setItem('pricesketch.wolfe.settings',JSON.stringify({enabled:false,length:'13',minimumRR:'2.5',contextLookbackBars:'42',enableContextTags:true}));
   localStorage.setItem('replicatw.harmonic.preferences',JSON.stringify({enabled:false,minDepth:'7',maxDepth:'35',tolerance:'0.03'}));
  });
  await page.goto(origin);await page.waitForFunction(()=>document.querySelector('[data-settings-open]').getAttribute('aria-controls'));
  // Сравниваем исходные поля с main: не потеряны ID/name/defaults/options/ограничения.
  const signatures=await page.evaluate(baseline=>{
   const parse=html=>new DOMParser().parseFromString(html,'text/html');
   const controls=doc=>[...doc.querySelectorAll('#indicators input,#indicators select,#strategies input')].filter(el=>!el.closest('#hunter-card')||el.id==='hunter-enabled').map(el=>({id:el.id,name:el.name,kind:el.closest('[data-kind]')?.getAttribute('data-kind')??'',type:el.type,min:el.getAttribute('min'),max:el.getAttribute('max'),step:el.getAttribute('step'),value:el.getAttribute('value'),checked:el.hasAttribute('checked'),disabled:el.hasAttribute('disabled'),options:el.tagName==='SELECT'?[...el.options].map(o=>[o.value,o.text]):undefined})).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
   // Initial DOM attributes preserved even after preferences restore current properties.
   return {before:controls(parse(baseline)),after:controls(parse(document.documentElement.outerHTML))};
  },baselineHtml);assert.deepEqual(signatures.after,signatures.before);
  const footer=async(selector)=>{
   const result=await page.locator(selector).evaluate(dialog=>{
    const heading=dialog.querySelector(':scope > .debug-heading'),body=dialog.querySelector(':scope > .indicator-scroll,:scope > .strategy-list,:scope > .settings-fields');
    const rect=dialog.getBoundingClientRect(),bar=heading.getBoundingClientRect(),content=body.getBoundingClientRect();
    const before=bar.y;body.scrollTop=body.scrollHeight;const after=heading.getBoundingClientRect().y;body.scrollTop=0;
    return {atBottom:Math.abs(bar.bottom+parseFloat(getComputedStyle(dialog).paddingBottom)-rect.bottom)<=2,afterBody:bar.top>=content.bottom-1,pinned:Math.abs(before-after)<1};
   });assert(result.atBottom&&result.afterBody&&result.pinned,JSON.stringify({selector,...result}));
  };
  const footerDialogs=[];
  for(const menu of ['indicators','strategies']){
   await page.locator('#indicators-toggle').click();if(menu==='strategies')await page.locator('#strategies-open').click();
   await footer('#'+menu);footerDialogs.push(menu);
   const targets=await page.locator('#'+menu+' [data-settings-open]').evaluateAll(buttons=>[...new Set(buttons.map(b=>b.dataset.settingsOpen))]);
   for(const target of targets){await page.locator('#'+menu+' [data-settings-open="'+target+'"]').first().click();await footer('#'+target);footerDialogs.push(target);await page.locator('#'+target+' .debug-close').click();}
   await page.locator('#'+menu+' > .debug-heading .debug-close').click();
  }
  const sizes=[320,360,375,390,414,430],rows=[];
  for(const width of sizes)for(const landscape of [false,true]){
   const viewport=landscape?{width:Math.round(width*1.85),height:width}:{width,height:Math.round(width*1.9)};await page.setViewportSize(viewport);
   await page.locator('#indicators-toggle').click();
   await footer('#indicators');
   const groups=await page.locator('#indicators .indicator-group > h3').allTextContents();assert.deepEqual(groups,['Трендовые','Осцилляторы','Объём','Паттерны','SMC/ICT']);
   const measure=async(selector)=>page.locator(selector).evaluate(el=>{
    const r=el.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,overflow:el.scrollWidth>el.clientWidth+1};
   });
   let bounds=await measure('#indicators');assert(bounds.x>=0&&bounds.y>=0&&bounds.x+bounds.w<=viewport.width+1&&bounds.y+bounds.h<=viewport.height+1);assert(!bounds.overflow);
   for(const label of await page.locator('#indicators > .indicator-scroll .indicator-row > .indicator-choice').all()){const r=await label.boundingBox();assert(r.height>=44);}
   for(const gear of await page.locator('#indicators .indicator-row > .indicator-gear').all()){const r=await gear.boundingBox();assert(r.width>=44&&r.height>=44);}
   await page.locator('[data-settings-open="settings-sma"]').click();assert(await page.locator('#settings-sma').isVisible());await footer('#settings-sma');
   await page.locator('#settings-sma input[type=number]').fill('37');await page.locator('#settings-sma input[type=number]').press('Tab');
   await page.locator('#settings-sma .debug-close').click();assert(await page.locator('#indicators').isVisible());assert.equal(await page.locator('[data-kind=SMA] input[type=number]').inputValue(),'37');
   await page.locator('[data-settings-open="settings-wolfe"]').click();
   await footer('#settings-wolfe');
   assert.equal(await page.locator('#wolfe-settings [name=length]').inputValue(),'13');assert.equal(await page.locator('#wolfe-settings [name=minimumRR]').inputValue(),'2.5');
   bounds=await measure('#settings-wolfe');assert(bounds.y>=0&&bounds.y+bounds.h<=viewport.height+1&&!bounds.overflow);
   await page.locator('#settings-wolfe .settings-fields').evaluate(el=>el.scrollTop=el.scrollHeight);await page.keyboard.press('Escape');assert(await page.locator('#indicators').isVisible());
   await page.locator('#strategies-open').click();assert.deepEqual(await page.locator('#strategies .indicator-group > h3').allTextContents(),['Harmonic Hunter','Элдер','Герчик']);
   await footer('#strategies');
   await page.locator('[data-settings-open="settings-hunter"]').click();await footer('#settings-hunter');assert.equal(await page.locator('#hunter-card [name=minDepth]').inputValue(),'7');
   bounds=await measure('#settings-hunter');assert(bounds.y>=0&&bounds.y+bounds.h<=viewport.height+1&&!bounds.overflow);
   await page.keyboard.press('Escape');await page.locator('#strategies > .debug-heading .debug-close').click();
   rows.push({viewport,orientation:landscape?'landscape':'portrait',groups:true,settings:true,scroll:true,touch44:true,footer:true});
  }
  // Таймфреймы: нижнее выравнивание, все 11 вариантов и прокрутка короткого экрана.
  for(const viewport of [{width:320,height:640},{width:390,height:844},{width:844,height:390}]){
   await page.setViewportSize(viewport);
   await page.locator('#timeframe-button').click();
   await footer('#timeframe-picker');
   const list=page.locator('#timeframes');
   const info=await list.evaluate(el=>{
    const r=el.getBoundingClientRect(),header=el.parentElement.querySelector('.debug-heading').getBoundingClientRect();
    return {gap:header.top-r.bottom,overflow:el.scrollWidth>el.clientWidth+1,scroll:el.scrollHeight>el.clientHeight,frames:[...el.querySelectorAll('button')].map(b=>b.dataset.frame),touch:[...el.querySelectorAll('button')].every(b=>b.getBoundingClientRect().height>=44)};
   });
   assert(Math.abs(info.gap)<=2&&!info.overflow&&info.touch,JSON.stringify(info));
   assert.deepEqual(info.frames,['1m','5m','10m','15m','30m','1h','3h','4h','D','W','M']);
   if(viewport.height===390)assert(info.scroll);
   await page.locator('#timeframes [data-frame=M]').scrollIntoViewIfNeeded();
   await page.locator('#timeframe-picker .debug-close').click();
  }
  // Геометрия нижней панели в обычной вкладке и при эмуляции класса iOS PWA.
  for(const viewport of [{width:320,height:640},{width:414,height:896},{width:896,height:414}]){
   await page.setViewportSize(viewport);
   const measure=()=>page.evaluate(()=>{
    const panel=document.querySelector('.chart-bottom'),root=document.documentElement;
    const buttons=['#ticker-button','#timeframe-button'].map(s=>document.querySelector(s).getBoundingClientRect());
    return {padding:parseFloat(getComputedStyle(panel).paddingBottom),bottom:buttons.map(b=>innerHeight-b.bottom),
     heights:buttons.map(b=>b.height),normal:getComputedStyle(document.querySelector('.toolbar-market')).position!=='fixed',
     hit:buttons.every((b,i)=>document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)?.closest(i?'#timeframe-button':'#ticker-button'))};
   });
   const standard=await measure();assert(standard.normal);assert.equal(standard.padding,0);
   await page.evaluate(()=>{document.documentElement.classList.add('ios-standalone');document.documentElement.style.setProperty('--standalone-height',innerHeight+'px');});
   try{
    const pwa=await measure();assert(pwa.normal&&pwa.hit,JSON.stringify(pwa));assert(pwa.padding>=44);
    assert(pwa.bottom.every(d=>d>=44),JSON.stringify(pwa));
    assert.deepEqual(pwa.heights,standard.heights);
   }finally{await page.evaluate(()=>{document.documentElement.classList.remove('ios-standalone');document.documentElement.style.removeProperty('--standalone-height');});}
  }
  // Колесо: логическая координата, точный сосед, отсутствие выбора во время удержания.
  await page.setViewportSize({width:390,height:844});
  const cdp=await context.newCDPSession(page);
  for(const selector of ['#timeframe-button','#ticker-button']){
   const opener=page.locator(selector),wheel=page.locator('dialog.wheel-picker[open]'),list=wheel.locator('.wheel-list');
   const key=selector==='#ticker-button'?'ticker':'timeframe';
   const selected=()=>page.evaluate(k=>JSON.parse(localStorage.getItem('replicatw.market.preferences'))?.[k],key);
   const dialog=page.locator(key==='ticker'?'#ticker-search':'#timeframe-picker');
   // Начинаем заведомо не с первого элемента.
   await opener.click();
   await dialog.locator(key==='ticker'?'li[data-ticker="SBER"] .ticker-choice':'[data-frame="1h"]').click();
   const initial=key==='ticker'?'SBER':'1h';
   await page.waitForFunction(({key,initial})=>JSON.parse(localStorage.getItem('replicatw.market.preferences'))?.[key]===initial,{key,initial});
   const box=await opener.boundingBox();assert(box);
   const x=Math.round(box.x+box.width/2),y=Math.round(box.y+box.height/2);
   const touch=(type,dy=0)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'||type==='touchCancel'?[]:[{x,y:y+dy,id:1}]});
   const position=()=>list.evaluate(el=>Number(el.dataset.position));
   const waitPosition=v=>page.waitForFunction(v=>Math.abs(Number(document.querySelector('dialog.wheel-picker[open] .wheel-list')?.dataset.position)-v)<.01,v);
   const label=offset=>wheel.locator('[data-offset="'+offset+'"]').innerText();
   const start=async()=>{await touch('touchStart');await wheel.waitFor({state:'visible'});assert.equal(await wheel.evaluate(el=>el.matches(':modal')),false);};
   const confirmValue=async(expected)=>{await page.waitForFunction(({key,expected})=>JSON.parse(localStorage.getItem('replicatw.market.preferences'))?.[key]===expected,{key,expected});};
   await start();const origin=await position();assert(origin>0);
   const before=await selected();
   await touch('touchMove',-17);await waitPosition(origin+17/42);
   await list.evaluate(el=>{el.scrollTop=0;el.dispatchEvent(new Event('scroll'));});
   await page.waitForTimeout(350);assert.equal(await selected(),before);assert(await wheel.isVisible());
   await touch('touchEnd');await wheel.waitFor({state:'hidden'});assert.equal(await selected(),before);
   for(const direction of [1,-1]){
    await start();const base=await position(),prev=await selected();
    const expected=key==='ticker'?await label(direction):['1m','5m','10m','15m','30m','1h','3h','4h','D','W','M'][((base+direction)%11+11)%11];
    await touch('touchMove',-42*direction);await waitPosition(base+direction);
    await page.waitForTimeout(350);assert.equal(await selected(),prev);
    await touch('touchEnd');await wheel.waitFor({state:'hidden'});await confirmValue(expected);
   }
   assert.equal(await selected(),initial);
   await start();const base=await position();
   await touch('touchMove',-84);await waitPosition(base+2);await touch('touchCancel');
   await page.waitForFunction(()=>document.querySelector('dialog.wheel-picker[open]')?.matches(':modal'));
   await waitPosition(base);assert.equal(await selected(),initial);
   await wheel.locator('.wheel-close').click();await wheel.waitFor({state:'hidden'});
   await start();await touch('touchEnd');await page.waitForTimeout(350);
   assert(await wheel.isVisible());assert.equal(await wheel.evaluate(el=>el.matches(':modal')),true);
   await wheel.locator('.wheel-close').click();await wheel.waitFor({state:'hidden'});
   await opener.tap();await dialog.waitFor({state:'visible'});await dialog.locator('.debug-close').click();
   await page.mouse.move(x,y);await page.mouse.down();await wheel.waitFor({state:'visible'});
   const mouseBase=await position();await page.mouse.move(x,y-42,{steps:5});await waitPosition(mouseBase+1);
   await page.mouse.up();await wheel.waitFor({state:'hidden'});
   await page.waitForFunction(({key,initial})=>JSON.parse(localStorage.getItem('replicatw.market.preferences'))?.[key]!==initial,{key,initial});
  }
  // Отладка: завершённый жест сохраняется, короткие нажатия и меню его не вытесняют.
  const readTrace=()=>page.evaluate(async()=>{
   const {wheelTraceReport}=await import('/pricesketch/src/ui/wheel-diagnostics.ts');
   return wheelTraceReport();
  });
  const report=await readTrace();
  assert(report.startsWith('wheel-trace-v2\nbuild='));
  for(const control of ['ticker-button','timeframe-button']){
   const section=report.split(/\n(?=ticker-button dropped=|timeframe-button dropped=)/).find(part=>part.startsWith(control+' dropped='));
   assert(section,control);assert.match(section,/ended=1/);assert.match(section,/summary counts=/);
   assert.match(section,/begin opener pointer/);assert.match(section,/open index=/);
   assert.match(section,/move dy=/);assert.match(section,/paint position=/);assert.match(section,/geometry listH=/);
   assert.match(section,/finish cancelled=0/);assert.match(section,/commit index=/);assert.match(section,/trace-end reason=release-moved/);
  }
  assert(!report.includes('SBER')&&!report.includes('IRUS.P'));
  await page.locator('#ticker-button').tap();
  await page.locator('#ticker-search').waitFor({state:'visible'});
  await page.locator('#ticker-search .debug-close').click();
  await page.locator('#timeframe-button').tap();
  await page.locator('#timeframe-picker').waitFor({state:'visible'});
  await page.locator('#timeframe-picker .debug-close').click();
  assert.equal(await readTrace(),report,'Посторонние касания не меняют завершённые отчёты');
  // Нижнее управление тикерами: одинаковые кнопки и независимая прокрутка списка.
  for(const viewport of [{width:320,height:640},{width:390,height:844},{width:844,height:390}]){
   await page.setViewportSize(viewport);await page.locator('#ticker-button').click();
   const sheet=page.locator('#ticker-search');
   const geometry=()=>sheet.evaluate(el=>{
    const rect=e=>e.getBoundingClientRect();
    const list=el.querySelector('#ticker-results'),query=el.querySelector('#ticker-query'),toolbar=el.querySelector('.ticker-order-toolbar'),footer=el.querySelector('.debug-heading');
    const buttons=[...toolbar.querySelectorAll('button')].filter(b=>getComputedStyle(b).display!=='none').map(rect);
    return {ordered:rect(list).bottom<=rect(toolbar).top+1&&rect(toolbar).bottom<=rect(footer).top+1,
     searchHidden:getComputedStyle(query).display==='none',
     searchOrdered:rect(list).bottom<=rect(query).top+1&&rect(query).bottom<=rect(toolbar).top+1,
     equal:buttons.length===2&&Math.abs(buttons[0].width-buttons[1].width)<=1&&Math.abs(buttons[0].height-buttons[1].height)<=1&&Math.abs(buttons[0].top-buttons[1].top)<=1&&buttons.every(b=>b.height>=44),
     overflow:el.scrollWidth>el.clientWidth+1,scroll:list.scrollHeight>list.clientHeight};
   });
   let g=await geometry();assert(g.ordered&&g.searchOrdered&&!g.searchHidden&&g.equal&&!g.overflow&&g.scroll,JSON.stringify(g));
   await sheet.getByRole('button',{name:'Изменить порядок',exact:true}).click();
   g=await geometry();assert(g.ordered&&g.searchHidden&&g.equal&&!g.overflow,JSON.stringify(g));
   await sheet.getByRole('button',{name:'Готово',exact:true}).click();
   await sheet.locator('#ticker-query').fill('SBER');
   assert.equal(await sheet.locator('#ticker-results li[data-ticker]').count(),1);
   await sheet.locator('#ticker-query').fill('');
   await sheet.locator('#favorite-filter').click();
   assert.equal(await sheet.locator('#favorite-filter').getAttribute('aria-pressed'),'true');
   await sheet.locator('.debug-close').click();
  }
  await page.setViewportSize({width:390,height:844});await page.locator('#indicators-toggle').click();await page.screenshot({path:'work/menu-indicators.png'});
  await page.locator('[data-kind=RSI] > label').click();await page.locator('[data-settings-open=settings-rsi]').click();assert(!(await page.locator('#rsi-divergence').isDisabled()));await page.locator('#rsi-divergence').check();await page.keyboard.press('Escape');
  await page.locator('[data-settings-open=settings-wolfe]').click();await page.locator('#settings-wolfe [name=length]').fill('17');await page.locator('#settings-wolfe [name=length]').press('Tab');await page.keyboard.press('Escape');
  await page.locator('#strategies-open').click();await page.screenshot({path:'work/menu-strategies.png'});
  await page.locator('[data-settings-open=settings-hunter]').click();await page.locator('#hunter-card [name=minDepth]').fill('9');await page.locator('#hunter-card [name=minDepth]').press('Tab');await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(()=>localStorage.getItem('pricesketch.ui-cleanup.drawing-sentinel')),'unchanged');
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('pricesketch.wolfe.settings')).length),'17');assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('replicatw.harmonic.preferences')).minDepth),'9');
  // Все существующие действия методик доступны из новых групп.
  await page.locator('#elder-open').click();assert(await page.locator('.elder-sheet').isVisible());await page.locator('.elder-sheet [data-action=close]').click();
  await page.locator('#indicators-toggle').click();await page.locator('#strategies-open').click();await page.locator('#hunter-open').click();assert(await page.locator('.hunter-sheet').isVisible());await page.locator('.hunter-sheet .debug-close').click();
  await page.locator('#indicators-toggle').click();await page.locator('#strategies-open').click();await page.locator('#bounce-status + button').click();assert(await page.getByRole('heading',{name:'Отбои и пробои',exact:true}).isVisible());await page.locator('dialog[open] form button').click();
  // Chromium поддерживает эмуляцию safe-area; физический iPhone этим не подменяется.
  let safeArea=false;
  const cdp=await context.newCDPSession(page);
  try{await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets:{top:44,bottom:34,left:0,right:0}});safeArea=true;}catch{}
  if(safeArea){
   await page.locator('#indicators-toggle').click();let b=await page.locator('#indicators').boundingBox();assert(b.y>=44&&b.y+b.height<=844-34+1);await page.locator('#indicators > .debug-heading .debug-close').click();
   await page.setViewportSize({width:844,height:390});await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets:{top:0,bottom:21,left:44,right:0}});await page.locator('#indicators-toggle').click();b=await page.locator('#indicators').boundingBox();assert(b.x>=44&&b.x+b.width<=844&&b.y+b.height<=390-21+1);
  }
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({runtime:browser.version(),checks:rows,footerDialogs,storedValues:true,controlSignatures:true,divergenceToggle:true,drawingSentinel:true,methodActions:true,safeArea,errors}));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
