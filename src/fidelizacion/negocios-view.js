const paths = {
  home: '<path d="m3 10 9-7 9 7v10H3z" /><path d="M9 20v-7h6v7" />',
  activity: '<path d="M3 7h12m-3-3 3 3-3 3m9 7H9m3-3-3 3 3 3" />',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-4m-2-11a4 4 0 0 1 0 8" /><circle cx="9" cy="8" r="4" />',
  gift: '<rect x="3" y="8" width="18" height="4" rx="1" /><path d="M5 12v9h14v-9M12 8v13m0-13H8.5A2.5 2.5 0 1 1 11 5.5zm0 0h3.5A2.5 2.5 0 1 0 13 5.5z" />',
  settings: '<path d="M4 7h16M4 17h16" /><circle cx="9" cy="7" r="3" fill="currentColor" stroke="none" /><circle cx="15" cy="17" r="3" fill="currentColor" stroke="none" />',
  plus: '<path d="M12 5v14M5 12h14" />',
  right: '<path d="M4 12h15m-6-6 6 6-6 6" />',
  chevron: '<path d="m9 6 6 6-6 6" />',
  search: '<circle cx="10" cy="10" r="6" /><path d="m15 15 5 5" />',
  pin: '<path d="M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" />',
  qr: '<path d="M3 3h6v6H3zm12 0h6v6h-6zM3 15h6v6H3zM15 14v3h3m3-3v7h-7" /><path d="M6 6h.01M18 6h.01M6 18h.01" />',
  clock: '<circle cx="12" cy="12" r="9" /><path d="M12 6v6l4 2" />',
  coffee: '<path d="M4 8h12v6a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4zM16 9h2a2.5 2.5 0 1 1 0 5h-2M3 21h17M7 3v2m4-2v2" />',
  check: '<path d="m5 12 4 4L19 6" />',
  close: '<path d="m6 6 12 12M18 6 6 18" />',
  edit: '<path d="m4 16-1 5 5-1L20 8l-4-4zM13 7l4 4" />',
  pause: '<path d="M9 5v14M15 5v14" />',
  play: '<path d="m8 5 12 7-12 7z" />',
  info: '<circle cx="12" cy="12" r="9" /><path d="M12 11v6m0-10v.01" />',
  logout: '<path d="M10 17l5-5-5-5m5 5H3m8 9h7a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2h-7" />',
  offline: '<path d="M3 9a15 15 0 0 1 18 0M6 13a10 10 0 0 1 12 0m-9 4a5 5 0 0 1 6 0M12 21h.01M3 3l18 18" />'
};

export const sections = {
  inicio: ['Inicio', 'home'],
  operaciones: ['Operaciones', 'activity'],
  clientes: ['Clientes', 'users'],
  recompensas: ['Recompensas', 'gift'],
  configuracion: ['Configuración', 'settings'],
};

export function branchSelector(memberships, selectedId = '') {
  return `<select class="branch-select" id="branch-select" aria-label="Sucursal">
    ${selectedId ? '' : '<option value="" selected disabled>Seleccioná una sucursal</option>'}
    ${memberships.map(({ tenantId, tenantName }) =>
      `<option value="${escapeHtml(tenantId)}" ${tenantId === selectedId ? 'selected' : ''}>${escapeHtml(tenantName)}</option>`,
    ).join('')}
  </select>`;
}

export const palettes = [
  { name: 'Bosque', color: '#183e34', accent: '#e8c888' },
  { name: 'Petróleo', color: '#234652', accent: '#d7e6e7' },
  { name: 'Tierra', color: '#684a36', accent: '#eadfce' },
];

const operatorPages = ['operaciones', 'clientes'];

export function staffPages(role) {
  return role === 'admin' ? Object.keys(sections) : operatorPages;
}

export function icon(name, size = 20) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
}

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}

export function formatPoints(value) {
  return Number(value).toLocaleString('es-AR', { maximumFractionDigits: 0 });
}

export function httpsLogo(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch {
    return '';
  }
}

export function colorHex(value) {
  return /^#[\da-f]{6}$/i.test(value ?? '') ? value.toLowerCase() : '';
}

export function cardTitle(id, symbol, title, detail) {
  return `<div class="card-head"><span class="tile-icon">${icon(symbol, 18)}</span>
    <div><h2 id="${id}">${title}</h2><p>${detail}</p></div></div>`;
}

export function intro(eyebrow, title, description, action = '', extra = '') {
  return `<div class="intro ${extra}"><div><span class="overline">${eyebrow}</span>
    <h1>${title}</h1><p>${description}</p></div>${action}</div>`;
}

export function navButtons(role, page, mobile = false) {
  return staffPages(role).map((target) => {
    const [label, symbol] = sections[target];
    const shortLabel = mobile && target === 'configuracion' ? 'Config.' : label;
    return `<button type="button" data-page="${target}" aria-label="${label}"
      ${target === page ? 'aria-current="page"' : ''}>${icon(symbol, 19)}<span>${shortLabel}</span></button>`;
  }).join('');
}

export function businessBadge(access) {
  const logo = httpsLogo(access.tenantLogo);
  const color = colorHex(access.tenantColor);
  return `<span class="shop-icon" ${color ? `style="--shop-color:${color}"` : ''}>${icon('coffee', 22)}
    ${logo ? `<img data-tenant-logo src="${escapeHtml(logo)}" alt="" />` : ''}</span>`;
}

export function openSheet(root, title, content) {
  const dialog = document.createElement('dialog');
  dialog.className = 'sheet';
  dialog.setAttribute('aria-labelledby', 'sheet-title');
  dialog.innerHTML = `<form method="dialog"><button class="icon-btn sheet-close" aria-label="Cerrar">
    ${icon('close')}</button></form><h2 id="sheet-title">${title}</h2>${content}`;
  root.append(dialog);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  dialog.showModal();
  return dialog;
}
