import { sendPush } from './push';
import { configureStaging, STAGING, STAGING_API, MAIN_API, blockedInStaging, inStagingList, stagingAllowed } from './staging';
import { asLang, giftPush, invitePush, supportPush } from '../../shared/pushI18n';
import { COINS, EVERYONE_GIFT, ONE_TIME_GIFTS, MAX_ADS_PER_DAY } from '../../shared/economy';
import { cleanTableTitle, cleanUsername, usernameKey, validateUsername } from '../../shared/username';
import { hasBadWord } from '../../shared/badwords';
import { dayOfMonth, medalOf, monthKey, prevMonthKey } from '../../shared/stats';
import { ensureChampions, monthName } from './stats';
import { QUICK_GEN } from '../../shared/quick';
import { isVersion, older, parseUpdate, screenFor } from './app-update';
import { type GameKind, type GameVariant, BETA_KINDS, NEW_KINDS, minGen, GAME_NAMES, VARIANTS } from '../../shared/games';
import { isBetaUser } from '../../shared/cards';
import { isUnlimited, verifyToken, verifyUser } from './auth';
import type { Env } from './env';
import { Firestore, deleteAuthUser, parseServiceAccount } from './firestore';
import { healUsername } from './username-heal';
import { ssvRewardProblem, verifySsv } from './ads';
import type { VoiceRequest } from './voice-room';
import { type VerifiedPurchase, type VerifiedSub, accountTokenFor, consumeGoogle, verifyApple, verifyAppleSub, verifyGoogle, verifyGoogleSub } from './purchases';
import { BAN_DAYS, BAN_TYPES, type BanType, banMessage } from '../../shared/ban';
import { SUPPORT_USERNAMES, isReservedUsername, PRO_FREE_MONTH_ID, PRO_3M_ID, PRO_3M_MS, PRO_GIFT_ID, PRO_OPEN, extendGift, isPro, proUntilOf } from '../../shared/pro';

/** تغيير اسم المستخدم: مرة كل ستة أشهر (١٨٢ يوم) */
const RENAME_EVERY_MS = 182 * 24 * 3600 * 1000;

export { TableRoom } from './table-room';
export { UserHub } from './user-hub';
import { SUPPORT_REPLY_MAX_CHARS } from './user-hub';
export { VoiceRoom } from './voice-room';
export { Presence } from './presence';
export { TourRoom } from './tour-room';
import { notesFor, publicNote } from './notes';
import { tourPublic } from './tour-room';
import { cleanSpec, tourGone, INSTANT_CANCEL_MS, monthOf, OPEN_MAX, TOUR_MAX, TOUR_MIN, TOURS_MAX_MONTH, TOURS_PER_MONTH, tourPrice, type Tour } from '../../shared/tour';
import { pushTo } from './stats';

/** إطارات الصورة بالترتيب، وعدد ألوان الاسم */
const LOOK_FRAMES = ['bronze', 'silver', 'gold', 'crown'];
const LOOK_COLORS = 7;


const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...CORS } });

/** وحدات الإعلانات بمكافأة في تطبيقاتنا (أندرويد والآيفون): مكافأة من أي وحدة ثانية ما تنقبل */
const REWARDED_UNITS = ['ca-app-pub-4779146366215281/9350713079', 'ca-app-pub-4779146366215281/7054564670'];

/** آخر نسخة مرفوعة قبل ما ينتقل رقم النسخة للخادم (تتحدث بعدها تلقائي من أدوات الرفع) */
const APP_VERSION_SEED = { android: 10224, ios: 1249 };

/** قائمة الطاولات الجديدة (للنسخة الجديدة على الخادم العام) محفوظة لحظياً */
let newTablesCache: { at: number; rows: Record<string, string | number | boolean>[] } = { at: 0, rows: [] };

export default {
  /** تنظيف دوري: إزالة الطاولات المغلقة/المهجورة من قائمة الانضمام */
  async scheduled(_event: ScheduledController, env: Env): Promise<void> {
    configureStaging(env);
    const db = new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT);
    for (const coll of STAGING ? ['tables'] : ['tables', 'newTables']) {
      const ids = await db.listIds(coll);
      for (const id of ids) {
        if (!/^[0-9a-f]{64}$/.test(id)) { await db.remove(coll, id); continue; }
        const alive = await env.TABLES.get(env.TABLES.idFromString(id)).checkAlive().catch(() => false);
        if (!alive) await db.remove(coll, id);
      }
    }
  },

  async fetch(request: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
    configureStaging(env);
    try {
      return await handle(request, env, ctx);
    } catch (e) {
      // رسالة الخطأ فقط (بدون أي أسرار) لتسهيل التشخيص
      console.error(e);
      return json({ error: 'server', detail: String((e as Error).message ?? e).slice(0, 300) }, 500);
    }
  },
};

/** حذف حساب نهائياً: الملف، اسم المستخدم، الأصدقاء، وحساب الدخول. false = تعذّر حذف حساب الدخول */
async function deleteAccount(env: Env, db: Firestore, uid: string): Promise<boolean> {
  const hub = (u: string) => env.HUBS.get(env.HUBS.idFromName(u));
  const profile = await db.get('users', uid);
  const username = String(profile?.username ?? '');
  // طلبات الصداقة اللي أرسلها تنشال من عند أصحابها، وتذاكر الدعم تنحذف (قبل ما ينمسح مركزه)
  const sent = await hub(uid).sentRequests().catch(() => [] as string[]);
  await Promise.all(sent.map((u) => hub(u).removeRequest(uid).catch(() => {})));
  await env.HUBS.get(env.HUBS.idFromName('__support__')).supportDeleteByUid(uid).catch(() => {});
  // بيانات جهازه تنحذف معه (العقوبة السارية فيها أجهزته وتبقى لين تخلص)
  await env.PRESENCE.get(env.PRESENCE.idFromName('global')).seenForget(uid).catch(() => {});
  const friends = await hub(uid).wipe();
  await Promise.all(friends.map((f) => hub(f).removeFriend(uid).catch(() => {})));
  // حساب الدخول أول: لو فشل حذفه يبقى ملفه واسمه محجوز له (كان الاسم ينفك وحسابه باقي، فياخذه غيره)
  try {
    await deleteAuthUser(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT, uid);
  } catch (e) {
    console.error('delete auth user', e);
    return false;
  }
  await db.remove('users', uid);
  // اسم المستخدم يتحرر آخر شي، بعد ما انحذف الحساب فعلاً
  if (username) {
    const key = usernameKey(username);
    const entry = await db.get('usernames', key);
    if (entry?.uid === uid) await db.remove('usernames', key);
  }
  return true;
}

async function handle(request: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return json({ error: 'not-found' }, 404);
    const pathname = url.pathname.slice(4); // إزالة البادئة /api

    // الصورة الشخصية لأي لاعب (عامة مثل اسمه): تظهر في الملف الشخصي والطاولة
    const avatarMatch = pathname.match(/^\/avatar\/([A-Za-z0-9_-]{1,128})$/);
    if (avatarMatch && request.method === 'GET') {
      if (STAGING) return Response.redirect(`${MAIN_API}/avatar/${avatarMatch[1]}${url.search}`, 302);
      const a = await env.HUBS.get(env.HUBS.idFromName(avatarMatch[1])).getAvatar();
      if (!a) return new Response(null, { status: 404, headers: { ...CORS, 'Cache-Control': 'public, max-age=60' } });
      return new Response(a.data, { headers: { ...CORS, 'Content-Type': a.type, 'Cache-Control': 'public, max-age=60', ETag: `"${a.at}"` } });
    }

    if (pathname === '/health') {
      // فحص اتصال الخادم بقاعدة البيانات (بدون كشف أي بيانات)
      const db = new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT ?? '');
      let firestore = 'ok';
      try { await db.get('usernames', 'healthcheck'); } catch (e) { firestore = String((e as Error).message).slice(0, 300); }
      return json({ ok: true, firestore, hasServiceAccount: Boolean(env.FIREBASE_SERVICE_ACCOUNT) });
    }

    // فحص توفر اسم المستخدم (متاح قبل إنشاء الحساب، لذلك بدون تسجيل دخول)
    // تشخيص: التطبيق لقى نفسه مطلّع (بدون ما يضغط اللاعب «تسجيل الخروج») يرسل السبب لسجل التشخيص.
    // بدون أي بيانات شخصية: أول ٦ حروف من رقم الجوال، ونوع الخطأ بس
    if (pathname === '/diag/auth' && request.method === 'POST') {
      const b = (await request.json().catch(() => ({}))) as { device?: unknown; what?: unknown; detail?: unknown };
      const clean = (x: unknown, n: number) => String(x ?? '').replace(/\s+/g, ' ').slice(0, n);
      const line = `دخول ضاع: جوال ${clean(b.device, 6)} ${clean(b.what, 40)} ${clean(b.detail, 120)}`;
      // سجل مستقل: الرابط مفتوح بدون دخول، فلو كتب في __slow__ يقدر أي أحد يمسح أسطر الخادم الحقيقية (السجل آخر ٤٠٠ سطر بس)
      await env.HUBS.get(env.HUBS.idFromName('__diag_auth__')).appendNote(`${new Date().toISOString()} ${line}`).catch(() => {});
      return json({ ok: true });
    }

    if (pathname === '/username/available' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as { username?: unknown };
      const raw = typeof body.username === 'string' ? body.username : '';
      const invalid = validateUsername(raw);
      if (invalid) return json({ available: false, error: invalid });
      if (isReservedUsername(raw, usernameKey)) return json({ available: false, error: 'taken' });
      const db = new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT);
      const existing = await db.get('usernames', usernameKey(raw));
      return json({ available: !existing, error: existing ? 'taken' : undefined });
    }

    const devAuth = env.DEV_AUTH === '1';
    // الخادم التجريبي: مسارات الفلوس والحسابات مقفلة، والدخول بس للحسابات المسموحة
    if (blockedInStaging(pathname)) return json({ error: 'staging' }, 403);
    const nameOf = async (uid: string) => String((await new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT).get('users', uid))?.username ?? '');
    const stagingDenied = async (uid: string) => STAGING && !(await stagingAllowed(env, uid, nameOf));

    // اتصال مباشر بالطاولة (WebSocket) — التوكن في الرابط لأن المتصفح لا يرسل ترويسات هنا
    const wsMatch = pathname.match(/^\/tables\/([0-9a-f]{64})\/ws$/);
    if (wsMatch) {
      const wsUser = await verifyToken(url.searchParams.get('token') ?? '', env.FIREBASE_PROJECT_ID, devAuth);
      if (!wsUser) return json({ error: 'unauthenticated' }, 401);
      if (await stagingDenied(wsUser.uid)) return json({ error: 'staging' }, 403);
      const stub = env.TABLES.get(env.TABLES.idFromString(wsMatch[1]));
      if (!(await stub.isMember(wsUser.uid))) return json({ error: 'not-a-member' }, 403);
      const headers = new Headers(request.headers);
      headers.set('X-Uid', wsUser.uid);
      return stub.fetch(new Request(request, { headers }));
    }

    // مكافأة إعلان: Google تستدعي هذا الرابط (موقّعاً) بعد مشاهدة الإعلان كاملاً
    // آخر نسخة من التطبيق في المتجر (التطبيق يطلع «تحديث جديد» لو نسخته أقدم). مفتوح بدون دخول
    if (pathname === '/app/version' && request.method === 'GET') {
      const v = await env.HUBS.get(env.HUBS.idFromName('__appVersion__')).appVersion();
      return json({
        android: { build: v.android ?? APP_VERSION_SEED.android, url: 'https://play.google.com/store/apps/details?id=com.majlisk.app' },
        ios: { build: v.ios ?? APP_VERSION_SEED.ios, url: 'itms-beta://' },
      });
    }
    // أدوات الرفع في GitHub تحدّث رقم آخر نسخة (برمز Google لحساب الخدمة: Firebase أو Google Play)
    if (pathname === '/admin/app-version' && request.method === 'POST') {
      const token = (request.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
      const info = token ? (await (await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`)).json().catch(() => ({}))) as { email?: string } : {};
      const emails = [env.FIREBASE_SERVICE_ACCOUNT, env.PLAY_SERVICE_ACCOUNT].map((j) => { try { return parseServiceAccount(j ?? '').client_email; } catch { return ''; } }).filter(Boolean);
      if (!info.email || !emails.includes(info.email)) return json({ error: 'forbidden' }, 403);
      const b = (await request.json().catch(() => ({}))) as { platform?: unknown; build?: unknown };
      const build = Number(b.build);
      if ((b.platform !== 'android' && b.platform !== 'ios') || !Number.isInteger(build) || build <= 0) return json({ error: 'bad-request' }, 400);
      await env.HUBS.get(env.HUBS.idFromName('__appVersion__')).setAppVersion(b.platform, build);
      return json({ ok: true });
    }

    // صفحات التشخيص للإدارة بس (كانت مفتوحة لأي أحد وتكشف أسماء وأخطاء داخلية)
    const adminOnly = ['/voice-status', '/tables/slow', '/purchases/status', '/ads/ssv-status'];
    if (adminOnly.includes(pathname)) {
      const token = (request.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
      const info = token ? (await (await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`)).json().catch(() => ({}))) as { email?: string } : {};
      const sa = (() => { try { return parseServiceAccount(env.FIREBASE_SERVICE_ACCOUNT ?? ''); } catch { return { client_email: '' }; } })();
      if (!info.email || info.email !== sa.client_email) return json({ error: 'forbidden' }, 403);
    }
    if (pathname === '/voice-status') {
      return json({ lastError: await env.HUBS.get(env.HUBS.idFromName('__voice__')).getNote() });
    }

    // آخر سبب رفض لتحقق شراء (بدون أي بيانات شخصية) — للتشخيص
    // تشخيص: آخر طلبات أخّرت حركات اللعب (بدون بيانات شخصية)
    if (pathname === '/tables/slow') {
      // الأحدث أول
      const lines = async (name: string) => (await env.HUBS.get(env.HUBS.idFromName(name)).getNote()).split('\n').filter(Boolean).reverse();
      // log: أسطر الخادم، authLog: «دخول ضاع» اللي يرسلها التطبيق (مفتوحة بدون دخول، فتنحفظ لحالها)
      return json({ log: await lines('__slow__'), authLog: await lines('__diag_auth__') });
    }

    if (pathname === '/purchases/status') {
      return json({ lastError: await env.HUBS.get(env.HUBS.idFromName('__purchase__')).getNote() });
    }

    if (pathname === '/ads/ssv-status') {
      return json({ lastRejection: await env.HUBS.get(env.HUBS.idFromName('__ssv__')).getNote() });
    }

    if (pathname === '/ads/ssv') {
      let reason = '';
      const reward = await verifySsv(url, undefined, (r) => { reason = r; }).catch((e) => { reason = `error:${(e as Error).message}`; return null; });
      if (!reward) {
        console.log('ssv rejected', reason, url.search.replace(/signature=[^&]*/, 'signature=…'));
        // آخر سبب رفض (بدون بيانات المستخدم) للتشخيص عبر /api/ads/ssv-status
        await env.HUBS.get(env.HUBS.idFromName('__ssv__')).setNote(`${new Date().toISOString()} ${reason}`);
        return json({ error: 'invalid', reason }, 400);
      }
      // طلب "التحقق من الرابط" في لوحة AdMob يأتي موقّعاً بلا معرّف مستخدم: نقبله دون مكافأة
      if (!reward.userId) return json({ ok: true, verdict: 'no-user' });
      // الإعلان لازم يكون من وحدات تطبيقنا بالضبط، والرابط جديد، وكلها من النص الموقّع (مو من الرابط كامل)
      const problem = ssvRewardProblem(reward, REWARDED_UNITS);
      if (problem) {
        await env.HUBS.get(env.HUBS.idFromName('__ssv__')).setNote(`${new Date().toISOString()} ${problem}`);
        return json({ ok: true, verdict: problem });
      }
      // نفس الإعلان ما ينصرف لأكثر من لاعب: رقم العملية يُحجز مرة وحدة للكل (ساعتين تكفي، الأقدم مرفوض أصلاً)
      if (!(await env.HUBS.get(env.HUBS.idFromName('__ssv_tx__')).claimOnce(reward.transactionId, 2 * 3600_000))) {
        return json({ ok: true, verdict: 'duplicate' });
      }
      const verdict = await env.HUBS.get(env.HUBS.idFromName(reward.userId)).claimAdReward(reward.transactionId, MAX_ADS_PER_DAY);
      if (verdict === 'ok') {
        try {
          await new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT).adjustCoins(reward.userId, COINS.watchAdReward);
        } catch {
          return json({ ok: true, verdict: 'no-profile' }); // مستخدم غير موجود (مثل اختبار اللوحة بمعرّف وهمي)
        }
      }
      return json({ ok: true, verdict }); // نرد 200 دائماً حتى لا تعيد Google المحاولة
    }

    // اتصال التطبيق بمركز اللاعب (الأصدقاء والحالة والدعوات)
    if (pathname === '/me/ws') {
      const me = await verifyToken(url.searchParams.get('token') ?? '', env.FIREBASE_PROJECT_ID, devAuth);
      if (!me) return json({ error: 'unauthenticated' }, 401);
      if (await stagingDenied(me.uid)) return json({ error: 'staging' }, 403);
      // المركز يعرف صاحبه (عشان يبلغ عدد المتصلين لما يدخل ويطلع)
      const inner = new Request(request);
      inner.headers.set('X-Uid', me.uid);
      // رقم الجوال (للتسجيل من جوال واحد بس)
      inner.headers.set('X-Device', (url.searchParams.get('device') ?? '').slice(0, 64));
      // حظر المطوّر: نحفظ جهازه (ورقم الجهاز الثابت hw لو أرسله التطبيق)، ولو الجوال محظور ينحظر هالحساب بعد. الـIP معلومة بس
      const presence = env.PRESENCE.get(env.PRESENCE.idFromName('global'));
      const ip = (request.headers.get('CF-Connecting-IP') ?? '').slice(0, 64);
      const ids = [url.searchParams.get('hw') ?? '', url.searchParams.get('device') ?? ''].map((x) => x.slice(0, 64)).filter((x) => x.length > 3);
      const seen = (async () => {
        const devices = (ids.length ? ids : ['']).map((d) => (d ? `d:${d}` : ''));
        let hit = false;
        for (const d of devices) if (await presence.banSeen(me.uid, d, ip)) hit = true;
        if (!hit) return;
        // الجوال محظور: لو هذا حساب المطوّر (جرّب الحظر على حساب ثاني في نفس جواله) ما ينحظر، وإلا ينضاف للحظر
        // المطور بإيميله بس (مو باسمه)
        const dev = await isUnlimited(me, env.UNLIMITED_EMAIL_SHA256);
        if (dev) await presence.banForget(me.uid); else await presence.banSpread(me.uid, devices.filter(Boolean));
      })().catch(() => {});
      if (ctx) ctx.waitUntil(seen);
      return env.HUBS.get(env.HUBS.idFromName(me.uid)).fetch(inner);
    }

    // المتصلون في التطبيق كله: عددهم يوصل على طول، وأسماؤهم عند الطلب
    if (pathname === '/presence/ws') {
      const me = await verifyToken(url.searchParams.get('token') ?? '', env.FIREBASE_PROJECT_ID, devAuth);
      if (!me) return json({ error: 'unauthenticated' }, 401);
      if (await stagingDenied(me.uid)) return json({ error: 'staging' }, 403);
      // الاسم من ملفه (ما نصدّق اسم يرسله التطبيق)
      let name = '';
      try { name = String((await new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT).get('users', me.uid))?.username ?? ''); } catch { /* بدون اسم: ينحسب بس ما يطلع في القائمة */ }
      const inner = new URL('https://presence/ws');
      // المشترك اللي أخفى ظهوره: ينحسب في عدد المتصلين، بس ما يطلع في قائمتهم
      const hidden = await env.HUBS.get(env.HUBS.idFromName(me.uid)).isHidden().catch(() => false);
      inner.searchParams.set('uid', me.uid);
      inner.searchParams.set('name', name);
      if (hidden) inner.searchParams.set('hidden', '1');
      return env.PRESENCE.get(env.PRESENCE.idFromName('global')).fetch(new Request(inner, request));
    }

    // ───── إدارة (من GitHub Actions فقط): الدخول برمز Google لحساب الخدمة نفسه ─────
    // سجل اللعب الشامل: limit = عدد الأسطر، q = نص (رمز الطاولة t=xxxx، أو «تعليق»، أو وقت مثل 2026-11-14T11:2)
    if (pathname === '/admin/gamelog' && request.method === 'POST') {
      const token = (request.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
      const info = token ? (await (await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`)).json().catch(() => ({}))) as { email?: string } : {};
      const sa = (() => { try { return parseServiceAccount(env.FIREBASE_SERVICE_ACCOUNT ?? ''); } catch { return { client_email: '' }; } })();
      if (!info.email || info.email !== sa.client_email) return json({ error: 'forbidden' }, 403);
      const b = (await request.json().catch(() => ({}))) as { limit?: number; q?: string };
      const lines = await env.HUBS.get(env.HUBS.idFromName('__game__')).logRead(Math.min(Number(b.limit) || 500, 5000), String(b.q ?? ''));
      return json({ lines });
    }
    // فحص/تصفير حالة مركز لاعب واحد بالاسم (من GitHub Actions بحساب الخدمة): reset=true يصفّر الحالة العابرة بس
    if (pathname === '/admin/player-hub' && request.method === 'POST') {
      const token = (request.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
      const info = token ? (await (await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`).then((r) => r.json()).catch(() => ({}))) as { email?: string }) : {};
      const sa = (() => { try { return parseServiceAccount(env.FIREBASE_SERVICE_ACCOUNT ?? ''); } catch { return { client_email: '' }; } })();
      if (!info.email || info.email !== sa.client_email) return json({ error: 'forbidden' }, 403);
      const b = (await request.json().catch(() => ({}))) as { username?: string; reset?: boolean };
      const name = String(b.username ?? '').trim();
      if (!name) return json({ error: 'no-username' }, 400);
      const entry = await new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT).get('usernames', usernameKey(name));
      if (!entry?.uid) return json({ error: 'not-found' }, 404);
      const hub = env.HUBS.get(env.HUBS.idFromName(String(entry.uid)));
      return json(b.reset ? await hub.adminResetTransient() : await hub.adminInspect());
    }
    // حذف حساب بطلب صاحبه لو ما يقدر يفتح التطبيق (من GitHub Actions بحساب الخدمة). لازم الاسم وبداية رقم الحساب يتطابقون
    if (pathname === '/admin/delete-account' && request.method === 'POST') {
      const token = (request.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
      const info = token ? (await (await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`)).json().catch(() => ({}))) as { email?: string } : {};
      const sa = (() => { try { return parseServiceAccount(env.FIREBASE_SERVICE_ACCOUNT ?? ''); } catch { return { client_email: '' }; } })();
      if (STAGING || !info.email || info.email !== sa.client_email) return json({ error: 'forbidden' }, 403);
      const b = (await request.json().catch(() => ({}))) as { username?: string; uidStart?: string; confirm?: boolean };
      const name = String(b.username ?? '').trim(), start = String(b.uidStart ?? '');
      if (!name || start.length < 4) return json({ error: 'bad-request' }, 400);
      const db = new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT);
      const uid = String((await db.get('usernames', usernameKey(name)))?.uid ?? '');
      const profile = uid ? await db.get('users', uid) : null;
      if (!uid || !uid.startsWith(start) || usernameKey(String(profile?.username ?? '')) !== usernameKey(name)) return json({ error: 'no-match' }, 404);
      if (b.confirm !== true) return json({ ok: true, found: true, username: String(profile?.username) });
      return (await deleteAccount(env, db, uid)) ? json({ ok: true, deleted: true }) : json({ error: 'auth-delete-failed' }, 500);
    }
    // إشعار لمجموعة مستخدمين (من GitHub Actions بحساب الخدمة): كل واحد بلغته، ويوصله حتى لو التطبيق مقفل.
    // announce = إعلان داخل التطبيق كمان (للي فاتحين التطبيق الحين واللي يفتحونه بعدين)
    if (pathname === '/admin/push-batch' && request.method === 'POST') {
      const token = (request.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
      const info = token ? (await (await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`)).json().catch(() => ({}))) as { email?: string } : {};
      const sa = (() => { try { return parseServiceAccount(env.FIREBASE_SERVICE_ACCOUNT ?? ''); } catch { return { client_email: '' }; } })();
      if (!info.email || info.email !== sa.client_email) return json({ error: 'forbidden' }, 403);
      const b = (await request.json().catch(() => ({}))) as { uids?: unknown; msgs?: Record<string, { title?: string; body?: string }>; type?: string; announce?: string; dropNote?: string };
      // حذف إعلان قديم من صفحة التنبيهات (بجزء من نصه)
      if (typeof b.dropNote === 'string' && b.dropNote.trim().length >= 10) {
        return json({ ok: true, dropped: await env.HUBS.get(env.HUBS.idFromName('__public__')).dropDevNotes(b.dropNote.trim()) });
      }
      if (typeof b.announce === 'string' && b.announce.trim()) {
        const a = { id: Date.now(), text: b.announce.trim().slice(0, 1000) };
        await env.HUBS.get(env.HUBS.idFromName('__announce__')).setAnnounce(a);
        await env.PRESENCE.get(env.PRESENCE.idFromName('global')).announce(a).catch(() => {});
        await publicNote(env, { kind: 'dev', text: a.text }).catch(() => {});
      }
      const uids = Array.isArray(b.uids) ? b.uids.filter((u): u is string => typeof u === 'string').slice(0, 100) : [];
      const db = new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT);
      let sent = 0, none = 0;
      for (const uid of uids) {
        const tokens = await env.HUBS.get(env.HUBS.idFromName(uid)).pushTokens().catch(() => [] as string[]);
        if (!tokens.length) { none++; continue; }
        const lang = asLang((await db.get('users', uid).catch(() => null))?.lang);
        const m = b.msgs?.[lang] ?? b.msgs?.ar;
        if (!m?.title || !m.body) continue;
        const dead = await sendPush(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT ?? '', tokens, { title: m.title, body: m.body, data: { type: b.type ?? 'notice' } }).catch(() => [] as string[]);
        await env.HUBS.get(env.HUBS.idFromName(uid)).removePushTokens(dead).catch(() => {});
        sent++;
      }
      return json({ ok: true, sent, none });
    }
    if (pathname === '/admin/rename' && request.method === 'POST') {
      const token = (request.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
      const info = token ? (await (await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`)).json().catch(() => ({}))) as { email?: string } : {};
      const sa = (() => { try { return parseServiceAccount(env.FIREBASE_SERVICE_ACCOUNT ?? ''); } catch { return { client_email: '' }; } })();
      if (!info.email || info.email !== sa.client_email) return json({ error: 'forbidden' }, 403);
      const b = (await request.json().catch(() => ({}))) as { from?: string; to?: string };
      const from = String(b.from ?? ''), to = String(b.to ?? '');
      const invalid = validateUsername(to);
      if (invalid) return json({ error: invalid }, 400);
      const db = new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT);
      const oldKey = usernameKey(from), newKey = usernameKey(to);
      const entry = await db.get('usernames', oldKey);
      if (!entry?.uid) return json({ error: 'not-found' }, 404);
      const uid = String(entry.uid);
      const username = cleanUsername(to);
      if (newKey !== oldKey && !(await db.createIfMissing('usernames', newKey, { uid, username, createdAt: new Date() }))) {
        const holder = await db.get('usernames', newKey);
        if (holder?.uid !== uid) return json({ error: 'taken' }, 409);
      }
      await db.update('users', uid, { username });
      if (newKey !== oldKey) await db.remove('usernames', oldKey);
      else await db.update('usernames', newKey, { username });
      const hubOf = (id: string) => env.HUBS.get(env.HUBS.idFromName(id));
      const friends = await hubOf(uid).friendIds();
      for (const f of friends) await hubOf(f).renameFriend(uid, username);
      await env.PRESENCE.get(env.PRESENCE.idFromName('global')).rename(uid, username).catch(() => {});
      return json({ ok: true, friendsUpdated: friends.length });
    }

    const user = await verifyUser(request, env.FIREBASE_PROJECT_ID, devAuth);
    // جيل التطبيق (X-App-Gen): 3 من 2.0.10 (البلياردو)، و2 لنسخة الألعاب الجديدة والبطولات، والقديمة ما ترسل شي
    const gen = Number(request.headers.get('X-App-Gen') ?? 0) || 0;
    const newApp = gen >= 2;
    if (!user) return json({ error: 'unauthenticated' }, 401);
    if (await stagingDenied(user.uid)) return json({ error: 'staging' }, 403);
    const hub = (uid: string) => env.HUBS.get(env.HUBS.idFromName(uid));
    /** الإطارات المفتوحة: برونزي/فضي/ذهبي من أعلى ميدالية أخذها، والتاج لبطل شهر أو بطولة */
    const earnedFrames = async (uid: string): Promise<string[]> => {
      const [medals, trophies] = await Promise.all([hub(uid).medals(), hub(uid).trophies()]);
      const top = Math.max(0, ...medals.map((m) => m.v));
      const out = LOOK_FRAMES.filter((_, i) => i < 3 && top >= i + 1);
      if (top >= 4 || trophies.some((x) => x.t === 'cup')) out.push('crown');
      else if (trophies.length && !out.includes('gold')) out.push('gold');
      return out;
    };

    /** اسم المستخدم الفريد من ملف اللاعب (إلزامي لدخول الطاولات) */
    const usernameOf = async (uid: string): Promise<string> => {
      if (devAuth) return user.name;
      const profile = await new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT).get('users', uid);
      return String(profile?.username ?? '');
    };

    // المزايا المفتوحة لهالمستخدم: الألعاب التجريبية (تطلع في إنشاء الطاولة وتغيير اللعبة)
    if (pathname === '/me/features' && request.method === 'GET') {
      const uname = await usernameOf(user.uid);
      return json({
        betaGames: isBetaUser(env.BETA_GAME_USERS, uname) ? BETA_KINDS : [],
        // ألعاب الخادم التجريبي (تطلع بس لما يكون التطبيق متصل فيه)
        // والألعاب الجديدة في الخادم العام: للنسخة الجديدة من التطبيق بس
        stagingGames: STAGING ? NEW_KINDS : NEW_KINDS.filter((k) => gen >= minGen(k)),
        quick: STAGING || gen >= QUICK_GEN,
        // زر التحويل للخادم التجريبي السري: بس للحسابات اللي في STAGING_USERS (وما يطلع رابطه لغيرهم)
        ...(inStagingList(env.STAGING_USERS, uname) ? { staging: { url: STAGING_API, main: MAIN_API, active: STAGING } } : {}),
      });
    }

    // الخادم التجريبي: قائمة طاولاته (التطبيق يقراها من هنا بدل Firestore، فما تحتاج قواعد ولا تنكشف لأحد)
    if (pathname === '/tables/list' && request.method === 'GET') {
      if (!STAGING) return json({ error: 'not-found' }, 404);
      const db = new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT);
      const ids = (await db.listIds('tables')).filter((x) => /^[0-9a-f]{64}$/.test(x)).slice(0, 60);
      const rows = await Promise.all(ids.map(async (id) => ({ id, ...((await db.getFull('tables', id).catch(() => null)) ?? {}) })));
      const live = rows.filter((r) => Object.keys(r).length > 1) as Record<string, unknown>[];
      live.sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')));
      return json({ tables: live.slice(0, 50) });
    }

    // إنشاء طاولة: عملتان من المنشئ
    if (pathname === '/tables' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as { isPrivate?: unknown; kind?: unknown; variant?: unknown; password?: unknown; title?: unknown };
      const kind: GameKind = typeof body.kind === 'string' && Object.hasOwn(GAME_NAMES, body.kind) ? (body.kind as GameKind) : 'baloot';
      const username = await usernameOf(user.uid);
      if (!username) return json({ error: 'no-username' }, 400);
      // الألعاب التجريبية: لأسماء المستخدمين المحددة بس
      if (BETA_KINDS.includes(kind) && !isBetaUser(env.BETA_GAME_USERS, username)) return json({ error: 'bad-request' }, 400);
      // الألعاب الجديدة: للنسخة اللي تعرفها بس
      if (!STAGING && NEW_KINDS.includes(kind) && gen < minGen(kind)) return json({ error: 'bad-request' }, 400);
      const db = new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT);
      // طاولة ثابتة بكلمة مرور: للمشترك في الباقة الاحترافية بس (طاولة وحدة لكل مشترك)
      const password = typeof body.password === 'string' ? body.password.trim() : '';
      if (password) {
        // كلمة مرور الطاولة الثابتة: ٦ أرقام بالضبط
        if (!/^\d{6}$/.test(password)) return json({ error: 'bad-password' }, 400);
        if (!devAuth && !isPro((await db.get('users', user.uid))?.proUntil)) return json({ error: 'pro-only' }, 403);
      }
      // اسم الطاولة: للمشترك بس (فاضي = بدون اسم)
      const title = cleanTableTitle(body.title);
      if (title === undefined) return json({ error: 'bad-title' }, 400);
      if (title && hasBadWord(title)) return json({ error: 'bad-title-word' }, 400);
      if (title && !devAuth && !isPro((await db.get('users', user.uid))?.proUntil)) return json({ error: 'pro-only' }, 403);
      if (!devAuth) {
        try { await db.adjustCoins(user.uid, -COINS.createTable); } catch (e) { return json({ error: (e as Error).message }, 402); }
      }
      const id = env.TABLES.newUniqueId();
      try {
        await env.TABLES.get(id).create(id.toString(), { uid: user.uid, username }, body.isPrivate === true,
          kind, VARIANTS[kind].includes(body.variant as GameVariant) ? (body.variant as GameVariant) : 'classic', password || undefined, title || undefined);
        // طاولته الثابتة (الجديدة تحل محل القديمة: القديمة تنقفل أول ما تفضى)
        if (password && !devAuth) await db.update('users', user.uid, { pinnedTable: id.toString() });
      } catch (e) {
        if (!devAuth) await db.adjustCoins(user.uid, COINS.createTable).catch(() => {}); // استرجاع عند الفشل
        throw e;
      }
      await hub(user.uid).setTable(id.toString());
      return json({ id: id.toString() });
    }

    // اللعب السريع: يجلس في طاولة سريعة ناقصة من نفس اللعبة، وإلا تنفتح له وحدة (عملة، والمشترك مجاناً)
    if (pathname === '/tables/quick' && request.method === 'POST') {
      if (!STAGING && gen < QUICK_GEN) return json({ error: 'needs-update', message: 'حدّث التطبيق عشان اللعب السريع' }, 400);
      const body = (await request.json().catch(() => ({}))) as { kind?: unknown };
      if (typeof body.kind !== 'string' || !Object.hasOwn(GAME_NAMES, body.kind)) return json({ error: 'bad-request' }, 400);
      const kind = body.kind as GameKind;
      const username = await usernameOf(user.uid);
      if (!username) return json({ error: 'no-username' }, 400);
      if (BETA_KINDS.includes(kind) && !isBetaUser(env.BETA_GAME_USERS, username)) return json({ error: 'bad-request' }, 400);
      const db = new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT);
      let charged = false;
      if (!devAuth) { try { charged = await db.charge(user.uid, COINS.quickPlay); } catch { return json({ error: 'not-enough-coins' }, 402); } }
      try {
        const { id, back } = await env.PRESENCE.get(env.PRESENCE.idFromName('quick')).quickMatch({ uid: user.uid, username }, kind);
        // جالس فيها أصلاً ورجع لها: العملة ترجع له
        if (back && charged) await db.adjustCoins(user.uid, COINS.quickPlay).catch(() => {});
        charged = false;
        await hub(user.uid).setTable(id);
        return json({ id });
      } catch (e) {
        if (charged) await db.adjustCoins(user.uid, COINS.quickPlay).catch(() => {}); // استرجاع عند الفشل
        throw e;
      }
    }

    // صديقه (أو متصل) في لعبة نسخته ما تدعمها: يبان «في طاولة» بدون اسم اللعبة (القديم يكتب «بلوت» لأي لعبة ما يعرفها)،
    // ولو ضغط يدخل: رسالة إنه لازم يحدّث. الجيل ٤ يكتبها بالأحمر فوق زر الدخول، واللي قبله يكتب «تعذّر الانضمام»
    // من عنده وما يعرف غيرها، فيوصله تنبيه بنفس الكلام يظهر ويقراه قارئ الشاشة (بعد لحظة، عشان ما يقطع كلام التطبيق)
    const tooOld = (t: { gen?: number } | null) => !!t && gen < (t.gen ?? 0);
    const needsUpdate = () => {
      const text = 'يجب تحديث التطبيق للانضمام';
      if (gen < QUICK_GEN) {
        const tell = new Promise((ok) => setTimeout(ok, 700)).then(() => hub(user.uid).sendEvent({ type: 'record', text })).catch(() => {});
        if (ctx) ctx.waitUntil(tell); else void tell;
      }
      return json({ error: 'needs-update', message: text }, 400);
    };

    // الانضمام لطاولة: عملة من المنضم (مرة واحدة لكل طاولة)
    const joinMatch = pathname.match(/^\/tables\/([0-9a-f]{64})\/join$/);
    if (joinMatch && request.method === 'POST') {
      const username = await usernameOf(user.uid);
      if (!username) return json({ error: 'no-username' }, 400);
      const body = (await request.json().catch(() => ({}))) as { invite?: unknown; password?: unknown };
      const invite = typeof body.invite === 'string' ? body.invite.slice(0, 20) : undefined;
      const password = typeof body.password === 'string' ? body.password.trim().slice(0, 20) : undefined;
      const room = env.TABLES.get(env.TABLES.idFromString(joinMatch[1]));
      // النسخة القديمة ما تعرف الألعاب الجديدة ولا البطولات
      if (gen < QUICK_GEN && gen < (await room.needsGen().catch(() => 0))) return needsUpdate();
      const r = await room.joinTable({ uid: user.uid, username }, invite, password);
      if (!('error' in r)) await hub(user.uid).setTable(joinMatch[1]);
      return 'error' in r ? json(r, r.error === 'not-enough-coins' ? 402 : 400) : json(r);
    }

    // طلب انضمام لطاولة خاصة (من قائمة الأصدقاء)، وحالته (ينتظر/وافق/تجاهل)
    const reqMatch = pathname.match(/^\/tables\/([0-9a-f]{64})\/join-request(\/status)?$/);
    if (reqMatch && request.method === 'POST') {
      const room = env.TABLES.get(env.TABLES.idFromString(reqMatch[1]));
      if (reqMatch[2]) return json(await room.joinRequestStatus(user.uid));
      const username = await usernameOf(user.uid);
      if (!username) return json({ error: 'no-username' }, 400);
      if (gen < QUICK_GEN && gen < (await room.needsGen().catch(() => 0))) return needsUpdate();
      const r = await room.requestJoin({ uid: user.uid, username });
      if ('error' in r && r.notice) {
        // بعد الرد بلحظة، عشان ينقرأ بعد رسالة التطبيق العامة وما تقطعه
        const text = r.notice;
        const tell = new Promise((ok) => setTimeout(ok, 700)).then(() => hub(user.uid).sendEvent({ type: 'record', text })).catch(() => {});
        if (ctx) ctx.waitUntil(tell); else void tell;
      }
      return 'error' in r ? json(r, 400) : json(r);
    }

    // ينشئ ملف اللاعب مع الرصيد الترحيبي مرة واحدة فقط (آمن ضد التكرار)
    if (pathname === '/profile/ensure' && request.method === 'POST') {
      const db = new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT);
      // حساب جديد: هدية الحسابات القديمة ما تشمله. نسجّلها له (بصفر) قبل ما ننشئ ملفه،
      // عشان طلبين بنفس الوقت ما يعطونه الهدية (كان الثاني يشوف الملف موجود ويعطيه ٤٠٠)
      const everyoneGift = `${EVERYONE_GIFT.id}-${user.uid}`;
      if (!(await db.get('users', user.uid))) await db.createIfMissing('gifts', everyoneGift, { uid: user.uid, coins: 0, at: new Date() });
      const created = await db.createIfMissing('users', user.uid, {
        username: '',
        coins: COINS.signupBonus,
        createdAt: new Date(),
      });
      // علامة حساب المطوّر تُكتب من الخادم فقط
      const unlimited = await isUnlimited(user, env.UNLIMITED_EMAIL_SHA256);
      if (unlimited) await db.update('users', user.uid, { unlimited: true });
      // صلاحيات الحساب (مطوّر، دعم، ظهور الباقة) تتحدث كل ما يفتح التطبيق
      {
        const name = String((await db.get('users', user.uid))?.username ?? '');
        if (name) await healUsername(db, user.uid, name);
        // حساب المطوّر: بإيميله بس (مو باسمه)، فيبقى مطوّر لو غيّر اسمه
        const dev = unlimited;
        await db.update('users', user.uid, { dev });
        // قائمة حسابات المطوّر (لتنبيهات البلاغات وغيرها بدون ما نعتمد على الاسم)
        if (dev) await db.set('devs', user.uid, { at: new Date() }).catch(() => {});
        // فريق الدعم: يطلع لهم صندوق التذاكر في التطبيق
        const support = dev || (!!name && SUPPORT_USERNAMES.some((u) => usernameKey(u) === usernameKey(name)));
        await db.update('users', user.uid, { support });
        // ظهور الباقة للكل حسب الإعداد العام (بدون استثناء بالاسم)
        await db.update('users', user.uid, { proAccess: PRO_OPEN });
        // شهر مجاني من الباقة لكل حساب (موجود أو جديد) — مرة وحدة، السجل يُنشأ ذرّياً فما يتكرر
        if (await db.createIfMissing('gifts', `${PRO_FREE_MONTH_ID}-${user.uid}`, { uid: user.uid, coins: 0, at: new Date() })) {
          const p = await db.get('users', user.uid);
          const proGiftUntil = extendGift(p?.proGiftUntil);
          await db.update('users', user.uid, { proGiftUntil, proUntil: proUntilOf(p?.proSubUntil, proGiftUntil) });
        }
        // ٣ شهور نسخة ذهبية مجاناً لكل حساب (موجود أو جديد) — مرة وحدة، تنضاف بعد نهاية باقته الحالية لو لسا شغالة
        if (await db.createIfMissing('gifts', `${PRO_3M_ID}-${user.uid}`, { uid: user.uid, coins: 0, at: new Date() })) {
          const p = await db.get('users', user.uid);
          const sub = typeof p?.proSubUntil === 'number' ? p.proSubUntil : 0;
          const proGiftUntil = Math.max(sub, typeof p?.proGiftUntil === 'number' ? p.proGiftUntil : 0, Date.now()) + PRO_3M_MS;
          await db.update('users', user.uid, { proGiftUntil, proUntil: proUntilOf(sub, proGiftUntil) });
        }
      }
      // هدايا لمرة واحدة: سجل الهدية يُنشأ مرة واحدة فقط (ذرّياً) قبل إضافة العملات، فلا تتكرر
      let gift = 0;
      if (!created) {
        // هدية ترحيبية لكل الحسابات الموجودة (مرة وحدة لكل حساب، السجل يُنشأ ذرّياً قبل إضافة العملات)
        if (await db.createIfMissing('gifts', everyoneGift, { uid: user.uid, coins: EVERYONE_GIFT.coins, at: new Date() })) {
          await db.adjustCoins(user.uid, EVERYONE_GIFT.coins);
          gift += EVERYONE_GIFT.coins;
        }
        const profile = await db.get('users', user.uid);
        const key = usernameKey(String(profile?.username ?? ''));
        for (const g of ONE_TIME_GIFTS) {
          if (!key || usernameKey(g.username) !== key) continue;
          const holder = await db.get('usernames', key);
          if (holder?.uid !== user.uid) continue;
          if (await db.createIfMissing('gifts', g.id, { uid: user.uid, coins: g.coins, at: new Date() })) {
            await db.adjustCoins(user.uid, g.coins);
            gift += g.coins;
          }
        }
      }
      return json({ created, gift });
    }

    // لغة التطبيق عند اللاعب: الإشعارات توصله بلغته
    // الطاولات الثابتة المخفية اللي تقدر تشوفها: طاولتك الثابتة، واللي اختارك أصحابها من أصدقائهم
    if (pathname === '/tables/visible' && request.method === 'POST') {
      const db = new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT);
      const h = env.HUBS.get(env.HUBS.idFromName(user.uid));
      const own = String((await db.get('users', user.uid))?.pinnedTable ?? '');
      const ids = [...new Set([...(own ? [own] : []), ...(await h.visiblePinned())])].filter((x) => /^[0-9a-f]{64}$/.test(x));
      const out: Record<string, unknown>[] = [];
      for (const id of ids) {
        const d = await db.get('pinnedTables', id).catch(() => null);
        let viewers: string[] = [];
        try { viewers = JSON.parse(String(d?.viewers ?? '[]')); } catch { /* فاضي */ }
        if (!d || (d.owner !== user.uid && !viewers.includes(user.uid))) {
          if (id !== own) await h.removeVisiblePinned(id);
          continue;
        }
        const { owner: _o, viewers: _v, ...pub } = d as Record<string, unknown>; void _o; void _v;
        out.push({ id, ...pub, locked: true });
      }
      // الأشياء الجديدة (ألعاب جديدة وطاولات البطولات) قبل نزول التحديث: للنسخة الجديدة بس
      if (newApp && !STAGING) {
        // طلب واحد، ومحفوظ ثانيتين (التطبيق يسأل كل ٦ ثواني)
        if (Date.now() - newTablesCache.at > 2000) {
          newTablesCache = { at: Date.now(), rows: (await db.listFull('newTables').catch(() => [])).filter((d) => /^[0-9a-f]{64}$/.test(String(d.id))) };
        }
        // copy: نسخة من طاولة في القائمة العادية، للي قبل الجيل ٤ بس (الجيل ٤ يعرضها من القائمة نفسها على طول)
        out.push(...newTablesCache.rows.filter((d) => (!d.copy || gen < QUICK_GEN) && gen >= Math.max(minGen(d.kind as GameKind), Number(d.gen ?? 0) || 0)));
      }
      return json({ tables: out });
    }

    // الشراء التجريبي (نسخ TestFlight، مجاني على اللاعب): مقفل إلا وقت مراجعة أبل (ALLOW_SANDBOX_PURCHASES = "1") أو لحساب المطوّر
    const sandboxOk = async () => env.ALLOW_SANDBOX_PURCHASES === '1' || (await isUnlimited(user, env.UNLIMITED_EMAIL_SHA256));
    if (pathname === '/purchases/config' && request.method === 'POST') {
      return json({ sandbox: await sandboxOk() });
    }

    // خصوصية اللاعب: {on: true/false} يغيّرها، وبدون on يرجع الحالية
    if (pathname === '/profile/privacy' && request.method === 'POST') {
      const b = (await request.json().catch(() => ({}))) as { on?: unknown };
      const h = env.HUBS.get(env.HUBS.idFromName(user.uid));
      if (typeof b.on === 'boolean') await h.setPrivacy(b.on);
      return json({ on: await h.getPrivacy() });
    }

    // الموافقة على الشروط والأحكام وسياسة الخصوصية: رقم النسخة اللي وافق عليها
    if (pathname === '/profile/terms' && request.method === 'POST') {
      const b = (await request.json().catch(() => ({}))) as { version?: unknown };
      const v = Number(b.version);
      if (!Number.isInteger(v) || v < 1 || v > 1000) return json({ error: 'bad-request' }, 400);
      await new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT).update('users', user.uid, { terms: v, termsAt: Date.now() });
      return json({ ok: true, terms: v });
    }

    if (pathname === '/profile/lang' && request.method === 'POST') {
      const b = (await request.json().catch(() => ({}))) as { lang?: unknown };
      await new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT).update('users', user.uid, { lang: asLang(b.lang) });
      return json({ ok: true });
    }

    // حجز اسم مستخدم فريد — مرة واحدة لكل حساب.
    // الحجز ذرّي: مستند usernames/{المفتاح الموحّد} لا يُنشأ إلا إن لم يكن موجوداً.
    if (pathname === '/profile/username' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as { username?: unknown };
      const raw = typeof body.username === 'string' ? body.username : '';
      const invalid = validateUsername(raw);
      if (invalid) return json({ error: invalid }, 400);
      // أسماء المطور والدعم محجوزة (تعطي صلاحيات): ما ياخذها إلا حساب مطوّر
      if (isReservedUsername(raw, usernameKey) && !(await isUnlimited(user, env.UNLIMITED_EMAIL_SHA256))) return json({ error: 'taken' }, 409);
      const username = cleanUsername(raw);
      const key = usernameKey(raw);
      const db = new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT);
      // طلب وحد بالمرة لكل حساب: طلبات متزامنة كانت تحجز أكثر من اسم
      if (!(await hub(user.uid).tryLock('username', 15_000))) return json({ error: 'busy' }, 429);
      try {

      if (await db.createIfMissing('users', user.uid, { username: '', coins: COINS.signupBonus, createdAt: new Date() })) {
        // حساب جديد: الهدية الترحيبية داخلة في رصيده
        await db.createIfMissing('gifts', `${EVERYONE_GIFT.id}-${user.uid}`, { uid: user.uid, coins: 0, at: new Date() });
      }
      const profile = await db.get('users', user.uid);
      if (profile?.username) return json({ error: 'already-set' }, 409);

      const claimed = await db.createIfMissing('usernames', key, { uid: user.uid, username, createdAt: new Date() });
      if (!claimed) {
        const owner = await db.get('usernames', key);
        if (owner?.uid !== user.uid) return json({ error: 'taken' }, 409);
      }
      await db.update('users', user.uid, { username, nameReset: false });
      return json({ ok: true, username });
      } finally { await hub(user.uid).unlock('username'); }
    }

    // تغيير اسم المستخدم: مرة كل ٦ أشهر (المطور أي وقت)، والاسم القديم يصير متاح لغيرك.
    // { check: true } يرجع متى يقدر يغيّر بدون ما يغيّر شي
    if (pathname === '/profile/rename' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as { username?: unknown; check?: unknown };
      const db = new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT);
      // طلب وحد بالمرة لكل حساب: طلبات متزامنة كانت تتجاوز حد الستة أشهر وتحجز أكثر من اسم
      if (body.check !== true && !(await hub(user.uid).tryLock('username', 15_000))) return json({ error: 'busy' }, 429);
      try {
      const profile = await db.get('users', user.uid);
      const current = String(profile?.username ?? '');
      if (!current) return json({ error: 'no-username' }, 400);
      // آخر تغيير بالمللي ثانية (رقم، لأن قارئ Firestore عندنا يقرأ الأرقام والنصوص بس)
      const last = Number(profile?.usernameChangedMs ?? 0);
      // حساب المطور يغيّر اسمه أي وقت (بلا حد الستة أشهر)
      const devAcct = await isUnlimited(user, env.UNLIMITED_EMAIL_SHA256);
      const nextAt = last && !devAcct ? last + RENAME_EVERY_MS : 0;
      if (body.check === true) return json({ ok: true, nextAt: nextAt > Date.now() ? nextAt : 0 });
      if (nextAt > Date.now()) return json({ error: 'too-soon', nextAt }, 429);
      const raw = typeof body.username === 'string' ? body.username : '';
      const invalid = validateUsername(raw);
      if (invalid) return json({ error: invalid }, 400);
      // أسماء المطور والدعم محجوزة (تعطي صلاحيات): ما ياخذها إلا حساب مطوّر
      if (isReservedUsername(raw, usernameKey) && !devAcct) return json({ error: 'taken' }, 409);
      const username = cleanUsername(raw);
      if (username === current) return json({ error: 'same' }, 400);
      const oldKey = usernameKey(current), newKey = usernameKey(raw);
      if (newKey !== oldKey && !(await db.createIfMissing('usernames', newKey, { uid: user.uid, username, createdAt: new Date() }))) {
        const holder = await db.get('usernames', newKey);
        if (holder?.uid !== user.uid) return json({ error: 'taken' }, 409);
      }
      const now = Date.now();
      await db.update('users', user.uid, { username, usernameChangedMs: now });
      // الاسم القديم يتحرر (إلا لو هو نفس الاسم بتشكيل أو حالة حروف مختلفة)
      if (newKey !== oldKey) {
        const old = await db.get('usernames', oldKey);
        if (old?.uid === user.uid) await db.remove('usernames', oldKey);
      } else await db.update('usernames', newKey, { username });
      const friends = await hub(user.uid).friendIds();
      for (const f of friends) await hub(f).renameFriend(user.uid, username);
      // قائمة المتصلين: الاسم الجديد على طول
      await env.PRESENCE.get(env.PRESENCE.idFromName('global')).rename(user.uid, username).catch(() => {});
      return json({ ok: true, username, nextAt: devAcct ? 0 : now + RENAME_EVERY_MS });
      } finally { if (body.check !== true) await hub(user.uid).unlock('username'); }
    }

    // رفع صورتك الشخصية (أو حذفها): صورة JPEG أو PNG صغيرة (التطبيق يقصّها مربعة ويصغّرها)
    if (pathname === '/profile/avatar' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as { image?: unknown; remove?: unknown };
      if (body.remove === true) { await hub(user.uid).setAvatar(null); return json({ ok: true }); }
      if (typeof body.image !== 'string' || body.image.length > 200_000) return json({ error: 'bad-image' }, 400);
      let bytes: Uint8Array;
      try { bytes = Uint8Array.from(atob(body.image), (c) => c.charCodeAt(0)); } catch { return json({ error: 'bad-image' }, 400); }
      const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
      const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
      if (!jpeg && !png) return json({ error: 'bad-image' }, 400);
      const at = await hub(user.uid).setAvatar(bytes.buffer as ArrayBuffer, png ? 'image/png' : 'image/jpeg');
      return json({ ok: true, at });
    }

    // ───── الإعلانات ─────
    if (pathname === '/ads/status' && request.method === 'POST') {
      return json({ left: await hub(user.uid).adsLeftToday(MAX_ADS_PER_DAY), testMode: env.ADS_TEST_REWARDS === '1' });
    }
    // وضع التجربة فقط: إعلانات Google التجريبية لا ترسل SSV، فنقبل تأكيد التطبيق مع نفس الحد اليومي
    if (pathname === '/ads/test-reward' && request.method === 'POST') {
      if (env.ADS_TEST_REWARDS !== '1') return json({ error: 'disabled' }, 403);
      const verdict = await hub(user.uid).claimAdReward('', MAX_ADS_PER_DAY);
      if (verdict !== 'ok') return json({ error: verdict }, 429);
      if (!devAuth) await new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT).adjustCoins(user.uid, COINS.watchAdReward);
      return json({ ok: true });
    }

    // ───── الأصدقاء ─────
    const body = async () => (await request.clone().json().catch(() => ({}))) as Record<string, unknown>;
    /** حساب المطور (نفس علامة العملات اللا محدودة) */
    const isDev = async () => {
      // بالإيميل بس (مو بالاسم)
      return devAuth || (await isUnlimited(user, env.UNLIMITED_EMAIL_SHA256));
    };
    /** حساب مطوّر لاعب ثاني: علامته المحفوظة من إيميله (مو من اسمه) */
    const isDevUid = async (uid: string) => (await new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT).getFull('users', uid).catch(() => null))?.dev === true;
    /** فريق الدعم: المطور، أو واحد من SUPPORT_USERNAMES (التذاكر بس، مو باقي صلاحيات المطور) */
    const isSupport = async () => {
      if (await isDev()) return true;
      const name = await usernameOf(user.uid).catch(() => '');
      return !!name && SUPPORT_USERNAMES.some((u) => usernameKey(u) === usernameKey(name));
    };
    const db = () => new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT);
    /** معرّف اللاعب من اسم المستخدم (عبر جدول الأسماء الفريدة) */
    const uidOfUsername = async (name: string): Promise<{ uid: string; username: string } | null> => {
      if (devAuth) return name ? { uid: name, username: name } : null;
      const entry = await db().get('usernames', usernameKey(name));
      return entry?.uid ? { uid: String(entry.uid), username: String(entry.username) } : null;
    };

    // حساب المطور: صداقاته القديمة كلها تنلغي مرة وحدة (من الطرفين) أول ما يفتح التطبيق أو الأصدقاء بعد التحديث
    const devCleanup = async () => {
      if (!(await isUnlimited(user, env.UNLIMITED_EMAIL_SHA256))) return;
      const ids = await hub(user.uid).clearFriendsOnce();
      if (ids?.length) await Promise.all(ids.map((f) => hub(f).removeFriend(user.uid).catch(() => {})));
    };
    // ───── الملف الشخصي للاعب: النبذة، وإحصائيات الشهر الحالي، وسجل الميداليات ─────
    if (pathname === '/profile/view' && request.method === 'POST') {
      const b = await body();
      const byName = typeof b.username === 'string' && b.username.trim() ? await uidOfUsername(b.username.trim()) : null;
      const uid = byName?.uid ?? (typeof b.uid === 'string' && b.uid ? b.uid : user.uid);
      const username = byName?.username ?? (await usernameOf(uid).catch(() => ''));
      if (!username) return json({ error: 'user-not-found' }, 404);
      const now = Date.now();
      await ensureChampions(env, now).catch(() => {});
      const month = monthKey(now);
      const [bio, stats, medals, friend, banned, trophies, look] = await Promise.all([
        hub(uid).getBio(), hub(uid).monthStats(month), hub(uid).medals(),
        uid === user.uid ? false : hub(user.uid).isFriend(uid), uid === user.uid ? false : hub(user.uid).isBanned(uid),
        hub(uid).trophies(), hub(uid).getLook(),
      ]);
      const sent = uid === user.uid ? false : (await hub(user.uid).sentRequests()).includes(uid);
      const frames = uid === user.uid ? await earnedFrames(uid) : undefined;
      // الجنس: لصاحب الملف بس (ما يطلع لأحد ثاني)
      const gender = uid === user.uid ? await hub(uid).getGender() : undefined;
      return json({ uid, username, self: uid === user.uid, bio, month, stats, medals, friend, banned, sent, trophies, look, ...(frames ? { frames } : {}), ...(gender !== undefined ? { gender } : {}) });
    }
    if (pathname === '/profile/gender' && request.method === 'POST') {
      const g = String((await body()).gender ?? '');
      if (g !== 'f' && g !== 'm') return json({ error: 'bad-request' }, 400);
      await hub(user.uid).setGender(g);
      return json({ ok: true, gender: g });
    }
    if (pathname === '/profile/bio' && request.method === 'POST') {
      const bio = String((await body()).bio ?? '').replace(/\s+/g, ' ').trim().slice(0, 150);
      if (bio && hasBadWord(bio)) return json({ error: 'bad-word' }, 400);
      await hub(user.uid).setBio(bio);
      return json({ ok: true, bio });
    }
    // ميداليات الشهر للاعبين الطاولة في لعبتها (تطلع جنب أسمائهم)
    if (pathname === '/profile/medals' && request.method === 'POST') {
      const b = await body();
      const kind = String(b.kind ?? '');
      const uids = (Array.isArray(b.uids) ? b.uids : []).filter((x): x is string => typeof x === 'string').slice(0, 8);
      const month = monthKey(Date.now());
      const out: Record<string, number> = {};
      await Promise.all(uids.map(async (u) => { const m = medalOf((await hub(u).monthStats(month))[kind]?.best ?? 0); if (m) out[u] = m; }));
      return json({ medals: out });
    }
    // ───── شكل المشترك: إطار الصورة (من الميداليات اللي أخذها) ولون الاسم ─────
    if (pathname === '/profile/look' && request.method === 'POST') {
      const b = await body();
      if (!devAuth && !isPro((await new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT).get('users', user.uid))?.proUntil)) return json({ error: 'pro-only' }, 403);
      const f = typeof b.f === 'string' && LOOK_FRAMES.includes(b.f) ? b.f : undefined;
      const c = typeof b.c === 'number' && Number.isInteger(b.c) && b.c >= 1 && b.c <= LOOK_COLORS ? b.c : undefined;
      if (f && !(await earnedFrames(user.uid)).includes(f)) return json({ error: 'frame-locked' }, 403);
      const look = { ...(f ? { f } : {}), ...(c ? { c } : {}) };
      await hub(user.uid).setLook(look);
      return json({ ok: true, look });
    }
    // أشكال مجموعة لاعبين (الطاولة، الأصدقاء، المتصدرين): المشتركين بس يطلع شكلهم
    if (pathname === '/profile/looks' && request.method === 'POST') {
      const b = await body();
      const uids = [...new Set((Array.isArray(b.uids) ? b.uids : []).filter((x): x is string => typeof x === 'string'))].slice(0, 40);
      const fs = new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT);
      const out: Record<string, { f?: string; c?: number }> = {};
      await Promise.all(uids.map(async (u) => {
        const look = (await hub(u).getLook().catch(() => ({}))) as { f?: string; c?: number };
        if (!look.f && !look.c) return;
        if (!devAuth && !isPro((await fs.get('users', u).catch(() => null))?.proUntil)) return;
        out[u] = look;
      }));
      return json({ looks: out });
    }
    if (pathname === '/profile/trophies' && request.method === 'POST') {
      const uid = String((await body()).uid ?? '') || user.uid;
      return json({ trophies: await hub(uid).trophies() });
    }

    // ───── البطولات (في الخادم العام: للنسخة الجديدة من التطبيق بس) ─────
    if (pathname.startsWith('/tours/') && request.method === 'POST') {
      if (!env.TOURS || (!STAGING && !newApp)) return json({ error: 'not-found' }, 404);
      const TOURS = env.TOURS;
      const b = await body();
      const tourStub = (id: string) => TOURS.get(TOURS.idFromString(id));
      const tid = typeof b.id === 'string' && /^[0-9a-f]{64}$/.test(b.id) ? b.id : '';
      const month = monthOf(Date.now());
      const proNow = async () => (await isDev()) || isPro((await new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT).get('users', user.uid))?.proUntil);
      const res = (r: { error: string } | object) => ('error' in r ? json(r, 400) : json(r));
      const friendSet = pathname === '/tours/public' ? new Set((await hub(user.uid).getState()).friends.map((f) => f.uid)) : new Set<string>();

      if (pathname === '/tours/quota') {
        const dev = await isDev();
        const [made, paid] = [await hub(user.uid).toursMade(month), await hub(user.uid).toursPaid(month)];
        const price = tourPrice(made, paid, COINS.extraTour);
        // made/max للنسخ القديمة (المجانية بس)، والباقي للنسخة اللي تعرض السعر على الزر
        return json({ made, max: dev ? -1 : TOURS_PER_MONTH, unlimited: dev, pro: await proNow(),
          price: dev ? 0 : price ?? COINS.extraTour, free: Math.max(0, TOURS_PER_MONTH - (made - paid)), left: Math.max(0, TOURS_MAX_MONTH - made), cap: TOURS_MAX_MONTH });
      }
      if (pathname === '/tours/create') {
        if (!(await proNow())) return json({ error: 'pro-only' }, 403);
        const username = await usernameOf(user.uid);
        if (!username) return json({ error: 'no-username' }, 400);
        const now = Date.now();
        const spec = cleanSpec((b.spec ?? {}) as Record<string, unknown>, now);
        if (typeof spec === 'string') return json({ error: 'tour-spec', message: spec }, 400);
        // البطولة الفردية فورية دايماً (المواعيد للبطولة العامة بس)
        if (!spec.instant) return json({ error: 'tour-spec', message: 'حدّث التطبيق: البطولة الفردية صارت فورية' }, 400);
        // المدعوين من الأصدقاء بس (والمنظّم يشارك لو اختار)
        const friends = (await hub(user.uid).getState()).friends;
        const fname = new Map(friends.map((f) => [f.uid, f.username]));
        const invited = [...new Set((Array.isArray(b.invite) ? b.invite : []).filter((x): x is string => typeof x === 'string' && fname.has(x)))];
        // البطولات من الأشياء الجديدة: اللي نسخته قديمة يحتاج يحدّث أول
        if (!STAGING && env.HIDE_NEW === '1') {
          const old: string[] = [];
          for (const u of invited) if ((await hub(u).appGen()) < 2) old.push(fname.get(u) ?? '');
          if (old.length) return json({ error: 'tour-spec', message: `يحتاجون يحدّثون التطبيق: ${old.join('، ')}` }, 400);
        }
        const play = b.play === true;
        const players = [...(play ? [{ uid: user.uid, name: username, st: 'a' as const }] : []), ...invited.map((u) => ({ uid: u, name: fname.get(u)!, st: 'p' as const }))];
        const teamsN = Math.floor(players.length / spec.teamSize);
        // الفورية: يكفي مدعو واحد، والعدد لين المقاعد (والفرق تنرتّب بالقرعة، واللي بدون شريك ياخذ روبوت)
        if (spec.instant) {
          if (!invited.length) return json({ error: 'tour-spec', message: 'ادعُ واحد من أخوياك على الأقل' }, 400);
          if (players.length > (spec.seats ?? 4) * spec.teamSize) return json({ error: 'tour-spec', message: `المقاعد ${spec.seats}${spec.teamSize === 2 ? ' فرق' : ' لاعبين'} بس` }, 400);
        } else if (teamsN < TOUR_MIN || teamsN > TOUR_MAX || players.length % spec.teamSize) {
          return json({ error: 'tour-spec', message: `العدد لازم يكون من ${TOUR_MIN} إلى ${TOUR_MAX} ${spec.teamSize === 2 ? 'فرق (لاعبين زوجي)' : 'لاعبين'}` }, 400);
        }
        let teams: string[][] | undefined;
        if (spec.teamSize === 2 && !spec.draw && !spec.instant) {
          const all = new Set(players.map((p) => p.uid));
          const raw = (Array.isArray(b.teams) ? b.teams : []) as unknown[];
          teams = raw.filter((x): x is string[] => Array.isArray(x) && x.length === 2 && x.every((u) => typeof u === 'string' && all.has(u)));
          const used = teams.flat();
          if (teams.length !== teamsN || new Set(used).size !== used.length) return json({ error: 'tour-spec', message: 'رتّب الفرق: كل لاعب في فريق واحد' }, 400);
        }
        // ٣ بطولات بالشهر مجانية وبعدها كل وحدة بعملات لين ١٠، والمطور بلا حد (الحجز قبل الإنشاء عشان ما ينتجاوز بطلبين مع بعض)
        if (!devAuth && !(await hub(user.uid).tryLock('tourCreate', 5000))) return json({ error: 'busy' }, 429);
        const bank = new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT);
        let charged = false, done = false;
        try {
          const price = (await isDev()) ? 0 : tourPrice(await hub(user.uid).toursMade(month), await hub(user.uid).toursPaid(month), COINS.extraTour);
          // النسخة القديمة ما تعرض السعر (ما ترسل pay): تقف عند المجانية وما ينخصم منها شي
          if (price === null || (price > 0 && b.pay === undefined)) return json({ error: 'tour-quota' }, 403);
          // السعر اللي شافه على الزر غير السعر الحين (سوّى بطولة من جهاز ثاني)
          if (price > 0 && b.pay !== price) return json({ error: 'tour-price' }, 409);
          if (price > 0) { try { charged = await bank.chargeAll(user.uid, price); } catch (e) {
            const low = (e as Error).message === 'not-enough-coins';
            return json({ error: low ? 'not-enough-coins' : 'busy' }, low ? 402 : 503);
          } }
          const id = TOURS.newUniqueId();
          const inviteBy = spec.instant ? now + INSTANT_CANCEL_MS : spec.startAt ? Math.max(now + 5 * 60_000, spec.startAt - 10 * 60_000) : now + 24 * 3600_000;
          const tour: Tour = { id: id.toString(), owner: { uid: user.uid, name: username }, spec, players, teams, entrants: [], matches: [], phase: 'invite', created: now, inviteBy, month, counted: true, ...(price > 0 ? { extra: true } : {}), ...(charged ? { paid: price } : {}) };
          await TOURS.get(id).create(tour);
          done = true;
          await hub(user.uid).addTourMade(month, 1, price > 0);
          await Promise.all([user.uid, ...invited].map((u) => hub(u).addTour(tour.id).catch(() => {})));
          await hub('__tours__').addPublicTour(tour.id).catch(() => {});
          // الفورية والمنظم مشارك: ينتقل لغرفة الانتظار على طول
          const wait = spec.instant && play ? ((await TOURS.get(id).get().catch(() => null)) as Tour | null)?.waitRoom : undefined;
          return json({ id: tour.id, ...(wait ? { wait } : {}), ...(spec.pick && play ? { pick: true } : {}) });
        } finally {
          if (charged && !done) await bank.adjustCoins(user.uid, COINS.extraTour).catch((e) => console.log('tour refund', String(e)));
          if (!devAuth) await hub(user.uid).unlock('tourCreate').catch(() => {});
        }
      }
      // البطولة العامة (المطور بس): التسجيل مفتوح للكل لين موعد يحدده، لين ٦٤ فريق، وإشعار لكل المستخدمين
      if (pathname === '/tours/create-open') {
        if (!(await isDev())) return json({ error: 'forbidden' }, 403);
        const username = await usernameOf(user.uid);
        const now = Date.now();
        // فورية (hours): التسجيل يفتح الحين وينقفل بعد عدد الساعات، وبعدها تبدأ على طول وتمشي من مباراة لمباراة
        const hours = Number(b.hours);
        const rapid = Number.isFinite(hours) && hours > 0;
        const raw = { ...((b.spec ?? {}) as Record<string, unknown>), draw: false, instant: false, ...(rapid ? { startAt: 0, roundAt: undefined } : {}) };
        const clean = cleanSpec(raw, now);
        if (typeof clean === 'string') return json({ error: 'tour-spec', message: clean }, 400);
        const max = Math.round(Number(b.max));
        if (!(max >= TOUR_MIN && max <= OPEN_MAX)) return json({ error: 'tour-spec', message: `العدد الأقصى من ${TOUR_MIN} إلى ${OPEN_MAX}` }, 400);
        if (rapid && !(hours >= 0.25 && hours <= 72)) return json({ error: 'tour-spec', message: 'مدة التسجيل من ربع ساعة إلى ٧٢ ساعة' }, 400);
        const spec = rapid ? { ...clean, instant: true, seats: max, startAt: 0, roundAt: undefined, postpone: false, dayFrom: 0, dayTo: 24, slotMins: 20 } : clean;
        // موعد محدد: بداية التسجيل (اختياري، الحين لو ما انحدد) ونهايته
        const openAt = !rapid && Number(b.openAt) > now + 60_000 ? Number(b.openAt) : 0;
        const closeAt = rapid ? now + Math.round(hours * 3600_000) : Number(b.closeAt);
        if (!rapid && !(closeAt >= Math.max(now, openAt) + 10 * 60_000)) return json({ error: 'tour-spec', message: 'نهاية التسجيل لازم تكون بعد بدايته بـ١٠ دقايق على الأقل' }, 400);
        if (spec.startAt && spec.startAt < closeAt + 10 * 60_000) return json({ error: 'tour-spec', message: 'البداية لازم تكون بعد قفل التسجيل بـ١٠ دقايق على الأقل' }, 400);
        const id = TOURS.newUniqueId();
        const tour: Tour = { id: id.toString(), owner: { uid: user.uid, name: username || 'المطور' }, spec, players: [], entrants: [], matches: [], phase: 'invite', created: now, inviteBy: closeAt, month, open: { max, closeAt, ...(openAt ? { openAt } : {}) } };
        await TOURS.get(id).create(tour);
        await hub(user.uid).addTour(tour.id).catch(() => {});
        await hub('__tours__').addPublicTour(tour.id).catch(() => {});
        const game = GAME_NAMES[spec.kind] ?? spec.kind;
        const riyadh = (x: number) => { const d = new Date(x + 3 * 3600_000); const h = d.getUTCHours(); return `${d.getUTCDate()}/${d.getUTCMonth() + 1} الساعة ${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, '0')} ${h < 12 ? 'ص' : 'م'}`; };
        const text = openAt
          ? `بطولة جديدة: «${spec.name}» في ${game}. التسجيل يفتح ${riyadh(openAt)}`
          : rapid
          ? `بطولة جديدة: «${spec.name}» في ${game}. التسجيل مفتوح لين ${riyadh(closeAt)} وبعدها تبدأ على طول، سجل من صفحة البطولات`
          : `بطولة جديدة: «${spec.name}» في ${game}. التسجيل مفتوح، سجل من صفحة البطولات`;
        // اللي فاتحين التطبيق: داخل التطبيق، والباقين: إشعار الجوال (في الخلفية)
        await env.PRESENCE.get(env.PRESENCE.idFromName('global')).event({ type: 'tourOpen', id: tour.id, name: spec.name, game, text }).catch(() => {});
        const pushAll = (async () => {
          const uids = await new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT).listAllIds('users').catch(() => [] as string[]);
          for (const u of uids) {
            if (u === user.uid) continue;
            // اللي ما حدّث ما عنده صفحة البطولات: ما يوصله الإشعار
            if (!STAGING && env.HIDE_NEW === '1' && (await hub(u).appGen().catch(() => 0)) < 2) continue;
            await pushTo(env, u, 'بطولة جديدة 🏆', text, 'tourOpen').catch(() => {});
          }
        })();
        if (ctx) ctx.waitUntil(pushAll); else void pushAll;
        return json({ id: tour.id });
      }
      if (pathname === '/tours/mine') {
        const ids = await hub(user.uid).tours();
        const list = (await Promise.all(ids.slice(0, 30).map(async (id) => {
          const t = (await tourStub(id).get().catch(() => null)) as Tour | null;
          // اللي خلصت أو انلغت تبقى ٢٤ ساعة بعدها
          if (!t || tourGone(t, Date.now())) return null;
          const v = tourPublic(t, user.uid);
          return { id, name: v.name, game: v.game, kind: v.kind, phase: v.phase, owner: v.owner, isOwner: v.isOwner, myInvite: v.myInvite, next: v.next, champ: v.champ, teams: v.entrants.length || v.players.length };
        }))).filter((x) => x && (x.myInvite !== 'd' || x.isOwner));
        return json({ tours: list });
      }
      // تبويب البطولات: البطولات الشغالة أول، ثم اللي تنتظر الموافقات (اللي خلصت أو انلغت ما تطلع)
      if (pathname === '/tours/public') {
        const reg = hub('__tours__');
        const ids = await reg.publicTours();
        const now = Date.now();
        const gone: string[] = [];
        const list = (await Promise.all(ids.slice(0, 120).map(async (id) => {
          const t = (await tourStub(id).get().catch(() => null)) as Tour | null;
          // اللي خلصت أو انلغت: تبقى ٢٤ ساعة، بعدها تطلع من القائمة
          if (!t || tourGone(t, now)) { gone.push(id); return null; }
          const v = tourPublic(t, user.uid, now);
          const friendIn = t.players.some((p) => p.st !== 'd' && friendSet.has(p.uid));
          const live = t.matches.filter((m) => m.st === 'live').length;
          return { id, name: v.name, game: v.game, kind: v.kind, phase: v.phase, owner: v.owner, teams: v.entrants.length || v.players.filter((p) => p.st !== 'd').length,
            teamSize: t.spec.teamSize, format: t.spec.format, live, champ: v.champ, mine: v.entrants.some((e) => e.me) || v.isOwner || !!v.myInvite, friend: friendIn,
            next: t.matches.filter((m) => m.st === 'wait' && m.a && m.b).reduce((a, m) => Math.min(a, m.at), Infinity) };
        }))).filter((x): x is NonNullable<typeof x> => !!x);
        if (gone.length) await reg.removePublicTours(gone).catch(() => {});
        const rank = (x: (typeof list)[number]) => (x.phase === 'run' ? 0 : x.phase === 'invite' ? 1 : 2);
        list.sort((a, b) => rank(a) - rank(b) || Number(b.mine) - Number(a.mine) || Number(b.friend) - Number(a.friend) || b.live - a.live);
        return json({ tours: list.map((x) => ({ ...x, next: Number.isFinite(x.next) ? x.next : null })) });
      }
      if (!tid) return json({ error: 'bad-request' }, 400);
      const stub = tourStub(tid);
      if (pathname === '/tours/get') {
        const t = (await stub.get()) as Tour | null;
        if (!t) return json({ error: 'not-found' }, 404);
        return json({ tour: tourPublic(t, user.uid) });
      }
      if (pathname === '/tours/room') return json(await stub.room(user.uid));
      if (pathname === '/tours/respond') return res(await stub.respond(user.uid, b.ok === true));
      if (pathname === '/tours/register') {
        const username = await usernameOf(user.uid);
        if (!username) return json({ error: 'no-username' }, 400);
        const r = await stub.register(user.uid, username);
        if (!('error' in r)) await hub(user.uid).addTour(tid).catch(() => {});
        return res(r);
      }
      if (pathname === '/tours/unregister') return res(await stub.unregister(user.uid));
      // تسجيل كفريق: اسم الشريك، وتوصله دعوة
      if (pathname === '/tours/partner') {
        const username = await usernameOf(user.uid);
        const raw = String(b.username ?? '').trim();
        const entry = raw ? await new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT).get('usernames', usernameKey(raw)).catch(() => null) : null;
        const to = typeof entry?.uid === 'string' ? entry.uid : '';
        if (!to) return json({ error: 'ما لقينا لاعب بهذا الاسم' }, 400);
        const toName = String(entry?.username ?? raw);
        const r = await stub.partner(user.uid, username, to, toName);
        if (!('error' in r)) await hub(user.uid).addTour(tid).catch(() => {});
        return res(r);
      }
      if (pathname === '/tours/partner-answer') return res(await stub.partnerAnswer(user.uid, String(b.from ?? ''), b.ok === true));
      if (pathname === '/tours/cancel') {
        const r = await stub.cancel(user.uid);
        if ('error' in r) return json(r, 400);
        return json({ ok: true });
      }
      // الفورية باختيار الشركاء: طلب شراكة، الرد عليه، أو إلغاؤه
      if (pathname === '/tours/pick') return res(await stub.pick(user.uid, String(b.to ?? '')));
      if (pathname === '/tours/pick-answer') return res(await stub.pickAnswer(user.uid, String(b.from ?? ''), b.ok === true));
      if (pathname === '/tours/pick-cancel') return res(await stub.pickUndo(user.uid));
      if (pathname === '/tours/fill') return res(await stub.fill(user.uid, String(b.mode ?? '')));
      if (pathname === '/tours/round-time') return res(await stub.roundTime(user.uid, String(b.key ?? '').slice(0, 4), Number(b.at) || 0));
      const match = typeof b.match === 'string' ? b.match.slice(0, 20) : '';
      if (pathname === '/tours/postpone') return res(await stub.postpone(user.uid, match, Number(b.at) || 0));
      if (pathname === '/tours/postpone-answer') return res(await stub.answer(user.uid, match, b.ok === true));
      if (pathname === '/tours/watch') {
        const t = await stub.get();
        const tableId = await stub.tableOf(match);
        if (!t || !tableId) return json({ error: 'not-found' }, 404);
        return json({ tableId });
      }
      return json({ error: 'not-found' }, 404);
    }
    // لوحة المتصدرين: أعلى ١٠ بالفوز المتتالي لكل لعبة في الشهر، وأبطال الشهر الماضي أول ٣ أيام
    if (pathname === '/board' && request.method === 'POST') {
      const now = Date.now();
      const champions = await ensureChampions(env, now).catch(() => []);
      const board = await env.HUBS.get(env.HUBS.idFromName('__board__')).board(monthKey(now));
      const prev = prevMonthKey(now);
      return json({ month: monthKey(now), board, ...(dayOfMonth(now) <= 3 && champions.length ? { champions: { month: prev, name: monthName(prev), list: champions } } : {}) });
    }
    // حظر لاعب من طاولاتك (من ملفه الشخصي)
    if (pathname === '/bans/add' && request.method === 'POST') {
      const target = String((await body()).uid ?? '');
      if (!target || target === user.uid) return json({ error: 'bad-request' }, 400);
      const name = await usernameOf(target).catch(() => '');
      if (!name) return json({ error: 'user-not-found' }, 404);
      await hub(user.uid).ban(target, name);
      return json({ ok: true });
    }

    if (pathname === '/friends/list' && request.method === 'POST') await devCleanup();
    if (pathname === '/friends/list' && request.method === 'POST') {
      const state = await hub(user.uid).getState();
      // الصديق المتصل وفي طاولة: نرسل الطاولة (يدخلها صاحبه بالضغط المطوّل على اسمه)
      const friends = await Promise.all(state.friends.map(async (f) => {
        // المشترك اللي أخفى ظهوره: يبان غير متصل لأصدقائه
        const online = await hub(f.uid).isOnline() && !(await hub(f.uid).isHidden());
        const tableId = online ? await hub(f.uid).currentTable() : null;
        const t = tableId ? await env.TABLES.get(env.TABLES.idFromString(tableId)).friendTable(f.uid, user.uid).catch(() => null) : null;
        return { ...f, online, ...(tooOld(t) ? { tableId, tablePrivate: t!.isPrivate } : t ? { tableId: t.tableId ?? tableId, tablePrivate: t.isPrivate, tableKind: t.kind, tableVariant: t.variant, ...(t.tour ? { tableTour: t.tour } : {}) } : {}) };
      }));
      return json({ ...state, friends });
    }

    // قائمة المتصلين في التطبيق: كل لاعب وطاولته (اللعبة، وعامة أو خاصة) — مثل قائمة الأصدقاء
    if (pathname === '/online/list' && request.method === 'POST') {
      const all = await env.PRESENCE.get(env.PRESENCE.idFromName('global')).players();
      // قائمة المتصلين بأسمائهم للكل (والطاولة الخاصة تطلع «خاصة» بدون تفاصيل)
      // نجيب طاولات أول ٣٠٠ بس (الباقي يطلع بدون طاولة) عشان ما يثقل الطلب
      const players = await Promise.all(all.map(async (p, i) => {
        const base = { ...p, me: p.uid === user.uid };
        if (i >= 300) return base;
        const tableId = await hub(p.uid).currentTable().catch(() => null);
        const t = tableId ? await env.TABLES.get(env.TABLES.idFromString(tableId)).friendTable(p.uid, user.uid).catch(() => null) : null;
        return tooOld(t) ? { ...base, tableId, tablePrivate: t!.isPrivate } : t ? { ...base, tableId: t.tableId ?? tableId, tablePrivate: t.isPrivate, tableKind: t.kind, tableVariant: t.variant } : base;
      }));
      players.sort((a, b) => Number(b.me) - Number(a.me) || a.username.localeCompare(b.username, 'ar'));
      return json({ count: all.length, players });
    }

    // المحظورون: من حظرهم اللاعب من طاولاته، ورفع الحظر
    if (pathname === '/bans/list' && request.method === 'POST') {
      return json({ bans: await hub(user.uid).bans() });
    }
    if (pathname === '/bans/remove' && request.method === 'POST') {
      const target = String((await body()).uid ?? '');
      if (!target) return json({ error: 'bad-request' }, 400);
      await hub(user.uid).unban(target);
      return json({ ok: true });
    }

    if (pathname === '/friends/request' && request.method === 'POST') {
      const target = await uidOfUsername(String((await body()).username ?? '').trim());
      if (!target) return json({ error: 'user-not-found' }, 404);
      if (target.uid === user.uid) return json({ error: 'self' }, 400);
      if (await hub(user.uid).isFriend(target.uid)) return json({ error: 'already-friends' }, 400);
      const myName = await usernameOf(user.uid);
      if (!myName) return json({ error: 'no-username' }, 400);
      // حساب المطور: ما يستقبل طلبات صداقة، وهو اللي يضيف (يصير صديق على طول بدون طلب)
      if (await isDevUid(target.uid)) return json({ error: 'requests-off' }, 403);
      if (await isDev()) {
        await hub(user.uid).addFriend(target);
        await hub(target.uid).addFriend({ uid: user.uid, username: myName }, `أضافك ${myName} لأصدقائه`);
        return json({ ok: true, friends: true });
      }
      // إن كان أرسل لي طلباً من قبل: نصبح أصدقاء مباشرة
      if (await hub(user.uid).hasRequestFrom(target.uid)) {
        await hub(user.uid).addFriend(target);
        await hub(target.uid).addFriend({ uid: user.uid, username: myName }, `أصبحت أنت و${myName} أصدقاء`);
        return json({ ok: true, friends: true });
      }
      if (!(await hub(target.uid).addRequest({ uid: user.uid, username: myName }))) return json({ error: 'request-blocked' }, 429);
      await hub(user.uid).noteSentRequest(target.uid);
      return json({ ok: true });
    }

    // الطلبات اللي أرسلتها وللحين ما انردت (اللي انقبلت أو انرفضت تنشال من القائمة)
    if (pathname === '/friends/sent' && request.method === 'POST') {
      const sent = await hub(user.uid).sentRequests();
      const checked = await Promise.all(sent.slice(-100).map(async (u) => {
        const pending = await hub(u).hasRequestFrom(user.uid).catch(() => true);
        const username = pending ? await usernameOf(u).catch(() => '') : '';
        return { uid: u, pending, username };
      }));
      // الطلب انرد: نشيله
      await hub(user.uid).forgetSentRequests(checked.filter((r) => !r.pending).map((r) => r.uid));
      const list = checked.filter((r) => r.pending && r.username).map(({ uid, username }) => ({ uid, username })).reverse();
      return json({ sent: list });
    }

    // إلغاء طلب صداقة أرسلته: ينشال من عند الطرف الثاني (بدون ما يحسب رفض)
    if (pathname === '/friends/cancel' && request.method === 'POST') {
      const other = String((await body()).uid ?? '');
      if (!other) return json({ error: 'bad-request' }, 400);
      if (await hub(other).hasRequestFrom(user.uid)) await hub(other).removeRequest(user.uid);
      await hub(user.uid).forgetSentRequests([other]);
      return json({ ok: true });
    }

    if (pathname === '/friends/respond' && request.method === 'POST') {
      const b = await body();
      const from = String(b.uid ?? '');
      if (!(await hub(user.uid).hasRequestFrom(from))) return json({ error: 'no-request' }, 400);
      const state = await hub(user.uid).getState();
      // الاسم الحالي (مو المحفوظ وقت الطلب: ممكن غيّر اسمه وصار اسمه القديم لغيره)
      const fromName = (await usernameOf(from).catch(() => '')) || state.requests.find((r) => r.uid === from)!.username;
      if (b.accept === true) {
        const myName = await usernameOf(user.uid);
        await hub(user.uid).addFriend({ uid: from, username: fromName });
        await hub(from).addFriend({ uid: user.uid, username: myName }, `قبل ${myName} طلب صداقتك`);
      } else {
        await hub(user.uid).removeRequest(from, true);
      }
      return json({ ok: true });
    }

    if (pathname === '/friends/remove' && request.method === 'POST') {
      const other = String((await body()).uid ?? '');
      await hub(user.uid).removeFriend(other);
      await hub(other).removeFriend(user.uid);
      return json({ ok: true });
    }

    // دعوة صديق متصل للطاولة: عملة من المالك، والدعوة تصل للصديق فوراً
    const inviteFriendMatch = pathname.match(/^\/tables\/([0-9a-f]{64})\/inviteFriend$/);
    if (inviteFriendMatch && request.method === 'POST') {
      const b = await body();
      const friend = String(b.uid ?? '');
      // صديق من الطرفين: لو أحدهم حذف الثاني (حتى لو بقى عند الثاني بالغلط) ما توصل الدعوة
      if (!(await hub(user.uid).isFriend(friend)) || !(await hub(friend).isFriend(user.uid))) return json({ error: 'not-friends' }, 400);
      // الدعوة تصل داخل التطبيق، ومعها إشعار على جواله دائماً (حتى لو يبان متصل: يمكن التطبيق في الخلفية
      // أو انقفل للتو). والتطبيق المفتوح ما يعرض الإشعار، فما تتكرر الدعوة
      const online = await hub(friend).isOnline();
      const tokens = await hub(friend).pushTokens();
      if (!online && !tokens.length) return json({ error: 'offline' }, 400);
      const tableId = inviteFriendMatch[1];
      // طاولة لعبة جديدة: النسخة القديمة ما تعرفها، فصاحبها لازم يحدّث أول
      const need = await env.TABLES.get(env.TABLES.idFromString(tableId)).needsGen().catch(() => 0);
      if (need && (await hub(friend).appGen()) < need) return json({ error: 'needs-update', message: 'صديقك يحتاج يحدّث التطبيق' }, 400);
      // دعوة لنفس الشخص مرة وحدة كل ١٠ دقائق (مدة صلاحية الدعوة)
      const wait = await hub(user.uid).inviteCooldown(friend, false);
      if (wait > 0) return json({ error: 'invite-wait', minutes: Math.ceil(wait / 60) }, 429);
      // يمكن أن تحجز الدعوة مقعداً محدداً (من شاشة المقاعد)
      const seat = typeof b.seat === 'number' ? b.seat : undefined;
      const toName = await usernameOf(friend).catch(() => '');
      const r = await env.TABLES.get(env.TABLES.idFromString(tableId)).createInvite(user.uid, seat, toName || undefined);
      if ('error' in r) return json(r, r.error === 'not-enough-coins' ? 402 : 400);
      const fromName = await usernameOf(user.uid);
      // نوع اللعبة مع الدعوة: «فلان دعاك لطاولة بلوت» (داخل التطبيق وفي الإشعار)
      const game = (await env.TABLES.get(env.TABLES.idFromString(tableId)).gameName().catch(() => '')) || 'بلوت';
      await hub(friend).pushInvite({ tableId, code: r.code, fromUid: user.uid, fromName, at: Date.now(), game });
      // انرسلت الدعوة: يبدأ عدّاد العشر دقائق لهالشخص
      await hub(user.uid).inviteCooldown(friend);
      // للتشخيص (بلا أي بيانات شخصية): هل لجواله رمز إشعارات؟
      console.log('invite push', JSON.stringify({ online, tokens: tokens.length }));
      if (tokens.length) {
        // الإشعار بلغة المستلم
        const lang = asLang((await new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT).get('users', friend).catch(() => null))?.lang);
        const dead = await sendPush(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT ?? '', tokens, {
          ...invitePush(lang, fromName, game), data: { type: 'invite', tableId },
        }).catch((e) => { console.log('push failed', String(e)); return []; });
        await hub(friend).removePushTokens(dead);
      }
      return json({ ok: true });
    }

    // هل ما زلت عضواً في الطاولة؟ (يستخدمه التطبيق ليفرّق بين انقطاع الشبكة وإغلاق الطاولة)
    const memberMatch = pathname.match(/^\/tables\/([0-9a-f]{64})\/member$/);
    if (memberMatch) {
      return json({ member: await env.TABLES.get(env.TABLES.idFromString(memberMatch[1])).isMember(user.uid) });
    }

    // المحادثة الصوتية: تمرير طلبات WebRTC إلى Cloudflare Realtime عبر غرفة الطاولة
    const voiceMatch = pathname.match(/^\/tables\/([0-9a-f]{64})\/voice$/);
    if (voiceMatch && request.method === 'POST') {
      const b = (await body()) as unknown as VoiceRequest;
      try {
        const t0 = Date.now();
        // غرفة الصوت مستقلة عن غرفة اللعب: الطاولة تأكد العضوية بس (قراءة)، والباقي كله في غرفة الصوت
        // حظر المطوّر من المحادثة الصوتية: يسمع بس، ما يقدر يفتح الميكروفون
        // والانضمام (session): نعرف من أوله إذا هو محظور، فتطبيقه يفتح المايك على طول بدون ما ينتظر موافقة كل مرة
        let micBanned: string | undefined;
        if (b.op === 'session' || b.op === 'publish' || (b.op === 'mute' && b.muted !== true)) {
          const until = (await env.PRESENCE.get(env.PRESENCE.idFromName('global')).banGet(user.uid).catch(() => ({} as Partial<Record<BanType, number>>))).voice;
          if (until !== undefined) {
            // الطاولة تعرف إنه محظور: يظهر للكل مكتوم (مثل كتم المالك)، وتطبيقه يمنعه يفتح المايك من أول ضغطة
            await env.TABLES.get(env.TABLES.idFromString(voiceMatch[1])).devBan(user.uid, [], true).catch(() => {});
            micBanned = banMessage('voice', until, Date.now());
            // يقدر ينضم ويسمع، بس ما يفتح المايك
            if (b.op !== 'session') return json({ error: 'voice-banned', message: micBanned }, 400);
          }
        }
        const info = await env.TABLES.get(env.TABLES.idFromString(voiceMatch[1])).voiceInfo(user.uid);
        const res = await env.VOICES.get(env.VOICES.idFromName(voiceMatch[1])).voice(voiceMatch[1], user.uid, b, info);
        const out = micBanned && res && typeof res === 'object' ? { ...(res as Record<string, unknown>), micBanned } : res;
        // للتشخيص (بلا بيانات مستخدم): نوع الطلب، وهل جاء بعرض من التطبيق، والمدة
        console.log('voice ok', b.op, b.offer ? 'offer' : '-', `${Date.now() - t0}ms`);
        return json(out);
      } catch (e) {
        const code = (e as Error).message;
        console.error('voice', code);
        // آخر خطأ صوتي (بلا بيانات مستخدم) للتشخيص عبر /api/voice-status
        // وأخطاء الانضمام كلها (حتى رموز الخادم): عشان رمز الخطأ اللي يطلع للاعب نلقاه هنا بوقته
        if (code.startsWith('realtime:') || b.op === 'session') {
          await env.HUBS.get(env.HUBS.idFromName('__voice__')).setNote(`${new Date().toISOString()} ${b.op} ${code}`).catch(() => {});
        }
        return json({ error: code.startsWith('realtime:') ? 'voice-failed' : code }, 400);
      }
    }

    // ───── شراء العملات من داخل التطبيق ─────
    // معرّف ثابت يُرفق بالشراء ليرتبط بحساب صاحبه (لا يكشف هويته)
    if (pathname === '/purchases/account-token') {
      return json({ token: await accountTokenFor(user.uid) });
    }

    // التحقق من الشراء مع Google/Apple ثم إضافة العملات مرة واحدة فقط
    if (pathname === '/purchases/verify' && request.method === 'POST') {
      const b = await body();
      const platform = String(b.platform ?? '');
      let v: VerifiedPurchase;
      try {
        if (platform === 'android') v = await verifyGoogle(env, String(b.productId ?? ''), String(b.purchaseToken ?? ''));
        else if (platform === 'ios') v = await verifyApple(env, String(b.transactionId ?? ''), await sandboxOk());
        else return json({ error: 'bad-request' }, 400);
      } catch (e) {
        console.error('purchase verify', (e as Error).message);
        await env.HUBS.get(env.HUBS.idFromName('__purchase__')).setNote(`${new Date().toISOString()} ${platform} ${(e as Error).message}`).catch(() => {});
        return json({ error: (e as Error).message === 'sandbox-disabled' ? 'sandbox-disabled' : 'not-verified' }, 400);
      }
      // هدية الباقة الاحترافية لها مسارها (/gift/verify): هنا العملات بس، فما نستهلكها بالغلط
      if (v.coins <= 0) return json({ error: 'not-coins' }, 400);
      if (v.accountToken && v.accountToken !== (await accountTokenFor(user.uid))) return json({ error: 'other-account' }, 403);
      const db = new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT);
      const fresh = await db.createIfMissing('purchases', v.id, { uid: user.uid, productId: v.productId, coins: v.coins, at: new Date() });
      if (fresh) {
        try {
          await db.adjustCoins(user.uid, v.coins);
        } catch (e) {
          await db.remove('purchases', v.id).catch(() => {}); // نسمح بإعادة المحاولة
          throw e;
        }
      }
      if (platform === 'android') await consumeGoogle(env, v.productId, String(b.purchaseToken)).catch((e) => console.error('consume', e));
      return json({ ok: true, coins: v.coins, duplicate: !fresh });
    }

    // ───── المساعدة والدعم: شكوى أو استفسار، يرد عليها المطور ─────
    const support = () => env.HUBS.get(env.HUBS.idFromName('__support__'));
    // ───── إعلان المطور: رسالة توصل لكل مستخدمي التطبيق مرة وحدة (بدون رد ولا تفاعل) ─────
    const announceHub = () => env.HUBS.get(env.HUBS.idFromName('__announce__'));
    // ───── صفحة التنبيهات (الجرس في الرئيسية): آخر ٢٤ ساعة ─────
    if (pathname === '/me/notes' && request.method === 'GET') return json(await notesFor(env, user.uid));
    if (pathname === '/me/notes/seen' && request.method === 'POST') {
      await env.HUBS.get(env.HUBS.idFromName(user.uid)).markNotesSeen(Date.now());
      return json({ ok: true });
    }
    if (pathname === '/me/announce' && request.method === 'GET') {
      await devCleanup();
      return json({ announce: await announceHub().getAnnounce(), dev: await isDev() });
    }
    // ───── تنبيهات التحديث (worker/src/app-update.ts): التطبيق يسأل كل ما انفتح ─────
    if (pathname === '/me/update' && request.method === 'GET') {
      const u = await announceHub().getUpdate();
      const p = url.searchParams.get('p'), v = url.searchParams.get('v');
      const due = screenFor(u, p, v);
      return json({ update: due && (await isDev()) ? screenFor(u, p, v, true) : due });
    }
    if (pathname === '/admin/update') {
      if (!(await isDev())) return json({ error: 'forbidden' }, 403);
      if (request.method === 'GET') return json({ update: await announceHub().getUpdate() });
      const next = parseUpdate(await body(), Date.now());
      if (!next) return json({ error: 'bad-request' }, 400);
      // ما نطلب نسخة أحدث من اللي في متجر آبل: كان الكل ينقفل عليه بدون ما يلقى تحديث
      if (next.screen && next.screen.on !== 'android') {
        const live = await fetch('https://itunes.apple.com/lookup?id=6828045074&country=sa').then((r) => r.json()).catch(() => null) as { results?: { version?: string }[] } | null;
        const store = live?.results?.[0]?.version;
        if (isVersion(store) && older(store, next.screen.min)) return json({ error: 'not-in-store', store }, 400);
      }
      await announceHub().setUpdate(next);
      return json({ ok: true, update: next });
    }
    if (pathname === '/admin/announce' && request.method === 'POST') {
      if (!(await isDev())) return json({ error: 'forbidden' }, 403);
      const b = await body();
      const text = typeof b.text === 'string' ? b.text.trim().slice(0, 1000) : '';
      // نص فاضي: يمسح الإعلان (ما يطلع لأحد بعدها)
      if (!text) { await announceHub().setAnnounce(null); return json({ ok: true, cleared: true }); }
      const a = { id: Date.now(), text };
      await announceHub().setAnnounce(a);
      await env.PRESENCE.get(env.PRESENCE.idFromName('global')).announce(a).catch(() => {});
      await publicNote(env, { kind: 'dev', text }).catch(() => {});
      return json({ ok: true, id: a.id });
    }
    // حساب المطور: يلغي كل صداقاته (من عنده ومن عندهم) والطلبات الواصلة له
    if (pathname === '/admin/clear-friends' && request.method === 'POST') {
      if (!(await isDev())) return json({ error: 'forbidden' }, 403);
      const ids = await hub(user.uid).clearFriends();
      await Promise.all(ids.map((f) => hub(f).removeFriend(user.uid).catch(() => {})));
      return json({ ok: true, removed: ids.length });
    }
    if (pathname === '/support/create' && request.method === 'POST') {
      const b = (await request.json().catch(() => ({}))) as { kind?: unknown; text?: unknown; images?: unknown; target?: unknown };
      const kind = b.kind === 'complaint' ? 'complaint' : 'question';
      const text = typeof b.text === 'string' ? b.text.trim().slice(0, 20000) : '';
      if (!text) return json({ error: 'empty' }, 400);
      // حد للتذاكر (كل التذاكر في مركز واحد): ٥ مفتوحة بالمرة، و١٠ باليوم
      const counts = await support().supportCounts(user.uid);
      if (counts.open >= 5 || counts.today >= 10) return json({ error: 'too-many-tickets' }, 429);
      const raw = Array.isArray(b.images) ? b.images.slice(0, 4) : [];
      const images: ArrayBuffer[] = [];
      for (const img of raw) {
        if (typeof img !== 'string' || img.length > 3_000_000) return json({ error: 'bad-image' }, 400);
        let bytes: Uint8Array;
        try { bytes = Uint8Array.from(atob(img), (c) => c.charCodeAt(0)); } catch { return json({ error: 'bad-image' }, 400); }
        const ok = (bytes[0] === 0xff && bytes[1] === 0xd8) || (bytes[0] === 0x89 && bytes[1] === 0x50);
        if (!ok) return json({ error: 'bad-image' }, 400);
        images.push(bytes.buffer as ArrayBuffer);
      }
      const username = await usernameOf(user.uid).catch(() => '');
      // بلاغ من ملف لاعب: نرفق اللاعب المبلّغ عنه (يقدر المطور يحظره من التذكرة)
      const targetUid = typeof b.target === 'string' && b.target !== user.uid ? b.target : '';
      const targetName = targetUid ? await usernameOf(targetUid).catch(() => '') : '';
      const id = await support().supportCreate({ uid: user.uid, username, kind, text, ...(targetName ? { target: { uid: targetUid, name: targetName } } : {}) }, images);
      return json({ ok: true, id });
    }
    // تذاكري (أو كل التذاكر للمطور مع all: true)
    if (pathname === '/support/list' && request.method === 'POST') {
      const b = await body();
      const dev = await isSupport();
      const all = b.all === true && dev;
      // قائمة المطور: التذاكر المغلقة تنشال منها (صاحبها يشوفها «مغلقة» في تذاكره)
      const tickets = (await support().supportList(all ? undefined : user.uid)).filter((t) => !all || t.status !== 'closed');
      return json({ tickets, dev, canBan: await isDev() });
    }
    // حظر المطوّر من تذكرة البلاغ: الدردشة الكتابية أو الصوتية أو تسجيل القيد، لمدة (يوم، أسبوع، شهر) أو دائم
    if ((pathname === '/support/ban' || pathname === '/support/unban' || pathname === '/support/ban-status') && request.method === 'POST') {
      if (!(await isDev())) return json({ error: 'not-found' }, 404);
      const b = await body();
      // الهدف: من تذكرة بلاغ (id)، أو مباشرة بمعرّف اللاعب (uid) من قائمة اللاعب في الطاولة
      let target: { uid: string; name: string } | undefined;
      if (typeof b.uid === 'string' && b.uid.length > 3 && b.uid.length < 129) {
        const name = await usernameOf(b.uid).catch(() => '');
        if (!name) return json({ error: 'not-found' }, 404);
        target = { uid: b.uid, name };
      } else target = (await support().supportGet(String(b.id ?? '')))?.target;
      if (!target) return json({ error: 'not-found' }, 404);
      // ما ينحظر المطور ولا نفسك
      if (target.uid === user.uid || (await isDevUid(target.uid))) return json({ error: 'forbidden' }, 403);
      const presence = env.PRESENCE.get(env.PRESENCE.idFromName('global'));
      if (pathname === '/support/ban') {
        const types = (Array.isArray(b.types) ? b.types : []).filter((x): x is BanType => BAN_TYPES.includes(x as BanType));
        const days = BAN_DAYS.includes(Number(b.days)) ? Number(b.days) : 1;
        if (!types.length) return json({ error: 'bad-request' }, 400);
        await presence.banSet(target.uid, target.name, types, days);
      } else if (pathname === '/support/unban') await presence.banRemove(target.uid);
      const ban = await presence.banGet(target.uid);
      // يطبق على طول في طاولته الحالية: يوقف الكلام لو فاتح المايك، ويجيه تنبيه بوش انحظر منه
      if (pathname !== '/support/ban-status') {
        const tableId = await hub(target.uid).currentTable().catch(() => null);
        if (tableId && /^[0-9a-f]{64}$/.test(tableId)) {
          const now = Date.now();
          const notices = (Object.keys(ban) as BanType[]).map((k) => banMessage(k, ban[k]!, now));
          await env.TABLES.get(env.TABLES.idFromString(tableId)).devBan(target.uid, notices, ban.voice !== undefined).catch((e) => console.error('devBan', (e as Error).message));
        }
      }
      return json({ ok: true, ban });
    }
    // صورة مرفقة (لصاحب التذكرة أو المطور)
    const supImg = pathname.match(/^\/support\/image\/([a-z0-9]{4,20})\/([0-3])$/);
    if (supImg) {
      const t = await support().supportGet(supImg[1]);
      if (!t || (t.uid !== user.uid && !(await isSupport()))) return json({ error: 'not-found' }, 404);
      const img = await support().supportImage(supImg[1], Number(supImg[2]));
      if (!img) return json({ error: 'not-found' }, 404);
      const bytes = new Uint8Array(img);
      return new Response(img, { headers: { 'Content-Type': bytes[0] === 0x89 ? 'image/png' : 'image/jpeg', 'Cache-Control': 'private, max-age=86400' } });
    }
    // رد: المطور يرد على أي تذكرة (ويوصل لصاحبها تنبيه وإشعار)، وصاحب التذكرة يرد على تذكرته
    if (pathname === '/support/reply' && request.method === 'POST') {
      const b = await body();
      const id = String(b.id ?? ''); const text = String(b.text ?? '').trim().slice(0, SUPPORT_REPLY_MAX_CHARS);
      if (!text) return json({ error: 'empty' }, 400);
      const t = await support().supportGet(id);
      if (!t) return json({ error: 'not-found' }, 404);
      const dev = await isSupport();
      if (!dev && t.uid !== user.uid) return json({ error: 'not-found' }, 404);
      const from = dev && t.uid !== user.uid ? 'dev' : 'user';
      const updated = await support().supportReply(id, from, text);
      // التذكرة امتلأت أو ردود كثيرة: صاحبها يفتح تذكرة جديدة أو ينتظر
      if (updated === 'ticket-full' || updated === 'too-many-replies') return json({ error: updated }, 429);
      if (from === 'dev') {
        const note = `وصلك رد من الدعم على ${t.kind === 'complaint' ? 'شكواك' : 'استفسارك'}`;
        await hub(t.uid).notify(note).catch(() => {});
        const tokens = await hub(t.uid).pushTokens().catch(() => [] as string[]);
        if (tokens.length) {
          const lang = asLang((await new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT).get('users', t.uid).catch(() => null))?.lang);
          const dead = await sendPush(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT ?? '', tokens, { ...supportPush(lang, t.kind === 'complaint'), data: { type: 'support' } }).catch(() => [] as string[]);
          await hub(t.uid).removePushTokens(dead).catch(() => {});
        }
      }
      return json({ ok: true, ticket: updated });
    }
    if (pathname === '/support/close' && request.method === 'POST') {
      const b = await body();
      const t = await support().supportGet(String(b.id ?? ''));
      if (!t || (t.uid !== user.uid && !(await isSupport()))) return json({ error: 'not-found' }, 404);
      await support().supportClose(t.id);
      return json({ ok: true });
    }

    // ───── الباقة الاحترافية ─────
    // حالة الباقة: متى تنتهي (0 = مو مشترك)
    if (pathname === '/pro/status') {
      const profile = devAuth ? null : await new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT).get('users', user.uid);
      const proUntil = Number(profile?.proUntil ?? 0);
      return json({ pro: isPro(proUntil), proUntil });
    }

    // إعدادات الباقة: إخفاء الظهور (ما تطلع في المتصلين ولا يبانك أصدقاؤك متصل)
    if (pathname === '/pro/settings' && request.method === 'POST') {
      const b = await body();
      const proUntil = devAuth ? Date.now() + 86_400_000 : Number((await new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT).get('users', user.uid))?.proUntil ?? 0);
      if (typeof b.hideOnline === 'boolean') {
        // إخفاء الظهور انلغى: النسخ القديمة لو طلبت الإخفاء ما يصير شي (الكل يظهر)
        await hub(user.uid).setHidden(0);
      }
      return json({ hideOnline: await hub(user.uid).isHidden() });
    }

    // التحقق من الاشتراك الشهري مع Google/Apple وحفظ تاريخ نهايته. التطبيق يناديه بعد الشراء،
    // وكل ما انفتح (عشان التجديد التلقائي والإلغاء)، ومن «استعادة المشتريات»
    if (pathname === '/pro/verify' && request.method === 'POST') {
      const b = await body();
      const platform = String(b.platform ?? '');
      let v: VerifiedSub;
      try {
        if (platform === 'android') v = await verifyGoogleSub(env, String(b.purchaseToken ?? ''));
        else if (platform === 'ios') v = await verifyAppleSub(env, String(b.transactionId ?? ''), await sandboxOk());
        else return json({ error: 'bad-request' }, 400);
      } catch (e) {
        console.error('sub verify', (e as Error).message);
        await env.HUBS.get(env.HUBS.idFromName('__purchase__')).setNote(`${new Date().toISOString()} sub ${platform} ${(e as Error).message}`).catch(() => {});
        return json({ error: (e as Error).message === 'sandbox-disabled' ? 'sandbox-disabled' : 'not-verified' }, 400);
      }
      if (v.accountToken && v.accountToken !== (await accountTokenFor(user.uid))) return json({ error: 'other-account' }, 403);
      const db = new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT);
      // الاشتراك الواحد لحساب واحد: أول حساب يسجله يبقى صاحبه
      await db.createIfMissing('subscriptions', v.id, { uid: user.uid, platform, at: new Date() });
      const owner = await db.get('subscriptions', v.id);
      if (owner?.uid !== user.uid) return json({ error: 'other-account' }, 403);
      const profile = await db.get('users', user.uid);
      const proUntil = proUntilOf(v.until, profile?.proGiftUntil);
      await db.update('users', user.uid, { proSubUntil: v.until, proUntil });
      // الإخفاء يمتد مع التجديد
      await hub(user.uid).extendHidden(proUntil).catch(() => {});
      return json({ ok: true, pro: isPro(proUntil), proUntil });
    }

    // الإهداء: نتأكد من اسم المستخدم قبل الدفع (يرجع الاسم كما هو مسجل)
    if (pathname === '/gift/lookup' && request.method === 'POST') {
      const b = await body();
      const db = new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT);
      const entry = await db.get('usernames', usernameKey(String(b.username ?? '')));
      const uid = String(entry?.uid ?? '');
      if (!uid) return json({ found: false });
      return json({ found: true, uid, username: await usernameOf(uid), self: uid === user.uid });
    }

    // إهداء الباقة: شراء لمرة وحدة يدفعه لاعب، ويضيف شهر للاعب اللي كتب اسمه (ما يتجدد تلقائياً)
    if (pathname === '/gift/verify' && request.method === 'POST') {
      const b = await body();
      const platform = String(b.platform ?? '');
      const db = new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT);
      // المستلم أولاً: لو الاسم غلط ما نستهلك الشراء، فيقدر يعيد بالاسم الصحيح
      const to = String((await db.get('usernames', usernameKey(String(b.username ?? ''))))?.uid ?? '');
      if (!to) return json({ error: 'no-such-user' }, 404);
      let v: VerifiedPurchase;
      try {
        if (platform === 'android') v = await verifyGoogle(env, PRO_GIFT_ID, String(b.purchaseToken ?? ''));
        else if (platform === 'ios') v = await verifyApple(env, String(b.transactionId ?? ''), await sandboxOk());
        else return json({ error: 'bad-request' }, 400);
        if (v.productId !== PRO_GIFT_ID) throw new Error('not-a-gift');
      } catch (e) {
        console.error('gift verify', (e as Error).message);
        await env.HUBS.get(env.HUBS.idFromName('__purchase__')).setNote(`${new Date().toISOString()} gift ${platform} ${(e as Error).message}`).catch(() => {});
        return json({ error: (e as Error).message === 'sandbox-disabled' ? 'sandbox-disabled' : 'not-verified' }, 400);
      }
      if (v.accountToken && v.accountToken !== (await accountTokenFor(user.uid))) return json({ error: 'other-account' }, 403);
      // سجل الشراء يُنشأ مرة وحدة (ذرّياً) قبل إضافة الشهر، فما تتكرر الهدية
      const fresh = await db.createIfMissing('purchases', v.id, { uid: user.uid, productId: v.productId, giftTo: to, coins: 0, at: new Date() });
      let proUntil = 0;
      if (fresh) {
        try {
          const profile = await db.get('users', to);
          if (!profile) throw new Error('no-profile');
          const proGiftUntil = extendGift(profile.proGiftUntil);
          proUntil = proUntilOf(profile.proSubUntil, proGiftUntil);
          await db.update('users', to, { proGiftUntil, proUntil });
        } catch (e) {
          await db.remove('purchases', v.id).catch(() => {}); // نسمح بإعادة المحاولة
          throw e;
        }
        // المستلم يعرف: تنبيه داخل التطبيق، وإشعار على جواله
        const fromName = await usernameOf(user.uid).catch(() => '');
        const text = `${fromName || 'لاعب'} أهداك الباقة الاحترافية لمدة شهر`;
        await hub(to).notify(text).catch(() => {});
        const tokens = await hub(to).pushTokens().catch(() => [] as string[]);
        if (tokens.length) {
          const lang = asLang((await new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT).get('users', to).catch(() => null))?.lang);
          const dead = await sendPush(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT ?? '', tokens, { ...giftPush(lang, fromName), data: { type: 'gift' } }).catch(() => [] as string[]);
          await hub(to).removePushTokens(dead).catch(() => {});
        }
      }
      if (platform === 'android') await consumeGoogle(env, v.productId, String(b.purchaseToken)).catch((e) => console.error('consume', e));
      return json({ ok: true, duplicate: !fresh, proUntil });
    }

    // حذف الحساب نهائياً (مطلب Google Play وApp Store): الملف، اسم المستخدم، الأصدقاء، وحساب الدخول
    if (pathname === '/me/delete' && request.method === 'POST') {
      if (devAuth) return json({ ok: true });
      const db = new Firestore(env.FIREBASE_PROJECT_ID, env.FIREBASE_SERVICE_ACCOUNT);
      return (await deleteAccount(env, db, user.uid)) ? json({ ok: true }) : json({ error: 'auth-delete-failed' }, 500);
    }

    // قبول/رفض دعوة طاولة
    // رمز إشعارات هذا الجهاز (بعد ما يسمح المستخدم بالإشعارات)
    // سجّل دخول من هالجوال: يصير جوال الحساب، والجوالات الثانية يتسجل خروجها
    if (pathname === '/profile/claim-device' && request.method === 'POST') {
      const device = String((await body()).device ?? '').slice(0, 64);
      if (!device) return json({ error: 'bad-request' }, 400);
      await hub(user.uid).claimDevice(device);
      return json({ ok: true });
    }

    // التطبيق وصله «انسجل خروجك»: يتأكد إن جواله فعلاً مو جوال الحساب قبل ما يطلع
    if (pathname === '/profile/device-status' && request.method === 'POST') {
      const device = String((await body()).device ?? '').slice(0, 64);
      return json({ current: await hub(user.uid).isCurrentDevice(device) });
    }

    if (pathname === '/profile/push-token' && request.method === 'POST') {
      console.log('push token registered');
      const b = await body();
      const token = String(b.token ?? '');
      if (token.length < 20 || token.length > 4096) return json({ error: 'bad-request' }, 400);
      await hub(user.uid).addPushToken(token);
      // رمز الجهاز يتبع آخر حساب سجّل فيه: نشيله من الحساب السابق (جوال انباع أو تغيّر صاحبه، ما توصله إشعارات غيره)
      const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))].map((x) => x.toString(16).padStart(2, '0')).join('');
      const prev = await hub('__pushTokens__').claimToken(hash, user.uid).catch(() => null);
      if (prev) await hub(prev).removePushToken(token).catch(() => {});
      return json({ ok: true });
    }

    if (pathname === '/invites/respond' && request.method === 'POST') {
      const b = await body();
      const tableId = String(b.tableId ?? '');
      if (!/^[0-9a-f]{64}$/.test(tableId)) return json({ error: 'bad-request' }, 400);
      const invite = await hub(user.uid).takeInvite(tableId);
      if (!invite) return json({ error: 'no-invite' }, 400);
      if (b.accept !== true) return json({ ok: true });
      const username = await usernameOf(user.uid);
      if (!username) return json({ error: 'no-username' }, 400);
      const r = await env.TABLES.get(env.TABLES.idFromString(tableId)).joinTable({ uid: user.uid, username }, invite.code);
      if (!('error' in r)) await hub(user.uid).setTable(tableId);
      return 'error' in r ? json(r, 400) : json({ ok: true, tableId });
    }

    return json({ error: 'not-found' }, 404);
}
