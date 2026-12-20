import type { Env } from './env';
import type { Note } from './user-hub';

/**
 * صفحة التنبيهات (الجرس في الرئيسية). كل تنبيه يبقى ٢٤ ساعة.
 * العامة (البطولة العامة وإشعارات المطور) تنحفظ مرة وحدة في مركز '__public__' وتوصل لكل اللي فاتحين التطبيق،
 * والخاصة تنحفظ عند كل لاعب.
 */
export async function publicNote(env: Env, n: Omit<Note, 'id' | 'at'>): Promise<void> {
  const note = await env.HUBS.get(env.HUBS.idFromName('__public__')).addNote(n);
  await env.PRESENCE.get(env.PRESENCE.idFromName('global')).event({ type: 'note', note }).catch(() => {});
}

export async function userNote(env: Env, uids: Iterable<string>, n: Omit<Note, 'id' | 'at'>): Promise<void> {
  await Promise.all([...new Set(uids)].map((u) => env.HUBS.get(env.HUBS.idFromName(u)).addNote(n).catch(() => {})));
}

/** تنبيهاتك (الخاصة والعامة) من الأحدث، وكم واحد جديد ما شفته.
 * دعوة البطولة فيها زر انضم/رفض بس وهي لسا مفتوحة لك (live): لو رديت أو انقفل التسجيل تصير تنبيه عادي بوقته بس */
export async function notesFor(env: Env, uid: string): Promise<{ notes: (Note & { live?: boolean; pub?: boolean })[]; unread: number }> {
  const mine = env.HUBS.get(env.HUBS.idFromName(uid));
  const [own, pub, seen] = await Promise.all([mine.notesNow(), env.HUBS.get(env.HUBS.idFromName('__public__')).notesNow(), mine.notesSeen()]);
  const notes: (Note & { live?: boolean; pub?: boolean })[] = [...own, ...pub.map((n) => ({ ...n, pub: true }))].sort((a, b) => b.at - a.at).slice(0, 100);
  const ids = [...new Set(notes.filter((n) => n.kind === 'invite' && n.tourId).map((n) => n.tourId!))];
  const live = new Set<string>();
  if (env.TOURS) {
    const TOURS = env.TOURS;
    await Promise.all(ids.map(async (id) => {
      try {
        const t = await TOURS.get(TOURS.idFromString(id)).get();
        // اختيار الشركاء: البطولة شغالة من البداية، والدعوة مفتوحة لين ينتهي وقت الاختيار
        if (!t || (t.phase !== 'invite' && !(t.spec.pick && !t.pickDone && t.phase === 'run'))) return;
        if (t.open) { if (Date.now() < t.open.closeAt && !t.players.some((p) => p.uid === uid)) live.add(id); }
        else if (t.players.some((p) => p.uid === uid && p.st === 'p')) live.add(id);
      } catch { /* بطولة محذوفة */ }
    }));
  }
  for (const n of notes) if (n.kind === 'invite' && n.tourId && live.has(n.tourId)) n.live = true;
  return { notes, unread: notes.filter((n) => n.at > seen).length };
}
