import { describe, expect, it } from 'vitest';
import { seededRng } from '../baloot/testing';
import { CARD_ENGINES } from './index';
import { cardsFx } from './sfx';

/** كل ألعاب الورق اللي فيها فرق: مباراة كاملة، والنقاط والفوز للفريق كله (الشريكين مع بعض دايماً) */
const CASES: [string, number[], Record<string, unknown>, number][] = [
  ['tarneeb', [0, 1, 2, 3], { target: 31 }, 2],
  ['trix', [0, 1, 2, 3], { teams: true }, 2],
  ['trix', [0, 1, 2, 3], { teams: true, complex: true }, 2],
  ['konkan', [0, 1, 2, 3], { teams: true, target: 101 }, 2],
  ['lono', [0, 1, 2, 3], { teams: true, target: 100 }, 2],
  ['n99', [0, 1, 3, 4], { classic: true, points: 3, teams: 2 }, 2],
  ['n99', [0, 1, 2, 3, 4, 5], { classic: true, points: 3, teams: 2 }, 3],
  ['farkle', [0, 1, 3, 4], { teams: true, target: 2000 }, 2],
  ['farkle', [0, 1, 2, 3, 4, 5], { teams: true, target: 2000 }, 3],
  ['scopa', [0, 1, 2, 3], { teams: true, target: 11 }, 2],
];
const names = ['أ', 'ب', 'ج', 'د', 'هـ', 'و'];

describe('ألعاب الفرق: النقاط والفوز للفريق', () => {
  for (const [kind, seats, opts, teams] of CASES) {
    it(`${kind} ${seats.length} ${JSON.stringify(opts)}`, () => {
      const e = (CARD_ENGINES as any)[kind];
      for (let seed = 1; seed <= 3; seed++) {
        const rng = seededRng(seed);
        let s = e.newGame(rng, seats, names, opts).state;
        let win: number[] | undefined;
        const check = () => {
          const ui = e.ui(s, seats[0], names);
          if (ui.scores.length === teams) return ui.scores;
          // ثلاث فرق: لكل مقعد، والشركاء نفس الرقم
          expect(ui.teams).toBe(teams);
          seats.forEach((_, i) => expect(ui.scores[i].value).toBe(ui.scores[i % teams].value));
          return ui.scores;
        };
        for (let n = 0; n < 30_000 && !e.over(s); n++) {
          if (n % 25 === 0) check();
          const before = s;
          let act: any = null, seat = -1;
          for (const x of [e.turn(s), ...(e.waiting?.(s) ?? [])]) if (x !== null && x !== undefined && !act) { act = e.bot(s, x, rng); seat = x; }
          s = act ? e.apply(s, seat, act, rng, names).state : e.auto(s, rng, names).state;
          win = cardsFx(kind as never, before, s, act, seat)?.win ?? win;
        }
        expect(e.over(s)).toBe(true);
        // الفايز: كل لاعبين فريق واحد
        const idx = win!.map((x) => seats.indexOf(x));
        expect(idx).toHaveLength(seats.length / teams);
        expect(new Set(idx.map((i) => i % teams)).size).toBe(1);
        // والفريق الفايز هو صاحب أفضل نقاط (الكنكان: الأقل)
        const v = check().slice(0, teams).map((x: any) => x.value);
        expect(v[idx[0] % teams]).toBe(kind === 'konkan' ? Math.min(...v) : Math.max(...v));
      }
    });
  }
});
