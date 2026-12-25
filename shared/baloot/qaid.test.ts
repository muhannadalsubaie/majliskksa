import { describe, expect, it } from 'vitest';
import { applyAction, canDeclareBaloot, canShowProject, declarableKinds, kabootGuaranteed, playableCardsFor, qaidCancelled, qaidTargets, qaidWinningTeam, sawaAvailable, type GameState } from './game';
import { projectFromCards } from './projects';
import { botAction } from './bot';
import { cards } from './testing';
import type { Card, Seat } from './cards';

/** صكة حكم سبيت (المشتري 0)، الدور على المقعد 0، القيد مفعّل */
function hokm(hands: string[], extra: Partial<GameState> = {}): GameState {
  const h = hands.map(cards) as Card[][];
  return {
    phase: 'playing', dealer: 3, scores: [0, 0], turn: 0, hands: h, qaba: null, stock: [], bidRound: 1, bidsInRound: 0,
    hokmBid: null, secondHokm: null, sunClaim: null,
    contract: { mode: 'hokm', trump: 'S', buyer: 0, qabaTo: 0 },
    doubling: { level: 1, gahwa: false, locked: false, doublerTeam: null, awaitingTeam: null, passed: [], doubler: null, awaitingSeat: null },
    initialHands: h.map((x) => [...x]), declared: [], projects: null, balootSeat: null, trick: [], lastTrick: null, trickNo: 0,
    tricksWon: [0, 0], cardAbnat: [0, 0], lastHand: null, outcome: { status: 'ongoing' }, qaid: true, ...extra,
  };
}
const play = (s: GameState, seat: Seat, c: string) => applyAction(s, { type: 'play', seat, card: cards(c)[0] });

describe('القيد والقطع', () => {
  const H = ['AH 7C 8D 9D', 'KH 7H AC 8C', 'QH 9H 10C JC', 'JH 8H KC QC'];

  it('اللعب حر: تقدر تلعب أي ورقة، والغلط ينسجل سرياً', () => {
    let s = hokm(H);
    s = play(s, 0, 'AH');
    expect(playableCardsFor(s, 1)).toHaveLength(4);
    s = play(s, 1, 'AC'); // معه هاص ولعب كلفس: قاطع
    expect(s.fouls).toMatchObject([{ seat: 1, kind: 'revoke', trickNo: 0 }]);
  });

  it('تسجيلة صحيحة: الصكة كاملة لفريق المسجّل', () => {
    let s = hokm(H);
    s = play(s, 0, 'AH');
    s = play(s, 1, 'AC');
    expect(qaidTargets(s, 0)).toEqual([1, 3]);
    s = applyAction(s, { type: 'qaid', seat: 0, target: 1, kind: 'revoke' });
    expect(s.qaidResult).toMatchObject({ correct: true });
    expect(s.lastHand!.points).toEqual([16, 0]);
    expect(s.trickNo).toBe(8);
  });

  it('بعد التسجيلة اللعب يوقف على الكل: لا ورقة ولا سوا، والنتيجة ما تتغير', () => {
    let s = hokm(H);
    s = play(s, 0, 'AH');
    s = play(s, 1, 'AC');
    s = applyAction(s, { type: 'qaid', seat: 0, target: 1, kind: 'revoke' });
    expect(s.phase).toBe('playing');
    for (const seat of [0, 1, 2, 3] as Seat[]) {
      expect(playableCardsFor(s, seat)).toEqual([]);
      expect(sawaAvailable(s, seat)).toBe(false);
    }
    expect(() => play(s, s.turn, 'QH')).toThrow();
  });

  it('تسجيلة غلط: الصكة كاملة للفريق الثاني', () => {
    let s = hokm(H);
    s = play(s, 0, 'AH');
    s = play(s, 1, 'KH');
    s = applyAction(s, { type: 'qaid', seat: 0, target: 1, kind: 'revoke' });
    expect(s.qaidResult).toMatchObject({ correct: false });
    expect(s.lastHand!.points).toEqual([0, 16]);
  });

  it('ما تسجّل على شريكك', () => {
    const s = hokm(H);
    expect(() => applyAction(s, { type: 'qaid', seat: 0, target: 2, kind: 'revoke' })).toThrow();
  });

  it('مشروع: تعلن النوع، وتفرش الأوراق في اللفة الثانية؛ الفرش الغلط يتسجّل', () => {
    const hands = ['AH KH QH 7C 8D', '7H 8H AC 8C 9C', '9H 10H 10C JC 7D', 'JH 7S KC QC 9D'];
    let s = hokm(hands, { manualProjects: true });
    expect(declarableKinds(s, 0)).toContain('sira');
    s = applyAction(s, { type: 'declareKind', seat: 0, kind: 'sira' });
    for (const [seat, c] of [[0, '7C'], [1, '8C'], [2, '10C'], [3, 'KC']] as [Seat, string][]) s = play(s, seat, c);
    expect(s.trickNo).toBe(1);
    const lead = s.turn;
    // الزر يطلع بس لما يكون الدور عنده
    expect(canShowProject({ ...s, turn: 1 }, 0)).toBe(false);
    s = { ...s, turn: 0 };
    expect(canShowProject(s, 0)).toBe(true);
    s = applyAction(s, { type: 'showProject', seat: 0, cards: cards('AH KH 8D') });
    expect(s.qaidProjects![0]).toMatchObject({ shown: true, ok: false });
    const opp: Seat = lead === 1 || lead === 3 ? lead : 1;
    s = applyAction(s, { type: 'qaid', seat: opp, target: 0, kind: 'badProject' });
    expect(s.qaidResult!.correct).toBe(true);
  });

  it('تكرار إعلان نفس المشروع يترفض، والقيد ما يحسب أكثر من المشاريع اللي في اليد', () => {
    const hands = ['AH KH QH 7C 8D 7D 9D 10D', '7H 8H AC 8C 9C JD QD KD', '9H 10H 10C JC AD JS QS KS', 'JH 7S KC QC AS 8S 9S 10S'];
    const once = applyAction(hokm(hands, { manualProjects: true }), { type: 'declareKind', seat: 0, kind: 'sira' });
    expect(declarableKinds(once, 0)).not.toContain('sira');
    expect(() => applyAction(once, { type: 'declareKind', seat: 0, kind: 'sira' })).toThrow('أعلنت هالمشروع');
    // حالة مخزّنة فيها إعلانات مكررة (قبل الإصلاح): القيد يحسب سرا وحدة بس
    const flood = { ...once, qaidProjects: Array.from({ length: 30 }, () => ({ seat: 0 as Seat, kind: 'sira' as const })) };
    const qaid = (st: GameState) => {
      let x = play(st, 0, '7C');
      x = play(x, 1, '7H'); // معه كلفس ولعب هاص: قاطع
      return applyAction(x, { type: 'qaid', seat: 0, target: 1, kind: 'revoke' });
    };
    expect(qaid(flood).lastHand!.points).toEqual(qaid(once).lastHand!.points);
  });

  it('اللي عنده سرتين يقدر يعلن الثنتين', () => {
    const s0 = hokm(['AH KH QH 7C 8C 9C 7D 8D', '7H 8H AC 10C JC QD KD AD', '9H 10H KC QC 9D JS QS KS', 'JH 7S JD 10D AS 8S 9S 10S'], { manualProjects: true });
    let s = applyAction(s0, { type: 'declareKind', seat: 0, kind: 'sira' });
    expect(declarableKinds(s, 0)).toContain('sira');
    s = applyAction(s, { type: 'declareKind', seat: 0, kind: 'sira' });
    expect(declarableKinds(s, 0)).not.toContain('sira');
  });

  it('فرش صح ينحسب المشروع', () => {
    const s0 = hokm(['AH KH QH 7C', '7H 8H AC 8C', '9H 10H 10C JC', 'JH 7S KC QC'], { manualProjects: true });
    let s = applyAction(s0, { type: 'declareKind', seat: 0, kind: 'sira' });
    for (const [seat, c] of [[0, '7C'], [1, '8C'], [2, '10C'], [3, 'KC']] as [Seat, string][]) s = play(s, seat, c);
    s = { ...s, turn: 0 };
    s = applyAction(s, { type: 'showProject', seat: 0, cards: cards('QH AH KH') });
    expect(s.qaidProjects![0]).toMatchObject({ shown: true, ok: true });
    expect(s.declared).toHaveLength(1);
  });

  it('سوا مع القيد: الزر يطلع في آخر ثلاث أوراق بس، وسوا الغلط تنمسك', () => {
    const full = hokm(H);
    // أكثر من ثلاث أوراق: ما يطلع زر سوا
    expect(full.hands[0].length > 3 ? sawaAvailable(full, 0) : false).toBe(false);
    const s = { ...full, hands: full.hands.map((h) => h.slice(0, 3)) };
    expect(sawaAvailable(s, 0)).toBe(true);
    const r = applyAction(s, { type: 'qaid', seat: 1, target: 0, kind: 'badSawa', sawaSeat: 0 });
    expect(r.qaidResult!.correct).toBe(true);
    expect(sawaAvailable({ ...s, noSawa: true }, 0)).toBe(false);
  });

  it('الروبوت ما يغلط: يعلن مشروعه ويلعب الورق المسموح بس', () => {
    const s = hokm(['AH KH QH 7C', '7H 8H AC 8C', '9H 10H 10C JC', 'JH 7S KC QC'], { manualProjects: true });
    expect(botAction(s, 0)).toEqual({ type: 'declareKind', seat: 0, kind: 'sira' });
  });

  it('القيد ياخذ مشاريع الفريق اللي ياخذه بس: مشروع المشتري المقيّد ما ينحسب للخصم', () => {
    // المشتري (0) عنده سرا ومفروشة، والخصم (1) عنده سرا معلنة. المشتري قطع، والخصم سجّل عليه
    const base = hokm(['AH KH QH 7C 8D', '7H JC 10C 9C 8S', '9H 10H AC 7D 9S', 'JH 7S KC QC 9D'], { manualProjects: true });
    let s = applyAction(base, { type: 'declareKind', seat: 0, kind: 'sira' });
    s = play(s, 0, '7C');
    s = applyAction(s, { type: 'declareKind', seat: 1, kind: 'sira' });
    s = play(s, 1, '7H'); // معه كلفس ولعب هاص: قاطع
    s = applyAction(s, { type: 'qaid', seat: 1, target: 0, kind: 'noTrump' }); // نوع غلط: القيد على المسجّل
    expect(s.qaidResult!.correct).toBe(false);
    // القيد للمشتري: ١٦ + سرّاه (٢)، وسرا الخصم ما تنحسب
    expect(s.lastHand!.points).toEqual([18, 0]);
  });

  it('المشروع الأضعف ينلغي وما ينفرش (سرا مقابل سرا: الأعلى ورقة يفوز)', () => {
    const base = hokm(['AH KH QH 7S', '9C 8C 7C 8S', '9H 10H 10C JC', 'JH 9S KC QC'], { manualProjects: true });
    let s = applyAction(base, { type: 'declareKind', seat: 0, kind: 'sira' });
    s = play(s, 0, '7S');
    s = applyAction(s, { type: 'declareKind', seat: 1, kind: 'sira' });
    for (const [seat, c] of [[1, '8S'], [2, '10C'], [3, '9S']] as [Seat, string][]) s = play(s, seat, c);
    expect(s.trickNo).toBe(1);
    s = { ...s, turn: 0 };
    expect(canShowProject(s, 0)).toBe(true);
    expect(canShowProject({ ...s, turn: 1 }, 1)).toBe(false);
  });

  it('اللي معه سرتين: أقوى سرا عنده هي اللي تنقارن (سرا من الشايب تغلب سرا من البنت حتى لو بعده في اللعب)', () => {
    // الأول: سرا أعلاها البنت. اللي بعده: سرا أعلاها البنت وسرا أعلاها الشايب
    const base = hokm(['QH JH 10H 7S', 'QD JD 10D KC QC JC 8S 9S', '9H 8H 7C 8C', 'AH 7H AC 9C'], { manualProjects: true });
    let s = applyAction(base, { type: 'declareKind', seat: 0, kind: 'sira' });
    s = play(s, 0, '7S');
    s = applyAction(s, { type: 'declareKind', seat: 1, kind: 'sira' });
    s = applyAction(s, { type: 'declareKind', seat: 1, kind: 'sira' });
    for (const [seat, c] of [[1, '8S'], [2, '7C'], [3, '9C']] as [Seat, string][]) s = play(s, seat, c);
    expect(s.trickNo).toBe(1);
    expect(qaidWinningTeam(s)).toBe(1);
    expect(canShowProject({ ...s, turn: 0 }, 0)).toBe(false);
    expect(canShowProject({ ...s, turn: 1 }, 1)).toBe(true);
  });

  it('اللفة الثانية: يفرش قبل ما يلعب ورقته، لو لعب بدون فرش ينشال الزر وينلغي مشروعه', () => {
    const base = hokm(['AH KH QH 7S 8D', '9C 8C 7C 8S 9D', '9H 10H 10C JC 7D', 'JH 9S KC QC 10D'], { manualProjects: true });
    let s = applyAction(base, { type: 'declareKind', seat: 0, kind: 'sira' });
    s = play(s, 0, '7S');
    for (const [seat, c] of [[1, '8S'], [2, '10C'], [3, '9S']] as [Seat, string][]) s = play(s, seat, c);
    expect(s.trickNo).toBe(1);
    s = { ...s, turn: 0 };
    expect(canShowProject(s, 0)).toBe(true);
    // يلعب المقاعد لين يلعب المقعد ٠ بدون ما يفرش
    while (!s.trick.some((p) => p.seat === 0)) s = applyAction(s, { type: 'play', seat: s.turn, card: playableCardsFor(s, s.turn)[0] });
    if (s.trickNo === 1) {
      expect(canShowProject(s, 0)).toBe(false);
      expect(qaidCancelled(s, s.qaidProjects![0])).toBe(true);
    }
  });

  it('الفرش بالدور: الأقوى يفرش، ولو ما فرش في دوره يفرش اللي بعده (لو ما عند الخصم بعده أقوى)، والأول في اللفة الثالثة', () => {
    // الأول (٠) سرا أعلاها ٩، الثاني (١) سرا أعلاها أكة (الأقوى)، الثالث (٢) سرا أعلاها بنت، الرابع (٣) ما عنده
    const base = hokm(['7C 8C 9C 7S KS 10D', 'AD KD QD 8S 7H 8H', 'QH JH 10H 9S AC 7D', '10S QS AS KC QC 8D'], { manualProjects: true });
    let s = base;
    for (const seat of [0, 1, 2, 3] as Seat[]) {
      s = { ...s, turn: seat };
      if (seat !== 3) s = applyAction(s, { type: 'declareKind', seat, kind: 'sira' });
      s = applyAction(s, { type: 'play', seat, card: playableCardsFor(s, seat)[0] });
    }
    expect(s.trickNo).toBe(1);
    // اللفة الثانية بالترتيب ٠ ثم ١ ثم ٢ ثم ٣
    s = { ...s, turn: 0 };
    expect(canShowProject(s, 0)).toBe(false); // الثاني أقوى منه
    s = applyAction(s, { type: 'play', seat: 0, card: playableCardsFor(s, 0)[0] });
    s = { ...s, turn: 1 };
    expect(canShowProject(s, 1)).toBe(true); // الأقوى
    s = applyAction(s, { type: 'play', seat: 1, card: playableCardsFor(s, 1)[0] }); // ما فرش: راح عليه
    expect(qaidCancelled(s, s.qaidProjects!.find((p) => p.seat === 1)!)).toBe(true);
    s = { ...s, turn: 2 };
    expect(canShowProject(s, 2)).toBe(true); // الرابع ما عنده، فيفرش الثالث في نفس اللفة
    s = applyAction(s, { type: 'showProject', seat: 2, cards: cards('QH JH 10H') });
    s = applyAction(s, { type: 'play', seat: 2, card: playableCardsFor(s, 2)[0] });
    s = { ...s, turn: 3 };
    s = applyAction(s, { type: 'play', seat: 3, card: playableCardsFor(s, 3)[0] });
    expect(s.trickNo).toBe(2);
    // اللفة الثالثة: الأول يفرش
    s = { ...s, turn: 0 };
    expect(canShowProject(s, 0)).toBe(true);
    expect(canShowProject({ ...s, turn: 1 }, 1)).toBe(false);
  });

  it('المقارنة بين الفريقين: معك سرا وشريكك خمسين أقوى من خمسين الخصم: تفرش سراك في دورك حتى قبل ما يفرش شريكك', () => {
    // الأول (٠) سرا، الثاني (١) خمسين أعلاها ١٠، الثالث (٢، شريك الأول) خمسين أعلاها أكة، الرابع ما عنده
    const base = hokm(['7C 8C 9C 8S KS KD', '10D 9D 8D 7D 9S AC', 'AH KH QH JH JS 7H', 'AS QS 10C JC 8H 9H'], { manualProjects: true });
    let s = base;
    const kinds: Record<number, 'sira' | 'fifty'> = { 0: 'sira', 1: 'fifty', 2: 'fifty' };
    for (const seat of [0, 1, 2, 3] as Seat[]) {
      s = { ...s, turn: seat };
      if (kinds[seat]) s = applyAction(s, { type: 'declareKind', seat, kind: kinds[seat] });
      s = applyAction(s, { type: 'play', seat, card: playableCardsFor(s, seat)[0] });
    }
    expect(s.trickNo).toBe(1);
    s = { ...s, turn: 0 };
    expect(canShowProject(s, 0)).toBe(true); // فريقه معه أقوى مشروع
    s = applyAction(s, { type: 'showProject', seat: 0, cards: cards('9C 8C 7C') });
    s = applyAction(s, { type: 'play', seat: 0, card: playableCardsFor(s, 0)[0] });
    s = { ...s, turn: 1 };
    expect(canShowProject(s, 1)).toBe(false); // خمسين الشريك أقوى
    s = applyAction(s, { type: 'play', seat: 1, card: playableCardsFor(s, 1)[0] });
    s = { ...s, turn: 2 };
    expect(canShowProject(s, 2)).toBe(true);
    s = applyAction(s, { type: 'showProject', seat: 2, cards: cards('AH KH QH JH') });
    expect(qaidCancelled(s, s.qaidProjects!.find((p) => p.seat === 1)!)).toBe(true);
    expect(qaidCancelled(s, s.qaidProjects!.find((p) => p.seat === 0)!)).toBe(false);
    expect(s.declared.map((d) => d.seat).sort()).toEqual([0, 2]);
  });

  it('الفرش بالدور: الثالث ما يفرش لو الرابع بعده عنده مشروع أقوى', () => {
    const base = hokm(['7C 8C 9C 7S JD 10D', 'AD KD QD 8S 7H 8H', 'QH JH 10H 9S AC 7D', 'AS KS QS 8C 9D 10C'], { manualProjects: true });
    let s = base;
    for (const seat of [0, 1, 2, 3] as Seat[]) {
      s = { ...s, turn: seat };
      s = applyAction(s, { type: 'declareKind', seat, kind: 'sira' });
      s = applyAction(s, { type: 'play', seat, card: playableCardsFor(s, seat)[0] });
    }
    s = { ...s, turn: 0 };
    s = applyAction(s, { type: 'play', seat: 0, card: playableCardsFor(s, 0)[0] });
    s = { ...s, turn: 1 };
    s = applyAction(s, { type: 'play', seat: 1, card: playableCardsFor(s, 1)[0] }); // الأقوى ما فرش
    s = { ...s, turn: 2 };
    expect(canShowProject(s, 2)).toBe(false); // الرابع بعده أقوى (سرا أعلاها أكة)
  });
  it('أوراق المشروع', () => {
    expect(projectFromCards(cards('9S 10S JS QS'), 'hokm')!.kind).toBe('fifty');
    expect(projectFromCards(cards('AS AH AC AD'), 'sun')!.kind).toBe('fourHundred');
    expect(projectFromCards(cards('9S JS QS'), 'hokm')).toBeNull();
  });
});

describe('القيد على كبوت (ملغى)', () => {
  it('الفريق ضامن الكبوت والخصم قطع: القيد ينحسب قيد عادي مو كبوت', () => {
    const me = 'AD KD QD AS 10S KS AC 10C';
    const base = hokm([me, '10D 7S 8S 9S JS QS 7C 8C', 'AH KH QH JH 10H 9H 8H 7H', 'KC QC JC 9C 7D 8D 9D JD']);
    let s: GameState = { ...base, contract: { mode: 'sun', trump: null, buyer: 0, qabaTo: 0 }, initialHands: base.hands.map((h) => [...h]) };
    s = play(s, 0, 'AD');
    s = play(s, 1, '7S');
    const r = applyAction(s, { type: 'qaid', seat: 0, target: 1, kind: 'revoke' });
    expect(r.lastHand!.kaboot).toBeNull();
    expect(r.lastHand!.points[0]).toBeGreaterThan(0);
    expect(r.lastHand!.points[1]).toBe(0);
  });
});

describe('التسجيلة بعد آخر أكلة', () => {
  it('بعد ما تخلص الصكة تقدر تسجّل مرة وحدة، ونتيجة الصكة تتبدل', () => {
    const me = 'AD KD QD AS 10S KS AC 10C';
    const base = hokm([me, '10D 7S 8S 9S JS QS 7C 8C', 'AH KH QH JH 10H 9H 8H 7H', 'KC QC JC 9C 7D 8D 9D JD']);
    let s: GameState = { ...base, contract: { mode: 'sun', trump: null, buyer: 0, qabaTo: 0 }, initialHands: base.hands.map((h) => [...h]) };
    s = play(s, 0, 'AD');
    s = play(s, 1, '7S');
    // نكمل الصكة بالروبوت لين تخلص
    for (let i = 0; i < 40 && !s.lastHand; i++) s = applyAction(s, botAction(s, s.turn)!);
    expect(s.lastHand).not.toBeNull();
    expect(qaidTargets(s, 0)).toEqual([1, 3]);
    const before = s.qaidLate!;
    const r = applyAction(s, { type: 'qaid', seat: 0, target: 1, kind: 'revoke' });
    expect(r.qaidResult!.correct).toBe(true);
    expect(r.scores[0]).toBe(before[0] + r.lastHand!.points[0]);
    expect(qaidTargets(r, 0)).toEqual([]);
  });
});

describe('البلوت مع إعلان المشاريع يدوي', () => {
  // المقعد ٠ معه شايب وبنت السبيت (الحكم)
  const H = ['KS QS 7H 8H', '7C 8C 9C 10C', '7D 8D 9D 10D', 'JC QC KC AC'];
  const toSeat0 = (s: GameState) => {
    for (const [seat, c] of [[1, '7C'], [2, '7D'], [3, 'JC']] as [Seat, string][]) s = play(s, seat, c);
    return s;
  };
  it('زر «إعلان بلوت» قبل الورقة الثانية، ولو ضغطه ينعلن', () => {
    let s = hokm(H, { manualProjects: true, qaid: false });
    expect(canDeclareBaloot(s, 0)).toBe(false); // معه الثنتين: بعد ما لعب شي منها
    s = toSeat0(play(s, 0, 'KS'));
    expect(s.turn).toBe(0);
    expect(canDeclareBaloot(s, 0)).toBe(true);
    s = applyAction(s, { type: 'declareBaloot', seat: 0 });
    expect(s.balootSeat).toBe(0);
    expect(canDeclareBaloot(s, 0)).toBe(false);
  });
  it('لو لعب الثانية بدون ما يضغط: ما ينعلن ولا ينحسب', () => {
    let s = hokm(H, { manualProjects: true, qaid: false });
    s = toSeat0(play(s, 0, 'KS'));
    s = play(s, 0, 'QS');
    expect(s.balootSeat).toBeNull();
    expect(canDeclareBaloot(s, 0)).toBe(false);
  });
  it('بدون الإعلان اليدوي: البلوت تلقائي مثل قبل', () => {
    let s = hokm(H, { qaid: false });
    expect(canDeclareBaloot(s, 0)).toBe(false);
    s = toSeat0(play(s, 0, 'KS'));
    s = play(s, 0, 'QS');
    expect(s.balootSeat).toBe(0);
  });
});

describe('فرش سرتين', () => {
  it('الروبوت معه سرتين: يعلنهم ويفرش كل وحدة بأوراقها (مو نفس السرا مرتين)', () => {
    let s = hokm([
      'AH KH QH 9C 8C 7C 7D JD',
      'JH 9H 7H AC JC AS 10S 8S',
      '10H 8H KC 10C KS 9S AD 8D',
      'QC QS JS 7S KD QD 10D 9D',
    ], { manualProjects: true });
    for (let i = 0; i < 80 && s.trickNo < 3 && s.phase === 'playing'; i++) {
      const seat = s.turn as Seat;
      const a = botAction(s, seat);
      if (!a) break;
      s = applyAction(s, a);
    }
    const mine = (s.qaidProjects ?? []).filter((p) => p.seat === 0);
    expect(mine.map((p) => p.kind)).toEqual(['sira', 'sira']);
    expect(mine.every((p) => p.shown && p.ok)).toBe(true);
    const keys = mine.flatMap((p) => (p.cards ?? []).map((c) => c.rank + c.suit));
    expect(new Set(keys).size).toBe(6);
  });

  it('المشروع الغلط ما يدخل في المقارنة: الأول يفرش لو أقوى من مشروع الثاني الصحيح بس', () => {
    // الأول (٠) سرا أعلاها شايب، الثاني (١) سرا أعلاها ٩، الثالث (٢) أعلن مية وما عنده، الرابع (٣) ما أعلن
    const base = hokm(['AC KC QC 7S JD 10D', '7D 8D 9D 8S 7H 8H', 'QH JH 9H 9S AC 7C', 'AS 10S QS 8C 9C 10C'], { manualProjects: true });
    let s = base;
    for (const seat of [0, 1, 2, 3] as Seat[]) {
      s = { ...s, turn: seat };
      if (seat !== 3) s = applyAction(s, { type: 'declareKind', seat, kind: seat === 2 ? 'hundred' : 'sira' });
      s = applyAction(s, { type: 'play', seat, card: playableCardsFor(s, seat)[0] });
    }
    expect(s.trickNo).toBe(1);
    s = { ...s, turn: 0 };
    // مية الثالث الغلط ما تمنع، والأول أقوى من سرا الثاني: يفرش
    expect(canShowProject(s, 0)).toBe(true);
    expect(canShowProject({ ...s, turn: 1 }, 1)).toBe(false);
  });

  it('مشروعين متساويين: يفرش الأسبق من بعد الموزع (مو الأسبق في اللفة)', () => {
    // ٠ و١ سرا متساوية (أعلاها شايب)، واللفة الثانية تبدأ من ١
    const base = hokm(['KC QC JC 7S 8D 9D', 'KD QD JD 8S 7H 8H', '9H 10H 7C 9S AC 7D', 'AS 10S QS 8C 9C 10C'], { manualProjects: true });
    let s = base;
    for (const seat of [0, 1, 2, 3] as Seat[]) {
      s = { ...s, turn: seat };
      if (seat < 2) s = applyAction(s, { type: 'declareKind', seat, kind: 'sira' });
      s = applyAction(s, { type: 'play', seat, card: playableCardsFor(s, seat)[0] });
    }
    const first = ((s.dealer + 1) % 4) as Seat; // الأسبق من بعد الموزع
    const other = (first === 0 ? 1 : first === 1 ? 0 : null) as Seat | null;
    if (other !== null) {
      // صاحب الدور في اللفة الثانية هو الثاني (مو الأسبق): ما يفرش لأن الأسبق من بعد الموزع له الأولوية
      expect(canShowProject({ ...s, turn: other }, other)).toBe(false);
      expect(canShowProject({ ...s, turn: first }, first)).toBe(true);
    }
  });
});
