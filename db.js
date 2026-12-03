/**
 * db.js
 * Initializes the SQLite database (skillswap.db) using better-sqlite3.
 * Enables foreign key constraints and creates all required tables and indexes
 * automatically on first run.
 */

const path = require('path');
const Database = require('better-sqlite3');

// Store the SQLite database file in the project root directory
const dbPath = path.join(__dirname, 'skillswap.db');
const db = new Database(dbPath);

// Enable WAL mode for better concurrency and enforce foreign keys on every connection
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Create all 8 core tables if they do not already exist
db.exec(`
  -- 1. Users table: stores both students and admin accounts
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    department TEXT,
    year INTEGER,
    bio TEXT,
    password_hash TEXT NOT NULL,
    role TEXT CHECK(role IN ('student', 'admin')) NOT NULL DEFAULT 'student',
    is_blocked INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  -- 2. Skills catalog table
  CREATE TABLE IF NOT EXISTS skills (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL,
    category TEXT NOT NULL
  );

  -- 3. Junction table linking users to skills they teach or want to learn
  CREATE TABLE IF NOT EXISTS user_skills (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    skill_id INTEGER REFERENCES skills(id),
    type TEXT CHECK(type IN ('teach', 'learn')) NOT NULL,
    level TEXT CHECK(level IN ('beginner', 'intermediate', 'advanced')) DEFAULT 'beginner',
    UNIQUE(user_id, skill_id, type)
  );

  -- 4. Matches table: requester wants to learn skill_requested_id from partner
  --    skill_offered_id is optional (NULL = one-way help request)
  CREATE TABLE IF NOT EXISTS matches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    requester_id INTEGER REFERENCES users(id),
    partner_id INTEGER REFERENCES users(id),
    skill_requested_id INTEGER REFERENCES skills(id) NOT NULL,
    skill_offered_id INTEGER REFERENCES skills(id),
    status TEXT CHECK(status IN ('pending', 'accepted', 'declined')) DEFAULT 'pending',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(requester_id, partner_id, skill_requested_id)
  );

  -- 5. Chat messages belonging to an accepted match
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    match_id INTEGER REFERENCES matches(id) ON DELETE CASCADE,
    sender_id INTEGER REFERENCES users(id),
    body TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  -- 6. Scheduled skill exchange sessions
  CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    match_id INTEGER REFERENCES matches(id),
    proposed_by INTEGER REFERENCES users(id),
    teacher_id INTEGER REFERENCES users(id),
    learner_id INTEGER REFERENCES users(id),
    skill_id INTEGER REFERENCES skills(id),
    scheduled_at DATETIME NOT NULL,
    mode TEXT CHECK(mode IN ('in_person', 'online')) NOT NULL,
    location TEXT,
    status TEXT CHECK(status IN ('proposed', 'confirmed', 'declined', 'completed', 'cancelled')) DEFAULT 'proposed',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  -- 7. Post-session peer ratings (one rating per rater per completed session)
  CREATE TABLE IF NOT EXISTS ratings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id INTEGER REFERENCES sessions(id),
    rater_id INTEGER REFERENCES users(id),
    ratee_id INTEGER REFERENCES users(id),
    stars INTEGER CHECK(stars BETWEEN 1 AND 5) NOT NULL,
    comment TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(session_id, rater_id)
  );

  -- 8. In-app notifications
  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    message TEXT NOT NULL,
    link TEXT,
    is_read INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  -- Performance indexes specified in architecture
  CREATE INDEX IF NOT EXISTS idx_user_skills_skill_type ON user_skills(skill_id, type);
  CREATE INDEX IF NOT EXISTS idx_matches_requester ON matches(requester_id);
  CREATE INDEX IF NOT EXISTS idx_matches_partner ON matches(partner_id);
  CREATE INDEX IF NOT EXISTS idx_messages_match ON messages(match_id);
  CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(user_id, is_read);
`);

module.exports = db;
