import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { initSiteGuard } from './services/siteGuard';

initSiteGuard('Pinora');

const SW_UPDATE_THROTTLE_MS = 5 * 60 * 1000;
let swRegistration: ServiceWorkerRegistration | null = null;
let lastSwUpdateCheck = 0;
let updateEventDispatched = false;

function notifySwUpdate() {
  if (updateEventDispatched) return;
  updateEventDispatched = true;
  window.dispatchEvent(new CustomEvent('pinora:sw-update'));
}

export async function checkForServiceWorkerUpdate(force = false): Promise<void> {
  if (!swRegistration) return;
  const now = Date.now();
  if (!force && now - lastSwUpdateCheck < SW_UPDATE_THROTTLE_MS) return;
  lastSwUpdateCheck = now;
  try {
    await swRegistration.update();
  } catch {
    // Ignore transient network errors during update checks
  }
}

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    const hadController = Boolean(navigator.serviceWorker.controller);

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController) {
        notifySwUpdate();
      }
    });

    navigator.serviceWorker
      .register('./sw.js')
      .then((reg) => {
        swRegistration = reg;
        lastSwUpdateCheck = Date.now();

        if (reg.waiting && hadController) {
          notifySwUpdate();
        }

        reg.addEventListener('updatefound', () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              notifySwUpdate();
            }
          });
        });

        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            void checkForServiceWorkerUpdate(false);
          }
        });
      })
      .catch(() => {
        // Ignore SW registration failure
      });
  });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
