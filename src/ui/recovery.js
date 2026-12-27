import { minimumPasswordLength } from '../auth/recovery.js';

export function renderRecovery(root, onSubmit, onReturn) {
  root.innerHTML = `<main class="login-layout">
    <section class="login-card" aria-labelledby="recovery-title">
      <h1 id="recovery-title">Establecer contraseña</h1>
      <form id="recovery-form">
        <label for="new-password">Nueva contraseña</label>
        <input id="new-password" name="password" type="password" autocomplete="new-password" minlength="${minimumPasswordLength}" required />
        <label for="confirm-password">Confirmar contraseña</label>
        <input id="confirm-password" name="confirmation" type="password" autocomplete="new-password" minlength="${minimumPasswordLength}" required />
        <p id="recovery-status" class="status" role="status" hidden></p>
        <button class="button primary" type="submit">Guardar contraseña</button>
      </form>
    </section>
  </main>`;
  const form = root.querySelector('#recovery-form');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button');
    if (button.disabled) return;
    const status = form.querySelector('#recovery-status');
    const values = new FormData(form);
    button.disabled = true;
    try {
      await onSubmit(values.get('password'), values.get('confirmation'));
      root.innerHTML = `<main class="login-layout"><section class="login-card">
        <h1>Contraseña actualizada</h1>
        <button class="button primary" id="return-login" type="button">Volver al ingreso</button>
      </section></main>`;
      const returnButton = root.querySelector('#return-login');
      returnButton.addEventListener('click', onReturn);
      returnButton.focus();
    } catch (error) {
      status.textContent = error.message;
      status.dataset.type = 'error';
      status.hidden = false;
      button.disabled = false;
    }
  });
  form.querySelector('#new-password').focus();
}
