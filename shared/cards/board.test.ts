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
    // البنات ما تنكشف (وش انأكل منها): ما تطلع إلا المدبّلة
    expect(q.marks?.length ?? 0).toBe(0);
    expect(q.read).not.toContain('باقي بنت');
    expect(q.tone).toBe('purple');
    const k = trixEngine.ui(chooseContract(s0, s0.owner, 'king'), 0, names).board!;
    expect(k.marks?.[0].card.r).toBe('K');
    // الديمن ما ينكشف كم باقي منه
    const d = trixEngine.ui(chooseContract(s0, s0.owner, 'diamonds'), 0, names).board!;
    expect(d.counter).toBe('الأكلة 1 من 13');
    expect(d.read).not.toContain('الديمن الباقي');
    const t = trixEngine.ui(chooseContract(s0, s0.owner, 'trix'), 0, names).board!;
    expect(t.rows?.length).toBe(4);
    expect(t.rows![0].low).toBe('ولد');
    expect(t.read).toContain('سبيت: ما نزل');
    expect(t.read).not.toContain('ينزل بعده');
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

describe('التريكس فرق: كشف الثنينات', () => {
  const twosSeen = (twos?: boolean) => {
    const rng = seededRng(33);
    const e = CARD_ENGINES.trix;
    let s = e.newGame(rng, [0, 1, 2, 3], names, { teams: true, ...(twos === undefined ? {} : { twos }) }).state as import('./trix').TrixState;
    let seen = false;
    for (let i = 0; i < 20000 && !e.over(s); i++) {
      if (s.twos?.length) seen = true;
      const turn = e.turn(s);
      if (turn === null) { s = e.auto(s, rng, names).state as typeof s; continue; }
      s = e.apply(s, turn, e.bot(s, turn, rng)!, rng, names).state as typeof s;
    }
    return seen;
  };
  it('الافتراضي: تنكشف', () => expect(twosSeen()).toBe(true));
  it('بدون كشف: ما تنكشف أبداً', () => expect(twosSeen(false)).toBe(false));
});

describe('التريكس كمبلكس', () => {
  const play = (teams: boolean, seed: number) => {
    const rng = seededRng(seed);
    const e = CARD_ENGINES.trix;
    let s = e.newGame(rng, [0, 1, 2, 3], names, { teams, complex: true }).state as import('./trix').TrixState;
    let doubled = 0;
    for (let i = 0; i < 20000 && !e.over(s); i++) {
      const waiting = e.waiting?.(s) ?? [];
      if (waiting.length) {
        const a = e.bot(s, waiting[0], rng)!;
        if (a.op === 'button' && a.id !== 'double:done') doubled++;
        s = e.apply(s, waiting[0], a, rng, names).state as typeof s; continue;
      }
      const turn = e.turn(s);
      if (turn === null) { s = e.auto(s, rng, names).state as typeof s; continue; }
      s = e.apply(s, turn, e.bot(s, turn, rng)!, rng, names).state as typeof s;
    }
    return { s, doubled };
  };
  it('مملكة فيها عقدين، 8 توزيعات، واللعبة تخلص', () => {
    const { s } = play(false, 31);
    expect(CARD_ENGINES.trix.over(s)).toBe(true);
    expect(s.deals).toBe(8);
  });
  it('فرق مع كمبلكس تخلص والفائز فريق', () => {
    const { s } = play(true, 32);
    expect(s.deals).toBe(8);
    expect([0, 1]).toContain(s.winner);
  });
  it('الدبل: المدبلة ضعف على اللي ياكلها وصاحبها ياخذ', async () => {
    const t = await import('./trix');
    const rng = seededRng(5);
    let s = t.newTrix(rng, false, true);
    s = t.chooseContract(s, s.owner, 'complex');
    expect(s.phase === 'double' || s.phase === 'playing').toBe(true);
    // نحط يدوياً: اللاعب 0 دبّل بنت، واللاعب 1 أكلها
    const q = { id: 999, r: 'Q' as const, s: 'S' as const };
    const fake = { ...s, phase: 'playing' as const, doubles: [{ seat: 0, card: q }], taken: [[], [q], [], []], tricksWon: [0, 1, 0, 0], contract: 'complex' as const };
    const ui = t.trixEngine.ui(fake, 1, names);
    expect(ui.seats[1].note).toContain('65'); // −15 أكلة −50 بنت مدبلة
    expect(ui.seats[0].note).toContain('+25');
  });
});

describe('الدبل ما يكشف مين معه الأوراق', () => {
  it('ملاحظة «يقرر الدبل» نفسها على الأربعة، لكل لاعب ومتفرج، حتى بعد «بدون دبل»', async () => {
    const t = await import('./trix');
    for (let seed = 1; seed <= 40; seed++) {
      const base = t.newTrix(seededRng(seed));
      for (const c of ['king', 'queens', 'complex'] as const) {
        const s0 = c === 'complex' ? { ...base, complex: true } : base;
        let s = t.chooseContract(s0, s0.owner, c);
        expect(s.phase).toBe('double');
        for (const viewer of [0, 1, 2, 3, null]) {
          expect(t.trixEngine.ui(s, viewer, names).seats.map((x) => x.note)).toEqual(Array(4).fill('يقرر الدبل'));
        }
        // اللي ما معه ورقة يضغط «بدون دبل» أول: الملاحظات ما تتغير
        const holders = [0, 1, 2, 3].filter((x) => s.hands[x].some((k) => (c === 'queens' ? k.r === 'Q' : c === 'king' ? k.r === 'K' && k.s === 'H' : k.r === 'Q' || (k.r === 'K' && k.s === 'H'))));
        for (const x of [0, 1, 2, 3].filter((y) => !holders.includes(y))) s = t.doneDouble(s, x);
        if (s.phase === 'double') expect(t.trixEngine.ui(s, null, names).seats.map((x) => x.note)).toEqual(Array(4).fill('يقرر الدبل'));
        // اللي ما معه ورقة يقدر بس «بدون دبل»
        const empty = [0, 1, 2, 3].find((x) => !holders.includes(x));
        if (empty !== undefined) {
          const ui = t.trixEngine.ui(t.chooseContract(s0, s0.owner, c), empty, names);
          expect(ui.buttons.map((b) => b.id)).toEqual(['double:done']);
        }
      }
    }
  });
});

describe('الدبل في التريكس العادي', () => {
  it('شايب الهاص والبنات فيها دبل، والديمن ما فيه', async () => {
    const t = await import('./trix');
    const rng = seededRng(8);
    const s0 = t.newTrix(rng);
    const k = t.chooseContract(s0, s0.owner, 'king');
    expect(k.phase).toBe('double');
    expect(k.pendingDouble).toEqual([0, 1, 2, 3]);
    const q = t.chooseContract(s0, s0.owner, 'queens');
    expect(q.phase).toBe('double');
    expect(t.chooseContract(s0, s0.owner, 'diamonds').phase).toBe('playing');
    // اللي معه الشايب يدبله، وخصم ياكله: −150 عليه و+75 لصاحب الدبل
    const holder = [0, 1, 2, 3].find((x) => k.hands[x].some((c) => c.r === 'K' && c.s === 'H'))!;
    const kh = k.hands[holder].find((c) => c.r === 'K' && c.s === 'H')!;
    let d = t.doubleCard(k, holder, kh.id);
    for (const x of [0, 1, 2, 3]) d = t.doneDouble(d, x);
    expect(d.phase).toBe('playing');
    const other = (holder + 1) % 4;
    const fake = { ...d, taken: d.taken.map((x, i) => (i === other ? [kh] : x)) };
    const ui = t.trixEngine.ui(fake, 0, names);
    expect(ui.seats[other].note).toContain('150');
    expect(ui.seats[holder].note).toContain('+75');
  });
  it('لعبة عادية كاملة بالدبل تخلص', () => {
    const rng = seededRng(41);
    const e = CARD_ENGINES.trix;
    let s = e.newGame(rng, [0, 1, 2, 3], names, {}).state as import('./trix').TrixState;
    for (let i = 0; i < 30000 && !e.over(s); i++) {
      const w = e.waiting?.(s) ?? [];
      if (w.length) { s = e.apply(s, w[0], e.bot(s, w[0], rng)!, rng, names).state as typeof s; continue; }
      const turn = e.turn(s);
      if (turn === null) { s = e.auto(s, rng, names).state as typeof s; continue; }
      s = e.apply(s, turn, e.bot(s, turn, rng)!, rng, names).state as typeof s;
    }
    expect(e.over(s)).toBe(true);
    expect(s.deals).toBe(20);
  });
});

describe('الطرنيب: نهاية المباراة يكتبها المالك', () => {
  it('الرقم اللي كتبه يوصل للعبة، والافتراضي 31', async () => {
    const { newTable, setGameOptions, gameOptions, startAny } = await import('../table');
    const owner = { uid: 'u0', username: 'a' };
    let t = newTable('t', owner, false, 0, 'tarneeb');
    t = { ...t, seats: [0, 1, 2, 3].map((i) => ({ uid: `u${i}`, username: `p${i}`, isBot: false })) };
    expect(gameOptions(t).target).toBe(31);
    t = setGameOptions(t, { target: 61 });
    expect(gameOptions(t).target).toBe(61);
    const s = startAny(t, () => 0.3).table.cards!.state as { target: number };
    expect(s.target).toBe(61);
    expect(gameOptions(setGameOptions(t, { target: 2 })).target).toBe(5);
  });
});

describe('الكنكان: رجّع ورقة الأرض', () => {
  it('أخذ من الأرض وما قدر يستخدمها: يرجعها للأرض ويسحب من جديد', async () => {
    const { konkanEngine: e } = await import('./konkan');
    const names = ['أ', 'ب'];
    let s = e.newGame(seededRng(5), [0, 1], names).state;
    const p = s.turn;
    // أول لاعب يرمي ورقة (معه 15)، بعدها الثاني ياخذها من الأرض
    s = e.apply(s, p, { op: 'button', id: 'discard', cards: [s.hands[p][0].id] }, seededRng(1), names).state;
    const q = s.turn;
    const top = s.pile[s.pile.length - 1];
    s = e.apply(s, q, { op: 'button', id: 'draw:pile' }, seededRng(1), names).state;
    expect(e.ui(s, q, names).buttons.some((b) => b.id === 'return')).toBe(true);
    expect(() => e.apply(s, q, { op: 'button', id: 'discard', cards: [s.hands[q][0].id] }, seededRng(1), names)).toThrow('رجّعها');
    const r = e.apply(s, q, { op: 'button', id: 'return' }, seededRng(1), names);
    expect(r.state.pile[r.state.pile.length - 1].id).toBe(top.id);
    expect(r.state.step).toBe('draw');
    expect(r.state.hands[q].some((c) => c.id === top.id)).toBe(false);
    expect(r.events.join()).toContain('للأرض');
    // بعدها يسحب من السحب عادي
    expect(e.apply(r.state, q, { op: 'button', id: 'draw:stock' }, seededRng(1), names).state.step).toBe('act');
  });
});

describe('التريكس: التعادل', () => {
  it('تعادل في النهاية: جولة إضافية تركس لين ينكسر التعادل', async () => {
    const { newTrix, endDeal, trixEngine: e } = await import('./trix');
    const names = ['أ', 'ب', 'ج', 'د'];
    const s0 = newTrix(seededRng(2));
    const last = { ...s0, deals: 19, scores: [100, 100, 50, 0] };
    const t = endDeal(last, [0, 0, 0, 0]);
    expect(t.phase).toBe('dealOver');
    expect(t.tiebreak).toBe(true);
    const r = e.auto!(t, seededRng(3), names);
    expect(r.state.contract).toBe('trix');
    expect(r.state.phase).toBe('playing');
    expect(r.events.join()).toContain('جولة إضافية');
    // الجولة الإضافية كسرت التعادل: يفوز الأعلى
    const done = endDeal(r.state, [200, 50, 0, 0]);
    expect(done.phase).toBe('over');
    expect(done.winner).toBe(0);
    // فرق متعادلين
    const teams = endDeal({ ...s0, teams: true, deals: 19, scores: [100, 50, 50, 100] }, [0, 0, 0, 0]);
    expect(teams.tiebreak).toBe(true);
  });
});

describe('التريكس: أصوات شايب الهاص والبنات', () => {
  it('شايب الهاص في عقد الشايب والبنت في عقد البنات لها صوتها', async () => {
    const { cardsFx } = await import('./sfx');
    const { newTrix, chooseContract } = await import('./trix');
    let s = newTrix(seededRng(4));
    s = chooseContract(s, s.owner, 'king');
    const kh = s.hands.flat().find((c) => c.r === 'K' && c.s === 'H')!;
    const fx = cardsFx('trix', s, s, { op: 'card', id: kh.id }, 0);
    expect(fx?.keys).toContain('c-trix-king@0.2');
    let q = chooseContract(newTrix(seededRng(4)), newTrix(seededRng(4)).owner, 'queens');
    const qc = q.hands.flat().find((c) => c.r === 'Q')!;
    expect(cardsFx('trix', q, q, { op: 'card', id: qc.id }, 0)?.keys).toContain('c-trix-queen@0.2');
    void q;
  });
});

describe('التريكس: صوت فتح الولد', () => {
  it('الولد اللي يفتح صف في التركس له صوته', async () => {
    const { cardsFx } = await import('./sfx');
    const { newTrix, chooseContract } = await import('./trix');
    let s = newTrix(seededRng(6));
    s = chooseContract(s, s.owner, 'trix');
    const j = s.hands.flat().find((c) => c.r === 'J')!;
    expect(cardsFx('trix', s, s, { op: 'card', id: j.id }, 0)?.keys).toContain('c-trix-jack@0.15');
    const seven = s.hands.flat().find((c) => c.r === '7')!;
    expect(cardsFx('trix', s, s, { op: 'card', id: seven.id }, 0)?.keys).not.toContain('c-trix-jack@0.15');
  });
});

describe('التريكس: صوت اللاعب اللي يخلص', () => {
  it('كل ما خلص لاعب في التركس يشتغل الصوت', async () => {
    const { cardsFx } = await import('./sfx');
    const { newTrix, chooseContract } = await import('./trix');
    let s = newTrix(seededRng(6));
    s = chooseContract(s, s.owner, 'trix');
    const j = s.hands.flat().find((c) => c.r === 'J')!;
    const after = { ...s, finished: [0] };
    expect(cardsFx('trix', s, after, { op: 'card', id: j.id }, 0)?.keys).toContain('c-trix-finish@0.4');
    expect(cardsFx('trix', s, s, { op: 'card', id: j.id }, 0)?.keys).not.toContain('c-trix-finish@0.4');
  });
});

describe('التريكس: الهاص مفتوح في عقد الشايب', () => {
  it('صاحب الدور يقدر يبدأ بالهاص من أول الجيم', async () => {
    const { newTrix, chooseContract, legalCards } = await import('./trix');
    let s = newTrix(seededRng(8));
    s = chooseContract(s, s.owner, 'king');
    if (s.phase === 'double') s = { ...s, phase: 'playing', pendingDouble: [] };
    const hand = s.hands[s.turn];
    expect(legalCards(s, s.turn).length).toBe(hand.length);
  });
});

describe('الكنكان: ترتيب التنزيل', () => {
  it('السرا تطلع متتالية والجوكر مكان الورقة اللي يعوضها', async () => {
    const { orderMeld } = await import('./konkan');
    const c = (r: string, s: string, id: number) => ({ r, s, id }) as never;
    const hearts = [c('A', 'H', 1), c('JK', 'X', 2), c('9', 'H', 3), c('Q', 'H', 4), c('K', 'H', 5), c('10', 'H', 6)];
    expect(orderMeld(hearts).map((x: { r: string }) => x.r)).toEqual(['9', '10', 'JK', 'Q', 'K', 'A']);
    const spades = [c('JK', 'X', 7), c('7', 'S', 8), c('8', 'S', 9), c('9', 'S', 10), c('6', 'S', 11), c('10', 'S', 12)];
    expect(orderMeld(spades).map((x: { r: string }) => x.r)).toEqual(['6', '7', '8', '9', '10', 'JK']);
    const low = [c('3', 'D', 13), c('A', 'D', 14), c('2', 'D', 15)];
    expect(orderMeld(low).map((x: { r: string }) => x.r)).toEqual(['A', '2', '3']);
  });
});

describe('الكنكان: ورقة الأرض بعد التراجع', () => {
  it('أخذ من الأرض ونزّلها ثم تراجع: يرجع الإلزام وما يقدر يرمي غيرها', async () => {
    const { konkanEngine: e } = await import('./konkan');
    const names = ['أ', 'ب'];
    let s = e.newGame(seededRng(5), [0, 1], names).state;
    const p = s.turn;
    s = e.apply(s, p, { op: 'button', id: 'discard', cards: [s.hands[p][0].id] }, seededRng(1), names).state;
    const q = s.turn;
    const top = s.pile[s.pile.length - 1];
    // يد مصنوعة: ورقة الأرض مع ورقتين يكوّنون مجموعة (نفس الرقم وأنواع مختلفة)
    const suits = ['S', 'H', 'D', 'C'].filter((x) => x !== top.s);
    const mate = (k: number) => ({ id: 9000 + k, r: top.r, s: suits[k] }) as typeof top;
    s = { ...s, hands: { ...s.hands, [q]: [...s.hands[q].slice(0, 8), mate(0), mate(1)] } };
    s = e.apply(s, q, { op: 'button', id: 'draw:pile' }, seededRng(1), names).state;
    s = e.apply(s, q, { op: 'button', id: 'meld', cards: [top.id, 9000, 9001] }, seededRng(1), names).state;
    s = e.apply(s, q, { op: 'button', id: 'undo' }, seededRng(1), names).state;
    const other = s.hands[q].find((c) => c.id !== top.id)!;
    expect(() => e.apply(s, q, { op: 'button', id: 'discard', cards: [other.id] }, seededRng(1), names)).toThrow('لازم تنزّل');
    expect(() => e.apply(s, q, { op: 'button', id: 'discard', cards: [top.id] }, seededRng(1), names)).toThrow('لازم تنزّل');
  });
});

describe('الكنكان فرق', () => {
  it('الشريكين قدام بعض، النقاط تنجمع، والفرق لأربعة بس', async () => {
    const { konkanEngine: e, konkanTeamTotals, konkanPartner } = await import('./konkan');
    const names = ['أ', 'ب', 'ج', 'د'];
    expect(() => e.newGame(seededRng(1), [0, 1, 2], names.slice(0, 3), { teams: true })).toThrow();
    const r = e.newGame(seededRng(1), [0, 1, 2, 3], names, { teams: true });
    expect(r.events[0]).toContain('فريق أ وج');
    const s = r.state;
    expect(konkanPartner(s, 0)).toBe(2);
    const ui = e.ui(s, 0, names);
    expect(ui.scores.length).toBe(2);
    // جولة تنتهي: النقاط تنجمع لكل فريق
    const done = { ...s, scores: { 0: 200, 1: 100, 2: 310, 3: 50 } };
    expect(konkanTeamTotals(done)).toEqual([510, 150]);
  });

  it('لما يخلّص لاعب: تنحسب نقاطه بس، وشريكه صفر', async () => {
    const { konkanEngine: e } = await import('./konkan');
    const names = ['أ', 'ب', 'ج', 'د'];
    const s0 = e.newGame(seededRng(1), [0, 1, 2, 3], names, { teams: true }).state as import('./konkan').KonkanState;
    // اللاعب 0 معه ورقة وحدة ويرميها ويخلّص؛ الكل فاتح
    const last = s0.hands[0][0];
    const s = { ...s0, turn: 0, step: 'act' as const, took: null, pending: [], opened: { 0: true, 1: true, 2: true, 3: true }, hands: { ...s0.hands, 0: [last] } };
    const r = e.apply(s, 0, { op: 'button', id: 'discard', cards: [last.id] }, seededRng(1), names).state as import('./konkan').KonkanState;
    expect(r.lastRound!.points[0]).toBe(-30);
    expect(r.lastRound!.points[2]).toBe(0);
    expect(r.lastRound!.points[1]).toBeGreaterThan(0);
    expect(r.lastRound!.points[3]).toBeGreaterThan(0);
  });
});

describe('الكنكان: نهاية المباراة يكتبها المالك', () => {
  it('الرقم يوصل للعبة، والافتراضي 501', async () => {
    const { newTable, setGameOptions, gameOptions, startAny } = await import('../table');
    let t = newTable('t', { uid: 'u0', username: 'a' }, false, 0, 'konkan');
    t = { ...t, seats: [0, 1, 2, 3].map((i) => ({ uid: `u${i}`, username: `p${i}`, isBot: false })).concat([null, null, null] as never) };
    expect(gameOptions(t).target).toBe(501);
    t = setGameOptions(t, { target: 301 });
    expect(gameOptions(t).target).toBe(301);
    expect((startAny(t, () => 0.3).table.cards!.state as { target: number }).target).toBe(301);
  });
});

describe('الكنكان: ٥١ أو أكثر ما يتراجع', () => {
  it('تنزيل أقل من ٥١ يتراجع، و٥١ أو أكثر لا (ولا يطلع زر التراجع)', async () => {
    const { konkanEngine: e } = await import('./konkan');
    const names = ['أ', 'ب'];
    let s = e.newGame(seededRng(5), [0, 1], names).state;
    const p = s.turn;
    if (s.step === 'draw') s = e.apply(s, p, { op: 'button', id: 'draw:stock' }, seededRng(1), names).state;
    // يد مصنوعة: ثلاث مجموعات (شايب، بنت، ولد) = ٣٠ + ٣٠ + ٣٠ = ٩٠
    const set = (r: string, k: number) => ['S', 'H', 'D'].map((x, i) => ({ id: 8000 + k * 10 + i, r, s: x })) as typeof s.hands[0];
    const k = set('K', 0), q = set('Q', 1), j = set('J', 2);
    s = { ...s, hands: { ...s.hands, [p]: [...k, ...q, ...j, ...s.hands[p].slice(0, 3)] } };
    // ٣٠ بس: يتراجع عادي
    let a = e.apply(s, p, { op: 'button', id: 'meld', cards: k.map((c) => c.id) }, seededRng(1), names).state;
    expect(e.ui(a, p, names).buttons.some((b) => b.id === 'undo')).toBe(true);
    expect(() => e.apply(a, p, { op: 'button', id: 'undo' }, seededRng(1), names)).not.toThrow();
    // ٦٠: خلاص فتح
    a = e.apply(a, p, { op: 'button', id: 'meld', cards: q.map((c) => c.id) }, seededRng(1), names).state;
    expect(e.ui(a, p, names).buttons.some((b) => b.id === 'undo')).toBe(false);
    expect(() => e.apply(a, p, { op: 'button', id: 'undo' }, seededRng(1), names)).toThrow('ما تقدر تتراجع');
  });
});

describe('الكنكان: الجوكر', () => {
  const mk = (id: number, r: string, s: string) => ({ id, r, s }) as import('./deck').Card;
  const J = (id: number) => mk(id, 'JK', 'X');
  async function setup(opened = true) {
    const { konkanEngine: e } = await import('./konkan');
    const names = ['أ', 'ب'];
    let s = e.newGame(seededRng(5), [0, 1], names).state;
    const p = s.turn;
    if (s.step === 'draw') s = e.apply(s, p, { op: 'button', id: 'draw:stock' }, seededRng(1), names).state;
    // في الأرض: سرا ٥♥ جوكر ٧♥ (للخصم)، ومجموعة شياب ♠♦ وجوكر، ومجموعة بنات بدون جوكر
    const other = s.seats.find((x) => x !== p)!;
    s = {
      ...s, opened: { ...s.opened, [p]: opened },
      melds: [
        { id: 101, owner: other, kind: 'run' as const, cards: [mk(9001, '5', 'H'), J(9002), mk(9003, '7', 'H')] },
        { id: 102, owner: other, kind: 'set' as const, cards: [mk(9011, 'K', 'S'), mk(9012, 'K', 'D'), J(9013)] },
        { id: 103, owner: other, kind: 'set' as const, cards: [mk(9021, 'Q', 'S'), mk(9022, 'Q', 'D'), mk(9023, 'Q', 'H')] },
      ],
      hands: { ...s.hands, [p]: [mk(9101, '6', 'H'), mk(9102, 'K', 'H'), mk(9103, '2', 'C'), mk(9104, '9', 'S'), mk(9105, '3', 'C')] },
    };
    return { e, s, p, names };
  }
  it('يبدّل في السرا بالورقة نفسها، وفي المجموعة بالنوع الناقص', async () => {
    const { e, s, p, names } = await setup();
    const a = e.apply(s, p, { op: 'button', id: 'swap', cards: [9101] }, seededRng(1), names);
    expect(a.state.melds.find((m) => m.id === 101)!.cards.some((c) => c.id === 9101)).toBe(true);
    expect(a.state.hands[p].some((c) => c.id === 9002)).toBe(true);
    expect(a.events.join(' ')).toContain('بدّل الجوكر بـ6 هاص');
    const b = e.apply(s, p, { op: 'button', id: 'swap', cards: [9102] }, seededRng(1), names).state;
    expect(b.hands[p].some((c) => c.id === 9013)).toBe(true);
    // ورقة ما تعوّض أي جوكر
    expect(() => e.apply(s, p, { op: 'button', id: 'swap', cards: [9103] }, seededRng(1), names)).toThrow('ما تعوّض');
  });
  it('لازم يكون فاتح', async () => {
    const { e, s, p, names } = await setup(false);
    expect(() => e.apply(s, p, { op: 'button', id: 'swap', cards: [9101] }, seededRng(1), names)).toThrow('فاتح');
  });
  it('لازم ينزّل الجوكر في نفس الدور، أو يرجعه مكانه', async () => {
    const { e, s, p, names } = await setup();
    let a = e.apply(s, p, { op: 'button', id: 'swap', cards: [9101] }, seededRng(1), names).state;
    expect(() => e.apply(a, p, { op: 'button', id: 'discard', cards: [9104] }, seededRng(1), names)).toThrow('الجوكر');
    expect(e.ui(a, p, names).buttons.some((b) => b.id === 'returnJoker')).toBe(true);
    // يرجعه: الجوكر مكانه وورقته ليده
    const r = e.apply(a, p, { op: 'button', id: 'returnJoker' }, seededRng(1), names).state;
    expect(r.melds.find((m) => m.id === 101)!.cards.some((c) => c.id === 9002)).toBe(true);
    expect(r.hands[p].some((c) => c.id === 9101)).toBe(true);
    // ما يلصقه على تنزيل موجود: لازم تنزيل جديد
    expect(() => e.apply(a, p, { op: 'button', id: 'pile:meld:103', cards: [9002] }, seededRng(1), names)).toThrow('مشروع جديد');
    // تنزيل جديد فيه الجوكر (2 شريا، 3 شريا، جوكر) ويرمي عادي
    a = e.apply(a, p, { op: 'button', id: 'meld', cards: [9103, 9105, 9002] }, seededRng(1), names).state;
    expect(() => e.apply(a, p, { op: 'button', id: 'discard', cards: [9104] }, seededRng(1), names)).not.toThrow();
  });
  it('جوكر واحد بس في كل تنزيل', async () => {
    const { e, s, p, names } = await setup();
    const t = { ...s, hands: { ...s.hands, [p]: [...s.hands[p], J(9201), J(9202), mk(9203, '3', 'C')] } };
    expect(() => e.apply(t, p, { op: 'button', id: 'meld', cards: [9201, 9202, 9203] }, seededRng(1), names)).toThrow('جوكر واحد');
    // ما يلصق جوكر على تنزيل فيه جوكر
    expect(() => e.apply(t, p, { op: 'button', id: 'pile:meld:101', cards: [9201] }, seededRng(1), names)).toThrow('جوكر واحد');
  });
  it('قارئ الشاشة يقول الجوكر بدل وش', async () => {
    const { e, s, p, names } = await setup();
    const txt = e.ui(s, p, names).piles.map((x) => x.text).join(' | ');
    expect(txt).toContain('جوكر بدل 6 هاص');
    expect(txt).toContain('جوكر بدل شايب');
  });
  it('الجوكر ما ينرمى، وما ينآخذ من الأرض', async () => {
    const { e, s, p, names } = await setup();
    const t = { ...s, hands: { ...s.hands, [p]: [...s.hands[p], J(9301)] } };
    expect(() => e.apply(t, p, { op: 'button', id: 'discard', cards: [9301] }, seededRng(1), names)).toThrow('ما تقدر ترمي الجوكر');
    // جوكر قديم في الأرض (من قبل القاعدة): ما ينآخذ ولا يطلع زره
    const u = { ...s, step: 'draw' as const, pile: [...s.pile, J(9302)] };
    expect(() => e.apply(u, p, { op: 'button', id: 'draw:pile' }, seededRng(1), names)).toThrow('الجوكر من الأرض');
    expect(e.ui(u, p, names).buttons.some((b) => b.id === 'draw:pile')).toBe(false);
  });
  it('ما تفوز والجوكر آخر ورقة في يدك', async () => {
    const { e, s, p, names } = await setup();
    // يده: جوكر وورقة: ما يلصق الورقة ويخلي الجوكر لحاله
    const t = { ...s, hands: { ...s.hands, [p]: [mk(9401, 'Q', 'C'), J(9402)] } };
    expect(() => e.apply(t, p, { op: 'button', id: 'pile:meld:103', cards: [9401] }, seededRng(1), names)).toThrow('آخر ورقة');
    // ولا يخلّص بلصق الجوكر آخر شي
    const u = { ...s, hands: { ...s.hands, [p]: [J(9403)] } };
    expect(() => e.apply(u, p, { op: 'button', id: 'pile:meld:103', cards: [9403] }, seededRng(1), names)).toThrow('آخر ورقة');
    expect(() => e.apply(u, p, { op: 'button', id: 'discard', cards: [9403] }, seededRng(1), names)).toThrow('ما تقدر ترمي الجوكر');
    // يلصق الجوكر ويرمي الورقة الأخيرة (غير جوكر): يخلّص عادي
    let w = e.apply(t, p, { op: 'button', id: 'pile:meld:103', cards: [9402] }, seededRng(1), names).state;
    w = e.apply(w, p, { op: 'button', id: 'discard', cards: [9401] }, seededRng(1), names).state;
    expect(w.lastRound?.winner).toBe(p);
  });
});

describe('التريكس فرق: كشف رقم ٢ أول التركس', () => {
  it('ينعلن مين معه ٢ وينكشف في الواجهة، وفي الفردي لا', async () => {
    const { trixEngine: e } = await import('./trix');
    const names = ['أ', 'ب', 'ج', 'د'];
    for (const teams of [true, false]) {
      const s = e.newGame(seededRng(4), [0, 1, 2, 3], names, { teams }).state;
      const r = e.apply(s, s.owner, { op: 'button', id: 'contract:trix' }, seededRng(1), names);
      const ui = e.ui(r.state, 0, names);
      if (teams) {
        expect(r.events.join(' ')).toMatch(/عنده 2 /);
        expect(ui.reveal?.items.length).toBeGreaterThan(0);
        // كل ورقة ٢ (أربع) مكشوفة
        expect(ui.reveal!.items.map((x) => x.text).join(' و').split(' و').length).toBe(4);
      } else {
        expect(r.events.join(' ')).not.toMatch(/عنده 2 /);
        expect(ui.reveal).toBeUndefined();
      }
    }
  });
});

describe('الكنكان: صوت باقي ٣ / ٢ / ١', () => {
  it('لما تنقص أوراق اللاعب لـ٣ أو ٢ أو ١ يشتغل صوتها، وما يشتغل لما تزيد أو لعدد ثاني', async () => {
    const { cardsFx } = await import('./sfx');
    const { newKonkan } = await import('./konkan');
    const s = newKonkan(seededRng(4), [0, 1]);
    const withHand = (n: number) => ({ ...s, hands: { ...s.hands, 0: s.hands[0].slice(0, n) } });
    const act = { op: 'button' as const, id: 'discard' };
    expect(cardsFx('konkan', withHand(4), withHand(3), act, 0)?.keys).toContain('c-konkan-3@0.6');
    expect(cardsFx('konkan', withHand(5), withHand(2), { op: 'button', id: 'meld' }, 0)?.keys).toContain('c-konkan-2@0.6');
    expect(cardsFx('konkan', withHand(2), withHand(1), act, 0)?.keys).toContain('c-konkan-1@0.6');
    expect(cardsFx('konkan', withHand(2), withHand(3), { op: 'button', id: 'draw:stock' }, 0)?.keys.join()).not.toContain('c-konkan');
    expect(cardsFx('konkan', withHand(6), withHand(5), act, 0)?.keys.join()).not.toContain('c-konkan');
  });
});
