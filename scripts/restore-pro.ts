// إرجاع الباقة الاحترافية لمستخدمين بأسمائهم (عكس Stop pro): Actions ← Restore pro ← Run workflow
// تنضاف لهم هدية باقة لمدة DAYS يوم من الحين (أو بعد نهاية هديتهم لو لسا شغالة)، والاشتراك المدفوع ما يتغير
import { Firestore, parseServiceAccount } from '../worker/src/firestore';
import { usernameKey } from '../shared/username';
import { extendGift, proUntilOf } from '../shared/pro';

// المستودع عام: سجلات GitHub يشوفها أي أحد، فالأسماء تنطبع مخفية (أول حرف بس)
const mask = (n?: unknown) => (n ? `${[...String(n)][0]}***` : '?');
const names = (process.argv[2] ?? '').split(/[,،\n-]/).map((n) => n.trim()).filter(Boolean);
const days = Math.min(365, Math.max(1, Number(process.env.DAYS) || 30));
const sa = process.env.FIREBASE_SERVICE_ACCOUNT ?? '';
const db = new Firestore(parseServiceAccount(sa).project_id, sa);
let failed = 0;
for (const name of names) {
  const holder = await db.get('usernames', usernameKey(name));
  const uid = holder?.uid ? String(holder.uid) : '';
  if (!uid) { console.log(`✗ ${mask(name)}: لا يوجد مستخدم بهذا الاسم`); failed++; continue; }
  const p = await db.get('users', uid);
  const proGiftUntil = extendGift(p?.proGiftUntil, Date.now(), days * 86_400_000);
  await db.update('users', uid, { proAccess: true, proGiftUntil, proUntil: proUntilOf(p?.proSubUntil, proGiftUntil) });
  console.log(`✓ ${mask(holder!.username ?? name)}: رجعت الباقة لين ${new Date(proGiftUntil).toISOString().slice(0, 10)}`);
}
if (failed) process.exit(1);
