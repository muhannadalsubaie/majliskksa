import type { Firestore } from './firestore';
import { usernameKey } from '../../shared/username';

/**
 * الاسم المكتوب في ملف اللاعب لازم يكون محجوز له في usernames.
 * ناقص الحجز: نرجّعه له. محجوز لحساب ثاني: الحجز هو الصح، فاللاعب يختار اسم جديد (التطبيق يطلب منه).
 * يرجع وش صار: 'ok' | 'healed' | 'reset'
 */
export async function healUsername(db: Pick<Firestore, 'get' | 'createIfMissing' | 'update'>, uid: string, name: string): Promise<'ok' | 'healed' | 'reset'> {
  const key = usernameKey(name);
  const entry = await db.get('usernames', key);
  if (entry?.uid === uid) return 'ok';
  if (!entry && (await db.createIfMissing('usernames', key, { uid, username: name, createdAt: new Date() }))) return 'healed';
  const holder = entry ?? (await db.get('usernames', key));
  if (holder?.uid === uid) return 'healed';
  await db.update('users', uid, { username: '', nameReset: true });
  return 'reset';
}
