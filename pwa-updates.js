/* Service worker lifecycle: notify, let users save, then activate on request. */
(() => {
  'use strict';
  const banner = document.getElementById('pwaUpdateBanner');
  const offline = document.getElementById('pwaOfflineNotice');
  const updateNow = document.getElementById('pwaUpdateNow');
  const later = document.getElementById('pwaUpdateLater');
  const versionLabel = document.getElementById('pwaVersionLabel');
  if (!banner || !offline || !updateNow || !later) return;
  let registration = null;
  let dismissedWorker = null;
  let refreshing = false;
  const showOffline = () => { offline.hidden = navigator.onLine; };
  showOffline();
  window.addEventListener('online', showOffline);
  window.addEventListener('offline', showOffline);
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  function getVersion(worker) {
    return new Promise(resolve => {
      if (!worker) return resolve(null);
      const channel = new MessageChannel();
      const timer = setTimeout(() => resolve(null), 2000);
      channel.port1.onmessage = event => {
        clearTimeout(timer);
        resolve(typeof event.data?.version === 'string' ? event.data.version : null);
        channel.port1.close();
      };
      try { worker.postMessage({ type: 'GET_VERSION' }, [channel.port2]); }
      catch { clearTimeout(timer); resolve(null); }
    });
  }
  async function showVersions(waiting) {
    if (!versionLabel) return;
    const [current, next] = await Promise.all([
      getVersion(navigator.serviceWorker.controller), getVersion(waiting)
    ]);
    if (registration?.waiting !== waiting || banner.hidden) return;
    versionLabel.textContent = next
      ? (current ? `v${current} → v${next}` : `v${next}`)
      : 'Nueva versión';
  }
  function notifyWaiting() {
    const waiting = registration?.waiting;
    if (!waiting || !navigator.serviceWorker.controller || waiting === dismissedWorker) return;
    banner.hidden = false;
    versionLabel.textContent = 'Comprobando versión…';
    showVersions(waiting);
  }
  function trackInstalling(worker) {
    if (!worker) return;
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed') notifyWaiting();
    });
  }
  updateNow.addEventListener('click', () => {
    if (!registration?.waiting) { banner.hidden = true; return; }
    updateNow.disabled = true;
    updateNow.textContent = 'Actualizando…';
    registration.waiting.postMessage({ type: 'SKIP_WAITING' });
    // If activation is interrupted, keep the app usable and allow a retry.
    setTimeout(() => {
      if (!refreshing) { updateNow.disabled = false; updateNow.textContent = 'Actualizar ahora'; }
    }, 12000);
  });
  later.addEventListener('click', () => {
    dismissedWorker = registration?.waiting || null;
    banner.hidden = true;
  });
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });
  window.addEventListener('load', async () => {
    try {
      registration = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
      notifyWaiting();
      trackInstalling(registration.installing);
      registration.addEventListener('updatefound', () => {
        dismissedWorker = null;
        trackInstalling(registration.installing);
      });
      const check = () => { if (navigator.onLine) registration.update().catch(() => {}); };
      check();
      window.setInterval(check, 60 * 60 * 1000);
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) { check(); notifyWaiting(); }
      });
    } catch (err) {
      console.warn('PWA update checking unavailable:', err);
    }
  });
})();
