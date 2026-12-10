import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import { FirebaseErrorBoundary } from './components/FirebaseErrorBoundary.tsx';
import { I18nProvider } from './i18n/I18nProvider.tsx';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      window.dispatchEvent(new CustomEvent('sevensunday:pwa-update-available'));
    },
    onOfflineReady() {
      window.dispatchEvent(new CustomEvent('sevensunday:pwa-offline-ready'));
    },
  });
  (window as Window & { __ssUpdateSW?: (reloadPage?: boolean) => Promise<void> }).__ssUpdateSW = updateSW;
}

createRoot(document.getElementById('root')!).render(
  <FirebaseErrorBoundary>
    <I18nProvider>
      <App />
    </I18nProvider>
  </FirebaseErrorBoundary>
);
