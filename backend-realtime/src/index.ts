import express, { Request, Response } from 'express';
import http from 'http';
import cors from 'cors';
import dotenv from 'dotenv';
import { Server, Socket } from 'socket.io';
import { socketAuth, SocketUser } from './middlewares/socket-auth';
import {
  findRoom,
  findUserAvatar,
  normalizeRoomId,
  ROOM_ID_REGEX,
  StoreUnavailableError,
} from './services/room-store';
import { loadHistory, saveMessage } from './services/messages';
import {
  callSize,
  clearCall,
  isInCall,
  joinCall,
  leaveCall,
  listPeers,
  setMediaState,
} from './services/call';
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

// TS-03: la videollamada es una malla P2P, así que se limita el número de personas.
const MAX_CALL_PEERS = Number(process.env.MAX_CALL_PEERS) || 6;
const MAX_SIGNAL_BYTES = 16000;
const SIGNAL_WINDOW_MS = 10000;
const SIGNAL_MAX = 400;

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

  /** Saca al socket de la videollamada de la sala y avisa a los demás para que cierren su conexión con él. */
  const leaveCallOf = (roomId: string) => {
    const peer = leaveCall(roomId, socket.id);
    if (peer) {
      socket.to(roomId).emit('call:peer-left', {
        socketId: socket.id,
        uid: user.uid,
        displayName: peer.displayName,
      });
    }
  };

  /** Saca al socket de una sala y avisa a los demás (salir, cambiar de sala o desconectarse). */
  const leaveRoom = (roomId: string) => {
    leaveCallOf(roomId);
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

        const avatar = await findUserAvatar(user.uid);
        socket.join(roomId);
        const alreadyHere = isUserInRoom(roomId, user.uid);
        addParticipant(roomId, socket.id, {
          uid: user.uid,
          displayName,
          picture: user.picture,
          avatar,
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
      clearCall(roomId);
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

  // TS-03 / US-12: entrar a la videollamada de la sala.
  // Quien entra recibe a los que ya están (con su estado de micrófono y cámara) y es quien envía las ofertas.
  socket.on(
    'call:join',
    (
      payload: { roomId?: string; audio?: boolean; video?: boolean },
      ack?: (r: unknown) => void
    ) => {
      const reply = typeof ack === 'function' ? ack : () => undefined;
      const roomId = normalizeRoomId(payload?.roomId);
      if (!roomId || !socket.rooms.has(roomId)) {
        return reply({ ok: false, code: 'NOT_IN_ROOM', error: 'Entra a la sala para unirte a la videollamada.' });
      }
      if (!isInCall(roomId, socket.id) && callSize(roomId) >= MAX_CALL_PEERS) {
        return reply({
          ok: false,
          code: 'CALL_FULL',
          error: `La videollamada está llena. Pueden entrar hasta ${MAX_CALL_PEERS} personas.`,
        });
      }
      const audio = payload?.audio === true;
      const video = payload?.video === true;
      const peers = listPeers(roomId, socket.id).filter((p) => p.uid !== user.uid);
      joinCall(roomId, { socketId: socket.id, uid: user.uid, displayName, audio, video });
      socket.to(roomId).emit('call:peer-joined', {
        socketId: socket.id,
        uid: user.uid,
        displayName,
        audio,
        video,
      });
      reply({ ok: true, socketId: socket.id, peers });
    }
  );

  socket.on('call:leave', (payload: { roomId?: string }, ack?: (r: unknown) => void) => {
    const roomId = normalizeRoomId(payload?.roomId);
    if (roomId) leaveCallOf(roomId);
    if (typeof ack === 'function') ack({ ok: true });
  });

  // US-13: micrófono y cámara. Todos reciben el cambio al instante.
  socket.on(
    'call:media-state',
    (
      payload: { roomId?: string; audio?: boolean; video?: boolean },
      ack?: (r: unknown) => void
    ) => {
      const reply = typeof ack === 'function' ? ack : () => undefined;
      const roomId = normalizeRoomId(payload?.roomId);
      if (
        !roomId ||
        typeof payload?.audio !== 'boolean' ||
        typeof payload?.video !== 'boolean'
      ) {
        return reply({ ok: false, code: 'INVALID', error: 'Estado de micrófono o cámara no válido.' });
      }
      const peer = setMediaState(roomId, socket.id, payload.audio, payload.video);
      if (!peer) {
        return reply({ ok: false, code: 'NOT_IN_CALL', error: 'Primero entra a la videollamada.' });
      }
      socket.to(roomId).emit('call:media-state', {
        socketId: socket.id,
        uid: user.uid,
        audio: peer.audio,
        video: peer.video,
      });
      reply({ ok: true });
    }
  );

  // TS-03: el servidor solo reenvía ofertas, respuestas y candidatos ICE entre quienes están en la misma llamada.
  let recentSignals: number[] = [];
  socket.on(
    'webrtc:signal',
    (
      payload: { roomId?: string; targetSocketId?: string; signal?: { type?: string } },
      ack?: (r: unknown) => void
    ) => {
      const reply = typeof ack === 'function' ? ack : () => undefined;
      const roomId = normalizeRoomId(payload?.roomId);
      const target = payload?.targetSocketId;
      const signal = payload?.signal;
      if (
        !roomId ||
        typeof target !== 'string' ||
        !signal ||
        !['offer', 'answer', 'candidate'].includes(String(signal.type)) ||
        JSON.stringify(signal).length > MAX_SIGNAL_BYTES
      ) {
        return reply({ ok: false, code: 'INVALID' });
      }
      const now = Date.now();
      recentSignals = recentSignals.filter((t) => now - t < SIGNAL_WINDOW_MS);
      if (recentSignals.length >= SIGNAL_MAX) return reply({ ok: false, code: 'RATE_LIMIT' });
      recentSignals.push(now);

      if (!isInCall(roomId, socket.id) || !isInCall(roomId, target)) {
        return reply({ ok: false, code: 'NOT_IN_CALL' });
      }
      io.to(target).emit('webrtc:signal', {
        roomId,
        senderSocketId: socket.id,
        signal,
      });
      reply({ ok: true });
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
