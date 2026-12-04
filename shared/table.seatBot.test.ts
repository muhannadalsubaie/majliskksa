import { describe, expect, it } from 'vitest';
import { newTable, join, startAny, seatBot, type TableData } from './table';
import { seededRng } from './baloot/testing';

describe('المالك يحط روبوت مكان لاعب', () => {
  it('أثناء اللعب: الروبوت ياخذ المقعد وأوراقه، واللاعب يصير مشاهد', () => {
    const rng = seededRng(3);
    let t: TableData = newTable('x'.repeat(64), { uid: 'u0', username: 'a' }, false, 0);
    for (const i of [1, 2, 3]) t = join(t, { uid: 'u' + i, username: 'p' + i }).table;
    t = startAny(t, rng).table;
    const hand = t.game!.hands[2];
    const next = seatBot(t, 2, rng);
    expect(next.seats[2]!.isBot).toBe(true);
    expect(next.spectators.some((m) => m.uid === 'u2')).toBe(true);
    expect(next.game!.hands[2]).toEqual(hand);
    expect(seatBot(next, 2, rng)).toBe(next);
  });
});

import { daqWalad } from './table';
describe('دق ولد', () => {
  it('من ستة مختارين ينختار أربعة عشوائياً على المقاعد، والباقي مشاهدين', () => {
    const owner = { uid: 'o', username: 'o' };
    let t = newTable('t1', owner, false, 0);
    const people = ['a', 'b', 'c', 'd', 'e'].map((u) => ({ uid: u, username: u, isBot: false }));
    t = { ...t, spectators: [...t.spectators, ...people] };
    const out = daqWalad(t, ['o', 'a', 'b', 'c', 'd', 'e'], () => 0.37);
    const seated = out.seats.filter(Boolean).map((m) => m!.uid);
    expect(seated).toHaveLength(4);
    expect(new Set([...seated, ...out.spectators.map((m) => m.uid)]).size).toBe(6);
    expect(() => daqWalad(t, ['a', 'b', 'c'], Math.random)).toThrow();
  });
});

import { drawAnnouncement } from './table';
describe('القرعة (التركس والطرنيب والدومينو)', () => {
  const people = ['a', 'b', 'c', 'd', 'e'].map((u) => ({ uid: u, username: u, isBot: false }));
  it('الدومينو: لاعبين أو ثلاثة يكفون، والإعلان «قرعة» بدون فرق', () => {
    let t = newTable('t2', { uid: 'o', username: 'o' }, false, 0, 'domino');
    t = { ...t, spectators: [...t.spectators, ...people] };
    const out = daqWalad(t, ['a', 'b', 'c'], () => 0.5);
    expect(out.seats.filter(Boolean)).toHaveLength(3);
    expect(out.seats.slice(0, 3).every(Boolean)).toBe(true);
    expect(drawAnnouncement(out)).toMatch(/^قرعة: /);
    expect(drawAnnouncement(out)).not.toMatch(/الفريق/);
    expect(() => daqWalad(t, ['a'], Math.random)).toThrow();
  });
  it('التركس الفردي: ترتيب اللاعبين، والبلوت يبقى «دق ولد» بالفريقين', () => {
    let t = newTable('t3', { uid: 'o', username: 'o' }, false, 0, 'trix');
    t = { ...t, spectators: [...t.spectators, ...people] };
    const out = daqWalad(t, ['o', 'a', 'b', 'c', 'd'], () => 0.2);
    expect(drawAnnouncement(out)).toMatch(/^قرعة: [^الفريق]+$/);
    let b = newTable('t4', { uid: 'o', username: 'o' }, false, 0);
    b = { ...b, spectators: [...b.spectators, ...people] };
    expect(drawAnnouncement(daqWalad(b, ['o', 'a', 'b', 'c'], () => 0.2))).toMatch(/^دق ولد: الفريق الأول \S+ و\S+، والفريق الثاني \S+ و\S+$/);
  });
});
