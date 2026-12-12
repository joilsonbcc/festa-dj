// Efeitos de festa gerados na hora: nenhum arquivo de som para baixar.
import { ctx, fxOut } from './engine.js';
let noiseBuf;
const noise = () => {
  if (!noiseBuf) { noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true; return s;
};
const env = (t, a, hold, r, g) => { const n = ctx.createGain(); n.gain.setValueAtTime(0, t); n.gain.linearRampToValueAtTime(g, t + a); n.gain.setValueAtTime(g, t + a + hold); n.gain.exponentialRampToValueAtTime(.0008, t + a + hold + r); n.connect(fxOut()); return n; };
const osc = (type, f, t, end, to) => { const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); o.connect(to); o.start(t); o.stop(end); return o; };
const filt = (type, f, q, to) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(to); return b; };
const burst = (t, f, q, dur, g) => { const s = noise(); s.connect(filt('bandpass', f, q, env(t, .002, .004, dur, g))); s.start(t, Math.random()); s.stop(t + dur + .1); };

export const fx = {
  corneta(t) { for (const [s, d] of [[0, .13], [.2, .13], [.4, .75]]) { const e = env(t + s, .01, d, .12, .16); for (const f of [392, 466, 587]) { const o = osc('sawtooth', f * 1.04, t + s, t + s + d + .2, e); o.frequency.exponentialRampToValueAtTime(f, t + s + .07); } } },
  aplausos(t) { for (let i = 0; i < 190; i++) { const s = Math.random() * 3; burst(t + s, 900 + Math.random() * 1500, 1.5, .05, (.1 + Math.random() * .16) * Math.min(1, s * 4 + .2) * Math.min(1, (3.1 - s))); } },
  sirene(t) { const e = env(t, .05, 1.9, .3, .16), o = osc('square', 500, t, t + 2.4, filt('lowpass', 2200, 1, e)); for (let i = 0; i < 4; i++) { o.frequency.linearRampToValueAtTime(1150, t + i * .55 + .28); o.frequency.linearRampToValueAtTime(500, t + i * .55 + .55); } },
  tambor(t) { for (let i = 0; i < 44; i++) burst(t + i * .04, 260 + (i % 2) * 50, .9, .08, .12 + i * .009); burst(t + 1.8, 6000, .4, 1.6, .7); fx.impacto(t + 1.8); },
  subida(t) { const s = noise(), e = env(t, 2.4, .05, .15, .4), f = filt('bandpass', 250, 3, e); f.frequency.setValueAtTime(250, t); f.frequency.exponentialRampToValueAtTime(8000, t + 2.5); s.connect(f); s.start(t); s.stop(t + 2.8); const e2 = env(t, 2.4, .05, .15, .08); osc('sawtooth', 110, t, t + 2.8, e2).frequency.exponentialRampToValueAtTime(880, t + 2.5); },
  impacto(t) { osc('sine', 150, t, t + 1.5, env(t, .004, .05, 1.2, .9)).frequency.exponentialRampToValueAtTime(32, t + .5); burst(t, 500, .5, .35, .5); },
  scratch(t) { for (const [s, a, b, d] of [[0, 500, 2400, .11], [.14, 2200, 450, .12], [.3, 600, 2800, .08], [.4, 2600, 400, .2]]) { const n = noise(), f = filt('bandpass', a, 5, env(t + s, .008, d, .03, .9)); f.frequency.setValueAtTime(a, t + s); f.frequency.exponentialRampToValueAtTime(b, t + s + d); n.connect(f); n.start(t + s); n.stop(t + s + d + .1); } },
  palmas(t) { for (let i = 0; i < 8; i++) for (const j of [0, .011, .023]) burst(t + i * .47 + j, 1300, 1.2, .13, .45); },
};
export const playFx = name => { fxOut(); fx[name](ctx.currentTime + .02); };

// Melodia tradicional (domínio público), em compasso 3/4, duas voltas.
const NOTE = { G4: 392, A4: 440, B4: 493.88, C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99 };
const MELODY = 'G4 .75,G4 .25,A4 1,G4 1,C5 1,B4 2,G4 .75,G4 .25,A4 1,G4 1,D5 1,C5 2,G4 .75,G4 .25,G5 1,E5 1,C5 1,B4 1,A4 2,F5 .75,F5 .25,E5 1,C5 1,D5 1,C5 2';
const CHORDS = [[1, [131, 330, 392]], [4, [98, 294, 392]], [7, [98, 294, 349]], [10, [131, 330, 392]], [13, [131, 330, 392]], [16, [175, 349, 440]], [19, [131, 330, 392]], [21, [98, 294, 349]], [22, [131, 330, 392]]];
export function birthdayTune() {
  fxOut();
  const q = .46, t0 = ctx.currentTime + .7, bus = [];
  const voice = (type, f, t, d, g) => { const e = env(t, .012, d * .55, d * .5, g); osc(type, f, t, t + d * 1.2 + .1, e); bus.push(e); };
  for (let r = 0; r < 2; r++) {
    let b = 0; const s = t0 + r * 25 * q;
    for (const n of MELODY.split(',')) { const [k, l] = n.split(' '), d = l * q; voice('triangle', NOTE[k], s + b * q, d, .34); voice('sine', NOTE[k] * 2, s + b * q, d, .12); if (r) voice('square', NOTE[k] / 2, s + b * q, d, .05); b += +l; }
    for (const [at, [bass, x, y]] of CHORDS) { const c = s + at * q; voice('triangle', bass, c, q * 1.3, .42); for (const k of at === 21 ? [] : at === 19 ? [1] : [1, 2]) { voice('sine', x, c + k * q, q * .6, .13); voice('sine', y, c + k * q, q * .6, .13); } }
    for (let k = 1; k < 25; k++) burst(s + k * q, 1400, 1.3, .1, k % 3 === 1 ? .34 : .18);
  }
  const ms = (t0 - ctx.currentTime + 50 * q) * 1000;
  setTimeout(() => stopped || playFx('aplausos'), ms - 600);
  let stopped = false;
  return { ms: ms + 2400, stop() { stopped = true; for (const e of bus) e.disconnect(); } };
}
