import crypto from 'crypto';
import { initFirebase } from '../config/firebase';

export interface RoomRecord {
  id: string;
  name: string;
  ownerUid: string;
  ownerName: string;
  createdAt: string;
}

const ROOMS_COLLECTION = 'rooms';
// Sin I, O, 0 ni 1 para que el ID sea fácil de leer y dictar.
const ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomId(): string {
  const bytes = crypto.randomBytes(4);
  const chars = Array.from(bytes)
    .map((b) => ID_ALPHABET[b % ID_ALPHABET.length])
    .join('');
  return `AUL-${chars}`;
}

/**
 * Capa de Acceso a Datos (Repository) - US-06:
 * Gestiona las salas de estudio en Cloud Firestore (colección "rooms").
 */
export class RoomRepository {
  private getFirestore() {
    const { db, error } = initFirebase();
    if (!db || error) {
      throw new Error(
        error ||
          'No fue posible conectar con Cloud Firestore. Verifica las credenciales en el servidor.'
      );
    }
    return db;
  }

  async create(input: {
    name: string;
    ownerUid: string;
    ownerName: string;
  }): Promise<RoomRecord> {
    const db = this.getFirestore();

    for (let attempt = 0; attempt < 8; attempt += 1) {
      const id = generateRoomId();
      const record: RoomRecord = {
        id,
        name: input.name,
        ownerUid: input.ownerUid,
        ownerName: input.ownerName,
        createdAt: new Date().toISOString(),
      };
      try {
        // create() falla si el ID ya existe, así el ID siempre es único.
        await db.collection(ROOMS_COLLECTION).doc(id).create(record);
        return record;
      } catch (err: unknown) {
        const code = (err as { code?: number | string })?.code;
        if (code === 6 || code === 'already-exists') continue;
        throw err;
      }
    }
    throw new Error('No fue posible generar un ID de sala único.');
  }

  async listByOwner(ownerUid: string): Promise<RoomRecord[]> {
    const db = this.getFirestore();
    const snap = await db
      .collection(ROOMS_COLLECTION)
      .where('ownerUid', '==', ownerUid)
      .get();
    return snap.docs
      .map((doc) => this.mapDoc(doc.id, doc.data() || {}))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async findById(id: string): Promise<RoomRecord | null> {
    const db = this.getFirestore();
    const snap = await db.collection(ROOMS_COLLECTION).doc(id).get();
    if (!snap.exists) return null;
    return this.mapDoc(snap.id, snap.data() || {});
  }

  async updateName(id: string, name: string): Promise<RoomRecord | null> {
    const db = this.getFirestore();
    const ref = db.collection(ROOMS_COLLECTION).doc(id);
    const snap = await ref.get();
    if (!snap.exists) return null;
    await ref.update({ name, updatedAt: new Date().toISOString() });
    const fresh = await ref.get();
    return this.mapDoc(fresh.id, fresh.data() || {});
  }

  /** Borra la sala y también sus mensajes (subcolección "messages"). */
  async remove(id: string): Promise<void> {
    const db = this.getFirestore();
    const ref = db.collection(ROOMS_COLLECTION).doc(id);
    await db.recursiveDelete(ref);
  }

  private mapDoc(id: string, data: FirebaseFirestore.DocumentData): RoomRecord {
    return {
      id,
      name: typeof data.name === 'string' ? data.name : '',
      ownerUid: typeof data.ownerUid === 'string' ? data.ownerUid : '',
      ownerName: typeof data.ownerName === 'string' ? data.ownerName : '',
      createdAt:
        typeof data.createdAt === 'string'
          ? data.createdAt
          : new Date().toISOString(),
    };
  }
}
