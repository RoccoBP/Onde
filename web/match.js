(function (root) {
  'use strict';
  const NOISE = new Set(('official video audio music lyric lyrics lyrical hd hq 4k uhd 1080p 720p visualizer visualiser clip officiel ' +
    'paroles mv explicit remaster remastered high quality with letra full song original topic vevo the a and et y feat ft featuring avec prod by from').split(' '));
  const VERSION = new Set(('remix mix edit bootleg live cover karaoke instrumental acoustic nightcore sped slowed reverb bass boosted 8d 16d extended ' +
    'mashup demo remake piano orchestral version vip flip rework tribute performed loop hour hours radio dub unplugged session sessions concert ' +
    'tour festival reversed pitched chipmunk medley megamix intro outro reprise acapella capella stripped guitar violin lofi phonk hardstyle ' +
    'techno trance house drum dnb dubstep trap jazz metal rock orchestra choir reaction tutorial parody fast faster speed part pt clean').split(' '));

  const plain = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’'`´]/g, '');
  const words = (s) => plain(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
  const versionOf = (list) => [...new Set(list.filter((w) => VERSION.has(w)))].sort().join(' ');
  const withoutFeat = (s) => String(s || '')
    .replace(/[([](?:feat|ft|featuring|avec|with)\b[^)\]]*[)\]]/gi, ' ')
    .replace(/\s-\s(?:feat|ft)\.?\s[^)\]]*/gi, ' ');

  function seconds(text) {
    const m = /^\s*(?:(\d+):)?(\d{1,2}):(\d{2})\s*$/.exec(String(text || ''));
    return m ? (+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3]) : 0;
  }

  function sameRecording(clicked, song, tolerance) {
    if (!clicked.len || !song.len || Math.abs(clicked.len - song.len) > tolerance) return false;
    const have = words(clicked.title);
    const author = words(clicked.author);
    const title = words(withoutFeat(song.title));
    const main = words(song.artists && song.artists[0]);
    if (!title.length || !main.length) return false;
    if (versionOf(have) !== versionOf(title)) return false;
    const inTitle = new Set(have);
    if (!title.every((w) => inTitle.has(w) || NOISE.has(w))) return false;
    if (!main.every((w) => inTitle.has(w) || author.includes(w) || author.join('').includes(w))) return false;
    const known = new Set([...words(song.title), ...words((song.artists || []).join(' ')), ...author]);
    return have.every((w) => known.has(w) || NOISE.has(w) || /^(19|20)\d\d$/.test(w));
  }

  function query(clicked) {
    const useful = words(clicked.title).filter((w) => !NOISE.has(w) || w === 'the' || w === 'a' || w === 'and').join(' ') || clicked.title;
    return /\s[-–—|•:]\s|\s[-–—]|[-–—]\s/.test(clicked.title) ? useful : useful + ' ' + clicked.author;
  }

  const textOf = (x) => ((x && x.runs) || []).map((r) => r.text).join('');
  const artistsOf = (runs) => runs.filter((r) => { try { return /^UC/.test(r.navigationEndpoint.browseEndpoint.browseId); } catch (_) { return false; } }).map((r) => r.text);
  const lengthOf = (runs) => runs.map((r) => seconds(r.text)).filter(Boolean).pop() || 0;
  function collect(x, names, out) {
    if (!x || typeof x !== 'object') return out;
    for (const k in x) { if (names.includes(k)) out.push([k, x[k]]); else collect(x[k], names, out); }
    return out;
  }

  function plays(s) {
    const m = /(\d[\d.,\u00a0\u202f ]*)\s*(k|m|md|mrd|b|bn)?\s+\p{L}/iu.exec(String(s || ''));
    if (!m) return 0;
    const unit = { k: 1e3, m: 1e6, md: 1e9, mrd: 1e9, b: 1e9, bn: 1e9 }[(m[2] || '').toLowerCase()];
    const n = m[1].replace(/[\u00a0\u202f ]/g, '');
    return unit ? parseFloat(n.replace(',', '.')) * unit : +n.replace(/[.,]/g, '') || 0;
  }
  const albumOf = (runs) => { const r = runs.find((x) => { try { return /^MPRE/.test(x.navigationEndpoint.browseEndpoint.browseId); } catch (_) { return false; } }); return r ? r.text : ''; };
  const kindOf = (x) => { try { return x.navigationEndpoint.watchEndpoint.watchEndpointMusicSupportedConfigs.watchEndpointMusicConfig.musicVideoType.replace('MUSIC_VIDEO_TYPE_', ''); } catch (_) { return ''; } };
  const artOf = (t) => { try { const l = t.thumbnails, x = l.find((i) => i.width >= 110) || l[l.length - 1]; return /^https:\/\/([\w.-]+\.(googleusercontent|ggpht|ytimg)\.com|music\.youtube\.com\/image|www\.gstatic\.com\/(music|youtube))\//.test(x.url) ? x.url : ''; } catch (_) { return ''; } };

  function searchHits(answer, artist) {
    return collect(answer, ['musicResponsiveListItemRenderer', 'musicCardShelfRenderer'], []).flatMap(([kind, r]) => {
      const card = kind === 'musicCardShelfRenderer';
      const col = (i) => { try { return r.flexColumns[i].musicResponsiveListItemFlexColumnRenderer.text.runs || []; } catch (_) { return []; } };
      const title = card ? (r.title && r.title.runs) || [] : col(0);
      const by = card ? (r.subtitle && r.subtitle.runs) || [] : col(1);
      let id = r.playlistItemData && r.playlistItemData.videoId;
      try { id = id || title[0].navigationEndpoint.watchEndpoint.videoId; } catch (_) {}
      const artists = artistsOf(by), count = card ? [] : col(2);
      const fixed = (r.fixedColumns || []).flatMap((c) => { try { return c.musicResponsiveListItemFixedColumnRenderer.text.runs || []; } catch (_) { return []; } });
      const hit = id ? [{ by: links(by).artists, id, title: title.map((x) => x.text).join(''), artists: artists.length || !artist ? artists : [artist], len: lengthOf(by) || lengthOf(fixed), kind: kindOf(title[0] || {}), album: albumOf(by) || albumOf(count),
        plays: plays(count.map((x) => x.text).join('')) || Math.max(0, ...by.filter((x) => !x.navigationEndpoint && !seconds(x.text)).map((x) => plays(x.text))),
        art: artOf(r.thumbnail && r.thumbnail.musicThumbnailRenderer && r.thumbnail.musicThumbnailRenderer.thumbnail) }] : [];
      return card ? hit.concat(searchHits(r.contents, id ? '' : title.map((x) => x.text).join(''))) : hit;
    });
  }
  const links = (runs) => {
    const all = runs.map((x) => { try { return { id: x.navigationEndpoint.browseEndpoint.browseId || '', title: x.text }; } catch (_) { return { id: '', title: '' }; } });
    return { album: all.find((x) => /^MPRE/.test(x.id)) || null, artists: all.filter((x) => /^UC/.test(x.id)) };
  };
  const panelTrack = (r) => {
    const by = (r.longBylineText || r.shortBylineText || {}).runs || [], artists = artistsOf(by);
    return { id: r.videoId, title: textOf(r.title), artists: artists.length ? artists : by.slice(0, 1).map((x) => x.text), len: seconds(textOf(r.lengthText)), kind: kindOf(r), album: albumOf(by), plays: 0, art: artOf(r.thumbnail), from: links(by), by: links(by).artists };
  };
  function pair(answer) {
    const w = collect(answer, ['playlistPanelVideoWrapperRenderer', 'playlistPanelVideoRenderer'], [])[0];
    if (!w) return [];
    if (w[0] === 'playlistPanelVideoRenderer') return [panelTrack(w[1])];
    const get = (x) => x && x.playlistPanelVideoRenderer;
    return [...(w[1].counterpart || []).map((c) => get(c.counterpartRenderer)), get(w[1].primaryRenderer)].filter(Boolean).map(panelTrack);
  }

  const suggested = (q, ask) => ask('/music/get_search_suggestions', { input: q }).then((x) => searchHits(x), () => []);

  async function findOfficial(clicked, ask) {
    const q = query(clicked), same = (s) => s.id !== clicked.id && s.artists.length && sameRecording(clicked, s, 2);
    const quick = suggested(q, ask);
    const [songs, all] = (await Promise.all([
      ask('/search', { query: q, params: 'EgWKAQIIAWoKEAkQBRAKEAMQBA==' }).catch(() => null),
      ask('/search', { query: q }).catch(() => null)])).map((x) => searchHits(x));
    all.unshift(...await quick);
    const direct = songs.concat(all).find(same);
    if (direct) return direct;
    const likely = all.concat(songs).filter((s, i, a) => !s.len && s.artists.length && a.findIndex((x) => x.id === s.id) === i &&
      sameRecording(clicked, Object.assign({}, s, { len: clicked.len }), 0)).slice(0, 3);
    const answers = await Promise.all(likely.map((s) => ask('/next', { videoId: s.id, enablePersistentPlaylistPanel: true, isAudioOnly: true }).then(pair, () => [])));
    return answers.flat().find(same) || null;
  }

  const PLAIN = new Set(['radio', 'edit', 'version', 'part', 'pt', 'clean', 'mix', 'intro', 'outro']);
  const near = (a, b) => {
    if (a === b || a.length >= 3 && b.startsWith(a)) return true;
    if (a.length < 4 || Math.abs(a.length - b.length) > 1) return false;
    let i = 0, j = 0, k = 0;
    while (a[i + k] === b[i + k] && i + k < a.length) k++;
    i = a.length - 1; j = b.length - 1;
    while (i >= k && j >= k && a[i] === b[j]) { i--; j--; }
    return i - k < 1 && j - k < 1 || i - k === 1 && j - k === 1 && a[k] === b[j] && a[i] === b[k];
  };
  function score(typed, song) {
    const all = words(typed), useful = all.filter((w) => !NOISE.has(w)), q = useful.length ? useful : all;
    if (!q.length) return -1;
    const have = words(song.title + ' ' + song.artists.join(' ') + ' ' + song.album);
    const hit = q.filter((w) => have.some((h) => near(w, h))).length / q.length;
    if (hit < 0.6) return -1;
    const extra = words(song.title).some((w) => VERSION.has(w) && !PLAIN.has(w) && !all.includes(w));
    const exact = words(withoutFeat(song.title)).join(' ') === q.join(' ');
    return hit * 20 + Math.log10(song.plays + 10) + (exact ? 1.5 : 0) - (extra ? 4 : 0);
  }

  async function findSongs(typed, ask) {
    const plain = words(typed).filter((w) => !NOISE.has(w) || w === 'the' || w === 'a' || w === 'and').join(' ') || typed;
    const quick = suggested(plain, ask);
    const [songs, all] = (await Promise.all([
      ask('/search', { query: typed, params: 'EgWKAQIIAWoKEAkQBRAKEAMQBA==' }).catch(() => null),
      ask('/search', { query: typed }).catch(() => null)])).map((x) => searchHits(x));
    const key = (s) => words(withoutFeat(s.title)).join(' ') + '|' + words(s.artists[0]).join(' ');
    const top = (await quick).filter((s) => s.kind === 'ATV' && s.artists.length);
    const found = top.concat(songs, all).filter((s) => s.kind === 'ATV' && s.artists.length);
    const known = new Set(found.map(key));
    const clips = all.concat(songs).filter((s, i, a) => s.kind === 'OMV' && s.artists.length && score(typed, s) >= 0 && !known.has(key(s)) && a.findIndex((x) => x.id === s.id) === i).slice(0, 6);
    const next = (id) => ask('/next', { videoId: id, enablePersistentPlaylistPanel: true, isAudioOnly: true }).then(pair, () => []);
    const partners = await Promise.all(clips.map(async (c) => (await next(c.id)).filter((s) => s.kind === 'ATV').slice(0, 1).map((s) => Object.assign(s, { plays: c.plays }))));
    const best = new Map();
    for (const s of found.concat(partners.flat())) {
      s.score = score(typed, s);
      if (s.score < 0) continue;
      const place = top.indexOf(s);
      if (place >= 0) s.score += place ? 2 : 10;
      const k = key(s), old = best.get(k);
      if (old && old.len && s.len && Math.abs(old.len - s.len) > 3) { if (!best.has(k + s.len)) best.set(k + s.len, s); continue; }
      if (!old || s.score > old.score + 0.01 || Math.abs(s.score - old.score) <= 0.01 && s.len && !old.len) best.set(k, Object.assign(s, { len: s.len || old && old.len || 0 }));
      else if (!old.len) old.len = s.len;
    }
    const list = [...best.values()].sort((a, b) => b.score - a.score).slice(0, 12);
    await Promise.all(list.filter((s) => !s.len).map(async (s) => { const t = (await next(s.id)).find((x) => x.id === s.id); if (t) { s.len = t.len; s.album = s.album || t.album; } }));
    return list.map((s) => ({ id: s.id, title: s.title, author: s.artists.join(', '), by: s.by, album: s.album, len: s.len, art: s.art }));
  }

  root.OndeMatch = { suggested, links, collect, textOf, artistsOf, albumOf, kindOf, artOf, panelTrack, near, findSongs, score, plays, findOfficial, searchHits, pair, query, seconds, sameRecording, words, versionOf };
})(typeof window !== 'undefined' ? window : globalThis);
