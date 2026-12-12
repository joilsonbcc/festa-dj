// Dois decks -> crossfader -> master -> limitador. Tudo com Web Audio, no aparelho.
export let ctx, used = false;
// No iPhone o padrão é o som direto: o player do próprio aparelho toca, sem passar pelo mixador
// nem mudar a velocidade. O mixador (Web Audio) fica para o Modo DJ, que a pessoa liga em Ajustes.
export const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
export const direct = localStorage.som ? localStorage.som === 'direto' : isIOS;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const SILENCE = (() => {
  const n = 800, b = new Uint8Array(44 + n).fill(128), v = new DataView(b.buffer);
  const s = (o, t) => [...t].forEach((c, i) => b[o + i] = c.charCodeAt(0));
  s(0, 'RIFF'); v.setUint32(4, 36 + n, true); s(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); s(36, 'data'); v.setUint32(40, n, true);
  return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
})();

class Deck {
  constructor(name) {
    this.name = name; this.track = null; this.rate = 1; this.vol = 1; this.eq = { low: 0, mid: 0, high: 0 }; this.filter = 0;
    this.loop = null; this.token = 0; this.loading = false; this.played = false; this.origin = null;
    const el = this.el = new Audio();
    el.preload = 'auto'; el.crossOrigin = 'anonymous'; el.preservesPitch = el.webkitPreservesPitch = true;
  }
  wire() {
    const bq = (type, f, q) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; if (q) n.Q.value = q; return n; };
    this.trim = ctx.createGain();
    this.low = bq('lowshelf', 220); this.mid = bq('peaking', 1000, .7); this.high = bq('highshelf', 3500);
    this.bass = bq('lowshelf', 200); // usado só pela troca de graves da mixagem automática
    this.hp = bq('highpass', 10, .8); this.lp = bq('lowpass', 20000, .8);
    this.volume = ctx.createGain(); this.xf = ctx.createGain(); this.meter = ctx.createAnalyser(); this.meter.fftSize = 512;
    const chain = [ctx.createMediaElementSource(this.el), this.trim, this.low, this.mid, this.high, this.bass, this.hp, this.lp, this.volume, this.meter, this.xf, master];
    chain.reduce((a, b) => (a.connect(b), b));
    this.apply();
  }
  apply() {
    if (!ctx || direct) return;
    const t = ctx.currentTime, set = (p, v) => p.setTargetAtTime(v, t, .015);
    set(this.trim.gain, this.track?.gain ?? 1); set(this.volume.gain, this.vol);
    for (const k of ['low', 'mid', 'high']) set(this[k].gain, this.eq[k]);
    const f = this.filter;
    set(this.lp.frequency, f < -.03 ? 20000 * Math.pow(.008, -f) : 20000);
    set(this.hp.frequency, f > .03 ? 20 * Math.pow(250, f) : 10);
  }
  get playing() { return !!this.track && !this.el.paused && !this.el.ended; }
  get time() { return this.track ? this.el.currentTime : 0; }
  get duration() { return this.track ? (isFinite(this.el.duration) && this.el.duration) || this.track.duration || 0 : 0; }
  get end() { const d = this.duration; return this.track?.end ? Math.min(this.track.end, d || Infinity) : d; }
  get remaining() { return Math.max(0, (this.end - this.time) / this.rate); }
  get bpm() { return this.track?.bpm ? this.track.bpm * this.rate : 0; }
  async load(track, origin = 'manual') {
    const tk = ++this.token;
    this.el.pause(); this.loading = true; this.track = track; this.origin = origin; this.played = false; this.loop = null; this.setRate(1);
    try {
      const src = await track.source();
      if (tk !== this.token) { if (src.startsWith('blob:')) URL.revokeObjectURL(src); return false; }
      if (this.url) URL.revokeObjectURL(this.url);
      this.url = src.startsWith('blob:') ? src : null;
      await new Promise((ok, no) => {
        const t = setTimeout(() => no(new Error('demorou demais')), 25000);
        this.el.onloadedmetadata = () => { clearTimeout(t); ok(); };
        this.el.onerror = () => { clearTimeout(t); no(new Error('não abriu')); };
        this.el.src = src; this.el.load();
      });
      if (tk !== this.token) return false;
      this.el.currentTime = track.start || 0;
      this.setRate(1); this.apply(); this.loading = false;
      return true;
    } catch (e) {
      if (tk !== this.token) return false;
      this.eject(); throw e;
    }
  }
  eject() { this.token++; this.el.pause(); this.track = null; this.loading = false; this.loop = null; this.origin = null; this.played = false; }
  async play() { if (!this.track || this.loading) return; await unlock(); this.played = true; await this.el.play(); }
  pause() { this.el.pause(); }
  seek(t) { if (this.track) this.el.currentTime = clamp(t, 0, Math.max(0, this.duration - .2)); }
  setRate(r) { if (direct) r = 1; this.rate = clamp(r, .84, 1.16); this.el.defaultPlaybackRate = this.rate; this.el.playbackRate = this.rate; }
  toggleLoop(beats = 8) {
    if (this.loop) { this.loop = null; return; }
    const per = this.track?.bpm ? 60 / this.track.bpm : .5, b = this.track?.beat || 0;
    const from = this.track?.bpm ? b + Math.round((this.time - b) / per) * per : this.time;
    this.loop = [Math.max(0, from), Math.max(0, from) + per * beats];
  }
}

let master, duckNode, out;
export const A = new Deck('A'), B = new Deck('B');
export const decks = { A, B };
export const other = d => d === A ? B : A;
export const state = { x: 0, fade: null, volume: 1, ducked: false };

// Cada player precisa tocar uma vez dentro de um toque para depois poder começar sozinho.
const prime = () => { for (const d of [A, B]) if (!d.track) { d.el.src = SILENCE; d.el.play().catch(() => {}); } };
let unlocking;
export function unlock() {
  if (!direct) return unlockMixer();
  if (!used) { used = true; if (navigator.audioSession) navigator.audioSession.type = 'playback'; prime(); }
}
function unlockMixer() {
  used = true;
  if (!ctx) {
    if (navigator.audioSession) navigator.audioSession.type = 'playback'; // iPhone: toca mesmo no modo silencioso
    ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'playback' });
    master = ctx.createGain(); duckNode = ctx.createGain(); out = ctx.createDynamicsCompressor();
    out.threshold.value = -4; out.knee.value = 3; out.ratio.value = 16; out.attack.value = .003; out.release.value = .18;
    master.connect(duckNode).connect(out).connect(ctx.destination);
    if (!direct) { A.wire(); B.wire(); setX(state.x); prime(); }
    setVolume(state.volume);
  }
  if (ctx.state !== 'running') unlocking = Promise.race([ctx.resume(), new Promise(r => setTimeout(r, 800))]).catch(() => {});
  return unlocking;
}
export const fxOut = () => { unlock(); unlockMixer(); return out; };

const curve = x => [Math.cos(x * Math.PI / 2), Math.sin(x * Math.PI / 2)];
export function setX(x) {
  state.x = clamp(x, 0, 1); state.fade = null;
  if (!ctx || direct) return;
  const g = curve(state.x), t = ctx.currentTime;
  [A, B].forEach((d, i) => { d.xf.gain.cancelScheduledValues(t); d.xf.gain.setTargetAtTime(g[i], t, .012); d.bass.gain.cancelScheduledValues(t); d.bass.gain.setTargetAtTime(0, t, .05); });
}
export function fadeTo(to, sec, swapBass) {
  const from = state.x, t = ctx.currentTime + .03, N = 40;
  [A, B].forEach((d, i) => {
    const p = d.xf.gain; p.cancelScheduledValues(0); p.setValueAtTime(curve(from)[i], t);
    for (let k = 1; k <= N; k++) p.linearRampToValueAtTime(curve(from + (to - from) * k / N)[i], t + sec * k / N);
    d.bass.gain.cancelScheduledValues(0); d.bass.gain.setTargetAtTime(0, ctx.currentTime, .05);
    if (swapBass) { // os dois graves nunca brigam: um entra quando o outro sai
      const b = d.bass.gain, incoming = i === Math.round(to);
      b.cancelScheduledValues(0); b.setValueAtTime(incoming ? -20 : 0, t);
      b.setValueAtTime(incoming ? -20 : 0, t + sec * .42); b.linearRampToValueAtTime(incoming ? 0 : -20, t + sec * .58);
    }
  });
  state.fade = { from, to, t, sec };
}
export function currentX() {
  const f = state.fade;
  if (!f) return state.x;
  const p = clamp((ctx.currentTime - f.t) / f.sec, 0, 1);
  state.x = f.from + (f.to - f.from) * p;
  if (p === 1) setX(f.to);
  return state.x;
}
export function setVolume(v) { state.volume = v; if (ctx) master.gain.setTargetAtTime(v, ctx.currentTime, .02); }
export function duck(on, level = .18, time = .12) { state.ducked = on; if (ctx) { duckNode.gain.cancelScheduledValues(0); duckNode.gain.setTargetAtTime(on ? level : 1, ctx.currentTime, time); } }

// Velocidade que casa os BPMs (aceita dobro/metade). null = distante demais.
export function matchRate(d, target, limit = .09) {
  if (direct || !d.track?.bpm || !target) return null;
  const r = [.5, 1, 2].map(m => target * m / d.track.bpm).sort((a, b) => Math.abs(a - 1) - Math.abs(b - 1))[0];
  return Math.abs(r - 1) <= limit ? r : null;
}
const phase = d => { const p = 60 / d.track.bpm; return (((d.time - (d.track.beat || 0)) / p) % 1 + 1) % 1; };
const phaseErr = (d, ref) => { let e = phase(ref) - phase(d); return e > .5 ? e - 1 : e < -.5 ? e + 1 : e; };
export function align(d, ref) {
  if (!d.track?.bpm || !ref.track?.bpm) return;
  if (!d.playing) { if (ref.playing) d.seek(Math.max(0, d.time + phaseErr(d, ref) * 60 / d.track.bpm) ); return; }
  // Tocando: corrige acelerando um tiquinho, sem pulo audível.
  const err = phaseErr(d, ref) * 60 / d.track.bpm, secs = 1.2, base = d.rate, tk = d.token;
  d.el.playbackRate = clamp(base + err / secs, .7, 1.35);
  setTimeout(() => { if (tk === d.token) d.el.playbackRate = d.rate; }, secs * 1000);
}
export function sync(d, limit = .16) {
  const ref = other(d), r = matchRate(d, ref.bpm, limit);
  if (r === null) return false;
  d.setRate(r); align(d, ref); return true;
}
export function level(d) {
  if (!ctx || direct || !d.playing) return 0;
  const b = level.b ??= new Uint8Array(512); d.meter.getByteTimeDomainData(b);
  let m = 0; for (const v of b) m = Math.max(m, Math.abs(v - 128)); return m / 128;
}
// Laços e volta suave à velocidade normal.
setInterval(() => {
  for (const d of [A, B]) if (d.loop && d.playing && d.time >= d.loop[1]) d.el.currentTime = d.loop[0] + (d.time - d.loop[1]) % (d.loop[1] - d.loop[0]);
}, 20);
