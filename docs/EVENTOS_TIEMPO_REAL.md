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
| `call:join` | `{ roomId, audio, video }` | `{ ok, socketId, peers }` o `{ ok: false, code, error }` | Entra a la videollamada de la sala (hay que estar dentro de la sala). `audio` y `video` dicen si el micrófono y la cámara empiezan encendidos; quien no tiene permisos entra con los dos en `false`. `peers` es la lista de los que ya están, cada uno con `{ socketId, uid, displayName, audio, video }`, así quien llega tarde ve su estado desde el primer momento. Quien entra es quien envía las ofertas. Códigos de error: `NOT_IN_ROOM`, `CALL_FULL` (máximo 6 personas). |
| `call:leave` | `{ roomId }` | `{ ok }` | Sale de la videollamada sin salir de la sala. Salir de la sala o desconectarse también saca de la llamada. |
| `call:media-state` | `{ roomId, audio, video }` | `{ ok }` o `{ ok: false, code, error }` | Avisa que cambió el micrófono o la cámara (`true` = encendido). Códigos de error: `INVALID`, `NOT_IN_CALL`. |
| `webrtc:signal` | `{ roomId, targetSocketId, signal }` | `{ ok }` o `{ ok: false, code }` | Reenvía a otra persona de la llamada una oferta, una respuesta o un candidato ICE. `signal.type` es `offer`, `answer` o `candidate`. Solo funciona entre dos personas que están en la misma llamada. Códigos de error: `INVALID` (tipo no válido o más de 16 KB), `NOT_IN_CALL`, `RATE_LIMIT` (más de 400 señales en 10 segundos). El servidor no guarda ni lee el audio ni el video: solo reenvía estos mensajes. |

## Eventos que envía el servidor

| Evento | Datos que envía | Quién lo recibe | Cuándo |
|---|---|---|---|
| `chat:message` | `{ id, roomId, content, senderUid, senderName, createdAt, ts }` | Todos los de la sala | Después de guardar un mensaje. |
| `room:participants` | `{ roomId, participants: [{ uid, displayName, picture?, avatar? }] }` | Todos los de la sala | Cuando alguien entra o sale. La lista no repite personas. |
| `room:user-joined` | `{ uid, displayName, joinedAt }` | Los demás de la sala | Cuando alguien entra. |
| `room:user-left` | `{ uid, displayName, leftAt }` | Los demás de la sala | Cuando alguien sale o se desconecta. |
| `room:updated` | `{ roomId, name }` | Todos los de la sala | Cuando se cambia el nombre de la sala. |
| `room:deleted` | `{ roomId, message }` | Los demás de la sala | Cuando se elimina la sala. Los conectados salen de ella. |
| `call:peer-joined` | `{ socketId, uid, displayName, audio, video }` | Los demás de la sala | Cuando alguien entra a la videollamada. Quien ya estaba espera la oferta del nuevo. |
| `call:peer-left` | `{ socketId, uid, displayName }` | Los demás de la sala | Cuando alguien sale de la videollamada, sale de la sala o se desconecta. Cada uno debe cerrar su conexión con esa persona. |
| `call:media-state` | `{ socketId, uid, audio, video }` | Los demás de la sala | Cuando alguien enciende o apaga su micrófono o cámara. |
| `webrtc:signal` | `{ roomId, senderSocketId, signal }` | Solo la persona a la que va dirigida | Cuando otra persona de la llamada le envía una oferta, una respuesta o un candidato ICE. |

## Videollamada (TS-03)

La conexión de audio y video es directa entre navegadores (WebRTC, una conexión por cada pareja de personas). El servidor solo ayuda a que se encuentren.

1. Cada persona pide a la API sus servidores STUN y TURN (`GET /api/rtc/ice-servers`).
2. Al entrar emite `call:join` y recibe a los que ya están.
3. Envía una oferta (`webrtc:signal`) a cada uno; ellos responden con una respuesta, y ambos intercambian candidatos ICE.
4. Cada cambio de micrófono o cámara se envía con `call:media-state` y todos lo ven al instante.
5. Al salir, `call:peer-left` avisa a los demás para que cierren su conexión.

```
Ana (ya está)        Servidor         Beto (llega)
     |                  |                  |
     |                  |<--- call:join ---|
     |<-- peer-joined --|--- peers [Ana] ->|
     |                  |<-- signal: offer-|
     |<--- signal: offer|                  |
     |---- signal: answer ---------------->|
     |<--- candidatos ICE (ida y vuelta) ->|
     |<========= audio y video P2P ======>|
```

## Dónde se guardan los datos

Los mensajes se guardan en Firestore, en `rooms/{roomId}/messages`. Cada mensaje tiene `content`, `senderUid`, `senderName`, `createdAt` (fecha ISO) y `ts` (marca numérica para ordenar). Al eliminar la sala por la API también se borran sus mensajes.
