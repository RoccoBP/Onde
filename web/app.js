(function () {
  'use strict';
  const L = window.OndeLogic;
  const $ = (id) => document.getElementById(id);
  const wv = window.chrome.webview;
  const toHost = (...parts) => wv.postMessage(['host', ...parts].join('\n'));
  const toView = (view, m) => wv.postMessage(view + '\n' + JSON.stringify(m));
  const ICONS = {
    play: 'M8 5v14l11-7z', pause: 'M7 5h3.6v14H7zM13.4 5H17v14h-3.6z',
    stop: '<path d="M4 7h16M4 12h10M4 17h6"/><rect x="15" y="14" width="6" height="6" rx="1" class="fill"/>',
    repeat: '<path d="M5 11V9.5a3 3 0 0 1 3-3h10M15.5 3.5l3 3-3 3M19 13v1.5a3 3 0 0 1-3 3H6M8.5 20.5l-3-3 3-3"/>',
    one: '<path d="M5 11V9.5a3 3 0 0 1 3-3h10M15.5 3.5l3 3-3 3M19 13v1.5a3 3 0 0 1-3 3H6M8.5 20.5l-3-3 3-3"/><path d="M10.7 11l1.6-1v4.300"/>',
    similar: '<path d="M4 7h11M4 12h7M4 17h5"/><path d="M17 9.5l1.3 3.2 3.2 1.3-3.2 1.3L17 18.5l-1.3-3.2-3.2-1.3 3.2-1.3z" class="fill"/>',
    smaller: 'M20 4l-7 7M13 5.5V11h5.5M4 20l7-7M11 18.5V13H5.5', larger: 'M13 11l7-7M14.5 4H20v5.5M11 13l-7 7M9.5 20H4v-5.5',
    loud: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11', muted: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5',
  };
  const MODE_TEXT = { stop: ['Stop at end', 'The music stops when the playlist ends'], repeat: ['Repeat playlist', 'The playlist starts again when it ends'], one: ['Repeat song', 'This song plays again and again'], similar: ['Similar music', 'Similar music follows when the playlist ends'] };
  const THEME_NAME = { dark: 'Dark', black: 'Pure Black', light: 'Light', neon: 'Neon', retro: 'Warm Retro' };

  let lib = L.newLibrary();
  let route = 'home';
  let openId = null;
  let arg = '';
  let before = 'home';
  let trail = [];
  let query = '', tab = 'music';
  let account = { known: false, logged: false, premium: false };
  let version = '';

  let saveTimer = 0;
  const writeNow = () => { clearTimeout(saveTimer); saveTimer = 0; toHost('save', JSON.stringify(lib)); };
  function save() { if (!saveTimer) saveTimer = setTimeout(writeNow, 200); }
  function remember(id, facts) {
    const k = lib.known;
    k[id] = Object.assign({}, k[id], facts, { t: Date.now() });
    const ids = Object.keys(k);
    if (ids.length > 5000) ids.sort((a, b) => k[a].t - k[b].t).slice(0, 1000).forEach((x) => delete k[x]);
    save();
  }

  let toastTimer = 0;
  function toast(text, action, fn) {
    const t = $('toast'), b = t.querySelector('button');
    t.querySelector('span').textContent = text;
    b.hidden = !action;
    b.textContent = action || '';
    b.onclick = () => { t.classList.remove('show'); fn(); };
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), action ? 8000 : 4500);
  }

  const engines = { music: { loaded: false, waiting: null }, video: { loaded: false, waiting: null, open: false } };
  let picture = 'off';
  let volume = 100, muted = false;
  function tell(view, m) { if (engines[view].loaded) toView(view, m); }
  function setUp(view) { toView(view, { c: 'volume', v: muted ? 0 : volume }); toView(view, { c: 'picture', v: picture }); }
  function playOn(view, m) {
    const e = engines[view];
    if (e.loaded) return toView(view, m);
    e.waiting = m;
    if (view === 'video' && !e.open) { e.open = true; toHost('open', 'video', 'https://www.youtube.com/watch?v=' + m.id); }
  }
  let videoIdle = 0;

  let req = 0;
  let cur = null;
  let ctx = { kind: 'single' };
  let state = 'idle';
  let pos = 0, posAt = 0, dur = 0;
  let failures = 0;
  let ad = null;
  let heard = [];
  let past = [];
  let similarReq = 0, similarFor = null, similarThen = null;

  const big = (u) => String(u || '').replace(/=w\d+-h\d+/, '=w544-h544');
  const sized = (u, px) => { const w = Math.min(1200, Math.ceil(px * devicePixelRatio / 60) * 60); return String(u || '').replace(/=w\d+-h\d+/, '=w' + w + '-h' + w); };
  function start(track, context, opt) {
    opt = opt || {};
    const know = lib.known[track.id] || {};
    const view = opt.view || (know.v ? 'video' : 'music');
    if (cur && cur.view !== view) tell(cur.view, { c: 'stop' });
    if (cur && !opt.same && cur.id !== track.id && !opt.isBack) { past.push({ track: cur, ctx }); if (past.length > 100) past.shift(); }
    ctx = context;
    if (ctx.kind === 'playlist') { const i = plItems(ctx).findIndex((x) => x.uid === track.uid); if (i >= 0) ctx.at = i; }
    cur = { id: track.id, uid: track.uid, title: track.title, author: track.author, len: track.len, art: opt.same && cur ? cur.art : big(track.art), song: opt.same && cur && !opt.view ? cur.song : null, from: opt.same && cur ? cur.from : track.by && track.by.length ? { album: null, artists: track.by } : null, playId: track.id, view, sound: opt.same && cur ? cur.sound : null };
    pos = opt.at || 0; posAt = performance.now(); dur = track.len || 0;
    state = 'loading';
    ad = null;
    req++;
    similarFor = null;
    const original = picture !== 'off';
    if (ctx.items && ctx.items.next && ctx.at >= ctx.items.length - 3) moreOf(ctx.items);
    playOn(view, { c: 'play', req, id: track.id, start: opt.at || 0, alt: !original && know.a || null, look: !original && !('a' in know) });
    clearTimeout(videoIdle);
    if (view === 'music' && engines.video.open) videoIdle = setTimeout(() => { engines.video = { loaded: false, waiting: null, open: false }; toHost('close', 'video'); }, 300000);
    paintBar();
    paintMarks();
    paintQueue();
    if ((route === 'lyrics' || route === 'player') && !opt.same) render();
  }
  function pick(track, context) {
    failures = 0;
    setPicture('off', true);
    start(track, context);
  }
  const playlist = (id) => lib.playlists.find((p) => p.id === id);
  const plItems = (c) => c.items || (playlist(c.id) || { items: [] }).items;
  const view = (c) => (c.kind === 'playlist' ? { kind: 'playlist', items: plItems(c), uid: cur && cur.uid, at: c.at } : c);

  let up = [];
  const placeIn = () => { const i = plItems(ctx).findIndex((x) => x.uid === (cur && cur.uid)); return i >= 0 ? i + 1 : ctx.at || 0; };
  const rest = () => (!cur ? [] : ctx.kind === 'playlist' ? plItems(ctx).slice(placeIn()) : ctx.kind === 'similar' ? ctx.upcoming : []);
  function playUp(i) {
    const t = up.splice(i || 0, 1)[0];
    start(t, ctx.kind === 'playlist' ? Object.assign({}, ctx, { at: placeIn() }) : ctx);
  }
  function enqueue(t, first) {
    const item = Object.assign({}, t, { uid: L.uid() });
    if (!cur) return pick(item, { kind: 'single' });
    if (first) up.unshift(item); else up.push(item);
    toast(first ? 'Plays next.' : 'Added to the queue.');
    paintQueue(); paintBar(); warmNext();
  }
  function loosen() {
    if (ctx.kind !== 'playlist') return ctx.upcoming;
    const from = plItems(ctx), items = from.slice();
    items.next = from.next; items.endless = from.endless;
    ctx = Object.assign({}, ctx, { items, id: undefined, src: ctx.id || ctx.src });
    return items;
  }
  function changeRest(fn) { const k = ctx.kind === 'playlist' ? placeIn() : 0, list = loosen(); if (list) fn(list, k); paintQueue(); paintBar(); paintSide(); warmNext(); }
  function openQueue(on) {
    const q = $('queue');
    if (on === q.classList.contains('open')) return;
    q.classList.toggle('open', on);
    q.inert = !on;
    $('queue-open').setAttribute('aria-pressed', String(on));
    paintQueue();
    layout();
  }
  function queueRow(t, play, remove) {
    const r = el('div', { class: 'row', tabindex: 0, 'aria-label': t.title + ', ' + t.author },
      lead(el('img', { src: t.art || thumb(t.id), alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' }), play),
      el('div', { class: 't' }, el('b', { title: t.title }, t.title), el('span', { class: 'by' }, ...names(t.author, t.by))),
      remove ? el('button', { class: 'icon x', title: 'Remove from the queue', 'aria-label': 'Remove ' + t.title + ' from the queue', onclick: (e) => { e.stopPropagation(); remove(); }, html: '<svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7L7 17"/></svg>' }) : null);
    r.onkeydown = (e) => { if (e.target !== r) return; if (e.key === 'Enter') play(); if (e.key === 'Delete' && remove) remove(); };
    trackOf.set(r, t);
    return r;
  }
  function paintQueue() {
    if (!$('queue').classList.contains('open')) return;
    const box = $('queue-body'), top = box.scrollTop, out = [], part = (text, more) => out.push(el('div', { class: 'q-part' }, el('h3', {}, text), more || null));
    if (!cur) { box.replaceChildren(el('p', { class: 'pl-meta' }, 'Nothing is playing. Songs you add with + and “Add to queue” wait here.')); return; }
    part('Now playing');
    const now = queueRow({ id: cur.id, title: cur.title, author: cur.author, art: cur.art, by: cur.from && cur.from.artists }, toggle);
    now.classList.add('on');
    out.push(now);
    const list = (items, play, remove, moved) => {
      const l = el('div', { class: 'rows' }, ...items.map((t, i) => queueRow(t, () => play(i), () => remove(i))));
      sortable(l, box, null, moved, play);
      out.push(l);
    };
    if (up.length) {
      part('Next in the queue', el('button', { class: 'link', onclick: () => { const was = up; up = []; paintQueue(); paintBar(); toast('Queue cleared.', 'Undo', () => { up = was; paintQueue(); paintBar(); }); } }, 'Clear'));
      list(up, (i) => { const u = up[i]; playUp(up.indexOf(u)); }, (i) => { up.splice(i, 1); paintQueue(); paintBar(); }, (f, t) => { L.move(up, f, t); paintQueue(); warmNext(); });
    }
    const all = rest(), shown = all.slice(0, 60);
    if (shown.length) {
      part(ctx.kind === 'similar' ? 'Similar music' : 'Next from this ' + (ctx.word || 'playlist'));
      list(shown, (i) => { if (ctx.kind === 'similar') { ctx.upcoming.splice(0, i); start(ctx.upcoming.shift(), ctx); } else start(shown[i], ctx); },
        (i) => changeRest((x, k) => x.splice(k + i, 1)), (f, t) => changeRest((x, k) => L.move(x, k + f, k + t)));
      if (all.length > 60) out.push(el('p', { class: 'pl-meta' }, 'and ' + (all.length - 60) + ' more'));
    } else if (!up.length) out.push(el('p', { class: 'pl-meta q-end' }, { stop: 'Then the music stops.', repeat: 'Then this plays again.', one: 'This song repeats until you change it.', similar: 'Then similar music follows.' }[lib.settings.mode]));
    box.replaceChildren(...out);
    box.scrollTop = top;
    paintLeads();
  }

  function next(auto) {
    if (!cur) return;
    if (auto && lib.settings.mode === 'one') return start(cur, ctx, { same: true });
    if (up.length) return playUp(0);
    const a = L.after(view(ctx), lib.settings.mode);
    if (a.do === 'track') return start(plItems(ctx)[a.at], ctx);
    if (a.do === 'upcoming') return start(ctx.upcoming.shift(), ctx);
    if (a.do === 'again') return start(cur, ctx, { same: true });
    if (a.do === 'restart') {
      const b = ctx.back;
      if (b.kind === 'playlist' && plItems(b).length) return start(plItems(b)[0], b);
      return start(b.track || cur, { kind: 'single' });
    }
    if (a.do === 'similar') {
      state = 'loading';
      paintBar();
      return askSimilar((items) => {
        const list = L.fresh(items, heard.concat(cur.id));
        if (!list.length) { state = 'ended'; paintBar(); return toast('No similar music found, so the music stopped.'); }
        const back = ctx.kind === 'similar' ? ctx.back : Object.assign({}, ctx, { track: cur });
        const c = { kind: 'similar', upcoming: list, back };
        start(c.upcoming.shift(), c);
      });
    }
    if (auto) { state = 'ended'; paintBar(); }
  }
  function previous() {
    if (!cur) return;
    if (position() > 4) return seek(0);
    if (ctx.kind === 'playlist') {
      const list = plItems(ctx), i = list.findIndex((x) => x.uid === cur.uid);
      if (i > 0) return start(list[i - 1], ctx, { isBack: true });
      if (i < 0 && ctx.at > 0 && list[ctx.at - 1]) return start(list[ctx.at - 1], ctx, { isBack: true });
      return seek(0);
    }
    const p = past.pop();
    if (p) start(p.track, p.ctx, { isBack: true }); else seek(0);
  }
  function askSimilar(then) {
    similarThen = then;
    if (similarFor && similarFor.id === cur.id && similarFor.items) { const t = similarThen; similarThen = null; return t(similarFor.items); }
    if (similarFor && similarFor.id === cur.id) return;
    similarFor = { id: cur.id, items: null };
    similarReq = req;
    tell(cur.view, { c: 'similar', req });
  }
  function lookAhead() {
    if (!cur || lib.settings.mode !== 'similar' || similarFor) return;
    if (L.after(view(ctx), 'similar').do === 'similar') askSimilar(null);
  }
  function warm(t, own) {
    const know = (t && lib.known[t.id]) || {};
    if (t && !know.v && engines.music.loaded && !(cur && cur.id === t.id)) toView('music', { c: 'warm', id: !own && know.a || t.id });
  }
  let nextTimer = 0, warmedEnd = 0;
  function warmNext() {
    if (!cur) return;
    const a = L.after(view(ctx), lib.settings.mode);
    warm(up.length ? up[0] : a.do === 'track' ? plItems(ctx)[a.at] : a.do === 'upcoming' ? ctx.upcoming[0] : null, picture !== 'off');
  }
  function moreOf(items) {
    if (!items.next) return Promise.resolve(false);
    items.busy = items.busy || ask('more', items.next).promise.then((d) => {
      items.busy = null;
      if (!d) return false;
      const have = new Set(items.map((t) => t.id)), add = d.tracks.filter((t) => !have.has(t.id));
      items.push(...add);
      items.next = d.next;
      if (items.grown) items.grown(add);
      paintBar();
      paintQueue();
      return true;
    });
    return items.busy;
  }
  function findOrigin(track) {
    const own = ask('origin', track.id), heard = track.playId === track.id ? own : ask('origin', track.playId);
    Promise.all([own.promise, heard.promise]).then(([o, h]) => {
      if (cur !== track || !o && !h) return;
      track.from = { album: h && h.album || null, artists: (o || h).artists };
      track.heard = h && h.heard;
      const item = ctx.kind === 'playlist' && ctx.id && plItems(ctx).find((x) => x.uid === track.uid);
      if (item && !item.by && o && o.artists.length) { item.by = o.artists; save(); if (route === 'playlist') { const r = document.querySelector('.row[data-uid="' + item.uid + '"] .by'); if (r) r.replaceChildren(...names(item.author, item.by)); } }
      paintBar();
    });
  }
  const position = () => Math.min(dur || 1e9, state === 'playing' && !ad ? pos + (performance.now() - posAt) / 1000 : pos);
  function seek(s) {
    if (!cur || ad) return;
    s = Math.max(0, Math.min(dur || 0, s));
    if (state === 'ended') return start(cur, ctx, { same: true, at: s });
    pos = s; posAt = performance.now();
    tell(cur.view, { c: 'seek', s });
    paintTime();
    follow();
  }
  let asking = false;
  function toggle() {
    if (!cur) return;
    if (ad) { ad.paused = !ad.paused; tell(cur.view, { c: ad.paused ? 'pause' : 'resume' }); return paintBar(); }
    if (state === 'playing' || state === 'buffering') { pos = position(); state = 'paused'; tell(cur.view, { c: 'pause' }); }
    else if (state === 'ended') return start(cur, ctx, { same: true });
    else if (state === 'paused') {
      if (asking) { asking = false; return start(cur, ctx, { same: true, at: pos }); }
      posAt = performance.now(); state = 'playing'; tell(cur.view, { c: 'resume' });
    }
    paintBar();
    follow();
  }
  function setPicture(p, quiet) {
    if (p === picture) return;
    const was = picture;
    if (p === 'large') { if (route !== 'video') before = route; route = 'video'; }
    else if (route === 'video') route = before;
    picture = p;
    for (const v of ['music', 'video']) tell(v, { c: 'picture', v: p });
    render();
    if (quiet || !cur) return;
    const know = lib.known[cur.id] || {};
    if (was === 'off' && cur.playId !== cur.id) {
      start(cur, ctx, { same: true, at: position() });
      toast('Showing the original video. Hide it to get the better sound back.');
    } else if (p === 'off' && know.a && cur.playId === cur.id) start(cur, ctx, { same: true, at: position() });
  }

  function onEngine(from, m) {
    const e = engines[from];
    if (m.t === 'loaded') {
      e.loaded = true;
      setUp(from);
      if (from === 'music') for (const x of cache.values()) if (!x.done) x.send();
      if (e.waiting) { const w = e.waiting; e.waiting = null; if (w.req === req) toView(from, w); }
      else if (cur && cur.view === from && state !== 'idle' && state !== 'ended') { state = 'paused'; paintBar(); asking = true; }
      return;
    }
    if (m.t === 'ready') {
      if (from !== 'music') return;
      const first = !account.known, was = account.logged;
      account = { known: true, logged: m.logged, premium: m.premium };
      if (m.logged && (route === 'signin' || !first && !was)) {
        if (route === 'signin') route = 'home';
        if (searchLoaded) toHost('reload', 'search');
        cache.clear();
        toast(m.premium ? 'Signed in with Premium.' : 'Signed in with a free account.');
      }
      else if (!m.logged && route === 'signin') route = 'home';
      return render();
    }
    if (m.t === 'got') { const x = [...cache.values()].find((y) => y.n === m.n); if (x) x.finish(m.data); return; }
    if (m.t === 'media') return m.action === 'next' ? next() : previous();
    if (m.t === 'similar') {
      if (m.req !== similarReq || !cur) return;
      similarFor = { id: cur.id, items: m.items };
      if (similarThen) { const t = similarThen; similarThen = null; t(m.items); }
      return;
    }
    if (m.t === 'asking') { asking = true; return toast('YouTube asks if you are still listening. Press play to go on.'); }
    if (m.req !== req || !cur) return;

    if (m.t === 'ad') {
      const was = !!ad;
      if (m.on && !was) { pos = position(); posAt = performance.now(); }
      ad = m.on ? { left: m.left, skip: m.skip, paused: was && ad.paused } : null;
      if (!m.on && was) posAt = performance.now();
      if (was !== !!ad) { paintBar(); paintLeads(); layout(); follow(); } else $('author').textContent = adText();
      return;
    }
    if (m.t === 'state') {
      state = m.s;
      if (m.s === 'playing') { posAt = performance.now(); asking = false; if (!e.primed) { e.primed = true; toHost('primed', from); } } else if (m.s === 'paused' || m.s === 'buffering') pos = Math.min(pos + (performance.now() - posAt) / 1000, dur || 1e9);
      follow();
      paintBar();
    } else if (m.t === 'time') {
      pos = m.cur; posAt = performance.now();
      if (m.dur) dur = m.dur;
      follow();
      if (dur - pos < 15 && warmedEnd !== req) { warmedEnd = req; warmNext(); }
      paintTime();
    } else if (m.t === 'track') {
      failures = 0;
      cur.ready = true;
      cur.playId = m.playId; cur.sound = m.sound; cur.art = m.art || cur.art; cur.live = m.live;
      if (!m.alt || !cur.title) { cur.title = m.title || cur.title; cur.author = m.author || cur.author; }
      if (m.len && !m.live) { dur = m.len; if (!m.alt) cur.len = m.len; }
      heard = heard.filter((x) => x !== cur.id && x !== m.playId).concat(cur.id, m.playId).slice(-300);
      if (m.checked) remember(cur.id, { a: m.alt || null });
      else if (lib.known[cur.id] && lib.known[cur.id].a && !m.alt && picture === 'off') remember(cur.id, { a: null });
      const i = ctx.kind === 'playlist' && ctx.id && plItems(ctx).find((x) => x.uid === cur.uid);
      if (i && !m.alt && (i.title !== cur.title || i.author !== cur.author || i.len !== cur.len)) { i.title = cur.title; i.author = cur.author; if (cur.len) i.len = cur.len; save(); if (route === 'playlist') render(); }
      paintBar();
      paintMarks();
      lookAhead();
      if (from === 'music') findOrigin(cur);
      paintQueue();
      clearTimeout(nextTimer);
      nextTimer = setTimeout(warmNext, 3000);
      if (route === 'lyrics' || route === 'player') render();
    } else if (m.t === 'songversion') {
      cur.song = m.song; paintBar();
    } else if (m.t === 'sound') {
      if (m.sound) { cur.sound = m.sound; paintBar(); }
    } else if (m.t === 'ended') {
      state = 'ended'; pos = dur;
      next(true);
    } else if (m.t === 'fail') {
      if (from === 'music') {
        if (m.code === 'UNPLAYABLE') remember(cur.id, { v: 1 });
        return start(cur, ctx, { same: true, view: 'video', at: pos });
      }
      const name = cur.title || 'This video';
      state = 'ended';
      paintBar();
      if (m.code === 'LOGIN_REQUIRED' && !account.logged) return toast('YouTube needs you to sign in for this one.', 'Sign in', signIn);
      toast(name + ' can’t be played on YouTube.');
      if (++failures <= 5 && ctx.kind !== 'single' && L.after(view(ctx), lib.settings.mode).do !== 'stop') next(true);
    }
  }

  let searchLoaded = false, ytOpening = false, ytSent = '', ytIdle = 0;
  function showYoutube(q) {
    clearTimeout(ytIdle);
    ytIdle = 0;
    if (searchLoaded) { if (ytSent !== q) toView('search', { c: 'search', q }); } else if (!ytOpening) { ytOpening = true; toHost('open', 'search', 'https://www.youtube.com/results?search_query=' + encodeURIComponent(q)); } else return;
    ytSent = q;
  }
  function closeYoutube() { clearTimeout(ytIdle); ytIdle = 0; searchLoaded = ytOpening = false; ytSent = ''; $('back').dataset.show = ''; toHost('close', 'search'); }
  function onSearch(m) {
    if (m.t === 'loaded') { searchLoaded = true; ytOpening = false; if (route === 'youtube') showYoutube(arg); toView('search', { c: 'theme', theme: palette() }); tellLists(); toView('search', { c: 'now', id: cur ? cur.id : '' }); }
    else if (m.t === 'pick' && L.okTrack(m.track)) pick(m.track, { kind: 'single' });
    else if (m.t === 'add' && L.okTrack(m.track)) add(m.track, m.list);
    else if (m.t === 'page') { const channel = !/^\/results/.test(m.path); $('back').dataset.show = channel ? '1' : ''; paintBack(); }
    else if (m.t === 'key') { if (m.key === 'space') toggle(); else { toHost('focus'); $('q').focus(); $('q').select(); } }
  }
  function tellLists() { if (searchLoaded) toView('search', { c: 'lists', lists: lib.playlists.map((p) => ({ id: p.id, name: p.name })) }); }
  function search(q) {
    closeSuggest();
    if (!q) return;
    query = q;
    $('q').value = q;
    go(tab === 'youtube' ? 'youtube' : 'results', { arg: q });
  }

  const here = () => ({ route: route === 'video' ? before : route, openId, arg, top: $('stage').scrollTop });
  function shrinkVideo() { if (picture === 'large') { picture = 'small'; for (const v of ['music', 'video']) tell(v, { c: 'picture', v: 'small' }); } }
  function go(to, o) {
    o = o || {};
    const h = here();
    if (h.route !== 'signin' && !(h.route === to && h.arg === (o.arg || '') && h.openId === (o.openId || null))) trail = trail.concat(h).slice(-50);
    route = to; arg = o.arg || ''; openId = o.openId || null;
    shrinkVideo();
    $('stage').dataset.place = '';
    render();
    if (!o.still) arrive();
  }
  function arrive() { if (!$('stage').classList.contains('bare')) rise($('stage'), 8, 220); }
  function openPage(id, from) {
    const x = cache.get('page\n' + id);
    if (!(from && from.naturalWidth && x && x.done && x.data && document.startViewTransition) || still.matches || $('stage').classList.contains('bare')) return go('page', { arg: id });
    from.style.viewTransitionName = 'hero';
    let to = null;
    const move = glide(() => {
      from.style.viewTransitionName = '';
      go('page', { arg: id, still: true });
      to = document.querySelector('.cover-head img');
      if (to) { to.style.backgroundImage = 'url("' + from.src + '")'; to.style.viewTransitionName = 'hero'; }
    });
    move.finished.finally(() => { if (to) to.style.viewTransitionName = ''; });
  }
  let goingTo = 0;
  function back(quietly) {
    if (route === 'youtube' && $('back').dataset.show) return toView('search', { c: 'back' });
    let h = trail.pop();
    while (h && h.route === 'playlist' && !playlist(h.openId)) h = trail.pop();
    h = h || { route: 'home', openId: null, arg: '', top: 0 };
    route = h.route; openId = h.openId; arg = h.arg;
    if (route === 'results' || route === 'youtube') { query = arg; tab = route === 'youtube' ? 'youtube' : 'music'; $('q').value = query; }
    shrinkVideo();
    goingTo = h.top;
    render();
    goingTo = 0;
    $('stage').scrollTop = h.top;
    if (quietly !== true) arrive();
  }
  const paintBack = () => { $('back').hidden = route === 'signin' || !trail.length && !(route === 'youtube' && $('back').dataset.show); };

  const cache = new Map();
  let asked = 0;
  function ask(what, a) {
    const key = what + '\n' + a, old = cache.get(key);
    if (old && (!old.done || Date.now() - old.t < 900000)) return old;
    const x = { n: ++asked, data: undefined, done: false, t: Date.now() };
    x.promise = new Promise((ok) => {
      const late = setTimeout(() => x.finish(null), 25000);
      x.finish = (data) => {
        if (x.done) return;
        clearTimeout(late);
        x.done = true; x.data = data; x.t = Date.now();
        if (data === null) cache.delete(key);
        else mark(data);
        ok(data);
      };
    });
    x.send = () => tell('music', { c: 'get', n: x.n, what, arg: a });
    cache.set(key, x);
    while (cache.size > 200) cache.delete(cache.keys().next().value);
    x.send();
    return x;
  }
  function mark(d) {
    if (Array.isArray(d)) d.forEach(mark);
    else if (d && typeof d === 'object') { if (L.okTrack(d) && !d.kind) d.uid = d.uid || L.uid(); for (const k of ['tracks', 'tiles', 'parts', 'songs', 'track']) if (d[k]) mark(d[k]); }
  }
  function cascade(box) {
    const list = [...box.querySelectorAll('.row,.tile')].slice(0, 16);
    if (still.matches || list.length < 2) return rise(box, 0, 200);
    list.forEach((e, i) => e.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 340, delay: i * 26, easing: 'cubic-bezier(.23,1,.32,1)', fill: 'backwards' }));
  }
  function filled(x, draw, waiting) {
    const box = el('section', { class: 'part' });
    const show = () => {
      box.replaceChildren(...(x.data === null ? [el('p', { class: 'pl-meta' }, 'This part could not be loaded. '), el('button', { class: 'plain', onclick: () => render() }, 'Try again')] : draw(x.data)));
      box.hidden = !box.firstChild;
    };
    if (x.done) show(); else { box.append(...waiting); x.promise.then(() => { if (box.isConnected) { show(); paintMarks(); if (box.firstChild) cascade(box); } }); }
    return box;
  }

  function add(track, listId) {
    let p = listId && playlist(listId);
    const made = !p;
    if (!p) p = L.createPlaylist(lib);
    const item = L.addTrack(p, track);
    save();
    changedLists();
    if (route === 'playlist' && openId === p.id) render();
    toast(item ? 'Added to ' + p.name + '.' : 'Already in ' + p.name + '.', made ? 'Name it' : '', () => { openPlaylist(p.id); nameField(); });
  }
  function nameField() { const f = document.querySelector('.pl-name'); if (f) { toHost('focus'); f.focus(); f.select(); } }
  function changedLists() { paintSide(); tellLists(); paintBar(); }
  function openPlaylist(id) { go('playlist', { openId: id }); }
  async function keep(title, tracks) {
    if (tracks.next && !tracks.endless) { toast('Reading the whole list.'); for (let i = 0; i < 50 && await moreOf(tracks); i++); }
    const p = L.createPlaylist(lib, title);
    tracks.forEach((t) => L.addTrack(p, t));
    save();
    changedLists();
    toast('Saved ' + p.name + ' to your playlists.', 'Open', () => openPlaylist(p.id));
  }
  function songOnly() {
    const s = cur && cur.song;
    if (!s) return;
    const list = ctx.kind === 'playlist' ? plItems(ctx) : [], i = list.findIndex((x) => x.uid === cur.uid);
    const t = { id: s.id, uid: cur.uid, title: s.title, author: s.author, len: s.len, art: s.art };
    if (i >= 0 && ctx.id) {
      const old = list[i];
      list[i] = Object.assign({}, old, t);
      save();
      if (route === 'playlist') render();
      toast('The playlist now has the song instead of the clip.', 'Undo', () => { const k = list.findIndex((x) => x.uid === old.uid); if (k >= 0) { list[k] = old; save(); render(); } });
    }
    if (picture !== 'off') setPicture('off', true);
    start(t, ctx);
  }

  function signIn() {
    route = 'signin';
    if (picture === 'large') picture = 'off';
    if (cur) { req++; state = 'idle'; cur = null; }
    engines.music.loaded = false;
    toHost('nav', 'music', 'https://accounts.google.com/ServiceLogin?service=youtube&continue=' +
      encodeURIComponent('https://www.youtube.com/signin?action_handle_signin=true&app=desktop&next=' + encodeURIComponent('https://music.youtube.com/')));
    render();
  }
  function onNav(m) {
    let u;
    try { u = new URL(m.url); } catch (_) { return; }
    if (m.view === 'music') {
      if (/\/signin\/rejected/.test(u.pathname)) toast('Google refused the sign-in. Please try again later.');
      if (/^consent\./.test(u.hostname) && route !== 'signin') { route = 'signin'; render(); }
      if (!m.ok && !/^accounts\./.test(u.hostname)) offline();
    } else if (m.view === 'search' && !m.ok) { searchLoaded = ytOpening = false; if (route === 'youtube') offline(); }
  }
  let retry = 0;
  function offline() {
    toast('YouTube can’t be reached. Check your internet connection.', 'Try again', again);
    clearTimeout(retry);
    retry = setTimeout(again, 15000);
  }
  function again() {
    clearTimeout(retry);
    if (!engines.music.loaded) toHost('nav', 'music', 'https://music.youtube.com/');
    if (route !== 'signin') render();
  }

  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue('--' + n).trim();
  const palette = () => ({ light: lib.settings.theme === 'light', bg: css('bg'), text: css('text'), muted: css('muted'), raised: css('raised'), hover: css('hover'), line: css('line'), accent: css('accent'), on: css('on') });
  function applyTheme() {
    document.documentElement.dataset.theme = lib.settings.theme;
    toHost('colors', css('bg'), css('text'), lib.settings.theme === 'light' ? 'light' : 'dark');
    if (searchLoaded) toView('search', { c: 'theme', theme: palette() });
  }
  const el = (tag, props, ...kids) => {
    const e = document.createElement(tag);
    for (const k in props || {}) { if (k === 'class') e.className = props[k]; else if (k.startsWith('on')) e[k] = props[k]; else if (k === 'html') e.innerHTML = props[k]; else if (props[k] != null) e.setAttribute(k, props[k]); }
    e.append(...kids.filter((x) => x != null));
    return e;
  };
  const thumb = (id) => 'https://i.ytimg.com/vi/' + id + '/mqdefault.jpg';
  const svg = (d, cls) => '<svg viewBox="0 0 24 24"' + (cls ? ' class="' + cls + '"' : '') + '><path d="' + d + '"/></svg>';

  function paintSide() {
    const box = $('lists'), top = box.scrollTop;
    box.replaceChildren(...lib.playlists.map((p) => el('button', { role: 'listitem', 'aria-current': route === 'playlist' && openId === p.id ? 'true' : null, class: cur && ctx.kind === 'playlist' && (ctx.id || ctx.src) === p.id ? 'on' : '', title: p.name, onclick: () => openPlaylist(p.id) }, el('span', {}, p.name), el('small', {}, String(p.items.length)))));
    box.scrollTop = top;
    $('lists-empty').hidden = lib.playlists.length > 0;
  }
  function paintMarks() {
    paintSide();
    for (const r of document.querySelectorAll('#stage .row')) r.classList.toggle('on', !!cur && (ctx.kind === 'playlist' && route === 'playlist' && (ctx.id || ctx.src) === openId && r.dataset.uid && plItems(ctx).some((x) => x.uid === cur.uid) ? r.dataset.uid === cur.uid : r.dataset.id === cur.id));
    if (searchLoaded) toView('search', { c: 'now', id: cur ? cur.id : '' });
    paintLeads();
  }
  const going = () => !(ad && ad.paused) && (state === 'playing' || state === 'buffering' || state === 'loading');
  const adText = () => (ad.skip ? 'Skip it in the picture' : ad.left ? 'Your song follows in ' + ad.left + ' s' : 'Your song follows');
  function paintLeads() {
    document.body.classList.toggle('going', going());
    document.body.classList.toggle('over', state === 'ended' || state === 'idle');
    for (const x of document.querySelectorAll('.tile[data-page]')) { const on = !!cur && ctx.page === x.dataset.page; x.classList.toggle('on', on); const b = x.querySelector('.tile-play'), word = on && going() ? 'Pause' : 'Play'; if (b && b.title !== word) { b.title = word; b.querySelector('path').setAttribute('d', ICONS[word.toLowerCase()]); } }
    for (const b of document.querySelectorAll('.lead .go')) {
      const word = going() && b.closest('.row').classList.contains('on') ? 'Pause' : 'Play';
      if (b.title !== word) { b.title = word; b.setAttribute('aria-label', word); b.querySelector('path').setAttribute('d', ICONS[word.toLowerCase()]); }
    }
  }
  function lead(what, play, cls) {
    return el('div', { class: 'lead' + (cls ? ' ' + cls : '') }, what, el('span', { class: 'bars', 'aria-hidden': 'true' }, el('i'), el('i'), el('i'), el('i')),
      el('button', { class: 'go', title: 'Play', 'aria-label': 'Play', tabindex: -1, html: svg(ICONS.play, 'fill'),
        onclick: (e) => { e.stopPropagation(); if (cur && state !== 'ended' && e.currentTarget.closest('.row').classList.contains('on')) toggle(); else play(); } }));
  }
  function names(text, artists) {
    const link = (a, word) => el('button', { class: 'name', title: 'Open ' + a.title, 'data-page': a.id, tabindex: -1, onclick: (e) => { e.stopPropagation(); go('page', { arg: a.id }); } }, word);
    const found = (artists || []).map((a) => ({ a, at: text.indexOf(a.title) })).filter((x) => x.a.title && x.at >= 0).sort((x, y) => x.at - y.at), out = [];
    let i = 0;
    for (const { a, at } of found) { if (at < i) continue; out.push(text.slice(i, at), link(a, a.title)); i = at + a.title.length; }
    return out.concat(text.slice(i)).filter(Boolean);
  }
  let shownNames = null;
  function paintNames() {
    if (cur && ad) { shownNames = null; $('author').textContent = adText(); return; }
    const text = cur ? cur.author : '', artists = (cur && cur.from && cur.from.artists) || [], key = JSON.stringify([text, artists]);
    if (key === shownNames) return;
    shownNames = key;
    $('author').replaceChildren(...names(text, artists));
    for (const b of $('author').children) b.removeAttribute('tabindex');
  }

  const glide = (change) => { const t = document.startViewTransition(change); t.ready.catch(() => {}); return t; };
  const still = matchMedia('(prefers-reduced-motion:reduce)');
  function rise(e, by, ms) { e.animate([{ opacity: 0, transform: still.matches ? 'none' : 'translateY(' + by + 'px)' }, { opacity: 1, transform: 'none' }], { duration: ms || 240, easing: 'cubic-bezier(.23,1,.32,1)' }); }

  const LIN = Array.from({ length: 256 }, (_, v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  const BACK = Uint8Array.from({ length: 4097 }, (_, i) => { const v = i / 4096; return 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055) + 0.5; });
  const lum = (r, g, b) => LIN[r] * 0.2126 + LIN[g] * 0.7152 + LIN[b] * 0.0722;
  const rgb = (hex) => { const h = hex.length === 4 ? hex.replace(/[0-9a-f]/gi, '$&$&') : hex; return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); };
  let lit = '', layer = 0;
  function colours(img) {
    const W = 24, H = 16, c = Object.assign(document.createElement('canvas'), { width: W, height: H }), x = c.getContext('2d', { willReadFrequently: true });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    x.imageSmoothingQuality = 'high';
    x.drawImage(img, (img.naturalWidth - side) / 2, 0, side, side, 0, 0, W, H);
    const d = x.getImageData(0, 0, W, H), p = d.data, from = p.slice(), weight = [];
    for (let i = 0; i < from.length; i += 4) weight.push(0.0004 + ((Math.max(from[i], from[i + 1], from[i + 2]) - Math.min(from[i], from[i + 1], from[i + 2])) / 255) ** 2);
    const near = Array.from({ length: W }, (_, k) => Math.exp(-k * k / 50));
    for (let y = 0; y < H; y++) for (let q = 0; q < W; q++) {
      let r = 0, g = 0, b = 0, all = 0;
      for (let v = 0, n = 0; v < H; v++) for (let u = 0; u < W; u++, n++) {
        const k = weight[n] * near[Math.abs(u - q)] * near[Math.abs(v - y)];
        r += from[n * 4] * k; g += from[n * 4 + 1] * k; b += from[n * 4 + 2] * k; all += k;
      }
      const rgb3 = [r / all, g / all, b / all], top = Math.max(...rgb3, 1), pure = (top - Math.min(...rgb3)) / top;
      const t = Math.min(1, pure / 0.25) * Math.min(1, top / 40), full = (top + (255 - top) * t) / top;
      for (let n = 0; n < 3; n++) p[(y * W + q) * 4 + n] = Math.max(0, top - (top - rgb3[n]) * (1 + t * (0.35 + Math.max(0, 0.6 - pure)))) * full;
    }
    x.putImageData(d, 0, 0);
    return c;
  }
  function tint(soft, limit) {
    const root = document.documentElement.style, bright = lib.settings.theme === 'light', d = soft.getContext('2d').getImageData(0, 0, soft.width, soft.height).data;
    let best = null, most = 0.2;
    for (let i = 0; i < d.length; i += 4) { const hi = Math.max(d[i], d[i + 1], d[i + 2]), pure = hi > 40 ? (hi - Math.min(d[i], d[i + 1], d[i + 2])) / hi : 0; if (pure > most) { most = pure; best = [d[i], d[i + 1], d[i + 2]]; } }
    if (!best) { root.removeProperty('--accent'); root.removeProperty('--on'); } else {
      const c = best.map((v) => LIN[v]), l = c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
      const need = bright ? (limit + 0.05) / 4.7 - 0.05 : 4.7 * (limit + 0.05) - 0.05;
      const less = bright && l > need ? need / l : 1, white = !bright && l < need ? (need - l) / (1 - l) : 0;
      root.setProperty('--accent', '#' + c.map((v) => BACK[Math.min(1, v * less * (1 - white) + white) * 4096 | 0].toString(16).padStart(2, '0')).join(''));
      root.setProperty('--on', bright ? '#fff' : '#0d0f16');
    }
    if (searchLoaded) toView('search', { c: 'theme', theme: palette() });
  }
  const untint = () => { document.documentElement.style.removeProperty('--accent'); document.documentElement.style.removeProperty('--on'); };
  function ambient(id) { if (!cur && id) light(id); }
  function light(id, again) {
    if (!again && id === lit) return;
    lit = id;
    const c = $('glow').children, off = () => { untint(); for (const x of c) x.classList.remove('lit'); };
    if (!id || lib.settings.theme === 'black') return off();
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => setTimeout(() => requestIdleCallback(() => {
      if (id !== lit) return;
      const to = c[layer ^= 1], w = to.width, h = to.height, x = to.getContext('2d', { willReadFrequently: true });
      x.globalCompositeOperation = 'copy';
      let d, soft;
      try {
        soft = colours(img);

        x.filter = 'blur(9px)';
        x.imageSmoothingQuality = 'high';
        x.drawImage(soft, -18, -18, w + 36, h + 36);
        x.filter = 'none';
        d = x.getImageData(0, 0, w, h);
      } catch (_) { return off(); }
      untint();
      const bright = lib.settings.theme === 'light', inks = ['muted', 'accent'].map((n) => lum(...rgb(css(n)))), limit = bright ? 4.65 * (Math.max(...inks) + 0.05) - 0.05 : (Math.min(...inks) + 0.05) / 4.65 - 0.05, bg = rgb(css('bg')), p = d.data;
      for (let i = 0, py = h - 1; py >= 0; py--) {
        for (let px = 0; px < w; px++, i += 4) {
          const f = Math.max(0, Math.min(1, 1.22 - Math.sqrt((px / w) ** 2 + (py / h) ** 2) * 0.86)), low = 0.2, k = low + (1 - low) * f * f * (3 - 2 * f), grain = Math.random() - 0.5;
          const r = LIN[p[i]], g = LIN[p[i + 1]], b = LIN[p[i + 2]], l = r * 0.2126 + g * 0.7152 + b * 0.0722;
          const less = !bright ? Math.min(limit / Math.max(l, 0.0001), l > limit ? 1 : 4) : 1, white = bright ? Math.max(0.22, l < limit ? (limit - l) / (1 - l) : 0) : 0, own = less * (1 - white);
          p[i] = bg[0] + (BACK[Math.min(1, r * own + white) * 4096 | 0] - bg[0]) * k + grain;
          p[i + 1] = bg[1] + (BACK[Math.min(1, g * own + white) * 4096 | 0] - bg[1]) * k + grain;
          p[i + 2] = bg[2] + (BACK[Math.min(1, b * own + white) * 4096 | 0] - bg[2]) * k + grain;
        }
      }
      x.putImageData(d, 0, 0);
      tint(soft, limit);
      to.classList.add('lit');
      c[layer ^ 1].classList.remove('lit');
    }, { timeout: 400 }), again ? 0 : 340);
    img.onerror = off;
    img.src = thumb(id);
  }
  let quiet = false;

  let shownArt = '';
  let keysTold = '';
  function paintBar() {
    const on = !!cur;
    const name = on ? ad ? 'Ad' : cur.title || 'Loading' : 'Nothing playing';
    if ($('title').textContent !== name) { if (cur && $('title').textContent !== 'Loading') rise($('now-text'), 6); $('title').textContent = name; }
    $('title').title = on ? cur.title : '';
    paintNames();
    const album = on && cur.from && cur.from.album;
    $('cover').disabled = !album;
    $('cover').title = album ? 'Open ' + album.title : '';
    $('cover').dataset.page = album ? album.id : '';
    $('cover').setAttribute('aria-label', album ? 'Open the album ' + album.title : 'Cover');
    const p = $('play');
    p.disabled = !on;
    p.classList.toggle('wait', state === 'loading' && !ad);
    tickTock();
    p.title = going() ? 'Pause' : 'Play';
    p.setAttribute('aria-label', p.title);
    p.classList.toggle('going', on && going());
    paintLeads();
    $('prev').disabled = !on;
    $('next').disabled = !on || !up.length && L.after(view(ctx), lib.settings.mode).do === 'stop';
    $('add-now').disabled = !on;
    const keys = [on && going(), on, on, !$('next').disabled].map((x) => (x ? 1 : 0)).join('');
    if (keys !== keysTold) { keysTold = keys; toHost('keys', keys); }
    $('picture').disabled = !on;
    const mode = lib.settings.mode, b = $('mode'), single = ctx.kind === 'single' && on;
    b.dataset.mode = mode;
    b.querySelector('svg').innerHTML = ICONS[mode];
    b.querySelector('span').textContent = mode === 'repeat' ? 'Repeat ' + (single ? 'song' : ctx.word || 'playlist') : MODE_TEXT[mode][0];
    b.title = (single ? MODE_TEXT[mode][1].replace('the playlist ends', 'this track ends').replace('The playlist starts again when it ends', 'This song plays again and again') : MODE_TEXT[mode][1]) + '. Click to change.';
    b.setAttribute('aria-label', b.querySelector('span').textContent + '. ' + b.title);
    const s = on && cur.sound;
    $('sound').hidden = !s;
    if (s) {
      $('sound').classList.toggle('high', s.high);
      $('kbps').textContent = s.kbps ? s.kbps + ' kbps' : s.codec;
      $('codec').textContent = cur.playId !== cur.id ? 'Official version' : s.high ? 'Top quality' : account.premium ? 'Best for this upload' : 'Best without Premium';
      $('sound').title = s.codec + (s.khz ? ', ' + s.khz + ' kHz' : '') + '. ' + (s.high ? 'This is the best sound YouTube has.' : account.premium ? 'YouTube has nothing better for this upload.' : 'This is the best sound YouTube gives without Premium.');
    }
    $('song-only').hidden = !on || !cur.song;
    $('lyrics').setAttribute('aria-pressed', String(route === 'lyrics'));
    $('big').setAttribute('aria-pressed', String(route === 'player'));
    $('big').disabled = !on && route !== 'player';
    if (route === 'player') paintBig();
    const vp = picture !== 'off';
    $('picture').setAttribute('aria-pressed', String(vp));
    $('picture').title = vp ? 'Hide video' : 'Show video';
    $('picture').setAttribute('aria-label', $('picture').title);
    $('size').hidden = !vp || !on;
    $('size').querySelector('path').setAttribute('d', picture === 'large' ? ICONS.smaller : ICONS.larger);
    $('size').title = picture === 'large' ? 'Make video smaller' : 'Make video larger';
    $('size').setAttribute('aria-label', $('size').title);
    const art = on ? cur.art && sized(cur.art, 232) || 'https://i.ytimg.com/vi/' + cur.playId + '/hq720.jpg' : '';
    if (art !== shownArt) {
      shownArt = art;
      const img = $('cover-img');
      for (const g of document.querySelectorAll('#cover .ghost')) g.remove();
      const ghost = !img.hidden && img.complete && img.naturalWidth ? img.cloneNode() : null;
      if (ghost) { ghost.removeAttribute('id'); ghost.className = 'ghost'; img.after(ghost); }
      const reveal = () => { if (ghost && ghost.isConnected) ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 320, easing: 'ease', fill: 'forwards' }).finished.then(() => ghost.remove(), () => {}); };
      if (!art && ghost) ghost.remove();
      light(on ? cur.playId : '');
      img.onload = () => { if (img.naturalWidth <= 120 && !/mqdefault/.test(img.src)) img.src = thumb(cur ? cur.playId : ''); else { img.hidden = false; $('cover-none').style.display = 'none'; reveal(); } };
      img.onerror = () => { if (cur && !/mqdefault/.test(img.src)) img.src = thumb(cur.playId); };
      if (art) img.src = art; else { img.hidden = true; $('cover-none').style.display = ''; }
    }
    const loud = muted ? 0 : volume / 10;
    $('volume').value = loud;
    $('volume').style.setProperty('--v', loud * 10 + '%');
    $('volume').setAttribute('aria-valuetext', loud + ' of 10');
    if ($('level')) $('level').textContent = loud;
    $('mute').querySelector('path').setAttribute('d', muted || !volume ? ICONS.muted : ICONS.loud);
    $('mute').title = muted ? 'Unmute' : 'Mute';
    $('mute').setAttribute('aria-label', $('mute').title);
    const t = on && state !== 'ended' ? cur.title + (cur.author ? ' - ' + cur.author : '') : 'Onde';
    if (t !== document.title) { document.title = t; toHost('title', t.replace(/\n/g, ' ')); }
    paintTime();
  }
  let dragging = null, shownAt = '';
  function paintTime() {
    const p = dragging != null ? dragging : cur ? position() : 0;
    const live = !!cur && !!cur.live, f = dur && !live ? Math.min(1, p / dur) : 0;
    const at = f.toFixed(4);
    if (at !== shownAt) { shownAt = at; $('played').style.transform = 'scaleX(' + at + ')'; $('needle').style.left = at * 100 + '%'; }
    const a = live ? 'Live' : L.clock(p), b = live ? '' : L.clock(dur);
    if ($('cur').textContent !== a) $('cur').textContent = a;
    if ($('dur').textContent !== b) $('dur').textContent = b;
    const s = $('seek');
    s.setAttribute('aria-valuemax', Math.round(dur));
    s.setAttribute('aria-valuenow', Math.round(p));
    s.setAttribute('aria-valuetext', a + ' of ' + b);
  }
  let beat = 0;
  function tickTock() {
    const run = state === 'playing' && !quiet && !document.hidden;
    if (run && !beat) beat = setInterval(paintTime, 250); else if (!run && beat) { clearInterval(beat); beat = 0; }
  }
  document.addEventListener('visibilitychange', () => { tickTock(); restNow(); if (!document.hidden) { paintTime(); follow(); } });
  function restNow() { const on = quiet || document.hidden; for (const v of ['music', 'video']) if (engines[v].loaded) toView(v, { c: 'rest', on }); }

  function render() {
    const stage = $('stage');
    const bare = route === 'youtube' || route === 'video' || route === 'signin';
    const place = route + '\n' + arg + '\n' + openId, top = stage.dataset.place === place ? stage.scrollTop : 0;
    stage.classList.toggle('bare', bare);
    document.body.classList.toggle('big', route === 'player');
    stage.classList.toggle('sing', route === 'lyrics');
    if (route !== 'player') { if (full) setFull(false); document.body.classList.remove('calm'); }
    if (route === 'youtube') showYoutube(arg);
    else if ((searchLoaded || ytOpening) && !ytIdle) ytIdle = setTimeout(closeYoutube, 180000);
    if (bare) stage.replaceChildren();
    else if (route === 'settings') drawSettings(stage);
    else if (route === 'results') drawResults(stage, arg);
    else if (route === 'page') drawPage(stage, arg);
    else if (route === 'lyrics') drawLyrics(stage);
    else if (route === 'player') drawBig(stage);
    else if (route === 'playlist' && playlist(openId)) drawPlaylist(stage, playlist(openId));
    else { route = 'home'; openId = null; arg = ''; drawHome(stage); }
    stage.dataset.place = place;
    stage.scrollTop = top;
    paintBack();
    $('tabs').hidden = route !== 'results' && route !== 'youtube';
    $('tabs').dataset.at = tab;
    for (const b of $('tabs').children) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
    if (route === 'home') $('go-home').setAttribute('aria-current', 'true'); else $('go-home').removeAttribute('aria-current');
    $('open-settings').setAttribute('aria-pressed', String(route === 'settings'));
    paintBar();
    paintMarks();
    layout();
  }
  const heading = (text, more, fn) => el('div', { class: 'head' }, el('h2', {}, text), more ? el('button', { class: 'link', onclick: fn }, more) : null);
  const waitRows = (n) => Array.from({ length: n }, () => el('div', { class: 'row wait' }, el('i'), el('div', { class: 't' }, el('b'), el('span'))));
  const trackOf = new WeakMap();
  function trackRow(t, play, o) {
    o = o || {};
    const r = el('div', { class: 'row', role: 'button', tabindex: 0, 'data-id': t.id, 'data-uid': t.uid, 'aria-label': 'Play ' + t.title + ', ' + t.author, onclick: play },
      o.num ? lead(el('i', { class: 'num' }, String(o.num)), play, 'numbered') : lead(el('img', { src: t.art || thumb(t.id), alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' }), play, t.video ? 'film' : ''),
      el('div', { class: 't' }, el('b', { title: t.title }, t.title), el('span', { class: 'by' }, ...names(t.author, t.by), o.album && t.album && t.album !== t.title ? ', from ' + t.album : null)),
      el('time', {}, t.len ? L.clock(t.len) : ''),
      el('button', { class: 'icon x', title: 'Add to playlist', 'aria-label': 'Add ' + t.title + ' to a playlist', onclick: (e) => { e.stopPropagation(); openMenu(e.currentTarget, t); }, html: svg('M12 5v14M5 12h14') }));
    r.onkeydown = (e) => { if (e.key === 'Enter' && e.target === r) play(); };
    trackOf.set(r, t);
    return r;
  }
  function trackList(title, tracks, few, o) {
    if (!tracks.length) return [];
    o = o || {};
    const box = el('div', { class: 'rows' + (o.wide ? ' wide' : '') });
    let all = false;
    const more = el('button', { class: 'link', onclick: () => { all = !all; fill(); } });
    const row = (t, i) => trackRow(t, () => pick(t, o.single ? { kind: 'single' } : { kind: 'playlist', items: tracks, at: i, word: o.word || 'list', page: o.page }), { album: o.album, num: o.num && i + 1 });
    function fill() {
      const shown = all ? tracks : tracks.slice(0, few);
      box.replaceChildren(...shown.map(row));
      more.textContent = all ? 'Show fewer' : 'Show more';
      paintMarks();
    }
    const h = title ? heading(title) : null;
    if (h && tracks.length > few) h.append(more);
    fill();
    if (!tracks.next) return [h, box].filter(Boolean);
    const end = el('p', { class: 'pl-meta end' }, 'Loading more songs.');
    tracks.grown = (add) => { if (box.isConnected) { box.append(...add.map((t) => row(t, tracks.indexOf(t)))); if (!tracks.next) end.remove(); paintMarks(); } };
    const look = new IntersectionObserver((seen) => {
      if (!seen.some((x) => x.isIntersecting)) return;
      look.disconnect();
      if (end.isConnected) moreOf(tracks).then((ok) => { if (ok && tracks.next) look.observe(end); else if (!ok) end.textContent = 'The rest of this list could not be loaded.'; });
    }, { root: $('stage'), rootMargin: '900px' });
    look.observe(end);
    return [h, box, end].filter(Boolean);
  }
  function playTile(t) {
    if (t.kind === 'track') return pick(t.track, { kind: 'single' });
    if (cur && ctx.page === t.id && state !== 'ended') return toggle();
    ask('page', t.id).promise.then((p) => {
      const main = p && p.parts[0] ? p.parts[0].tracks : [];
      if (!main.length) return toast(t.title + ' could not be played.');
      if (main.next === undefined && p.kind !== 'artist') { main.next = p.parts[0].next; main.endless = /^VLRD(?!CLAK)/.test(p.id); }
      pick(main[0], { kind: 'playlist', items: main, at: 0, word: p.kind === 'album' ? 'album' : 'list', page: t.id });
    });
  }
  function openTile(t, from) { if (t.kind === 'track') pick(t.track, { kind: 'single' }); else openPage(t.id, from); }
  function tileRow(title, tiles) {
    if (!tiles.length) return [];
    const box = el('div', { class: 'tiles one' }, ...tiles.map((t) => el('div', { class: 'tile ' + t.kind, title: t.title, 'data-page': t.kind === 'track' ? null : t.id, onclick: (e) => openTile(t, e.currentTarget.querySelector('img')) },
      el('button', { 'aria-label': 'Open ' + t.title }, el('span', { class: 'art' }, t.art ? el('img', { src: t.art, alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' }) : null), el('b', {}, t.title)),
      el('button', { class: 'tile-play', title: 'Play', 'aria-label': 'Play ' + t.title, tabindex: -1, html: svg(ICONS.play, 'fill'), onclick: (e) => { e.stopPropagation(); playTile(t); } }),
      el('span', {}, ...names(t.sub, t.by)))));
    const h = heading(title);
    if (tiles.length > 5) { const m = el('button', { class: 'link', onclick: () => { m.textContent = box.classList.toggle('one') ? 'Show more' : 'Show fewer'; } }, 'Show more'); h.append(m); }
    return [h, box];
  }

  function drawResults(stage, q) {
    const parts = ['songs', 'videos', 'albums', 'artists'].map((w) => ask(w, q)), [songs, videos, albums, artists] = parts;
    const steady = { get done() { return songs.done && artists.done; }, get data() { return songs.data; }, promise: Promise.all([songs.promise, artists.promise]) };
    const none = el('div', { class: 'welcome', hidden: '' }, el('h2', {}, 'No music found'), el('p', {}, 'YouTube Music has nothing for this. All of YouTube may have it.'), el('button', { class: 'main', onclick: () => setTab('youtube') }, 'Search all of YouTube'));
    const end = el('p', { class: 'pl-meta end' }, 'Not what you wanted? ', el('button', { class: 'link', onclick: () => setTab('youtube') }, 'Search all of YouTube'));
    stage.replaceChildren(
      filled(artists, (d) => d.filter((x) => x.exact).slice(0, 1).map((t) => el('button', { class: 'exact', 'data-page': t.id, onclick: (e) => openTile(t, e.currentTarget.querySelector('img')) }, t.art ? el('img', { src: t.art, alt: '' }) : el('i'), el('span', {}, el('b', {}, t.title), el('span', {}, t.sub)))), []),
      el('div', { class: 'duo' },
        filled(steady, (d) => trackList('Songs', d, 6, { single: true, album: true }), [heading('Songs'), ...waitRows(6)]),
        filled(videos, (d) => trackList('Videos', d, 6, { single: true }), [heading('Videos'), ...waitRows(6)])),
      filled(albums, (d) => tileRow('Albums and singles', d), []),
      filled(artists, (d) => tileRow('Artists', d.filter((x) => !x.exact)), []), none, end);
    const check = () => { if (parts.every((x) => x.done)) { const empty = parts.every((x) => x.data && !x.data.length); none.hidden = !empty; end.hidden = empty; } };
    check();
    parts.forEach((x) => x.promise.then(check));
  }

  function drawPage(stage, id) {
    stage.replaceChildren(filled(ask('page', id), (p) => {
      const main = p.parts[0] ? p.parts[0].tracks : [], artist = p.kind === 'artist';
      const word = p.kind === 'album' ? 'album' : 'list';
      if (main[0]) ambient(main[0].id);
      if (p.parts[0] && main.next === undefined) { main.next = p.parts[0].next; main.endless = /^VLRD(?!CLAK)/.test(p.id); }
      const out = [p.wide ? el('div', { class: 'banner' }, el('img', { src: p.wide, alt: '', draggable: 'false', onload: (e) => rise(e.target, 0, 500) })) : null, el('div', { class: 'cover-head ' + p.kind + (p.wide ? ' on-banner' : '') }, p.art && !p.wide ? el('img', { src: sized(p.art, 196), alt: '' }) : null,
        el('div', {}, el('h2', {}, p.title), p.by ? el('button', { class: 'link', disabled: p.by.id ? null : '', onclick: () => go('page', { arg: p.by.id }) }, p.by.title) : null,
          p.sub ? el('span', { class: 'pl-meta' }, p.sub) : null,
          main.length ? el('div', { class: 'acts' }, el('button', { class: 'main', onclick: () => pick(main[0], { kind: 'playlist', items: main, at: 0, word, page: p.id }) }, 'Play'),
            artist ? null : el('button', { class: 'plain', onclick: () => keep(p.title, main) }, 'Save to my playlists')) : null))].filter(Boolean);
      if (!artist) return out.concat(main.length ? trackList('', main, 5000, { word, page: p.id, num: p.kind === 'album' }) : [el('p', { class: 'pl-meta' }, 'There is nothing here that can be played.')]);
      for (const s of p.parts) {
        if (s.tracks.length) { const l = trackList(s.title, s.tracks, 5, { album: true }); if (s.more) l[0].append(el('button', { class: 'link', onclick: () => go('page', { arg: s.more }) }, 'Show all')); out.push(...l); }
        out.push(...tileRow(s.title, s.tiles));
      }
      return out;
    }, waitRows(8)));
  }

  const sung = new Map();
  let lrcOff = 0;
  async function lrclib(path, params) {
    if (Date.now() < lrcOff) return null;
    try {
      const r = await fetch('https://lrclib.net/api/' + path + '?' + new URLSearchParams(params), { headers: { 'Lrclib-Client': 'Onde ' + version + ' (personal music player)' }, signal: AbortSignal.timeout(6000), credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (r.status === 429 || r.status === 503) lrcOff = Date.now() + (+r.headers.get('Retry-After') || 60) * 1000;
      return r.ok ? await r.json() : null;
    } catch (_) { return null; }
  }
  function wordsFor(track) {
    const id = track.playId, old = sung.get(id);
    if (old) return old;
    const x = (async () => {
      if (track.view === 'music') await Promise.race([ask('origin', id).promise.then((o) => { track.heard = o && o.heard; }), new Promise((r) => setTimeout(r, 2500))]);
      const h = track.heard || {}, heard = { title: h.title || track.title, artists: h.artists && h.artists.length ? h.artists : [track.author], len: Math.round(dur) || h.len || track.len };
      let r = null;
      if (heard.title && heard.len) {
        r = await lrclib('get', { track_name: heard.title, artist_name: heard.artists[0], duration: heard.len });
        if (!r || !r.syncedLyrics) r = L.pickLyrics(await lrclib('search', { track_name: L.bare(heard.title), artist_name: heard.artists[0] }), heard) || L.pickLyrics(await lrclib('search', { q: L.bare(heard.title) }), heard) || r;
      }
      const lines = r && L.parseLrc(r.syncedLyrics);
      if (lines && lines.length) return { lines };
      const own = track.view === 'music' ? await ask('lyrics', id).promise : null;
      if (own && own.text) return { text: own.text, source: own.source };
      if (r && r.plainLyrics) return { text: r.plainLyrics, source: 'Source: LRCLIB' };
      if (track.view === 'music' && own === null) { sung.delete(id); return { failed: true }; }
      return {};
    })();
    sung.set(id, x);
    if (sung.size > 60) sung.delete(sung.keys().next().value);
    return x;
  }
  let singing = null, singTimer = 0, freeTimer = 0;
  function follow() {
    clearTimeout(singTimer);
    const s = singing;
    if (!s || !s.box.isConnected || quiet || document.hidden) return;
    const t = position() + 0.2;
    let i = s.lines.length - 1;
    while (i >= 0 && s.lines[i].t > t) i--;
    if (i !== s.at) {
      const far = Math.abs(i - s.at) > 6;
      if (s.rows[s.at]) { s.rows[s.at].classList.remove('now'); s.rows[s.at].removeAttribute('aria-current'); }
      s.at = i;
      if (s.rows[i]) { s.rows[i].classList.add('now'); s.rows[i].setAttribute('aria-current', 'true'); }
      if (!s.free) toLine(far);
    }
    if (state === 'playing' && s.lines[i + 1]) singTimer = setTimeout(follow, Math.min(20000, Math.max(15, (s.lines[i + 1].t - t) * 1000 + 4)));
  }
  function toLine(at) {
    const s = singing, r = s && s.rows[Math.max(0, s.at)];
    if (r) s.box.scrollTo({ top: r.offsetTop - s.box.clientHeight * 0.34, behavior: at === true || still.matches ? 'instant' : 'smooth' });
  }
  function letGo() {
    const s = singing;
    if (!s) return;
    s.free = true;
    s.box.classList.add('free');
    clearTimeout(freeTimer);
    freeTimer = setTimeout(() => { if (singing !== s) return; s.free = false; s.box.classList.remove('free'); toLine(); }, 3500);
  }
  function jump(line) {
    if (singing) { clearTimeout(freeTimer); singing.free = false; singing.box.classList.remove('free'); }
    const was = state;
    seek(line.t + 0.01);
    if (was === 'paused') toggle();
    follow();
  }
  function sing(box, done) {
    const id = cur && cur.ready ? cur.playId : '';
    if (box.dataset.song === id && box.firstChild) return;
    box.dataset.song = id;
    if (singing && singing.box === box) singing = null;
    box.replaceChildren();
    box.classList.remove('timed', 'free');
    if (!id) return;
    wordsFor(cur).then((d) => {
      if (box.dataset.song !== id || !box.isConnected) return;
      if (d.lines) {
        const rows = d.lines.map((x) => el('button', { class: x.text ? 'line' : 'line gap', tabindex: -1, onclick: () => jump(x), 'aria-label': x.text ? null : 'Music' }, ...(x.text ? [x.text] : [el('i'), el('i'), el('i')])));
        box.classList.add('timed');
        box.replaceChildren(...rows, el('p', { class: 'pl-meta' }, 'Lyrics from LRCLIB. Click a line to go there.'));
        singing = { box, lines: d.lines, rows, at: -2, free: false };
        box.scrollTop = 0;
        follow();
        toLine(true);
      } else {
        box.replaceChildren(el('p', { class: 'lyrics' }, d.text || ''), el('p', { class: 'pl-meta' }, d.text ? d.source || '' : d.failed ? 'The lyrics could not be loaded.' : 'No lyrics were found for this one.'));
        box.scrollTop = 0;
      }
      rise(box, 10, 300);
      if (done) done(!!(d.lines || d.text));
    });
  }
  const wordsBox = () => { const b = el('div', { class: 'words', tabindex: 0, 'aria-label': 'Lyrics', onwheel: letGo, ontouchmove: letGo, onpointerdown: (e) => { if (e.target === b) letGo(); }, onkeydown: (e) => { if (/^(Arrow|Page|Home|End)/.test(e.key)) letGo(); } }); return b; };

  function drawLyrics(stage) {
    if (!cur) return stage.replaceChildren(el('div', { class: 'welcome' }, el('h2', {}, 'Lyrics'), el('p', {}, 'Play a song and its words appear here.')));
    let box = stage.querySelector(':scope > .words');
    if (!box) { box = wordsBox(); stage.replaceChildren(el('div', { class: 'lyric-head' }, el('h2'), el('span', { class: 'pl-meta' })), box); }
    stage.querySelector('h2').textContent = cur.title;
    stage.querySelector('.lyric-head span').textContent = cur.author;
    sing(box);
  }

  let calmTimer = 0, full = false;
  function stir() {
    clearTimeout(calmTimer);
    document.body.classList.remove('calm');
    if (route !== 'player') return;
    calmTimer = setTimeout(() => { if (route === 'player' && $('menu').hidden && dragging == null && !document.querySelector('.looks:hover, #bar:hover, #queue.open:hover')) document.body.classList.add('calm'); }, 2600);
  }
  document.addEventListener('pointermove', () => { if (route === 'player') stir(); }, { passive: true });
  function setFull(on) { if (on !== full) { full = on; toHost('full', on ? '1' : '0'); document.body.classList.toggle('full', on); paintFull(); stir(); } }
  function paintFull() { const b = document.querySelector('.looks .f'); if (!b) return; b.title = full ? 'Leave full screen (F11)' : 'Full screen (F11)'; b.setAttribute('aria-label', b.title); b.querySelector('path').setAttribute('d', full ? 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5' : 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'); }
  const fine = (u) => sized(u, Math.max(480, Math.min(innerHeight - 192, innerWidth * 0.46)));
  function drawBig(stage) {
    let v = stage.querySelector('.big-view');
    if (!v) {
      v = el('div', { class: 'big-view' },
        el('div', { class: 'big-cover', ondblclick: () => setFull(!full) }, el('img', { alt: '', draggable: 'false' })),
        el('div', { class: 'big-side' }, el('div', { class: 'big-names' }, el('h2'), el('p')), wordsBox()),
        el('div', { class: 'looks' },
          el('button', { class: 'icon f', onclick: () => setFull(!full), html: '<svg viewBox="0 0 24 24"><path/></svg>' }),
          el('button', { class: 'icon', title: 'Close (Esc)', 'aria-label': 'Close the big player', onclick: () => closeBig(), html: svg('M6 6l12 12M18 6L6 18') })));
      v.onpointermove = (e) => lean(v, e);
      v.onpointerleave = () => lean(v, null);
      stage.replaceChildren(v);
      paintFull();
      stir();
    }
    paintBig();
  }
  const NEAR = 48;
  let leanAt = 0, leaning = false;
  function lean(v, e) {
    if (still.matches || picture !== 'off') return;
    const c = v.querySelector('.big-cover'), b = v.getBoundingClientRect(), w = c.offsetWidth / 2, h = c.offsetHeight / 2;
    const dx = e ? e.clientX - b.left - c.offsetLeft - w : 0, dy = e ? e.clientY - b.top - c.offsetTop - h : 0;
    const away = e ? Math.hypot(Math.max(0, Math.abs(dx) - w), Math.max(0, Math.abs(dy) - h)) : NEAR, k = Math.max(0, 1 - away / NEAR);
    if (!k && !leaning) return;
    leaning = k > 0;
    cancelAnimationFrame(leanAt);
    leanAt = requestAnimationFrame(() => {
      const much = 3.2 * k * k * (3 - 2 * k), part = (d, half) => Math.max(-1, Math.min(1, d / half)) * much;
      c.style.setProperty('--ry', part(dx, w).toFixed(2) + 'deg');
      c.style.setProperty('--rx', (-part(dy, h)).toFixed(2) + 'deg');
    });
  }
  function paintBig() {
    const v = document.querySelector('.big-view');
    if (!v) return;
    if (!cur) { v.classList.add('alone'); v.querySelector('h2').textContent = 'Nothing playing'; v.querySelector('p').replaceChildren(); v.querySelector('.words').replaceChildren(); return; }
    const box = v.querySelector('.big-cover'), art = cur.art || 'https://i.ytimg.com/vi/' + cur.playId + '/hq720.jpg';
    if (box.dataset.art !== art) {
      box.dataset.art = art;
      const old = box.querySelector('img:not(.ghost)'), img = el('img', { alt: '', draggable: 'false' });
      for (const g of box.querySelectorAll('.ghost')) g.remove();
      old.className = 'ghost';
      old.before(img);
      const there = () => { if (old.isConnected) old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 420, easing: 'ease', fill: 'forwards' }).finished.then(() => old.remove(), () => {}); };
      img.onload = () => { there(); if (fine(art) !== art && img.src === art) { const sharp = new Image(); sharp.onload = () => { if (box.dataset.art === art) img.src = sharp.src; }; sharp.src = fine(art); } };
      img.onerror = () => { if (!/mqdefault/.test(img.src)) img.src = thumb(cur.playId); else there(); };
      img.src = art;
    }
    const h = v.querySelector('h2');
    if (h.textContent !== cur.title) { h.textContent = cur.title; rise(v.querySelector('.big-names'), 8); }
    const p = v.querySelector('p'), album = cur.from && cur.from.album, key = JSON.stringify([cur.author, cur.from]);
    if (p.dataset.key !== key) { p.dataset.key = key; p.replaceChildren(...names(cur.author, cur.from && cur.from.artists), ...(album ? [', from ', el('button', { class: 'name', 'data-page': album.id, title: 'Open ' + album.title, onclick: () => go('page', { arg: album.id }) }, album.title)] : [])); }
    box.classList.toggle('film', picture !== 'off' || !!ad);
    sing(v.querySelector('.words'), (any) => {
      if (v.classList.contains('alone') === !any) return;
      const turn = () => { v.classList.toggle('alone', !any); layout(); };
      if (!document.startViewTransition || still.matches || picture !== 'off') return turn();
      box.style.viewTransitionName = 'hero';
      glide(turn).finished.finally(() => { box.style.viewTransitionName = ''; });
    });
  }

  function grow(change, from, to) {
    const a = document.querySelector(from);
    if (!document.startViewTransition || still.matches || !a || !a.getClientRects().length || picture !== 'off' || $('stage').classList.contains('bare')) { change(); return arrive(); }
    a.style.viewTransitionName = 'hero';
    let b = null;
    glide(() => { change(); a.style.viewTransitionName = ''; b = document.querySelector(to); if (b) b.style.viewTransitionName = 'hero'; }).finished.finally(() => { if (b) b.style.viewTransitionName = ''; });
  }
  const openBig = () => { if (cur && route !== 'player') grow(() => go('player', { still: true }), '#cover', '.big-cover'); };
  const closeBig = () => { if (route === 'player') grow(() => back(true), '.big-cover', '#cover'); };

  function drawHome(stage) {
    if (account.known && !account.logged) {
      return stage.replaceChildren(el('div', { class: 'welcome' }, el('h2', {}, 'Sign in with your Google account'),
        el('p', {}, 'Free or Premium, both work. You sign in on Google’s own page, once. Your password never passes through this app.'),
        el('button', { class: 'main', onclick: signIn }, 'Sign in with Google')));
    }
    if (!account.known) return stage.replaceChildren(el('section', { class: 'part' }, ...waitRows(8)));
    stage.replaceChildren(filled(ask('home', ''), (d) => { const first = d.find((s) => s.tracks.length); if (first) ambient(first.tracks[0].id); return d.length ? d.flatMap((s) => trackList(s.title, s.tracks, 8, { wide: true }).concat(tileRow(s.title, s.tiles)))
      : [el('div', { class: 'welcome' }, el('h2', {}, 'Search for something to hear'), el('p', {}, 'Songs, albums, remixes, live sets: anything on YouTube.'))]; }, waitRows(8)));
  }

  function drawSettings(stage) {
    const s = cur && cur.sound;
    const styles = el('div', { class: 'styles', role: 'radiogroup', 'aria-label': 'Style' }, ...L.THEMES.map((t) => {
      const b = el('button', { role: 'radio', 'aria-checked': String(lib.settings.theme === t), onclick: () => { const turn = () => { lib.settings.theme = t; save(); applyTheme(); light(lit, true); render(); document.querySelector('.styles [aria-checked=true]').focus(); }; if (document.startViewTransition) glide(turn); else turn(); } },
        el('div', { class: 'pic', 'data-theme': t }, el('i'), el('i'), el('i')), THEME_NAME[t]);
      b.style.setProperty('--picked', css('accent'));
      return b;
    }));
    stage.replaceChildren(el('div', { class: 'settings' }, el('h2', {}, 'Settings'),
      el('h3', {}, 'Style'), styles,
      el('h3', {}, 'Sound'),
      el('p', {}, 'Onde always takes the best sound YouTube offers for each track and changes nothing about it. ' + 'Keep the volume here at 10 and set the volume on your headphones or speakers to lose nothing.'),
      el('dl', { class: 'facts' }, el('dt', {}, 'Now playing'), el('dd', {}, s ? s.codec + ', ' + (s.kbps ? s.kbps + ' kbps' : '') + (s.khz ? ', ' + s.khz + ' kHz' : '') : 'Nothing')),
      el('h3', {}, 'Account'),
      el('p', {}, !account.known ? 'Connecting to YouTube.' : !account.logged ? 'Not signed in. Onde works with any Google account, free or Premium.' : account.premium ? 'Premium account. You get the best sound YouTube has, without ads.' : 'Free account. You get the best sound YouTube gives without Premium. Premium adds higher quality and removes the ads.'),
      account.known && !account.logged ? el('button', { class: 'main', onclick: signIn }, 'Sign in with Google') : null,
      account.logged ? el('button', { class: 'plain', onclick: () => { account = { known: false, logged: false, premium: false }; if (cur) { req++; cur = null; state = 'idle'; } engines.music.loaded = false; closeYoutube(); cache.clear(); trail = []; route = 'home'; toHost('signout'); render(); } }, 'Sign out') : null,
      el('p', { style: 'margin-top:34px' }, 'Onde ' + version)));
  }

  function drawPlaylist(stage, p) {
    const name = el('input', { class: 'pl-name', 'aria-label': 'Playlist name', maxlength: 80, spellcheck: 'false', title: 'Click to rename' });
    name.value = p.name;
    const commit = () => { const v = name.value.trim(); if (v && v !== p.name) { p.name = v; save(); changedLists(); } name.value = p.name; };
    name.onblur = commit;
    name.onkeydown = (e) => { if (e.key === 'Enter') name.blur(); if (e.key === 'Escape') { name.value = p.name; name.blur(); } };
    const list = el('ul', { class: 'rows' });
    const upTo = (n) => { if (list.children.length < Math.min(n, p.items.length)) list.append(...p.items.slice(list.children.length, n).map((t) => rowOf(p, t))); };
    const lines = () => { upTo(list.children.length + 150); if (list.isConnected && list.children.length < p.items.length) return requestAnimationFrame(lines); list.style.minHeight = ''; paintMarks(); };
    upTo(Math.ceil(((stage.dataset.place === 'playlist\n' + arg + '\n' + p.id ? stage.scrollTop : goingTo) + innerHeight) / 58) + 10);
    if (list.children.length < p.items.length) { list.style.minHeight = p.items.length * 58 + 'px'; requestAnimationFrame(lines); }
    stage.replaceChildren(el('div', { class: 'pl-head' }, el('div', {}, name, el('span', { class: 'pl-meta' }, p.items.length + (p.items.length === 1 ? ' track, ' : ' tracks, ') + L.total(p.items))),
      el('button', { class: 'plain', onclick: () => removePlaylist(p) }, 'Delete playlist'),
      el('button', { class: 'main', disabled: p.items.length ? null : '', onclick: () => pick(p.items[0], { kind: 'playlist', id: p.id, at: 0 }) }, 'Play')),
    p.items.length ? list : el('p', { class: 'pl-meta' }, 'Empty so far. Search for a track and press + on it.'));
    sortable(list, stage, () => upTo(p.items.length), (f, t) => { L.move(p.items, f, t); save(); paintBar(); paintQueue(); }, (i) => pick(p.items[i], { kind: 'playlist', id: p.id, at: i }));
  }
  const grip = () => el('span', { class: 'grip', title: 'Drag to move', html: '<svg viewBox="0 0 24 24" class="fill"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>' });
  function rowOf(p, t) {
    const r = el('li', { class: 'row', tabindex: 0, 'data-uid': t.uid, 'data-id': t.id, 'aria-label': t.title + ', ' + t.author + '. Enter plays, Alt with arrow keys moves.' },
      grip(),
      lead(el('img', { src: t.art || thumb(t.id), alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' }), () => pick(t, { kind: 'playlist', id: p.id, at: p.items.indexOf(t) })),
      el('div', { class: 't' }, el('b', {}, t.title), el('span', { class: 'by' }, ...names(t.author, t.by))),
      el('time', {}, t.len ? L.clock(t.len) : ''),
      el('button', { class: 'icon x', title: 'Remove from playlist', 'aria-label': 'Remove ' + t.title, onclick: (e) => { e.stopPropagation(); removeTrack(p, t); }, html: '<svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7L7 17"/></svg>' }));
    trackOf.set(r, t);
    r.onkeydown = (e) => {
      if (e.target !== r) return;
      const i = p.items.indexOf(t);
      if (e.key === 'Enter') pick(t, { kind: 'playlist', id: p.id, at: i });
      else if (e.key === 'Delete') removeTrack(p, t);
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const to = i + (e.key === 'ArrowUp' ? -1 : 1);
        if (to < 0 || to >= p.items.length) return;
        if (e.altKey) { L.move(p.items, i, to); save(); render(); }
        const f = document.querySelectorAll('.row')[to];
        if (f) f.focus();
      }
    };
    return r;
  }
  function removeTrack(p, t) {
    const i = p.items.indexOf(t);
    if (i < 0) return;
    p.items.splice(i, 1);
    if (cur && ctx.kind === 'playlist' && ctx.id === p.id) { if (t.uid === cur.uid) ctx.at = i; else if (i < ctx.at) ctx.at--; }
    save(); render(); tellLists();
    toast('Removed ' + t.title + '.', 'Undo', () => { p.items.splice(Math.min(i, p.items.length), 0, t); save(); render(); });
  }
  function removePlaylist(p) {
    const i = lib.playlists.indexOf(p);
    lib.playlists.splice(i, 1);
    save(); back(); tellLists();
    toast('Deleted ' + p.name + '.', 'Undo', () => { lib.playlists.splice(i, 0, p); save(); tellLists(); openPlaylist(p.id); });
  }

  function sortable(list, stage, all, moved, clicked) {
    const H = 58;
    list.onpointerdown = (e) => {
      const row = e.target.closest('.row'), go = e.target.closest('.go,.name');
      if (e.button !== 0 || !row || e.target.closest('button') && !go) return;
      const held = e.pointerType !== 'touch' || !!e.target.closest('.grip');
      let slid = false;
      if (all) all();
      const rows = [...list.children], from = rows.indexOf(row), y0 = e.clientY, s0 = stage.scrollTop;
      let on = false, to = from, y = y0, timer = 0;
      const place = () => {
        const dy = y - y0 + stage.scrollTop - s0;
        row.style.transform = 'translateY(' + Math.max(-from * H, Math.min((rows.length - 1 - from) * H, dy)) + 'px)';
        const t = Math.max(0, Math.min(rows.length - 1, from + Math.round(dy / H)));
        if (t === to) return;
        to = t;
        rows.forEach((r, i) => { if (r !== row) r.style.transform = i > from && i <= to ? 'translateY(-' + H + 'px)' : i < from && i >= to ? 'translateY(' + H + 'px)' : ''; });
      };
      const moveTo = (ev) => {
        y = ev.clientY;
        if (!held) { if (Math.abs(y - y0) > 8) slid = true; return; }
        if (!on) {
          if (Math.abs(y - y0) < 5) return;
          on = true;
          list.classList.add('dragging'); row.classList.add('held');
          list.setPointerCapture(e.pointerId);
          timer = setInterval(() => {
            const b = stage.getBoundingClientRect(), d = y < b.top + 50 ? y - b.top - 50 : y > b.bottom - 50 ? y - b.bottom + 50 : 0;
            if (d) { stage.scrollTop += Math.max(-18, Math.min(18, d / 3)); place(); }
          }, 16);
        }
        place();
      };
      const done = (ev) => {
        list.onpointermove = list.onpointerup = list.onpointercancel = null;
        window.removeEventListener('keydown', esc, true);
        clearInterval(timer);
        const drop = ev && ev.type === 'pointerup';
        if (on) {
          list.classList.remove('dragging'); row.classList.remove('held');
          rows.forEach((r) => { r.style.transform = ''; });
          if (drop && to !== from) {
            list.insertBefore(row, to > from ? rows[to].nextSibling : rows[to]);
            moved(from, to);
          }
        } else if (drop && !go && !slid) clicked(from);
      };
      const esc = (k) => { if (k.key === 'Escape') { k.stopPropagation(); done(); } };
      window.addEventListener('keydown', esc, true);
      list.onpointermove = moveTo;
      list.onpointerup = list.onpointercancel = done;
    };
  }

  let sent = '';
  function layout() {
    $('cover').classList.toggle('wide', !!cur && (picture === 'small' || !!ad));
    const r = devicePixelRatio;
    const box = (e) => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map((v) => Math.round(v * r)).join(' '); };
    const place = { search: '', music: '', video: '' };
    const typing = !$('suggest').hidden;
    const room = () => { const b = $('stage').getBoundingClientRect(), w = $('queue').classList.contains('open') ? $('queue').offsetWidth : 0; return [b.left, b.top, b.width - w, b.height].map((v) => Math.round(v * r)).join(' '); };
    if (route === 'youtube' && !typing && $('menu').hidden) place.search = room();
    if (route === 'signin') place.music = box($('stage'));
    else if (cur && picture === 'large' && !typing) place[cur.view] = room();
    else if (cur && (picture === 'small' || ad) && $('menu').hidden) place[cur.view] = box(document.querySelector('.big-cover') || $('cover'));
    const text = Object.entries(place).map(([k, v]) => k + ' ' + (v || 'off')).join('\n');
    if (text !== sent) { sent = text; toHost('layout', text); }
  }
  new ResizeObserver(layout).observe($('stage'));
  $('stage').addEventListener('scroll', () => $('top').classList.toggle('under', $('stage').scrollTop > 6), { passive: true });
  window.addEventListener('resize', layout);

  $('search').onsubmit = (e) => { e.preventDefault(); search($('q').value.trim()); };
  $('back').onclick = () => back();
  $('queue-open').onclick = () => openQueue(!$('queue').classList.contains('open'));
  $('queue-close').onclick = () => openQueue(false);
  $('big').onclick = () => { if (route === 'player') closeBig(); else openBig(); };
  $('open-settings').onclick = () => { if (route === 'settings') back(); else go('settings'); };
  $('go-home').onclick = () => go('home');
  $('lyrics').onclick = () => { if (route === 'lyrics') back(); else go('lyrics'); };
  $('song-only').onclick = songOnly;
  function setTab(t) { tab = t; if (query) go(t === 'youtube' ? 'youtube' : 'results', { arg: query }); }
  for (const b of $('tabs').children) b.onclick = () => setTab(b.dataset.tab);
  let tabTimer = 0;
  const yt = $('tabs').querySelector('[data-tab=youtube]');
  yt.onpointerenter = () => { tabTimer = setTimeout(() => { if (query && route !== 'youtube' && !searchLoaded && !ytOpening) { showYoutube(query); ytIdle = setTimeout(closeYoutube, 45000); } }, 110); };
  yt.onpointerleave = () => clearTimeout(tabTimer);

  let typeTimer = 0, choice = -1, typedNow = '';
  function closeSuggest() { clearTimeout(typeTimer); typedNow = ''; if ($('suggest').hidden) return; $('suggest').hidden = true; $('q').setAttribute('aria-expanded', 'false'); choice = -1; layout(); }
  function choose(i) {
    const all = [...$('suggest').querySelectorAll('[role=option]')];
    if (!all.length) return;
    choice = (i + all.length + 1) % (all.length + 1);
    all.forEach((x, k) => x.setAttribute('aria-selected', String(k === choice)));
    if (all[choice]) { all[choice].scrollIntoView({ block: 'nearest' }); $('q').setAttribute('aria-activedescendant', all[choice].id); } else $('q').removeAttribute('aria-activedescendant');
  }
  function drawSuggest(d) {
    const opt = (props, ...kids) => el('div', Object.assign({ role: 'option', 'aria-selected': 'false' }, props), ...kids);
    const items = d.words.map((w) => opt({ class: 'word', onclick: () => search(w) }, el('span', { class: 'mag', html: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>' }), w))
      .concat(d.songs.map((t) => opt({ class: 'song', onclick: () => { closeSuggest(); $('q').blur(); pick(t, { kind: 'single' }); }, onpointerenter: () => warm(t) }, el('img', { src: t.art || thumb(t.id), alt: '' }), el('div', { class: 't' }, el('b', {}, t.title), el('span', {}, t.author)))));
    if (!items.length) return closeSuggest();
    items.forEach((x, i) => { x.id = 'option-' + i; });
    choice = -1;
    $('suggest').replaceChildren(...items);
    if ($('suggest').hidden) { $('suggest').hidden = false; $('q').setAttribute('aria-expanded', 'true'); layout(); }
  }
  $('q').oninput = () => {
    const q = typedNow = $('q').value.trim();
    clearTimeout(typeTimer);
    if (!q) return closeSuggest();
    typeTimer = setTimeout(() => ask('suggest', q).promise.then((d) => { if (d && typedNow === q && document.activeElement === $('q')) drawSuggest(d); }), 110);
  };
  $('q').onkeydown = (e) => {
    if ($('suggest').hidden) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); choose(choice + (e.key === 'ArrowDown' ? 1 : -1)); }
    else if (e.key === 'Escape') { e.preventDefault(); closeSuggest(); }
    else if (e.key === 'Enter' && choice >= 0) { const x = $('suggest').querySelectorAll('[role=option]')[choice]; if (x) { e.preventDefault(); x.click(); } }
  };
  $('q').onblur = closeSuggest;
  $('suggest').onpointerdown = (e) => e.preventDefault();
  $('new-list').onclick = () => { const p = L.createPlaylist(lib); save(); changedLists(); openPlaylist(p.id); nameField(); };
  $('play').onclick = toggle;
  $('prev').onclick = previous;
  $('next').onclick = () => next();
  $('mode').onclick = () => { lib.settings.mode = L.nextMode(lib.settings.mode, ctx.kind === 'single' && !!cur && !up.length); save(); paintBar(); lookAhead(); paintQueue(); };
  let hoverTimer = 0, hovered = null;
  document.addEventListener('pointerover', (e) => {
    const r = e.target.closest && e.target.closest('[data-page],.row');
    if (r === hovered) return;
    hovered = r;
    clearTimeout(hoverTimer);
    if (r && r.dataset.page) hoverTimer = setTimeout(() => { if (engines.music.loaded) ask('page', r.dataset.page); }, 110);
    else if (r && trackOf.has(r)) hoverTimer = setTimeout(() => warm(trackOf.get(r)), 90);
  });
  $('cover').onclick = () => { if (cur && cur.from && cur.from.album) openPage(cur.from.album.id, $('cover-img')); };
  $('picture').onclick = () => setPicture(picture !== 'off' ? 'off' : 'large');
  $('size').onclick = () => setPicture(picture === 'large' ? 'small' : 'large');
  const sendVolume = () => { for (const v of ['music', 'video']) tell(v, { c: 'volume', v: muted ? 0 : volume }); paintBar(); };
  const setVolume = (n) => { volume = Math.max(0, Math.min(10, n)) * 10; muted = false; lib.settings.volume = volume; save(); sendVolume(); };
  $('volume').oninput = (e) => setVolume(+e.target.value);
  let turned = 0, turnedAt = 0;
  if ($('loud')) $('loud').addEventListener('wheel', (e) => {
    e.preventDefault();
    const by = -Math.sign(e.deltaY) * Math.abs(e.wheelDeltaY || e.deltaY * 1.2);
    if (e.timeStamp - turnedAt > 250 || by * turned < 0) turned = 0;
    turnedAt = e.timeStamp;
    turned += by;
    const steps = Math.trunc(turned / 120);
    if (!steps) return;
    turned -= steps * 120;
    const was = muted ? 0 : volume / 10, n = Math.max(0, Math.min(10, was + steps));
    if (n !== was) setVolume(n);
  }, { passive: false });
  $('mute').onclick = () => { muted = !muted; if (!muted && !volume) volume = lib.settings.volume = 50; sendVolume(); };
  const bar = $('seek');
  const at = (e) => { const b = bar.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)) * dur; };
  bar.onpointerdown = (e) => { if (!cur || !dur || cur.live) return; bar.setPointerCapture(e.pointerId); dragging = at(e); paintTime(); };
  bar.onpointermove = (e) => { if (dragging != null) { dragging = at(e); paintTime(); } };
  bar.onpointerup = () => { if (dragging != null) { const s = dragging; dragging = null; seek(s); } };
  bar.onpointercancel = () => { dragging = null; };
  bar.onkeydown = (e) => { const d = { ArrowLeft: -5, ArrowRight: 5, PageDown: -30, PageUp: 30 }[e.key]; if (d) { e.preventDefault(); seek(position() + d); } };

  let menuFrom = null;
  function closeMenu() { if ($('menu').hidden) return; $('menu').hidden = true; menuFrom.setAttribute('aria-expanded', 'false'); layout(); }
  $('add-now').onclick = (e) => { e.stopPropagation(); openMenu(e.currentTarget, { id: cur.id, title: cur.title, author: cur.author, len: cur.len, art: cur.art, by: cur.from && cur.from.artists }); };
  function openMenu(button, t) {
    const again = !$('menu').hidden && menuFrom === button;
    closeMenu();
    if (again) return;
    menuFrom = button;
    $('menu').replaceChildren(el('button', { role: 'menuitem', onclick: () => enqueue(t, true) }, 'Play next'), el('button', { role: 'menuitem', onclick: () => enqueue(t) }, 'Add to queue'), el('hr'), el('button', { class: 'new', role: 'menuitem', onclick: () => add(t, null) }, 'New playlist'), ...lib.playlists.map((p) => el('button', { role: 'menuitem', onclick: () => add(t, p.id) }, p.name)));
    $('menu').hidden = false;
    button.setAttribute('aria-expanded', 'true');
    const b = button.getBoundingClientRect(), h = $('menu').offsetHeight, w = $('menu').offsetWidth;
    $('menu').style.left = Math.max(8, Math.min(innerWidth - w - 8, b.right - w < 8 ? b.left : b.right - w)) + 'px';
    $('menu').style.setProperty('--from', (b.left + b.width / 2 - parseFloat($('menu').style.left)) + 'px ' + (b.bottom + h + 10 > innerHeight ? '100%' : '0'));
    $('menu').style.top = Math.max(8, b.bottom + h + 10 > innerHeight ? b.top - h - 6 : b.bottom + 6) + 'px';
    layout();
    $('menu').querySelector('button').focus();
  }
  document.addEventListener('click', closeMenu);
  document.addEventListener('keydown', (e) => {
    if (!$('menu').hidden) {
      if (e.key === 'Escape') { closeMenu(); menuFrom.focus(); }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { const a = [...$('menu').querySelectorAll('button')]; e.preventDefault(); a[(a.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1) + a.length) % a.length].focus(); }
      return;
    }
    if (e.ctrlKey && 'kfl'.includes(e.key)) { e.preventDefault(); $('q').focus(); $('q').select(); return; }
    const t = e.target;
    if (e.altKey && e.key === 'ArrowLeft' && !t.closest('input,.row') && !$('back').hidden) { e.preventDefault(); back(); }
    if (e.key === ' ' && !t.closest('button,input:not([type=range])')) { e.preventDefault(); toggle(); }
    if (e.key === 'Escape' && route === 'video') setPicture('small');
    else if (e.key === 'Escape' && $('queue').classList.contains('open')) openQueue(false);
    else if (e.key === 'Escape' && route === 'player') { if (full) setFull(false); else closeBig(); }
    if (e.key === 'F11') { e.preventDefault(); if (e.repeat || !cur) return; if (route !== 'player') openBig(); setTimeout(() => setFull(!full), route === 'player' ? 0 : 60); }
    if (e.key.toLowerCase() === 'q' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.repeat && !t.closest('input')) openQueue(!$('queue').classList.contains('open'));
    if (e.key.toLowerCase() === 'f' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.repeat && !t.closest('input')) { if (route === 'player') closeBig(); else openBig(); }
  });

  wv.addEventListener('message', (e) => {
    const { from, m } = e.data;
    if (from === 'music' || from === 'video') return onEngine(from, m);
    if (from === 'search') return onSearch(m);
    if (from !== 'host') return;
    if (m.t === 'quiet') { quiet = m.on; document.body.classList.toggle('quiet', quiet); tickTock(); restNow(); if (!quiet) { paintTime(); follow(); } return; }
    if (m.t === 'full') { if (!m.on && full) { full = false; document.body.classList.remove('full'); paintFull(); } return; }
    if (m.t === 'init') {
      version = m.version;
      for (const text of [m.library, m.backup]) { if (text) try { lib = L.readLibrary(text); break; } catch (_) {} }
      volume = lib.settings.volume > 0 ? Math.max(1, Math.round(lib.settings.volume / 10)) * 10 : 0;
      applyTheme();
      render();
      toHost('open', 'music', 'https://music.youtube.com/');
    } else if (m.t === 'nav') onNav(m);
    else if (m.t === 'crashed') {
      if (engines[m.view]) { engines[m.view].loaded = false; if (cur && cur.view === m.view) { const p = position(), c = cur; setTimeout(() => start(c, ctx, { same: true, at: p }), 50); } }
      if (m.view === 'search') searchLoaded = false;
    } else if (m.t === 'key') { if (m.key === 'toggle') toggle(); else if (m.key === 'next') next(); else if (m.key === 'prev') previous(); }
    else if (m.t === 'quit') { writeNow(); toHost('quit'); }
  });
  toHost('ready');
})();
