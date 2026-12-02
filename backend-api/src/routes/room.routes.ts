import { Router, Response } from 'express';
import {
  AuthenticatedRequest,
  verifyAuthToken,
} from '../middlewares/auth.middleware';
import {
  InvalidCredentialsError,
  ValidationError,
} from '../services/user.service';
import { RoomNotFoundError, RoomService } from '../services/room.service';

const router = Router();
const roomService = new RoomService();

function handleError(err: unknown, res: Response) {
  if (err instanceof ValidationError) {
    return res.status(400).json({ ok: false, field: err.field, error: err.message });
  }
  if (err instanceof InvalidCredentialsError) {
    return res.status(401).json({ ok: false, error: err.message });
  }
  if (err instanceof RoomNotFoundError) {
    return res.status(404).json({ ok: false, error: err.message });
  }
  return res.status(500).json({
    ok: false,
    error:
      'Ocurrió un inconveniente en el servidor al procesar tu solicitud. Inténtalo de nuevo en unos segundos.',
  });
}

/**
 * POST /api/rooms
 * Ruta privada (US-06): crea una sala y devuelve su ID único. El usuario queda como anfitrión.
 */
router.post('/', verifyAuthToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const room = await roomService.createRoom({
      uid: req.user!.uid,
      body: req.body || {},
    });
    return res.status(201).json({ ok: true, message: 'Sala creada.', data: room });
  } catch (err) {
    return handleError(err, res);
  }
});

/**
 * GET /api/rooms
 * Ruta privada (US-06): lista solo las salas del usuario autenticado.
 */
router.get('/', verifyAuthToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const rooms = await roomService.listRooms(req.user!.uid);
    return res.status(200).json({ ok: true, data: rooms });
  } catch (err) {
    return handleError(err, res);
  }
});

/**
 * GET /api/rooms/:id
 * Ruta privada (US-06): devuelve una sala por su ID, con el rol del usuario (host o member).
 */
router.get('/:id', verifyAuthToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const room = await roomService.getRoom(req.user!.uid, req.params.id);
    return res.status(200).json({ ok: true, data: room });
  } catch (err) {
    return handleError(err, res);
  }
});

export default router;
