/**
 * routes/ratings.js
 * Handles post-session peer ratings (1 to 5 stars + optional comment).
 */

const express = require('express');
const db = require('../db');
const authMiddleware = require('../middleware/auth');
const { createNotification } = require('../utils/notify');

const router = express.Router();
router.use(authMiddleware);

/**
 * POST /api/ratings
 * Allows each participant of a COMPLETED session to rate the other participant once.
 * Body: { session_id, stars (1..5), comment }
 */
router.post('/', (req, res) => {
  try {
    const raterId = req.user.id;
    const sessionId = Number(req.body.session_id);
    const stars = Number(req.body.stars);
    const comment = typeof req.body.comment === 'string' ? req.body.comment.trim() : '';

    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      return res.status(400).json({ error: 'Valid session_id is required.' });
    }
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
      return res.status(400).json({ error: 'Rating stars must be an integer from 1 to 5.' });
    }
    if (comment.length > 500) {
      return res.status(400).json({ error: 'Comment must be 500 characters or fewer.' });
    }

    const session = db.prepare('SELECT * FROM sessions WHERE id = ?').get(sessionId);
    if (!session) {
      return res.status(404).json({ error: 'Session not found.' });
    }
    if (session.teacher_id !== raterId && session.learner_id !== raterId) {
      return res.status(403).json({ error: 'Access denied: you did not participate in this session.' });
    }
    if (session.status !== 'completed') {
      return res.status(400).json({ error: 'You can only rate a completed session.' });
    }

    const rateeId = raterId === session.teacher_id ? session.learner_id : session.teacher_id;

    const existing = db
      .prepare('SELECT id FROM ratings WHERE session_id = ? AND rater_id = ?')
      .get(sessionId, raterId);

    if (existing) {
      return res.status(409).json({ error: 'You have already rated this session.' });
    }

    const info = db
      .prepare(
        `INSERT INTO ratings (session_id, rater_id, ratee_id, stars, comment)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(sessionId, raterId, rateeId, stars, comment || null);

    const rating = db.prepare('SELECT * FROM ratings WHERE id = ?').get(info.lastInsertRowid);
    const io = req.app.get('io');
    createNotification(
      io,
      rateeId,
      `${req.user.name} rated your session ${stars}/5 stars.`,
      `/profile.html?id=${rateeId}`
    );
    return res.status(201).json({ rating });
  } catch (err) {
    if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({ error: 'You have already rated this session.' });
    }
    console.error('POST /api/ratings error:', err);
    return res.status(500).json({ error: 'Failed to submit rating.' });
  }
});

module.exports = router;
