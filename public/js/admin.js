// public/js/admin.js
const chartInstances = {};

(async function initAdmin() {
  const user = await requireAuth({ adminOnly: true });
  if (!user) return;

  renderNavbar(user, 'admin');
  setupTabs();
  setupAddSkillForm();

  await Promise.all([loadStats(), loadUsers(), loadAdminSkills()]);
})();

function setupTabs() {
  const tabs = ['dashboard', 'users', 'skills'];
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.tab;
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      tabs.forEach((t) => {
        const el = document.getElementById(`tab-${t}`);
        if (el) el.style.display = t === target ? 'block' : 'none';
      });
    });
  });
}

async function loadStats() {
  try {
    const data = await apiFetch('/api/admin/stats');
    document.getElementById('statStudents').textContent = String(data.summary.total_students || 0);
    document.getElementById('statMatches').textContent = String(data.summary.accepted_matches || 0);
    document.getElementById('statCompleted').textContent = String(data.summary.completed_sessions || 0);

    if (typeof window.Chart !== 'function') return;

    renderBarChart(
      'chartTopTaught',
      (data.top_taught || []).map((r) => r.name),
      (data.top_taught || []).map((r) => r.count),
      'Teachers',
      '#0d9488'
    );

    renderBarChart(
      'chartTopWanted',
      (data.top_wanted || []).map((r) => r.name),
      (data.top_wanted || []).map((r) => r.count),
      'Learners',
      '#0284c7'
    );

    renderLineChart(
      'chartWeeklySessions',
      (data.sessions_per_week || []).map((r) => `Wk ${r.week_label}`),
      (data.sessions_per_week || []).map((r) => r.count),
      'Completed Sessions'
    );

    renderBarChart(
      'chartTopTeachers',
      (data.top_teachers || []).map((r) => r.name),
      (data.top_teachers || []).map((r) => r.avg_rating),
      'Avg Rating (out of 5)',
      '#059669',
      5
    );
  } catch (err) {
    showAlert('adminAlert', err.message, 'error');
  }
}

function renderBarChart(canvasId, labels, values, label, color, maxY = undefined) {
  const ctx = document.getElementById(canvasId);
  if (!ctx) return;
  if (chartInstances[canvasId]) {
    chartInstances[canvasId].destroy();
  }

  chartInstances[canvasId] = new window.Chart(ctx, {
    type: 'bar',
    data: {
      labels: labels.length ? labels : ['No data yet'],
      datasets: [
        {
          label,
          data: values.length ? values : [0],
          backgroundColor: color,
          borderRadius: 6,
        },
      ],
    },
    options: {
      responsive: true,
      plugins: { legend: { display: false } },
      scales: {
        y: {
          beginAtZero: true,
          ...(maxY ? { max: maxY } : { ticks: { precision: 0 } }),
        },
      },
    },
  });
}

function renderLineChart(canvasId, labels, values, label) {
  const ctx = document.getElementById(canvasId);
  if (!ctx) return;
  if (chartInstances[canvasId]) {
    chartInstances[canvasId].destroy();
  }

  chartInstances[canvasId] = new window.Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label,
          data: values,
          borderColor: '#0f766e',
          backgroundColor: 'rgba(20, 184, 166, 0.18)',
          fill: true,
          tension: 0.3,
        },
      ],
    },
    options: {
      responsive: true,
      plugins: { legend: { display: false } },
      scales: {
        y: { beginAtZero: true, ticks: { precision: 0 } },
      },
    },
  });
}

async function loadUsers() {
  const tbody = document.getElementById('usersTableBody');
  try {
    const data = await apiFetch('/api/admin/users');
    const users = data.users || [];

    if (!users.length) {
      tbody.innerHTML = '<tr><td colspan="7">No users found.</td></tr>';
      return;
    }

    tbody.innerHTML = users
      .map((u) => {
        const statusBadge = u.is_blocked
          ? '<span class="status-badge status-declined">Blocked</span>'
          : '<span class="status-badge status-confirmed">Active</span>';
        const actionBtn =
          u.role === 'admin'
            ? '<span style="color:var(--muted); font-size:0.85rem;">Admin</span>'
            : `<button class="btn btn-sm ${
                u.is_blocked ? 'btn-secondary' : 'btn-danger'
              } btn-toggle-block" data-id="${u.id}" type="button">
                ${u.is_blocked ? 'Unblock' : 'Block'}
              </button>`;

        return `
          <tr>
            <td>${u.id}</td>
            <td><a href="/profile.html?id=${u.id}">${escapeHtml(u.name)}</a></td>
            <td>${escapeHtml(u.email)}</td>
            <td>${escapeHtml(u.department || '-')} ${u.year ? `• Y${u.year}` : ''}</td>
            <td>${escapeHtml(u.role)}</td>
            <td>${statusBadge}</td>
            <td>${actionBtn}</td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('.btn-toggle-block').forEach((btn) => {
      btn.addEventListener('click', () => toggleBlockUser(btn.dataset.id));
    });
  } catch (err) {
    showAlert('adminAlert', err.message, 'error');
  }
}

async function toggleBlockUser(userId) {
  hideAlert('adminAlert');
  try {
    const data = await apiFetch(`/api/admin/users/${userId}/block`, { method: 'PATCH' });
    const msg = `${data.user.name} has been ${data.user.is_blocked ? 'blocked' : 'unblocked'}.`;
    showAlert('adminAlert', msg, 'success');
    showToast(msg, 'success');
    await loadUsers();
  } catch (err) {
    showAlert('adminAlert', err.message, 'error');
    showToast(err.message, 'error');
  }
}

function setupAddSkillForm() {
  const form = document.getElementById('addAdminSkillForm');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideAlert('adminAlert');

    const name = document.getElementById('newSkillName').value.trim();
    const category = document.getElementById('newSkillCategory').value.trim();

    if (!name || !category) {
      showAlert('adminAlert', 'Skill name and category are required.', 'error');
      return;
    }

    try {
      await apiFetch('/api/admin/skills', {
        method: 'POST',
        body: JSON.stringify({ name, category }),
      });
      document.getElementById('newSkillName').value = '';
      document.getElementById('newSkillCategory').value = '';
      showAlert('adminAlert', 'Skill added to catalog.', 'success');
      showToast('Skill added!', 'success');
      await Promise.all([loadAdminSkills(), loadStats()]);
    } catch (err) {
      showAlert('adminAlert', err.message, 'error');
      showToast(err.message, 'error');
    }
  });
}

async function loadAdminSkills() {
  const tbody = document.getElementById('skillsTableBody');
  try {
    const data = await apiFetch('/api/skills');
    const skills = data.skills || [];

    if (!skills.length) {
      tbody.innerHTML = '<tr><td colspan="4">No skills in catalog.</td></tr>';
      return;
    }

    tbody.innerHTML = skills
      .map(
        (s) => `
          <tr>
            <td>${s.id}</td>
            <td>${escapeHtml(s.name)}</td>
            <td><span class="chip chip-teach">${escapeHtml(s.category)}</span></td>
            <td>
              <button class="btn btn-danger btn-sm btn-del-skill" data-id="${s.id}" type="button">
                Delete
              </button>
            </td>
          </tr>
        `
      )
      .join('');

    tbody.querySelectorAll('.btn-del-skill').forEach((btn) => {
      btn.addEventListener('click', () => deleteSkill(btn.dataset.id));
    });
  } catch (err) {
    showAlert('adminAlert', err.message, 'error');
  }
}

async function deleteSkill(skillId) {
  hideAlert('adminAlert');
  try {
    const data = await apiFetch(`/api/admin/skills/${skillId}`, { method: 'DELETE' });
    showAlert('adminAlert', data.message || 'Skill deleted.', 'success');
    showToast('Skill deleted.', 'success');
    await Promise.all([loadAdminSkills(), loadStats()]);
  } catch (err) {
    showAlert('adminAlert', err.message, 'error');
    showToast(err.message, 'error');
  }
}
