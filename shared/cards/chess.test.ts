import { describe, expect, it } from 'vitest';
import { type ChessState, botMove, chessEngine as e, legalMoves, moveId, newChess } from './chess';

const names = ['أ', 'ب'];
const go = (s: ChessState, ...ids: string[]) => ids.reduce((x, id) => e.apply(x, x.seats[x.side], { op: 'button', id }, Math.random, names).state, s);
function perft(s: ChessState, d: number): number {
  if (d === 0) return 1;
  let n = 0;
  for (const m of legalMoves(s)) n += perft(go(s, moveId(m)), d - 1);
  return n;
}

describe('الشطرنج', () => {
  it('عدد الحركات الصحيح من البداية (perft 1-3: 20، 400، 8902)', () => {
    const s = newChess([0, 1]);
    expect(perft(s, 1)).toBe(20);
    expect(perft(s, 2)).toBe(400);
    expect(perft(s, 3)).toBe(8902);
  });

  it('كش مات الراعي', () => {
    const s = go(newChess([0, 1]), 'm:e2e4', 'm:e7e5', 'm:f1c4', 'm:b8c6', 'm:d1h5', 'm:g8f6', 'm:h5f7');
    expect(s.phase).toBe('over');
    expect(s.result).toMatchObject({ winner: 0, reason: 'كش مات' });
    expect(s.last!.text).toContain('كش مات');
  });

  it('التبييت القصير، والأخذ بالتجاوز، والترقية', () => {
    let s = go(newChess([0, 1]), 'm:e2e4', 'm:a7a6', 'm:g1f3', 'm:a6a5', 'm:f1e2', 'm:a5a4', 'm:e1g1');
    expect(s.board[6]).toBe('wK');
    expect(s.board[5]).toBe('wR');
    s = go(newChess([0, 1]), 'm:e2e4', 'm:a7a6', 'm:e4e5', 'm:d7d5', 'm:e5d6');
    expect(s.board[35]).toBeNull(); // جندي d5 انأخذ
    expect(s.last!.text).toContain('بالتجاوز');
    // ترقية: لوحة فيها جندي أبيض على الصف 7
    const b: (string | null)[] = Array(64).fill(null);
    b[4] = 'wK'; b[60] = 'bK'; b[48] = 'wP';
    s = { ...newChess([0, 1]), board: b, castle: { wK: false, wQ: false, bK: false, bQ: false } };
    s = go(s, 'm:a7a8n');
    expect(s.board[56]).toBe('wN');
  });

  it('ما تقدر تحرك قطعة تكشف ملكك، ولازم تغطي الكش', () => {
    // بعد e4 e5 ووزير h5: جندي f7 مثبّت على الملك
    const s = go(newChess([0, 1]), 'm:e2e4', 'm:e7e5', 'm:d1h5');
    expect(() => go(s, 'm:f7f6')).toThrow('غير مسموحة');
    // كش: e4 f6 ثم وزير h5 كش، لازم يغطي بـ g6
    const b = go(newChess([0, 1]), 'm:e2e4', 'm:f7f6', 'm:d1h5');
    expect(legalMoves(b).map(moveId)).toEqual(['m:g7g6']);
  });

  it('الجمود تعادل', () => {
    const b: (string | null)[] = Array(64).fill(null);
    b[56] = 'bK'; b[42] = 'wQ'; b[0] = 'wK'; // ملك أسود a8، وزير أبيض c6
    let s: ChessState = { ...newChess([0, 1]), board: b, castle: { wK: false, wQ: false, bK: false, bQ: false } };
    s = go(s, 'm:c6b6');
    expect(s.phase).toBe('over');
    expect(s.result!.winner).toBeNull();
  });

  it('الروبوت بالمستويات الثلاثة يلعب حركة مسموحة، والصعب ياخذ الوزير المكشوف', () => {
    for (const level of [1, 2, 3]) {
      const s = newChess([0, 1], level);
      const m = botMove(s)!;
      expect(legalMoves(s).some((x) => moveId(x) === moveId(m))).toBe(true);
    }
    // الأبيض يقدر ياخذ وزير بدون مقابل
    const b: (string | null)[] = Array(64).fill(null);
    b[0] = 'wR'; b[4] = 'wK'; b[60] = 'bK'; b[56] = 'bQ'; b[55] = 'bP';
    for (const level of [2, 3]) {
      const s: ChessState = { ...newChess([0, 1], level), board: b, castle: { wK: false, wQ: false, bK: false, bQ: false } };
      expect(moveId(botMove(s)!)).toBe('m:a1a8');
    }
  });

  it('التعادل بالاتفاق: عرض وقبول ورفض، واللعب كأنه رفض', () => {
    const press = (s: ChessState, seat: number, id: string) => e.apply(s, seat, { op: 'button', id }, Math.random, names);
    const ids = (s: ChessState, seat: number) => e.ui(s, seat, names).buttons.map((b) => b.id);
    const s = newChess([0, 1]);
    expect(ids(s, 0)).toEqual(['resign', 'draw']);
    const o = press(s, 0, 'draw').state;
    expect(ids(o, 0)).toEqual(['resign']);
    expect(ids(o, 1)).toEqual(['resign', 'drawYes', 'drawNo']);
    expect(() => press(o, 0, 'drawYes')).toThrow('ما فيه عرض');
    const y = press(o, 1, 'drawYes').state;
    expect(y.result).toEqual({ winner: null, reason: 'تعادل باتفاق اللاعبين' });
    const n = press(o, 1, 'drawNo').state;
    expect(n.phase).toBe('playing');
    expect(() => press(n, 0, 'draw')).toThrow('عرضت التعادل');
    // العرض يبقى بعد نقلة صاحبه، ونقلة الخصم ترفضه، وبعدها يقدر يعرض من جديد
    const a = go(o, 'm:e2e4');
    expect(ids(a, 1)).toContain('drawYes');
    const r = e.apply(a, 1, { op: 'button', id: 'm:e7e5' }, Math.random, names);
    expect(r.events).toContain('ب ما قبل التعادل');
    expect(ids(r.state, 0)).toEqual(['resign', 'draw']);
  });

  it('الروبوت: يرفض التعادل في البداية، ويقبله لو وضعه خاسر', () => {
    const s = go(e.apply(newChess([0, 1]), 0, { op: 'button', id: 'draw' }, Math.random, names).state, 'm:e2e4');
    expect(e.bot(s, 1, Math.random)).toEqual({ op: 'button', id: 'drawNo' });
    const board = s.board.map((p) => (p === 'bQ' ? null : p));
    expect(e.bot({ ...s, board }, 1, Math.random)).toEqual({ op: 'button', id: 'drawYes' });
  });

  it('تعادل: فيلة على نفس لون المربعات، وتكرار الوضع ٣ مرات من بعد نقلة جندي مربعين', () => {
    const b: (string | null)[] = Array(64).fill(null);
    b[4] = 'wK'; b[60] = 'bK'; b[2] = 'wB'; b[61] = 'bB'; b[9] = 'bN';
    const base = { ...newChess([0, 1]), castle: { wK: false, wQ: false, bK: false, bQ: false } };
    expect(go({ ...base, board: b }, 'm:c1b2').result?.reason).toContain('القطع ما تكفي');
    const b2 = b.map((p, i) => (i === 61 ? null : i === 58 ? 'bB' : p)); // فيل على اللون الثاني: تكمل
    expect(go({ ...base, board: b2 }, 'm:c1b2').phase).toBe('playing');
    const t = go(newChess([0, 1]), 'm:e2e4', 'm:g8f6', 'm:g1f3', 'm:f6g8', 'm:f3g1', 'm:g8f6', 'm:g1f3', 'm:f6g8', 'm:f3g1');
    expect(t.result?.reason).toContain('تكرر نفس الوضع');
  });

  it('الاستسلام', () => {
    const s = e.apply(newChess([0, 1]), 1, { op: 'button', id: 'resign' }, Math.random, names).state;
    expect(s.result).toMatchObject({ winner: 0 });
  });
});
