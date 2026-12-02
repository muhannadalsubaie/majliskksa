import { afterEach, describe, expect, it, vi } from 'vitest';
import { COIN_PACKS } from '../../shared/economy';
import { PRO_GIFT_ID } from '../../shared/pro';
import type { Env } from './env';
import * as fs from './firestore';
import { exportPKCS8, generateKeyPair } from 'jose';
import { accountTokenFor, packCoins, verifyApple, verifyGoogle } from './purchases';

it('derives a stable UUID per account for linking purchases', async () => {
  const a = await accountTokenFor('uid-1');
  expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  expect(await accountTokenFor('uid-1')).toBe(a);
  expect(await accountTokenFor('uid-2')).not.toBe(a);
});

it('knows the coins in each pack and nothing else', () => {
  expect(COIN_PACKS.map((p) => [p.id, packCoins(p.id)])).toEqual([['coins_20', 20], ['coins_70', 70], ['coins_190', 190], ['coins_550', 550]]);
  expect(packCoins('coins_9999')).toBe(0);
});

describe('verifyGoogle: الباقة من رد Google', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  const stub = (body: Record<string, unknown>) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status: 200 })));
  const env = { PLAY_SERVICE_ACCOUNT: '', FIREBASE_SERVICE_ACCOUNT: '{}' } as unknown as Env;

  it('يرفض لو الباقة المشتراة غير اللي قالها التطبيق', async () => {
    vi.spyOn(fs, 'accessToken').mockResolvedValue('tok');
    stub({ purchaseState: 0, orderId: 'GPA.1', productId: 'coins_20' });
    await expect(verifyGoogle(env, 'coins_550', 'token')).rejects.toThrow('product-mismatch');
    await expect(verifyGoogle(env, PRO_GIFT_ID, 'token')).rejects.toThrow('product-mismatch');
  });

  it('يقبل الباقة المطابقة (أو لو الرد ما فيه اسم الباقة)', async () => {
    vi.spyOn(fs, 'accessToken').mockResolvedValue('tok');
    stub({ purchaseState: 0, orderId: 'GPA.2', productId: 'coins_550' });
    expect(await verifyGoogle(env, 'coins_550', 'token')).toMatchObject({ id: 'play:GPA.2', coins: 550 });
    stub({ purchaseState: 0, orderId: 'GPA.3' });
    expect(await verifyGoogle(env, 'coins_20', 'token')).toMatchObject({ id: 'play:GPA.3', coins: 20 });
  });
});

describe('verifyApple: منع التكرار برقم Apple', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  const signed = (claims: Record<string, unknown>) => `${b64({ alg: 'ES256' })}.${b64(claims)}.sig`;
  const appleEnv = async () => {
    const { privateKey } = await generateKeyPair('ES256', { extractable: true });
    return { APPSTORE_IAP_KEY: await exportPKCS8(privateKey), APPSTORE_IAP_KEY_ID: 'K', APPSTORE_IAP_ISSUER_ID: 'I' } as unknown as Env;
  };
  const stub = (transactionId: string) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
    signedTransactionInfo: signed({ bundleId: 'com.majlisk.app', productId: 'coins_20', transactionId }),
  }), { status: 200 })));

  it('«123» و«0123» يعطون نفس المفتاح (ما ينحسب الشراء مرتين)', async () => {
    const env = await appleEnv();
    stub('123');
    const a = await verifyApple(env, '123');
    const b = await verifyApple(env, '0123');
    expect(a.id).toBe('apple:123');
    expect(b.id).toBe(a.id);
  });

  it('يرفض لو رقم العملية في رد Apple غير المطلوب', async () => {
    const env = await appleEnv();
    stub('999');
    await expect(verifyApple(env, '123')).rejects.toThrow('transaction-mismatch');
  });
});
