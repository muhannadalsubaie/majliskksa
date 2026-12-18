import { describe, it, expect } from 'vitest';
import { lonoDeadline, lonoTick, refreshLonoTimer } from './lonoTimer';
import type { TableData } from './table';
import type { LonoState } from './cards/lono';

const tab = (st: Partial<LonoState>): TableData => ({ cards: { game: 'lono', state: { pend: null, risk: null, ...st } } } as unknown as TableData);
const st = (t: TableData) => t.cards!.state as LonoState;

describe('مؤقت لونو', () => {
  it('ثانية سماح ثم ٣ ثواني كشف ثم ينقفل', () => {
    let t = refreshLonoTimer(tab({ pend: 1 }), 10000);
    expect(lonoDeadline(t)).toBe(11000);
    expect(lonoTick(t, 10500)).toBeNull();
    t = refreshLonoTimer(lonoTick(t, 11000)!, 11000);
    expect(st(t).risk).toBe(1);
    expect(st(t).pend).toBeNull();
    expect(lonoDeadline(t)).toBe(14000);
    // حركة ثانية ما تغير الموعد
    t = refreshLonoTimer(t, 12500);
    expect(lonoDeadline(t)).toBe(14000);
    t = refreshLonoTimer(lonoTick(t, 14000)!, 14000);
    expect(st(t).risk).toBeNull();
    expect(t.lonoAt).toBeUndefined();
  });
  it('أعلن خلال السماح: ما فيه موعد', () => {
    const t = refreshLonoTimer(refreshLonoTimer(tab({ pend: 1 }), 10000) && tab({}), 10200);
    expect(lonoDeadline(t)).toBeNull();
  });
});
