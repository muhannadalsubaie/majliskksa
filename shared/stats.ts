/**
 * إحصائيات اللاعب الشهرية والميداليات.
 * - الشهر ميلادي، يبدأ الساعة ١٢ بالليل بتوقيت السعودية (UTC+3).
 * - تنحسب بس مباريات الأونلاين اللي فيها أشخاص من الطرفين (ما تنحسب ضد بوتات بس).
 * - التعادل ما ينحسب فوز ولا خسارة، وما يقطع الفوز المتتالي.
 * - اللي يطلع وسط المباراة تنحسب عليه خسارة.
 * - الميدالية من أطول فوز متتالي في الشهر: برونزية ٣، فضية ٥، ذهبية ١٠، وتترقى على طول.
 */
import type { TableData } from './table';
import { kindOf, type GameKind } from './games';
import { qaidWindow } from './table';
import { matchWinner as dominoWinner, sideOf as dominoSide } from './domino/engine';
import { CARD_ENGINES } from './cards';

export interface GameStat { p: number; w: number; l: number; d: number; best: number; cur: number }
/** ميدالية في السجل: v = ١ برونزية، ٢ فضية، ٣ ذهبية، ٤ بطل الشهر (تاج) */
export interface MedalRec { m: string; k: string; v: number; n?: number }

export const MEDAL_STEPS = [3, 5, 10];
export const MEDAL_NAMES = ['', 'برونزية', 'فضية', 'ذهبية', 'بطل الشهر'];
const RIYADH_MS = 3 * 3600_000;

export const monthKey = (now: number) => new Date(now + RIYADH_MS).toISOString().slice(0, 7);
export const prevMonthKey = (now: number) => {
  const d = new Date(now + RIYADH_MS);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
};
/** اليوم من الشهر بتوقيت السعودية (لبنر بطل الشهر أول ٣ أيام) */
export const dayOfMonth = (now: number) => new Date(now + RIYADH_MS).getUTCDate();

export const medalOf = (best: number) => MEDAL_STEPS.filter((x) => best >= x).length;

export const emptyStat = (): GameStat => ({ p: 0, w: 0, l: 0, d: 0, best: 0, cur: 0 });

export function addResult(s: GameStat | undefined, r: 'w' | 'l' | 'd'): GameStat {
  const x = { ...(s ?? emptyStat()) };
  x.p += 1;
  if (r === 'w') { x.w += 1; x.cur += 1; x.best = Math.max(x.best, x.cur); }
  else if (r === 'l') { x.l += 1; x.cur = 0; }
  else x.d += 1;
  return x;
}

/** نتيجة المباراة لما تخلص: مقاعد الفائزين (فاضية = تعادل) */
export function matchResult(t: TableData): { winners: number[] } | null {
  const occupied = t.seats.map((m, i) => (m ? i : -1)).filter((i) => i >= 0);
  if (t.bowling) {
    if (!t.bowling.over || !t.bowling.totals.length) return null;
    const best = Math.max(...t.bowling.totals);
    const w = t.bowling.seats.filter((_, k) => t.bowling!.totals[k] === best);
    return { winners: w.length === t.bowling.seats.length ? [] : w };
  }
  if (t.cards) {
    if (!CARD_ENGINES[t.cards.game].over(t.cards.state)) return null;
    const win = t.cards.fx?.win;
    if (win) return { winners: win };
    // الشطرنج لما يخلص الوقت: النتيجة من حالة اللعبة
    const c = t.cards.state as { seats?: number[]; result?: { winner: number | null } | null };
    if (t.cards.game === 'chess' && c.result && c.seats) return { winners: c.result.winner === null ? [] : [c.seats[c.result.winner]] };
    return null;
  }
  if (t.domino) {
    const side = dominoWinner(t.domino);
    if (side === null) return null;
    return { winners: occupied.filter((_, k) => dominoSide(t.domino!.rules, k) === side) };
  }
  if (t.jackaroo) {
    const j = t.jackaroo as unknown as { phase: string; winnerTeam: number | null; winner?: number | null };
    if (j.phase !== 'over') return null;
    if (j.winnerTeam !== null && j.winnerTeam !== undefined) return { winners: [j.winnerTeam, j.winnerTeam + 2] };
    return j.winner !== null && j.winner !== undefined ? { winners: [j.winner] } : null;
  }
  if (t.ludo) {
    if (t.ludo.phase !== 'over' || t.ludo.winner === null) return null;
    return { winners: t.ludo.rules.teams ? [t.ludo.winner, t.ludo.winner + 2] : [t.ludo.winner] };
  }
  const g = t.game;
  if (!g || g.phase !== 'matchOver' || qaidWindow(g)) return null;
  const o = (g as unknown as { outcome?: { status: string; winner?: number } }).outcome;
  const team = o?.status === 'won' ? o.winner : g.scores[0] === g.scores[1] ? null : g.scores[0] > g.scores[1] ? 0 : 1;
  return team === null || team === undefined ? { winners: [] } : { winners: [team, team + 2] };
}

export interface StatEntry { uid: string; username: string; res: 'w' | 'l' | 'd' }

/** من ينحسب له وكيف: يلزم أشخاص من الطرفين (أو شخصين على الأقل في التعادل) */
export function statEntries(t: TableData, r: { winners: number[] }): StatEntry[] {
  const humans = t.seats.map((m, i) => ({ m, i })).filter((x) => x.m && !x.m.isBot);
  if (humans.length < 2) return [];
  if (!r.winners.length) return humans.map((x) => ({ uid: x.m!.uid, username: x.m!.username, res: 'd' as const }));
  const win = humans.filter((x) => r.winners.includes(x.i));
  const lose = humans.filter((x) => !r.winners.includes(x.i));
  if (!win.length || !lose.length) return [];
  return [
    ...win.map((x) => ({ uid: x.m!.uid, username: x.m!.username, res: 'w' as const })),
    ...lose.map((x) => ({ uid: x.m!.uid, username: x.m!.username, res: 'l' as const })),
  ];
}

const activeMatch = (t: TableData) => Boolean(t.game && t.game.phase !== 'matchOver')
  || Boolean(t.bowling && !t.bowling.over) || Boolean(t.cards && !CARD_ENGINES[t.cards.game].over(t.cards.state))
  || Boolean(t.domino && t.domino.phase !== 'matchOver') || t.jackaroo?.phase === 'playing' || Boolean(t.ludo && t.ludo.phase !== 'over');

/**
 * التغيّر بين حفظتين للطاولة: انتهت المباراة (نتيجة للكل)، أو طلع شخص وسط مباراة (خسارة عليه).
 * الطالع ينحسب عليه بس لو بقى في المباراة شخص ثاني.
 */
export function statChanges(before: TableData | undefined, after: TableData): { kind: GameKind; entries: StatEntry[] } | null {
  if (!before) return null;
  const kind = kindOf(after);
  const r0 = matchResult(before);
  const r1 = matchResult(after);
  if (!r0 && r1) return { kind, entries: statEntries(after, r1) };
  if (activeMatch(before) && (activeMatch(after) || r1) && (before.matchNo ?? 0) === (after.matchNo ?? 0)) {
    const still = new Set(after.seats.filter((m) => m && !m.isBot).map((m) => m!.uid));
    const left = before.seats.filter((m) => m && !m.isBot && !still.has(m.uid));
    if (left.length && still.size >= 1) return { kind, entries: left.map((m) => ({ uid: m!.uid, username: m!.username, res: 'l' as const })) };
  }
  return null;
}
