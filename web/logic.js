(function (root) {
  'use strict';
  const MODES = ['stop', 'repeat', 'one', 'similar'];
  const THEMES = ['dark', 'black', 'light', 'neon', 'retro'];
  let n = 0;
  const uid = () => Date.now().toString(36) + (n++).toString(36) + Math.random().toString(36).slice(2, 6);

  const cover = (u) => (/^https:\/\/[\w.-]+\.(googleusercontent|ggpht)\.com\/[\w=./-]+$/.test(u || '') ? u.replace(/=w\d+-h\d+/, '=w120-h120') : '');
  const okTrack = (t) => t && typeof t.id === 'string' && /^[\w-]{11}$/.test(t.id);
  const people = (l) => (Array.isArray(l) ? l.filter((a) => a && /^UC[\w-]+$/.test(a.id) && a.title).map((a) => ({ id: a.id, title: String(a.title) })) : []);
  const cleanTrack = (t) => Object.assign({ uid: typeof t.uid === 'string' ? t.uid : uid(), id: t.id, title: String(t.title || 'Untitled'), author: String(t.author || ''), len: Math.max(0, +t.len || 0), art: cover(t.art) }, people(t.by).length ? { by: people(t.by) } : null);

  function readLibrary(text) {
    const d = JSON.parse(text);
    if (!d || typeof d !== 'object' || !Array.isArray(d.playlists)) throw new Error('not a library');
    const s = d.settings || {};
    return {
      v: 1,
      playlists: d.playlists.filter((p) => p && typeof p.id === 'string').map((p) => ({ id: p.id, name: String(p.name || 'Playlist'), items: (Array.isArray(p.items) ? p.items : []).filter(okTrack).map(cleanTrack) })),
      known: d.known && typeof d.known === 'object' && !Array.isArray(d.known) ? d.known : {},
      settings: { theme: THEMES.includes(s.theme) ? s.theme : 'dark', mode: MODES.includes(s.mode) ? s.mode : 'stop', volume: s.volume >= 0 && s.volume <= 100 ? +s.volume : 100 },
    };
  }
  const newLibrary = () => ({ v: 1, playlists: [], known: {}, settings: { theme: 'dark', mode: 'stop', volume: 100 } });

  function freeName(lib, base) {
    const names = new Set(lib.playlists.map((p) => p.name));
    if (!names.has(base)) return base;
    let i = 2;
    while (names.has(base + ' ' + i)) i++;
    return base + ' ' + i;
  }
  function createPlaylist(lib, name) {
    const p = { id: uid(), name: freeName(lib, name || 'New playlist'), items: [] };
    lib.playlists.push(p);
    return p;
  }
  function addTrack(pl, track) {
    if (!okTrack(track) || pl.items.some((i) => i.id === track.id)) return null;
    const item = cleanTrack({ id: track.id, title: track.title, author: track.author, len: track.len, art: track.art, by: track.by });
    pl.items.push(item);
    return item;
  }
  function move(list, from, to) {
    if (from === to || from < 0 || from >= list.length) return;
    list.splice(Math.max(0, Math.min(list.length - 1, to)), 0, list.splice(from, 1)[0]);
  }
  const nextMode = (m, single) => (single ? { stop: 'one', repeat: 'similar', one: 'similar', similar: 'stop' }[m] : MODES[(MODES.indexOf(m) + 1) % MODES.length]);

  function after(ctx, mode) {
    if (mode === 'one') return ctx.kind === 'similar' ? { do: ctx.upcoming.length ? 'upcoming' : 'similar' } : after(ctx, 'repeat');
    if (ctx.kind === 'playlist') {
      const i = ctx.items.findIndex((x) => x.uid === ctx.uid);
      const at = i >= 0 ? i + 1 : ctx.at;
      if (at < ctx.items.length) return { do: 'track', at };
      if (mode === 'repeat' && ctx.items.length) return { do: 'track', at: 0 };
    } else if (ctx.kind === 'similar') {
      if (mode === 'similar') return { do: ctx.upcoming.length ? 'upcoming' : 'similar' };
      if (mode === 'repeat') return { do: 'restart' };
      return { do: 'stop' };
    } else if (mode === 'repeat') return { do: 'again' };
    return { do: mode === 'similar' ? 'similar' : 'stop' };
  }

  function fresh(items, heard) {
    const seen = new Set(heard);
    return items.filter((t) => okTrack(t) && !seen.has(t.id) && seen.add(t.id));
  }

  function clock(s) {
    s = Math.max(0, Math.floor(s || 0));
    const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, r = String(s % 60).padStart(2, '0');
    return h ? h + ':' + String(m).padStart(2, '0') + ':' + r : m + ':' + r;
  }
  function total(items) {
    const s = items.reduce((a, t) => a + t.len, 0), h = Math.floor(s / 3600), m = Math.round(s / 60) % 60;
    return h ? h + ' h ' + m + ' min' : Math.max(items.length ? 1 : 0, Math.round(s / 60)) + ' min';
  }

  function parseLrc(text) {
    const out = [], shift = (+((/\[offset:\s*([+-]?\d+)\s*\]/i.exec(text || '') || [])[1] || 0)) / 1000;
    for (const raw of String(text || '').split(/\r?\n/)) {
      const m = /^((?:\s*\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\])+)(.*)$/.exec(raw);
      if (!m) continue;
      const words = m[2].replace(/<\d+:\d+(?:\.\d+)?>/g, '').replace(/\s+/g, ' ').trim();
      for (const s of m[1].matchAll(/\[(\d+):(\d+)(?:[.:](\d+))?\]/g)) out.push({ t: Math.max(0, +s[1] * 60 + +s[2] + (s[3] ? +('0.' + s[3]) : 0) - shift), text: words });
    }
    out.sort((a, b) => a.t - b.t);
    const once = out.filter((x, i) => x.text || !i || out[i - 1].text), lines = once.filter((x, i) => x.text || (i + 1 < once.length && once[i + 1].t - x.t >= 4));
    if (lines.filter((x) => x.text).length < 2) return [];
    if (lines[0].text && lines[0].t > 5) lines.unshift({ t: 0, text: '' });
    else if (!lines[0].text) lines[0].t = 0;
    return lines.slice(0, 600);
  }
  const plain = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f'’]/g, '').toLowerCase();
  const wordsOf = (s) => plain(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
  const bare = (s) => String(s || '').replace(/[([][^)\]]*[)\]]/g, ' ').replace(/\s+(feat|ft|avec|with)\.?\s.*$/i, ' ').replace(/\s+/g, ' ').trim() || String(s || '');
  function pickLyrics(records, heard) {
    const mine = new Set(wordsOf(heard.title + ' ' + heard.artists.join(' ')));
    const fits = (Array.isArray(records) ? records : []).filter((r) => r && (r.syncedLyrics || r.plainLyrics) && Math.abs(r.duration - heard.len) <= 2.5 &&
      wordsOf(bare(r.trackName)).every((w) => mine.has(w)) && wordsOf(r.artistName).some((w) => w.length > 1 && mine.has(w)) &&
      ['remix', 'live', 'acoustic', 'instrumental', 'sped', 'slowed'].every((w) => wordsOf(r.trackName).includes(w) === wordsOf(heard.title).includes(w)));
    fits.sort((a, b) => !!b.syncedLyrics - !!a.syncedLyrics || Math.abs(a.duration - heard.len) - Math.abs(b.duration - heard.len));
    return fits[0] || null;
  }

  root.OndeLogic = { parseLrc, bare, pickLyrics, MODES, THEMES, uid, okTrack, readLibrary, newLibrary, createPlaylist, addTrack, move, nextMode, after, fresh, clock, total };
})(typeof window !== 'undefined' ? window : globalThis);
