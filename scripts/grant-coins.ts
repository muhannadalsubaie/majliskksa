// منح عملات لمستخدمين بأسماء المستخدمين (يشغّله صاحب التطبيق من GitHub Actions: Grant coins).
// الاستخدام: FIREBASE_SERVICE_ACCOUNT=... npx tsx scripts/grant-coins.ts 500 "ياسر,خالد"
import { Firestore, parseServiceAccount } from '../worker/src/firestore';
import { usernameKey } from '../shared/username';

// المستودع عام: سجلات GitHub يشوفها أي أحد، فالأسماء تنطبع مخفية (أول حرف بس) وما نطبع أرصدة ولا تواريخ اشتراك
const mask = (n?: unknown) => (n ? `${[...String(n)][0]}***` : '?');
const [amountRaw, namesRaw = ''] = process.argv.slice(2);
const amount = Number(amountRaw);
if (!Number.isInteger(amount) || amount === 0 || Math.abs(amount) > 100_000) throw new Error(`مبلغ غير صالح: ${amountRaw}`);
const sa = process.env.FIREBASE_SERVICE_ACCOUNT ?? '';
// المفتاح قد يُحفظ في الأسرار بأسطر حقيقية داخل النص — نفس قارئ الخادم يتسامح مع ذلك
const projectId = parseServiceAccount(sa).project_id;
const db = new Firestore(projectId, sa);

const names = namesRaw.split(/[,،\n]/).map((n) => n.trim()).filter(Boolean);
let failed = 0;
for (const name of names) {
  const holder = await db.get('usernames', usernameKey(name));
  if (!holder?.uid) { console.log(`✗ ${mask(name)}: لا يوجد مستخدم بهذا الاسم`); failed++; continue; }
  try {
    const balance = await db.adjustCoins(String(holder.uid), amount);
    void balance;
    console.log(`✓ ${mask(holder.username ?? name)}: ${amount > 0 ? '+' : ''}${amount}`);
  } catch (e) {
    console.log(`✗ ${mask(name)}: ${(e as Error).message}`);
    failed++;
  }
}
if (failed) process.exit(1);
