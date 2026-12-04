// Middleware para verificación de JWT y permisos
// Verifica token y valida roles/permisos

const { query } = require('./db');
const crypto = require('crypto');

const verifyToken = async (token) => {
  if (!token) return null;

  try {
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

    const result = await query(
      `SELECT s.user_id, s.expires_at, u.role, u.email, u.church_id, u.id, u.full_name
       FROM sessions s
       JOIN users u ON s.user_id = u.id
       WHERE s.token_hash = $1 AND s.revoked_at IS NULL`,
      [tokenHash]
    );

    if (result.rows.length === 0) return null;

    const session = result.rows[0];

    // Verificar expiración
    if (new Date(session.expires_at) < new Date()) {
      return null;
    }

    return {
      id: session.id,
      user_id: session.user_id,
      role: session.role,
      email: session.email,
      full_name: session.full_name,
      church_id: session.church_id
    };
  } catch (error) {
    console.error('Token verification error:', error);
    return null;
  }
};

const hasPermission = async (role, resource_type, action) => {
  try {
    const result = await query(
      `SELECT 1 FROM role_permissions
       WHERE role = $1 AND resource_type = $2 AND action = $3`,
      [role, resource_type, action]
    );

    return result.rows.length > 0;
  } catch (error) {
    console.error('Permission check error:', error);
    return false;
  }
};

const checkAuth = async (event) => {
  const authHeader = event.headers.authorization || event.headers.Authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { error: 'Missing or invalid authorization header', status: 401 };
  }

  const token = authHeader.substring(7);
  const user = await verifyToken(token);

  if (!user) {
    return { error: 'Invalid or expired token', status: 401 };
  }

  return { user };
};

const requireAuth = (allowedRoles = []) => {
  return async (event) => {
    const authResult = await checkAuth(event);

    if (authResult.error) {
      return {
        statusCode: authResult.status,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ success: false, error: authResult.error })
      };
    }

    if (allowedRoles.length > 0 && !allowedRoles.includes(authResult.user.role)) {
      return {
        statusCode: 403,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          success: false,
          error: 'Insufficient permissions for this action'
        })
      };
    }

    return { authenticated: true, user: authResult.user };
  };
};

module.exports = {
  verifyToken,
  hasPermission,
  checkAuth,
  requireAuth
};
