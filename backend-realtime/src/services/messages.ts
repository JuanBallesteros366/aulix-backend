import { getDb } from './room-store';

export interface ChatMessage {
  id: string;
  roomId: string;
  content: string;
  senderUid: string;
  senderName: string;
  createdAt: string;
  /** Marca de orden (milisegundos × 1000 + contador): evita empates entre mensajes del mismo instante. */
  ts: number;
}

let counter = 0;
function nextTs(): number {
  counter = (counter + 1) % 1000;
  return Date.now() * 1000 + counter;
}

function messagesRef(roomId: string) {
  return getDb().collection('rooms').doc(roomId).collection('messages');
}

/** Guarda el mensaje en rooms/{roomId}/messages y devuelve lo que se envía a la sala. */
export async function saveMessage(
  roomId: string,
  input: { content: string; senderUid: string; senderName: string }
): Promise<ChatMessage> {
  const ts = nextTs();
  const createdAt = new Date(Math.floor(ts / 1000)).toISOString();
  const data = {
    content: input.content,
    senderUid: input.senderUid,
    senderName: input.senderName,
    createdAt,
    ts,
  };
  const ref = await messagesRef(roomId).add(data);
  return { id: ref.id, roomId, ...data };
}

export const HISTORY_PAGE_SIZE = 50;

/**
 * US-11: devuelve hasta 50 mensajes, del más antiguo al más nuevo.
 * Sin `before` entrega los últimos; con `before` (la marca `ts` del mensaje más antiguo
 * que ya se ve) entrega los 50 anteriores.
 */
export async function loadHistory(
  roomId: string,
  before?: number
): Promise<{ messages: ChatMessage[]; hasMore: boolean }> {
  let query = messagesRef(roomId)
    .orderBy('ts', 'desc')
    .limit(HISTORY_PAGE_SIZE + 1);
  if (typeof before === 'number' && Number.isFinite(before)) {
    query = query.startAfter(before);
  }
  const snap = await query.get();
  const docs = snap.docs.slice(0, HISTORY_PAGE_SIZE);
  const messages = docs
    .map((d) => {
      const x = d.data();
      return {
        id: d.id,
        roomId,
        content: String(x.content ?? ''),
        senderUid: String(x.senderUid ?? ''),
        senderName: String(x.senderName ?? 'Estudiante'),
        createdAt: String(x.createdAt ?? ''),
        ts: Number(x.ts ?? 0),
      } as ChatMessage;
    })
    .reverse();
  return { messages, hasMore: snap.docs.length > HISTORY_PAGE_SIZE };
}
