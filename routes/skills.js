/**
 * routes/skills.js
 * Provides read access to the master skills catalog.
 */

const express = require('express');
const db = require('../db');

const router = express.Router();

/**
 * GET /api/skills
 * Returns all available skills sorted by category and name.
 * Optional query ?q= filters by skill name or category (case-insensitive).
 */
router.get('/', (req, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    let skills;

    if (q) {
      const pattern = `%${q}%`;
      skills = db
        .prepare(
          `SELECT id, name, category
           FROM skills
           WHERE name LIKE ? OR category LIKE ?
           ORDER BY category ASC, name ASC`
        )
        .all(pattern, pattern);
    } else {
      skills = db
        .prepare('SELECT id, name, category FROM skills ORDER BY category ASC, name ASC')
        .all();
    }

    return res.json({ skills });
  } catch (err) {
    console.error('GET /api/skills error:', err);
    return res.status(500).json({ error: 'Failed to load skills catalog.' });
  }
});

module.exports = router;
