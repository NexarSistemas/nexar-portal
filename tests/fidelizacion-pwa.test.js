import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = (await readFile(new URL('../src/fidelizacion/pwa.js', import.meta.url), 'utf8'))
  .replace('import.meta.env.PROD', 'true');

async function page(worker, registration) {
  let reloads = 0;
  const buttons = new Map();
  const notice = {
    setAttribute() {},
    querySelector(selector) {
      if (!buttons.has(selector)) buttons.set(selector, new EventTarget());
      return buttons.get(selector);
    },
    remove() {},
  };
  const document = new EventTarget();
  document.createElement = () => notice;
  document.body = { append() {} };
  const serviceWorker = { controller: {}, register: async () => registration };
  vm.runInNewContext(source, {
    URL, document, navigator: { serviceWorker },
    window: { location: { href: 'https://example.test/repo/fidelizacion/operador/', reload: () => reloads++ } },
  });
  await new Promise((resolve) => setImmediate(resolve));
  return { click: () => buttons.get('[data-update]').dispatchEvent(new Event('click')), reloads: () => reloads };
}

function setup() {
  const worker = new EventTarget();
  worker.state = 'installed';
  worker.messages = [];
  worker.postMessage = (message) => worker.messages.push(message);
  worker.transition = (state) => { worker.state = state; worker.dispatchEvent(new Event('statechange')); };
  const registration = new EventTarget();
  registration.waiting = worker;
  return { worker, registration };
}

test('actualiza la pestaña que acepta cuando el worker se activa', async () => {
  const { worker, registration } = setup();
  const tab = await page(worker, registration);
  tab.click();
  assert.deepEqual(worker.messages, ['ACTUALIZAR']);
  worker.transition('activating');
  assert.equal(tab.reloads(), 0);
  worker.transition('activated');
  assert.equal(tab.reloads(), 1);
});

test('otra pestaña puede actualizar manualmente después de la activación', async () => {
  const { worker, registration } = setup();
  const tab = await page(worker, registration);
  registration.waiting = null;
  worker.transition('activated');
  assert.equal(tab.reloads(), 0);
  tab.click();
  assert.equal(tab.reloads(), 1);
  assert.deepEqual(worker.messages, []);
});

test('un clic durante la activación externa espera sin recarga automática', async () => {
  const { worker, registration } = setup();
  const tab = await page(worker, registration);
  registration.waiting = null;
  worker.transition('activating');
  assert.equal(tab.reloads(), 0);
  tab.click();
  assert.equal(tab.reloads(), 0);
  worker.transition('activated');
  assert.equal(tab.reloads(), 1);
  assert.deepEqual(worker.messages, []);
});
