const jwt = require('jsonwebtoken');
const db = require('../db');

const JWT_SECRET = process.env.JWT_SECRET || 'mfg_jwt_secret_key_2024_very_secure';

async function auth(req, res, next) {
  let token = '';
  const authHeader = req.headers['authorization'];
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7);
  } else if (req.query.token) {
    token = req.query.token;
  }

  if (!token) {
    return res.status(401).json({ error: '未授权，请先登录' });
  }
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const result = await db.query(
      'SELECT id, username, role, display_name FROM users WHERE id = $1 AND is_active = true',
      [payload.id]
    );

    if (!result.rows[0]) {
      return res.status(401).json({ error: '登录状态已失效，请重新登录' });
    }

    req.user = result.rows[0];
    next();
  } catch (e) {
    if (e.name === 'JsonWebTokenError' || e.name === 'TokenExpiredError') {
      return res.status(401).json({ error: 'Token 已过期或无效' });
    }

    console.error('Auth error:', e);
    return res.status(500).json({ error: '服务器错误' });
  }
}

function adminOnly(req, res, next) {
  if (req.user && req.user.role === 'admin') return next();
  return res.status(403).json({ error: '权限不足，需要管理员权限' });
}

module.exports = { auth, adminOnly, JWT_SECRET };
