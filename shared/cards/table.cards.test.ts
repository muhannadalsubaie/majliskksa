import { describe, expect, it } from 'vitest';
import { seededRng } from '../baloot/testing';
import { addBot, changeGame, newTable, nextAutoStep, runAutoStep, startAny, viewFor, type TableData } from '../table';
import { applyOther, parseCards } from '../games';
import { CARD_ENGINES } from './index';
import type { CardGameKind } from './types';

const owner = { uid: 'u1', username: 'مهند' };

/** طاولة: المالك في المقعد 0 والباقي روبوتات، واللعبة كاملة من خطوات الطاولة نفسها */
function playTable(kind: CardGameKind, bots: number, seed: number, maxSteps = 20000, sounds?: Set<string>) {
  const rng = seededRng(seed);
  let t: TableData = changeGame(newTable('t1', owner, false, 0), kind, 'classic');
  for (let i = 1; i <= bots; i++) t = addBot(t, i as 1 | 2 | 3, rng);
  expect(t.seats.length).toBe(kind === 'konkan' || kind === 'shayeb' ? 7 : 4);
  t = startAny(t, rng).table;
  let lastFx = 0;
  const hear = () => { const fx = t.cards!.fx; if (sounds && fx && fx.n !== lastFx) { lastFx = fx.n; fx.keys.forEach((k) => sounds.add(k.split('@')[0])); if (fx.win) sounds.add('win'); } };
  hear();
  for (let i = 0; i < maxSteps; i++) {
    const e = CARD_ENGINES[kind];
    if (e.over(t.cards!.state)) break;
    const step = nextAutoStep(t, rng);
    if (step) { t = runAutoStep(t, step, rng).table; hear(); continue; }
    // دور المالك: يلعب بحركة الروبوت عن طريق رسالة التطبيق
    const turn = e.turn(t.cards!.state)!;
    const a = e.bot(t.cards!.state, turn, rng)!;
    const move = parseCards(a, turn)!;
    t = applyOther(t, move, rng).table;
    hear();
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
  it('الأصوات: توزيع ولعب ورق وأكلة ونهاية', () => {
    const tar = new Set<string>(); playTable('tarneeb', 3, 1, 20000, tar);
    for (const k of ['c-deal', 'c-bid', 'c-collect', 'win']) expect(tar).toContain(k);
    expect(tar).toContain('c-trump');
    const tr = new Set<string>(); playTable('trix', 3, 2, 20000, tr);
    for (const k of ['c-deal', 'c-contract', 'c-collect', 'win']) expect(tr).toContain(k);
    const sh = new Set<string>(); playTable('shayeb', 1, 3, 20000, sh);
    for (const k of ['c-deal', 'c-draw', 'c-pair', 'c-shayeb', 'win']) expect(sh).toContain(k);
    const ko = new Set<string>(); playTable('konkan', 2, 4, 6000, ko);
    for (const k of ['c-deal', 'c-draw', 'c-open']) expect(ko).toContain(k);
    expect(viewFor(playTable('tarneeb', 3, 5, 5), owner.uid).cards!.fx?.n).toBeGreaterThan(0);
  });
  it('الشايب والكنكان حتى 7 لاعبين', () => {
    expect(CARD_ENGINES.shayeb.over(playTable('shayeb', 6, 11).cards!.state)).toBe(true);
    const k = playTable('konkan', 6, 12, 8000);
    // الفردي فيه خروج تدريجي: seats = اللي باقين، all = الكل
    const ks = k.cards!.state as { seats: number[]; all?: number[] };
    expect((ks.all ?? ks.seats).length).toBe(7);
  });
  it('تغيير اللعبة يغير عدد المقاعد', () => {
    const rng = seededRng(9);
    let t: TableData = changeGame(newTable('t1', owner, false, 0), 'shayeb', 'classic');
    for (let i = 1; i <= 6; i++) t = addBot(t, i as 1 | 2 | 3, rng);
    expect(t.seats.filter(Boolean).length).toBe(7);
    t = changeGame(t, 'tarneeb', 'classic');
    expect(t.seats.length).toBe(4);
    expect(t.seats.filter(Boolean).length).toBe(4);
    expect(t.seats[0]?.uid).toBe(owner.uid);
  });
  it('اللاعب يشوف أوراقه بس', () => {
    const t = playTable('tarneeb', 3, 5, 5);
    const v = viewFor(t, owner.uid);
    expect(v.cards!.ui.hand.length).toBe(13);
    expect(JSON.stringify(v)).not.toContain('"hands"');
  });
});
