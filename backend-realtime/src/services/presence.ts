export interface Participant {
  uid: string;
  displayName: string;
  picture?: string;
  /** Avatar del perfil, para mostrarlo en la lista y en la videollamada. */
  avatar?: string;
}

/** Quién está conectado en cada sala (en memoria del servidor). */
const rooms = new Map<string, Map<string, Participant>>();

export function addParticipant(roomId: string, socketId: string, p: Participant) {
  if (!rooms.has(roomId)) rooms.set(roomId, new Map());
  rooms.get(roomId)!.set(socketId, p);
}

export function removeParticipant(roomId: string, socketId: string): Participant | null {
  const members = rooms.get(roomId);
  const p = members?.get(socketId) ?? null;
  members?.delete(socketId);
  if (members && members.size === 0) rooms.delete(roomId);
  return p;
}

/** Lista sin repetidos: si alguien abre la sala en dos pestañas, aparece una sola vez. */
export function listParticipants(roomId: string): Participant[] {
  const byUid = new Map<string, Participant>();
  for (const p of rooms.get(roomId)?.values() ?? []) {
    if (!byUid.has(p.uid)) byUid.set(p.uid, p);
  }
  return [...byUid.values()].sort((a, b) =>
    a.displayName.localeCompare(b.displayName, 'es')
  );
}

export function isUserInRoom(roomId: string, uid: string): boolean {
  for (const p of rooms.get(roomId)?.values() ?? []) {
    if (p.uid === uid) return true;
  }
  return false;
}

/** Olvida a todos los de una sala (cuando se elimina). */
export function clearRoom(roomId: string) {
  rooms.delete(roomId);
}
