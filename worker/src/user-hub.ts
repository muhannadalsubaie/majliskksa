import { DurableObject } from 'cloudflare:workers';
import { configureStaging } from './staging';
import type { Env } from './env';
import { addResult, medalOf, type GameStat, type MedalRec } from '../../shared/stats';
import type { TourAward } from './tour-room';
import { BAR_EVERY, BOX_EVERY, type AppUpdate } from './app-update';
import { QUICK_GEN } from '../../shared/quick';

/** شكل المشترك: f الإطار (bronze/silver/gold/crown)، c لون الاسم (رقم من اللوحة) */
export interface Look { f?: string; c?: number }

export interface BoardEntry { uid: string; username: string; best: number; at: number }

/**
 * مركز اللاعب (واحد لكل مستخدم): الأصدقاء، طلبات الصداقة، الحالة (متصل/غير متصل)،
 * والدعوات الواردة للطاولات. التطبيق يبقي اتصالاً واحداً مفتوحاً معه طوال تشغيله،
 * فالحالة لحظية والدعوات تصل فوراً.
 */

export interface FriendInfo { uid: string; username: string }
export interface TableInvite {
  tableId: string; code: string; fromUid: string; fromName: string; at: number; /** اسم اللعبة: بلوت، لودو… */ game?: string;
  /** دعوة للتفرج: يدخل مشاهد */
  watch?: boolean;
  /** مقعد بطولة: ينحفظ عشان دخول المقعد، بس ما يطلع للاعب نافذة «دعوة لطاولة»
   * (التطبيق ينقله لمقعده بنفسه مع كل جولة، والإشعار يجيه من البطولة) */
  tour?: boolean;
}

export interface HubState {
  friends: FriendInfo[];
  requests: FriendInfo[];
  invites: TableInvite[];
}

/** تنبيه في صفحة التنبيهات (الجرس في الرئيسية): يبقى ٢٤ ساعة وينمسح */
export interface Note {
  id: string; at: number;
  /** invite دعوة بطولة، match مين ضد مين، result نتيجة، qualify تأهل، champ بطل، dev من المطور، table دعوة طاولة، tour غيرها */
  kind: 'invite' | 'match' | 'result' | 'qualify' | 'champ' | 'dev' | 'table' | 'tour';
  text: string;
  /** البطولة (للدعوة: زر انضم/رفض، وللباقي: يفتح صفحتها) */
  tourId?: string;
}
export const NOTE_TTL_MS = 24 * 3600_000;
const NOTES_MAX = 100;

/** الدعوة صالحة لعشر دقائق */
const INVITE_TTL_MS = 10 * 60_000;
/** التطبيق ينبض كل 15 ثانية: من انقطعت نبضته أكثر من هذا يُعتبر غير متصل (انقطع نته بلا إغلاق للاتصال) */
const ONLINE_STALE_MS = 45_000;

/** سجل اللعب الشامل: كم سطر نحتفظ فيه */
const GAME_LOG_MAX = 20000;

export class UserHub extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    configureStaging(env);
    // النبضة يرد عليها النظام مباشرة دون إيقاظ المركز، ونقرأ وقتها لنعرف أن الاتصال حي
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  private async map(key: string): Promise<Record<string, string>> {
    return (await this.ctx.storage.get<Record<string, string>>(key)) ?? {};
  }

  private async invitesNow(): Promise<TableInvite[]> {
    const all = (await this.ctx.storage.get<TableInvite[]>('invites')) ?? [];
    return all.filter((i) => Date.now() - i.at < INVITE_TTL_MS);
  }

  // ───── جوال واحد لكل حساب ─────

  /**
   * سجّل دخول من جوال جديد: يصير هو جوال الحساب، وأي جوال ثاني متصل يتسجل خروجه على طول.
   * الجوال اللي كان مقفل يتسجل خروجه أول ما يتصل (يشوف إن الجوال الحالي غيره)
   */
  async claimDevice(device: string) {
    if (!device) return;
    const before = await this.ctx.storage.get<string>('device');
    await this.ctx.storage.put('device', device);
    if (before !== device) this.logDevice(`دخول من جوال جديد ${device.slice(0, 6)} (كان ${before ? before.slice(0, 6) : 'ولا شي'})`);
    for (const ws of this.ctx.getWebSockets()) {
      const d = (ws.deserializeAttachment() as { device?: string } | null)?.device;
      if (d && d !== device) this.kickDevice(ws, `جوال ${d.slice(0, 6)} طلع لأن الحساب دخل من ${device.slice(0, 6)}`);
    }
  }

  /** هل هذا هو جوال الحساب الحالي؟ (التطبيق يتأكد قبل ما يسجّل خروجه) */
  async isCurrentDevice(device: string): Promise<boolean> {
    const current = await this.ctx.storage.get<string>('device');
    return !current || current === device;
  }

  /** سجل التشخيص: متى ولماذا انسجل خروج جوال (أول ٦ حروف من رقم الجوال بس) */
  private logDevice(line: string) {
    void this.env.HUBS.get(this.env.HUBS.idFromName('__slow__')).appendNote(`${new Date().toISOString()} حساب: ${line}`).catch(() => {});
  }

  private kickDevice(ws: WebSocket, why?: string) {
    if (why) this.logDevice(why);
    try {
      ws.send(JSON.stringify({ type: 'loggedOut', reason: 'other-device' }));
      ws.close(4001, 'other device');
    } catch { /* مغلق */ }
  }

  async getState(): Promise<HubState> {
    const friends = await this.map('friends');
    const requests = await this.map('requests');
    return {
      friends: Object.entries(friends).map(([uid, username]) => ({ uid, username })),
      requests: Object.entries(requests).map(([uid, username]) => ({ uid, username })),
      invites: (await this.invitesNow()).filter((i) => !i.tour),
    };
  }

  // ───── إخفاء الظهور (الباقة الاحترافية): لين نهاية الاشتراك ─────
  // إخفاء الظهور انلغى من التطبيق: الكل يظهر (حتى اللي كان مفعّله قبل)
  async isHidden(): Promise<boolean> {
    return false;
  }

  /** until = نهاية الاشتراك (0 = يظهر). يطلع من قائمة المتصلين أو يرجع لها على طول */
  async setHidden(until: number) {
    await this.ctx.storage.put('hiddenUntil', until);
    const uid = await this.ctx.storage.get<string>('uid');
    const presence = this.env.PRESENCE.get(this.env.PRESENCE.idFromName('global'));
    if (!uid) return;
    await presence.markHidden(uid, until > Date.now()).catch(() => {});
    if (until > Date.now()) await presence.hubOffline(uid).catch(() => {});
    else if (this.ctx.getWebSockets().length) await presence.hubOnline(uid).catch(() => {});
    this.notifyFriends();
  }

  /** تجدد الاشتراك: الإخفاء يمتد معه (لو كان مفعّل) */
  async extendHidden(until: number) {
    const cur = (await this.ctx.storage.get<number>('hiddenUntil')) ?? 0;
    if (cur > 0 && until > cur) await this.ctx.storage.put('hiddenUntil', until);
  }

  /** تنبيه يطلع للاعب داخل التطبيق لو كان مفتوح (مثل: وصلتك هدية الباقة الاحترافية) */
  async notify(text: string) { await this.push({ type: 'notice', text }); }
  /** حدث لحظي للتطبيق المفتوح بدون ما يتغير شي ثاني (مثل إعلان رقم قياسي) */
  /** keepUntil: لو التطبيق مقفل ينحفظ، ويوصله أول ما يفتح (لو ما فات الوقت) */
  async sendEvent(e: Record<string, unknown>, keepUntil = 0) {
    if (keepUntil > Date.now()) {
      if (this.liveSockets().length) await this.ctx.storage.delete('lateEvent');
      else await this.ctx.storage.put('lateEvent', { e, until: keepUntil });
    }
    for (const ws of this.ctx.getWebSockets()) { try { ws.send(JSON.stringify(e)); } catch { /* closed */ } }
  }

  /** يرسل الحالة لكل اتصالات هذا اللاعب (قد يكون مفتوحاً على أكثر من جهاز) */
  private async push(extra?: Record<string, unknown>) {
    const state = await this.getState();
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(JSON.stringify({ type: 'state', ...state }));
        if (extra) ws.send(JSON.stringify(extra));
      } catch { /* closed */ }
    }
  }

  /** آخر طاولة دخلها (للضغط المطوّل على اسمه في قائمة أصدقائه) */
  async setTable(id: string): Promise<void> {
    await this.ctx.storage.put('table', id);
  }

  async currentTable(): Promise<string | null> {
    return (await this.ctx.storage.get<string>('table')) ?? null;
  }

  /** إدارة: فحص حالة المركز (مفاتيح التخزين وأحجامها والاتصالات) بدون بيانات شخصية */
  async adminInspect() {
    const all = await this.ctx.storage.list();
    const keys: Record<string, number> = {};
    for (const [k, v] of all) { try { keys[k] = JSON.stringify(v)?.length ?? 0; } catch { keys[k] = -1; } }
    return {
      keys,
      sockets: this.ctx.getWebSockets().length,
      liveSockets: this.liveSockets().length,
      device: ((await this.ctx.storage.get<string>('device')) ?? '').slice(0, 6) || null,
      table: (await this.ctx.storage.get<string>('table')) ?? null,
      friends: Object.keys(await this.map('friends')).length,
      requests: Object.keys(await this.map('requests')).length,
      invites: ((await this.ctx.storage.get<unknown[]>('invites')) ?? []).length,
    };
  }

  /** إدارة: تصفير الحالة العابرة المعلّقة بس (الجوال والطاولة والدعوات والاتصالات)،
      بدون مساس بالأصدقاء والإحصائيات والبطولات والحظر والتنبيهات */
  async adminResetTransient() {
    const before = await this.adminInspect();
    await this.ctx.storage.delete(['device', 'table', 'invites', 'hiddenUntil']);
    for (const ws of this.ctx.getWebSockets()) { try { ws.close(4002, 'admin reset'); } catch { /* مغلق */ } }
    return { before, after: await this.adminInspect() };
  }

  async isOnline(): Promise<boolean> {
    return this.liveSockets().length > 0;
  }

  /** اتصالات حية: مفتوحة ووصلت منها نبضة (أو فُتحت) خلال المهلة */
  private liveSockets(except?: WebSocket): WebSocket[] {
    const now = Date.now();
    return this.ctx.getWebSockets().filter((w) => {
      if (w === except || w.readyState !== WebSocket.OPEN) return false;
      const opened = (w.deserializeAttachment() as { at?: number } | null)?.at ?? 0;
      const beat = this.ctx.getWebSocketAutoResponseTimestamp(w)?.getTime() ?? 0;
      return now - Math.max(opened, beat) < ONLINE_STALE_MS;
    });
  }

  /** تغيّرت حالة صديق (اتصل أو خرج): نبلغ تطبيق هذا اللاعب ليحدّث قائمة أصدقائه فوراً */
  async presence(): Promise<void> {
    for (const ws of this.ctx.getWebSockets()) {
      try { ws.send(JSON.stringify({ type: 'presence' })); } catch { /* closed */ }
    }
    await this.sendFriendsOnline();
  }

  // ───── رقم الأصدقاء المتصلين (على تبويب الأصدقاء) ─────
  // النسخ الجديدة (counts=1) ياخذونه جاهز من هنا: أول ما يتصلون وكل ما اتصل صديق أو طلع،
  // بدل ما يطلب التطبيق قائمة الأصدقاء كاملة كل مرة. نحسبه بس لو فيه اتصال مفتوح يحتاجه
  private counting: Promise<void> | null = null;
  private countAgain = false;
  private countSockets(): WebSocket[] {
    return this.ctx.getWebSockets().filter((w) => (w.deserializeAttachment() as { counts?: boolean } | null)?.counts === true);
  }
  private async friendsOnlineNow(): Promise<number> {
    const friends = Object.keys(await this.map('friends'));
    const on = await Promise.all(friends.map((f) => this.env.HUBS.get(this.env.HUBS.idFromName(f)).isOnline().catch(() => false)));
    return on.filter(Boolean).length;
  }
  /** يرسل الرقم؛ لو تغيّرت حالة أكثر من صديق بنفس اللحظة نحسبه مرة بعد ما يخلص الحساب الجاري (ما نكرر لكل واحد) */
  private sendFriendsOnline(): Promise<void> {
    if (this.counting) { this.countAgain = true; return this.counting; }
    this.counting = (async () => {
      do {
        this.countAgain = false;
        if (!this.countSockets().length) break;
        const n = await this.friendsOnlineNow();
        for (const ws of this.countSockets()) {
          try { ws.send(JSON.stringify({ type: 'friendsOnline', n })); } catch { /* closed */ }
        }
      } while (this.countAgain);
    })().finally(() => { this.counting = null; });
    return this.counting;
  }

  /** نبلغ كل الأصدقاء أن حالتي تغيّرت */
  private notifyFriends() {
    this.ctx.waitUntil((async () => {
      const friends = Object.keys(await this.map('friends'));
      await Promise.all(friends.map((f) => this.env.HUBS.get(this.env.HUBS.idFromName(f)).presence().catch(() => {})));
    })());
  }

  async isFriend(uid: string): Promise<boolean> {
    return uid in (await this.map('friends'));
  }

  // ───── الطاولات الثابتة المخفية اللي اختارك صاحبها تشوفها ─────
  async addVisiblePinned(tableId: string): Promise<void> {
    const ids = (await this.ctx.storage.get<string[]>('visiblePinned')) ?? [];
    if (!ids.includes(tableId)) await this.ctx.storage.put('visiblePinned', [...ids, tableId].slice(-50));
  }

  async removeVisiblePinned(tableId: string): Promise<void> {
    const ids = (await this.ctx.storage.get<string[]>('visiblePinned')) ?? [];
    if (ids.includes(tableId)) await this.ctx.storage.put('visiblePinned', ids.filter((x) => x !== tableId));
  }

  async visiblePinned(): Promise<string[]> {
    return (await this.ctx.storage.get<string[]>('visiblePinned')) ?? [];
  }

  // ───── آخر نسخة من التطبيق في المتجر (مركز «__appVersion__») ─────
  async appVersion(): Promise<{ android?: number; ios?: number }> {
    return (await this.ctx.storage.get<{ android?: number; ios?: number }>('appVersion')) ?? {};
  }

  async setAppVersion(platform: 'android' | 'ios', build: number): Promise<void> {
    const v = await this.appVersion();
    if ((v[platform] ?? 0) < build) await this.ctx.storage.put('appVersion', { ...v, [platform]: build });
  }

  // ───── قفل قصير لعمليات الحساب اللي ما تتكرر بالتوازي (حجز/تغيير اسم المستخدم) ─────
  /** يرجع true لو أخذ القفل (الكائن ينفّذ طلب وحد بالمرة، فالقراءة والكتابة هنا ما تتداخل) */
  async tryLock(name: string, ms: number): Promise<boolean> {
    const until = (await this.ctx.storage.get<number>(`lock:${name}`)) ?? 0;
    if (until > Date.now()) return false;
    await this.ctx.storage.put(`lock:${name}`, Date.now() + ms);
    return true;
  }

  async unlock(name: string): Promise<void> {
    await this.ctx.storage.delete(`lock:${name}`);
  }

  // ───── خصوصية اللاعب: طاولتك العامة للأصدقاء فقط (الخاصة تبقى بدعوة أو طلب انضمام) ─────
  async getPrivacy(): Promise<boolean> {
    return (await this.ctx.storage.get<boolean>('playerPrivacy')) === true;
  }

  async setPrivacy(on: boolean): Promise<void> {
    await this.ctx.storage.put('playerPrivacy', on);
  }

  /** مفعّل خصوصية اللاعب وهذا مو من أصدقائه: ما يدخل طاولته العامة */
  async blocksJoin(uid: string): Promise<boolean> {
    return (await this.getPrivacy()) && !(uid in (await this.map('friends')));
  }

  async hasRequestFrom(uid: string): Promise<boolean> {
    return uid in (await this.map('requests'));
  }

  /**
   * طلب صداقة: ما يتكرر الإشعار لو الطلب معلّق أصلاً، واللي رفضته ما يقدر يرسل لك يوم كامل (حماية من الإزعاج).
   * يرجع false لو انرفض (منتظر يوم بعد الرفض)
   */
  async addRequest(from: FriendInfo): Promise<boolean> {
    const requests = await this.map('requests');
    if (from.uid in (await this.map('friends'))) return true;
    const rejected = (await this.ctx.storage.get<Record<string, number>>('rejectedRequests')) ?? {};
    if ((rejected[from.uid] ?? 0) > Date.now()) return false;
    const pending = from.uid in requests;
    requests[from.uid] = from.username;
    await this.ctx.storage.put('requests', requests);
    if (!pending) await this.push({ type: 'notice', text: `طلب صداقة من ${from.username}` });
    return true;
  }

  async removeRequest(uid: string, rejected = false): Promise<void> {
    const requests = await this.map('requests');
    delete requests[uid];
    await this.ctx.storage.put('requests', requests);
    if (rejected) {
      const now = Date.now();
      const r = Object.fromEntries(Object.entries((await this.ctx.storage.get<Record<string, number>>('rejectedRequests')) ?? {}).filter(([, until]) => until > now));
      r[uid] = now + 24 * 60 * 60_000;
      await this.ctx.storage.put('rejectedRequests', r);
    }
    await this.push();
  }

  /** طلبات الصداقة اللي أرسلتها (عشان تنحذف من عند الطرف الثاني لو حذفت حسابك) */
  async noteSentRequest(to: string): Promise<void> {
    const sent = (await this.ctx.storage.get<string[]>('sentRequests')) ?? [];
    if (!sent.includes(to)) await this.ctx.storage.put('sentRequests', [...sent, to].slice(-200));
  }

  async sentRequests(): Promise<string[]> {
    return (await this.ctx.storage.get<string[]>('sentRequests')) ?? [];
  }

  /** نشيل طلبات من القائمة (انقبلت أو انرفضت أو ألغيتها) */
  async forgetSentRequests(uids: string[]): Promise<void> {
    if (!uids.length) return;
    const sent = (await this.ctx.storage.get<string[]>('sentRequests')) ?? [];
    await this.ctx.storage.put('sentRequests', sent.filter((u) => !uids.includes(u)));
  }

  async addFriend(friend: FriendInfo, notice?: string): Promise<void> {
    const friends = await this.map('friends');
    friends[friend.uid] = friend.username;
    const requests = await this.map('requests');
    delete requests[friend.uid];
    await this.ctx.storage.put({ friends, requests });
    await this.push(notice ? { type: 'notice', text: notice } : undefined);
    this.ctx.waitUntil(this.sendFriendsOnline());
  }

  /** صديق تغيّر اسمه: نحدّث الاسم في قائمة الأصدقاء والطلبات */
  async renameFriend(uid: string, username: string): Promise<void> {
    const friends = await this.map('friends');
    const requests = await this.map('requests');
    if (!(uid in friends) && !(uid in requests)) return;
    if (uid in friends) friends[uid] = username;
    if (uid in requests) requests[uid] = username;
    await this.ctx.storage.put({ friends, requests });
    await this.push();
  }

  /** معرّفات الأصدقاء (لتحديث اسمي عندهم) */
  async friendIds(): Promise<string[]> {
    return Object.keys(await this.map('friends'));
  }

  /** يمسح كل الأصدقاء والطلبات الواصلة (حساب المطور)، ويرجع معرّفات الأصدقاء عشان ينحذف من عندهم */
  async clearFriends(): Promise<string[]> {
    const ids = Object.keys(await this.map('friends'));
    await this.ctx.storage.put({ friends: {}, requests: {} });
    await this.push();
    this.ctx.waitUntil(this.sendFriendsOnline());
    return ids;
  }

  /** مرة وحدة بس (حساب المطور بعد التحديث): يمسح الصداقات والطلبات، ويرجع null لو انمسحت قبل */
  async clearFriendsOnce(): Promise<string[] | null> {
    if (await this.ctx.storage.get<boolean>('devFriendsCleared')) return null;
    const ids = await this.clearFriends();
    await this.ctx.storage.put('devFriendsCleared', true);
    return ids;
  }

  async removeFriend(uid: string): Promise<void> {
    const friends = await this.map('friends');
    delete friends[uid];
    await this.ctx.storage.put('friends', friends);
    await this.push();
    this.ctx.waitUntil(this.sendFriendsOnline());
  }

  /** رموز إشعارات أجهزة المستخدم (آخر 5 أجهزة) */
  async addPushToken(token: string): Promise<void> {
    const list = ((await this.ctx.storage.get<string[]>('pushTokens')) ?? []).filter((t) => t !== token);
    list.push(token);
    await this.ctx.storage.put('pushTokens', list.slice(-5));
  }

  async removePushToken(token: string): Promise<void> {
    const list = (await this.ctx.storage.get<string[]>('pushTokens')) ?? [];
    if (list.includes(token)) await this.ctx.storage.put('pushTokens', list.filter((t) => t !== token));
  }

  /** مركز «__pushTokens__»: رمز الجهاز لمين (آخر حساب سجّل فيه). يرجع الحساب السابق لو تغيّر */
  async claimToken(hash: string, uid: string): Promise<string | null> {
    const prev = (await this.ctx.storage.get<string>(`tok:${hash}`)) ?? null;
    if (prev !== uid) await this.ctx.storage.put(`tok:${hash}`, uid);
    return prev && prev !== uid ? prev : null;
  }

  async pushTokens(): Promise<string[]> {
    return (await this.ctx.storage.get<string[]>('pushTokens')) ?? [];
  }

  async removePushTokens(dead: string[]): Promise<void> {
    if (!dead.length) return;
    const list = ((await this.ctx.storage.get<string[]>('pushTokens')) ?? []).filter((t) => !dead.includes(t));
    await this.ctx.storage.put('pushTokens', list);
  }

  /**
   * دعوة لنفس الشخص مرة وحدة كل ١٠ دقائق (مدة صلاحية الدعوة): يرجع كم ثانية باقية قبل ما تقدر ترسل له،
   * أو ٠ ويسجّل الإرسال الحين
   */
  async inviteCooldown(to: string, record = true): Promise<number> {
    const sent = (await this.ctx.storage.get<Record<string, number>>('invSent')) ?? {};
    const now = Date.now();
    const left = (sent[to] ?? 0) + INVITE_TTL_MS - now;
    if (left > 0) return Math.ceil(left / 1000);
    if (!record) return 0;
    for (const [u, at] of Object.entries(sent)) if (now - at >= INVITE_TTL_MS) delete sent[u];
    sent[to] = now;
    await this.ctx.storage.put('invSent', sent);
    return 0;
  }

  // ───── التنبيهات (٢٤ ساعة) ─────
  async notesNow(): Promise<Note[]> {
    const all = (await this.ctx.storage.get<Note[]>('notes')) ?? [];
    return all.filter((n) => Date.now() - n.at < NOTE_TTL_MS);
  }
  /** تنبيه جديد: ينحفظ ويوصل للتطبيق المفتوح على طول (يزيد رقم الجرس) */
  async addNote(n: Omit<Note, 'id' | 'at'> & { at?: number }): Promise<Note> {
    const note: Note = { ...n, id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, at: n.at ?? Date.now() };
    const list = [note, ...(await this.notesNow())].slice(0, NOTES_MAX);
    await this.ctx.storage.put('notes', list);
    await this.sendEvent({ type: 'note', note });
    return note;
  }
  /** يحذف إعلانات المطور اللي فيها هالنص (إعلان انرسل بنص غلط). يرجع كم واحد انحذف */
  async dropDevNotes(text: string): Promise<number> {
    const all = await this.notesNow();
    const keep = all.filter((n) => !(n.kind === 'dev' && n.text.includes(text)));
    if (keep.length !== all.length) await this.ctx.storage.put('notes', keep);
    return all.length - keep.length;
  }
  /** آخر مرة فتح صفحة التنبيهات (اللي بعدها جديد) */
  async notesSeen(): Promise<number> { return (await this.ctx.storage.get<number>('notesSeen')) ?? 0; }
  async markNotesSeen(at: number): Promise<void> { await this.ctx.storage.put('notesSeen', at); }
  /** آخر نسخة تطبيق اتصل منها (0 = القديمة) */
  async appGen(): Promise<number> { return (await this.ctx.storage.get<number>('gen')) ?? 0; }

  async pushInvite(invite: TableInvite): Promise<void> {
    // دعوة طاولة من صديق (مو مقعد بطولة): تنحفظ في التنبيهات بعد
    if (invite.code) void this.addNote({ kind: 'table', text: `${invite.fromName} دعاك لطاولة${invite.game ? ` ${invite.game}` : ''}` }).catch(() => {});
    const invites = (await this.invitesNow()).filter((i) => i.tableId !== invite.tableId);
    invites.push(invite);
    await this.ctx.storage.put('invites', invites);
    // مقعد البطولة: بلا نافذة دعوة (كانت تطلع بين كل جولة وجولة)
    await this.push(invite.tour ? undefined : { type: 'invite', invite });
  }

  /** يأخذ الدعوة (ويحذفها) عند القبول أو الرفض */
  async takeInvite(tableId: string): Promise<TableInvite | null> {
    const invites = await this.invitesNow();
    const found = invites.find((i) => i.tableId === tableId) ?? null;
    await this.ctx.storage.put('invites', invites.filter((i) => i.tableId !== tableId));
    await this.push();
    return found;
  }

  /**
   * تسجيل مكافأة إعلان: يمنع تكرار نفس العملية، ويطبق الحد اليومي (بتوقيت السعودية).
   * يرجع 'ok' أو سبب الرفض.
   */
  async claimAdReward(transactionId: string, maxPerDay: number): Promise<'ok' | 'duplicate' | 'daily-limit'> {
    const day = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
    const log = (await this.ctx.storage.get<{ day: string; count: number; tx: string[] }>('ads')) ?? { day, count: 0, tx: [] };
    if (log.day !== day) { log.day = day; log.count = 0; }
    if (transactionId && log.tx.includes(transactionId)) return 'duplicate';
    if (log.count >= maxPerDay) return 'daily-limit';
    log.count++;
    if (transactionId) log.tx = [...log.tx, transactionId].slice(-50);
    await this.ctx.storage.put('ads', log);
    return 'ok';
  }

  /** يحجز معرّف مرة وحدة خلال ttl (مثل رقم عملية إعلان): true لو أول مرة. ينظف القديم أول بأول */
  async claimOnce(id: string, ttlMs: number): Promise<boolean> {
    const now = Date.now();
    const k = `once:${id.slice(0, 200)}`;
    const at = await this.ctx.storage.get<number>(k);
    if (at && now - at < ttlMs) return false;
    await this.ctx.storage.put(k, now);
    const old = await this.ctx.storage.list<number>({ prefix: 'once:', limit: 200 });
    const dead = [...old].filter(([, t]) => now - t >= ttlMs).map(([key]) => key);
    if (dead.length) await this.ctx.storage.delete(dead);
    return true;
  }

  async adsLeftToday(maxPerDay: number): Promise<number> {
    const day = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
    const log = await this.ctx.storage.get<{ day: string; count: number }>('ads');
    return log?.day === day ? Math.max(0, maxPerDay - log.count) : maxPerDay;
  }

  /** عدّاد استهلاك الصوت الشهري (بالثواني) — يُستخدم في نسخة واحدة عامة لكل الطاولات */
  async addVoiceUsage(seconds: number): Promise<number> {
    const month = new Date().toISOString().slice(0, 7);
    const u = (await this.ctx.storage.get<{ month: string; seconds: number }>('voiceUsage')) ?? { month, seconds: 0 };
    if (u.month !== month) { u.month = month; u.seconds = 0; }
    u.seconds += Math.max(0, seconds);
    await this.ctx.storage.put('voiceUsage', u);
    return u.seconds;
  }

  async voiceUsageSeconds(): Promise<number> {
    const u = await this.ctx.storage.get<{ month: string; seconds: number }>('voiceUsage');
    return u?.month === new Date().toISOString().slice(0, 7) ? u.seconds : 0;
  }

  /** ملاحظة تشخيصية قصيرة (تُستخدم لآخر سبب رفض لطلبات SSV) */
  // ───── الملف الشخصي: النبذة، وإحصائيات الشهر، وسجل الميداليات ─────
  async getBio(): Promise<string> { return (await this.ctx.storage.get<string>('bio')) ?? ''; }
  async setBio(bio: string): Promise<void> { await this.ctx.storage.put('bio', bio); }
  /** الجنس في الملف (f أنثى، m ذكر، فاضي ما حدد): يحدد أسماء الروبوتات اللي يضيفها، وما يطلع لأحد */
  async getGender(): Promise<string> { return (await this.ctx.storage.get<string>('gender')) ?? ''; }
  async setGender(g: string): Promise<void> { await this.ctx.storage.put('gender', g === 'f' || g === 'm' ? g : ''); }

  async monthStats(month: string): Promise<Record<string, GameStat>> {
    return (await this.ctx.storage.get<Record<string, GameStat>>(`st:${month}`)) ?? {};
  }

  async medals(): Promise<MedalRec[]> { return (await this.ctx.storage.get<MedalRec[]>('medals')) ?? []; }

  /** نتيجة مباراة: يرجع إحصائية اللعبة بعدها، والميدالية لو ترقّت */
  async recordResult(month: string, kind: string, res: 'w' | 'l' | 'd'): Promise<{ stat: GameStat; medal: number }> {
    const all = await this.monthStats(month);
    const before = all[kind];
    const stat = addResult(before, res);
    await this.ctx.storage.put(`st:${month}`, { ...all, [kind]: stat });
    const m0 = medalOf(before?.best ?? 0);
    const m1 = medalOf(stat.best);
    if (m1 > m0) {
      const list = (await this.medals()).filter((x) => !(x.m === month && x.k === kind && x.v < 4));
      await this.ctx.storage.put('medals', [{ m: month, k: kind, v: m1 }, ...list].slice(0, 500));
    }
    return { stat, medal: m1 > m0 ? m1 : 0 };
  }

  // ───── البطولات ─────
  /** البطولات اللي له فيها دعوة أو نظمها (الأحدث أول) */
  async tours(): Promise<string[]> { return (await this.ctx.storage.get<string[]>('tours')) ?? []; }
  async addTour(id: string): Promise<void> {
    const list = (await this.tours()).filter((x) => x !== id);
    await this.ctx.storage.put('tours', [id, ...list].slice(0, 60));
  }
  /** سجل البطولات العام (في مركز __tours__): كل بطولة تنسوى تطلع في تبويب البطولات */
  async publicTours(): Promise<string[]> { return (await this.ctx.storage.get<string[]>('pubTours')) ?? []; }
  async addPublicTour(id: string): Promise<void> {
    const list = (await this.publicTours()).filter((x) => x !== id);
    await this.ctx.storage.put('pubTours', [id, ...list].slice(0, 300));
  }
  async removePublicTours(ids: string[]): Promise<void> {
    const drop = new Set(ids);
    await this.ctx.storage.put('pubTours', (await this.publicTours()).filter((x) => !drop.has(x)));
  }
  /** كم بطولة نظم هالشهر (الملغية قبل البداية ما تنحسب). يتجدد مع أول كل شهر ميلادي،
   * و«tourMade2» عداد جديد: صفّر للكل مرة وحدة (العداد القديم tourMade ما عاد ينقرا) */
  async toursMade(month: string): Promise<number> { return (await this.ctx.storage.get<number>(`tourMade2:${month}`)) ?? 0; }
  /** المدفوعة منها (اللي بعد المجانية) */
  async toursPaid(month: string): Promise<number> { return (await this.ctx.storage.get<number>(`tourPaid:${month}`)) ?? 0; }
  async addTourMade(month: string, delta: number, paid = false): Promise<number> {
    const n = Math.max(0, (await this.toursMade(month)) + delta);
    await this.ctx.storage.put(`tourMade2:${month}`, n);
    if (paid) await this.ctx.storage.put(`tourPaid:${month}`, Math.max(0, (await this.toursPaid(month)) + delta));
    return n;
  }
  /** الكؤوس وميداليات المركز الثاني (مرة وحدة لكل بطولة) */
  async trophies(): Promise<TourAward[]> { return (await this.ctx.storage.get<TourAward[]>('trophies')) ?? []; }
  async addTrophy(a: TourAward): Promise<boolean> {
    const list = await this.trophies();
    if (list.some((x) => x.id === a.id)) return false;
    await this.ctx.storage.put('trophies', [a, ...list].slice(0, 300));
    await this.push({ type: 'trophy', trophy: a });
    return true;
  }
  /** شكل المشترك: الإطار ولون الاسم */
  async getLook(): Promise<Look> { return (await this.ctx.storage.get<Look>('look')) ?? {}; }
  async setLook(look: Look): Promise<void> { await this.ctx.storage.put('look', look); }

  /** تاج بطل الشهر في سجل الميداليات (مرة وحدة لكل شهر ولعبة) */
  async addCrown(month: string, kind: string, n: number): Promise<boolean> {
    const list = await this.medals();
    if (list.some((x) => x.m === month && x.k === kind && x.v === 4)) return false;
    await this.ctx.storage.put('medals', [{ m: month, k: kind, v: 4, n }, ...list].slice(0, 500));
    return true;
  }

  // ───── لوحة المتصدرين (في مركز واحد اسمه __board__) ─────
  /** يحدّث أعلى ١٠ للعبة في الشهر. record = صار الأول برقم جديد (١٠ وفوق) */
  async boardUpdate(month: string, kind: string, e: BoardEntry): Promise<{ record: boolean }> {
    const key = `bd:${month}`;
    const all = (await this.ctx.storage.get<Record<string, BoardEntry[]>>(key)) ?? {};
    const list = all[kind] ?? [];
    const top0 = list[0];
    const mine = list.find((x) => x.uid === e.uid);
    if (mine && mine.best >= e.best) {
      if (mine.username !== e.username) { mine.username = e.username; await this.ctx.storage.put(key, all); }
      return { record: false };
    }
    const next = [...list.filter((x) => x.uid !== e.uid), e].sort((a, b) => b.best - a.best || a.at - b.at).slice(0, 10);
    await this.ctx.storage.put(key, { ...all, [kind]: next });
    const record = next[0].uid === e.uid && e.best >= 10 && (!top0 || e.best > top0.best);
    return { record };
  }

  async board(month: string): Promise<Record<string, BoardEntry[]>> {
    return (await this.ctx.storage.get<Record<string, BoardEntry[]>>(`bd:${month}`)) ?? {};
  }

  /** أبطال الشهر: يتحسبون مرة وحدة بس (أول طلب بعد ما يخلص الشهر) */
  async finalizeChampions(month: string): Promise<{ first: boolean; list: (BoardEntry & { kind: string })[] }> {
    const done = await this.ctx.storage.get<(BoardEntry & { kind: string })[]>(`ch:${month}`);
    if (done) return { first: false, list: done };
    const all = await this.board(month);
    const list = Object.entries(all).filter(([, l]) => l.length).map(([kind, l]) => ({ ...l[0], kind }));
    await this.ctx.storage.put(`ch:${month}`, list);
    return { first: true, list };
  }

  // ───── الحظر: من حظرهم هذا اللاعب لا يدخلون أي طاولة يملكها ─────
  async ban(uid: string, username: string): Promise<void> {
    const banned = await this.map('banned');
    await this.ctx.storage.put('banned', { ...banned, [uid]: username });
  }

  async bans(): Promise<{ uid: string; username: string }[]> {
    return Object.entries(await this.map('banned')).map(([uid, username]) => ({ uid, username }));
  }

  async unban(uid: string): Promise<void> {
    const banned = await this.map('banned');
    delete banned[uid];
    await this.ctx.storage.put('banned', banned);
  }

  async isBanned(uid: string): Promise<boolean> {
    return uid in (await this.map('banned'));
  }

  /** الصورة الشخصية (صغيرة، مضغوطة من التطبيق): تُحفظ هنا مع وقت آخر تغيير */
  async setAvatar(data: ArrayBuffer | null, type = 'image/jpeg'): Promise<number> {
    const at = Date.now();
    if (data) await this.ctx.storage.put({ avatar: data, avatarType: type, avatarAt: at });
    else await this.ctx.storage.delete(['avatar', 'avatarType', 'avatarAt']);
    return at;
  }
  async getAvatar(): Promise<{ data: ArrayBuffer; type: string; at: number } | null> {
    const m = await this.ctx.storage.get(['avatar', 'avatarType', 'avatarAt']);
    const data = m.get('avatar') as ArrayBuffer | undefined;
    if (!data) return null;
    return { data, type: (m.get('avatarType') as string) ?? 'image/jpeg', at: (m.get('avatarAt') as number) ?? 0 };
  }

  // ───── تذاكر الدعم (في مركز واحد باسم __support__) ─────
  /** تذكرة جديدة: الصور تنحفظ لحالها (كل صورة مفتاح) */
  // ───── تذاكر الدعم (كلها في مركز «__support__») ─────
  // فهرس لكل لاعب (u:{uid} → أرقام تذاكره) عشان عدّ تذاكره أو حذفها ما يحمّل تذاكر الكل،
  // وفهرس للمغلقة بتاريخ إغلاقها (c:{وقت}:{رقم}) عشان تنحذف القديمة بدون تحميل الكل

  /** مرة وحدة: نبني الفهارس للتذاكر المحفوظة قبلها */
  private async supportIndexReady(): Promise<void> {
    if (await this.ctx.storage.get<boolean>('supIdx:v1')) return;
    const all = [...(await this.ctx.storage.list<SupportTicket>({ prefix: 't:' })).values()];
    const byUid: Record<string, string[]> = {};
    const put: Record<string, unknown> = { 'supIdx:v1': true };
    for (const t of all) {
      (byUid[t.uid] ??= []).push(t.id);
      if (t.status === 'closed') put[closedKey(t.closedAt ?? t.at, t.id)] = t.id;
    }
    for (const [uid, ids] of Object.entries(byUid)) put[`u:${uid}`] = ids;
    for (let i = 0, e = Object.entries(put); i < e.length; i += 100) await this.ctx.storage.put(Object.fromEntries(e.slice(i, i + 100)));
  }

  private async ticketsOf(uid: string): Promise<SupportTicket[]> {
    await this.supportIndexReady();
    const ids = (await this.ctx.storage.get<string[]>(`u:${uid}`)) ?? [];
    if (!ids.length) return [];
    return [...(await this.ctx.storage.get<SupportTicket>(ids.map((id) => `t:${id}`))).values()];
  }

  /** يحذف التذاكر المغلقة من أكثر من ٣٠ يوم (وصورها)، دفعة صغيرة كل مرة */
  private async pruneClosedTickets(): Promise<void> {
    await this.supportIndexReady();
    const cutoff = Date.now() - SUPPORT_CLOSED_KEEP_MS;
    const old = await this.ctx.storage.list<string>({ prefix: 'c:', end: closedKey(cutoff, ''), limit: 50 });
    for (const [key, id] of old) {
      const t = await this.supportGet(id);
      await this.ctx.storage.delete([key, `t:${id}`, ...Array.from({ length: t?.images ?? 0 }, (_, i) => `img:${id}:${i}`)]);
      if (t) {
        const ids = ((await this.ctx.storage.get<string[]>(`u:${t.uid}`)) ?? []).filter((x) => x !== id);
        if (ids.length) await this.ctx.storage.put(`u:${t.uid}`, ids); else await this.ctx.storage.delete(`u:${t.uid}`);
      }
    }
  }

  async supportCreate(t: { uid: string; username: string; kind: 'complaint' | 'question'; text: string; target?: { uid: string; name: string } }, images: ArrayBuffer[]): Promise<string> {
    await this.pruneClosedTickets();
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const ticket: SupportTicket = { id, ...t, images: images.length, at: Date.now(), status: 'open', messages: [{ from: 'user', text: t.text, at: Date.now() }] };
    const put: Record<string, unknown> = { [`t:${id}`]: ticket, [`u:${t.uid}`]: [...((await this.ctx.storage.get<string[]>(`u:${t.uid}`)) ?? []), id] };
    images.forEach((img, i) => { put[`img:${id}:${i}`] = img; });
    await this.ctx.storage.put(put);
    return id;
  }

  async supportList(uid?: string): Promise<SupportTicket[]> {
    if (!uid) await this.pruneClosedTickets();
    const all = uid ? await this.ticketsOf(uid) : [...(await this.ctx.storage.list<SupportTicket>({ prefix: 't:' })).values()];
    return all.sort((a, b) => b.at - a.at).slice(0, 200);
  }

  async supportGet(id: string): Promise<SupportTicket | null> {
    return (await this.ctx.storage.get<SupportTicket>(`t:${id}`)) ?? null;
  }

  async supportImage(id: string, i: number): Promise<ArrayBuffer | null> {
    return (await this.ctx.storage.get<ArrayBuffer>(`img:${id}:${i}`)) ?? null;
  }

  /**
   * رد على التذكرة: من المطور (تصير «تم الرد») أو من صاحبها (ترجع «مفتوحة»).
   * صاحب التذكرة: حد ٥٠ رسالة للتذكرة، و٢٠ رد بالساعة على كل تذاكره (الدعم بلا حد)
   */
  async supportReply(id: string, from: 'user' | 'dev', text: string): Promise<SupportTicket | 'ticket-full' | 'too-many-replies' | null> {
    const t = await this.supportGet(id);
    if (!t) return null;
    if (from === 'user') {
      if (t.messages.length >= SUPPORT_MAX_MESSAGES) return 'ticket-full';
      const hourAgo = Date.now() - 60 * 60_000;
      const recent = (await this.ticketsOf(t.uid)).reduce((n, x) => n + x.messages.filter((m) => m.from === 'user' && m.at > hourAgo).length, 0);
      if (recent >= SUPPORT_MAX_REPLIES_PER_HOUR) return 'too-many-replies';
    }
    if (t.status === 'closed') await this.ctx.storage.delete(closedKey(t.closedAt ?? t.at, t.id));
    t.messages.push({ from, text, at: Date.now() });
    t.status = from === 'dev' ? 'answered' : 'open';
    delete t.closedAt;
    await this.ctx.storage.put(`t:${id}`, t);
    return t;
  }

  /** حذف الحساب: تذاكره وصورها تنحذف كلها */
  async supportDeleteByUid(uid: string): Promise<void> {
    for (const t of await this.ticketsOf(uid)) {
      await this.ctx.storage.delete([`t:${t.id}`, closedKey(t.closedAt ?? t.at, t.id), ...Array.from({ length: t.images ?? 0 }, (_, i) => `img:${t.id}:${i}`)]);
    }
    await this.ctx.storage.delete(`u:${uid}`);
  }

  /** حد للتذاكر: كم تذكرة مفتوحة عنده، وكم أرسل آخر ٢٤ ساعة */
  async supportCounts(uid: string): Promise<{ open: number; today: number }> {
    const mine = await this.ticketsOf(uid);
    return { open: mine.filter((t) => t.status !== 'closed').length, today: mine.filter((t) => t.at > Date.now() - 24 * 60 * 60_000).length };
  }

  async supportClose(id: string): Promise<void> {
    await this.supportIndexReady();
    const t = await this.supportGet(id);
    if (!t || t.status === 'closed') return;
    t.status = 'closed';
    t.closedAt = Date.now();
    await this.ctx.storage.put({ [`t:${id}`]: t, [closedKey(t.closedAt, id)]: id });
  }

  async setNote(note: string): Promise<void> { await this.ctx.storage.put('note', note.slice(0, 400)); }
  // ───── سجل اللعب الشامل (مركز «__game__»): كل سطر في مفتاح، ونحتفظ بآخر GAME_LOG_MAX سطر ─────
  async logPush(lines: string[]): Promise<void> {
    let n = (await this.ctx.storage.get<number>('logN')) ?? 0;
    const put: Record<string, string> = {};
    for (const l of lines) put[`log:${String(n++).padStart(10, '0')}`] = l.slice(0, 600);
    await this.ctx.storage.put(put);
    await this.ctx.storage.put('logN', n);
    const old = n - GAME_LOG_MAX;
    if (old > 0 && n % 200 < lines.length) {
      const stale = await this.ctx.storage.list<string>({ prefix: 'log:', end: `log:${String(old).padStart(10, '0')}`, limit: 1000 });
      if (stale.size) await this.ctx.storage.delete([...stale.keys()]);
    }
  }
  /** آخر الأسطر (الأحدث آخر)، واختيارياً اللي فيها نص معيّن (رمز الطاولة مثلاً) */
  async logRead(limit = 500, q = ''): Promise<string[]> {
    const all = await this.ctx.storage.list<string>({ prefix: 'log:', reverse: true, limit: q ? 20000 : Math.min(limit, 5000) });
    const out: string[] = [];
    for (const v of all.values()) { if (!q || v.includes(q)) out.push(v); if (out.length >= limit) break; }
    return out.reverse();
  }

  async getNote(): Promise<string> { return (await this.ctx.storage.get<string>('note')) ?? ''; }
  /** إعلان المطور الحالي (مركز '__announce__'): رقمه يتغير مع كل إعلان، فكل جهاز يعرضه مرة وحدة */
  async setAnnounce(a: { id: number; text: string } | null): Promise<void> {
    if (a) await this.ctx.storage.put('announce', a); else await this.ctx.storage.delete('announce');
  }
  async getAnnounce(): Promise<{ id: number; text: string } | null> { return (await this.ctx.storage.get<{ id: number; text: string }>('announce')) ?? null; }
  /** تنبيهات التحديث (في مركز الإعلانات): فاضي = كلها مطفية */
  async getUpdate(): Promise<AppUpdate> { return (await this.ctx.storage.get<AppUpdate>('appUpdate')) ?? {}; }
  async setUpdate(u: AppUpdate): Promise<void> { await this.ctx.storage.put('appUpdate', u); }
  private announceUpdate(): Promise<AppUpdate> { return this.env.HUBS.get(this.env.HUBS.idFromName('__announce__')).getUpdate(); }

  /** نسخة قديمة فتحت التطبيق: شريط التحديث (لو المطور مشغّله)، بعد لحظة عشان تكون الشاشة ظهرت */
  private async oldAppBar(ws: WebSocket): Promise<void> {
    if (Date.now() - ((await this.ctx.storage.get<number>('barAt')) ?? 0) < BAR_EVERY) return;
    const text = (await this.announceUpdate()).bar;
    if (!text) return;
    await this.ctx.storage.put('barAt', Date.now());
    await new Promise((ok) => setTimeout(ok, 4000));
    ws.send(JSON.stringify({ type: 'record', text }));
  }
  /** نسخة قديمة دخلت طاولة: نص نافذة التحديث، مرة في اليوم */
  async oldAppBox(): Promise<string | null> {
    if (Date.now() - ((await this.ctx.storage.get<number>('boxAt')) ?? 0) < BOX_EVERY) return null;
    const text = (await this.announceUpdate()).box;
    if (!text) return null;
    await this.ctx.storage.put('boxAt', Date.now());
    return text;
  }
  /** سجل تشخيص: آخر 80 سطر */
  async appendNote(line: string): Promise<void> {
    const lines = ((await this.ctx.storage.get<string>('note')) ?? '').split('\n').filter(Boolean);
    lines.push(line.slice(0, 200));
    await this.ctx.storage.put('note', lines.slice(-400).join('\n'));
  }

  /** حذف الحساب: يمسح كل بيانات اللاعب هنا ويغلق اتصالاته، ويرجع قائمة أصدقائه لإزالته عندهم */
  async wipe(): Promise<string[]> {
    const friends = Object.keys(await this.map('friends'));
    for (const ws of this.ctx.getWebSockets()) { try { ws.close(1000, 'account deleted'); } catch { /* closed */ } }
    await this.ctx.storage.deleteAll();
    return friends;
  }

  // ───── اتصال التطبيق ─────

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('bad request', { status: 400 });
    const wasOnline = this.liveSockets().length > 0;
    const uid = request.headers.get('X-Uid') ?? '';
    const device = request.headers.get('X-Device') ?? '';
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    // جوال قديم والحساب انفتح من جوال ثاني بعده: يتسجل خروجه (النسخ القديمة بدون رقم جوال ما تتأثر)
    if (device) {
      const current = await this.ctx.storage.get<string>('device');
      if (!current) await this.ctx.storage.put('device', device);
      else if (current !== device) {
        pair[1].serializeAttachment({ at: 0, uid });
        this.kickDevice(pair[1], `جوال ${device.slice(0, 6)} رجع يتصل والحساب صار على ${current.slice(0, 6)}`);
        return new Response(null, { status: 101, webSocket: pair[0] });
      }
    }
    const counts = new URL(request.url).searchParams.get('counts') === '1';
    // نسخة التطبيق (الجديدة ترسل gen=2): الدعوات للأشياء الجديدة ما توصل للنسخة القديمة
    const gen = Number(new URL(request.url).searchParams.get('gen') ?? 0) || 0;
    await this.ctx.storage.put('gen', gen);
    pair[1].serializeAttachment({ at: Date.now(), uid, device, ...(counts ? { counts: true } : {}) });
    // عدد المتصلين في التطبيق كله: كل نسخ التطبيق تتصل هنا (حتى القديمة اللي ما تعرف غرفة المتصلين)
    // (المخفي ما ينحسب: الباقة الاحترافية)
    if (uid && await this.ctx.storage.get<string>('uid') !== uid) await this.ctx.storage.put('uid', uid);
    if (uid && !(await this.isHidden())) void this.env.PRESENCE.get(this.env.PRESENCE.idFromName('global')).hubOnline(uid).catch(() => {});
    pair[1].send(JSON.stringify({ type: 'state', ...(await this.getState()) }));
    // مباراته في البطولة قربت وهو مقفل التطبيق: ينتقل أول ما يفتح
    const late = await this.ctx.storage.get<{ e: Record<string, unknown>; until: number }>('lateEvent');
    if (late) {
      await this.ctx.storage.delete('lateEvent');
      if (Date.now() < late.until) pair[1].send(JSON.stringify(late.e));
    }
    if (counts) this.ctx.waitUntil(this.sendFriendsOnline());
    if (uid && gen < QUICK_GEN) this.ctx.waitUntil(this.oldAppBar(pair[1]).catch(() => {}));
    // صار متصلاً: أصدقاؤه يشوفونه متصل فوراً
    if (!wasOnline) this.notifyFriends();
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async webSocketMessage(ws: WebSocket, msg: string | ArrayBuffer) {
    // نبضة للإبقاء على الاتصال
    if (msg === 'ping') ws.send('pong');
  }

  async webSocketClose(ws: WebSocket) {
    try { ws.close(); } catch { /* already closed */ }
    // خرج من التطبيق (آخر اتصال له): أصدقاؤه يشوفونه غير متصل فوراً
    if (this.liveSockets(ws).length === 0) {
      this.notifyFriends();
      const uid = (ws.deserializeAttachment() as { uid?: string } | null)?.uid;
      if (uid) void this.env.PRESENCE.get(this.env.PRESENCE.idFromName('global')).hubOffline(uid).catch(() => {});
    }
  }

  async webSocketError(ws: WebSocket) {
    await this.webSocketClose(ws);
  }
}

export interface SupportTicket {
  id: string; uid: string; username: string;
  kind: 'complaint' | 'question';
  text: string;
  /** عدد الصور المرفقة (٠ إلى ٤) */
  images: number;
  at: number;
  status: 'open' | 'answered' | 'closed';
  /** وقت الإغلاق (التذاكر المغلقة من أكثر من ٣٠ يوم تنحذف) */
  closedAt?: number;
  messages: { from: 'user' | 'dev'; text: string; at: number }[];
  /** البلاغ: الحساب المبلَّغ عنه (المطوّر يقدر يحظره من التذكرة) */
  target?: { uid: string; name: string };
}

/** حدود تذاكر الدعم */
export const SUPPORT_MAX_MESSAGES = 50;
export const SUPPORT_MAX_REPLIES_PER_HOUR = 20;
export const SUPPORT_REPLY_MAX_CHARS = 2000;
const SUPPORT_CLOSED_KEEP_MS = 30 * 24 * 3600_000;
const closedKey = (at: number, id: string) => `c:${String(at).padStart(15, '0')}:${id}`;
