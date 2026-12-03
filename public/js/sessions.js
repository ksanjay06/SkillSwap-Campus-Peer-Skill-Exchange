// public/js/sessions.js
let currentUser = null;

(async function initSessions() {
  currentUser = await requireAuth();
  if (!currentUser) return;

  renderNavbar(currentUser, 'sessions');
  await loadSessions();

  window.addEventListener('skillswap:session', () => {
    loadSessions();
  });
})();

async function loadSessions() {
  const container = document.getElementById('sessionsList');
  try {
    const data = await apiFetch('/api/sessions');
    const sessions = data.sessions || [];

    if (!sessions.length) {
      container.innerHTML =
        '<div class="empty-state" style="grid-column: 1 / -1;">No sessions yet. Open an accepted match chat to propose a session!</div>';
      return;
    }

    container.innerHTML = sessions.map(renderSessionCard).join('');

    container.querySelectorAll('.btn-session-confirm').forEach((btn) => {
      btn.addEventListener('click', () => respondSession(btn.dataset.id, 'confirm'));
    });
    container.querySelectorAll('.btn-session-decline').forEach((btn) => {
      btn.addEventListener('click', () => respondSession(btn.dataset.id, 'decline'));
    });
    container.querySelectorAll('.btn-session-cancel').forEach((btn) => {
      btn.addEventListener('click', () => cancelSession(btn.dataset.id));
    });
    container.querySelectorAll('.btn-session-complete').forEach((btn) => {
      btn.addEventListener('click', () => completeSession(btn.dataset.id));
    });
    container.querySelectorAll('.rating-form').forEach((form) => {
      form.addEventListener('submit', handleRatingSubmit);
    });
  } catch (err) {
    showAlert('sessionsAlert', err.message, 'error');
    container.innerHTML = '<div class="empty-state">Unable to load sessions.</div>';
  }
}

function renderSessionCard(s) {
  const isTeacher = Number(s.teacher_id) === Number(currentUser.id);
  const partnerId = isTeacher ? s.learner_id : s.teacher_id;
  const partnerName = isTeacher ? s.learner_name : s.teacher_name;
  const canRespond = s.status === 'proposed' && Number(s.proposed_by) !== Number(currentUser.id);
  const canCancel = s.status === 'proposed' || s.status === 'confirmed';
  const canComplete = s.status === 'confirmed';
  const canRate = s.status === 'completed' && !s.my_rating_stars;

  const whenText = formatDateTime(s.scheduled_at);
  const modeLabel = s.mode === 'online' ? 'Online' : 'In Person';

  let actionsHtml = '';
  if (canRespond) {
    actionsHtml += `
      <button class="btn btn-primary btn-sm btn-session-confirm" data-id="${s.id}" type="button">Confirm</button>
      <button class="btn btn-danger btn-sm btn-session-decline" data-id="${s.id}" type="button">Decline</button>
    `;
  }
  if (canComplete) {
    actionsHtml += `
      <button class="btn btn-primary btn-sm btn-session-complete" data-id="${s.id}" type="button">Mark Completed</button>
    `;
  }
  if (canCancel) {
    actionsHtml += `
      <button class="btn btn-secondary btn-sm btn-session-cancel" data-id="${s.id}" type="button">Cancel</button>
    `;
  }

  let ratingHtml = '';
  if (s.status === 'completed') {
    if (s.my_rating_stars) {
      ratingHtml = `
        <div class="rating-box">
          <strong>Your rating:</strong> ★ ${s.my_rating_stars}/5
          ${s.my_rating_comment ? `<div style="color:var(--muted); margin-top:0.2rem;">"${escapeHtml(s.my_rating_comment)}"</div>` : ''}
        </div>
      `;
    } else if (canRate) {
      ratingHtml = `
        <form class="rating-form rating-box" data-session-id="${s.id}">
          <div style="font-weight:600; margin-bottom:0.4rem;">Rate ${escapeHtml(partnerName)}</div>
          <div class="grid grid-2" style="gap:0.5rem;">
            <div>
              <label for="stars_${s.id}" style="font-size:0.8rem;">Stars (1–5)</label>
              <select id="stars_${s.id}" name="stars" required>
                <option value="5">5 - Excellent</option>
                <option value="4">4 - Good</option>
                <option value="3">3 - Okay</option>
                <option value="2">2 - Needs work</option>
                <option value="1">1 - Poor</option>
              </select>
            </div>
            <div>
              <label for="comment_${s.id}" style="font-size:0.8rem;">Comment (optional)</label>
              <input id="comment_${s.id}" name="comment" type="text" maxlength="500" placeholder="Great session!" />
            </div>
          </div>
          <button type="submit" class="btn btn-primary btn-sm" style="margin-top:0.5rem;">Submit Rating</button>
        </form>
      `;
    }
  }

  return `
    <div class="card" style="margin-top:0;">
      <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:0.5rem;">
        <div>
          <span class="chip chip-teach">${escapeHtml(s.skill_name)}</span>
          <div style="margin-top:0.4rem; font-weight:700;">
            With <a href="/profile.html?id=${partnerId}">${escapeHtml(partnerName)}</a>
          </div>
        </div>
        <span class="status-badge status-${escapeHtml(s.status)}">${escapeHtml(s.status)}</span>
      </div>

      <div style="margin-top:0.65rem; font-size:0.9rem; color:var(--muted);">
        <div><strong>Role:</strong> ${isTeacher ? 'You teach' : 'You learn'}</div>
        <div><strong>When:</strong> ${escapeHtml(whenText)}</div>
        <div><strong>Mode:</strong> ${modeLabel} • <strong>Where:</strong> ${escapeHtml(s.location || 'TBD')}</div>
        <div><strong>Proposed by:</strong> ${escapeHtml(s.proposed_by_name)}</div>
      </div>

      <div style="display:flex; gap:0.5rem; flex-wrap:wrap; margin-top:0.9rem;">
        <a class="btn btn-secondary btn-sm" href="/chat.html?match=${s.match_id}">Open Chat</a>
        ${actionsHtml}
      </div>

      ${ratingHtml}
    </div>
  `;
}

function formatDateTime(dt) {
  if (!dt) return '';
  const d = new Date(dt);
  if (Number.isNaN(d.getTime())) return dt;
  return d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

async function respondSession(sessionId, action) {
  hideAlert('sessionsAlert');
  try {
    await apiFetch(`/api/sessions/${sessionId}/respond`, {
      method: 'PATCH',
      body: JSON.stringify({ action }),
    });
    const msg = action === 'confirm' ? 'Session confirmed!' : 'Session declined.';
    showAlert('sessionsAlert', msg, 'success');
    showToast(msg, 'success');
    await loadSessions();
  } catch (err) {
    showAlert('sessionsAlert', err.message, 'error');
    showToast(err.message, 'error');
  }
}

async function cancelSession(sessionId) {
  hideAlert('sessionsAlert');
  try {
    await apiFetch(`/api/sessions/${sessionId}/cancel`, { method: 'PATCH' });
    showAlert('sessionsAlert', 'Session cancelled.', 'success');
    showToast('Session cancelled.', 'success');
    await loadSessions();
  } catch (err) {
    showAlert('sessionsAlert', err.message, 'error');
    showToast(err.message, 'error');
  }
}

async function completeSession(sessionId) {
  hideAlert('sessionsAlert');
  try {
    await apiFetch(`/api/sessions/${sessionId}/complete`, { method: 'PATCH' });
    showAlert('sessionsAlert', 'Session marked completed! You can now rate your partner.', 'success');
    showToast('Session completed!', 'success');
    await loadSessions();
  } catch (err) {
    showAlert('sessionsAlert', err.message, 'error');
    showToast(err.message, 'error');
  }
}

async function handleRatingSubmit(e) {
  e.preventDefault();
  hideAlert('sessionsAlert');
  const form = e.currentTarget;
  const sessionId = Number(form.dataset.sessionId);
  const stars = Number(form.querySelector('select[name="stars"]').value);
  const comment = form.querySelector('input[name="comment"]').value.trim();

  try {
    await apiFetch('/api/ratings', {
      method: 'POST',
      body: JSON.stringify({ session_id: sessionId, stars, comment }),
    });
    showAlert('sessionsAlert', 'Rating submitted! Thank you.', 'success');
    showToast('Rating submitted!', 'success');
    await loadSessions();
  } catch (err) {
    showAlert('sessionsAlert', err.message, 'error');
    showToast(err.message, 'error');
  }
}
