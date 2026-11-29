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

  it('الاستسلام', () => {
    const s = e.apply(newChess([0, 1]), 1, { op: 'button', id: 'resign' }, Math.random, names).state;
    expect(s.result).toMatchObject({ winner: 0 });
  });
});
