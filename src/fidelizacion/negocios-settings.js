import { cardTitle, colorHex, escapeHtml, httpsLogo, icon, intro, palettes } from './negocios-view.js';

const acceptedTypes = new Set(['image/png', 'image/jpeg', 'image/webp']);
const maxSourceBytes = 4 * 1024 * 1024;
const maxLogoBytes = 1024 * 1024;

async function normalizeLogo(file) {
  if (!acceptedTypes.has(file.type) || file.size > maxSourceBytes) {
    throw new Error('Elegí una imagen PNG, JPEG o WebP de hasta 4 MB.');
  }
  const image = await createImageBitmap(file);
  try {
    if (image.width * image.height > 25_000_000) throw new Error('La imagen es demasiado grande.');
    const scale = Math.min(1, 512 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob || blob.size > maxLogoBytes) throw new Error('El logo debe pesar hasta 1 MB después de convertirlo.');
    return blob;
  } finally {
    image.close();
  }
}

export function mountBusinessSettings(target, client, access, onSaved) {
  const existing = colorHex(access.tenantColor);
  const palette = palettes.find((item) => item.color === existing);
  const originalLogo = httpsLogo(access.tenantLogo);
  let objectUrl;
  let logo;
  let revision = 0;
  let disposed = false;

  target.innerHTML = `${intro('ADMINISTRACIÓN', 'Configuración', 'Personalizá cómo ven tu comercio los clientes.')}
    <form class="card settings narrow">
      ${cardTitle('identity-title', 'settings', 'Identidad del comercio', 'Los cambios de aspecto no modifican el QR.')}
      <label for="business-name">Nombre comercial visible</label>
      <input id="business-name" name="nombre" value="${escapeHtml(access.tenantName)}" maxlength="50" required />
      <label for="business-logo">Logo del comercio</label>
      <div class="logo-field"><span class="shop-icon">${icon('coffee')}<img class="preview-logo" alt="Vista previa del logo" /></span>
        <input id="business-logo" type="file" accept="image/png,image/jpeg,image/webp" aria-describedby="logo-help" /></div>
      <p id="logo-help">PNG, JPEG o WebP de hasta 4 MB.</p>
      <fieldset><legend>Paleta de colores</legend><div class="palettes">
        ${!palette && existing ? `<label><input type="radio" name="color" value="" checked>
          <i style="background:${existing}"></i> Actual</label>` : ''}
        ${palettes.map((item, i) => `<label><input type="radio" name="color" value="${item.color}"
          ${item === palette || (!existing && i === 0) ? 'checked' : ''}>
          <i style="background:${item.color};border-color:${item.accent}"></i>${item.name}</label>`).join('')}
      </div></fieldset>
      <div class="brand-preview"><span>VISTA PREVIA</span><strong></strong></div>
      <p class="status-line" role="status"></p>
      <button class="btn primary" type="submit">Guardar cambios</button>
    </form>`;

  const form = target.querySelector('form');
  const preview = form.querySelector('.brand-preview');
  const logoPreview = form.querySelector('.preview-logo');
  const shopIcon = form.querySelector('.shop-icon');
  const status = form.querySelector('[role="status"]');
  const logoInput = form.querySelector('#business-logo');
  const submit = form.querySelector('button[type="submit"]');

  function previewBrand() {
    const chosen = palettes.find((item) => item.color === form.elements.color.value);
    // Conservar el color anterior, usando contraste independiente en la vista previa.
    const color = chosen?.color || existing || palettes[0].color;
    shopIcon.style.setProperty('--shop-color', color);
    preview.style.setProperty('--preview-bg', chosen?.color || palettes[0].color);
    preview.style.setProperty('--preview-accent', chosen?.accent || palettes[0].accent);
    preview.querySelector('strong').textContent = form.elements.nombre.value.trim() || 'Tu comercio';
  }

  function showLogo() {
    const imageUrl = objectUrl || originalLogo;
    if (imageUrl) logoPreview.src = imageUrl;
    else logoPreview.removeAttribute('src');
  }
  logoPreview.addEventListener('error', () => logoPreview.removeAttribute('src'));
  form.addEventListener('input', previewBrand);
  logoInput.addEventListener('change', async () => {
    const selected = ++revision;
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = undefined;
    logo = undefined;
    showLogo();
    status.textContent = '';
    const file = logoInput.files[0];
    if (!file) {
      submit.disabled = false;
      return;
    }
    submit.disabled = true;
    try {
      const candidate = await normalizeLogo(file);
      if (disposed || selected !== revision) return;
      logo = candidate;
      objectUrl = URL.createObjectURL(logo);
      showLogo();
    } catch (error) {
      if (disposed || selected !== revision) return;
      logoInput.value = '';
      status.textContent = error instanceof DOMException ? 'No pudimos leer el archivo como imagen.' : error.message;
    } finally {
      if (!disposed && selected === revision) submit.disabled = false;
    }
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    const name = form.elements.nombre.value.trim();
    if (!name) {
      status.textContent = 'Ingresá el nombre del comercio.';
      return;
    }
    const body = new FormData();
    body.set('tenant_id', access.tenantId);
    body.set('nombre', name);
    if (form.elements.color.value) body.set('color', form.elements.color.value);
    if (logo) body.set('logo', logo, 'logo.png');

    const controls = [...form.elements];
    controls.forEach((control) => { control.disabled = true; });
    status.textContent = 'Guardando…';
    try {
      const { error } = await client.functions.invoke('fidelizacion-identidad-negocios', { body });
      if (error) throw error;
      if (!disposed) await onSaved();
    } catch {
      if (!disposed) status.textContent = 'No pudimos verificar los cambios. Actualizá el panel antes de reintentar.';
    } finally {
      controls.forEach((control) => { control.disabled = false; });
    }
  });
  previewBrand();
  showLogo();

  return () => {
    disposed = true;
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  };
}
