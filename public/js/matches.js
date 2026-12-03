// public/js/matches.js
let currentTab = 'incoming';

(async function initMatches() {
  const user = await requireAuth();
  if (!user) return;

  renderNavbar(user, 'matches');

  // Support optional ?tab= query param
  const params = new URLSearchParams(window.location.search);
  const tabParam = params.get('tab');
  if (tabParam && ['incoming', 'outgoing', 'accepted'].includes(tabParam)) {
    currentTab = tabParam;
  }

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === currentTab);
    btn.addEventListener('click', () => {
      currentTab = btn.dataset.tab;
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      loadMatches(currentTab);
    });
  });

  await loadMatches(currentTab);

  // Refresh the current tab automatically when a live match event arrives
  window.addEventListener('skillswap:match', () => {
    loadMatches(currentTab);
  });
})();

async function loadMatches(tab) {
  const container = document.getElementById('matchesList');
  container.innerHTML = '<div class="empty-state">Loading...</div>';

  try {
    const data = await apiFetch(`/api/matches?tab=${encodeURIComponent(tab)}`);
    const matches = data.matches || [];

    if (!matches.length) {
      const emptyMessages = {
        incoming: 'No incoming match requests right now.',
        outgoing: 'No outgoing match requests pending. Check your Dashboard for suggestions!',
        accepted: 'No accepted matches yet. Accept an incoming request or send one from your Dashboard.',
      };
      container.innerHTML = `<div class="empty-state" style="grid-column: 1 / -1;">${emptyMessages[tab]}</div>`;
      return;
    }

    container.innerHTML = matches.map((m) => renderMatchCard(m, tab)).join('');

    // Wire action buttons
    container.querySelectorAll('.btn-accept').forEach((btn) => {
      btn.addEventListener('click', () => respondMatch(btn.dataset.id, 'accept'));
    });
    container.querySelectorAll('.btn-decline').forEach((btn) => {
      btn.addEventListener('click', () => respondMatch(btn.dataset.id, 'decline'));
    });
  } catch (err) {
    showAlert('matchesAlert', err.message, 'error');
    container.innerHTML = '<div class="empty-state">Unable to load matches.</div>';
  }
}

function renderMatchCard(m, tab) {
  const meta = [m.other_user_department, m.other_user_year ? `Year ${m.other_user_year}` : '']
    .filter(Boolean)
    .join(' • ');

  const isSwap = Boolean(m.skill_offered_name);
  const badgeHtml = isSwap
    ? '<span class="chip chip-mutual">Mutual Swap</span>'
    : '<span class="chip chip-oneway">One-Way Help</span>';

  let skillsHtml = '';
  if (tab === 'incoming') {
    skillsHtml = `
      <p style="margin-top:0.5rem; font-size:0.92rem;">
        <strong>Wants to learn from you:</strong>
        <span class="chip chip-teach">${escapeHtml(m.skill_requested_name)}</span>
      </p>
      ${
        m.skill_offered_name
          ? `<p style="margin-top:0.4rem; font-size:0.92rem;">
               <strong>Offers to teach you:</strong>
               <span class="chip chip-learn">${escapeHtml(m.skill_offered_name)}</span>
             </p>`
          : ''
      }
    `;
  } else if (tab === 'outgoing') {
    skillsHtml = `
      <p style="margin-top:0.5rem; font-size:0.92rem;">
        <strong>You want to learn:</strong>
        <span class="chip chip-learn">${escapeHtml(m.skill_requested_name)}</span>
      </p>
      ${
        m.skill_offered_name
          ? `<p style="margin-top:0.4rem; font-size:0.92rem;">
               <strong>You offered to teach:</strong>
               <span class="chip chip-teach">${escapeHtml(m.skill_offered_name)}</span>
             </p>`
          : ''
      }
    `;
  } else {
    const learnLabel = m.direction === 'outgoing' ? 'You learn' : 'They learn';
    const teachLabel = m.direction === 'outgoing' ? 'You teach' : 'They teach';
    skillsHtml = `
      <p style="margin-top:0.5rem; font-size:0.92rem;">
        <strong>${learnLabel}:</strong>
        <span class="chip chip-learn">${escapeHtml(m.skill_requested_name)}</span>
      </p>
      ${
        m.skill_offered_name
          ? `<p style="margin-top:0.4rem; font-size:0.92rem;">
               <strong>${teachLabel}:</strong>
               <span class="chip chip-teach">${escapeHtml(m.skill_offered_name)}</span>
             </p>`
          : ''
      }
    `;
  }

  let actionsHtml = '';
  if (tab === 'incoming') {
    actionsHtml = `
      <div style="display:flex; gap:0.5rem; margin-top:1rem;">
        <button class="btn btn-primary btn-sm btn-accept" data-id="${m.id}" type="button">Accept</button>
        <button class="btn btn-danger btn-sm btn-decline" data-id="${m.id}" type="button">Decline</button>
      </div>
    `;
  } else if (tab === 'outgoing') {
    actionsHtml = `
      <div style="margin-top:1rem; font-size:0.85rem; color:var(--muted);">
        Status: <strong>Pending response</strong>
      </div>
    `;
  } else {
    actionsHtml = `
      <div style="margin-top:1rem;">
        <a class="btn btn-primary btn-sm" href="/chat.html?match=${m.id}">Open chat</a>
      </div>
    `;
  }

  return `
    <div class="card">
      <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:0.5rem;">
        <div>
          <a href="/profile.html?id=${m.other_user_id}" style="font-weight:700; font-size:1.05rem;">
            ${escapeHtml(m.other_user_name)}
          </a>
          <div style="color:var(--muted); font-size:0.85rem;">${escapeHtml(meta)}</div>
        </div>
        ${badgeHtml}
      </div>
      ${skillsHtml}
      ${actionsHtml}
    </div>
  `;
}

async function respondMatch(matchId, action) {
  hideAlert('matchesAlert');
  try {
    await apiFetch(`/api/matches/${matchId}/respond`, {
      method: 'PATCH',
      body: JSON.stringify({ action }),
    });
    const msg = action === 'accept' ? 'Match accepted! You can now chat.' : 'Match declined.';
    showAlert('matchesAlert', msg, 'success');
    showToast(msg, 'success');
    await loadMatches(currentTab);
  } catch (err) {
    showAlert('matchesAlert', err.message, 'error');
    showToast(err.message, 'error');
  }
}
