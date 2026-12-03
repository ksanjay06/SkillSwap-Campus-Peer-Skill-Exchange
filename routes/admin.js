/**
 * routes/admin.js
 * Admin-only endpoints for analytics charts, user moderation (block/unblock),
 * and managing the master skills catalog.
 */

const express = require('express');
const db = require('../db');
const authMiddleware = require('../middleware/auth');
const requireRole = require('../middleware/role');

const router = express.Router();

// Protect every /api/admin/* route with JWT auth + admin role check
router.use(authMiddleware, requireRole('admin'));

/**
 * GET /api/admin/stats
 * Returns platform summary metrics and datasets for the 4 admin Chart.js charts.
 */
router.get('/stats', (req, res) => {
  try {
    const summary = {
      total_students: db
        .prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'student'")
        .get().cnt,
      blocked_users: db
        .prepare('SELECT COUNT(*) AS cnt FROM users WHERE is_blocked = 1')
        .get().cnt,
      total_skills: db.prepare('SELECT COUNT(*) AS cnt FROM skills').get().cnt,
      accepted_matches: db
        .prepare("SELECT COUNT(*) AS cnt FROM matches WHERE status = 'accepted'")
        .get().cnt,
      completed_sessions: db
        .prepare("SELECT COUNT(*) AS cnt FROM sessions WHERE status = 'completed'")
        .get().cnt,
    };

    // 1. Top 10 most taught skills
    const top_taught = db
      .prepare(
        `SELECT s.name, COUNT(us.id) AS count
         FROM skills s
         JOIN user_skills us ON us.skill_id = s.id AND us.type = 'teach'
         GROUP BY s.id
         ORDER BY count DESC, s.name ASC
         LIMIT 10`
      )
      .all();

    // 2. Top 10 most wanted skills
    const top_wanted = db
      .prepare(
        `SELECT s.name, COUNT(us.id) AS count
         FROM skills s
         JOIN user_skills us ON us.skill_id = s.id AND us.type = 'learn'
         GROUP BY s.id
         ORDER BY count DESC, s.name ASC
         LIMIT 10`
      )
      .all();

    // 3. Sessions completed per week (last 6 weeks, filling empty weeks with 0)
    const rawWeeks = db
      .prepare(
        `SELECT
           strftime('%Y-%W', COALESCE(scheduled_at, created_at)) AS week_key,
           COUNT(*) AS count
         FROM sessions
         WHERE status = 'completed'
           AND datetime(COALESCE(scheduled_at, created_at)) >= datetime('now', '-42 days')
         GROUP BY week_key`
      )
      .all();

    const weekCountMap = new Map(rawWeeks.map((r) => [r.week_key, r.count]));
    const sessions_per_week = [];
    for (let i = 5; i >= 0; i--) {
      const row = db
        .prepare(
          `SELECT
             strftime('%Y-%W', datetime('now', ?)) AS week_key,
             strftime('%m/%d', datetime('now', ?, 'weekday 0', '-6 days')) AS week_label`
        )
        .get(`-${i * 7} days`, `-${i * 7} days`);
      sessions_per_week.push({
        week_label: row.week_label || row.week_key,
        count: weekCountMap.get(row.week_key) || 0,
      });
    }

    // 4. Top-rated teachers (ordered by average rating, then rating count)
    const top_teachers = db
      .prepare(
        `SELECT
           u.id,
           u.name,
           u.department,
           ROUND(AVG(r.stars), 2) AS avg_rating,
           COUNT(r.id) AS rating_count
         FROM ratings r
         JOIN users u ON u.id = r.ratee_id
         WHERE u.role = 'student'
         GROUP BY u.id
         ORDER BY avg_rating DESC, rating_count DESC
         LIMIT 10`
      )
      .all();

    return res.json({
      summary,
      top_taught,
      top_wanted,
      sessions_per_week,
      top_teachers,
    });
  } catch (err) {
    console.error('GET /api/admin/stats error:', err);
    return res.status(500).json({ error: 'Failed to load admin statistics.' });
  }
});

/**
 * GET /api/admin/users
 * Lists all registered users (without password_hash).
 */
router.get('/users', (req, res) => {
  try {
    const users = db
      .prepare(
        `SELECT id, name, email, department, year, role, is_blocked, created_at
         FROM users
         ORDER BY role ASC, id DESC`
      )
      .all();
    return res.json({ users });
  } catch (err) {
    console.error('GET /api/admin/users error:', err);
    return res.status(500).json({ error: 'Failed to load users.' });
  }
});

/**
 * PATCH /api/admin/users/:id/block
 * Toggles a user's is_blocked flag (0 <-> 1).
 */
router.patch('/users/:id/block', (req, res) => {
  try {
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      return res.status(400).json({ error: 'Invalid user ID.' });
    }
    if (targetId === req.user.id) {
      return res.status(400).json({ error: 'You cannot block your own admin account.' });
    }

    const user = db
      .prepare('SELECT id, name, email, role, is_blocked FROM users WHERE id = ?')
      .get(targetId);

    if (!user) {
      return res.status(404).json({ error: 'User not found.' });
    }
    if (user.role === 'admin') {
      return res.status(400).json({ error: 'Cannot block an admin account.' });
    }

    const nextBlocked = user.is_blocked ? 0 : 1;
    db.prepare('UPDATE users SET is_blocked = ? WHERE id = ?').run(nextBlocked, targetId);

    const updated = db
      .prepare(
        'SELECT id, name, email, department, year, role, is_blocked, created_at FROM users WHERE id = ?'
      )
      .get(targetId);

    return res.json({ user: updated });
  } catch (err) {
    console.error('PATCH /api/admin/users/:id/block error:', err);
    return res.status(500).json({ error: 'Failed to update user block status.' });
  }
});

/**
 * POST /api/admin/skills
 * Adds a new skill to the master skills catalog.
 */
router.post('/skills', (req, res) => {
  try {
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    const category = typeof req.body.category === 'string' ? req.body.category.trim() : '';

    if (!name || !category) {
      return res.status(400).json({ error: 'Skill name and category are required.' });
    }

    const existing = db
      .prepare('SELECT id FROM skills WHERE LOWER(name) = LOWER(?)')
      .get(name);
    if (existing) {
      return res.status(409).json({ error: 'A skill with this name already exists.' });
    }

    const info = db
      .prepare('INSERT INTO skills (name, category) VALUES (?, ?)')
      .run(name, category);

    const skill = db.prepare('SELECT id, name, category FROM skills WHERE id = ?').get(info.lastInsertRowid);
    return res.status(201).json({ skill });
  } catch (err) {
    if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({ error: 'A skill with this name already exists.' });
    }
    console.error('POST /api/admin/skills error:', err);
    return res.status(500).json({ error: 'Failed to add skill.' });
  }
});

/**
 * DELETE /api/admin/skills/:id
 * Deletes a skill ONLY if it is unused in user_skills, matches, and sessions.
 */
router.delete('/skills/:id', (req, res) => {
  try {
    const skillId = Number(req.params.id);
    if (!Number.isInteger(skillId) || skillId <= 0) {
      return res.status(400).json({ error: 'Invalid skill ID.' });
    }

    const skill = db.prepare('SELECT id, name FROM skills WHERE id = ?').get(skillId);
    if (!skill) {
      return res.status(404).json({ error: 'Skill not found.' });
    }

    const usedInUserSkills = db
      .prepare('SELECT 1 FROM user_skills WHERE skill_id = ? LIMIT 1')
      .get(skillId);
    const usedInMatches = db
      .prepare(
        'SELECT 1 FROM matches WHERE skill_requested_id = ? OR skill_offered_id = ? LIMIT 1'
      )
      .get(skillId, skillId);
    const usedInSessions = db
      .prepare('SELECT 1 FROM sessions WHERE skill_id = ? LIMIT 1')
      .get(skillId);

    if (usedInUserSkills || usedInMatches || usedInSessions) {
      return res.status(409).json({
        error: `Cannot delete "${skill.name}" because it is already referenced by students, matches, or sessions.`,
      });
    }

    db.prepare('DELETE FROM skills WHERE id = ?').run(skillId);
    return res.json({ message: `Skill "${skill.name}" deleted.` });
  } catch (err) {
    console.error('DELETE /api/admin/skills/:id error:', err);
    return res.status(500).json({ error: 'Failed to delete skill.' });
  }
});

module.exports = router;
