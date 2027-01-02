(function () {
  'use strict';
  if (window.top !== window || window.__onde) return;
  const host = location.hostname;
  const MUSIC = host === 'music.youtube.com';
  if (!MUSIC && host !== 'www.youtube.com') return;
  window.__onde = true;
  const port = window.chrome.webview;

  const HIGH = { 141: 1, 774: 1 };
  const NAMES = { 774: 'Opus', 251: 'Opus', 250: 'Opus', 249: 'Opus', 141: 'AAC', 140: 'AAC', 139: 'AAC' };
  const post = (m) => { try { port.postMessage(JSON.stringify(m)); } catch (_) {} };
  const now = () => performance.now();
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  let allowAac = false;
  if (window.MediaSource && MediaSource.isTypeSupported) {
    const real = MediaSource.isTypeSupported.bind(MediaSource);
    MediaSource.isTypeSupported = (t) => !(!allowAac && /^\s*audio\/mp4\b/i.test(t)) && real(t);
  }

  if (window.MediaSession && MediaSession.prototype.setActionHandler) {
    const set = MediaSession.prototype.setActionHandler;
    const own = { nexttrack: 'next', previoustrack: 'prev' };
    MediaSession.prototype.setActionHandler = function (action, fn) {
      if (own[action]) return set.call(this, action, () => post({ t: 'media', action: own[action] }));
      return set.call(this, action, fn);
    };
  }

  const player = () => {
    const p = document.getElementById('movie_player');
    return p && typeof p.getPlayerState === 'function' && typeof p.getStatsForNerds === 'function' ? p : null;
  };
  const video = () => document.querySelector('#movie_player video');
  const cfg = (k) => { try { return window.ytcfg && window.ytcfg.get(k); } catch (_) { return undefined; } };
  let queue = null;
  const queueEl = () => { if (!queue || !queue.queue) queue = document.querySelector('ytmusic-player-queue'); return queue; };
  function lean() {
    const q = document.querySelector('ytmusic-player-queue');
    if (q && q.queue && q.queue.store && q.queue.store.store) { queue = q; q.remove(); }
    for (const e of document.querySelectorAll('ytmusic-browse-response,ytmusic-guide-renderer')) e.remove();
  }
  const queueState = () => { try { return queueEl().queue.store.store.getState().queue; } catch (_) { return null; } };

  const STAGE = `html,body{background:#000!important;overflow:hidden!important}
body *{visibility:hidden!important}
#player-page,ytmusic-player-page{transform:none!important;will-change:auto!important;position:fixed!important;inset:0!important;transition:none!important;animation:none!important;contain:none!important}
#movie_player{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;z-index:2147483000!important;background:#000!important}
#movie_player .html5-video-container{position:absolute!important;inset:0!important;width:100%!important;height:100%!important;visibility:visible!important}
#movie_player.ad-showing .video-ads,#movie_player.ad-showing .video-ads *{visibility:visible!important}
#movie_player video{visibility:visible!important;position:absolute!important;left:0!important;top:0!important;width:100%!important;height:100%!important;object-fit:contain!important;transform:none!important}`;
  const LEAN = MUSIC ? '\nytmusic-nav-bar,#guide,ytmusic-player-bar,#side-panel{display:none!important}' : '';
  let picture = 'off';
  function applyStage() {
    let s = document.getElementById('onde-stage');
    if (!s) {
      s = document.createElement('style');
      s.id = 'onde-stage';
      (document.head || document.documentElement).append(s);
    }
    const text = STAGE + LEAN;
    if (s.textContent !== text) s.textContent = text;
  }
  const LEVEL = { off: 'small', small: 'medium', large: 'hd1080' };
  let levelSet = '';
  function applyPicture() {
    const p = player();
    if (!p || picture === levelSet) return;
    try { p.setPlaybackQualityRange(LEVEL[picture], LEVEL[picture]); levelSet = picture; } catch (_) {}
  }

  let lastReq = 0;
  let job = 0;
  let want = new Set();
  let playing = null;
  let volume = 100;
  let ended = false;

  function holdAutoplay() {
    const q = MUSIC && queueState();
    if (q && q.autoplay) try { queueEl().dispatch({ type: 'SET_AUTOPLAY_ENABLED', payload: false }); } catch (_) {}
  }

  const apiOf = () => { const el = document.querySelector('ytmusic-player') || {}; return [el.playerApi, el.inst && el.inst.playerApi, el.polymerController && el.polymerController.playerApi].find((a) => a && typeof a.loadVideoByPlayerVars === 'function' && typeof a.preloadVideoByPlayerVars === 'function'); };

  let from = 0;
  function holdStart() {
    const api = apiOf();
    if (!api || api.ondeStart) return;
    const load = api.loadVideoByPlayerVars;
    api.loadVideoByPlayerVars = function (vars, ...rest) {
      if (vars && want.has(vars.video_id)) vars.start = from;
      return load.call(this, vars, ...rest);
    };
    api.ondeStart = true;
  }
  const startsLate = () => { const v = video(); return !!v && (v.played.length ? v.played.start(0) : v.currentTime) > 0.25; };

  function prepare() {
    const p = player();
    if (!p) return false;
    if (MUSIC) {
      if (!queueEl() || !window.ytcfg) return false;
      window.ytcfg.set('AUDIO_QUALITY', 'AUDIO_QUALITY_HIGH');
      holdAutoplay();
      holdStart();
    } else {
      if (!document.querySelector('ytd-app')) return false;
      try { if (p.getDrcUserPreference() !== 0) p.setDrcUserPreference(0); } catch (_) {}
    }
    try { p.unMute(); p.setVolume(volume); } catch (_) {}
    applyPicture();
    return true;
  }

  function go(id) {
    const endpoint = MUSIC ? { watchEndpoint: { videoId: id } }
      : { commandMetadata: { webCommandMetadata: { url: '/watch?v=' + id, webPageType: 'WEB_PAGE_TYPE_WATCH', rootVe: 3832 } }, watchEndpoint: { videoId: id } };
    document.querySelector(MUSIC ? 'ytmusic-app' : 'ytd-app')
      .dispatchEvent(new CustomEvent('yt-navigate', { bubbles: true, composed: true, detail: { endpoint } }));
  }

  const formats = () => {
    try {
      return (player().getPlayerResponse().streamingData.adaptiveFormats || [])
        .filter((f) => /^audio\//.test(f.mimeType) && !f.isDrc);
    } catch (_) { return []; }
  };
  const offersHigh = () => formats().some((f) => HIGH[f.itag]);
  const offersOpus = () => formats().some((f) => /opus/.test(f.mimeType));
  const isSong = () => { try { return player().getPlayerResponse().videoDetails.musicVideoType === 'MUSIC_VIDEO_TYPE_ATV'; } catch (_) { return false; } };
  const isBest = () => offersHigh() || !cfg('IS_SUBSCRIBER') && isSong();
  const isGood = () => offersHigh() || !cfg('IS_SUBSCRIBER') && offersOpus();

  let adLeft = -1, adSkip = false, adPaused = false;
  const adOn = () => { const p = document.getElementById('movie_player'); return !!p && p.classList.contains('ad-showing'); };
  function tellAd() {
    const on = adOn(), v = video(), left = on ? v && v.duration ? Math.max(0, Math.ceil(v.duration - v.currentTime)) : 0 : -1;
    if (!on) adPaused = false;
    const button = on && document.querySelector('.ytp-ad-skip-button-container,.ytp-skip-ad-button'), skip = !!button && button.offsetWidth > 0;
    if (left === adLeft && skip === adSkip) return on;
    adLeft = left;
    adSkip = skip;
    post({ t: 'ad', req: lastReq, on, left, skip });
    return on;
  }

  function sound() {
    try {
      const m = /([\w.-]+)\s*\((\d+)\)\s*$/.exec(player().getStatsForNerds().codecs || '');
      if (!m) return null;
      const itag = +m[2];
      const f = formats().find((x) => x.itag === itag);
      return {
        itag, codec: NAMES[itag] || m[1],
        kbps: f && f.averageBitrate ? Math.round(f.averageBitrate / 1000) : 0,
        khz: f && f.audioSampleRate ? +f.audioSampleRate / 1000 : 0,
        high: !!HIGH[itag],
      };
    } catch (_) { return null; }
  }

  async function open(id, mine, start) {
    const p = player();
    want = new Set([id]);
    from = start || 0;
    const here = p.getVideoData().video_id === id && [0, 1, 2, 5].includes(p.getPlayerState()) && !p.getVideoData().errorCode;
    if (here) {
      p.seekTo(start || 0, true);
      p.playVideo();
    } else {
      go(id);
    }
    let t0 = now(), kicked = 0, sought = !start, rewinds = here || start ? 3 : 0, rewound = 0;
    while (now() - t0 < 15000) {
      await wait(40);
      if (mine !== job) return 'old';
      const data = p.getVideoData() || {};
      if (data.video_id !== id) continue;
      const r = p.getPlayerResponse();
      if (!r || !r.videoDetails && !r.playabilityStatus) continue;
      if (r.videoDetails && r.videoDetails.videoId !== id) continue;
      const status = r.playabilityStatus && r.playabilityStatus.status;
      if (status && status !== 'OK') {
        try { p.stopVideo(); } catch (_) {}
        return status;
      }
      if (!allowAac && formats().length && !offersOpus()) return 'aac';
      if (tellAd()) {
        t0 = now();
        const v = video();
        if (v && v.paused && !adPaused && now() - kicked > 700) { kicked = now(); p.playVideo(); }
        continue;
      }
      if (rewinds < 3 && !(r.videoDetails && r.videoDetails.isLive) && startsLate()) {
        if (now() - rewound > 400) { rewound = now(); rewinds++; p.seekTo(0, true); }
        continue;
      }
      const state = p.getPlayerState();
      if (state === 1) {
        if (!sought) { p.seekTo(start, true); sought = true; continue; }
        return 'ok';
      }
      const v = video(), full = v && v.paused && v.readyState >= 3;
      if ((state === 2 || state === 5 || state === -1) && now() - t0 > (full ? 200 : 900) && now() - kicked > (full ? 250 : 700)) { kicked = now(); p.playVideo(); }
    }
    return 'timeout';
  }

  async function openAac(id, mine, start) {
    allowAac = true;
    want = new Set([id]);
    player().loadVideoByPlayerVars({ video_id: id, aac_high: !!cfg('IS_SUBSCRIBER'), start: start || 0 });
    await wait(250);
    const result = mine === job ? await open(id, mine, start) : 'old';
    allowAac = false;
    return result;
  }
  async function openAny(id, mine, start) {
    const result = await open(id, mine, start);
    return result === 'aac' ? openAac(id, mine, start) : result;
  }

  const runs = (x) => ((x && x.runs) || []).map((r) => r.text).join('');
  const songOf = (r) => {
    const by = (r.longBylineText || r.shortBylineText || {}).runs || [];
    const artists = by.filter((x) => x.navigationEndpoint && x.navigationEndpoint.browseEndpoint &&
      /^UC/.test(x.navigationEndpoint.browseEndpoint.browseId || '')).map((x) => x.text);
    return { id: r.videoId, title: runs(r.title), author: (artists.length ? artists : by.slice(0, 1).map((x) => x.text)).join(', '),
      artists: artists.length ? artists : by.slice(0, 1).map((x) => x.text), len: window.OndeMatch.seconds(runs(r.lengthText)) };
  };

  function counterpart(id) {
    const q = queueState();
    const item = q && (q.items || []).map((i) => i.playlistPanelVideoWrapperRenderer).find((w) => {
      try { return w.primaryRenderer.playlistPanelVideoRenderer.videoId === id; } catch (_) { return false; }
    });
    const other = item && item.counterpart && item.counterpart[0] && item.counterpart[0].counterpartRenderer &&
      item.counterpart[0].counterpartRenderer.playlistPanelVideoRenderer;
    return other ? window.OndeMatch.panelTrack(other) : null;
  }

  async function betterVersion(id, mine) {
    const d = player().getPlayerResponse().videoDetails || {};
    const clicked = { id, title: d.title, author: String(d.author || '').replace(/ - Topic$/, ''), len: +d.lengthSeconds || 0 };
    for (let i = 0; i < 15 && mine === job; i++) {
      const c = counterpart(id);
      if (c) return Math.abs(c.len - clicked.len) <= 3 ? c : null;
      if (queueState() && (queueState().items || []).length) break;
      await wait(40);
    }
    if (mine !== job || clicked.len > 1200) return null;
    const net = document.querySelector('ytmusic-app').networkManager;
    return window.OndeMatch.findOfficial(clicked, (path, body) => Promise.resolve(net.fetch(path, body)));
  }

  function describe(req, id, extra) {
    const d = (player().getPlayerResponse() || {}).videoDetails || {};
    const q = MUSIC && queueState();
    let song = null;
    try {
      song = songOf((q.items || []).map((i) => i.playlistPanelVideoRenderer || i.playlistPanelVideoWrapperRenderer.primaryRenderer.playlistPanelVideoRenderer)
        .find((r) => r.videoId === d.videoId));
    } catch (_) {}
    const thumbs = (d.thumbnail && d.thumbnail.thumbnails) || [];
    const square = thumbs.filter((t) => t.width && t.width === t.height).pop();
    post(Object.assign({ t: 'track', req, id, playId: d.videoId, title: d.title, author: (song && song.author) || String(d.author || '').replace(/ - Topic$/, ''),
      len: +d.lengthSeconds || Math.round(player().getDuration()) || 0, live: !!d.isLive, art: square ? square.url.replace(/=w\d+-h\d+/, '=w544-h544') : '',
      sound: sound() }, extra));
  }

  const warmed = new Map();
  let opening = 0;
  function warm(id) {
    const p = player(), t = now();
    if (!MUSIC || !p || t - opening < 3000 || t - (warmed.get(id) || -1e9) < 60000 || (p.getVideoData() || {}).video_id === id) return;
    const api = apiOf();
    if (!api) return;
    window.ytcfg.set('AUDIO_QUALITY', 'AUDIO_QUALITY_HIGH');
    api.preloadVideoByPlayerVars({ video_id: id, start: 0, external_list: true, suppress_creator_endscreen: true, aac_high: !!cfg('IS_SUBSCRIBER'), prefer_low_quality_audio: false, csi_timer: 'watch', pause_at_start: false, prefer_gapless: true });
    warmed.set(id, t);
    if (warmed.size > 50) warmed.delete(warmed.keys().next().value);
  }

  async function play(m) {
    const mine = ++job;
    lastReq = m.req;
    warmed.delete(m.alt || m.id);
    opening = now();
    ended = false;
    playing = null;
    post({ t: 'state', req: m.req, s: 'loading' });
    const old = video();
    if (old && !old.paused) old.pause();
    for (let i = 0; i < 500 && !prepare(); i++) {
      await wait(40);
      if (mine !== job) return;
    }
    if (!player()) return post({ t: 'fail', req: m.req, id: m.id, code: 'noplayer' });
    prepare();

    const first = m.alt || m.id;
    let result = await openAny(first, mine, m.start);
    if (result === 'old') return;
    if (result !== 'ok' && m.alt) { result = await openAny(m.id, mine, m.start); if (result === 'old') return; }
    if (result !== 'ok') {
      want = new Set();
      return post({ t: 'fail', req: m.req, id: m.id, code: result });
    }
    let current = player().getVideoData().video_id;

    const f = formats();
    if (f.some((x) => x.itag === 141) && !f.some((x) => x.itag === 774)) {
      result = await openAac(current, mine, m.start);
      if (result === 'old') return;
    }

    let better;
    if (MUSIC && current === m.id && m.look && !isBest()) {
      player().pauseVideo();
      try { better = await Promise.race([betterVersion(m.id, mine), wait(2200).then(() => undefined)]); } catch (_) { better = undefined; }
      if (mine !== job) return;
      if (better) {
        result = await open(better.id, mine, m.start);
        if (result === 'old') return;
        if (result === 'ok' && isGood()) {
          current = better.id;
        } else {
          better = null;
          result = await openAny(m.id, mine, m.start);
          if (result !== 'ok') return;
        }
      } else {
        for (let i = 0; i < 40 && player().getPlayerState() !== 1; i++) {
          if (i % 10 === 0) player().playVideo();
          await wait(40);
          if (mine !== job) return;
        }
      }
    }
    playing = { req: m.req, id: m.id, playId: current };
    opening = 0;
    describe(m.req, m.id, { checked: better !== undefined, alt: current !== m.id ? current : null });
    post({ t: 'state', req: m.req, s: 'playing' });
    lastState = 'playing';
    if (MUSIC && current === m.id) tellSongVersion(m.req, current, mine);
    setTimeout(() => { if (mine === job && playing) post({ t: 'sound', req: m.req, sound: sound() }); }, 6000);
  }

  function similarNow() {
    const out = [];
    if (MUSIC) {
      const q = queueState();
      for (const i of (q && q.automixItems) || []) {
        try {
          const r = i.playlistPanelVideoRenderer || i.playlistPanelVideoWrapperRenderer.primaryRenderer.playlistPanelVideoRenderer;
          const s = songOf(r);
          if (s.id) out.push({ id: s.id, title: s.title, author: s.author, len: s.len });
        } catch (_) {}
      }
    } else {
      (function walk(x) {
        if (!x || typeof x !== 'object') return;
        const l = x.lockupViewModel;
        if (l && l.contentId && /VIDEO/.test(l.contentType || '')) {
          const text = JSON.stringify(l.contentImage || {});
          const len = window.OndeMatch.seconds((/"text":"([\d:]+)"/.exec(text) || [])[1]);
          let title = '', author = '';
          try { title = l.metadata.lockupMetadataViewModel.title.content; } catch (_) {}
          try { author = l.metadata.lockupMetadataViewModel.metadata.contentMetadataViewModel.metadataRows[0].metadataParts[0].text.content; } catch (_) {}
          if (len) out.push({ id: l.contentId, title, author, len });
          return;
        }
        for (const k in x) walk(x[k]);
      })((document.querySelector('ytd-watch-flexy') || {}).data);
      const fit = out.filter((x) => x.len >= 60 && x.len <= 1500);
      if (fit.length) return fit;
    }
    return out;
  }
  async function similar(m) {
    for (let i = 0; i < 50; i++) {
      let items = [];
      try { items = similarNow(); } catch (_) {}
      if (items.length) return post({ t: 'similar', req: m.req, items: items.slice(0, 60) });
      await wait(100);
    }
    post({ t: 'similar', req: m.req, items: [] });
  }

  async function get(m) {
    let data = null;
    for (let i = 0; i < 200 && !(document.querySelector('ytmusic-app') || {}).networkManager; i++) await wait(50);
    try {
      const net = document.querySelector('ytmusic-app').networkManager;
      data = await window.OndeMusic[m.what](m.arg, (path, body) => Promise.resolve(net.fetch(path, body)));
    } catch (_) {}
    post({ t: 'got', n: m.n, data });
  }
  async function tellSongVersion(req, id, mine) {
    for (let i = 0; i < 20 && mine === job; i++) {
      const q = queueState();
      if (q && (q.items || []).length) break;
      await wait(100);
    }
    const c = mine === job && counterpart(id), len = player().getDuration() || 0;
    if (c && c.kind === 'ATV' && Math.abs(c.len - len) > 3) post({ t: 'songversion', req, song: { id: c.id, title: c.title, author: c.artists.join(', '), len: c.len, art: c.art, album: c.album } });
  }

  port.addEventListener('message', (e) => {
    const m = e.data || {};
    const p = player();
    try {
      if (m.c === 'play') play(m).catch(() => post({ t: 'fail', req: m.req, id: m.id, code: 'error' }));
      else if (m.c === 'warm') warm(m.id);
      else if (m.c === 'rest') { resting = m.on; if (!m.on) tick(true); }
      else if (m.c === 'similar') similar(m);
      else if (m.c === 'get') { if (MUSIC) get(m); }
      else if (m.c === 'volume') { volume = m.v; if (p) { p.unMute(); p.setVolume(m.v); } }
      else if (m.c === 'picture') { picture = m.v; applyPicture(); }
      else if (!p) return;
      else if (m.c === 'pause') { adPaused = adOn(); p.pauseVideo(); }
      else if (m.c === 'resume') { ended = false; adPaused = false; p.playVideo(); }
      else if (m.c === 'seek') { ended = false; p.seekTo(m.s, true); tick(true); }
      else if (m.c === 'stop') { job++; playing = null; want = new Set(); p.stopVideo(); }
    } catch (_) {}
  });

  let lastState = '', lastTime = 0, lastLogged, resting = false;
  function tick(force) {
    const p = player();
    if (MUSIC) lean();
    const logged = cfg('LOGGED_IN');
    if (logged !== undefined && logged !== lastLogged && document.querySelector(MUSIC ? 'ytmusic-app' : 'ytd-app')) {
      lastLogged = logged;
      post({ t: 'ready', site: MUSIC ? 'music' : 'video', logged: !!logged, premium: MUSIC ? !!cfg('IS_SUBSCRIBER') : undefined });
    }
    if (!p) return;
    const v = video();
    const id = (p.getVideoData() || {}).video_id;
    if (id && !want.has(id)) {
      if (v && !v.paused) v.pause();
      if (playing && !ended) { ended = true; lastState = 'ended'; post({ t: 'ended', req: playing.req }); }
      return;
    }
    if (tellAd()) return;
    if (!playing || id !== playing.playId) return;
    holdAutoplay();
    applyPicture();
    const s = p.getPlayerState();
    const dur = p.getDuration() || 0;
    if (s === 0 && !ended) {
      ended = true;
      lastState = 'ended';
      if (!MUSIC) p.stopVideo();
      return post({ t: 'ended', req: playing.req });
    }
    const name = s === 1 ? 'playing' : s === 3 ? 'buffering' : s === 2 ? 'paused' : lastState;
    if (name !== lastState && !ended) {
      lastState = name;
      post({ t: 'state', req: playing.req, s: name });
      const ask = document.querySelector('ytmusic-you-there-renderer, yt-confirm-dialog-renderer');
      if (name === 'paused' && ask && ask.getClientRects().length) post({ t: 'asking' });
    }
    if (force || s === 1 && now() - lastTime > (resting ? 2000 : 480)) { lastTime = now(); post({ t: 'time', req: playing.req, cur: p.getCurrentTime(), dur }); }
  }
  document.addEventListener('playing', () => tick(), true);
  document.addEventListener('ended', () => tick(), true);
  document.addEventListener('pause', () => tick(), true);
  setInterval(tick, 250);
  if (MUSIC) { const early = setInterval(lean, 40); setTimeout(() => clearInterval(early), 15000); }
  const stage = () => { if (document.documentElement) applyStage(); };
  document.addEventListener('DOMContentLoaded', stage);
  stage();
  post({ t: 'loaded', site: MUSIC ? 'music' : 'video', url: location.pathname });
})();
