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
