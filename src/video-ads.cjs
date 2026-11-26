'use strict';
// Video-ad helpers shared by the Windows main process and the filter build (the Android extension carries a copy in
// background.js / video-isolated.js; test/video-ads.cjs checks that the copies agree).
//
// What ToolsKo counts as a "video ad" in the Protections panel:
//  1. YouTube ad breaks that were in the player's ad schedule for the video being watched and were removed by the
//     bundled uBlock Origin scriptlets before the player read them. If the player still enters ad mode for that video,
//     it is reported as "got through" instead, never as removed.
//  2. Blocked requests for video-ad players and ad tags on other sites (Google IMA SDK, VAST/VMAP ad calls, known
//     video-ad servers). These are network blocks by EasyList / uBlock filters, relabelled only.

const VIDEO_HOSTS = ['www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'tv.youtube.com', 'www.youtube-nocookie.com', 'youtubekids.com', 'www.youtubekids.com'];

const VIDEO_AD_PATTERNS = [
  /^https:\/\/imasdk\.googleapis\.com\//i,                                                     // Google IMA video-ad SDK
  /^https:\/\/(?:[\w-]+\.)*doubleclick\.net\/gampad\/(?:live\/)?ads\?[^#]*(?:output=(?:xml_)?va(?:st|map)|output=vmap|[?&]env=(?:vp|instream)|[?&]ad_type=video|[?&]vpos=)/i,
  /^https:\/\/(?:[\w-]+\.)*(?:fwmrm\.net|spotxchange\.com|spotx\.tv|springserve\.com|innovid\.com|tremorhub\.com|stickyadstv\.com|aniview\.com|vidazoo\.com|connatix\.com|primis\.tech|playwire\.com)\//i,
  /^https:\/\/[^/?#]+[^?#]*(?:\/vast\/|\/vmap\/|[/_.-]vast\d?\.xml|[/_.-]vmap\.xml|\/vpaid[/_.-])/i,
];
function isVideoAdRequest(url, type) {
  if (typeof url !== 'string' || url.length > 8192) return false;
  if (VIDEO_AD_PATTERNS.some(r => r.test(url))) return true;
  return type === 'media' || type === 'Media';
}

// MAIN-world code for YouTube pages. It must run BEFORE the uBlock scriptlets so its fetch/XHR hooks sit underneath
// theirs and see YouTube's original response. It only reads; it never changes what the page receives.
// It reports through a DOM event that the isolated-world bridge (Electron preload / Gecko content script) forwards.
function counterSource() {
  return `(()=>{try{
const EV='toolsko-video-ad',scheduled=new Map(),sent=new Set(),shown=new Set();
const emit=m=>{try{document.dispatchEvent(new CustomEvent(EV,{detail:JSON.stringify(m)}));}catch(e){}};
const count=t=>{if(typeof t!=='string'||t.length<50)return;const ids=t.match(/videoDetails\\W{1,12}videoId\\W{1,12}([\\w-]{11})/);if(!ids)return;
  let n=(t.match(/adPlacementRenderer/g)||[]).length;if(!n)n=(t.match(/adSlotRenderer/g)||[]).length;if(!n&&/playerAds/.test(t))n=1;
  if(n>0&&n<100)scheduled.set(ids[1],Math.max(scheduled.get(ids[1])||0,n));};
const current=()=>{const u=new URL(location.href);const v=u.searchParams.get('v');if(v)return v;const m=u.pathname.match(/^\\/(?:shorts|embed|live)\\/([\\w-]{11})/);return m?m[1]:null;};
const P=/\\/youtubei\\/v1\\/(?:player|get_watch|reel\\/reel_watch_sequence)|\\/watch\\?|\\/playlist\\?/;
const of=window.fetch;
if(of)window.fetch=new Proxy(of,{apply(f,self,args){const p=Reflect.apply(f,self,args);try{const a=args[0],url=typeof a==='string'?a:(a&&a.url)||'';if(P.test(url))p.then(r=>r.clone().text()).then(count).catch(()=>{});}catch(e){}return p;}});
const X=XMLHttpRequest.prototype,xo=X.open,rt=Object.getOwnPropertyDescriptor(X,'responseText');
X.open=new Proxy(xo,{apply(f,self,args){try{if(P.test(String(args[1]||'')))self.addEventListener('load',()=>{try{count(rt.get.call(self));}catch(e){}});}catch(e){}return Reflect.apply(f,self,args);}});
const scan=()=>{try{for(const s of document.scripts)if(!s.src&&s.text.indexOf('ytInitialPlayerResponse')>=0)count(s.text);}catch(e){}};
document.addEventListener('DOMContentLoaded',scan,{once:true});
setInterval(()=>{const v=current();if(!v)return;const p=document.getElementById('movie_player');
  if(p&&p.classList.contains('ad-showing')&&!shown.has(v)){shown.add(v);emit({type:'shown',vid:v});}
  const n=scheduled.get(v);if(n&&!sent.has(v)){sent.add(v);emit({type:'removed',vid:v,n});}},1000);
}catch(e){}})();`;
}

module.exports = { VIDEO_HOSTS, VIDEO_AD_PATTERNS, isVideoAdRequest, counterSource };
