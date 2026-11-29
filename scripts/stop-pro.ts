// إيقاف الباقة الاحترافية لمستخدمين بأسمائهم: Actions ← Stop pro ← Run workflow
// يوقف الهدايا والتجربة والشهر المجاني (proGiftUntil) على طول. الاشتراك المدفوع من المتجر (proSubUntil) ما ننهيه
// من هنا: صاحبه يدفع للمتجر، فنطبع إن عنده اشتراك ويلغيه من المتجر (وإلا ينخصم منه وهو ما يستفيد)،
// إلا لو FORCE=1 فننهيه عندنا بعد.
import { Firestore, parseServiceAccount } from '../worker/src/firestore';
import { usernameKey } from '../shared/username';

// المستودع عام: سجلات GitHub يشوفها أي أحد، فالأسماء تنطبع مخفية (أول حرف بس)
const mask = (n?: unknown) => (n ? `${[...String(n)][0]}***` : '?');
const names = (process.argv[2] ?? '').split(/[,،\n-]/).map((n) => n.trim()).filter(Boolean);
const force = process.env.FORCE === '1';
const sa = process.env.FIREBASE_SERVICE_ACCOUNT ?? '';
const db = new Firestore(parseServiceAccount(sa).project_id, sa);
const now = Date.now();
let failed = 0;
for (const name of names) {
  const holder = await db.get('usernames', usernameKey(name));
  const uid = holder?.uid ? String(holder.uid) : '';
  if (!uid) { console.log(`✗ ${mask(name)}: لا يوجد مستخدم بهذا الاسم`); failed++; continue; }
  const p = await db.get('users', uid);
  const sub = typeof p?.proSubUntil === 'number' && p.proSubUntil > now;
  const keepSub = sub && !force;
  const proSubUntil = keepSub ? (p!.proSubUntil as number) : 0;
  await db.update('users', uid, { proGiftUntil: 0, proUntil: proSubUntil, ...(keepSub ? {} : { proSubUntil: 0 }) });
  console.log(`✓ ${mask(holder!.username ?? name)}: انوقفت الباقة${keepSub ? ' (الهدايا والتجربة) — بس عنده اشتراك مدفوع من المتجر لسا شغال، يلغيه من المتجر أو شغّل مع FORCE' : ''}`);
}
if (failed) process.exit(1);
