# Kanban App

Aplicacion de gestion de proyectos estilo Trello/Asana para pequenas empresas.

## Caracteristicas

- Autenticacion JWT con bcrypt
- Proyectos con columnas y tarjetas (drag & drop)
- Asignacion de tareas a miembros
- Comentarios en tarjetas
- Sistema de notificaciones (email + push)
- Dashboard con estadisticas
- Diseno responsive (mobile-first)
- PWA instalable en movil
- Interfaz en espanol

## Instalacion Local

```bash
cd /home/ubuntu/kanban-app
/home/ubuntu/.hermes/hermes-agent/venv/bin/pip install -r requirements.txt
```

## Ejecucion

```bash
cd /home/ubuntu/kanban-app
/home/ubuntu/.hermes/hermes-agent/venv/bin/python app.py
```

La aplicacion estara disponible en `http://localhost:8000`

## Datos de Demo

- **Email:** carlos@demo.com / **Password:** demo1234
- **Email:** maria@demo.com / **Password:** demo1234

## Variables de Entorno

| Variable | Descripcion | Default |
|----------|-------------|---------|
| `PORT` | Puerto del servidor | 8000 |
| `SECRET_KEY` | Clave secreta JWT | (desarrollo) |
| `SMTP_HOST` | Servidor SMTP | - |
| `SMTP_PORT` | Puerto SMTP | 587 |
| `SMTP_USER` | Usuario SMTP | - |
| `SMTP_PASS` | Contrasena SMTP | - |
| `FROM_EMAIL` | Email remitente | noreply@kanban.app |

## Despliegue en Render

1. Conecta tu repositorio a Render
2. Configura el comando de inicio: `python app.py`
3. Las variables de entorno se configuran en el dashboard

## Estructura del Proyecto

```
kanban-app/
├── app.py              # Backend FastAPI
├── requirements.txt    # Dependencias Python
├── kanban.db           # Base de datos SQLite (auto-creada)
├── static/
│   ├── index.html      # SPA entry point
│   ├── app.js          # Logica frontend
│   ├── styles.css      # Estilos responsive
│   ├── manifest.json   # PWA manifest
│   └── sw.js           # Service Worker
└── README.md
```

## API Endpoints

### Autenticacion
- `POST /api/auth/register` - Registro
- `POST /api/auth/login` - Inicio de sesion
- `GET /api/auth/me` - Usuario actual

### Proyectos
- `GET /api/projects` - Listar proyectos
- `POST /api/projects` - Crear proyecto
- `GET /api/projects/{id}` - Detalle del proyecto
- `PUT /api/projects/{id}` - Actualizar proyecto
- `DELETE /api/projects/{id}` - Eliminar proyecto
- `POST /api/projects/{id}/members` - Anadir miembro

### Columnas
- `POST /api/projects/{id}/columns` - Crear columna
- `PUT /api/columns/{id}` - Actualizar columna
- `DELETE /api/columns/{id}` - Eliminar columna

### Tarjetas
- `POST /api/projects/{id}/cards` - Crear tarjeta
- `PUT /api/cards/{id}` - Actualizar tarjeta
- `POST /api/cards/{id}/move` - Mover tarjeta
- `DELETE /api/cards/{id}` - Eliminar tarjeta

### Comentarios
- `GET /api/cards/{id}/comments` - Listar comentarios
- `POST /api/cards/{id}/comments` - Anadir comentario

### Actividad y Notificaciones
- `GET /api/projects/{id}/activity` - Actividad del proyecto
- `GET /api/notifications` - Notificaciones del usuario
- `PUT /api/notifications/{id}/read` - Marcar como leida
- `PUT /api/notifications/read-all` - Marcar todas como leidas
- `GET /api/notifications/unread-count` - Contador no leidas
- `POST /api/notifications/email` - Enviar email
- `POST /api/notifications/push/subscribe` - Suscribir push
- `POST /api/notifications/push/unsubscribe` - Desuscribir push

### Dashboard
- `GET /api/dashboard/stats` - Estadisticas del usuario
