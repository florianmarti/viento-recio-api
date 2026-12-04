const http = require('http');
const url = require('url');
const { query } = require('./lib/db');
const crypto = require('crypto');

const PORT = process.env.PORT || 3001;

const readBody = (req) => {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
};

const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Max-Age', '86400');
  res.setHeader('Content-Type', 'application/json');

  if (req.method === 'OPTIONS') {
    res.writeHead(200, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400'
    });
    res.end();
    return;
  }

  const parsedUrl = url.parse(req.url, true);
  const pathname = parsedUrl.pathname;

  try {
    // GET /
    if (pathname === '/' && req.method === 'GET') {
      res.writeHead(200);
      res.end(JSON.stringify({ success: true, message: 'API funcionando' }));
      return;
    }

    // POST /auth-login
    if (pathname === '/auth-login' && req.method === 'POST') {
      try {
        const body = await readBody(req);
        const { email, password } = JSON.parse(body);

        if (!email || !password) {
          res.writeHead(400);
          res.end(JSON.stringify({ success: false, error: 'Email y contraseña son requeridos' }));
          return;
        }

        const userResult = await query(
          'SELECT id, email, full_name, church_id, role FROM users WHERE email = $1 AND password_hash = $2 AND status = $3',
          [email, password, 'active']
        );

        if (userResult.rows.length === 0) {
          res.writeHead(401);
          res.end(JSON.stringify({ success: false, error: 'Credenciales inválidas' }));
          return;
        }

        const user = userResult.rows[0];
        const token = crypto.randomBytes(32).toString('hex');
        const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

        // Guardar sesión (válida por 24 horas)
        const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
        await query(
          'INSERT INTO sessions (user_id, token_hash, expires_at, created_at) VALUES ($1, $2, $3, NOW())',
          [user.id, tokenHash, expiresAt]
        );

        res.writeHead(200);
        res.end(JSON.stringify({
          success: true,
          token,
          user: { id: user.id, email: user.email, full_name: user.full_name, church_id: user.church_id, role: user.role }
        }));
        return;
      } catch (parseErr) {
        console.error('Error parsing /auth-login body:', parseErr);
        res.writeHead(400);
        res.end(JSON.stringify({ success: false, error: 'JSON inválido en el cuerpo de la solicitud' }));
        return;
      }
    }

    // GET /auth-me (validar token y devolver usuario)
    if (pathname === '/auth-me' && req.method === 'GET') {
      const authHeader = req.headers.authorization;
      const token = authHeader?.replace('Bearer ', '');

      if (!token) {
        res.writeHead(401);
        res.end(JSON.stringify({ success: false, error: 'Sin token' }));
        return;
      }

      try {
        const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
        const result = await query(
          `SELECT u.id, u.email, u.full_name, u.church_id, u.role, s.expires_at
           FROM sessions s
           JOIN users u ON s.user_id = u.id
           WHERE s.token_hash = $1 AND s.revoked_at IS NULL`,
          [tokenHash]
        );

        if (result.rows.length === 0) {
          res.writeHead(401);
          res.end(JSON.stringify({ success: false, error: 'Token inválido o expirado' }));
          return;
        }

        const session = result.rows[0];

        // Verificar expiración
        if (new Date(session.expires_at) < new Date()) {
          res.writeHead(401);
          res.end(JSON.stringify({ success: false, error: 'Token expirado' }));
          return;
        }

        res.writeHead(200);
        res.end(JSON.stringify({
          success: true,
          user: {
            id: session.id,
            email: session.email,
            full_name: session.full_name,
            church_id: session.church_id,
            role: session.role
          }
        }));
        return;
      } catch (err) {
        console.error('Error en /auth-me:', err);
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, error: 'Error al validar token' }));
        return;
      }
    }

    // GET /churches
    if (pathname === '/churches' && req.method === 'GET') {
      const result = await query('SELECT * FROM churches ORDER BY created_at DESC');
      res.writeHead(200);
      res.end(JSON.stringify({ success: true, churches: result.rows }));
      return;
    }

    // GET /content?type=...&church_id=...&city=...
    if (pathname === '/content' && req.method === 'GET') {
      const { type, church_id, city } = parsedUrl.query;

      let sql = 'SELECT c.*, ch.name as church_name, ch.city FROM content c LEFT JOIN churches ch ON c.church_id = ch.id WHERE 1=1';
      const params = [];

      if (type) {
        sql += ' AND c.type = $' + (params.length + 1);
        params.push(type);
      }
      if (church_id) {
        sql += ' AND c.church_id = $' + (params.length + 1);
        params.push(parseInt(church_id));
      }
      if (city) {
        sql += ' AND ch.city = $' + (params.length + 1);
        params.push(city);
      }

      sql += ' ORDER BY c.created_at DESC LIMIT 20';

      const result = await query(sql, params);
      res.writeHead(200);
      res.end(JSON.stringify({ success: true, content: result.rows }));
      return;
    }

    // POST /add-lead
    if (pathname === '/add-lead' && req.method === 'POST') {
      try {
        const body = await readBody(req);
        const { email, full_name, phone, interest_type, message } = JSON.parse(body);

        const result = await query(
          'INSERT INTO leads (email, full_name, phone, interest_type, message, status, created_at) VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP) RETURNING id',
          [email, full_name, phone, interest_type, message, 'nuevo']
        );

        res.writeHead(201);
        res.end(JSON.stringify({ success: true, lead_id: result.rows[0].id }));
        return;
      } catch (parseErr) {
        console.error('Error parsing /add-lead body:', parseErr);
        res.writeHead(400);
        res.end(JSON.stringify({ success: false, error: 'JSON inválido en el cuerpo de la solicitud' }));
        return;
      }
    }

    // POST /like-content
    if (pathname === '/like-content' && req.method === 'POST') {
      try {
        const body = await readBody(req);
        const { content_id, user_id } = JSON.parse(body);

        await query(
          'INSERT INTO likes (content_id, user_id, created_at) VALUES ($1, $2, CURRENT_TIMESTAMP) ON CONFLICT DO NOTHING',
          [content_id, user_id]
        );

        res.writeHead(201);
        res.end(JSON.stringify({ success: true }));
        return;
      } catch (parseErr) {
        console.error('Error parsing /like-content body:', parseErr);
        res.writeHead(400);
        res.end(JSON.stringify({ success: false, error: 'JSON inválido en el cuerpo de la solicitud' }));
        return;
      }
    }

    // POST /testimonios/create
    if (pathname === '/testimonios/create' && req.method === 'POST') {
      try {
        const body = await readBody(req);
        const { title, description, type, church_id, youtube_url, author_name, thumbnail_url } = JSON.parse(body);

        const result = await query(
          'INSERT INTO content (title, description, type, church_id, youtube_url, author_name, thumbnail_url, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, CURRENT_TIMESTAMP) RETURNING *',
          [title, description, type, church_id, youtube_url, author_name, thumbnail_url]
        );

        res.writeHead(201);
        res.end(JSON.stringify({ success: true, content: result.rows[0] }));
        return;
      } catch (parseErr) {
        console.error('Error parsing /testimonios/create body:', parseErr);
        res.writeHead(400);
        res.end(JSON.stringify({ success: false, error: 'JSON inválido' }));
        return;
      }
    }

    // PUT /testimonios/:id
    if (pathname.startsWith('/testimonios/') && req.method === 'PUT') {
      try {
        const id = pathname.split('/')[2];
        const body = await readBody(req);
        const { title, description, type, youtube_url, author_name, thumbnail_url } = JSON.parse(body);

        const result = await query(
          'UPDATE content SET title = $1, description = $2, type = $3, youtube_url = $4, author_name = $5, thumbnail_url = $6 WHERE id = $7 RETURNING *',
          [title, description, type, youtube_url, author_name, thumbnail_url, id]
        );

        res.writeHead(200);
        res.end(JSON.stringify({ success: true, content: result.rows[0] }));
        return;
      } catch (parseErr) {
        console.error('Error parsing /testimonios/:id body:', parseErr);
        res.writeHead(400);
        res.end(JSON.stringify({ success: false, error: 'JSON inválido' }));
        return;
      }
    }

    // DELETE /testimonios/:id
    if (pathname.startsWith('/testimonios/') && req.method === 'DELETE') {
      try {
        const id = pathname.split('/')[2];
        await query('DELETE FROM content WHERE id = $1', [id]);
        res.writeHead(200);
        res.end(JSON.stringify({ success: true }));
        return;
      } catch (err) {
        console.error('Error deleting testimonios:', err);
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, error: 'Error al eliminar' }));
        return;
      }
    }

    // GET /testimonios/mine (mis testimonios)
    if (pathname === '/testimonios/mine' && req.method === 'GET') {
      const { church_id } = parsedUrl.query;
      const sql = church_id
        ? 'SELECT * FROM content WHERE church_id = $1 ORDER BY created_at DESC'
        : 'SELECT * FROM content ORDER BY created_at DESC';
      const params = church_id ? [church_id] : [];

      const result = await query(sql, params);
      res.writeHead(200);
      res.end(JSON.stringify({ success: true, content: result.rows }));
      return;
    }

    // GET /leads?status=&church_id=&date_from=&date_to=
    if (pathname === '/leads' && req.method === 'GET') {
      const { status, church_id, date_from, date_to } = parsedUrl.query;

      let sql = 'SELECT l.*, c.name as church_name FROM leads l LEFT JOIN churches c ON l.nearest_church_id = c.id WHERE 1=1';
      const params = [];

      if (status) {
        sql += ' AND l.status = $' + (params.length + 1);
        params.push(status);
      }
      if (church_id) {
        sql += ' AND l.nearest_church_id = $' + (params.length + 1);
        params.push(parseInt(church_id));
      }
      if (date_from) {
        sql += ' AND l.created_at >= $' + (params.length + 1);
        params.push(date_from);
      }
      if (date_to) {
        sql += ' AND l.created_at <= $' + (params.length + 1);
        params.push(date_to);
      }

      sql += ' ORDER BY l.created_at DESC LIMIT 100';

      const result = await query(sql, params);
      res.writeHead(200);
      res.end(JSON.stringify({ success: true, leads: result.rows }));
      return;
    }

    // PUT /leads/:id (actualizar status)
    if (pathname.startsWith('/leads/') && req.method === 'PUT') {
      try {
        const id = pathname.split('/')[2];
        const body = await readBody(req);
        const { status } = JSON.parse(body);

        const result = await query(
          'UPDATE leads SET status = $1 WHERE id = $2 RETURNING *',
          [status, id]
        );

        res.writeHead(200);
        res.end(JSON.stringify({ success: true, lead: result.rows[0] }));
        return;
      } catch (err) {
        console.error('Error updating lead:', err);
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, error: 'Error al actualizar' }));
        return;
      }
    }

    // GET /testimonios/:id/stats
    if (pathname.includes('/testimonios/') && pathname.includes('/stats') && req.method === 'GET') {
      try {
        const id = pathname.split('/')[2];
        const likesResult = await query('SELECT COUNT(*) as count FROM likes WHERE content_id = $1', [id]);

        const likes = likesResult.rows.length > 0 ? parseInt(likesResult.rows[0].count) : 0;

        res.writeHead(200);
        res.end(JSON.stringify({
          success: true,
          likes,
          shares: 0
        }));
        return;
      } catch (err) {
        console.error('Error getting stats:', err);
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, error: 'Error al obtener estadísticas' }));
        return;
      }
    }

    // 404
    res.writeHead(404);
    res.end(JSON.stringify({ success: false, error: 'Route not found' }));
  } catch (error) {
    console.error('Error:', error);
    res.writeHead(500);
    res.end(JSON.stringify({ success: false, error: 'Error interno' }));
  }
});

server.listen(PORT, () => {
  console.log(`API running on port ${PORT}`);
});