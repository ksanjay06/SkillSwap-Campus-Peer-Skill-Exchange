/**
 * public/js/common.js
 * Shared client utilities:
 * - JWT token & current user helpers in localStorage
 * - apiFetch() wrapper that attaches Authorization header & redirects on 401
 * - Toast notifications
 * - Top navbar renderer (with unread bell badge placeholder & logout)
 */

const TOKEN_KEY = 'skillswap_token';
const USER_KEY = 'skillswap_user';
let socketInstance = null;

function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

function getStoredUser() {
  const raw = localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function saveAuth(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

function clearAuth() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  if (socketInstance) {
    socketInstance.disconnect();
    socketInstance = null;
  }
}

/**
 * Connects Socket.IO client using the stored JWT and listens for live events.
 */
function initSocket() {
  if (socketInstance) return socketInstance;
  const token = getToken();
  if (!token || typeof window.io !== 'function') return null;

  socketInstance = window.io({ auth: { token } });

  socketInstance.on('match_request', (payload) => {
    if (payload && payload.message) {
      showToast(payload.message, 'info');
    }
    window.dispatchEvent(new CustomEvent('skillswap:match', { detail: payload }));
  });

  socketInstance.on('match_update', (payload) => {
    if (payload && payload.message) {
      showToast(payload.message, 'success');
    }
    window.dispatchEvent(new CustomEvent('skillswap:match', { detail: payload }));
  });

  socketInstance.on('session_update', (payload) => {
    if (payload && payload.message) {
      showToast(payload.message, 'info');
    }
    window.dispatchEvent(new CustomEvent('skillswap:session', { detail: payload }));
  });

  socketInstance.on('notification', (payload) => {
    if (payload && payload.message) {
      showToast(payload.message, 'info');
    }
    window.dispatchEvent(new CustomEvent('skillswap:notification', { detail: payload }));
  });

  return socketInstance;
}

function getSocket() {
  return socketInstance || initSocket();
}

function logout() {
  clearAuth();
  window.location.href = '/login.html';
}

/**
 * Redirects to /login.html if no token is present.
 * Returns the stored user object (if present) or triggers /api/auth/me check.
 */
async function requireAuth(options = {}) {
  const token = getToken();
  if (!token) {
    window.location.href = '/login.html';
    return null;
  }

  try {
    const data = await apiFetch('/api/auth/me');
    if (data && data.user) {
      localStorage.setItem(USER_KEY, JSON.stringify(data.user));
      if (options.adminOnly && data.user.role !== 'admin') {
        window.location.href = '/dashboard.html';
        return null;
      }
      return data.user;
    }
  } catch (err) {
    clearAuth();
    window.location.href = '/login.html';
  }
  return null;
}

/**
 * Fetch wrapper using relative same-origin URLs and Bearer JWT.
 * Automatically redirects to /login.html on HTTP 401 (except on auth endpoints).
 */
async function apiFetch(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (!(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const token = getToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(url, {
    ...options,
    headers,
  });

  let data = {};
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    data = await res.json();
  }

  if (res.status === 401 && !url.startsWith('/api/auth/login') && !url.startsWith('/api/auth/register')) {
    clearAuth();
    window.location.href = '/login.html';
    throw new Error(data.error || 'Unauthorized');
  }

  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }

  return data;
}

/**
 * Displays a floating toast notification at bottom-right.
 */
function showToast(message, type = 'info') {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    container.className = 'toast-container';
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  container.appendChild(toast);

  setTimeout(() => {
    toast.remove();
  }, 3500);
}

/**
 * Helper to show inline form/page alert messages.
 */
function showAlert(elementId, message, type = 'error') {
  const el = document.getElementById(elementId);
  if (!el) return;
  el.textContent = message;
  el.className = `alert visible alert-${type}`;
}

function hideAlert(elementId) {
  const el = document.getElementById(elementId);
  if (!el) return;
  el.textContent = '';
  el.className = 'alert';
}

/**
 * Escapes HTML special characters to prevent XSS when rendering user content.
 */
function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Renders the shared top navigation bar inside #navbar.
 */
function renderNavbar(user, activePage = '') {
  const nav = document.getElementById('navbar');
  if (!nav) return;

  const isAdmin = user && user.role === 'admin';
  const userId = user ? user.id : '';

  nav.className = 'navbar';
  nav.innerHTML = `
    <div class="navbar-inner">
      <a class="brand" href="/dashboard.html">
        <span class="brand-badge">SkillSwap</span>
        <span>Campus Exchange</span>
      </a>
      <div class="nav-links">
        <a class="nav-link ${activePage === 'dashboard' ? 'active' : ''}" href="/dashboard.html">Dashboard</a>
        <a class="nav-link ${activePage === 'my-skills' ? 'active' : ''}" href="/my-skills.html">My Skills</a>
        <a class="nav-link ${activePage === 'matches' ? 'active' : ''}" href="/matches.html">Matches</a>
        <a class="nav-link ${activePage === 'sessions' ? 'active' : ''}" href="/sessions.html">Sessions</a>
        ${isAdmin ? `<a class="nav-link ${activePage === 'admin' ? 'active' : ''}" href="/admin.html">Admin</a>` : ''}
      </div>
      <div class="nav-actions">
        <div class="bell-wrap">
          <button id="bellBtn" class="bell-btn" type="button" title="Notifications">
            🔔
            <span id="bellBadge" class="bell-badge">0</span>
          </button>
          <div id="notifDropdown" class="notif-dropdown">
            <div style="padding: 0.75rem 1rem; font-weight: 600; border-bottom: 1px solid var(--border); display:flex; justify-content:space-between; align-items:center;">
              <span>Notifications</span>
              <button id="markAllReadBtn" type="button" class="btn btn-secondary btn-sm" style="padding:0.2rem 0.5rem; font-size:0.75rem;">Mark all read</button>
            </div>
            <div id="notifList" style="max-height: 320px; overflow-y: auto; color: var(--muted); font-size: 0.88rem;">
              <div style="padding:0.75rem 1rem;">No notifications yet.</div>
            </div>
          </div>
        </div>
        <a class="nav-link ${activePage === 'profile' ? 'active' : ''}" href="/profile.html?id=${userId}">
          ${escapeHtml(user ? user.name : 'Profile')}
        </a>
        <button id="logoutBtn" class="btn btn-secondary btn-sm" type="button">Logout</button>
      </div>
    </div>
  `;

  document.getElementById('logoutBtn')?.addEventListener('click', logout);

  // Initialize shared Socket.IO connection for live alerts and chat
  initSocket();
  loadNotifications();

  window.addEventListener('skillswap:notification', () => {
    loadNotifications();
  });

  document.getElementById('markAllReadBtn')?.addEventListener('click', async (e) => {
    e.stopPropagation();
    try {
      await apiFetch('/api/notifications/read-all', { method: 'PATCH' });
      await loadNotifications();
      window.dispatchEvent(new CustomEvent('skillswap:notifications-updated'));
    } catch {
      // ignore
    }
  });

  const bellBtn = document.getElementById('bellBtn');
  const dropdown = document.getElementById('notifDropdown');
  bellBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    dropdown?.classList.toggle('open');
  });
  document.addEventListener('click', () => {
    dropdown?.classList.remove('open');
  });
}

/**
 * Loads the current user's notifications and updates the navbar bell badge and dropdown.
 */
async function loadNotifications() {
  const badge = document.getElementById('bellBadge');
  const list = document.getElementById('notifList');
  if (!badge || !list || !getToken()) return;

  try {
    const data = await apiFetch('/api/notifications');
    const items = data.notifications || [];
    const unread = Number(data.unread_count || 0);

    if (unread > 0) {
      badge.textContent = unread > 99 ? '99+' : String(unread);
      badge.classList.add('visible');
    } else {
      badge.textContent = '0';
      badge.classList.remove('visible');
    }

    if (!items.length) {
      list.innerHTML = '<div style="padding:0.85rem 1rem;">No notifications yet.</div>';
      return;
    }

    list.innerHTML = items
      .map(
        (n) => `
          <div class="notif-item ${n.is_read ? '' : 'unread'}" data-id="${n.id}" data-link="${escapeHtml(n.link || '')}">
            <div class="notif-msg">${escapeHtml(n.message)}</div>
          </div>
        `
      )
      .join('');

    list.querySelectorAll('.notif-item').forEach((el) => {
      el.addEventListener('click', async () => {
        const id = el.dataset.id;
        const link = el.dataset.link;
        try {
          await apiFetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
        } catch {
          // ignore
        }
        if (link) {
          window.location.href = link;
        } else {
          loadNotifications();
        }
      });
    });
  } catch {
    // ignore background polling error
  }
}
