const http = require('http');
const url = require('url');
const { query } = require('./lib/db');
const crypto = require('crypto');

const PORT = process.env.PORT || 3001;

const server = http.createServer(async (req, res) => {
  // CORS
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Content-Type', 'application/json');

  if (req.method === 'OPTIONS') {
    res.writeHead(200);
    res.end();
    return;
  }

  const parsedUrl = url.parse(req.url, true);
  const pathname = parsedUrl.pathname;

  // Test
  if (pathname === '/' && req.method === 'GET') {
    res.writeHead(200);
    res.end(JSON.stringify({ success: true, message: 'API funcionando' }));
    return;
  }

  // POST /auth/login
  if (pathname === '/auth/login' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', async () => {
      try {
        const { email, password } = JSON.parse(body);
        if (!email || !password) {
          res.writeHead(400);
          res.end(JSON.stringify({ success: false, error: 'Email y contraseña requeridos' }));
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

        res.writeHead(200);
        res.end(JSON.stringify({
          success: true,
          token,
          user: {
            id: user.id,
            email: user.email,
            full_name: user.full_name,
            church_id: user.church_id,
            role: user.role
          }
        }));
      } catch (error) {
        console.error('Login error:', error);
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, error: 'Error interno' }));
      }
    });
    return;
  }

  // 404
  res.writeHead(404);
  res.end(JSON.stringify({ success: false, error: 'Route not found' }));
});

server.listen(PORT, () => {
  console.log(`API running on port ${PORT}`);
});