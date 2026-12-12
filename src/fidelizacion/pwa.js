// Solo las entradas de Negocios importan este módulo.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const workerUrl = new URL('../sw.js', window.location.href);

  navigator.serviceWorker.register(workerUrl, { scope: '../', updateViaCache: 'none' })
    .then((registration) => {
      let notice;
      const showUpdate = () => {
        if (!registration.waiting || notice) return;
        notice = document.createElement('aside');
        notice.className = 'pwa-update';
        notice.setAttribute('role', 'status');
        notice.innerHTML = '<p>Hay una nueva versión disponible. Terminá tus operaciones antes de actualizar.</p><button type="button" data-update>Actualizar ahora</button><button type="button" data-later>Más tarde</button>';
        document.body.append(notice);
        notice.querySelector('[data-later]').addEventListener('click', () => {
          notice.remove();
          notice = null;
        });
        notice.querySelector('[data-update]').addEventListener('click', () => {
          const waiting = registration.waiting;
          if (!waiting) return;
          waiting.addEventListener('statechange', () => {
            if (waiting.state === 'activated') window.location.reload();
          });
          waiting.postMessage('ACTUALIZAR');
        });
      };
      showUpdate();
      registration.addEventListener('updatefound', () => {
        const installing = registration.installing;
        installing?.addEventListener('statechange', () => {
          if (installing.state === 'installed' && navigator.serviceWorker.controller) showUpdate();
        });
      });
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          showUpdate();
          registration.update().catch(() => {});
        }
      });
    })
    .catch(() => {});
}
