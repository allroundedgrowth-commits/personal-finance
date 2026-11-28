(() => {
  let deferredInstallPrompt = null;
  let status = 'checking';
  document.documentElement.dataset.pwaStatus = status;

  function announce() {
    document.documentElement.dataset.pwaStatus = status;
    document.dispatchEvent(new CustomEvent('finance-pwa-status-change'));
  }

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
    announce();
    return result;
  }

  const secureOrigin = location.protocol === 'https:' ||
    location.hostname === 'localhost' ||
    location.hostname === '127.0.0.1';

  if (!('serviceWorker' in navigator) || !secureOrigin) {
    status = 'requires-secure-origin';
    announce();
  } else {
    navigator.serviceWorker.register('./service-worker.js', { scope: './' })
      .then(() => {
        status = 'ready';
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
