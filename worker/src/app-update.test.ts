import { describe, expect, it } from 'vitest';
import { older, parseUpdate, screenFor } from './app-update';

const must = parseUpdate({ screen: { mode: 'must', min: '2.0.12', on: 'all', text: 'حدّث' } }, 5)!;

describe('تنبيهات التحديث', () => {
  it('ترتيب النسخ بالأرقام', () => {
    expect(older('2.0.9', '2.0.10')).toBe(true);
    expect(older('2.0.10', '2.0.9')).toBe(false);
    expect(older('2.0.12', '2.0.12')).toBe(false);
    expect(older('2.1', '2.0.12')).toBe(false);
  });
  it('مطفية: ما يطلع شي لأي نسخة', () => {
    expect(screenFor({}, 'ios', '2.0.1')).toBeNull();
    expect(parseUpdate({}, 1)).toEqual({});
  });
  it('تطلع للأقدم بس، وبرابط متجره', () => {
    expect(screenFor(must, 'ios', '2.0.11')).toMatchObject({ mode: 'must', url: expect.stringContaining('apple') });
    expect(screenFor(must, 'android', '2.0.11')?.url).toContain('play.google');
    expect(screenFor(must, 'ios', '2.0.12')).toBeNull();
    expect(screenFor(must, 'ios', '2.0.13')).toBeNull();
  });
  it('المطور ما تنقفل عليه', () => expect(screenFor(must, 'ios', '2.0.11', true)?.mode).toBe('later'));
  it('جهاز واحد بس', () => {
    const u = parseUpdate({ screen: { mode: 'later', min: '2.0.12', on: 'ios', text: 'x' } }, 1)!;
    expect(screenFor(u, 'android', '2.0.11')).toBeNull();
    expect(screenFor(u, 'ios', '2.0.11')?.mode).toBe('later');
  });
  it('إرسال ناقص ينرفض', () => {
    expect(parseUpdate({ screen: { mode: 'must', min: '', text: 'x' } }, 1)).toBeUndefined();
    expect(parseUpdate({ screen: { mode: 'must', min: '2.0.12', text: ' ' } }, 1)).toBeUndefined();
  });
});
