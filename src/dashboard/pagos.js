export const PAYMENT_FIELDS = 'id,venta_id,monto,moneda,proveedor_origen,estado_proveedor,decision_administrativa,created_at';
const PAYMENT_WITH_SALE = `${PAYMENT_FIELDS},ventas!pagos_venta_id_fkey(fecha_venta,clientes!ventas_cliente_id_fkey(nombre_completo))`;
const PAGE_SIZE = 25;

export async function loadPagos(client, page = 0) {
  const start = page * PAGE_SIZE;
  const { data, error } = await client
    .from('pagos')
    .select(PAYMENT_WITH_SALE)
    .order('created_at', { ascending: false, nullsFirst: false })
    .order('id', { ascending: false })
    .range(start, start + PAGE_SIZE);
  if (error) throw error;
  const rows = data ?? [];
  return { items: rows.slice(0, PAGE_SIZE), hasNext: rows.length > PAGE_SIZE };
}

export async function loadPagoDetail(client, id) {
  const { data, error } = await client
    .from('pagos')
    .select(PAYMENT_WITH_SALE)
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  return data;
}
