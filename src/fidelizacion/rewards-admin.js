import { cardTitle, escapeHtml, icon, intro, openSheet } from './negocios-view.js';

export function mountRewardsAdmin(target, client, frame, tenantId) {
  let disposed = false;
  let busy = false;
  let filter = 'all';
  let rewards;

  target.innerHTML = `${intro('ADMINISTRACIÓN', 'Recompensas',
    'Creá y actualizá los premios que pueden canjear tus clientes.',
    `<button class="btn primary" type="button" id="reward-new" disabled>${icon('plus')} Nueva recompensa</button>`)}
    <p class="inline-alert">${icon('info')} Pausar un premio impide nuevos canjes. Los ya solicitados conservan su nombre y puntos.</p>
    <div class="filters" role="group" aria-label="Estado de recompensas">
      ${[['all', 'Todas'], ['active', 'Activas'], ['paused', 'Pausadas']].map(([id, label]) =>
        `<button type="button" data-filter="${id}" aria-pressed="${id === filter}">${label}</button>`).join('')}
    </div>
    <p id="rewards-status" class="status-line" role="status"></p>
    <button class="btn neutral" type="button" id="rewards-retry" hidden>Reintentar</button>
    <div class="reward-grid" id="rewards-list"></div>`;

  const status = target.querySelector('#rewards-status');
  const list = target.querySelector('#rewards-list');
  const create = target.querySelector('#reward-new');
  const retry = target.querySelector('#rewards-retry');

  function render() {
    create.disabled = busy || !rewards;
    for (const button of target.querySelectorAll('[data-filter]')) {
      button.setAttribute('aria-pressed', button.dataset.filter === filter);
    }
    const items = rewards?.filter((reward) => filter === 'all' || reward.activa === (filter === 'active'));
    list.innerHTML = items?.length ? items.map((reward) => `
      <article class="card reward-card"><div class="reward-top"><span class="tile-icon">${icon('gift')}</span>
        <span class="status ${reward.activa ? 'active' : 'paused'}">${reward.activa ? 'Activa' : 'Pausada'}</span></div>
        <h2>${escapeHtml(reward.nombre)}</h2><p>${escapeHtml(reward.descripcion)}</p>
        <strong>${BigInt(reward.puntos_requeridos).toLocaleString('es-AR')} pts</strong>
        <div class="inline-actions">
          <button class="btn neutral" data-edit="${escapeHtml(reward.id)}" type="button" ${busy ? 'disabled' : ''}>${icon('edit', 17)} Editar</button>
          <button class="btn neutral" data-toggle="${escapeHtml(reward.id)}" type="button" ${busy ? 'disabled' : ''}>
            ${icon(reward.activa ? 'pause' : 'play', 16)} ${reward.activa ? 'Pausar' : 'Reactivar'}</button>
        </div>
      </article>`).join('') : items ? '<p>No hay recompensas para mostrar.</p>' : '';
  }

  async function reload(message = '') {
    busy = true;
    status.textContent = message || 'Cargando recompensas…';
    retry.hidden = true;
    render();
    try {
      const { data, error } = await client.rpc('fidelizacion_listar_recompensas_admin', { p_tenant_id: tenantId });
      if (error) throw error;
      if (disposed) return;
      rewards = data ?? [];
      status.textContent = message;
    } catch {
      if (disposed) return;
      rewards = null;
      status.textContent = message ? 'El cambio quedó guardado. Volvé a cargar las recompensas.' : 'No pudimos cargar las recompensas.';
      retry.hidden = false;
    } finally {
      busy = false;
      if (!disposed) render();
    }
  }

  async function toggle(reward) {
    busy = true;
    status.textContent = 'Guardando…';
    render();
    try {
      const { error } = await client.rpc('fidelizacion_cambiar_estado_recompensa_admin', {
        p_tenant_id: tenantId, p_reward_id: reward.id, p_activa: !reward.activa,
      });
      if (error) throw error;
      if (!disposed) await reload(reward.activa ? 'Recompensa pausada.' : 'Recompensa reactivada.');
    } catch {
      if (!disposed) {
        status.textContent = 'No pudimos verificar el cambio. Actualizá la lista antes de reintentar.';
        retry.hidden = false;
      }
    } finally {
      busy = false;
      if (!disposed) render();
    }
  }

  function edit(reward) {
    const dialog = openSheet(frame, reward ? 'Editar recompensa' : 'Nueva recompensa', `
      <form class="edit-form"><label for="reward-name">Nombre</label><input id="reward-name" name="nombre" required />
        <label for="reward-desc">Descripción</label><textarea id="reward-desc" name="descripcion" rows="3"></textarea>
        <label for="reward-points">Puntos requeridos</label>
        <input id="reward-points" name="puntos" inputmode="numeric" pattern="[0-9]+" required />
        <p>Los cambios aplican a nuevos canjes.</p><p class="status-line" role="status"></p>
        <button class="btn primary" type="submit">Guardar recompensa</button>
      </form>`);
    const form = dialog.querySelector('.edit-form');
    const notice = form.querySelector('[role="status"]');
    form.elements.nombre.value = reward?.nombre ?? '';
    form.elements.descripcion.value = reward?.descripcion ?? '';
    form.elements.puntos.value = reward?.puntos_requeridos ?? '';
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const nombre = form.elements.nombre.value.trim();
      const puntos = form.elements.puntos.value;
      if (!nombre || !/^[0-9]+$/.test(puntos) || BigInt(puntos) < 1n || BigInt(puntos) > 9223372036854775807n) {
        notice.textContent = 'Ingresá un nombre y una cantidad válida de puntos.';
        return;
      }
      const inputs = [...dialog.querySelectorAll('input, button, textarea')];
      const preventCancel = (cancelEvent) => cancelEvent.preventDefault();
      dialog.addEventListener('cancel', preventCancel);
      inputs.forEach((input) => { input.disabled = true; });
      notice.textContent = 'Guardando…';
      try {
        const { error } = await client.rpc('fidelizacion_guardar_recompensa_admin', {
          p_tenant_id: tenantId, p_reward_id: reward?.id ?? null, p_nombre: nombre,
          p_descripcion: form.elements.descripcion.value.trim(), p_puntos: puntos,
        });
        if (error) throw error;
        dialog.close();
        if (!disposed) await reload('Recompensa guardada.');
      } catch {
        notice.textContent = 'No pudimos verificar el cambio. Cerrá y verificá la lista antes de reintentar.';
        dialog.close();
        if (!disposed) await reload(notice.textContent);
      } finally {
        dialog.removeEventListener('cancel', preventCancel);
        inputs.forEach((input) => { input.disabled = false; });
      }
    });
  }

  create.addEventListener('click', () => edit());
  retry.addEventListener('click', () => void reload());
  target.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button || busy) return;
    if (button.dataset.filter) {
      filter = button.dataset.filter;
      render();
    }
    const id = button.dataset.edit || button.dataset.toggle;
    if (!id) return;
    const reward = rewards?.find((item) => item.id === id);
    if (reward && button.dataset.edit) edit(reward);
    if (reward && button.dataset.toggle) void toggle(reward);
  });
  void reload();
  return () => { disposed = true; };
}
