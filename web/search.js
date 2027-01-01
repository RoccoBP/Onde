(function () {
  'use strict';
  if (window.top !== window || window.__onde || location.hostname !== 'www.youtube.com') return;
  window.__onde = true;
  const post = (m) => { try { window.chrome.webview.postMessage(JSON.stringify(m)); } catch (_) {} };
  const ROW = 'ytd-video-renderer,yt-lockup-view-model,ytd-rich-item-renderer,ytd-playlist-video-renderer,ytd-grid-video-renderer,ytd-compact-video-renderer,ytm-shorts-lockup-view-model,ytd-playlist-panel-video-renderer';
  let lists = [];
  let theme = null;

  const CSS = `
#masthead-container,ytd-mini-guide-renderer,tp-yt-app-drawer,#guide,ytd-miniplayer,ytd-popup-container ytd-video-preview,#video-preview,ytd-video-preview{display:none!important}
ytd-app{--ytd-masthead-height:0px!important;--ytd-toolbar-height:0px!important}
ytd-page-manager{margin-top:0!important;margin-left:0!important}
#page-manager.ytd-app{margin-top:0!important;margin-left:0!important}
#chips-wrapper{top:0!important;left:0!important;width:100%!important}
html{font-size:10px!important;scrollbar-color:var(--ta-line) transparent;scrollbar-width:thin}
html,ytd-app{background:var(--ta-bg)!important}
ytd-search ytd-two-column-search-results-renderer,ytd-search #container.ytd-search{max-width:980px!important;padding:0 20px!important}
ytd-search ytd-video-renderer{margin:0!important;padding:8px 10px!important;border-radius:10px}
ytd-search ytd-video-renderer:hover{background:var(--ta-hover)}
ytd-search ytd-video-renderer ytd-thumbnail.ytd-video-renderer{min-width:168px!important;max-width:168px!important;margin-right:14px!important}
ytd-search ytd-video-renderer .metadata-snippet-container,ytd-search ytd-video-renderer .metadata-snippet-container-one-line,ytd-search ytd-video-renderer #expandable-metadata,ytd-search ytd-video-renderer #menu{display:none!important}
ytd-search ytd-video-renderer #video-title{font-size:1.5rem!important;line-height:2.1rem!important;max-height:4.2rem!important}
ytd-search ytd-video-renderer .title-and-badge{padding-right:52px}
ytd-search ytd-video-renderer #channel-info{padding:4px 0!important}
ytd-search ytd-item-section-renderer>#contents>yt-lockup-view-model{display:block;margin:0!important;padding:8px 10px!important;border-radius:10px;box-sizing:border-box}
ytd-search ytd-item-section-renderer>#contents>yt-lockup-view-model:hover{background:var(--ta-hover)}
ytd-search ytd-item-section-renderer>#contents>yt-lockup-view-model .ytLockupViewModelContentImage{flex:0 0 168px!important;width:168px!important;max-width:168px!important;min-width:0!important;margin-right:14px!important}
ytd-search ytd-item-section-renderer>#contents>yt-lockup-view-model h3,ytd-search ytd-item-section-renderer>#contents>yt-lockup-view-model h3 *{font-size:1.5rem!important;line-height:2.1rem!important}
ytd-search ytd-item-section-renderer>#contents>yt-lockup-view-model button-view-model{display:none!important}
.ta-add{position:absolute;right:12px;top:50%;width:36px;height:36px;margin-top:-18px;border:0;border-radius:50%;background:var(--ta-raised);color:var(--ta-text);font:400 22px/34px "Segoe UI",sans-serif;cursor:pointer;opacity:0;z-index:5;padding:0}
.ta-host:hover>.ta-add,.ta-add:focus-visible,.ta-add[aria-expanded=true]{opacity:1}
.ta-add:hover{background:var(--ta-accent);color:var(--ta-on)}
.ta-add:focus-visible{outline:2px solid var(--ta-accent);outline-offset:2px}
yt-lockup-view-model>.ta-add,ytd-rich-item-renderer>.ta-add,ytm-shorts-lockup-view-model>.ta-add{top:8px;right:8px;margin-top:0}
.ta-now{background:var(--ta-hover)!important;box-shadow:inset 3px 0 0 var(--ta-accent)}
#ta-menu{position:fixed;z-index:2147483600;width:250px;max-height:340px;overflow:auto;background:var(--ta-raised);color:var(--ta-text);border:1px solid var(--ta-line);border-radius:12px;padding:6px;box-shadow:0 14px 40px rgba(0,0,0,.45);font:400 14px/20px "Segoe UI Variable Text","Segoe UI",sans-serif}
#ta-menu button{display:block;width:100%;text-align:left;border:0;background:none;color:inherit;font:inherit;padding:9px 12px;border-radius:8px;cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#ta-menu button:hover,#ta-menu button:focus-visible{background:var(--ta-hover);outline:none}
#ta-menu .ta-new{color:var(--ta-accent);font-weight:600}
@media (prefers-reduced-motion:no-preference){.ta-add{transition:opacity .12s}}`;

  function style(id, text) {
    let s = document.getElementById(id);
    if (!s) { s = document.createElement('style'); s.id = id; (document.head || document.documentElement).append(s); }
    if (s.textContent !== text) s.textContent = text;
  }
  function paint() {
    if (!document.documentElement) return;
    style('ta-css', CSS);
    if (!theme) return;
    const t = theme, v = '--yt-sys-color-baseline--';
    document.documentElement.toggleAttribute('dark', !t.light);
    style('ta-theme', `html{--ta-bg:${t.bg};--ta-text:${t.text};--ta-raised:${t.raised};--ta-hover:${t.hover};--ta-line:${t.line};--ta-accent:${t.accent};--ta-on:${t.on}}
html,html[dark],[dark]{${v}base-background:${t.bg}!important;${v}raised-background:${t.raised}!important;${v}menu-background:${t.raised}!important;${v}surface-container:${t.raised}!important;${v}text-primary:${t.text}!important;${v}text-secondary:${t.muted}!important;${v}call-to-action:${t.accent}!important;${v}additive-background:${t.hover}!important;${v}outline:${t.line}!important}
#video-title,#video-title yt-formatted-string{color:${t.text}!important}`);
  }

  const idOf = (href) => {
    try {
      const u = new URL(href, location.href);
      if (!/(^|\.)youtube\.com$/.test(u.hostname)) return null;
      const id = u.pathname === '/watch' ? u.searchParams.get('v') : (/^\/shorts\/([\w-]{11})/.exec(u.pathname) || [])[1];
      return /^[\w-]{11}$/.test(id || '') ? id : null;
    } catch (_) { return null; }
  };
  const text = (e) => (e && (e.getAttribute && e.getAttribute('title') || e.textContent) || '').replace(/\s+/g, ' ').trim();
  function trackOf(row, link) {
    const a = link || [...row.querySelectorAll('a[href]')].find((x) => idOf(x.href));
    const id = a && idOf(a.href);
    if (!id) return null;
    const d = row && row.data && row.data.videoId === id ? row.data : null;
    const runs = (x) => ((x && x.runs) || []).map((r) => r.text).join('') || (x && x.simpleText) || '';
    let title = d ? runs(d.title) : '', author = d ? runs(d.ownerText || d.shortBylineText) : '', len = d ? runs(d.lengthText) : '';
    if (row && !d) {
      title = text(row.querySelector('#video-title,h3 a,h3'));
      author = text([...row.querySelectorAll('a[href^="/@"],a[href^="/channel/"]')].find((x) => text(x)));
      len = ((row.querySelector('badge-shape,.ytBadgeShapeText,ytd-thumbnail-overlay-time-status-renderer') || {}).textContent || '').trim();
    }
    const m = /^(?:(\d+):)?(\d{1,2}):(\d{2})$/.exec(len || '');
    return { id, title: title || text(a), author, len: m ? (+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3]) : 0 };
  }
  const isMix = (href) => { try { return new URL(href, location.href).searchParams.has('list'); } catch (_) { return false; } };

  document.addEventListener('click', (e) => {
    if (e.button !== 0 || !(e.target instanceof Element)) return;
    if (e.target.closest('#ta-menu,.ta-add')) return;
    closeMenu();
    const a = e.target.closest('a[href]');
    if (!a) {
      const row = e.target.closest('ytd-video-renderer');
      const t = row && !e.target.closest('button,yt-chip-cloud-renderer,tp-yt-paper-button') && trackOf(row);
      if (t) { e.preventDefault(); e.stopImmediatePropagation(); post({ t: 'pick', track: t }); }
      return;
    }
    if (!idOf(a.href)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const row = a.closest(ROW);
    const track = trackOf(row || a, a);
    if (track) post({ t: 'pick', track, list: isMix(a.href) });
  }, true);

  for (const type of ['mouseenter', 'mouseover', 'pointerenter', 'mousemove', 'focusin']) {
    window.addEventListener(type, (e) => {
      if (e.target instanceof Element && e.target.closest('ytd-thumbnail,yt-thumbnail-view-model,ytd-rich-item-renderer,ytm-shorts-lockup-view-model')) e.stopImmediatePropagation();
    }, true);
  }

  let menu = null, opener = null;
  function closeMenu() {
    if (menu) menu.remove();
    if (opener) opener.setAttribute('aria-expanded', 'false');
    menu = opener = null;
  }
  function openMenu(button, track) {
    closeMenu();
    menu = document.createElement('div');
    menu.id = 'ta-menu';
    menu.setAttribute('role', 'menu');
    const item = (label, cls, fn) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.setAttribute('role', 'menuitem');
      if (cls) b.className = cls;
      b.addEventListener('click', () => { fn(); closeMenu(); });
      menu.append(b);
    };
    item('New playlist', 'ta-new', () => post({ t: 'add', track, list: null }));
    for (const l of lists) item(l.name, '', () => post({ t: 'add', track, list: l.id }));
    document.body.append(menu);
    const r = button.getBoundingClientRect(), h = menu.offsetHeight;
    menu.style.left = Math.max(8, Math.min(innerWidth - 262, r.right - 250)) + 'px';
    menu.style.top = Math.max(8, Math.min(innerHeight - h - 8, r.bottom + h + 14 > innerHeight ? r.top - h - 6 : r.bottom + 6)) + 'px';
    opener = button;
    button.setAttribute('aria-expanded', 'true');
    menu.querySelector('button').focus();
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && menu) { const b = opener; closeMenu(); if (b) b.focus(); return; }
    if (menu && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      const all = [...menu.querySelectorAll('button')], i = all.indexOf(document.activeElement);
      all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length].focus();
      e.preventDefault();
      return;
    }
    const typing = e.target instanceof Element && e.target.closest('input,textarea,[contenteditable]');
    if (typing) return;
    if (e.key === ' ' && !(e.target instanceof Element && e.target.closest('button,a'))) { e.preventDefault(); e.stopImmediatePropagation(); post({ t: 'key', key: 'space' }); }
    if (e.ctrlKey && (e.key === 'k' || e.key === 'f' || e.key === 'l')) { e.preventDefault(); e.stopImmediatePropagation(); post({ t: 'key', key: 'search' }); }
  }, true);
  window.addEventListener('scroll', () => closeMenu(), { passive: true, capture: true });

  let nowId = '';
  function decorate() {
    paint();
    for (const row of document.querySelectorAll(ROW)) {
      if (row.parentElement && row.parentElement.closest(ROW)) continue;
      const a = [...row.querySelectorAll('a[href*="/watch?"],a[href*="/shorts/"]')].find((x) => idOf(x.href));
      const id = a && idOf(a.href);
      row.classList.toggle('ta-now', !!id && id === nowId);
      let b = row.querySelector(':scope > .ta-add');
      if (!id || isMix(a.href) && row.matches('yt-lockup-view-model')) { if (b) b.remove(); continue; }
      if (b) continue;
      row.classList.add('ta-host');
      if (getComputedStyle(row).position === 'static') row.style.position = 'relative';
      b = document.createElement('button');
      b.className = 'ta-add';
      b.textContent = '+';
      b.title = 'Add to playlist';
      b.setAttribute('aria-label', 'Add to playlist');
      b.setAttribute('aria-expanded', 'false');
      b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); if (opener === b) return closeMenu(); const t = trackOf(row); if (t) openMenu(b, t); });
      row.append(b);
    }
  }
  let queued = false;
  const later = () => { if (!queued) { queued = true; setTimeout(() => { queued = false; decorate(); }, 120); } };

  function search(q) {
    const app = document.querySelector('ytd-app');
    if (!app || !customElements.get('ytd-search') && !document.querySelector('ytd-browse,ytd-search')) return false;
    app.dispatchEvent(new CustomEvent('yt-navigate', { bubbles: true, composed: true, detail: { endpoint: {
      commandMetadata: { webCommandMetadata: { url: '/results?search_query=' + encodeURIComponent(q), webPageType: 'WEB_PAGE_TYPE_SEARCH', rootVe: 4724 } },
      searchEndpoint: { query: q } } } }));
    window.scrollTo(0, 0);
    return true;
  }
  window.chrome.webview.addEventListener('message', (e) => {
    const m = e.data || {};
    if (m.c === 'search') { if (!search(m.q)) location.href = '/results?search_query=' + encodeURIComponent(m.q); }
    else if (m.c === 'lists') lists = m.lists;
    else if (m.c === 'theme') { theme = m.theme; paint(); }
    else if (m.c === 'now') { nowId = m.id || ''; later(); }
    else if (m.c === 'back') history.back();
  });
  document.addEventListener('yt-navigate-finish', () => {
    if (/^\/(watch|shorts)/.test(location.pathname)) {
      for (const v of document.querySelectorAll('video')) v.pause();
      const id = idOf(location.href);
      history.back();
      if (id) post({ t: 'pick', track: { id, title: '', author: '', len: 0 } });
      return;
    }
    post({ t: 'page', path: location.pathname, q: new URLSearchParams(location.search).get('search_query') || '' });
    later();
  });
  const start = () => { paint(); new MutationObserver(later).observe(document.body, { childList: true, subtree: true }); later(); };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  paint();
  post({ t: 'loaded', site: 'search' });
})();
