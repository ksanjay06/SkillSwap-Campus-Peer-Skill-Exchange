/**
 * seed.js
 * Populates initial data for SkillSwap demo and testing:
 * - 1 Admin account (admin@demo.com / Admin@123)
 * - 30 campus skills across 6 categories
 * - 6 demo student accounts (password: Demo@1234) with mutual swaps
 * - Sample completed sessions & ratings so admin charts are immediately populated
 *
 * Run with: node seed.js
 */

require('dotenv').config();
const bcrypt = require('bcrypt');
const db = require('./db');

const SALT_ROUNDS = 10;

async function seed() {
  console.log('Seeding SkillSwap database...');

  // 1. Seed 30 skills across 6 categories
  const skillsCatalog = [
    // Programming (7)
    ['Python', 'Programming'],
    ['Java', 'Programming'],
    ['C', 'Programming'],
    ['Web Development', 'Programming'],
    ['JavaScript', 'Programming'],
    ['SQL & Databases', 'Programming'],
    ['Data Structures', 'Programming'],

    // Design (5)
    ['Photoshop', 'Design'],
    ['Canva', 'Design'],
    ['Video Editing', 'Design'],
    ['Figma UI/UX', 'Design'],
    ['Illustrator', 'Design'],

    // Music (4)
    ['Guitar', 'Music'],
    ['Keyboard', 'Music'],
    ['Vocal Training', 'Music'],
    ['Audio Mixing', 'Music'],

    // Language (4)
    ['Spoken English', 'Language'],
    ['Tamil Typing', 'Language'],
    ['Hindi Conversation', 'Language'],
    ['Technical Writing', 'Language'],

    // Academic (5)
    ['Maths', 'Academic'],
    ['Engineering Drawing', 'Academic'],
    ['Digital Logic', 'Academic'],
    ['Physics Problem Solving', 'Academic'],
    ['Circuit Analysis', 'Academic'],

    // Productivity (5)
    ['Excel', 'Productivity'],
    ['Public Speaking', 'Productivity'],
    ['PowerPoint Design', 'Productivity'],
    ['Resume & Interview Prep', 'Productivity'],
    ['Time Management', 'Productivity'],
  ];

  const insertSkill = db.prepare('INSERT OR IGNORE INTO skills (name, category) VALUES (?, ?)');
  for (const [name, category] of skillsCatalog) {
    insertSkill.run(name, category);
  }

  const allSkills = db.prepare('SELECT id, name FROM skills').all();
  const skillIdByName = new Map(allSkills.map((s) => [s.name, s.id]));

  // 2. Hash passwords using the same 10-round bcrypt as registration
  const adminHash = await bcrypt.hash('Admin@123', SALT_ROUNDS);
  const studentHash = await bcrypt.hash('Demo@1234', SALT_ROUNDS);

  const upsertUser = ({ name, email, department, year, bio, passwordHash, role }) => {
    const normalizedEmail = email.trim().toLowerCase();
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
    if (existing) {
      return existing.id;
    }
    const info = db
      .prepare(
        `INSERT INTO users (name, email, department, year, bio, password_hash, role)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(name, normalizedEmail, department, year, bio, passwordHash, role);
    return info.lastInsertRowid;
  };

  // Create 1 Admin
  upsertUser({
    name: 'Campus Admin',
    email: 'admin@demo.com',
    department: 'Administration',
    year: null,
    bio: 'SkillSwap campus platform administrator.',
    passwordHash: adminHash,
    role: 'admin',
  });

  // Create 6 demo students across different departments
  const demoStudents = [
    {
      name: 'Aarav Sharma',
      email: 'aarav@demo.com',
      department: 'CSE',
      year: 3,
      bio: 'CS undergrad passionate about Python backend and learning acoustic guitar.',
      teach: [
        ['Python', 'advanced'],
        ['Web Development', 'intermediate'],
        ['SQL & Databases', 'intermediate'],
      ],
      learn: [
        ['Guitar', 'beginner'],
        ['Public Speaking', 'beginner'],
      ],
    },
    {
      name: 'Divya Krishnan',
      email: 'divya@demo.com',
      department: 'ECE',
      year: 2,
      bio: 'Music club guitarist looking to build Python automation skills.',
      teach: [
        ['Guitar', 'advanced'],
        ['Circuit Analysis', 'intermediate'],
      ],
      learn: [
        ['Python', 'beginner'],
        ['Figma UI/UX', 'beginner'],
      ],
    },
    {
      name: 'Karthik Raj',
      email: 'karthik@demo.com',
      department: 'Mechanical',
      year: 4,
      bio: 'CAD and Engineering Drawing mentor; preparing for campus placements.',
      teach: [
        ['Engineering Drawing', 'advanced'],
        ['Excel', 'intermediate'],
        ['Public Speaking', 'intermediate'],
      ],
      learn: [
        ['Web Development', 'beginner'],
        ['Canva', 'beginner'],
      ],
    },
    {
      name: 'Meera Nair',
      email: 'meera@demo.com',
      department: 'IT',
      year: 2,
      bio: 'Design lead for tech fest. Happy to swap Canva/Photoshop for coding help!',
      teach: [
        ['Canva', 'advanced'],
        ['Photoshop', 'intermediate'],
        ['Figma UI/UX', 'intermediate'],
      ],
      learn: [
        ['Python', 'beginner'],
        ['Engineering Drawing', 'beginner'],
      ],
    },
    {
      name: 'Rohan Verma',
      email: 'rohan@demo.com',
      department: 'EEE',
      year: 3,
      bio: 'Debate society speaker and Java developer.',
      teach: [
        ['Java', 'advanced'],
        ['Spoken English', 'advanced'],
        ['Maths', 'intermediate'],
      ],
      learn: [
        ['Video Editing', 'beginner'],
        ['Keyboard', 'beginner'],
      ],
    },
    {
      name: 'Ananya Iyer',
      email: 'ananya@demo.com',
      department: 'Civil',
      year: 1,
      bio: 'Media team editor learning Java and spoken communication.',
      teach: [
        ['Video Editing', 'intermediate'],
        ['Keyboard', 'intermediate'],
        ['Tamil Typing', 'advanced'],
      ],
      learn: [
        ['Java', 'beginner'],
        ['Spoken English', 'beginner'],
      ],
    },
  ];

  const insertUserSkill = db.prepare(
    'INSERT OR IGNORE INTO user_skills (user_id, skill_id, type, level) VALUES (?, ?, ?, ?)'
  );

  const studentIds = {};
  for (const s of demoStudents) {
    const uid = upsertUser({
      name: s.name,
      email: s.email,
      department: s.department,
      year: s.year,
      bio: s.bio,
      passwordHash: studentHash,
      role: 'student',
    });
    studentIds[s.email] = uid;

    for (const [skillName, level] of s.teach) {
      const sid = skillIdByName.get(skillName);
      if (sid) insertUserSkill.run(uid, sid, 'teach', level);
    }
    for (const [skillName, level] of s.learn) {
      const sid = skillIdByName.get(skillName);
      if (sid) insertUserSkill.run(uid, sid, 'learn', level);
    }
  }

  // 3. Add one sample completed match/session/ratings between Rohan & Ananya
  //    (leaving Aarav <-> Divya and Karthik <-> Meera fresh for live demo matching)
  const rohanId = studentIds['rohan@demo.com'];
  const ananyaId = studentIds['ananya@demo.com'];
  const javaId = skillIdByName.get('Java');
  const videoId = skillIdByName.get('Video Editing');

  const existingDemoMatch = db
    .prepare(
      'SELECT id FROM matches WHERE requester_id = ? AND partner_id = ? AND skill_requested_id = ?'
    )
    .get(ananyaId, rohanId, javaId);

  if (!existingDemoMatch && rohanId && ananyaId && javaId && videoId) {
    const mInfo = db
      .prepare(
        `INSERT INTO matches (requester_id, partner_id, skill_requested_id, skill_offered_id, status)
         VALUES (?, ?, ?, ?, 'accepted')`
      )
      .run(ananyaId, rohanId, javaId, videoId);

    const matchId = mInfo.lastInsertRowid;

    const sInfo = db
      .prepare(
        `INSERT INTO sessions (match_id, proposed_by, teacher_id, learner_id, skill_id, scheduled_at, mode, location, status)
         VALUES (?, ?, ?, ?, ?, datetime('now', '-2 days'), 'in_person', 'Central Library Study Pod 3', 'completed')`
      )
      .run(matchId, ananyaId, rohanId, ananyaId, javaId);

    const sessionId = sInfo.lastInsertRowid;

    db.prepare(
      'INSERT OR IGNORE INTO ratings (session_id, rater_id, ratee_id, stars, comment) VALUES (?, ?, ?, ?, ?)'
    ).run(sessionId, ananyaId, rohanId, 5, 'Super clear Java OOP explanation!');

    db.prepare(
      'INSERT OR IGNORE INTO ratings (session_id, rater_id, ratee_id, stars, comment) VALUES (?, ?, ?, ?, ?)'
    ).run(sessionId, rohanId, ananyaId, 5, 'Fast learner and very punctual.');
  }

  console.log('Seed completed!');
  console.log('  Admin: admin@demo.com / Admin@123');
  console.log('  Demo students (password: Demo@1234):');
  console.log('    aarav@demo.com, divya@demo.com, karthik@demo.com, meera@demo.com, rohan@demo.com, ananya@demo.com');
}

seed().catch((err) => {
  console.error('Seed error:', err);
  process.exit(1);
});
