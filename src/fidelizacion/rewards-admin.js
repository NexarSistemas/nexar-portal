export function openRewardsAdmin(client) {
  const dialog = document.createElement('dialog');
  dialog.className = 'fidelity-card';
  dialog.setAttribute('aria-labelledby', 'rewards-admin-title');
  dialog.innerHTML = `
    <h2 id="rewards-admin-title">Recompensas</h2>
    <p id="rewards-status" role="status"></p>
    <label for="rewards-selection">Recompensa</label>
    <select id="rewards-selection"></select>
    <span id="reward-status-action" hidden><button class="fidelity-button fidelity-button-quiet" id="reward-status" type="button"></button></span>
    <form class="fidelity-stack-form" id="reward-form">
      <label for="reward-name">Nombre</label>
      <input id="reward-name" name="nombre" required />
      <label for="reward-description">Descripción</label>
      <input id="reward-description" name="descripcion" />
      <label for="reward-points">Puntos requeridos</label>
      <input id="reward-points" name="puntos" inputmode="numeric" pattern="[0-9]+" required />
      <button class="fidelity-button fidelity-button-primary" type="submit">Guardar</button>
    </form>
    <form method="dialog">
      <button class="fidelity-button fidelity-button-quiet">Cerrar</button>
    </form>`;

  const selection = dialog.querySelector('#rewards-selection');
  const form = dialog.querySelector('#reward-form');
  const status = dialog.querySelector('#rewards-status');
  const toggleAction = dialog.querySelector('#reward-status-action');
  const toggle = dialog.querySelector('#reward-status');
  let rewards = [];
  let current = null;

  function selectReward() {
    current = rewards.find((reward) => reward.id === selection.value) ?? null;
    form.elements.nombre.value = current?.nombre ?? '';
    form.elements.descripcion.value = current?.descripcion ?? '';
    form.elements.puntos.value = current?.puntos_requeridos ?? '';
    toggleAction.hidden = !current;
    toggle.textContent = current?.activa ? 'Pausar' : 'Reactivar';
  }

  function renderRewards(selectedId) {
    selection.replaceChildren(new Option('Nueva recompensa', ''));
    for (const reward of rewards) {
      const label = reward.activa ? reward.nombre : `${reward.nombre} (pausada)`;
      selection.add(new Option(label, reward.id));
    }
    selection.value = selectedId ?? '';
    selectReward();
  }

  const controls = [selection, toggle, ...form.elements];
  function setBusy(busy) {
    for (const control of controls) control.disabled = busy;
  }

  async function loadRewards() {
    setBusy(true);
    status.textContent = 'Cargando recompensas…';
    try {
      const { data, error } = await client.rpc('fidelizacion_listar_recompensas_admin');
      if (error) throw error;
      rewards = data ?? [];
      renderRewards();
      status.textContent = '';
      setBusy(false);
    } catch {
      status.textContent = 'No pudimos cargar las recompensas. Cerrá y volvé a intentar.';
    }
  }

  async function runAction(rpc, params, applyResult) {
    setBusy(true);
    status.textContent = 'Guardando…';
    try {
      const { data, error } = await client.rpc(rpc, params);
      if (error) throw error;
      applyResult(data);
      renderRewards(data);
      status.textContent = 'Cambios guardados.';
    } catch {
      status.textContent = 'No pudimos verificar el cambio. Cerrá y verificá la lista antes de volver a intentar.';
    } finally {
      setBusy(false);
    }
  }

  selection.addEventListener('change', selectReward);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const fields = new FormData(form);
    const nombre = String(fields.get('nombre')).trim();
    const descripcion = String(fields.get('descripcion')).trim();
    const puntos = String(fields.get('puntos'));
    if (!nombre || !/^[0-9]+$/.test(puntos) || BigInt(puntos) < 1n || BigInt(puntos) > 9223372036854775807n) {
      status.textContent = 'Ingresá un nombre y una cantidad válida de puntos.';
      return;
    }
    const reward = current;
    void runAction('fidelizacion_guardar_recompensa_admin', {
      p_reward_id: reward?.id ?? null,
      p_nombre: nombre,
      p_descripcion: descripcion,
      p_puntos: puntos,
    }, (id) => {
      const changes = { nombre, descripcion, puntos_requeridos: puntos };
      if (reward) Object.assign(reward, changes);
      else rewards.push({ id, activa: true, ...changes });
    });
  });

  toggle.addEventListener('click', () => {
    const reward = current;
    const activa = !reward.activa;
    void runAction('fidelizacion_cambiar_estado_recompensa_admin', {
      p_reward_id: reward.id,
      p_activa: activa,
    }, () => { reward.activa = activa; });
  });

  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
  void loadRewards();
}
