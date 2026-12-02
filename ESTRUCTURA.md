# 📐 Estructura del Backend

```
api/
├── functions/                    # Netlify Functions (serverless endpoints)
│   ├── churches.js              # GET lista de iglesias
│   ├── content.js               # GET feed global de contenido
│   ├── add-church.js            # POST registrar iglesia
│   ├── add-content.js           # POST agregar testimonio/prédica
│   ├── add-lead.js              # POST capturar lead
│   ├── like-content.js          # POST dar like
│   └── add-comment.js           # POST agregar comentario
├── lib/
│   └── db.js                    # Conexión a PostgreSQL (Neon)
├── schema.sql                   # Schema de base de datos
├── package.json                 # Dependencias (pg)
├── .env.example                 # Variables de entorno (template)
├── README.md                    # Documentación de API
└── ESTRUCTURA.md                # Este archivo
```

## 🔄 Flujo de Datos

```
Usuario (Frontend)
    ↓
Request HTTP a Netlify Function
    ↓
Function (Node.js/JavaScript)
    ↓
Pool de conexión PostgreSQL (Neon)
    ↓
Base de datos
    ↓
Response JSON
    ↓
Frontend
```

## 📦 Dependencias

- **pg** - Cliente PostgreSQL para Node.js

## 🔗 Conexión Base de Datos

Desde cada función:

```javascript
const { query } = require('../lib/db');

// Usar:
const result = await query('SELECT * FROM churches', []);
```

## 📋 Tablas Disponibles

1. **churches** - Iglesias registradas
2. **content** - Testimonios, prédicas, canciones
3. **comments** - Comentarios (modalizados)
4. **leads** - Personas interesadas
5. **analytics** - Eventos (views, likes, shares)
6. **config** - Configuración global

## ⚡ Performance

- Índices en columnas frecuentes (city, type, status, created_at)
- Connection pooling en db.js
- Queries optimizadas
- CORS habilitado para frontend

## 🔒 Seguridad

- Variables sensibles en environment (no en código)
- Autorización por ADMIN_KEY en endpoints críticos
- Validación de emails
- SQL injection prevention (prepared statements)
- CORS restringido (en producción)

## 🚀 Escalabilidad

- Funciones serverless = pago por ejecución
- Base de datos en Neon = escalable automáticamente
- Sin servidor que mantener
- Totalmente gratis hasta ciertos límites
