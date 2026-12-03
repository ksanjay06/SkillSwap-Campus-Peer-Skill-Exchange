/**
 * routes/sessions.js
 * Manages skill-exchange session proposals, confirmations, cancellations, and completions.
 */

const express = require('express');
const db = require('../db');
const authMiddleware = require('../middleware/auth');
const { createNotification } = require('../utils/notify');

const router = express.Router();
const VALID_MODES = new Set(['in_person', 'online']);

router.use(authMiddleware);

/**
 * Helper to fetch a fully joined session object (without exposing user emails).
 */
function getSessionWithDetails(sessionId, currentUserId) {
  const row = db
    .prepare(
      `SELECT
         s.*,
         sk.name AS skill_name,
         t.name AS teacher_name,
         l.name AS learner_name,
         p.name AS proposed_by_name,
         r.stars AS my_rating_stars,
         r.comment AS my_rating_comment
       FROM sessions s
       JOIN skills sk ON sk.id = s.skill_id
       JOIN users t ON t.id = s.teacher_id
       JOIN users l ON l.id = s.learner_id
       JOIN users p ON p.id = s.proposed_by
       LEFT JOIN ratings r ON r.session_id = s.id AND r.rater_id = ?
       WHERE s.id = ?`
    )
    .get(currentUserId, sessionId);

  return row;
}

/**
 * POST /api/sessions
 * Proposes a new session within an accepted match.
 * Body: { match_id, skill_id, teacher_id, scheduled_at, mode, location }
 */
router.post('/', (req, res) => {
  try {
    const userId = req.user.id;
    const matchId = Number(req.body.match_id);
    const skillId = Number(req.body.skill_id);
    const teacherId = Number(req.body.teacher_id);
    const scheduledAt = typeof req.body.scheduled_at === 'string' ? req.body.scheduled_at.trim() : '';
    const mode = typeof req.body.mode === 'string' ? req.body.mode.trim().toLowerCase() : '';
    const location = typeof req.body.location === 'string' ? req.body.location.trim() : '';

    if (!Number.isInteger(matchId) || matchId <= 0) {
      return res.status(400).json({ error: 'Valid match_id is required.' });
    }
    if (!Number.isInteger(skillId) || skillId <= 0) {
      return res.status(400).json({ error: 'Valid skill_id is required.' });
    }
    if (!Number.isInteger(teacherId) || teacherId <= 0) {
      return res.status(400).json({ error: 'Valid teacher_id is required.' });
    }
    if (!scheduledAt || Number.isNaN(Date.parse(scheduledAt))) {
      return res.status(400).json({ error: 'Valid scheduled_at date and time is required.' });
    }
    if (!VALID_MODES.has(mode)) {
      return res.status(400).json({ error: 'Mode must be either "in_person" or "online".' });
    }
    if (!location) {
      return res.status(400).json({ error: 'Location or meeting link is required.' });
    }
    if (location.length > 250) {
      return res.status(400).json({ error: 'Location must be 250 characters or fewer.' });
    }

    // Verify match exists, is accepted, and current user is one of the 2 participants
    const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
    if (!match) {
      return res.status(404).json({ error: 'Match not found.' });
    }
    if (match.requester_id !== userId && match.partner_id !== userId) {
      return res.status(403).json({ error: 'Access denied: you are not part of this match.' });
    }
    if (match.status !== 'accepted') {
      return res.status(400).json({ error: 'Sessions can only be proposed for accepted matches.' });
    }

    // Verify teacherId is one of the two participants and assign learnerId to the other
    if (teacherId !== match.requester_id && teacherId !== match.partner_id) {
      return res.status(400).json({ error: 'Teacher must be one of the matched students.' });
    }
    const learnerId = teacherId === match.requester_id ? match.partner_id : match.requester_id;
    const otherUserId = userId === match.requester_id ? match.partner_id : match.requester_id;

    // Verify skill exists
    const skill = db.prepare('SELECT id, name FROM skills WHERE id = ?').get(skillId);
    if (!skill) {
      return res.status(404).json({ error: 'Selected skill does not exist.' });
    }

    const info = db
      .prepare(
        `INSERT INTO sessions (match_id, proposed_by, teacher_id, learner_id, skill_id, scheduled_at, mode, location, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'proposed')`
      )
      .run(matchId, userId, teacherId, learnerId, skillId, scheduledAt, mode, location);

    const session = getSessionWithDetails(info.lastInsertRowid, userId);

    const io = req.app.get('io');
    const msg = `${req.user.name} proposed a ${skill.name} session.`;
    if (io) {
      io.to(`user_${otherUserId}`).emit('session_update', {
        session_id: session.id,
        match_id: matchId,
        status: 'proposed',
        message: msg,
      });
    }
    createNotification(io, otherUserId, msg, '/sessions.html');

    return res.status(201).json({ session });
  } catch (err) {
    console.error('POST /api/sessions error:', err);
    return res.status(500).json({ error: 'Failed to propose session.' });
  }
});

/**
 * GET /api/sessions
 * Lists all sessions involving the logged-in user (optionally filtered by ?match_id=).
 */
router.get('/', (req, res) => {
  try {
    const userId = req.user.id;
    const matchId = req.query.match_id ? Number(req.query.match_id) : null;

    let sql = `
      SELECT
        s.*,
        sk.name AS skill_name,
        t.name AS teacher_name,
        l.name AS learner_name,
        p.name AS proposed_by_name,
        r.stars AS my_rating_stars,
        r.comment AS my_rating_comment
      FROM sessions s
      JOIN skills sk ON sk.id = s.skill_id
      JOIN users t ON t.id = s.teacher_id
      JOIN users l ON l.id = s.learner_id
      JOIN users p ON p.id = s.proposed_by
      LEFT JOIN ratings r ON r.session_id = s.id AND r.rater_id = ?
      WHERE (s.teacher_id = ? OR s.learner_id = ?)
    `;
    const params = [userId, userId, userId];

    if (matchId && Number.isInteger(matchId) && matchId > 0) {
      sql += ' AND s.match_id = ?';
      params.push(matchId);
    }

    sql += ' ORDER BY s.scheduled_at DESC, s.id DESC';

    const sessions = db.prepare(sql).all(...params);
    return res.json({ sessions });
  } catch (err) {
    console.error('GET /api/sessions error:', err);
    return res.status(500).json({ error: 'Failed to load sessions.' });
  }
});

/**
 * PATCH /api/sessions/:id/respond
 * The other student confirms or declines a proposed session.
 * Body: { action: "confirm" | "decline" }
 */
router.patch('/:id/respond', (req, res) => {
  try {
    const sessionId = Number(req.params.id);
    const action = typeof req.body.action === 'string' ? req.body.action.trim().toLowerCase() : '';

    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      return res.status(400).json({ error: 'Invalid session ID.' });
    }
    if (action !== 'confirm' && action !== 'decline') {
      return res.status(400).json({ error: 'Action must be "confirm" or "decline".' });
    }

    const session = db.prepare('SELECT * FROM sessions WHERE id = ?').get(sessionId);
    if (!session) {
      return res.status(404).json({ error: 'Session not found.' });
    }
    if (session.teacher_id !== req.user.id && session.learner_id !== req.user.id) {
      return res.status(403).json({ error: 'Access denied.' });
    }
    if (session.proposed_by === req.user.id) {
      return res.status(403).json({ error: 'Only the other student can confirm or decline this proposal.' });
    }
    if (session.status !== 'proposed') {
      return res.status(400).json({ error: `Session is already ${session.status}.` });
    }

    const newStatus = action === 'confirm' ? 'confirmed' : 'declined';
    db.prepare('UPDATE sessions SET status = ? WHERE id = ?').run(newStatus, sessionId);

    const updated = getSessionWithDetails(sessionId, req.user.id);
    const otherUserId =
      req.user.id === session.teacher_id ? session.learner_id : session.teacher_id;

    const io = req.app.get('io');
    const msg = `${req.user.name} ${newStatus} your ${updated.skill_name} session.`;
    if (io) {
      io.to(`user_${otherUserId}`).emit('session_update', {
        session_id: sessionId,
        match_id: session.match_id,
        status: newStatus,
        message: msg,
      });
    }
    createNotification(io, otherUserId, msg, '/sessions.html');

    return res.json({ session: updated });
  } catch (err) {
    console.error('PATCH /api/sessions/:id/respond error:', err);
    return res.status(500).json({ error: 'Failed to respond to session.' });
  }
});

/**
 * PATCH /api/sessions/:id/cancel
 * Either participant can cancel a proposed or confirmed session.
 */
router.patch('/:id/cancel', (req, res) => {
  try {
    const sessionId = Number(req.params.id);
    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      return res.status(400).json({ error: 'Invalid session ID.' });
    }

    const session = db.prepare('SELECT * FROM sessions WHERE id = ?').get(sessionId);
    if (!session) {
      return res.status(404).json({ error: 'Session not found.' });
    }
    if (session.teacher_id !== req.user.id && session.learner_id !== req.user.id) {
      return res.status(403).json({ error: 'Access denied.' });
    }
    if (session.status !== 'proposed' && session.status !== 'confirmed') {
      return res.status(400).json({ error: `Cannot cancel a ${session.status} session.` });
    }

    db.prepare("UPDATE sessions SET status = 'cancelled' WHERE id = ?").run(sessionId);
    const updated = getSessionWithDetails(sessionId, req.user.id);
    const otherUserId =
      req.user.id === session.teacher_id ? session.learner_id : session.teacher_id;

    const io = req.app.get('io');
    const msg = `${req.user.name} cancelled the ${updated.skill_name} session.`;
    if (io) {
      io.to(`user_${otherUserId}`).emit('session_update', {
        session_id: sessionId,
        match_id: session.match_id,
        status: 'cancelled',
        message: msg,
      });
    }
    createNotification(io, otherUserId, msg, '/sessions.html');

    return res.json({ session: updated });
  } catch (err) {
    console.error('PATCH /api/sessions/:id/cancel error:', err);
    return res.status(500).json({ error: 'Failed to cancel session.' });
  }
});

/**
 * PATCH /api/sessions/:id/complete
 * Either participant can mark a CONFIRMED session as completed (no time restriction for demo ease).
 */
router.patch('/:id/complete', (req, res) => {
  try {
    const sessionId = Number(req.params.id);
    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      return res.status(400).json({ error: 'Invalid session ID.' });
    }

    const session = db.prepare('SELECT * FROM sessions WHERE id = ?').get(sessionId);
    if (!session) {
      return res.status(404).json({ error: 'Session not found.' });
    }
    if (session.teacher_id !== req.user.id && session.learner_id !== req.user.id) {
      return res.status(403).json({ error: 'Access denied.' });
    }
    if (session.status !== 'confirmed') {
      return res.status(400).json({ error: 'Only confirmed sessions can be marked completed.' });
    }

    db.prepare("UPDATE sessions SET status = 'completed' WHERE id = ?").run(sessionId);
    const updated = getSessionWithDetails(sessionId, req.user.id);
    const otherUserId =
      req.user.id === session.teacher_id ? session.learner_id : session.teacher_id;

    const io = req.app.get('io');
    const msg = `${req.user.name} marked the ${updated.skill_name} session as completed. You can now rate each other!`;
    if (io) {
      io.to(`user_${otherUserId}`).emit('session_update', {
        session_id: sessionId,
        match_id: session.match_id,
        status: 'completed',
        message: msg,
      });
    }
    createNotification(io, otherUserId, msg, '/sessions.html');

    return res.json({ session: updated });
  } catch (err) {
    console.error('PATCH /api/sessions/:id/complete error:', err);
    return res.status(500).json({ error: 'Failed to complete session.' });
  }
});

module.exports = router;
