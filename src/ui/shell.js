import { NEXAR_LOGO_DATA_URI } from '../brand/assets.js';
import { canCreateSales, commercialViews } from '../auth/auth.js';
import { dashboardIcon, renderAdminDashboard } from './admin-dashboard.js';
import { renderClientes } from './clientes.js';
import { renderVentas } from './ventas.js';
import { renderPagos } from './pagos.js';
import { commercialTitle, renderCommercialActivity } from './commercial.js';

const adminLogo = new URL('../brand/02-logo-horizontal-nexar-v1.2.svg', import.meta.url).href;
const roleNames = { admin: 'Panel administrativo', vendedor: 'Vendedor', referidor: 'Referidor' };
const navigation = {
  inicio: ['Inicio', 'dashboard'],
  clientes: ['Clientes', 'domain'],
  ventas: ['Ventas', 'point_of_sale'],
  pagos: ['Pagos', 'payments'],
  licencias: ['Licencias', 'verified_user'],
  vendedores: ['Vendedores', 'groups'],
  referidos: ['Referidos', 'group_add'],
  comisiones: ['Comisiones', 'percent'],
  liquidaciones: ['Liquidaciones', 'receipt_long'],
};
const mountedShells = new WeakMap();

function navLink(view, activeView) {
  const [label, icon] = navigation[view];
  const active = view === activeView;
  return `<a class="nav-item${active ? ' active' : ''}" href="#${view}" data-admin-view="${view}"${active ? ' aria-current="page"' : ''}>${dashboardIcon(icon)} ${label}</a>`;
}

export function renderLogin(root, { message = '', onSubmit, onRecovery }) {
  mountedShells.delete(root);
  root.innerHTML = `
    <main class="login-layout">
      <section class="login-card" aria-labelledby="login-title">
        <a class="brand-link" href="./" aria-label="Nexar Sistemas, inicio"><img class="brand-logo" src="${NEXAR_LOGO_DATA_URI}" alt="Nexar Sistemas" /></a>
        <p class="eyebrow">Nexar Admin Web</p>
        <h1 id="login-title">Ingresar</h1>
        <p class="muted">Accedé con las credenciales de tu cuenta.</p>
        <form id="login-form">
          <label for="email">Email</label>
          <input id="email" name="email" type="email" autocomplete="username" required />
          <label for="password">Contraseña</label>
          <input id="password" name="password" type="password" autocomplete="current-password" required />
          <p id="form-status" class="status" role="status" aria-live="polite" ${message ? '' : 'hidden'}>${message}</p>
          <button class="button primary" type="submit">Ingresar</button>
          <button class="button secondary" id="request-recovery" type="button">Olvidé mi contraseña</button>
        </form>
      </section>
      <aside class="login-aside" aria-hidden="true"><div class="orb"></div><p>Una plataforma para acompañar el crecimiento de tu negocio.</p></aside>
    </main>`;

  const form = root.querySelector('#login-form');
  const recovery = form.querySelector('#request-recovery');
  recovery.addEventListener('click', async () => {
    const email = form.querySelector('#email');
    if (!email.reportValidity()) return;
    const status = form.querySelector('#form-status');
    recovery.disabled = true;
    try {
      status.textContent = await onRecovery(email.value);
      status.dataset.type = '';
    } catch {
      status.textContent = 'No pudimos iniciar la recuperación. Intentá nuevamente.';
      status.dataset.type = 'error';
    } finally {
      status.hidden = false;
      recovery.disabled = false;
    }
  });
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

export function renderShell(root, profile, onLogout, dashboard = null, onRetryDashboard = null, adminView = 'inicio', clientes = null, handlers = {}, ventas = null, pagos = null, commercial = null) {
  const admin = profile.rol === 'admin';
  const dashboardHome = admin && adminView === 'inicio';
  const paymentsView = admin && adminView === 'pagos';
  const views = commercialViews(profile.rol);
  let content = '';
  if (paymentsView) content = renderPagos(pagos);
  else if (admin && adminView === 'clientes') content = renderClientes(clientes, clientes?.detail);
  else if (views.includes(adminView)) {
    content = adminView === 'ventas'
      ? renderVentas(ventas, ventas?.detail, { create: canCreateSales(profile.rol), createClient: admin })
      : renderCommercialActivity(adminView, commercial);
  } else if (dashboardHome) {
    content = `<section class="welcome"><h1>Te damos la bienvenida, ${escapeHtml(profile.nombre)}</h1><p class="muted">Resumen comercial y operativo de Nexar Sistemas</p></section>${renderAdminDashboard(dashboard)}`;
  }

  const title = navigation[adminView]?.[0] ?? roleNames[profile.rol];
  let shell = mountedShells.get(root);
  const outlet = root.querySelector('#portal-content');
  if (!shell || !outlet || shell.outlet !== outlet || shell.userId !== profile.user_id || shell.role !== profile.rol) {
    const operation = admin ? ['clientes', 'ventas', 'pagos', 'licencias'] : views;
    const activity = views.filter((view) => !operation.includes(view));
    root.innerHTML = `
      <div class="portal-layout admin-layout admin-dashboard-layout">
        <aside class="sidebar">
          <a class="brand-link sidebar-brand" href="#${admin ? 'inicio' : views[0]}" aria-label="Nexar Sistemas" data-admin-view="${admin ? 'inicio' : views[0]}"><img class="brand-logo" src="${adminLogo}" alt="Nexar Sistemas" /></a>
          <div class="dashboard-nav" id="dashboard-nav">
            <nav aria-label="Navegación principal">
              ${admin ? `<div>${navLink('inicio', adminView)}</div>` : ''}
              <div>${admin ? '<p class="nav-label">Operación comercial</p>' : ''}${operation.map((view) => navLink(view, adminView)).join('')}</div>
              ${activity.length ? `<div><p class="nav-label">Actividad comercial</p>${activity.map((view) => navLink(view, adminView)).join('')}</div>` : ''}
            </nav>
          </div>
          <button class="button dashboard-nav-toggle" id="dashboard-nav-toggle" type="button" aria-controls="dashboard-nav" aria-expanded="false" aria-label="Menú principal">${dashboardIcon('menu')}</button>
          <div class="sidebar-bottom"><span class="role-pill">Nexar Sistemas</span></div>
        </aside>
        <main class="portal-main" id="${adminView}">
          <header class="topbar">
            <div class="dashboard-breadcrumb"><strong>${title}</strong><span>${roleNames[profile.rol]}</span></div>
            ${admin ? `<form id="dashboard-search" class="dashboard-search" role="search" aria-label="Buscar clientes">
              <input name="query" type="search" aria-label="Nombre, email o documento del cliente" placeholder="Buscar cliente…" required />
              <button class="button secondary" type="submit" aria-label="Buscar">${dashboardIcon('search')}</button>
            </form>` : ''}
            <div class="user-menu"><span>${escapeHtml(profile.nombre)}</span><button class="button quiet" id="logout" type="button">Cerrar sesión</button></div>
          </header>
          <div id="portal-content" tabindex="-1">${content}</div>
        </main>
      </div>`;
    shell = { outlet: root.querySelector('#portal-content'), userId: profile.user_id, role: profile.rol };
    mountedShells.set(root, shell);
    const menu = root.querySelector('#dashboard-nav-toggle');
    root.querySelector('#logout').addEventListener('click', async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try { await onLogout(); } catch { button.disabled = false; }
    });
    menu?.addEventListener('click', () => {
      menu.setAttribute('aria-expanded', String(menu.getAttribute('aria-expanded') === 'false'));
    });
    root.querySelector('#dashboard-search')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const query = new FormData(event.currentTarget).get('query').trim();
      if (query) handlers.onNavigate?.('clientes', query);
    });
    root.querySelectorAll?.('[data-admin-view]').forEach((link) => link.addEventListener('click', (event) => {
      event.preventDefault();
      menu?.setAttribute('aria-expanded', 'false');
      handlers.onNavigate?.(event.currentTarget.dataset.adminView);
      if (shell.outlet && !shell.outlet.contains(root.ownerDocument.activeElement)) {
        shell.outlet.focus({ preventScroll: true });
        root.ownerDocument.defaultView.scrollTo(0, 0);
      }
    }));
  } else {
    if (shell.view !== adminView) {
      outlet.closest('main').id = adminView;
      root.querySelector('.dashboard-breadcrumb strong').textContent = title;
      for (const link of root.querySelectorAll('.dashboard-nav [data-admin-view]')) {
        const active = link.dataset.adminView === adminView;
        link.classList.toggle('active', active);
        if (active) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      }
    }
    root.querySelector('.user-menu > span').textContent = profile.nombre;
    shell.view = adminView;
    if (shell.content === content) return;
    outlet.innerHTML = content;
  }
  shell.view = adminView;
  shell.content = content;
  root.querySelector('#retry-dashboard')?.addEventListener('click', () => onRetryDashboard?.());
  root.querySelectorAll?.('[data-audit-page]').forEach((button) => button.addEventListener('click', () => {
    handlers.onAuditPage?.(Number(button.dataset.auditPage));
    root.querySelector('#dashboard-audit-title')?.focus({ preventScroll: true });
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
  root.querySelectorAll?.('[data-payment-id]').forEach((button) => button.addEventListener('click', () => handlers.onSelectPayment?.(button.dataset.paymentId)));
  root.querySelector('#previous-payments')?.addEventListener('click', () => handlers.onChangePaymentsPage?.(pagos.page - 1));
  root.querySelector('#next-payments')?.addEventListener('click', () => handlers.onChangePaymentsPage?.(pagos.page + 1));
  root.querySelector('#retry-payments')?.addEventListener('click', () => handlers.onChangePaymentsPage?.(pagos.page));
  root.querySelector('#retry-payment-detail')?.addEventListener('click', () => handlers.onSelectPayment?.(pagos.selected));
  root.querySelector('#close-payment-detail')?.addEventListener('click', () => handlers.onClosePaymentDetail?.());
  root.querySelector('#retry-ventas')?.addEventListener('click', () => handlers.onRetrySales?.());
  root.querySelector('#retry-commercial')?.addEventListener('click', () => handlers.onCommercialPage?.(commercial.page));
  root.querySelector('#previous-commercial')?.addEventListener('click', () => handlers.onCommercialPage?.(commercial.page - 1));
  root.querySelector('#next-commercial')?.addEventListener('click', () => handlers.onCommercialPage?.(commercial.page + 1));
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
