import { NEXAR_LOGO_DATA_URI } from '../brand/assets.js';
import { renderAdminDashboard } from './admin-dashboard.js';
import { renderClientes } from './clientes.js';
import { renderVentas } from './ventas.js';

const roleNames = { admin: 'Administración', vendedor: 'Vendedor' };

export function renderLogin(root, { message = '', onSubmit }) {
  root.innerHTML = `
    <main class="login-layout">
      <section class="login-card" aria-labelledby="login-title">
        <a class="brand-link" href="./" aria-label="Nexar Sistemas, inicio"><img class="brand-logo" src="${NEXAR_LOGO_DATA_URI}" alt="Nexar Sistemas" /></a>
        <p class="eyebrow">Portal seguro</p>
        <h1 id="login-title">Ingresar</h1>
        <p class="muted">Accedé con las credenciales de tu cuenta.</p>
        <form id="login-form">
          <label for="email">Email</label>
          <input id="email" name="email" type="email" autocomplete="username" required />
          <label for="password">Contraseña</label>
          <input id="password" name="password" type="password" autocomplete="current-password" required />
          <p id="form-status" class="status" role="status" aria-live="polite" ${message ? '' : 'hidden'}>${message}</p>
          <button class="button primary" type="submit">Ingresar</button>
        </form>
      </section>
      <aside class="login-aside" aria-hidden="true"><div class="orb"></div><p>Una plataforma para acompañar el crecimiento de tu negocio.</p></aside>
    </main>`;

  const form = root.querySelector('#login-form');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button');
    const status = form.querySelector('#form-status');
    button.disabled = true;
    button.textContent = 'Ingresando…';
    status.hidden = true;
    try {
      await onSubmit(new FormData(form).get('email').trim(), new FormData(form).get('password'));
    } catch (error) {
      status.textContent = error.message;
      status.hidden = false;
      status.dataset.type = 'error';
      button.disabled = false;
      button.textContent = 'Ingresar';
    }
  });
}

export function renderShell(root, profile, onLogout, dashboard = null, onRetryDashboard = null, adminView = 'inicio', clientes = null, handlers = {}, ventas = null) {
  const admin = profile.rol === 'admin';
  const dashboardHome = admin && adminView === 'inicio';
  const title = admin ? 'Inicio' : 'Portal Vendedor';
  const sections = admin ? ['Vendedores', 'Clientes', 'Ventas', 'Licencias', 'Comisiones'] : ['Inicio'];
  root.innerHTML = `
    <div class="portal-layout${dashboardHome ? ' admin-dashboard-layout' : ''}">
      <aside class="sidebar">
        <a class="brand-link sidebar-brand" href="#inicio" aria-label="Nexar Sistemas"><img class="brand-logo" src="${NEXAR_LOGO_DATA_URI}" alt="Nexar Sistemas" /></a>
        <p class="nav-label">ESPACIO DE TRABAJO</p>
        <nav aria-label="Navegación principal"><a class="nav-item ${adminView === 'inicio' ? 'active' : ''}" href="#inicio" data-admin-view="inicio">Inicio</a>${admin ? `<a class="nav-item ${adminView === 'clientes' ? 'active' : ''}" href="#clientes" data-admin-view="clientes">Clientes</a><a class="nav-item ${adminView === 'ventas' ? 'active' : ''}" href="#ventas" data-admin-view="ventas">Ventas</a>` : ''}</nav>
        <div class="sidebar-bottom"><span class="role-pill">${roleNames[profile.rol]}</span></div>
      </aside>
      <main class="portal-main" id="${admin ? adminView : 'inicio'}">
        <header class="topbar">
          ${dashboardHome ? `<form id="dashboard-search" class="dashboard-search" role="search" aria-label="Buscar clientes">
            <input name="query" type="search" aria-label="Nombre, email o documento del cliente" placeholder="Buscar cliente…" required />
            <button class="button secondary" type="submit">Buscar</button>
          </form>` : `<span class="topbar-role">${roleNames[profile.rol]}</span>`}
          <div class="user-menu"><span>${escapeHtml(profile.nombre)}</span><button class="button quiet" id="logout" type="button">Cerrar sesión</button></div>
        </header>
        ${admin && adminView === 'clientes' ? renderClientes(clientes, clientes?.detail) : admin && adminView === 'ventas' ? renderVentas(ventas, ventas?.detail) : `<section class="welcome"><p class="eyebrow">${roleNames[profile.rol]}</p><h1>${title}</h1><p class="muted">Bienvenido/a, ${escapeHtml(profile.nombre)}.</p></section>
        ${admin ? renderAdminDashboard(dashboard) : `<section class="module-grid" aria-label="Secciones del portal">
          ${sections.map((section, index) => `<article class="module-card"><span class="module-index">0${index + 1}</span><h2>${section}</h2><p>Disponible próximamente</p></article>`).join('')}
        </section>`}`}
      </main>
    </div>`;
  root.querySelector('#logout').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try { await onLogout(); } catch { button.disabled = false; }
  });
  root.querySelector('#retry-dashboard')?.addEventListener('click', () => onRetryDashboard?.());
  root.querySelector('#dashboard-search')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const query = new FormData(event.currentTarget).get('query').trim();
    if (query) handlers.onNavigate?.('clientes', query);
  });
  root.querySelectorAll?.('[data-admin-view]').forEach((link) => link.addEventListener('click', (event) => {
    event.preventDefault();
    handlers.onNavigate?.(event.currentTarget.dataset.adminView);
  }));
  root.querySelector('#client-search')?.addEventListener('submit', (event) => {
    event.preventDefault();
    handlers.onSearch?.(new FormData(event.currentTarget).get('query'));
  });
  root.querySelectorAll?.('[data-client-id]').forEach((button) => button.addEventListener('click', () => handlers.onSelect?.(button.dataset.clientId)));
  root.querySelector('#new-client')?.addEventListener('click', () => handlers.onCreateClient?.());
  root.querySelector('#edit-client')?.addEventListener('click', () => handlers.onEditClient?.());
  root.querySelector('#cancel-client-form')?.addEventListener('click', () => handlers.onCancelClientForm?.());
  root.querySelector('#client-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    handlers.onSaveClient?.(Object.fromEntries(new FormData(event.currentTarget)));
  });
  root.querySelector('#retry-clientes')?.addEventListener('click', () => handlers.onRetryList?.());
  root.querySelector('#retry-client-detail')?.addEventListener('click', () => handlers.onRetryDetail?.());
  root.querySelector('#close-client-detail')?.addEventListener('click', () => handlers.onCloseDetail?.());
  root.querySelector('#sale-filters')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    handlers.onFilterSales?.({ estado: form.get('estado'), desde: form.get('desde'), hasta: form.get('hasta') });
  });
  root.querySelectorAll?.('[data-sale-id]').forEach((button) => button.addEventListener('click', () => handlers.onSelectSale?.(button.dataset.saleId)));
  root.querySelector('#retry-ventas')?.addEventListener('click', () => handlers.onRetrySales?.());
  root.querySelector('#retry-venta-detail')?.addEventListener('click', () => handlers.onRetrySaleDetail?.());
  root.querySelector('#close-venta-detail')?.addEventListener('click', () => handlers.onCloseSaleDetail?.());
  root.querySelector('#new-sale')?.addEventListener('click', () => handlers.onCreateSale?.());
  root.querySelector('#cancel-sale-form')?.addEventListener('click', () => handlers.onCancelSaleForm?.());
  root.querySelector('#create-client-from-sale')?.addEventListener('click', () => handlers.onCreateClientFromSale?.());
  root.querySelector('#add-sale-item')?.addEventListener('click', () => handlers.onAddSaleItem?.());
  root.querySelectorAll?.('[data-remove-sale-item]').forEach((button) => button.addEventListener('click', () => handlers.onRemoveSaleItem?.(Number(button.dataset.removeSaleItem))));
  root.querySelectorAll?.('[data-sale-item-field]').forEach((field) => field.addEventListener('change', () => handlers.onChangeSaleItem?.(Number(field.dataset.saleItem), field.dataset.saleItemField, field.value)));
  root.querySelector('#sale-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    handlers.onSaveSale?.(Object.fromEntries(new FormData(event.currentTarget)));
  });
  root.querySelector('#search-sale-clients')?.addEventListener('click', () => handlers.onSearchSaleClients?.(root.querySelector('#sale-client-query')?.value || ''));
  root.querySelector('#sale-client-query')?.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    handlers.onSearchSaleClients?.(event.currentTarget.value);
  });
  root.querySelectorAll?.('#sale-client,#sale-seller,#sale-date,#sale-currency').forEach((field) => field.addEventListener('change', () => handlers.onChangeSaleField?.(field.name, field.value)));
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}
