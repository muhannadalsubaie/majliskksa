import { describe, expect, it } from 'vitest';
import { NEW_KINDS, applyOther, gameTitle, minGen, otherAutoDelay, startOther } from './games';
import { optControls, setOpt } from './gameopts';
import { type TableData, addBot, allowedPlayers, canStart, changeGame, holding, newTable, viewFor } from './table';
import type { PoolState } from './cards/pool';
import { humanTurn } from './turnClock';

const rng = () => 0.42;
const table = (): TableData => changeGame(newTable('t1', { uid: 'u1', username: 'سعد' } as Parameters<typeof newTable>[1], 'public'), 'pool', 'classic');

describe('طاولة البلياردو', () => {
  it('مفتوحة في الخادم العام للنسخة 2.0.10 وما بعدها بس (الجيل ٣)', () => {
    expect(NEW_KINDS.filter((k) => 3 >= minGen(k))).toContain('pool');
    expect(NEW_KINDS.filter((k) => 2 >= minGen(k))).toEqual(['chess', 'lono', 'n99', 'farkle', 'scopa']);
    expect(NEW_KINDS.filter((k) => 0 >= minGen(k))).toEqual([]);
    expect(minGen('baloot')).toBe(0);
  });
  it('مباراة: مقعدين، والضربة توقف الدور لين توقف الكور', () => {
    let t = table();
    expect(t.seats).toHaveLength(2);
    expect(allowedPlayers(t)).toEqual([2]);
    t = addBot(t, 1, rng);
    expect(canStart(t)).toBe(true);
    t = startOther(t, () => 0.1).table;
    const st = t.cards!.state as PoolState;
    const seat = st.seats[st.turn];
    const now = Date.now();
    const r = applyOther(t, { cards: true, seat, action: { op: 'button', id: 's:270000:95:0:0:-' } }, rng, now).table;
    const dur = (r.cards!.state as PoolState).last!.dur;
    expect(r.hold!.until).toBe(now + Math.round(dur * 1000) + 900);
    expect(holding(r, now + 500)).toBe(true);
    expect(() => applyOther(r, { cards: true, seat, action: { op: 'button', id: 's:0:5:0:0:-' } }, rng, now + 500)).toThrow('الكور لسه تتحرك');
    expect(viewFor(r, 'u1').cards!.ui.pool!.last!.path.length).toBeGreaterThan(5);
  });
  it('الروبوت يضرب بعد وقوف الكور بـ2.5 إلى 3 ثواني', () => {
    let t = addBot(table(), 1, rng);
    t = startOther(t, () => 0.1).table;
    const st = t.cards!.state as PoolState;
    const now = Date.now();
    // كسرة ضعيفة: الدور ينتقل للثاني
    const r = applyOther({ ...t, seats: t.seats.map((m, i) => ({ ...m!, isBot: i !== st.seats[st.turn] })) }, { cards: true, seat: st.seats[st.turn], action: { op: 'button', id: 's:270000:8:0:0:-' } }, rng, now).table;
    const dur = Math.round((r.cards!.state as PoolState).last!.dur * 1000);
    for (const x of [0, 0.5, 0.99]) {
      const d = otherAutoDelay(r, () => x, now)! - dur;
      expect(d).toBeGreaterThanOrEqual(2500); expect(d).toBeLessThanOrEqual(3000);
    }
  });
  it('تدريب لحالي: لاعب واحد بدون وقت ولا روبوت', () => {
    let t = table();
    expect(optControls(t)[0].choices).toEqual(['مباراة عادية', 'تدريب لحالي']);
    t = setOpt(t, 'mode', 1);
    expect(gameTitle('pool', t.variant)).toBe('بلياردو تدريب');
    expect(canStart(t)).toBe(true);
    t = startOther({ ...t, turnLimit: 10 }, rng).table;
    expect(humanTurn(t)).toBeNull();
    expect(otherAutoDelay(t, rng)).toBeNull();
  });
});
