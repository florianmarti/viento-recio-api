-- Red de Iglesias Cristianas - Roles Dinámicos (Phase 6D)
-- Permite a pastores crear y gestionar roles personalizados

-- ====== ROLES DINÁMICOS ======
-- Roles que el pastor puede crear para su iglesia
CREATE TABLE IF NOT EXISTS roles (
  id SERIAL PRIMARY KEY,
  church_id INT NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  name VARCHAR(100) NOT NULL,
    -- "Grupo de Alabanza", "Jóvenes", "Líderes", etc.
  slug VARCHAR(100) NOT NULL,
    -- URL-friendly: "alabanza", "jovenes", "lideres"
  description TEXT,
    -- Descripción del rol
  color VARCHAR(7),
    -- Color hex para UI: "#FF6B6B"
  is_system BOOLEAN DEFAULT FALSE,
    -- true para roles predefinidos (pastor, congregante, visitante)
  permissions JSONB DEFAULT '{}',
    -- {
    --   "posts.create": true,
    --   "posts.edit.own": true,
    --   "posts.delete.own": true,
    --   "posts.moderate": false,
    --   "users.invite": false,
    --   "roles.manage": false,
    --   "analytics.view": false
    -- }
  created_by INT NOT NULL REFERENCES users(id) ON DELETE SET NULL,
    -- Quién creó el rol (normalmente el pastor)
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

  UNIQUE(church_id, slug)
);

CREATE INDEX idx_roles_church ON roles(church_id);
CREATE INDEX idx_roles_slug ON roles(church_id, slug);

-- ====== USUARIOS Y ROLES (actualizar tabla users) ======
-- Agregar columna a la tabla users existente
ALTER TABLE users
ADD COLUMN IF NOT EXISTS custom_role_id INT REFERENCES roles(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_users_custom_role ON users(custom_role_id);

-- ====== INVITACIONES POR ROL ======
-- Tabla actualizada para soportar invitaciones a roles dinámicos
ALTER TABLE invitations
ADD COLUMN IF NOT EXISTS invited_role_id INT REFERENCES roles(id) ON DELETE SET NULL;

-- ====== PERMISOS DE ROLES (alternativa a JSON en la tabla roles) ======
-- Mantener permisos en tabla separada para mayor flexibilidad
CREATE TABLE IF NOT EXISTS role_permissions_custom (
  id SERIAL PRIMARY KEY,
  role_id INT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_key VARCHAR(100) NOT NULL,
    -- "posts.create", "posts.edit.own", "posts.moderate", etc.
  granted BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

  UNIQUE(role_id, permission_key)
);

CREATE INDEX idx_role_permissions_role ON role_permissions_custom(role_id);

-- ====== INICIALIZAR ROLES PREDEFINIDOS ======
-- Para cada iglesia, crear los 3 roles base (solo la primera vez)
-- Esto se hace en el backend al crear una iglesia

-- ====== PERMISOS DISPONIBLES (Referencia) ======
-- Estos son los permisos que se pueden asignar a un rol
-- - posts.create: crear posts
-- - posts.edit.own: editar sus propios posts
-- - posts.delete.own: eliminar sus propios posts
-- - posts.moderate: aprobar/rechazar posts (solo pastor)
-- - users.invite: invitar usuarios (solo pastor)
-- - roles.manage: crear/editar roles (solo pastor)
-- - analytics.view: ver estadísticas (solo pastor/admin)

-- ====== AUDITORÍA DE ROLES ======
CREATE TABLE IF NOT EXISTS role_audit_logs (
  id SERIAL PRIMARY KEY,
  role_id INT REFERENCES roles(id) ON DELETE SET NULL,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  action VARCHAR(50) NOT NULL,
    -- 'create', 'update', 'delete', 'assign', 'unassign'
  metadata JSONB,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_role_audit_role ON role_audit_logs(role_id);
CREATE INDEX idx_role_audit_user ON role_audit_logs(user_id);
