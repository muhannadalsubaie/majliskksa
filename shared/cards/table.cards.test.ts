import { describe, expect, it } from 'vitest';
import { seededRng } from '../baloot/testing';
import { addBot, changeGame, newTable, nextAutoStep, runAutoStep, startAny, viewFor, type TableData } from '../table';
import { applyOther, parseCards } from '../games';
import { CARD_ENGINES } from './index';
import type { CardGameKind } from './types';

const owner = { uid: 'u1', username: 'مهند' };

/** طاولة: المالك في المقعد 0 والباقي روبوتات، واللعبة كاملة من خطوات الطاولة نفسها */
function playTable(kind: CardGameKind, bots: number, seed: number, maxSteps = 20000) {
  const rng = seededRng(seed);
  let t: TableData = changeGame(newTable('t1', owner, false, 0), kind, 'classic');
  for (let i = 1; i <= bots; i++) t = addBot(t, i as 1 | 2 | 3, rng);
  t = startAny(t, rng).table;
  for (let i = 0; i < maxSteps; i++) {
    const e = CARD_ENGINES[kind];
    if (e.over(t.cards!.state)) break;
    const step = nextAutoStep(t, rng);
    if (step) { t = runAutoStep(t, step, rng).table; continue; }
    // دور المالك: يلعب بحركة الروبوت عن طريق رسالة التطبيق
    const turn = e.turn(t.cards!.state)!;
    const a = e.bot(t.cards!.state, turn, rng)!;
    const move = parseCards(a, turn)!;
    t = applyOther(t, move, rng).table;
    const v = viewFor(t, owner.uid);
    expect(v.cards?.ui.game).toBe(kind);
  }
  return t;
}

describe('ألعاب الورق على الطاولة', () => {
  it('الطرنيب كامل', () => expect(CARD_ENGINES.tarneeb.over(playTable('tarneeb', 3, 1).cards!.state)).toBe(true));
  it('التريكس كامل', () => expect(CARD_ENGINES.trix.over(playTable('trix', 3, 2).cards!.state)).toBe(true));
  it('الشايب كامل (لاعبين)', () => expect(CARD_ENGINES.shayeb.over(playTable('shayeb', 1, 3).cards!.state)).toBe(true));
  it('الكنكان يلعب جولات', () => {
    const t = playTable('konkan', 2, 4, 6000);
    expect((t.cards!.state as { round: number }).round >= 2 || CARD_ENGINES.konkan.over(t.cards!.state)).toBe(true);
  });
  it('اللاعب يشوف أوراقه بس', () => {
    const t = playTable('tarneeb', 3, 5, 5);
    const v = viewFor(t, owner.uid);
    expect(v.cards!.ui.hand.length).toBe(13);
    expect(JSON.stringify(v)).not.toContain('"hands"');
  });
});
