const form = document.querySelector('#login-form');
const status = document.querySelector('#status');
const next = new URLSearchParams(window.location.search).get('next');
const safeNext = next?.startsWith('/') && !next.startsWith('//') ? next : '/crm/';

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = form.querySelector('button');
  const data = new FormData(form);
  button.disabled = true;
  status.textContent = '';
  try {
    const response = await fetch('/api/v1/auth/login', {
      method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: data.get('username'), password: data.get('password') }),
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.message ?? 'Sign-in failed.');
    sessionStorage.setItem('zg_csrf', body.csrfToken);
    window.location.assign(safeNext);
  } catch (error) { status.textContent = error.message; }
  finally { button.disabled = false; }
});
