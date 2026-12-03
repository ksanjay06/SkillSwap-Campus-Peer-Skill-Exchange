# SkillSwap – Campus Peer Skill Exchange

SkillSwap is a real-time web application where college students list skills they can teach and skills they want to learn, discover peer matches, chat live, book study sessions, and rate each other afterwards—completely free, with zero money involved.

## Tech Stack
- **Backend**: Node.js + Express
- **Real-time**: Socket.IO
- **Database**: SQLite (`skillswap.db` via `better-sqlite3`, auto-created on startup with foreign keys enabled)
- **Authentication & Security**: JWT (`jsonwebtoken`, 7-day expiry), `bcrypt` (10 salt rounds), `express-rate-limit` (10 login attempts / 15 min / IP), parameterized SQL queries
- **Frontend**: Plain HTML, CSS, and vanilla JavaScript served from `/public`
- **Charts**: Chart.js (CDN)

## Setup Steps

1. **Install dependencies**
   ```bash
   cd skillswap
   npm install
   ```

2. **Configure environment**
   Check `.env` (already included for local setup):
   ```env
   PORT=3000
   JWT_SECRET=skillswap_campus_super_secret_jwt_key_2026_change_in_prod
   ```

3. **Seed demo data (admin, 30 skills, and 6 demo students)**
   ```bash
   node seed.js
   ```

4. **Start the server**
   ```bash
   npm start
   ```
   Open `http://localhost:3000` in your browser.

> Real students register their own accounts at `/register.html`. Only the admin account (and optional demo accounts for testing) are created by `seed.js`.

## Demo Accounts (from `seed.js`)
- **Admin**: `admin@demo.com` / `Admin@123`
- **Demo Students** (password for all: `Demo@1234`):
  - `aarav@demo.com` (CSE, Year 3) — teaches Python, Web Development, SQL; wants Guitar, Public Speaking
  - `divya@demo.com` (ECE, Year 2) — teaches Guitar, Circuit Analysis; wants Python, Figma UI/UX *(mutual swap with Aarav)*
  - `karthik@demo.com` (Mechanical, Year 4) — teaches Engineering Drawing, Excel, Public Speaking; wants Web Development, Canva
  - `meera@demo.com` (IT, Year 2) — teaches Canva, Photoshop, Figma UI/UX; wants Python, Engineering Drawing *(mutual swap with Karthik)*
  - `rohan@demo.com` (EEE, Year 3) — teaches Java, Spoken English, Maths; wants Video Editing, Keyboard
  - `ananya@demo.com` (Civil, Year 1) — teaches Video Editing, Keyboard, Tamil Typing; wants Java, Spoken English

## Matching Logic (Simple Explanation)
Implemented in `utils/matching.js`:
1. For logged-in student **U**, find other active student accounts **V** (`V != U`, not blocked, `role = 'student'`) who **teach** at least one skill that **U** wants to **learn**.
2. Exclude any pair `(U, V)` that already has a `pending` or `accepted` match for that same skill.
3. **Score each suggestion**:
   - **Mutual Swap = 2 points**: **V** also wants to learn a skill that **U** teaches.
   - **One-Way Help = 1 point**: **V** teaches **U** a skill, with no reverse skill match.
4. **Sort order**:
   1. Mutual swaps first (`2 pts` before `1 pt`)
   2. Partner **V**'s average peer rating (highest first)
   3. Newest student accounts first

## Socket.IO Events
Client connects with `io({ auth: { token } })`. The server verifies the JWT in handshake middleware and joins the socket to personal room `user_<id>`.

| Direction | Event | Room / Target | Purpose & Payload |
| --- | --- | --- | --- |
| Client -> Server | `join_match` | Server | Joins `match_<id>` after verifying the user belongs to that `accepted` match |
| Server -> Client | `chat_message` | `match_<id>` | Broadcasts saved message (`id, match_id, sender_id, sender_name, body, created_at`) |
| Server -> Client | `match_request` | `user_<id>` | Sent to partner when a new match request arrives (`match_id, requester_id, message`) |
| Server -> Client | `match_update` | `user_<id>` | Sent to requester when partner accepts/declines (`match_id, status, message`) |
| Server -> Client | `session_update` | `user_<id>` | Sent on session propose/confirm/decline/cancel/complete (`session_id, match_id, status, message`) |
| Server -> Client | `notification` | `user_<id>` | Live notification push matching the saved DB record (`id, message, link, is_read`) |

## Project Structure
```text
skillswap/
├── .env
├── package.json
├── server.js
├── db.js
├── seed.js
├── README.md
├── middleware/
│   ├── auth.js
│   └── role.js
├── utils/
│   ├── matching.js
│   └── notify.js
├── routes/
│   ├── auth.js
│   ├── skills.js
│   ├── mySkills.js
│   ├── matches.js
│   ├── sessions.js
│   ├── ratings.js
│   ├── users.js
│   ├── notifications.js
│   └── admin.js
└── public/
    ├── index.html, login.html, register.html, dashboard.html
    ├── my-skills.html, matches.html, chat.html, sessions.html
    ├── profile.html, admin.html
    ├── css/style.css
    └── js/ (common.js + one JS file per page)
```
