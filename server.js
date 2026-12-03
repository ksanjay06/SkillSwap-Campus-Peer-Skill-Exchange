/**
 * server.js
 * Main entry point for SkillSwap - Campus Peer Skill Exchange.
 * Configures Express, Socket.IO, security middleware, static files, and API routes.
 */

require('dotenv').config();
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');

// Initialize database tables and indexes on startup
const db = require('./db');

const authRoutes = require('./routes/auth');
const skillsRoutes = require('./routes/skills');
const mySkillsRoutes = require('./routes/mySkills');
const matchesRoutes = require('./routes/matches');
const sessionsRoutes = require('./routes/sessions');
const ratingsRoutes = require('./routes/ratings');
const usersRoutes = require('./routes/users');
const notificationsRoutes = require('./routes/notifications');
const adminRoutes = require('./routes/admin');
const authMiddleware = require('./middleware/auth');
const { getSuggestedMatches } = require('./utils/matching');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Make Socket.IO instance accessible from routes via req.app.get('io')
app.set('io', io);

// Socket.IO authentication middleware: verifies JWT and rejects invalid/blocked users
io.use((socket, next) => {
  const token = socket.handshake.auth && socket.handshake.auth.token;
  if (!token || typeof token !== 'string') {
    return next(new Error('Authentication required'));
  }

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    const user = db
      .prepare('SELECT id, name, role, is_blocked FROM users WHERE id = ?')
      .get(payload.id);

    if (!user || user.is_blocked) {
      return next(new Error('Unauthorized or blocked account'));
    }

    socket.user = user;
    next();
  } catch (err) {
    return next(new Error('Invalid or expired token'));
  }
});

io.on('connection', (socket) => {
  // Join personal room for real-time match, session, and notification events
  socket.join(`user_${socket.user.id}`);

  // Join an accepted match chat room after verifying membership
  socket.on('join_match', (matchId) => {
    const id = Number(matchId);
    if (!Number.isInteger(id) || id <= 0) {
      socket.emit('chat_error', { error: 'Invalid match ID.' });
      return;
    }

    const match = db
      .prepare(
        `SELECT id FROM matches
         WHERE id = ?
           AND status = 'accepted'
           AND (requester_id = ? OR partner_id = ?)`
      )
      .get(id, socket.user.id, socket.user.id);

    if (!match) {
      socket.emit('chat_error', { error: 'Access denied to this match chat.' });
      return;
    }

    socket.join(`match_${id}`);
  });
});

// Parse incoming JSON request bodies
app.use(express.json({ limit: '100kb' }));

// Serve static frontend files from /public
app.use(express.static(path.join(__dirname, 'public')));

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/skills', skillsRoutes);
app.use('/api/my-skills', mySkillsRoutes);
app.use('/api/matches', matchesRoutes);
app.use('/api/sessions', sessionsRoutes);
app.use('/api/ratings', ratingsRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/notifications', notificationsRoutes);
app.use('/api/admin', adminRoutes);

// Suggested peer matches for the logged-in student
app.get('/api/suggestions', authMiddleware, (req, res) => {
  try {
    const suggestions = getSuggestedMatches(req.user.id);
    return res.json({ suggestions });
  } catch (err) {
    console.error('GET /api/suggestions error:', err);
    return res.status(500).json({ error: 'Failed to load suggestions.' });
  }
});

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

// Handle unknown /api routes cleanly with JSON 404
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'API endpoint not found' });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`SkillSwap server running on http://localhost:${PORT}`);
});
