import { describe, expect, it } from 'vitest';
import { newTable, join, startAny, applyWithEvents, type TableData } from './table';
import { availableBids, canDeclareProject, isDoublingTurn, legalCardsFor } from './baloot/game';
import type { Seat } from './baloot/cards';
import { seededRng, cards } from './baloot/testing';

/**
 * شريكين عندهم «خمسين» متساوية (لنفس الشايب): الاثنين ينحسبون، فلازم الاثنين ينعلنون في اللفة الأولى
 * وينكشفون في الثانية (كان مشروع الشريك الثاني يُحسب بس ما ينكشف).
 */
describe('equal projects of two partners', () => {
  it('both are announced and revealed', () => {
    const rng = seededRng(5);
    let t: TableData = newTable('x'.repeat(64), { uid: 'u0', username: 'a' }, false, 0);
    for (const i of [1, 2, 3]) t = join(t, { uid: 'u' + i, username: 'p' + i }).table;
    t = { ...startAny(t, rng).table, hold: undefined };
    // يدين بخمسين للشايب: المقعد 0 (هاص) وشريكه المقعد 2 (سبيت)، والخصوم بدون مشاريع
    const hands = [cards('KH QH JH 10H 7C 8D'), cards('7H 8H 9C 10C 7D 8S'), cards('KS QS JS 10S 7S 9D'), cards('AH 9H AC KC QC JC')];
    t = { ...t, game: { ...t.game!, hands: hands as NonNullable<TableData['game']>['hands'] } };
    let now = 10_000;
    const events: string[] = [];
    for (let step = 0; step < 60; step++) {
      const g = t.game!;
      if (g.phase === 'playing' && g.trickNo >= 2) break;
      if (!['bidding', 'waraq', 'doubling', 'playing'].includes(g.phase)) break;
      let seat: Seat = g.turn; let a: any;
      if (g.phase === 'waraq') a = { type: 'waraq', seat, call: false };
      else if (g.phase === 'bidding') { const b = availableBids(g, seat); a = { type: 'bid', seat, bid: b.find((x) => x.type === 'sun') ?? b.find((x) => x.type === 'pass')! }; }
      else if (g.phase === 'doubling') { const s2 = ([0, 1, 2, 3] as Seat[]).find((x) => isDoublingTurn(g, x)); if (s2 === undefined) break; seat = s2; a = { type: 'doublePass', seat }; }
      else if (canDeclareProject(g, seat)) a = { type: 'declareProject', seat };
      else { const l = legalCardsFor(g, seat); a = { type: 'play', seat, card: l[0] }; }
      const r = applyWithEvents(t, a, rng, now);
      events.push(...r.events);
      t = { ...r.table, hold: undefined }; now += 5000;
    }
    const g = t.game!;
    const partners = g.declared.filter((d) => d.seat === 0 || d.seat === 2);
    expect(partners.length).toBe(2);
    expect(events.filter((e) => /: مشروع خمسين/.test(e)).length).toBe(2);
    expect(events.filter((e) => e.startsWith('مشروع ') && e.includes('خمسين')).length).toBe(2);
  });
  it('a project equal to an opponent\'s is still announced when the partner holds a stronger one', () => {
    const rng = seededRng(5);
    let t: TableData = newTable('x'.repeat(64), { uid: 'u0', username: 'a' }, false, 0);
    for (const i of [1, 2, 3]) t = join(t, { uid: 'u' + i, username: 'p' + i }).table;
    t = { ...startAny(t, rng).table, hold: undefined };
    // يدين بخمسين للشايب: المقعد 0 (هاص) وشريكه المقعد 2 (سبيت)، والخصوم بدون مشاريع
    // يلعب أول p1 (خمسين هاص)، ثم الخصم p2 (سرا ديمن 10-9-8)، ثم شريك p1 وهو p3 (سرا سبيت 10-9-8: نفس قوة سرا الخصم)
    const hands = [cards('AH 9H AS KS QC JC'), cards('KH QH JH 10H 7C 8D'), cards('10D 9D 8D 7S AC KC'), cards('10S 9S 8S 9C 8C 7D')];
    t = { ...t, game: { ...t.game!, hands: hands as NonNullable<TableData['game']>['hands'] } };
    let now = 10_000;
    const events: string[] = [];
    for (let step = 0; step < 60; step++) {
      const g = t.game!;
      if (g.phase === 'playing' && g.trickNo >= 2) break;
      if (!['bidding', 'waraq', 'doubling', 'playing'].includes(g.phase)) break;
      let seat: Seat = g.turn; let a: any;
      if (g.phase === 'waraq') a = { type: 'waraq', seat, call: false };
      else if (g.phase === 'bidding') { const b = availableBids(g, seat); a = { type: 'bid', seat, bid: b.find((x) => x.type === 'sun') ?? b.find((x) => x.type === 'pass')! }; }
      else if (g.phase === 'doubling') { const s2 = ([0, 1, 2, 3] as Seat[]).find((x) => isDoublingTurn(g, x)); if (s2 === undefined) break; seat = s2; a = { type: 'doublePass', seat }; }
      else if (canDeclareProject(g, seat)) a = { type: 'declareProject', seat };
      else { const l = legalCardsFor(g, seat); a = { type: 'play', seat, card: l[0] }; }
      const r = applyWithEvents(t, a, rng, now);
      events.push(...r.events);
      t = { ...r.table, hold: undefined }; now += 5000;
    }
    // سرا الشريك (p3) تنعلن في اللفة الأولى وتنكشف (فريقه فايز بالخمسين، فكل مشاريعه محسوبة)
    expect(events.filter((e) => /^p3: مشروع سرا/.test(e)).length).toBe(1);
    expect(events.some((e) => e.startsWith('مشروع p3: سرا'))).toBe(true);
  });
});

describe('equal projects of two opponents', () => {
  it('the later one is announced but not revealed (the earlier one wins)', () => {
    const rng = seededRng(5);
    let t: TableData = newTable('x'.repeat(64), { uid: 'u0', username: 'a' }, false, 0);
    for (const i of [1, 2, 3]) t = join(t, { uid: 'u' + i, username: 'p' + i }).table;
    t = { ...startAny(t, rng).table, hold: undefined };
    // يلعب أول p1 (سرا هاص من الشايب)، ثم خصمه p2 (سرا سبيت من الشايب: نفس القوة)
    const hands = [cards('AH 9H AC 7S 8C 9D'), cards('KH QH JH 7C 8D 10C'), cards('KS QS JS 9C 7D 10D'), cards('10H 8H 9S 8S AD KD')];
    t = { ...t, game: { ...t.game!, hands: hands as NonNullable<TableData['game']>['hands'] } };
    let now = 10_000;
    const events: string[] = [];
    for (let step = 0; step < 60; step++) {
      const g = t.game!;
      if (g.phase === 'playing' && g.trickNo >= 2) break;
      if (!['bidding', 'waraq', 'doubling', 'playing'].includes(g.phase)) break;
      let seat: Seat = g.turn; let a: any;
      if (g.phase === 'waraq') a = { type: 'waraq', seat, call: false };
      else if (g.phase === 'bidding') { const b = availableBids(g, seat); a = { type: 'bid', seat, bid: b.find((x) => x.type === 'sun') ?? b.find((x) => x.type === 'pass')! }; }
      else if (g.phase === 'doubling') { const s2 = ([0, 1, 2, 3] as Seat[]).find((x) => isDoublingTurn(g, x)); if (s2 === undefined) break; seat = s2; a = { type: 'doublePass', seat }; }
      else if (canDeclareProject(g, seat)) a = { type: 'declareProject', seat };
      else { const l = legalCardsFor(g, seat); a = { type: 'play', seat, card: l[0] }; }
      const r = applyWithEvents(t, a, rng, now);
      events.push(...r.events);
      t = { ...r.table, hold: undefined }; now += 5000;
    }
    const all = events.join(' ؛ ');
    // الاثنين أعلنوا
    expect(all).toMatch(/p1: مشروع سرا/);
    expect(all).toMatch(/p2: مشروع سرا/);
    // انكشف مشروع p1 بس
    expect(all).toMatch(/مشروع p1: سرا/);
    expect(all).not.toMatch(/مشروع p2: سرا/);
  });
});
