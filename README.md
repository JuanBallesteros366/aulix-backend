# Aulix — Backend

Servicios de servidor de **Aulix, Salón de Estudio Colaborativo en Tiempo Real**. El frontend vive en otro repositorio: [aulix-frontend](https://github.com/JuanBallesteros366/aulix-frontend).

**En producción**
- API: https://aulix-backend.onrender.com
- Swagger: https://aulix-backend.onrender.com/api-docs
- Tiempo real (Socket.IO): https://aulix-realtime.onrender.com (estado en `/health`)

## Estructura

```text
aulix-backend/
├── backend-api/          API REST (Node.js, TypeScript, Express, Firestore, Swagger)
│   ├── src/
│   │   ├── config/       Firebase Admin y Swagger
│   │   ├── middlewares/  Verificación de sesión (401 sin sesión)
│   │   ├── routes/       Capa de rutas HTTP
│   │   ├── services/     Lógica de negocio y validaciones
│   │   ├── repositories/ Acceso a datos en Firestore
│   │   └── index.ts      Servidor Express
│   ├── .env.example      Variables de entorno sin valores reales
│   └── Dockerfile
├── backend-realtime/     Servidor de tiempo real (Node.js, TypeScript, Socket.IO) con su Dockerfile
└── docker-compose.yml    Levanta los tres servicios: frontend, API y tiempo real
```

## Cómo ejecutarlo

Necesitas Node.js 20 o superior y un proyecto de Firebase con Firestore y una clave de cuenta de servicio.

**Con npm**
```bash
cd backend-api
cp .env.example .env     # completa los valores
npm install
npm run dev              # http://localhost:4000
```

**Con Docker Compose** (los tres servicios). Clona `aulix-frontend` en la carpeta de al lado de este repo y crea `backend-api/.env` y `backend-realtime/.env` a partir de sus `.env.example`:
```bash
docker compose up --build
```
- Frontend: http://localhost:5173
- API: http://localhost:4000 (Swagger en `/api-docs`)
- Tiempo real: http://localhost:4001/health

## Endpoints

| Método | Ruta | Acceso |
|---|---|---|
| GET | `/api/health` | Público |
| GET | `/api/sprint0/status` | Público. Lee `system_status/sprint0` de Firestore |
| GET | `/api/users/check-username` | Público |
| POST | `/api/users/auth/register`, `/auth/login`, `/auth/google` | Público |
| GET | `/api/users/me` | Privado |
| POST | `/api/users/register`, `/api/users/google-sync` | Privado |
| PUT | `/api/users/username`, `/api/users/avatar` | Privado |
| PUT, DELETE | `/api/users/me` | Privado. Editar perfil y eliminar cuenta |
| POST, GET | `/api/rooms` | Privado. Crear sala y listar mis salas |
| GET | `/api/rooms/:id` | Privado |

Las rutas privadas responden 401 si no hay sesión. El detalle de cada una está en Swagger (`/api-docs`).

## Servidor de tiempo real

`backend-realtime` es un servidor Socket.IO aparte. Solo acepta conexiones con sesión: el cliente envía su token en `auth: { token }` al conectarse (el mismo token que usa con la API: sesión `sr1.` o ID token de Firebase). Sin token o con uno inválido la conexión se rechaza. Usa las mismas variables `SESSION_SECRET` y de Firebase que la API, y `ALLOWED_ORIGIN` para el CORS. Eventos: `room:join`, `chat:message`, `webrtc:signal`. Estado en `/health`.

## Seguridad

Las claves van en variables de entorno y nunca en el repositorio. El archivo `.env` está en el `.gitignore`.
