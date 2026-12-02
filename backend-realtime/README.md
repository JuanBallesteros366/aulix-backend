# Backend Tiempo Real (`backend-realtime`)

Servidor independiente en **Node.js + TypeScript + Socket.IO** encargado de:
- Sincronización de presencia en salas de estudio (`room:join`, `room:leave`, `room:users`).
- Enrutamiento de mensajes de chat en tiempo real (`chat:message`).
- Señalización WebRTC (`webrtc:signal`, `media:toggle`) para audio, video y compartición de pantalla con `simple-peer` y ExpressTURN.

---

## Autenticación (TS-02)

Solo se conectan usuarios con sesión. El cliente envía el token al abrir el socket:

```ts
const socket = io(REALTIME_URL, { auth: { token } });
```

Se acepta el token de sesión `sr1.` de la API o un ID token de Firebase. Sin token o con uno inválido/expirado, `connect_error` devuelve "No autorizado". Unirse a una sala exige un ID con formato `AUL-XXXX` y solo quien se unió puede escribir en ella.

---

## Configuración y Ejecución Local

1. Copiar variables de entorno:
   ```bash
   cp .env.example .env
   ```
2. Instalar dependencias y levantar en modo desarrollo:
   ```bash
   npm install
   npm run dev
   ```
3. Verificar estado del servicio en:
   - `http://localhost:4001/health`

---

## Ejecución con Docker

```bash
docker build -t aulix-backend-realtime .
docker run -p 4001:4001 --env-file .env aulix-backend-realtime
```

---

## Despliegue en Render

1. Crear un **Web Service** en Render.
2. Configurar **Root Directory**: `backend-realtime` y **Environment**: `Docker`.
3. Definir `ALLOWED_ORIGIN=https://tu-app.vercel.app`, el mismo `SESSION_SECRET` de la API y las credenciales de Firebase (`FIREBASE_SERVICE_ACCOUNT_JSON`).
