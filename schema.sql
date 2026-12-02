-- Red de Iglesias Cristianas - Schema PostgreSQL (Neon)
-- Ejecutar en Neon Console

-- ====== IGLESIAS ======
CREATE TABLE IF NOT EXISTS churches (
  id SERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  slug VARCHAR(255) UNIQUE NOT NULL,
  city VARCHAR(100),
  country VARCHAR(100),
  pastor_name VARCHAR(255),
  pastor_email VARCHAR(255),
  phone VARCHAR(20),
  latitude DECIMAL(10,8),
  longitude DECIMAL(10,8),
  website VARCHAR(500),
  youtube_channel VARCHAR(500),
  status VARCHAR(50) DEFAULT 'active',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_churches_city ON churches(city);
CREATE INDEX idx_churches_status ON churches(status);

-- ====== CONTENIDO (Testimonios, Prédicas, Canciones) ======
CREATE TABLE IF NOT EXISTS content (
  id SERIAL PRIMARY KEY,
  church_id INT NOT NULL REFERENCES churches(id) ON DELETE CASCADE,
  type VARCHAR(50) NOT NULL, -- 'testimony', 'sermon', 'prayer', 'song', 'baptism', 'event'
  title VARCHAR(255) NOT NULL,
  description TEXT,
  youtube_id VARCHAR(255),
  youtube_url VARCHAR(500),
  thumbnail_url VARCHAR(500),
  duration_seconds INT,
  author_name VARCHAR(255),
  author_story TEXT, -- Historia corta de quién es
  likes INT DEFAULT 0,
  shares INT DEFAULT 0,
  views INT DEFAULT 0,
  status VARCHAR(50) DEFAULT 'active', -- 'active', 'pending', 'hidden'
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_content_church ON content(church_id);
CREATE INDEX idx_content_type ON content(type);
CREATE INDEX idx_content_status ON content(status);
CREATE INDEX idx_content_created ON content(created_at DESC);

-- ====== COMENTARIOS ======
CREATE TABLE IF NOT EXISTS comments (
  id SERIAL PRIMARY KEY,
  content_id INT NOT NULL REFERENCES content(id) ON DELETE CASCADE,
  author_name VARCHAR(255) NOT NULL,
  author_email VARCHAR(255),
  text TEXT NOT NULL,
  status VARCHAR(50) DEFAULT 'pending', -- 'pending', 'approved', 'rejected'
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_comments_content ON comments(content_id);
CREATE INDEX idx_comments_status ON comments(status);

-- ====== LEADS (Personas interesadas) ======
CREATE TABLE IF NOT EXISTS leads (
  id SERIAL PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE,
  full_name VARCHAR(255),
  phone VARCHAR(20),
  interest_type VARCHAR(50), -- 'salvation', 'prayer_request', 'join_church', 'information'
  message TEXT,
  nearest_church_id INT REFERENCES churches(id),
  status VARCHAR(50) DEFAULT 'new', -- 'new', 'contacted', 'disciple', 'member'
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_leads_email ON leads(email);
CREATE INDEX idx_leads_status ON leads(status);
CREATE INDEX idx_leads_created ON leads(created_at DESC);

-- ====== ESTADÍSTICAS (Para dashboard) ======
CREATE TABLE IF NOT EXISTS analytics (
  id SERIAL PRIMARY KEY,
  content_id INT REFERENCES content(id) ON DELETE CASCADE,
  event_type VARCHAR(50), -- 'view', 'like', 'share', 'comment'
  metadata JSONB,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_analytics_content ON analytics(content_id);
CREATE INDEX idx_analytics_event ON analytics(event_type);

-- ====== CONFIGURACIÓN GLOBAL ======
CREATE TABLE IF NOT EXISTS config (
  id SERIAL PRIMARY KEY,
  key VARCHAR(255) UNIQUE NOT NULL,
  value TEXT,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO config (key, value) VALUES
  ('app_name', 'Red de Iglesias Cristianas'),
  ('app_version', '1.0.0'),
  ('max_video_seconds', '300')
ON CONFLICT (key) DO NOTHING;
