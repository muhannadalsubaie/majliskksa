// التحقق من مشتريات العملات من المتجر نفسه قبل إضافة أي عملة:
//  • Google Play: واجهة Google Play Developer API بحساب الخدمة (يُمنح صلاحية في Play Console)،
//    ثم "استهلاك" الشراء من الخادم حتى يمكن شراء الباقة مرة أخرى
//  • App Store: واجهة App Store Server API بمفتاح In-App Purchase من App Store Connect
// كل عملية تُسجَّل مرة واحدة فقط (purchases/{المعرّف}) فلا تتكرر الإضافة أبداً.
import { SignJWT, decodeJwt, importPKCS8 } from 'jose';
import { COIN_PACKS } from '../../shared/economy';
import { PRO_GIFT_ID, PRO_SUB_ID } from '../../shared/pro';
import type { Env } from './env';
import { accessToken, describeServiceAccount, parseServiceAccount } from './firestore';

const PACKAGE = 'com.majlisk.app';
const PLAY_SCOPE = 'https://www.googleapis.com/auth/androidpublisher';
/** حساب الخدمة المربوط بـ Play Console (نفسه اللي يرفع التطبيق)، وإلا حساب Firebase */
const playOk = (env: Env) => !!env.PLAY_SERVICE_ACCOUNT && env.PLAY_SERVICE_ACCOUNT.includes('PRIVATE KEY') && env.PLAY_SERVICE_ACCOUNT.includes('client_email');
const accountDomain = (raw: string) => { try { return (parseServiceAccount(raw).client_email ?? '').replace(/^[^@]*/, '…'); } catch { return '?'; } };
const playAccount = (env: Env) => (playOk(env) ? env.PLAY_SERVICE_ACCOUNT! : env.FIREBASE_SERVICE_ACCOUNT);

export interface VerifiedPurchase { id: string; productId: string; coins: number; accountToken: string }

export const packCoins = (productId: string) => COIN_PACKS.find((p) => p.id === productId)?.coins ?? 0;

/** يتحقق من شراء Google Play ويرجع بياناته، أو يرمي سبب الرفض */
/** المنتجات اللي تنشرى مرة وحدة: باقات العملات وهدية الباقة الاحترافية */
const oneTime = (productId: string) => packCoins(productId) > 0 || productId === PRO_GIFT_ID;

export async function verifyGoogle(env: Env, productId: string, purchaseToken: string): Promise<VerifiedPurchase> {
  if (!oneTime(productId)) throw new Error('unknown-product');
  const token = await accessToken(playAccount(env), PLAY_SCOPE).catch((e: Error) => {
    throw new Error(`${e.message} [${playOk(env) ? 'play' : 'firebase'} ${describeServiceAccount(playAccount(env))}]`);
  });
  const url = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE}/purchases/products/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`play-${res.status} (${playOk(env) ? 'play' : 'firebase'} ${accountDomain(playAccount(env))}) ${(await res.text().catch(() => '')).slice(0, 200)}`);
  const p = (await res.json()) as { purchaseState?: number; orderId?: string; obfuscatedExternalAccountId?: string; productId?: string };
  if (p.purchaseState !== 0) throw new Error('not-purchased'); // 0 = مدفوع، 1 = ملغى، 2 = معلّق
  // الباقة اللي انشرت فعلاً (من رد Google) لازم تطابق اللي قالها التطبيق، وإلا يقدر يشتري الأرخص ويطلب عملات الأغلى
  if (p.productId && p.productId !== productId) throw new Error(`product-mismatch ${p.productId}≠${productId}`);
  return { id: `play:${p.orderId ?? purchaseToken.slice(0, 80)}`, productId, coins: packCoins(productId), accountToken: p.obfuscatedExternalAccountId ?? '' };
}

/** بعد إضافة العملات: استهلاك الشراء في Google Play (يؤكده ويسمح بشراء الباقة مجدداً) */
export async function consumeGoogle(env: Env, productId: string, purchaseToken: string): Promise<void> {
  const token = await accessToken(playAccount(env), PLAY_SCOPE);
  const url = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE}/purchases/products/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}:consume`;
  const res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok && res.status !== 400) throw new Error(`play-consume-${res.status}`); // 400 = مستهلك مسبقاً
}

/** توكن App Store Server API (صالح 20 دقيقة) */
async function appleToken(env: Env): Promise<string> {
  if (!env.APPSTORE_IAP_KEY || !env.APPSTORE_IAP_KEY_ID || !env.APPSTORE_IAP_ISSUER_ID) throw new Error('apple-not-configured');
  const key = await importPKCS8(env.APPSTORE_IAP_KEY.replace(/\\n/g, '\n'), 'ES256');
  return new SignJWT({ bid: PACKAGE })
    .setProtectedHeader({ alg: 'ES256', kid: env.APPSTORE_IAP_KEY_ID, typ: 'JWT' })
    .setIssuer(env.APPSTORE_IAP_ISSUER_ID)
    .setAudience('appstoreconnect-v1')
    .setIssuedAt()
    .setExpirationTime('20m')
    .sign(key);
}

/**
 * يتحقق من شراء App Store بسؤال Apple مباشرة عن رقم العملية (الإنتاج ثم بيئة الاختبار لـ TestFlight).
 * الرد يأتي من Apple عبر اتصال آمن، فنقرأ محتواه دون حاجة للتحقق من سلسلة الشهادات.
 */
export async function verifyApple(env: Env, transactionId: string, allowSandbox = false): Promise<VerifiedPurchase> {
  if (!/^\d{1,30}$/.test(transactionId)) throw new Error('bad-transaction');
  const jwt = await appleToken(env);
  for (const host of ['api.storekit.itunes.apple.com', 'api.storekit-sandbox.itunes.apple.com']) {
    const res = await fetch(`https://${host}/inApps/v1/transactions/${transactionId}`, { headers: { Authorization: `Bearer ${jwt}` } });
    if (res.status === 404) continue;
    // شراء تجريبي (TestFlight): مجاني على اللاعب، فما ننقبله إلا وقت مراجعة أبل أو لحساب المطوّر
    if (host.includes('sandbox') && !allowSandbox) throw new Error('sandbox-disabled');
    if (!res.ok) throw new Error(`apple-${res.status}`);
    const { signedTransactionInfo } = (await res.json()) as { signedTransactionInfo: string };
    const t = decodeJwt(signedTransactionInfo) as { bundleId?: string; productId?: string; revocationDate?: number; appAccountToken?: string; transactionId?: string };
    if (t.bundleId !== PACKAGE) throw new Error('wrong-app');
    if (t.revocationDate) throw new Error('revoked');
    // منع التكرار برقم العملية من رد Apple نفسه (مو اللي أرسله التطبيق): «123» و«0123» عملية وحدة
    const storeId = String(t.transactionId ?? '');
    const canon = (x: string) => x.replace(/^0+(?=\d)/, '');
    if (!/^\d{1,30}$/.test(storeId) || canon(storeId) !== canon(transactionId)) throw new Error('transaction-mismatch');
    const productId = String(t.productId ?? '');
    if (!oneTime(productId)) throw new Error('unknown-product');
    return { id: `apple:${canon(storeId)}`, productId, coins: packCoins(productId), accountToken: t.appAccountToken ?? '' };
  }
  throw new Error('apple-not-found');
}

/** معرّف ثابت (بصيغة UUID) مشتق من حساب اللاعب — يُرفق بالشراء ليرتبط بصاحبه */
export async function accountTokenFor(uid: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`majlisk:${uid}`))).slice(0, 16);
  h[6] = (h[6] & 0x0f) | 0x50; // الإصدار 5
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = Array.from(h, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

/** اشتراك الباقة الاحترافية بعد التحقق من المتجر: متى ينتهي، ولمين */
export interface VerifiedSub { id: string; until: number; accountToken: string }

/**
 * يتحقق من اشتراك Google Play (Subscriptions v2) ويرجع تاريخ نهايته، ويؤكده (وإلا يرجّع Google المبلغ بعد 3 أيام).
 * الاشتراك الملغى يبقى صالح لين نهاية المدة المدفوعة.
 */
export async function verifyGoogleSub(env: Env, purchaseToken: string): Promise<VerifiedSub> {
  const token = await accessToken(playAccount(env), PLAY_SCOPE);
  const base = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE}/purchases`;
  const res = await fetch(`${base}/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`play-sub-${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}`);
  const p = (await res.json()) as {
    subscriptionState?: string; acknowledgementState?: string; latestOrderId?: string;
    lineItems?: { productId?: string; expiryTime?: string }[];
    externalAccountIdentifiers?: { obfuscatedExternalAccountId?: string };
  };
  const item = (p.lineItems ?? []).find((l) => l.productId === PRO_SUB_ID);
  if (!item) throw new Error('unknown-product');
  const ok = ['SUBSCRIPTION_STATE_ACTIVE', 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD', 'SUBSCRIPTION_STATE_CANCELED'];
  const until = ok.includes(p.subscriptionState ?? '') ? Date.parse(item.expiryTime ?? '') || 0 : 0;
  if (until > 0 && p.acknowledgementState === 'ACKNOWLEDGEMENT_STATE_PENDING') {
    await fetch(`${base}/subscriptions/${PRO_SUB_ID}/tokens/${encodeURIComponent(purchaseToken)}:acknowledge`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } })
      .catch((e) => console.error('sub acknowledge', e));
  }
  return { id: `play-sub:${purchaseToken.slice(0, 80)}`, until, accountToken: p.externalAccountIdentifiers?.obfuscatedExternalAccountId ?? '' };
}

/** يتحقق من اشتراك App Store: آخر حالة للاشتراك (بعد أي تجديد) برقم أي عملية منه */
export async function verifyAppleSub(env: Env, transactionId: string, allowSandbox = false): Promise<VerifiedSub> {
  if (!/^\d{1,30}$/.test(transactionId)) throw new Error('bad-transaction');
  const jwt = await appleToken(env);
  for (const host of ['api.storekit.itunes.apple.com', 'api.storekit-sandbox.itunes.apple.com']) {
    const res = await fetch(`https://${host}/inApps/v1/subscriptions/${transactionId}`, { headers: { Authorization: `Bearer ${jwt}` } });
    if (res.status === 404) continue;
    if (host.includes('sandbox') && !allowSandbox) throw new Error('sandbox-disabled');
    if (!res.ok) throw new Error(`apple-sub-${res.status}`);
    const body = (await res.json()) as { bundleId?: string; data?: { lastTransactions?: { status?: number; originalTransactionId?: string; signedTransactionInfo?: string }[] }[] };
    if (body.bundleId !== PACKAGE) throw new Error('wrong-app');
    for (const last of (body.data ?? []).flatMap((d) => d.lastTransactions ?? [])) {
      if (!last.signedTransactionInfo) continue;
      const t = decodeJwt(last.signedTransactionInfo) as { productId?: string; expiresDate?: number; revocationDate?: number; appAccountToken?: string };
      if (t.productId !== PRO_SUB_ID) continue;
      // 1 = شغال، 3 = إعادة محاولة الدفع، 4 = مهلة الدفع؛ 2 = انتهى، 5 = مسترجع
      const active = (last.status === 1 || last.status === 3 || last.status === 4) && !t.revocationDate;
      return { id: `apple-sub:${last.originalTransactionId ?? transactionId}`, until: active ? Number(t.expiresDate ?? 0) : 0, accountToken: t.appAccountToken ?? '' };
    }
    throw new Error('unknown-product');
  }
  throw new Error('apple-not-found');
}
