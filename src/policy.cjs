'use strict';
const path=require('node:path');
const {getDomain}=require('tldts-experimental');
const INTERNAL='toolsko://app/';
function allowedURL(value,testing=false){try{const u=new URL(value);if(u.username||u.password)return false;if(u.protocol==='https:')return true;return testing&&u.protocol==='http:'&&['127.0.0.1','localhost','publisher.test','other.test','tracker.test'].includes(u.hostname);}catch{return false;}}
function address(value){const raw=String(value||'').trim();if(!raw||raw.length>4096)throw Error('Enter a website or search, up to 4,096 characters.');if(raw==='toolsko://app/'||raw==='toolsko://app/start.html')return INTERNAL+'start.html';
  if(/^[a-z][a-z\d+.-]*:/i.test(raw)&&!/^https?:/i.test(raw)&&! /^[\w.-]+:\d+(?:[/?#].*)?$/.test(raw))throw Error('This browser opens HTTPS websites, not files or external applications.');
  if(/^https?:\/\//i.test(raw)){const u=new URL(raw);if(u.username||u.password)throw Error('Links containing login credentials are not allowed.');if(u.protocol==='http:')u.protocol='https:';return u.toString();}
  if(!/\s/.test(raw)&&(/^(?:localhost|[\p{L}\p{N}.-]+\.[\p{L}\p{N}-]+)(?::\d+)?(?:[/?#].*)?$/u.test(raw)||/^\[[a-f\d:]+\]/i.test(raw))){const u=new URL('https://'+raw);if(u.username||u.password)throw Error('Use a normal website address.');return u.toString();}
  return 'https://duckduckgo.com/?q='+encodeURIComponent(raw);
}
function site(value){try{const h=new URL(value).hostname.toLowerCase();return getDomain(h,{allowPrivateDomains:true})||h;}catch{return '';}}
function thirdParty(target,top){const a=site(target),b=site(top);return !!a&&!!b&&a!==b;}
function filename(value){const clean=path.basename(String(value||'download').replace(/\\/g,'/')).replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').replace(/[. ]+$/g,'').slice(0,160);return !clean||/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(clean)?'download-file':clean;}
module.exports={INTERNAL,allowedURL,address,thirdParty,filename};
