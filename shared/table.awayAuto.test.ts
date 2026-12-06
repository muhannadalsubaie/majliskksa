import { describe, expect, it } from 'vitest';
import { seededRng } from './baloot/testing';
import { addBot, awayExpired, markAway, newTable, nextAutoStep, replaceWithBot, startAny, type TableData } from './table';
import { refreshClock, timeoutAction } from './turnClock';
import { BOT_REPLACE_AFTER_MS } from './economy';

const owner = { uid: 'u1', username: 'مهند' };

/** طاولة لعبة غير البلوت والدور على اللاعب الحقيقي (المقعد صفر) */
function ownerTurn(kind: 'domino' | 'jackaroo' | 'ludo'): TableData {
  for (let s = 1; s < 200; s++) {
    let t = newTable('t1', owner, false, 0, kind, 'classic');
    t = addBot(t, 1); t = addBot(t, 2); t = addBot(t, 3);
    const rng = seededRng(s);
    t = startAny(t, rng).table;
    const turn = t.domino?.turn ?? t.jackaroo?.turn ?? t.ludo?.turn;
    if (turn === 0 && !nextAutoStep(t, rng)) return t;
  }
  throw new Error('no owner turn');
}

describe('منقطع: الروبوت ما يلعب عنه قبل ٣ دقائق أو خلص المؤقت', () => {
  for (const kind of ['domino', 'jackaroo', 'ludo'] as const) {
    it(kind, () => {
      const rng = seededRng(7);
      const now = 1_000_000;
      const t0 = ownerTurn(kind);
      const away = markAway(t0, 'u1', now);
      expect(away.away?.u1).toBe(now);
      // انقطع: ما فيه حركة تلقائية عنه
      expect(nextAutoStep(away, rng)).toBeNull();
      // قبل ٣ دقائق ما ينستبدل
      expect(awayExpired(away, now + BOT_REPLACE_AFTER_MS - 1000)).toEqual([]);
      // بعد ٣ دقائق ينستبدل بروبوت فيلعب
      expect(awayExpired(away, now + BOT_REPLACE_AFTER_MS)).toEqual(['u1']);
      expect(nextAutoStep(replaceWithBot(away, 'u1', rng), rng)).not.toBeNull();
      // المؤقت شغال: ينحسب له الوقت، ولو خلص يلعب الروبوت عنه
      const timed = refreshClock({ ...away, turnLimit: 10 }, now);
      expect(timed.clock?.seat).toBe(0);
      expect(timeoutAction(timed, now + 5000)).toBeNull();
      expect(timeoutAction(timed, now + 10_000)).not.toBeNull();
    });
  }
});
