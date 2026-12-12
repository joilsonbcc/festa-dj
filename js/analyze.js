// Lê etiquetas ID3 e analisa a música: onda, BPM, volume e silêncio nas pontas.
const RATE = 22050, HOP = 256, BINS = 500;
export const MAX_ANALYZE = 12 * 60; // acima disso, decodificar estouraria a memória do celular

const decodeText = b => {
  const enc = b[0], d = b.subarray(1);
  const label = enc === 1 ? (d[0] === 0xfe ? 'utf-16be' : 'utf-16le') : enc === 2 ? 'utf-16be' : enc === 3 ? 'utf-8' : 'windows-1252';
  return new TextDecoder(label).decode(d).replace(/﻿/g, '').split('\0')[0].trim();
};

export async function readTags(blob) {
  const out = {};
  try {
    const h = new Uint8Array(await blob.slice(0, 10).arrayBuffer());
    if (String.fromCharCode(h[0], h[1], h[2]) !== 'ID3' || h[3] < 3) return out;
    const sync = (b, i) => (b[i] << 21) | (b[i + 1] << 14) | (b[i + 2] << 7) | b[i + 3];
    const b = new Uint8Array(await blob.slice(10, 10 + sync(h, 6)).arrayBuffer());
    let p = 0;
    while (p + 10 < b.length && b[p]) {
      const id = String.fromCharCode(...b.subarray(p, p + 4));
      const size = h[3] === 4 ? sync(b, p + 4) : ((b[p + 4] << 24) | (b[p + 5] << 16) | (b[p + 6] << 8) | b[p + 7]);
      if (size <= 0 || p + 10 + size > b.length) break;
      const d = b.subarray(p + 10, p + 10 + size);
      if (id === 'TIT2') out.title = decodeText(d);
      if (id === 'TPE1') out.artist = decodeText(d);
      if (id === 'APIC' && size < 3e6) {
        let i = 1; while (d[i]) i++;
        const mime = new TextDecoder().decode(d.subarray(1, i)) || 'image/jpeg';
        i += 2;
        const wide = d[0] === 1 || d[0] === 2;
        if (wide) { while (i < d.length && (d[i] || d[i + 1])) i += 2; i += 2; }
        else { while (d[i]) i++; i++; }
        out.art = new Blob([d.slice(i)], { type: mime });
      }
      p += 10 + size;
    }
  } catch { /* etiqueta estragada: usamos o nome do arquivo */ }
  return out;
}

export const probeDuration = url => new Promise((ok, no) => {
  const a = new Audio();
  const timer = setTimeout(() => no(new Error('tempo esgotado')), 15000);
  const done = f => { clearTimeout(timer); a.onloadedmetadata = a.onerror = null; const d = a.duration; a.removeAttribute('src'); f(d); };
  a.preload = 'metadata';
  a.onloadedmetadata = () => done(ok);
  a.onerror = () => done(() => no(new Error('formato não suportado')));
  a.src = url;
});

export function tempo(x, rate = RATE) {
  // Envelope de ataques com ênfase no grave, numa janela de até 100 s no meio da faixa.
  const len = Math.min(x.length, 100 * rate), from = (x.length - len) >> 1;
  const n = Math.floor(len / HOP), env = new Float32Array(n);
  let lp = 0, pl = 0, pf = 0; const k = 1 - Math.exp(-2 * Math.PI * 160 / rate);
  for (let f = 0; f < n; f++) {
    let el = 0, ef = 0;
    for (let i = from + f * HOP, e = i + HOP; i < e; i++) { lp += k * (x[i] - lp); el += lp * lp; ef += x[i] * x[i]; }
    el = Math.log1p(el * 50); ef = Math.log1p(ef * 10);
    env[f] = Math.max(0, el - pl) + .5 * Math.max(0, ef - pf);
    pl = el; pf = ef;
  }
  const fps = rate / HOP;
  let mean = 0; for (const v of env) mean += v / n;
  for (let i = 0; i < n; i++) env[i] -= mean;
  const maxLag = Math.min(n - 2, Math.ceil(16 * 60 / 70 * fps) + 2);
  if (maxLag < fps * 8) return {};
  const ac = new Float32Array(maxLag + 2);
  for (let l = 0; l < ac.length; l++) { let s = 0; for (let i = 0; i + l < n; i++) s += env[i] * env[i + l]; ac[l] = s / (n - l); }
  if (ac[0] < 1e-6) return {};
  const at = l => { const i = l | 0; return i + 1 >= ac.length ? 0 : ac[i] + (l - i) * (ac[i + 1] - ac[i]); };
  let best = 0, bpm = 0;
  for (let t = 72; t <= 180; t += .05) {
    const lag = 60 / t * fps;
    let s = 0; for (const m of [1, 2, 3, 4, 8, 16]) s += at(lag * m);
    s *= Math.exp(-.5 * (Math.log2(t / 118) / .7) ** 2);
    if (s > best) { best = s; bpm = t; }
  }
  if (best < ac[0] * .25) return {}; // sem pulso claro
  const per = 60 / bpm * fps, P = 48, fold = new Float32Array(P);
  for (let i = 0; i < n; i++) fold[Math.floor((i % per) / per * P) % P] += env[i];
  let pi = 0; for (let i = 1; i < P; i++) if (fold[i] > fold[pi]) pi = i;
  const beat = ((from / rate) + (pi + .5) / P * 60 / bpm) % (60 / bpm);
  return { bpm: Math.round(bpm * 100) / 100, beat };
}

export async function analyze(blob) {
  const C = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const buf = await new C(1, 1, RATE).decodeAudioData(await blob.arrayBuffer());
  const x = buf.getChannelData(0), n = x.length, step = n / BINS;
  const peaks = new Uint8Array(BINS);
  let sum = 0, top = 1e-4; const raw = new Float32Array(BINS);
  for (let b = 0; b < BINS; b++) {
    let s = 0, c = 0;
    for (let i = (b * step) | 0, e = ((b + 1) * step) | 0; i < e; i++) { s += x[i] * x[i]; c++; }
    raw[b] = Math.sqrt(s / (c || 1)); top = Math.max(top, raw[b]); sum += s;
  }
  for (let b = 0; b < BINS; b++) peaks[b] = Math.round(raw[b] / top * 255);
  let a = 0, z = n - 1; const th = .012;
  while (a < n && Math.abs(x[a]) < th) a++;
  while (z > a && Math.abs(x[z]) < th) z--;
  if (a >= z) { a = 0; z = n - 1; }
  const rms = Math.sqrt(sum / n);
  return { duration: buf.duration, peaks, start: Math.max(0, a / RATE - .05), end: z / RATE, gain: rms > 1e-4 ? Math.min(2, Math.max(.45, .17 / rms)) : 1, ...tempo(x) };
}
