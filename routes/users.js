/**
 * routes/users.js
 * Public student profile view (no email exposed) and self-profile update.
 */

const express = require('express');
const db = require('../db');
const authMiddleware = require('../middleware/auth');

const router = express.Router();
router.use(authMiddleware);

/**
 * PUT /api/users/me
 * Allows the logged-in user to update their own name, department, year, and bio.
 */
router.put('/me', (req, res) => {
  try {
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    const department = typeof req.body.department === 'string' ? req.body.department.trim() : '';
    const yearNum = Number(req.body.year);
    const bio = typeof req.body.bio === 'string' ? req.body.bio.trim() : '';

    if (!name) {
      return res.status(400).json({ error: 'Name is required.' });
    }
    if (!department) {
      return res.status(400).json({ error: 'Department is required.' });
    }
    if (!Number.isInteger(yearNum) || yearNum < 1 || yearNum > 4) {
      return res.status(400).json({ error: 'Year of study must be between 1 and 4.' });
    }
    if (bio.length > 500) {
      return res.status(400).json({ error: 'Bio must be 500 characters or fewer.' });
    }

    db.prepare(
      'UPDATE users SET name = ?, department = ?, year = ?, bio = ? WHERE id = ?'
    ).run(name, department, yearNum, bio || null, req.user.id);

    const updated = db
      .prepare(
        'SELECT id, name, email, department, year, bio, role, is_blocked, created_at FROM users WHERE id = ?'
      )
      .get(req.user.id);

    return res.json({ user: updated });
  } catch (err) {
    console.error('PUT /api/users/me error:', err);
    return res.status(500).json({ error: 'Failed to update profile.' });
  }
});

/**
 * GET /api/users/:id
 * Returns public profile info, teach/learn skills, average rating, and recent reviews.
 * Never exposes email or password_hash.
 */
router.get('/:id', (req, res) => {
  try {
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      return res.status(400).json({ error: 'Invalid user ID.' });
    }

    const user = db
      .prepare(
        `SELECT id, name, department, year, bio, role, is_blocked, created_at
         FROM users
         WHERE id = ?`
      )
      .get(targetId);

    if (!user) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const skills = db
      .prepare(
        `SELECT us.id, us.skill_id, s.name, s.category, us.type, us.level
         FROM user_skills us
         JOIN skills s ON s.id = us.skill_id
         WHERE us.user_id = ?
         ORDER BY s.name ASC`
      )
      .all(targetId);

    const teach = skills.filter((s) => s.type === 'teach');
    const learn = skills.filter((s) => s.type === 'learn');

    const ratingStats = db
      .prepare(
        `SELECT ROUND(AVG(stars), 2) AS avg_rating, COUNT(*) AS rating_count
         FROM ratings
         WHERE ratee_id = ?`
      )
      .get(targetId);

    const reviews = db
      .prepare(
        `SELECT
           r.id,
           r.stars,
           r.comment,
           r.created_at,
           u.id AS rater_id,
           u.name AS rater_name,
           sk.name AS skill_name
         FROM ratings r
         JOIN users u ON u.id = r.rater_id
         JOIN sessions s ON s.id = r.session_id
         JOIN skills sk ON sk.id = s.skill_id
         WHERE r.ratee_id = ?
         ORDER BY r.created_at DESC, r.id DESC
         LIMIT 20`
      )
      .all(targetId);

    return res.json({
      user,
      teach,
      learn,
      avg_rating: Number(ratingStats?.avg_rating || 0),
      rating_count: Number(ratingStats?.rating_count || 0),
      reviews,
    });
  } catch (err) {
    console.error('GET /api/users/:id error:', err);
    return res.status(500).json({ error: 'Failed to load profile.' });
  }
});

module.exports = router;
