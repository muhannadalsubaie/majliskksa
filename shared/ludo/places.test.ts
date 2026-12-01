import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES, FINISH, applyLudo, moveOptions, newGame, type LudoState } from './engine';
import { moveAnnouncement } from './labels';
import { seededRng } from '../baloot/testing';

function playOut(players: 2 | 3 | 4, seed: number) {
  const rng = seededRng(seed);
  let s: LudoState = newGame(rng, { ...DEFAULT_RULES, players });
  const lines: string[] = [];
  let finishedAt: number[] = [];
  for (let i = 0; i < 20000 && s.phase !== 'over'; i++) {
    const seat = s.turn;
    if (s.phase === 'roll') s = applyLudo(s, { type: 'roll', seat }, rng);
    else { const o = moveOptions(s, seat)[0]; s = applyLudo(s, { type: 'move', seat, token: o.token, die: o.die }, rng); }
    lines.push(...moveAnnouncement(s, ['أ', 'ب', 'ج', 'د'], -1));
    // اللي خلّص ما يجيه الدور بعدها
    if (s.phase !== 'over') expect(s.finishedOrder.includes(s.turn)).toBe(false);
    finishedAt = s.finishedOrder;
  }
  return { s, lines, finishedAt };
}

describe('لودو فردي: المراكز', () => {
  for (const players of [2, 3, 4] as const) {
    it(`${players} لاعبين: ما تخلص إلا لما يبقى واحد`, () => {
      for (let seed = 1; seed <= 5; seed++) {
        const { s, lines } = playOut(players, seed);
        expect(s.phase).toBe('over');
        // كل اللاعبين مرتبين، وكلهم إلا الأخير خلّصوا أحجارهم
        expect(s.finishedOrder.length).toBe(players);
        const done = s.seats.filter((x) => s.tokens[x].every((p) => p === FINISH));
        expect(done.length).toBe(players - 1);
        expect(s.winner).toBe(s.finishedOrder[0]);
        if (players > 2) expect(lines.some((l) => l.includes('خلّص أحجاره، المركز الأول'))).toBe(true);
      }
    });
  }
});
