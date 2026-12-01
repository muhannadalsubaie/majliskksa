import { describe, expect, it } from 'vitest';

describe('الكتم الصوتي ومالك الطاولة', () => {
  it('المكتوم لو صار مالك ينفك كتمه، والمالك ما ينكتم', async () => {
    const { newTable, setVoiceBlocked, isVoiceBlocked, voiceBlockedOf } = await import('./table');
    let t = newTable('t', { uid: 'u0', username: 'أ' }, false, 0);
    t = { ...t, spectators: [{ uid: 'u1', username: 'ب' }] } as typeof t;
    t = setVoiceBlocked(t, 'u1', true);
    expect(isVoiceBlocked(t, 'u1')).toBe(true);
    t = { ...t, ownerUid: 'u1' };
    expect(isVoiceBlocked(t, 'u1')).toBe(false);
    expect(voiceBlockedOf(t)).not.toContain('u1');
  });
});
