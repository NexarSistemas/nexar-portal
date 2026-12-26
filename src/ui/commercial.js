import { date, escapeHtml, renderStatus } from './ventas.js';

const modules = {
  vendedores: {
    title: 'Vendedores',
    fields: 'id,codigo_vendedor,email',
    managementView: 'vendedores_actividad_comercial',
    order: 'codigo_vendedor',
    row: (item) => [item.codigo_vendedor, item.email],
  },
  referidos: {
    title: 'Referidos',
    fields: 'id,nombre_contacto,estado,updated_at,protegido_hasta',
    order: 'updated_at',
    row: (item) => [
      item.nombre_contacto,
      item.estado,
      `Actualizado: ${date(item.updated_at)}`,
      `Protegido hasta: ${item.protegido_hasta ? date(`${item.protegido_hasta}T00:00:00`) : '—'}`,
    ],
  },
  comisiones: {
    title: 'Comisiones',
    fields: 'tipo,producto,estado,monto,created_at,paid_at',
    managementView: 'comisiones_actividad_comercial',
    managementFields: 'codigo_vendedor',
    order: 'created_at',
    row: (item) => [
      item.producto || 'Comisión',
      item.codigo_vendedor ? `${item.tipo} · ${item.codigo_vendedor}` : item.tipo,
      item.estado,
      new Intl.NumberFormat('es-AR').format(item.monto),
      date(item.paid_at || item.created_at),
    ],
  },
};

const pageSize = 50;

export function commercialTitle(view) {
  return modules[view]?.title;
}

export async function loadCommercialActivity(client, view, page, role) {
  const { fields, order, managementView, managementFields } = modules[view];
  const useManagementView = managementView && role !== 'vendedor';
  const projection = useManagementView && managementFields ? `${fields},${managementFields}` : fields;
  const offset = page * pageSize;
  const { data, error } = await client.from(useManagementView ? managementView : view).select(projection)
    .order(order, { ascending: view === 'vendedores' }).order('id', { ascending: true })
    .range(offset, offset + pageSize);
  if (error) throw error;
  const items = data ?? [];
  return { items: items.slice(0, pageSize), hasNext: items.length > pageSize };
}

export function renderCommercialActivity(view, state) {
  const { title, row } = modules[view];
  const listing = state?.view === view ? state : { status: 'loading', page: 0 };
  return `<section class="sales-page">
    <div class="sales-header"><h1>${title}</h1></div>
    <section class="sales-panel">
      ${listing.status === 'ready' ? `<ul class="payment-list">${listing.items.map((item) => {
        const [label, ...details] = row(item);
        return `<li><strong>${escapeHtml(label)}</strong><small>${details.map(escapeHtml).join(' · ')}</small></li>`;
      }).join('')}</ul>` : renderStatus(listing, 'Cargando actividad…', 'Todavía no hay registros.', 'No pudimos cargar la actividad.', 'retry-commercial')}
      ${listing.page > 0 || listing.hasNext ? `<nav aria-label="Páginas de ${title}">
        <button type="button" class="button secondary" id="previous-commercial" ${listing.page === 0 ? 'disabled' : ''}>Anterior</button>
        <button type="button" class="button secondary" id="next-commercial" ${!listing.hasNext ? 'disabled' : ''}>Siguiente</button>
      </nav>` : ''}
    </section>
  </section>`;
}
