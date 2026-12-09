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
