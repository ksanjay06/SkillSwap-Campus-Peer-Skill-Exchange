// public/js/dashboard.js
let myTeachSkills = [];

(async function initDashboard() {
  const user = await requireAuth();
  if (!user) return;

  renderNavbar(user, 'dashboard');

  document.getElementById('welcomeHeading').textContent = `Welcome, ${user.name}`;
  const deptText = user.department ? user.department : 'Campus';
  const yearText = user.year ? `Year ${user.year}` : '';
  document.getElementById('userMeta').textContent = [deptText, yearText, user.role]
    .filter(Boolean)
    .join(' • ');

  await loadDashboardData();

  window.addEventListener('skillswap:match', () => {
    loadDashboardData();
  });
  window.addEventListener('skillswap:session', () => {
    loadCounts();
  });
  window.addEventListener('skillswap:notification', () => {
    loadCounts();
  });
  window.addEventListener('skillswap:notifications-updated', () => {
    loadCounts();
  });
})();

async function loadDashboardData() {
  await Promise.all([loadCounts(), loadMyTeachSkills(), loadSuggestions()]);
}

async function loadCounts() {
  try {
    const [incoming, sessionsData, notifData] = await Promise.all([
      apiFetch('/api/matches?tab=incoming'),
      apiFetch('/api/sessions'),
      apiFetch('/api/notifications'),
    ]);
    document.getElementById('pendingCount').textContent = String((incoming.matches || []).length);
    const upcoming = (sessionsData.sessions || []).filter(
      (s) => s.status === 'proposed' || s.status === 'confirmed'
    );
    document.getElementById('sessionsCount').textContent = String(upcoming.length);
    document.getElementById('unreadCount').textContent = String(notifData.unread_count || 0);
  } catch {
    document.getElementById('pendingCount').textContent = '0';
    document.getElementById('sessionsCount').textContent = '0';
    document.getElementById('unreadCount').textContent = '0';
  }
}

async function loadMyTeachSkills() {
  try {
    const data = await apiFetch('/api/my-skills');
    myTeachSkills = data.teach || [];
  } catch {
    myTeachSkills = [];
  }
}

async function loadSuggestions() {
  const container = document.getElementById('suggestionsContainer');
  try {
    const data = await apiFetch('/api/suggestions');
    const suggestions = data.suggestions || [];

    if (!suggestions.length) {
      container.className = 'empty-state';
      container.innerHTML =
        'No suggestions yet - add skills you can teach and want to learn.';
      return;
    }

    container.className = 'grid grid-2';
    container.innerHTML = suggestions.map((s, idx) => renderSuggestionCard(s, idx)).join('');

    container.querySelectorAll('.btn-request-match').forEach((btn) => {
      btn.addEventListener('click', () => handleRequestMatch(btn));
    });
  } catch (err) {
    container.className = 'empty-state';
    container.textContent = err.message;
  }
}

function renderSuggestionCard(s, idx) {
  const meta = [s.department, s.year ? `Year ${s.year}` : ''].filter(Boolean).join(' • ');
  const ratingText =
    s.rating_count > 0 ? `★ ${s.avg_rating.toFixed(1)} (${s.rating_count})` : 'No ratings yet';
  const swapBadge = s.is_mutual
    ? '<span class="chip chip-mutual">Mutual Swap (2 pts)</span>'
    : '<span class="chip chip-oneway">One-Way (1 pt)</span>';

  const offerSelectId = `offerSkill_${idx}`;
  let offerSection = '';
  if (s.is_mutual && s.skill_you_teach_them) {
    offerSection = `
      <p style="margin-top:0.4rem; font-size:0.92rem;">
        <strong>You can teach them:</strong>
        <span class="chip chip-learn">${escapeHtml(s.skill_you_teach_them.name)}</span>
      </p>
    `;
  } else if (myTeachSkills.length > 0) {
    offerSection = `
      <div class="form-group" style="margin-top:0.65rem; margin-bottom:0.5rem;">
        <label for="${offerSelectId}" style="font-size:0.82rem; font-weight:600;">
          Optional skill to offer in return
        </label>
        <select id="${offerSelectId}" class="offer-select">
          <option value="">One-way request (no skill offered)</option>
          ${myTeachSkills
            .map((sk) => `<option value="${sk.skill_id}">${escapeHtml(sk.name)}</option>`)
            .join('')}
        </select>
      </div>
    `;
  }

  return `
    <div class="card" style="margin-top:0;">
      <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:0.5rem;">
        <div>
          <a href="/profile.html?id=${s.id}" style="font-weight:700; font-size:1.05rem;">
            ${escapeHtml(s.name)}
          </a>
          <div style="color:var(--muted); font-size:0.85rem;">${escapeHtml(meta)} • ${ratingText}</div>
        </div>
        ${swapBadge}
      </div>

      <p style="margin-top:0.6rem; font-size:0.92rem;">
        <strong>Teaches you:</strong>
        <span class="chip chip-teach">${escapeHtml(s.skill_they_teach.name)}</span>
      </p>

      ${offerSection}

      <div style="margin-top:0.9rem;">
        <button
          type="button"
          class="btn btn-primary btn-sm btn-request-match"
          data-partner-id="${s.id}"
          data-skill-requested-id="${s.skill_they_teach.id}"
          data-skill-offered-id="${s.skill_you_teach_them ? s.skill_you_teach_them.id : ''}"
          data-offer-select="${offerSelectId}"
        >
          Request Match
        </button>
      </div>
    </div>
  `;
}

async function handleRequestMatch(btn) {
  const partnerId = Number(btn.dataset.partnerId);
  const skillRequestedId = Number(btn.dataset.skillRequestedId);

  let skillOfferedId = btn.dataset.skillOfferedId ? Number(btn.dataset.skillOfferedId) : null;
  if (!skillOfferedId && btn.dataset.offerSelect) {
    const selectEl = document.getElementById(btn.dataset.offerSelect);
    if (selectEl && selectEl.value) {
      skillOfferedId = Number(selectEl.value);
    }
  }

  btn.disabled = true;
  btn.textContent = 'Sending...';

  try {
    await apiFetch('/api/matches', {
      method: 'POST',
      body: JSON.stringify({
        partner_id: partnerId,
        skill_requested_id: skillRequestedId,
        skill_offered_id: skillOfferedId,
      }),
    });
    showToast('Match request sent!', 'success');
    await loadDashboardData();
  } catch (err) {
    showToast(err.message, 'error');
    btn.disabled = false;
    btn.textContent = 'Request Match';
  }
}
