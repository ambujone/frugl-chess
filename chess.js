// The rules of chess. Squares are 0 (a8) to 63 (h1). White pieces are 1 to 6 and black pieces are -1 to -6.
export const P = 1, N = 2, B = 3, R = 4, Q = 5, K = 6;
const LETTER = ' PNBRQK';
const WORTH = [0, 1, 3, 3, 5, 9, 0];
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export const name = s => 'abcdefgh'[s & 7] + (8 - (s >> 3));
export const square = t => t.charCodeAt(0) - 97 + 8 * (8 - t[1]);

// For each square, the squares that each piece reaches. Sliding pieces get one list for each direction.
const walk = (dirs, far) => Array.from({ length: 64 }, (_, s) => dirs.map(([dx, dy]) => {
  const out = [];
  for (let x = (s & 7) + dx, y = (s >> 3) + dy; x >= 0 && x < 8 && y >= 0 && y < 8; x += dx, y += dy) {
    out.push(x + 8 * y);
    if (!far) break;
  }
  return out;
}).filter(r => r.length));
const STRAIGHT = [[0, -1], [1, 0], [0, 1], [-1, 0]], DIAGONAL = [[1, -1], [1, 1], [-1, 1], [-1, -1]];
const KNIGHT = walk([[1, -2], [2, -1], [2, 1], [1, 2], [-1, 2], [-2, 1], [-2, -1], [-1, -2]], false);
const KING = walk([...STRAIGHT, ...DIAGONAL], false);
const ROOK = walk(STRAIGHT, true), BISHOP = walk(DIAGONAL, true), QUEEN = walk([...STRAIGHT, ...DIAGONAL], true);
const REACH = [null, null, KNIGHT, BISHOP, ROOK, QUEEN, KING];

// Castling rights as bits: 1 white short, 2 white long, 4 black short, 8 black long.
// A move from or to one of these squares ends the rights in the mask.
const ENDS = { 60: 3, 63: 1, 56: 2, 4: 12, 7: 4, 0: 8 };

export class Chess {
  constructor(fen = START) {
    const [rows, turn, rights, ep, half, full] = fen.split(' ');
    this.board = new Int8Array(64);
    let s = 0;
    for (const c of rows) {
      if (c === '/') continue;
      if (c > '0' && c < '9') { s += +c; continue; }
      const p = LETTER.indexOf(c.toUpperCase());
      this.board[s++] = c === c.toUpperCase() ? p : -p;
    }
    this.turn = turn === 'w' ? 1 : -1;
    this.rights = [...'KQkq'].reduce((m, c, i) => m | (rights.includes(c) ? 1 << i : 0), 0);
    this.ep = ep === '-' ? -1 : square(ep);
    this.half = +(half ?? 0);
    this.full = +(full ?? 1);
    this.past = [];
    this.keys = [this.key()];
  }

  attacked(s, by) {
    const b = this.board, x = s & 7, up = s + 8 * by;
    if (up >= 0 && up < 64 && ((x > 0 && b[up - 1] === by * P) || (x < 7 && b[up + 1] === by * P))) return true;
    for (const [t] of KNIGHT[s]) if (b[t] === by * N) return true;
    for (const [t] of KING[s]) if (b[t] === by * K) return true;
    for (const [rays, piece] of [[ROOK, R], [BISHOP, B]])
      for (const ray of rays[s])
        for (const t of ray)
          if (b[t]) {
            if (b[t] === by * piece || b[t] === by * Q) return true;
            break;
          }
    return false;
  }

  inCheck(side = this.turn) {
    return this.attacked(this.board.indexOf(side * K), -side);
  }

  // Moves that follow how the pieces move, without asking whether the own king is then in check.
  pseudo() {
    const b = this.board, us = this.turn, out = [];
    const add = (from, to, more) => out.push({ from, to, piece: Math.abs(b[from]), taken: Math.abs(b[to]), promo: 0, ep: false, castle: false, ...more });
    const pawn = (from, to, more) => {
      if (to < 8 || to > 55) for (const promo of [Q, R, B, N]) add(from, to, { promo });
      else add(from, to, more);
    };
    for (let s = 0; s < 64; s++) {
      const p = b[s] * us;
      if (p <= 0) continue;
      if (p === P) {
        const f = s - 8 * us, x = s & 7;
        if (!b[f]) {
          pawn(s, f);
          if (s >> 3 === (us > 0 ? 6 : 1) && !b[f - 8 * us]) add(s, f - 8 * us);
        }
        for (const t of [x > 0 ? f - 1 : -1, x < 7 ? f + 1 : -1]) {
          if (t < 0) continue;
          if (b[t] * us < 0) pawn(s, t);
          else if (t === this.ep) add(s, t, { ep: true, taken: P });
        }
        continue;
      }
      for (const ray of REACH[p][s])
        for (const t of ray) {
          if (b[t] * us <= 0) add(s, t);
          if (b[t]) break;
        }
      if (p === K) {
        const short = us > 0 ? 1 : 4;
        if (this.rights & short && !b[s + 1] && !b[s + 2] &&
            !this.attacked(s, -us) && !this.attacked(s + 1, -us)) add(s, s + 2, { castle: true });
        if (this.rights & (short << 1) && !b[s - 1] && !b[s - 2] && !b[s - 3] &&
            !this.attacked(s, -us) && !this.attacked(s - 1, -us)) add(s, s - 2, { castle: true });
      }
    }
    return out;
  }

  legal() {
    const us = this.turn;
    return this.pseudo().filter(m => {
      this.apply(m);
      const ok = !this.inCheck(us);
      this.revert();
      return ok;
    });
  }

  apply(m) {
    const b = this.board, us = this.turn;
    this.past.push({ m, hit: b[m.to], rights: this.rights, ep: this.ep, half: this.half });
    b[m.to] = m.promo ? us * m.promo : b[m.from];
    b[m.from] = 0;
    if (m.ep) b[m.to + 8 * us] = 0;
    if (m.castle) {
      const [from, to] = m.to > m.from ? [m.from + 3, m.from + 1] : [m.from - 4, m.from - 1];
      b[to] = b[from];
      b[from] = 0;
    }
    this.rights &= ~((ENDS[m.from] | 0) | (ENDS[m.to] | 0));
    this.ep = m.piece === P && Math.abs(m.to - m.from) === 16 ? (m.from + m.to) / 2 : -1;
    this.half = m.piece === P || m.taken ? 0 : this.half + 1;
    if (us < 0) this.full++;
    this.turn = -us;
  }

  revert() {
    const { m, hit, rights, ep, half } = this.past.pop(), b = this.board, us = -this.turn;
    b[m.from] = m.promo ? us * P : b[m.to];
    b[m.to] = hit;
    if (m.ep) b[m.to + 8 * us] = -us * P;
    if (m.castle) {
      const [from, to] = m.to > m.from ? [m.from + 3, m.from + 1] : [m.from - 4, m.from - 1];
      b[from] = b[to];
      b[to] = 0;
    }
    Object.assign(this, { rights, ep, half, turn: us });
    if (us < 0) this.full--;
  }

  play(m) {
    this.apply(m);
    this.keys.push(this.key());
  }

  undo() {
    this.revert();
    this.keys.pop();
  }

  // Two positions are the same if the same moves are possible. The en passant square counts only if a pawn can take there.
  key() {
    const ep = this.ep >= 0 && this.legal().some(m => m.ep);
    return `${this.board.join()} ${this.turn} ${this.rights} ${ep ? this.ep : '-'}`;
  }

  // The move as chess players write it, without the signs for check and mate.
  san(m, legal = this.legal()) {
    if (m.castle) return m.to > m.from ? 'O-O' : 'O-O-O';
    const to = (m.taken ? 'x' : '') + name(m.to);
    if (m.piece === P) return (m.taken ? name(m.from)[0] : '') + to + (m.promo ? '=' + LETTER[m.promo] : '');
    const twins = legal.filter(o => o.piece === m.piece && o.to === m.to && o.from !== m.from);
    const [file, rank] = name(m.from);
    let which = '';
    if (twins.length) {
      if (twins.every(o => name(o.from)[0] !== file)) which = file;
      else if (twins.every(o => name(o.from)[1] !== rank)) which = rank;
      else which = file + rank;
    }
    return LETTER[m.piece] + which + to;
  }

  // No possible series of moves leads to mate: bare kings, one knight, or bishops on one colour only.
  tooFew() {
    const left = [];
    this.board.forEach((p, s) => { if (p && Math.abs(p) !== K) left.push([Math.abs(p), ((s & 7) + (s >> 3)) & 1]); });
    if (left.some(([p]) => p !== N && p !== B)) return false;
    return left.length < 2 || left.every(([p, colour]) => p === B && colour === left[0][1]);
  }

  // The moves that the page lets the model choose from. Only the moves that mate, if there are any. A side that is ahead
  // in material does not get the moves that stalemate or repeat the position a third time, unless it has no others.
  helped(legal = this.legal()) {
    const us = this.turn, ahead = this.board.reduce((t, p) => t + us * Math.sign(p) * WORTH[Math.abs(p)], 0) > 0;
    const mates = [], rest = [];
    for (const m of legal) {
      this.play(m);
      const how = this.end()?.how;
      this.undo();
      if (how === 'mate') mates.push(m);
      else if (!ahead || (how !== 'stalemate' && how !== 'repetition')) rest.push(m);
    }
    return mates.length ? mates : rest.length ? rest : legal;
  }

  // null while the game goes on, otherwise how it ended. `won` is the side that won or 0.
  end(legal = this.legal()) {
    if (!legal.length) return this.inCheck() ? { how: 'mate', won: -this.turn } : { how: 'stalemate', won: 0 };
    if (this.tooFew()) return { how: 'material', won: 0 };
    const now = this.keys[this.keys.length - 1];
    if (this.keys.filter(k => k === now).length >= 3) return { how: 'repetition', won: 0 };
    if (this.half >= 100) return { how: 'fifty', won: 0 };
    return null;
  }
}
