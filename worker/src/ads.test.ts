import { expect, it } from 'vitest';
import { ssvRewardProblem, verifySsv } from './ads';

/** توقيع خام r||s → DER (كما ترسله Google) */
function rawToDer(raw: Uint8Array): Uint8Array {
  const int = (b: Uint8Array) => {
    let v = b;
    while (v.length > 1 && v[0] === 0 && !(v[1] & 0x80)) v = v.slice(1);
    if (v[0] & 0x80) v = Uint8Array.from([0, ...v]);
    return [0x02, v.length, ...v];
  };
  const body = [...int(raw.slice(0, 32)), ...int(raw.slice(32))];
  return Uint8Array.from([0x30, body.length, ...body]);
}
const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

it('verifies a correctly signed SSV callback and rejects tampering', async () => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const keys = new Map([['42', pair.publicKey]]);
  const q = 'ad_network=5450213213286189855&ad_unit=1234&reward_amount=2&reward_item=coins&timestamp=1700000000000&transaction_id=tx1&user_id=uid-123';
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, new TextEncoder().encode(q)));
  const url = new URL(`https://x/api/ads/ssv?${q}&signature=${b64url(rawToDer(sig))}&key_id=42`);
  expect(await verifySsv(url, keys)).toEqual({ userId: 'uid-123', transactionId: 'tx1', amount: 2, adUnit: '1234', timestamp: 1700000000000 });

  const forged = new URL(url.toString().replace('user_id=uid-123', 'user_id=attacker'));
  expect(await verifySsv(forged, keys)).toBeNull();
  expect(await verifySsv(new URL(url.toString().replace('key_id=42', 'key_id=7')), keys)).toBeNull();
});

it('accepts callbacks whose signed content is the percent-decoded query (e.g. Arabic reward item)', async () => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const keys = new Map([['42', pair.publicKey]]);
  const decoded = 'ad_network=5450213213286189855&ad_unit=1234&reward_amount=2&reward_item=عملة&timestamp=1700000000000&transaction_id=tx2&user_id=uid-9';
  const encoded = decoded.replace('عملة', encodeURIComponent('عملة'));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, new TextEncoder().encode(decoded)));
  const url = new URL(`https://x/api/ads/ssv?${encoded}&signature=${b64url(rawToDer(sig))}&key_id=42`);
  expect(await verifySsv(url, keys)).toEqual({ userId: 'uid-9', transactionId: 'tx2', amount: 2, adUnit: '1234', timestamp: 1700000000000 });
});

async function signedUrl(content: string) {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const keys = new Map([['42', pair.publicKey]]);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, new TextEncoder().encode(content)));
  return { keys, tail: `&signature=${b64url(rawToDer(sig))}&key_id=42` };
}

it('rejects any parameter appended after signature/key_id', async () => {
  const q = 'ad_network=1&ad_unit=1111&reward_amount=2&reward_item=c&timestamp=1700000000000&transaction_id=tx3';
  const { keys, tail } = await signedUrl(q);
  expect(await verifySsv(new URL(`https://x/api/ads/ssv?${q}${tail}`), keys)).toMatchObject({ userId: '' });
  for (const extra of ['&user_id=victim', '&ad_unit=9350713079&user_id=victim']) {
    expect(await verifySsv(new URL(`https://x/api/ads/ssv?${q}${tail}${extra}`), keys)).toBeNull();
  }
});

it('fields hidden with %26 inside the signed part are read from the signed text, not the raw URL', async () => {
  const decoded = 'ad_network=1&ad_unit=1111&reward_amount=2&reward_item=c&timestamp=1500000000000&transaction_id=tx4&user_id=own';
  const { keys, tail } = await signedUrl(decoded);
  const hidden = 'ad_network=1%26ad_unit%3D1111&reward_amount=2&reward_item=c%26timestamp%3D1500000000000&transaction_id=tx4%26user_id%3Down';
  const r = await verifySsv(new URL(`https://x/api/ads/ssv?${hidden}${tail}`), keys);
  // التوقيع صحيح (على النص المفكوك)، لكن الحقول هي الموقّعة فعلاً: وحدة إعلان غريبة ووقت قديم
  expect(r).toMatchObject({ userId: 'own', adUnit: '1111', timestamp: 1500000000000 });
  expect(ssvRewardProblem(r!, ['ca-app-pub-1/9350713079'])).toBe('wrong-ad-unit');
});

it('reward checks: exact ad unit, fresh timestamp, transaction id required', () => {
  const now = 1_800_000_000_000;
  const ok = { userId: 'u', transactionId: 't', amount: 1, adUnit: '9350713079', timestamp: now - 1000 };
  const units = ['ca-app-pub-1/9350713079'];
  expect(ssvRewardProblem(ok, units, now)).toBeNull();
  expect(ssvRewardProblem({ ...ok, adUnit: '' }, units, now)).toBe('wrong-ad-unit');
  expect(ssvRewardProblem({ ...ok, adUnit: '713079' }, units, now)).toBe('wrong-ad-unit');
  expect(ssvRewardProblem({ ...ok, timestamp: 0 }, units, now)).toBe('stale');
  expect(ssvRewardProblem({ ...ok, timestamp: now - 2 * 3600_000 }, units, now)).toBe('stale');
  expect(ssvRewardProblem({ ...ok, transactionId: '' }, units, now)).toBe('no-transaction');
});
