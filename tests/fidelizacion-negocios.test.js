import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32, deflateSync } from 'node:zlib';
import { validLogo } from '../supabase/functions/fidelizacion-identidad-negocios/logo.js';
import { businessBadge, colorHex, httpsLogo, navButtons } from '../src/fidelizacion/negocios-view.js';

function png(width, height, pixels) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  const chunk = (name, bytes) => {
    const buffer = Buffer.alloc(bytes.length + 12);
    buffer.writeUInt32BE(bytes.length);
    buffer.write(name, 4);
    buffer.set(bytes, 8);
    buffer.writeUInt32BE(crc32(buffer.subarray(4, -4)), buffer.length - 4);
    return buffer;
  };
  const bytes = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.from(pixels))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  return Uint8Array.from(bytes).buffer;
}

test('la validación de logo comprueba dimensiones, filas comprimidas y filtros PNG', async () => {
  assert.equal(await validLogo(png(1, 1, [0, 15, 30, 45, 255])), true);
  const corrupted = new Uint8Array(png(1, 1, [0, 15, 30, 45, 255]));
  corrupted[32] ^= 1;
  assert.equal(await validLogo(corrupted.buffer), false);
  assert.equal(await validLogo(png(513, 1, [])), false);
  assert.equal(await validLogo(png(1, 1, [0, 15, 30])), false);
  assert.equal(await validLogo(png(1, 1, [5, 15, 30, 45, 255])), false);
  assert.equal(await validLogo(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>').buffer), false);
});

test('la identidad acepta solo HTTPS y hexadecimal y el operador tiene dos destinos', () => {
  assert.match(businessBadge({ tenantColor: '#285849', tenantLogo: 'https://example.test/mi-logo.png' }), /--shop-color:#285849/);
  assert.equal(httpsLogo('http://example.test/mi-logo.png'), '');
  assert.equal(httpsLogo('https://user:pass@example.test/mi-logo.png'), '');
  assert.equal(colorHex('red;display:none'), '');
  assert.match(navButtons('admin', 'inicio'), /data-page="configuracion"/);
  assert.doesNotMatch(navButtons('operador', 'operaciones', true), /configuracion|recompensas|inicio/);
});

test('la paleta válida se aplica al resumen y las acciones comerciales', async () => {
  const { readFile } = await import('node:fs/promises');
  const css = await readFile(new URL('../src/fidelizacion/negocios.css', import.meta.url), 'utf8');
  const operator = await readFile(new URL('../src/fidelizacion/operator.js', import.meta.url), 'utf8');
  for (const color of ['#234652', '#684a36']) {
    assert.equal(colorHex(color), color);
    assert.match(businessBadge({ tenantColor: color }), new RegExp(color));
  }
  assert.ok(operator.includes('--commerce-color:'));
  for (const selector of ['.negocios .summary{', '.negocios .btn.primary{', '.negocios .op-choice.chosen{']) {
    const rule = css.slice(css.indexOf(selector)).split('}')[0];
    assert.ok(rule.includes('background:var(--commerce-color,var(--green))'));
  }
});