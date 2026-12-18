// Runs the model away from the page, so the board never freezes.
// Tokens, as in the training data: 0 starts a game, then one token for each player's rating, then one for each move.
const START = 0, RATING = 1, MOVE = 32, NONE = -1e9;
let net, info, words, ids;

async function load() {
  info = await (await get('model.json', { cache: 'no-cache' })).json();
  const at = name => `${name}?${info.tag}`; // a new version never mixes with an old file in the cache
  const [program, text, weights] = await Promise.all([
    get(at('fwd.wasm')).then(r => r.arrayBuffer()), get(at('vocab.txt')).then(r => r.text()), download(at('model.bin'), info.bytes)]);
  words = text.trim().split(/\s+/);
  ids = new Map(words.map((w, i) => [w, i + MOVE]));
  net = (await WebAssembly.instantiate(program, {})).instance.exports;
  net._initialize();
  if (net.init()) throw new Error('not enough memory');
  let off = 0;
  for (let i = 0, n; (n = net.param_bytes(i) / 2); i++) {
    // The 16-bit values go into the second half of their place and widen to 32 bits from there.
    new Uint8Array(net.memory.buffer, net.param_ptr(i) + n, n).set(weights.subarray(off, off + n));
    net.widen(i);
    off += n;
  }
  if (off !== weights.length) throw new Error('the weights do not fit the program');
}

async function get(url, options) {
  const r = await fetch(url, options);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r;
}

async function download(url, size) {
  const out = new Uint8Array(size), reader = (await get(url)).body.getReader();
  let n = 0;
  for (let part; !(part = await reader.read()).done; n += part.value.length) {
    out.set(part.value, n);
    postMessage({ type: 'progress', done: n + part.value.length, size });
  }
  if (n !== size) throw new Error('the weights are incomplete');
  return out;
}

const rating = r => RATING + Math.min(29, Math.max(0, Math.floor((r - 600) / 75)));

// The scores of every word after these moves.
function scores(moves) {
  let t = [START, ...info.ratings.map(rating), ...moves.map(m => ids.get(m) ?? MOVE)];
  // The model reads 256 tokens at most. A longer game loses its start. Training rows also begin in the middle of games.
  const max = info.lengths[info.lengths.length - 1];
  if (t.length > max) t = t.slice(-max);
  const length = info.lengths.find(n => n >= t.length);
  const row = new Int32Array(net.memory.buffer, net.idx_ptr(), max);
  row.fill(0);
  row.set(t);
  const start = performance.now(), p = net.run(length, t.length), ms = performance.now() - start;
  if (!p) throw new Error('the model failed');
  return { length, ms, s: new Float32Array(net.memory.buffer, p, 4096).slice() };
}

// `legal` are the legal moves and `allowed` those that the page lets it choose from. `pick` has the highest score of the
// allowed moves and `wish` of the legal ones. `ideas` are the model's top 3 of all its words.
function think(moves, legal, allowed) {
  const { s, ms, length } = scores(moves), ok = new Set(legal);
  s.fill(NONE, 0, MOVE);
  const score = m => ids.has(m) ? s[ids.get(m)] : NONE, best = ms => ms.reduce((a, b) => score(b) >= score(a) ? b : a);
  const top = [...s.keys()].sort((a, b) => s[b] - s[a]).slice(0, 3);
  const sum = s.reduce((t, v) => t + Math.exp(v - s[top[0]]), 0);
  const ideas = top.map(i => ({ move: words[i - MOVE] ?? '?', legal: ok.has(words[i - MOVE]), p: Math.exp(s[i] - s[top[0]]) / sum }));
  return { pick: best(allowed), wish: best(legal), ideas, ms, length };
}

// The time of a move at each length, for the page with ?speed at the end of its address.
function speed() {
  return info.lengths.map(n => {
    const ms = Array.from({ length: 6 }, () => scores(Array.from({ length: n - 5 }, (_, i) => words[(i * 37) % 900])).ms);
    return { tokens: n, first: ms[0], ms: ms.slice(1).sort((a, b) => a - b)[2] };
  });
}

const ready = load().then(() => postMessage({ type: 'ready', info }));
ready.catch(e => postMessage({ type: 'error', text: String(e.message ?? e) }));
onmessage = async ({ data }) => {
  try { await ready; } catch { return; }
  try {
    if (data.type === 'think') postMessage({ type: 'move', id: data.id, ...think(data.moves, data.legal, data.allowed) });
    if (data.type === 'scores') postMessage({ type: 'scores', ...scores(data.moves) });
    if (data.type === 'speed') postMessage({ type: 'speed', rows: speed() });
  } catch (e) { postMessage({ type: 'error', text: String(e.message ?? e) }); }
};
