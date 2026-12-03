/**
 * middleware/auth.js
 * Verifies the Bearer JWT from the Authorization header, loads the user from
 * SQLite (without password_hash), and blocks requests from blocked accounts.
 */

const jwt = require('jsonwebtoken');
const db = require('../db');

function authMiddleware(req, res, next) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    const user = db
      .prepare(
        'SELECT id, name, email, department, year, bio, role, is_blocked, created_at FROM users WHERE id = ?'
      )
      .get(payload.id);

    if (!user) {
      return res.status(401).json({ error: 'User account not found' });
    }

    if (user.is_blocked) {
      return res.status(403).json({ error: 'Your account has been blocked. Contact admin.' });
    }

    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

module.exports = authMiddleware;
