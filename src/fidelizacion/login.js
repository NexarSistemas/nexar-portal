import { NEXAR_FAVICON_DATA_URI, NEXAR_LOGO_DATA_URI } from '../brand/assets.js';
import { getSupabaseClient } from '../supabase/client.js';
import {
  getSessionUser,
  resolveStaffMemberships,
  signInFidelizacion,
  signOutFidelizacion,
} from './api.js';
import { UnauthorizedStaffError } from './contracts.js';
import { passwordCallbackUrl, requestOperatorPassword } from './operator-password.js';
import './styles.css';
import './login.css';
import './pwa.js';

const root = document.querySelector('#app');
let client;

function operatorUrl() {
  return new URL('../operador/', window.location.href);
}

function addFavicon() {
  const favicon = document.createElement('link');
  favicon.rel = 'icon';
  favicon.type = 'image/png';
  favicon.href = NEXAR_FAVICON_DATA_URI;
  document.head.append(favicon);
}

function renderLoading() {
  root.innerHTML = '<main class="fidelity-loading" role="status">Validando sesión…</main>';
}

function renderLogin(message = '') {
  root.innerHTML = `
    <div class="business-login">
      <header class="business-login-header">
        <img src="${NEXAR_LOGO_DATA_URI}" alt="Nexar Sistemas" />
        <span>Fidelización <strong>Negocios</strong></span>
      </header>
      <main class="business-login-main">
        <aside class="business-login-welcome" aria-label="Portal para comercios">
          <div class="business-login-welcome-copy">
            <p class="business-login-kicker"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 10v10h16V10M3 10l2-6h14l2 6M3 10c0 2 3 3 4.5 1 1.5 2 3 2 4.5 0 1.5 2 3 2 4.5 0 1.5 2 4.5 1 4.5-1M9 20v-6h6v6"/></svg> Portal para comercios</p>
            <h2>Puntos y canjes,<br />en un solo lugar.</h2>
            <p>El espacio de trabajo para el equipo<br />de tu comercio.</p>
          </div>
          <div class="business-login-benefits" aria-hidden="true">
            <span><b><svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6M18 13a5 5 0 0 1 3 5v2"/></svg></b>Clientes</span><span><b><svg viewBox="0 0 24 24"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z"/></svg></b>Puntos</span><span><b><svg viewBox="0 0 24 24"><rect x="4" y="10" width="16" height="11" rx="1"/><path d="M3 7h18v3H3zM12 7v14M12 7c-5 0-6-1-6-3a2 2 0 0 1 2-2c2 0 4 5 4 5ZM12 7c5 0 6-1 6-3a2 2 0 0 0-2-2c-2 0-4 5-4 5Z"/></svg></b>Canjes</span>
          </div>
        </aside>
        <section class="fidelity-auth-card business-login-card" aria-labelledby="login-title">
          <p class="business-login-label"><span aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/></svg></span>Acceso al portal</p>
          <h1 id="login-title">Iniciá sesión</h1>
          <p class="business-login-description">Ingresá con la cuenta habilitada por tu comercio.</p>
          <form id="fidelity-login-form">
            <label for="email">Correo electrónico</label>
            <input id="email" name="email" type="email" autocomplete="username" placeholder="nombre@comercio.com" required />
            <label for="password">Contraseña</label>
            <input id="password" name="password" type="password" autocomplete="current-password" placeholder="Ingresá tu contraseña" required />
            <p class="fidelity-status" role="status" aria-live="polite" ${message ? '' : 'hidden'}>${escapeHtml(message)}</p>
            <button class="fidelity-button fidelity-button-primary business-login-submit" type="submit">Ingresar</button>
            <button id="forgot-password" class="fidelity-button fidelity-button-quiet" type="button">Olvidé mi contraseña</button>
          </form>
          <p class="business-login-help">Si todavía no tenés acceso, consultá con la persona responsable de tu comercio.</p>
        </section>
      </main>
      <footer class="business-login-footer">Nexar Sistemas</footer>
    </div>`;

  const form = root.querySelector('#fidelity-login-form');
  const recovery = form.querySelector('#forgot-password');
  recovery.addEventListener('click', async () => {
    const email = form.elements.email;
    if (!email.reportValidity()) return;
    const status = form.querySelector('.fidelity-status');
    recovery.disabled = true;
    status.hidden = false;
    status.textContent = 'Procesando solicitud…';
    try {
      status.textContent = await requestOperatorPassword(client, email.value, window.location.href);
    } catch {
      status.textContent = 'La recuperación requiere una conexión HTTPS.';
    } finally {
      recovery.disabled = false;
    }
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button[type=submit]');
    const status = form.querySelector('.fidelity-status');
    const values = new FormData(form);
    button.disabled = true;
    button.textContent = 'Ingresando…';
    status.hidden = true;
    try {
      const user = await signInFidelizacion(client, values.get('email'), values.get('password'));
      await resolveStaffMemberships(client, user.id);
      window.location.assign(operatorUrl());
    } catch (error) {
      if (error instanceof UnauthorizedStaffError) await client.auth.signOut({ scope: 'local' });
      status.textContent = error.message;
      status.hidden = false;
      button.disabled = false;
      button.textContent = 'Ingresar';
    }
  });
}

function renderUnauthorized() {
  root.innerHTML = `
    <main class="fidelity-centered">
      <section class="fidelity-message-card">
        <p class="fidelity-eyebrow">Acceso no autorizado</p>
        <h1>No podés ingresar al panel</h1>
        <p class="fidelity-muted">Tu cuenta no tiene acceso habilitado a Nexar Fidelización.</p>
        <button class="fidelity-button fidelity-button-primary" id="logout" type="button">Cerrar sesión</button>
      </section>
    </main>`;
  root.querySelector('#logout').addEventListener('click', async () => {
    await signOutFidelizacion(client);
    renderLogin();
  });
}

async function start() {
  const callback = passwordCallbackUrl(window.location.href);
  if (callback) return window.location.replace(callback);
  addFavicon();
  renderLoading();
  try {
    client = getSupabaseClient();
    const password = new URLSearchParams(window.location.search).get('password');
    if (password === 'updated') {
      return renderLogin('Guardamos tu contraseña. Ingresá con tu correo y la nueva contraseña.');
    }
    if (password === 'recover') return renderLogin();
    const user = await getSessionUser(client);
    if (!user) return renderLogin();
    await resolveStaffMemberships(client, user.id);
    window.location.assign(operatorUrl());
  } catch (error) {
    if (error instanceof UnauthorizedStaffError) return renderUnauthorized();
    renderLogin(error.message.includes('configuración')
      ? 'Configurá las variables públicas de Supabase para iniciar.'
      : error.message);
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}

void start();
