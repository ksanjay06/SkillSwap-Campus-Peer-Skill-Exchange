/**
 * middleware/role.js
 * Role-based access control middleware.
 * Ensures only users with the expected role (e.g., 'admin') can proceed.
 */

function requireRole(role) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (req.user.role !== role) {
      return res.status(403).json({ error: 'Access denied: insufficient permissions' });
    }
    next();
  };
}

module.exports = requireRole;
