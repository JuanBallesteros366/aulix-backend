import express, { Request, Response } from 'express';
import http from 'http';
import cors from 'cors';
import dotenv from 'dotenv';
import { Server, Socket } from 'socket.io';
import { socketAuth, SocketUser } from './middlewares/socket-auth';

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

const ROOM_ID_REGEX = /^AUL-[A-Z0-9]{4}$/;
const MAX_MESSAGE_LENGTH = 1000;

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

  socket.on('room:join', (payload: { roomId?: string }, ack?: (r: unknown) => void) => {
    const roomId = payload?.roomId;
    if (typeof roomId !== 'string' || !ROOM_ID_REGEX.test(roomId)) {
      if (typeof ack === 'function') {
        ack({ ok: false, error: 'ID de sala no válido.' });
      }
      return;
    }
    socket.join(roomId);
    socket.to(roomId).emit('room:user-joined', {
      socketId: socket.id,
      uid: user.uid,
      displayName,
      joinedAt: new Date().toISOString(),
    });
    if (typeof ack === 'function') ack({ ok: true, roomId });
  });

  socket.on('chat:message', (payload: { roomId?: string; content?: string }) => {
    const roomId = payload?.roomId;
    const content =
      typeof payload?.content === 'string' ? payload.content.trim() : '';
    if (!roomId || !content || content.length > MAX_MESSAGE_LENGTH) return;
    // Solo quien ya está dentro de la sala puede escribir en ella.
    if (!socket.rooms.has(roomId)) return;
    io.to(roomId).emit('chat:message', {
      id: `${Date.now()}-${socket.id}`,
      roomId,
      content,
      senderUid: user.uid,
      senderName: displayName,
      createdAt: new Date().toISOString(),
    });
  });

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

  socket.on('disconnect', () => {
    console.log(`[backend-realtime] Desconectado: ${socket.id}`);
  });
});

httpServer.listen(PORT, () => {
  console.log(`[backend-realtime] Servidor Socket.IO escuchando en el puerto ${PORT}`);
});
