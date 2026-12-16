export const swaggerSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Salón de Estudio Colaborativo - Backend API',
    version: '1.1.0',
    description:
      'API RESTful principal del Salón de Estudio Colaborativo en Tiempo Real (Aulix). Gestiona la lectura y escritura en Cloud Firestore y la verificación de sesión con Firebase Authentication en 3 capas.\n\nServidor de tiempo real (Socket.IO, servicio aparte): solo acepta conexiones con sesión. El cliente envía el mismo token de esta API en `auth: { token }`; sin token o con uno inválido la conexión se rechaza. Eventos: `room:join` (ID `AUL-XXXX`), `chat:message` y `webrtc:signal`. Estado público en `/health` del servicio realtime.',
  },
  servers: [
    {
      url: '/',
      description: 'Servidor actual (Local / Render)',
    },
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description:
          'Firebase ID Token obtenido tras iniciar sesión en el cliente (Authorization: Bearer <token>).',
      },
    },
    schemas: {
      UserProfile: {
        type: 'object',
        properties: {
          uid: { type: 'string', example: 'f8a92b10c3d4e5' },
          firstName: { type: 'string', example: 'Camila' },
          lastName: { type: 'string', example: 'Rojas' },
          username: {
            type: 'string',
            nullable: true,
            example: 'camila.rojas',
          },
          usernameLower: {
            type: 'string',
            nullable: true,
            example: 'camila.rojas',
          },
          email: { type: 'string', example: 'ejemplo@correo.com' },
          avatar: { type: 'string', example: 'CR' },
          provider: {
            type: 'string',
            enum: ['password', 'google'],
            example: 'password',
          },
          requiresUsername: { type: 'boolean', example: false },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      ErrorResponse: {
        type: 'object',
        properties: {
          ok: { type: 'boolean', example: false },
          field: { type: 'string', example: 'username' },
          error: {
            type: 'string',
            example: 'Este nombre de usuario ya está ocupado. Elige otro diferente.',
          },
        },
      },
      ServerErrorResponse: {
        type: 'object',
        properties: {
          ok: { type: 'boolean', example: false },
          error: {
            type: 'string',
            example:
              'Ocurrió un inconveniente en el servidor al procesar tu solicitud. Inténtalo de nuevo en unos segundos.',
          },
        },
      },
      Room: {
        type: 'object',
        properties: {
          id: { type: 'string', example: 'AUL-7X4Q' },
          name: { type: 'string', example: 'Repaso de cálculo' },
          ownerUid: { type: 'string', example: 'f8a92b10c3d4e5' },
          ownerName: { type: 'string', example: 'Camila Rojas' },
          createdAt: { type: 'string', format: 'date-time' },
          role: { type: 'string', enum: ['host', 'member'], example: 'host' },
        },
      },
      UnauthorizedResponse: {
        type: 'object',
        properties: {
          ok: { type: 'boolean', example: false },
          error: {
            type: 'string',
            example:
              'No autorizado. Debes iniciar sesión para acceder a este recurso.',
          },
        },
      },
    },
  },
  tags: [
    {
      name: 'Salas',
      description:
        'Creación, consulta (US-06), edición y eliminación (US-07) de salas de estudio. Todas las rutas exigen sesión iniciada.',
    },
    {
      name: 'Videollamada',
      description:
        'Configuración de la videollamada (TS-03). La señalización WebRTC viaja por Socket.IO y está en docs/EVENTOS_TIEMPO_REAL.md.',
    },
    {
      name: 'Estado del Sistema y Firestore',
      description:
        'Endpoints de verificación de salud y lectura end-to-end desde Cloud Firestore',
    },
    {
      name: 'Identidad y Autenticación',
      description:
        'Gestión de perfiles en Firestore, verificación de Firebase ID Token y validación de unicidad de nombre de usuario en el servidor',
    },
  ],
  paths: {
    '/api/rtc/ice-servers': {
      get: {
        tags: ['Videollamada'],
        summary: 'Entrega los servidores STUN y TURN de la videollamada (TS-03)',
        description:
          'Devuelve la lista de servidores ICE que el navegador usa para conectar a los participantes. Los datos salen de variables de entorno del servidor. Exige sesión iniciada. Si no hay TURN configurado, solo devuelve STUN y `turn` es false.',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'Servidores disponibles',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    data: {
                      type: 'object',
                      properties: {
                        turn: { type: 'boolean', example: true },
                        iceServers: {
                          type: 'array',
                          items: {
                            type: 'object',
                            properties: {
                              urls: {
                                type: 'array',
                                items: { type: 'string' },
                                example: ['stun:stun.l.google.com:19302'],
                              },
                              username: { type: 'string' },
                              credential: { type: 'string' },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          '401': {
            description: 'No autorizado',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UnauthorizedResponse' },
              },
            },
          },
        },
      },
    },
    '/api/rooms': {
      post: {
        tags: ['Salas'],
        summary: 'Crea una sala de estudio y devuelve su ID único (US-06)',
        description:
          'Crea una sala con el nombre indicado (entre 3 y 40 caracteres). El usuario autenticado queda como anfitrión y el ID tiene el formato AUL-XXXX.',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name'],
                properties: {
                  name: { type: 'string', example: 'Repaso de cálculo' },
                },
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Sala creada',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    message: { type: 'string', example: 'Sala creada.' },
                    data: { $ref: '#/components/schemas/Room' },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Nombre de sala inválido',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: false },
                    field: { type: 'string', example: 'name' },
                    error: {
                      type: 'string',
                      example: 'Escribe un nombre de entre 3 y 40 caracteres.',
                    },
                  },
                },
              },
            },
          },
          '401': {
            description: 'Sin sesión válida',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UnauthorizedResponse' },
              },
            },
          },
          '500': {
            description: 'Error del servidor',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ServerErrorResponse' },
              },
            },
          },
        },
      },
      get: {
        tags: ['Salas'],
        summary: 'Lista las salas del usuario autenticado (US-06)',
        description:
          'Devuelve solamente las salas creadas por el usuario con sesión iniciada, de la más reciente a la más antigua.',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'Lista de salas (puede estar vacía)',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    data: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/Room' },
                    },
                  },
                },
              },
            },
          },
          '401': {
            description: 'Sin sesión válida',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UnauthorizedResponse' },
              },
            },
          },
          '500': {
            description: 'Error del servidor',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ServerErrorResponse' },
              },
            },
          },
        },
      },
    },
    '/api/rooms/{id}': {
      get: {
        tags: ['Salas'],
        summary: 'Consulta una sala por su ID (US-06)',
        description:
          'Devuelve la sala y el rol del usuario en ella: host si es el anfitrión, member en otro caso.',
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string', example: 'AUL-7X4Q' },
          },
        ],
        responses: {
          '200': {
            description: 'Sala encontrada',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    data: { $ref: '#/components/schemas/Room' },
                  },
                },
              },
            },
          },
          '401': {
            description: 'Sin sesión válida',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UnauthorizedResponse' },
              },
            },
          },
          '404': {
            description: 'La sala no existe',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: false },
                    error: { type: 'string', example: 'No encontramos esa sala.' },
                  },
                },
              },
            },
          },
          '500': {
            description: 'Error del servidor',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ServerErrorResponse' },
              },
            },
          },
        },
      },
      put: {
        tags: ['Salas'],
        summary: 'Edita el nombre de una sala (US-07)',
        description:
          'Solo el anfitrión puede cambiar el nombre (3 a 40 caracteres). Si otro usuario lo intenta, la API responde 403 y no cambia nada.',
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string', example: 'AUL-7X4Q' },
          },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name'],
                properties: { name: { type: 'string', example: 'Repaso de cálculo II' } },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Sala actualizada',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    message: { type: 'string', example: 'Sala actualizada.' },
                    data: { $ref: '#/components/schemas/Room' },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Nombre de sala inválido',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: false },
                    field: { type: 'string', example: 'name' },
                    error: { type: 'string', example: 'Escribe un nombre de entre 3 y 40 caracteres.' },
                  },
                },
              },
            },
          },
          '401': {
            description: 'Sin sesión válida',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UnauthorizedResponse' },
              },
            },
          },
          '403': {
            description: 'No eres el anfitrión de la sala',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: false },
                    error: { type: 'string', example: 'Solo el anfitrión puede hacer esto.' },
                  },
                },
              },
            },
          },
          '404': {
            description: 'La sala no existe',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: false },
                    error: { type: 'string', example: 'No encontramos esa sala.' },
                  },
                },
              },
            },
          },
          '500': {
            description: 'Error del servidor',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ServerErrorResponse' },
              },
            },
          },
        },
      },
      delete: {
        tags: ['Salas'],
        summary: 'Elimina una sala y sus mensajes (US-07)',
        description:
          'Solo el anfitrión puede eliminarla. Si otro usuario lo intenta, la API responde 403 y no borra nada. Los participantes conectados reciben el aviso por el servidor de tiempo real.',
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string', example: 'AUL-7X4Q' },
          },
        ],
        responses: {
          '200': {
            description: 'Sala eliminada',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    message: { type: 'string', example: 'Sala eliminada.' },
                  },
                },
              },
            },
          },
          '401': {
            description: 'Sin sesión válida',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UnauthorizedResponse' },
              },
            },
          },
          '403': {
            description: 'No eres el anfitrión de la sala',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: false },
                    error: { type: 'string', example: 'Solo el anfitrión puede hacer esto.' },
                  },
                },
              },
            },
          },
          '404': {
            description: 'La sala no existe',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: false },
                    error: { type: 'string', example: 'No encontramos esa sala.' },
                  },
                },
              },
            },
          },
          '500': {
            description: 'Error del servidor',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ServerErrorResponse' },
              },
            },
          },
        },
      },
    },
    '/api/health': {
      get: {
        tags: ['Estado del Sistema y Firestore'],
        summary: 'Verifica que el servicio backend-api está activo',
        responses: {
          '200': {
            description: 'Servicio operativo',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    service: {
                      type: 'string',
                      example: 'aulix-backend-api',
                    },
                    timestamp: {
                      type: 'string',
                      format: 'date-time',
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/api/sprint0/status': {
      get: {
        tags: ['Estado del Sistema y Firestore'],
        summary:
          'Lee el documento de estado end-to-end desde Cloud Firestore',
        description:
          'Consulta la colección `system_status` en Cloud Firestore. Si el documento aún no existe, lo inicializa automáticamente para facilitar la validación end-to-end.',
        responses: {
          '200': {
            description: 'Dato leído exitosamente desde Firestore',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    source: {
                      type: 'string',
                      example: 'Cloud Firestore',
                    },
                    data: {
                      type: 'object',
                      properties: {
                        id: { type: 'string', example: 'sprint0' },
                        appName: {
                          type: 'string',
                          example: 'Salón de Estudio Colaborativo en Tiempo Real',
                        },
                        sprint: {
                          type: 'string',
                          example:
                            'Estado activo',
                        },
                        message: {
                          type: 'string',
                          example:
                            'Conexión End-to-End verificada: Frontend (React) -> Backend API (Express) -> Cloud Firestore.',
                        },
                        accessibilityTarget: {
                          type: 'string',
                          example:
                            'WCAG 2.2 Nivel AA (Teclado + Lector de Pantalla)',
                        },
                        activeRoomsCount: { type: 'number', example: 3 },
                        updatedAt: {
                          type: 'string',
                          format: 'date-time',
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          '500': {
            description:
              'Error de conexión o credenciales de Firestore no configuradas',
          },
        },
      },
    },
    '/api/users/check-username': {
      get: {
        tags: ['Identidad y Autenticación'],
        summary:
          'Verifica en el servidor si un nombre de usuario tiene formato válido y está disponible en Firestore',
        parameters: [
          {
            name: 'username',
            in: 'query',
            required: true,
            schema: { type: 'string', example: 'camila.rojas' },
            description: 'Nombre de usuario a validar (3 a 20 caracteres)',
          },
          {
            name: 'excludeUid',
            in: 'query',
            required: false,
            schema: { type: 'string' },
            description: 'UID opcional del usuario actual',
          },
        ],
        responses: {
          '200': {
            description: 'Resultado de disponibilidad del username',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    available: { type: 'boolean', example: true },
                    username: { type: 'string', example: 'camila.rojas' },
                    message: {
                      type: 'string',
                      example: 'El nombre de usuario está disponible.',
                    },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Formato de nombre de usuario inválido',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
        },
      },
    },
    '/api/users/me': {
      put: {
        tags: ['Perfil'],
        summary: 'Edita el perfil del usuario autenticado (US-04)',
        description:
          'Actualiza nombres, apellidos, nombre de usuario, avatar y correo. El servidor valida que el nombre de usuario y el correo no estén repetidos. El correo solo se puede cambiar en cuentas creadas con correo y contraseña.',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['firstName', 'lastName', 'username'],
                properties: {
                  firstName: { type: 'string', example: 'Camila' },
                  lastName: { type: 'string', example: 'Rojas' },
                  username: { type: 'string', example: 'camila.rojas' },
                  email: { type: 'string', example: 'camila@correo.com' },
                  avatar: { type: 'string', example: 'avatar-2' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Cambios guardados',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    message: { type: 'string', example: 'Cambios guardados.' },
                    data: { $ref: '#/components/schemas/UserProfile' },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Datos inválidos, nombre de usuario ocupado o correo ya registrado',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          '401': {
            description: 'Sin sesión válida',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UnauthorizedResponse' },
              },
            },
          },
        },
      },
      delete: {
        tags: ['Perfil'],
        summary: 'Elimina la cuenta del usuario autenticado (US-05)',
        description:
          'Borra de forma permanente el perfil, libera el nombre de usuario, elimina las salas creadas por el usuario y borra la cuenta de Firebase Authentication.',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'Cuenta eliminada',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    message: {
                      type: 'string',
                      example: 'Tu cuenta fue eliminada.',
                    },
                  },
                },
              },
            },
          },
          '401': {
            description: 'Sin sesión válida',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UnauthorizedResponse' },
              },
            },
          },
          '500': {
            description: 'No se pudo eliminar la cuenta',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ServerErrorResponse' },
              },
            },
          },
        },
      },
      get: {
        tags: ['Identidad y Autenticación'],
        summary: 'Obtiene el perfil del usuario autenticado desde Firestore',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'Perfil del usuario autenticado',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    requiresUsername: { type: 'boolean', example: false },
                    data: { $ref: '#/components/schemas/UserProfile' },
                  },
                },
              },
            },
          },
          '401': {
            description: 'No autorizado (sin token o token inválido)',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UnauthorizedResponse' },
              },
            },
          },
          '404': {
            description: 'El usuario autenticado aún no tiene perfil registrado en Firestore',
          },
        },
      },
    },
    '/api/users/register': {
      post: {
        tags: ['Identidad y Autenticación'],
        summary:
          'Registra el perfil manual en Firestore garantizando unicidad de username por transacción',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['firstName', 'lastName', 'username', 'email'],
                properties: {
                  firstName: { type: 'string', example: 'Camila' },
                  lastName: { type: 'string', example: 'Rojas' },
                  username: { type: 'string', example: 'camila.rojas' },
                  email: {
                    type: 'string',
                    example: 'ejemplo@correo.com',
                  },
                  avatar: { type: 'string', example: 'CR' },
                },
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Perfil creado exitosamente en Firestore',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    message: {
                      type: 'string',
                      example: 'Cuenta creada exitosamente.',
                    },
                    data: { $ref: '#/components/schemas/UserProfile' },
                  },
                },
              },
            },
          },
          '400': {
            description:
              'Datos inválidos o nombre de usuario ya ocupado en el servidor',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          '401': {
            description: 'No autorizado',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UnauthorizedResponse' },
              },
            },
          },
        },
      },
    },
    '/api/users/google-sync': {
      post: {
        tags: ['Identidad y Autenticación'],
        summary:
          'Sincroniza el perfil de un usuario autenticado con Google e indica si debe elegir username obligatorio',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: false,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  firstName: { type: 'string', example: 'Camila' },
                  lastName: { type: 'string', example: 'Rojas' },
                  email: {
                    type: 'string',
                    example: 'ejemplo@correo.com',
                  },
                  avatar: { type: 'string', example: 'CR' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Perfil sincronizado con Google',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    requiresUsername: { type: 'boolean', example: true },
                    data: { $ref: '#/components/schemas/UserProfile' },
                  },
                },
              },
            },
          },
          '401': {
            description: 'No autorizado',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UnauthorizedResponse' },
              },
            },
          },
        },
      },
    },
    '/api/users/avatar': {
      put: {
        tags: ['Identidad y Autenticación'],
        summary: 'Personaliza el avatar del usuario autenticado',
        description:
          'Permite cambiar el avatar entre las iniciales del usuario (por defecto) y los avatares predefinidos.',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['avatar'],
                properties: {
                  avatar: { type: 'string', example: '🚀' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Avatar actualizado',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    message: { type: 'string', example: 'Avatar actualizado correctamente.' },
                    data: { $ref: '#/components/schemas/UserProfile' },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Avatar no válido',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          '401': {
            description: 'Sin sesión válida',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
        },
      },
    },
    '/api/users/username': {
      put: {
        tags: ['Identidad y Autenticación'],
        summary:
          'Asigna o actualiza el nombre de usuario único obligatorio',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['username'],
                properties: {
                  username: { type: 'string', example: 'camila.rojas' },
                  avatar: { type: 'string', example: 'CR' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Username único asignado en Firestore',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    message: {
                      type: 'string',
                      example: 'Nombre de usuario guardado correctamente.',
                    },
                    data: { $ref: '#/components/schemas/UserProfile' },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Username ocupado o con formato inválido',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
          '401': {
            description: 'No autorizado',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UnauthorizedResponse' },
              },
            },
          },
        },
      },
    },
  },
};
