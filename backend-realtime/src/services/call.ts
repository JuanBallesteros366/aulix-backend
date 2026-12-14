/** Quién está en la videollamada de cada sala (en memoria del servidor). Cada pestaña es un par distinto. */
export interface CallPeer {
  socketId: string;
  uid: string;
  displayName: string;
  /** true = micrófono encendido y transmitiendo */
  audio: boolean;
  /** true = cámara encendida y transmitiendo */
  video: boolean;
}

const calls = new Map<string, Map<string, CallPeer>>();

export function callSize(roomId: string): number {
  return calls.get(roomId)?.size ?? 0;
}

export function isInCall(roomId: string, socketId: string): boolean {
  return calls.get(roomId)?.has(socketId) ?? false;
}

export function joinCall(roomId: string, peer: CallPeer) {
  if (!calls.has(roomId)) calls.set(roomId, new Map());
  calls.get(roomId)!.set(peer.socketId, peer);
}

export function leaveCall(roomId: string, socketId: string): CallPeer | null {
  const peers = calls.get(roomId);
  const peer = peers?.get(socketId) ?? null;
  peers?.delete(socketId);
  if (peers && peers.size === 0) calls.delete(roomId);
  return peer;
}

/** Los demás en la llamada, con su estado actual (sirve para quien llega tarde). */
export function listPeers(roomId: string, exceptSocketId?: string): CallPeer[] {
  return [...(calls.get(roomId)?.values() ?? [])].filter(
    (p) => p.socketId !== exceptSocketId
  );
}

export function setMediaState(
  roomId: string,
  socketId: string,
  audio: boolean,
  video: boolean
): CallPeer | null {
  const peer = calls.get(roomId)?.get(socketId);
  if (!peer) return null;
  peer.audio = audio;
  peer.video = video;
  return peer;
}

export function clearCall(roomId: string) {
  calls.delete(roomId);
}
