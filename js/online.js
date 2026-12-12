// Fontes abertas e gratuitas: Audius (faixas de artistas independentes) e Radio Browser.
import { analyze, MAX_ANALYZE } from './analyze.js';
const AUDIUS = 'https://api.audius.co/v1/tracks', APP = 'app_name=festa-dj';
const RADIO = ['https://de1.api.radio-browser.info', 'https://de2.api.radio-browser.info', 'https://all.api.radio-browser.info'];
const json = async (url, ms = 12000) => { const r = await fetch(url, { signal: AbortSignal.timeout(ms) }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); };
const cache = new Map();

export function onlineTrack(m) {
  if (cache.has(m.id)) return cache.get(m.id);
  const url = `${AUDIUS}/${encodeURIComponent(m.id.slice(3))}/stream?${APP}`;
  const t = { ...m, online: true, async source() {
    if (t.duration > MAX_ANALYZE) return url; // faixa longa: transmite em vez de baixar
    const r = await fetch(url, { signal: AbortSignal.timeout(45000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const blob = await r.blob();
    if (!t.peaks) try { Object.assign(t, await analyze(blob)); } catch { /* toca sem onda nem BPM */ }
    return URL.createObjectURL(blob);
  } };
  cache.set(m.id, t);
  return t;
}
export const onlineMeta = t => ({ id: t.id, title: t.title, artist: t.artist, artUrl: t.artUrl, duration: t.duration, bpm: t.bpm });
export async function searchSongs(q) {
  const { data } = await json(q ? `${AUDIUS}/search?query=${encodeURIComponent(q)}&${APP}` : `${AUDIUS}/trending?${APP}`);
  return (data || []).filter(t => t.is_streamable !== false && !t.is_stream_gated && !t.is_delete).slice(0, 40)
    .map(t => onlineTrack({ id: 'au:' + t.id, title: t.title.trim(), artist: t.user?.name?.trim() || '', artUrl: t.artwork?.['150x150'], duration: t.duration, bpm: t.bpm || undefined }));
}
export async function searchRadio(q) {
  const p = new URLSearchParams({ hidebroken: 'true', is_https: 'true', order: 'clickcount', reverse: 'true', limit: '60' });
  if (q) p.set('name', q); else p.set('countrycode', 'BR');
  let err;
  for (const h of RADIO) try {
    const seen = new Set();
    return (await json(`${h}/json/stations/search?${p}`, 7000)).filter(s => !s.hls && s.url_resolved?.startsWith('https:') && !seen.has(s.url_resolved) && seen.add(s.url_resolved))
      .slice(0, 40).map(s => ({ id: s.stationuuid, name: s.name.trim(), info: [s.state, s.tags?.split(',').slice(0, 2).join(', ')].filter(Boolean).join(' · '), url: s.url_resolved }));
  } catch (e) { err = e; }
  throw err;
}
