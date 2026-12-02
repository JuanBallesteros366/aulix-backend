import crypto from 'crypto';
import type { Socket } from 'socket.io';
import { initFirebase } from '../config/firebase';

export interface SocketUser {
  uid: string;
  email: string;
  name?: string;
  picture?: string;
  provider?: string;
}

const SESSION_SECRET =
  process.env.SESSION_SECRET || 'aulix-sprint1-firebase-session-secret';

/** Misma verificación de los tokens `sr1.` que usa backend-api. */
function verifyBackendSessionToken(token: string): SocketUser | null {
  if (!token.startsWith('sr1.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, data, signature] = parts;
  const expected = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(data)
    .digest('base64url');

  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (!parsed.uid || (parsed.exp && Date.now() > parsed.exp)) return null;
    return {
      uid: parsed.uid,
      email: parsed.email || '',
      name: parsed.name,
      picture: parsed.picture,
      provider: parsed.provider || 'password',
    };
  } catch {
    return null;
  }
}

async function verifyToken(token: string): Promise<SocketUser | null> {
  const session = verifyBackendSessionToken(token);
  if (session) return session;

  const { auth } = initFirebase();
  if (!auth) return null;
  try {
    const decoded = await auth.verifyIdToken(token);
    return {
      uid: decoded.uid,
      email: decoded.email || '',
      name: decoded.name,
      picture: decoded.picture,
      provider: decoded.firebase?.sign_in_provider || 'password',
    };
  } catch {
    return null;
  }
}

/**
 * TS-02: solo se permite la conexión a quien tenga sesión.
 * El cliente envía el token en `auth: { token }` al abrir el socket.
 */
export async function socketAuth(
  socket: Socket,
  next: (err?: Error) => void
): Promise<void> {
  const raw = socket.handshake.auth?.token;
  const token = typeof raw === 'string' ? raw.trim() : '';

  if (!token) {
    return next(new Error('No autorizado. Debes iniciar sesión.'));
  }

  const user = await verifyToken(token);
  if (!user) {
    return next(
      new Error('No autorizado. Tu sesión expiró o no es válida.')
    );
  }

  socket.data.user = user;
  next();
}
