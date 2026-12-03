/**
 * utils/notify.js
 * Persists a notification in SQLite and pushes it in real time via Socket.IO
 * to the recipient's personal room ("user_<id>").
 */

const db = require('../db');

function createNotification(io, userId, message, link = null) {
  const info = db
    .prepare('INSERT INTO notifications (user_id, message, link) VALUES (?, ?, ?)')
    .run(userId, message, link);

  const notification = db
    .prepare('SELECT * FROM notifications WHERE id = ?')
    .get(info.lastInsertRowid);

  if (io && notification) {
    io.to(`user_${userId}`).emit('notification', {
      id: notification.id,
      user_id: notification.user_id,
      message: notification.message,
      link: notification.link,
      is_read: notification.is_read,
      created_at: notification.created_at,
    });
  }

  return notification;
}

module.exports = { createNotification };
