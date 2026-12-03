// Redirect already-logged-in users straight to the dashboard
if (getToken()) {
  window.location.href = '/dashboard.html';
}
