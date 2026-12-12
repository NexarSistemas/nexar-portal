import test from 'node:test';
import assert from 'node:assert/strict';
import { qrBenefits, posterPdf, createQrPoster, downloadQrPoster } from '../src/fidelizacion/qr-poster.js';

test('la visita solo se ofrece cuando está habilitada', () => {
  assert.equal(qrBenefits(false).some((text) => text.includes('visita')), false);
  assert.equal(qrBenefits(true).some((text) => text.includes('visita')), true);
  assert.equal(qrBenefits(true).some((text) => /autom[aá]tic/i.test(text)), false);
});

test('el póster copia exactamente la imagen QR recibida y muestra el comercio', async () => {
  const drawn = []; const texts = [];
  const ctx = { fillRect() {}, drawImage(...args) { drawn.push(args); }, fillText(text) { texts.push(text); }, measureText(text) { return { width: text.length * 10 }; } };
  const previousDocument = globalThis.document; const previousImage = globalThis.Image;
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  globalThis.Image = class { set src(value) { this.value = value; this.width = 220; this.height = 220; this.onload(); } };
  try {
    await createQrPoster({ access: { tenantName: 'Comercio demo' }, qrImage: 'data:image/png;base64,original', checkInEnabled: false });
    assert.equal(drawn[0][0].value, 'data:image/png;base64,original');
    assert.ok(texts.includes('Comercio demo'));
    assert.ok(texts.includes('¡Escaneá y disfrutá tus beneficios!'));
    assert.equal(texts.some((text) => text.includes('visita')), false);
  } finally { globalThis.document = previousDocument; globalThis.Image = previousImage; }
});

test('construye un PDF A4 con la imagen proporcionada', async () => {
  const pdf = posterPdf(new Uint8Array([255, 216, 255, 217]), 1240, 1754);
  assert.equal(pdf.type, 'application/pdf');
  const bytes = new Uint8Array(await pdf.arrayBuffer());
  const text = new TextDecoder('latin1').decode(bytes);
  assert.match(text, /^%PDF-1\.4/);
  assert.match(text, /MediaBox \[0 0 595\.28 841\.89\]/);
  assert.ok(text.includes('ÿØÿÙ'));
});

test('descarga PNG y PDF a partir de la imagen original', async () => {
  const previousDocument = globalThis.document; const previousImage = globalThis.Image;
  const create = URL.createObjectURL; const revoke = URL.revokeObjectURL;
  const downloads = []; const sources = [];
  const ctx = { fillRect() {}, drawImage(image) { sources.push(image.srcValue); }, fillText() {}, measureText() { return { width: 1 }; } };
  globalThis.Image = class { set src(value) { this.srcValue = value; this.width = 220; this.height = 220; this.onload(); } };
  globalThis.document = { createElement(type) { return type === 'canvas' ? { getContext: () => ctx, toBlob: (fn, mime) => fn(new Blob(['image'], { type: mime })) } : { click() { downloads.push(this.download); } }; } };
  URL.createObjectURL = () => 'blob:test'; URL.revokeObjectURL = () => {};
  try {
    const options = { access: { tenantName: 'Comercio' }, qrImage: 'original', checkInEnabled: false };
    await downloadQrPoster(options, 'png'); await downloadQrPoster(options, 'pdf');
    assert.deepEqual(downloads, ['qr-comercio.png', 'qr-comercio.pdf']);
    assert.deepEqual(sources, ['original', 'original']);
  } finally { globalThis.document = previousDocument; globalThis.Image = previousImage; URL.createObjectURL = create; URL.revokeObjectURL = revoke; }
});
