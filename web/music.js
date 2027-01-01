(function (root) {
  'use strict';
  const M = root.OndeMatch;
  const { collect, textOf, kindOf, artOf } = M;
  const ONLY = { videos: 'EgWKAQIQAWoKEAkQChAFEAMQBA==', albums: 'EgWKAQIYAWoKEAkQChAFEAMQBA==', artists: 'EgWKAQIgAWoKEAkQChAFEAMQBA==' };
  const track = (s, artist, art, who) => ({ id: s.id, title: s.title, author: (s.artists.length ? s.artists : [artist || '']).join(', '), by: s.by.length ? s.by : who || [], album: s.album, len: s.len, art: s.art || art || '', video: s.kind !== 'ATV' && s.kind !== '' });
  const once = (list) => list.filter((x, i) => list.findIndex((y) => y.id === x.id) === i);
  const kindOfPage = (id) => (/^MPRE/.test(id) ? 'album' : /^UC/.test(id) ? 'artist' : /^VL/.test(id) ? 'playlist' : '');
  const browse = (x) => { try { return x.navigationEndpoint.browseEndpoint.browseId || ''; } catch (_) { return ''; } };
  const thumbs = (r, min) => { const t = r && r.musicThumbnailRenderer && r.musicThumbnailRenderer.thumbnail; try { const l = t.thumbnails; return artOf({ thumbnails: [l.find((i) => i.width >= (min || 190)) || l[l.length - 1]] }); } catch (_) { return ''; } };
  const line = (x) => textOf(x).split(' • ').filter(Boolean).join(', ');

  function tile(r) {
    const title = textOf(r.title), sub = line(r.subtitle), art = thumbs(r.thumbnailRenderer), page = browse(r), names = M.links((r.subtitle && r.subtitle.runs) || []).artists;
    if (kindOfPage(page)) return { kind: kindOfPage(page), id: page, title, sub, by: names, art };
    const go = r.navigationEndpoint || {};
    if (go.watchPlaylistEndpoint && go.watchPlaylistEndpoint.playlistId) return { kind: 'playlist', id: 'VL' + go.watchPlaylistEndpoint.playlistId, title, sub, by: names, art };
    if (go.watchEndpoint && go.watchEndpoint.videoId) {
      const by = M.artistsOf((r.subtitle && r.subtitle.runs) || []);
      return { kind: 'track', id: go.watchEndpoint.videoId, title, sub, by: names, art, track: { by: names, id: go.watchEndpoint.videoId, title, author: by.join(', ') || sub.split(', ')[0], album: '', len: 0, art: '', video: kindOf(r) !== 'ATV' } };
    }
    return null;
  }
  const row = (r) => ({ kind: kindOfPage(browse(r)), id: browse(r), title: textOf(r.flexColumns[0].musicResponsiveListItemFlexColumnRenderer.text), sub: line((r.flexColumns[1] || { musicResponsiveListItemFlexColumnRenderer: {} }).musicResponsiveListItemFlexColumnRenderer.text), by: M.links((((r.flexColumns[1] || {}).musicResponsiveListItemFlexColumnRenderer || {}).text || {}).runs || []).artists, art: thumbs(r.thumbnail) });
  const pageRows = (answer, kind) => collect(answer, ['musicResponsiveListItemRenderer'], []).map(([, r]) => row(r)).filter((x) => x.kind === kind);

  const songs = (q, ask) => M.findSongs(q, ask);
  async function videos(q, ask) {
    const [quick, found] = await Promise.all([M.suggested(q, ask), ask('/search', { query: q, params: ONLY.videos })]);
    const song = quick.find((s) => s.kind === 'ATV');
    const clip = song ? await ask('/next', { videoId: song.id, enablePersistentPlaylistPanel: true, isAudioOnly: true }).then(M.pair, () => []) : [];
    const hits = clip.filter((s) => s.kind === 'OMV').concat(M.searchHits(found)).filter((s) => s.artists.length || s.kind !== 'OMV');
    return once(hits.filter((s) => s.kind !== 'ATV' && s.kind !== 'PODCAST_EPISODE')).slice(0, 20).map((s) => track(s));
  }
  const fits = (q, x) => M.score(q, { title: x.title, artists: [x.sub], album: '', plays: 0 }) >= 0;
  const albums = async (q, ask) => pageRows(await ask('/search', { query: q, params: ONLY.albums }), 'album').filter((x) => fits(q, x)).slice(0, 12);
  async function artists(q, ask) {
    const typed = M.words(q);
    return pageRows(await ask('/search', { query: q, params: ONLY.artists }), 'artist')
      .filter((x) => { const n = M.words(x.title); return n.length && n.every((w) => typed.some((t) => M.near(t, w))); }).slice(0, 6)
      .map((x) => Object.assign(x, { exact: M.words(x.title).join(' ') === typed.join(' ') }));
  }

  async function suggest(q, ask) {
    const answer = await ask('/music/get_search_suggestions', { input: q });
    const text = collect(answer, ['searchSuggestionRenderer', 'historySuggestionRenderer'], []).map(([, r]) => textOf(r.suggestion)).filter(Boolean);
    const songs = M.searchHits(answer).filter((s) => s.kind === 'ATV' && s.artists.length);
    return { words: text.filter((w, i) => text.indexOf(w) === i).slice(0, 5), songs: once(songs).slice(0, 4).map((s) => track(s)) };
  }

  function shelves(answer, artist, art, who) {
    return collect(answer, ['musicShelfRenderer', 'musicPlaylistShelfRenderer', 'musicCarouselShelfRenderer'], []).map(([name, s]) => {
      const flat = name !== 'musicCarouselShelfRenderer';
      let title = flat ? textOf(s.title) : '', more = '';
      try { if (!flat) title = textOf(s.header.musicCarouselShelfBasicHeaderRenderer.title); } catch (_) {}
      try { more = (s.bottomEndpoint || s.title.runs[0].navigationEndpoint).browseEndpoint.browseId; } catch (_) {}
      const tracks = once(M.searchHits(s.contents)).map((x) => track(x, artist, art, who));
      const tiles = collect(s.contents, ['musicTwoRowItemRenderer'], []).map(([, r]) => tile(r)).filter(Boolean);
      return { title, more: /^VL/.test(more) ? more : '', tracks, tiles: once(tiles), next: token(s) };
    }).filter((s) => s.tracks.length || s.tiles.length);
  }
  function token(x) {
    const c = collect(x, ['nextContinuationData', 'continuationCommand'], [])[0];
    return c ? c[1].continuation || c[1].token || '' : '';
  }

  const banner = (r) => { try { const l = r.musicThumbnailRenderer.thumbnail.thumbnails, w = l.find((i) => i.width >= 1200) || l[l.length - 1]; return w.width > w.height * 1.5 ? artOf({ thumbnails: [w] }) : ''; } catch (_) { return ''; } };
  async function page(id, ask) {
    const answer = await ask('/browse', { browseId: id });
    const heads = collect(answer, ['musicResponsiveHeaderRenderer', 'musicImmersiveHeaderRenderer', 'musicVisualHeaderRenderer', 'musicDetailHeaderRenderer', 'musicHeaderRenderer'], []);
    const h = heads.length ? heads[0][1] : {};
    const kind = kindOfPage(id), by = (h.straplineTextOne && h.straplineTextOne.runs) || [];
    const artist = kind === 'artist' ? textOf(h.title) : textOf(h.straplineTextOne);
    const art = thumbs(h.thumbnail, 380) || thumbs((h.thumbnail || {}).croppedSquareThumbnailRenderer && { musicThumbnailRenderer: h.thumbnail.croppedSquareThumbnailRenderer }, 380);
    const who = M.links(by).artists;
    let parts = shelves(answer, artist, kind === 'album' ? art : '', kind === 'album' ? who : []);
    if (kind !== 'artist') {
      const main = parts.find((s) => s.tracks.length) || { tracks: [], tiles: [], next: '' };
      parts = [Object.assign(main, { title: '', tiles: [], more: '' })];
    }
    return { kind, id, title: textOf(h.title), wide: kind === 'artist' ? banner(h.thumbnail) : '', sub: [line(h.subtitle), line(h.secondSubtitle)].filter(Boolean).join(', '), by: artist && kind === 'album' ? { title: artist, id: (by.map(browse).find((x) => /^UC/.test(x))) || '' } : null, art, parts: parts.map(({ title, more, tracks, tiles, next }) => ({ title, more, tracks, tiles, next: kind === 'artist' ? '' : next })) };
  }
  async function more(next, ask) {
    const answer = await ask('/browse', { continuation: next }), tracks = once(M.searchHits(answer)).map((x) => track(x, '', ''));
    return { tracks, next: tracks.length ? token(answer) : '' };
  }

  async function home(_, ask) {
    const first = await ask('/browse', { browseId: 'FEmusic_home' });
    let parts = shelves(first);
    const list = collect(first, ['sectionListRenderer'], [])[0], next = list && token(list[1].continuations || list[1]);
    if (next && parts.length < 5) { const more = await ask('/browse', { continuation: next }).catch(() => null); if (more) parts = parts.concat(shelves(more)); }
    return parts.map(({ title, more, tracks, tiles }) => ({ title, more, tracks, tiles })).slice(0, 7);
  }

  async function lyrics(id, ask) {
    const look = async (video) => {
      const answer = await ask('/next', { videoId: video, enablePersistentPlaylistPanel: true, isAudioOnly: true });
      let page = '';
      for (const [, t] of collect(answer, ['tabRenderer'], [])) { try { const b = t.endpoint.browseEndpoint.browseId; if (/^MPLY/.test(b)) page = b; } catch (_) {} }
      const shelf = page && collect(await ask('/browse', { browseId: page }), ['musicDescriptionShelfRenderer'], [])[0];
      return { answer, found: shelf && textOf(shelf[1].description) ? { text: textOf(shelf[1].description), source: textOf(shelf[1].footer) } : null };
    };
    const own = await look(id);
    if (own.found) return own.found;
    const song = M.pair(own.answer).find((s) => s.id !== id && s.kind === 'ATV');
    return (song && (await look(song.id)).found) || {};
  }

  async function origin(id, ask) {
    const list = M.pair(await ask('/next', { videoId: id, enablePersistentPlaylistPanel: true, isAudioOnly: true }));
    const me = list.find((t) => t.id === id) || list[0], song = list.find((t) => t.kind === 'ATV') || me;
    if (!me) return { album: null, artists: [], heard: null };
    return { album: song.from.album, artists: me.from.artists.length ? me.from.artists : song.from.artists, heard: { title: me.title, artists: me.artists, len: me.len } };
  }

  root.OndeMusic = { origin, suggest, songs, videos, albums, artists, page, more, home, lyrics };
})(typeof window !== 'undefined' ? window : globalThis);
