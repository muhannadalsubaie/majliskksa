// الشطرنج: لاعبين (الأول أبيض والثاني أسود)، بكل القوانين: التبييت، الأخذ بالتجاوز، الترقية،
// الكش والكش مات، والتعادل (الجمود، الاتفاق، نقص القطع، ٥٠ نقلة، تكرار الوضع ٣ مرات). والاستسلام.
// الحركة من التطبيق زر «m:e2e4» (والترقية «m:e7e8q»)، والمربعات تنقرأ بحروف عربية (أ ب ج د هـ و ز ح).
// الروبوت ٣ مستويات: سهل (عشوائي مع ميل للأخذ)، متوسط (يحسب نقلتين)، صعب (يحسب ٣ نقلات مع الأخذ بعدها).
import type { Rng } from './deck';
import { type ApplyResult, type CardAction, type CardEngine, type CardsUi, type ChessUi, fail } from './types';

/** القطعة: لونها (w/b) ونوعها (K Q R B N P) */
export type Piece = string;
export interface ChessMove { from: number; to: number; promo?: string; castle?: 'K' | 'Q'; ep?: boolean }

export interface ChessState {
  /** [الأبيض، الأسود]: رقم مقعد كل واحد */
  seats: number[];
  /** ٦٤ مربع: index = الصف×8 + العمود، الصف ٠ = الصف 1 (جهة الأبيض) */
  board: (Piece | null)[];
  /** 0 = دور الأبيض، 1 = الأسود */
  side: 0 | 1;
  castle: { wK: boolean; wQ: boolean; bK: boolean; bQ: boolean };
  /** مربع الأخذ بالتجاوز (المربع اللي يقدر الجندي ينتقل له) */
  ep: number | null;
  /** نقلات بدون أخذ ولا حركة جندي (قانون ٥٠ نقلة = 100 نصف نقلة) */
  half: number;
  moveNo: number;
  /** الأوضاع اللي مرت (تكرار ٣ مرات = تعادل) */
  seen: Record<string, number>;
  last: { from: number; to: number; text: string } | null;
  /** سجل النقلات (نص عربي) */
  log: string[];
  phase: 'playing' | 'over';
  /** winner: 0 أبيض، 1 أسود، null تعادل */
  result: { winner: 0 | 1 | null; reason: string } | null;
  /** مستوى الروبوت 1-3 */
  level: number;
  /** عرض تعادل قائم: لون اللي عرضه (ينلغي لو الخصم رفض أو لعب) */
  offer?: 0 | 1 | null;
  /** رقم النقلة لآخر عرض من كل لون: عرض واحد بس كل نقلة (ما يصير إزعاج) */
  offered?: [number, number];
}
// قارئ الشاشة يقرأ الحرف لحاله غلط، فنكتب اسمه: «باء 1» بدل «ب 1»
const FILE_NAMES = ['ألف', 'باء', 'جيم', 'دال', 'هاء', 'واو', 'زاي', 'حاء'];
export const sqName = (i: number) => `${FILE_NAMES[i % 8]} ${Math.floor(i / 8) + 1}`;
const UCI_FILES = 'abcdefgh';
const uciSq = (i: number) => `${UCI_FILES[i % 8]}${Math.floor(i / 8) + 1}`;
const parseSq = (s: string) => { const f = UCI_FILES.indexOf(s[0]); const r = Number(s[1]) - 1; return f < 0 || !(r >= 0 && r < 8) ? -1 : r * 8 + f; };
export const PIECE_NAMES: Record<string, string> = { K: 'ملك', Q: 'وزير', R: 'قلعة', B: 'فيل', N: 'حصان', P: 'جندي' };
export const COLOR_NAMES = ['الأبيض', 'الأسود'];
const colorOf = (p: Piece) => (p[0] === 'w' ? 0 : 1);
const typeOf = (p: Piece) => p[1];

export function newChess(seats: number[], level = 2): ChessState {
  const board: (Piece | null)[] = Array(64).fill(null);
  const back = ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R'];
  for (let f = 0; f < 8; f++) {
    board[f] = `w${back[f]}`; board[8 + f] = 'wP';
    board[48 + f] = 'bP'; board[56 + f] = `b${back[f]}`;
  }
  const s: ChessState = {
    seats, board, side: 0, castle: { wK: true, wQ: true, bK: true, bQ: true }, ep: null, half: 0, moveNo: 1,
    seen: {}, last: null, log: [], phase: 'playing', result: null, level: Math.min(3, Math.max(1, Math.round(level))),
  };
  s.seen[posKey(s)] = 1;
  return s;
}

// ───── توليد الحركات ─────
const KN = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const KG = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** هل المربع مهدد من اللون by */
function attacked(b: (Piece | null)[], sq: number, by: 0 | 1): boolean {
  const f = sq % 8, r = Math.floor(sq / 8);
  const c = by === 0 ? 'w' : 'b';
  const at = (ff: number, rr: number) => (ff >= 0 && ff < 8 && rr >= 0 && rr < 8 ? b[rr * 8 + ff] : undefined);
  // جندي
  const pr = by === 0 ? r - 1 : r + 1;
  if (at(f - 1, pr) === `${c}P` || at(f + 1, pr) === `${c}P`) return true;
  for (const [df, dr] of KN) if (at(f + df, r + dr) === `${c}N`) return true;
  for (const [df, dr] of KG) if (at(f + df, r + dr) === `${c}K`) return true;
  for (const [dirs, types] of [[DIAG, 'BQ'], [ORTH, 'RQ']] as const) {
    for (const [df, dr] of dirs) {
      let ff = f + df, rr = r + dr;
      while (ff >= 0 && ff < 8 && rr >= 0 && rr < 8) {
        const p = b[rr * 8 + ff];
        if (p) { if (p[0] === c && types.includes(p[1])) return true; break; }
        ff += df; rr += dr;
      }
    }
  }
  return false;
}
const kingSq = (b: (Piece | null)[], side: 0 | 1) => b.indexOf(side === 0 ? 'wK' : 'bK');
export const inCheck = (s: ChessState, side: 0 | 1 = s.side) => attacked(s.board, kingSq(s.board, side), (1 - side) as 0 | 1);

function pseudo(s: ChessState): ChessMove[] {
  const out: ChessMove[] = [];
  const b = s.board, me = s.side, c = me === 0 ? 'w' : 'b';
  for (let sq = 0; sq < 64; sq++) {
    const p = b[sq];
    if (!p || p[0] !== c) continue;
    const f = sq % 8, r = Math.floor(sq / 8), t = p[1];
    const push = (to: number) => {
      if (t === 'P' && (Math.floor(to / 8) === 7 || Math.floor(to / 8) === 0)) for (const pr of ['Q', 'R', 'B', 'N']) out.push({ from: sq, to, promo: pr });
      else out.push({ from: sq, to });
    };
    if (t === 'P') {
      const dir = me === 0 ? 1 : -1, start = me === 0 ? 1 : 6;
      const one = sq + dir * 8;
      if (one >= 0 && one < 64 && !b[one]) {
        push(one);
        const two = sq + dir * 16;
        if (r === start && !b[two]) out.push({ from: sq, to: two });
      }
      for (const df of [-1, 1]) {
        const ff = f + df, rr = r + dir;
        if (ff < 0 || ff > 7 || rr < 0 || rr > 7) continue;
        const to = rr * 8 + ff;
        if (b[to] && b[to]![0] !== c) push(to);
        else if (to === s.ep) out.push({ from: sq, to, ep: true });
      }
      continue;
    }
    const jumps = t === 'N' ? KN : t === 'K' ? KG : null;
    if (jumps) {
      for (const [df, dr] of jumps) {
        const ff = f + df, rr = r + dr;
        if (ff < 0 || ff > 7 || rr < 0 || rr > 7) continue;
        const to = rr * 8 + ff;
        if (!b[to] || b[to]![0] !== c) out.push({ from: sq, to });
      }
    } else {
      const dirs = t === 'B' ? DIAG : t === 'R' ? ORTH : [...DIAG, ...ORTH];
      for (const [df, dr] of dirs) {
        let ff = f + df, rr = r + dr;
        while (ff >= 0 && ff < 8 && rr >= 0 && rr < 8) {
          const to = rr * 8 + ff;
          if (b[to]) { if (b[to]![0] !== c) out.push({ from: sq, to }); break; }
          out.push({ from: sq, to });
          ff += df; rr += dr;
        }
      }
    }
    // التبييت: الملك والقلعة ما تحركوا، والمربعات بينهم فاضية، والملك مو مكشوف ولا يمر على مربع مهدد
    if (t === 'K') {
      const home = me === 0 ? 4 : 60;
      const opp = (1 - me) as 0 | 1;
      if (sq === home && !attacked(b, home, opp)) {
        const k = me === 0 ? s.castle.wK : s.castle.bK, q = me === 0 ? s.castle.wQ : s.castle.bQ;
        if (k && !b[home + 1] && !b[home + 2] && b[home + 3] === `${c}R` && !attacked(b, home + 1, opp) && !attacked(b, home + 2, opp)) out.push({ from: home, to: home + 2, castle: 'K' });
        if (q && !b[home - 1] && !b[home - 2] && !b[home - 3] && b[home - 4] === `${c}R` && !attacked(b, home - 1, opp) && !attacked(b, home - 2, opp)) out.push({ from: home, to: home - 2, castle: 'Q' });
      }
    }
  }
  return out;
}

/** ينفذ الحركة على اللوحة (بدون تحقق) */
function play(s: ChessState, m: ChessMove): ChessState {
  const b = s.board.slice();
  const p = b[m.from]!;
  const c = p[0], t = p[1];
  const captured = m.ep ? b[m.to + (s.side === 0 ? -8 : 8)] : b[m.to];
  b[m.to] = m.promo ? `${c}${m.promo}` : p;
  b[m.from] = null;
  if (m.ep) b[m.to + (s.side === 0 ? -8 : 8)] = null;
  if (m.castle === 'K') { b[m.to - 1] = b[m.to + 1]; b[m.to + 1] = null; }
  if (m.castle === 'Q') { b[m.to + 1] = b[m.to - 2]; b[m.to - 2] = null; }
  const castle = { ...s.castle };
  if (t === 'K') { if (c === 'w') { castle.wK = false; castle.wQ = false; } else { castle.bK = false; castle.bQ = false; } }
  for (const sq of [m.from, m.to]) {
    if (sq === 0) castle.wQ = false; if (sq === 7) castle.wK = false;
    if (sq === 56) castle.bQ = false; if (sq === 63) castle.bK = false;
  }
  const ep = t === 'P' && Math.abs(m.to - m.from) === 16 ? (m.from + m.to) / 2 : null;
  return {
    ...s, board: b, castle, ep, side: (1 - s.side) as 0 | 1,
    half: t === 'P' || captured ? 0 : s.half + 1, moveNo: s.side === 1 ? s.moveNo + 1 : s.moveNo,
  };
}

export function legalMoves(s: ChessState): ChessMove[] {
  if (s.phase !== 'playing') return [];
  return pseudo(s).filter((m) => !inCheck(play(s, m), s.side));
}

/** الأخذ بالتجاوز يفرق في تكرار الوضع بس لو فيه جندي يقدر يسويه فعلاً (القانون الدولي) */
const epKey = (s: ChessState) => (s.ep !== null && legalMoves(s).some((m) => m.ep) ? s.ep : '-');
const posKey = (s: ChessState) => `${s.board.map((p) => p ?? '.').join('')}|${s.side}|${s.castle.wK ? 'K' : ''}${s.castle.wQ ? 'Q' : ''}${s.castle.bK ? 'k' : ''}${s.castle.bQ ? 'q' : ''}|${epKey(s)}`;

/** قطع ما تكفي لكش مات: ملك ضد ملك، أو مع فيل أو حصان وحيد، أو ما باقي إلا فيلة كلها على مربعات بنفس اللون */
function insufficient(b: (Piece | null)[]): boolean {
  const rest = b.filter((p): p is Piece => !!p && p[1] !== 'K');
  if (!rest.length) return true;
  if (rest.every((p) => p[1] === 'B')) {
    const shades = new Set(b.flatMap((p, i) => (p?.[1] === 'B' ? [(Math.floor(i / 8) + (i % 8)) % 2] : [])));
    if (shades.size === 1) return true;
  }
  return rest.length === 1 && (rest[0][1] === 'B' || rest[0][1] === 'N');
}

export const moveId = (m: ChessMove) => `m:${uciSq(m.from)}${uciSq(m.to)}${m.promo ? m.promo.toLowerCase() : ''}`;

/** وصف النقلة بالعربي: «حصان من ز1 إلى و3، ياخذ فيل، كش» */
function describe(before: ChessState, m: ChessMove, after: ChessState): string {
  const p = before.board[m.from]!;
  if (m.castle) return m.castle === 'K' ? 'تبييت قصير' : 'تبييت طويل';
  const cap = m.ep ? 'P' : before.board[m.to]?.[1];
  let t = `${PIECE_NAMES[p[1]]} من ${sqName(m.from)} إلى ${sqName(m.to)}`;
  if (cap) t += `، ياخذ ${PIECE_NAMES[cap]}${m.ep ? ' بالتجاوز' : ''}`;
  if (m.promo) t += `، يترقى ${PIECE_NAMES[m.promo]}`;
  if (inCheck(after)) t += legalMoves(after).length ? '، كش' : '، كش مات';
  return t;
}

function doMove(s: ChessState, m: ChessMove, names: string[]): ApplyResult<ChessState> {
  let after = play(s, m);
  const key = posKey(after);
  const seen = { ...s.seen, [key]: (s.seen[key] ?? 0) + 1 };
  const text = describe(s, m, after);
  after = { ...after, seen, last: { from: m.from, to: m.to, text }, log: [...s.log, `${COLOR_NAMES[s.side]}: ${text}`].slice(-300) };
  const who = names[s.seats[s.side]];
  // للكل (وقارئ الشاشة يقرأها): «فيصل حرّك حصان من ز1 إلى و3»، والتبييت «فيصل سوّى تبييت قصير»
  const events = [`${who} ${m.castle ? 'سوّى' : 'حرّك'} ${text}`];
  // لعب والخصم عارض عليه التعادل: كأنه رفضه
  if (s.offer === 1 - s.side) { after = { ...after, offer: null }; events.push(`${who} ما قبل التعادل`); }
  const moves = legalMoves(after);
  let result: ChessState['result'] = null;
  if (!moves.length) result = inCheck(after) ? { winner: s.side, reason: 'كش مات' } : { winner: null, reason: 'تعادل بالجمود (ما عنده نقلة وهو مو مكشوف)' };
  else if (insufficient(after.board)) result = { winner: null, reason: 'تعادل: القطع ما تكفي للكش مات' };
  else if (after.half >= 100) result = { winner: null, reason: 'تعادل: ٥٠ نقلة بدون أخذ ولا حركة جندي' };
  else if (seen[key] >= 3) result = { winner: null, reason: 'تعادل: تكرر نفس الوضع ٣ مرات' };
  if (result) {
    after = { ...after, phase: 'over', result };
    events.push(result.winner === null ? `انتهت المباراة، ${result.reason}` : `انتهت المباراة، ${result.reason}، فاز ${names[s.seats[result.winner]]}`);
  }
  return { state: after, events };
}

// ───── الروبوت ─────
const VALUE: Record<string, number> = { P: 100, N: 320, B: 330, R: 500, Q: 900, K: 0 };
// جداول المواقع (من جهة الأبيض، الصف 1 أولاً): تشجع السيطرة على الوسط وتطوير القطع
const PST: Record<string, number[]> = {
  P: [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, -20, -20, 10, 10, 5, 5, -5, -10, 0, 0, -10, -5, 5, 0, 0, 0, 20, 20, 0, 0, 0, 5, 5, 10, 25, 25, 10, 5, 5, 10, 10, 20, 30, 30, 20, 10, 10, 50, 50, 50, 50, 50, 50, 50, 50, 0, 0, 0, 0, 0, 0, 0, 0],
  N: [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 5, 5, 0, -20, -40, -30, 5, 10, 15, 15, 10, 5, -30, -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30, -30, 0, 10, 15, 15, 10, 0, -30, -40, -20, 0, 0, 0, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
  B: [-20, -10, -10, -10, -10, -10, -10, -20, -10, 5, 0, 0, 0, 0, 5, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 0, 10, 10, 10, 10, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 0, 0, 0, 0, 0, 0, -10, -20, -10, -10, -10, -10, -10, -10, -20],
  R: [0, 0, 0, 5, 5, 0, 0, 0, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 5, 10, 10, 10, 10, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
  Q: [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 5, 0, 0, 0, 0, -10, -10, 5, 5, 5, 5, 5, 0, -10, 0, 0, 5, 5, 5, 5, 0, -5, -5, 0, 5, 5, 5, 5, 0, -5, -10, 0, 5, 5, 5, 5, 0, -10, -10, 0, 0, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
  K: [20, 30, 10, 0, 0, 10, 30, 20, 20, 20, 0, 0, 0, 0, 20, 20, -10, -20, -20, -20, -20, -20, -20, -10, -20, -30, -30, -40, -40, -30, -30, -20, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30],
};
/** تقييم الوضع من جهة اللي عليه الدور */
function evaluate(s: ChessState): number {
  let v = 0;
  for (let sq = 0; sq < 64; sq++) {
    const p = s.board[sq];
    if (!p) continue;
    const w = colorOf(p) === 0;
    const idx = w ? sq : (7 - Math.floor(sq / 8)) * 8 + (sq % 8);
    const val = VALUE[typeOf(p)] + PST[typeOf(p)][idx];
    v += w ? val : -val;
  }
  return s.side === 0 ? v : -v;
}
const capValue = (s: ChessState, m: ChessMove) => (m.ep ? 100 : s.board[m.to] ? VALUE[s.board[m.to]![1]] : 0) + (m.promo ? 800 : 0);
const ordered = (s: ChessState, ms: ChessMove[]) => ms.map((m) => [m, capValue(s, m) * 10 - VALUE[s.board[m.from]![1]] / 100] as const).sort((a, b) => b[1] - a[1]).map((x) => x[0]);

/** بعد العمق: يكمل الأخذ بس (عشان ما يوقف وسط تبادل) */
function quiesce(s: ChessState, alpha: number, beta: number, depth: number): number {
  const stand = evaluate(s);
  if (stand >= beta || depth <= 0) return stand;
  if (stand > alpha) alpha = stand;
  for (const m of ordered(s, legalMoves(s).filter((x) => capValue(s, x) > 0))) {
    const v = -quiesce(play(s, m), -beta, -alpha, depth - 1);
    if (v >= beta) return v;
    if (v > alpha) alpha = v;
  }
  return alpha;
}
function search(s: ChessState, depth: number, alpha: number, beta: number, qd: number): number {
  const ms = legalMoves(s);
  if (!ms.length) return inCheck(s) ? -100000 - depth : 0;
  if (depth === 0) return qd > 0 ? quiesce(s, alpha, beta, qd) : evaluate(s);
  for (const m of ordered(s, ms)) {
    const v = -search(play(s, m), depth - 1, -beta, -alpha, qd);
    if (v >= beta) return v;
    if (v > alpha) alpha = v;
  }
  return alpha;
}
export function botMove(s: ChessState, rng: Rng = Math.random): ChessMove | null {
  const ms = legalMoves(s);
  if (!ms.length) return null;
  if (s.level <= 1) {
    // سهل: عشوائي، ومرات ياخذ لو فيه أخذ
    const caps = ms.filter((m) => capValue(s, m) > 0);
    const pool = caps.length && rng() < 0.5 ? caps : ms;
    return pool[Math.floor(rng() * pool.length)];
  }
  const depth = s.level === 2 ? 2 : 3;
  const qd = s.level === 2 ? 2 : 4;
  let best: ChessMove[] = [], bestV = -Infinity;
  for (const m of ordered(s, ms)) {
    const v = -search(play(s, m), depth - 1, -Infinity, Infinity, qd);
    if (v > bestV + 1) { bestV = v; best = [m]; } else if (Math.abs(v - bestV) <= 1) best.push(m);
  }
  return best[Math.floor(rng() * best.length)];
}

/** الروبوت يقبل التعادل لو وضعه أضعف بشكل واضح، أو المباراة طالت والقطع متعادلة */
function botTakesDraw(s: ChessState, color: 0 | 1): boolean {
  const v = evaluate({ ...s, side: color });
  return v <= -200 || (s.moveNo >= 40 && Math.abs(v) < 60);
}
/** يقدر يعرض التعادل الحين: ما فيه عرض قائم، وما عرض في نفس النقلة */
const canOffer = (s: ChessState, color: 0 | 1) => (s.offer ?? null) === null && (s.offered?.[color] ?? 0) < s.moveNo;

// ───── الواجهة ─────
function ui(s: ChessState, mySeat: number | null, names: string[]): CardsUi {
  const color = mySeat === null ? null : s.seats.indexOf(mySeat) as 0 | 1 | -1;
  const mine = color === 0 || color === 1 ? color : null;
  const myTurn = s.phase === 'playing' && mine === s.side;
  const moves = myTurn ? legalMoves(s).map((m) => ({ from: m.from, to: m.to, ...(m.promo ? { promo: m.promo } : {}), id: moveId(m) })) : [];
  const turnName = names[s.seats[s.side]];
  const status = s.phase === 'over'
    ? (s.result!.winner === null ? s.result!.reason : `${s.result!.reason}، فاز ${names[s.seats[s.result!.winner]]}`)
    : `${myTurn ? 'دورك' : `دور ${turnName}`} (${COLOR_NAMES[s.side]})${inCheck(s) ? '، كش' : ''}`;
  // القطع المأخوذة: الناقص من كل لون عن البداية
  const start: Record<string, number> = { P: 8, N: 2, B: 2, R: 2, Q: 1 };
  const taken: [string[], string[]] = [[], []];
  for (const c of [0, 1] as const) {
    const have: Record<string, number> = {};
    for (const p of s.board) if (p && colorOf(p) === c) have[p[1]] = (have[p[1]] ?? 0) + 1;
    for (const t of ['Q', 'R', 'B', 'N', 'P']) for (let k = have[t] ?? 0; k < start[t]; k++) taken[c].push(t);
  }
  const pieceList = (c: 0 | 1) => {
    const out: string[] = [];
    for (const t of ['K', 'Q', 'R', 'B', 'N', 'P']) {
      const sqs = s.board.map((p, i) => (p === `${c === 0 ? 'w' : 'b'}${t}` ? sqName(i) : null)).filter(Boolean);
      if (sqs.length) out.push(`${PIECE_NAMES[t]} ${sqs.join(' و')}`);
    }
    return out.join('، ');
  };
  const chess: ChessUi = { board: s.board, color: mine, moves, last: s.last ? { from: s.last.from, to: s.last.to } : null, check: s.phase === 'playing' && inCheck(s) ? kingSq(s.board, s.side) : null, side: s.side, taken };
  return {
    game: 'chess',
    myTurn,
    prompt: myTurn ? `دورك${inCheck(s) ? '، ملكك مكشوف' : ''}` : '',
    status,
    scores: s.seats.map((x, i) => ({ name: `${names[x]} (${COLOR_NAMES[i]})`, value: taken[1 - i].reduce((a, t) => a + ({ P: 1, N: 3, B: 3, R: 5, Q: 9 } as Record<string, number>)[t], 0) })),
    seats: s.seats.map((x, i) => ({ seat: x, name: names[x], count: s.board.filter((p) => p && colorOf(p) === i).length, note: COLOR_NAMES[i], turn: s.phase === 'playing' && s.side === i })),
    center: [], piles: [], hand: [], select: false,
    buttons: s.phase === 'playing' && mine !== null ? [
      { id: 'resign', label: 'استسلام' },
      ...((s.offer ?? null) === 1 - mine ? [{ id: 'drawYes', label: 'قبول التعادل', primary: true }, { id: 'drawNo', label: 'رفض' }] : []),
      ...(canOffer(s, mine) ? [{ id: 'draw', label: 'عرض التعادل' }] : []),
    ] : [],
    reads: {
      // فوق: الدور. تحت: آخر نقلة. من اليمين لليسار: قطع الخصم. من اليسار لليمين: قطعك
      up: status,
      down: s.last ? `آخر نقلة: ${s.last.text}` : 'ما فيه نقلات بعد',
      left: mine === null ? `قطع ${COLOR_NAMES[1]}: ${pieceList(1)}` : `قطع الخصم (${COLOR_NAMES[1 - mine]}): ${pieceList((1 - mine) as 0 | 1)}`,
      right: mine === null ? `قطع ${COLOR_NAMES[0]}: ${pieceList(0)}` : `قطعك (${COLOR_NAMES[mine]}): ${pieceList(mine)}`,
    },
    chess,
  };
}

function parseMove(s: ChessState, id: string): ChessMove {
  const m = /^m:([a-h][1-8])([a-h][1-8])([qrbn])?$/.exec(id);
  if (!m) return fail('حركة غير معروفة');
  const from = parseSq(m[1]), to = parseSq(m[2]), promo = m[3]?.toUpperCase();
  const found = legalMoves(s).find((x) => x.from === from && x.to === to && (x.promo ?? undefined) === (promo ?? (x.promo ? 'Q' : undefined)));
  if (!found) return fail('النقلة غير مسموحة');
  return found!;
}

export const chessEngine: CardEngine<ChessState> = {
  kind: 'chess',
  counts: [2],
  newGame(_rng, seats, names, opts) {
    const s = newChess(seats, Number(opts?.level ?? 2));
    return { state: s, events: [`بدأ الشطرنج: ${names[seats[0]]} بالأبيض، و${names[seats[1]]} بالأسود. يبدأ الأبيض`] };
  },
  apply(s, seat, a: CardAction, _rng, names) {
    if (s.phase !== 'playing') fail('المباراة انتهت');
    const color = s.seats.indexOf(seat);
    if (color < 0) fail('مو لاعب');
    if (a.op === 'button' && a.id === 'resign') {
      const winner = (1 - color) as 0 | 1;
      const after: ChessState = { ...s, phase: 'over', result: { winner, reason: `${names[seat]} استسلم` } };
      return { state: after, events: [`${names[seat]} استسلم، فاز ${names[s.seats[winner]]}`] };
    }
    // التعادل بالاتفاق: يعرضه أي لاعب في أي وقت، والخصم يقبل أو يرفض (ولو لعب نقلته فكأنه رفض)
    if (a.op === 'button' && a.id === 'draw') {
      if (!canOffer(s, color as 0 | 1)) fail('عرضت التعادل في هذه النقلة');
      const offered: [number, number] = [s.offered?.[0] ?? 0, s.offered?.[1] ?? 0];
      offered[color] = s.moveNo;
      return { state: { ...s, offer: color as 0 | 1, offered }, events: [`${names[seat]} عرض التعادل على ${names[s.seats[1 - color]]}`] };
    }
    if (a.op === 'button' && (a.id === 'drawYes' || a.id === 'drawNo')) {
      if ((s.offer ?? null) !== 1 - color) fail('ما فيه عرض تعادل');
      if (a.id === 'drawNo') return { state: { ...s, offer: null }, events: [`${names[seat]} رفض التعادل`] };
      const reason = 'تعادل باتفاق اللاعبين';
      return { state: { ...s, offer: null, phase: 'over', result: { winner: null, reason } }, events: [`${names[seat]} قبل التعادل`, `انتهت المباراة، ${reason}`] };
    }
    if (color !== s.side) fail('ليس دورك');
    if (a.op !== 'button') fail('حركة غير معروفة');
    return doMove(s, parseMove(s, (a as { id: string }).id), names);
  },
  bot(s, seat, rng) {
    if (s.phase !== 'playing' || s.seats[s.side] !== seat) return null;
    if ((s.offer ?? null) === 1 - s.side) return { op: 'button', id: botTakesDraw(s, s.side) ? 'drawYes' : 'drawNo' };
    const m = botMove(s, rng);
    return m ? { op: 'button', id: moveId(m) } : null;
  },
  turn: (s) => (s.phase === 'playing' ? s.seats[s.side] : null),
  autoDelay: () => null,
  auto: (s) => ({ state: s, events: [] }),
  over: (s) => s.phase === 'over',
  ui,
  summary: (s, names) => (s.phase === 'over'
    ? (s.result!.winner === null ? 'تعادل' : `فاز ${names[s.seats[s.result!.winner]]}`)
    : `النقلة ${s.moveNo}، دور ${COLOR_NAMES[s.side]}`),
};
