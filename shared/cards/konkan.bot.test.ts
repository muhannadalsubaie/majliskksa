import { describe, expect, it } from 'vitest';
import { seededRng } from '../baloot/testing';
import type { Card } from './deck';
import { konkanEngine as e, newKonkan, type KonkanState } from './konkan';

let n = 1000;
const c = (r: Card['r'], s: Card['s']): Card => ({ id: n++, r, s });
const names = ['a', 'b', 'c', 'd'];
const base = (): KonkanState => ({ ...newKonkan(seededRng(5), [0, 1], 501), turn: 0, step: 'draw', took: null, pending: [], undid: false });

describe('روبوت الكنكان', () => {
  it('ياخذ ورقة الأرض لو تنلصق على تنزيل وهو فاتح', () => {
    const s = base();
    const run = [c('J', 'D'), c('Q', 'D'), c('K', 'D')];
    const t: KonkanState = { ...s, opened: { 0: true, 1: true }, melds: [{ id: 1, owner: 1, kind: 'run', cards: run }], nextMeldId: 2,
      hands: { 0: [c('2', 'S'), c('5', 'H'), c('9', 'C')], 1: s.hands[1] }, pile: [c('10', 'D')] };
    expect(e.bot(t, 0, seededRng(1))).toEqual({ op: 'button', id: 'draw:pile' });
    const after = e.apply(t, 0, { op: 'button', id: 'draw:pile' }, seededRng(1), names).state;
    const a = e.bot(after, 0, seededRng(1))!;
    expect(a.op === 'button' && a.id).toBe('pile:meld:1');
  });

  it('ما ياخذ ورقة الأرض اللي ما تنفعه', () => {
    const s = base();
    const t: KonkanState = { ...s, opened: { 0: true, 1: true }, melds: [], hands: { 0: [c('2', 'S'), c('5', 'H'), c('9', 'C')], 1: s.hands[1] }, pile: [c('K', 'D')] };
    expect(e.bot(t, 0, seededRng(1))).toEqual({ op: 'button', id: 'draw:stock' });
  });

  it('ما يرمي ورقة تنلصق على تنزيل الخصم (العشرة أو الإكة على بنت ولد شايب ديمن)', () => {
    const s = base();
    const ten = c('10', 'D');
    const t: KonkanState = { ...s, step: 'act', opened: { 0: true, 1: true }, nextMeldId: 2,
      melds: [{ id: 1, owner: 1, kind: 'run', cards: [c('J', 'D'), c('Q', 'D'), c('K', 'D')] }],
      hands: { 0: [ten, c('3', 'S'), c('7', 'C')], 1: s.hands[1] } };
    const a = e.bot(t, 0, seededRng(1))!;
    // يلصقها هو بنفسه بدل ما يرميها
    expect(a.op === 'button' && a.id).toBe('pile:meld:1');
    // ولو ما يقدر يلصق (مو فاتح): يرمي غيرها
    const u: KonkanState = { ...t, opened: { 0: false, 1: true } };
    const d = e.bot(u, 0, seededRng(1))!;
    expect(d.op === 'button' && d.id).toBe('discard');
    expect(d.op === 'button' && d.cards).not.toContain(ten.id);
  });

  it('مباريات روبوتات كاملة تخلص بدون ما تعلق', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const rng = seededRng(seed);
      let s = e.newGame(rng, [0, 1, 2, 3], names, seed % 2 ? { teams: true } : {}).state as KonkanState;
      let i = 0;
      for (; i < 60000 && !e.over(s); i++) {
        const turn = e.turn(s);
        if (turn === null) { s = e.auto(s, rng, names).state as KonkanState; continue; }
        s = e.apply(s, turn, e.bot(s, turn, rng)!, rng, names).state as KonkanState;
      }
      expect(e.over(s)).toBe(true);
    }
  });
});

describe('الكنكان: حد الـ١٤ في التنزيلات الجديدة', () => {
  const act = (hand: Card[], melds: KonkanState['melds'] = []): KonkanState => ({ ...base(), step: 'act', opened: { 0: true, 1: true }, melds, nextMeldId: 20, hands: { 0: hand, 1: base().hands[1] } });
  it('معه ١٤ أو أقل وتركب كلها: ينزّلها ويخلّص بدون رمي', () => {
    const hand = [c('5', 'S'), c('6', 'S'), c('7', 'S')];
    const r = e.apply(act(hand), 0, { op: 'button', id: 'meld', cards: hand.map((x) => x.id) }, seededRng(1), names).state;
    expect(r.phase === 'roundOver' || r.phase === 'over').toBe(true);
  });
  it('ما يقدر ينزّل ١٥ ورقة في تنزيلات جديدة', () => {
    const own = [0, 1, 2, 3].map((i) => ({ id: i + 1, owner: 0, kind: 'set' as const, cards: [c('9', 'S'), c('9', 'H'), c('9', 'D')], n: 3 }));
    const hand = [c('5', 'S'), c('6', 'S'), c('7', 'S')];
    expect(() => e.apply(act(hand, own), 0, { op: 'button', id: 'meld', cards: hand.map((x) => x.id) }, seededRng(1), names)).toThrow('14 ورقة');
  });
  it('نزّل ١٢ في تنزيلات جديدة: ما يقدر ينزّل ٣ زيادة، بس يلصق', () => {
    const own = [0, 1, 2, 3].map((i) => ({ id: i + 1, owner: 0, kind: 'set' as const, cards: [c('9', 'S'), c('9', 'H'), c('9', 'D')], n: 3 }));
    const hand = [c('5', 'S'), c('6', 'S'), c('7', 'S'), c('2', 'C')];
    expect(() => e.apply(act(hand, own), 0, { op: 'button', id: 'meld', cards: hand.slice(0, 3).map((x) => x.id) }, seededRng(1), names)).toThrow('14 ورقة');
    // اللصق مسموح: الـ٩ الرابعة على أول مجموعة
    const nine = c('9', 'C');
    const r = e.apply(act([nine, c('2', 'C')], own), 0, { op: 'button', id: 'pile:meld:1', cards: [nine.id] }, seededRng(1), names).state;
    expect(r.melds[0].cards.length).toBe(4);
  });
  it('يخلّص برمي آخر ورقة', () => {
    const last = c('2', 'C');
    const r = e.apply(act([last]), 0, { op: 'button', id: 'discard', cards: [last.id] }, seededRng(1), names).state;
    expect(r.phase === 'roundOver' || r.phase === 'over').toBe(true);
  });
});
