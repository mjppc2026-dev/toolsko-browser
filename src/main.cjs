'use strict';
const {app,BrowserWindow,WebContentsView,session,protocol,ipcMain,dialog,Menu,shell,clipboard}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {ElectronBlocker,fromElectronDetails}=require('@ghostery/adblocker-electron');
const {FiltersEngine}=require('@ghostery/adblocker');
const {INTERNAL,allowedURL,address,thirdParty,filename}=require('./policy.cjs');
const {VIDEO_HOSTS,isVideoAdRequest,counterSource}=require('./video-ads.cjs');
const {parse:parseHost}=require('tldts-experimental');
const TEST=!app.isPackaged&&process.env.TOOLSKO_BROWSER_TEST==='1';
const parent=fs.realpathSync(os.tmpdir()),runRoot=fs.mkdtempSync(path.join(parent,'toolsko-browser-'));
app.setPath('userData',path.join(runRoot,'app'));app.setPath('sessionData',path.join(runRoot,'runtime'));app.setAppLogsPath(path.join(runRoot,'logs'));
app.commandLine.appendSwitch('disable-http-cache');app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');app.commandLine.appendSwitch('no-pings');
if(TEST)app.commandLine.appendSwitch('host-resolver-rules','MAP *.test 127.0.0.1');
protocol.registerSchemesAsPrivileged([{scheme:'toolsko',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}}]);

let win,chrome,browserSession,blocker,classifier=null,tabs=[],active=0,nextId=1,closing=false,resetting=false,overlay=false,publishTimer=null;
let counts={ads:0,trackers:0,cookies:0,insecure:0,permissions:0,videos:0},exceptions=new Set(),downloads=new Map();
const filters=JSON.parse(fs.readFileSync(path.join(__dirname,'../assets/filters.json'),'utf8'));
const START=INTERNAL+'start.html',CHROME=INTERNAL+'chrome.html';
const STRIP=42,TOOLBAR=46,INFOBAR=36,MAX_REPORT_ITEMS=200;
const UI_FILES=['/start.html','/start.css','/start.js','/chrome.html','/chrome.css','/chrome.js'];
const sha256=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');

function internal(value){try{const u=new URL(value);return u.protocol==='toolsko:'&&u.host==='app'&&UI_FILES.includes(u.pathname)&&!u.search&&!u.hash;}catch{return false;}}
function installLocal(ses){ses.protocol.handle('toolsko',request=>{const u=new URL(request.url);if(!internal(request.url))return new Response('Not found',{status:404});const file=path.join(__dirname,'ui',u.pathname.slice(1));const type={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8'}[path.extname(file)];return new Response(fs.readFileSync(file),{headers:{'Content-Type':type,'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action https://duckduckgo.com",'X-Frame-Options':'DENY','Cross-Origin-Resource-Policy':'same-origin'}});});}
function getTab(id=active){return tabs.find(t=>t.id===id);}
function tabFor(webContentsId){return tabs.find(t=>!t.view.webContents.isDestroyed()&&t.view.webContents.id===webContentsId);}
function topURL(details){const tab=tabFor(details.webContentsId);return tab?.view.webContents.getURL()||details.referrer||'';}
function hostOf(value){try{return new URL(value).hostname;}catch{return '';}}

// ---- protection report: what was blocked on the current page, and what it protected against ----
function emptyReport(){return {ads:0,trackers:0,cookies:0,insecure:0,permissions:0,videos:0,items:new Map(),youtube:new Map()};}
function record(tab,kind,host,detail=''){
  const key={ad:'ads',tracker:'trackers',cookie:'cookies',insecure:'insecure',permission:'permissions',video:'videos'}[kind];
  counts[key]++;
  if(tab){tab.report[key]++;const id=kind+'|'+host+'|'+detail;const item=tab.report.items.get(id);if(item)item.count++;else if(tab.report.items.size<MAX_REPORT_ITEMS*3)tab.report.items.set(id,{kind,host:host||'(unknown site)',detail,count:1});}
  schedulePublish();
}
// YouTube: ad breaks that were in the player's schedule and removed by the scriptlets (per video). If the player still
// showed an ad for that video it counts as "got through", never as removed.
function recordYouTube(tab,host,msg){if(!tab)return;const r=tab.report;let v=r.youtube.get(msg.vid);if(!v){if(r.youtube.size>=200)return;v={host,removed:0,shown:false};r.youtube.set(msg.vid,v);}
  const before=v.shown?0:v.removed;if(msg.type==='removed')v.removed=Math.max(v.removed,msg.n);else if(msg.type==='shown')v.shown=true;const after=v.shown?0:v.removed;
  r.videos+=after-before;counts.videos=Math.max(0,counts.videos+after-before);schedulePublish();}
function reportFor(tab){if(!tab)return null;const r=tab.report,items=[...r.items.values()];let missed=0;const yt=new Map();
  for(const v of r.youtube.values()){if(v.shown){missed++;const k='missed|'+v.host;const it=yt.get(k)||{kind:'video-missed',host:v.host,detail:'got-through',count:0};it.count++;yt.set(k,it);}else if(v.removed){const k='video|'+v.host;const it=yt.get(k)||{kind:'video',host:v.host,detail:'youtube',count:0};it.count+=v.removed;yt.set(k,it);}}
  items.push(...yt.values());
  return {ads:r.ads,trackers:r.trackers,cookies:r.cookies,insecure:r.insecure,permissions:r.permissions,videos:r.videos,videoMissed:missed,items:items.sort((a,b)=>(b.kind==='video')-(a.kind==='video')||b.count-a.count||a.host.localeCompare(b.host)).slice(0,MAX_REPORT_ITEMS)};}

function chromeHeight(){const t=getTab();return STRIP+TOOLBAR+((t&&(t.error||t.popup))?INFOBAR:0);}
function publish(){
  if(publishTimer){clearTimeout(publishTimer);publishTimer=null;}
  if(!chrome||chrome.webContents.isDestroyed())return;
  const tab=getTab();size();
  chrome.webContents.send('browser:state',{version:app.getVersion(),tabs:tabs.map(t=>({id:t.id,title:t.title,url:t.url,loading:t.loading,error:t.error,blocked:t.report.ads+t.report.trackers+t.report.videos})),active,counts,
    report:reportFor(tab),classified:!!classifier,paused:!!tab&&exceptions.has(hostOf(tab.url)),canBack:!!tab?.view.webContents.navigationHistory.canGoBack(),canForward:!!tab?.view.webContents.navigationHistory.canGoForward(),
    popup:!!tab?.popup,filtersDate:filters.builtAt,downloads:[...downloads.values()].map(d=>({id:d.id,name:d.name,state:d.state,received:d.received,total:d.total}))});
}
function schedulePublish(){if(!publishTimer)publishTimer=setTimeout(publish,150);}

function configure(ses){installLocal(ses);ses.setUserAgent(ses.getUserAgent().replace(/\sElectron\/\S+/g,'').replace(/\stoolsko-browser\/\S+/gi,''));
  ses.setPermissionRequestHandler((wc,permission,cb)=>{record(tabFor(wc?.id),'permission',hostOf(wc?.getURL?.()||''),String(permission));cb(false);});
  ses.setPermissionCheckHandler(()=>false);ses.setDevicePermissionHandler(()=>false);
  ses.on('will-download',(event,item)=>{const id=crypto.randomUUID(),name=filename(item.getFilename());const d={id,name,item,state:'progressing',received:0,total:item.getTotalBytes(),path:null};downloads.set(id,d);
    item.setSaveDialogOptions({title:'Save file — ToolsKo Browser',defaultPath:path.join(app.getPath('downloads'),name),buttonLabel:'Save file',properties:['showOverwriteConfirmation','createDirectory']});
    item.on('updated',(_event,state)=>{d.state=state;d.received=item.getReceivedBytes();d.total=item.getTotalBytes();schedulePublish();});item.once('done',(_event,state)=>{d.state=state;d.received=item.getReceivedBytes();if(state==='completed')d.path=item.getSavePath();d.item=null;publish();});publish();});
  // Element hiding + scriptlets: our own preload in every frame of the browsing tabs (see content-preload.cjs).
  ses.registerPreloadScript({type:'frame',id:'toolsko-filters',filePath:path.join(__dirname,'content-preload.cjs')});
  ses.webRequest.onBeforeRequest({urls:['<all_urls>']},(details,cb)=>{const u=new URL(details.url);if(u.protocol==='toolsko:'&&internal(details.url)){cb({});return;}if(['data:','blob:'].includes(u.protocol)&&details.resourceType!=='mainFrame'){cb({});return;}
    const tab=tabFor(details.webContentsId);
    if(!allowedURL(details.url,TEST)&&!(u.protocol==='wss:'&&details.resourceType==='webSocket')){record(tab,'insecure',u.hostname,u.protocol.replace(':','').toUpperCase());cb({cancel:true});return;}
    if(exceptions.has(hostOf(topURL(details)))){cb({});return;}
    blocker.onBeforeRequest(details,result=>{if(result.cancel||result.redirectURL){let kind='ad';if(isVideoAdRequest(details.url,details.resourceType))kind='video';else try{if(classifier&&classifier.match(fromElectronDetails(details)).match)kind='tracker';}catch{}record(tab,kind,u.hostname,kind==='video'?(result.redirectURL?'player-stub':'request'):(details.resourceType||''));}cb(result);});});
  ses.webRequest.onBeforeSendHeaders({urls:['<all_urls>']},(details,cb)=>{const headers={...details.requestHeaders};headers.DNT='1';headers['Sec-GPC']='1';if(details.resourceType!=='mainFrame'&&thirdParty(details.url,topURL(details))){for(const k of Object.keys(headers))if(k.toLowerCase()==='cookie'){delete headers[k];record(tabFor(details.webContentsId),'cookie',hostOf(details.url),'sent');}}cb({requestHeaders:headers});});
  ses.webRequest.onHeadersReceived({urls:['<all_urls>']},(details,cb)=>{const headers={...details.responseHeaders};if(details.resourceType!=='mainFrame'&&thirdParty(details.url,topURL(details)))for(const k of Object.keys(headers))if(k.toLowerCase()==='set-cookie'){delete headers[k];record(tabFor(details.webContentsId),'cookie',hostOf(details.url),'set');}blocker.onHeadersReceived({...details,responseHeaders:headers},cb);});
}
function size(){if(!win||!chrome||win.isDestroyed())return;const {width,height}=win.getContentBounds(),top=chromeHeight();chrome.setBounds({x:0,y:0,width,height:overlay?height:top});for(const t of tabs)t.view.setBounds({x:0,y:top,width,height:Math.max(0,height-top)});}
function select(id){const tab=getTab(id);if(!tab)return;active=id;for(const t of tabs)t.view.setVisible(t.id===id);win.contentView.removeChildView(tab.view);win.contentView.addChildView(tab.view);tab.view.setVisible(true);if(overlay){win.contentView.removeChildView(chrome);win.contentView.addChildView(chrome);}size();publish();}
function attach(wc){wc.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');wc.setWindowOpenHandler(({url})=>{const t=tabs.find(t=>t.view.webContents===wc);if(t&&allowedURL(url,TEST)){t.popup=url;publish();}return {action:'deny'};});
  wc.on('will-navigate',(event,url)=>{if(url===START)return;if(!allowedURL(url,TEST)){event.preventDefault();const t=tabs.find(t=>t.view.webContents===wc);if(t){if(url.startsWith('http:')&&!TEST)navigate(address(url),t);else{t.error='An unsupported or insecure navigation was blocked.';publish();}}}});
  wc.on('will-redirect',(event,url)=>{if(!allowedURL(url,TEST)){event.preventDefault();const t=tabs.find(t=>t.view.webContents===wc);if(t){t.error='An insecure or unsupported redirect was blocked.';publish();}}});
  wc.on('context-menu',(_event,p)=>{const items=[];if(p.linkURL&&allowedURL(p.linkURL,TEST)){items.push({label:'Open link in new private tab',click:()=>newTab(p.linkURL)},{label:'Copy link address',click:()=>clipboard.writeText(p.linkURL)});}if(p.selectionText)items.push({role:'copy'});if(p.isEditable)items.push({role:'paste'});if(items.length)Menu.buildFromTemplate(items).popup({window:win});});
  wc.on('before-input-event',(event,input)=>{if(input.type!=='keyDown')return;const key=input.key.toLowerCase(),ctrl=input.control||input.meta;let cmd;if(ctrl&&key==='l')cmd='focus';else if(ctrl&&key==='t')cmd='new';else if(ctrl&&key==='w')cmd='close';else if(ctrl&&key==='r')cmd='reload';else if(input.alt&&key==='arrowleft')cmd='back';else if(input.alt&&key==='arrowright')cmd='forward';else if(ctrl&&input.shift&&key==='delete')cmd='erase';if(cmd){event.preventDefault();void command(cmd);}if(key==='f12')event.preventDefault();});
}
function newTab(url=START){if(tabs.length>=20){const t=getTab();if(t){t.error='This beta supports up to 20 tabs.';publish();}return;}
  const view=new WebContentsView({webPreferences:{session:browserSession,nodeIntegration:false,nodeIntegrationInSubFrames:true,nodeIntegrationInWorker:false,contextIsolation:true,sandbox:true,webSecurity:true,allowRunningInsecureContent:false,devTools:false,webviewTag:false}});
  const t={id:nextId++,view,url:START,title:'New tab',loading:false,error:'',popup:null,report:emptyReport()};tabs.push(t);win.contentView.addChildView(view);attach(view.webContents);
  const wc=view.webContents;
  wc.on('page-title-updated',(_e,title)=>{t.title=String(title).slice(0,180);publish();});
  wc.on('did-start-loading',()=>{t.loading=true;t.error='';publish();});wc.on('did-stop-loading',()=>{t.loading=false;publish();});
  // A new document starts a new protection report (same-page navigations keep it).
  wc.on('did-start-navigation',(e,legacyUrl,legacyInPlace,legacyMain)=>{const main=e?.isMainFrame??legacyMain,same=e?.isSameDocument??legacyInPlace;if(main&&!same){t.report=emptyReport();schedulePublish();}});
  for(const name of ['did-navigate','did-navigate-in-page'])wc.on(name,()=>{t.url=wc.getURL();if(t.url===START)t.title='New tab';publish();});
  wc.on('did-fail-load',(_e,code,_text,_url,isMain)=>{if(code!==-3&&isMain){t.error='This page could not be loaded securely. Check the address or your connection.';t.loading=false;publish();}});
  select(t.id);navigate(url,t);}
function navigate(url,tab=getTab()){if(!tab)return;if(url!==START&&!allowedURL(url,TEST))throw Error('Only secure web addresses are allowed.');tab.pending=url;tab.popup=null;tab.error='';void tab.view.webContents.loadURL(url).catch(()=>{});publish();}
function closeTab(id=active){const t=getTab(id);if(!t)return;win.contentView.removeChildView(t.view);t.view.webContents.close();tabs=tabs.filter(x=>x.id!==id);if(!tabs.length)newTab();else if(id===active)select(tabs.at(-1).id);else publish();}
async function clearSession(){const old=browserSession;try{old?.unregisterPreloadScript('toolsko-filters');}catch{}for(const t of tabs){win?.contentView.removeChildView(t.view);t.view.webContents.close();}tabs=[];for(const d of downloads.values())if(d.item&&!d.item.isDestroyed?.())try{d.item.cancel();}catch{}downloads.clear();if(old){await old.clearData();await old.clearAuthCache();await old.clearHostResolverCache();await old.closeAllConnections();if(blocker.isBlockingEnabled(old))blocker.disableBlockingInSession(old);old.webRequest.onBeforeSendHeaders(null);}exceptions.clear();counts={ads:0,trackers:0,cookies:0,insecure:0,permissions:0,videos:0};}
async function erase(){if(resetting)return;const answer=await dialog.showMessageBox(win,{type:'question',buttons:['Cancel','Erase session'],defaultId:0,cancelId:0,title:'Erase this private session?',message:'Close all tabs and clear this session’s cookies, logins and site storage?',detail:'Active downloads will be cancelled. Files you already saved stay on your device.'});if(answer.response!==1)return;resetting=true;try{await clearSession();browserSession=session.fromPartition('private-'+crypto.randomUUID(),{cache:false});configure(browserSession);newTab();}finally{resetting=false;}}
function setOverlay(open){overlay=open;win.contentView.removeChildView(chrome);win.contentView.addChildView(chrome);if(open)chrome.webContents.focus();size();}
async function command(type,arg){const tab=getTab();switch(type){
  case 'navigate':navigate(TEST&&allowedURL(String(arg),true)?String(arg):address(arg));break;
  case 'new':newTab();break;case 'select':select(Number(arg));break;case 'close':closeTab(arg===undefined?active:Number(arg));break;
  case 'back':if(tab?.view.webContents.navigationHistory.canGoBack())tab.view.webContents.navigationHistory.goBack();break;
  case 'forward':if(tab?.view.webContents.navigationHistory.canGoForward())tab.view.webContents.navigationHistory.goForward();break;
  case 'reload':tab?.view.webContents.reload();break;case 'stop':tab?.view.webContents.stop();break;case 'home':navigate(START);break;
  case 'focus':chrome.webContents.focus();chrome.webContents.send('browser:focus');break;
  case 'erase':await erase();break;
  case 'dismiss':if(tab){tab.error='';publish();}break;
  case 'popup':if(tab?.popup){const url=tab.popup;tab.popup=null;newTab(url);}break;
  case 'shield':if(tab&&allowedURL(tab.url,TEST)){const host=hostOf(tab.url);if(exceptions.has(host))exceptions.delete(host);else{const a=await dialog.showMessageBox(win,{type:'question',buttons:['Keep blocking','Pause for this site'],defaultId:0,cancelId:0,message:'Temporarily pause ad/tracker filtering for '+host+'?',detail:'Other privacy controls remain on. This exception disappears when the session is erased or closed.'});if(a.response!==1)break;exceptions.add(host);}tab.view.webContents.reload();publish();}break;
  case 'folder':{const d=downloads.get(String(arg));if(d?.state==='completed'&&d.path)shell.showItemInFolder(d.path);break;}
  case 'cancel-download':{const d=downloads.get(String(arg));if(d?.item)d.item.cancel();break;}
  case 'panel':setOverlay(arg==='open');break;case 'state':publish();break;
  default:throw Error('Unsupported browser action.');}return {ok:true};}
ipcMain.handle('browser:command',async(event,type,arg)=>{if(!chrome||event.sender!==chrome.webContents||event.senderFrame!==chrome.webContents.mainFrame||event.senderFrame.url!==CHROME)throw Error('Untrusted browser control request.');if(typeof type!=='string'||(arg!==undefined&&typeof arg!=='string'&&typeof arg!=='number')||String(arg??'').length>4096)throw Error('Invalid browser action.');try{return await command(type,arg);}catch(e){const tab=getTab();if(tab){tab.error=e.message;publish();}return {ok:false,error:e.message};}});
// ---- page filter rules for the content preload (element hiding, scriptlets, YouTube counter) ----
const COUNTER=counterSource();
function frameContext(event){const tab=tabFor(event.sender?.id);const frame=event.senderFrame;if(!tab||!frame)return null;const url=frame.url;if(!/^https:/.test(url)&&!(TEST&&allowedURL(url,true)))return null;
  const top=tab.view.webContents.getURL();if(exceptions.has(hostOf(top)))return null;const p=parseHost(url);if(!p.hostname)return null;return {tab,url,hostname:p.hostname,domain:p.domain||p.hostname};}
ipcMain.on('toolsko:cosmetics',event=>{let out={on:false};try{const c=frameContext(event);if(c&&blocker){
    const {active,styles,scripts}=blocker.getCosmeticsFilters({url:c.url,hostname:c.hostname,domain:c.domain,getBaseRules:true,getInjectionRules:true,getExtendedRules:false,getRulesFromHostname:true,getRulesFromDOM:false});
    if(active!==false){const video=VIDEO_HOSTS.includes(c.hostname);out={on:true,css:styles||'',generic:true,video,code:(video?COUNTER+'\n':'')+scripts.map(s=>'try{'+s+'\n}catch(e){}').join('\n')};}}}catch{out={on:false};}finally{event.returnValue=out;}});
ipcMain.handle('toolsko:cosmetics-dom',(event,msg)=>{try{const c=frameContext(event);if(!c||!blocker||!msg||typeof msg!=='object')return '';const list=(a,n)=>Array.isArray(a)?a.filter(x=>typeof x==='string'&&x.length<=512).slice(0,n):[];
    const {active,styles}=blocker.getCosmeticsFilters({url:c.url,hostname:c.hostname,domain:c.domain,classes:list(msg.classes,4000),ids:list(msg.ids,2000),hrefs:list(msg.hrefs,1000),getBaseRules:false,getInjectionRules:false,getExtendedRules:false,getRulesFromHostname:false,getRulesFromDOM:true});return active===false?'':(styles||'');}catch{return '';}});
ipcMain.on('toolsko:video-ad',(event,msg)=>{try{const c=frameContext(event);if(!c||!VIDEO_HOSTS.includes(c.hostname)||!msg||!['removed','shown'].includes(msg.type)||!/^[\w-]{11}$/.test(String(msg.vid)))return;recordYouTube(c.tab,c.hostname,{type:msg.type,vid:String(msg.vid),n:Math.max(0,Math.min(99,Number(msg.n)|0))});}catch{}});
app.on('certificate-error',(event,_wc,_url,_error,_cert,cb)=>{event.preventDefault();cb(false);});
app.whenReady().then(async()=>{const bytes=fs.readFileSync(path.join(__dirname,'../assets/blocker.bin'));if(sha256(bytes)!==filters.sha256)throw Error('Bundled ad-blocking filters failed integrity verification.');blocker=ElectronBlocker.deserialize(new Uint8Array(bytes));
  // Report labels only; if the classifier is missing or altered, blocking still works and items show as "Ad or tracker".
  try{const meta=JSON.parse(fs.readFileSync(path.join(__dirname,'../assets/classifier.json'),'utf8'));const cbin=fs.readFileSync(path.join(__dirname,'../assets/classifier.bin'));if(sha256(cbin)===meta.sha256)classifier=FiltersEngine.deserialize(new Uint8Array(cbin));}catch{classifier=null;}
  if(process.argv.includes('--self-check')){const s=session.fromPartition('self-check-'+crypto.randomUUID(),{cache:false});console.log(JSON.stringify({product:'ToolsKo Browser',version:app.getVersion(),electron:process.versions.electron,chromium:process.versions.chrome,filterIntegrity:true,classifier:!!classifier,cosmeticFiltering:!!filters.cosmeticFiltering,youtubeScriptlets:filters.youtubeScriptlets||0,filterDate:filters.builtAt,sessionPersistent:s.isPersistent(),packaged:app.isPackaged}));app.quit();return;}
  browserSession=session.fromPartition('private-'+crypto.randomUUID(),{cache:false});configure(browserSession);const ui=session.fromPartition('ui-'+crypto.randomUUID(),{cache:false});installLocal(ui);ui.setPermissionRequestHandler((_w,_p,cb)=>cb(false));ui.setPermissionCheckHandler(()=>false);
  // macOS: the app menu carries the system Edit shortcuts (Cmd+C/V/X/A/Z) and Cmd+Q; tab shortcuts stay in before-input-event.
  if(process.platform==='darwin')Menu.setApplicationMenu(Menu.buildFromTemplate([{label:'ToolsKo Browser',submenu:[{role:'about'},{type:'separator'},{role:'hide'},{role:'hideOthers'},{role:'unhide'},{type:'separator'},{role:'quit'}]},{label:'Edit',submenu:[{role:'undo'},{role:'redo'},{type:'separator'},{role:'cut'},{role:'copy'},{role:'paste'},{role:'selectAll'}]},{label:'Window',submenu:[{role:'minimize'},{role:'zoom'},{type:'separator'},{role:'front'}]}]));
  win=new BrowserWindow({width:1280,height:850,minWidth:820,minHeight:560,title:'ToolsKo Browser',icon:path.join(__dirname,'../assets/icon-256.png'),show:!TEST,autoHideMenuBar:true,backgroundColor:'#dfe3ea',webPreferences:{session:ui,nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,webviewTag:false,devTools:false}});win.setMenu(null);
  chrome=new WebContentsView({webPreferences:{session:ui,preload:path.join(__dirname,'preload.cjs'),nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,webviewTag:false,devTools:false}});
  chrome.setBackgroundColor('#00000000'); // transparent: menus and dialogs float over the page instead of hiding it
  win.contentView.addChildView(chrome);attach(chrome.webContents);chrome.webContents.on('will-navigate',e=>e.preventDefault());chrome.webContents.setWindowOpenHandler(()=>({action:'deny'}));win.on('resize',size);await chrome.webContents.loadURL(CHROME);newTab();size();
  win.on('close',event=>{if(closing)return;event.preventDefault();closing=true;void clearSession().catch(()=>{}).finally(()=>{win.destroy();app.quit();});});
  if(TEST)global.__toolskoTest={recordYouTube,reportFor,get tabs(){return tabs;},get session(){return browserSession;},get chrome(){return chrome;},get counts(){return counts;},get runRoot(){return runRoot;},command,blocker};
}).catch(()=>{if(TEST||process.argv.includes('--self-check')){console.error('Browser initialization failed.');app.exit(1);return;}dialog.showErrorBox('ToolsKo Browser could not start','A required browser component could not be initialized. '+(process.platform==='darwin'?'Download ToolsKo Browser again from toolsko.com/browser.':'Reinstall ToolsKo Browser from the Microsoft Store.'));app.exit(1);});
app.on('window-all-closed',()=>app.quit());
app.on('quit',()=>{try{const target=path.resolve(runRoot);if(path.dirname(target)===parent&&path.basename(target).startsWith('toolsko-browser-')&&!fs.lstatSync(target).isSymbolicLink())fs.rmSync(target,{recursive:true,force:true,maxRetries:2,retryDelay:100});}catch{/* Temporary runtime files may remain after a crash or Windows file lock; no website session is persistent. */}});
