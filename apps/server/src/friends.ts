import { randomUUID } from 'node:crypto';
import { BUILDINGS, CAST_POSES, type Friend, type NewFriend, type PersonLook } from '@ma/shared';
import { getDoc, setDoc } from './townhall.ts';

// Anna's real-life friends, as she describes them. Stored only in the local database.

const KEY = 'friends';
const HAIR = ['long', 'bob', 'bun', 'afro', 'braids', 'short'];
const colour = (v: unknown, fallback: string) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : fallback);

function clean(input: Partial<NewFriend>): NewFriend {
  const name = String(input.name ?? '').trim().slice(0, 40);
  if (!name) throw new Error('Give your friend a name.');
  const l = (input.look ?? {}) as Partial<PersonLook>;
  const look: PersonLook = {
    skin: colour(l.skin, '#8a5636'),
    hair: colour(l.hair, '#120d0c'),
    hairStyle: HAIR.includes(l.hairStyle as string) ? (l.hairStyle as PersonLook['hairStyle']) : 'long',
    top: colour(l.top, '#ff5ca8'),
    bottom: colour(l.bottom, '#5b8fd6'),
    flares: !!l.flares,
    shoes: colour(l.shoes, '#ffffff'),
    glasses: !!l.glasses,
  };
  const place = input.place && input.place in BUILDINGS ? input.place : 'town-hall';
  const pose = CAST_POSES.some((p) => p.id === input.pose) ? input.pose! : 'waving';
  return { name, look, place, pose, doing: String(input.doing ?? '').trim().slice(0, 80) };
}

export const listFriends = () => getDoc<Friend[]>(KEY, []);

export function createFriend(input: Partial<NewFriend>): Friend {
  const f: Friend = { id: randomUUID(), createdAt: new Date().toISOString(), ...clean(input) };
  setDoc(KEY, [...listFriends(), f]);
  return f;
}

export function updateFriend(id: string, input: Partial<NewFriend>): Friend {
  const list = listFriends();
  const i = list.findIndex((f) => f.id === id);
  if (i < 0) throw new Error('Friend not found');
  list[i] = { ...list[i], ...clean({ ...list[i], ...input }) };
  setDoc(KEY, list);
  return list[i];
}

export function deleteFriend(id: string) {
  setDoc(KEY, listFriends().filter((f) => f.id !== id));
}
