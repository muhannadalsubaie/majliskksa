import { expect, it } from 'vitest';
import { healUsername } from './username-heal';

function fakeDb(init: Record<string, Record<string, unknown>>) {
  const docs = new Map(Object.entries(init));
  return {
    docs,
    async get(c: string, id: string) { return (docs.get(`${c}/${id}`) as Record<string, string | number>) ?? null; },
    async createIfMissing(c: string, id: string, d: Record<string, unknown>) { if (docs.has(`${c}/${id}`)) return false; docs.set(`${c}/${id}`, d); return true; },
    async update(c: string, id: string, d: Record<string, unknown>) { docs.set(`${c}/${id}`, { ...(docs.get(`${c}/${id}`) ?? {}), ...d }); },
  };
}

it('keeps a correct reservation', async () => {
  const db = fakeDb({ 'usernames/مهند': { uid: 'a' } });
  expect(await healUsername(db, 'a', 'مهند')).toBe('ok');
});
it('restores a missing reservation', async () => {
  const db = fakeDb({ 'users/a': { username: 'مهند' } });
  expect(await healUsername(db, 'a', 'مهند')).toBe('healed');
  expect(db.docs.get('usernames/مهند')?.uid).toBe('a');
});
it('asks for a new name when another account holds it', async () => {
  const db = fakeDb({ 'users/a': { username: 'مهند' }, 'usernames/مهند': { uid: 'b' } });
  expect(await healUsername(db, 'a', 'مهند')).toBe('reset');
  expect(db.docs.get('users/a')).toMatchObject({ username: '', nameReset: true });
  expect(db.docs.get('usernames/مهند')?.uid).toBe('b');
});
