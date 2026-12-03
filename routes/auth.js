/**
 * routes/auth.js
 * Handles student registration, login (rate-limited), and fetching current user info.
 */

const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const db = require('../db');
const authMiddleware = require('../middleware/auth');

const router = express.Router();
const SALT_ROUNDS = 10;

// Rate limiter for login: max 10 attempts per 15 minutes per IP address
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Please try again after 15 minutes.' },
});

// Helper to sign a 7-day JWT with core identity claims
function signToken(user) {
  return jwt.sign(
    { id: user.id, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: '7d' }
  );
}

// Validate email format with a standard regex
function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// Validate password strength: min 8 chars, at least 1 letter and 1 number
function isValidPassword(password) {
  return (
    typeof password === 'string' &&
    password.length >= 8 &&
    /[a-zA-Z]/.test(password) &&
    /[0-9]/.test(password)
  );
}

/**
 * POST /api/auth/register
 * Registers a new student account. Admin accounts cannot be created via this endpoint.
 */
router.post('/register', async (req, res) => {
  try {
    const rawName = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    const rawEmail = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const rawDept = typeof req.body.department === 'string' ? req.body.department.trim() : '';
    const yearNum = Number(req.body.year);
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    const confirmPassword =
      typeof req.body.confirmPassword === 'string' ? req.body.confirmPassword : undefined;

    if (!rawName) {
      return res.status(400).json({ error: 'Full name is required.' });
    }
    if (!rawEmail || !isValidEmail(rawEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (!rawDept) {
      return res.status(400).json({ error: 'Department is required.' });
    }
    if (!Number.isInteger(yearNum) || yearNum < 1 || yearNum > 4) {
      return res.status(400).json({ error: 'Year of study must be between 1 and 4.' });
    }
    if (!isValidPassword(password)) {
      return res.status(400).json({
        error: 'Password must be at least 8 characters and include at least 1 letter and 1 number.',
      });
    }
    if (confirmPassword !== undefined && password !== confirmPassword) {
      return res.status(400).json({ error: 'Passwords do not match.' });
    }

    // Check uniqueness before insert so we can return a clear message
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(rawEmail);
    if (existing) {
      return res.status(409).json({ error: 'Email already registered' });
    }

    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);

    const info = db
      .prepare(
        `INSERT INTO users (name, email, department, year, password_hash, role)
         VALUES (?, ?, ?, ?, ?, 'student')`
      )
      .run(rawName, rawEmail, rawDept, yearNum, passwordHash);

    const newUser = db
      .prepare('SELECT id, name, email, role FROM users WHERE id = ?')
      .get(info.lastInsertRowid);

    const token = signToken(newUser);
    return res.status(201).json({ token, user: newUser });
  } catch (err) {
    if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({ error: 'Email already registered' });
    }
    console.error('Register error:', err);
    return res.status(500).json({ error: 'Registration failed. Please try again.' });
  }
});

/**
 * POST /api/auth/login
 * Authenticates student or admin with email and password.
 * Rate-limited to 10 requests per 15 minutes per IP.
 */
router.post('/login', loginLimiter, async (req, res) => {
  try {
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const user = db
      .prepare('SELECT id, name, email, password_hash, role, is_blocked FROM users WHERE email = ?')
      .get(email);

    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const matches = await bcrypt.compare(password, user.password_hash);
    if (!matches) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    if (user.is_blocked) {
      return res.status(403).json({ error: 'Your account has been blocked. Contact admin.' });
    }

    const safeUser = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
    };

    const token = signToken(safeUser);
    return res.json({ token, user: safeUser });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ error: 'Login failed. Please try again.' });
  }
});

/**
 * GET /api/auth/me
 * Returns the authenticated user's profile (excluding password_hash).
 */
router.get('/me', authMiddleware, (req, res) => {
  return res.json({ user: req.user });
});

module.exports = router;
