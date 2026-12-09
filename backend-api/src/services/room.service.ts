import { RoomRepository, RoomRecord } from '../repositories/room.repository';
import { UserRepository } from '../repositories/user.repository';
import { InvalidCredentialsError, ValidationError } from './user.service';

export class RoomNotFoundError extends Error {
  constructor(message = 'No encontramos esa sala.') {
    super(message);
    this.name = 'RoomNotFoundError';
  }
}

export class ForbiddenError extends Error {
  constructor(message = 'Solo el anfitrión puede hacer esto.') {
    super(message);
    this.name = 'ForbiddenError';
  }
}

export interface RoomResponse extends RoomRecord {
  role: 'host' | 'member';
}

const ROOM_ID_REGEX = /^AUL-[A-Z0-9]{4}$/;

export class RoomService {
  private readonly rooms = new RoomRepository();
  private readonly users = new UserRepository();

  private toResponse(room: RoomRecord, uid: string): RoomResponse {
    return { ...room, role: room.ownerUid === uid ? 'host' : 'member' };
  }

  /** Solo atiende a usuarios cuya cuenta sigue existiendo (por ejemplo, no a una sesión de una cuenta eliminada). */
  private async requireUser(uid: string) {
    const profile = await this.users.findByUid(uid);
    if (!profile) {
      throw new InvalidCredentialsError(
        'Tu sesión ya no es válida. Inicia sesión de nuevo.'
      );
    }
    return profile;
  }

  validateName(raw: unknown): string {
    const name = String(raw ?? '')
      .replace(/\s+/g, ' ')
      .trim();
    if (name.length < 3 || name.length > 40) {
      throw new ValidationError(
        'Escribe un nombre de entre 3 y 40 caracteres.',
        'name'
      );
    }
    return name;
  }

  async createRoom(params: {
    uid: string;
    body: Record<string, unknown>;
  }): Promise<RoomResponse> {
    const profile = await this.requireUser(params.uid);
    const name = this.validateName(params.body.name ?? params.body.nombre);
    const ownerName =
      `${profile.firstName} ${profile.lastName}`.trim() ||
      profile.username ||
      'Anfitrión';
    const room = await this.rooms.create({
      name,
      ownerUid: params.uid,
      ownerName,
    });
    return this.toResponse(room, params.uid);
  }

  async listRooms(uid: string): Promise<RoomResponse[]> {
    await this.requireUser(uid);
    const rooms = await this.rooms.listByOwner(uid);
    return rooms.map((room) => this.toResponse(room, uid));
  }

  async getRoom(uid: string, rawId: string): Promise<RoomResponse> {
    await this.requireUser(uid);
    const id = String(rawId || '')
      .trim()
      .toUpperCase();
    if (!ROOM_ID_REGEX.test(id)) throw new RoomNotFoundError();
    const room = await this.rooms.findById(id);
    if (!room) throw new RoomNotFoundError();
    return this.toResponse(room, uid);
  }

  /** Busca la sala y exige que el usuario sea su anfitrión (si no, 403). */
  private async requireHostRoom(uid: string, rawId: string): Promise<RoomRecord> {
    await this.requireUser(uid);
    const id = String(rawId || '')
      .trim()
      .toUpperCase();
    if (!ROOM_ID_REGEX.test(id)) throw new RoomNotFoundError();
    const room = await this.rooms.findById(id);
    if (!room) throw new RoomNotFoundError();
    if (room.ownerUid !== uid) throw new ForbiddenError();
    return room;
  }

  async updateRoom(params: {
    uid: string;
    id: string;
    body: Record<string, unknown>;
  }): Promise<RoomResponse> {
    const room = await this.requireHostRoom(params.uid, params.id);
    const name = this.validateName(params.body.name ?? params.body.nombre);
    const updated = await this.rooms.updateName(room.id, name);
    if (!updated) throw new RoomNotFoundError();
    return this.toResponse(updated, params.uid);
  }

  async deleteRoom(uid: string, id: string): Promise<void> {
    const room = await this.requireHostRoom(uid, id);
    await this.rooms.remove(room.id);
  }
}
