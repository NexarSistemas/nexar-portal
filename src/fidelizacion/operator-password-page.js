import { NEXAR_LOGO_DATA_URI } from '../brand/assets.js';
import { getSupabaseClient } from '../supabase/client.js';
import { UnauthorizedStaffError } from './contracts.js';
import {
  authorizePasswordLink,
  invalidPasswordLink,
  minimumPasswordLength,
  readPasswordLink,
  updateOperatorPassword,
} from './operator-password.js';
import './styles.css';

const root = document.querySelector('#app');
const unauthorized = 'Tu cuenta no tiene acceso habilitado al panel de operadores.';

function render() {
  root.innerHTML = `
    <main class="fidelity-auth-layout">
      <section class="fidelity-auth-card" aria-labelledby="password-title">
        <img class="fidelity-logo" src="${NEXAR_LOGO_DATA_URI}" alt="Nexar Sistemas" />
        <p class="fidelity-eyebrow">Nexar Fidelización</p>
        <h1 id="password-title">Establecé tu contraseña</h1>
        <p id="password-status" role="status" aria-live="polite">Validando enlace…</p>
        <form id="operator-password-form" hidden>
          <label for="password">Nueva contraseña</label>
          <input id="password" name="password" type="password" autocomplete="new-password"
            minlength="${minimumPasswordLength}" required />
          <label for="confirmation">Confirmá la contraseña</label>
          <input id="confirmation" name="confirmation" type="password" autocomplete="new-password"
            minlength="${minimumPasswordLength}" required />
          <button class="fidelity-button fidelity-button-primary" type="submit">Guardar contraseña</button>
        </form>
        <a href="../login/">Volver al ingreso</a>
      </section>
    </main>`;
}

async function start() {
  render();
  const form = root.querySelector('form');
  const status = root.querySelector('#password-status');
  let client;
  let userId;
  try {
    const accessToken = readPasswordLink(window.location.href);
    if (!accessToken) throw new Error(invalidPasswordLink);
    client = getSupabaseClient();
    userId = await authorizePasswordLink(client, accessToken);
    status.textContent = '';
    form.hidden = false;
  } catch (error) {
    status.textContent = error instanceof UnauthorizedStaffError ? unauthorized : invalidPasswordLink;
    return;
  } finally {
    window.history.replaceState(null, '', window.location.pathname);
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button');
    const values = new FormData(form);
    button.disabled = true;
    status.textContent = 'Guardando contraseña…';
    try {
      await updateOperatorPassword(client, userId, values.get('password'), values.get('confirmation'));
      form.reset();
      window.location.replace('../operador/');
    } catch (error) {
      status.textContent = error instanceof UnauthorizedStaffError ? unauthorized : error.message;
      if (error instanceof UnauthorizedStaffError || error.message === invalidPasswordLink) {
        form.reset();
        form.hidden = true;
      }
    } finally {
      button.disabled = false;
    }
  });
}

void start();