// public/js/chat.js
let currentUser = null;
let matchId = null;
let currentMatch = null;
const renderedMessageIds = new Set();

(async function initChat() {
  currentUser = await requireAuth();
  if (!currentUser) return;

  renderNavbar(currentUser, 'matches');

  const params = new URLSearchParams(window.location.search);
  matchId = Number(params.get('match'));

  if (!Number.isInteger(matchId) || matchId <= 0) {
    showAlert('chatAlert', 'Missing or invalid match ID in URL.', 'error');
    document.getElementById('chatSubtitle').textContent = 'Invalid match link.';
    return;
  }

  const ok = await loadChatHistory();
  if (!ok) return;

  setupChatSocket();
  setupChatForm();
  setupSessionForm();
  await loadMatchSessions();

  window.addEventListener('skillswap:session', (e) => {
    if (!e.detail || Number(e.detail.match_id) === matchId) {
      loadMatchSessions();
    }
  });
})();

async function loadChatHistory() {
  try {
    const data = await apiFetch(`/api/matches/${matchId}/messages`);
    const { match, messages } = data;
    currentMatch = match;

    document.getElementById('chatTitle').textContent = `Chat with ${match.other_user_name}`;
    const skillParts = [`Learning/Teaching: ${match.skill_requested_name}`];
    if (match.skill_offered_name) {
      skillParts.push(`Swap: ${match.skill_offered_name}`);
    }
    document.getElementById('chatSubtitle').textContent = skillParts.join(' • ');
    document.getElementById('chatWorkspace').style.display = 'grid';

    populateSessionSelectors(match);

    const box = document.getElementById('chatMessages');
    if (!messages.length) {
      box.innerHTML =
        '<div class="empty-state">No messages yet. Say hello and plan your skill swap!</div>';
      return true;
    }

    box.innerHTML = '';
    messages.forEach((msg) => appendMessage(msg, false));
    scrollToBottom();
    return true;
  } catch (err) {
    showAlert('chatAlert', err.message, 'error');
    document.getElementById('chatSubtitle').textContent = 'Unable to open chat.';
    document.getElementById('chatWorkspace').style.display = 'none';
    return false;
  }
}

async function populateSessionSelectors(match) {
  const skillSelect = document.getElementById('sessionSkill');
  const teacherSelect = document.getElementById('sessionTeacher');

  teacherSelect.innerHTML = `
    <option value="${match.partner_id}">${escapeHtml(match.partner_name)}</option>
    <option value="${match.requester_id}">${escapeHtml(match.requester_name)}</option>
  `;

  try {
    const allSkillsData = await apiFetch('/api/skills');
    const allSkills = allSkillsData.skills || [];
    const priorityIds = new Set(
      [match.skill_requested_id, match.skill_offered_id].filter(Boolean)
    );
    const sorted = [
      ...allSkills.filter((s) => priorityIds.has(s.id)),
      ...allSkills.filter((s) => !priorityIds.has(s.id)),
    ];
    skillSelect.innerHTML = sorted
      .map((s) => `<option value="${s.id}">${escapeHtml(s.name)}</option>`)
      .join('');
  } catch {
    skillSelect.innerHTML = `<option value="${match.skill_requested_id}">${escapeHtml(match.skill_requested_name)}</option>`;
  }
}

function setupSessionForm() {
  const form = document.getElementById('proposeSessionForm');
  const btn = document.getElementById('proposeSessionBtn');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideAlert('sessionFormAlert');

    const skill_id = Number(document.getElementById('sessionSkill').value);
    const teacher_id = Number(document.getElementById('sessionTeacher').value);
    const scheduled_at = document.getElementById('sessionDateTime').value;
    const mode = document.getElementById('sessionMode').value;
    const location = document.getElementById('sessionLocation').value.trim();

    if (!skill_id || !teacher_id || !scheduled_at || !location) {
      showAlert('sessionFormAlert', 'Please fill in all session fields.', 'error');
      return;
    }

    btn.disabled = true;
    btn.textContent = 'Proposing...';

    try {
      await apiFetch('/api/sessions', {
        method: 'POST',
        body: JSON.stringify({
          match_id: matchId,
          skill_id,
          teacher_id,
          scheduled_at,
          mode,
          location,
        }),
      });
      showAlert('sessionFormAlert', 'Session proposed!', 'success');
      showToast('Session proposal sent!', 'success');
      document.getElementById('sessionLocation').value = '';
      await loadMatchSessions();
    } catch (err) {
      showAlert('sessionFormAlert', err.message, 'error');
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Propose Session';
    }
  });
}

async function loadMatchSessions() {
  const container = document.getElementById('matchSessionsList');
  try {
    const data = await apiFetch(`/api/sessions?match_id=${matchId}`);
    const sessions = data.sessions || [];
    if (!sessions.length) {
      container.innerHTML = '<div class="empty-state" style="padding:1rem;">No sessions proposed yet.</div>';
      return;
    }

    container.innerHTML = sessions
      .map(
        (s) => `
          <div style="border:1px solid var(--border); border-radius:8px; padding:0.75rem; background:var(--bg); font-size:0.88rem;">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <strong>${escapeHtml(s.skill_name)}</strong>
              <span class="status-badge status-${escapeHtml(s.status)}">${escapeHtml(s.status)}</span>
            </div>
            <div style="color:var(--muted); margin-top:0.25rem;">
              Teacher: ${escapeHtml(s.teacher_name)} • ${escapeHtml(s.mode === 'online' ? 'Online' : 'In Person')}
            </div>
            <div style="color:var(--muted);">
              ${escapeHtml(new Date(s.scheduled_at).toLocaleString())} • ${escapeHtml(s.location || '')}
            </div>
            <div style="margin-top:0.45rem;">
              <a href="/sessions.html" style="font-weight:600;">Manage in Sessions →</a>
            </div>
          </div>
        `
      )
      .join('');
  } catch {
    container.innerHTML = '<div class="empty-state" style="padding:1rem;">Could not load sessions.</div>';
  }
}

function setupChatSocket() {
  const socket = getSocket();
  if (!socket) return;

  const joinRoom = () => {
    socket.emit('join_match', matchId);
  };

  if (socket.connected) {
    joinRoom();
  }
  socket.on('connect', joinRoom);

  socket.on('chat_message', (msg) => {
    if (Number(msg.match_id) !== matchId) return;
    appendMessage(msg, true);
  });

  socket.on('chat_error', (payload) => {
    if (payload && payload.error) {
      showAlert('chatAlert', payload.error, 'error');
    }
  });
}

function setupChatForm() {
  const form = document.getElementById('chatForm');
  const input = document.getElementById('messageInput');
  const counter = document.getElementById('charCount');
  const sendBtn = document.getElementById('sendMsgBtn');

  input.addEventListener('input', () => {
    counter.textContent = String(input.value.length);
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideAlert('chatAlert');

    const body = input.value.trim();
    if (!body) return;
    if (body.length > 1000) {
      showAlert('chatAlert', 'Message cannot exceed 1000 characters.', 'error');
      return;
    }

    sendBtn.disabled = true;
    try {
      const data = await apiFetch(`/api/matches/${matchId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ body }),
      });
      input.value = '';
      counter.textContent = '0';
      // Append immediately if Socket.IO event hasn't arrived yet (deduped by id)
      if (data && data.message) {
        appendMessage(data.message, true);
      }
    } catch (err) {
      showAlert('chatAlert', err.message, 'error');
      showToast(err.message, 'error');
    } finally {
      sendBtn.disabled = false;
      input.focus();
    }
  });
}

function appendMessage(msg, shouldScroll = true) {
  if (renderedMessageIds.has(msg.id)) return;
  renderedMessageIds.add(msg.id);

  const box = document.getElementById('chatMessages');
  const empty = box.querySelector('.empty-state');
  if (empty) empty.remove();

  const isMine = currentUser && Number(msg.sender_id) === Number(currentUser.id);
  const timeText = formatChatTime(msg.created_at);

  const wrapper = document.createElement('div');
  wrapper.className = `chat-msg ${isMine ? 'mine' : 'theirs'}`;
  wrapper.innerHTML = `
    <div class="chat-msg-meta">
      <strong>${isMine ? 'You' : escapeHtml(msg.sender_name)}</strong>
      <span>${escapeHtml(timeText)}</span>
    </div>
    <div class="chat-msg-body">${escapeHtml(msg.body)}</div>
  `;

  box.appendChild(wrapper);
  if (shouldScroll) {
    scrollToBottom();
  }
}

function formatChatTime(ts) {
  if (!ts) return '';
  const iso = ts.includes('T') ? ts : ts.replace(' ', 'T') + 'Z';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return ts;
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function scrollToBottom() {
  const box = document.getElementById('chatMessages');
  box.scrollTop = box.scrollHeight;
}
