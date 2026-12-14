import { Router, Response } from 'express';
import {
  AuthenticatedRequest,
  verifyAuthToken,
} from '../middlewares/auth.middleware';

const router = Router();

const DEFAULT_STUN = 'stun:stun.l.google.com:19302';

function splitList(value: string | undefined): string[] {
  return (value || '')
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean);
}

/**
 * GET /api/rtc/ice-servers
 * Ruta privada (TS-03): entrega los servidores STUN y TURN para la videollamada.
 * Las claves viven en variables de entorno del servidor; nunca van en el repositorio ni en el frontend.
 */
router.get('/ice-servers', verifyAuthToken, (_req: AuthenticatedRequest, res: Response) => {
  const stunUrls = splitList(process.env.STUN_URLS);
  const turnUrls = splitList(process.env.TURN_URLS);
  const username = process.env.TURN_USERNAME;
  const credential = process.env.TURN_CREDENTIAL;

  const iceServers: Array<{ urls: string[]; username?: string; credential?: string }> = [
    { urls: stunUrls.length ? stunUrls : [DEFAULT_STUN] },
  ];
  const turn = turnUrls.length > 0 && !!username && !!credential;
  if (turn) iceServers.push({ urls: turnUrls, username, credential });

  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({ ok: true, data: { iceServers, turn } });
});

export default router;
