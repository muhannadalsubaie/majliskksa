import { describe, expect, it } from 'vitest';
import { seededRng } from './baloot/testing';
import { addBot, allowedPlayers, changeGame, newTable, nextAutoStep, runAutoStep, startAny, viewFor, type TableData } from './table';
import { applyOther, gameTitle, parseCards } from './games';
import { CARD_ENGINES } from './cards';
import type { CardGameKind } from './cards/types';
import { optControls, setOpt } from './gameopts';

const owner = { uid: 'u1', username: 'مهند' };

function table(kind: CardGameKind, bots: number, opts: [string, number][], seed: number) {
  const rng = seededRng(seed);
  let t: TableData = changeGame(newTable('t1', owner, false, 0), kind, 'classic');
  for (const [k, v] of opts) t = setOpt(t, k, v);
  for (let i = 1; i <= bots; i++) t = addBot(t, i as 1 | 2 | 3, rng);
  return { t, rng };
}

function play(kind: CardGameKind, bots: number, opts: [string, number][], seed: number) {
  let { t, rng } = table(kind, bots, opts, seed);
  t = startAny(t, rng).table;
  const e = CARD_ENGINES[kind];
  for (let i = 0; i < 30000 && !e.over(t.cards!.state); i++) {
    const step = nextAutoStep(t, rng);
    if (step) { t = runAutoStep(t, step, rng).table; continue; }
    const who = e.turn(t.cards!.state) ?? e.waiting?.(t.cards!.state)[0];
    expect(who).toBe(0);
    const a = e.bot(t.cards!.state, 0, rng)!;
    t = applyOther(t, parseCards(a, 0)!, rng).table;
    expect(viewFor(t, owner.uid).cards?.ui.game).toBe(kind);
  }
  return t;
}

describe('خيارات الألعاب الجديدة', () => {
  it('أدوات كل لعبة', () => {
    const { t } = table('farkle', 0, [['target', 20000], ['entry', 900]], 1);
    expect(optControls(t).map((c) => [c.key, c.value])).toEqual([['teams', 0], ['target', 20000], ['entry', 900], ['three', 0], ['minBank', 0]]);
    expect(setOpt(t, 'minBank', 260).gopts?.minBank).toBe(300);
    const t2 = setOpt(t, 'target', 1234);
    expect(t2.gopts?.target).toBe(1000);
    expect(t2.gopts?.entry).toBe(900);
    const s = setOpt(table('scopa', 0, [], 1).t, 'mode', 1);
    expect(gameTitle('scopa', s.variant)).toBe('سكوبا الإسبانية');
    expect(optControls(s).find((c) => c.key === 'target')?.value).toBe(21);
    expect(optControls(s).some((c) => c.key === 'doubles')).toBe(true);
    expect(allowedPlayers(setOpt(table('n99', 0, [], 1).t, 'mode', 2))).toEqual([3]);
    expect(allowedPlayers(setOpt(table('lono', 0, [], 1).t, 'teams', 1))).toEqual([4]);
    expect(table('lono', 0, [], 1).t.seats.length).toBe(6);
  });
  it('مباريات كاملة على الطاولة', () => {
    expect(CARD_ENGINES.lono.over(play('lono', 3, [['teams', 1], ['target', 200]], 1).cards!.state)).toBe(true);
    expect(CARD_ENGINES.n99.over(play('n99', 3, [['lives', 1]], 2).cards!.state)).toBe(true);
    expect(CARD_ENGINES.n99.over(play('n99', 2, [['mode', 1]], 3).cards!.state)).toBe(true);
    expect(CARD_ENGINES.farkle.over(play('farkle', 2, [['target', 2000]], 4).cards!.state)).toBe(true);
    expect(CARD_ENGINES.scopa.over(play('scopa', 3, [['teams', 1]], 5).cards!.state)).toBe(true);
    expect(CARD_ENGINES.scopa.over(play('scopa', 1, [['mode', 1]], 6).cards!.state)).toBe(true);
  });
});
