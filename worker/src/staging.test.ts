import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { Firestore } from './firestore';
import { sendPush } from './push';
import { blockedInStaging, coll, configureStaging, inStagingList } from './staging';

// حساب خدمة وهمي بمفتاح حقيقي (التوقيع يشتغل)، وكل طلبات الشبكة نلقطها بدل ما تطلع
let sa = '';
beforeAll(async () => {
  const k = (await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const der = new Uint8Array((await crypto.subtle.exportKey('pkcs8', k.privateKey)) as ArrayBuffer);
  const b64 = btoa(String.fromCharCode(...der)).replace(/(.{64})/g, '$1\n');
  sa = JSON.stringify({ client_email: 'x@y.iam.gserviceaccount.com', private_key: `-----BEGIN PRIVATE KEY-----\n${b64}\n-----END PRIVATE KEY-----\n`, project_id: 'p' });
});

function capture() {
  const calls: { url: string; method: string }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), method: init?.method ?? 'GET' });
    if (String(url).includes('oauth2')) return new Response(JSON.stringify({ access_token: 't', expires_in: 3600 }));
    return new Response(JSON.stringify({ fields: { coins: { integerValue: '50' }, username: { stringValue: 'abc' } }, updateTime: 'x' }));
  }));
  return calls;
}
afterEach(() => { vi.unstubAllGlobals(); configureStaging({ STAGING: '0' }); });

it('staging never writes to shared Firestore collections and never touches coins', async () => {
  configureStaging({ STAGING: '1' });
  const calls = capture();
  const db = new Firestore('p', sa);
  await db.update('users', 'u1', { lang: 'ar' });
  await db.set('users', 'u1', { a: 1 });
  await db.remove('usernames', 'abc');
  expect(await db.createIfMissing('gifts', 'g', { uid: 'u1' })).toBe(false);
  expect(await db.canPay('u1', 1_000_000)).toBe(true);
  expect(await db.charge('u1', 100)).toBe(false);
  expect(await db.adjustCoins('u1', -30)).toBe(50);   // returns the real balance, unchanged
  const writes = calls.filter((c) => !c.url.includes('oauth2') && c.method !== 'GET');
  expect(writes).toEqual([]);
});

it('staging tables go to stg_tables, never to the public tables list', async () => {
  configureStaging({ STAGING: '1' });
  const calls = capture();
  const db = new Firestore('p', sa);
  await db.set('tables', 'abc', { players: 2 });
  await db.remove('tables', 'abc');
  await db.set('pinnedTables', 'abc', { players: 2 });
  await db.listIds('tables');
  const fs = calls.filter((c) => c.url.includes('firestore'));
  expect(fs.length).toBe(4);
  for (const c of fs) expect(c.url).toMatch(/\/documents\/stg_(tables|pinnedTables)/);
  expect(coll('users')).toBe('users');
});

it('main server is unchanged', async () => {
  configureStaging({ STAGING: '0' });
  const calls = capture();
  await new Firestore('p', sa).set('tables', 'abc', { players: 2 });
  expect(calls.find((c) => c.url.includes('firestore'))!.url).toMatch(/\/documents\/tables\/abc/);
});

it('staging sends no push notifications', async () => {
  configureStaging({ STAGING: '1' });
  const calls = capture();
  expect(await sendPush('p', sa, ['tok'], { title: 'a', body: 'b', data: {} })).toEqual([]);
  expect(calls).toEqual([]);
});

it('staging blocks money and account paths; list matching', () => {
  configureStaging({ STAGING: '1' });
  for (const p of ['/purchases/verify', '/gift/verify', '/ads/test-reward', '/me/delete', '/admin/app-version']) expect(blockedInStaging(p)).toBe(true);
  expect(blockedInStaging('/tables/create')).toBe(false);
  configureStaging({ STAGING: '0' });
  expect(blockedInStaging('/purchases/verify')).toBe(false);
  expect(inStagingList(' Abc , def', 'abc')).toBe(true);
  expect(inStagingList('', 'abc')).toBe(false);
  expect(inStagingList('abc', '')).toBe(false);
});
