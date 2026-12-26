import { describe, expect, it } from 'vitest';
import { parseAction } from './baloot/parse';
import { cards } from './baloot/testing';
import type { Card, Seat } from './baloot/cards';
import type { GameState, QaidKind } from './baloot/game';
import { FREE_QAID_MS, type TableData, addBot, applyWithEvents, newTable, nextAutoStep, runAutoStep, stampMatchOptions, viewFor } from './table';

const rng = () => 0.5;
// حكم هاص: مقعد 0 لعب 9، ومقعد 1 معه الولد ولعب 7 (ما طلع بالحكم)
const H = ['9H AS 7C 8D', '7H JH KC QD', 'QH 8H 10C JC', 'AH KH 9C QC'];
function table(hands = H, extra: Partial<GameState> = {}): TableData {
  let t = newTable('x', { uid: 'u0', username: 'مهند' }, false, 0, 'baloot', 'classic');
  for (const s of [0, 1, 2, 3] as Seat[]) if (!t.seats[s]) t = addBot(t, s, rng);
  const h = hands.map(cards) as Card[][];
  const seats = [0, 1, 2, 3].map((i) => ({ uid: `u${i}`, username: ['مهند', 'خالد', 'محمد', 'فيصل'][i], isBot: false }));
  const game = {
    phase: 'playing', dealer: 3, scores: [0, 0], turn: 0, hands: h, qaba: null, stock: [], bidRound: 1, bidsInRound: 0,
    hokmBid: null, secondHokm: null, sunClaim: null, contract: { mode: 'hokm', trump: 'H', buyer: 2, qabaTo: 2 },
    doubling: { level: 1, gahwa: false, locked: false, doublerTeam: null, awaitingTeam: null, passed: [], doubler: null, awaitingSeat: null },
    initialHands: h, declared: [], projects: null, balootSeat: null, trick: [], lastTrick: null, trickNo: 0,
    tricksWon: [0, 0], cardAbnat: [0, 0], lastHand: null, outcome: { status: 'ongoing' }, ...extra,
  } as unknown as GameState;
  return stampMatchOptions({ ...t, seats, spectators: [], hold: undefined, qaid: true, freeQaid: true, game } as TableData);
}
const act = (t: TableData, a: object, seat: Seat) => applyWithEvents(t, parseAction(a, seat)!, rng);
const play = (t: TableData, seat: Seat, c: string) => act(t, { type: 'play', card: cards(c)[0] }, seat).table;
const file = (t: TableData, kind: QaidKind, card?: string) => act(t, { type: 'qaid', target: 1, kind, ...(card ? { card: cards(card)[0] } : {}) }, 0);
const wrong = () => play(play(table(), 0, '9H'), 1, '7H');
const open = (t: TableData) => act(t, { type: 'qaidOpen', target: 1 }, 0).table;

describe('القيد الحر', () => {
  it('فتح الشاشة يوقف اللعب، والأوراق للمسجّل بس', () => {
    const t = open(wrong());
    for (const i of [0, 1, 2, 3]) {
      const g = viewFor(t, `u${i}`).game!;
      expect(g.actions.legal).toEqual([]);
      expect(g.actions.qaidTargets).toEqual([]);
      expect(g.qaidPick).toMatchObject({ seat: 0, target: 1 });
      expect(!!g.qaidPick!.hands).toBe(i === 0);
      expect(!!g.qaidPick!.tricks).toBe(i === 0);
    }
    expect(viewFor(t, 'x').game!.qaidPick!.hands).toBeUndefined();
    expect(viewFor(t, 'u0').game!.qaidPick!.tricks).toHaveLength(1);
    expect(() => act(t, { type: 'qaidOpen', target: 0 }, 1)).toThrow();
    expect(() => act(t, { type: 'qaid', target: 0, kind: 'lockedLead' }, 1)).toThrow();
  });
  it('النوع والورقة صح: صحيحة، والورقة تطلع للكل', () => {
    const r = file(open(wrong()), 'noRaise', 'JH');
    expect(r.table.pick).toBeUndefined();
    expect(viewFor(r.table, 'u3').game!.qaidResult).toMatchObject({ correct: true, free: true, kind: 'ما طلع بالحكم', card: { rank: 'J', suit: 'H' } });
    expect(r.table.game!.lastHand!.points).toEqual([16, 0]);
  });
  it('ورقة غلط أو نوع غلط: تنحسب عليه حتى لو الخصم غلطان', () => {
    for (const [k, c] of [['noRaise', 'KC'], ['noRaise', '7H'], ['revoke', 'JH'], ['noTrump', 'JH']] as [QaidKind, string][])
      expect(file(open(wrong()), k, c).table.game!.lastHand!.points).toEqual([0, 16]);
  });
  it('لازم يفتح الشاشة ويحدد ورقة', () => {
    expect(() => file(wrong(), 'noRaise', 'JH')).toThrow();
    expect(() => file(open(wrong()), 'noRaise')).toThrow();
    expect(() => file(open(wrong()), 'lockedLead')).toThrow();
    expect(file(wrong(), 'lockedLead').table.game!.qaidResult!.correct).toBe(false);
  });
  it('مؤقت التسجيل: على اختيار المالك من ١٠ إلى ٦٠، وغيرها ١٥', () => {
    for (const [secs, want] of [[10, 10], [45, 45], [60, 60], [undefined, 15], [12, 15], [65, 15], [5, 15]] as const) {
      const t = open({ ...wrong(), qaidSecs: secs });
      expect(Math.round(nextAutoStep(t, rng)!.delayMs / 1000)).toBe(want);
      expect((viewFor(t, 'u0') as any).game.qaidPick.totalMs).toBe(want * 1000);
    }
  });
  it('خلص الوقت: تنحسب عليه', () => {
    const t = open(wrong());
    const s = nextAutoStep(t, rng)!;
    expect(s.kind).toBe('pickTimeout');
    expect(s.delayMs).toBeGreaterThan(FREE_QAID_MS - 1000);
    const r = runAutoStep(t, s, rng);
    expect(r.table.pick).toBeUndefined();
    expect(r.table.game!.lastHand!.points).toEqual([0, 16]);
    expect(r.events[0]).toContain('وما اختار');
    // توقف القيد وهو يختار: يكمل اللعب بدون تسجيلة
    const off = stampMatchOptions({ ...t, qaid: false, freeQaid: false });
    const back = runAutoStep(off, nextAutoStep(off, rng)!, rng).table;
    expect(back.pick).toBeUndefined();
    expect(back.game!.lastHand).toBeNull();
  });
  it('قاطع والورقة انلعبت بعدين: أي ورقة من النوع تثبته', () => {
    let t = table(['AS KS 7C 8D', '9S JH KC 10S', 'QS 8H 10C JC', '7S KH 9C QC']);
    t = play(play(play(play(t, 0, 'AS'), 1, 'KC'), 2, 'QS'), 3, '7S');
    t = play(play(t, 0, 'KS'), 1, '9S');
    const o = open(t);
    expect(viewFor(o, 'u0').game!.qaidPick!.tricks!.map((x) => x.length)).toEqual([4, 2]);
    for (const c of ['9S', '10S']) expect(file(o, 'revoke', c).table.game!.qaidResult!.correct).toBe(true);
    expect(file(o, 'revoke', 'KC').table.game!.qaidResult!.correct).toBe(false);
  });
  it('الخيار مطفي: القيد مثل ما هو', () => {
    const t = stampMatchOptions({ ...wrong(), freeQaid: false });
    expect(file(t, 'noRaise').table.game!.qaidResult!.correct).toBe(true);
  });
});

describe('القيد العادي: وقت التسجيل اللعب واقف', () => {
  const normal = () => { const t = wrong(); return stampMatchOptions({ ...t, freeQaid: false } as TableData); };
  it('أول ما يختار اللاعب: ما أحد يلعب ولا يعلن مشروع، والوقت يمشي، والأوراق ما تنكشف', () => {
    const t = open(normal());
    expect(nextAutoStep(t, rng)).toMatchObject({ kind: 'pickTimeout' });
    for (const i of [0, 1, 2, 3]) {
      const g = viewFor(t, `u${i}`).game!;
      expect(g.actions).toMatchObject({ legal: [], qaidTargets: [], declareKinds: [], canShowProject: false, canProject: false, canSawa: false });
      expect(g.qaidPick).toMatchObject({ seat: 0, target: 1 });
      expect(g.qaidPick!.hands).toBeUndefined();
      expect(g.qaidPick!.tricks).toBeUndefined();
    }
  });
  it('يختار النوع بدون ورقة، وغيره ما يسجّل، والنسخ القديمة تسجّل على طول', () => {
    expect(file(open(normal()), 'noRaise').table.game!.lastHand!.points).toEqual([16, 0]);
    expect(file(open(normal()), 'noRaise').table.pick).toBeUndefined();
    expect(file(normal(), 'noRaise').table.game!.lastHand!.points).toEqual([16, 0]);
    expect(() => act(open(normal()), { type: 'qaid', target: 0, kind: 'noRaise' }, 1)).toThrow();
    expect(() => act(open(normal()), { type: 'qaid', target: 3, kind: 'noRaise' }, 0)).toThrow();
  });
  it('بطاقة النتيجة للكل: نوع الغلط والورقة اللي تثبته، والغلط بدون ورقة', () => {
    expect(viewFor(file(open(normal()), 'noRaise').table, 'u2').game!.qaidResult).toMatchObject({ correct: true, free: true, kind: 'ما طلع بالحكم', card: { rank: 'J', suit: 'H' } });
    const bad = viewFor(file(open(normal()), 'revoke').table, 'u2').game!.qaidResult!;
    expect(bad).toMatchObject({ correct: false, free: true, kind: 'قاطع' });
    expect(bad.card).toBeUndefined();
  });
  it('خلص الوقت: تنحسب عليه', () => {
    const t = open(normal());
    expect(runAutoStep(t, nextAutoStep(t, rng)!, rng).table.game!.lastHand!.points).toEqual([0, 16]);
  });
});
