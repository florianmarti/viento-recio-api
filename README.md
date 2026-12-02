# Backend - Red de Iglesias Cristianas

API serverless para la red global de testimonios y contenido cristiano.

## ⚙️ SETUP (5 minutos)

### 1. Configurar Base de Datos (Neon)

Ya tienes Neon creado. Ahora:

1. Ve a https://console.neon.tech
2. Copia tu `DATABASE_URL` (Connection string)
3. Crea un archivo `.env` en esta carpeta `/api`:
   ```
   DATABASE_URL=postgresql://...
   ADMIN_KEY=tu-clave-secreta-123
   ```

4. Ejecuta el SQL en Neon Console:
   ```bash
   # Copia todo el contenido de api/schema.sql
   # Pégalo en Neon Console SQL Editor
   # Click "Execute"
   ```

### 2. Instalar Dependencias (Netlify Functions)

Ya está listo en Netlify. Los endpoints se despliegan automáticamente.

```bash
cd api
npm install pg
```

### 3. Actualizar `netlify.toml`

```toml
[build]
  command = "npm run build"
  publish = "dist"
  NODE_VERSION = "22"
  functions = "api/functions"

[[redirects]]
  from = "/*"
  to = "/index.html"
  status = 200
```

## 🔌 ENDPOINTS API

### LECTURA (GET) - Públicos

#### Listar Iglesias
```bash
GET /.netlify/functions/churches?city=bogota&limit=20&offset=0
```

Respuesta:
```json
{
  "success": true,
  "total": 5,
  "data": [
    {
      "id": 1,
      "name": "Viento Recio",
      "slug": "viento-recio",
      "city": "Bogota",
      "pastor_name": "Juan",
      "latitude": 4.7110,
      "longitude": -74.0721
    }
  ]
}
```

#### Feed Global de Contenido
```bash
GET /.netlify/functions/content?type=testimony&limit=20&offset=0
```

Parámetros:
- `type`: 'testimony', 'sermon', 'prayer', 'song', 'baptism', 'event'
- `church_id`: Filtrar por iglesia específica
- `limit`: 1-100 (default 20)
- `offset`: Para paginación

Respuesta:
```json
{
  "success": true,
  "total": 20,
  "data": [
    {
      "id": 1,
      "church_id": 1,
      "type": "testimony",
      "title": "De adicto a discípulo",
      "author_name": "Carlos",
      "author_story": "Estuve 10 años en las drogas...",
      "youtube_url": "https://youtube.com/watch?v=...",
      "likes": 245,
      "shares": 89,
      "created_at": "2026-12-02T10:30:00Z"
    }
  ]
}
```

### ESCRITURA (POST) - Requieren Autorización

Todos los POST requieren:
```
Authorization: Bearer tu-admin-key
```

#### Registrar Nueva Iglesia
```bash
POST /.netlify/functions/add-church
Authorization: Bearer admin-key-aqui

Body:
{
  "name": "Iglesia Nueva Vida",
  "city": "Medellín",
  "country": "Colombia",
  "pastor_name": "Pedro García",
  "pastor_email": "pedro@iglesia.com",
  "phone": "+57 300 1234567",
  "latitude": 6.2518,
  "longitude": -75.5636,
  "youtube_channel": "https://youtube.com/@iglesianuevavida"
}
```

Respuesta:
```json
{
  "success": true,
  "message": "Iglesia registrada",
  "data": {
    "id": 2,
    "name": "Iglesia Nueva Vida",
    "slug": "iglesia-nueva-vida",
    "created_at": "2026-12-02T10:35:00Z"
  }
}
```

#### Agregar Contenido (Testimonio, Prédica, etc)
```bash
POST /.netlify/functions/add-content
Authorization: Bearer admin-key-aqui

Body:
{
  "church_id": 1,
  "type": "testimony",
  "title": "De la cárcel al Reino",
  "description": "Mi historia de transformación...",
  "youtube_id": "dQw4w9WgXcQ",
  "youtube_url": "https://youtube.com/watch?v=dQw4w9WgXcQ",
  "thumbnail_url": "https://i.ytimg.com/...",
  "duration_seconds": 240,
  "author_name": "Miguel",
  "author_story": "Estuve 5 años en prisión por tráfico..."
}
```

#### Capturar Lead (Persona Interesada)
```bash
POST /.netlify/functions/add-lead

Body:
{
  "email": "nuevo@ejemplo.com",
  "full_name": "Laura Rodríguez",
  "phone": "+57 310 5678901",
  "interest_type": "salvation",
  "message": "Quiero conocer a Jesús",
  "nearest_church_id": 1
}
```

NO requiere autorización (es público para capturar leads).

#### Dar Like a Contenido
```bash
POST /.netlify/functions/like-content

Body:
{
  "content_id": 1
}
```

#### Agregar Comentario
```bash
POST /.netlify/functions/add-comment

Body:
{
  "content_id": 1,
  "author_name": "Ana",
  "author_email": "ana@ejemplo.com",
  "text": "Esta historia me inspiró mucho"
}
```

## 🔐 Seguridad

- Todos los POST de administrador requieren `ADMIN_KEY`
- Cambiar `ADMIN_KEY` en producción
- En Netlify: Ir a Settings → Build & Deploy → Environment
- Agregar variables:
  - `DATABASE_URL`
  - `ADMIN_KEY` (valor único y seguro)

## 📊 Estructura Base de Datos

```
churches (iglesias)
├── id (PK)
├── name
├── slug
├── city
├── country
├── pastor_name
├── phone
├── latitude / longitude
└── created_at

content (testimonios, prédicas, etc)
├── id (PK)
├── church_id (FK)
├── type (testimony, sermon, etc)
├── title
├── description
├── youtube_id / youtube_url
├── author_name
├── likes
├── shares
├── created_at

leads (personas interesadas)
├── id (PK)
├── email
├── full_name
├── interest_type
├── status (new, contacted, disciple)
└── created_at

comments (comentarios modalizados)
├── id (PK)
├── content_id (FK)
├── author_name
├── text
├── status (pending, approved, rejected)
└── created_at
```

## 🚀 Deploy a Netlify

1. Commit cambios:
   ```bash
   git add .
   git commit -m "feat: backend serverless API"
   git push origin main
   ```

2. Netlify despliega automáticamente
3. Endpoints en: `https://tu-site.netlify.app/.netlify/functions/[endpoint]`

## 📝 Notas

- Funciones serverless = pago por ejecución (plan gratuito generoso)
- Neon = 3 GB almacenamiento gratis
- Totalmente gratis mientras no excedas límites
- Escalable cuando el movimiento crece

## 🤝 Próximo Paso

Crear interfaz en React para consumir estos endpoints.
