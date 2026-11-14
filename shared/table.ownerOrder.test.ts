import { describe, expect, it } from 'vitest';
import { newTable, join, leave, type TableData } from './table';

describe('انتقال الملكية بالأقدمية', () => {
  it('لو غادر المالك تروح للأقدم دخولاً بعده، ثم اللي بعده', () => {
    let t: TableData = newTable('x'.repeat(64), { uid: 'u0', username: 'a' }, false, 0);
    for (const i of [1, 2, 3, 4, 5]) t = join(t, { uid: 'u' + i, username: 'p' + i }).table; // u4 وu5 مشاهدين
    // u1 طلع ورجع: صار الأحدث
    t = leave(t, 'u1').table;
    t = join(t, { uid: 'u1', username: 'p1' }).table;
    let r = leave(t, 'u0');
    expect(r.table.ownerUid).toBe('u2');
    r = leave(r.table, 'u2');
    expect(r.table.ownerUid).toBe('u3');
    r = leave(r.table, 'u3');
    expect(r.table.ownerUid).toBe('u4');
  });
});
