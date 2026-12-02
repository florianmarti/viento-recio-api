-- Red de Iglesias Cristianas - Autenticación y Autorización
-- Sistema de invitaciones con responsabilidad
-- Preparado para escalar a Cloudflare/AWS

-- ====== USUARIOS ======
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  email VARCHAR(255) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  full_name VARCHAR(255) NOT NULL,
  church_id INT NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  role VARCHAR(50) NOT NULL DEFAULT 'congregante',
    -- 'admin' (super), 'pastor' (iglesia), 'congregante' (miembro)
  status VARCHAR(50) NOT NULL DEFAULT 'active',
    -- 'active', 'inactive', 'suspended'
  invited_by INT REFERENCES users(id) ON DELETE SET NULL,
  last_login_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_users_email ON users(email);
CREATE INDEX idx_users_church ON users(church_id);
CREATE INDEX idx_users_role ON users(role);
CREATE INDEX idx_users_status ON users(status);

-- ====== INVITACIONES ======
CREATE TABLE IF NOT EXISTS invitations (
  id SERIAL PRIMARY KEY,
  code VARCHAR(255) UNIQUE NOT NULL,
  church_id INT NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  created_by INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,

  -- Invitación para:
  email_invited VARCHAR(255),
  invited_role VARCHAR(50) NOT NULL DEFAULT 'congregante',
    -- Qué rol tendrá al aceptar

  -- Estado
  status VARCHAR(50) NOT NULL DEFAULT 'pending',
    -- 'pending' (sin usar), 'accepted' (usado), 'expired' (vencido), 'revoked'
  accepted_by INT REFERENCES users(id) ON DELETE SET NULL,
  accepted_at TIMESTAMP,

  -- Validez
  expires_at TIMESTAMP NOT NULL DEFAULT (CURRENT_TIMESTAMP + INTERVAL '30 days'),
  max_uses INT DEFAULT 1,
  times_used INT DEFAULT 0,

  -- Auditoría
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_invitations_code ON invitations(code);
CREATE INDEX idx_invitations_church ON invitations(church_id);
CREATE INDEX idx_invitations_status ON invitations(status);
CREATE INDEX idx_invitations_expires ON invitations(expires_at);

-- ====== TOKENS (sesiones) ======
CREATE TABLE IF NOT EXISTS sessions (
  id SERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash VARCHAR(255) UNIQUE NOT NULL,

  -- Validez
  expires_at TIMESTAMP NOT NULL,
  revoked_at TIMESTAMP,

  -- Context
  ip_address VARCHAR(45),
  user_agent VARCHAR(500),

  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_sessions_user ON sessions(user_id);
CREATE INDEX idx_sessions_token ON sessions(token_hash);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);

-- ====== AUDITORÍA ======
CREATE TABLE IF NOT EXISTS audit_logs (
  id SERIAL PRIMARY KEY,
  user_id INT REFERENCES users(id) ON DELETE SET NULL,
  action VARCHAR(255) NOT NULL,
    -- 'login', 'logout', 'create_content', 'edit_content', 'delete_content', etc
  resource_type VARCHAR(50),
    -- 'user', 'content', 'church', 'invitation'
  resource_id INT,
  metadata JSONB,
  ip_address VARCHAR(45),
  status VARCHAR(50) DEFAULT 'success',

  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_audit_user ON audit_logs(user_id);
CREATE INDEX idx_audit_action ON audit_logs(action);
CREATE INDEX idx_audit_created ON audit_logs(created_at DESC);

-- ====== PERMISOS POR RECURSO ======
-- Define qué puede hacer cada rol en cada recurso
CREATE TABLE IF NOT EXISTS role_permissions (
  id SERIAL PRIMARY KEY,
  role VARCHAR(50) NOT NULL,
  resource_type VARCHAR(50) NOT NULL,
  action VARCHAR(50) NOT NULL,
    -- 'create', 'read', 'update', 'delete'
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX idx_role_permissions ON role_permissions(role, resource_type, action);

-- Cargar permisos iniciales
INSERT INTO role_permissions (role, resource_type, action) VALUES
  -- Admin: todo
  ('admin', 'user', 'create'),
  ('admin', 'user', 'read'),
  ('admin', 'user', 'update'),
  ('admin', 'user', 'delete'),
  ('admin', 'church', 'create'),
  ('admin', 'church', 'read'),
  ('admin', 'church', 'update'),
  ('admin', 'church', 'delete'),
  ('admin', 'content', 'create'),
  ('admin', 'content', 'read'),
  ('admin', 'content', 'update'),
  ('admin', 'content', 'delete'),
  ('admin', 'invitation', 'create'),
  ('admin', 'invitation', 'read'),
  ('admin', 'invitation', 'revoke'),

  -- Pastor: su iglesia + contenido
  ('pastor', 'content', 'create'),
  ('pastor', 'content', 'read'),
  ('pastor', 'content', 'update'),
  ('pastor', 'content', 'delete'),
  ('pastor', 'church', 'read'),
  ('pastor', 'church', 'update'),
  ('pastor', 'invitation', 'create'),
  ('pastor', 'invitation', 'read'),
  ('pastor', 'user', 'read'),

  -- Congregante: básico
  ('congregante', 'content', 'create'),
  ('congregante', 'content', 'read'),
  ('congregante', 'church', 'read')
ON CONFLICT (role, resource_type, action) DO NOTHING;
