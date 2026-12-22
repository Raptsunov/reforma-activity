'use strict';

const serviceOrigin = 'https://d5drb7dhmiilcnmv788u.tmjd4m4j.apigw.yandexcloud.net';
const storageKey = 'reforma-manager-session';
const loginPanel = document.getElementById('login-panel');
const loginForm = document.getElementById('login');
const status = document.getElementById('login-status');
const report = document.getElementById('report');
const root = document.getElementById('dashboard');
const scheduleRoot = document.getElementById('schedule');
const activityTab = document.getElementById('activity-tab');
const scheduleTab = document.getElementById('schedule-tab');
let stop;
let token;
let admin = false;
try { token = sessionStorage.getItem(storageKey); } catch {}

function logout(message = '') {
  token = null;
  try { sessionStorage.removeItem(storageKey); } catch {}
  stop?.();
  root.replaceChildren();
  scheduleRoot.replaceChildren();
  report.hidden = true;
  loginPanel.hidden = false;
  status.textContent = message;
  loginForm.elements.login.focus();
}

async function teamRequest(path, query, options) {
  const url = new URL('/team/' + path, serviceOrigin);
  url.search = new URLSearchParams(query);
  const response = await fetch(url, {
    ...options,
    headers: { Authorization: 'Bearer ' + token, ...(options?.body ? { 'Content-Type': 'application/json' } : {}) },
    credentials: 'omit',
    cache: 'no-store',
    signal: AbortSignal.timeout(23000)
  });
  if (response.status === 401) {
    logout('Сеанс завершён. Войдите снова.');
    throw new Error('Сеанс завершён');
  }
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || 'Отчёт временно недоступен.');
  return body;
}

function showTab(schedule) {
  stop?.();
  activityTab.setAttribute('aria-pressed', String(!schedule));
  scheduleTab.setAttribute('aria-pressed', String(schedule));
  root.hidden = schedule;
  scheduleRoot.hidden = !schedule;
  stop = schedule ? mountWorkSchedule(scheduleRoot, teamRequest, admin) :
    mountDashboard(root, day => teamRequest('report', admin ? {} : { day }), false, !admin, admin);
}

function showReport() {
  // The token prefix only chooses the interface. The API verifies the signed role on every request.
  admin = token.startsWith('admin.');
  loginPanel.hidden = true;
  report.hidden = false;
  showTab(false);
}

loginForm.addEventListener('submit', async event => {
  event.preventDefault();
  const button = loginForm.querySelector('button');
  const data = new FormData(loginForm);
  loginForm.elements.password.value = '';
  button.disabled = true;
  status.textContent = 'Проверяем данные для входа…';
  try {
    const response = await fetch(serviceOrigin + '/team/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.fromEntries(data)),
      credentials: 'omit',
      cache: 'no-store',
      signal: AbortSignal.timeout(20000)
    });
    const body = await response.json();
    if (!response.ok || typeof body.token !== 'string') {
      status.textContent = body.error || 'Вход временно недоступен.';
      return;
    }
    token = body.token;
    try { sessionStorage.setItem(storageKey, token); } catch {}
    showReport();
  } catch {
    status.textContent = 'Вход временно недоступен. Попробуйте ещё раз.';
  } finally {
    button.disabled = false;
  }
});

document.getElementById('logout').addEventListener('click', () => logout());
activityTab.addEventListener('click', () => showTab(false));
scheduleTab.addEventListener('click', () => showTab(true));
if (token) showReport();
