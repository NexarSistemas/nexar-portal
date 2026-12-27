import { loadVentas } from './ventas.js';

const ADMIN_METRICS = [
  { key: 'clientes', label: 'Clientes', column: 'id' },
  { key: 'licencias', label: 'Licencias registradas', column: 'license_key' },
  { key: 'vendedores', label: 'Vendedores', column: 'id' },
];

const monthFormat = new Intl.DateTimeFormat('es-AR', { month: 'short', timeZone: 'UTC' });
const argentinaMonth = new Intl.DateTimeFormat('en-CA', {
  year: 'numeric', month: '2-digit', timeZone: 'America/Argentina/Buenos_Aires',
});

export async function loadAdminAudit(client, page) {
  const params = new URLSearchParams({ page: String(page) });
  const { data, error } = await client.functions.invoke(`admin-audit-log?${params}`, { method: 'GET' });
  if (error || !Array.isArray(data?.items) || typeof data.hasNext !== 'boolean') throw new Error('Bitácora no disponible');
  return data;
}

function salesMonths(now) {
  const parts = argentinaMonth.formatToParts(now);
  const year = Number(parts.find(({ type }) => type === 'year').value);
  const month = Number(parts.find(({ type }) => type === 'month').value) - 1;
  const start = (index) => new Date(Date.UTC(year, index, 1, 3));
  return Array.from({ length: 6 }, (_, index) => {
    const date = start(month - 5 + index);
    return {
      label: monthFormat.format(date),
      from: date.toISOString(),
      until: start(month - 4 + index).toISOString(),
    };
  });
}

function countRows(client, table, column) {
  return client.from(table).select(column, { count: 'exact', head: true });
}

async function exactCount(request) {
  const { count, error } = await request;
  if (error) throw error;
  if (!Number.isInteger(count)) throw new Error('Conteo no disponible');
  return count;
}

export async function loadAdminDashboard(client, now = new Date()) {
  const [totals, months, pendingSales, pendingCommissions, sales] = await Promise.all([
    Promise.all(ADMIN_METRICS.map(async ({ key, label, column }) => ({
      key, label, value: await exactCount(countRows(client, key, column)),
    }))),
    Promise.all(salesMonths(now).map(async ({ label, from, until }) => ({
      label,
      value: await exactCount(countRows(client, 'ventas', 'id').gte('fecha_venta', from).lt('fecha_venta', until)),
    }))),
    exactCount(countRows(client, 'ventas', 'id').eq('estado', 'pendiente')),
    exactCount(countRows(client, 'comisiones', 'tipo').eq('estado', 'pendiente')),
    loadVentas(client, {}, { limit: 5, withClient: true }),
  ]);

  const [clients, licenses, sellers] = totals;
  return {
    metrics: [
      clients,
      { key: 'ventas', label: 'Ventas del mes', value: months.at(-1).value },
      licenses,
      sellers,
      { key: 'comisiones', label: 'Comisiones pendientes', value: pendingCommissions },
    ],
    months,
    pendingSales,
    pendingCommissions,
    sales,
  };
}
