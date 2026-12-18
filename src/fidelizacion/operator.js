import { NEXAR_FAVICON_DATA_URI, NEXAR_LOGO_DATA_URI } from '../brand/assets.js';
import { getSupabaseClient } from '../supabase/client.js';
import { passwordCallbackUrl } from './operator-password.js';
import {
  cancelRedeem,
  confirmRedeem,
  createEarn,
  getSessionUser,
  listCustomers,
  listCheckIns,
  listPendingOperations,
  listCommerceQueue,
  loadBusinessSummary,
  resolveStaffMemberships,
  signOutFidelizacion,
} from './api.js';
import {
  commerceQrUrl,
  createActionLock,
  operationPresentation,
  panelStateText,
  UnauthorizedStaffError,
} from './contracts.js';
import {
  createEarnAttemptStore,
  earnFlowNotice,
  runEarnCreation,
  runSuccessfulRefresh,
} from './earn-flow.js';
import { createCommerceQrImage } from './qr.js';
import { downloadQrPoster } from './qr-poster.js';
import { loadCheckIns, startCheckInPolling } from './check-in.js';
import { redeemRewardName } from './client-contracts.js';
import { mountRewardsAdmin } from './rewards-admin.js';
import { mountBusinessSettings } from './negocios-settings.js';
import { branchSelector, businessBadge, cardTitle, colorHex, escapeHtml, formatPoints, icon, intro, navButtons, openSheet, palettes, staffPages } from './negocios-view.js';
import './styles.css';
import './negocios.css';
import './pwa.js';

const root = document.querySelector('#app');
const checkInEnabled = import.meta.env.VITE_CHECK_IN_QR_ENABLED === 'true';
let client;
let memberships = [];
let state;

function newBranchState(access) {
  return {
    access,
    lock: createActionLock(),
    earnAttempts: createEarnAttemptStore(() => crypto.randomUUID()),
    account: null,
    operations: [],
    page: staffPages(access.role)[0],
    mode: 'earn',
    queue: [],
    queueError: false,
    summary: null,
    summaryLoading: false,
    summaryError: false,
    customerSearch: '',
    customers: [],
    customerOffset: 0,
    customerError: null,
    loading: false,
    notice: null,
    checkIns: [],
    checkInLoading: false,
    checkInError: false,
    commerceQrImage: null,
  };
}

function loginUrl() {
  return new URL('../login/', window.location.href);
}

function addFavicon() {
  const favicon = document.createElement('link');
  favicon.rel = 'icon';
  favicon.type = 'image/png';
  favicon.href = NEXAR_FAVICON_DATA_URI;
  document.head.append(favicon);
}

function renderLoading() {
  root.innerHTML = `<main class="fidelity-loading" role="status">${panelStateText('loading')}</main>`;
}

function renderUnauthorized() {
  root.innerHTML = `
    <main class="fidelity-centered">
      <section class="fidelity-message-card">
        <p class="fidelity-eyebrow">Acceso no autorizado</p>
        <h1>No podés ingresar al panel</h1>
        <p class="fidelity-muted">${panelStateText('unauthorized')}</p>
        <button class="fidelity-button fidelity-button-primary" id="logout" type="button">Cerrar sesión</button>
      </section>
    </main>`;
  root.querySelector('#logout').addEventListener('click', logout);
}


let disposePage = () => {};

function clearBranch() {
  disposePage();
  disposePage = () => {};
  state?.earnAttempts.clear();
  state = null;
}

function renderBranchPicker(message = '') {
  root.innerHTML = `<main class="fidelity-centered"><section class="fidelity-message-card">
    <h1>Elegí una sucursal</h1>
    ${message ? `<p role="alert">${escapeHtml(message)}</p>` : ''}
    ${branchSelector(memberships)}
    <button class="fidelity-button" id="logout" type="button">Cerrar sesión</button>
  </section></main>`;
  root.querySelector('#branch-select').addEventListener('change', (event) => void selectBranch(event.target.value));
  root.querySelector('#branch-select').focus();
  root.querySelector('#logout').addEventListener('click', logout);
}

async function mountBranch(access) {
  const context = newBranchState(access);
  state = context;
  const qrUrl = commerceQrUrl(access.tenantQrCode, window.location);
  context.commerceQrImage = await createCommerceQrImage(qrUrl);
  if (state !== context) return;
  renderPanel();
  void loadCustomers('', 0);
  void loadQueue(context);
  if (access.role === 'admin') void loadSummary(context);
  void refreshCheckIns();
}

async function selectBranch(tenantId) {
  if (tenantId === state?.access.tenantId || !memberships.some((access) => access.tenantId === tenantId)) return;
  clearBranch();
  renderLoading();
  try {
    const user = await getSessionUser(client);
    if (!user) return window.location.assign(loginUrl());
    memberships = await resolveStaffMemberships(client, user.id);
    const access = memberships.find((membership) => membership.tenantId === tenantId);
    if (!access) return renderBranchPicker('La sucursal ya no está habilitada para tu cuenta.');
    await mountBranch(access);
  } catch (error) {
    clearBranch();
    if (error instanceof UnauthorizedStaffError) return renderUnauthorized();
    renderBranchPicker(error.message);
  }
}

function switchPage(page) {
  if (!staffPages(state.access.role).includes(page) || state.loading) return;
  state.page = page;
  state.notice = null;
  renderPanel();
  root.querySelector('#contenido').focus();
  if (page === 'inicio') void loadSummary();
  if (page === 'operaciones') void loadQueue();
}

function renderPanel() {
  disposePage();
  disposePage = () => {};
  const access = state.access;
  const admin = access.role === 'admin';
  const badge = businessBadge(access);
  const themeColor = palettes.some((palette) => palette.color === colorHex(access.tenantColor))
    ? colorHex(access.tenantColor) : '';
  root.innerHTML = `
    <div class="negocios" lang="es-AR" ${themeColor ? `style="--commerce-color:${themeColor}"` : ''}>
      <a class="skip" href="#contenido">Ir al contenido</a>
      <header class="top">
        <div class="brand"><img class="corporate-logo" src="${NEXAR_LOGO_DATA_URI}" alt="Nexar Sistemas" />
          <span class="brand-name">Fidelización <b>Negocios</b></span></div>
        <div class="top-right">${memberships.length > 1 ? branchSelector(memberships, access.tenantId) : ''}
        <details class="profile-menu"><summary class="role">${icon(admin ? 'settings' : 'activity', 15)}
          ${admin ? 'Administrador' : 'Operador'} <span aria-hidden="true">⌄</span></summary>
          <div><button class="btn neutral" id="logout" type="button">${icon('logout', 17)} Cerrar sesión</button></div></details></div>
      </header>
      <div class="structure">
        <aside class="rail"><div class="retailer">${badge}<div><span class="overline">TU COMERCIO</span>
          <strong>${escapeHtml(access.tenantName)}</strong></div></div>
          <nav aria-label="Secciones del portal">${navButtons(access.role, state.page)}</nav></aside>
        <main class="work" id="contenido" tabindex="-1">
          <div class="mobile-store">${badge}<strong>${escapeHtml(access.tenantName)}</strong></div>
          ${renderNotice()}
          ${renderPage()}
        </main>
      </div>
      <nav class="mobile-nav ${admin ? '' : 'operator-nav'}" aria-label="Secciones del portal">
        ${navButtons(access.role, state.page, true)}
      </nav>
    </div>`;
  bindPanelEvents();
  renderCheckIns();
  if (state.page === 'inicio') renderSummary();
  if (state.page === 'operaciones') renderQueue();
  if (state.page === 'recompensas') {
    disposePage = mountRewardsAdmin(root.querySelector('#rewards-page'), client, root.firstElementChild, access.tenantId);
  }
  if (state.page === 'configuracion') {
    const context = state;
    disposePage = mountBusinessSettings(root.querySelector('#settings-page'), client, access, async () => {
      const user = await getSessionUser(client);
      if (state !== context) return;
      if (!user) return window.location.assign(loginUrl());
      let updated;
      try {
        updated = await resolveStaffMemberships(client, user.id);
      } catch (error) {
        if (state !== context) return;
        if (!(error instanceof UnauthorizedStaffError)) throw error;
        clearBranch();
        return renderUnauthorized();
      }
      if (state !== context) return;
      memberships = updated;
      const current = updated.find((membership) => membership.tenantId === access.tenantId);
      if (current?.role !== 'admin') {
        clearBranch();
        if (!current) return renderBranchPicker('La sucursal ya no está habilitada para tu cuenta.');
        renderLoading();
        await mountBranch(current);
        return;
      }
      context.access = current;
      context.notice = { type: 'success', message: 'Identidad del comercio actualizada.' };
      renderPanel();
      root.querySelector('#contenido').focus();
    });
  }
}

function renderPage() {
  if (state.page === 'inicio') {
    return `${intro('ADMINISTRACIÓN', 'Inicio', 'Revisá la actividad de tu comercio y gestioná tus recompensas.',
      `<button class="btn primary" type="button" data-page="recompensas">${icon('gift')} Gestionar recompensas</button>`)}
      <section class="summary" aria-labelledby="sum-title">
        <div class="summary-header"><div><span class="overline">ÚLTIMOS 30 DÍAS</span>
          <h2 id="sum-title">Actividad del comercio</h2></div></div><div id="summary-data" aria-live="polite"></div>
      </section>
      <div class="dash-grid"><section class="card rankings" aria-labelledby="ranks-title">
        ${cardTitle('ranks-title', 'gift', 'Recompensas más canjeadas', 'Canjes confirmados · últimos 30 días')}
        <div id="summary-ranks"></div>
      </section>${presencePanel()}</div>
      <button class="callout" type="button" data-page="operaciones"><span class="tile-icon">${icon('activity')}</span>
        <span><strong>Ir a operaciones</strong><small>Acreditá puntos y validá canjes desde el mostrador.</small></span>${icon('right')}</button>`;
  }
  if (state.page === 'clientes') {
    return `${intro('TU COMERCIO', 'Clientes', 'Buscá un cliente de tu comercio y continuá desde Operaciones.')}
      ${renderCustomers(true)}`;
  }
  if (state.page === 'recompensas') return '<div id="rewards-page"></div>';
  if (state.page === 'configuracion') return '<div id="settings-page"></div>';
  const qr = state.commerceQrImage ? `<button class="btn neutral" id="commerce-qr" type="button">${icon('qr')} QR del comercio</button>` : '';
  return `${intro('MOSTRADOR', 'Operaciones', 'Elegí qué querés hacer y buscá al cliente.', qr, 'ops-intro')}
    <div class="op-actions" aria-label="Elegir operación">
      ${opChoice('earn', 'plus', 'Acreditar puntos', 'Enviá una solicitud al cliente.')}
      ${opChoice('redeem', 'gift', 'Validar canje', 'Revisá y confirmá una solicitud.')}
    </div>
    <div class="ops-grid">${renderCustomers()}
      <div class="side-list"><section class="card queue" aria-labelledby="queue-title">
        ${cardTitle('queue-title', 'clock', 'Operaciones pendientes', 'Solicitudes por confirmar')}
        <div id="operations-queue"></div></section>${presencePanel()}</div>
    </div>`;
}

function opChoice(mode, symbol, title, detail) {
  const selected = state.mode === mode;
  return `<button class="op-choice ${selected ? 'chosen' : ''}" type="button" data-mode="${mode}"
    aria-pressed="${selected}" ${state.loading ? 'disabled' : ''}>
    <span class="op-icon">${icon(symbol, 23)}</span><span><strong>${title}</strong><small>${detail}</small></span>
    ${icon('right', 18)}</button>`;
}

function renderCustomers(listOnly = false) {
  const title = listOnly ? 'Buscar clientes' : 'Buscar un cliente';
  const detail = listOnly ? 'Seleccioná una cuenta para acceder a sus operaciones.' : 'Buscá por correo para elegir la cuenta correcta.';
  return `<section class="card lookup ${listOnly ? 'narrow' : ''}" aria-labelledby="customers-title">
    ${cardTitle('customers-title', 'users', title, detail)}
    <form id="customers-form" class="search-row">
      ${icon('search')}<label class="sr-only" for="customer-filter">Correo del cliente</label>
      <input id="customer-filter" name="filter" type="search" maxlength="254" placeholder="Correo del cliente"
        value="${escapeHtml(state.customerSearch)}" />
      <button class="btn neutral" type="submit" ${state.loading ? 'disabled' : ''}>Buscar</button>
    </form>
    ${state.customerError ? `<p role="alert">${escapeHtml(state.customerError)}</p>` : ''}
    <div class="client-list">${state.customers.length ? state.customers.map((row, index) => {
      const email = row.cliente_email || 'Cuenta de fidelización';
      const selected = row.account_id === state.account?.account_id;
      return `<button class="list-client ${selected ? 'selected' : ''}" type="button" data-customer="${index}"
        ${state.loading ? 'disabled' : ''}><span class="avatar" aria-hidden="true">${escapeHtml(email.slice(0, 2).toUpperCase())}</span>
        <span class="client-meta"><strong>${escapeHtml(email)}</strong></span>
        <span class="client-points">${formatPoints(row.saldo)} pts</span>${icon('chevron', 16)}</button>`;
    }).join('') : `<p class="empty" role="status">${state.loading ? 'Cargando clientes…' : 'No hay clientes para mostrar.'}</p>`}</div>
    ${state.customerOffset || state.customers.length === 20 ? `<div class="pagination">
      <button class="btn neutral" type="button" id="customers-prev" ${state.loading || state.customerOffset === 0 ? 'disabled' : ''}>Anterior</button>
      <button class="btn neutral" type="button" id="customers-next" ${state.loading || state.customers.length < 20 ? 'disabled' : ''}>Siguiente</button>
    </div>` : ''}
    ${!listOnly && state.account ? renderAccount() : ''}</section>`;
}

function renderAccount() {
  const email = escapeHtml(state.account.cliente_email || 'cuenta seleccionada');
  return `<div id="flow-selected" class="sub-flow" tabindex="-1">
    ${state.mode === 'earn' ? `<form id="earn-form">
      <div class="flow-head"><h3>Acreditar a ${email}</h3><p>El cliente debe confirmar para recibir los puntos.</p></div>
      <label for="points">Puntos a acreditar</label><div class="input-action">
        <input id="points" name="points" type="number" inputmode="numeric" min="1" step="1" required />
        <button class="btn primary" type="submit" ${state.loading ? 'disabled' : ''}>${icon('plus')} Enviar solicitud</button>
      </div></form>` : `<div class="flow-head"><h3>Canjes de ${email}</h3>
      <p>Verificá el premio y los puntos antes de confirmar.</p></div>`}
    <div class="inline-actions"><button class="btn neutral" id="refresh" type="button" ${state.loading ? 'disabled' : ''}>Actualizar cuenta</button></div>
    ${renderOperations()}
    </div>`;
}

function renderOperations() {
  const operations = state.operations.map((operation, index) => ({ operation, index }))
    .filter(({ operation }) => operation.tipo === state.mode);
  if (!operations.length) return `<p class="empty" role="status">${panelStateText('empty')}</p>`;
  return operations.map(({ operation, index }) => {
    const view = operationPresentation(operation);
    const title = operation.tipo === 'earn' ? 'Acreditación' : redeemRewardName(operation);
    return `<article class="sub-flow">
      <h3>${escapeHtml(title)}</h3><p>${formatPoints(operation.puntos)} pts · ${escapeHtml(view.label)}</p>
      ${view.actions.length ? `<div class="inline-actions">${view.actions.map((action) =>
        `<button class="btn ${action === 'confirm' ? 'primary' : 'neutral'}" data-action="${action}"
          data-operation-index="${index}" type="button" ${state.loading ? 'disabled' : ''}>
          ${action === 'confirm' ? 'Confirmar canje' : 'Cancelar solicitud'}</button>`).join('')}</div>` : ''}
      </article>`;
  }).join('');
}

function presencePanel() {
  return checkInEnabled ? `<section class="card presence" aria-labelledby="presence-title">
    ${cardTitle('presence-title', 'pin', 'Clientes presentes', 'Check-in vigente · últimos 5 minutos')}
    <div id="check-ins" aria-live="polite"></div></section>` : '';
}

function renderCheckIns() {
  const target = root.querySelector('#check-ins');
  if (!target) return;
  const rows = state.checkIns.filter((item) => Date.parse(item.expires_at) > Date.now());
  target.innerHTML = state.checkInError ? '<p role="alert">No pudimos actualizar los check-ins.</p>'
    : rows.length ? `<ul>${rows.map((item) => {
      const label = item.cliente_email || 'Cuenta de fidelización';
      const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(item.expires_at) + 300000) / 60000));
      return `<li><button type="button" data-check-in="${state.checkIns.indexOf(item)}">
        <span class="avatar small" aria-hidden="true">${escapeHtml(label.slice(0, 2).toUpperCase())}</span>
        <strong>${escapeHtml(label)}</strong><small>${minutes ? `Hace ${minutes} min` : 'Ahora'}</small>${icon('chevron', 14)}
      </button></li>`;
    }).join('')}</ul>` : '<p class="empty">No hay check-ins vigentes.</p>';
}

async function refreshCheckIns() {
  const context = state;
  if (!checkInEnabled || !context || context.checkInLoading || document.hidden) return;
  context.checkInLoading = true;
  try {
    const checkIns = await loadCheckIns(client, context.access.tenantId, listCheckIns, listCustomers);
    context.checkIns = checkIns;
    context.checkInError = false;
    const qr = context.checkInQr;
    if (state === context && qr?.dialog.open && checkIns.some((row) => Date.parse(row.created_at) > qr.openedAt)) {
      qr.dialog.close();
    }
  } catch {
    context.checkIns = [];
    context.checkInError = true;
  } finally {
    context.checkInLoading = false;
    if (state === context) renderCheckIns();
  }
}

async function loadQueue(context = state) {
  try {
    context.queue = await listCommerceQueue(client, context.access.tenantId);
    context.queueError = false;
  } catch {
    context.queue = [];
    context.queueError = true;
  }
  if (state === context) renderQueue();
}

function renderQueue() {
  const target = root.querySelector('#operations-queue');
  if (!target) return;
  target.innerHTML = state.queueError ? '<p role="alert">No pudimos cargar las solicitudes.</p>'
    : state.queue.length ? state.queue.map((operation, index) => {
      const earn = operation.tipo === 'earn';
      return `<button class="trend" type="button" data-queue="${index}"><span class="trend-icon">${icon(earn ? 'plus' : 'gift', 18)}</span>
        <span><strong>${earn ? 'Acreditación por confirmar' : escapeHtml(redeemRewardName(operation))}</strong>
          <small>${formatPoints(operation.puntos)} pts · ${escapeHtml(operationPresentation(operation).label)}</small></span>
        ${icon('chevron', 16)}</button>`;
    }).join('') : '<p class="empty">No hay solicitudes pendientes.</p>';
}

async function loadSummary(context = state) {
  if (state !== context || context.summaryLoading || context.access.role !== 'admin') return;
  context.summaryLoading = true;
  context.summaryError = false;
  if (context.page === 'inicio') renderSummary();
  try {
    context.summary = await loadBusinessSummary(client, context.access.tenantId);
  } catch {
    context.summary = null;
    context.summaryError = true;
  } finally {
    context.summaryLoading = false;
    if (state === context && context.page === 'inicio') renderSummary();
  }
}

function renderSummary() {
  const target = root.querySelector('#summary-data');
  if (!target) return;
  const summary = state.summary;
  target.innerHTML = state.summaryError
    ? '<p class="status-text" role="alert">No pudimos cargar la actividad del comercio.</p><button class="btn neutral" type="button" id="retry-summary">Reintentar</button>'
    : !summary ? '<p class="status-text" role="status">Cargando actividad…</p>'
    : `<div class="metrics">${[
        ['users', summary.clientes_activos, 'Clientes activos', 'Al menos un movimiento confirmado'],
        ['activity', summary.clientes_recurrentes, 'Clientes recurrentes', 'Actividad en dos o más días'],
        ['gift', summary.canjes_confirmados, 'Canjes confirmados', 'Solo canjes validados'],
      ].map(([symbol, count, label, detail]) => `<article>${icon(symbol, 19)}<div>
        <strong>${formatPoints(count)}</strong><span>${label}</span></div><small>${detail}</small></article>`).join('')}</div>`;
  root.querySelector('#summary-ranks').innerHTML = !summary ? ''
    : summary.recompensas.length ? `<ol>${summary.recompensas.map((reward) =>
      `<li><span class="rank-no">${formatPoints(reward.puesto)}</span><strong>${escapeHtml(reward.nombre)}</strong>
        <span class="count">${formatPoints(reward.cantidad)} ${reward.cantidad === 1 ? 'canje' : 'canjes'}</span></li>`).join('')}</ol>`
    : '<p class="empty">Todavía no hay recompensas canjeadas en este período.</p>';
}

function renderNotice() {
  return state.notice ? `<p class="toast ${state.notice.type === 'error' ? 'notice-error' : ''}"
    role="status">${escapeHtml(state.notice.message)}</p>` : '';
}

function bindPanelEvents() {
  root.querySelector('#branch-select')?.addEventListener('change', (event) => void selectBranch(event.target.value));
  root.querySelector('#logout').addEventListener('click', logout);
  root.querySelectorAll('[data-tenant-logo]').forEach((img) => {
    img.addEventListener('error', () => img.remove(), { once: true });
    if (img.complete && !img.naturalWidth) img.remove();
  });
  root.querySelector('#contenido').addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.page) switchPage(button.dataset.page);
    if (button.dataset.mode && !state.loading) {
      state.mode = button.dataset.mode;
      renderPanel();
      const focus = state.account ? '#flow-selected' : '#customer-filter';
      root.querySelector(focus)?.focus();
    }
    if (button.id === 'retry-summary') void loadSummary();
    if (button.id === 'commerce-qr') {
      const dialog = openSheet(root.firstElementChild, 'QR del comercio', `
        <img class="qr-image" src="${state.commerceQrImage}" alt="Código QR estático de ${escapeHtml(state.access.tenantName)}" />
        <p>Descargá el QR de ${escapeHtml(state.access.tenantName)} para compartir o imprimir.</p>
        <div class="inline-actions"><button class="btn primary" type="button" data-download="png">Descargar PNG</button>
        <button class="btn neutral" type="button" data-download="pdf">Descargar PDF</button></div>
        <p role="alert" class="qr-download-error"></p>`);
      const context = state;
      context.checkInQr = { dialog, openedAt: Date.now() };
      dialog.addEventListener('close', () => {
        if (context.checkInQr?.dialog === dialog) context.checkInQr = null;
      }, { once: true });
      dialog.querySelectorAll('[data-download]').forEach((download) => download.addEventListener('click', async () => {
        const buttons = dialog.querySelectorAll('[data-download]');
        buttons.forEach((item) => { item.disabled = true; });
        dialog.querySelector('.qr-download-error').textContent = '';
        try {
          await downloadQrPoster({ access: state.access, qrImage: state.commerceQrImage, checkInEnabled }, download.dataset.download);
        } catch {
          dialog.querySelector('.qr-download-error').textContent = 'No pudimos generar la descarga. Intentá nuevamente.';
        } finally {
          buttons.forEach((item) => { item.disabled = false; });
        }
      }));
    }
    if (button.dataset.customer !== undefined) {
      const row = state.customers[Number(button.dataset.customer)];
      if (row) void selectCustomer(row);
    }
    if (button.dataset.queue !== undefined && !state.loading) {
      const operation = state.queue[Number(button.dataset.queue)];
      if (!operation) return;
      state.mode = operation.tipo;
      void selectCustomer(operation);
    }
    if (button.dataset.checkIn !== undefined) {
      const row = state.checkIns[Number(button.dataset.checkIn)];
      if (row && Date.parse(row.expires_at) > Date.now()) void selectCustomer(row);
    }
    if (button.dataset.action) {
      const context = state;
      const operation = state.operations[Number(button.dataset.operationIndex)];
      if (!operation || !operationPresentation(operation).actions.includes(button.dataset.action)) return;
      const confirm = button.dataset.action === 'confirm';
      const dialog = openSheet(root.firstElementChild, confirm ? 'Confirmar canje' : 'Cancelar solicitud', `
        <p>${escapeHtml(redeemRewardName(operation))} · ${formatPoints(operation.puntos)} puntos</p>
        <div class="inline-actions"><form method="dialog"><button class="btn neutral">Volver</button></form>
          <button class="btn primary" id="apply-operation" type="button">${confirm ? 'Confirmar canje' : 'Cancelar solicitud'}</button>
        </div>`);
      dialog.querySelector('#apply-operation').addEventListener('click', () => {
        dialog.close();
        if (state === context) void handleRedeem(button.dataset.action, operation.id);
      }, { once: true });
    }
  });
  root.querySelectorAll('nav [data-page]').forEach((button) =>
    button.addEventListener('click', () => switchPage(button.dataset.page)));
  root.querySelector('#customers-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    void loadCustomers(String(new FormData(event.currentTarget).get('filter')).trim(), 0);
  });
  root.querySelector('#customers-prev')?.addEventListener('click', () =>
    void loadCustomers(state.customerSearch, Math.max(0, state.customerOffset - 20)));
  root.querySelector('#customers-next')?.addEventListener('click', () =>
    void loadCustomers(state.customerSearch, state.customerOffset + 20));
  root.querySelector('#earn-form')?.addEventListener('submit', handleEarn);
  root.querySelector('#refresh')?.addEventListener('click', refreshAccount);
}

async function loadCustomers(search, offset) {
  const context = state;
  await context.lock.run(async () => {
    context.loading = true;
    context.customerError = null;
    try {
      if (state === context) renderPanel();
      context.customers = await listCustomers(client, context.access.tenantId, search, offset);
      context.customerSearch = search;
      context.customerOffset = offset;
    } catch (error) {
      context.customerError = error.message;
    } finally {
      context.loading = false;
      if (state === context) renderPanel();
    }
  });
}

async function selectCustomer(customer) {
  const context = state;
  await context.lock.run(async () => {
    context.loading = true;
    context.notice = null;
    try {
      if (state === context) renderPanel();
      await synchronizeAccountById(context, customer.account_id);
      context.page = 'operaciones';
    } catch (error) {
      context.account = null;
      context.operations = [];
      context.notice = { type: 'error', message: error.message };
    } finally {
      context.loading = false;
      if (state === context) renderPanel();
    }
  });
  if (state === context && context.account) root.querySelector('#flow-selected')?.focus();
}

async function handleEarn(event) {
  event.preventDefault();
  const context = state;
  const points = Number(new FormData(event.currentTarget).get('points'));
  if (!Number.isSafeInteger(points) || points <= 0) {
    state.notice = { type: 'error', message: 'Ingresá una cantidad válida de puntos.' };
    return renderPanel();
  }
  const accountId = context.account.account_id;
  await context.lock.run(async () => {
    const attempt = context.earnAttempts.get(`${accountId}:${points}`);
    context.loading = true;
    context.notice = null;
    try {
      if (state === context) renderPanel();
      const result = await runEarnCreation({
        create: () => createEarn(client, {
          tenantId: context.access.tenantId,
          accountId,
          points,
          idempotencyKey: attempt.key,
        }),
        refresh: () => refreshData(context),
      });
      context.notice = earnFlowNotice(result);
    } catch (error) {
      context.notice = { type: 'error', message: error.message };
    } finally {
      context.loading = false;
      if (state === context) renderPanel();
    }
  });
}

async function handleRedeem(action, operationId) {
  const context = state;
  const tenantId = context.access.tenantId;
  await context.lock.run(async () => {
    context.loading = true;
    context.notice = null;
    try {
      if (state === context) renderPanel();
      if (action === 'confirm') {
        await confirmRedeem(client, tenantId, operationId);
        context.notice = { type: 'success', message: 'Canje confirmado correctamente.' };
      } else {
        await cancelRedeem(client, tenantId, operationId);
        context.notice = { type: 'success', message: 'Canje cancelado correctamente.' };
      }
      try { await refreshData(context); } catch {
        context.operations = [];
        context.notice = { type: 'error', message: 'El cambio quedó guardado. Actualizá la cuenta para ver sus operaciones.' };
      }
    } catch (error) {
      context.notice = { type: 'error', message: error.message };
    } finally {
      context.loading = false;
      if (state === context) renderPanel();
    }
  });
}

async function refreshAccount() {
  const context = state;
  await context.lock.run(async () => {
    context.loading = true;
    context.notice = null;
    try {
      if (state === context) renderPanel();
      await refreshData(context);
    } catch (error) {
      context.notice = { type: 'error', message: error.message };
    } finally {
      context.loading = false;
      if (state === context) renderPanel();
    }
  });
}

async function refreshData(context) {
  if (state !== context) return;
  await Promise.allSettled([loadQueue(context), ...(context.access.role === 'admin' ? [loadSummary(context)] : [])]);
  if (state === context) await synchronizeAccountById(context, context.account.account_id);
}

async function synchronizeAccountById(context, accountId) {
  const tenantId = context.access.tenantId;
  await runSuccessfulRefresh({
    refresh: async () => {
      const [account] = await listCustomers(client, tenantId, '', 0, 1, accountId);
      if (state !== context) return;
      if (!account) throw new Error('La cuenta ya no está disponible.');
      const operations = await listPendingOperations(client, tenantId, account.account_id);
      if (state !== context) return;
      context.customers = context.customers.map((customer) =>
        customer.account_id === account.account_id ? account : customer,
      );
      context.account = account;
      context.operations = operations;
    },
    onSuccess: () => context.earnAttempts.clear(),
  });
}

async function logout() {
  clearBranch();
  memberships = [];
  renderLoading();
  try { await signOutFidelizacion(client); } finally { window.location.assign(loginUrl()); }
}

async function start() {
  const callback = passwordCallbackUrl(window.location.href);
  if (callback) return window.location.replace(callback);
  addFavicon();
  renderLoading();
  try {
    client = getSupabaseClient();
    const user = await getSessionUser(client);
    if (!user) return window.location.assign(loginUrl());
    memberships = await resolveStaffMemberships(client, user.id);
    if (memberships.length === 1) await mountBranch(memberships[0]);
    else renderBranchPicker();
    if (checkInEnabled) {
      startCheckInPolling(window, document, refreshCheckIns);
    }
  } catch (error) {
    if (error instanceof UnauthorizedStaffError) return renderUnauthorized();
    root.innerHTML = `<main class="fidelity-centered"><section class="fidelity-message-card"><h1>No pudimos cargar el panel</h1><p class="fidelity-muted">${escapeHtml(error.message)}</p><a class="fidelity-button fidelity-button-primary" href="${loginUrl()}">Volver al ingreso</a></section></main>`;
  }
}

void start();
