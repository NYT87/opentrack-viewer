import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { startAppUpdates } from './app/appUpdate';
import { removeStaleArchives } from './overlay/export/archiveSink';
import './styles/global.css';
import './styles/map.css';

const container = document.getElementById('root');
// Abandoned export files are reclaimed on the next visit, not only on export.
void removeStaleArchives();
if (import.meta.env.PROD && 'serviceWorker' in navigator) startAppUpdates(navigator.serviceWorker, import.meta.env.BASE_URL);
if (!container) throw new Error('Root element #root was not found.');

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
