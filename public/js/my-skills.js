// public/js/my-skills.js
let allSkills = [];

(async function initMySkills() {
  const user = await requireAuth();
  if (!user) return;

  renderNavbar(user, 'my-skills');

  await Promise.all([loadCatalog(), loadMySkills()]);

  const searchInput = document.getElementById('skillSearch');
  searchInput.addEventListener('input', () => {
    renderSkillOptions(searchInput.value);
  });

  document.getElementById('addSkillForm').addEventListener('submit', handleAddSkill);
})();

async function loadCatalog() {
  try {
    const data = await apiFetch('/api/skills');
    allSkills = data.skills || [];
    renderSkillOptions('');
  } catch (err) {
    showAlert('skillsAlert', err.message, 'error');
  }
}

function renderSkillOptions(query) {
  const select = document.getElementById('skillSelect');
  const q = query.trim().toLowerCase();

  const filtered = q
    ? allSkills.filter(
        (s) =>
          s.name.toLowerCase().includes(q) || s.category.toLowerCase().includes(q)
      )
    : allSkills;

  if (filtered.length === 0) {
    select.innerHTML = '<option value="">No matching skills found</option>';
    return;
  }

  select.innerHTML = filtered
    .map(
      (s) =>
        `<option value="${s.id}">${escapeHtml(s.name)} (${escapeHtml(s.category)})</option>`
    )
    .join('');
}

async function loadMySkills() {
  try {
    const data = await apiFetch('/api/my-skills');
    renderSkillList('teachList', data.teach || [], 'teach');
    renderSkillList('learnList', data.learn || [], 'learn');
  } catch (err) {
    showAlert('skillsAlert', err.message, 'error');
  }
}

function renderSkillList(containerId, items, type) {
  const container = document.getElementById(containerId);
  if (!items.length) {
    container.innerHTML = `<div class="empty-state" style="width:100%;">
      ${type === 'teach' ? 'No teaching skills added yet.' : 'No learning goals added yet.'}
    </div>`;
    return;
  }

  const chipClass = type === 'teach' ? 'chip-teach' : 'chip-learn';
  container.innerHTML = items
    .map(
      (item) => `
        <span class="chip ${chipClass}">
          <span>${escapeHtml(item.name)}</span>
          <span class="chip-level">${escapeHtml(item.level)}</span>
          <button
            type="button"
            class="chip-remove"
            data-id="${item.id}"
            title="Remove ${escapeHtml(item.name)}"
            aria-label="Remove ${escapeHtml(item.name)}"
          >&times;</button>
        </span>
      `
    )
    .join('');

  container.querySelectorAll('.chip-remove').forEach((btn) => {
    btn.addEventListener('click', () => handleRemoveSkill(btn.dataset.id));
  });
}

async function handleAddSkill(e) {
  e.preventDefault();
  hideAlert('skillsAlert');

  const skillId = Number(document.getElementById('skillSelect').value);
  const typeEl = document.querySelector('input[name="skillType"]:checked');
  const type = typeEl ? typeEl.value : 'teach';
  const level = document.getElementById('skillLevel').value;

  if (!skillId) {
    showAlert('skillsAlert', 'Please select a skill from the list.', 'error');
    return;
  }

  const btn = document.getElementById('addSkillBtn');
  btn.disabled = true;

  try {
    await apiFetch('/api/my-skills', {
      method: 'POST',
      body: JSON.stringify({ skill_id: skillId, type, level }),
    });
    showAlert('skillsAlert', 'Skill added successfully!', 'success');
    showToast('Skill added!', 'success');
    await loadMySkills();
  } catch (err) {
    showAlert('skillsAlert', err.message, 'error');
    showToast(err.message, 'error');
  } finally {
    btn.disabled = false;
  }
}

async function handleRemoveSkill(entryId) {
  hideAlert('skillsAlert');
  try {
    await apiFetch(`/api/my-skills/${entryId}`, { method: 'DELETE' });
    showAlert('skillsAlert', 'Skill removed.', 'success');
    showToast('Skill removed.', 'success');
    await loadMySkills();
  } catch (err) {
    showAlert('skillsAlert', err.message, 'error');
    showToast(err.message, 'error');
  }
}
