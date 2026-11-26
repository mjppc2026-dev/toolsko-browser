'use strict';
const $=id=>document.getElementById(id);
const run=(type,arg)=>window.toolsko.command(type,arg);
let state=null,filter='all',layer=null; // layer: 'menu' | 'protect' | 'dialog' | null

function svg(id,cls){const ns='http://www.w3.org/2000/svg',s=document.createElementNS(ns,'svg'),u=document.createElementNS(ns,'use');u.setAttribute('href','#'+id);s.append(u);if(cls)s.setAttribute('class',cls);return s;}
function el(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;}
function host(url){try{return new URL(url).hostname.replace(/^www\./,'');}catch{return '';}}
function internal(url){return !url||url.startsWith('toolsko:');}
function pretty(url){if(internal(url))return '';try{const u=new URL(url);let s=u.hostname.replace(/^www\./,'')+u.pathname+u.search+u.hash;return s.endsWith('/')&&u.pathname==='/'&&!u.search&&!u.hash?s.slice(0,-1):s;}catch{return url;}}
function color(text){let h=0;for(const c of text)h=(h*31+c.charCodeAt(0))>>>0;return 'hsl('+(h%360)+' 55% 46%)';}
const plural=(n,one,many)=>n+' '+(n===1?one:many);

// ---------- layers (menu, protections panel, dialogs) float over the page ----------
async function openLayer(name){if(layer===name)return;const was=layer;layer=name;if(!was)await run('panel','open');}
function closeLayer(){if(!layer)return;const was=layer;layer=null;$('menu').hidden=true;$('protect').hidden=true;$('menu-button').setAttribute('aria-expanded','false');$('shield').setAttribute('aria-expanded','false');if(was!=='dialog')void run('panel','close');}
async function showMenu(){if(layer==='menu'){closeLayer();return;}if(layer)closeLayer();await openLayer('menu');$('menu').hidden=false;$('menu-button').setAttribute('aria-expanded','true');}
async function showProtect(){if(layer==='protect'){closeLayer();return;}if(layer)closeLayer();await openLayer('protect');const r=$('shield').getBoundingClientRect(),p=$('protect');p.hidden=false;p.style.right=Math.max(8,innerWidth-r.right-8)+'px';$('shield').setAttribute('aria-expanded','true');renderProtect();}
async function showDialog(id){if(layer&&layer!=='dialog')closeLayer();if(!layer){layer='dialog';await run('panel','open');}$(id).showModal();}
for(const id of ['privacy-dialog','download-dialog'])$(id).addEventListener('close',()=>{if(layer==='dialog'){layer=null;void run('panel','close');}});
document.addEventListener('mousedown',e=>{if((layer==='menu'||layer==='protect')&&!e.target.closest('#menu,#protect,#menu-button,#shield'))closeLayer();});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&(layer==='menu'||layer==='protect')){e.preventDefault();closeLayer();}});

// ---------- toolbar ----------
for(const id of ['new','back','forward','home','erase','popup'])$(id).addEventListener('click',()=>void run(id));
$('dismiss').addEventListener('click',()=>void run('dismiss'));
$('reload').addEventListener('click',()=>{const t=active();void run(t?.loading?'stop':'reload');});
$('menu-button').addEventListener('click',()=>void showMenu());
$('shield').addEventListener('click',()=>void showProtect());
$('downloads').addEventListener('click',()=>void showDialog('download-dialog'));
$('download-close').addEventListener('click',()=>$('download-dialog').close());
$('privacy-close').addEventListener('click',()=>$('privacy-dialog').close());
for(const b of $('menu').querySelectorAll('[data-run]'))b.addEventListener('click',()=>{closeLayer();void run(b.dataset.run);});
$('menu-downloads').addEventListener('click',()=>{closeLayer();void showDialog('download-dialog');});
$('filter-info').addEventListener('click',()=>{closeLayer();void showDialog('privacy-dialog');});
$('menu-protect').addEventListener('click',()=>{closeLayer();void showProtect();});
$('pp-toggle').addEventListener('click',()=>{closeLayer();void run('shield');});
for(const b of document.querySelectorAll('[data-filter]'))b.addEventListener('click',()=>{filter=b.dataset.filter;for(const c of document.querySelectorAll('.chip'))c.classList.toggle('on',c.dataset.filter===filter);renderProtect();});
const address=$('address');
$('address-form').addEventListener('submit',e=>{e.preventDefault();const v=address.value.trim();if(v){address.blur();void run('navigate',v);}});
address.addEventListener('focus',()=>{const t=active();address.value=internal(t?.url)?'':t.url;requestAnimationFrame(()=>address.select());});
address.addEventListener('blur',()=>renderAddress());
address.addEventListener('keydown',e=>{if(e.key==='Escape'){address.value='';address.blur();}});
window.toolsko.onFocus(()=>{address.focus();address.select();});

function active(){return state?.tabs.find(t=>t.id===state.active);}
function renderAddress(){const t=active();if(document.activeElement!==address)address.value=pretty(t?.url);const secure=!!t&&!internal(t.url)&&t.url.startsWith('https:');$('transport-icon').setAttribute('href',secure?'#i-lock':'#i-search');$('transport').classList.toggle('secure',secure);$('transport').title=secure?'Secure HTTPS connection':'Search or type a web address';}

function renderTabs(){const nav=$('tabs');nav.replaceChildren();for(const t of state.tabs){
  const tab=el('div','tab'+(t.id===state.active?' active':''));tab.append(el('span','foot-l'),el('span','foot-r'));
  let fav;if(t.loading)fav=el('span','spin');else if(internal(t.url)){fav=el('span','fav logo');fav.append(svg('i-logo'));}else{const h=host(t.url);fav=el('span','fav',(h[0]||'•'));fav.style.background=color(h);}
  const title=el('button','title',t.title||'New tab');title.title=t.title||'';title.setAttribute('aria-label','Tab: '+(t.title||'New tab'));title.addEventListener('click',()=>void run('select',t.id));
  tab.append(fav,title);if(t.blocked>0){const c=el('span','count',t.blocked>99?'99+':String(t.blocked));c.title=plural(t.blocked,'ad or tracker','ads and trackers')+' blocked';tab.append(c);}
  const close=el('button','close');close.append(svg('i-close'));close.title='Close tab (Ctrl+W)';close.setAttribute('aria-label','Close tab: '+(t.title||'New tab'));close.addEventListener('click',e=>{e.stopPropagation();void run('close',t.id);});
  tab.addEventListener('mousedown',e=>{if(e.button===1){e.preventDefault();void run('close',t.id);}});tab.append(close);nav.append(tab);}}

const WHY={video:'Video ad stopped','video-missed':'Video ad got through',ad:'Ad blocked',tracker:'Tracker blocked',cookie:'Cross-site cookie removed',insecure:'Unencrypted request stopped',permission:'Permission request denied'};
const PROTECTED={video:'skipped the ad break','video-missed':'YouTube served it in a way the filters could not remove yet',ad:'kept an ad from loading',tracker:'stopped it from tracking you',cookie:'stops tracking you across sites',insecure:'protects against snooping',permission:'kept your device private'};
const ICON={video:'i-video','video-missed':'i-video',ad:'i-ad',tracker:'i-eye',cookie:'i-cookie',insecure:'i-unlock',permission:'i-hand'};
const TYPE={mainFrame:'page',subFrame:'frame',stylesheet:'style',script:'script',image:'image',font:'font',object:'plugin',xhr:'data request',ping:'ping',cspReport:'report',media:'media',webSocket:'web socket',other:'request'};
const group=k=>k==='insecure'||k==='permission'?'other':k==='video-missed'?'video':k;
function describe(item){if(item.kind==='video')return item.detail==='youtube'?plural(item.count,'ad break','ad breaks')+' removed from YouTube videos · '+PROTECTED.video:(item.detail==='player-stub'?'Video-ad player replaced':'Video-ad request blocked')+' · '+PROTECTED.video;
  if(item.kind==='video-missed')return plural(item.count,'video','videos')+' still showed an ad · '+PROTECTED['video-missed'];
  const label=item.kind==='ad'&&!state.classified?'Ad or tracker blocked':WHY[item.kind];
  let detail='';if(item.kind==='ad'||item.kind==='tracker')detail=TYPE[item.detail]||'';else if(item.kind==='cookie')detail=item.detail==='set'?'refused':'not sent';else if(item.kind==='permission')detail=item.detail;else if(item.kind==='insecure')detail=item.detail;
  return label+(detail?' ('+detail+')':'')+' · '+PROTECTED[item.kind];}
function renderProtect(){if(!state||$('protect').hidden)return;const t=active(),r=state.report||{ads:0,trackers:0,cookies:0,insecure:0,permissions:0,videos:0,videoMissed:0,items:[]};
  const site=internal(t?.url)?'Start page':host(t?.url),blocked=r.ads+r.trackers+r.videos,paused=state.paused;
  $('pp-site').textContent=site;$('pp-toggle').setAttribute('aria-checked',String(!paused));$('pp-toggle').disabled=internal(t?.url);
  $('pp-badge').classList.toggle('off',paused);$('pp-badge-icon').setAttribute('href',paused?'#i-shield-off':'#i-shield');
  $('protect-title').textContent=paused?'Blocking paused':'Protections on';
  $('pp-summary').textContent=paused?'Ad and tracker blocking is paused on '+site+' until this session ends. Cookies, HTTPS-only and permission protections stay on.'
    :blocked+r.cookies+r.insecure+r.permissions===0?'Nothing needed blocking on this page so far. Protection stays on as you browse.'
    :'On this page ToolsKo Browser blocked '+(r.videos?plural(r.videos,'video ad','video ads')+', ':'')+plural(r.ads,'ad','ads')+' and '+plural(r.trackers,'tracker','trackers')+(r.cookies?', and removed '+plural(r.cookies,'cross-site cookie','cross-site cookies'):'')+'.';
  $('st-ad').textContent=r.ads;$('st-video').textContent=r.videos;
  $('pp-missed').hidden=paused||!r.videoMissed;$('pp-missed').textContent=r.videoMissed?plural(r.videoMissed,'video','videos')+' on this page still showed an ad. YouTube changes its ads often; the next ToolsKo Browser update brings newer filters.':'';$('st-tracker').textContent=r.trackers;$('st-cookie').textContent=r.cookies;$('st-other').textContent=r.insecure+r.permissions;
  const list=$('pp-list');list.replaceChildren();const items=r.items.filter(i=>filter==='all'||group(i.kind)===filter);
  if(!items.length){const li=el('li','empty');li.append(svg('i-shield'),el('span','',filter==='all'?'Nothing blocked on this page yet.':'Nothing in this group on this page.'));list.append(li);}
  for(const i of items){const li=el('li'),k=el('span','kind k-'+(i.kind==='video-missed'?'missed':group(i.kind)));k.append(svg(ICON[i.kind]));const what=el('div','what');what.append(el('div','host',i.host),el('div','why',describe(i)));li.append(k,what);if(i.count>1)li.append(el('span','times',i.count+'×'));li.title=i.host;list.append(li);}
  const c=state.counts;$('pp-session').textContent='This session: '+(c.videos?plural(c.videos,'video ad','video ads')+', ':'')+plural(c.ads,'ad','ads')+', '+plural(c.trackers,'tracker','trackers')+', '+plural(c.cookies,'cookie','cookies')+'.';}

function renderDownloads(){const list=$('download-list');list.replaceChildren();$('dl-dot').hidden=!state.downloads.some(d=>d.state==='progressing');
  if(!state.downloads.length){list.append(el('li','empty','No downloads in this session.'));return;}
  for(const d of state.downloads){const li=el('li'),text=el('div','dl-text');text.append(el('strong','',d.name));const mb=n=>(n/1024/1024).toFixed(1)+' MB';
    const status={progressing:'Downloading',completed:'Saved',cancelled:'Cancelled',interrupted:'Interrupted'}[d.state]||d.state;
    text.append(el('div','download-note',status+' · '+mb(d.received)+(d.total?' of '+mb(d.total):'')));
    if(d.state==='progressing'&&d.total){const track=el('div','bar-track'),fill=el('div','bar-fill');fill.style.width=Math.min(100,d.received/d.total*100)+'%';track.append(fill);text.append(track);}
    li.append(text);if(d.state==='completed'){const b=el('button','','Show in folder');b.addEventListener('click',()=>void run('folder',d.id));li.append(b);}else if(d.state==='progressing'){const b=el('button','','Cancel');b.addEventListener('click',()=>void run('cancel-download',d.id));li.append(b);}list.append(li);}}

window.toolsko.subscribe(data=>{state=data;const t=active();renderTabs();renderAddress();
  $('back').disabled=!data.canBack;$('forward').disabled=!data.canForward;
  $('reload-icon').setAttribute('href',t?.loading?'#i-stop':'#i-reload');$('reload').title=t?.loading?'Stop loading':'Reload (Ctrl+R)';$('reload').setAttribute('aria-label',t?.loading?'Stop':'Reload');
  const r=data.report,blocked=r?r.ads+r.trackers+(r.videos||0):0;$('blocked').textContent=blocked>999?'999+':String(blocked);
  $('shield').classList.toggle('paused',data.paused);$('shield-icon').setAttribute('href',data.paused?'#i-shield-off':'#i-shield');
  $('shield').title=data.paused?'Blocking paused on this site · click for details':blocked?plural(blocked,'ad or tracker','ads and trackers')+' blocked on this page · click to see the list':'Ad and tracker blocking is on · click for details';
  $('infobar').hidden=!(t?.error||data.popup);$('notice').textContent=t?.error||(data.popup?'This site tried to open a pop-up window.':'');$('popup').hidden=!data.popup;$('dismiss').hidden=!t?.error;
  $('version').textContent=data.version;
  $('filters-date').textContent='Bundled filters: '+new Date(data.filtersDate).toLocaleDateString()+'. Filter rules run locally in each page; nothing is downloaded at runtime and no page can call into the browser. ToolsKo Browser '+data.version+'.';
  renderDownloads();renderProtect();});
void run('state');
