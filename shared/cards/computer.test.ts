import { describe, expect, it } from 'vitest';
import { computerEngine, newComputer, COMPUTER_COLS, COMPUTER_ROWS, type ComputerState } from './computer';
import { seededRng } from '../baloot/testing';

const names = ['محمد'];
const play = (s: ComputerState) => {
  let x = s;
  for (let i = 0; i < 100 && x.phase === 'playing'; i++) x = computerEngine.apply(x, 0, x.current ? { op: 'button', id: 'place' } : { op: 'button', id: 'draw' }, Math.random, names).state;
  return x;
};

describe('الساعة', () => {
  it('التوزيع: ٢٨ مقلوبة في ٤ صفوف و٧ أعمدة، و٤ للسحب، والأوراق من ٧ للأكة', () => {
    const s = newComputer(seededRng(3), 0);
    expect(s.grid.length).toBe(4);
    expect(s.grid.every((r) => r.length === 7 && r.every((c) => !c.up))).toBe(true);
    expect(s.stock.length).toBe(4);
    const all = [...s.grid.flat().map((c) => c.card), ...s.stock];
    expect(new Set(all.map((c) => `${c.r}${c.s}`)).size).toBe(32);
    expect(all.every((c) => ['7', '8', '9', '10', 'J', 'Q', 'K', 'A'].includes(c.r))).toBe(true);
  });
  it('كل ورقة تنحط في صف نوعها وعمود رقمها، والأكة تقطع السلسلة', () => {
    for (let seed = 1; seed < 200; seed++) {
      const x = play(newComputer(seededRng(seed), 0));
      expect(x.phase).toBe('over');
      x.grid.forEach((row, r) => row.forEach((c, col) => { if (c.up) expect([c.card.s, c.card.r]).toEqual([COMPUTER_ROWS[r], COMPUTER_COLS[col]]); }));
      expect(x.won).toBe(x.placed === 28);
      expect(x.aces.every((c) => c.r === 'A')).toBe(true);
    }
  });
  it('فيه فوز وفيه خسارة، والخسارة لما تخلص أوراق السحب', () => {
    const results = Array.from({ length: 300 }, (_, i) => play(newComputer(seededRng(i + 1), 0)));
    expect(results.some((x) => x.won)).toBe(true);
    expect(results.some((x) => !x.won)).toBe(true);
    for (const x of results.filter((r) => !r.won)) expect(x.stock.length).toBe(0);
  });
  it('ما تقدر تسحب وبيدك ورقة، و«كمّل» يحط لين تطلع أكة', () => {
    let s = newComputer(seededRng(7), 0);
    s = computerEngine.apply(s, 0, { op: 'button', id: 'draw' }, Math.random, names).state;
    if (s.current) {
      expect(() => computerEngine.apply(s, 0, { op: 'button', id: 'draw' }, Math.random, names)).toThrow();
      const r = computerEngine.apply(s, 0, { op: 'button', id: 'chain' }, Math.random, names);
      expect(r.state.current).toBe(null);
      expect(r.events.length).toBeGreaterThan(0);
    }
    const ui = computerEngine.ui(s, 0, names);
    expect(ui.board?.grid?.rows.length).toBe(4);
  });
});

describe('الساعة على الطاولة', () => {
  it('طاولة بمقعد واحد تبدأ بلاعب واحد', async () => {
    const { newTable, startAny, canStart, viewFor } = await import('../table');
    const t = newTable('t', { uid: 'u0', username: 'محمد' }, false, 0, 'computer');
    expect(t.seats.length).toBe(1);
    expect(canStart(t)).toBe(true);
    const r = startAny(t, seededRng(2));
    expect(r.table.cards?.game).toBe('computer');
    const v = viewFor(r.table, 'u0') as { cards: { ui: { myTurn: boolean; buttons: { id: string }[] } } };
    expect(v.cards.ui.myTurn).toBe(true);
    expect(v.cards.ui.buttons.map((b) => b.id)).toContain('draw');
  });
});

describe('الكتم الصوتي ومالك الطاولة', () => {
  it('المكتوم لو صار مالك ينفك كتمه، والمالك ما ينكتم', async () => {
    const { newTable, setVoiceBlocked, isVoiceBlocked, voiceBlockedOf } = await import('../table');
    let t = newTable('t', { uid: 'u0', username: 'أ' }, false, 0);
    t = { ...t, spectators: [{ uid: 'u1', username: 'ب' }] } as typeof t;
    t = setVoiceBlocked(t, 'u1', true);
    expect(isVoiceBlocked(t, 'u1')).toBe(true);
    t = { ...t, ownerUid: 'u1' };
    expect(isVoiceBlocked(t, 'u1')).toBe(false);
    expect(voiceBlockedOf(t)).not.toContain('u1');
  });
});
