// public/js/profile.js
let currentUser = null;
let targetUserId = null;

(async function initProfile() {
  currentUser = await requireAuth();
  if (!currentUser) return;

  renderNavbar(currentUser, 'profile');

  const params = new URLSearchParams(window.location.search);
  const idParam = Number(params.get('id'));
  targetUserId = Number.isInteger(idParam) && idParam > 0 ? idParam : currentUser.id;

  await loadProfile();
  setupEditForm();
})();

async function loadProfile() {
  try {
    const data = await apiFetch(`/api/users/${targetUserId}`);
    const { user, teach, learn, avg_rating, rating_count, reviews } = data;

    document.getElementById('profileName').textContent = user.name;
    const meta = [user.department, user.year ? `Year ${user.year}` : '', user.role]
      .filter(Boolean)
      .join(' • ');
    document.getElementById('profileMeta').textContent = meta;

    document.getElementById('profileBio').textContent =
      user.bio || 'No bio added yet.';

    document.getElementById('profileRatingSummary').textContent =
      rating_count > 0
        ? `★ ${Number(avg_rating).toFixed(1)} / 5 (${rating_count} review${rating_count > 1 ? 's' : ''})`
        : 'No ratings yet';

    renderSkills('profileTeach', teach, 'teach');
    renderSkills('profileLearn', learn, 'learn');
    renderReviews(reviews);

    // Show Edit Profile section only when viewing own profile
    if (Number(user.id) === Number(currentUser.id)) {
      document.getElementById('editProfileCard').style.display = 'block';
      document.getElementById('editName').value = user.name || '';
      document.getElementById('editDepartment').value = user.department || '';
      document.getElementById('editYear').value = String(user.year || 1);
      document.getElementById('editBio').value = user.bio || '';
    }
  } catch (err) {
    showAlert('profileAlert', err.message, 'error');
    document.getElementById('profileName').textContent = 'Profile not found';
  }
}

function renderSkills(containerId, skills, type) {
  const container = document.getElementById(containerId);
  if (!skills || !skills.length) {
    container.innerHTML = `<div class="empty-state" style="width:100%;">${
      type === 'teach' ? 'No teaching skills listed.' : 'No learning goals listed.'
    }</div>`;
    return;
  }

  const cls = type === 'teach' ? 'chip-teach' : 'chip-learn';
  container.innerHTML = skills
    .map(
      (s) => `
        <span class="chip ${cls}">
          <span>${escapeHtml(s.name)}</span>
          <span class="chip-level">${escapeHtml(s.level)}</span>
        </span>
      `
    )
    .join('');
}

function renderReviews(reviews) {
  const container = document.getElementById('reviewsList');
  if (!reviews || !reviews.length) {
    container.innerHTML = '<div class="empty-state">No reviews yet.</div>';
    return;
  }

  container.innerHTML = reviews
    .map(
      (r) => `
        <div style="border:1px solid var(--border); border-radius:10px; padding:0.85rem; background:var(--bg);">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem;">
            <div>
              <a href="/profile.html?id=${r.rater_id}" style="font-weight:700;">${escapeHtml(r.rater_name)}</a>
              <span style="color:var(--muted); font-size:0.85rem;"> • ${escapeHtml(r.skill_name)}</span>
            </div>
            <span class="chip chip-teach">★ ${r.stars} / 5</span>
          </div>
          ${
            r.comment
              ? `<p style="margin-top:0.45rem; font-size:0.93rem;">${escapeHtml(r.comment)}</p>`
              : ''
          }
        </div>
      `
    )
    .join('');
}

function setupEditForm() {
  const form = document.getElementById('editProfileForm');
  const btn = document.getElementById('saveProfileBtn');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideAlert('editProfileAlert');

    const name = document.getElementById('editName').value.trim();
    const department = document.getElementById('editDepartment').value.trim();
    const year = Number(document.getElementById('editYear').value);
    const bio = document.getElementById('editBio').value.trim();

    if (!name || !department || !Number.isInteger(year) || year < 1 || year > 4) {
      showAlert('editProfileAlert', 'Name, department, and year (1-4) are required.', 'error');
      return;
    }

    btn.disabled = true;
    btn.textContent = 'Saving...';

    try {
      const data = await apiFetch('/api/users/me', {
        method: 'PUT',
        body: JSON.stringify({ name, department, year, bio }),
      });
      currentUser = data.user;
      localStorage.setItem('skillswap_user', JSON.stringify(currentUser));
      renderNavbar(currentUser, 'profile');
      showAlert('editProfileAlert', 'Profile updated!', 'success');
      showToast('Profile saved!', 'success');
      await loadProfile();
    } catch (err) {
      showAlert('editProfileAlert', err.message, 'error');
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Save Profile';
    }
  });
}
