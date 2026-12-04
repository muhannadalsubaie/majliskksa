// حظر المطوّر: يمنع حساب (وأي حساب ثاني على نفس الجوال) من الدردشة الكتابية أو الصوتية أو تسجيل القيد في البلوت.
// المنطق هنا (بدون تخزين) عشان ينختبر؛ التخزين في غرفة Presence (وحدة للتطبيق كله).

export type BanType = 'chat' | 'voice' | 'qaid';
export const BAN_TYPES: BanType[] = ['chat', 'voice', 'qaid'];
export const BAN_LABELS: Record<BanType, string> = { chat: 'الدردشة الكتابية', voice: 'المحادثة الصوتية', qaid: 'تسجيل القيد' };
/** المدد المسموحة بالأيام (٠ = دائم لين يفكّه المطوّر) */
export const BAN_DAYS = [1, 7, 30, 0];

export interface Ban {
  id: string;
  /** الحسابات المحظورة: الحساب الأصلي، وأي حساب دخل بعده من نفس الجوال */
  uids: string[];
  devices: string[];
  /** الـIP معلومة بس (ما نحظر عليه: شبكات الجوال تعطي نفس الـIP لناس كثير) */
  ips: string[];
  types: BanType[];
  /** ٠ = دائم */
  until: number;
  at: number;
  /** اسم الحساب الأصلي (للعرض) */
  name: string;
}

/** آخر الأجهزة والـIP اللي دخل منها كل حساب */
export interface Seen { devices: string[]; ips: string[] }

const SEEN_MAX = 5;
export const active = (b: Ban, now: number) => b.until === 0 || b.until > now;

export function noteSeen(prev: Seen | undefined, device: string, ip: string): Seen {
  const add = (list: string[], x: string) => (x ? [x, ...list.filter((y) => y !== x)].slice(0, SEEN_MAX) : list);
  return { devices: add(prev?.devices ?? [], device), ips: add(prev?.ips ?? [], ip) };
}

/** دخول جديد: لو الجوال محظور، الحساب ينضاف للحظر (حتى لو حساب جديد). الـIP ما يحظر أحد. يرجع الحظورات بعد التعديل */
export function spread(bans: Ban[], uid: string, devices: string[], _ips: string[], now: number): { bans: Ban[]; changed: boolean } {
  let changed = false;
  const out = bans.map((b) => {
    if (!active(b, now) || b.uids.includes(uid)) return b;
    const hit = devices.some((d) => d && b.devices.includes(d));
    if (!hit) return b;
    changed = true;
    const add = (list: string[], xs: string[]) => [...new Set([...list, ...xs.filter(Boolean)])];
    return { ...b, uids: [...b.uids, uid], devices: add(b.devices, devices) };
  });
  return { bans: out, changed };
}

/** حظر جديد للحساب (يحل محل أي حظر قديم عليه) */
export function addBan(bans: Ban[], uid: string, name: string, seen: Seen | undefined, types: BanType[], days: number, now: number, id: string): Ban[] {
  const rest = bans.filter((b) => !b.uids.includes(uid) && active(b, now));
  if (!types.length) return rest;
  return [...rest, { id, uids: [uid], devices: seen?.devices ?? [], ips: seen?.ips ?? [], types, until: days > 0 ? now + days * 86_400_000 : 0, at: now, name }];
}

/** فك الحظر: يشيل كل حظر فيه هالحساب */
export const removeBan = (bans: Ban[], uid: string, now: number) => bans.filter((b) => !b.uids.includes(uid) && active(b, now));

/** وش الممنوع على هالحساب الحين: لكل نوع متى ينتهي (٠ = دائم) */
export function banOf(bans: Ban[], uid: string, now: number): Partial<Record<BanType, number>> {
  const out: Partial<Record<BanType, number>> = {};
  for (const b of bans) {
    if (!active(b, now) || !b.uids.includes(uid)) continue;
    for (const t of b.types) {
      const cur = out[t];
      out[t] = cur === undefined ? b.until : cur === 0 || b.until === 0 ? 0 : Math.max(cur, b.until);
    }
  }
  return out;
}

/** رسالة للمحظور: «أنت ممنوع من الدردشة الكتابية (باقي ٣ أيام)» */
export function banMessage(type: BanType, until: number, now: number): string {
  if (until === 0) return `أنت ممنوع من ${BAN_LABELS[type]}`;
  const left = until - now;
  const days = Math.ceil(left / 86_400_000);
  const hours = Math.ceil(left / 3_600_000);
  const rest = hours < 24 ? (hours <= 1 ? 'باقي ساعة' : `باقي ${hours} ساعات`) : days === 1 ? 'باقي يوم' : days === 2 ? 'باقي يومين' : `باقي ${days} أيام`;
  return `أنت ممنوع من ${BAN_LABELS[type]} (${rest})`;
}
