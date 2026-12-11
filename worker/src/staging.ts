/**
 * الخادم التجريبي (السري): نفس الكود بنفس حسابات Firebase، بس منعزل تماماً عن الخادم الأساسي.
 * يشتغل لما STAGING = "1" (wrangler.jsonc ← env.staging، عامل منفصل majlisk-api-staging).
 *
 * المنعزل تلقائياً (عامل ثاني = Durable Objects ثانية): الطاولات واللعب، المتصلين وحالة الاتصال،
 * الأصدقاء والدعوات، المحادثة الصوتية، سجل اللعب. ما يشوفها أحد من الخادم الأساسي.
 *
 * المشترك بين الخادمين (قاعدة Firestore)، ونقفله هنا:
 *  - قائمة الطاولات: تنكتب في stg_tables وstg_pinnedTables بدل tables وpinnedTables (القائمة العامة ما تشوفها).
 *  - أي كتابة ثانية (الملفات، العملات، الأسماء، المشتريات، الهدايا…): ما تصير. نقرأ بس.
 *  - العملات: كل شي مجاني ولا ينخصم ولا ينضاف شي.
 *  - الإشعارات: مطفية كلها.
 *  - حذف الحساب والشراء والهدايا ومكافأة الإعلانات: مقفلة.
 *  - الدخول: بس الحسابات اللي في STAGING_USERS (أسماء المستخدمين، مفصولة بفاصلة)، والباقي يرجع لهم 403.
 */
import type { Env } from './env';

/** العامل هذا هو الخادم التجريبي؟ (العامل الواحد دايماً واحد من الاثنين، فالقيمة ثابتة في كل الطلبات) */
export let STAGING = false;
export function configureStaging(env: Pick<Env, 'STAGING'>): void {
  STAGING = env.STAGING === '1';
}

/** رابط الخادم التجريبي (يعطيه الخادم الأساسي للتطبيق بس للحسابات المسموحة) */
export const STAGING_API = 'https://majlisk-api-staging.majlisk.workers.dev/api';
export const MAIN_API = 'https://majlisk-api.majlisk.workers.dev/api';

/** مجموعات Firestore اللي يملكها الخادم التجريبي (نسخته الخاصة منها) */
const OWN = new Set(['tables', 'pinnedTables']);
/** اسم المجموعة الفعلي: في التجريبي tables ← stg_tables */
export function coll(c: string): string {
  return STAGING && OWN.has(c) ? `stg_${c}` : c;
}
/** نكتب في هالمجموعة؟ في التجريبي بس مجموعاته الخاصة */
export function canWrite(c: string): boolean {
  return !STAGING || OWN.has(c);
}

/** المسارات المقفلة في التجريبي (تلمس فلوس أو حسابات حقيقية) */
const BLOCKED = [/^\/purchases\//, /^\/gift\//, /^\/ads\//, /^\/me\/delete$/, /^\/admin\//];
export function blockedInStaging(pathname: string): boolean {
  return STAGING && BLOCKED.some((r) => r.test(pathname));
}

/** الحساب من ضمن القائمة؟ (أسماء مستخدمين، بدون فرق حروف كبيرة/صغيرة) */
export function inStagingList(list: string | undefined, username: string): boolean {
  const u = username.trim().toLowerCase();
  if (!u) return false;
  return (list ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean).includes(u);
}

const allowCache = new Map<string, { ok: boolean; at: number }>();
/** في التجريبي: مسموح لهالحساب يدخل؟ (اسم المستخدم من ملفه، مع ذاكرة دقيقتين) */
export async function stagingAllowed(env: Pick<Env, 'STAGING_USERS'>, uid: string, usernameOf: (uid: string) => Promise<string>): Promise<boolean> {
  if (!STAGING) return true;
  const c = allowCache.get(uid);
  if (c && Date.now() - c.at < 120_000) return c.ok;
  let ok = false;
  try { ok = inStagingList(env.STAGING_USERS, await usernameOf(uid)); } catch { ok = false; }
  allowCache.set(uid, { ok, at: Date.now() });
  return ok;
}
