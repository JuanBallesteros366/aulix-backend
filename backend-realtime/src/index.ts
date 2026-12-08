import express, { Request, Response } from 'express';
import http from 'http';
import cors from 'cors';
import dotenv from 'dotenv';
import { Server, Socket } from 'socket.io';
import { socketAuth, SocketUser } from './middlewares/socket-auth';
import {
  findRoom,
  normalizeRoomId,
  ROOM_ID_REGEX,
  StoreUnavailableError,
} from './services/room-store';
import { loadHistory, saveMessage } from './services/messages';
import {
  addParticipant,
  clearRoom,
  isUserInRoom,
  listParticipants,
  removeParticipant,
} from './services/presence';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 4001;

// Orígenes permitidos (separados por coma). En producción: la URL de Vercel.
const allowedOrigins = (
  process.env.ALLOWED_ORIGIN ||
  process.env.CORS_ORIGIN ||
  'http://localhost:5173'
)
  .split(',')
  .map((o) => o.trim().replace(/\/$/, ''))
  .filter(Boolean);

const MAX_MESSAGE_LENGTH = 1000;
const RATE_WINDOW_MS = 5000;
const RATE_MAX_MESSAGES = 10;

app.use(cors({ origin: allowedOrigins }));
app.use(express.json());

const httpServer = http.createServer(app);

const io = new Server(httpServer, {
  cors: {
    origin: allowedOrigins,
    methods: ['GET', 'POST'],
  },
});

app.get('/', (_req: Request, res: Response) => {
  res.status(200).json({
    ok: true,
    service: 'aulix-backend-realtime',
    message: 'Servidor de tiempo real de Aulix. Requiere sesión para conectarse.',
    health: '/health',
  });
});

app.get('/health', (_req: Request, res: Response) => {
  res.status(200).json({
    ok: true,
    service: 'aulix-backend-realtime',
    connectedClients: io.engine.clientsCount,
    timestamp: new Date().toISOString(),
  });
});

// TS-02: ninguna conexión sin sesión válida.
io.use(socketAuth);

io.on('connection', (socket: Socket) => {
  const user = socket.data.user as SocketUser;
  const displayName = user.name || user.email.split('@')[0] || 'Estudiante';
  console.log(`[backend-realtime] Conectado: ${socket.id} (uid ${user.uid})`);

  /** Saca al socket de una sala y avisa a los demás (salir, cambiar de sala o desconectarse). */
  const leaveRoom = (roomId: string) => {
    removeParticipant(roomId, socket.id);
    socket.leave(roomId);
    if (!isUserInRoom(roomId, user.uid)) {
      socket.to(roomId).emit('room:user-left', {
        uid: user.uid,
        displayName,
        leftAt: new Date().toISOString(),
      });
    }
    io.to(roomId).emit('room:participants', {
      roomId,
      participants: listParticipants(roomId),
    });
  };

  // US-08: unirse a una sala con su ID (se valida contra Firestore).
  socket.on(
    'room:join',
    async (payload: { roomId?: string }, ack?: (r: unknown) => void) => {
      const reply = typeof ack === 'function' ? ack : () => undefined;
      const roomId = normalizeRoomId(payload?.roomId);

      if (!roomId) {
        return reply({ ok: false, code: 'EMPTY', error: 'Escribe el ID de la sala.' });
      }
      if (!ROOM_ID_REGEX.test(roomId)) {
        return reply({
          ok: false,
          code: 'INVALID_ID',
          error: 'El ID no es válido. Debe verse así: AUL-7X4Q.',
        });
      }

      try {
        const room = await findRoom(roomId);
        if (!room) {
          return reply({
            ok: false,
            code: 'NOT_FOUND',
            error: 'No encontramos esa sala. Revisa el ID e inténtalo de nuevo.',
          });
        }

        // Un socket está en una sola sala a la vez.
        for (const other of socket.rooms) {
          if (other !== socket.id && other !== roomId) leaveRoom(other);
        }

        socket.join(roomId);
        const alreadyHere = isUserInRoom(roomId, user.uid);
        addParticipant(roomId, socket.id, {
          uid: user.uid,
          displayName,
          picture: user.picture,
        });
        if (!alreadyHere) {
          socket.to(roomId).emit('room:user-joined', {
            uid: user.uid,
            displayName,
            joinedAt: new Date().toISOString(),
          });
        }
        io.to(roomId).emit('room:participants', {
          roomId,
          participants: listParticipants(roomId),
        });

        reply({
          ok: true,
          roomId,
          room,
          role: room.ownerUid === user.uid ? 'host' : 'member',
          participants: listParticipants(roomId),
        });
      } catch (err) {
        console.error('[backend-realtime] room:join', err);
        reply({
          ok: false,
          code: err instanceof StoreUnavailableError ? 'UNAVAILABLE' : 'ERROR',
          error: 'No pudimos entrar a la sala en este momento. Inténtalo de nuevo en unos segundos.',
        });
      }
    }
  );

  socket.on('room:leave', (payload: { roomId?: string }, ack?: (r: unknown) => void) => {
    const roomId = normalizeRoomId(payload?.roomId);
    if (roomId && socket.rooms.has(roomId)) leaveRoom(roomId);
    if (typeof ack === 'function') ack({ ok: true });
  });

  // US-10: mensajería instantánea. Se guarda en Firestore desde el servidor y luego se envía solo a la sala.
  let recentSends: number[] = [];
  socket.on(
    'chat:message',
    async (
      payload: { roomId?: string; content?: string },
      ack?: (r: unknown) => void
    ) => {
      const reply = typeof ack === 'function' ? ack : () => undefined;
      const roomId = normalizeRoomId(payload?.roomId);
      const content =
        typeof payload?.content === 'string' ? payload.content.trim() : '';

      // Solo quien ya está dentro de la sala puede escribir en ella.
      if (!roomId || !socket.rooms.has(roomId)) {
        return reply({ ok: false, code: 'NOT_IN_ROOM', error: 'Entra a la sala para poder escribir.' });
      }
      if (!content) {
        return reply({ ok: false, code: 'EMPTY', error: 'Escribe un mensaje antes de enviarlo.' });
      }
      if (content.length > MAX_MESSAGE_LENGTH) {
        return reply({
          ok: false,
          code: 'TOO_LONG',
          error: `El mensaje es muy largo. Máximo ${MAX_MESSAGE_LENGTH} caracteres.`,
        });
      }
      const now = Date.now();
      recentSends = recentSends.filter((t) => now - t < RATE_WINDOW_MS);
      if (recentSends.length >= RATE_MAX_MESSAGES) {
        return reply({ ok: false, code: 'RATE_LIMIT', error: 'Vas muy rápido. Espera un momento para enviar otro mensaje.' });
      }
      recentSends.push(now);

      try {
        const message = await saveMessage(roomId, {
          content,
          senderUid: user.uid,
          senderName: displayName,
        });
        io.to(roomId).emit('chat:message', message);
        reply({ ok: true, message });
      } catch (err) {
        console.error('[backend-realtime] chat:message', err);
        reply({
          ok: false,
          code: 'ERROR',
          error: 'No pudimos enviar tu mensaje. Inténtalo de nuevo.',
        });
      }
    }
  );

  // US-07: avisos cuando el anfitrión edita o elimina la sala por la API.
  // El servidor no se fía de lo que dice el cliente: consulta Firestore y avisa solo si el cambio es real.
  socket.on('room:updated', async (payload: { roomId?: string }, ack?: (r: unknown) => void) => {
    const reply = typeof ack === 'function' ? ack : () => undefined;
    const roomId = normalizeRoomId(payload?.roomId);
    if (!ROOM_ID_REGEX.test(roomId)) return reply({ ok: false });
    try {
      const room = await findRoom(roomId);
      if (!room) return reply({ ok: false });
      io.to(roomId).emit('room:updated', { roomId, name: room.name });
      reply({ ok: true });
    } catch {
      reply({ ok: false });
    }
  });

  socket.on('room:deleted', async (payload: { roomId?: string }, ack?: (r: unknown) => void) => {
    const reply = typeof ack === 'function' ? ack : () => undefined;
    const roomId = normalizeRoomId(payload?.roomId);
    if (!ROOM_ID_REGEX.test(roomId)) return reply({ ok: false });
    try {
      const room = await findRoom(roomId);
      if (room) return reply({ ok: false }); // la sala sigue existiendo: no se avisa nada
      socket.to(roomId).emit('room:deleted', {
        roomId,
        message: 'El anfitrión eliminó esta sala.',
      });
      io.in(roomId).socketsLeave(roomId);
      clearRoom(roomId);
      reply({ ok: true });
    } catch {
      reply({ ok: false });
    }
  });

  // US-11: historial del chat, ordenado y por partes.
  socket.on(
    'chat:history',
    async (
      payload: { roomId?: string; before?: number },
      ack?: (r: unknown) => void
    ) => {
      const reply = typeof ack === 'function' ? ack : () => undefined;
      const roomId = normalizeRoomId(payload?.roomId);
      if (!roomId || !socket.rooms.has(roomId)) {
        return reply({ ok: false, code: 'NOT_IN_ROOM', error: 'Entra a la sala para ver sus mensajes.' });
      }
      try {
        const { messages, hasMore } = await loadHistory(roomId, payload?.before);
        reply({ ok: true, messages, hasMore });
      } catch (err) {
        console.error('[backend-realtime] chat:history', err);
        reply({
          ok: false,
          code: 'ERROR',
          error: 'No pudimos cargar los mensajes. Inténtalo de nuevo.',
        });
      }
    }
  );

  socket.on(
    'webrtc:signal',
    (payload: { targetSocketId?: string; signal?: unknown }) => {
      if (!payload?.targetSocketId) return;
      io.to(payload.targetSocketId).emit('webrtc:signal', {
        senderSocketId: socket.id,
        signal: payload.signal,
      });
    }
  );

  socket.on('disconnecting', () => {
    for (const roomId of socket.rooms) {
      if (roomId !== socket.id) leaveRoom(roomId);
    }
  });

  socket.on('disconnect', () => {
    console.log(`[backend-realtime] Desconectado: ${socket.id}`);
  });
});

httpServer.listen(PORT, () => {
  console.log(`[backend-realtime] Servidor Socket.IO escuchando en el puerto ${PORT}`);
});
