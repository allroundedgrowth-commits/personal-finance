(() => {
  let deferredInstallPrompt = null;
  const isInstalled = () =>
    window.matchMedia('(display-mode: standalone)').matches ||
    navigator.standalone === true;
  let status = isInstalled() ? 'installed' : 'checking';
  document.documentElement.dataset.pwaStatus = status;

  function announce() {
    document.documentElement.dataset.pwaStatus = status;
    document.querySelectorAll('[data-action="install-app"]').forEach(button => {
      button.hidden = status === 'installed';
    });
    document.dispatchEvent(new CustomEvent('finance-pwa-status-change'));
  }

  announce();

  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    deferredInstallPrompt = event;
    announce();
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    status = 'installed';
    announce();
  });

  async function install() {
    if (!deferredInstallPrompt) {
      return { outcome: 'unavailable' };
    }
    const prompt = deferredInstallPrompt;
    deferredInstallPrompt = null;
    await prompt.prompt();
    const result = await prompt.userChoice;
    if (result.outcome === 'accepted') status = 'installed';
    announce();
    return result;
  }

  function waitForActiveWorker(registration) {
    const installing = registration.installing;
    if (!registration.active && (!installing || installing.state === 'redundant')) {
      return Promise.reject(new Error('Service worker installation failed.'));
    }

    let onStateChange = null;
    const installationFailed = new Promise((resolve, reject) => {
      if (registration.active || !installing) return;
      onStateChange = () => {
        if (installing.state === 'redundant') {
          reject(new Error('Service worker installation failed.'));
        }
      };
      installing.addEventListener('statechange', onStateChange);
    });

    return Promise.race([navigator.serviceWorker.ready, installationFailed])
      .finally(() => {
        if (onStateChange) installing.removeEventListener('statechange', onStateChange);
      })
      .then(readyRegistration => {
        if (!registration.active || !readyRegistration.active) {
          throw new Error('Service worker is not active.');
        }
      });
  }

  const secureOrigin = location.protocol === 'https:' ||
    location.hostname === 'localhost' ||
    location.hostname === '127.0.0.1';

  if (!('serviceWorker' in navigator) || !secureOrigin) {
    status = 'requires-secure-origin';
    announce();
  } else {
    navigator.serviceWorker.register('./service-worker.js', { scope: './' })
      .then(waitForActiveWorker)
      .then(() => {
        status = isInstalled() ? 'installed' : 'ready';
        announce();
      })
      .catch(error => {
        status = 'registration-failed';
        window.pwaRegistrationError = error.message;
        announce();
      });
  }

  window.FinancePWA = {
    get status() { return status; },
    get canInstall() { return !!deferredInstallPrompt; },
    install
  };
})();
