import { describe, expect, it } from 'vitest';
import { oldKonkanWords } from './old-app';
import { CARD_ENGINES } from '../../shared/cards';

describe('كلام الكنكان للنسخة القديمة', () => {
  it('يرجّع «تنزيل» ويشيل «أول نزول 51»', () => {
    const e = CARD_ENGINES.konkan;
    let rng = 1; const r = () => ((rng = (rng * 16807) % 2147483647) / 2147483647);
    const g = e.newGame(r, [0, 1, 2], ['أ', 'ب', 'ج'], { open: 51 });
    const start = oldKonkanWords(JSON.stringify(g.events));
    expect(start).not.toContain('أول نزول');
    expect(start).toContain('بدأ الكنكان بين 3 لاعبين. يبدأ');
    const fake = JSON.stringify({ label: 'نزّل المشروع', x: [{ label: 'رجّع المشروع' }], text: 'مشروع أ، سرا', left: 'لا يوجد مشاريع على الأرض', ev: ['أ نزّل مشروع سرا', 'أ رجّع المشروع'], p: 'مشاريعك 30 من 51' });
    const out = oldKonkanWords(fake);
    expect(out).not.toMatch(/مشروع|مشاريع/);
    expect(out).toContain('"label":"نزّل المحدد"');
    expect(out).toContain('"label":"تراجع عن التنزيل"');
    expect(out).toContain('أ رجّع تنزيله');
    expect(out).toContain('تنزيلك 30 من 51');
  });
});
