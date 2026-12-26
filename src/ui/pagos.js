import { date, escapeHtml, money, renderStatus } from './ventas.js';

function value(text, fallback = 'Sin dato') {
  return escapeHtml(text || fallback);
}

function amount(payment) {
  if (payment.monto == null) return 'Sin dato';
  if (/^[a-z]{3}$/i.test(payment.moneda ?? '')) {
    return `${money(payment.monto, payment.moneda)} · ${escapeHtml(payment.moneda)}`;
  }
  return `${new Intl.NumberFormat('es-AR').format(payment.monto)} · ${value(payment.moneda, 'Moneda sin dato')}`;
}

function badge(state) {
  return `<span class="dashboard-sale-status">${value(state)}</span>`;
}

function clientName(payment) {
  return value(payment.ventas?.clientes?.nombre_completo, payment.venta_id ? 'Sin dato' : 'Sin venta vinculada');
}

function paymentRow(payment, selected) {
  return `<tr>
    <td><button class="button quiet payment-link" type="button" data-payment-id="${escapeHtml(payment.id)}" aria-expanded="${payment.id === selected}" aria-label="Ver pago ${escapeHtml(payment.id)}">${date(payment.created_at)}<small>${escapeHtml(payment.id.slice(-8))}</small></button></td>
    <td>${clientName(payment)}</td>
    <td>${amount(payment)}</td>
    <td>${value(payment.proveedor_origen)}</td>
    <td>${badge(payment.estado_proveedor)}</td>
    <td>${badge(payment.decision_administrativa)}</td>
  </tr>`;
}

function renderPaymentDetail(detail) {
  if (!detail) return '';
  const payment = detail.data;
  return `<section class="dashboard-panel payment-detail" aria-labelledby="payment-detail-title">
    <div class="sale-detail-title">
      <h2 id="payment-detail-title" tabindex="-1">Detalle del pago</h2>
      <button class="button quiet" id="close-payment-detail" type="button">Cerrar</button>
    </div>
    ${detail.status === 'ready' ? `<dl class="sale-data">
      <div><dt>ID del pago</dt><dd>${value(payment.id)}</dd></div>
      <div><dt>Fecha de registro</dt><dd>${date(payment.created_at, true)}</dd></div>
      <div><dt>Importe y moneda</dt><dd>${amount(payment)}</dd></div>
      <div><dt>Proveedor</dt><dd>${value(payment.proveedor_origen)}</dd></div>
      <div><dt>Estado del proveedor</dt><dd>${badge(payment.estado_proveedor)}</dd></div>
      <div><dt>Decisión administrativa</dt><dd>${badge(payment.decision_administrativa)}</dd></div>
      <div><dt>Cliente</dt><dd>${clientName(payment)}</dd></div>
      <div><dt>Venta vinculada</dt><dd>${value(payment.venta_id, 'Sin vínculo')}${payment.ventas?.fecha_venta ? `<br>${date(payment.ventas.fecha_venta, true)}` : ''}</dd></div>
      <div><dt>Medio de pago</dt><dd>No disponible en esta consulta</dd></div>
    </dl>` : renderStatus(detail, 'Cargando detalle del pago…', 'El pago ya no está disponible.', 'No pudimos cargar el detalle del pago.', 'retry-payment-detail')}
  </section>`;
}

export function renderPagos(pagos = {}) {
  const { status = 'loading', items = [], page = 0, hasNext, detail, selected } = pagos ?? {};
  const list = status === 'ready' ? `
    <div class="dashboard-table" role="region" aria-label="Tabla de pagos" tabindex="0">
      <table>
        <thead><tr><th scope="col">Pago</th><th scope="col">Cliente</th><th scope="col">Importe</th><th scope="col">Proveedor</th><th scope="col">Estado del proveedor</th><th scope="col">Decisión administrativa</th></tr></thead>
        <tbody>${items.map((payment) => paymentRow(payment, selected)).join('')}</tbody>
      </table>
    </div>` : renderStatus({ status }, 'Cargando pagos…', 'No hay pagos para mostrar.', 'No pudimos cargar los pagos.', 'retry-payments');

  return `<section class="payments-page" aria-labelledby="payments-title">
    <div class="welcome"><h1 id="payments-title">Pagos</h1></div>
    ${renderPaymentDetail(detail)}
    <section class="dashboard-panel payment-list" aria-labelledby="payments-list-title">
      <h2 id="payments-list-title" tabindex="-1">Pagos registrados</h2>
      ${list}
    </section>
    ${(status === 'ready' || status === 'empty') && (page > 0 || hasNext) ? `<nav class="payments-pagination" aria-label="Páginas de pagos">
      <button class="button secondary" id="previous-payments" type="button" ${page ? '' : 'disabled'}>Anterior</button>
      <span>Página ${page + 1}</span>
      <button class="button secondary" id="next-payments" type="button" ${hasNext ? '' : 'disabled'}>Siguiente</button>
    </nav>` : ''}
  </section>`;
}
