import { describe, expect, it } from 'vitest';
import { botAction } from './baloot/bot';
import type { Card, Seat } from './baloot/cards';
import type { GameState } from './baloot/game';
import { parseAction } from './baloot/parse';
import { nearestProject } from './baloot/projects';
import { cards } from './baloot/testing';
import { type TableData, addBot, applyWithEvents, newTable, stampMatchOptions, viewFor } from './table';

const rng = () => 0.5;
// صن: مقعد 0 معه ثلاث شياب، والرابع (ديمن) مع مقعد 1. ومقعد 2 معه الأربع بنات
const HANDS = ['KS KH KC 7C 8D 9D 7S 8S', 'KD 7H 8H 9C 10C JD 9S AS', 'QH QS QC QD 7D 8C 9H AD', 'AH 10H JH JC AC 10D JS 10S'];
function table(declared: GameState['qaidProjects'], extra: Partial<GameState> = {}, opts: Partial<TableData> = {}): TableData {
  let t = newTable('x', { uid: 'u0', username: 'مهند' }, false, 0, 'baloot', 'classic');
  for (const s of [0, 1, 2, 3] as Seat[]) if (!t.seats[s]) t = addBot(t, s, rng);
  const h = HANDS.map(cards) as Card[][];
  const seats = [0, 1, 2, 3].map((i) => ({ uid: `u${i}`, username: ['مهند', 'خالد', 'محمد', 'فيصل'][i], isBot: false }));
  const game = {
    phase: 'playing', dealer: 3, scores: [0, 0], turn: 0, hands: h, qaba: null, stock: [], bidRound: 1, bidsInRound: 0,
    hokmBid: null, secondHokm: null, sunClaim: null, contract: { mode: 'sun', trump: null, buyer: 2, qabaTo: 2 },
    doubling: { level: 1, gahwa: false, locked: false, doublerTeam: null, awaitingTeam: null, passed: [], doubler: null, awaitingSeat: null },
    initialHands: h, declared: [], projects: null, balootSeat: null, trick: [], lastTrick: null, trickNo: 1, qaidProjects: declared,
    tricksWon: [1, 0], cardAbnat: [0, 0], lastHand: null, outcome: { status: 'ongoing' }, ...extra,
  } as unknown as GameState;
  return stampMatchOptions({ ...t, seats, spectators: [], hold: undefined, qaid: true, freeQaid: true, manualProjects: true, pickProject: true, ...opts, game } as TableData);
}
const act = (t: TableData, a: object, seat: Seat) => applyWithEvents(t, parseAction(a, seat)!, rng).table;
const show = (t: TableData, c: string, seat: Seat = 0) => act(t, { type: 'showProject', cards: cards(c) }, seat);
const file = (t: TableData, card: string, seat: Seat = 1, target: Seat = 0) =>
  act(act(t, { type: 'qaidOpen', target }, seat), { type: 'qaid', target, kind: 'badProject', card: cards(card)[0] }, seat).game!.qaidResult!;

describe('تحديد المشروع يدوي', () => {
  const kings = () => table([{ seat: 0, kind: 'hundred' }]);
  it('أعلن مية وما معه إلا ثلاث شياب: يقدر يفرشها بدون تنبيه، والتسجيلة بالشايب الرابع صحيحة', () => {
    expect(viewFor(kings(), 'u0').game!.actions.canShowProject).toBe(true);
    expect(viewFor(kings(), 'u0').pickProject).toBe(true);
    const t = show(kings(), 'KS KH KC');
    expect(JSON.stringify(viewFor(t, 'u1'))).not.toContain('"ok"');
    expect(viewFor(t, 'u1').game!.declared[0]).toMatchObject({ seat: 0, kinds: ['مية'] });
    expect(viewFor(t, 'u1').game!.declared[0].faces).toHaveLength(3);
    expect(file(t, 'KD')).toMatchObject({ correct: true, kind: 'badProject', card: { rank: 'K', suit: 'D' } });
  });
  it('اختار ورقة غير الناقصة، أو المشروع سليم: تنحسب على المسجّل', () => {
    expect(file(show(kings(), 'KS KH KC'), 'QD').correct).toBe(false);
    const good = act(table([{ seat: 2, kind: 'hundred' }], { turn: 2 }), { type: 'showProject', cards: cards('QH QS QC QD') }, 2);
    expect(file(good, 'QD', 1, 2).correct).toBe(false);
  });
  it('معه المشروع كامل ونسي ورقة: غلط، والورقة الناقصة اللي في يده', () => {
    const t = act(table([{ seat: 2, kind: 'hundred' }], { turn: 2 }), { type: 'showProject', cards: cards('QH QS QC') }, 2);
    expect(file(t, 'QD', 3, 2).correct).toBe(true);
  });
  it('ما أحد سجّل: ينحسب له مثل ما أعلنه، ولو انمسك ما ينحسب لأحد', () => {
    const t = show(kings(), 'KS KH KC');
    expect(t.game!.declared[0].projects[0].kind).toBe('hundred');
    // التسجيلة الغلط: 26 مع المية (20)
    const lost = act(act(t, { type: 'qaidOpen', target: 0 }, 1), { type: 'qaid', target: 0, kind: 'badProject', card: cards('QD')[0] }, 1);
    expect(lost.game!.lastHand!.points).toEqual([46, 0]);
    const won = act(act(t, { type: 'qaidOpen', target: 0 }, 1), { type: 'qaid', target: 0, kind: 'badProject', card: cards('KD')[0] }, 1);
    expect(won.game!.lastHand!.points).toEqual([0, 26]);
  });
  it('لازم يحدد من أوراقه، وأوراق انفرشت ما تنفرش مرة ثانية', () => {
    expect(() => show(kings(), 'KD')).toThrow();
    expect(() => act(kings(), { type: 'showProject' }, 0)).toThrow();
    const two = show(table([{ seat: 0, kind: 'hundred' }, { seat: 0, kind: 'sira' }]), 'KS KH KC');
    expect(viewFor(two, 'u0').game!.myInitial).toHaveLength(5);
    expect(() => show(two, 'KS 7S 8S')).toThrow();
    expect(show(two, '8D 9D').game!.qaidProjects!.every((p) => p.shown && p.ok === false)).toBe(true);
  });
  it('الخيار يشتغل مع القيد الحر بس، وبدونه ما فيه «مشروع غلط»', () => {
    for (const off of [{ freeQaid: false }, { pickProject: false }]) {
      const t = table([{ seat: 0, kind: 'hundred' }], {}, off);
      expect(viewFor(t, 'u0').pickProject).toBe(false);
      expect(viewFor(t, 'u0').game!.actions.canShowProject).toBe(false);
      expect(() => file(t, 'KD')).toThrow();
    }
  });
  it('الروبوت يفرش مشروعه صح، وما يفرش مشروع ما هو معه', () => {
    const a = botAction(table([{ seat: 2, kind: 'hundred' }], { turn: 2 }).game!, 2)!;
    expect(a).toMatchObject({ type: 'showProject' });
    expect((a as { cards: Card[] }).cards).toHaveLength(4);
    expect(botAction(kings().game!, 0)!.type).toBe('play');
  });
  it('الورقة اللي تثبت: الناقصة من أي مشروع محتمل، أو الزايدة', () => {
    const proof = (c: string, k: 'sira' | 'fifty' | 'hundred') => nearestProject(cards(c), k, 'sun').proof.map((x) => x.rank + x.suit).sort();
    expect(proof('KS QS JS 10S', 'hundred')).toEqual(['9S', 'AS']);
    expect(proof('KS QS 10S', 'fifty')).toEqual(['JS']);
    expect(proof('KS KH KC QD', 'hundred')).toEqual(['KD', 'QD']);
    expect(proof('9S 8S 7S', 'sira')).toEqual([]);
  });
});
