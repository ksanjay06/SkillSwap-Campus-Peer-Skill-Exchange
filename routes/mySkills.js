/**
 * routes/mySkills.js
 * Manages the logged-in student's "teach" and "learn" skill entries.
 */

const express = require('express');
const db = require('../db');
const authMiddleware = require('../middleware/auth');

const router = express.Router();

const VALID_TYPES = new Set(['teach', 'learn']);
const VALID_LEVELS = new Set(['beginner', 'intermediate', 'advanced']);

// All routes in this file require an authenticated user
router.use(authMiddleware);

/**
 * GET /api/my-skills
 * Returns the user's skills split into { teach: [...], learn: [...] }.
 */
router.get('/', (req, res) => {
  try {
    const rows = db
      .prepare(
        `SELECT us.id, us.skill_id, s.name, s.category, us.type, us.level
         FROM user_skills us
         JOIN skills s ON s.id = us.skill_id
         WHERE us.user_id = ?
         ORDER BY s.name ASC`
      )
      .all(req.user.id);

    const teach = rows.filter((r) => r.type === 'teach');
    const learn = rows.filter((r) => r.type === 'learn');

    return res.json({ teach, learn });
  } catch (err) {
    console.error('GET /api/my-skills error:', err);
    return res.status(500).json({ error: 'Failed to load your skills.' });
  }
});

/**
 * POST /api/my-skills
 * Adds a skill to either the user's "teach" or "learn" list.
 * Body: { skill_id, type: 'teach'|'learn', level: 'beginner'|'intermediate'|'advanced' }
 */
router.post('/', (req, res) => {
  try {
    const skillId = Number(req.body.skill_id);
    const type = typeof req.body.type === 'string' ? req.body.type.trim().toLowerCase() : '';
    const level =
      typeof req.body.level === 'string' && req.body.level.trim()
        ? req.body.level.trim().toLowerCase()
        : 'beginner';

    if (!Number.isInteger(skillId) || skillId <= 0) {
      return res.status(400).json({ error: 'Please select a valid skill.' });
    }
    if (!VALID_TYPES.has(type)) {
      return res.status(400).json({ error: 'Type must be either "teach" or "learn".' });
    }
    if (!VALID_LEVELS.has(level)) {
      return res.status(400).json({ error: 'Level must be beginner, intermediate, or advanced.' });
    }

    // Ensure the skill exists in the master catalog
    const skill = db.prepare('SELECT id, name, category FROM skills WHERE id = ?').get(skillId);
    if (!skill) {
      return res.status(404).json({ error: 'Selected skill does not exist.' });
    }

    // Prevent duplicate (user_id, skill_id, type)
    const duplicate = db
      .prepare('SELECT id FROM user_skills WHERE user_id = ? AND skill_id = ? AND type = ?')
      .get(req.user.id, skillId, type);

    if (duplicate) {
      return res.status(409).json({
        error: `You already added "${skill.name}" to your ${type === 'teach' ? 'I can teach' : 'I want to learn'} list.`,
      });
    }

    const info = db
      .prepare('INSERT INTO user_skills (user_id, skill_id, type, level) VALUES (?, ?, ?, ?)')
      .run(req.user.id, skillId, type, level);

    return res.status(201).json({
      skill: {
        id: info.lastInsertRowid,
        skill_id: skill.id,
        name: skill.name,
        category: skill.category,
        type,
        level,
      },
    });
  } catch (err) {
    if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({ error: 'You already added this skill to that list.' });
    }
    console.error('POST /api/my-skills error:', err);
    return res.status(500).json({ error: 'Failed to add skill.' });
  }
});

/**
 * DELETE /api/my-skills/:id
 * Removes a user_skills entry owned by the authenticated user.
 */
router.delete('/:id', (req, res) => {
  try {
    const entryId = Number(req.params.id);
    if (!Number.isInteger(entryId) || entryId <= 0) {
      return res.status(400).json({ error: 'Invalid skill entry ID.' });
    }

    const info = db
      .prepare('DELETE FROM user_skills WHERE id = ? AND user_id = ?')
      .run(entryId, req.user.id);

    if (info.changes === 0) {
      return res.status(404).json({ error: 'Skill entry not found.' });
    }

    return res.json({ message: 'Skill removed successfully.' });
  } catch (err) {
    console.error('DELETE /api/my-skills/:id error:', err);
    return res.status(500).json({ error: 'Failed to remove skill.' });
  }
});

module.exports = router;
