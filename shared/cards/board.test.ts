import { describe, expect, it } from 'vitest';
import { seededRng } from '../baloot/testing';
import { trixEngine, chooseContract, newTrix } from './trix';
import { konkanEngine } from './konkan';

const names = ['أ', 'ب', 'ج', 'د'];
describe('لوحة الطاولة', () => {
  it('التريكس: لكل عقد لوحته', () => {
    const rng = seededRng(7);
    const s0 = newTrix(rng);
    expect(trixEngine.ui(s0, s0.owner, names).board?.steps?.length).toBe(5);
    const q = trixEngine.ui(chooseContract(s0, s0.owner, 'queens'), 0, names).board!;
    expect(q.marks?.length).toBe(4);
    expect(q.tone).toBe('purple');
    const k = trixEngine.ui(chooseContract(s0, s0.owner, 'king'), 0, names).board!;
    expect(k.marks?.[0].card.r).toBe('K');
    expect(trixEngine.ui(chooseContract(s0, s0.owner, 'diamonds'), 0, names).board!.counter).toContain('13 من 13');
    const t = trixEngine.ui(chooseContract(s0, s0.owner, 'trix'), 0, names).board!;
    expect(t.rows?.length).toBe(4);
    expect(t.rows![0].low).toBe('ولد');
    expect(t.read).toContain('ينزل بعده');
  });
  it('الكنكان: السحب والأرض وشريط الفتح', () => {
    const r = konkanEngine.newGame(seededRng(3), [0, 1], names);
    const b = konkanEngine.ui(r.state, 0, names).board!;
    expect(b.stock!.count).toBeGreaterThan(50);
    expect(b.progress?.need).toBe(51);
  });
});

import { isBetaUser } from './index';
describe('فتح الألعاب', () => {
  it('«*» يفتحها للكل', () => {
    expect(isBetaUser('*', 'أي أحد')).toBe(true);
    expect(isBetaUser('ياسر,خالد', 'محمد')).toBe(false);
  });
});

import { CARD_ENGINES } from './index';
describe('التريكس فرق', () => {
  it('النقاط تنجمع للفريق والفائز فريق', () => {
    const rng = seededRng(21);
    const e = CARD_ENGINES.trix;
    let s = e.newGame(rng, [0, 1, 2, 3], names, { teams: true }).state as import('./trix').TrixState;
    expect(s.teams).toBe(true);
    for (let i = 0; i < 20000 && !e.over(s); i++) {
      const turn = e.turn(s);
      if (turn === null) { s = e.auto(s, rng, names).state as typeof s; continue; }
      s = e.apply(s, turn, e.bot(s, turn, rng)!, rng, names).state as typeof s;
    }
    expect(e.over(s)).toBe(true);
    const ui = e.ui(s, 0, names);
    expect(ui.scores.length).toBe(2);
    expect([0, 1]).toContain(s.winner);
  });
});
