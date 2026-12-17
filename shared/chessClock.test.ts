import { describe, expect, it } from 'vitest';
import { seededRng } from './baloot/testing';
import { addBot, changeGame, newTable, startAny, viewFor, type TableData } from './table';
import type { ChessState } from './cards/chess';
import { chessClockView, chessDeadline, chessFlag, newChessClock, refreshChessClock } from './chessClock';
import { refreshClock } from './turnClock';

const owner = { uid: 'u1', username: 'مهند' };
function started(mins: number, now: number): TableData {
  const rng = seededRng(3);
  let t: TableData = changeGame(newTable('t1', owner, false, 0), 'chess', 'classic');
  t = addBot(t, 1, rng);
  t = { ...startAny({ ...t, turnLimit: 30 }, rng).table, chessClock: newChessClock(mins, now) };
  return refreshChessClock(refreshClock(t, now), now);
}
const st = (t: TableData) => t.cards!.state as ChessState;
const withSide = (t: TableData, side: 0 | 1): TableData => ({ ...t, cards: { ...t.cards!, state: { ...st(t), side } } });

describe('ساعة الشطرنج', () => {
  it('تمشي بس وقت دور صاحبها، وتكمل من وين وقفت', () => {
    let t = started(10, 0);
    expect(t.clock).toBeUndefined(); // ما فيه مؤقت دور في الشطرنج
    expect(t.chessClock).toMatchObject({ side: 0, left: [600000, 600000] });
    t = refreshChessClock(withSide(t, 1), 48000); // الأبيض لعب بعد ٤٨ ثانية
    expect(t.chessClock).toMatchObject({ side: 1, left: [552000, 600000], since: 48000 });
    t = refreshChessClock(withSide(t, 0), 78000); // الأسود لعب بعد ٣٠ ثانية
    expect(t.chessClock).toMatchObject({ side: 0, left: [552000, 570000] });
    expect(chessDeadline(t)).toBe(78000 + 552000);
    expect(viewFor(t, owner.uid).chessClock).not.toBeNull();
    expect(chessClockView(t, 100000)).toMatchObject({ side: 0, left: [530000, 570000] });
  });

  it('خلص الوقت: خسارة، وتعادل لو الخصم ما معه إلا الملك', () => {
    const t = started(5, 0);
    expect(chessFlag(t, 299000)).toBeNull();
    const r = chessFlag(t, 300000)!;
    expect(st(r.table).result?.winner).toBe(1);
    expect(r.table.chessClock?.side).toBeNull();
    const bare = st(t).board.map((p) => (p && p[0] === 'b' && p[1] !== 'K' ? null : p));
    const d = chessFlag({ ...t, cards: { ...t.cards!, state: { ...st(t), board: bare } } }, 300000)!;
    expect(st(d.table).result?.winner).toBeNull();
  });

  it('بدون ساعة: ما فيه شي', () => {
    expect(started(0, 0).chessClock).toBeUndefined();
  });
});
