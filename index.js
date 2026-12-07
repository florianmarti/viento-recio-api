const http = require('http');
const url = require('url');
const { query } = require('./lib/db');
const crypto = require('crypto');
const { verifyToken } = require('./lib/auth-middleware');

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

    // POST /posts/create (crear post)
    if (pathname === '/posts/create' && req.method === 'POST') {
      try {
        const authHeader = req.headers.authorization;
        const token = authHeader?.replace('Bearer ', '');
        if (!token) {
          res.writeHead(401);
          res.end(JSON.stringify({ success: false, error: 'Sin token' }));
          return;
        }

        const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
        const userResult = await query(
          'SELECT user_id FROM sessions WHERE token_hash = $1 AND revoked_at IS NULL',
          [tokenHash]
        );

        if (userResult.rows.length === 0) {
          res.writeHead(401);
          res.end(JSON.stringify({ success: false, error: 'Token inválido' }));
          return;
        }

        const userId = userResult.rows[0].user_id;
        const body = await readBody(req);
        const { content, tipo, image_url } = JSON.parse(body);

        if (!content || !tipo) {
          res.writeHead(400);
          res.end(JSON.stringify({ success: false, error: 'Contenido y tipo son requeridos' }));
          return;
        }

        const result = await query(
          'INSERT INTO posts (user_id, content, tipo, image_url, status, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, NOW(), NOW()) RETURNING *',
          [userId, content, tipo, image_url || null, 'approved']
        );

        res.writeHead(201);
        res.end(JSON.stringify({ success: true, post: result.rows[0] }));
        return;
      } catch (err) {
        console.error('Error en /posts/create:', err);
        res.writeHead(400);
        res.end(JSON.stringify({ success: false, error: 'Error creando post' }));
        return;
      }
    }

    // GET /posts (listar posts paginado)
    if (pathname === '/posts' && req.method === 'GET') {
      try {
        const { limit = 20, offset = 0, user_id } = parsedUrl.query;
        let sql = 'SELECT p.*, u.full_name, u.email, (SELECT COUNT(*) FROM likes WHERE post_id = p.id) as likes_count, (SELECT COUNT(*) FROM comments WHERE post_id = p.id) as comments_count FROM posts p JOIN users u ON p.user_id = u.id WHERE p.status = $1';
        const params = ['approved'];

        if (user_id) {
          sql += ' AND p.user_id = $' + (params.length + 1);
          params.push(parseInt(user_id));
        }

        sql += ' ORDER BY p.created_at DESC LIMIT $' + (params.length + 1) + ' OFFSET $' + (params.length + 2);
        params.push(parseInt(limit));
        params.push(parseInt(offset));

        const result = await query(sql, params);
        res.writeHead(200);
        res.end(JSON.stringify({ success: true, posts: result.rows }));
        return;
      } catch (err) {
        console.error('Error en GET /posts:', err);
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, error: 'Error listando posts' }));
        return;
      }
    }

    // POST /posts/:id/like (dar like a post)
    if (pathname.includes('/posts/') && pathname.includes('/like') && req.method === 'POST') {
      try {
        const authHeader = req.headers.authorization;
        const token = authHeader?.replace('Bearer ', '');
        if (!token) {
          res.writeHead(401);
          res.end(JSON.stringify({ success: false, error: 'Sin token' }));
          return;
        }

        const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
        const userResult = await query(
          'SELECT user_id FROM sessions WHERE token_hash = $1',
          [tokenHash]
        );

        if (userResult.rows.length === 0) {
          res.writeHead(401);
          res.end(JSON.stringify({ success: false, error: 'Token inválido' }));
          return;
        }

        const postId = pathname.split('/')[2];
        const userId = userResult.rows[0].user_id;

        await query(
          'INSERT INTO likes (post_id, user_id, reaction, created_at) VALUES ($1, $2, $3, NOW()) ON CONFLICT (post_id, user_id) DO NOTHING',
          [postId, userId, 'amen']
        );

        res.writeHead(201);
        res.end(JSON.stringify({ success: true, message: 'Like agregado' }));
        return;
      } catch (err) {
        console.error('Error en /posts/:id/like:', err);
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, error: 'Error agregando like' }));
        return;
      }
    }

    // POST /posts/:id/comment (comentar en post)
    if (pathname.includes('/posts/') && pathname.includes('/comment') && req.method === 'POST') {
      try {
        const authHeader = req.headers.authorization;
        const token = authHeader?.replace('Bearer ', '');
        if (!token) {
          res.writeHead(401);
          res.end(JSON.stringify({ success: false, error: 'Sin token' }));
          return;
        }

        const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
        const userResult = await query(
          'SELECT user_id FROM sessions WHERE token_hash = $1',
          [tokenHash]
        );

        if (userResult.rows.length === 0) {
          res.writeHead(401);
          res.end(JSON.stringify({ success: false, error: 'Token inválido' }));
          return;
        }

        const postId = pathname.split('/')[2];
        const userId = userResult.rows[0].user_id;
        const body = await readBody(req);
        const { content } = JSON.parse(body);

        if (!content) {
          res.writeHead(400);
          res.end(JSON.stringify({ success: false, error: 'Contenido es requerido' }));
          return;
        }

        const result = await query(
          'INSERT INTO comments (post_id, user_id, content, created_at) VALUES ($1, $2, $3, NOW()) RETURNING *',
          [postId, userId, content]
        );

        res.writeHead(201);
        res.end(JSON.stringify({ success: true, comment: result.rows[0] }));
        return;
      } catch (err) {
        console.error('Error en /posts/:id/comment:', err);
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, error: 'Error agregando comentario' }));
        return;
      }
    }

    // DELETE /posts/:id (eliminar post)
    if (pathname.startsWith('/posts/') && req.method === 'DELETE' && !pathname.includes('/like') && !pathname.includes('/comment')) {
      try {
        const authHeader = req.headers.authorization;
        const token = authHeader?.replace('Bearer ', '');
        if (!token) {
          res.writeHead(401);
          res.end(JSON.stringify({ success: false, error: 'Sin token' }));
          return;
        }

        const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
        const userResult = await query(
          'SELECT user_id, role FROM sessions s JOIN users u ON s.user_id = u.id WHERE s.token_hash = $1',
          [tokenHash]
        );

        if (userResult.rows.length === 0) {
          res.writeHead(401);
          res.end(JSON.stringify({ success: false, error: 'Token inválido' }));
          return;
        }

        const postId = pathname.split('/')[2];
        const { user_id, role } = userResult.rows[0];

        // Verificar que es el autor o admin
        const postResult = await query('SELECT user_id FROM posts WHERE id = $1', [postId]);
        if (postResult.rows.length === 0) {
          res.writeHead(404);
          res.end(JSON.stringify({ success: false, error: 'Post no encontrado' }));
          return;
        }

        if (postResult.rows[0].user_id !== user_id && role !== 'admin') {
          res.writeHead(403);
          res.end(JSON.stringify({ success: false, error: 'No tienes permiso' }));
          return;
        }

        await query('DELETE FROM posts WHERE id = $1', [postId]);
        res.writeHead(200);
        res.end(JSON.stringify({ success: true, message: 'Post eliminado' }));
        return;
      } catch (err) {
        console.error('Error en DELETE /posts/:id:', err);
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, error: 'Error eliminando post' }));
        return;
      }
    }

    // GET /users/me/profile (mi perfil - usuario actual)
    if (pathname === '/users/me/profile' && req.method === 'GET') {
      try {
        const authHeader = req.headers.authorization;
        const token = authHeader?.replace('Bearer ', '');
        if (!token) {
          res.writeHead(401);
          res.end(JSON.stringify({ success: false, error: 'Sin token' }));
          return;
        }

        const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
        const userResult = await query(
          'SELECT u.id, u.full_name, u.email, u.church_id, u.role, p.* FROM users u LEFT JOIN profiles p ON u.id = p.user_id WHERE u.id = (SELECT user_id FROM sessions WHERE token_hash = $1)',
          [tokenHash]
        );

        if (userResult.rows.length === 0) {
          res.writeHead(401);
          res.end(JSON.stringify({ success: false, error: 'Token inválido' }));
          return;
        }

        res.writeHead(200);
        res.end(JSON.stringify({ success: true, user: userResult.rows[0] }));
        return;
      } catch (err) {
        console.error('Error en GET /users/me/profile:', err);
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, error: 'Error obteniendo perfil' }));
        return;
      }
    }

    // PUT /users/me/profile (actualizar mi perfil)
    if (pathname === '/users/me/profile' && req.method === 'PUT') {
      try {
        const authHeader = req.headers.authorization;
        const token = authHeader?.replace('Bearer ', '');
        if (!token) {
          res.writeHead(401);
          res.end(JSON.stringify({ success: false, error: 'Sin token' }));
          return;
        }

        const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
        const sessionResult = await query(
          'SELECT user_id FROM sessions WHERE token_hash = $1',
          [tokenHash]
        );

        if (sessionResult.rows.length === 0) {
          res.writeHead(401);
          res.end(JSON.stringify({ success: false, error: 'Token inválido' }));
          return;
        }

        const userId = sessionResult.rows[0].user_id;
        const body = await readBody(req);
        const { photo_url, bio, iglesia, ciudad } = JSON.parse(body);

        // Verificar si existe profile
        const existsResult = await query('SELECT id FROM profiles WHERE user_id = $1', [userId]);

        let result;
        if (existsResult.rows.length === 0) {
          // Crear profile
          result = await query(
            'INSERT INTO profiles (user_id, photo_url, bio, iglesia, ciudad, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, NOW(), NOW()) RETURNING *',
            [userId, photo_url || null, bio || null, iglesia || null, ciudad || null]
          );
        } else {
          // Actualizar profile
          result = await query(
            'UPDATE profiles SET photo_url = COALESCE($1, photo_url), bio = COALESCE($2, bio), iglesia = COALESCE($3, iglesia), ciudad = COALESCE($4, ciudad), updated_at = NOW() WHERE user_id = $5 RETURNING *',
            [photo_url, bio, iglesia, ciudad, userId]
          );
        }

        res.writeHead(200);
        res.end(JSON.stringify({ success: true, profile: result.rows[0] }));
        return;
      } catch (err) {
        console.error('Error en PUT /users/me/profile:', err);
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, error: 'Error actualizando perfil' }));
        return;
      }
    }

    // GET /users/:userId/profile (perfil público)
    if (pathname.match(/^\/users\/\d+\/profile$/) && req.method === 'GET') {
      try {
        const userId = pathname.split('/')[2];
        const result = await query(
          'SELECT u.id, u.full_name, u.email, u.church_id, u.role, p.* FROM users u LEFT JOIN profiles p ON u.id = p.user_id WHERE u.id = $1',
          [userId]
        );

        if (result.rows.length === 0) {
          res.writeHead(404);
          res.end(JSON.stringify({ success: false, error: 'Usuario no encontrado' }));
          return;
        }

        res.writeHead(200);
        res.end(JSON.stringify({ success: true, user: result.rows[0] }));
        return;
      } catch (err) {
        console.error('Error en GET /users/:userId/profile:', err);
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, error: 'Error obteniendo perfil' }));
        return;
      }
    }

    // POST /users/:userId/follow (seguir usuario)
    if (pathname.match(/^\/users\/\d+\/follow$/) && req.method === 'POST') {
      try {
        const authHeader = req.headers.authorization;
        const token = authHeader?.replace('Bearer ', '');
        if (!token) {
          res.writeHead(401);
          res.end(JSON.stringify({ success: false, error: 'Sin token' }));
          return;
        }

        const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
        const userResult = await query(
          'SELECT user_id FROM sessions WHERE token_hash = $1',
          [tokenHash]
        );

        if (userResult.rows.length === 0) {
          res.writeHead(401);
          res.end(JSON.stringify({ success: false, error: 'Token inválido' }));
          return;
        }

        const followingId = pathname.split('/')[2];
        const followerId = userResult.rows[0].user_id;

        if (followingId === String(followerId)) {
          res.writeHead(400);
          res.end(JSON.stringify({ success: false, error: 'No puedes seguirte a ti mismo' }));
          return;
        }

        await query(
          'INSERT INTO follows (follower_id, following_id, created_at) VALUES ($1, $2, NOW()) ON CONFLICT (follower_id, following_id) DO NOTHING',
          [followerId, followingId]
        );

        res.writeHead(201);
        res.end(JSON.stringify({ success: true, message: 'Ahora sigues a este usuario' }));
        return;
      } catch (err) {
        console.error('Error en POST /users/:userId/follow:', err);
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, error: 'Error siguiendo usuario' }));
        return;
      }
    }

    // DELETE /users/:userId/follow (dejar de seguir)
    if (pathname.match(/^\/users\/\d+\/follow$/) && req.method === 'DELETE') {
      try {
        const authHeader = req.headers.authorization;
        const token = authHeader?.replace('Bearer ', '');
        if (!token) {
          res.writeHead(401);
          res.end(JSON.stringify({ success: false, error: 'Sin token' }));
          return;
        }

        const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
        const userResult = await query(
          'SELECT user_id FROM sessions WHERE token_hash = $1',
          [tokenHash]
        );

        if (userResult.rows.length === 0) {
          res.writeHead(401);
          res.end(JSON.stringify({ success: false, error: 'Token inválido' }));
          return;
        }

        const followingId = pathname.split('/')[2];
        const followerId = userResult.rows[0].user_id;

        await query(
          'DELETE FROM follows WHERE follower_id = $1 AND following_id = $2',
          [followerId, followingId]
        );

        res.writeHead(200);
        res.end(JSON.stringify({ success: true, message: 'Ya no sigues a este usuario' }));
        return;
      } catch (err) {
        console.error('Error en DELETE /users/:userId/follow:', err);
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, error: 'Error dejando de seguir' }));
        return;
      }
    }

    // GET /users/search?q=busqueda (buscar hermanos)
    if (pathname === '/users/search' && req.method === 'GET') {
      try {
        const { q, limit = 20, offset = 0 } = parsedUrl.query;

        if (!q || q.trim().length === 0) {
          res.writeHead(400);
          res.end(JSON.stringify({ success: false, error: 'Parámetro q es requerido' }));
          return;
        }

        const searchTerm = `%${q}%`;
        const result = await query(
          `SELECT u.id, u.full_name, u.email, u.church_id, u.role, p.*,
                   (SELECT COUNT(*) FROM posts WHERE user_id = u.id) as posts_count,
                   (SELECT COUNT(*) FROM follows WHERE following_id = u.id) as followers_count
           FROM users u
           LEFT JOIN profiles p ON u.id = p.user_id
           WHERE u.full_name ILIKE $1 OR u.email ILIKE $1 OR p.iglesia ILIKE $1
           ORDER BY u.full_name ASC
           LIMIT $2 OFFSET $3`,
          [searchTerm, parseInt(limit), parseInt(offset)]
        );

        res.writeHead(200);
        res.end(JSON.stringify({ success: true, users: result.rows }));
        return;
      } catch (err) {
        console.error('Error en GET /users/search:', err);
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, error: 'Error buscando usuarios' }));
        return;
      }
    }

    // ============ ROLES DINÁMICOS (Phase 6D) ============

    // POST /roles/create - crear rol personalizado
    if (pathname === '/roles/create' && req.method === 'POST') {
      try {
        const authHeader = req.headers.authorization;
        const token = authHeader?.replace('Bearer ', '');
        if (!token) {
          res.writeHead(401);
          res.end(JSON.stringify({ success: false, error: 'Token requerido' }));
          return;
        }

        const userResult = await verifyToken(token);
        if (!userResult) {
          res.writeHead(401);
          res.end(JSON.stringify({ success: false, error: 'Token inválido' }));
          return;
        }

        // Solo pastor puede crear roles
        if (userResult.role !== 'pastor') {
          res.writeHead(403);
          res.end(JSON.stringify({ success: false, error: 'Solo pastores pueden crear roles' }));
          return;
        }

        const body = await readBody(req);
        const { name, slug, description, color, permissions } = JSON.parse(body);

        if (!name || !slug) {
          res.writeHead(400);
          res.end(JSON.stringify({ success: false, error: 'name y slug son requeridos' }));
          return;
        }

        const result = await query(
          `INSERT INTO roles (church_id, name, slug, description, color, permissions, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING *`,
          [
            userResult.church_id,
            name,
            slug,
            description || null,
            color || null,
            JSON.stringify(permissions || {}),
            userResult.id
          ]
        );

        res.writeHead(201);
        res.end(JSON.stringify({ success: true, role: result.rows[0] }));
      } catch (err) {
        console.error('Error en POST /roles/create:', err);
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, error: 'Error creando rol' }));
      }
    }

    // GET /roles - listar roles de mi iglesia
    if (pathname === '/roles' && req.method === 'GET') {
      try {
        const authHeader = req.headers.authorization;
        const token = authHeader?.replace('Bearer ', '');
        if (!token) {
          res.writeHead(401);
          res.end(JSON.stringify({ success: false, error: 'Token requerido' }));
          return;
        }

        const userResult = await verifyToken(token);
        if (!userResult) {
          res.writeHead(401);
          res.end(JSON.stringify({ success: false, error: 'Token inválido' }));
          return;
        }

        const result = await query(
          'SELECT * FROM roles WHERE church_id = $1 ORDER BY is_system DESC, created_at ASC',
          [userResult.church_id]
        );

        res.writeHead(200);
        res.end(JSON.stringify({ success: true, roles: result.rows }));
      } catch (err) {
        console.error('Error en GET /roles:', err);
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, error: 'Error listando roles' }));
      }
    }

    // GET /roles/:roleId - obtener un rol específico
    if (pathname.match(/^\/roles\/\d+$/) && req.method === 'GET') {
      try {
        const roleId = parseInt(pathname.split('/')[2]);

        const result = await query('SELECT * FROM roles WHERE id = $1', [roleId]);
        if (result.rows.length === 0) {
          res.writeHead(404);
          res.end(JSON.stringify({ success: false, error: 'Rol no encontrado' }));
          return;
        }

        res.writeHead(200);
        res.end(JSON.stringify({ success: true, role: result.rows[0] }));
      } catch (err) {
        console.error('Error en GET /roles/:roleId:', err);
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, error: 'Error obteniendo rol' }));
      }
    }

    // PUT /roles/:roleId - editar rol
    if (pathname.match(/^\/roles\/\d+$/) && req.method === 'PUT') {
      try {
        const authHeader = req.headers.authorization;
        const token = authHeader?.replace('Bearer ', '');
        if (!token) {
          res.writeHead(401);
          res.end(JSON.stringify({ success: false, error: 'Token requerido' }));
          return;
        }

        const userResult = await verifyToken(token);
        if (!userResult || userResult.role !== 'pastor') {
          res.writeHead(403);
          res.end(JSON.stringify({ success: false, error: 'Solo pastores pueden editar roles' }));
          return;
        }

        const roleId = parseInt(pathname.split('/')[2]);
        const body = await readBody(req);
        const { name, description, color, permissions } = JSON.parse(body);

        const result = await query(
          `UPDATE roles SET name = $1, description = $2, color = $3, permissions = $4, updated_at = NOW()
           WHERE id = $5 AND church_id = $6
           RETURNING *`,
          [
            name,
            description,
            color,
            JSON.stringify(permissions || {}),
            roleId,
            userResult.church_id
          ]
        );

        if (result.rows.length === 0) {
          res.writeHead(404);
          res.end(JSON.stringify({ success: false, error: 'Rol no encontrado' }));
          return;
        }

        res.writeHead(200);
        res.end(JSON.stringify({ success: true, role: result.rows[0] }));
      } catch (err) {
        console.error('Error en PUT /roles/:roleId:', err);
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, error: 'Error editando rol' }));
      }
    }

    // DELETE /roles/:roleId - eliminar rol
    if (pathname.match(/^\/roles\/\d+$/) && req.method === 'DELETE') {
      try {
        const authHeader = req.headers.authorization;
        const token = authHeader?.replace('Bearer ', '');
        if (!token) {
          res.writeHead(401);
          res.end(JSON.stringify({ success: false, error: 'Token requerido' }));
          return;
        }

        const userResult = await verifyToken(token);
        if (!userResult || userResult.role !== 'pastor') {
          res.writeHead(403);
          res.end(JSON.stringify({ success: false, error: 'Solo pastores pueden eliminar roles' }));
          return;
        }

        const roleId = parseInt(pathname.split('/')[2]);

        // No permitir eliminar roles del sistema
        const roleCheck = await query('SELECT is_system FROM roles WHERE id = $1', [roleId]);
        if (roleCheck.rows.length > 0 && roleCheck.rows[0].is_system) {
          res.writeHead(403);
          res.end(JSON.stringify({ success: false, error: 'No se pueden eliminar roles del sistema' }));
          return;
        }

        const result = await query(
          'DELETE FROM roles WHERE id = $1 AND church_id = $2 RETURNING *',
          [roleId, userResult.church_id]
        );

        if (result.rows.length === 0) {
          res.writeHead(404);
          res.end(JSON.stringify({ success: false, error: 'Rol no encontrado' }));
          return;
        }

        res.writeHead(200);
        res.end(JSON.stringify({ success: true, message: 'Rol eliminado' }));
      } catch (err) {
        console.error('Error en DELETE /roles/:roleId:', err);
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, error: 'Error eliminando rol' }));
      }
    }

    // POST /users/invite - invitar usuario por email
    if (pathname === '/users/invite' && req.method === 'POST') {
      try {
        const authHeader = req.headers.authorization;
        const token = authHeader?.replace('Bearer ', '');
        if (!token) {
          res.writeHead(401);
          res.end(JSON.stringify({ success: false, error: 'Token requerido' }));
          return;
        }

        const userResult = await verifyToken(token);
        if (!userResult || userResult.role !== 'pastor') {
          res.writeHead(403);
          res.end(JSON.stringify({ success: false, error: 'Solo pastores pueden invitar' }));
          return;
        }

        const body = await readBody(req);
        const { email, role_id } = JSON.parse(body);

        if (!email || !role_id) {
          res.writeHead(400);
          res.end(JSON.stringify({ success: false, error: 'email y role_id son requeridos' }));
          return;
        }

        // Generar token único para invitación
        const inviteToken = crypto.randomBytes(32).toString('hex');
        const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 días

        const result = await query(
          `INSERT INTO invitations (church_id, email_invited, invited_role_id, token, status, invited_by, expires_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING *`,
          [userResult.church_id, email, role_id, inviteToken, 'pending', userResult.id, expiresAt]
        );

        // TODO: Enviar email con link de invitación
        // const inviteLink = \`https://vientorecio-one.vercel.app/accept-invite?token=\${inviteToken}\`;

        res.writeHead(201);
        res.end(JSON.stringify({
          success: true,
          invitation: result.rows[0],
          message: 'Invitación creada (email no implementado aún)'
        }));
      } catch (err) {
        console.error('Error en POST /users/invite:', err);
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, error: 'Error invitando usuario' }));
      }
    }

    // GET /invitations - listar invitaciones pendientes de mi iglesia
    if (pathname === '/invitations' && req.method === 'GET') {
      try {
        const authHeader = req.headers.authorization;
        const token = authHeader?.replace('Bearer ', '');
        if (!token) {
          res.writeHead(401);
          res.end(JSON.stringify({ success: false, error: 'Token requerido' }));
          return;
        }

        const userResult = await verifyToken(token);
        if (!userResult || userResult.role !== 'pastor') {
          res.writeHead(403);
          res.end(JSON.stringify({ success: false, error: 'Solo pastores pueden listar invitaciones' }));
          return;
        }

        const result = await query(
          `SELECT i.*, r.name as role_name, u.full_name as invited_by_name
           FROM invitations i
           LEFT JOIN roles r ON i.invited_role_id = r.id
           LEFT JOIN users u ON i.invited_by = u.id
           WHERE i.church_id = $1 AND i.status = 'pending'
           ORDER BY i.created_at DESC`,
          [userResult.church_id]
        );

        res.writeHead(200);
        res.end(JSON.stringify({ success: true, invitations: result.rows }));
      } catch (err) {
        console.error('Error en GET /invitations:', err);
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, error: 'Error listando invitaciones' }));
      }
    }

    // GET /invitations/:token - verificar invitación válida
    if (pathname.match(/^\/invitations\/[a-f0-9]{64}$/) && req.method === 'GET') {
      try {
        const token = pathname.split('/')[2];

        const result = await query(
          `SELECT i.*, r.name as role_name, c.name as church_name
           FROM invitations i
           LEFT JOIN roles r ON i.invited_role_id = r.id
           LEFT JOIN churches c ON i.church_id = c.id
           WHERE i.token = $1`,
          [token]
        );

        if (result.rows.length === 0) {
          res.writeHead(404);
          res.end(JSON.stringify({ success: false, error: 'Invitación no encontrada' }));
          return;
        }

        const invitation = result.rows[0];

        // Verificar que no esté expirada
        if (new Date(invitation.expires_at) < new Date()) {
          res.writeHead(400);
          res.end(JSON.stringify({ success: false, error: 'Invitación expirada' }));
          return;
        }

        // Verificar que no haya sido aceptada
        if (invitation.status !== 'pending') {
          res.writeHead(400);
          res.end(JSON.stringify({ success: false, error: 'Invitación ya fue aceptada o revocada' }));
          return;
        }

        res.writeHead(200);
        res.end(JSON.stringify({ success: true, invitation }));
      } catch (err) {
        console.error('Error en GET /invitations/:token:', err);
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, error: 'Error verificando invitación' }));
      }
    }

    // POST /invitations/:token/accept - aceptar invitación (crear cuenta)
    if (pathname.match(/^\/invitations\/[a-f0-9]{64}\/accept$/) && req.method === 'POST') {
      try {
        const token = pathname.split('/')[2];
        const body = await readBody(req);
        const { email, password, full_name } = JSON.parse(body);

        if (!email || !password || !full_name) {
          res.writeHead(400);
          res.end(JSON.stringify({ success: false, error: 'email, password y full_name son requeridos' }));
          return;
        }

        // Buscar invitación
        const invResult = await query(
          'SELECT * FROM invitations WHERE token = $1',
          [token]
        );

        if (invResult.rows.length === 0) {
          res.writeHead(404);
          res.end(JSON.stringify({ success: false, error: 'Invitación no encontrada' }));
          return;
        }

        const invitation = invResult.rows[0];

        // Verificar que no esté expirada
        if (new Date(invitation.expires_at) < new Date()) {
          res.writeHead(400);
          res.end(JSON.stringify({ success: false, error: 'Invitación expirada' }));
          return;
        }

        // Crear usuario
        const userRes = await query(
          `INSERT INTO users (email, password_hash, full_name, church_id, custom_role_id, status, invited_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING id, email, full_name, church_id, custom_role_id`,
          [email, password, full_name, invitation.church_id, invitation.invited_role_id, 'active', invitation.invited_by]
        );

        // Marcar invitación como aceptada
        await query(
          'UPDATE invitations SET status = $1, accepted_by = $2, accepted_at = NOW() WHERE id = $3',
          ['accepted', userRes.rows[0].id, invitation.id]
        );

        // Generar token de sesión
        const sessionToken = crypto.randomBytes(32).toString('hex');
        const tokenHash = crypto.createHash('sha256').update(sessionToken).digest('hex');
        const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

        await query(
          'INSERT INTO sessions (user_id, token_hash, expires_at, created_at) VALUES ($1, $2, $3, NOW())',
          [userRes.rows[0].id, tokenHash, expiresAt]
        );

        res.writeHead(201);
        res.end(JSON.stringify({
          success: true,
          token: sessionToken,
          user: userRes.rows[0]
        }));
      } catch (err) {
        console.error('Error en POST /invitations/:token/accept:', err);
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, error: 'Error aceptando invitación' }));
      }
    }

    // PUT /users/:userId/role - cambiar rol de usuario
    if (pathname.match(/^\/users\/\d+\/role$/) && req.method === 'PUT') {
      try {
        const authHeader = req.headers.authorization;
        const token = authHeader?.replace('Bearer ', '');
        if (!token) {
          res.writeHead(401);
          res.end(JSON.stringify({ success: false, error: 'Token requerido' }));
          return;
        }

        const userResult = await verifyToken(token);
        if (!userResult || userResult.role !== 'pastor') {
          res.writeHead(403);
          res.end(JSON.stringify({ success: false, error: 'Solo pastores pueden cambiar roles' }));
          return;
        }

        const userId = parseInt(pathname.split('/')[2]);
        const body = await readBody(req);
        const { role_id } = JSON.parse(body);

        if (!role_id) {
          res.writeHead(400);
          res.end(JSON.stringify({ success: false, error: 'role_id es requerido' }));
          return;
        }

        // Verificar que el rol pertenece a la misma iglesia
        const roleCheck = await query(
          'SELECT * FROM roles WHERE id = $1 AND church_id = $2',
          [role_id, userResult.church_id]
        );

        if (roleCheck.rows.length === 0) {
          res.writeHead(404);
          res.end(JSON.stringify({ success: false, error: 'Rol no encontrado' }));
          return;
        }

        // Actualizar usuario
        const result = await query(
          'UPDATE users SET custom_role_id = $1, updated_at = NOW() WHERE id = $2 AND church_id = $3 RETURNING *',
          [role_id, userId, userResult.church_id]
        );

        if (result.rows.length === 0) {
          res.writeHead(404);
          res.end(JSON.stringify({ success: false, error: 'Usuario no encontrado' }));
          return;
        }

        res.writeHead(200);
        res.end(JSON.stringify({ success: true, user: result.rows[0] }));
      } catch (err) {
        console.error('Error en PUT /users/:userId/role:', err);
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, error: 'Error cambiando rol' }));
      }
    }

    // GET /churches/:churchId/users - listar usuarios de iglesia con roles
    if (pathname.match(/^\/churches\/\d+\/users$/) && req.method === 'GET') {
      try {
        const authHeader = req.headers.authorization;
        const token = authHeader?.replace('Bearer ', '');
        if (!token) {
          res.writeHead(401);
          res.end(JSON.stringify({ success: false, error: 'Token requerido' }));
          return;
        }

        const userResult = await verifyToken(token);
        if (!userResult || userResult.role !== 'pastor') {
          res.writeHead(403);
          res.end(JSON.stringify({ success: false, error: 'Solo pastores pueden listar usuarios' }));
          return;
        }

        const churchId = parseInt(pathname.split('/')[2]);

        // Verificar que el pastor es de esa iglesia
        if (userResult.church_id !== churchId) {
          res.writeHead(403);
          res.end(JSON.stringify({ success: false, error: 'No tienes permiso para listar usuarios de esta iglesia' }));
          return;
        }

        const result = await query(
          `SELECT u.id, u.email, u.full_name, u.role, u.custom_role_id, r.name as custom_role_name, u.created_at
           FROM users u
           LEFT JOIN roles r ON u.custom_role_id = r.id
           WHERE u.church_id = $1
           ORDER BY u.created_at DESC`,
          [churchId]
        );

        res.writeHead(200);
        res.end(JSON.stringify({ success: true, users: result.rows }));
      } catch (err) {
        console.error('Error en GET /churches/:churchId/users:', err);
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, error: 'Error listando usuarios' }));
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