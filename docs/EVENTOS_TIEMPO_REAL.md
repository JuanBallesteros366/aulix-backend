# Eventos de tiempo real de Aulix (Socket.IO)

Servidor: `backend-realtime` (https://aulix-realtime.onrender.com). Todos los eventos pasan por la sala y solo los reciben quienes están dentro de ella.

## Conexión

El cliente se conecta con su token de sesión. Sin token válido, el servidor rechaza la conexión con «No autorizado. Debes iniciar sesión.».

```js
const socket = io(URL, { auth: { token } });
```

Si la conexión se cae, Socket.IO reconecta solo. Al volver a conectarse (`connect`), el cliente debe emitir otra vez `room:join` con el ID de su sala y pedir el historial.

## Eventos que envía el cliente

| Evento | Datos que envía | Respuesta (callback) | Qué hace |
|---|---|---|---|
| `room:join` | `{ roomId }` | `{ ok, roomId, room, role, participants }` o `{ ok: false, code, error }` | Entra a la sala. Recorta espacios, pasa a mayúsculas y valida el formato `AUL-XXXX`. Comprueba en Firestore que la sala existe. Códigos de error: `EMPTY`, `INVALID_ID`, `NOT_FOUND`, `UNAVAILABLE`. |
| `room:leave` | `{ roomId }` | `{ ok }` | Sale de la sala y avisa a los demás. |
| `chat:message` | `{ roomId, content }` | `{ ok, message }` o `{ ok: false, code, error }` | Guarda el mensaje en Firestore y lo envía a toda la sala. Códigos de error: `NOT_IN_ROOM`, `EMPTY`, `TOO_LONG` (más de 1000 caracteres), `RATE_LIMIT` (más de 10 mensajes en 5 segundos), `ERROR`. |
| `chat:history` | `{ roomId, before? }` | `{ ok, messages, hasMore }` | Entrega hasta 50 mensajes en orden cronológico. Sin `before`, los últimos; con `before` (el `ts` del mensaje más antiguo que ya se ve), los 50 anteriores. |
| `room:updated` | `{ roomId }` | `{ ok }` | El anfitrión avisa que cambió el nombre por la API. El servidor consulta Firestore y solo avisa si la sala existe. |
| `room:deleted` | `{ roomId }` | `{ ok }` | El anfitrión avisa que eliminó la sala por la API. El servidor avisa solo si la sala ya no existe en Firestore. |

## Eventos que envía el servidor

| Evento | Datos que envía | Quién lo recibe | Cuándo |
|---|---|---|---|
| `chat:message` | `{ id, roomId, content, senderUid, senderName, createdAt, ts }` | Todos los de la sala | Después de guardar un mensaje. |
| `room:participants` | `{ roomId, participants: [{ uid, displayName, picture? }] }` | Todos los de la sala | Cuando alguien entra o sale. La lista no repite personas. |
| `room:user-joined` | `{ uid, displayName, joinedAt }` | Los demás de la sala | Cuando alguien entra. |
| `room:user-left` | `{ uid, displayName, leftAt }` | Los demás de la sala | Cuando alguien sale o se desconecta. |
| `room:updated` | `{ roomId, name }` | Todos los de la sala | Cuando se cambia el nombre de la sala. |
| `room:deleted` | `{ roomId, message }` | Los demás de la sala | Cuando se elimina la sala. Los conectados salen de ella. |

## Dónde se guardan los datos

Los mensajes se guardan en Firestore, en `rooms/{roomId}/messages`. Cada mensaje tiene `content`, `senderUid`, `senderName`, `createdAt` (fecha ISO) y `ts` (marca numérica para ordenar). Al eliminar la sala por la API también se borran sus mensajes.
