import { defineConfig } from 'vite';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export default defineConfig({
  base: './',
  plugins: [{
    name: 'negocios-network-only-worker',
    generateBundle(_, bundle) {
      const hash = createHash('sha256');
      for (const [name, item] of Object.entries(bundle).sort(([a], [b]) => a.localeCompare(b))) {
        hash.update(name);
        hash.update(item.type === 'chunk' ? item.code : item.source);
      }
      for (const path of ['manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png']) {
        hash.update(readFileSync(new URL(`./public/fidelizacion/${path}`, import.meta.url)));
      }
      this.emitFile({ type: 'asset', fileName: 'fidelizacion/sw.js', source: `// Versión ${hash.digest('hex')}\nself.addEventListener('message', (event) => {\n  if (event.data === 'ACTUALIZAR') self.skipWaiting();\n});\n` });
    },
  }],
  build: {
    rollupOptions: {
      input: {
        portal: new URL('./index.html', import.meta.url).pathname,
        fidelizacionLogin: new URL('./fidelizacion/login/index.html', import.meta.url).pathname,
        fidelizacionContrasena: new URL('./fidelizacion/contrasena/index.html', import.meta.url).pathname,
        fidelizacionOperador: new URL('./fidelizacion/operador/index.html', import.meta.url).pathname,
        fidelizacionCliente: new URL('./fidelizacion/cliente/index.html', import.meta.url).pathname,
        fidelizacionClienteLogin: new URL('./fidelizacion/cliente/login/index.html', import.meta.url).pathname,
      },
    },
  },
});
