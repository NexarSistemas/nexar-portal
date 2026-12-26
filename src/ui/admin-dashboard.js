import { date, escapeHtml, money } from './ventas.js';

const formatCount = new Intl.NumberFormat('es-AR');
const metricIcons = {
  clientes: 'domain',
  ventas: 'point_of_sale',
  licencias: 'verified_user',
  vendedores: 'groups',
  comisiones: 'account_balance_wallet',
};

export function dashboardIcon(name) {
  return `<span class="dashboard-icon" aria-hidden="true">${name}</span>`;
}

function renderPending(label, count) {
  return `<li><span>${label}</span><strong>${dashboardIcon('schedule')}${formatCount.format(count)}</strong></li>`;
}

export function renderAdminDashboard(dashboard) {
  if (!dashboard || dashboard.status === 'loading') {
    return '<section class="dashboard-status" role="status"><p>Cargando resumen operativo…</p></section>';
  }

  if (dashboard.status === 'error') {
    return `
      <section class="dashboard-status dashboard-error" role="alert">
        <p>No pudimos cargar el resumen operativo.</p>
        <button class="button secondary" id="retry-dashboard" type="button">Reintentar</button>
      </section>`;
  }

  const { metrics, months, pendingSales, pendingCommissions, sales } = dashboard;
  return `
    <section class="dashboard-grid" aria-label="Indicadores operativos">
      ${metrics.map(({ key, label, value }) => `
        <article class="metric-card" data-metric="${escapeHtml(key)}">
          <h2 class="metric-label">${escapeHtml(label)}</h2>
          <span class="metric-icon">${dashboardIcon(metricIcons[key] || 'analytics')}</span>
          <p class="metric-value">${formatCount.format(value)}</p>
        </article>`).join('')}
    </section>
    <div class="dashboard-panels">
      <section class="dashboard-panel dashboard-evolution">
        <h2>Evolución comercial</h2>
        <p class="muted">Ventas registradas por mes · últimos seis meses</p>
        ${renderChart(months)}
      </section>
      <section class="dashboard-panel">
        <h2>Alertas y pendientes</h2>
        <p class="muted">Operaciones que requieren atención</p>
        ${pendingSales || pendingCommissions ? `
          <ul class="dashboard-pending">
            ${pendingSales ? renderPending('Ventas pendientes', pendingSales) : ''}
            ${pendingCommissions ? renderPending('Comisiones pendientes', pendingCommissions) : ''}
          </ul>` : '<p class="muted">Sin ventas ni comisiones pendientes.</p>'}
      </section>
      <section class="dashboard-panel">
        <div class="dashboard-panel-heading">
          <div><h2>Últimas ventas</h2><p class="muted">Operaciones recientes registradas por la fuerza de ventas</p></div>
          <a href="#ventas" data-admin-view="ventas">Ver todas las ventas</a>
        </div>
        ${renderSales(sales)}
      </section>
      <section class="dashboard-panel">
        <h2>Actividad reciente</h2>
        <div class="dashboard-activity-empty">
          ${dashboardIcon('history')}
          <p class="muted">La bitácora aún no está disponible en el panel web.</p>
        </div>
      </section>
    </div>`;
}

function renderChart(months) {
  const max = Math.max(...months.map(({ value }) => value));
  if (!max) return '<p class="muted">Aún no hay ventas en este período.</p>';

  return `<p class="dashboard-chart-legend">Cantidad de ventas</p>
  <ul class="dashboard-chart" aria-label="Cantidad de ventas por mes">
    ${months.map(({ label, value }) => `
      <li>
        <div class="dashboard-bar-track">
          <div class="dashboard-bar-value" style="--bar-size:${value / max * 100}%">
            <strong>${formatCount.format(value)}</strong>
            <span aria-hidden="true"></span>
          </div>
        </div>
        <span class="dashboard-month">${escapeHtml(label)}</span>
      </li>`).join('')}
  </ul>`;
}

function renderSales(sales) {
  if (!sales.length) return '<p class="muted">Aún no hay ventas registradas.</p>';

  return `<div class="dashboard-table" tabindex="0" role="region" aria-label="Tabla de últimas ventas">
    <table aria-label="Últimas ventas">
      <thead><tr><th scope="col">Fecha</th><th scope="col">Cliente</th><th scope="col">Importe</th><th scope="col">Estado</th></tr></thead>
      <tbody>
        ${sales.map((sale) => `<tr>
          <td>${date(sale.fecha_venta)}</td>
          <td>${escapeHtml(sale.clientes?.nombre_completo || 'No disponible')}</td>
          <td>${sale.importe_total == null || !sale.moneda ? '—' : money(sale.importe_total, sale.moneda)}</td>
          <td><span class="dashboard-sale-status" data-state="${escapeHtml(sale.estado)}">${escapeHtml(sale.estado)}</span></td>
        </tr>`).join('')}
      </tbody>
    </table>
  </div>`;
}
