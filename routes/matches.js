/**
 * routes/matches.js
 * Handles peer match requests (create, list by tab, accept/decline)
 * and live chat messages for accepted matches.
 */

const express = require('express');
const db = require('../db');
const authMiddleware = require('../middleware/auth');
const { createNotification } = require('../utils/notify');

const router = express.Router();
const MAX_REQUESTS_PER_DAY = 20;
const MAX_MESSAGE_LENGTH = 1000;

router.use(authMiddleware);

/**
 * POST /api/matches
 * Sends a skill exchange match request from logged-in user U to partner V.
 * Body: { partner_id, skill_requested_id, skill_offered_id (optional) }
 */
router.post('/', (req, res) => {
  try {
    const requesterId = req.user.id;
    const partnerId = Number(req.body.partner_id);
    const skillRequestedId = Number(req.body.skill_requested_id);
    const skillOfferedId =
      req.body.skill_offered_id !== null &&
      req.body.skill_offered_id !== undefined &&
      req.body.skill_offered_id !== ''
        ? Number(req.body.skill_offered_id)
        : null;

    if (!Number.isInteger(partnerId) || partnerId <= 0) {
      return res.status(400).json({ error: 'Valid partner_id is required.' });
    }
    if (partnerId === requesterId) {
      return res.status(400).json({ error: 'You cannot send a match request to yourself.' });
    }
    if (!Number.isInteger(skillRequestedId) || skillRequestedId <= 0) {
      return res.status(400).json({ error: 'Valid skill_requested_id is required.' });
    }
    if (skillOfferedId !== null && (!Number.isInteger(skillOfferedId) || skillOfferedId <= 0)) {
      return res.status(400).json({ error: 'Invalid skill_offered_id.' });
    }

    // Enforce max 20 match requests per user per day
    const dailyCountRow = db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM matches
         WHERE requester_id = ? AND date(created_at) = date('now')`
      )
      .get(requesterId);

    if (dailyCountRow && dailyCountRow.cnt >= MAX_REQUESTS_PER_DAY) {
      return res.status(429).json({
        error: 'Daily limit reached: you can send at most 20 match requests per day.',
      });
    }

    // Verify partner exists, is a student, and is not blocked
    const partner = db
      .prepare('SELECT id, name, role, is_blocked FROM users WHERE id = ?')
      .get(partnerId);

    if (!partner || partner.role !== 'student') {
      return res.status(404).json({ error: 'Target student not found.' });
    }
    if (partner.is_blocked) {
      return res.status(400).json({ error: 'This student account is currently unavailable.' });
    }

    // Validate partner V really teaches skill_requested_id
    const partnerTeaches = db
      .prepare(
        `SELECT us.id, s.name AS skill_name
         FROM user_skills us
         JOIN skills s ON s.id = us.skill_id
         WHERE us.user_id = ? AND us.skill_id = ? AND us.type = 'teach'`
      )
      .get(partnerId, skillRequestedId);

    if (!partnerTeaches) {
      return res.status(400).json({
        error: 'Selected partner does not teach the requested skill.',
      });
    }

    // If skill_offered_id is provided, validate requester U really teaches it
    if (skillOfferedId !== null) {
      const requesterTeaches = db
        .prepare(
          `SELECT id FROM user_skills
           WHERE user_id = ? AND skill_id = ? AND type = 'teach'`
        )
        .get(requesterId, skillOfferedId);

      if (!requesterTeaches) {
        return res.status(400).json({
          error: 'You can only offer a skill that is in your "I can teach" list.',
        });
      }
    }

    // Check if a match row already exists for (requester, partner, skill_requested)
    const existing = db
      .prepare(
        `SELECT id, status FROM matches
         WHERE requester_id = ? AND partner_id = ? AND skill_requested_id = ?`
      )
      .get(requesterId, partnerId, skillRequestedId);

    let matchId;
    if (existing) {
      if (existing.status === 'pending' || existing.status === 'accepted') {
        return res.status(409).json({
          error: `A ${existing.status} match already exists for this skill with ${partner.name}.`,
        });
      }
      // Re-open previously declined request cleanly
      db.prepare(
        `UPDATE matches
         SET skill_offered_id = ?, status = 'pending', created_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      ).run(skillOfferedId, existing.id);
      matchId = existing.id;
    } else {
      const info = db
        .prepare(
          `INSERT INTO matches (requester_id, partner_id, skill_requested_id, skill_offered_id, status)
           VALUES (?, ?, ?, ?, 'pending')`
        )
        .run(requesterId, partnerId, skillRequestedId, skillOfferedId);
      matchId = info.lastInsertRowid;
    }

    const createdMatch = db
      .prepare(
        `SELECT m.*, sr.name AS skill_requested_name, so.name AS skill_offered_name
         FROM matches m
         JOIN skills sr ON sr.id = m.skill_requested_id
         LEFT JOIN skills so ON so.id = m.skill_offered_id
         WHERE m.id = ?`
      )
      .get(matchId);

    // Emit live match_request event and persist notification for the recipient partner
    const io = req.app.get('io');
    const reqMsg = `${req.user.name} sent you a match request for ${createdMatch.skill_requested_name}.`;
    if (io) {
      io.to(`user_${partnerId}`).emit('match_request', {
        match_id: createdMatch.id,
        requester_id: requesterId,
        requester_name: req.user.name,
        skill_requested_name: createdMatch.skill_requested_name,
        message: reqMsg,
      });
    }
    createNotification(io, partnerId, reqMsg, '/matches.html?tab=incoming');

    return res.status(201).json({ match: createdMatch });
  } catch (err) {
    if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({ error: 'Match request already exists for this skill.' });
    }
    console.error('POST /api/matches error:', err);
    return res.status(500).json({ error: 'Failed to create match request.' });
  }
});

/**
 * GET /api/matches?tab=incoming|outgoing|accepted
 * Returns the authenticated user's matches filtered by tab (never exposes email).
 */
router.get('/', (req, res) => {
  try {
    const userId = req.user.id;
    const tab = (req.query.tab || 'incoming').toLowerCase();

    let whereClause;
    if (tab === 'incoming') {
      whereClause = "m.partner_id = ? AND m.status = 'pending'";
    } else if (tab === 'outgoing') {
      whereClause = "m.requester_id = ? AND m.status = 'pending'";
    } else if (tab === 'accepted') {
      whereClause = "(m.requester_id = ? OR m.partner_id = ?) AND m.status = 'accepted'";
    } else {
      return res.status(400).json({ error: 'Invalid tab. Use incoming, outgoing, or accepted.' });
    }

    const sql = `
      SELECT
        m.id,
        m.requester_id,
        m.partner_id,
        m.skill_requested_id,
        m.skill_offered_id,
        m.status,
        m.created_at,
        sr.name AS skill_requested_name,
        so.name AS skill_offered_name,
        req_u.name AS requester_name,
        req_u.department AS requester_department,
        req_u.year AS requester_year,
        part_u.name AS partner_name,
        part_u.department AS partner_department,
        part_u.year AS partner_year
      FROM matches m
      JOIN skills sr ON sr.id = m.skill_requested_id
      LEFT JOIN skills so ON so.id = m.skill_offered_id
      JOIN users req_u ON req_u.id = m.requester_id
      JOIN users part_u ON part_u.id = m.partner_id
      WHERE ${whereClause}
      ORDER BY m.created_at DESC, m.id DESC
    `;

    const rows =
      tab === 'accepted'
        ? db.prepare(sql).all(userId, userId)
        : db.prepare(sql).all(userId);

    const matches = rows.map((r) => {
      const iAmRequester = r.requester_id === userId;
      return {
        id: r.id,
        requester_id: r.requester_id,
        partner_id: r.partner_id,
        skill_requested_id: r.skill_requested_id,
        skill_requested_name: r.skill_requested_name,
        skill_offered_id: r.skill_offered_id,
        skill_offered_name: r.skill_offered_name,
        status: r.status,
        created_at: r.created_at,
        direction: iAmRequester ? 'outgoing' : 'incoming',
        other_user_id: iAmRequester ? r.partner_id : r.requester_id,
        other_user_name: iAmRequester ? r.partner_name : r.requester_name,
        other_user_department: iAmRequester ? r.partner_department : r.requester_department,
        other_user_year: iAmRequester ? r.partner_year : r.requester_year,
      };
    });

    return res.json({ matches });
  } catch (err) {
    console.error('GET /api/matches error:', err);
    return res.status(500).json({ error: 'Failed to load matches.' });
  }
});

/**
 * PATCH /api/matches/:id/respond
 * Allows the recipient (partner_id) to accept or decline a pending match request.
 * Body: { action: "accept" | "decline" }
 */
router.patch('/:id/respond', (req, res) => {
  try {
    const matchId = Number(req.params.id);
    const action = typeof req.body.action === 'string' ? req.body.action.trim().toLowerCase() : '';

    if (!Number.isInteger(matchId) || matchId <= 0) {
      return res.status(400).json({ error: 'Invalid match ID.' });
    }
    if (action !== 'accept' && action !== 'decline') {
      return res.status(400).json({ error: 'Action must be "accept" or "decline".' });
    }

    const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
    if (!match) {
      return res.status(404).json({ error: 'Match request not found.' });
    }
    if (match.partner_id !== req.user.id) {
      return res.status(403).json({ error: 'Only the recipient can respond to this match request.' });
    }
    if (match.status !== 'pending') {
      return res.status(400).json({ error: `Match request has already been ${match.status}.` });
    }

    const newStatus = action === 'accept' ? 'accepted' : 'declined';
    db.prepare('UPDATE matches SET status = ? WHERE id = ?').run(newStatus, matchId);

    const updated = db
      .prepare(
        `SELECT m.*, sr.name AS skill_requested_name
         FROM matches m
         JOIN skills sr ON sr.id = m.skill_requested_id
         WHERE m.id = ?`
      )
      .get(matchId);

    // Emit live match_update event and persist notification for the original requester
    const io = req.app.get('io');
    const updateMsg = `${req.user.name} ${newStatus} your match request for ${updated.skill_requested_name}.`;
    if (io) {
      io.to(`user_${match.requester_id}`).emit('match_update', {
        match_id: updated.id,
        status: newStatus,
        partner_id: req.user.id,
        partner_name: req.user.name,
        message: updateMsg,
      });
    }
    createNotification(
      io,
      match.requester_id,
      updateMsg,
      newStatus === 'accepted' ? `/chat.html?match=${updated.id}` : '/matches.html?tab=outgoing'
    );

    return res.json({ match: updated });
  } catch (err) {
    console.error('PATCH /api/matches/:id/respond error:', err);
    return res.status(500).json({ error: 'Failed to respond to match request.' });
  }
});

/**
 * Helper to verify that the logged-in user belongs to an ACCEPTED match.
 */
function verifyAcceptedMatchMember(matchId, userId) {
  const match = db
    .prepare(
      `SELECT
         m.*,
         sr.name AS skill_requested_name,
         so.name AS skill_offered_name,
         req_u.name AS requester_name,
         part_u.name AS partner_name
       FROM matches m
       JOIN skills sr ON sr.id = m.skill_requested_id
       LEFT JOIN skills so ON so.id = m.skill_offered_id
       JOIN users req_u ON req_u.id = m.requester_id
       JOIN users part_u ON part_u.id = m.partner_id
       WHERE m.id = ?`
    )
    .get(matchId);

  if (!match) {
    return { errorStatus: 404, error: 'Match not found.' };
  }
  if (match.requester_id !== userId && match.partner_id !== userId) {
    return { errorStatus: 403, error: 'Access denied: you are not a participant of this match.' };
  }
  if (match.status !== 'accepted') {
    return { errorStatus: 403, error: 'Chat is only available for accepted matches.' };
  }

  return { match };
}

/**
 * GET /api/matches/:id/messages
 * Returns chat message history for an accepted match (participants only).
 */
router.get('/:id/messages', (req, res) => {
  try {
    const matchId = Number(req.params.id);
    if (!Number.isInteger(matchId) || matchId <= 0) {
      return res.status(400).json({ error: 'Invalid match ID.' });
    }

    const check = verifyAcceptedMatchMember(matchId, req.user.id);
    if (check.error) {
      return res.status(check.errorStatus).json({ error: check.error });
    }

    const { match } = check;
    const iAmRequester = match.requester_id === req.user.id;

    const messages = db
      .prepare(
        `SELECT msg.id, msg.match_id, msg.sender_id, u.name AS sender_name, msg.body, msg.created_at
         FROM messages msg
         JOIN users u ON u.id = msg.sender_id
         WHERE msg.match_id = ?
         ORDER BY msg.id ASC`
      )
      .all(matchId);

    return res.json({
      match: {
        id: match.id,
        requester_id: match.requester_id,
        partner_id: match.partner_id,
        requester_name: match.requester_name,
        partner_name: match.partner_name,
        other_user_id: iAmRequester ? match.partner_id : match.requester_id,
        other_user_name: iAmRequester ? match.partner_name : match.requester_name,
        skill_requested_id: match.skill_requested_id,
        skill_requested_name: match.skill_requested_name,
        skill_offered_id: match.skill_offered_id,
        skill_offered_name: match.skill_offered_name,
      },
      messages,
    });
  } catch (err) {
    console.error('GET /api/matches/:id/messages error:', err);
    return res.status(500).json({ error: 'Failed to load messages.' });
  }
});

/**
 * POST /api/matches/:id/messages
 * Saves a chat message (max 1000 chars) and broadcasts it via Socket.IO to room "match_<id>".
 */
router.post('/:id/messages', (req, res) => {
  try {
    const matchId = Number(req.params.id);
    if (!Number.isInteger(matchId) || matchId <= 0) {
      return res.status(400).json({ error: 'Invalid match ID.' });
    }

    const check = verifyAcceptedMatchMember(matchId, req.user.id);
    if (check.error) {
      return res.status(check.errorStatus).json({ error: check.error });
    }

    const body = typeof req.body.body === 'string' ? req.body.body.trim() : '';
    if (!body) {
      return res.status(400).json({ error: 'Message cannot be empty.' });
    }
    if (body.length > MAX_MESSAGE_LENGTH) {
      return res.status(400).json({
        error: `Message cannot exceed ${MAX_MESSAGE_LENGTH} characters.`,
      });
    }

    const info = db
      .prepare('INSERT INTO messages (match_id, sender_id, body) VALUES (?, ?, ?)')
      .run(matchId, req.user.id, body);

    const savedMessage = db
      .prepare(
        `SELECT msg.id, msg.match_id, msg.sender_id, u.name AS sender_name, msg.body, msg.created_at
         FROM messages msg
         JOIN users u ON u.id = msg.sender_id
         WHERE msg.id = ?`
      )
      .get(info.lastInsertRowid);

    // Broadcast live chat_message to both participants in room match_<id>
    const io = req.app.get('io');
    if (io) {
      io.to(`match_${matchId}`).emit('chat_message', savedMessage);
    }

    return res.status(201).json({ message: savedMessage });
  } catch (err) {
    console.error('POST /api/matches/:id/messages error:', err);
    return res.status(500).json({ error: 'Failed to send message.' });
  }
});

module.exports = router;
