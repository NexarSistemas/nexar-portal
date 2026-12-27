import { date, escapeHtml, renderStatus } from './ventas.js';

const commissionFields = 'tipo,producto,estado,monto,created_at,paid_at';
const commissionAmount = new Intl.NumberFormat('es-AR');
const commissionTable = 'comisiones_actividad_comercial';

function calendarDate(value) {
  return date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value);
}

const modules = {
  licencias: {
    title: 'Licencias',
    fields: 'license_key,producto,plan,plan_vendido,expira',
    columns: ['Licencia', 'Producto', 'Plan', 'Vencimiento'],
    order: 'created_at',
    key: 'license_key',
    row: (item) => [item.license_key, item.producto, item.plan_vendido || item.plan, calendarDate(item.expira)],
  },
  vendedores: {
    title: 'Vendedores',
    fields: 'id,codigo_vendedor,email',
    managementView: 'vendedores_actividad_comercial',
    columns: ['Código', 'Email'],
    order: 'codigo_vendedor',
    row: (item) => [item.codigo_vendedor, item.email],
  },
  referidos: {
    title: 'Referidos',
    fields: 'id,nombre_contacto,estado,updated_at,protegido_hasta',
    columns: ['Contacto', 'Estado', 'Actualización', 'Protegido hasta'],
    order: 'updated_at',
    row: (item) => [
      item.nombre_contacto,
      item.estado,
      date(item.updated_at),
      calendarDate(item.protegido_hasta),
    ],
  },
  comisiones: {
    title: 'Comisiones',
    fields: commissionFields,
    columns: ['Producto', 'Tipo y vendedor', 'Estado', 'Importe', 'Fecha'],
    managementView: commissionTable,
    managementFields: 'codigo_vendedor',
    order: 'created_at',
    row: (item) => [
      item.producto || 'Comisión',
      item.codigo_vendedor ? `${item.tipo} · ${item.codigo_vendedor}` : item.tipo,
      item.estado,
      commissionAmount.format(item.monto),
      date(item.paid_at || item.created_at),
    ],
  },
  liquidaciones: {
    title: 'Liquidaciones',
    description: 'Historial de comisiones marcadas como pagadas.',
    fields: 'codigo_vendedor,tipo,producto,monto,paid_at',
    columns: ['Vendedor', 'Tipo', 'Producto', 'Importe', 'Fecha de pago'],
    table: commissionTable,
    state: 'pagada',
    order: 'paid_at',
    row: (item) => [item.codigo_vendedor, item.tipo, item.producto, commissionAmount.format(item.monto), date(item.paid_at)],
  },
};

const pageSize = 50;

export function commercialTitle(view) {
  return modules[view]?.title;
}

export async function loadCommercialActivity(client, view, page, role) {
  const { fields, order, key = 'id', table = view, state, managementView, managementFields } = modules[view];
  const useManagementView = managementView && role === 'admin';
  const projection = useManagementView && managementFields ? `${fields},${managementFields}` : fields;
  const offset = page * pageSize;
  let request = client.from(useManagementView ? managementView : table).select(projection);
  if (state) request = request.eq('estado', state);
  const { data, error } = await request
    .order(order, { ascending: view === 'vendedores', nullsFirst: false }).order(key, { ascending: true })
    .range(offset, offset + pageSize);
  if (error) throw error;
  const items = data ?? [];
  return { items: items.slice(0, pageSize), hasNext: items.length > pageSize };
}

export function renderCommercialActivity(view, state) {
  const { title, description, columns, row } = modules[view];
  const listing = state?.view === view ? state : { status: 'loading', page: 0 };
  return `<section class="registry-page" aria-labelledby="registry-title">
    <div class="welcome"><h1 id="registry-title">${title}</h1>${description ? `<p class="muted">${description}</p>` : ''}</div>
    <div class="dashboard-panel">
      ${listing.status === 'ready' ? `<div class="dashboard-table registry-table" role="region" aria-labelledby="registry-title" tabindex="0">
        <table>
          <thead><tr>${columns.map((column) => `<th scope="col">${column}</th>`).join('')}</tr></thead>
          <tbody>${listing.items.map((item) => `<tr>${row(item).map((value) => `<td>${escapeHtml(value ?? '—')}</td>`).join('')}</tr>`).join('')}</tbody>
        </table>
      </div>` : renderStatus(listing, 'Cargando registros…', 'Todavía no hay registros.', 'No pudimos cargar los registros.', 'retry-commercial')}
    </div>
    ${listing.page > 0 || listing.hasNext ? `<nav class="payments-pagination" aria-label="Páginas de ${title}">
        <button type="button" class="button secondary" id="previous-commercial" ${listing.page === 0 ? 'disabled' : ''}>Anterior</button>
        <span>Página ${listing.page + 1}</span>
        <button type="button" class="button secondary" id="next-commercial" ${!listing.hasNext ? 'disabled' : ''}>Siguiente</button>
      </nav>` : ''}
  </section>`;
}
