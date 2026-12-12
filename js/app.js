import * as E from './engine.js';
import * as P from './party.js';
import { playFx, fx } from './fx.js';
import * as db from './db.js';
import { analyze, readTags, probeDuration, MAX_ANALYZE } from './analyze.js';
import { searchSongs, searchRadio } from './online.js';

const $ = (q, r = document) => r.querySelector(q), $$ = (q, r = document) => [...r.querySelectorAll(q)];
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const mmss = t => { t = Math.max(0, Math.round(t || 0)); const h = t / 3600 | 0, m = (t % 3600) / 60 | 0; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(t % 60).padStart(2, '0'); };
const put = (el, t) => { if (el.textContent !== t) el.textContent = t; };
const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const I = {
  play: svg('<path d="M7 4l13 8-13 8z" fill="currentColor"/>'), pause: svg('<path d="M8 5v14M16 5v14" stroke-width="4"/>'), next: svg('<path d="M5 5l10 7-10 7zM19 5v14"/>'),
  duck: svg('<path d="M4 9v6h4l5 4V5L8 9zM17 10l4 4M21 10l-4 4"/>'), cog: svg('<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>'),
  cake: svg('<path d="M4 20h16M5 20v-7h14v7M5 16c2 2 3-1 5 0s3 1 5 0 2-1 4 0M12 13V8M12 5.5V4"/>'), plus: svg('<path d="M12 5v14M5 12h14"/>'), up: svg('<path d="M12 19V5M6 11l6-6 6 6"/>'), x: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  party: svg('<path d="M4 20l5-12 7 7zM14 4v2M19 9h2M18 4l-3 4"/>'), mesa: svg('<path d="M6 4v16M12 4v16M18 4v16"/><path d="M4 9h4M10 15h4M16 8h4" stroke-width="4"/>'), note: svg('<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>'),
  net: svg('<path d="M3 9a13 13 0 0 1 18 0M6.5 13a8 8 0 0 1 11 0"/><circle cx="12" cy="17.5" r="1.5"/>'), list: svg('<path d="M4 6h16M4 12h10M4 18h7M18 14v6M15 17h6"/>'),
  prev: svg('<path d="M19 5L9 12l10 7zM5 5v14" fill="currentColor"/>'), skip: svg('<path d="M5 5l10 7-10 7zM19 5v14" fill="currentColor"/>'), shuf: svg('<path d="M3 7h4l10 10h4M3 17h4l3-3M14 10l3-3h4M18 4l3 3-3 3M18 14l3 3-3 3"/>'), dots: svg('<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3.5"/>'), star: svg('<path d="M12 2l2 6 7-2-4 6 4 6-7-2-2 6-2-6-7 2 4-6-4-6 7 2z"/>'), folder: svg('<path d="M3 6h6l2 3h10v10H3z"/>'),
  bin: svg('<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>'),
};
const { s, lib } = P;
let view = 'festa', src = 'songs', results = { songs: null, radio: null }, query = { songs: '', radio: '' };

let toastT; function toast(m) { const t = $('#toast'); t.textContent = m; t.hidePopover?.(); t.showPopover?.(); clearTimeout(toastT); toastT = setTimeout(() => t.hidePopover?.(), 2800); }
P.events.addEventListener('toast', e => toast(e.detail));

// --- Capas
const arts = new Map();
const artOf = t => { if (!t) return ''; if (t.artUrl) return /^https:/.test(t.artUrl) ? t.artUrl : ''; if (!t.art) return ''; if (!arts.has(t.id)) arts.set(t.id, URL.createObjectURL(t.art)); return arts.get(t.id); };
const artCss = t => { const u = artOf(t); return u ? `url("${u.replace(/["\\\n]/g, encodeURIComponent)}")` : ''; };
const artTag = t => { const u = artCss(t); return `<span class="art"${u ? ` style="background-image:${esc(u)}"` : ''}>${u ? '' : I.note}</span>`; };
const sub = t => [t.artist, t.duration && mmss(t.duration)].filter(Boolean).join(' · ');
const row = (t, btns) => `<li data-id="${esc(t.id)}"><button class="row" data-act="open">${artTag(t)}<span><strong>${esc(t.title)}</strong><small>${esc(sub(t))}</small></span></button>${btns}</li>`;
const songRow = (t, on) => row(t, ib('open', 'dots', 'Opções de ' + t.title)).replace('class="row" data-act="open"', 'class="row" data-act="playRow"').replace('<li', on ? '<li class="on"' : '<li');
const fold = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const emptyLib = '<li class="empty"><strong>Adicione suas músicas</strong>Elas ficam guardadas no app e tocam sem internet.<button class="btn wide" data-act="folder">Escolher pasta</button><button class="btn wide alt" data-act="pickFiles">Escolher arquivos</button></li>';
const ib = (act, icon, label) => `<button class="icon" data-act="${act}" aria-label="${esc(label)}">${I[icon]}</button>`;

// --- Desenho das telas
function render() {
  $('#partyName').textContent = s.name ? `Festa de ${s.name}` : 'Festa DJ';
  $('#shuffle').setAttribute('aria-pressed', s.shuffle);
  const up = P.upcoming(), q = s.queue;
  $('#queue').innerHTML = (up ? `<li class="on" data-id="up"><button class="row" data-act="open">${artTag(up.track)}<span><strong>${esc(up.track.title)}</strong><small>${up.loading ? 'Carregando…' : up.origin === 'auto' ? 'Escolhida automaticamente' : 'Pronta para entrar'}</small></span></button>${ib('dropUp', 'x', 'Tirar ' + up.track.title)}</li>` : '')
    + q.map((t, i) => row(t, (i ? ib('up', 'up', 'Subir ' + t.title) : '') + ib('drop', 'x', 'Tirar ' + t.title)).replace('<li', `<li data-i="${i}"`)).join('')
    || `<li class="empty"><strong>Fila vazia</strong>${'Toque em play e as músicas seguem sozinhas. Para escolher a próxima, toque nos três pontos ao lado dela.'}</li>`;
  renderLib(); renderDecks(); renderNow(); media();
}
function renderLib() {
  const q = fold($('#libSearch').value), has = lib.size > 0, cur = P.active().track;
  $('#libTools').hidden = !has; $('[data-act=playAll]').innerHTML = `${I.play}Tocar tudo (${lib.size})`;
  const l = [...lib.values()].filter(t => fold(t.title + ' ' + t.artist).includes(q)).sort(P.byTitle);
  $('#libList').innerHTML = l.map(t => songRow(t, t === cur)).join('') || (has ? '<li class="empty"><strong>Nada encontrado</strong>Tente outro nome.</li>' : emptyLib);
}
const artCache = new WeakMap();
function renderNow() {
  const a = P.active(), t = s.radio ? { title: s.radio.name, artist: s.radioState } : a.track;
  put($('#nowTitle'), t?.title || 'Tudo pronto'); put($('#nowArtist'), t ? t.artist || 'Artista desconhecido' : lib.size ? `${lib.size} músicas prontas. É só dar play.` : 'Toque em play para adicionar músicas');
  const on = P.isPlaying() || !!s.birthday;
  for (const b of $$('[data-act=toggle]')) { if (b.dataset.on !== String(on)) { b.dataset.on = on; b.innerHTML = on ? I.pause : I.play; b.setAttribute('aria-label', on ? 'Pausar' : 'Tocar'); } }
  $('#mini').hidden = !t || view === 'festa' || view === 'mesa'; put($('#mini strong'), t?.title || ''); put($('#mini span'), t?.artist || '');
  [E.A, E.B].forEach((d, i) => { const el = $$('.disc')[i]; el.classList.toggle('off', !d.track); if (artCache.get(el) !== d.track) { artCache.set(el, d.track); $('b', el).style.backgroundImage = artCss(d.track); } });
}
const KN = [['low', 'Grave'], ['mid', 'Médio'], ['high', 'Agudo'], ['filter', 'Filtro']];
$('.decks').innerHTML = ['A', 'B'].map(n => `<article class="deck ${n.toLowerCase()}" data-deck="${n}" aria-label="Deck ${n}"><div class="dh"><span class="l">${n}</span><button class="t" data-act="pick"><strong></strong><small></small></button><div class="bpm"><span></span><small></small></div></div>
<canvas aria-hidden="true"></canvas><div class="db"><button class="p" data-act="dPlay" aria-label="Tocar deck ${n}"></button><button data-act="cue">Início</button><button data-act="sync">Sync</button><button data-act="loop" aria-pressed="false">Loop</button></div>
<div class="knobs">${KN.map(([k, l]) => `<div class="knob" role="slider" tabindex="0" data-k="${k}" aria-label="${l} deck ${n}" aria-valuemin="-100" aria-valuemax="100" aria-valuenow="0" style="--k:0"><i></i>${l}</div>`).join('')}</div>
<div class="sl"><span>Volume</span><input data-r="vol" type="range" min="0" max="100" value="100" aria-label="Volume deck ${n}"><output>100%</output></div>
<div class="sl"><span>Velocidade</span><input data-r="rate" type="range" min="-80" max="80" value="0" aria-label="Velocidade deck ${n}"><button data-act="rate0" aria-label="Voltar à velocidade normal">0%</button></div></article>`).join('');
function renderDecks() { for (const el of $$('.deck')) { const d = E.decks[el.dataset.deck]; put($('.t strong', el), d.track?.title || 'Escolher música'); put($('.t small', el), d.loading ? 'Carregando…' : d.track?.artist || (d.track ? 'Artista desconhecido' : 'Toque para carregar')); } }
const fill = r => r.style.setProperty('--v', (r.value - r.min) / (r.max - r.min) * 100 + '%');
function wave(el, d) {
  const c = $('canvas', el), k = devicePixelRatio || 1, w = c.clientWidth * k | 0, h = c.clientHeight * k | 0; if (!w) return;
  if (c.width !== w) { c.width = w; c.height = h; }
  const g = c.getContext('2d'), p = d.track?.peaks, n = Math.floor(w / (4 * k)), pos = d.duration ? d.time / d.duration : 0, col = d === E.A ? '#ffb534' : '#ff6f91';
  g.clearRect(0, 0, w, h);
  for (let i = 0; i < n; i++) { const v = p ? Math.max(p[i / n * p.length | 0], p[Math.min(p.length - 1, (i + .5) / n * p.length | 0)]) / 255 : .08, b = Math.max(2 * k, v * h * .94); g.fillStyle = i / n < pos ? col : '#44707f'; g.fillRect(i * 4 * k, (h - b) / 2, 2.6 * k, b); }
  if (d.loop && d.duration) { g.fillStyle = '#7fe0b855'; g.fillRect(d.loop[0] / d.duration * w, 0, Math.max(3 * k, (d.loop[1] - d.loop[0]) / d.duration * w), h); }
  if (d.track) { g.fillStyle = '#fdf4e3'; g.fillRect(pos * w - k, 0, 2 * k, h); }
}
let last = 0, seeking = false; const spin = [0, 0], calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(100, now - last); if (dt < 30) return; last = now;
  const x = E.ctx ? E.currentX() : E.state.x;
  if (view === 'festa') {
    const a = P.active(), f = E.state.fade, one = s.radio ? null : a;
    [E.A, E.B].forEach((d, i) => { const el = $$('.disc')[i], p = f ? (i ? x : 1 - x) : d === a ? 1 : 0, cur = +(el.dataset.p ?? p), v = f ? p : cur + (p - cur) * (calm ? 1 : .2); el.dataset.p = v; el.style.setProperty('--p', v.toFixed(3)); el.style.zIndex = v > .5 ? 2 : 1; if (d.playing && !calm) { spin[i] = (spin[i] + dt * .2 * d.rate) % 360; $('i', el).style.rotate = $('b', el).style.rotate = spin[i] + 'deg'; } });
    const sk = $('#seek'); sk.disabled = !one?.duration;
    if (!seeking) { sk.value = one?.duration ? one.time / one.duration * 1000 : 0; fill(sk); }
    put($('#tNow'), one?.track ? mmss(one.time) : ''); put($('#tLeft'), one?.track ? '-' + mmss(one.duration - one.time) : ''); put($('#mixState'), f ? 'Mixando…' : '');
  }
  if (view === 'mesa') {
    const xf = $('#xf'); if (xf !== document.activeElement || E.state.fade) xf.value = x * 1000;
    for (const el of $$('.deck')) {
      const d = E.decks[el.dataset.deck], pb = $('.p', el); wave(el, d);
      put($('.bpm span', el), d.bpm ? d.bpm.toFixed(1) : '--'); put($('.bpm small', el), d.track ? '-' + mmss(d.duration - d.time) : 'BPM');
      if (pb.dataset.on !== String(d.playing)) { pb.dataset.on = d.playing; pb.innerHTML = d.playing ? I.pause : I.play; pb.setAttribute('aria-label', (d.playing ? 'Pausar' : 'Tocar') + ' deck ' + d.name); }
      $('[data-act=loop]', el).setAttribute('aria-pressed', !!d.loop);
      const r = $('[data-r=rate]', el), pc = (d.rate - 1) * 100; if (r !== document.activeElement) r.value = pc * 10; fill(r); put($('[data-act=rate0]', el), (pc > .05 ? '+' : '') + pc.toFixed(1) + '%');
    }
  }
}
requestAnimationFrame(frame);
setInterval(renderNow, 700);

// --- Navegação
$('nav').innerHTML = [['festa', 'play', 'Tocar'], ['musicas', 'note', 'Músicas'], ['online', 'net', 'Online']].map(([v, i, n]) => `<button data-view="${v}">${I[i]}${n}</button>`).join('');
function go(v) { view = v; $$('.view').forEach(e => e.hidden = e.id !== v); $$('nav button').forEach(b => b.dataset.view === v ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')); if (v === 'online' && !results[src]) loadOnline(); renderNow(); }

// --- Folha de opções
const sheet = $('#sheet'); let sheetTrack, folder;
for (const d of $$('.sheet')) d.addEventListener('click', e => { if (e.target === d) d.close(); });
const closeBtn = '<button class="btn close" data-act="close">Fechar</button>';
function openTrack(t) {
  sheetTrack = t;
  sheet.innerHTML = `<h2 tabindex="-1" autofocus>${esc(t.title)}</h2><p>${esc(sub(t))}</p><div class="acts"><button data-act="now">${I.play}Tocar agora</button><button data-act="first">${I.up}Tocar a seguir</button><button data-act="last">${I.list}Pôr no fim da fila</button>
  ${t.online ? '' : `<button data-act="useBday">${I.cake}${t.tags?.includes('parabens') ? 'Não usar mais no Parabéns' : 'Usar como música do Parabéns'}</button><button class="del" data-act="del">${I.bin}Apagar do app</button>`}</div>${closeBtn}`;
  if (!sheet.open) sheet.showModal();
}
function openSettings() {
  sheet.innerHTML = `<h2 tabindex="-1" autofocus>Ajustes</h2><label class="field"><span>Nome do aniversariante</span><input id="setName" type="text" maxlength="24" autocomplete="off" value="${esc(s.name)}"></label>
  ${E.direct ? '<p>O volume é pelos botões do celular.</p>' : `<label class="field"><span>Duração da mixagem <output id="xo">${s.xfade} s</output></span><input id="setX" type="range" min="2" max="16" value="${s.xfade}"></label>
  <label class="field"><span>Volume geral <output id="vo">${Math.round(E.state.volume * 100)}%</output></span><input id="setV" type="range" min="0" max="100" value="${E.state.volume * 100}"></label>
  <label class="switch field"><span>Mixar uma música na outra</span><input id="auto" type="checkbox" role="switch"${s.auto ? ' checked' : ''}><i></i></label>`}
  ${E.isIOS || E.direct ? `<label class="switch field"><span>Modo DJ (mixa as músicas, mas pode travar)</span><input id="djMode" type="checkbox" role="switch"${E.direct ? '' : ' checked'}><i></i></label>` : ''}
  <div class="acts"><button data-act="addSheet">${I.plus}Adicionar músicas</button>${E.direct ? '' : `<button data-act="goMesa">${I.mesa}Abrir a mesa de DJ</button>`}</div>${closeBtn}`;
  $$('input[type=range]', sheet).forEach(fill); if (!sheet.open) sheet.showModal();
}
function openAdd() {
  sheet.innerHTML = `<h2 tabindex="-1" autofocus>Adicionar músicas</h2><p>Ficam guardadas no app e tocam sem internet.</p><div class="acts"><button data-act="folder">${I.folder}Escolher uma pasta</button><button data-act="pickFiles">${I.note}Escolher arquivos</button>${folder ? `<button data-act="rescan">${I.shuf}Buscar novas em “${esc(folder.name)}”</button>` : ''}</div>${closeBtn}`;
  if (!sheet.open) sheet.showModal();
}
let pickDeck;
function openPick(d) {
  pickDeck = d; const l = [...lib.values()].sort((a, b) => a.title.localeCompare(b.title, 'pt'));
  sheet.innerHTML = `<h2 tabindex="-1" autofocus>Música para o deck ${d.name}</h2><ul class="list">${l.map(t => row(t, '').replace('data-act="open"', 'data-act="pickThis"')).join('') || '<li class="empty"><strong>Sem músicas ainda</strong>Adicione arquivos em Músicas ou busque em Online.</li>'}</ul>${closeBtn}`;
  sheet.showModal();
}
const find = id => lib.get(id) || results.songs?.find(t => t.id === id) || s.queue.find(t => t.id === id);

const acts = {
  settings: openSettings, addSheet: openAdd, next: P.next, prev: P.prev,
  toggle: () => !lib.size && !s.queue.length && !s.radio && !P.active().track ? openAdd() : P.toggle(),
  shuffle: () => { P.set('shuffle', !s.shuffle); toast(s.shuffle ? 'Ordem aleatória' : 'Em ordem alfabética'); },
  queue: () => $('#queueSheet').showModal(), effects: () => $('#fxSheet').showModal(), goMesa: () => { sheet.close(); go('mesa'); },
  playRow: (b, li) => { document.activeElement?.blur(); P.playNow(find(li.dataset.id)); },
  playAll: () => { const l = [...lib.values()].filter(t => !t.tags?.includes('parabens')).sort(P.byTitle); if (!l.length) return; P.playNow(l[s.shuffle ? Math.random() * l.length | 0 : 0]); go('festa'); },
  pickFiles: () => $('#files').click(),
  useBday: () => { const t = sheetTrack, on = !t.tags?.includes('parabens'); for (const x of lib.values()) if (x.tags?.includes('parabens')) { x.tags = []; db.saveMeta(x); } if (on) { t.tags = ['parabens']; db.saveMeta(t); } sheet.close(); P.set('name', s.name); toast(on ? 'Vai tocar na hora do parabéns' : 'Volta a tocar a melodia do app'); }, birthday: P.birthday, endBirthday: P.endBirthday, goFesta: () => go('festa'), close: b => b.closest('dialog').close(),
  duck: b => { E.unlock(); E.duck(!E.state.ducked); b.setAttribute('aria-pressed', E.state.ducked); },
  open: (b, li) => openTrack(li.dataset.id === 'up' ? P.upcoming()?.track ?? s.queue[0] : li.dataset.i ? s.queue[li.dataset.i] : find(li.dataset.id)),
  add: (b, li) => { const t = find(li.dataset.id); P.enqueue(t); toast(`“${t.title}” entrou na fila`); },
  drop: (b, li) => { s.queue.splice(li.dataset.i, 1); P.set('queue', s.queue); }, up: (b, li) => { const i = +li.dataset.i; s.queue.splice(i - 1, 0, ...s.queue.splice(i, 1)); P.set('queue', s.queue); },
  dropUp: () => { P.upcoming()?.eject(); P.set('queue', s.queue); },
  now: () => { sheet.close(); P.playNow(sheetTrack); }, first: () => { P.enqueue(sheetTrack, true); sheet.close(); toast('É a próxima'); }, last: () => { P.enqueue(sheetTrack); sheet.close(); toast('Entrou na fila'); },
  del: async b => {
    if (!b.dataset.sure) { b.dataset.sure = 1; b.lastChild.textContent = 'Toque de novo para apagar'; return; }
    const t = sheetTrack; sheet.close(); lib.delete(t.id); s.queue = s.queue.filter(x => x !== t); await db.removeTrack(t.id); P.set('queue', s.queue);
  },
  pick: (b, li, d) => openPick(d), pickThis: (b, li) => toDeck(pickDeck, find(li.dataset.id)),
  dPlay: (b, li, d) => { E.unlock(); if (!d.track) return openPick(d); if (d.playing) d.pause(); else { P.stopRadio(); d.play().catch(() => toast('Toque de novo para tocar.')); } },
  cue: (b, li, d) => d.seek(d.track?.start || 0), loop: (b, li, d) => d.track && d.toggleLoop(8), rate0: (b, li, d) => d.setRate(1),
  sync: (b, li, d) => toast(E.sync(d) ? `Deck ${d.name} no ritmo do deck ${E.other(d).name}` : d.track && E.other(d).track ? 'Os ritmos são diferentes demais para sincronizar' : 'Carregue uma música em cada deck'),
  cutA: () => manualX(0), cutB: () => manualX(1),
  radio: (b, li) => { const st = results.radio[li.dataset.i]; P.playRadio(st); },
  retry: () => loadOnline(),
};
function toDeck(d, t) { if (d.playing && !E.other(d).playing) toast(`Troquei a música do deck ${d.name}`); sheet.close(); go('mesa'); if (E.state.fade) manualX(E.state.fade.to); P.loadDeck(d, t); }
function manualX(to) { E.unlock(); P.cancelMove(); if (E.A.playing || E.B.playing) E.fadeTo(to, .6); else E.setX(to); }
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const li = b.closest('li'), deck = E.decks[b.closest('.deck')?.dataset.deck];
  if (b.dataset.act) acts[b.dataset.act](b, li, deck);
  else if (b.dataset.view) go(b.dataset.view);
  else if (b.dataset.src) { src = b.dataset.src; $$('.seg button').forEach(x => x.setAttribute('aria-pressed', x === b)); $('#onSearch').value = query[src]; results[src] ? renderOnline() : loadOnline(); }
});
document.addEventListener('input', e => {
  const r = e.target, d = E.decks[r.closest?.('.deck')?.dataset.deck];
  if (r.type === 'range') fill(r);
  if (r.id === 'seek') { seeking = true; put($('#tNow'), mmss(r.value / 1000 * P.active().duration)); }
  else if (r.id === 'xf') { if (E.state.fade) P.cancelMove(); E.setX(r.value / 1000); }
  else if (r.dataset.r === 'vol') { d.vol = (r.value / 100) ** 1.6; r.nextElementSibling.textContent = r.value + '%'; d.apply(); }
  else if (r.dataset.r === 'rate') d.setRate(1 + r.value / 1000);
  else if (r.id === 'auto') P.set('auto', r.checked);
  else if (r.id === 'libSearch') renderLib();
  else if (r.id === 'setName') P.set('name', r.value.trim());
  else if (r.id === 'setX') { P.set('xfade', +r.value); $('#xo').textContent = r.value + ' s'; }
  else if (r.id === 'setV') { P.setVolume(r.value / 100); $('#vo').textContent = r.value + '%'; }
});
$('#seek').addEventListener('change', e => { const d = P.active(); d.seek(e.target.value / 1000 * d.duration); seeking = false; });
for (const c of $$('.deck canvas')) c.addEventListener('click', e => { const d = E.decks[c.closest('.deck').dataset.deck]; d.seek(e.offsetX / c.clientWidth * d.duration); });

// --- Botões giratórios: arraste para cima/baixo, toque duplo zera
for (const k of $$('.knob')) {
  const d = E.decks[k.closest('.deck').dataset.deck]; let v = 0, y0, v0, lastTap = 0;
  const setK = n => { v = Math.max(-1, Math.min(1, n)); if (Math.abs(v) < .05) v = 0; k.style.setProperty('--k', v); k.setAttribute('aria-valuenow', Math.round(v * 100)); if (k.dataset.k === 'filter') d.filter = v; else d.eq[k.dataset.k] = v < 0 ? v * 26 : v * 8; d.apply(); };
  k.onpointerdown = e => { k.setPointerCapture(e.pointerId); if (e.timeStamp - lastTap < 300) { y0 = null; setK(0); } else { y0 = e.clientY; v0 = v; } lastTap = e.timeStamp; };
  k.onpointermove = e => { if (k.hasPointerCapture(e.pointerId) && y0 != null) setK(v0 + (y0 - e.clientY) / 90); };
  k.onkeydown = e => { const m = { ArrowUp: .1, ArrowRight: .1, ArrowDown: -.1, ArrowLeft: -.1 }[e.key]; if (m) { e.preventDefault(); setK(v + m); } if (e.key === 'Home') setK(0); };
}

// --- Efeitos
const FX = { corneta: ['Corneta', '<path d="M4 10v4h3l11 5V5L7 10zM9 14v5h3"/>'], aplausos: ['Aplausos', '<path d="M7 12l4-7 2 1-2 5 5-5 2 2-8 11H7zM4 5l1 2M4 10H2M18 14l3 1"/>'], sirene: ['Sirene', '<path d="M6 18v-6a6 6 0 0 1 12 0v6M4 20h16M12 3V2M4 6L3 5M20 6l1-1"/>'], tambor: ['Tambor', '<path d="M4 10v7c0 4 16 4 16 0v-7"/><ellipse cx="12" cy="10" rx="8" ry="3"/><path d="M4 2l6 7M20 2l-6 7"/>'], subida: ['Subida', '<path d="M3 20L20 5M13 4h8v8"/>'], impacto: ['Impacto', '<path d="M12 2l2 6 7-2-4 6 4 6-7-2-2 6-2-6-7 2 4-6-4-6 7 2z"/>'], scratch: ['Scratch', '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2"/><path d="M6 12a6 6 0 0 1 6-6"/>'], palmas: ['Palmas', '<path d="M4 17c3 0 3-10 6-10M11 18c3 0 3-12 6-12M3 21h18"/>'] };
$('#pads').innerHTML = Object.keys(fx).map(k => `<button data-fx="${k}">${svg(FX[k][1])}<span>${FX[k][0]}</span></button>`).join('');
$('#pads').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { playFx(b.dataset.fx); navigator.vibrate?.(15); } });

// --- Importar arquivos
const guess = n => { const b = n.replace(/\.[^.]+$/, '').replace(/_/g, ' ').replace(/^\d{1,3}[\s.-]+(?=\D)/, '').trim(), m = b.match(/^(.+?)\s+-\s+(.+)$/); return m ? { artist: m[1], title: m[2] } : { artist: '', title: b }; };
// "01 - PIRATA - Rey Vaqueiro" + artista "Rey Vaqueiro" vira "Pirata"
const tidy = (title, artist) => {
  let t = title.replace(/^\d{1,3}\s*[-.]\s+/, '').trim();
  if (artist && fold(t).endsWith(' - ' + fold(artist))) t = t.slice(0, t.lastIndexOf(' - ')).trim();
  if (t.length > 4 && t === t.toUpperCase()) t = t.toLowerCase().replace(/(^|[\s(/-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
  return t || title;
};
export async function importFiles(files) {
  files = [...files]; if (!files.length) return;
  navigator.storage?.persist?.();
  go('musicas'); importingNow = true; awake();
  const box = $('#importing'); box.hidden = false; let ok = 0, dup = 0; const bad = [];
  for (const [i, f] of files.entries()) {
    box.innerHTML = `Preparando ${i + 1} de ${files.length}: ${esc(f.name)}<progress max="${files.length}" value="${i}" aria-label="Progresso"></progress>`;
    const id = `${f.name}:${f.size}`; if (lib.has(id)) { dup++; continue; }
    try {
      const blob = new Blob([await f.arrayBuffer()], { type: f.type || 'audio/mpeg' }), url = URL.createObjectURL(blob);
      let duration; try { duration = await probeDuration(url); } finally { URL.revokeObjectURL(url); }
      const tags = await readTags(blob), g = guess(f.name);
      const t = { id, title: tidy(tags.title || g.title, tags.artist || g.artist), artist: tags.artist || g.artist, art: tags.art, duration, tags: [], added: Date.now() };
      if (/parab[eé]ns/i.test(t.title)) t.tags.push('parabens');
      if (!(duration > MAX_ANALYZE)) try { Object.assign(t, await analyze(blob)); } catch { /* toca mesmo sem análise */ }
      await db.addTrack(t, blob); P.localTrack(t); ok++; renderLib();
    } catch (e) { bad.push(f.name); if (e?.name === 'QuotaExceededError') { toast('O celular está sem espaço livre.'); break; } }
  }
  importingNow = false; box.hidden = !bad.length; if (bad.length) box.textContent = `Não consegui abrir: ${bad.join(', ')}`;
  toast(ok ? `${ok} ${ok === 1 ? 'música pronta' : 'músicas prontas'}` : dup ? 'Essas músicas já estavam aqui' : 'Nenhuma música adicionada'); render();
}
const AUDIO = /\.(mp3|m4a|aac|wav|flac|ogg|oga|opus)$/i;
const queueImport = f => importing = importing.then(() => importFiles(f));
async function* walk(dir, depth = 0) {
  for await (const h of dir.values()) {
    if (h.name.startsWith('.')) continue;
    if (h.kind === 'file') { if (AUDIO.test(h.name)) yield h; } else if (depth < 6) yield* walk(h, depth + 1);
  }
}
async function scan(dir) {
  const box = $('#importing'); box.hidden = false; box.textContent = `Procurando músicas em “${dir.name}”…`;
  const found = [];
  try { for await (const h of walk(dir)) { try { found.push(await h.getFile()); } catch { /* arquivo sumiu ou sem acesso */ } } }
  catch { box.hidden = true; return toast('Não consegui ler essa pasta. Use “Escolher arquivos”.'); }
  box.hidden = true;
  if (!found.length) return toast('Não achei músicas nessa pasta');
  const fresh = found.filter(f => !lib.has(`${f.name}:${f.size}`));
  if (!fresh.length) return toast(`Nenhuma música nova (${found.length} já estão aqui)`);
  return queueImport(fresh);
}
acts.folder = async () => {
  sheet.close();
  if (!window.showDirectoryPicker) return $('#folderInput').click();
  let dir; try { dir = await showDirectoryPicker({ id: 'musicas', mode: 'read' }); }
  catch (e) { if (e.name !== 'AbortError') $('#folderInput').click(); return; }
  folder = dir; db.saveFolder(dir).catch(() => {});
  return scan(dir);
};
acts.rescan = async () => {
  sheet.close();
  try { if (await folder.requestPermission?.({ mode: 'read' }) === 'denied') return toast('Sem permissão para abrir a pasta'); } catch { /* o navegador pergunta de novo ao ler */ }
  return scan(folder);
};
$('#folderInput').addEventListener('change', e => { const f = [...e.target.files].filter(x => AUDIO.test(x.name)); e.target.value = ''; f.length ? queueImport(f) : toast('Não achei músicas nessa pasta'); });
let importing = Promise.resolve();
$('#files').addEventListener('change', e => { sheet.close(); const f = [...e.target.files]; e.target.value = ''; queueImport(f); });

// --- Online
let reqN = 0;
async function loadOnline() {
  const n = ++reqN, k = src; renderOnline('Buscando…');
  try { const r = await (k === 'songs' ? searchSongs : searchRadio)(query[k]); if (n !== reqN) return; results[k] = r; renderOnline(); }
  catch { if (n === reqN) renderOnline(null, true); }
}
function renderOnline(wait, fail) {
  const songs = src === 'songs'; $('#onSearch').placeholder = songs ? 'Artista, música ou estilo' : 'Nome da rádio'; $('#onSearch').setAttribute('aria-label', $('#onSearch').placeholder);
  $('#onNote').textContent = songs ? (query.songs ? 'Artistas independentes no Audius.' : 'Em alta no Audius, de artistas independentes.') : (query.radio ? 'Rádios do mundo todo.' : 'As mais ouvidas do Brasil.');
  const l = results[src];
  $('#onList').innerHTML = wait ? `<li class="empty">${wait}</li>` : fail ? `<li class="empty"><strong>${navigator.onLine ? 'A busca não respondeu' : 'Sem internet'}</strong>Suas músicas salvas continuam tocando.<br><br><button class="btn" data-act="retry">Tentar de novo</button></li>`
    : !l?.length ? '<li class="empty"><strong>Nada encontrado</strong>Tente outro nome.</li>' : songs ? l.map(t => songRow(t)).join('')
    : l.map((r, i) => `<li data-i="${i}"><button class="row" data-act="radio"><span class="art">${I.net}</span><span><strong>${esc(r.name)}</strong><small>${esc(r.info || 'Ao vivo')}</small></span></button></li>`).join('');
}
$('#onForm').addEventListener('submit', e => { e.preventDefault(); query[src] = $('#onSearch').value.trim(); $('#onSearch').blur(); loadOnline(); });

// --- Parabéns na tela
let confetti;
function cake() {
  const on = !!s.birthday, el = $('#cake'); if (el.hidden === !on) return; el.hidden = !on; $('#cakeName').textContent = s.name ? `, ${s.name}` : ''; cancelAnimationFrame(confetti);
  if (!on || calm) return;
  const c = $('canvas', el), g = c.getContext('2d'), W = c.width = innerWidth, H = c.height = innerHeight, col = ['#ffb534', '#fdf4e3', '#0d1f26', '#7fe0b8'];
  const ps = Array.from({ length: 130 }, () => ({ x: Math.random() * W, y: -Math.random() * H, v: 2 + Math.random() * 3, r: Math.random() * 6, w: 6 + Math.random() * 8, c: col[Math.random() * 4 | 0] }));
  const draw = () => { g.clearRect(0, 0, W, H); for (const p of ps) { p.y += p.v; p.r += .07; if (p.y > H + 20) { p.y = -20; p.x = Math.random() * W; } g.save(); g.translate(p.x + Math.sin(p.r) * 14, p.y); g.rotate(p.r); g.scale(1, Math.cos(p.r * 1.7)); g.fillStyle = p.c; g.fillRect(-p.w / 2, -p.w / 4, p.w, p.w / 2); g.restore(); } confetti = requestAnimationFrame(draw); }; draw();
}

// --- Integração com o celular
let lock, importingNow = false;
async function awake() { try { if ((P.isPlaying() || importingNow) && document.visibilityState === 'visible' && (!lock || lock.released)) lock = await navigator.wakeLock?.request('screen'); } catch { /* sem suporte */ } }
let mediaKey;
function media() {
  const m = navigator.mediaSession; if (!m) return; const t = s.radio ? { title: s.radio.name, artist: 'Rádio ao vivo' } : P.active().track;
  m.playbackState = P.isPlaying() ? 'playing' : 'paused';
  if (t && mediaKey !== t.title) { mediaKey = t.title; const u = artOf(t); m.metadata = new MediaMetadata({ title: t.title, artist: t.artist || 'Festa DJ', artwork: [{ src: u || 'icons/512.png' }] }); }
}
for (const [k, f] of [['play', P.toggle], ['pause', P.toggle], ['nexttrack', P.next], ['previoustrack', P.prev]]) try { navigator.mediaSession?.setActionHandler(k, f); } catch { /* sem suporte */ }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { if (E.ctx) E.unlock(); awake(); } });
document.addEventListener('pointerdown', () => { if (E.ctx && E.ctx.state !== 'running') E.unlock(); });
P.events.addEventListener('change', () => { render(); cake(); awake(); });

for (const [q, i] of [['[data-act=settings]', 'cog'], ['#shuffle', 'shuf'], ['.transport [data-act=prev]', 'prev'], ['.transport [data-act=next]', 'skip'], ['[data-act=queue]', 'list'], ['[data-act=effects] .ic', 'star'], ['.bday .ic', 'cake'], ['[data-act=duck] .ic', 'duck'], ['.top [data-act=addSheet]', 'plus'], ['#mini [data-act=next]', 'skip']]) $(q).innerHTML = I[i];
try { for (const t of await db.allTracks()) P.localTrack(t); } catch { toast('Não consegui abrir a biblioteca. Evite a aba anônima.'); }
try { folder = await db.getFolder(); } catch { /* sem pasta lembrada */ }
document.addEventListener('change', e => { if (e.target.id === 'djMode') { localStorage.som = e.target.checked ? 'mesa' : 'direto'; location.reload(); } });
if (E.direct) $('[data-act=duck]').hidden = true;
P.restore(); go('festa'); render(); $$('input[type=range]').forEach(fill);
// Versão nova: entra logo ao abrir, se nada estiver em uso; senão, fica para a próxima vez que abrir.
const idleNow = () => performance.now() < 30000 && !importingNow && !E.used && !$('dialog[open]');
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  const had = !!navigator.serviceWorker.controller; let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !reloaded && !E.used && !importingNow) { reloaded = true; location.reload(); } });
  navigator.serviceWorker.register('sw.js').then(reg => {
    const offer = w => { if (w && had && idleNow()) w.postMessage('trocar'); };
    offer(reg.waiting);
    reg.addEventListener('updatefound', () => { const w = reg.installing; w?.addEventListener('statechange', () => { if (w.state === 'installed') offer(w); }); });
  }).catch(() => {});
}
