// التحقق من مكافآت إعلانات AdMob من جهة الخادم (SSV):
// Google تستدعي رابطنا بعد مشاهدة الإعلان كاملاً، مع توقيع ECDSA نتحقق منه بمفاتيحها العامة.
// https://developers.google.com/admob/android/ssv

const KEYS_URL = 'https://www.gstatic.com/admob/reward/verifier-keys.json';
let keyCache: { at: number; keys: Map<string, CryptoKey> } | null = null;

function b64ToBytes(b64: string): Uint8Array {
  const norm = b64.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(norm + '='.repeat((4 - (norm.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/** توقيع DER (ASN.1) → صيغة r||s الخام التي يتطلبها WebCrypto */
export function derToRaw(der: Uint8Array): Uint8Array {
  let i = 2; // 0x30 len
  if (der[1] & 0x80) i += der[1] & 0x7f;
  const read = () => {
    if (der[i] !== 0x02) throw new Error('bad-der');
    const len = der[i + 1];
    let v = der.slice(i + 2, i + 2 + len);
    i += 2 + len;
    while (v.length > 32 && v[0] === 0) v = v.slice(1);
    const out = new Uint8Array(32);
    out.set(v, 32 - v.length);
    return out;
  };
  const r = read();
  const s = read();
  const raw = new Uint8Array(64);
  raw.set(r, 0);
  raw.set(s, 32);
  return raw;
}

async function googleKeys(fresh = false): Promise<Map<string, CryptoKey>> {
  if (!fresh && keyCache && Date.now() - keyCache.at < 12 * 3600_000) return keyCache.keys;
  const res = await fetch(KEYS_URL);
  if (!res.ok) throw new Error(`keys ${res.status}`);
  const data = (await res.json()) as { keys: { keyId: number; base64: string }[] };
  const keys = new Map<string, CryptoKey>();
  for (const k of data.keys) {
    keys.set(String(k.keyId), await crypto.subtle.importKey('spki', b64ToBytes(k.base64), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']));
  }
  keyCache = { at: Date.now(), keys };
  return keys;
}

export interface SsvReward { userId: string; transactionId: string; amount: number; adUnit: string; timestamp: number }

/** يفك نص الاستعلام (المفكوك ترميزه أصلاً) لحقول؛ null لو تكرر حقل */
function parseSigned(text: string, decoded: boolean): Map<string, string> | null {
  const out = new Map<string, string>();
  for (const part of text.split('&')) {
    if (!part) continue;
    const eq = part.indexOf('=');
    const k = eq < 0 ? part : part.slice(0, eq);
    let v = eq < 0 ? '' : part.slice(eq + 1);
    if (!decoded) { try { v = decodeURIComponent(v.replace(/\+/g, ' ')); } catch { return null; } }
    if (out.has(k)) return null;
    out.set(k, v);
  }
  return out;
}

/**
 * يتحقق من رابط SSV. يرجع بيانات المكافأة إن كان التوقيع صحيحاً، وإلا null.
 * كل الحقول تُقرأ من النص الموقّع نفسه فقط، والرابط لازم ينتهي بـ signature ثم key_id (ما يُقبل شي بعدها)،
 * وإلا يقدر أحد يضيف user_id أو ad_unit خارج التوقيع، أو يخفي حقول موقّعة بترميز %26.
 * `keys` قابلة للحقن في الاختبارات.
 */
export async function verifySsv(url: URL, keys?: Map<string, CryptoKey>, onReject?: (reason: string) => void): Promise<SsvReward | null> {
  const reject = (reason: string) => { onReject?.(reason); return null; };
  const query = url.search.slice(1);
  const m = /^(.+)&signature=([A-Za-z0-9_\-+/=%]+)&key_id=(\d+)$/.exec(query);
  if (!m) return reject(query.includes('&signature=') ? 'bad-shape' : 'no-signature');
  const [, signed, signatureRaw, keyId] = m;
  let signature = signatureRaw;
  try { signature = decodeURIComponent(signatureRaw); } catch { return reject('bad-signature-encoding'); }
  // Google توقّع نص الاستعلام بعد فك ترميز %XX (كما في مكتبتها Tink: URI.getQuery)،
  // فنجرب النص كما هو ثم مفكوك الترميز، ونقرأ الحقول من النص اللي نجح توقيعه
  let decodedText: string | null = null;
  try { decodedText = decodeURIComponent(signed); } catch { /* يبقى الخام بس */ }
  const candidates: { text: string; decoded: boolean }[] = [{ text: signed, decoded: false }];
  if (decodedText !== null && decodedText !== signed) candidates.push({ text: decodedText, decoded: true });
  // مفتاح جديد لم نره بعد (Google تدوّر مفاتيحها): نعيد تحميل القائمة مرة
  let key = (keys ?? (await googleKeys())).get(keyId);
  if (!key && !keys) key = (await googleKeys(true)).get(keyId);
  if (!key) return reject(`unknown-key:${keyId}`);
  let verified: { text: string; decoded: boolean } | null = null;
  try {
    const sig = derToRaw(b64ToBytes(signature));
    for (const c of candidates) {
      if (await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, sig, new TextEncoder().encode(c.text))) { verified = c; break; }
    }
  } catch (e) {
    return reject(`verify-error:${(e as Error).message}`);
  }
  if (!verified) return reject('bad-signature');
  const f = parseSigned(verified.text, verified.decoded);
  if (!f) return reject('duplicate-field');
  return {
    userId: f.get('user_id') ?? '',
    transactionId: f.get('transaction_id') ?? '',
    amount: Number(f.get('reward_amount') ?? 0),
    adUnit: f.get('ad_unit') ?? '',
    timestamp: Number(f.get('timestamp') ?? 0),
  };
}

/** فحوص المكافأة بعد التوقيع: وحدة إعلان من تطبيقنا بالضبط، ووقت حديث، ورقم عملية موجود. يرجع سبب الرفض أو null */
export function ssvRewardProblem(r: SsvReward, units: string[], now = Date.now()): string | null {
  if (!units.some((u) => u.split('/').pop() === r.adUnit)) return 'wrong-ad-unit';
  if (!r.timestamp || r.timestamp < now - 60 * 60_000 || r.timestamp > now + 10 * 60_000) return 'stale';
  if (!r.transactionId) return 'no-transaction';
  return null;
}
