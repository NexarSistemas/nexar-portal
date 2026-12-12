import { colorHex, httpsLogo, palettes } from './negocios-view.js';

export function qrBenefits(checkInEnabled) {
  return [
    ...(checkInEnabled ? ['Registrar tu visita al comercio.'] : []),
    'Confirmar puntos solicitados por el comercio.',
    'Consultar tus puntos y movimientos.',
    'Consultar y solicitar recompensas disponibles.',
  ];
}

function loadImage(src, crossOrigin = false) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    if (crossOrigin) image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('No se pudo cargar la imagen.'));
    image.src = src;
  });
}

function wrappedText(ctx, text, x, y, maxWidth, lineHeight) {
  let line = '';
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > maxWidth) {
      ctx.fillText(line, x, y);
      y += lineHeight;
      line = word;
    } else line = next;
  }
  ctx.fillText(line, x, y);
  return y + lineHeight;
}

export async function createQrPoster({ access, qrImage, checkInEnabled }) {
  const canvas = document.createElement('canvas');
  canvas.width = 1240; canvas.height = 1754;
  const ctx = canvas.getContext('2d');
  const color = palettes.find((p) => p.color === colorHex(access.tenantColor))?.color || palettes[0].color;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 1240, 1754);
  ctx.fillStyle = color; ctx.fillRect(0, 0, 1240, 22);
  const logoUrl = httpsLogo(access.tenantLogo);
  if (logoUrl) {
    try {
      const logo = await loadImage(logoUrl, true);
      const scale = Math.min(180 / logo.width, 110 / logo.height);
      ctx.drawImage(logo, 620 - logo.width * scale / 2, 65, logo.width * scale, logo.height * scale);
    } catch { /* El material sigue disponible si el logo no permite CORS. */ }
  }
  ctx.textAlign = 'center'; ctx.fillStyle = '#172e2a';
  ctx.font = 'bold 48px Arial';
  let y = wrappedText(ctx, access.tenantName, 620, 235, 1050, 58);
  ctx.fillStyle = color; ctx.font = 'bold 27px Arial';
  ctx.fillText('NEXAR FIDELIZACIÓN', 620, y + 20);
  ctx.fillStyle = '#172e2a'; ctx.font = 'bold 50px Arial';
  y = wrappedText(ctx, '¡Escaneá y disfrutá tus beneficios!', 620, y + 110, 1050, 62);
  const qr = await loadImage(qrImage);
  // Se copia la imagen mostrada, sin regenerar el código; el borde blanco amplía su zona de silencio.
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(qr, 290, y + 25, 660, 660);
  ctx.imageSmoothingEnabled = true;
  y += 755;
  ctx.textAlign = 'left'; ctx.fillStyle = '#172e2a'; ctx.font = '32px Arial';
  y = wrappedText(ctx, 'Abrí Nexar Fidelización y escaneá este código para:', 140, y, 960, 44) + 25;
  for (const benefit of qrBenefits(checkInEnabled)) {
    y = wrappedText(ctx, `•  ${benefit}`, 155, y, 930, 42) + 15;
  }
  ctx.font = '26px Arial'; ctx.fillStyle = '#52645f';
  wrappedText(ctx, 'Los puntos y canjes requieren confirmación.', 140, y + 15, 960, 36);
  return canvas;
}

// PDF de una página A4 con el mismo póster rasterizado como JPEG.
export function posterPdf(jpegBytes, width, height) {
  const encoder = new TextEncoder();
  const parts = []; const offsets = [0]; let length = 0;
  const add = (value) => { const bytes = typeof value === 'string' ? encoder.encode(value) : value; parts.push(bytes); length += bytes.length; };
  add('%PDF-1.4\n');
  const object = (number, body) => { offsets[number] = length; add(`${number} 0 obj\n`); body(); add('\nendobj\n'); };
  object(1, () => add('<< /Type /Catalog /Pages 2 0 R >>'));
  object(2, () => add('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'));
  object(3, () => add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>'));
  object(4, () => { add(`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`); add(jpegBytes); add('\nendstream'); });
  const stream = 'q\n595.28 0 0 841.89 0 0 cm\n/Im0 Do\nQ\n';
  object(5, () => add(`<< /Length ${encoder.encode(stream).length} >>\nstream\n${stream}endstream`));
  const xref = length;
  add(`xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

export async function downloadQrPoster(options, format) {
  const canvas = await createQrPoster(options);
  let blob;
  if (format === 'png') {
    blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  } else if (format === 'pdf') {
    const jpeg = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.98));
    if (jpeg) blob = posterPdf(new Uint8Array(await jpeg.arrayBuffer()), canvas.width, canvas.height);
  }
  if (!blob) throw new Error('No se pudo generar el archivo.');
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = `qr-comercio.${format}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
