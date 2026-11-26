'use strict';
// Runs (sandboxed, isolated world) at the start of every frame in a browsing tab. It exposes nothing to the page.
// 1. Asks the main process synchronously for this frame's bundled filter rules (the main process uses the frame's
//    committed URL, never a URL from the page).
// 2. Applies element-hiding CSS as a user stylesheet and runs the uBlock Origin scriptlets in the page's main world
//    before the page's own scripts (webFrame.executeJavaScript from a preload executes synchronously).
// 3. On YouTube, forwards the local video-ad counter's events to the Protections panel.
// 4. After the page is parsed, asks once more for generic hiding rules that match the page's classes/ids.
const { ipcRenderer, webFrame } = require('electron');
(() => {
  let rules = null;
  try { rules = ipcRenderer.sendSync('toolsko:cosmetics'); } catch { rules = null; }
  if (!rules || typeof rules !== 'object' || !rules.on) return;
  if (typeof rules.css === 'string' && rules.css) { try { webFrame.insertCSS(rules.css, { cssOrigin: 'user' }); } catch { /* page still filtered by network rules */ } }
  if (typeof rules.code === 'string' && rules.code) { try { webFrame.executeJavaScript(rules.code); } catch { /* scriptlets unavailable on this frame */ } }
  if (rules.video) {
    let sent = 0;
    document.addEventListener('toolsko-video-ad', event => {
      if (++sent > 200) return;
      try { const m = JSON.parse(String(event.detail)); if (m && (m.type === 'removed' || m.type === 'shown') && /^[\w-]{11}$/.test(m.vid)) ipcRenderer.send('toolsko:video-ad', { type: m.type, vid: m.vid, n: Math.max(0, Math.min(99, m.n | 0)) }); } catch { /* ignore malformed */ }
    }, true);
  }
  if (rules.generic) {
    const ask = () => {
      try {
        const classes = new Set(), ids = new Set(), hrefs = new Set();
        for (const el of document.querySelectorAll('[class],[id],a[href]')) {
          if (classes.size + ids.size + hrefs.size > 6000) break;
          if (el.id) ids.add(el.id);
          if (el.classList) for (const c of el.classList) classes.add(c);
          if (el.tagName === 'A' && el.href) hrefs.add(el.href);
        }
        ipcRenderer.invoke('toolsko:cosmetics-dom', { classes: [...classes].slice(0, 4000), ids: [...ids].slice(0, 2000), hrefs: [...hrefs].slice(0, 1000) })
          .then(css => { if (typeof css === 'string' && css) webFrame.insertCSS(css, { cssOrigin: 'user' }); }).catch(() => {});
      } catch { /* best effort */ }
    };
    const later = () => { ask(); setTimeout(ask, 3000); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', later, { once: true }); else later();
  }
})();
