/**
 * utils/matching.js
 * Peer skill-matching algorithm for SkillSwap.
 *
 * Rules for suggesting partner V to logged-in student U:
 * 1. V is not U, V is not blocked (is_blocked = 0), and V's role is 'student'.
 * 2. V TEACHES at least one skill that U wants to LEARN.
 * 3. There is NO existing 'pending' or 'accepted' match between U and V for that same skill.
 *
 * Scoring:
 * - MUTUAL SWAP (2 points): V also wants to LEARN at least one skill that U TEACHES.
 * - ONE-WAY (1 point): V teaches U a skill, even if U doesn't teach any skill V wants.
 *
 * Sorting priority:
 * 1. Mutual swaps first (score DESC)
 * 2. Partner V's average rating (highest first)
 * 3. Newest student accounts first (v.created_at DESC, v.id DESC)
 */

const db = require('../db');

function getSuggestedMatches(userId) {
  // Fetch all skills that logged-in user U teaches (used to detect mutual swaps)
  const myTeachSkills = db
    .prepare(
      `SELECT s.id, s.name
       FROM user_skills us
       JOIN skills s ON s.id = us.skill_id
       WHERE us.user_id = ? AND us.type = 'teach'
       ORDER BY s.name ASC`
    )
    .all(userId);

  const myTeachMap = new Map(myTeachSkills.map((s) => [s.id, s]));

  // Find candidate (V, skill_they_teach) pairs where:
  // - U wants to learn that skill
  // - V teaches that skill
  // - V is active, not U, and is a student
  // - No pending or accepted match exists between U and V for that skill
  const candidates = db
    .prepare(
      `SELECT
         v.id AS partner_id,
         v.name AS partner_name,
         v.department AS partner_department,
         v.year AS partner_year,
         v.created_at AS partner_created_at,
         s.id AS skill_id,
         s.name AS skill_name,
         COALESCE(r_stats.avg_rating, 0) AS avg_rating,
         COALESCE(r_stats.rating_count, 0) AS rating_count
       FROM user_skills u_learn
       JOIN user_skills v_teach
         ON v_teach.skill_id = u_learn.skill_id
        AND v_teach.type = 'teach'
       JOIN users v
         ON v.id = v_teach.user_id
       JOIN skills s
         ON s.id = u_learn.skill_id
       LEFT JOIN (
         SELECT ratee_id, ROUND(AVG(stars), 2) AS avg_rating, COUNT(*) AS rating_count
         FROM ratings
         GROUP BY ratee_id
       ) r_stats ON r_stats.ratee_id = v.id
       WHERE u_learn.user_id = ?
         AND u_learn.type = 'learn'
         AND v.id != ?
         AND v.is_blocked = 0
         AND v.role = 'student'
         AND NOT EXISTS (
           SELECT 1 FROM matches m
           WHERE m.skill_requested_id = s.id
             AND m.status IN ('pending', 'accepted')
             AND (
               (m.requester_id = ? AND m.partner_id = v.id)
               OR (m.requester_id = v.id AND m.partner_id = ?)
             )
         )`
    )
    .all(userId, userId, userId, userId);

  if (candidates.length === 0) {
    return [];
  }

  // Fetch what each candidate student V wants to learn, to check for mutual swaps
  const learnStmt = db.prepare(
    `SELECT us.skill_id, s.name
     FROM user_skills us
     JOIN skills s ON s.id = us.skill_id
     WHERE us.user_id = ? AND us.type = 'learn'
     ORDER BY s.name ASC`
  );

  // Cache each partner's learn list to avoid repeated queries when V teaches multiple skills
  const partnerLearnCache = new Map();

  const suggestions = candidates.map((row) => {
    let partnerLearnList = partnerLearnCache.get(row.partner_id);
    if (!partnerLearnList) {
      partnerLearnList = learnStmt.all(row.partner_id);
      partnerLearnCache.set(row.partner_id, partnerLearnList);
    }

    // Check if any skill V wants to learn matches a skill U teaches
    let skillYouTeachThem = null;
    for (const wanted of partnerLearnList) {
      if (myTeachMap.has(wanted.skill_id)) {
        const matchSkill = myTeachMap.get(wanted.skill_id);
        skillYouTeachThem = { id: matchSkill.id, name: matchSkill.name };
        break;
      }
    }

    const isMutual = skillYouTeachThem !== null;
    const score = isMutual ? 2 : 1;

    return {
      id: row.partner_id,
      name: row.partner_name,
      department: row.partner_department,
      year: row.partner_year,
      avg_rating: Number(row.avg_rating || 0),
      rating_count: Number(row.rating_count || 0),
      skill_they_teach: {
        id: row.skill_id,
        name: row.skill_name,
      },
      skill_you_teach_them: skillYouTeachThem,
      is_mutual: isMutual,
      score,
      _created_at: row.partner_created_at,
    };
  });

  // Sort: 1) mutual swaps first (score DESC), 2) highest average rating, 3) newest student
  suggestions.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.avg_rating !== a.avg_rating) return b.avg_rating - a.avg_rating;
    if (a._created_at !== b._created_at) {
      return a._created_at < b._created_at ? 1 : -1;
    }
    return b.id - a.id;
  });

  // Strip internal sort field before returning
  return suggestions.map(({ _created_at, ...rest }) => rest);
}

module.exports = { getSuggestedMatches };
