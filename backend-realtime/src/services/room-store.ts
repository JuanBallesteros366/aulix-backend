import { initFirebase } from '../config/firebase';

export interface RoomInfo {
  id: string;
  name: string;
  ownerUid: string;
  ownerName: string;
}

export const ROOM_ID_REGEX = /^AUL-[A-Z0-9]{4}$/;

export class StoreUnavailableError extends Error {
  constructor() {
    super('No pudimos conectar con la base de datos.');
    this.name = 'StoreUnavailableError';
  }
}

export function getDb() {
  const { db, error } = initFirebase();
  if (!db || error) throw new StoreUnavailableError();
  return db;
}

/** Deja el ID listo para validar: sin espacios al inicio o al final y en mayúsculas. */
export function normalizeRoomId(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .toUpperCase();
}

/** Lee la sala desde Firestore (colección "rooms"). Devuelve null si no existe. */
export async function findRoom(roomId: string): Promise<RoomInfo | null> {
  const snap = await getDb().collection('rooms').doc(roomId).get();
  if (!snap.exists) return null;
  const data = snap.data() || {};
  return {
    id: snap.id,
    name: typeof data.name === 'string' ? data.name : '',
    ownerUid: typeof data.ownerUid === 'string' ? data.ownerUid : '',
    ownerName: typeof data.ownerName === 'string' ? data.ownerName : '',
  };
}

/** Avatar elegido por la persona en su perfil (colección "users"): "avatar-1" a "avatar-5", emoji o iniciales. */
export async function findUserAvatar(uid: string): Promise<string | undefined> {
  try {
    const snap = await getDb().collection('users').doc(uid).get();
    const avatar = snap.exists ? snap.data()?.avatar : undefined;
    return typeof avatar === 'string' && avatar.length > 0 && avatar.length <= 12 ? avatar : undefined;
  } catch {
    return undefined;
  }
}
