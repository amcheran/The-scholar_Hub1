// Service Worker Registration for ScholarHub PWA

export function registerServiceWorker() {
  if (typeof window === 'undefined') return;

  try {
    if (!('serviceWorker' in navigator)) return;

    window.addEventListener('load', () => {
      try {
        navigator.serviceWorker
          .register('/sw.js')
          .then((registration) => {
            console.log('ScholarHub Service Worker registered successfully with scope:', registration.scope);

            registration.onupdatefound = () => {
              const installingWorker = registration.installing;
              if (installingWorker) {
                installingWorker.onstatechange = () => {
                  if (installingWorker.state === 'installed') {
                    if (navigator.serviceWorker.controller) {
                      console.log('New content is available; please refresh.');
                    } else {
                      console.log('Content is cached for offline use.');
                    }
                  }
                };
              }
            };
          })
          .catch((error) => {
            console.warn('ScholarHub Service Worker registration skipped/failed:', error);
          });
      } catch (err) {
        console.warn('Service Worker access restricted in this context:', err);
      }
    });
  } catch {
    // Ignore SecurityError inside sandboxed iframes where navigator.serviceWorker access throws
  }
}
