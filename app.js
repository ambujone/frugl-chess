import { Chess, K, Q, R, B, N, name } from './chess.js';

const $ = id => document.getElementById(id);
const PIECES = ['', 'pawn', 'knight', 'bishop', 'rook', 'queen', 'king'];
const SLOWEST = 400; // its move shows after 0.4 seconds at least, so the eye can follow
let game, line, me, legal, over, picked, info, broken, turnId = 0, asked = 0;
// line: one entry a move, { m, san, own } with `own` for the moves of the model

const worker = new Worker('worker.js');
worker.onerror = () => fail('the model did not start');
worker.onmessage = ({ data }) => {
  if (data.type === 'progress') return info || say(`Loading the model: ${Math.round(100 * data.done / data.size)}%`);
  if (data.type === 'ready') {
    info = data.info;
    showInfo();
    if (location.search.includes('speed')) { $('speed').hidden = false; $('speed').textContent = 'Measuring. This takes a few seconds.'; worker.postMessage({ type: 'speed' }); }
    update();
    return ask();
  }
  if (data.type === 'error') return fail(data.text);
  if (data.type === 'speed') return showSpeed(data.rows);
  if (data.type === 'move' && data.id === turnId) {
    const id = turnId;
    setTimeout(() => { if (id === turnId) answer(data); }, Math.max(0, SLOWEST - (performance.now() - asked)));
  }
};

function fail(text) {
  broken = true;
  say(/simd|validat|compile/i.test(text) ? 'This browser is too old for the model. Try a newer one.' : `The model did not load (${text}). Reload the page to try again.`);
}

function count(n) {
  return n >= 1e6 ? `${(Math.floor(n / 1e5) / 10).toLocaleString('en')} million` : n.toLocaleString('en');
}

const pct = x => `${+(100 * x).toFixed(2)}%`;

function showInfo() {
  const r = info.result;
  $('size').textContent = `${Math.round(info.bytes / 1e6)} MB`;
  $('about').textContent = info.note || `It read ${count(info.games)} games and nobody told it the rules.` +
    (r ? ` Against Stockfish at its weakest level it won ${r.stockfish[0]} games, drew ${r.stockfish[1]} and lost ${r.stockfish[2]}.` : '');
  if (r) showResult(r);
  $('version').textContent = `Version ${info.version} of ${info.of}. ${(info.params / 1e6).toFixed(1)} million weights.`;
}

// The tests of the model on the page, from model.json. A draw counts as half a win.
function showResult(r) {
  const score = ([w, d, l]) => (w + d / 2) / (w + d + l), n = ([w, d, l]) => w + d + l, sf = score(r.stockfish);
  const [rw, rd] = r.random;
  $('tested').append(...[
    `Stockfish is a strong chess program. At its weakest level it played ${n(r.stockfish)} games against this AI. The AI won ${r.stockfish[0]}, drew ${r.stockfish[1]} and lost ${r.stockfish[2]}. A draw counts as half a win. That gives a score of ${pct(sf)}.`,
    `Against a player that picks random moves it won ${rw} of ${n(r.random)} games.` + (rd ? ` The other ${rd} were draws.` : ''),
    `Its own top choice was a legal move in ${pct(r.legal)} of ${r.positions.toLocaleString('en')} positions from games it never saw.`,
    'These numbers are without the help of the page.',
  ].map(t => Object.assign(el('p', t), { className: 'small' })));
  $('helped').textContent = `With this help it scored ${pct(r.stockfish_help)} against Stockfish and won ${r.random_help[0]} of ${n(r.random_help)} games against random moves.`;
  $('marks').textContent = `The marks for the final AI were also written down before training. Under 25% against Stockfish it would not go out. 50% would count as a success. It scored ${pct(sf)}.`;
  $('tested').hidden = $('helped').hidden = $('gate').hidden = false;
}

function showSpeed(rows) {
  $('speed').innerHTML = '<h2>Speed on this device</h2><table><tr><th>Moves so far</th><th>Time for a move</th></tr>' +
    rows.map(r => `<tr><td>up to ${r.tokens - 3}</td><td>${(r.ms / 1000).toFixed(2)} s</td></tr>`).join('') +
    '</table><p class="small">A move of White and a move of Black count as two.</p>';
  $('speed').dataset.rows = JSON.stringify(rows);
}

// ---- the game ----------------------------------------------------------

function start(colour) {
  game = new Chess();
  line = [];
  me = colour;
  turnId++;
  $('played').textContent = 'Make a move and it will show what it wants to play.';
  layout();
  update();
  ask();
}

function ask() {
  if (!info || broken || over || game.turn === me) return;
  asked = performance.now();
  const san = m => game.san(m, legal);
  worker.postMessage({ type: 'think', id: ++turnId, moves: line.map(x => x.san), legal: legal.map(san), allowed: game.helped(legal).map(san) });
}

function answer({ pick, wish, ideas, ms }) {
  move(legal.find(m => game.san(m, legal) === pick), { ideas, ms, pick, wish });
}

function move(m, own, still) {
  line.push({ m, san: game.san(m, legal), own });
  game.play(m);
  picked = null;
  update();
  if (!still) slide(m);
  ask();
}

function undo() {
  // Back to the last position where it was the player's turn.
  if (!line.some((_, i) => (i % 2 ? -1 : 1) === me)) return;
  do { game.undo(); line.pop(); } while (game.turn !== me);
  turnId++;
  picked = null;
  closePromo();
  update();
}

const ENDS = {
  mate: 'Checkmate', stalemate: 'Draw by stalemate', material: 'Draw. Too few pieces are left for a mate',
  repetition: 'Draw. The same position came three times', fifty: 'Draw. 50 moves without a capture or a pawn move',
};

function update() {
  legal = game.legal();
  over = game.end(legal);
  draw();
  const status = $('status');
  status.className = over ? 'over' : '';
  if (over) say(over.how === 'mate' ? `Checkmate. ${over.won === me ? 'You win.' : 'It wins.'}` : ENDS[over.how] + '.');
  else if (info && !broken) say(game.turn !== me ? 'It is thinking' : game.inCheck() ? 'You are in check. Your move.' : line.length ? 'Your move' : 'You start');

  const own = line.filter(x => x.own), good = own.filter(x => x.own.ideas[0].legal).length, last = own[own.length - 1];
  $('own').textContent = own.length ? `${good} of ${own.length} ${own.length === 1 ? 'time' : 'times'} (${Math.round(100 * good / own.length)}%)` : 'No moves yet';
  $('ideas').replaceChildren(...(last?.own.ideas ?? []).map(({ move, legal, p }) => {
    const li = document.createElement('li');
    li.className = legal ? '' : 'no';
    li.innerHTML = '<span class="w"></span><span class="bar"><u></u></span><span class="x"></span><span class="t"></span>';
    li.children[0].textContent = move;
    li.children[1].firstChild.style.width = `${100 * p}%`;
    li.children[2].textContent = legal ? '' : 'not legal';
    li.children[3].textContent = percent(p);
    return li;
  }));
  if (last) {
    const i = line.indexOf(last);
    $('for').firstChild.textContent = `Its top 3 ideas for move ${(i >> 1) + 1} `;
    $('took').textContent = `${(last.own.ms / 1000).toFixed(2)} s`;
    $('played').textContent = last.own.wish !== last.san ? `It wanted to play ${last.own.wish}. The page helped it and played ${last.san}.`
      : last.own.ideas[0].move === last.san ? `It played ${last.san}, its top choice.`
      : last.own.ideas[0].legal ? `It played ${last.san}.` : `It played ${last.san}. That is its best legal move.`;
  } else {
    $('for').firstChild.textContent = 'Its top 3 ideas ';
    $('took').textContent = '';
    $('played').textContent = 'Make a move and it will show what it wants to play.';
  }

  const max = info?.lengths.at(-1) ?? 256, cut = line.length + 3 > max, words = line.map(x => x.san).slice(cut ? -max : 0);
  $('text').replaceChildren(...(cut ? [] : [el('em', '1900 1900 ')]), words.slice(0, -1).map(w => w + ' ').join(''), el('b', words.at(-1) ?? ''));
  $('text').scrollTop = 1e6;
  $('sees').textContent = cut ? `It never sees the board. It reads ${max} words at most, so it no longer sees the start of this game.`
    : 'It never sees the board. It sees this text. 1900 is the rating we give for both players.';
  $('undo').disabled = !line.some((_, i) => (i % 2 ? -1 : 1) === me);
  $('copy').disabled = !line.length;
  $('white').className = me > 0 ? 'on' : '';
  $('black').className = me < 0 ? 'on' : '';
}

const say = text => { if ($('status').textContent !== text) $('status').textContent = text; };
const percent = p => p < 0.005 ? '<1%' : `${Math.round(100 * p)}%`;
const el = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });

function result() {
  const n = Math.ceil(line.length / 2), moves = n === 1 ? '1 move' : `${n} moves`, ai = `a chess AI that has read ${count(info?.games ?? 0)} games`;
  const own = line.filter(x => x.own), good = own.filter(x => x.own.ideas[0].legal).length;
  return [
    !over ? `I am playing ${ai}. ${moves} so far.`
      : over.won === me ? `I beat ${ai}. Checkmate in ${moves}.`
      : over.won ? `I lost to ${ai}. Checkmate in ${moves}.`
      : `I drew with ${ai} after ${moves}.`,
    own.length ? `Its own top choice was a legal move ${good} of ${own.length} times.` : '',
    `Can you beat it? ${location.origin}${location.pathname}`,
  ].filter(Boolean).join('\n');
}

async function copy() {
  const text = result();
  let ok = true;
  try { await navigator.clipboard.writeText(text); } catch {
    // Pages without https, such as a test on the local network, have no clipboard object.
    const t = Object.assign(document.createElement('textarea'), { value: text, readOnly: true });
    t.style.cssText = 'position:fixed;opacity:0';
    document.body.append(t);
    t.select();
    t.setSelectionRange(0, text.length);
    ok = document.execCommand('copy');
    t.remove();
  }
  $('copy').textContent = ok ? 'Copied' : 'Copy failed';
  setTimeout(() => { $('copy').textContent = 'Copy result'; }, 1500);
}

// ---- the board ---------------------------------------------------------

const board = $('board');
let cells = [];

function layout() {
  const order = [...Array(64).keys()];
  if (me < 0) order.reverse();
  const focus = cells.findIndex(c => c === document.activeElement);
  cells = [];
  board.replaceChildren(...order.map((s, i) => {
    const b = document.createElement('button');
    b.className = 'sq' + (((s & 7) + (s >> 3)) & 1 ? ' d' : '');
    b.dataset.s = s;
    b.tabIndex = i === 56 ? 0 : -1;
    if (i % 8 === 0) b.append(Object.assign(el('i', name(s)[1]), { className: 'r' }));
    if (i > 55) b.append(Object.assign(el('i', name(s)[0]), { className: 'f' }));
    cells[s] = b;
    return b;
  }), veil, promo);
  closePromo();
  if (focus >= 0) cells[focus].focus();
}

const SVG = 'http://www.w3.org/2000/svg';
function man(p) {
  const svg = document.createElementNS(SVG, 'svg'), use = document.createElementNS(SVG, 'use');
  svg.setAttribute('class', `man ${p > 0 ? 'white' : 'black'}`);
  svg.setAttribute('stroke-width', '4');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('stroke-linecap', 'round');
  use.setAttribute('href', `#p${Math.abs(p)}`);
  svg.append(use);
  return svg;
}

const myTurn = () => !over && game.turn === me;
const targets = s => myTurn() ? legal.filter(m => m.from === s) : [];

function draw() {
  const last = line.at(-1)?.m, go = picked === null ? [] : targets(picked);
  const check = game.inCheck() ? game.board.indexOf(game.turn * K) : -1;
  cells.forEach((b, s) => {
    const p = game.board[s], svg = b.querySelector('.man'), mark = go.find(m => m.to === s);
    if (+(b.dataset.p ?? 0) !== p) {
      svg?.remove();
      if (p) b.append(man(p));
      b.dataset.p = p;
    }
    b.classList.toggle('last', !!last && (last.from === s || last.to === s));
    b.classList.toggle('sel', picked === s);
    b.classList.toggle('check', check === s);
    b.classList.toggle('go', !!mark);
    b.classList.toggle('full', !!mark && mark.taken > 0);
    b.classList.toggle('mine', myTurn() && p * me > 0);
    b.ariaLabel = name(s) + (p ? ` ${p > 0 ? 'white' : 'black'} ${PIECES[Math.abs(p)]}` : '') + (mark ? ' can go here' : '');
  });
}

function slide(m) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const go = (from, to) => {
    const a = cells[from].getBoundingClientRect(), b = cells[to].getBoundingClientRect(), svg = cells[to].querySelector('.man');
    cells[to].style.zIndex = 2;
    svg.animate([{ transform: `translate(${a.x - b.x}px, ${a.y - b.y}px)` }, { transform: 'none' }], { duration: 180, easing: 'ease-out' })
      .onfinish = () => { cells[to].style.zIndex = ''; };
  };
  go(m.from, m.to);
  if (m.castle) m.to > m.from ? go(m.from + 3, m.from + 1) : go(m.from - 4, m.from - 1);
}

function tryMove(to, still) {
  const ms = targets(picked).filter(m => m.to === to);
  if (!ms.length) return false;
  if (ms.length === 1) move(ms[0], undefined, still);
  else openPromo(ms);
  return true;
}

const promo = Object.assign(document.createElement('div'), { id: 'promo', hidden: true });
const veil = Object.assign(document.createElement('div'), { id: 'veil', hidden: true, onclick: () => { closePromo(); picked = null; draw(); } });
promo.setAttribute('role', 'group');
promo.ariaLabel = 'Promote to';
function openPromo(ms) {
  const file = ms[0].to & 7;
  promo.style.left = `${12.5 * (me > 0 ? file : 7 - file)}%`;
  promo.replaceChildren(...[Q, N, R, B].map(p => {
    const b = document.createElement('button');
    b.ariaLabel = PIECES[p];
    b.append(man(p * me));
    b.onclick = () => { closePromo(); move(ms.find(m => m.promo === p)); };
    return b;
  }));
  promo.hidden = veil.hidden = false;
  promo.firstChild.focus({ focusVisible: false });
}
function closePromo() { promo.hidden = veil.hidden = true; }

function tap(s) {
  if (picked !== null && tryMove(s)) return;
  picked = picked !== s && targets(s).length ? s : null;
  draw();
}

// Drag with a mouse or a finger. A press that does not travel is a tap.
let drag = null, dragged = false;
board.addEventListener('pointerdown', e => {
  dragged = false;
  const b = e.target.closest('.sq');
  if (!b || e.button || drag || !b.classList.contains('mine')) return;
  if (e.pointerType !== 'mouse') b.releasePointerCapture?.(e.pointerId);
  drag = { id: e.pointerId, b, x: e.clientX, y: e.clientY, on: false };
});
addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y, svg = drag.b.querySelector('.man');
  if (!drag.on && Math.hypot(dx, dy) < 6) return;
  if (!svg || !myTurn()) { endDrag(); return; }
  if (!drag.on) { drag.on = true; picked = +drag.b.dataset.s; draw(); drag.b.classList.add('held', e.pointerType); }
  const r = drag.b.getBoundingClientRect();
  svg.style.transform = `translate(${e.clientX - r.x - r.width / 2}px, ${e.clientY - r.y - r.height / 2}px)`;
});
function endDrag() {
  drag?.b.classList.remove('held', 'mouse', 'touch', 'pen');
  const svg = drag?.b.querySelector('.man');
  if (svg) svg.style.transform = '';
  drag = null;
}
addEventListener('pointerup', e => {
  if (!drag || e.pointerId !== drag.id) return;
  const { on } = drag;
  endDrag();
  if (!on) return; // the click event handles a tap
  dragged = true;
  const s = document.elementFromPoint(e.clientX, e.clientY)?.closest('.sq')?.dataset.s;
  if (s === undefined || !tryMove(+s, true)) { picked = null; draw(); }
});
addEventListener('pointercancel', e => { if (drag && e.pointerId === drag.id) { endDrag(); picked = null; draw(); } });
board.addEventListener('click', e => {
  const b = e.target.closest('.sq');
  if (b && !dragged) tap(+b.dataset.s);
  dragged = false;
});
board.addEventListener('keydown', e => {
  if (e.key === 'Escape') { closePromo(); picked = null; draw(); }
  const b = e.target.closest('.sq'), step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -8, ArrowDown: 8 }[e.key];
  if (!b || !step) return;
  e.preventDefault();
  const all = [...board.querySelectorAll('.sq')], i = all.indexOf(b), t = all[i + step];
  if (!t || (Math.abs(step) === 1 && i >> 3 !== (i + step) >> 3)) return;
  b.tabIndex = -1;
  t.tabIndex = 0;
  t.focus();
});
board.addEventListener('contextmenu', e => e.preventDefault());

$('white').onclick = () => start(1);
$('black').onclick = () => start(-1);
$('undo').onclick = undo;
$('copy').onclick = copy;
start(1);
