// public/js/register.js
if (getToken()) {
  window.location.href = '/dashboard.html';
}

const form = document.getElementById('registerForm');
const submitBtn = document.getElementById('registerBtn');

function validateRegistration({ name, email, department, year, password, confirmPassword }) {
  if (!name) return 'Full name is required.';
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return 'Please enter a valid email address.';
  }
  if (!department) return 'Department is required.';
  const yearNum = Number(year);
  if (!Number.isInteger(yearNum) || yearNum < 1 || yearNum > 4) {
    return 'Please select a valid year of study (1 to 4).';
  }
  if (password.length < 8 || !/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Password must be at least 8 characters and include at least 1 letter and 1 number.';
  }
  if (password !== confirmPassword) {
    return 'Passwords do not match.';
  }
  return null;
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  hideAlert('registerAlert');

  const payload = {
    name: document.getElementById('name').value.trim(),
    email: document.getElementById('email').value.trim().toLowerCase(),
    department: document.getElementById('department').value.trim(),
    year: document.getElementById('year').value,
    password: document.getElementById('password').value,
    confirmPassword: document.getElementById('confirmPassword').value,
  };

  const validationError = validateRegistration(payload);
  if (validationError) {
    showAlert('registerAlert', validationError, 'error');
    return;
  }

  submitBtn.disabled = true;
  submitBtn.textContent = 'Creating Account...';

  try {
    const data = await apiFetch('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });

    saveAuth(data.token, data.user);
    showToast('Account created! Redirecting to dashboard...', 'success');
    window.location.href = '/dashboard.html';
  } catch (err) {
    showAlert('registerAlert', err.message, 'error');
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Create Account';
  }
});
