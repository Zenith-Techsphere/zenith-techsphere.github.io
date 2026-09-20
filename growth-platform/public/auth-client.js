let csrfToken = sessionStorage.getItem('zg_csrf');

async function readSession() {
  const response = await fetch('/api/v1/auth/session', { headers: { Accept: 'application/json' } });
  if (response.status === 401) {
    window.location.assign(`/login?next=${encodeURIComponent(window.location.pathname)}`);
    throw new Error('Authentication required');
  }
  const body = await response.json();
  if (!response.ok) throw new Error(body.message ?? 'Could not verify the session.');
  csrfToken = body.csrfToken;
  sessionStorage.setItem('zg_csrf', csrfToken);
  return body;
}

const ready = readSession();

async function request(path, init = {}) {
  await ready;
  const method = (init.method ?? 'GET').toUpperCase();
  const headers = { Accept: 'application/json', ...(init.headers ?? {}) };
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) headers['X-CSRF-Token'] = csrfToken;
  const response = await fetch(path, { ...init, headers });
  if (response.status === 401) window.location.assign(`/login?next=${encodeURIComponent(window.location.pathname)}`);
  return response;
}

async function logout() {
  const response = await request('/api/v1/auth/logout', { method: 'POST' });
  if (response.ok) {
    sessionStorage.removeItem('zg_csrf');
    window.location.assign('/login');
  }
}

window.ZenithAuth = { ready, request, logout };
document.addEventListener('DOMContentLoaded', () => {
  const button = document.querySelector('[data-logout]');
  if (button) button.addEventListener('click', logout);
});
