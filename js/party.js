// Fila da festa, mixagem automática, rádio e hora do parabéns.
import * as E from './engine.js';
import { birthdayTune } from './fx.js';
import { getFile } from './db.js';
import { onlineTrack, onlineMeta } from './online.js';

export const lib = new Map();
export const s = { queue: [], auto: true, xfade: 8, shuffle: true, name: '', radio: null, radioState: '', birthday: null };
export const events = new EventTarget();
const changed = () => { save(); events.dispatchEvent(new Event('change')); };
const say = m => events.dispatchEvent(new CustomEvent('toast', { detail: m }));
const solo = new Audio(); // rádio e "minha música do parabéns"
const recent = [], played = [];
export const byTitle = (a, b) => a.title.localeCompare(b.title, 'pt');
const started = t => { recent.push(t.id); if (played.at(-1) !== t) played.push(t); if (played.length > 60) played.shift(); };
let busy = false, wantSkip = false, moving = 0, wantPlay = false;

export function localTrack(meta) {
  meta.source = undefined; delete meta.source;
  Object.defineProperty(meta, 'source', { enumerable: false, configurable: true, value: async () => {
    const f = await getFile(meta.id); if (!f) throw new Error('arquivo não encontrado'); return URL.createObjectURL(f);
  } });
  lib.set(meta.id, meta); return meta;
}
function save() {
  try { localStorage.festa = JSON.stringify({ auto: s.auto, xfade: s.xfade, shuffle: s.shuffle, name: s.name, queue: s.queue.map(t => t.online ? onlineMeta(t) : { id: t.id }) }); } catch { /* sem espaço: segue sem lembrar */ }
}
export function restore() {
  try {
    const o = JSON.parse(localStorage.festa || '{}');
    for (const k of ['auto', 'xfade', 'shuffle', 'name']) if (o[k] !== undefined) s[k] = o[k];
    s.queue = (o.queue || []).map(m => m.id.startsWith('au:') ? onlineTrack(m) : lib.get(m.id)).filter(Boolean);
  } catch { /* preferências estragadas: começa do zero */ }
}
export const set = (k, v) => {
  s[k] = v;
  if (k === 'shuffle') dropPoolPick();
  changed();
};

export function active() {
  const f = E.state.fade; if (f) return f.to > .5 ? E.B : E.A;
  if (E.A.playing !== E.B.playing) return E.A.playing ? E.A : E.B;
  return E.state.x > .5 ? E.B : E.A;
}
export const idle = () => E.other(active());
const ready = d => d.track && !d.loading && !d.played;
export const isPlaying = () => E.A.playing || E.B.playing || !!(s.radio && !solo.paused);

function pick() {
  const all = [...lib.values()].filter(t => !t.tags?.includes('parabens'));
  if (!all.length) return null;
  if (!s.shuffle) { // em ordem: a seguinte da lista, voltando ao começo no fim
    all.sort(byTitle); const c0 = active().track; return all[(all.indexOf(c0) + 1) % all.length];
  }
  const skip = new Set(recent.slice(-Math.min(30, Math.floor(all.length * .7)))), cur = active().track;
  let c = all.filter(t => !skip.has(t.id) && t !== cur); if (!c.length) c = all;
  // Sorteia quatro e fica com a de ritmo mais próximo, para a pista não quebrar.
  const four = Array.from({ length: 4 }, () => c[Math.random() * c.length | 0]);
  const gap = t => cur?.bpm && t.bpm ? Math.abs(Math.log2(t.bpm / cur.bpm)) : 1;
  return four.sort((a, b) => gap(a) - gap(b))[0];
}
function dropPoolPick() { const d = idle(); if (d.origin === 'auto' && !d.playing && !E.state.fade) d.eject(); }

async function loadNext(d) {
  if (busy) return; busy = true;
  const fromQueue = s.queue.length > 0, t = fromQueue ? s.queue.shift() : pick();
  if (!t) { busy = false; return; }
  changed();
  try { await d.load(t, fromQueue ? 'queue' : 'auto'); }
  catch { say(`Não consegui abrir “${t.title}”. Pulei.`); recent.push(t.id); await new Promise(r => setTimeout(r, 1200)); }
  busy = false; changed();
}
export async function loadDeck(d, t) {
  E.unlock();
  try { const ok = await d.load(t); if (ok) changed(); return ok; } catch { say(`Não consegui abrir “${t.title}”.`); changed(); }
}

export async function transition(sec = s.xfade) {
  const a = active(), b = E.other(a); if (!ready(b) || E.state.fade) return;
  stopRadio();
  const id = ++moving, to = b === E.B ? 1 : 0; started(b.track);
  if (E.direct && a.playing) { // som direto: a próxima entra e a atual sai, sem mixador
    const tail = a.remaining; E.setX(to);
    try { await b.play(); } catch { if (id === moving) E.setX(1 - to); b.played = false; say('O celular bloqueou o som. Toque em play.'); return; }
    if (tail > 1.5) a.eject(); // trocada a pedido
    else { const tk = a.token; setTimeout(() => { if (tk === a.token && active() !== a) { a.eject(); changed(); } }, tail * 1000 + 300); }
    changed(); return;
  }
  if (!a.playing) { E.setX(to); b.setRate(1); await b.play().catch(() => say('Toque em play para começar.')); changed(); return; }
  sec = Math.max(1.2, Math.min(sec, a.remaining || sec));
  const r = sec >= 3 ? E.matchRate(b, a.bpm) : null;
  if (r !== null) { b.setRate(r); E.align(b, a); }
  E.fadeTo(to, sec, r !== null); changed();
  try { await b.play(); } catch { E.setX(1 - to); say('O celular bloqueou o som. Toque em play.'); return; }
  if (r !== null) setTimeout(() => id === moving && E.align(b, a), 350);
  setTimeout(() => {
    if (id !== moving) return;
    if (E.state.fade) E.setX(to);
    a.eject(); changed();
    // Volta devagar à velocidade original.
    const tk = b.token, r0 = b.rate; let k = 0;
    const g = setInterval(() => { if (tk !== b.token || b.rate !== last || ++k > 40) return clearInterval(g); b.setRate(r0 + (1 - r0) * k / 40); last = b.rate; }, 300); let last = b.rate;
  }, sec * 1000 + 150);
}
export function cancelMove() { moving++; }

export async function toggle() {
  E.unlock();
  if (s.birthday) return endBirthday();
  if (s.radio) { if (solo.paused) playRadio(s.radio); else { solo.pause(); changed(); } return; }
  if (E.A.playing || E.B.playing) {
    if (E.state.fade) { const t = E.state.fade.to; moving++; const out = t ? E.A : E.B; E.setX(t); out.eject(); }
    E.A.pause(); E.B.pause(); wantPlay = false; changed(); return;
  }
  const a = active();
  if (a.track && !a.loading && !a.el.ended) { started(a.track); await a.play().catch(() => say('Toque em play de novo.')); changed(); return; }
  if (ready(E.other(a))) return transition();
  if (!s.queue.length && !pick()) { say('Adicione músicas primeiro.'); return; }
  wantPlay = true; tick();
}
export function next() {
  E.unlock();
  if (E.state.fade) return;
  if (ready(idle())) return transition(Math.min(4, s.xfade));
  if (!s.queue.length && !pick() && !idle().loading) return say('A fila está vazia.');
  wantSkip = true; say('Preparando a próxima…'); tick();
}
export function enqueue(t, first) {
  if (first) {
    const d = idle(); // a que já estava pronta volta para a fila
    if (d.track && !d.playing && !E.state.fade && active().track && !d.played) { if (d.origin === 'queue') s.queue.unshift(d.track); d.eject(); }
    s.queue.unshift(t);
  } else { s.queue.push(t); dropPoolPick(); }
  changed();
}
// Tocar agora: troca rápida e suave para a música escolhida.
let wanted = 0;
export async function playNow(t) {
  E.unlock(); const n = ++wanted; wantSkip = wantPlay = false;
  if (E.state.fade) { const to = E.state.fade.to; moving++; E.setX(to); (to ? E.A : E.B).eject(); }
  const a = active(), d = a.track && !a.el.ended ? E.other(a) : a;
  if (d !== a && d.track && d.origin === 'queue' && !d.played) s.queue.unshift(d.track);
  if (t.online) say('Carregando…');
  const ok = await loadDeck(d, t); if (!ok || n !== wanted) return;
  if (d === a) { stopRadio(); E.setX(d === E.B ? 1 : 0); started(t); await d.play().catch(() => say('Toque em play.')); changed(); }
  else transition(1.2);
}
export function prev() {
  const a = active(); if (!a.track) return;
  if (a.time - (a.track.start || 0) > 4 || played.length < 2) return a.seek(a.track.start || 0);
  played.pop(); return playNow(played.pop());
}
export const upcoming = () => { const d = idle(); return d.track && !d.played && !d.playing && !E.state.fade && active().track ? d : null; };

let ticking = false;
export async function tick() {
  if (ticking || s.birthday) return; ticking = true;
  try {
    E.ctx && E.currentX();
    const a = active(), b = E.other(a);
    if (wantPlay && !a.track && !busy) { await loadNext(a); if (a.track && wantPlay) { wantPlay = false; stopRadio(); E.setX(a === E.B ? 1 : 0); started(a.track); await a.play().catch(() => say('Toque em play para começar.')); changed(); } return; }
    if (E.state.fade) return;
    const auto = s.auto || E.direct, lead = E.direct ? .5 : s.xfade + .3;
    if ((auto || wantSkip) && a.track && !busy && !b.playing && !b.loading && (!b.track || b.played)) loadNext(b);
    if (wantSkip && ready(b)) { wantSkip = false; transition(Math.min(4, s.xfade)); return; }
    if (s.radio) return;
    if (auto && ready(b) && !b.playing && (a.playing && !a.loop && a.duration && a.remaining <= lead || a.track && a.el.ended)) transition();
  } finally { ticking = false; }
}
setInterval(tick, 250);
// Com a tela bloqueada os relógios da página atrasam; os avisos do player, não.
for (const d of [E.A, E.B]) for (const e of ['timeupdate', 'ended']) d.el.addEventListener(e, () => d.track && tick());

// --- Rádio
export function playRadio(st) {
  E.unlock(); moving++;
  if (E.state.fade) E.setX(E.state.fade.to);
  E.A.pause(); E.B.pause();
  s.radio = st; s.radioState = 'Conectando…';
  solo.src = st.url; solo.volume = E.state.volume;
  solo.onplaying = () => { s.radioState = 'Ao vivo'; changed(); };
  solo.onerror = () => { if (s.radio === st) { s.radio = null; say(`“${st.name}” está fora do ar. Tente outra rádio.`); changed(); } };
  solo.onended = null;
  solo.play().catch(e => { if (e.name === 'NotAllowedError') say('Toque em play para ouvir.'); });
  changed();
}
export function stopRadio() { if (!s.radio) return; s.radio = null; solo.onerror = null; solo.pause(); solo.removeAttribute('src'); changed(); }
export const setVolume = v => { E.setVolume(v); solo.volume = v; };

// --- Parabéns
export async function birthday() {
  if (s.birthday) return;
  E.unlock();
  const back = { radio: s.radio && !solo.paused ? s.radio : null, a: E.A.playing, b: E.B.playing };
  const own = [...lib.values()].find(t => t.tags?.includes('parabens'));
  const me = s.birthday = { back };
  if (back.radio) { stopRadio(); }
  E.duck(true, .0001, .25);
  changed();
  setTimeout(() => { if (s.birthday === me) { E.A.pause(); E.B.pause(); } }, E.direct ? 0 : 900);
  if (own) try {
    solo.src = me.url = await own.source(); solo.volume = E.state.volume; solo.onerror = null; solo.onended = endBirthday;
    if (s.birthday !== me) return;
    await solo.play(); return;
  } catch { if (s.birthday !== me) return; }
  const tune = birthdayTune(); me.stop = tune.stop; me.timer = setTimeout(endBirthday, tune.ms);
}
export function endBirthday() {
  const me = s.birthday; if (!me) return;
  s.birthday = null; clearTimeout(me.timer); me.stop?.();
  if (me.url) { solo.onended = null; solo.pause(); URL.revokeObjectURL(me.url); }
  E.duck(false, 1, .6);
  if (me.back.a) E.A.play().catch(() => {}); if (me.back.b) E.B.play().catch(() => {});
  if (me.back.radio) playRadio(me.back.radio);
  changed();
}
