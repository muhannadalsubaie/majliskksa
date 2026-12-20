import { describe, expect, it } from 'vitest';
import { newTourTable } from './tourTable';
import { newGameOpts } from './gameopts';
import { CARD_ENGINES } from './cards';
import { cleanSpec, TOUR_KINDS } from './tour';

const side = (n: string) => ({ name: n, uids: [`${n}1`, `${n}2`], names: [`${n}1`, `${n}2`] });

describe('فرق 99 وفاركل في البطولة', () => {
  for (const kind of ['n99', 'farkle'] as const) {
    it(kind, () => {
      expect(TOUR_KINDS[kind]?.teams).toBe(true);
      const t = newTourTable('x', { tourId: 't', matchId: 'm', tourName: 'ب', label: 'ن', kind, teamSize: 2, a: side('a'), b: side('b'), members: [], at: 0, bestOf: 1, turnLimit: 0, pro: { manualProjects: false, qaid: false, sawa: true, autoLast: true }, watch: 'all', voice: false, chat: false, early: false, gameOpts: kind === 'n99' ? { mode: 1 } : {} } as never, 0);
      const seats = t.seats.map((m, i) => (m ? i : -1)).filter((i) => i >= 0);
      expect(seats).toEqual([0, 1, 3, 4]);
      let r = 1; const rng = () => ((r = (r * 16807) % 2147483647) / 2147483647);
      const g = CARD_ENGINES[kind].newGame(rng, seats, t.seats.map((m) => m?.username ?? ''), newGameOpts(t));
      expect(g.state).toBeTruthy();
    });
  }
  it('مؤقت الدور لين دقيقة', () => {
    const s = cleanSpec({ name: 'ب', kind: 'baloot', teamSize: 2, instant: true, seats: 4, turnLimit: 60 }, Date.now());
    expect(typeof s === 'object' && s.turnLimit).toBe(60);
  });
});
