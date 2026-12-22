import { describe, expect, it } from 'vitest';
import { seededRng } from '../baloot/testing';
import type { Card } from './deck';
import { n99Engine } from './n99';
import { classicAfter, classicApply, newClassic, stationEffect, type N99Classic } from './n99classic';
import { simulate } from './newgames.test';

const c = (r: Card['r'], id = 0): Card => ({ id, r, s: 'S' });

describe('99 كلاسيك', () => {
  it('القيم', () => {
    expect(classicAfter(20, c('2'))).toBe(40);
    expect(classicAfter(51, c('2'))).toBe(102);
    expect(classicAfter(60, c('2'))).toBe(30);
    expect(classicAfter(58, c('9'))).toBe(58);
    expect(classicAfter(5, c('10'), -10)).toBe(-5);
    expect(classicAfter(5, c('10'), 10)).toBe(15);
    expect(classicAfter(5, c('A'), 11)).toBe(16);
    expect(classicAfter(5, c('K'))).toBe(15);
    expect(classicAfter(5, c('4'))).toBe(9);
  });
  it('الفرق حسب المقاعد', () => {
    expect(() => newClassic(seededRng(1), [0, 1, 2, 3], { teams: 2 })).toThrow();
    expect(newClassic(seededRng(1), [0, 1, 3, 4], { teams: 2 }).team).toEqual({ 0: 0, 1: 1, 3: 0, 4: 1 });
    expect(newClassic(seededRng(1), [0, 1, 2, 3, 4, 5], { teams: 3 }).team).toEqual({ 0: 0, 1: 1, 2: 0, 3: 1, 4: 0, 5: 1 });
  });
  it('المحطات', () => {
    expect(stationEffect(30, 33)).toMatchObject({ others: 1, self: 0 });
    expect(stationEffect(30, 34)).toMatchObject({ others: 0, self: 1 });
    expect(stationEffect(20, 40)).toMatchObject({ self: 1 });
    expect(stationEffect(90, 99)).toMatchObject({ others: 2, self: 0, bust: false });
    expect(stationEffect(95, 100)).toMatchObject({ self: 2, bust: true });
    expect(stationEffect(40, 30)).toMatchObject({ self: 0, others: 0 });
  });
  it('الوقوف على 33 ينقص من الخصوم، والولد يتخطى', () => {
    let s = newClassic(seededRng(1), [0, 1, 2]);
    s = { ...s, total: 23, hands: { ...s.hands, 0: [c('J', 900), ...s.hands[0].slice(1)] } } as N99Classic;
    s = classicApply(s, 0, { op: 'card', id: 900 }, seededRng(2));
    expect(s.total).toBe(33);
    expect(s.points).toEqual({ 0: 10, 1: 9, 2: 9 });
    expect(s.turn).toBe(2);
  });
  it('الفرق: الرصيد واحد للفريق، وينقص مرة وحدة، والفريق يطلع مع بعض', () => {
    const base = newClassic(seededRng(1), [0, 1, 3, 4], { teams: 2, points: 2 });
    const put = (total: number, r: Card['r']) => ({ ...base, total, turn: 0, hands: { ...base.hands, 0: [c(r, 900), ...base.hands[0].slice(1)] } }) as N99Classic;
    // وقف على 33: نقطة وحدة من الفريق الخصم كله
    expect(classicApply(put(30, '3'), 0, { op: 'card', id: 900 }, seededRng(2)).points).toEqual({ 0: 2, 3: 2, 1: 1, 4: 1 });
    // تعدى 33: نقطة وحدة من فريقه
    expect(classicApply(put(30, '5'), 0, { op: 'card', id: 900 }, seededRng(2)).points).toEqual({ 0: 1, 3: 1, 1: 2, 4: 2 });
    // وقف على 99: نقطتين من الفريق الخصم، خلصت نقاطه وانتهت المباراة
    const end = classicApply(put(96, '3'), 0, { op: 'card', id: 900 }, seededRng(2));
    expect(end.points).toEqual({ 0: 2, 3: 2, 1: 0, 4: 0 });
    expect(end.phase).toBe('over');
  });
  it('الفرق: الشريكين رصيدهم متساوي طول المباراة', () => {
    for (const [seats, teams] of [[[0, 1, 3, 4], 2], [[0, 1, 2, 3, 4, 5], 2], [[0, 1, 2, 3, 4, 5], 3]] as const) {
      for (let seed = 1; seed < 15; seed++) {
        const s = simulate(n99Engine, [...seats], { classic: true, points: 5, teams }, seed).state as N99Classic;
        for (const x of s.seats) for (const y of s.seats) if (s.team![x] === s.team![y]) expect(s.points[x]).toBe(s.points[y]);
      }
    }
  });
  it('مباريات كاملة (فردي وفرق)', () => {
    for (const [seats, teams, seed] of [[[0, 1], 0, 1], [[0, 1, 2], 0, 2], [[0, 1, 3, 4], 2, 3], [[0, 1, 2, 3, 4, 5], 2, 4], [[0, 1, 2, 3, 4, 5], 3, 5]] as const) {
      const { state } = simulate(n99Engine, [...seats], { classic: true, points: 3, teams }, seed);
      const s = state as N99Classic;
      expect(s.phase).toBe('over');
      const left = s.seats.filter((x) => s.points[x] > 0).map((x) => (s.team ? s.team[x] : x));
      expect(new Set(left).size).toBeLessThanOrEqual(1);
    }
  });
});

describe('99 كلاسيك: الوقوف على 99', () => {
  it('ينخصم من الباقين وتبدأ جولة جديدة بمجموع صفر', () => {
    let s = newClassic(seededRng(3), [0, 1, 2], { points: 10 });
    const c: Card = { id: 999, r: '3', s: 'S' } as Card;
    s = { ...s, total: 96, turn: 0, hands: { ...s.hands, 0: [c, ...s.hands[0].slice(1)] } } as N99Classic;
    const a = classicApply(s, 0, { op: 'card', id: 999 }, seededRng(1));
    expect(a.total).toBe(99);
    expect(a.phase).toBe('roundOver');
    expect(a.points[1]).toBe(8);
    expect(a.points[0]).toBe(10);
    const r = n99Engine.auto({ mode: 'classic', ...a } as never, seededRng(2), ['a', 'b', 'c']).state as unknown as N99Classic;
    expect(r.total).toBe(0);
    expect(r.round).toBe(a.round + 1);
    expect(r.phase).toBe('play');
  });
});
