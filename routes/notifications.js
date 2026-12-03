/**
 * routes/notifications.js
 * Lists notifications and marks individual or all notifications as read.
 */

const express = require('express');
const db = require('../db');
const authMiddleware = require('../middleware/auth');

const router = express.Router();
router.use(authMiddleware);

/**
 * GET /api/notifications
 * Returns the latest 50 notifications for the logged-in user and unread count.
 */
router.get('/', (req, res) => {
  try {
    const notifications = db
      .prepare(
        `SELECT id, user_id, message, link, is_read, created_at
         FROM notifications
         WHERE user_id = ?
         ORDER BY is_read ASC, id DESC
         LIMIT 50`
      )
      .all(req.user.id);

    const unreadRow = db
      .prepare('SELECT COUNT(*) AS cnt FROM notifications WHERE user_id = ? AND is_read = 0')
      .get(req.user.id);

    return res.json({
      notifications,
      unread_count: unreadRow ? unreadRow.cnt : 0,
    });
  } catch (err) {
    console.error('GET /api/notifications error:', err);
    return res.status(500).json({ error: 'Failed to load notifications.' });
  }
});

/**
 * PATCH /api/notifications/read-all
 * Marks all notifications for the logged-in user as read.
 */
router.patch('/read-all', (req, res) => {
  try {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0').run(
      req.user.id
    );
    return res.json({ message: 'All notifications marked as read.' });
  } catch (err) {
    console.error('PATCH /api/notifications/read-all error:', err);
    return res.status(500).json({ error: 'Failed to mark notifications as read.' });
  }
});

/**
 * PATCH /api/notifications/:id/read
 * Marks a single notification owned by the logged-in user as read.
 */
router.patch('/:id/read', (req, res) => {
  try {
    const notifId = Number(req.params.id);
    if (!Number.isInteger(notifId) || notifId <= 0) {
      return res.status(400).json({ error: 'Invalid notification ID.' });
    }

    const info = db
      .prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?')
      .run(notifId, req.user.id);

    if (info.changes === 0) {
      return res.status(404).json({ error: 'Notification not found.' });
    }

    return res.json({ message: 'Notification marked as read.' });
  } catch (err) {
    console.error('PATCH /api/notifications/:id/read error:', err);
    return res.status(500).json({ error: 'Failed to update notification.' });
  }
});

module.exports = router;
