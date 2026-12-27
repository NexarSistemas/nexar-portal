import { NEXAR_FAVICON_DATA_URI } from './brand/assets.js';
import { canCreateSales, commercialViews, signIn, signOut, resolveProfile } from './auth/auth.js';
import { restoreSession, watchSession } from './auth/session.js';
import { authorizeRecovery, invalidRecovery, recoveryCallback, requestRecovery, updateRecoveryPassword } from './auth/recovery.js';
import { createPortalRecoveryClient, getSupabaseClient } from './supabase/client.js';
import { loadAdminAudit, loadAdminDashboard } from './dashboard/admin.js';
import { loadPagoDetail, loadPagos } from './dashboard/pagos.js';
import { clearClienteDetail, clientValues, createRequestGuard, loadClienteDetail, loadClientes, saveCliente, validateClient } from './dashboard/clientes.js';
import { clearVentaDetail, createRequestGuard as createVentasRequestGuard, eligibleSaleCatalog, loadVentaDetail, loadVentaFormData, loadVentas, newSaleItem, restoreSaleFormAfterSaveFailure, saleMatchesFilters, saveVenta, searchVentaClientes, selectedSaleClient, validateSale } from './dashboard/ventas.js';
import { renderLogin, renderShell } from './ui/shell.js';
import { commercialTitle, loadCommercialActivity } from './ui/commercial.js';
import { renderRecovery } from './ui/recovery.js';
import './styles/main.css';

const favicon = document.createElement('link');
favicon.rel = 'icon';
favicon.type = 'image/png';
favicon.href = NEXAR_FAVICON_DATA_URI;
document.head.append(favicon);

const root = document.querySelector('#app');
let profile = null;
let dashboard = null;
let audit = null;
let adminView = 'inicio';
let clientes = null;
let ventas = null;
let pagos = null;
let commercial = null;
const pagosRequest = createRequestGuard();
const pagoDetailRequest = createRequestGuard();
const clientesRequest = createRequestGuard();
const dashboardRequest = createRequestGuard();
const auditRequest = createRequestGuard();
const detalleRequest = createRequestGuard();
const clienteSaveRequest = createRequestGuard();
const ventasRequest = createVentasRequestGuard();
const ventaDetalleRequest = createVentasRequestGuard();
const ventaFormRequest = createVentasRequestGuard();
const ventaSaveRequest = createVentasRequestGuard();
const ventaClientSearchRequest = createVentasRequestGuard();
const commercialRequest = createRequestGuard();
const authRequest = createRequestGuard();
let unsubscribe = null;

function showLogin(message = '') {
  authRequest.next();
  pagosRequest.next();
  pagoDetailRequest.next();
  dashboardRequest.next();
  auditRequest.next();
  clientesRequest.next();
  detalleRequest.next();
  clienteSaveRequest.next();
  ventasRequest.next();
  ventaDetalleRequest.next();
  ventaFormRequest.next();
  ventaSaveRequest.next();
  ventaClientSearchRequest.next();
  commercialRequest.next();
  profile = null;
  dashboard = null;
  audit = null;
  adminView = 'inicio';
  clientes = null;
  ventas = null;
  pagos = null;
  commercial = null;
  renderLogin(root, { message, onRecovery: (email) => requestRecovery(getSupabaseClient(), email, window.location.href), onSubmit: async (email, password) => {
    const user = await signIn(email, password);
    await handleAuthUser(user);
  } });
}

function showPortal() {
  if (!profile) return;
  if (profile.rol === 'admin' && adminView === 'inicio' && !dashboard) {
    void loadDashboard();
    return;
  }
  renderShell(root, profile, async () => { await signOut(); showLogin(); }, dashboard && { ...dashboard, audit }, loadDashboard, adminView, clientes, clientHandlers(), ventas, pagos, commercial);
}

function openProfile(nextProfile) {
  const changed = !profile || profile.user_id !== nextProfile.user_id
    || profile.rol !== nextProfile.rol || profile.vendedor_id !== nextProfile.vendedor_id;
  if (profile && changed) showLogin();
  profile = nextProfile;
  if (changed && profile.rol !== 'admin') {
    clientHandlers().onNavigate(commercialViews(profile.rol)[0]);
    return;
  }
  showPortal();
}

function clientHandlers() {
  return {
    onNavigate(view, query) {
      const generalView = profile?.rol === 'admin' && ['inicio', 'clientes', 'pagos'].includes(view);
      if (!generalView && !commercialViews(profile?.rol).includes(view)) return;
      adminView = view;
      if (view !== 'inicio') {
        auditRequest.next();
        audit = null;
      }
      if (view !== 'clientes') {
        clientesRequest.next();
        detalleRequest.next();
        clienteSaveRequest.next();
        if (clientes) clientes = { ...clearClienteDetail(clientes), form: null };
      }
      if (view !== 'ventas') {
        ventaDetalleRequest.next();
        ventaFormRequest.next();
        ventaSaveRequest.next();
        ventaClientSearchRequest.next();
        if (ventas) ventas = { ...clearVentaDetail(ventas), form: null };
      }
      commercialRequest.next();
      if (view !== 'pagos') {
        pagosRequest.next();
        pagoDetailRequest.next();
        pagos = null;
      }
      if (view === 'clientes' && (!clientes || query !== undefined)) return void loadClients(query);
      if (view === 'ventas' && !ventas) return void loadSales();
      if (view === 'pagos' && !pagos) return void loadPayments();
      if (commercialTitle(view)) return void loadActivity(view);
      showPortal();
    },
    onCommercialPage(page) { void loadActivity(adminView, page); },
    onAuditPage(page) { void loadAuditPage(page); },
    onChangePaymentsPage(page) { void loadPayments(page); },
    onSelectPayment(id) { void loadPaymentDetail(id); },
    onClosePaymentDetail() {
      const selected = pagos?.selected;
      if (!selected) return;
      pagoDetailRequest.next();
      pagos = { ...pagos, selected: null, detail: null };
      showPortal();
      root.querySelector(`[data-payment-id="${CSS.escape(selected)}"]`)?.focus();
    },
    onSearch(query) { void loadClients(query); },
    onCreateClient() {
      clientesRequest.next();
      detalleRequest.next();
      clienteSaveRequest.next();
      clientes = { ...clientes, selected: null, detail: null, form: { id: null, values: {}, status: 'ready', error: '' }, notice: '' };
      showPortal();
    },
    onEditClient() {
      const cliente = clientes?.detail?.data?.cliente;
      if (!cliente) return;
      clientesRequest.next();
      detalleRequest.next();
      clienteSaveRequest.next();
      clientes = { ...clientes, form: { id: cliente.id, values: clientValues(cliente), status: 'ready', error: '' }, notice: '' };
      showPortal();
    },
    onCancelClientForm() {
      const query = clientes?.query || '';
      const reloadList = clientes?.status === 'loading';
      clienteSaveRequest.next();
      clientes = { ...clientes, form: null };
      showPortal();
      if (reloadList) void loadClients(query);
    },
    onSaveClient(values) { void saveClient(values); },
    onRetryList() { void loadClients(clientes?.query || ''); },
    onSelect(id) {
      const cliente = clientes?.items?.find((item) => item.id === id);
      if (cliente) void loadDetail(cliente);
    },
    onRetryDetail() { if (clientes?.selected) void loadDetail(clientes.selected); },
    onCloseDetail() { detalleRequest.next(); clienteSaveRequest.next(); clientes = clearClienteDetail(clientes); showPortal(); },
    onFilterSales(filters) { void loadSales(filters); },
    onRetrySales() { void loadSales(ventas?.filters || {}); },
    onSelectSale(id) {
      const venta = ventas?.items?.find((item) => item.id === id);
      if (venta) void loadSaleDetail(venta);
    },
    onRetrySaleDetail() { if (ventas?.selected) void loadSaleDetail(ventas.selected); },
    onCloseSaleDetail() { ventaDetalleRequest.next(); ventas = clearVentaDetail(ventas); showPortal(); },
    onCreateSale() { void createSaleForm(); },
    onCancelSaleForm() { ventaFormRequest.next(); ventaSaveRequest.next(); ventaClientSearchRequest.next(); ventas = { ...ventas, form: null }; showPortal(); },
    onCreateClientFromSale() {
      if (profile?.rol !== 'admin') return;
      ventaFormRequest.next();
      ventaSaveRequest.next();
      ventaClientSearchRequest.next();
      adminView = 'clientes';
      clientesRequest.next();
      detalleRequest.next();
      clienteSaveRequest.next();
      clientes = { ...clientes, selected: null, detail: null, form: { id: null, values: {}, status: 'ready', error: '' }, notice: '' };
      showPortal();
    },
    onAddSaleItem() {
      if (!ventas?.form || ventas.form.status === 'saving') return;
      ventas = { ...ventas, form: { ...ventas.form, values: { ...ventas.form.values, items: [...(ventas.form.values.items ?? []), newSaleItem()] } } };
      showPortal();
    },
    onRemoveSaleItem(index) {
      if (!ventas?.form || ventas.form.status === 'saving') return;
      const items = (ventas.form.values.items ?? []).filter((_, itemIndex) => itemIndex !== index);
      ventas = { ...ventas, form: { ...ventas.form, values: { ...ventas.form.values, items } } };
      showPortal();
    },
    onChangeSaleItem(index, field, value) {
      if (!ventas?.form || ventas.form.status === 'saving') return;
      const items = [...(ventas.form.values.items ?? [])];
      const item = { ...items[index], [field]: value };
      if (field === 'producto_id') item.plan_id = null;
      items[index] = item;
      ventas = { ...ventas, form: { ...ventas.form, values: { ...ventas.form.values, items } } };
      showPortal();
    },
    onChangeSaleField(field, value) {
      if (!ventas?.form || ventas.form.status === 'saving') return;
      const selectedClient = field === 'cliente_id'
        ? selectedSaleClient(ventas.form, value)
        : ventas.form.selectedClient;
      const values = { ...ventas.form.values, [field]: value };
      if (field === 'fecha_venta' || field === 'moneda') {
        const { planes } = eligibleSaleCatalog(ventas.form.catalogo, values);
        values.items = (values.items ?? []).map((item) => (
          planes.some((plan) => plan.id === item.plan_id && plan.producto_id === item.producto_id)
            ? item
            : { ...item, plan_id: null }
        ));
      }
      ventas = { ...ventas, form: { ...ventas.form, values, selectedClient } };
      showPortal();
    },
    onSearchSaleClients(query) { void searchSaleClients(query); },
    onSaveSale(values) { void saveSale(values); },
  };
}

async function loadAuditPage(page) {
  if (profile?.rol !== 'admin' || adminView !== 'inicio') return;
  const request = auditRequest.next();
  audit = { status: 'loading', page };
  showPortal();
  try {
    const data = await loadAdminAudit(getSupabaseClient(), page);
    if (!auditRequest.isCurrent(request)) return;
    audit = { status: 'ready', page, ...data };
  } catch {
    if (!auditRequest.isCurrent(request)) return;
    audit = { status: 'error', page };
  }
  const keepFocus = document.activeElement?.id === 'dashboard-audit-title';
  showPortal();
  if (keepFocus) root.querySelector('#dashboard-audit-title')?.focus({ preventScroll: true });
}

async function loadDashboard() {
  if (profile?.rol !== 'admin') return;
  const request = dashboardRequest.next();
  dashboard = { status: 'loading' };
  showPortal();
  try {
    const data = await loadAdminDashboard(getSupabaseClient());
    if (!dashboardRequest.isCurrent(request)) return;
    dashboard = { status: 'ready', ...data };
  } catch {
    if (!dashboardRequest.isCurrent(request)) return;
    dashboard = { status: 'error' };
  }
  if (profile?.rol === 'admin' && adminView === 'inicio') showPortal();
}

async function loadPayments(page = 0) {
  if (profile?.rol !== 'admin' || adminView !== 'pagos') return;
  const request = pagosRequest.next();
  pagoDetailRequest.next();
  pagos = { status: 'loading', page };
  showPortal();
  root.querySelector('#payments-list-title')?.focus();
  try {
    const { items, hasNext } = await loadPagos(getSupabaseClient(), page);
    if (!pagosRequest.isCurrent(request)) return;
    pagos = { status: items.length ? 'ready' : 'empty', items, hasNext, page };
  } catch {
    if (!pagosRequest.isCurrent(request)) return;
    pagos = { status: 'error', page };
  }
  const restoreFocus = document.activeElement?.id === 'payments-list-title';
  showPortal();
  if (restoreFocus) root.querySelector('#payments-list-title')?.focus();
}

async function loadPaymentDetail(id) {
  if (profile?.rol !== 'admin' || adminView !== 'pagos' || !pagos?.items?.some((payment) => payment.id === id)) return;
  const request = pagoDetailRequest.next();
  pagos = { ...pagos, selected: id, detail: { status: 'loading' } };
  showPortal();
  root.querySelector('#payment-detail-title')?.focus();
  try {
    const data = await loadPagoDetail(getSupabaseClient(), id);
    if (!pagoDetailRequest.isCurrent(request)) return;
    pagos = { ...pagos, detail: { status: data ? 'ready' : 'empty', data } };
  } catch {
    if (!pagoDetailRequest.isCurrent(request)) return;
    pagos = { ...pagos, detail: { status: 'error' } };
  }
  const focusId = document.activeElement?.id;
  showPortal();
  if (focusId === 'payment-detail-title' || focusId === 'close-payment-detail') {
    root.querySelector(`#${focusId}`)?.focus();
  }
}

async function loadClients(query = '') {
  if (profile?.rol !== 'admin') return;
  const request = clientesRequest.next();
  detalleRequest.next();
  clientes = { ...clientes, status: 'loading', items: clientes?.items ?? [], query, detail: null, selected: null };
  showPortal();
  try {
    const items = await loadClientes(getSupabaseClient(), query);
    if (!clientesRequest.isCurrent(request)) return;
    clientes = { ...clientes, status: items.length ? 'ready' : 'empty', items, query, detail: null, selected: null };
  } catch {
    if (!clientesRequest.isCurrent(request)) return;
    clientes = { ...clientes, status: 'error', items: [], query };
  }
  if (profile?.rol === 'admin' && adminView === 'clientes') showPortal();
}

async function loadDetail(cliente) {
  if (profile?.rol !== 'admin') return;
  const request = detalleRequest.next();
  clienteSaveRequest.next();
  clientes = { ...clientes, selected: cliente, detail: { status: 'loading' }, form: null };
  showPortal();
  try {
    const data = await loadClienteDetail(getSupabaseClient(), cliente);
    if (!detalleRequest.isCurrent(request)) return;
    clientes = { ...clientes, selected: cliente, detail: { status: 'ready', data } };
  } catch {
    if (!detalleRequest.isCurrent(request)) return;
    clientes = { ...clientes, selected: cliente, detail: { status: 'error' } };
  }
  if (profile?.rol === 'admin' && adminView === 'clientes') showPortal();
}

async function saveClient(values) {
  if (profile?.rol !== 'admin' || !clientes?.form || clientes.form.status === 'saving') return;
  const validation = validateClient(values);
  if (validation.error) {
    clientes = { ...clientes, form: { ...clientes.form, values, status: 'ready', error: validation.error } };
    showPortal();
    return;
  }
  const form = clientes.form;
  const request = clienteSaveRequest.next();
  clientes = { ...clientes, form: { ...form, values, status: 'saving', error: '' } };
  showPortal();
  try {
    const saved = await saveCliente(getSupabaseClient(), form.id, validation.client);
    if (!clienteSaveRequest.isCurrent(request)) return;
    const items = form.id ? (clientes.items ?? []).map((item) => item.id === saved.id ? saved : item) : [saved, ...(clientes.items ?? [])];
    clientes = { ...clientes, status: items.length ? 'ready' : 'empty', items, form: null, notice: form.id ? 'Los cambios se guardaron correctamente.' : 'El cliente se creó correctamente.' };
    void loadDetail(saved);
  } catch {
    if (!clienteSaveRequest.isCurrent(request)) return;
    clientes = { ...clientes, form: { ...form, values, status: 'ready', error: 'No pudimos guardar el cliente. Intentá nuevamente.' } };
    showPortal();
  }
}

async function loadSales(filters = {}) {
  if (!commercialViews(profile?.rol).includes('ventas')) return;
  const request = ventasRequest.next();
  ventaDetalleRequest.next();
  ventas = { ...ventas, status: 'loading', items: ventas?.items ?? [], filters, detail: null, selected: null };
  showPortal();
  try {
    const items = await loadVentas(getSupabaseClient(), filters);
    if (!ventasRequest.isCurrent(request)) return;
    ventas = { status: items.length ? 'ready' : 'empty', items, filters, detail: null, selected: null };
  } catch {
    if (!ventasRequest.isCurrent(request)) return;
    ventas = { ...ventas, status: 'error', items: [], filters };
  }
  if (adminView === 'ventas') showPortal();
}

async function loadSaleDetail(venta) {
  if (!commercialViews(profile?.rol).includes('ventas')) return;
  const request = ventaDetalleRequest.next();
  ventas = { ...ventas, selected: venta, detail: { status: 'loading' } };
  showPortal();
  try {
    const data = await loadVentaDetail(getSupabaseClient(), venta, {
      fullAccess: profile.rol === 'admin',
      ownSale: profile.rol === 'vendedor',
    });
    if (!ventaDetalleRequest.isCurrent(request)) return;
    ventas = { ...ventas, selected: venta, detail: { status: 'ready', data } };
  } catch {
    if (!ventaDetalleRequest.isCurrent(request)) return;
    ventas = { ...ventas, selected: venta, detail: { status: 'error' } };
  }
  if (adminView === 'ventas') showPortal();
}

async function loadActivity(view, page = 0) {
  if (!commercialTitle(view) || !commercialViews(profile?.rol).includes(view)) return;
  const request = commercialRequest.next();
  commercial = { view, page, status: 'loading' };
  showPortal();
  try {
    const { items, hasNext } = await loadCommercialActivity(getSupabaseClient(), view, page, profile.rol);
    if (!commercialRequest.isCurrent(request)) return;
    commercial = { view, page, items, hasNext, status: items.length ? 'ready' : 'empty' };
  } catch {
    if (!commercialRequest.isCurrent(request)) return;
    commercial = { view, page, status: 'error' };
  }
  showPortal();
}

async function createSaleForm() {
  if (!canCreateSales(profile?.rol)) return;
  ventaDetalleRequest.next();
  ventaSaveRequest.next();
  const request = ventaFormRequest.next();
  const values = { cliente_id: '', vendedor_id: '', fecha_venta: new Date().toISOString(), moneda: 'ARS', items: [newSaleItem()] };
  ventas = { ...ventas, selected: null, detail: null, form: { values, catalogo: {}, clientes: [], selectedClient: null, clientQuery: '', status: 'loading', error: '' }, notice: '' };
  showPortal();
  try {
    const catalogo = await loadVentaFormData(getSupabaseClient());
    if (!ventaFormRequest.isCurrent(request)) return;
    ventas = { ...ventas, form: { values, catalogo, clientes: [], selectedClient: null, clientQuery: '', status: 'ready', error: '', idempotencyKey: crypto.randomUUID() } };
  } catch {
    if (!ventaFormRequest.isCurrent(request)) return;
    ventas = { ...ventas, form: { values, catalogo: {}, clientes: [], selectedClient: null, clientQuery: '', status: 'ready', error: 'No pudimos cargar los datos para crear la venta.' } };
  }
  if (adminView === 'ventas') showPortal();
}

async function searchSaleClients(query) {
  if (!canCreateSales(profile?.rol) || !ventas?.form || ventas.form.status !== 'ready') return;
  const request = ventaClientSearchRequest.next();
  const form = ventas.form;
  ventas = { ...ventas, form: { ...form, clientQuery: query, clientSearchStatus: 'loading', clientSearchError: '' } };
  showPortal();
  try {
    const clientesEncontrados = await searchVentaClientes(getSupabaseClient(), query);
    if (!ventaClientSearchRequest.isCurrent(request)) return;
    ventas = { ...ventas, form: { ...ventas.form, clientQuery: query, clientes: clientesEncontrados, clientSearchStatus: clientesEncontrados.length ? 'ready' : 'empty', clientSearchError: '' } };
  } catch {
    if (!ventaClientSearchRequest.isCurrent(request)) return;
    ventas = { ...ventas, form: { ...ventas.form, clientQuery: query, clientSearchStatus: 'error', clientSearchError: 'No pudimos buscar clientes. Intentá nuevamente.' } };
  }
  if (adminView === 'ventas') showPortal();
}

async function saveSale(values) {
  if (!canCreateSales(profile?.rol) || !ventas?.form || ventas.form.status !== 'ready') return;
  const form = ventas.form;
  const input = { ...values, items: form.values.items };
  const validation = validateSale(input);
  if (validation.error) {
    ventas = { ...ventas, form: { ...form, values: input, error: validation.error } };
    showPortal();
    return;
  }
  ventaClientSearchRequest.next();
  const request = ventaSaveRequest.next();
  ventas = { ...ventas, form: { ...form, values: input, status: 'saving', error: '' } };
  showPortal();
  try {
    const created = await saveVenta(getSupabaseClient(), validation.sale, form.idempotencyKey);
    if (!ventaSaveRequest.isCurrent(request)) return;
    const items = saleMatchesFilters(created, ventas.filters)
      ? [created, ...(ventas.items ?? []).filter((item) => item.id !== created.id)]
      : ventas.items ?? [];
    ventas = { ...ventas, status: items.length ? 'ready' : 'empty', items, form: null, selected: created, detail: { status: 'loading' }, notice: 'La venta se creó correctamente.' };
    showPortal();
    void loadSaleDetail(created);
  } catch {
    if (!ventaSaveRequest.isCurrent(request)) return;
    ventas = { ...ventas, form: restoreSaleFormAfterSaveFailure(form, input) };
    showPortal();
  }
}

async function handleAuthUser(user) {
  if (profile && profile.user_id !== user.id) showLogin();
  const request = authRequest.next();
  try {
    const nextProfile = await resolveProfile(user.id);
    if (authRequest.isCurrent(request)) openProfile(nextProfile);
  } catch {
    if (authRequest.isCurrent(request)) showLogin('No pudimos validar el acceso. Iniciá sesión nuevamente.');
  }
}

function watchPortalSession(client) {
  unsubscribe ??= watchSession(client, (user) => user ? void handleAuthUser(user) : showLogin());
}

function returnToLogin(message = '') {
  watchPortalSession(getSupabaseClient());
  showLogin(message);
}

async function start() {
  root.innerHTML = '<main class="loading" role="status">Validando sesión…</main>';
  const callback = recoveryCallback(window.location.href);
  if (callback) {
    window.history.replaceState(null, '', callback.cleanUrl);
    try {
      const client = createPortalRecoveryClient();
      await authorizeRecovery(client, callback.credentials);
      renderRecovery(root, async (password, confirmation) => {
        await updateRecoveryPassword(client, password, confirmation);
        // La sesión temporal vive solo en memoria y nunca se comparte con el Portal.
        void client.auth.signOut({ scope: 'local' }).catch(() => {});
      }, () => returnToLogin());
    } catch {
      returnToLogin(invalidRecovery);
    }
    return;
  }
  try {
    const client = getSupabaseClient();
    watchPortalSession(client);
    const request = authRequest.next();
    const restoredProfile = await restoreSession(client);
    if (!authRequest.isCurrent(request)) return;
    if (restoredProfile) openProfile(restoredProfile);
    else showLogin();
  } catch (error) {
    showLogin(error.message.includes('configuración')
      ? 'Configurá las variables públicas de Supabase para iniciar.'
      : 'No pudimos validar el acceso. Iniciá sesión nuevamente.');
  }
}

window.addEventListener('pagehide', () => unsubscribe?.(), { once: true });
void start();
