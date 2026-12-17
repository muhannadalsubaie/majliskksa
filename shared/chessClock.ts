// ساعة الشطرنج: كل لاعب له رصيد وقت (يختاره المالك: ٥ إلى ٦٠ دقيقة) يمشي بس وقت دوره ويوقف لما يلعب.
// اللي يخلص وقته يخسر، إلا لو خصمه ما يقدر يكسب أصلاً (ما معه إلا الملك) فتصير تعادل (القانون الدولي).
// تحل محل مؤقت الدور العادي في الشطرنج.
import type { TableData } from './table';
import type { ChessState } from './cards/chess';
import { seatNames } from './table';

/** الخيارات (دقايق)؛ ٠ = بدون ساعة */
export const CHESS_MINS = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60] as const;
export const validChessMins = (n: unknown): number | null =>
  typeof n === 'number' && (CHESS_MINS as readonly number[]).includes(n) ? n : null;

export interface ChessClock {
  mins: number;
  /** الباقي لكل لون [الأبيض، الأسود] بالملي ثانية، محسوب لحد since */
  left: [number, number];
  /** اللون اللي ساعته تمشي (null = واقفة) */
  side: 0 | 1 | null;
  since: number;
}

const chessOf = (t: TableData): ChessState | null => (t.cards?.game === 'chess' ? (t.cards.state as ChessState) : null);

/** ساعة جديدة لبداية المباراة */
export function newChessClock(mins: number, now = Date.now()): ChessClock | undefined {
  return mins > 0 ? { mins, left: [mins * 60000, mins * 60000], side: null, since: now } : undefined;
}

/** بعد كل تغيير: لو تغيّر الدور نخصم وقت اللي لعب ونشغّل ساعة اللي عليه الدور */
export function refreshChessClock(t: TableData, now = Date.now()): TableData {
  const c = t.chessClock;
  if (!c) return t;
  const s = chessOf(t);
  if (!s) { const { chessClock: _c, ...rest } = t; void _c; return rest as TableData; }
  const side = s.phase === 'playing' ? s.side : null;
  if (c.side === side) return t;
  const left: [number, number] = [c.left[0], c.left[1]];
  if (c.side !== null) left[c.side] = Math.max(0, left[c.side] - (now - c.since));
  return { ...t, chessClock: { ...c, left, side, since: now } };
}

/** متى تخلص ساعة اللي عليه الدور (للمنبه) */
export function chessDeadline(t: TableData): number | null {
  const c = t.chessClock;
  return c && c.side !== null ? c.since + c.left[c.side] : null;
}

/** الخصم ما يقدر يكسب بأي ترتيب نقلات: ما معه إلا الملك، أو ملك وحصان/فيل والثاني ما معه إلا الملك */
function cannotWin(b: ChessState['board'], side: 0 | 1): boolean {
  const mine = b.filter((p): p is string => !!p && (p[0] === 'w' ? 0 : 1) === side && p[1] !== 'K');
  if (!mine.length) return true;
  const theirs = b.filter((p) => !!p && (p[0] === 'w' ? 0 : 1) !== side && p[1] !== 'K');
  return mine.length === 1 && (mine[0][1] === 'B' || mine[0][1] === 'N') && !theirs.length;
}

/** خلص وقت اللي عليه الدور: تنتهي المباراة (null = ما خلص) */
export function chessFlag(t: TableData, now = Date.now()): { table: TableData; events: string[] } | null {
  const c = t.chessClock;
  const s = chessOf(t);
  if (!c || !s || c.side === null || s.phase !== 'playing' || now < c.since + c.left[c.side] - 50) return null;
  const loser = c.side;
  const other = (1 - loser) as 0 | 1;
  const names = seatNames(t);
  const draw = cannotWin(s.board, other);
  const result: ChessState['result'] = draw
    ? { winner: null, reason: `خلص وقت ${names[s.seats[loser]]}، وخصمه ما عنده قطع تكفي للكش مات، فتعادل` }
    : { winner: other, reason: `خلص وقت ${names[s.seats[loser]]}` };
  const state: ChessState = { ...s, phase: 'over', result };
  const left: [number, number] = [c.left[0], c.left[1]];
  left[loser] = 0;
  const table: TableData = { ...t, cards: { ...t.cards!, state }, chessClock: { ...c, left, side: null, since: now } };
  return { table, events: [draw ? `انتهت المباراة، ${result.reason}` : `انتهت المباراة، ${result.reason}، فاز ${names[s.seats[other]]}`] };
}

/** للعرض: الباقي لكل لون لحظة الإرسال، واللي ساعته تمشي (التطبيق يعد تنازلياً من وصول الحالة) */
export function chessClockView(t: TableData, now = Date.now()): { mins: number; left: [number, number]; side: 0 | 1 | null } | null {
  const c = t.chessClock;
  if (!c) return null;
  const left: [number, number] = [c.left[0], c.left[1]];
  if (c.side !== null) left[c.side] = Math.max(0, left[c.side] - (now - c.since));
  return { mins: c.mins, left, side: c.side };
}
