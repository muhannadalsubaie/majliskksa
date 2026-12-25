import { describe, expect, it } from 'vitest';
import type { Seat } from './cards';
import { type GameState, availableBids, handOver, isDoublingTurn, isLockChoiceTurn, legalCardsFor, needsRedeal, newMatch, qaidTargets, redeal, roundResult } from './game';
import { applyAction, seededRng } from './testing';

function play(s: GameState, rng: () => number, stop: (s: GameState) => boolean = () => false): GameState {
  while (!handOver(s) && s.phase !== 'matchOver' && !stop(s)) {
    if (needsRedeal(s)) { s = redeal(s, rng); continue; }
    if (s.phase === 'doubling') {
      const seat = ([0, 1, 2, 3] as Seat[]).find((x) => isDoublingTurn(s, x) || isLockChoiceTurn(s, x))!;
      s = applyAction(s, isLockChoiceTurn(s, seat) ? { type: 'doubleLock', seat, locked: false } : { type: 'doublePass', seat });
    } else if (s.phase === 'bidding') {
      const bids = availableBids(s, s.turn);
      s = applyAction(s, { type: 'bid', seat: s.turn, bid: bids[Math.floor(rng() * bids.length)] });
    } else {
      const legal = legalCardsFor(s, s.turn);
      s = applyAction(s, { type: 'play', seat: s.turn, card: legal[Math.floor(rng() * legal.length)] });
    }
  }
  return s;
}

describe('شاشة النقاط بين الجولتين', () => {
  it('المجموع = الأبناط + المشاريع، ونفس الأبناط اللي انحسبت فيها الصكة', () => {
    const seen = { sun: 0, hokm: 0, projects: 0, baloot: 0 };
    for (let i = 0; i < 300; i++) {
      const rng = seededRng(i + 1);
      const s = play(newMatch(rng, 0), rng);
      const r = roundResult(s)!;
      const mode = s.contract!.mode;
      seen[mode]++;
      expect(r.points).toEqual(s.lastHand!.points);
      expect(r.cards[0] + r.cards[1]).toBe(mode === 'sun' ? 130 : 162);
      for (const t of [0, 1] as const) {
        expect(r.total[t]).toBe(r.cards[t] + r.projects[t].reduce((a, p) => a + p.abnat, 0));
        expect(r.total[t] * (mode === 'sun' ? 2 : 1)).toBe(s.lastHand!.abnat![t]);
        if (r.projects[t].some((p) => p.name === 'بلوت')) seen.baloot++;
        else if (r.projects[t].length) seen.projects++;
      }
    }
    for (const n of Object.values(seen)) expect(n).toBeGreaterThan(0);
  });

  it('التسجيلة: أبناط الجولة كاملة للي أخذ القيد، والثاني صفر', () => {
    for (let i = 0; i < 40; i++) {
      const rng = seededRng(i + 1);
      const s = play({ ...newMatch(rng, 0), qaid: true }, rng, (x) => x.trickNo >= 3);
      const by = ([0, 1, 2, 3] as Seat[]).find((x) => qaidTargets(s, x).length);
      if (by === undefined) continue;
      const target = qaidTargets(s, by)[0];
      const after = applyAction(s, { type: 'qaid', seat: by, target, kind: 'revoke' });
      const r = roundResult(after)!;
      const win = (after.qaidResult!.correct ? by : target) % 2 as 0 | 1;
      expect(r.cards[win]).toBe(after.contract!.mode === 'sun' ? 130 : 162);
      expect(r.total[1 - win]).toBe(0);
      expect(r.points).toEqual(after.lastHand!.points);
      expect(r.points[1 - win]).toBe(0);
    }
  });
});
